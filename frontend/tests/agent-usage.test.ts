// Current-conversation usage (docs/agent/USAGE-CONTRACT.md, version 1): strict optional parsing, pure presentation, the real AgentUsage component and
// its wiring in the real chat component. Offline evidence only (pure parsers, a plain-object component host, a stubbed fetch and source checks):
// no browser, no network, no model, no business API. Every fixture is a SYNTHETIC test value, and passing proves neither visual layout nor real
// interaction in a browser.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick, reactive } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { parseConversation, parseSessionUsage, parseStreamFrame, parseUsageContext, parseUsageTotals } from '../src/api/agent'
import { enAgent } from '../src/i18n/en.agent'
import { enUsage, zhUsage } from '../src/i18n/agentUsage'
import { zhCNAgent } from '../src/i18n/zh-CN.agent'
import type { SessionUsage } from '../src/types/agent'
import AgentChatView from '../src/views/agent/AgentChatView.vue'
import AgentUsage from '../src/views/agent/AgentUsage.vue'
import { rootRunSample, rootRunEvents } from './agent-root-run-fixture'
import { nativeHostGlobals, nativeHostNode } from './agent-native-host'
const captureHostError=nativeHostGlobals()
import { buildUsageView, compactNumber, contextRing, exactNumber, percentText, type UsageView } from '../src/views/agent/agentUsage'
import { workspaceViewSample } from './agent-next-sample'

const sources = import.meta.glob(['../src/views/agent/*.vue', '../src/views/agent/*.ts', '../src/api/agent.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const src = (name: string): string => {
  const value = sources[`../src/views/agent/${name}`] ?? sources[`../src/api/${name}`]
  assert.ok(value !== undefined, name)
  return value.replace(/\r\n/g, '\n')
}

// ---------------------------------------------------------------- synthetic fixtures
const totals = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  input: 1000, output: 234, cacheRead: 600, cacheWrite: 0, total: 1234, cacheHitRate: 0.6, recordedCalls: 3, unavailableCalls: 0, coverage: 'recorded', ...patch,
})
const contextOf = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  used: 4000, limit: 128000, remaining: 124000, reserve: 16000, available: 108000, basis: 'sdk-estimate', modelId: 'model-1', channelId: 'channel-1', measuredAt: '2026-11-08T08:00:00Z', ...patch,
})
const rawUsage = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  version: 1, cumulative: totals(), lastTurn: totals({ input: 400, output: 56, cacheRead: 100, total: 456, cacheHitRate: 0.25, recordedCalls: 1 }), context: contextOf(), ...patch,
})
const usageOf = (patch: Record<string, unknown> = {}): SessionUsage => parseSessionUsage(rawUsage(patch))

