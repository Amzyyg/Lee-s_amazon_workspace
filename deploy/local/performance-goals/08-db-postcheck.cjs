'use strict';

// STEP 08 PERFORMANCE GOALS: READ-ONLY server postcheck after the HTTP verification. It proves that no probe residue was
// left behind and that nothing unrelated changed.
//
//   node .\deploy\local\performance-goals\08-db-postcheck.cjs
//
// Checks (all BEGIN READ ONLY ... ROLLBACK): the six tables still exist, every probe marker is absent (probe person ids,
// the probe source account, year 2099 rows, the probe transfer reason and the probe audit reason), the row counts equal
// the counts of step 04, core.schema_version is still the preflight value, the unrelated ops objects and the role list
// are unchanged. Nothing is written, dropped or repaired. Receipt: tmp/performance-goals-activation/08-postcheck.json

const fs = require('node:fs');
const path = require('node:path');
const { root, guarded, safeCode, safeError } = require('./remote.cjs');
const db = require('./goals-db.cjs');

const receiptDir = path.join(root, 'tmp/performance-goals-activation');
const receiptPath = path.join(receiptDir, '08-postcheck.json');
const preflightPath = path.join(receiptDir, '02-preflight.json');
const verifyPath = path.join(receiptDir, '04-verify.json');

function writeReceipt(value) {
    fs.mkdirSync(receiptDir, { recursive: true });
    fs.writeFileSync(receiptPath, JSON.stringify(value, null, 2));
}

function totalRows(rowCounts) {
    return Object.values(rowCounts || {}).reduce((sum, value) => sum + Number(value || 0), 0);
}

function main() {
    const helper = guarded();
    const at = new Date().toISOString();
    if (!fs.existsSync(preflightPath)) throw safeError('PREFLIGHT_RECEIPT_MISSING');
    if (!fs.existsSync(verifyPath)) throw safeError('VERIFY_RECEIPT_MISSING');
    const preflight = JSON.parse(fs.readFileSync(preflightPath, 'utf8'));
    const verify = JSON.parse(fs.readFileSync(verifyPath, 'utf8'));
    if (verify.ok !== true) throw safeError('VERIFY_NOT_OK');

    const failures = [];
    const presence = db.one(helper, db.PRESENCE_SQL);
    if (presence.database !== 'yfn_data') failures.push('TARGET_DATABASE_UNEXPECTED');
    if (presence.role !== 'yfn_admin') failures.push('TARGET_ROLE_UNEXPECTED');
    const state = db.tableState(presence);
    if (!state.complete) failures.push('TABLES_INCOMPLETE:' + state.present.join(','));

    if (presence.schemaVersion !== preflight.target.schemaVersion) {
        failures.push('SCHEMA_VERSION_CHANGED:' + presence.schemaVersion + '/' + preflight.target.schemaVersion);
    }
    const unrelatedBefore = Array.isArray(preflight.baseline && preflight.baseline.unrelatedOpsTables)
        ? preflight.baseline.unrelatedOpsTables : [];
    const unrelatedNow = db.unrelatedOpsTables(presence.opsTables);
    if (unrelatedNow.join('|') !== unrelatedBefore.join('|')) failures.push('UNRELATED_OPS_TABLE_CHANGED');
    const rolesBefore = new Set(Array.isArray(preflight.baseline && preflight.baseline.roleNames) ? preflight.baseline.roleNames : []);
    const addedRoles = (presence.roleNames || []).filter((role) => !rolesBefore.has(role));
    if (rolesBefore.size > 0 && addedRoles.length > 0) failures.push('ROLE_ADDED:' + addedRoles.join(','));
    const removedRoles = [...rolesBefore].filter((role) => !(presence.roleNames || []).includes(role));
    if (rolesBefore.size > 0 && removedRoles.length > 0) failures.push('ROLE_REMOVED:' + removedRoles.join(','));

    const rowcheck = db.one(helper, db.ROWCHECK_SQL);
    const probeRows = rowcheck.probeRows || {};
    const probeTotal = totalRows(probeRows);
    if (probeTotal !== 0) failures.push('PROBE_ROWS_LEFT');
    if (rowcheck.schemaVersion !== preflight.target.schemaVersion) {
        failures.push('SCHEMA_VERSION_CHANGED_AFTER_PROBES:' + rowcheck.schemaVersion);
    }
    const verifyCounts = (verify.leftover && verify.leftover.rowCounts) || (verify.tables && verify.tables.rowCounts) || null;
    const countsEqual = verifyCounts === null
        ? null
        : JSON.stringify(verifyCounts) === JSON.stringify(rowcheck.rowCounts);
    if (countsEqual === false) failures.push('ROW_COUNTS_CHANGED_SINCE_VERIFY');

    const ok = failures.length === 0;
    const receipt = {
        at,
        phase: 'performance-goals 08 database postcheck',
        ok,
        code: ok ? null : failures[0],
        failures,
        target: { database: presence.database, role: presence.role, schemaVersion: presence.schemaVersion },
        tables: { present: state.present, complete: state.complete, rowCounts: rowcheck.rowCounts },
        probeResidue: probeRows,
        rowCountsEqualVerify: countsEqual,
        unrelatedObjects: { opsTables: unrelatedNow, rolesAdded: addedRoles, rolesRemoved: removedRoles },
        effects: 'read-only: BEGIN READ ONLY statements and ROLLBACK; nothing written, dropped, repaired or re-applied',
    };
    writeReceipt(receipt);
    console.log(JSON.stringify({
        ok, code: receipt.code, failures, probeResidue: probeRows,
        rowCounts: rowcheck.rowCounts, rowCountsEqualVerify: countsEqual,
        receipt: path.relative(root, receiptPath),
    }));
    process.exitCode = ok ? 0 : 1;
}

try {
    main();
} catch (error) {
    const code = safeCode(error, 'PERFORMANCE_GOALS_POSTCHECK_FAILED');
    try {
        writeReceipt({
            at: new Date().toISOString(), phase: 'performance-goals 08 database postcheck', ok: false, code,
            effects: 'stopped at the first failing read; nothing written',
        });
    } catch (writeError) { /* a receipt failure must not mask the sanitized code below */ }
    console.error(code);
    process.exitCode = 1;
}
