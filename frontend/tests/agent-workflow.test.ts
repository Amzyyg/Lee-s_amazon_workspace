// Workflow Library + Task Workspace (docs/agent/WORKFLOW-WORKSPACE-API.md): production parsers, composables and components against
// controlled offline fetch fixtures only (a DOM-less Vue host, no browser, no service, no model). Passing does NOT prove the real
// backend, real model runs or the visual layout.
import assert from 'node:assert/strict'
import { it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick, shallowRef, ref, vShow, withDirectives, type Component } from 'vue'
import { parseEventPage, parseFileContent, parseTask, parseTemplateList, workflowDownloadUrl } from '../src/api/agentWorkflow'
import { useWorkflowLibrary } from '../src/views/agent/workflow/useWorkflowLibrary'
import { useWorkflowQuestionSet } from '../src/views/agent/workflow/useWorkflowQuestionSet'
import { useWorkflowTask } from '../src/views/agent/workflow/useWorkflowTask'
import { addSupplementary, buildTimeline, groupTimeline, isArtifactExpired, isOutcomeEvent, processSummary, progressOf, questionSetContent, questionSetDraft, top5Questions, usedBytes } from '../src/views/agent/workflow/workflowModel'
import { useWorkflowSelection } from '../src/views/agent/workflow/useWorkflowSelection'
import WorkflowChat from '../src/views/agent/workflow/WorkflowChat.vue'
import WorkflowArtifactPreview from '../src/views/agent/workflow/WorkflowArtifactPreview.vue'
import WorkflowLibrary from '../src/views/agent/workflow/WorkflowLibrary.vue'
import WorkflowQuestionSet from '../src/views/agent/workflow/WorkflowQuestionSet.vue'
import WorkflowTaskWorkspace from '../src/views/agent/workflow/WorkflowTaskWorkspace.vue'
import WorkflowArtifactList from '../src/views/agent/workflow/WorkflowArtifactList.vue'

// ---------------------------------------------------------------- synthetic fixtures (shapes from the frozen contract)

const SEL = { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' as const }
const T0 = '2026-11-19T00:00:00.000Z'
const runtime = (over: Record<string, unknown> = {}) => ({ available: true, reason: null, executionMode: 'restricted-builtin', limits: { maxInputBytes: 64, maxTaskBytes: 1000, maxPreviewChars: 100 }, ...over })
const template = {
  id: 'alexa-research', version: 1, title: 'Alexa 调研', description: '选题、问答、报告',
  inputRoles: [
    { role: 'questions', label: '原始问题', requiredFor: 'select', optional: false },
    { role: 'market', label: '市场问答', requiredFor: 'report', optional: false },
    { role: 'own', label: '自身问答', requiredFor: 'report', optional: true },
  ],
  steps: [
    { id: 'select', title: '选题', kind: 'analysis', description: 'd-select' },
    { id: 'answers', title: '问答', kind: 'upload', description: 'd-answers' },
    { id: 'report', title: '报告', kind: 'analysis', description: 'd-report' },
  ],
  outputRoles: ['top5_original', 'top5_zh', 'report_md', 'report_html'],
}
// expiresAt is far in the future by default so fixtures never expire on the real clock; expiry tests set it explicitly.
const FAR = '2099-01-01T00:00:00.000Z'
const artifact = (id: string, role: string, over: Record<string, unknown> = {}) => ({ id, role, name: `${role}.json`, mediaType: 'application/json', bytes: 10, version: 1, createdAt: T0, expiresAt: FAR, expiredAt: null, producerRunId: null, parentIds: [], status: 'ready', frozen: false, ...over })
const run = (id: string, stepId: string, over: Record<string, unknown> = {}) => ({ id, stepId, attempt: 1, status: 'running', phase: 'prepare', inputArtifactIds: [], outputArtifactIds: [], selection: SEL, agentTaskId: null, agentRunId: null, startedAt: T0, endedAt: null, error: null, progress: { message: '', completed: null, total: null }, ...over })
const steps = [
  { id: 'select', title: '选题', kind: 'analysis', status: 'ready', latestRunId: null, note: null },
  { id: 'answers', title: '问答', kind: 'upload', status: 'pending', latestRunId: null, note: null },
  { id: 'report', title: '报告', kind: 'analysis', status: 'pending', latestRunId: null, note: null },
]
const task = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 't1', templateId: 'alexa-research', templateVersion: 1, title: 'Task', revision: 1, status: 'active', phase: 'select', createdAt: T0, updatedAt: T0, activeRunId: null, sessionId: null, selection: null, inputRefs: { questions: null, market: null, own: null }, questionSetArtifactId: null, steps, artifacts: [], runs: [], messages: [], ...over })
const event = (sequence: number, kind: string, over: Record<string, unknown> = {}) => ({ sequence, runId: 'r1', stepId: 'select', kind, phase: 'semantic', message: '', completed: null, total: null, createdAt: T0, ...over })
const EMPTY_PAGE = { events: [], next: 0, hasMore: false }
/** Exact backend paging: exclusive `after`, at most 100 per page, next = last returned sequence (or after), hasMore. */
function eventPage(url: string, list: ReadonlyArray<{ sequence: number }>): Response {
  const after = Number(new URL(url, 'http://local').searchParams.get('after') ?? '0')
  const events = list.filter((item) => item.sequence > after).slice(0, 100)
  const next = events.length ? events[events.length - 1]!.sequence : after
  return json({ events, next, hasMore: list.some((item) => item.sequence > next) })
}

interface Call { url: string; method: string; body: Record<string, unknown> | null }
function withFetch(handler: (call: Call) => Response | Promise<Response>): { calls: Call[]; restore: () => void } {
  const calls: Call[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(url), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null }
    calls.push(call)
    return handler(call)
  }) as typeof fetch
  return { calls, restore: () => { globalThis.fetch = original } }
}
const json = (body: unknown, status = 200): Response => Response.json(body, { status })
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 400; i += 1) { await nextTick(); if (check()) return; await sleep(1) }
  assert.fail('expected state not reached')
}
const writes = (calls: Call[]): Call[] => calls.filter((call) => call.method !== 'GET')

// ---------------------------------------------------------------- DOM-less host (same approach as agent-skill-centric-mounted.test.ts)

class HostDocument { activeElement = null }
// `listeners` records DOM listeners added by Vue directives (e.g. v-model on a checkbox) so a test can fire them explicitly.
interface FNode { tag: string; props: Record<string, unknown>; text: string; parent: FNode | null; children: FNode[]; value: unknown; checked: boolean; selected: boolean; options: FNode[]; open: boolean; style: Record<string, string>; listeners: Record<string, Array<(event: unknown) => void>>; close: () => void; showModal: () => void; addEventListener: (type: string, fn: (event: unknown) => void) => void; removeEventListener: () => void; getRootNode: () => object }
const noop = (): void => {}
const make = (tag: string, text = ''): FNode => { const n = { tag, props: {}, text, parent: null, children: [], value: '', checked: false, selected: false, open: false, style: {}, listeners: {}, close: noop, showModal: noop, addEventListener: noop, removeEventListener: noop, getRootNode: () => new HostDocument() } as unknown as FNode; n.addEventListener = (type, fn) => { (n.listeners[type] ??= []).push(fn) }; n.close = () => { n.open = false }; n.showModal = () => { n.open = true }; Object.defineProperty(n, 'options', { get: () => all(n).filter((x) => x.tag === 'option') }); return n }
function insert(el: FNode, parent: FNode, anchor?: FNode | null): void { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1); el.parent = parent; const at = anchor ? parent.children.indexOf(anchor) : -1; parent.children.splice(at < 0 ? parent.children.length : at, 0, el) }
const host = createRenderer<FNode, FNode>({ createElement: (tag) => make(tag), createText: (t) => make('#text', t), createComment: (t) => make('#comment', t), setText: (n, t) => { n.text = t }, setElementText: (n, t) => { n.children = t ? [Object.assign(make('#text', t), { parent: n })] : [] }, patchProp: (n, k, _a, v) => { n.props[k] = v; if (k === 'value') n.value = v }, parentNode: (n) => n.parent, nextSibling: (n) => n.parent?.children[n.parent.children.indexOf(n) + 1] ?? null, insert, remove: (n) => { if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null }, insertStaticContent: (t, p, a) => { const n = make('#static', t); insert(n, p, a); return [n, n] }, setScopeId: noop })
const all = (root: FNode): FNode[] => [root, ...root.children.flatMap(all)]
const text = (n: FNode): string => n.text + n.children.map(text).join('')
const by = (root: FNode, id: string): FNode | undefined => all(root).find((n) => n.props['data-agent'] === id)
function invoke(n: FNode | undefined, eventName = 'onClick', value: unknown = { preventDefault: noop, stopPropagation: noop }): unknown { assert.ok(n, 'control exists'); const handler = n.props[eventName]; assert.ok(handler, `${eventName} handler exists`); return Array.isArray(handler) ? handler.map((fn) => (fn as (x: unknown) => unknown)(value)) : (handler as (x: unknown) => unknown)(value) }
function mount(component: Component, props: Record<string, unknown>): { root: FNode; cleanup: () => void } {
  const root = make('root'), errors: unknown[] = [], doc = Object.getOwnPropertyDescriptor(globalThis, 'Document')
  Object.defineProperty(globalThis, 'Document', { value: HostDocument, configurable: true })
  const app = host.createApp(component, props)
  app.config.warnHandler = noop
  app.config.errorHandler = (error) => errors.push(error)
  app.mount(root)
  return { root, cleanup: () => { app.unmount(); if (doc) Object.defineProperty(globalThis, 'Document', doc); else Reflect.deleteProperty(globalThis, 'Document'); assert.deepEqual(errors, [], 'no render errors') } }
}

// ---------------------------------------------------------------- parsers

