'use strict';

// STEP 04 PERFORMANCE ROSTER: verification of migration 0041 after the single apply (or after the preflight found the
// 0041 objects already present - then nothing is applied again and this step is the verification).
//
//   node .\deploy\local\performance-roster\04-db-verify.cjs
//
// 1) READ ONLY shape: both tables present, exact column sets/types/nullability/default presence, primary key definitions,
//    the five roster CHECKs (including both ordinal predicate calls and the disjointness check), the two seed CHECKs, the
//    predicate function (boolean, IMMUTABLE, text[] argument), the exact grant matrix (yfn_ops_app: seed SELECT only;
//    quarter roster SELECT/INSERT/UPDATE; function EXECUTE; yfn_reader and yfn_collector nothing; PUBLIC no EXECUTE), the
//    audit action CHECK now holding the eleven actions, unchanged core.schema_version and the row-count baseline.
//    Constraint definitions are compared in memory and only their sha256 is stored in the receipt.
// 2) ROLLBACK-ONLY write probes as yfn_ops_app: one sorted roster row is inserted and updated (accepted and read back), an
//    unsorted array and an overlapping array are refused by the CHECKs, an audit row with action quarterRosterAdded is
//    accepted, an audit row with an unknown action is refused, and an INSERT into the SELECT-only seed table is refused.
//    Every probe is its own transaction ending in ROLLBACK.
// 3) READ ONLY residue check: zero probe rows survive and the row counts are the ones the shape read recorded. The audit
//    identity sequence may have advanced during the rolled-back probe - normal PostgreSQL behaviour, no row survives.
// Receipt: tmp/performance-roster-activation/04-verify.json (counts, states, hashes and codes only).
//
// No statement persists anything, drops anything, changes a role or a grant, and no operator/person name is selected.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { root, guarded, safeCode, safeError, pgIdentifier, isPermissionDenied } = require('../performance-goals/remote.cjs');
const goalsDb = require('../performance-goals/goals-db.cjs');

const receiptDir = path.join(root, 'tmp/performance-roster-activation');
const receiptPath = path.join(receiptDir, '04-verify.json');
const preflightPath = path.join(receiptDir, '02-preflight.json');
const applyPath = path.join(receiptDir, '03-apply.json');
const migrationRelPath = 'database/migrations/0041_performance_quarter_rosters.sql';
const migrationPath = path.join(root, migrationRelPath);
const AUDIT_CONSTRAINT = 'performance_goal_audit_action_check';
const SEED_TABLE = 'performance_goal_roster_seed';
const ROSTER_TABLE = 'performance_goal_quarter_roster';
const PROBE_YEAR = 2099;
const PROBE_REASON = 'probe 0041 roster verification';

const ALL_AUDIT_ACTIONS = [
    'personCreated', 'personUpdated', 'sourceIdentityAdded', 'sourceIdentityEnded',
    'rosterChanged', 'targetsSaved', 'transferOut', 'transferIn',
    'quarterRosterAdded', 'quarterRosterRemoved', 'quarterRosterRestored',
];
const LEGACY_AUDIT_ACTIONS = ALL_AUDIT_ACTIONS.slice(0, 8);

