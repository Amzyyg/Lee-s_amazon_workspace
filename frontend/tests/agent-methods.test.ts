// Agent workspace increment: conversation folders, the standalone Analysis Methods manager (versioned definitions, graph edits, AI draft with a
// before/after comparison and an explicit apply), positive method versions on the wire, and the header relocation of the workbench / role status.
// Offline evidence only (pure helpers, composables with a stubbed fetch and controllable NDJSON streams, a plain-object component host and source
// checks): no browser, no network, no model, no business API. Every fixture is a SYNTHETIC test value; passing proves neither visual layout nor real
// interaction in a browser, nor that the backend has implemented these endpoints.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick } from 'vue'
import { t } from '../src/i18n'
import { ApiError } from '../src/api/http'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  createAgentSession,
  createAnalysisMethod,
  parseConversation,
  parseFolder,
  parseFolderList,
  parseMethodAuthoringFrame,
  parseMethodCandidate,
  parseMethodDefinition,
  parseMethodHistory,
  saveAnalysisMethod,
  updateAgentSessionMetadata,
} from '../src/api/agent'
import { enMethods, zhMethods } from '../src/i18n/agentMethods'
import type { AnalysisMethod, Conversation, ConversationSummary, MethodCandidate, Selection } from '../src/types/agent'
import AgentChatView from '../src/views/agent/AgentChatView.vue'
import AgentMethodManager from '../src/views/agent/AgentMethodManager.vue'
import { buildRail, FILTER_ALL, FILTER_UNFILED, nameIssue } from '../src/views/agent/agentFolders'
import { workspaceViewSample } from './agent-next-sample'
import {
  addChildNode,
  addEdge,
  authoringLimitIssue,
  blankCandidate,
  cloneCandidate,
  diffCandidates,
  diffLines,
  emptyCandidate,
  removeNode,
  setNodeParent,
  updateNode,
  validateCandidate,
} from '../src/views/agent/agentMethods'
import { useAgentAnalysis } from '../src/views/agent/useAgentAnalysis'
import { useAgentFolders } from '../src/views/agent/useAgentFolders'
import { useAgentMethodAuthoring } from '../src/views/agent/useAgentMethodAuthoring'
import { isStaleRevision, useAgentMethods } from '../src/views/agent/useAgentMethods'
import { branchPath, crossPath, layoutCanvas, resolveSides } from '../src/views/agent/methodCanvas'

const sources = import.meta.glob(['../src/views/agent/*.vue', '../src/views/agent/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const src = (name: string): string => {
  const value = sources[`../src/views/agent/${name}`]
  assert.ok(value !== undefined, name)
  return value.replace(/\r\n/g, '\n')
}
const styles = import.meta.glob(['../src/views/agent/*.css'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const css = (name: string): string => {
  const value = styles[`../src/views/agent/${name}`]
  assert.ok(value !== undefined, name)
  return value
}

// ---------------------------------------------------------------- synthetic fixtures
const SELECTION: Selection = { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' }
const node = (id: string, parentId: string | null, title: string, question = `Question of ${title}`): { id: string; parentId: string | null; title: string; question: string } => ({ id, parentId, title, question })
const candidateRaw = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  title: 'Method',
  description: 'Describes it',
  instructions: 'Line one\nLine two',
  nodes: [node('root', null, 'Root'), node('a', 'root', 'Scope'), node('b', 'root', 'Budget')],
  edges: [{ from: 'a', to: 'b', label: 'feeds' }],
  ...patch,
})
const definitionRaw = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'm1', version: 2, origin: 'custom', updatedAt: '2026-11-09T00:00:00Z', ...candidateRaw(), ...patch })
const candidate = (patch: Record<string, unknown> = {}): MethodCandidate => parseMethodCandidate(candidateRaw(patch))
const conversationRaw = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 's1', title: 'First', selection: SELECTION, state: 'idle', createdAt: '2026-11-06T00:00:00Z', updatedAt: '2026-11-06T00:00:00Z', lastError: null, businessScope: null,
  compaction: { count: 0, lastAt: null, tokensBefore: null }, evidence: [], messages: [], ...patch,
})

interface Call { url: string; method: string; body: Record<string, unknown> | null }
type Handler = (call: Call, signal: AbortSignal | null) => Response | Promise<Response>
function stubFetch(handler: Handler): { calls: Call[]; restore: () => void } {
  const original = globalThis.fetch
  const calls: Call[] = []
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = { url: String(url).replace('/api/agent', ''), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null }
    calls.push(call)
    return handler(call, init?.signal ?? null)
  }) as typeof fetch
  return { calls, restore: () => { globalThis.fetch = original } }
}
async function until(condition: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 600; i += 1) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  assert.fail(`timed out waiting for ${label}`)
}
const encoder = new TextEncoder()
/** A controllable NDJSON response. With `errorOnAbort` the body errors on abort, like a real fetch body; otherwise it stays open (late frames can still arrive). */
function liveStream(signal: AbortSignal | null, errorOnAbort: boolean): { response: Response; push: (frame: object) => void; close: () => void } {
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c } })
  if (errorOnAbort) signal?.addEventListener('abort', () => { try { controller.error(new DOMException('aborted', 'AbortError')) } catch { /* already closed */ } })
  return {
    response: new Response(body, { headers: { 'content-type': 'application/x-ndjson' } }),
    push: (frame) => { try { controller.enqueue(encoder.encode(`${JSON.stringify(frame)}\n`)) } catch { /* closed or errored */ } },
    close: () => { try { controller.close() } catch { /* already closed */ } },
  }
}
const stale409 = (): Response => Response.json({ title: 'staleRevision', detail: 'Method changed' }, { status: 409 })
// The Vue DOM directives probe these browser globals; the plain-object host has none.
;(globalThis as Record<string, unknown>).Document ??= class {}
;(globalThis as Record<string, unknown>).ShadowRoot ??= class {}

// ---------------------------------------------------------------- F: folders - parsing, rail, metadata calls
describe('conversation folders (F)', () => {
  it('parses folders strictly and defaults a legacy conversation to unfiled', () => {
    assert.deepEqual(parseFolder({ id: 'f1', name: 'Ops', createdAt: 'a', updatedAt: 'b' }), { id: 'f1', name: 'Ops', createdAt: 'a', updatedAt: 'b' })
    assert.equal(parseFolderList({ folders: [] }).length, 0)
    assert.throws(() => parseFolder({ id: 'f1', name: ' ', createdAt: 'a', updatedAt: 'b' }))
    assert.throws(() => parseFolder({ id: 'f1', name: 'x'.repeat(61), createdAt: 'a', updatedAt: 'b' }))
    assert.throws(() => parseFolderList({ folders: 'nope' }))
    assert.equal(parseConversation(conversationRaw()).folderId, null, 'a legacy record has no folderId')
    assert.equal(parseConversation(conversationRaw({ folderId: null })).folderId, null)
    assert.equal(parseConversation(conversationRaw({ folderId: 'f1' })).folderId, 'f1')
  })

  it('validates names (trimmed 1..60 / 1..120)', () => {
    assert.equal(nameIssue('  ', 60), 'empty')
    assert.equal(nameIssue(' ok ', 60), null)
    assert.equal(nameIssue('x'.repeat(61), 60), 'long')
    assert.equal(nameIssue('x'.repeat(120), 120), null)
  })

  const summary = (id: string, folderId: string | null, updatedAt: string): ConversationSummary => ({ ...(parseConversation(conversationRaw({ id, title: id, folderId, updatedAt })) as ConversationSummary) })
  const folders = [{ id: 'f1', name: 'Ops', createdAt: 'a', updatedAt: 'a' }, { id: 'f2', name: 'Empty', createdAt: 'a', updatedAt: 'a' }]
  const now = new Date('2026-11-10T12:00:00Z')

  it('builds the rail: every folder (even empty) first, unfiled recency groups after, unknown folders shown as unfiled, filter narrows', () => {
    const sessions = [summary('a', 'f1', '2026-11-10T08:00:00Z'), summary('b', null, '2026-11-10T09:00:00Z'), summary('c', 'ghost', '2026-11-10T10:00:00Z'), summary('d', 'f1', '2026-11-10T11:00:00Z')]
    const all = buildRail(sessions, folders, FILTER_ALL, now)
    assert.deepEqual(all.map((section) => section.key), ['folder:f1', 'folder:f2', 'recency:today'])
    assert.deepEqual(all[0]!.items.map((item) => item.id), ['d', 'a'], 'newest first inside a folder')
    assert.deepEqual(all[1]!.items, [], 'an empty folder stays listed so a new chat can start in it')
    assert.deepEqual(all[2]!.items.map((item) => item.id).sort(), ['b', 'c'], 'a conversation of an unknown folder is not hidden')
    assert.deepEqual(buildRail(sessions, folders, FILTER_UNFILED, now).map((section) => section.key), ['recency:today'])
    assert.deepEqual(buildRail(sessions, folders, 'f1', now).map((section) => section.key), ['folder:f1'])
    assert.deepEqual(buildRail(sessions, folders, 'ghost', now).map((section) => section.key), ['recency:today'], 'an unknown filter never empties the rail')
  })

  it('creates a session with the chosen folder on the wire; omitted / null means unfiled', async () => {
    const stub = stubFetch(() => Response.json(conversationRaw({ folderId: 'f1' }), { status: 201 }))
    try {
      const signal = new AbortController().signal
      const created = await createAgentSession(SELECTION, signal, null, false, 'f1')
      await createAgentSession(SELECTION, signal)
      await createAgentSession(SELECTION, signal, null, false, null)
      assert.equal(created.folderId, 'f1')
      assert.equal(stub.calls[0]!.body!.folderId, 'f1')
      assert.equal('folderId' in stub.calls[1]!.body!, false)
      assert.equal('folderId' in stub.calls[2]!.body!, false)
      assert.deepEqual(Object.keys(stub.calls[0]!.body!).sort(), ['folderId', 'selection'])
    } finally {
      stub.restore()
    }
  })

  it('renames / moves through the dedicated metadata PATCH only (never the selection endpoint), including back to unfiled', async () => {
    const stub = stubFetch((call) => Response.json(conversationRaw({ title: String(call.body!.title ?? 'First'), folderId: 'folderId' in call.body! ? call.body!.folderId : 'f1' })))
    try {
      const signal = new AbortController().signal
      await updateAgentSessionMetadata('s1', { title: 'New title' }, signal)
      const unfiled = await updateAgentSessionMetadata('s1', { folderId: null }, signal)
      assert.deepEqual(stub.calls.map((call) => [call.method, call.url]), [['PATCH', '/sessions/s1/metadata'], ['PATCH', '/sessions/s1/metadata']])
      assert.deepEqual(stub.calls[0]!.body, { title: 'New title' })
      assert.deepEqual(stub.calls[1]!.body, { folderId: null })
      assert.equal(unfiled.folderId, null)
    } finally {
      stub.restore()
    }
  })

  it('useAgentFolders: create trims the name, rename replaces it, an invalid name sends nothing, a session edit sends only the changed fields', async () => {
    const state = useAgentFolders()
    const stub = stubFetch((call) => {
      if (call.method === 'POST' && call.url === '/folders') return Response.json({ folder: { id: 'f9', name: String(call.body!.name), createdAt: 'a', updatedAt: 'a' } }, { status: 201 })
      if (call.method === 'PUT' && call.url === '/folders/f9') return Response.json({ folder: { id: 'f9', name: String(call.body!.name), createdAt: 'a', updatedAt: 'b' } })
      if (call.method === 'GET' && call.url === '/folders') return Response.json({ folders: [{ id: 'f1', name: 'Ops', createdAt: 'a', updatedAt: 'a' }] })
      if (call.method === 'PATCH') return Response.json(conversationRaw({ title: 'Renamed', folderId: null }))
      throw new Error(`unexpected ${call.method} ${call.url}`)
    })
    try {
      await state.load()
      assert.deepEqual(state.folders.value.map((folder) => folder.id), ['f1'])
      state.openCreate()
      state.formName.value = '   '
      assert.equal(await state.submitForm(), null)
      assert.ok(state.formError.value !== '')
      assert.equal(stub.calls.filter((call) => call.method === 'POST').length, 0, 'an invalid name makes no request')
      state.formName.value = '  Pricing  '
      const created = await state.submitForm()
      assert.equal(created?.name, 'Pricing')
      assert.equal(stub.calls.find((call) => call.method === 'POST')!.body!.name, 'Pricing')
      assert.equal(state.form.value, null)
      state.openRename(created!)
      state.formName.value = 'Pricing 2'
      await state.submitForm()
      assert.equal(state.folders.value.find((folder) => folder.id === 'f9')!.name, 'Pricing 2')

      const item = summary('s1', 'f1', '2026-11-10T08:00:00Z')
      state.openEdit(item)
      state.edit.value!.folderId = null
      const result = await state.saveEdit()
      assert.equal(result?.folderId, null)
      const patch = stub.calls.filter((call) => call.method === 'PATCH')
      assert.deepEqual(patch.map((call) => call.body), [{ folderId: null }], 'only the changed field is sent')
      state.openEdit(item)
      state.edit.value!.title = '   '
      assert.equal(await state.saveEdit(), null)
      assert.equal(stub.calls.filter((call) => call.method === 'PATCH').length, 1, 'an empty title makes no request')
    } finally {
      state.dispose()
      stub.restore()
    }
  })
})

