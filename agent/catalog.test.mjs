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
const reportCoverage = counts('coveredDays expectedDays');
const campaignMetrics = metrics('dailyBudget cost impressions clicks adOrders adSales ctr cvr acos cpc cpa roiOrRoas');
const domestic = 'availableQuantity inventoryQuantity reservedQuantity reservedFCTransfer erpInboundWorking erpInboundWaitShipped inboundQuantity defectiveQuantity plQuantity poQuantity purchaseQuantity';
const fba = 'available inbound reserved fcTransfer erpAwaitingOut erpAwaitingShipment onHand unsellable erpInboundShipped erpInboundReceiving fcProcessing customerOrders goodAvailable';
const reconciliation = 'erpQuantity observedQuantity difference positiveGap excess orderedQuantity deliveredQuantity receivedQuantity undeliveredQuantity deliveredNotReceivedQuantity pendingShipment shippedNotArrived arrivedNotReceived unknownStage overReceived closedShortage closedOverReceived';
const evidence = 'evidenceRows missingHeaderRows incompleteRows cancelledRows unknownStatusRows';
const salesMetrics = metrics('units orders sales actualSales netProfit netMargin organicOrders adOrders impressions clicks ctr cvr adSpend cpc acos acoas refunds refundRate refundAmount returns returnRate');

const source = 'productAnalyzeMultiIndex';
const salesV2 = { ...dates, source };
const detail = { ...dates, marketId: 'UK', campaignId: 'sample-campaign' };
const orderCount = { orders: 2, units: 3 };
const orderBlock = { total: orderCount, missingHour: { orders: 0, units: 0 }, cells: [[orderCount]] };
const distribution = { ...orderBlock, byHour: [orderCount], byWeekday: [orderCount],
  period: { mode: 'week', weeks: 4, calendarDays: 28, weekdayCounts: [4, 4, 4, 4, 4, 4, 4] } };
const adsTotals = [{ currency: 'GBP', campaignCount: 1, metrics: campaignMetrics }];
const adUsage = { pairedDays: 1, expectedDays: 31, ratio: '0.5',
  ...metrics('sumCost sumBudget'), state: 'partial' };
const v2Cases = [
  ['sales', 2, { ...salesV2, marketId: 'UK', term: 'sample' }, '/api/sales/' + source + '/query', {
    ...page, coverage: reportCoverage, rows: [{ identity: { sourceId: source + '/page', sourceAccount: 'sample', currency: 'GBP' },
      metrics: salesMetrics, comparison: { units: { current: '2', previous: '1', absoluteChange: '1', relativeChange: '1' } } }],
    totals: [{ currency: 'GBP', metrics: salesMetrics }],
  }],
  ['order_time', 1, { weeks: 4, countryCodes: ['GB'], excludePromotions: true }, '/api/sales/order-time/query', {
    current: distribution, comparison: distribution, sites: [{ code: 'GB', current: orderBlock, comparison: orderBlock }],
  }],
  ['ads_campaigns', 1, { ...dates, marketId: 'UK', campaignText: 'sample', asinText: 'B012345678' }, '/api/ads/campaigns/query', {
    ...page, coverage: reportCoverage, totals: adsTotals, comparisonCohort: { campaignsWithPreviousData: 1 },
    conversion: { requested: 'GBP', applied: 'GBP', rates: [{ currency: 'EUR', month: '2024-01', rate: '0.85' }] },
    rows: [{ identity: { marketId: 'UK', currency: 'GBP', categoryEvidence: counts('exact phrase broad unknown target') },
      metrics: { ...campaignMetrics, ...metrics('costShare clicksShare ordersShare') }, usage: { current: adUsage, previous: null } }],
  }],
  ['ads_campaign_detail', 1, { ...detail, subset: 'searchTerms', pageSize: 100 }, '/api/ads/campaigns/UK/sample-campaign/searchTerms', {
    ...page, pageSize: 100, totals: adsTotals, coverage: reportCoverage,
    rows: [{ rowKind: 'aggregate', rowId: 'agg:sample', recordCount: 2, metrics: campaignMetrics,
      spellings: [{ query: 'example', additive: metrics('impressions clicks cost adSales adOrders') }] }],
    periodComparison: { populationCount: 1, withRecordCount: { selected: 1 },
      rows: { 'agg:sample': { selected: { metrics: metrics('clicks cost adSales adOrders cvr') } } } },
  }],
  ['fba_transit', 2, { pageSize: 100 }, '/api/fba-transit', {
    total: 1, queryEcho: { page: 1, pageSize: 100, windowDays: 30 }, rows: [{ transitDays: null }],
    quality: counts('receivedCount validCount excludedCount missingReceivedCount'),
    summary: [{ days30: { count: 1, averageDays: 3.5 }, days60: { count: 2, averageDays: 4.5 } }],
  }],
];

