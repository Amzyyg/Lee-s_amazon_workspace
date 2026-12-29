import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJijiaSettings } from './jijia-settings.mjs';
import { createJijiaRateLimit } from './jijia-mcp.mjs';

const server = { appId: 'fixture-server-id', appKey: 'fixture-server-key' };
const page = { appId: 'fixture-page-id', appKey: 'fixture-page-key' };
const next = { appId: 'fixture-next-id', appKey: 'fixture-next-key' };
const allSecrets = Object.values({ ...page, serverId: server.appId, serverKey: server.appKey,
  nextId: next.appId, nextKey: next.appKey });
const props = fields => Object.fromEntries(fields.split(' ').map(key => [key, { type: 'string' }]));
const paging = { page: { type: 'integer', minimum: 1 }, pagesize: { type: 'integer' } };
const shape = (properties, required) => ({ type: 'object', additionalProperties: false, properties, required });
const sales = {
  name: 'post_operation_sts_salesAnalysis_page',
  inputSchema: shape({ body: shape({ ...paging, ...props('beginDate endDate groupByType asin msku'),
    showCurrencyType: { type: 'string', const: 'YUAN' } },
  ['beginDate', 'endDate', 'groupByType', 'showCurrencyType', 'page', 'pagesize']) }, ['body']),
  annotations: { readOnlyHint: true },
};
const inventory = {
  name: 'post_purchase_store_inventory_page',
  inputSchema: shape({ ...paging, filterQuantity: { type: 'boolean', const: false },
    ...Object.fromEntries(['asinList', 'mskuList', 'skuList'].map(id => [id, { type: 'array', items: { type: 'string' } }])) },
  ['page', 'pagesize']),
};

function assertNoSecrets(value) {
  const json = JSON.stringify(value);
  for (const secret of allSecrets) assert.equal(json.includes(secret), false);
}

function fixture(t, { config = server, intercept, now, fetchImpl } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'jijia-settings-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const calls = [];
  const settings = createJijiaSettings({ settingsDirectory: directory, config, now, rateLimit: createJijiaRateLimit(now),
    fetchImpl: fetchImpl ?? (async (url, options) => {
      const { id, method, params } = JSON.parse(options.body);
      const [, module] = /\/gerp-([a-z-]+)\/streamable$/.exec(url);
      const reply = result => Response.json({ jsonrpc: '2.0', id, result });
      const call = { module, method, params, id, options, reply };
      calls.push(call);
      const special = await intercept?.(call);
      if (special) return special;
      if (method === 'initialize') return reply({ protocolVersion: '2025-11-25', capabilities: { tools: {} } });
      if (method === 'notifications/initialized') return new Response(null, { status: 202 });
      if (method === 'tools/list') return reply({ tools: { stats: [sales], store: [inventory] }[module] ?? [] });
      throw new Error('Unexpected tool call');
    }),
  });
  const view = () => settings.snapshot().view;
  const context = { signal: new AbortController().signal, protectedSecrets: [], verify: async () => {} };
  const change = (op, draft = {}, revision = view().revision) => settings.change({ op, revision, ...draft }, context);
  const query = (id, params, extra = {}) => {
    const snapshot = settings.snapshot();
    const capability = snapshot.options.capabilities.find(capability => capability.id === id);
    return snapshot.client.query({ capabilityId: id, revision: capability?.revision, params }, {
      ...context, secrets: settings.secrets(), markChanged: id => settings.markChanged(id, snapshot.document.revision), ...extra,
    });
  };
  return { settings, directory, path: join(directory, 'jijia-settings', 'store.json'), calls, view, change, query, context };
}

