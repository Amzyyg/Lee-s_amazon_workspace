'use strict';
// Step 05 — same-snapshot multiset equality of the campaign list statement, OLD vs NEW.
//   prepare  : local only. Extracts the OLD CampaignCte from the pre-change snapshot and the NEW one from live
//              source, binds the SAME verified default request to both, and writes the comparison SQL + receipt.
//   equality : ONE remote psql call. EXCEPT ALL in BOTH directions inside one REPEATABLE READ READ ONLY
//              transaction (one snapshot), statement_timeout 60s, NO retry. Emits COUNTS ONLY.
//   plan     : optional, refuses unless equality passed. ONE EXPLAIN (ANALYZE, BUFFERS) of the NEW statement,
//              statement_timeout 30s. The original old plan (04-ads-plan.json / 05-ads-plan-summary.json) is
//              never written or overwritten.
//
// EXCEPT ALL (not EXCEPT) is used deliberately: the endpoint returns the whole cohort and later pages in C#, so a
// duplicate row is a real difference in the result multiset, not a harmless set repetition.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

const root = path.resolve(__dirname, '../../..');
const outDir = path.join(root, 'tmp/ui-performance');
const oldSource = path.join(outDir, 'before/AdvertisingQueries.cs');
const newSource = path.join(root, 'backend/Modules/AdvertisingQueries.cs');

const prepareReceipt = path.join(outDir, '05-ads-equality-prepare.json');
const equalityReceipt = path.join(outDir, '07-ads-equality.json');
const equalitySqlFile = path.join(outDir, '06-ads-equality.sql');
const planReceipt = path.join(outDir, '08-ads-candidate-plan-summary.json');
const planFile = path.join(outDir, '08-ads-candidate-plan.json');
const planRaw = path.join(outDir, '08-ads-candidate-plan-raw.txt');
const attemptsLog = path.join(outDir, '06-ads-equality-attempts.jsonl');

const EQUALITY_TIMEOUT_MS = 60000;   // old statement measured 16.9s; never above 60s
const EQUALITY_SSH_TIMEOUT_MS = 150000;
const PLAN_TIMEOUT_MS = 30000;       // one bounded candidate plan run
const PLAN_SSH_TIMEOUT_MS = 120000;

// The same verified default request the original plan step used: identical args, so old and new see one request.
const REQUEST = {
  startDate: '2026-10-31', endDate: '2026-11-06',
  adType: 'all', campaignState: 'enabled', targetingMode: 'all',
  shopIds: [], siteIds: [], campaignIds: [], portfolioIds: [], ownerIds: [],
  campaignText: '', asinText: '', skuText: ''
};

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
function readLines(file) {
  if (!fs.existsSync(file)) fail('SOURCE_MISSING:' + path.basename(file));
  return fs.readFileSync(file, 'utf8').split(/\r?\n/);
}
function leadingWhitespace(line) { return (line.match(/^\s*/) || [''])[0]; }
function dedent(lines, indent) {
  return lines.map(line => {
    if (line.length === 0) return line;
    if (!line.startsWith(indent)) fail('RAW_STRING_INDENT_UNEXPECTED');
    return line.slice(indent.length);
  });
}

