// Product Reviews contracts (server seam: work/API_CONTRACT.md, Modules/ProductReviewQueries.cs).
// One row is one source record. Identifiers and numeric business values are strings; a missing value is null,
// an empty source string stays "". A null is never turned into 0, and the three sources are never combined,
// summed or deduplicated across each other. Nothing here carries buyer or user information.
import type {
  Capability,
  DateRange,
  Id,
  IsoDate,
  IsoTimestamp,
  ItemEnvelope,
  ListEnvelope,
  OptionSet,
  SortSpec,
} from './common'

export type ReviewSource = 'reviews' | 'returns' | 'voc'

export const REVIEW_SOURCES: readonly ReviewSource[] = ['reviews', 'returns', 'voc']

/** 059 product reviews. `product` is a raw source value and is never claimed to be a SKU. */
export interface ReviewRow {
  rowKey: Id
  batchId: Id
  id: string | null
  reviewId: string | null
  asin: string | null
  product: string | null
  /** Exact source text; `starFinal` has no documented semantics and is not filterable. */
  star: string | null
  starFinal: string | null
  title: string | null
  content: string | null
  marketId: string | null
  countryName: string | null
  reviewDate: IsoDate | null
  updateDate: string | null
  createTime: string | null
  productName: string | null
  /** Product listing title, not a review title. */
  listingTitle: string | null
  productImgUrl: string | null
  categoryName: string | null
  sellingManagerName: string | null
  /** Source value: "1" observed as verified. The meaning of "0" is undocumented. */
  verified: string | null
  /** Source flags only; no media payload is published. */
  existImage: string | null
  existVideo: string | null
  helpfulNum: string | null
  state: string | null
  result: string | null
  reviewUrl: string | null
  asinUrl: string | null
}

/** 027 customer return orders. `listingTitle` is the product listing title, not a review title. */
export interface ReturnRow {
  rowKey: Id
  batchId: Id
  id: string | null
  sku: string | null
  spu: string | null
  asin: string | null
  msku: string | null
  fnsku: string | null
  reason: string | null
  status: string | null
  orderId: string | null
  imageUrl: string | null
  marketId: string | null
  quantity: string | null
  createTime: string | null
  returnDate: IsoDate | null
  updateTime: string | null
  disposition: string | null
  productName: string | null
  categoryName: string | null
  listingTitle: string | null
  purchaseDate: string | null
  variationAsin: string | null
  returnDateTime: string | null
  customerComments: string | null
}

export interface VocProductReviewEntry {
  title: string | null
  comment: string | null
}

export interface VocReturnCommentEntry {
  memo: string | null
  orderId: string | null
  returnTime: string | null
}

export interface VocReturnSummaryEntry {
  comment: string | null
  orderId: string | null
}

export interface VocReasonBucketEntry {
  returnReason: string | null
  count: string | null
  /** Source percentage points, e.g. "50" is 50%, never a fraction. */
  percent: string | null
}

/**
 * 057 customer voice: one current snapshot per product and market, never an event count and never a period.
 * Each array keeps null (not reported) distinct from [] (reported with no entries).
 */
export interface VocRow {
  rowKey: Id
  batchId: Id
  id: string | null
  sku: string | null
  asin: string | null
  msku: string | null
  fnsku: string | null
  marketId: string | null
  marketName: string | null
  imageUrl: string | null
  itemName: string | null
  productName: string | null
  categoryName: string | null
  pcxHealth: string | null
  /** Source percentage points: "12.31" renders as 12.31%. Never scaled or recomputed. */
  ncxRate: string | null
  ncxCount: string | null
  /** The source does not state the window. */
  orderCount: string | null
  /** Source report date, not collection freshness. */
  lastUpdate: string | null
  updateTime: string | null
  mostCommonReturnReasonBucket: string | null
  mostCommonReturnReasonBucketCount: string | null
  mostCommonReturnReasonBucketPercent: string | null
  productReviews: VocProductReviewEntry[] | null
  returnComments: VocReturnCommentEntry[] | null
  returnSummaries: VocReturnSummaryEntry[] | null
  returnReasonBuckets: VocReasonBucketEntry[] | null
}

export type ReviewsRow = ReviewRow | ReturnRow | VocRow