const SHAPE_SQL = `BEGIN READ ONLY;
SET LOCAL statement_timeout = '25s';
SELECT json_build_object(
 'database', current_database(),
 'role', current_user,
 'serverVersion', current_setting('server_version'),
 'schemaVersion', (SELECT max(version) FROM core.schema_version),
 'objects', json_build_object(
   'seedTable', to_regclass('ops.${SEED_TABLE}') IS NOT NULL,
   'rosterTable', to_regclass('ops.${ROSTER_TABLE}') IS NOT NULL),
 'columns', (SELECT json_object_agg(key, cols) FROM (
    SELECT CASE table_name WHEN '${SEED_TABLE}' THEN 'seed' ELSE 'roster' END AS key,
      json_agg(json_build_object('name', column_name, 'type', data_type, 'udt', udt_name,
        'nullable', is_nullable, 'hasDefault', column_default IS NOT NULL) ORDER BY ordinal_position) AS cols
    FROM information_schema.columns
    WHERE table_schema='ops' AND table_name IN ('${SEED_TABLE}','${ROSTER_TABLE}')
    GROUP BY table_name) c),
 'constraints', (SELECT json_object_agg(key, items) FROM (
    SELECT CASE c.relname WHEN '${SEED_TABLE}' THEN 'seed' ELSE 'roster' END AS key,
      json_agg(json_build_object('name', con.conname, 'type', con.contype,
        'definition', pg_get_constraintdef(con.oid),
        'sha256', encode(sha256(convert_to(pg_get_constraintdef(con.oid), 'UTF8')), 'hex')) ORDER BY con.conname) AS items
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname='ops' AND c.relname IN ('${SEED_TABLE}','${ROSTER_TABLE}')
    GROUP BY c.relname) x),
 'grants', (SELECT json_object_agg(rel, g) FROM (
    SELECT rel, json_build_object(
      'appSelect', has_table_privilege('yfn_ops_app','ops.'||rel,'SELECT'),
      'appInsert', has_table_privilege('yfn_ops_app','ops.'||rel,'INSERT'),
      'appUpdate', has_table_privilege('yfn_ops_app','ops.'||rel,'UPDATE'),
      'appDelete', has_table_privilege('yfn_ops_app','ops.'||rel,'DELETE'),
      'appTruncate', has_table_privilege('yfn_ops_app','ops.'||rel,'TRUNCATE'),
      'appReferences', has_table_privilege('yfn_ops_app','ops.'||rel,'REFERENCES'),
      'appTrigger', has_table_privilege('yfn_ops_app','ops.'||rel,'TRIGGER'),
      'readerSelect', has_table_privilege('yfn_reader','ops.'||rel,'SELECT'),
      'readerInsert', has_table_privilege('yfn_reader','ops.'||rel,'INSERT'),
      'readerUpdate', has_table_privilege('yfn_reader','ops.'||rel,'UPDATE'),
      'readerDelete', has_table_privilege('yfn_reader','ops.'||rel,'DELETE'),
      'collectorRoleExists', EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector'),
      'collectorSelect', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector')
        THEN has_table_privilege('yfn_collector','ops.'||rel,'SELECT') ELSE false END,
      'collectorInsert', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector')
        THEN has_table_privilege('yfn_collector','ops.'||rel,'INSERT') ELSE false END,
      'collectorUpdate', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector')
        THEN has_table_privilege('yfn_collector','ops.'||rel,'UPDATE') ELSE false END,
      'collectorDelete', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector')
        THEN has_table_privilege('yfn_collector','ops.'||rel,'DELETE') ELSE false END) AS g
    FROM (VALUES ('${SEED_TABLE}'), ('${ROSTER_TABLE}')) v(rel)) z),
 'publicSeedAny', (SELECT coalesce(bool_or(a.grantee = 0), false)
    FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    WHERE c.oid = to_regclass('ops.${SEED_TABLE}')),
 'publicRosterAny', (SELECT coalesce(bool_or(a.grantee = 0), false)
    FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    WHERE c.oid = to_regclass('ops.${ROSTER_TABLE}')),
 'publicFunctionExecute', coalesce((SELECT bool_or(a.grantee = 0 AND a.privilege_type = 'EXECUTE')
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.oid = (SELECT pr.oid FROM pg_proc pr JOIN pg_namespace n ON n.oid = pr.pronamespace
       WHERE n.nspname='ops' AND pr.proname='performance_goal_quarter_names_ordinal'
         AND oidvectortypes(pr.proargtypes) = 'text[]')), false),
 'function', (SELECT json_build_object(
    'returns', p.prorettype::regtype::text,
    'volatility', p.provolatile::text,
    'arguments', oidvectortypes(p.proargtypes),
    'appExecute', has_function_privilege('yfn_ops_app', p.oid, 'EXECUTE'),
    'readerExecute', has_function_privilege('yfn_reader', p.oid, 'EXECUTE'),
    'collectorExecute', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector')
      THEN has_function_privilege('yfn_collector', p.oid, 'EXECUTE') ELSE false END)
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname='ops' AND p.proname='performance_goal_quarter_names_ordinal'
      AND oidvectortypes(p.proargtypes) = 'text[]'),
 'auditCheckExists', EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid='ops.performance_goal_audit'::regclass AND conname='${AUDIT_CONSTRAINT}'),
 'auditActions', (SELECT coalesce(json_agg(token ORDER BY token), '[]'::json) FROM (
    SELECT DISTINCT (regexp_matches(pg_get_constraintdef(c.oid), '''([A-Za-z]+)''', 'g'))[1] AS token
    FROM pg_constraint c
    WHERE c.conrelid='ops.performance_goal_audit'::regclass AND c.conname='${AUDIT_CONSTRAINT}') t),
 'rowCounts', json_build_object(
   'seed', (SELECT count(*) FROM ops.${SEED_TABLE}),
   'roster', (SELECT count(*) FROM ops.${ROSTER_TABLE}),
   'audit', (SELECT count(*) FROM ops.performance_goal_audit))
)::text;
ROLLBACK;`;

