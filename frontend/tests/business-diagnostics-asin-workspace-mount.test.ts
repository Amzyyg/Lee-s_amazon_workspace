// REAL setup/mount of the exact ASIN workspace component (BdAsinWorkspace.vue) in a DOM-free Vue renderer with a stubbed fetch
// (SYNTHETIC replies from business-diagnostics-asin-fixtures.ts). It records Vue lifecycle errors/warnings: a temporal-dead-zone
// ReferenceError in setup() (a watcher touching a ref declared later) is reported through the app error handler and fails every
// test here. Host doubles are NOT a browser: layout, CSS, focus rings and tooltips are not verified by this file.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { createRenderer, defineComponent, h, markRaw, nextTick, ref, type Component } from 'vue'
import { t } from '../src/i18n'
import type { DiagnosticsAsinQuery } from '../src/types/businessDiagnostics'
import BdAsinWorkspace from '../src/views/diagnostics/BdAsinWorkspace.vue'
import { primaryEvidence, type LossDiagnosisView } from '../src/views/diagnostics/asinDiagnosis'
import { FIX, routeReply, setVariant } from './business-diagnostics-asin-fixtures'
import { jsonResponse, stubFetch } from './helpers'

interface HostNode {
  tag: string
  text: string
  props: Record<string, unknown>
  children: HostNode[]
  parent: HostNode | null
  style: Record<string, unknown>
  scrollIntoView: (options?: unknown) => void
}

const cleanups: Array<() => void> = []
const runtimeErrors: unknown[] = []
const runtimeWarnings: string[] = []
const newNode = (tag: string, text = ''): HostNode =>
  markRaw({ tag, text, props: {}, children: [], parent: null, style: {}, scrollIntoView: () => undefined } as HostNode)
