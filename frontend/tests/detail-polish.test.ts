// Detail-polish runtime checks (offline, no browser, no DOM, no new dependency). SYNTHETIC FIXTURES ONLY.
// - stranded CSS: no .vue file may keep text after its last closing SFC block (the compiler silently drops it);
// - competitor panel: the selected day alone shows the cards, the previous day is a separate pending/failed state;
// - keyword panel: a visible status while the rank query runs, never the previous keyword/position matrix as current;
// - sales personnel: rows start as soon as months settle and never wait for settings, which still gates every write.
// The REAL components run in a DOM-free client renderer; Element Plus tags become plain host elements and the network is a
// gated `fetch` stub, so cancellation, stale-response and error paths are exercised through the real request code.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick, type Component, type VNode } from 'vue'
import { t } from '../src/i18n'
import CompetitorMonitoringPanel from '../src/views/operations/competitorMonitoring/CompetitorMonitoringPanel.vue'
import KeywordMonitoringPanel from '../src/views/operations/keywordMonitoring/KeywordMonitoringPanel.vue'
import SalesPersonnelView from '../src/views/salesPersonnel/SalesPersonnelView.vue'
import { jsonResponse, stubFetch } from './helpers'

// ---------------------------------------------------------------- A1: nothing after the last SFC block
const sources = import.meta.glob('../src/**/*.vue', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const reviewCss = import.meta.glob('../src/views/dailyReview/dailyReview.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('confirmed drilldown geometry and header scope', () => {
  it('contains absolute chart helpers inside the local horizontal scroller', () => {
    const css = Object.values(reviewCss)[0]
    assert.ok(/\.dr-cols__bars\s*\{[^}]*position:\s*relative[^}]*overflow-x:\s*auto/.test(css))
  })
  it('keeps global target actions pinned at the right edge without losing the handler', () => {
    const source = sources['../src/views/advertising/detail/ReportTable.vue']
    assert.equal((source.match(/class="rt__global"/g) ?? []).length, 3)
    assert.ok(/\.rt__global\s*\{[^}]*position:\s*sticky;\s*right:\s*0/.test(source))
    assert.ok(source.includes("@click=\"emit('openGlobal', row)\""))
  })
  it('skips only view-only header changes, preserving explicit refresh and address changes', () => {
    const source = sources['../src/views/advertising/CampaignDetailView.vue']
    const condition = source.match(/if \((previous && addressKey === previous\[0\].*)\) return/)
    assert.ok(condition)
    const skip = new Function('addressKey', 'queryKey', 'refresh', 'previous', `return Boolean(${condition[1]})`) as (a: string, q: string, r: number, p: unknown[]) => boolean
    assert.equal(skip('A', 'targets', 0, ['A', 1, 'adGroups', 0]), true)
    assert.equal(skip('A', 'targets', 0, ['A', 1, 'targets', 0]), false)
    assert.equal(skip('B', 'targets', 0, ['A', 1, 'targets', 0]), false)
    assert.equal(skip('A', 'targets', 1, ['A', 1, 'adGroups', 0]), false)
    assert.ok(source.includes('if (valid.value) void detail.run(address.value)'))
  })
})

describe('single-file components keep no text after their last block', () => {
  it('has no stranded CSS or text after the closing style/template/script tag in any component', () => {
    const stranded: string[] = []
    for (const [path, source] of Object.entries(sources)) {
      const end = Math.max(...['</style>', '</template>', '</script>'].map((tag) => source.lastIndexOf(tag) + (source.lastIndexOf(tag) < 0 ? 0 : tag.length)))
      if (source.slice(end).trim() !== '') stranded.push(path)
    }
    assert.deepEqual(stranded, [])
  })

  it('keeps the translation/tools rules of the global panel and the tools padding of the report table inside <style>', () => {
    const styleOf = (file: string): string => {
      const source = sources[`../src/views/advertising/detail/${file}`]
      assert.ok(source, `${file} is bundled`)
      const open = source.lastIndexOf('<style')
      const close = source.lastIndexOf('</style>')
      assert.ok(open >= 0 && close > open, `${file} has a style block`)
      return source.slice(open, close)
    }
    const global = styleOf('GlobalPanel.vue')
    assert.ok(/\.gp__translation\s*\{[^}]*flex-basis:\s*100%/.test(global))
    assert.ok(/\.gp__tools\s*\{[^}]*flex-basis:\s*100%/.test(global))
    assert.ok(/\.rt__tools\s*\{[^}]*padding:/.test(styleOf('ReportTable.vue')))
  })
})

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