/** One shared request body; keys a source does not use are sent empty so the server never rejects them. */
export interface ReviewsQueryBody {
  /** Exact, case-insensitive identifier match; at most 50 terms of at most 100 characters. */
  terms: string[]
  marketIds: string[]
  /**
   * Exact product scope: `(sourceAccount, marketId, asin)`, at most 20 keys. Empty means no key filter. A term is a
   * search, never a product identity, so a focused product is only ever sent here.
   */
  productKeys: ReviewsProductKey[]
  /** Source calendar dates; both empty means unrestricted stored history. */
  startDate: string
  endDate: string
  stars: string[]
  returnReasons: string[]
  healths: string[]
  /** Only a server-declared sortable field; null keeps the source default order. */
  sort: SortSpec | null
  page: number
  pageSize: number
}

export interface ReviewsSourceOptions {
  /** Server whitelist of sortable field names for this source; headers sort only on these. */
  sortableFields: string[]
  /** Server column presence list; a column absent here is not rendered. */
  columns: string[]
  capabilities: Capability[]
}

export interface ReviewsPaging {
  sizes: number[]
  defaultSize: number
}

export interface ReviewsOptions {
  /** Latest publication across the three datasets, never a source update date. */
  asOf: IsoTimestamp | null
  /** When the processing layer wrote the served rows; an older publication stays visible as older. */
  processedAsOf: IsoTimestamp | null
  markets: OptionSet
  returnReasons?: OptionSet
  healths?: OptionSet
  sources: Record<ReviewSource, ReviewsSourceOptions>
  paging: ReviewsPaging
}

export type ReviewsListResponse<Row> = ListEnvelope<Row, ReviewsQueryBody> & {
  columns: string[]
}

export interface ReviewsRowRequest {
  rowKey: Id
}

export type ReviewsRowResponse<Row> = ItemEnvelope<Row, ReviewsRowRequest> & {
  columns: string[]
}

/** Count probe of one source: the shared scope only, no tab filter and no page. */
export interface ReviewsCountProbe {
  count: number | null
  completeness: ReviewsCompleteness
  unavailableReason: string | null
}

export type ReviewsCompleteness = 'complete' | 'partial' | 'unavailable'

/** Reviews tab (059). */
export interface ReviewsQuery {
  terms: string[]
  marketIds: string[]
  productKeys: ReviewsProductKey[]
  startDate: string
  endDate: string
  stars: string[]
  sort: SortSpec | null
  page: number
  pageSize: number
}

/** Customer returns tab (027). */
export interface ReturnsQuery {
  terms: string[]
  marketIds: string[]
  productKeys: ReviewsProductKey[]
  startDate: string
  endDate: string
  returnReasons: string[]
  sort: SortSpec | null
  page: number
  pageSize: number
}

/** Customer voice tab (057): a snapshot has no date range. */
export interface VocQuery {
  terms: string[]
  marketIds: string[]
  productKeys: ReviewsProductKey[]
  healths: string[]
  sort: SortSpec | null
  page: number
  pageSize: number
}

/**
 * Integrated overview tab. It reads one aggregate block per source over the same filter scope: the blocks are read
 * side by side and are never summed, averaged or merged into a total, a rate or a score.
 */
export type ReviewsTab = 'overview' | ReviewSource

/** `empty` means published data with nothing matched, which is not the same as `unavailable`. */
export type ReviewsAggregateState = 'available' | 'empty' | 'unavailable'

/** The unit the server bucketed a date lane on. The response states it, so a label is never a guess. */
export type ReviewsBucketUnit = 'day' | 'week' | 'month'

/** One raw source value with its source count. `value` is null when the source reports no value. */
export interface ReviewsAggregateCount {
  value: string | null
  count: string | null
}

/** One date bucket. `quantity` is a sum of source quantities on the return lane and null on the other lanes. */
export interface ReviewsDateBucket {
  bucket: string | null
  count: string | null
  quantity: string | null
}

/** The date lane of one source; `basis` names the source date the buckets were cut on. */
export interface ReviewsDateSeries {
  granularity: ReviewsBucketUnit
  basis: string
  buckets: ReviewsDateBucket[]
}

/** One period of the return reason trend. `records` is that period's return record count, the share denominator. */
export interface ReviewsReasonPeriod {
  bucket: string | null
  records: string | null
}

/**
 * One sparse (period, reason) cell of the return reason trend. A raw reason is kept as published: null is "not
 * reported" and "" is a reported empty value, so the two never merge into one reason.
 */
export interface ReviewsReasonCell {
  bucket: string | null
  reason: string | null
  records: string | null
}

