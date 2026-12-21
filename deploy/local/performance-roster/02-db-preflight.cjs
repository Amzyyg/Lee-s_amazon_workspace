'use strict';

// STEP 02 PERFORMANCE ROSTER: READ-ONLY preflight for migration 0041 on the confirmed new server.
//
//   node .\deploy\local\performance-roster\02-db-preflight.cjs
//
// One remote psql invocation per statement (BEGIN READ ONLY ... ROLLBACK). It checks the exact target identity, the
// 0029 baseline plus mart.listings, and then the three 0041 objects:
//   * none present      -> state=absent, the migration may be applied by step 03;
//   * all three present -> state=already-present, nothing may be applied again and step 04 only verifies;
//   * only some present -> state=partial, a hard failure: nothing is applied or assumed.
// It also pins the migration file hash (compared again by step 03), the CURRENT definition of the audit action check -
// which must hold exactly the eight actions 0041 re-lists, so 0041 can never narrow it - the audit row count, and the
// seed preview counts computed with the SAME SQL 0041 uses (no name is ever read into the receipt).
// Receipt: tmp/performance-roster-activation/02-preflight.json (counts, states, hashes and codes only).
//
// Statement classes: both statements below are read-only (BEGIN READ ONLY ... ROLLBACK); nothing is created, changed or
// deleted, no role is assumed, and core.schema_version is only read.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { root, guarded, safeCode, pgIdentifier } = require('../performance-goals/remote.cjs');
const goalsDb = require('../performance-goals/goals-db.cjs');

const receiptDir = path.join(root, 'tmp/performance-roster-activation');
const receiptPath = path.join(receiptDir, '02-preflight.json');
const migrationRelPath = 'database/migrations/0041_performance_quarter_rosters.sql';
const migrationPath = path.join(root, migrationRelPath);

// The eight actions 0029 created and 0041 keeps, in the order the migration writes them.
const LEGACY_AUDIT_ACTIONS = [
    'personCreated', 'personUpdated', 'sourceIdentityAdded', 'sourceIdentityEnded',
    'rosterChanged', 'targetsSaved', 'transferOut', 'transferIn',
];
const AUDIT_CONSTRAINT = 'performance_goal_audit_action_check';

const OBJECT_KEYS = ['seedTable', 'rosterTable', 'namesOrdinal'];

const PRESENCE_SQL = `BEGIN READ ONLY;
SET LOCAL statement_timeout = '25s';
SELECT json_build_object(
 'database', current_database(),
 'role', current_user,
 'serverVersion', current_setting('server_version'),
 'schemaVersion', (SELECT max(version) FROM core.schema_version),
 'opsSchema', to_regnamespace('ops')::text,
 'opsSchemaUsage', has_schema_privilege(current_user, 'ops', 'USAGE'),
 'roles', (SELECT json_object_agg(rolname, true) FROM pg_roles
    WHERE rolname IN ('yfn_admin','yfn_ops_app','yfn_reader','yfn_collector')),
 'opsAppSchemaUsage', CASE WHEN to_regnamespace('ops') IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_ops_app') THEN false
    ELSE has_schema_privilege('yfn_ops_app','ops','USAGE') END,
 'objects', json_build_object(
   'seedTable', to_regclass('ops.performance_goal_roster_seed') IS NOT NULL,
   'rosterTable', to_regclass('ops.performance_goal_quarter_roster') IS NOT NULL,
   'namesOrdinal', EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname='ops' AND p.proname='performance_goal_quarter_names_ordinal'
        AND oidvectortypes(p.proargtypes) = 'text[]')),
 'dependencies', json_build_object(
   'person', to_regclass('ops.performance_goal_person') IS NOT NULL,
   'plan', to_regclass('ops.performance_goal_plan') IS NOT NULL,
   'target', to_regclass('ops.performance_goal_target') IS NOT NULL,
   'audit', to_regclass('ops.performance_goal_audit') IS NOT NULL,
   'listings', to_regclass('mart.listings') IS NOT NULL),
 'opsTables', (SELECT json_agg(tablename ORDER BY tablename) FROM pg_tables WHERE schemaname='ops'),
 'roleNames', (SELECT json_agg(rolname ORDER BY rolname) FROM pg_roles)
)::text;
ROLLBACK;`;