const textOf = (node: HostNode): string => node.text + node.children.map(textOf).join('')

function findAll(node: HostNode, predicate: (n: HostNode) => boolean, out: HostNode[] = []): HostNode[] {
  if (predicate(node)) out.push(node)
  for (const child of node.children) findAll(child, predicate, out)
  return out
}

/** A host button by the text it shows; throws when there is none so a typo never passes silently. */
function button(root: HostNode, label: string): HostNode {
  const all = findAll(root, (n) => n.tag === 'el-button')
  const found = all.filter((n) => textOf(n).includes(label))
  assert.ok(found.length > 0, `button "${label}" not rendered; rendered: ${all.map(textOf).join(' | ')}`)
  return found[0]
}

/** A host button whose whole text is the label (a substring match would also hit e.g. the month-level delete button). */
function exactButton(root: HostNode, label: string): HostNode {
  const found = findAll(root, (n) => n.tag === 'el-button' && textOf(n).trim() === label)
  assert.ok(found.length > 0, `button "${label}" not rendered`)
  return found[0]
}

function click(node: HostNode): void {
  const handler = node.props.onClick as (() => unknown) | undefined
  assert.ok(handler, 'node has no click handler')
  void handler()
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
    await nextTick()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
}

const kebab = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
const passthrough = (tag: string) =>
  defineComponent({
    inheritAttrs: false,
    setup(_props, { slots, attrs }) {
      return () => h(tag, { ...attrs }, slots.default?.() as VNode[] | undefined)
    },
  })
const EL_NAMES = [
  'ElAlert', 'ElButton', 'ElCheckbox', 'ElCheckboxGroup', 'ElDatePicker', 'ElDialog', 'ElDrawer', 'ElEmpty', 'ElImage', 'ElInput', 'ElOption',
  'ElPopconfirm', 'ElPopover', 'ElRadio', 'ElRadioButton', 'ElRadioGroup', 'ElSelect', 'ElSkeleton', 'ElSkeletonItem', 'ElSwitch', 'ElTabPane',
  'ElTable', 'ElTableColumn', 'ElTabs', 'ElTag', 'ElTooltip',
]

const runtimeErrors: unknown[] = []
let restoreFetch: (() => void) | null = null
let unmountAll: Array<() => void> = []
const globals = globalThis as unknown as Record<string, unknown>
let previousDocument: unknown
let previousShadowRoot: unknown

function mount(component: Component, props: Record<string, unknown>): HostNode {
  const root = newNode('root')
  const app = host.createApp(component, props)
  for (const name of EL_NAMES) app.component(name, passthrough(kebab(name)))
  // A throwing setup()/handler would otherwise only be logged and leave an empty tree; surface it to the test instead.
  app.config.errorHandler = (error) => {
    runtimeErrors.push(error)
  }
  app.config.warnHandler = () => {}
  app.mount(root)
  unmountAll.push(() => app.unmount())
  return root
}

beforeEach(() => {
  previousDocument = globals.Document
  previousShadowRoot = globals.ShadowRoot
  globals.Document = class SyntheticDocument {}
  globals.ShadowRoot = class SyntheticShadowRoot {}
})
afterEach(() => {
  for (const unmount of unmountAll) unmount()
  unmountAll = []
  restoreFetch?.()
  restoreFetch = null
  if (previousDocument === undefined) delete globals.Document
  else globals.Document = previousDocument
  if (previousShadowRoot === undefined) delete globals.ShadowRoot
  else globals.ShadowRoot = previousShadowRoot
  const errors = runtimeErrors.splice(0)
  assert.deepEqual(errors, [], 'no runtime error in a mounted component')
})

interface Gate {
  promise: Promise<Response>
  release: (response: Response) => void
}
function gate(): Gate {
  let release!: (response: Response) => void
  const promise = new Promise<Response>((resolve) => {
    release = resolve
  })
  return { promise, release }
}

