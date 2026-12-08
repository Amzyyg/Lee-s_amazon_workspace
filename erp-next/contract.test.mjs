import assert from 'node:assert/strict'
import { parseAds, parseOptions, parseOverview, metric } from './contract.js'
import { decode, encode, range, validate } from './overview-query.js'

const query = { preset: 'last30', startDate: '2026-03-01', endDate: '2026-03-30', includeToday: false, displayCurrency: 'CNY', siteIds: [] }
const zero = { state: 'zero', value: '0.00' }
const known = { state: 'present', value: '123.40' }
const unknown = { state: 'unknown', value: null }
const stock = (source) => ({ source, state: 'available', asOf: '2026-03-31T00:00:00Z', unitState: 'single', totals: { available: zero } })
const base = {
  source: 'overview', completeness: 'partial', coverage: { coveredDays: 28, expectedDays: 30, missingDates: ['2026-03-03'] }, queryEcho: query,
  item: { sales: { source: 'salesAnalysis', sourceId: '072', dimension: 'asin', state: 'partial', totals: [{ currency: 'CNY', metrics: { sales: known, netProfit: unknown, units: zero } }], trend: [{ currency: 'CNY', points: [{ date: '2026-03-01', metrics: { sales: known } }] }] }, inventory: { fba: stock('mart.fba_inventory_current'), domestic: stock('mart.domestic_inventory_current') } },
  conversion: { requested: 'CNY', applied: 'CNY' },
}
const copy = (value) => structuredClone(value)
assert.equal(parseOverview(base, query).sales.state, 'partial')
assert.equal(metric(base.item.sales.totals[0].metrics, 'units'), '0.00')
assert.equal(metric(base.item.sales.totals[0].metrics, 'netProfit'), null)
assert.throws(() => parseOverview({ ...base, queryEcho: { ...query, siteIds: ['wrong'] } }, query), /queryEcho/)
assert.throws(() => parseOverview({ ...base, item: { ...base.item, sales: { ...base.item.sales, sourceId: 'wrong' } } }, query), /销售来源/)
const invalidZero = copy(base); invalidZero.item.sales.totals[0].metrics.units.value = '1.00'; assert.throws(() => parseOverview(invalidZero, query), /零值/)
const invalidUnknown = copy(base); invalidUnknown.item.sales.totals[0].metrics.netProfit.value = '0.00'; assert.throws(() => parseOverview(invalidUnknown, query), /未知/)
const invalidFx = copy(base); invalidFx.item.sales.totals[0].currency = 'EUR'; assert.throws(() => parseOverview(invalidFx, query), /币种/)
assert.deepEqual(parseOptions({ sites: { state: 'available', options: [{ id: 'm1', label: 'DE' }] } }).sites, [{ id: 'm1', label: 'DE' }])
const adScope = { displayCurrency: 'CNY', adType: 'all', campaignState: 'all', targetingMode: 'all', preset: 'last30', startDate: query.startDate, endDate: query.endDate, shopIds: [], siteIds: [], campaignText: '', campaignIds: [], portfolioIds: [], ownerIds: [], asinText: '', skuText: '', comparisonEnabled: false }
const ad = { source: 'ads', completeness: 'complete', queryEcho: adScope, item: { totals: [{ currency: 'CNY', metrics: { cost: known, acos: { state: 'present', value: '0.114' } } }], trend: [{ currency: 'CNY', points: [{ date: '2026-03-01', metrics: { cost: zero } }] }] }, conversion: { applied: 'CNY' } }
assert.equal(parseAds(ad, adScope).trend[0].points[0].metrics.cost.value, '0.00')
assert.throws(() => parseAds({ ...ad, queryEcho: { ...adScope, adType: 'SP' } }, adScope), /queryEcho/)
const empty = copy(base)
empty.item.sales.state = 'empty'
delete empty.item.sales.totals
delete empty.item.sales.trend
empty.item.inventory.fba.state = 'empty'
empty.item.inventory.fba.totals = null
assert.equal(parseOverview(empty, query).totals.length, 0)
const badTotals = copy(empty)
badTotals.item.sales.totals = 'invalid'
assert.throws(() => parseOverview(badTotals, query), /列表/)
const multi = { ...query, siteIds: ['49', '50'], displayCurrency: 'EUR' }
assert.deepEqual(decode(encode(multi)), multi)
assert.deepEqual(decode('sites=49,49,50&cur=GBP').siteIds, ['49', '50'])
assert.deepEqual(range('monthToDate', false, '2026-04-01'), { startDate: '2026-03-01', endDate: '2026-03-31' })
assert.deepEqual(range('lastMonth', true, '2026-03-15'), { startDate: '2026-02-01', endDate: '2026-02-28' })
assert.match(validate({ ...query, startDate: '2026-02-30' }), /有效/)
assert.match(validate({ ...query, siteIds: Array.from({ length: 101 }, (_, i) => String(i)) }), /100/)
const categories = copy(base)
categories.item.inventory.fba.byCategory = [{ key: 'none', kind: 'unclassified', unitState: 'single', metrics: { available: zero } }]
assert.equal(parseOverview(categories, query).inventory.fba.byCategory[0].metrics.available.value, '0.00')
categories.item.inventory.fba.byCategory[0].metrics.available = { state: 'unknown', value: '0' }
assert.throws(() => parseOverview(categories, query), /未知/)
console.log('contract: 21 scoped assertions passed (synthetic data; no network)')
