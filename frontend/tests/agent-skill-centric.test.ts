// Skill-centric frontend (docs/agent/SKILL-CENTRIC-API.md): production parsers, pure helpers and request bodies. Offline only:
// every request goes to a stubbed fetch; no model, business, Embedding or service call is made.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fetchMemoryHistory, parseLibraryEntry, parseStreamFrame } from '../src/api/agent'
import { parseCardPreview, parseDraftSave, parsePackage, parseTaskContextEnvelope } from '../src/api/agentAssetParsers'
import { previewCards, saveAssetDraft, writeTaskContext } from '../src/api/agentAssets'
import { parseExecution, parseResourceTrace } from '../src/api/agentWorkspace'
import type { BusinessScope, Conversation, LibraryEntry, Message } from '../src/types/agent'
import type { KnowledgeBaseView } from '../src/types/agentWorkspace'
import type { SkillPackage } from '../src/types/agentAssets'
import { applyStreamFrame, emptyStream } from '../src/views/agent/agentModel'
import { resourcePhaseText, resourceRangeText, summarizeResources } from '../src/views/agent/agentResourceTrace'
import { reindexBlockReason, searchBlockReason } from '../src/views/agent/agentKnowledgeIndex'
import { emptyMemoryFields, memoryFieldsOf, memoryWriteExtras } from '../src/views/agent/agentLibrary'
import { useAgentLibrary } from '../src/views/agent/useAgentLibrary'
import { cardIssues, cardPayload, emptyCard } from '../src/views/agent/agentAssets'
import { applyImport, localChecks, planImport, SKILL_SECTIONS, skillTemplate } from '../src/views/agent/agentSkillPackage'
import { addTaskProduct, pinnableSkills, taskAccess, TASK_PRODUCTS_MAX } from '../src/views/agent/useAgentTaskContext'
import { CAPTURE_MAX, captureExcerpt, captureIssues, captureMemoryForm, capturePayload, captureSkillForm, capturedMessages, toggleCapture } from '../src/views/agent/agentCapture'
import { HUB_TABS, primaryTabOf, SUB_TABS, subTabsOf } from '../src/views/agent/agentNextModel'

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
const signal = new AbortController().signal
const scope: BusinessScope = { sourceAccount: 'acct', marketId: 'DE', asin: 'B012345678', endDate: '2026-11-05', displayCurrency: 'EUR' }
const trace = { kind: 'card', id: 'c1', version: 2, title: 'Card', producer: 'host', source: 'cards', offset: 0, count: 1, total: 3, more: true, recordedAt: '2026-11-13T00:00:00Z' }
const memory = (over: Record<string, unknown> = {}) => ({ id: 'm1', version: 2, title: 'Goal', summary: '', content: 'c', source: 's', scope: null, status: 'active', createdAt: 'a', updatedAt: 'b', activatedAt: 'b', ...over })
const card = { id: 'k1', version: 1, title: 'T', body: 'B', tags: [], targetType: 'general', targetId: '', market: '', source: 's', kind: 'fact', window: '', status: 'draft', createdAt: 'a', updatedAt: 'b', editedBy: 'u' }

describe('Skill-centric resource trace (API §3)', () => {
  it('parses the knowledge frame and keeps hint / read apart in the live state', () => {
    const frame = parseStreamFrame({ type: 'knowledge', phase: 'hint', source: trace })
    assert.equal(frame.type, 'knowledge')
    let state = applyStreamFrame(emptyStream(), frame)
    state = applyStreamFrame(state, parseStreamFrame({ type: 'knowledge', phase: 'read', source: { ...trace, offset: 1, count: 2, more: false } }))
    assert.deepEqual(state.resources?.map((item) => item.phase), ['hint', 'read'])
    assert.throws(() => parseStreamFrame({ type: 'knowledge', phase: 'cited', source: trace }), 'no third phase is accepted')
    assert.throws(() => parseResourceTrace({ ...trace, offset: 3 }, 'trace'), 'offset + count never exceeds total')
  })
  it('leaves an older execution without resources as unknown (not empty) and shows honest labels', () => {
    const base = { runId: 'r', startedAt: 'a', endedAt: 'b', elapsedMs: 1, status: 'completed', model: { channelId: 'c', modelId: 'm', thinkingLevel: 'auto' }, tools: [], skills: [], knowledgeSources: [] }
    assert.equal('resources' in parseExecution(base, 'e'), false)
    assert.equal(parseExecution({ ...base, resources: [trace] }, 'e').resources?.[0]?.phase, undefined, 'a saved record without phase stays unknown')
    assert.equal(resourcePhaseText('hint'), '提示（未读取）')
    assert.equal(resourcePhaseText('read'), '已读取片段')
    assert.equal(resourcePhaseText(undefined), '阶段未记录')
    assert.equal(resourceRangeText({ offset: 0, count: 1, total: 3, more: true }), '1–1 / 3 · 还有更多')
    assert.deepEqual(summarizeResources([{ ...parseResourceTrace(trace, 't'), phase: 'read' }, parseResourceTrace(trace, 't')]), { hint: 0, read: 1, unknown: 1 })
  })
})