function readBatch(id, version, params, fixture, fetchImpl = async () => Response.json(fixture)) {
  return readDataset({ id, version, params }, { ...auth, fetchImpl });
}

test('Batch 2A projects backend-shaped fixtures and registers all projected numeric fields', async () => {
  const catalog = listDatasets();
  assert.equal(catalog.length, 27);
  for (const [id, version, params, route, fixture] of v2Cases) {
    const dataset = catalog.find(entry => entry.id === id && entry.version === version);
    const result = await readBatch(id, version, params, fixture, async (href, request) => {
      const url = new URL(href);
      assert.equal(url.origin, 'http://127.0.0.1:5080');
      assert.equal(url.pathname, route);
      assert.equal(request.redirect, 'error');
      assert.equal(request.headers.Cookie, auth.cookie);
      if (request.method === 'POST' && id !== 'order_time') {
        const body = JSON.parse(request.body);
        assert.deepEqual(body.siteIds, ['UK']);
        assert.equal(body.pageSize, 25);
        if (id === 'sales') assert.deepEqual(body.asinSkuTerms, ['sample']);
      }
      if (request.method === 'GET') assert.equal(url.searchParams.get('pageSize'), '100');
      return Response.json({ ...fixture, raw: auth.localKey });
    });
    assert.deepEqual(result.dataset, { id, version });
    assert.equal(result.data.truncated, false);
    assert.equal(Object.hasOwn(result.data, 'raw'), false);
    const registered = new Set(dataset.fields.map(field => field.id));
    assert.equal(registered.size, dataset.fields.length);
    for (const raw of numericPaths(fixture)) {
      const path = raw.replace('periodComparison.rows.agg:sample.', 'periodComparison.rows.*.');
      assert.ok(registered.has(path), `${id}: ${path}`);
      assert.ok(numericPaths(result.data).includes(raw), `${id} dropped ${raw}`);
    }
  }
});

test('Batch 2A rejects invalid schemas, dates and detail route scope before transport', async () => {
  const invalid = [
    ['sales', 2, { ...salesV2, endDate: '2025-01-02' }],
    ['sales', 2, { ...salesV2, source: '../sales', pageSize: 201 }],
    ['order_time', 1, { weeks: 6 }],
    ['order_time', 1, { periodMode: 'month', from: '2024-13', to: '2025-02' }],
    ['order_time', 1, { weeks: 4, target: 'asin', value: 'bad' }],
    ['ads_campaigns', 1, { ...dates, endDate: '2024-02-31' }],
    ['ads_campaigns', 1, { ...dates, adType: 'invalid' }],
    ['ads_campaign_detail', 1, { ...detail, marketId: '..' }],
    ['ads_campaign_detail', 1, { ...detail, campaignId: '%2f' }],
    ['ads_campaign_detail', 1, { ...detail, page: 1 }],
    ['ads_campaign_detail', 1, { ...detail, pageSize: 25 }],
    ['ads_campaign_detail', 1, { ...detail, subset: 'searchTerms', pageSize: 200 }],
    ['ads_campaign_detail', 1, { ...detail, subset: 'products', includeTrend: false }],
    ['fba_transit', 2, { pageSize: 200 }],
    ['fba_transit', 2, { endDate: '2024-04-31' }],
  ];
  for (const [id, version, params] of invalid) {
    await assert.rejects(readBatch(id, version, params, {}, async () => assert.fail('Unexpected transport')), { code: 'INVALID_PARAMS' });
  }
});

