// Offline synthetic checks for the inventory group. No network, no browser, no real API: a minimal DOM host and
// hand-written responses verify URL/query building, honest echo rejection and the enter/stop lifecycle.
import assert from 'node:assert/strict'
import { domesticBody } from './domestic.js'
import { checkEcho, gatedColumns } from './contract.js'
import { fbaBody, ledgerIssues, presetRange } from './fba.js'
import { checkListEcho, checkDetailEcho, listParams, detailParams } from './fba-distribution.js'
import { checkAging, agingPath } from './aging.js'
import { checkTransit, transitPath, windowStart, defaults as transitDefaults } from './transit.js'
import { checkPromotions, promotionsPath, calendarEvents, eventSpan, statusLabel, defaults as promotionDefaults } from './promotions.js'
import { listBody, probeBody, visualizationBody, productsBody, checkScopeEcho, keyId, keyLabel, dateIssues, defaults as reviewDefaults } from './reviews.js'
import { createPages } from './index.js'

// ---------------------------------------------------------------- contract level (pure functions)
const domestic = domesticBody({ text: 'SKU', warehouseIds: ['w1'], categoryIds: [], ownerIds: [], stockPresence: 'hasStock', sort: { field: 'sku', direction: 'asc' }, page: 2, pageSize: 25 })
assert.equal(domestic.exactIdentity.warehouseId, null)
assert.equal(domestic.pageSize, 25)
assert.throws(() => checkEcho({ ...domestic, text: 'other' }, domestic, ['text']), /回显/)
assert.doesNotThrow(() => checkEcho({ ...domestic }, domestic, ['text', 'page']))

const ledger = { ...fbaBody('daily', { ...requireLedger(), sort: null }), page: 1 }
function requireLedger() {
  return {
    startDate: '2026-04-01', endDate: '2026-04-30', preset: 'custom', countryIds: [], warehouseIds: [], dispositionIds: [],
    eventTypes: [], referenceIds: [], reconciliation: 'all', text: '', page: 1, pageSize: 50,
    exactIdentity: { sourceAccount: null, warehouseId: null, sku: null, msku: null, asin: null, fnsku: null, country: null, disposition: null },
  }
}
assert.equal(ledger.regionIds.length, 0)
assert.equal(ledger.stockPresence, 'all')
assert.equal(fbaBody('movements', requireLedger()).reconciliation, 'all')
const limits = { maxSpanDays: 62, today: '2026-05-10', endExclusiveDate: '2026-05-10', defaultStartDate: '2026-04-11', defaultEndDate: '2026-05-09' }
assert.deepEqual(presetRange('last7', limits), { startDate: '2026-05-03', endDate: '2026-05-09' })
assert.deepEqual(presetRange('monthToDate', limits), { startDate: '2026-05-01', endDate: '2026-05-09' })
assert.deepEqual(presetRange('lastMonth', limits), { startDate: '2026-04-01', endDate: '2026-04-30' })
assert.deepEqual(ledgerIssues(requireLedger(), limits), [])
assert.match(ledgerIssues({ ...requireLedger(), endDate: '2026-05-10' }, limits).join('；'), /必须早于/)
assert.match(ledgerIssues({ ...requireLedger(), startDate: '2026-01-01' }, limits).join('；'), /跨度/)
assert.deepEqual(gatedColumns(['sku', 'unknownField'], new Set(['sku', 'unknownField'])).has('sku'), true)

const scope = { terms: ['B0TEST'], marketIds: ['49'], productKeys: [] }
const reviewsBody = listBody('reviews', scope, { ...reviewDefaults('reviews'), stars: ['5'] })
assert.deepEqual(reviewsBody.stars, ['5'])
assert.deepEqual(reviewsBody.returnReasons, [])
assert.equal(reviewsBody.healths.length, 0)
assert.equal(listBody('voc', scope, reviewDefaults('voc')).startDate, '')
assert.deepEqual(probeBody(scope, 25).terms, ['B0TEST'])
assert.equal(probeBody(scope, 25).sort, null)
assert.equal(visualizationBody(scope, { startDate: '', endDate: '', stars: [], bucket: 'week' }).bucket, 'week')
assert.equal(productsBody(scope, 3, 50).page, 3)
assert.throws(() => checkScopeEcho({ ...reviewsBody, terms: ['OTHER'] }, reviewsBody, ['terms']), /回显/)
assert.doesNotThrow(() => checkScopeEcho({ ...reviewsBody, productKeys: [], terms: ['B0TEST'], marketIds: ['49'] }, reviewsBody, ['terms', 'marketIds', 'productKeys']))
assert.throws(() => checkScopeEcho({ ...reviewsBody, productKeys: [{ sourceAccount: 'A', marketId: null, asin: 'B1' }] }, reviewsBody, ['productKeys']), /回显/)
assert.deepEqual(dateIssues('', ''), [])
assert.equal(dateIssues('2026-05-02', '2026-05-01').length, 1)
const productKey = { sourceAccount: 'A1', marketId: null, asin: 'B0TEST' }
assert.equal(keyId(productKey), '["A1",null,"B0TEST"]')
assert.match(keyLabel(productKey), /无市场/)

