// Top100 panel RUNTIME smoke (offline, no browser, no DOM, no new dependency). SYNTHETIC FIXTURES ONLY (SYN-*).
// It compiles and executes the REAL Top100Panel / T100SettingDialog setup() code:
//  - server render (`vue/server-renderer`) proves the component's setup runs without a ReferenceError (TDZ);
//  - a DOM-free client renderer (`createRenderer`) proves mount, prop (scope) change, async-confirm races and unmount.
// Element Plus components are not registered here, so `el-button` / `el-dialog` render as plain host elements whose `onClick`
// props are invoked directly; the network is a URL-routing `fetch` stub so the real api/top100 parsers run.
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { ElMessageBox } from 'element-plus'
import { createRenderer, createSSRApp, defineComponent, h, nextTick, ref, type Component, type Ref, type VNode } from 'vue'
import { renderToString } from 'vue/server-renderer'
import type { ScopeRef, Top100ConfigWrite, Top100Product } from '../src/types/operations'
import Top100Panel from '../src/views/operations/top100/Top100Panel.vue'
import T100SettingDialog from '../src/views/operations/top100/T100SettingDialog.vue'
import T100Table from '../src/views/operations/top100/T100Table.vue'
import T100Movers from '../src/views/operations/top100/T100Movers.vue'
import CompetitorMonitoringPanel from '../src/views/operations/competitorMonitoring/CompetitorMonitoringPanel.vue'
import { rankMovers, rankMovementIndex, type RankMovement } from '../src/views/operations/top100/top100Compare'
import { jsonResponse, stubFetch, type StubCall } from './helpers'

// ---------------------------------------------------------------- fixtures
const SCOPE_UK: ScopeRef = { projectId: 'SYN-PA', siteCode: 'UK' }
const SCOPE_DE: ScopeRef = { projectId: 'SYN-PA', siteCode: 'DE' }

type Site = 'UK' | 'DE'

const configJson = (site: Site, overrides: Record<string, unknown> = {}) => ({
  config: {
    configId: `SYN-C-${site}`,
    projectId: 'SYN-PA',
    projectName: 'SYN project',
    siteCode: site,
    siteLabel: `SYN ${site}`,
    label: `SYN label ${site}`,
    providerId: 'sellersprite',
    providerName: '卖家精灵',
    interfaceId: 'sellersprite:product_research',
    categoryNodeId: 'SYN-NODE',
    categoryPath: null,
    categoryIdentity: 'SYN-NODE',
    enabled: true,
    state: 'active',
    createdAt: '2026-10-27T09:00:00+08:00',
    updatedAt: '2026-10-27T09:00:00+08:00',
    openRun: null,
    lastRun: null,
    lastSnapshot: null,
    dispatchBlock: null,
    categoryConfirmation: { state: 'confirmed', unavailableReason: null },
    interfaceState: 'confirmed',
    dataLayer: 'installed',
    businessTimeZone: 'Asia/Shanghai',
    businessDate: '2026-10-28',
    asOf: '2026-10-28T10:00:00+08:00',
    ...overrides,
  },
})

const listJson = (site: Site) => ({
  snapshots: [],
  limit: 20,
  offset: 0,
  hasMore: false,
  queryEcho: { projectId: 'SYN-PA', siteCode: site },
  businessTimeZone: 'Asia/Shanghai',
  businessDate: '2026-10-28',
  asOf: null,
})

const runJson = (site: Site, runId = 'SYN-R1') => ({
  runId,
  requestId: 'SYN-Q1',
  moduleKey: 'top100',
  projectId: 'SYN-PA',
  siteCode: site,
  siteLabel: `SYN ${site}`,
  channel: 'manual',
  providerId: 'sellersprite',
  interfaceId: 'sellersprite:product_research',
  categoryConfigId: `SYN-C-${site}`,
  categoryLabel: 'SYN label',
  categoryNodeId: 'SYN-NODE',
  categoryPath: null,
  state: 'processing',
  requestedAt: '2026-10-28T09:00:00+08:00',
  startedAt: null,
  finishedAt: null,
  progress: null,
  businessDate: '2026-10-28',
  snapshotId: null,
  stopRequestedAt: null,
  errorCode: null,
  errorMessage: null,
  notes: [],
  warnings: [],
  businessTimeZone: 'Asia/Shanghai',
})

