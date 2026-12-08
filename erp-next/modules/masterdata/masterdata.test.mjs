// Offline checks for the master-data group: formatting contract, page contract, DOM-host mount/stop, request paths,
// abort on stop and namespaced URL state. Synthetic payloads only; no network, no browser, no real writes.
import assert from 'node:assert/strict'
import { createPages } from './index.js'
import { parseTargetInput, formatWan, formatPercent, subtractDecimals, validateRange, periodBounds, formatBytes } from './format.js'

// ---------------------------------------------------------------- formatting contract
assert.deepEqual(parseTargetInput('100'), { ok: true, value: '1000000.00' })
assert.deepEqual(parseTargetInput('   '), { ok: true, value: null })
assert.deepEqual(parseTargetInput('1,234.5'), { ok: true, value: '12345000.00' })
assert.deepEqual(parseTargetInput('-1'), { ok: false, error: 'negative' })
assert.deepEqual(parseTargetInput('1.1234567'), { ok: false, error: 'scale' })
assert.deepEqual(parseTargetInput('abc'), { ok: false, error: 'format' })
assert.equal(formatWan('1000000.00'), '100.00 W')
assert.equal(formatWan(null), '—')
assert.equal(formatPercent('0.35144033'), '35.14%')
assert.equal(subtractDecimals('1000000.00', '500000.00'), '500000.00')
assert.equal(formatBytes(2048), '2.0 KiB')
assert.equal(validateRange('2026-01-01', '2026-01-10', { start: '2026-01-01', end: '2026-03-31' }, 366), null)
assert.equal(validateRange('', '2026-01-10', { start: '2026-01-01', end: '2026-03-31' }, 366), 'incomplete')
assert.equal(validateRange('2026-02-01', '2026-01-01', { start: '2026-01-01', end: '2026-03-31' }, 366), 'reversed')
assert.equal(validateRange('2025-12-01', '2026-01-01', { start: '2026-01-01', end: '2026-03-31' }, 366), 'outside')
assert.deepEqual(periodBounds(2026, null, 2), { start: '2026-02-01', end: '2026-02-28' })

// ---------------------------------------------------------------- minimal DOM host
class HostNode {
  constructor(tag) {
    this.tagName = tag
    this.nodeType = 1
    this.children = []
    this.listeners = {}
    this.style = {}
    this.attributes = {}
    this.dataset = {}
    this.value = ''
    this.textContent = ''
    this.className = ''
    this.classes = new Set()
    this.classList = { add: name => this.classes.add(name), remove: name => this.classes.delete(name), contains: name => this.classes.has(name), toggle: name => (this.classes.has(name) ? this.classes.delete(name) : this.classes.add(name)) }
  }
  append(...items) { for (const item of items) if (item !== null && item !== undefined && item !== false) { if (item instanceof HostNode) item.parent = this; this.children.push(item) } }
  replaceChildren(...items) { this.children = [] ; this.append(...items) }
  addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback) }
  removeEventListener() {}
  setAttribute(name, value) { this.attributes[name] = value }
  removeAttribute(name) { delete this.attributes[name] }
  remove() { this.removed = true; if (this.parent) { this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null } }
  showModal() { this.open = true }
  close() { this.open = false; this.emit('close') }
  emit(name) { for (const callback of this.listeners[name] || []) callback({ target: this, preventDefault() {} }) }
  // A page <dialog> is only mounted once show() appends it; dialogs must follow document.body.
  get isConnected() { let node = this; while (node.parent) node = node.parent; return node === body }
  get options() { return this.children }
  get selectedOptions() { return this.options.filter(option => option.selected) }
}
const oldDocument = globalThis.document, oldNode = globalThis.Node, oldLocation = globalThis.location, oldHistory = globalThis.history
const body = new HostNode('body'), head = new HostNode('head')
globalThis.Node = HostNode
globalThis.document = { body, head, activeElement: null, querySelector: () => null, createElement: tag => new HostNode(tag), createElementNS: (_, tag) => new HostNode(tag), createTextNode: text => { const node = new HostNode('#text'); node.textContent = String(text); return node }, createDocumentFragment: () => new HostNode('#fragment') }
globalThis.location = { pathname: '/', search: '', hash: '#goals' }
const setUrl = (_, __, url) => { const parsed = new URL(url, 'http://localhost'); Object.assign(globalThis.location, { pathname: parsed.pathname, search: parsed.search, hash: parsed.hash }) }
globalThis.history = { pushState: setUrl, replaceState: setUrl }
const flush = () => new Promise(resolve => setImmediate(resolve))
const walk = root => [root, ...root.children.flatMap(child => (child instanceof HostNode ? walk(child) : []))]
const findButton = (root, label) => walk(root).find(node => node.tagName === 'button' && String(node.textContent) === label) ?? null
// The leave confirm is the dialog that owns the accept button; a page dialog may have its own 取消.
const leaveDialog = acceptLabel => {
  const node = walk(body).find(item => item.tagName === 'dialog' && walk(item).some(child => child.tagName === 'button' && String(child.textContent) === acceptLabel))
  assert.ok(node, `leave confirm dialog offering ${acceptLabel}`)
  return label => {
    const target = walk(node).find(child => child.tagName === 'button' && String(child.textContent) === label)
    assert.ok(target, `button ${label}`)
    target.emit('click')
  }
}

