'use strict';

// SQL used by the performance-goals activation pack. Every statement runs through the existing project helper, which
// executes one psql invocation on the confirmed new server. Nothing here is executed by this file: it is imported by the
// step scripts, which the parent runs one at a time.
//
// Statement classes:
//   * PRESENCE_SQL / SHAPE_SQL / SAMPLE_SQL / ROWCHECK_SQL  read-only (BEGIN READ ONLY ... ROLLBACK)
//   * ROLE_PROBE_SQL                                       rollback-only write wiring probe of yfn_ops_app
//   * READER_PROBE_SQL                                     read-only replay of the dashboard SQL as yfn_reader
//   * denialSql()                                          rollback-only negative probes (append-only tables)
// No statement drops, alters or truncates anything, and no statement touches core.schema_version.

const { TABLE_NAMES } = require('./goals-shape.cjs');

const TABLE_LIST = Object.values(TABLE_NAMES);

function sqlText(value) {
    return "'" + String(value == null ? '' : value).replace(/'/g, "''") + "'";
}

function sqlDate(value) {
    return sqlText(value) + '::date';
}

function tableKeyList() {
    return TABLE_LIST.map((name) => sqlText(name)).join(', ');
}

// VALUES list mapping the short key used in receipts to the physical table name.
function keyValues() {
    return Object.entries(TABLE_NAMES).map(([key, name]) => `(${sqlText(key)}, ${sqlText(name)})`).join(', ');
}

function columnKeyCase(expression) {
    return `CASE ${expression} ${Object.entries(TABLE_NAMES)
        .map(([key, name]) => `WHEN ${sqlText(name)} THEN ${sqlText(key)}`).join(' ')} END`;
}

// ---------------------------------------------------------------- target + presence/absence of all six objects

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
 'adminMembership', json_build_object(
   'opsApp', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_ops_app')
     THEN pg_has_role(current_user, 'yfn_ops_app', 'MEMBER') ELSE false END,
   'reader', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_reader')
     THEN pg_has_role(current_user, 'yfn_reader', 'MEMBER') ELSE false END),
 'opsAppSchemaUsage', CASE WHEN to_regnamespace('ops') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_ops_app') THEN false
     ELSE has_schema_privilege('yfn_ops_app','ops','USAGE') END,
 'tables', json_build_object(
   'person', to_regclass('ops.performance_goal_person') IS NOT NULL,
   'source_identity', to_regclass('ops.performance_goal_source_identity') IS NOT NULL,
   'plan', to_regclass('ops.performance_goal_plan') IS NOT NULL,
   'target', to_regclass('ops.performance_goal_target') IS NOT NULL,
   'transfer', to_regclass('ops.performance_goal_transfer') IS NOT NULL,
   'audit', to_regclass('ops.performance_goal_audit') IS NOT NULL),
 'indexes', json_build_object(
   'sourceIdentityClaim', EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='ops'
      AND tablename='performance_goal_source_identity' AND indexname='performance_goal_source_identity_claim'),
   'sourceIdentityPersonStart', EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='ops'
      AND tablename='performance_goal_source_identity' AND indexname='performance_goal_source_identity_person_start'),
   'auditYearTime', EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='ops'
      AND tablename='performance_goal_audit' AND indexname='performance_goal_audit_year_time'),
   'auditPersonTime', EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='ops'
      AND tablename='performance_goal_audit' AND indexname='performance_goal_audit_person_time')),
 'sequence', to_regclass('ops.performance_goal_audit_audit_id_seq') IS NOT NULL,
 'opsTables', (SELECT json_agg(tablename ORDER BY tablename) FROM pg_tables WHERE schemaname='ops'),
 'roleNames', (SELECT json_agg(rolname ORDER BY rolname) FROM pg_roles)
)::text;
ROLLBACK;`;

// Only executed after PRESENCE_SQL proved all six tables exist (a missing relation must not reach this statement).
const SHAPE_SQL = `BEGIN READ ONLY;
SET LOCAL statement_timeout = '25s';
SELECT json_build_object(
 'columns', (SELECT json_object_agg(key, cols) FROM (
    SELECT ${columnKeyCase('table_name')} AS key,
      json_agg(json_build_object('name',column_name,'type',data_type,'udt',udt_name,
        'nullable',is_nullable,'default',column_default) ORDER BY ordinal_position) AS cols
    FROM information_schema.columns
    WHERE table_schema='ops' AND table_name IN (${tableKeyList()})
    GROUP BY table_name) c),
 'numeric', (SELECT json_object_agg(table_name || '.' || column_name,
      json_build_object('precision',numeric_precision,'scale',numeric_scale,'type',data_type))
    FROM information_schema.columns
    WHERE table_schema='ops' AND table_name='performance_goal_target'
      AND column_name IN ('sales_target','profit_target')),
 'constraints', (SELECT json_object_agg(key, items) FROM (
    SELECT ${columnKeyCase('c.relname')} AS key,
      json_agg(json_build_object('name',con.conname,'type',con.contype,
        'definition',pg_get_constraintdef(con.oid)) ORDER BY con.conname) AS items
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname='ops' AND c.relname IN (${tableKeyList()})
    GROUP BY c.relname) x),
 'indexes', (SELECT json_object_agg(key, items) FROM (
    SELECT ${columnKeyCase('tablename')} AS key,
      json_agg(json_build_object('name',indexname,'unique',indexdef LIKE 'CREATE UNIQUE%',
        'definition',indexdef) ORDER BY indexname) AS items
    FROM pg_indexes
    WHERE schemaname='ops' AND tablename IN (${tableKeyList()})
    GROUP BY tablename) y),
 'owners', (SELECT json_object_agg(key, tableowner) FROM (
    SELECT ${columnKeyCase('tablename')} AS key, tableowner FROM pg_tables
    WHERE schemaname='ops' AND tablename IN (${tableKeyList()})) o),
 'grants', (SELECT json_object_agg(key, json_build_object(
    'appSelect', has_table_privilege('yfn_ops_app','ops.'||relname,'SELECT'),
    'appInsert', has_table_privilege('yfn_ops_app','ops.'||relname,'INSERT'),
    'appUpdate', has_table_privilege('yfn_ops_app','ops.'||relname,'UPDATE'),
    'appDelete', has_table_privilege('yfn_ops_app','ops.'||relname,'DELETE'),
    'readerSelect', has_table_privilege('yfn_reader','ops.'||relname,'SELECT'),
    'readerInsert', has_table_privilege('yfn_reader','ops.'||relname,'INSERT'),
    'readerUpdate', has_table_privilege('yfn_reader','ops.'||relname,'UPDATE'),
    'readerDelete', has_table_privilege('yfn_reader','ops.'||relname,'DELETE'),
    'collectorRoleExists', EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector'),
    'collectorSelect', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector')
      THEN has_table_privilege('yfn_collector','ops.'||relname,'SELECT') ELSE false END,
    'collectorInsert', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector')
      THEN has_table_privilege('yfn_collector','ops.'||relname,'INSERT') ELSE false END,
    'collectorUpdate', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector')
      THEN has_table_privilege('yfn_collector','ops.'||relname,'UPDATE') ELSE false END,
    'collectorDelete', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector')
      THEN has_table_privilege('yfn_collector','ops.'||relname,'DELETE') ELSE false END))
   FROM (VALUES ${keyValues()}) AS v(key, relname)),
 'sequence', json_build_object(
   'name', (SELECT relname FROM pg_class WHERE oid = to_regclass('ops.performance_goal_audit_audit_id_seq')),
   'appUsage', has_sequence_privilege('yfn_ops_app','ops.performance_goal_audit_audit_id_seq','USAGE'),
   'readerUsage', has_sequence_privilege('yfn_reader','ops.performance_goal_audit_audit_id_seq','USAGE'),
   'collectorUsage', CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='yfn_collector')
     THEN has_sequence_privilege('yfn_collector','ops.performance_goal_audit_audit_id_seq','USAGE')
     ELSE false END,
   'owner', (SELECT tableowner FROM pg_tables WHERE schemaname='ops' AND tablename='performance_goal_audit')),
 'rowCounts', json_build_object(
   'person', (SELECT count(*) FROM ops.performance_goal_person),
   'source_identity', (SELECT count(*) FROM ops.performance_goal_source_identity),
   'plan', (SELECT count(*) FROM ops.performance_goal_plan),
   'target', (SELECT count(*) FROM ops.performance_goal_target),
   'transfer', (SELECT count(*) FROM ops.performance_goal_transfer),
   'audit', (SELECT count(*) FROM ops.performance_goal_audit)),
 'schemaVersion', (SELECT max(version) FROM core.schema_version)
)::text;
ROLLBACK;`;

// ---------------------------------------------------------------- one bounded real source identity

// The dashboard aggregate only ever reads exact (source_account, owner) pairs of published salesAnalysis/asin rows, so a
// real pair with a recent business date is the right anchor for the read-only replay. One row only, bounded LIMIT 1.
const SAMPLE_SQL = `BEGIN READ ONLY;
SET LOCAL statement_timeout = '25s';
SELECT json_build_object(
 'anchorDate', (SELECT max(business_date) FROM mart.reporting_sales_daily
    WHERE source_key='salesAnalysis' AND dimension='asin' AND owner IS NOT NULL),
 'sample', (SELECT row_to_json(s) FROM (
    SELECT source_account AS "sourceAccount", owner AS "ownerName", currency,
      max(business_date) AS "lastDate", count(*) AS "dayRows"
    FROM mart.reporting_sales_daily
    WHERE source_key='salesAnalysis' AND dimension='asin' AND owner IS NOT NULL
    GROUP BY source_account, owner, currency
    ORDER BY max(business_date) DESC, sum(sales) DESC NULLS LAST
    LIMIT 1) s)
)::text;
ROLLBACK;`;

// ---------------------------------------------------------------- rollback-only yfn_ops_app write wiring

// Probe identities follow the CHECK patterns of the migration and use year 2099, so they can never collide with a real
// person, plan or target row. Everything happens inside one transaction that is rolled back: the audit identity sequence
// may advance even though no row survives (that is normal PostgreSQL behaviour for a rolled-back INSERT).
const PROBE_PERSON_A = 'pgp_002900000000000000000000000000a1';
const PROBE_PERSON_B = 'pgp_002900000000000000000000000000b2';
const PROBE_IDENTITY = 'pgi_002900000000000000000000000000c3';
const PROBE_TARGET = 'pgt_002900000000000000000000000000d4';
const PROBE_TRANSFER = 'pgx_002900000000000000000000000000e5';
const PROBE_YEAR = 2099;
const PROBE_REASON = 'probe 0029 audit';
const PROBE_TRANSFER_REASON = 'probe 0029 transfer';
const PROBE_ACCOUNT = 'probe-0029-account';

const ROLE_PROBE_SQL = `BEGIN;
SET LOCAL statement_timeout = '25s';
SAVEPOINT goals_probe;
SET LOCAL ROLE yfn_ops_app;
INSERT INTO ops.performance_goal_person (person_id, display_name)
  VALUES (${sqlText(PROBE_PERSON_A)}, 'probe 0029 a'), (${sqlText(PROBE_PERSON_B)}, 'probe 0029 b');
