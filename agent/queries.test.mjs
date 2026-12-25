import test from 'node:test';
import assert from 'node:assert/strict';
import { callTool, tools } from './queries.mjs';

const cookie = 'yfn_admin_session=' + 'a'.repeat(64);
const localKey = 'synthetic-transport-key';
const auth = { cookie, localKey };
const dates = { startDate: '2024-01-01', endDate: '2024-01-31' };
const report = { ...dates, siteIds: [], displayCurrency: 'original' };
const shop = { sourceAccount: 'test-1', marketId: 'UK' };
const asin = { ...shop, asin: 'B000000001' };
const shipment = { sourceAccount: shop.sourceAccount, warehouseId: '21', sku: 'A/B +#?&kind=order', kind: 'shipment' };
const totals = [{ currency: 'GBP', metrics: { sales: { value: '0', state: 'zero' } } }];
const quantities = { plQuantity: '8', poQuantity: '0', purchaseQuantity: null };

test('all descriptors route only to the published read handlers with constrained parameters', async () => {
  const cases = [
    ['shops', {}, 'GET', '/business-diagnostics/options', undefined, { shops: [shop] }],
    ['overview', dates, 'POST', '/overview/query', { ...report, includeToday: true }, { item: { sales: { totals } } }],
    ['sales', { ...dates, termField: 'sku', term: 'SKU-9', page: 2 }, 'POST', '/sales/salesAnalysis/query',
      { ...report, source: 'salesAnalysis', page: 2, pageSize: 10, includeToday: true, termField: 'sku', asinSkuTerms: ['SKU-9'] },
      { totals, rows: [{ identity: shop, metrics: totals[0].metrics }] }],
    ['diagnostics', shop, 'GET', '/business-diagnostics/dashboard?sourceAccount=test-1&marketId=UK',
      undefined, { summary: { assessedAsins: 1 }, risks: { top: [{ asin: 'X', score: 8 }] } }],
    ['asin_diagnostics', { ...asin, endDate: dates.endDate, displayCurrency: 'GBP' }, 'GET',
      '/business-diagnostics/asin?sourceAccount=test-1&marketId=UK&asin=B000000001&endDate=2024-01-31&displayCurrency=GBP',
      undefined, { identity: asin }],
    ['ads', { ...dates, adType: 'SP', marketId: 'UK' }, 'POST', '/ads/overview/query',
      { ...report, siteIds: ['UK'], adType: 'SP' }, { item: { totals } }],
    ['domestic_inventory', { sourceAccount: 'test-1', text: '风机' }, 'POST', '/inventory/domestic/query',
      { sourceAccount: 'test-1', text: '风机', pageSize: 25, warehouseIds: [] },
      { rows: [{ identity: { sourceAccount: 'test-1' }, quantities }] }],
    ['fba_current', { sourceAccount: 'test-1', warehouseId: '21', stockPresence: 'hasStock' }, 'POST', '/inventory/fba/current/query',
      { sourceAccount: 'test-1', warehouseIds: ['21'], stockPresence: 'hasStock', pageSize: 25 },
      { rows: [{ identity: { sourceAccount: 'test-1' }, quantities: { available: '13', erpInboundShipped: '2',
        erpInboundReceiving: '0', fcProcessing: '1', customerOrders: '3', goodAvailable: '4' } }] }],
    ['inventory_evidence', { ...shipment, page: 2 }, 'GET',
      '/inventory/evidence?sourceAccount=test-1&warehouseId=21&sku=A%2FB+%2B%23%3F%26kind%3Dorder&kind=shipment&page=2&pageSize=25',
      undefined, { coverage: 'observedOnly', total: 0, rows: [] }],
    ['inventory_reconciliation', { kind: 'fba', sourceAccount: 'test-1', warehouseId: '21', sku: 'SKU-1',
      gapsOnly: true, page: 2 }, 'GET',
      '/inventory/reconciliation?kind=fba&sourceAccount=test-1&warehouseId=21&sku=SKU-1&gapsOnly=true&page=2&pageSize=25',
      undefined, { kind: 'fba', coverage: 'observedOnly', total: 0, page: 2, pageSize: 25,
        summary: { evidenceRows: 0, observedQuantity: null, unitState: 'single' }, rows: [] }],
    ['fba_transit', { region: 'UK', mode: 'sea', windowDays: 60 }, 'GET',
      '/fba-transit?region=UK&mode=sea&windowDays=60&pageSize=25', undefined, { rows: [{ transitDays: 9 }] }],
  ];
  assert.deepEqual(tools.map(t => t.name), cases.map(c => c[0]));
  assert.equal(tools.length, cases.length);
  const signal = new AbortController().signal;
  for (const [name, args, method, path, body, data] of cases) {
    let request;
    const value = await callTool(name, args, { ...auth, signal, fetchImpl: async (url, init) => {
      request = { url, ...init };
      return Response.json(data);
    } });
    assert.equal(request.url, 'http://127.0.0.1:5080/api' + path);
    assert.equal(request.method, method);
    assert.equal(request.redirect, 'error');
    assert.equal(request.signal, signal);
    assert.deepEqual(request.headers, { Cookie: cookie, 'X-Yfn-Local-Key': localKey,
      ...(body && { 'Content-Type': 'application/json' }) });
    assert.deepEqual(request.body && JSON.parse(request.body), body);
    if (['overview', 'sales', 'ads'].includes(name)) assert.deepEqual(value.totals, totals);
    if (name === 'shops') assert.deepEqual(value.shops, [shop]);
    if (['sales', 'domestic_inventory', 'fba_current'].includes(name)) assert.equal(value.rows[0].identity.sourceAccount, 'test-1');
    if (name === 'asin_diagnostics') assert.deepEqual(value.identity, asin);
    if (name === 'inventory_evidence') assert.equal(value.missingEvidence, true);
    if (name === 'diagnostics') assert.equal(value.risks[0].score, 8);
    if (name === 'domestic_inventory') assert.deepEqual(value.rows[0].quantities, quantities);
    if (name === 'fba_current') assert.deepEqual(value.rows[0].quantities,
      { available: '13', erpInboundShipped: '2', erpInboundReceiving: '0', fcProcessing: '1', customerOrders: '3', goodAvailable: '4' });
    if (name === 'inventory_reconciliation') {
      assert.equal(value.kind, 'fba');
      assert.equal(value.coverage, 'observedOnly');
      assert.equal(value.missingEvidence, true);
      assert.equal(value.summary.observedQuantity, null);
    }
    if (name === 'fba_transit') assert.equal(value.rows[0].transitDays, 9);
  }
});

