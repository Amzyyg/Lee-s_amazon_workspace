// M4 read-only advertising advice (docs/agent/M4-CONTRACT.md): strict additive parsing, streaming-only hiding of the reserved block,
// read-only cards. Offline evidence only (pure parser + SSR strings + source checks): no browser, no network, no model.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { parseAdvertisingAdvice, parseConversation, parseStreamFrame } from '../src/api/agent'
import { enAgent } from '../src/i18n/en.agent'
import { zhCNAgent } from '../src/i18n/zh-CN.agent'
import AgentAdviceCards from '../src/views/agent/AgentAdviceCards.vue'
import AgentMarkdown from '../src/views/agent/AgentMarkdownView'
import { adviceIdentityRows, adviceObjectLabels, stripAdviceBlock } from '../src/views/agent/agentAdvice'
import type { AdvertisingAdvice, EvidenceRef, Message } from '../src/types/agent'

const sources = import.meta.glob(['../src/views/agent/*.vue', '../src/views/agent/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const src = (name: string): string => (sources[`../src/views/agent/${name}`] ?? '').replace(/\r\n/g, '\n')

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
const ASSISTANT = { id: 'a1', role: 'assistant', text: 'Reply', thinking: '', timestamp: '2026-11-06T00:00:01Z' }

function advice(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'adv-1',
    kind: 'observe',
    status: 'pendingReview',
    evidenceId: 'ev-ads',
    contextEvidenceIds: ['ev-sales'],
    objectKey: 'KEY|exact',
    identity: {
      level: 'target', key: 'KEY|exact', sourceAccount: 'acct-a', marketId: 'US', adType: 'SP', campaignId: 'c1', adGroupId: 'g1',
      targetFamily: 'keyword', targetId: 't1', keywordId: 'k1', searchTerm: null, normalizedSearchTerm: null, reportKind: null, currency: null,
    },
    labels: { campaignName: 'Camp <b>A</b>', adGroupName: 'Group', targetText: 'blue shoes', matchType: 'EXACT', targetingType: null, origin: null, searchTerm: null },
    title: 'Keep observing this target',
    reason: 'Facts only. <script>alert(1)</script>',
    risks: ['Attribution is not mature'],
    recheck: ['Review the same window later'],
    cautions: ['Model suggestion, not executed'],
    ...patch,
  }
}

const conversationWith = (message: Record<string, unknown>): unknown => ({ ...CONVERSATION, messages: [message] })

describe('additive Message advice parsing', () => {
  it('accepts legacy messages (no advice fields) as [] / null, for both roles', () => {
    const parsed = parseConversation({ ...CONVERSATION, messages: [ASSISTANT, { ...ASSISTANT, id: 'u', role: 'user' }] })
    for (const message of parsed.messages) {
      assert.deepEqual(message.advice, [])
      assert.equal(message.adviceIssue, null)
    }
    const explicit = parseConversation(conversationWith({ ...ASSISTANT, advice: null, adviceIssue: null }))
    assert.deepEqual(explicit.messages[0]!.advice, [])
  })

  it('keeps older typed Message fixtures valid (the new fields are optional in the type)', () => {
    const legacy: Message = { id: 'a', role: 'assistant', text: 'x', thinking: '', timestamp: 't' }
    assert.equal(legacy.advice, undefined)
  })

  it('parses a complete card exactly and always as pendingReview', () => {
    const parsed = parseConversation(conversationWith({ ...ASSISTANT, advice: [advice(), advice({ id: 'adv-2', kind: 'negative', contextEvidenceIds: [] })] }))
    const cards = parsed.messages[0]!.advice!
    assert.equal(cards.length, 2)
    assert.equal(cards[0]!.status, 'pendingReview')
    assert.equal(cards[0]!.identity.keywordId, 'k1')
    assert.equal(cards[0]!.identity.currency, null, 'null source currency stays null, never 0 or empty')
    assert.deepEqual(cards[0]!.contextEvidenceIds, ['ev-sales'])
    assert.equal(cards[1]!.kind, 'negative')
  })

  it('parses a visible adviceIssue and keeps the original text', () => {
    const parsed = parseConversation(conversationWith({ ...ASSISTANT, advice: [], adviceIssue: { code: 'adviceInvalid', message: 'Unknown evidence' } }))
    assert.deepEqual(parsed.messages[0]!.adviceIssue, { code: 'adviceInvalid', message: 'Unknown evidence' })
    assert.equal(parsed.messages[0]!.text, 'Reply')
    assert.throws(() => parseConversation(conversationWith({ ...ASSISTANT, adviceIssue: { code: 1, message: 'x' } })))
  })

  it('accepts advice from the done frame too, and nothing else changes the frame set', () => {
    const frame = parseStreamFrame({ type: 'done', session: { ...CONVERSATION, messages: [{ ...ASSISTANT, advice: [advice()] }] } })
    assert.equal(frame.type, 'done')
    assert.equal(frame.type === 'done' && frame.session.messages[0]!.advice!.length, 1)
    assert.throws(() => parseStreamFrame({ type: 'advice', items: [] }))
  })

  const bad: Array<[string, Record<string, unknown>]> = [
    ['status other than pendingReview', { status: 'approved' }],
    ['missing status', { status: undefined }],
    ['unknown kind', { kind: 'execute' }],
    ['empty evidence id', { evidenceId: '' }],
    ['more than 3 context ids', { contextEvidenceIds: ['a', 'b', 'c', 'd'] }],
    ['title over 120', { title: 'x'.repeat(121) }],
    ['empty title', { title: ' ' }],
    ['reason over 1500', { reason: 'x'.repeat(1501) }],
    ['no risks', { risks: [] }],
    ['more than 5 recheck entries', { recheck: ['1', '2', '3', '4', '5', '6'] }],
    ['risk over 500 chars', { risks: ['x'.repeat(501)] }],
    ['non-string caution', { cautions: [1] }],
    ['missing identity', { identity: undefined }],
    ['adType all', { identity: { ...(advice().identity as object), adType: 'all' } }],
    ['unknown level', { identity: { ...(advice().identity as object), level: 'asin' } }],
    ['identity field omitted (not null)', { identity: Object.fromEntries(Object.entries(advice().identity as object).filter(([k]) => k !== 'keywordId')) }],
    ['labels field omitted', { labels: { campaignName: null } }],
  ]
  for (const [name, patch] of bad) {
    it(`rejects a malformed card: ${name}`, () => {
      assert.throws(() => parseAdvertisingAdvice(advice(patch)))
      assert.throws(() => parseConversation(conversationWith({ ...ASSISTANT, advice: [advice(patch)] })))
    })
  }

  it('rejects more than 8 cards and advice on a user message', () => {
    assert.throws(() => parseConversation(conversationWith({ ...ASSISTANT, advice: Array.from({ length: 9 }, (_, i) => advice({ id: `a${i}` })) })))
    assert.throws(() => parseConversation(conversationWith({ ...ASSISTANT, role: 'user', advice: [advice()] })))
  })
})

describe('hiding the reserved agent-advice block from STREAMING text only', () => {
  const block = '```agent-advice\n{"version":1,"items":[]}\n```'

  it('removes a closed block and keeps ordinary text around it', () => {
    const result = stripAdviceBlock(`Analysis first.\n\n${block}\n\nTail text.`)
    assert.equal(result.hidden, true)
    assert.ok(result.text.includes('Analysis first.') && result.text.includes('Tail text.'))
    assert.ok(!result.text.includes('agent-advice') && !result.text.includes('version'))
  })

  it('removes an unfinished tail, including a half-typed opener', () => {
    assert.deepEqual(stripAdviceBlock('Text\n\n```agent-advice\n{"version":1,"ite'), { text: 'Text', hidden: true })
    assert.deepEqual(stripAdviceBlock('Text\n\n```agent-advice'), { text: 'Text', hidden: true })
    assert.deepEqual(stripAdviceBlock('Text\n\n```agent-adv'), { text: 'Text', hidden: true })
    assert.deepEqual(stripAdviceBlock('Text\n\n~~~agent-advice\n{"a":1}'), { text: 'Text', hidden: true })
  })

  it('leaves everything else untouched', () => {
    for (const text of ['plain', 'Text\n\n```js\nconst a = 1\n```', 'Text\n\n```bash\nls', 'inline ```agent-advice``` example', '']) {
      assert.deepEqual(stripAdviceBlock(text), { text, hidden: false })
    }
  })

  it('keeps a reserved example that sits INSIDE another code block', () => {
    const nested = '````md\n```agent-advice\n{}\n```\n````'
    assert.deepEqual(stripAdviceBlock(nested), { text: nested, hidden: false })
  })

  it('hides the block from streaming Markdown but a FINISHED message shows it verbatim (invalid host message keeps the original reply)', async () => {
    const source = `Narrative.\n\n${block}`
    const live = await renderToString(createSSRApp({ render: () => h(AgentMarkdown, { source, streaming: true }) }))
    assert.ok(live.includes('Narrative.'))
    assert.doesNotMatch(live, /agent-advice|version/)
    const unfinished = await renderToString(createSSRApp({ render: () => h(AgentMarkdown, { source: 'Narrative.\n\n```agent-advice\n{"vers', streaming: true }) }))
    assert.doesNotMatch(unfinished, /agent-advice|vers/)
    const done = await renderToString(createSSRApp({ render: () => h(AgentMarkdown, { source, streaming: false }) }))
    assert.match(done, /agent-advice/)
    assert.match(done, /version/)
  })

  it('does not parse or accept anything in the browser: only the host message.advice produces cards', () => {
    const helper = src('agentAdvice.ts')
    assert.doesNotMatch(helper, /JSON\.parse|parseAdvertisingAdvice/)
    const view = src('AgentMarkdownView.ts')
    assert.match(view, /props\.streaming \? stripAdviceBlock\(props\.source\)\.text : props\.source/)
    const chat = src('AgentChatView.vue')
    assert.doesNotMatch(chat, /JSON\.parse/)
    assert.match(chat, /<AgentAdviceCards\s+v-if="\(message\.advice\?\.length\s*\?\?\s*0\)\s*>\s*0"/)
    assert.match(chat, /stripAdviceBlock\(stream\.value\.text\)\.hidden/)
  })
})

describe('read-only advice cards', () => {
  const evidence = (id: string, tool: string, link = '/overview/diagnostics?acct=acct-a&mkt=US&asin=B012345678'): EvidenceRef => ({
    id, toolName: tool, retrievedAt: '2026-11-06T01:00:00Z', scope: SCOPE as NonNullable<EvidenceRef['scope']>, endpoint: '/api/x', query: {}, generatedAt: null, completeness: 'complete', truncated: false, link,
  })
  const cards = (patch: Record<string, unknown> = {}): AdvertisingAdvice[] => [parseAdvertisingAdvice(advice(patch))]
  const stub = defineComponent({ props: ['to'], setup: (props, { slots }) => () => h('a', { href: String(props.to), 'data-stub': 'link' }, slots.default?.()) })

  async function render(list: AdvertisingAdvice[], refs: EvidenceRef[], open: Record<string, unknown> = {}): Promise<string> {
    const app = createSSRApp({ render: () => h(AgentAdviceCards, { advice: list, evidence: refs, evidenceOpen: open as never, scopeOptions: null }) })
    app.component('router-link', stub)
    return renderToString(app)
  }
  const refs = [evidence('ev-ads', 'business_advertising'), evidence('ev-sales', 'business_sales_windows')]

  it('shows kind, always the pending-review status, real labels, reason, risks, recheck and host cautions', async () => {
    const html = await render(cards(), refs)
    assert.match(html, /data-agent="advice-card"/)
    assert.match(html, /data-status="pendingReview"/)
    assert.match(html, /data-agent="advice-status"/)
    assert.match(html, /blue shoes \(EXACT\)/)
    assert.match(html, /Attribution is not mature/)
    assert.match(html, /Review the same window later/)
    assert.match(html, /Model suggestion, not executed/)
    assert.match(html, /data-agent="advice-readonly"/)
  })

  it('renders model and host text as inert text', async () => {
    const html = await render(cards(), refs)
    assert.doesNotMatch(html, /<script|<b>A<\/b>/i)
    assert.match(html, /&lt;script&gt;/)
    assert.match(html, /Camp &lt;b&gt;A&lt;\/b&gt;/)
    assert.doesNotMatch(html, /<[a-z][^>]*\son[a-z]+\s*=/i)
  })

  it('has NO execute / approve / save-review / apply control; the only buttons read saved evidence', async () => {
    const html = await render(cards(), refs)
    const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []
    assert.equal(buttons.length, 2, 'primary + one context evidence read button')
    for (const button of buttons) assert.match(button, /aria-expanded/)
    assert.doesNotMatch(html, /<form|<input|type="submit"/)
    const source = src('AgentAdviceCards.vue')
    assert.doesNotMatch(source, /fetch|createAgent|streamAgentMessage|updateAgent|execute|approve|accept\(|saveReview|@click="(?!emit\('toggleEvidence')/i)
    assert.doesNotMatch(source, /from '\.\.\/\.\.\/api\//)
  })

  it('shows primary and context evidence with scope, date, identity, safe local link; unknown references are visible, not hidden', async () => {
    const html = await render(cards({ contextEvidenceIds: ['ev-sales', 'ev-gone'] }), refs)
    assert.match(html, /ev-ads/)
    assert.match(html, /ev-sales/)
    assert.match(html, /ev-gone/)
    assert.match(html, /2026-11-04/, 'scope end date of the evidence')
    assert.match(html, /href="\/overview\/diagnostics\?/)
    assert.match(html, /agent-advice|saved evidence|已保存/i)
    const unsafe = await render(cards(), [evidence('ev-ads', 'business_advertising', 'https://evil.example/'), evidence('ev-sales', 'business_sales_windows', 'javascript:alert(1)')])
    assert.doesNotMatch(unsafe, /evil\.example|javascript:/)
  })

  it('shows the opened saved copy as text (existing read flow) and lists every exact identity field', async () => {
    const html = await render(cards(), refs, { 'ev-ads': { status: 'ready', text: '{"rows":["<img src=x onerror=alert(1)>"]}', cut: false } })
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
    assert.doesNotMatch(html, /<img\b/)
    const rows = adviceIdentityRows(cards()[0]!.identity)
    assert.equal(rows.length, 14)
    assert.deepEqual(rows.filter((row) => row.value === null).length, 4, 'absent fields are shown as not provided')
    assert.match(html, /data-agent="advice-identity"/)
    assert.match(html, /KEY\|exact/)
  })

  it('labels objects per level without inventing names', () => {
    const labels = cards()[0]!.labels
    assert.deepEqual(adviceObjectLabels(labels, { level: 'campaign', searchTerm: null }), ['Camp <b>A</b>'])
    assert.deepEqual(adviceObjectLabels(labels, { level: 'target', searchTerm: null }), ['Camp <b>A</b>', 'Group', 'blue shoes (EXACT)'])
    assert.deepEqual(adviceObjectLabels({ ...labels, campaignName: null, adGroupName: null, targetText: null }, { level: 'searchTerm', searchTerm: 'kw' }), ['kw'])
  })
})

describe('chat wiring and i18n parity (narrow)', () => {
  it('renders cards only for assistant messages of finished conversations, with the existing saved-evidence flow, and a visible issue', () => {
    const chat = src('AgentChatView.vue')
    const transcript = chat.slice(chat.indexOf('<article v-for="(message,messageIndex)'))
    const userStart = transcript.indexOf('<template v-if="message.role'), assistantStart = transcript.indexOf('<template v-else>', userStart)
    assert.ok(userStart >= 0 && assistantStart > userStart, 'explicit user/assistant message branches exist')
    const assistant = transcript.slice(assistantStart), user = transcript.slice(userStart, assistantStart)
    assert.match(assistant, /<AgentAdviceCards[\s\S]*?:evidence="evidenceItems"[\s\S]*?:evidence-open="evidenceOpen"[\s\S]*?@toggle-evidence="toggleEvidence"/)
    assert.doesNotMatch(user, /AgentAdviceCards|adviceIssue/)
    assert.match(chat, /v-if="message\.adviceIssue"[\s\S]*?message\.adviceIssue\.message/)
    assert.match(chat, /<div\s+:key="session\?\.id \?\? 'draft'"\s+class="thread"\s+data-agent="thread"/, 'the current keyed transcript rebuilds every card on conversation switch')
  })

  it('has every agent.advice.* key in both languages, and the components use only existing keys', () => {
    const en = Object.keys(enAgent).filter((key) => key.startsWith('agent.advice.')).sort()
    const zh = Object.keys(zhCNAgent).filter((key) => key.startsWith('agent.advice.')).sort()
    assert.deepEqual(zh, en)
    assert.ok(en.length >= 40)
    const used = new Set<string>()
    for (const name of ['AgentAdviceCards.vue', 'AgentChatView.vue']) for (const m of src(name).matchAll(/'(agent\.advice\.[A-Za-z.]+)'/g)) used.add(m[1]!)
    for (const key of used) assert.ok(en.includes(key), key)
    for (const kind of ['negative', 'bid', 'budget', 'observe', 'isolate', 'scale']) assert.ok(en.includes(`agent.advice.kind.${kind}`))
    for (const level of ['campaign', 'adGroup', 'target', 'searchTerm']) assert.ok(en.includes(`agent.advice.level.${level}`))
  })
})
