// Opt-in browser acceptance only. Production imports MUST NOT reference this fixture.
// Reuse the pre-existing synthetic asset/history fixtures, then add the exact Workspace Next contract.
// No API call, including an unknown path or a simulated write, can fall through to the local services.
import { installAgentVisualFixtures } from './agent-visual-fixtures'
import { parseConversation } from '../src/api/agent'
import { parseKnowledgeBaseView, parseWorkspaceView } from '../src/api/agentWorkspace'
import type { Conversation, Message } from '../src/types/agent'
import type { KnowledgeBaseView, WorkspaceView } from '../src/types/agentWorkspace'
import foundationReceipt from './fixtures/agent-foundation-receipt.json'
import evidenceReceipt from './fixtures/agent-foundation-evidence-receipt.json'
import { parseArtifact, parseAdviceRecord, parseAdviceReview, parseResultSnapshot, parseRootRun, parseRunPage, parseFinding } from '../src/api/agentFoundation'
import { parseTask } from '../src/api/agentAssetParsers'

type Receipt = { path: string; method: string; blocked: boolean; simulated?: boolean }
type Fixture = { scenario: string; requests: Receipt[]; data: { session: Conversation }; next?: { workspace: WorkspaceView; knowledgeBase: KnowledgeBaseView; writes: Receipt[] } }
const stamp = '2026-11-12T08:00:00.000Z'
export function installAgentNextVisualFixtures(): void {
  const scenario = new URLSearchParams(location.search).get('scenario') || 'populated'
  installAgentVisualFixtures()
  const fixture = (window as unknown as { __agentVisual: Fixture }).__agentVisual
  const syntheticFetch = globalThis.fetch
  const session = fixture.data.session
  const source = { id: 'ui-chunk-1', documentId: 'ui-document-1', documentVersion: 2, libraryId: 'ui-library-1', title: '知识文档 · 浏览器测试.md', chunkIndex: 0, text: '此来源仅为隔离 UI 测试。实际经营结论仍须读取已授权证据。', score: 0.82 }
  const assistant = session.messages.find(message => message.role === 'assistant')!
  if (scenario !== 'legacy') {
    assistant.replyTo = session.messages[0]!.id
    assistant.execution = { runId: 'ui-next-run', startedAt: '2026-11-12T07:59:55.000Z', endedAt: stamp, elapsedMs: 5000, status: scenario === 'interrupted' ? 'interrupted' : 'completed', model: session.selection, skills: [{ id: 'asin-analysis', version: 2, title: '单 ASIN 分析 · 演示', kind: 'package', producer: 'main' }], knowledgeSources: [source], tools: [{ callId: 'ui-tool-1', name: 'skill_use', status: 'completed', startedAt: '2026-11-12T07:59:55.000Z', endedAt: '2026-11-12T07:59:56.000Z', elapsedMs: 1000, error: null }, { callId: 'ui-tool-2', name: 'knowledge_search', status: 'completed', startedAt: '2026-11-12T07:59:56.000Z', endedAt: '2026-11-12T07:59:58.000Z', elapsedMs: 2000, error: null }] }
    if (scenario === 'interrupted') { assistant.execution.endedAt = null; assistant.execution.elapsedMs = null }
    if (session.usage?.context) session.usage.context.breakdown = { basis: 'host-estimate', system: 1000, conversation: 2600, tools: 900, knowledge: 700, total: 5200, complete: false, note: '隔离 UI 示例：宿主字符估算，不是 SDK 总量或计费 Token；图片未完全归因。' }
  }
  const result=parseResultSnapshot(evidenceReceipt.result),run=parseRootRun({...foundationReceipt.run,sessionId:session.id,taskId:session.taskId,id:result.runId})
  const task=parseTask({...foundationReceipt.task,id:session.taskId,sessionId:session.id,resultSnapshots:[result]})
  task.resultSnapshots![0]={...result,taskId:task.id,findings:[...result.findings,parseFinding(evidenceReceipt.calculation)]}
  const advice=parseAdviceRecord({...evidenceReceipt.advice,taskId:task.id,runId:run.id,resultRevision:result.revision,createdAt:stamp})
  assistant.advice=[advice]
  assistant.resultRef={taskId:task.id,revision:result.revision}
  if(assistant.execution)assistant.execution.runId=run.id
  const review=parseAdviceReview({...foundationReceipt.review.review,adviceId:advice.id})
  const artifact=parseArtifact({...foundationReceipt.artifact,sessionId:session.id,taskId:task.id,runId:run.id,resultRevision:result.revision})
  const page=parseRunPage({...foundationReceipt.events,run:{...run,lastSequence:foundationReceipt.events.items.length},items:foundationReceipt.events.items.map(item=>({...item,runId:run.id}))})
  const isEmpty = scenario === 'empty' || scenario === 'unconfigured'
  let workspace: WorkspaceView = { preferences: { revision: 1, skillsEnabled: true, knowledgeEnabled: false }, counts: { conversations: isEmpty ? 0 : 2, packageSkills: { enabled: 2, total: 3 }, textSkills: { enabled: 1, total: 1 }, knowledgeLibraries: { enabled: 1, total: 2 }, productCards: { enabled: 1, total: 2 }, memories: { enabled: 1, total: 1 }, roles: { enabled: 3, total: 3 }, mcp: { configured: 1, total: 1, runtimeEnabled: false }, models: { enabled: 2, total: 2 } }, metrics: { month: '2026-11', timeZone: 'Asia/Shanghai', coverage: 'recorded', firstRecordedAt: isEmpty ? null : stamp, calls: isEmpty ? 0 : 1, completed: isEmpty ? 0 : 1, failed: 0, timeout: 0, cancelled: 0, interrupted: 0, successRate: isEmpty ? null : 1, skills: isEmpty ? [] : [{ kind: 'package', id: 'asin-analysis', title: '单 ASIN 分析 · 演示', calls: 1, completed: 1, failed: 0, timeout: 0, cancelled: 0, interrupted: 0 }] } }
  if (isEmpty) for (const key of ['packageSkills','textSkills','knowledgeLibraries','productCards','memories','roles','models'] as const) workspace.counts[key] = { enabled: 0, total: 0 }
  let kb: KnowledgeBaseView = { revision: 1, libraries: isEmpty ? [] : [{ id: 'ui-library-1', name: '经营资料 · UI 样本', description: '隔离测试文档，不是实际经营数据', enabled: true, createdAt: stamp, updatedAt: stamp }, { id: 'ui-library-disabled', name: '停用资料 · UI 样本', description: '不能进入检索', enabled: false, createdAt: stamp, updatedAt: stamp }], documents: isEmpty ? [] : [{ id: source.documentId, libraryId: source.libraryId, version: 2, name: source.title, characters: source.text.length, sha256: 'a'.repeat(64), createdAt: stamp, updatedAt: stamp, status: 'ready', chunkCount: 1 }], embedding: { enabled: !isEmpty, baseUrl: isEmpty ? '' : 'https://ui-fixture.invalid/v1/embeddings', modelId: isEmpty ? '' : 'ui-embedding', dimensions: isEmpty ? null : 3, hasKey: !isEmpty, configured: !isEmpty }, index: { status: isEmpty ? 'unconfigured' : 'ready', jobId: null, completed: 0, total: 0, indexedAt: isEmpty ? null : stamp, modelId: isEmpty ? null : 'ui-embedding', dimensions: isEmpty ? null : 3, error: null }, supportedExtensions: ['.md','.txt','.csv','.json','.mmd'], limits: { maxDocuments: 200, maxDocumentCharacters: 120000, maxTotalCharacters: 2000000 } }
  parseConversation(session); parseWorkspaceView(workspace); parseKnowledgeBaseView(kb)
  const writes: Receipt[] = []
  fixture.next = { workspace, knowledgeBase: kb, writes }
  let conflictOnce = scenario === 'conflict'
  let removed = false
  const bodyOf = (init?: RequestInit): Record<string, unknown> => typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
  const respond = (value: unknown, status = 200): Response => Response.json(value, { status })
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.origin)
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    const path = url.pathname
    if (url.origin !== location.origin || !path.startsWith('/api/')) return respond({ title: 'fixtureBlocked', detail: '隔离测试不转发外部请求。' }, 403)
    if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const record = (blocked: boolean): void => { const receipt = { path, method, blocked, simulated: !blocked && method !== 'GET' }; fixture.requests.push(receipt); if (method !== 'GET') writes.push(receipt) }
    if(method==='GET'&&path===`/api/agent/sessions/${session.id}/runs`){record(false);return respond({items:[run]})}
    if(method==='GET'&&path===`/api/agent/sessions/${session.id}/runs/${run.id}/events`){record(false);return respond(page)}
    if(method==='GET'&&path===`/api/agent/assets/sessions/${session.id}/tasks`){record(false);return respond({items:[task]})}
    if(method==='GET'&&path===`/api/agent/assets/sessions/${session.id}/tasks/${task.id}`){record(false);return respond(task)}
    if(path===`/api/agent/assets/sessions/${session.id}/tasks/${task.id}/advice/${advice.id}/review`){record(method!=='GET');return method==='GET'?respond({advice,review}):respond({title:'adviceReviewConflict',detail:'隔离验收：并发冲突，本地草稿应保留。'},409)}
    if(path===`/api/agent/assets/sessions/${session.id}/tasks/${task.id}/artifacts`&&method==='POST'){record(false);const body=bodyOf(init);return respond({...artifact,format:body.format,mediaType:body.format==='html'?'text/html; charset=utf-8':'text/markdown; charset=utf-8'})}
    if (path === '/api/agent/workspace') { record(false); return scenario === 'error' ? respond({ title: 'fixtureError', detail: '隔离测试：工作区暂不可用。' }, 503) : respond(workspace) }
    if (path === '/api/agent/workspace/preferences' && method === 'PUT') {
      record(false); const body = bodyOf(init)
      if (conflictOnce) { conflictOnce = false; workspace.preferences.revision++; return respond({ title: 'workspaceConflict', detail: '隔离测试并发冲突，请重新确认。' }, 409) }
      if (body.revision !== workspace.preferences.revision) return respond({ title: 'workspaceConflict', detail: '隔离测试版本冲突。' }, 409)
      workspace = { ...workspace, preferences: { revision: workspace.preferences.revision + 1, skillsEnabled: body.skillsEnabled === true, knowledgeEnabled: body.knowledgeEnabled === true } }; fixture.next!.workspace = workspace; return respond(workspace.preferences)
    }
    if (path === '/api/agent/knowledge-base' && method === 'GET') { record(false); return respond(kb) }
    if (path === '/api/agent/knowledge-base/documents/' + source.documentId && method === 'GET') { record(false); return respond({ document: { ...kb.documents[0], content: source.text } }) }
    if (path === '/api/agent/knowledge-base/embedding' && method === 'PUT') { record(false); const body = bodyOf(init); kb = { ...kb, revision: kb.revision + 1, embedding: { enabled: body.enabled === true, baseUrl: String(body.baseUrl), modelId: String(body.modelId), dimensions: typeof body.dimensions === 'number' ? body.dimensions : null, hasKey: true, configured: true }, index: { ...kb.index, status: 'needs-rebuild' } }; fixture.next!.knowledgeBase = kb; return respond(kb) }
    if (path.startsWith('/api/agent/knowledge-base/') && method !== 'GET') { record(true); return respond({ title: 'fixtureBlocked', detail: '浏览器验收未发起真实索引、检索或文档写入。' }, 403) }
    if (path.endsWith('/feedback') && method === 'PUT') { record(false); const body = bodyOf(init), message = session.messages.find(item => path.includes('/' + item.id + '/')); if (!message) return respond({}, 404); message.feedback = { rating: body.rating as 'helpful' | 'unhelpful' | null, note: String(body.note), updatedAt: stamp }; return respond(session) }
    if (path === '/api/agent/sessions/' + session.id && method === 'DELETE') { record(false); removed = true; workspace.counts.conversations--; return respond({ deleted: true, archived: true }) }
    if (path.endsWith('/messages') && method === 'POST' && scenario === 'actions') {
      record(false); const body = bodyOf(init), original = session.messages.find(item => item.id === body.rerunOf && item.role === 'user');
      const user: Message = { id: 'ui-next-user-' + session.messages.length, role: 'user', text: original?.text ?? String(body.text ?? ''), thinking: '', timestamp: stamp, ...(original ? { rerunOf: original.id } : {}) }
      const reply: Message = { ...assistant, id: 'ui-next-assistant-' + session.messages.length, text: '隔离浏览器验收：已用同一原问题追加新回合，未调用模型。', replyTo: user.id }
      session.messages.push(user, reply)
      return new Response([{ type: 'start', sessionId: session.id, runId: 'ui-action-run', startedAt: stamp }, { type: 'delta', text: reply.text }, { type: 'done', session }].map(frame => JSON.stringify(frame)).join('\n') + '\n', { headers: { 'Content-Type': 'application/x-ndjson' } })
    }
    if (path === '/api/agent/sessions' && (removed || isEmpty)) { record(false); return respond({ sessions: [] }) }
    if (scenario === 'unconfigured' && path === '/api/agent/settings') { record(false); return respond({ revision: 0, channels: [], defaultSelection: null, runLimits: { maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: 600 } }) }
    return syntheticFetch(input, init) // This is the already intercepted fixture, NEVER the real network fetch.
  }
  const badge = document.getElementById('agent-visual-fixture-label')
  if (badge) badge.textContent = '真实 Vue 组件 · 隔离假数据验收 · 所有 API 均拦截 · 无真实写入/计费'
}
