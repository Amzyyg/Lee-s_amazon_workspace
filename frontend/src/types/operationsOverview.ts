// Operations Overview contract (docs/frontend-design/amazon-redesign/API-CONTRACT.md "Operations period" and
// "Monthly operating progress"). Every amount, quantity and ratio is an exact decimal string or null; the client never
// recomputes facts, totals or share denominators.

export type OpsCategory = 'all' | 'hose' | 'tools'
export type OpsShop = 'all' | '01' | '12'
export type OpsDataStatus = 'available' | 'partial' | 'empty'

export const OPS_CATEGORIES: readonly OpsCategory[] = ['all', 'hose', 'tools']
export const OPS_SHOPS: readonly OpsShop[] = ['all', '01', '12']
export const OPS_DATA_STATUSES: readonly OpsDataStatus[] = ['available', 'partial', 'empty']

export interface OpsMetrics {
  sales: string | null
  netProfit: string | null
  netProfitRate: string | null
  units: string | null
  adSpend: string | null
  tacos: string | null
}

export interface OpsDistributionMetrics extends OpsMetrics {
  unitsShare: string | null
  salesShare: string | null
  netProfitShare: string | null
}

export interface OpsCoverage {
  startDate: string | null
  endDate: string | null
  missingDates: string[]
}

export interface OpsOwner {
  name: string
  sales: string | null
}

export interface OpsPeriodRequest {
  startDate: string
  endDate: string
  category: OpsCategory
  shop: OpsShop
  owner: string
}

export interface OpsTrendPoint {
  date: string
  sales: string | null
  netProfit: string | null
  netProfitRate: string | null
}

export interface OpsSiteRow {
  id: string
  shop: '01' | '12'
  siteCode: string
  siteName: string
  metrics: OpsDistributionMetrics
}

export interface OpsCategoryRow {
  id: string
  group: 'hose' | 'tools'
  label: string
  metrics: OpsDistributionMetrics
}

export interface OpsPeriodResponse {
  filters: OpsPeriodRequest
  currency: 'CNY'
  dataStatus: OpsDataStatus
  summary: OpsMetrics
  trend: OpsTrendPoint[]
  sites: OpsSiteRow[]
  categories: OpsCategoryRow[]
  owners: OpsOwner[]
  coverage: OpsCoverage
  warnings: string[]
}

export interface OpsMonthlyRequest {
  month: string
  category: OpsCategory
  shop: OpsShop
}

export type OpsComparisonState = 'completePeriod' | 'toDateProgress' | 'notStarted'
export type OpsAssignmentStatus = 'assigned' | 'unassigned' | 'ambiguous'
export type OpsActualState = 'complete' | 'partialCoverage' | 'unknown' | 'notParticipating' | 'notStarted'
export type OpsTargetsStatus = 'not_configured' | 'partial' | 'configured' | 'not_applicable'
export type OpsPersonnelStatus = 'available' | 'missing' | 'partial'

export const OPS_COMPARISON_STATES: readonly OpsComparisonState[] = ['completePeriod', 'toDateProgress', 'notStarted']
export const OPS_ASSIGNMENT_STATUSES: readonly OpsAssignmentStatus[] = ['assigned', 'unassigned', 'ambiguous']
export const OPS_ACTUAL_STATES: readonly OpsActualState[] = ['complete', 'partialCoverage', 'unknown', 'notParticipating', 'notStarted']
export const OPS_TARGETS_STATUSES: readonly OpsTargetsStatus[] = ['not_configured', 'partial', 'configured', 'not_applicable']
export const OPS_PERSONNEL_STATUSES: readonly OpsPersonnelStatus[] = ['available', 'missing', 'partial']

export interface OpsGoalMetrics extends OpsMetrics {
  salesTarget: string | null
  netProfitTarget: string | null
  salesCompletionRate: string | null
  netProfitCompletionRate: string | null
}

export interface OpsOperator {
  id: string
  name: string
  assignmentStatus: OpsAssignmentStatus
  hasMonthlyTarget: boolean
  targetScopeMatches: boolean
  actualState: OpsActualState
  /** Known operating subtotal; never a full actual and never divided by a goal. */
  knownActuals: { sales: string | null; netProfit: string | null }
  metrics: OpsGoalMetrics
}

export interface OpsMonthlyResponse {
  filters: OpsMonthlyRequest
  currency: 'CNY'
  actualRange: { startDate: string; endDate: string } | null
  comparisonState: OpsComparisonState
  dataStatus: OpsDataStatus
  overall: OpsGoalMetrics
  operators: OpsOperator[]
  targetsStatus: OpsTargetsStatus
  personnelStatus: OpsPersonnelStatus
  coverage: OpsCoverage
  warnings: string[]
}

/** Synthetic monthly buckets for facts not uniquely assigned to the current monthly target roster. */
export const OPS_UNASSIGNED_ID = '__unassigned__'
export const OPS_AMBIGUOUS_ID = '__ambiguous__'