// ---------------------------------------------------------------- M: definitions, validation, graph edits, comparison
describe('method definitions and candidates (M)', () => {
  it('parses a definition with any positive version and the saved history newest first', () => {
    assert.equal(parseMethodDefinition(definitionRaw({ version: 7 })).version, 7)
    assert.equal(parseMethodDefinition(definitionRaw({ origin: 'builtin', updatedAt: null, version: 1 })).updatedAt, null)
    for (const version of [0, -1, 1.5, '2']) assert.throws(() => parseMethodDefinition(definitionRaw({ version })), undefined, String(version))
    assert.throws(() => parseMethodDefinition(definitionRaw({ origin: 'user' })))
    const history = parseMethodHistory({ versions: [definitionRaw({ version: 3 }), definitionRaw({ version: 2 }), definitionRaw({ version: 1, origin: 'builtin', updatedAt: null })] })
    assert.deepEqual(history.map((item) => item.version), [3, 2, 1])
    assert.throws(() => parseMethodHistory({ versions: [definitionRaw({ version: 1 }), definitionRaw({ version: 2 })] }), undefined, 'must be newest first')
    assert.throws(() => parseMethodHistory({ versions: [] }))
  })

  it('enforces the candidate bounds', () => {
    assert.throws(() => parseMethodCandidate(candidateRaw({ title: ' ' })))
    assert.throws(() => parseMethodCandidate(candidateRaw({ title: 'x'.repeat(101) })))
    assert.throws(() => parseMethodCandidate(candidateRaw({ description: 'x'.repeat(1001) })))
    assert.throws(() => parseMethodCandidate(candidateRaw({ instructions: 'x'.repeat(12001) })))
    assert.throws(() => parseMethodCandidate(candidateRaw({ nodes: [] })))
    assert.throws(() => parseMethodCandidate(candidateRaw({ nodes: Array.from({ length: 65 }, (_, i) => node(`n${i}`, i === 0 ? null : 'n0', `N${i}`)), edges: [] })))
    assert.throws(() => parseMethodCandidate(candidateRaw({ nodes: [node('root', null, 'x'.repeat(141))] })))
    assert.equal(parseMethodCandidate(candidateRaw({ description: '', instructions: '' })).instructions, '')
  })

  it('writes with confirmed:true, the original baseVersion and the candidate; create carries no id / version', async () => {
    const stub = stubFetch((call) => Response.json({ method: definitionRaw({ version: call.method === 'POST' ? 1 : 3 }) }, { status: call.method === 'POST' ? 201 : 200 }))
    try {
      const signal = new AbortController().signal
      const body = candidate()
      await createAnalysisMethod(body, signal)
      await saveAnalysisMethod('m1', 2, body, signal)
      assert.deepEqual([stub.calls[0]!.method, stub.calls[0]!.url], ['POST', '/analysis/methods'])
      assert.deepEqual(Object.keys(stub.calls[0]!.body!).sort(), ['candidate', 'confirmed'])
      assert.equal(stub.calls[0]!.body!.confirmed, true)
      assert.deepEqual([stub.calls[1]!.method, stub.calls[1]!.url], ['PUT', '/analysis/methods/m1'])
      assert.equal(stub.calls[1]!.body!.confirmed, true)
      assert.equal(stub.calls[1]!.body!.baseVersion, 2)
      assert.deepEqual(stub.calls[1]!.body!.candidate, body)
    } finally {
      stub.restore()
    }
  })

  it('validates drafts like the contract: one root, connected, no cycles, edges between existing distinct nodes without duplicates', () => {
    assert.deepEqual(validateCandidate(candidate()), [])
    const keys = (patch: Partial<MethodCandidate>): string[] => validateCandidate({ ...candidate(), ...patch }).map((issue) => issue.key)
    assert.ok(keys({ title: '  ' }).includes('agent.methods.issue.title'))
    assert.ok(keys({ nodes: [] }).includes('agent.methods.issue.noNodes'))
    assert.ok(keys({ nodes: [node('r', null, 'R'), node('s', null, 'S')] }).includes('agent.methods.issue.rootCount'))
    assert.ok(keys({ nodes: [node('r', null, 'R'), node('x', 'y', 'X'), node('y', 'x', 'Y')] }).includes('agent.methods.issue.disconnected'))
    assert.ok(keys({ nodes: [node('r', null, 'R'), node('x', 'ghost', 'X')] }).includes('agent.methods.issue.missingParent'))
    assert.ok(keys({ nodes: [node('r', null, 'R'), node('r', 'r', 'Dup')] }).includes('agent.methods.issue.duplicateId'))
    assert.ok(keys({ nodes: [node('r', null, ''), node('x', 'r', 'X')] }).includes('agent.methods.issue.nodeTitle'))
    assert.ok(keys({ edges: [{ from: 'a', to: 'ghost', label: '' }] }).includes('agent.methods.issue.edgeEndpoint'))
    assert.ok(keys({ edges: [{ from: 'a', to: 'a', label: '' }] }).includes('agent.methods.issue.edgeSelf'))
    assert.ok(keys({ edges: [{ from: 'a', to: 'b', label: '' }, { from: 'a', to: 'b', label: '' }] }).includes('agent.methods.issue.edgeDuplicate'))
    assert.ok(keys({ edges: [{ from: 'root', to: 'a', label: '' }] }).includes('agent.methods.issue.edgeBranch'), 'a cross-link may not duplicate a parent-child link')
    assert.ok(keys({ edges: [{ from: 'a', to: 'b', label: '' }, { from: 'b', to: 'a', label: '' }] }).length === 0, 'cross-links may form feedback loops')
    assert.deepEqual(validateCandidate(blankCandidate()).map((issue) => issue.key).sort(), ['agent.methods.issue.nodeQuestion', 'agent.methods.issue.nodeTitle', 'agent.methods.issue.title'])
  })

  it('edits the graph without silent deletion: a node with children or cross-links is refused, cycles and second roots are refused', () => {
    const base = candidate()
    const added = addChildNode(base, 'a')
    assert.ok(added.ok && added.id !== undefined)
    if (!added.ok) return
    assert.equal(added.candidate.nodes.find((item) => item.id === added.id)!.parentId, 'a')
    assert.deepEqual(removeNode(base, 'root'), { ok: false, reason: 'hasChildren' })
    assert.deepEqual(removeNode(base, 'a'), { ok: false, reason: 'hasEdges' })
    assert.equal(base.nodes.length, 3, 'the input is never mutated')
    const leaf = removeNode(added.candidate, added.id!)
    assert.ok(leaf.ok && leaf.candidate.nodes.length === 3)
    assert.deepEqual(removeNode({ ...base, nodes: [base.nodes[0]!], edges: [] }, 'root'), { ok: false, reason: 'last' })
    assert.deepEqual(setNodeParent(base, 'root', 'a'), { ok: false, reason: 'root' })
    assert.deepEqual(setNodeParent(added.candidate, 'a', added.id!), { ok: false, reason: 'cycle' })
    assert.deepEqual(setNodeParent(base, 'a', 'a'), { ok: false, reason: 'self' })
    const moved = setNodeParent(base, 'b', 'a')
    assert.ok(moved.ok && moved.candidate.nodes.find((item) => item.id === 'b')!.parentId === 'a')
    assert.deepEqual(addEdge(base, 'a', 'a', ''), { ok: false, reason: 'self' })
    assert.deepEqual(addEdge(base, 'a', 'b', ''), { ok: false, reason: 'duplicate' })
    assert.deepEqual(addEdge(base, 'root', 'a', ''), { ok: false, reason: 'branch' })
    assert.deepEqual(addEdge(base, 'a', 'ghost', ''), { ok: false, reason: 'missing' })
    const linked = addEdge(base, 'b', 'a', 'feedback')
    assert.ok(linked.ok && linked.candidate.edges.some((edge) => edge.from === 'b' && edge.to === 'a' && edge.label === 'feedback'))
  })

  it('compares content, nodes and edges (not counts): title / description / instructions lines, added / removed / changed nodes and links', () => {
    const before = candidate()
    const after = cloneCandidate(before)
    after.title = 'Method v2'
    after.instructions = 'Line one\nLine 1.5\nLine two'
    after.nodes = after.nodes.filter((item) => item.id !== 'b').map((item) => (item.id === 'a' ? { ...item, question: 'New question', parentId: 'root' } : item))
    after.nodes.push(node('c', 'a', 'Seasonality'))
    after.edges = [{ from: 'a', to: 'c', label: 'drives' }]
    const diff = diffCandidates(before, after)
    assert.deepEqual(diff.fields.map((change) => change.field), ['title', 'instructions'])
    assert.deepEqual(diff.fields[1]!.lines.map((line) => `${line.kind}:${line.text}`), ['same:Line one', 'add:Line 1.5', 'same:Line two'])
    assert.deepEqual(diff.nodes.added.map((item) => item.id), ['c'])
    assert.deepEqual(diff.nodes.removed.map((item) => item.id), ['b'])
    assert.deepEqual(diff.nodes.changed.map((item) => [item.id, item.fields]), [['a', ['question']]])
    assert.deepEqual(diff.edges.added.map((edge) => `${edge.from}>${edge.to}`), ['a>c'])
    assert.deepEqual(diff.edges.removed.map((edge) => `${edge.from}>${edge.to}`), ['a>b'])
    assert.equal(diff.count, 2 + 1 + 1 + 1 + 1 + 1)
    assert.equal(diff.identical, false)
    const same = diffCandidates(before, cloneCandidate(before))
    assert.equal(same.identical, true)
    const relabel = cloneCandidate(before)
    relabel.edges[0]!.label = 'changed'
    assert.deepEqual(diffCandidates(before, relabel).edges.changed.map((item) => item.key), ['a>b'])
    const reparent = cloneCandidate(before)
    reparent.nodes.find((item) => item.id === 'b')!.parentId = 'a'
    assert.deepEqual(diffCandidates(before, reparent).nodes.changed[0]!.fields, ['parent'])
    assert.equal(diffCandidates(emptyCandidate(), before).nodes.added.length, 3, 'a new method compares against nothing')
    assert.deepEqual(diffLines('a\nb', 'a\nc').map((line) => line.kind), ['same', 'del', 'add'])
  })

  it('bounds the authoring conversation', () => {
    const turn = (n: number): Array<{ role: 'user' | 'assistant'; content: string }> => Array.from({ length: n }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content: 'x' }))
    assert.equal(authoringLimitIssue(turn(12)), null)
    assert.equal(authoringLimitIssue(turn(13)), 'agent.methods.ai.tooManyMessages')
    assert.equal(authoringLimitIssue([{ role: 'user', content: 'x'.repeat(6001) }]), 'agent.methods.ai.messageTooLong')
    assert.equal(authoringLimitIssue(Array.from({ length: 5 }, () => ({ role: 'user' as const, content: 'x'.repeat(5000) }))), 'agent.methods.ai.conversationTooLong')
  })
})

