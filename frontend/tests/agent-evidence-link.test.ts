// Agent chat: evidence references and the embedded settings entry, as REAL components in a plain-object host.
// Offline evidence only (stubbed fetch, SYNTHETIC ids / data, no browser, no network, no model, no business API). Passing proves the
// component wiring and state transitions, not the visual layout, real saved evidence or a real provider.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, createSSRApp, defineComponent, h, nextTick } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import AgentChatView from '../src/views/agent/AgentChatView.vue'
import AgentMarkdown from '../src/views/agent/AgentMarkdownView'
import { replyEvidence } from '../src/views/agent/agentEvidenceDisplay'
import type { EvidenceRef, Message } from '../src/types/agent'
import { workspaceViewSample } from './agent-next-sample'

const sources = import.meta.glob(['../src/views/agent/AgentChatView.vue'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const chatSource = (): string => sources['../src/views/agent/AgentChatView.vue']!.replace(/\r\n/g, '\n')

// ---------------------------------------------------------------- synthetic fixtures
const E1 = 'aaaaaaaa-1111-4111-8111-111111111111'
const E2 = 'aaaaaaaa-2222-4222-8222-222222222222' // shares the 8-character prefix with E1: a short reference to it is ambiguous
const E3 = 'bbbbbbbb-3333-4333-8333-333333333333'
const UNKNOWN = 'cccccccc-9999-4999-8999-999999999999'
const SCOPE = { sourceAccount: 'acct-a', marketId: 'US', asin: 'B012345678', endDate: '2026-11-04', displayCurrency: 'original' }
const SELECTION = { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' }
const SETTINGS = {
  revision: 1,
  channels: [{ id: 'c1', name: 'Channel', baseUrl: 'https://llm.invalid/v1', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '****', models: [{ id: 'm1', name: 'Model', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 1000, maxTokens: 100 }] }],
  defaultSelection: SELECTION,
}
const NO_MODEL_SETTINGS = { revision: 1, channels: [], defaultSelection: null }
const evidenceRaw = (id: string): Record<string, unknown> => ({
  id, toolName: 'business_sales_windows', retrievedAt: '2026-11-06T01:00:00Z', scope: SCOPE, endpoint: '/api/x', query: {}, generatedAt: null, completeness: 'complete', truncated: false, link: '/overview/diagnostics?acct=acct-a',
})
const ASSISTANT_TEXT = `Unique short #bbbbbbbb, full ${E1}, ambiguous #aaaaaaaa, unknown #cccccccc and unknown full ${UNKNOWN}.`
const conversationRaw = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 's1', title: 'First', selection: SELECTION, state: 'idle', createdAt: '2026-11-06T00:00:00Z', updatedAt: '2026-11-06T00:00:00Z', lastError: null, businessScope: SCOPE,
  compaction: { count: 0, lastAt: null, tokensBefore: null }, evidence: [evidenceRaw(E1), evidenceRaw(E2), evidenceRaw(E3)],
  messages: [
    { id: 'u1', role: 'user', text: 'Question', thinking: '', timestamp: '2026-11-06T00:00:00Z' },
    { id: 'a1', role: 'assistant', text: ASSISTANT_TEXT, thinking: '', timestamp: '2026-11-06T00:00:01Z' },
  ],
  ...patch,
})

interface Call { url: string; method: string; body: Record<string, unknown> | null }
interface Service {
  calls: Call[]
  /** Evidence ids whose stored read answers 500 (errors are visible and retryable by close / reopen). */
  failEvidence: Set<string>
  /** Settings reads: 'fail' answers 500 once per entry; a Promise holds that read until resolved. */
  settingsReads: Array<'ok' | 'fail' | Promise<void>>
  restore: () => void
}
function service(opts: { settings?: unknown; conversation?: Record<string, unknown> } = {}): Service {
  const original = globalThis.fetch
  const calls: Call[] = []
  const svc: Service = { calls, failEvidence: new Set(), settingsReads: [], restore: () => { globalThis.fetch = original } }
  const conversation = opts.conversation ?? conversationRaw()
  const summary = { ...conversation }
  delete summary.messages
  delete summary.evidence
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = { url: String(url).replace('/api/agent', ''), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null }
    calls.push(call)
    if (call.method === 'GET' && call.url === '/settings') {
      const next = svc.settingsReads.shift() ?? 'ok'
      if (next === 'fail') return Response.json({ title: 'down' }, { status: 500 })
      if (next !== 'ok') await next
      return Response.json(opts.settings ?? SETTINGS)
    }
    if (call.method === 'GET' && call.url === '/sessions') return Response.json({ sessions: [summary] })
    if (call.method === 'GET' && call.url === '/folders') return Response.json({ folders: [] })
    if (call.method === 'GET' && call.url === '/workspace') return Response.json(workspaceViewSample()) // Workspace Next summary (read-only)
    if (call.method === 'GET' && call.url === '/sessions/s1') return Response.json(conversation)
    const read = /^\/sessions\/s1\/evidence\/([^/]+)$/.exec(call.url)
    if (call.method === 'GET' && read) {
      const id = decodeURIComponent(read[1]!)
      if (svc.failEvidence.has(id)) return Response.json({ title: 'down' }, { status: 500 })
      return Response.json({ reference: evidenceRaw(id), data: { rows: [`stored-copy-of-${id.slice(0, 8)}`] } })
    }
    throw new Error(`unexpected request ${call.method} ${call.url}`)
  }) as typeof fetch
  return svc
}
async function until(condition: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 600; i += 1) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  assert.fail(`timed out waiting for ${label}`)
}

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
const fnode = (tag: string, text = ''): FNode => ({ tag, props: {}, text, parent: null, children: [], style: {}, value: '', options: [], addEventListener: noop, removeEventListener: noop, focus: noop, getRootNode: () => ({}) })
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
const classOf = (el: FNode): string => String(el.props.class ?? '')
const click = (el: FNode | undefined): void => {
  assert.ok(el, 'control exists')
  ;(el.props.onClick as () => void)()
}