// Rolled-back positive probe: a sorted, disjoint pair of arrays is accepted, revision can be updated, and the readback
// happens as yfn_ops_app inside the same transaction.
const ROSTER_PROBE_SQL = `BEGIN;
SET LOCAL statement_timeout = '25s';
SET LOCAL ROLE yfn_ops_app;
INSERT INTO ops.${ROSTER_TABLE} (year, quarter, active_names, removed_names)
  VALUES (${PROBE_YEAR}, 1, ARRAY['probe-0041-a','probe-0041-b']::text[], ARRAY['probe-0041-c']::text[]);
UPDATE ops.${ROSTER_TABLE} SET revision = revision + 1 WHERE year = ${PROBE_YEAR} AND quarter = 1;
SELECT json_build_object(
 'phase', 'rosterReadback',
 'currentUser', current_user,
 'rows', (SELECT count(*) FROM ops.${ROSTER_TABLE} WHERE year = ${PROBE_YEAR}),
 'revision', (SELECT max(revision) FROM ops.${ROSTER_TABLE} WHERE year = ${PROBE_YEAR} AND quarter = 1))::text;
ROLLBACK;`;

// Refused CHECK probes. The marker row only comes back if PostgreSQL accepted the row, so a silently accepted insert is
// caught even when psql continues after an error.
function rosterRejectSql(active, removed) {
    return `BEGIN;
SET LOCAL statement_timeout = '20s';
SET LOCAL ROLE yfn_ops_app;
INSERT INTO ops.${ROSTER_TABLE} (year, quarter, active_names, removed_names)
  VALUES (${PROBE_YEAR}, 2, ${active}::text[], ${removed}::text[]);
SELECT 'PROBE_0041_ACCEPTED';
ROLLBACK;`;
}

const SEED_DENIAL_SQL = `BEGIN;
SET LOCAL statement_timeout = '20s';
SET LOCAL ROLE yfn_ops_app;
INSERT INTO ops.${SEED_TABLE} (seed_year, operator_name) VALUES (${PROBE_YEAR}, 'probe-0041-seed');
SELECT 'PROBE_0041_ACCEPTED';
ROLLBACK;`;

function auditProbeSql(action) {
    return `BEGIN;
SET LOCAL statement_timeout = '25s';
SET LOCAL ROLE yfn_ops_app;
INSERT INTO ops.performance_goal_audit (actor, action, year, month, person_id, related_person_id, revision, reason)
  VALUES ('local-preview', '${action}', ${PROBE_YEAR}, 1, NULL, NULL, 1, '${PROBE_REASON}');
SELECT json_build_object(
 'phase', 'auditReadback',
 'currentUser', current_user,
 'rows', (SELECT count(*) FROM ops.performance_goal_audit
    WHERE year = ${PROBE_YEAR} AND action = '${action}' AND reason = '${PROBE_REASON}'))::text;
ROLLBACK;`;
}

const AUDIT_DENIAL_SQL = `BEGIN;
SET LOCAL statement_timeout = '20s';
SET LOCAL ROLE yfn_ops_app;
INSERT INTO ops.performance_goal_audit (actor, action, year, month, person_id, related_person_id, revision, reason)
  VALUES ('local-preview', 'quarterRosterBogus', ${PROBE_YEAR}, 1, NULL, NULL, 1, '${PROBE_REASON}');
SELECT 'PROBE_0041_ACCEPTED';
ROLLBACK;`;

const RESIDUE_SQL = `BEGIN READ ONLY;
SET LOCAL statement_timeout = '25s';
SELECT json_build_object(
 'rosterProbeRows', (SELECT count(*) FROM ops.${ROSTER_TABLE} WHERE year = ${PROBE_YEAR}),
 'rosterRows', (SELECT count(*) FROM ops.${ROSTER_TABLE}),
 'auditProbeRows', (SELECT count(*) FROM ops.performance_goal_audit
    WHERE year = ${PROBE_YEAR} AND reason = '${PROBE_REASON}'),
 'auditRows', (SELECT count(*) FROM ops.performance_goal_audit),
 'seedRows', (SELECT count(*) FROM ops.${SEED_TABLE}))::text;
ROLLBACK;`;