// ---------------------------------------------------------------- A4: competitor selected day vs previous day
const CM_SCOPE = { projectId: 'P-1', siteCode: 'DE' }
const cmConfig = {
  config: { ...CM_SCOPE, items: [{ asin: 'B012345678', enabled: true }], updatedAt: null },
  businessDate: '2026-10-28', schedule: '10 9 * * *', timeZone: 'Asia/Shanghai', lastRun: null,
}
const cmProduct = (date: string) => ({
  asin: 'B012345678', enabled: true, status: 'available', dataDate: date, imageUrl: 'https://img.example/a.jpg',
  title: 'Synthetic title', price: '54.99', priceBasis: 'listed', currency: 'EUR', coupon: '5%',
  subcategoryRanks: [{ name: 'Sub A', code: 'c1', rank: 8 }], providerId: 'sellersprite', sourceUpdatedAt: null, collectedAt: null,
})
const cmProducts = (date: string) => ({ ...CM_SCOPE, date, businessDate: '2026-10-28', items: [cmProduct(date)] })
const cmNoData = (date: string) => ({ ...CM_SCOPE, date, businessDate: '2026-10-28', items: [{ asin: 'B012345678', enabled: true, status: 'noData' }] })
const loadingCues = (root: HostNode): HostNode[] => findAll(root, (n) => n.tag === 'span' && n.props.role === 'status' && textOf(n) === t('state.loading'))
const dateOf = (url: string): string | null => new URL(url, 'http://x').searchParams.get('date')

describe('competitor panel: the selected day does not wait for the previous day', () => {
  it('shows the cards and unlocks Settings as soon as the selected day answers; the previous day says loading, not "no data"', async () => {
    const previous = gate()
    const stub = stubFetch((call) => {
      if (call.url.includes('/config/')) return jsonResponse(cmConfig)
      if (dateOf(call.url) === '2026-10-27') return previous.promise
      return jsonResponse(cmProducts(dateOf(call.url) ?? ''))
    })
    restoreFetch = stub.restore
    const root = mount(CompetitorMonitoringPanel as Component, { scope: CM_SCOPE })
    await flush()

    assert.ok(textOf(root).includes('B012345678'), 'card is visible while the previous day is still pending')
    assert.equal(loadingCues(root).length, 2, 'price and category cells of the previous day show a loading cue')
    assert.ok(!textOf(root).includes(t('cm.noDayData')), 'a pending previous day is not reported as no data')
    assert.ok(!textOf(root).includes(t('cm.readFailed')), 'a pending previous day is not reported as a failed read')
    assert.equal(button(root, t('cm.reload')).props.loading, false, 'the config read is done: Reload is not busy')
    assert.equal(button(root, t('cm.settings')).props.disabled, false, 'Settings follows the config read, not the optional comparison')

    previous.release(jsonResponse(cmNoData('2026-10-27')))
    await flush()
    assert.equal(loadingCues(root).length, 0)
    assert.ok(textOf(root).includes(t('cm.noDayData')), 'once answered without data, the previous day says no data')
    assert.equal(stub.calls.filter((call) => call.method !== 'GET').length, 0, 'nothing is written')
  })

  it('keeps a failed previous day separate from the selected-day cards', async () => {
    const stub = stubFetch((call) => {
      if (call.url.includes('/config/')) return jsonResponse(cmConfig)
      if (dateOf(call.url) === '2026-10-27') return jsonResponse({ title: 'SYN boom' }, 500)
      return jsonResponse(cmProducts(dateOf(call.url) ?? ''))
    })
    restoreFetch = stub.restore
    const root = mount(CompetitorMonitoringPanel as Component, { scope: CM_SCOPE })
    await flush()

    assert.ok(textOf(root).includes('B012345678'))
    assert.equal(loadingCues(root).length, 0)
    assert.ok(textOf(root).includes(t('cm.readFailed')), 'previous-day cells report the failed read')
    const alerts = findAll(root, (n) => n.tag === 'el-alert').map((n) => String(n.props.title))
    assert.ok(alerts.some((title) => title.startsWith('2026-10-27')), 'the previous-day error is its own alert')
    assert.ok(!alerts.some((title) => title.includes(t('cm.productsFailed'))), 'the selected day did not fail')
  })

  it('a date change aborts the pending previous-day read and its flag never sticks or errors', async () => {
    const stuck = gate()
    let firstPrevious = true
    const stub = stubFetch((call) => {
      if (call.url.includes('/config/')) return jsonResponse(cmConfig)
      const date = dateOf(call.url)
      if (date === '2026-10-27' && firstPrevious) {
        firstPrevious = false
        return stuck.promise
      }
      return jsonResponse(cmProducts(date ?? ''))
    })
    restoreFetch = stub.restore
    const root = mount(CompetitorMonitoringPanel as Component, { scope: CM_SCOPE })
    await flush()
    assert.equal(loadingCues(root).length, 2)

    click(findAll(root, (n) => n.props['aria-label'] === '前一天')[0])
    await flush()

    const dates = stub.calls.filter((call) => call.url.includes('/products?')).map((call) => dateOf(call.url))
    assert.deepEqual(dates.slice(-2), ['2026-10-27', '2026-10-26'])
    assert.equal(loadingCues(root).length, 0, 'the superseded read cannot leave the loading cue behind')
    const alerts = findAll(root, (n) => n.tag === 'el-alert').map((n) => String(n.props.title))
    assert.deepEqual(alerts, [], 'an aborted read is not an error')
  })
})

