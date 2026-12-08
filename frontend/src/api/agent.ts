// Agent M1 adapters (docs/agent/M1-CONTRACT.md). Browser prefix: <API_BASE>/agent, forwarded by the Vite proxy to the
// independent loopback service. No mock or fallback data, no automatic retries, and nothing here touches browser storage.
// Settings/session reads never call a provider; only `testSelection` and `streamMessage` are model-call entrypoints.
import { ApiError, buildUrl, deleteJson, getJson, LOGIN_REQUIRED, patchJson, postJson, putJson } from './http'
import { reportUnauthorized } from '../auth/authEvents'
import { arr, bool, decOrNull, int, intOrNull, nullable, oneOf, rec, str, strArr, strOrNull, ValidationError, type Rec } from './validate'
import { parseAssetFrame, parseRoleAgent, parseTaskContext, positive as assetPositive } from './agentAssetParsers'
import { parseContextBreakdown, parseExecution, parseFeedback, parseKnowledgeSource, parseResourceTrace } from './agentWorkspace'
import { FEEDBACK_NOTE_MAX, TOOL_TRACE_STATUSES, type FeedbackRating } from '../types/agentWorkspace'
import type { AssetRuntimeOptions } from '../types/agentAssets'
import type { AnalysisBasis, AuthoringTarget, AuthoringMessage, AuthoringResult, McpConnection, McpList, McpWrite } from '../types/agent'
import {
  KNOWLEDGE_KINDS,
  KNOWLEDGE_MAX_ITEMS,
  KNOWLEDGE_MAX_SELECTED,
  KNOWLEDGE_STATUSES,
  LIBRARY_MAX_ITEMS,
  LIBRARY_MAX_SELECTED,
  LIBRARY_STATUSES,
  MEMORY_PURPOSES,
  RESEARCH_ENDPOINT,
  RESEARCH_ITEM_STATUSES,
  RESEARCH_MAX_SELECTED,
  RESEARCH_PRICE_BASES,
  RESEARCH_SITE_CODES,
  RESEARCH_STATES,
  ANALYSIS_NODE_STATUSES,
  ADVICE_AD_TYPES,
  ADVICE_KINDS,
  ADVICE_LEVELS,
  DISPLAY_CURRENCIES,
  IMAGE_MIME_TYPES,
  PROTOCOLS,
  DEFAULT_RUN_LIMITS,
  RUN_LIMIT_BOUNDS,
  RUN_LIMIT_KEYS,
  REASONING_MODES,
  THINKING_LEVELS,
  type AdviceIdentity,
  type AdviceIssue,
  type AdviceLabels,
  type AnalysisCatalogNode,
  type AnalysisEdge,
  type AnalysisGraph,
  type AnalysisGraphNode,
  type AnalysisIssue,
  type AnalysisMethod,
  type AnalysisMethodRef,
  type Folder,
  type LayoutSide,
  type MethodAuthoringFrame,
  type MethodAuthoringRequest,
  type MethodCandidate,
  type MethodDefinition,
  type AdvertisingAdvice,
  type AgentModel,
  type BusinessOptions,
  type BusinessScope,
  type BusinessShop,
  type Channel,
  type CompactionInfo,
  type Conversation,
  type ConversationSummary,
  type DiscoveredModel,
  type DiscoverRequest,
  type DiscoveryResult,
  type EvidenceDetail,
  type EvidenceRef,
  type KnowledgeEntry,
  type KnowledgeList,
  type KnowledgeScope,
  type KnowledgeSelection,
  type KnowledgeWrite,
  type LibraryCollection,
  type LibraryEntry,
  type LibraryList,
  type LibraryRef,
  type LibraryScope,
  type LibraryScopeMode,
  type LibraryWrite,
  type Message,
  type MessageImage,
  type ModelRecommendation,
  type Protocol,
  type Selection,
  type RunLimits,
  type SessionUsage,
  type Settings,
  type SettingsWrite,
  type StreamFrame,
  type TestResult,
  type UsageContext,
  type UsageTotals,
  type ResearchData,
  type ResearchDetail,
  type ResearchItem,
  type ResearchOptions,
  type ResearchProject,
  type ResearchRef,
  type ResearchRequest,
} from '../types/agent'

// ---------------------------------------------------------------- response parsers

export function parseSelection(raw: unknown, path = 'selection'): Selection {
  const r = rec(raw, path)
  return {
    channelId: str(r.channelId, `${path}.channelId`),
    modelId: str(r.modelId, `${path}.modelId`),
    thinkingLevel: oneOf(r.thinkingLevel, `${path}.thinkingLevel`, THINKING_LEVELS),
  }
}

function nonNegInt(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 0) throw new ValidationError(path, 'non-negative integer')
  return n
}

/** Method versions are positive integers (1 for the builtin baseline, N after N-1 saves); never hardcoded to 1. */
function positiveVersion(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 1) throw new ValidationError(path, 'positive integer')
  return n
}

export function parseAgentModel(raw: unknown, path = 'model'): AgentModel {
  const r = rec(raw, path)
  const levels = arr(r.thinkingLevels, `${path}.thinkingLevels`, (item, p) => oneOf(item, p, THINKING_LEVELS))
  return {
    id: str(r.id, `${path}.id`),
    name: str(r.name, `${path}.name`),
    enabled: bool(r.enabled, `${path}.enabled`),
    reasoningMode: oneOf(r.reasoningMode, `${path}.reasoningMode`, REASONING_MODES),
    thinkingLevels: levels,
    contextWindow: nonNegInt(r.contextWindow, `${path}.contextWindow`),
    maxTokens: nonNegInt(r.maxTokens, `${path}.maxTokens`),
    // Old data has no capability flag: normalize to false (unknown stays text-only).
    supportsImages: r.supportsImages === true,
  }
}

export function parseChannel(raw: unknown, path = 'channel'): Channel {
  const r = rec(raw, path)
  return {
    id: str(r.id, `${path}.id`),
    name: str(r.name, `${path}.name`),
    baseUrl: str(r.baseUrl, `${path}.baseUrl`),
    protocol: oneOf(r.protocol, `${path}.protocol`, PROTOCOLS),
    enabled: bool(r.enabled, `${path}.enabled`),
    models: arr(r.models, `${path}.models`, parseAgentModel),
    hasKey: bool(r.hasKey, `${path}.hasKey`),
    maskedKey: nullable(r.maskedKey, `${path}.maskedKey`, str),
  }
}

/**
 * Per-message execution limits. Every key must be present; each is `null` (that application limit disabled) or a finite
 * integer inside its bound. A malformed or partial object is an error, never silently replaced by defaults.
 */
export function parseRunLimits(raw: unknown, path = 'runLimits'): RunLimits {
  const r = rec(raw, path)
  const out = {} as RunLimits
  for (const key of RUN_LIMIT_KEYS) {
    const where = `${path}.${key}`
    if (!(key in r)) throw new ValidationError(where, 'integer or null')
    const value = r[key]
    if (value === null) {
      out[key] = null
      continue
    }
    const n = int(value, where)
    const { min, max } = RUN_LIMIT_BOUNDS[key]
    if (n < min || n > max) throw new ValidationError(where, `integer ${min}-${max} or null`)
    out[key] = n
  }
  return out
}

export function parseSettings(raw: unknown): Settings {
  const r = rec(raw, 'settings')
  return {
    revision: nonNegInt(r.revision, 'settings.revision'),
    channels: arr(r.channels, 'settings.channels', parseChannel),
    defaultSelection: nullable(r.defaultSelection, 'settings.defaultSelection', parseSelection),
    // Only a response that lacks the field entirely is a legacy one; a present value must be valid.
    runLimits: r.runLimits === undefined ? { ...DEFAULT_RUN_LIMITS } : parseRunLimits(r.runLimits, 'settings.runLimits'),
  }
}

const MAX_IMAGE_BASE64 = 8 * 1024 * 1024 // generous parse-time bound (5 MiB binary ≈ 6.99 M base64 chars); never logged

function parseMessageImage(raw: unknown, path: string): MessageImage {
  const r = rec(raw, path)
  const data = str(r.data, `${path}.data`)
  if (data.length > MAX_IMAGE_BASE64) throw new ValidationError(`${path}.data`, 'bounded base64')
  return { name: str(r.name, `${path}.name`), mimeType: oneOf(r.mimeType, `${path}.mimeType`, IMAGE_MIME_TYPES), data }
}

// ---------------------------------------------------------------- M4: advertising advice (docs/agent/M4-CONTRACT.md)

const ADVICE_MAX_ITEMS = 8

function boundedText(value: unknown, path: string, max: number): string {
  const text = str(value, path)
  if (text.trim() === '' || text.length > max) throw new ValidationError(path, `1..${max} characters`)
  return text
}

function boundedList(value: unknown, path: string, minItems: number, maxItems: number, maxLen: number): string[] {
  const list = arr(value, path, (item, p) => boundedText(item, p, maxLen))
  if (list.length < minItems || list.length > maxItems) throw new ValidationError(path, `${minItems}..${maxItems} entries`)
  return list
}

/** A nullable text field that MUST be present (null = genuinely absent in the evidence, never "forgotten"). */
function presentStrOrNull(r: Rec, key: string, path: string): string | null {
  if (!(key in r)) throw new ValidationError(`${path}.${key}`, 'string or null (present)')
  return strOrNull(r[key], `${path}.${key}`)
}