UPDATE ops.performance_goal_person SET display_name = 'probe 0029 a2', revision = revision + 1
  WHERE person_id = ${sqlText(PROBE_PERSON_A)};
INSERT INTO ops.performance_goal_source_identity (mapping_id, person_id, source_account, owner_name, from_month, to_month)
  VALUES (${sqlText(PROBE_IDENTITY)}, ${sqlText(PROBE_PERSON_A)}, ${sqlText(PROBE_ACCOUNT)},
    'probe 0029 owner', '2099-01-01'::date, NULL);
UPDATE ops.performance_goal_source_identity SET to_month = '2099-03-01'::date
  WHERE mapping_id = ${sqlText(PROBE_IDENTITY)};
INSERT INTO ops.performance_goal_plan (year, person_id, months)
  VALUES (${PROBE_YEAR}, ${sqlText(PROBE_PERSON_A)}, ARRAY[1,2]::smallint[]),
         (${PROBE_YEAR}, ${sqlText(PROBE_PERSON_B)}, ARRAY[1]::smallint[]);
INSERT INTO ops.performance_goal_target (target_id, year, month, person_id, sales_target, profit_target)
  VALUES (${sqlText(PROBE_TARGET)}, ${PROBE_YEAR}, 1, ${sqlText(PROBE_PERSON_A)}, 123.45, 0);