const ledgerAmounts = 'startingBalance endingBalance receipts customerShipments customerReturns vendorReturns warehouseTransfers found lost damaged disposed otherEvents unknownEvents inTransitBetweenWarehouses';
const ledgerEvidence = { ...reportCoverage, sources: [{ source: 'published ledger', ...reportCoverage, missingDates: [] }] };
const agingMetric = { value: null, knownValue: '1.25', missingRows: 1 };
const skuQuantities = 'availableQuantity inventoryQuantity reservedQuantity reservedFCTransfer erpInboundWorking erpInboundWaitShipped inboundQuantity defectiveQuantity poQuantity purchaseQuantity plQuantity';
const b2Cases = [
  ['domestic_inventory_skus', { sourceAccount: 'sample', warehouseIds: ['warehouse-A'], pageSize: 200,
    exactIdentity: { sourceAccount: 'sample', sku: 'sku-A', warehouseId: null }, sort: { field: 'warehouseCount', direction: 'desc' } },
  '/api/inventory/domestic/skus', {
    ...page, pageSize: 200, rows: [{ sourceAccount: 'sample', sku: 'sku-A', unit: 'pcs', unitConflict: false,
      warehouseCount: 1, totals: Object.fromEntries(skuQuantities.split(' ').map(key => [key, { sum: '1.25', reported: 1, missing: 0 }])),
      warehouses: [{ identity: { warehouseId: 'warehouse-A', unit: 'pcs' }, quantities: amounts(skuQuantities) }] }],
  }, 'rows[].totals.availableQuantity.sum'],
  ['fba_daily_ledger', { ...dates, countryIds: ['GB'], dispositionIds: ['SELLABLE'], pageSize: 100 },
    '/api/inventory/fba/daily/query', { ...page, pageSize: 100, coverage: ledgerEvidence,
      rows: [{ identity: { sourceAccount: 'sample', country: 'GB' }, reportDate: dates.startDate, quantities: amounts(ledgerAmounts) }] },
    'rows[].quantities.endingBalance'],
  ['fba_movements', { ...dates, eventTypes: ['Receipt'], referenceIds: ['ref-A'], reconciliation: 'unreconciled' },
    '/api/inventory/fba/movements/query', { ...page, pageSize: 50, coverage: ledgerEvidence,
      rows: [{ eventType: 'Receipt', referenceId: 'ref-A', quantities: amounts('quantity reconciledQuantity unreconciledQuantity') }] },
    'rows[].quantities.quantity'],
  ['inventory_aging', { shop: 'AZ01', region: 'EU' }, '/api/inventory/aging', {
    queryEcho: { shop: 'AZ01', region: 'EU' }, currency: 'CNY', unit: 'yuan', rowCount: 2,
    quality: counts('ageBalanceMismatchRows missingSkuRows'),
    summary: { inventoryValue: agingMetric, sellingValue: agingMetric, transitValue: agingMetric, sellingQuantity: agingMetric,
      over90Quantity: agingMetric, over180Quantity: agingMetric, over90Ratio: '0.5', over180Ratio: '0.25',
      over90SkuCount: 2, over180SkuCount: 1 },
    buckets: [{ key: 'age91To180', minDays: 91, maxDays: 180, quantity: agingMetric, value: agingMetric }],
    categories: [{ categoryCode: 'garden', quantity: agingMetric, skuCount: 1 }],
  }, 'buckets[].quantity.value'],
  ['promotion_calendar', { month: '2024-01', kind: 'deal', sourceAccount: 'sample', marketId: 'UK',
    asin: 'B012345678', statuses: 'active,waiting', pageSize: 100 }, '/api/operations/promotion-calendar', {
    queryEcho: { page: 1, pageSize: 100, month: '2024-01', kind: 'deal' },
    startDay: '2024-01-01', endDay: '2024-01-31', dateBasis: 'sourceCalendarDate', completeness: 'observedOnly',
    totalGroups: 1, activityCount: 2, undatedActivityCount: 1,
    sources: [{ kind: 'deal', activityCount: 2, mappingConfirmed: true }],
    rows: [{ asin: 'B012345678', events: [{ kind: 'deal', discount: '15', discountType: 'percent', name: 'Example deal' }] }],
  }, 'rows[].events[].discount'],
  ['after_sales_returns', { ...dates, returnReasons: ['example'], page: 1 }, '/api/product-reviews/returns/query',
    { ...page, pageSize: 50, rows: [{ returnDate: dates.startDate, quantity: '2', customerComments: 'Example return comment' }] },
    'rows[].quantity'],
  ['after_sales_reviews', { startDate: '2024-01-01', endDate: '2024-12-31', stars: ['4'],
    productKeys: [{ sourceAccount: 'sample', marketId: null, asin: 'B012345678' }] }, '/api/product-reviews/reviews/query',
    { ...page, pageSize: 50, rows: [{ reviewDate: dates.startDate, star: '4', starFinal: '4.5', helpfulNum: '2', content: 'Example review' }] },
    'rows[].star'],
  ['after_sales_buyer_voice', { healths: ['poor'], pageSize: 100 }, '/api/product-reviews/voc/query', {
    ...page, pageSize: 100, rows: [{
      ncxRate: '4.10', ncxCount: '2', orderCount: '50', mostCommonReturnReasonBucketCount: '1',
      mostCommonReturnReasonBucketPercent: '50.0', productReviews: [{ title: 'Review', comment: 'Example' }],
      returnComments: [{ memo: 'Example return', orderId: 'order-A' }], returnSummaries: [{ comment: 'Example summary' }],
      returnReasonBuckets: [{ returnReason: 'SIZE', count: '1', percent: '50.0' }],
    }],
  }, 'rows[].ncxRate'],
];

