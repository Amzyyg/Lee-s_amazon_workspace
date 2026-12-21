'use strict';

// STEP 03 PERFORMANCE ROSTER: apply migration 0041 EXACTLY ONCE, after the preflight receipt and a fresh absence recheck.
//
//   node .\deploy\local\performance-roster\03-db-apply.cjs
//
// The script refuses to run when the 02 receipt is missing/failed/stale, when 02 saw the 0041 objects already present
// (then only step 04 verification is allowed), when the migration file changed since 02, when the file itself does not
// have the expected incremental shape, or when any 0041 object already exists (then nothing is applied). A failed
// execution is re-read once and reported; it is NEVER retried. Nothing is dropped, deleted or altered, no role is
// assumed, and core.schema_version is not touched by 0041.
// States: applied / rolled-back / unknown-commit-present / applied-postcheck-failed (refusals use state=refused).
// Receipt: tmp/performance-roster-activation/03-apply.json (+ 03-apply-output.txt only after a confirmed commit marker).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { root, guarded, safeCode, safeError } = require('../performance-goals/remote.cjs');
const goalsDb = require('../performance-goals/goals-db.cjs');

const receiptDir = path.join(root, 'tmp/performance-roster-activation');
const receiptPath = path.join(receiptDir, '03-apply.json');
const outputPath = path.join(receiptDir, '03-apply-output.txt');
const preflightPath = path.join(receiptDir, '02-preflight.json');
const migrationRelPath = 'database/migrations/0041_performance_quarter_rosters.sql';
const migrationPath = path.join(root, migrationRelPath);
const commitMarker = 'MIGRATION_0041_COMMITTED';
const MAX_PREFLIGHT_AGE_MS = 30 * 60 * 1000;
const AUDIT_CONSTRAINT = 'performance_goal_audit_action_check';

const PRESENCE_SQL = `BEGIN READ ONLY;
SET LOCAL statement_timeout = '25s';
SELECT json_build_object(
 'database', current_database(),
 'role', current_user,
 'opsSchema', to_regnamespace('ops')::text,
 'seedTable', to_regclass('ops.performance_goal_roster_seed') IS NOT NULL,
 'rosterTable', to_regclass('ops.performance_goal_quarter_roster') IS NOT NULL,
 'namesOrdinal', EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname='ops' AND p.proname='performance_goal_quarter_names_ordinal'
      AND oidvectortypes(p.proargtypes) = 'text[]'),
 'dependencies', json_build_object(
   'person', to_regclass('ops.performance_goal_person') IS NOT NULL,
   'plan', to_regclass('ops.performance_goal_plan') IS NOT NULL,
   'target', to_regclass('ops.performance_goal_target') IS NOT NULL,
   'audit', to_regclass('ops.performance_goal_audit') IS NOT NULL,
   'listings', to_regclass('mart.listings') IS NOT NULL),
 'auditRows', CASE WHEN to_regclass('ops.performance_goal_audit') IS NULL THEN NULL
    ELSE (SELECT count(*) FROM ops.performance_goal_audit) END,
 'schemaVersion', (SELECT max(version) FROM core.schema_version)
)::text;
ROLLBACK;`;

// Only executed after the commit marker was seen (the two tables therefore exist).
const POSTCHECK_SQL = `BEGIN READ ONLY;
SET LOCAL statement_timeout = '60s';
SELECT json_build_object(
 'seedTable', to_regclass('ops.performance_goal_roster_seed') IS NOT NULL,
 'rosterTable', to_regclass('ops.performance_goal_quarter_roster') IS NOT NULL,
 'namesOrdinal', EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname='ops' AND p.proname='performance_goal_quarter_names_ordinal'
      AND oidvectortypes(p.proargtypes) = 'text[]'),
 'seedYears', (SELECT coalesce(json_agg(json_build_object('year', seed_year, 'rows', n) ORDER BY seed_year), '[]'::json) FROM (
    SELECT seed_year, count(*) AS n FROM ops.performance_goal_roster_seed GROUP BY seed_year) s),
 'seedTotal', (SELECT count(*) FROM ops.performance_goal_roster_seed),
 'rosterRows', (SELECT count(*) FROM ops.performance_goal_quarter_roster),
 'auditRows', (SELECT count(*) FROM ops.performance_goal_audit),
 'schemaVersion', (SELECT max(version) FROM core.schema_version)
)::text;
ROLLBACK;`;

