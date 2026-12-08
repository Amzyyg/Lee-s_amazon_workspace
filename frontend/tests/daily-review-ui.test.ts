// Calm dense workbench pilot: REAL Vue components in a DOM-free client renderer, with synthetic API replies.
// Focus/rect/scroll/ResizeObserver are recorded host doubles, NOT browser, CSS geometry, contrast or visual acceptance.
// No network, database, provider, new dependency or business write. Existing daily-review.test.ts stays unchanged.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, describe, it } from 'node:test'
import { createRenderer, defineComponent, h, markRaw, nextTick, ref, type Component } from 'vue'
import { parseDrResponse } from '../src/api/dailyReview'
import { t } from '../src/i18n'
import { enDailyReview } from '../src/i18n/en.dailyReview'
import { zhCNDailyReview } from '../src/i18n/zh-CN.dailyReview'
import { BD_METRIC_KEYS, BD_RATIO_KEYS } from '../src/types/businessDiagnostics'
import { PAGE_SIZES } from '../src/types/common'
import { DR_NODE_STATES, type DrAsinQuery, type DrNode, type DrTable } from '../src/types/dailyReview'
import DrEvidenceTable from '../src/views/dailyReview/DrEvidenceTable.vue'
import DrNodeDetail from '../src/views/dailyReview/DrNodeDetail.vue'
import DrPathMap from '../src/views/dailyReview/DrPathMap.vue'
import DrWorkspace from '../src/views/dailyReview/DrWorkspace.vue'
import type { DrRestore } from '../src/views/dailyReview/drCodec'
import { nodeStateText, tableAnchor } from '../src/views/dailyReview/drFormat'
import { mergeBundles, type DrBundle } from '../src/views/dailyReview/drGraph'
import { buildForest } from '../src/views/dailyReview/drTree'
import { jsonResponse, stubFetch } from './helpers'

// ---------------------------------------------------------------- Synthetic contract-complete fixture
const scope: DrAsinQuery = { sourceAccount: 'SYN-account', marketId: 'SYN-market', endDate: '2026-11-04', displayCurrency: 'original', asin: 'B0SYNUI' }
const windows = {
  yesterday: { start: '2026-11-04', end: '2026-11-04', days: 1 },
  d7: { start: '2026-10-28', end: '2026-11-03', days: 7 },
  d14: { start: '2026-10-21', end: '2026-11-03', days: 14 },
  baselineIncludesAnalysisDay: false,
}
const metricWindow = (window: typeof windows.yesterday) => ({
  window,
  metrics: {
    ...Object.fromEntries(BD_METRIC_KEYS.map((key) => [key, key === 'units' ? '0' : null])),
    ratios: Object.fromEntries(BD_RATIO_KEYS.map((key) => [key, null])),
    coverage: { state: 'complete', expectedDays: window.days, presentDays: window.days, missingDates: [], reasonCodes: [] },
    provenance: 'SYN',
  },
})
const makeNode = (id: string, lane: DrNode['lane'], state: DrNode['state'], parents: string[] = []): DrNode => ({
  id, lane, state, parents, title: `SYN title ${id}`, detail: `SYN evidence ${id}`,
  operands: [{ key: 'units', label: 'SYN units', value: null, unit: 'count' }], tableIds: [], action: null,
})
const nodes: DrNode[] = [
  { ...makeNode('S0', 'sales', 'triggered'), tableIds: ['daily'] },
  makeNode('S1', 'sales', 'clear', ['S0']),
  makeNode('S2', 'sales', 'insufficient', ['S0']),
  { ...makeNode('P0', 'profit', 'candidate'), action: { key: 'SYN-advice', label: 'SYN manual advice' } },
  makeNode('P1', 'profit', 'notApplicable', ['P0']),
  makeNode('A0', 'advertising', 'notLoaded', ['S1', 'P0']),
]
const table: DrTable = {
  id: 'daily', title: 'SYN daily evidence', grain: 'SYN day', note: 'SYN complete returned set',
  columns: [{ key: 'units', label: 'SYN units', unit: 'count' }],
  rows: [
    { key: 'SYN-zero', label: 'SYN zero day', state: '', note: null, values: { units: '0' }, identity: null, drill: null },
    { key: 'SYN-missing', label: 'SYN missing day', state: '', note: null, values: { units: null }, identity: null, drill: null },
  ],
}
function reply() {
  return {
    queryEcho: {
      route: 'asin', ...scope, businessDate: '2026-11-05',
      shop: { sourceAccount: scope.sourceAccount, marketId: scope.marketId, label: 'SYN shop', shopName: 'SYN shop', marketName: 'SYN:UK', siteCode: 'UK', countryName: null, region: 'UK', regionState: 'resolved', currency: null, currencyReason: null },
      level: null, adType: null, campaignId: null, adGroupId: null, targetFamily: null, targetId: null, page: null, pageSize: null,
    },
    windows, generatedAt: '2026-11-05T01:00:00Z', rows: [], totalRows: 0, truncated: false,
    summary: {
      asin: scope.asin, title: 'SYN workbench product', imageUrl: null, currency: 'GBP',
      yesterday: metricWindow(windows.yesterday), d7: metricWindow(windows.d7), d14: metricWindow(windows.d14),
      dailyUnits7: null, realizedPrice: null, baselinePrice: null,
      salesState: 'unknown', profitState: 'unknown', cvrComparison: 'unknown', priceComparison: 'unknown',
      planning: { observedAdShare: null, observedOrganicOrders7: null, targetAdOrders: null, requiredClicks: null, requiredImpressions: null, clickGap: null, impressionGap: null, state: 'insufficient', definition: 'SYN definition', reasonCodes: [] },
    },
    nodes, tables: [table, { ...table, id: 'SYN-extra', title: 'SYN additional evidence' }], stock: null, loss: null,
    conversion: { requested: 'original', applied: 'original', rateAsOf: null, rateSource: null, unavailableReason: null },
    warnings: ['SYN server warning'],
  }
}
function fixture() {
  const bundle: DrBundle = { key: 'SYN-bundle', level: 'asin', response: parseDrResponse(reply(), 'asin', scope) }
  return { bundle, graph: mergeBundles([bundle]) }
}
const restoreNode = (node: string): DrRestore => ({ node, ad: '', camp: '', grp: '', fam: '', tgt: '' })

