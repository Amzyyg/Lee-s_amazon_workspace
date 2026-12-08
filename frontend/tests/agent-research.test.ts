import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createSSRApp, h, shallowRef } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { parseConversation, parseResearchDetail, parseResearchIds, streamAgentMessage } from '../src/api/agent'
import type { Conversation, ResearchOptions, ResearchRef } from '../src/types/agent'
import { emptyResearchDraft, findAttachedRef, validateResearchDraft, toggleResearchSelection } from '../src/views/agent/agentResearch'
import { useAgentResearch } from '../src/views/agent/useAgentResearch'
import AgentResearchPanel from '../src/views/agent/AgentResearchPanel.vue'
import { zhCNAgent as zh } from '../src/i18n/zh-CN.agent'
import { enAgent as en } from '../src/i18n/en.agent'

const ref = (id = 'r1'): ResearchRef => ({ id, kind: 'competitorSnapshot', projectId: 'p1', projectName: 'Project', siteCode: 'DE', date: '2026-11-05', businessDate: '2026-11-06', retrievedAt: '2026-11-06T00:00:00Z', itemCount: 1, availableCount: 1, state: 'available', endpoint: '/api/operations/competitor-monitoring/products' })
const options: ResearchOptions = { businessDate: '2026-11-06', timeZone: 'Asia/Shanghai', projects: [{ projectId: 'p1', name: 'Project', sites: [{ siteCode: 'DE', label: 'Germany' }] }] }
const conversation = (id = 's1'): Conversation => ({ id, title: 'Fixture', selection: { channelId: 'c', modelId: 'm', thinkingLevel: 'auto' }, state: 'idle', createdAt: '2026-11-06T00:00:00Z', updatedAt: '2026-11-06T00:00:00Z', lastError: null, messages: [], evidence: [], businessScope: null, compaction: { count: 0, lastAt: null, tokensBefore: null } })
const detail = { reference: ref(), data: { projectId: 'p1', siteCode: 'DE', date: '2026-11-05', businessDate: '2026-11-06', notes: ['External scope is separate'], items: [{ asin: 'B012345678', enabled: true, status: 'available', dataDate: '2026-11-03', title: 'Stored item', price: '0.0000', priceBasis: 'listed', currency: 'EUR', coupon: '', subcategoryRanks: [{ name: 'Category', code: null, rank: null }], providerId: 'fixture', sourceUpdatedAt: null, collectedAt: '2026-11-05T01:00:00Z' }] } }

function stateFor(initial: Conversation | null = conversation()) {
  const current = shallowRef(initial)
  let creates = 0
  const state = useAgentResearch({ session: () => current.value, locked: () => false,
    ensureSession: async () => { if (!current.value) { creates++; current.value = conversation() }; return current.value },
    attached: value => { current.value = value },
  })
  return { state, current, creates: () => creates }
}