UPDATE ops.performance_goal_target SET sales_target = 100.00, profit_target = 10.00, updated_at = now()
  WHERE target_id = ${sqlText(PROBE_TARGET)};
INSERT INTO ops.performance_goal_transfer
  (transfer_id, year, from_person_id, to_person_id, from_month, through_month, reason, actor, cells)
  VALUES (${sqlText(PROBE_TRANSFER)}, ${PROBE_YEAR}, ${sqlText(PROBE_PERSON_A)}, ${sqlText(PROBE_PERSON_B)},
    '2099-01-01'::date, '2099-01-01'::date, ${sqlText(PROBE_TRANSFER_REASON)}, 'local-preview',
    '{"1":{"salesTarget":"100.00","profitTarget":"10.00"}}'::jsonb);
UPDATE ops.performance_goal_target
  SET state = 'transferred', transfer_id = ${sqlText(PROBE_TRANSFER)},
      transferred_to_person_id = ${sqlText(PROBE_PERSON_B)}, updated_at = now()
  WHERE target_id = ${sqlText(PROBE_TARGET)};
INSERT INTO ops.performance_goal_audit
  (actor, action, year, month, person_id, related_person_id, revision, reason, before, after)
  VALUES ('local-preview', 'personCreated', ${PROBE_YEAR}, NULL, ${sqlText(PROBE_PERSON_A)}, NULL, 2,
      ${sqlText(PROBE_REASON)}, '{}'::jsonb, '{}'::jsonb),
    ('local-preview', 'transferOut', ${PROBE_YEAR}, 1, ${sqlText(PROBE_PERSON_A)}, ${sqlText(PROBE_PERSON_B)}, 3,
      ${sqlText(PROBE_REASON)}, '{"1":{"salesTarget":"100.00"}}'::jsonb, NULL),
    ('local-preview', 'transferIn', ${PROBE_YEAR}, 1, ${sqlText(PROBE_PERSON_B)}, ${sqlText(PROBE_PERSON_A)}, 2,
      ${sqlText(PROBE_REASON)}, NULL, '{"1":{"salesTarget":"100.00"}}'::jsonb);
