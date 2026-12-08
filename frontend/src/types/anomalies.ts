// Overview anomalies: types of the fixed GET /api/overview/anomalies contract (docs/overview-anomalies.md).
// Every money / quantity / ratio is a DECIMAL STRING (or null = no evidence); ratios are fractions (0.02 = 2%).
// The backend owns all rule evaluation: nothing here recomputes a threshold, a sum or an average.

export const ANOMALY_SECTIONS = ['turnover', 'profit', 'advertising'] as const
export type AnomalySection = (typeof ANOMALY_SECTIONS)[number]

export const ANOMALY_REGIONS = ['UK', 'EU'] as const
export type AnomalyRegion = (typeof ANOMALY_REGIONS)[number]
export const ANOMALY_REGION_FILTERS = ['all', ...ANOMALY_REGIONS] as const
export type AnomalyRegionFilter = (typeof ANOMALY_REGION_FILTERS)[number]

export const ANOMALY_PAGE_SIZES = [25, 50, 100] as const
export const ANOMALY_DEFAULT_PAGE_SIZE = 50
export const ANOMALY_ASIN_MAX = 50

/** Applicable rule codes per section (contract "Rules"). `advertising` mixes campaign rows and ASIN (TACOS) rows. */
export const ANOMALY_RULES = {
  turnover: ['slowStock', 'noSales4d', 'lowStock'],
  profit: ['netLoss', 'lowNetMargin', 'marginDrop'],
  advertising: ['clicksNoOrders', 'zeroOrderWatch', 'lowCvr', 'highCpa', 'highTacos'],
} as const satisfies Record<AnomalySection, readonly string[]>

export type AnomalyRuleCode = (typeof ANOMALY_RULES)[AnomalySection][number]

/** Stable data-quality reason codes of the contract. Unknown codes stay visible as raw text. */
export const ANOMALY_REASON_CODES = [
  'missingSalesDays',
  'missingSalesValues',
  'missingStock',
  'unmappedMarket',
  'missingFx',
  'missingAdDays',
  'missingAdValues',
  'unverifiedMarketCoverage',
] as const
export type AnomalyReasonCode = (typeof ANOMALY_REASON_CODES)[number]

export interface AnomalyQuery {
  section: AnomalySection
  region: AnomalyRegionFilter
  /** Trimmed, upper-case literal ASIN substring (max 50); '' matches all. */
  asin: string
  /** 'all' or one rule code applicable to the section. */
  rule: string
  page: number
  pageSize: number
}

export type AnomalyCompleteness = 'complete' | 'partial' | 'unavailable'

export interface AnomalyWindow {
  start: string
  end: string
}

export interface AnomalyQuality {
  assessedCount: number
  unassessableCount: number
  reasons: string[]
}

export interface AnomalyCampaignProduct {
  asin: string
  imageUrl: string | null
  title: string | null
}

export interface AnomalyCampaign {
  /** Technical identity: kept for keys / filtering only, never displayed. */
  marketId: string
  /** Technical identity: kept for keys / filtering only, never displayed. */
  campaignId: string
  adType: string
  name: string | null
  asins: string[]
  /**
   * Additive display details, one per `asins` entry in the same order (exact account + market + ASIN match done by the
   * backend). An old runtime does not send it: it is then empty and the plain ASIN list is shown. Matched by ASIN only.
   */
  products: AnomalyCampaignProduct[]
  /**
   * Additive, display-only labels looked up by the backend from the EXACT sourceAccount + marketId pair. An old runtime
   * does not send them: they are then null (shown as "unavailable", never replaced by an ID or a name joined by market).
   */
  shopName: string | null
  siteCode: string | null
  siteName: string | null
  marketName: string | null
}

export interface AnomalyDailySale {
  date: string
  /** null = no record for that day (NOT zero); a decimal string, including an observed "0", otherwise. */
  units: string | null
}

export interface AnomalyMetrics {
  impressions: string | null
  clicks: string | null
  ctr: string | null
  adOrders: string | null
  cvr: string | null
  adSpend: string | null
  cpa: string | null
  sales: string | null
  netProfit: string | null
  netMargin: string | null
  tacos: string | null
}

export const ANOMALY_METRIC_KEYS = [
  'impressions',
  'clicks',
  'ctr',
  'adOrders',
  'cvr',
  'adSpend',
  'cpa',
  'sales',
  'netProfit',
  'netMargin',
  'tacos',
] as const satisfies readonly (keyof AnomalyMetrics)[]

export type SellableDaysState = 'finite' | 'infinite' | 'missing'

export interface AnomalyCoverage {
  state: AnomalyCompleteness
  missingDates: string[]
  reasonCodes: string[]
}

/** Additive: the evidence the backend used for ONE triggered rule (a subset of what row.coverage reports). */
export interface AnomalyRuleCoverage {
  ruleCode: string
  state: AnomalyCompleteness
  missingDates: string[]
  reasonCodes: string[]
}

export interface AnomalyRow {
  key: string
  kind: 'asin' | 'campaign'
  sourceAccount: string
  region: AnomalyRegion
  asin: string | null
  title: string | null
  imageUrl: string | null
  campaign: AnomalyCampaign | null
  ruleCodes: string[]
  periodDays: 7 | 14 | null
  currency: string | null
  available: string | null
  weightedDailyUnits: string | null
  sellableDays: string | null
  sellableDaysState: SellableDaysState
  /** Consecutive known zero-unit days ending at endDate, counted up to 14 (14 = capped). null = not evaluated. */
  zeroSalesDays: number | null
  dailySales: AnomalyDailySale[]
  metrics: AnomalyMetrics
  previousNetMargin: string | null
  coverage: AnomalyCoverage
  /** Additive per-triggered-rule proof. null = the running backend does not send it (old runtime). */
  ruleCoverage: AnomalyRuleCoverage[] | null
}

export interface AnomalyResponse {
  queryEcho: AnomalyQuery
  businessDate: string
  endDate: string
  stockAsOf: string | null
  windows: { d7: AnomalyWindow; d14: AnomalyWindow }
  total: number
  /** Confirmed matching records before rule filtering/paging; absent on the previous API. Not distinct ASINs. */
  ruleMatchCounts: Readonly<Record<string, number>> | null
  completeness: AnomalyCompleteness
  quality: AnomalyQuality
  warnings: string[]
  rows: AnomalyRow[]
}
