import test from 'node:test';
import assert from 'node:assert/strict';
import { combine, listDatasets, readDataset } from './catalog.mjs';
import { callTool, tools } from './queries.mjs';

const auth = { cookie: 'yfn_admin_session=' + 'a'.repeat(64), localKey: 'synthetic-transport-key' };
const dates = { startDate: '2024-01-01', endDate: '2024-01-31' };
const shop = { sourceAccount: 'sample', marketId: 'UK' };
const inventory = { sourceAccount: 'sample', warehouseId: '21', sku: 'A/B' };
const page = { page: 1, pageSize: 25, count: 1, total: 1 };
const amounts = names => Object.fromEntries(names.split(' ').map(key => [key, '1.25']));
const counts = names => Object.fromEntries(names.split(' ').map(key => [key, 1]));
const metrics = names => Object.fromEntries(names.split(' ').map(key => [key, { value: '1.25', state: 'present' }]));
const coverage = counts('coveredDays presentDays expectedDays');
const domestic = 'availableQuantity inventoryQuantity reservedQuantity reservedFCTransfer erpInboundWorking erpInboundWaitShipped inboundQuantity defectiveQuantity plQuantity poQuantity purchaseQuantity';
const fba = 'available inbound reserved fcTransfer erpAwaitingOut erpAwaitingShipment onHand unsellable erpInboundShipped erpInboundReceiving fcProcessing customerOrders goodAvailable';
const reconciliation = 'erpQuantity observedQuantity difference positiveGap excess orderedQuantity deliveredQuantity receivedQuantity undeliveredQuantity deliveredNotReceivedQuantity pendingShipment shippedNotArrived arrivedNotReceived unknownStage overReceived closedShortage closedOverReceived';
const evidence = 'evidenceRows missingHeaderRows incompleteRows cancelledRows unknownStatusRows';
const salesMetrics = metrics('units orders sales actualSales netProfit netMargin organicOrders adOrders impressions clicks ctr cvr adSpend cpc acos acoas refunds refundRate refundAmount returns returnRate');

function stockBlock(names) {
  const totals = metrics(names);
  return { rows: 1, unitVariants: 1, unitState: 'single', state: 'available',
    totals, byUnit: [{ rows: 1, unit: 'pcs', totals }] };
}

const window = { days: 7 };
const performance = {
  window,
  metrics: {
    ...amounts('units orders sales actualSales netProfit adSpend adSales clicks impressions adOrders refunds refundAmount returns'),
    ratios: amounts('netMargin acos adCostOfSales ctr cvr cpc cpa realizedSalesPerUnit netProfitPerUnit adSpendPerUnit refundRate returnRate'),
    coverage: { state: 'complete', ...coverage },
  },
};
const profitDiagnosis = {
  ...amounts('netProfit adSpend profitBeforeAds adSpendShare netProfitPerUnit profitBeforeAdsPerUnit'),
  window, baselineWindow: window,
  changes: Object.fromEntries('netProfit profitBeforeAds adSpend realizedSalesPerUnit refundAmount'.split(' ')
    .map(name => [name, amounts('current previous delta relativeChange')])),
};

