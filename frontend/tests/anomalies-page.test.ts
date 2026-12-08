// Overview anomalies PAGE runtime (offline, DOM-free): the REAL AnomaliesView and its children are mounted into a tiny custom
// renderer (same technique as operations-top100-runtime.test.ts) with a memory-history router and a stubbed fetch, so the
// real adapter, request state machine and presentation run. Proves: one request per applied query and none by polling,
// stale results cleared and in-flight requests aborted on every query change, manual read-only refresh, zero vs missing,
// incomplete evaluation never presented as healthy, endpoint-unavailable / error / retry states. It does not prove visuals
// (no browser) or that any backend serves the endpoint. SYNTHETIC values only.
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick, type Component, type VNode } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { t } from '../src/i18n'
import { coverageLabel, reasonLabel, ruleLabel, windowsTitle } from '../src/views/anomalies/anomalyFormat'
import AnomaliesView from '../src/views/anomalies/AnomaliesView.vue'
import { DAYS, baseQuery, campaignRowJson, dailyFrom, oldRuntimeCampaignJson, responseJson, rowJson, tacosRowJson, profitRowJson } from './anomalyFixtures'
import { ANOMALY_RULES, ANOMALY_SECTIONS, type AnomalyQuery } from '../src/types/anomalies'
import { clearAnomalyCache, setAnomalyCacheClock } from '../src/views/anomalies/anomalyCache'
import { ruleFilters } from '../src/views/anomalies/anomaliesCodec'
import { jsonResponse, stubFetch, type StubCall } from './helpers'

// ---------------------------------------------------------------- DOM-free client host
interface HostNode {
  tag: string
  props: Record<string, unknown>
  children: HostNode[]
  text: string
  parent: HostNode | null
  addEventListener: () => void
  getRootNode: () => { activeElement: null }
}

const newNode = (tag: string, text = ''): HostNode => ({ tag, props: {}, children: [], text, parent: null, addEventListener: () => {}, getRootNode: () => ({ activeElement: null }) })

const host = createRenderer<HostNode, HostNode>({
  patchProp: (el, key, _prev, next) => {
    el.props[key] = next
  },
  insert: (child, parent, anchor) => {
    child.parent = parent
    const at = anchor ? parent.children.indexOf(anchor) : -1
    if (at >= 0) parent.children.splice(at, 0, child)
    else parent.children.push(child)
  },
  remove: (child) => {
    const siblings = child.parent?.children
    if (siblings) siblings.splice(siblings.indexOf(child), 1)
    child.parent = null
  },
  createElement: (tag) => newNode(tag),
  createText: (text) => newNode('#text', text),
  createComment: (text) => newNode('#comment', text),
  setText: (node, text) => {
    node.text = text
  },
  setElementText: (el, text) => {
    el.children = []
    el.text = text
  },
  parentNode: (node) => node.parent,
  nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
})

const textOf = (node: HostNode): string => node.tag === '#comment' ? '' : node.text + node.children.map(textOf).join('')

function findAll(node: HostNode, predicate: (n: HostNode) => boolean, out: HostNode[] = []): HostNode[] {
  if (predicate(node)) out.push(node)
  for (const child of node.children) findAll(child, predicate, out)
  return out
}

const hasClass = (node: HostNode, name: string): boolean => String(node.props.class ?? '').split(/\s+/).includes(name)
const byClass = (root: HostNode, name: string): HostNode[] => findAll(root, (n) => hasClass(n, name))

/** The rule toggle buttons of the toolbar (native <button data-rule>). */
const chips = (root: HostNode): HostNode[] => findAll(root, (n) => n.tag === 'button' && 'data-rule' in n.props)
function chip(root: HostNode, code: string): HostNode {
  const found = chips(root).find((n) => n.props['data-rule'] === code)
  assert.ok(found, `rule button "${code}" not rendered; rendered: ${chips(root).map((n) => String(n.props['data-rule'])).join(', ')}`)
  return found
}

function button(root: HostNode, label: string): HostNode {
  const all = findAll(root, (n) => n.tag === 'el-button')
  const found = all.filter((n) => textOf(n).includes(label))
  assert.ok(found.length > 0, `button "${label}" not rendered; rendered: ${all.map(textOf).join(' | ')}`)
  return found[0]!
}

function selectSection(root: HostNode, section: AnomalyQuery['section']): void {
  const target = findAll(root, n => n.tag === 'button' && n.props['data-section'] === section)[0]
  assert.ok(target, `section ${section} is reachable`)
  fire(target, 'onClick')
}

// Native submit bubbles in the browser; the DOM-free host dispatches the form event explicitly.
function submitSearch(root: HostNode): void {
  const form = findAll(root, n => n.tag === 'form' && n.props.role === 'search')[0]!
  assert.equal(button(form, t('anomalies.filter.search')).props['native-type'], 'submit')
  fire(form, 'onSubmit', { preventDefault() {} })
}

function fire(node: HostNode, event: string, ...args: unknown[]): void {
  const handler = node.props[event] as ((...a: unknown[]) => unknown) | undefined
  assert.ok(handler, `${node.tag} has no ${event} handler`)
  void handler(...args)
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
    await nextTick()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
}

/** Element Plus is not registered in this DOM-free host; every `el-*` becomes a plain element that renders its default slot. */
const passthrough = (tag: string) =>
  defineComponent({
    inheritAttrs: false,
    setup(_props, { slots, attrs }) {
      return () => h(tag, { ...attrs }, slots.default?.() as VNode[] | undefined)
    },
  })

const EL_TAGS: Array<[string, string]> = [
  ['ElConfigProvider', 'el-config-provider'],
  ['ElButton', 'el-button'],
  ['ElInput', 'el-input'],
  ['ElRadioGroup', 'el-radio-group'],
  ['ElRadioButton', 'el-radio-button'],
  ['ElSelect', 'el-select'],
  ['ElOption', 'el-option'],
  ['ElTooltip', 'el-tooltip'],
  ['ElPagination', 'el-pagination'],
  ['ElDialog', 'el-dialog'],
  ['ElIcon', 'el-icon'],
]

const Stub = defineComponent({ render: () => h('div') })
const runtimeErrors: unknown[] = []
const cleanups: Array<() => void> = []

async function mountPage(path = '/overview/anomalies', options: { keepCache?: boolean } = {}) {
  // The anomaly answer cache is module state: every test starts with it empty unless it deliberately keeps it (reuse tests).
  if (options.keepCache !== true) clearAnomalyCache()
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/overview/anomalies', name: 'overview-anomalies', component: Stub }] })
  await router.push(path)
  await router.isReady()
  const root = newNode('root')
  const app = host.createApp(AnomaliesView as Component)
  app.use(router)
  for (const [name, tag] of EL_TAGS) app.component(name, passthrough(tag))
  app.config.errorHandler = (error) => {
    runtimeErrors.push(error)
  }
  app.mount(root)
  let mounted = true
  const unmount = (): void => {
    if (mounted) {
      mounted = false
      app.unmount()
    }
  }
  cleanups.push(unmount)
  await flush()
  return { root, router, unmount }
}

// ---------------------------------------------------------------- fetch stubs
interface Deferred {
  promise: Promise<Response>
  resolve: (response: Response) => void
}
function deferred(): Deferred {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

/** Routes by URL through the real fetch wrapper; records the AbortSignal of every request. */
function routeFetch(handler: (url: URL, call: StubCall) => Response | Promise<Response>) {
  const stub = stubFetch((call) => handler(new URL(call.url, 'http://x'), call))
  const signals: AbortSignal[] = []
  const inner = globalThis.fetch
  globalThis.fetch = ((input: unknown, init?: { signal?: AbortSignal }) => {
    if (init?.signal) signals.push(init.signal)
    return inner(input as never, init as never)
  }) as typeof fetch
  cleanups.push(() => {
    globalThis.fetch = inner
    stub.restore()
  })
  return { calls: stub.calls, signals }
}

const urlOf = (call: StubCall): URL => new URL(call.url, 'http://x')

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  setAnomalyCacheClock(null)
  assert.deepEqual(runtimeErrors.splice(0), [], 'no runtime error during the test')
})

