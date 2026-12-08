// Advertising legacy-parity contracts (DESIGN_APPROVAL_V1_2.md). Opus-owned view-model shape.
// These mirror SONNET_PARITY_SPEC.md sections 2-4. Field names may be aligned with the backend lane
// (names only, never semantics) through the parent; every field is server-computed and only displayed.
import type { Conversion, DisplayCurrency } from './currency'
import type {
  CampaignMetricKey,
  StateProvenance,
  TermWindowKey,
} from './advertising'
import type {
  ComparisonValue,
  Coverage,
  CurrencyTotals,
  DecimalString,
  Id,
  IsoDate,
  ItemEnvelope,
  MetricMap,
  MetricState,
  MetricValue,
} from './common'

// ---------------- Gap 1: ASIN-scoped related campaigns ----------------

export type AsinScopeState = 'single' | 'multiple' | 'none' | 'unavailable'

export interface AsinScopeOption {
  asin: string
  adGroupIds: Id[]
  productState: string | null
  productStateObservedAt: string | null
  /**
   * Basis of the product state. The B1 endpoint reports `observed` / `unknown`; the adapter maps `observed` to
   * `historical` (an observed source record) and never to `current`, because no authoritative current-state
   * source exists. Name alignment only; no display rule changes.
   */
  stateBasis: 'current' | 'historical' | 'unknown'
  /** Same-market campaigns advertising this ASIN, excluding the current one. null = not computable. */
  relatedCampaignCount: number | null
}

export interface AsinScopeOptions {
  marketId: Id
  campaignId: Id
  state: AsinScopeState
  options: AsinScopeOption[]
  /** Set only when state === "single". */
  autoSelectedAsin: string | null
  unavailableReason: string | null
}

export type AsinScopeOptionsResponse = ItemEnvelope<AsinScopeOptions, { marketId: Id; campaignId: Id }>

export type RelatedScopeState = 'resolved' | 'selectionRequired' | 'noAsin' | 'unavailable' | 'notApplicable'

export interface RelatedCampaign {
  marketId: Id
  campaignId: Id
  name: string
  /** Historical state and current delivery stay separate (StatusPair). */
  status: StateProvenance
  /** null = unknown, never shown as "No". */
  alsoAdvertisesOtherAsins: boolean | null
  otherAsinCount: number | null
}

export interface RelatedScope {
  state: RelatedScopeState
  resolution: 'auto' | 'explicit' | null
  selectedAsin: string | null
  choices: string[]
  includedCampaigns: RelatedCampaign[]
  mixedAsinCoverage: {
    includedCampaignCount: number
    withOtherAsinsCount: number | null
    unknownCount: number
  } | null
  currentCampaignAdvertisesOtherAsins: boolean | null
  unavailableReason: string | null
}

// ---------------- Gap 2: search-term period windows and identity mode ----------------

export type IdentityMode = 'separate' | 'merged'
export const IDENTITY_MODES: readonly IdentityMode[] = ['separate', 'merged']

/** Fixed presentation order of the windows (selected period is always the main metric columns). */
export const TERM_WINDOW_KEYS: readonly TermWindowKey[] = ['d7', 'd14', 'd30']

/** Window metrics a user can put side by side (max 3; default cost, adOrders, acos). */
export const WINDOW_METRIC_KEYS: readonly CampaignMetricKey[] = ['cost', 'adSales', 'adOrders', 'clicks', 'impressions', 'acos', 'ctr', 'cvr', 'cpc']
export const DEFAULT_WINDOW_METRICS: readonly CampaignMetricKey[] = ['cost', 'adOrders', 'acos']
export const MAX_WINDOW_METRICS = 3

/**
 * present  : the identity has records in the window
 * noRecord : the window is covered but the identity has no record there (unavailable, never zero)
 * uncovered: the window days are not fully collected, so absence cannot be told from missing data
 */
export type WindowState = 'present' | 'noRecord' | 'uncovered'

export interface WindowMetric {
  state: WindowState
  /** null unless state === "present". */
  metrics: MetricMap<CampaignMetricKey> | null
}

export type WindowMetricMap = Partial<Record<TermWindowKey, WindowMetric>>