describe('Skill packages schema 2 (API §1)', () => {
  const pkg = { id: 'p', version: 3, title: 'P', draftVersion: 3, draftPaths: ['SKILL.md'], publishedVersion: 2, enabled: true, auto: true, releases: [], source: 'manual', config: { description: 'd', triggers: [], access: 'none', collaborators: [], guides: [], runnable: true }, updatedAt: 'now' }
  it('defaults genuinely missing fields of an older host and validates the new ones', () => {
    const old = parsePackage(pkg)
    assert.equal(old.schemaVersion, 1); assert.deepEqual(old.directories, []); assert.equal(old.hasUnpublishedChanges, null); assert.equal(old.validation, null)
    const next = parsePackage({ ...pkg, schemaVersion: 2, directories: ['references', 'sops', 'diagrams', 'scripts'], hasUnpublishedChanges: true, validation: { valid: false, issues: [{ code: 'skillSection', path: 'SKILL.md', message: 'missing' }] } })
    assert.equal(next.validation?.issues[0]?.code, 'skillSection')
    assert.throws(() => parsePackage({ ...pkg, schemaVersion: 2, directories: ['references'] }), 'schema 2 always lists the fixed directories')
  })
  it('creates the seven-section template and plans an import that never deletes or flattens', () => {
    const files = skillTemplate('Demo')
    for (const section of SKILL_SECTIONS) assert.ok(files['SKILL.md']!.includes(`## ${section}`), section)
    assert.ok('skill.json' in files)
    assert.ok(localChecks({ 'SKILL.md': '# Only a title\n', 'skill.json': '{}' }, 2).length > 0, 'missing sections are diagnosed locally')
    const current = { 'SKILL.md': 'a', 'sops/x.md': 'keep' }
    const incoming = { 'SKILL.md': 'b', 'references/deep/y.md': 'new' }
    const plan = planImport(current, incoming, 2)
    assert.deepEqual(plan.added, ['references/deep/y.md']); assert.deepEqual(plan.conflicts, ['SKILL.md']); assert.deepEqual(plan.kept, ['sops/x.md'])
    assert.deepEqual(applyImport(current, incoming, []), { 'SKILL.md': 'a', 'sops/x.md': 'keep', 'references/deep/y.md': 'new' }, 'a conflict is replaced only when ticked')
    assert.equal(applyImport(current, incoming, ['SKILL.md'])['SKILL.md'], 'b')
  })
})

