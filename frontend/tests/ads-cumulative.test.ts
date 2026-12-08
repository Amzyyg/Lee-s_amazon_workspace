import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, it } from 'node:test'
import { createRenderer, createSSRApp, defineComponent, effectScope, h, nextTick, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { fetchCampaignDetail } from '../src/api/advertising'
import { fetchReport } from '../src/api/adsWorkflow'
import { itemBody, jsonResponse, listBody, stubFetch, syntheticIdentity } from './helpers'
import CumulativeControls from '../src/views/advertising/detail/CumulativeControls.vue'
import ReportTable from '../src/views/advertising/detail/ReportTable.vue'
import { cumulativeRange, parseCumulative, useCumulativeComparison, type CumulativeScope } from '../src/views/advertising/detail/cumulativeComparison'

const scope: CumulativeScope = {
  kind: 'targets', address: { marketId: 'DE', campaignId: 'C1', startDate: '2026-11-01', endDate: '2026-11-07', displayCurrency: 'original' },
  appliedCurrency: 'original', adGroupId: 'G1', asin: null, aggregate: false, rowKeys: ['A', 'B'], relatedCampaignIds: [], revision: 1,
}
const metric = (value: string) => ({ value, state: 'present' })
const present = { state: 'present', metrics: { clicks: metric('10'), cost: metric('10'), cpc: metric('1'), adOrders: metric('2'), cvr: metric('0.2'), cpa: metric('5') } }
const noRecord = { state: 'noRecord', metrics: null }
const uncovered = { state: 'uncovered', metrics: null }
const responseFor = (base: CumulativeScope, offsets: number[], global = false) => ({
  appliedCurrency: base.appliedCurrency,
  periods: offsets.map(offset => ({ offset, ...cumulativeRange(base.address.startDate, base.address.endDate, `plus${offset}` as 'plus7' | 'plus14' | 'plus21'), coverage: offset === 21 ? 'partial' : 'complete' })),
  rows: Object.fromEntries(base.rowKeys.map((key, index) => [key, Object.fromEntries(offsets.map(offset => [`plus${offset}`, global
    ? { current: index === 0 ? present : noRecord, global: offset === 21 ? uncovered : present }
    : offset === 21 ? uncovered : index === 0 ? present : noRecord]))])),
})
const settle = async () => { await nextTick(); await new Promise(resolve => setTimeout(resolve, 0)); await nextTick() }
let restore: (() => void) | null = null
afterEach(() => { restore?.(); restore = null })

it('extends the selected period backwards with a fixed end date, including a year boundary', () => {
  assert.deepEqual(cumulativeRange('2026-11-01', '2026-11-07', 'plus7'), { start: '2026-10-25', end: '2026-11-07' })
  assert.deepEqual(cumulativeRange('2026-11-01', '2026-11-07', 'plus14'), { start: '2026-10-18', end: '2026-11-07' })
  assert.deepEqual(cumulativeRange('2026-11-01', '2026-11-07', 'plus21'), { start: '2026-10-11', end: '2026-11-07' })
  assert.deepEqual(cumulativeRange('2026-01-03', '2026-01-09', 'plus7'), { start: '2025-12-27', end: '2026-01-09' })
})

it('renders the switch unchecked initially and keeps the first two periods mandatory', async () => {
  const render = async (enabled: boolean) => {
    const app = createSSRApp(CumulativeControls, { enabled, plus14: true, plus21: true, loading: false, error: null })
    app.component('el-tooltip', { template: '<span><slot /></span>' })
    return renderToString(app)
  }
  const off = await render(false)
  assert.equal((off.match(/type="checkbox"/g) ?? []).length, 1)
  assert.equal(off.includes('checked'), false)
  const on = await render(true)
  assert.equal((on.match(/type="checkbox"/g) ?? []).length, 3)
  assert.ok(on.includes('本期+7天') && on.includes('本期+14天') && on.includes('本期+21天'))
})

it('parses exact row identities and preserves current/global and no-record/uncovered states', () => {
  const globalScope: CumulativeScope = { ...scope, kind: 'globalTerms', asin: 'B000', adGroupId: null, relatedCampaignIds: ['C2'] }
  const data = parseCumulative(responseFor(globalScope, [7, 14, 21], true), { scope: globalScope, offsets: [7, 14, 21] })
  const a = data.rows.A!.plus7!
  assert.ok('current' in a && a.current.state === 'present' && a.global.state === 'present')
  const b = data.rows.B!.plus7!
  assert.ok('current' in b && b.current.state === 'noRecord')
  const c = data.rows.A!.plus21!
  assert.ok('global' in c && c.global.state === 'uncovered')
  const wrong = { ...responseFor(globalScope, [7], true), appliedCurrency: 'CNY' }
  assert.throws(() => parseCumulative(wrong, { scope: globalScope, offsets: [7] }), /appliedCurrency/)
})

it('requests only after enabling, keeps required +7 and drops stale pages', async () => {
  const previous = globalThis.fetch
  const requests: Array<Record<string, unknown>> = []
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    requests.push(body)
    const next = { ...scope, rowKeys: body.rowKeys as string[] }
    return new Response(JSON.stringify(responseFor(next, body.offsets as number[])), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  restore = () => { globalThis.fetch = previous }
  const reactiveScope = ref<CumulativeScope | null>(scope)
  const life = effectScope()
  const controller = life.run(() => useCumulativeComparison(() => reactiveScope.value))!
  await settle()
  assert.equal(requests.length, 0)
  controller.toggle(true)
  await settle()
  assert.deepEqual(requests[0]?.offsets, [7, 14])
  assert.deepEqual(controller.shown.value, ['selected', 'plus7', 'plus14'])
  assert.equal(controller.cell('A', 'plus7')?.state, 'present')
  controller.plus21.value = true
  await settle()
  assert.deepEqual(requests[1]?.offsets, [7, 14, 21])
  controller.plus14.value = false
  await settle()
  assert.deepEqual(requests[2]?.offsets, [7, 21])
  reactiveScope.value = { ...scope, rowKeys: ['B'], revision: 2 }
  await settle()
  assert.equal(controller.cell('A', 'plus7'), null)
  assert.equal(controller.cell('B', 'plus7')?.state, 'present')
  controller.toggle(false)
  life.stop()
})

it('toggles the actual ad-group table between its original columns and three default grouped periods', async () => {
  interface HostNode { tag: string; text: string; props: Record<string, unknown>; parent: HostNode | null; children: HostNode[] }
  const make = (tag: string, text = ''): HostNode => ({ tag, text, props: {}, parent: null, children: [] })
  const host = createRenderer<HostNode, HostNode>({
    createElement: tag => make(tag), createText: text => make('#text', text), createComment: text => make('#comment', text),
    setText: (node, text) => { node.text = text }, setElementText: (node, text) => { node.text = text }, setScopeId: () => {},
    patchProp: (node, key, _old, value) => { node.props[key] = value }, parentNode: node => node.parent,
    nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
    insert: (node, parent, anchor) => { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1); node.parent = parent; const at = anchor ? parent.children.indexOf(anchor) : -1; parent.children.splice(at < 0 ? parent.children.length : at, 0, node) },
    remove: node => { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1); node.parent = null },
  })
  const all = (node: HostNode): HostNode[] => [node, ...node.children.flatMap(all)]
  const previous = globalThis.fetch
  const requests: Array<Record<string, unknown>> = []
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    requests.push(body)
    return new Response(JSON.stringify(responseFor({ ...scope, kind: 'adGroups', adGroupId: null, rowKeys: body.rowKeys as string[] }, body.offsets as number[])), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  restore = () => { globalThis.fetch = previous }
  const root = make('root')
  const app = host.createApp({ render: () => h(ReportTable, { kind: 'adGroups', rows: [{ rowId: 'A', adGroupId: 'G1', name: 'Group', delivery: { state: 'unknown', reason: null, evidence: [] }, metrics: present.metrics }], totals: null, sort: { field: 'cost', direction: 'desc' }, scope: null, address: scope.address, conversion: { requested: 'original', applied: 'original', rateAsOf: null, rateSource: null, unavailableReason: null }, comparisonReady: true, revision: 1 }) })
  app.component('el-tooltip', defineComponent({ setup(_props, { slots }) { return () => h('span', slots.default?.()) } }))
  app.mount(root)
  try {
    assert.equal(requests.length, 0)
    const initialHead = all(root).find(node => node.tag === 'thead')!
    assert.equal(all(initialHead).filter(node => node.tag === 'th').length, 13)
    const toggle = all(root).find(node => node.tag === 'input' && node.props.type === 'checkbox')!
    assert.ok(toggle && toggle.props.checked === false)
    ;(toggle.props.onChange as (event: unknown) => void)({ target: { checked: true } })
    await settle()
    assert.deepEqual(requests[0]?.offsets, [7, 14])
    const thead = all(root).find(node => node.tag === 'thead')!
    const text = all(thead).map(node => node.text).join(' ')
    assert.ok(text.includes('本期+7天') && text.includes('本期+14天') && !text.includes('本期+21天'))
    assert.ok(text.includes('花费') && text.includes('订单') && !text.includes('广告订单'))
    assert.equal(all(thead).filter(node => node.tag === 'th').length, 22)
    const optional14 = all(root).filter(node => node.tag === 'input' && node.props.type === 'checkbox')[1]!
    ;(optional14.props.onChange as (event: unknown) => void)({ target: { checked: false } })
    await settle()
    assert.deepEqual(requests[1]?.offsets, [7])
    assert.equal(all(thead).filter(node => node.tag === 'th').length, 15)
  } finally { app.unmount() }
})

it('requests the detail without its unused trend and omits the unrequested search-term windows', async () => {
  const stub = stubFetch(call => call.url.includes('/searchTerms?')
    ? jsonResponse(listBody([], {}, { scope: null }))
    : jsonResponse(itemBody({ identity: syntheticIdentity({ marketId: 'DE', campaignId: 'C1' }), overview: null }, scope.address)))
  restore = stub.restore
  const signal = new AbortController().signal
  await fetchCampaignDetail(scope.address, signal, false)
  await fetchReport({ address: scope.address, report: 'searchTerms', adGroupId: null, targetFamily: null, targetId: null, aggregate: false, sort: null, page: 1, pageSize: 50 }, signal)
  assert.equal(new URL(stub.calls[0]!.url, 'http://local.invalid').searchParams.get('includeTrend'), 'false')
  assert.equal(new URL(stub.calls[1]!.url, 'http://local.invalid').searchParams.get('includeTermWindows'), 'false')
})

it('wires both global populations to the same explicit periods and marks search-term metric boundaries', () => {
  const global = readFileSync('src/views/advertising/detail/GlobalPanel.vue', 'utf8')
  const search = readFileSync('src/views/advertising/detail/SearchTermsPanel.vue', 'utf8')
  const detail = readFileSync('src/views/advertising/CampaignDetailView.vue', 'utf8')
  assert.ok(global.includes("['current', 'global'] as const") && global.includes('cumulative.cell(term.termKey, period as ExtraPeriod, population)'))
  assert.ok(global.includes(':rowspan="cumulativeOn ? 3 : 2"') && global.includes('scope.includedCampaigns.map'))
  assert.ok(search.includes('sp__metric-head') && search.includes("'ads-period-start': idIndex === 0"))
  assert.ok(detail.includes('<template #context>') && detail.includes('<CampaignContextStatus'))
})