/** Routes by URL so the real fetch wrappers and parsers run. Writes are recorded in `calls`. */
function routeFetch(configs: Partial<Record<Site, () => Record<string, unknown>>> = {}) {
  return stubFetch((call: StubCall) => {
    const url = new URL(call.url, 'http://x')
    const site = /\/(UK|DE)$/.exec(url.pathname)?.[1] as Site | undefined
    if (url.pathname.startsWith('/api/operations/top100/config/') && call.method === 'GET' && site) {
      return jsonResponse((configs[site] ?? (() => configJson(site)))())
    }
    if (url.pathname === '/api/operations/top100/snapshots' && call.method === 'GET') {
      return jsonResponse(listJson((url.searchParams.get('siteCode') as Site | null) ?? 'UK'))
    }
    if (url.pathname.startsWith('/api/operations/top100/config/') && call.method === 'PUT' && site) {
      return jsonResponse(configJson(site))
    }
    if (url.pathname === '/api/operations/top100/refresh' && call.method === 'POST') {
      const body = call.body as { siteCode: Site }
      return jsonResponse({ run: runJson(body.siteCode), warnings: [] })
    }
    return jsonResponse({ title: `SYN unrouted ${call.method} ${call.url}` }, 404)
  })
}

const isWrite = (call: StubCall): boolean => call.method !== 'GET'

// The shared tests/shim.d.ts declares no assert.match; keep regexp checks local instead of widening the shared shim.
function matches(text: string, pattern: RegExp, message?: string): void {
  assert.ok(pattern.test(text), `${message ?? 'expected match'}: ${pattern} not found in «${text.slice(0, 400)}»`)
}
function notMatches(text: string, pattern: RegExp, message?: string): void {
  assert.ok(!pattern.test(text), `${message ?? 'expected no match'}: ${pattern} unexpectedly found in «${text.slice(0, 400)}»`)
}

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

function textOf(node: HostNode): string {
  return node.text + node.children.map(textOf).join('')
}

function findAll(node: HostNode, predicate: (n: HostNode) => boolean, out: HostNode[] = []): HostNode[] {
  if (predicate(node)) out.push(node)
  for (const child of node.children) findAll(child, predicate, out)
  return out
}

/** Finds a host button by the text it shows. Throws when there is none so a typo never passes silently. */
function button(root: HostNode, label: string): HostNode {
  const all = findAll(root, (n) => n.tag === 'el-button')
  const found = all.filter((n) => textOf(n).includes(label))
  assert.ok(found.length > 0, `button "${label}" not rendered; rendered: ${all.map(textOf).join(' | ')}`)
  return found[0]
}

function click(node: HostNode): void {
  const handler = node.props.onClick as (() => unknown) | undefined
  assert.ok(handler, 'button has no click handler')
  void handler()
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) {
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
  ['ElButton', 'el-button'],
  ['ElDialog', 'el-dialog'],
  ['ElInput', 'el-input'],
  ['ElRadioGroup', 'el-radio-group'],
  ['ElRadio', 'el-radio'],
  ['ElRadioButton', 'el-radio-button'],
  ['ElSwitch', 'el-switch'],
  ['ElDatePicker', 'el-date-picker'],
  ['ElSelect', 'el-select'],
  ['ElOption', 'el-option'],
  ['ElSkeleton', 'el-skeleton'],
  ['ElSkeletonItem', 'el-skeleton-item'],
  ['ElEmpty', 'el-empty'],
  ['ElTable', 'el-table'],
  ['ElTableColumn', 'el-table-column'],
  ['ElTag', 'el-tag'],
  ['ElAlert', 'el-alert'],
  ['ElSegmented', 'el-segmented'],
]

interface Mounted {
  root: HostNode
  scope: Ref<ScopeRef>
  unmount: () => void
}

function mountPanel(initial: ScopeRef): Mounted {
  const root = newNode('root')
  const scope = ref<ScopeRef>(initial)
  const app = host.createApp(
    defineComponent({
      setup: () => () =>
        h(Top100Panel as Component, {
          scope: scope.value,
          projectName: 'SYN project',
          siteLabel: `SYN ${scope.value.siteCode}`,
          fallbackBusinessDate: '2026-10-28',
        }),
    }),
  )
  for (const [name, tag] of EL_TAGS) app.component(name, passthrough(tag))
  // A throwing setup()/handler would otherwise only be logged and leave an empty tree; surface it to the test instead.
  app.config.errorHandler = (error) => {
    runtimeErrors.push(error)
  }
  app.mount(root)
  return { root, scope, unmount: () => app.unmount() }
}

const runtimeErrors: unknown[] = []

// ---------------------------------------------------------------- confirmation + fetch stubs
interface Settle {
  confirm: () => void
  cancel: () => void
}
const confirmations: Settle[] = []
let restoreFetch: (() => void) | null = null
let originalConfirm: unknown = null

function stubConfirm(): void {
  originalConfirm = (ElMessageBox as unknown as { confirm: unknown }).confirm
  confirmations.length = 0
  ;(ElMessageBox as unknown as { confirm: unknown }).confirm = () =>
    new Promise((resolve, reject) => {
      confirmations.push({ confirm: () => resolve('confirm'), cancel: () => reject(new Error('cancel')) })
    })
}