function parseAdviceIdentity(raw: unknown, path: string): AdviceIdentity {
  const r = rec(raw, path)
  return {
    level: oneOf(r.level, `${path}.level`, ADVICE_LEVELS),
    key: str(r.key, `${path}.key`),
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`),
    marketId: str(r.marketId, `${path}.marketId`),
    adType: oneOf(r.adType, `${path}.adType`, ADVICE_AD_TYPES),
    campaignId: presentStrOrNull(r, 'campaignId', path),
    adGroupId: presentStrOrNull(r, 'adGroupId', path),
    targetFamily: presentStrOrNull(r, 'targetFamily', path),
    targetId: presentStrOrNull(r, 'targetId', path),
    keywordId: presentStrOrNull(r, 'keywordId', path),
    searchTerm: presentStrOrNull(r, 'searchTerm', path),
    normalizedSearchTerm: presentStrOrNull(r, 'normalizedSearchTerm', path),
    reportKind: presentStrOrNull(r, 'reportKind', path),
    currency: presentStrOrNull(r, 'currency', path),
  }
}

function parseAdviceLabels(raw: unknown, path: string): AdviceLabels {
  const r = rec(raw, path)
  return {
    campaignName: presentStrOrNull(r, 'campaignName', path),
    adGroupName: presentStrOrNull(r, 'adGroupName', path),
    targetText: presentStrOrNull(r, 'targetText', path),
    matchType: presentStrOrNull(r, 'matchType', path),
    targetingType: presentStrOrNull(r, 'targetingType', path),
    origin: presentStrOrNull(r, 'origin', path),
    searchTerm: presentStrOrNull(r, 'searchTerm', path),
  }
}

/** Strict: any deviation (unknown kind, status other than pendingReview, bad bounds, missing identity) rejects the whole payload. */
export function parseAdvertisingAdvice(raw: unknown, path = 'advice'): AdvertisingAdvice {
  const r = rec(raw, path)
  if (r.status !== 'pendingReview') throw new ValidationError(`${path}.status`, 'pendingReview')
  let sourceRef: AdvertisingAdvice['sourceRef']
  if (r.sourceRef !== undefined) { const source = rec(r.sourceRef, `${path}.sourceRef`); sourceRef = { operation: oneOf(source.operation, `${path}.sourceRef.operation`, ['diagnostic_advertising', 'review_advertising'] as const), tableId: oneOf(source.tableId, `${path}.sourceRef.tableId`, ['children', 'budget', 'targets', 'search-terms'] as const), objectKey: str(source.objectKey, `${path}.sourceRef.objectKey`), scope: parseBusinessScope(source.scope, `${path}.sourceRef.scope`) }; if (sourceRef.objectKey !== r.objectKey || sourceRef.operation === 'diagnostic_advertising' && sourceRef.tableId !== 'children' || sourceRef.operation === 'review_advertising' && sourceRef.tableId === 'children') throw new ValidationError(path, 'consistent source identity and table') }
  return {
    id: boundedText(r.id, `${path}.id`, 200),
    kind: oneOf(r.kind, `${path}.kind`, ADVICE_KINDS),
    status: 'pendingReview',
    evidenceId: boundedText(r.evidenceId, `${path}.evidenceId`, 200),
    contextEvidenceIds: boundedList(r.contextEvidenceIds, `${path}.contextEvidenceIds`, 0, 3, 200),
    objectKey: str(r.objectKey, `${path}.objectKey`),
    identity: parseAdviceIdentity(r.identity, `${path}.identity`),
    labels: parseAdviceLabels(r.labels, `${path}.labels`),
    title: boundedText(r.title, `${path}.title`, 120),
    reason: boundedText(r.reason, `${path}.reason`, 1500),
    risks: boundedList(r.risks, `${path}.risks`, 1, 5, 500),
    recheck: boundedList(r.recheck, `${path}.recheck`, 1, 5, 500),
    cautions: strArr(r.cautions, `${path}.cautions`),
    ...(sourceRef === undefined ? {} : { sourceRef }),
  }
}

/** Legacy messages have neither field: absent/null advice => [], absent adviceIssue => null. */
export function parseAdviceList(raw: unknown, path: string): AdvertisingAdvice[] {
  if (raw === undefined || raw === null) return []
  const list = arr(raw, path, parseAdvertisingAdvice)
  if (list.length > ADVICE_MAX_ITEMS) throw new ValidationError(path, `at most ${ADVICE_MAX_ITEMS} entries`)
  return list
}

export function parseAdviceIssue(raw: unknown, path: string): AdviceIssue | null {
  return nullable(raw, path, (value, p) => {
    const e = rec(value, p)
    return { code: str(e.code, `${p}.code`), message: str(e.message, `${p}.message`) }
  })
}

// ---------------------------------------------------------------- Analysis methods (docs/agent/ANALYSIS-METHODS-CONTRACT.md)
// Strict, additive. The BACKEND is the sole source of the catalog and of every branch: this file only validates the shape and the
// topology (unique ids, existing parents, no parent cycle, edges between existing nodes) so a malformed graph is a visible protocol
// error, never a half-drawn diagram. Bounds are generous parse-time limits, not a second copy of the host's own limits.

const ANALYSIS_MAX_METHODS = 200
const ANALYSIS_MAX_NODES = 100
const ANALYSIS_MAX_EDGES = 300
const ANALYSIS_MAX_EVIDENCE = 16

/** Text that may legitimately be empty (an unexamined node has no summary). Absent/null normalizes to ''. */
function optionalText(value: unknown, path: string, max: number): string {
  if (value === undefined || value === null) return ''
  const text = str(value, path)
  if (text.length > max) throw new ValidationError(path, `at most ${max} characters`)
  return text
}

/** Optional presentation side: absent/null = none; anything but 'left' | 'right' is rejected. */
function parseLayoutSide(value: unknown, path: string): LayoutSide | undefined {
  if (value === undefined || value === null) return undefined
  if (value === 'left' || value === 'right') return value
  throw new ValidationError(path, "'left' or 'right'")
}

function parseAnalysisCatalogNode(raw: unknown, path: string): AnalysisCatalogNode {
  const r = rec(raw, path)
  const parentId = presentStrOrNull(r, 'parentId', path)
  if (parentId !== null && parentId.trim() === '') throw new ValidationError(`${path}.parentId`, 'non-empty id or null')
  const layoutSide = parseLayoutSide(r.layoutSide, `${path}.layoutSide`)
  return { id: boundedText(r.id, `${path}.id`, 100), parentId, title: boundedText(r.title, `${path}.title`, 200), question: boundedText(r.question, `${path}.question`, 2000), ...(layoutSide ? { layoutSide } : {}) }
}

function parseAnalysisEdge(raw: unknown, path: string): AnalysisEdge {
  const r = rec(raw, path)
  return { from: boundedText(r.from, `${path}.from`, 100), to: boundedText(r.to, `${path}.to`, 100), label: optionalText(r.label, `${path}.label`, 200) }
}

/** Unique node ids, existing non-self parents, no parent cycle, edges between existing distinct nodes without duplicates. */
function checkAnalysisTopology(nodes: readonly AnalysisCatalogNode[], edges: readonly AnalysisEdge[], path: string): void {
  if (nodes.length < 1 || nodes.length > ANALYSIS_MAX_NODES) throw new ValidationError(`${path}.nodes`, `1..${ANALYSIS_MAX_NODES} nodes`)
  if (edges.length > ANALYSIS_MAX_EDGES) throw new ValidationError(`${path}.edges`, `at most ${ANALYSIS_MAX_EDGES} edges`)
  const parents = new Map<string, string | null>()
  for (const node of nodes) {
    if (parents.has(node.id)) throw new ValidationError(`${path}.nodes`, 'unique node ids')
    parents.set(node.id, node.parentId)
  }
  for (const node of nodes) {
    if (node.parentId !== null && (node.parentId === node.id || !parents.has(node.parentId))) throw new ValidationError(`${path}.nodes`, 'an existing parent node')
  }
  for (const node of nodes) {
    let cursor: string | null = node.id
    for (let steps = 0; cursor !== null; steps += 1) {
      if (steps > nodes.length) throw new ValidationError(`${path}.nodes`, 'no parent cycle')
      cursor = parents.get(cursor) ?? null
    }
  }
  const seen = new Set<string>()
  for (const edge of edges) {
    if (edge.from === edge.to || !parents.has(edge.from) || !parents.has(edge.to)) throw new ValidationError(`${path}.edges`, 'edges between two existing distinct nodes')
    const key = `${edge.from}\u0000${edge.to}`
    if (seen.has(key)) throw new ValidationError(`${path}.edges`, 'unique edges')
    seen.add(key)
  }
}

export function parseAnalysisMethod(raw: unknown, path = 'method'): AnalysisMethod {
  const r = rec(raw, path)
  const version = positiveVersion(r.version, `${path}.version`)
  const nodes = arr(r.nodes, `${path}.nodes`, parseAnalysisCatalogNode)
  const edges = arr(r.edges, `${path}.edges`, parseAnalysisEdge)
  checkAnalysisTopology(nodes, edges, path)
  return { id: boundedText(r.id, `${path}.id`, 100), version, title: boundedText(r.title, `${path}.title`, 200), description: optionalText(r.description, `${path}.description`, 2000), nodes, edges }
}

export function parseAnalysisMethods(raw: unknown): AnalysisMethod[] {
  const methods = arr(rec(raw, 'analysisMethods').methods, 'analysisMethods.methods', parseAnalysisMethod)
  if (methods.length > ANALYSIS_MAX_METHODS) throw new ValidationError('analysisMethods.methods', `at most ${ANALYSIS_MAX_METHODS} methods`)
  if (new Set(methods.map((method) => method.id)).size !== methods.length) throw new ValidationError('analysisMethods.methods', 'unique method ids')
  return methods
}

export function parseAnalysisMethodRef(raw: unknown, path = 'analysisMethod'): AnalysisMethodRef {
  const r = rec(raw, path)
  return { id: boundedText(r.id, `${path}.id`, 100), version: positiveVersion(r.version, `${path}.version`), title: boundedText(r.title, `${path}.title`, 200) }
}

function parseAnalysisGraphNode(raw: unknown, path: string): AnalysisGraphNode {
  const base = parseAnalysisCatalogNode(raw, path)
  const r = rec(raw, path)
  const evidenceIds = arr(r.evidenceIds, `${path}.evidenceIds`, (item, p) => boundedText(item, p, 200))
  if (evidenceIds.length > ANALYSIS_MAX_EVIDENCE) throw new ValidationError(`${path}.evidenceIds`, `at most ${ANALYSIS_MAX_EVIDENCE} ids`)
  if (new Set(evidenceIds).size !== evidenceIds.length) throw new ValidationError(`${path}.evidenceIds`, 'unique ids')
  return { ...base, status: oneOf(r.status, `${path}.status`, ANALYSIS_NODE_STATUSES), summary: optionalText(r.summary, `${path}.summary`, 2000), evidenceIds }
}

/** Strict: any deviation (version, status, ids, parent links, edges) rejects the whole message payload. The snapshot lists ALL catalog nodes. */
export function parseAnalysisGraph(raw: unknown, path = 'analysisGraph'): AnalysisGraph {
  const r = rec(raw, path)
  const methodVersion = positiveVersion(r.methodVersion, `${path}.methodVersion`)
  const nodes = arr(r.nodes, `${path}.nodes`, parseAnalysisGraphNode)
  const edges = arr(r.edges, `${path}.edges`, parseAnalysisEdge)
  checkAnalysisTopology(nodes, edges, path)
  return { methodId: boundedText(r.methodId, `${path}.methodId`, 100), methodVersion, title: boundedText(r.title, `${path}.title`, 200), nodes, edges }
}

/** Absent/null => null (legacy messages). */
export function parseAnalysisIssue(raw: unknown, path: string): AnalysisIssue | null {
  return nullable(raw, path, (value, p) => {
    const e = rec(value, p)
    return { code: str(e.code, `${p}.code`), message: str(e.message, `${p}.message`) }
  })
}

function parseMessage(raw: unknown, path: string): Message {
  const r = rec(raw, path)
  const message: Message = {
    id: str(r.id, `${path}.id`),
    role: oneOf(r.role, `${path}.role`, ['user', 'assistant'] as const),
    text: str(r.text, `${path}.text`),
    thinking: typeof r.thinking === 'string' ? r.thinking : '',
    timestamp: str(r.timestamp, `${path}.timestamp`),
  }
  // Legacy messages have no `images`; only attach the field when the service sent a non-empty list.
  const images = r.images === undefined || r.images === null ? [] : arr(r.images, `${path}.images`, parseMessageImage)
  if (images.length > 0) message.images = images
  // M4: additive fields. Advice belongs to completed ASSISTANT messages only.
  const advice = parseAdviceList(r.advice, `${path}.advice`)
  if (advice.length > 0 && message.role !== 'assistant') throw new ValidationError(`${path}.advice`, 'empty for a user message')
  message.advice = advice
  message.adviceIssue = parseAdviceIssue(r.adviceIssue, `${path}.adviceIssue`)
  // M5: additive. Only a USER message can carry explicitly sent research ids.
  const researchIds = parseResearchIds(r.researchIds, `${path}.researchIds`)
  if (researchIds.length > 0 && message.role !== 'user') throw new ValidationError(`${path}.researchIds`, 'empty for an assistant message')
  message.researchIds = researchIds
  // M6: additive. Only a USER message can carry the exact knowledge snapshots it was sent with.
  const knowledge = parseMessageKnowledge(r.knowledge, `${path}.knowledge`)
  if (knowledge.length > 0 && message.role !== 'user') throw new ValidationError(`${path}.knowledge`, 'empty for an assistant message')
  message.knowledge = knowledge
  // Library V1: additive. Only a USER message can carry the exact memory / skill snapshots it was sent with.
  const memories = parseMessageLibrary(r.memories, `${path}.memories`, 'memories')
  if (memories.length > 0 && message.role !== 'user') throw new ValidationError(`${path}.memories`, 'empty for an assistant message')
  message.memories = memories
  const skills = parseMessageLibrary(r.skills, `${path}.skills`, 'skills')
  if (skills.length > 0 && message.role !== 'user') throw new ValidationError(`${path}.skills`, 'empty for an assistant message')
  message.skills = skills
  message.roleProfile = r.roleProfile == null ? null : parseLibraryEntry(r.roleProfile, 'roles', `${path}.roleProfile`)
  message.basis = r.basis == null ? null : parseAnalysisBasis(r.basis, `${path}.basis`)
  if (message.roleProfile && message.role !== 'user') throw new ValidationError(path, 'roleProfile only on user messages')
  if (message.basis && message.role !== 'assistant') throw new ValidationError(path, 'basis only on assistant messages')
  // Analysis methods: additive. The fields are attached ONLY when present, so legacy messages keep their exact shape.
  const analysisMethod = r.analysisMethod == null ? null : parseAnalysisMethodRef(r.analysisMethod, `${path}.analysisMethod`)
  if (analysisMethod) {
    if (message.role !== 'user') throw new ValidationError(`${path}.analysisMethod`, 'only on user messages')
    message.analysisMethod = analysisMethod
  }
  const analysisGraph = r.analysisGraph == null ? null : parseAnalysisGraph(r.analysisGraph, `${path}.analysisGraph`)
  if (analysisGraph) {
    if (message.role !== 'assistant') throw new ValidationError(`${path}.analysisGraph`, 'only on assistant messages')
    message.analysisGraph = analysisGraph
  }
  const analysisIssue = parseAnalysisIssue(r.analysisIssue, `${path}.analysisIssue`)
  if (analysisIssue) {
    if (message.role !== 'assistant') throw new ValidationError(`${path}.analysisIssue`, 'only on assistant messages')
    message.analysisIssue = analysisIssue
  }
  // Workspace Next: additive provenance. Attached ONLY when present (older records keep their exact shape) and strict when present.
  if (r.execution != null) {
    if (message.role !== 'assistant') throw new ValidationError(`${path}.execution`, 'only on assistant messages')
    message.execution = parseExecution(r.execution, `${path}.execution`)
  }
  if (r.replyTo != null) {
    if (message.role !== 'assistant') throw new ValidationError(`${path}.replyTo`, 'only on assistant messages')
    message.replyTo = str(r.replyTo, `${path}.replyTo`)
  }
  if (r.rerunOf != null) {
    if (message.role !== 'user') throw new ValidationError(`${path}.rerunOf`, 'only on user messages')
    message.rerunOf = str(r.rerunOf, `${path}.rerunOf`)
  }
  if (r.feedback != null) {
    if (message.role !== 'assistant') throw new ValidationError(`${path}.feedback`, 'only on assistant messages')
    message.feedback = parseFeedback(r.feedback, `${path}.feedback`)
  }
  if (r.resultRef !== undefined) { const ref = rec(r.resultRef, `${path}.resultRef`); message.resultRef = { taskId: str(ref.taskId, `${path}.resultRef.taskId`), revision: positiveVersion(ref.revision, `${path}.resultRef.revision`) } }
  return message
}

function parseSummaryFields(r: Rec, path: string): ConversationSummary {
  return {
    id: str(r.id, `${path}.id`),
    title: str(r.title, `${path}.title`),
    selection: parseSelection(r.selection, `${path}.selection`),
    state: oneOf(r.state, `${path}.state`, ['idle', 'running'] as const),
    createdAt: str(r.createdAt, `${path}.createdAt`),
    updatedAt: str(r.updatedAt, `${path}.updatedAt`),
    lastError: nullable(r.lastError, `${path}.lastError`, (value, p) => {
      const e = rec(value, p)
      return { code: str(e.code, `${p}.code`), message: str(e.message, `${p}.message`) }
    }),
    // M2 fields: old payloads default to "no scope" / "never compacted".
    businessScope: nullable(r.businessScope, `${path}.businessScope`, parseBusinessScope),
    dataAccess: parseDataAccess(r.dataAccess, r.businessScope, path),
    compaction: parseCompaction(r.compaction, `${path}.compaction`),
    // Folders: additive; a legacy record has no folderId and is unfiled (null).
    folderId: r.folderId === undefined || r.folderId === null ? null : boundedText(r.folderId, `${path}.folderId`, 200),
    lastAnalysisMethod: r.lastAnalysisMethod === undefined ? undefined : r.lastAnalysisMethod === null ? null : parseAnalysisMethodRef(r.lastAnalysisMethod, `${path}.lastAnalysisMethod`),
    ...(r.taskId === undefined ? {} : { taskId: str(r.taskId, `${path}.taskId`) }),
    ...(r.lastEffectiveSelection === undefined ? {} : { lastEffectiveSelection: parseSelection(r.lastEffectiveSelection, `${path}.lastEffectiveSelection`) }),
  }
}

export function parseConversationSummary(raw: unknown, path = 'session'): ConversationSummary {
  return parseSummaryFields(rec(raw, path), path)
}

export function parseConversation(raw: unknown, path = 'session'): Conversation {
  const r = rec(raw, path)
  const evidence = r.evidence === undefined || r.evidence === null ? [] : arr(r.evidence, `${path}.evidence`, parseEvidenceRef)
  // M5: additive; legacy conversations have no `research`.
  const research = parseResearchList(r.research, `${path}.research`)
  // Usage: additive; a legacy conversation has none and the key stays omitted (never a fake zero). A present value is parsed strictly.
  const usage = r.usage === undefined || r.usage === null ? undefined : parseSessionUsage(r.usage, `${path}.usage`)
  // Skill-centric API §2 (additive): `undefined` stays undefined for an older host (unknown), `null` = no open task.
  const taskContext = r.taskContext === undefined ? undefined : nullable(r.taskContext, `${path}.taskContext`, parseTaskContext)
  return { ...parseSummaryFields(r, path), messages: arr(r.messages, `${path}.messages`, parseMessage), evidence, research, ...(usage ? { usage } : {}), ...(taskContext !== undefined ? { taskContext } : {}) }
}

export function parseSessionList(raw: unknown): ConversationSummary[] {
  return arr(rec(raw, 'sessions').sessions, 'sessions.sessions', parseConversationSummary)
}

export function parseTestResult(raw: unknown): TestResult {
  const r = rec(raw, 'test')
  if (r.ok !== true) throw new ValidationError('test.ok', 'true')
  return {
    ok: true,
    text: str(r.text, 'test.text'),
    elapsedMs: nonNegInt(r.elapsedMs, 'test.elapsedMs'),
    toolCallVerified: bool(r.toolCallVerified, 'test.toolCallVerified'),
  }
}

function parseRecommendation(raw: unknown, path: string): ModelRecommendation {
  const r = rec(raw, path)
  return {
    modelId: str(r.modelId, `${path}.modelId`),
    provider: oneOf(r.provider, `${path}.provider`, ['deepseek', 'anthropic', 'openai'] as const),
    contextWindow: nonNegInt(r.contextWindow, `${path}.contextWindow`),
    maxTokens: nonNegInt(r.maxTokens, `${path}.maxTokens`),
    catalogMaxOutput: nonNegInt(r.catalogMaxOutput, `${path}.catalogMaxOutput`),
    supportsImages: bool(r.supportsImages, `${path}.supportsImages`),
    source: str(r.source, `${path}.source`),
    sourceUrl: str(r.sourceUrl, `${path}.sourceUrl`),
    note: str(r.note, `${path}.note`),
  }
}

export function parseRecommendationEnvelope(raw: unknown): ModelRecommendation | null {
  return nullable(rec(raw, 'recommendation').recommendation, 'recommendation.recommendation', parseRecommendation)
}

export function parseDiscovery(raw: unknown): DiscoveryResult {
  const r = rec(raw, 'discovery')
  const models = arr(r.models, 'discovery.models', (item, path): DiscoveredModel => {
    const m = rec(item, path)
    const id = str(m.id, `${path}.id`)
    if (id.trim() === '') throw new ValidationError(`${path}.id`, 'non-empty string')
    return { id, name: str(m.name, `${path}.name`), recommendation: nullable(m.recommendation, `${path}.recommendation`, parseRecommendation) }
  })
  return { models, truncated: bool(r.truncated, 'discovery.truncated'), source: oneOf(r.source, 'discovery.source', ['channel-api'] as const) }
}

// ---------------------------------------------------------------- M2: business scope, compaction, evidence

export function parseBusinessScope(raw: unknown, path = 'businessScope'): BusinessScope {
  const r = rec(raw, path)
  return {
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`),
    marketId: str(r.marketId, `${path}.marketId`),
    asin: str(r.asin, `${path}.asin`),
    endDate: str(r.endDate, `${path}.endDate`),
    displayCurrency: oneOf(r.displayCurrency, `${path}.displayCurrency`, DISPLAY_CURRENCIES),
  }
}