const SELECTION = { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' }
const CONVERSATION = {
  id: 's1', title: 'First', selection: SELECTION, state: 'idle', createdAt: '2026-11-06T00:00:00Z', updatedAt: '2026-11-06T00:00:00Z',
  lastError: null, businessScope: null, compaction: { count: 0, lastAt: null, tokensBefore: null }, evidence: [], messages: [] as Record<string, unknown>[],
}

// ---------------------------------------------------------------- F1: strict optional parser
describe('session usage parsing (F1)', () => {
  it('keeps a legacy conversation without usage valid and leaves the key out (never a fake zero)', () => {
    assert.equal('usage' in parseConversation(CONVERSATION), false)
    assert.equal('usage' in parseConversation({ ...CONVERSATION, usage: null }), false)
    assert.equal(parseConversation({ ...CONVERSATION, usage: undefined }).usage, undefined)
  })

  it('parses a complete payload exactly, without deriving or adding anything', () => {
    const parsed = parseConversation({ ...CONVERSATION, usage: rawUsage() }).usage!
    assert.deepEqual(parsed.cumulative, totals())
    assert.deepEqual(parsed.lastTurn, totals({ input: 400, output: 56, cacheRead: 100, total: 456, cacheHitRate: 0.25, recordedCalls: 1 }))
    assert.deepEqual(parsed.context, contextOf())
    assert.equal(parsed.version, 1)
    assert.equal(parsed.cumulative.total, 1234, 'the provided total stays; cache is not added again')
  })

  it('reads the same payload from the stream `done` frame', () => {
    const frame = parseStreamFrame({ type: 'done', session: { ...CONVERSATION, usage: rawUsage() } })
    assert.equal(frame.type, 'done')
    if (frame.type === 'done') assert.equal(frame.session.usage?.cumulative.total, 1234)
  })

  it('keeps unknown (null / absent) as null and a measured zero as 0', () => {
    const parsed = parseUsageTotals(totals({ input: null, cacheRead: 0, cacheWrite: null, cacheHitRate: null, total: undefined }))
    assert.equal(parsed.input, null)
    assert.equal(parsed.cacheRead, 0)
    assert.equal(parsed.cacheWrite, null)
    assert.equal(parsed.cacheHitRate, null)
    assert.equal(parsed.total, null, 'an absent number is unknown, not 0')
    const sparse = parseSessionUsage(rawUsage({ lastTurn: null, context: null }))
    assert.equal(sparse.lastTurn, null)
    assert.equal(sparse.context, null)
    const absent = parseSessionUsage({ version: 1, cumulative: totals() })
    assert.equal(absent.lastTurn, null)
    assert.equal(absent.context, null)
    const context = parseUsageContext(contextOf({ used: null, remaining: null, available: null }))
    assert.deepEqual([context.used, context.remaining, context.available], [null, null, null])
    assert.equal(parseUsageContext(contextOf({ used: 0, remaining: 0, available: 0 })).remaining, 0)
  })

  it('accepts the hit-rate bounds 0 and 1 and the partial coverage counters', () => {
    assert.equal(parseUsageTotals(totals({ cacheHitRate: 0 })).cacheHitRate, 0)
    assert.equal(parseUsageTotals(totals({ cacheHitRate: 1 })).cacheHitRate, 1)
    const partial = parseUsageTotals(totals({ recordedCalls: 0, unavailableCalls: 4, total: null }))
    assert.equal(partial.unavailableCalls, 4)
    assert.equal(partial.total, null)
  })

  it('ignores unknown extra fields: a currency or rate field is never carried into the model', () => {
    const parsed = parseSessionUsage(rawUsage({ cumulative: totals({ cost: 12.5, currency: 'USD', rate: 3 }), cost: 9 }))
    assert.equal('cost' in parsed, false)
    assert.deepEqual(Object.keys(parsed.cumulative).sort(), Object.keys(totals()).sort())
  })

  const bad: Array<[string, Record<string, unknown>]> = [
    ['version other than 1', { version: 2 }],
    ['missing version', { version: undefined }],
    ['cumulative missing', { cumulative: undefined }],
    ['cumulative not an object', { cumulative: 'x' }],
    ['negative token count', { cumulative: totals({ input: -1 }) }],
    ['NaN token count', { cumulative: totals({ output: Number.NaN }) }],
    ['infinite token count', { cumulative: totals({ total: Number.POSITIVE_INFINITY }) }],
    ['numeric string', { cumulative: totals({ cacheRead: '5' }) }],
    ['boolean number', { cumulative: totals({ cacheWrite: true }) }],
    ['hit rate above 1', { cumulative: totals({ cacheHitRate: 1.01 }) }],
    ['hit rate below 0', { cumulative: totals({ cacheHitRate: -0.01 }) }],
    ['hit rate as a percentage string', { cumulative: totals({ cacheHitRate: '60%' }) }],
    ['fractional call count', { cumulative: totals({ recordedCalls: 1.5 }) }],
    ['negative unavailable calls', { cumulative: totals({ unavailableCalls: -1 }) }],
    ['missing call count', { cumulative: totals({ recordedCalls: undefined }) }],
    ['unknown coverage', { cumulative: totals({ coverage: 'billing' }) }],
    ['bad lastTurn', { lastTurn: totals({ output: -5 }) }],
    ['context without limit', { context: contextOf({ limit: undefined }) }],
    ['context with negative reserve', { context: contextOf({ reserve: -1 }) }],
    ['context with NaN remaining', { context: contextOf({ remaining: Number.NaN }) }],
    ['context basis other than sdk-estimate', { context: contextOf({ basis: 'exact' }) }],
    ['context without model id', { context: contextOf({ modelId: undefined }) }],
    ['context without timestamp', { context: contextOf({ measuredAt: undefined }) }],
  ]
  for (const [label, patch] of bad) {
    it(`rejects ${label}`, () => {
      assert.throws(() => parseSessionUsage(rawUsage(patch)), /Invalid response at usage/)
      assert.throws(() => parseConversation({ ...CONVERSATION, usage: rawUsage(patch) }), /Invalid response at session\.usage/, 'a present but invalid usage is not silently dropped')
    })
  }
  it('rejects a present usage that is not an object', () => {
    for (const value of ['x', 5, true, [], [1]]) assert.throws(() => parseConversation({ ...CONVERSATION, usage: value }), /Invalid response at session\.usage/)
  })
})

// ---------------------------------------------------------------- formatting and view model (F2)
const collect = (view: UsageView): string[] => [
  view.message,
  view.partialWarning ?? '',
  ...view.segments.flatMap((segment) => [segment.label, segment.value.text, segment.extra?.label ?? '', segment.extra?.value.text ?? '']),
  ...[view.cumulative, view.lastTurn, view.context].flatMap((rows) => (rows ?? []).flatMap((row) => [row.label, row.value.text])),
]
const row = (rows: UsageView['cumulative'], key: string): string => rows!.find((item) => item.key === key)!.value.text

describe('usage presentation (F2)', () => {
  it('formats compact and exact counts and percentages', () => {
    const cases: Array<[number, string]> = [[0, '0'], [7, '7'], [999, '999'], [1000, '1k'], [1234, '1.2k'], [9990, '10k'], [12345, '12k'], [999499, '999k'], [999500, '1M'], [1234567, '1.2M'], [25_000_000, '25M']]
    for (const [value, text] of cases) assert.equal(compactNumber(value), text, String(value))
    assert.equal(exactNumber(1234567), '1,234,567')
    assert.equal(exactNumber(0), '0')
    assert.equal(percentText(0), '0%')
    assert.equal(percentText(1), '100%')
    assert.equal(percentText(0.6), '60%')
    assert.equal(percentText(0.3333), '33.3%')
    assert.equal(percentText(0.0004), '<0.1%', 'a positive rate never rounds to 0%')
  })

  it('summarises cumulative tokens, remaining context and cache read / hit rate, and shows both blocks in the details', () => {
    const view = buildUsageView({ usage: usageOf(), hasSession: true, loading: false, live: false })
    assert.equal(view.mode, 'ready')
    const [tokens, context, cache] = view.segments
    assert.deepEqual([tokens!.label, tokens!.value.text], ['已记录Token', '1.2k'])
    assert.deepEqual([context!.label, context!.value.text, context!.approx], ['上下文余量', '124k', true])
    assert.deepEqual([cache!.label, cache!.value.text, cache!.extra!.label, cache!.extra!.value.text], ['缓存读取', '600', '命中率', '60%'])
    assert.equal(row(view.cumulative, 'input'), '1,000')
    assert.equal(row(view.cumulative, 'output'), '234')
    assert.equal(row(view.cumulative, 'cacheRead'), '600')
    assert.equal(row(view.cumulative, 'cacheWrite'), '0')
    assert.equal(row(view.cumulative, 'total'), '1,234')
    assert.equal(row(view.cumulative, 'hit'), '60%')
    assert.equal(row(view.cumulative, 'calls'), '3')
    assert.equal(row(view.cumulative, 'unavailableCalls'), '0')
    assert.equal(row(view.lastTurn, 'input'), '400')
    assert.equal(row(view.lastTurn, 'total'), '456')
    assert.equal(row(view.lastTurn, 'hit'), '25%')
    assert.equal(row(view.context, 'limit'), '128,000')
    assert.equal(row(view.context, 'used'), '4,000')
    assert.equal(row(view.context, 'remaining'), '124,000')
    assert.equal(row(view.context, 'reserve'), '16,000')
    assert.equal(row(view.context, 'available'), '108,000')
    assert.equal(row(view.contextMeta, 'model'), 'model-1')
    assert.equal(row(view.contextMeta, 'channel'), 'channel-1')
    assert.ok(view.contextMeta!.some((item) => item.key === 'measuredAt' && item.value.text !== ''))
    assert.equal(view.context!.some((item) => ['model', 'channel', 'measuredAt'].includes(item.key)), false, 'model / channel / time are kept apart from the numeric figures')
    assert.equal(view.partial, false)
    assert.equal(view.partialWarning, null)
    assert.equal(view.ring.percent, 97, 'remaining 124000 of 128000')
  })

  it('never adds cache on top of the provided total and never derives a total, a rate or a context figure', () => {
    const view = buildUsageView({ usage: usageOf(), hasSession: true, loading: false, live: false })
    const text = collect(view).join('|')
    for (const forbidden of ['1,834', '1.8k', '1,600', '1.6k', '834']) assert.equal(text.includes(forbidden), false, forbidden)
    const bare = buildUsageView({ usage: usageOf({ cumulative: totals({ total: null, cacheHitRate: null }), context: contextOf({ remaining: null, available: null }) }), hasSession: true, loading: false, live: false })
    assert.equal(row(bare.cumulative, 'input'), '1,000')
    assert.equal(row(bare.cumulative, 'output'), '234')
    assert.equal(row(bare.cumulative, 'total'), '未提供', 'input + output is NOT summed in the browser')
    assert.equal(bare.segments[0]!.value.text, '未提供')
    assert.equal(row(bare.cumulative, 'hit'), '暂不可得')
    assert.equal(bare.segments[2]!.extra!.value.text, '暂不可得')
    assert.equal(bare.segments[1]!.value.text, '暂不可得', 'no remaining context is not derived from limit - used')
    assert.equal(bare.segments[1]!.approx, false)
    assert.equal(row(bare.context, 'available'), '暂不可得')
  })

  it('distinguishes unknown from a measured zero', () => {
    const zero = buildUsageView({ usage: usageOf({ cumulative: totals({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, cacheHitRate: 0, recordedCalls: 1 }) }), hasSession: true, loading: false, live: false })
    assert.equal(zero.segments[0]!.value.text, '0')
    assert.equal(zero.segments[0]!.value.known, true)
    assert.equal(zero.segments[2]!.value.text, '0')
    assert.equal(zero.segments[2]!.extra!.value.text, '0%')
    const unknown = buildUsageView({ usage: usageOf({ cumulative: totals({ cacheRead: null, cacheWrite: null, cacheHitRate: null }) }), hasSession: true, loading: false, live: false })
    assert.equal(unknown.segments[2]!.value.text, '未提供')
    assert.equal(unknown.segments[2]!.value.known, false)
    assert.equal(row(unknown.cumulative, 'cacheWrite'), '未提供')
  })

  it('flags partial coverage and keeps the lastTurn / context absence explicit', () => {
    const partial = buildUsageView({ usage: usageOf({ cumulative: totals({ unavailableCalls: 2 }), lastTurn: null, context: null }), hasSession: true, loading: false, live: false })
    assert.equal(partial.partial, true)
    assert.ok(partial.partialWarning!.includes('2') && partial.partialWarning!.includes('不是账单总额'))
    assert.equal(partial.lastTurn, null)
    assert.equal(partial.context, null)
    assert.equal(partial.ring.state, 'unknown')
    assert.equal(partial.contextMeta, null)
    assert.equal(partial.segments[1]!.value.text, '暂不可得')
    assert.equal(row(partial.cumulative, 'unavailableCalls'), '2')
    const lastOnly = buildUsageView({ usage: usageOf({ lastTurn: totals({ unavailableCalls: 1 }) }), hasSession: true, loading: false, live: false })
    assert.equal(lastOnly.partial, true)
  })

  it('shows only the current conversation: loading hides numbers, a draft and a legacy conversation are unknown (not zero)', () => {
    const loading = buildUsageView({ usage: usageOf(), hasSession: true, loading: true, live: false })
    assert.equal(loading.mode, 'loading')
    assert.deepEqual(loading.segments, [])
    assert.equal(collect(loading).join('|').includes('1.2k'), false)
    const draft = buildUsageView({ usage: undefined, hasSession: false, loading: false, live: false })
    assert.equal(draft.mode, 'draft')
    assert.deepEqual(draft.segments.map((segment) => segment.value.text), ['未提供', '暂不可得', '未提供'])
    assert.equal(draft.segments[2]!.extra!.value.text, '暂不可得')
    assert.equal(draft.cumulative, null)
    const legacy = buildUsageView({ usage: undefined, hasSession: true, loading: false, live: false })
    assert.equal(legacy.mode, 'legacy')
    assert.ok(legacy.message.includes('未提供'))
    assert.notEqual(legacy.message, draft.message)
    for (const view of [draft, legacy]) assert.equal(view.segments.some((segment) => /\d/.test(segment.value.text)), false, 'no fabricated number')
  })

  it('never produces a currency amount', () => {
    const view = buildUsageView({ usage: usageOf(), hasSession: true, loading: false, live: false })
    assert.equal(/[$¥￥€£]|\b(USD|CNY|RMB|EUR)\b/i.test(collect(view).join('|')), false)
    for (const key of Object.keys(enUsage)) assert.equal(/cost|price|bill|currency/i.test(key), false, key)
  })
})

// ---------------------------------------------------------------- U: remaining-context ring (remaining / limit)
describe('context ring (remaining / limit * 100)', () => {
  const ringOf = (patch: Record<string, unknown> | null): ReturnType<typeof contextRing> => contextRing(patch === null ? null : parseUsageContext(contextOf(patch)))

  it('fills remaining / limit: 400 used of 1000 leaves 60%, not 40%', () => {
    const ring = ringOf({ used: 400, limit: 1000, remaining: 600, reserve: 100, available: 500 })
    assert.equal(ring.state, 'known')
    assert.equal(ring.percent, 60)
    assert.equal(ring.exact, 60)
    assert.equal(ring.text, '60%')
    assert.notEqual(ring.percent, 40)
    assert.ok(Math.abs(ring.dash - ring.circumference * 0.6) < 1e-9, 'the arc is 60% of the circle')
  })

  it('uses the raw `remaining` figure: not the reserve-adjusted available one, not cumulative tokens', () => {
    const view = buildUsageView({ usage: usageOf({ cumulative: totals({ total: 999999, input: 999000 }), context: contextOf({ used: 400, limit: 1000, remaining: 600, reserve: 300, available: 300 }) }), hasSession: true, loading: false, live: false })
    assert.equal(view.ring.percent, 60)
    assert.equal(view.ring.exact, 60)
    // The service's figures are used as delivered; remaining is never re-derived from limit - used.
    assert.equal(ringOf({ used: 400, limit: 1000, remaining: 590 }).percent, 59)
  })

  it('handles 0% and 100% and never rounds a partial value to either extreme', () => {
    const empty = ringOf({ used: 1000, limit: 1000, remaining: 0, available: 0 })
    assert.deepEqual([empty.state, empty.percent, empty.text, empty.dash, empty.tone], ['known', 0, '0%', 0, 'danger'])
    const full = ringOf({ used: 0, limit: 1000, remaining: 1000, available: 900 })
    assert.deepEqual([full.state, full.percent, full.text, full.tone], ['known', 100, '100%', 'ok'])
    assert.equal(ringOf({ limit: 1000, remaining: 1 }).percent, 1, 'a positive remainder is never 0%')
    assert.equal(ringOf({ limit: 1000, remaining: 999 }).percent, 99, 'a non-full remainder is never 100%')
    assert.equal(ringOf({ limit: 1000, remaining: 250 }).tone, 'warn')
  })

  it('keeps unknown unknown: no context, no remaining figure, never a fabricated percent', () => {
    for (const ring of [contextRing(null), contextRing(undefined), ringOf({ used: 400, limit: 1000, remaining: null, available: null }), ringOf({ used: null, limit: 1000, remaining: null, available: null })]) {
      assert.equal(ring.state, 'unknown')
      assert.equal(ring.percent, null)
      assert.equal(ring.exact, null)
      assert.equal(ring.tone, 'neutral')
      assert.equal(ring.text, '未知')
      assert.equal(ring.dash, 0)
      assert.equal(/\d/.test(ring.text), false)
    }
    for (const input of [{ usage: undefined, hasSession: false, loading: false, live: false }, { usage: undefined, hasSession: true, loading: false, live: false }, { usage: usageOf(), hasSession: true, loading: true, live: false }]) {
      assert.equal(buildUsageView(input).ring.state, 'unknown')
    }
  })
})

// ---------------------------------------------------------------- plain-object component host (no DOM)
interface FNode {
  tag: string
  props: Record<string, unknown>
  text: string
  parent: FNode | null
  children: FNode[]
  style: Record<string, string>
  value: string
  addEventListener: () => void
  removeEventListener: () => void
  focus: () => void
  options: unknown[]
  getRootNode: () => unknown
}
const noop = (): void => {}
let focused: FNode | null = null
const fnode = (tag: string, text = ''): FNode => {
  const node: FNode = nativeHostNode({ tag, props: {}, text, parent: null, children: [], style: {}, value: '', options: [], addEventListener: noop, removeEventListener: noop, focus: noop })
  node.focus = () => { focused = node }
  return node
}
const insertNode = (el: FNode, parent: FNode, anchor?: FNode | null): void => {
  if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
  el.parent = parent
  const at = anchor ? parent.children.indexOf(anchor) : -1
  parent.children.splice(at < 0 ? parent.children.length : at, 0, el)
}
const host = createRenderer<FNode, FNode>({
  createElement: (tag) => fnode(tag),
  createText: (text) => fnode('#text', text),
  createComment: (text) => fnode('#comment', text),
  setText: (el, text) => { el.text = text },
  setElementText: (el, text) => { el.children = text === '' ? [] : [Object.assign(fnode('#text', text), { parent: el })] },
  patchProp: (el, key, _old, value) => { el.props[key] = value },
  parentNode: (el) => el.parent,
  nextSibling: (el) => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null,
  insert: insertNode,
  insertStaticContent: (content, parent, anchor) => {
    const staticNode = fnode('#static', content)
    insertNode(staticNode, parent, anchor)
    return [staticNode, staticNode]
  },
  remove: (el) => {
    if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
    el.parent = null
  },
  setScopeId: () => {},
})
const all = (root: FNode): FNode[] => [root, ...root.children.flatMap(all)]
const byAgent = (root: FNode, id: string): FNode[] => all(root).filter((el) => el.props['data-agent'] === id)
/** An absent segment (for example while a conversation loads) reads as empty text instead of throwing inside a polling condition. */
const bySegment = (root: FNode, key: string): FNode => all(root).find((el) => el.props['data-segment'] === key) ?? fnode('#missing')
const textOf = (el: FNode): string => (el.tag === '#text' ? el.text : el.children.map(textOf).join('')).replace(/\s*\/\s*/g,'/').replace(/命中率\s+/g,'命中率')
const click = (el: FNode | undefined): void => {
  assert.ok(el, 'control exists')
  ;(el.props.onClick as () => void)()
}
const rowText = (root: FNode, section: string, key: string): string => textOf(all(byAgent(root, section)[0]!).find((el) => el.props['data-row'] === key)!)

interface UsageProps { usage: SessionUsage | null | undefined; hasSession: boolean; loading: boolean; live: boolean }
function mountUsage(initial: Partial<UsageProps> = {}): { root: FNode; state: UsageProps } {
  const state = reactive<UsageProps>({ usage: usageOf(), hasSession: true, loading: false, live: false, ...initial })
  const root = fnode('root')
  host.createApp(defineComponent({ render: () => h(AgentUsage, state as UsageProps) })).mount(root)
  return { root, state }
}

const ringNode = (root: FNode): FNode => byAgent(root, 'usage-ring')[0] ?? fnode('#missing')
const toggleOf = (root: FNode): FNode => byAgent(root, 'usage-toggle')[0]!
async function openDetails(root: FNode): Promise<void> {
  if (byAgent(root, 'usage-details').length > 0) return
  click(toggleOf(root))
  await nextTick()
}

describe('AgentUsage component (F2 / U)', () => {
  it('shows the remaining-context ring in the composer area, keeps the details closed and opens them on click', async () => {
    const { root } = mountUsage()
    assert.equal(ringNode(root).props['data-state'], 'known')
    assert.equal(ringNode(root).props['data-percent'], 97)
    assert.equal(textOf(byAgent(root, 'usage-ring-text')[0]!), '≈ 97%')
    assert.equal(byAgent(root, 'usage-details').length, 0)
    const toggle = toggleOf(root)
    assert.equal(toggle.props['aria-expanded'], false)
    assert.equal(toggle.props['aria-controls'], 'agent-usage-details')
    assert.ok(String(toggle.props['aria-label']).includes('上下文剩余 97%（估算）'))

    click(toggle)
    await nextTick()
    assert.equal(byAgent(root, 'usage-details').length, 1)
    assert.equal(byAgent(root, 'usage-details')[0]!.props.id, 'agent-usage-details')
    assert.equal(toggle.props['aria-expanded'], true)
    assert.equal(textOf(byAgent(root, 'usage-scope')[0]!), '本会话')
    assert.equal(textOf(bySegment(root, 'tokens')), '已记录Token1.2k')
    assert.equal(textOf(bySegment(root, 'context')), '上下文余量≈ 124k')
    assert.equal(textOf(bySegment(root, 'cache')), '缓存读取600/命中率60%')
    const cumulative = byAgent(root, 'usage-cumulative')[0]!
    assert.ok(textOf(cumulative).includes('累计消耗'))
    assert.equal(rowText(root, 'usage-cumulative', 'input'), '1,000')
    assert.equal(rowText(root, 'usage-cumulative', 'cacheRead'), '600')
    assert.equal(rowText(root, 'usage-cumulative', 'cacheWrite'), '0')
    assert.equal(rowText(root, 'usage-cumulative', 'total'), '1,234')
    assert.equal(rowText(root, 'usage-cumulative', 'calls'), '3')
    assert.ok(textOf(byAgent(root, 'usage-last')[0]!).includes('最近一轮'))
    assert.equal(rowText(root, 'usage-last', 'total'), '456')
    assert.equal(rowText(root, 'usage-last', 'hit'), '25%')
    const context = textOf(byAgent(root, 'usage-context')[0]!)
    assert.ok(context.includes('当前活动上下文（估算）') && context.includes('配置的容量') && context.includes('扣除预留后可用（估算）') && context.includes('预留') && context.includes('测量时间'))
    assert.equal(rowText(root, 'usage-context', 'available'), '108,000')
    assert.equal(rowText(root, 'usage-context', 'remaining'), '124,000')
    assert.equal(textOf(byAgent(root, 'usage-ring-percent')[0]!), '97%')
    // Model / channel / time sit in their own block, apart from the numeric figures.
    const meta = byAgent(root, 'usage-context-meta')[0]!
    assert.equal(textOf(all(meta).find((el) => el.props['data-row'] === 'model')!), 'model-1')
    assert.equal(textOf(all(meta).find((el) => el.props['data-row'] === 'channel')!), 'channel-1')
    assert.notEqual(textOf(all(meta).find((el) => el.props['data-row'] === 'measuredAt')!), '')
    const numericRows=all(byAgent(root,'usage-context')[0]!).filter(el=>el.props['data-row']!==undefined&&!all(meta).includes(el))
    assert.equal(numericRows.some(el=>el.props['data-row']==='model'||el.props['data-row']==='channel'||el.props['data-row']==='measuredAt'),false)
    const notes = textOf(byAgent(root, 'usage-notes')[0]!)
    for (const phrase of ['圆环表示 剩余 ÷ 配置容量', '不能相加', '缓存不会再被重复计入', '压缩、探测和创作', '不是账户账单或额度', 'SDK 估算', '尚未与服务商核实', '0 表示实测为零']) assert.ok(notes.includes(phrase), phrase)
    assert.equal(/[$¥￥€£]/.test(textOf(root)), false, 'no currency amount anywhere')

    click(toggle)
    await nextTick()
    assert.equal(byAgent(root, 'usage-details').length, 0)
  })

  it('fills 60% for 400 used of 1000 (remaining 600), not 40% and not the reserve-adjusted figure', async () => {
    const { root } = mountUsage({ usage: usageOf({ context: contextOf({ used: 400, limit: 1000, remaining: 600, reserve: 300, available: 300 }) }) })
    assert.equal(ringNode(root).props['data-percent'], 60)
    assert.equal(textOf(byAgent(root, 'usage-ring-text')[0]!), '≈ 60%')
    const arc = all(ringNode(root)).find((el) => el.tag === 'circle' && el.props['stroke-dasharray'] !== undefined)!
    const [dash, circumference] = String(arc.props['stroke-dasharray']).split(' ').map(Number)
    assert.ok(Math.abs(dash! / circumference! - 0.6) < 1e-9)
    await openDetails(root)
    assert.equal(textOf(byAgent(root, 'usage-ring-percent')[0]!), '60%')
    assert.equal(rowText(root, 'usage-context', 'used'), '400')
    assert.equal(textOf(root).includes('40%'), false)
  })

  it('renders unknown context as a neutral ring with unknown text, never a percentage', async () => {
    for (const usage of [usageOf({ context: null }), usageOf({ context: contextOf({ remaining: null, available: null }) }), undefined]) {
      const { root } = mountUsage({ usage, hasSession: usage !== undefined })
      assert.equal(ringNode(root).props['data-state'], 'unknown')
      assert.equal(ringNode(root).props['data-percent'], 'unknown')
      assert.equal(textOf(byAgent(root, 'usage-ring-text')[0]!), '未知')
      assert.equal(all(ringNode(root)).some((el) => el.tag === 'circle' && el.props['stroke-dasharray'] !== undefined), false, 'no arc is drawn')
      assert.ok(String(toggleOf(root).props['aria-label']).includes('上下文剩余：未知'))
    }
  })

  it('closes the details with Esc (only when open) and returns focus to the button', async () => {
    const { root } = mountUsage()
    const section = byAgent(root, 'usage')[0]!
    const press = (): { stopped: boolean } => {
      const seen = { stopped: false }
      ;(section.props.onKeydown as (event: unknown) => void)({ key: 'Escape', stopPropagation: () => { seen.stopped = true } })
      return seen
    }
    assert.equal(press().stopped, false, 'a closed panel leaves Esc to the page')
    await openDetails(root)
    assert.equal(byAgent(root, 'usage-details').length, 1)
    assert.equal(press().stopped, true)
    await nextTick()
    assert.equal(byAgent(root, 'usage-details').length, 0)
    assert.equal(focused, toggleOf(root))
    await openDetails(root)
    click(byAgent(root, 'usage-close')[0])
    await nextTick()
    assert.equal(byAgent(root, 'usage-details').length, 0)
  })

  it('warns about partial coverage and shows the explicit absence of a last turn and of a context estimate', async () => {
    const { root } = mountUsage({ usage: usageOf({ cumulative: totals({ unavailableCalls: 3 }), lastTurn: null, context: null }) })
    assert.equal(ringNode(root).props['data-state'], 'unknown')
    await openDetails(root)
    assert.equal(textOf(byAgent(root, 'usage-partial')[0]!), '部分')
    assert.equal(textOf(bySegment(root, 'context')), '上下文余量暂不可得')
    const warning = textOf(byAgent(root, 'usage-partial-warning')[0]!)
    assert.ok(warning.includes('3') && warning.includes('不是账单总额'))
    assert.ok(textOf(byAgent(root, 'usage-last')[0]!).includes('尚无已完成轮次的记录'))
    assert.ok(textOf(byAgent(root, 'usage-context')[0]!).includes('暂无本会话的上下文估算'))
    assert.equal(rowText(root, 'usage-cumulative', 'unavailableCalls'), '3')
  })

  it('shows unknown as 未提供 / 暂不可得 and a measured zero as 0', async () => {
    const { root } = mountUsage({ usage: usageOf({ cumulative: totals({ cacheRead: 0, cacheWrite: null, cacheHitRate: null, total: 0, input: 0, output: 0 }) }) })
    await openDetails(root)
    assert.equal(textOf(bySegment(root, 'tokens')), '已记录Token0')
    assert.equal(textOf(bySegment(root, 'cache')), '缓存读取0/命中率暂不可得')
    assert.equal(rowText(root, 'usage-cumulative', 'cacheRead'), '0')
    assert.equal(rowText(root, 'usage-cumulative', 'cacheWrite'), '未提供')
    assert.equal(rowText(root, 'usage-cumulative', 'hit'), '暂不可得')
  })

  it('marks the numbers as the last completed measurement while a reply runs (ring label and details)', async () => {
    const { root, state } = mountUsage({ live: true })
    assert.ok(String(toggleOf(root).props['aria-label']).includes('回复进行中不会实时更新'))
    assert.equal(ringNode(root).props['data-percent'], 97, 'the last completed measurement stays visible')
    await openDetails(root)
    assert.equal(byAgent(root, 'usage-live').length, 1)
    assert.equal(textOf(bySegment(root, 'tokens')), '已记录Token1.2k')
    state.live = false
    await nextTick()
    assert.equal(byAgent(root, 'usage-live').length, 0)
    assert.equal(String(toggleOf(root).props['aria-label']).includes('回复进行中不会实时更新'), false)
  })

  it('hides the previous numbers while another conversation loads, then shows only the new one (no stale data)', async () => {
    const { root, state } = mountUsage()
    await openDetails(root)
    state.loading = true
    await nextTick()
    assert.equal(byAgent(root, 'usage-details').length, 0)
    assert.equal(toggleOf(root).props.disabled, true)
    assert.equal(textOf(byAgent(root, 'usage-ring-text')[0]!), '…')
    assert.equal(ringNode(root).props['data-state'], 'unknown')
    assert.equal(textOf(root).includes('1.2k') || textOf(root).includes('97'), false)
    state.loading = false
    state.usage = undefined
    await nextTick()
    await openDetails(root)
    assert.equal(textOf(bySegment(root, 'tokens')), '已记录Token未提供')
    assert.equal(textOf(root).includes('1.2k') || textOf(root).includes('1,234'), false)
    state.usage = usageOf({ cumulative: totals({ total: 99, input: 90, output: 9 }) })
    await nextTick()
    assert.equal(textOf(bySegment(root, 'tokens')), '已记录Token99')
  })

  it('renders a new draft and a legacy conversation as unknown with an explanation, never as zeros', async () => {
    const draft = mountUsage({ usage: undefined, hasSession: false })
    await openDetails(draft.root)
    assert.equal(textOf(bySegment(draft.root, 'tokens')), '已记录Token未提供')
    assert.equal(textOf(bySegment(draft.root, 'context')), '上下文余量暂不可得')
    assert.ok(textOf(byAgent(draft.root, 'usage-message')[0]!).includes('新对话'))
    assert.equal(byAgent(draft.root, 'usage-cumulative').length, 0)
    const legacy = mountUsage({ usage: undefined, hasSession: true })
    await openDetails(legacy.root)
    assert.ok(textOf(byAgent(legacy.root, 'usage-message')[0]!).includes('服务未提供本会话的用量数据'))
    assert.equal(/(?<![\d.])0(?![\d.%])/.test(textOf(byAgent(legacy.root, 'usage-summary')[0]!)), false)
  })
})

// ---------------------------------------------------------------- F3: the REAL chat component (stubbed service)
interface Call { url: string; method: string; body: Record<string, unknown> | null }
function stubFetch(handler: (call: Call) => Response | Promise<Response>): { calls: Call[]; restore: () => void } {
  const original = globalThis.fetch
  const calls: Call[] = []
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null }
    calls.push(call)
    return handler(call)
  }) as typeof fetch
  return { calls, restore: () => { globalThis.fetch = original } }
}
async function until(condition: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  assert.fail(`timed out waiting for ${label}`)
}