const abortError = () => { const error = new Error('aborted'); error.name = 'AbortError'; return error }
const calls = []
function makeRead(routes, hang = []) {
  return (path, payload, signal) => new Promise((resolve, reject) => {
    calls.push({ path, payload, signal })
    if (signal?.aborted || hang.some(prefix => path.startsWith(prefix))) {
      if (signal?.aborted) return reject(abortError())
      signal?.addEventListener('abort', () => reject(abortError()))
      return
    }
    setImmediate(() => {
      const match = Object.keys(routes).find(prefix => path.startsWith(prefix))
      if (match === undefined) return reject(new Error(`unexpected request ${path}`))
      resolve(routes[match](path, payload))
    })
  })
}

const options = {
  actor: 'local-preview', actorNote: null, currency: { code: 'CNY', label: '人民币' }, businessTimeZone: 'Asia/Shanghai', businessDate: '2026-03-15', lastElapsedDay: '2026-03-13',
  currentYear: 2026, currentQuarter: 1, currentMonth: 3, years: [{ year: 2026, people: 1, participatingPeople: 1 }],
  people: [{ personId: 'p1', displayName: '张三', state: 'active', revision: 2, sourceIdentities: [] }],
  observedOwnerIdentities: { state: 'available', source: 'mart', rows: [], truncated: false, unavailableReason: null },
  limits: { maxPeoplePerWrite: 100, maxReasonLength: 500, maxAuditPageSize: 100, maxDisplayNameLength: 80, maxIdentityTextLength: 200, maxAmount: '9999999999999999.99', amountScale: 2, maxRangeDays: 366, yearFrom: 2000, yearTo: 2100 }, notes: [],
}
const dashboard = {
  scope: { year: 2026, quarter: 1, month: null, periodStart: '2026-01-01', periodEnd: '2026-03-31', goalMonths: [1, 2, 3], customRange: null, comparisonState: 'toDateProgress', comparisonReason: null, comparable: true, today: '2026-03-15', lastElapsedDay: '2026-03-13' },
  actualScope: { from: '2026-01-01', to: '2026-03-13', cutoff: '2026-03-13', state: 'partial', currency: 'CNY', coverage: { source: 'mart', state: 'partial', expectedDays: 72, coveredDays: 70, missingDates: ['2026-03-01'], asOf: null, note: null }, factRows: 10, mappedFactRows: 9 },
  people: [{ personId: 'p1', displayName: '张三', personState: 'active', participatingMonths: [1, 2, 3], goal: { comparable: true, months: [{ month: 1, salesTarget: '1000000.00', profitTarget: null, state: 'partial' }], salesTarget: '1000000.00', salesTargetState: 'complete', missingSalesMonths: [], profitTarget: null, profitTargetState: 'incomplete', missingProfitMonths: [1, 2, 3], state: 'incomplete' }, actual: { state: 'partialCoverage', months: [{ month: 1, sales: '500000.00', netProfit: null, state: 'complete' }], sales: '500000.00', netProfit: null, knownSalesSubtotal: '500000.00', knownNetProfitSubtotal: null, unknownMonths: [2, 3], partialMonths: [], reasons: [] }, completion: { sales: { rate: '0.5', state: 'ok', actual: '500000.00', target: '1000000.00' }, netProfit: { rate: null, state: 'targetUnset', actual: null, target: null } } }],
  team: { peopleCount: 1, goal: { salesTarget: '1000000.00', salesTargetState: 'complete', incompleteSalesPeople: [], profitTarget: null, profitTargetState: 'incomplete', incompleteProfitPeople: ['张三'], state: 'incomplete' }, actual: { state: 'partial', sales: null, netProfit: null, knownSalesSubtotal: '500000.00', knownNetProfitSubtotal: null, unknownPeople: ['张三'], partialPeople: [] }, completion: { sales: { rate: '0.5', state: 'ok', actual: '500000.00', target: '1000000.00' }, netProfit: { rate: null, state: 'targetUnset', actual: null, target: null } } },
  currency: { requested: null, applied: null, rateAsOf: null, rateSource: null, unavailableReason: null, rates: [] }, warnings: [], notes: [],
}
const listingOptions = { owners: { state: 'available', options: [{ id: 'o1', label: '张三', source: 'mart' }], unavailableReason: null }, statuses: { state: 'available', options: [{ id: 'active', label: '在售', source: 'mart' }], unavailableReason: null }, sites: { state: 'available', options: [{ id: 'm1', label: '站点', source: 'mart' }], unavailableReason: null }, asOf: null }
const listingRow = { listingId: 'l1', asin: 'B1', parentAsin: null, sku: 's1', msku: null, fnsku: null, title: '合成商品', imageUrl: null, brand: 'b', category: null, owner: '张三', productOwner: null, status: 'active', fulfillment: 'FBA', currency: 'CNY', price: '12.30', stock: 5, stockSnapshotDate: '2026-03-01', fees: null, length: null, width: null, height: null, dimensionUnit: null, weight: null, weightUnit: null, avgUnits7: '1.00', avgUnits15: null, avgUnits30: '2.00', rating: null, reviewCount: 3, siteId: 'm1', shopId: 'm1', groupId: 'l1' }
const listings = { rows: [listingRow], count: 1, page: 1, pageSize: 50, queryEcho: { displayCurrency: 'USD', text: '', asin: '', sku: '', owner: '', status: '', siteId: '', page: 1, pageSize: 50 }, source: 'mart.listings', asOf: null, warnings: [], conversion: { requested: 'USD', applied: 'CNY', rateAsOf: null, rateSource: 'x', unavailableReason: null } }
const shopOptions = { countries: { state: 'available', options: [{ id: 'US', label: '美国', source: 'mart' }], unavailableReason: null }, authorizationStates: { state: 'available', options: [{ id: 'ok', label: 'ok', source: 'mart' }], unavailableReason: null }, asOf: null }
const shops = { rows: [{ shopId: 'm1', shopName: '合成店铺', siteId: 'm1', country: 'US', marketId: 'm1', sellerId: 's1', warehouseAssociations: [], authorizationState: 'ok' }], count: 1, page: 1, pageSize: 50, queryEcho: { text: '', country: 'US', authorizationState: '', page: 1, pageSize: 50 }, source: 'mart.shops', asOf: null, warnings: [] }
const spSettings = { revision: '12', targetGroup: 'A组', knownOperators: ['张三'], selectedOperators: ['张三'], pendingOperators: [] }
const spMonths = { revision: '12', targetGroup: 'A组', months: [{ month: '2026-03', rowCount: 1 }] }
const spRows = { revision: '12', targetGroup: 'A组', month: '2026-03', previousMonth: '2026-02', rows: [{ rowId: 'r1', importId: 'i1', sourceRow: 2, month: '2026-03', sequence: '1', sku: 's1', asin: 'a1', parentAsin: '', shop: 'sh', site: 'US', operatorName: '张三', operatorGroup: 'A组', previousOperator: null, previousStatus: 'matched', previousCandidates: [], skuConflict: false, asinConflict: false }], imports: [{ importId: 'i1', fileName: 'x.xlsx', rowCount: 1 }], totalRows: 1 }
const spRowDetail = { revision: '12', columns: [{ index: 1, name: '日期' }, { index: 2, name: '负责人' }], mapping: { date: 1, operatorName: 2 }, row: { rowId: 'r1', month: '2026-03', importId: 'i1' }, cells: ['2026-03-01', '张三'] }