/** Old payloads have no `compaction`: default to "never compacted". */
export function parseCompaction(raw: unknown, path = 'compaction'): CompactionInfo {
  if (raw === undefined || raw === null) return { count: 0, lastAt: null, tokensBefore: null }
  const r = rec(raw, path)
  return {
    count: nonNegInt(r.count, `${path}.count`),
    lastAt: strOrNull(r.lastAt, `${path}.lastAt`),
    tokensBefore: r.tokensBefore === undefined || r.tokensBefore === null ? null : nonNegInt(r.tokensBefore, `${path}.tokensBefore`),
  }
}

// ---------------------------------------------------------------- session usage (docs/agent/USAGE-CONTRACT.md, version 1)
// Strict and additive: an ABSENT `usage` is legacy (callers omit it, never a fake zero); a PRESENT one must match the contract. A null/absent
// number means "unknown" and stays null (nothing is guessed or derived); a present number must be finite and non-negative.

function usageNumber(value: unknown, path: string): number | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new ValidationError(path, 'finite non-negative number or null')
  return value
}

function usageRequiredNumber(value: unknown, path: string): number {
  const n = usageNumber(value, path)
  if (n === null) throw new ValidationError(path, 'finite non-negative number')
  return n
}

function usageCount(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new ValidationError(path, 'non-negative integer')
  return value
}

function usageRate(value: unknown, path: string): number | null {
  const n = usageNumber(value, path)
  if (n !== null && n > 1) throw new ValidationError(path, 'fraction between 0 and 1 or null')
  return n
}

export function parseUsageTotals(raw: unknown, path = 'usage.totals'): UsageTotals {
  const r = rec(raw, path)
  return {
    input: usageNumber(r.input, `${path}.input`),
    output: usageNumber(r.output, `${path}.output`),
    cacheRead: usageNumber(r.cacheRead, `${path}.cacheRead`),
    cacheWrite: usageNumber(r.cacheWrite, `${path}.cacheWrite`),
    total: usageNumber(r.total, `${path}.total`),
    cacheHitRate: usageRate(r.cacheHitRate, `${path}.cacheHitRate`),
    recordedCalls: usageCount(r.recordedCalls, `${path}.recordedCalls`),
    unavailableCalls: usageCount(r.unavailableCalls, `${path}.unavailableCalls`),
    coverage: oneOf(r.coverage, `${path}.coverage`, ['recorded'] as const),
  }
}

export function parseUsageContext(raw: unknown, path = 'usage.context'): UsageContext {
  const r = rec(raw, path)
  return {
    used: usageNumber(r.used, `${path}.used`),
    limit: usageRequiredNumber(r.limit, `${path}.limit`),
    remaining: usageNumber(r.remaining, `${path}.remaining`),
    reserve: usageRequiredNumber(r.reserve, `${path}.reserve`),
    available: usageNumber(r.available, `${path}.available`),
    basis: oneOf(r.basis, `${path}.basis`, ['sdk-estimate'] as const),
    modelId: str(r.modelId, `${path}.modelId`),
    channelId: str(r.channelId, `${path}.channelId`),
    measuredAt: str(r.measuredAt, `${path}.measuredAt`),
    ...(r.breakdown == null ? {} : { breakdown: parseContextBreakdown(r.breakdown, `${path}.breakdown`) }),
  }
}

export function parseSessionUsage(raw: unknown, path = 'usage'): SessionUsage {
  const r = rec(raw, path)
  if (r.version !== 1) throw new ValidationError(`${path}.version`, 'version 1')
  return {
    version: 1,
    cumulative: parseUsageTotals(r.cumulative, `${path}.cumulative`),
    lastTurn: nullable(r.lastTurn, `${path}.lastTurn`, parseUsageTotals),
    context: nullable(r.context, `${path}.context`, parseUsageContext),
  }
}