/**
 * Return reason records per period, bucketed on the source return date. `periods` lists only the buckets that carry
 * records and `cells` is sparse, so a bucket absent from `periods` is a gap and never a zero share.
 */
export interface ReviewsReasonTrend {
  granularity: ReviewsBucketUnit
  /** The source date the buckets were cut on, e.g. `return_day`. */
  basis: string
  periods: ReviewsReasonPeriod[]
  cells: ReviewsReasonCell[]
}
export interface ReviewsAggregateBlock {
  source: ReviewSource
  /** Grain of one row of this source: `review`, `return order` or `snapshot`. */
  grain: string
  state: ReviewsAggregateState
  unavailableReason: string | null
  /** Publication time of this source's processed rows; not a source update date. */
  asOf: IsoTimestamp | null
  /** When the processing layer wrote the rows being served. */
  processedAt: IsoTimestamp | null
  matchedRows: string | null
  /** A string count of distinct product keys. This is a count, not the request field of the same name. */
  productKeys: string | null
  rowsWithoutAsin: string | null
  /** Rows that carry no source date. Null only when the source has no date lane at all. */
  rowsWithoutDate: string | null
  /** Filter keys this source applied; a key it has no field for is listed in `filtersIgnored` instead. */
  filtersApplied: string[]
  filtersIgnored: string[]
  dates: ReviewsDateSeries | null
  /** Return orders only: reason records per period over the same filter scope as every other list. */
  reasonTrend?: ReviewsReasonTrend | null
  /** Reviews only: the raw star token with its count. */
  stars?: ReviewsAggregateCount[]
  /** Return orders only: sum of the source quantities, and how many rows carry one. */
  quantityTotal?: string | null
  quantityRows?: string | null
  reasons?: ReviewsAggregateCount[]
  statuses?: ReviewsAggregateCount[]
  dispositions?: ReviewsAggregateCount[]
  /** Customer voice only. */
  healths?: ReviewsAggregateCount[]
  vocReturnReasons?: ReviewsAggregateCount[]
  rowsWithoutReasonBuckets?: string | null
  snapshotNote?: string | null
}

/**
 * The shared filter scope the aggregate endpoints echo. The bucket unit and the paging are stated outside the echo,
 * so `queryEcho` never carries them.
 */
export interface ReviewsScopeEcho {
  terms: string[]
  marketIds: string[]
  productKeys: ReviewsProductKey[]
  startDate: string
  endDate: string
  stars: string[]
  returnReasons: string[]
  healths: string[]
}

export interface ReviewsVisualizationQuery extends ReviewsScopeEcho {
  bucket: ReviewsBucketUnit
}

export type ReviewsVisualizationResponse = ListEnvelope<ReviewsAggregateBlock, ReviewsScopeEcho> & {
  processedAsOf: IsoTimestamp | null
  /** The unit the server actually bucketed on. */
  bucket: ReviewsBucketUnit
  /** The applied date range; both empty means the whole stored history. */
  dateRange: DateRange
}

/**
 * The exact product scope of one request: source account, market (null when the stored rows carry no market) and
 * ASIN. It is what a focused product sends, so two accounts that share a market and an ASIN stay two scopes.
 */
export interface ReviewsProductKey {
  sourceAccount: string
  marketId: string | null
  asin: string
}

/**
 * One product key of the searched scope with an independent count per source. The counts are never summed, and
 * `skus` lists every distinct non-empty source SKU of the key instead of choosing one silently.
 */
export interface ReviewsProductRow {
  sourceAccount: string | null
  marketId: string | null
  asin: string
  /** Every distinct non-empty source SKU of this key, sorted; empty when no source carries one. */
  skus: string[]
  /** Matched processed rows per source; `"0"` when that source has no row for this key. */
  counts: Record<ReviewSource, string | null>
  /** Sum of non-null return `quantity` for this key, or null when no return row carries one. */
  returnQuantity: string | null
}

export interface ReviewsFilterUse {
  filtersApplied: string[]
  filtersIgnored: string[]
}

export interface ReviewsProductsQuery extends ReviewsScopeEcho {
  page: number
  pageSize: number
}

export type ReviewsProductsResponse = ListEnvelope<ReviewsProductRow, ReviewsScopeEcho> & {
  processedAsOf: IsoTimestamp | null
  /** The same filter key is applied differently by each source; the response states it per source. */
  sources: Record<ReviewSource, ReviewsFilterUse>
}