describe('real chat component: usage follows the current Session (F3)', () => {
  const settings = {
    revision: 1,
    channels: [{ id: 'c1', name: 'Channel', baseUrl: 'https://llm.invalid/v1', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '****', models: [{ id: 'm1', name: 'Model', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 1000, maxTokens: 100 }] }],
    defaultSelection: SELECTION,
  }
  const summary = (id: string, title: string): Record<string, unknown> => ({ ...CONVERSATION, id, title, messages: undefined, evidence: undefined })
  const session1 = { ...CONVERSATION, id: 's1', title: 'First', usage: rawUsage() }
  const session2 = { ...CONVERSATION, id: 's2', title: 'Second' } // legacy: no usage key

  async function mountChat(): Promise<FNode> {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/agent', name: 'agent-chat', component: AgentChatView },
        { path: '/agent/settings', name: 'agent-settings', component: { render: () => null } },
        { path: '/', component: { render: () => null } },
      ],
    })
    await router.push('/agent')
    await router.isReady()
    const root = fnode('root')
    const app = host.createApp(AgentChatView)
    app.use(router)
    app.config.warnHandler = () => {}
    app.config.errorHandler=captureHostError
    app.mount(root)
    await until(() => byAgent(root, 'usage').length === 1 && byAgent(root, 'send').length === 1, 'the chat with its usage line')
    return root
  }
  const usageText = (root: FNode): string => textOf(byAgent(root, 'usage')[0]!)
  const historyItem = (root: FNode, title: string): FNode => all(root).find((el) => el.tag === 'button' && String(el.props.class).includes('recent-item') && textOf(el).includes(title))!
  async function typeAndSend(root: FNode, text: string): Promise<void> {
    const input = all(root).find((el) => el.tag === 'textarea' && el.props.id==='agent-composer-input')!
    ;(input.props['onUpdate:modelValue'] as (value: string) => void)(text)
    await nextTick()
    ;(byAgent(root, 'composer')[0]!.props.onSubmit as (event: unknown) => void)({ preventDefault: noop })
  }

  it('shows the opened Session, hides it while another loads, shows unknown for a legacy Session and a draft, and updates from the done frame', async () => {
    let releaseSecond!: () => void
    const secondGate = new Promise<void>((resolve) => { releaseSecond = resolve })
    let push!: (frame: object) => void
    let finish!: () => void
    let finalSession: Record<string,unknown> = session1
    let releasePage!: (value: Response)=>void
    const pageGate=new Promise<Response>(resolve=>{releasePage=resolve})
    const eventFrames: Record<string,unknown>[]=[]
    const stub = stubFetch((call) => {
      const path = call.url.replace('/api/agent', '')
      if (call.method === 'GET' && path === '/settings') return Response.json(settings)
      if (call.method === 'GET' && path === '/sessions') return Response.json({ sessions: [summary('s1', 'First'), summary('s2', 'Second')] })
      if (call.method === 'GET' && path === '/folders') return Response.json({ folders: [] })
      if (call.method === 'GET' && path === '/workspace') return Response.json(workspaceViewSample()) // Workspace Next summary (read-only)
      if (call.method === 'GET' && path === '/sessions/s1') return Response.json(finalSession)
      if (call.method === 'GET' && path === '/sessions/s2') return secondGate.then(() => Response.json(session2))
      if (call.method === 'POST' && path === '/sessions/s1/runs') {
        push=frame=>{const value=frame as Record<string,unknown>;if(value.type==='done')finalSession=value.session as Record<string,unknown>;else eventFrames.push(value)}
        finish=()=>releasePage(Response.json(rootRunEvents(rootRunSample(),eventFrames)))
        return Response.json({...rootRunSample('s1',String(call.body!.requestKey)),status:'running',endedAt:null})
      }
      if (call.method === 'GET' && path.includes('/runs/fixture-run/events?')) return pageGate
      throw new Error(`unexpected request ${call.method} ${call.url}`)
    })
    try {
      const root = await mountChat()
      const ringPercent = (): unknown => byAgent(root, 'usage-ring')[0]?.props['data-percent']
      // The first Session is opened by the existing mount logic; its own usage is shown with no extra request.
      await until(() => ringPercent() === 97, 'the first Session ring')
      await openDetails(root)
      assert.ok(usageText(root).includes('本会话'))
      assert.equal(textOf(bySegment(root, 'tokens')), '已记录Token1.2k')
      assert.equal(textOf(bySegment(root, 'context')), '上下文余量≈ 124k')
      assert.equal(textOf(bySegment(root, 'cache')), '缓存读取600/命中率60%')

      // Switching: while the other Session loads nothing of the previous one is shown.
      click(historyItem(root, 'Second'))
      await until(() => byAgent(root, 'usage-toggle')[0]?.props.disabled === true, 'the loading state')
      assert.equal(textOf(byAgent(root, 'usage-ring-text')[0]!), '…')
      assert.equal(byAgent(root, 'usage-details').length, 0)
      assert.equal(usageText(root).includes('1.2k') || usageText(root).includes('97'), false)
      releaseSecond()
      await until(() => ringPercent() === 'unknown' && byAgent(root, 'usage-toggle')[0]?.props.disabled !== true, 'the legacy Session')
      await openDetails(root)
      assert.equal(textOf(bySegment(root, 'tokens')), '已记录Token未提供', 'a Session without usage is unknown, not 0')
      assert.equal(usageText(root).includes('1.2k'), false)

      // Back to the first Session, then a new draft: the draft never inherits the previous numbers.
      click(historyItem(root, 'First'))
      await until(() => ringPercent() === 97, 'the first Session again')
      click(byAgent(root, 'new-conversation')[0])
      await nextTick()
      assert.equal(ringPercent(), 'unknown')
      await openDetails(root)
      assert.equal(textOf(bySegment(root, 'tokens')), '已记录Token未提供')
      assert.equal(textOf(bySegment(root, 'context')), '上下文余量暂不可得')
      assert.equal(usageText(root).includes('1.2k'), false)

      // A reply: the last completed measurement stays, flagged as not live, and the authoritative done frame replaces it.
      click(historyItem(root, 'First'))
      await until(() => ringPercent() === 97, 'the first Session before sending')
      await typeAndSend(root, 'How much have we used?')
      await until(() => byAgent(root, 'progress').length === 1, 'the running reply')
      push({ type: 'start', sessionId: 's1' })
      push({ type: 'delta', text: 'Reply' })
      await until(() => String(byAgent(root, 'usage-toggle')[0]?.props['aria-label']).includes('回复进行中不会实时更新'), 'the not-live notice')
      assert.equal(ringPercent(), 97, 'no live counter: the last completed measurement')
      const user = { id: 'u1', role: 'user', text: 'How much have we used?', thinking: '', timestamp: '2026-11-08T08:00:00Z' }
      const assistant = { id: 'a1', role: 'assistant', text: 'Reply', thinking: '', timestamp: '2026-11-08T08:00:01Z' }
      push({ type: 'done', session: { ...session1, messages: [user, assistant], usage: rawUsage({ cumulative: totals({ total: 5678, input: 5000, output: 678, cacheRead: 4200, cacheHitRate: 0.84, recordedCalls: 5 }), context: contextOf({ used: 64000, remaining: 64000, available: 48000 }) }) } })
      finish()
      await until(() => ringPercent() === 50 && !String(byAgent(root, 'usage-toggle')[0]?.props['aria-label']).includes('回复进行中不会实时更新'), 'the done frame usage')
      await openDetails(root)
      assert.equal(textOf(bySegment(root, 'tokens')), '已记录Token5.7k')
      assert.equal(textOf(bySegment(root, 'cache')), '缓存读取4.2k/命中率84%')

      // Display never requested anything of its own: only the existing session / settings / message endpoints were used.
      for (const call of stub.calls) {
        assert.equal(/usage|token|cache|context/i.test(call.url), false, call.url)
        assert.ok(['/settings', '/sessions', '/folders', '/workspace', '/sessions/s1', '/sessions/s2', '/sessions/s1/runs'].includes(call.url.replace('/api/agent', '')) || call.url.includes('/runs/fixture-run/events?'), call.url)
      }
      assert.equal(stub.calls.filter((call) => call.method !== 'GET').length, 1, 'only the explicit send is a write')
    } finally {
      stub.restore()
    }
  })
})