afterEach(() => {
  restoreFetch?.()
  restoreFetch = null
  if (originalConfirm !== null) (ElMessageBox as unknown as { confirm: unknown }).confirm = originalConfirm
  originalConfirm = null
  // Any error Vue swallowed during the test (setup, watcher, handler) fails it here instead of passing silently.
  const swallowed = runtimeErrors.splice(0).map(String)
  assert.deepEqual(swallowed, [], 'Vue reported runtime errors during the test')
})

// ---------------------------------------------------------------- tests
describe('Top100Panel runtime setup (executes the real component)', () => {
  it('server-renders without a ReferenceError: the immediate scope watcher only touches initialised state', async () => {
    const stub = routeFetch()
    restoreFetch = stub.restore
    const app = createSSRApp({
      render: () => h(Top100Panel as Component, { scope: SCOPE_UK, projectName: 'SYN project', siteLabel: 'SYN UK', fallbackBusinessDate: '2026-10-28' }),
    })
    // Vue reports a throwing setup() to the app error handler and renders nothing; an empty string alone would hide a crash.
    const errors: unknown[] = []
    app.config.errorHandler = (error) => {
      errors.push(error)
    }
    for (const [name, tag] of EL_TAGS) app.component(name, passthrough(tag))
    const html = await renderToString(app)
    assert.deepEqual(errors.map(String), [], 'component setup must not throw (e.g. a TDZ ReferenceError)')
    assert.ok(html.length > 0, 'setup rendered content')
    // setup ran far enough to start the scoped reads, and only reads (no dispatch/write) were issued
    assert.ok(stub.calls.some((c) => c.url.startsWith('/api/operations/top100/config/SYN-PA/UK')), 'config read not issued')
    assert.equal(stub.calls.filter(isWrite).length, 0)
  })

  it('mounts with compact enabled status and no persistent schedule description', async () => {
    const stub = routeFetch()
    restoreFetch = stub.restore
    const view = mountPanel(SCOPE_UK)
    await flush()
    const text = textOf(view.root)
    matches(text, /SYN project/, 'the setting summary shows the current project name')
    notMatches(text, /SYN label UK/, 'the stored label is not displayed')
    matches(text, /已启用/)
    notMatches(text, /计划每天 09:00/)
    assert.equal(stub.calls.filter(isWrite).length, 0, 'opening the page must not write or dispatch')
    view.unmount()
  })

  it('does NOT claim a daily schedule when the scheduler is not ready; the real reason is shown', async () => {
    const cases: Array<[string, string, RegExp]> = [
      ['notConfigured', 'SYN task missing', /青龙任务未配置/],
      ['timezoneUnverified', 'SYN tz', /青龙时区未验证/],
      ['schedulerUnreachable', 'SYN down', /青龙不可达/],
    ]
    for (const [blockCode, reason, expected] of cases) {
      const stub = routeFetch({ UK: () => configJson('UK', { dispatchBlock: { blockCode, unavailableReason: reason } }) })
      restoreFetch = stub.restore
      const view = mountPanel(SCOPE_UK)
      await flush()
      const text = textOf(view.root)
      matches(text, /当前无法采集，每日更新未生效/, blockCode)
      matches(text, expected, blockCode)
      assert.ok(text.includes(reason), `${blockCode}: server reason must be visible`)
      notMatches(text, /计划每天 09:00/, `${blockCode}: must not claim the daily schedule`)
      view.unmount()
      stub.restore()
      restoreFetch = null
    }
  })

  it('a running collection is shown as transient, not as an unavailable schedule', async () => {
    const stub = routeFetch({
      UK: () => configJson('UK', { openRun: runJson('UK'), dispatchBlock: { blockCode: 'activeRun', unavailableReason: null } }),
    })
    restoreFetch = stub.restore
    const view = mountPanel(SCOPE_UK)
    await flush()
    const text = textOf(view.root)
    matches(text, /当前有采集正在进行/)
    notMatches(text, /每日更新未生效/)
    view.unmount()
  })
})