describe('anomalies page: first load', () => {
  it('sends exactly one default turnover request and renders the dated seven-day grid, stock timestamp and help', async () => {
    const turnover = rowJson({ asin: 'SYNTURN001', key: 'k1', ruleCodes: ['slowStock', 'lowStock'], sellableDaysState: 'infinite', sellableDays: null, zeroSalesDays: 14 })
    const net = routeFetch(() => jsonResponse(responseJson(baseQuery(), [turnover], { total: 1 })))
    const { root } = await mountPage()
    await flush()

    assert.equal(net.calls.length, 1, 'one request, no polling')
    const url = urlOf(net.calls[0]!)
    assert.equal(net.calls[0]!.method, 'GET')
    assert.equal(url.pathname, '/api/overview/anomalies')
    assert.deepEqual(
      [...url.searchParams.entries()].sort(),
      [['page', '1'], ['pageSize', '50'], ['region', 'all'], ['rule', 'all'], ['section', 'turnover']],
    )

    const text = textOf(root)
    assert.ok(text.includes('SYNTURN001'))
    for (const day of DAYS) assert.ok(text.includes(day.slice(5)), `column ${day}`)
    assert.ok(text.includes(t('anomalies.ctx.endDate', { date: '2026-10-30' })))
    assert.ok(text.includes(t('anomalies.ctx.d7', { start: '2026-10-24', end: '2026-10-30' })))
    assert.ok(text.includes(t('anomalies.ctx.d14', { start: '2026-10-17', end: '2026-10-30' })))
    assert.ok(text.includes(t('anomalies.ctx.stockNote')) || byClass(root, 'an-ctx__k').some((n) => n.props.title === t('anomalies.ctx.stockNote')))
    assert.ok(text.includes(t('anomalies.rule.slowStock')) && text.includes(t('anomalies.rule.lowStock')), 'several rules on one row')
    assert.ok(text.includes(t('anomalies.sellable.infiniteTitle')), 'infinite sellable days')
    assert.ok(text.includes(t('anomalies.streak.capped', { days: 14 })), 'capped streak')
    assert.ok(text.includes('GBP'))

    const details = findAll(root, (n) => n.tag === 'details')
    assert.equal(details.length, 1, 'one expandable help')
    assert.ok(!('open' in details[0]!.props) || details[0]!.props.open !== true, 'help is collapsed by default')
    assert.ok(textOf(details[0]!).includes(t('anomalies.help.turnover.weighted')))

    // Still one request after more time: the page never polls.
    await flush()
    assert.equal(net.calls.length, 1)
  })

  it('shows an observed zero and a missing record as different cells; zero is red, the rest is read against the previous day', async () => {
    routeFetch(() => jsonResponse(responseJson(baseQuery(), [rowJson()], { total: 1 })))
    const { root } = await mountPage()
    // fixture days: 0, (no record), 2, 3, 4, 5, 6
    const zero = byClass(root, 'an-day--zero')
    const missing = byClass(root, 'an-v--missing')
    assert.equal(byClass(root, 'an-day').length, 6, 'every recorded day is a day cell')
    assert.equal(zero.length, 1, 'the observed 0 sales day')
    assert.equal(zero[0]!.props.title, t('anomalies.trend.zero'))
    assert.ok(textOf(zero[0]!).includes(t('anomalies.trend.zero')), 'the direction is also text for screen readers')
    assert.equal(byClass(root, 'an-day--first').length, 0, 'the first grid day is a zero here, so nothing is neutral-first')
    assert.equal(byClass(root, 'an-day--noPrevious').length, 1, 'the sales day after the no-record day has no previous known day')
    assert.equal(byClass(root, 'an-day--up').length, 4)
    assert.ok(missing.length >= 2, 'the no-record sales day and the empty advertising / profit metrics')
    assert.ok(missing.every((n) => n.props.title === t('anomalies.value.missingTitle') || n.props.title === t('anomalies.sellable.missing')))
    assert.ok(missing.every((n) => !textOf(n).replace(t('anomalies.value.missing'), '').replace('—', '').trim()), 'a missing value shows a dash, never a number')
  })

  it('colours the daily units 3,0,2,4,1,0,0 as neutral, red, green, green, orange, red, red', async () => {
    routeFetch(() => jsonResponse(responseJson(baseQuery(), [rowJson({ dailySales: dailyFrom(['3', '0', '2', '4', '1', '0', '0']) })], { total: 1 })))
    const { root } = await mountPage()
    const kinds = byClass(root, 'an-day').map((n) => String(n.props.class).split(/\s+/).find((name) => name.startsWith('an-day--'))!.slice('an-day--'.length))
    assert.deepEqual(kinds, ['first', 'zero', 'up', 'up', 'down', 'zero', 'zero'])
    for (const node of byClass(root, 'an-day')) assert.ok(typeof node.props.title === 'string' && node.props.title.length > 0, 'title explains the direction')
    assert.equal(byClass(root, 'an-day--down')[0]!.props.title, t('anomalies.trend.down'))
  })

  it('never colours a day against a missing day', async () => {
    routeFetch(() => jsonResponse(responseJson(baseQuery(), [rowJson({ dailySales: dailyFrom(['1', null, '7', '8', null, null, '2']) })], { total: 1 })))
    const { root } = await mountPage()
    const kinds = byClass(root, 'an-day').map((n) => String(n.props.class).split(/\s+/).find((name) => name.startsWith('an-day--'))!.slice('an-day--'.length))
    assert.deepEqual(kinds, ['first', 'noPrevious', 'up', 'noPrevious'])
    assert.equal(byClass(root, 'an-day--zero').length, 0, 'a missing day is never a zero')
  })

  it('shows regional-ASIN money in its regional currency for profit and keeps NET profit / margin with the prior margin', async () => {
    const query = baseQuery({ section: 'profit' })
    routeFetch(() => jsonResponse(responseJson(query, [profitRowJson({ asin: 'SYNPROF001' })], { total: 1 })))
    const { root } = await mountPage('/overview/anomalies?tab=profit')
    const text = textOf(root)
    assert.ok(text.includes('SYNPROF001') && text.includes('GBP'))
    assert.ok(text.includes('-12.50') && text.includes('-6.25%'), 'net profit and net margin')
    assert.ok(text.includes('12.00%'), 'prior seven-day margin')
    assert.ok(text.includes(t('anomalies.rule.netLoss')) && text.includes(t('anomalies.rule.marginDrop')))
    assert.ok(text.includes(t('anomalies.ctx.d7', { start: '2026-10-24', end: '2026-10-30' })), 'the d7 dates once, in the toolbar context')
    assert.deepEqual(byClass(root, 'an-win').map(textOf), [t('anomalies.window.d7')], 'the window cell is only "7 days"')
    const windows = { d7: { start: '2026-10-24', end: '2026-10-30' }, d14: { start: '2026-10-17', end: '2026-10-30' } }
    assert.equal(findAll(root, (n) => n.tag === 'th' && n.props.title === windowsTitle(windows)).length, 1, 'the dates are in the Window header title')
    assert.ok(textOf(findAll(root, (n) => n.tag === 'details')[0]!).includes(t('anomalies.help.profit.rules')), 'proposed defaults in the help')
  })

  it('splits advertising into campaign rows (original currency) and regional-ASIN TACOS rows (regional currency)', async () => {
    const query = baseQuery({ section: 'advertising' })
    routeFetch(() => jsonResponse(responseJson(query, [campaignRowJson(), tacosRowJson()], { total: 2 })))
    const { root } = await mountPage('/overview/anomalies?tab=advertising')
    const text = textOf(root)
    assert.ok(text.includes(t('anomalies.table.campaigns', { count: 1 })) && text.includes(t('anomalies.table.asins', { count: 1 })))
    assert.ok(text.includes('Synthetic campaign') && text.includes('USD'), 'campaign in its original currency')
    assert.ok(text.includes('SYN Shop · Germany (DE)'), 'shop and site labels instead of the market ID')
    for (const hidden of ['SYN-C1', 'SYN-M1', 'SYN-ACC']) assert.ok(!text.includes(hidden), `${hidden} is not visible`)
    assert.equal(findAll(root, (n) => typeof n.props.title === 'string' && /SYN-(C1|M1|ACC)/.test(n.props.title)).length, 0, 'nor in a title')
    assert.ok(text.includes('SYNASIN002') && text.includes('EUR') && text.includes('22.00%'), 'ASIN TACOS in the regional currency')
    assert.ok(text.includes(t('anomalies.window.d14')) && text.includes(t('anomalies.window.d7')))
    const campaignTable = byClass(root, 'an-table--campaign')[0]!
    assert.ok(byClass(campaignTable, 'an-v--missing').length >= 1, 'zero-order CPA is a dash, not 0')
    assert.ok(textOf(findAll(root, (n) => n.tag === 'details')[0]!).includes(t('anomalies.help.advertising.tacos')))
  })
})