test('reject unknown tools, unbounded arguments, impossible dates and invalid credentials before fetch', async () => {
  let calls = 0;
  const context = { ...auth, fetchImpl: async () => { calls++; return Response.json({}); } };
  for (const [name, args] of [
    ['constructor', {}], ['/api/health', {}], ['shops', { url: 'https://example.invalid' }],
    ['shops', { cookie }], ['shops', { localKey }], ['sales', { ...dates, pageSize: 200 }],
    ['overview', { ...dates, endDate: '2024-02-01' }], ['ads', { ...dates, startDate: '2024-02-30' }],
    ['diagnostics', { marketId: 'UK' }], ['diagnostics', { ...shop, endDate: '2099-12-30' }],
    ['asin_diagnostics', shop], ['asin_diagnostics', { marketId: 'UK', asin: asin.asin }],
    ['asin_diagnostics', { ...asin, asin: 'a'.repeat(65) }], ['asin_diagnostics', { ...asin, page: 1 }],
    ['asin_diagnostics', { ...asin, endDate: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) }],
    ...['sales', 'overview', 'ads'].map(name => [name, { ...dates, sourceAccount: 'test-1' }]),
    ...[{ warehouseId: '20' }, { warehouseId: '21 ' }, { warehouseId: 21 }, { kind: 'all' },
      { pageSize: 101 }, { page: 101 }, { page: 0 }, { page: 1.5 }, { sourceAccount: '' }, { sku: ' \u3000' },
      { sku: 'B\u0085C' }, { sku: 'A\nB' }, { sku: 'x'.repeat(201) }, { sku: '📦'.repeat(101) }, { sku: ['A', 'B'] }]
      .map(args => ['inventory_evidence', { ...shipment, ...args }]),
    ...['domestic', 'fba'].flatMap(kind => [
      { kind: 'all' }, { kind: undefined }, { gapsOnly: 'true' }, { gapsOnly: 1 }, { pageSize: 25 }, { page: 0 },
      { page: 1.5 }, { page: 101 }, { sourceAccount: '' }, { sourceAccount: 1 }, { warehouseId: 1 },
      { sku: ' \u3000' }, { sku: 'x'.repeat(201) }, { sku: 'A\nB' }, { sku: ['A'] }, { extra: true },
    ].map(args => ['inventory_reconciliation', { kind, ...args }])),
    ['inventory_evidence', { ...shipment, kind: 'order', groupBy: 'sku' }],
    ['inventory_evidence', { ...shipment, groupBy: 'sku' }],
    ['inventory_evidence', { sourceAccount: 'test-1', sku: 'A', kind: 'order' }],
    ['inventory_evidence', { sourceAccount: 'test-1', sku: 'A', kind: 'order', groupBy: 'bad' }],
    ['inventory_evidence', { sourceAccount: 'test-1', kind: 'order', groupBy: 'sku' }],
    ['inventory_reconciliation', { kind: 'fba', groupBy: 'sku' }],
    ['inventory_reconciliation', { kind: 'domestic', groupBy: 'sku', warehouseId: '21' }],
    ['inventory_reconciliation', { kind: 'domestic', groupBy: 'bad' }],
    ['fba_transit', { mode: 'air' }], ['fba_transit', { windowDays: 90 }],
    ['fba_current', { page: 101 }], ['domestic_inventory', { text: 'x'.repeat(129) }],
    ['sales', { ...dates, term: '%' }], ['sales', { ...dates, term: 'https://example.invalid' }],
    ['domestic_inventory', { page: 1.5 }], ['shops', null],
  ]) await assert.rejects(callTool(name, args, context), /Invalid/);
  for (const bad of [{ cookie: '' }, { cookie: cookie + '; other=x' }, { cookie: 'yfn_admin_session=x' },
    { localKey: '' }, { localKey: 'key\r\nother' }]) {
    await assert.rejects(callTool('shops', {}, { ...context, ...bad }), /Invalid credentials/);
  }
  assert.equal(calls, 0);
});