const cases = {
  shops: [{}, { shopCount: 1, shops: [shop] }],
  overview: [dates, { coverage, item: { sales: { totals: [{ currency: 'GBP', metrics: metrics('units sales actualSales netProfit netMargin orders') }] },
    inventory: { domestic: stockBlock(domestic), fba: stockBlock(fba) } } }],
  sales: [dates, { ...page, pageSize: 10, coverage, totals: [{ currency: 'GBP', metrics: salesMetrics }],
    rows: [{ identity: { ...shop, currency: 'GBP' }, metrics: salesMetrics }] }],
  diagnostics: [shop, { summary: { ...counts('assessedAsins unassessableAsins'), issueGroups: [{ asinCount: 1 }] },
    risks: { top: [{ asin: 'X', ...amounts('score netProfit7 netMargin7 units7 sales7 available sellableDays clicks7 adSpend7') }] } }],
  asin_diagnostics: [{ ...shop, asin: 'X' }, {
    identity: { ...shop, asin: 'X' }, performance: { d7: performance, d14: performance, d30: performance }, profitDiagnosis,
    stock: { ...amounts('available inbound reserved dailyUnits3 dailyUnits7 dailyUnits14 weightedDailyUnits sellableDays units7 units14 units30'),
      aging: { ...amounts('denominator bucketTotal balanceDifference'), buckets: [amounts('minDays maxDays quantity ratio')] } },
    findings: [{ window, operands: [{ value: '1.25', unit: 'count' }] }],
  }],
  ads: [dates, { item: { coverage, totals: [{ currency: 'GBP', campaignCount: 1,
    metrics: metrics('dailyBudget cost impressions clicks adOrders adSales ctr cvr acos cpc cpa roiOrRoas') }] } }],
  domestic_inventory: [{}, { ...page, rows: [{ identity: { unit: 'pcs' }, quantities: amounts(domestic) }] }],
  fba_current: [{}, { ...page, rows: [{ identity: { unit: 'pcs' }, quantities: amounts(fba) }] }],
  inventory_evidence: [{ ...inventory, kind: 'shipment' }, { ...page, total: 2, unmappedRows: 1, coverage: 'observedOnly',
    summary: { ...counts('active pending closed unknown missingActiveQuantities'), ...amounts('inTransit overReceived') },
    rows: [{ kind: 'shipment', detail: amounts('quantityShipped quantityReceived inTransit overReceived closedShortage closedOverReceived') },
      { kind: 'order', detail: amounts('planQuantity orderedQuantity deliveredQuantity receivedQuantity unInboundQuantity balanceQuantity convertedQuantity unconvertedQuantity undeliveredQuantity deliveredNotReceivedQuantity') }] }],
  inventory_reconciliation: [{ kind: 'fba' }, { ...page, coverage: 'observedOnly',
    summary: { ...amounts(reconciliation), ...counts(evidence + ' stockKeys unmatchedKeys unmappedRows documentOnlyKeys documentOnlyRows'),
      byUnit: [{ ...amounts(reconciliation), ...counts('stockKeys evidenceRows unmatchedKeys incompleteRows'), unit: 'pcs' }] },
    rows: [{ ...amounts(reconciliation), ...counts(evidence), unit: 'pcs' }] }],
  fba_transit: [{}, { ...page, queryEcho: counts('page pageSize windowDays'),
    quality: counts('receivedCount validCount excludedCount missingReceivedCount'),
    summary: [{ days30: counts('count averageDays'), days60: counts('count averageDays') }],
    rows: [{ transitDays: 1 }] }],
};

function numericPaths(value, path = '') {
  if (Array.isArray(value)) return value.flatMap(row => numericPaths(row, path + '[]'));
  if (value != null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) => numericPaths(child, path ? `${path}.${key}` : key));
  }
  return typeof value === 'number' || /^-?\d+(?:\.\d+)?$/.test(value) ? [path] : [];
}