it('parses templates/runtime strictly and rejects a task whose activeRunId is not one of its runs or that omits a nullable field', () => {
  const list = parseTemplateList({ items: [template], runtime: runtime({ available: false, reason: 'python missing' }) })
  assert.equal(list.items[0]!.inputRoles[2]!.optional, true)
  assert.equal(list.runtime.reason, 'python missing')
  assert.throws(() => parseTask(task({ activeRunId: 'ghost' })), /activeRunId/)
  assert.throws(() => parseTask(task({ inputRefs: { questions: null, market: null } })), /inputRefs\.own/)
  assert.throws(() => parseEventPage({ events: [event(2, 'progress'), event(1, 'status')], next: 2, hasMore: false }, 0), /ascending/)
  assert.throws(() => parseEventPage({ events: [event(3, 'progress')], next: 3, hasMore: false }, 3), /ascending sequences after 3/, 'after is exclusive')
  assert.throws(() => parseEventPage({ events: [event(4, 'progress')], next: 5, hasMore: false }, 3), /last returned sequence/)
  assert.deepEqual(parseEventPage({ events: [], next: 3, hasMore: false }, 3).next, 3)
  assert.equal(parseFileContent({ artifact: artifact('a1', 'report_md'), content: 'abc', truncated: true, totalChars: 9 }).totalChars, 9)
  assert.throws(() => parseFileContent({ artifact: artifact('a1', 'report_md'), content: 'abc', truncated: false, totalChars: 9 }), /totalChars/)
  assert.throws(() => parseFileContent({ artifact: artifact('a1', 'report_md'), content: 'abc' }), /truncated/)
  assert.equal(workflowDownloadUrl('t 1', 'a/1'), '/api/agent/workflows/tasks/t%201/files/a%2F1/download')
})

// ---------------------------------------------------------------- library