// Synthetic upload transport: the import preview answers with canned data; any other write fails loudly.
// `fetch` is guarded so a real network path would fail the run instead of being attempted.
const spColumns = ['日期', '序号', 'SKU', 'ASIN', '店铺', '站点', '负责人', '分组'].map((name, index) => ({ index: index + 1, name }))
const spPreview = {
  revision: '12', fileName: 'synthetic.xlsx', targetGroup: 'A组', sheetName: 'Sheet1', headerRow: 1,
  totalRows: 2, retainedRows: 2, filteredRows: 0, sheets: ['Sheet1'], columns: spColumns,
  mapping: { date: 1, sequence: 2, sku: 3, asin: 4, shop: 5, site: 6, operatorName: 7, operatorGroup: 8 },
  errors: [], missingFields: [], months: [{ month: '2026-03', incomingRows: 2, existingRows: 1 }],
  newOperators: [], discoveredOperators: ['张三'], sampleRows: [],
}
const transportCalls = []
let fetchCalls = 0
const oldFetch = globalThis.fetch
globalThis.fetch = () => { fetchCalls += 1; throw new Error('synthetic test: no network') }
const transport = {
  request: async options => {
    transportCalls.push(options)
    if (options.method === 'POST' && options.path === '/api/sales-personnel/imports/preview') return spPreview
    throw new Error(`unexpected transport write ${options.method} ${options.path}`)
  },
}

