import test from 'node:test';
import assert from 'node:assert/strict';
import { combine, listDatasets, readDataset } from './catalog.mjs';

const auth = { cookie: 'yfn_admin_session=' + 'a'.repeat(64), localKey: 'synthetic-transport-key' };
const sourceAccount = 'sample';
const scopeId = 'AB09'.repeat(16);
const publishedAt = '2024-02-01T04:30:00Z';
const period = { startDate: '2024-01-31', endDate: '2024-02-01' };
const warehouse = { productId: '23', warehouseId: '21', warehouseType: 'FBA', unit: 'pcs' };
const variants = [
  {
    id: 'domestic_inventory_daily', route: '/api/inventory/domestic/history', classification: 'domestic',
    view: 'mart.domestic_inventory_daily', filter: { productId: '23', warehouseId: '21' },
    row: { ...warehouse, warehouseType: 'SELF', warehouseCountry: 'CN', availableQuantity: '0',
      inboundQuantity: '1.50', reservedQuantity: '2', reservedFcTransfer: null, erpInboundWorking: '3',
      erpInboundWaitShipped: '4', inventoryQuantity: '9', defectiveQuantity: '1', poQuantity: '5',
      purchaseQuantity: '6', plQuantity: '7' },
    measures: 'availableQuantity inboundQuantity reservedQuantity reservedFcTransfer erpInboundWorking erpInboundWaitShipped inventoryQuantity defectiveQuantity poQuantity purchaseQuantity plQuantity',
  },
  {
    id: 'fba_inventory_age_daily', route: '/api/inventory/fba/age-history', classification: 'fba',
    view: 'mart.fba_inventory_age_daily', filter: { warehouseId: '21' },
    row: { ...warehouse, region: 'UK', available: '0', inbound: '1', reserved: '2', fcTransfer: '3',
      erpAwaitingOut: '4', erpAwaitingShipment: '5', onHand: '6', unsellable: '7', erpInboundShipped: '8',
      erpInboundReceiving: '9', fcProcessing: '10', customerOrders: '11', goodAvailable: '12',
      age030: '0', age3160: '1', age6190: '2', age91180: '3', ageOver180: null },
    measures: 'available inbound reserved fcTransfer erpAwaitingOut erpAwaitingShipment onHand unsellable erpInboundShipped erpInboundReceiving fcProcessing customerOrders goodAvailable age030 age3160 age6190 age91180 ageOver180',
  },
  {
    id: 'buyer_voice_daily', route: '/api/product-reviews/voc/history', classification: 'voc',
    view: 'mart.buyer_voice_daily', filter: { marketId: '3' },
    row: { marketId: '3', marketName: 'UK', pcxHealth: 'Good', lastUpdateDay: '2024-01-30',
      mostCommonReturnReasonBucket: 'SIZE', ncxRate: '3.2500', ncxCount: '0', orderCount: '12',
      mostCommonReturnReasonBucketCount: '1', mostCommonReturnReasonBucketPercent: null },
    measures: 'ncxRate ncxCount orderCount mostCommonReturnReasonBucketCount mostCommonReturnReasonBucketPercent',
  },
];

function envelope(params, view, rows, extra = {}) {
  const { page = 1, pageSize = 50 } = params;
  return {
    rows, page, pageSize, total: rows.length, count: rows.length, source: view,
    grain: 'One retained source row per publication and Shanghai day.',
    queryEcho: { ...params, page, pageSize }, completeness: 'complete',
    asOf: publishedAt, lastPublishedAt: publishedAt, warnings: [], unavailableReason: null,
    totals: null, comparison: null, currency: null, ...extra,
  };
}

function coverageDay(snapshotDay, status, rowCount, timestamp = null) {
  return { snapshotDay, status, rowCount, publishedAt: timestamp };
}

function read(id, params, fetchImpl, signal) {
  return readDataset({ id, version: 1, params }, { ...auth, fetchImpl, signal });
}