// ---------------------------------------------------------------- source and wiring checks (F3 / F4)
describe('usage wiring and the preserved analysis sidebar (F3 / F4)', () => {
  const chat = src('AgentChatView.vue')

  it('feeds the component only from the current Session and resets it per conversation', () => {
    assert.match(chat, /import AgentUsage from '\.\/AgentUsage\.vue'/)
    assert.match(chat, /<AgentUsage :key="session\?\.id \?\? 'draft'" :usage="session\?\.usage" :has-session="session\s*!==\s*null" :loading="sessionLoading" :live="usageLive"\s*\/>/)
    assert.match(chat, /const usageLive = computed\(\(\) => running\.value \|\| streaming\.value \|\| session\.value\?\.state === 'running'\)/)
    const toolsStart = chat.indexOf('<div class="comp-right"')
    assert.ok(toolsStart > chat.indexOf('data-agent="transcript"') && chat.indexOf('<AgentUsage') > toolsStart, 'ring below transcript in composer controls')
    assert.ok(chat.indexOf('<AgentUsage') > chat.indexOf('data-agent="model-chip"'), 'inside model controls')
    assert.ok(chat.indexOf('<AgentUsage') < chat.indexOf('<aside v-if="inspectorShown"'), 'not inside the right inspector')
    const logStart = chat.indexOf('data-agent="transcript"')
    assert.equal(chat.slice(logStart, chat.indexOf('<form class="composer"')).includes('AgentUsage'), false)
  })

  it('adds no endpoint, request, timer, storage or raw HTML for the display', () => {
    for (const name of ['AgentUsage.vue', 'agentUsage.ts']) {
      const text = src(name)
      assert.equal(/fetch|getJson|postJson|patchJson|XMLHttpRequest|setInterval|setTimeout|requestAnimationFrame|localStorage|sessionStorage|v-html|innerHTML/.test(text), false, name)
    }
    const api = src('agent.ts')
    assert.equal(/\/usage|usage\?|usageUrl/.test(api), false, 'no usage endpoint')
    assert.equal(/fetchAgentUsage|streamAgentUsage/.test(api + chat), false)
  })

  it('keeps the right analysis sidebar (graph + basis in the inspector tab) exactly where it was', () => {
    assert.match(chat, /<section v-if="panel\s*===\s*'analysis'" id="agent-analysis-view" class="stack" data-agent="analysis-side"/)
    assert.match(chat, /<AgentAnalysisGraph v-if="analysisShown\.analysisGraph" :key="analysisShown\.id" kind="result"/)
    assert.match(chat, /<AgentAnalysisBasis v-if="analysisShown\.basis" :key="`basis-\$\{analysisShown\.id\}`"/)
    assert.match(chat, /data-agent="analysis-open"/)
    const start=chat.indexOf('<div :key="session?.id'),thread=chat.slice(start,chat.indexOf('<form class="composer"',start))
    assert.equal(thread.includes('<AgentAnalysisGraph'), false, 'the graph is not restored inline')
    assert.equal(thread.includes('<AgentAnalysisBasis'), false, 'the basis is not restored inline')
    assert.equal(thread.includes('AgentUsage'), false)
  })
})

