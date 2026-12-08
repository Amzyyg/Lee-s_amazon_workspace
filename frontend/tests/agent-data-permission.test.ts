// Real Vue chat + synthetic HTTP only. No actual model, business query, permission write or server access.
import assert from 'node:assert/strict'
import { it } from 'node:test'
import { createRenderer, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import AgentChatView from '../src/views/agent/AgentChatView.vue'
import { workspaceViewSample } from './agent-next-sample'

class HostDocument { activeElement = null }
interface Node { tag: string; props: Record<string, unknown>; text: string; parent: Node | null; children: Node[]; style: Record<string, string>; value: string; options: unknown[]; focus: () => void; close: () => void; showModal: () => void; addEventListener: () => void; removeEventListener: () => void; getRootNode: () => object }
const noop = (): void => {}
const node = (tag: string, text = ''): Node => ({ tag, props: {}, text, parent: null, children: [], style: {}, value: '', options: [], focus: noop, close: noop, showModal: noop, addEventListener: noop, removeEventListener: noop, getRootNode: () => new HostDocument() })
function insert(el: Node, parent: Node, anchor?: Node | null): void {
  if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
  el.parent = parent
  const at = anchor ? parent.children.indexOf(anchor) : -1
  parent.children.splice(at < 0 ? parent.children.length : at, 0, el)
}
const host = createRenderer<Node, Node>({
  createElement: tag => node(tag), createText: text => node('#text', text), createComment: text => node('#comment', text),
  setText: (el, text) => { el.text = text },
  setElementText: (el, text) => { el.children = text ? [Object.assign(node('#text', text), { parent: el })] : [] },
  patchProp: (el, key, _old, value) => { el.props[key] = value },
  parentNode: el => el.parent, nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null,
  insert, remove: el => { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1); el.parent = null },
  insertStaticContent: (text, parent, anchor) => { const el = node('#static', text); insert(el, parent, anchor); return [el, el] },
  setScopeId: noop,
})
const all = (root: Node): Node[] => [root, ...root.children.flatMap(all)]
const by = (root: Node, id: string): Node[] => all(root).filter(el => el.props['data-agent'] === id)
const text = (el: Node): string => el.tag === '#text' ? el.text : el.children.map(text).join('')
const click = (el: Node | undefined): void => { assert.ok(el, 'button exists'); (el.props.onClick as () => void)() }
async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 500; i++) { if (condition()) return; await new Promise(resolve => setTimeout(resolve, 0)) }
  assert.fail('expected chat state was not reached')
}
interface Call { url: string; method: string; body: Record<string, unknown> | null }
const selection = { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' }
const runSample=(key:unknown)=>({id:'r1',sessionId:'s1',taskId:null,requestKey:key,requestHash:'offline',status:'completed',inputRefs:{userMessageId:'u1',assistantMessageId:'a1',imageIds:[]},effectiveContext:{dataAccess:'workspace',businessScope:null,taskRef:null,skillRefs:[],roleRef:null,selection,limits:{maxBusinessReads:60,maxModelSteps:32,timeoutSeconds:600}},lastSequence:1,startedAt:'2026-11-14T00:00:00Z',endedAt:'2026-11-14T00:00:01Z',error:null})
const settings = { revision: 1, channels: [{ id: 'c1', name: 'Synthetic channel', baseUrl: 'https://llm.invalid/v1', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '****', models: [{ id: 'm1', name: 'Synthetic model', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 1000, maxTokens: 100 }] }], defaultSelection: selection }
const conversation = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 's1', title: 'Synthetic chat', selection, state: 'idle', createdAt: '2026-11-13T00:00:00Z', updatedAt: '2026-11-13T00:00:00Z', lastError: null,
  businessScope: null, dataAccess: 'none', messages: [], evidence: [], compaction: { count: 0, lastAt: null, tokensBefore: null }, ...patch,
})
async function mount(options: { empty?: boolean; session?: Record<string, unknown>; patch?: (call: Call) => Response | Promise<Response> } = {}) {
  const original = globalThis.fetch, calls: Call[] = [], unexpected: string[] = []
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'Document'), renderErrors: unknown[] = []
  Object.defineProperty(globalThis, 'Document', { value: HostDocument, writable: true, configurable: true })
  let current = conversation(options.session)
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(url).replace('/api/agent', ''), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null }
    calls.push(call)
    if (call.method === 'GET' && call.url === '/settings') return Response.json(settings)
    if (call.method === 'GET' && call.url === '/sessions') return Response.json({ sessions: options.empty ? [] : [current] })
    if (call.method === 'GET' && call.url === '/sessions/s1') return Response.json(current)
    if (call.method === 'GET' && call.url === '/folders') return Response.json({ folders: [] })
    if (call.method === 'GET' && call.url === '/workspace') return Response.json(workspaceViewSample({ knowledgeEnabled: false }))
    if (call.method === 'PATCH' && call.url === '/sessions/s1') {
      if (options.patch) return options.patch(call)
      current = { ...current, dataAccess: 'workspace' }; return Response.json(current)
    }
    if (call.method === 'POST' && call.url === '/sessions') {
      current = conversation({ dataAccess: call.body?.dataAccess ?? 'none' }); return Response.json(current)
    }
    if(call.method==='POST'&&call.url==='/sessions/s1/runs')return Response.json(runSample(call.body?.requestKey),{status:202})
    if(call.method==='GET'&&call.url==='/sessions/s1/runs/r1/events?after=0')return Response.json({run:runSample('offline-request-key'),items:[{runId:'r1',sequence:1,recordedAt:'2026-11-14T00:00:01Z',type:'terminal',producer:'main',payload:{status:'completed',error:null}}],next:1,hasMore:false})
    if (call.method === 'POST' && call.url === '/sessions/s1/messages') {
      return new Response([{ type: 'start', sessionId: 's1' }, { type: 'done', session: current }].map(frame => JSON.stringify(frame)).join('\n') + '\n', { headers: { 'content-type': 'application/x-ndjson' } })
    }
    unexpected.push(`${call.method} ${call.url}`)
    return Response.json({ error: { code: 'unexpectedFixtureRequest', message: 'Blocked by test fixture' } }, { status: 500 })
  }) as typeof fetch
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/agent', name: 'agent-chat', component: AgentChatView }, { path: '/agent/settings', name: 'agent-settings', component: { render: () => null } }, { path: '/', component: { render: () => null } }] })
  await router.push('/agent'); await router.isReady()
  const root = node('root'), app = host.createApp(AgentChatView)
  app.use(router); app.config.warnHandler = noop; app.config.errorHandler = error => { renderErrors.push(error) }; app.mount(root)
  await until(() => by(root, 'switch-knowledge')[0]?.props.disabled === false && (options.empty || text(by(root, 'conversation-title')[0]!).includes('Synthetic chat')))
  const button = (): Node => by(root, 'data-permission')[0]!
  return { root, calls, button, cleanup: () => {
    app.unmount(); globalThis.fetch = original
    if (originalDocument) Object.defineProperty(globalThis, 'Document', originalDocument)
    else Reflect.deleteProperty(globalThis, 'Document')
    assert.deepEqual(unexpected, [], 'every request is bounded and intercepted')
    assert.deepEqual(renderErrors, [], 'no component or native directive error is ignored')
  } }
}
const writes = (calls: Call[]): Call[] => calls.filter(call => call.method !== 'GET')

