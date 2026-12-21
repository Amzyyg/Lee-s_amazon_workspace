// Operations Overview: production parsers (nullable month, zero target, partial/known subtotal, filtered scope, strict
// echo) and the production /overview desk's request isolation (default period workspace vs lazy legacy desks).
// All values are synthetic. Fetch is stubbed; no network, browser, database or live API is used.
import assert from 'node:assert/strict'
import { it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { ApiError } from '../src/api/http'
import { fetchOperationsPeriod, parseOperationsMonthly, parseOperationsPeriod } from '../src/api/operationsOverview'
import OverviewView from '../src/views/overview/OverviewView.vue'
import {
  addDays,
  calendarDates,
  customRangeIssue,
  inclusiveDays,
  money,
  operatorTargetText,
  opsErrorText,
  overallTargetText,
  parseIsoDate,
  percent,
  resolveMonthlyAnchor,
  resolvePresetRange,
  shanghaiToday,
  sortRows,
  units,
} from '../src/views/overview/operations/opsModel'
import { t } from '../src/i18n'
import { categoryDisplayName } from '../src/utils/categoryLabel'
import { stockCategoryBars } from '../src/views/overview/overviewCharts'
import { hangingResponse, jsonResponse, sleep, stubFetch } from './helpers'

const metrics = (o: Record<string, unknown> = {}) => ({ sales: null, netProfit: null, netProfitRate: null, units: null, adSpend: null, tacos: null, ...o })
const dist = (o: Record<string, unknown> = {}) => ({ ...metrics(), unitsShare: null, salesShare: null, netProfitShare: null, ...o })
const goal = (o: Record<string, unknown> = {}) => ({ ...metrics(), salesTarget: null, netProfitTarget: null, salesCompletionRate: null, netProfitCompletionRate: null, ...o })

function periodBody(filters: Record<string, string>, o: Record<string, unknown> = {}): Record<string, unknown> {
  const f: Record<string, string> = { ...filters, owner: filters.owner ?? '' }
  return {
    filters: f, currency: 'CNY', dataStatus: 'partial',
    summary: metrics({ sales: '12345678901234567.89', netProfit: '-10.50', netProfitRate: '-0.0000000000000000850', units: '1234.500', adSpend: '0.00', tacos: null }),
    trend: [{ date: f.startDate, sales: '10.00', netProfit: null, netProfitRate: null }],
    sites: [
      { id: 'SYN-S1', shop: '01', siteCode: 'SYN-A', siteName: 'Synthetic A', metrics: dist({ sales: '5.00', salesShare: '0.5' }) },
      { id: 'SYN-S2', shop: '12', siteCode: 'SYN-B', siteName: 'Synthetic B', metrics: dist({ sales: null }) },
      { id: 'SYN-S3', shop: '12', siteCode: 'SYN-C', siteName: 'Synthetic C', metrics: dist({ sales: '-1.00' }) },
    ],
    categories: [{ id: 'SYN-K1', group: 'tools', label: 'Unclassified', metrics: dist({ sales: '0' }) }],
    coverage: { startDate: f.startDate, endDate: null, missingDates: [f.endDate] },
    warnings: ['SYN warning'],
    owners: [],
    ...o,
  }
}

function monthlyBody(filters: Record<string, string>, o: Record<string, unknown> = {}): Record<string, unknown> {
  const full = filters.category === 'all' && filters.shop === 'all'
  return {
    filters, currency: 'CNY', actualRange: null, comparisonState: 'notStarted', dataStatus: 'empty',
    overall: goal({ salesTarget: full ? '100.00' : null }),
    operators: [
      { id: 'SYN-P1', name: 'Synthetic owner', assignmentStatus: 'assigned', hasMonthlyTarget: true, targetScopeMatches: full, actualState: 'notStarted', knownActuals: { sales: null, netProfit: null }, metrics: goal({ salesTarget: full ? '0.00' : null }) },
      { id: '1001', name: '', assignmentStatus: 'assigned', hasMonthlyTarget: false, targetScopeMatches: true, actualState: 'partialCoverage', knownActuals: { sales: '7.25', netProfit: '-1.00' }, metrics: goal({ units: '3' }) },
      { id: '__unassigned__', name: '', assignmentStatus: 'unassigned', hasMonthlyTarget: false, targetScopeMatches: false, actualState: 'unknown', knownActuals: { sales: null, netProfit: null }, metrics: goal() },
    ],
    targetsStatus: full ? 'configured' : 'not_applicable', personnelStatus: 'partial',
    coverage: { startDate: null, endDate: null, missingDates: [] }, warnings: [],
    ...o,
  }
}

it('period parser keeps exact decimals, nulls and identities and rejects foreign echoes or loose shapes', () => {
  const req = { startDate: '2026-11-01', endDate: '2026-11-30', category: 'all', shop: 'all', owner: '' } as const
  const parsed = parseOperationsPeriod(periodBody({ ...req }), req)
  assert.equal(parsed.summary.sales, '12345678901234567.89')
  assert.equal(money(parsed.summary.sales), '¥12,345,678,901,234,567.89')
  assert.equal(money(parsed.summary.adSpend), '¥0.00')
  assert.equal(money(parsed.summary.tacos), '—')
  assert.equal(units(parsed.summary.units), '1,234.5')
  assert.equal(parsed.coverage.endDate, null)
  // Exact sort: unknown last in both directions, negative kept in order.
  assert.deepEqual(sortRows(parsed.sites, { metric: 'sales', direction: 'desc' }).map((r) => r.id), ['SYN-S1', 'SYN-S3', 'SYN-S2'])
  assert.deepEqual(sortRows(parsed.sites, { metric: 'sales', direction: 'asc' }).map((r) => r.id), ['SYN-S3', 'SYN-S1', 'SYN-S2'])
  assert.throws(() => parseOperationsPeriod(periodBody({ ...req, category: 'hose' }), req), /filters\.category/)
  assert.throws(() => parseOperationsPeriod(periodBody({ ...req }, { summary: { sales: null } }), req), /summary\.netProfit/)
  assert.throws(() => parseOperationsPeriod(periodBody({ ...req }, { summary: metrics({ sales: 12.5 }) }), req), /summary\.sales/)
  assert.throws(() => parseOperationsPeriod(periodBody({ ...req }, { currency: 'USD' }), req), /currency/)
  const dup = periodBody({ ...req }) as { sites: unknown[] }
  assert.throws(() => parseOperationsPeriod({ ...dup, sites: [dup.sites[0], dup.sites[0]] }, req), /unique id/)
})

it('period parser reads owners and checks the owner echo', () => {
  const req = { startDate: '2026-11-01', endDate: '2026-11-30', category: 'all', shop: 'all', owner: '张三' } as const
  const body = periodBody({ ...req }, { owners: [{ name: '张三', sales: '12.50' }, { name: '李四', sales: null }] })
  const parsed = parseOperationsPeriod(body, req)
  assert.equal(parsed.filters.owner, '张三')
  assert.deepEqual(parsed.owners, [{ name: '张三', sales: '12.50' }, { name: '李四', sales: null }])
  assert.throws(() => parseOperationsPeriod(periodBody({ ...req, owner: '' }, { owners: [] }), req), /filters\.owner/)
  assert.throws(() => parseOperationsPeriod(periodBody({ ...req }, { owners: [{ name: '张三' }] }), req), /owners\[0\]\.sales/)
})

it('period request sends owner only when one is selected', async () => {
  const base = { startDate: '2026-11-01', endDate: '2026-11-30', category: 'all' as const, shop: 'all' as const }
  const net = stubFetch((call) => {
    const q = Object.fromEntries(new URL(call.url, 'http://test.invalid').searchParams.entries())
    return jsonResponse(periodBody(q))
  })
  try {
    await fetchOperationsPeriod({ ...base, owner: '' }, new AbortController().signal)
    await fetchOperationsPeriod({ ...base, owner: '张三' }, new AbortController().signal)
    const first = new URL(net.calls[0]!.url, 'http://test.invalid')
    const second = new URL(net.calls[1]!.url, 'http://test.invalid')
    assert.equal(first.searchParams.has('owner'), false)
    assert.equal(second.searchParams.get('owner'), '张三')
  } finally { net.restore() }
})

it('monthly parser: first-day null range, zero target, filtered scope, known subtotal and synthetic rows stay intact', () => {
  const req = { month: '2026-12', category: 'all', shop: 'all' } as const
  const parsed = parseOperationsMonthly(monthlyBody({ ...req }), req)
  assert.equal(parsed.actualRange, null)
  assert.equal(parsed.comparisonState, 'notStarted')
  assert.equal(parsed.dataStatus, 'empty')
  assert.deepEqual(parsed.operators.map((op) => op.id), ['SYN-P1', '1001', '__unassigned__'])
  const [owner, numeric, unassigned] = parsed.operators
  assert.equal(owner!.metrics.salesTarget, '0.00')
  assert.equal(owner!.metrics.salesCompletionRate, null) // zero target: no rate
  assert.equal(operatorTargetText(owner!, owner!.metrics.salesTarget, parsed.targetsStatus), '¥0.00')
  assert.equal(numeric!.metrics.sales, null)
  assert.equal(numeric!.knownActuals.sales, '7.25') // subtotal kept separately, not promoted to the full actual
  assert.equal(numeric!.metrics.units, '3')
  assert.equal(operatorTargetText(numeric!, null, parsed.targetsStatus), t('opov.target.notSet'))
  assert.equal(unassigned!.assignmentStatus, 'unassigned')
  assert.equal(overallTargetText(parsed.overall.salesTarget, parsed.targetsStatus), '¥100.00')

  const subsetReq = { month: '2026-12', category: 'hose', shop: '01' } as const
  const subset = parseOperationsMonthly(monthlyBody({ ...subsetReq }), subsetReq)
  assert.equal(subset.targetsStatus, 'not_applicable')
  assert.equal(subset.operators[0]!.hasMonthlyTarget, true)
  assert.equal(operatorTargetText(subset.operators[0]!, null, subset.targetsStatus), t('opov.target.notApplicable'))
  assert.equal(overallTargetText(subset.overall.salesTarget, subset.targetsStatus), t('opov.target.notApplicable'))

  const progress = parseOperationsMonthly(monthlyBody({ ...req }, {
    actualRange: { startDate: '2026-12-01', endDate: '2026-12-02' }, comparisonState: 'toDateProgress', dataStatus: 'partial',
    overall: goal({ netProfit: '-5.00', salesCompletionRate: '1.2500', salesTarget: null }),
  }), req)
  assert.equal(percent(progress.overall.salesCompletionRate), '125.00%')
  assert.equal(money(progress.overall.netProfit), '-¥5.00')
  assert.equal(overallTargetText(progress.overall.salesTarget, progress.targetsStatus), t('opov.target.notComparable'))

  assert.throws(() => parseOperationsMonthly(monthlyBody({ ...req }, { comparisonState: 'toDateProgress' }), req), /comparisonState/)
  assert.throws(() => parseOperationsMonthly(monthlyBody({ ...req, month: '2026-11' }), req), /filters\.month/)
  assert.throws(() => parseOperationsMonthly(monthlyBody({ ...req }, { operators: [{ id: 'SYN', name: 'x' }] }), req), /operators\[0\]/)
})

it('reference date presets, uncapped custom range, monthly anchor and error codes', () => {
  assert.deepEqual(resolvePresetRange('last7', '2026-12-03'), { startDate: '2026-11-26', endDate: '2026-12-02', dayCount: 7 })
  assert.deepEqual(resolvePresetRange('last30', '2026-12-03'), { startDate: '2026-11-03', endDate: '2026-12-02', dayCount: 30 })
  assert.deepEqual(resolvePresetRange('thisMonth', '2026-12-03'), { startDate: '2026-12-01', endDate: '2026-12-03', dayCount: 3 })
  assert.deepEqual(resolvePresetRange('lastMonth', '2026-03-01'), { startDate: '2026-02-01', endDate: '2026-02-28', dayCount: 28 })
  assert.equal(customRangeIssue('2019-01-01', '2026-12-03', '2026-12-03'), null)
  assert.equal(customRangeIssue('2026-12-01', '2026-12-04', '2026-12-03'), 'opov.date.future')
  assert.equal(customRangeIssue('2026-12-02', '2026-12-01', '2026-12-03'), 'opov.date.order')
  assert.equal(customRangeIssue('2026-02-30', '2026-03-01', '2026-12-03'), 'opov.date.invalid')
  assert.deepEqual(resolveMonthlyAnchor('custom', '2026-12-03'), { month: '2026-12', independentOfPeriod: true })
  assert.deepEqual(resolveMonthlyAnchor('last7', '2026-12-01'), { month: '2026-12', independentOfPeriod: false })
  // Early four-digit years stay literal (no 19xx remap) and are formatted with a padded year; no span cap.
  assert.equal(parseIsoDate('0099-03-01')?.getUTCFullYear(), 99)
  assert.equal(parseIsoDate('0099-02-29'), null)
  assert.equal(parseIsoDate('0000-01-01'), null)
  assert.equal(addDays('0099-12-31', 1), '0100-01-01')
  assert.equal(addDays('0001-01-01', 0), '0001-01-01')
  assert.equal(inclusiveDays('0004-02-28', '0004-03-01'), 3)
  assert.deepEqual(calendarDates('0050-12-31', '0051-01-01'), ['0050-12-31', '0051-01-01'])
  assert.equal(customRangeIssue('0050-01-01', '2026-12-03', '2026-12-03'), null)
  const goals = new ApiError('unavailable', 'x', 503, null, 'GOALS_UNAVAILABLE', 'Goal store missing')
  assert.equal(opsErrorText(goals), `${t('opov.error.goalsUnavailable')} · Goal store missing`)
  assert.equal(opsErrorText(new ApiError('http', 'HTTP 400', 400, null, 'INVALID_REQUEST', null)), t('opov.error.invalidRequest'))
})

// ---------------------------------------------------------------- production desk mount
interface N { tag: string; props: Record<string, unknown>; children: N[]; parent: N | null; style: { display: string }; text?: string; value?: string; options: unknown[]; addEventListener: () => void; removeEventListener: () => void }
const node = (tag: string): N => ({ tag, props: {}, children: [], parent: null, style: { display: '' }, options: [], addEventListener() {}, removeEventListener() {} })
function remove(n: N) { if (n.parent) { n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null } }
const host = createRenderer<N, N>({
  createElement: node, createText: (text) => ({ ...node('#text'), text }), createComment: () => node('#comment'),
  setText(n, text) { n.text = text }, setElementText(n, text) { n.children = []; n.text = text }, patchProp(n, key, _prev, value) { n.props[key] = value },
  parentNode: n => n.parent, nextSibling: n => n.parent?.children[n.parent.children.indexOf(n) + 1] ?? null,
  insert(n, p, anchor) { remove(n); n.parent = p; const i = anchor ? p.children.indexOf(anchor) : -1; p.children.splice(i < 0 ? p.children.length : i, 0, n) }, remove,
  insertStaticContent(_, p, anchor) { const n = node('#static'); n.parent = p; const i = anchor ? p.children.indexOf(anchor) : -1; p.children.splice(i < 0 ? p.children.length : i, 0, n); return [n, n] },
})
const all = (root: N): N[] => [root, ...root.children.flatMap(all)]
const textOf = (n: N): string => (n.text ?? '') + n.children.map(textOf).join('')
const EL_STUBS = ['ElConfigProvider', 'ElButton', 'ElTag', 'ElSelect', 'ElOption', 'ElRadioGroup', 'ElRadioButton', 'ElButtonGroup', 'ElCheckbox', 'ElSwitch', 'ElDatePicker', 'ElTooltip', 'ElSkeleton', 'ElSkeletonItem', 'ElIcon']

/** Mounts the production desk with the operations reads answered from the request echo; legacy reads hang. */
async function mountDesk(monthlyOverrides: (month: string) => Record<string, unknown> = () => ({})) {
  const router = createRouter({ history: createMemoryHistory(), routes: ['overview', 'overview-anomalies', 'performance-goals', 'adv-campaigns'].map(name => ({ path: '/' + name, name, component: OverviewView })) })
  await router.push('/overview'); await router.isReady()
  const net = stubFetch((call) => {
    const url = new URL(call.url, 'http://test.invalid')
    const q = Object.fromEntries(url.searchParams.entries())
    if (url.pathname === '/api/operations/overview') return jsonResponse(periodBody(q, { dataStatus: 'empty', trend: [], sites: [], categories: [] }))
    if (url.pathname === '/api/operations/overview/monthly') return jsonResponse(monthlyBody(q, monthlyOverrides(q.month!)))
    return hangingResponse()
  })
  const root = node('root'), app = host.createApp(OverviewView)
  app.use(router)
  for (const name of EL_STUBS) app.component(name, defineComponent({ setup: (_, { slots }) => () => h(name, {}, slots.default?.()) }))
  const get = (key: string, value: string) => { const n = all(root).find(x => x.props[key] === value); assert.ok(n, `${key}=${value}`); return n }
  const urls = () => net.calls.map(c => new URL(c.url, 'http://test.invalid'))
  const click = async (key: string, value: string) => { (get(key, value).props.onClick as () => void)(); await nextTick() }
  const type = async (which: 'start' | 'end', value: string) => { (get('data-custom', which).props.onInput as (e: unknown) => void)({ target: { value } }); await nextTick() }
  const settle = async () => { await sleep(0); await nextTick(); await sleep(0); await nextTick() }
  app.mount(root); await settle()
  return { router, net, root, app, get, urls, click, type, settle, ops: () => urls().filter(u => u.pathname.startsWith('/api/operations/')) }
}

it('hidden or departed period workspace never fires its pending custom-input read; return reads only the missing key', async () => {
  const desk = await mountDesk()
  const month = shanghaiToday().slice(0, 7)
  try {
    assert.equal(desk.ops().length, 2)
    await desk.click('data-preset', 'custom')
    assert.equal(desk.ops().length, 2) // same range as the held result: nothing to read
    const start = addDays(`${month}-01`, -1)
    await desk.type('start', start) // debounced read pending
    await desk.click('data-workspace', 'ads') // hidden before the debounce elapses
    await sleep(320); await desk.settle()
    assert.equal(desk.ops().length, 2)
    await desk.click('data-workspace', 'period'); await desk.settle()
    const ops = desk.ops()
    assert.equal(ops.length, 3)
    assert.equal(ops[2]!.pathname, '/api/operations/overview') // monthly key unchanged: not re-read
    assert.equal(ops[2]!.searchParams.get('startDate'), start)
    // Route departure (route name changes before unmount): a pending read never starts, nor does any legacy read.
    const before = desk.net.calls.length
    await desk.type('start', addDays(`${month}-01`, -2))
    await desk.router.push('/overview-anomalies'); await nextTick()
    await sleep(320); await desk.settle()
    assert.equal(desk.net.calls.length, before)
    assert.ok(!desk.urls().some(u => u.pathname === '/api/inventory/reconciliation' || u.pathname === '/api/overview/query'))
  } finally { desk.app.unmount(); desk.net.restore() }
})

it('a Shanghai month rollover during a date edit re-reads monthly and never labels the old target with the new month', async () => {
  const RealDate = Date
  let now = RealDate.parse('2026-11-30T15:30:00Z') // Shanghai 2026-11-30 23:30
  class FakeDate extends RealDate {
    constructor(...args: unknown[]) { if (args.length === 0) super(now); else super(...(args as [number])) }
    static now(): number { return now }
  }
  globalThis.Date = FakeDate as DateConstructor
  let desk: Awaited<ReturnType<typeof mountDesk>> | null = null
  try {
    desk = await mountDesk((month) => ({ overall: goal({ salesTarget: month === '2026-11' ? '100.00' : '200.00' }) }))
    const kpiSub = () => textOf(all(desk!.root).find(x => x.props.class === 'ops-kpi__sub')!)
    const monthlyCalls = () => desk!.ops().filter(u => u.pathname.endsWith('/monthly'))
    assert.deepEqual(monthlyCalls().map(u => u.searchParams.get('month')), ['2026-11'])
    assert.ok(kpiSub().includes('11月') && kpiSub().includes('¥100.00'), kpiSub())
    // Ordinary date edits inside the same month: no monthly re-read.
    await desk.click('data-preset', 'custom')
    await desk.type('end', '2026-11-29'); await sleep(300); await desk.settle()
    assert.equal(monthlyCalls().length, 1)
    // The clock passes midnight into December; the next date edit moves the month key.
    now = RealDate.parse('2026-11-30T16:30:00Z') // Shanghai 2026-12-01 00:30
    await desk.type('end', '2026-11-30')
    assert.deepEqual(monthlyCalls().map(u => u.searchParams.get('month')), ['2026-11', '2026-12'])
    assert.ok(kpiSub().includes('12月') && !kpiSub().includes('¥100.00'), kpiSub()) // old target cleared, not relabelled
    await sleep(300); await desk.settle()
    assert.ok(kpiSub().includes('12月') && kpiSub().includes('¥200.00') && !kpiSub().includes('¥100.00'), kpiSub())
    assert.equal(monthlyCalls().length, 2)
    // Month's first day: null actual range / notStarted still keeps the goal rows.
    assert.ok(all(desk.root).some(x => x.props['data-monthly'] === 'overall'))
    assert.ok(all(desk.root).some(x => x.props['data-operator-id'] === 'SYN-P1'))
  } finally {
    desk?.app.unmount(); desk?.net.restore()
    globalThis.Date = RealDate
  }
})

it('default period launch reads only the two operations endpoints; legacy desks read lazily once and never when hidden', async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: ['overview', 'overview-anomalies', 'performance-goals', 'adv-campaigns'].map(name => ({ path: '/' + name, name, component: OverviewView })) })
  await router.push('/overview'); await router.isReady()
  const net = stubFetch((call) => {
    const url = new URL(call.url, 'http://test.invalid')
    const q = Object.fromEntries(url.searchParams.entries())
    if (url.pathname === '/api/operations/overview') return jsonResponse(periodBody(q, { dataStatus: 'empty', trend: [], sites: [], categories: [] }))
    if (url.pathname === '/api/operations/overview/monthly') return jsonResponse(monthlyBody(q))
    return hangingResponse()
  })
  const root = node('root'), app = host.createApp(OverviewView)
  app.use(router)
  for (const name of ['ElConfigProvider', 'ElButton', 'ElTag', 'ElSelect', 'ElOption', 'ElRadioGroup', 'ElRadioButton', 'ElButtonGroup', 'ElCheckbox', 'ElSwitch', 'ElDatePicker', 'ElTooltip', 'ElSkeleton', 'ElSkeletonItem', 'ElIcon']) {
    app.component(name, defineComponent({ setup: (_, { slots }) => () => h(name, {}, slots.default?.()) }))
  }
  const find = (key: string, value: string) => all(root).filter(x => x.props[key] === value)
  const get = (key: string, value: string) => { const n = find(key, value)[0]; assert.ok(n, `${key}=${value}`); return n }
  const urls = () => net.calls.map(c => new URL(c.url, 'http://test.invalid'))
  const paths = () => urls().map(u => u.pathname)
  const click = async (key: string, value: string) => { (get(key, value).props.onClick as () => void)(); await nextTick() }
  const settle = async () => { await sleep(0); await nextTick(); await sleep(0); await nextTick() }
  const today = shanghaiToday()
  const month = today.slice(0, 7)
  try {
    app.mount(root); await settle()
    assert.deepEqual([...paths()].sort(), ['/api/operations/overview', '/api/operations/overview/monthly'])
    const period0 = urls().find(u => u.pathname === '/api/operations/overview')!
    assert.deepEqual(Object.fromEntries(period0.searchParams), { startDate: `${month}-01`, endDate: today, category: 'all', shop: 'all' })
    const monthly0 = urls().find(u => u.pathname === '/api/operations/overview/monthly')!
    assert.deepEqual(Object.fromEntries(monthly0.searchParams), { month, category: 'all', shop: 'all' })
    // dataStatus 'empty' (no fact rows) keeps every returned operator and the labelled known subtotal.
    for (const id of ['SYN-P1', '1001', '__unassigned__']) assert.equal(find('data-operator-id', id).length, 1, id)
    assert.equal(all(root).filter(x => 'data-known-subtotal' in x.props).length, 1)

    // View-only display change: no request.
    await click('data-trend', 'netProfit'); await click('data-sort', 'tacos')
    assert.equal(net.calls.length, 2)
    // Period-only change: one period read, no monthly re-read.
    await click('data-preset', 'last7'); await settle()
    assert.equal(net.calls.length, 3); assert.equal(paths()[2], '/api/operations/overview')
    const last7 = resolvePresetRange('last7', today)
    assert.equal(urls()[2]!.searchParams.get('startDate'), last7.startDate)
    // Shared filter: both keys change.
    await click('data-category', 'hose'); await settle()
    assert.deepEqual(paths().slice(3).sort(), ['/api/operations/overview', '/api/operations/overview/monthly'])
    assert.ok(urls().slice(3).every(u => u.searchParams.get('category') === 'hose'))
    // Explicit refresh re-reads both even with unchanged keys.
    await click('data-action', 'refresh'); await settle()
    assert.deepEqual(paths().slice(5).sort(), ['/api/operations/overview', '/api/operations/overview/monthly'])
    assert.equal(net.calls.length, 7)
    assert.ok(!paths().some(p => p === '/api/overview/query' || p === '/api/ads/overview/query' || p === '/api/sales/options' || p === '/api/inventory/reconciliation'))

    // Legacy advertising desk: lazily mounted, reads ads + options only (never stock or reconciliation).
    await click('data-workspace', 'ads'); await settle()
    assert.deepEqual(paths().slice(7).sort(), ['/api/ads/overview/query', '/api/sales/options'])
    assert.equal(get('id', 'ov-period').style.display, 'none')
    // Stock desk: the old overview read (inventory) plus domestic (SKU) and FBA (warehouse) reconciliation only now.
    await click('data-workspace', 'stock'); await settle()
    assert.deepEqual(paths().slice(9).sort(), ['/api/inventory/reconciliation', '/api/inventory/reconciliation', '/api/overview/query'])
    const reconPairs = urls().slice(9)
      .filter(u => u.pathname === '/api/inventory/reconciliation')
      .map(u => `${u.searchParams.get('kind')}:${u.searchParams.get('groupBy')}:${u.searchParams.has('warehouseId')}`)
      .sort()
    assert.deepEqual(reconPairs, ['domestic:sku:false', 'fba:warehouse:false'])
    assert.equal(find('id', 'ov-stock').length, 1)
    assert.equal(get('id', 'ov-ads-desk').style.display, 'none')
    // Returning to visited desks with unchanged queries: no request, one legacy instance.
    await click('data-workspace', 'ads'); await click('data-workspace', 'period'); await click('data-workspace', 'stock'); await settle()
    assert.equal(net.calls.length, 12)
    assert.equal(find('id', 'ov-ads-desk').length, 1)
    assert.equal(get('id', 'ov-period').style.display, 'none')
  } finally { app.unmount(); net.restore() }
  assert.equal(net.calls.length, 12) // route departure starts nothing
})

