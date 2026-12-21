// Overview contracts (docs/OVERVIEW_CONTRACT.md). Frontend-owned shapes; amounts are decimal strings or null.
import type { DatePreset, Id, IsoDate, IsoTimestamp, ItemEnvelope, MetricMap } from './common'
import type { Conversion, DisplayCurrency } from './currency'

/** The six period metrics of the sales block (contract section 8). */
export type OverviewMetricKey = 'units' | 'sales' | 'actualSales' | 'netProfit' | 'netMargin' | 'orders'

export const OVERVIEW_METRIC_KEYS: readonly OverviewMetricKey[] = [
  'units', 'sales', 'actualSales', 'netProfit', 'netMargin', 'orders',
]

/** The four metrics a contribution bucket carries (contract sections 5 and 6). */
export type OverviewBucketMetricKey = 'units' | 'sales' | 'netProfit' | 'netMargin'

export const OVERVIEW_BUCKET_METRIC_KEYS: readonly OverviewBucketMetricKey[] = ['units', 'sales', 'netProfit', 'netMargin']

export type OverviewBlockState = 'available' | 'partial' | 'empty' | 'unavailable'
export type OverviewStockState = 'available' | 'empty' | 'unavailable'
export type OverviewUnitState = 'single' | 'mixed' | 'missing'

/** Request of POST /api/overview/query. */
export interface OverviewQuery {
  preset: DatePreset
  startDate: IsoDate
  endDate: IsoDate
  includeToday: boolean
  displayCurrency: DisplayCurrency
  /** Marketplace ids (`market_id`). Empty means every marketplace. Never applies to stock. */
  siteIds: Id[]
}

// ---- item.sales ----

export interface OverviewTotalsLine {
  currency: string | null
  metrics: MetricMap<OverviewMetricKey>
}

export interface OverviewTrendPoint {
  date: IsoDate
  metrics: MetricMap<OverviewMetricKey>
}

export interface OverviewTrendSeries {
  currency: string | null
  points: OverviewTrendPoint[]
}

export interface OverviewSales {
  source: string
  sourceId: string
  dimension: string
  view: string
  state: OverviewBlockState
  asOf: IsoTimestamp | null
  totals: OverviewTotalsLine[]
  trend: OverviewTrendSeries[]
}

// ---- item.categories / item.marketplaces ----

export type CategoryBucketKind = 'category' | 'unclassified' | 'ambiguous'
export type MarketBucketKind = 'market' | 'unknown'

/** Bucket identity is the pair (kind, key). */
export interface OverviewBucket<Kind extends string> {
  key: string
  kind: Kind
  /** Published label for real buckets; null for synthetic buckets (the UI supplies translated text from `kind`). */
  label: string | null
  factRows: number
  metrics: MetricMap<OverviewBucketMetricKey>
}

export interface OverviewContributionLine<Kind extends string> {
  currency: string | null
  buckets: OverviewBucket<Kind>[]
  totals: MetricMap<OverviewMetricKey>
}

export interface OverviewCategories {
  basis: string
  state: OverviewBlockState
  unclassifiedReasonCode: string | null
  ambiguousReasonCode: string | null
  lines: OverviewContributionLine<CategoryBucketKind>[]
}

export interface OverviewMarketplaces {
  basis: string
  state: OverviewBlockState
  unknownReasonCode: string | null
  lines: OverviewContributionLine<MarketBucketKind>[]
}

// ---- item.inventory ----

export const FBA_BALANCE_KEYS = [
  'available', 'inbound', 'reserved', 'fcTransfer', 'erpAwaitingOut', 'erpAwaitingShipment', 'onHand', 'unsellable',
  'erpInboundShipped', 'erpInboundReceiving', 'fcProcessing', 'customerOrders', 'goodAvailable',
] as const
export type FbaBalanceKey = (typeof FBA_BALANCE_KEYS)[number]

export const DOMESTIC_BALANCE_KEYS = [
  'availableQuantity', 'inventoryQuantity', 'reservedQuantity', 'reservedFCTransfer', 'erpInboundWorking',
  'erpInboundWaitShipped', 'inboundQuantity', 'defectiveQuantity',
  'poQuantity', 'plQuantity', 'purchaseQuantity',
] as const
export type DomesticBalanceKey = (typeof DOMESTIC_BALANCE_KEYS)[number]

export type StockBucketKind = 'category' | 'unclassified'

export interface OverviewStockBucket<K extends string> {
  key: string
  kind: StockBucketKind
  label: string | null
  rows: number | null
  unitState: OverviewUnitState | null
  unitReasonCode: string | null
  unitVariants: number | null
  metrics: MetricMap<K>
}

export interface OverviewStockUnit<K extends string> {
  /** Exact trimmed unit string, or null for the missing-unit bucket. */
  unit: string | null
  unitState: OverviewUnitState | null
  rows: number | null
  totals: MetricMap<K>
}

/** One current stock snapshot. FBA and domestic are always separate objects. */
export interface OverviewStockPosition<K extends string> {
  source: string
  dataset: string
  snapshot: string
  state: OverviewStockState
  asOf: IsoTimestamp | null
  rows: number | null
  unitState: OverviewUnitState | null
  unitReasonCode: string | null
  unitVariants: number | null
  totals: MetricMap<K>
  byCategory: OverviewStockBucket<K>[]
  byUnit: OverviewStockUnit<K>[]
}

export interface OverviewInventory {
  dateScopeApplied: boolean
  marketplaceScopeApplied: boolean
  scopeReasonCode: string | null
  fba: OverviewStockPosition<FbaBalanceKey>
  domestic: OverviewStockPosition<DomesticBalanceKey>
}

export interface OverviewItem {
  sales: OverviewSales
  categories: OverviewCategories
  marketplaces: OverviewMarketplaces
  inventory: OverviewInventory
}

/** Envelope with the conversion statement of the sales money (contract section 10). */
export type OverviewResponse = ItemEnvelope<OverviewItem, OverviewQuery> & { conversion: Conversion | null }