test('shipment evidence keeps active totals and closed discrepancies separate and strips unlisted data', async () => {
  const summary = { active: 2, pending: 0, closed: 1, unknown: 0, inTransit: '5.00', overReceived: '0',
    missingActiveQuantities: 1 };
  const detail = { shipmentId: 'S', warehouseId: '21', sku: shipment.sku, bucket: 'active', stage: 'shipped',
    quantityShipped: '4', quantityReceived: null, inTransit: null, overReceived: null, gaps: ['missingQuantityReceived'] };
  const result = await callTool('inventory_evidence', shipment, { ...auth, fetchImpl: async () => Response.json({
    coverage: 'observedOnly', total: 3, page: 1, pageSize: 25, unmappedRows: 0, summary: { ...summary, raw: cookie },
    rows: [
      { kind: 'shipment', documentCode: 'S', lineId: '1', observedAt: '2024-01-30',
        detail: { ...detail, raw: cookie, supplierName: 'omit', payload: { vendor: localKey } } },
      { kind: 'shipment', detail: { bucket: 'closed', closedShortage: '0', closedOverReceived: '3', status: localKey } },
      { kind: 'shipment', detail: { bucket: 'active', inTransit: '5.00', overReceived: '0' } },
    ],
  }) });
  assert.deepEqual(result.summary, summary);
  assert.deepEqual(result.rows[0], { kind: 'shipment', documentCode: 'S', lineId: '1', observedAt: '2024-01-30', detail });
  assert.deepEqual(result.rows[1].detail, { bucket: 'closed', closedShortage: '0', closedOverReceived: '3', status: null, gaps: [] });
  assert.equal(result.coverage, 'observedOnly');
  assert.equal(result.total, 3);
  assert.equal(result.unmappedRows, 0);
  assert.equal(result.missingEvidence, true);
  assert.equal(result.truncated, true);
});

test('purchase evidence preserves published quantities and unmapped counts without synthesizing totals', async () => {
  for (const [kind, amounts] of [['plan', { planQuantity: '8', missingHeader: true, convertedQuantity: null,
    unconvertedQuantity: null, undeliveredQuantity: null, deliveredNotReceivedQuantity: null }],
    ['order', { orderedQuantity: '7', unInboundQuantity: '2', balanceQuantity: '-1', missingHeader: false,
      undeliveredQuantity: '2', deliveredNotReceivedQuantity: '1' }],
    ['delivery', { deliveredQuantity: '6', receivedQuantity: '0', missingHeader: false, deliveredNotReceivedQuantity: '6' }]]) {
    const args = { ...shipment, kind, warehouseId: '99', sku: '/'.repeat(200) };
    const detail = { ...amounts, planCode: 'P', status: 'open', gaps: [] };
    const value = await callTool('inventory_evidence', args, { ...auth, fetchImpl: async () => Response.json({
      total: 26, page: 1, pageSize: 25, coverage: 'observedOnly', unmappedRows: 2, summary: null,
      rows: Array(26).fill({ kind, detail: { ...detail, raw: 'omit', inTransit: 'omit' } }),
    }) });
    assert.equal(value.summary, null);
    assert.equal(value.unmappedRows, 2);
    assert.equal(value.total, 26);
    assert.equal(value.rows.length, 25);
    assert.equal(value.truncated, true);
    assert.equal(value.missingEvidence, true);
    assert.deepEqual(value.rows[0].detail, detail);
  }
});

test('single ASIN diagnosis retains window metrics, profit evidence and regional stock without leaking raw fields', async () => {
  const window = { start: '2024-01-25', end: dates.endDate, days: 7 };
  const coverage = { state: 'complete', presentDays: 7, expectedDays: 7, missingDates: [], reasonCodes: [] };
  const metrics = { units: '4', netProfit: '0', adSpend: '1.50', ratios: { netMargin: 0 }, coverage };
  const profitDiagnosis = { window, baselineWindow: { start: '2024-01-18', end: '2024-01-24', days: 7 },
    classification: 'breakEven', evidenceState: 'confirmedContribution', netProfit: '0', profitBeforeAds: '1.50',
    changes: { netProfit: { previous: '-1', delta: '1', relativeChange: null } }, reasonCodes: [] };
  const finding = { code: 'F', evidenceState: 'insufficient', window, action: { code: 'review' },
    operands: [{ name: 'available', value: null }], reasonCodes: ['missingStock'] };
  const result = await callTool('asin_diagnostics', asin, { ...auth, fetchImpl: async () => Response.json({
    identity: { ...asin, imageUrl: cookie }, endDate: dates.endDate, publication: { salesAsOf: dates.endDate },
    performance: { d7: { window, metrics: { ...metrics, raw: 'omit' } } },
    profitDiagnosis: { ...profitDiagnosis, changes: { ...profitDiagnosis.changes, raw: cookie } },
    stock: { available: null, inbound: '0', asOfKind: 'currentSnapshot', reasonCodes: ['missingStock'],
      aging: { state: 'unavailable', buckets: [] } },
    findings: [{ ...finding, drill: { parameters: { debug: localKey } } }],
  }) });
  assert.deepEqual(result.identity, asin);
  assert.deepEqual(result.performance.d7, { window, metrics });
  assert.deepEqual(result.profitDiagnosis, profitDiagnosis);
  assert.equal(result.stock.available, null);
  assert.equal(result.stock.inbound, '0');
  assert.equal(result.stock.aging.state, 'unavailable');
  assert.deepEqual(result.findings, [finding]);
  assert.equal(result.missingEvidence, true);
  assert.ok(!JSON.stringify(result).includes(cookie));
  assert.ok(!JSON.stringify(result).includes(localKey));
});

