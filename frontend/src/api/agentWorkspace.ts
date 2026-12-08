// Agent Workspace Next adapters (docs/agent/WORKSPACE-NEXT-CONTRACT.md §2, §4, §6). Strict parsers, no mock or fallback data,
// no automatic retry, nothing in browser storage. Opening or configuring never calls a provider; only `searchKnowledgeBase`
// (explicitly confirmed) and `startKnowledgeReindex` (explicitly confirmed) can reach the configured embedding provider.
import { deleteJson, getJson, postJson, putJson } from './http'
import { arr, bool, nullable, oneOf, rec, str, strArr, ValidationError } from './validate'
import {
  EXECUTION_STATUSES,
  KB_DOCUMENT_STATUSES,
  KB_INDEX_STATUSES,
  TOOL_TRACE_STATUSES,
  RESOURCE_KINDS,
  type ResourceTrace,
  FEEDBACK_NOTE_MAX,
  type ContextBreakdown,
  type EmbeddingWrite,
  type KnowledgeBaseView,
  type KnowledgeDocument,
  type KnowledgeDocumentDetail,
  type KnowledgeLibrary,
  type KnowledgeSearchResult,
  type KnowledgeSource,
  type MessageExecution,
  type MessageFeedback,
  type ResourceCount,
  type SkillMetric,
  type ToolTrace,
  type UsedSkill,
  type WorkspaceMetrics,
  type WorkspacePreferences,
  type WorkspaceView,
} from '../types/agentWorkspace'

const count = (value: unknown, path: string): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new ValidationError(path, 'non-negative integer')
  return value
}
const positive = (value: unknown, path: string): number => {
  const n = count(value, path)
  if (n < 1) throw new ValidationError(path, 'positive integer')
  return n
}
const elapsed = (value: unknown, path: string): number | null => (value === null ? null : count(value, path))
const isoOrNull = (value: unknown, path: string): string | null => (value === null ? null : str(value, path))