describe('anomalies page: incomplete evaluation and empty results', () => {
  it('shows cohort-wide confirmed counts beside each rule even when the selected rule has no rows', async () => {
    const query = baseQuery({ rule: 'lowStock' })
    const counts = { all: 31, slowStock: 21, noSales4d: 19, lowStock: 0 }
    const net = routeFetch(() => jsonResponse(responseJson(query, [], { ruleMatchCounts: counts,
      total: 0, completeness: 'partial', quality: { assessedCount: 70, unassessableCount: 5, reasons: ['missingSalesDays'] } })))
    const { root } = await mountPage('/overview/anomalies?rule=lowStock')
    for (const [rule, count] of Object.entries(counts)) {
      assert.ok(findAll(chip(root, rule), node => node.text.trim() === String(count)).length > 0, `confirmed count for ${rule}`)
    }
    assert.ok(textOf(root).includes(t('anomalies.empty.incomplete.title')))
    assert.equal(net.calls.length, 1, 'the rule index comes from the same evaluation')
  })

  it('shows partial quality with counts, reasons, backend notes and per-row missing dates', async () => {
    const row = rowJson({ coverage: { state: 'partial', missingDates: ['2026-10-25'], reasonCodes: ['missingSalesDays', 'SYN-NEW-REASON'] } })
    routeFetch(() =>
      jsonResponse(
        responseJson(baseQuery(), [row], {
          total: 1,
          completeness: 'partial',
          quality: { assessedCount: 9, unassessableCount: 3, reasons: ['missingSalesDays', 'missingFx'] },
          warnings: ['SYN backend note'],
        }),
      ),
    )
    const { root } = await mountPage()
    const text = textOf(root)
    assert.ok(text.includes(t('anomalies.quality.partialTitle')))
    assert.ok(text.includes(t('anomalies.quality.counts', { assessed: '9', unassessable: '3' })))
    assert.ok(text.includes(reasonLabel('missingFx')) && text.includes(reasonLabel('missingSalesDays')))
    assert.ok(text.includes('SYN-NEW-REASON'), 'unknown reason stays visible')
    assert.ok(text.includes('SYN backend note'))
    assert.ok(text.includes(t('anomalies.coverage.missingDates', { dates: '10-25' })))
    assert.equal(byClass(root, 'an-quality--partial').length, 1)
    const more = byClass(root, 'an-more')[0]!
    assert.equal(more.tag, 'details')
    assert.notEqual(more.props.open, true, 'the long notes are collapsed')
    assert.ok(textOf(more).includes('SYN backend note'))
    assert.ok(!textOf(byClass(root, 'an-quality')[0]!).replace(textOf(more), '').includes('SYN backend note'), 'the backend note is only inside the disclosure')
  })

  it('does not call an empty INCOMPLETE evaluation healthy, but does say so for a complete one', async () => {
    routeFetch(() =>
      jsonResponse(responseJson(baseQuery(), [], { completeness: 'partial', quality: { assessedCount: 4, unassessableCount: 2, reasons: ['missingStock'] } })),
    )
    const partial = await mountPage()
    const partialText = textOf(partial.root)
    assert.ok(partialText.includes(t('anomalies.empty.incomplete.title')))
    assert.ok(!partialText.includes(t('anomalies.empty.none.title')), 'no "no alerts" claim')
    assert.equal(byClass(partial.root, 'an-table').length, 1, 'the real table headers stay')
    assert.ok(findAll(partial.root, (n) => n.tag === 'th').length > 0)
    assert.equal(findAll(partial.root, (n) => n.tag === 'tbody').flatMap((body) => findAll(body, (n) => n.tag === 'tr')).length, 0, 'and no row is invented')

    cleanups.splice(0).reverse().forEach((cleanup) => cleanup())
    routeFetch(() => jsonResponse(responseJson(baseQuery(), [], { quality: { assessedCount: 4, unassessableCount: 0, reasons: [] } })))
    const complete = await mountPage()
    const completeText = textOf(complete.root)
    assert.ok(completeText.includes(t('anomalies.empty.none.title')))
    assert.ok(!completeText.includes(t('anomalies.empty.incomplete.title')))
  })

  it('treats a "complete" answer that still reports unassessable items as incomplete', async () => {
    routeFetch(() => jsonResponse(responseJson(baseQuery(), [], { quality: { assessedCount: 4, unassessableCount: 1, reasons: [] } })))
    const { root } = await mountPage()
    const text = textOf(root)
    assert.ok(text.includes(t('anomalies.empty.incomplete.title')) && !text.includes(t('anomalies.empty.none.title')))
  })

  it('says an unavailable evaluation could not be assessed instead of "no alerts"', async () => {
    routeFetch(() => jsonResponse(responseJson(baseQuery(), [], { completeness: 'unavailable', quality: { assessedCount: 0, unassessableCount: 0, reasons: [] } })))
    const { root } = await mountPage()
    const text = textOf(root)
    assert.ok(text.includes(t('anomalies.empty.unavailable.title')) && text.includes(t('anomalies.quality.unavailableTitle')))
    assert.ok(!text.includes(t('anomalies.empty.none.title')))
  })

  it('does not mislabel a page past the end as "no alerts"', async () => {
    const query = baseQuery({ page: 9 })
    routeFetch(() => jsonResponse(responseJson(query, [], { total: 60 })))
    const { root } = await mountPage('/overview/anomalies?page=9')
    const text = textOf(root)
    assert.ok(text.includes(t('anomalies.empty.pageBeyond.title')))
    assert.ok(!text.includes(t('anomalies.empty.none.title')))
  })
})

describe('anomalies page: failure states', () => {
  it('shows "not available yet" for an old runtime without the route (404), never data, and a manual refresh re-requests', async () => {
    let ready = false
    const net = routeFetch(() => (ready ? jsonResponse(responseJson(baseQuery(), [rowJson({ asin: 'SYNLATE001' })], { total: 1 })) : jsonResponse({ title: 'Not Found' }, 404)))
    const { root } = await mountPage()
    const text = textOf(root)
    assert.ok(text.includes(t('state.unavailable.title')))
    assert.ok(text.includes(t('anomalies.error.endpointMissing')))
    assert.equal(byClass(root, 'an-table').length, 0, 'no table, no substitute data')
    assert.ok(!text.includes('SYNLATE001'))

    ready = true
    fire(button(root, t('anomalies.filter.refresh')), 'onClick')
    await flush()
    assert.equal(net.calls.length, 2)
    assert.ok(textOf(root).includes('SYNLATE001'))
  })

  it('shows a server error with Retry; Retry repeats the same query', async () => {
    let fail = true
    const net = routeFetch(() => (fail ? jsonResponse({ title: 'Server' }, 500) : jsonResponse(responseJson(baseQuery(), [rowJson({ asin: 'SYNOK0001' })], { total: 1 }))))
    const { root } = await mountPage()
    assert.ok(textOf(root).includes(t('state.error.http', { status: 500 })))
    assert.equal(byClass(root, 'an-table').length, 0)
    fail = false
    fire(button(root, t('state.retry')), 'onClick')
    await flush()
    assert.equal(net.calls.length, 2)
    assert.equal(net.calls[1]!.url, net.calls[0]!.url)
    assert.ok(textOf(root).includes('SYNOK0001'))
  })

  it('treats a malformed 200 body as an invalid-response error, not as an empty healthy list', async () => {
    routeFetch(() => jsonResponse({ rows: [] }))
    const { root } = await mountPage()
    const text = textOf(root)
    assert.ok(text.includes(t('state.error.invalid')))
    assert.ok(!text.includes(t('anomalies.empty.none.title')))
  })
})