describe('Top100Panel async confirmation races', () => {
  it('a confirmation answered AFTER unmount dispatches nothing', async () => {
    const stub = routeFetch()
    restoreFetch = stub.restore
    stubConfirm()
    const view = mountPanel(SCOPE_UK)
    await flush()
    click(button(view.root, '立即更新'))
    await flush()
    assert.equal(confirmations.length, 1, 'confirmation dialog opened')
    view.unmount()
    confirmations[0].confirm()
    await flush()
    assert.equal(stub.calls.filter(isWrite).length, 0, 'no write may follow a confirmation of an unmounted panel')
  })

  it('a confirmation answered after the scope changed dispatches nothing (no stale config with the new scope)', async () => {
    const stub = routeFetch()
    restoreFetch = stub.restore
    stubConfirm()
    const view = mountPanel(SCOPE_UK)
    await flush()
    click(button(view.root, '暂停'))
    await flush()
    assert.equal(confirmations.length, 1)
    view.scope.value = SCOPE_DE
    await flush()
    confirmations[0].confirm()
    await flush()
    assert.equal(stub.calls.filter(isWrite).length, 0, 'the old UK confirmation must not write for DE')
    view.unmount()
  })

  it('a confirmation answered in the SAME scope still dispatches exactly once, to the captured scope', async () => {
    const stub = routeFetch()
    restoreFetch = stub.restore
    stubConfirm()
    const view = mountPanel(SCOPE_UK)
    await flush()
    click(button(view.root, '立即更新'))
    await flush()
    confirmations[0].confirm()
    await flush()
    const writes = stub.calls.filter(isWrite)
    assert.equal(writes.length, 1)
    assert.equal(writes[0].url, '/api/operations/top100/refresh')
    assert.deepEqual(writes[0].body, { projectId: 'SYN-PA', siteCode: 'UK' })
    view.unmount()
  })
})

describe('T100SettingDialog form retention', () => {
  it('has no editable name, sends the current project name, and keeps typed values across a poll but refills for another target', async () => {
    const base = configJson('UK').config as Record<string, unknown>
    const config = ref<Record<string, unknown>>(base)
    const open = ref(true)
    const projectName = ref('SYN project')
    const saved: Top100ConfigWrite[] = []
    const Probe = defineComponent({
      setup() {
        return () =>
          h(T100SettingDialog as Component, {
            open: open.value,
            config: config.value,
            projectName: projectName.value,
            busy: false,
            error: null,
            unconfirmedProviders: [],
            onSave: (value: Top100ConfigWrite) => saved.push(value),
          })
      },
    })
    const root = newNode('root')
    const app = host.createApp(Probe)
    for (const [name, tag] of EL_TAGS) app.component(name, passthrough(tag))
    app.config.errorHandler = (error) => {
      runtimeErrors.push(error)
    }
    app.mount(root)
    await flush()

    // Observable surface only: the first el-input is now the category id (there is no name field); onUpdate:modelValue = typing.
    const nodeInput = (): HostNode => {
      const inputs = findAll(root, (n) => n.tag === 'el-input')
      assert.ok(inputs.length > 0, 'dialog inputs rendered')
      return inputs[0]
    }
    const shownNode = (): unknown => nodeInput().props.modelValue
    const type = (value: string): void => {
      const update = nodeInput().props['onUpdate:modelValue'] as ((v: string) => void) | undefined
      assert.ok(update, 'category id input is bound')
      update(value)
    }
    const submit = (): void => {
      const form = findAll(root, (n) => n.tag === 'form')[0]
      const handler = form.props.onSubmit as ((event: { preventDefault: () => void }) => void) | undefined
      assert.ok(handler, 'form submit is bound')
      handler({ preventDefault: () => undefined })
    }

    assert.equal(shownNode(), 'SYN-NODE')
    const shownValues = findAll(root, (n) => n.tag === 'el-input').map((n) => n.props.modelValue)
    assert.ok(!shownValues.includes('SYN label UK'), 'the stored setting name is not an editable value')
    matches(textOf(root), /SYN project/, 'the current project name is displayed')

    // Saving sends the CURRENT project name (not the stored label) and needs no name validation.
    submit()
    assert.equal(saved.length, 1)
    assert.equal(saved[0].label, 'SYN project')
    assert.equal(saved[0].categoryNodeId, 'SYN-NODE')
    projectName.value = 'SYN renamed project'
    await flush()
    submit()
    assert.equal(saved[1].label, 'SYN renamed project')

    type('SYN-TYPED')
    await flush()
    assert.equal(shownNode(), 'SYN-TYPED')

    // Poll: a NEW object for the SAME setting while the dialog is open (what the 15 s poll does).
    config.value = { ...base, asOf: '2026-10-28T10:00:15+08:00', openRun: runJson('UK') }
    await flush()
    assert.equal(shownNode(), 'SYN-TYPED', 'a poll must not wipe typed input')

    // Another edit target while open: the form is re-initialised for it.
    config.value = { ...base, configId: 'SYN-OTHER', categoryNodeId: 'SYN-OTHER-NODE' }
    await flush()
    assert.equal(shownNode(), 'SYN-OTHER-NODE')

    // Close and reopen the SAME target: opening re-initialises (discarding an abandoned edit).
    type('SYN-ABANDONED')
    open.value = false
    await flush()
    open.value = true
    await flush()
    assert.equal(shownNode(), 'SYN-OTHER-NODE', 'reopening starts from the stored setting')
    app.unmount()
  })
})