// ---------------------------------------------------------------- workspace summary + preferences
export function parseWorkspacePreferences(raw: unknown, path = 'preferences'): WorkspacePreferences {
  const r = rec(raw, path)
  return { revision: count(r.revision, `${path}.revision`), skillsEnabled: bool(r.skillsEnabled, `${path}.skillsEnabled`), knowledgeEnabled: bool(r.knowledgeEnabled, `${path}.knowledgeEnabled`) }
}
function parseResourceCount(raw: unknown, path: string): ResourceCount {
  const r = rec(raw, path), enabled = count(r.enabled, `${path}.enabled`), total = count(r.total, `${path}.total`)
  if (enabled > total) throw new ValidationError(path, 'enabled <= total')
  return { enabled, total }
}
function parseSkillMetric(raw: unknown, path: string): SkillMetric {
  const r = rec(raw, path)
  return {
    kind: oneOf(r.kind, `${path}.kind`, ['package', 'text'] as const), id: str(r.id, `${path}.id`), title: str(r.title, `${path}.title`),
    calls: count(r.calls, `${path}.calls`), completed: count(r.completed, `${path}.completed`), failed: count(r.failed, `${path}.failed`),
    timeout: count(r.timeout, `${path}.timeout`), cancelled: count(r.cancelled, `${path}.cancelled`), interrupted: count(r.interrupted, `${path}.interrupted`),
  }
}
export function parseWorkspaceMetrics(raw: unknown, path = 'metrics'): WorkspaceMetrics {
  const r = rec(raw, path)
  const month = str(r.month, `${path}.month`)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError(`${path}.month`, 'YYYY-MM')
  let successRate: number | null = null
  if (r.successRate !== null) {
    if (typeof r.successRate !== 'number' || !Number.isFinite(r.successRate) || r.successRate < 0 || r.successRate > 1) throw new ValidationError(`${path}.successRate`, 'fraction 0..1 or null')
    successRate = r.successRate
  }
  return {
    month,
    timeZone: oneOf(r.timeZone, `${path}.timeZone`, ['Asia/Shanghai'] as const),
    coverage: oneOf(r.coverage, `${path}.coverage`, ['recorded'] as const),
    firstRecordedAt: isoOrNull(r.firstRecordedAt, `${path}.firstRecordedAt`),
    calls: count(r.calls, `${path}.calls`), completed: count(r.completed, `${path}.completed`), failed: count(r.failed, `${path}.failed`),
    timeout: count(r.timeout, `${path}.timeout`), cancelled: count(r.cancelled, `${path}.cancelled`), interrupted: count(r.interrupted, `${path}.interrupted`),
    successRate,
    skills: arr(r.skills, `${path}.skills`, parseSkillMetric),
  }
}
export function parseWorkspaceView(raw: unknown): WorkspaceView {
  const r = rec(raw, 'workspace'), c = rec(r.counts, 'workspace.counts'), mcp = rec(c.mcp, 'workspace.counts.mcp')
  if (mcp.runtimeEnabled !== false) throw new ValidationError('workspace.counts.mcp.runtimeEnabled', 'false')
  const configured = count(mcp.configured, 'workspace.counts.mcp.configured'), total = count(mcp.total, 'workspace.counts.mcp.total')
  if (configured > total) throw new ValidationError('workspace.counts.mcp', 'configured <= total')
  const rc = (key: string): ResourceCount => parseResourceCount(c[key], `workspace.counts.${key}`)
  return {
    preferences: parseWorkspacePreferences(r.preferences, 'workspace.preferences'),
    counts: {
      conversations: count(c.conversations, 'workspace.counts.conversations'),
      packageSkills: rc('packageSkills'), textSkills: rc('textSkills'), knowledgeLibraries: rc('knowledgeLibraries'),
      productCards: rc('productCards'), memories: rc('memories'), roles: rc('roles'),
      mcp: { configured, total, runtimeEnabled: false }, models: rc('models'),
    },
    metrics: parseWorkspaceMetrics(r.metrics, 'workspace.metrics'),
  }
}
export const fetchWorkspace = (signal: AbortSignal): Promise<WorkspaceView> => getJson('/agent/workspace', { signal }, parseWorkspaceView)
/** Never retried. A 409 `workspaceConflict` means another tab changed the switches: reload and let the user repeat. */
export const saveWorkspacePreferences = (body: WorkspacePreferences, signal: AbortSignal): Promise<WorkspacePreferences> =>
  putJson('/agent/workspace/preferences', { signal, body: { revision: body.revision, skillsEnabled: body.skillsEnabled, knowledgeEnabled: body.knowledgeEnabled } }, raw => parseWorkspacePreferences(raw))

