// Offline synthetic checks for the analytics group: pure contracts + DOM-host wiring. No network, no browser.
import assert from 'node:assert/strict'
import { createPages } from './index.js'
import { decodeSales, encodeSales, parseSales, salesIssues, cellFlag } from './sales.js'
import { decodeAnomalies, parseAnomalies, emptyKind, normalizeAsin } from './anomalies.js'
import { decodeOps, MODULES } from './operations.js'
import { mergeBundles, checkDrEcho, decodeDrUrl, encodeDrUrl } from './daily-review.js'
import { checkBdEcho, shopKey } from './diagnostics.js'
import { rankMovers, movementIndex, baselineCandidates, sameRankIdentity, movementCell } from './top100.js'
import { exportRange, exportQueryRanges, matrixRows, buildExportSheet, planPages } from './rank-export.js'

// ---- pure contracts
const sales = decodeSales('sales.preset=last30&sales.cur=EUR&sales.sites=a&sales.sites=b&sales.page=2&sales.size=100')
assert.equal(sales.displayCurrency, 'EUR')
assert.deepEqual(sales.siteIds, ['a', 'b'])
assert.equal(sales.page, 2)
assert.equal(sales.pageSize, 100)
const encoded = encodeSales(sales)
assert.equal(encoded.cur, 'EUR')
assert.deepEqual(encoded.sites, ['a', 'b'])
assert.deepEqual(salesIssues({ ...decodeSales(''), startDate: '2026-01-05', endDate: '2026-01-01' }), ['起始日期不能晚于结束日期'])
const query = { ...decodeSales(''), page: 1, pageSize: 50 }
const identity = { sourceId: 'salesAnalysis/page', shopId: 's', siteId: 'uk', marketId: 'm', asin: 'B01', sku: null, owner: null, currency: 'CNY' }
const list = { source: 'salesAnalysis/page', completeness: 'complete', asOf: null, coverage: null, warnings: [], rows: [{ identity, metrics: { sales: { state: 'present', value: '12.5' }, units: { state: 'zero', value: '0' } }, comparison: null }], count: 1, page: 1, pageSize: 50, totals: [], comparison: null, queryEcho: query, sourceCoverage: null, conversion: { requested: 'CNY', applied: 'CNY', rateAsOf: null, rateSource: null, unavailableReason: null } }
assert.equal(parseSales(list, query).rows[0].metrics.units.state, 'zero')
assert.throws(() => parseSales({ ...list, source: 'productAnalyzeMultiIndex/page' }, query), /来源不符/)
assert.throws(() => parseSales({ ...list, conversion: { applied: 'USD' } }, query), /币种/)
assert.equal(cellFlag('netProfit', { state: 'present', value: '-1' }).severity, 'severe')
assert.equal(cellFlag('acos', { state: 'present', value: '0.4' }), null)

assert.equal(normalizeAsin(' b0abc '), 'B0ABC')
assert.equal(decodeAnomalies('an.tab=profit&an.region=UK&an.asin=b0').section, 'profit')
const anomalyQuery = decodeAnomalies('an.tab=turnover')
const row = { key: 'k1', kind: 'asin', sourceAccount: 'acct', region: 'UK', asin: 'B01', title: null, imageUrl: null, campaign: null, ruleCodes: ['slowStock'], periodDays: null, currency: 'GBP', available: '5', weightedDailyUnits: '1', sellableDays: '5', sellableDaysState: 'finite', zeroSalesDays: 0, dailySales: [], metrics: Object.fromEntries(['impressions', 'clicks', 'ctr', 'adOrders', 'cvr', 'adSpend', 'cpa', 'sales', 'netProfit', 'netMargin', 'tacos'].map(key => [key, null])), previousNetMargin: null, coverage: { state: 'complete', missingDates: [], reasonCodes: [] } }
const anomaly = { queryEcho: anomalyQuery, businessDate: '2026-01-10', endDate: '2026-01-10', stockAsOf: null, windows: { d7: { start: '2026-01-04', end: '2026-01-10' }, d14: { start: '2025-12-28', end: '2026-01-10' } }, total: 1, completeness: 'complete', quality: { assessedCount: 1, unassessableCount: 0, reasons: [] }, warnings: [], rows: [row] }
assert.equal(parseAnomalies(anomaly, anomalyQuery).rows.length, 1)
assert.throws(() => parseAnomalies({ ...anomaly, queryEcho: { ...anomalyQuery, region: 'EU' } }, anomalyQuery), /回显/)
assert.equal(emptyKind({ ...anomaly, rows: [], total: 3 }), 'pageBeyond')