// ---------------------------------------------------------------- A5: keyword rank query status
const KM_SCOPE = { projectId: 'P-1', siteCode: 'DE' }
const KM_ASIN = 'B012345678'
const kmConfig = {
  config: { ...KM_SCOPE, asins: [KM_ASIN], keywords: ['key1'], enabledPairs: [{ asin: KM_ASIN, keyword: 'key1' }], enabled: true, updatedAt: null },
  lastRun: null, businessDate: '2026-10-20', schedule: '0 9 * * *', timeZone: 'Asia/Shanghai',
}
const kmRanks = (position: string) => ({
  ...KM_SCOPE, keyword: 'key1', position, asins: [KM_ASIN], dates: ['2026-10-20'],
  rows: [{ asin: KM_ASIN, date: '2026-10-20', totalRank: 7, page: 1, pageRank: 7, providerId: 'xydc', observedTime: null, collectedAt: '2026-10-20T01:00:00Z' }],
  pairStates: [],
})
const rankStatus = (root: HostNode): HostNode[] => findAll(root, (n) => n.tag === 'p' && n.props.role === 'status' && textOf(n) === t('state.loading'))
const rankTables = (root: HostNode): HostNode[] => findAll(root, (n) => n.tag === 'table' && n.props.class === 'km-table')

describe('keyword panel: loading status for the first query and for position switches', () => {
  it('announces loading before the config arrives, during the first rank query and during a position switch, never showing the old matrix', async () => {
    const config = gate()
    const rankGates: Array<{ position: string; release: (response: Response) => void }> = []
    const stub = stubFetch((call) => {
      const url = new URL(call.url, 'http://x')
      if (url.pathname.endsWith('/config/P-1/DE')) return config.promise
      if (url.pathname.endsWith('/ranks')) {
        const pending = gate()
        rankGates.push({ position: url.searchParams.get('position') ?? '', release: pending.release })
        return pending.promise
      }
      return jsonResponse({ title: 'SYN unrouted' }, 404)
    })
    restoreFetch = stub.restore
    const root = mount(KeywordMonitoringPanel as Component, { scope: KM_SCOPE })
    await flush()
    assert.equal(rankStatus(root).length, 1, 'status before the config is known')
    assert.equal(rankTables(root).length, 0)

    config.release(jsonResponse(kmConfig))
    await flush()
    assert.equal(rankGates.length, 1)
    assert.equal(rankStatus(root).length, 1, 'status during the first rank query')
    assert.equal(rankTables(root).length, 0)

    rankGates[0].release(jsonResponse(kmRanks('or')))
    await flush()
    assert.equal(rankStatus(root).length, 0)
    assert.equal(rankTables(root).length, 1)
    assert.ok(textOf(root).includes(KM_ASIN))

    const radio = findAll(root, (n) => n.tag === 'el-radio-group' && n.props['aria-label'] === t('km.rankType'))[0]
    assert.ok(radio, 'rank type switch is rendered')
    ;(radio.props['onUpdate:modelValue'] as (value: string) => void)('sbv')
    ;(radio.props.onChange as () => void)()
    await flush()
    assert.equal(rankGates.length, 2)
    assert.equal(rankGates[1].position, 'sbv')
    assert.equal(rankStatus(root).length, 1, 'status during the position switch')
    assert.equal(rankTables(root).length, 0, 'the previous position matrix is not shown as current')

    rankGates[1].release(jsonResponse(kmRanks('sbv')))
    await flush()
    assert.equal(rankStatus(root).length, 0)
    assert.equal(rankTables(root).length, 1)
    assert.equal(stub.calls.filter((call) => call.method !== 'GET').length, 0, 'nothing is written')
  })
})