const goalsPlan = {
  year: 2026,
  people: [{
    personId: 'p1', displayName: '张三', revision: 2,
    months: [{ month: 1, salesTarget: '1000000.00', profitTarget: null, state: 'partial' }, { month: 2, salesTarget: null, profitTarget: null, state: 'empty' }, { month: 3, salesTarget: null, profitTarget: null, state: 'empty' }],
    participatingMonths: [1, 2, 3], transferredMonths: [],
    quarters: [{ quarter: 1, salesTarget: '1000000.00', salesTargetState: 'complete', missingSalesMonths: [], profitTarget: null, profitTargetState: 'empty', missingProfitMonths: [] }],
    yearTotal: { salesTarget: '1000000.00', salesTargetState: 'complete', missingSalesMonths: [], profitTarget: null, profitTargetState: 'empty', missingProfitMonths: [] },
  }],
  team: { peopleCount: 1, salesTarget: '1000000.00', salesTargetState: 'complete', incompleteSalesPeople: [], profitTarget: null, profitTargetState: 'empty', incompleteProfitPeople: ['张三'] },
  transferHistory: 'notProvided',
}

const routes = {
  '/api/performance-goals/options': () => options,
  '/api/performance-goals/dashboard': () => dashboard,
  '/api/performance-goals/plan/2026': () => goalsPlan,
  '/api/listings/options': () => listingOptions,
  '/api/listings?': () => listings,
  '/api/shops/options': () => shopOptions,
  '/api/shops?': () => shops,
  '/api/sales-personnel/settings': () => spSettings,
  '/api/sales-personnel/months': () => spMonths,
  '/api/sales-personnel/rows?': () => spRows,
  '/api/sales-personnel/rows/r1': () => spRowDetail,
}