assert.deepEqual(decodeOps('ops.project=p1&ops.site=DE&ops.module=top100&ops.weeks=13'), { projectId: 'p1', siteCode: 'DE', moduleKey: 'top100', weeks: 13 })
for (const key of ['marketTraffic', 'top100', 'keywordMonitoring', 'competitorMonitoring']) assert.ok(MODULES.some(([value]) => value === key))

const asinResponse = { nodes: [{ id: 'S0', lane: 'sales', title: '销售', state: 'clear', parents: [], tableIds: ['t1'], operands: [], action: null, detail: '' }, { id: 'A1', lane: 'advertising', title: '广告', state: 'notLoaded', parents: ['S0'], tableIds: [], operands: [], action: null, detail: '' }], tables: [{ id: 't1', title: '证据', grain: 'asin', columns: [], rows: [], note: '' }] }
const graph = mergeBundles([{ level: 'asin', response: asinResponse }, { level: 'campaign', response: { nodes: [{ id: 'A1', lane: 'advertising', title: '广告', state: 'triggered', parents: ['S0'], tableIds: [], operands: [], action: null, detail: '' }], tables: [] } }])
assert.equal(graph.byId.get('A1').node.state, 'triggered')
assert.equal(graph.lanes.sales.length, 1)
assert.throws(() => checkDrEcho({ queryEcho: { route: 'screening', sourceAccount: 'other', marketId: 'm', displayCurrency: 'original', endDate: '2026-01-01' } }, { sourceAccount: 'acct', marketId: 'm', endDate: '2026-01-01', displayCurrency: 'original' }, 'screening'), /店铺/)
assert.throws(() => checkBdEcho({ queryEcho: { route: 'dashboard', sourceAccount: 'x', marketId: 'y', displayCurrency: 'original', endDate: '2026-01-01' } }, { sourceAccount: 'acct', marketId: 'm', endDate: null, displayCurrency: 'original' }, 'dashboard'), /店铺/)
assert.equal(shopKey({ sourceAccount: 'a', marketId: 'b' }), 'a\u001fb')

// ---- daily-review URL codec (workspace state must survive a deep link)
const drUrl = 'dr.acct=acct&dr.mkt=m&dr.end=2026-01-09&dr.cur=EUR&dr.asin=b01&dr.node=A1&dr.ad=sp&dr.camp=C1&dr.grp=G1&dr.fam=keyword&dr.tgt=T1'
const drState = decodeDrUrl(drUrl)
assert.deepEqual({ node: drState.node, ad: drState.ad, camp: drState.camp, grp: drState.grp, fam: drState.fam, tgt: drState.tgt }, { node: 'A1', ad: 'sp', camp: 'C1', grp: 'G1', fam: 'keyword', tgt: 'T1' })
const drEncoded = encodeDrUrl({ ...drState, cur: 'EUR' })
assert.equal(drEncoded.cur, 'EUR')
assert.equal(drEncoded.node, 'A1')
assert.equal(drEncoded.tgt, 'T1')

