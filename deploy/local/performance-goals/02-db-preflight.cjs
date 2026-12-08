'use strict';

// STEP 02 PERFORMANCE GOALS: READ-ONLY preflight for migration 0029 on the confirmed new server.
//
//   node .\deploy\local\performance-goals\02-db-preflight.cjs
//
// One remote psql invocation per statement (BEGIN READ ONLY ... ROLLBACK). It checks the exact target identity, records
// the current core.schema_version and the ops/role baseline, and then looks at ALL SIX goal objects:
//   * none present      -> state=absent, the migration may be applied by step 03;
//   * all six present   -> the migration is NOT reapplied: the exact shape, indexes, numeric(18,2) amounts, grants and
//                          the audit sequence are verified here and step 04 only repeats the verification;
//   * only some present -> state=partial: a hard failure, nothing may be applied or assumed.
// It also pins the migration file hash (compared again by step 03) and takes ONE bounded recent (source_account, owner)
// pair with its business date for the read-only reader replay in step 04. Nothing is created, changed or deleted.
// Receipt: tmp/performance-goals-activation/02-preflight.json (no secret, no credential).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { root, guarded, safeCode, pgIdentifier } = require('./remote.cjs');
const db = require('./goals-db.cjs');

const receiptDir = path.join(root, 'tmp/performance-goals-activation');
const receiptPath = path.join(receiptDir, '02-preflight.json');
const migrationPath = path.join(root, 'database/migrations/0029_performance_goals.sql');
const { checkShape, TABLE_NAMES } = require('./goals-shape.cjs');

function writeReceipt(value) {
    fs.mkdirSync(receiptDir, { recursive: true });
    fs.writeFileSync(receiptPath, JSON.stringify(value, null, 2));
}

function summarizeShape(shape) {
    if (!shape) return null;
    const columns = {};
    for (const [table, list] of Object.entries(shape.columns || {})) {
        columns[table] = (list || []).map((column) => `${column.name} ${column.type}${column.nullable === 'NO' ? '' : ' null'}`);
    }
    const constraints = {};
    for (const [table, list] of Object.entries(shape.constraints || {})) {
        constraints[table] = (list || []).map((item) => `${item.name}(${item.type})`);
    }
    const indexes = {};
    for (const [table, list] of Object.entries(shape.indexes || {})) {
        indexes[table] = (list || []).map((item) => item.name);
    }
    return {
        columns, constraints, indexes,
        owners: shape.owners || {},
        grants: shape.grants || {},
        numeric: shape.numeric || {},
        sequence: shape.sequence || {},
        rowCounts: shape.rowCounts || {},
    };
}