test('保存先落盘再核对，去除首尾空格，视图不回显凭证，清除后回到启动配置', async t => {
  const f = fixture(t, { intercept({ options, method }) {
    if (method !== 'initialize') return;
    assert.equal(JSON.parse(readFileSync(f.path, 'utf8')).page.appId, page.appId);
    assert.equal(options.headers['X-App-Id'], page.appId);
    assert.equal(options.headers['X-App-Key'], page.appKey);
  } });
  assert.deepEqual([f.view().source, f.view().state, f.view().revision], ['server', 'pendingApproval', 0]);
  const checked = await f.change('save', { appId: ' ' + page.appId + ' ', appKey: '\t' + page.appKey });
  assert.equal(checked.source, 'page');
  assert.equal(checked.hasCredentials, true);
  assert.equal(checked.writable, true);
  assert.equal(checked.state, 'ready');
  assert.equal(checked.lastCheck.status, 'ok');
  assert.deepEqual(checked.tools.map(tool => tool.status), ['enabled', 'enabled']);
  assert.equal(f.settings.snapshot().options.capabilities.length, 2);
  assert.ok(JSON.parse(readFileSync(f.path, 'utf8')).pins.every(pin => /^[a-f0-9]{64}$/.test(pin.schemaRevision)));
  assertNoSecrets(checked);
  await assert.rejects(f.change('clear', {}, 0), { code: 'settingsConflict' });
  const cleared = await f.change('clear');
  assert.equal(cleared.source, 'server');
  assert.equal(cleared.lastCheck, null);
  assert.equal(f.settings.snapshot().options.capabilities.length, 0);
  assert.equal(JSON.parse(readFileSync(f.path, 'utf8')).page, null);
  assertNoSecrets(cleared);
});

test('保存校验格式，存储位置不安全时拒绝读取或覆盖', async t => {
  const f = fixture(t, { config: null });
  assert.equal(f.view().state, 'unconfigured');
  await assert.rejects(f.change('save', { ...page, appKey: 'a b' }), { code: 'invalidCredentials' });
  await assert.rejects(f.change('save', { ...page, extra: true }), { code: 'invalidRequest' });
  await assert.rejects(f.change('check'), { code: 'invalidCredentials' });
  const saved = await f.change('save', page);
  const folder = join(f.directory, 'jijia-settings');
  if (process.platform !== 'win32') {
    assert.equal(statSync(folder).mode & 0o777, 0o700);
    assert.equal(statSync(f.path).mode & 0o777, 0o600);
    chmodSync(f.path, 0o644);
    assert.throws(f.view, { code: 'settingsUnavailable' });
    await assert.rejects(f.change('clear', {}, saved.revision), { code: 'settingsUnavailable' });
    chmodSync(f.path, 0o600);
    chmodSync(folder, 0o755);
    assert.throws(f.view, { code: 'settingsUnavailable' });
    chmodSync(folder, 0o700);
  }
  assert.equal((await f.change('clear')).source, 'none');
  rmSync(folder, { recursive: true });
  writeFileSync(folder, 'not a directory');
  assert.throws(f.view, { code: 'settingsUnavailable' });
  await assert.rejects(f.change('save', page, 0), { code: 'settingsUnavailable' });
});

test('W1c 损坏的设置字段拒绝读取', async t => {
  const f = fixture(t);
  await f.change('save', page);
  const document = JSON.parse(readFileSync(f.path, 'utf8'));
  const corruptions = [
    { ...document, extra: true },
    { ...document, page: { ...document.page, extra: true } },
    { ...document, lastCheck: { ...document.lastCheck, extra: true } },
    { ...document, pins: [{ ...document.pins[0], tool: 'injected-tool' }, document.pins[1]] },
    { ...document, pins: [{ ...document.pins[0], id: 'fba-inventory' }, document.pins[1]] },
  ];
  const results = [];
  for (const corrupt of corruptions) {
    writeFileSync(f.path, JSON.stringify(corrupt));
    try { f.view(); results.push('accepted'); } catch (error) { results.push(error.code); }
  }
  assert.deepEqual(results, corruptions.map(() => 'settingsUnavailable'));
});