function writeReceipt(value) {
    fs.mkdirSync(receiptDir, { recursive: true });
    fs.writeFileSync(receiptPath, JSON.stringify(value, null, 2));
}

function sortedActions(list) {
    return (Array.isArray(list) ? list : []).map((item) => String(item)).sort();
}

function sameSet(left, right) {
    return left.length === right.length && left.every((value, index) => value === right[index]);
}

const EXPECTED_COLUMNS = {
    seed: [
        { name: 'seed_year', type: 'integer', udt: 'int4', nullable: 'NO', hasDefault: false },
        { name: 'operator_name', type: 'text', udt: 'text', nullable: 'NO', hasDefault: false },
    ],
    roster: [
        { name: 'year', type: 'integer', udt: 'int4', nullable: 'NO', hasDefault: false },
        { name: 'quarter', type: 'smallint', udt: 'int2', nullable: 'NO', hasDefault: false },
        { name: 'revision', type: 'bigint', udt: 'int8', nullable: 'NO', hasDefault: true },
        { name: 'active_names', type: 'ARRAY', udt: '_text', nullable: 'NO', hasDefault: false },
        { name: 'removed_names', type: 'ARRAY', udt: '_text', nullable: 'NO', hasDefault: false },
        { name: 'created_at', type: 'timestamp with time zone', udt: 'timestamptz', nullable: 'NO', hasDefault: true },
        { name: 'updated_at', type: 'timestamp with time zone', udt: 'timestamptz', nullable: 'NO', hasDefault: true },
    ],
};

function checkColumns(shape, failures) {
    for (const [key, expected] of Object.entries(EXPECTED_COLUMNS)) {
        const actual = ((shape.columns || {})[key] || []).map((column) => ({
            name: column.name, type: column.type, udt: column.udt,
            nullable: column.nullable, hasDefault: column.hasDefault === true,
        }));
        if (JSON.stringify(actual) !== JSON.stringify(expected)) failures.push('COLUMN_SHAPE:' + key);
    }
}

function checkConstraints(shape, failures) {
    const seed = (shape.constraints || {}).seed || [];
    const roster = (shape.constraints || {}).roster || [];
    const of = (list, type) => list.filter((item) => item.type === type);
    const definitions = (list) => list.map((item) => String(item.definition || '').toLowerCase()).join(' | ');

    if (of(seed, 'p').length !== 1 || !/^primary key \(seed_year, operator_name\)$/.test(String(of(seed, 'p')[0].definition || '').toLowerCase())) {
        failures.push('PRIMARY_KEY:seed');
    }
    if (of(roster, 'p').length !== 1 || !/^primary key \(year, quarter\)$/.test(String(of(roster, 'p')[0].definition || '').toLowerCase())) {
        failures.push('PRIMARY_KEY:roster');
    }
    if (of(seed, 'c').length !== 2) failures.push('CHECK_COUNT:seed');
    if (of(roster, 'c').length !== 6) failures.push('CHECK_COUNT:roster'); // year, quarter, revision, active_names, removed_names, disjoint

    const seedChecks = definitions(of(seed, 'c'));
    if (!/seed_year/.test(seedChecks) || !/2100/.test(seedChecks)) failures.push('CHECK_SEED_YEAR_RANGE');
    if (!/length/.test(seedChecks) || !/operator_name/.test(seedChecks)) failures.push('CHECK_SEED_NAME_LENGTH');

    const rosterChecks = definitions(of(roster, 'c'));
    const ordinalCalls = (rosterChecks.match(/performance_goal_quarter_names_ordinal/g) || []).length;
    if (ordinalCalls !== 2) failures.push('CHECK_ORDINAL_PREDICATE');
    if (!/active_names/.test(rosterChecks) || !/removed_names/.test(rosterChecks)) failures.push('CHECK_DISJOINT_COLUMNS');
    if (!/revision/.test(rosterChecks)) failures.push('CHECK_REVISION_POSITIVE');
    if (!/quarter/.test(rosterChecks) || !/2000/.test(rosterChecks)) failures.push('CHECK_ROSTER_BOUNDS');
}