function main() {
    const helper = guarded();
    const at = new Date().toISOString();
    const migrationBuffer = fs.readFileSync(migrationPath);
    const migrationSha256 = crypto.createHash('sha256').update(migrationBuffer).digest('hex');

    const presence = db.one(helper, db.PRESENCE_SQL);
    const failures = [];
    const warnings = [];

    if (presence.database !== 'yfn_data') failures.push('TARGET_DATABASE_UNEXPECTED');
    if (presence.role !== 'yfn_admin') failures.push('TARGET_ROLE_UNEXPECTED');
    if (presence.opsSchema !== 'ops') failures.push('OPS_SCHEMA_MISSING');
    if (typeof presence.schemaVersion !== 'number') failures.push('SCHEMA_VERSION_MISSING');
    if (presence.opsSchemaUsage !== true) failures.push('ADMIN_OPS_SCHEMA_USAGE_MISSING');
    if (!presence.roles || presence.roles.yfn_ops_app !== true) failures.push('OPS_APP_ROLE_MISSING');
    if (!presence.roles || presence.roles.yfn_reader !== true) failures.push('READER_ROLE_MISSING');
    if (!presence.adminMembership || presence.adminMembership.opsApp !== true) failures.push('ADMIN_ROLE_MEMBERSHIP_MISSING');
    if (!presence.adminMembership || presence.adminMembership.reader !== true) failures.push('ADMIN_READER_MEMBERSHIP_MISSING');
    if (presence.opsAppSchemaUsage !== true) failures.push('OPS_APP_SCHEMA_USAGE_MISSING');

    const state = db.tableState(presence);
    let migrationState;
    let shape = null;
    let shapeFailures = [];
    let shapeWarnings = [];
    if (state.complete) {
        migrationState = 'already-present';
        shape = db.one(helper, db.SHAPE_SQL);
        const checked = checkShape(shape, presence.role);
        shapeFailures = checked.failures;
        shapeWarnings = checked.warnings;
        for (const failure of shapeFailures) failures.push(failure);
        for (const warning of shapeWarnings) warnings.push(warning);
        if (presence.sequence !== true) failures.push('SEQUENCE_MISSING');
        for (const [name, present] of Object.entries(presence.indexes || {})) {
            if (present !== true) failures.push('INDEX_MISSING:' + name);
        }
    } else if (state.any) {
        migrationState = 'partial';
        failures.push('PARTIAL_MIGRATION:' + state.present.join(','));
        const missing = Object.keys(TABLE_NAMES).filter((key) => (presence.tables || {})[key] !== true);
        failures.push('PARTIAL_MIGRATION_MISSING:' + missing.join(','));
    } else {
        migrationState = 'absent';
        if (presence.sequence === true) failures.push('SEQUENCE_WITHOUT_TABLE');
        for (const [name, present] of Object.entries(presence.indexes || {})) {
            if (present === true) failures.push('INDEX_WITHOUT_TABLE:' + name);
        }
    }

    let sample = null;
    let sampleError = null;
    try {
        const result = db.one(helper, db.SAMPLE_SQL);
        if (result.sample) {
            sample = {
                anchorDate: result.anchorDate,
                sourceAccount: result.sample.sourceAccount,
                ownerName: result.sample.ownerName,
                currency: result.sample.currency,
                lastDate: result.sample.lastDate,
                dayRows: result.sample.dayRows,
            };
        } else {
            warnings.push('NO_SOURCE_SAMPLE_AVAILABLE');
            sample = { anchorDate: result.anchorDate || null };
        }
    } catch (error) {
        sampleError = { code: 'SAMPLE_QUERY_FAILED', detail: pgIdentifier(error) };
        warnings.push('SAMPLE_QUERY_FAILED');
    }

    const ok = failures.length === 0;
    const receipt = {
        at,
        phase: 'performance-goals 02 database preflight',
        ok,
        code: ok ? null : failures[0],
        failures,
        warnings,
        migration: { path: 'database/migrations/0029_performance_goals.sql', sha256: migrationSha256, bytes: migrationBuffer.length },
        target: {
            database: presence.database, role: presence.role, serverVersion: presence.serverVersion,
            schemaVersion: presence.schemaVersion, opsSchema: presence.opsSchema,
            opsSchemaUsage: presence.opsSchemaUsage, roles: presence.roles,
            adminMembership: presence.adminMembership, opsAppSchemaUsage: presence.opsAppSchemaUsage,
        },
        baseline: {
            schemaVersion: presence.schemaVersion,
            opsTables: presence.opsTables || [],
            unrelatedOpsTables: db.unrelatedOpsTables(presence.opsTables),
            roleNames: presence.roleNames || [],
        },
        migrationState,
        tables: { present: state.present, complete: state.complete, any: state.any },
        shape: summarizeShape(shape),
        sample,
        sampleError,
        effects: 'read-only: BEGIN READ ONLY statements and ROLLBACK; one bounded sample row; no migration, no role probe, no write',
    };
    writeReceipt(receipt);
    console.log(JSON.stringify({
        ok, code: receipt.code, failures, warnings, migrationState,
        tablesPresent: state.present, migrationSha256,
        receipt: path.relative(root, receiptPath),
    }));
    process.exitCode = ok ? 0 : 1;
}

try {
    main();
} catch (error) {
    const code = safeCode(error, 'PERFORMANCE_GOALS_PREFLIGHT_FAILED');
    try {
        writeReceipt({
            at: new Date().toISOString(), phase: 'performance-goals 02 database preflight', ok: false, code,
            effects: 'stopped before or at the first failing statement; no migration and no role probe were executed',
        });
    } catch (writeError) { /* a receipt failure must not mask the sanitized code below */ }
    console.error(code);
    process.exitCode = 1;
}