function writeReceipt(value) {
    fs.mkdirSync(receiptDir, { recursive: true });
    fs.writeFileSync(receiptPath, JSON.stringify(value, null, 2));
}

function countOf(text, pattern) {
    const matches = text.match(pattern);
    return matches ? matches.length : 0;
}

// The file must stay a pure increment: two new tables, one predicate function, one replaced audit CHECK, no destructive
// statement of any kind, and it must end with COMMIT.
function checkMigrationFile(text) {
    const failures = [];
    const required = [
        'CREATE TABLE ops.performance_goal_roster_seed',
        'CREATE TABLE ops.performance_goal_quarter_roster',
        'CREATE FUNCTION ops.performance_goal_quarter_names_ordinal',
        'ALTER TABLE ops.performance_goal_audit DROP CONSTRAINT ' + AUDIT_CONSTRAINT,
        'ALTER TABLE ops.performance_goal_audit ADD CONSTRAINT ' + AUDIT_CONSTRAINT,
        'GRANT SELECT ON ops.performance_goal_roster_seed TO yfn_ops_app;',
        'GRANT SELECT, INSERT, UPDATE ON ops.performance_goal_quarter_roster TO yfn_ops_app;',
    ];
    const missing = required.filter((fragment) => !text.includes(fragment));
    if (missing.length > 0) failures.push('MIGRATION_FRAGMENT_MISSING');

    if (countOf(text, /\bCREATE TABLE\b/gi) !== 2) failures.push('MIGRATION_CREATE_TABLE_COUNT');
    if (countOf(text, /\bCREATE FUNCTION\b/gi) !== 1) failures.push('MIGRATION_CREATE_FUNCTION_COUNT');

    const dropConstraints = countOf(text, /\bDROP CONSTRAINT\b/gi);
    if (dropConstraints !== 1) failures.push('MIGRATION_DROP_CONSTRAINT_COUNT');
    const droppedNames = (text.match(/\bDROP CONSTRAINT\s+([A-Za-z0-9_]+)/gi) || [])
        .map((fragment) => fragment.replace(/\bDROP CONSTRAINT\s+/i, '').trim());
    if (droppedNames.length !== 1 || droppedNames[0] !== AUDIT_CONSTRAINT) {
        failures.push('MIGRATION_DROP_CONSTRAINT_TARGET');
    }
    if (/\bDROP\b(?!\s+CONSTRAINT)/i.test(text)) failures.push('MIGRATION_DESTRUCTIVE_DROP');
    if (/\bTRUNCATE\b/i.test(text)) failures.push('MIGRATION_TRUNCATE');
    if (/\bDELETE\b/i.test(text)) failures.push('MIGRATION_DELETE');
    // An UPDATE statement (not the UPDATE privilege inside the GRANT, not a comment) is refused.
    if (/(^|;)\s*UPDATE\b/im.test(text.replace(/--[^\n]*/g, ''))) failures.push('MIGRATION_UPDATE');
    if (!/COMMIT;\s*$/.test(text)) failures.push('MIGRATION_NO_TRAILING_COMMIT');
    return { ok: failures.length === 0, failures, missing, dropConstraints, droppedNames };
}

function objectState(presence) {
    const present = [
        ['seedTable', presence.seedTable === true],
        ['rosterTable', presence.rosterTable === true],
        ['namesOrdinal', presence.namesOrdinal === true],
    ].filter(([, value]) => value).map(([key]) => key);
    return { present, complete: present.length === 3, any: present.length > 0 };
}

