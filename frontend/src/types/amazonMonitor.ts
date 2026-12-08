// Cloud monitor DTOs: stored-data reads, configuration switches and explicit creation of a monitor target.
// IDs, timestamps and dates stay source strings; money / rating / review count stay strings or null, never defaulted to zero.
// The only numeric rating is `ratingValue`, derived from unambiguous evidence and otherwise null.

export const AMZ_TARGET_TYPES = ['shop', 'asin', 'keyword'] as const
export type AmzTargetType = (typeof AMZ_TARGET_TYPES)[number]

export const AMZ_SCOPES = ['organic', 'sponsored', 'all'] as const
export type AmzScope = (typeof AMZ_SCOPES)[number]

export interface AmzTarget {
  id: string
  type: AmzTargetType
  site: string
  name: string
  sellerId: string | null
  asin: string | null
  keyword: string | null
  enabled: boolean
  revision: string
}

export interface AmzTargetConfig { target: AmzTarget; targetAsins: string[] | null; maxPages: number | null }
export type AmzTargetAction = 'view' | 'edit' | 'delete'

export interface AmzRun {
  id: string
  targetId: string
  targetType: AmzTargetType
  site: string
  /** Source business date (shop: local date; asin / keyword: China date). Not reinterpreted. */
  runDate: string
  /** Source slot, kept as text exactly as received (string or integer in the payload). */
  slot: string
  createdAt: string
  updatedAt: string | null
  /** Unknown source states stay source strings; nothing is mapped to an invented terminal success. */
  state: string
  listingComplete: boolean
  published: boolean
  error: string | null
}

export interface AmzOptions {
  targets: AmzTarget[]
  /** Tri-state: null = absent / unparseable in settings (unknown), never false and never an online claim. */
  automationEnabled: boolean | null
  automationRevision: string | null
  configWritable: boolean
  /** Sites accepted by the create endpoint. Older read/switch-only servers do not advertise it. */
  createSites?: string[]
  generatedAt: string
  warnings: string[]
}

export interface AmzEnabledWrite {
  enabled: boolean
  expectedRevision: string
}

export type AmzCreateTarget = { site: string; name?: string; enabled: boolean } & (
  | { type: 'shop'; sellerId: string }
  | { type: 'asin'; asin: string }
  | { type: 'keyword'; keyword: string; targetAsins?: string[]; maxPages?: number }
)

export interface AmzAutomationResult {
  automationEnabled: boolean
  automationRevision: string
}

export interface AmzRuns {
  targetId: string
  runs: AmzRun[]
  truncated: boolean
  warnings: string[]
}

export interface AmzProduct {
  runId: string
  asin: string
  title: string | null
  imageUrl: string | null
  url: string | null
  brand: string | null
  price: string | null
  listPrice: string | null
  currency: string | null
  /** Source rating text exactly as stored (for example "3,9 von 5 Sternen"). */
  rating: string | null
  /** Numeric 0..5 rating, only where the source text / raw evidence is unambiguous; null = unknown (never 0). */
  ratingValue: number | null
  reviewsCount: string | null
  coupon: string | null
  promotion: string | null
  /** Deal badge text (for example a lightning or limited-time deal); null when the source shows none. */
  dealBadge: string | null
  /** Positive evidence only; false = not evidenced (not "known to be absent"). */
  isLightningDeal: boolean
  isLimitedTimeDeal: boolean
  /** Non-promotional badge (for example a bestseller badge). */
  badge: string | null
  firstObservedDate: string | null
  detailStatus: string | null
  detailReason: string | null
  isListing: boolean
}

export interface AmzProductsQuery {
  targetId: string
  runId: string
  q: string
  page: number
  pageSize: number
}

export interface AmzProducts {
  targetId: string
  run: AmzRun
  page: number
  pageSize: number
  total: number
  products: AmzProduct[]
  warnings: string[]
}

/* ---------------------------------------------------------------- shop day (one collection per shop per day) */

export const AMZ_DAY_VIEWS = ['all', 'added', 'removed'] as const
export type AmzDayView = (typeof AMZ_DAY_VIEWS)[number]

