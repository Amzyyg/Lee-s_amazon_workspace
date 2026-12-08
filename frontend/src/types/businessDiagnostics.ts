// Business diagnostics cockpit (经营诊断) wire types. Contract: docs/business-diagnostics.md (FINAL) and
// backend/Modules/BusinessDiagnosticsContracts.cs. Money/count values stay decimal strings (null = unknown, "0" = real
// zero); ratios are JSON numbers as decimal fractions (0.05 = 5 %), null when the denominator is zero or unknown.
import type { Conversion, DisplayCurrency } from './currency'

export const BD_LEVELS = ['campaign', 'adGroup', 'target', 'searchTerm'] as const
export type BdLevel = (typeof BD_LEVELS)[number]
export const BD_AD_TYPES = ['all', 'SP', 'SB', 'SD'] as const
export type BdAdType = (typeof BD_AD_TYPES)[number]
export const BD_FAMILIES = ['all', 'keyword', 'productTarget'] as const
export type BdFamily = (typeof BD_FAMILIES)[number]
export const BD_SEGMENTS = ['recent7', 'previous7', 'earlier16'] as const
export type BdSegmentCode = (typeof BD_SEGMENTS)[number]
export const BD_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const
export type BdSeverity = (typeof BD_SEVERITIES)[number]
export const BD_EVIDENCE = ['confirmedContribution', 'suspected', 'insufficient'] as const
export type BdEvidenceState = (typeof BD_EVIDENCE)[number]
export const BD_TREND_CLASSES = ['persistentPoor', 'recentDeterioration', 'recovering', 'stable', 'insufficient'] as const
export type BdTrendClass = (typeof BD_TREND_CLASSES)[number]
export const BD_ASSOCIATION = ['exclusive', 'mixed', 'unrelated', 'unknown'] as const
export type BdAssociationStatus = (typeof BD_ASSOCIATION)[number]
export const BD_COVERAGE_STATES = ['complete', 'partial', 'unavailable', 'noRecord'] as const
export type BdCoverageState = (typeof BD_COVERAGE_STATES)[number]
export const BD_COMPLETENESS = ['complete', 'partial', 'unavailable'] as const
export type BdCompleteness = (typeof BD_COMPLETENESS)[number]
export const BD_BASELINE_STATES = ['missing', 'zero', 'negative', 'positive'] as const
export type BdBaselineState = (typeof BD_BASELINE_STATES)[number]
export const BD_SELLABLE_STATES = ['finite', 'infinite', 'missing'] as const
export type BdSellableState = (typeof BD_SELLABLE_STATES)[number]
export const BD_OPERAND_UNITS = ['money', 'count', 'ratio', 'days', 'percentPoint'] as const
export type BdOperandUnit = (typeof BD_OPERAND_UNITS)[number]

export const BD_METRIC_KEYS = [
  'units', 'orders', 'sales', 'actualSales', 'netProfit', 'adSpend', 'adSales', 'clicks', 'impressions', 'adOrders',
  'refunds', 'refundAmount', 'returns',
] as const
export type BdMetricKey = (typeof BD_METRIC_KEYS)[number]
export const BD_RATIO_KEYS = [
  'netMargin', 'acos', 'adCostOfSales', 'ctr', 'cvr', 'cpc', 'cpa', 'realizedSalesPerUnit', 'netProfitPerUnit',
  'adSpendPerUnit', 'refundRate', 'returnRate',
] as const
export type BdRatioKey = (typeof BD_RATIO_KEYS)[number]

/** Contract bounds used by the client before a request is sent. */
export const BD_ASIN_MAX = 64
export const BD_TOP_RISK_MAX = 12
export const BD_DEFAULT_PAGE_SIZE = 50

export interface BdWindow {
  start: string
  end: string
  days: number
}

export interface BdChange {
  current: string | null
  previous: string | null
  delta: string | null
  /** Fraction; only when the baseline is a known positive value. */
  relativeChange: number | null
  baselineState: BdBaselineState
  deltaState: 'present' | 'missing'
}

export interface BdCoverage {
  state: BdCoverageState
  expectedDays: number
  presentDays: number
  missingDates: string[]
  reasonCodes: string[]
}

export type BdMetrics = Record<BdMetricKey, string | null> & {
  ratios: Record<BdRatioKey, number | null>
  coverage: BdCoverage
  provenance: string
}

export interface BdWindowMetrics {
  window: BdWindow
  metrics: BdMetrics
}

export type BdSegments = Partial<Record<BdSegmentCode, BdWindowMetrics>>