// ---------------------------------------------------------------- S: the selector reads the actual version and refreshes without selecting
describe('method selection integrity (S)', () => {
  const entry = (version: number, id = 'm1'): AnalysisMethod => ({ id, version, title: `Method ${id}`, description: '', nodes: [node('root', null, 'Root')], edges: [] })

  it('sends / remembers the ACTUAL version of the selected method, and a refresh never selects anything', async () => {
    let catalog: AnalysisMethod[] = [entry(3), entry(1, 'm2')]
    const stub = stubFetch(() => Response.json({ methods: catalog }))
    const state = useAgentAnalysis(() => false)
    try {
      await state.load()
      await state.refresh()
      assert.equal(state.selectedId.value, null, 'a refresh does not select a method')
      state.choose('m1')
      assert.equal(state.capture(), 'm1')
      assert.deepEqual(state.pendingMethod.value, { id: 'm1', version: 3, title: 'Method m1' })
      state.finish()
      catalog = [entry(4), entry(1, 'm2')]
      await state.refresh()
      assert.equal(state.selectedId.value, 'm1', 'the selection survives a catalog refresh')
      assert.equal(state.selected.value!.version, 4, 'and now carries the newly saved version')
      state.capture()
      assert.equal(state.pendingMethod.value!.version, 4)
      catalog = [entry(1, 'm2')]
      await state.refresh()
      assert.equal(state.selectedId.value, null, 'a vanished method is dropped, nothing else is selected')
      assert.equal(stub.calls.every((call) => call.method === 'GET' && call.url === '/analysis/methods'), true)
    } finally {
      state.dispose()
      stub.restore()
    }
  })

  it('recognises a stale-version refusal', () => {
    assert.equal(isStaleRevision(new ApiError('http', 'HTTP 409', 409, 'staleRevision', 'staleRevision')), true)
    assert.equal(isStaleRevision(new ApiError('http', 'HTTP 409', 409, 'sessionBusy', 'sessionBusy')), false, 'another 409 is not a stale method')
    assert.equal(isStaleRevision(new Error('x')), false)
  })

  it('the chat send keeps the version next to the id and handles a stale refusal without losing the message', () => {
    const chat = src('AgentChatView.vue')
    const send = chat.slice(chat.indexOf('async function send()'), chat.indexOf('async function stop()'))
    assert.match(send, /const analysisMethodVersion = analysis\.pendingMethod\.value\?\.version \?\? null/)
    assert.match(send, /isStaleRevision\(caught\)/)
    assert.ok(send.indexOf('isStaleRevision') < send.indexOf('stream.value.sessionId === null'), 'the refusal path still gives the text back')
  })
})

