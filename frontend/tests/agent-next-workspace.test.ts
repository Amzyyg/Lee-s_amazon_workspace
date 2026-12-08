// Workspace Next (docs/agent/WORKSPACE-NEXT-CONTRACT.md): strict parsers, the stream reducer additions, pure presentation helpers,
// the persistent-switch / knowledge-base composables and the real chat wiring (rerun / feedback / archive / master switches).
// Offline evidence only: stubbed fetch, a plain-object component host and SYNTHETIC values. No browser, network, model, provider or
// business API. Passing proves wiring and state transitions, not the visual layout, real indexing quality or service activation.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { parseConversation, parseStreamFrame, saveAgentMessageFeedback, archiveAgentSession, streamAgentMessage } from '../src/api/agent'
import { parseContextBreakdown, parseExecution, parseKnowledgeBaseView, parseKnowledgeSearch, parseWorkspaceView, saveEmbeddingConfig, searchKnowledgeBase, startKnowledgeReindex } from '../src/api/agentWorkspace'
import AgentChatView from '../src/views/agent/AgentChatView.vue'
import { applyStreamFrame, emptyStream } from '../src/views/agent/agentModel'
import { breakdownBars, focusAssistant, gateRefs, HUB_OF, isNumericCell, navCounts, rateText, rerunTarget } from '../src/views/agent/agentNextModel'
import { formatElapsed, nt } from '../src/views/agent/agentNextText'
import { documentIssue, KB_POLL_MS, useAgentKnowledgeBase } from '../src/views/agent/useAgentKnowledgeBase'
import { useAgentWorkspace } from '../src/views/agent/useAgentWorkspace'
import type { Message } from '../src/types/agent'
import { executionSample, knowledgeBaseSample, workspaceViewSample } from './agent-next-sample'
import { rootRunSample, rootRunEvents } from './agent-root-run-fixture'
import { nativeHostGlobals, nativeHostNode } from './agent-native-host'
const captureHostError=nativeHostGlobals()

const sources = import.meta.glob(['../src/views/agent/*.vue', '../src/views/agent/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const src = (name: string): string => {
  const value = sources[`../src/views/agent/${name}`]
  assert.ok(value !== undefined, name)
  return value.replace(/\r\n/g, '\n')
}

interface Call { url: string; method: string; body: Record<string, unknown> | null }
function stubFetch(handler: (call: Call) => Response | Promise<Response>): { calls: Call[]; restore: () => void } {
  const original = globalThis.fetch
  const calls: Call[] = []
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = { url: String(url).replace('/api/agent', ''), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null }
    calls.push(call)
    return handler(call)
  }) as typeof fetch
  return { calls, restore: () => { globalThis.fetch = original } }
}
const signal = (): AbortSignal => new AbortController().signal
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

