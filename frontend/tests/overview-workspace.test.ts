// Mount the production desk, not its charts or a browser. Every read is intercepted before transport.
// Approved design: the default period workspace reads only the two operations endpoints; the legacy advertising and
// stock desks are one lazily mounted instance whose reads start on first visit and never while hidden.
import assert from 'node:assert/strict'
import { it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import OverviewView from '../src/views/overview/OverviewView.vue'
import { t } from '../src/i18n'
import { hangingResponse, jsonResponse, stubFetch } from './helpers'

interface N { tag: string; props: Record<string, unknown>; children: N[]; parent: N | null; style: { display: string }; value?: string; options: unknown[]; addEventListener: () => void; removeEventListener: () => void }
const node = (tag: string): N => ({ tag, props: {}, children: [], parent: null, style: { display: '' }, options: [], addEventListener() {}, removeEventListener() {} })
function remove(n: N) { if (n.parent) { n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null } }
const host = createRenderer<N, N>({
  createElement: node, createText: () => node('#text'), createComment: () => node('#comment'),
  setText() {}, setElementText() {}, patchProp(n, key, _prev, value) { n.props[key] = value },
  parentNode: n => n.parent, nextSibling: n => n.parent?.children[n.parent.children.indexOf(n) + 1] ?? null,
  insert(n, p, anchor) { remove(n); n.parent = p; const i = anchor ? p.children.indexOf(anchor) : -1; p.children.splice(i < 0 ? p.children.length : i, 0, n) }, remove,
  insertStaticContent(_, p, anchor) { const n = node('#static'); n.parent = p; const i = anchor ? p.children.indexOf(anchor) : -1; p.children.splice(i < 0 ? p.children.length : i, 0, n); return [n, n] },
})
const all = (root: N): N[] => [root, ...root.children.flatMap(all)]

it('Overview workspace switches read lazily, keep legacy reads and ad-type selection; changing ad type reads only advertising', async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: ['overview', 'overview-anomalies', 'performance-goals', 'adv-campaigns'].map(name => ({ path: '/' + name, name, component: OverviewView })) })
  await router.push('/overview'); await router.isReady()
  const net = stubFetch(hangingResponse)
  const root = node('root'), app = host.createApp(OverviewView)
  app.use(router)
  for (const name of ['ElConfigProvider', 'ElButton', 'ElTag', 'ElSelect', 'ElOption', 'ElRadioGroup', 'ElRadioButton', 'ElButtonGroup', 'ElCheckbox', 'ElSwitch', 'ElDatePicker', 'ElTooltip', 'ElSkeleton', 'ElSkeletonItem', 'ElIcon']) {
    app.component(name, defineComponent({ setup: (_, { slots }) => () => h(name, {}, slots.default?.()) }))
  }
  const get = (key: string, value: string) => { const n = all(root).find(x => x.props[key] === value); assert.ok(n, `${key}=${value}`); return n }
  const paths = () => net.calls.map(c => new URL(c.url, 'http://test.invalid').pathname)
  const input = async (n: N, key: string, value?: string) => { (n.props[key] as (value?: string) => void)(value); await nextTick() }
  try {
    app.mount(root); await nextTick()
    // Default period workspace: no old overview, advertising or options read, and no legacy desk yet.
    assert.deepEqual([...paths()].sort(), ['/api/operations/overview', '/api/operations/overview/monthly'])
    assert.equal(all(root).some(x => x.props.id === 'ov-ads-desk' || x.props.id === 'ov-stock'), false)

    // First visit to advertising: advertising + options only.
    await input(get('data-workspace', 'ads'), 'onClick')
    assert.deepEqual([...paths().slice(2)].sort(), ['/api/ads/overview/query', '/api/sales/options'])
    assert.equal(get('id', 'ov-period').style.display, 'none')
    // Ad type is a query change on the advertising read only.
    await input(get('aria-label', t('overview.ads.adType')), 'onUpdate:modelValue', 'SP')
    assert.equal(net.calls.length, 5); assert.equal(paths()[4], '/api/ads/overview/query')
    assert.equal((net.calls[4]!.body as { adType: string }).adType, 'SP')

    // First visit to stock: the old overview read (inventory positions) plus domestic (SKU) and FBA (warehouse) reconciliation.
    await input(get('data-workspace', 'stock'), 'onClick')
    assert.equal(net.calls.length, 8)
    assert.deepEqual([...paths().slice(5)].sort(), ['/api/inventory/reconciliation', '/api/inventory/reconciliation', '/api/overview/query'])
    const reconCalls = net.calls.slice(5).map(c => new URL(c.url, 'http://test.invalid')).filter(u => u.pathname === '/api/inventory/reconciliation')
    const reconPairs = reconCalls.map(u => `${u.searchParams.get('kind')}:${u.searchParams.get('groupBy')}:${u.searchParams.has('warehouseId')}`).sort()
    assert.deepEqual(reconPairs, ['domestic:sku:false', 'fba:warehouse:false'])
    assert.equal(get('id', 'ov-ads-desk').style.display, 'none')

    // Back to period: its two in-flight reads were aborted when hidden, so exactly those missing keys are read again.
    await input(get('data-workspace', 'period'), 'onClick')
    assert.equal(get('id', 'ov-stock').style.display, 'none')
    assert.equal(get('id', 'ov-ads-desk').style.display, 'none')
    assert.deepEqual([...paths().slice(8)].sort(), ['/api/operations/overview', '/api/operations/overview/monthly'])

    // Back to advertising: same legacy instance, selection and reads kept; no new legacy read.
    await input(get('data-workspace', 'ads'), 'onClick')
    assert.equal(get('aria-label', t('overview.ads.adType')).props['model-value'], 'SP')
    assert.equal(get('id', 'ov-stock').style.display, 'none')
    assert.equal(net.calls.length, 10)
    assert.equal(all(root).filter(x => x.props.id === 'ov-ads-desk').length, 1)
    assert.ok(!paths().slice(8).some(p => p === '/api/ads/overview/query' || p === '/api/overview/query' || p === '/api/sales/options' || p === '/api/inventory/reconciliation'))

    // Back to stock: same legacy instance keeps snapshot & reconciliation reads; no duplicate stock reads.
    await input(get('data-workspace', 'stock'), 'onClick')
    assert.equal(get('id', 'ov-ads-desk').style.display, 'none')
    assert.equal(net.calls.length, 10)
  } finally { app.unmount(); net.restore() }
})

