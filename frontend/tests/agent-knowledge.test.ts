import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createSSRApp, h, shallowRef } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { readFileSync } from 'node:fs'
import { parseConversation, parseKnowledgeEntry, parseKnowledgeList, streamAgentMessage } from '../src/api/agent'
import { ApiError } from '../src/api/http'
import type { BusinessScope, Conversation, KnowledgeEntry, KnowledgeList } from '../src/types/agent'
import {
  describeKnowledgeError, describeKnowledgeSendError, draftFromEntry, emptyKnowledgeDraft, isKnowledgeSelectable, knowledgeAvailability,
  knowledgeRefsToSend, knowledgeScopeOf, pruneKnowledgeSelection, toggleKnowledgeSelection, validateKnowledgeDraft,
} from '../src/views/agent/agentKnowledge'
import { useAgentKnowledge } from '../src/views/agent/useAgentKnowledge'
import AgentKnowledgePanel from '../src/views/agent/AgentKnowledgePanel.vue'
import AgentKnowledgeManager from '../src/views/agent/AgentKnowledgeManager.vue'
import AgentKnowledgeSnapshots from '../src/views/agent/AgentKnowledgeSnapshots.vue'
import { zhCNAgent as zh } from '../src/i18n/zh-CN.agent'
import { enAgent as en } from '../src/i18n/en.agent'

const scope: BusinessScope = { sourceAccount: 'acct', marketId: 'DE', asin: 'B012345678', endDate: '2026-11-05', displayCurrency: 'EUR' }
const identity = { sourceAccount: 'acct', marketId: 'DE', asin: 'B012345678', displayCurrency: 'EUR' as const }
const entry = (over: Partial<KnowledgeEntry> = {}): KnowledgeEntry => ({
  id: 'k1', version: 2, kind: 'goal', title: 'Margin floor', content: 'Keep ACOS under 30%', source: 'Q4 plan (own note)', scope: identity,
  validFrom: '2026-11-01', validTo: '2026-11-05', status: 'confirmed', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z', confirmedAt: '2026-11-02T00:00:00Z', ...over,
})
const list = (items: KnowledgeEntry[] = [entry()], asOf = '2026-11-05'): KnowledgeList => ({ asOf, items })
const conversation = (id = 's1', businessScope: BusinessScope | null = scope): Conversation => ({
  id, title: 'Fixture', selection: { channelId: 'c', modelId: 'm', thinkingLevel: 'auto' }, state: 'idle', createdAt: '2026-11-06T00:00:00Z', updatedAt: '2026-11-06T00:00:00Z',
  lastError: null, messages: [], evidence: [], businessScope, compaction: { count: 0, lastAt: null, tokensBefore: null },
})

/** One macrotask: lets pending microtask chains (ensureSession → fetch) settle without sleeping on real time. */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
interface Call { url: string; method: string; body: Record<string, unknown> | null }
/** Installs a fetch stub; every call is recorded. Restores the original fetch via the returned function. */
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

function stateFor(initial: Conversation | null = conversation(), draftScope: BusinessScope | null = null) {
  const current = shallowRef(initial)
  let creates = 0
  const state = useAgentKnowledge({
    session: () => current.value,
    scope: () => (current.value ? current.value.businessScope : draftScope),
    locked: () => false,
    ensureSession: async () => {
      if (!current.value) { creates++; current.value = conversation('s9', draftScope) }
      return current.value
    },
  })
  return { state, current, creates: () => creates }
}

