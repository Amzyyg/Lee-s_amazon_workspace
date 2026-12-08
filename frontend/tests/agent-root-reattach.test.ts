// Real Vue chat, synthetic root-run transport and plain-object renderer. No browser, provider, DB or network.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import AgentChatView from '../src/views/agent/AgentChatView.vue'
import { t } from '../src/i18n'
import { nativeHostGlobals, nativeHostNode } from './agent-native-host'
import { workspaceViewSample } from './agent-next-sample'
import { rootRunSample, rootRunEvents } from './agent-root-run-fixture'

const captureHostError = nativeHostGlobals()
const noop = (): void => {}
interface Node { tag: string; props: Record<string, unknown>; text: string; parent: Node | null; children: Node[]; style: Record<string, string>; value: string; options: unknown[]; addEventListener: () => void; removeEventListener: () => void; focus: () => void; getRootNode: () => unknown }
const node = (tag: string, text = ''): Node => nativeHostNode({ tag, text, props: {}, parent: null, children: [], style: {}, value: '', options: [], addEventListener: noop, removeEventListener: noop, focus: noop })
function insert(el: Node, parent: Node, anchor?: Node | null): void {
  if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
  el.parent = parent
  const index = anchor ? parent.children.indexOf(anchor) : -1
  parent.children.splice(index < 0 ? parent.children.length : index, 0, el)
}
const host = createRenderer<Node, Node>({
  createElement: tag => node(tag), createText: text => node('#text', text), createComment: text => node('#comment', text),
  setText: (el, text) => { el.text = text }, setElementText: (el, text) => { el.children = text ? [Object.assign(node('#text', text), { parent: el })] : [] },
  patchProp: (el, key, _old, value) => { el.props[key] = value }, parentNode: el => el.parent,
  nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null, insert,
  insertStaticContent: (content, parent, anchor) => { const el = node('#text', content); insert(el, parent, anchor); return [el, el] },
  remove: el => { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1); el.parent = null }, setScopeId: noop,
})
const all = (root: Node): Node[] => [root, ...root.children.flatMap(all)]
const text = (el: Node): string => el.tag === '#text' ? el.text : el.children.map(text).join('')
const byAgent = (root: Node, key: string): Node | undefined => all(root).find(el => el.props['data-agent'] === key)
function click(el: Node | undefined): void { assert.ok(el, 'control exists'); (el.props.onClick as () => void)() }
function select(root: Node, title: string): void { click(all(root).find(el => el.tag === 'button' && String(el.props.title).startsWith(title + ' ·'))) }
async function until(predicate: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 600; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 0)) }
  assert.fail(`Timed out: ${label}`)
}
function deferred() { let resolve!: (response: Response) => void; const promise = new Promise<Response>(done => { resolve = done }); return { promise, resolve } }
const selection = { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' }
const settings = { revision: 1, channels: [{ id: 'c1', name: 'Channel', baseUrl: 'https://llm.invalid/v1', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '****', models: [{ id: 'm1', name: 'Model', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 1000, maxTokens: 100 }] }], defaultSelection: selection }
const conversation = (id: string, state = 'idle', reply = '') => ({
  id, title: id === 's1' ? 'First' : 'Second', selection, state, createdAt: '2026-11-14T00:00:00Z', updatedAt: '2026-11-14T00:00:00Z', lastError: null, businessScope: null,
  compaction: { count: 0, lastAt: null, tokensBefore: null }, evidence: [], messages: reply ? [{ id: 'a1', role: 'assistant', text: reply, thinking: '', timestamp: '2026-11-14T00:00:00Z' }] : [],
})
interface Call { url: string; method: string; signal: AbortSignal | null | undefined }
function service(options: { runningId?: string; list?: () => Response | Promise<Response>; events?: () => Response | Promise<Response> } = {}) {
  const original = globalThis.fetch, calls: Call[] = []
  const runningId = options.runningId ?? 's1'
  let finished = false
  const run = { ...rootRunSample(runningId, 'saved-request', 'live-run'), status: 'running', endedAt: null }
  globalThis.fetch = (async (url, init) => {
    const call = { url: String(url).replace('/api/agent', ''), method: init?.method ?? 'GET', signal: init?.signal }; calls.push(call)
    if (call.url === '/settings') return Response.json(settings)
    if (call.url === '/workspace') return Response.json(workspaceViewSample())
    if (call.url === '/folders') return Response.json({ folders: [] })
    if (call.url === '/sessions') return Response.json({ sessions: [conversation('s1', runningId === 's1' ? 'running' : 'idle'), conversation('s2', runningId === 's2' ? 'running' : 'idle')] })
    if (call.url === `/sessions/${runningId}/runs` && call.method === 'GET') return options.list?.() ?? Response.json({ items: [run] })
    if (call.url.includes('/runs/live-run/events?')) return options.events?.() ?? Response.json(rootRunEvents({ ...run, status: 'completed', endedAt: '2026-11-14T00:00:01Z' }))
    if (call.url.endsWith('/runs/live-run/stop') && call.method === 'POST') return Response.json({ stopped: true })
    if (/^\/sessions\/s[12]$/.test(call.url)) {
      const id = call.url.slice(-2)
      return Response.json(conversation(id, id === runningId && !finished ? 'running' : 'idle', id === runningId && finished ? 'Saved final answer' : ''))
    }
    throw new Error(`Unexpected request ${call.method} ${call.url}`)
  }) as typeof fetch
  return { calls, run, finish: () => { finished = true }, restore: () => { globalThis.fetch = original } }
}
async function mountChat() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/agent', component: AgentChatView }, { path: '/', component: { render: () => null } }] })
  await router.push('/agent'); await router.isReady()
  const root = node('root'), app = host.createApp(AgentChatView)
  app.use(router); app.config.warnHandler = noop; app.config.errorHandler = captureHostError; app.mount(root)
  return { root, unmount: () => app.unmount() }
}
const reads = (calls: Call[]) => calls.filter(call => call.url.endsWith('/runs') && call.method === 'GET')
const follows = (calls: Call[]) => calls.filter(call => call.url.includes('/events?'))
const writes = (calls: Call[]) => calls.filter(call => call.method !== 'GET')