describe('Task context (API §2)', () => {
  it('parses the envelope, enforces five products and keeps product access to the original session mode', () => {
    assert.equal(parseTaskContextEnvelope({ task: null }), null)
    const task = parseTaskContextEnvelope({ task: { id: 't1', objective: 'Why?', status: 'inProgress', skillRef: { id: 'p', version: 2 }, products: [scope], updatedAt: 'now' } })
    assert.deepEqual(task?.skillRef, { id: 'p', version: 2 })
    assert.throws(() => parseTaskContextEnvelope({ task: { id: 't1', objective: 'x', status: 'inProgress', skillRef: null, products: Array(6).fill(scope), updatedAt: 'now' } }))
    const session = { id: 's', businessScope: null, dataAccess: 'none' } as unknown as Conversation
    assert.equal(taskAccess(null), 'nosession'); assert.equal(taskAccess(session), 'none')
    assert.equal(taskAccess({ ...session, businessScope: scope } as Conversation), 'asin')
    assert.equal(taskAccess({ ...session, dataAccess: 'workspace' } as unknown as Conversation), 'workspace')
    let list: BusinessScope[] = []
    for (let n = 0; n < TASK_PRODUCTS_MAX; n++) list = addTaskProduct(list, { ...scope, asin: `B01234567${n}` })!
    assert.equal(addTaskProduct(list, { ...scope, asin: 'B0123456ZZ' }), null, 'never more than five')
    assert.equal(addTaskProduct([scope], { ...scope }), null, 'no duplicates')
    const pkg = (over: Partial<SkillPackage>) => ({ enabled: true, publishedVersion: 1, config: { runnable: true }, ...over }) as SkillPackage
    assert.equal(pinnableSkills([pkg({}), pkg({ enabled: false }), pkg({ publishedVersion: null }), pkg({ config: { runnable: false } as SkillPackage['config'] })]).length, 1)
  })
  it('sends the frozen write body with confirmed:true and never retries a conflict', async () => {
    const stub = stubFetch(() => Response.json({ title: 'taskConflict', detail: 'changed' }, { status: 409 }))
    try {
      await assert.rejects(() => writeTaskContext('s 1', { action: 'update', expectedTaskId: 't1', skillRef: null, confirmed: true }, signal))
      assert.equal(stub.calls.length, 1)
      assert.deepEqual(stub.calls[0], { url: '/api/agent/sessions/s%201/task-context', method: 'POST', body: { action: 'update', expectedTaskId: 't1', skillRef: null, confirmed: true } })
    } finally { stub.restore() }
  })
})