describe('M6 knowledge wire contract and legacy compatibility', () => {
  it('parses strict entries/lists and defaults old messages to no knowledge', () => {
    const old = parseConversation({ ...conversation(), messages: [{ id: 'u', role: 'user', text: 'q', thinking: '', timestamp: 'now' }] })
    assert.deepEqual(old.messages[0]!.knowledge, [])
    const withSnapshot = parseConversation({ ...conversation(), messages: [{ id: 'u', role: 'user', text: 'q', thinking: '', timestamp: 'now', knowledge: [entry({ status: 'confirmed' })] }] })
    assert.equal(withSnapshot.messages[0]!.knowledge![0]!.version, 2)
    assert.throws(() => parseConversation({ ...conversation(), messages: [{ id: 'a', role: 'assistant', text: 'x', thinking: '', timestamp: 'now', knowledge: [entry()] }] }))
    assert.throws(() => parseKnowledgeEntry({ ...entry(), status: 'archived' }))
    assert.throws(() => parseKnowledgeEntry({ ...entry(), version: 0 }))
    assert.throws(() => parseKnowledgeEntry({ ...entry(), validFrom: '2026-11-06', validTo: '2026-11-05' }))
    assert.throws(() => parseKnowledgeEntry({ ...entry(), validFrom: '2026/11/01' }))
    assert.equal(parseKnowledgeEntry({ ...entry(), confirmedAt: null }).confirmedAt, null)
    assert.throws(() => parseKnowledgeList({ asOf: '2026-11-05', items: [entry(), entry()] }), 'duplicate ids')
    assert.throws(() => parseKnowledgeList({ asOf: '2026-11-05', items: Array.from({ length: 201 }, (_, index) => entry({ id: `k${index}` })) }))
    assert.deepEqual(parseKnowledgeList({ asOf: '2026-11-05', items: [] }).items, [])
    assert.throws(() => parseConversation({ ...conversation(), messages: [{ id: 'u', role: 'user', text: 'q', thinking: '', timestamp: 'now', knowledge: Array.from({ length: 6 }, (_, index) => entry({ id: `k${index}` })) }] }))
  })

  it('adds knowledgeRefs (id+version only) to a message only when selected and keeps older callers byte-compatible', async () => {
    const bodies: Record<string, unknown>[] = []
    const stub = stubFetch((call) => {
      bodies.push(call.body ?? {})
      return new Response('{"type":"start","sessionId":"s1"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } })
    })
    try {
      await streamAgentMessage('s1', 'q', new AbortController().signal, () => {}, [], ['r1'])
      assert.deepEqual(bodies[0], { text: 'q', researchIds: ['r1'] })
      await streamAgentMessage('s1', 'q', new AbortController().signal, () => {}, [], [], [{ id: 'k1', version: 2 }])
      assert.deepEqual(bodies[1], { text: 'q', knowledgeRefs: [{ id: 'k1', version: 2 }] })
      await streamAgentMessage('s1', 'q', new AbortController().signal, () => {})
      assert.deepEqual(bodies[2], { text: 'q' })
    } finally { stub.restore() }
  })
})

describe('M6 applicability, selection and drafts', () => {
  it('judges validity inclusively at the investigation cutoff, never at today’s date', () => {
    const asOf = '2026-11-05'
    assert.equal(isKnowledgeSelectable(entry({ validFrom: asOf, validTo: asOf }), asOf), true)
    assert.equal(isKnowledgeSelectable(entry({ validTo: '2026-11-04' }), asOf), false, 'ended before cutoff although "today" (2026-11-07) is irrelevant')
    assert.equal(isKnowledgeSelectable(entry({ validFrom: '2026-11-06', validTo: '2027-01-01' }), asOf), false, 'future goal: draftable but not selectable at this cutoff')
    assert.equal(isKnowledgeSelectable(entry({ status: 'draft' }), asOf), false)
    assert.equal(isKnowledgeSelectable(entry({ status: 'retired' }), asOf), false)
    assert.equal(knowledgeAvailability(entry({ validFrom: '2026-11-06', validTo: '2026-11-09' }), asOf), 'notYetValid')
    assert.equal(knowledgeAvailability(entry({ validTo: '2026-11-04' }), asOf), 'expired')
    assert.equal(knowledgeScopeOf(null), null, 'ordinary conversation has no knowledge identity')
    assert.deepEqual(knowledgeScopeOf(scope), identity, 'endDate is not part of the identity')
  })

  it('allows at most 5 exact latest selectable versions, refuses the sixth and prunes anything stale', () => {
    const items = Array.from({ length: 7 }, (_, index) => entry({ id: `k${index}` }))
    const library = list(items)
    let selected: { id: string; version: number }[] = []
    for (const item of items.slice(0, 5)) selected = toggleKnowledgeSelection(selected, item, library).selected
    assert.equal(selected.length, 5)
    const sixth = toggleKnowledgeSelection(selected, items[5]!, library)
    assert.equal(sixth.limited, true); assert.equal(sixth.selected.length, 5)
    assert.deepEqual(toggleKnowledgeSelection(selected, items[0]!, library).selected.map((item) => item.id), ['k1', 'k2', 'k3', 'k4'])
    // a draft or an old version can never be selected
    assert.deepEqual(toggleKnowledgeSelection([], entry({ status: 'draft' }), list([entry({ status: 'draft' })])).selected, [])
    assert.deepEqual(toggleKnowledgeSelection([], entry({ version: 1 }), list([entry({ version: 2 })])).selected, [])
    // pruning removes (never refreshes): newer version, retired, expired, missing
    const refs = [{ id: 'k0', version: 2 }, { id: 'k1', version: 2 }, { id: 'k2', version: 2 }, { id: 'k3', version: 2 }]
    const changed = list([entry({ id: 'k0', version: 3 }), entry({ id: 'k1', status: 'retired' }), entry({ id: 'k2', validTo: '2026-11-04' }), entry({ id: 'k4' })])
    assert.deepEqual(pruneKnowledgeSelection(refs, changed), [])
    assert.deepEqual(knowledgeRefsToSend(refs, null), [])
    assert.deepEqual(knowledgeRefsToSend([{ id: 'k0', version: 2 }, { id: 'k0', version: 2 }], list([entry({ id: 'k0' })])), [{ id: 'k0', version: 2 }])
  })

  it('builds a trimmed write body only from complete in-limit input and never includes scope', () => {
    assert.equal(validateKnowledgeDraft(emptyKnowledgeDraft()).write, null)
    const ok = validateKnowledgeDraft({ kind: 'constraint', title: '  T  ', content: ' C ', source: ' S ', validFrom: '2026-11-01', validTo: '2026-11-01' })
    assert.deepEqual(ok.write, { kind: 'constraint', title: 'T', content: 'C', source: 'S', validFrom: '2026-11-01', validTo: '2026-11-01' })
    assert.equal(validateKnowledgeDraft({ ...draftFromEntry(entry()), validTo: '2026-02-30' }).write, null, 'not a real date')
    assert.equal(validateKnowledgeDraft({ ...draftFromEntry(entry()), validFrom: '2026-11-06', validTo: '2026-11-05' }).write, null)
    assert.equal(validateKnowledgeDraft({ ...draftFromEntry(entry()), title: 'x'.repeat(101) }).write, null)
    assert.equal(validateKnowledgeDraft({ ...draftFromEntry(entry()), content: 'x'.repeat(2001) }).write, null)
    assert.equal(validateKnowledgeDraft({ ...draftFromEntry(entry()), source: '   ' }).write, null)
    assert.equal('scope' in (validateKnowledgeDraft(draftFromEntry(entry())).write ?? {}), false)
  })

  it('maps contract errors to clear text, flags unknown outcomes and keeps ordinary send errors untouched', () => {
    const http = (code: string, status = 409) => new ApiError('http', `HTTP ${status}`, status, code, code, 'detail')
    for (const code of ['knowledgeVersionConflict', 'knowledgeConflict', 'sessionBusy', 'knowledgeNotFound', 'knowledgeScopeRequired']) {
      const described = describeKnowledgeError(http(code, code === 'knowledgeNotFound' ? 404 : 409), 'agent.knowledge.err.mutate', true)
      assert.notEqual(described.message, ''); assert.equal(described.reload, true)
    }
    assert.notEqual(describeKnowledgeError(http('knowledgeConflict'), 'agent.knowledge.err.mutate', true).message, describeKnowledgeError(http('knowledgeVersionConflict'), 'agent.knowledge.err.mutate', true).message)
    assert.equal(describeKnowledgeError(new ApiError('timeout', 'x'), 'agent.knowledge.err.mutate', true).reload, true, 'a timed-out write has an unknown outcome')
    assert.equal(describeKnowledgeError(new ApiError('timeout', 'x'), 'agent.knowledge.err.load', false).reload, false)
    assert.equal(describeKnowledgeError(http('invalidInput', 400), 'agent.knowledge.err.mutate', true).reload, false)
    assert.notEqual(describeKnowledgeSendError(http('knowledgeSelectionInvalid')), null)
    assert.equal(describeKnowledgeSendError(http('sessionBusy')), null)
    assert.equal(describeKnowledgeSendError(new ApiError('network', 'x')), null)
  })

  it('has identical zh-CN and en knowledge dictionaries', () => {
    const zhKeys = Object.keys(zh).filter((key) => key.startsWith('agent.knowledge.')).sort()
    const enKeys = Object.keys(en).filter((key) => key.startsWith('agent.knowledge.')).sort()
    assert.ok(enKeys.length > 40); assert.deepEqual(zhKeys, enKeys)
    // the area supports five kinds (goal, constraint, definition, method, case): no heading or prompt may claim only goals/constraints
    assert.equal(zh['agent.knowledge.title'], '知识'); assert.equal(en['agent.knowledge.title'], 'Knowledge')
    for (const key of Object.keys(en).filter((name) => name.startsWith('agent.knowledge.')) as (keyof typeof en)[]) {
      assert.doesNotMatch(en[key], /goals and constraints|goals or constraints/i, key); assert.doesNotMatch(zh[key], /目标与约束|目标或约束/, key)
    }
  })
})

describe('M6 knowledge UI lifecycle (explicit, scope-bound, epoch-safe)', () => {
  it('never fetches on construction, creates nothing for an ordinary chat and makes no selection by itself', async () => {
    const stub = stubFetch(() => { throw new Error('unexpected request') })
    try {
      const ordinary = stateFor(conversation('s1', null))
      assert.equal(stub.calls.length, 0)
      await ordinary.state.load()
      assert.equal(stub.calls.length, 0, 'null scope: no knowledge request and no session creation')
      assert.notEqual(ordinary.state.error.value, '')
      const draftOrdinary = stateFor(null, null)
      await draftOrdinary.state.load()
      assert.equal(draftOrdinary.creates(), 0); assert.equal(stub.calls.length, 0)
    } finally { stub.restore() }
  })

  it('Load fetches only that session’s list, selects nothing, and creates an empty session only from a bound draft', async () => {
    const stub = stubFetch(() => Response.json(list([entry(), entry({ id: 'k2', status: 'draft', version: 1, confirmedAt: null })])))
    try {
      const bound = stateFor(conversation('s1'))
      await bound.state.load()
      assert.deepEqual(stub.calls.map((call) => `${call.method} ${call.url}`), ['GET /api/agent/sessions/s1/knowledge'])
      assert.equal(bound.state.list.value?.items.length, 2); assert.deepEqual(bound.state.selected.value, [])
      const draft = stateFor(null, scope)
      await draft.state.load()
      assert.equal(draft.creates(), 1)
      assert.equal(stub.calls.at(-1)!.url, '/api/agent/sessions/s9/knowledge')
    } finally { stub.restore() }
  })

  it('rejects a list for another identity or cutoff instead of showing it', async () => {
    const other = { ...identity, displayCurrency: 'USD' as const }
    let payload: KnowledgeList = list([entry({ scope: other })])
    const stub = stubFetch(() => Response.json(payload))
    try {
      const { state } = stateFor()
      await state.load(); assert.equal(state.list.value, null); assert.notEqual(state.error.value, '')
      payload = list([entry()], '2026-11-06')
      await state.load(); assert.equal(state.list.value, null, 'asOf must equal the scope end date')
    } finally { stub.restore() }
  })

  it('creates, edits, confirms and retires one explicit request each; updates only the matching entry and drops stale selection', async () => {
    let library = list([entry(), entry({ id: 'k2', version: 1, status: 'draft', confirmedAt: null, title: 'Other' })])
    const stub = stubFetch((call) => {
      if (call.method === 'GET') return Response.json(library)
      if (call.method === 'POST' && call.url.endsWith('/knowledge')) return Response.json(entry({ id: 'k3', version: 1, status: 'draft', confirmedAt: null, title: 'Fresh' }), { status: 201 })
      if (call.url.endsWith('/k2/confirm')) return Response.json(entry({ id: 'k2', version: 2, title: 'Other' }))
      if (call.method === 'PUT') return Response.json(entry({ id: 'k1', version: 3, status: 'draft', confirmedAt: null, title: 'Margin floor v2' }))
      if (call.url.endsWith('/k3/retire')) return Response.json(entry({ id: 'k3', version: 2, status: 'retired', confirmedAt: null, title: 'Fresh' }))
      throw new Error(`unexpected ${call.method} ${call.url}`)
    })
    try {
      const { state } = stateFor()
      await state.load()
      state.toggle(state.list.value!.items[0]!)
      assert.deepEqual(state.selected.value, [{ id: 'k1', version: 2 }])
      Object.assign(state.draft, { kind: 'constraint', title: ' Fresh ', content: 'c', source: 's', validFrom: '2026-11-01', validTo: '2026-11-30' })
      await state.save()
      const created = stub.calls.at(-1)!
      assert.equal(created.url, '/api/agent/sessions/s1/knowledge'); assert.deepEqual(created.body, { kind: 'constraint', title: 'Fresh', content: 'c', source: 's', validFrom: '2026-11-01', validTo: '2026-11-30' })
      assert.equal(state.list.value!.items.length, 3); assert.deepEqual(state.selected.value, [{ id: 'k1', version: 2 }], 'unrelated selection untouched; the new draft is not selected')
      assert.equal(state.draft.title, '', 'form reset after success')
      await state.confirm(state.list.value!.items.find((item) => item.id === 'k2')!)
      assert.equal(stub.calls.at(-1)!.url, '/api/agent/sessions/s1/knowledge/k2/confirm'); assert.deepEqual(stub.calls.at(-1)!.body, { version: 1 })
      assert.equal(state.list.value!.items.find((item) => item.id === 'k2')!.status, 'confirmed')
      assert.equal(state.selected.value.some((item) => item.id === 'k2'), false, 'freshly confirmed is never auto-selected')
      state.startEdit(state.list.value!.items[0]!)
      state.draft.title = 'Margin floor v2'
      await state.save()
      const updated = stub.calls.at(-1)!
      assert.equal(updated.method, 'PUT'); assert.equal(updated.url, '/api/agent/sessions/s1/knowledge/k1')
      assert.equal(updated.body!.version, 2); assert.equal('scope' in updated.body!, false)
      assert.equal(state.list.value!.items[0]!.status, 'draft'); assert.deepEqual(state.selected.value, [], 'stale selection of the edited id is cleared')
      await state.retire(state.list.value!.items.find((item) => item.id === 'k3')!)
      assert.equal(stub.calls.at(-1)!.url, '/api/agent/sessions/s1/knowledge/k3/retire'); assert.deepEqual(stub.calls.at(-1)!.body, { version: 1 })
      assert.equal(state.list.value!.items.find((item) => item.id === 'k3')!.status, 'retired')
      assert.equal(stub.calls.filter((call) => call.method !== 'GET').length, 4)
    } finally { stub.restore() }
  })

  it('shows a 409 clearly, requests an explicit reload and never retries or overwrites the list', async () => {
    const stub = stubFetch((call) => {
      if (call.method === 'GET') return Response.json(list([entry({ id: 'k2', status: 'draft', version: 1, confirmedAt: null })]))
      return Response.json({ title: 'knowledgeConflict', detail: 'overlap' }, { status: 409 })
    })
    try {
      const { state } = stateFor()
      await state.load()
      const before = state.list.value
      await state.confirm(before!.items[0]!)
      assert.equal(stub.calls.filter((call) => call.method === 'POST').length, 1, 'no automatic retry')
      assert.equal(state.needsReload.value, true); assert.notEqual(state.error.value, '')
      assert.equal(state.list.value, before, 'the list is unchanged until an explicit reload')
      assert.equal(state.mutating.value, false)
    } finally { stub.restore() }
  })

  it('keeps the selection through a pre-start rejection, consumes it only on accept, and reload only prunes', async () => {
    let library = list()
    const stub = stubFetch(() => Response.json(library))
    try {
      const { state } = stateFor()
      await state.load()
      state.toggle(state.list.value!.items[0]!)
      const refs = state.capture()
      assert.deepEqual(refs, [{ id: 'k1', version: 2 }]); assert.equal(state.pendingEntries.value[0]!.title, 'Margin floor')
      state.finish(); assert.deepEqual(state.selected.value, [{ id: 'k1', version: 2 }], 'pre-start error keeps the selection')
      state.rejectedBySend('rejected'); assert.equal(state.needsReload.value, true); assert.deepEqual(state.selected.value, [{ id: 'k1', version: 2 }])
      library = list([entry({ version: 3 })])
      await state.load()
      assert.deepEqual(state.selected.value, [], 'a newer version is never silently substituted')
      library = list(); await state.load(); state.toggle(state.list.value!.items[0]!)
      state.capture(); state.accepted(); assert.deepEqual(state.selected.value, []); assert.equal(state.pendingEntries.value.length, 1)
      state.finish(); assert.equal(state.pendingEntries.value.length, 0)
    } finally { stub.restore() }
  })

  it('ignores a late load answer after reset (session/scope change) and aborts the request', async () => {
    const resolvers: ((response: Response) => void)[] = []
    const signals: (AbortSignal | undefined)[] = []
    const stub = stubFetch((_call) => new Promise<Response>((resolve) => { resolvers.push(resolve) }))
    const original = globalThis.fetch
    globalThis.fetch = ((url: RequestInfo | URL, init?: RequestInit) => { signals.push(init?.signal ?? undefined); return original(url, init) }) as typeof fetch
    try {
      const { state, current } = stateFor()
      const loading = state.load()
      await tick()
      assert.equal(state.loading.value, true); assert.equal(resolvers.length, 1)
      state.reset(); current.value = conversation('s2')
      assert.equal(signals[0]!.aborted, true); assert.equal(state.loading.value, false)
      resolvers[0]!(Response.json(list()))
      await loading
      assert.equal(state.list.value, null); assert.equal(state.loaded.value, null)
    } finally { stub.restore() }
  })

  it('discards a late mutation answer after reset: no optimistic data, explicit reload is the only reconciliation', async () => {
    const resolvers: ((response: Response) => void)[] = []
    const stub = stubFetch((call) => {
      if (call.method === 'GET') return Response.json(list([entry({ id: 'k2', status: 'draft', version: 1, confirmedAt: null })]))
      return new Promise<Response>((resolve) => { resolvers.push(resolve) })
    })
    try {
      const { state } = stateFor()
      await state.load()
      const confirming = state.confirm(state.list.value!.items[0]!)
      await tick()
      assert.equal(state.mutating.value, true); assert.equal(resolvers.length, 1)
      // a second mutation or a reload while one is pending is refused (single flight)
      await state.retire(state.list.value!.items[0]!); await state.load()
      assert.equal(stub.calls.length, 2)
      state.reset()
      assert.equal(state.mutating.value, false)
      resolvers[0]!(Response.json(entry({ id: 'k2', version: 2 })))
      await confirming
      assert.equal(state.list.value, null, 'late mutation answer is discarded'); assert.equal(state.error.value, '')
    } finally { stub.restore() }
  })

  it('treats a list loaded for an older cutoff as inert after the empty session’s scope changes', async () => {
    const stub = stubFetch(() => Response.json(list()))
    try {
      const { state, current } = stateFor()
      await state.load(); assert.ok(state.list.value)
      current.value = { ...current.value!, businessScope: { ...scope, endDate: '2026-11-04' } }
      assert.equal(state.list.value, null)
      assert.deepEqual(state.capture(), [])
    } finally { stub.restore() }
  })
})

describe('M6 rendering', () => {
  it('renders the panel without any request: ordinary chat is blocked, bound scope shows exact scope, cutoff and an explicit Load', async () => {
    const stub = stubFetch(() => { throw new Error('unexpected request') })
    try {
      const { state } = stateFor(conversation('s1', null))
      const ordinary = await renderToString(createSSRApp({ render: () => h(AgentKnowledgePanel, { state, locked: false, scope: null, hasSession: true }) }))
      assert.ok(ordinary.includes('knowledge-no-scope')); assert.ok(!ordinary.includes('knowledge-load'))
      const bound = stateFor(null, scope)
      const html = await renderToString(createSSRApp({ render: () => h(AgentKnowledgePanel, { state: bound.state, locked: false, scope, hasSession: false }) }))
      assert.ok(html.includes('knowledge-load')); assert.ok(html.includes('2026-11-05')); assert.ok(html.includes('B012345678'))
      assert.ok(!html.includes('knowledge-form'), 'no form before the list is loaded')
      assert.equal(stub.calls.length, 0); assert.equal(bound.creates(), 0)
    } finally { stub.restore() }
  })

  it('offers only applicable entries in the compact selector (with a management link) and every entry plus the full editor in the management view', async () => {
    const stub = stubFetch(() => Response.json(list([
      entry({ id: 'ok', title: 'Applicable' }),
      entry({ id: 'draft', title: 'Draft one', status: 'draft', version: 1, confirmedAt: null }),
      entry({ id: 'old', title: 'Expired one', validTo: '2026-11-04' }),
    ])))
    try {
      const { state } = stateFor()
      await state.load()
      const compact = await renderToString(createSSRApp({ render: () => h(AgentKnowledgePanel, { state, locked: false, scope, hasSession: true }) }))
      const picks = compact.split('data-agent="knowledge-item"').slice(1)
      assert.equal(picks.length, 1, 'draft and expired entries are not offered for selection')
      assert.doesNotMatch(picks[0]!.split('</label>')[0]!, /disabled/)
      assert.ok(compact.includes('knowledge-manage')); assert.ok(compact.includes('knowledge-hidden'))
      for (const editorOnly of ['knowledge-form', 'knowledge-confirm', 'knowledge-retire', 'knowledge-edit']) assert.ok(!compact.includes(editorOnly), `${editorOnly} lives in the management view`)
      const manager = await renderToString(createSSRApp({ render: () => h(AgentKnowledgeManager, { state, locked: false, scope, hasSession: true }) }))
      assert.equal(manager.split('data-agent="knowledge-item"').length - 1, 3, 'the management list shows every latest version')
      for (const marker of ['knowledge-view', 'knowledge-filter', 'knowledge-form','knowledge-pane-form']) assert.ok(manager.includes(marker), marker)
      const source=readFileSync('src/views/agent/AgentKnowledgeManager.vue','utf8');assert.match(source,/<template v-if="pane==='form'"><button[\s\S]*?data-agent="knowledge-save"/);assert.match(source,/<form v-show="pane==='form'"[^>]*@submit.prevent="state.save"/)
      for (const kind of ['definition', 'method', 'case'] as const) assert.ok(manager.includes(zh[`agent.knowledge.kind.${kind}`]), kind)
      const unscoped = await renderToString(createSSRApp({ render: () => h(AgentKnowledgeManager, { state: stateFor(conversation('s1', null)).state, locked: false, scope: null, hasSession: true }) }))
      assert.ok(unscoped.includes('knowledge-no-scope') && unscoped.includes('knowledge-bind-scope'), 'honest bind-a-scope guidance')
      assert.ok(!unscoped.includes('knowledge-manage-load') && !unscoped.includes('knowledge-form'), 'no fake empty library')
      const snapshots = await renderToString(createSSRApp({ render: () => h(AgentKnowledgeSnapshots, { entries: [entry()] }) }))
      assert.ok(snapshots.includes('knowledge-snapshot')); assert.ok(snapshots.includes('v2')); assert.ok(snapshots.includes('Q4 plan (own note)')); assert.ok(snapshots.includes('<details'))
      const none = await renderToString(createSSRApp({ render: () => h(AgentKnowledgeSnapshots, { entries: [] }) }))
      assert.ok(!none.includes('knowledge-snapshot'))
    } finally { stub.restore() }
  })

  it('accepts the extended kinds goal, constraint, definition, method and case on the wire and in drafts, and refuses an unknown one', () => {
    for (const kind of ['goal', 'constraint', 'definition', 'method', 'case'] as const) {
      assert.equal(parseKnowledgeEntry({ ...entry(), kind }).kind, kind)
      assert.equal(validateKnowledgeDraft({ ...draftFromEntry(entry()), kind }).write?.kind, kind)
    }
    assert.throws(() => parseKnowledgeEntry({ ...entry(), kind: 'rule' }))
  })

  it('says visibly when an unsaved knowledge form is discarded by a context change', async () => {
    const stub = stubFetch(() => Response.json(list()))
    try {
      const { state } = stateFor()
      await state.load()
      state.startEdit(state.list.value!.items[0]!)
      state.reset()
      assert.equal(state.editing.value, null); assert.notEqual(state.notice.value, '', 'the user is told the form was discarded')
      state.reset(); assert.equal(state.notice.value, '', 'nothing to announce when no form was open')
    } finally { stub.restore() }
  })
})
