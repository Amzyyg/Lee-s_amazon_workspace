// Real monitor Vue components with a DOM-free renderer, synthetic API and controlled interval clock.
// No browser, database, provider, real HTTP or business writes. SYNTHETIC values only.
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { createRenderer, defineComponent, h, markRaw, nextTick } from 'vue'
import AmazonMonitorView from '../src/views/operations/amazonMonitor/AmazonMonitorView.vue'
import { AMZ_REFRESH_INTERVAL } from '../src/views/operations/amazonMonitor/useAmzAutoRefresh'
import type { AmzRun, AmzTarget } from '../src/types/amazonMonitor'
import { t } from '../src/i18n'

interface Node { tag: string; text: string; props: Record<string, unknown>; children: Node[]; parent: Node | null; style: Record<string, string> }
const node = (tag: string, text = ''): Node => markRaw({ tag, text, props: {}, children: [], parent: null, style: {} })
function insert(child: Node, parent: Node, anchor?: Node | null) {
  if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1)
  child.parent = parent
  const index = anchor ? parent.children.indexOf(anchor) : -1
  parent.children.splice(index < 0 ? parent.children.length : index, 0, child)
}
const host = createRenderer<Node, Node>({
  createElement: tag => node(tag), createText: text => node('#text', text), createComment: text => node('#comment', text),
  setText: (el, text) => { el.text = text }, setElementText: (el, text) => { el.text = text; el.children = [] },
  patchProp: (el, key, _old, value) => { el.props[key] = value }, parentNode: el => el.parent,
  nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null, insert,
  remove: el => { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1); el.parent = null },
  insertStaticContent: (text, parent, anchor) => { const el = node('#text', text); insert(el, parent, anchor); return [el, el] }, setScopeId: () => {},
})
const all = (root: Node): Node[] => [root, ...root.children.flatMap(all)]
const text = (root: Node): string => root.tag === '#comment' ? '' : root.text + root.children.map(text).join('')
const cleanups: (() => void)[] = []
const errors: unknown[] = []
afterEach(() => { while (cleanups.length) cleanups.pop()!(); assert.deepEqual(errors.splice(0), [], 'no Vue runtime error') })
function globalValue(key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  cleanups.push(() => { if (previous) Object.defineProperty(globalThis, key, previous); else Reflect.deleteProperty(globalThis, key) })
}
async function settle() { for (let i = 0; i < 16; i++) { await Promise.resolve(); await nextTick() } }
function event(el: Node | undefined, name: string, value?: unknown) {
  assert.ok(el, 'control exists'); const fn = el.props[name] as (value?: unknown) => void
  assert.equal(typeof fn, 'function', name); fn(value)
}
const control = (root: Node, key: string) => all(root).find(el => el.props['data-amz'] === key)
function activeDialog(root: Node) {
  const dialogs = all(root).filter(n => n.tag === 'el-dialog' && n.props.modelValue === true)
  assert.equal(dialogs.length, 1, 'one open dialog'); return dialogs[0]!
}
const labelled = (root: Node, label: string) => all(root).find(el => el.props['aria-label'] === label)
const opener = (root: Node, asin: string) => all(root).find(n => n.tag === 'button' && n.props['data-amz-open'] === asin)
const pickDate = (root: Node, value: string) => event(control(root, 'date-input'), 'onChange', { target: { value } })

