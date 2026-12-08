'use strict';

// STEP 04 PERFORMANCE GOALS: verification of migration 0029 after the single apply (or after the preflight found the
// tables already present - then nothing is applied again and this step is the verification).
//
//   node .\deploy\local\performance-goals\04-db-verify.cjs
//
// 1) READ ONLY shape: all six tables present, exact column sets/types/nullability, constraint counts and key
//    definitions (the two nonnegative amount checks are matched per constraint definition and tolerate only the
//    version-specific numeric cast spelling of the zero literal; operator, threshold, column and NULL form must match),
//    index names, numeric(18,2) sales/profit amounts, owners, the grant matrix (yfn_ops_app SELECT/INSERT/UPDATE on the
//    four mutable tables, SELECT/INSERT only on transfer and audit, sequence USAGE; yfn_reader nothing) and an unchanged
//    core.schema_version plus an unchanged set of unrelated ops objects and roles. The read back CHECK definitions of
//    both amount columns are recorded in the receipt as nonsecret DDL evidence.
// 2) ROLLBACK-ONLY write wiring: SET LOCAL ROLE yfn_ops_app, insert person/source-identity/plan/target/transfer/audit
//    rows inside a transaction, update the mutable ones, read back, ROLLBACK TO SAVEPOINT, then assert zero leftover
//    rows as yfn_admin and that the table row counts did not change. The audit identity sequence may advance even though
//    the transaction is rolled back - that is normal PostgreSQL sequence behaviour and does not create a row.
// 3) Negative probes: UPDATE/DELETE on the append-only audit and transfer tables must be refused by PostgreSQL. A granted
//    privilege fails the step instead of being repaired.
// 4) READ ONLY reader replay: the dashboard fact/coverage/rate SQL shapes of PerformanceGoalQueries.Dashboard are
//    executed as yfn_reader for one bounded window (two months ending at the step-02 sample date) to catch a missing
//    column/grant/relation or a changed view shape. Only counts and currency codes are recorded, no business rows. The
//    reader has no USAGE on schema ops by design, so the "no goal privileges" assertion resolves the six relation OIDs
//    from pg_catalog and uses the (role, oid, privilege) overload; an unresolved OID fails the step instead of being
//    read as "no privilege".
// Receipt: tmp/performance-goals-activation/04-verify.json

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { root, guarded, safeCode, safeError, pgIdentifier, isPermissionDenied } = require('./remote.cjs');
const db = require('./goals-db.cjs');
const { checkShape, TABLE_NAMES } = require('./goals-shape.cjs');

const receiptDir = path.join(root, 'tmp/performance-goals-activation');
const receiptPath = path.join(receiptDir, '04-verify.json');
const preflightPath = path.join(receiptDir, '02-preflight.json');
const applyPath = path.join(receiptDir, '03-apply.json');
const migrationPath = path.join(root, 'database/migrations/0029_performance_goals.sql');

function writeReceipt(value) {
    fs.mkdirSync(receiptDir, { recursive: true });
    fs.writeFileSync(receiptPath, JSON.stringify(value, null, 2));
}

function monthStart(dateText) {
    const date = new Date(String(dateText) + 'T00:00:00Z');
    if (Number.isNaN(date.getTime())) return null;
    date.setUTCDate(1);
    return date.toISOString().slice(0, 10);
}

function previousMonthStart(dateText) {
    const date = new Date(String(dateText) + 'T00:00:00Z');
    if (Number.isNaN(date.getTime())) return null;
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() - 1);
    return date.toISOString().slice(0, 10);
}

function shapeFailuresOf(shape, owner) {
    return checkShape(shape, owner);
}