const tableProduct = (position: number, overrides: Partial<Top100Product> = {}): Top100Product => ({
  position,
  rank: null,
  majorCategoryRank: 100,
  minorCategoryRank: 3,
  minorCategoryName: 'SYN minor',
  imageUrl: null,
  asin: `B0SYNT${String(position).padStart(5, '0')}`,
  asinUrl: null,
  brand: null,
  price: '19.9',
  currency: 'GBP',
  rating: '4.3',
  reviewCount: 1,
  listedAt: null,
  listingDays: null,
  fulfillment: null,
  hasAPlus: null,
  hasVideo: null,
  parentAsin: 'B0PARENT01',
  parentMonthlySales: '3000',
  childSales30d: position === 3 ? null : '600',
  ...overrides,
})

describe('T100Table families', () => {
  it('folds a family to one representative, expands to every child once, never sums the parent units, and resets on a new product list', async () => {
    const family = (): Top100Product[] => [
      tableProduct(1),
      tableProduct(2),
      tableProduct(3),
      tableProduct(4, { minorCategoryRank: 3, parentAsin: 'B0PARENT02', parentMonthlySales: '50', childSales30d: '40' }),
      tableProduct(5, { minorCategoryRank: null, parentAsin: 'B0PARENT01' }),
    ]
    const products = ref<Top100Product[]>(family())
    const root = newNode('root')
    const app = host.createApp(
      defineComponent({ setup: () => () => h(T100Table as Component, { products: products.value, snapshotCurrency: 'GBP' }) }),
    )
    app.config.errorHandler = (error) => {
      runtimeErrors.push(error)
    }
    app.mount(root)
    await flush()

    const bodyRows = (): number => findAll(root, (n) => n.tag === 'tr').length - 1
    const toggles = (): HostNode[] => findAll(root, (n) => n.tag === 'button')

    // 3 variants of parent 01 at rank 3 -> 1 row; parent 02 (same rank, other parent) and the null-rank row stay separate.
    assert.equal(bodyRows(), 3)
    assert.equal(toggles().length, 1)
    assert.equal(toggles()[0].props['aria-expanded'], 'false')
    matches(textOf(root), /3,000/, 'collapsed row shows the parent monthly units once')
    notMatches(textOf(root), /9,000/, 'the repeated parent units are never summed')
    matches(textOf(root), /19\.90/, 'price shows two decimals')

    click(toggles()[0])
    await flush()
    assert.equal(bodyRows(), 1 + 3 + 2, 'header + every child once + the two other rows')
    assert.equal(toggles().length, 1)
    assert.equal(toggles()[0].props['aria-expanded'], 'true')
    matches(textOf(root), /600/, 'child rows show the child 30-day units')
    assert.equal(findAll(root, (n) => n.tag === 'img').length, 0)

    // A new product list (another snapshot/scope/re-read) starts collapsed again.
    products.value = family()
    await flush()
    assert.equal(bodyRows(), 3)
    assert.equal(toggles()[0].props['aria-expanded'], 'false')
    app.unmount()
  })
})

// ---------------------------------------------------------------- rank movement: table column, mover lists, stale baseline
const listSnapshotJson = (site: Site, snapshotId: string, businessDate: string) => ({
  snapshotId,
  projectId: 'SYN-PA',
  siteCode: site,
  siteLabel: `SYN ${site}`,
  businessDate,
  categoryConfigId: 'SYN-C1',
  categoryLabelAtCollection: 'SYN category',
  categoryNodeIdAtCollection: 'SYN-NODE',
  categoryPathAtCollection: null,
  providerId: 'sellersprite',
  providerName: '卖家精灵',
  interfaceId: 'sellersprite:product_research',
  rankKind: 'subCategoryBsrRank',
  expectedCount: 1,
  productCount: 1,
  pageCount: 1,
  collectedAt: `${businessDate}T09:01:00+08:00`,
  publishedAt: `${businessDate}T09:02:00+08:00`,
  runId: 'SYN-R1',
  completeness: 'complete',
})

const detailJson = (site: Site, snapshotId: string, businessDate: string, products: unknown[]) => ({
  snapshot: {
    ...listSnapshotJson(site, snapshotId, businessDate),
    configId: 'SYN-C1',
    categoryLabelAtCollection: 'SYN category',
    categoryNodeId: 'SYN-NODE',
    categoryPath: null,
    expectedCount: products.length,
    productCount: products.length,
    completeness: 'complete',
    currency: 'GBP',
    products,
  },
})