export function parseDataAccess(raw: unknown, scope: unknown, path = 'dataAccess'): 'none' | 'asin' | 'workspace' {
  const mode = raw === undefined ? (scope == null ? 'none' : 'asin') : oneOf(raw, path, ['none', 'asin', 'workspace'] as const)
  if ((mode === 'asin') !== (scope != null)) throw new ValidationError(path, 'access matches scope')
  return mode
}
export function parseEvidenceRef(raw: unknown, path = 'evidence'): EvidenceRef {
  const r = rec(raw, path)
  const producer = r.producer === undefined ? undefined : (() => { const p = rec(r.producer, `${path}.producer`); return { runId: str(p.runId, `${path}.producer.runId`), roleId: str(p.roleId, `${path}.producer.roleId`), roleVersion: assetPositive(p.roleVersion, `${path}.producer.roleVersion`) } })()
  if (r.kind === 'workbench') {
    if (r.scope !== null || r.link !== null || r.toolName !== 'workbench_query') throw new ValidationError(path, 'workbench evidence identity')
    const p = rec(r.projection, `${path}.projection`)
    const count = (value: unknown, key: string): number | null => {
      if (value === null) return null
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new ValidationError(key, 'nonnegative integer')
      return value
    }
    return { kind: 'workbench', id: str(r.id, `${path}.id`), toolName: 'workbench_query', operation: str(r.operation, `${path}.operation`), domain: str(r.domain, `${path}.domain`),
      ...(producer ? { producer } : {}),
      retrievedAt: str(r.retrievedAt, `${path}.retrievedAt`), scope: null, link: null, endpoint: str(r.endpoint, `${path}.endpoint`), query: rec(r.query, `${path}.query`),
      generatedAt: strOrNull(r.generatedAt, `${path}.generatedAt`), completeness: strOrNull(r.completeness, `${path}.completeness`), truncated: bool(r.truncated, `${path}.truncated`), source: strOrNull(r.source, `${path}.source`),
      projection: { truncatedPaths: strArr(p.truncatedPaths, `${path}.truncatedPaths`), returnedRows: count(p.returnedRows, 'returnedRows'), totalRows: count(p.totalRows, 'totalRows'), page: count(p.page, 'page'), pageSize: count(p.pageSize, 'pageSize'), partial: bool(p.partial, `${path}.partial`) } }
  }
  if (r.kind !== undefined && r.kind !== 'asin') throw new ValidationError(path, 'known evidence kind')
  const query: Record<string, string> = {}
  if (r.query !== undefined && r.query !== null) {
    for (const [key, value] of Object.entries(rec(r.query, `${path}.query`))) {
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') throw new ValidationError(`${path}.query.${key}`, 'string')
      query[key] = String(value)
    }
  }
  return {
    ...(producer ? { producer } : {}),
    id: str(r.id, `${path}.id`),
    toolName: str(r.toolName, `${path}.toolName`),
    retrievedAt: str(r.retrievedAt, `${path}.retrievedAt`),
    scope: parseBusinessScope(r.scope, `${path}.scope`),
    endpoint: str(r.endpoint, `${path}.endpoint`),
    query,
    generatedAt: strOrNull(r.generatedAt, `${path}.generatedAt`),
    completeness: strOrNull(r.completeness, `${path}.completeness`),
    truncated: bool(r.truncated, `${path}.truncated`),
    link: str(r.link, `${path}.link`),
  }
}

export function parseBusinessOptions(raw: unknown): BusinessOptions {
  const r = rec(raw, 'options')
  if (r.available !== true) throw new ValidationError('options.available', 'true')
  return {
    available: true,
    businessDate: str(r.businessDate, 'options.businessDate'),
    defaultEndDate: str(r.defaultEndDate, 'options.defaultEndDate'),
    timeZone: str(r.timeZone, 'options.timeZone'),
    currencies: strArr(r.currencies, 'options.currencies'),
    shops: arr(r.shops, 'options.shops', (item, path): BusinessShop => {
      const s = rec(item, path)
      return {
        sourceAccount: str(s.sourceAccount, `${path}.sourceAccount`),
        marketId: str(s.marketId, `${path}.marketId`),
        label: str(s.label, `${path}.label`),
        siteCode: strOrNull(s.siteCode, `${path}.siteCode`),
      }
    }),
  }
}

export function parseEvidenceDetail(raw: unknown): EvidenceDetail {
  const r = rec(raw, 'evidenceDetail')
  if (!('data' in r)) throw new ValidationError('evidenceDetail.data', 'present')
  return { reference: parseEvidenceRef(r.reference, 'evidenceDetail.reference'), data: r.data }
}

// ---------------------------------------------------------------- M5: stored competitor research (docs/agent/M5-SAVED-RESEARCH.md)

export function parseResearchOptions(raw: unknown): ResearchOptions {
  const r = rec(raw, 'researchOptions')
  const projects = arr(r.projects, 'researchOptions.projects', (item, path): ResearchProject => {
    const p = rec(item, path)
    const sites = arr(p.sites, `${path}.sites`, (entry, sitePath) => {
      const s = rec(entry, sitePath)
      return { siteCode: oneOf(s.siteCode, `${sitePath}.siteCode`, RESEARCH_SITE_CODES), label: str(s.label, `${sitePath}.label`) }
    })
    if (new Set(sites.map((site) => site.siteCode)).size !== sites.length) throw new ValidationError(`${path}.sites`, 'unique site codes')
    return { projectId: str(p.projectId, `${path}.projectId`), name: str(p.name, `${path}.name`), sites }
  })
  if (new Set(projects.map((project) => project.projectId)).size !== projects.length) throw new ValidationError('researchOptions.projects', 'unique project ids')
  return { businessDate: str(r.businessDate, 'researchOptions.businessDate'), timeZone: str(r.timeZone, 'researchOptions.timeZone'), projects }
}

export function parseResearchRef(raw: unknown, path = 'research'): ResearchRef {
  const r = rec(raw, path)
  const itemCount = nonNegInt(r.itemCount, `${path}.itemCount`)
  const availableCount = nonNegInt(r.availableCount, `${path}.availableCount`)
  if (availableCount > itemCount) throw new ValidationError(`${path}.availableCount`, 'not greater than itemCount')
  return {
    id: str(r.id, `${path}.id`),
    kind: oneOf(r.kind, `${path}.kind`, ['competitorSnapshot'] as const),
    projectId: str(r.projectId, `${path}.projectId`),
    projectName: str(r.projectName, `${path}.projectName`),
    siteCode: oneOf(r.siteCode, `${path}.siteCode`, RESEARCH_SITE_CODES),
    date: str(r.date, `${path}.date`),
    businessDate: str(r.businessDate, `${path}.businessDate`),
    retrievedAt: str(r.retrievedAt, `${path}.retrievedAt`),
    itemCount,
    availableCount,
    state: oneOf(r.state, `${path}.state`, RESEARCH_STATES),
    endpoint: oneOf(r.endpoint, `${path}.endpoint`, [RESEARCH_ENDPOINT] as const),
  }
}

/** Legacy conversations have no `research`: default to none. Reference ids must be unique. */
export function parseResearchList(raw: unknown, path: string): ResearchRef[] {
  if (raw === undefined || raw === null) return []
  const list = arr(raw, path, parseResearchRef)
  if (new Set(list.map((item) => item.id)).size !== list.length) throw new ValidationError(path, 'unique research ids')
  return list
}

/** Legacy messages have no `researchIds`: default to none. At most RESEARCH_MAX_SELECTED unique ids. */
export function parseResearchIds(raw: unknown, path: string): string[] {
  if (raw === undefined || raw === null) return []
  const ids = arr(raw, path, (value, p) => {
    const id = str(value, p)
    if (id === '') throw new ValidationError(p, 'non-empty string')
    return id
  })
  if (ids.length > RESEARCH_MAX_SELECTED) throw new ValidationError(path, `at most ${RESEARCH_MAX_SELECTED} ids`)
  if (new Set(ids).size !== ids.length) throw new ValidationError(path, 'unique ids')
  return ids
}

// ---------------------------------------------------------------- M6: knowledge wire parsing (docs/agent/M6-KNOWLEDGE.md)

const KNOWLEDGE_DATE = /^\d{4}-\d{2}-\d{2}$/

function knowledgeDate(value: unknown, path: string): string {
  const text = str(value, path)
  if (!KNOWLEDGE_DATE.test(text)) throw new ValidationError(path, 'YYYY-MM-DD')
  return text
}

export function parseKnowledgeScope(raw: unknown, path = 'scope'): KnowledgeScope {
  const r = rec(raw, path)
  return {
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`),
    marketId: str(r.marketId, `${path}.marketId`),
    asin: str(r.asin, `${path}.asin`),
    displayCurrency: oneOf(r.displayCurrency, `${path}.displayCurrency`, DISPLAY_CURRENCIES),
  }
}

/** Strict: an unknown kind/status, a bad version, a malformed date or a reversed interval rejects the whole payload. */
export function parseKnowledgeEntry(raw: unknown, path = 'knowledge'): KnowledgeEntry {
  const r = rec(raw, path)
  const version = int(r.version, `${path}.version`)
  if (version < 1) throw new ValidationError(`${path}.version`, 'positive integer')
  const id = str(r.id, `${path}.id`)
  if (id === '') throw new ValidationError(`${path}.id`, 'non-empty string')
  const validFrom = knowledgeDate(r.validFrom, `${path}.validFrom`)
  const validTo = knowledgeDate(r.validTo, `${path}.validTo`)
  if (validFrom > validTo) throw new ValidationError(`${path}.validTo`, 'not before validFrom')
  return {
    id,
    version,
    kind: oneOf(r.kind, `${path}.kind`, KNOWLEDGE_KINDS),
    title: str(r.title, `${path}.title`),
    content: str(r.content, `${path}.content`),
    source: str(r.source, `${path}.source`),
    scope: parseKnowledgeScope(r.scope, `${path}.scope`),
    validFrom,
    validTo,
    status: oneOf(r.status, `${path}.status`, KNOWLEDGE_STATUSES),
    createdAt: str(r.createdAt, `${path}.createdAt`),
    updatedAt: str(r.updatedAt, `${path}.updatedAt`),
    confirmedAt: strOrNull(r.confirmedAt, `${path}.confirmedAt`),
  }
}

/** Unique ids; at most KNOWLEDGE_MAX_ITEMS (the service never truncates implicitly, so more is a protocol error). */
export function parseKnowledgeList(raw: unknown): KnowledgeList {
  const r = rec(raw, 'knowledgeList')
  const asOf = knowledgeDate(r.asOf, 'knowledgeList.asOf')
  const items = arr(r.items, 'knowledgeList.items', parseKnowledgeEntry)
  if (items.length > KNOWLEDGE_MAX_ITEMS) throw new ValidationError('knowledgeList.items', `at most ${KNOWLEDGE_MAX_ITEMS} entries`)
  if (new Set(items.map((item) => item.id)).size !== items.length) throw new ValidationError('knowledgeList.items', 'unique ids')
  return { asOf, items }
}

/** Legacy messages have no `knowledge`: default to none. These are exact immutable snapshots, at most KNOWLEDGE_MAX_SELECTED, unique ids. */
export function parseMessageKnowledge(raw: unknown, path: string): KnowledgeEntry[] {
  if (raw === undefined || raw === null) return []
  const list = arr(raw, path, parseKnowledgeEntry)
  if (list.length > KNOWLEDGE_MAX_SELECTED) throw new ValidationError(path, `at most ${KNOWLEDGE_MAX_SELECTED} entries`)
  if (new Set(list.map((item) => item.id)).size !== list.length) throw new ValidationError(path, 'unique ids')
  return list
}

// ---------------------------------------------------------------- Library V1: memories and text-only skills (docs/agent/LIBRARY-V1-CONTRACT.md)

export function parseLibraryScope(raw: unknown, path = 'scope'): LibraryScope {
  const r = rec(raw, path)
  return {
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`),
    marketId: str(r.marketId, `${path}.marketId`),
    asin: str(r.asin, `${path}.asin`),
    displayCurrency: oneOf(r.displayCurrency, `${path}.displayCurrency`, DISPLAY_CURRENCIES),
  }
}

/**
 * Strict: an unknown status, a bad version, a MISSING scope key (null means "workspace-wide" and must be explicit), a skill that carries a
 * business scope, or a draft that carries an activation time rejects the whole payload.
 */