export interface BdWindows {
  yesterday: BdWindow
  previousDay: BdWindow
  previousWeekSameDay: BdWindow
  d7: BdWindow
  d14: BdWindow
  d30: BdWindow
  recent7: BdWindow
  previous7: BdWindow
  earlier16: BdWindow
  trend30: BdWindow
  adAttributionNote: string
}

export interface BdComparison {
  baseline: BdWindowMetrics
  changes: Record<string, BdChange>
}

export interface BdComparisons {
  previousDay: BdComparison
  previousWeekSameDay: BdComparison
}

export interface BdTrendPoint {
  date: string
  segment: BdSegmentCode
  units: string | null
  sales: string | null
  actualSales: string | null
  netProfit: string | null
  adSpend: string | null
  campaignAdSpend: string | null
  campaignAdSpendProvenance: string
  adSales: string | null
  clicks: string | null
  adOrders: string | null
  refundAmount: string | null
  state: 'present' | 'missing'
  reasonCodes: string[]
}

export interface BdOperand {
  name: string
  label: string
  value: string | null
  unit: BdOperandUnit
}

export interface BdDrill {
  endpoint: string
  level: string
  parameters: Record<string, string | null>
}

export interface BdFinding {
  code: string
  group: string
  severity: BdSeverity
  evidenceState: BdEvidenceState
  title: string
  detail: string
  window: BdWindow
  operands: BdOperand[]
  threshold: string | null
  caveat: string | null
  action: { code: string; label: string } | null
  drill: BdDrill | null
  reasonCodes: string[]
}

export interface BdBridgeLine {
  code: string
  label: string
  amount: string | null
  kind: string
  evidenceState: BdEvidenceState
  change: BdChange
  caveat: string | null
}

export interface BdProfitBridge {
  current: BdWindow
  baseline: BdWindow
  convention: { state: string; netProfitIncludesAdSpend: boolean | null; basis: string; caveat: string }
  lines: BdBridgeLine[]
  unitEconomics: {
    units: BdChange
    realizedSalesPerUnit: BdChange
    netProfitPerUnit: BdChange
    adSpendPerUnit: BdChange
    volumeEffect: string | null
    unitEconomicsEffect: string | null
    reconciled: boolean
    interpretation: string
    caveat: string
  }
  scenario: {
    code: string
    adSpendDelta: string | null
    profitChangeBeforeAdMovement: string | null
    profitChangeAfterAdMovement: string | null
    assumption: string
    caveat: string
  }
  unallocatedResidual: {
    label: string
    formula: string
    amount: string | null
    alternativeFormula: string
    alternativeAmount: string | null
    evidenceState: BdEvidenceState
    deductionClaimed: boolean
    reason: string
    caveat: string
    reasonCodes: string[]
  }
}

export interface BdShop {
  sourceAccount: string
  marketId: string
  label: string | null
  shopName: string | null
  marketName: string | null
  siteCode: string | null
  countryName: string | null
  region: string | null
  regionState: string
  currency: string | null
  currencyReason: string | null
}

export interface BdAi {
  status: string
  nextVersion: boolean
  available: boolean
  reason: string
  reservedCapabilities: string[]
}

export interface BdSource {
  sales: string
  ads: string
  stock: string
  coverage: string
  shops: string
  exchangeRates: string
}

export interface BdPublication {
  salesAsOf: string | null
  adsAsOf: string | null
  stockAsOf: string | null
  note: string
}

export interface BdQueryEcho {
  route: 'dashboard' | 'asin' | 'advertising'
  sourceAccount: string
  marketId: string
  shop: BdShop
  asin: string | null
  endDate: string
  businessDate: string
  displayCurrency: string
  level: string | null
  adType: string | null
  campaignId: string | null
  adGroupId: string | null
  targetFamily: string | null
  targetId: string | null
  page: number | null
  pageSize: number | null
}

export interface DiagnosticsOptions {
  businessDate: string
  timeZone: string
  defaultEndDate: string
  lastCompleteDay: string
  endDateRule: string
  selectionPolicy: { mode: string; multiSelect: boolean; mixedScopeSum: boolean; note: string }
  ai: BdAi
  currencies: {
    state: 'available' | 'unavailable'
    modes: DisplayCurrency[]
    default: DisplayCurrency
    rateAsOf: string | null
    rateSource: string | null
    unavailableReason: string | null
  }
  shops: BdShop[]
  shopCount: number
  generatedAt: string
  source: BdSource
  warnings: string[]
}