it('library: real templates + runtime reason stay visible, archived tasks are only under their filter, create posts exactly the contract body once', async () => {
  const f = withFetch((call) => {
    if (call.url.endsWith('/workflows/templates')) return json({ items: [template], runtime: runtime({ available: false, reason: 'python missing' }) })
    if (call.url.endsWith('/workflows/tasks') && call.method === 'GET') return json({ items: [task(), task({ id: 't2', title: 'Old', status: 'archived' })] })
    if (call.url.endsWith('/workflows/tasks') && call.method === 'POST') return json({ title: 'workflowInvalidInput', detail: 'title too long' }, 400)
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  let opened: string | null = null
  const m = mount(WorkflowLibrary, { onOpen: (id: string) => { opened = id } })
  try {
    await until(() => by(m.root, 'workflow-templates') !== undefined && by(m.root, 'workflow-tasks') !== undefined)
    assert.match(text(by(m.root, 'workflow-runtime-off')!), /python missing/)
    const card = text(by(m.root, 'workflow-templates')!)
    for (const label of ['原始问题', '市场问答', '自身问答', '可选', '选题', '问答', '报告', 'report_html']) assert.ok(card.includes(label), label)
    assert.equal(all(by(m.root, 'workflow-tasks')!).filter((n) => n.props['data-agent'] === 'workflow-task-open').length, 1, 'archived task hidden under "all"')
    invoke(by(m.root, 'workflow-create-open'))
    await nextTick()
    const form = all(m.root).find((n) => n.tag === 'form')
    await invoke(form, 'onSubmit')
    await until(() => text(m.root).includes('title too long'))
    const posts = writes(f.calls)
    assert.equal(posts.length, 1, 'no automatic retry')
    assert.deepEqual(posts[0]!.body, { templateId: 'alexa-research', templateVersion: 1, title: 'Alexa 调研' })
    assert.equal(opened, null, 'a rejected create never navigates')
  } finally { m.cleanup(); f.restore() }
})

it('library composable: a successful create returns the server task', async () => {
  const f = withFetch((call) => (call.method === 'POST' ? json({ task: task({ id: 'new1', title: 'Mine' }) }, 201) : json({})))
  try {
    const lib = useWorkflowLibrary()
    const created = await lib.create(parseTemplateList({ items: [template], runtime: runtime() }).items[0]!, '  Mine  ')
    assert.equal(created?.id, 'new1')
    assert.equal(f.calls[0]!.body!.title, 'Mine')
  } finally { f.restore() }
})

// ---------------------------------------------------------------- task workspace state

it('inputs: runtime limits and JSON validity are checked before any request; upload sends only role/name/text; optional own is cleared by PUT inputs', async () => {
  let current = task()
  const history: Array<Record<string, unknown> & { sequence: number }> = []
  const f = withFetch((call) => {
    if (call.url.endsWith('/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1') && call.method === 'GET') return json({ task: current })
    if (call.url.endsWith('/tasks/t1/files') && call.method === 'POST') {
      current = task({ revision: 2, artifacts: [artifact('own1', 'own')], inputRefs: { questions: null, market: null, own: 'own1' } })
      history.push(event(1, 'input', { runId: null, stepId: 'answers', phase: 'answers', message: '已上传并绑定：own.json；仅保存文件，尚未调用模型。', artifactIds: ['own1'] }))
      return json({ task: current, artifact: artifact('own1', 'own') }, 201)
    }
    if (call.url.endsWith('/tasks/t1/inputs')) { current = task({ revision: 3, artifacts: [artifact('own1', 'own')] }); return json({ task: current }) }
    if (call.url.includes('/events')) return eventPage(call.url, history)
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const state = useWorkflowTask('t1', { pollMs: 1 })
  try {
    await state.load()
    await state.chooseFile('own', new File(['x'.repeat(65)], 'big.json'))
    assert.match(state.fileErrors.own, /超过单文件上限/)
    await state.chooseFile('own', new File(['{"a":'], 'broken.json'))
    assert.match(state.fileErrors.own, /不是有效的 JSON/)
    assert.doesNotMatch(state.fileErrors.own, /"a"/, 'file content is never echoed')
    await state.chooseFile('own', new File(['[]'], 'notes.txt'))
    assert.match(state.fileErrors.own, /\.json/)
    assert.equal(writes(f.calls).length, 0, 'invalid files never reach the network')
    await state.chooseFile('own', new File(['[{"asin":"B0X"}]'], 'own.json'))
    assert.equal(state.pending.own?.name, 'own.json')
    assert.equal(await state.upload('own'), true)
    await until(() => state.events.value.length === 1)
    const uploaded = buildTimeline(state.task.value!, state.events.value)
    assert.equal(uploaded.length, 1)
    assert.equal(uploaded[0]!.type === 'event' && uploaded[0]!.event.kind, 'input', 'the upload is a timeline input event (runId null)')
    assert.equal(f.calls.some((call) => call.url.endsWith('/runs') || call.url.endsWith('/chat')), false, 'upload alone never starts a model run or chat')
    assert.deepEqual(f.calls.find((call) => call.method === 'POST')!.body, { revision: 1, role: 'own', name: 'own.json', content: '[{"asin":"B0X"}]' })
    assert.equal(state.pending.own, null)
    assert.equal(state.task.value?.inputRefs.own, 'own1')
    assert.equal(await state.bind('own', null), true)
    assert.deepEqual(f.calls.find((call) => call.method === 'PUT')!.body, { revision: 2, bindings: { own: null } })
    await sleep(20)
    const reads = f.calls.filter((call) => call.url.includes('/events')).length
    assert.ok(reads >= 2, 'event history read on load and again after successful inputs')
    await sleep(20)
    assert.equal(f.calls.filter((call) => call.url.includes('/events')).length, reads, 'no continuous polling without activeRunId')
  } finally { state.dispose(); f.restore() }
})

it('question set: the table edits the collection question only, a 409 keeps the local draft and reloads the snapshot by GET', async () => {
  const content = { schema_version: 1, status: 'draft', question_set_id: 'qs', question_set_version: '1', questions: [{ question_id: 'common-01', question_kind: 'common', origin: 'top5', source_question: 'Original words?', collection_question: 'Original words?', rewrite_note: '', conditions: '', extra: 7 }] }
  const qsTask = task({ questionSetArtifactId: 'qs1', artifacts: [artifact('qs1', 'question_set')] })
  let taskGets = 0
  const f = withFetch((call) => {
    if (call.url.endsWith('/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1') && call.method === 'GET') { taskGets += 1; return json({ task: { ...qsTask, revision: taskGets } }) }
    if (call.url.endsWith('/files/qs1')) { const text = JSON.stringify(content); return json({ artifact: artifact('qs1', 'question_set'), content: text, truncated: false, totalChars: text.length }) }
    if (call.url.endsWith('/question-set')) return json({ title: 'workflowConflict', detail: 'revision changed' }, 409)
    if (call.url.includes('/events')) return json(EMPTY_PAGE)
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const state = useWorkflowTask('t1', { pollMs: 1 })
  const qs = useWorkflowQuestionSet('t1', state)
  try {
    await state.load()
    await qs.load()
    const row = qs.draft.value!.rows[0]!
    row.collectionQuestion = 'Neutral rewritten question?'
    row.rewriteNote = 'removed model name'
    qs.markDirty()
    assert.equal(await qs.save(false), false)
    const put = f.calls.find((call) => call.method === 'PUT')!
    const sent = (put.body!.content as { questions: Array<Record<string, unknown>> }).questions[0]!
    assert.equal(sent.source_question, 'Original words?', 'raw source question is never rewritten')
    assert.equal(sent.collection_question, 'Neutral rewritten question?')
    assert.equal(sent.extra, 7, 'unknown keys are preserved')
    assert.equal(put.body!.frozen, false)
    await until(() => taskGets >= 2)
    assert.match(state.notice.value, /修订冲突/)
    assert.equal(qs.dirty.value, true)
    assert.equal(qs.draft.value!.rows[0]!.collectionQuestion, 'Neutral rewritten question?', 'draft retained after conflict')
    assert.equal(writes(f.calls).length, 1, 'no automatic retry')
  } finally { qs.dispose(); state.dispose(); f.restore() }
})

it('question set model: an added supplementary question has no fabricated source question', () => {
  const draft = questionSetDraft({ questions: [{ question_id: 'common-01', source_question: 'Q?', collection_question: 'Q?' }] })!
  addSupplementary(draft)
  const out = questionSetContent(draft) as { questions: Array<Record<string, unknown>> }
  assert.deepEqual(out.questions.map((q) => [q.question_id, q.question_kind, q.source_question]), [['common-01', '', 'Q?'], ['supplementary-01', 'supplementary', null]])
})

it('run: POST carries requestKey/selection/confirmed; events are polled while activeRunId, real counts are shown, polling stops when the run ends', async () => {
  let current = task({ inputRefs: { questions: 'q1', market: null, own: null }, artifacts: [artifact('q1', 'questions')] })
  let eventCalls = 0
  let started = false
  const f = withFetch((call) => {
    if (call.url.endsWith('/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1') && call.method === 'GET') return json({ task: current })
    if (call.url.endsWith('/tasks/t1/runs')) { started = true; current = { ...current, activeRunId: 'r1', runs: [run('r1', 'select')] }; return json({ task: current, run: run('r1', 'select') }, 202) }
    if (call.url.includes('/events?after=0')) { eventCalls += 1; return json(started ? { events: [event(1, 'progress', { message: '批次 1/3', completed: 1, total: 3 })], next: 1, hasMore: false } : EMPTY_PAGE) }
    if (call.url.includes('/events?after=1')) {
      eventCalls += 1
      current = { ...current, activeRunId: null, runs: [run('r1', 'select', { status: 'completed', endedAt: '2026-11-19T00:01:05.000Z', outputArtifactIds: ['top1'] })], artifacts: [artifact('q1', 'questions'), artifact('top1', 'top5_zh', { producerRunId: 'r1' })] }
      return json({ events: [event(2, 'status', { phase: 'done', message: '完成' })], next: 2, hasMore: false })
    }
    if (call.url.includes('/events?after=2')) { eventCalls += 1; return json({ events: [], next: 2, hasMore: false }) }
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const state = useWorkflowTask('t1', { pollMs: 1 })
  try {
    await state.load()
    assert.equal(await state.startRun('select', SEL, '  focus batteries '), true)
    const post = writes(f.calls)[0]!
    assert.equal(typeof post.body!.requestKey, 'string')
    assert.deepEqual({ ...post.body, requestKey: 'k' }, { revision: 1, requestKey: 'k', stepId: 'select', selection: SEL, instruction: 'focus batteries', confirmed: true })
    await until(() => state.events.value.length >= 1)
    const view = progressOf(state.task.value!.runs[0]!, state.events.value, Date.parse('2026-11-19T00:00:30.000Z'))
    assert.equal(view.count, '1 / 3')
    assert.equal(view.elapsedMs, 30_000)
    await until(() => state.task.value?.activeRunId === null)
    // After the terminal snapshot the remaining page(s) are drained once (after=2), then observing stops.
    await until(() => f.calls.some((call) => call.url.includes('/events?after=2')))
    await sleep(10)
    const settled = eventCalls
    await sleep(20)
    assert.equal(eventCalls, settled, 'polling stopped after the run ended')
    assert.equal(writes(f.calls).length, 1, 'only the one explicit POST')
    assert.equal(state.task.value?.artifacts.some((item) => item.role === 'top5_zh'), true)
  } finally { state.dispose(); f.restore() }
})

it('reopen + leave: GET-only reattach, dispose stops polling and drops a late response without any POST replay or cancel', async () => {
  let release: (() => void) | null = null
  const running = task({ activeRunId: 'r1', runs: [run('r1', 'report')] })
  const f = withFetch((call) => {
    if (call.url.endsWith('/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1')) return json({ task: running })
    if (call.url.includes('/events')) return new Promise<Response>((resolve) => { release = () => resolve(json({ events: [event(1, 'status', { stepId: 'report' })], next: 1, hasMore: false })) })
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const state = useWorkflowTask('t1', { pollMs: 1 })
  try {
    await state.load()
    await until(() => release !== null)
    const before = f.calls.length
    state.dispose()
    release!()
    await sleep(20)
    assert.equal(f.calls.length, before, 'nothing is requested after leaving')
    assert.equal(state.events.value.length, 0, 'the late events page was dropped')
    assert.equal(writes(f.calls).length, 0, 'no POST replay and no cancel on leave')
  } finally { state.dispose(); f.restore() }
})

it('uncertain run POST: no automatic retry, the task is re-read by GET and an explicit repeat reuses the same requestKey', async () => {
  let posts = 0
  let taskGets = 0
  const f = withFetch((call) => {
    if (call.url.endsWith('/templates')) return json({ items: [template], runtime: runtime() })
    // The GET after the unknown outcome reports a NEWER revision; the retained submit must still resend its original payload.
    if (call.url.endsWith('/tasks/t1') && call.method === 'GET') { taskGets += 1; return json({ task: task({ revision: taskGets }) }) }
    if (call.url.endsWith('/runs')) { posts += 1; if (posts === 1) throw new TypeError('fetch failed'); return json({ task: task({ activeRunId: 'r1', runs: [run('r1', 'report')] }), run: run('r1', 'report') }, 202) }
    if (call.url.includes('/events')) return json({ events: [], next: 0, hasMore: false })
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const state = useWorkflowTask('t1', { pollMs: 1 })
  try {
    await state.load()
    assert.equal(await state.startRun('report', SEL, ''), false)
    assert.equal(state.runUncertain.value, true)
    await until(() => taskGets >= 2)
    await sleep(10)
    assert.equal(posts, 1, 'no automatic retry')
    assert.equal(state.task.value?.revision, 2, 'the newer snapshot was applied meanwhile')
    assert.equal(await state.startRun('report', SEL, ''), true)
    const [first, second] = f.calls.filter((call) => call.url.endsWith('/runs'))
    assert.deepEqual(second!.body, first!.body, 'exact original payload (same requestKey AND original revision)')
    assert.equal(second!.body!.revision, 1)
    assert.equal(first!.body!.instruction, undefined, 'empty instruction is omitted')
  } finally { state.dispose(); f.restore() }
})

it('chat: posts message, selection, optional artifact and confirmed; persisted messages come from the task snapshot', async () => {
  const reportTask = task({ phase: 'report', artifacts: [artifact('md1', 'report_md', { name: 'report.md', mediaType: 'text/markdown' })] })
  const f = withFetch((call) => {
    if (call.url.endsWith('/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1') && call.method === 'GET') return json({ task: reportTask })
    if (call.url.endsWith('/chat')) return json({ task: { ...reportTask, messages: [{ id: 'u1', role: 'user', content: 'Why?', createdAt: T0, runId: 'c1', artifactId: 'md1' }], activeRunId: 'c1', runs: [run('c1', 'chat')] }, run: run('c1', 'chat') }, 202)
    if (call.url.includes('/events')) return json({ events: [], next: 0, hasMore: false })
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const state = useWorkflowTask('t1', { pollMs: 1 })
  try {
    await state.load()
    assert.equal(await state.sendChat('  Why?  ', SEL, 'md1'), true)
    const body = { ...writes(f.calls)[0]!.body, requestKey: 'k' }
    assert.deepEqual(body, { revision: 1, requestKey: 'k', message: 'Why?', selection: SEL, artifactId: 'md1', confirmed: true })
    assert.equal(state.task.value?.messages[0]?.content, 'Why?')
    assert.equal(state.busy.value, true, 'chat run is observed like any run; other controls stay locked')
  } finally { state.dispose(); f.restore() }
})

it('workspace mount: report stage shows market-only note, real running phase/count/elapsed with explicit stop, and an unavailable model blocks start without replacement', async () => {
  const settings = { revision: 1, defaultSelection: null, channels: [{ id: 'c1', name: 'Ch', baseUrl: 'https://example.invalid', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '••', models: [{ id: 'm1', name: 'M1', enabled: false, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 1000, maxTokens: 100 }] }] }
  const running = task({ phase: 'report', selection: SEL, activeRunId: 'r1', inputRefs: { questions: null, market: 'mk1', own: null }, artifacts: [artifact('mk1', 'market')], runs: [run('r1', 'report', { phase: 'semantic' })] })
  const f = withFetch((call) => {
    if (call.url.endsWith('/workflows/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1')) return json({ task: running })
    if (call.url.endsWith('/agent/settings')) return json(settings)
    if (call.url.includes('/events')) return eventPage(call.url, [event(1, 'progress', { runId: 'r1', stepId: 'report', phase: 'analysis', completed: 2, total: 5 })])
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const m = mount(WorkflowTaskWorkspace, { taskId: 't1' })
  try {
    await until(() => by(m.root, 'workflow-progress-count') !== undefined && by(m.root, 'workflow-model-issue') !== undefined)
    assert.ok(by(m.root, 'workflow-market-only'), 'market-only report is explained, own stays optional')
    assert.equal(text(by(m.root, 'workflow-progress-count')!), '2 / 5')
    assert.match(text(by(m.root, 'workflow-progress-phase')!), /analysis/)
    assert.ok(by(m.root, 'workflow-progress-elapsed'))
    assert.ok(by(m.root, 'workflow-stop'), 'explicit stop control')
    assert.equal(by(m.root, 'workflow-run-start')!.props.disabled, true, 'busy task + unavailable model cannot start')
    assert.equal(by(m.root, 'workflow-model-model')!.props.value, 'm1', 'the unavailable model stays selected, not replaced')
    assert.equal(all(m.root).filter((n) => n.props['data-agent'] === 'workflow-input-file').every((n) => n.props.disabled === true), true, 'bindings locked while busy')
    assert.equal(writes(f.calls).length, 0)
  } finally { m.cleanup(); f.restore() }
})

// ---------------------------------------------------------------- artifact preview

it('preview: HTML only in an empty-sandbox srcdoc iframe with the no-network CSP; Markdown via the safe renderer; invalid output is labelled; real download URL', () => {
  const html = parseTask(task({ artifacts: [artifact('h1', 'report_html', { name: 'report.html', mediaType: 'text/html', bytes: 500 })] })).artifacts[0]!
  const a = mount(WorkflowArtifactPreview, { taskId: 't1', artifact: html, file: { artifact: html, content: '<h1>Report</h1><script>alert(1)</script>', truncated: true, totalChars: 5000 }, loading: false, error: '', source: '报告 · 第 1 次运行' })
  try {
    const frame = by(a.root, 'workflow-preview-frame')!
    assert.equal(frame.tag, 'iframe')
    assert.equal(frame.props.sandbox, '', 'no allow-scripts and no allow-same-origin')
    assert.match(String(frame.props.srcdoc), /Content-Security-Policy/)
    assert.match(String(frame.props.srcdoc), /script-src &#39;none&#39;|script-src 'none'|script-src &amp;#39;none/)
    assert.ok(!all(a.root).some((n) => n.tag === 'script'), 'report HTML never enters the application DOM')
    assert.equal(by(a.root, 'workflow-preview-download')!.props.href, '/api/agent/workflows/tasks/t1/files/h1/download')
    assert.match(text(by(a.root, 'workflow-preview-truncated')!), /40 \/ 共 5000/, 'backend truncated flag and totalChars drive the notice')
  } finally { a.cleanup() }
  const md = parseTask(task({ artifacts: [artifact('m1', 'report_md', { name: 'report.md', mediaType: 'text/markdown', status: 'invalid' })] })).artifacts[0]!
  const b = mount(WorkflowArtifactPreview, { taskId: 't1', artifact: md, file: { artifact: md, content: '# Title\n\n<img src=x onerror=alert(1)>', truncated: false, totalChars: 37 }, loading: false, error: '', source: '选题 · 第 1 次运行' })
  try {
    assert.equal(by(b.root, 'workflow-preview-truncated'), undefined, 'no truncation notice without the backend flag')
    assert.ok(by(b.root, 'markdown'), 'existing safe Markdown renderer')
    assert.ok(!all(b.root).some((n) => n.tag === 'img'), 'raw HTML in Markdown stays text')
    assert.ok(by(b.root, 'workflow-preview-invalid'), 'invalid intermediate output is labelled, not a ready report')
  } finally { b.cleanup() }
})

// ---------------------------------------------------------------- experience + retention increment (docs §7)

const SETTINGS = { revision: 1, defaultSelection: null, channels: [{ id: 'c1', name: 'Ch', baseUrl: 'https://example.invalid', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '••', models: [{ id: 'm1', name: 'M1', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 1000, maxTokens: 100 }] }] }
const msg = (id: string, role: 'user' | 'assistant', content: string, over: Record<string, unknown> = {}) => ({ id, role, content, createdAt: T0, runId: 'r1', artifactId: null, ...over })
const NOTE = 'Agent公开回复已更新。'
const nodesOf = (root: FNode, id: string): FNode[] => all(root).filter((n) => n.props['data-agent'] === id)

it('parser: artifacts carry expiresAt/expiredAt + expired status; events accept runId null, input kind, messageId/artifactIds; message status stays optional', () => {
  const parsed = parseTask(task({
    artifacts: [artifact('x1', 'questions', { status: 'expired', expiredAt: '2026-11-22T00:00:01.000Z' })],
    messages: [msg('m1', 'assistant', 'part', { status: 'streaming' }), msg('m0', 'user', 'legacy', { runId: null })],
  }))
  assert.equal(parsed.artifacts[0]!.status, 'expired')
  assert.equal(parsed.artifacts[0]!.expiresAt, FAR)
  assert.equal(parsed.artifacts[0]!.expiredAt, '2026-11-22T00:00:01.000Z')
  assert.equal(parsed.messages[0]!.status, 'streaming')
  assert.equal('status' in parsed.messages[1]!, false, 'absent status = legacy completed, not invented')
  assert.throws(() => parseTask(task({ artifacts: [artifact('x1', 'q', { expiresAt: undefined })] })), /expiresAt/)
  const { expiredAt: _omitted, ...withoutExpiredAt } = artifact('x1', 'q')
  assert.throws(() => parseTask(task({ artifacts: [withoutExpiredAt] })), /expiredAt/, 'expiredAt must be present (null = not removed)')
  assert.throws(() => parseTask(task({ messages: [msg('m1', 'assistant', 'x', { status: 'thinking' })] })), /status/)
  const page = parseEventPage({ events: [event(1, 'input', { runId: null, artifactIds: ['x1'] }), event(2, 'message', { messageId: 'm1' })], next: 2, hasMore: false }, 0)
  assert.equal(page.events[0]!.runId, null)
  assert.deepEqual(page.events[0]!.artifactIds, ['x1'])
  assert.equal('messageId' in page.events[0]!, false)
  assert.equal(page.events[1]!.messageId, 'm1')
  assert.throws(() => parseEventPage({ events: [event(1, 'message', { messageId: '' })], next: 1, hasMore: false }, 0), /messageId/)
  assert.equal(isArtifactExpired({ status: 'ready', expiresAt: '2026-11-22T00:00:00.000Z' }, Date.parse('2026-11-22T00:00:00.000Z')), true, 'the fixed deadline itself is expired')
  assert.equal(isArtifactExpired({ status: 'ready', expiresAt: '2026-11-22T00:00:00.000Z' }, Date.parse('2026-11-21T23:59:59.999Z')), false)
})

it('select stage: "本阶段成果" is collapsible and initially collapsed; the report stage keeps its always-visible history', async () => {
  const done = task({ runs: [run('s1', 'select', { status: 'completed', endedAt: T0, outputArtifactIds: ['top1'] })], artifacts: [artifact('top1', 'top5_zh', { producerRunId: 's1', name: 'top5-zh.txt' })] })
  const f = withFetch((call) => {
    if (call.url.endsWith('/workflows/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1')) return json({ task: done })
    if (call.url.endsWith('/agent/settings')) return json(SETTINGS)
    if (call.url.includes('/events')) return json(EMPTY_PAGE)
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const m = mount(WorkflowTaskWorkspace, { taskId: 't1' })
  try {
    await until(() => by(m.root, 'workflow-select-results-toggle') !== undefined)
    const toggle = by(m.root, 'workflow-select-results-toggle')!
    const body = by(m.root, 'workflow-select-results')!
    assert.equal(toggle.props['aria-expanded'], false, 'initially collapsed')
    assert.equal(toggle.props['aria-controls'], 'workflow-select-results')
    assert.equal(body.style.display, 'none')
    assert.match(text(m.root), /1 个文件/, 'the collapsed header still states the real count')
    invoke(toggle)
    await nextTick()
    assert.equal(toggle.props['aria-expanded'], true)
    assert.notEqual(body.style.display, 'none')
    assert.match(text(body), /top5-zh\.txt/)
    invoke(toggle)
    await nextTick()
    assert.equal(body.style.display, 'none', 'toggles back')
    invoke(all(m.root).find((n) => n.props['data-step'] === 'report'))
    await nextTick()
    assert.equal(by(m.root, 'workflow-select-results-toggle'), undefined, 'other stages keep their existing behaviour')
    assert.equal(writes(f.calls).length, 0)
  } finally { m.cleanup(); f.restore() }
})

const QS_CONTENT = { schema_version: 1, status: 'draft', question_set_id: 'qs', question_set_version: '1', questions: [
  { question_id: 'common-01', question_kind: 'common', origin: 'top5', source_question: 'Orig A?', source_cluster_id: 'c1', collection_question: 'Orig A?', conditions: 'cond A', rewrite_note: '' },
  { question_id: 'core-01', question_kind: 'common', origin: 'core', source_question: null, collection_question: 'Core question?', conditions: 'cond core', rewrite_note: '' },
  { question_id: 'common-02', question_kind: 'common', origin: 'top5', source_question: 'Orig B?', collection_question: 'Line one\nline two', conditions: 'cond B', rewrite_note: 'split' },
  { question_id: 'supplementary-01', question_kind: 'supplementary', origin: 'additional', source_question: null, collection_question: 'Extra?', conditions: '', rewrite_note: '' },
  { question_id: 'common-03', question_kind: 'common', origin: 'top5', source_question: 'Orig C?', collection_question: 'C?', conditions: '', rewrite_note: '' },
] }
function qsFetch(content: unknown, over: Record<string, unknown> = {}) {
  const qsTask = task({ questionSetArtifactId: 'qs1', artifacts: [artifact('qs1', 'question_set', over)] })
  return withFetch((call) => {
    if (call.url.endsWith('/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1') && call.method === 'GET') return json({ task: qsTask })
    if (call.url.endsWith('/files/qs1')) { const body = JSON.stringify(content); return json({ artifact: artifact('qs1', 'question_set', over), content: body, truncated: false, totalChars: body.length }) }
    if (call.url.includes('/events')) return json(EMPTY_PAGE)
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
}

it('复制Top5问题: copies the CURRENT (unsaved) origin=top5 collection questions in displayed order, one per line, nothing else; never saves; failure is reported honestly', async () => {
  const f = qsFetch(QS_CONTENT)
  const copied: string[] = []
  let result = true
  const state = useWorkflowTask('t1', { pollMs: 1 })
  const qs = useWorkflowQuestionSet('t1', state, { copyText: async (value) => { copied.push(value); return result } })
  try {
    await state.load()
    await qs.load()
    qs.draft.value!.rows[0]!.collectionQuestion = 'Edited A?'
    qs.markDirty()
    assert.equal(await qs.copyTop5(), true)
    assert.equal(copied[0], 'Edited A?\nLine one line two\nC?', 'unsaved edit copied; inner line break folded; core/additional/source/conditions excluded')
    assert.equal(qs.copyStatus.value, 'success')
    assert.equal(qs.copiedCount.value, 3)
    assert.equal(qs.dirty.value, true, 'copy neither saves nor freezes')
    assert.equal(writes(f.calls).length, 0, 'no PUT question-set')
    result = false
    assert.equal(await qs.copyTop5(), false)
    assert.equal(qs.copyStatus.value, 'error', 'a refused clipboard is never reported as success')
    qs.markDirty()
    assert.equal(qs.copyStatus.value, 'idle', 'an edit after copying clears stale feedback')
    assert.deepEqual(top5Questions([{ origin: 'core', collectionQuestion: 'x' }, { origin: 'additional', collectionQuestion: 'y' }, { origin: 'top5', collectionQuestion: '  ' }]), [])
  } finally { qs.dispose(); state.dispose(); f.restore() }
})

it('复制Top5问题 (mounted): empty Top5 disables the button with the explanation; the real HTTP-safe helper failing (no clipboard/document) shows the failure text', async () => {
  const onlyCore = { ...QS_CONTENT, questions: [QS_CONTENT.questions[1], QS_CONTENT.questions[3]] }
  for (const [content, expectDisabled] of [[onlyCore, true], [QS_CONTENT, false]] as const) {
    const f = qsFetch(content)
    const state = useWorkflowTask('t1', { pollMs: 1 })
    await state.load()
    const qs = useWorkflowQuestionSet('t1', state)
    const m = mount(WorkflowQuestionSet, { qs, locked: false, saving: null })
    try {
      await until(() => by(m.root, 'workflow-qs-copy-top5') !== undefined)
      const button = by(m.root, 'workflow-qs-copy-top5')!
      assert.equal(button.props.disabled, expectDisabled)
      assert.match(text(by(m.root, 'workflow-qs-copy-help')!), /未保存的修改/, 'help states that current unsaved edits are copied')
      assert.match(text(by(m.root, 'workflow-qs-copy-help')!), /不会保存或冻结/)
      if (expectDisabled) assert.match(text(by(m.root, 'workflow-qs-copy-help')!), /没有来源为 top5/)
      else {
        await invoke(button)
        await until(() => text(by(m.root, 'workflow-qs-copy-status')!) !== '')
        assert.match(text(by(m.root, 'workflow-qs-copy-status')!), /复制失败/)
        assert.doesNotMatch(text(by(m.root, 'workflow-qs-copy-status')!), /已复制/)
      }
    } finally { m.cleanup(); qs.dispose(); state.dispose(); f.restore() }
  }
})

it('streaming: the public reply is visible and grows BEFORE completion, shown once per messageId (no appended duplicates), then completes; message events never render as text', async () => {
  let stage = 0
  const base = { inputRefs: { questions: 'q1', market: null, own: null } }
  const artifacts = [artifact('q1', 'questions', { name: 'questions.json' })]
  const directive = msg('u1', 'user', '执行「选题」。\n内置方法：alexa-question-top5 v1\n输入：questions.json', { status: 'completed' })
  const evs = [
    [event(1, 'status', { phase: 'accepted', message: '运行已受理。' }), event(2, 'message', { phase: 'message', message: '已确认本次指令。', messageId: 'u1', artifactIds: ['q1'] })],
    [event(3, 'progress', { phase: 'prepare', message: '脚本准备', completed: 1, total: 1 }), event(4, 'message', { phase: 'message', message: NOTE, messageId: 'a1' })],
    [event(5, 'message', { phase: 'message', message: NOTE, messageId: 'a1' })],
    [event(6, 'message', { phase: 'message', message: NOTE, messageId: 'a1' }), event(7, 'output', { phase: 'output', message: '已保存实际生成的文件。', artifactIds: ['top1'] }), event(8, 'status', { phase: 'completed', message: '完成' })],
  ]
  const bodies = ['', 'Partial', 'Partial answer grows', 'Partial answer grows. Done.']
  const snapshot = () => {
    const messages: unknown[] = [directive]
    if (stage >= 1) messages.push(msg('a1', 'assistant', bodies[stage]!, { status: stage === 3 ? 'completed' : 'streaming' }))
    const ended = stage === 3
    return task({ ...base, activeRunId: ended ? null : 'r1', messages,
      runs: [run('r1', 'select', ended ? { status: 'completed', endedAt: T0, outputArtifactIds: ['top1'] } : {})],
      artifacts: ended ? [...artifacts, artifact('top1', 'top5_zh', { producerRunId: 'r1' })] : artifacts })
  }
  const f = withFetch((call) => {
    if (call.url.endsWith('/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1') && call.method === 'GET') return json({ task: snapshot() })
    if (call.url.includes('/events')) return eventPage(call.url, evs.slice(0, stage + 1).flat())
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const state = useWorkflowTask('t1', { pollMs: 1 })
  const view = () => buildTimeline(state.task.value!, state.events.value)
  const replies = () => view().filter((item) => item.type === 'message' && item.message.id === 'a1')
  try {
    await state.load()
    await until(() => state.events.value.length === 2)
    assert.equal(view().filter((item) => item.type === 'message').length, 1, 'execution directive shown as a user message')
    stage = 1
    await until(() => replies().length === 1)
    let reply = replies()[0]!
    assert.ok(reply.type === 'message' && reply.message.status === 'streaming' && reply.message.content === 'Partial', 'partial public text before completion')
    assert.equal(progressOf(state.task.value!.runs[0]!, state.events.value, Date.now()).phase, 'prepare', 'message events carry no run phase')
    stage = 2
    await until(() => { const r = replies()[0]; return r?.type === 'message' && r.message.content === 'Partial answer grows' })
    assert.equal(replies().length, 1, 'same messageId stays one timeline item')
    stage = 3
    await until(() => state.task.value?.activeRunId === null && state.events.value.length === 8)
    await until(() => { const r = replies()[0]; return r?.type === 'message' && r.message.status === 'completed' })
    reply = replies()[0]!
    assert.equal(reply.type === 'message' && reply.message.content, 'Partial answer grows. Done.', 'authoritative accumulated body, never body+delta')
    const items = view()
    assert.equal(items.filter((item) => item.type === 'event' && item.event.kind === 'message').length, 0, 'notifications are references only')
    assert.deepEqual(items.map((item) => (item.type === 'message' ? `m:${item.message.id}` : `e:${item.event.sequence}`)), ['e:1', 'm:u1', 'e:3', 'm:a1', 'e:7', 'e:8'], 'stable sequence order, each message at its first reference')
    assert.equal(writes(f.calls).length, 0, 'observing never posts (no rerun on reconnect)')
  } finally { state.dispose(); f.restore() }
})

it('idle/completed task (mounted): the full history (>100 events, paged) incl. upload, directive, real progress, reply, result link and a legacy message is shown; reading then stops', async () => {
  const history = [
    event(1, 'input', { runId: null, phase: 'select', message: '已上传并绑定：questions.json；仅保存文件，尚未调用模型。', artifactIds: ['q1'] }),
    event(2, 'message', { phase: 'message', message: '已确认本次指令。', messageId: 'u1', artifactIds: ['q1'] }),
    event(3, 'status', { phase: 'accepted', message: '运行已受理。', createdAt: '2026-11-19T00:00:01.000Z' }),
    ...Array.from({ length: 101 }, (_, i) => event(4 + i, 'progress', { phase: 'semantic', message: `批次 ${i + 1}/101`, completed: i + 1, total: 101, createdAt: '2026-11-19T00:00:02.000Z' })),
    event(105, 'message', { phase: 'message', message: NOTE, messageId: 'a1', createdAt: '2026-11-19T00:00:03.000Z' }),
    event(106, 'output', { phase: 'output', message: '已保存实际生成的文件。', artifactIds: ['top1'], createdAt: '2026-11-19T00:00:04.000Z' }),
    event(107, 'status', { phase: 'completed', message: '完成', createdAt: '2026-11-19T00:00:05.000Z' }),
  ]
  const idle = task({ inputRefs: { questions: 'q1', market: null, own: null },
    runs: [run('r1', 'select', { status: 'completed', endedAt: T0, outputArtifactIds: ['top1'] })],
    artifacts: [artifact('q1', 'questions', { name: 'questions.json' }), artifact('top1', 'top5_zh', { name: 'top5-zh.txt', producerRunId: 'r1' })],
    messages: [msg('L0', 'user', 'legacy question', { runId: null, createdAt: '2026-11-18T23:00:00.000Z' }), msg('u1', 'user', '执行「选题」。输入：questions.json'), msg('a1', 'assistant', '# 结论\n完成', { createdAt: '2026-11-19T00:00:03.000Z' })] })
  const f = withFetch((call) => {
    if (call.url.endsWith('/workflows/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1')) return json({ task: idle })
    if (call.url.endsWith('/agent/settings')) return json(SETTINGS)
    if (call.url.includes('/events')) return eventPage(call.url, history)
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const m = mount(WorkflowTaskWorkspace, { taskId: 't1' })
  try {
    await until(() => nodesOf(m.root, 'workflow-timeline-event').length === 105 && nodesOf(m.root, 'workflow-timeline-message').length === 3)
    const list = by(m.root, 'workflow-chat-messages')!
    const order = all(list).filter((n) => n.props['data-message-id'] !== undefined || n.props['data-sequence'] !== undefined).map((n) => String(n.props['data-message-id'] ?? n.props['data-sequence']))
    assert.equal(order[0], 'L0', 'legacy message without event refs placed by its true timestamp (before the first event)')
    assert.deepEqual(order.slice(1, 4), ['1', 'u1', '3'])
    assert.equal(order.indexOf('a1'), order.indexOf('104') + 1)
    assert.equal(order.length, 108, 'all 105 non-message events + 3 messages, no tail truncation')
    assert.match(text(list), /仅保存文件，尚未调用模型/)
    assert.match(text(list), /执行指令/)
    assert.match(text(list), /批次 1\/101/)
    assert.match(text(list), /批次 101\/101/)
    assert.doesNotMatch(text(list), new RegExp(NOTE), 'message notifications are not rendered')
    assert.ok(nodesOf(list, 'workflow-timeline-download').some((n) => n.props.href === '/api/agent/workflows/tasks/t1/files/top1/download'), 'actual result link')
    await sleep(30)
    const reads = f.calls.filter((call) => call.url.includes('/events')).map((call) => new URL(call.url, 'http://local').searchParams.get('after'))
    assert.deepEqual(reads.slice(0, 2), ['0', '100'], 'bounded pages via the exclusive cursor')
    assert.ok(reads.every((after) => after === '0' || after === '100' || after === '107'), 'no re-reading of already loaded pages')
    const count = reads.length
    await sleep(30)
    assert.equal(f.calls.filter((call) => call.url.includes('/events')).length, count, 'idle task: reading stops after the history is drained')
    assert.equal(writes(f.calls).length, 0)
  } finally { m.cleanup(); f.restore() }
})

it('retention: at the 72 h deadline an open preview body and the loaded question-set draft are dropped, the snapshot is re-read, and no expired body is fetched again', async () => {
  const deadline = Date.now() + 80
  const live = (id: string, role: string) => artifact(id, role, Date.now() >= deadline ? { expiresAt: new Date(deadline).toISOString(), status: 'expired', expiredAt: new Date(deadline).toISOString() } : { expiresAt: new Date(deadline).toISOString() })
  let taskGets = 0
  const fileGets: string[] = []
  const f = withFetch((call) => {
    if (call.url.endsWith('/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1') && call.method === 'GET') { taskGets += 1; return json({ task: task({ questionSetArtifactId: 'qs1', artifacts: [live('md1', 'report_md'), live('qs1', 'question_set'), artifact('keep', 'questions', { bytes: 7 })] }) }) }
    const file = /\/files\/(\w+)$/.exec(call.url)?.[1]
    if (file) { fileGets.push(file); const body = file === 'qs1' ? JSON.stringify(QS_CONTENT) : '# Report'; return json({ artifact: live(file, file === 'qs1' ? 'question_set' : 'report_md'), content: body, truncated: false, totalChars: body.length }) }
    if (call.url.includes('/events')) return json(EMPTY_PAGE)
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const state = useWorkflowTask('t1', { pollMs: 1 })
  const qs = useWorkflowQuestionSet('t1', state, { copyText: async () => true })
  try {
    await state.load()
    await qs.load()
    await state.openPreview('md1')
    assert.equal(state.preview.value?.content, '# Report')
    assert.ok(qs.draft.value && qs.top5Lines.value.length === 3)
    const before = taskGets
    await until(() => state.preview.value === null && qs.draft.value === null)
    assert.match(state.previewError.value, /72小时/, 'expired notice instead of the cached body')
    assert.equal(qs.rawText.value, '', 'raw cached body cleared too')
    assert.equal(qs.expiredArtifact.value?.id, 'qs1', 'metadata kept for history')
    assert.deepEqual(qs.top5Lines.value, [], 'nothing left to copy')
    assert.equal(await qs.save(false), false, 'an expired question set cannot be saved from a vanished body')
    await until(() => taskGets > before)
    await until(() => state.task.value!.artifacts.find((item) => item.id === 'md1')!.status === 'expired')
    assert.equal(usedBytes(state.task.value!, Date.now()), 7, 'used quota excludes expired attachments')
    const fetched = fileGets.length
    await state.openPreview('md1')
    await qs.load()
    assert.equal(fileGets.length, fetched, 'no read of an expired attachment')
    assert.match(state.previewError.value, /72小时/)
    assert.equal(writes(f.calls).length, 0)
  } finally { qs.dispose(); state.dispose(); f.restore() }
})

it('retention (mounted): an expired bound input is marked and blocks the run; expired versions cannot be bound, previewed, downloaded or attached to chat', async () => {
  const gone = { status: 'expired', expiredAt: '2026-11-22T00:00:00.000Z', expiresAt: '2026-11-22T00:00:00.000Z' }
  const expiredTask = task({ inputRefs: { questions: 'q1', market: null, own: null }, selection: SEL,
    runs: [run('s1', 'select', { status: 'completed', endedAt: T0, outputArtifactIds: ['top1'] })],
    artifacts: [artifact('q1', 'questions', { name: 'questions.json', ...gone }), artifact('q0', 'questions', { name: 'old.json', ...gone }), artifact('q2', 'questions', { name: 'fresh.json', version: 3 }), artifact('top1', 'top5_zh', { producerRunId: 's1', ...gone })] })
  const f = withFetch((call) => {
    if (call.url.endsWith('/workflows/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1')) return json({ task: expiredTask })
    if (call.url.endsWith('/agent/settings')) return json(SETTINGS)
    if (call.url.includes('/events')) return json(EMPTY_PAGE)
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const m = mount(WorkflowTaskWorkspace, { taskId: 't1' })
  try {
    await until(() => by(m.root, 'workflow-input-expired') !== undefined && by(m.root, 'workflow-run-expired') !== undefined)
    assert.match(text(by(m.root, 'workflow-input-current')!), /questions\.json/, 'expired binding keeps its name for history')
    assert.match(text(by(m.root, 'workflow-input-current')!), /已过期/)
    assert.match(text(by(m.root, 'workflow-run-expired')!), /questions\.json v1/)
    assert.equal(by(m.root, 'workflow-run-start')!.props.disabled, true)
    const options = all(by(m.root, 'workflow-input-switch')!).filter((n) => n.tag === 'option' && n.props.value)
    assert.deepEqual(options.map((n) => [n.props.value, n.props.disabled]), [['q2', false], ['q0', true]], 'expired versions listed but not bindable; nothing replaced silently')
    const results = by(m.root, 'workflow-select-results')!
    assert.equal(by(results, 'workflow-artifact-preview')!.props.disabled, true)
    assert.ok(by(results, 'workflow-artifact-download-expired'))
    assert.equal(by(results, 'workflow-artifact-download'), undefined, 'no download link for an expired body')
    const chatOptions = all(by(m.root, 'workflow-chat-artifact')!).filter((n) => n.tag === 'option' && n.props.value)
    assert.deepEqual(chatOptions.filter((n) => n.props.disabled === true).map((n) => n.props.value).sort(), ['q0', 'q1', 'top1'])
    assert.equal(f.calls.some((call) => call.url.includes('/files/')), false, 'no file body requested')
    assert.equal(writes(f.calls).length, 0)
  } finally { m.cleanup(); f.restore() }
})

// ---------------------------------------------------------------- repair round 1

it('复制Top5问题 race: a copy still pending when the editor changes (edit, raw edit) or the body expires never reports a late success', async () => {
  const deadline = Date.now() + 120
  const qsArtifact = () => artifact('qs1', 'question_set', Date.now() >= deadline ? { expiresAt: new Date(deadline).toISOString(), status: 'expired', expiredAt: new Date(deadline).toISOString() } : { expiresAt: new Date(deadline).toISOString() })
  const f = withFetch((call) => {
    if (call.url.endsWith('/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1') && call.method === 'GET') return json({ task: task({ questionSetArtifactId: 'qs1', artifacts: [qsArtifact()] }) })
    if (call.url.endsWith('/files/qs1')) { const body = JSON.stringify(QS_CONTENT); return json({ artifact: qsArtifact(), content: body, truncated: false, totalChars: body.length }) }
    if (call.url.includes('/events')) return json(EMPTY_PAGE)
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const pending: Array<(ok: boolean) => void> = []
  const state = useWorkflowTask('t1', { pollMs: 1 })
  const qs = useWorkflowQuestionSet('t1', state, { copyText: () => new Promise<boolean>((resolve) => { pending.push(resolve) }) })
  try {
    await state.load()
    await qs.load()
    // 1) table edit while the clipboard write is pending
    let copy = qs.copyTop5()
    qs.draft.value!.rows[0]!.collectionQuestion = 'Changed?'
    qs.markDirty()
    pending.shift()!(true)
    await copy
    assert.equal(qs.copyStatus.value, 'idle', 'late success after an edit is ignored')
    // 2) raw edit while pending
    copy = qs.copyTop5()
    qs.editRaw(qs.rawText.value + ' ')
    pending.shift()!(true)
    await copy
    assert.equal(qs.copyStatus.value, 'idle', 'late success after a raw edit is ignored')
    // 3) a settled copy still reports truthfully when nothing changed
    copy = qs.copyTop5()
    pending.shift()!(true)
    await copy
    assert.equal(qs.copyStatus.value, 'success')
    // 4) expiry clears the body while a copy is pending: the old success must not come back
    copy = qs.copyTop5()
    await until(() => qs.draft.value === null && qs.expiredArtifact.value !== null)
    assert.equal(qs.copyStatus.value, 'idle')
    pending.shift()!(true)
    await copy
    assert.equal(qs.copyStatus.value, 'idle', 'no success restored after the body expired')
    assert.equal(writes(f.calls).length, 0, 'copy never saves')
  } finally { qs.dispose(); state.dispose(); f.restore() }
})

it('expired question set (mounted report stage): blocked until the explicit "解除过期题集绑定"; exact PATCH null with current revision; 409 keeps the pointer; success unblocks without any run/chat POST', async () => {
  const gone = { status: 'expired', expiredAt: '2026-11-22T00:00:00.000Z', expiresAt: '2026-11-22T00:00:00.000Z' }
  const files = [artifact('mk1', 'market', { name: 'market.json' }), artifact('qs1', 'question_set', { name: 'question-set.json', frozen: true, ...gone })]
  const reportRun = run('rp1', 'report', { status: 'completed', endedAt: T0 })
  const history = [event(1, 'input', { runId: null, phase: 'question-set', message: '采集题集已冻结为新版本；等待用户外部采集。', artifactIds: ['qs1'] })]
  let current = task({ phase: 'report', revision: 4, selection: SEL, inputRefs: { questions: null, market: 'mk1', own: null }, questionSetArtifactId: 'qs1', artifacts: files, runs: [reportRun] })
  let patches = 0
  const f = withFetch((call) => {
    if (call.url.endsWith('/workflows/templates')) return json({ items: [template], runtime: runtime() })
    if (call.url.endsWith('/tasks/t1') && call.method === 'GET') return json({ task: current })
    if (call.url.endsWith('/agent/settings')) return json(SETTINGS)
    if (call.url.includes('/events')) return eventPage(call.url, history)
    if (call.url.endsWith('/tasks/t1') && call.method === 'PATCH') {
      patches += 1
      if (patches === 1) { current = { ...current, revision: 5 }; return json({ title: 'workflowConflict', detail: 'revision changed' }, 409) }
      current = { ...current, revision: 6, questionSetArtifactId: null, steps: steps.map((s) => (s.id === 'report' ? { ...s, status: 'stale', latestRunId: 'rp1' } : s)) }
      history.push(event(2, 'input', { runId: null, phase: 'question-set', message: '已解除题集绑定。', artifactIds: ['qs1'] }))
      return json({ task: current })
    }
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const m = mount(WorkflowTaskWorkspace, { taskId: 't1' })
  try {
    await until(() => by(m.root, 'workflow-run-expired-qs') !== undefined && by(m.root, 'workflow-model-model') !== undefined)
    assert.match(text(by(m.root, 'workflow-run-expired-qs')!), /question-set\.json v1/)
    assert.match(text(by(m.root, 'workflow-run-expired-qs')!), /不会调用模型或自动开始运行/)
    assert.equal(by(m.root, 'workflow-run-expired'), undefined, 'the valid market input is not reported as expired')
    assert.equal(by(m.root, 'workflow-run-start')!.props.disabled, true, 'blocked initially')
    const unlink = by(m.root, 'workflow-unlink-question-set')!
    assert.match(text(unlink), /解除过期题集绑定/)
    assert.equal(unlink.props.disabled, false)
    await sleep(20)
    assert.equal(writes(f.calls).length, 0, 'nothing is written before the explicit click')
    // first click: 409 -> no local clearing, authoritative re-read
    invoke(unlink)
    await until(() => /修订冲突/.test(text(m.root)) && f.calls.filter((c) => c.method === 'GET' && c.url.endsWith('/tasks/t1')).length >= 2)
    await until(() => by(m.root, 'workflow-unlink-question-set')?.props.disabled === false)
    assert.ok(by(m.root, 'workflow-run-expired-qs'), '409 keeps the expired pointer and the block')
    assert.deepEqual(writes(f.calls)[0]!.body, { revision: 4, questionSetArtifactId: null })
    // second explicit click: exact body with the CURRENT revision
    invoke(by(m.root, 'workflow-unlink-question-set'))
    await until(() => by(m.root, 'workflow-run-expired-qs') === undefined)
    const sent = writes(f.calls)
    assert.equal(sent.length, 2)
    assert.equal(sent[1]!.method, 'PATCH')
    assert.deepEqual(sent[1]!.body, { revision: 5, questionSetArtifactId: null }, 'only the pointer, current revision')
    assert.equal(sent.some((c) => /\/(runs|chat)$/.test(c.url)), false, 'no model/run/chat POST')
    // metadata + history retained
    await until(() => nodesOf(m.root, 'workflow-timeline-event').length === 2)
    // Rendered from the authoritative snapshot: the unlinked file still resolves by id to its name/version and is marked expired.
    const chips = all(by(m.root, 'workflow-chat-messages')!).filter((n) => n.props['data-expired'] === 'true')
    assert.ok(chips.length >= 2 && chips.every((n) => /question-set\.json v1/.test(text(n)) && /已过期/.test(text(n))), 'expired artifact metadata kept (both history events resolve it)')
    assert.match(text(by(m.root, 'workflow-chat-messages')!), /qs1/, 'timeline still references the old question-set id')
    // the report can now be started only after an explicit confirmation (not clicked here)
    assert.equal(by(m.root, 'workflow-run-start')!.props.disabled, true, 'still needs the explicit confirmation')
    const confirm = by(m.root, 'workflow-run-confirm')!
    confirm.checked = true
    for (const fn of confirm.listeners.change ?? []) fn({ target: confirm })
    await nextTick()
    assert.equal(by(m.root, 'workflow-run-start')!.props.disabled, false, 'user can explicitly confirm and start later')
    assert.equal(writes(f.calls).length, 2, 'confirming alone posts nothing')
  } finally { m.cleanup(); f.restore() }
})

// ---------------------------------------------------------------- compact process display + follow-the-latest

it('grouping: contiguous status/progress of one run fold into stable spans; messages, inputs, outputs, errors and terminal status stay visible and in order; nothing dropped', () => {
  // Typed through the production page parser (same validation as live data).
  const typed = (list: ReadonlyArray<{ sequence: number }>) => parseEventPage({ events: list, next: list[list.length - 1]!.sequence, hasMore: false }, list[0]!.sequence - 1).events
  const one = (kind: string, over: Record<string, unknown>) => typed([event(1, kind, over)])[0]!
  const evs = typed([
    event(1, 'input', { runId: null, phase: 'select', message: '已上传', artifactIds: ['q1'] }),
    event(2, 'status', { phase: 'accepted', message: '运行已受理。' }),
    event(3, 'status', { phase: 'running', message: '开始执行。' }),
    event(4, 'progress', { phase: 'model', message: '模型请求 1，等待分析。' }),
    event(5, 'message', { phase: 'message', message: NOTE, messageId: 'a1' }),
    event(6, 'progress', { phase: 'tool', message: '读取任务文件：开始。' }),
    event(7, 'progress', { phase: 'model', message: '模型请求 2，等待分析。' }),
    event(8, 'progress', { phase: 'tool', message: '读取任务文件：完成。', completed: 2, total: 5 }),
    event(9, 'progress', { runId: 'r2', phase: 'model', message: '模型请求 1，等待分析。' }),
    event(10, 'output', { phase: 'output', message: '已保存实际生成的文件。', artifactIds: ['top1'] }),
    event(11, 'error', { phase: 'failed', message: '工作流执行失败。' }),
    event(12, 'status', { phase: 'completed', message: '运行完成。' }),
  ])
  const items = buildTimeline({ messages: [msg('a1', 'assistant', 'Public text')] }, evs)
  const entries = groupTimeline(items)
  const shape = entries.map((e) => (e.type === 'process' ? `${e.key}[${e.events.map((x) => x.sequence).join(',')}]` : e.type === 'message' ? `m:${e.message.id}` : `e:${e.event.sequence}`))
  assert.deepEqual(shape, ['e:1', 'p:r1:2[2,3,4]', 'm:a1', 'p:r1:6[6,7,8]', 'p:r2:9[9]', 'e:10', 'e:11', 'e:12'], 'order kept; a different run starts a new span')
  const kept = entries.flatMap((e) => (e.type === 'process' ? e.events.map((x) => x.sequence) : e.type === 'event' ? [e.event.sequence] : []))
  assert.deepEqual(kept, [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12], 'every non-message event retained (no truncation)')
  const second = entries[3]!
  assert.ok(second.type === 'process')
  assert.deepEqual(processSummary(second), { latest: evs[7], records: 3, modelRequests: 1, count: '2 / 5' }, 'latest real message + its own count, real model-request count')
  assert.equal(processSummary({ events: [evs[3]!] }).count, null, 'no count invented')
  // Stable keys across growing history (a poll / replaced snapshot only appends).
  const early = groupTimeline(buildTimeline({ messages: [msg('a1', 'assistant', 'Pub')] }, evs.slice(0, 7))).filter((e) => e.type === 'process').map((e) => e.key)
  assert.deepEqual(early, ['p:r1:2', 'p:r1:6'])
  assert.equal(isOutcomeEvent(one('status', { phase: 'interrupted' })), true)
  assert.equal(isOutcomeEvent(one('progress', { phase: 'retry' })), false)
  assert.equal(isOutcomeEvent(one('progress', { artifactIds: ['x'] })), true, 'attachment links are never buried')
})

it('follow-scroll + compact process (mounted chat, fake DOM metrics): initial follow, live summary/public-pending note, same-id growth follows, upward pause without yank, 回到最新, stable expansion, visible failure, hide/reopen keeps draft and position, task change, dispose', async () => {
  let stage = 0
  let body = ''
  const evs = [
    event(1, 'status', { phase: 'accepted', message: '运行已受理；离开页面只停止观察。' }),
    event(2, 'status', { phase: 'running', message: '开始执行。' }),
    event(3, 'progress', { phase: 'model', message: '模型请求 1，等待分析。' }),
    event(4, 'message', { phase: 'message', message: NOTE, messageId: 'a1' }),
    event(5, 'progress', { phase: 'tool', message: '读取任务文件：开始。' }),
    event(6, 'progress', { phase: 'model', message: '模型请求 2，等待分析。' }),
    event(7, 'error', { phase: 'failed', message: '工作流执行失败；已存文件保留。' }),
  ]
  const visibleCount = [3, 4, 4, 6, 7]
  const snapshot = (id: string) => {
    const ended = stage === 4
    return task({ id, activeRunId: ended ? null : 'r1',
      runs: [run('r1', 'select', ended ? { status: 'failed', endedAt: T0, error: { code: 'workflowExecutionFailed', message: 'x' } } : {})],
      messages: body ? [msg('a1', 'assistant', body, { status: ended ? 'failed' : 'streaming' })] : [] })
  }
  const f = withFetch((call) => {
    if (call.url.endsWith('/templates')) return json({ items: [template], runtime: runtime() })
    const id = /\/tasks\/(t\d)(?:$|\/)/.exec(call.url)?.[1]
    if (id && call.url.endsWith(`/tasks/${id}`) && call.method === 'GET') return json({ task: snapshot(id) })
    if (call.url.includes('/events')) return eventPage(call.url, evs.slice(0, visibleCount[stage]))
    throw new Error(`unexpected ${call.method} ${call.url}`)
  })
  const state = useWorkflowTask('t1', { pollMs: 1 })
  const selection = useWorkflowSelection()
  const open = ref(true)
  const current = shallowRef(state)
  const Host = defineComponent({ setup: () => () => withDirectives(h(WorkflowChat, { state: current.value, selection, open: open.value }), [[vShow, open.value]]) })
  const m = mount(Host, {})
  const list = by(m.root, 'workflow-chat-messages')!
  const aside = by(m.root, 'workflow-chat')!
  // Fake metrics: content height = rendered VISIBLE text length (+50); viewport 50 px, 0 while the panel is display:none.
  const visibleText = (n: FNode): string => (n.style.display === 'none' ? '' : n.text + n.children.map(visibleText).join(''))
  let top = 0
  const hidden = (): boolean => aside.style.display === 'none'
  Object.defineProperty(list, 'scrollHeight', { get: () => visibleText(list).length + 50, configurable: true })
  Object.defineProperty(list, 'clientHeight', { get: () => (hidden() ? 0 : 50), configurable: true })
  // Like a browser, scrollTop is clamped to the current content (it shrinks when e.g. the resume control disappears).
  Object.defineProperty(list, 'scrollTop', { get: () => (hidden() ? 0 : Math.min(top, visibleText(list).length)), set: (v: number) => { if (!hidden()) top = Math.max(0, Math.min(v, visibleText(list).length)) }, configurable: true })
  const box = list as unknown as { scrollTop: number; scrollHeight: number; clientHeight: number }
  const atBottom = (): boolean => box.scrollHeight - box.scrollTop - box.clientHeight === 0
  const scrollTo = (value: number): void => { box.scrollTop = value; invoke(list, 'onScroll', {}) }
  const spans = () => nodesOf(list, 'workflow-process')
  const toggleOf = (span: FNode) => by(span, 'workflow-process-toggle')!
  const bodyOf = (span: FNode) => by(span, 'workflow-process-body')!
  try {
    await state.load()
    await until(() => state.events.value.length === 3 && spans().length === 1)
    await nextTick()
    assert.ok(atBottom() && box.scrollTop > 0, 'initial history load follows to the bottom')
    // Default collapsed, truthful live summary; the individual rows are retained in the (hidden) detail.
    const first = spans()[0]!
    assert.equal(toggleOf(first).props['aria-expanded'], false)
    assert.equal(bodyOf(first).style.display, 'none')
    assert.match(text(by(first, 'workflow-process-summary')!), /模型请求 1，等待分析。/)
    assert.equal(text(by(first, 'workflow-process-count')!), '3 条记录 · 模型请求 1 次')
    assert.ok(by(first, 'workflow-process-live'), 'live while the run is active')
    assert.equal(nodesOf(bodyOf(first), 'workflow-timeline-event').length, 3)
    assert.match(text(by(list, 'workflow-public-pending')!), /尚未收到新的 Agent 公开回复正文/, 'honest note, no invented narration')
    assert.equal(by(list, 'workflow-follow-latest'), undefined, 'following: no resume control')
    // Public text arrives: shown outside the collapsed process, list follows.
    body = 'Partial public answer'
    stage = 1
    await until(() => nodesOf(list, 'workflow-timeline-message').length === 1)
    await nextTick()
    assert.ok(atBottom())
    assert.equal(by(list, 'workflow-public-pending'), undefined, 'public body present: no waiting note')
    assert.match(text(by(list, 'workflow-timeline-message')!), /Partial public answer/)
    // Reader scrolls up: following pauses; a growing body (SAME message id) does not yank them back.
    scrollTo(0)
    await nextTick()
    assert.ok(by(list, 'workflow-follow-latest'), '回到最新 offered while paused')
    const eventsBefore = state.events.value.length
    body = 'Partial public answer that keeps growing under the same message id'
    stage = 2
    await state.refresh()
    await until(() => /keeps growing/.test(text(list)))
    await nextTick()
    assert.equal(state.events.value.length, eventsBefore, 'no new event: only the body grew')
    assert.equal(state.task.value!.messages.length, 1, 'same message array length')
    assert.equal(box.scrollTop, 0, 'no yank while paused')
    assert.match(text(by(list, 'workflow-follow-latest')!), /回到最新 · 有新内容/)
    invoke(by(list, 'workflow-follow-latest'))
    await nextTick()
    assert.ok(atBottom(), '回到最新 resumes at the bottom')
    assert.equal(by(list, 'workflow-follow-latest'), undefined)
    // While following, growth of the SAME id follows (content length, not array length, drives it).
    const before = box.scrollTop
    body += ' — and even more public Markdown text'
    await state.refresh()
    await until(() => /even more/.test(text(list)))
    await nextTick()
    assert.ok(atBottom() && box.scrollTop > before, 'followed the grown body')
    // An upward wheel pauses immediately (before any scroll event).
    invoke(list, 'onWheelPassive', { deltaY: -40 })
    await nextTick()
    assert.ok(by(list, 'workflow-follow-latest'))
    invoke(by(list, 'workflow-follow-latest'))
    await nextTick()
    // Expansion is a user choice that survives polling and replaced snapshots.
    invoke(toggleOf(spans()[0]!))
    await nextTick()
    await nextTick()
    assert.equal(toggleOf(spans()[0]!).props['aria-expanded'], true)
    assert.notEqual(bodyOf(spans()[0]!).style.display, 'none')
    assert.match(text(bodyOf(spans()[0]!)), /运行已受理；离开页面只停止观察。[\s\S]*开始执行。[\s\S]*模型请求 1/)
    const pausedTop = box.scrollTop
    stage = 3
    await until(() => state.events.value.length === 6 && spans().length === 2)
    await nextTick()
    assert.equal(toggleOf(spans()[0]!).props['aria-expanded'], true, 'expanded span stays expanded after new events + snapshot')
    assert.equal(toggleOf(spans()[1]!).props['aria-expanded'], false, 'new span collapsed by default')
    assert.equal(by(spans()[0]!, 'workflow-process-live'), undefined, 'older span no longer live')
    assert.ok(by(spans()[1]!, 'workflow-process-live'))
    assert.match(text(by(spans()[1]!, 'workflow-process-summary')!), /模型请求 2，等待分析。/)
    assert.ok(by(list, 'workflow-public-pending'), 'tool/model steps without new public text: honest waiting note')
    // Expanding pushed the bottom out of view, so following paused and the new span did not move the reader.
    assert.equal(box.scrollTop, pausedTop, 'expanding detail is not followed by a yank on the next poll')
    invoke(by(list, 'workflow-follow-latest'))
    await nextTick()
    // Terminal failure: obvious, outside every (collapsed) span, after the earlier public message; message keeps partial text.
    stage = 4
    await until(() => state.task.value?.activeRunId === null && state.events.value.length === 7)
    await until(() => all(list).some((n) => n.props['data-kind'] === 'error'))
    await nextTick()
    assert.ok(atBottom(), 'completion follows')
    const failure = all(list).find((n) => n.props['data-kind'] === 'error')!
    assert.equal(failure.parent, list, 'top-level timeline row, never inside a process span')
    assert.match(text(failure), /工作流执行失败/)
    const order = list.children.filter((n) => n.props['data-agent']).map((n) => String(n.props['data-agent']))
    assert.deepEqual(order.slice(0, 4), ['workflow-process', 'workflow-timeline-message', 'workflow-process', 'workflow-timeline-event'], 'temporal order kept; outcome after the earlier public message')
    assert.equal(nodesOf(list, 'workflow-timeline-event').length, 6, 'all 6 non-message events retained')
    assert.match(text(by(list, 'workflow-message-status')!), /已失败（保留已生成的部分）/)
    assert.equal(by(list, 'workflow-public-pending'), undefined)
    // Hide / reopen: the typed draft survives; a following panel lands on the latest; a paused reader keeps their position.
    const input = by(m.root, 'workflow-chat-input')!
    input.value = 'draft question'
    for (const fn of input.listeners.input ?? []) fn({ target: input })
    scrollTo(12)
    await nextTick()
    open.value = false
    await nextTick()
    assert.equal(aside.style.display, 'none')
    top = 0 // a display:none scroller loses its position in a real browser
    open.value = true
    await nextTick()
    await nextTick()
    assert.equal(box.scrollTop, 12, 'paused reader position restored after the hidden panel reset it')
    assert.equal(by(m.root, 'workflow-chat-input')!.value, 'draft question', 'composer text preserved')
    invoke(by(list, 'workflow-follow-latest'))
    open.value = false
    await nextTick()
    open.value = true
    await nextTick()
    await nextTick()
    assert.ok(atBottom(), 'reopening a following panel shows the latest')
    // Task change: other task state -> spans collapsed again, following resumed.
    scrollTo(0)
    await nextTick()
    assert.ok(by(list, 'workflow-follow-latest'), 'paused before the task change')
    const other = useWorkflowTask('t2', { pollMs: 1 })
    await other.load()
    current.value = other
    await until(() => spans().length === 2)
    await nextTick()
    assert.ok(spans().every((span) => toggleOf(span).props['aria-expanded'] === false), 'expansion is per task')
    assert.equal(by(list, 'workflow-follow-latest'), undefined)
    other.dispose()
    assert.equal(writes(f.calls).length, 0, 'observing and scrolling never POST')
  } finally {
    m.cleanup()
    state.dispose()
    selection.dispose()
    f.restore()
  }
  // Disposed: a late content change neither throws nor scrolls the detached list.
  const frozen = top
  body += ' late'
  await sleep(5)
  assert.equal(top, frozen)
})

it('manual attachment deletion confirms, sends revision, clears preview and retains a deleted row', async () => {
  let raw = task({ artifacts: [artifact('a1','market')], inputRefs:{questions:null,market:'a1',own:null} })
  const f=withFetch(call=>{
    if(call.url.includes('/templates'))return json({items:[template],runtime:runtime()})
    if(call.url.includes('/events'))return json(EMPTY_PAGE)
    if(call.method==='DELETE'){assert.deepEqual(call.body,{revision:1,confirmed:true});raw=task({revision:2,artifacts:[artifact('a1','market',{status:'expired',expiredAt:T0,deletedAt:T0})]});return json({task:raw})}
    if(call.url.endsWith('/files/a1'))return json({artifact:artifact('a1','market'),content:'[]',totalChars:2,truncated:false})
    return json({task:raw})
  });const state=useWorkflowTask('t1');let ui:ReturnType<typeof mount>|null=null
  try {await state.load();await state.openPreview('a1');let removed='';const t=parseTask(raw);ui=mount(WorkflowArtifactList,{task:t,artifacts:t.artifacts,allowDelete:true,onRemove:(id:string)=>{removed=id}})
    invoke(by(ui.root,'workflow-artifact-delete'));await nextTick();assert.equal(removed,'');assert.ok(by(ui.root,'workflow-artifact-delete-confirm'))
    const confirm=all(ui.root).find(n=>n.tag==='button'&&text(n)==='确认删除');invoke(confirm);await nextTick();assert.equal(removed,'a1');assert.equal(await state.removeFile(removed),true);assert.equal(state.preview.value,null);assert.equal(state.previewId.value,null);assert.equal(state.task.value?.artifacts[0]?.deletedAt,T0);assert.equal(usedBytes(state.task.value!),0)
    ui.cleanup();ui=mount(WorkflowArtifactList,{task:state.task.value,artifacts:state.task.value!.artifacts,allowDelete:true});assert.ok(text(ui.root).includes('已手动删除'));assert.equal(by(ui.root,'workflow-artifact-delete'),undefined)
  }finally{ui?.cleanup();state.dispose();f.restore()}
})