// ---------------------------------------------------------------- execution provenance (validated strictly when present)
export function parseToolTrace(raw: unknown, path: string): ToolTrace {
  const r = rec(raw, path)
  return {
    callId: str(r.callId, `${path}.callId`), name: str(r.name, `${path}.name`), status: oneOf(r.status, `${path}.status`, TOOL_TRACE_STATUSES),
    startedAt: str(r.startedAt, `${path}.startedAt`), endedAt: isoOrNull(r.endedAt, `${path}.endedAt`), elapsedMs: elapsed(r.elapsedMs, `${path}.elapsedMs`),
    error: r.error === null ? null : str(r.error, `${path}.error`),
  }
}
function parseUsedSkill(raw: unknown, path: string): UsedSkill {
  const r = rec(raw, path)
  return { id: str(r.id, `${path}.id`), version: positive(r.version, `${path}.version`), title: str(r.title, `${path}.title`), kind: oneOf(r.kind, `${path}.kind`, ['package', 'text'] as const), producer: str(r.producer, `${path}.producer`) }
}
export function parseKnowledgeSource(raw: unknown, path: string): KnowledgeSource {
  const r = rec(raw, path)
  if (typeof r.score !== 'number' || !Number.isFinite(r.score)) throw new ValidationError(`${path}.score`, 'finite number')
  return {
    id: str(r.id, `${path}.id`), documentId: str(r.documentId, `${path}.documentId`), documentVersion: positive(r.documentVersion, `${path}.documentVersion`),
    libraryId: str(r.libraryId, `${path}.libraryId`), title: str(r.title, `${path}.title`), chunkIndex: count(r.chunkIndex, `${path}.chunkIndex`),
    text: str(r.text, `${path}.text`), score: r.score,
  }
}
/** Strict ResourceTrace (API §3). Counts are host character positions; `phase` is read only when the saved record carries it. */
export function parseResourceTrace(raw: unknown, path: string): ResourceTrace {
  const r = rec(raw, path), offset = count(r.offset, `${path}.offset`), size = count(r.count, `${path}.count`), total = count(r.total, `${path}.total`)
  if (offset + size > total) throw new ValidationError(path, 'offset + count <= total')
  const trace: ResourceTrace = {
    kind: oneOf(r.kind, `${path}.kind`, RESOURCE_KINDS), id: str(r.id, `${path}.id`), version: positive(r.version, `${path}.version`), title: str(r.title, `${path}.title`),
    producer: str(r.producer, `${path}.producer`), source: str(r.source, `${path}.source`), offset, count: size, total, more: bool(r.more, `${path}.more`), recordedAt: str(r.recordedAt, `${path}.recordedAt`),
  }
  if (r.matchedProducts !== undefined) trace.matchedProducts = strArr(r.matchedProducts, `${path}.matchedProducts`)
  if (r.phase !== undefined) trace.phase = oneOf(r.phase, `${path}.phase`, ['hint', 'read'] as const)
  return trace
}
export function parseExecution(raw: unknown, path: string): MessageExecution {
  const r = rec(raw, path), m = rec(r.model, `${path}.model`)
  const execution: MessageExecution = {
    runId: str(r.runId, `${path}.runId`), startedAt: str(r.startedAt, `${path}.startedAt`), endedAt: isoOrNull(r.endedAt, `${path}.endedAt`),
    elapsedMs: elapsed(r.elapsedMs, `${path}.elapsedMs`), status: oneOf(r.status, `${path}.status`, EXECUTION_STATUSES),
    model: { channelId: str(m.channelId, `${path}.model.channelId`), modelId: str(m.modelId, `${path}.model.modelId`), thinkingLevel: str(m.thinkingLevel, `${path}.model.thinkingLevel`) },
    tools: arr(r.tools, `${path}.tools`, parseToolTrace), skills: arr(r.skills, `${path}.skills`, parseUsedSkill),
    knowledgeSources: arr(r.knowledgeSources, `${path}.knowledgeSources`, parseKnowledgeSource),
  }
  // Additive: a legacy record has no `resources` and keeps that shape (shown as not recorded, never as an empty "none").
  if (r.resources !== undefined) execution.resources = arr(r.resources, `${path}.resources`, parseResourceTrace)
  return execution
}
export function parseFeedback(raw: unknown, path: string): MessageFeedback {
  const r = rec(raw, path), note = str(r.note, `${path}.note`)
  if (note.length > FEEDBACK_NOTE_MAX) throw new ValidationError(`${path}.note`, `<= ${FEEDBACK_NOTE_MAX} characters`)
  return { rating: r.rating === null ? null : oneOf(r.rating, `${path}.rating`, ['helpful', 'unhelpful'] as const), note, updatedAt: str(r.updatedAt, `${path}.updatedAt`) }
}
export function parseContextBreakdown(raw: unknown, path: string): ContextBreakdown {
  const r = rec(raw, path)
  const parts = { system: count(r.system, `${path}.system`), conversation: count(r.conversation, `${path}.conversation`), tools: count(r.tools, `${path}.tools`), knowledge: count(r.knowledge, `${path}.knowledge`) }
  const total = count(r.total, `${path}.total`)
  if (parts.system + parts.conversation + parts.tools + parts.knowledge !== total) throw new ValidationError(`${path}.total`, 'sum of the four parts')
  return { basis: oneOf(r.basis, `${path}.basis`, ['host-estimate'] as const), ...parts, total, complete: bool(r.complete, `${path}.complete`), note: str(r.note, `${path}.note`) }
}