/** Fields every scoped response shares. */
export interface BdEnvelope {
  queryEcho: BdQueryEcho
  generatedAt: string
  businessDate: string
  endDate: string
  source: BdSource
  publication: BdPublication
  coverage: BdCoverage
  completeness: BdCompleteness
  conversion: Conversion
  warnings: string[]
  ai: BdAi
}

export interface BdIssueGroup {
  code: string
  group: string
  severity: BdSeverity
  title: string
  asinCount: number
  evidenceState: BdEvidenceState
  caveat: string | null
}

export interface BdRiskCandidate {
  asin: string
  title: string | null
  imageUrl: string | null
  severity: BdSeverity
  score: number
  findingCodes: string[]
  assessed: boolean
  evidenceState: BdEvidenceState
  netProfit7: string | null
  netMargin7: number | null
  units7: string | null
  sales7: string | null
  available: string | null
  sellableDays: string | null
  sellableDaysState: BdSellableState
  clicks7: string | null
  adSpend7: string | null
  reasonCodes: string[]
  drill: BdDrill
}

export interface DiagnosticsDashboard extends BdEnvelope {
  windows: BdWindows
  yesterday: BdWindowMetrics
  comparisons: BdComparisons
  trend30: BdTrendPoint[]
  adContext: { campaignGrain: BdWindowMetrics | null; asinGrain: BdWindowMetrics | null; note: string }
  profitBridge: BdProfitBridge
  summary: {
    issueGroups: BdIssueGroup[]
    assessedAsins: number
    unassessableAsins: number
    spendCaveat: string
    reasonCodes: string[]
  }
  risks: {
    top: BdRiskCandidate[]
    totalAssessed: number
    totalUnassessable: number
    truncated: boolean
    rankingNote: string
  }
}

export interface BdAssociation {
  status: BdAssociationStatus
  asinCount: number
  asins: string[]
  caveat: string | null
}

export interface BdTrendSegment {
  code: BdSegmentCode
  window: BdWindow
  metrics: BdMetrics
  comparable: boolean
  poorState: string
  reasonCodes: string[]
}

export interface BdTrend {
  classification: BdTrendClass
  evidenceState: BdEvidenceState
  segments: BdTrendSegment[]
  ratioChanges: Record<string, BdChange>
  reasonCodes: string[]
  caveat: string
}

export interface BdCampaignRoot {
  campaignId: string
  adType: string
  campaignName: string | null
  /** Source currency of the campaign rows (not the display currency). */
  currency: string | null
  association: BdAssociation
  groups: number | null
  spend7: string | null
  clicks7: string | null
  adOrders7: string | null
  impressions7: string | null
  ctr7: number | null
  cvr7: number | null
  coverage: BdCoverage
  caveat: string
  drill: BdDrill
}

/** Aging buckets of the stock snapshot, in the contract order (days since the unit arrived). */
export const BD_AGING_KEYS = ['age0To30', 'age31To60', 'age61To90', 'age91To180', 'ageOver180'] as const
export type BdAgingKey = (typeof BD_AGING_KEYS)[number]
export const BD_AGING_STATES = ['complete', 'partial', 'unavailable'] as const
export type BdAgingState = (typeof BD_AGING_STATES)[number]

export interface BdAgingBucket {
  key: BdAgingKey
  minDays: number
  /** null = open ended (180+). */
  maxDays: number | null
  /** null = unknown (never 0). */
  quantity: string | null
  /** Fraction of the aging denominator, null when unknown. Never normalised by the client. */
  ratio: number | null
}

export interface BdStockAging {
  state: BdAgingState
  /** available + reserved (inbound is not part of it). */
  denominator: string | null
  bucketTotal: string | null
  balanceDifference: string | null
  buckets: BdAgingBucket[]
  reasonCodes: string[]
}

export const BD_PROFIT_CLASSES = ['beforeAdsNonPositive', 'adSpendExceedsContribution', 'profitable', 'breakEven', 'insufficient'] as const
export type BdProfitClass = (typeof BD_PROFIT_CLASSES)[number]

/**
 * Primary accounting branch of the ASIN loss diagnosis (recent7 vs previous7). Net profit is final after ALL expenses
 * (ads and refunds included); profitBeforeAds = netProfit + the absolute same-ASIN ad spend (an add-back, no second subtraction).
 */
