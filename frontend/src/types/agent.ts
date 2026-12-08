import type { AssetFrame, DelegateFrame, RoleAgentConfig, TaskContext } from './agentAssets'
import type { ContextBreakdown, KnowledgeSource, MessageExecution, MessageFeedback, ResourceTrace, ToolTraceStatus } from './agentWorkspace'
// Agent M1 wire types. Mirrors docs/agent/M1-CONTRACT.md exactly; nothing here is a business-data type.

export const PROTOCOLS = ['openai-completions', 'openai-responses', 'anthropic-messages'] as const
export type Protocol = (typeof PROTOCOLS)[number]

export const THINKING_LEVELS = ['auto', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type Thinking = (typeof THINKING_LEVELS)[number]

export const REASONING_MODES = ['none', 'effort', 'deepseek', 'budget', 'adaptive'] as const
export type ReasoningMode = (typeof REASONING_MODES)[number]

export interface AgentModel {
  /** Provider's actual model identifier, unique inside its channel. */
  id: string
  name: string
  enabled: boolean
  reasoningMode: ReasoningMode
  /** Must include `auto`; the supported subset the user configured. */
  thinkingLevels: Thinking[]
  /** Configured operational context capacity (not a detected vendor limit). */
  contextWindow: number
  /** Output token limit (not a monetary budget). */
  maxTokens: number
  /** Accepts image input. Absent in old data (normalized to false by the parser); writes always carry a boolean. */
  supportsImages?: boolean
}

export interface Channel {
  id: string
  name: string
  baseUrl: string
  protocol: Protocol
  enabled: boolean
  models: AgentModel[]
  /** Read-only projection. */
  hasKey: boolean
  /** Fixed mask, never a raw key or secret suffix. Read-only. */
  maskedKey: string | null
}

export interface Selection {
  channelId: string
  modelId: string
  thinkingLevel: Thinking
}

/** Per-message execution limits. `null` disables that single application limit (never "zero"). */
export const RUN_LIMIT_KEYS = ['maxBusinessReads', 'maxModelSteps', 'timeoutSeconds'] as const
export type RunLimitKey = (typeof RUN_LIMIT_KEYS)[number]
export type RunLimits = Record<RunLimitKey, number | null>

/** Inclusive finite integer bounds accepted by the service when a limit is not null. */
export const RUN_LIMIT_BOUNDS: Record<RunLimitKey, { min: number; max: number }> = {
  maxBusinessReads: { min: 1, max: 10000 },
  maxModelSteps: { min: 1, max: 1000 },
  timeoutSeconds: { min: 1, max: 86400 },
}

/** Effective limits of a legacy service response that carries no `runLimits`. */
export const DEFAULT_RUN_LIMITS: Readonly<RunLimits> = Object.freeze({ maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: 600 })

export interface Settings {
  revision: number
  channels: Channel[]
  defaultSelection: Selection | null
  /** Always complete after parsing (legacy responses get DEFAULT_RUN_LIMITS). */
  runLimits: RunLimits
}

/** Write shape of one channel: hasKey/maskedKey are omitted; apiKey is optional and only sent when typed. */
export interface ChannelWrite {
  id: string
  name: string
  baseUrl: string
  protocol: Protocol
  enabled: boolean
  models: AgentModel[]
  apiKey?: string
}

export interface SettingsWrite {
  revision: number
  channels: ChannelWrite[]
  defaultSelection: Selection | null
  /** Optional: when omitted the service keeps its current effective limits (channel/default writes never send it). */
  runLimits?: RunLimits
}

export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export type ImageMime = (typeof IMAGE_MIME_TYPES)[number]

/** Persisted image of a message. `data` is raw base64 WITHOUT a data-URL prefix. Legacy messages carry none. */
export interface MessageImage {
  name: string
  mimeType: ImageMime
  data: string
}

export interface Message {
  id: string
  role: 'user' | 'assistant'
  text: string
  thinking: string
  timestamp: string
  images?: MessageImage[]
  /** M4: host-accepted advertising advice cards of a completed assistant message. Optional so older typed fixtures stay valid; the parser always sets it. */
  advice?: AdvertisingAdvice[]
  /** M5: IDs of the saved research snapshots the user explicitly sent with THIS user message (<=2). Optional so older typed fixtures stay valid; the parser always sets it (legacy => []). */
  researchIds?: string[]
  /** M4: visible reason the reply's reserved advice block was NOT accepted (the original text is kept). The parser always sets it. */
  adviceIssue?: AdviceIssue | null
  /** M6: IMMUTABLE exact snapshots of the confirmed knowledge versions the user explicitly selected for THIS user message (<=5). Optional so older typed fixtures stay valid; the parser always sets it (legacy => []). */
  knowledge?: KnowledgeEntry[]
  /** Library V1: IMMUTABLE exact snapshots of the active memory / skill revisions the user explicitly selected for THIS user message (memories <=5, skills <=3). Optional so older typed fixtures stay valid; the parser always sets them (legacy => []). */
  memories?: LibraryEntry[]
  skills?: LibraryEntry[]
  roleProfile?: LibraryEntry | null
  basis?: AnalysisBasis | null
  /** Analysis methods: the built-in method the user explicitly chose for THIS user message (label only; the catalog stays in the backend). Absent = ordinary chat. */
  analysisMethod?: AnalysisMethodRef | null
  /** Analysis methods: host-built snapshot (ALL catalog nodes) of a completed ASSISTANT message. Absent = no graph. */
  analysisGraph?: AnalysisGraph | null
  /** Analysis methods: visible reason the reply's reserved agent-analysis block was NOT accepted (the original text is kept). */
  analysisIssue?: AnalysisIssue | null
  /** Workspace Next: saved real execution snapshot of an ASSISTANT message. Absent on older records (shown as "not recorded"). */
  execution?: MessageExecution
  resultRef?: { taskId: string; revision: number }
  /** Workspace Next: an assistant message links the user message it answers. */
  replyTo?: string
  /** Workspace Next: a user message that re-runs an earlier user message (its original ID). */
  rerunOf?: string
  /** Workspace Next: saved user feedback on an assistant message. */
  feedback?: MessageFeedback
}

// ---------------------------------------------------------------- Analysis methods (docs/agent/ANALYSIS-METHODS-CONTRACT.md)
// The backend is the single source of the catalog and of every branch. The browser never defines method content.

export const ANALYSIS_NODE_STATUSES = ['unexamined', 'observed', 'hypothesis', 'counterevidence', 'missing', 'notApplicable'] as const
export type AnalysisNodeStatus = (typeof ANALYSIS_NODE_STATUSES)[number]

/** The method label stored with a user message (historical label; no topology). `version` is the actual positive method version it was sent with. */
export interface AnalysisMethodRef {
  id: string
  version: number
  title: string
}

/** Presentation-only branch side of a node in the mind map. Absent = the deterministic balanced layout; inherited by descendants until overridden. */
export type LayoutSide = 'left' | 'right'

export interface AnalysisCatalogNode {
  id: string
  parentId: string | null
  title: string
  question: string
  /** Optional explicit side (never changes parentId, the graph or any permission). Absent on legacy methods. */
  layoutSide?: LayoutSide
}

export interface AnalysisEdge {
  from: string
  to: string
  label: string
}

/** One entry of GET /api/agent/analysis/methods (current effective version of every method). */
export interface AnalysisMethod {
  id: string
  version: number
  title: string
  description: string
  nodes: AnalysisCatalogNode[]
  edges: AnalysisEdge[]
}

/** Editable method content (the contract's Candidate). Manual edits and AI candidates share this shape. */
export interface MethodCandidate {
  title: string
  description: string
  instructions: string
  nodes: AnalysisCatalogNode[]
  edges: AnalysisEdge[]
}
export type MethodOrigin = 'builtin' | 'custom'
/** One saved (immutable) version of a method; builtin v1 has `updatedAt` null. */
export interface MethodDefinition extends MethodCandidate {
  id: string
  version: number
  origin: MethodOrigin
  updatedAt: string | null
}
/** Frames of POST /api/agent/analysis/authoring (application/x-ndjson). A missing done/error is never a candidate. */
export type MethodAuthoringFrame =
  | { type: 'start' }
  | { type: 'delta'; text: string }
  | { type: 'done'; reply: string; candidate: MethodCandidate | null; methodId: string | null; baseVersion: number | null }
  | { type: 'error'; code: string; message: string }
export interface MethodAuthoringMessage {
  role: 'user' | 'assistant'
  content: string
}
export interface MethodAuthoringRequest {
  selection: Selection
  methodId: string | null
  baseVersion: number | null
  /** Always the CURRENT visible canvas (title, description, instructions/guide, nodes, edges), never a proposal. */
  draft: MethodCandidate
  messages: MethodAuthoringMessage[]
  /** The node the user is focused on (must be a node of `draft`), or null. Optional on the wire for old callers. */
  focusNodeId?: string | null
  /** The last validated but NOT yet authorized proposal, for follow-up continuity only (never the canvas). */
  priorCandidate?: MethodCandidate | null
}

// ---------------------------------------------------------------- conversation folders (flat grouping, metadata only)
export interface Folder {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

export interface AnalysisGraphNode extends AnalysisCatalogNode {
  status: AnalysisNodeStatus
  /** Summarized public finding of this node ('' when nothing was recorded). Never hidden reasoning. */
  summary: string
  /** Ids of evidence saved in THIS conversation. Existence of a reference does not validate the conclusion. */
  evidenceIds: string[]
}

export interface AnalysisGraph {
  methodId: string
  methodVersion: number
  title: string
  nodes: AnalysisGraphNode[]
  edges: AnalysisEdge[]
}

export interface AnalysisIssue {
  code: string
  message: string
}

// ---------------------------------------------------------------- M6: confirmed operating goals/constraints (docs/agent/M6-KNOWLEDGE.md)

export const KNOWLEDGE_KINDS = ['goal', 'constraint', 'definition', 'method', 'case'] as const
export type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number]
export const KNOWLEDGE_STATUSES = ['draft', 'confirmed', 'retired'] as const
export type KnowledgeStatus = (typeof KNOWLEDGE_STATUSES)[number]
/** Contract limits: selected entries per message / identities per library / field lengths (trimmed). */
export const KNOWLEDGE_MAX_SELECTED = 5
export const KNOWLEDGE_MAX_ITEMS = 200
export const KNOWLEDGE_LIMITS = { title: 100, content: 2000, source: 300 } as const

/** Exact identity of a knowledge record: endDate is NOT part of it (it only selects applicability). */
export interface KnowledgeScope {
  sourceAccount: string
  marketId: string
  asin: string
  displayCurrency: DisplayCurrency
}

export interface KnowledgeEntry {
  id: string
  version: number
  kind: KnowledgeKind
  title: string
  content: string
  /** User-entered provenance description; NOT host-verified external evidence. */
  source: string
  scope: KnowledgeScope
  /** Inclusive YYYY-MM-DD validity interval, compared with the investigation cutoff (never today's date). */
  validFrom: string
  validTo: string
  status: KnowledgeStatus
  createdAt: string
  updatedAt: string
  confirmedAt: string | null
}

export interface KnowledgeWrite {
  kind: KnowledgeKind
  title: string
  content: string
  source: string
  validFrom: string
  validTo: string
}

export interface KnowledgeSelection {
  id: string
  version: number
}

export interface KnowledgeList {
  /** Equals the session's businessScope.endDate: the investigation cutoff used for applicability. */
  asOf: string
  items: KnowledgeEntry[]
}

// ---------------------------------------------------------------- Library V1: manually maintained memories and text-only skills (docs/agent/LIBRARY-V1-CONTRACT.md)

export const LIBRARY_COLLECTIONS = ['memories', 'skills', 'roles'] as const
export type LibraryCollection = (typeof LIBRARY_COLLECTIONS)[number]
export const LIBRARY_STATUSES = ['draft', 'active', 'retired'] as const
export type LibraryStatus = (typeof LIBRARY_STATUSES)[number]
/** Contract limits (trimmed characters): field lengths, distinct IDs per collection, explicit refs per message. */
export const LIBRARY_LIMITS = { title: 100, summary: 300, content: 8000, source: 300 } as const
/** Full text Skills may carry a complete SOP; memory and role limits intentionally stay unchanged. */
export const LIBRARY_CONTENT_LIMITS: Readonly<Record<LibraryCollection, number>> = { memories: 8000, skills: 60000, roles: 8000 }
export const LIBRARY_MAX_ITEMS = 200
export const LIBRARY_MAX_SELECTED: Record<LibraryCollection, number> = { memories: 5, skills: 3, roles: 1 }

/** Exact business identity of a business-scoped memory (endDate is NOT part of it). Same shape as the knowledge identity. */
export interface LibraryScope {
  sourceAccount: string
  marketId: string
  asin: string
  displayCurrency: DisplayCurrency
}

export interface LibraryEntry {
  id: string
  version: number
  title: string
  summary: string
  content: string
  /** User-entered provenance description; NOT host-verified external evidence. */
  source: string
  /** null = explicitly chosen workspace-wide entry (not cross-user isolation); skills are always null. Immutable after creation. */
  scope: LibraryScope | null
  status: LibraryStatus
  createdAt: string
  updatedAt: string
  activatedAt: string | null
  agent?: RoleAgentConfig | null
  /** Memories only (Skill-centric API §4): a legacy record without them reads as an open-ended preference. */
  purpose?: MemoryPurpose
  validFrom?: string | null
  validTo?: string | null
  /**
   * Text Skills only (API §1): set once the exact version was explicitly converted to a package; absent = not converted / not reported.
   * `state` 'pending' = package created, discovery not switched yet; 'complete' = old entry no longer auto-discovered.
   */
  convertedTo?: { id: string; version?: number; state?: 'pending' | 'complete'; releaseVersion?: number } | null
}

export const MEMORY_PURPOSES = ['preference', 'goal'] as const
export type MemoryPurpose = (typeof MEMORY_PURPOSES)[number]

export interface LibraryWrite {
  title: string
  summary: string
  content: string
  source: string
  agent?: RoleAgentConfig | null
  /** Memories only. A goal needs a valid from/to pair; a preference may leave both null. */
  purpose?: MemoryPurpose
  validFrom?: string | null
  validTo?: string | null
  /** Updates only: true keeps an ACTIVE entry active (explicit user confirmation); omitted/false returns it to draft. */
  keepActive?: boolean
}

export type LibraryScopeMode = 'workspace' | 'business'

export interface LibraryRef {
  id: string
  version: number
}

export interface LibraryList {
  items: LibraryEntry[]
}

// ---------------------------------------------------------------- M4: read-only advertising advice (docs/agent/M4-CONTRACT.md)

export const ADVICE_KINDS = ['negative', 'bid', 'budget', 'observe', 'isolate', 'scale'] as const
export type AdviceKind = (typeof ADVICE_KINDS)[number]
export const ADVICE_LEVELS = ['campaign', 'adGroup', 'target', 'searchTerm'] as const
export type AdviceLevel = (typeof ADVICE_LEVELS)[number]
export const ADVICE_AD_TYPES = ['SP', 'SB', 'SD'] as const
export type AdviceAdType = (typeof ADVICE_AD_TYPES)[number]

export interface AdviceIdentity {
  level: AdviceLevel
  /** Opaque, exact diagnostics identity key: never decoded, lowercased or merged by display name. */
  key: string
  sourceAccount: string
  marketId: string
  adType: AdviceAdType
  campaignId: string | null
  adGroupId: string | null
  targetFamily: string | null
  targetId: string | null
  keywordId: string | null
  searchTerm: string | null
  normalizedSearchTerm: string | null
  reportKind: string | null
  currency: string | null
}

export interface AdviceLabels {
  campaignName: string | null
  adGroupName: string | null
  targetText: string | null
  matchType: string | null
  targetingType: string | null
  origin: string | null
  searchTerm: string | null
}

export interface AdvertisingAdvice {
  /** Host UUID. */
  id: string
  kind: AdviceKind
  /** ALWAYS pendingReview: a suggestion awaiting human review, never an executed or approved action. */
  status: 'pendingReview'
  evidenceId: string
  contextEvidenceIds: string[]
  objectKey: string
  identity: AdviceIdentity
  labels: AdviceLabels
  title: string
  reason: string
  risks: string[]
  recheck: string[]
  /** Host-authored explanations, shown literally; they do not certify the suggestion. */
  cautions: string[]
  sourceRef?: { operation: 'diagnostic_advertising' | 'review_advertising'; tableId: 'children' | 'budget' | 'targets' | 'search-terms'; objectKey: string; scope: BusinessScope }
}

export interface AdviceIssue {
  code: string
  message: string
}

/** Local-catalog reference for a model ID (docs/agent/M1-MODELS-IMAGES.md). A reference, never a live vendor limit. */
export interface ModelRecommendation {
  /** Matched catalog ID; never rewrites the user's actual channel model ID. */
  modelId: string
  provider: 'deepseek' | 'anthropic' | 'openai'
  /** Catalog-declared capacity. */
  contextWindow: number
  /** Application suggestion (usually min(16384, catalogMaxOutput)). */
  maxTokens: number
  /** Declared model ceiling; NOT the suggested output. */
  catalogMaxOutput: number
  supportsImages: boolean
  source: string
  sourceUrl: string
  note: string
}

export interface DiscoveredModel {
  id: string
  name: string
  recommendation: ModelRecommendation | null
}

export interface DiscoveryResult {
  models: DiscoveredModel[]
  truncated: boolean
  source: 'channel-api'
}

export interface DiscoverRequest {
  channelId?: string
  baseUrl: string
  protocol: Protocol
  apiKey?: string
}

// ---------------------------------------------------------------- M2: business scope, compaction, evidence (docs/agent/M2-CONTRACT.md)

export const DISPLAY_CURRENCIES = ['original', 'CNY', 'EUR', 'GBP', 'USD'] as const
export type DisplayCurrency = (typeof DISPLAY_CURRENCIES)[number]

export interface BusinessScope {
  sourceAccount: string
  marketId: string
  /** 10 uppercase alphanumeric characters. */
  asin: string
  /** YYYY-MM-DD, never later than the options' defaultEndDate. */
  endDate: string
  displayCurrency: DisplayCurrency
}

export interface BusinessShop {
  sourceAccount: string
  marketId: string
  label: string
  siteCode: string | null
}

export interface BusinessOptions {
  available: true
  businessDate: string
  defaultEndDate: string
  timeZone: string
  currencies: string[]
  shops: BusinessShop[]
}

export interface CompactionInfo {
  count: number
  lastAt: string | null
  tokensBefore: number | null
}

export type CompactionPhase = 'start' | 'end' | 'failed'

export type DataAccess = 'none' | 'asin' | 'workspace'
export interface AsinEvidenceRef {
  kind?: 'asin'
  producer?: { runId: string; roleId: string; roleVersion: number }
  id: string
  toolName: string
  retrievedAt: string
  scope: BusinessScope
  /** Fixed backend path, no credentials. */
  endpoint: string
  query: Record<string, string>
  generatedAt: string | null
  completeness: string | null
  truncated: boolean
  /** Server-generated local route (/overview/diagnostics?...); still validated before it is rendered as a link. */
  link: string
}
export interface WorkbenchEvidenceRef {
  kind: 'workbench'
  producer?: { runId: string; roleId: string; roleVersion: number }
  id: string
  toolName: 'workbench_query'
  operation: string
  domain: string
  retrievedAt: string
  scope: null
  endpoint: string
  query: Record<string, unknown>
  generatedAt: string | null
  completeness: string | null
  truncated: boolean
  link: null
  source: string | null
  projection: { truncatedPaths: string[]; returnedRows: number | null; totalRows: number | null; page: number | null; pageSize: number | null; partial: boolean }
}
export type EvidenceRef = AsinEvidenceRef | WorkbenchEvidenceRef

export interface EvidenceDetail {
  reference: EvidenceRef
  data: unknown
}
export type ConversationState = 'idle' | 'running'

export interface ConversationError {
  code: string
  message: string
}

export interface ConversationSummary {
  id: string
  title: string
  selection: Selection
  state: ConversationState
  createdAt: string
  updatedAt: string
  lastError: ConversationError | null
  /** Bound once, before the first message; null = ordinary conversation without business tools. Old payloads default to null. */
  businessScope: BusinessScope | null
  dataAccess?: DataAccess
  /** Per-conversation automatic compaction metadata. Old payloads default to zero. */
  compaction: CompactionInfo
  /** Flat folder grouping (metadata only). null/absent = unfiled; the parser always sets it (legacy => null). */
  folderId?: string | null
  /** Method used for the latest user message, not a persistent session binding. */
  lastAnalysisMethod?: AnalysisMethodRef | null
  taskId?: string
  lastEffectiveSelection?: Selection
}

// ---------------------------------------------------------------- Session usage (docs/agent/USAGE-CONTRACT.md, version 1)
// Display-only, delivered by session GET / the stream `done` frame. Every number is an SDK-recorded value or null (= unknown); nothing is derived
// in the browser. `input` is the TOTAL prompt (cache included), `total = input + output` (cache is never added again). No currency is ever shown.
export interface UsageTotals {
  input: number | null
  output: number | null
  cacheRead: number | null
  cacheWrite: number | null
  total: number | null
  /** Fraction 0..1, null when not reliable. */
  cacheHitRate: number | null
  recordedCalls: number
  /** > 0 means the figures above cover the recorded calls only. */
  unavailableCalls: number
  coverage: 'recorded'
}
/** SDK estimate of the ACTIVE context (what the next request carries), not an exact tokenizer count nor an account quota. */
export interface UsageContext {
  used: number | null
  /** Configured capacity; not independently verified. */
  limit: number
  /** Raw free context. */
  remaining: number | null
  reserve: number
  /** Free context after the reserve. */
  available: number | null
  basis: 'sdk-estimate'
  modelId: string
  channelId: string
  measuredAt: string
  /** Workspace Next: optional host-estimate four-part split; separate from the SDK `used` total. */
  breakdown?: ContextBreakdown
}
export interface SessionUsage {
  version: 1
  cumulative: UsageTotals
  lastTurn: UsageTotals | null
  context: UsageContext | null
}

export interface Conversation extends ConversationSummary {
  messages: Message[]
  /** Evidence references saved for THIS conversation only. Old payloads default to []. */
  evidence: EvidenceRef[]
  /** M5: stored competitor-research references of THIS conversation only (raw data is never part of the conversation). Optional so older typed fixtures stay valid; the parser always sets it (legacy => []). */
  research?: ResearchRef[]
  /** Usage of THIS conversation only. Absent for legacy payloads (the parser then omits the key; never a fake zero). */
  usage?: SessionUsage
  /** Skill-centric API §2: the current task context. `undefined` = an older host that does not report it; `null` = no open task. */
  taskContext?: TaskContext | null
}

// ---------------------------------------------------------------- M5: explicitly selected stored competitor research (docs/agent/M5-SAVED-RESEARCH.md)

export const RESEARCH_SITE_CODES = ['UK', 'DE', 'FR', 'IT', 'ES'] as const
export type ResearchSiteCode = (typeof RESEARCH_SITE_CODES)[number]
export const RESEARCH_STATES = ['available', 'partial', 'empty'] as const
export type ResearchState = (typeof RESEARCH_STATES)[number]
export const RESEARCH_ITEM_STATUSES = ['available', 'disabled', 'noData'] as const
export type ResearchItemStatus = (typeof RESEARCH_ITEM_STATUSES)[number]
export const RESEARCH_PRICE_BASES = ['listed', 'afterCoupon'] as const
export type ResearchPriceBasis = (typeof RESEARCH_PRICE_BASES)[number]
/** The only upstream path a saved snapshot may name. */
export const RESEARCH_ENDPOINT = '/api/operations/competitor-monitoring/products' as const
/** Contract limits: explicit research IDs per message / saved snapshots per conversation. */
export const RESEARCH_MAX_SELECTED = 2
export const RESEARCH_MAX_SAVED = 20

export interface ResearchProject {
  projectId: string
  name: string
  sites: Array<{ siteCode: ResearchSiteCode; label: string }>
}

/** Competitor project/site choices. NOT the internal business scope; no correspondence between the two is implied. */
export interface ResearchOptions {
  businessDate: string
  timeZone: string
  projects: ResearchProject[]
}

export interface ResearchRequest {
  projectId: string
  siteCode: ResearchSiteCode
  /** Collection business day (YYYY-MM-DD), exactly one. */
  date: string
}

export interface ResearchRef {
  id: string
  kind: 'competitorSnapshot'
  projectId: string
  projectName: string
  siteCode: ResearchSiteCode
  /** Collection business day. dataDate / sourceUpdatedAt inside the data are SOURCE dates; retrievedAt is the capture time. */
  date: string
  businessDate: string
  retrievedAt: string
  itemCount: number
  availableCount: number
  state: ResearchState
  endpoint: typeof RESEARCH_ENDPOINT
}

export interface ResearchSubcategoryRank {
  name: string
  code: string | null
  rank: number | null
}

export interface ResearchItem {
  asin: string
  enabled: boolean
  status: ResearchItemStatus
  dataDate: string | null
  title: string | null
  /** Original decimal string; null = no price (never 0). */
  price: string | null
  priceBasis: ResearchPriceBasis | null
  currency: string | null
  coupon: string | null
  subcategoryRanks: ResearchSubcategoryRank[]
  providerId: string | null
  sourceUpdatedAt: string | null
  collectedAt: string | null
}

export interface ResearchData {
  projectId: string
  siteCode: string
  date: string
  businessDate: string
  items: ResearchItem[]
  /** Host-authored caveats. */
  notes: string[]
}

export interface ResearchDetail {
  reference: ResearchRef
  data: ResearchData
}

export interface TestResult {
  ok: true
  text: string
  elapsedMs: number
  toolCallVerified: boolean
}

export type StreamFrame =
  | { type: 'start'; sessionId: string; runId?: string; startedAt?: string }
  | { type: 'delta'; text: string }
  | { type: 'thinking'; text: string }
  | ToolFrame
  | { type: 'retrieval'; query: string; sources: KnowledgeSource[] }
  | { type: 'compaction'; phase: CompactionPhase; tokensBefore?: number; estimatedTokensAfter?: number; message?: string }
  | { type: 'evidence'; reference: EvidenceRef }
  | { type: 'done'; session: Conversation }
  | { type: 'error'; code: string; message: string }
  | RetryFrame
  | KnowledgeFrame
  | AssetFrame
  | DelegateFrame

/** Tool frame: `phase` stays required; the host timing fields are additive and only present when the host sends them. */
export interface ToolFrame {
  type: 'tool'; name: string; phase: 'start' | 'end'
  callId?: string; status?: ToolTraceStatus; startedAt?: string; endedAt?: string | null; elapsedMs?: number | null; error?: string | null
}

/**
 * B1 additive frame: the current MODEL request timed out and will be retried (same channel/model) after `delayMs`.
 * `rollbackTextChars` / `rollbackThinkingChars` are JS string code-unit counts emitted by the FAILED current attempt only
 * (never completed earlier steps); the client removes exactly that suffix so the replacement attempt is not concatenated.
 */
export interface RetryFrame {
  type: 'retry'
  attempt: 1 | 2
  maxRetries: 2
  delayMs: number
  reason: 'requestTimeout'
  message: string
  rollbackTextChars: number
  rollbackThinkingChars: number
}

/** Skill-centric API §3: a host-recorded knowledge/resource hint or read. A hint is not a read; a read is not a citation or a proof. */
export interface KnowledgeFrame { type: 'knowledge'; phase: 'hint' | 'read'; source: ResourceTrace }

export interface AnalysisBasis {
  requestMessageId: string
  taskId?: string
  scope: BusinessScope | null
  dataAccess?: DataAccess
  role: LibraryRef | null
  knowledgeRefs: LibraryRef[]
  memoryRefs: LibraryRef[]
  skillRefs: LibraryRef[]
  researchIds: string[]
  tools: string[]
  evidenceIds: string[]
  status: 'complete' | 'incomplete'
  mcpUsed: false
}
export type AuthoringTarget = 'knowledge' | LibraryCollection
export interface AuthoringMessage { role: 'user' | 'assistant'; content: string }
export interface AuthoringResult { reply: string; candidate: LibraryWrite | null }
export interface McpToolGrant { name: string; roleIds: string[]; access: 'read' | 'write'; paid: boolean; approvalRequired: true }
export interface McpWrite {
  name: string; endpoint: string; transport: 'streamable-http'; authMode: 'none' | 'bearer'; token: string; timeoutMs: number; tools: McpToolGrant[]
}
export interface McpConnection extends Omit<McpWrite, 'token'> {
  id: string; version: number; hasToken: boolean; status: 'reserved'; createdAt: string; updatedAt: string
}
export interface McpList { items: McpConnection[]; runtimeEnabled: false }