// ---------------------------------------------------------------- strict parsers
describe('Workspace Next parsers (strict when present, optional for old records)', () => {
  it('parses the workspace summary and rejects drift instead of filling it', () => {
    const view = parseWorkspaceView(workspaceViewSample())
    assert.equal(view.preferences.knowledgeEnabled, false)
    assert.equal(view.counts.mcp.runtimeEnabled, false)
    assert.equal(view.metrics.successRate, 0.75)
    const bad = workspaceViewSample() as { counts: { mcp: Record<string, unknown>; models: Record<string, unknown> }; metrics: Record<string, unknown> }
    bad.counts.mcp.runtimeEnabled = true
    assert.throws(() => parseWorkspaceView(bad), 'MCP runtime is never reported as enabled')
    const over = workspaceViewSample() as { counts: { models: Record<string, unknown> } }
    over.counts.models = { enabled: 4, total: 3 }
    assert.throws(() => parseWorkspaceView(over))
    const rate = workspaceViewSample() as { metrics: Record<string, unknown> }
    rate.metrics.successRate = 1.2
    assert.throws(() => parseWorkspaceView(rate))
  })

  it('attaches execution / feedback / replyTo only to assistant messages and keeps older messages exactly as they were', () => {
    const base = { id: 's1', title: 'T', selection: { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' }, state: 'idle', createdAt: '2026-11-12T00:00:00Z', updatedAt: '2026-11-12T00:00:00Z', lastError: null, businessScope: null, compaction: { count: 0, lastAt: null, tokensBefore: null }, evidence: [] }
    const conversation = parseConversation({
      ...base,
      messages: [
        { id: 'u1', role: 'user', text: 'Q', thinking: '', timestamp: '2026-11-12T00:00:00Z', rerunOf: 'u0' },
        { id: 'a1', role: 'assistant', text: 'A', thinking: '', timestamp: '2026-11-12T00:00:04Z', replyTo: 'u1', execution: executionSample(), feedback: { rating: 'helpful', note: 'ok', updatedAt: '2026-11-12T00:01:00Z' } },
        { id: 'a0', role: 'assistant', text: 'old', thinking: '', timestamp: '2026-11-11T00:00:00Z' },
      ],
    })
    const [user, reply, old] = conversation.messages as [Message, Message, Message]
    assert.equal(user.rerunOf, 'u0')
    assert.equal(reply.replyTo, 'u1')
    assert.equal(reply.execution?.elapsedMs, 4200)
    assert.equal(reply.feedback?.rating, 'helpful')
    assert.equal('execution' in old, false, 'an older reply has no invented execution record')
    assert.throws(() => parseConversation({ ...base, messages: [{ id: 'u1', role: 'user', text: 'Q', thinking: '', timestamp: 't', execution: executionSample() }] }))
    assert.throws(() => parseExecution(executionSample({ status: 'done' }), 'x'), 'unknown execution status')
    assert.throws(() => parseExecution(executionSample({ elapsedMs: -1 }), 'x'))
  })

  it('accepts a context breakdown only when its four parts add up to its own total', () => {
    const ok = parseContextBreakdown({ basis: 'host-estimate', system: 10, conversation: 20, tools: 5, knowledge: 5, total: 40, complete: true, note: '' }, 'b')
    assert.equal(ok.total, 40)
    assert.throws(() => parseContextBreakdown({ basis: 'host-estimate', system: 10, conversation: 20, tools: 5, knowledge: 5, total: 41, complete: true, note: '' }, 'b'))
    assert.throws(() => parseContextBreakdown({ basis: 'sdk-estimate', system: 1, conversation: 0, tools: 0, knowledge: 0, total: 1, complete: true, note: '' }, 'b'))
  })

  it('parses the knowledge base view and only a semantic search result', () => {
    const view = parseKnowledgeBaseView(knowledgeBaseSample())
    assert.deepEqual(view.supportedExtensions, ['.md', '.txt', '.csv', '.json', '.mmd'])
    assert.equal(view.embedding.hasKey, true)
    assert.equal('apiKey' in view.embedding, false, 'no key value is ever part of the view')
    const result = { query: 'q', semantic: true, modelId: 'syn-embed', dimensions: 8, indexedAt: '2026-11-01T01:00:00.000Z', items: [executionSample().knowledgeSources as unknown[]][0]![0] }
    assert.equal(parseKnowledgeSearch({ ...result, items: [result.items] }).items.length, 1)
    assert.throws(() => parseKnowledgeSearch({ ...result, semantic: false, items: [] }), 'a keyword fallback is rejected')
  })

  it('parses the additive stream frames: start runId/startedAt, tool timing, retrieval', () => {
    assert.deepEqual(parseStreamFrame({ type: 'start', sessionId: 's1', runId: 'r1', startedAt: '2026-11-12T00:00:00Z' }), { type: 'start', sessionId: 's1', runId: 'r1', startedAt: '2026-11-12T00:00:00Z' })
    const tool = parseStreamFrame({ type: 'tool', name: 'clock', phase: 'end', callId: 'c1', status: 'completed', startedAt: 't0', endedAt: 't1', elapsedMs: 12, error: null })
    assert.equal(tool.type === 'tool' && tool.elapsedMs, 12)
    const plain = parseStreamFrame({ type: 'tool', name: 'clock', phase: 'start' })
    assert.deepEqual(plain, { type: 'tool', name: 'clock', phase: 'start' }, 'an older host frame keeps its exact shape')
    const retrieval = parseStreamFrame({ type: 'retrieval', query: 'q', sources: executionSample().knowledgeSources })
    assert.equal(retrieval.type === 'retrieval' && retrieval.sources.length, 1)
  })
})

// ---------------------------------------------------------------- stream reducer
describe('stream reducer additions (host timing only)', () => {
  it('matches the end frame by callId when both carry one, keeps timing and merges retrieval sources without duplicates', () => {
    let state = applyStreamFrame(emptyStream(), { type: 'start', sessionId: 's1', runId: 'r1', startedAt: 't0' })
    assert.equal(state.runId, 'r1')
    state = applyStreamFrame(state, { type: 'tool', name: 'read', phase: 'start', callId: 'a', startedAt: 't1' })
    state = applyStreamFrame(state, { type: 'tool', name: 'read', phase: 'start', callId: 'b', startedAt: 't2' })
    state = applyStreamFrame(state, { type: 'tool', name: 'read', phase: 'end', callId: 'a', status: 'completed', elapsedMs: 40 })
    assert.deepEqual(state.tools.map((tool) => [tool.callId, tool.running, tool.elapsedMs ?? null]), [['a', false, 40], ['b', true, null]])
    const sources = executionSample().knowledgeSources as never[]
    state = applyStreamFrame(state, { type: 'retrieval', query: 'q', sources })
    state = applyStreamFrame(state, { type: 'retrieval', query: 'q', sources })
    assert.equal(state.retrieval?.length, 1)
    const legacy = applyStreamFrame(emptyStream(), { type: 'start', sessionId: 's1' })
    assert.equal('runId' in legacy, false, 'an older start frame adds nothing')
  })
})

// ---------------------------------------------------------------- pure helpers
describe('Workspace Next presentation helpers', () => {
  it('keeps unknown counts unknown and formats only host durations', () => {
    assert.deepEqual(Object.values(navCounts(null)), Array(6).fill(nt('countUnknown')))
    const counts = navCounts(parseWorkspaceView(workspaceViewSample()))
    assert.equal(counts.skills, '3/5')
    assert.equal(counts.mcp, '1/2')
    assert.equal(formatElapsed(null), nt('notRecorded'))
    assert.equal(formatElapsed(undefined), nt('notRecorded'))
    assert.equal(formatElapsed(840), '840ms')
    assert.equal(formatElapsed(4200), '4.2s')
    assert.equal(rateText(null), nt('statUnrecorded'))
    assert.equal(rateText(0.75), '75.0%')
  })

  it('maps every older view to exactly one hub', () => {
    assert.equal(HUB_OF.methods, 'skills')
    assert.equal(HUB_OF.memory, 'knowledge')
    assert.equal(HUB_OF.authoring, 'roles')
    assert.equal(HUB_OF['models-embedding'], 'models')
  })

  it('applies OFF master switches to the next message only', () => {
    const refs = { knowledgeRefs: [{ id: 'k', version: 1 }] as never[], memoryRefs: [{ id: 'm', version: 1 }], skillRefs: [{ id: 's', version: 1 }], runtime: { mode: 'manual' as const, skillRef: { id: 's', version: 1 }, allowDelegation: true, newTask: false, useGuides: true } }
    assert.deepEqual(gateRefs(null, refs), refs, 'unknown preferences send exactly the explicit selection (the host still enforces its own switches)')
    const off = gateRefs({ skillsEnabled: false, knowledgeEnabled: false }, refs)
    assert.deepEqual([off.knowledgeRefs, off.memoryRefs, off.skillRefs], [[], [], []])
    assert.equal(off.runtime.mode, 'off')
    assert.equal(off.runtime.skillRef, null)
    assert.equal(off.runtime.allowDelegation, true, 'role delegation settings are not changed by the Skills switch')
    const on = gateRefs({ skillsEnabled: true, knowledgeEnabled: true }, refs)
    assert.deepEqual(on, refs)
  })

  it('reruns the ORIGINAL user message and describes the latest reply by default', () => {
    const messages = [
      { id: 'u1', role: 'user', text: 'Q1', thinking: '', timestamp: 't' },
      { id: 'a1', role: 'assistant', text: 'A1', thinking: '', timestamp: 't' },
      { id: 'u2', role: 'user', text: 'Q2', thinking: '', timestamp: 't', rerunOf: 'u1' },
      { id: 'a2', role: 'assistant', text: 'A2', thinking: '', timestamp: 't', replyTo: 'u2' },
    ] as Message[]
    assert.equal(rerunTarget(messages, 0), 'u1')
    assert.equal(rerunTarget(messages, 1), 'u1', 'an older reply without replyTo uses the user message before it')
    assert.equal(rerunTarget(messages, 3), 'u2')
    assert.equal(rerunTarget(messages, 9), null)
    assert.equal(focusAssistant(messages, null)?.id, 'a2')
    assert.equal(focusAssistant(messages, 'a1')?.id, 'a1')
    assert.equal(focusAssistant(messages, 'gone')?.id, 'a2')
  })

  it('splits the host estimate into four honest bars and marks only whole-number cells as numbers', () => {
    assert.equal(breakdownBars(undefined), null, 'no breakdown: no invented percentages')
    const bars = breakdownBars({ basis: 'host-estimate', system: 0, conversation: 30, tools: 10, knowledge: 60, total: 100, complete: true, note: '' })!
    assert.deepEqual(bars.map((bar) => [bar.key, Math.round(bar.percent)]), [['system', 0], ['conversation', 30], ['tools', 10], ['knowledge', 60]])
    for (const text of ['1,234', '-12.5%', '$3,400.00', '1.2k', '+3pp', '0']) assert.equal(isNumericCell(text), true, text)
    for (const text of ['B0123', 'SKU 12', '2026-11-12', '', '12 units']) assert.equal(isNumericCell(text), false, text)
  })

  it('accepts only the advertised text extensions and rejects PDF / Office explicitly', () => {
    const view = parseKnowledgeBaseView(knowledgeBaseSample())
    assert.equal(documentIssue('notes.md', '# ok', view), null)
    assert.equal(documentIssue('map.mmd', 'graph TD', view), null)
    for (const name of ['report.pdf', 'sheet.xlsx', 'deck.pptx', 'memo.docx', 'image.png', 'noext']) assert.ok(documentIssue(name, 'x', view), name)
    assert.ok(documentIssue('a.txt', 'bad\u0000byte', view))
    assert.ok(documentIssue('a.txt', null, view), 'invalid UTF-8')
    assert.ok(documentIssue('a.txt', 'x'.repeat(view.limits.maxDocumentCharacters + 1), view))
  })
})

// ---------------------------------------------------------------- composables and API helpers (stubbed fetch)
describe('persistent master switches (useAgentWorkspace)', () => {
  it('is never optimistic, sends exactly the contract body and reloads on a stale revision', async () => {
    let conflict = true
    const stub = stubFetch((call) => {
      if (call.method === 'GET' && call.url === '/workspace') return Response.json(workspaceViewSample({ revision: conflict ? 1 : 2 }))
      if (call.method === 'PUT' && call.url === '/workspace/preferences') {
        if (conflict) { conflict = false; return Response.json({ code: 'workspaceConflict', title: 'stale' }, { status: 409 }) }
        return Response.json({ revision: 3, skillsEnabled: true, knowledgeEnabled: true })
      }
      throw new Error(`unexpected ${call.method} ${call.url}`)
    })
    const state = useAgentWorkspace()
    try {
      await state.load()
      const pending = state.toggle('knowledgeEnabled')
      assert.equal(state.view.value?.preferences.knowledgeEnabled, false, 'the saved value stays until the server answers')
      await pending
      assert.equal(state.switchError.value, nt('switchConflict'))
      assert.equal(state.view.value?.preferences.revision, 2, 'the authoritative state was reloaded')
      assert.equal(state.view.value?.preferences.knowledgeEnabled, false, 'nothing changed by the refused write')
      await state.toggle('knowledgeEnabled')
      assert.equal(state.view.value?.preferences.knowledgeEnabled, true)
      const puts = stub.calls.filter((call) => call.method === 'PUT')
      assert.deepEqual(puts[1]!.body, { revision: 2, skillsEnabled: true, knowledgeEnabled: true })
    } finally {
      state.dispose()
      stub.restore()
    }
  })
})

describe('knowledge base state (useAgentKnowledgeBase) and paid-call helpers', () => {
  it('polls progress only while an indexing job actually runs', async () => {
    let status = 'ready'
    const stub = stubFetch(() => Response.json(knowledgeBaseSample({ index: { status, jobId: status === 'indexing' ? 'job' : null, completed: 1, total: 2, indexedAt: null, modelId: null, dimensions: null, error: null } })))
    const state = useAgentKnowledgeBase()
    try {
      await state.load()
      await sleep(KB_POLL_MS + 200)
      assert.equal(stub.calls.length, 1, 'a ready index is never polled')
      status = 'indexing'
      await state.load()
      await sleep(KB_POLL_MS + 200)
      assert.ok(stub.calls.length >= 3, 'an indexing job is polled (GET only)')
      assert.ok(stub.calls.every((call) => call.method === 'GET'))
    } finally {
      state.dispose()
      stub.restore()
    }
    const after = stub.calls.length
    await sleep(KB_POLL_MS + 100)
    assert.equal(stub.calls.length, after, 'dispose stops polling')
  })

  for (const refreshFails of [false, true]) {
    it(`keeps the ${refreshFails ? 'refresh failure' : 'conflict warning'} after a rejected knowledge mutation, without resubmitting`, async () => {
      let rejected = false
      const stub = stubFetch((call) => {
        if (call.method === 'PUT' && call.url === '/knowledge-base/embedding') {
          rejected = true
          return Response.json({ title: 'knowledgeBaseConflict', detail: 'Synthetic stale revision.' }, { status: 409 })
        }
        assert.equal(call.method, 'GET')
        assert.equal(call.url, '/knowledge-base')
        if (rejected && refreshFails) return Response.json({ title: 'refreshFailure', detail: 'Synthetic refresh unavailable.' }, { status: 503 })
        return Response.json(knowledgeBaseSample({ revision: rejected ? 8 : 7 }))
      })
      const state = useAgentKnowledgeBase()
      try {
        await state.load()
        const saved = await state.saveEmbedding({ enabled: true, baseUrl: 'https://embed.invalid/v1', modelId: 'draft-model', dimensions: null, apiKey: '' })
        assert.equal(saved, false)
        assert.equal(state.busy.value, false)
        assert.equal(state.loading.value, false)
        assert.equal(state.view.value?.revision, refreshFails ? 7 : 8)
        if (refreshFails) assert.match(state.error.value, /Synthetic refresh unavailable/)
        else assert.equal(state.error.value, nt('kbConflict'))
        assert.deepEqual(stub.calls.map((call) => call.method), ['GET', 'PUT', 'GET'], 'refresh only: never auto-resubmit the rejected write')
        assert.equal(stub.calls[1]!.body!.revision, 7)
      } finally {
        state.dispose()
        stub.restore()
      }
    })
  }

  it('sends the API key only when typed, and marks reindex / search as confirmed paid calls', async () => {
    const stub = stubFetch((call) => (call.url === '/knowledge-base/search' ? Response.json({ query: 'q', semantic: true, modelId: 'm', dimensions: 8, indexedAt: 't', items: [] }) : Response.json(knowledgeBaseSample())))
    try {
      await saveEmbeddingConfig({ revision: 4, enabled: true, baseUrl: 'https://embed.invalid/v1', modelId: 'm', dimensions: null }, signal())
      await saveEmbeddingConfig({ revision: 4, enabled: true, baseUrl: 'https://embed.invalid/v1', modelId: 'm', dimensions: null, apiKey: 'sk-test' }, signal())
      await startKnowledgeReindex(4, signal())
      await searchKnowledgeBase('q', 99, signal())
      assert.equal('apiKey' in stub.calls[0]!.body!, false, 'an empty key keeps the saved one (nothing sent)')
      assert.equal(stub.calls[1]!.body!.apiKey, 'sk-test')
      assert.deepEqual(stub.calls[2]!.body, { revision: 4, confirmed: true })
      assert.deepEqual(stub.calls[3]!.body, { query: 'q', limit: 12, confirmed: true })
    } finally {
      stub.restore()
    }
  })
})

describe('conversation action helpers (contract §5)', () => {
  it('feedback is a PUT with the bounded note; archive is an idle DELETE that must answer deleted + archived', async () => {
    const conversation = { id: 's1', title: 'T', selection: { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' }, state: 'idle', createdAt: 't', updatedAt: 't', lastError: null, businessScope: null, compaction: { count: 0, lastAt: null, tokensBefore: null }, evidence: [], messages: [] }
    let archived: unknown = { deleted: true, archived: true }
    const stub = stubFetch((call) => (call.method === 'DELETE' ? Response.json(archived) : Response.json(conversation)))
    try {
      await saveAgentMessageFeedback('s1', 'a1', { rating: 'unhelpful', note: 'n', expectedUpdatedAt: null }, signal())
      assert.equal(stub.calls[0]!.method, 'PUT')
      assert.equal(stub.calls[0]!.url, '/sessions/s1/messages/a1/feedback')
      await assert.rejects(saveAgentMessageFeedback('s1', 'a1', { rating: null, note: 'x'.repeat(4001) }, signal()))
      assert.equal(stub.calls.length, 1, 'an oversized note is refused before any request')
      await archiveAgentSession('s1', signal())
      assert.deepEqual([stub.calls[1]!.method, stub.calls[1]!.url, stub.calls[1]!.body], ['DELETE', '/sessions/s1', {}])
      archived = { deleted: true }
      await assert.rejects(archiveAgentSession('s1', signal()), 'a reply without archived:true is not trusted')
    } finally {
      stub.restore()
    }
  })

  it('places rerunOf in the message request only when set', async () => {
    const frames = [{ type: 'start', sessionId: 's1' }, { type: 'error', code: 'x', message: 'stop' }]
    const stub = stubFetch(() => new Response(frames.map((frame) => JSON.stringify(frame)).join('\n') + '\n', { headers: { 'content-type': 'application/x-ndjson' } }))
    try {
      await streamAgentMessage('s1', 'Q', signal(), () => {}).catch(() => undefined)
      await streamAgentMessage('s1', 'Q', signal(), () => {}, [], [], [], [], [], null, null, null, undefined, 'u1').catch(() => undefined)
      assert.equal('rerunOf' in stub.calls[0]!.body!, false)
      assert.equal(stub.calls[1]!.body!.rerunOf, 'u1')
    } finally {
      stub.restore()
    }
  })
})

// ---------------------------------------------------------------- the real chat component (plain-object host)
interface FNode { tag: string; props: Record<string, unknown>; text: string; parent: FNode | null; children: FNode[]; style: Record<string, string>; value: string; addEventListener: () => void; removeEventListener: () => void; focus: () => void; options: unknown[]; getRootNode: () => unknown }
const noop = (): void => {}
const fnode = (tag: string, text = ''): FNode => nativeHostNode({ tag, props: {}, text, parent: null, children: [], style: {}, value: '', options: [], addEventListener: noop, removeEventListener: noop, focus: noop })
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
  insertStaticContent: (content, parent, anchor) => { const node = fnode('#static', content); insertNode(node, parent, anchor); return [node, node] },
  remove: (el) => { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1); el.parent = null },
  setScopeId: () => {},
})
const all = (root: FNode): FNode[] => [root, ...root.children.flatMap(all)]
const byAgent = (root: FNode, id: string): FNode[] => all(root).filter((el) => el.props['data-agent'] === id)
const textOf = (el: FNode): string => (el.tag === '#text' ? el.text : el.children.map(textOf).join(''))
const click = (el: FNode | undefined): void => { assert.ok(el, 'control exists'); (el.props.onClick as () => void)() }
async function until(condition: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 600; i += 1) { if (condition()) return; await new Promise((resolve) => setTimeout(resolve, 0)) }
  assert.fail(`timed out waiting for ${label}`)
}