function checkGrants(shape, failures) {
    const grants = shape.grants || {};
    const seed = grants[SEED_TABLE] || {};
    const roster = grants[ROSTER_TABLE] || {};
    const allowed = (matrix) => matrix.appSelect === true && matrix.appInsert === false && matrix.appUpdate === false
        && matrix.appDelete === false && matrix.appTruncate === false && matrix.appReferences === false
        && matrix.appTrigger === false;
    if (!allowed(seed)) failures.push('GRANT_SEED_SELECT_ONLY');
    if (!(roster.appSelect === true && roster.appInsert === true && roster.appUpdate === true
        && roster.appDelete === false && roster.appTruncate === false
        && roster.appReferences === false && roster.appTrigger === false)) {
        failures.push('GRANT_ROSTER_SELECT_INSERT_UPDATE');
    }
    for (const matrix of [seed, roster]) {
        for (const key of ['readerSelect', 'readerInsert', 'readerUpdate', 'readerDelete',
            'collectorSelect', 'collectorInsert', 'collectorUpdate', 'collectorDelete']) {
            if (matrix[key] !== false) failures.push('GRANT_UNEXPECTED:' + key);
        }
    }
    if (shape.publicSeedAny !== false) failures.push('PUBLIC_PRIVILEGE:seed');
    if (shape.publicRosterAny !== false) failures.push('PUBLIC_PRIVILEGE:roster');
    if (shape.publicFunctionExecute !== false) failures.push('PUBLIC_EXECUTE:function');
}