export const AMZ_COMPARISON_STATUSES = [
  'comparable',
  'partialDay',
  'missingCurrent',
  'incompleteCurrent',
  'ambiguousCurrent',
  'missingPrevious',
  'incompletePrevious',
  'ambiguousPrevious',
] as const
export type AmzComparisonStatus = (typeof AMZ_COMPARISON_STATUSES)[number]

export interface AmzShopDayQuery {
  targetId: string
  /** null = follow the latest source date that really has shop data (resolved by the server). */
  date: string | null
  view: AmzDayView
  q: string
  page: number
  pageSize: number
}

export interface AmzShopDayItem {
  /** Actual source row: latest run, an appearance run, or the last hit before a disappearance. */
  product: AmzProduct
  /** null = unknown (no comparable baseline); only `true` earns the NEW badge. */
  isNew: boolean | null
}

export interface AmzShopDay {
  targetId: string
  /** Selected source date; null when the shop has no stored day at all. */
  date: string | null
  previousDate: string | null
  view: AmzDayView
  comparisonStatus: AmzComparisonStatus
  /** Search-independent ASIN counts. partialDay deltas count confirmed changes only; unknown stays null. */
  counts: { all: number | null; added: number | null; removed: number | null }
  page: number
  pageSize: number
  /** Selected view after search; null = unknown. */
  total: number | null
  items: AmzShopDayItem[]
  warnings: string[]
}

export interface AmzVariant {
  asin: string
  sourceAsin: string | null
  parentAsin: string | null
  sourceUrl: string | null
  evidence: string | null
}

export interface AmzHistoryPoint {
  runId: string
  runDate: string
  slot: string
  collectedAt: string
  price: string | null
  currency: string | null
  rating: string | null
  reviewsCount: string | null
}

export interface AmzProductDetailQuery {
  targetId: string
  runId: string
  asin: string
}

export interface AmzProductDetail {
  targetId: string
  run: AmzRun
  product: AmzProduct
  variants: AmzVariant[]
  history: AmzHistoryPoint[]
  historyTruncated: boolean
  warnings: string[]
}

export interface AmzKeywordResult {
  runId: string
  asin: string
  /** Source position; for sponsored / all it RESTARTS on every result page, so it is only meaningful with pageNumber. */
  position: number
  /** Source result page; null only when an older server does not send it (then the page is unknown, never assumed). */
  pageNumber: number | null
  organicPosition: number | null
  placement: string
  title: string | null
  url: string | null
  imageUrl: string | null
  price: string | null
  listPrice: string | null
  currency: string | null
  rating: string | null
  reviewsCount: string | null
  deal: string | null
}

export interface AmzKeywordHour {
  hour: number
  run: AmzRun
  resultCount: number
  complete: boolean
}

export interface AmzKeywordCell {
  hour: number
  rank: number | null
  /** null for organic (cross-page organic_position) or when unknown; positive page for sponsored / all. */
  pageNumber: number | null
  placements: string[]
}

export interface AmzKeywordMatrixRow {
  asin: string
  title: string | null
  imageUrl: string | null
  focused: boolean
  cells: AmzKeywordCell[]
}

/** One actual placement among the first TopN of an hour (not ASIN-deduplicated). */
export interface AmzRankSlot {
  hour: number
  rank: number
  pageNumber: number | null
  asin: string
  placement: string
}

export interface AmzKeywordsQuery {
  targetId: string
  date: string
  scope: AmzScope
  topN: number
  /** Omitted = the server picks the latest available hour. */
  hour: number | null
  page: number
  pageSize: number
}

export interface AmzKeywords {
  targetId: string
  date: string
  scope: AmzScope
  topN: number
  hours: AmzKeywordHour[]
  matrix: AmzKeywordMatrixRow[]
  /** Same response as the matrix. null = an older server that does not send placements (fixed-keyword view unavailable). */
  rankSlots: AmzRankSlot[] | null
  selectedHour: number | null
  selectedRun: AmzRun | null
  results: AmzKeywordResult[]
  page: number
  pageSize: number
  total: number
  truncated: boolean
  warnings: string[]
}