test('all eleven versioned entries describe the projection and preserve query data and requests', async () => {
  const catalog = listDatasets();
  assert.deepEqual(catalog.map(entry => entry.id), Object.keys(cases));
  assert.deepEqual(catalog.map(entry => entry.id), tools.map(tool => tool.name));
  assert.deepEqual(catalog, JSON.parse(JSON.stringify(catalog)));
  const signal = new AbortController().signal;
  for (const [index, entry] of catalog.entries()) {
    assert.deepEqual(Object.keys(entry).sort(),
      'description fields freshness gaps grain id inputSchema notAdditive paging time title version'.split(' '));
    assert.equal(entry.version, 1);
    assert.deepEqual(entry.inputSchema, tools[index].inputSchema);
    for (const prop of ['title', 'description', 'grain', 'notAdditive']) assert.ok(entry[prop], `${entry.id}.${prop}`);
    assert.ok(entry.time.basis && Object.hasOwn(entry.time, 'maxSpanDays'), entry.id);
    assert.ok(Object.hasOwn(entry.paging, 'rowsPerPage'), entry.id);
    assert.ok(entry.freshness.source && entry.gaps.length, entry.id);
    assert.ok(entry.fields.length);
    const knownFields = new Set(entry.fields.map(field => field.id));
    assert.equal(knownFields.size, entry.fields.length);
    for (const field of entry.fields) {
      assert.ok(field.id && field.meaning, entry.id);
      assert.ok(['count', 'money', 'ratio', 'days', 'by-row unit'].includes(field.unit), field.id);
      assert.equal(typeof field.summable, 'boolean', field.id);
    }

    const [params, fixture] = cases[entry.id];
    const requests = [];
    const credentials = { ...auth, signal, fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return Response.json({ ...fixture, raw: auth.localKey });
    } };
    const result = await readDataset({ id: entry.id, version: 1, params }, credentials);
    const direct = await callTool(entry.id, params, credentials);
    assert.deepEqual(result.dataset, { id: entry.id, version: 1 });
    assert.deepEqual(result.params, params);
    assert.equal(new Date(result.fetchedAt).toISOString(), result.fetchedAt);
    assert.deepEqual(result.data, direct);
    assert.deepEqual(requests[0], requests[1]);
    for (const path of numericPaths(result.data)) assert.ok(knownFields.has(path), `${entry.id}: ${path}`);
  }
});

test('reject invalid dataset requests before transport', async () => {
  const credentials = { ...auth, fetchImpl: async () => assert.fail('Unexpected transport request') };
  const invalid = [
    ['UNKNOWN_DATASET', 'unknown', 1, {}],
    ['UNKNOWN_VERSION', 'shops', 2, {}],
    ['INVALID_PARAMS', 'sales', 1, { ...dates, endDate: '2024-02-01' }],
    ['INVALID_PARAMS', 'sales', 1, { ...dates, endDate: '2024-02-30' }],
    ['INVALID_PARAMS', 'sales', 1, { ...dates, page: 101 }],
    ['INVALID_PARAMS', 'shops', 1, { extra: 'param' }],
    ['INVALID_PARAMS', 'inventory_evidence', 1, { ...inventory, kind: 'order', groupBy: 'sku' }],
  ];
  for (const [code, id, version, params] of invalid) {
    await assert.rejects(readDataset({ id, version, params }, credentials), { code });
  }
});

const salesRow = (value, currency = 'GBP', sourceAccount = 'sample') => ({
  identity: { currency, sourceAccount },
  metrics: value === undefined ? {} : { sales: { value, state: value == null ? 'missing' : 'present' } },
});
const readFixture = (id, params, fixture) => readDataset({ id, version: 1, params },
  { ...auth, fetchImpl: async () => Response.json(fixture) });
const readSales = (rows, total = rows.length) => readFixture('sales', dates, { rows, total });
const request = result => ({ result, field: 'rows[].metrics.sales.value', operation: 'sum' });

test('sum exact decimal strings with an exact currency or unit filter', async () => {
  const result = await readSales([
    salesRow('9007199254740993.125'), salesRow('0.075'), salesRow('-0.20'), salesRow('200', 'USD'),
  ]);
  assert.deepEqual(combine({ ...request(result), where: { currency: 'GBP', unit: 'money' } }),
    { value: '9007199254740993', unit: 'money', currency: 'GBP', missing: 0 });
  assert.deepEqual(combine({ ...request(result), where: { currency: 'USD' } }),
    { value: '200', unit: 'money', currency: 'USD', missing: 0 });
  const fractions = await readSales([salesRow('-0.1'), salesRow('0.006')]);
  assert.equal(combine(request(fractions)).value, '-0.094');
  const zero = await readSales([salesRow('-0.1'), salesRow('0.1000')]);
  assert.equal(combine(request(zero)).value, '0');
  const overview = await readFixture('overview', ...cases.overview);
  assert.deepEqual(combine({ ...request(overview), field: 'totals[].metrics.sales.value' }),
    { value: '1.25', unit: 'money', currency: 'GBP', missing: 0 });
});