for (const variant of variants) {
  test(`${variant.id} discovers and reuses an exact scope with authenticated, allowlisted snapshot reads`, async () => {
    const requestLog = [];
    const signal = new AbortController().signal;
    const scopeParams = { mode: 'scopes', sourceAccount, page: 1, pageSize: 25 };
    const scope = {
      scopeId, sourceAccount, classification: variant.classification, hasUnclassifiedPublications: false,
      warehouseIds: variant.filter.warehouseId ? ['21'] : [], marketIds: variant.filter.marketId ? ['3'] : [],
    };
    const scopeFixture = envelope(scopeParams, 'mart.daily_snapshot_publication', [{ ...scope, scopeKey: 'private-scope' }], {
      grain: 'One collection request scope for the selected account.', coverage: null, asOf: null, lastPublishedAt: null,
    });
    const mock = fixture => async (href, request) => {
      requestLog.push({ href, request });
      return Response.json(fixture);
    };
    const discovered = await read(variant.id, scopeParams, mock(scopeFixture), signal);
    assert.deepEqual(discovered.data.rows, [scope]);
    assert.equal(discovered.data.missingEvidence, false);
    assert.equal(discovered.data.truncated, false);
    const rowParams = { mode: 'rows', sourceAccount, scopeId: discovered.data.rows[0].scopeId,
      ...period, sku: 'A/B', ...variant.filter };
    const identity = { sourceAccount, scopeId, sku: 'A/B', msku: 'merchant-sku', asin: 'B012345678', fnsku: 'F123456789' };
    const rows = [
      { ...identity, snapshotDay: '2024-02-01', publishedAt, ...variant.row },
      { ...identity, snapshotDay: '2024-01-31', publishedAt: '2024-01-31T04:30:00Z', ...variant.row,
        ...(variant.classification === 'voc' && { mostCommonReturnReasonBucketPercent: '62.50' }) },
    ];
    const coverage = [
      coverageDay(rows[1].snapshotDay, 'published', 6, rows[1].publishedAt),
      coverageDay(rows[0].snapshotDay, 'published', 8, rows[0].publishedAt),
    ];
    const fixture = envelope(rowParams, variant.view, rows.map(row => ({
      ...row, batchId: 7, scopeKey: 'private-scope', customerComments: 'private-text', raw: auth.localKey,
    })), { coverage });
    const result = await read(variant.id, rowParams, mock(fixture), signal);
    assert.deepEqual(result.dataset, { id: variant.id, version: 1 });
    assert.deepEqual(result.data.rows, rows);
    assert.deepEqual(result.data.coverage, coverage);
    assert.equal(result.data.total, 2);
    assert.equal(result.data.pageSize, 50);
    assert.equal(result.data.truncated, false);
    assert.equal(result.data.missingEvidence, true);
    assert.equal(result.data.asOf, publishedAt);
    assert.equal(Object.hasOwn(result.data, 'totals'), false);
    assert.equal(requestLog.length, 2);
    for (const [index, { href, request }] of requestLog.entries()) {
      assert.equal(href, `http://127.0.0.1:5080${variant.route}`);
      assert.equal(request.method, 'POST');
      assert.equal(request.redirect, 'error');
      assert.equal(request.signal, signal);
      assert.equal(request.headers.Cookie, auth.cookie);
      assert.equal(request.headers['X-Yfn-Local-Key'], auth.localKey);
      assert.equal(request.headers['Content-Type'], 'application/json');
      assert.deepEqual(JSON.parse(request.body), index === 0 ? scopeParams : rowParams);
    }

    const definition = listDatasets().find(entry => entry.id === variant.id && entry.version === 1);
    const numeric = ['count', 'total', 'page', 'pageSize', 'coverage[].rowCount',
      ...variant.measures.split(' ').map(name => `rows[].${name}`)];
    for (const id of numeric) {
      assert.equal(definition.fields.find(field => field.id === id)?.summable, false, id);
      assert.throws(() => combine({ result, field: id, operation: 'sum' }), { code: 'NON_SUMMABLE_FIELD' });
    }
  });
}

