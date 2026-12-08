'use strict';
// ONE bounded advertising plan step. READ ONLY. No advertising code is changed here.
//   prepare : local only (no network, no DB). Rebuilds the exact statement the list endpoint runs, from source,
//             with this request's parameters encoded as typed SQL constants. Writes the receipt + SQL text.
//   explain : ONE remote psql call: EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) inside
//             BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout='30s';
//             SET LOCAL ROLE yfn_reader; ... ROLLBACK. Never retried; refuses to overwrite a receipt.
//
// The statement text is NOT retyped: CampaignCte is a C# raw string split by exactly one concatenation
// (`+ "\n" + string.Join(',', Additive.Select(AdSum)) + "\n" +`), so it is reconstructed with the language's own
// dedent rule and the concatenated piece is derived from the Additive array and AdSum template read from source.
// Parameter NAMES and their meaning come from Args() (AdvertisingQueries.cs:288-299), also read from source.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

const root = path.resolve(__dirname, '../../..');
const outDir = path.join(root, 'tmp/ui-performance');
const sourceFile = path.join(root, 'backend/Modules/AdvertisingQueries.cs');
const contractsFile = path.join(root, 'backend/Modules/ReportingContracts.cs');

const prepareReceipt = path.join(outDir, '04-ads-prepare.json');
const summaryReceipt = path.join(outDir, '05-ads-plan-summary.json');
const rawFile = path.join(outDir, '03-ads-plan-raw.txt');
const planFile = path.join(outDir, '04-ads-plan.json');
const sqlFile = path.join(outDir, '03-ads-plan.sql');
const attemptsLog = path.join(outDir, '04-ads-plan-attempts.jsonl');

const STATEMENT_TIMEOUT_MS = 30000;
const SSH_TIMEOUT_MS = 120000;

