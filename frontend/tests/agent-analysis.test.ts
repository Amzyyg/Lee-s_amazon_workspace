// Analysis methods (docs/agent/ANALYSIS-METHODS-CONTRACT.md): strict parsing, request field, streaming-only block hiding, selector state,
// shared flowchart / mind-map layout and the actual components. Offline evidence only (pure parsers, SSR strings, a plain-object component
// host, a stubbed fetch and source checks): no browser, no network, no model, no business API. Every fixture below is a SYNTHETIC test value,
// not a copy of the backend catalog, and passing proves neither visual layout nor real interaction in a browser.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, createSSRApp, defineComponent, h, nextTick } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { fetchAnalysisMethods, parseAnalysisGraph, parseAnalysisMethod, parseAnalysisMethods, parseConversation, parseStreamFrame, streamAgentMessage } from '../src/api/agent'
import { t } from '../src/i18n'
import { enAgent } from '../src/i18n/en.agent'
import { enAnalysis } from '../src/i18n/agentAnalysis'
import { zhCNAgent } from '../src/i18n/zh-CN.agent'
import { ANALYSIS_NODE_STATUSES, type AnalysisGraph, type AnalysisMethod, type EvidenceRef, type Message } from '../src/types/agent'
import AgentAnalysisGraph from '../src/views/agent/AgentAnalysisGraph.vue'
import AgentAnalysisSelector from '../src/views/agent/AgentAnalysisSelector.vue'
import AgentChatView from '../src/views/agent/AgentChatView.vue'
import AgentMarkdown from '../src/views/agent/AgentMarkdownView'
import { stripAdviceBlock } from '../src/views/agent/agentAdvice'
import { analysisBlockHidden, analysisNotice, layoutGraph, previewNodes, statusCounts, stripAnalysisBlock, type GraphLayout } from '../src/views/agent/agentAnalysis'
import { useAgentAnalysis } from '../src/views/agent/useAgentAnalysis'
import { workspaceViewSample } from './agent-next-sample'

const sources = import.meta.glob(['../src/views/agent/*.vue', '../src/views/agent/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const src = (name: string): string => {
  const value = sources[`../src/views/agent/${name}`]
  assert.ok(value !== undefined, name)
  return value.replace(/\r\n/g, '\n')
}
const between = (text: string, from: string, to: string): string => {
  const start = text.indexOf(from)
  assert.ok(start >= 0, from)
  const end = text.indexOf(to, start + from.length)
  assert.ok(end > start, to)
  return text.slice(start, end)
}

// ---------------------------------------------------------------- synthetic fixtures
const SCOPE = { sourceAccount: 'acct-a', marketId: 'US', asin: 'B012345678', endDate: '2026-11-04', displayCurrency: 'original' }
const CONVERSATION = {
  id: 's1',
  title: 't',
  selection: { channelId: 'c', modelId: 'm', thinkingLevel: 'auto' },
  state: 'idle',
  createdAt: '2026-11-06T00:00:00Z',
  updatedAt: '2026-11-06T00:00:00Z',
  lastError: null,
  businessScope: SCOPE,
  compaction: { count: 0, lastAt: null, tokensBefore: null },
  evidence: [],
}
const USER = { id: 'u1', role: 'user', text: 'Question', thinking: '', timestamp: '2026-11-06T00:00:00Z' }
const ASSISTANT = { id: 'a1', role: 'assistant', text: 'Reply', thinking: '', timestamp: '2026-11-06T00:00:01Z' }
const conversationWith = (...messages: Record<string, unknown>[]): unknown => ({ ...CONVERSATION, messages })

const node = (id: string, parentId: string | null, title: string, question = `Question of ${title}`): Record<string, unknown> => ({ id, parentId, title, question })
const baseNodes = (): Record<string, unknown>[] => [
  node('r', null, 'Root'),
  node('a', 'r', 'Scope'),
  node('b', 'r', 'Windows'),
  node('c', 'r', 'Budget'),
  node('d', 'r', 'Sample'),
  node('b1', 'b', 'Coverage'),
]
const baseEdges = (): Record<string, unknown>[] => [
  { from: 'b', to: 'a', label: 'depends <b>on</b>' },
  { from: 'd', to: 'c', label: 'sample' },
]
const rawMethod = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'method-one', version: 1, title: 'Method <i>One</i>', description: 'Describes the method', nodes: baseNodes(), edges: baseEdges(), ...patch,
})
const rawGraph = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  methodId: 'method-one',
  methodVersion: 1,
  title: 'Method One',
  nodes: [
    { ...node('r', null, 'Root'), status: 'observed', summary: 'Observed <script>alert(1)</script> fact', evidenceIds: ['ev-1'] },
    { ...node('a', 'r', 'Scope'), status: 'hypothesis', summary: 'Might be so', evidenceIds: [] },
    { ...node('b', 'r', 'Windows'), status: 'counterevidence', summary: 'Contradicts', evidenceIds: ['ev-1', 'ev-gone'] },
    { ...node('c', 'r', 'Budget'), status: 'missing', summary: '', evidenceIds: [] },
    { ...node('d', 'r', 'Sample'), status: 'unexamined', summary: '', evidenceIds: [] },
    { ...node('b1', 'b', 'Coverage'), status: 'notApplicable', summary: 'Not relevant', evidenceIds: [] },
  ],
  edges: baseEdges(),
  ...patch,
})
const evidenceRef = (id: string): EvidenceRef => ({
  id, toolName: 'business_sales_windows', retrievedAt: '2026-11-06T01:00:00Z', scope: SCOPE as NonNullable<EvidenceRef['scope']>, endpoint: '/api/x', query: {}, generatedAt: null, completeness: 'complete', truncated: false, link: '/overview/diagnostics?acct=acct-a',
})
const method = (patch: Record<string, unknown> = {}): AnalysisMethod => parseAnalysisMethod(rawMethod(patch))
const graph = (patch: Record<string, unknown> = {}): AnalysisGraph => parseAnalysisGraph(rawGraph(patch))
const rawBasis = (requestMessageId: string, turn: number): Record<string, unknown> => ({
  requestMessageId, scope: null, role: null, knowledgeRefs: [], memoryRefs: [], skillRefs: [], researchIds: [], tools: [`tool-${turn}`], evidenceIds: [], status: 'complete', mcpUsed: false,
})

interface Call {
  url: string
  method: string
  body: Record<string, unknown> | null
}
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
const catalogResponse = (): Response => Response.json({ methods: [rawMethod(), rawMethod({ id: 'method-two', title: 'Second', nodes: [node('only', null, 'Only node')], edges: [] })] })

import { rootRunSample, rootRunEvents } from './agent-root-run-fixture'
import { nativeHostGlobals, nativeHostNode } from './agent-native-host'
const captureHostError=nativeHostGlobals()
// ---------------------------------------------------------------- plain-object component host (no DOM)
// Nodes carry just enough DOM-shaped surface (style / value / no-op listeners) for v-show and v-model directives to run.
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
  /** v-model on a <select> walks `options`. */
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
  // Large static template parts are stringified by the compiler: keep them as one opaque node (their markup is not inspectable).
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
const mount = (component: ReturnType<typeof defineComponent> | (() => ReturnType<typeof h>)): FNode => {
  const root = fnode('root')
  const app=host.createApp(typeof component === 'function' ? defineComponent({ render: component }) : component);app.config.errorHandler=captureHostError;app.mount(root)
  return root
}
const click = (el: FNode | undefined): void => {
  assert.ok(el, 'control exists')
  ;(el.props.onClick as () => void)()
}
const nodeIds = (root: FNode): string[] => all(root).filter((el) => typeof el.props['data-node'] === 'string').map((el) => String(el.props['data-node']))
const linkKeys = (root: FNode): string[] => all(root).filter((el) => typeof el.props['data-link'] === 'string').map((el) => String(el.props['data-link']))

