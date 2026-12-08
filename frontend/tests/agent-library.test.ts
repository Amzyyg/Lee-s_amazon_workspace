// Library V1 (docs/agent/LIBRARY-V1-CONTRACT.md) frontend: strict wire parsing, the exact endpoints and send refs, pure helpers, the real
// composable lifecycle (explicit loads, first-send capture, scope compatibility, invalidation, single flight, epoch safety) and
// server-side rendering of the compact selector / management views / immutable history. Offline only: every request goes to a fetch
// stub, no browser, no network. Passing proves frontend source behaviour, not a live service or model.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createSSRApp, h, ref, shallowRef } from 'vue'
import { renderToString } from 'vue/server-renderer'
import {
  activateAgentLibrary, createAgentLibrary, fetchAgentLibrary, parseConversation, parseLibraryEntry, parseLibraryList, retireAgentLibrary,
  streamAgentMessage, updateAgentLibrary,
} from '../src/api/agent'
import { ApiError } from '../src/api/http'
import type { BusinessScope, Conversation, LibraryCollection, LibraryEntry, LibraryScope } from '../src/types/agent'
import {
  describeLibraryError, describeLibrarySendError, emptyLibraryDraft, emptyLibraryFilter, filterLibraryItems, isLibrarySelectable, isLibrarySelectionRejected,
  libraryAvailability, libraryContentLimit, libraryRefsToSend, libraryScopeOf, pruneLibrarySelection, toggleLibrarySelection, validateLibraryDraft,
} from '../src/views/agent/agentLibrary'
import { useAgentLibrary } from '../src/views/agent/useAgentLibrary'
import AgentLibraryManager from '../src/views/agent/AgentLibraryManager.vue'
import AgentLibrarySelector from '../src/views/agent/AgentLibrarySelector.vue'
import AgentLibrarySnapshots from '../src/views/agent/AgentLibrarySnapshots.vue'
import { zhCNAgent as zh } from '../src/i18n/zh-CN.agent'
import { enAgent as en } from '../src/i18n/en.agent'

const scope: BusinessScope = { sourceAccount: 'acct', marketId: 'DE', asin: 'B012345678', endDate: '2026-11-05', displayCurrency: 'EUR' }
const identity: LibraryScope = { sourceAccount: 'acct', marketId: 'DE', asin: 'B012345678', displayCurrency: 'EUR' }
const lib = (over: Partial<LibraryEntry> = {}): LibraryEntry => ({
  id: 'm1', version: 2, title: 'Pricing note', summary: 'Short', content: 'Keep price floors', source: 'Own note', scope: null, status: 'active',
  createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z', activatedAt: '2026-11-02T00:00:00Z', ...over,
})
const draftEntry = (over: Partial<LibraryEntry> = {}): LibraryEntry => lib({ version: 1, status: 'draft', activatedAt: null, ...over })
const conversation = (id = 's1', businessScope: BusinessScope | null = scope, over: Partial<Conversation> = {}): Conversation => ({
  id, title: 'Fixture', selection: { channelId: 'c', modelId: 'm', thinkingLevel: 'auto' }, state: 'idle', createdAt: '2026-11-06T00:00:00Z', updatedAt: '2026-11-06T00:00:00Z',
  lastError: null, messages: [], evidence: [], businessScope, compaction: { count: 0, lastAt: null, tokensBefore: null }, ...over,
})
const userMessage = (extra: Record<string, unknown> = {}) => ({ id: 'u', role: 'user', text: 'q', thinking: '', timestamp: 'now', ...extra })

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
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
const problem = (status: number, title: string): Response => Response.json({ title, detail: 'detail' }, { status })

function libraryFor(collection: LibraryCollection, initial: Conversation | null = conversation(), currentScope?: BusinessScope | null) {
  const current = shallowRef(initial)
  const scopeRef = shallowRef<BusinessScope | null>(currentScope === undefined ? (initial?.businessScope ?? null) : currentScope)
  const locked = ref(false)
  const state = useAgentLibrary({ collection, session: () => current.value, scope: () => scopeRef.value, locked: () => locked.value })
  return { state, current, scopeRef, locked }
}

describe('Library V1 wire parsing (strict, legacy-compatible)', () => {
  it('parses entries strictly: scope must be explicit, skills never business-scoped, drafts never activated', () => {
    assert.equal(parseLibraryEntry(lib(), 'memories').scope, null)
    assert.deepEqual(parseLibraryEntry(lib({ scope: identity }), 'memories').scope, identity)
    assert.throws(() => parseLibraryEntry(lib({ scope: identity }), 'skills'), 'a skill is always workspace-wide')
    const missing: Record<string, unknown> = { ...lib() }
    delete missing.scope
    assert.throws(() => parseLibraryEntry(missing, 'memories'), 'an absent scope must never default to workspace-wide')
    assert.throws(() => parseLibraryEntry(lib({ status: 'archived' as never }), 'memories'))
    assert.throws(() => parseLibraryEntry(lib({ version: 0 }), 'memories'))
    assert.throws(() => parseLibraryEntry(lib({ id: '' }), 'memories'))
    assert.throws(() => parseLibraryEntry({ ...lib(), scope: { ...identity, displayCurrency: 'JPY' } }, 'memories'))
    assert.throws(() => parseLibraryEntry(draftEntry({ activatedAt: '2026-11-02T00:00:00Z' }), 'memories'), 'a draft has no activation time')
    assert.equal(parseLibraryEntry(draftEntry(), 'memories').activatedAt, null)
  })

  it('parses lists with unique ids and at most 200 entries', () => {
    assert.deepEqual(parseLibraryList({ items: [] }, 'skills').items, [])
    assert.equal(parseLibraryList({ items: [lib(), lib({ id: 'm2' })] }, 'memories').items.length, 2)
    assert.throws(() => parseLibraryList({ items: [lib(), lib()] }, 'memories'), 'duplicate ids')
    assert.throws(() => parseLibraryList({ items: Array.from({ length: 201 }, (_, index) => lib({ id: `m${index}` })) }, 'memories'))
    assert.equal(parseLibraryList({ items: Array.from({ length: 200 }, (_, index) => lib({ id: `m${index}` })) }, 'memories').items.length, 200)
    assert.throws(() => parseLibraryList({}, 'memories'))
  })

  it('defaults legacy messages to no memories/skills and keeps exact immutable snapshots of sent ones', () => {
    const legacy = parseConversation({ ...conversation(), messages: [userMessage()] })
    assert.deepEqual(legacy.messages[0]!.memories, []); assert.deepEqual(legacy.messages[0]!.skills, [])
    const skill = lib({ id: 's1', title: 'Triage steps' })
    const sent = parseConversation({ ...conversation(), messages: [userMessage({ memories: [lib({ scope: identity })], skills: [skill] })] })
    assert.deepEqual(sent.messages[0]!.memories, [lib({ scope: identity })]); assert.deepEqual(sent.messages[0]!.skills, [skill])
    assert.equal(sent.messages[0]!.text, 'q', 'the visible text is unchanged')
    const assistant = { id: 'a', role: 'assistant', text: 'x', thinking: '', timestamp: 'now' }
    assert.throws(() => parseConversation({ ...conversation(), messages: [{ ...assistant, memories: [lib()] }] }))
    assert.throws(() => parseConversation({ ...conversation(), messages: [{ ...assistant, skills: [skill] }] }))
    assert.throws(() => parseConversation({ ...conversation(), messages: [userMessage({ memories: Array.from({ length: 6 }, (_, index) => lib({ id: `m${index}` })) })] }), 'at most 5 memories')
    assert.throws(() => parseConversation({ ...conversation(), messages: [userMessage({ skills: Array.from({ length: 4 }, (_, index) => lib({ id: `s${index}` })) })] }), 'at most 3 skills')
    assert.throws(() => parseConversation({ ...conversation(), messages: [userMessage({ memories: [lib(), lib()] })] }), 'unique ids')
    assert.throws(() => parseConversation({ ...conversation(), messages: [userMessage({ skills: [lib({ id: 's1', scope: identity })] })] }), 'a skill snapshot is never business-scoped')
  })
})