function clock() {
  let now = 0, sequence = 0
  const intervals = new Map<number, { callback: () => void; every: number; next: number }>()
  const listeners = new Set<() => void>()
  const doc = { visibilityState: 'visible', addEventListener: (name: string, fn: () => void) => { if (name === 'visibilitychange') listeners.add(fn) }, removeEventListener: (_name: string, fn: () => void) => listeners.delete(fn) }
  globalValue('document', doc)
  globalValue('setInterval', (callback: () => void, every: number) => { intervals.set(++sequence, { callback, every, next: now + every }); return sequence })
  globalValue('clearInterval', (id: number) => intervals.delete(id))
  return {
    advance(ms: number) { now += ms; for (const timer of intervals.values()) if (now >= timer.next) { timer.next = now + timer.every; timer.callback() } },
    visibility(state: string) { doc.visibilityState = state; for (const fn of listeners) fn() },
    timers: intervals, listeners,
  }
}
const targets: AmzTarget[] = (['shop', 'asin', 'keyword'] as const).map(type => ({ id: type, type, name: type, site: 'Amazon.de', sellerId: type === 'shop' ? 'seller' : '', asin: type === 'asin' ? 'B000000001' : '', keyword: type === 'keyword' ? 'keyword' : '', enabled: true, revision: '1' }))
function run(type: AmzTarget['type'], id: string, date = '2026-11-17', published = false): AmzRun {
  return { id, targetId: type, targetType: type, site: 'Amazon.de', runDate: date, slot: '17', createdAt: date + 'T10:00:00Z', updatedAt: date + 'T10:01:00Z', state: 'completed', listingComplete: true, published, error: null }
}
/** An older-shaped product payload (no ratingValue / deal fields): the parser derives / defaults them honestly. */
function product(runId: string, version: number, asin = 'B000000001') {
  return { runId, asin, title: 'product-v' + version, price: String(version), imageUrl: null, url: null, brand: null, listPrice: null, currency: 'EUR', rating: '3,9 von 5 Sternen', reviewsCount: '15693', coupon: null, promotion: null, badge: null, firstObservedDate: null, detailStatus: null, detailReason: null, isListing: true }
}
const shopRun = (date: string): string => `shop-r-${date}`
const dayBefore = (date: string): string => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10) }
interface Call { url: URL; signal?: AbortSignal | null }
function api(list: AmzTarget[] = targets) {
  const calls: Call[] = []
  const runs: Record<string, AmzRun[]> = Object.fromEntries(list.map(target => [target.id, [run(target.type, target.id + '-r1')]]))
  let version = 1, fail = false, failOptions = false, latestShopDate = '2026-11-17', currentStatus = 'comparable'
  let release: (() => void) | null = null
  let blocked: Promise<void> | null = null
  let releaseOptions: (() => void) | null = null
  let blockedOptions: Promise<void> | null = null
  globalValue('fetch', async (input: string, init?: RequestInit) => {
    assert.equal(init?.method, 'GET', 'refresh only sends GET')
    const url = new URL(String(input), 'http://synthetic.invalid'); calls.push({ url, signal: init?.signal })
    const route = url.pathname.split('/').at(-1), id = url.searchParams.get('targetId') ?? ''
    if (route === 'options') {
      if (blockedOptions) await blockedOptions
      if (failOptions) return Response.json({ code: 'amazonMonitorUnavailable', message: 'synthetic options failure' }, { status: 503 })
      return Response.json({ targets:list, automationEnabled: true, automationRevision: '2', configWritable: true, generatedAt: 'now', warnings: [] })
    }
    if (route === 'shop-day') {
      if (blocked) await blocked
      if (fail) return Response.json({ code: 'amazonMonitorUnavailable', message: 'synthetic failure' }, { status: 503 })
      const date = url.searchParams.get('date') ?? latestShopDate, view = url.searchParams.get('view'), previous = dayBefore(date)
      if (currentStatus === 'ambiguousCurrent') return Response.json({ targetId: id, date, previousDate: previous, view, comparisonStatus: currentStatus, counts: { all: null, added: null, removed: null }, page: Number(url.searchParams.get('page')), pageSize: Number(url.searchParams.get('pageSize')), total: null, items: [], warnings: [] })
      if (currentStatus === 'partialDay') {
        const source = view === 'removed' ? shopRun(date)+'-r5' : view === 'added' ? shopRun(date)+'-r4' : shopRun(date)+'-r6'
        return Response.json({targetId:id,date,previousDate:previous,view,comparisonStatus:currentStatus,counts:{all:null,added:1,removed:1},page:1,pageSize:20,total:1,items:[{product:product(source,version,view==='all'?'LATEST':'ASIN3'),isNew:view!=='all'}],warnings:[]})
      }
      const items = view === 'removed'
        ? [{ product: product(shopRun(previous), version, 'B0REMOVED1'), isNew: false }]
        : [{ product: product(shopRun(date), version), isNew: true }]
      return Response.json({ targetId: id, date, previousDate: previous, view, comparisonStatus: 'comparable', counts: { all: 60, added: 1, removed: 1 }, page: Number(url.searchParams.get('page')), pageSize: Number(url.searchParams.get('pageSize')), total: view === 'all' ? 60 : 1, items, warnings: [] })
    }
    if (route === 'runs') {
      const answer = { targetId: id, runs: [...runs[id]!], truncated: false, warnings: [] }
      if (blocked) await blocked
      return fail ? Response.json({ code: 'amazonMonitorUnavailable', message: 'synthetic failure' }, { status: 503 }) : Response.json(answer)
    }
    if (route === 'product') {
      const runId = url.searchParams.get('runId')!, asin = url.searchParams.get('asin')!
      const selected = list.find(a => a.id === id)?.type === 'shop' ? {...run('shop', runId, runId.slice('shop-r-'.length)),targetId:id} : runs[id]!.find(entry => entry.id === runId)!
      assert.ok(selected, 'exact run exists')
      return Response.json({ targetId: id, run: selected, product: product(selected.id, version, asin), variants: [], history: [], historyTruncated: false, warnings: [] })
    }
    if (route === 'products') {
      const selected = runs[id]!.find(entry => entry.id === url.searchParams.get('runId'))!
      assert.ok(selected, 'exact run exists')
      return Response.json({ targetId: id, run: selected, products: [product(selected.id, version)], page: Number(url.searchParams.get('page')), pageSize: Number(url.searchParams.get('pageSize')), total: 60, warnings: [] })
    }
    if (route === 'keywords') {
      if (blocked) await blocked
      const date = url.searchParams.get('date'), hour = Number(url.searchParams.get('hour') ?? version)
      return Response.json({ targetId: id, date, scope: url.searchParams.get('scope'), topN: Number(url.searchParams.get('topN')), hours: [], matrix: [], rankSlots: [], selectedHour: hour, selectedRun: null, results: [], page: Number(url.searchParams.get('page')), pageSize: Number(url.searchParams.get('pageSize')), total: 0, truncated: false, warnings: ['keyword-v' + version] })
    }
    throw new Error('Unexpected request ' + url.pathname)
  })
  return {
    calls, runs, setVersion(value: number) { version = value }, fail(value: boolean) { fail = value }, failOptions(value: boolean) { failOptions = value }, setLatestShopDate(value: string) { latestShopDate = value }, setCurrentStatus(value: string) { currentStatus = value },
    hold() { blocked = new Promise<void>(done => { release = done }) }, release() { blocked = null; release?.() },
    holdOptions() { blockedOptions = new Promise<void>(done => { releaseOptions = done }) }, releaseOptions() { blockedOptions = null; releaseOptions?.() },
    count(route: string, target?: string) { return calls.filter(call => call.url.pathname.endsWith('/' + route) && (!target || call.url.searchParams.get('targetId') === target)).length },
    last(route: string) { return calls.filter(call => call.url.pathname.endsWith('/' + route)).at(-1)!.url.searchParams },
  }
}
async function mount() {
  const root = node('root'), app = host.createApp(AmazonMonitorView)
  for (const tag of ['el-config-provider', 'el-button', 'el-select', 'el-option', 'el-input', 'el-input-number', 'el-radio-group', 'el-radio-button', 'el-tag', 'el-pagination', 'el-dialog', 'el-drawer', 'el-table']) {
    app.component(tag, defineComponent({ inheritAttrs: false, props: ['modelValue'], setup(props, { attrs, slots }) {
      return () => h(tag, { ...attrs, modelValue: props.modelValue }, tag === 'el-table' ? JSON.stringify(attrs.data) :
        (tag === 'el-dialog' || tag === 'el-drawer') && !props.modelValue ? [] : [slots.default?.(), slots.footer?.()])
    } }))
  }
  app.config.errorHandler = error => { errors.push(error) }
  app.config.warnHandler = () => {}
  app.mount(root); cleanups.push(() => app.unmount())
  await settle()
  return { root, app, tab: async (type: string) => { event(control(root, 'tab-' + type), 'onClick'); await settle() } }
}