// ---------------------------------------------------------------- F1/F2: strict parsing
describe('analysis catalog and message parsing', () => {
  it('parses the catalog exactly: ids, order, parents and edges come straight from the backend payload', () => {
    const methods = parseAnalysisMethods({ methods: [rawMethod(), rawMethod({ id: 'method-two', nodes: [node('x', null, 'X')], edges: [] })] })
    assert.deepEqual(methods.map((item) => item.id), ['method-one', 'method-two'])
    assert.deepEqual(methods[0]!.nodes.map((item) => [item.id, item.parentId]), [['r', null], ['a', 'r'], ['b', 'r'], ['c', 'r'], ['d', 'r'], ['b1', 'b']])
    assert.deepEqual(methods[0]!.edges.map((edge) => `${edge.from}>${edge.to}`), ['b>a', 'd>c'])
    assert.equal(methods[0]!.version, 1)
    assert.equal(parseAnalysisMethods({ methods: [] }).length, 0, 'an empty catalog is a valid (visible empty) state')
  })

  it('accepts any positive integer version (not only 1) in catalog entries, message refs and graph snapshots', () => {
    assert.equal(parseAnalysisMethod(rawMethod({ version: 3 })).version, 3)
    assert.equal(parseAnalysisMethods({ methods: [rawMethod({ version: 2 })] })[0]!.version, 2)
    const parsed = parseConversation(conversationWith({ ...USER, analysisMethod: { id: 'method-one', version: 4, title: 'Method One' } }, { ...ASSISTANT, analysisGraph: rawGraph({ methodVersion: 4 }) }))
    assert.equal(parsed.messages[0]!.analysisMethod!.version, 4)
    assert.equal(parsed.messages[1]!.analysisGraph!.methodVersion, 4, 'a historical snapshot keeps its own version')
  })

  const badMethods: Array<[string, Record<string, unknown>]> = [
    ['version zero', { version: 0 }],
    ['negative version', { version: -1 }],
    ['fractional version', { version: 1.5 }],
    ['version as a string', { version: '2' }],
    ['missing version', { version: undefined }],
    ['empty node list', { nodes: [] }],
    ['duplicate node id', { nodes: [node('r', null, 'A'), node('r', null, 'B')] }],
    ['unknown parent', { nodes: [node('r', null, 'A'), node('x', 'ghost', 'B')] }],
    ['self parent', { nodes: [node('r', null, 'A'), node('x', 'x', 'B')] }],
    ['parent cycle', { nodes: [node('x', 'y', 'X'), node('y', 'x', 'Y'), node('r', null, 'R')] }],
    ['missing parentId key (not null)', { nodes: [{ id: 'r', title: 'A', question: 'Q' }] }],
    ['blank title', { nodes: [node('r', null, ' ')] }],
    ['edge to an unknown node', { edges: [{ from: 'a', to: 'ghost', label: 'x' }] }],
    ['self edge', { edges: [{ from: 'a', to: 'a', label: 'x' }] }],
    ['duplicate edge', { edges: [{ from: 'a', to: 'b', label: 'x' }, { from: 'a', to: 'b', label: 'y' }] }],
  ]
  for (const [name, patch] of badMethods) {
    it(`rejects a malformed catalog method: ${name}`, () => {
      assert.throws(() => parseAnalysisMethod(rawMethod(patch)))
    })
  }

  it('rejects duplicate method ids and a non-array catalog', () => {
    assert.throws(() => parseAnalysisMethods({ methods: [rawMethod(), rawMethod()] }))
    assert.throws(() => parseAnalysisMethods({ methods: 'nope' }))
    assert.throws(() => parseAnalysisMethods(null))
  })

  it('keeps legacy messages unchanged: no analysis field is attached at all', () => {
    const parsed = parseConversation(conversationWith(USER, ASSISTANT))
    for (const message of parsed.messages) {
      assert.equal('analysisMethod' in message, false)
      assert.equal('analysisGraph' in message, false)
      assert.equal('analysisIssue' in message, false)
    }
    const explicit = parseConversation(conversationWith({ ...USER, analysisMethod: null }, { ...ASSISTANT, analysisGraph: null, analysisIssue: null }))
    assert.equal('analysisMethod' in explicit.messages[0]!, false)
    assert.equal('analysisGraph' in explicit.messages[1]!, false)
    const legacy: Message = { id: 'a', role: 'assistant', text: 'x', thinking: '', timestamp: 't' }
    assert.equal(legacy.analysisGraph, undefined, 'older typed fixtures stay valid')
  })

  it('parses the user method label, the assistant snapshot of ALL nodes and an issue', () => {
    const parsed = parseConversation(conversationWith(
      { ...USER, analysisMethod: { id: 'method-one', version: 1, title: 'Method One' } },
      { ...ASSISTANT, analysisGraph: rawGraph() },
      { ...ASSISTANT, id: 'a2', analysisIssue: { code: 'analysisInvalid', message: 'Not saved' } },
    ))
    assert.deepEqual(parsed.messages[0]!.analysisMethod, { id: 'method-one', version: 1, title: 'Method One' })
    const snapshot = parsed.messages[1]!.analysisGraph!
    assert.equal(snapshot.nodes.length, 6)
    assert.deepEqual(snapshot.nodes.map((item) => item.status), ['observed', 'hypothesis', 'counterevidence', 'missing', 'unexamined', 'notApplicable'])
    assert.deepEqual(snapshot.nodes[2]!.evidenceIds, ['ev-1', 'ev-gone'])
    assert.deepEqual(parsed.messages[2]!.analysisIssue, { code: 'analysisInvalid', message: 'Not saved' })
    assert.equal(parsed.messages[2]!.analysisGraph, undefined)
  })

  it('normalizes an absent / null summary and label to an empty string and accepts a done frame carrying the graph', () => {
    const lenient = rawGraph()
    ;(lenient.nodes as Record<string, unknown>[])[3] = { ...node('c', 'r', 'Budget'), status: 'missing', summary: null, evidenceIds: [] }
    ;(lenient.edges as Record<string, unknown>[])[0] = { from: 'b', to: 'a' }
    const parsed = parseAnalysisGraph(lenient)
    assert.equal(parsed.nodes[3]!.summary, '')
    assert.equal(parsed.edges[0]!.label, '')
    const frame = parseStreamFrame({ type: 'done', session: conversationWith({ ...ASSISTANT, analysisGraph: rawGraph() }) })
    assert.equal(frame.type === 'done' && frame.session.messages[0]!.analysisGraph!.nodes.length, 6)
  })

  const badGraphs: Array<[string, Record<string, unknown>]> = [
    ['methodVersion zero', { methodVersion: 0 }],
    ['fractional methodVersion', { methodVersion: 2.5 }],
    ['unknown status', { nodes: [{ ...node('r', null, 'Root'), status: 'done', summary: '', evidenceIds: [] }] }],
    ['progress style number as status', { nodes: [{ ...node('r', null, 'Root'), status: 80, summary: '', evidenceIds: [] }] }],
    ['evidenceIds not an array', { nodes: [{ ...node('r', null, 'Root'), status: 'observed', summary: '', evidenceIds: 'ev-1' }] }],
    ['duplicate evidence ids', { nodes: [{ ...node('r', null, 'Root'), status: 'observed', summary: '', evidenceIds: ['ev-1', 'ev-1'] }] }],
    ['empty evidence id', { nodes: [{ ...node('r', null, 'Root'), status: 'observed', summary: '', evidenceIds: [''] }] }],
    ['unknown parent', { nodes: [{ ...node('r', 'ghost', 'Root'), status: 'unexamined', summary: '', evidenceIds: [] }] }],
    ['edge to an unknown node', { edges: [{ from: 'r', to: 'ghost', label: 'x' }] }],
    ['no nodes', { nodes: [] }],
    ['blank method id', { methodId: ' ' }],
  ]
  for (const [name, patch] of badGraphs) {
    it(`rejects a malformed graph: ${name}`, () => {
      assert.throws(() => parseAnalysisGraph(rawGraph(patch)))
      assert.throws(() => parseConversation(conversationWith({ ...ASSISTANT, analysisGraph: rawGraph(patch) })))
    })
  }

  it('keeps each field on its own role and rejects the others', () => {
    assert.throws(() => parseConversation(conversationWith({ ...ASSISTANT, analysisMethod: { id: 'm', version: 1, title: 'M' } })))
    assert.throws(() => parseConversation(conversationWith({ ...USER, analysisGraph: rawGraph() })))
    assert.throws(() => parseConversation(conversationWith({ ...USER, analysisIssue: { code: 'x', message: 'y' } })))
    assert.throws(() => parseConversation(conversationWith({ ...USER, analysisMethod: { id: 'm', version: 0, title: 'M' } })))
    assert.throws(() => parseConversation(conversationWith({ ...ASSISTANT, analysisIssue: { code: 1, message: 'y' } })))
  })
})

// ---------------------------------------------------------------- F1: request field + catalog read
describe('request field and catalog read', () => {
  it('GETs the catalog from the local agent service only, with no body', async () => {
    const stub = stubFetch(() => catalogResponse())
    try {
      const methods = await fetchAnalysisMethods(new AbortController().signal)
      assert.equal(methods.length, 2)
      assert.equal(stub.calls.length, 1)
      assert.equal(stub.calls[0]!.url, '/api/agent/analysis/methods')
      assert.equal(stub.calls[0]!.method, 'GET')
      assert.equal(stub.calls[0]!.body, null)
    } finally {
      stub.restore()
    }
  })

  const ndjson = (): Response => new Response('', { headers: { 'content-type': 'application/x-ndjson' } })

  it('appends analysisMethodId after roleRef; absent or null keeps the ordinary request byte-for-byte', async () => {
    const stub = stubFetch(() => ndjson())
    try {
      const signal = new AbortController().signal
      await streamAgentMessage('s1', 'Hi', signal, () => {}, [], [], [], [], [], { id: 'role1', version: 2 }, 'asin-ads')
      await streamAgentMessage('s1', 'Hi', signal, () => {}, [], [], [], [], [], { id: 'role1', version: 2 })
      await streamAgentMessage('s1', 'Hi', signal, () => {}, [], [], [], [], [], null, null)
      await streamAgentMessage('s1', 'Hi', signal, () => {})
      assert.equal(stub.calls[0]!.body!.analysisMethodId, 'asin-ads')
      assert.deepEqual(stub.calls[0]!.body!.roleRef, { id: 'role1', version: 2 }, 'the earlier role feature is untouched')
      assert.equal('analysisMethodId' in stub.calls[1]!.body!, false)
      assert.equal('analysisMethodId' in stub.calls[2]!.body!, false)
      assert.deepEqual(stub.calls[3]!.body, { text: 'Hi' })
      for (const call of stub.calls) assert.ok(call.url.endsWith('/sessions/s1/messages'))
      assert.equal(stub.calls.length, 4, 'one request per call, no extra business request')
    } finally {
      stub.restore()
    }
  })

  it('sends the ACTUAL selected analysisMethodVersion with the id; a legacy call without a version keeps the old request', async () => {
    const stub = stubFetch(() => ndjson())
    try {
      const signal = new AbortController().signal
      await streamAgentMessage('s1', 'Hi', signal, () => {}, [], [], [], [], [], null, 'asin-ads', 3)
      await streamAgentMessage('s1', 'Hi', signal, () => {}, [], [], [], [], [], null, null, 3)
      await streamAgentMessage('s1', 'Hi', signal, () => {}, [], [], [], [], [], null, 'asin-ads')
      assert.equal(stub.calls[0]!.body!.analysisMethodId, 'asin-ads')
      assert.equal(stub.calls[0]!.body!.analysisMethodVersion, 3)
      assert.equal('analysisMethodId' in stub.calls[1]!.body!, false, 'a version never travels without a method id')
      assert.equal('analysisMethodVersion' in stub.calls[1]!.body!, false)
      assert.equal('analysisMethodVersion' in stub.calls[2]!.body!, false)
    } finally {
      stub.restore()
    }
  })
})

