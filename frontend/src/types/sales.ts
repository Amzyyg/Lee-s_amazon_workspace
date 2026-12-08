// Sales performance contracts (CONTENT_SCHEMA.md section 3). Opus-owned shape.
import type {
  ComparisonMap,
  Coverage,
  CurrencyTotals,
  DatePreset,
  Id,
  IsoTimestamp,
  ListEnvelope,
  MetricMap,
  Option,
  OptionSet,
  SortSpec,
} from './common'

/** Two separate sources; never merged or relabeled (AC-SAL-13). */
export type SalesSourceKey = 'salesAnalysis' | 'productAnalyzeMultiIndex'

export const SALES_SOURCES: ReadonlyArray<{ key: SalesSourceKey; sourceId: string }> = [
  { key: 'salesAnalysis', sourceId: 'salesAnalysis/page' },
  { key: 'productAnalyzeMultiIndex', sourceId: 'productAnalyzeMultiIndex/page' },
]

export type SalesMetricKey =
  | 'netProfit'
  | 'netMargin'
  | 'units'
  | 'sales'
  | 'actualSales'
  | 'orders'
  | 'organicOrders'
  | 'adOrders'
  | 'impressions'
  | 'clicks'
  | 'ctr'
  | 'cvr'
  | 'adSpend'
  | 'cpc'
  | 'acos'
  | 'acoas'
  | 'refunds'
  | 'refundRate'
  | 'refundAmount'
  | 'returns'
  | 'returnRate'

export type SalesSortField = SalesMetricKey | 'asin' | 'sku'

/** Which identifier the term list is matched against. */
export type SalesTermField = 'asin' | 'sku'

/** Currency the server is asked to present amounts in. 'original' keeps each row's source currency. */
export type SalesDisplayCurrency = 'original' | 'CNY' | 'EUR' | 'GBP' | 'USD'

export const SALES_DISPLAY_CURRENCIES: readonly SalesDisplayCurrency[] = ['original', 'CNY', 'EUR', 'GBP', 'USD']

export interface SalesQuery {
  source: SalesSourceKey
  preset: DatePreset
  startDate: string
  endDate: string
  includeToday: boolean
  siteIds: Id[]
  shopIds: Id[]
  ownerIds: Id[]
  /** Category option IDs from the /sales/options `categories` set. Server-side filter; empty means all categories. */
  categoryIds: Id[]
  /** Field the terms are matched against (fuzzy, server-side). */
  termField: SalesTermField
  /** Trimmed, unique terms (one per input line or comma-separated value). Name kept for contract compatibility. */
  asinSkuTerms: string[]
  /** Requested display currency; the response `conversion` block states what was really applied. */
  displayCurrency: SalesDisplayCurrency
  comparisonEnabled: boolean
  sort: SortSpec<SalesSortField> | null
  page: number
  pageSize: number
}

export interface SalesRowIdentity {
  sourceId: string
  shopId: Id
  siteId: Id
  marketId: Id | null
  /** Exact source account of the row; present only when the server sends it (needed for an exact diagnostics link). */
  sourceAccount?: string
  asin: string | null
  sku: string | null
  owner: string | null
  currency: string
}

export interface SalesRow {
  identity: SalesRowIdentity
  /** Small product image URL supplied by the server at the row's top level; null when absent (older servers). */
  imageUrl: string | null
  metrics: MetricMap<SalesMetricKey>
  comparison: ComparisonMap<SalesMetricKey> | null
}

export interface SalesSourceCoverage {
  sourceId: string
  fieldsAvailable: string[]
  fieldsMissing: Array<{ field: string; reason: string }>
  datesCovered: Coverage | null
  asOf: IsoTimestamp | null
}

export type SalesTotals = CurrencyTotals<SalesMetricKey>[]

/** Server statement of the currency conversion actually applied to rows and totals. */
export interface SalesConversion {
  requested: string
  /** 'original' or an ISO code; when an ISO code, every row and totals line is in that currency. */
  applied: string
  rateAsOf: IsoTimestamp | null
  rateSource: string | null
  unavailableReason: string | null
}

export interface SalesResponse extends ListEnvelope<SalesRow, SalesQuery, SalesTotals> {
  sourceCoverage: SalesSourceCoverage | null
  /** null when the server sent no conversion statement (amounts are then in original currencies). */
  conversion: SalesConversion | null
  /** Non-default request fields the server did not echo back, i.e. did not confirm applying. */
  unconfirmed: Array<'termField' | 'categoryIds'>
}

/** Server capability for currency conversion (rates are owned by the server). */
export interface SalesConversionCapability {
  state: 'available' | 'unavailable'
  currencies: string[]
  rateAsOf: IsoTimestamp | null
  unavailableReason: string | null
}

/**
 * Category option with presentation-only hierarchy metadata. `parentId` is the id of the SAME option set's published
 * parent option (label-valued ids are unchanged); null for a root, an unknown or an ambiguous parent, or an older server
 * that does not send the field. The submitted value is always `id`; levels are never derived from the label text.
 */
export interface SalesCategoryOption extends Option {
  parentId: string | null
}

export interface SalesCategorySet {
  state: 'available' | 'empty' | 'unavailable'
  options: SalesCategoryOption[]
  unavailableReason: string | null
}

export interface SalesOptions {
  sites: OptionSet
  shops: OptionSet
  owners: OptionSet
  /** Unavailable (not an error) when the server does not publish categories yet. */
  categories: SalesCategorySet
  conversion: SalesConversionCapability
  asOf: IsoTimestamp | null
}
