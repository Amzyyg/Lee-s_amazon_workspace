import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadSnapshot } from './snapshot.mjs';
import { buildEvidence } from './metrics.mjs';
import { planCalls, requestsForStep } from './mcp-plan.mjs';
import { mergeRows } from './mcp-data.mjs';

const snapshot = await loadSnapshot();
const policy = { providerId: 'sellersprite', enabled: true, agents: ['category', 'product'],
  keyState: 'active', revision: 3, maxBillableCalls: 100, tools: ['category_search', 'category_report_detail',
    'category_trend', 'category_demand_report', 'asin_list', 'asin_detail', 'asin_review_list',
    'keyword_batch_info', 'keyword_trend'] };
const base = { snapshot, services: [policy], revision: 2 };
const category = { ...base, entry: 'category', draft: { market: 'UK', node: { id: '4224943031' },
  object: '园艺水管', depth: 'basic', topN: 200, months: 24 } };
const product = { ...base, entry: 'product', draft: { market: 'UK', object: '伸缩水管', depth: 'basic' } };
const cold = { market: 'US', node: { id: '12_34' }, object: 'test item', depth: 'basic' };
const response = (stepId, tool, data, args = {}) => ({ stepId, tool, data, observedAt: '2026-12-23',
  arguments: { marketplace: 'US', ...args } });

test('UK coverage only prices two cross-category pages and keeps deferred sets explicit', () => {
  assert.equal(planCalls(category).plannedCalls, 0);
  const plan = planCalls(product);
  assert.equal(plan.plannedCalls, 2);
  assert.equal(plan.steps.length, 1);
  assert.equal(plan.steps[0].stepId, 'supplement');
  assert.equal(plan.steps[0].policyRevision, 3);
  assert.deepEqual(plan.gaps.map(gap => gap.evidenceSet), ['childOrders', 'keywordEnrichment']);
  const calls = requestsForStep(plan.steps[0], snapshot);
  assert.deepEqual(calls.map(args => args.page.cursor), [0, 100]);
  const merged = mergeRows({ ...product, responses: calls.map(args =>
    response('supplement', 'asin_list', { dataMode: 'NEAR_30_DAYS', items: [] }, args)) });
  assert.equal(planCalls({ ...product, snapshot: merged }).plannedCalls, 0);
  assert.equal(snapshot.product.supplementPages, undefined);
});

test('disabled, forbidden and missing budgets generate gaps without calls', () => {
  for (const change of [{ enabled: false }, { agents: [] }, { tools: [] }, { keyState: 'missing' }, { maxBillableCalls: 0 }]) {
    const plan = planCalls({ ...product, services: [{ ...policy, ...change }] });
    assert.equal(plan.steps.length, 0);
    assert.ok(plan.gaps.some(gap => gap.evidenceSet === 'supplement' && gap.reason));
  }
});

test('unresolved paths require discovery and ambiguous paths require a selection', () => {
  const input = { ...category, draft: { market: 'US', object: 'test' } };
  const lookup = planCalls(input);
  assert.deepEqual(lookup.steps.map(step => step.tool), ['category_search']);
  const search = response('node', 'category_search', { items: [
    { categoryId: '12:34', name: 'first', nodePath: ['root', 'first'] },
    { categoryId: '12:56', name: 'second', nodePath: ['root', 'second'] },
  ] }, { keyword: 'test' });
  const ambiguous = planCalls({ ...input, search });
  assert.deepEqual(ambiguous.choices.map(option => option.value), ['12_34', '12_56']);
  assert.deepEqual(ambiguous.steps, []);
  search.data.items.pop();
  const resolved = planCalls({ ...input, search });
  assert.equal(resolved.categoryId, '12:34');
  assert.equal(resolved.plannedCalls, 24);
});