test('count missing values without treating them as zero', async () => {
  const result = await readSales([salesRow('0'), salesRow(null), salesRow(undefined)]);
  assert.deepEqual(combine(request(result)), { value: null, unit: 'money', currency: 'GBP', missing: 2 });
  const zero = await readSales([salesRow('0')]);
  assert.deepEqual(combine(request(zero)), { value: '0', unit: 'money', currency: 'GBP', missing: 0 });
});

test('reject unsupported fields, filters, provenance and incomplete pages', async () => {
  const result = await readSales([salesRow('2')]);
  const fields = listDatasets().find(entry => entry.id === 'sales').fields;
  assert.equal(fields.find(field => field.id === request(result).field).summable, true);
  const unsupported = [
    ['INVALID_RESULT', { result: [result] }],
    ['INVALID_RESULT', { result: result.data.rows }],
    ['UNKNOWN_DATASET', { result: { ...result, dataset: { id: 'unknown', version: 1 } } }],
    ['UNKNOWN_VERSION', { result: { ...result, dataset: { id: 'sales', version: 2 } } }],
    ['UNKNOWN_OPERATION', { operation: 'average' }],
    ['UNKNOWN_FIELD', { field: 'rows[].sales' }],
    ['NON_SUMMABLE_FIELD', { field: 'rows[].metrics.netMargin.value' }],
    ['NON_SUMMABLE_FIELD', { field: 'rows[].metrics.cpc.value' }],
    ['INVALID_WHERE', { where: { source: 'sample' } }],
    ['INVALID_WHERE', { where: { [Symbol('source')]: 'sample' } }],
    ['NO_SELECTED_ROWS', { where: { currency: 'USD' } }],
    ['NO_SELECTED_ROWS', { where: { unit: 'count' } }],
    ['NO_SELECTED_ROWS', { result: await readSales([]) }],
    ['MIXED_CURRENCIES', { result: await readSales([salesRow('1'), salesRow('2', 'USD')]) }],
    ['MISSING_CURRENCY', { result: await readSales([salesRow('1', null)]) }],
    ['MISSING_CURRENCY', { result: await readSales([salesRow('1', 'unknown')]) }],
    ['MIXED_SOURCES', { result: await readSales([salesRow('1'), salesRow('1', 'GBP', 'other')]) }],
    ['TRUNCATED_RESULT', { result: await readSales([salesRow('1')], 2) }],
  ];
  for (const [code, overrides] of unsupported) {
    assert.throws(() => combine({ ...request(result), ...overrides }), { code });
  }

  for (const [id, field] of [
    ['overview', 'inventory.domestic.totals.availableQuantity.value'],
    ['domestic_inventory', 'rows[].quantities.reservedQuantity'],
    ['domestic_inventory', 'rows[].quantities.plQuantity'],
    ['domestic_inventory', 'rows[].quantities.poQuantity'],
    ['domestic_inventory', 'rows[].quantities.purchaseQuantity'],
    ['fba_current', 'rows[].quantities.reserved'],
    ['inventory_evidence', 'rows[].detail.orderedQuantity'],
    ['inventory_reconciliation', 'rows[].erpQuantity'],
    ['asin_diagnostics', 'performance.d7.metrics.sales'],
    ['fba_transit', 'summary[].days60.averageDays'],
  ]) {
    const snapshot = await readFixture(id, ...cases[id]);
    assert.throws(() => combine({ ...request(snapshot), field }), { code: 'NON_SUMMABLE_FIELD' });
  }
});
