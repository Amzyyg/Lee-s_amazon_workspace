// FBA shipment transit time: typed shape of GET /api/fba-transit (self-contained contract, no generic envelope).

export const TRANSIT_REGIONS = ['UK', 'EU'] as const
export type TransitRegion = (typeof TRANSIT_REGIONS)[number]
export type TransitRegionFilter = 'all' | TransitRegion

export const TRANSIT_MODES = ['truck', 'rail', 'sea'] as const
export type TransitMode = (typeof TRANSIT_MODES)[number]
export type TransitModeFilter = 'all' | TransitMode

export const TRANSIT_WINDOWS = [30, 60] as const
export type TransitWindow = (typeof TRANSIT_WINDOWS)[number]

export const TRANSIT_PAGE_SIZES = [25, 50, 100] as const
export const TRANSIT_DEFAULT_PAGE_SIZE = 50

/** Request parameters, exactly the query string of the endpoint. */
export interface TransitQuery {
  endDate: string
  region: TransitRegionFilter
  mode: TransitModeFilter
  windowDays: TransitWindow
  page: number
  pageSize: number
}

export interface TransitWindowStat {
  count: number
  /** Null when the sample is empty: never rendered as zero days. */
  averageDays: number | null
}

export interface TransitSummaryRow {
  region: TransitRegion
  mode: TransitMode
  days30: TransitWindowStat
  days60: TransitWindowStat
}

export interface TransitRow {
  /** Internal row identity only; not shown as a business label. */
  sourceAccount: string
  shipmentId: string
  shipmentName: string | null
  country: string
  region: TransitRegion
  mode: TransitMode | null
  deliveryCodes: string[]
  transportName: string | null
  shippedDate: string | null
  receivedDate: string
  transitDays: number | null
  exclusionReason: string | null
}

export interface TransitQuality {
  receivedCount: number
  validCount: number
  excludedCount: number
  missingReceivedCount: number
}

export interface TransitFreshness {
  processedAt: string | null
  shipmentSourceAt: string | null
  deliverySourceAt: string | null
  coverage: 'observedOnly'
}

export interface TransitResponse {
  queryEcho: TransitQuery
  summary: TransitSummaryRow[]
  rows: TransitRow[]
  total: number
  quality: TransitQuality
  freshness: TransitFreshness
  warnings: string[]
}

/** Invalid-row reason codes of the contract, in the contract's precedence order. */
export const TRANSIT_EXCLUSION_REASONS = [
  'cancelled',
  'missingDelivery',
  'multipleDeliveries',
  'ambiguousMode',
  'unknownMode',
  'missingShippedDate',
  'missingReceivedDate',
  'negativeDuration',
] as const
export type TransitExclusionReason = (typeof TRANSIT_EXCLUSION_REASONS)[number]