describe('real chat: Workspace Next wiring', () => {
  const SELECTION = { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' }
  const SETTINGS = { revision: 1, channels: [{ id: 'c1', name: 'Channel', baseUrl: 'https://llm.invalid/v1', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '****', models: [{ id: 'm1', name: 'Model', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 1000, maxTokens: 100 }] }], defaultSelection: SELECTION }
  const conversation = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 's1', title: 'First', selection: SELECTION, state: 'idle', createdAt: '2026-11-12T00:00:00Z', updatedAt: '2026-11-12T00:00:00Z', lastError: null, businessScope: null,
    compaction: { count: 0, lastAt: null, tokensBefore: null }, evidence: [],
    messages: [
      { id: 'u1', role: 'user', text: 'How were sales?', thinking: '', timestamp: '2026-11-12T00:00:00Z' },
      { id: 'a1', role: 'assistant', text: 'Fine.', thinking: '', timestamp: '2026-11-12T00:00:04Z', replyTo: 'u1', execution: executionSample() },
      { id: 'a0', role: 'assistant', text: 'Legacy reply.', thinking: '', timestamp: '2026-11-11T00:00:00Z' },
    ],
    ...patch,
  })
  function service(options: { knowledgeEnabled?: boolean } = {}) {
    const current = conversation()
    const summary = { ...current }
    delete summary.messages
    delete summary.evidence
    const stub = stubFetch((call) => {
      if (call.method === 'GET' && call.url === '/settings') return Response.json(SETTINGS)
      if (call.method === 'GET' && call.url === '/sessions') return Response.json({ sessions: [summary] })
      if (call.method === 'GET' && call.url === '/folders') return Response.json({ folders: [] })
      if (call.method === 'GET' && call.url === '/workspace') return Response.json(workspaceViewSample({ knowledgeEnabled: options.knowledgeEnabled ?? false }))
      if (call.method === 'GET' && call.url === '/sessions/s1') return Response.json(current)
      if (call.method === 'PUT' && call.url === '/sessions/s1/messages/a1/feedback') return Response.json(conversation({ messages: [(current.messages as unknown[])[0], { ...((current.messages as Record<string, unknown>[])[1]), feedback: { rating: call.body!.rating, note: call.body!.note, updatedAt: '2026-11-12T00:05:00Z' } }, (current.messages as unknown[])[2]] }))
      if (call.method === 'DELETE' && call.url === '/sessions/s1') return Response.json({ deleted: true, archived: true })
      if (call.method === 'POST' && call.url === '/sessions/s1/runs') return Response.json(rootRunSample('s1',String(call.body!.requestKey)))
      if (call.method === 'GET' && call.url.includes('/runs/fixture-run/events?')) return Response.json(rootRunEvents(rootRunSample()))
      throw new Error(`unexpected request ${call.method} ${call.url}`)
    })
    return stub
  }
  async function mountChat(): Promise<FNode> {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/agent', name: 'agent-chat', component: AgentChatView }, { path: '/agent/settings', name: 'agent-settings', component: { render: () => null } }, { path: '/', component: { render: () => null } }] })
    await router.push('/agent')
    await router.isReady()
    const root = fnode('root')
    const app = host.createApp(AgentChatView)
    app.use(router)
    app.config.warnHandler = () => {}
    app.config.errorHandler=captureHostError
    app.mount(root)
    await until(() => byAgent(root, 'send').length === 1 && byAgent(root, 'rerun-user').length === 1 && byAgent(root, 'switch-knowledge')[0]?.props.disabled === false, 'the opened conversation and the loaded switches')
    return root
  }

  it('shows counts from GET /workspace, the saved execution record, "not recorded" for an older reply, and the Status panel by default', async () => {
    const stub = service()
    try {
      const root = await mountChat()
      assert.equal(textOf(byAgent(root, 'nav-skills')[0]!).includes('3/5'), true)
      assert.equal(byAgent(root, 'exec-record').length, 1)
      assert.equal(byAgent(root, 'exec-not-recorded').length, 1, 'the legacy reply says not recorded instead of 0ms')
      assert.ok(textOf(byAgent(root, 'exec-record')[0]!).includes('4.2s'))
      assert.equal(byAgent(root, 'status-panel').length, 1)
      assert.equal(byAgent(root, 'switch-knowledge')[0]!.props['aria-pressed'], false)
      assert.deepEqual(stub.calls.filter((call) => call.method !== 'GET'), [], 'opening writes nothing and calls no model')
    } finally {
      stub.restore()
    }
  })

  it('reruns only after the explicit confirmation, with rerunOf = the original user message, and keeps the composer draft', async () => {
    const stub = service()
    try {
      const root = await mountChat()
      const input = all(root).find((el) => el.tag === 'textarea' && el.props.id==='agent-composer-input')!
      ;(input.props['onUpdate:modelValue'] as (value: string) => void)('draft text')
      await nextTick()
      click(byAgent(root, 'rerun-reply')[0])
      await nextTick()
      assert.equal(byAgent(root, 'rerun-confirm').length, 1)
      assert.equal(stub.calls.some((call) => call.method==='POST'&&call.url === '/sessions/s1/runs'), false, 'asking sends nothing')
      click(byAgent(root, 'rerun-confirm-ok')[0])
      await until(() => stub.calls.some((call) => call.method==='POST'&&call.url === '/sessions/s1/runs'), 'the rerun request')
      const body = stub.calls.find((call) => call.method==='POST'&&call.url === '/sessions/s1/runs')!.body!
      assert.equal(body.rerunOf, 'u1')
      assert.equal(body.text, 'How were sales?')
      await until(() => byAgent(root, 'progress').length === 0, 'the run to finish')
      assert.equal(input.value, 'draft text', 'the composer draft is untouched by a rerun')
    } finally {
      stub.restore()
    }
  })

  it('keeps knowledge selections off the message while the Knowledge switch is OFF and saves feedback only on the explicit Save', async () => {
    const stub = service({ knowledgeEnabled: false })
    try {
      const root = await mountChat()
      click(byAgent(root, 'feedback-helpful')[0])
      await nextTick()
      assert.equal(stub.calls.some((call) => call.method === 'PUT'), false, 'choosing a rating writes nothing')
      const form = byAgent(root, 'feedback-form')[0]!
      ;(form.props.onSubmit as (event: unknown) => void)({ preventDefault: noop })
      await until(() => stub.calls.some((call) => call.method === 'PUT'), 'the feedback PUT')
      const put = stub.calls.find((call) => call.method === 'PUT')!
      assert.deepEqual(put.body, { rating: 'helpful', note: '', expectedUpdatedAt: null })
      await until(() => byAgent(root, 'feedback-helpful')[0]!.props['aria-pressed'] === true, 'the saved rating')

      const input = all(root).find((el) => el.tag === 'textarea' && el.props.id==='agent-composer-input')!
      ;(input.props['onUpdate:modelValue'] as (value: string) => void)('next')
      await nextTick()
      ;(byAgent(root, 'composer')[0]!.props.onSubmit as (event: unknown) => void)({ preventDefault: noop })
      await until(() => stub.calls.some((call) => call.method==='POST'&&call.url === '/sessions/s1/runs'), 'the send')
      const body = stub.calls.find((call) => call.method==='POST'&&call.url === '/sessions/s1/runs')!.body!
      assert.equal('knowledgeRefs' in body && (body.knowledgeRefs as unknown[]).length > 0, false)
      assert.equal('memoryRefs' in body && (body.memoryRefs as unknown[]).length > 0, false)
      assert.equal(body.rerunOf, null, 'an ordinary send requests no rerun')
    } finally {
      stub.restore()
    }
  })

  it('archives only after confirmation, with the idle DELETE, and drops the conversation from the list', async () => {
    const stub = service()
    try {
      const root = await mountChat()
      click(byAgent(root, 'archive-conversation')[0])
      await nextTick()
      assert.equal(stub.calls.some((call) => call.method === 'DELETE'), false, 'asking deletes nothing')
      click(byAgent(root, 'archive-confirm-ok')[0])
      await until(() => stub.calls.some((call) => call.method === 'DELETE'), 'the archive request')
      await until(() => all(root).every((el) => !(el.tag === 'button' && String(el.props.class ?? '').includes('recent-item')))&&byAgent(root,'empty-state').length===1, 'the archived conversation is gone and a fresh draft is shown')
      assert.ok(byAgent(root, 'empty-state').length === 1, 'a fresh draft is shown')
    } finally {
      stub.restore()
    }
  })
})