describe('anomalies page: query changes and refresh', () => {
  it('clears the old list at once, aborts the in-flight request and ignores a late answer', async () => {
    const profit = deferred()
    const ads = deferred()
    const net = routeFetch((url) => {
      const section = url.searchParams.get('section')
      if (section === 'profit') return profit.promise
      if (section === 'advertising') return ads.promise
      return jsonResponse(responseJson(baseQuery(), [rowJson({ asin: 'SYNTURN001' })], { total: 1 }))
    })
    const { root } = await mountPage()
    assert.ok(textOf(root).includes('SYNTURN001'))

    selectSection(root, 'profit')
    await flush()
    assert.equal(net.calls.length, 2)
    assert.equal(urlOf(net.calls[1]!).searchParams.get('section'), 'profit')
    assert.ok(!textOf(root).includes('SYNTURN001'), 'the turnover list is gone while the profit request is pending')
    assert.ok(textOf(root).includes(t('state.loading')))
    assert.equal(net.signals[0]!.aborted, false, 'a settled request is not aborted')

    selectSection(root, 'advertising')
    await flush()
    assert.equal(net.calls.length, 3)
    assert.equal(net.signals[1]!.aborted, true, 'the profit request is aborted by the next query')

    // The aborted request's late answer must not render; the current one does.
    profit.resolve(jsonResponse(responseJson(baseQuery({ section: 'profit' }), [profitRowJson({ asin: 'SYNPROF001' })], { total: 1 })))
    await flush()
    assert.ok(!textOf(root).includes('SYNPROF001'))
    ads.resolve(jsonResponse(responseJson(baseQuery({ section: 'advertising' }), [campaignRowJson()], { total: 1 })))
    await flush()
    const text = textOf(root)
    assert.ok(text.includes('Synthetic campaign') && !text.includes('SYNPROF001') && !text.includes('SYNTURN001'))
  })

  it('region, rule and ASIN each send a fresh query from page 1 and drop the previous list', async () => {
    const start = baseQuery({ page: 2, pageSize: 25 })
    const pending = deferred()
    let hold = false
    const net = routeFetch((url) => {
      if (hold) return pending.promise
      const query = baseQuery({
        page: Number(url.searchParams.get('page')),
        pageSize: Number(url.searchParams.get('pageSize')),
        region: (url.searchParams.get('region') ?? 'all') as typeof start.region,
        rule: url.searchParams.get('rule') ?? 'all',
        asin: url.searchParams.get('asin') ?? '',
      })
      return jsonResponse(responseJson(query, [rowJson({ asin: 'SYNPAGE002' })], { total: 60 }))
    })
    const { root } = await mountPage('/overview/anomalies?page=2&size=25')
    assert.equal(urlOf(net.calls[0]!).searchParams.get('page'), '2')
    assert.ok(textOf(root).includes('SYNPAGE002'))

    hold = true
    const region = findAll(root, (n) => n.tag === 'el-radio-group' && 'aria-labelledby' in n.props)[0]!
    fire(region, 'onUpdate:modelValue', 'UK')
    await flush()
    let last = urlOf(net.calls[net.calls.length - 1]!)
    assert.equal(last.searchParams.get('region'), 'UK')
    assert.equal(last.searchParams.get('page'), '1')
    assert.equal(last.searchParams.get('pageSize'), '25')
    assert.ok(!textOf(root).includes('SYNPAGE002'), 'previous page cleared')

    hold = false
    const rule = chip(root, 'lowStock')
    fire(rule, 'onClick')
    await flush()
    last = urlOf(net.calls[net.calls.length - 1]!)
    assert.equal(last.searchParams.get('rule'), 'lowStock')
    assert.equal(last.searchParams.get('region'), 'UK')
    assert.equal(last.searchParams.get('page'), '1')

    const before = net.calls.length
    const input = findAll(root, (n) => n.tag === 'el-input')[0]!
    fire(input, 'onUpdate:modelValue', '  b0x1 ')
    await flush()
    assert.equal(net.calls.length, before, 'typing alone never sends a request')
    submitSearch(root)
    await flush()
    assert.equal(net.calls.length, before + 1)
    last = urlOf(net.calls[net.calls.length - 1]!)
    assert.equal(last.searchParams.get('asin'), 'B0X1', 'trimmed upper-case literal substring')
    assert.equal(last.searchParams.get('rule'), 'lowStock')
    assert.equal(last.searchParams.get('page'), '1')
  })

  it('switching tabs resets the rule to "all" and requests the new section', async () => {
    const net = routeFetch((url) => {
      const section = url.searchParams.get('section') as 'turnover' | 'profit' | 'advertising'
      const query = baseQuery({ section, rule: url.searchParams.get('rule') ?? 'all' })
      return jsonResponse(responseJson(query, [], { total: 0 }))
    })
    const { root } = await mountPage('/overview/anomalies?rule=slowStock')
    assert.equal(urlOf(net.calls[0]!).searchParams.get('rule'), 'slowStock')
    selectSection(root, 'profit')
    await flush()
    const last = urlOf(net.calls[net.calls.length - 1]!)
    assert.equal(last.searchParams.get('section'), 'profit')
    assert.equal(last.searchParams.get('rule'), 'all')
  })

  it('manual refresh re-reads the SAME query read-only and hides the previous list until success', async () => {
    const second = deferred()
    let n = 0
    const net = routeFetch(() => {
      n += 1
      return n === 1 ? jsonResponse(responseJson(baseQuery(), [rowJson({ asin: 'SYNTURN001' })], { total: 1 })) : second.promise
    })
    const { root } = await mountPage()
    fire(button(root, t('anomalies.filter.refresh')), 'onClick')
    await flush()
    assert.equal(net.calls.length, 2)
    assert.equal(net.calls[1]!.url, net.calls[0]!.url, 'same query')
    assert.ok(net.calls.every((call) => call.method === 'GET' && urlOf(call).pathname === '/api/overview/anomalies'), 'only the anomalies GET, no collection or write')
    assert.ok(!textOf(root).includes('SYNTURN001') && textOf(root).includes(t('state.loading')), 'loading replaces the old list until the new read succeeds')
    second.resolve(jsonResponse(responseJson(baseQuery(), [rowJson({ asin: 'SYNTURN009', key: 'k9' })], { total: 1 })))
    await flush()
    assert.ok(textOf(root).includes('SYNTURN009') && !textOf(root).includes('SYNTURN001'))
  })

  it('pages with the pager and page size, each as a new request', async () => {
    const net = routeFetch((url) => {
      const query = baseQuery({ page: Number(url.searchParams.get('page')), pageSize: Number(url.searchParams.get('pageSize')) })
      return jsonResponse(responseJson(query, [rowJson()], { total: 120 }))
    })
    const { root } = await mountPage()
    const pager = findAll(root, (n) => n.tag === 'el-pagination')[0]!
    assert.equal(pager.props.total, 120)
    assert.deepEqual(pager.props['page-sizes'], [25, 50, 100])
    fire(pager, 'onUpdate:currentPage', 3)
    await flush()
    assert.equal(urlOf(net.calls[net.calls.length - 1]!).searchParams.get('page'), '3')
    const next = findAll(root, (n) => n.tag === 'el-pagination')[0]!
    fire(next, 'onUpdate:pageSize', 100)
    await flush()
    const last = urlOf(net.calls[net.calls.length - 1]!)
    assert.equal(last.searchParams.get('pageSize'), '100')
    assert.equal(last.searchParams.get('page'), '1')
  })
})