// ---------------------------------------------------------------- DOM-free host; geometry is explicitly supplied by tests
interface HostNode {
  tag: string
  props: Record<string, unknown>
  children: HostNode[]
  parent: HostNode | null
  text: string
  style: Record<string, unknown>
  dataset: Record<string, string>
  rect: { top: number; bottom: number }
  scrollTop: number
  focusCalls: unknown[]
  scrollCalls: unknown[]
  focus: (options?: unknown) => void
  scrollIntoView: (options?: unknown) => void
  getBoundingClientRect: () => { top: number; bottom: number }
  querySelectorAll: (selector: string) => HostNode[]
  addEventListener: () => void
}
let activeElement: HostNode | null = null
const cleanups: Array<() => void> = []
const runtimeErrors: unknown[] = []
const runtimeWarnings: string[] = []
function findAll(root: HostNode, predicate: (node: HostNode) => boolean): HostNode[] {
  return [...(predicate(root) ? [root] : []), ...root.children.flatMap((node) => findAll(node, predicate))]
}
const hasClass = (node: HostNode, name: string) => String(node.props.class ?? '').split(/\s+/).includes(name)
const byClass = (root: HostNode, name: string) => findAll(root, (node) => hasClass(node, name))
const textOf = (root: HostNode): string => root.text + root.children.map(textOf).join('')
const byId = (root: HostNode, id: string) => findAll(root, (node) => node.props.id === id)[0] ?? null
const allNodes = (root: HostNode) => findAll(root, (node) => node.props['data-node'] !== undefined)
const nodeButton = (root: HostNode, id: string) => {
  const node = allNodes(root).find((item) => item.props['data-node'] === id)
  assert.ok(node, `node ${id} must be rendered`)
  return node
}
function newNode(tag: string, text = ''): HostNode {
  const node: HostNode = {
    tag, text, props: {}, children: [], parent: null, style: {}, dataset: {}, rect: { top: 20, bottom: 40 }, scrollTop: 0,
    focusCalls: [], scrollCalls: [], addEventListener: () => {},
    focus(options) { this.focusCalls.push(options); activeElement = this },
    scrollIntoView(options) { this.scrollCalls.push(options) },
    getBoundingClientRect() { return this.rect },
    querySelectorAll(selector) { assert.equal(selector, '[data-node]'); return allNodes(this) },
  }
  return markRaw(node) // Real DOM elements are non-reactive; host doubles must preserve the same identity semantics.
}
const host = createRenderer<HostNode, HostNode>({
  patchProp(el, key, _previous, next) {
    el.props[key] = next
    if (key === 'data-node') el.dataset.node = String(next)
  },
  insert(child, parent, anchor) {
    if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1)
    child.parent = parent
    const at = anchor ? parent.children.indexOf(anchor) : -1
    if (at >= 0) parent.children.splice(at, 0, child)
    else parent.children.push(child)
  },
  remove(child) {
    if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1)
    child.parent = null
  },
  createElement: (tag) => newNode(tag), createText: (text) => newNode('#text', text), createComment: (text) => newNode('#comment', text),
  setText: (node, text) => { node.text = text },
  setElementText: (node, text) => { node.text = text; node.children = [] },
  parentNode: (node) => node.parent,
  nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
})
const flush = async () => {
  for (let i = 0; i < 6; i += 1) { await new Promise<void>((resolve) => setTimeout(resolve, 0)); await nextTick() }
}
function setGlobal(key: string, value: unknown) {
  const old = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  cleanups.push(() => { if (old) Object.defineProperty(globalThis, key, old); else Reflect.deleteProperty(globalThis, key) })
}
function mount(component: Component, props: Record<string, unknown> = {}, reducedMotion = false) {
  const root = newNode('root')
  const body = newNode('body')
  activeElement = body
  setGlobal('document', { getElementById: (id: string) => byId(root, id), get activeElement() { return activeElement }, body })
  setGlobal('window', { matchMedia: () => ({ matches: reducedMotion }) })
  const app = host.createApp(component, props)
  for (const tag of ['el-button', 'el-select', 'el-option', 'el-tooltip', 'el-progress', 'RouterLink']) {
    app.component(tag, defineComponent({ inheritAttrs: false, setup(_p, { attrs, slots }) { return () => h(tag, attrs, slots.default?.()) } }))
  }
  app.config.errorHandler = (error) => runtimeErrors.push(error)
  app.config.warnHandler = (message) => runtimeWarnings.push(message)
  app.mount(root)
  let mounted = true
  const unmount = () => { if (mounted) { app.unmount(); mounted = false } }
  cleanups.push(unmount)
  return { root, body, unmount }
}
async function mountMap(initial: string | null = null) {
  const { graph } = fixture()
  const focused = ref(initial)
  const wrapper = defineComponent({ setup: () => () => h(DrPathMap, { graph, focused: focused.value, related: new Set<string>(), headingId: 'SYN-heading', onFocus: (id: string) => { focused.value = id } }) })
  const mounted = mount(wrapper)
  await flush()
  return { ...mounted, graph, focused }
}
function fire(node: HostNode, event: string, ...args: unknown[]) {
  const handler = node.props[event]
  assert.equal(typeof handler, 'function', `${node.tag} ${event}`)
  ;(handler as (...args: unknown[]) => unknown)(...args)
}
async function key(node: HostNode, name: string) {
  let prevented = false
  fire(node, 'onKeydown', { key: name, preventDefault: () => { prevented = true } })
  await flush()
  return prevented
}
function network() {
  const stub = stubFetch((call) => {
    assert.equal(new URL(call.url, 'http://synthetic').pathname, '/api/daily-review/asin', 'no ad/JEV/provider request from presentation changes')
    assert.equal(call.method, 'GET')
    return jsonResponse(reply())
  })
  cleanups.push(stub.restore)
  return stub
}
async function mountWorkspace(restore: DrRestore | null = null, reduced = false) {
  const net = network()
  const emitted: DrRestore[] = []
  const mounted = mount(DrWorkspace, { scope, shopLabel: 'SYN shop', timeZone: 'Europe/London', inCohort: true, restore, onUrl: (value: DrRestore) => emitted.push(value) }, reduced)
  await flush()
  assert.equal(net.calls.length, 1)
  assert.ok(byId(mounted.root, 'dr-ws-detail-title'))
  return { ...mounted, net, emitted }
}
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  activeElement = null
  assert.deepEqual(runtimeErrors.splice(0), [], 'no Vue runtime errors')
  assert.deepEqual(runtimeWarnings.splice(0), [], 'no Vue runtime warnings')
})

