import { getJson, postJson, putJson } from './http'
import { arr, rec, str } from './validate'
import { streamAgentRequest } from './agent'
import { parseAssetAuthoring, parseBinding, parseCard, parseCardPreview, parseDelegateRun, parseDraftSave, parseGuideChoice, parsePackage, parsePackageFiles, parseSkillDraft, parseTask, parseTaskContextEnvelope, parseTaskSummary } from './agentAssetParsers'
import type { AuthoringMessage, LibraryWrite, Selection, StreamFrame } from '../types/agent'
import type { DraftTarget, GuideRef, ProductBinding, ProductCardWrite, SkillWrite, TaskContextWrite, TaskFeedbackWrite } from '../types/agentAssets'
const P = '/agent/assets', id = encodeURIComponent
export const fetchCards = (signal: AbortSignal) => getJson(P + '/cards', { signal }, raw => { const r = rec(raw, 'cards'); return { items: arr(r.items, 'cards.items', parseCard), bindings: arr(r.bindings, 'cards.bindings', parseBinding) } })
export const saveCard = (key: string | null, body: ProductCardWrite & { version?: number; publish: boolean }, signal: AbortSignal) => key ? putJson(P + '/cards/' + id(key), { body, signal }, parseCard) : postJson(P + '/cards', { body, signal }, parseCard)
export const retireCard = (key: string, version: number, signal: AbortSignal) => postJson(P + '/cards/' + id(key) + '/retire', { body: { version }, signal }, parseCard)
export const cardHistory = (key: string, signal: AbortSignal) => getJson(P + '/cards/' + id(key) + '/history', { signal }, raw => arr(rec(raw, 'history').items, 'history.items', parseCard))
export const saveBinding = (body: ProductBinding, signal: AbortSignal) => postJson(P + '/bindings', { body: { identity: body.identity, category: body.category, series: body.series, product: body.product }, signal }, parseBinding)
export const fetchPackages = (signal: AbortSignal) => getJson(P + '/skills', { signal }, raw => arr(rec(raw, 'skills').items, 'skills.items', parsePackage))
export const fetchSkillDraft = (key: string, signal: AbortSignal) => getJson(P + '/skills/' + id(key), { signal }, parseSkillDraft)
export const saveSkill = (key: string | null, body: SkillWrite, signal: AbortSignal) => key ? putJson(P + '/skills/' + id(key), { body, signal }, parseSkillDraft) : postJson(P + '/skills', { body, signal }, parseSkillDraft)
export const publishSkill = (key: string, version: number, signal: AbortSignal) => postJson(P + '/skills/' + id(key) + '/publish', { body: { version }, signal }, parsePackage)
export const configureSkill = (key: string, version: number, enabled: boolean, auto: boolean, signal: AbortSignal) => postJson(P + '/skills/' + id(key) + '/configure', { body: { version, enabled, auto }, signal }, parsePackage)
export const exportSkill = (key: string, version: number | null, signal: AbortSignal) => getJson(P + '/skills/' + id(key) + '/export' + (version ? '?version=' + version : ''), { signal }, parsePackageFiles)
export const fetchTemplates = (signal: AbortSignal) => getJson(P + '/templates', { signal }, raw => arr(rec(raw, 'templates').items, 'templates.items', (v, p) => { const r = rec(v, p); return { id: str(r.id, p + '.id'), title: str(r.title, p + '.title') } }))
export const fetchTemplate = (key: string, signal: AbortSignal) => getJson(P + '/templates/' + id(key), { signal }, parsePackageFiles)
/** Explicit conversion of ONE exact text-Skill version (API §1). `confirmed:true` additionally marks the old record converted (it is never deleted). */
export const convertTextSkill = (body: { id: string; title: string; textId: string; textVersion: number; confirmed?: true }, signal: AbortSignal) => postJson(P + '/skills/from-text', { body, signal }, parseSkillDraft)
export const fetchGuides = (signal: AbortSignal) => getJson(P + '/guides', { signal }, raw => arr(rec(raw, 'guides').items, 'guides.items', parseGuideChoice))
export const readGuide = (body: GuideRef, signal: AbortSignal) => postJson(P + '/guide', { body, signal }, raw => rec(raw, 'guide'))
const tasks = (sid: string) => P + '/sessions/' + id(sid) + '/tasks'
export const fetchTasks = (sid: string, signal: AbortSignal) => getJson(tasks(sid), { signal }, raw => arr(rec(raw, 'tasks').items, 'tasks.items', parseTaskSummary))
export const fetchTask = (sid: string, tid: string, signal: AbortSignal) => getJson(tasks(sid) + '/' + id(tid), { signal }, parseTask)
export const sendTaskFeedback = (sid: string, tid: string, body: TaskFeedbackWrite, signal: AbortSignal) => postJson(tasks(sid) + '/' + id(tid) + '/feedback', { body, signal }, parseTask)
export const fetchDelegateRun = (sid: string, rid: string, signal: AbortSignal) => getJson(P + '/sessions/' + id(sid) + '/runs/' + id(rid), { signal }, parseDelegateRun)
export const stopDelegateRun = (sid: string, rid: string, signal: AbortSignal) => postJson(P + '/sessions/' + id(sid) + '/runs/' + id(rid) + '/stop', { body: {}, signal }, raw => rec(raw, 'stop'))
export const invokeRole = (rid: string, body: { sessionId: string; version: number; task: string; evidenceIds: string[]; confirmed: true }, signal: AbortSignal, onFrame: (frame: StreamFrame) => void) => streamAgentRequest('/agent/roles/' + id(rid) + '/invoke', body, signal, onFrame)
export const generateAssetCandidate = (body: { target: 'card' | 'skill'; selection: Selection; context: string; messages: AuthoringMessage[]; sessionId?: string; taskIds: string[]; messageIds?: string[]; intent?: 'skill' | 'card'; confirmed: true }, signal: AbortSignal) => postJson(P + '/authoring', { body, signal, timeoutMs: 65000 }, parseAssetAuthoring)
// ---------------------------------------------------------------- Skill-centric API §2 / §3 / §5
const taskContext = (sid: string) => '/agent/sessions/' + id(sid) + '/task-context'
export const fetchTaskContext = (sid: string, signal: AbortSignal) => getJson(taskContext(sid), { signal }, parseTaskContextEnvelope)
/** Never retried: a 409 taskConflict keeps the local edit and asks for an explicit reload. Products are validated by the host, not here. */
export const writeTaskContext = (sid: string, body: TaskContextWrite, signal: AbortSignal) => postJson(taskContext(sid), { body, signal, timeoutMs: 45000 }, parseTaskContextEnvelope)
export const previewCards = (sessionId: string, query: string, signal: AbortSignal) => postJson(P + '/cards/preview', { body: { sessionId, ...(query.trim() ? { query: query.trim() } : {}) }, signal }, parseCardPreview)
export type DraftPayload =
  | { target: 'skill'; payload: SkillWrite & { schemaVersion: 2 } }
  | { target: 'card'; payload: ProductCardWrite }
  | { target: 'memory'; payload: LibraryWrite & { scopeMode: 'workspace' | 'business'; sessionId?: string } }
/** Host-confirmed draft save (API §5). Saves once; publishing / enabling stay separate explicit steps. */
export const saveAssetDraft = (request: DraftPayload & { sessionId?: string; messageIds?: string[]; taskIds?: string[]; id?: string; version?: number }, signal: AbortSignal) => {
  const { target, payload, sessionId, messageIds, taskIds, id: key, version } = request
  return postJson(P + '/drafts', { body: { confirmed: true, target, payload, ...(sessionId ? { sessionId } : {}), ...(messageIds?.length ? { messageIds } : {}), ...(taskIds?.length ? { taskIds } : {}), ...(key ? { id: key } : {}), ...(version ? { version } : {}) }, signal }, raw => parseDraftSave(raw, target as DraftTarget))
}