describe('anomalies page: refined toolbar, identities and evidence', () => {
  it('separates mode buttons, query scope, rule index and evidence, keeping one refresh and one cutoff', async () => {
    routeFetch(() => jsonResponse(responseJson(baseQuery(), [rowJson()], { total: 1 })))
    const { root } = await mountPage()
    const tabs = byClass(root, 'frame__tabs')[0]!
    assert.deepEqual(findAll(tabs, n => n.tag === 'button' && 'data-section' in n.props).map(n => n.props['data-section']), [...ANOMALY_SECTIONS])
    const row = byClass(root, 'frame__query')[0]!
    assert.ok(findAll(row, (n) => n.tag === 'el-radio-group' && 'aria-labelledby' in n.props).length === 1, 'region')
    assert.equal(findAll(row, (n) => n.tag === 'el-select' || n.tag === 'el-option').length, 0, 'no rule dropdown')
    const rail = byClass(root, 'an-rail')[0]!
    assert.equal(chips(row).length, 0, 'rules are separate from the staged search')
    assert.equal(chips(rail).length, ruleFilters('turnover').length, 'every turnover rule is a visible button in the index')
    assert.ok(findAll(row, (n) => n.tag === 'el-input').length === 1, 'ASIN')
    assert.ok(findAll(row, (n) => n.tag === 'el-button' && textOf(n).includes(t('anomalies.filter.search'))).length === 1, 'explicit ASIN submit')
    const sheet = byClass(root, 'an-sheet')[0]!
    assert.ok(textOf(byClass(sheet, 'an-ctx')[0]!).includes(t('anomalies.ctx.endDate', { date: '2026-10-30' })), 'data cutoff in the evidence register')
    assert.equal(findAll(root, (n) => n.tag === 'el-button' && textOf(n).includes(t('anomalies.filter.refresh'))).length, 1, 'one refresh')
    assert.equal(byClass(root, 'an-ctx').length, 1, 'one context, not a repeated band')
    assert.equal(findAll(root, (n) => n.props.role === 'search').length, 1)
    // (the shared pager owns its page-size select; only the anomaly filters are labelled controls)
    assert.equal(findAll(sheet, n => n.tag === 'el-radio-group' || 'data-rule' in n.props || n.props.placeholder === t('anomalies.filter.asinPlaceholder')).length, 0, 'no duplicate controls in the evidence table')
  })

  it('shows a pending cutoff before the first answer', async () => {
    const pending = deferred()
    routeFetch(() => pending.promise)
    const { root } = await mountPage()
    assert.ok(textOf(byClass(root, 'an-ctx')[0]!).includes(t('anomalies.ctx.endDatePending')))
    pending.resolve(jsonResponse(responseJson(baseQuery(), [], { total: 0 })))
    await flush()
  })

  it('never shows the source account, in any tab, and keeps a campaign without labels honest (old runtime)', async () => {
    for (const path of ['/overview/anomalies', '/overview/anomalies?tab=profit', '/overview/anomalies?tab=advertising']) {
      cleanups.splice(0).reverse().forEach((cleanup) => cleanup())
      routeFetch((url) => {
        const section = url.searchParams.get('section') as 'turnover' | 'profit' | 'advertising'
        const query = baseQuery({ section })
        const rows = section === 'turnover' ? [rowJson()] : section === 'profit' ? [profitRowJson()] : [campaignRowJson({ campaign: oldRuntimeCampaignJson() }), tacosRowJson()]
        return jsonResponse(responseJson(query, rows, { total: rows.length }))
      })
      const { root } = await mountPage(path)
      const text = textOf(root)
      assert.ok(!text.includes('SYN-ACC') && !text.includes('SYN-C1') && !text.includes('SYN-M1'), `${path}: no technical identity`)
      assert.equal(findAll(root, (n) => typeof n.props.title === 'string' && /SYN-(ACC|C1|M1)/.test(n.props.title)).length, 0, `${path}: nor in a title`)
      if (path.endsWith('advertising')) {
        assert.ok(text.includes(t('anomalies.row.unnamedCampaign')), 'localized unnamed label, not the numeric ID')
        assert.ok(text.includes(t('anomalies.row.shopSiteUnavailable')), 'unavailable, not a raw market ID')
      }
    }
  })

  it('leads with the proof of the triggered noSales4d rule and keeps older missing dates in collapsed full evidence (old runtime)', async () => {
    const row = rowJson({
      ruleCodes: ['noSales4d'],
      available: '36',
      weightedDailyUnits: null,
      sellableDays: null,
      sellableDaysState: 'missing',
      zeroSalesDays: 5,
      dailySales: dailyFrom(['1', '1', '0', '0', '0', '0', '0']),
      coverage: { state: 'partial', missingDates: ['2026-10-17', '2026-10-18'], reasonCodes: ['missingSalesDays'] },
    })
    routeFetch(() => jsonResponse(responseJson(baseQuery(), [row], { total: 1, completeness: 'partial', quality: { assessedCount: 1, unassessableCount: 0, reasons: ['missingSalesDays'] } })))
    const { root } = await mountPage()
    const proof = byClass(root, 'an-ev__proof')
    assert.equal(proof.length, 1)
    assert.ok(textOf(proof[0]!).includes(coverageLabel('complete')) && !textOf(proof[0]!).includes(ruleLabel('noSales4d')), 'a single proof does not repeat the rule name of the adjacent Triggered column')
    assert.ok(!textOf(proof[0]!).includes('10-17'), 'older missing dates are not in the proof')
    assert.equal(byClass(root, 'an-ev__hint').map(textOf)[0], t('anomalies.evidence.stockDays'))
    const more = byClass(root, 'an-ev__more')[0]!
    assert.equal(more.tag, 'details')
    assert.notEqual(more.props.open, true)
    assert.equal(byClass(more, 'an-cov').length, 0, 'the full-evidence body is not built while the disclosure is closed')
    assert.ok(!textOf(more).includes('10-17'))
    fire(more, 'onToggle', { target: { open: true } })
    await flush()
    assert.equal(byClass(more, 'an-cov').length, 1, 'built once opened')
    assert.ok(textOf(more).includes(t('anomalies.coverage.missingDates', { dates: '10-17, 10-18' })), 'the full evidence stays reachable')
    const evidence = byClass(root, 'an-ev')[0]!
    assert.ok(!textOf(evidence).replace(textOf(more), '').includes('10-17'), 'visible evidence has no older missing dates')
  })

  it('uses the backend ruleCoverage as the proof when it is sent', async () => {
    const row = rowJson({
      ruleCodes: ['noSales4d'],
      available: '36',
      weightedDailyUnits: null,
      sellableDays: null,
      sellableDaysState: 'missing',
      dailySales: dailyFrom(['1', '1', '0', '0', '0', '0', '0']),
      coverage: { state: 'partial', missingDates: ['2026-10-17'], reasonCodes: ['missingSalesDays'] },
      ruleCoverage: [{ ruleCode: 'noSales4d', state: 'partial', missingDates: ['2026-10-29'], reasonCodes: [] }],
    })
    routeFetch(() => jsonResponse(responseJson(baseQuery(), [row], { total: 1 })))
    const { root } = await mountPage()
    const proof = byClass(root, 'an-ev__proof')[0]!
    assert.ok(textOf(proof).includes(coverageLabel('partial')) && textOf(proof).includes('10-29'), 'the rule proof is shown as the backend reports it, not upgraded')
  })

  it('does not invent a proof for a legacy row without explicit latest-4 zeros', async () => {
    const row = rowJson({
      ruleCodes: ['noSales4d'],
      available: '36',
      dailySales: dailyFrom(['1', '1', '0', null, '0', '0', '0']),
      coverage: { state: 'partial', missingDates: ['2026-10-27'], reasonCodes: ['missingSalesDays'] },
    })
    routeFetch(() => jsonResponse(responseJson(baseQuery(), [row], { total: 1 })))
    const { root } = await mountPage()
    assert.equal(byClass(root, 'an-ev__proof').length, 0)
    assert.equal(byClass(root, 'an-ev__more').length, 0)
    assert.ok(textOf(byClass(root, 'an-ev')[0]!).includes(t('anomalies.coverage.missingDates', { dates: '10-27' })), 'the row coverage is shown honestly')
  })

  it('keeps the table headers and says nothing could be assessed when an EU selection has no rows but unassessable items', async () => {
    routeFetch(() => jsonResponse(responseJson(baseQuery({ region: 'EU' }), [], { completeness: 'partial', quality: { assessedCount: 0, unassessableCount: 554, reasons: ['unmappedMarket'] } })))
    const { root } = await mountPage('/overview/anomalies?region=EU')
    const text = textOf(root)
    assert.ok(text.includes(t('anomalies.empty.unassessable.title')))
    assert.ok(!text.includes(t('anomalies.empty.none.title')) && !text.includes(t('anomalies.empty.noItems.title')))
    assert.equal(byClass(root, 'an-table--turnover').length, 1)
    for (const label of [t('anomalies.col.product'), t('anomalies.col.rules'), t('anomalies.col.evidence'), t('anomalies.k.available')]) assert.ok(text.includes(label), label)
    assert.ok(text.includes(t('anomalies.quality.counts', { assessed: '0', unassessable: '554' })))
    assert.equal(findAll(root, (n) => n.tag === 'tbody').flatMap((body) => findAll(body, (n) => n.tag === 'tr')).length, 0)
  })

  it('keeps both advertising tables when empty and only the table the rule filter can fill otherwise', async () => {
    routeFetch((url) => jsonResponse(responseJson(baseQuery({ section: 'advertising', rule: url.searchParams.get('rule') ?? 'all' }), [], { total: 0 })))
    const all = await mountPage('/overview/anomalies?tab=advertising')
    assert.equal(byClass(all.root, 'an-table--campaign').length, 1)
    assert.equal(byClass(all.root, 'an-table--tacos').length, 1)
    cleanups.splice(0).reverse().forEach((cleanup) => cleanup())
    routeFetch((url) => jsonResponse(responseJson(baseQuery({ section: 'advertising', rule: url.searchParams.get('rule') ?? 'all' }), [], { total: 0 })))
    const tacos = await mountPage('/overview/anomalies?tab=advertising&rule=highTacos')
    assert.equal(byClass(tacos.root, 'an-table--campaign').length, 0)
    assert.equal(byClass(tacos.root, 'an-table--tacos').length, 1)
  })
})