try {
  const main = new HostNode('main')
  const read = makeRead(routes, ['/api/performance-goals/dashboard'])
  const pages = createPages(main, read, transport)
  assert.deepEqual(Object.keys(pages).sort(), ['goals', 'listings', 'personnel', 'shops'])
  for (const page of Object.values(pages)) assert.equal(typeof page.enter, 'function') && assert.equal(typeof page.stop, 'function')
  for (const page of [pages.goals, pages.personnel]) assert.equal(typeof page.canLeave, 'function')

  // goals: namespaced URL restore, read paths, pending read aborted and host/dialog cleanup on stop
  globalThis.location.search = '?cur=EUR&pg.tab=dashboard&pg.q=3&pg.from=2026-08-01&pg.to=2026-08-20'
  pages.goals.enter()
  await flush(); await flush()
  assert.ok(calls.some(call => call.path === '/api/performance-goals/options'))
  const dashCall = calls.find(call => call.path.startsWith('/api/performance-goals/dashboard'))
  assert.ok(dashCall.path.includes('year=2026') && dashCall.path.includes('quarter=3'), dashCall.path)
  assert.ok(globalThis.location.search.includes('cur=EUR'), globalThis.location.search)

  // goals dashboard custom range: the field must own real date inputs mounted as children of an inline
  // row (never an array stringified into the field text). Editing the dates alone sends no query;
  // applying a valid interval sends exactly the entered from/to; a reversed interval is reported locally.
  const dashboardCalls = () => calls.filter(call => call.path.startsWith('/api/performance-goals/dashboard'))
  const rangeRowOf = () => walk(main).find(node => node.className === 'md-inline' && node.children.some(child => child.attributes?.['aria-label'] === '区间开始')) ?? null
  const dashboardForm = () => walk(main).find(node => node.tagName === 'form' && String(node.className).includes('md-toolbar')) ?? null
  const rangeRow = rangeRowOf()
  assert.ok(rangeRow, 'custom-range row mounted')
  assert.equal(rangeRow.textContent, '', 'custom-range row holds children instead of a stringified array')
  assert.equal(rangeRow.children.length, 2, 'custom-range row holds exactly the two date inputs')
  const [rangeFrom, rangeTo] = rangeRow.children
  assert.equal(rangeFrom.tagName, 'input')
  assert.equal(rangeFrom.type, 'date', 'custom range start is a date control')
  assert.equal(rangeFrom.attributes['aria-label'], '区间开始')
  assert.equal(rangeFrom.value, '2026-08-01', 'custom range start restores the stored date')
  assert.equal(rangeTo.tagName, 'input')
  assert.equal(rangeTo.type, 'date', 'custom range end is a date control')
  assert.equal(rangeTo.attributes['aria-label'], '区间结束')
  assert.equal(rangeTo.value, '2026-08-20', 'custom range end restores the stored date')
  assert.equal(rangeRow.parent.tagName, 'label', 'custom-range row is the field control')
  assert.equal(rangeRow.parent.children[0].textContent, '自定义区间', 'custom-range field keeps its label')
  const rangeCallsBefore = dashboardCalls().length
  rangeFrom.value = '2026-08-02'
  rangeFrom.emit('change')
  rangeTo.value = '2026-08-19'
  rangeTo.emit('change')
  await flush()
  assert.equal(dashboardCalls().length, rangeCallsBefore, 'editing the dates alone sends no query')
  assert.ok(dashboardForm(), 'dashboard toolbar form mounted')
  dashboardForm().emit('submit')
  await flush(); await flush()
  const appliedQuery = new URLSearchParams(dashboardCalls().slice(-1)[0].path.split('?')[1] ?? '')
  assert.equal(dashboardCalls().length, rangeCallsBefore + 1, 'applying the custom interval reads once')
  assert.equal(appliedQuery.get('from'), '2026-08-02', 'applied custom interval carries the entered start')
  assert.equal(appliedQuery.get('to'), '2026-08-19', 'applied custom interval carries the entered end')
  const appliedRow = rangeRowOf()
  assert.ok(appliedRow, 'custom-range row re-mounted after applying')
  assert.equal(appliedRow.children[0].value, '2026-08-02', 'the applied start survives the rerender')
  assert.equal(appliedRow.children[1].value, '2026-08-19', 'the applied end survives the rerender')
  appliedRow.children[0].value = '2026-08-10'
  appliedRow.children[0].emit('change')
  appliedRow.children[1].value = '2026-08-01'
  appliedRow.children[1].emit('change')
  const invalidCallsBefore = dashboardCalls().length
  dashboardForm().emit('submit')
  await flush()
  assert.equal(dashboardCalls().length, invalidCallsBefore, 'a reversed custom interval sends no query')
  assert.ok(walk(main).some(node => node.tagName === 'p' && String(node.textContent) === '起始日期不能晚于结束日期。'), 'a reversed custom interval is reported locally')
  pages.goals.stop()
  assert.ok(dashCall.signal.aborted)
  assert.equal(main.children.length, 0)
  await flush()
  pages.goals.enter()
  await flush()
  pages.goals.stop()
  assert.equal(main.children.length, 0)

  // listings: stored currency/page restored, options + list requested, no cross-namespace clobber
  globalThis.location.search = '?pg.year=2025&lst.cur=USD&lst.page=2'
  calls.length = 0
  pages.listings.enter()
  await flush(); await flush()
  assert.ok(calls.some(call => call.path === '/api/listings/options'))
  const listCall = calls.find(call => call.path.startsWith('/api/listings?'))
  assert.ok(listCall.path.includes('displayCurrency=USD') && listCall.path.includes('page=2'), listCall.path)
  assert.ok(globalThis.location.search.includes('pg.year=2025'))
  pages.listings.stop()
  assert.equal(main.children.length, 0)

  // shops: country filter restored
  globalThis.location.search = '?shp.country=US'
  calls.length = 0
  pages.shops.enter()
  await flush(); await flush()
  const shopCall = calls.find(call => call.path.startsWith('/api/shops?'))
  assert.ok(shopCall.path.includes('country=US'), shopCall.path)
  pages.shops.stop()
  assert.equal(main.children.length, 0)

  // personnel: month/mode restored, rows identity kept, no writes during mount
  globalThis.location.search = '?sp.mode=sku&sp.month=2026-03'
  calls.length = 0
  pages.personnel.enter()
  await flush(); await flush(); await flush()
  assert.ok(calls.some(call => call.path === '/api/sales-personnel/settings'))
  assert.ok(calls.some(call => call.path === '/api/sales-personnel/months'))
  const rowsCall = calls.find(call => call.path.startsWith('/api/sales-personnel/rows?'))
  assert.ok(rowsCall.path.includes('month=2026-03'), rowsCall.path)
  assert.ok(calls.every(call => call.payload === null))
  pages.personnel.stop()
  assert.equal(main.children.length, 0)
  assert.equal(body.children.length, 0, 'dialogs removed on stop')
  // canLeave contract (goals): a real unsaved target draft declines a shell leave, an accepted leave
  // permits it; neither path sends a request and neither clears the draft before stop().
  globalThis.location.search = '?pg.tab=plan&pg.year=2026'
  calls.length = 0
  pages.goals.enter()
  await flush(); await flush(); await flush()
  assert.equal(await pages.goals.canLeave(), true, 'clean goals page leaves without asking')
  const salesInput = walk(main).find(node => node.tagName === 'input' && node.attributes['aria-label'] === '张三 1月 销售目标（W）')
  assert.ok(salesInput, 'plan cell input rendered')
  salesInput.value = '150'
  salesInput.emit('input')
  const goalCallsBefore = calls.length
  const goalDecline = pages.goals.canLeave()
  await flush()
  leaveDialog('放弃并离开')('取消')
  assert.equal(await goalDecline, false, 'dirty goal draft declines the leave')
  assert.equal(calls.length, goalCallsBefore, 'declining a leave sends no request')
  assert.ok(globalThis.location.search.includes('pg.tab=plan'), 'declined leave keeps the page URL state')
  assert.ok(walk(main).some(node => node.tagName === 'input' && node.value === '150' && node.attributes['aria-label'] === '张三 1月 销售目标（W）'), 'declined leave keeps the draft')
  const goalAccept = pages.goals.canLeave()
  await flush()
  leaveDialog('放弃并离开')('放弃并离开')
  assert.equal(await goalAccept, true, 'accepted leave permits navigation')
  pages.goals.stop()
  assert.equal(main.children.length, 0)
  assert.equal(await pages.goals.canLeave(), true, 'stopped goals page has nothing to protect')

  // canLeave contract (personnel): an unsaved allocation-settings edit declines, accepted leave permits;
  // the dialog is left alone until the shell actually stops the page.
  globalThis.location.search = '?sp.month=2026-03'
  calls.length = 0
  pages.personnel.enter()
  await flush(); await flush(); await flush()
  assert.equal(await pages.personnel.canLeave(), true, 'clean personnel page leaves without asking')
  findButton(main, '分配设置').emit('click')
  const groupInput = walk(body).find(node => node.tagName === 'input' && node.attributes['aria-label'] === '目标分组')
  assert.ok(groupInput, 'settings dialog field rendered')
  // The new-operator control must be a real child row, not a stringified array in the field text.
  const customInput = walk(body).find(node => node.tagName === 'input' && node.attributes['aria-label'] === '新增负责人')
  assert.ok(customInput, 'new-operator input mounted')
  const customRow = customInput.parent
  assert.equal(customRow.className, 'md-inline', 'new-operator row is the inline container')
  assert.equal(customRow.textContent, '', 'new-operator row holds children instead of a string')
  assert.ok(customRow.children.some(node => node.tagName === 'button' && String(node.textContent) === '加入'), 'add button is a child of the new-operator row')
  groupInput.value = 'B组'
  groupInput.emit('input')
  const rosterCallsBefore = calls.length
  const personnelDecline = pages.personnel.canLeave()
  await flush()
  leaveDialog('放弃并离开')('取消')
  assert.equal(await personnelDecline, false, 'dirty settings edit declines the leave')
  assert.equal(calls.length, rosterCallsBefore, 'declining a leave sends no request')
  assert.ok(walk(body).some(node => node.tagName === 'input' && node.value === 'B组'), 'declined leave keeps the edited settings')
  const personnelAccept = pages.personnel.canLeave()
  await flush()
  leaveDialog('放弃并离开')('放弃并离开')
  assert.equal(await personnelAccept, true, 'accepted leave permits navigation')
  assert.equal(calls.length, rosterCallsBefore, 'accepting a leave sends no request')
  pages.personnel.stop()
  assert.equal(main.children.length, 0)
  assert.equal(body.children.length, 0, 'dialogs removed on stop')
  assert.equal(await pages.personnel.canLeave(), true, 'stopped personnel page has nothing to protect')

  // Import dialog (personnel.js): the file picker, preview button and replace/append choices are real child
  // rows, never arrays stringified into the field text; a staged synthetic File drives the preview transport
  // only, and a declined canLeave keeps the staged draft. No network and no real write happens here.
  globalThis.location.search = '?sp.month=2026-03'
  calls.length = 0
  pages.personnel.enter()
  await flush(); await flush(); await flush()
  findButton(main, '导入 XLSX').emit('click')
  assert.equal(await pages.personnel.canLeave(), true, 'an untouched import dialog does not block a leave')
  const importInput = walk(body).find(node => node.tagName === 'input' && node.attributes['aria-label'] === '选择 XLSX')
  assert.ok(importInput, 'import dialog mounts its file input')
  const fileRow = importInput.parent
  assert.equal(fileRow.className, 'md-inline', 'file picker row is the inline container')
  assert.equal(fileRow.textContent, '', 'file picker row holds children instead of a stringified array')
  assert.ok(fileRow.children.some(node => node.tagName === 'button' && String(node.textContent) === '生成预览'), 'preview button is a child of the file picker row')
  assert.equal(findButton(body, '生成预览').disabled, true, 'a fresh import dialog cannot preview without a file')
  importInput.files = [new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], 'synthetic.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })]
  importInput.emit('change')
  const previewButton = findButton(body, '生成预览')
  assert.ok(previewButton && !previewButton.disabled, 'the staged file enables the preview button')
  previewButton.emit('click')
  await flush(); await flush()
  assert.equal(transportCalls.length, 1, 'the preview is the only transport write')
  assert.equal(transportCalls[0].method, 'POST')
  assert.equal(transportCalls[0].path, '/api/sales-personnel/imports/preview')
  assert.equal(transportCalls[0].form.get('file')?.name, 'synthetic.xlsx', 'the preview carries the staged File')
  assert.equal(transportCalls[0].form.get('mode'), null, 'a preview never sends a commit mode')
  const replaceLabel = walk(body).find(node => node.tagName === 'span' && String(node.textContent) === '替换已有月份')
  const appendLabel = walk(body).find(node => node.tagName === 'span' && String(node.textContent) === '追加到已有月份')
  assert.ok(replaceLabel && appendLabel, 'replace/append choices rendered')
  const choiceRow = replaceLabel.parent.parent
  assert.equal(choiceRow.className, 'md-inline', 'replace/append row is the inline container')
  assert.equal(choiceRow.textContent, '', 'replace/append row holds children instead of a stringified array')
  assert.equal(appendLabel.parent.parent, choiceRow, 'both choices are children of the same row')
  replaceLabel.parent.children[0].checked = true
  replaceLabel.parent.children[0].emit('change')
  const checkedInput = () => walk(body).find(node => node.tagName === 'input' && node.type === 'checkbox' && node.checked === true) ?? null
  assert.ok(checkedInput(), 'the replace choice is selected')
  const importCallsBefore = transportCalls.length
  const importDecline = pages.personnel.canLeave()
  await flush()
  leaveDialog('放弃并离开')('取消')
  assert.equal(await importDecline, false, 'a staged import declines the leave')
  assert.equal(transportCalls.length, importCallsBefore, 'declining a leave sends no request')
  assert.ok(!findButton(body, '生成预览')?.disabled, 'the declined leave keeps the staged file')
  assert.ok(checkedInput(), 'the declined leave keeps the chosen conflict mode')
  const importAccept = pages.personnel.canLeave()
  await flush()
  leaveDialog('放弃并离开')('放弃并离开')
  assert.equal(await importAccept, true, 'an accepted import leave permits navigation')
  findButton(body, '关闭').emit('click')
  const rowCallsBefore = calls.length
  findButton(main, '编辑').emit('click')
  await flush(); await flush()
  const dateInput = walk(body).find(node => node.tagName === 'input' && node.attributes['aria-label'] === '日期')
  assert.ok(dateInput, 'row editor cell rendered')
  dateInput.value = '2026-04-01'
  dateInput.emit('input')
  const rowDecline = pages.personnel.canLeave()
  await flush()
  leaveDialog('放弃并离开')('取消')
  assert.equal(await rowDecline, false, 'an edited row cell declines the leave')
  const rowAccept = pages.personnel.canLeave()
  await flush()
  leaveDialog('放弃并离开')('放弃并离开')
  assert.equal(await rowAccept, true, 'accepted leave permits navigation')
  assert.equal(calls.length, rowCallsBefore + 1, 'row reads only: no write request from the leave checks')
  assert.ok(calls.slice(-1)[0].payload === null && calls.slice(-1)[0].path === '/api/sales-personnel/rows/r1', 'row editor read only')
  pages.personnel.stop()
  assert.equal(main.children.length, 0)
  assert.equal(body.children.length, 0)
  assert.equal(fetchCalls, 0, 'the whole run never reached the network')
  assert.equal(transportCalls.length, 1, 'only the synthetic preview upload left the page')
  assert.deepEqual(transportCalls.map(call => `${call.method} ${call.path}`), ['POST /api/sales-personnel/imports/preview'])

  console.log('masterdata synthetic checks passed')
} finally {
  globalThis.document = oldDocument
  globalThis.Node = oldNode
  globalThis.location = oldLocation
  globalThis.history = oldHistory
  globalThis.fetch = oldFetch
}