const host = createRenderer<HostNode, HostNode>({
  patchProp(el, key, _previous, next) {
    el.props[key] = next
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
  createElement: (tag) => newNode(tag),
  createText: (text) => newNode('#text', text),
  createComment: (text) => newNode('#comment', text),
  setText: (node, text) => {
    node.text = text
  },
  setElementText: (node, text) => {
    node.text = text
    node.children = []
  },
  parentNode: (node) => node.parent,
  nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
})

const findAll = (root: HostNode, predicate: (node: HostNode) => boolean): HostNode[] => [...(predicate(root) ? [root] : []), ...root.children.flatMap((node) => findAll(node, predicate))]
const hasClass = (node: HostNode, name: string): boolean => String(node.props.class ?? '').split(/\s+/).includes(name)
const textOf = (node: HostNode): string => node.text + node.children.map(textOf).join('')
const flush = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
function setGlobal(key: string, value: unknown): void {
  const old = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  cleanups.push(() => {
    if (old) Object.defineProperty(globalThis, key, old)
    else Reflect.deleteProperty(globalThis, key)
  })
}

const SCOPE: DiagnosticsAsinQuery = { sourceAccount: FIX.acct, marketId: FIX.mkt, endDate: null, displayCurrency: 'CNY', asin: FIX.asin }
interface Net {
  calls: Array<{ url: string; path: string }>
  /** Hold the Nth asin answer until released (1-based); the others answer at once. */
  hold: (n: number) => () => void
  fail: (n: number, status: number) => void
}
function network(): Net {
  const held = new Map<number, Promise<void>>()
  const releases = new Map<number, () => void>()
  const failures = new Map<number, number>()
  let asinCalls = 0
  const stub = stubFetch(async (call) => {
    const url = new URL(call.url, 'http://synthetic')
    assert.equal(call.method, 'GET')
    const hit = routeReply(url)
    assert.ok(hit, `unexpected request ${url.pathname} (the ASIN page never requests the dashboard)`)
    if (url.pathname.endsWith('/asin')) {
      const number = ++asinCalls
      const wait = held.get(number)
      if (wait) await wait
      const failure = failures.get(number)
      if (failure) return jsonResponse({ title: 'readTimeout', code: 'readTimeout', detail: 'No result was returned; retry manually.' }, failure)
    }
    return jsonResponse(hit.body, hit.status)
  })
  cleanups.push(stub.restore)
  const net: Net = {
    calls: [],
    hold: (n) => {
      held.set(n, new Promise<void>((resolve) => releases.set(n, resolve)))
      return () => releases.get(n)?.()
    },
    fail: (n, status) => { failures.set(n, status) },
  }
  Object.defineProperty(net, 'calls', { get: () => stub.calls.map((call) => ({ url: call.url, path: new URL(call.url, 'http://synthetic').pathname })) })
  return net
}

function mountWorkspace(initial: DiagnosticsAsinQuery = SCOPE) {
  const scope = ref<DiagnosticsAsinQuery>(initial)
  const wrapper = defineComponent({
    setup: () => () =>
      h(BdAsinWorkspace, {
        scope: scope.value,
        timeZone: 'Asia/Shanghai',
        titleId: 'bd-asin-title',
        currencyModes: ['original', 'CNY', 'EUR', 'GBP', 'USD'],
        ratesAvailable: true,
        defaultEndDate: FIX.end,
        lastCompleteDay: FIX.end,
      }),
  })
  const root = newNode('root')
  setGlobal('window', { matchMedia: () => ({ matches: true }) })
  const app = host.createApp(wrapper as Component)
  for (const tag of ['el-button', 'el-tooltip', 'el-date-picker', 'el-radio-group', 'el-radio-button', 'el-pagination', 'el-select', 'el-option', 'RouterLink']) {
    app.component(tag, defineComponent({ inheritAttrs: false, setup: (_p, { attrs, slots }) => () => h(tag, attrs, slots.default?.()) }))
  }
  app.config.errorHandler = (error) => runtimeErrors.push(error)
  app.config.warnHandler = (message) => runtimeWarnings.push(message)
  app.mount(root)
  cleanups.push(() => app.unmount())
  return { root, scope }
}

const evidence = (root: HostNode) => {
  const section = findAll(root, (node) => node.props['data-section'] === 'evidence')[0]
  assert.ok(section, 'the evidence section is rendered')
  const tabs = findAll(section, (node) => node.props.role === 'tab')
  const on = tabs.filter((tab) => hasClass(tab, 'bd-evp__tab--on')).map((tab) => textOf(tab))
  const panels = findAll(section, (node) => node.props.role === 'tabpanel')
  const visible = panels.map((panel, index) => [['profit', 'ads', 'stock'][index], panel.style.display !== 'none'] as const).filter(([, shown]) => shown).map(([name]) => name)
  const title = findAll(section, (node) => node.tag === 'h2')[0]
  return { section, tabs, on, visible, title: title ? textOf(title) : '' }
}
const click = (node: HostNode): void => {
  const handler = node.props.onClick
  assert.equal(typeof handler, 'function')
  ;(handler as (event?: unknown) => void)()
}
const tabByLabel = (root: HostNode, label: string): HostNode => {
  const hit = evidence(root).tabs.find((tab) => textOf(tab) === label)
  assert.ok(hit, `tab ${label}`)
  return hit
}

beforeEach(() => setVariant('beforeAds'))
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  assert.deepEqual(runtimeErrors.splice(0).map(String), [], 'no Vue runtime errors (a setup ReferenceError would land here)')
  assert.deepEqual(runtimeWarnings.splice(0), [], 'no Vue runtime warnings')
})