test('产品库存保留混合仓库、映射数量和库龄，长库龄只合计三个非重叠分桶', async t => {
  const stock = { warehouseId: 121, warehouseType: 'FBA', asin: 'B000000001', msku: 'MSKU-1', sku: 'SKU-1',
    availableQuantity: 124, reservedQuantity: 12, inboundQuantity: '120', inventoryQuantity: '136', defectiveQuantity: 0,
    inventoryAge0to1Month: '2', inventoryAge1to2Month: 3, inventoryAge2to3Month: 4, inventoryAge3to6Month: 5,
    inventoryAge6to9Month: '12', inventoryAge9to12Month: '3', inventoryAge12MonthUp: 2,
    inventoryAge0to3Month: 99, inventoryAge9to11Month: 99, purchaseCost: 45, arrivedCost: 16 };
  const f = fixture(t, { config: { appId: '12', appKey: page.appKey }, intercept({ method, reply }) {
    if (method === 'tools/call') return reply({ structuredContent: { data: { total: 3, rows: [
      stock,
      { ...stock, warehouseId: 'DOMESTIC-12', warehouseType: 'DOMESTIC', msku: '12', inventoryAge9to12Month: null },
      { ...stock, warehouseId: undefined, sku: page.appKey, inventoryAge6to9Month: ' ',
        inventoryAge9to12Month: 0, inventoryAge12MonthUp: 0 },
    ] } } });
  } });
  await f.change('check');
  const result = await f.query('product-inventory', { asin: stock.asin, msku: stock.msku, sku: stock.sku, pageSize: 50 });
  assert.deepEqual(f.calls.at(-1).params, { name: inventory.name,
    arguments: { page: 1, pagesize: 50, filterQuantity: false, asinList: [stock.asin], mskuList: [stock.msku], skuList: [stock.sku] } });
  assert.deepEqual(result.rows[0], {
    warehouseId: 121, warehouseType: 'FBA', asin: stock.asin, msku: stock.msku, sku: stock.sku,
    availableQuantity: 124, reservedQuantity: 12, inboundQuantity: '120', inventoryQuantity: '136', defectiveQuantity: 0,
    age0To30: '2', age31To60: 3, age61To90: 4, age91To180: 5, ageOver180: 17,
  });
  assert.equal(result.rows[1].warehouseId, 'DOMESTIC-12');
  assert.equal(result.rows[1].msku, null);
  assert.equal(result.rows[1].ageOver180, null);
  assert.equal(result.rows[2].warehouseId, null);
  assert.equal(result.rows[2].sku, null);
  assert.equal(result.rows[2].ageOver180, null);
  assert.match(result.gaps.join(' '), /缺少可显示的仓库编号/);
  assert.match(result.scope, /当前库存快照，含 FBA 及其他仓库，请按仓库类型区分/);
  assert.equal(result.asOf, null);
  assert.doesNotMatch(JSON.stringify(result), /purchaseCost|arrivedCost|inventoryAge0to3Month|fixture-page-key/);
});

test('换凭证时立即清空旧开通，并在核对失败后保留新凭证和检查结果', async t => {
  const f = fixture(t, { intercept({ options, method }) {
    if (options.headers['X-App-Id'] !== next.appId || method !== 'initialize') return;
    assert.equal(f.view().tools.every(tool => tool.status === 'unchecked'), true);
    assert.equal(f.settings.snapshot().options.capabilities.length, 0);
    return new Response(next.appId + ' ' + next.appKey, { status: 403 });
  } });
  await f.change('save', page);
  const failed = await f.change('save', next);
  assert.equal(failed.source, 'page');
  assert.equal(failed.hasCredentials, true);
  assert.equal(failed.state, 'unavailable');
  assert.equal(failed.lastCheck.status, 'failed');
  assert.equal(failed.tools.every(tool => tool.status === 'error'), true);
  assert.deepEqual(JSON.parse(readFileSync(f.path, 'utf8')).page, next);
  assertNoSecrets(failed);
});