// ---------------------------------------------------------------- New presentation behavior
describe('daily review pilot: complete outline and focus', () => {
  it('renders every node once, all six states, secondary parents and exactly one tab stop', async () => {
    const { root, graph, focused } = await mountMap()
    assert.deepEqual(allNodes(root).map((node) => node.dataset.node), buildForest(graph).order)
    for (const state of DR_NODE_STATES) assert.ok(textOf(root).includes(nodeStateText(state)), state)
    assert.equal(byClass(root, 'dr-map__count').length, 6)
    assert.ok(textOf(nodeButton(root, 'A0')).includes('SYN title S1'))
    assert.ok(textOf(nodeButton(root, 'A0')).includes('SYN title P0'))
    assert.deepEqual(allNodes(root).filter((node) => node.props.tabindex === 0).map((node) => node.dataset.node), ['S0'])
    focused.value = 'not-returned'
    await flush()
    assert.equal(allNodes(root).filter((node) => node.props.tabindex === 0).length, 1)
    focused.value = 'P1'
    await flush()
    assert.equal(nodeButton(root, 'P1').props.tabindex, 0)
    assert.equal(nodeButton(root, 'P1').props['aria-current'], 'step')
  })

  it('ArrowDown traverses the entire forest; left/right/up preserve the existing hierarchy', async () => {
    const { root, graph, focused } = await mountMap('S0')
    const order = buildForest(graph).order
    for (const id of order.slice(1)) {
      assert.equal(await key(nodeButton(root, focused.value!), 'ArrowDown'), true)
      assert.equal(focused.value, id)
      assert.equal(activeElement, nodeButton(root, id))
      assert.deepEqual(activeElement!.focusCalls.at(-1), { preventScroll: true })
      assert.equal(allNodes(root).filter((node) => node.props.tabindex === 0).length, 1)
    }
    assert.equal(await key(nodeButton(root, focused.value!), 'ArrowDown'), false)
    focused.value = 'S0'; await flush()
    await key(nodeButton(root, 'S0'), 'ArrowRight'); assert.equal(focused.value, 'S1')
    await key(nodeButton(root, 'S1'), 'ArrowLeft'); assert.equal(focused.value, 'S0')
    focused.value = 'S2'; await flush()
    await key(nodeButton(root, 'S2'), 'ArrowUp'); assert.equal(focused.value, 'S1')
    assert.equal(await key(nodeButton(root, 'S1'), 'Escape'), false)
  })

  it('external selection reveals only the tree pane, with no focus steal or page scroll', async () => {
    const { root, body, focused } = await mountMap()
    const pane = byClass(root, 'dr-map__scroll')[0]!
    pane.rect = { top: 100, bottom: 300 }; pane.scrollTop = 100
    nodeButton(root, 'P1').rect = { top: 340, bottom: 380 }
    focused.value = 'P1'; await flush()
    assert.equal(pane.scrollTop, 188)
    nodeButton(root, 'S1').rect = { top: 80, bottom: 100 }
    focused.value = 'S1'; await flush()
    assert.equal(pane.scrollTop, 160)
    assert.equal(activeElement, body)
    assert.equal(findAll(root, (node) => node.scrollCalls.length > 0 || node.focusCalls.length > 0).length, 0)
  })
})