export function parseLibraryEntry(raw: unknown, collection: LibraryCollection, path = 'library'): LibraryEntry {
  const r = rec(raw, path)
  const version = int(r.version, `${path}.version`)
  if (version < 1) throw new ValidationError(`${path}.version`, 'positive integer')
  const id = str(r.id, `${path}.id`)
  if (id === '') throw new ValidationError(`${path}.id`, 'non-empty string')
  if (!('scope' in r)) throw new ValidationError(`${path}.scope`, 'object or null (present)')
  const scope = nullable(r.scope, `${path}.scope`, parseLibraryScope)
  if (collection !== 'memories' && scope !== null) throw new ValidationError(`${path}.scope`, 'null for a skill or role')
  const status = oneOf(r.status, `${path}.status`, LIBRARY_STATUSES)
  const activatedAt = strOrNull(r.activatedAt, `${path}.activatedAt`)
  if (status === 'draft' && activatedAt !== null) throw new ValidationError(`${path}.activatedAt`, 'null for a draft')
  const entry: LibraryEntry = {
    id,
    version,
    title: str(r.title, `${path}.title`),
    summary: str(r.summary, `${path}.summary`),
    content: str(r.content, `${path}.content`),
    source: str(r.source, `${path}.source`),
    scope,
    status,
    createdAt: str(r.createdAt, `${path}.createdAt`),
    updatedAt: str(r.updatedAt, `${path}.updatedAt`),
    activatedAt,
    ...(collection === 'roles' && r.agent !== undefined ? { agent: nullable(r.agent, `${path}.agent`, parseRoleAgent) } : {}),
  }
  if (collection === 'memories') {
    // Skill-centric API §4 (additive): attached only when the host sends them, so older records keep their exact shape. A missing purpose /
    // window is, by contract, an open-ended preference; views read it through `memoryPurpose()` instead of storing a guessed value.
    if (r.purpose !== undefined) entry.purpose = oneOf(r.purpose, `${path}.purpose`, MEMORY_PURPOSES)
    if (r.validFrom !== undefined) entry.validFrom = r.validFrom === null ? null : libraryDate(r.validFrom, `${path}.validFrom`)
    if (r.validTo !== undefined) entry.validTo = r.validTo === null ? null : libraryDate(r.validTo, `${path}.validTo`)
    const from = entry.validFrom ?? null, to = entry.validTo ?? null
    if ((from === null) !== (to === null)) throw new ValidationError(`${path}.validTo`, 'both validity ends or neither')
    if (from !== null && to !== null && from > to) throw new ValidationError(`${path}.validTo`, 'validFrom <= validTo')
    if (entry.purpose === 'goal' && from === null) throw new ValidationError(`${path}.validFrom`, 'a goal carries a validity window')
  }
  if (collection === 'skills' && r.convertedTo !== undefined && r.convertedTo !== null) {
    // Host record `{id, version, state:'pending'|'complete', releaseVersion?}` (agent/src/library.mjs); unknown extra keys are ignored.
    const c = rec(r.convertedTo, `${path}.convertedTo`)
    const state = c.state === 'pending' || c.state === 'complete' ? c.state : undefined
    entry.convertedTo = {
      id: str(c.id, `${path}.convertedTo.id`),
      ...(c.version === undefined ? {} : { version: positiveVersion(c.version, `${path}.convertedTo.version`) }),
      ...(state ? { state } : {}),
      ...(c.releaseVersion === undefined || c.releaseVersion === null ? {} : { releaseVersion: positiveVersion(c.releaseVersion, `${path}.convertedTo.releaseVersion`) }),
    }
  }
  return entry
}

function libraryDate(value: unknown, path: string): string {
  const text = str(value, path)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(Date.parse(text)) || new Date(text).toISOString().slice(0, 10) !== text) throw new ValidationError(path, 'YYYY-MM-DD')
  return text
}

/** Unique ids; at most LIBRARY_MAX_ITEMS (the service never truncates implicitly, so more is a protocol error). */
export function parseLibraryList(raw: unknown, collection: LibraryCollection): LibraryList {
  const r = rec(raw, 'libraryList')
  const items = arr(r.items, 'libraryList.items', (item, p) => parseLibraryEntry(item, collection, p))
  if (items.length > LIBRARY_MAX_ITEMS) throw new ValidationError('libraryList.items', `at most ${LIBRARY_MAX_ITEMS} entries`)
  if (new Set(items.map((item) => item.id)).size !== items.length) throw new ValidationError('libraryList.items', 'unique ids')
  return { items }
}

/** Legacy messages have no `memories` / `skills`: default to none. Exact immutable snapshots, at most LIBRARY_MAX_SELECTED[collection], unique ids. */
export function parseMessageLibrary(raw: unknown, path: string, collection: LibraryCollection): LibraryEntry[] {
  if (raw === undefined || raw === null) return []
  const list = arr(raw, path, (item, p) => parseLibraryEntry(item, collection, p))
  if (list.length > LIBRARY_MAX_SELECTED[collection]) throw new ValidationError(path, `at most ${LIBRARY_MAX_SELECTED[collection]} entries`)
  if (new Set(list.map((item) => item.id)).size !== list.length) throw new ValidationError(path, 'unique ids')
  return list
}

function parseResearchItem(raw: unknown, path: string): ResearchItem {
  const r = rec(raw, path)
  return {
    asin: str(r.asin, `${path}.asin`),
    enabled: bool(r.enabled, `${path}.enabled`),
    status: oneOf(r.status, `${path}.status`, RESEARCH_ITEM_STATUSES),
    dataDate: strOrNull(r.dataDate, `${path}.dataDate`),
    title: strOrNull(r.title, `${path}.title`),
    price: decOrNull(r.price, `${path}.price`),
    priceBasis: r.priceBasis === undefined || r.priceBasis === null ? null : oneOf(r.priceBasis, `${path}.priceBasis`, RESEARCH_PRICE_BASES),
    currency: strOrNull(r.currency, `${path}.currency`),
    coupon: strOrNull(r.coupon, `${path}.coupon`),
    subcategoryRanks: arr(r.subcategoryRanks, `${path}.subcategoryRanks`, (entry, rankPath) => {
      const k = rec(entry, rankPath)
      return { name: str(k.name, `${rankPath}.name`), code: strOrNull(k.code, `${rankPath}.code`), rank: intOrNull(k.rank, `${rankPath}.rank`) }
    }),
    providerId: strOrNull(r.providerId, `${path}.providerId`),
    sourceUpdatedAt: strOrNull(r.sourceUpdatedAt, `${path}.sourceUpdatedAt`),
    collectedAt: strOrNull(r.collectedAt, `${path}.collectedAt`),
  }
}

export function parseResearchData(raw: unknown, path = 'researchData'): ResearchData {
  const r = rec(raw, path)
  return {
    projectId: str(r.projectId, `${path}.projectId`),
    siteCode: str(r.siteCode, `${path}.siteCode`),
    date: str(r.date, `${path}.date`),
    businessDate: str(r.businessDate, `${path}.businessDate`),
    items: arr(r.items, `${path}.items`, parseResearchItem),
    notes: strArr(r.notes, `${path}.notes`),
  }
}

export function parseResearchDetail(raw: unknown): ResearchDetail {
  const r = rec(raw, 'researchDetail')
  return { reference: parseResearchRef(r.reference, 'researchDetail.reference'), data: parseResearchData(r.data, 'researchDetail.data') }
}

/** Strict NDJSON frame validation: an unknown or malformed frame is a visible protocol error, never silently skipped. */
export function parseStreamFrame(raw: unknown): StreamFrame {
  const r = rec(raw, 'frame')
  if (r.type === 'asset' || r.type === 'delegate') return parseAssetFrame(r)
  // Skill-centric API §3: host-recorded hint/read of one resource. The body never travels in the frame.
  if (r.type === 'knowledge') return { type: 'knowledge', phase: oneOf(r.phase, 'frame.phase', ['hint', 'read'] as const), source: parseResourceTrace(r.source, 'frame.source') }
  const type = oneOf(r.type, 'frame.type', ['start', 'delta', 'thinking', 'tool', 'retrieval', 'compaction', 'evidence', 'done', 'error', 'retry'] as const)
  switch (type) {
    case 'start': {
      const frame: Extract<StreamFrame, { type: 'start' }> = { type, sessionId: str(r.sessionId, 'frame.sessionId') }
      if (r.runId !== undefined) frame.runId = str(r.runId, 'frame.runId')
      if (r.startedAt !== undefined) frame.startedAt = str(r.startedAt, 'frame.startedAt')
      return frame
    }
    case 'delta':
      return { type, text: str(r.text, 'frame.text') }
    case 'thinking':
      return { type, text: str(r.text, 'frame.text') }
    case 'tool': {
      // `phase` stays required; the host timing fields are optional and strict when present.
      const frame: Extract<StreamFrame, { type: 'tool' }> = { type, name: str(r.name, 'frame.name'), phase: oneOf(r.phase, 'frame.phase', ['start', 'end'] as const) }
      if (r.callId !== undefined) frame.callId = str(r.callId, 'frame.callId')
      if (r.status !== undefined) frame.status = oneOf(r.status, 'frame.status', TOOL_TRACE_STATUSES)
      if (r.startedAt !== undefined) frame.startedAt = str(r.startedAt, 'frame.startedAt')
      if (r.endedAt !== undefined) frame.endedAt = r.endedAt === null ? null : str(r.endedAt, 'frame.endedAt')
      if (r.elapsedMs !== undefined) frame.elapsedMs = r.elapsedMs === null ? null : nonNegInt(r.elapsedMs, 'frame.elapsedMs')
      if (r.error !== undefined) frame.error = r.error === null ? null : str(r.error, 'frame.error')
      return frame
    }
    case 'retrieval':
      return { type, query: str(r.query, 'frame.query'), sources: arr(r.sources, 'frame.sources', parseKnowledgeSource) }
    case 'compaction': {
      const frame: Extract<StreamFrame, { type: 'compaction' }> = { type, phase: oneOf(r.phase, 'frame.phase', ['start', 'end', 'failed'] as const) }
      if (r.tokensBefore !== undefined && r.tokensBefore !== null) frame.tokensBefore = nonNegInt(r.tokensBefore, 'frame.tokensBefore')
      if (r.estimatedTokensAfter !== undefined && r.estimatedTokensAfter !== null) frame.estimatedTokensAfter = nonNegInt(r.estimatedTokensAfter, 'frame.estimatedTokensAfter')
      if (r.message !== undefined && r.message !== null) frame.message = str(r.message, 'frame.message')
      return frame
    }
    case 'evidence':
      return { type, reference: parseEvidenceRef(r.reference, 'frame.reference') }
    case 'done':
      return { type, session: parseConversation(r.session, 'frame.session') }
    case 'error':
      return { type, code: str(r.code, 'frame.code'), message: str(r.message, 'frame.message') }
    case 'retry': {
      // B1 additive frame (fixed contract: attempt 1|2, maxRetries exactly 2). Every field is required; anything else is a
      // protocol error, never silently accepted.
      if (r.attempt !== 1 && r.attempt !== 2) throw new ValidationError('frame.attempt', '1 or 2')
      const attempt: 1 | 2 = r.attempt
      if (r.maxRetries !== 2) throw new ValidationError('frame.maxRetries', '2')
      const maxRetries = 2
      return {
        type,
        attempt,
        maxRetries,
        delayMs: nonNegInt(r.delayMs, 'frame.delayMs'),
        reason: oneOf(r.reason, 'frame.reason', ['requestTimeout'] as const),
        message: str(r.message, 'frame.message'),
        rollbackTextChars: nonNegInt(r.rollbackTextChars, 'frame.rollbackTextChars'),
        rollbackThinkingChars: nonNegInt(r.rollbackThinkingChars, 'frame.rollbackThinkingChars'),
      }
    }
  }
}

// ---------------------------------------------------------------- NDJSON line splitting

/**
 * Incremental NDJSON line splitter. `push` accepts text of any chunking (a frame may be split across chunks, one chunk
 * may hold several frames) and returns only COMPLETE non-blank lines; `flush` returns the final buffered line, if any.
 */
export class NdjsonSplitter {
  private buffer = ''

  push(text: string): string[] {
    this.buffer += text
    const parts = this.buffer.split('\n')
    this.buffer = parts.pop() ?? ''
    return parts.map((line) => line.replace(/\r$/, '')).filter((line) => line.trim() !== '')
  }

  flush(): string[] {
    const rest = this.buffer.replace(/\r$/, '')
    this.buffer = ''
    return rest.trim() === '' ? [] : [rest]
  }
}

function decodeLine<T>(line: string, parse: (raw: unknown) => T): T {
  let raw: unknown
  try {
    raw = JSON.parse(line) as unknown
  } catch {
    throw new ApiError('invalid', 'Stream line is not valid JSON')
  }
  try {
    return parse(raw)
  } catch (caught) {
    throw new ApiError('invalid', caught instanceof Error ? caught.message : 'Invalid stream frame')
  }
}