test('sanitize backend errors and refuse redirects', async () => {
  for (const fetchImpl of [
    async () => { throw new Error(cookie + localKey); },
    async () => new Response(cookie, { status: 302 }),
    async () => new Response(localKey, { status: 401 }),
    async () => new Response(cookie + localKey),
  ]) await assert.rejects(callTool('shops', {}, { ...auth, fetchImpl }), {
    message: /^(Business data unavailable|Authentication required)$/,
  });
});

test('abort before and during fetch without leaking the abort reason', async () => {
  const controller = new AbortController();
  let calls = 0;
  const context = { ...auth, signal: controller.signal, fetchImpl: async () => {
    calls++;
    controller.abort(new Error(localKey));
    return Response.json({});
  } };
  for (let i = 0; i < 2; i++) await assert.rejects(callTool('shops', {}, context),
    { name: 'AbortError', message: 'Request cancelled' });
  assert.equal(calls, 1);
});

test('limit evidence, preserve missing balances and strip credentials and unrelated fields', async () => {
  const rows = Array(30).fill({ identity: { sku: 'A', imageUrl: 'omit', ownerName: localKey }, quantities });
  const result = await callTool('domestic_inventory', {}, { ...auth, fetchImpl: async () => Response.json({
    total: 99, rows, warnings: [cookie, localKey], debug: cookie, completeness: 'partial',
  }) });
  assert.equal(result.rows.length, 25);
  assert.deepEqual(result.rows[0], { identity: { sku: 'A' }, quantities });
  assert.equal(result.truncated, true);
  assert.equal(result.missingEvidence, true);
  assert.deepEqual(result.warnings, [null, null]);
  assert.ok(!JSON.stringify(result).includes(cookie));
  const large = await callTool('shops', {}, { ...auth, fetchImpl: async () => new Response('x'.repeat(2097153)) });
  assert.deepEqual(large, { truncated: true, missingEvidence: true });
});