describe('monitor refresh lifecycle and data wiring', () => {
  it('one ten-minute clock refreshes options and the same shop day, pauses when hidden, resumes once, and cleans up', async () => {
    const timer = clock(), net = api(), view = await mount()
    assert.equal(AMZ_REFRESH_INTERVAL, 600000); assert.equal(timer.timers.size, 1)
    assert.equal(net.count('shop-day'), 1); assert.equal(net.count('runs'), 0, 'the shop desk needs no run list')
    assert.equal(net.last('shop-day').has('date'), false, 'default follows the latest date WITH data (server-resolved), not wall-clock today')
    timer.advance(599999); await settle(); assert.equal(net.count('options'), 1)
    net.setVersion(2); timer.advance(1); await settle()
    assert.equal(net.count('options'), 2); assert.equal(net.count('shop-day'), 2)
    assert.ok(text(view.root).includes('product-v2'))
    timer.visibility('hidden'); timer.advance(600000); await settle(); assert.equal(net.count('options'), 2)
    timer.visibility('visible'); await settle(); assert.equal(net.count('options'), 3); assert.equal(net.count('shop-day'), 3)
    view.app.unmount(); cleanups.pop(); assert.equal(timer.timers.size, 0); assert.equal(timer.listeners.size, 0)
    timer.advance(600000); await settle(); assert.equal(net.count('options'), 3)
  })

  it('shop: gallery by default, one read per query, same-day refresh keeps search/page/drawer, pinned date survives refresh, follow-latest discovers a new date', async () => {
    clock(); const net = api(), view = await mount()
    assert.ok(labelled(view.root, t('amz.products.cardsLabel')), 'gallery is the default layout')
    assert.ok(text(view.root).includes(t('amz.day.newBadge')), 'a genuinely new link carries NEW!! in All')
    assert.ok(text(view.root).includes('3.9') && text(view.root).includes('(15693)'), 'fractional rating and review count from source text')
    event(all(view.root).find(n => n.tag === 'el-input'), 'onUpdate:modelValue', 'product'); await settle()
    event(labelled(view.root, t('amz.products.search')), 'onSubmit', { preventDefault() {} }); await settle()
    event(all(view.root).find(n => n.tag === 'el-pagination'), 'onUpdate:currentPage', 2); await settle()
    assert.equal(net.last('shop-day').get('page'), '2'); assert.equal(net.last('shop-day').get('q'), 'product')
    event(opener(view.root, 'B000000001'), 'onClick'); await settle()
    assert.equal(net.count('product'), 1); assert.equal(net.last('product').get('runId'), shopRun('2026-11-17'))
    const sameRead = net.count('shop-day')
    event(control(view.root, 'layout-table'), 'onClick'); await settle()
    assert.ok(labelled(view.root, t('amz.products.tableLabel')), 'table stays available as the alternate layout')
    assert.equal(net.count('shop-day'), sameRead, 'layout toggle never refetches'); assert.equal(net.count('product'), 1, 'drawer stays open without a new read')
    event(control(view.root, 'layout-cards'), 'onClick'); await settle(); assert.equal(net.count('shop-day'), sameRead)
    net.setVersion(2)
    event(control(view.root, 'refresh-all'), 'onClick'); event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    assert.equal(net.count('shop-day'), sameRead + 1, 'concurrent refresh clicks send one read'); assert.equal(net.count('product'), 2, 'open drawer re-reads after the same-day read')
    assert.equal(net.last('shop-day').get('page'), '2'); assert.equal(net.last('shop-day').get('q'), 'product'); assert.ok(text(view.root).includes('product-v2'))

    pickDate(view.root, '2026-11-15'); await settle()
    assert.equal(net.last('shop-day').get('date'), '2026-11-15'); assert.equal(net.last('shop-day').get('page'), '1')
    assert.equal(net.count('product'), 2, 'a changed date closes the drawer instead of reading another day')
    net.setLatestShopDate('2026-11-18')
    event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    assert.equal(net.last('shop-day').get('date'), '2026-11-15', 'an explicit date is kept on refresh')
    event(control(view.root, 'date-prev'), 'onClick'); await settle(); assert.equal(net.last('shop-day').get('date'), '2026-11-14', 'previous calendar day')
    const beforeFollow = net.count('shop-day')
    event(control(view.root, 'follow-latest'), 'onClick'); await settle()
    assert.equal(net.count('shop-day'), beforeFollow + 1); assert.equal(net.last('shop-day').has('date'), false)
    assert.equal(control(view.root, 'date-input')?.props.value, '2026-11-18', 'following latest discovers the newer stored date')
  })

  it('shop: following latest returns to page 1 only on a real day rollover; same-day refresh keeps the page; page 1 sends nothing extra', async () => {
    clock(); const net = api(), view = await mount()
    event(all(view.root).find(n => n.tag === 'el-pagination'), 'onUpdate:currentPage', 2); await settle()
    assert.equal(net.last('shop-day').get('page'), '2')
    let before = net.count('shop-day')
    event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    assert.equal(net.count('shop-day'), before + 1); assert.equal(net.last('shop-day').get('page'), '2', 'same resolved day keeps the page')
    net.setLatestShopDate('2026-11-18'); before = net.count('shop-day')
    event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    assert.equal(net.count('shop-day'), before + 2, 'one refresh read + exactly one first-page read after the rollover')
    assert.equal(net.last('shop-day').get('page'), '1'); assert.equal(net.last('shop-day').has('date'), false)
    assert.equal(control(view.root, 'date-input')?.props.value, '2026-11-18')
    net.setLatestShopDate('2026-11-19'); before = net.count('shop-day')
    event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    assert.equal(net.count('shop-day'), before + 1, 'already on page 1: a rollover sends no extra read')
  })

  it('shop: an ambiguous current snapshot with unknown counts shows its concise status, never "no links"', async () => {
    clock(); const net = api(); net.setCurrentStatus('ambiguousCurrent'); const view = await mount()
    const body = text(view.root)
    assert.ok(body.includes(t('amz.day.status.ambiguousCurrent', { date: '2026-11-17' })))
    assert.ok(!body.includes(t('amz.day.empty.all')), 'unknown is not a known empty day')
  })

  it('intraday: keep confirmed daily rows even with gaps, while All only shows the latest run', async () => {
    clock(); const net=api(); net.setCurrentStatus('partialDay'); const {root}=await mount()
    assert.ok(opener(root,'LATEST')); assert.equal(opener(root,'ASIN3'),undefined)
    assert.ok(text(root).includes(t('amz.day.status.partialDay'))); assert.ok(text(control(root,'view-added')!).includes('≥1'))
    for (const [view,runId] of [['added','r4'],['removed','r5']] as const) {
      event(control(root,'view-'+view),'onClick'); await settle(); event(opener(root,'ASIN3'),'onClick'); await settle()
      assert.equal(net.last('product').get('targetId'),'shop'); assert.equal(net.last('product').get('runId'),shopRun('2026-11-17')+'-'+runId)
    }
  })
  it('shop: switching ALL | NEW | REMOVED sends exactly one read each; a removed row opens and refreshes its previous-day snapshot', async () => {
    clock(); const net = api(), view = await mount()
    const base = net.count('shop-day')
    event(control(view.root, 'view-removed'), 'onClick'); await settle()
    assert.equal(net.count('shop-day'), base + 1); assert.equal(net.last('shop-day').get('view'), 'removed')
    assert.ok(!text(view.root).includes(t('amz.day.newBadge')), 'no NEW!! outside All')
    event(opener(view.root, 'B0REMOVED1'), 'onClick'); await settle()
    assert.equal(net.last('product').get('runId'), shopRun('2026-11-16'), 'the exact removed row (previous snapshot) drives the drawer')
    assert.ok(text(view.root).includes(t('amz.drawer.lastSeen', { date: '2026-11-16' })))
    event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    assert.equal(net.count('product'), 2); assert.equal(net.last('product').get('runId'), shopRun('2026-11-16'), 'same-date refresh keeps the previous-snapshot run')
    event(control(view.root, 'view-added'), 'onClick'); await settle()
    assert.equal(net.count('shop-day'), base + 3); assert.equal(net.last('shop-day').get('view'), 'added')
    event(control(view.root, 'view-added'), 'onClick'); await settle(); assert.equal(net.count('shop-day'), base + 3, 're-selecting the same view sends nothing')
  })

  it('asin: same refreshed cards and date picker; the chosen date maps to that date\'s stored collection without fallback', async () => {
    clock(); const net = api(); net.runs.asin = [run('asin', 'asin-r2', '2026-11-17', true), run('asin', 'asin-r1', '2026-11-15', true)]
    const view = await mount(); await view.tab('asin')
    assert.equal(net.last('products').get('runId'), 'asin-r2', 'latest date with data')
    assert.equal(control(view.root, 'view-all'), undefined, 'no shop-wide change tabs for one ASIN')
    assert.ok(labelled(view.root, t('amz.products.cardsLabel')))
    pickDate(view.root, '2026-11-15'); await settle(); assert.equal(net.last('products').get('runId'), 'asin-r1')
    net.runs.asin = [run('asin', 'asin-r3', '2026-11-18'), ...net.runs.asin]
    const reads = net.count('products', 'asin')
    event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    assert.equal(net.count('products', 'asin'), reads + 1); assert.equal(net.last('products').get('runId'), 'asin-r1', 'pinned date kept')
    pickDate(view.root, '2026-11-16'); await settle()
    assert.ok(text(view.root).includes(t('amz.day.missingTitle', { date: '2026-11-16' })), 'an explicit date without data says so')
    assert.equal(net.last('products').get('runId'), 'asin-r1', 'no other date is read instead')
    event(control(view.root, 'follow-latest'), 'onClick'); await settle(); assert.equal(net.last('products').get('runId'), 'asin-r3')
  })

  it('keyword refresh reads the same date once, discovers new dates, preserves explicit date/hour/scope/topN, and the mode toggle sends nothing', async () => {
    const timer = clock(), net = api(), view = await mount(); await view.tab('keyword')
    assert.equal(net.count('keywords'), 1)
    event(control(view.root, 'scope-sponsored'), 'onClick'); await settle()
    event(labelled(view.root, t('amz.kw.topN')), 'onChange', 50); await settle()
    const hour = all(view.root).find(n => n.tag === 'button' && n.props['data-amz-hour'] === 5)
    assert.equal(hour?.props['aria-pressed'], false)
    event(hour, 'onClick'); await settle(); assert.equal(net.last('keywords').get('hour'), '5')
    assert.equal(all(view.root).find(n => n.tag === 'button' && n.props['data-amz-hour'] === 5)?.props['aria-pressed'], true, 'selected hour is marked')
    const beforeMode = net.count('keywords')
    event(control(view.root, 'mode-keyword'), 'onClick'); await settle()
    assert.ok(labelled(view.root, t('amz.kw.mode.keyword')), 'fixed keyword grid is shown')
    event(control(view.root, 'mode-asin'), 'onClick'); await settle()
    assert.equal(net.count('keywords'), beforeMode, 'both modes come from the same response')
    const old = net.count('keywords'); net.setVersion(2); timer.advance(600000); await settle()
    assert.equal(net.count('keywords'), old + 1); assert.ok(text(view.root).includes('keyword-v2'))
    assert.equal(net.last('keywords').get('hour'), '5'); assert.equal(net.last('keywords').get('scope'), 'sponsored'); assert.equal(net.last('keywords').get('topN'), '50')
    pickDate(view.root, '2026-11-17'); await settle()
    net.runs.keyword = [run('keyword', 'k-new', '2026-11-18'), ...net.runs.keyword!]
    event(control(view.root, 'refresh-all'), 'onClick'); await settle(); assert.equal(net.last('keywords').get('date'), '2026-11-17')
    assert.ok(text(view.root).includes(t('amz.date.latestOn', { date: '2026-11-18' })), 'a newer stored date is offered, not auto-applied')
    event(control(view.root, 'follow-latest'), 'onClick'); await settle(); assert.equal(net.last('keywords').get('date'), '2026-11-18'); assert.equal(net.last('keywords').has('hour'), false)
    net.runs.keyword = [run('keyword', 'k-next', '2026-11-19'), ...net.runs.keyword!]
    const before = net.count('keywords'); event(control(view.root, 'refresh-keywords'), 'onClick'); await settle()
    assert.equal(net.count('keywords'), before + 1); assert.equal(net.last('keywords').get('date'), '2026-11-19')
    event(all(view.root).find(n => n.tag === 'button' && n.props['data-amz-hour'] === 0), 'onClick'); await settle()
    assert.equal(net.last('keywords').get('hour'), '0', 'explicit hour 0 is sent, not treated as unset')
  })

  it('switching cached tabs cancels the old read, ignores late replies and refreshes only the active tab', async () => {
    const timer = clock(), net = api(), view = await mount()
    net.hold(); event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    const oldCall = net.calls.filter(c => c.url.pathname.endsWith('/shop-day')).at(-1)!
    await view.tab('asin'); assert.equal(oldCall.signal?.aborted, true)
    net.release(); await settle()
    assert.equal(net.count('shop-day'), 2); assert.equal(net.count('products', 'asin'), 1)
    timer.advance(600000); await settle(); assert.equal(net.count('shop-day'), 2); assert.equal(net.count('products', 'asin'), 2)
    await view.tab('shop'); assert.equal(net.count('shop-day'), 3, 'reactivation reads the shop day once')
    assert.equal(timer.timers.size, 1)
  })

  it('failed refresh clears previous results, shows loading then fresh error, preserves UI state, makes no stale request, and recovers on retry', async () => {
    clock(); const net = api(), view = await mount()
    event(all(view.root).find(n => n.tag === 'el-pagination'), 'onUpdate:currentPage', 2); await settle()
    assert.equal(net.last('shop-day').get('page'), '2')
    const before = net.count('shop-day')
    net.hold(); net.fail(true)
    event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    assert.ok(text(view.root).includes(t('state.loading')), 'loading placeholder shown while refresh is pending')
    assert.ok(!text(view.root).includes('product-v1'), 'previous query result is not shown while refreshing')
    net.release(); await settle()
    assert.equal(net.count('shop-day'), before + 1)
    assert.ok(!text(view.root).includes('product-v1'), 'previous query result is not shown after failed refresh')
    assert.ok(text(view.root).includes('synthetic failure'), 'fresh error is shown after failed refresh')
    net.fail(false); net.setVersion(3); event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    assert.equal(net.count('shop-day'), before + 2)
    assert.equal(net.last('shop-day').get('page'), '2', 'non-data page state survives failed refresh')
    assert.ok(text(view.root).includes('product-v3'))
  })

  it('options refresh loading/error and scope transitions invalidate data without losing desk identity or UI state', async () => {
    clock(); const net = api(), view = await mount()
    event(all(view.root).find(n => n.tag === 'el-pagination'), 'onUpdate:currentPage', 2); await settle()
    // Scope transition (ALL -> REMOVED) immediately clears previous data while loading
    net.hold()
    event(control(view.root, 'view-removed'), 'onClick'); await settle()
    assert.ok(text(view.root).includes(t('state.loading')))
    assert.ok(!text(view.root).includes('product-v1'), 'scope transition invalidates previous query result')
    net.release(); await settle()
    assert.equal(net.last('shop-day').get('view'), 'removed')
    assert.equal(net.last('shop-day').get('page'), '1')
    // Options refresh held -> loading placeholder, no stale data; then options error -> fresh error, no stale data; then recovery keeps view=removed
    net.holdOptions(); net.failOptions(true)
    event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    assert.ok(text(view.root).includes(t('state.loading')))
    assert.ok(!text(view.root).includes('product-v1'), 'options loading hides previous results')
    net.releaseOptions(); await settle()
    assert.ok(text(view.root).includes('synthetic options failure'), 'options error renders fresh error')
    assert.ok(!text(view.root).includes('product-v1'), 'options error hides previous results')
    net.failOptions(false); net.setVersion(2)
    event(control(view.root, 'refresh-all'), 'onClick'); await settle()
    assert.equal(net.last('shop-day').get('view'), 'removed', 'desk non-data view state survives options failure')
    assert.ok(text(view.root).includes('product-v2'))
    // Keyword scope transition invalidates previous keyword data while pending
    await view.tab('keyword'); assert.ok(text(view.root).includes('keyword-v2'))
    net.hold()
    event(control(view.root, 'scope-sponsored'), 'onClick'); await settle()
    assert.ok(text(view.root).includes(t('state.loading')))
    assert.ok(!text(view.root).includes('keyword-v2'), 'keyword scope transition invalidates previous result')
    net.setVersion(3); net.release(); await settle()
    assert.ok(text(view.root).includes('keyword-v3'))
  })

  it('empty ASIN and keyword targets discover their first stored run on the next refresh', async () => {
    const timer = clock(), net = api(); net.runs.asin = []; net.runs.keyword = []
    const view = await mount(); await view.tab('asin')
    assert.equal(net.count('products', 'asin'), 0)
    net.runs.asin = [run('asin', 'first-asin')]; timer.advance(600000); await settle()
    assert.equal(net.count('products', 'asin'), 1)
    await view.tab('keyword'); assert.equal(net.count('keywords'), 0)
    net.runs.keyword = [run('keyword', 'first-keyword', '2026-11-18')]; timer.advance(600000); await settle()
    assert.equal(net.count('keywords'), 1); assert.equal(net.last('keywords').get('date'), '2026-11-18')
  })
})