/** Today and previous day per site; DE has NO previous-day list at all. Routes by URL so the real parsers run. */
function routeFetchWithPreviousDay() {
  return stubFetch((call: StubCall) => {
    const url = new URL(call.url, 'http://x')
    if (url.pathname.startsWith('/api/operations/top100/config/') && call.method === 'GET') {
      const site = /(UK|DE)$/.exec(url.pathname)?.[1] as Site | undefined
      if (site) return jsonResponse(configJson(site))
    }
    if (url.pathname === '/api/operations/top100/snapshots' && call.method === 'GET') {
      const site = (url.searchParams.get('siteCode') as Site | null) ?? 'UK'
      const date = url.searchParams.get('date')
      const snapshots =
        site === 'UK'
          ? date === '2026-10-27'
            ? [listSnapshotJson('UK', 'SYN-S-UK-PREV', '2026-10-27')]
            : [listSnapshotJson('UK', 'SYN-S-UK-NOW', '2026-10-28')]
          : date === '2026-10-27'
            ? []
            : [listSnapshotJson('DE', 'SYN-S-DE-NOW', '2026-10-28')]
      return jsonResponse({ snapshots, limit: 20, offset: 0, hasMore: false, queryEcho: { projectId: 'SYN-PA', siteCode: site }, businessDate: '2026-10-28', asOf: null })
    }
    if (url.pathname.startsWith('/api/operations/top100/snapshots/') && call.method === 'GET') {
      const id = url.pathname.split('/').pop()
      if (id === 'SYN-S-UK-NOW') {
        return jsonResponse(
          detailJson('UK', id, '2026-10-28', [
            { position: 1, asin: 'B0SYNUKMOVE1', minorCategoryRank: 40 },
            { position: 2, asin: 'B0SYNUKNEW1', minorCategoryRank: 20 },
          ]),
        )
      }
      if (id === 'SYN-S-UK-PREV') return jsonResponse(detailJson('UK', id, '2026-10-27', [{ position: 1, asin: 'B0SYNUKMOVE1', minorCategoryRank: 80 }]))
      if (id === 'SYN-S-DE-NOW') return jsonResponse(detailJson('DE', id, '2026-10-28', [{ position: 1, asin: 'B0SYNDEMOVE1', minorCategoryRank: 5 }]))
    }
    return jsonResponse({ title: `SYN unrouted ${call.method} ${call.url}` }, 404)
  })
}