// ---------------------------------------------------------------- directly clickable rules, exact-query reuse, lazy bodies
/** Echoes the requested query (the adapter validates queryEcho == request); `rows` is one synthetic ASIN named after the rule. */
const queryOf = (url: URL): AnomalyQuery =>
  baseQuery({
    section: (url.searchParams.get('section') ?? 'turnover') as AnomalyQuery['section'],
    region: (url.searchParams.get('region') ?? 'all') as AnomalyQuery['region'],
    asin: url.searchParams.get('asin') ?? '',
    rule: url.searchParams.get('rule') ?? 'all',
    page: Number(url.searchParams.get('page') ?? '1'),
    pageSize: Number(url.searchParams.get('pageSize') ?? '50'),
  })
const ruleAnswer = (url: URL, over: Record<string, unknown> = {}): Response => {
  const query = queryOf(url)
  const name = `SYN-${query.rule}${query.region === 'all' ? '' : `-${query.region}`}${query.page > 1 ? `-p${query.page}` : ''}${query.pageSize === 50 ? '' : `-s${query.pageSize}`}`
  return jsonResponse(responseJson(query, [rowJson({ asin: name, key: `k-${name}` })], { total: 1, ...over }))
}
const T0 = Date.UTC(2026, 9, 31, 4, 0, 0) // 12:00 on 2026-10-31 in Asia/Shanghai
function fakeClock(start: number): { set: (value: number) => void; advance: (ms: number) => void } {
  let now = start
  setAnomalyCacheClock(() => now)
  return { set: (value) => (now = value), advance: (ms) => (now += ms) }
}
async function clickRule(root: HostNode, code: string): Promise<void> {
  fire(chip(root, code), 'onClick')
  await flush()
}

describe('anomalies page: every rule is a directly clickable button', () => {
  for (const section of ANOMALY_SECTIONS) {
    it(`${section}: shows All + every applicable rule at once, each click is one fresh page-1 query and re-clicking the selected rule does nothing`, async () => {
      const net = routeFetch((url) => jsonResponse(responseJson(queryOf(url), [], { total: 0 })))
      const { root, router } = await mountPage(`/overview/anomalies?tab=${section}&region=EU&page=3&size=25`)
      const codes = ruleFilters(section)
      assert.equal(codes.length, ANOMALY_RULES[section].length + 1)
      assert.deepEqual(chips(root).map((n) => n.props['data-rule']), [...codes], 'all choices are rendered together, in contract order')
      assert.deepEqual(chips(root).map((n) => textOf(n).trim()), codes.map((code) => (code === 'all' ? t('anomalies.rule.all') : ruleLabel(code))))
      assert.equal(findAll(root, (n) => n.tag === 'el-select' || n.tag === 'el-option').length, 0, 'no dropdown')
      const group = findAll(root, (n) => n.tag === 'div' && n.props.role === 'group' && 'aria-labelledby' in n.props)
      assert.equal(group.length, 1)
      assert.equal(textOf(findAll(root, (n) => n.props.id === group[0]!.props['aria-labelledby'])[0]!), t('anomalies.ws.ruleIndex'), 'the index is labelled')
      for (const node of chips(root)) {
        assert.equal(node.tag, 'button', 'a native button: Enter and Space activate it, Tab reaches it')
        assert.equal(node.props.type, 'button')
        assert.ok(!('disabled' in node.props) && node.props.tabindex === undefined)
      }
      const pressed = (): string[] => chips(root).filter((n) => n.props['aria-pressed'] === true).map((n) => String(n.props['data-rule']))
      assert.deepEqual(pressed(), ['all'])
      assert.equal(urlOf(net.calls[0]!).searchParams.get('page'), '3')

      for (const code of codes.filter((entry) => entry !== 'all')) {
        const before = net.calls.length
        await clickRule(root, code)
        assert.equal(net.calls.length, before + 1, `${code}: exactly one request`)
        const url = urlOf(net.calls[net.calls.length - 1]!)
        assert.deepEqual(
          [...url.searchParams.entries()].sort(),
          [['page', '1'], ['pageSize', '25'], ['region', 'EU'], ['rule', code], ['section', section]],
          `${code}: full query, page reset to 1`,
        )
        assert.deepEqual(router.currentRoute.value.query, { ...(section === 'turnover' ? {} : { tab: section }), region: 'EU', rule: code, size: '25' }, `${code}: URL`)
        assert.deepEqual(pressed(), [code], `${code}: selected state`)
        await clickRule(root, code)
        assert.equal(net.calls.length, before + 1, `${code}: clicking the selected rule sends nothing`)
      }
      await clickRule(root, 'all')
      assert.equal(urlOf(net.calls[net.calls.length - 1]!).searchParams.get('rule'), 'all')
      assert.equal(router.currentRoute.value.query.rule, undefined, 'the default rule is not in the URL')
      assert.deepEqual(pressed(), ['all'])
    })
  }

  it('follows the URL: back / forward and a tab change keep the selection and the visible choices in step', async () => {
    const net = routeFetch((url) => jsonResponse(responseJson(queryOf(url), [], { total: 0 })))
    const { root, router } = await mountPage('/overview/anomalies?tab=advertising')
    await clickRule(root, 'highCpa')
    await clickRule(root, 'highTacos')
    const before = net.calls.length
    router.back()
    await flush()
    assert.equal(net.calls.length, before + 1, 'back navigation verifies the current query again')
    assert.deepEqual(chips(root).filter((n) => n.props['aria-pressed'] === true).map((n) => n.props['data-rule']), ['highCpa'])
    selectSection(root, 'profit')
    await flush()
    assert.deepEqual(chips(root).map((n) => n.props['data-rule']), [...ruleFilters('profit')])
    assert.deepEqual(chips(root).filter((n) => n.props['aria-pressed'] === true).map((n) => n.props['data-rule']), ['all'])
  })

  it('keeps the ASIN draft explicit: typing sends nothing, Search applies it, a later rule click keeps the applied ASIN', async () => {
    const net = routeFetch((url) => ruleAnswer(url))
    const { root } = await mountPage()
    const input = findAll(root, (n) => n.tag === 'el-input')[0]!
    fire(input, 'onUpdate:modelValue', ' b0x2 ')
    await flush()
    assert.equal(net.calls.length, 1, 'typing alone sends nothing')
    submitSearch(root)
    await flush()
    assert.equal(net.calls.length, 2)
    assert.equal(urlOf(net.calls[1]!).searchParams.get('asin'), 'B0X2', 'trimmed upper-case literal substring')
    await clickRule(root, 'lowStock')
    const last = urlOf(net.calls[net.calls.length - 1]!)
    assert.equal(net.calls.length, 3)
    assert.equal(last.searchParams.get('asin'), 'B0X2')
    assert.equal(last.searchParams.get('rule'), 'lowStock')
    assert.equal(last.searchParams.get('page'), '1')
  })

  it('explains fresh server verification without a time-only reuse promise', async () => {
    routeFetch((url) => ruleAnswer(url))
    const { root } = await mountPage()
    const tip = findAll(root, (n) => n.tag === 'el-tooltip')[0]!
    assert.equal(tip.props.content, t('anomalies.filter.refreshHint'))
    assert.ok(!String(tip.props.content).includes('60'))
    assert.ok(!t('anomalies.help.source').includes('60'))
  })
})