describe('BdAsinWorkspace: real setup and mount', () => {
  it('sets up without a temporal-dead-zone error, makes ONE asin request, no dashboard and no eager advertising request', async () => {
    const net = network()
    const { root } = mountWorkspace()
    await flush()
    assert.deepEqual(net.calls.map((call) => call.path), ['/api/business-diagnostics/asin'])
    const text = textOf(root)
    assert.ok(text.includes('-375.25') && text.includes('(-9.9%)'), 'the four KPI cards rendered from the response')
    assert.equal(findAll(root, (node) => hasClass(node, 'bd-akpi')).length, 4)
    assert.ok(findAll(root, (node) => node.props['data-agent'] === 'investigate').length === 1, 'the Agent link is offered for the exactly loaded response')
  })

  it('shows a visible status while the initial read is pending, with no previous business result', async () => {
    const net = network()
    const release = net.hold(1)
    const { root } = mountWorkspace()
    await flush()
    const message = findAll(root, (node) => hasClass(node, 'bd-skeleton__message'))[0]
    assert.ok(message && message.props.role === 'status')
    assert.equal(textOf(message), t('bd.ws.loading'))
    assert.equal(hasClass(message, 'bd-sr'), false, 'loading text is not screen-reader-only')
    assert.equal(findAll(root, (node) => hasClass(node, 'bd-akpi')).length, 0)
    release()
    await flush()
    assert.equal(findAll(root, (node) => hasClass(node, 'bd-skeleton__message')).length, 0)
    assert.equal(findAll(root, (node) => hasClass(node, 'bd-akpi')).length, 4)
  })

  it('clears old results on refresh, renders backend 504 as timeout and retries only on a manual click', async () => {
    const net = network()
    const { root } = mountWorkspace()
    await flush()
    assert.ok(textOf(root).includes('-375.25'))
    const release = net.hold(2)
    net.fail(2, 504)
    const refresh = findAll(root, (node) => node.tag === 'el-button' && textOf(node) === t('bd.toolbar.refresh'))[0]!
    click(refresh)
    await flush()
    assert.ok(!textOf(root).includes('-375.25'))
    assert.equal(findAll(root, (node) => node.props['data-agent'] === 'investigate').length, 0)
    assert.ok(textOf(root).includes(t('bd.ws.loading')))
    release()
    await flush()
    assert.ok(textOf(root).includes(t('bd.err.timeout')))
    assert.ok(!textOf(root).includes('-375.25'))
    assert.equal(net.calls.length, 2, 'no automatic retry after timeout')
    const retryRelease = net.hold(3)
    click(findAll(root, (node) => node.tag === 'el-button' && textOf(node) === t('bd.err.retry'))[0]!)
    await flush()
    assert.equal(net.calls.length, 3)
    assert.ok(!textOf(root).includes('-375.25'))
    retryRelease()
    await flush()
    assert.ok(textOf(root).includes('-375.25'))
  })

  it('opens the PRIMARY accounting evidence once per response: profit branch → profit, ads branch → ad priority overview (no hierarchy request)', async () => {
    const net = network()
    const { root } = mountWorkspace()
    await flush()
    assert.deepEqual([evidence(root).on, evidence(root).visible], [[t('bd.dx.evidence.profit')], ['profit']])
    cleanups.splice(0).reverse().forEach((cleanup) => cleanup())
    runtimeErrors.splice(0)

    setVariant('exceeds')
    const net2 = network()
    const second = mountWorkspace()
    await flush()
    const e = evidence(second.root)
    assert.deepEqual([e.on, e.visible, e.title], [[t('bd.dx.evidence.ads')], ['ads'], t('bd.dx.evidence.ads')])
    assert.ok(textOf(e.section).includes(t('bd.adx.priority.title')) && textOf(e.section).includes('SYN Auto - Main'), 'the priority overview is shown')
    assert.deepEqual(net2.calls.map((call) => call.path), ['/api/business-diagnostics/asin'], 'no campaign/ad-group request until the user drills')
    void net
  })

  it("never overwrites the user's evidence choice on a refresh, and re-applies the primary only for a NEW scope; a stale response is not shown", async () => {
    setVariant('exceeds')
    const net = network()
    const release = net.hold(3)
    const { root, scope } = mountWorkspace()
    await flush()
    click(tabByLabel(root, t('bd.dx.evidence.profit')))
    await flush()
    assert.deepEqual(evidence(root).visible, ['profit'])
    const refresh = findAll(root, (node) => node.tag === 'el-button' && textOf(node) === t('bd.toolbar.refresh'))[0]
    assert.ok(refresh)
    click(refresh)
    await flush()
    assert.equal(net.calls.length, 2, 'a refresh is one more request of the same scope')
    assert.deepEqual(evidence(root).visible, ['profit'], 'the chosen evidence survives the refresh')

    scope.value = { ...SCOPE, displayCurrency: 'EUR' }
    await flush()
    assert.equal(net.calls.length, 3, 'a new scope is one new request')
    assert.ok(!textOf(root).includes('-375.25'), 'the previous scope result is not shown while the new one loads')
    assert.equal(findAll(root, (node) => node.props['data-agent'] === 'investigate').length, 0, 'no Agent link for a scope whose response is not loaded')
    release()
    await flush()
    assert.ok(textOf(root).includes('-375.25'))
    assert.deepEqual(evidence(root).visible, ['ads'], 'the primary investigation is applied again for the new accepted scope')
    const link = findAll(root, (node) => node.props['data-agent'] === 'investigate')[0]
    assert.ok(link)
    assert.deepEqual((link.props.to as { query: Record<string, string> }).query.cur, 'EUR')
  })

  it('prints the stock title and the Shanghai snapshot date ONCE, in the same header row', async () => {
    network()
    const { root } = mountWorkspace()
    await flush()
    click(tabByLabel(root, t('bd.dx.evidence.stock')))
    await flush()
    const e = evidence(root)
    assert.deepEqual([e.on, e.visible, e.title], [[t('bd.dx.evidence.stock')], ['stock'], '库存与售罄'])
    const date = findAll(e.section, (node) => node.props['data-snapshot'] !== undefined)[0]
    assert.ok(date)
    assert.equal(textOf(date), '快照时间 2026-11-16')
    const h2 = findAll(e.section, (node) => node.tag === 'h2')[0]!
    assert.equal(date.parent, h2.parent, 'title and date share the same header row')
    const all = textOf(e.section)
    assert.equal(all.split('库存与售罄').length - 1, 1, 'the stock title is not duplicated')
    assert.equal(all.split('快照时间').length - 1, 1, 'the snapshot date is not duplicated by the panel')
  })

  it('shows the older payload truthfully: no diagnosis, dashes for absent fields, profit evidence as the default', async () => {
    setVariant('oldApi')
    network()
    const { root } = mountWorkspace()
    await flush()
    const text = textOf(root)
    assert.ok(text.includes(t('bd.dx.unavailable')))
    assert.deepEqual(evidence(root).visible, ['profit'])
    const cards = findAll(root, (node) => hasClass(node, 'bd-akpi--stock'))[0]
    assert.ok(cards && textOf(cards).includes('在途：—') && textOf(cards).includes('预留：—'))
  })
})

describe('primaryEvidence (deterministic)', () => {
  const view = (state: LossDiagnosisView['state'], ids: Array<'profit' | 'ads' | 'stock'>): Pick<LossDiagnosisView, 'state' | 'investigate'> => ({
    state,
    investigate: ids.map((id) => ({ id, title: '', detail: '', action: '', tone: 'warn' as const })),
  })
  it('follows the first accounting investigation, never stock, and falls back to profit', () => {
    assert.equal(primaryEvidence(view('ready', ['ads', 'profit', 'stock'])), 'ads')
    assert.equal(primaryEvidence(view('ready', ['profit', 'ads'])), 'profit')
    assert.equal(primaryEvidence(view('ready', ['stock'])), 'profit')
    assert.equal(primaryEvidence(view('ready', [])), 'profit')
    assert.equal(primaryEvidence(view('unavailable', ['ads'])), 'profit')
  })
})