// ---------------------------------------------------------------- source guarantees
describe('Workspace Next source guarantees', () => {
  it('never fabricates timing, never stores authoritative resources in the browser and never routes Skills client-side', () => {
    for (const name of ['AgentExecRecord.vue', 'AgentStatusPanel.vue', 'AgentSkillStats.vue', 'AgentDocLibrary.vue', 'AgentEmbeddingPanel.vue', 'AgentMessageFeedback.vue', 'agentNextModel.ts', 'useAgentWorkspace.ts', 'AgentChatView.vue']) {
      const text = src(name)
      assert.doesNotMatch(text, /localStorage|sessionStorage|indexedDB/, name)
      assert.doesNotMatch(text, /setInterval|performance\.now|Date\.now\(\)/, `${name}: no frontend timers or synthetic durations`)
      assert.doesNotMatch(text, /matchSkill|keyword|\.includes\(text\)/i, `${name}: no client-side Skill routing`)
    }
    assert.doesNotMatch(src('AgentEmbeddingPanel.vue'), /\{\{\s*apiKey|hasKey \? apiKey/, 'the key is never echoed')
    const packages = src('AgentSkillPackages.vue')
    assert.doesNotMatch(packages, /configure\(current\.enabled,|a\('auto'\)/, 'no separate auto-matching checkbox or badge')
    assert.match(packages, /configureSkill\(item.id,\s*item.version,\s*enabled,\s*item.auto,\s*signal\)/, 'enabling keeps stored auto unchanged')
    const chat = src('AgentChatView.vue')
    assert.doesNotMatch(chat, /agent-next-prototype|prototype\.js|prototype-data/, 'the static prototype is never imported')
    const mounted = chat.slice(chat.indexOf('onMounted(async'), chat.indexOf('onBeforeUnmount'))
    assert.doesNotMatch(mounted, /kb\.|createAgentSession|streamAgentMessage|searchKnowledgeBase|startKnowledgeReindex/, 'mounting creates nothing and calls no provider')
  })
})