describe('anomalies page: current-query verification without completed-result reuse', () => {
  it('re-reads revisited queries and preserves exact rule, region, page and size scope', async () => {
    fakeClock(T0)
    const net = routeFetch((url) => ruleAnswer(url))
    const { root } = await mountPage('/overview/anomalies', { keepCache: true })
    assert.equal(net.calls.length, 1)
    await clickRule(root, 'lowStock')
    assert.equal(net.calls.length, 2)
    assert.ok(textOf(root).includes('SYN-lowStock') && !textOf(root).includes('SYN-all'))
    await clickRule(root, 'all')
    assert.equal(net.calls.length, 3, 'the same query is verified again')
    assert.ok(textOf(root).includes('SYN-all') && !textOf(root).includes('SYN-lowStock'), 'never the other query\'s rows')
    assert.equal(byClass(root, 'an-table--turnover').length, 1)

    // Region, page and page size each belong to the key.
    fire(findAll(root, (n) => n.tag === 'el-radio-group' && 'aria-labelledby' in n.props)[0]!, 'onUpdate:modelValue', 'UK')
    await flush()
    assert.equal(net.calls.length, 4)
    assert.ok(textOf(root).includes('SYN-all-UK') && !textOf(root).includes('SYN-lowStock'), 'the rows of the new query only')
    fire(findAll(root, (n) => n.tag === 'el-pagination')[0]!, 'onUpdate:currentPage', 2)
    await flush()
    assert.equal(net.calls.length, 5)
    assert.equal(urlOf(net.calls[4]!).searchParams.get('page'), '2')
    assert.ok(textOf(root).includes('SYN-all-UK-p2'), 'page 2 rows')
    fire(findAll(root, (n) => n.tag === 'el-pagination')[0]!, 'onUpdate:currentPage', 1)
    await flush()
    assert.equal(net.calls.length, 6, 'returning to page 1 verifies it again')
    assert.ok(textOf(root).includes('SYN-all-UK') && !textOf(root).includes('-p2'), 'the page-1 rows of that exact query')
    fire(findAll(root, (n) => n.tag === 'el-pagination')[0]!, 'onUpdate:pageSize', 25)
    await flush()
    assert.equal(net.calls.length, 7)
    assert.equal(urlOf(net.calls[6]!).searchParams.get('pageSize'), '25')
  })

  it('a new query shows loading, never the previous list', async () => {
    fakeClock(T0)
    const slow = deferred()
    const net = routeFetch((url) => (url.searchParams.get('rule') === 'lowStock' ? slow.promise : ruleAnswer(url)))
    const { root } = await mountPage('/overview/anomalies', { keepCache: true })
    assert.ok(textOf(root).includes('SYN-all'))
    await clickRule(root, 'lowStock')
    assert.equal(net.calls.length, 2)
    assert.ok(!textOf(root).includes('SYN-all') && textOf(root).includes(t('state.loading')))
    slow.resolve(ruleAnswer(new URL('http://x/api/overview/anomalies?section=turnover&region=all&rule=lowStock&page=1&pageSize=50')))
    await flush()
    assert.ok(textOf(root).includes('SYN-lowStock'))
  })

  it('verifies every revisited query regardless of elapsed time', async () => {
    const clock = fakeClock(T0)
    const net = routeFetch((url) => ruleAnswer(url))
    const { root } = await mountPage('/overview/anomalies', { keepCache: true }) // "all" fetched at T0
    await clickRule(root, 'lowStock') // fetched at T0
    clock.advance(30_000)
    await clickRule(root, 'all')
    assert.equal(net.calls.length, 3, 'verified again at 30 s')
    clock.advance(29_999) // 59.999 s after the fetch; the read at 30 s did not extend anything
    await clickRule(root, 'lowStock')
    assert.equal(net.calls.length, 4, 'verified again at 59.999 s')
    clock.advance(1) // 60.000 s
    await clickRule(root, 'all')
    assert.equal(net.calls.length, 5, 'verified again at 60 s')
    await clickRule(root, 'lowStock')
    assert.equal(net.calls.length, 6, 'the other query is also verified again')
    await clickRule(root, 'all')
    assert.equal(net.calls.length, 7, 'no completed answer skips a read')
  })

  it('does not reuse an answer across the Asia/Shanghai day change (23:59:50 -> 00:00:05, which is the same UTC day)', async () => {
    const clock = fakeClock(Date.UTC(2026, 9, 31, 15, 59, 50))
    const net = routeFetch((url) => ruleAnswer(url))
    const { root } = await mountPage('/overview/anomalies', { keepCache: true })
    await clickRule(root, 'lowStock')
    assert.equal(net.calls.length, 2)
    clock.set(Date.UTC(2026, 9, 31, 16, 0, 5))
    await clickRule(root, 'all')
    assert.equal(net.calls.length, 3, 'a new business day asks the server')
  })

  it('reopening the page always requests the current answer, including within 60 s', async () => {
    const clock = fakeClock(T0)
    const net = routeFetch((url) => ruleAnswer(url))
    const first = await mountPage('/overview/anomalies', { keepCache: true })
    first.unmount()
    clock.advance(20_000)
    const second = await mountPage('/overview/anomalies', { keepCache: true })
    assert.equal(net.calls.length, 2, 'reopening requests the current answer')
    assert.ok(textOf(second.root).includes('SYN-all'))
    second.unmount()
    clock.advance(40_000)
    const third = await mountPage('/overview/anomalies', { keepCache: true })
    assert.equal(net.calls.length, 3)
    assert.ok(textOf(third.root).includes('SYN-all'))
  })

  it('Refresh, same-query Search and every revisit perform a new read', async () => {
    fakeClock(T0)
    const net = routeFetch((url) => ruleAnswer(url))
    const { root } = await mountPage('/overview/anomalies', { keepCache: true })
    await clickRule(root, 'lowStock')
    await clickRule(root, 'all')
    assert.equal(net.calls.length, 3)
    fire(button(root, t('anomalies.filter.refresh')), 'onClick')
    await flush()
    assert.equal(net.calls.length, 4, 'Refresh performs a new read')
    assert.equal(urlOf(net.calls[3]!).searchParams.get('rule'), 'all')
    await clickRule(root, 'lowStock')
    assert.equal(net.calls.length, 5, 'the next scope is freshly read')
    await clickRule(root, 'all')
    assert.equal(net.calls.length, 6, 'returning does not reuse the refreshed answer')

    submitSearch(root) // nothing changed: a plain re-apply
    await flush()
    assert.equal(net.calls.length, 7, 'same-query Search requests again')
    await clickRule(root, 'lowStock')
    assert.equal(net.calls.length, 8, 'the following query also requests again')
  })

  it('never caches an error and keeps a failure visible (no fallback to an older answer); Retry repeats the request', async () => {
    fakeClock(T0)
    let failing = false
    const net = routeFetch((url) => (failing ? jsonResponse({ title: 'Server' }, 500) : ruleAnswer(url)))
    const { root } = await mountPage('/overview/anomalies', { keepCache: true })
    await clickRule(root, 'all')
    failing = true
    fire(button(root, t('anomalies.filter.refresh')), 'onClick')
    await flush()
    assert.equal(net.calls.length, 2)
    assert.ok(textOf(root).includes(t('state.error.http', { status: 500 })) && !textOf(root).includes('SYN-all'), 'failure is primary; no previous rows remain')
    failing = false
    await clickRule(root, 'lowStock') // a new query after the failure
    assert.equal(net.calls.length, 3)
    failing = true
    await clickRule(root, 'all') // the earlier "all" answer was dropped by the Refresh; this request fails
    assert.equal(net.calls.length, 4, 'not answered from an older entry')
    assert.ok(textOf(root).includes(t('state.error.http', { status: 500 })) && !textOf(root).includes('SYN-all'))
    failing = false
    fire(button(root, t('state.retry')), 'onClick')
    await flush()
    assert.equal(net.calls.length, 5, 'Retry is an actual request')
    assert.ok(textOf(root).includes('SYN-all'))
    await clickRule(root, 'lowStock')
    await clickRule(root, 'all')
    assert.equal(net.calls.length, 7, 'both later queries verify again after Retry')
  })

  it('re-reads unavailable and partial answers while preserving every quality warning', async () => {
    fakeClock(T0)
    const partial = { completeness: 'partial', quality: { assessedCount: 4, unassessableCount: 2, reasons: ['missingStock'] }, warnings: ['SYN note one', 'SYN note two'] }
    const net = routeFetch((url) => {
      const rule = url.searchParams.get('rule')
      if (rule === 'lowStock') return jsonResponse(responseJson(queryOf(url), [], { completeness: 'unavailable', quality: { assessedCount: 0, unassessableCount: 0, reasons: [] } }))
      if (rule === 'slowStock') return ruleAnswer(url, partial)
      return ruleAnswer(url)
    })
    const { root } = await mountPage('/overview/anomalies', { keepCache: true })
    await clickRule(root, 'lowStock')
    await clickRule(root, 'all')
    await clickRule(root, 'lowStock')
    assert.equal(net.calls.length, 4, 'every scope change is verified, including unavailable results')
    await clickRule(root, 'slowStock')
    await clickRule(root, 'all')
    const before = net.calls.length
    await clickRule(root, 'slowStock')
    assert.equal(net.calls.length, before + 1, 'partial answers are verified again')
    const text = textOf(root)
    assert.ok(text.includes(t('anomalies.quality.partialTitle')) && text.includes('SYN note one') && text.includes('SYN note two'), 'every warning is still shown')
    assert.ok(text.includes(t('anomalies.quality.counts', { assessed: '4', unassessable: '2' })))
  })

  it('a superseded request writes nothing: its late answer is not reused afterwards', async () => {
    fakeClock(T0)
    const late = deferred()
    const net = routeFetch((url) => (url.searchParams.get('rule') === 'lowStock' ? late.promise : ruleAnswer(url)))
    const { root } = await mountPage('/overview/anomalies', { keepCache: true })
    await clickRule(root, 'lowStock') // pending
    await clickRule(root, 'all') // a fresh read supersedes the pending lowStock request
    assert.equal(net.signals[1]!.aborted, true)
    late.resolve(ruleAnswer(new URL('http://x/api/overview/anomalies?section=turnover&region=all&rule=lowStock&page=1&pageSize=50')))
    await flush()
    assert.ok(textOf(root).includes('SYN-all') && !textOf(root).includes('SYN-lowStock'))
    const before = net.calls.length
    await clickRule(root, 'lowStock')
    assert.equal(net.calls.length, before + 1, 'the aborted completion was not cached')
  })
})