export interface WindowRange {
  start: IsoDate
  end: IsoDate
  coverage: Coverage | null
}

export interface WindowsMeta {
  timezone: 'Asia/Shanghai'
  /** Today in Asia/Shanghai; windows end on anchorDate - 2. */
  anchorDate: IsoDate
  selected: { start: IsoDate; end: IsoDate }
  d7?: WindowRange
  d14?: WindowRange
  d30?: WindowRange
  /** Size of the fixed selected-period identity population (null = the source cannot count). */
  populationCount: number | null
}

export interface WindowTotalsEntry {
  state: WindowState
  totals: CurrencyTotals<CampaignMetricKey>[] | null
  /** Identities of the fixed population that have records in this window. */
  withRecordCount: number | null
  populationCount: number | null
}

export interface WindowTotals {
  /** Equals the envelope totals of the selected period. */
  selected: CurrencyTotals<CampaignMetricKey>[]
  d7?: WindowTotalsEntry
  d14?: WindowTotalsEntry
  d30?: WindowTotalsEntry
}

/** Identity details of a term item (merged mode combines keyword and product-target source rows). */
export interface TermIdentityInfo {
  identityMode: IdentityMode
  normalizedQuery: string
  memberCount: number | null
  memberFamilies: Array<'keyword' | 'productTarget'>
}

/**
 * Parity fields the terms envelopes carry in addition to the v1.1 list envelope. They are additive: the selected
 * period, totals, count, paging and echo are unchanged, so `win=0` keeps the v1.1 request and response identical.
 */
export interface TermParityEnvelope {
  /** Server related-campaign scope of the applied query; null when the server did not report one. */
  relatedScope: RelatedScope | null
  /** Present only when windows were requested on the items endpoint. */
  windows: WindowsMeta | null
  /** Full-scope totals by period; never summed from rows. Present only when windows were requested. */
  windowTotals: WindowTotals | null
}

/** The groups envelope reports the related scope only; it never carries windows. */
export interface TermGroupsParityEnvelope {
  relatedScope: RelatedScope | null
}

// ---------------- Gap 3: campaign budget usage ----------------

export type UsageState =
  | 'ratio'
  | 'zeroBudget'
  | 'missingCost'
  | 'missingBudget'
  | 'missingBoth'
  | 'invalidInput'

export type PeriodUsageState = UsageState | 'noPairedDays'

export interface BudgetUsageDay {
  date: IsoDate
  cost: MetricValue
  /** That day's budget; never carried forward from another day. */
  budget: MetricValue
  budgetSourceDate: IsoDate | null
  usage: { value: DecimalString | null; state: UsageState }
}

export interface BudgetUsagePeriod {
  period: { start: IsoDate; end: IsoDate }
  expectedDays: number
  pairedDays: number
  missingCostDates: IsoDate[]
  missingBudgetDates: IsoDate[]
  zeroBudgetDates: IsoDate[]
  invalidDates: IsoDate[]
  sumCost: MetricValue
  sumBudget: MetricValue
  usage: { value: DecimalString | null; state: PeriodUsageState }
  days: BudgetUsageDay[]
}

export interface BudgetUsageItem {
  marketId: Id
  campaignId: Id
  /** Currency of every amount in this item (the converted currency when a conversion was applied). */
  currency: string | null
  /** Source currency of the budget/spend when the server converted; null when nothing was converted. */
  inputCurrency: string | null
  timezone: 'Asia/Shanghai'
  current: BudgetUsagePeriod
  previous: BudgetUsagePeriod | null
  periodUsageComparison: ComparisonValue | null
  /** The existing dailyBudget metric. Separate from usage; never feeds the ratio. */
  lastKnownDailyBudget: { value: DecimalString | null; state: MetricState; asOfDate: IsoDate | null }
}

export interface BudgetUsageQuery {
  displayCurrency: DisplayCurrency
  marketId: Id
  campaignId: Id
  startDate: IsoDate
  endDate: IsoDate
  comparison: boolean
}

export type BudgetUsageResponse = ItemEnvelope<BudgetUsageItem, BudgetUsageQuery> & { conversion: Conversion | null }