// ---------------------------------------------------------------- A3: personnel rows do not wait for settings
const SP_ROW = {
  rowId: 'SYN-R1', importId: 'I1', sourceRow: 2, month: '2026-10', sequence: '1', sku: 'SYN-SKU-1', asin: 'SYN-ASIN-1', parentAsin: '',
  shop: 'SYN-SHOP', site: 'US', operatorName: '', operatorGroup: 'SYN-G', previousOperator: null, previousStatus: 'missing',
  previousCandidates: [], skuConflict: false, asinConflict: false,
}
const spSettings = { revision: '3', targetGroup: 'SYN-G', knownOperators: ['A'], selectedOperators: ['A'], pendingOperators: [] }
const spMonths = { revision: '3', targetGroup: 'SYN-G', months: [{ month: '2026-10', rowCount: 1 }] }
const spRows = {
  revision: '3', targetGroup: 'SYN-G', month: '2026-10', previousMonth: null, rows: [SP_ROW],
  imports: [{ importId: 'I1', fileName: 'f.xlsx', rowCount: 1 }], totalRows: 1,
}
const confirmTitles = (root: HostNode): string[] => findAll(root, (n) => n.tag === 'el-dialog').map((n) => String(n.props.title ?? '')).filter((title) => title === t('sp.confirm.rows.title'))

describe('sales personnel: rows depend on months only, settings stays the write gate', () => {
  it('shows the rows while settings is pending, keeps every write closed, and opens writes once settings arrives', async () => {
    const settings = gate()
    const stub = stubFetch((call) => {
      const path = new URL(call.url, 'http://x').pathname
      if (path === '/api/sales-personnel/settings') return settings.promise
      if (path === '/api/sales-personnel/months') return jsonResponse(spMonths)
      if (path === '/api/sales-personnel/rows') return jsonResponse(spRows)
      return jsonResponse({ title: 'SYN unrouted' }, 404)
    })
    restoreFetch = stub.restore
    const root = mount(SalesPersonnelView as Component, {})
    await flush()

    const paths = stub.calls.map((call) => new URL(call.url, 'http://x').pathname)
    assert.ok(paths.includes('/api/sales-personnel/rows'), 'rows were requested without waiting for settings')
    assert.ok(textOf(root).includes('SYN-SKU-1'), 'the rows are on screen while settings is still pending')
    assert.equal(button(root, t('sp.action.import')).props.disabled, true, 'import stays closed without settings')
    assert.equal(button(root, t('sp.action.settings')).props.disabled, true)
    assert.equal(button(root, t('sp.month.delete')).props.disabled, true, 'month delete stays closed without settings')
    click(exactButton(root, t('sp.row.delete')))
    await flush()
    assert.equal(confirmTitles(root).length, 0, 'a row delete confirmation does not open without settings')

    settings.release(jsonResponse(spSettings))
    await flush()
    assert.equal(button(root, t('sp.action.import')).props.disabled, false, 'writes open once settings is known')
    click(exactButton(root, t('sp.row.delete')))
    await flush()
    assert.equal(confirmTitles(root).length, 1, 'the delete confirmation opens (nothing is sent before it is confirmed)')
    assert.equal(stub.calls.filter((call) => call.method !== 'GET').length, 0, 'no write was sent')
  })

  it('a failed settings read still ends in the read-error state with a retry, not in an editable table', async () => {
    const stub = stubFetch((call) => {
      const path = new URL(call.url, 'http://x').pathname
      if (path === '/api/sales-personnel/settings') return jsonResponse({ title: 'SYN boom' }, 500)
      if (path === '/api/sales-personnel/months') return jsonResponse(spMonths)
      if (path === '/api/sales-personnel/rows') return jsonResponse(spRows)
      return jsonResponse({ title: 'SYN unrouted' }, 404)
    })
    restoreFetch = stub.restore
    const root = mount(SalesPersonnelView as Component, {})
    await flush()

    assert.ok(!textOf(root).includes('SYN-SKU-1'), 'no table without settings')
    assert.ok(textOf(root).includes(t('sp.retry')), 'the retry action is offered')
    assert.equal(stub.calls.filter((call) => call.method !== 'GET').length, 0)
  })
})