/** Reads a byte stream to its end, calling `onFrame` per validated frame (`parse` validates one decoded line). Multi-byte characters split across chunks are safe. */
export async function readNdjson<T>(
  body: ReadableStream<Uint8Array>,
  parse: (raw: unknown) => T,
  onFrame: (frame: T) => void,
  signal: AbortSignal,
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8')
  const splitter = new NdjsonSplitter()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      for (const line of splitter.push(decoder.decode(value, { stream: true }))) {
        if (signal.aborted) return
        onFrame(decodeLine(line, parse))
      }
    }
    const tail = splitter.push(decoder.decode())
    for (const line of [...tail, ...splitter.flush()]) {
      if (signal.aborted) return
      onFrame(decodeLine(line, parse))
    }
  } catch (caught) {
    if (signal.aborted) throw new ApiError('aborted', 'Request aborted')
    if (caught instanceof ApiError) throw caught
    throw new ApiError('network', caught instanceof Error ? caught.message : 'The stream was interrupted')
  } finally {
    try {
      await reader.cancel()
    } catch {
      // The stream is already closed or errored; nothing left to release.
    }
  }
}

/** Chat stream: reads a byte stream to its end, calling `onFrame` per validated chat frame. */
export const readNdjsonFrames = (body: ReadableStream<Uint8Array>, onFrame: (frame: StreamFrame) => void, signal: AbortSignal): Promise<void> =>
  readNdjson(body, parseStreamFrame, onFrame, signal)

// ---------------------------------------------------------------- endpoints

const PREFIX = '/agent'
const TEST_TIMEOUT_MS = 120_000
const DISCOVER_TIMEOUT_MS = 60_000
const BUSINESS_TIMEOUT_MS = 30_000
// The service's own upstream GETs are fixed at 25 s; the browser waits slightly longer so it reports the service's answer, not its own timeout.
const RESEARCH_TIMEOUT_MS = 30_000
const RESEARCH_ATTACH_TIMEOUT_MS = 40_000
const KNOWLEDGE_TIMEOUT_MS = 30_000

export const fetchAgentSettings = (signal: AbortSignal): Promise<Settings> => getJson(`${PREFIX}/settings`, { signal }, parseSettings)

/** Never retried automatically. A 409 means the revision is stale: reload and ask the user to repeat. */
export const saveAgentSettings = (body: SettingsWrite, signal: AbortSignal): Promise<Settings> =>
  putJson(`${PREFIX}/settings`, { body, signal }, parseSettings)

/** Real, bounded model request against the SAVED configuration. */
export const testAgentSelection = (selection: Selection, signal: AbortSignal): Promise<TestResult> =>
  postJson(`${PREFIX}/test`, { body: { selection }, signal, timeoutMs: TEST_TIMEOUT_MS }, parseTestResult)

export const fetchAgentSessions = (signal: AbortSignal): Promise<ConversationSummary[]> => getJson(`${PREFIX}/sessions`, { signal }, parseSessionList)

/** `businessScope` is omitted for an ordinary conversation (null/undefined both mean "no scope"); `folderId` is sent only for a chosen folder (omitted = unfiled); no model call. */
export const createAgentSession = (selection: Selection | null, signal: AbortSignal, businessScope: BusinessScope | null = null, workspace = false, folderId: string | null = null): Promise<Conversation> => {
  const body: { selection?: Selection; businessScope?: BusinessScope; dataAccess?: 'workspace'; folderId?: string } = {}
  if (workspace) body.dataAccess = 'workspace'
  if (selection) body.selection = selection
  if (businessScope) body.businessScope = businessScope
  if (folderId) body.folderId = folderId
  return postJson(`${PREFIX}/sessions`, { body, signal }, (raw) => parseConversation(raw))
}

export const fetchAgentSession = (id: string, signal: AbortSignal): Promise<Conversation> =>
  getJson(`${PREFIX}/sessions/${encodeURIComponent(id)}`, { signal }, (raw) => parseConversation(raw))

export const updateAgentSessionSelection = (id: string, selection: Selection, signal: AbortSignal): Promise<Conversation> =>
  patchJson(`${PREFIX}/sessions/${encodeURIComponent(id)}`, { body: { selection }, signal }, (raw) => parseConversation(raw))

/** Uses its own controller at the call site: the cancelled message controller must not be reused for stop. */
export const stopAgentSession = (id: string, signal: AbortSignal): Promise<true> =>
  postJson(`${PREFIX}/sessions/${encodeURIComponent(id)}/stop`, { body: {}, signal }, (raw) => {
    if (rec(raw, 'stop').ok !== true) throw new ValidationError('stop.ok', 'true')
    return true as const
  })

// ---------------------------------------------------------------- Analysis methods (docs/agent/ANALYSIS-METHODS-CONTRACT.md)
// Reading the catalog is a local agent-service GET: no business request, no model call, no permission change.

const ANALYSIS_TIMEOUT_MS = 15_000

/** Explicit load only (opening the method selector). The backend is the single source of every method and branch. */
export const fetchAnalysisMethods = (signal: AbortSignal): Promise<AnalysisMethod[]> =>
  getJson(`${PREFIX}/analysis/methods`, { signal, timeoutMs: ANALYSIS_TIMEOUT_MS }, parseAnalysisMethods)

/**
 * Explicit model-list discovery for a (possibly unsaved) channel draft. Nothing is saved. A blank/missing key reuses the saved
 * key only when the service sees the same channel id, normalized base URL and protocol; otherwise it refuses.
 */
export const discoverAgentModels = (body: DiscoverRequest, signal: AbortSignal): Promise<DiscoveryResult> =>
  postJson(`${PREFIX}/models/discover`, { body, signal, timeoutMs: DISCOVER_TIMEOUT_MS }, parseDiscovery)

/** Local catalog lookup only (no external request). Call on an explicit action, never per keystroke. */
export const lookupAgentRecommendation = (modelId: string, protocol: Protocol, signal: AbortSignal): Promise<ModelRecommendation | null> =>
  getJson(`${PREFIX}/models/recommendation`, { query: { modelId, protocol }, signal, timeoutMs: 15_000 }, parseRecommendationEnvelope)

/** Explicit user action only (never on page open). 503 = business backend unavailable; no fabricated choices. */
export const fetchBusinessOptions = (signal: AbortSignal): Promise<BusinessOptions> =>
  getJson(`${PREFIX}/business/options`, { signal, timeoutMs: BUSINESS_TIMEOUT_MS }, parseBusinessOptions)

/** Set/change/clear (null) the scope. Allowed only while the conversation has NO messages; otherwise 409 `scopeLocked`. */
export const updateAgentSessionBusinessScope = (id: string, businessScope: BusinessScope | null, signal: AbortSignal): Promise<Conversation> =>
  patchJson(`${PREFIX}/sessions/${encodeURIComponent(id)}`, { body: { businessScope }, signal }, (raw) => parseConversation(raw))

export const enableAgentWorkspace = (id: string, signal: AbortSignal): Promise<Conversation> =>
  patchJson(`${PREFIX}/sessions/${encodeURIComponent(id)}`, { body: { dataAccess: 'workspace', confirmWorkspaceAccess: true }, signal }, raw => parseConversation(raw))

/** Reads this conversation's SAVED evidence copy: no business refetch, no model call. */
export const fetchAgentEvidence = (sessionId: string, evidenceId: string, signal: AbortSignal): Promise<EvidenceDetail> =>
  getJson(`${PREFIX}/sessions/${encodeURIComponent(sessionId)}/evidence/${encodeURIComponent(evidenceId)}`, { signal, timeoutMs: BUSINESS_TIMEOUT_MS }, parseEvidenceDetail)

/** M5: explicit click only (never on page/session open). Derived by the service from the existing operations options; 503 = unavailable, no fabricated choices. */
export const fetchResearchOptions = (signal: AbortSignal): Promise<ResearchOptions> =>
  getJson(`${PREFIX}/research/options`, { signal, timeoutMs: RESEARCH_TIMEOUT_MS }, parseResearchOptions)

/**
 * M5: explicit Attach action. The service reads the EXISTING stored snapshot (GET-only upstream, no collection, no model call) and
 * saves it in this private conversation; the answer is the full conversation with the updated `research` list. Never retried.
 */
export const attachAgentResearch = (sessionId: string, request: ResearchRequest, signal: AbortSignal): Promise<Conversation> =>
  postJson(`${PREFIX}/sessions/${encodeURIComponent(sessionId)}/research`, { body: request, signal, timeoutMs: RESEARCH_ATTACH_TIMEOUT_MS }, (raw) => parseConversation(raw))

/** M5: reads this conversation's SAVED research copy: no backend re-read, no model call. */
export const fetchAgentResearch = (sessionId: string, researchId: string, signal: AbortSignal): Promise<ResearchDetail> =>
  getJson(`${PREFIX}/sessions/${encodeURIComponent(sessionId)}/research/${encodeURIComponent(researchId)}`, { signal, timeoutMs: RESEARCH_TIMEOUT_MS }, parseResearchDetail)

// ---------------------------------------------------------------- M6: manually maintained goals/constraints (docs/agent/M6-KNOWLEDGE.md)
// Maintenance never calls a model. Every mutation is explicit and never retried: after an abort/timeout the outcome is unknown and
// only an explicit list reload reconciles it.

const knowledgeBase = (sessionId: string): string => `${PREFIX}/sessions/${encodeURIComponent(sessionId)}/knowledge`

/** Explicit load only. Latest version of every item of the session's exact identity (including draft/retired/out-of-period ones). */
export const fetchAgentKnowledge = (sessionId: string, signal: AbortSignal): Promise<KnowledgeList> =>
  getJson(knowledgeBase(sessionId), { signal, timeoutMs: KNOWLEDGE_TIMEOUT_MS }, parseKnowledgeList)

/** Creates a DRAFT only: neither confirms nor sends anything to a model. The identity comes from the session, never from the body. */
export const createAgentKnowledge = (sessionId: string, body: KnowledgeWrite, signal: AbortSignal): Promise<KnowledgeEntry> =>
  postJson(knowledgeBase(sessionId), { body, signal, timeoutMs: KNOWLEDGE_TIMEOUT_MS }, (raw) => parseKnowledgeEntry(raw))

/** Writes the NEXT version (a draft) of the entry whose current version is `version`; 409 knowledgeVersionConflict when stale. */
export const updateAgentKnowledge = (sessionId: string, knowledgeId: string, version: number, body: KnowledgeWrite, signal: AbortSignal): Promise<KnowledgeEntry> =>
  putJson(`${knowledgeBase(sessionId)}/${encodeURIComponent(knowledgeId)}`, { body: { ...body, version }, signal, timeoutMs: KNOWLEDGE_TIMEOUT_MS }, (raw) => parseKnowledgeEntry(raw))

/** Explicit confirmation of the current DRAFT version; 409 knowledgeConflict on a same kind+title overlap, knowledgeVersionConflict when stale. */
export const confirmAgentKnowledge = (sessionId: string, knowledgeId: string, version: number, signal: AbortSignal): Promise<KnowledgeEntry> =>
  postJson(`${knowledgeBase(sessionId)}/${encodeURIComponent(knowledgeId)}/confirm`, { body: { version }, signal, timeoutMs: KNOWLEDGE_TIMEOUT_MS }, (raw) => parseKnowledgeEntry(raw))

/** Explicit retirement of the current draft/confirmed version (there is no hard delete). */
export const retireAgentKnowledge = (sessionId: string, knowledgeId: string, version: number, signal: AbortSignal): Promise<KnowledgeEntry> =>
  postJson(`${knowledgeBase(sessionId)}/${encodeURIComponent(knowledgeId)}/retire`, { body: { version }, signal, timeoutMs: KNOWLEDGE_TIMEOUT_MS }, (raw) => parseKnowledgeEntry(raw))

// ---------------------------------------------------------------- Library V1 endpoints (docs/agent/LIBRARY-V1-CONTRACT.md)
// Management never calls a model or a business API. Every mutation is explicit, single-flight at the call site and never retried.