const agingRequest = { shop: 'AZ01', region: 'UK' }
assert.match(agingPath(agingRequest), /shop=AZ01&region=UK/)
assert.throws(() => checkAging({ currency: 'CNY', unit: 'yuan', queryEcho: { shop: 'all', region: 'UK' }, summary: {}, buckets: [] }, agingRequest), /回显/)
assert.throws(() => checkAging({ currency: 'EUR', unit: 'yuan', queryEcho: agingRequest, summary: {}, buckets: [] }, agingRequest), /CNY/)
assert.ok(checkAging({ currency: 'CNY', unit: 'yuan', queryEcho: agingRequest, summary: {}, buckets: [] }, agingRequest) === undefined)

const transitRequest = { ...transitDefaults(), endDate: '2026-05-09' }
assert.match(transitPath(transitRequest), /windowDays=30/)
const transitDefinition = { startField: 'confirmShipmentDate', endField: 'receivingAt', unit: 'calendarDays', weighting: 'shipment', dateBasis: 'receivedDate' }
assert.throws(() => checkTransit({ queryEcho: transitRequest, definition: { ...transitDefinition, unit: 'hours' }, rows: [], summary: [] }, transitRequest), /合同/)
assert.throws(() => checkTransit({ queryEcho: { ...transitRequest, page: 2 }, definition: transitDefinition, rows: [], summary: [] }, transitRequest), /回显/)
assert.equal(windowStart('2026-05-09', 30), '2026-04-10')

const promotionRequest = { ...promotionDefaults(), statuses: ['active', 'waiting', 'attention'] }
assert.match(promotionsPath(promotionRequest), /statuses=active%2Cwaiting%2Cattention/)
const promotionEcho = { month: '', kind: 'all', statuses: 'active,waiting,attention', sourceAccount: '', marketId: '', asin: '', page: 1, pageSize: 25 }
assert.throws(() => checkPromotions({ queryEcho: { ...promotionEcho, statuses: 'active' }, rows: [] }, promotionRequest), /回显/)
assert.ok(checkPromotions({ queryEcho: promotionEcho, rows: [] }, promotionRequest) === undefined)
assert.equal(statusLabel('active_with_suppressions'), '进行中（含抑制）')
const days = ['2026-05-01', '2026-05-02', '2026-05-03']
assert.deepEqual(eventSpan({ dateIssue: null, startDay: '2026-05-02', endDay: '2026-05-03' }, days), { start: 2, span: 2 })
assert.equal(eventSpan({ dateIssue: 'missingDate', startDay: null, endDay: null }, days), null)
const events = calendarEvents({ events: [{ activityKey: 'a', key: '1' }, { activityKey: 'a', key: '2' }, { activityKey: 'b', key: '3' }] })
assert.deepEqual(events.map(event => event.key), ['1', '3'])

const distributionList = listParams({ sourceAccount: 'A1', warehouseId: 'W1', text: ' sku ', page: 2, pageSize: 50 })
assert.equal(distributionList.text, 'sku')
assert.throws(() => checkListEcho({ queryEcho: { ...distributionList, warehouseId: 'W2' } }, distributionList), /不一致/)
assert.ok(checkListEcho({ queryEcho: distributionList }, distributionList) === undefined)
const distributionDetail = detailParams({ sourceAccount: 'A1', warehouseId: 'W1', key: 'k1', snapshotVersion: 's1' })
assert.throws(() => checkDetailEcho({ queryEcho: { ...distributionDetail, snapshotVersion: 's2' } }, distributionDetail), /快照版本/)