describe('explicitly create a cloud monitor target', () => {
  function formApi(outcome: 'saved' | 'duplicate' | 'unknown' = 'saved') {
    const calls: string[] = [], bodies: Record<string, unknown>[] = []
    let saved: AmzTarget | null = null
    globalValue('fetch', async (input: string, init?: RequestInit) => {
      const url = new URL(String(input), 'http://synthetic.invalid'), route = url.pathname.split('/').at(-1)
      calls.push(`${init?.method} ${route}`)
      if (route === 'options' && init?.method === 'GET') return Response.json({ targets: saved ? [saved] : [], createSites: ['Amazon.de'], automationEnabled: true, automationRevision: '2', configWritable: true, generatedAt: 'now', warnings: [] })
      if (route === 'targets' && init?.method === 'POST') {
        const b = JSON.parse(String(init.body)); bodies.push(b)
        if (outcome === 'unknown') throw new Error('connection closed')
        if (outcome === 'duplicate') return Response.json({ code: 'amazonMonitorTargetExists', message: 'already exists' }, { status: 409 })
        saved = { id: 'saved-id', type: b.type, site: b.site, name: b.name || b.sellerId || b.asin || b.keyword, sellerId: b.sellerId || '', asin: b.asin || '', keyword: b.keyword || '', enabled: b.enabled, revision: '1' }
        return Response.json(saved, { status: 201 })
      }
      if (route === 'runs' && init?.method === 'GET') { assert.equal(url.searchParams.get('targetId'), saved?.id); return Response.json({ targetId: saved!.id, runs: [], truncated: false, warnings: [] }) }
      if (route === 'shop-day' && init?.method === 'GET') {
        assert.equal(url.searchParams.get('targetId'), saved?.id); assert.equal(url.searchParams.has('date'), false)
        return Response.json({ targetId: saved!.id, date: null, previousDate: null, view: 'all', comparisonStatus: 'missingCurrent', counts: { all: null, added: null, removed: null }, page: 1, pageSize: 20, total: null, items: [], warnings: [] })
      }
      throw new Error('Unexpected create workflow request')
    })
    return { calls, bodies }
  }
  it('new shop: extract me locally; the ID stays required, editable and independent of the optional URL', async () => {
    clock(); const net = formApi(), view = await mount()
    const click = async (key: string) => { event(control(view.root,key),'onClick'); await settle() }
    const fill = async (key: string, value: string) => { event(control(view.root,key),'onUpdate:modelValue',value); await settle() }
    const id = () => control(view.root,'add-identity')?.props.modelValue
    await click('add-target'); await fill('add-site','Amazon.de')
    await fill('add-shop-link','https://www.amazon.de/s?marketplaceID=A1PA6795UKMFR9'); await click('add-save')
    assert.equal(id(),''); assert.ok(text(view.root).includes(t('amz.add.sellerInvalid'))); assert.equal(net.bodies.length,0)
    await fill('add-shop-link',String.raw`https://www.amazon.de/s?me=A2SLAIL0CCA61G\&marketplaceID=A1PA6795UKMFR9`); assert.equal(id(),'A2SLAIL0CCA61G')
    await fill('add-shop-link','https://www.amazon.de/s?marketplaceID=A1PA6795UKMFR9&me=a123'); assert.equal(id(),'A123')
    await fill('add-shop-link',''); assert.equal(id(),'A123')
    await fill('add-identity','MANUAL123'); await fill('add-shop-link','https://example.org/s?me=OTHER'); assert.equal(id(),'MANUAL123')
    assert.ok(text(view.root).includes(t('amz.add.shopLinkInvalid'))); assert.deepEqual(net.calls,['GET options'])
    await click('add-save'); assert.deepEqual(net.bodies,[{type:'shop',site:'Amazon.de',name:'',enabled:true,sellerId:'MANUAL123'}])
  })
  for (const type of ['shop', 'asin', 'keyword'] as const) it(`${type}: empty board -> explicit save once -> new target selected`, async () => {
    clock(); const net = formApi(), view = await mount(); if (type !== 'shop') await view.tab(type)
    const click = (id: string) => event(control(view.root, id), 'onClick')
    const fill = (id: string, value: unknown) => event(control(view.root, id), 'onUpdate:modelValue', value)
    assert.ok(text(control(view.root, 'add-target')!).includes(t(`amz.add.${type}`)))
    click('add-target'); await settle(); click('add-save'); await settle(); assert.equal(net.bodies.length, 0)
    fill('add-site', 'Amazon.de'); fill('add-identity', type === 'shop' ? ' a123 ' : type === 'asin' ? 'b000000001' : ' Akku Laubbläser ')
    if (type === 'asin') event(control(view.root, 'add-enabled'), 'onChange', { target: { checked: false } })
    if (type === 'keyword') { fill('add-focus', 'b000000001，B000000001'); fill('add-pages', 2) }
    click('add-save'); click('add-save'); await settle()
    assert.deepEqual(net.bodies, [{ type, site: 'Amazon.de', name: '', enabled: type !== 'asin', ...(type === 'shop' ? { sellerId: 'A123' } : type === 'asin' ? { asin: 'B000000001' } : { keyword: 'Akku Laubbläser', targetAsins: ['B000000001'], maxPages: 2 }) }])
    assert.deepEqual(net.calls, ['GET options', 'POST targets', type === 'shop' ? 'GET shop-day' : 'GET runs']); assert.equal(control(view.root, 'add-save'), undefined)
    const picked = all(view.root).find(n => n.tag === 'button' && n.props['data-amz-target'] === 'saved-id' && n.props['aria-current'] === 'true')
    assert.ok(picked, 'created target is selected in the rail / keyword hierarchy')
    if (type === 'shop') assert.ok(text(view.root).includes(t('amz.day.noData')), 'a new shop without data is an honest empty day, not zero listings')
  })
  for (const outcome of ['duplicate', 'unknown'] as const) it(`${outcome}: keep feedback and reconcile read-only, never auto-resubmit`, async () => {
    clock(); const net = formApi(outcome), view = await mount()
    event(control(view.root, 'add-target'), 'onClick'); await settle()
    event(control(view.root, 'add-site'), 'onUpdate:modelValue', 'Amazon.de'); event(control(view.root, 'add-identity'), 'onUpdate:modelValue', 'A123')
    event(control(view.root, 'add-save'), 'onClick'); await settle()
    assert.ok(text(view.root).includes(t(outcome === 'duplicate' ? 'amz.add.duplicate' : 'amz.add.unknown')))
    if (outcome === 'unknown') { assert.equal(control(view.root, 'add-save')?.props.disabled, true); event(control(view.root, 'add-save'), 'onClick'); await settle() }
    assert.deepEqual(net.calls, ['GET options', 'POST targets', 'GET options'])
  })
})