describe('Knowledge (API §3 / §4)', () => {
  it('builds card bodies without inventing a summary or dates, and checks validity locally', () => {
    const body = cardPayload({ ...emptyCard(), title: 'T', body: 'B', source: 's', summary: '  ', validFrom: '', validTo: '' })
    assert.equal('summary' in body, false); assert.equal(body.validFrom, null); assert.equal(body.reviewAfter, null)
    assert.deepEqual(cardIssues({ ...emptyCard(), validFrom: '2026-11-02', validTo: '' }).length, 1)
    assert.deepEqual(cardIssues({ ...emptyCard(), validFrom: '2026-11-03', validTo: '2026-11-02' }).length, 1)
  })
  it('parses card preview and memories with purpose / validity / conversion state', () => {
    const preview = parseCardPreview({ items: [{ id: 'k1', version: 1, title: 'T', summary: 'S', summarySource: 'legacy-prefix', targetType: 'general', targetId: '', market: '', kind: 'fact', tags: [], source: 's', reviewDue: true, matchedProducts: ['B012345678'] }], total: 1, products: [scope] })
    assert.equal(preview.items[0]?.summarySource, 'legacy-prefix'); assert.equal(preview.items[0]?.validFrom, null)
    const legacy = parseLibraryEntry(memory(), 'memories')
    assert.equal('purpose' in legacy, false, 'an old record keeps its exact shape')
    assert.deepEqual(memoryFieldsOf(legacy as LibraryEntry), { purpose: 'preference', validFrom: '', validTo: '', keepActive: false })
    assert.throws(() => parseLibraryEntry(memory({ purpose: 'goal' }), 'memories'), 'a goal always has a window')
    assert.equal(parseLibraryEntry(memory({ purpose: 'goal', validFrom: '2026-11-01', validTo: '2026-11-30' }), 'memories').purpose, 'goal')
    const text = parseLibraryEntry({ ...memory(), convertedTo: { id: 'pkg', version: 1, state: 'pending' } }, 'skills')
    assert.deepEqual(text.convertedTo, { id: 'pkg', version: 1, state: 'pending' })
  })
  it('sends only changed memory fields and keepActive only when explicitly ticked', () => {
    assert.deepEqual(memoryWriteExtras(emptyMemoryFields(), emptyMemoryFields()), { extras: {}, issues: [] })
    assert.equal(memoryWriteExtras({ ...emptyMemoryFields(), purpose: 'goal' }, emptyMemoryFields()).issues.length, 1)
    const goal = memoryWriteExtras({ purpose: 'goal', validFrom: '2026-11-01', validTo: '2026-11-30', keepActive: true }, emptyMemoryFields())
    assert.deepEqual(goal, { extras: { purpose: 'goal', validFrom: '2026-11-01', validTo: '2026-11-30', keepActive: true }, issues: [] })
    assert.equal(memoryWriteExtras({ ...emptyMemoryFields(), validFrom: '2026-02-30', validTo: '2026-03-01' }, emptyMemoryFields()).issues.length, 1, 'not a real day')
  })
  it('an edit of an ACTIVE memory with keepActive expects an active answer; history is a GET', async () => {
    const stub = stubFetch((call) => {
      if (call.method === 'GET' && call.url.endsWith('/library/memories')) return Response.json({ items: [memory()] })
      if (call.method === 'PUT') return Response.json(memory({ version: 3 }))
      if (call.url.endsWith('/history')) return Response.json({ items: [memory({ version: 1, status: 'draft', activatedAt: null }), memory()] })
      throw new Error(`unexpected ${call.method} ${call.url}`)
    })
    try {
      const state = useAgentLibrary({ collection: 'memories', session: () => null, scope: () => null, locked: () => false })
      await state.load()
      state.startEdit(state.list.value!.items[0]!)
      state.draft.content = 'changed'
      state.memory.keepActive = true
      await state.save()
      const put = stub.calls.find((call) => call.method === 'PUT')!
      assert.equal(put.body!.keepActive, true); assert.equal('purpose' in put.body!, false, 'unchanged fields are not resent')
      assert.equal(state.list.value!.items[0]!.status, 'active'); assert.equal(state.error.value, '')
      await state.loadHistory(state.list.value!.items[0]!)
      assert.equal(stub.calls.at(-1)!.url, '/api/agent/library/memories/m1/history'); assert.equal(stub.calls.at(-1)!.method, 'GET')
      assert.equal(state.history.value?.items.length, 2)
      assert.equal((await fetchMemoryHistory('m1', signal)).length, 2)
    } finally { stub.restore() }
  })
  it('states index readiness honestly', () => {
    const view = { revision: 1, libraries: [], documents: [], supportedExtensions: [], limits: { maxDocuments: 1, maxDocumentCharacters: 1, maxTotalCharacters: 1 }, embedding: { enabled: true, baseUrl: 'x', modelId: 'm', dimensions: 3, hasKey: true, configured: true }, index: { status: 'ready', jobId: null, completed: 0, total: 0, indexedAt: null, modelId: 'm', dimensions: 3, error: null } } as KnowledgeBaseView
    assert.equal(searchBlockReason(view), null)
    assert.match(searchBlockReason({ ...view, embedding: { ...view.embedding, configured: false } })!, /模型设置/)
    assert.match(searchBlockReason({ ...view, index: { ...view.index, status: 'needs-rebuild' } })!, /重建/)
    assert.match(reindexBlockReason(view, false)!, /文档/, 'no live documents')
  })
})