// ---------------------------------------------------------------- M/A: the manager and the AI conversation against a stubbed service
interface Service {
  stub: ReturnType<typeof stubFetch>
  stream: () => ReturnType<typeof liveStream> | null
  writes: () => Call[]
}
function service(options: { errorOnAbort?: boolean; putResponse?: () => Response | Promise<Response> } = {}): Service {
  let current: ReturnType<typeof liveStream> | null = null
  const stub = stubFetch((call, signal) => {
    if (call.method === 'GET' && call.url === '/analysis/methods/m1') return Response.json({ method: definitionRaw() })
    if (call.method === 'GET' && call.url === '/analysis/methods/m1/history') return Response.json({ versions: [definitionRaw({ version: 2 }), definitionRaw({ version: 1, origin: 'builtin', updatedAt: null, title: 'Original' })] })
    if (call.method === 'GET' && call.url === '/analysis/methods/m2') return Response.json({ method: definitionRaw({ id: 'm2', title: 'Other method' }) })
    if (call.method === 'GET' && call.url === '/analysis/methods/m2/history') return Response.json({ versions: [definitionRaw({ id: 'm2', version: 2 })] })
    if (call.method === 'POST' && call.url === '/analysis/authoring') { current = liveStream(signal, options.errorOnAbort ?? true); return current.response }
    if (call.method === 'PUT' && call.url === '/analysis/methods/m1') return options.putResponse ? options.putResponse() : Response.json({ method: definitionRaw({ version: 3, ...(call.body!.candidate as Record<string, unknown>) }) })
    if (call.method === 'POST' && call.url === '/analysis/methods') return Response.json({ method: definitionRaw({ id: 'new1', version: 1, ...(call.body!.candidate as Record<string, unknown>) }) }, { status: 201 })
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  return { stub, stream: () => current, writes: () => stub.calls.filter((call) => call.method !== 'GET') }
}
function setup(svc: Service | null, over: { allowed?: () => boolean } = {}): { manager: ReturnType<typeof useAgentMethods>; ai: ReturnType<typeof useAgentMethodAuthoring>; refreshed: () => number; dispose: () => void } {
  let refreshed = 0
  const manager = useAgentMethods({ catalog: () => [], loadCatalog: async () => {}, refreshCatalog: async () => { refreshed += 1 }, locked: () => false })
  const ai = useAgentMethodAuthoring({ manager, selection: () => SELECTION, modelLabel: () => 'Model X', allowed: over.allowed ?? (() => true) })
  void svc
  return { manager, ai, refreshed: () => refreshed, dispose: () => { ai.dispose(); manager.dispose() } }
}
async function openM1(manager: ReturnType<typeof useAgentMethods>, id = 'm1'): Promise<void> {
  manager.request(id)
  await until(() => manager.current.value?.id === id, `method ${id}`)
}

describe('the methods manager (M)', () => {
  it('opening and selecting only READS (definition + history); editing is local; history is view-only', async () => {
    const svc = service()
    const { manager, dispose } = setup(svc)
    try {
      await openM1(manager)
      await until(() => manager.history.value !== null, 'history')
      assert.deepEqual(svc.stub.calls.map((call) => `${call.method} ${call.url}`), ['GET /analysis/methods/m1', 'GET /analysis/methods/m1/history'])
      assert.equal(manager.current.value!.version, 2)
      assert.equal(manager.draft.instructions, 'Line one\nLine two', 'the full definition (with instructions) is loaded')
      assert.equal(manager.dirty.value, false)
      manager.patchNode('a', { title: 'Scope 2' })
      manager.addChild('a')
      manager.link('b', 'a', 'loop')
      assert.equal(manager.dirty.value, true)
      assert.equal(svc.writes().length, 0, 'editing writes nothing')
      manager.viewVersion(manager.history.value![1]!)
      assert.equal(manager.historyView.value!.version, 1)
      assert.equal(manager.current.value!.version, 2, 'viewing a historical version does not change the effective one')
      assert.equal(manager.draft.nodes.find((item) => item.id === 'a')!.title, 'Scope 2', 'nor the draft')
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('saves only after authorization, with confirmed:true and the original baseVersion, then refreshes the catalog without selecting anything', async () => {
    const svc = service()
    const { manager, refreshed, dispose } = setup(svc)
    try {
      await openM1(manager)
      manager.patchNode('a', { title: 'Scope 2' })
      assert.equal(manager.canSave.value, false, 'not authorized yet')
      assert.equal(await manager.saveDraft(), null)
      assert.equal(svc.writes().length, 0)
      manager.authorize.value = true
      assert.equal(manager.canSave.value, true)
      const result = await manager.saveDraft()
      assert.equal(result?.ok, true)
      const put = svc.writes()[0]!
      assert.deepEqual([put.method, put.url], ['PUT', '/analysis/methods/m1'])
      assert.equal(put.body!.confirmed, true)
      assert.equal(put.body!.baseVersion, 2)
      assert.equal((put.body!.candidate as MethodCandidate).nodes.find((item) => item.id === 'a')!.title, 'Scope 2')
      assert.equal(manager.current.value!.version, 3)
      assert.equal(manager.dirty.value, false)
      assert.equal(manager.authorize.value, false, 'the authorization is spent by the write')
      assert.equal(refreshed(), 1, 'the selector catalog is refreshed after a save')
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('a stale base writes nothing: the draft stays, the conflict is explicit, nothing is rebased or retried', async () => {
    const svc = service({ putResponse: stale409 })
    const { manager, refreshed, dispose } = setup(svc)
    try {
      await openM1(manager)
      manager.patchNode('a', { title: 'Mine' })
      manager.authorize.value = true
      const result = await manager.saveDraft()
      assert.equal(result?.ok, false)
      assert.equal(manager.stale.value, true)
      assert.ok(manager.saveError.value !== '')
      assert.equal(manager.draft.nodes.find((item) => item.id === 'a')!.title, 'Mine', 'the draft is kept')
      assert.equal(manager.current.value!.version, 2, 'not rebased')
      assert.equal(svc.writes().length, 1, 'no automatic retry')
      assert.equal(refreshed(), 0)
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('creates a new method with POST (version 1) and unsaved edits are never dropped silently on a switch', async () => {
    const svc = service()
    const { manager, dispose } = setup(svc)
    try {
      manager.request('new')
      assert.equal(manager.isNew.value, true)
      assert.equal(manager.canSave.value, false)
      Object.assign(manager.draft, { title: 'Brand new' })
      manager.patchNode('root', { title: 'Root', question: 'What?' })
      manager.authorize.value = true
      assert.equal(manager.issues.value.length, 0)
      manager.request('m1')
      assert.equal(manager.pendingSwitch.value, 'm1', 'the switch waits for a decision')
      assert.equal(svc.stub.calls.length, 0)
      manager.cancelSwitch()
      const result = await manager.saveDraft()
      assert.equal(result?.ok, true)
      assert.deepEqual([svc.writes()[0]!.method, svc.writes()[0]!.url], ['POST', '/analysis/methods'])
      assert.equal(manager.current.value!.id, 'new1')
      assert.equal(manager.isNew.value, false)
    } finally {
      dispose()
      svc.stub.restore()
    }
  })
})

describe('AI editing: live draft, comparison, explicit apply (A)', () => {
  const proposal = (): Record<string, unknown> => candidateRaw({ title: 'Method v2', nodes: [node('root', null, 'Root'), node('a', 'root', 'Scope'), node('b', 'root', 'Budget'), node('c', 'a', 'Seasonality')], edges: [{ from: 'c', to: 'b', label: 'drives' }] })
  const done = (patch: Record<string, unknown> = {}): object => ({ type: 'done', reply: 'Added seasonality.', candidate: proposal(), methodId: 'm1', baseVersion: 2, ...patch })

  it('identifies the model, streams raw text as an unsaved draft, shows a validated proposal and its comparison, and writes NOTHING by itself', async () => {
    const svc = service()
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      assert.equal(ai.canGenerate.value, false, 'no prompt, no call')
      assert.equal(svc.stub.calls.filter((call) => call.method === 'POST').length, 0, 'opening and editing never invoke the model')
      ai.prompt.value = 'add a seasonality branch'
      const run = ai.generate()
      await until(() => svc.stream() !== null, 'the authoring call')
      const request = svc.stub.calls.find((call) => call.url === '/analysis/authoring')!
      assert.equal(request.body!.confirmed, true)
      assert.equal(request.body!.methodId, 'm1')
      assert.equal(request.body!.baseVersion, 2)
      assert.deepEqual(request.body!.selection, SELECTION)
      assert.deepEqual(request.body!.messages, [{ role: 'user', content: 'add a seasonality branch' }])
      assert.equal((request.body!.draft as MethodCandidate).title, 'Method')
      assert.deepEqual(Object.keys(request.body!).sort(), ['baseVersion', 'confirmed', 'draft', 'focusNodeId', 'messages', 'methodId', 'priorCandidate', 'selection'])
      assert.equal(request.body!.focusNodeId, 'root', 'the focused node travels with every request')
      assert.equal(request.body!.priorCandidate, null, 'no earlier proposal: nothing to carry')
      svc.stream()!.push({ type: 'start' })
      svc.stream()!.push({ type: 'delta', text: '{"reply":"Adding ' })
      await until(() => ai.streamText.value.includes('Adding'), 'the live text')
      assert.equal(ai.generating.value, true)
      assert.equal(ai.candidate.value, null, 'raw text is never pretended to be a candidate')
      svc.stream()!.push(done())
      svc.stream()!.close()
      await run
      assert.equal(ai.generating.value, false)
      assert.equal(ai.streamText.value, '')
      assert.equal(ai.error.value, '')
      assert.equal(ai.candidate.value!.title, 'Method v2')
      assert.deepEqual(ai.diff.value!.nodes.added.map((item) => item.id), ['c'])
      assert.deepEqual(ai.diff.value!.fields.map((change) => change.field), ['title'])
      assert.deepEqual(ai.diff.value!.edges.added.map((edge) => `${edge.from}>${edge.to}`), ['c>b'])
      assert.deepEqual(ai.diff.value!.edges.removed.map((edge) => `${edge.from}>${edge.to}`), ['a>b'])
      assert.equal(manager.draft.title, 'Method', 'the editor draft is untouched')
      assert.equal(manager.baseline.value.title, 'Method', 'the saved baseline stays fixed')
      assert.equal(svc.writes().filter((call) => call.url !== '/analysis/authoring').length, 0, 'generation never writes a method')
      assert.equal(ai.canApply.value, true, 'applicable, but only through the explicit proposal button')
      assert.equal(manager.dirty.value, false, 'and nothing was applied by itself')
      assert.deepEqual(ai.messages.value.map((message) => message.role), ['user', 'assistant'])
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('the proposal button applies the proposal to the in-memory DRAFT only (dirty, added nodes highlighted, zero writes); saving is a separate authorized write', async () => {
    const svc = service()
    const { manager, ai, refreshed, dispose } = setup(svc)
    try {
      await openM1(manager)
      ai.prompt.value = 'go'
      const run = ai.generate()
      await until(() => svc.stream() !== null, 'stream')
      svc.stream()!.push(done())
      svc.stream()!.close()
      await run
      assert.equal(ai.apply(), true)
      assert.equal(svc.writes().filter((call) => call.url !== '/analysis/authoring').length, 0, 'authorizing the proposal never writes')
      assert.equal(manager.draft.title, 'Method v2')
      assert.equal(manager.draft.nodes.some((item) => item.id === 'c'), true)
      assert.equal(manager.dirty.value, true)
      assert.equal(manager.current.value!.version, 2)
      assert.equal(manager.baseline.value.title, 'Method', 'the saved baseline is untouched')
      assert.deepEqual(ai.addedIds.value, ['c'])
      assert.equal(manager.selectedNodeId.value, 'c')
      assert.equal(ai.candidate.value, null, 'an applied proposal is no longer an unapproved one')
      assert.equal(ai.turns.value[ai.turns.value.length - 1]!.proposal!.status, 'applied')
      assert.equal(manager.canSave.value, false, 'saving needs its own authorization')
      manager.authorize.value = true
      const saved = await manager.saveDraft()
      assert.equal(saved?.ok, true)
      const put = svc.writes().find((call) => call.method === 'PUT')!
      assert.equal(put.url, '/analysis/methods/m1')
      assert.equal(put.body!.confirmed, true)
      assert.equal(put.body!.baseVersion, 2)
      assert.equal((put.body!.candidate as MethodCandidate).title, 'Method v2')
      assert.equal(manager.current.value!.version, 3)
      assert.equal(refreshed(), 1)
      await until(() => ai.addedIds.value.length === 0, 'the highlight ends once the draft is saved')
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('a stale save after applying keeps the applied draft and shows the conflict; nothing is rebased or retried', async () => {
    const svc = service({ putResponse: stale409 })
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      ai.prompt.value = 'go'
      const run = ai.generate()
      await until(() => svc.stream() !== null, 'stream')
      svc.stream()!.push(done())
      svc.stream()!.close()
      await run
      assert.equal(ai.apply(), true)
      manager.authorize.value = true
      const result = await manager.saveDraft()
      assert.equal(result?.ok, false)
      assert.equal(manager.stale.value, true)
      assert.ok(manager.saveError.value !== '')
      assert.equal(manager.draft.title, 'Method v2', 'the applied draft is kept')
      assert.equal(manager.current.value!.version, 2)
      assert.equal(svc.writes().filter((call) => call.method === 'PUT').length, 1, 'no retry')
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('cancelling aborts the stream, discards the raw text and ignores a late result', async () => {
    const svc = service({ errorOnAbort: false })
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      ai.prompt.value = 'go'
      const run = ai.generate()
      await until(() => svc.stream() !== null, 'stream')
      svc.stream()!.push({ type: 'delta', text: 'partial' })
      await until(() => ai.streamText.value === 'partial', 'delta')
      ai.cancel()
      assert.equal(ai.generating.value, false)
      assert.equal(ai.streamText.value, '')
      svc.stream()!.push(done())
      svc.stream()!.close()
      await run
      assert.equal(ai.candidate.value, null, 'a late done after cancel is not a candidate')
      assert.equal(ai.error.value, '')
      assert.equal(ai.messages.value.length, 0)
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('switching to another method (or a new draft) invalidates a running generation: its late candidate can never reach the other method', async () => {
    const svc = service({ errorOnAbort: false })
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      ai.prompt.value = 'go'
      const run = ai.generate()
      await until(() => svc.stream() !== null, 'stream')
      const first = svc.stream()!
      await openM1(manager, 'm2')
      assert.equal(ai.generating.value, false)
      first.push(done())
      first.close()
      await run
      assert.equal(ai.candidate.value, null)
      assert.equal(manager.current.value!.id, 'm2')
      assert.equal(manager.draft.title, 'Other method')
      manager.request('new')
      assert.equal(ai.candidate.value, null)
      assert.equal(ai.messages.value.length, 0, 'the authoring conversation belongs to one method')
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('a result for another method / version, an error frame, a stream without a terminal frame and a failed call never produce a candidate', async () => {
    for (const scenario of ['mismatch', 'errorFrame', 'incomplete', 'http'] as const) {
      const svc = scenario === 'http' ? null : service()
      const stub = svc ?? null
      const real = scenario === 'http' ? stubFetch((call) => (call.url.startsWith('/analysis/methods/m1') ? (call.url.endsWith('/history') ? Response.json({ versions: [definitionRaw()] }) : Response.json({ method: definitionRaw() })) : Response.json({ title: 'invalidInput', detail: 'Nope' }, { status: 400 }))) : null
      const { manager, ai, dispose } = setup(svc)
      try {
        await openM1(manager)
        ai.prompt.value = 'go'
        const run = ai.generate()
        if (stub) {
          await until(() => stub.stream() !== null, 'stream')
          if (scenario === 'mismatch') stub.stream()!.push(done({ methodId: 'other' }))
          if (scenario === 'errorFrame') stub.stream()!.push({ type: 'error', code: 'authoringInvalid', message: 'Model output was invalid' })
          if (scenario === 'incomplete') stub.stream()!.push({ type: 'delta', text: 'half' })
          stub.stream()!.close()
        }
        await run
        assert.equal(ai.candidate.value, null, scenario)
        assert.equal(ai.canApply.value, false, scenario)
        assert.ok(ai.error.value !== '', scenario)
        assert.equal(ai.generating.value, false, scenario)
        assert.equal(ai.messages.value.length, 0, `${scenario}: a failed turn is not recorded`)
      } finally {
        dispose()
        stub?.stub.restore()
        real?.restore()
        if (!stub && !real) assert.fail('no stub')
      }
    }
  })

  it('refuses to call the model when it is not allowed, the draft is invalid or the prompt is empty', async () => {
    const svc = service()
    const { manager, ai, dispose } = setup(svc, { allowed: () => false })
    try {
      await openM1(manager)
      ai.prompt.value = 'go'
      assert.equal(ai.canGenerate.value, false)
      await ai.generate()
      assert.equal(svc.stub.calls.filter((call) => call.url === '/analysis/authoring').length, 0)
    } finally {
      dispose()
    }
    const second = setup(svc)
    try {
      await openM1(second.manager)
      second.manager.patchNode('a', { title: '' })
      second.ai.prompt.value = 'go'
      await second.ai.generate()
      assert.ok(second.ai.error.value !== '')
      assert.equal(svc.stub.calls.filter((call) => call.url === '/analysis/authoring').length, 0, 'an invalid draft is not sent')
    } finally {
      second.dispose()
      svc.stub.restore()
    }
  })

  it('parses authoring frames strictly', () => {
    assert.deepEqual(parseMethodAuthoringFrame({ type: 'start' }), { type: 'start' })
    assert.deepEqual(parseMethodAuthoringFrame({ type: 'delta', text: 'x' }), { type: 'delta', text: 'x' })
    const frame = parseMethodAuthoringFrame({ type: 'done', reply: 'ok', candidate: null, methodId: null, baseVersion: null })
    assert.deepEqual(frame, { type: 'done', reply: 'ok', candidate: null, methodId: null, baseVersion: null })
    assert.throws(() => parseMethodAuthoringFrame({ type: 'done', reply: 'ok', candidate: candidateRaw({ nodes: [] }), methodId: null, baseVersion: null }))
    assert.throws(() => parseMethodAuthoringFrame({ type: 'done', reply: 'ok', candidate: null, methodId: 'm1', baseVersion: 0 }))
    assert.throws(() => parseMethodAuthoringFrame({ type: 'done', reply: 'x'.repeat(4001), candidate: null, methodId: null, baseVersion: null }))
    assert.throws(() => parseMethodAuthoringFrame({ type: 'tool' }))
    assert.throws(() => parseMethodAuthoringFrame({ type: 'delta' }))
    assert.deepEqual(parseMethodAuthoringFrame({ type: 'error', code: 'x', message: 'y' }), { type: 'error', code: 'x', message: 'y' })
  })
})

import { rootRunSample, rootRunEvents } from './agent-root-run-fixture'
import { nativeHostGlobals, nativeHostNode } from './agent-native-host'
const captureHostError=nativeHostGlobals()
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
const textOf = (el: FNode): string => (el.tag === '#text' ? el.text : el.children.map(textOf).join(''))
const click = (el: FNode | undefined): void => {
  assert.ok(el, 'control exists')
  ;(el.props.onClick as () => void)()
}
const ancestors = (el: FNode): FNode[] => (el.parent ? [el.parent, ...ancestors(el.parent)] : [])

describe('the manager view as a real component (M / A)', () => {
  it('renders the three-column workbench: model + billing warning, an explicit Send, one selected node across canvas / list / form / PiAgent badge, and a diff card whose button only applies to the draft', async () => {
    const svc = service()
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      const analysis = useAgentAnalysis(() => false)
      const root = fnode('root')
      const app=host.createApp(defineComponent({ render: () => h(AgentMethodManager, { state: manager, ai, analysis, model: 'Model X', aiAllowed: true }) }));app.config.errorHandler=captureHostError;app.mount(root)
      await nextTick()
      assert.equal(byAgent(root, 'methods-view').length, 1)
      assert.ok(textOf(byAgent(root, 'method-ai-model')[0]!).includes('Model X'))
      assert.ok(textOf(byAgent(root, 'method-ai-billing')[0]!).includes('Model X'), 'the billing warning names the model')
      assert.equal(byAgent(root, 'method-ai-send')[0]!.props.disabled, true, 'nothing to send yet')
      assert.equal(byAgent(root, 'method-save-open')[0]!.props.disabled, true, 'a clean draft cannot be saved')
      assert.equal((ancestors(byAgent(root,'method-save')[0]!).find(el=>el.tag==='dialog') as unknown as {open:boolean}).open,false,'authorization dialog is closed')
      assert.equal(byAgent(root, 'method-ai-proposal').length, 0)
      assert.equal(byAgent(root, 'method-graph').length, 1)
      const cards = (): FNode[] => all(root).filter((el) => el.tag === 'button' && typeof el.props['data-node'] === 'string')
      assert.deepEqual(cards().map((el) => el.props['data-node']).sort(), ['a', 'b', 'root'])
      assert.ok(textOf(byAgent(root, 'method-version')[0]!).includes('v2'))
      assert.equal(byAgent(root,'method-meta')[0]!.props.open,false,'description / guide disclosure starts closed')
      assert.equal(byAgent(root, 'method-inspector').length, 1, 'the node inspector starts open')
      await until(() => byAgent(root, 'method-versions').length === 1, 'history')
      assert.equal(all(byAgent(root, 'method-versions')[0]!).filter((el) => el.props['data-version'] !== undefined).length, 2)

      // One selected node on every surface.
      click(cards().find((el) => el.props['data-node'] === 'b'))
      await nextTick()
      assert.equal(manager.selectedNodeId.value, 'b')
      assert.ok(textOf(byAgent(root, 'inspector-node-id')[0]!).includes('#b'))
      assert.equal(all(root).find((el) => el.props['data-node-pick'] === 'b')!.props['aria-pressed'], true)
      assert.equal(cards().find((el) => el.props['data-node'] === 'b')!.props['aria-pressed'], true)
      assert.ok(textOf(byAgent(root, 'method-ai-focus')[0]!).includes('Budget'))

      // Send: a request with the focus; a proposal appears only after a validated done frame; the button applies it to the draft only.
      ai.prompt.value = 'add'
      const run = ai.generate()
      await until(() => svc.stream() !== null, 'stream')
      assert.equal(svc.stub.calls.find((call) => call.url === '/analysis/authoring')!.body!.focusNodeId, 'b')
      svc.stream()!.push({ type: 'delta', text: 'raw words' })
      await until(() => byAgent(root, 'method-ai-stream').length === 1, 'the live area')
      assert.ok(textOf(byAgent(root, 'method-ai-stream-label')[0]!).includes('未保存'))
      svc.stream()!.push({ type: 'done', reply: 'Done.', candidate: proposalRaw(), methodId: 'm1', baseVersion: 2 })
      svc.stream()!.close()
      await run
      await nextTick()
      assert.equal(byAgent(root, 'method-ai-proposal').length, 1)
      assert.ok(all(byAgent(root, 'method-diff')[0]!).some((el) => el.props['data-diff'] === 'node-added'))
      assert.equal(byAgent(root, 'method-ai-apply')[0]!.props.disabled, false)
      assert.equal(svc.writes().filter((call) => call.url !== '/analysis/authoring').length, 0, 'still nothing written')
      assert.equal(cards().some((el) => el.props['data-node'] === 'c'), false, 'the canvas still shows root / a / b')
      click(byAgent(root, 'method-ai-apply')[0])
      await nextTick()
      assert.equal(byAgent(root, 'method-ai-applied').length, 1)
      assert.equal(byAgent(root, 'method-dirty').length, 1)
      assert.equal(byAgent(root, 'method-save-open')[0]!.props.disabled, false)
      assert.equal(cards().some((el) => el.props['data-node'] === 'c' && textOf(el).includes(t('agent.methods.wb.newBadge'))), true, 'the added node has the explicit green new-node badge')
      assert.equal(svc.writes().filter((call) => call.url !== '/analysis/authoring').length, 0, 'applying wrote nothing')
    } finally {
      dispose()
      svc.stub.restore()
    }
  })
})
const proposalRaw = (): Record<string, unknown> => candidateRaw({ title: 'Method v2', nodes: [node('root', null, 'Root'), node('a', 'root', 'Scope'), node('b', 'root', 'Budget'), node('c', 'a', 'Seasonality')], edges: [{ from: 'c', to: 'b', label: 'drives' }] })

// ---------------------------------------------------------------- the real chat: folder wiring, header relocation, methods navigation
describe('real chat component: folders, header status and the Methods view', () => {
  const settings = {
    revision: 1,
    channels: [{ id: 'c1', name: 'Channel', baseUrl: 'https://llm.invalid/v1', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '****', models: [{ id: 'm1', name: 'Model', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 1000, maxTokens: 100 }] }],
    defaultSelection: SELECTION,
  }
  const folder = { id: 'f1', name: 'Ops folder', createdAt: 'a', updatedAt: 'a' }
  function chatService(): { stub: ReturnType<typeof stubFetch> } {
    const created: Conversation | Record<string, unknown> = conversationRaw({ id: 's9', title: '', folderId: 'f1' })
    const stub = stubFetch((call) => {
      if (call.method === 'GET' && call.url === '/settings') return Response.json(settings)
      if (call.method === 'GET' && call.url === '/sessions') return Response.json({ sessions: [] })
      if (call.method === 'GET' && call.url === '/folders') return Response.json({ folders: [folder] })
      if (call.method === 'GET' && call.url === '/workspace') return Response.json(workspaceViewSample()) // Workspace Next summary (read-only)
      if (call.method === 'GET' && call.url === '/analysis/methods') return Response.json({ methods: [{ id: 'm1', version: 2, title: 'Method', description: '', nodes: [node('root', null, 'Root')], edges: [] }] })
      if (call.method === 'POST' && call.url === '/sessions') return Response.json(created, { status: 201 })
      if (call.method === 'POST' && call.url === '/sessions/s9/runs') return Response.json(rootRunSample('s9',String(call.body!.requestKey)))
      if (call.method === 'GET' && call.url.includes('/runs/fixture-run/events?')) return Response.json(rootRunEvents(rootRunSample('s9')))
      if (call.method === 'GET' && call.url === '/sessions/s9') return Response.json(created)
      throw new Error(`unexpected request ${call.method} ${call.url}`)
    })
    return { stub }
  }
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
    await until(() => byAgent(root, 'send').length === 1 && byAgent(root, 'folder-new-chat').length === 1, 'the chat with its folder rail')
    return root
  }

  it('files a new conversation in the chosen folder on the normal send path, and sends nothing else extra', async () => {
    const svc = chatService()
    try {
      const root = await mountChat()
      click(byAgent(root, 'folder-new-chat')[0])
      await nextTick()
      assert.ok(textOf(byAgent(root, 'draft-folder')[0]!).includes('Ops folder'), 'the draft shows its folder')
      const input = all(root).find((el) => el.tag === 'textarea' && el.props.id==='agent-composer-input')!
      ;(input.props['onUpdate:modelValue'] as (value: string) => void)('hello')
      await nextTick()
      ;(byAgent(root, 'composer')[0]!.props.onSubmit as (event: unknown) => void)({ preventDefault: noop })
      await until(() => svc.stub.calls.some((call) => call.method === 'POST' && call.url === '/sessions'), 'session creation')
      const creation = svc.stub.calls.find((call) => call.method === 'POST' && call.url === '/sessions')!
      assert.equal(creation.body!.folderId, 'f1')
      assert.deepEqual(creation.body!.selection, SELECTION)
      await until(() => svc.stub.calls.some((call) => call.method==='POST'&&call.url === '/sessions/s9/runs'), 'the message')
      assert.equal(svc.stub.calls.filter((call) => call.method === 'PATCH').length, 0, 'filing at creation needs no later move')
    } finally {
      svc.stub.restore()
    }
  })

  it('wires the folder to BOTH creation paths (send and the attachment-driven ensureSession) and clears it once filed', () => {
    const chat = src('AgentChatView.vue')
    const ensure = chat.slice(chat.indexOf('async function ensureSessionFromDraft'), chat.indexOf('// M6: goals/constraints'))
    assert.match(ensure, /createAgentSession\(\{ \.\.\.pick \}, signal, draftScope\.value, workspaceEnabled\.value, draftFolderId\.value\)/)
    assert.match(ensure, /draftFolderId\.value = null/)
    const send = chat.slice(chat.indexOf('async function send()'), chat.indexOf('async function stop()'))
    assert.match(send, /createAgentSession\(\{ channelId: pick\.channelId, modelId: pick\.modelId, thinkingLevel: pick\.thinkingLevel \}, controller\.signal, draftScope\.value, workspaceEnabled\.value, draftFolderId\.value\)/)
    assert.equal((chat.match(/createAgentSession\(/g) ?? []).length, 2, 'there are exactly two session creation paths')
    assert.match(chat, /function newConversation\(folderId: string \| null = null\)/)
    assert.match(chat.slice(chat.indexOf('function resetContext()'), chat.indexOf('/** Explicit click only. A failure')), /draftFolderId\.value = null/, 'opening another conversation drops the draft folder')
  })

  it('renames / moves a conversation with the metadata call, never the model selection', () => {
    const chat = src('AgentChatView.vue')
    const edit = chat.slice(chat.indexOf('async function saveSessionEdit'), chat.indexOf('/** Section change only'))
    assert.match(edit, /folderState\.saveEdit\(\)/)
    assert.doesNotMatch(edit, /updateAgentSessionSelection|applySelection|streamAgentMessage|createAgentSession/)
    assert.match(src('useAgentFolders.ts'), /updateAgentSessionMetadata/)
    assert.doesNotMatch(src('useAgentFolders.ts'), /updateAgentSessionSelection|channelId|modelId|thinkingLevel/)
    assert.match(src('agentFolders.ts') + chat, /FILTER_UNFILED/)
  })

  it('keeps explicit data permission in the header, advanced method/role controls, and inline model controls', async () => {
    const svc=chatService()
    try{
      const root=await mountChat(),isHeader=(el:FNode)=>el.props['data-agent']==='topbar'
      assert.ok(ancestors(byAgent(root,'data-permission')[0]!).some(isHeader))
      for(const marker of ['role-selection','analysis-chip']){const el=byAgent(root,marker)[0]!;assert.ok(ancestors(el).some(p=>p.props.id==='agent-composer-advanced'));assert.equal(ancestors(el).some(isHeader),false)}
      assert.ok(ancestors(byAgent(root,'model-chip')[0]!).some(el=>el.props['data-agent']==='composer'))
      assert.ok(byAgent(root,'more-toggle')[0]);assert.equal(byAgent(root,'privacy-notice').length,0)
    } finally {
      svc.stub.restore()
    }
    const chat = src('AgentChatView.vue')
    const composer = chat.slice(chat.indexOf('<form class="composer"'), chat.indexOf('</form>',chat.indexOf('<form class="composer"')))
    assert.ok(composer.indexOf('data-agent="model-chip"')>composer.indexOf('<textarea'))
    const start=chat.indexOf('<header class="topbar" data-agent="topbar"'),header=chat.slice(start,chat.indexOf('</header>',start))
    assert.match(header,/data-agent="data-permission"/)
    assert.doesNotMatch(header, /role-selection|model-chip|panel === 'model'/, 'no role control and no model popup in the header')
    assert.match(chat, /data-agent="workbench-access"/, 'the explicit consent panel and its actions stay')
    assert.match(chat, /data-agent="data-permission"[^>]*@click="enableWorkspace"/)
    assert.match(chat, /@click="enableWorkspace"/)
  })

  it('reaches the Methods workbench as a secondary Skills tab that keeps the chat mounted and only reads the catalog on the click', async () => {
    const svc = chatService()
    try {
      const root = await mountChat()
      assert.equal(svc.stub.calls.some((call) => call.url === '/analysis/methods'), false, 'mounting reads no method catalog')
      const nav = byAgent(root, 'nav-skills')[0]
      assert.ok(nav, 'visible left-navigation entry of the Skills hub')
      const methodsView = byAgent(root, 'methods-view')[0]!
      assert.equal(methodsView.parent !== null, true)
      const wrapper = (el: FNode): FNode => el
      assert.equal(wrapper(methodsView).tag, 'section')
      click(nav)
      await nextTick()
      assert.equal(svc.stub.calls.some((call) => call.url === '/analysis/methods'), false, 'opening the Skills hub reads no method catalog')
      click(byAgent(root,'tab-skills')[0]);await nextTick()
      const tab = byAgent(root, 'tab-methods')[0]
      assert.ok(tab, 'the Methods & guides secondary tab')
      assert.ok(textOf(tab).includes('方法'))
      click(tab)
      await until(() => svc.stub.calls.some((call) => call.url === '/analysis/methods'), 'the catalog read')
      assert.equal(svc.stub.calls.filter((call) => call.url === '/analysis/methods').length, 1)
      assert.equal(svc.stub.calls.some((call) => call.method !== 'GET' && call.url !== '/sessions'), false, 'navigation writes nothing and calls no model')
      await until(() => byAgent(root, 'methods-list').length === 1 && all(byAgent(root, 'methods-list')[0]!).some((el) => el.props['data-method'] === 'm1'), 'the listed method')
      assert.equal(byAgent(root, 'composer').length, 1, 'the chat column stays mounted (hidden), so its draft and stream survive')
      const main = all(root).find((el) => el.props.id==='agent-main')!
      assert.equal(main.style.display, 'none')
    } finally {
      svc.stub.restore()
    }
    const chat = src('AgentChatView.vue')
    assert.match(chat, /<section v-show="!managing"/)
    assert.match(chat, /<AgentMethodManager v-show="view\s*===\s*'methods'"/)
    assert.match(chat, /type ViewName = [^\n]*'methods'/)
  })
})

// ---------------------------------------------------------------- i18n
describe('i18n of folders and methods', () => {
  it('has the same non-empty keys and placeholders in both languages', () => {
    assert.deepEqual(Object.keys(zhMethods).sort(), Object.keys(enMethods).sort())
    for (const key of Object.keys(enMethods) as Array<keyof typeof enMethods>) {
      const english = enMethods[key]
      const chinese = zhMethods[key]
      assert.ok(english.trim() !== '' && chinese.trim() !== '', key)
      assert.deepEqual(chinese.match(/\{\w+\}/g)?.sort() ?? [], english.match(/\{\w+\}/g)?.sort() ?? [], key)
      assert.equal(/\{[^}\w]|\{\w+[^}\w]/.test(english) || /\{[^}\w]|\{\w+[^}\w]/.test(chinese), false, `${key}: only {name} placeholders`)
    }
  })

  it('defines every key the new components and helpers use', () => {
    const used = new Set<string>()
    for (const name of ['AgentMethodManager.vue', 'AgentMethodAssistant.vue', 'AgentMethodDiff.vue', 'agentMethods.ts', 'useAgentMethods.ts', 'useAgentMethodAuthoring.ts', 'useAgentFolders.ts']) {
      for (const match of src(name).matchAll(/'(agent\.(?:methods|folders)\.[A-Za-z.]+)'/g)) used.add(match[1]!)
    }
    for (const key of used) assert.ok(key in enMethods, key)
    for (const match of src('AgentChatView.vue').matchAll(/'(agent\.(?:methods|folders)\.[A-Za-z.]+)'/g)) assert.ok(match[1]! in enMethods, match[1])
  })
})

// ---------------------------------------------------------------- repair round 1: working candidate carried forward, manual comparison, frozen draft while saving
describe('follow-up discussion: current canvas + focus + prior proposal', () => {
  const doneWith = (candidateRaw_: Record<string, unknown> | null, reply = 'ok'): object => ({ type: 'done', reply, candidate: candidateRaw_, methodId: 'm1', baseVersion: 2 })
  const authoringCalls = (svc: Service): Call[] => svc.stub.calls.filter((call) => call.url === '/analysis/authoring')
  const sentDraft = (call: Call): MethodCandidate => call.body!.draft as MethodCandidate
  const hasC = (value: MethodCandidate | null): boolean => !!value && value.nodes.some((item) => item.id === 'c')

  it('every send carries the CURRENT canvas, the focused node and the last unauthorized proposal; a null reply, an error and a cancel keep that proposal; nothing is written or applied', async () => {
    const svc = service({ errorOnAbort: false })
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      ai.prompt.value = 'add seasonality'
      let run = ai.generate()
      await until(() => authoringCalls(svc).length === 1, 'turn 1')
      const first = authoringCalls(svc)[0]!
      assert.equal(first.body!.priorCandidate, null)
      assert.equal(first.body!.focusNodeId, 'root')
      assert.equal(sentDraft(first).title, 'Method')
      assert.equal(sentDraft(first).instructions, 'Line one\nLine two', 'the guide travels with the draft')
      svc.stream()!.push(doneWith(proposalRaw()))
      svc.stream()!.close()
      await run
      assert.equal(hasC(ai.candidate.value), true)
      assert.equal(manager.draft.nodes.some((item) => item.id === 'c'), false, 'the canvas still shows root / a / b')

      // Turn 2: the draft is the visible canvas (no c); the unauthorized proposal (with c) travels separately; focus follows the selection.
      manager.selectNode('a')
      ai.prompt.value = "change the seasonality node's question"
      run = ai.generate()
      await until(() => authoringCalls(svc).length === 2, 'turn 2')
      const second = authoringCalls(svc)[1]!
      assert.equal(hasC(sentDraft(second)), false)
      assert.equal(second.body!.focusNodeId, 'a')
      const prior = second.body!.priorCandidate as MethodCandidate
      assert.deepEqual(prior.nodes.find((item) => item.id === 'c'), { id: 'c', parentId: 'a', title: 'Seasonality', question: 'Question of Seasonality' })
      assert.deepEqual(prior.edges, [{ from: 'c', to: 'b', label: 'drives' }])
      assert.equal(second.body!.baseVersion, 2, 'the ORIGINAL base version')
      assert.equal((second.body!.messages as unknown[]).length, 3)
      svc.stream()!.push(doneWith(null, 'Which question?'))
      svc.stream()!.close()
      await run
      assert.equal(hasC(ai.candidate.value), true, 'a reply without a proposal keeps the last one')
      assert.equal(ai.canApply.value, true)

      // Turn 3: an error frame keeps it, and the text is given back for a retry.
      ai.prompt.value = 'try again'
      run = ai.generate()
      await until(() => authoringCalls(svc).length === 3, 'turn 3')
      assert.equal(hasC(authoringCalls(svc)[2]!.body!.priorCandidate as MethodCandidate), true)
      svc.stream()!.push({ type: 'delta', text: 'half a candidate' })
      svc.stream()!.push({ type: 'error', code: 'authoringInvalid', message: 'Model output was invalid' })
      svc.stream()!.close()
      await run
      assert.ok(ai.error.value !== '')
      assert.equal(ai.prompt.value, 'try again')
      assert.equal(ai.candidate.value!.nodes.find((item) => item.id === 'c')!.question, 'Question of Seasonality', 'no partial candidate is accepted')

      // Turn 4: a cancelled follow-up keeps it as well.
      ai.prompt.value = 'cancel me'
      run = ai.generate()
      await until(() => authoringCalls(svc).length === 4, 'turn 4')
      ai.cancel()
      svc.stream()!.push(doneWith(candidateRaw({ title: 'LATE' })))
      svc.stream()!.close()
      await run
      assert.equal(ai.candidate.value!.title, 'Method v2', 'a late result of a cancelled turn is not accepted')

      // Turn 5: a refined proposal replaces the earlier one (which is shown as superseded); turn 6 carries the refined one.
      const refined = proposalRaw()
      ;(refined.nodes as Array<{ id: string; question: string }>).find((item) => item.id === 'c')!.question = 'Sharper question'
      ai.prompt.value = 'refine'
      run = ai.generate()
      await until(() => authoringCalls(svc).length === 5, 'turn 5')
      svc.stream()!.push(doneWith(refined))
      svc.stream()!.close()
      await run
      assert.deepEqual(ai.turns.value.filter((turn) => turn.proposal).map((turn) => turn.proposal!.status), ['superseded', 'pending'])
      ai.prompt.value = 'once more'
      run = ai.generate()
      await until(() => authoringCalls(svc).length === 6, 'turn 6')
      assert.equal((authoringCalls(svc)[5]!.body!.priorCandidate as MethodCandidate).nodes.find((item) => item.id === 'c')!.question, 'Sharper question')
      svc.stream()!.push(doneWith(null))
      svc.stream()!.close()
      await run

      assert.equal(manager.current.value!.version, 2)
      assert.equal(manager.baseline.value.nodes.some((item) => item.id === 'c'), false)
      assert.equal(manager.draft.nodes.some((item) => item.id === 'c'), false)
      assert.equal(svc.writes().filter((call) => call.url !== '/analysis/authoring').length, 0, 'zero writes without an explicit save')
      assert.equal(authoringCalls(svc).every((call) => call.body!.baseVersion === 2 && call.body!.methodId === 'm1'), true)
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('an edit of the canvas after a proposal blocks applying it over the edit; the next proposal (made for the edited canvas) can be applied; reset and a method switch drop everything', async () => {
    const svc = service({ errorOnAbort: false })
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      ai.prompt.value = 'add'
      let run = ai.generate()
      await until(() => authoringCalls(svc).length === 1, 'turn 1')
      svc.stream()!.push(doneWith(proposalRaw()))
      svc.stream()!.close()
      await run
      manager.patchNode('a', { title: 'Typed by me' })
      assert.equal(ai.proposalMoved.value, true)
      assert.equal(ai.canApply.value, false)
      assert.equal(ai.applyBlock.value, 'agent.methods.ai.canvasMoved')
      assert.equal(ai.apply(), false, 'a stale proposal never overwrites a manual edit')
      assert.equal(manager.draft.nodes.find((item) => item.id === 'a')!.title, 'Typed by me')
      assert.equal(hasC(manager.draft), false)

      ai.prompt.value = 'rebase on my edit'
      run = ai.generate()
      await until(() => authoringCalls(svc).length === 2, 'turn 2')
      const second = authoringCalls(svc)[1]!
      assert.equal(sentDraft(second).nodes.find((item) => item.id === 'a')!.title, 'Typed by me', 'the draft is always the visible canvas')
      assert.equal(second.body!.priorCandidate, null, 'the canvas was edited by hand: the obsolete unapproved proposal is NOT sent (contract), only the current draft')
      const rebased = proposalRaw()
      ;(rebased.nodes as Array<{ id: string; title: string }>).find((item) => item.id === 'a')!.title = 'Typed by me'
      svc.stream()!.push(doneWith(rebased))
      svc.stream()!.close()
      await run
      assert.equal(ai.proposalMoved.value, false)
      assert.equal(ai.canApply.value, true)
      assert.equal(ai.apply(), true)
      assert.equal(hasC(manager.draft), true)
      assert.equal(manager.draft.nodes.find((item) => item.id === 'a')!.title, 'Typed by me')

      ai.reset()
      assert.equal(ai.turns.value.length, 0)
      assert.equal(ai.candidate.value, null)
      assert.deepEqual(ai.addedIds.value, [])
      ai.prompt.value = 'after reset'
      run = ai.generate()
      await until(() => authoringCalls(svc).length === 3, 'turn 3')
      assert.equal(authoringCalls(svc)[2]!.body!.priorCandidate, null, 'a reset drops the proposal')
      svc.stream()!.push(doneWith(proposalRaw()))
      svc.stream()!.close()
      await run
      assert.equal(ai.candidate.value !== null, true)

      // Switching method drops the discussion and its proposal; the next request starts clean.
      manager.request('m2')
      assert.equal(manager.pendingSwitch.value, 'm2', 'the applied-but-unsaved draft is never dropped silently')
      manager.confirmSwitch()
      await until(() => manager.current.value?.id === 'm2', 'method m2')
      assert.equal(ai.turns.value.length, 0)
      assert.equal(ai.candidate.value, null)
      assert.equal(ai.messages.value.length, 0)
      assert.equal(svc.writes().filter((call) => call.url !== '/analysis/authoring').length, 0)
    } finally {
      dispose()
      svc.stub.restore()
    }
  })
})

describe('repair 2 + 3: manual comparison and a frozen draft while saving', () => {
  const mountManager = (manager: ReturnType<typeof useAgentMethods>, ai: ReturnType<typeof useAgentMethodAuthoring>): FNode => {
    const root = fnode('root')
    const analysis = useAgentAnalysis(() => false)
    host.createApp(defineComponent({ render: () => h(AgentMethodManager, { state: manager, ai, analysis, model: 'Model X', aiAllowed: true }) })).mount(root)
    return root
  }

  it('the save dialog shows the complete diff against the saved baseline before any write; an untouched draft cannot be saved', async () => {
    const svc = service()
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      const root = mountManager(manager, ai)
      await nextTick()
      assert.equal(byAgent(root, 'method-dirty').length, 0, 'no unsaved-changes chip for an untouched draft')
      assert.equal(byAgent(root, 'method-save-open')[0]!.props.disabled, true)
      Object.assign(manager.draft, { title: 'Renamed method', instructions: 'Line one\nLine 1.5\nLine two' })
      manager.patchNode('a', { question: 'A new question' })
      manager.addChild('b')
      await nextTick()
      assert.equal(byAgent(root, 'method-dirty').length, 1)
      assert.equal(byAgent(root, 'method-save-open')[0]!.props.disabled, false)
      click(byAgent(root, 'method-save-open')[0])
      await nextTick()
      const box = byAgent(root, 'method-manual-diff')[0]!
      assert.ok(box, 'the comparison is part of the save dialog')
      const marks = all(box).map((el) => el.props['data-diff']).filter((value) => value !== undefined)
      for (const expected of ['field-title', 'field-instructions', 'node-changed', 'node-added']) assert.ok(marks.includes(expected), expected)
      assert.ok(textOf(box).includes('Renamed method') && textOf(box).includes('A new question'), 'the after values are shown next to the before')
      assert.ok(textOf(box).includes('Method'), 'and the saved before value')
      assert.equal(byAgent(root, 'method-save')[0]!.props.disabled, true, 'needs the authorization and a valid draft')
      assert.equal(svc.writes().length, 0, 'shown before any save / authorization')
      manager.revert()
      await nextTick()
      assert.equal(byAgent(root, 'method-dirty').length, 0)
      assert.equal(byAgent(root, 'method-save-open')[0]!.props.disabled, true)
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('freezes the editable draft during an in-flight save: inputs are disabled, edit actions are no-ops, and the answer cannot overwrite a newer edit', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const saved = definitionRaw({ version: 3, nodes: [node('root', null, 'Root'), node('a', 'root', 'Scope 2'), node('b', 'root', 'Budget')] })
    const svc = service({ putResponse: () => gate.then(() => Response.json({ method: saved })) })
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      const root = mountManager(manager, ai)
      manager.patchNode('a', { title: 'Scope 2' })
      manager.authorize.value = true
      await nextTick()
      assert.equal(byAgent(root, 'method-fields')[0]!.props.disabled, false)
      const run = manager.saveDraft()
      await until(() => manager.saving.value && svc.writes().length === 1, 'the held PUT')
      await nextTick()
      assert.equal(byAgent(root, 'method-fields')[0]!.props.disabled, true, 'the whole editable form is a disabled fieldset while saving')
      const before = JSON.stringify(manager.draft)
      manager.patchNode('b', { title: 'Typed during save' })
      manager.addChild('a')
      manager.reparent('b', 'a')
      manager.link('b', 'a', 'x')
      manager.unlink('a', 'b')
      manager.remove('b')
      manager.relabel('a', 'b', 'changed')
      manager.revert()
      manager.loadIntoDraft(candidate({ title: 'AI copy' }))
      assert.equal(JSON.stringify(manager.draft), before, 'every edit action is ignored while the write is in flight')
      release()
      const result = await run
      assert.equal(result?.ok, true)
      await nextTick()
      assert.equal(manager.current.value!.version, 3)
      assert.equal(manager.draft.nodes.find((item) => item.id === 'a')!.title, 'Scope 2')
      assert.equal(manager.draft.nodes.find((item) => item.id === 'b')!.title, 'Budget', 'the edit typed during the save was not accepted, so nothing is silently lost')
      assert.equal(byAgent(root, 'method-fields')[0]!.props.disabled, false, 'editing is possible again after the answer')
      manager.patchNode('b', { title: 'After save' })
      assert.equal(manager.draft.nodes.find((item) => item.id === 'b')!.title, 'After save')
      assert.equal(svc.writes().length, 1)
    } finally {
      release()
      dispose()
      svc.stub.restore()
    }
  })
})

// ---------------------------------------------------------------- mind-map sides, canvas geometry, layoutSide persistence, ephemeral/layout source checks
describe('mind-map sides, canvas geometry and layoutSide persistence', () => {
  const side = (id: string, parentId: string | null, layoutSide?: 'left' | 'right'): { id: string; parentId: string | null; title: string; question: string; layoutSide?: 'left' | 'right' } => ({ ...node(id, parentId, id.toUpperCase()), ...(layoutSide ? { layoutSide } : {}) })
  const sidesOf = (nodes: Parameters<typeof resolveSides>[0]): Record<string, number> => Object.fromEntries(resolveSides(nodes))

  it('legacy nodes keep the balanced split; an explicit side moves only that branch and its descendants; a deeper override wins', () => {
    const legacy = [side('root', null), side('a', 'root'), side('b', 'root'), side('c', 'root'), side('d', 'root'), side('a1', 'a')]
    assert.deepEqual(sidesOf(legacy), { root: 0, a: 1, b: 1, c: -1, d: -1, a1: 1 })
    const left = [side('root', null), side('a', 'root', 'left'), side('b', 'root'), side('c', 'root'), side('d', 'root'), side('a1', 'a')]
    assert.deepEqual(sidesOf(left), { root: 0, a: -1, b: 1, c: -1, d: -1, a1: -1 }, 'the others are not reshuffled; the child inherits')
    const override = [side('root', null), side('a', 'root', 'left'), side('b', 'root'), side('c', 'root'), side('d', 'root'), side('a1', 'a', 'right')]
    assert.equal(sidesOf(override).a1, 1)
  })

  it('lays out every real node once: left branch / root / right branch, nested nodes included, a switched descendant on the other side', () => {
    const nodes = [side('root', null), side('a', 'root'), side('a1', 'a'), side('a2', 'a1'), side('b', 'root'), side('c', 'root', 'left'), side('c1', 'c', 'right')]
    const mind = layoutCanvas(nodes, 'mind')
    assert.equal(mind.boxes.length, nodes.length, 'nothing is dropped')
    assert.equal(new Set(mind.boxes.map((box) => `${box.x},${box.y}`)).size, nodes.length, 'no two cards overlap')
    const at = (id: string) => mind.boxes.find((box) => box.id === id)!
    assert.ok(at('c').x < at('root').x && at('a').x > at('root').x, 'left branch left of the root, right branch right of it')
    assert.ok(at('a2').x > at('a1').x && at('a1').x > at('a').x, 'deeper levels continue outwards')
    assert.ok(at('c1').x > at('root').x && at('c').col < 0 && at('c1').col > 0, 'an explicit override sits on its own side')
    assert.equal(mind.boxes.filter((box) => box.isRoot).length, 1)
    assert.ok(mind.width >= 920 && mind.height >= 520, 'at least the prototype stage; larger graphs grow (and scroll)')
    const flow = layoutCanvas(nodes, 'flow')
    assert.equal(flow.boxes.length, nodes.length)
    assert.ok(flow.boxes.every((box) => box.col >= 0), 'the flowchart never goes left of the root')
    const wide = layoutCanvas([side('root', null), ...Array.from({ length: 30 }, (_, i) => side(`n${i}`, 'root'))], 'mind')
    assert.ok(wide.height > 520, 'a larger real graph enlarges the stage instead of being clipped')
  })

  it('draws cubic connectors between the measured card edges (right edge to left edge, mirrored for the left; outer bulge inside one column)', () => {
    const parent = { left: 0, top: 0, right: 100, bottom: 40 }
    const right = branchPath(parent, { left: 200, top: 60, right: 300, bottom: 100 })
    assert.ok(right.startsWith('M100 20C') && right.endsWith(' 200 80') && right.includes('C'), right)
    const left = branchPath(parent, { left: -300, top: 60, right: -200, bottom: 100 })
    assert.ok(left.startsWith('M0 20C') && left.endsWith(' -200 80'), left)
    const cross = crossPath({ left: 0, top: 0, right: 100, bottom: 40 }, { left: 0, top: 200, right: 100, bottom: 240 }, 1)
    assert.ok(cross.d.startsWith('M100 20C') && cross.lx > 100, 'a same-column link bulges to the outer side')
  })

  it('parses, clones, validates and compares layoutSide; legacy nodes stay without the field', () => {
    const parsed = parseMethodCandidate(candidateRaw({ nodes: [node('root', null, 'Root'), { ...node('a', 'root', 'Scope'), layoutSide: 'left' }, node('b', 'root', 'Budget')], edges: [] }))
    assert.equal(parsed.nodes.find((item) => item.id === 'a')!.layoutSide, 'left')
    assert.equal('layoutSide' in parsed.nodes.find((item) => item.id === 'b')!, false)
    assert.equal(cloneCandidate(parsed).nodes.find((item) => item.id === 'a')!.layoutSide, 'left')
    assert.deepEqual(cloneCandidate(candidate()), candidate(), 'a candidate without sides round-trips unchanged')
    assert.throws(() => parseMethodCandidate(candidateRaw({ nodes: [node('root', null, 'Root'), { ...node('a', 'root', 'Scope'), layoutSide: 'up' }], edges: [] })))
    const changed = updateNode(candidate(), 'a', { layoutSide: 'right' })
    assert.deepEqual(diffCandidates(candidate(), changed).nodes.changed.map((item) => item.fields), [['side']])
    assert.equal('layoutSide' in updateNode(changed, 'a', { layoutSide: null }).nodes.find((item) => item.id === 'a')!, false, 'null clears the explicit side')
    const invalid = cloneCandidate(candidate())
    ;(invalid.nodes[1] as { layoutSide?: string }).layoutSide = 'up'
    assert.ok(validateCandidate(invalid).some((issue) => issue.key === 'agent.methods.issue.layoutSide'))
  })

  it('an explicit side survives the save round trip; a legacy node stays without the field', async () => {
    const svc = service()
    const { manager, dispose } = setup(svc)
    try {
      await openM1(manager)
      manager.patchNode('a', { layoutSide: 'left' })
      manager.authorize.value = true
      const result = await manager.saveDraft()
      assert.equal(result?.ok, true)
      const sent = (svc.writes().find((call) => call.method === 'PUT')!.body!.candidate as MethodCandidate).nodes
      assert.equal(sent.find((item) => item.id === 'a')!.layoutSide, 'left')
      assert.equal('layoutSide' in sent.find((item) => item.id === 'b')!, false)
      assert.equal(manager.current.value!.nodes.find((item) => item.id === 'a')!.layoutSide, 'left', 'the saved version reads back with the side')
      assert.equal('layoutSide' in manager.current.value!.nodes.find((item) => item.id === 'b')!, false)
    } finally {
      dispose()
      svc.stub.restore()
    }
  })
})

describe('workbench source guarantees: ephemeral discussion, no storage, real geometry, prototype dimensions', () => {
  it('keeps the discussion in memory only and out of the normal chat / session endpoints', () => {
    for (const name of ['AgentMethodAssistant.vue', 'AgentMethodManager.vue', 'AgentMethodCanvas.vue', 'AgentMethodInspector.vue', 'useAgentMethodAuthoring.ts']) {
      assert.doesNotMatch(src(name), /localStorage|sessionStorage|indexedDB|createAgentSession|fetchAgentSession|streamAgentMessage|keepalive/, name)
    }
    const authoring = src('useAgentMethodAuthoring.ts')
    const applied = authoring.slice(authoring.indexOf('function apply()'), authoring.indexOf('function dispose()'))
    assert.ok(applied.length > 100)
    assert.doesNotMatch(applied, /persist|saveAnalysisMethod|createAnalysisMethod|fetch/, 'authorizing a proposal never writes')
    assert.match(authoring, /streamMethodAuthoring\(/)
    assert.match(authoring, /focusNodeId: focus, priorCandidate: prior/)
  })

  it('drops the discussion when the Methods view is left and when the page is torn down', () => {
    const chat = src('AgentChatView.vue')
    assert.match(chat, /watch\(view, \(now, before\) => \{ if \(before === 'methods' && now !== 'methods'\) methodAuthoring\.reset\(\) \}\)/)
    assert.match(chat.slice(chat.indexOf('onBeforeUnmount(')), /methodAuthoring\.dispose\(\)/)
    assert.match(src('useAgentMethodAuthoring.ts'), /manager\.onSwitch\(\(\) => reset\(\)\)/)
  })

  it('uses the approved full-height method workspace and shared shell, with a closed config drawer and open inspector',()=>{
    const style=css('agentPrototype.css'),manager=src('AgentMethodManager.vue'),chat=src('AgentChatView.vue')
    assert.match(style,/\.method-workspace\{grid-template-columns:230px minmax\(0,1fr\)340px/)
    assert.match(style,/\.method-work\{[^}]*min-height:0/);assert.match(style,/prefers-reduced-motion/)
    assert.match(manager,/const configDrawerOpen = ref\(false\)/);assert.match(manager,/const inspectorOpen = ref\(true\)/)
    assert.match(chat,/const railMode = computed\(\(\) => \(view.value === 'methods' \? !methodsSideOpen.value : sideCollapsed.value\)\)/)
    assert.match(chat,/'nav-mini': railMode, 'asset-view': managing/);assert.match(style,/\.app\.nav-mini/)
  })

  it('redraws the cubic connectors from measured geometry on resize, drawer and node changes', () => {
    const canvas = src('AgentMethodCanvas.vue')
    assert.match(canvas, /getBoundingClientRect\(\)/)
    assert.match(canvas, /new ResizeObserver/)
    assert.match(canvas, /addEventListener\('resize', schedule\)/)
    assert.match(canvas, /watch\(\[layout, \(\) => props\.edges, zoom, \(\) => props\.repaintKey/)
    assert.match(canvas, /branchPath\(parent, child\)/)
    assert.match(css('agentPrototype.css'), /\.diagram-link.cross>path\{[^}]*stroke-dasharray:5 4/)
    assert.match(src('AgentMethodManager.vue'), /:repaint-key="repaintKey"/)
  })
})

// ---------------------------------------------------------------- repair round 2: stale proposal context, historical content, prototype quick actions, diff labels
describe('repair round 2', () => {
  const doneWith = (candidateRaw_: Record<string, unknown> | null, reply = 'ok'): object => ({ type: 'done', reply, candidate: candidateRaw_, methodId: 'm1', baseVersion: 2 })
  const authoringCalls = (svc: Service): Call[] => svc.stub.calls.filter((call) => call.url === '/analysis/authoring')
  const mountAll = (manager: ReturnType<typeof useAgentMethods>, ai: ReturnType<typeof useAgentMethodAuthoring>): FNode => {
    const root = fnode('root')
    const analysis = useAgentAnalysis(() => false)
    host.createApp(defineComponent({ render: () => h(AgentMethodManager, { state: manager, ai, analysis, model: 'Model X', aiAllowed: true }) })).mount(root)
    return root
  }

  it('a manual canvas change drops the unapproved proposal for good: it is never sent again (even after undoing the edit), the user edit survives and a new valid proposal works', async () => {
    const svc = service({ errorOnAbort: false })
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      ai.prompt.value = 'add'
      let run = ai.generate()
      await until(() => authoringCalls(svc).length === 1, 'turn 1')
      svc.stream()!.push(doneWith(proposalRaw()))
      svc.stream()!.close()
      await run
      assert.ok(ai.candidate.value !== null)
      manager.patchNode('a', { title: 'Typed by me' })
      await nextTick()
      assert.equal(ai.turns.value.find((turn) => turn.proposal)!.proposal!.status, 'stale', 'invalidated by the manual edit')
      assert.equal(ai.candidate.value, null)
      manager.patchNode('a', { title: 'Scope' }) // undoing the edit must not resurrect the old proposal
      await nextTick()
      assert.equal(ai.candidate.value, null)
      manager.patchNode('a', { title: 'Typed again' })
      ai.prompt.value = 'follow up'
      run = ai.generate()
      await until(() => authoringCalls(svc).length === 2, 'turn 2')
      const second = authoringCalls(svc)[1]!
      assert.equal(second.body!.priorCandidate, null)
      assert.equal((second.body!.draft as MethodCandidate).nodes.find((item) => item.id === 'a')!.title, 'Typed again', 'the draft sent is the current canvas')
      assert.equal(hasNode(second.body!.draft as MethodCandidate, 'c'), false)
      svc.stream()!.push(doneWith(null, 'ok'))
      svc.stream()!.close()
      await run
      assert.equal(manager.draft.nodes.find((item) => item.id === 'a')!.title, 'Typed again', 'the manual change survives')
      // a new valid proposal made for the edited canvas is carried and applied normally
      const fresh = proposalRaw()
      ;(fresh.nodes as Array<{ id: string; title: string }>).find((item) => item.id === 'a')!.title = 'Typed again'
      ai.prompt.value = 'again'
      run = ai.generate()
      await until(() => authoringCalls(svc).length === 3, 'turn 3')
      svc.stream()!.push(doneWith(fresh))
      svc.stream()!.close()
      await run
      assert.equal(ai.canApply.value, true)
      ai.prompt.value = 'and more'
      run = ai.generate()
      await until(() => authoringCalls(svc).length === 4, 'turn 4')
      assert.equal(hasNode(authoringCalls(svc)[3]!.body!.priorCandidate as MethodCandidate, 'c'), true, 'no manual edit since: continuity is kept')
      svc.stream()!.push(doneWith(null))
      svc.stream()!.close()
      await run
      assert.equal(svc.writes().filter((call) => call.url !== '/analysis/authoring').length, 0)
    } finally {
      dispose()
      svc.stub.restore()
    }
  })
  const hasNode = (value: MethodCandidate | null, id: string): boolean => !!value && value.nodes.some((item) => item.id === id)

  it('viewing an older version shows ITS title, description and guide read-only; the current draft is untouched and comes back; Pi sending is blocked meanwhile', async () => {
    const svc = service()
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      Object.assign(manager.draft, { title: 'Draft title', description: 'Draft description', instructions: 'Draft guide' })
      const root = mountAll(manager, ai)
      await until(() => manager.history.value !== null, 'history')
      await nextTick()
      const field = (id: string): FNode => byAgent(root, id)[0]!
      assert.deepEqual([field('method-title').props.value, field('method-description').props.value, field('method-instructions').props.value], ['Draft title', 'Draft description', 'Draft guide'])
      assert.equal(field('method-title').props.readonly, false)
      const first = parseMethodDefinition(definitionRaw({ version: 1, title: 'Old title', description: 'Old description', instructions: 'Old guide line' }))
      const second = parseMethodDefinition(definitionRaw({ version: 3, title: 'Newer title', description: 'Newer description', instructions: 'Newer guide line' }))
      manager.viewVersion(first)
      await nextTick()
      assert.deepEqual([field('method-title').props.value, field('method-description').props.value, field('method-instructions').props.value], ['Old title', 'Old description', 'Old guide line'])
      assert.equal(field('method-title').props.readonly, true)
      assert.equal(field('method-description').props.readonly, true)
      assert.equal(field('method-instructions').props.readonly, true)
      assert.ok(textOf(byAgent(root, 'meta-summary')[0]!).includes('Old guide line'))
      manager.viewVersion(second)
      await nextTick()
      assert.deepEqual([field('method-title').props.value, field('method-description').props.value, field('method-instructions').props.value], ['Newer title', 'Newer description', 'Newer guide line'])
      // typing while viewing never reaches the draft
      ;(field('method-title').props.onInput as (event: unknown) => void)({ target: { value: 'hacked' } })
      assert.deepEqual([manager.draft.title, manager.draft.description, manager.draft.instructions], ['Draft title', 'Draft description', 'Draft guide'])
      ai.prompt.value = 'hello'
      assert.equal(ai.canGenerate.value, false, 'no model call while an old version is shown')
      ai.prompt.value = ''
      manager.viewVersion(null)
      await nextTick()
      assert.deepEqual([field('method-title').props.value, field('method-description').props.value, field('method-instructions').props.value], ['Draft title', 'Draft description', 'Draft guide'], 'the current draft values are restored')
      assert.equal(field('method-title').props.readonly, false)
      // the real history list still navigates
      click(all(byAgent(root, 'method-versions')[0]!).find((el) => el.props['data-version'] === 1))
      await nextTick()
      assert.equal(field('method-title').props.value, 'Original')
      assert.equal(svc.writes().length, 0)
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('shortcut chips (reference sendQuickPrompt) send once through the normal path with the full prompt; refine only prefills; both are blocked while busy or viewing history; the cost is disclosed', async () => {
    const svc = service()
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      const root = mountAll(manager, ai)
      await until(() => manager.history.value !== null, 'history')
      await nextTick()
      const chips = (): FNode[] => all(root).filter((el) => typeof el.props['data-cap'] === 'string')
      assert.deepEqual(chips().map((el) => textOf(el)), ['🔍 排查导图盲区', '✂️ 精简冗余步骤', '➕ 增加退货差评节点'])
      assert.ok(chips().every((el) => el.props.disabled === false))
      assert.ok(textOf(byAgent(root, 'method-ai-caps-note')[0]!).includes('计费'), 'the click-sends-immediately cost is disclosed next to the chips')
      assert.ok(String(chips()[0]!.props.title).includes('计费'))
      assert.equal(authoringCalls(svc).length, 0, 'rendering sends nothing')
      click(chips()[0])
      await until(() => authoringCalls(svc).length === 1, 'the chip send')
      assert.deepEqual(authoringCalls(svc)[0]!.body!.messages, [{ role: 'user', content: '帮我检查当前思维导图是否有遗漏的分析盲区？' }])
      assert.equal(authoringCalls(svc)[0]!.body!.confirmed, true)
      await nextTick()
      assert.ok(chips().every((el) => el.props.disabled === true), 'busy: chips are disabled')
      click(chips()[1])
      click(chips()[0])
      assert.equal(authoringCalls(svc).length, 1, 'exactly one call; a busy click is a no-op')
      svc.stream()!.push({ type: 'done', reply: 'Done.', candidate: proposalRaw(), methodId: 'm1', baseVersion: 2 })
      svc.stream()!.close()
      await until(() => !ai.generating.value, 'the reply')
      await nextTick()
      // proposal card: compared with the CURRENT diagram, never with the saved version
      const summary = all(root).find((el) => el.props['data-agent'] === 'method-diff-summary' && el.props['data-against'] === 'current')!
      assert.ok(textOf(summary).includes('当前导图') && !textOf(summary).includes('已保存版本'))
      // reference prefillFollowUp: fills, never sends
      click(byAgent(root, 'method-ai-refine')[0])
      assert.equal(ai.prompt.value, '关于刚才的方案，我还想在右侧财务分支加一个“退货率与差评异动”节点，帮我一起加上。')
      assert.equal(authoringCalls(svc).length, 1, 'refine does not call the model')
      ai.prompt.value = ''
      // history view blocks the shortcuts
      manager.viewVersion(manager.history.value![1]!)
      await nextTick()
      assert.ok(chips().every((el) => el.props.disabled === true))
      click(chips()[2])
      assert.equal(authoringCalls(svc).length, 1)
      assert.equal(svc.writes().filter((call) => call.url !== '/analysis/authoring').length, 0)
    } finally {
      dispose()
      svc.stub.restore()
    }
  })

  it('the save review says "compared with the saved version" while a proposal says "compared with the current diagram"', async () => {
    const svc = service()
    const { manager, ai, dispose } = setup(svc)
    try {
      await openM1(manager)
      const root = mountAll(manager, ai)
      manager.patchNode('a', { title: 'Scope 2' })
      await nextTick()
      click(byAgent(root, 'method-save-open')[0])
      await nextTick()
      const summary = all(byAgent(root, 'method-manual-diff')[0]!).find((el) => el.props['data-agent'] === 'method-diff-summary')!
      assert.equal(summary.props['data-against'], 'saved')
      assert.ok(textOf(summary).includes('已保存版本'))
      assert.ok(!textOf(summary).includes('当前导图'))
      assert.ok(zhMethods['agent.methods.diff.summaryCurrent'].includes('当前导图') && enMethods['agent.methods.diff.summaryCurrent'].includes('current diagram'))
    } finally {
      dispose()
      svc.stub.restore()
    }
  })
})

it('moves the method canvas in both axes by dragging empty space without intercepting node clicks', async () => {
  const svc = service()
  const { manager, ai, dispose } = setup(svc)
  try {
    await openM1(manager)
    const root = fnode('root')
    const analysis = useAgentAnalysis(() => false)
    const app = host.createApp(defineComponent({ render: () => h(AgentMethodManager, { state: manager, ai, analysis, model: 'Model X', aiAllowed: true }) }))
    app.mount(root)
    await nextTick()
    const stage = byAgent(root, 'canvas-stage')[0]! as FNode & { scrollLeft: number; scrollTop: number; setPointerCapture: (id: number) => void }
    let captured = 0
    Object.assign(stage, { scrollLeft: 120, scrollTop: 150, setPointerCapture: (id: number) => { captured = id } })
    const down = stage.props.onPointerdown as (event: unknown) => void
    const move = stage.props.onPointermove as (event: unknown) => void
    const up = stage.props.onPointerup as (event: unknown) => void
    down({ button: 0, pointerId: 1, clientX: 100, clientY: 100, target: { closest: () => null }, preventDefault: noop })
    move({ pointerId: 1, clientX: 60, clientY: 70 })
    assert.equal(captured, 1)
    assert.equal(stage.scrollLeft, 160)
    assert.equal(stage.scrollTop, 180)
    up({ pointerId: 1 })
    down({ button: 0, pointerId: 2, clientX: 100, clientY: 100, target: { closest: () => ({}) }, preventDefault: noop })
    move({ pointerId: 2, clientX: 0, clientY: 0 })
    assert.equal(stage.scrollLeft, 160)
    assert.equal(stage.scrollTop, 180)
    app.unmount()
  } finally { dispose(); svc.stub.restore() }
})