test('inventory reconciliation keeps summary, zero versus missing and partial evidence', async () => {
  const fields = {
    erpQuantity: '0', observedQuantity: '0', difference: '0', positiveGap: '0', excess: '0',
    orderedQuantity: '0', deliveredQuantity: '0', receivedQuantity: '0', undeliveredQuantity: '0',
    deliveredNotReceivedQuantity: '0', pendingShipment: null, shippedNotArrived: '0', arrivedNotReceived: null,
    unknownStage: '0', overReceived: '0', closedShortage: '0', closedOverReceived: null,
  };
  const summary = { ...fields, evidenceRows: 1, missingHeaderRows: 0, incompleteRows: 0, cancelledRows: 0,
    unknownStatusRows: 0, stockKeys: 1, unmatchedKeys: 0, unmappedRows: 0, documentOnlyKeys: 0, documentOnlyRows: 0,
    unitState: 'single', unit: 'pcs', stockAt: '2024-01-31T00:00:00Z', evidenceAt: '2024-01-31T01:00:00Z',
    gaps: [], byUnit: [], raw: cookie };
  const row = { sourceAccount: 'test-1', warehouseId: '21', sku: 'SKU-1', unit: 'pcs', stockMissing: false,
    stockAt: '2024-01-31T00:00:00Z', evidenceAt: '2024-01-31T01:00:00Z', ...fields,
    evidenceRows: 1, missingHeaderRows: 0, incompleteRows: 0, cancelledRows: 0, unknownStatusRows: 0, gaps: [],
    raw: localKey, nested: { secret: cookie } };
  const clean = await callTool('inventory_reconciliation', { kind: 'domestic' }, { ...auth, fetchImpl: async () => Response.json({
    kind: 'domestic', coverage: 'observedOnly', total: 1, page: 1, pageSize: 25, summary, rows: [row],
  }) });
  const { raw, ...expectedSummary } = summary;
  const { raw: hidden, nested, ...expectedRow } = row;
  assert.deepEqual(clean.summary, expectedSummary);
  assert.deepEqual(clean.rows[0], expectedRow);
  assert.equal(clean.summary.pendingShipment, null);
  assert.equal(clean.summary.observedQuantity, '0');
  assert.equal(clean.summary.unit, 'pcs');
  assert.equal(clean.summary.cancelledRows, 0);
  assert.equal(clean.summary.unmappedRows, 0);
  assert.deepEqual(clean.rows[0].gaps, []);
  assert.equal(clean.missingEvidence, false);
  assert.equal(clean.truncated, false);
  assert.ok(!JSON.stringify(clean).includes(cookie));
  assert.ok(!JSON.stringify(clean).includes(localKey));

  const partial = await callTool('inventory_reconciliation', { kind: 'fba', gapsOnly: true, page: 3 }, { ...auth,
    fetchImpl: async () => Response.json({
      kind: 'fba', coverage: 'observedOnly', total: 60, page: 3, pageSize: 25,
      summary: { ...summary, observedQuantity: null, erpQuantity: '10', positiveGap: '10', excess: '2',
        missingHeaderRows: 1, incompleteRows: 1, unmatchedKeys: 2, unitState: 'mixed',
        unknownStatusRows: 2, unmappedRows: 1, documentOnlyKeys: 1, documentOnlyRows: 2, gaps: ['missingStatus'] },
      rows: [row, { ...row, observedQuantity: null, incompleteRows: 1, unknownStatusRows: 1, stockMissing: true,
        erpQuantity: null, unit: null, difference: null, gaps: ['missingHeader'] }],
    }) });
  assert.equal(partial.summary.observedQuantity, null);
  assert.equal(partial.summary.positiveGap, '10');
  assert.equal(partial.summary.unitState, 'mixed');
  assert.equal(partial.summary.unknownStatusRows, 2);
  assert.equal(partial.summary.unmappedRows, 1);
  assert.equal(partial.summary.documentOnlyKeys, 1);
  assert.equal(partial.summary.documentOnlyRows, 2);
  assert.deepEqual(partial.summary.gaps, ['missingStatus']);
  assert.equal(partial.rows[1].observedQuantity, null);
  assert.equal(partial.rows[1].stockMissing, true);
  assert.equal(partial.rows[1].erpQuantity, null);
  assert.equal(partial.rows[1].unit, null);
  assert.equal(partial.rows[1].difference, null);
  assert.deepEqual(partial.rows[1].gaps, ['missingHeader']);
  assert.equal(partial.missingEvidence, true);
  assert.equal(partial.truncated, true);
});

test('inventory reconciliation caps gap codes and flags orphan, unknown, unmapped and missing ERP', async () => {
  const base = {
    erpQuantity: '0', observedQuantity: '0', difference: '0', positiveGap: '0', excess: '0',
    pendingShipment: null, shippedNotArrived: '0', arrivedNotReceived: null, unknownStage: '0',
    overReceived: '0', closedShortage: '0', closedOverReceived: null,
    evidenceRows: 1, missingHeaderRows: 0, incompleteRows: 0, cancelledRows: 0, unknownStatusRows: 0,
    stockKeys: 1, unmatchedKeys: 0, unmappedRows: 0, documentOnlyKeys: 0, documentOnlyRows: 0,
    unitState: 'single', unit: 'pcs', stockAt: '2024-01-31T00:00:00Z', evidenceAt: '2024-01-31T01:00:00Z',
    gaps: [],
  };
  const row = { sourceAccount: 'test-1', warehouseId: '21', sku: 'SKU-1', unit: 'pcs', stockMissing: false,
    stockAt: '2024-01-31T00:00:00Z', evidenceAt: '2024-01-31T01:00:00Z', ...base,
    raw: localKey };
  const manyGaps = Array.from({ length: 25 }, (_, i) => `gap-${i}`);
  const capped = await callTool('inventory_reconciliation', { kind: 'domestic' }, { ...auth, fetchImpl: async () => Response.json({
    kind: 'domestic', coverage: 'observedOnly', total: 1, page: 1, pageSize: 25,
    summary: { ...base, gaps: [...manyGaps, cookie], raw: cookie },
    rows: [{ ...row, gaps: [...manyGaps, cookie] }],
  }) });
  assert.equal(capped.summary.gaps.length, 20);
  assert.deepEqual(capped.summary.gaps, manyGaps.slice(0, 20));
  assert.equal(capped.rows[0].gaps.length, 20);
  assert.equal(capped.truncated, true);
  assert.equal(capped.missingEvidence, true);
  assert.ok(!JSON.stringify(capped).includes(cookie));

  for (const [summaryPatch, rowPatch] of [
    [{}, { stockMissing: true }],
    [{}, { unknownStatusRows: 1 }],
    [{ unmappedRows: 1 }, {}],
    [{ documentOnlyKeys: 1, documentOnlyRows: 1 }, { stockMissing: true, erpQuantity: null, unit: null, difference: null }],
    [{ erpQuantity: null }, {}],
  ]) {
    const value = await callTool('inventory_reconciliation', { kind: 'fba' }, { ...auth, fetchImpl: async () => Response.json({
      kind: 'fba', coverage: 'observedOnly', total: 1, page: 1, pageSize: 25,
      summary: { ...base, ...summaryPatch },
      rows: [{ ...row, ...rowPatch }],
    }) });
    assert.equal(value.missingEvidence, true);
  }
});