describe('stored research contract and explicit UI lifecycle', () => {
  it('keeps legacy messages compatible and preserves exact numeric/source date evidence', () => {
    const old = parseConversation({ ...conversation(), messages: [{ id: 'u', role: 'user', text: 'question', thinking: '', timestamp: 'now' }] })
    assert.deepEqual(old.research, []); assert.deepEqual(old.messages[0]!.researchIds, [])
    const saved = parseResearchDetail(detail)
    assert.equal(saved.data.items[0]!.price, '0.0000'); assert.equal(saved.data.items[0]!.coupon, '')
    assert.equal(saved.data.items[0]!.dataDate, '2026-11-03'); assert.equal(saved.reference.date, '2026-11-05')
    assert.equal(saved.data.items[0]!.subcategoryRanks[0]!.rank, null)
    assert.throws(() => parseResearchIds(['a', 'a'], 'ids')); assert.throws(() => parseResearchIds(['a', 'b', 'c'], 'ids'))
  })

  it('never guesses project/site or silently substitutes future dates, and a third selection is refused', () => {
    const draft = emptyResearchDraft(options)
    assert.equal(draft.projectId, ''); assert.equal(draft.siteCode, '')
    assert.equal(validateResearchDraft(draft, options).request, null)
    assert.equal(validateResearchDraft({ projectId: 'p1', siteCode: 'UK', date: '2026-11-05' }, options).request, null)
    assert.equal(validateResearchDraft({ projectId: 'p1', siteCode: 'DE', date: '2026-11-07' }, options).request, null)
    const request = { projectId: 'p1', siteCode: 'DE' as const, date: '2026-11-05' }
    assert.equal(findAttachedRef([ref(), ref('r2')], [ref(), ref('r2')], request), null, 'cannot infer which old version was reused')
    assert.equal(findAttachedRef([ref()], [ref(), ref('new')], request)?.id, 'new')
    assert.deepEqual(toggleResearchSelection(['r1', 'r2'], 'r3', [ref(), ref('r2'), ref('r3')]), { selected: ['r1', 'r2'], limited: true })
  })

  it('only explicit load/attach/read call the APIs; send capture retains selection until accepted', async () => {
    const original = globalThis.fetch; const calls: { url: string; method: string }[] = []
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method ?? 'GET' })
      if (String(url).endsWith('/research/options')) return Response.json(options)
      if (init?.method === 'POST') return Response.json({ ...conversation(), research: [ref()] })
      return Response.json(detail)
    }) as typeof fetch
    const { state, creates } = stateFor(null)
    try {
      assert.equal(calls.length, 0); assert.equal(creates(), 0)
      await state.loadOptions(); assert.equal(calls.length, 1); assert.equal(creates(), 0)
      Object.assign(state.draft, { projectId: 'p1', siteCode: 'DE', date: '2026-11-05' })
      await state.attach(); assert.equal(creates(), 1)
      assert.deepEqual(state.selectedIds.value, ['r1']); assert.equal(state.refs.value.length, 1)
      const sent = state.capture(); assert.deepEqual(sent, ['r1'])
      state.finish(); assert.deepEqual(state.selectedIds.value, ['r1'], 'no accepted start: keep selection')
      state.capture(); state.accepted(); assert.deepEqual(state.selectedIds.value, []); assert.deepEqual(state.pendingIds.value, ['r1'])
      await state.toggleDetail(ref()); assert.equal(calls.length, 3)
      assert.ok(state.details.r1!.text.includes('0.0000'))
      await state.toggleDetail(ref()); assert.equal(calls.length, 3, 'closing saved view performs no call')
      assert.ok(calls.every(call => call.url.startsWith('/api/agent/')))
      assert.deepEqual(calls.map(call => call.method), ['GET', 'POST', 'GET'])
      state.reset(); assert.deepEqual(state.selectedIds.value, []); assert.deepEqual(state.pendingIds.value, [])
    } finally { state.reset(); globalThis.fetch = original }
  })

  it('discarded conversation state ignores a late import response', async () => {
    const original = globalThis.fetch; let resolveResponse!: (value: Response) => void
    globalThis.fetch = (() => new Promise<Response>(resolve => { resolveResponse = resolve })) as typeof fetch
    const { state, current } = stateFor()
    try {
      state.options.value = options
      Object.assign(state.draft, { projectId: 'p1', siteCode: 'DE', date: '2026-11-05' })
      const attaching = state.attach()
      await Promise.resolve(); await Promise.resolve()
      assert.equal(state.attaching.value, true)
      state.reset(); current.value = conversation('s2')
      resolveResponse(Response.json({ ...conversation(), research: [ref()] }))
      await attaching
      assert.equal(current.value.id, 's2'); assert.deepEqual(state.selectedIds.value, [])
      assert.equal(state.attaching.value, false)
    } finally { state.reset(); globalThis.fetch = original }
  })

  it('serializes exactly the captured research IDs with a message without fetching research', async () => {
    const original = globalThis.fetch; let body: Record<string, unknown> = {}
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      body = JSON.parse(String(init?.body))
      return new Response('{"type":"start","sessionId":"s1"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } })
    }) as typeof fetch
    try {
      await streamAgentMessage('s1', 'question', new AbortController().signal, () => {}, [], ['r1'])
      assert.deepEqual(body, { text: 'question', researchIds: ['r1'] })
    } finally { globalThis.fetch = original }
  })

  it('renders the real panel without auto-loading and uses only saved JSON display', async () => {
    const original = globalThis.fetch; let calls = 0
    globalThis.fetch = (async () => { calls++; throw new Error('unexpected request') }) as typeof fetch
    const { state } = stateFor({ ...conversation(), research: [ref()] })
    try {
      const html = await renderToString(createSSRApp({ render: () => h(AgentResearchPanel, { state, locked: false }) }))
      assert.equal(calls, 0); assert.ok(html.includes('research-load')); assert.ok(html.includes('research-saved'))
      assert.ok(html.includes('Project')); assert.doesNotMatch(html, /<img|<iframe|<script/i)
      const zhKeys = Object.keys(zh).filter(key => key.startsWith('agent.research.')).sort()
      const enKeys = Object.keys(en).filter(key => key.startsWith('agent.research.')).sort()
      assert.deepEqual(zhKeys, enKeys)
    } finally { state.reset(); globalThis.fetch = original }
  })
})
