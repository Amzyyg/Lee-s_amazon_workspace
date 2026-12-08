'use strict';
// Read-only FBA /options equality verification. NO writes, NO schema/index change, NO publish, NO restart.
//   prepare : local only, no network. Extracts the current OptionsSql from source and writes the exact SQL.
//   run     : ONE remote psql transaction (REPEATABLE READ READ ONLY, SET LOCAL ROLE yfn_reader, 30s bound).
//   explain : optional, only after a passing run; ONE bounded EXPLAIN (ANALYZE, BUFFERS) of the same statement.
// run/explain are executed by the parent only, after its own local TXT, and the receipt is inspected before any
// further step. A statement timeout is recorded as status "timeout" and is NEVER retried automatically.
//
// Transport is the existing audited helper: deploy/server-workbench/run.cjs ssh() -> sudo -n docker exec -i
// yfn-postgres psql. Its 180s default timeout and [A-Z0-9_] redaction stay in force; error text never leaves the
// server, only a short classification marker does.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

const root = path.resolve(__dirname, '../../..');
const outDir = path.join(root, 'tmp/ui-performance');
const sourcePath = 'backend/Modules/FbaInventoryQueries.cs';
const equalityReceipt = path.join(outDir, '01-fba-options-equality.json');
const explainReceipt = path.join(outDir, '02-fba-options-explain-summary.json');
const attemptsLog = path.join(outDir, '01-fba-options-attempts.jsonl');
const STATEMENT_TIMEOUT_MS = 30000;
// Transport headroom only: the database bound above is what limits the query itself.
const RUN_SSH_TIMEOUT_MS = 120000;
const EXPLAIN_SSH_TIMEOUT_MS = 120000;

function fail(code) { throw Error(code); }
function sha256(text) { return crypto.createHash('sha256').update(text, 'utf8').digest('hex'); }
function save(file, value) {
  fs.mkdirSync(outDir, { recursive: true });
  const out = { observedAt: new Date().toISOString(), ...value };
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  return out;
}
function appendAttempt(value) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.appendFileSync(attemptsLog, JSON.stringify({ observedAt: new Date().toISOString(), ...value }) + '\n');
}

// The OptionsSql C# raw string literal, reproduced with the language's own dedent rule: the closing delimiter's
// indentation is stripped from every content line. Extraction is by marker + shape guard, never retyped by hand,
// so the verified statement is provably the one the API now runs.
function readOptionsSql() {
  const file = path.join(root, sourcePath);
  if (!fs.existsSync(file)) fail('OPTIONS_SQL_SOURCE_MISSING');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const open = lines.findIndex(line => /^\s*private const string OptionsSql = """\s*$/.test(line));
  if (open < 0) fail('OPTIONS_SQL_NOT_FOUND');
  let close = -1;
  for (let i = open + 1; i < lines.length; i++) if (/^\s*""";\s*$/.test(lines[i])) { close = i; break; }
  if (close < 0) fail('OPTIONS_SQL_TERMINATOR_NOT_FOUND');
  const indent = (lines[close].match(/^\s*/) || [''])[0];
  const body = lines.slice(open + 1, close).map(line => (indent && line.startsWith(indent) ? line.slice(indent.length) : line));
  const sql = body.join('\n').trim();
  if (!sql.startsWith('WITH current_scan AS MATERIALIZED')) fail('OPTIONS_SQL_SHAPE_UNEXPECTED');
  if (!sql.includes('movement_reconcilable')) fail('OPTIONS_SQL_INCOMPLETE');
  return { sql, firstLine: open + 1, lastLine: close + 1, digest: sha256(sql) };
}