SELECT json_build_object(
 'phase', 'readback',
 'currentUser', current_user,
 'persons', (SELECT count(*) FROM ops.performance_goal_person
    WHERE person_id IN (${sqlText(PROBE_PERSON_A)}, ${sqlText(PROBE_PERSON_B)})),
 'personUpdated', (SELECT count(*) FROM ops.performance_goal_person
    WHERE person_id = ${sqlText(PROBE_PERSON_A)} AND display_name = 'probe 0029 a2' AND revision = 2),
 'identities', (SELECT count(*) FROM ops.performance_goal_source_identity
    WHERE mapping_id = ${sqlText(PROBE_IDENTITY)} AND to_month = '2099-03-01'::date),
 'plans', (SELECT count(*) FROM ops.performance_goal_plan WHERE year = ${PROBE_YEAR}),
 'targetTransferred', (SELECT count(*) FROM ops.performance_goal_target
    WHERE target_id = ${sqlText(PROBE_TARGET)} AND state = 'transferred'
      AND transfer_id = ${sqlText(PROBE_TRANSFER)}
      AND transferred_to_person_id = ${sqlText(PROBE_PERSON_B)}
      AND sales_target = 100.00 AND profit_target = 10.00),
 'transfers', (SELECT count(*) FROM ops.performance_goal_transfer
    WHERE transfer_id = ${sqlText(PROBE_TRANSFER)} AND actor = 'local-preview'
      AND cells->'1'->>'salesTarget' = '100.00'),
 'audits', (SELECT count(*) FROM ops.performance_goal_audit WHERE reason = ${sqlText(PROBE_REASON)}),
 'auditIdsDistinct', (SELECT count(DISTINCT audit_id) FROM ops.performance_goal_audit
    WHERE reason = ${sqlText(PROBE_REASON)}),
 'auditIdsPositive', (SELECT count(*) FILTER (WHERE audit_id > 0) FROM ops.performance_goal_audit
    WHERE reason = ${sqlText(PROBE_REASON)})
)::text;
ROLLBACK TO SAVEPOINT goals_probe;
RESET ROLE;
SELECT json_build_object(
 'phase', 'leftover',
 'probePersons', (SELECT count(*) FROM ops.performance_goal_person WHERE person_id IN (${sqlText(PROBE_PERSON_A)}, ${sqlText(PROBE_PERSON_B)})),
 'probeIdentities', (SELECT count(*) FROM ops.performance_goal_source_identity WHERE mapping_id = ${sqlText(PROBE_IDENTITY)}),
 'probePlans', (SELECT count(*) FROM ops.performance_goal_plan WHERE year = ${PROBE_YEAR}),
 'probeTargets', (SELECT count(*) FROM ops.performance_goal_target WHERE target_id IN (${sqlText(PROBE_TARGET)})),
 'probeTransfers', (SELECT count(*) FROM ops.performance_goal_transfer WHERE transfer_id = ${sqlText(PROBE_TRANSFER)}),
 'probeAudits', (SELECT count(*) FROM ops.performance_goal_audit WHERE reason = ${sqlText(PROBE_REASON)}),
 'tableRows', (SELECT count(*) FROM ops.performance_goal_person)
    + (SELECT count(*) FROM ops.performance_goal_source_identity)
    + (SELECT count(*) FROM ops.performance_goal_plan)
    + (SELECT count(*) FROM ops.performance_goal_target)
    + (SELECT count(*) FROM ops.performance_goal_transfer)
    + (SELECT count(*) FROM ops.performance_goal_audit)
)::text;
ROLLBACK;`;

// ---------------------------------------------------------------- append-only negative probes

// Each of these is its own transaction and is expected to be refused by PostgreSQL. A granted privilege would make the
// statement succeed, which is reported as a failure rather than repaired.
function denialSql(target) {
    const statements = {
        auditUpdate: 'UPDATE ops.performance_goal_audit SET reason = reason WHERE false',
        auditDelete: 'DELETE FROM ops.performance_goal_audit WHERE false',
        transferUpdate: 'UPDATE ops.performance_goal_transfer SET reason = reason WHERE false',
        transferDelete: 'DELETE FROM ops.performance_goal_transfer WHERE false',
    };
    const statement = statements[target];
    if (!statement) throw new Error('DENIAL_PROBE_UNKNOWN');
    return `BEGIN;