// ---------------------------------------------------------------- i18n
describe('usage i18n', () => {
  it('has the same non-empty keys and placeholders in both languages, wired into the agent tables', () => {
    const en = Object.keys(enAgent).filter((key) => key.startsWith('agent.usage.')).sort()
    const zh = Object.keys(zhCNAgent).filter((key) => key.startsWith('agent.usage.')).sort()
    assert.deepEqual(zh, en)
    assert.equal(en.length, Object.keys(enUsage).length)
    assert.equal(Object.keys(zhUsage).length, Object.keys(enUsage).length)
    for (const key of en) {
      const english = (enAgent as Record<string, string>)[key]!
      const chinese = (zhCNAgent as Record<string, string>)[key]!
      assert.ok(english.trim() !== '' && chinese.trim() !== '', key)
      assert.deepEqual(chinese.match(/\{\w+\}/g) ?? [], english.match(/\{\w+\}/g) ?? [], key)
    }
  })

  it('uses every key it defines and defines every key it uses', () => {
    const used = new Set<string>()
    for (const name of ['AgentUsage.vue', 'agentUsage.ts']) for (const match of src(name).matchAll(/'(agent\.usage\.[A-Za-z]+)'/g)) used.add(match[1]!)
    assert.deepEqual([...used].sort(), Object.keys(enUsage).sort())
  })
})