test('B2 routes exact parameters, projects all eight backend shapes and registers numeric fields', async () => {
  const catalog = listDatasets();
  for (const [id, params, endpoint, fixture, field] of b2Cases) {
    const body = fixture.page === undefined ? fixture : { ...fixture,
      queryEcho: { ...params, page: fixture.page, pageSize: fixture.pageSize } };
    const result = await readBatch(id, 1, params, body, async (href, request) => {
      const url = new URL(href);
      assert.equal(url.pathname, endpoint);
      assert.equal(url.origin, 'http://127.0.0.1:5080');
      if (['inventory_aging', 'promotion_calendar'].includes(id)) {
        assert.equal(request.method, 'GET');
        assert.deepEqual(Object.fromEntries(url.searchParams), Object.fromEntries(
          Object.entries(params).map(([key, value]) => [key, String(value)])));
      } else {
        assert.equal(request.method, 'POST');
        assert.deepEqual(JSON.parse(request.body), params);
      }
      return Response.json(body);
    });
    const entry = catalog.find(dataset => dataset.id === id && dataset.version === 1);
    assert.equal(result.data.truncated, false, id);
    const registered = new Set(entry.fields.map(definition => definition.id));
    assert.equal(registered.size, entry.fields.length, id);
    for (const path of numericPaths(body).filter(path => path !== 'queryEcho.stars[]')) {
      assert.ok(registered.has(path), `${id} lacks numeric metadata for ${path}`);
      assert.ok(numericPaths(result.data).includes(path), `${id} dropped ${path}`);
    }
    assert.throws(() => combine({ result, field, operation: 'sum' }), { code: 'NON_SUMMABLE_FIELD' });
  }
});