SET LOCAL statement_timeout = '20s';
SET LOCAL ROLE yfn_ops_app;
${statement};
ROLLBACK;`;
}

// ---------------------------------------------------------------- read-only reader replay of the dashboard SQL

// The same predicate and aggregate shapes as PerformanceGoalQueries.Dashboard, executed as yfn_reader for one bounded
// window ending at the sampled business date. This catches a missing column/grant/relation or a changed view shape
// instead of assuming the reader contract; it never writes and never exports more than counts and currency codes.
function readerProbeSql({ sourceAccount, ownerName, from, to, fromMonth, toMonth }) {
    const facts = `SELECT source_account, owner, currency,
        (date_trunc('month', business_date))::date AS rate_month,
        CASE WHEN count(sales) = count(*) THEN sum(sales) END AS sales,
        CASE WHEN count(net_profit) = count(*) THEN sum(net_profit) END AS net_profit
      FROM mart.reporting_sales_daily f
      WHERE source_key='salesAnalysis' AND dimension='asin'
        AND business_date BETWEEN ${sqlDate(from)} AND ${sqlDate(to)}
        AND f.source_account = ${sqlText(sourceAccount)} AND f.owner = ${sqlText(ownerName)}
      GROUP BY source_account, owner, currency, (date_trunc('month', business_date))::date`;
    const coverage = `SELECT source_account, business_date,
        bool_and(projected_at IS NOT NULL) AS projected,
        count(*) AS scope_rows,
        count(*) FILTER (WHERE projected_at IS NULL) AS unprojected_rows,
        max(projected_at) AS projected_at
      FROM mart.reporting_coverage
      WHERE interface_code='072' AND dimension='asin'
        AND business_date BETWEEN ${sqlDate(from)} AND ${sqlDate(to)}
        AND source_account = ANY(ARRAY[${sqlText(sourceAccount)}]::text[])
      GROUP BY source_account, business_date`;
    const rates = `SELECT count(*) AS cells, json_agg(DISTINCT currency) AS currencies
      FROM mart.exchange_rates
      WHERE rate_month BETWEEN ${sqlDate(fromMonth)} AND ${sqlDate(toMonth)}
        AND source_account = ANY(ARRAY[${sqlText(sourceAccount)}]::text[])`;
    // yfn_reader deliberately has no USAGE on schema ops, so the text form
    // has_table_privilege('yfn_reader','ops.x','SELECT') fails inside the name-to-OID lookup before it could report
    // anything. The relation OIDs are therefore resolved once from the public catalogs (pg_class/pg_namespace, readable
    // without ops USAGE) in a CTE, and the (role, oid, privilege) overload is used. A missing relation yields NULL, which
    // the step script treats as a failure - never as "no privilege". No grant or role is changed by this.
    const goalRelations = `goal_relations AS (
    SELECT ${columnKeyCase('c.relname')} AS key, c.oid
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'ops' AND c.relname IN (${tableKeyList()}))`;
    const relationOid = (key) => `(SELECT oid FROM goal_relations WHERE key = ${sqlText(key)})`;
    const goalPrivilege = (key, privilege) =>
        `pg_catalog.has_table_privilege('yfn_reader', ${relationOid(key)}, ${sqlText(privilege)})`;
    const goalSelect = Object.keys(TABLE_NAMES)
        .map((key) => `${sqlText(key)}, ${goalPrivilege(key, 'SELECT')}`).join(',\n   ');
    const goalWrite = Object.keys(TABLE_NAMES)
        .map((key) => `${sqlText(key)}, (${['INSERT', 'UPDATE', 'DELETE'].map((privilege) => goalPrivilege(key, privilege))
            .join('\n     OR ')})`).join(',\n   ');
    return `BEGIN READ ONLY;