describe('selected monitor target management (synthetic server)', () => {
  function managementApi(writable = true, failure = '') {
    const saved = targets.map(row => ({ ...row })), writes: { method: string; id: string; body: Record<string, unknown> }[] = []
    let optionsReads = 0
    globalValue('fetch', async (input: string, init: RequestInit) => {
      const url = new URL(String(input), 'http://synthetic.invalid'), path = url.pathname.split('/'), route = path.at(-1), method = init.method!
      if (method === 'GET' && route === 'options') { optionsReads++; return Response.json({ targets: saved, createSites: ['Amazon.de'], automationEnabled: true, automationRevision: '2', configWritable: writable, generatedAt: 'now', warnings: [] }) }
      if (method === 'GET' && route === 'runs') return Response.json({ targetId: url.searchParams.get('targetId'), runs: [], truncated: false, warnings: [] })
      if (method === 'GET' && route === 'shop-day') return Response.json({ targetId: url.searchParams.get('targetId'), date: null, previousDate: null, view: 'all', comparisonStatus: 'missingCurrent', counts: { all: null, added: null, removed: null }, page: 1, pageSize: 20, total: null, items: [], warnings: [] })
      const id = route === 'enabled' ? path.at(-2)! : route!, row = saved.find(a => a.id === id)!
      assert.ok(row)
      if (method === 'GET' && failure === 'read') return Response.json({code: 'amazonMonitorUnavailable', message: 'synthetic read failure'}, {status: 503})
      if (method === 'GET') return Response.json({ target: { ...row, revision: '42' }, targetAsins: row.type === 'keyword' ? ['B000000001'] : null, maxPages: row.type === 'keyword' ? 2 : null })
      const body = JSON.parse(String(init.body)); writes.push({ method, id, body })
      if (failure === 'network') throw new Error('synthetic disconnect')
      if (failure === 'conflict') return Response.json({ code: 'amazonMonitorRevisionConflict', message: 'synthetic conflict' }, { status: 409 })
      if (method === 'DELETE') { saved.splice(saved.indexOf(row), 1); return Response.json({ id, deleted: true }) }
      assert.equal(method, 'PUT')
      if (route === 'enabled') Object.assign(row, { enabled: body.enabled, revision: String(Number(row.revision) + 1) })
      else Object.assign(row, { ...body.target, id: body.target.keyword && body.target.keyword !== row.keyword ? 'replacement' : id, revision: '43' })
      return Response.json(row)
    })
    return { writes, optionsReads: () => optionsReads }
  }
  it('all desks offer controls even without data; view works without write access', async () => {
    clock(); const net = managementApi(false), view = await mount()
    for (const type of ['shop','asin','keyword']) {
      await view.tab(type)
      for (const key of ['edit','delete','toggle']) assert.equal(control(view.root, `target-${key}`)?.props.disabled, true)
      assert.equal(control(view.root, 'target-view')?.props.disabled, false)
      event(control(view.root, 'target-view'), 'onClick'); await settle()
      assert.ok(text(view.root).includes('Amazon.de')); assert.equal(control(view.root, 'add-save'), undefined)
      if (type === 'keyword') assert.ok(text(view.root).includes('B000000001'))
      event(control(view.root, 'manage-close'), 'onClick'); await settle()
    }
    assert.equal(net.writes.length, 0)
  })
  it('each target button opens only its own named dialog and cancel never writes', async () => {
    clock(); const net = managementApi(), view = await mount()
    const click = async (key: string) => { event(control(view.root, key), 'onClick'); await settle() }
    for (const row of targets) {
      await view.tab(row.type)
      await click('add-target'); const create = activeDialog(view.root)
      assert.equal(!!control(create,'add-shop-link'), row.type === 'shop')
      assert.equal(create.props.title, t(`amz.add.${row.type}`)); assert.equal(control(create, 'add-identity')?.props.modelValue, ''); await click('add-cancel')
      for (const action of ['delete', 'edit', 'view'] as const) {
        await click(`target-${action}`); const d = activeDialog(view.root)
        assert.equal(control(d,'add-shop-link'), undefined)
        assert.equal(d.props.title, `${t(`amz.manage.${action}`)} · ${row.name}`); assert.equal(control(d, 'add-save'), undefined)
        if (action === 'edit') {
          assert.equal(control(d, 'add-identity')?.props.modelValue, row.type === 'shop' ? row.sellerId : row.type === 'asin' ? row.asin : row.keyword)
          assert.equal(text(control(d, 'edit-save')!), t('amz.manage.saveChanges')); assert.equal(control(d, 'delete-confirm'), undefined)
        } else {
          assert.ok(!all(d).some(n => n.tag === 'form' || n.tag === 'el-input')); assert.equal(control(d, 'edit-save'), undefined)
          if (action === 'delete') assert.equal(text(control(d, 'delete-confirm')!), t('amz.manage.confirmDelete'))
          else assert.equal(control(d, 'delete-confirm'), undefined)
        }
        await click('manage-close')
      }
      await click('target-toggle'); const toggle = activeDialog(view.root); assert.ok(String(toggle.props.title).startsWith(t('amz.manage.pause'))); assert.equal(control(toggle,'add-save'),undefined)
      event(toggle,'onUpdate:modelValue',false); await settle()
    }
    assert.equal(net.writes.length, 0)
  })
  it('an unreadable target stays in the requested dialog without an empty form or write action', async () => {
    clock(); const net = managementApi(true,'read'), view = await mount()
    for (const action of ['edit','delete'] as const) {
      event(control(view.root, `target-${action}`),'onClick'); await settle(); const d = activeDialog(view.root)
      assert.equal(d.props.title, `${t(`amz.manage.${action}`)} · shop`); assert.ok(text(d).includes('synthetic read failure'))
      for (const k of ['add-identity','add-save','edit-save','delete-confirm']) assert.equal(control(d,k),undefined)
      event(control(d,'manage-close'),'onClick'); await settle()
    }
    assert.equal(net.writes.length, 0)
  })
  it('edit uses the read revision; replacement, pause/resume and deletion each require confirmation', async () => {
    const timer = clock(), net = managementApi(), view = await mount(); await view.tab('keyword')
    const click = async (id: string) => { event(control(view.root, id), 'onClick'); await settle() }
    await click('target-edit'); assert.equal(control(view.root, 'add-pages')?.props.modelValue, 2)
    event(control(view.root, 'add-identity'), 'onUpdate:modelValue', 'changed'); await settle()
    timer.advance(600000); await settle(); assert.equal(net.optionsReads(), 1)
    await click('edit-save'); assert.equal(net.writes.length, 0)
    event(control(view.root, 'confirm-replace'), 'onChange', { target: { checked: true } }); await click('edit-save')
    assert.deepEqual(net.writes[0], { method: 'PUT', id: 'keyword', body: { expectedRevision: '42', target: { type: 'keyword', site: 'Amazon.de', keyword: 'changed', name: 'keyword', enabled: true, targetAsins: ['B000000001'], maxPages: 2 } } })
    assert.ok(all(view.root).some(n => n.props['data-amz-target'] === 'replacement' && n.props['aria-current'] === 'true'))
    for (const [enabled,label,revision] of [[false,'pause','43'],[true,'resume','44']] as const) {
      assert.ok(text(control(view.root, 'target-toggle')!).includes(t(`amz.manage.${label}`))); const before = net.writes.length
      await click('target-toggle'); assert.ok(String(activeDialog(view.root).props.title).startsWith(t(`amz.manage.${label}`))); assert.equal(net.writes.length, before); await click('switch-confirm')
      assert.deepEqual(net.writes.at(-1), { method: 'PUT', id: 'replacement', body: { enabled, expectedRevision: revision } })
    }
    await click('target-delete'); assert.ok(text(view.root).includes(t('amz.manage.deleteNote'))); await click('manage-close'); assert.equal(net.writes.length, 3)
    await click('target-delete'); await click('delete-confirm'); assert.deepEqual(net.writes.at(-1), { method: 'DELETE', id: 'replacement', body: { expectedRevision: '42' } })
    assert.equal(control(view.root, 'target-view'), undefined)
  })
  for (const failure of ['network','conflict']) it(`delete ${failure}: reconcile with GET, never replay`, async () => {
    clock(); const net = managementApi(true, failure), view = await mount()
    event(control(view.root, 'target-delete'), 'onClick'); await settle(); event(control(view.root, 'delete-confirm'), 'onClick'); await settle()
    assert.equal(control(view.root, 'delete-confirm')?.props.disabled, true); event(control(view.root, 'delete-confirm'), 'onClick'); await settle()
    assert.equal(net.writes.length, 1); assert.equal(net.optionsReads(), 2)
  })
})