// Old side: the seven statements the pre-change Options() awaited (kept verbatim, only projected to the same
// long-format kind/id/label/flag shape as the new statement). EXCEPT has set semantics, so the old per-kind
// duplicate rows collapse exactly as the C# OptionValues().Distinct() did.
const OLD_SIDE = `old_current_dims AS MATERIALIZED (
  SELECT DISTINCT region, warehouse_id, warehouse_name FROM mart.fba_inventory_current
),
old_owners AS MATERIALIZED (
  SELECT DISTINCT owner_id, owner_name FROM mart.fba_inventory_current WHERE owner_id IS NOT NULL
),
old_daily_warehouses AS MATERIALIZED (
  SELECT DISTINCT warehouse_id, warehouse_name FROM mart.fba_daily_ledger WHERE warehouse_id IS NOT NULL
),
old_movement_warehouses AS MATERIALIZED (
  SELECT DISTINCT warehouse_id, warehouse_name FROM mart.fba_movement_event WHERE warehouse_id IS NOT NULL
),
old_ledger_values AS MATERIALIZED (
  SELECT DISTINCT country, disposition FROM mart.fba_daily_ledger
  UNION
  SELECT DISTINCT country, disposition FROM mart.fba_movement_event
),
old_event_types AS MATERIALIZED (
  SELECT DISTINCT event_type FROM mart.fba_movement_event WHERE event_type IS NOT NULL ORDER BY 1
),
old_reconciliation AS MATERIALIZED (
  SELECT count(*) AS count FROM mart.fba_movement_event
   WHERE reconciled_quantity IS NOT NULL OR unreconciled_quantity IS NOT NULL
),
old_rows AS (
  SELECT 'current_region'::text AS kind, region AS id, region AS label, NULL::boolean AS flag
    FROM old_current_dims WHERE region IS NOT NULL
  UNION ALL SELECT 'current_warehouse'::text, warehouse_id, warehouse_name, NULL::boolean
    FROM old_current_dims WHERE warehouse_id IS NOT NULL
  UNION ALL SELECT 'current_owner'::text, owner_id, owner_name, NULL::boolean
    FROM old_owners
  UNION ALL SELECT 'daily_warehouse'::text, warehouse_id, warehouse_name, NULL::boolean
    FROM old_daily_warehouses
  UNION ALL SELECT 'movement_warehouse'::text, warehouse_id, warehouse_name, NULL::boolean
    FROM old_movement_warehouses
  UNION ALL SELECT 'ledger_country'::text, country, country, NULL::boolean
    FROM old_ledger_values WHERE country IS NOT NULL
  UNION ALL SELECT 'ledger_disposition'::text, disposition, disposition, NULL::boolean
    FROM old_ledger_values WHERE disposition IS NOT NULL
  UNION ALL SELECT 'movement_event_type'::text, event_type, event_type, NULL::boolean
    FROM old_event_types
  UNION ALL SELECT 'movement_reconcilable'::text, NULL::text, NULL::text, (count > 0)
    FROM old_reconciliation
)`;

// One statement, one snapshot, both directions. The result is counts per direction and per kind only: no option
// value, no business figure, no row text ever leaves the database.
function comparisonSql(optionsSql) {
  return `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='${STATEMENT_TIMEOUT_MS / 1000}s';
SET LOCAL ROLE yfn_reader;
WITH new_rows AS MATERIALIZED (
${optionsSql}
),
${OLD_SIDE},
new_minus_old AS (
  SELECT kind, id, label, flag FROM new_rows
  EXCEPT
  SELECT kind, id, label, flag FROM old_rows
),
old_minus_new AS (
  SELECT kind, id, label, flag FROM old_rows
  EXCEPT
  SELECT kind, id, label, flag FROM new_rows
)
SELECT json_build_object(
  'kind','fba_options_equality',
  'database',current_database(),
  'role',current_user,
  'sessionRole',session_user,
  'postmasterStartedAt',pg_postmaster_start_time(),
  'newRowCount',(SELECT count(*) FROM new_rows),
  'oldRowCount',(SELECT count(*) FROM old_rows),
  'newMinusOld',(SELECT count(*) FROM new_minus_old),
  'oldMinusNew',(SELECT count(*) FROM old_minus_new),
  'diffGroups',(SELECT coalesce(json_agg(json_build_object('direction',direction,'kind',kind,'rows',row_count)
                ORDER BY direction,kind),'[]'::json) FROM (
     SELECT 'new_minus_old'::text AS direction, kind, count(*) AS row_count FROM new_minus_old GROUP BY kind
     UNION ALL
     SELECT 'old_minus_new'::text, kind, count(*) FROM old_minus_new GROUP BY kind) grouped)
);
ROLLBACK;`;
}