describe('daily review pilot: real workspace lifecycle', () => {
  const ids = ['map', 'detail', 'actions', 'sales', 'loss', 'plan', 'ads', 'stock'].map((name) => `dr-ws-${name}`)

  it('keeps eight sections, all nine metrics, extra evidence and default-open warnings together', async () => {
    const { root } = await mountWorkspace()
    for (const id of ids) assert.equal(findAll(root, (node) => node.props.id === id).length, 1, id)
    assert.equal(byClass(root, 'dr-tile').length, 9)
    assert.ok(textOf(root).includes('SYN additional evidence'))
    const warning = byClass(root, 'dr-ws__warnings')[0]!
    assert.ok(warning.props.open === '' || warning.props.open === true)
    const order = findAll(root, () => true)
    assert.ok(order.indexOf(warning) < order.indexOf(byClass(root, 'dr-strip')[0]!))
    assert.ok(hasClass(byClass(root, 'dr-ws')[0]!, 'dr-ws--stack'))
  })

  it('URL node restoration updates selection without moving focus or requesting advertising', async () => {
    const { root, body, emitted, net } = await mountWorkspace(restoreNode('P1'))
    assert.equal(nodeButton(root, 'P1').props['aria-current'], 'step')
    assert.equal(emitted.at(-1)?.node, 'P1')
    assert.equal(activeElement, body)
    assert.equal(findAll(root, (node) => node.focusCalls.length > 0 || node.scrollCalls.length > 0).length, 0)
    assert.equal(net.calls.length, 1)
  })

  it('tree click stays in the tree; inspector and action-origin links focus the updated inspector without a request', async () => {
    const { root, emitted, net } = await mountWorkspace()
    const treeNode = nodeButton(root, 'S0')
    treeNode.focus(); fire(treeNode, 'onClick'); await flush()
    assert.equal(activeElement, treeNode)
    const links = byClass(root, 'dr-detail__links')[0]!
    const child = findAll(links, (node) => node.tag === 'button' && textOf(node).includes('SYN title S1'))[0]!
    fire(child, 'onClick'); await flush()
    assert.equal(emitted.at(-1)?.node, 'S1')
    assert.equal(activeElement, byId(root, 'dr-ws-detail-title'))
    assert.ok(textOf(activeElement!).includes('SYN title S1'))
    assert.deepEqual(activeElement!.focusCalls.at(-1), { preventScroll: true })
    assert.deepEqual(activeElement!.scrollCalls.at(-1), { block: 'nearest', behavior: 'smooth' })
    const action = findAll(byClass(root, 'dr-actions__via')[0]!, (node) => node.tag === 'button')[0]!
    fire(action, 'onClick'); await flush()
    assert.equal(emitted.at(-1)?.node, 'P0')
    assert.equal(activeElement, byId(root, 'dr-ws-detail-title'))
    assert.ok(textOf(activeElement!).includes('SYN title P0'))
    assert.equal(net.calls.length, 1)
  })

  it('section and evidence jumps focus their real anchors and respect reduced motion', async () => {
    const { root, net } = await mountWorkspace(null, true)
    const buttons = findAll(byClass(root, 'dr-ws__jump')[0]!, (node) => node.tag === 'button')
    assert.equal(buttons.length, 8)
    for (const [index, button] of buttons.entries()) {
      fire(button, 'onClick')
      const target = byId(root, ids[index]!)!
      assert.equal(target.props.tabindex, '-1')
      assert.equal(activeElement, target)
      assert.deepEqual(target.focusCalls.at(-1), { preventScroll: true })
      assert.deepEqual(target.scrollCalls.at(-1), { block: 'start', behavior: 'auto' })
    }
    const jump = findAll(byClass(root, 'dr-detail__jump')[0]!, (node) => node.tag === 'button')[0]!
    fire(jump, 'onClick')
    assert.ok(hasClass(activeElement!, 'dr-etable'))
    assert.equal(activeElement!.props.tabindex, -1)
    assert.deepEqual(activeElement!.focusCalls.at(-1), { preventScroll: true })
    assert.deepEqual(activeElement!.scrollCalls.at(-1), { block: 'start', behavior: 'auto' })
    assert.equal(net.calls.length, 1)
  })

  it('workspace widths drive stack/split/wide without remounting panels or extra calls; observer disconnects', async () => {
    let observed: unknown = null
    let disconnected = false
    let resize!: (entries: Array<{ contentRect: { width: number } }>) => void
    class Observer {
      constructor(callback: typeof resize) { resize = callback }
      observe(element: unknown) { observed = element }
      disconnect() { disconnected = true }
    }
    setGlobal('ResizeObserver', Observer)
    const { root, emitted, net, unmount } = await mountWorkspace(restoreNode('P1'))
    const article = byClass(root, 'dr-ws')[0]!
    assert.equal(observed, article)
    const panels = ids.map((id) => byId(root, id))
    const tiles = byClass(root, 'dr-tile')
    const urls = emitted.length
    for (const [width, tier] of [[700, 'stack'], [759, 'stack'], [760, 'split'], [900, 'split'], [1179, 'split'], [1180, 'wide'], [1300, 'wide'], [700, 'stack']] as const) {
      resize([{ contentRect: { width } }]); await flush()
      assert.ok(hasClass(article, `dr-ws--${tier}`), `${width} -> ${tier}`)
      ids.forEach((id, i) => assert.equal(byId(root, id), panels[i], `${id} stays mounted`))
      byClass(root, 'dr-tile').forEach((tile, i) => assert.equal(tile, tiles[i]))
      assert.equal(nodeButton(root, 'P1').props['aria-current'], 'step')
    }
    assert.equal(emitted.length, urls)
    assert.equal(net.calls.length, 1)
    unmount(); assert.equal(disconnected, true)
  })
})