test('B2 rejects backend-incompatible filters and invalid event dates before fetch', async () => {
  for (const [id, params] of [
    ['domestic_inventory_skus', { pageSize: 75 }],
    ['domestic_inventory_skus', { sourceAccount: 'a', exactIdentity: { sourceAccount: 'b' } }],
    ['fba_daily_ledger', { ...dates, endDate: '2025-01-01' }],
    ['fba_daily_ledger', { ...dates, eventTypes: ['Receipt'] }],
    ['fba_movements', { ...dates, endDate: '9999-12-31' }],
    ['fba_movements', { ...dates, sort: { field: 'endingBalance' } }],
    ['inventory_aging', { shop: 'AZ02' }],
    ['inventory_aging', { page: 1 }],
    ['promotion_calendar', { month: '2024-13' }],
    ['promotion_calendar', { sourceAccount: 'sample' }],
    ['promotion_calendar', { statuses: 'active,closed' }],
    ['promotion_calendar', { pageSize: 200 }],
    ['after_sales_returns', { ...dates, endDate: '2025-01-01' }],
    ['after_sales_returns', { startDate: '2024-01-01' }],
    ['after_sales_reviews', { ...dates, endDate: '2024-02-31' }],
    ['after_sales_reviews', { ...dates, endDate: '9999-12-31' }],
    ['after_sales_reviews', { ...dates, endDate: '2023-12-31' }],
    ['after_sales_buyer_voice', { startDate: dates.startDate }],
    ['after_sales_buyer_voice', { endDate: dates.endDate }],
    ['after_sales_buyer_voice', { pageSize: 200 }],
  ]) {
    await assert.rejects(readBatch(id, 1, params, {}, async () => assert.fail('Unexpected transport')), { code: 'INVALID_PARAMS' });
  }
});

test('B2 clips long after-sales text, redacts nested evidence and flags partial promotion pages', async () => {
  const returns = await readBatch('after_sales_returns', 1, {}, {
    ...page, rows: [{ quantity: null, customerComments: 'x'.repeat(201) }],
  });
  assert.equal(returns.data.rows[0].quantity, null);
  assert.equal(returns.data.rows[0].customerComments.length, 200);
  assert.equal(returns.data.truncated, true);

  const reviews = await readBatch('after_sales_reviews', 1, {}, {
    ...page, rows: [{ title: 'Review ' + auth.localKey, content: 'https://example.test/review', starFinal: '4.50' }],
  });
  assert.deepEqual(reviews.data.rows[0], { title: null, content: null, starFinal: '4.50' });
  assert.equal(reviews.data.truncated, true);

  const voice = await readBatch('after_sales_buyer_voice', 1, {}, {
    ...page, rows: [{ ncxRate: '4.10', productReviews: [{ title: 'Visible', comment: auth.cookie }],
      returnComments: [{ memo: 'some\u0000text' }], returnSummaries: null,
      returnReasonBuckets: Array.from({ length: 367 }, () => ({ returnReason: 'SIZE', count: '1' })) }],
  });
  const [voiceRow] = voice.data.rows;
  assert.equal(voiceRow.ncxRate, '4.10');
  assert.deepEqual(voiceRow.productReviews, [{ title: 'Visible', comment: null }]);
  assert.equal(voiceRow.returnComments[0].memo, null);
  assert.equal(voiceRow.returnSummaries, null);
  assert.equal(voiceRow.returnReasonBuckets.length, 366);
  assert.equal(voice.data.truncated, true);

  const promotion = await readBatch('promotion_calendar', 1, {}, {
    queryEcho: { page: 1, pageSize: 25 }, rows: [{ asin: 'B012345678' }], totalGroups: 2,
  });
  assert.equal(promotion.data.truncated, true);
  assert.throws(() => combine({ result: promotion, field: 'activityCount', operation: 'sum' }), { code: 'TRUNCATED_RESULT' });
});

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
  const catalog = listDatasets().filter(entry => entry.version === 1 && Object.hasOwn(cases, entry.id));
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