describe('Top100 rank movement in the real components', () => {
  it('renders 变化 per row (⬆️n, ⬇️n, 新增, "-") with one extra column, and 待对比 when nothing can be compared', async () => {
    const today = [
      tableProduct(1, { asin: 'B0SYNMOVE01', minorCategoryRank: 40, parentAsin: null }),
      tableProduct(2, { asin: 'B0SYNMOVE02', minorCategoryRank: 90, parentAsin: null }),
      tableProduct(3, { asin: 'B0SYNMOVE03', minorCategoryRank: 20, parentAsin: null }),
      tableProduct(4, { asin: 'B0SYNMOVE04', minorCategoryRank: 25, parentAsin: null }),
    ]
    const prior = [
      tableProduct(5, { asin: 'B0SYNMOVE01', minorCategoryRank: 80, parentAsin: null }),
      tableProduct(6, { asin: 'B0SYNMOVE02', minorCategoryRank: 20, parentAsin: null }),
      tableProduct(7, { asin: 'B0SYNMOVE03', minorCategoryRank: 20, parentAsin: null }),
    ]
    const movements = ref<ReadonlyMap<string, RankMovement>>(rankMovementIndex(today, prior))
    const note = ref<string | null>(null)
    const root = newNode('root')
    const app = host.createApp(
      defineComponent({ setup: () => () => h(T100Table as Component, { products: today, snapshotCurrency: 'GBP', movements: movements.value, movementNote: note.value }) }),
    )
    app.config.errorHandler = (error) => {
      runtimeErrors.push(error)
    }
    app.mount(root)
    await flush()

    matches(textOf(root), /变化/, 'the new column header is rendered')
    assert.equal(findAll(root, (n) => n.tag === 'th').length, 16, 'one added column keeps the 15 existing ones')
    matches(textOf(root), /⬆️40/)
    matches(textOf(root), /⬇️70/)
    matches(textOf(root), /新增/)
    assert.ok(findAll(root, (n) => n.tag === 'td').some((cell) => textOf(cell).trim() === '-'), 'unchanged shows the dash')
    notMatches(textOf(root), /待对比/)

    // No complete previous day: every row says so instead of reporting "unchanged" or "new".
    note.value = '暂无昨日完整榜单/无法比较'
    movements.value = new Map()
    await flush()
    const noted = textOf(root)
    assert.equal((noted.match(/待对比/g) ?? []).length, today.length, 'every row names the missing comparison')
    notMatches(noted, /⬆️/)
    notMatches(noted, /新增/)
    app.unmount()
  })

  it('lists 上升排名（Top10） and 跌落榜（Top10） with ASIN, old --> new rank and delta, showing both dates', async () => {
    const today = [
      tableProduct(1, { asin: 'B0SYNMOVE01', minorCategoryRank: 40, parentAsin: null }),
      tableProduct(2, { asin: 'B0SYNMOVE02', minorCategoryRank: 90, parentAsin: null }),
      tableProduct(3, { asin: 'B0SYNMOVE05', minorCategoryRank: 30, parentAsin: null }),
    ]
    const prior = [
      tableProduct(4, { asin: 'B0SYNMOVE01', minorCategoryRank: 80, parentAsin: null }),
      tableProduct(5, { asin: 'B0SYNMOVE02', minorCategoryRank: 20, parentAsin: null }),
    ]
    const movers = rankMovers(today, prior)
    const root = newNode('root')
    const app = host.createApp(
      defineComponent({
        setup: () => () =>
          h(T100Movers as Component, {
            rises: movers.rises,
            falls: movers.falls,
            notice: null,
            currentDate: '2026-10-28',
            priorDate: '2026-10-27',
            baselineText: 'SYN baseline',
          }),
      }),
    )
    app.config.errorHandler = (error) => {
      runtimeErrors.push(error)
    }
    app.mount(root)
    await flush()

    const text = textOf(root)
    matches(text, /上升排名（Top10）/)
    matches(text, /跌落榜（Top10）/)
    matches(text, /2026-10-27/)
    matches(text, /2026-10-28/)
    matches(text, /B0SYNMOVE01/)
    matches(text, /80 → 40/)
    matches(text, /⬆️40/)
    matches(text, /未进/, 'an ASIN absent yesterday is shown as 未进, never as place 101')
    matches(text, /30/)
    matches(text, /⬆️71/)
    matches(text, /20 → 90/)
    matches(text, /⬇️70/)
    app.unmount()
  })

  it('shows compact single-line entries with real thumbnails and no bars; a failed image becomes a dash', async () => {
    const today = [
      tableProduct(1, { asin: 'B0SYNIMGA01', minorCategoryRank: 40, parentAsin: null, imageUrl: 'https://img.example/a.jpg' }),
      tableProduct(2, { asin: 'B0SYNIMGB02', minorCategoryRank: 90, parentAsin: null }),
    ]
    const prior = [
      tableProduct(3, { asin: 'B0SYNIMGA01', minorCategoryRank: 80, parentAsin: null }),
      tableProduct(4, { asin: 'B0SYNIMGB02', minorCategoryRank: 20, parentAsin: null }),
      tableProduct(5, { asin: 'B0SYNGONE09', minorCategoryRank: 10, parentAsin: null, imageUrl: 'https://img.example/gone.jpg' }),
    ]
    const movers = rankMovers(today, prior)
    const root = newNode('root')
    const app = host.createApp(
      defineComponent({
        setup: () => () =>
          h(T100Movers as Component, { rises: movers.rises, falls: movers.falls, notice: null, currentDate: '2026-10-28', priorDate: '2026-10-27', baselineText: null }),
      }),
    )
    app.config.errorHandler = (error) => {
      runtimeErrors.push(error)
    }
    app.mount(root)
    await flush()

    const images = findAll(root, (n) => n.tag === 'img')
    assert.deepEqual(images.map((n) => n.props.src), ['https://img.example/a.jpg', 'https://img.example/gone.jpg'], 'current row image, and the prior-day image of the product that left')
    assert.equal(findAll(root, (n) => n.props.class === 'od-missing').length, 1, 'the product without any image shows a dash, never a generated picture')
    const items = findAll(root, (n) => n.tag === 'li' && String(n.props.class).includes('t100m__item'))
    assert.equal(items.length, 3)
    assert.ok(items.every((item) => findAll(item, (n) => String(n.props.class).includes('t100m__asin')).length === 1))
    assert.equal(findAll(root, (n) => String(n.props.class).includes('t100m__track') || String(n.props.class).includes('t100m__fill')).length, 0)
    const text = textOf(root)
    matches(text, /跌出榜单/)
    matches(text, /20 → 90/)
    matches(text, /10 → 未在榜单/)
    notMatches(text, /101 →|→ 101|⬇️101|⬆️101/, 'the arithmetic place 101 is never displayed as a rank in a row')

    ;(images[0].props.onError as () => void)()
    await flush()
    assert.equal(findAll(root, (n) => n.tag === 'img').length, 1, 'a broken image falls back to the dash')
    assert.equal(findAll(root, (n) => n.props.class === 'od-missing').length, 2)
    app.unmount()
  })

  it('shows the explicit missing-baseline reason instead of two empty lists', async () => {
    const root = newNode('root')
    const app = host.createApp(
      defineComponent({
        setup: () => () =>
          h(T100Movers as Component, {
            rises: [],
            falls: [],
            notice: { kind: 'unavailable', title: '暂无昨日完整榜单/无法比较', detail: 'SYN detail' },
            currentDate: '2026-10-28',
            priorDate: '2026-10-27',
            baselineText: null,
          }),
      }),
    )
    app.config.errorHandler = (error) => {
      runtimeErrors.push(error)
    }
    app.mount(root)
    await flush()
    const text = textOf(root)
    matches(text, /暂无昨日完整榜单\/无法比较/)
    matches(text, /SYN detail/)
    notMatches(text, /上升排名（Top10）/)
    app.unmount()
  })

  it('drops the held comparison when the scope changes: no stale ⬆️ from the previous site', async () => {
    const stub = routeFetchWithPreviousDay()
    restoreFetch = stub.restore
    const view = mountPanel(SCOPE_UK)
    await flush()
    const ukText = textOf(view.root)
    matches(ukText, /⬆️40/, 'UK compares with its own previous day')
    matches(ukText, /新增/, 'UK shows the ASIN that was absent yesterday')
    matches(ukText, /上升排名（Top10）/)

    // DE has no previous-day list: the UK comparison must be gone, not reused.
    view.scope.value = SCOPE_DE
    await flush()
    const deText = textOf(view.root)
    notMatches(deText, /⬆️/)
    assert.equal((deText.match(/待对比/g) ?? []).length, 1, 'the DE row is marked as not compared')
    assert.ok(!deText.includes('B0SYNUKMOVE1') && !deText.includes('B0SYNUKNEW1'), 'no UK product leaks into the DE view')
    matches(deText, /暂无昨日完整榜单\/无法比较/)
    matches(deText, /待对比/)
    view.unmount()
  })
})