// ---------------------------------------------------------------- F4: streaming block hiding
describe('hiding the reserved agent-analysis block from STREAMING text only', () => {
  const block = '```agent-analysis\n{"methodId":"m","nodes":[]}\n```'
  const advice = '```agent-advice\n{"version":1,"items":[]}\n```'

  it('removes a closed block, an unfinished tail and a half-typed opener, keeping ordinary text', () => {
    const closed = stripAnalysisBlock(`Findings first.\n\n${block}\n\nTail.`)
    assert.equal(closed.hidden, true)
    assert.ok(closed.text.includes('Findings first.') && closed.text.includes('Tail.'))
    assert.ok(!closed.text.includes('agent-analysis') && !closed.text.includes('methodId'))
    assert.deepEqual(stripAnalysisBlock('Text\n\n```agent-analysis\n{"methodId":"m","no'), { text: 'Text', hidden: true })
    assert.deepEqual(stripAnalysisBlock('Text\n\n```agent-analysis'), { text: 'Text', hidden: true })
    assert.deepEqual(stripAnalysisBlock('Text\n\n```agent-analy'), { text: 'Text', hidden: true })
    assert.deepEqual(stripAnalysisBlock('Text\n\n~~~agent-analysis\n{"a":1}'), { text: 'Text', hidden: true })
  })

  it('leaves everything else untouched, including ordinary code and a reserved example inside another fence', () => {
    const nested = '````md\n```agent-analysis\n{}\n```\n````'
    for (const text of ['plain', 'Text\n\n```js\nconst a = 1\n```', 'Text\n\n```bash\nls', 'inline ```agent-analysis``` example', '', nested]) {
      assert.deepEqual(stripAnalysisBlock(text), { text, hidden: false })
      assert.equal(analysisBlockHidden(text), false)
    }
  })

  it('coexists with the advice block: each notice follows only its own block, and both vanish from streaming text', () => {
    const both = `Narrative.\n\n${advice}\n\n${block}`
    const advised = stripAdviceBlock(both)
    assert.equal(advised.hidden, true)
    assert.ok(!advised.text.includes('agent-advice') && !advised.text.includes('agent-analysis') && !advised.text.includes('methodId'))
    assert.ok(advised.text.includes('Narrative.'))
    assert.equal(analysisBlockHidden(both), true)
    assert.equal(analysisBlockHidden(`Narrative.\n\n${advice}`), false, 'an advice block alone is not an analysis block')
    assert.equal(stripAdviceBlock(`Narrative.\n\n${block}`).hidden, false, 'an analysis block alone does not trigger the advice notice')
    assert.equal(stripAdviceBlock(`Narrative.\n\n${block}`).text, 'Narrative.')
    assert.equal(analysisBlockHidden('Narrative.\n\n```agent-advice\n{"v'), false)
    assert.equal(stripAdviceBlock('Text\n\n```agent-advice\n{"v').hidden, true, 'the existing advice behaviour is unchanged')
  })

  it('hides the block from streaming Markdown while a FINISHED message shows its stored text verbatim', async () => {
    const source = `Narrative.\n\n${block}`
    const live = await renderToString(createSSRApp({ render: () => h(AgentMarkdown, { source, streaming: true }) }))
    assert.ok(live.includes('Narrative.'))
    assert.doesNotMatch(live, /agent-analysis|methodId/)
    const unfinished = await renderToString(createSSRApp({ render: () => h(AgentMarkdown, { source: 'Narrative.\n\n```agent-analysis\n{"meth', streaming: true }) }))
    assert.doesNotMatch(unfinished, /agent-analysis|meth/)
    const done = await renderToString(createSSRApp({ render: () => h(AgentMarkdown, { source, streaming: false }) }))
    assert.match(done, /agent-analysis/, 'an unaccepted block stays visible next to its issue')
  })

  it('shows the organizing notice only while the stream holds the block, and never builds a graph from the stream', () => {
    const chat = src('AgentChatView.vue')
    assert.match(chat, /const analysisOrganizing = computed\(\(\) => pendingUser\.value !== null && analysisBlockHidden\(stream\.value\.text\)\)/)
    assert.match(chat, /<p v-if="analysisOrganizing"[^>]*data-agent="analysis-organizing"/)
    assert.match(chat, /stripAdviceBlock\(stream\.value\.text\)\.hidden/, 'the advice notice is kept')
    assert.doesNotMatch(src('agentAnalysis.ts'), /JSON\.parse/)
    assert.doesNotMatch(src('AgentAnalysisGraph.vue'), /JSON\.parse/)
    assert.match(chat, /:nodes="analysisShown\.analysisGraph\.nodes"/, 'only the authoritative stored message produces a graph')
  })
})

// ---------------------------------------------------------------- F3: shared layout of both views
function assertLayoutSound(layout: GraphLayout): void {
  for (const box of layout.boxes) {
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= layout.width && box.y + box.h <= layout.height, `${box.id} inside the canvas`)
  }
  for (let i = 0; i < layout.boxes.length; i += 1) {
    for (let j = i + 1; j < layout.boxes.length; j += 1) {
      const a = layout.boxes[i]!
      const b = layout.boxes[j]!
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
      assert.equal(overlap, false, `${a.id} and ${b.id} must not overlap`)
    }
  }
  for (const link of layout.links) assert.match(link.d, /^M[-\d. ]+[CHV]/, `${link.key} has a drawable path`)
}

const wideNodes = (): { id: string; parentId: string | null }[] => [
  { id: 'root', parentId: null },
  ...Array.from({ length: 13 }, (_, i) => ({ id: `n${i}`, parentId: 'root' })),
  { id: 'deep1', parentId: 'n2' },
  { id: 'deep2', parentId: 'deep1' },
]
const wideEdges = [{ from: 'n4', to: 'n5', label: 'same column' }, { from: 'n9', to: 'n1', label: 'upwards' }, { from: 'deep2', to: 'n12', label: 'far' }]