SET LOCAL statement_timeout = '25s';
SET LOCAL ROLE yfn_reader;
WITH facts AS (${facts}), coverage AS (${coverage}), rates AS (${rates}), ${goalRelations}
SELECT json_build_object(
 'currentUser', current_user,
 'factRows', (SELECT count(*) FROM facts),
 'factMoneyCompleteRows', (SELECT count(*) FROM facts WHERE sales IS NOT NULL),
 'factCurrencies', (SELECT json_agg(DISTINCT currency) FROM facts),
 'coverageRows', (SELECT count(*) FROM coverage),
 'coverageProjectedDays', (SELECT count(*) FROM coverage WHERE projected),
 'coverageUnprojectedDays', (SELECT count(*) FROM coverage WHERE NOT projected),
 'coverageAsOf', (SELECT max(projected_at) FROM coverage),
 'rateCells', (SELECT cells FROM rates),
 'rateCurrencies', (SELECT currencies FROM rates),
 'goalSelectPrivileges', json_build_object(
   ${goalSelect}),
 'goalWritePrivileges', json_build_object(
   ${goalWrite}),
 'goalRelationOids', (SELECT json_object_agg(key, oid::text) FROM goal_relations)
)::text;
ROLLBACK;`;
}

// ---------------------------------------------------------------- read-only leftover / row-count recheck

const ROWCHECK_SQL = `BEGIN READ ONLY;
SET LOCAL statement_timeout = '25s';
SELECT json_build_object(
 'schemaVersion', (SELECT max(version) FROM core.schema_version),
 'rowCounts', json_build_object(
   'person', (SELECT count(*) FROM ops.performance_goal_person),
   'source_identity', (SELECT count(*) FROM ops.performance_goal_source_identity),
   'plan', (SELECT count(*) FROM ops.performance_goal_plan),
   'target', (SELECT count(*) FROM ops.performance_goal_target),
   'transfer', (SELECT count(*) FROM ops.performance_goal_transfer),
   'audit', (SELECT count(*) FROM ops.performance_goal_audit)),
 'probeRows', json_build_object(
   'persons', (SELECT count(*) FROM ops.performance_goal_person WHERE person_id IN (${sqlText(PROBE_PERSON_A)}, ${sqlText(PROBE_PERSON_B)})),
   'identities', (SELECT count(*) FROM ops.performance_goal_source_identity
      WHERE mapping_id = ${sqlText(PROBE_IDENTITY)} OR source_account = ${sqlText(PROBE_ACCOUNT)}),
   'plans', (SELECT count(*) FROM ops.performance_goal_plan WHERE year = ${PROBE_YEAR}),
   'targets', (SELECT count(*) FROM ops.performance_goal_target WHERE target_id = ${sqlText(PROBE_TARGET)}),
   'transfers', (SELECT count(*) FROM ops.performance_goal_transfer
      WHERE transfer_id = ${sqlText(PROBE_TRANSFER)} OR reason = ${sqlText(PROBE_TRANSFER_REASON)}),
   'audits', (SELECT count(*) FROM ops.performance_goal_audit WHERE reason = ${sqlText(PROBE_REASON)})),
 'opsTables', (SELECT json_agg(tablename ORDER BY tablename) FROM pg_tables WHERE schemaname='ops'),
 'roleNames', (SELECT json_agg(rolname ORDER BY rolname) FROM pg_roles)
)::text;
ROLLBACK;`;

// ---------------------------------------------------------------- helper output parsing

function jsonLines(helper, sql) {
    const output = helper.sql(sql);
    const rows = [];
    for (const line of String(output).split(/\r?\n/)) {
        const text = line.trim();
        if (!text.startsWith('{')) continue;
        try { rows.push(JSON.parse(text)); } catch (error) { throw new Error('SQL_OUTPUT_INVALID'); }
    }
    return rows;
}

// Exactly one JSON row expected (a single-statement query).
function one(helper, sql) {
    const rows = jsonLines(helper, sql);
    if (rows.length !== 1) throw new Error('SQL_OUTPUT_UNEXPECTED');
    return rows[0];
}

// Several JSON rows from one multi-statement call, keyed by their `phase` field.
function byPhase(helper, sql) {
    const result = {};
    for (const row of jsonLines(helper, sql)) {
        if (row && typeof row.phase === 'string') result[row.phase] = row;
    }
    return result;
}

function hasAllTables(presence) {
    const tables = (presence && presence.tables) || {};
    return Object.keys(TABLE_NAMES).every((key) => tables[key] === true);
}

function tableState(presence) {
    const tables = (presence && presence.tables) || {};
    const present = Object.keys(TABLE_NAMES).filter((key) => tables[key] === true);
    return { present, complete: present.length === Object.keys(TABLE_NAMES).length, any: present.length > 0 };
}

// ops objects that are not one of the six goal objects (baseline for "nothing unrelated changed").
function unrelatedOpsTables(opsTables) {
    const goals = new Set(Object.values(TABLE_NAMES));
    return (Array.isArray(opsTables) ? opsTables : []).filter((name) => !goals.has(name)).sort();
}

module.exports = {
    PRESENCE_SQL, SHAPE_SQL, SAMPLE_SQL, ROLE_PROBE_SQL, ROWCHECK_SQL, readerProbeSql, denialSql,
    jsonLines, one, byPhase, hasAllTables, tableState, unrelatedOpsTables,
    PROBE_PERSON_A, PROBE_PERSON_B, PROBE_IDENTITY, PROBE_TARGET, PROBE_TRANSFER, PROBE_YEAR,
    PROBE_REASON, PROBE_TRANSFER_REASON, PROBE_ACCOUNT, sqlText, sqlDate,
};