// ---------------------------------------------------------------- Knowledge Base documents
function parseLibrary(raw: unknown, path: string): KnowledgeLibrary {
  const r = rec(raw, path)
  return { id: str(r.id, `${path}.id`), name: str(r.name, `${path}.name`), description: str(r.description, `${path}.description`), enabled: bool(r.enabled, `${path}.enabled`), createdAt: str(r.createdAt, `${path}.createdAt`), updatedAt: str(r.updatedAt, `${path}.updatedAt`) }
}
function parseDocument(raw: unknown, path: string): KnowledgeDocument {
  const r = rec(raw, path)
  return {
    id: str(r.id, `${path}.id`), libraryId: str(r.libraryId, `${path}.libraryId`), version: positive(r.version, `${path}.version`), name: str(r.name, `${path}.name`),
    characters: count(r.characters, `${path}.characters`), sha256: str(r.sha256, `${path}.sha256`), createdAt: str(r.createdAt, `${path}.createdAt`), updatedAt: str(r.updatedAt, `${path}.updatedAt`),
    status: oneOf(r.status, `${path}.status`, KB_DOCUMENT_STATUSES), chunkCount: count(r.chunkCount, `${path}.chunkCount`),
  }
}
export function parseKnowledgeBaseView(raw: unknown): KnowledgeBaseView {
  const r = rec(raw, 'knowledgeBase'), e = rec(r.embedding, 'knowledgeBase.embedding'), x = rec(r.index, 'knowledgeBase.index'), l = rec(r.limits, 'knowledgeBase.limits')
  const dims = (value: unknown, path: string): number | null => (value === null ? null : positive(value, path))
  const completed = count(x.completed, 'knowledgeBase.index.completed'), total = count(x.total, 'knowledgeBase.index.total')
  if (completed > total) throw new ValidationError('knowledgeBase.index', 'completed <= total')
  return {
    revision: count(r.revision, 'knowledgeBase.revision'),
    libraries: arr(r.libraries, 'knowledgeBase.libraries', parseLibrary),
    documents: arr(r.documents, 'knowledgeBase.documents', parseDocument),
    embedding: {
      enabled: bool(e.enabled, 'knowledgeBase.embedding.enabled'), baseUrl: str(e.baseUrl, 'knowledgeBase.embedding.baseUrl'), modelId: str(e.modelId, 'knowledgeBase.embedding.modelId'),
      dimensions: dims(e.dimensions, 'knowledgeBase.embedding.dimensions'), hasKey: bool(e.hasKey, 'knowledgeBase.embedding.hasKey'), configured: bool(e.configured, 'knowledgeBase.embedding.configured'),
    },
    index: {
      status: oneOf(x.status, 'knowledgeBase.index.status', KB_INDEX_STATUSES), jobId: x.jobId === null ? null : str(x.jobId, 'knowledgeBase.index.jobId'),
      completed, total, indexedAt: isoOrNull(x.indexedAt, 'knowledgeBase.index.indexedAt'), modelId: x.modelId === null ? null : str(x.modelId, 'knowledgeBase.index.modelId'),
      dimensions: dims(x.dimensions, 'knowledgeBase.index.dimensions'),
      error: nullable(x.error, 'knowledgeBase.index.error', (v, p) => { const er = rec(v, p); return { code: str(er.code, `${p}.code`), message: str(er.message, `${p}.message`) } }),
    },
    supportedExtensions: strArr(r.supportedExtensions, 'knowledgeBase.supportedExtensions'),
    limits: { maxDocuments: positive(l.maxDocuments, 'knowledgeBase.limits.maxDocuments'), maxDocumentCharacters: positive(l.maxDocumentCharacters, 'knowledgeBase.limits.maxDocumentCharacters'), maxTotalCharacters: positive(l.maxTotalCharacters, 'knowledgeBase.limits.maxTotalCharacters') },
  }
}
function parseDocumentDetail(raw: unknown): KnowledgeDocumentDetail {
  const r = rec(raw, 'document'), d = rec(r.document, 'document.document')
  return { ...parseDocument(d, 'document.document'), content: str(d.content, 'document.document.content') }
}
export function parseKnowledgeSearch(raw: unknown): KnowledgeSearchResult {
  const r = rec(raw, 'search')
  if (r.semantic !== true) throw new ValidationError('search.semantic', 'true')
  return { query: str(r.query, 'search.query'), semantic: true, modelId: str(r.modelId, 'search.modelId'), dimensions: positive(r.dimensions, 'search.dimensions'), indexedAt: str(r.indexedAt, 'search.indexedAt'), items: arr(r.items, 'search.items', parseKnowledgeSource) }
}