// Only executed after PRESENCE_SQL proved the 0029 tables, mart.listings and the audit check exist.
// The seed halves are copied verbatim from 0041 so the preview counts the exact rows the migration will write.
const DETAIL_SQL = `BEGIN READ ONLY;
SET LOCAL statement_timeout = '60s';
WITH current_listings AS (
    SELECT DISTINCT ON (l.source_account, l.market_id, l.listing_id)
        (SELECT btrim(t.name)
         FROM regexp_split_to_table(coalesce(l.sales_manager, ''), '[,，、;；/]+') WITH ORDINALITY AS t(name, ord)
         WHERE nullif(btrim(t.name), '') IS NOT NULL ORDER BY t.ord LIMIT 1) AS owner_name
    FROM mart.listings l
    ORDER BY l.source_account, l.market_id, l.listing_id, l.published_at DESC NULLS LAST, l.batch_id DESC, l.row_no ASC
),
seed_zero AS (
    SELECT DISTINCT owner_name FROM current_listings
    WHERE owner_name IS NOT NULL AND owner_name <> '__unassigned__')
SELECT json_build_object(
 'seedZeroYearOwners', (SELECT count(*) FROM seed_zero),
 'listingsRaw', (SELECT count(*) FROM mart.listings),
 'listingsCurrent', (SELECT count(*) FROM current_listings),
 'listingsOwned', (SELECT count(*) FROM current_listings WHERE owner_name IS NOT NULL AND owner_name <> '__unassigned__'),
 'listingsUnassigned', (SELECT count(*) FROM current_listings WHERE owner_name = '__unassigned__'),
 'listingsWithoutOwner', (SELECT count(*) FROM current_listings WHERE owner_name IS NULL),
 'auditConstraint', EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid = 'ops.performance_goal_audit'::regclass AND conname = '${AUDIT_CONSTRAINT}'),
 'auditActions', (SELECT coalesce(json_agg(token ORDER BY token), '[]'::json) FROM (
    SELECT DISTINCT (regexp_matches(pg_get_constraintdef(c.oid), '''([A-Za-z]+)''', 'g'))[1] AS token
    FROM pg_constraint c
    WHERE c.conrelid = 'ops.performance_goal_audit'::regclass AND c.conname = '${AUDIT_CONSTRAINT}') t),
 'auditRows', (SELECT count(*) FROM ops.performance_goal_audit),
 'seedPlanYears', (SELECT coalesce(json_agg(json_build_object('year', y, 'names', n) ORDER BY y), '[]'::json) FROM (
    SELECT p.year AS y, count(DISTINCT pe.display_name) AS n
    FROM ops.performance_goal_plan p
    JOIN ops.performance_goal_person pe ON pe.person_id = p.person_id
    WHERE pe.display_name <> '__unassigned__'
      AND (cardinality(p.months) > 0
           OR EXISTS (SELECT 1 FROM ops.performance_goal_target t
                      WHERE t.year = p.year AND t.person_id = p.person_id AND t.state = 'active'))
    GROUP BY p.year) y)
)::text;
ROLLBACK;`;

function writeReceipt(value) {
    fs.mkdirSync(receiptDir, { recursive: true });
    fs.writeFileSync(receiptPath, JSON.stringify(value, null, 2));
}

function objectState(objects) {
    const present = OBJECT_KEYS.filter((key) => (objects || {})[key] === true);
    return { present, complete: present.length === OBJECT_KEYS.length, any: present.length > 0 };
}

function sortedActions(list) {
    return (Array.isArray(list) ? list : []).map((item) => String(item)).sort();
}