it('compact Top100 date input changes only the saved-day GET request', async () => {
  const stub = routeFetch(); restoreFetch = stub.restore
  const view = mountPanel(SCOPE_UK)
  await flush()
  const input = findAll(view.root, node => node.tag === 'input' && node.props.type === 'date')[0]
  assert.ok(input)
  ;(input.props.onChange as (event: unknown) => void)({ target: { value: '2026-10-24' } })
  await flush()
  assert.ok(stub.calls.some(call => call.url.includes('/snapshots?') && new URL(call.url, 'http://x').searchParams.get('date') === '2026-10-24'))
  assert.equal(stub.calls.filter(isWrite).length, 0)
  view.unmount()
})

it('competitor arrows read selected day plus preceding day and never dispatch', async () => {
  const scope = { projectId: 'SYN-PA', siteCode: 'DE' }
  const stub = stubFetch(call => {
    if (call.url.includes('/config/')) return jsonResponse({ config: { ...scope, items: [{ asin: 'B012345678', enabled: true }], updatedAt: null }, businessDate: '2026-10-28', schedule: '10 9 * * *', timeZone: 'Asia/Shanghai', lastRun: null })
    if (call.url.includes('/products?')) return jsonResponse({ ...scope, date: new URL(call.url, 'http://x').searchParams.get('date'), businessDate: '2026-10-28', items: [{ asin: 'B012345678', enabled: true, status: 'noData' }] })
    return jsonResponse({}, 404)
  })
  restoreFetch = stub.restore
  const root = newNode('root')
  const app = host.createApp(CompetitorMonitoringPanel as Component, { scope })
  for (const [name, tag] of EL_TAGS) app.component(name, passthrough(tag))
  app.component('ElPopconfirm', passthrough('el-popconfirm'))
  app.config.errorHandler = error => runtimeErrors.push(error)
  const globals = globalThis as unknown as Record<string, unknown>
  const previousDocument = globals.Document, previousShadowRoot = globals.ShadowRoot
  globals.Document = class SyntheticDocument {}
  globals.ShadowRoot = class SyntheticShadowRoot {}
  try {
  app.mount(root); await flush()
  const dates = () => stub.calls.filter(call => call.url.includes('/products?')).map(call => new URL(call.url, 'http://x').searchParams.get('date'))
  assert.deepEqual(dates(), ['2026-10-28', '2026-10-27'])
  click(findAll(root, node => node.props['aria-label'] === '前一天')[0]); await flush()
  assert.deepEqual(dates().slice(-2), ['2026-10-27', '2026-10-26'])
  click(findAll(root, node => node.props['aria-label'] === '后一天')[0]); await flush()
  assert.deepEqual(dates().slice(-2), ['2026-10-28', '2026-10-27'])
  assert.equal(findAll(root, node => node.props['aria-label'] === '后一天')[0].props.disabled, true)
  assert.equal(stub.calls.filter(isWrite).length, 0)
  } finally {
    app.unmount()
    if (previousDocument === undefined) delete globals.Document; else globals.Document = previousDocument
    if (previousShadowRoot === undefined) delete globals.ShadowRoot; else globals.ShadowRoot = previousShadowRoot
  }
})