describe('anomalies page: closed disclosure bodies are not built', () => {
  it('builds the full-evidence body only after the native toggle opens, and drops it when closed', async () => {
    const row = rowJson({
      ruleCodes: ['noSales4d'],
      available: '36',
      weightedDailyUnits: null,
      zeroSalesDays: 5,
      sellableDays: null,
      sellableDaysState: 'missing',
      dailySales: dailyFrom(['1', '1', '0', '0', '0', '0', '0']),
      coverage: { state: 'partial', missingDates: ['2026-10-17', '2026-10-18'], reasonCodes: ['missingSalesDays'] },
    })
    routeFetch(() => jsonResponse(responseJson(baseQuery(), [row], { total: 1, completeness: 'partial', quality: { assessedCount: 1, unassessableCount: 0, reasons: ['missingSalesDays'] } })))
    const { root } = await mountPage()
    const more = byClass(root, 'an-ev__more')[0]!
    assert.equal(byClass(root, 'an-ev__proof').length, 1, 'the matched proof is always there')
    assert.equal(byClass(root, 'an-cov').length, 0, 'no coverage component before the disclosure is opened')
    assert.equal(textOf(findAll(more, (n) => n.tag === 'summary')[0]!), `${t('anomalies.ws.rowCoverage')} · ${coverageLabel('partial')}`, 'only the scope and its state while closed')
    assert.equal(byClass(root, 'an-quality--partial').length, 1, 'the critical quality warning is always visible')
    fire(more, 'onToggle', { target: { open: true } })
    await flush()
    assert.equal(byClass(more, 'an-cov').length, 1)
    assert.ok(textOf(more).includes(t('anomalies.coverage.missingDates', { dates: '10-17, 10-18' })) && textOf(more).includes(reasonLabel('missingSalesDays')))
    fire(more, 'onToggle', { target: { open: false } })
    await flush()
    assert.equal(byClass(root, 'an-cov').length, 0)
  })

  it('builds the hidden ASINs of a campaign only when its disclosure is opened; the first two stay, product details match by exact ASIN', async () => {
    const base = campaignRowJson().campaign as Record<string, unknown>
    const asins = ['SYNASIN001', 'SYNASIN002', 'SYNASIN003', 'SYNASIN004', 'SYNASIN005']
    const campaign = { ...base, asins, products: [{ asin: 'SYNASIN004', imageUrl: null, title: 'Synthetic title 4' }, { asin: 'SYNASIN009', imageUrl: null, title: 'Not in the list' }] }
    routeFetch(() => jsonResponse(responseJson(baseQuery({ section: 'advertising' }), [campaignRowJson({ campaign })], { total: 1 })))
    const { root } = await mountPage('/overview/anomalies?tab=advertising')
    const more = byClass(root, 'an-asins__more')[0]!
    assert.equal(byClass(root, 'an-asin').length, 2, 'only the first two ASIN components while closed')
    assert.ok(textOf(root).includes('SYNASIN001') && textOf(root).includes('SYNASIN002') && !textOf(root).includes('SYNASIN003'))
    assert.ok(textOf(more).includes(t('anomalies.asin.more', { count: 3 })))
    const details = findAll(more, (n) => n.tag === 'details')[0]!
    assert.equal(findAll(details, (n) => n.tag === 'ul').length, 0)
    fire(details, 'onToggle', { target: { open: true } })
    await flush()
    assert.equal(byClass(root, 'an-asin').length, 5)
    for (const asin of asins.slice(2)) assert.ok(textOf(more).includes(asin), asin)
    const titled = byClass(more, 'an-asin').filter((n) => n.props.title === 'Synthetic title 4')
    assert.equal(titled.length, 1)
    assert.ok(textOf(titled[0]!).includes('SYNASIN004'))
    assert.ok(!textOf(more).includes('SYNASIN009'))
    fire(details, 'onToggle', { target: { open: false } })
    await flush()
    assert.equal(byClass(root, 'an-asin').length, 2)
  })
})