describe('all shops and browser-local product groups', () => {
  function catalogue() { return [...targets, ...['2','3','4','5'].map(n => ({...targets[0]!,id:'shop'+n,name:'Shop '+n})), {...targets[2]!,id:'kw2',keyword:'other',name:'Keyword 2'}] }
  const click = async (root: Node, key:string) => { event(control(root,key),'onClick'); await settle() }
  const sections = (root:Node) => all(root).filter(n => n.props['data-amz-shop'])
  it('bounds the visible shops, keeps repeated ASINs, exact drawer scope, shared date/view and independent pages', async () => {
    const timer = clock(), net = api(catalogue()), v = await mount()
    assert.equal(sections(v.root).length,1); await click(v.root,'all-shops')
    assert.equal(sections(v.root).length,4); assert.equal(net.count('shop-day','shop5'),0); assert.equal(control(v.root,'target-delete'),undefined)
    for (const section of sections(v.root)) { assert.ok(opener(section,'B000000001')); assert.ok(text(all(section).find(n => n.tag==='small')!).includes('Amazon.de')) }
    const before = net.count('shop-day'); timer.advance(600000); await settle(); assert.equal(net.count('shop-day'),before+4)
    pickDate(v.root,'2026-11-13'); await settle(); await click(v.root,'view-removed')
    const s = sections(v.root)[1]!; event(opener(s,'B0REMOVED1'),'onClick'); await settle()
    assert.equal(net.last('product').get('targetId'),s.props['data-amz-shop']); assert.equal(net.last('product').get('runId'),shopRun('2026-11-12'))
    const reads = net.count('shop-day'); event(all(s).find(n => n.tag==='el-pagination'),'onUpdate:currentPage',2); await settle(); assert.equal(net.count('shop-day'),reads+1)
    assert.equal(net.last('shop-day').get('targetId'),s.props['data-amz-shop']); await click(v.root,'shops-next')
    assert.deepEqual(sections(v.root).map(n => n.props['data-amz-shop']),['shop5']); assert.equal(net.last('shop-day').get('view'),'removed'); assert.equal(net.last('shop-day').get('date'),'2026-11-13')
  })
  it('one group holds stores and keywords, filters both tabs, survives remount, and deleting it never deletes targets', async () => {
    clock(); api(catalogue()); const storage = new Map<string,string>(); globalValue('localStorage',{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v)})
    const v = await mount(); await click(v.root,'group-manage'); const d = activeDialog(v.root)
    event(control(d,'group-name'),'onUpdate:modelValue','Product A'); for (const id of ['shop2','kw2']) event(all(d).find(n=>n.props['data-amz-member']===id),'onChange',{target:{checked:true}})
    await click(v.root,'group-save'); await click(v.root,'all-shops'); assert.deepEqual(sections(v.root).map(n=>n.props['data-amz-shop']),['shop2'])
    await v.tab('keyword'); assert.ok(!all(v.root).some(n=>n.props['data-amz-target']==='keyword')); assert.ok(all(v.root).some(n=>n.props['data-amz-target']==='kw2'))
    const id = control(v.root,'group-filter')!.props.value as string; assert.ok(id); await v.tab('asin'); assert.equal(control(v.root,'group-filter'),undefined)
    v.app.unmount(); cleanups.pop(); const v2=await mount(); const filter = (value:string) => event(control(v2.root,'group-filter'),'onChange',{target:{value}})
    filter(':ungrouped'); await settle(); assert.ok(!all(v2.root).some(n=>n.props['data-amz-target']==='shop2'))
    filter(id); await settle(); await click(v2.root,'group-manage'); const d2=activeDialog(v2.root); assert.equal(control(d2,'group-name')?.props.modelValue,'Product A'); assert.equal(all(d2).find(n=>n.props['data-amz-member']==='kw2')?.props.checked,true)
    await click(v2.root,'group-remove'); assert.ok(text(activeDialog(v2.root)).includes(t('amz.group.confirm'))); await click(v2.root,'group-remove')
    assert.deepEqual(JSON.parse([...storage.values()][0]!),[]); assert.ok(all(v2.root).some(n=>n.props['data-amz-target']==='shop2')); assert.ok(all(v2.root).some(n=>n.props['data-amz-target']==='shop'))
  })
})