it('shows Data access directly in the top bar, opens with no writes, and enables an existing chat in one click', async () => {
  const f = await mount()
  try {
    assert.equal(by(f.root, 'data-permission').length, 1)
    assert.ok(all(by(f.root, 'topbar')[0]!).includes(f.button()))
    assert.ok(text(f.button()).includes('数据权限'))
    assert.equal(f.button().props['aria-pressed'], false)
    assert.deepEqual(writes(f.calls), [])
    click(f.button())
    await until(() => f.button().props['aria-pressed'] === true)
    assert.deepEqual(writes(f.calls).map(({ url, method, body }) => ({ url, method, body })), [{ url: '/sessions/s1', method: 'PATCH', body: { dataAccess: 'workspace', confirmWorkspaceAccess: true } }])
    assert.ok(text(f.button()).includes('已启用'))
    assert.equal(by(f.root, 'scope-panel').length, 0, 'no navigation or permission panel is needed')
    assert.equal(by(f.root, 'switch-knowledge')[0]!.props['aria-pressed'], false, 'knowledge switch is unrelated and unchanged')
  } finally { f.cleanup() }
})

it('keeps pending access unconfirmed, blocks duplicate clicks, and never submits a message', async () => {
  let finish!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  const f = await mount({ patch: () => pending })
  try {
    click(f.button()); click(f.button()); await nextTick()
    assert.equal(writes(f.calls).length, 1)
    assert.equal(f.button().props['aria-pressed'], false)
    assert.equal(f.button().props['aria-busy'], true)
    assert.equal(f.button().props.disabled, true)
    finish(Response.json(conversation({ dataAccess: 'workspace' })))
    await until(() => f.button().props['aria-pressed'] === true)
    click(f.button()); await nextTick()
    assert.equal(writes(f.calls).length, 1, 'enabled access is not toggled off or written twice')
  } finally { f.cleanup() }
})

it('shows an uncertain write error in the conversation without pretending access was enabled or automatically retrying', async () => {
  const f = await mount({ patch: () => Response.json({ error: { code: 'unavailable', message: 'Synthetic failure' } }, { status: 503 }) })
  try {
    click(f.button())
    await until(() => by(f.root, 'data-permission-error').length === 1)
    assert.ok(text(by(f.root, 'data-permission-error')[0]!).includes('未确认'))
    assert.equal(f.button().props['aria-pressed'], false)
    assert.equal(writes(f.calls).length, 1)
    assert.equal(by(f.root, 'scope-panel').length, 0)
  } finally { f.cleanup() }
})