test('核对期间清除凭证，旧核对返回冲突且不覆盖新设置', async t => {
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const f = fixture(t, { async intercept({ module, method }) {
    if (method === 'initialize' && module === 'stats') {
      started.resolve();
      await resume.promise;
    }
  } });
  const checking = f.change('save', page);
  await started.promise;
  const cleared = await f.change('clear');
  resume.resolve();
  await assert.rejects(checking, { code: 'settingsConflict' });
  assert.deepEqual(f.view(), cleared);
  assert.equal(cleared.source, 'server');
  assert.equal(cleared.lastCheck, null);
});

test('核对按候选回退，单次只连接每个模块一次，并识别只读标记和参数不符', async t => {
  let blockedStore = false;
  const f = fixture(t, { intercept({ module, method, reply }) {
    if (method === 'initialize' && module === 'stats') return new Response(null, { status: 403 });
    if (method === 'initialize' && module === 'store' && !blockedStore) return new Response(null, { status: 403 });
    if (method === 'initialize' && module === 'inventory') return new Response(null, { status: 502 });
    if (method !== 'tools/list') return;
    if (module === 'store') return reply({ tools: [{ ...inventory, annotations: { destructiveHint: true } }] });
    if (module === 'data') return reply({ tools: [sales, { ...inventory, inputSchema: shape(paging) }] });
  } });
  const view = await f.change('check');
  assert.equal(view.lastCheck.status, 'partial');
  assert.deepEqual(view.tools.map(({ status, module }) => [status, module]),
    [['enabled', 'data'], ['schemaMismatch', 'data']]);
  assert.match(view.tools[1].detail, /filterQuantity.*asinList.*mskuList.*skuList/);
  assert.equal(f.calls.filter(call => call.method === 'initialize' && call.module === 'data').length, 1);
  assert.equal(f.calls.filter(call => call.method === 'initialize' && call.module === 'store').length, 1);
  assert.equal(f.settings.snapshot().options.capabilities.length, 1);
  assert.equal(f.settings.snapshot().options.modules.some(({ id }) => id === 'data'), false);
  await assert.rejects(f.settings.snapshot().client.discover('data', { ...f.context, secrets: [] }), { code: 'invalidRequest' });
  blockedStore = true;
  assert.equal((await f.change('check')).tools[1].status, 'notReadOnly');
});

test('查询使用钉住的包装参数，显示多站点和部分结果，指纹变化后由核对重新开通', async t => {
  let drift = false;
  let knownTotal = true;
  const f = fixture(t, { intercept({ module, method, reply }) {
    if (module !== 'stats') return;
    if (method === 'tools/list' && drift) return reply({ tools: [{ ...sales, description: 'new revision' }] });
    if (method !== 'tools/call') return;
    return reply({ content: [{ type: 'text', text: JSON.stringify({ code: 200, data: { data: {
      rows: [{ marketId: 'UK', asin: 'B000000001', orders: 1, netProfit: 9, remarks: page.appId },
        { marketId: 'DE', asin: 'prefix-' + page.appId, orders: 2, orderProductSalesAmount: { currencyAmount: '19.90' } },
        { asin: 'B000000002', orders: 3, msku: page.appKey }],
      ...(knownTotal && { total: 26 }),
    } } }) }] });
  } });
  const input = { beginDate: '2026-12-01', endDate: '2026-12-15', asin: 'B000000001', groupByType: 'market', pageSize: 50 };
  await f.change('save', page);
  const report = await f.query('sales-performance', input);
  assert.deepEqual(f.calls.at(-1).params, { name: sales.name, arguments: { body: {
    beginDate: input.beginDate, endDate: input.endDate, groupByType: 'market', showCurrencyType: 'YUAN',
    page: 1, pagesize: 50, asin: 'B000000001',
  } } });
  assert.deepEqual(report.rows.map(row => row.marketId), ['UK', 'DE', null]);
  assert.equal(report.rows[1].sales, '19.90');
  assert.equal(report.rows[1].asin, null);
  assert.equal(report.rows[0].currency, '人民币（积加折算）');
  assert.equal(report.rows[2].msku, null);
  assert.equal(report.truncated, true);
  assert.equal(report.state, 'incomplete');
  assert.match(report.scope, /账号已授权全部店铺.*人民币（积加折算）/);
  assert.match(report.gaps.join(' '), /缺少可显示的站点/);
  assertNoSecrets(report);
  assert.doesNotMatch(JSON.stringify(report), /netProfit|remarks/);
  knownTotal = false;
  const unknown = await f.query('sales-performance', input);
  assert.equal(unknown.state, 'incomplete');
  assert.match(unknown.gaps.join(' '), /总数/);
  drift = true;
  const calls = f.calls.filter(call => call.method === 'tools/call').length;
  await assert.rejects(f.query('sales-performance', input), { code: 'revisionConflict' });
  assert.equal(f.view().tools[0].status, 'changed');
  assert.equal(f.settings.snapshot().options.capabilities.some(item => item.id === 'sales-performance'), false);
  assert.equal(f.calls.filter(call => call.method === 'tools/call').length, calls);
  assert.equal((await f.change('check')).tools[0].status, 'enabled');
  await f.query('sales-performance', input);
});