// Compare the written seed rows with the counts step 02 previewed from the same SQL. Only counts are compared.
function seedMismatch(seedYears, preview) {
    const expected = new Map();
    expected.set(0, Number(preview.zeroYearOwners) || 0);
    for (const row of preview.planYears || []) expected.set(Number(row.year), Number(row.names) || 0);
    const actual = new Map();
    for (const row of seedYears || []) actual.set(Number(row.year), Number(row.rows) || 0);
    const expectedTotal = [...expected.values()].reduce((sum, value) => sum + value, 0);
    const actualTotal = [...actual.values()].reduce((sum, value) => sum + value, 0);
    if (expectedTotal !== actualTotal) return { year: null, expected: expectedTotal, actual: actualTotal };
    for (const [year, count] of expected) {
        if ((actual.get(year) || 0) !== count) return { year, expected: count, actual: actual.get(year) || 0 };
    }
    for (const [year, count] of actual) {
        if ((expected.get(year) || 0) !== count) return { year, expected: expected.get(year) || 0, actual: count };
    }
    return null;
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
            at, phase: 'performance-roster 03 apply', state: 'already-present', ok: false,
            code: 'ALREADY_PRESENT_RUN_VERIFY',
            migration: { path: migrationRelPath, sha256: before.migration.sha256 },
            effects: 'nothing executed: the preflight already saw both tables and the predicate function; run 04-db-verify.cjs instead of applying again',
        });
        process.exitCode = 1;
        return;
    }
    if (before.migrationState !== 'absent') throw safeError('PREFLIGHT_STATE_UNEXPECTED');
    if (!before.seedPreview || !Number.isFinite(Number(before.auditRows))) throw safeError('PREFLIGHT_RECEIPT_INVALID');

    const migrationBuffer = fs.readFileSync(migrationPath);
    const migrationSha256 = crypto.createHash('sha256').update(migrationBuffer).digest('hex');
    if (before.migration.sha256 !== migrationSha256) throw safeError('MIGRATION_CHANGED_SINCE_PREFLIGHT');
    const migration = migrationBuffer.toString('utf8').replace(/^\uFEFF/, '');
    const fileCheck = checkMigrationFile(migration);
    if (!fileCheck.ok) throw safeError('MIGRATION_FILE_UNEXPECTED:' + fileCheck.failures.join(','));

    // Fresh absence recheck: the preflight receipt alone is not enough for a write step.
    const fresh = goalsDb.one(helper, PRESENCE_SQL);
    if (fresh.database !== 'yfn_data' || fresh.role !== 'yfn_admin') throw safeError('TARGET_CHANGED');
    if (fresh.opsSchema !== 'ops') throw safeError('OPS_SCHEMA_MISSING');
    const dependencies = fresh.dependencies || {};
    const missingDependencies = ['person', 'plan', 'target', 'audit', 'listings']
        .filter((key) => dependencies[key] !== true);
    if (missingDependencies.length > 0) throw safeError('DEPENDENCY_MISSING:' + missingDependencies.join(','));
    const state = objectState(fresh);
    if (state.any) {
        writeReceipt({
            at, phase: 'performance-roster 03 apply', state: 'refused-present', ok: false,
            code: 'OBJECTS_ALREADY_PRESENT', objects: { present: state.present, complete: state.complete },
            migration: { path: migrationRelPath, sha256: migrationSha256 },
            effects: 'nothing executed: at least one 0041 object appeared after the preflight; run 04-db-verify.cjs and investigate before applying anything',
        });
        process.exitCode = 1;
        return;
    }
    if (Number(fresh.auditRows) !== Number(before.auditRows)) {
        writeReceipt({
            at, phase: 'performance-roster 03 apply', state: 'refused-baseline', ok: false,
            code: 'AUDIT_BASELINE_CHANGED',
            auditRows: { before: Number(before.auditRows), now: Number(fresh.auditRows) },
            migration: { path: migrationRelPath, sha256: migrationSha256 },
            effects: 'nothing executed: the audit row count moved since the preflight, so the post-check baseline is no longer valid; rerun 02',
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
            const after = goalsDb.one(helper, PRESENCE_SQL);
            presenceAfter = { present: objectState(after).present, complete: objectState(after).complete };
        } catch (error) { presenceAfter = null; }
        writeReceipt({
            at, phase: 'performance-roster 03 apply',
            state: presenceAfter && presenceAfter.complete ? 'unknown-commit-present' : 'rolled-back',
            ok: false, code: applyError, presenceAfter,
            migration: { path: migrationRelPath, sha256: migrationSha256 },
            effects: 'migration was sent once; the outcome was only re-read; nothing was retried, dropped or deleted',
        });
        process.exitCode = 1;
        return;
    }

    if (!output || !output.includes(commitMarker)) {
        let presenceAfter = null;
        try {
            const after = goalsDb.one(helper, PRESENCE_SQL);
            presenceAfter = { present: objectState(after).present, complete: objectState(after).complete };
        } catch (error) { presenceAfter = null; }
        writeReceipt({
            at, phase: 'performance-roster 03 apply',
            state: presenceAfter && presenceAfter.complete ? 'unknown-commit-present' : 'rolled-back',
            ok: false, code: 'COMMIT_UNKNOWN_READ_BEFORE_RETRY', presenceAfter,
            migration: { path: migrationRelPath, sha256: migrationSha256 },
            effects: 'migration was sent once without a visible commit marker; the outcome was only re-read once; nothing was retried, dropped or deleted',
        });
        process.exitCode = 1;
        return;
    }

    // Post-read: both tables must exist, the roster must be empty and the seed must match the 02 preview exactly.
    const after = goalsDb.one(helper, POSTCHECK_SQL);
    const postFailures = [];
    if (after.seedTable !== true) postFailures.push('SEED_TABLE_MISSING');
    if (after.rosterTable !== true) postFailures.push('ROSTER_TABLE_MISSING');
    if (after.namesOrdinal !== true) postFailures.push('NAMES_ORDINAL_MISSING');
    if (Number(after.rosterRows) !== 0) postFailures.push('ROSTER_NOT_EMPTY');
    const mismatch = seedMismatch(after.seedYears, before.seedPreview);
    if (mismatch) postFailures.push('SEED_COUNT_MISMATCH');
    if (Number(after.auditRows) !== Number(before.auditRows)) postFailures.push('AUDIT_ROW_COUNT_CHANGED');
    if (after.schemaVersion !== before.target.schemaVersion) postFailures.push('SCHEMA_VERSION_CHANGED');
    const ok = postFailures.length === 0;

    fs.writeFileSync(outputPath, output);
    writeReceipt({
        at, phase: 'performance-roster 03 apply', state: ok ? 'applied' : 'applied-postcheck-failed',
        ok,
        code: ok ? null : postFailures[0],
        failures: postFailures,
        commitMarkerSeen: commitMarker,
        migration: { path: migrationRelPath, sha256: migrationSha256, bytes: migrationBuffer.length },
        fileCheck: { createTables: 2, createFunctions: 1, dropConstraints: fileCheck.dropConstraints, droppedNames: fileCheck.droppedNames },
        objects: { complete: after.seedTable === true && after.rosterTable === true && after.namesOrdinal === true },
        seed: {
            total: Number(after.seedTotal),
            previewTotal: Number(before.seedPreview.total),
            previewYearZeroOwners: Number(before.seedPreview.zeroYearOwners),
            previewPlanYears: (before.seedPreview.planYears || []).length,
            seedYears: (after.seedYears || []).length,
            totalMatchesPreview: Number(after.seedTotal) === Number(before.seedPreview.total),
            mismatch,
        },
        rosterRows: Number(after.rosterRows),
        auditRows: { before: Number(before.auditRows), after: Number(after.auditRows) },
        schemaVersionBefore: before.target.schemaVersion,
        schemaVersionAfter: after.schemaVersion,
        preflightAt: before.at,
        effects: 'migration executed once in its own transaction; no business row beyond the frozen seed, no core.schema_version change, no drop, no role or configuration change',
    });
    console.log(JSON.stringify({
        ok, state: ok ? 'applied' : 'applied-postcheck-failed', failures: postFailures,
        migrationSha256, seedTotal: Number(after.seedTotal), rosterRows: Number(after.rosterRows),
        receipt: path.relative(root, receiptPath),
    }));
    process.exitCode = ok ? 0 : 1;
}

try {
    main();
} catch (error) {
    const code = safeCode(error, 'PERFORMANCE_ROSTER_APPLY_FAILED');
    try {
        writeReceipt({
            at: new Date().toISOString(), phase: 'performance-roster 03 apply', state: 'refused', ok: false, code,
            effects: 'refused before execution; nothing was applied, retried, dropped or deleted',
        });
    } catch (writeError) { /* a receipt failure must not mask the sanitized code below */ }
    console.error(code);
    process.exitCode = 1;
}