interface Mounted { root: FNode; router: Router }
async function mountChat(ready: (root: FNode) => boolean): Promise<Mounted> {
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
  app.mount(root)
  await until(() => ready(root), 'the chat')
  return { root, router }
}
const composerReady = (root: FNode): boolean => byAgent(root, 'send').length === 1
async function openFirstSession(root: FNode): Promise<void> {
  await until(() => all(root).some((el) => el.tag === 'button' && classOf(el).includes('recent-item')), 'the session list')
  click(all(root).find((el) => el.tag === 'button' && classOf(el).includes('recent-item')))
  await until(() => byAgent(root,'markdown').length>0, 'the reply')
  // The approved right panel opens on Status: a loaded conversation never switches it to evidence by itself; the explicit header entry does.
  assert.equal(byAgent(root, 'context-panel').length, 0, 'loading a conversation does not open the evidence tab')
  click(byAgent(root, 'header-evidence')[0])
  await until(() => byAgent(root, 'evidence').length === 1, 'the saved evidence list')
}
const refButtons = (root: FNode): FNode[] => all(root).filter((el) => el.tag === 'button' && classOf(el) === 'cite' && el.props.title!==undefined)
const card = (root: FNode, id: string): FNode | undefined => all(root).find((el) => el.props.id === `agent-evidence-${id}`)
const rawText = (root: FNode, id: string): string | null => {
  const pre = card(root, id) ? all(card(root, id)!).find((el) => el.tag === 'pre') : undefined
  return pre ? textOf(pre) : null
}
const evidenceReads = (svc: Service, id?: string): Call[] => svc.calls.filter((call) => /^\/sessions\/s1\/evidence\//.test(call.url) && (id === undefined || call.url.endsWith(`/${id}`)))
const detailsOpen = (root: FNode): unknown => byAgent(root, 'evidence')[0]!.props.open
const collapse = async (root: FNode): Promise<void> => {
  ;(byAgent(root, 'evidence')[0]!.props.onToggle as (event: unknown) => void)({ target: { open: false } }) // what the browser fires when the user closes the <details>
  await nextTick()
}

// ---------------------------------------------------------------- reference parsing: unique vs ambiguous vs unknown
describe('reply evidence references (AgentMarkdown)', () => {
  const ids = [E1, E2, E3]
  const render = (source: string, evidenceIds: readonly string[] = ids): Promise<string> =>
    renderToString(createSSRApp({ render: () => h(AgentMarkdown, { source, evidenceIds }) }))

  it('turns only an exactly matching full id or a UNIQUE 8-character prefix of this conversation into a reference button', async () => {
    const html = await render(ASSISTANT_TEXT)
    const buttons = [...html.matchAll(/<button[^>]*class="cite"[^>]*title="([^"]+)"/g)].map((match) => match[1])
    assert.deepEqual([...buttons].sort(), [E1, E3].sort(), 'the full id and the unique short prefix; nothing else')
    assert.ok(html.includes('#aaaaaaaa'), 'the ambiguous short reference stays visible as plain text')
    assert.ok(html.includes('#cccccccc') && html.includes(UNKNOWN), 'unknown references stay visible as plain text')
    assert.equal(html.includes(`title="${UNKNOWN}"`), false)
    assert.equal(html.includes(`title="${E2}"`), false, 'the second id is never guessed from the shared prefix')
  })

  it('renders no reference button when the conversation has no saved evidence, and plain text stays a plain string', async () => {
    const none = await render(ASSISTANT_TEXT, [])
    assert.equal(/<button[^>]*class="cite"/.test(none), false)
    assert.equal(none.includes('<!--[-->'), false, 'no fragments for text without references')
    const nomatch = await render('Nothing to link here.')
    assert.equal(/<button[^>]*class="cite"/.test(nomatch), false)
    assert.equal(nomatch.includes('<!--[-->'), false)
    assert.ok(nomatch.includes('Nothing to link here.'))
  })

  it('reports the EXACT full id of the clicked reference (a short reference resolves to the one matching id)', () => {
    const opened: string[] = []
    const root = fnode('root')
    host.createApp(defineComponent({ render: () => h(AgentMarkdown, { source: ASSISTANT_TEXT, evidenceIds: ids, onOpenEvidence: (id: string) => { opened.push(id) } }) })).mount(root)
    const buttons = all(root).filter((el) => el.tag === 'button' && classOf(el) === 'cite')
    assert.equal(buttons.length, 2)
    for (const button of buttons) click(button)
    assert.deepEqual(opened.sort(), [E1, E3].sort())
  })
})

describe('reply evidence selection (replyEvidence)', () => {
  const refs = [E1, E2, E3].map((id) => ({ id } as unknown as EvidenceRef))
  const message = (text: string, extra: Record<string, unknown> = {}): Message => ({ id: 'a', role: 'assistant', text, thinking: '', timestamp: 't', ...extra }) as unknown as Message

  it('lists only references that this reply really carries (full id in the text or in its stored basis); never an unknown or merely similar id', () => {
    assert.deepEqual(replyEvidence(message(ASSISTANT_TEXT), refs).map((ref) => ref.id), [E1])
    assert.deepEqual(replyEvidence(message('Only #aaaaaaaa and #bbbbbbbb here.'), refs).map((ref) => ref.id), [], 'short ids alone prove nothing')
    assert.deepEqual(replyEvidence(message(`about ${UNKNOWN}`), refs), [], 'an id outside the conversation is not fabricated into a source')
    assert.deepEqual(replyEvidence(message('text', { basis: { evidenceIds: [E3, UNKNOWN] } }), refs).map((ref) => ref.id), [E3])
    assert.deepEqual(replyEvidence(message(ASSISTANT_TEXT), []), [])
  })
})

// ---------------------------------------------------------------- the real chat: clicking a reference
describe('real chat: a reference opens the SAVED evidence of this conversation', () => {
  it('reopens a manually collapsed list, reads only that stored item (same session, GET only), highlights it, and never refetches an open card', async () => {
    const svc = service()
    try {
      const { root } = await mountChat(composerReady)
      await openFirstSession(root)
      assert.equal(detailsOpen(root), true, 'the list starts open')
      assert.equal(textOf(byAgent(root, 'reply-evidence')[0]!).includes(E1.slice(0, 8)), true, 'the reply strip lists the one reference this reply carries')
      assert.equal(all(byAgent(root, 'reply-evidence')[0]!).filter((el) => classOf(el)==='cites').length, 1)
      assert.equal(evidenceReads(svc).length, 0, 'opening the conversation reads no stored evidence by itself')
      assert.equal(refButtons(byAgent(root,'markdown')[0]!).length, 2)

      await collapse(root)
      assert.equal(detailsOpen(root), false, 'the user can collapse the list')

      const short = refButtons(root).find((el) => el.props.title === E3)!
      click(short)
      await until(() => rawText(root, E3) !== null, 'the stored copy')
      assert.equal(detailsOpen(root), true, 'the click reopened the collapsed list')
      assert.ok(rawText(root, E3)!.includes('stored-copy-of-bbbbbbbb'))
      assert.equal(byAgent(root, 'context-panel').length, 1)
      assert.equal(evidenceReads(svc).length, 1)
      assert.equal(evidenceReads(svc)[0]!.url, `/sessions/s1/evidence/${E3}`, 'only the same session\'s stored copy of the clicked id')
      assert.equal(evidenceReads(svc)[0]!.method, 'GET')
      assert.equal(rawText(root, E1), null, 'other cards stay closed')
      assert.equal(rawText(root, E2), null)
      await until(() => classOf(card(root, E3)!).split(' ').includes('sel'), 'the highlighted card')
      assert.equal(classOf(card(root, E1)!).split(' ').includes('sel'), false)

      // Collapsed again + clicking an already open card: list reopens, highlight moves, still no second read.
      await collapse(root)
      click(refButtons(root).find((el) => el.props.title === E1))
      await until(() => rawText(root, E1) !== null, 'the second stored copy')
      assert.equal(detailsOpen(root), true)
      await until(() => classOf(card(root,E1)!).split(' ').includes('sel')&&!classOf(card(root,E3)!).split(' ').includes('sel'), 'the highlight moved')
      await collapse(root)
      click(refButtons(root).find((el) => el.props.title === E3))
      await nextTick()
      await nextTick()
      assert.equal(detailsOpen(root), true)
      assert.equal(evidenceReads(svc, E3).length, 1, 'an open card is not read again')
      assert.equal(evidenceReads(svc).length, 2)

      // Only local agent-service reads happened: no write, no model call, no business endpoint.
      assert.deepEqual(svc.calls.filter((call) => call.method !== 'GET'), [])
      for (const call of svc.calls) assert.ok(['/settings', '/sessions', '/folders', '/workspace', '/sessions/s1'].includes(call.url) || call.url.startsWith('/sessions/s1/evidence/'), call.url)
    } finally {
      svc.restore()
    }
  })

  it('the reply strip reference behaves the same way (tab switch + reopen) and a card can still be closed and reopened by hand', async () => {
    const svc = service()
    try {
      const { root } = await mountChat(composerReady)
      await openFirstSession(root)
      click(byAgent(root, 'scope-chip')[0])
      await nextTick()
      assert.equal(byAgent(root, 'context-panel').length, 0, 'another inspector tab is showing')
      await nextTick()
      click(all(byAgent(root, 'reply-evidence')[0]!).find((el) => el.tag === 'button' && classOf(el) === 'cite'))
      await until(() => rawText(root, E1) !== null, 'the stored copy')
      assert.equal(byAgent(root, 'context-panel').length, 1, 'the evidence tab was opened')
      assert.equal(detailsOpen(root), true)

      // Manual close / reopen of the card stays intact.
      const toggle = (): FNode => all(card(root, E1)!).find((el) => el.tag === 'button' && el.props['aria-expanded']!==undefined)!
      assert.equal(toggle().props['aria-expanded'], true)
      click(toggle())
      await nextTick()
      assert.equal(rawText(root, E1), null)
      assert.equal(toggle().props['aria-expanded'], false)
      click(toggle())
      await until(() => rawText(root, E1) !== null, 'the reopened copy')
      assert.equal(evidenceReads(svc, E1).length, 2, 'an explicit reopen reads the saved copy again')
    } finally {
      svc.restore()
    }
  })

  it('shows a visible error for a failed read, keeps the list open and lets the user close and retry', async () => {
    const svc = service()
    svc.failEvidence.add(E1)
    try {
      const { root } = await mountChat(composerReady)
      await openFirstSession(root)
      await collapse(root)
      click(refButtons(root).find((el) => el.props.title === E1))
      await until(() => { const c = card(root, E1); return c !== undefined && all(c).some((el) => classOf(el).includes('error-text')) }, 'the error note')
      const note = all(card(root, E1)!).find((el) => classOf(el).includes('error-text'))
      assert.ok(note, 'an error note is shown inside the card')
      assert.equal(detailsOpen(root), true, 'the list is open so the error is visible')
      assert.equal(rawText(root, E1), null, 'no data is invented')
      assert.equal(evidenceReads(svc, E1).length, 1)

      svc.failEvidence.clear()
      const toggle = all(card(root, E1)!).find((el) => el.tag === 'button' && el.props['aria-expanded']!==undefined)!
      click(toggle) // hide the failed card …
      await nextTick()
      click(all(card(root,E1)!).find((el)=>el.tag==='button'&&el.props['aria-expanded']!==undefined))
      await until(() => rawText(root, E1) !== null, 'the retried copy')
      assert.ok(rawText(root, E1)!.includes('stored-copy-of-aaaaaaaa'))
      assert.equal(evidenceReads(svc, E1).length, 2)
    } finally {
      svc.restore()
    }
  })

  it('a conversation without saved evidence shows the empty note, no list, no reference button and no read', async () => {
    const svc = service({ conversation: conversationRaw({ evidence: [] }) })
    try {
      const { root } = await mountChat(composerReady)
      await until(() => all(root).some((el) => el.tag === 'button' && classOf(el).includes('recent-item')), 'the session list')
      click(all(root).find((el) => el.tag === 'button' && classOf(el).includes('recent-item')))
      await until(() => byAgent(root,'markdown').length>0, 'the reply')
      assert.equal(byAgent(root, 'evidence').length, 0)
      assert.equal(byAgent(root, 'reply-evidence').length, 0)
      assert.equal(refButtons(root).length, 0, 'nothing is linked without a saved reference')
      assert.equal(byAgent(root, 'context-panel').length, 0, 'the on-demand inspector stays closed after a reply loads')
      click(byAgent(root, 'header-evidence')[0])
      await nextTick()
      assert.equal(byAgent(root, 'context-panel').length, 1, 'the explicit header entry opens the evidence tab')
      assert.equal(evidenceReads(svc).length, 0)
    } finally {
      svc.restore()
    }
  })

  it('wires the handler so only a known id of THIS conversation does anything (source)', () => {
    const chat = chatSource()
    const open = chat.slice(chat.indexOf('async function openEvidence'), chat.indexOf('const proposal = shallowRef'))
    assert.match(open, /const item = evidenceItems\.value\.find\(reference => reference\.id === id\)\s*\n\s*if \(!item\) return/, 'an unknown id returns before anything happens')
    assert.ok(open.indexOf('if (!item) return') < open.indexOf("openTool('context')"))
    assert.ok(open.indexOf('if (!item) return') < open.indexOf('toggleEvidence(item)'))
    assert.match(open, /evidenceListOpen\.value = true/)
    assert.doesNotMatch(open, /fetch|stream|send\(|createAgentSession/, 'no business refetch and no model call')
    assert.match(chat, /<AgentEvidenceStrip :evidence="replyEvidence\(message,\s*evidenceItems\)" @open="openEvidence"\s*\/>/)
    assert.match(chat, /fetchAgentEvidence\(id, reference\.id, controller\.signal\)/, 'the read is scoped to the open session id')
  })
})

// ---------------------------------------------------------------- embedded settings entry
describe('real chat: the settings notices open the EMBEDDED settings view', () => {
  const viewShown = (root: FNode): boolean => all(root).find(el=>el.props.id==='agent-main')?.style.display !== 'none'

  it('a failed settings read offers retry AND the embedded settings entry; the route does not change', async () => {
    const svc = service()
    svc.settingsReads.push('fail')
    try {
      const { root, router } = await mountChat((r) => byAgent(r, 'notice-settings').length === 1)
      assert.equal(byAgent(root, 'send').length, 0, 'no composer without settings')
      assert.equal(byAgent(root, 'settings-workspace').length, 0, 'the settings view is not mounted before it is asked for')
      const entry = byAgent(root, 'notice-settings')[0]!
      assert.equal(entry.tag, 'button', 'a button, not a router link')
      click(entry)
      await until(() => byAgent(root, 'settings-workspace').length === 1, 'the embedded settings')
      assert.equal(router.currentRoute.value.name, 'agent-chat', 'no router navigation to /agent/settings')
      assert.equal(viewShown(root), false, 'the chat column is hidden (and stays mounted) behind the settings view')
      assert.ok(classOf(byAgent(root,'settings-workspace')[0]!).includes('workspace-stage'))
      assert.deepEqual(svc.calls.filter((call) => call.method !== 'GET'), [])
    } finally {
      svc.restore()
    }
  })

  it('a failed settings read can still be retried from the notice', async () => {
    const svc = service()
    svc.settingsReads.push('fail')
    try {
      const { root } = await mountChat((r) => byAgent(r, 'notice-settings').length === 1)
      const retry = byAgent(root, 'settings-retry')[0]
      assert.ok(retry, 'the retry button stays next to the settings entry')
      click(retry)
      await until(() => composerReady(root), 'the composer after the retry')
      assert.equal(svc.calls.filter((call) => call.url === '/settings').length, 2)
    } finally {
      svc.restore()
    }
  })

  it('"no usable model" opens the embedded settings (no route jump); leaving is blocked while settings are busy, then allowed', async () => {
    const svc = service({ settings: NO_MODEL_SETTINGS })
    try {
      // With no usable model the auto-opened conversation is unavailable too: both notices carry the same embedded entry.
      const { root, router } = await mountChat((r) => byAgent(r, 'notice-settings').length >= 1 && byAgent(r, 'nav-chat').length === 1)
      await until(() => byAgent(root, 'notice-settings').length === 2, 'both notices')
      for (const entry of byAgent(root, 'notice-settings')) assert.equal(entry.tag, 'button')
      assert.equal(byAgent(root, 'notice-settings')[0]!.tag, 'button')
      let release: () => void = noop
      svc.settingsReads.push(new Promise<void>((resolve) => { release = resolve })) // the settings view's own read is held open
      click(byAgent(root, 'notice-settings')[0])
      await until(() => byAgent(root, 'settings-workspace').length === 1, 'the embedded settings')
      assert.equal(router.currentRoute.value.name, 'agent-chat')
      assert.equal(viewShown(root), false)

      // Busy guard: nothing can navigate away from the settings view while its read / save / test is in flight.
      await until(() => svc.calls.filter((call) => call.url === '/settings').length === 2, 'the settings view read')
      click(byAgent(root, 'nav-chat')[0])
      await nextTick()
      assert.equal(viewShown(root), false, 'the chat did not come back while settings are busy')
      assert.equal(byAgent(root, 'nav-chat')[0]!.props['aria-current'], undefined)

      release()
      await until(() => {
        click(byAgent(root, 'nav-chat')[0])
        return viewShown(root)
      }, 'leaving once the settings are idle')
      assert.equal(router.currentRoute.value.name, 'agent-chat')
    } finally {
      svc.restore()
    }
  })

  it('"selected model unavailable" in a saved conversation uses the embedded entry as well', async () => {
    const svc = service({ conversation: conversationRaw({ selection: { channelId: 'gone', modelId: 'm1', thinkingLevel: 'auto' } }) })
    try {
      const { root, router } = await mountChat(composerReady)
      // The most recent conversation is opened on mount; its saved selection points to a channel that no longer exists.
      await until(() => byAgent(root, 'notice-settings').length === 1, 'the unavailable-model notice')
      const entry = byAgent(root, 'notice-settings')[0]!
      assert.equal(entry.tag, 'button')
      click(entry)
      await until(() => byAgent(root, 'settings-workspace').length === 1, 'the embedded settings')
      assert.equal(router.currentRoute.value.name, 'agent-chat')
    } finally {
      svc.restore()
    }
  })

  it('has no router link to the settings route left inside the chat; the separate route and its top bar entry remain (source)', () => {
    const chat = chatSource()
    assert.doesNotMatch(chat, /<router-link[^>]*agent-settings/, 'the three notices no longer jump to the route')
    assert.equal((chat.match(/data-agent="notice-settings"[^>]*@click="openView\('settings'\)"/g) ?? []).length, 3, 'failed read, no usable model, unavailable model')
    assert.match(chat,/if \(settingsBusy\.value && name !== 'settings' && name !== 'models-embedding'\) return/,'both model subviews retain the busy guard')
    assert.match(chat,/<AgentSettingsView v-if="settingsVisited" v-show="hub==='models'" embedded/);assert.match(chat,/@busy="settingsBusy=\$event"/);assert.match(chat,/@back="openView\('chat'\)"/)
  })
})