test('积加业务失败从不展示原文和字段值，只给顶层字段名与类型', async t => {
  let invalidText = false;
  const f = fixture(t, { intercept({ method, module, reply }) {
    if (method !== 'tools/call' || module !== 'stats') return;
    if (invalidText) return reply({ content: [{ type: 'text', text: page.appKey }] });
    return reply({ structuredContent: {
      code: 403, message: page.appId, [page.appKey]: 'secret property', data: { rows: [], total: 0 },
    } });
  } });
  await f.change('save', page);
  const query = () => f.query('sales-performance', { beginDate: '2026-12-01', endDate: '2026-12-15' });
  await assert.rejects(query(), error => {
    assert.equal(error.code, 'upstreamFailed');
    assert.match(error.detail, /code \(number\).*message \(string\).*data \(object\)/);
    assertNoSecrets(error);
    assert.doesNotMatch(error.detail, /secret property|403/);
    return true;
  });
  invalidText = true;
  await assert.rejects(query(), error => {
    assert.equal(error.code, 'upstreamFailed');
    assert.match(error.detail, /content \(array\)/);
    assertNoSecrets(error);
    return true;
  });
});

test('W1c 逐层校验业务状态与覆盖标记', async t => {
  const rows = [];
  let payload;
  const f = fixture(t, { intercept({ method, reply }) {
    if (method === 'tools/call') return reply({ structuredContent: payload });
  } });
  await f.change('check');
  const query = () => f.query('product-inventory', {});
  const failures = [
    { status: 500, data: { rows, total: 0 } },
    { code: 200, rows, total: 0, data: { status: 'bad-value', data: { rows, total: 0 } } },
    { status: 200, data: { success: 'false', rows, total: 0 } },
    { data: { data: { rows, error: 'private-error-value', total: 0 } } },
    { errors: ['private-error-value'], rows, total: 0 },
    { code: null, status: '200', rows, total: 0 },
  ];
  const verdicts = [];
  for (const body of failures) {
    payload = body;
    try { await query(); verdicts.push('accepted'); } catch (error) {
      assert.match(error.detail, /顶层字段/);
      assert.doesNotMatch(error.detail, /bad-value|private-error-value/);
      verdicts.push(error.code);
    }
  }
  const flags = [];
  for (const flag of ['hasMore', 'truncated', 'hasNext', 'hasNextPage']) {
    payload = { code: '0', status: 200, success: 'true', errors: [], [flag]: 'true',
      data: { error: null, rows, total: '0', hasMore: false } };
    const result = await query();
    flags.push([result.state, result.truncated, result.gaps]);
  }
  payload = { error: {}, data: { success: true, rows, total: '0', hasNextPage: 'false' }, hasNext: 7 };
  const uncertain = await query();
  payload = { success: true, data: { rows, total: '0' } };
  const complete = await query();
  assert.deepEqual(verdicts, failures.map(() => 'upstreamFailed'));
  assert.deepEqual(flags, Array.from({ length: 4 }, () => ['incomplete', true, ['结果只覆盖本次返回的部分记录。']]));
  assert.equal(uncertain.truncated, false);
  assert.match(uncertain.gaps.join(' '), /覆盖范围无法确认/);
  assert.equal(complete.state, 'empty');
  assert.deepEqual(complete.gaps, []);
});