it('discards a late permission response after switching to a new conversation', async () => {
  let finish!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  const f = await mount({ patch: () => pending })
  try {
    click(f.button()); await nextTick()
    click(by(f.root, 'new-conversation')[0]); await nextTick()
    finish(Response.json(conversation({ dataAccess: 'workspace' })))
    await until(() => f.button().props['aria-busy'] === false)
    await nextTick()
    assert.equal(f.button().props['aria-pressed'], false, 'the new draft never inherits the previous request')
    assert.equal(writes(f.calls).length, 1)
  } finally { f.cleanup() }
})

it('restores enabled access from a loaded session, but starts a different conversation without it', async () => {
  const f = await mount({ session: { dataAccess: 'workspace' } })
  try {
    assert.equal(f.button().props['aria-pressed'], true)
    assert.equal(f.button().props.disabled, true)
    click(f.button()); assert.deepEqual(writes(f.calls), [])
    click(by(f.root, 'new-conversation')[0]); await nextTick()
    assert.equal(f.button().props['aria-pressed'], false)
    assert.deepEqual(writes(f.calls), [])
  } finally { f.cleanup() }
})

it('preserves a bound ASIN scope instead of silently widening it', async () => {
  const f = await mount({ session: { dataAccess: 'asin', businessScope: { sourceAccount: 'synthetic-account', marketId: 'synthetic-market', asin: 'B012345678', endDate: '2026-11-12', displayCurrency: 'USD' } } })
  try {
    assert.equal(f.button().props.disabled, true)
    assert.ok(String(f.button().props.title).includes('ASIN'))
    click(f.button()); assert.deepEqual(writes(f.calls), [])
  } finally { f.cleanup() }
})

it('lets a new draft opt in directly, sends no immediate request, then carries workspace access in its first creation', async () => {
  const f = await mount({ empty: true })
  try {
    click(f.button()); await nextTick()
    assert.equal(f.button().props['aria-pressed'], true)
    assert.ok(String(f.button().props.title).includes('创建会话时保存'))
    assert.deepEqual(writes(f.calls), [])
    const input = all(f.root).find(el => el.tag === 'textarea' && el.props.id === 'agent-composer-input')!
    ;(input.props['onUpdate:modelValue'] as (value: string) => void)('昨天销量')
    await nextTick()
    ;(by(f.root, 'composer')[0]!.props.onSubmit as (event: unknown) => void)({ preventDefault: noop })
    await until(() => f.calls.some(call => call.url === '/sessions/s1/runs'))
    assert.equal(f.calls.find(call => call.method === 'POST' && call.url === '/sessions')!.body!.dataAccess, 'workspace')
    assert.equal(f.calls.some(call => call.method === 'PATCH'), false)
  } finally { f.cleanup() }
})

it('does not change permission during a running conversation', async () => {
  const f = await mount({ session: { state: 'running' } })
  try {
    assert.equal(f.button().props.disabled, true)
    click(f.button()); assert.deepEqual(writes(f.calls), [])
  } finally { f.cleanup() }
})

for (const empty of [true, false]) it(`submits ${empty ? 'new' : 'existing'} chat without secure-context randomUUID and leaves waiting state`, async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!
  const original = globalThis.crypto
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues: original.getRandomValues.bind(original) } })
  const f = await mount({ empty })
  try {
    const input = all(f.root).find(el => el.tag === 'textarea' && el.props.id === 'agent-composer-input')!
    ;(input.props['onUpdate:modelValue'] as (value: string) => void)('HTTP environment regression')
    await nextTick()
    await (by(f.root, 'composer')[0]!.props.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: noop })
    await until(() => f.calls.some(call => call.url.includes('/events?after=')) && by(f.root, 'stop').length === 0 && by(f.root, 'live-reply').length === 0)
    const runs = f.calls.filter(call => call.method === 'POST' && call.url.endsWith('/runs'))
    assert.equal(runs.length, 1, 'exactly one submission, no replay')
    assert.match(String(runs[0]!.body!.requestKey), /^[A-Za-z0-9_-]{16,160}$/)
    assert.equal(by(f.root, 'send')[0]!.props.disabled, true, 'completed empty composer, not running')
  } finally { f.cleanup(); Object.defineProperty(globalThis, 'crypto', descriptor) }
})

it('restores draft and idle controls when request-key generation fails, without sending or replaying', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues() { throw Error('Synthetic random source unavailable') } } })
  const f = await mount({ empty: true })
  try {
    const input = all(f.root).find(el => el.tag === 'textarea' && el.props.id === 'agent-composer-input')!
    ;(input.props['onUpdate:modelValue'] as (value: string) => void)('Preserved draft')
    await nextTick()
    await (by(f.root, 'composer')[0]!.props.onSubmit as (event: unknown) => Promise<void>)({ preventDefault: noop })
    await until(() => by(f.root, 'stop').length === 0 && by(f.root, 'live-reply').length === 0)
    assert.equal(input.value, 'Preserved draft')
    assert.equal(by(f.root, 'send')[0]!.props.disabled, false)
    assert.deepEqual(writes(f.calls), [])
  } finally { f.cleanup(); Object.defineProperty(globalThis, 'crypto', descriptor) }
})