// ---------------------------------------------------------------- DOM host
class HostNode {
  constructor(tag) {
    this.tagName = tag
    this.children = []
    this.listeners = {}
    this.attributes = {}
    this.style = {}
    this.value = ''
    this.textContent = ''
    this.disabled = false
    this.className = ''
  }
  append(...items) { this.children.push(...items) }
  replaceChildren(...items) { this.children = items }
  addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback) }
  setAttribute(name, value) { this.attributes[name] = value }
  get options() { return this.children.filter(child => child && child.tagName === 'option') }
  get selectedOptions() { return this.options.filter(option => option.selected) }
  remove() { this.removed = true }
  showModal() { this.open = true }
  close() { this.open = false; this.emit('close') }
  focus() {}
  emit(name, event = {}) { for (const callback of this.listeners[name] || []) callback({ target: this, preventDefault() {}, ...event }) }
}
const previous = { document: globalThis.document, Node: globalThis.Node, location: globalThis.location, history: globalThis.history }
const setUrl = (_, __, url) => {
  const parsed = new URL(url, 'http://localhost')
  Object.assign(globalThis.location, { pathname: parsed.pathname, search: parsed.search, hash: parsed.hash })
}
globalThis.location = { pathname: '/', search: '', hash: '#domestic' }
globalThis.history = { pushState: setUrl, replaceState: setUrl }
const body = new HostNode('body')
globalThis.Node = HostNode
globalThis.document = { body, head: null, activeElement: null, createElement: tag => new HostNode(tag), createElementNS: (_, tag) => new HostNode(tag) }
const walk = node => [node, ...(node.children || []).flatMap(child => (child instanceof HostNode ? walk(child) : []))]
const flush = () => new Promise(resolve => setImmediate(resolve))
const findText = (node, text, tag = null) => walk(node).find(entry => entry.textContent === text && (!tag || entry.tagName === tag))
const findIncludes = (node, text, tag = null) => walk(node).find(entry => String(entry.textContent).includes(text) && (!tag || entry.tagName === tag))