test('order-time projection only exempts null comparison blocks when comparison is off', async () => {
  const params = { weeks: 4, countryCodes: ['GB'] };
  const coverage = { state: 'complete', verifiedThrough: '2024-01-29', gapDates: [] };
  const current = { ...distribution, period: { ...distribution.period, start: '2024-01-02', end: '2024-01-29' } };
  const site = { code: 'GB', current: orderBlock, comparison: null };
  const fixture = { asOf: '2024-01-30T01:00:00Z', current, comparison: null, sites: [site], coverage };
  for (const query of [params, { ...params, compare: 'none' }]) {
    const { data } = await readFixture('order_time', query, fixture);
    assert.equal(data.missingEvidence, false);
    assert.equal(data.comparison, null);
    assert.equal(data.sites[0].comparison, null);
    assert.deepEqual(data.current, current);
    assert.deepEqual(data.coverage, coverage);
  }

  const top = await readFixture('order_time', { ...params, compare: 'previous' }, {
    ...fixture, sites: [{ ...site, comparison: orderBlock }],
  });
  assert.equal(top.data.comparison, null);
  assert.equal(top.data.missingEvidence, true);

  const siteRead = await readFixture('order_time', { ...params, compare: 'lastYear' }, { ...fixture, comparison: current });
  assert.equal(siteRead.data.sites[0].comparison, null);
  assert.equal(siteRead.data.missingEvidence, true);

  const missing = await readFixture('order_time', params, {
    ...fixture, current: { ...current, total: { ...current.total, orders: null } },
  });
  assert.equal(missing.data.current.total.orders, null);
  assert.equal(missing.data.missingEvidence, true);

  for (const state of ['partial', 'unknown']) {
    const incomplete = { ...coverage, state, verifiedThrough: null };
    const { data } = await readFixture('order_time', params, { ...fixture, coverage: incomplete });
    assert.deepEqual(data.coverage, incomplete);
    assert.equal(data.missingEvidence, true);
  }
});

test('legacy sales and transit routing keep their row caps while newer versions have independent paging', async () => {
  for (const [id, version, params, expectedSize] of [
    ['sales', 1, dates, 10], ['sales', 2, { ...salesV2, pageSize: 200 }, 200],
    ['fba_transit', 1, {}, 25], ['fba_transit', 2, { pageSize: 50 }, 50],
  ]) {
    const rows = Array.from({ length: expectedSize }, () => id === 'sales'
      ? { ...salesRow('1'), metrics: salesMetrics } : { transitDays: 12 });
    const result = await readBatch(id, version, params, {}, async (href, request) => {
      const actual = request.method === 'POST' ? JSON.parse(request.body).pageSize : Number(new URL(href).searchParams.get('pageSize'));
      assert.equal(actual, expectedSize);
      return Response.json({ rows, total: rows.length, page: 1, pageSize: actual });
    });
    assert.equal(result.data.rows.length, expectedSize);
    assert.equal(result.data.truncated, false);
    if (expectedSize === 200) assert.ok(Buffer.byteLength(JSON.stringify(result.data)) > 32768);
  }
  await assert.rejects(readBatch('sales', 3, salesV2, {}), { code: 'UNKNOWN_VERSION' });
  await assert.rejects(readBatch('fba_transit', 1, { pageSize: 50 }, {}), { code: 'INVALID_PARAMS' });
  const subset = await readBatch('ads_campaign_detail', 1, { ...detail, subset: 'products', pageSize: 200 }, {},
    async href => {
      assert.equal(new URL(href).searchParams.get('pageSize'), '200');
      return Response.json({ rows: [], total: 0 });
    });
  assert.equal(subset.data.truncated, false);
  const header = await readBatch('ads_campaign_detail', 1, { ...detail, includeTrend: false }, {}, async href => {
    const url = new URL(href);
    assert.equal(url.pathname, '/api/ads/campaigns/UK/sample-campaign');
    assert.equal(url.searchParams.get('includeTrend'), 'false');
    assert.equal(url.searchParams.has('pageSize'), false);
    return Response.json({ ...page, rows: [], item: { identity: { name: 'Sample campaign' }, overview: null } });
  });
  assert.equal(header.data.item.overview, null);
});

