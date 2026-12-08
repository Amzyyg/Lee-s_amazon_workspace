import type { BusinessScope, LibraryEntry, LibraryRef, Selection, UsageTotals } from './agent'
import type { AdviceRecord, AdviceReview, Finding, ResultSnapshot } from './agentFoundation'

export interface GuideRef extends LibraryRef { kind: 'method' | 'resource'; resourceId?: string }
export interface GuideChoice extends GuideRef { title: string; path?: string }
export interface RoleAgentConfig {
  mode: 'agent'; selection: Selection | null; skills: LibraryRef[]; guides: GuideRef[]
  delegates: string[]; maxDelegations: number; dataMode: 'evidence' | 'inherit'
}
export interface AssetRuntimeOptions {
  mode: 'auto' | 'off' | 'manual'; skillRef: LibraryRef | null
  allowDelegation: boolean; newTask: boolean; useGuides: boolean
}
export interface ProductCardWrite {
  title: string; body: string; tags: string[]; targetType: 'general' | 'category' | 'series' | 'product'
  targetId: string; market: string; source: string; kind: 'fact' | 'pattern'; window: string
  /** Skill-centric API §3 (additive): explicit hint summary (≤500) and structured validity / review dates. Absent on legacy cards. */
  summary?: string; validFrom?: string | null; validTo?: string | null; reviewAfter?: string | null
}
export interface ProductCard extends ProductCardWrite {
  id: string; version: number; status: 'draft' | 'active' | 'retired'; createdAt: string; updatedAt: string; editedBy: string
}
/** Host card hint (cards/preview): `summarySource` says whether the summary is explicit or the legacy 180-character body prefix. */
export interface CardSummary {
  id: string; version: number; title: string; summary: string; summarySource: 'explicit' | 'legacy-prefix' | null
  targetType: ProductCardWrite['targetType']; targetId: string; market: string; kind: ProductCardWrite['kind']; tags: string[]; source: string
  validFrom: string | null; validTo: string | null; reviewAfter: string | null; reviewDue: boolean | null; matchedProducts: string[]
}
export interface CardPreview { items: CardSummary[]; total: number; products: BusinessScope[] }
export interface ProductBinding {
  identity: { sourceAccount: string; marketId: string; asin: string }
  category: string; series: string; product: string; source?: string; updatedAt?: string
}
export interface PackageConfig {
  description: string; triggers: string[]; access: 'none' | 'business'; collaborators: string[]; guides: GuideRef[]; runnable: boolean
}
/** Skill-centric API §1: fixed resource directories of a schema 2 package (kept even when empty). */
export const SKILL_DIRECTORIES = ['references', 'sops', 'diagrams', 'scripts'] as const
export interface SkillIssue { code: string; path: string; message: string }
export interface SkillValidation { valid: boolean; issues: SkillIssue[] }
export const PROVENANCE_KINDS = ['manual', 'development', 'web-ai', 'conversation', 'legacy'] as const
export type ProvenanceKind = (typeof PROVENANCE_KINDS)[number]
export interface SkillProvenance { kind: ProvenanceKind; sessionId?: string; messageIds?: string[]; taskIds?: string[]; modelId?: string }
export interface SkillPackage {
  id: string; title: string; version: number; draftVersion: number; draftPaths: string[]; publishedVersion: number | null
  enabled: boolean; auto: boolean; releases: Array<{ version: number; createdAt: string }>; source: string; config: PackageConfig; updatedAt: string
  /** Additive (API §1). An older host omits them: schema 1, no fixed directories, and `null` = not reported (never guessed). */
  schemaVersion: 1 | 2; directories: string[]; hasUnpublishedChanges: boolean | null; validation: SkillValidation | null
  provenance?: SkillProvenance | null; legacyOrigin?: LibraryRef
  publishedConfig?: PackageConfig | null
}
export interface SkillDraft extends SkillPackage { files: Record<string, string> }
export interface PackageFiles { id: string; title: string; source: string; files: Record<string, string>; schemaVersion: 1 | 2; directories: string[]; provenance: SkillProvenance | null }
export interface SkillWrite {
  id?: string; title: string; source: string; files: Record<string, string>; version?: number
  schemaVersion?: 2; directories?: string[]; provenance?: SkillProvenance
}
/** API §2: one visible investigation task of a conversation (objective, explicit Skill pin, trusted products). */
export const TASK_STATUSES = ['inProgress', 'reviewable', 'incomplete', 'interrupted', 'closed'] as const
export interface TaskContext { id: string; objective: string; status: (typeof TASK_STATUSES)[number]; lifecycle?: 'open' | 'closed'; revision?: number; latestRunId?: string | null; latestResultRevision?: number | null; unresolvedQuestions?: string[]; skillRef: LibraryRef | null; products: BusinessScope[]; updatedAt: string }
export interface TaskContextWrite {
  action: 'start' | 'update' | 'close'; expectedTaskId: string | null; objective?: string; skillRef?: LibraryRef | null; products?: BusinessScope[]; confirmed: true
}
export type DraftTarget = 'skill' | 'card' | 'memory'
export type DraftSaveResult =
  | { target: 'skill'; saved: true; published: false; enabled: false; resource: SkillDraft }
  | { target: 'card'; saved: true; published: false; enabled: false; resource: ProductCard }
  | { target: 'memory'; saved: true; published: false; enabled: false; resource: LibraryEntry }