function main() {
    const helper = guarded();
    const at = new Date().toISOString();
    if (!fs.existsSync(preflightPath)) throw safeError('PREFLIGHT_RECEIPT_MISSING');
    const preflight = JSON.parse(fs.readFileSync(preflightPath, 'utf8'));
    if (preflight.ok !== true || !preflight.target || typeof preflight.target.schemaVersion !== 'number') {
        throw safeError('PREFLIGHT_RECEIPT_INVALID');
    }
    const applyReceipt = fs.existsSync(applyPath) ? JSON.parse(fs.readFileSync(applyPath, 'utf8')) : null;
    if (preflight.migrationState === 'absent' && (!applyReceipt || applyReceipt.ok !== true)) {
        throw safeError('APPLY_RECEIPT_MISSING_OR_FAILED');
    }
    const migrationSha256 = crypto.createHash('sha256').update(fs.readFileSync(migrationPath)).digest('hex');
    if (preflight.migration && preflight.migration.sha256 !== migrationSha256) {
        throw safeError('MIGRATION_CHANGED_SINCE_PREFLIGHT');
    }

    const failures = [];
    const warnings = [];

    const presence = db.one(helper, db.PRESENCE_SQL);
    if (presence.database !== 'yfn_data') failures.push('TARGET_DATABASE_UNEXPECTED');
    if (presence.role !== 'yfn_admin') failures.push('TARGET_ROLE_UNEXPECTED');
    if (presence.opsSchema !== 'ops') failures.push('OPS_SCHEMA_MISSING');
    const state = db.tableState(presence);
    if (!state.complete) {
        writeReceipt({
            at, phase: 'performance-goals 04 database verify', ok: false, code: 'NOT_APPLIED',
            failures: ['NOT_APPLIED:' + state.present.join(',')], tables: { present: state.present },
            effects: 'nothing probed: not all six tables exist; run 02/03 first and do not skip',
        });
        console.error('NOT_APPLIED');
        process.exitCode = 1;
        return;
    }

    const shape = db.one(helper, db.SHAPE_SQL);
    const checked = shapeFailuresOf(shape, presence.role);
    for (const failure of checked.failures) failures.push(failure);
    for (const warning of checked.warnings) warnings.push(warning);
    if (shape.schemaVersion !== preflight.target.schemaVersion) {
        failures.push('SCHEMA_VERSION_CHANGED:' + shape.schemaVersion + '/' + preflight.target.schemaVersion);
    }

    // Unrelated ops objects and roles must be exactly the ones the preflight recorded.
    const unrelatedNow = db.unrelatedOpsTables(presence.opsTables);
    const unrelatedBefore = Array.isArray(preflight.baseline && preflight.baseline.unrelatedOpsTables)
        ? preflight.baseline.unrelatedOpsTables : [];
    if (unrelatedNow.join('|') !== unrelatedBefore.join('|')) {
        failures.push('UNRELATED_OPS_TABLE_CHANGED');
    }
    const rolesBefore = new Set(Array.isArray(preflight.baseline && preflight.baseline.roleNames) ? preflight.baseline.roleNames : []);
    const addedRoles = (presence.roleNames || []).filter((role) => !rolesBefore.has(role));
    if (rolesBefore.size > 0 && addedRoles.length > 0) failures.push('ROLE_ADDED:' + addedRoles.join(','));

    const rowCountsBefore = shape.rowCounts || {};

    // ------------------------------------------------------------ rollback-only write wiring probe
    let roleProbe = { attempted: true, ok: false, code: null, detail: null };
    try {
        const phases = db.byPhase(helper, db.ROLE_PROBE_SQL);
        const readback = phases.readback || null;
        const leftover = phases.leftover || null;
        const readbackOk = Boolean(readback)
            && readback.currentUser === 'yfn_ops_app'
            && readback.persons === 2
            && readback.personUpdated === 1
            && readback.identities === 1
            && readback.plans === 2
            && readback.targetTransferred === 1
            && readback.transfers === 1
            && readback.audits === 3
            && readback.auditIdsDistinct === 3
            && readback.auditIdsPositive === 3;
        const leftoverOk = Boolean(leftover)
            && leftover.probePersons === 0 && leftover.probeIdentities === 0 && leftover.probePlans === 0
            && leftover.probeTargets === 0 && leftover.probeTransfers === 0 && leftover.probeAudits === 0;
        const totalBefore = Object.values(rowCountsBefore).reduce((sum, value) => sum + Number(value || 0), 0);
        const totalOk = Boolean(leftover) && Number(leftover.tableRows) === totalBefore;
        roleProbe = {
            attempted: true, ok: readbackOk && leftoverOk && totalOk,
            code: readbackOk && leftoverOk && totalOk ? null : 'ROLE_PROBE_MISMATCH',
            detail: null, readback, leftover, rowsUnchanged: totalOk,
        };
        if (!roleProbe.ok) failures.push('ROLE_PROBE_MISMATCH');
    } catch (error) {
        roleProbe = { attempted: true, ok: false, code: 'ROLE_PROBE_FAILED', detail: pgIdentifier(error) };
        failures.push('ROLE_PROBE_FAILED');
    }

    // ------------------------------------------------------------ append-only negative probes
    const denialProbes = [];
    for (const probe of ['auditUpdate', 'auditDelete', 'transferUpdate', 'transferDelete']) {
        let denied = false;
        let detail = null;
        try {
            helper.sql(db.denialSql(probe));
            denied = false;
        } catch (error) {
            denied = isPermissionDenied(error);
            detail = denied ? null : pgIdentifier(error);
        }
        if (!denied) failures.push('APPEND_ONLY_NOT_DENIED:' + probe);
        denialProbes.push({ probe, denied, detail });
    }

    // ------------------------------------------------------------ read-only reader replay
    const sampleDate = preflight.sample && /^\d{4}-\d{2}-\d{2}$/.test(String(preflight.sample.lastDate || ''))
        ? String(preflight.sample.lastDate) : null;
    const from = sampleDate ? previousMonthStart(sampleDate) : null;
    const to = sampleDate;
    const fromMonth = from;
    const toMonth = sampleDate ? monthStart(sampleDate) : null;
    let readerProbe = { attempted: false, ok: null, code: 'NO_SAMPLE_IDENTITY' };
    if (sampleDate && from && toMonth && preflight.sample.sourceAccount && preflight.sample.ownerName) {
        try {
            const result = db.one(helper, db.readerProbeSql({
                sourceAccount: preflight.sample.sourceAccount,
                ownerName: preflight.sample.ownerName,
                from, to, fromMonth, toMonth,
            }));
            const selectPrivileges = result.goalSelectPrivileges || {};
            const writePrivileges = result.goalWritePrivileges || {};
            const relationOids = result.goalRelationOids || {};
            // The privileges are read through catalog OIDs (the reader has no USAGE on ops), so the object set is
            // asserted separately: every OID must resolve and every privilege value must be the boolean false. A NULL
            // (missing relation) is not accepted as "no privilege".
            const tablesPresent = Object.keys(TABLE_NAMES).every((key) => /^\d+$/.test(String(relationOids[key] || '')));
            const readerClean = Object.keys(TABLE_NAMES).every((key) => selectPrivileges[key] === false
                && writePrivileges[key] === false);
            const ok = result.currentUser === 'yfn_reader' && tablesPresent && readerClean
                && Number(result.factRows) >= 1;
            readerProbe = {
                attempted: true, ok, code: ok ? null : 'READER_PROBE_FAILED',
                currentUser: result.currentUser, factRows: result.factRows,
                factMoneyCompleteRows: result.factMoneyCompleteRows, factCurrencies: result.factCurrencies,
                coverageRows: result.coverageRows, coverageProjectedDays: result.coverageProjectedDays,
                coverageUnprojectedDays: result.coverageUnprojectedDays, coverageAsOf: result.coverageAsOf,
                rateCells: result.rateCells, rateCurrencies: result.rateCurrencies,
                goalRelationOids: relationOids, goalSelectPrivileges: selectPrivileges,
                goalWritePrivileges: writePrivileges,
                window: { from, to, rateFromMonth: fromMonth, rateToMonth: toMonth },
                sample: { sourceAccount: preflight.sample.sourceAccount, ownerName: preflight.sample.ownerName },
            };
            if (!ok) failures.push('READER_PROBE_FAILED');
            if (Number(result.factRows) === 0) warnings.push('READER_PROBE_NO_FACT_ROWS');
            if (Number(result.coverageRows) === 0) warnings.push('READER_PROBE_NO_COVERAGE_ROWS:' + 'coverage unavailable for this window');
        } catch (error) {
            readerProbe = { attempted: true, ok: false, code: 'READER_PROBE_FAILED', detail: pgIdentifier(error) };
            failures.push('READER_PROBE_FAILED');
        }
    } else {
        warnings.push('READER_PROBE_NOT_ATTEMPTED_NO_SAMPLE');
    }

    // ------------------------------------------------------------ read-only leftover recheck
    const rowcheck = db.one(helper, db.ROWCHECK_SQL);
    const probeTotal = Object.values(rowcheck.probeRows || {}).reduce((sum, value) => sum + Number(value || 0), 0);
    if (probeTotal !== 0) failures.push('PROBE_ROWS_LEFT');
    const countsNow = rowcheck.rowCounts || {};
    if (JSON.stringify(countsNow) !== JSON.stringify(rowCountsBefore)) failures.push('ROW_COUNTS_CHANGED');

    const ok = failures.length === 0;
    const receipt = {
        at,
        phase: 'performance-goals 04 database verify',
        ok,
        code: ok ? null : failures[0],
        failures,
        warnings,
        migration: { path: 'database/migrations/0029_performance_goals.sql', sha256: migrationSha256, state: preflight.migrationState },
        applyReceiptState: applyReceipt ? applyReceipt.state || null : null,
        target: { database: presence.database, role: presence.role, serverVersion: presence.serverVersion,
            schemaVersion: shape.schemaVersion, schemaVersionBefore: preflight.target.schemaVersion },
        tables: { present: state.present, complete: state.complete, rowCounts: countsNow },
        shape: {
            columns: checked.failures.filter((code) => code.startsWith('COLUMN_')).length,
            constraintFailures: checked.failures.filter((code) => code.startsWith('CONSTRAINT_')).length,
            indexFailures: checked.failures.filter((code) => code.startsWith('INDEXES')).length,
            grantFailures: checked.failures.filter((code) => code.startsWith('GRANT') || code.startsWith('READER_PRIVILEGE')).length,
            numeric: shape.numeric || {},
            sequence: shape.sequence || {},
            owners: shape.owners || {},
            grants: shape.grants || {},
            // Exact nonsecret CHECK definitions of the two numeric amount columns as read back by pg_get_constraintdef
            // in this run (no fixture, no copy from the migration file), so the validator result can be confirmed.
            targetCheckDefinitions: (Array.isArray(shape.constraints && shape.constraints.target)
                ? shape.constraints.target : [])
                .filter((constraint) => constraint && constraint.type === 'c'
                    && /(sales_target|profit_target)/.test(String(constraint.definition || '')))
                .map((constraint) => ({ name: constraint.name, definition: constraint.definition })),
        },
        unrelatedObjects: { opsTables: unrelatedNow, rolesAdded: addedRoles },
        roleProbe,
        denialProbes,
        readerProbe,
        leftover: { probeRows: rowcheck.probeRows, rowCounts: countsNow },
        effects: 'read-only shape reads, one ROLLBACK-only yfn_ops_app write probe, four refused append-only probes, one read-only yfn_reader replay; no persisted row, no DDL, no drop, no role or configuration change',
        sequenceNote: 'the audit identity sequence may have advanced during the rolled-back probe; no audit row survives and nextval gaps are not a data change',
    };
    writeReceipt(receipt);
    console.log(JSON.stringify({
        ok, code: receipt.code, failures, warnings,
        roleProbeOk: roleProbe.ok, denialDenied: denialProbes.map((probe) => `${probe.probe}=${probe.denied}`).join(','),
        readerProbeOk: readerProbe.ok, probeRowsLeft: probeTotal,
        receipt: path.relative(root, receiptPath),
    }));
    process.exitCode = ok ? 0 : 1;
}

try {
    main();
} catch (error) {
    const code = safeCode(error, 'PERFORMANCE_GOALS_VERIFY_FAILED');
    try {
        writeReceipt({
            at: new Date().toISOString(), phase: 'performance-goals 04 database verify', ok: false, code,
            effects: 'stopped before or at the first failing statement; no persisted row was created',
        });
    } catch (writeError) { /* a receipt failure must not mask the sanitized code below */ }
    console.error(code);
    process.exitCode = 1;
}