test('campaign list projects row accounts and detail preserves all-account scope with or without facts', async () => {
  const { rows, totals } = v2Cases[2][4];
  const campaign = await readBatch('ads_campaigns', 1, dates, {
    ...page, count: 2, total: 2, totals,
    rows: [
      { ...rows[0], sourceAccount: 'sample' },
      { ...rows[0], sourceAccount: null },
    ],
  });
  assert.deepEqual(campaign.data.rows.map(row => row.sourceAccount), ['sample', null]);
  assert.ok(campaign.data.rows.every(row => !Object.hasOwn(row.identity, 'sourceAccount')));
  assert.equal(campaign.data.missingEvidence, true);
  assert.throws(() => combine({ result: campaign, field: 'rows[].metrics.cost.value', operation: 'sum' }),
    { code: 'NON_SUMMABLE_FIELD' });
  assert.equal(combine({ result: campaign, field: 'totals[].metrics.cost.value', operation: 'sum' }).value, '1.25');

  const aggregationScope = { marketId: detail.marketId, campaignId: detail.campaignId, allMatchingSourceAccounts: true };
  for (const overview of [{ totals, coverage: reportCoverage, trend: [] }, null]) {
    const header = await readBatch('ads_campaign_detail', 1, detail, {
      ...page, rows: [],
      item: { identity: { name: 'Sample campaign', sourceAccount: 'metadata-row-account' }, overview },
      aggregationScope: { ...aggregationScope, sourceAccount: 'metadata-row-account' },
    });
    assert.deepEqual(header.data.aggregationScope, aggregationScope);
    assert.deepEqual(header.data.item.identity, { name: 'Sample campaign' });
    assert.equal(header.data.item.overview === null, overview === null);
    assert.equal(header.data.missingEvidence, overview === null);
    assert.equal(header.data.truncated, false);
    if (overview) assert.deepEqual(header.data.item.overview.totals, totals);
  }
  const subset = await readBatch('ads_campaign_detail', 1, { ...detail, subset: 'searchTerms', pageSize: 100 }, v2Cases[3][4]);
  assert.equal(Object.hasOwn(subset.data, 'aggregationScope'), false);
  assert.throws(() => combine({ result: subset, field: 'rows[].metrics.cost.value', operation: 'sum' }),
    { code: 'NON_SUMMABLE_FIELD' });
});

test('campaign detail still flags a missing or clipped header item and incomplete subset pages', async () => {
  const header = { ...page, rows: [] };
  const absent = await readBatch('ads_campaign_detail', 1, detail, header);
  assert.equal(Object.hasOwn(absent.data, 'item'), false);
  assert.equal(absent.data.truncated, true);

  const clipped = await readBatch('ads_campaign_detail', 1, detail, {
    ...header, item: { identity: { name: 'x'.repeat(201) }, overview: null },
  });
  assert.equal(clipped.data.item.identity.name.length, 200);
  assert.equal(clipped.data.truncated, true);
  assert.equal(clipped.data.missingEvidence, true);

  const subset = { ...detail, subset: 'products', pageSize: 1 };
  for (const [pageNumber, total] of [[1, 2], [2, 1]]) {
    const result = await readBatch('ads_campaign_detail', 1, { ...subset, page: pageNumber }, {
      page: pageNumber, pageSize: 1, total, count: total, rows: [{ productAdId: 'sample-product' }],
    });
    assert.equal(result.data.truncated, true);
  }
});