const KB = '/agent/knowledge-base', enc = encodeURIComponent
export const fetchKnowledgeBase = (signal: AbortSignal): Promise<KnowledgeBaseView> => getJson(KB, { signal }, parseKnowledgeBaseView)
export const saveKnowledgeLibrary = (id: string | null, body: { revision: number; name: string; description: string; enabled: boolean }, signal: AbortSignal): Promise<KnowledgeBaseView> =>
  id ? putJson(`${KB}/libraries/${enc(id)}`, { signal, body }, parseKnowledgeBaseView) : postJson(`${KB}/libraries`, { signal, body }, parseKnowledgeBaseView)
export const deleteKnowledgeLibrary = (id: string, revision: number, signal: AbortSignal): Promise<KnowledgeBaseView> => deleteJson(`${KB}/libraries/${enc(id)}`, { signal, body: { revision } }, parseKnowledgeBaseView)
export const saveKnowledgeDocument = (id: string | null, body: { revision: number; libraryId: string; name: string; content: string }, signal: AbortSignal): Promise<KnowledgeBaseView> =>
  id ? putJson(`${KB}/documents/${enc(id)}`, { signal, body }, parseKnowledgeBaseView) : postJson(`${KB}/documents`, { signal, body }, parseKnowledgeBaseView)
export const fetchKnowledgeDocument = (id: string, signal: AbortSignal): Promise<KnowledgeDocumentDetail> => getJson(`${KB}/documents/${enc(id)}`, { signal }, parseDocumentDetail)
export const retireKnowledgeDocument = (id: string, revision: number, signal: AbortSignal): Promise<KnowledgeBaseView> => deleteJson(`${KB}/documents/${enc(id)}`, { signal, body: { revision } }, parseKnowledgeBaseView)
/** Never calls the provider. The raw key is sent only when typed and is never read back (only `hasKey`). */
export const saveEmbeddingConfig = (body: EmbeddingWrite, signal: AbortSignal): Promise<KnowledgeBaseView> => {
  const { apiKey, ...rest } = body
  return putJson(`${KB}/embedding`, { signal, body: { ...rest, ...(apiKey ? { apiKey } : {}) } }, parseKnowledgeBaseView)
}
/** Explicitly confirmed (potentially paid) background job. */
export const startKnowledgeReindex = (revision: number, signal: AbortSignal): Promise<KnowledgeBaseView> => postJson(`${KB}/reindex`, { signal, body: { revision, confirmed: true } }, parseKnowledgeBaseView)
export const cancelKnowledgeReindex = (signal: AbortSignal): Promise<KnowledgeBaseView> => postJson(`${KB}/reindex/cancel`, { signal, body: {} }, parseKnowledgeBaseView)
/** Explicitly confirmed (potentially paid) query embedding; actual cosine similarity, no keyword substitute. */
export const searchKnowledgeBase = (query: string, limit: number, signal: AbortSignal): Promise<KnowledgeSearchResult> =>
  postJson(`${KB}/search`, { signal, body: { query, limit: Math.min(12, Math.max(1, Math.trunc(limit))), confirmed: true } }, parseKnowledgeSearch)