function checkFunction(shape, failures) {
    const fn = shape.function || null;
    if (!fn) {
        failures.push('FUNCTION_MISSING');
        return;
    }
    if (String(fn.returns) !== 'boolean') failures.push('FUNCTION_RETURNS');
    if (String(fn.volatility) !== 'i') failures.push('FUNCTION_NOT_IMMUTABLE');
    if (String(fn.arguments) !== 'text[]') failures.push('FUNCTION_ARGUMENTS');
    if (fn.appExecute !== true) failures.push('FUNCTION_APP_EXECUTE_MISSING');
    if (fn.readerExecute !== false) failures.push('FUNCTION_READER_EXECUTE');
    if (fn.collectorExecute !== false) failures.push('FUNCTION_COLLECTOR_EXECUTE');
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
    // 12-10: 03 committed (marker seen) but its post-check compared pg_get_function_identity_arguments ('names text[]')
    // with 'text[]' and wrongly reported NAMES_ORDINAL_MISSING. That exact, sole failure is accepted here; 04 re-verifies
    // the function itself with the corrected check.
    const knownFalseNegative = applyReceipt && applyReceipt.state === 'applied-postcheck-failed'
        && applyReceipt.commitMarkerSeen === 'MIGRATION_0041_COMMITTED'
        && Array.isArray(applyReceipt.failures) && applyReceipt.failures.join(',') === 'NAMES_ORDINAL_MISSING';
    if (preflight.migrationState === 'absent' && (!applyReceipt || (applyReceipt.ok !== true && !knownFalseNegative))) {
        throw safeError('APPLY_RECEIPT_MISSING_OR_FAILED');
    }
    const migrationSha256 = crypto.createHash('sha256').update(fs.readFileSync(migrationPath)).digest('hex');
    if (preflight.migration && preflight.migration.sha256 !== migrationSha256) {
        throw safeError('MIGRATION_CHANGED_SINCE_PREFLIGHT');
    }

    const failures = [];
    const warnings = [];

    const shape = goalsDb.one(helper, SHAPE_SQL);
    if (shape.database !== 'yfn_data') failures.push('TARGET_DATABASE_UNEXPECTED');
    if (shape.role !== 'yfn_admin') failures.push('TARGET_ROLE_UNEXPECTED');
    if (!shape.objects || shape.objects.seedTable !== true) failures.push('SEED_TABLE_MISSING');
    if (!shape.objects || shape.objects.rosterTable !== true) failures.push('ROSTER_TABLE_MISSING');
    if (failures.length > 0) {
        writeReceipt({
            at, phase: 'performance-roster 04 database verify', ok: false, code: 'NOT_APPLIED',
            failures, objects: shape.objects || null,
            effects: 'nothing probed: both 0041 objects must exist; run 02/03 first and do not skip',
        });
        console.error('NOT_APPLIED');
        process.exitCode = 1;
        return;
    }

    checkColumns(shape, failures);
    checkConstraints(shape, failures);
    checkGrants(shape, failures);
    checkFunction(shape, failures);

    const found = sortedActions(shape.auditActions);
    const expected = ALL_AUDIT_ACTIONS.slice().sort();
    const legacyOnly = sameSet(found, LEGACY_AUDIT_ACTIONS.slice().sort());
    if (shape.auditCheckExists !== true) failures.push('AUDIT_ACTION_CHECK_MISSING');
    if (legacyOnly) failures.push('AUDIT_ACTIONS_NOT_WIDENED');
    if (!sameSet(found, expected)) failures.push('AUDIT_ACTIONS_UNEXPECTED');

    if (shape.schemaVersion !== preflight.target.schemaVersion) {
        failures.push('SCHEMA_VERSION_CHANGED:' + shape.schemaVersion + '/' + preflight.target.schemaVersion);
    }

    const rowCountsBefore = shape.rowCounts || {};
    if (Number(rowCountsBefore.roster) !== 0) failures.push('ROSTER_NOT_EMPTY');
    if (preflight.seedPreview && Number.isFinite(Number(preflight.seedPreview.total))
        && Number(rowCountsBefore.seed) !== Number(preflight.seedPreview.total)) {
        failures.push('SEED_TOTAL_UNEXPECTED');
    }
    if (Number.isFinite(Number(preflight.auditRows)) && Number(rowCountsBefore.audit) !== Number(preflight.auditRows)) {
        warnings.push('AUDIT_ROWS_MOVED_SINCE_PREFLIGHT');
    }

    // ------------------------------------------------------------ rollback-only yfn_ops_app write probes
    let rosterProbe = { attempted: true, ok: false, code: null, detail: null };
    try {
        const readback = goalsDb.one(helper, ROSTER_PROBE_SQL);
        const ok = readback.currentUser === 'yfn_ops_app' && Number(readback.rows) === 1 && Number(readback.revision) === 2;
        rosterProbe = {
            attempted: true, ok, code: ok ? null : 'ROSTER_PROBE_MISMATCH',
            currentUser: readback.currentUser, rows: Number(readback.rows), revision: Number(readback.revision),
        };
        if (!ok) failures.push('ROSTER_PROBE_MISMATCH');
    } catch (error) {
        rosterProbe = { attempted: true, ok: false, code: 'ROSTER_PROBE_FAILED', detail: pgIdentifier(error) };
        failures.push('ROSTER_PROBE_FAILED');
    }

    const rejectionProbes = [];
    const reject = (name, sql) => {
        let accepted = false;
        let detail = null;
        try {
            const output = helper.sql(sql);
            accepted = String(output).indexOf('PROBE_0041_ACCEPTED') >= 0;
        } catch (error) {
            accepted = false;
            detail = pgIdentifier(error);
        }
        if (accepted) failures.push('PROBE_ACCEPTED:' + name);
        rejectionProbes.push({ probe: name, refused: !accepted, detail });
    };
    reject('unsortedActiveNames', rosterRejectSql("ARRAY['probe-0041-b','probe-0041-a']", "ARRAY['probe-0041-c']"));
    reject('overlappingNames', rosterRejectSql("ARRAY['probe-0041-a']", "ARRAY['probe-0041-a']"));
    reject('auditUnknownAction', AUDIT_DENIAL_SQL);
    let seedDenied = false;
    let seedDetail = null;
    try {
        const output = helper.sql(SEED_DENIAL_SQL);
        seedDenied = String(output).indexOf('PROBE_0041_ACCEPTED') < 0;
    } catch (error) {
        seedDenied = isPermissionDenied(error);
        seedDetail = seedDenied ? null : pgIdentifier(error);
    }
    if (!seedDenied) failures.push('PROBE_ACCEPTED:seedInsert');
    rejectionProbes.push({ probe: 'seedInsert', refused: seedDenied, detail: seedDetail });

    let auditProbe = { attempted: true, ok: false, code: null, detail: null };
    try {
        const readback = goalsDb.one(helper, auditProbeSql('quarterRosterAdded'));
        const ok = readback.currentUser === 'yfn_ops_app' && Number(readback.rows) === 1;
        auditProbe = { attempted: true, ok, code: ok ? null : 'AUDIT_PROBE_MISMATCH', rows: Number(readback.rows) };
        if (!ok) failures.push('AUDIT_PROBE_MISMATCH');
    } catch (error) {
        auditProbe = { attempted: true, ok: false, code: 'AUDIT_PROBE_FAILED', detail: pgIdentifier(error) };
        failures.push('AUDIT_PROBE_FAILED');
    }

    // ------------------------------------------------------------ read-only residue check
    const residue = goalsDb.one(helper, RESIDUE_SQL);
    if (Number(residue.rosterProbeRows) !== 0 || Number(residue.auditProbeRows) !== 0) failures.push('PROBE_ROWS_LEFT');
    if (Number(residue.rosterRows) !== Number(rowCountsBefore.roster)) failures.push('ROSTER_ROW_COUNTS_CHANGED');
    if (Number(residue.seedRows) !== Number(rowCountsBefore.seed)) failures.push('SEED_ROW_COUNTS_CHANGED');
    if (Number(residue.auditRows) !== Number(rowCountsBefore.audit)) failures.push('AUDIT_ROW_COUNTS_CHANGED');

    const ok = failures.length === 0;
    const receipt = {
        at,
        phase: 'performance-roster 04 database verify',
        ok,
        code: ok ? null : failures[0],
        failures,
        warnings,
        migration: { path: migrationRelPath, sha256: migrationSha256, state: preflight.migrationState },
        applyReceiptState: applyReceipt ? applyReceipt.state || null : null,
        target: {
            database: shape.database, role: shape.role, serverVersion: shape.serverVersion,
            schemaVersion: shape.schemaVersion, schemaVersionBefore: preflight.target.schemaVersion,
        },
        objects: shape.objects,
        shape: {
            columns: Object.fromEntries(Object.entries(shape.columns || {})
                .map(([key, list]) => [key, (list || []).map((column) => `${column.name} ${column.type}${column.nullable === 'NO' ? '' : ' null'}`)])),
            constraintCounts: Object.fromEntries(Object.entries(shape.constraints || {})
                .map(([key, list]) => [key, (list || []).length])),
            primaryKeys: Object.fromEntries(Object.entries(shape.constraints || {}).map(([key, list]) => [key,
                (list || []).filter((item) => item.type === 'p').map((item) => item.definition)])),
            checkSha256: Object.fromEntries(Object.entries(shape.constraints || {}).map(([key, list]) => [key,
                (list || []).filter((item) => item.type === 'c').map((item) => item.sha256)])),
            grants: shape.grants || {},
            publicPrivileges: {
                seed: shape.publicSeedAny, roster: shape.publicRosterAny,
                functionExecute: shape.publicFunctionExecute,
            },
            function: shape.function || null,
            auditActions: { expected: expected.length, found: found.length, actions: found, legacyOnly },
        },
        rowCounts: rowCountsBefore,
        rosterProbe,
        rejectionProbes,
        auditProbe,
        leftover: {
            rosterProbeRows: Number(residue.rosterProbeRows), auditProbeRows: Number(residue.auditProbeRows),
            rosterRows: Number(residue.rosterRows), seedRows: Number(residue.seedRows), auditRows: Number(residue.auditRows),
        },
        effects: 'read-only shape reads plus rolled-back yfn_ops_app probes (one accepted roster row and audit row, three refused writes); no persisted row, no DDL, no grant or role change',
        sequenceNote: 'the audit identity sequence may have advanced during the rolled-back probe; no audit row survives and nextval gaps are not a data change',
    };
    writeReceipt(receipt);
    console.log(JSON.stringify({
        ok, code: receipt.code, failures, warnings,
        rosterProbeOk: rosterProbe.ok, auditProbeOk: auditProbe.ok,
        refused: rejectionProbes.map((probe) => `${probe.probe}=${probe.refused}`).join(','),
        probeRowsLeft: Number(residue.rosterProbeRows) + Number(residue.auditProbeRows),
        receipt: path.relative(root, receiptPath),
    }));
    process.exitCode = ok ? 0 : 1;
}

try {
    main();
} catch (error) {
    const code = safeCode(error, 'PERFORMANCE_ROSTER_VERIFY_FAILED');
    try {
        writeReceipt({
            at: new Date().toISOString(), phase: 'performance-roster 04 database verify', ok: false, code,
            effects: 'stopped before or at the first failing statement; no persisted row was created',
        });
    } catch (writeError) { /* a receipt failure must not mask the sanitized code below */ }
    console.error(code);
    process.exitCode = 1;
}
