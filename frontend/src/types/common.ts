// Shared contract types (CONTENT_SCHEMA.md section 0). Opus-owned shape.
// All identifiers are strings. Amounts and ratios are decimal strings or null.

export type Id = string
/** Decimal number encoded as a string, e.g. "1234.5600". Never a JS number on the wire. */
export type DecimalString = string
/** ISO date, YYYY-MM-DD. */
export type IsoDate = string
/** ISO 8601 timestamp with offset. */
export type IsoTimestamp = string

export type Completeness = 'complete' | 'partial' | 'unavailable'

/** Cell-level value state (CONTENT_SCHEMA 0.1). */
export type ValueState = 'present' | 'null' | 'emptyString' | 'unknown' | 'redacted' | 'zero'

/** Metric value state (CONTENT_SCHEMA 0.3). */
export type MetricState = 'present' | 'missing' | 'zero' | 'unknown'

export type BaselineState = 'present' | 'missing' | 'zero'

export type SortDirection = 'asc' | 'desc'

export interface DateRange {
  start: IsoDate
  end: IsoDate
}

export interface SortSpec<F extends string = string> {
  field: F
  direction: SortDirection
}

export interface SourceCoverage {
  source: string
  coveredDays: number | null
  expectedDays: number | null
  missingDates: IsoDate[]
  asOf: IsoTimestamp | null
  note: string | null
}

export interface Coverage {
  expected: DateRange | null
  coveredDays: number | null
  expectedDays: number | null
  missingDates: IsoDate[]
  sources: SourceCoverage[]
}

/** Metadata every data response can carry (CONTENT_SCHEMA 0.2). */
export interface ResponseMeta {
  source: string
  asOf: IsoTimestamp | null
  /** e.g. day, campaign, adGroup, target, searchTerm, placement, asin, listing, shop, snapshot, dataset, run */
  grain: string
  currency: string | null
  completeness: Completeness
  coverage: Coverage | null
  warnings: string[]
  unavailableReason: string | null
}

export interface MetricValue {
  value: DecimalString | null
  state: MetricState
}

export interface ComparisonValue {
  current: DecimalString | null
  previous: DecimalString | null
  baselineState: BaselineState
  absoluteChange: DecimalString | null
  relativeChange: DecimalString | null
}

export interface ComparisonMeta {
  enabled: boolean
  currentPeriod: DateRange | null
  previousPeriod: DateRange | null
  unavailableReason: string | null
}

/** Absent key = the source does not provide this metric. Present key = value object (may be missing). */
export type MetricMap<K extends string> = Partial<Record<K, MetricValue>>
export type ComparisonMap<K extends string> = Partial<Record<K, ComparisonValue>>

/** Full-scope totals for one currency. Never derived from visible rows. */
export interface CurrencyTotals<K extends string> {
  currency: string | null
  metrics: MetricMap<K>
  comparison: ComparisonMap<K> | null
}

export interface ListEnvelope<Row, Query, Totals = null> extends ResponseMeta {
  rows: Row[]
  /** Full-scope count; null when the source cannot count. */
  count: number | null
  page: number
  pageSize: number
  totals: Totals | null
  comparison: ComparisonMeta | null
  /** Applied query as understood by the server (provenance). */
  queryEcho: Query
}

export interface ItemEnvelope<Item, Query> extends ResponseMeta {
  item: Item | null
  comparison: ComparisonMeta | null
  queryEcho: Query
}

/** Source-backed option (CONTENT_SCHEMA 2.2). */
export interface Option {
  id: Id
  label: string
  source: string
}

/** Empty is distinct from unavailable. */
export interface OptionSet {
  state: 'available' | 'empty' | 'unavailable'
  options: Option[]
  unavailableReason: string | null
}

/** Server-owned capability flag. */
export interface Capability {
  key: string
  available: boolean
  unavailableReason: string | null
}

export interface PageRequest {
  page: number
  pageSize: number
}

export const PAGE_SIZES: readonly number[] = [25, 50, 100, 200]
export const DEFAULT_PAGE_SIZE = 50

export type DatePreset = 'last7' | 'last14' | 'last30' | 'last60' | 'monthToDate' | 'lastMonth' | 'custom'
export const DATE_PRESETS: readonly DatePreset[] = ['last7', 'last14', 'last30', 'last60', 'monthToDate', 'lastMonth', 'custom']