test('new FBA balances and overview inventory totals preserve values, states, zero and missing', async () => {
  const fbaQuantities = { available: '13', inbound: '0', reserved: null, fcTransfer: '1', erpAwaitingOut: '2',
    erpAwaitingShipment: '3', onHand: '4', unsellable: '5', erpInboundShipped: '6', erpInboundReceiving: '7',
    fcProcessing: '8', customerOrders: '9', goodAvailable: '10', secret: cookie };
  const { secret, ...expectedFba } = fbaQuantities;
  const fbaResult = await callTool('fba_current', {}, { ...auth, fetchImpl: async () => Response.json({
    rows: [{ identity: { sourceAccount: 'test-1' }, quantities: fbaQuantities }],
  }) });
  assert.deepEqual(fbaResult.rows[0].quantities, expectedFba);
  assert.equal(fbaResult.rows[0].quantities.reserved, null);
  assert.equal(fbaResult.missingEvidence, true);

  const metric = value => ({ value, state: value == null ? 'missing' : value === '0' ? 'zero' : 'present' });
  const domesticKeys = ['availableQuantity', 'inventoryQuantity', 'reservedQuantity', 'reservedFCTransfer',
    'erpInboundWorking', 'erpInboundWaitShipped', 'inboundQuantity', 'defectiveQuantity', 'plQuantity', 'poQuantity',
    'purchaseQuantity'];
  const fbaKeys = Object.keys(expectedFba);
  const domesticTotals = Object.fromEntries(domesticKeys.map(key =>
    [key, metric(key === 'poQuantity' ? '5' : key === 'plQuantity' ? '0' : '2')]));
  const fbaTotals = Object.fromEntries(fbaKeys.map(key =>
    [key, metric(key === 'goodAvailable' ? null : key === 'available' ? '0' : '3')]));
  const data = {
    item: {
      sales: { state: 'available', totals },
      inventory: {
        dateScopeApplied: false, marketplaceScopeApplied: false, scopeReasonCode: 'noPeriodOrMarketplaceMapping',
        domestic: { source: 'mart.domestic_inventory_current', dataset: 'api_107', snapshot: 'current', state: 'available',
          asOf: '2024-01-31T00:00:00', rows: 3, unitState: 'single', unitReasonCode: null, unitVariants: 1,
          totals: domesticTotals, byCategory: [{ raw: cookie }] },
        fba: { source: 'mart.fba_inventory_current', dataset: 'api_107', snapshot: 'current', state: 'available',
          asOf: '2024-01-31T00:00:00', rows: 4, unitState: 'single', unitReasonCode: null, unitVariants: 1,
          totals: fbaTotals },
      },
    },
  };
  const value = await callTool('overview', dates, { ...auth, fetchImpl: async () => Response.json(data) });
  assert.deepEqual(value.totals, totals);
  assert.equal(value.state, 'available');
  assert.equal(value.inventory.dateScopeApplied, false);
  assert.equal(value.inventory.marketplaceScopeApplied, false);
  assert.equal(value.inventory.scopeReasonCode, 'noPeriodOrMarketplaceMapping');
  assert.deepEqual(value.inventory.domestic.totals, domesticTotals);
  assert.deepEqual(value.inventory.fba.totals, fbaTotals);
  assert.equal(value.inventory.domestic.state, 'available');
  assert.equal(value.inventory.domestic.unitState, 'single');
  assert.equal(value.inventory.domestic.totals.poQuantity.value, '5');
  assert.equal(value.inventory.domestic.totals.plQuantity.state, 'zero');
  assert.equal(value.inventory.domestic.totals.purchaseQuantity.value, '2');
  assert.equal(value.inventory.fba.totals.goodAvailable.value, null);
  assert.equal(value.inventory.fba.totals.goodAvailable.state, 'missing');
  assert.equal(value.inventory.fba.totals.available.value, '0');
  assert.equal(value.inventory.domestic.asOf, '2024-01-31T00:00:00');
  assert.equal(value.missingEvidence, true);
  assert.ok(!JSON.stringify(value).includes(cookie));
  assert.equal(value.inventory.domestic.byCategory, undefined);

  const mixed = await callTool('overview', dates, { ...auth, fetchImpl: async () => Response.json({
    item: {
      sales: { state: 'partial', totals },
      inventory: {
        ...data.item.inventory,
        domestic: { ...data.item.inventory.domestic, state: 'empty', asOf: null, rows: 0, unitState: null,
          unitReasonCode: null, unitVariants: 0, totals: null, byCategory: [] },
        fba: { ...data.item.inventory.fba, state: 'available', unitState: 'mixed', unitReasonCode: 'differingUnits',
          unitVariants: 2, totals: Object.fromEntries(fbaKeys.map(key => [key, { value: null, state: 'missing' }])) },
      },
    },
  }) });
  assert.equal(mixed.inventory.domestic.state, 'empty');
  assert.equal(mixed.inventory.domestic.unitState, null);
  assert.equal(mixed.inventory.domestic.rows, 0);
  assert.equal(mixed.inventory.domestic.totals, null);
  assert.equal(mixed.inventory.fba.state, 'available');
  assert.equal(mixed.inventory.fba.unitState, 'mixed');
  assert.equal(mixed.inventory.fba.unitReasonCode, 'differingUnits');
  assert.equal(mixed.inventory.fba.totals.available.state, 'missing');
  assert.equal(mixed.missingEvidence, true);
});

