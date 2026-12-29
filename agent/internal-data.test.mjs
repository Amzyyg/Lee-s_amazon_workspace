import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPreviewAgent, invokeAgent } from '../tools/agent/preview-packages.mjs';
import { createAgentHandler } from './server.mjs';

function requester(handler) {
  const headers = { origin: 'http://127.0.0.1:5187', 'sec-fetch-site': 'same-origin',
    'content-type': 'application/json', cookie: 'yfn_admin_session=' + 'c0'.repeat(32) };
  return async (path, body) => {
    const root = path === '/jijia/settings' ? '/api/agent/v2' : '/api/agent/v2/internal-data';
    const result = await invokeAgent(handler, body ? 'POST' : 'GET', root + path,
      { headers, body: body && JSON.stringify(body) });
    assert.equal(result.status, 200, result.body);
    assert.equal(result.headers['cache-control'], 'no-store');
    assert.doesNotMatch(result.body, /preview-jijia-test-(?:id|key)|yfn_admin_session|x-yfn-local-key/i);
    return JSON.parse(result.body);
  };
}

function businessFixture(path, data, jijia) {
  return requester(createAgentHandler({
    localKey: 'fixture-local-key', origin: 'http://127.0.0.1:5187', port: 5092, channels: [{
      id: 'fixture', api: 'openai-completions', baseUrl: 'http://127.0.0.1:9', apiKey: 'fixture-model-key',
      models: [{ id: 'fixture-model' }],
    }], jijia,
  }, {
    listModels: () => [],
    async fetchImpl(url, options) {
      if (url === 'http://127.0.0.1:5080/api/auth/verify') return new Response(null, { status: 204 });
      assert.equal(new URL(url).origin, 'http://127.0.0.1:5080');
      assert.equal(new URL(url).pathname, path);
      return Response.json(data(options.body && JSON.parse(options.body)));
    },
  }));
}

test('隔离夹具通过实际 Agent 路由支持目录、发现、独立查询和并排请求', async () => {
  const request = requester(createPreviewAgent());
  const options = await request('/options');
  assert.equal(options.jijia.preview, true);
  assert.equal(options.jijia.state, 'ready');
  const [discovery, emptyDiscovery] = await Promise.all([request('/discover', { module: 'store' }), request('/discover', { module: 'ads' })]);
  assert.equal(discovery.tools[0].approved, true);
  assert.deepEqual(emptyDiscovery.tools, []);
  const query = (source, capabilityId, params = {}) => {
    const entries = source === 'jijia' ? options.jijia.capabilities : options.internal;
    return request('/query', { source, capabilityId, revision: entries.find(entry => entry.id === capabilityId).revision, params });
  };
  const aging = await query('internal', 'inventory_aging@1');
  const jijia = await query('jijia', 'preview-aging');
  assert.deepEqual([aging.source, jijia.source], ['internal', 'jijia']);
  assert.equal(aging.rows.length, 5);
  assert.equal(aging.rows[0].currency, 'CNY');
  assert.equal(jijia.rows[0].quantity, '5240');
  assert.deepEqual(aging.columns, jijia.columns);
  const [scopedAging, scopedJijia] = await Promise.all([
    query('internal', 'inventory_aging@1', { shop: 'AZ01', region: 'UK' }), query('jijia', 'preview-aging', { region: 'UK' }),
  ]);
  assert.match(scopedAging.scope, /AZ01.*UK/);
  assert.match(scopedJijia.scope, /AZ01.*UK/);
  assert.deepEqual(scopedAging.rows, scopedJijia.rows);
  const order = await query('internal', 'order_time@1');
  assert.equal(order.rows[24].hour, '小时未知');
  assert.equal(order.rows[24].orders, 0);
  assert.deepEqual(options.internal.find(item => item.id === 'order_time@1').inputs[0].options, [4, 8, 12]);
  const sales = await query('internal', 'sales@2', { startDate: '2026-01-01', endDate: '2026-01-02' });
  assert.deepEqual(sales.rows.map(row => row.currency), ['GBP', 'EUR']);
  const empty = await query('internal', 'sales@2', { startDate: '2026-01-01', endDate: '2026-01-02', marketId: 'NONE' });
  assert.equal(empty.state, 'incomplete');
  assert.deepEqual(empty.rows, []);
});

test('离线预览配置后即时查询销售和产品库存库龄，清除后恢复原固定范围能力', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'jijia-preview-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const request = requester(createPreviewAgent(directory));
  const settings = '/jijia/settings';
  const before = await request(settings);
  assert.equal(before.source, 'server');
  const saved = await request(settings, { op: 'save', revision: before.revision,
    appId: 'preview-jijia-test-id', appKey: 'preview-jijia-test-key' });
  assert.equal(saved.source, 'page');
  assert.deepEqual(saved.tools.map(tool => tool.status), ['enabled', 'enabled']);
  const { jijia } = await request('/options');
  assert.equal(jijia.state, 'ready');
  const query = (capabilityId, params) => request('/query', { source: 'jijia', capabilityId, params,
    revision: jijia.capabilities.find(item => item.id === capabilityId).revision });
  const sales = await query('sales-performance', { beginDate: '2026-12-01', endDate: '2026-12-15' });
  assert.deepEqual(sales.rows.map(row => row.marketId), ['UK', 'DE']);
  const inventory = await query('product-inventory', {});
  assert.deepEqual(inventory.rows.map(({ warehouseType, availableQuantity, ageOver180 }) =>
    [warehouseType, availableQuantity, ageOver180]), [['FBA', 32, 6], ['DOMESTIC', 12, null]]);
  assert.equal(inventory.asOf, null);
  const filtered = await query('product-inventory', { sku: 'PREVIEW-002' });
  assert.deepEqual(filtered.rows.map(row => row.warehouseId), ['W-DOM']);
  const cleared = await request(settings, { op: 'clear', revision: saved.revision });
  assert.equal(cleared.source, 'server');
  assert.deepEqual((await request('/options')).jijia.capabilities.map(item => item.id), ['preview-aging']);
});

