// FBA inventory aging: typed shape of GET /api/inventory/aging (docs/inventory-aging-contract.md).
// Money is an exact decimal string in CNY yuan (or null); counts are plain numbers. A `Metric` carries the complete value
// only when every contributing operand is known: `knownValue` is a partial subtotal and is never a substitute total.

export type AgingShop = 'all' | 'AZ01' | 'AZ12'
export type AgingRegion = 'all' | 'UK' | 'EU'

export const AGING_SHOPS: readonly AgingShop[] = ['all', 'AZ01', 'AZ12']
export const AGING_REGIONS: readonly AgingRegion[] = ['all', 'UK', 'EU']

export interface AgingQuery {
  shop: AgingShop
  region: AgingRegion
}

export type AgingBucketKey = 'age0To30' | 'age31To60' | 'age61To90' | 'age91To180' | 'ageOver180'

/** Fixed display order, youngest first. */
export const AGING_BUCKET_KEYS: readonly AgingBucketKey[] = ['age0To30', 'age31To60', 'age61To90', 'age91To180', 'ageOver180']

export type AgingCompleteness = 'complete' | 'partial' | 'empty' | 'unavailable'

export const AGING_COMPLETENESS: readonly AgingCompleteness[] = ['complete', 'partial', 'empty', 'unavailable']

export interface AgingMetric {
  /** Complete value; null when any contributing operand is missing. A real zero stays "0". */
  value: string | null
  /** Partial subtotal of the known operands. Never the total. */
  knownValue: string
  missingRows: number
}

export interface AgingBucket {
  key: AgingBucketKey
  minDays: number
  /** null = open-ended (>180). */
  maxDays: number | null
  quantity: AgingMetric
  value: AgingMetric
}

export interface AgingCategory {
  categoryCode: string | null
  categoryName: string | null
  /** >90-day pieces of this category. An unknown category stays its own entry. */
  quantity: AgingMetric
  skuCount: number | null
}

export interface AgingSummary {
  inventoryValue: AgingMetric
  sellingValue: AgingMetric
  transitValue: AgingMetric
  sellingQuantity: AgingMetric
  over90Quantity: AgingMetric
  over180Quantity: AgingMetric
  /** Fraction, normally 0..1; never capped. */
  over90Ratio: string | null
  over180Ratio: string | null
  over90SkuCount: number | null
  over180SkuCount: number | null
}

export interface AgingQuality {
  ageBalanceMismatchRows: number
  missingSkuRows: number
}

export interface AgingResponse {
  queryEcho: AgingQuery
  currency: 'CNY'
  unit: 'yuan'
  asOf: string | null
  completeness: AgingCompleteness
  rowCount: number
  warnings: string[]
  quality: AgingQuality
  summary: AgingSummary
  buckets: AgingBucket[]
  categories: AgingCategory[]
}