describe('daily review pilot: evidence and source boundaries', () => {
  it('missing evidence anchor falls back to the full inline table, retaining zero versus missing', async () => {
    const { graph, bundle } = fixture()
    const { root } = mount(DrNodeDetail, { entry: graph.byId.get('S0'), graph, bundles: [bundle], campaignState: 'idle', headingId: 'SYN-heading' })
    assert.equal(byId(root, tableAnchor(bundle.key, 'daily')), null)
    fire(findAll(byClass(root, 'dr-detail__jump')[0]!, (node) => node.tag === 'button')[0]!, 'onClick')
    await flush()
    const inline = byClass(root, 'dr-etable--compact')[0]!
    assert.ok(inline)
    assert.equal(findAll(inline, (node) => node.tag === 'tbody')[0]!.children.filter((node) => node.tag === 'tr').length, 2)
    const values = findAll(inline, (node) => node.tag === 'td').map(textOf)
    assert.deepEqual(values, ['0', '—'])
  })

  it('anchored evidence is programmatically focusable and renders every returned row', () => {
    const full = { ...table, rows: Array.from({ length: 63 }, (_, i) => ({ ...table.rows[i % 2]!, key: `SYN-${i}` })) }
    const { root } = mount(DrEvidenceTable, { table: full, anchorId: 'SYN-anchor' })
    assert.equal(byId(root, 'SYN-anchor')!.props.tabindex, -1)
    assert.equal(findAll(root, (node) => node.tag === 'tbody')[0]!.children.filter((node) => node.tag === 'tr').length, 63)
  })

  it('keeps the local CSS boundary, screening lifecycle and pagination, and bilingual hint keys', () => {
    const css = readFileSync('src/views/dailyReview/dailyReview.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\s*\(/i)
    assert.doesNotMatch(css, /(?:container-type|contain|transform|filter|will-change)\s*:|999px|text-transform\s*:\s*uppercase/)
    const marginRule = css.match(/([^{}]+)\{[^{}]*scroll-margin-top:[^{}]*\}/)?.[1] ?? ''
    assert.ok(marginRule.includes('.dr-root .dr-detail__head > h3'), 'focused heading avoids the sticky index')
    const indexStyle = css.match(/\.dr-root \.dr-ws__jump \{([^}]+)\}/)?.[1] ?? ''
    assert.match(indexStyle, /min-height:\s*var\(--dr-nav-h\)/)
    assert.doesNotMatch(indexStyle, /(?:^|[;\s])height\s*:/, 'index can grow to accommodate a classic scrollbar')
    assert.match(css, /prefers-reduced-motion/)
    for (const line of css.split('\n').filter((line) => line.trim().startsWith('.'))) assert.ok(line.trim().startsWith('.dr-root'), line)
    for (const file of ['DrWorkspace.vue', 'DrPathMap.vue', 'DrPathBranch.vue', 'DrNodeDetail.vue']) {
      assert.doesNotMatch(readFileSync(`src/views/dailyReview/${file}`, 'utf8'), /\b(?:localStorage|sessionStorage|indexedDB|caches)\b/)
    }
    const view = readFileSync('src/views/dailyReview/DailyReviewView.vue', 'utf8')
    assert.match(view, /<PageFrame[\s\S]*?class="dr-root"/)
    assert.match(view, /<DrScreenTable\s+v-show="selectedAsin === null"/)
    const screen = readFileSync('src/views/dailyReview/DrScreenTable.vue', 'utf8')
    assert.match(screen, /pageSize\s*=\s*ref\(50\)/)
    assert.deepEqual(PAGE_SIZES, [25, 50, 100, 200])
    assert.match(readFileSync('src/components/table/TablePager.vue', 'utf8'), /pageSizes: \(\) => PAGE_SIZES/)
    assert.deepEqual(Object.keys(enDailyReview).sort(), Object.keys(zhCNDailyReview).sort())
    assert.ok(enDailyReview['dr.map.hintOutline'] && zhCNDailyReview['dr.map.hintOutline'])
    assert.notEqual(t('dr.map.hintOutline'), 'dr.map.hintOutline')
  })
})