// This exact request: 2026-10-31..2026-11-06, all markets/types, state enabled, no name/portfolio/asin/sku filter.
// Page/sort/currency are NOT part of the statement (they are applied in C# after the full cohort load), so they
// appear here only as recorded request facts, never as SQL parameters.
const REQUEST = {
  startDate: '2026-10-31',
  endDate: '2026-11-06',
  adType: 'all',
  campaignState: 'enabled',
  targetingMode: 'all',
  displayCurrency: 'CNY',
  shopIds: [], siteIds: [], campaignIds: [], portfolioIds: [], ownerIds: [],
  campaignText: '', asinText: '', skuText: '',
  sortField: 'cost', sortDirection: 'desc', page: 1, pageSize: 50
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
// C# raw-string dedent: the closing delimiter's leading whitespace is removed from every content line.
function dedent(lines, indent) {
  return lines.map(line => {
    if (line.length === 0) return line;
    if (!line.startsWith(indent)) fail('RAW_STRING_INDENT_UNEXPECTED');
    return line.slice(indent.length);
  });
}
function leadingWhitespace(line) { return (line.match(/^\s*/) || [''])[0]; }

// Reconstructs CampaignCte from its two raw-string segments plus the single concatenated projection list.
function extractCampaignCte() {
  const lines = readLines(sourceFile);
  const open = lines.findIndex(line => /internal static string CampaignCte => """/.test(line));
  if (open < 0) fail('CAMPAIGN_CTE_NOT_FOUND');

  // The one concatenation line: "<indent>""" + "\n" + string.Join(',', Additive.Select(AdSum)) + "\n" + """"
  let split = -1;
  for (let i = open + 1; i < lines.length; i++) {
    if (/^\s*"""\s*\+\s*"\\n"\s*\+\s*string\.Join\(',',\s*Additive\.Select\(AdSum\)\)\s*\+\s*"\\n"\s*\+\s*"""\s*$/.test(lines[i])) {
      split = i; break;
    }
  }
  if (split < 0) fail('CAMPAIGN_CTE_CONCATENATION_NOT_FOUND');

  let end = -1;
  for (let i = split + 1; i < lines.length; i++) if (/^\s*""";\s*$/.test(lines[i])) { end = i; break; }
  if (end < 0) fail('CAMPAIGN_CTE_TERMINATOR_NOT_FOUND');

  const indent1 = leadingWhitespace(lines[split]).slice(0, leadingWhitespace(lines[split]).indexOf('"""'));
  const indent2 = leadingWhitespace(lines[end]);
  if (!indent1) fail('RAW_STRING_INDENT_UNEXPECTED');

  const segment1 = dedent(lines.slice(open + 1, split), indent1).join('\n');
  const segment2 = dedent(lines.slice(split + 1, end), indent2).join('\n');

  // Additive + AdSum, read from source rather than assumed.
  const additiveLine = lines.find(line => /private static readonly string\[\] Additive = \[/.test(line));
  if (!additiveLine) fail('ADDITIVE_NOT_FOUND');
  const additive = [...additiveLine.matchAll(/"([a-z_]+)"/g)].map(m => m[1]);
  if (additive.length === 0) fail('ADDITIVE_EMPTY');
  // The AdSum template is read from source; both of its {column} slots are replaced with a global regex, because a
  // single String.replace would leave a literal "{column}" in the projection (invalid SQL). Asserted just below.
  const adSumLine = lines.find(line => /internal static string AdSum\(string column\)/.test(line));
  const adSumTemplate = adSumLine && adSumLine.match(/\$"(sum\(\{column\}\) AS \{column\})"/);
  if (!adSumTemplate) fail('ADSUM_TEMPLATE_UNEXPECTED');
  const projection = additive.map(column => adSumTemplate[1].replace(/\{column\}/g, column)).join(',');
  if (projection.includes('{') || projection.includes('}')) fail('ADSUM_PLACEHOLDER_LEFT');

  const sql = (segment1 + '\n' + projection + '\n' + segment2).trim();
  return { sql, openLine: open + 1, splitLine: split + 1, endLine: end + 1, additive, projection };
}

// The exact list statement = CampaignCte + the string literal used by Load(); read, not retyped.
function extractOrderBySuffix() {
  const lines = readLines(sourceFile);
  const line = lines.find(l => /await Rows\(db, CampaignCte \+ "/.test(l));
  if (!line) fail('LOAD_SUFFIX_NOT_FOUND');
  const match = line.match(/CampaignCte \+ "([^"]+)"/);
  if (!match) fail('LOAD_SUFFIX_UNPARSEABLE');
  const suffix = match[1];
  if (!/^ SELECT \* FROM matched ORDER BY /.test(suffix)) fail('LOAD_SUFFIX_SHAPE_UNEXPECTED');
  return suffix;
}

// Parameter names and their assignment source, taken from Args() itself.
function extractArgsKeys() {
  const lines = readLines(sourceFile);
  const start = lines.findIndex(l => /internal static Dictionary<string, object\?> Args\(AdsQuery q, DateOnly start, DateOnly end\) => new\(\)/.test(l));
  if (start < 0) fail('ARGS_NOT_FOUND');
  let end = -1;
  for (let i = start; i < lines.length; i++) if (/^\s*\};\s*$/.test(lines[i])) { end = i; break; }
  if (end < 0) fail('ARGS_TERMINATOR_NOT_FOUND');
  const body = lines.slice(start, end + 1).join('\n');
  const keys = [...body.matchAll(/\["([a-z_]+)"\]\s*=/g)].map(m => m[1]);
  if (keys.length === 0) fail('ARGS_KEYS_EMPTY');
  return { keys: [...new Set(keys)], startLine: start + 1, endLine: end + 1 };
}

// Parameters exactly as Args() defines them for this request. DateOnly -> DATE, string[] -> ARRAY[...]::text[].
function buildParams() {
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
  const quote = value => "'" + String(value).replace(/'/g, "''") + "'";
  switch (param.kind) {
    case 'date': return 'DATE ' + quote(param.value);
    case 'text': return quote(param.value) + '::text';
    case 'textArray': return 'ARRAY[' + param.value.map(quote).join(',') + ']::text[]';
    default: fail('PARAM_KIND_UNKNOWN');
  }
}
// Replaces every @name placeholder with its typed constant. Fails loudly on an unknown or leftover placeholder,
// so the executed statement can never silently contain a parameter that psql would treat as a client variable.
function substitute(sql, params) {
  const used = new Set();
  const rendered = sql.replace(/@([a-z_][a-z0-9_]*)/g, (whole, name) => {
    if (!Object.prototype.hasOwnProperty.call(params, name)) fail('UNKNOWN_PARAMETER:' + name);
    used.add(name);
    return sqlLiteral(params[name]);
  });
  const leftover = rendered.match(/@[a-z_][a-z0-9_]*/i);
  if (leftover) fail('PARAMETER_LEFTOVER:' + leftover[0]);
  return { rendered, used: [...used].sort() };
}
function sanitize(text) {
  const repo = root.replace(/\\/g, '\\\\');
  let out = String(text || '');
  out = out.split(root).join('<repo>').split(root.replace(/\\/g, '/')).join('<repo>');
  out = out.replace(/[A-Za-z]:\\\\?[^\s"',()]*<repo>/g, '<repo>');
  out = out.replace(/\b[A-Za-z]:\\[^\s"',()]*/g, '<path>');
  return out.replace(/(password|passwd|pwd|secret|apikey|api_key|accesskey|private_key|localpreview:key)\s*[:=]\s*\S+/gi, '$1:<redacted>');
}

function buildStatement() {
  const cte = extractCampaignCte();
  const suffix = extractOrderBySuffix();
  const args = extractArgsKeys();
  const params = buildParams();
  const full = cte.sql + suffix;
  const { rendered, used } = substitute(full, params);
  const declared = new Set(args.keys);
  const missing = used.filter(name => !declared.has(name));
  if (missing.length > 0) fail('PARAMETER_NOT_IN_ARGS:' + missing.join(','));
  // The WITH list opens with the shared materialized layer read; `facts` must still be present behind it.
  if (!rendered.startsWith('WITH layer AS MATERIALIZED (')) fail('STATEMENT_SHAPE_UNEXPECTED');
  if (!rendered.includes('), facts AS (')) fail('STATEMENT_FACTS_MISSING');
  if (!rendered.includes('matched AS (')) fail('STATEMENT_MATCHED_MISSING');
  if (!rendered.includes('SELECT * FROM matched ORDER BY ')) fail('STATEMENT_SUFFIX_MISSING');
  if (!rendered.trimEnd().endsWith('currency')) fail('STATEMENT_TAIL_UNEXPECTED');
  return {
    rendered: rendered.trim(),
    used, declared: args.keys, params,
    source: { file: 'backend/Modules/AdvertisingQueries.cs', cteLines: cte.openLine + '-' + cte.endLine, argsLines: args.startLine + '-' + args.endLine, additive: cte.additive, projection: cte.projection, suffix }
  };
}

function explainSql(statement) {
  return `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='${STATEMENT_TIMEOUT_MS / 1000}s';
SET LOCAL ROLE yfn_reader;
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
${statement};
ROLLBACK;`;
}

// One remote psql call, quiet (no BEGIN/SET/ROLLBACK tags). stderr stays on the server.
function remoteSql(text, timeoutMs) {
  const { ssh } = require('../../server-workbench/run.cjs');
  const wrapper = 'set -eu\n'
    + 'err=$(mktemp)\n'
    + 'if out=$(sudo -n docker exec -i yfn-postgres psql -X -A -t -q -v ON_ERROR_STOP=1 -U yfn_admin -d yfn_data 2>"$err" <<\'YFN_ADS_PLAN_SQL\'\n'
    + text
    + '\nYFN_ADS_PLAN_SQL\n); then rm -f "$err"; printf \'%s\\n\' "$out"; else '
    + 'rc=$?; '
    + 'if grep -q \'statement timeout\' "$err"; then printf \'{"kind":"ads_plan_statement_timeout"}\\n\'; else '
    + 'printf \'{"kind":"ads_plan_psql_failed","exit":%s}\\n\' "$rc"; fi; '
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

function prepare() {
  const built = buildStatement();
  const requestRecord = {
    ...REQUEST,
    paramsAsSqlConstants: Object.fromEntries(Object.entries(built.params).map(([k, v]) => [k, sqlLiteral(v)]))
  };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(sqlFile, explainSql(built.rendered));
  const receipt = save(prepareReceipt, {
    ok: true, mode: 'prepare', networkCalls: 0, databaseConnections: 0,
    endpoint: 'POST /api/ads/campaigns/query',
    source: built.source,
    statementSha256: sha256(built.rendered),
    substitutedParameters: built.used,
    declaredArgsKeys: built.declared,
    request: requestRecord,
    notInStatement: ['sort.field', 'sort.direction', 'page', 'pageSize', 'displayCurrency'],
    sqlFile: 'tmp/ui-performance/03-ads-plan.sql',
    statementTimeoutMs: STATEMENT_TIMEOUT_MS,
    note: 'EXPLAIN ANALYZE executes this statement once, read-only. Page/sort are applied in C# after the full cohort load, so page 1/size 50 does not bound database work.'
  });
  console.log(JSON.stringify({ ok: true, mode: 'prepare', cteLines: built.source.cteLines,
    params: built.used.length, statementSha256: receipt.statementSha256 }));
}

function planSummary(planRoot) {
  const rows = [];
  const walk = (node, depth) => {
    if (!node) return;
    rows.push({
      depth, nodeType: node['Node Type'], relation: node['Relation Name'] ?? null,
      actualRows: node['Actual Rows'] ?? null, actualLoops: node['Actual Loops'] ?? null,
      actualTotalMs: node['Actual Total Time'] ?? null,
      sharedHitBlocks: node['Shared Hit Blocks'] ?? null, sharedReadBlocks: node['Shared Read Blocks'] ?? null,
      tempReadBlocks: node['Temp Read Blocks'] ?? null, tempWrittenBlocks: node['Temp Written Blocks'] ?? null,
      sortMethod: node['Sort Method'] ?? null, cteScan: node['CTE Name'] ?? null
    });
    for (const child of node.Plans || []) walk(child, depth + 1);
  };
  walk(planRoot, 0);
  const top = rows.slice().sort((a, b) => (b.actualTotalMs || 0) - (a.actualTotalMs || 0)).slice(0, 25);
  const cteScans = rows.filter(r => r.nodeType === 'CTE Scan').map(r => ({ cteScan: r.cteScan, actualRows: r.actualRows, loops: r.actualLoops, actualTotalMs: r.actualTotalMs }));
  return { nodeCount: rows.length, truncated: rows.length > top.length, cteScans, topByActualTotalTime: top };
}

function explain() {
  if (fs.existsSync(summaryReceipt)) fail('ADS_PLAN_ALREADY_RECORDED_NOT_REPLAYED');
  const prepared = fs.existsSync(prepareReceipt) ? JSON.parse(fs.readFileSync(prepareReceipt, 'utf8')) : null;
  if (!prepared) fail('EXPLAIN_REQUIRES_PREPARE_FIRST');
  const built = buildStatement();
  if (sha256(built.rendered) !== prepared.statementSha256) fail('SOURCE_CHANGED_SINCE_PREPARE_RERUN_PREPARE');

  appendAttempt({ step: 'ads_explain', statementSha256: prepared.statementSha256, statementTimeoutMs: STATEMENT_TIMEOUT_MS });
  const started = Date.now();
  const output = remoteSql(explainSql(built.rendered), SSH_TIMEOUT_MS);
  const elapsedMs = Date.now() - started;

  fs.writeFileSync(rawFile, sanitize(output));
  const plan = extractJsonArray(output);
  if (!plan) {
    const marker = String(output || '').split(/\r?\n/).map(r => r.trim())
      .filter(r => r.startsWith('{"kind"')).map(r => { try { return JSON.parse(r); } catch { return null; } }).find(Boolean);
    const status = marker && marker.kind === 'ads_plan_statement_timeout' ? 'timeout'
      : marker && marker.kind === 'ads_plan_psql_failed' ? 'psql_error' : 'parse_error';
    const receipt = save(summaryReceipt, {
      ok: false, status, step: 'ads_explain', statementSha256: prepared.statementSha256,
      statementTimeoutMs: STATEMENT_TIMEOUT_MS, retried: false, elapsedIncludesTransportMs: elapsedMs,
      rawOutput: 'tmp/ui-performance/03-ads-plan-raw.txt', psqlExit: marker ? (marker.exit ?? null) : null,
      note: status === 'parse_error'
        ? 'No parseable plan array; sanitized raw text saved first. Client-side parse outcome, not proven SQL failure.'
        : status === 'timeout'
          ? 'Cancelled by statement_timeout. Reported, not retried.'
          : 'psql exited non-zero for another reason; details redacted on the server.'
    });
    appendAttempt({ step: 'ads_explain', status, elapsedIncludesTransportMs: elapsedMs });
    console.log(JSON.stringify({ ok: false, status, elapsedIncludesTransportMs: elapsedMs }));
    process.exitCode = 2;
    return receipt;
  }

  const document = Array.isArray(plan) ? plan[0] : plan;
  const summary = planSummary(document.Plan || {});
  fs.writeFileSync(planFile, JSON.stringify(document, null, 2));
  const receipt = save(summaryReceipt, {
    ok: true, status: 'planned', step: 'ads_explain',
    statementSha256: prepared.statementSha256,
    statementTimeoutMs: STATEMENT_TIMEOUT_MS, retried: false, elapsedIncludesTransportMs: elapsedMs,
    planningTimeMs: document['Planning Time'] ?? null,
    executionTimeMs: document['Execution Time'] ?? null,
    rawOutput: 'tmp/ui-performance/03-ads-plan-raw.txt',
    fullPlan: 'tmp/ui-performance/04-ads-plan.json',
    nodes: summary,
    note: 'One execution of the list cohort statement. Request-level cost multiplies by the number of times the endpoint runs this pipeline (1 with comparison off, 3 with comparison on).'
  });
  appendAttempt({ step: 'ads_explain', status: 'planned', elapsedIncludesTransportMs: elapsedMs, executionTimeMs: receipt.executionTimeMs });
  console.log(JSON.stringify({ ok: true, status: 'planned', planningTimeMs: receipt.planningTimeMs,
    executionTimeMs: receipt.executionTimeMs, nodeCount: summary.nodeCount, elapsedIncludesTransportMs: elapsedMs }));
  return receipt;
}

function main() {
  const mode = process.argv[2];
  if (mode === 'prepare') prepare();
  else if (mode === 'explain') explain();
  else fail('UNKNOWN_MODE_USE_PREPARE_OR_EXPLAIN');
}
// Only run when invoked directly, so the exported extractors can be exercised without executing a step.
if (require.main === module) {
  try { main(); } catch (error) {
    console.error(/^[A-Z][A-Z0-9_:,]{1,160}$/.test(error.message) ? error.message : 'ADS_PLAN_STEP_FAILED_DETAILS_REDACTED');
    process.exitCode = 1;
  }
}
module.exports = { extractCampaignCte, extractOrderBySuffix, extractArgsKeys, buildStatement, substitute, sqlLiteral, buildParams };
