import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { WORKBENCH_OPERATIONS, prepareOperation, shanghaiYesterday } from '../src/workbench-catalog.mjs';
import { WorkbenchClient, projectResponse } from '../src/workbench-client.mjs';
import { workbenchTools, accessMode } from '../src/workbench-tools.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { runPi } from '../src/pi-runtime.mjs';

function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'workbench-test-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function configured(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'offline-only', enabled: true, models: [model] };
  const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
  const settings = new SettingsStore(dir); settings.save({ revision: 0, channels: [channel], defaultSelection: selection }); return settings;
}
function sales(query) { return { queryEcho: query, rows: [{ identity: { sourceAccount: 'fixture', marketId: '49', asin: 'B012345678', currency: 'EUR' }, metrics: { units: { value: '2', state: 'present' }, sales: { value: null, state: 'missing' } } }], total: 22, count: 22, page: query.page, pageSize: query.pageSize, source: `${query.source}/page`, grain: query.source === 'salesAnalysis' ? 'asin' : 'source', totals: [{ currency: 'EUR', metrics: { units: { value: '102', state: 'present' }, sales: { value: null, state: 'missing' } } }], coverage: { missingDates: [] }, sourceCoverage: { sourceId: `${query.source}/page` }, completeness: 'partial', conversion: { requested: 'original', applied: 'original' }, asOf: '2026-11-08T00:00:00Z', warnings: ['fixture'] }; }
const fixture = () => new WorkbenchClient(async (_url, init) => Response.json(sales(JSON.parse(init.body))));
function completion(tool) {
  const delta = tool ? { role: 'assistant', tool_calls: [{ index: 0, id: 'wb_call', type: 'function', function: { name: 'workbench_query', arguments: JSON.stringify({ operation: 'sales_salesAnalysis', parametersJson: '{"pageSize":1}' }) } }] } : { role: 'assistant', content: '102 pieces; source incomplete.' };
  return new Response(`data: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
}
test('Shanghai yesterday is host computed at midnight/year/leap boundaries', () => {
  assert.equal(shanghaiYesterday(new Date('2026-11-07T15:59:59Z')), '2026-11-06');
  assert.equal(shanghaiYesterday(new Date('2026-11-07T16:00:00Z')), '2026-11-07');
  assert.equal(shanghaiYesterday(new Date('2026-12-31T16:00:00Z')), '2026-12-31');
  assert.equal(shanghaiYesterday(new Date('2024-02-29T16:00:00Z')), '2024-02-29');
});
test('catalog admits exact typed paths only, keeps distinct sources and bounded lists/dates', () => {
  assert.ok(Object.keys(WORKBENCH_OPERATIONS).length > 40);
  for (const op of Object.values(WORKBENCH_OPERATIONS)) { assert.match(op.path, /^\/api\//); assert.ok(['GET', 'POST'].includes(op.method)); assert.doesNotMatch(op.path, /refresh|translations|jev|collection|imports|settings|\/data\//); }
  const p = prepareOperation('sales_salesAnalysis', {}, new Date('2026-11-08T03:00:00Z'));
  assert.equal(p.query.startDate, '2026-11-07'); assert.equal(p.query.source, 'salesAnalysis'); assert.equal(p.query.sort.field, 'units');
  for (const args of [{ url: 'http://evil' }, { pageSize: 51 }, { source: 'productAnalyzeMultiIndex' }, { startDate: '2026-02-30' }, { startDate: '2026-11-07' }, { shopIds: ['x'.repeat(201)] }, { sort: { field: 'units', direction: 'desc', sql: 'x' } }]) assert.throws(() => prepareOperation('sales_salesAnalysis', args));
  assert.throws(() => prepareOperation('unknown', {}));
  assert.throws(() => prepareOperation('top100_snapshot', { snapshotId: '../private' }));
  assert.throws(() => prepareOperation('keyword_ranks', { projectId: 'p', siteCode: 'DE', keyword: 'k', startDate: '2026-01-01', endDate: '2026-03-01' }));
});
test('sales HTTP preserves source/grain/totals/null and confirms echoed scope without summing page', async () => {
  const requests = [];
  const client = new WorkbenchClient(async (url, init) => { requests.push({ url, init }); return Response.json(sales(JSON.parse(init.body))); });
  const r = await client.query('sales_salesAnalysis', { pageSize: 1 });
  assert.equal(requests.length, 1); assert.equal(requests[0].url.origin, 'http://127.0.0.1:5174'); assert.equal(requests[0].init.redirect, 'error'); assert.equal(r.data.totals[0].metrics.units.value, '102'); assert.equal(r.data.rows[0].metrics.units.value, '2'); assert.equal(r.data.totals[0].metrics.sales.value, null); assert.equal(r.projection.partial, true);
  const mismatch = new WorkbenchClient(async (_u, init) => { const d = sales(JSON.parse(init.body)); d.queryEcho.shopIds = ['wrong']; return Response.json(d); });
  await assert.rejects(mismatch.query('sales_salesAnalysis', { shopIds: ['49'] }), e => e.code === 'workbenchScopeMismatch');
});
test('response projection excludes private/raw fields and labels nested truncation', () => {
  const r = projectResponse(WORKBENCH_OPERATIONS.shops, { rows: Array.from({ length: 70 }, () => ({ shopId: 'x', token: 'secret', raw: { secret: 'x' } })), total: 70, page: 1, pageSize: 70, credentials: ['secret'], unknownField: 'not published' });
  assert.equal(r.data.rows.length, 50); assert.deepEqual(r.data.rows[0], { shopId: 'x' }); assert.equal(r.data.credentials, undefined); assert.equal(r.data.unknownField, undefined); assert.deepEqual(r.projection.truncatedPaths, ['rows']); assert.equal(r.projection.partial, true);
  assert.throws(() => projectResponse(WORKBENCH_OPERATIONS.shops, { secret: 'x' }));
});
test('transport errors are not retried; cancellation and size limits fail explicitly', async () => {
  let n = 0; const c = new WorkbenchClient(async () => { n++; return new Response('sensitive server error', { status: 503 }); });
  await assert.rejects(c.query('shops', {}), e => e.code === 'workbenchUnavailable' && !e.message.includes('sensitive')); assert.equal(n, 1);
  const a = new AbortController(); a.abort(); await assert.rejects(c.query('shops', {}, a.signal), e => e.code === 'workbenchCancelled'); assert.equal(n, 1);
  await assert.rejects(new WorkbenchClient(async () => new Response('x'.repeat(2 * 1024 * 1024 + 1))).query('shops', {}), e => e.code === 'workbenchTooLarge');
});
test('GET array arguments repeat their exact field; path identifiers are encoded not arbitrary URLs', async () => {
  let sent; const c = new WorkbenchClient(async url => { sent = url; return Response.json({ people: [], scope: {}, actualScope: {} }); });
  await c.query('goal_dashboard', { personIds: ['p1', 'p2'] }); assert.deepEqual(sent.searchParams.getAll('personIds'), ['p1', 'p2']);
});
test('catalog is offline, each query saves one scoped evidence, the configured read limit denies the next read', async () => {
  let n = 0; const saved = []; const tools = workbenchTools({ client: new WorkbenchClient(async (_u, init) => { n++; return Response.json(sales(JSON.parse(init.body))); }), saveEvidence: e => saved.push(e), maxReads: 12 });
  await tools[0].execute('c', { operation: 'sales_salesAnalysis' }); assert.equal(n, 0);
  for (let i = 0; i < 12; i++) await tools[1].execute('q', { operation: 'sales_salesAnalysis', parametersJson: '{"pageSize":1}' });
  await assert.rejects(tools[1].execute('q', { operation: 'sales_salesAnalysis', parametersJson: '{}' }), e => e.code === 'workbenchReadLimit');
  assert.equal(n, 12); assert.equal(saved.length, 12); assert.equal(saved[0].reference.scope, null); assert.equal(saved[0].reference.kind, 'workbench'); assert.equal(saved[0].reference.query.startDate, shanghaiYesterday());
});
test('ordinary legacy session upgrade requires confirmation, retains history, ASIN cannot broaden', async t => {
  const dir = temp(t), settings = configured(dir); let names;
  const store = new SessionStore(dir, settings, async args => { names = args.tools.map(t => t.name); return { entries: [], text: 'ok', error: null }; }, { validateScope: async s => s });
  const plain = await store.create({}); await store.send(store.prepare(plain.id, 'old message'), () => {}); assert.deepEqual(names, []);
  const before = store.read(plain.id); delete before.dataAccess; writeFileSync(store.file(plain.id), JSON.stringify(before)); assert.equal(accessMode(before), 'none');
  await assert.rejects(store.select(plain.id, { dataAccess: 'workspace' }), e => e.code === 'invalidInput');
  const upgraded = await store.select(plain.id, { dataAccess: 'workspace', confirmWorkspaceAccess: true }); assert.deepEqual(upgraded.messages, before.messages);
  await store.send(store.prepare(plain.id, 'query'), () => {}); assert.deepEqual(names, ['workbench_catalog', 'workbench_query']);
  const s = { sourceAccount: 'a', marketId: '49', asin: 'B012345678', endDate: '2026-11-07', displayCurrency: 'original' };
  const bound = await store.create({ businessScope: s }); await assert.rejects(store.select(bound.id, { businessScope: null, dataAccess: 'workspace', confirmWorkspaceAccess: true }), e => e.code === 'accessLocked');
  await assert.rejects(store.create({ businessScope: s, dataAccess: 'workspace' }), e => e.code === 'invalidInput');
});
test('actual Pi offline tool round persists workbench evidence and host basis without fake ASIN', async t => {
  const dir = temp(t), settings = configured(dir), payloads = []; let n = 0;
  const store = new SessionStore(dir, settings, args => runPi({ ...args, fetch: async (_u, init) => { payloads.push(JSON.parse(init.body)); return completion(n++ === 0); } }), null, null, fixture());
  const c = await store.create({ dataAccess: 'workspace' });
  const result = await store.send(store.prepare(c.id, '昨天销量'), () => {});
  assert.equal(result.lastError, null); assert.equal(payloads.length, 2); assert.equal(result.evidence.length, 1); assert.equal(result.evidence[0].kind, 'workbench');
  assert.deepEqual(result.messages[1].basis.tools, ['workbench_query']); assert.equal(result.messages[1].basis.dataAccess, 'workspace'); assert.deepEqual(result.messages[1].basis.evidenceIds, [result.evidence[0].id]);
  assert.ok(JSON.stringify(payloads[0]).includes('Asia/Shanghai')); assert.ok(!JSON.stringify(payloads[0]).includes('当前没有经营数据工具'));
  assert.ok(JSON.stringify(payloads[0]).includes('不是“有销量商品数”')); assert.ok(JSON.stringify(payloads[0]).includes('并不自动意味着重复')); assert.ok(JSON.stringify(payloads[0]).includes('不是retrievedAt查询时间'));
  const other = await store.create({}); assert.throws(() => store.evidence(other.id, result.evidence[0].id), e => e.code === 'evidenceNotFound');
});
test('source-grounded domain projections retain business payload and quality without scheduler routes', () => {
  const fixtures = {
    ads_budget: { item: { current: { usage: null } }, coverage: { state: 'partial' }, conversion: { applied: 'original' } },
    fba_distribution: { scope: { snapshotVersion: 'fixture' }, queryEcho: { page: 1, pageSize: 25 }, rows: [], totalRows: 1, state: 'unavailable', totals: { total: null }, generatedAt: 'now', warnings: [] },
    fba_distribution_detail: { ledger: [{ rowKey: 'exact' }], movements: [], reconciliation: [], movementCoverage: { missingDates: ['2026-11-07'] }, totalMovementRows: 51, movementsTruncated: true },
    inventory_aging: { unit: 'yuan', quality: { missingSkuRows: 2 }, categories: [], summary: { inventoryValue: { value: null, knownValue: '12', missingRows: 2 } } },
    fba_transit: { definition: { unit: 'calendarDays' }, freshness: { coverage: 'partial' }, quality: { excludedCount: 1 }, rows: [] },
    review_asin: { nodes: [{ id: 'branch' }], tables: [], summary: { yesterday: null }, warnings: [] },
    products_returns: { rows: [{ reason: 'fixture', quantity: null }], completeness: 'partial' },
    competitor_products: { projectId: 'p', siteCode: 'DE', date: '2026-11-07', businessDate: '2026-11-08', items: [{ state: 'noData', metrics: null }] },
    keyword_ranks: { rows: [], pairStates: [{ state: 'missing' }], naturalFailures: ['fixture'], range: { from: '2026-11-07', to: '2026-11-07' } },
    top100_snapshots: { snapshots: [], hasMore: true, limit: 50, offset: 0, businessDate: '2026-11-08' },
    goal_dashboard: { people: [], team: { actual: null }, actualScope: { state: 'partial' }, conversion: { applied: 'CNY' } },
    personnel_rows: { rows: [], totalRows: 12, month: '2026-11', previousMonth: '2026-10', targetGroup: 'fixture' },
  };
  for (const [name, body] of Object.entries(fixtures)) assert.deepEqual(projectResponse(WORKBENCH_OPERATIONS[name], body).data, body, name);
  assert.equal(projectResponse(WORKBENCH_OPERATIONS.top100_snapshots, fixtures.top100_snapshots).projection.partial, true);
  assert.equal(projectResponse(WORKBENCH_OPERATIONS.fba_distribution_detail, fixtures.fba_distribution_detail).projection.partial, true);
  assert.equal(WORKBENCH_OPERATIONS.operations_scope, undefined);
});
test('decision metadata is not paginated as business rows and single item is not a missing page', () => {
  const nodes = Array.from({ length: 72 }, (_, i) => ({ id: String(i) }));
  assert.equal(projectResponse(WORKBENCH_OPERATIONS.review_asin, { nodes }).data.nodes.length, 72);
  assert.equal(projectResponse(WORKBENCH_OPERATIONS.ads_budget, { rows: [], total: 1, item: { current: null } }).projection.partial, false);
});