describe('flowchart and mind-map layouts over the SAME nodes and links', () => {
  const small = method()
  for (const [name, nodes, edges] of [['small tree', small.nodes, small.edges], ['wide tree', wideNodes(), wideEdges]] as const) {
    it(`${name}: both modes keep every node id, every parent link and every edge, deterministically`, () => {
      const flow = layoutGraph(nodes, edges, 'flow')
      const mind = layoutGraph(nodes, edges, 'mind')
      const ids = nodes.map((item) => item.id)
      assert.deepEqual(flow.boxes.map((box) => box.id), ids)
      assert.deepEqual(mind.boxes.map((box) => box.id), ids)
      const expected = [...nodes.filter((item) => item.parentId !== null).map((item) => `${item.parentId}>${item.id}`), ...edges.map((edge) => `${edge.from}>${edge.to}`)].sort()
      assert.deepEqual(flow.links.map((link) => link.key).sort(), expected)
      assert.deepEqual(mind.links.map((link) => link.key).sort(), expected)
      assert.deepEqual(flow.links.map((link) => [link.key, link.kind, link.label]), mind.links.map((link) => [link.key, link.kind, link.label]))
      assert.deepEqual(layoutGraph(nodes, edges, 'flow'), flow, 'flow layout is stable')
      assert.deepEqual(layoutGraph(nodes, edges, 'mind'), mind, 'mind layout is stable')
      assertLayoutSound(flow)
      assertLayoutSound(mind)
      assert.notEqual(JSON.stringify(flow.boxes.map((box) => [box.x, box.y])), JSON.stringify(mind.boxes.map((box) => [box.x, box.y])), 'the two views really differ in geometry')
    })
  }

  it('flowchart: directional columns - every parent sits left of its children and branch links carry arrowheads', () => {
    const flow = layoutGraph(wideNodes(), wideEdges, 'flow')
    const at = new Map(flow.boxes.map((box) => [box.id, box]))
    for (const item of wideNodes()) if (item.parentId !== null) assert.ok(at.get(item.parentId)!.x < at.get(item.id)!.x, `${item.parentId} -> ${item.id}`)
    assert.ok(flow.links.filter((link) => link.kind === 'branch').every((link) => link.arrow))
    assert.ok(flow.links.filter((link) => link.kind === 'cross').every((link) => link.arrow && link.d.includes('C')))
  })

  it('mind map: one centred root with branches growing to BOTH sides, no arrowheads on branches', () => {
    const mind = layoutGraph(wideNodes(), wideEdges, 'mind')
    const at = new Map(mind.boxes.map((box) => [box.id, box]))
    const root = at.get('root')!
    assert.equal(root.side, 0)
    const kids = wideNodes().filter((item) => item.parentId === 'root').map((item) => at.get(item.id)!)
    assert.ok(kids.some((box) => box.x < root.x) && kids.some((box) => box.x > root.x))
    assert.ok(kids.every((box) => (box.side === -1) === (box.x < root.x)))
    assert.ok(Math.abs(kids.filter((box) => box.side === 1).length - kids.filter((box) => box.side === -1).length) <= 1, 'balanced sides')
    assert.ok(Math.min(...kids.map((box) => box.y)) <= root.y && root.y <= Math.max(...kids.map((box) => box.y)), 'root sits within its branches')
    assert.ok(mind.links.filter((link) => link.kind === 'branch').every((link) => !link.arrow))
    assert.equal(at.get('deep2')!.side, at.get('n2')!.side, 'a branch stays on one side')
  })

  it('handles a single node, several roots, unknown edge endpoints and unvalidated cycles without dropping a node', () => {
    const single = layoutGraph([{ id: 'only', parentId: null }], [], 'mind')
    assert.equal(single.boxes.length, 1)
    assert.equal(single.links.length, 0)
    const forest = [{ id: 'x', parentId: null }, { id: 'x1', parentId: 'x' }, { id: 'y', parentId: null }]
    for (const mode of ['flow', 'mind'] as const) {
      const layout = layoutGraph(forest, [{ from: 'x1', to: 'y', label: 'k' }, { from: 'x1', to: 'ghost', label: 'bad' }], mode)
      assert.deepEqual(layout.boxes.map((box) => box.id), ['x', 'x1', 'y'])
      assert.deepEqual(layout.links.map((link) => link.key).sort(), ['x1>y', 'x>x1'].sort())
      assertLayoutSound(layout)
      const cyclic = layoutGraph([{ id: 'p', parentId: 'q' }, { id: 'q', parentId: 'p' }], [], mode)
      assert.deepEqual(cyclic.boxes.map((box) => box.id), ['p', 'q'])
      assertLayoutSound(cyclic)
    }
  })

  it('an edge that repeats a parent link is drawn once, as the branch, with its label', () => {
    const layout = layoutGraph([{ id: 'p', parentId: null }, { id: 'c', parentId: 'p' }], [{ from: 'p', to: 'c', label: 'leads' }], 'flow')
    assert.equal(layout.links.length, 1)
    assert.equal(layout.links[0]!.kind, 'branch')
    assert.equal(layout.links[0]!.label, 'leads')
  })

  it('counts every status including zero and builds an all-unexamined preview without touching the catalog', () => {
    const counts = statusCounts(graph().nodes)
    assert.deepEqual(Object.keys(counts), [...ANALYSIS_NODE_STATUSES])
    assert.deepEqual(Object.values(counts), [1, 1, 1, 1, 1, 1])
    assert.equal(statusCounts([]).observed, 0)
    const catalog = method()
    const before = JSON.stringify(catalog)
    const preview = previewNodes(catalog)
    assert.equal(JSON.stringify(catalog), before)
    assert.deepEqual(preview.map((item) => item.id), catalog.nodes.map((item) => item.id))
    assert.ok(preview.every((item) => item.status === 'unexamined' && item.summary === '' && item.evidenceIds.length === 0))
  })
})