it('categoryDisplayName strips leading ASCII code prefixes for display only and preserves full raw names in title/aria-label', async () => {
  assert.equal(categoryDisplayName('L-21-GF鼓风机'), '鼓风机')
  assert.equal(categoryDisplayName('4-工具品类'), '工具品类')
  assert.equal(categoryDisplayName('AZ01-其他'), '其他')
  assert.equal(categoryDisplayName('D-D-灯类'), '灯类')
  assert.equal(categoryDisplayName('P-P-手动工具'), '手动工具')
  assert.equal(categoryDisplayName('水管类目'), '水管类目')
  assert.equal(categoryDisplayName('L-21-GF'), 'L-21-GF')
  assert.equal(categoryDisplayName('AZ01-'), 'AZ01-')
  assert.equal(categoryDisplayName(''), '')
  assert.equal(categoryDisplayName('20V锂电电锤'), '20V锂电电锤')

  const bars = stockCategoryBars(
    [{ kind: 'category', key: 'cat-1', label: 'L-21-GF鼓风机', unitState: 'single', unitVariants: 1, unitReasonCode: null, rows: 2, metrics: { sellable: { value: '18', state: 'present' } } }],
    'sellable',
    '可售',
    '#48ad8d',
  )
  assert.equal(bars[0]?.label, '鼓风机')
  assert.equal(bars[0]?.tooltip[0], '鼓风机')
  assert.equal(bars[0]?.id, 'category:cat-1')

  const router = createRouter({ history: createMemoryHistory(), routes: ['overview', 'overview-anomalies', 'performance-goals', 'adv-campaigns'].map(name => ({ path: '/' + name, name, component: OverviewView })) })
  await router.push('/overview'); await router.isReady()
  const net = stubFetch((call) => {
    const url = new URL(call.url, 'http://test.invalid')
    const q = Object.fromEntries(url.searchParams.entries())
    if (url.pathname === '/api/operations/overview') {
      return jsonResponse(periodBody(q, {
        categories: [{ id: 'tools:category:L-21-GF鼓风机', group: 'tools', label: 'L-21-GF鼓风机', metrics: dist({ sales: '100.00', netProfit: '18.00', netProfitRate: '0.1800' }) }],
      }))
    }
    if (url.pathname === '/api/operations/overview/monthly') return jsonResponse(monthlyBody(q))
    return hangingResponse()
  })
  const root = node('root'), app = host.createApp(OverviewView)
  app.use(router)
  for (const name of EL_STUBS) app.component(name, defineComponent({ setup: (_, { slots }) => () => h(name, {}, slots.default?.()) }))
  try {
    app.mount(root)
    await sleep(0); await nextTick(); await sleep(0); await nextTick()
    const catTab = all(root).find(x => x.props['data-dist-tab'] === 'categories')
    assert.ok(catTab, 'category ranking tab switch exists')
    ;(catTab.props.onClick as () => void)(); await nextTick()
    const catPane = all(root).find(x => x.props['data-dist-pane'] === 'categories')
    assert.ok(catPane && catPane.style.display !== 'none', 'category ranking pane is active')
    const rowNode = all(catPane).find(x => x.props['data-row-id'] === 'tools:category:L-21-GF鼓风机')
    assert.ok(rowNode, 'category table row keeps raw id')
    const th = rowNode.children.find(x => x.tag === 'th')
    assert.equal(th?.props.title, 'L-21-GF鼓风机')
    assert.ok(String(th?.props['aria-label']).includes('L-21-GF鼓风机'))
    assert.ok(textOf(th!).includes('鼓风机') && !textOf(th!).includes('L-21-GF'))

    const matrixTab = all(root).find(x => x.props['data-dist-tab'] === 'matrix')
    assert.ok(matrixTab, 'margin matrix tab switch exists')
    ;(matrixTab.props.onClick as () => void)(); await nextTick()
    const matrixPane = all(root).find(x => x.props['data-dist-pane'] === 'matrix')
    assert.ok(matrixPane && matrixPane.style.display !== 'none', 'margin matrix pane is active')
    const heatCell = all(matrixPane).find(x => x.tag === 'button' && x.props.title === 'L-21-GF鼓风机')
    assert.ok(heatCell, 'heat cell carries full raw category name in title')
    assert.ok(String(heatCell.props['aria-label']).includes('L-21-GF鼓风机'))
    assert.ok(textOf(heatCell).includes('鼓风机') && !textOf(heatCell).includes('L-21-GF'))
  } finally { app.unmount(); net.restore() }
})