export interface BdProfitDiagnosis {
  window: BdWindow
  baselineWindow: BdWindow
  classification: BdProfitClass
  evidenceState: BdEvidenceState
  netProfit: string | null
  adSpend: string | null
  profitBeforeAds: string | null
  /** adSpend / GMV (NOT ACoS), fraction. */
  adSpendShare: number | null
  netProfitPerUnit: number | null
  profitBeforeAdsPerUnit: number | null
  changes: {
    netProfit: BdChange
    profitBeforeAds: BdChange
    adSpend: BdChange
    realizedSalesPerUnit: BdChange
    refundAmount: BdChange
  }
  reasonCodes: string[]
}

export interface BdStock {
  region: string | null
  regionState: string
  available: string | null
  availableState: string
  asOf: string | null
  asOfKind: string
  dailyUnits3: string | null
  dailyUnits7: string | null
  dailyUnits14: string | null
  weightedDailyUnits: string | null
  /** Inbound (in transit) units; null when the reply does not carry it (never 0). */
  inbound: string | null
  /** Reserved units; null when the reply does not carry it (never 0). */
  reserved: string | null
  /** Null when the reply carries no aging block at all (an older runtime): shown as unavailable. */
  aging: BdStockAging | null
  sellableDays: string | null
  sellableDaysState: BdSellableState
  units7: string | null
  units14: string | null
  units30: string | null
  lowStock: boolean | null
  slowStock: boolean | null
  noSalesWithStock: boolean | null
  denominatorMarkets: string[]
  denominatorState: string
  definition: string
  caveat: string
  reasonCodes: string[]
  linkedAnomaly: { endpoint: string; section: string; parameters: Record<string, string | null>; reason: string }
}

export interface DiagnosticsAsin extends BdEnvelope {
  identity: {
    sourceAccount: string
    marketId: string
    asin: string
    title: string | null
    imageUrl: string | null
    imageState: string
    region: string | null
    regionState: string
    shop: BdShop
  }
  windows: BdWindows
  trend30: BdTrendPoint[]
  performance: {
    d7: BdWindowMetrics
    d14: BdWindowMetrics
    d30: BdWindowMetrics
    segments: BdSegments
    comparisons: BdComparisons
  }
  findings: BdFinding[]
  /** Null when the reply carries no profitDiagnosis (an older runtime): the loss diagnosis is shown as unavailable. */
  profitDiagnosis: BdProfitDiagnosis | null
  profitBridge: BdProfitBridge
  stock: BdStock
  advertising: {
    asinGrain: BdWindowMetrics | null
    segments: BdSegments
    trend: BdTrend
    campaignRoots: BdCampaignRoot[]
    provenance: string
    caveat: string
  }
}

export interface BdAdIdentity {
  level: string
  key: string
  sourceAccount: string
  marketId: string
  adType: string
  campaignId: string | null
  adGroupId: string | null
  targetFamily: string | null
  targetId: string | null
  keywordId: string | null
  searchTerm: string | null
  normalizedSearchTerm: string | null
  reportKind: string | null
  /** Source currency of this exact report identity (not the display currency). */
  currency: string | null
}

export interface BdAdLabels {
  campaignName: string | null
  adGroupName: string | null
  targetText: string | null
  matchType: string | null
  targetingType: string | null
  origin: string | null
  searchTerm: string | null
}

export interface BdAdChild {
  identity: BdAdIdentity
  labels: BdAdLabels
  metrics: { d7: BdWindowMetrics; d14: BdWindowMetrics; d30: BdWindowMetrics; segments: BdSegments }
  trend: BdTrend
  association: BdAssociation
  coverage: BdCoverage
  drill: BdDrill | null
}

export interface DiagnosticsAdvertising extends BdEnvelope {
  parent: {
    level: string
    identity: BdAdIdentity
    labels: BdAdLabels
    association: BdAssociation
    coverage: BdCoverage
    note: string
  }
  children: BdAdChild[]
  page: number
  pageSize: number
  total: number
  count: number
  totals: { d7: BdWindowMetrics; d14: BdWindowMetrics; d30: BdWindowMetrics; additive: boolean; note: string }
}

// ---- requests ----

export interface DiagnosticsScopeQuery {
  sourceAccount: string
  marketId: string
  /** null = server default (last complete Asia/Shanghai day). */
  endDate: string | null
  displayCurrency: DisplayCurrency
}

export interface DiagnosticsAsinQuery extends DiagnosticsScopeQuery {
  asin: string
}

export interface DiagnosticsAdQuery extends DiagnosticsAsinQuery {
  level: BdLevel
  adType: BdAdType
  campaignId: string | null
  adGroupId: string | null
  targetFamily: BdFamily
  targetId: string | null
  page: number
  pageSize: number
}