test('cold plans bound dependent batches, reject foreign rows and preserve documented zeroes', () => {
  const input = { ...product, draft: cold };
  const plan = planCalls(input);
  assert.equal(plan.plannedCalls, 12);
  const step = id => plan.steps.find(item => item.stepId === id);
  assert.deepEqual(requestsForStep(step('details'), snapshot), []);
  const rows = response('currentRanks', 'asin_list', { dataMode: 'NEAR_30_DAYS', page: { cursor: 0 }, items: [
    { asin: 'B000000001', parent: 'P000000001', monthlySales: 0, currency: 'USD' },
    { asin: 'B000000002', parent: 'P000000001', monthlySales: 10 },
  ] });
  const wrong = { ...rows, arguments: { marketplace: 'UK' }, data: { items: [{ asin: 'foreign' }] } };
  const ranked = mergeRows({ ...input, responses: [rows, wrong] });
  assert.equal(ranked.currency, 'USD');
  assert.equal(ranked.product.rankedRows.rows.length, 2);
  assert.equal(ranked.product.families.rows.length, 1);
  assert.deepEqual(requestsForStep(step('details'), ranked)[0].asins, ['B000000001']);
  const merged = mergeRows({ ...input, snapshot: ranked, responses: [
    response('details', 'asin_detail', { items: [
      { asin: 'B000000001', parentAsin: 'P000000001', variationList: [{ asin: 'B000000001', attribute: 'Size: 10 ft' }] },
      { asin: 'foreign', marketplace: 'UK' },
    ] }),
    response('variants', 'asin_list', { items: [{ asin: 'B000000001', amzUnit: 0 }] }),
    response('reviews', 'asin_review_list', { asin: 'B000000001', reviews: [{ reviewId: 'one', star: 2 }] }),
    response('demand', 'keyword_batch_info', { month: '202611', items: [{ keyword: 'test', purchaseRate: 0.1 }] }),
  ] });
  assert.equal(merged.product.details.rows.length, 1);
  assert.equal(merged.product.variants.rows[0].purchaseSignalUnits, 0);
  assert.equal(merged.product.variants.rows[0].priceGbp, null);
  assert.equal(merged.product.families.rows[0].repLength, 10);
  assert.equal(merged.product.keywords.rows[0].purchaseRate, 10);
  assert.equal(merged.product.reviews.rows[0].childAsin, null);
  assert.equal(merged.product.childOrders.rows.length, 0);
  assert.equal(ranked.product.details.rows.length, 0);
  assert.equal(buildEvidence(merged, 'product').find(item => item.id === 'product.sample.representative-units').value, 0);
});

test('category reports, price, demand and keyword series retain sources, dates and gaps', () => {
  const input = { ...category, draft: cold };
  const merged = mergeRows({ ...input, responses: [
    response('marketTotals', 'category_report_detail', { dataRange: 'LAST_24_MONTHS', periodEnd: '2026-11-30',
      monthlyList: [{ statMonth: 202611, totalSales: 4, top10BrandCrn: 0.25 }] }),
    response('priceBands', 'category_trend', { metrics: [{ metric: 'price', buckets: [{ key: '10-20', products: 5 }] }] }),
    response('demand', 'category_demand_report', { popularKeywordItems: [{ keyword: 'test', searchVolume: 12 }] }),
    response('keywords', 'keyword_trend', { keyword: 'test', series: {
      searchVolume: [{ date: '2026-11', value: 0 }], purchaseVolume: [{ date: '2026-10', value: 1 }] } }),
  ] });
  const data = merged.category;
  assert.equal(data.marketTotals.rows[0].brandCr10, 25);
  assert.equal(data.marketTotals.windowEnd, '2026-11-30');
  assert.equal(data.priceBands.rows[0].upperGbp, 20);
  assert.equal(data.demand.rows[0].purchases, null);
  assert.equal(data.keywords.rows[0].searches, 0);
  assert.equal(data.keywords.rows[0].purchases, null);
  assert.equal(data.keywords.rows[1].searches, null);
  for (const set of Object.values(data)) {
    for (const row of set.rows) assert.equal(set.sources[row.sourceIndex], row.sourceFile);
  }
  const history = planCalls(input).steps.find(step => step.stepId === 'historicalRanks');
  assert.equal(requestsForStep(history, merged).length, 8);
  assert.equal(buildEvidence(merged, 'category').find(item => item.id === 'category.market.month.2026-11.units').value, 4);
});