test('coverage distinguishes published zero, absent and unclassified days from a filter miss', async () => {
  const { id, view } = variants[0];
  const params = { mode: 'rows', sourceAccount, scopeId, startDate: '2024-01-29', endDate: '2024-02-01', sku: 'unmatched' };
  const coverage = [
    coverageDay('2024-01-29', 'published', 0, '2024-01-29T04:30:00Z'),
    coverageDay('2024-01-30', 'absent', null),
    coverageDay('2024-01-31', 'unclassified', null),
    coverageDay('2024-02-01', 'published', 12, publishedAt),
  ];
  const warnings = ['Inventory publication class could not be established for every day.'];
  const response = envelope(params, view, [], { coverage, warnings, completeness: 'partial' });
  const { data } = await read(id, params, async () => Response.json(response));
  assert.deepEqual(data.rows, []);
  assert.equal(data.total, 0);
  assert.deepEqual(data.coverage, coverage);
  assert.deepEqual(data.warnings, warnings);
  assert.equal(data.completeness, 'partial');
  assert.equal(data.missingEvidence, true);
  assert.equal(data.truncated, false);
});

test('history projection clips oversized pages and strings while preserving coverage and later-page truncation', async () => {
  const { id, view } = variants[1];
  const params = { mode: 'rows', sourceAccount, scopeId, ...period, pageSize: 25 };
  const coverage = [coverageDay('2024-01-31', 'published', 0, '2024-01-31T04:30:00Z'),
    coverageDay('2024-02-01', 'published', 26, publishedAt)];
  const rows = Array.from({ length: 26 }, (_, index) => ({
    snapshotDay: '2024-02-01', publishedAt, sourceAccount, scopeId, sku: `${index}-${'X'.repeat(220)}`,
  }));
  const first = await read(id, params, async () => Response.json(envelope(params, view, rows, { coverage })));
  assert.equal(first.data.truncated, true);
  assert.equal(first.data.rows.length, 25);
  assert.equal(first.data.rows[0].sku, rows[0].sku.slice(0, 200));
  assert.equal(first.data.total, 26);
  assert.deepEqual(first.data.coverage, coverage);
  assert.throws(() => combine({ result: first, field: 'rows[].age030', operation: 'sum' }), { code: 'TRUNCATED_RESULT' });

  const nextParams = { ...params, page: 2 };
  const last = await read(id, nextParams, async () => Response.json(envelope(nextParams, view, [
    { ...rows[25], sku: 'last-row' },
  ], { coverage, total: 26, count: 26 })));
  assert.equal(last.data.page, 2);
  assert.equal(last.data.rows[0].sku, 'last-row');
  assert.equal(last.data.truncated, true);
});

test('history validation accepts 31 inclusive days through Shanghai today and rejects invalid input before fetch', async t => {
  t.mock.method(Date, 'now', () => Date.parse('2024-02-29T16:00:00Z'));
  const base = { mode: 'rows', sourceAccount, scopeId, startDate: '2024-01-31', endDate: '2024-03-01' };
  const scopes = { mode: 'scopes', sourceAccount };
  for (const { id, view, filter } of variants) {
    let fetched = 0;
    const fetchImpl = async () => {
      fetched++;
      return Response.json(envelope(base, view, [], { coverage: [] }));
    };
    await read(id, { ...base, ...filter, page: 100000, pageSize: 100 }, fetchImpl);
    await read(id, { ...base, startDate: '2024-02-29', endDate: '2024-02-29', pageSize: 50 }, fetchImpl);
    assert.equal(fetched, 2);

    const invalid = [
      { ...base, startDate: '2024-01-30' }, { ...base, endDate: '2024-03-02' },
      { ...base, endDate: '2024-02-30' }, { ...base, startDate: '2024-1-31' },
      { ...base, startDate: '2024-03-01', endDate: '2024-02-29' }, { ...base, endDate: null },
      { ...base, scopeId: '' }, { ...base, scopeId: null }, { ...base, sku: ' ' },
      { ...base, page: 0 }, { ...base, page: 100001 }, { ...base, pageSize: 200 },
      { ...base, pageSize: '25' }, { ...base, sourceAccount: '   ' }, { ...base, mode: 'unknown' },
      { ...base, scopeKey: 'not-an-accepted-parameter' },
      { ...scopes, scopeId }, { ...scopes, startDate: base.startDate }, { ...scopes, asin: 'B012345678' },
      id === 'buyer_voice_daily' ? { ...base, warehouseId: '21' } : { ...base, marketId: '3' },
    ];
    for (const invalidParams of invalid) {
      await assert.rejects(read(id, invalidParams, fetchImpl), { code: 'INVALID_PARAMS' }, JSON.stringify(invalidParams));
    }
    assert.equal(fetched, 2, id);
  }
});
