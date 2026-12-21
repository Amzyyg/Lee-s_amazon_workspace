// Performance Management (目标管理 › 业绩管理) wire contracts for /api/performance-goals.
// Every monetary amount and rate is an invariant decimal STRING in CNY (or null when unset/unknown), never a JS number.

export type PgCurrency = 'CNY'
export type PgPeriodMode = 'month' | 'quarter' | 'year'
export type PgQuarter = 1 | 2 | 3 | 4
export type PgTargetState = 'unset' | 'partial' | 'complete' | 'conflict'
export type PgActualState = 'notStarted' | 'unknown' | 'partialCoverage' | 'complete'
export type PgPaceState = 'notStarted' | 'noTarget' | 'completed' | 'ahead' | 'onTrack' | 'behind'
export type PgListingMatchKind = 'sku' | 'asin' | 'unmatched' | 'listingOnly'

export const PG_UNASSIGNED_OPERATOR = '__unassigned__'

export interface PgContext {
  currency: PgCurrency
  timeZone: string
  today: string
  lastElapsedDay: string
  defaultYear: number
  defaultQuarter: PgQuarter
  defaultMonth: number
  minYear: number
  maxYear: number
  availableYears: number[]
}

export interface PgPeriod {
  mode: PgPeriodMode
  year: number
  quarter: PgQuarter | null
  month: number | null
  startDate: string
  endDate: string
  lastElapsedDay: string
  actualFrom: string | null
  actualTo: string | null
  elapsedDays: number
  totalDays: number
  remainingDays: number
  timeProgressRate: string
}

export interface PgMetric {
  target: string | null
  targetState: PgTargetState
  actual: string | null
  knownActual: string | null
  actualState: PgActualState
  completionRate: string | null
  paceState: PgPaceState | null
  dailyRequired: string | null
}

export interface PgTotals {
  sales: PgMetric
  profit: PgMetric
  netProfitRate: string | null
  targetProfitRate: string | null
  dailyRequiredSales: string | null
  dailyRequiredProfit: string | null
}

export interface PgMonthBreakdown {
  month: number
  sales: PgMetric
  profit: PgMetric
}

export interface PgOperatorRow {
  operator: string
  displayName: string
  personId: string | null
  isUnassigned: boolean
  listingCount: number
  totals: PgTotals
}

export interface PgRosterName {
  operator: string
  listingCount: number
  isNew: boolean
}

export interface PgQuarterRoster {
  year: number
  quarter: PgQuarter
  rosterRevision: string
  active: PgRosterName[]
  removed: PgRosterName[]
  candidates: PgRosterName[]
}

export interface PgOverview {
  currency: PgCurrency
  period: PgPeriod
  team: PgTotals
  listingCount: number
  rosters: PgQuarterRoster[]
  months: PgMonthBreakdown[]
  operators: PgOperatorRow[]
  warnings: string[]
}

export type PgOverviewQuery =
  | { mode: 'month'; year: number; month: number }
  | { mode: 'quarter'; year: number; quarter: PgQuarter }
  | { mode: 'year'; year: number }

export interface PgListingRow {
  sourceAccount: string
  storeName: string | null
  site: string | null
  marketId: string | null
  listingId: string | null
  sku: string | null
  asin: string | null
  title: string | null
  salesState: string | null
  matchKind: PgListingMatchKind
  units: number | null
  sales: string | null
  profit: string | null
  knownSales: string | null
  knownProfit: string | null
  netProfitRate: string | null
}

export interface PgOperatorListings {
  currency: PgCurrency
  period: PgPeriod
  operator: string
  displayName: string
  listingCount: number
  totals: PgTotals
  rows: PgListingRow[]
  limit: number
  offset: number
  total: number
  warnings: string[]
}

export type PgOperatorListingsQuery = PgOverviewQuery & {
  operator: string
  limit: number
  offset: number
}

export interface PgSheetCell {
  month: number
  salesTarget: string | null
  profitTarget: string | null
  conflicted: boolean
}

export interface PgPrevActual {
  year: number
  quarter: PgQuarter
  sales: string | null
  profit: string | null
  knownSales: string | null
  knownProfit: string | null
  netProfitRate: string | null
  actualState: PgActualState
}

export interface PgSheetRow {
  operator: string
  personId: string | null
  planRevision: string
  listingCount: number
  prevActual: PgPrevActual
  months: PgSheetCell[]
}

export interface PgQuarterSheet {
  year: number
  quarter: PgQuarter
  prevYear: number
  prevQuarter: PgQuarter
  currency: PgCurrency
  months: number[]
  roster: PgQuarterRoster
  rows: PgSheetRow[]
  availableRows: PgSheetRow[]
  warnings: string[]
}

export interface PgQuarterSheetQuery {
  year: number
  quarter: PgQuarter
}

export interface PgSheetSaveCell {
  month: number
  salesTarget: string | null
  profitTarget: string | null
}

export interface PgSheetSaveRow {
  operator: string
  planRevision: string
  months: PgSheetSaveCell[]
}

export interface PgSheetSaveRoster {
  rosterRevision: string
  add: string[]
  remove: string[]
}

export interface PgSheetSaveBody {
  note: string | null
  rows: PgSheetSaveRow[]
  roster?: PgSheetSaveRoster
}

export interface PgSavedRevision {
  operator: string
  personId: string
  planRevision: string
}

export interface PgSheetSaveResponse {
  year: number
  quarter: PgQuarter
  savedOperators: number
  savedMonths: number
  rosterRevision: string
  savedRosterChanges: number
  revisions: PgSavedRevision[]
  warnings: string[]
}

// ---------------------------------------------------------------- audit
export interface PgAuditRow {
  auditId: number
  occurredAt: string
  actor: string
  action: string
  year: number | null
  month: number | null
  personId: string | null
  personDisplayName: string | null
  relatedPersonId: string | null
  relatedPersonDisplayName: string | null
  revision: number | null
  reason: string | null
  before: unknown
  after: unknown
}

export interface PgAudit {
  rows: PgAuditRow[]
  page: number
  offset: number
  hasMore: boolean
  filters: { year: number | null; personId: string | null; action: string | null }
  actions: string[]
  notes: string[]
}

export interface PgAuditQuery {
  year?: number | null
  operator?: string
  personId?: string
  action?: string
  limit: number
  offset: number
}

// ---------------------------------------------------------------- 409 conflict context helpers
export type PgConflictCode = 'staleRevision' | 'staleRosterRevision' | 'duplicateTargetIdentity'

export interface PgConflictInfo {
  code: PgConflictCode
  operator: string | null
  currentRevision: string | null
  year?: number | null
  quarter?: PgQuarter | null
  currentRosterRevision?: string | null
  detail: string | null
}