test('站点 A 发布时，站点 B 的空销售结果仍显示覆盖未确认', async () => {
  const date = '2026-01-02';
  const request = businessFixture('/api/sales/salesAnalysis/query', body => {
    assert.deepEqual([body.startDate, body.endDate], [date, date]);
    const coverage = { expected: { start: date, end: date }, coveredDays: 1, expectedDays: 1, missingDates: [], sources: [] };
    const published = { identity: { sourceAccount: 'ACCOUNT-A', marketId: 'A', asin: 'FIXTURE', sku: 'FIXTURE', currency: 'GBP' },
      metrics: { sales: { value: '10' }, orders: { value: '1' }, units: { value: '1' } } };
    const rows = body.siteIds?.includes('B') ? [] : [published];
    return { rows, total: rows.length, completeness: 'complete', coverage, sourceCoverage: { datesCovered: coverage }, asOf: date };
  });
  const query = marketId => request('/query', {
    source: 'internal', capabilityId: 'sales@2', revision: '1', params: { startDate: date, endDate: date, marketId },
  });
  const a = await query('A');
  assert.equal(a.rows[0].marketId, 'A');
  assert.equal(a.state, 'incomplete');
  assert.match(a.gaps.join(' '), /各来源账号的覆盖尚未确认/);
  const b = await query('B');
  assert.match(b.scope, /站点 B/);
  assert.equal(b.state, 'incomplete');
  assert.deepEqual(b.rows, []);
  assert.match(b.gaps.join(' '), /按报表来源整体统计.*所选站点.*覆盖尚未确认.*未返回销售记录.*是否缺报/);
});

test('积加短数字 ID 保留内部库金额和数量，只遮蔽完全相等的字符串', async () => {
  const request = businessFixture('/api/sales/salesAnalysis/query', () => ({
    rows: [
      { identity: { marketId: '12', asin: 'B000000012', sku: 'sku-fixture-secret-key', currency: 'CNY' },
        metrics: { sales: { value: '124.50' }, orders: { value: 12 }, units: { value: 120 } } },
    ], total: 1, completeness: 'complete',
  }), { appId: '12', appKey: 'fixture-secret-key' });
  const { rows } = await request('/query', { source: 'internal', capabilityId: 'sales@2', revision: '1',
    params: { startDate: '2026-01-02', endDate: '2026-01-02' } });
  assert.deepEqual(rows[0], { sourceAccount: null, marketId: null, asin: 'B000000012', sku: null,
    currency: 'CNY', sales: '124.50', orders: 12, units: 120 });
});

test('库龄分桶合计 90 与在售量 100 分列口径，并显示不平衡记录数', async () => {
  const quantities = ['40', '20', '15', '10', '5'];
  const keys = ['age0To30', 'age31To60', 'age61To90', 'age91To180', 'ageOver180'];
  const request = businessFixture('/api/inventory/aging', () => ({
    rowCount: 1, currency: 'CNY', completeness: 'partial', warnings: ['ageBalanceMismatch'],
    quality: { ageBalanceMismatchRows: 1 }, summary: { sellingQuantity: { value: '100' } },
    buckets: keys.map((key, index) => ({ key, quantity: { value: quantities[index] }, value: { value: '10.00' } })),
  }));
  const result = await request('/query', { source: 'internal', capabilityId: 'inventory_aging@1', revision: '1', params: {} });
  assert.equal(result.state, 'incomplete');
  assert.deepEqual(result.columns.map(column => column.label), ['库龄', '库龄数量', '库龄货值', '币种']);
  assert.equal(result.rows.reduce((total, row) => total + Number(row.quantity), 0), 90);
  assert.match(result.gaps.join(' '), /1 条库存记录.*分桶数量合计.*在售量（可用加预留）不一致.*在售量为 100/);
});

test('未发布、证据缺失和不完整的空库存快照均为 incomplete', async () => {
  for (const [fixture, state] of [
    [{ completeness: 'unavailable', warnings: ['noPublishedSnapshot'] }, 'incomplete'],
    [{}, 'incomplete'],
    [{ completeness: 'partial', warnings: ['missingValues'] }, 'incomplete'],
    [{ completeness: 'empty' }, 'empty'],
  ]) {
    const request = businessFixture('/api/inventory/aging', () => ({ ...fixture, rowCount: 0, buckets: [] }));
    const result = await request('/query', { source: 'internal', capabilityId: 'inventory_aging@1', revision: '1', params: {} });
    assert.equal(result.state, state);
    assert.deepEqual(result.rows, []);
    assert.equal(result.gaps.length > 0, state === 'incomplete');
  }
});