test('Batch 2A combine respects currency and source boundaries, clipping, non-additive fields and nulls', async () => {
  const read = (rows, extra = {}) => readBatch('sales', 2, { ...salesV2, pageSize: 200 },
    { rows, total: rows.length, ...extra });
  const missing = await read([salesRow('0'), salesRow(null)]);
  assert.deepEqual(combine(request(missing)), { value: null, unit: 'money', currency: 'GBP', missing: 1 });
  const exact = await read([salesRow('123456789012345678.01'), salesRow('0.09')]);
  assert.equal(combine(request(exact)).value, '123456789012345678.1');
  for (const [result, code] of [
    [await read([salesRow('1'), salesRow('2', 'USD')]), 'MIXED_CURRENCIES'],
    [await read([salesRow('1'), salesRow('2', 'GBP', 'other')]), 'MIXED_SOURCES'],
    [await read([salesRow('1', 'GBP', null)]), 'MISSING_SOURCE'],
    [await read([salesRow('1')], { total: 2 }), 'TRUNCATED_RESULT'],
    [await read([salesRow('1')], { page: 2 }), 'TRUNCATED_RESULT'],
    [await read([salesRow('1')], { warnings: ['x'.repeat(201)] }), 'TRUNCATED_RESULT'],
  ]) assert.throws(() => combine(request(result)), { code });
  const campaign = await readBatch('ads_campaigns', 1, dates, v2Cases[2][4]);
  assert.throws(() => combine({ result: campaign, field: 'rows[].metrics.cost.value', operation: 'sum' }), { code: 'NON_SUMMABLE_FIELD' });
  assert.equal(combine({ result: campaign, field: 'totals[].metrics.cost.value', operation: 'sum' }).value, '1.25');
  const order = await readBatch('order_time', 1, { weeks: 4 }, v2Cases[1][4]);
  assert.equal(combine({ result: order, field: 'current.byHour[].orders', operation: 'sum' }).value, '2');
  const transit = await readBatch('fba_transit', 2, {}, v2Cases[4][4]);
  assert.equal(transit.data.rows[0].transitDays, null);
  assert.throws(() => combine({ result: transit, field: 'summary[].days30.averageDays', operation: 'sum' }), { code: 'NON_SUMMABLE_FIELD' });
});

test('Batch 2A redacts credentials, URLs and controls and enforces byte ceilings', async () => {
  const result = await readBatch('sales', 2, salesV2, { warnings: [auth.localKey, auth.cookie.slice(18), 'https://example.test', 'a\n'] });
  assert.deepEqual(result.data.warnings, [null, null, null, null]);
  assert.equal(result.data.truncated, true);
  const row = { ...salesRow('1'), metrics: salesMetrics,
    comparison: Object.fromEntries(Object.keys(salesMetrics).map(key =>
      [key, { current: '1'.repeat(120), previous: '1'.repeat(120), absoluteChange: '0', relativeChange: '0' }])) };
  const overOutput = await readBatch('sales', 2, { ...salesV2, pageSize: 200 }, { rows: Array(200).fill(row), total: 200 });
  assert.deepEqual(overOutput.data, { truncated: true, missingEvidence: true });
  const overInput = await readBatch('sales', 2, salesV2, { raw: 'x'.repeat(2 * 1024 * 1024) });
  assert.deepEqual(overInput.data, { truncated: true, missingEvidence: true });
  await assert.rejects(readDataset({ id: 'sales', version: 2, params: salesV2 }, {
    ...auth, localKey: 'invalid key', fetchImpl: async () => assert.fail('Unexpected transport'),
  }), /Invalid credentials/);
});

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
    ['UNKNOWN_VERSION', { result: { ...result, dataset: { id: 'sales', version: 3 } } }],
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