// ---- Top100 compare contracts
const todayProducts = [
  { asin: 'B000000001', parentAsin: null, minorCategoryRank: 5, position: 1, imageUrl: 'x', brand: 'A' },
  { asin: 'B000000002', parentAsin: null, minorCategoryRank: null, position: 2, imageUrl: null, brand: null },
  { asin: 'B000000003', parentAsin: null, minorCategoryRank: 12, position: 3, imageUrl: null, brand: null },
]
const priorProducts = [
  { asin: 'B000000001', parentAsin: null, minorCategoryRank: 8, position: 1, imageUrl: null, brand: null },
  { asin: 'B000000002', parentAsin: null, minorCategoryRank: 30, position: 2, imageUrl: null, brand: null },
]
const moves = movementIndex(todayProducts, priorProducts)
assert.equal(moves.get('B000000001').kind, 'up')
assert.equal(moves.get('B000000001').delta, 3)
assert.equal(moves.get('B000000002').kind, 'unknown')
assert.equal(moves.get('B000000003').kind, 'new')
assert.equal(movementCell(moves.get('B000000001'), null, true).text, '↑3')
const movers = rankMovers(todayProducts, priorProducts)
assert.equal(movers.rises.length, 2)
assert.equal(movers.rises[0].asin, 'B000000003')
assert.equal(movers.rises[0].delta, 89)
assert.equal(movers.rises[1].asin, 'B000000001')
assert.equal(movers.falls.length, 0)
const listSnapshot = { snapshotId: 's2', businessDate: '2026-01-09', categoryConfigId: 'cfg', categoryNodeIdAtCollection: 'N1', providerId: 'sellersprite', interfaceId: 'if1', rankKind: 'bestSellers', completeness: 'complete', publishedAt: '2026-01-09T10:00:00Z', productCount: 100 }
const detailSnapshot = { snapshotId: 's1', businessDate: '2026-01-10', configId: 'cfg', categoryNodeId: 'N1', providerId: 'sellersprite', interfaceId: 'if1', rankKind: 'bestSellers', completeness: 'complete', productCount: 100, products: new Array(100) }
assert.equal(sameRankIdentity(listSnapshot, detailSnapshot), true)
assert.equal(sameRankIdentity({ ...listSnapshot, providerId: 'sorftime-legacy' }, detailSnapshot), false)
assert.equal(baselineCandidates([listSnapshot], detailSnapshot, '2026-01-09').length, 1)
assert.equal(baselineCandidates([{ ...listSnapshot, completeness: 'partial' }], detailSnapshot, '2026-01-09').length, 0)

// ---- keyword export contracts (grouped sheet + pagination)
assert.deepEqual(exportRange('7d', { businessDate: '2026-01-10' }), { from: '2026-01-04', to: '2026-01-10' })
assert.deepEqual(exportRange('lastMonth', { businessDate: '2026-03-15' }), { from: '2026-02-01', to: '2026-02-28' })
assert.deepEqual(exportRange('current', { from: '2026-01-01', to: '2026-01-05' }), { from: '2026-01-01', to: '2026-01-05' })
assert.equal(exportQueryRanges('2026-02-01', '2026-03-03').length, 2)
const matrix = {
  projectId: 'p1', siteCode: 'UK', keyword: 'kw', position: 'or', providerId: 'sorftime-legacy', asins: ['B01', 'B02'],
  dates: ['2026-01-01', '2026-01-02'], range: { from: '2026-01-01', to: '2026-01-02' },
  rows: [{ asin: 'B01', date: '2026-01-01', page: 1, pageRank: 4 }, { asin: 'B01', date: '2026-01-02', page: 1, pageRank: 2 }],
  naturalFailures: [{ asin: 'B02', date: '2026-01-01', reason: 'blocked' }], productImages: [{ asin: 'B01', imageUrl: 'i1' }],
}
const exportRows = matrixRows(matrix, matrix.dates)
assert.equal(exportRows[0].cells[0].label, 'P1-4')
assert.equal(exportRows[0].cells[1].trend, 'up')
assert.equal(exportRows[1].cells[0].failed, true)
const sheet = buildExportSheet({ projectId: 'p1', siteCode: 'UK', projectName: 'P', position: 'or', providerId: 'sorftime-legacy', keywords: ['kw'], asins: ['B01', 'B02'], from: '2026-01-01', to: '2026-01-02', businessDate: '2026-01-02', matrices: [matrix], pairs: null })
assert.equal(sheet.groups.length, 1)
assert.equal(sheet.groups[0].rows.length, 2)
assert.equal(planPages(sheet).length, 1)
const manyGroups = Array.from({ length: 6 }, (_, index) => ({ keyword: `kw${index}`, rows: Array.from({ length: 100 }, (_, row) => ({ asin: `B${row}`, imageUrl: null, cells: [] })) }))
const manyPages = planPages({ dates: new Array(10).fill('2026-01-01'), groups: manyGroups })
assert.ok(manyPages.length > 1)
assert.equal(manyPages.reduce((total, page) => total + page.blocks.reduce((sum, block) => sum + block.rows.length, 0), 0), 600)
assert.throws(() => buildExportSheet({ projectId: 'p1', siteCode: 'DE', projectName: 'P', position: 'or', keywords: ['kw'], asins: ['B01'], from: '2026-01-01', to: '2026-01-02', matrices: [matrix] }), /不一致/)