export interface SkillPin extends LibraryRef {
  title: string; parentId: string | null; question: string; evidenceIds: string[]; producer: string; createdAt: string
}
export interface AssetRead extends LibraryRef {
  kind: 'skill' | 'card' | 'method'; resourceId: string; offset: number; count: number; total: number
  more: boolean; content: string; producer: string; loadedAt: string
}
export interface SkillResult extends LibraryRef {
  producer: string; facts: string; hypotheses: string; counterevidence: string; gaps: string
  evidenceIds: string[]; citedAssets: string[]; createdAt: string; verified: false; runId?: string | null; findings?: Finding[]
}
export interface DelegateRun {
  id: string; roleId: string; roleVersion: number; roleTitle: string; selection: Selection; task: string
  evidenceIds: string[]; producedEvidenceIds?: string[]; status: 'running' | 'complete' | 'incomplete' | 'interrupted'
  text: string; usage: UsageTotals | null; error?: { code: string; message: string } | null; createdAt: string; completedAt?: string
}
export type FeedbackKind = 'helpful' | 'correction' | 'accepted' | 'rejected' | 'outcome' | 'close'
export interface TaskFeedbackWrite { kind: FeedbackKind; note: string; action: string; outcome: string; confounders: string; citedRefs: string[]; expectedRevision?: number; resultRevision?: number | null; adviceId?: string | null }
export interface TaskFeedback extends TaskFeedbackWrite { id: string; createdAt: string }
export interface AssetTaskSummary {
  id: string; sessionId: string; objective: string; scope: BusinessScope | null; dataAccess: 'none' | 'asin' | 'workspace'
  status: 'inProgress' | 'reviewable' | 'incomplete' | 'interrupted' | 'closed'; skills: SkillPin[]; createdAt: string; updatedAt: string
  candidates?: Array<LibraryRef & { kind: 'card' | 'skill'; producer: string; providedAt: string }>
  evidenceIds?: string[]
  role?: LibraryRef | null; selection?: Selection; mainUsage?: UsageTotals | null
  latestResult?: { text: string; status: string; createdAt: string }; budget?: Record<string, unknown>
  lifecycle?: 'open' | 'closed'; revision?: number; latestRunId?: string | null; latestResultRevision?: number | null; unresolvedQuestions?: string[]
}
export interface AssetTask extends AssetTaskSummary {
  runs: Array<{ producer: string; supplied: LibraryRef[]; createdAt: string }>; loaded: AssetRead[]
  results: SkillResult[]; delegations: DelegateRun[]; feedback: TaskFeedback[]
  resultSnapshots?: ResultSnapshot[]; adviceRecords?: AdviceRecord[]; adviceReviews?: AdviceReview[]
}
export type AssetFrame =
  | { type: 'asset'; phase: 'use'; taskId: string; asset: SkillPin }
  | { type: 'asset'; phase: 'read'; taskId: string; asset: Omit<AssetRead, 'content' | 'loadedAt' | 'total'> }
  | { type: 'asset'; phase: 'result'; taskId: string; asset: SkillResult }
export type DelegateFrame =
  | { type: 'delegate'; phase: 'start' | 'done'; taskId: string; run: DelegateRun }
  | { type: 'delegate'; phase: 'delta' | 'replace'; taskId: string; runId: string; text: string }
  | { type: 'delegate'; phase: 'tool'; taskId: string; runId: string; name: string; state: 'start' | 'end' }
export type AssetCandidate = { kind: 'card'; card: ProductCardWrite } | { kind: 'skill'; files: Record<string, string>; remove: string[] }
export interface AssetAuthoringResult { reply: string; candidate: AssetCandidate | null }