describe('automatic root-run reattachment', () => {
  for (const runningId of ['s1', 's2']) it(`${runningId === 's1' ? 'initial/reload' : 'explicit'} open follows the newest non-terminal run, shows progress then the done session without POST`, async () => {
    const next = deferred()
    let pages = 0
    const stub = service({ runningId, list: () => Response.json({ items: [
      { ...rootRunSample(runningId, 'old', 'old-run'), status: 'running', startedAt: '2026-11-13T00:00:00Z' },
      { ...rootRunSample(runningId, 'new', 'live-run'), status: 'accepted', startedAt: '2026-11-14T00:00:00Z' },
      { ...rootRunSample(runningId, 'terminal', 'finished-run'), startedAt: '2026-11-15T00:00:00Z' },
    ] }), events: () => ++pages === 1 ? Response.json(rootRunEvents(stub.run, [{ type: 'start', sessionId: runningId }, { type: 'delta', text: 'Saved live progress' }])) : next.promise })
    const view = await mountChat()
    try {
      if (runningId === 's2') { await until(() => !!byAgent(view.root, 'send'), 'idle initial session'); select(view.root, 'Second') }
      await until(() => text(view.root).includes('Saved live progress'), 'saved progress rendered')
      assert.ok(byAgent(view.root, 'stop'))
      assert.equal(reads(stub.calls).length, 1)
      stub.finish()
      next.resolve(Response.json({ run: { ...stub.run, status: 'completed', lastSequence: 2 }, items: [], next: 2, hasMore: false }))
      await until(() => text(view.root).includes('Saved final answer') && !!byAgent(view.root, 'send'), 'done session adopted')
      assert.ok(follows(stub.calls).every(call => call.url.includes('/live-run/')))
      assert.deepEqual(writes(stub.calls), [])
    } finally { view.unmount(); stub.restore() }
  })

  for (const exit of ['unmount', 'switch']) it(`${exit} stops observation only and ignores late frames`, async () => {
    const pending = deferred()
    const stub = service({ events: () => pending.promise })
    const view = await mountChat()
    try {
      await until(() => follows(stub.calls).length === 1, 'following')
      if (exit === 'unmount') view.unmount()
      else { select(view.root, 'Second'); await until(() => text(byAgent(view.root, 'conversation-title')!) === 'Second', 'second session') }
      assert.equal(follows(stub.calls)[0]!.signal?.aborted, true)
      pending.resolve(Response.json(rootRunEvents({ ...stub.run, status: 'completed' }, [{ type: 'delta', text: 'LATE OLD FRAME' }])))
      await new Promise(resolve => setTimeout(resolve, 15)); await nextTick()
      assert.equal(text(view.root).includes('LATE OLD FRAME'), false)
      if (exit === 'switch') assert.equal(text(byAgent(view.root, 'conversation-title')!), 'Second')
      assert.deepEqual(writes(stub.calls), [])
    } finally { if (exit !== 'unmount') view.unmount(); stub.restore() }
  })

  it('ignores a late root-run list after switching sessions, without following or stopping it', async () => {
    const pending = deferred(), stub = service({ list: () => pending.promise }), view = await mountChat()
    try {
      await until(() => reads(stub.calls).length === 1, 'root list requested')
      select(view.root, 'Second')
      await until(() => text(byAgent(view.root, 'conversation-title')!) === 'Second', 'second session')
      pending.resolve(Response.json({ items: [stub.run] }))
      await new Promise(resolve => setTimeout(resolve, 15)); await nextTick()
      assert.equal(follows(stub.calls).length, 0)
      assert.deepEqual(writes(stub.calls), [])
    } finally { view.unmount(); stub.restore() }
  })

  for (const fail of [false, true]) it(`${fail ? 'run-list error' : 'no non-terminal run'} preserves the remote-running banner without follow or retry`, async () => {
    const stub = service({ list: () => fail ? Response.json({ message: 'synthetic list failure' }, { status: 503 }) : Response.json({ items: [rootRunSample()] }) }), view = await mountChat()
    try {
      await until(() => reads(stub.calls).length === 1 && text(view.root).includes(t('agent.chat.runningElsewhere')), 'remote banner')
      await new Promise(resolve => setTimeout(resolve, 15)); await nextTick()
      assert.equal(follows(stub.calls).length, 0)
      assert.equal(reads(stub.calls).length, 1)
      assert.deepEqual(writes(stub.calls), [])
      if (fail) assert.ok(all(view.root).some(el => el.props.role === 'alert' && text(el).length > 0), 'existing run error is visible')
    } finally { view.unmount(); stub.restore() }
  })

  it('explicit Stop targets the reattached root run only', async () => {
    const pending = deferred(), stub = service({ events: () => pending.promise }), view = await mountChat()
    try {
      await until(() => !!byAgent(view.root, 'stop') && follows(stub.calls).length === 1, 'reattached Stop')
      click(byAgent(view.root, 'stop'))
      await until(() => writes(stub.calls).length === 1, 'stop sent')
      assert.equal(writes(stub.calls)[0]!.url, '/sessions/s1/runs/live-run/stop')
      assert.equal(writes(stub.calls)[0]!.method, 'POST')
      stub.finish(); pending.resolve(Response.json(rootRunEvents({ ...stub.run, status: 'cancelled' })))
      await until(() => !!byAgent(view.root, 'send'), 'stopped run settled')
      assert.equal(writes(stub.calls).length, 1)
    } finally { view.unmount(); stub.restore() }
  })
})
