import assert from 'node:assert/strict'
import { it } from 'node:test'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { readFileSync } from 'node:fs'
import { parseDataAccess, parseEvidenceRef, parseAnalysisBasis, createAgentSession, enableAgentWorkspace } from '../src/api/agent'
import AgentAnalysisBasis from '../src/views/agent/AgentAnalysisBasis.vue'
import { safeDiagnosticLink } from '../src/views/agent/agentModel'
const reference = { kind: 'workbench', id: 'e1', toolName: 'workbench_query', operation: 'sales_salesAnalysis', domain: 'sales', retrievedAt: '2026-11-08T00:00:00Z', scope: null, endpoint: '/api/sales/salesAnalysis/query', query: { shopIds: ['49'], pageSize: 1, sort: { field: 'units', direction: 'desc' } }, generatedAt: null, completeness: 'partial', truncated: true, link: null, source: 'salesAnalysis/page', projection: { truncatedPaths: [], returnedRows: 1, totalRows: 50, page: 1, pageSize: 1, partial: true } }
const session = { id: 's1', title: 'Fixture', selection: { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' }, state: 'idle', createdAt: 'now', updatedAt: 'now', lastError: null, businessScope: null, dataAccess: 'workspace', messages: [], evidence: [], compaction: { count: 0, lastAt: null, tokensBefore: null } }
it('access mode preserves legacy defaults and rejects inconsistent ASIN/workspace grants', () => {
  assert.equal(parseDataAccess(undefined, null), 'none'); assert.equal(parseDataAccess(undefined, {}), 'asin'); assert.equal(parseDataAccess('workspace', null), 'workspace')
  assert.throws(() => parseDataAccess('workspace', {})); assert.throws(() => parseDataAccess('asin', null)); assert.throws(() => parseDataAccess('all', null))
})
it('workbench evidence has no fabricated ASIN and keeps structured query and pagination', () => {
  assert.deepEqual(parseEvidenceRef(reference), reference)
  for (const patch of [{ kind: 'unknown' }, { scope: {} }, { link: '/arbitrary' }, { toolName: 'shell' }, { projection: { ...reference.projection, totalRows: -1 } }]) assert.throws(() => parseEvidenceRef({ ...reference, ...patch }))
  assert.equal(safeDiagnosticLink(null), null)
})
it('workspace create and existing-session upgrade use exact explicit access requests', async () => {
  const old = globalThis.fetch; const calls: { method: string; body: Record<string, unknown> }[] = []
  globalThis.fetch = (async (_url, init) => { calls.push({ method: init?.method ?? 'GET', body: JSON.parse(String(init?.body)) as Record<string, unknown> }); return Response.json(session) }) as typeof fetch
  try {
    await createAgentSession(null, new AbortController().signal, null, true)
    await enableAgentWorkspace('s1', new AbortController().signal)
    assert.deepEqual(calls[0], { method: 'POST', body: { dataAccess: 'workspace' } })
    assert.deepEqual(calls[1], { method: 'PATCH', body: { dataAccess: 'workspace', confirmWorkspaceAccess: true } })
  } finally { globalThis.fetch = old }
})
it('basis renders workspace permission without claiming a single-ASIN binding', async () => {
  const basis = parseAnalysisBasis({ requestMessageId: 'u1', scope: null, dataAccess: 'workspace', role: null, knowledgeRefs: [], memoryRefs: [], skillRefs: [], researchIds: [], tools: ['workbench_query'], evidenceIds: ['e1'], status: 'complete', mcpUsed: false })
  const html = await renderToString(createSSRApp({ render: () => h(AgentAnalysisBasis, { basis, messages: [] }) }))
  assert.ok(html.includes('工作台只读数据')); assert.ok(html.includes('workbench_query')); assert.ok(html.includes('e1'))
})
it('chat resets unsubmitted consent and drops late permission writes after session switches', () => {
  const source = readFileSync('src/views/agent/AgentChatView.vue', 'utf8')
  assert.ok(source.includes('workspaceConsent.value = false'))
  assert.ok(source.includes('epoch !== contextEpoch || session.value?.id !== current.id'))
  const header = source.slice(source.indexOf('data-agent="topbar"'), source.indexOf('</header>', source.indexOf('data-agent="topbar"')))
  assert.ok(header.includes('data-agent="data-permission"') && header.includes('@click="enableWorkspace"'))
  assert.ok(source.includes('if (dataPermissionDisabled.value) return'))
  assert.match(source, /dataPermissionDisabled = computed\(\(\) => workspaceEnabled.value \|\| boundScope.value !== null \|\| scopeBusy.value/)
  assert.equal(source.includes('v-model="workspaceConsent"'), false, 'the explicit header click replaces the checkbox, not the consent contract')
  assert.match(source, /item\.kind\s*===\s*'workbench'/)
})