// ---------------------------------------------------------------- F3: the graph component
describe('graph component (result)', () => {
  const render = (kind: 'result' | 'preview' = 'result', open: Record<string, unknown> = {}, evidence: EvidenceRef[] = [evidenceRef('ev-1')]): Promise<string> => {
    const g = graph()
    return renderToString(createSSRApp({ render: () => h(AgentAnalysisGraph, { kind, title: g.title, nodes: g.nodes, edges: g.edges, evidence, evidenceOpen: open as never }) }))
  }

  it('renders every node as a button - missing and unexamined ones included - with status text, counts and no percentage', async () => {
    const html = await render()
    for (const item of graph().nodes) assert.match(html, new RegExp(`data-node="${item.id}"`))
    assert.equal((html.match(/<button[^>]*data-node=/g) ?? []).length, 6)
    for (const status of ANALYSIS_NODE_STATUSES) {
      assert.match(html, new RegExp(`data-status="${status}"`))
      assert.ok(html.includes(t(`agent.analysis.status.${status}` as never)), status)
    }
    assert.equal((html.match(/data-count="1"/g) ?? []).length, 6)
    assert.doesNotMatch(html, /\d\s*%/)
    assert.match(html, /data-agent="analysis-legend"/)
    assert.match(html, /data-agent="analysis-graph-note"/)
    assert.match(html, /aria-pressed="true"[^>]*data-agent="analysis-mode-flow"|data-agent="analysis-mode-flow"[^>]*aria-pressed="true"/)
  })

  it('draws real connections: one SVG path per parent link / edge, with edge labels as text', async () => {
    const html = await render()
    assert.equal((html.match(/data-link="/g) ?? []).length, 5 + 2)
    assert.match(html, /data-link="r&gt;a"/)
    assert.match(html, /data-link="b&gt;a"[^>]*data-kind="cross"|data-kind="cross"[^>]*data-link="b&gt;a"/)
    assert.match(html, /<path[^>]*marker-end="url\(#ang\d+-arrow\)"/)
    assert.match(html, /<svg[^>]*aria-hidden="true"/)
  })

  it('renders model and catalog text as inert text', async () => {
    const hostile = parseAnalysisGraph(rawGraph({ title: '<img src=x onerror=alert(1)>', nodes: [{ ...node('r', null, '<img src=x onerror=alert(2)>', '<script>alert(3)</script>'), status: 'observed', summary: '<b>bold</b>', evidenceIds: [] }], edges: [] }))
    const html = await renderToString(createSSRApp({ render: () => h(AgentAnalysisGraph, { kind: 'result', title: hostile.title, nodes: hostile.nodes, edges: hostile.edges }) }))
    assert.doesNotMatch(html, /<img|<script|<b>bold<\/b>/i)
    assert.match(html, /&lt;img src=x onerror=alert\(2\)&gt;/)
    const labelled = await render()
    assert.match(labelled, /depends &lt;b&gt;on&lt;\/b&gt;/)
    assert.doesNotMatch(labelled, /<[a-z][^>]*\son[a-z]+\s*=/i)
  })

  it('labels a preview as a method blueprint, not an analysis: all unexamined, no status text, no counts of findings', async () => {
    const catalog = method()
    const html = await renderToString(createSSRApp({ render: () => h(AgentAnalysisGraph, { kind: 'preview', title: catalog.title, nodes: previewNodes(catalog), edges: catalog.edges }) }))
    assert.match(html, /data-agent="analysis-preview"/)
    assert.match(html, /data-agent="analysis-preview-label"/)
    assert.ok(html.includes(t('agent.analysis.preview.tag')))
    assert.ok(html.includes(t('agent.analysis.preview.note')))
    assert.equal((html.match(/data-status="unexamined"/g) ?? []).length, 6)
    assert.doesNotMatch(html, /data-status="(observed|hypothesis|counterevidence|missing|notApplicable)"/)
    assert.doesNotMatch(html, /data-count=|data-agent="analysis-legend"[^]*ang__count/)
    assert.doesNotMatch(html, /ang__nstat/)
    assert.doesNotMatch(html, /data-agent="analysis-graph"/)
    assert.doesNotMatch(html, /\d\s*%/)
  })

  it('toggling the view changes only geometry: same node ids, links, statuses; no request is made', async () => {
    const stub = stubFetch(() => { throw new Error('no request allowed while toggling the diagram') })
    try {
      const g = graph()
      const root = mount(() => h(AgentAnalysisGraph, { kind: 'result', title: g.title, nodes: g.nodes, edges: g.edges, evidence: [evidenceRef('ev-1')] }))
      const flowIds = nodeIds(root)
      const flowLinks = linkKeys(root)
      const flowStyle = byAgent(root, 'analysis-canvas-flow')[0]!.props.style
      assert.equal(flowIds.length, 6)
      click(byAgent(root, 'analysis-mode-mind')[0])
      await nextTick()
      assert.equal(byAgent(root, 'analysis-canvas-flow').length, 0)
      const mindCanvas = byAgent(root, 'analysis-canvas-mind')[0]!
      assert.notEqual(JSON.stringify(mindCanvas.props.style), JSON.stringify(flowStyle), 'the canvas is re-sized for the other view')
      assert.deepEqual(nodeIds(root), flowIds)
      assert.deepEqual(linkKeys(root), flowLinks)
      const statuses = all(root).filter((el) => typeof el.props['data-node'] === 'string').map((el) => el.props['data-status'])
      assert.deepEqual(statuses, g.nodes.map((item) => item.status))
      assert.equal(byAgent(root, 'analysis-mode-mind')[0]!.props['aria-pressed'], true)
      assert.equal(byAgent(root, 'analysis-mode-flow')[0]!.props['aria-pressed'], false)
      click(byAgent(root, 'analysis-mode-flow')[0])
      await nextTick()
      assert.deepEqual(nodeIds(root), flowIds)
      assert.equal(stub.calls.length, 0)
    } finally {
      stub.restore()
    }
  })

  it('shows the selected node question, summary, status and connections; evidence buttons emit the parent saved-evidence toggle', async () => {
    const g = graph()
    const emitted: EvidenceRef[] = []
    const reference = evidenceRef('ev-1')
    const root = mount(() => h(AgentAnalysisGraph, { kind: 'result', title: g.title, nodes: g.nodes, edges: g.edges, evidence: [reference], onToggleEvidence: (item: EvidenceRef) => emitted.push(item) }))
    assert.ok(textOf(byAgent(root, 'analysis-detail')[0]!).includes(t('agent.analysis.detail.pick')))
    const button = (id: string): FNode => all(root).find((el) => el.props['data-node'] === id)!
    click(button('b'))
    await nextTick()
    const detail = textOf(byAgent(root, 'analysis-detail')[0]!)
    assert.ok(detail.includes('Windows'))
    assert.ok(detail.includes('Question of Windows'))
    assert.ok(detail.includes('Contradicts'))
    assert.ok(detail.includes(t('agent.analysis.status.counterevidence')))
    assert.ok(detail.includes('ev-1') && detail.includes('ev-gone'))
    assert.ok(detail.includes(t('agent.analysis.detail.evidenceMissing')), 'an unknown evidence id is shown, not hidden or invented')
    assert.ok(detail.includes('Root') && detail.includes('Coverage') && detail.includes('Scope'), 'parent, branch and cross connection')
    assert.equal(button('b').props['aria-pressed'], true)
    const reads = byAgent(root, 'analysis-evidence-read')
    assert.equal(reads.length, 1, 'only the known evidence can be opened')
    click(reads[0])
    assert.deepEqual(emitted, [reference])
    click(all(root).find((el) => el.tag === 'button' && el.props.class === 'link-btn' && textOf(el) === 'Root'))
    await nextTick()
    assert.ok(textOf(byAgent(root, 'analysis-summary')[0]!).includes('Observed <script>alert(1)</script> fact'), 'text node, never markup')
    click(button('c'))
    await nextTick()
    assert.ok(textOf(byAgent(root, 'analysis-summary')[0]!).includes(t('agent.analysis.detail.noSummary')))
    assert.ok(textOf(byAgent(root, 'analysis-evidence')[0]!).includes(t('agent.analysis.detail.noEvidence')))
    click(button('c'))
    await nextTick()
    assert.ok(textOf(byAgent(root, 'analysis-detail')[0]!).includes(t('agent.analysis.detail.pick')), 'clicking again deselects')
  })

  it('renders the opened saved evidence copy as plain text from the parent state', async () => {
    const g = graph()
    const open = { 'ev-1': { status: 'ready', text: '{"rows":["<img src=x onerror=alert(1)>"]}', cut: false } }
    const root = mount(() => h(AgentAnalysisGraph, { kind: 'result', title: g.title, nodes: g.nodes, edges: g.edges, evidence: [evidenceRef('ev-1')], evidenceOpen: open as never }))
    click(all(root).find((el) => el.props['data-node'] === 'r'))
    await nextTick()
    const pre = all(root).find((el) => el.tag === 'pre')!
    assert.equal(textOf(pre), '{"rows":["<img src=x onerror=alert(1)>"]}')
    assert.equal(all(root).filter((el) => el.tag === 'img').length, 0)
  })

  it('has no raw-HTML, Mermaid, eval or request path in the analysis components', () => {
    for (const name of ['AgentAnalysisGraph.vue', 'AgentAnalysisSelector.vue', 'agentAnalysis.ts', 'useAgentAnalysis.ts']) {
      assert.doesNotMatch(src(name), /v-html|innerHTML|insertAdjacentHTML|mermaid|\beval\(|new Function|dangerouslySetInnerHTML/i, name)
    }
    for (const name of ['AgentAnalysisGraph.vue', 'AgentAnalysisSelector.vue', 'agentAnalysis.ts']) {
      assert.doesNotMatch(src(name), /from '\.\.\/\.\.\/api\//, `${name} makes no request itself`)
      assert.doesNotMatch(src(name), /\bfetch\(|createAgent|streamAgentMessage/, name)
    }
  })
})

// ---------------------------------------------------------------- F1/F5: selector state
describe('selector state (explicit, one-shot, session-safe)', () => {
  it('loads nothing until the user explicitly opens the selector, loads once, and sends/grants nothing', async () => {
    const stub = stubFetch(() => catalogResponse())
    const state = useAgentAnalysis(() => false)
    try {
      assert.equal(stub.calls.length, 0)
      assert.equal(state.open.value, false)
      state.toggle()
      await nextTick()
      while (state.loading.value) await new Promise((resolve) => setTimeout(resolve, 0))
      assert.equal(stub.calls.length, 1)
      assert.deepEqual(stub.calls.map((call) => call.url), ['/api/agent/analysis/methods'])
      assert.deepEqual(state.methods.value!.map((item) => item.id), ['method-one', 'method-two'])
      state.toggle()
      state.toggle()
      assert.equal(stub.calls.length, 1, 'reopening does not reload')
      state.preview('method-two')
      assert.equal(state.selectedId.value, null, 'browsing selects nothing')
      assert.equal(state.capture(), null, 'ordinary chat by default')
      assert.equal(state.pendingMethod.value, null)
    } finally {
      state.dispose()
      stub.restore()
    }
  })

  async function loaded(locked = false): Promise<{ state: ReturnType<typeof useAgentAnalysis>; stub: ReturnType<typeof stubFetch>; lock: { value: boolean } }> {
    const stub = stubFetch(() => catalogResponse())
    const lock = { value: locked }
    const state = useAgentAnalysis(() => lock.value)
    await state.load()
    return { state, stub, lock }
  }

  it('captures per request, keeps the selection after a refused send, consumes it when the service accepts', async () => {
    const { state, stub } = await loaded()
    try {
      state.choose('method-one')
      assert.equal(state.selected.value?.title, 'Method <i>One</i>')
      assert.equal(state.capture(), 'method-one')
      assert.deepEqual(state.pendingMethod.value, { id: 'method-one', version: 1, title: 'Method <i>One</i>' })
      state.finish() // refused before the run started
      assert.equal(state.pendingMethod.value, null)
      assert.equal(state.selectedId.value, 'method-one', 'a failed pre-send keeps the choice for the retry')
      assert.equal(state.capture(), 'method-one')
      state.accepted() // stream `start`
      assert.equal(state.selectedId.value, null)
      assert.equal(state.open.value, false)
      assert.equal(state.capture(), null, 'the next message is ordinary again')
    } finally {
      state.dispose()
      stub.restore()
    }
  })

  it('drops the selection on a conversation switch / new draft and cannot be changed while a reply runs', async () => {
    const { state, stub, lock } = await loaded()
    try {
      state.choose('method-two')
      state.capture()
      state.reset()
      assert.equal(state.selectedId.value, null)
      assert.equal(state.previewId.value, null)
      assert.equal(state.pendingMethod.value, null)
      assert.equal(state.open.value, false)
      assert.equal(state.methods.value!.length, 2, 'the workspace-level catalog stays loaded')
      lock.value = true
      state.choose('method-one')
      assert.equal(state.selectedId.value, null, 'frozen while locked')
      lock.value = false
      state.choose('ghost')
      assert.equal(state.selectedId.value, null, 'only ids of the loaded catalog can be chosen')
      state.choose('method-one')
      lock.value = true
      state.choose(null)
      assert.equal(state.selectedId.value, 'method-one')
    } finally {
      state.dispose()
      stub.restore()
    }
  })

  it('discards a late catalog answer after reset, shows a failure with a retry, and drops a vanished selection on reload', async () => {
    let release!: (response: Response) => void
    let mode: 'late' | 'fail' | 'ok' | 'shrunk' = 'late'
    const stub = stubFetch(() => {
      if (mode === 'late') return new Promise<Response>((resolve) => { release = resolve })
      if (mode === 'fail') return Response.json({ title: 'down' }, { status: 503 })
      if (mode === 'shrunk') return Response.json({ methods: [rawMethod({ id: 'method-two' })] })
      return catalogResponse()
    })
    const state = useAgentAnalysis(() => false)
    try {
      const pending = state.load()
      assert.equal(state.loading.value, true)
      state.reset()
      release(catalogResponse())
      await pending
      assert.equal(state.methods.value, null, 'a late answer of a reset context is ignored')
      assert.equal(state.loading.value, false)
      mode = 'fail'
      await state.load()
      assert.ok(state.error.value !== '' && state.methods.value === null)
      assert.equal(stub.calls.length, 2, 'no automatic retry')
      mode = 'ok'
      await state.load()
      assert.equal(state.error.value, '')
      state.choose('method-one')
      mode = 'shrunk'
      await state.load()
      assert.equal(state.selectedId.value, null, 'a method the catalog no longer lists is not kept')
    } finally {
      state.dispose()
      stub.restore()
    }
  })
})

// ---------------------------------------------------------------- F1: selector component
describe('selector component', () => {
  async function readyState(): Promise<{ state: ReturnType<typeof useAgentAnalysis>; stub: ReturnType<typeof stubFetch> }> {
    const stub = stubFetch(() => catalogResponse())
    const state = useAgentAnalysis(() => false)
    await state.load()
    return { state, stub }
  }
  const renderSelector = (state: ReturnType<typeof useAgentAnalysis>, locked = false): Promise<string> => renderToString(createSSRApp({ render: () => h(AgentAnalysisSelector, { state, locked }) }))

  it('lists every catalog method with its description and shows the ordinary-chat default', async () => {
    const { state, stub } = await readyState()
    try {
      const html = await renderSelector(state)
      assert.equal((html.match(/data-method="/g) ?? []).length, 2)
      assert.match(html, /data-method="method-one"/)
      assert.ok(html.includes('Describes the method'))
      assert.ok(html.includes('Method &lt;i&gt;One&lt;/i&gt;'))
      assert.ok(html.includes(t('agent.analysis.ordinaryHint')))
      assert.ok(html.includes(t('agent.analysis.intro')))
      assert.doesNotMatch(html, /data-agent="analysis-preview"/, 'no blueprint until a method is browsed')
    } finally {
      state.dispose()
      stub.restore()
    }
  })

  it('browsing shows the complete blueprint labelled as a preview; choosing is a separate explicit action', async () => {
    const { state, stub } = await readyState()
    try {
      const root = mount(() => h(AgentAnalysisSelector, { state, locked: false }))
      assert.equal(byAgent(root, 'analysis-preview').length, 0)
      click(all(root).find((el) => el.props['data-method'] === 'method-one'))
      await nextTick()
      assert.equal(state.selectedId.value, null, 'browsing never selects')
      assert.equal(byAgent(root, 'analysis-preview').length, 1)
      assert.deepEqual(nodeIds(root), method().nodes.map((item) => item.id), 'the whole blueprint, every branch')
      assert.equal(byAgent(root, 'analysis-preview-label').length, 1)
      assert.ok(all(root).filter((el) => typeof el.props['data-node'] === 'string').every((el) => el.props['data-status'] === 'unexamined'))
      click(byAgent(root, 'analysis-use')[0])
      await nextTick()
      assert.equal(state.selectedId.value, 'method-one')
      assert.equal(byAgent(root, 'analysis-chosen').length, 1)
      assert.equal(byAgent(root, 'analysis-use')[0]!.props.disabled, true, 'already selected')
      click(byAgent(root, 'analysis-ordinary')[0])
      await nextTick()
      assert.equal(state.selectedId.value, null)
      assert.equal(stub.calls.length, 1, 'only the catalog read happened')
    } finally {
      state.dispose()
      stub.restore()
    }
  })

  it('shows loading, failure (with retry), empty and locked states explicitly', async () => {
    const state = useAgentAnalysis(() => false)
    try {
      state.loading.value = true
      assert.match(await renderSelector(state), /data-agent="analysis-loading"/)
      state.loading.value = false
      state.error.value = 'down'
      const failed = await renderSelector(state)
      assert.match(failed, /data-agent="analysis-error"/)
      assert.match(failed, /data-agent="analysis-retry"/)
      state.error.value = ''
      state.methods.value = []
      assert.match(await renderSelector(state), /data-agent="analysis-empty"/)
    } finally {
      state.dispose()
    }
    const { state: ready, stub } = await readyState()
    try {
      ready.preview('method-one')
      const html = await renderSelector(ready, true)
      assert.match(html, /data-agent="analysis-use"[^>]*disabled|disabled[^>]*data-agent="analysis-use"/)
      assert.ok(html.includes(t('agent.analysis.locked')))
    } finally {
      ready.dispose()
      stub.restore()
    }
  })
})

// ---------------------------------------------------------------- F2/F5/F6: chat integration
describe('chat integration', () => {
  it('server-renders the real chat component with no analysis panel and no request', async () => {
    const stub = stubFetch(() => { throw new Error('No request allowed in SSR') })
    try {
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/agent', name: 'agent-chat', component: AgentChatView },
          { path: '/agent/settings', name: 'agent-settings', component: { render: () => null } },
          { path: '/overview', component: { render: () => null } },
        ],
      })
      await router.push('/agent')
      await router.isReady()
      const app = createSSRApp(AgentChatView)
      app.use(router)
      app.config.warnHandler = () => {}
      const html = await renderToString(app)
      // The composer (and so the entry) only renders once the settings have loaded, which SSR never does; the entry is verified from source below.
      assert.doesNotMatch(html, /data-agent="analysis-panel"/)
      assert.doesNotMatch(html, /data-agent="analysis-graph"|data-agent="analysis-preview"/)
      assert.ok(html.includes('nav-roles') && html.includes('nav-mcp'), 'the earlier chat features still render')
      assert.equal(stub.calls.length, 0)
    } finally {
      stub.restore()
    }
  })

  it('keeps one-shot methods in explicit advanced controls: first-focus catalog, locked selection and send-free blueprint toggle', () => {
    const chat=src('AgentChatView.vue'),advanced=between(chat,'id="agent-composer-advanced"','class="comp-foot"')
    const select=between(advanced,'<select id="agent-method-selection"','</select>')
    assert.match(select,/:disabled="analysisLocked"/);assert.match(select,/@focus="analysis\.methods\.value\s*===\s*null && analysis\.load\(\)"/)
    assert.match(select,/@change="chooseMethod"/);assert.match(select,/agent\.analysis\.ordinary/)
    assert.match(chat,/data-agent="more-toggle"[^>]*:aria-expanded="moreOpen"/)
    assert.match(chat,/function chooseMethod\(event: Event\): void \{\s*const id = \(event.target as HTMLSelectElement\).value\s*analysis.choose\(id \|\| null\)/)
    const toggle=between(advanced,'data-agent="analysis-panel-toggle"','</button>')
    assert.match(toggle,/@click="analysis.toggle\(\)"/);assert.doesNotMatch(toggle,/send|createAgent|startRootRun/)
    assert.match(chat,/<AgentAnalysisSelector v-if="analysis.open.value" :state="analysis" :locked="analysisLocked"\s*\/>/)
    assert.match(chat,/const analysisLocked = computed\(\(\) => busy.value \|\| sessionLoading.value\)/)
  })

  it('captures before any session is created, sends the id last, consumes on accept and resets on session change', () => {
    const chat = src('AgentChatView.vue')
    const send = between(chat, 'async function send()', 'async function stop()')
    assert.ok(send.indexOf('analysis.capture()') > 0 && send.indexOf('analysis.capture()') < send.indexOf('createAgentSession'))
    assert.match(send, /startRootRun\(sid, \{[^\n]*roleRef, analysisMethodId, analysisMethodVersion, runtime: runtimeSnapshot/)
    assert.match(send.slice(send.lastIndexOf('} finally {')), /analysis\.finish\(\)/, 'the pending label always ends with the request')
    assert.match(between(chat, 'function acceptAttachments()', 'function removeAttachment'), /analysis\.accepted\(\)/)
    assert.match(between(chat, 'function resetContext()', '/** Explicit click only. A failure'), /analysis\.reset\(\)/)
    assert.match(between(chat, 'function abortRun()', 'async function openSession'), /analysis\.finish\(\)/)
    assert.match(between(chat, 'onBeforeUnmount(() =>', '</script>'), /analysis\.dispose\(\)/)
    const open = between(chat, 'async function openSession', 'function newConversation')
    const fresh = between(chat, 'function newConversation', 'async function reload')
    assert.match(open, /resetContext\(\)/)
    assert.match(fresh, /resetContext\(\)/)
    assert.doesNotMatch(between(chat, 'onMounted(async', 'onBeforeUnmount'), /analysis/, 'nothing about analysis loads on mount')
  })

  it('shows the method label on user messages and only a compact entry on assistant messages; the map, issue, no-graph note and basis live in the right inspector via the saved-evidence flow', () => {
    const chat = src('AgentChatView.vue')
    const start=chat.indexOf('<template v-if="message.role'),user=chat.slice(start,chat.indexOf('<template v-else>',start))
    const bubble = between(chat, '<div :key="session?.id', '<article v-if="pendingUser!==null"')
    const side = between(chat, 'id="agent-analysis-view"', '</section>')
    assert.match(user, /v-if="message\.analysisMethod"/)
    assert.doesNotMatch(user, /AgentAnalysisGraph|analysisIssue/)
    assert.doesNotMatch(bubble, /<AgentAnalysisGraph|<AgentAnalysisBasis|analysisIssue|analysis-no-graph/, 'no inline graph / basis / issue in the conversation')
    assert.match(bubble, /<button v-if="hasAnalysisView\(message,messageIndex\)"[^>]*data-agent="analysis-open"[^>]*@click="openAnalysis\(message.id\)"/)
    assert.match(side, /<AgentAnalysisGraph v-if="analysisShown\.analysisGraph"[^>]*:evidence="evidenceItems" :evidence-open="evidenceOpen" @toggle-evidence="toggleEvidence"/)
    assert.match(side, /v-if="analysisShown\.analysisIssue"[\s\S]*?analysisShown\.analysisIssue\.message/)
    assert.match(side, /analysisShownNotice\s*===\s*'noGraph'/)
    assert.match(side, /<AgentAnalysisBasis v-if="analysisShown\.basis"[^>]*:messages="messages"/)
    assert.match(chat, /<div :key="session\?\.id \?\? 'draft'"/, 'a conversation switch rebuilds the entries')
    assert.match(between(chat, 'function resetContext()', '/** Explicit click only. A failure'), /analysisPinned\.value = null/, 'the selection is reset with the conversation')
    assert.match(chat, /const analysisPinned = ref<string \| null>\(null\)/, 'the selection is a message id, not an index')
    assert.match(chat, /analysis\.pendingMethod\.value/, 'the pending bubble shows the captured method')
  })

  it('keeps the earlier features wired: role, advice, basis, workspace mode, evidence flow', () => {
    const chat = src('AgentChatView.vue')
    for (const needle of ['const roleRef = roles.selected.value', '<AgentAdviceCards', '<AgentAnalysisBasis v-if="analysisShown.basis"', 'workspaceEnabled', 'async function toggleEvidence', 'stripAdviceBlock(stream.value.text).hidden', 'startRootRun(']) {
      assert.ok(chat.includes(needle), needle)
    }
    assert.match(src('AgentMarkdownView.ts'), /props\.streaming \? stripAdviceBlock\(props\.source\)\.text : props\.source/)
  })

  it('classifies an assistant reply that followed a method but has neither graph nor issue as an explicit "no graph"', () => {
    const user: Message = { id: 'u', role: 'user', text: 'q', thinking: '', timestamp: 't', analysisMethod: { id: 'm', version: 1, title: 'M' } }
    const plainUser: Message = { id: 'u0', role: 'user', text: 'q', thinking: '', timestamp: 't' }
    const bare: Message = { id: 'a', role: 'assistant', text: 'x', thinking: '', timestamp: 't' }
    assert.equal(analysisNotice([user, bare], 1), 'noGraph')
    assert.equal(analysisNotice([plainUser, bare], 1), null, 'ordinary chat shows nothing extra')
    assert.equal(analysisNotice([user, { ...bare, analysisIssue: { code: 'x', message: 'y' } }], 1), null, 'the issue has its own display')
    assert.equal(analysisNotice([user, { ...bare, analysisGraph: graph() }], 1), null)
    assert.equal(analysisNotice([user], 0), null)
    assert.equal(analysisNotice([bare], 0), null)
  })
})

// ---------------------------------------------------------------- F1/F2/F5: the REAL chat component in the plain-object host (stubbed service)
describe('real chat component: sending with an analysis method', () => {
  const settings = {
    revision: 1,
    channels: [{ id: 'c1', name: 'Channel', baseUrl: 'https://llm.invalid/v1', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '****', models: [{ id: 'm1', name: 'Model', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 1000, maxTokens: 100 }] }],
    defaultSelection: { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' },
  }
  const emptySession = { ...CONVERSATION, businessScope: null, selection: settings.defaultSelection, messages: [] as Record<string, unknown>[] }

  /** A tiny stand-in for the agent service: settings, an empty history, the catalog, session creation and a streamed reply. */
  function service(): { stub: ReturnType<typeof stubFetch>; fail: { create: boolean }; sent: () => Call[]; creates: () => Call[]; catalog: () => Call[] } {
    const history: Record<string, unknown>[] = []
    const fail = { create: false }
    const stub = stubFetch((call) => {
      const path = call.url.replace('/api/agent', '')
      if (call.method === 'GET' && path === '/settings') return Response.json(settings)
      if (call.method === 'GET' && path === '/sessions') return Response.json({ sessions: [] })
      if (call.method === 'GET' && path === '/folders') return Response.json({ folders: [] })
      if (call.method === 'GET' && path === '/sessions/s1') return Response.json({...emptySession,messages:[...history]})
      if (call.method === 'GET' && path.includes('/runs/fixture-run/events?')) return Response.json(rootRunEvents(rootRunSample()))
      if (call.method === 'GET' && path === '/workspace') return Response.json(workspaceViewSample()) // Workspace Next summary (read-only)
      if (call.method === 'GET' && path === '/analysis/methods') return catalogResponse()
      if (call.method === 'POST' && path === '/sessions') return fail.create ? Response.json({ title: 'busy' }, { status: 503 }) : Response.json(emptySession)
      if (call.method === 'POST' && path === '/sessions/s1/runs') {
        const turn = history.length / 2 + 1
        const asked = typeof call.body!.analysisMethodId === 'string'
        history.push(
          { ...USER, id: `u${turn}`, text: String(call.body!.text), ...(asked ? { analysisMethod: { id: call.body!.analysisMethodId, version: 1, title: 'Method <i>One</i>' } } : {}) },
          { ...ASSISTANT, id: `a${turn}`, text: 'Reply', ...(asked ? { analysisGraph: rawGraph({ title: `Map ${turn}` }), basis: rawBasis(`u${turn}`, turn) } : {}) },
        )
        return Response.json(rootRunSample('s1',String(call.body!.requestKey)))
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`)
    })
    return { stub, fail, sent: () => stub.calls.filter((c) => c.method==='POST'&&c.url.endsWith('/runs')), creates: () => stub.calls.filter((c) => c.method === 'POST' && c.url === '/api/agent/sessions'), catalog: () => stub.calls.filter((c) => c.url.includes('/analysis/')) }
  }

  async function until(condition: () => boolean, label: string): Promise<void> {
    for (let i = 0; i < 400; i += 1) {
      if (condition()) return
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.fail(`timed out waiting for ${label}`)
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
    await until(() => byAgent(root, 'analysis-chip').length === 1 && byAgent(root, 'send').length === 1, 'the composer')
    return root
  }

  /** The per-message method SELECT in the composer's top row (its value is the one-shot selection; '' = ordinary chat). */
  const selectedValue = (root: FNode): string => String(byAgent(root, 'analysis-chip')[0]!.props.value)
  const optionValues = (root: FNode): string[] => all(byAgent(root, 'analysis-chip')[0]!).filter((el) => el.tag === 'option').map((el) => String(el.props.value))
  async function typeAndSend(root: FNode, text: string): Promise<void> {
    const input = all(root).find((el) => el.tag === 'textarea' && el.props.id==='agent-composer-input')!
    ;(input.props['onUpdate:modelValue'] as (value: string) => void)(text)
    await nextTick()
    ;(byAgent(root, 'composer')[0]!.props.onSubmit as (event: unknown) => void)({ preventDefault: noop })
  }
  async function chooseMethod(root: FNode): Promise<void> {
    const select = byAgent(root, 'analysis-chip')[0]!
    ;(select.props.onFocus as () => void)() // the first interaction with the select reads the local catalog once (never on mount)
    await until(() => optionValues(root).includes('method-one'), 'the catalog options')
    ;(select.props.onChange as (event: unknown) => void)({ target: { value: 'method-one' } })
    await nextTick()
  }

  it('loads the catalog only on the explicit click, sends the id once, shows the stored label and graph, then returns to ordinary chat', async () => {
    const svc = service()
    try {
      const root = await mountChat()
      assert.equal(svc.catalog().length, 0, 'opening /agent reads no catalog')
      await chooseMethod(root)
      assert.equal(svc.catalog().length, 1)
      assert.deepEqual(svc.stub.calls.filter((c) => c.method === 'GET' && !c.url.includes('/settings') && !c.url.includes('/sessions') && !c.url.includes('/analysis/') && !c.url.endsWith('/folders') && !c.url.endsWith('/agent/workspace')), [], 'no business or other request (the folder list and the workspace summary are local agent-service reads)')
      assert.equal(selectedValue(root), 'method-one')
      assert.ok(textOf(byAgent(root, 'analysis-selection')[0]!).includes('Method <i>One</i>'), 'the chosen method label is shown as plain text for the next message')
      assert.equal(byAgent(root, 'analysis-selection').length, 1)
      assert.equal(svc.sent().length, 0, 'choosing sends nothing')

      await typeAndSend(root, 'Why did it drop?')
      await until(() => byAgent(root, 'analysis-open').length === 1, 'the compact entry')
      assert.equal(byAgent(root, 'analysis-graph').length, 0, 'no graph inside the conversation')
      assert.equal(byAgent(root, 'analysis-basis').length, 0)
      click(byAgent(root, 'analysis-open')[0])
      await until(() => byAgent(root, 'analysis-graph').length === 1, 'the stored graph in the right inspector')
      assert.equal(svc.creates().length, 1)
      assert.equal('analysisMethodId' in svc.creates()[0]!.body!, false, 'the method is not part of session creation')
      assert.equal(svc.sent().length, 1)
      assert.equal(svc.sent()[0]!.body!.analysisMethodId, 'method-one')
      assert.equal(svc.sent()[0]!.body!.text, 'Why did it drop?')
      assert.equal(byAgent(root, 'analysis-method').length, 1, 'the user message keeps its method label')
      assert.ok(textOf(byAgent(root, 'analysis-method')[0]!).includes('Method <i>One</i>'))
      assert.equal(nodeIds(root).length, 6, 'the completed message shows every node, missing and unexamined included')
      assert.equal(byAgent(root, 'analysis-no-graph').length, 0)
      assert.equal(byAgent(root, 'analysis-selection').length, 0, 'the one-shot selection was consumed on accept')
      assert.equal(selectedValue(root), '', 'the selector is back to ordinary chat')
      assert.equal(byAgent(root, 'analysis-panel').length, 0)

      await until(() => byAgent(root, 'progress').length === 0, 'the run to finish')
      await typeAndSend(root, 'And now plainly?')
      await until(() => svc.sent().length === 2, 'the second request')
      assert.equal(svc.sent()[1]!.body!.analysisMethodId, null, 'the next message is ordinary chat again')
      await until(() => byAgent(root, 'progress').length === 0, 'the second run to finish')
      assert.equal(byAgent(root, 'analysis-no-graph').length, 0, 'an ordinary reply gets no analysis notice')
    } finally {
      svc.stub.restore()
    }
  })

  it('keeps the choice after a refused pre-send and repeats it on retry; a new conversation drops it', async () => {
    const svc = service()
    try {
      const root = await mountChat()
      await chooseMethod(root)
      svc.fail.create = true
      await typeAndSend(root, 'First try')
      await until(() => svc.creates().length === 1 && byAgent(root, 'progress').length === 0, 'the refused send')
      assert.equal(svc.sent().length, 0)
      assert.equal(selectedValue(root), 'method-one', 'a failed pre-send keeps the selection')
      assert.equal(byAgent(root, 'analysis-selection').length, 1)
      svc.fail.create = false
      ;(byAgent(root, 'composer')[0]!.props.onSubmit as (event: unknown) => void)({ preventDefault: noop })
      await until(() => svc.sent().length === 1, 'the retry')
      assert.equal(svc.sent()[0]!.body!.analysisMethodId, 'method-one')
      await until(() => byAgent(root, 'progress').length === 0, 'the run to finish')

      await chooseMethod(root)
      assert.equal(byAgent(root, 'analysis-selection').length, 1)
      click(byAgent(root, 'new-conversation')[0])
      await nextTick()
      assert.equal(byAgent(root, 'analysis-selection').length, 0, 'a new draft never inherits the selection')
      assert.equal(selectedValue(root), '', 'the selector is back to ordinary chat')
      assert.equal(byAgent(root, 'analysis-panel').length, 0)
    } finally {
      svc.stub.restore()
    }
  })

  it('moves the map and the basis to the right inspector: compact per-message entries pick an exact message by id, switch, close, and reset with the conversation', async () => {
    const svc = service()
    try {
      const root = await mountChat()
      await chooseMethod(root)
      await typeAndSend(root, 'First?')
      await until(() => svc.sent().length === 1 && byAgent(root, 'progress').length === 0 && byAgent(root, 'analysis-open').length === 1, 'the first reply')
      await chooseMethod(root)
      await typeAndSend(root, 'Second?')
      await until(() => svc.sent().length === 2 && byAgent(root, 'progress').length === 0 && byAgent(root, 'analysis-open').length === 2, 'the second reply')

      // Middle column: only compact entries, no duplicate graph / basis, nothing in the right column until asked.
      const entries = byAgent(root, 'analysis-open')
      assert.deepEqual(entries.map((entry) => entry.props['data-message-id']), ['a1', 'a2'])
      assert.ok(textOf(entries[0]!).includes(t('agent.analysis.view')))
      for (const id of ['analysis-graph', 'analysis-basis', 'analysis-issue', 'analysis-side']) assert.equal(byAgent(root, id).length, 0, id)
      // The approved layout keeps the right panel open on its Status tab; loaded replies never switch it to analysis or evidence by themselves.
      assert.equal(byAgent(root, 'inspector').length, 1)
      assert.equal(byAgent(root, 'status-panel').length, 1)
      assert.equal(byAgent(root, 'context-panel').length, 0)
      assert.equal(nodeIds(root).length, 0)

      const callsBefore = svc.stub.calls.length
      click(entries[0])
      await nextTick()
      assert.equal(byAgent(root, 'analysis-side').length, 1)
      assert.equal(byAgent(root, 'tab-analysis')[0]!.props['aria-current'], 'true')
      assert.equal(byAgent(root, 'analysis-selected')[0]!.props['data-message-id'], 'a1')
      assert.equal(byAgent(root, 'analysis-graph').length, 1, 'exactly one graph is mounted')
      assert.equal(nodeIds(root).length, 6)
      assert.ok(textOf(byAgent(root, 'analysis-graph')[0]!).includes(t('agent.analysis.graph.title', { title: 'Map 1' })))
      assert.equal(byAgent(root, 'analysis-basis').length, 1)
      assert.ok(textOf(byAgent(root, 'analysis-basis')[0]!).includes('tool-1'))
      assert.equal(byAgent(root, 'analysis-open')[0]!.props['aria-pressed'], true)
      assert.equal(byAgent(root, 'analysis-open')[1]!.props['aria-pressed'], false)
      assert.equal(byAgent(root, 'analysis-graph-note').length, 1, 'the diagram note stays with the diagram')

      click(byAgent(root, 'analysis-open')[1])
      await nextTick()
      assert.equal(byAgent(root, 'analysis-selected')[0]!.props['data-message-id'], 'a2')
      assert.equal(byAgent(root, 'analysis-graph').length, 1)
      assert.ok(textOf(byAgent(root, 'analysis-graph')[0]!).includes(t('agent.analysis.graph.title', { title: 'Map 2' })))
      const basis = textOf(byAgent(root, 'analysis-basis')[0]!)
      assert.ok(basis.includes('tool-2') && !basis.includes('tool-1'), 'the basis follows the selected message')
      assert.equal(byAgent(root, 'analysis-open')[1]!.props['aria-pressed'], true)
      assert.equal(byAgent(root, 'analysis-open')[0]!.props['aria-pressed'], false)

      // Closing hides the panel and keeps the reading; reopening shows the same message.
      click(byAgent(root, 'close-tools')[0])
      await nextTick()
      assert.equal(byAgent(root, 'inspector').length, 0)
      assert.equal(byAgent(root, 'analysis-graph').length, 0)
      click(byAgent(root, 'toggle-tools')[0])
      await nextTick()
      assert.equal(byAgent(root, 'analysis-selected')[0]!.props['data-message-id'], 'a2')
      click(byAgent(root, 'tab-status')[0])
      await nextTick()
      assert.equal(byAgent(root, 'analysis-side').length, 0, 'other inspector tabs still work')
      assert.equal(svc.stub.calls.length, callsBefore, 'selecting, switching, closing and changing tabs make no request')

      click(byAgent(root, 'analysis-open')[1]) // the secondary analysis tool is reopened from its explicit per-message entry
      await nextTick()
      assert.equal(byAgent(root, 'analysis-selected')[0]!.props['data-message-id'], 'a2')
      click(byAgent(root, 'new-conversation')[0])
      await nextTick()
      assert.equal(byAgent(root, 'analysis-open').length, 0)
      assert.equal(byAgent(root, 'analysis-selected').length, 0, 'a new draft never keeps the old selection')
      assert.equal(byAgent(root, 'analysis-graph').length, 0)
      assert.equal(byAgent(root, 'analysis-basis').length, 0)
      assert.equal(byAgent(root, 'analysis-side-empty').length, 1)
    } finally {
      svc.stub.restore()
    }
  })
})

// ---------------------------------------------------------------- i18n
describe('analysis i18n', () => {
  it('has the same agent.analysis.* keys in both languages and every key the components use', () => {
    const en = Object.keys(enAgent).filter((key) => key.startsWith('agent.analysis.')).sort()
    const zh = Object.keys(zhCNAgent).filter((key) => key.startsWith('agent.analysis.')).sort()
    assert.deepEqual(zh, en)
    assert.equal(en.length, Object.keys(enAnalysis).length)
    assert.ok(en.length >= 50)
    const used = new Set<string>()
    for (const name of ['AgentAnalysisGraph.vue', 'AgentAnalysisSelector.vue', 'AgentChatView.vue', 'agentAnalysis.ts', 'useAgentAnalysis.ts']) {
      for (const match of src(name).matchAll(/'(agent\.analysis\.[A-Za-z.]+)'/g)) used.add(match[1]!)
    }
    for (const key of used) assert.ok(en.includes(key), key)
    for (const status of ANALYSIS_NODE_STATUSES) assert.ok(en.includes(`agent.analysis.status.${status}`), status)
    for (const key of en) assert.ok((zhCNAgent as Record<string, string>)[key]!.trim() !== '', key)
  })
})
