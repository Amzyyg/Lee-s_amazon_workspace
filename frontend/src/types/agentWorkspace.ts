// Agent Workspace Next wire types (docs/agent/WORKSPACE-NEXT-CONTRACT.md §2, §4, §5, §6). Additive to types/agent.ts.
// Nothing here is a business-data type and nothing here is fixture data.

export interface WorkspacePreferences {
  revision: number
  skillsEnabled: boolean
  knowledgeEnabled: boolean
}
export interface ResourceCount { enabled: number; total: number }
export interface SkillMetric {
  kind: 'package' | 'text'; id: string; title: string
  calls: number; completed: number; failed: number; timeout: number; cancelled: number; interrupted: number
}
export interface WorkspaceMetrics {
  month: string
  timeZone: 'Asia/Shanghai'
  coverage: 'recorded'
  firstRecordedAt: string | null
  calls: number; completed: number; failed: number; timeout: number; cancelled: number; interrupted: number
  /** Fraction 0..1 or null; completed/(completed+failed+timeout). Never a correctness measure. */
  successRate: number | null
  skills: SkillMetric[]
}
export interface WorkspaceCounts {
  conversations: number
  packageSkills: ResourceCount; textSkills: ResourceCount
  knowledgeLibraries: ResourceCount; productCards: ResourceCount
  memories: ResourceCount; roles: ResourceCount
  mcp: { configured: number; total: number; runtimeEnabled: false }
  models: ResourceCount
}
export interface WorkspaceView {
  preferences: WorkspacePreferences
  counts: WorkspaceCounts
  metrics: WorkspaceMetrics
}

// ---------------------------------------------------------------- execution provenance (§4)
export const TOOL_TRACE_STATUSES = ['running', 'completed', 'failed', 'cancelled'] as const
export type ToolTraceStatus = (typeof TOOL_TRACE_STATUSES)[number]
export interface ToolTrace {
  callId: string; name: string; status: ToolTraceStatus
  startedAt: string; endedAt: string | null; elapsedMs: number | null
  error: string | null
}
export interface UsedSkill { id: string; version: number; title: string; kind: 'package' | 'text'; producer: string }
export interface KnowledgeSource {
  id: string; documentId: string; documentVersion: number; libraryId: string
  title: string; chunkIndex: number; text: string; score: number
}
export const EXECUTION_STATUSES = ['running', 'completed', 'failed', 'timeout', 'cancelled', 'interrupted'] as const
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number]
export const RESOURCE_KINDS = ['skill', 'card', 'memory', 'knowledge', 'document'] as const
export type ResourceKind = (typeof RESOURCE_KINDS)[number]
/** Skill-centric API §3: what the host recorded about one resource. Content never travels here; `matchedProducts` only for product matches. */
export interface ResourceTrace {
  kind: ResourceKind; id: string; version: number; title: string; producer: string; source: string
  offset: number; count: number; total: number; more: boolean; recordedAt: string; matchedProducts?: string[]
  /** Saved records carry the frame phase; a record without it stays unknown (never guessed as read). */
  phase?: 'hint' | 'read'
}
export interface MessageExecution {
  runId: string; startedAt: string; endedAt: string | null; elapsedMs: number | null
  status: ExecutionStatus
  model: { channelId: string; modelId: string; thinkingLevel: string }
  tools: ToolTrace[]; skills: UsedSkill[]; knowledgeSources: KnowledgeSource[]
  /** Additive (API §3). `undefined` = a record from before resource tracing: shown as "not recorded", never as "none". */
  resources?: ResourceTrace[]
}
export type FeedbackRating = 'helpful' | 'unhelpful'
export interface MessageFeedback { rating: FeedbackRating | null; note: string; updatedAt: string }
export const FEEDBACK_NOTE_MAX = 4000

/** Host estimate of the active context, split into four attributed parts (never supplier billing). */
export interface ContextBreakdown {
  basis: 'host-estimate'
  system: number; conversation: number; tools: number; knowledge: number; total: number
  complete: boolean; note: string
}

// ---------------------------------------------------------------- Knowledge Base documents (§6)
export interface KnowledgeLibrary { id: string; name: string; description: string; enabled: boolean; createdAt: string; updatedAt: string }
export const KB_DOCUMENT_STATUSES = ['pending', 'ready', 'stale', 'retired'] as const
export type KbDocumentStatus = (typeof KB_DOCUMENT_STATUSES)[number]
export interface KnowledgeDocument {
  id: string; libraryId: string; version: number; name: string
  characters: number; sha256: string; createdAt: string; updatedAt: string
  status: KbDocumentStatus; chunkCount: number
}
export interface KnowledgeDocumentDetail extends KnowledgeDocument { content: string }
export interface EmbeddingConfig { enabled: boolean; baseUrl: string; modelId: string; dimensions: number | null; hasKey: boolean; configured: boolean }
export const KB_INDEX_STATUSES = ['unconfigured', 'needs-rebuild', 'indexing', 'ready', 'failed', 'cancelled', 'interrupted'] as const
export type KbIndexStatus = (typeof KB_INDEX_STATUSES)[number]
export interface KnowledgeIndex {
  status: KbIndexStatus; jobId: string | null; completed: number; total: number
  indexedAt: string | null; modelId: string | null; dimensions: number | null
  error: { code: string; message: string } | null
}
export interface KnowledgeBaseView {
  revision: number; libraries: KnowledgeLibrary[]; documents: KnowledgeDocument[]
  embedding: EmbeddingConfig; index: KnowledgeIndex
  supportedExtensions: string[]
  limits: { maxDocuments: number; maxDocumentCharacters: number; maxTotalCharacters: number }
}
export interface KnowledgeSearchResult {
  query: string; semantic: true; modelId: string; dimensions: number; indexedAt: string
  items: KnowledgeSource[]
}
export interface EmbeddingWrite { revision: number; enabled: boolean; baseUrl: string; modelId: string; dimensions: number | null; apiKey?: string }
