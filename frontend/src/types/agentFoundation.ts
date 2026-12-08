import type { AdvertisingAdvice, BusinessScope, Selection, RunLimits } from './agent'
import type { ResourceTrace, UsedSkill, KnowledgeSource } from './agentWorkspace'
export const RUN_STATUSES = ['accepted', 'running', 'completed', 'failed', 'timeout', 'cancelled', 'interrupted'] as const
export type RunStatus = typeof RUN_STATUSES[number]
export interface RootRun {
  id: string; sessionId: string; taskId: string | null; requestKey: string; requestHash: string; status: RunStatus
  inputRefs: { userMessageId: string; assistantMessageId: string; imageIds: number[] }
  effectiveContext: { dataAccess: 'none' | 'asin' | 'workspace'; businessScope: BusinessScope | null; taskRef: { id: string; revision: number } | null; skillRefs: { id: string; version: number }[]; roleRef: { id: string; version: number } | null; selection: Selection; limits: RunLimits }
  lastSequence: number; startedAt: string | null; endedAt: string | null; error: { code: string; message: string } | null
}
export interface RunEvent { runId: string; sequence: number; recordedAt: string; type: string; producer: string; payload: Record<string, unknown> }
export interface RunPage { run: RootRun; items: RunEvent[]; next: number; hasMore: boolean }
export interface EvidenceCheck { status: 'valid' | 'invalid' | 'notRecorded'; reason: string }
export interface FindingClaim { identity?: Record<string,string>; period?: { start: string; end: string }; currency?: string; extent?: 'row' | 'all'; attribution?: 'exclusiveAsin' | 'shared'; measure?: 'period' | 'currentSnapshot' }
export interface Finding {
  id: string; kind: 'fact' | 'interpretation' | 'hypothesis' | 'recommendation'; text: string; limitations: string[]; verified: false
  claim?: FindingClaim
  derivation?: { ruleId: 'decimalDifference'; inputs: number[]; output: string | null; computed: string | null; validation: EvidenceCheck }
  citations: Array<{ sourceKind: 'business' | 'document' | 'card' | 'memory' | 'knowledge'; sourceId: string; version?: number; locator?: { tableId?: string; rowKey?: string; field?: string; section?: string; window?: string; currency?: string; chunkIndex?: number; offset?: number; count?: number }; validation: EvidenceCheck & { value?: unknown }; checks?: Record<'identity'|'period'|'currency'|'extent'|'attribution'|'measure',EvidenceCheck> }>
}
export interface ResultSnapshot {
  taskId: string; revision: number; runId: string; status: 'complete' | 'incomplete'; runStatus: RunStatus; text: string
  facts: string[]; hypotheses: string[]; counterevidence: string[]; gaps: string[]; findings: Finding[]; adviceIds: string[]; evidenceIds: string[]
  assetRefs: UsedSkill[]; knowledgeSources: KnowledgeSource[]; resources: ResourceTrace[]; createdAt: string; structuralValidation: 'valid' | 'invalid' | 'notRecorded'; verified: false
  sourceTimes: { businessPeriod: string | null; runStartedAt: string | null; resultCreatedAt: string }
  evidence?: Array<{ id: string; businessPeriod: Record<string, unknown> | null; sourcePublishedAt: string | null; retrievedAt: string | null; completeness: string | null; projection: Record<string, unknown> | null; scope: BusinessScope | null }>
}
export interface AdviceRecord extends AdvertisingAdvice { taskId: string; runId: string; resultRevision: number; createdAt: string }
export interface AdviceReview {
  adviceId: string; revision: number; disposition: 'pending' | 'accepted' | 'rejected' | 'observing' | 'closed'; note: string
  reportedHandling: null | { kind: 'userReported'; handledAt: string | null; description: string; beforeValue: string | null; afterValue: string | null }
  followUp: null | { reviewOn: string | null; windowStart: string | null; windowEnd: string | null; metricKeys: string[]; baselineEvidenceIds: string[] }
  updatedAt: string; actor: 'singleAdministrator'
}
export type AdviceReviewWrite = Omit<AdviceReview, 'adviceId' | 'revision' | 'updatedAt' | 'actor'> & { expectedRevision: number }
export interface Artifact {
  id: string; sessionId: string; taskId: string; resultRevision: number; runId: string; templateVersion: 1; format: 'markdown' | 'html'; mediaType: string; contentHash: string; createdAt: string; scope: BusinessScope | null; evidenceIds: string[]; partial: boolean; content: string
}