function main() {
    const helper = guarded();
    const at = new Date().toISOString();
    const migrationBuffer = fs.readFileSync(migrationPath);
    const migrationSha256 = crypto.createHash('sha256').update(migrationBuffer).digest('hex');

    const presence = goalsDb.one(helper, PRESENCE_SQL);
    const failures = [];
    const warnings = [];

    if (presence.database !== 'yfn_data') failures.push('TARGET_DATABASE_UNEXPECTED');
    if (presence.role !== 'yfn_admin') failures.push('TARGET_ROLE_UNEXPECTED');
    if (presence.opsSchema !== 'ops') failures.push('OPS_SCHEMA_MISSING');
    if (typeof presence.schemaVersion !== 'number') failures.push('SCHEMA_VERSION_MISSING');
    if (presence.opsSchemaUsage !== true) failures.push('ADMIN_OPS_SCHEMA_USAGE_MISSING');
    if (!presence.roles || presence.roles.yfn_ops_app !== true) failures.push('OPS_APP_ROLE_MISSING');
    if (!presence.roles || presence.roles.yfn_reader !== true) failures.push('READER_ROLE_MISSING');
    if (presence.opsAppSchemaUsage !== true) failures.push('OPS_APP_SCHEMA_USAGE_MISSING');

    const dependencies = presence.dependencies || {};
    const missingDependencies = ['person', 'plan', 'target', 'audit', 'listings']
        .filter((key) => dependencies[key] !== true);
    if (missingDependencies.length > 0) failures.push('DEPENDENCY_MISSING:' + missingDependencies.join(','));

    const state = objectState(presence.objects);
    let migrationState;
    if (state.complete) {
        migrationState = 'already-present';
    } else if (state.any) {
        migrationState = 'partial';
        failures.push('PARTIAL_MIGRATION:' + state.present.join(','));
        failures.push('PARTIAL_MIGRATION_MISSING:' + OBJECT_KEYS.filter((key) => state.present.indexOf(key) < 0).join(','));
    } else {
        migrationState = 'absent';
    }

    // Detail read: only when the 0029 baseline is complete (a missing relation must never reach this statement).
    let details = null;
    let detailError = null;
    if (missingDependencies.length === 0) {
        try {
            details = goalsDb.one(helper, DETAIL_SQL);
        } catch (error) {
            detailError = { code: 'DETAIL_QUERY_FAILED', detail: pgIdentifier(error) };
            failures.push('DETAIL_QUERY_FAILED');
        }
    }

    let auditActions = null;
    let auditRows = null;
    let seedPreview = null;
    if (details) {
        const found = sortedActions(details.auditActions);
        const expected = LEGACY_AUDIT_ACTIONS.slice().sort();
        const exact = found.length === expected.length && found.every((name, index) => name === expected[index]);
        auditActions = { expected: expected.length, found: found.length, exact, actions: found };
        if (details.auditConstraint !== true) failures.push('AUDIT_ACTION_CHECK_MISSING');
        if (!exact) failures.push('AUDIT_ACTIONS_UNEXPECTED');
        auditRows = Number(details.auditRows);
        if (!Number.isFinite(auditRows)) failures.push('AUDIT_ROW_COUNT_INVALID');

        const planYears = (Array.isArray(details.seedPlanYears) ? details.seedPlanYears : [])
            .map((row) => ({ year: Number(row.year), names: Number(row.names) }));
        const zeroYearOwners = Number(details.seedZeroYearOwners);
        const planTotal = planYears.reduce((sum, row) => sum + row.names, 0);
        seedPreview = {
            zeroYearOwners,
            planYears,
            total: zeroYearOwners + planTotal,
            listingsRaw: Number(details.listingsRaw),
            listingsCurrent: Number(details.listingsCurrent),
            listingsOwned: Number(details.listingsOwned),
            listingsUnassigned: Number(details.listingsUnassigned),
            listingsWithoutOwner: Number(details.listingsWithoutOwner),
        };
        if (!Number.isFinite(zeroYearOwners) || !Number.isFinite(planTotal)) failures.push('SEED_PREVIEW_INVALID');
        // Every current listing is exactly one of: owned by a seeded-capable owner, the reserved bucket, or no owner.
        if (seedPreview.listingsOwned + seedPreview.listingsUnassigned + seedPreview.listingsWithoutOwner
            !== seedPreview.listingsCurrent) {
            failures.push('SEED_PREVIEW_PARTITION_UNEXPLAINED');
        }
        if (seedPreview.listingsRaw === 0) warnings.push('NO_LISTING_ROWS');
    }

    const ok = failures.length === 0;
    const receipt = {
        at,
        phase: 'performance-roster 02 database preflight',
        ok,
        code: ok ? null : failures[0],
        failures,
        warnings,
        migration: { path: migrationRelPath, sha256: migrationSha256, bytes: migrationBuffer.length },
        target: {
            database: presence.database, role: presence.role, serverVersion: presence.serverVersion,
            schemaVersion: presence.schemaVersion, opsSchema: presence.opsSchema,
            opsSchemaUsage: presence.opsSchemaUsage, roles: presence.roles,
            opsAppSchemaUsage: presence.opsAppSchemaUsage,
        },
        baseline: {
            schemaVersion: presence.schemaVersion,
            opsTables: presence.opsTables || [],
            roleNames: presence.roleNames || [],
            dependencies,
        },
        migrationState,
        objects: { present: state.present, complete: state.complete, any: state.any },
        auditActions,
        auditRows,
        seedPreview,
        detailError,
        effects: 'read-only: BEGIN READ ONLY statements with ROLLBACK; no migration, no role probe, no write, no name read into the receipt',
    };
    writeReceipt(receipt);
    console.log(JSON.stringify({
        ok, code: receipt.code, failures, warnings, migrationState,
        objectsPresent: state.present, auditActionsExact: auditActions ? auditActions.exact : null,
        auditRows, seedPreviewTotal: seedPreview ? seedPreview.total : null, migrationSha256,
        receipt: path.relative(root, receiptPath),
    }));
    process.exitCode = ok ? 0 : 1;
}

try {
    main();
} catch (error) {
    const code = safeCode(error, 'PERFORMANCE_ROSTER_PREFLIGHT_FAILED');
    try {
        writeReceipt({
            at: new Date().toISOString(), phase: 'performance-roster 02 database preflight', ok: false, code,
            effects: 'stopped before or at the first failing statement; no migration and no role probe were executed',
        });
    } catch (writeError) { /* a receipt failure must not mask the sanitized code below */ }
    console.error(code);
    process.exitCode = 1;
}