function explainSql(optionsSql) {
  return `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='${STATEMENT_TIMEOUT_MS / 1000}s';
SET LOCAL ROLE yfn_reader;
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
${optionsSql};
ROLLBACK;`;
}

// Exactly one remote psql call. stderr stays on the server; only a classification marker is emitted, so a timeout
// is reported honestly without leaking identifiers, paths or row values.
function remoteSql(text, timeoutMs, quiet = false) {
  const { ssh } = require('../../server-workbench/run.cjs');
  const wrapper = 'set -eu\n'
    + 'err=$(mktemp)\n'
    + 'if out=$(sudo -n docker exec -i yfn-postgres psql -X -A -t ' + (quiet ? '-q ' : '') + '-v ON_ERROR_STOP=1 -U yfn_admin -d yfn_data 2>"$err" <<\'YFN_UIPERF_SQL\'\n'
    + text
    + '\nYFN_UIPERF_SQL\n); then rm -f "$err"; printf \'%s\\n\' "$out"; else '
    + 'rc=$?; '
    + 'if grep -q \'statement timeout\' "$err"; then printf \'{"kind":"fba_options_statement_timeout"}\\n\'; else '
    + 'printf \'{"kind":"fba_options_psql_failed","exit":%s}\\n\' "$rc"; fi; '
    + 'rm -f "$err"; fi\n';
  return ssh(wrapper, undefined, timeoutMs);
}

function jsonLine(text) {
  const line = String(text || '').split(/\r?\n/).filter(row => row.startsWith('{'))[0];
  if (!line) fail('UNEXPECTED_PSQL_OUTPUT');
  return JSON.parse(line);
}

function prepare() {
  const extracted = readOptionsSql();
  const sql = comparisonSql(extracted.sql);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, '00-fba-options-equality.sql'), sql);
  const receipt = save(path.join(outDir, '00-prepare.json'), {
    ok: true,
    mode: 'prepare',
    networkCalls: 0,
    databaseConnections: 0,
    sourcePath,
    sourceLines: extracted.firstLine + '-' + extracted.lastLine,
    sqlSha256: extracted.digest,
    statementTimeoutMs: STATEMENT_TIMEOUT_MS,
    transaction: 'REPEATABLE READ READ ONLY',
    readerRole: 'yfn_reader',
    sqlFile: 'tmp/ui-performance/00-fba-options-equality.sql',
    comparedKinds: ['current_region', 'current_warehouse', 'current_owner', 'daily_warehouse', 'movement_warehouse',
      'ledger_country', 'ledger_disposition', 'movement_event_type', 'movement_reconcilable'],
    unchangedNotCompared: ['mart.product_categories ordering/content', 'mart.fba_publications', 'payload shape']
  });
  console.log(JSON.stringify({ ok: true, mode: 'prepare', sourceLines: receipt.sourceLines, sqlSha256: receipt.sqlSha256 }));
}