// Rebuilds CampaignCte from whichever source file is given, then appends the exact literal Load() concatenates.
// Nothing is retyped: both statements come out of their own source text.
function buildStatement(file) {
  const lines = readLines(file);
  const open = lines.findIndex(line => /internal static string CampaignCte => """/.test(line));
  if (open < 0) fail('CAMPAIGN_CTE_NOT_FOUND');
  const splitPattern = /^\s*"""\s*\+\s*"\\n"\s*\+\s*string\.Join\(',',\s*Additive\.Select\(AdSum\)\)\s*\+\s*"\\n"\s*\+\s*"""\s*$/;
  let split = -1;
  for (let i = open + 1; i < lines.length; i++) if (splitPattern.test(lines[i])) { split = i; break; }
  if (split < 0) fail('CAMPAIGN_CTE_CONCATENATION_NOT_FOUND');
  let end = -1;
  for (let i = split + 1; i < lines.length; i++) if (/^\s*""";\s*$/.test(lines[i])) { end = i; break; }
  if (end < 0) fail('CAMPAIGN_CTE_TERMINATOR_NOT_FOUND');

  const indent1 = leadingWhitespace(lines[split]).slice(0, leadingWhitespace(lines[split]).indexOf('"""'));
  const indent2 = leadingWhitespace(lines[end]);
  if (!indent1) fail('RAW_STRING_INDENT_UNEXPECTED');
  const segment1 = dedent(lines.slice(open + 1, split), indent1).join('\n');
  const segment2 = dedent(lines.slice(split + 1, end), indent2).join('\n');

  const additiveLine = lines.find(line => /private static readonly string\[\] Additive = \[/.test(line));
  if (!additiveLine) fail('ADDITIVE_NOT_FOUND');
  const additive = [...additiveLine.matchAll(/"([a-z_]+)"/g)].map(x => x[1]);
  const adSumLine = lines.find(line => /internal static string AdSum\(string column\)/.test(line));
  const adSumTemplate = adSumLine && adSumLine.match(/\$"(sum\(\{column\}\) AS \{column\})"/);
  if (!adSumTemplate) fail('ADSUM_TEMPLATE_UNEXPECTED');
  const projection = additive.map(c => adSumTemplate[1].replace(/\{column\}/g, c)).join(',');

  const loadLine = lines.find(l => /await Rows\(db, CampaignCte \+ "/.test(l));
  if (!loadLine) fail('LOAD_SUFFIX_NOT_FOUND');
  const suffixMatch = loadLine.match(/CampaignCte \+ "([^"]+)"/);
  if (!suffixMatch) fail('LOAD_SUFFIX_UNPARSEABLE');
  const suffix = suffixMatch[1];
  if (!/^ SELECT \* FROM matched ORDER BY /.test(suffix)) fail('LOAD_SUFFIX_SHAPE_UNEXPECTED');

  return (segment1 + '\n' + projection + '\n' + segment2).trim() + suffix;
}

// Same binding as the verified plan step. DateOnly -> DATE, string[] -> ARRAY[...]::text[].
function params() {
  return {
    start: { kind: 'date', value: REQUEST.startDate },
    end: { kind: 'date', value: REQUEST.endDate },
    meta_end: { kind: 'date', value: REQUEST.endDate },
    metric_start: { kind: 'date', value: REQUEST.startDate },
    metric_end: { kind: 'date', value: REQUEST.endDate },
    keys: { kind: 'textArray', value: [] },
    type: { kind: 'text', value: REQUEST.adType },
    state: { kind: 'text', value: REQUEST.campaignState },
    targeting: { kind: 'text', value: REQUEST.targetingMode },
    shops: { kind: 'textArray', value: REQUEST.shopIds },
    sites: { kind: 'textArray', value: REQUEST.siteIds },
    q: { kind: 'text', value: REQUEST.campaignText },
    campaigns: { kind: 'textArray', value: REQUEST.campaignIds },
    portfolios: { kind: 'textArray', value: REQUEST.portfolioIds },
    owners: { kind: 'textArray', value: REQUEST.ownerIds },
    asin: { kind: 'text', value: REQUEST.asinText },
    sku: { kind: 'text', value: REQUEST.skuText }
  };
}
function sqlLiteral(param) {
  const quote = v => "'" + String(v).replace(/'/g, "''") + "'";
  switch (param.kind) {
    case 'date': return 'DATE ' + quote(param.value);
    case 'text': return quote(param.value) + '::text';
    case 'textArray': return 'ARRAY[' + param.value.map(quote).join(',') + ']::text[]';
    default: fail('PARAM_KIND_UNKNOWN');
  }
}
function substitute(sql, bound) {
  const used = new Set();
  const rendered = sql.replace(/@([a-z_][a-z0-9_]*)/g, (whole, name) => {
    if (!Object.prototype.hasOwnProperty.call(bound, name)) fail('UNKNOWN_PARAMETER:' + name);
    used.add(name);
    return sqlLiteral(bound[name]);
  });
  const leftover = rendered.match(/@[a-z_][a-z0-9_]*/i);
  if (leftover) fail('PARAMETER_LEFTOVER:' + leftover[0]);
  return { rendered, used: [...used].sort() };
}
// Counts only. Both directions of a multiset difference, plus each side's own row count.
function equalitySql(oldStatement, newStatement) {
  return `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='${EQUALITY_TIMEOUT_MS / 1000}s';
SET LOCAL ROLE yfn_reader;
WITH old_rows AS MATERIALIZED (
${oldStatement}
), new_rows AS MATERIALIZED (
${newStatement}
), old_minus_new AS (
  SELECT * FROM old_rows EXCEPT ALL SELECT * FROM new_rows
), new_minus_old AS (
  SELECT * FROM new_rows EXCEPT ALL SELECT * FROM old_rows
)
SELECT json_build_object(
  'kind','ads_equality',
  'database',current_database(),
  'role',current_user,
  'sessionRole',session_user,
  'postmasterStartedAt',pg_postmaster_start_time(),
  'oldRowCount',(SELECT count(*) FROM old_rows),
  'newRowCount',(SELECT count(*) FROM new_rows),
  'oldMinusNew',(SELECT count(*) FROM old_minus_new),
  'newMinusOld',(SELECT count(*) FROM new_minus_old)
);
ROLLBACK;`;
}
function planSql(statement) {
  return `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='${PLAN_TIMEOUT_MS / 1000}s';
SET LOCAL ROLE yfn_reader;
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
${statement};
ROLLBACK;`;
}
function remoteSql(text, timeoutMs) {
  const { ssh } = require('../../server-workbench/run.cjs');
  const wrapper = 'set -eu\n'
    + 'err=$(mktemp)\n'
    + 'if out=$(sudo -n docker exec -i yfn-postgres psql -X -A -t -q -v ON_ERROR_STOP=1 -U yfn_admin -d yfn_data 2>"$err" <<\'YFN_ADS_EQUALITY_SQL\'\n'
    + text
    + '\nYFN_ADS_EQUALITY_SQL\n); then rm -f "$err"; printf \'%s\\n\' "$out"; else '
    + 'rc=$?; '
    + 'if grep -q \'statement timeout\' "$err"; then printf \'{"kind":"ads_equality_statement_timeout"}\\n\'; else '
    + 'printf \'{"kind":"ads_equality_psql_failed","exit":%s}\\n\' "$rc"; fi; '
    + 'rm -f "$err"; fi\n';
  return ssh(wrapper, undefined, timeoutMs);
}
function extractJsonArray(text) {
  const raw = String(text || '');
  const start = raw.indexOf('[');
  if (start < 0) return null;
  const end = raw.lastIndexOf(']');
  if (end <= start) return null;
  try { return JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
}
function jsonLine(text) {
  const line = String(text || '').split(/\r?\n/).filter(r => r.startsWith('{'))[0];
  if (!line) fail('UNEXPECTED_PSQL_OUTPUT');
  return JSON.parse(line);
}
function sanitize(text) {
  let out = String(text || '');
  out = out.split(root).join('<repo>').split(root.replace(/\\/g, '/')).join('<repo>');
  out = out.replace(/\b[A-Za-z]:\\[^\s"',()]*/g, '<path>');
  return out.replace(/(password|passwd|pwd|secret|apikey|api_key|accesskey|private_key|localpreview:key)\s*[:=]\s*\S+/gi, '$1:<redacted>');
}

function buildBoth() {
  if (!fs.existsSync(oldSource)) fail('OLD_SNAPSHOT_MISSING');
  const bound = params();
  const oldRaw = buildStatement(oldSource);
  const newRaw = buildStatement(newSource);
  const oldSide = substitute(oldRaw, bound);
  const newSide = substitute(newRaw, bound);
  if (oldSide.rendered === newSide.rendered) fail('OLD_AND_NEW_STATEMENT_IDENTICAL_NO_CHANGE_TO_PROVE');
  // Both sides must still present the same projection for EXCEPT ALL to be positional.
  for (const side of [oldSide, newSide]) {
    if (!/SELECT \* FROM matched ORDER BY source_account,market_id,campaign_id,ad_type,currency$/.test(side.rendered))
      fail('PROJECTION_TAIL_UNEXPECTED');
  }
  return { oldRaw, newRaw, oldSide, newSide, bound };
}

function prepare() {
  const both = buildBoth();
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(equalitySqlFile, equalitySql(both.oldSide.rendered, both.newSide.rendered));
  const receipt = save(prepareReceipt, {
    ok: true, mode: 'prepare', networkCalls: 0, databaseConnections: 0,
    endpoint: 'POST /api/ads/campaigns/query',
    oldSource: 'tmp/ui-performance/before/AdvertisingQueries.cs',
    newSource: 'backend/Modules/AdvertisingQueries.cs',
    oldStatementSha256: sha256(both.oldRaw),
    newStatementSha256: sha256(both.newRaw),
    substitutedParameters: both.oldSide.used,
    identicalParameterSet: JSON.stringify(both.oldSide.used) === JSON.stringify(both.newSide.used),
    request: REQUEST,
    comparison: 'EXCEPT ALL both directions inside one REPEATABLE READ READ ONLY transaction (one snapshot)',
    resultShape: 'counts only',
    statementTimeoutMs: EQUALITY_TIMEOUT_MS,
    sqlFile: 'tmp/ui-performance/06-ads-equality.sql',
    note: 'Duplicates matter: the endpoint returns the whole cohort and pages in C#, so a multiplied row is a real difference. EXCEPT ALL, not EXCEPT.'
  });
  console.log(JSON.stringify({ ok: true, mode: 'prepare', oldSha: receipt.oldStatementSha256.slice(0, 12),
    newSha: receipt.newStatementSha256.slice(0, 12), params: both.oldSide.used.length,
    identicalParameterSet: receipt.identicalParameterSet }));
}

function equality() {
  if (fs.existsSync(equalityReceipt)) fail('EQUALITY_ALREADY_RECORDED_NOT_REPLAYED');
  const prepared = fs.existsSync(prepareReceipt) ? JSON.parse(fs.readFileSync(prepareReceipt, 'utf8')) : null;
  if (!prepared) fail('EQUALITY_REQUIRES_PREPARE_FIRST');
  const both = buildBoth();
  if (sha256(both.oldRaw) !== prepared.oldStatementSha256) fail('OLD_SNAPSHOT_CHANGED_RERUN_PREPARE');
  if (sha256(both.newRaw) !== prepared.newStatementSha256) fail('NEW_SOURCE_CHANGED_RERUN_PREPARE');

  appendAttempt({ step: 'ads_equality', oldStatementSha256: prepared.oldStatementSha256,
    newStatementSha256: prepared.newStatementSha256, statementTimeoutMs: EQUALITY_TIMEOUT_MS });
  const started = Date.now();
  const output = remoteSql(equalitySql(both.oldSide.rendered, both.newSide.rendered), EQUALITY_SSH_TIMEOUT_MS);
  const elapsedMs = Date.now() - started;
  const result = jsonLine(output);

  if (result.kind === 'ads_equality_statement_timeout' || result.kind === 'ads_equality_psql_failed') {
    const status = result.kind === 'ads_equality_statement_timeout' ? 'timeout' : 'psql_error';
    const receipt = save(equalityReceipt, {
      ok: false, status, step: 'ads_equality',
      oldStatementSha256: prepared.oldStatementSha256, newStatementSha256: prepared.newStatementSha256,
      statementTimeoutMs: EQUALITY_TIMEOUT_MS, retried: false, elapsedIncludesTransportMs: elapsedMs,
      psqlExit: result.exit ?? null,
      note: status === 'timeout'
        ? 'Cancelled by statement_timeout (60s). Reported, not retried. Equality unproven.'
        : 'psql exited non-zero for a reason other than statement_timeout; details stay redacted on the server.'
    });
    appendAttempt({ step: 'ads_equality', status, elapsedIncludesTransportMs: elapsedMs });
    console.log(JSON.stringify({ ok: false, status, elapsedIncludesTransportMs: elapsedMs }));
    process.exitCode = 2;
    return receipt;
  }

  if (result.kind !== 'ads_equality' || result.database !== 'yfn_data' || result.role !== 'yfn_reader')
    fail('TARGET_OR_ACCESS_MISMATCH');
  const equal = result.oldMinusNew === 0 && result.newMinusOld === 0;
  const receipt = save(equalityReceipt, {
    ok: equal, status: equal ? 'equal' : 'different', step: 'ads_equality',
    oldStatementSha256: prepared.oldStatementSha256, newStatementSha256: prepared.newStatementSha256,
    statementTimeoutMs: EQUALITY_TIMEOUT_MS, retried: false, elapsedIncludesTransportMs: elapsedMs,
    database: result.database, role: result.role, sessionRole: result.sessionRole,
    oldRowCount: result.oldRowCount, newRowCount: result.newRowCount,
    oldMinusNew: result.oldMinusNew, newMinusOld: result.newMinusOld,
    note: 'EXCEPT ALL both directions, one snapshot, counts only. Zero in both directions means the result multiset is identical.'
  });
  appendAttempt({ step: 'ads_equality', status: receipt.status, elapsedIncludesTransportMs: elapsedMs,
    oldMinusNew: result.oldMinusNew, newMinusOld: result.newMinusOld });
  console.log(JSON.stringify({ ok: equal, status: receipt.status, oldRowCount: receipt.oldRowCount,
    newRowCount: receipt.newRowCount, oldMinusNew: receipt.oldMinusNew, newMinusOld: receipt.newMinusOld,
    elapsedIncludesTransportMs: elapsedMs }));
  if (!equal) process.exitCode = 3;
  return receipt;
}

function planSummary(planRoot) {
  const rows = [];
  const walk = (node, depth) => {
    if (!node) return;
    rows.push({
      depth, nodeType: node['Node Type'], relation: node['Relation Name'] ?? null, cteScan: node['CTE Name'] ?? null,
      actualRows: node['Actual Rows'] ?? null, actualLoops: node['Actual Loops'] ?? null,
      actualTotalMs: node['Actual Total Time'] ?? null,
      sharedHitBlocks: node['Shared Hit Blocks'] ?? null, sharedReadBlocks: node['Shared Read Blocks'] ?? null,
      tempReadBlocks: node['Temp Read Blocks'] ?? null, tempWrittenBlocks: node['Temp Written Blocks'] ?? null,
      sortMethod: node['Sort Method'] ?? null
    });
    for (const child of node.Plans || []) walk(child, depth + 1);
  };
  walk(planRoot, 0);
  const top = rows.slice().sort((a, b) => (b.actualTotalMs || 0) - (a.actualTotalMs || 0)).slice(0, 25);
  const cteScans = rows.filter(r => r.nodeType === 'CTE Scan')
    .map(r => ({ cteScan: r.cteScan, actualRows: r.actualRows, loops: r.actualLoops, actualTotalMs: r.actualTotalMs }));
  // Did the shared read actually run once, and did no lane scan the mart again?
  const martScans = rows.filter(r => r.relation === 'reporting_ad_daily');
  return { nodeCount: rows.length, truncated: rows.length > top.length, cteScans,
    martScanNodes: martScans.map(r => ({ alias: r.relation, actualRows: r.actualRows, actualTotalMs: r.actualTotalMs })),
    martScanCount: martScans.length, topByActualTotalTime: top };
}

function plan() {
  if (!fs.existsSync(equalityReceipt)) fail('PLAN_REQUIRES_EQUALITY_STEP');
  const equal = JSON.parse(fs.readFileSync(equalityReceipt, 'utf8'));
  if (equal.status !== 'equal' || equal.ok !== true) fail('PLAN_REQUIRES_EQUAL_STEP');
  if (fs.existsSync(planReceipt)) fail('CANDIDATE_PLAN_ALREADY_RECORDED_NOT_REPLAYED');
  const both = buildBoth();
  if (sha256(both.newRaw) !== equal.newStatementSha256) fail('NEW_SOURCE_CHANGED_SINCE_EQUALITY_RERUN_STEP05');

  appendAttempt({ step: 'ads_candidate_plan', newStatementSha256: sha256(both.newRaw), statementTimeoutMs: PLAN_TIMEOUT_MS });
  const started = Date.now();
  const output = remoteSql(planSql(both.newSide.rendered), PLAN_SSH_TIMEOUT_MS);
  const elapsedMs = Date.now() - started;
  fs.writeFileSync(planRaw, sanitize(output));
  const parsed = extractJsonArray(output);
  if (!parsed) {
    const marker = String(output || '').split(/\r?\n/).map(r => r.trim())
      .filter(r => r.startsWith('{"kind"')).map(r => { try { return JSON.parse(r); } catch { return null; } }).find(Boolean);
    const status = marker && marker.kind === 'ads_equality_statement_timeout' ? 'timeout'
      : marker && marker.kind === 'ads_equality_psql_failed' ? 'psql_error' : 'parse_error';
    const receipt = save(planReceipt, {
      ok: false, status, step: 'ads_candidate_plan', statementTimeoutMs: PLAN_TIMEOUT_MS, retried: false,
      elapsedIncludesTransportMs: elapsedMs, rawOutput: 'tmp/ui-performance/08-ads-candidate-plan-raw.txt',
      note: 'No parseable plan array; sanitized raw text saved first. Client-side outcome, not a proven SQL failure.'
    });
    appendAttempt({ step: 'ads_candidate_plan', status, elapsedIncludesTransportMs: elapsedMs });
    console.log(JSON.stringify({ ok: false, status, elapsedIncludesTransportMs: elapsedMs }));
    process.exitCode = 2;
    return receipt;
  }
  const document = Array.isArray(parsed) ? parsed[0] : parsed;
  fs.writeFileSync(planFile, JSON.stringify(document, null, 2));
  const summary = planSummary(document.Plan || {});
  const oldPlan = fs.existsSync(path.join(outDir, '05-ads-plan-summary.json'))
    ? JSON.parse(fs.readFileSync(path.join(outDir, '05-ads-plan-summary.json'), 'utf8')) : null;
  const receipt = save(planReceipt, {
    ok: true, status: 'planned', step: 'ads_candidate_plan',
    newStatementSha256: sha256(both.newRaw),
    statementTimeoutMs: PLAN_TIMEOUT_MS, retried: false, elapsedIncludesTransportMs: elapsedMs,
    planningTimeMs: document['Planning Time'] ?? null,
    executionTimeMs: document['Execution Time'] ?? null,
    oldExecutionTimeMs: oldPlan ? oldPlan.executionTimeMs : null,
    deltaMs: oldPlan && oldPlan.executionTimeMs != null && document['Execution Time'] != null
      ? Math.round((document['Execution Time'] - oldPlan.executionTimeMs) * 1000) / 1000 : null,
    oldPlanPreserved: 'tmp/ui-performance/04-ads-plan.json + 05-ads-plan-summary.json (never overwritten)',
    fullPlan: 'tmp/ui-performance/08-ads-candidate-plan.json',
    nodes: summary,
    note: 'One EXPLAIN ANALYZE run of the candidate, 30s bound. Compare executionTimeMs against oldExecutionTimeMs; a single sample includes cache state, so treat it as directional only.'
  });
  appendAttempt({ step: 'ads_candidate_plan', status: 'planned', elapsedIncludesTransportMs: elapsedMs,
    executionTimeMs: receipt.executionTimeMs });
  console.log(JSON.stringify({ ok: true, status: 'planned', planningTimeMs: receipt.planningTimeMs,
    executionTimeMs: receipt.executionTimeMs, oldExecutionTimeMs: receipt.oldExecutionTimeMs,
    deltaMs: receipt.deltaMs, martScanCount: summary.martScanCount, nodeCount: summary.nodeCount }));
  return receipt;
}

function main() {
  const mode = process.argv[2];
  if (mode === 'prepare') prepare();
  else if (mode === 'equality') equality();
  else if (mode === 'plan') plan();
  else fail('UNKNOWN_MODE_USE_PREPARE_EQUALITY_OR_PLAN');
}
if (require.main === module) {
  try { main(); } catch (error) {
    console.error(/^[A-Z][A-Z0-9_:,]{1,160}$/.test(error.message) ? error.message : 'ADS_EQUALITY_STEP_FAILED_DETAILS_REDACTED');
    process.exitCode = 1;
  }
}
module.exports = { buildStatement, buildBoth, substitute, sqlLiteral, params, equalitySql };