test('overview and reconciliation byUnit projections are allowlisted and capped', async () => {
  const domesticKeys = ['availableQuantity', 'inventoryQuantity', 'reservedQuantity', 'reservedFCTransfer',
    'erpInboundWorking', 'erpInboundWaitShipped', 'inboundQuantity', 'defectiveQuantity', 'plQuantity', 'poQuantity',
    'purchaseQuantity'];
  const domesticTotals = Object.fromEntries(domesticKeys.map(key => [key, { value: '0', state: 'zero' }]));
  const domesticById = Array.from({ length: 21 }, (_, i) => ({
    unit: i % 2 ? '套' : 'pcs', unitState: 'single', rows: i + 1,
    totals: { availableQuantity: { value: String(i), state: 'present', raw: cookie },
      extraBalance: { value: '9', state: 'present' } },
    raw: cookie,
  }));
  const overview = await callTool('overview', dates, { ...auth, fetchImpl: async () => Response.json({
    item: { sales: { state: 'available', totals }, inventory: {
      dateScopeApplied: false, marketplaceScopeApplied: false, scopeReasonCode: 'noPeriodOrMarketplaceMapping',
      domestic: { source: 'mart.domestic_inventory_current', dataset: 'api_107', snapshot: 'current', state: 'available',
        asOf: '2024-01-31T00:00:00', rows: 21, unitState: 'mixed', unitReasonCode: 'differingUnits', unitVariants: 2,
        totals: domesticTotals, byUnit: domesticById, byCategory: [] },
      fba: { source: 'mart.fba_inventory_current', dataset: 'api_107', snapshot: 'current', state: 'available',
        asOf: '2024-01-31T00:00:00', rows: 1, unitState: 'single', unitReasonCode: null, unitVariants: 1,
        totals: { available: { value: '2', state: 'present' } },
        byUnit: [{ unit: 'pcs', unitState: 'single', rows: 1,
          totals: { available: { value: '2', state: 'present', raw: cookie },
            extraBalance: { value: '9', state: 'present' } }, raw: cookie }] },
    } },
  }) });
  assert.equal(overview.truncated, true);
  assert.equal(overview.missingEvidence, true);
  assert.equal(overview.inventory.domestic.byUnit.length, 20);
  assert.deepEqual(overview.inventory.domestic.byUnit[0], {
    unit: 'pcs', unitState: 'single', rows: 1,
    totals: { availableQuantity: { value: '0', state: 'present' } },
  });
  assert.equal(overview.inventory.domestic.byUnit[1].unit, '套');
  assert.deepEqual(overview.inventory.fba.byUnit, [{
    unit: 'pcs', unitState: 'single', rows: 1,
    totals: { available: { value: '2', state: 'present' } },
  }]);
  assert.ok(!JSON.stringify(overview).includes(cookie));

  const quantity = {
    erpQuantity: '0', observedQuantity: '0', difference: '0', positiveGap: '0', excess: '0',
    orderedQuantity: '0', deliveredQuantity: '0', receivedQuantity: '0', undeliveredQuantity: '0',
    deliveredNotReceivedQuantity: '0', pendingShipment: null, shippedNotArrived: '0', arrivedNotReceived: null,
    unknownStage: '0', overReceived: '0', closedShortage: '0', closedOverReceived: null,
  };
  const byUnit = Array.from({ length: 21 }, (_, i) => ({
    unit: i % 2 ? '台' : 'pcs', unitState: 'single', stockKeys: 1, evidenceRows: 1, unmatchedKeys: 0,
    incompleteRows: 0, ...quantity, missingHeaderRows: 0, gaps: ['missingStatus'], raw: cookie,
  }));
  const summary = { ...quantity, stockKeys: 21, unmatchedKeys: 0, unmappedRows: 0, unknownStatusRows: 0,
    documentOnlyKeys: 0, documentOnlyRows: 0, evidenceRows: 1, missingHeaderRows: 0, incompleteRows: 0,
    cancelledRows: 0, unitState: 'single', unit: 'pcs', stockAt: '2024-01-31T00:00:00Z',
    evidenceAt: '2024-01-31T01:00:00Z', gaps: [], byUnit };
  const reconciliation = await callTool('inventory_reconciliation', { kind: 'domestic', groupBy: 'sku' }, { ...auth,
    fetchImpl: async () => Response.json({
      kind: 'domestic', groupBy: 'sku', coverage: 'observedOnly', total: 0, page: 1, pageSize: 25, summary, rows: [],
    }) });
  assert.equal(reconciliation.truncated, true);
  assert.equal(reconciliation.groupBy, 'sku');
  assert.equal(reconciliation.summary.byUnit.length, 20);
  assert.deepEqual(reconciliation.summary.byUnit[0], {
    unit: 'pcs', unitState: 'single', stockKeys: 1, evidenceRows: 1, unmatchedKeys: 0, incompleteRows: 0, ...quantity,
  });
  assert.equal(reconciliation.summary.byUnit[0].raw, undefined);
  assert.equal(reconciliation.summary.byUnit[0].gaps, undefined);
  assert.equal(reconciliation.summary.byUnit[0].missingHeaderRows, undefined);
  assert.ok(!JSON.stringify(reconciliation).includes(cookie));
});