function run() {
  const extracted = readOptionsSql();
  const preparedFile = path.join(outDir, '00-prepare.json');
  if (!fs.existsSync(preparedFile)) fail('RUN_REQUIRES_PREPARE_FIRST');
  const prepared = JSON.parse(fs.readFileSync(preparedFile, 'utf8'));
  if (prepared.sqlSha256 !== extracted.digest) fail('SOURCE_CHANGED_SINCE_PREPARE_RERUN_PREPARE');
  // A recorded equality result is final: it is never replayed, with or without --force.
  if (fs.existsSync(equalityReceipt)) fail('EQUALITY_ALREADY_RECORDED_NOT_REPLAYED');

  appendAttempt({ step: 'equality', sqlSha256: extracted.digest, statementTimeoutMs: STATEMENT_TIMEOUT_MS });
  const started = Date.now();
  const output = remoteSql(comparisonSql(extracted.sql), RUN_SSH_TIMEOUT_MS);
  const elapsedMs = Date.now() - started;
  const result = jsonLine(output);

  if (result.kind === 'fba_options_statement_timeout' || result.kind === 'fba_options_psql_failed') {
    const status = result.kind === 'fba_options_statement_timeout' ? 'timeout' : 'failed';
    const receipt = save(equalityReceipt, {
      ok: false, status, step: 'equality', sqlSha256: extracted.digest,
      sourcePath, sourceLines: extracted.firstLine + '-' + extracted.lastLine,
      statementTimeoutMs: STATEMENT_TIMEOUT_MS, retried: false,
      elapsedIncludesTransportMs: elapsedMs, psqlExit: result.exit ?? null,
      note: status === 'timeout'
        ? 'Statement cancelled by statement_timeout. Reported, not retried. No result was verified.'
        : 'psql exited non-zero for a reason other than statement_timeout; details stay redacted on the server.'
    });
    appendAttempt({ step: 'equality', status, elapsedIncludesTransportMs: elapsedMs });
    console.log(JSON.stringify({ ok: false, status, elapsedIncludesTransportMs: elapsedMs }));
    process.exitCode = 2;
    return receipt;
  }

  if (result.kind !== 'fba_options_equality' || result.database !== 'yfn_data' || result.role !== 'yfn_reader')
    fail('TARGET_OR_ACCESS_MISMATCH');

  const equal = result.newMinusOld === 0 && result.oldMinusNew === 0;
  const receipt = save(equalityReceipt, {
    ok: equal, status: equal ? 'equal' : 'different', step: 'equality',
    sqlSha256: extracted.digest, sourcePath, sourceLines: extracted.firstLine + '-' + extracted.lastLine,
    statementTimeoutMs: STATEMENT_TIMEOUT_MS, retried: false,
    elapsedIncludesTransportMs: elapsedMs,
    database: result.database, role: result.role, sessionRole: result.sessionRole,
    postmasterStartedAt: result.postmasterStartedAt,
    newRowCount: result.newRowCount, oldRowCount: result.oldRowCount,
    newMinusOld: result.newMinusOld, oldMinusNew: result.oldMinusNew,
    diffGroups: result.diffGroups,
    duplicateNameNote: 'Both sides keep duplicate (warehouse_id, warehouse_name) pairs; the label chosen for one id when a name differs stays order-dependent, exactly as before.'
  });
  appendAttempt({ step: 'equality', status: receipt.status, elapsedIncludesTransportMs: elapsedMs,
    newMinusOld: result.newMinusOld, oldMinusNew: result.oldMinusNew });
  console.log(JSON.stringify({ ok: equal, status: receipt.status, newMinusOld: receipt.newMinusOld,
    oldMinusNew: receipt.oldMinusNew, elapsedIncludesTransportMs: elapsedMs }));
  if (!equal) process.exitCode = 3;
  return receipt;
}

