// JEV search-term judgement contracts (backend/Modules/JevJudgementQueries.cs + JevJudgementContracts.cs).
//
// Two INDEPENDENT screening columns over already published search-term evidence: semantic relevance and a data-based
// assessment. Both are JEV screening labels, not confirmed profit/loss, not a bid change, not a negative keyword and not
// a launch decision. Every value here comes from the server; the client only displays, chooses a scope/ASIN/model and
// sends exact original spellings.
import type { CampaignAddress, TermWindowId } from './adsWorkflow'
import type { TargetFamily } from './adsWorkflow'

export type JevKind = 'semantic' | 'data'
export type JevSemanticLabel = 'relevant' | 'irrelevant' | 'uncertain'
export type JevDataLabel = 'conversionSupported' | 'wasteRisk' | 'mixed' | 'insufficientEvidence'
export type JevLabel = JevSemanticLabel | JevDataLabel

export type JevDecisionStatus = 'judged' | 'cached' | 'gated' | 'failed' | 'missing'
export interface JevUsage {
  inputTokens: number | null
  outputTokens: number | null
}
export interface JevDecision {
  kind: JevKind
  status: JevDecisionStatus
  label: JevLabel | null
  /** The confidence the model returned for THIS decision (0..1); null when the label is a code gate. */
  confidence: number | null
  probabilities: Record<string, number> | null
  /** model | cache | noTitleEvidence | noUsableData | timeout | transport | httpStatus | malformed | ... */
  origin: string | null
  requestedModel: string | null
  returnedModel: string | null
  reason: string | null
  resultId: string | null
  judgedAt: string | null
  usage: JevUsage | null
  fromCache: boolean
}

export interface JevCoverage {
  state: 'complete' | 'partial' | 'unavailable'
  expectedDays: number
  coveredDays: number
  missingDates: string[]
}
export type JevCellState = 'present' | 'noRecord' | 'uncovered'
export interface JevWindowEvidence {
  key: TermWindowId | 'd60'
  start: string
  end: string
  coverage: JevCoverage
  state: JevCellState
  /** Native currency of this window's monetary figures; null when unknown or mixed. */
  currency: string | null
  currencyMixed: boolean
  /** At least one row had a missing/blank currency: money is unknown even beside one known code. */
  currencyUnknown: boolean
  rowCount: number
  /** Decimal strings from the server; null means unknown, never a fabricated zero. */
  metrics: Record<string, string | null> | null
}
export interface JevTermResult {

  term: string
  termKey: string
  windows: JevWindowEvidence[]
  exclusions: { otherAsinGroups: number; unknownAsinGroups: number }
  semantic: JevDecision
  data: JevDecision
}

export interface JevWindowDefinition {
  key: TermWindowId | 'd60'
  start: string
  end: string
}
export interface JevSiteEvidence {
  marketId: string
  marketName: string | null
  countryCode: string | null
  countryKnown: boolean
}
export interface JevProductEvidence {
  asin: string
  titles: Array<{ title: string; source: string; date: string | null }>
  site: JevSiteEvidence
}
export interface JevOptions {
  available: boolean
  jevStatus: string
  settingsPath: string
  scope: JevScopeEcho
  timezone: string
  anchorDate: string
  maxTermsPerRequest: number
  windows: JevWindowDefinition[]
  /** Exact resolved report source identity of this scope (empty when the scope has no published search terms). */
  source: { sourceAccount: string; adType: string }
  asin: {
    state: string
    resolution: string | null
    selectedAsin: string | null
    choices: string[]
    reason: string | null
  }
  models: JevModelOption[]
  unsupported: Array<{ credentialId: string; channel: string; model: string; reason: string | null; reasonText: string | null }>
  warnings: string[]
}
export interface JevModelOption {
  credentialId: string
  channel: string
  model: string
  provider: 'typesafe' | 'emrank'
  endpoint: string
  priority: number
  selectedByDefault: boolean
}
export interface JevScopeEcho {
  marketId: string
  campaignId: string
  startDate: string
  endDate: string
  adGroupId: string | null
  targetFamily: TargetFamily | null
  targetId: string | null
}
export interface JevAttribution {
  associatedGroups: number
  associatedCampaigns: number
  mixedAsinGroups: number
  mixedAsinCampaigns: number
  otherAsinGroups: number
  unknownAsinGroups: number
  mixedAsinWarning: boolean
}
export interface JevResponse {
  scope: JevScopeEcho
  model: { credentialId: string; channel: string; model: string; provider: string; endpoint: string; requestedModel: string }
  asin: { selected: string; resolution: string | null; choices: string[]; sourceAccount: string; adType: string }
  /** ASIN/title-source/site evidence the model actually received. */
  product: JevProductEvidence
  /** Projection warnings recorded by the collector for the relevant codes/days. */
  coverageWarnings: string[]
  attribution: JevAttribution
  windows: Array<{ key: TermWindowId | 'd60'; start: string; end: string; coverage: JevCoverage }>
  terms: JevTermResult[]
  partial: boolean
  persisted: 'notRequested' | 'saved' | 'notNeeded' | 'failed'
  fee: { state: string; charged: string; note: string | null }
  warnings: string[]
  failedCodes: Array<{ term: string; kind: JevKind; code: string }>
}

/** One explicit judgement request. The client never sends metrics, titles, prompts, endpoints or keys. */
export interface JevJudgeRequest {
  address: CampaignAddress
  adGroupId: string | null
  targetFamily: TargetFamily | null
  targetId: string | null
  /** null is allowed for options/lookup only; judge requires an explicit ASIN. */
  asin: string | null
  credentialId: string | null
  /** Exact trimmed original spellings; at most `maxTermsPerRequest` per call. */
  terms: string[]
}

export const JEV_SEMANTIC_LABELS: readonly JevSemanticLabel[] = ['relevant', 'irrelevant', 'uncertain']
export const JEV_DATA_LABELS: readonly JevDataLabel[] = [
  'conversionSupported',
  'wasteRisk',
  'mixed',
  'insufficientEvidence',
]