test('W1c 人民币币种冲突时隐藏整行金额，缺码时说明口径', async t => {
  const base = { marketId: 'DE', asin: 'fixture-asin', msku: 'fixture-msku', sku: 'fixture-sku',
    orders: 1, unitsOrdered: 1, refunds: 1, returns: 1, orderProductSales: '8.00', returnProductSales: '2.00' };
  const yuan = (currencyAmount, currencyCode) => ({ currencyAmount, currencyCode });
  const rows = [
    { ...base, orderProductSalesAmount: yuan('12.00', ' cNy '), returnProductSalesAmount: yuan('3.00', 'rmb') },
    { ...base, orderProductSalesAmount: yuan('12.00', 'USD'), returnProductSalesAmount: yuan('3.00', 'YUAN') },
    { ...base, returnProductSalesAmount: { currencyCode: 'EUR' } },
    { ...base, orderProductSalesAmount: { currencyAmount: '5.00' } },
  ];
  const f = fixture(t, { intercept({ method, reply }) {
    if (method === 'tools/call') return reply({ structuredContent: { rows, total: rows.length } });
  } });
  await f.change('check');
  const result = await f.query('sales-performance', { beginDate: '2026-12-01', endDate: '2026-12-02' });
  assert.deepEqual(result.rows.map(row => [row.sales, row.refundAmount, row.currency]), [
    ['12.00', '3.00', '人民币（积加折算）'], [null, null, null], [null, null, null], ['5.00', '2.00', '人民币（积加折算）'],
  ]);
  assert.ok(result.gaps.includes('积加返回的币种与人民币不符，相关金额未显示'));
  assert.ok(result.gaps.includes('积加未返回币种，金额按请求的人民币口径标注'));
});

test('W1c 设置限流返回最新视图并保留同账号已开通工具', async t => {
  let time = Date.UTC(2026, 11, 29);
  let throttle = false;
  const f = fixture(t, { now: () => time, intercept({ method }) {
    if (throttle && method === 'initialize') return new Response(null, { status: 429, headers: { 'Retry-After': '8' } });
  } });
  const discover = () => f.settings.snapshot().client.discover('order', { ...f.context, secrets: [] });
  for (let count = 0; count < 20; count++) await discover();
  const saved = await f.change('save', page);
  assert.equal(saved.source, 'page');
  assert.equal(saved.revision, 2);
  assert.equal(saved.lastCheck.code, 'rateLimited');
  assert.equal(f.calls.length, 60);
  time += 60_000;
  assert.equal((await f.change('check')).state, 'ready');
  throttle = true;
  await assert.rejects(discover(), { code: 'rateLimited', retryAfter: 8 });
  const checked = await f.change('check');
  assert.equal(checked.lastCheck.code, 'rateLimited');
  assert.equal(checked.state, 'ready');
  assert.deepEqual(checked.tools.map(tool => tool.status), ['enabled', 'enabled']);
  await f.change('clear');
  const calls = f.calls.length;
  await assert.rejects(discover(), { code: 'rateLimited', retryAfter: 8 });
  assert.equal(f.calls.length, calls);
  throttle = false;
  time += 8_000;
  await discover();
  assert.equal(f.calls.at(-1).options.headers['X-App-Id'], server.appId);
});
