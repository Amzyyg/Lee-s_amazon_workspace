'use strict';

// STEP 03 PERFORMANCE GOALS: apply migration 0029 EXACTLY ONCE, after the preflight receipt and a fresh absence recheck.
//
//   node .\deploy\local\performance-goals\03-db-apply.cjs
//
// The script refuses to run when the preflight receipt is missing/failed/stale, when the preflight saw the tables already
// present (then only step 04 verification is allowed), when the migration file changed since the preflight, or when any
// of the six objects already exists (then nothing is applied). A failed execution is re-read once and reported; it is
// NEVER retried. Nothing is dropped, deleted or altered, and core.schema_version is not touched by 0029.
// Receipt: tmp/performance-goals-activation/03-apply.json (+ 03-apply-output.txt only after a confirmed commit marker).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { root, guarded, safeCode, safeError } = require('./remote.cjs');
const db = require('./goals-db.cjs');

const receiptDir = path.join(root, 'tmp/performance-goals-activation');
const receiptPath = path.join(receiptDir, '03-apply.json');
const outputPath = path.join(receiptDir, '03-apply-output.txt');
const preflightPath = path.join(receiptDir, '02-preflight.json');
const migrationPath = path.join(root, 'database/migrations/0029_performance_goals.sql');
const commitMarker = 'MIGRATION_0029_COMMITTED';
const MAX_PREFLIGHT_AGE_MS = 30 * 60 * 1000;

function writeReceipt(value) {
    fs.mkdirSync(receiptDir, { recursive: true });
    fs.writeFileSync(receiptPath, JSON.stringify(value, null, 2));
}

function checkMigrationFile(text) {
    const required = [
        'CREATE TABLE ops.performance_goal_person',
        'CREATE TABLE ops.performance_goal_source_identity',
        'CREATE TABLE ops.performance_goal_plan',
        'CREATE TABLE ops.performance_goal_target',
        'CREATE TABLE ops.performance_goal_transfer',
        'CREATE TABLE ops.performance_goal_audit',
        'CREATE INDEX performance_goal_source_identity_claim',
        'CREATE UNIQUE INDEX performance_goal_source_identity_person_start',
        'CREATE INDEX performance_goal_audit_year_time',
        'CREATE INDEX performance_goal_audit_person_time',
        'GRANT SELECT, INSERT, UPDATE ON ops.performance_goal_person TO yfn_ops_app;',
        'GRANT SELECT, INSERT, UPDATE ON ops.performance_goal_source_identity TO yfn_ops_app;',
        'GRANT SELECT, INSERT, UPDATE ON ops.performance_goal_plan TO yfn_ops_app;',
        'GRANT SELECT, INSERT, UPDATE ON ops.performance_goal_target TO yfn_ops_app;',
        'GRANT SELECT, INSERT ON ops.performance_goal_transfer TO yfn_ops_app;',
        'GRANT SELECT, INSERT ON ops.performance_goal_audit TO yfn_ops_app;',
        'GRANT USAGE ON SEQUENCE ops.performance_goal_audit_audit_id_seq TO yfn_ops_app;',
    ];
    const missing = required.filter((fragment) => !text.includes(fragment));
    if (missing.length > 0) return { ok: false, missing };
    if (!/COMMIT;\s*$/.test(text)) return { ok: false, missing: ['COMMIT;'] };
    if (/\b(DROP|TRUNCATE|DELETE FROM)\b/i.test(text)) return { ok: false, missing: ['DESTRUCTIVE_STATEMENT'] };
    return { ok: true, missing: [] };
}