const LIBRARY_TIMEOUT_MS = 30_000
const libraryBase = (collection: LibraryCollection): string => `${PREFIX}/library/${collection}`

/** Where a new entry is bound. Skills are always workspace-wide; a business memory names the EXISTING session the host derives the exact scope from. */
export type LibraryCreateTarget = { scopeMode: 'workspace' } | { scopeMode: 'business'; sessionId: string }

/** Explicit load only (the list carries full content). Latest version of every entry, all scopes and statuses. */
export const fetchAgentLibrary = (collection: LibraryCollection, signal: AbortSignal): Promise<LibraryList> =>
  getJson(libraryBase(collection), { signal, timeoutMs: LIBRARY_TIMEOUT_MS }, (raw) => parseLibraryList(raw, collection))

/** Creates a DRAFT (version 1); neither activates nor selects anything. A skill can only be workspace-wide. */
export function createAgentLibrary(collection: LibraryCollection, body: LibraryWrite, target: LibraryCreateTarget, signal: AbortSignal): Promise<LibraryEntry> {
  if (collection !== 'memories' && target.scopeMode !== 'workspace') return Promise.reject(new ApiError('invalid', 'A skill or role is always workspace-wide'))
  const mode: LibraryScopeMode = target.scopeMode
  const payload = target.scopeMode === 'business' ? { ...body, scopeMode: mode, sessionId: target.sessionId } : { ...body, scopeMode: mode }
  return postJson(libraryBase(collection), { body: payload, signal, timeoutMs: LIBRARY_TIMEOUT_MS }, (raw) => parseLibraryEntry(raw, collection))
}

/** Writes the NEXT version (a draft, scope unchanged) of the entry whose current version is `version`; 409 libraryVersionConflict when stale. */
export const updateAgentLibrary = (collection: LibraryCollection, id: string, version: number, body: LibraryWrite, signal: AbortSignal): Promise<LibraryEntry> =>
  putJson(`${libraryBase(collection)}/${encodeURIComponent(id)}`, { body: { ...body, version }, signal, timeoutMs: LIBRARY_TIMEOUT_MS }, (raw) => parseLibraryEntry(raw, collection))

/** Memory "Confirm" / skill "Enable": the current DRAFT version becomes the next active version. Does not select it. */
export const activateAgentLibrary = (collection: LibraryCollection, id: string, version: number, signal: AbortSignal): Promise<LibraryEntry> =>
  postJson(`${libraryBase(collection)}/${encodeURIComponent(id)}/activate`, { body: { version }, signal, timeoutMs: LIBRARY_TIMEOUT_MS }, (raw) => parseLibraryEntry(raw, collection))

/** Memory "Invalidate" / skill "Disable": the current draft/active version becomes the next retired version. There is no hard delete. */
/** Skill-centric API §4: read-only version history of one memory (oldest first, as stored). Never restores or activates anything. */
export const fetchMemoryHistory = (id: string, signal: AbortSignal): Promise<LibraryEntry[]> =>
  getJson(`${libraryBase('memories')}/${encodeURIComponent(id)}/history`, { signal, timeoutMs: LIBRARY_TIMEOUT_MS }, (raw) => {
    const items = arr(rec(raw, 'history').items, 'history.items', (item, p) => parseLibraryEntry(item, 'memories', p))
    if (items.some((item) => item.id !== id)) throw new ValidationError('history.items', 'entries of the requested memory only')
    return items
  })

export const retireAgentLibrary = (collection: LibraryCollection, id: string, version: number, signal: AbortSignal): Promise<LibraryEntry> =>
  postJson(`${libraryBase(collection)}/${encodeURIComponent(id)}/retire`, { body: { version }, signal, timeoutMs: LIBRARY_TIMEOUT_MS }, (raw) => parseLibraryEntry(raw, collection))

async function problemOf(response: Response): Promise<ApiError> {
  let body: unknown = null
  try {
    body = (await response.json()) as unknown
  } catch {
    body = null
  }
  const record = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const title = typeof record.title === 'string' ? record.title : null
  const detail = typeof record.detail === 'string' ? record.detail : null
  const kind = response.status === 501 || response.status === 503 ? 'unavailable' : 'http'
  // A stream refused because the shared login ended: the gate routes to /login; the run never started, nothing is retried.
  if (reportUnauthorized(response.status, body)) return new ApiError(kind, `HTTP ${response.status}`, response.status, title, LOGIN_REQUIRED, detail)
  return new ApiError(kind, `HTTP ${response.status}`, response.status, title, title, detail)
}

/**
 * POST a message and consume the NDJSON response. Closing the stream (abort) cancels the server run. Frames are
 * delivered in order; the promise resolves when the stream ends cleanly. No automatic retry.
 */
export async function streamAgentMessage(
  sessionId: string,
  text: string,
  signal: AbortSignal,
  onFrame: (frame: StreamFrame) => void,
  images: readonly MessageImage[] = [],
  researchIds: readonly string[] = [],
  knowledgeRefs: readonly KnowledgeSelection[] = [],
  memoryRefs: readonly LibraryRef[] = [],
  skillRefs: readonly LibraryRef[] = [],
  roleRef: LibraryRef | null = null,
  analysisMethodId: string | null = null,
  analysisMethodVersion: number | null = null,
  runtime?: AssetRuntimeOptions,
  rerunOf: string | null = null,
): Promise<void> {
  return streamAgentRequest(`${PREFIX}/sessions/${encodeURIComponent(sessionId)}/messages`, {
    ...(rerunOf ? { rerunOf } : {}),
    text,
    ...(images.length ? { images } : {}),
    ...(researchIds.length ? { researchIds } : {}),
    ...(knowledgeRefs.length ? { knowledgeRefs: knowledgeRefs.map(({ id, version }) => ({ id, version })) } : {}),
    ...(memoryRefs.length ? { memoryRefs: memoryRefs.map(({ id, version }) => ({ id, version })) } : {}),
    ...(skillRefs.length ? { skillRefs: skillRefs.map(({ id, version }) => ({ id, version })) } : {}),
    ...(roleRef ? { roleRef: { id: roleRef.id, version: roleRef.version } } : {}),
    ...(analysisMethodId ? { analysisMethodId, ...(analysisMethodVersion !== null ? { analysisMethodVersion } : {}) } : {}),
    ...(runtime ? { runtime } : {}),
  }, signal, onFrame)
}