it('selecting an operator issues the owner request and the drill query carries owners', async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    ...['overview', 'overview-anomalies', 'performance-goals', 'adv-campaigns'].map(name => ({ path: '/' + name, name, component: OverviewView })),
    { path: '/sales', name: 'sales', component: { render: () => null } },
  ] })
  await router.push('/overview'); await router.isReady()
  const metrics = (o: Record<string, unknown> = {}) => ({ sales: null, netProfit: null, netProfitRate: null, units: null, adSpend: null, tacos: null, ...o })
  const dist = (o: Record<string, unknown> = {}) => ({ ...metrics(), unitsShare: null, salesShare: null, netProfitShare: null, ...o })
  const periodBody = (q: Record<string, string>) => {
    const f: Record<string, string> = { owner: '', ...q }
    return {
      filters: f, currency: 'CNY', dataStatus: 'available', summary: metrics(),
      trend: [], sites: [{ id: '["acct","M1"]', shop: '01', siteCode: 'A', siteName: 'Site A', metrics: dist({ sales: '5.00' }) }], categories: [],
      owners: [{ name: '张三', sales: '5.00' }, { name: '李四', sales: null }],
      coverage: { startDate: f.startDate, endDate: f.endDate, missingDates: [] }, warnings: [],
    }
  }
  const net = stubFetch((call) => {
    const url = new URL(call.url, 'http://test.invalid')
    if (url.pathname === '/api/operations/overview') return jsonResponse(periodBody(Object.fromEntries(url.searchParams.entries())))
    return hangingResponse()
  })
  const root = node('root'), app = host.createApp(OverviewView)
  app.use(router)
  for (const name of ['ElConfigProvider', 'ElButton', 'ElTag', 'ElSelect', 'ElOption', 'ElRadioGroup', 'ElRadioButton', 'ElButtonGroup', 'ElCheckbox', 'ElSwitch', 'ElDatePicker', 'ElTooltip', 'ElSkeleton', 'ElSkeletonItem', 'ElIcon']) {
    app.component(name, defineComponent({ setup: (_, { slots }) => () => h(name, {}, slots.default?.()) }))
  }
  const settle = async () => { await new Promise(r => setTimeout(r, 0)); await nextTick(); await new Promise(r => setTimeout(r, 0)); await nextTick() }
  const periodCalls = () => net.calls.map(c => new URL(c.url, 'http://test.invalid')).filter(u => u.pathname === '/api/operations/overview')
  try {
    app.mount(root); await settle()
    assert.equal(periodCalls().length, 1)
    assert.equal(periodCalls()[0]!.searchParams.has('owner'), false)
    const select = all(root).find(x => 'data-owner-select' in x.props)
    assert.ok(select, 'owner select exists')
    ;(select.props['onUpdate:modelValue'] as (value: string) => void)('张三'); await settle()
    assert.equal(periodCalls().length, 2)
    assert.equal(periodCalls()[1]!.searchParams.get('owner'), '张三')
    assert.equal(periodCalls()[1]!.searchParams.get('startDate'), periodCalls()[0]!.searchParams.get('startDate'))
    const drill = all(root).find(x => x.props['data-drill-sales'] === '["acct","M1"]')
    assert.ok(drill, 'drill button exists')
    ;(drill.props.onClick as (e: unknown) => void)({ stopPropagation() {} }); await settle()
    assert.equal(router.currentRoute.value.path, '/sales')
    assert.equal(String(router.currentRoute.value.query.owners), '张三')
  } finally { app.unmount(); net.restore() }
})