describe('Library V1 endpoints and send refs', () => {
  it('uses the exact routes, methods and bodies, and validates every answer', async () => {
    const stub = stubFetch((call) => {
      if (call.method === 'GET') return Response.json({ items: [lib()] })
      if (call.method === 'POST' && call.url.endsWith('/library/memories')) return Response.json(draftEntry({ id: 'm9' }), { status: 201 })
      if (call.method === 'PUT') return Response.json(draftEntry({ version: 3 }))
      if (call.url.endsWith('/activate')) return Response.json(lib({ version: 4 }))
      return Response.json(lib({ version: 5, status: 'retired' }))
    })
    try {
      const signal = new AbortController().signal
      assert.equal((await fetchAgentLibrary('memories', signal)).items.length, 1)
      assert.deepEqual(stub.calls.at(-1), { url: '/api/agent/library/memories', method: 'GET', body: null })
      const write = { title: 'T', summary: '', content: 'C', source: 'S' }
      await createAgentLibrary('memories', write, { scopeMode: 'workspace' }, signal)
      assert.deepEqual(stub.calls.at(-1)!.body, { ...write, scopeMode: 'workspace' }, 'a workspace memory sends no session id')
      await createAgentLibrary('memories', write, { scopeMode: 'business', sessionId: 's1' }, signal)
      assert.deepEqual(stub.calls.at(-1)!.body, { ...write, scopeMode: 'business', sessionId: 's1' })
      await updateAgentLibrary('memories', 'm 1', 2, write, signal)
      assert.deepEqual(stub.calls.at(-1), { url: '/api/agent/library/memories/m%201', method: 'PUT', body: { ...write, version: 2 } })
      assert.equal((await activateAgentLibrary('memories', 'm1', 3, signal)).status, 'active')
      assert.deepEqual(stub.calls.at(-1), { url: '/api/agent/library/memories/m1/activate', method: 'POST', body: { version: 3 } })
      assert.equal((await retireAgentLibrary('memories', 'm1', 4, signal)).status, 'retired')
      assert.deepEqual(stub.calls.at(-1), { url: '/api/agent/library/memories/m1/retire', method: 'POST', body: { version: 4 } })
      const before = stub.calls.length
      await createAgentLibrary('skills', write, { scopeMode: 'workspace' }, signal)
      assert.equal(stub.calls.at(-1)!.url, '/api/agent/library/skills'); assert.equal(stub.calls.length, before + 1)
    } finally { stub.restore() }
  })

  it('refuses a business-scoped skill before any request and rejects a malformed answer', async () => {
    const stub = stubFetch(() => Response.json({ items: [{ ...lib(), scope: undefined }] }))
    try {
      const signal = new AbortController().signal
      await assert.rejects(() => createAgentLibrary('skills', { title: 'T', summary: '', content: 'C', source: 'S' }, { scopeMode: 'business', sessionId: 's1' }, signal))
      assert.equal(stub.calls.length, 0)
      await assert.rejects(() => fetchAgentLibrary('memories', signal), (caught: unknown) => caught instanceof ApiError && caught.kind === 'invalid')
    } finally { stub.restore() }
  })

  it('adds memoryRefs/skillRefs (id+version only) to a message only when selected and keeps older callers byte-compatible', async () => {
    const bodies: Record<string, unknown>[] = []
    const stub = stubFetch((call) => { bodies.push(call.body ?? {}); return new Response('{"type":"start","sessionId":"s1"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }) })
    try {
      const signal = new AbortController().signal
      const extra = [{ id: 'm1', version: 2, title: 'leak?' }]
      await streamAgentMessage('s1', 'q', signal, () => {}, [], [], [], extra, [{ id: 's1', version: 1 }])
      assert.deepEqual(bodies[0], { text: 'q', memoryRefs: [{ id: 'm1', version: 2 }], skillRefs: [{ id: 's1', version: 1 }] })
      await streamAgentMessage('s1', 'q', signal, () => {}, [], [], [{ id: 'k1', version: 2 }], [], [{ id: 's1', version: 1 }])
      assert.deepEqual(bodies[1], { text: 'q', knowledgeRefs: [{ id: 'k1', version: 2 }], skillRefs: [{ id: 's1', version: 1 }] })
      await streamAgentMessage('s1', 'q', signal, () => {})
      assert.deepEqual(bodies[2], { text: 'q' })
    } finally { stub.restore() }
  })
})

describe('Library V1 pure helpers', () => {
  it('builds a trimmed write body within the contract limits and never includes the scope', () => {
    assert.equal(validateLibraryDraft(emptyLibraryDraft()).write, null)
    const ok = validateLibraryDraft({ title: ' T ', summary: '', content: ' C ', source: ' S ', scopeMode: 'business' })
    assert.deepEqual(ok.write, { title: 'T', summary: '', content: 'C', source: 'S' })
    const base = { title: 't', summary: '', content: 'c', source: 's', scopeMode: '' as const }
    assert.ok(validateLibraryDraft({ ...base, content: 'x'.repeat(8000), title: 'x'.repeat(100), summary: 'x'.repeat(300), source: 'x'.repeat(300) }).write)
    assert.equal(validateLibraryDraft({ ...base, content: 'x'.repeat(8001) }).write, null)
    assert.equal(validateLibraryDraft({ ...base, title: 'x'.repeat(101) }).write, null)
    assert.equal(validateLibraryDraft({ ...base, summary: 'x'.repeat(301) }).write, null)
    assert.equal(validateLibraryDraft({ ...base, source: 'x'.repeat(301) }).write, null)
    assert.equal(validateLibraryDraft({ ...base, source: '   ' }).write, null)
    assert.equal(validateLibraryDraft({ ...base, content: '  ' }).write, null)
  })

  it('uses the 60000-character limit only for Skills and keeps memory/role validation unchanged', () => {
    const base = { title: 'Long SOP', summary: '', source: 'Manual', scopeMode: 'workspace' as const, content: '文'.repeat(60000) }
    assert.equal(libraryContentLimit('skills'), 60000)
    assert.equal(libraryContentLimit('memories'), 8000)
    assert.equal(libraryContentLimit('roles'), 8000)
    assert.equal(validateLibraryDraft(base, 'skills').write?.content, base.content)
    assert.equal(validateLibraryDraft({ ...base, content: '文'.repeat(60001) }, 'skills').write, null)
    for (const collection of ['memories', 'roles'] as const) {
      assert.ok(validateLibraryDraft({ ...base, content: '文'.repeat(8000) }, collection).write)
      assert.equal(validateLibraryDraft({ ...base, content: '文'.repeat(8001) }, collection).write, null)
    }
    const text = '全'.repeat(43000), skill = lib({ id: 'long-skill', content: text })
    assert.equal(parseLibraryList({ items: [skill] }, 'skills').items[0]!.content, text)
    const history = parseConversation({ ...conversation(), messages: [userMessage({ skills: [skill] })] })
    assert.equal(history.messages[0]!.skills![0]!.content, text)
  })

  it('the actual Skills composable saves long content without inheriting the memory limit', async () => {
    const text = '完整流程\n'.repeat(7000), fixture = libraryFor('skills', null)
    const stub = stubFetch(call => call.method === 'GET' ? Response.json({ items: [] }) : Response.json(draftEntry({ id: 'long-skill', title: 'Long SOP', content: String(call.body?.content), source: 'Manual' }), { status: 201 }))
    try {
      await fixture.state.load()
      Object.assign(fixture.state.draft, { title: 'Long SOP', summary: '', content: text, source: 'Manual', scopeMode: 'workspace' })
      await fixture.state.save()
      assert.equal(fixture.state.issues.value.length, 0)
      assert.equal(stub.calls.filter(call => call.method === 'POST').length, 1)
      assert.equal(stub.calls.at(-1)!.body!.content, text.trim())
      assert.equal(fixture.state.list.value!.items[0]!.content, text.trim())
    } finally { fixture.state.dispose(); stub.restore() }
  })

  it('management textareas display collection-specific limits without changing explicit loading', async () => {
    for (const [collection, limit] of [['skills', 60000], ['memories', 8000]] as const) {
      const fixture = libraryFor(collection, null)
      fixture.state.list.value = { items: [] }
      const html = await renderToString(createSSRApp({ render: () => h(AgentLibraryManager, { state: fixture.state, locked: false, session: null, scope: null }) }))
      assert.match(html, new RegExp('<textarea[^>]*maxlength="' + limit + '"'))
      assert.ok(html.includes('0 / ' + limit))
      fixture.state.dispose()
    }
  })

  it('selects only active, scope-compatible latest revisions: workspace entries anywhere, business entries for the exact identity', () => {
    const workspace = lib(); const business = lib({ id: 'b1', scope: identity })
    assert.equal(isLibrarySelectable(workspace, null), true, 'a workspace memory works in an ordinary conversation')
    assert.equal(isLibrarySelectable(business, null), false, 'a business memory needs a bound scope')
    assert.equal(isLibrarySelectable(business, scope), true)
    assert.equal(isLibrarySelectable(business, { ...scope, endDate: '2026-01-01' }), true, 'the cutoff is not part of the identity')
    for (const other of [{ ...scope, displayCurrency: 'GBP' as const }, { ...scope, marketId: 'UK' }, { ...scope, asin: 'B000000000' }, { ...scope, sourceAccount: 'other' }]) {
      assert.equal(isLibrarySelectable(business, other), false, JSON.stringify(other))
    }
    assert.equal(isLibrarySelectable(draftEntry(), null), false); assert.equal(isLibrarySelectable(lib({ status: 'retired' }), null), false)
    assert.equal(libraryAvailability(business, null), 'otherScope'); assert.equal(libraryAvailability(draftEntry(), null), 'draft')
    assert.equal(libraryAvailability(lib({ status: 'retired' }), null), 'retired'); assert.equal(libraryAvailability(workspace, null), 'selectable')
    assert.deepEqual(libraryScopeOf(scope), identity); assert.equal(libraryScopeOf(null), null)
  })

  it('enforces the per-collection maximum, refuses stale revisions and prunes (never refreshes) a changed selection', () => {
    const items = Array.from({ length: 7 }, (_, index) => lib({ id: `m${index}` }))
    const list = { items }
    let picked: { id: string; version: number }[] = []
    for (const item of items.slice(0, 5)) picked = toggleLibrarySelection(picked, item, list, null, 5).selected
    assert.equal(picked.length, 5)
    const sixth = toggleLibrarySelection(picked, items[5]!, list, null, 5)
    assert.equal(sixth.limited, true); assert.equal(sixth.selected.length, 5)
    assert.equal(toggleLibrarySelection(picked, items[0]!, list, null, 5).selected.length, 4, 'unchecking always works')
    assert.equal(toggleLibrarySelection([{ id: 'a', version: 1 }, { id: 'b', version: 1 }, { id: 'c', version: 1 }], items[0]!, list, null, 3).limited, true, 'skills: three')
    assert.deepEqual(toggleLibrarySelection([], lib({ version: 1 }), { items: [lib({ version: 2 })] }, null, 5).selected, [], 'an old revision cannot be selected')
    assert.deepEqual(toggleLibrarySelection([], draftEntry(), { items: [draftEntry()] }, null, 5).selected, [])
    const refs = [{ id: 'm0', version: 2 }, { id: 'm1', version: 2 }, { id: 'm2', version: 2 }]
    const changed = { items: [lib({ id: 'm0', version: 3 }), lib({ id: 'm1', status: 'retired' }), lib({ id: 'm9' })] }
    assert.deepEqual(pruneLibrarySelection(refs, changed, null), [])
    assert.deepEqual(pruneLibrarySelection(refs, null, null), [])
    assert.deepEqual(libraryRefsToSend([{ id: 'm0', version: 2 }, { id: 'm0', version: 2 }, { id: 'm1', version: 9 }]), [{ id: 'm0', version: 2 }, { id: 'm1', version: 9 }], 'refs are sent as selected, not silently replaced')
  })

  it('filters a loaded list locally by text, status and scope kind', () => {
    const items = [lib({ title: 'Alpha rule', summary: '' }), lib({ id: 'b', title: 'Beta', content: 'discount ceiling', scope: identity }), draftEntry({ id: 'c', title: 'Gamma', source: 'Q4 plan' })]
    assert.equal(filterLibraryItems(items, emptyLibraryFilter()).length, 3)
    assert.deepEqual(filterLibraryItems(items, { ...emptyLibraryFilter(), query: ' DISCOUNT ' }).map((item) => item.id), ['b'])
    assert.deepEqual(filterLibraryItems(items, { ...emptyLibraryFilter(), query: 'q4' }).map((item) => item.id), ['c'])
    assert.deepEqual(filterLibraryItems(items, { ...emptyLibraryFilter(), status: 'draft' }).map((item) => item.id), ['c'])
    assert.deepEqual(filterLibraryItems(items, { ...emptyLibraryFilter(), scopeMode: 'business' }).map((item) => item.id), ['b'])
    assert.deepEqual(filterLibraryItems(items, { ...emptyLibraryFilter(), scopeMode: 'workspace' }).map((item) => item.id), ['m1', 'c'])
  })

  it('maps every contract error code to clear text, flags reload/unknown outcomes and leaves ordinary send errors untouched', () => {
    const http = (code: string, status: number) => new ApiError('http', `HTTP ${status}`, status, code, code, 'detail')
    const codes: [string, number][] = [['libraryNotFound', 404], ['libraryVersionConflict', 409], ['libraryStateConflict', 409], ['libraryLimit', 409], ['libraryScopeRequired', 409], ['librarySelectionInvalid', 409], ['invalidInput', 400]]
    const texts = new Set<string>()
    for (const [code, status] of codes) {
      const described = describeLibraryError(http(code, status), 'agent.library.err.mutate', true)
      assert.notEqual(described.message, ''); assert.equal(described.reload, status !== 400, code); texts.add(described.message)
    }
    assert.equal(texts.size, codes.length, 'every code has its own text')
    assert.equal(describeLibraryError(new ApiError('timeout', 'x'), 'agent.library.err.mutate', true).reload, true, 'a timed-out write has an unknown outcome')
    assert.equal(describeLibraryError(new ApiError('timeout', 'x'), 'agent.library.err.load', false).reload, false)
    assert.equal(describeLibraryError(new ApiError('http', 'HTTP 409', 409, 'weird', 'weird', null), 'agent.library.err.mutate', true).reload, true)
    assert.notEqual(describeLibrarySendError(http('librarySelectionInvalid', 409)), null)
    assert.notEqual(describeLibrarySendError(http('libraryNotFound', 404)), null)
    assert.equal(describeLibrarySendError(http('sessionBusy', 409)), null)
    assert.equal(describeLibrarySendError(new ApiError('network', 'x')), null)
    assert.equal(isLibrarySelectionRejected(http('librarySelectionInvalid', 409)), true); assert.equal(isLibrarySelectionRejected(http('knowledgeSelectionInvalid', 409)), false)
  })

  it('has identical zh-CN and en dictionaries for every library string and matching memory/skill key families', () => {
    const own = (dictionary: Record<string, string>): string[] => Object.keys(dictionary).filter((key) => /^agent\.(library|memory|skill|status|nav|knowledge)\./.test(key)).sort()
    assert.deepEqual(own(zh), own(en)); assert.ok(own(en).length > 150)
    const suffixes = (family: string): string[] => Object.keys(en).filter((key) => key.startsWith(`agent.${family}.`)).map((key) => key.slice(`agent.${family}.`.length)).filter((key) => !key.startsWith('scope') && !key.startsWith('compaction')).sort()
    assert.deepEqual(suffixes('memory'), suffixes('skill'), 'the shared management component composes keys per family')
    assert.deepEqual([zh['agent.memory.activate'], zh['agent.memory.retire'], zh['agent.skill.activate'], zh['agent.skill.retire']], ['确认', '使其失效', '启用', '停用'])
    assert.deepEqual([en['agent.memory.activate'], en['agent.memory.retire'], en['agent.skill.activate'], en['agent.skill.retire']], ['Confirm', 'Invalidate', 'Enable', 'Disable'])
    for (const code of ['definition', 'method', 'case']) { assert.ok(zh[`agent.knowledge.kind.${code}` as keyof typeof zh]); assert.ok(en[`agent.knowledge.kind.${code}` as keyof typeof en]) }
  })
})

describe('Library V1 composable lifecycle (explicit, scope-aware, epoch-safe)', () => {
  it('never fetches on construction, view change or conversation switch; Load reads only the workspace list and selects nothing', async () => {
    const stub = stubFetch(() => Response.json({ items: [lib(), lib({ id: 'b1', scope: identity })] }))
    try {
      const { state, current } = libraryFor('memories', null, null)
      current.value = conversation('s2', null)
      state.resetSelection()
      assert.equal(stub.calls.length, 0)
      await state.load()
      assert.deepEqual(stub.calls.map((call) => `${call.method} ${call.url}`), ['GET /api/agent/library/memories'], 'no session is created or required')
      assert.equal(state.list.value!.items.length, 2); assert.deepEqual(state.selected.value, [])
      assert.deepEqual(state.selectable.value.map((item) => item.id), ['m1'], 'an ordinary conversation is only offered workspace-wide entries')
      const locked = libraryFor('skills'); locked.locked.value = true
      await locked.state.load(); assert.equal(stub.calls.length, 1, 'a locked panel makes no request')
    } finally { stub.restore() }
  })

  it('captures a first-send selection before any session exists, keeps it through a pre-start failure and consumes it only on accept', async () => {
    const stub = stubFetch(() => Response.json({ items: [lib(), lib({ id: 'b1', scope: identity })] }))
    try {
      const { state, scopeRef } = libraryFor('memories', null, null)
      await state.load()
      state.toggle(state.list.value!.items[0]!)
      state.toggle(state.list.value!.items[1]!); assert.deepEqual(state.selected.value, [{ id: 'm1', version: 2 }], 'a business memory cannot be picked without a bound scope')
      const refs = state.capture()
      assert.deepEqual(refs, [{ id: 'm1', version: 2 }]); assert.equal(state.pendingEntries.value[0]!.title, 'Pricing note')
      state.finish(); assert.deepEqual(state.selected.value, [{ id: 'm1', version: 2 }], 'a failure before the run started retains the selection')
      state.rejectedBySend('rejected'); assert.equal(state.needsReload.value, true); assert.deepEqual(state.selected.value, [{ id: 'm1', version: 2 }])
      state.capture(); state.accepted(); assert.deepEqual(state.selected.value, []); assert.equal(state.pendingEntries.value.length, 1)
      state.finish(); assert.equal(state.pendingEntries.value.length, 0)
      scopeRef.value = scope
      state.toggle(state.list.value!.items[1]!); assert.deepEqual(state.selected.value, [{ id: 'b1', version: 2 }], 'the exact bound scope can select it')
      state.resetSelection(); assert.deepEqual(state.selected.value, []); assert.equal(state.list.value!.items.length, 2, 'only the selection is reset, never the loaded list')
    } finally { stub.restore() }
  })

  it('limits skills to three and memories to five selections without replacing earlier ones', async () => {
    const stub = stubFetch(() => Response.json({ items: Array.from({ length: 6 }, (_, index) => lib({ id: `x${index}` })) }))
    try {
      for (const [collection, max] of [['memories', 5], ['skills', 3]] as const) {
        const { state } = libraryFor(collection, null, null)
        await state.load()
        for (const item of state.list.value!.items) state.toggle(item)
        assert.equal(state.selected.value.length, max, collection); assert.notEqual(state.error.value, '', 'the limit is announced')
        assert.deepEqual(state.selected.value.map((ref) => ref.id), Array.from({ length: max }, (_, index) => `x${index}`))
      }
    } finally { stub.restore() }
  })

  it('creates a workspace memory only after an explicit scope choice, as a draft that is neither confirmed nor selected', async () => {
    let received: Record<string, unknown> | null = null
    const stub = stubFetch((call) => {
      if (call.method === 'GET') return Response.json({ items: [lib()] })
      received = call.body
      return Response.json(draftEntry({ id: 'm9', title: 'Fresh' }), { status: 201 })
    })
    try {
      const { state } = libraryFor('memories', null, null)
      await state.load()
      Object.assign(state.draft, { title: ' Fresh ', summary: '', content: 'c', source: 's' })
      await state.save()
      assert.equal(stub.calls.length, 1, 'no scope choice => no request'); assert.equal(state.issues.value.length, 1)
      state.draft.scopeMode = 'business'
      await state.save()
      assert.equal(stub.calls.length, 1, 'a business memory without a saved bound conversation cannot be created'); assert.ok(state.issues.value.length >= 1)
      state.draft.scopeMode = 'workspace'
      await state.save()
      assert.deepEqual(received, { title: 'Fresh', summary: '', content: 'c', source: 's', scopeMode: 'workspace' })
      const created = state.list.value!.items.find((item) => item.id === 'm9')!
      assert.equal(created.status, 'draft'); assert.equal(created.scope, null); assert.deepEqual(state.selected.value, [])
      assert.equal(state.draft.title, '', 'form reset after success'); assert.equal(state.mutating.value, false)
    } finally { stub.restore() }
  })

  it('creates a business memory from the existing idle bound conversation (session id sent, scope taken from it) and checks the answer’s scope', async () => {
    let answerScope: LibraryScope = identity
    const stub = stubFetch((call) => {
      if (call.method === 'GET') return Response.json({ items: [] })
      return Response.json(draftEntry({ id: 'b9', scope: answerScope }), { status: 201 })
    })
    try {
      const { state, current } = libraryFor('memories')
      assert.deepEqual(state.businessTarget.value, { sessionId: 's1', scope: identity })
      await state.load()
      Object.assign(state.draft, { title: 'Biz', content: 'c', source: 's', scopeMode: 'business' })
      await state.save()
      assert.deepEqual(stub.calls.at(-1)!.body, { title: 'Biz', summary: '', content: 'c', source: 's', scopeMode: 'business', sessionId: 's1' })
      assert.equal(state.list.value!.items[0]!.scope!.marketId, 'DE')
      // a different scope in the answer than the one the conversation carries is a protocol error: never shown
      answerScope = { ...identity, displayCurrency: 'GBP' }
      Object.assign(state.draft, { title: 'Biz2', content: 'c', source: 's', scopeMode: 'business' })
      await state.save()
      assert.equal(state.list.value!.items.length, 1); assert.equal(state.needsReload.value, true)
      current.value = conversation('s1', scope, { state: 'running' })
      assert.equal(state.businessTarget.value, null, 'a running conversation is not a target')
      current.value = conversation('s1', null)
      assert.equal(state.businessTarget.value, null, 'an unbound conversation is not a target')
    } finally { stub.restore() }
  })

  it('never offers a business scope for skills: they are always created workspace-wide', async () => {
    const stub = stubFetch((call) => (call.method === 'GET' ? Response.json({ items: [] }) : Response.json(draftEntry({ id: 's9' }), { status: 201 })))
    try {
      const { state } = libraryFor('skills')
      await state.load()
      Object.assign(state.draft, { title: 'Skill', content: 'c', source: 's' })
      await state.save()
      assert.equal(stub.calls.at(-1)!.url, '/api/agent/library/skills')
      assert.deepEqual(stub.calls.at(-1)!.body, { title: 'Skill', summary: '', content: 'c', source: 's', scopeMode: 'workspace' })
      assert.equal(state.list.value!.items[0]!.scope, null)
    } finally { stub.restore() }
  })

  it('edits, activates and retires with one explicit request each, invalidates the selected revision and never auto-selects', async () => {
    const stub = stubFetch((call) => {
      if (call.method === 'GET') return Response.json({ items: [lib(), draftEntry({ id: 'd1', title: 'Draft one' })] })
      if (call.method === 'PUT') return Response.json(draftEntry({ id: 'm1', version: 3, title: 'Pricing note v3' }))
      if (call.url.endsWith('/d1/activate')) return Response.json(lib({ id: 'd1', version: 2, title: 'Draft one' }))
      if (call.url.endsWith('/m1/retire')) return Response.json(lib({ id: 'm1', version: 4, status: 'retired' }))
      throw new Error(`unexpected ${call.method} ${call.url}`)
    })
    try {
      const { state } = libraryFor('memories', null, null)
      await state.load()
      state.toggle(state.list.value!.items[0]!)
      assert.deepEqual(state.selected.value, [{ id: 'm1', version: 2 }])
      state.startEdit(state.list.value!.items[0]!)
      state.draft.title = 'Pricing note v3'
      await state.save()
      const put = stub.calls.at(-1)!
      assert.equal(put.method, 'PUT'); assert.equal(put.url, '/api/agent/library/memories/m1'); assert.equal(put.body!.version, 2); assert.equal('scope' in put.body!, false); assert.equal('scopeMode' in put.body!, false)
      assert.equal(state.list.value!.items[0]!.status, 'draft'); assert.equal(state.list.value!.items[0]!.version, 3)
      assert.deepEqual(state.selected.value, [], 'the old v2 selection is invalid and v3 is not selected for you'); assert.equal(state.editing.value, null)
      await state.activate(state.list.value!.items.find((item) => item.id === 'd1')!)
      assert.deepEqual(stub.calls.at(-1)!.body, { version: 1 }); assert.equal(state.list.value!.items.find((item) => item.id === 'd1')!.status, 'active')
      assert.deepEqual(state.selected.value, [], 'a freshly activated entry is never auto-selected')
      const before = stub.calls.length
      await state.activate(state.list.value!.items.find((item) => item.id === 'd1')!)
      await state.retire(lib({ status: 'retired' }))
      assert.equal(stub.calls.length, before, 'activate needs a draft and retire needs a non-retired entry: no request otherwise')
      await state.retire(state.list.value!.items.find((item) => item.id === 'm1')!)
      assert.equal(stub.calls.at(-1)!.url, '/api/agent/library/memories/m1/retire'); assert.deepEqual(stub.calls.at(-1)!.body, { version: 3 })
      assert.equal(state.list.value!.items[0]!.status, 'retired')
      assert.equal(stub.calls.filter((call) => call.method !== 'GET').length, 3)
    } finally { stub.restore() }
  })

  it('shows a 409 clearly, asks for an explicit reload, never retries and never overwrites the list', async () => {
    const stub = stubFetch((call) => (call.method === 'GET' ? Response.json({ items: [draftEntry()] }) : problem(409, 'libraryVersionConflict')))
    try {
      const { state } = libraryFor('skills')
      await state.load()
      const before = state.list.value
      await state.activate(before!.items[0]!)
      assert.equal(stub.calls.filter((call) => call.method === 'POST').length, 1, 'no automatic retry')
      assert.equal(state.needsReload.value, true); assert.equal(state.error.value, zh['agent.library.err.versionConflict'])
      assert.equal(state.list.value, before, 'the list is unchanged until an explicit reload'); assert.equal(state.mutating.value, false)
    } finally { stub.restore() }
  })

  it('reports a timed-out or malformed mutation as unconfirmed with a reload request instead of guessing', async () => {
    const stub = stubFetch((call) => (call.method === 'GET' ? Response.json({ items: [draftEntry()] }) : Response.json({ nonsense: true })))
    try {
      const { state } = libraryFor('memories', null, null)
      await state.load()
      await state.activate(state.list.value!.items[0]!)
      assert.equal(state.error.value, zh['agent.library.err.unknownOutcome']); assert.equal(state.needsReload.value, true)
      assert.equal(state.list.value!.items[0]!.status, 'draft')
    } finally { stub.restore() }
  })

  it('refuses a second action while one is pending and discards a late answer after dispose (aborting the request)', async () => {
    const resolvers: ((response: Response) => void)[] = []
    const signals: (AbortSignal | undefined)[] = []
    const stub = stubFetch((call) => (call.method === 'GET' ? Response.json({ items: [draftEntry()] }) : new Promise<Response>((resolve) => { resolvers.push(resolve) })))
    const original = globalThis.fetch
    globalThis.fetch = ((url: RequestInfo | URL, init?: RequestInit) => { signals.push(init?.signal ?? undefined); return original(url, init) }) as typeof fetch
    try {
      const { state } = libraryFor('memories', null, null)
      await state.load()
      const activating = state.activate(state.list.value!.items[0]!)
      await tick()
      assert.equal(state.mutating.value, true); assert.equal(resolvers.length, 1)
      await state.retire(state.list.value!.items[0]!); await state.load(); state.startEdit(state.list.value!.items[0]!)
      assert.equal(stub.calls.length, 2, 'single flight: no second mutation, reload or edit while pending'); assert.equal(state.editing.value, null)
      state.dispose()
      assert.equal(state.mutating.value, false); assert.equal(signals.at(-1)!.aborted, true)
      resolvers[0]!(Response.json(lib({ version: 2 })))
      await activating
      assert.equal(state.list.value!.items[0]!.status, 'draft', 'a late answer is discarded'); assert.equal(state.error.value, '')
    } finally { stub.restore() }
  })

  it('ignores a late list answer after dispose', async () => {
    const resolvers: ((response: Response) => void)[] = []
    const stub = stubFetch(() => new Promise<Response>((resolve) => { resolvers.push(resolve) }))
    try {
      const { state } = libraryFor('skills')
      const loading = state.load()
      await tick()
      assert.equal(state.loading.value, true)
      state.dispose()
      resolvers[0]!(Response.json({ items: [lib()] }))
      await loading
      assert.equal(state.list.value, null); assert.equal(state.loading.value, false)
    } finally { stub.restore() }
  })

  it('on reload keeps only exact active selections and preserves stale local edits and their original revision visibly', async () => {
    let library = [lib(), lib({ id: 'm2' })]
    const stub = stubFetch(() => Response.json({ items: library }))
    try {
      const { state } = libraryFor('memories', null, null)
      await state.load()
      for (const item of state.list.value!.items) state.toggle(item)
      state.startEdit(state.list.value!.items[0]!)
      state.draft.title = 'my unsaved edit'
      library = [lib({ version: 3 }), lib({ id: 'm2' })]
      await state.load()
      assert.deepEqual(state.selected.value, [{ id: 'm2', version: 2 }], 'a newer revision is never silently substituted')
      assert.deepEqual(state.editing.value,{id:'m1',version:2});assert.equal(state.draft.title,'my unsaved edit');assert.equal(state.needsReload.value,true);assert.match(state.error.value,/本地编辑和原基准版本已保留/)
      assert.equal(state.notice.value, zh['agent.library.notice.pruned'].replace('{n}', '1'), 'the user is told one selection was removed')
    } finally { stub.restore() }
  })

  it('keeps an unsaved form and the loaded list across a conversation change (only the selection is reset)', async () => {
    const stub = stubFetch(() => Response.json({ items: [lib()] }))
    try {
      const { state, current } = libraryFor('memories')
      await state.load()
      state.toggle(state.list.value!.items[0]!)
      Object.assign(state.draft, { title: 'half written', content: 'draft body', scopeMode: 'workspace' })
      current.value = conversation('s2', null)
      state.resetSelection()
      assert.deepEqual(state.selected.value, []); assert.equal(state.draft.title, 'half written'); assert.equal(state.dirty.value, true)
      assert.equal(state.list.value!.items.length, 1); assert.equal(stub.calls.length, 1)
      state.cancelEdit()
      assert.equal(state.draft.title, '', 'an explicit cancel clears the form')
    } finally { stub.restore() }
  })

  it('does not let a business memory drafted for conversation A be saved under B: the scope choice is cleared (text kept) until explicitly chosen again', async () => {
    const scopeB: BusinessScope = { ...scope, asin: 'B000000000' }
    const stub = stubFetch((call) => (call.method === 'GET' ? Response.json({ items: [lib({ id: 'b1', scope: identity })] }) : Response.json(draftEntry({ id: 'b9', scope: { ...identity, asin: 'B000000000' } }), { status: 201 })))
    try {
      const { state, current, scopeRef } = libraryFor('memories')
      await state.load()
      Object.assign(state.draft, { title: 'For A', summary: 's', content: 'body for A', source: 'src', scopeMode: 'business' })
      // actual conversation + scope change A -> B (what the chat view does through resetContext)
      current.value = conversation('s2', scopeB); scopeRef.value = scopeB
      state.resetSelection()
      assert.equal(state.draft.scopeMode, '', 'the scope choice is cleared'); assert.equal(state.notice.value, zh['agent.memory.scopeReselect'])
      assert.deepEqual([state.draft.title, state.draft.summary, state.draft.content, state.draft.source], ['For A', 's', 'body for A', 'src'], 'the typed text is preserved')
      const before = stub.calls.length
      await state.save()
      assert.equal(stub.calls.length, before, 'no save request until the target is chosen again'); assert.deepEqual(state.issues.value, [zh['agent.library.err.scopeChoice']])
      state.draft.scopeMode = 'business'
      await state.save()
      assert.deepEqual(stub.calls.at(-1)!.body, { title: 'For A', summary: 's', content: 'body for A', source: 'src', scopeMode: 'business', sessionId: 's2' }, 'only the explicit reselection saves, for B')
      // a workspace choice and an existing-record edit (immutable scope) are left alone
      Object.assign(state.draft, { title: 'W', content: 'c', source: 's', scopeMode: 'workspace' })
      state.resetSelection(); assert.equal(state.draft.scopeMode, 'workspace')
      state.cancelEdit(); state.startEdit(state.list.value!.items.find((item) => item.id === 'b1')!)
      assert.equal(state.draft.scopeMode, 'business'); state.notice.value = ''
      state.resetSelection(); assert.equal(state.draft.scopeMode, 'business'); assert.notEqual(state.editing.value, null); assert.equal(state.notice.value, '')
      // skills have no scope choice at all
      const skills = libraryFor('skills'); skills.state.draft.title = 'kept'
      skills.state.resetSelection(); assert.equal(skills.state.notice.value, ''); assert.equal(skills.state.draft.title, 'kept')
    } finally { stub.restore() }
  })

  it('maps the existing 409 sessionBusy contract code to its own translated library text with an explicit reload', () => {
    const busy = describeLibraryError(new ApiError('http', 'HTTP 409', 409, 'sessionBusy', 'sessionBusy', 'detail'), 'agent.library.err.mutate', true)
    assert.equal(busy.message, zh['agent.library.err.sessionBusy']); assert.equal(busy.reload, true)
    assert.notEqual(zh['agent.library.err.sessionBusy'], zh['agent.library.err.conflictGeneric']); assert.ok(en['agent.library.err.sessionBusy'].length > 0)
  })
})

describe('Library V1 rendering (no background requests, honest states)', () => {
  it('renders the memory view with the lossy session summary kept apart from manual memories and an honest no-conversation state', async () => {
    const stub = stubFetch(() => { throw new Error('unexpected request') })
    try {
      const withSession = conversation('s1', scope, { compaction: { count: 2, lastAt: '2026-11-06T10:00:00Z', tokensBefore: 12345 } })
      const bound = libraryFor('memories', withSession)
      const html = await renderToString(createSSRApp({ render: () => h(AgentLibraryManager, { state: bound.state, locked: false, session: withSession, scope }) }))
      assert.ok(html.includes('data-agent="memory-view"')); assert.ok(html.includes('memory-compaction')); assert.ok(html.includes('12,345'))
      assert.ok(html.includes(zh['agent.memory.compaction.title'])); assert.ok(html.includes(zh['agent.memory.compaction.note']))
      assert.ok(html.includes('memory-not-loaded') && html.includes('memory-manage-load'), 'explicit Load, nothing loaded yet')
      assert.ok(!html.includes('memory-form'), 'no editor before the list is loaded'); assert.ok(!html.includes('memory-item'))
      const none = libraryFor('memories', null, null)
      const empty = await renderToString(createSSRApp({ render: () => h(AgentLibraryManager, { state: none.state, locked: false, session: null, scope: null }) }))
      assert.ok(empty.includes('memory-compaction-none')); assert.ok(empty.includes(zh['agent.memory.compaction.noSession']))
      assert.equal(stub.calls.length, 0, 'rendering performs no request')
    } finally { stub.restore() }
  })

  it('renders list, filter, explicit scope choice and the honest unavailable business option once loaded', async () => {
    const stub = stubFetch(() => Response.json({ items: [lib(), lib({ id: 'b1', title: 'Biz memory', scope: identity }), draftEntry({ id: 'd1', title: 'Draft memory' })] }))
    try {
      const noSession = libraryFor('memories', null, null)
      await noSession.state.load()
      const html = await renderToString(createSSRApp({ render: () => h(AgentLibraryManager, { state: noSession.state, locked: false, session: null, scope: null }) }))
      assert.equal(html.split('data-agent="memory-item"').length - 1, 3, 'the management list shows every latest revision, all scopes and statuses')
      for (const marker of ['memory-form', 'memory-scope-choice', 'memory-business-unavailable']) assert.ok(html.includes(marker), marker)
      assert.ok(html.includes('筛选条目')&&!html.includes('data-agent="memory-filter"'),'filters are explicitly closed');assert.ok(html.includes('data-agent="memory-pane-form"'),'draft actions are available on the explicit editor pane')
      assert.ok(html.includes(zh['agent.memory.scopeNoSession'])); assert.ok(html.includes('Biz memory'))
      const bound = libraryFor('memories')
      await bound.state.load()
      const withScope = await renderToString(createSSRApp({ render: () => h(AgentLibraryManager, { state: bound.state, locked: false, session: bound.current.value, scope }) }))
      assert.ok(!withScope.includes('memory-business-unavailable')); assert.ok(withScope.includes('acct · DE · B012345678 · EUR'))
    } finally { stub.restore() }
  })

  it('renders skills as text-only workspace procedures without any scope choice', async () => {
    const stub = stubFetch(() => Response.json({ items: [lib({ id: 's1', title: 'Triage steps' })] }))
    try {
      const { state } = libraryFor('skills')
      const before = await renderToString(createSSRApp({ render: () => h(AgentLibraryManager, { state, locked: false, session: null, scope: null }) }))
      assert.ok(before.includes('skill-not-loaded')); assert.ok(!before.includes('memory-compaction'), 'no compaction block in the skills view')
      await state.load()
      const html = await renderToString(createSSRApp({ render: () => h(AgentLibraryManager, { state, locked: false, session: null, scope: null }) }))
      assert.ok(html.includes('data-agent="skill-view"') && html.includes('skill-item') && html.includes('skill-form'))
      assert.ok(!html.includes('memory-scope-choice')); assert.ok(html.includes(zh['agent.skill.scopeFixed'])); assert.ok(html.includes(zh['agent.skill.boundary']))
    } finally { stub.restore() }
  })

  it('offers only active, compatible entries in the compact selector, with counts and management links, and never fetches on render', async () => {
    const stub = stubFetch((call) => Response.json({ items: call.url.endsWith('/memories')
      ? [lib(), lib({ id: 'b1', title: 'Biz memory', scope: identity }), lib({ id: 'o1', title: 'Other scope', scope: { ...identity, displayCurrency: 'GBP' } }), draftEntry({ id: 'd1', title: 'Draft memory' })]
      : [lib({ id: 's1', title: 'Triage steps' }), lib({ id: 's2', title: 'Old skill', status: 'retired' })] }))
    try {
      const memories = libraryFor('memories'); const skills = libraryFor('skills')
      const idle = await renderToString(createSSRApp({ render: () => h(AgentLibrarySelector, { memories: memories.state, skills: skills.state, locked: false, scope }) }))
      assert.equal(stub.calls.length, 0); assert.ok(idle.includes('memory-load') && idle.includes('skill-load') && idle.includes('memory-manage') && idle.includes('skill-manage'))
      assert.ok(!idle.includes('memory-pick'))
      await memories.state.load(); await skills.state.load()
      memories.state.toggle(memories.state.list.value!.items[0]!)
      const html = await renderToString(createSSRApp({ render: () => h(AgentLibrarySelector, { memories: memories.state, skills: skills.state, locked: false, scope }) }))
      assert.equal(html.split('data-agent="memory-pick"').length - 1, 2, 'workspace + exact-scope memory only'); assert.equal(html.split('data-agent="skill-pick"').length - 1, 1)
      assert.ok(html.includes('Biz memory') && !html.includes('Other scope') && !html.includes('Draft memory') && !html.includes('Old skill'))
      assert.ok(html.includes('memory-selected-count') && html.includes('memory-hidden') && html.includes('skill-hidden'))
      const ordinary = await renderToString(createSSRApp({ render: () => h(AgentLibrarySelector, { memories: memories.state, skills: skills.state, locked: false, scope: null }) }))
      assert.ok(ordinary.includes(zh['agent.library.scopeNoteNone']))
    } finally { stub.restore() }
  })

  it('renders immutable snapshots with version, scope and source in an expandable block, and nothing when there are none', async () => {
    const html = await renderToString(createSSRApp({ render: () => h(AgentLibrarySnapshots, { entries: [lib({ version: 2, scope: identity, content: 'Exact body at send time' })], kind: 'memory' }) }))
    assert.ok(html.includes('memory-snapshot') && html.includes('v2') && html.includes('Own note') && html.includes('<details') && html.includes('Exact body at send time'))
    assert.ok(html.includes('acct · DE · B012345678 · EUR'))
    const skill = await renderToString(createSSRApp({ render: () => h(AgentLibrarySnapshots, { entries: [lib({ id: 's1' })], kind: 'skill' }) }))
    assert.ok(skill.includes('skill-history') && skill.includes(zh['agent.skill.sent']))
    const none = await renderToString(createSSRApp({ render: () => h(AgentLibrarySnapshots, { entries: [], kind: 'memory' }) }))
    assert.ok(!none.includes('memory-snapshot'))
  })
})

describe('Library V1 chat wiring (source evidence for the pieces a unit test cannot mount)', () => {
  const sources = import.meta.glob(['../src/views/agent/AgentChatView.vue', '../src/router/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const chat = sources['../src/views/agent/AgentChatView.vue']!.replace(/\r\n/g, '\n')

  it('captures the library selection before the session is created and passes it through the existing send', () => {
    const send = chat.slice(chat.indexOf('async function send()'), chat.indexOf('async function stop()'))
    assert.ok(send.indexOf('memories.capture()') > 0 && send.indexOf('skills.capture()') > 0)
    assert.ok(send.indexOf('memories.capture()') < send.indexOf('createAgentSession('), 'captured before any session creation')
    assert.match(send, /startRootRun\(sid, \{[^\n]*knowledgeRefs, memoryRefs, skillRefs, roleRef, analysisMethodId, analysisMethodVersion, runtime: runtimeSnapshot/)
    assert.match(chat, /function acceptAttachments\(\)[\s\S]*?memories\.accepted\(\)[\s\S]*?skills\.accepted\(\)/, 'cleared only at the accepted start')
    assert.doesNotMatch(send.slice(send.indexOf('} catch (caught)')), /memories\.accepted|skills\.accepted/, 'a pre-start failure retains the selection')
  })

  it('resets selections on an actual conversation or scope change, not on a view change, and keeps the chat mounted', () => {
    assert.match(chat, /function resetContext\(\)[\s\S]*?memories\.resetSelection\(\)[\s\S]*?skills\.resetSelection\(\)/)
    assert.match(chat, /async function writeScope[\s\S]*?memories\.resetSelection\(\)[\s\S]*?memories\.resetSelection\(\)/)
    const open = chat.slice(chat.indexOf('function openView('), chat.indexOf('function bindScopeFromView'))
    assert.doesNotMatch(open, /resetSelection|reset\(|resetContext|abortRun|session\.value =|newConversation/)
    assert.match(chat, /<section v-show="!managing" id="agent-main"/); assert.match(chat, /<aside v-if="inspectorShown" id="agent-inspector" v-show="!managing"/)
    assert.doesNotMatch(chat, /<main v-if=/, 'the chat column is hidden, never unmounted')
    assert.doesNotMatch(chat.slice(chat.indexOf('<nav class="agc-nav"'), chat.indexOf('</nav>', chat.indexOf('<nav class="agc-nav"'))), /router-link|router\.push/, 'sections are not routes')
    assert.deepEqual([...(sources['../src/router/index.ts']!.match(/name: 'agent-[a-z]+'/g) ?? [])].sort(), ["name: 'agent-chat'", "name: 'agent-settings'"], 'no new routes')
  })

  it('does not load anything when the page mounts', () => {
    const mounted = chat.slice(chat.indexOf('onMounted(async'), chat.indexOf('onBeforeUnmount'))
    assert.doesNotMatch(mounted, /memories\.|skills\.|knowledge\./)
  })
})