/** Same authenticated, strictly parsed stream transport for normal turns and explicitly confirmed child calls. */
export async function streamAgentRequest(path: string, body: unknown, signal: AbortSignal, onFrame: (frame: StreamFrame) => void): Promise<void> {
  let response: Response
  try {
    response = await fetch(buildUrl(path), { method: 'POST', headers: { Accept: 'application/x-ndjson', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal, credentials: 'same-origin' })
  } catch (caught) {
    if (signal.aborted) throw new ApiError('aborted', 'Request aborted')
    throw new ApiError('network', caught instanceof Error ? caught.message : 'Network error')
  }
  if (!response.ok) throw await problemOf(response)
  const contentType = response.headers.get('Content-Type') ?? ''
  if (response.body === null || !contentType.toLowerCase().includes('ndjson')) {
    // e.g. the dev server answered with index.html because the /api/agent proxy is not running.
    await response.body?.cancel().catch(() => undefined)
    throw new ApiError('invalid', 'The response is not an NDJSON stream', response.status)
  }
  await readNdjsonFrames(response.body, onFrame, signal)
}

// Authoring V1: explicit-only management, no discovery or MCP execution.
function parseRef(raw: unknown, path: string): LibraryRef {
  const r = rec(raw, path), version = int(r.version, `${path}.version`)
  if (version < 1) throw new ValidationError(path, 'positive version')
  return { id: str(r.id, `${path}.id`), version }
}
export function parseAnalysisBasis(raw: unknown, path = 'basis'): AnalysisBasis {
  const r = rec(raw, path)
  if (r.mcpUsed !== false) throw new ValidationError(path, 'MCP not used in this version')
  return { requestMessageId: str(r.requestMessageId, `${path}.requestMessageId`), ...(r.taskId === undefined ? {} : { taskId: str(r.taskId, `${path}.taskId`) }), ...(r.dataAccess === undefined ? {} : { dataAccess: parseDataAccess(r.dataAccess, r.scope, path) }), scope: nullable(r.scope, `${path}.scope`, parseBusinessScope), role: nullable(r.role, `${path}.role`, parseRef),
    knowledgeRefs: arr(r.knowledgeRefs, `${path}.knowledgeRefs`, parseRef), memoryRefs: arr(r.memoryRefs, `${path}.memoryRefs`, parseRef), skillRefs: arr(r.skillRefs, `${path}.skillRefs`, parseRef),
    researchIds: strArr(r.researchIds, `${path}.researchIds`), tools: strArr(r.tools, `${path}.tools`), evidenceIds: strArr(r.evidenceIds, `${path}.evidenceIds`), status: oneOf(r.status, `${path}.status`, ['complete', 'incomplete'] as const), mcpUsed: false }
}
export function parseRoleHistory(raw: unknown, id: string): LibraryList {
  const r = rec(raw, 'history'), items = arr(r.items, 'history.items', (v, p) => parseLibraryEntry(v, 'roles', p))
  if (!items.length || items.some((item, i) => item.id !== id || (i > 0 && item.version <= items[i - 1]!.version))) throw new ValidationError('history', 'same role with ascending versions')
  return { items }
}
export const fetchRoleHistory = (id: string, signal: AbortSignal): Promise<LibraryList> => getJson(`${PREFIX}/library/roles/${encodeURIComponent(id)}/history`, { signal }, raw => parseRoleHistory(raw, id))
export const restoreRole = (id: string, version: number, fromVersion: number, signal: AbortSignal): Promise<LibraryEntry> => postJson(`${PREFIX}/library/roles/${encodeURIComponent(id)}/restore`, { signal, body: { version, fromVersion } }, raw => parseLibraryEntry(raw, 'roles'))
function exactKeys(r: Rec, names: string[], path: string): void {
  if (Object.keys(r).some(k => !names.includes(k)) || names.some(k => !(k in r))) throw new ValidationError(path, 'exact response fields')
}
function boundedString(raw: unknown, max: number, path: string, empty = false): string {
  const value = str(raw, path)
  if ((!empty && !value.trim()) || value.length > max) throw new ValidationError(path, `text within ${max} characters`)
  return value
}
export function parseAuthoringResult(raw: unknown, target: AuthoringTarget): AuthoringResult {
  const r = rec(raw, 'authoring'); exactKeys(r, ['reply', 'candidate'], 'authoring')
  const reply = boundedString(r.reply, 4000, 'authoring.reply')
  if (r.candidate === null) return { reply, candidate: null }
  const c = rec(r.candidate, 'candidate'); exactKeys(c, ['title', 'summary', 'content', 'source'], 'candidate')
  return { reply, candidate: { title: boundedString(c.title, 100, 'candidate.title'), summary: boundedString(c.summary, 300, 'candidate.summary', true), content: boundedString(c.content, target === 'knowledge' ? 2000 : 8000, 'candidate.content'), source: boundedString(c.source, 300, 'candidate.source') } }
}
export const generateAgentDraft = (body: { target: AuthoringTarget; selection: Selection; messages: AuthoringMessage[]; context: string; confirmed: true }, signal: AbortSignal): Promise<AuthoringResult> =>
  postJson(`${PREFIX}/authoring/generate`, { signal, body, timeoutMs: 65000 }, raw => parseAuthoringResult(raw, body.target))
export function parseMcpConnection(raw: unknown, path = 'mcp'): McpConnection {
  const r = rec(raw, path)
  exactKeys(r, ['id','version','name','endpoint','transport','authMode','hasToken','timeoutMs','tools','status','createdAt','updatedAt'], path)
  const version = int(r.version, `${path}.version`), timeoutMs = int(r.timeoutMs, `${path}.timeoutMs`)
  if (version < 1 || timeoutMs < 1000 || timeoutMs > 60000 || r.status !== 'reserved') throw new ValidationError(path, 'reserved connection with valid limits')
  const tools = arr(r.tools, `${path}.tools`, (v,p) => {
    const x = rec(v,p); exactKeys(x,['name','roleIds','access','paid','approvalRequired'],p)
    if (x.approvalRequired !== true) throw new ValidationError(p, 'approval required')
    return { name: str(x.name,`${p}.name`), roleIds: strArr(x.roleIds,`${p}.roleIds`), access: oneOf(x.access,`${p}.access`,['read','write'] as const), paid: bool(x.paid,`${p}.paid`), approvalRequired: true as const }
  })
  if (tools.length > 30) throw new ValidationError(path, 'at most 30 tools')
  return { id: str(r.id,`${path}.id`), version, name: str(r.name,`${path}.name`), endpoint: str(r.endpoint,`${path}.endpoint`), transport: oneOf(r.transport,`${path}.transport`,['streamable-http'] as const), authMode: oneOf(r.authMode,`${path}.authMode`,['none','bearer'] as const), hasToken: bool(r.hasToken,`${path}.hasToken`), timeoutMs, tools, status:'reserved', createdAt:str(r.createdAt,`${path}.createdAt`), updatedAt:str(r.updatedAt,`${path}.updatedAt`) }
}
export function parseMcpList(raw: unknown): McpList {
  const r=rec(raw,'mcpList'); exactKeys(r,['items','runtimeEnabled'],'mcpList')
  if(r.runtimeEnabled !== false) throw new ValidationError('mcpList','runtime disabled')
  const items=arr(r.items,'mcpList.items',parseMcpConnection)
  if(items.length>20 || new Set(items.map(x=>x.id)).size!==items.length) throw new ValidationError('mcpList','at most20 unique connections')
  return {items,runtimeEnabled:false}
}
export const fetchMcpConnections = (signal: AbortSignal): Promise<McpList> => getJson(`${PREFIX}/mcp/connections`, {signal}, parseMcpList)
export const saveMcpConnection = (body: McpWrite, signal: AbortSignal, edit?: {id:string;version:number}): Promise<McpConnection> => edit
  ? putJson(`${PREFIX}/mcp/connections/${encodeURIComponent(edit.id)}`, {signal,body:{...body,version:edit.version}}, parseMcpConnection)
  : postJson(`${PREFIX}/mcp/connections`, {signal,body}, parseMcpConnection)

// ---------------------------------------------------------------- Analysis method management (saved, versioned definitions)
// Reading is a local agent-service GET. Every write carries `confirmed: true` and is a separate explicit user action; the model never writes.

const METHOD_TIMEOUT_MS = 20_000
const METHOD_MAX_NODES = 64
const METHOD_MAX_EDGES = 128

function parseCandidateNode(raw: unknown, path: string): AnalysisCatalogNode {
  const node = parseAnalysisCatalogNode(raw, path)
  if (node.title.length > 140) throw new ValidationError(`${path}.title`, '1..140 characters')
  return node
}

/** The contract's Candidate: title <=100, description <=1000, instructions <=12000, 1..64 nodes, 0..128 edges, valid topology. */
export function parseMethodCandidate(raw: unknown, path = 'candidate'): MethodCandidate {
  const r = rec(raw, path)
  const nodes = arr(r.nodes, `${path}.nodes`, parseCandidateNode)
  const edges = arr(r.edges, `${path}.edges`, parseAnalysisEdge)
  checkAnalysisTopology(nodes, edges, path)
  if (nodes.length > METHOD_MAX_NODES) throw new ValidationError(`${path}.nodes`, `1..${METHOD_MAX_NODES} nodes`)
  if (edges.length > METHOD_MAX_EDGES) throw new ValidationError(`${path}.edges`, `at most ${METHOD_MAX_EDGES} edges`)
  return {
    title: boundedText(r.title, `${path}.title`, 100),
    description: optionalText(r.description, `${path}.description`, 1000),
    instructions: optionalText(r.instructions, `${path}.instructions`, 12000),
    nodes,
    edges,
  }
}

export function parseMethodDefinition(raw: unknown, path = 'method'): MethodDefinition {
  const r = rec(raw, path)
  return {
    ...parseMethodCandidate(raw, path),
    id: boundedText(r.id, `${path}.id`, 100),
    version: positiveVersion(r.version, `${path}.version`),
    origin: oneOf(r.origin, `${path}.origin`, ['builtin', 'custom'] as const),
    updatedAt: strOrNull(r.updatedAt, `${path}.updatedAt`),
  }
}

const parseMethodEnvelope = (raw: unknown): MethodDefinition => parseMethodDefinition(rec(raw, 'method').method, 'method.method')

export function parseMethodHistory(raw: unknown): MethodDefinition[] {
  const versions = arr(rec(raw, 'history').versions, 'history.versions', parseMethodDefinition)
  if (versions.length === 0) throw new ValidationError('history.versions', 'at least one version')
  if (versions.some((item) => item.id !== versions[0]!.id)) throw new ValidationError('history.versions', 'versions of one method')
  if (versions.some((item, index) => index > 0 && item.version >= versions[index - 1]!.version)) throw new ValidationError('history.versions', 'newest first, unique versions')
  return versions
}

export const fetchAnalysisMethod = (id: string, signal: AbortSignal): Promise<MethodDefinition> =>
  getJson(`${PREFIX}/analysis/methods/${encodeURIComponent(id)}`, { signal, timeoutMs: METHOD_TIMEOUT_MS }, parseMethodEnvelope)

export const fetchAnalysisMethodHistory = (id: string, signal: AbortSignal): Promise<MethodDefinition[]> =>
  getJson(`${PREFIX}/analysis/methods/${encodeURIComponent(id)}/history`, { signal, timeoutMs: METHOD_TIMEOUT_MS }, parseMethodHistory)

/** Explicit "save as new method" (version 1, origin custom). Never retried: after an abort/timeout the outcome is unknown until the catalog is reloaded. */
export const createAnalysisMethod = (candidate: MethodCandidate, signal: AbortSignal): Promise<MethodDefinition> =>
  postJson(`${PREFIX}/analysis/methods`, { body: { confirmed: true, candidate }, signal, timeoutMs: METHOD_TIMEOUT_MS }, parseMethodEnvelope)

/** Explicit save of the NEXT version over `baseVersion`; 409 staleRevision = the method changed meanwhile (nothing was written). */
export const saveAnalysisMethod = (id: string, baseVersion: number, candidate: MethodCandidate, signal: AbortSignal): Promise<MethodDefinition> =>
  putJson(`${PREFIX}/analysis/methods/${encodeURIComponent(id)}`, { body: { confirmed: true, baseVersion, candidate }, signal, timeoutMs: METHOD_TIMEOUT_MS }, parseMethodEnvelope)

/** Strict frame validation of the authoring stream: an unknown or malformed frame is a protocol error, never a candidate. */
export function parseMethodAuthoringFrame(raw: unknown): MethodAuthoringFrame {
  const r = rec(raw, 'frame')
  const type = oneOf(r.type, 'frame.type', ['start', 'delta', 'done', 'error'] as const)
  switch (type) {
    case 'start':
      return { type }
    case 'delta':
      return { type, text: str(r.text, 'frame.text') }
    case 'done': {
      const reply = str(r.reply, 'frame.reply')
      if (reply.length > 4000) throw new ValidationError('frame.reply', 'at most 4000 characters')
      return {
        type,
        reply,
        candidate: r.candidate === null || r.candidate === undefined ? null : parseMethodCandidate(r.candidate, 'frame.candidate'),
        methodId: r.methodId === null || r.methodId === undefined ? null : boundedText(r.methodId, 'frame.methodId', 100),
        baseVersion: r.baseVersion === null || r.baseVersion === undefined ? null : positiveVersion(r.baseVersion, 'frame.baseVersion'),
      }
    }
    case 'error':
      return { type, code: str(r.code, 'frame.code'), message: str(r.message, 'frame.message') }
  }
}

/**
 * Explicit, potentially paid model generation (separate from saving). Streams raw text then ONE validated terminal frame; the caller must
 * treat a stream that ends without `done` as NOT a candidate. Aborting closes the stream and cancels the server call. Never retried.
 */
export async function streamMethodAuthoring(request: MethodAuthoringRequest, signal: AbortSignal, onFrame: (frame: MethodAuthoringFrame) => void): Promise<void> {
  let response: Response
  try {
    response = await fetch(buildUrl(`${PREFIX}/analysis/authoring`), {
      method: 'POST',
      headers: { Accept: 'application/x-ndjson', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        confirmed: true,
        selection: request.selection,
        methodId: request.methodId,
        baseVersion: request.baseVersion,
        draft: request.draft,
        messages: request.messages,
        ...(request.focusNodeId !== undefined ? { focusNodeId: request.focusNodeId } : {}),
        ...(request.priorCandidate !== undefined ? { priorCandidate: request.priorCandidate } : {}),
      }),
      signal,
      credentials: 'same-origin',
    })
  } catch (caught) {
    if (signal.aborted) throw new ApiError('aborted', 'Request aborted')
    throw new ApiError('network', caught instanceof Error ? caught.message : 'Network error')
  }
  if (!response.ok) throw await problemOf(response)
  const contentType = response.headers.get('Content-Type') ?? ''
  if (response.body === null || !contentType.toLowerCase().includes('ndjson')) {
    await response.body?.cancel().catch(() => undefined)
    throw new ApiError('invalid', 'The response is not an NDJSON stream', response.status)
  }
  await readNdjson(response.body, parseMethodAuthoringFrame, onFrame, signal)
}

// ---------------------------------------------------------------- Conversation folders + manual session metadata (never a model call)

export function parseFolder(raw: unknown, path = 'folder'): Folder {
  const r = rec(raw, path)
  return { id: boundedText(r.id, `${path}.id`, 200), name: boundedText(r.name, `${path}.name`, 60), createdAt: str(r.createdAt, `${path}.createdAt`), updatedAt: str(r.updatedAt, `${path}.updatedAt`) }
}
export const parseFolderList = (raw: unknown): Folder[] => arr(rec(raw, 'folders').folders, 'folders.folders', parseFolder)
const parseFolderEnvelope = (raw: unknown): Folder => parseFolder(rec(raw, 'folder').folder, 'folder.folder')

export const fetchAgentFolders = (signal: AbortSignal): Promise<Folder[]> => getJson(`${PREFIX}/folders`, { signal }, parseFolderList)
export const createAgentFolder = (name: string, signal: AbortSignal): Promise<Folder> => postJson(`${PREFIX}/folders`, { body: { name }, signal }, parseFolderEnvelope)
export const renameAgentFolder = (id: string, name: string, signal: AbortSignal): Promise<Folder> =>
  putJson(`${PREFIX}/folders/${encodeURIComponent(id)}`, { body: { name }, signal }, parseFolderEnvelope)

/** Manual rename and/or move (`folderId: null` = back to unfiled). A dedicated metadata call: no model selection, no scope, no model call. */
export interface SessionMetadataPatch {
  title?: string
  folderId?: string | null
}
export const updateAgentSessionMetadata = (id: string, patch: SessionMetadataPatch, signal: AbortSignal): Promise<Conversation> =>
  patchJson(`${PREFIX}/sessions/${encodeURIComponent(id)}/metadata`, { body: patch, signal }, (raw) => parseConversation(raw))

/** Workspace Next §5: saved assistant-message feedback. Never edits knowledge or Skills; rejected while the session runs. */
export function saveAgentMessageFeedback(
  sessionId: string,
  messageId: string,
  body: { rating: FeedbackRating | null; note: string; expectedUpdatedAt?: string | null },
  signal: AbortSignal,
): Promise<Conversation> {
  if (body.note.length > FEEDBACK_NOTE_MAX) return Promise.reject(new ValidationError('feedback.note', `<= ${FEEDBACK_NOTE_MAX} characters`))
  return putJson(`${PREFIX}/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/feedback`, { body, signal }, (raw) => parseConversation(raw))
}

/** Workspace Next §5: idle-only removal from the active list; the host moves the record into a private archive (bytes kept). */
export const archiveAgentSession = (id: string, signal: AbortSignal): Promise<{ deleted: true; archived: true }> =>
  deleteJson(`${PREFIX}/sessions/${encodeURIComponent(id)}`, { body: {}, signal }, (raw) => {
    const r = rec(raw, 'archive')
    if (r.deleted !== true || r.archived !== true) throw new ValidationError('archive', 'deleted and archived true')
    return { deleted: true as const, archived: true as const }
  })