// Plan summary: node shape and counters only. Never any row value, so a receipt can be inspected safely.
function planSummary(planRoot) {
  const rows = [];
  const walk = (node, depth) => {
    if (!node) return;
    rows.push({
      depth, nodeType: node['Node Type'], relation: node['Relation Name'] ?? null,
      actualRows: node['Actual Rows'] ?? null, actualTotalMs: node['Actual Total Time'] ?? null,
      sharedHitBlocks: node['Shared Hit Blocks'] ?? null, sharedReadBlocks: node['Shared Read Blocks'] ?? null,
      tempReadBlocks: node['Temp Read Blocks'] ?? null, tempWrittenBlocks: node['Temp Written Blocks'] ?? null,
      sortMethod: node['Sort Method'] ?? null, cacheHits: node['Cache Hits'] ?? null
    });
    for (const child of node.Plans || []) walk(child, depth + 1);
  };
  walk(planRoot, 0);
  const top = rows.slice().sort((a, b) => (b.actualTotalMs || 0) - (a.actualTotalMs || 0)).slice(0, 20);
  return { nodeCount: rows.length, truncated: rows.length > top.length, topByActualTotalTime: top };
}

// The plan JSON is one array document, but psql still prints command tags (BEGIN/SET/ROLLBACK) unless -q is
// used, and a timeout/failure classification arrives as a separate marker line. Parsing therefore extracts the
// bounded JSON array instead of assuming the whole output is JSON, and the sanitized raw text is saved BEFORE
// any parse, so a failure can be diagnosed locally without another remote call.
function extractJsonArray(text) {
  const raw = String(text || '');
  const start = raw.indexOf('[');
  if (start < 0) return null;
  const end = raw.lastIndexOf(']');
  if (end <= start) return null;
  try { return JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
}

// Plan text only: this statement takes no client value, so the plan carries no business figure. The bound and
// the token scrub are a defensive guard for a file that may be inspected or shared.
function sanitizeRaw(text) {
  const bounded = String(text || '').slice(0, 2 * 1024 * 1024);
  return bounded.replace(/(password|passwd|pwd|secret|apikey|api_key|accesskey|private_key)\s*[:=]\s*\S+/gi, '$1:<redacted>');
}

// An earlier non-planned attempt is preserved under its own timestamped name before any rerun: it is never
// overwritten and never retried automatically.
function preserveFailedExplainReceipt() {
  if (!fs.existsSync(explainReceipt)) return null;
  let existing = null;
  try { existing = JSON.parse(fs.readFileSync(explainReceipt, 'utf8')); } catch { existing = null; }
  if (existing && existing.status === 'planned' && existing.ok === true) return null;
  const stamp = String((existing && existing.observedAt) || 'unknown').replace(/[:.]/g, '-');
  const target = path.join(outDir, `02-fba-options-explain-summary.failed-${stamp}.json`);
  if (!fs.existsSync(target)) fs.copyFileSync(explainReceipt, target);
  return path.basename(target);
}

function explain() {
  if (!fs.existsSync(equalityReceipt)) fail('EXPLAIN_REQUIRES_EQUALITY_STEP1');
  const equality = JSON.parse(fs.readFileSync(equalityReceipt, 'utf8'));
  if (equality.status !== 'equal' || equality.ok !== true) fail('EXPLAIN_REQUIRES_EQUAL_STEP1');
  const extracted = readOptionsSql();
  if (extracted.digest !== equality.sqlSha256) fail('SOURCE_CHANGED_SINCE_EQUALITY_RERUN_STEP1');
  const preserved = preserveFailedExplainReceipt();
  if (!preserved && fs.existsSync(explainReceipt)) fail('EXPLAIN_ALREADY_PLANNED');

  appendAttempt({ step: 'explain', sqlSha256: extracted.digest, statementTimeoutMs: STATEMENT_TIMEOUT_MS,
    preservedFailedReceipt: preserved });
  const started = Date.now();
  const output = remoteSql(explainSql(extracted.sql), EXPLAIN_SSH_TIMEOUT_MS, true);
  const elapsedMs = Date.now() - started;

  const rawFile = path.join(outDir, '02-fba-options-explain-raw.txt');
  fs.writeFileSync(rawFile, sanitizeRaw(output));
  const plan = extractJsonArray(output);

  if (!plan) {
    const marker = String(output || '').split(/\r?\n/).map(row => row.trim())
      .filter(row => row.startsWith('{"kind"')).map(row => {
        try { return JSON.parse(row); } catch { return null; }
      }).find(Boolean);
    const status = marker && marker.kind === 'fba_options_statement_timeout' ? 'timeout'
      : marker && marker.kind === 'fba_options_psql_failed' ? 'psql_error'
      : 'parse_error';
    const receipt = save(explainReceipt, {
      ok: false, status, step: 'explain', sqlSha256: extracted.digest,
      statementTimeoutMs: STATEMENT_TIMEOUT_MS, retried: false, elapsedIncludesTransportMs: elapsedMs,
      preservedFailedReceipt: preserved,
      rawOutput: 'tmp/ui-performance/02-fba-options-explain-raw.txt',
      rawBytes: fs.statSync(rawFile).size,
      psqlExit: marker ? (marker.exit ?? null) : null,
      note: status === 'parse_error'
        ? 'No parseable plan array in the output. The sanitized raw text was saved first; this is a client-side parse outcome, not a proven SQL failure.'
        : status === 'timeout'
          ? 'Statement cancelled by statement_timeout. Reported, not retried. No plan was captured.'
          : 'psql exited non-zero for a reason other than statement_timeout; details stay redacted on the server.'
    });
    appendAttempt({ step: 'explain', status, elapsedIncludesTransportMs: elapsedMs });
    console.log(JSON.stringify({ ok: false, status, elapsedIncludesTransportMs: elapsedMs,
      rawOutput: receipt.rawOutput, preservedFailedReceipt: preserved }));
    process.exitCode = 2;
    return receipt;
  }

  const document = Array.isArray(plan) ? plan[0] : plan;
  const rootPlan = document.Plan || {};
  fs.writeFileSync(path.join(outDir, '02-fba-options-explain.json'), JSON.stringify(document, null, 2));
  const summary = planSummary(rootPlan);
  const receipt = save(explainReceipt, {
    ok: true, status: 'planned', step: 'explain', sqlSha256: extracted.digest,
    sourcePath, sourceLines: extracted.firstLine + '-' + extracted.lastLine,
    statementTimeoutMs: STATEMENT_TIMEOUT_MS, retried: false, elapsedIncludesTransportMs: elapsedMs,
    preservedFailedReceipt: preserved,
    rawOutput: 'tmp/ui-performance/02-fba-options-explain-raw.txt',
    planningTimeMs: document['Planning Time'] ?? null,
    executionTimeMs: document['Execution Time'] ?? null,
    fullPlan: 'tmp/ui-performance/02-fba-options-explain.json',
    nodes: summary
  });
  appendAttempt({ step: 'explain', status: 'planned', elapsedIncludesTransportMs: elapsedMs,
    executionTimeMs: receipt.executionTimeMs });
  console.log(JSON.stringify({ ok: true, status: 'planned', planningTimeMs: receipt.planningTimeMs,
    executionTimeMs: receipt.executionTimeMs, nodeCount: summary.nodeCount,
    elapsedIncludesTransportMs: elapsedMs }));
  return receipt;
}

function main() {
  const mode = process.argv[2];
  // No --force anywhere: equality is never replayed and a planned explain is final. A new attempt is a new
  // local decision with its own TXT, not a flag on this command.
  if (mode === 'prepare') prepare();
  else if (mode === 'run') run();
  else if (mode === 'explain') explain();
  else fail('UNKNOWN_MODE_USE_PREPARE_RUN_OR_EXPLAIN');
}
try { main(); } catch (error) {
  console.error(/^[A-Z][A-Z0-9_]{1,90}$/.test(error.message) ? error.message : 'UI_PERFORMANCE_STEP_FAILED_DETAILS_REDACTED');
  process.exitCode = 1;
}
module.exports = { readOptionsSql, comparisonSql, OLD_SIDE, STATEMENT_TIMEOUT_MS };