describe('Capture from chat (API §5)', () => {
  const messages = [{ id: 'u1', role: 'user', text: 'Q'.repeat(1300), thinking: '', timestamp: 'a' }, { id: 'a1', role: 'assistant', text: 'A', thinking: '', timestamp: 'b' }] as Message[]
  it('bounds the selection and the excerpt and keeps transcript order', () => {
    let ids: string[] = []
    for (let n = 0; n < CAPTURE_MAX; n++) ids = toggleCapture(ids, `m${n}`).selected
    assert.equal(toggleCapture(ids, 'extra').limited, true)
    assert.deepEqual(toggleCapture(['a', 'b'], 'a').selected, ['b'])
    assert.deepEqual(capturedMessages(messages, ['a1', 'u1', 'zz']).map((item) => item.id), ['u1', 'a1'])
    assert.match(captureExcerpt(messages), /已截断，原文 1300 字/)
  })
  it('builds the exact draft payloads: schema 2 + conversation provenance; memory scope only when chosen', () => {
    const skill = { ...captureSkillForm('Demo', 'excerpt'), id: 'demo' }
    assert.deepEqual(captureIssues('skill', skill), [])
    const request = capturePayload('skill', skill, { sessionId: 's1', messageIds: ['u1'], taskIds: [] }, cardPayload)
    assert.equal(request.target, 'skill')
    if (request.target === 'skill') {
      assert.equal(request.payload.schemaVersion, 2); assert.deepEqual(request.payload.directories, ['references', 'sops', 'diagrams', 'scripts'])
      assert.deepEqual(request.payload.provenance, { kind: 'conversation', sessionId: 's1', messageIds: ['u1'] })
    }
    const workspace = capturePayload('memory', captureMemoryForm('T', 'c'), { sessionId: 's1', messageIds: ['u1'], taskIds: [] }, cardPayload)
    assert.equal('sessionId' in workspace.payload, false)
    const business = capturePayload('memory', { ...captureMemoryForm('T', 'c'), scopeMode: 'business' }, { sessionId: 's1', messageIds: ['u1'], taskIds: [] }, cardPayload)
    assert.deepEqual(business.payload, { title: 'T', summary: '', content: 'c', source: '对话沉淀', purpose: 'preference', validFrom: null, validTo: null, scopeMode: 'business', sessionId: 's1' })
    assert.equal(captureIssues('memory', { ...captureMemoryForm('T', 'c'), purpose: 'goal' }).length, 1)
  })
  it('saves once with confirmed:true and accepts only a host answer that published and enabled nothing', async () => {
    const stub = stubFetch(() => Response.json({ target: 'card', saved: true, published: false, enabled: false, resource: card }))
    try {
      const result = await saveAssetDraft({ target: 'card', payload: cardPayload({ ...emptyCard(), title: 'T', body: 'B', source: 's' }), sessionId: 's1', messageIds: ['u1'] }, signal)
      assert.equal(result.target, 'card')
      assert.equal(stub.calls.length, 1)
      assert.equal(stub.calls[0]!.url, '/api/agent/assets/drafts')
      assert.equal(stub.calls[0]!.body!.confirmed, true); assert.deepEqual(stub.calls[0]!.body!.messageIds, ['u1'])
    } finally { stub.restore() }
    assert.throws(() => parseDraftSave({ target: 'card', saved: true, published: true, enabled: false, resource: card }, 'card'))
    assert.throws(() => parseDraftSave({ target: 'card', saved: true, published: false, enabled: false, resource: { ...card, status: 'active' } }, 'card'))
    assert.throws(() => parseDraftSave({ target: 'skill', saved: true, published: false, enabled: false, resource: card }, 'card'), 'target must match the request')
  })
  it('previews cards with the frozen body', async () => {
    const stub = stubFetch(() => Response.json({ items: [], total: 0, products: [] }))
    try {
      await previewCards('s1', '  ', signal)
      assert.deepEqual(stub.calls[0]!.body, { sessionId: 's1' })
      await previewCards('s1', ' price ', signal)
      assert.deepEqual(stub.calls[1]!.body, { sessionId: 's1', query: 'price' })
    } finally { stub.restore() }
  })
})

describe('Skill-centric navigation (API §6)', () => {
  it('shows packages as the ordinary Skills, legacy text / methods behind one compatibility tab, and four knowledge sections', () => {
    assert.deepEqual(HUB_TABS.skills.map((tab) => tab.name), ['packages', 'skills'])
    assert.deepEqual(HUB_TABS.knowledge.map((tab) => tab.name), ['cards', 'documents', 'memory', 'embedding'])
    assert.deepEqual(SUB_TABS.compat.map((tab) => tab.name), ['skills', 'methods'])
    assert.deepEqual(SUB_TABS.agreements.map((tab) => tab.name), ['memory', 'knowledge'], 'memories and scoped knowledge stay separate stores')
    assert.equal(primaryTabOf('methods'), 'skills'); assert.equal(primaryTabOf('knowledge'), 'memory'); assert.equal(primaryTabOf('cards'), 'cards')
    assert.deepEqual(subTabsOf('packages'), [])
  })
})