function main() {
    const helper = guarded();
    const at = new Date().toISOString();
    if (!fs.existsSync(preflightPath)) throw safeError('PREFLIGHT_RECEIPT_MISSING');
    const before = JSON.parse(fs.readFileSync(preflightPath, 'utf8'));
    if (before.ok !== true || !before.migration || !before.migration.sha256) {
        throw safeError('PREFLIGHT_RECEIPT_INVALID');
    }
    if (!Number.isFinite(Date.parse(before.at)) || Date.now() - Date.parse(before.at) > MAX_PREFLIGHT_AGE_MS) {
        throw safeError('PREFLIGHT_STALE');
    }
    if (before.migrationState === 'already-present') {
        writeReceipt({
            at, phase: 'performance-goals 03 apply', state: 'already-present', ok: false,
            code: 'ALREADY_PRESENT_RUN_VERIFY',
            migration: { path: 'database/migrations/0029_performance_goals.sql', sha256: before.migration.sha256 },
            effects: 'nothing executed: the preflight already saw all six objects; run 04-db-verify.cjs instead of applying again',
        });
        process.exitCode = 1;
        return;
    }
    if (before.migrationState !== 'absent') throw safeError('PREFLIGHT_STATE_UNEXPECTED');

    const migrationBuffer = fs.readFileSync(migrationPath);
    const migrationSha256 = crypto.createHash('sha256').update(migrationBuffer).digest('hex');
    if (before.migration.sha256 !== migrationSha256) throw safeError('MIGRATION_CHANGED_SINCE_PREFLIGHT');
    const migration = migrationBuffer.toString('utf8').replace(/^\uFEFF/, '');
    const fileCheck = checkMigrationFile(migration);
    if (!fileCheck.ok) throw safeError('MIGRATION_FILE_UNEXPECTED:' + fileCheck.missing.join(','));

    // Fresh absence recheck: the preflight receipt alone is not enough for a write step.
    const fresh = db.one(helper, db.PRESENCE_SQL);
    if (fresh.database !== 'yfn_data' || fresh.role !== 'yfn_admin') throw safeError('TARGET_CHANGED');
    if (fresh.opsSchema !== 'ops') throw safeError('OPS_SCHEMA_MISSING');
    const state = db.tableState(fresh);
    if (state.any) {
        writeReceipt({
            at, phase: 'performance-goals 03 apply', state: 'refused-present', ok: false,
            code: 'OBJECTS_ALREADY_PRESENT', tables: { present: state.present, complete: state.complete },
            migration: { path: 'database/migrations/0029_performance_goals.sql', sha256: migrationSha256 },
            effects: 'nothing executed: at least one goal object appeared after the preflight; run 04-db-verify.cjs and investigate before applying anything',
        });
        process.exitCode = 1;
        return;
    }

    let output = null;
    let applyError = null;
    try {
        output = helper.sql(migration + "\nSELECT '" + commitMarker + "';\n");
    } catch (error) {
        applyError = 'MIGRATION_EXECUTION_FAILED';
    }

    if (applyError) {
        // Ambiguous outcome: read the presence exactly once, report, STOP. No retry, no drop.
        let presenceAfter = null;
        try {
            const after = db.one(helper, db.PRESENCE_SQL);
            presenceAfter = { present: db.tableState(after).present, complete: db.tableState(after).complete };
        } catch (error) { presenceAfter = null; }
        writeReceipt({
            at, phase: 'performance-goals 03 apply',
            state: presenceAfter && presenceAfter.complete ? 'unknown-commit-present'
                : presenceAfter ? 'rolled-back' : 'unknown',
            ok: false, code: applyError, presenceAfter,
            migration: { path: 'database/migrations/0029_performance_goals.sql', sha256: migrationSha256 },
            effects: 'migration was sent once; the outcome was only re-read; nothing was retried, dropped or deleted',
        });
        process.exitCode = 1;
        return;
    }

    if (!output || !output.includes(commitMarker)) {
        let presenceAfter = null;
        try {
            const after = db.one(helper, db.PRESENCE_SQL);
            presenceAfter = { present: db.tableState(after).present, complete: db.tableState(after).complete };
        } catch (error) { presenceAfter = null; }
        writeReceipt({
            at, phase: 'performance-goals 03 apply',
            state: presenceAfter && presenceAfter.complete ? 'commit-marker-missing-table-present'
                : 'commit-marker-missing-table-absent',
            ok: false, code: 'COMMIT_UNKNOWN_READ_BEFORE_RETRY', presenceAfter,
            migration: { path: 'database/migrations/0029_performance_goals.sql', sha256: migrationSha256 },
            effects: 'migration was sent once without a visible commit marker; the outcome was only re-read once; nothing was retried, dropped or deleted',
        });
        process.exitCode = 1;
        return;
    }

    // Post-read: the six objects must exist and must be empty (the migration seeds no row and creates no business fact).
    const afterPresence = db.one(helper, db.PRESENCE_SQL);
    const complete = db.hasAllTables(afterPresence);
    const shape = db.one(helper, db.SHAPE_SQL);
    const rowCounts = shape.rowCounts || {};
    const seeded = Object.values(rowCounts).some((count) => Number(count) !== 0);
    const schemaVersionUnchanged = shape.schemaVersion === before.target.schemaVersion;
    const postFailures = [];
    if (!complete) postFailures.push('TABLES_INCOMPLETE_AFTER_APPLY');
    if (seeded) postFailures.push('UNEXPECTED_SEEDED_ROWS');
    if (!schemaVersionUnchanged) postFailures.push('SCHEMA_VERSION_CHANGED');
    const ok = postFailures.length === 0;

    fs.writeFileSync(outputPath, output);
    writeReceipt({
        at, phase: 'performance-goals 03 apply', state: ok ? 'applied' : 'applied-postcheck-failed',
        ok,
        code: ok ? null : postFailures[0],
        failures: postFailures,
        commitMarkerSeen: commitMarker,
        migration: { path: 'database/migrations/0029_performance_goals.sql', sha256: migrationSha256, bytes: migrationBuffer.length },
        tables: { complete },
        rowCounts,
        schemaVersionBefore: before.target.schemaVersion,
        schemaVersionAfter: shape.schemaVersion,
        preflightAt: before.at,
        effects: 'migration executed once in its own transaction; no business row, no core.schema_version change, no drop, no role or configuration change',
    });
    console.log(JSON.stringify({
        ok, state: ok ? 'applied' : 'applied-postcheck-failed', failures: postFailures,
        migrationSha256, rowCounts, receipt: path.relative(root, receiptPath),
    }));
    process.exitCode = ok ? 0 : 1;
}

try {
    main();
} catch (error) {
    const code = safeCode(error, 'PERFORMANCE_GOALS_APPLY_FAILED');
    try {
        writeReceipt({
            at: new Date().toISOString(), phase: 'performance-goals 03 apply', state: 'refused', ok: false, code,
            effects: 'refused before execution; nothing was applied, retried, dropped or deleted',
        });
    } catch (writeError) { /* a receipt failure must not mask the sanitized code below */ }
    console.error(code);
    process.exitCode = 1;
}