// ---- DOM host
class HostNode {
  constructor(tag) { this.tagName = tag; this.children = []; this.listeners = {}; this.style = {}; this.attributes = {}; this.value = ''; this.textContent = ''; this.className = ''; this.checked = false }
  append(...items) { this.children.push(...items) }
  replaceChildren(...items) { this.children = items }
  addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback) }
  setAttribute(name, value) { this.attributes[name] = value }
  get options() { return this.children }
  get selectedOptions() { return this.options.filter(option => option.selected) }
  remove() { this.removed = true }
  showModal() { this.open = true }
  close() { this.open = false; this.emit('close') }
  focus() {}
  click() { this.emit('click') }
  emit(name) { for (const callback of this.listeners[name] || []) callback({ target: this, preventDefault() {}, stopPropagation() {} }) }
}
const old = { document: globalThis.document, Node: globalThis.Node, location: globalThis.location, history: globalThis.history }
const body = new HostNode('body')
globalThis.Node = HostNode
globalThis.document = { body, activeElement: null, visibilityState: 'visible', createElement: tag => new HostNode(tag), createElementNS: (_, tag) => new HostNode(tag) }
globalThis.location = { pathname: '/', search: '', hash: '#sales' }
const setUrl = (_, __, url) => { const parsed = new URL(url, 'http://localhost'); Object.assign(globalThis.location, { pathname: parsed.pathname, search: parsed.search, hash: parsed.hash }) }
globalThis.history = { pushState: setUrl, replaceState: setUrl }
const queryOf = path => Object.fromEntries(new URL(path, 'http://localhost').searchParams.entries())
const drEcho = { sourceAccount: 'acct', marketId: 'm', endDate: '2026-01-10', displayCurrency: 'original', asin: 'B01' }
const drShop = { sourceAccount: 'acct', marketId: 'm', label: '店A' }
const drScreening = {
  queryEcho: { route: 'screening', ...drEcho, shop: drShop },
  windows: { yesterday: { start: '2026-01-10', end: '2026-01-10' }, d7: { start: '2026-01-04', end: '2026-01-10' }, d14: { start: '2025-12-28', end: '2026-01-10' } },
  rows: [{ asin: 'B01', title: '商品B01' }], totalRows: 1, truncated: false, generatedAt: '2026-01-11T01:00:00Z', warnings: [], conversion: null,
}
const drAsin = {
  queryEcho: { route: 'asin', ...drEcho }, windows: drScreening.windows,
  nodes: [
    { id: 'S0', lane: 'sales', title: '销售', state: 'clear', parents: [], tableIds: [], operands: [], action: null, detail: '' },
    { id: 'A1', lane: 'advertising', title: '广告', state: 'notLoaded', parents: ['S0'], tableIds: [], operands: [], action: null, detail: '' },
  ],
  tables: [], loss: null, stock: null, warnings: [],
  summary: { currency: 'CNY', yesterday: { metrics: { units: 1, sales: 10, netProfit: 2, ratios: { netMargin: 0.2 } } }, dailyUnits7: 1, realizedPrice: 10, baselinePrice: 9, cvrComparison: 'equal', planning: null },
}
const drCampaign = {
  queryEcho: { route: 'advertising', ...drEcho },
  nodes: [{ id: 'A1', lane: 'advertising', title: '广告', state: 'triggered', parents: ['S0'], tableIds: ['budget'], operands: [], action: null, detail: '' }],
  tables: [{ id: 'budget', title: '活动预算', grain: 'campaign', columns: [], rows: [{ key: 'c1', label: '活动C1', values: {}, identity: {}, state: null, drill: { level: 'target', adType: 'sp', campaignId: 'C1', adGroupId: null, targetFamily: null, targetId: null } }], note: '' }],
}
const drTarget = {
  queryEcho: { route: 'advertising', ...drEcho },
  nodes: [], tables: [{ id: 'targets', title: '投放', grain: 'target', columns: [], rows: [{ key: 't1', label: '关键词T1', values: {}, identity: {}, state: null, drill: { level: 'searchTerm', adType: 'sp', campaignId: 'C1', adGroupId: 'G1', targetFamily: 'keyword', targetId: 'T1' } }], note: '' }],
}
const drTerm = { queryEcho: { route: 'advertising', ...drEcho }, nodes: [], tables: [] }
const bdDashboard = {
  queryEcho: { route: 'dashboard', ...drEcho, shop: drShop }, endDate: '2026-01-10', completeness: 'complete', warnings: [],
  windows: { trend30: { start: '2025-12-12', end: '2026-01-10' } },
  yesterday: { metrics: { sales: 10, units: 1, netProfit: 2, adSpend: 0 } },
  comparisons: { previousDay: { changes: { sales: null, units: null, netProfit: null, adSpend: null } }, previousWeekSameDay: { changes: { sales: null, units: null, netProfit: null, adSpend: null } } },
  adContext: { campaignGrain: null },
  trend30: [{ date: '2026-01-10', state: 'present', sales: 10, units: 1, netProfit: 2 }],
  summary: { assessedAsins: 1, unassessableAsins: 0, issueGroups: [] },
  risks: { totalAssessed: 1, totalUnassessable: 0, truncated: false, top: [], rankingNote: 'ranking' },
  profitBridge: {
    current: { start: '2026-01-04', end: '2026-01-10' }, baseline: { start: '2025-12-28', end: '2026-01-03' },
    convention: { basis: 'basis', netProfitIncludesAdSpend: null, caveat: 'caveat' }, lines: [],
    unitEconomics: { volumeEffect: null, unitEconomicsEffect: null, reconciled: true, interpretation: 'ok' },
    scenario: { assumption: 'a', adSpendDelta: null, profitChangeBeforeAdMovement: null, profitChangeAfterAdMovement: null },
    unallocatedResidual: { formula: 'f', amount: null, alternativeFormula: 'af', alternativeAmount: null, reason: 'r' },
  },
  publication: { salesAsOf: null, adsAsOf: null }, conversion: { requested: 'original', applied: 'original', unavailableReason: null },
  coverage: { state: 'complete', presentDays: 1, expectedDays: 1, missingDates: [] },
  ai: { available: false, status: 'reserved', reason: 'r', reservedCapabilities: [] },
}
const topProductsToday = [
  { position: 1, rank: 5, majorCategoryRank: 100, minorCategoryRank: 5, imageUrl: null, asin: 'B01', asinUrl: 'https://example.test/B01', brand: 'BrandA', price: '9.99', currency: 'GBP', rating: '4.5', reviewCount: 10, listedAt: '2025-01-01', listingDays: 300, fulfillment: 'FBA', hasAPlus: true, hasVideo: false, parentMonthlySales: '100', childSales30d: '50' },
  { position: 2, rank: 9, majorCategoryRank: 200, minorCategoryRank: null, imageUrl: null, asin: 'B02', asinUrl: 'https://example.test/B02', brand: 'BrandB', price: null, currency: 'GBP', rating: null, reviewCount: null, listedAt: null, listingDays: null, fulfillment: null, hasAPlus: null, hasVideo: null, parentMonthlySales: null, childSales30d: null },
]
const topProductsPrior = [{ ...topProductsToday[0], minorCategoryRank: 8 }]
const topSummary = {
  snapshotId: 's2', businessDate: '2026-01-10', categoryConfigId: 'cfg', categoryLabelAtCollection: '类目',
  categoryNodeIdAtCollection: 'N1', categoryPathAtCollection: null, providerId: 'sellersprite',
  interfaceId: 'if1', rankKind: 'bestSellers', productCount: 2, expectedCount: 2,
  completeness: 'complete', collectedAt: '2026-01-11T00:00:00Z', publishedAt: '2026-01-11T00:00:00Z',
}
const topPriorSummary = { ...topSummary, snapshotId: 's1', businessDate: '2026-01-09' }
const topDetail = (summary, products) => ({ ...summary, currency: 'GBP', products })
const requests = []
const read = async (path, payload) => {
  requests.push({ path, payload, method: payload === null || payload === undefined ? 'GET' : 'POST' })
  if (path === '/api/sales/options') return { sites: { state: 'available', options: [{ id: 'uk', label: 'UK' }], unavailableReason: null }, shops: { state: 'available', options: [{ id: 's', label: '店铺A' }], unavailableReason: null }, owners: { state: 'empty', options: [], unavailableReason: null }, categories: { state: 'unavailable', options: [], unavailableReason: '未发布' }, conversion: { state: 'available', currencies: ['CNY'], rateAsOf: null, unavailableReason: null }, asOf: null }
  if (path.startsWith('/api/sales/salesAnalysis/query')) return { ...list, queryEcho: payload, page: payload.page, pageSize: payload.pageSize }
  if (path.startsWith('/api/overview/anomalies')) return { ...anomaly, queryEcho: payload }
  if (path === '/api/operations/options') return { projects: [{ projectId: 'p1', name: '项目A', sites: [{ siteCode: 'UK', label: 'UK' }], createdAt: '', updatedAt: '' }], sites: [{ siteCode: 'UK', label: 'UK' }], modules: [{ moduleKey: 'marketTraffic', label: '市场流量', state: 'implemented', unavailableReason: null }, { moduleKey: 'top100', label: 'Top100', state: 'implemented', unavailableReason: null }, { moduleKey: 'keywordMonitoring', label: '关键词监控', state: 'implemented', unavailableReason: null }], providers: [], metricFamilies: [], maxActiveKeywords: 50, weeksWindow: { default: 5, allowed: [5, 13], max: 52 }, businessTimeZone: 'Asia/Shanghai', businessDate: '2026-01-10', asOf: null }
  if (path.startsWith('/api/daily-review/options')) return { shops: [{ sourceAccount: 'acct', marketId: 'm', label: '店A', siteCode: 'UK' }], defaultEndDate: '2026-01-10', lastCompleteDay: '2026-01-10', currencies: { modes: ['original', 'CNY'], state: 'available' }, timeZone: 'Asia/Shanghai' }
  if (path.startsWith('/api/daily-review/screening')) return drScreening
  if (path.startsWith('/api/daily-review/asin')) return drAsin
  if (path.startsWith('/api/daily-review/advertising')) {
    const level = queryOf(path).level
    return level === 'campaign' ? drCampaign : level === 'target' ? drTarget : drTerm
  }
  if (path.startsWith('/api/business-diagnostics/options')) return { shops: [{ sourceAccount: 'acct', marketId: 'm', label: '店A', siteCode: 'UK' }], defaultEndDate: '2026-01-10', lastCompleteDay: '2026-01-10', currencies: { modes: ['original'], state: 'available' }, timeZone: 'Asia/Shanghai' }
  if (path.startsWith('/api/business-diagnostics/dashboard')) return bdDashboard
  if (path.startsWith('/api/business-diagnostics/asin')) return new Promise(() => {})
  if (path.startsWith('/api/operations/keyword-monitoring/config/')) return { config: { projectId: 'p1', siteCode: 'UK', asins: ['B01', 'B02'], keywords: ['kw1', 'kw2'], enabledPairs: [{ asin: 'B01', keyword: 'kw1' }], enabled: true, providerId: 'sorftime-legacy' }, lastRun: null, businessDate: '2026-01-10' }
  if (path.startsWith('/api/operations/keyword-monitoring/ranks')) {
    const query = queryOf(path)
    return { projectId: query.projectId, siteCode: query.siteCode, keyword: query.keyword, position: query.position, providerId: 'sorftime-legacy', asins: ['B01', 'B02'], dates: ['2026-01-09', '2026-01-10'], naturalFailures: [], rows: [{ asin: 'B01', date: '2026-01-10', totalRank: 3, page: 1, pageRank: 3, providerId: 'sorftime-legacy', collectedAt: '2026-01-10T01:00:00Z' }], pairStates: [{ asin: 'B01', enabled: true }], productImages: [], range: { from: '2026-01-01', to: '2026-01-10', maxDays: 30 } }
  }
  if (path.startsWith('/api/operations/top100/config/')) return { config: { configId: 'cfg', projectId: 'p1', siteCode: 'UK', label: '项目A', providerId: 'sellersprite', categoryNodeId: 'N1', categoryPath: null, enabled: true, lastSnapshot: topSummary, lastRun: null, openRun: null, categoryConfirmation: { state: 'confirmed', unavailableReason: null }, dataLayer: 'installed' } }
  if (path.startsWith('/api/operations/top100/snapshots/s2')) return { snapshot: topDetail(topSummary, topProductsToday) }
  if (path.startsWith('/api/operations/top100/snapshots/s1')) return { snapshot: topDetail(topPriorSummary, topProductsPrior) }
  if (path.startsWith('/api/operations/top100/snapshots')) {
    const query = queryOf(path)
    const snapshots = query.date === '2026-01-09' ? [topPriorSummary] : [topSummary]
    return { snapshots, hasMore: false, businessDate: '2026-01-10', queryEcho: { projectId: query.projectId, siteCode: query.siteCode } }
  }
  throw new Error(`unexpected ${path}`)
}
const flush = () => new Promise(resolve => setImmediate(resolve))
try {
  const main = new HostNode('main')
  const pages = createPages(main, read)
  assert.deepEqual(Object.keys(pages).sort(), ['anomalies', 'daily-review', 'diagnostics', 'operations', 'sales'])
  for (const page of Object.values(pages)) { assert.equal(typeof page.enter, 'function'); assert.equal(typeof page.stop, 'function') }

  pages.sales.enter()
  await flush(); await flush()
  assert.ok(requests.some(request => request.method === 'POST' && request.path === '/api/sales/salesAnalysis/query'))
  assert.ok(requests.some(request => request.path === '/api/sales/options'))
  assert.ok(main.children.length > 0 && main.children[0].className.includes('na-sales'))
  const salesNodes = (() => { const list = []; const walk = node => { list.push(node); for (const child of node.children || []) if (child && typeof child === 'object') walk(child) }; walk(main.children[0]); return list })()
  const termsInput = salesNodes.find(node => node.tagName === 'input' && typeof node.placeholder === 'string' && node.placeholder.includes('ASIN'))
  assert.ok(termsInput)
  termsInput.value = 'B01, B02'
  termsInput.emit('input')
  const resetButton = salesNodes.find(node => node.tagName === 'button' && node.textContent === '重置')
  assert.ok(resetButton)
  resetButton.click()
  const resetNodes = (() => { const list = []; const walk = node => { list.push(node); for (const child of node.children || []) if (child && typeof child === 'object') walk(child) }; walk(main.children[0]); return list })()
  assert.equal(resetNodes.find(node => node.tagName === 'input' && typeof node.placeholder === 'string' && node.placeholder.includes('ASIN')).value, '')
  pages.sales.stop()

  globalThis.location.search = 'an.tab=turnover'
  pages.anomalies.enter()
  await flush(); await flush()
  const anomalyRequest = requests.find(request => request.path.startsWith('/api/overview/anomalies'))
  assert.ok(anomalyRequest)
  assert.ok(anomalyRequest.path.includes('section=turnover'))
  assert.ok(main.children[0].className.includes('na-anomalies'))
  pages.anomalies.stop()

  pages.operations.enter()
  await flush(); await flush()
  assert.ok(requests.some(request => request.path === '/api/operations/options'))
  assert.ok(!requests.some(request => request.path.includes('/runs') || request.path.includes('/refresh')))
  assert.ok(!requests.some(request => ['PUT', 'PATCH', 'DELETE'].includes(request.method)))
  pages.operations.stop()

  // Top100: config/date identity, unwrapped snapshot detail, previous-day baseline and mover/table movement columns.
  globalThis.location.search = 'ops.project=p1&ops.site=UK&ops.module=top100'
  const beforeTop = requests.length
  pages.operations.enter()
  for (let index = 0; index < 14; index += 1) await flush()
  const topRequests = requests.slice(beforeTop)
  assert.ok(topRequests.some(request => request.path.includes('/api/operations/top100/config/p1/UK')))
  assert.ok(topRequests.some(request => request.path.includes('/api/operations/top100/snapshots/s2')))
  assert.ok(topRequests.some(request => request.path.includes('/api/operations/top100/snapshots') && request.path.includes('date=2026-01-09')))
  assert.ok(main.children.length > 0 && main.children[0].className.includes('na-operations'))
  pages.operations.stop()

  // Keyword monitoring: the config wrapper is read correctly and the pair-selection matrix renders with its ranks.
  globalThis.location.search = 'ops.project=p1&ops.site=UK&ops.module=keywordMonitoring'
  const beforeKeyword = requests.length
  pages.operations.enter()
  for (let index = 0; index < 10; index += 1) await flush()
  const keywordRequests = requests.slice(beforeKeyword)
  assert.ok(keywordRequests.some(request => request.path.includes('/api/operations/keyword-monitoring/config/p1/UK')))
  assert.ok(keywordRequests.some(request => request.path.includes('/api/operations/keyword-monitoring/ranks') && request.path.includes('keyword=kw1')))
  assert.ok(main.children.length > 0 && main.children[0].className.includes('na-operations'))
  pages.operations.stop()

  // Deep link of the diagnostics cockpit: the URL ASIN opens the drawer with the dashboard-proven identity.
  globalThis.location.search = 'bd.acct=acct&bd.mkt=m&bd.asin=B01'
  const beforeBd = requests.length
  pages.diagnostics.enter()
  for (let index = 0; index < 8; index += 1) await flush()
  const bdRequests = requests.slice(beforeBd)
  assert.ok(bdRequests.some(request => request.path.startsWith('/api/business-diagnostics/dashboard')))
  assert.ok(bdRequests.some(request => request.path.startsWith('/api/business-diagnostics/asin') && request.path.includes('asin=B01')))
  const bdSearch = new URLSearchParams(globalThis.location.search)
  assert.equal(bdSearch.get('bd.acct'), 'acct')
  assert.equal(bdSearch.get('bd.mkt'), 'm')
  assert.equal(bdSearch.get('bd.asin'), 'B01')
  pages.diagnostics.stop()

  // Deep link of the daily review: the URL ASIN + exact drill identities are restored with exactly the original reads.
  globalThis.location.search = 'dr.acct=acct&dr.mkt=m&dr.asin=B01&dr.node=A1&dr.ad=sp&dr.camp=C1&dr.grp=G1&dr.fam=keyword&dr.tgt=T1'
  const beforeDr = requests.length
  pages['daily-review'].enter()
  for (let index = 0; index < 12; index += 1) await flush()
  const drRequests = requests.slice(beforeDr)
  const asinRequest = drRequests.find(request => request.path.startsWith('/api/daily-review/asin'))
  assert.ok(asinRequest && asinRequest.path.includes('asin=B01'))
  const adRequests = drRequests.filter(request => request.path.startsWith('/api/daily-review/advertising'))
  assert.equal(adRequests.length, 3)
  assert.ok(adRequests[0].path.includes('level=campaign'))
  assert.ok(adRequests[1].path.includes('level=target') && adRequests[1].path.includes('campaignId=C1'))
  assert.ok(adRequests[2].path.includes('level=searchTerm') && adRequests[2].path.includes('adGroupId=G1'))
  assert.ok(adRequests[2].path.includes('targetFamily=keyword') && adRequests[2].path.includes('targetId=T1'))
  const drSearch = new URLSearchParams(globalThis.location.search)
  assert.equal(drSearch.get('dr.asin'), 'B01')
  assert.equal(drSearch.get('dr.node'), 'A1')
  assert.equal(drSearch.get('dr.ad'), 'sp')
  assert.equal(drSearch.get('dr.camp'), 'C1')
  assert.equal(drSearch.get('dr.grp'), 'G1')
  assert.equal(drSearch.get('dr.fam'), 'keyword')
  assert.equal(drSearch.get('dr.tgt'), 'T1')
  pages['daily-review'].stop()
  console.log('analytics synthetic checks passed (contracts + URL restore + DOM-host wiring)')
} finally {
  globalThis.document = old.document
  globalThis.Node = old.Node
  globalThis.location = old.location
  globalThis.history = old.history
}