test('inventory groupBy defaults to warehouse and sku mode preserves null warehouse rows', async () => {
  let request;
  const call = (name, args, data) => callTool(name, args, { ...auth, fetchImpl: async (url, init) => {
    request = { url, ...init };
    return Response.json(data);
  } });
  const row = { sourceAccount: 'test-1', warehouseId: '21', sku: 'A', unit: 'pcs', stockMissing: false,
    stockAt: '2024-01-31T00:00:00Z', evidenceAt: '2024-01-31T01:00:00Z',
    erpQuantity: '0', observedQuantity: '0', difference: '0', positiveGap: '0', excess: '0',
    evidenceRows: 1, missingHeaderRows: 0, incompleteRows: 0, cancelledRows: 0, unknownStatusRows: 0, gaps: [] };
  const summary = { ...row, stockKeys: 1, unmatchedKeys: 0, unmappedRows: 0, documentOnlyKeys: 0,
    documentOnlyRows: 0, unitState: 'single', unit: 'pcs', gaps: [], byUnit: [] };
  const omitted = await call('inventory_reconciliation', { kind: 'domestic' }, {
    kind: 'domestic', coverage: 'observedOnly', total: 1, page: 1, pageSize: 25, summary, rows: [row],
  });
  assert.equal(request.url, 'http://127.0.0.1:5080/api/inventory/reconciliation?kind=domestic&pageSize=25');
  assert.equal(omitted.groupBy, 'warehouse');

  const sku = await call('inventory_reconciliation', { kind: 'domestic', groupBy: 'sku' }, {
    kind: 'domestic', groupBy: 'sku', coverage: 'observedOnly', total: 1, page: 1, pageSize: 25,
    summary, rows: [{ ...row, warehouseId: null }],
  });
  assert.equal(request.url, 'http://127.0.0.1:5080/api/inventory/reconciliation?kind=domestic&groupBy=sku&pageSize=25');
  assert.equal(sku.groupBy, 'sku');
  assert.equal(sku.rows[0].warehouseId, null);

  await call('inventory_reconciliation', { kind: 'fba', warehouseId: '21', groupBy: 'warehouse' }, { rows: [] });
  assert.equal(request.url,
    'http://127.0.0.1:5080/api/inventory/reconciliation?kind=fba&warehouseId=21&groupBy=warehouse&pageSize=25');

  const evidenceOmitted = await call('inventory_evidence',
    { sourceAccount: 'test-1', warehouseId: '21', sku: 'A', kind: 'order' },
    { coverage: 'observedOnly', total: 0, page: 1, pageSize: 25, unmappedRows: 0, summary: null, rows: [] });
  assert.equal(request.url,
    'http://127.0.0.1:5080/api/inventory/evidence?sourceAccount=test-1&warehouseId=21&sku=A&kind=order&pageSize=25');
  assert.equal(evidenceOmitted.groupBy, 'warehouse');

  await call('inventory_evidence',
    { sourceAccount: 'test-1', warehouseId: '21', sku: 'A', kind: 'order', groupBy: 'warehouse' },
    { coverage: 'observedOnly', total: 0, page: 1, pageSize: 25, unmappedRows: 0, summary: null, rows: [] });
  assert.equal(request.url,
    'http://127.0.0.1:5080/api/inventory/evidence?sourceAccount=test-1&warehouseId=21&sku=A&kind=order&groupBy=warehouse&pageSize=25');

  const evidenceSku = await call('inventory_evidence',
    { sourceAccount: 'test-1', sku: 'A', kind: 'order', groupBy: 'sku', page: 2 }, {
      groupBy: 'sku', coverage: 'observedOnly', total: 2, page: 2, pageSize: 25, unmappedRows: 0, summary: null,
      rows: [
        { kind: 'order', documentCode: 'PO-1', lineId: '1', observedAt: '2024-01-30', warehouseId: null,
          detail: { orderedQuantity: '5', gaps: [] } },
        { kind: 'order', documentCode: 'PO-2', lineId: '2', observedAt: '2024-01-31', warehouseId: '21',
          detail: { orderedQuantity: '3', gaps: [] } },
      ],
    });
  assert.equal(request.url,
    'http://127.0.0.1:5080/api/inventory/evidence?sourceAccount=test-1&sku=A&kind=order&groupBy=sku&page=2&pageSize=25');
  assert.equal(evidenceSku.groupBy, 'sku');
  assert.equal(evidenceSku.rows[0].warehouseId, null);
  assert.equal(evidenceSku.rows[1].warehouseId, '21');
  assert.equal(evidenceSku.rows[0].detail.orderedQuantity, '5');
});
