// Daily Operating Review wire types. Contract: backend/Modules/DailyReviewContracts.cs (camelCase on the wire).
// Money/count values stay decimal strings (null = unknown, "0" = real zero); DrValue / table cell values are strings in
// their declared unit (ratio strings are fractions); planning observedAdShare and loss shares are JSON-number fractions.
// Every branch decision (node state, sales/profit state, comparisons, planning, loss state) is made by the server; the
// client only displays, links and de-duplicates.
import type { BdQueryEcho, BdStock, BdWindow, BdWindowMetrics } from './businessDiagnostics'
import type { Conversion, DisplayCurrency } from './currency'

export const DR_ROUTES = ['screening', 'asin', 'advertising'] as const
export type DrRoute = (typeof DR_ROUTES)[number]
export const DR_LEVELS = ['campaign', 'target', 'searchTerm'] as const
export type DrLevel = (typeof DR_LEVELS)[number]
export const DR_NODE_STATES = ['triggered', 'clear', 'candidate', 'insufficient', 'notApplicable', 'notLoaded'] as const
export type DrNodeState = (typeof DR_NODE_STATES)[number]
export const DR_LANES = ['sales', 'profit', 'advertising'] as const
export type DrLane = (typeof DR_LANES)[number]
export const DR_SALES_STATES = ['normal', 'low', 'unknown'] as const
export type DrSalesState = (typeof DR_SALES_STATES)[number]
export const DR_PROFIT_STATES = ['profit', 'loss', 'breakeven', 'unknown'] as const
export type DrProfitState = (typeof DR_PROFIT_STATES)[number]
export const DR_COMPARISONS = ['higher', 'equal', 'lower', 'unknown'] as const
export type DrComparison = (typeof DR_COMPARISONS)[number]
export const DR_LOSS_STATES = ['refund', 'refundAndAdvertising', 'advertising', 'pricingCandidate', 'breakeven', 'notLoss', 'insufficient'] as const
export type DrLossState = (typeof DR_LOSS_STATES)[number]
/** Known display units; any other unit string is shown as plain text. */
export const DR_UNITS = ['money', 'count', 'ratio', 'days', 'text'] as const
export type DrUnit = (typeof DR_UNITS)[number]

/** Screening cohort bound of the contract (rows are at most this many; totalRows is the true cohort size). */
export const DR_SCREEN_MAX = 2000

export interface DrQueryEcho extends Omit<BdQueryEcho, 'route'> {
  route: DrRoute
}

/** yesterday = the analysis day; d7/d14 are the days BEFORE it (the baseline never includes the analysis day). */
export interface DrWindows {
  yesterday: BdWindow
  d7: BdWindow
  d14: BdWindow
  baselineIncludesAnalysisDay: false
}

export interface DrValue {
  key: string
  label: string
  value: string | null
  unit: string
}

export interface DrAction {
  key: string
  label: string
}

export interface DrNode {
  id: string
  lane: DrLane
  title: string
  state: DrNodeState
  detail: string
  parents: string[]
  operands: DrValue[]
  tableIds: string[]
  action: DrAction | null
}

export interface DrColumn {
  key: string
  label: string
  unit: string
}

export interface DrDrill {
  level: string
  adType: string
  campaignId: string
  adGroupId: string | null
  targetFamily: string | null
  targetId: string | null
}

export interface DrEntity {
  adType: string
  campaignId: string
  adGroupId: string | null
  targetFamily: string | null
  targetId: string | null
  searchTerm: string | null
  matchType: string | null
  currency: string | null
  association: string
}

export interface DrTableRow {
  key: string
  label: string
  values: Record<string, string | null>
  state: string
  note: string | null
  identity: DrEntity | null
  drill: DrDrill | null
}

export interface DrTable {
  id: string
  title: string
  grain: string
  columns: DrColumn[]
  rows: DrTableRow[]
  note: string
}

export interface DrPlanning {
  observedAdShare: number | null
  observedOrganicOrders7: string | null
  targetAdOrders: string | null
  requiredClicks: string | null
  requiredImpressions: string | null
  clickGap: string | null
  impressionGap: string | null
  state: string
  definition: string
  reasonCodes: string[]
}

export interface DrSummary {
  asin: string
  title: string | null
  imageUrl: string | null
  currency: string | null
  yesterday: BdWindowMetrics
  /** Full-period sums of the 7 days before the analysis day (not a daily average). */
  d7: BdWindowMetrics
  d14: BdWindowMetrics
  /** Explicit D7 daily units (server-computed). */
  dailyUnits7: string | null
  realizedPrice: string | null
  baselinePrice: string | null
  salesState: DrSalesState
  profitState: DrProfitState
  cvrComparison: DrComparison
  priceComparison: DrComparison
  planning: DrPlanning
}

export interface DrLoss {
  state: DrLossState
  netProfit: string | null
  refundAmount: string | null
  adSpend: string | null
  afterRefund: string | null
  afterAdvertising: string | null
  refundShare: number | null
  advertisingShare: number | null
  definition: string
}

export interface DrResponse {
  queryEcho: DrQueryEcho
  windows: DrWindows
  generatedAt: string
  rows: DrSummary[]
  totalRows: number
  truncated: boolean
  summary: DrSummary | null
  nodes: DrNode[]
  tables: DrTable[]
  stock: BdStock | null
  loss: DrLoss | null
  conversion: Conversion
  warnings: string[]
}

// ---- requests ----

export interface DrScopeQuery {
  sourceAccount: string
  marketId: string
  /** null = server default (yesterday, Asia/Shanghai). */
  endDate: string | null
  displayCurrency: DisplayCurrency
}

export interface DrAsinQuery extends DrScopeQuery {
  asin: string
}

export interface DrAdQuery extends DrAsinQuery {
  level: DrLevel
  adType: string | null
  campaignId: string | null
  adGroupId: string | null
  targetFamily: string | null
  targetId: string | null
}