const requests = []
try {
  const main = new HostNode('main')
  const optionsFor = {
    '/api/inventory/domestic/options': {
      asOf: '2026-05-09T10:00:00+08:00',
      warehouses: { state: 'available', options: [{ id: 'w1', label: '仓库一' }], unavailableReason: null },
      owners: { state: 'available', options: [{ id: 'o1', label: '负责人一' }], unavailableReason: null },
      categories: { state: 'available', options: [{ id: 'c1', label: '分类一', parentCode: null, state: 'Active' }], unavailableReason: null },
      columns: ['sku', 'availableQuantity'], sortableFields: ['sku'], skuSortableFields: ['productName'], capabilities: [], paging: { sizes: [25, 50], defaultSize: 50 },
    },
  }
  const domesticGroup = (payload) => ({
    queryEcho: payload, count: 1, page: payload.page, pageSize: payload.pageSize, completeness: 'complete', asOf: '2026-05-09T10:00:00+08:00',
    dataVersion: 'current:api_107:b1', batchIds: ['b1'], columns: ['sku', 'availableQuantity'],
    rows: [{
      groupKey: 'g1', sourceAccount: 'A1', sku: 'SKU-1', productName: '合成商品', unit: 'pcs', unitConflict: false, warehouseCount: 1,
      totals: { availableQuantity: { sum: '5', reported: 1, missing: 0 } },
      warehouses: [{ rowKey: 'r1', batchId: 'b1', identity: { sku: 'SKU-1', warehouseName: '仓库一', warehouseId: 'w1' }, quantities: { availableQuantity: '5' }, sourceCreatedAt: null, sourceUpdatedAt: null, snapshotPublishedAt: null }],
    }],
  })
  const domesticRow = (payload) => ({
    ...domesticGroup(payload), rows: [{ rowKey: 'r1', batchId: 'b1', identity: { sku: 'SKU-1', warehouseName: '仓库一', warehouseId: 'w1', productName: '合成商品' }, quantities: { availableQuantity: '5', inventoryQuantity: null }, sourceCreatedAt: null, sourceUpdatedAt: null, snapshotPublishedAt: null }],
  })
  const read = async (path, payload) => {
    requests.push({ path, payload })
    if (optionsFor[path]) return optionsFor[path]
    if (path === '/api/inventory/domestic/skus') return domesticGroup(payload)
    if (path === '/api/inventory/domestic/query') return domesticRow(payload)
    throw new Error(`unexpected path ${path}`)
  }
  const pages = createPages(main, read)
  pages.domestic.enter()
  await flush()
  assert.ok(findIncludes(main, '合成商品'), 'domestic SKU group renders')
  assert.ok(findIncludes(main, 'SKU-1'))
  findIncludes(main, '按仓库行', 'button').emit('click')
  await flush()
  assert.equal(requests.at(-1).path, '/api/inventory/domestic/query')
  const row = walk(main).find(node => node.tagName === 'tr' && node.listeners.click)
  row.emit('click')
  await flush()
  const drawer = body.children.at(-1)
  assert.equal(drawer.open, true)
  assert.ok(findIncludes(drawer, '商品与仓库身份'))
  assert.ok(new URLSearchParams(location.search).get('dm.row') === 'r1')
  pages.domestic.stop()
  assert.equal(drawer.removed, true)
  assert.equal(new URLSearchParams(location.search).get('dm.row'), 'r1')
  console.log('domestic: options → sku groups → warehouse rows → row drawer → stop passed (synthetic)')

  // ---------------------------------------------------------------- fba current → daily
  requests.length = 0
  const fbaOptions = {
    asOf: '2026-05-09T10:00:00+08:00',
    dateLimits: { maxSpanDays: 62, today: '2026-05-10', endExclusiveDate: '2026-05-10', defaultStartDate: '2026-04-11', defaultEndDate: '2026-05-09' },
    paging: { sizes: [25, 50], defaultSize: 50 },
    modes: {
      current: { regions: { state: 'available', options: [{ id: 'UK', label: 'UK' }] }, warehouses: { state: 'available', options: [{ id: 'w1', label: '仓库一' }] }, owners: { state: 'available', options: [] }, categories: { state: 'available', options: [], unavailableReason: null }, columns: ['available'], sortableFields: ['available'], capabilities: [] },
      daily: { countries: { state: 'available', options: [{ id: 'DE', label: 'DE' }] }, warehouses: { state: 'available', options: [{ id: 'w1', label: '仓库一' }] }, dispositions: { state: 'available', options: [] }, columns: ['endingBalance'], sortableFields: ['reportDate'], capabilities: [] },
      movements: { countries: { state: 'available', options: [] }, warehouses: { state: 'available', options: [] }, dispositions: { state: 'available', options: [] }, eventTypes: { state: 'available', options: [] }, columns: ['quantity'], sortableFields: [], capabilities: [] },
    },
  }
  const fbaRead = async (path, payload) => {
    requests.push({ path, payload })
    if (path === '/api/inventory/fba/options') return fbaOptions
    if (path === '/api/inventory/fba/current/query') return {
      queryEcho: payload, completeness: 'complete', dataVersion: 'current:ds:b1', batchIds: ['b1'], columns: ['imageUrl', 'productName', 'sku', 'asin', 'msku', 'fnsku', 'warehouseName', 'region', 'available', 'categoryName', 'owner', 'productState'], count: 1, page: 1, pageSize: 50,
      rows: [{ mode: 'current', rowKey: 'cr1', batchId: 'b1', identity: { sku: 'SKU-9', warehouseName: '仓库一', warehouseId: 'w1', region: 'UK', categoryMatched: false }, quantities: { available: '7', ageOver180: null }, sourceCreatedAt: null, sourceUpdatedAt: null, snapshotPublishedAt: null }],
    }
    if (path === '/api/inventory/fba/daily/query') return {
      queryEcho: payload, completeness: 'partial', dataVersion: 'daily:ds:b2', batchIds: ['b2'], columns: ['reportDate', 'sku', 'msku', 'asin', 'fnsku', 'disposition', 'warehouseName', 'startingBalance', 'endingBalance'], count: 1, page: 1, pageSize: 50,
      rows: [{ mode: 'daily', rowKey: 'dr1', batchId: 'b2', identity: { sku: 'SKU-9', warehouseName: '仓库一', disposition: 'SELLABLE', country: 'DE' }, quantities: { startingBalance: '10', endingBalance: '9', inTransitBetweenWarehouses: null }, reportDate: '2026-04-30', sourceCreatedAt: null, sourceUpdatedAt: null }],
    }
    if (path.startsWith('/api/inventory/fba/daily/row')) return { queryEcho: { rowKey: 'dr1', dataVersion: 'daily:ds:b2' }, item: { mode: 'daily', rowKey: 'dr1', batchId: 'b2', identity: { sku: 'SKU-9', disposition: 'SELLABLE', country: 'DE' }, quantities: { endingBalance: '9' }, reportDate: '2026-04-30' } }
    throw new Error(`unexpected path ${path}`)
  }
  const fbaPages = createPages(main, fbaRead)
  globalThis.location = { pathname: '/', search: '', hash: '#fba' }
  fbaPages.fba.enter()
  await flush()
  assert.ok(findIncludes(main, 'SKU-9'), 'fba current rows render')
  assert.ok(findIncludes(main, '字典未匹配'))
  findText(main, '每日台账', 'button').emit('click')
  await flush()
  const dailyRequest = requests.filter(entry => entry.path === '/api/inventory/fba/daily/query').at(-1)
  assert.ok(dailyRequest, 'daily tab requested its own endpoint')
  assert.equal(dailyRequest.payload.endDate, '2026-05-09')
  assert.equal(dailyRequest.payload.exactIdentity.sourceAccount, null)
  assert.deepEqual(dailyRequest.payload.eventTypes, [])
  assert.ok(findIncludes(main, '期初余额'))
  const dailyRow = walk(main).find(node => node.tagName === 'tr' && node.listeners.click)
  dailyRow.emit('click')
  await flush()
  assert.ok(requests.some(entry => entry.path.startsWith('/api/inventory/fba/daily/row')), 'row drawer read the single row')
  fbaPages.fba.stop()
  assert.ok(!body.children.some(child => child.tagName === 'dialog' && !child.removed))
  console.log('fba: current → daily tab (own endpoint, server dates) → row drawer → stop passed (synthetic)')

  // ---------------------------------------------------------------- fba distribution tab
  requests.length = 0
  const distributionRead = async (path, payload) => {
    requests.push({ path, payload })
    if (path === '/api/inventory/fba/options') return fbaOptions
    if (path === '/api/inventory/fba/distribution/options') return {
      scopes: [{ sourceAccount: 'A1', warehouseId: 'W1', warehouseName: '英国仓', reportDate: '2026-05-09', latestMovementDate: '2026-05-09', latestLedgerPublicationDate: '2026-05-09', latestMovementPublicationDate: '2026-05-09', ledgerPublishedAt: null, movementPublishedAt: null, snapshotVersion: 'v1' }],
      generatedAt: '2026-05-09T10:00:00+08:00', warnings: [],
    }
    if (path.startsWith('/api/inventory/fba/distribution/query')) {
      const search = new URLSearchParams(path.split('?')[1])
      const echo = { sourceAccount: search.get('sourceAccount'), warehouseId: search.get('warehouseId'), text: search.get('text'), page: Number(search.get('page')), pageSize: Number(search.get('pageSize')) }
      return {
        scope: { sourceAccount: 'A1', warehouseId: 'W1', warehouseName: '英国仓', reportDate: '2026-05-09', latestMovementDate: '2026-05-09', latestLedgerPublicationDate: '2026-05-09', latestMovementPublicationDate: '2026-05-09', ledgerPublishedAt: null, movementPublishedAt: null, snapshotVersion: 'v1' },
        queryEcho: echo, totalRows: 1, totals: { sellable: '6', other: '1', total: '7', productCount: 1, countryCount: 1 }, state: 'partial', warnings: ['w1'], generatedAt: '2026-05-09T10:00:00+08:00',
        rows: [{ key: 'pk1', identity: { sourceAccount: 'A1', warehouseId: 'W1', sku: 'SKU-9', msku: 'MSKU-9', asin: 'B0TEST', fnsku: null, sourceMsku: null }, productName: '分布商品', sellable: '6', other: '1', total: '7', hasMissingQuantities: true, countries: [{ country: 'DE', sellable: '6', other: '1', total: '7', sellableShare: 0.857, ledgerRows: 2, hasMissingQuantities: false }] }],
      }
    }
    if (path.startsWith('/api/inventory/fba/distribution/detail')) return {
      scope: { sourceAccount: 'A1', warehouseId: 'W1', warehouseName: '英国仓', reportDate: '2026-05-09', latestMovementDate: '2026-05-09', latestLedgerPublicationDate: '2026-05-09', latestMovementPublicationDate: '2026-05-09', ledgerPublishedAt: null, movementPublishedAt: null, snapshotVersion: 'v1' },
      queryEcho: { sourceAccount: 'A1', warehouseId: 'W1', key: 'pk1', snapshotVersion: 'v1' },
      identity: { sourceAccount: 'A1', warehouseId: 'W1', sku: 'SKU-9', msku: 'MSKU-9', asin: 'B0TEST', fnsku: null, sourceMsku: null },
      ledger: [{ rowKey: 'l1', country: 'DE', disposition: 'SELLABLE', startingBalance: '5', endingBalance: '6', netChange: '1', flows: { receipts: '1' }, inTransitBetweenWarehouses: null }],
      movements: [{ rowKey: 'm1', reportDate: '2026-05-09', period: 'snapshotDay', country: 'DE', disposition: 'SELLABLE', eventType: 'receipts', quantity: '1', fulfillmentCenter: 'FC1', referenceId: 'REF1', reason: null, reconciledQuantity: '1', unreconciledQuantity: null }],
      reconciliation: [{ country: 'DE', disposition: 'SELLABLE', startingBalance: '5', endingBalance: '6', ledgerNetChange: '1', movementNetChange: '1', difference: '0', state: 'matched' }],
      movementCoverage: { startDate: '2026-05-01', endDate: '2026-05-09', expectedDays: 9, coveredDays: 9, missingDates: [] },
      totalMovementRows: 1, movementsTruncated: false, warnings: [], generatedAt: '2026-05-09T10:00:00+08:00',
    }
    throw new Error(`unexpected path ${path}`)
  }
  globalThis.location = { pathname: '/', search: '?fb.tab=distribution', hash: '#fba' }
  const distributionPages = createPages(main, distributionRead)
  distributionPages.fba.enter()
  await flush()
  assert.ok(findIncludes(main, '分布商品'), 'distribution rows render')
  assert.ok(findIncludes(main, '部分数量缺失'))
  assert.ok(findIncludes(main, '状态 partial'))
  findIncludes(main, '查看台账与变动证据', 'button').emit('click')
  await flush()
  const distributionDrawer = body.children.at(-1)
  assert.equal(distributionDrawer.open, true)
  assert.ok(findIncludes(distributionDrawer, 'DE'))
  assert.ok(findIncludes(distributionDrawer, '一致'))
  distributionPages.fba.stop()
  assert.equal(distributionDrawer.removed, true)
  console.log('fba distribution: scope pool, totals, per-country cells, evidence drawer and stop passed (synthetic)')

  // ---------------------------------------------------------------- aging
  requests.length = 0
  const agingRead = async (path) => {
    requests.push({ path })
    const search = new URLSearchParams(path.split('?')[1] || '')
    const request = { shop: search.get('shop'), region: search.get('region') }
    const metric = (value, missing = 0) => ({ value, knownValue: value ?? '0', missingRows: missing })
    return {
      queryEcho: request, currency: 'CNY', unit: 'yuan', asOf: '2026-05-09T08:00:00+08:00', completeness: 'partial', rowCount: 12,
      warnings: ['ageBalanceMismatchRows'], quality: { ageBalanceMismatchRows: 2, missingSkuRows: 0 },
      summary: {
        inventoryValue: metric('1234.50'), sellingValue: metric(null, 3), transitValue: metric('0'), sellingQuantity: metric('100'),
        over90Quantity: metric('40'), over180Quantity: metric('10'), over90Ratio: '0.4', over180Ratio: '0.1', over90SkuCount: 4, over180SkuCount: null,
      },
      buckets: [
        { key: 'age0To30', minDays: 0, maxDays: 30, quantity: metric('60'), value: metric('700.00') },
        { key: 'age91To180', minDays: 91, maxDays: 180, quantity: metric(null, 3), value: metric(null, 3) },
      ],
      categories: [{ categoryCode: 'C1', categoryName: '分类一', quantity: metric('30'), skuCount: 2 }],
    }
  }
  globalThis.location = { pathname: '/', search: '', hash: '#aging' }
  const agingPages = createPages(main, agingRead)
  agingPages.aging.enter()
  await flush()
  assert.ok(findIncludes(main, '库存金额'))
  assert.ok(findIncludes(main, '¥1,234.50'))
  assert.ok(findIncludes(main, '部分覆盖'))
  assert.ok(findIncludes(main, '库龄与余额不一致行 2'))
  assert.ok(findIncludes(main, '已知部分'))
  agingPages.aging.stop()
  console.log('aging: shop/region echo, CNY metrics, partial coverage and unknown-vs-zero passed (synthetic)')

  // ---------------------------------------------------------------- transit
  requests.length = 0
  const transitRead = async (path) => {
    requests.push({ path })
    const search = new URLSearchParams(path.split('?')[1] || '')
    const request = {
      endDate: search.get('endDate'), region: search.get('region'), mode: search.get('mode'),
      windowDays: Number(search.get('windowDays')), page: Number(search.get('page')), pageSize: Number(search.get('pageSize')),
    }
    return {
      definition: { startField: 'confirmShipmentDate', endField: 'receivingAt', unit: 'calendarDays', weighting: 'shipment', dateBasis: 'receivedDate' },
      queryEcho: request,
      summary: [{ region: 'UK', mode: 'truck', days30: { count: 2, averageDays: 12.5 }, days60: { count: 0, averageDays: null } }],
      rows: [
        { sourceAccount: 'A1', shipmentId: 'S1', shipmentName: '运单一', country: 'GB', region: 'UK', mode: 'truck', deliveryCodes: ['D1'], transportName: '卡车', shippedDate: '2026-04-01', receivedDate: '2026-04-10', transitDays: 9, exclusionReason: null },
        { sourceAccount: 'A1', shipmentId: 'S2', shipmentName: '运单二', country: 'GB', region: 'UK', mode: 'truck', deliveryCodes: [], transportName: null, shippedDate: null, receivedDate: '2026-04-11', transitDays: null, exclusionReason: 'missingShippedDate' },
      ],
      total: 2, quality: { receivedCount: 2, validCount: 1, excludedCount: 1, missingReceivedCount: 0 },
      freshness: { processedAt: '2026-05-09T07:00:00+08:00', shipmentSourceAt: null, deliverySourceAt: null, coverage: 'observedOnly' },
      warnings: [],
    }
  }
  globalThis.location = { pathname: '/', search: '', hash: '#transit' }
  const transitPages = createPages(main, transitRead)
  transitPages.transit.enter()
  await flush()
  assert.ok(findIncludes(main, '12.5 天'))
  assert.ok(findIncludes(main, '无样本'))
  assert.ok(findIncludes(main, '排除：missingShippedDate'))
  assert.ok(findIncludes(main, '口径、来源与新鲜度'))
  transitPages.transit.stop()
  console.log('transit: mirror echo, 30/60 summary, null-average and exclusion rows passed (synthetic)')

  // ---------------------------------------------------------------- promotions
  requests.length = 0
  const promotionRead = async (path) => {
    requests.push({ path })
    const search = new URLSearchParams(path.split('?')[1] || '')
    const event = {
      key: 'e1', activityKey: 'a1', kind: 'deal', sourceId: 'src1', activityId: 'act1', name: '合成活动', sourceAccount: 'A1', marketId: '49',
      shopName: '店铺一', country: 'DE', asin: 'B0TEST', msku: 'MSKU-1', productTitle: '合成商品', status: 'ACTIVE', statusGroup: 'active',
      imageUrl: null, startsAt: '2026-05-02', endsAt: '2026-05-04', startDay: '2026-05-02', endDay: '2026-05-04', dateIssue: null,
      discount: '15', discountType: 'percent', discountCurrency: null, dealType: 'LIGHTNING_DEAL', sourceUpdatedAt: null, observedAt: '2026-05-09T06:00:00+08:00', mappingConfirmed: true,
    }
    return {
      queryEcho: { month: search.get('month'), kind: search.get('kind'), statuses: search.get('statuses'), sourceAccount: search.get('sourceAccount'), marketId: search.get('marketId'), asin: search.get('asin'), page: Number(search.get('page')), pageSize: Number(search.get('pageSize')) },
      startDay: '2026-05-01', endDay: '2026-05-10', businessDate: '2026-05-09',
      rows: [{ key: 'g1', sourceAccount: 'A1', marketId: '49', shopName: '店铺一', country: 'DE', asin: 'B0TEST', imageUrl: null, events: [event] }],
      totalGroups: 1, activityCount: 1, undatedActivityCount: 0,
      sources: [{ kind: 'deal', publishedAt: '2026-05-09T05:00:00+08:00', mappingConfirmed: true, activityCount: 1 }],
      shops: [{ sourceAccount: 'A1', marketId: '49', name: '店铺一', country: 'DE' }],
    }
  }
  globalThis.location = { pathname: '/', search: '', hash: '#promotions' }
  const promotionPages = createPages(main, promotionRead)
  promotionPages.promotions.enter()
  await flush()
  assert.ok(findIncludes(main, '日历'))
  assert.ok(findIncludes(main, 'Deal · active', 'button'))
  findIncludes(main, 'Deal · active', 'button').emit('click')
  await flush()
  const eventDrawer = body.children.at(-1)
  assert.equal(eventDrawer.open, true)
  assert.ok(findIncludes(eventDrawer, 'LIGHTNING_DEAL'))
  assert.ok(findIncludes(eventDrawer, '15%'))
  findText(main, '列表', 'button').emit('click')
  await flush()
  assert.ok(findIncludes(main, '合成活动'), 'list mode shows the same events as rows')
  promotionPages.promotions.stop()
  assert.equal(eventDrawer.removed, true)
  console.log('promotions: calendar bar, event drawer, sources and stop passed (synthetic)')

  // ---------------------------------------------------------------- reviews overview + list
  requests.length = 0
  const reviewsRead = async (path, payload) => {
    requests.push({ path, payload })
    if (path === '/api/product-reviews/options') return {
      asOf: '2026-05-09T09:00:00+08:00', processedAsOf: '2026-05-09T09:30:00+08:00',
      markets: { state: 'available', options: [{ id: '49', label: '德国' }], unavailableReason: null },
      returnReasons: { state: 'available', options: [{ id: 'r1', label: '原因一' }], unavailableReason: null },
      healths: { state: 'available', options: [], unavailableReason: null },
      sources: {
        reviews: { sortableFields: ['reviewDate'], columns: ['title'], capabilities: [] },
        returns: { sortableFields: ['returnDate'], columns: ['reason'], capabilities: [] },
        voc: { sortableFields: ['ncxRate'], columns: ['pcxHealth'], capabilities: [] },
      },
      paging: { sizes: [25, 50], defaultSize: 50 },
    }
    if (path === '/api/product-reviews/visualization') return {
      queryEcho: { terms: payload.terms, marketIds: payload.marketIds, productKeys: payload.productKeys, startDate: payload.startDate, endDate: payload.endDate, stars: payload.stars, returnReasons: [], healths: [] },
      completeness: 'partial', bucket: payload.bucket, dateRange: { start: '', end: '' }, processedAsOf: '2026-05-09T09:30:00+08:00', warnings: [],
      rows: [{
        source: 'reviews', grain: 'review', state: 'available', unavailableReason: null, asOf: '2026-05-09T09:00:00+08:00', processedAt: null,
        matchedRows: '3', productKeys: '1', rowsWithoutAsin: '0', rowsWithoutDate: '0', filtersApplied: ['terms'], filtersIgnored: ['returnReasons'],
        dates: { granularity: 'day', basis: 'review_day', buckets: [{ bucket: '2026-05-01', count: '3', quantity: null }] },
        stars: [{ value: '5', count: '2' }, { value: null, count: '1' }], snapshotNote: null,
      }],
    }
    if (path === '/api/product-reviews/products') return {
      queryEcho: { terms: payload.terms, marketIds: payload.marketIds, productKeys: payload.productKeys, startDate: '', endDate: '', stars: [], returnReasons: [], healths: [] },
      count: 1, page: 1, pageSize: payload.pageSize, processedAsOf: null,
      rows: [{ sourceAccount: 'A1', marketId: '49', asin: 'B0TEST', skus: ['SKU-1'], counts: { reviews: '2', returns: '0', voc: null }, returnQuantity: null }],
      sources: { reviews: { filtersApplied: [], filtersIgnored: [] }, returns: { filtersApplied: [], filtersIgnored: [] }, voc: { filtersApplied: [], filtersIgnored: [] } },
    }
    if (path === '/api/product-reviews/returns/query') return { queryEcho: { ...payload, marketIds: ['wrong'] }, rows: [], count: 0, page: 1, pageSize: 50, completeness: 'complete' }
    if (path === '/api/product-reviews/voc/query') return {
      queryEcho: payload, count: 1, page: payload.page, pageSize: payload.pageSize, completeness: 'complete', asOf: null, processedAsOf: null, grain: 'snapshot', columns: ['pcxHealth'],
      rows: [{ rowKey: 'vc1', batchId: 'b3', marketId: '49', marketName: '德国', asin: 'B0TEST', msku: 'MSKU-1', sku: 'SKU-1', itemName: '条目', pcxHealth: 'Good', ncxRate: '12.31', ncxCount: '5', orderCount: null, mostCommonReturnReasonBucket: null, mostCommonReturnReasonBucketCount: null, mostCommonReturnReasonBucketPercent: null, lastUpdate: '2026-05-08', productReviews: null, returnComments: [], returnSummaries: [], returnReasonBuckets: [] }],
    }
    if (path === '/api/product-reviews/reviews/query') return {
      queryEcho: payload, count: 1, page: payload.page, pageSize: payload.pageSize, completeness: 'complete', asOf: null, processedAsOf: null, grain: 'review', columns: ['title'],
      rows: [{ rowKey: 'rv1', batchId: 'b1', reviewDate: '2026-05-01', star: '5', title: '合成评论', asin: 'B0TEST', content: '正文', reviewUrl: 'https://example.invalid/r', asinUrl: null }],
    }
    if (path.startsWith('/api/product-reviews/reviews/row')) return { queryEcho: { rowKey: 'rv1' }, item: { rowKey: 'rv1', batchId: 'b1', title: '合成评论', content: '正文', star: '5', reviewUrl: null, asinUrl: null } }
    throw new Error(`unexpected path ${path}`)
  }
  globalThis.location = { pathname: '/', search: '', hash: '#reviews' }
  const reviewPages = createPages(main, reviewsRead)
  reviewPages.reviews.enter()
  await flush()
  assert.ok(findIncludes(main, '评论 · review'), 'overview block renders')
  assert.ok(findIncludes(main, '该来源无法应用：returnReasons'))
  assert.ok(findIncludes(main, '未报告'), 'null star value is kept as its own row')
  assert.ok(findIncludes(main, 'B0TEST'), 'product rail renders')
  findText(main, '退货', 'button').emit('click')
  await flush()
  assert.ok(findIncludes(main, '响应回显与请求不一致'), 'a mismatching echo is rejected instead of rendered')
  findText(main, '客户之声', 'button').emit('click')
  await flush()
  assert.ok(requests.some(entry => entry.path === '/api/product-reviews/voc/query'))
  assert.ok(findIncludes(main, 'Good'), 'voc snapshot row renders')
  assert.ok(findIncludes(main, '12.31%'), 'source percentage points are not rescaled')
  findText(main, '评论', 'button').emit('click')
  await flush()
  assert.ok(requests.some(entry => entry.path === '/api/product-reviews/reviews/query'))
  assert.ok(findIncludes(main, '合成评论'))
  const reviewRow = walk(main).find(node => node.tagName === 'tr' && node.listeners.click)
  reviewRow.emit('click')
  await flush()
  const recordDrawer = body.children.at(-1)
  assert.equal(recordDrawer.open, true)
  assert.ok(findIncludes(recordDrawer, '正文'))
  reviewPages.reviews.stop()
  assert.equal(recordDrawer.removed, true)
  console.log('reviews: three-block overview, drill, list, row drawer and stop passed (synthetic)')

  console.log('inventory group: contracts + URL/query building + DOM-host lifecycles passed (synthetic; no network/browser)')
} finally {
  globalThis.document = previous.document
  globalThis.Node = previous.Node
  globalThis.location = previous.location
  globalThis.history = previous.history
}
