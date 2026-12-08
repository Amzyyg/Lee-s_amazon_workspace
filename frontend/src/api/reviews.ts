// Product Reviews adapter (server seam: Modules/ProductReviewQueries.cs, contract: work/API_CONTRACT.md).
// Read-only list / row / options plus the per-source count probe. One response carries one source only:
// there is no cross-source query, no shared total and no deduplication across sources.
import { endpoints } from './endpoints'
import { getJson, postJson } from './http'
import {
  arr,
  decOrNull,
  echoMatching,
  int,
  intOrNull,
  nullable,
  oneOf,
  parseDateRange,
  parseItemEnvelope,
  parseListEnvelope,
  parseOptionSet,
  rec,
  str,
  strArr,
  strOrNull,
  ValidationError,
  type Parser,
} from './validate'
import type { Capability, OptionSet } from '../types/common'
import { REVIEW_SOURCES } from '../types/reviews'
import type {
  ReviewRow,
  ReviewSource,
  ReviewsAggregateBlock,
  ReviewsAggregateCount,
  ReviewsCountProbe,
  ReviewsDateBucket,
  ReviewsDateSeries,
  ReviewsFilterUse,
  ReviewsListResponse,
  ReviewsOptions,
  ReviewsProductRow,
  ReviewsProductsQuery,
  ReviewsProductsResponse,
  ReviewsQueryBody,
  ReviewsReasonCell,
  ReviewsReasonPeriod,
  ReviewsReasonTrend,
  ReviewsRow,
  ReviewsRowRequest,
  ReviewsRowResponse,
  ReviewsScopeEcho,
  ReviewsSourceOptions,
  ReviewsVisualizationQuery,
  ReviewsVisualizationResponse,
  ReturnRow,
  VocProductReviewEntry,
  VocReasonBucketEntry,
  VocReturnCommentEntry,
  VocReturnSummaryEntry,
  VocRow,
} from '../types/reviews'

/**
 * Numeric business values are decimal strings. A backend that sends a JSON number is accepted and converted
 * to its invariant string form; anything else is rejected rather than coerced.
 */
function decStringOrNull(value: unknown, path: string): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new ValidationError(path, 'finite number')
    return String(value)
  }
  return decOrNull(value, path)
}

export const parseReviewRow: Parser<ReviewRow> = (raw, path) => {
  const r = rec(raw, path)
  const s = (key: string): string | null => strOrNull(r[key], `${path}.${key}`)
  return {
    rowKey: str(r.rowKey, `${path}.rowKey`),
    batchId: str(r.batchId, `${path}.batchId`),
    id: s('id'),
    reviewId: s('reviewId'),
    asin: s('asin'),
    product: s('product'),
    star: s('star'),
    starFinal: s('starFinal'),
    title: s('title'),
    content: s('content'),
    marketId: s('marketId'),
    countryName: s('countryName'),
    reviewDate: s('reviewDate'),
    updateDate: s('updateDate'),
    createTime: s('createTime'),
    productName: s('productName'),
    listingTitle: s('listingTitle'),
    productImgUrl: s('productImgUrl'),
    categoryName: s('categoryName'),
    sellingManagerName: s('sellingManagerName'),
    verified: s('verified'),
    existImage: s('existImage'),
    existVideo: s('existVideo'),
    helpfulNum: s('helpfulNum'),
    state: s('state'),
    result: s('result'),
    reviewUrl: s('reviewUrl'),
    asinUrl: s('asinUrl'),
  }
}

export const parseReturnRow: Parser<ReturnRow> = (raw, path) => {
  const r = rec(raw, path)
  const s = (key: string): string | null => strOrNull(r[key], `${path}.${key}`)
  return {
    rowKey: str(r.rowKey, `${path}.rowKey`),
    batchId: str(r.batchId, `${path}.batchId`),
    id: s('id'),
    sku: s('sku'),
    spu: s('spu'),
    asin: s('asin'),
    msku: s('msku'),
    fnsku: s('fnsku'),
    reason: s('reason'),
    status: s('status'),
    orderId: s('orderId'),
    imageUrl: s('imageUrl'),
    marketId: s('marketId'),
    quantity: decStringOrNull(r.quantity, `${path}.quantity`),
    createTime: s('createTime'),
    returnDate: s('returnDate'),
    updateTime: s('updateTime'),
    disposition: s('disposition'),
    productName: s('productName'),
    categoryName: s('categoryName'),
    listingTitle: s('listingTitle'),
    purchaseDate: s('purchaseDate'),
    variationAsin: s('variationAsin'),
    returnDateTime: s('returnDateTime'),
    customerComments: s('customerComments'),
  }
}

const parseVocProductReview: Parser<VocProductReviewEntry> = (raw, path) => {
  const r = rec(raw, path)
  return {
    title: strOrNull(r.title, `${path}.title`),
    comment: strOrNull(r.comment, `${path}.comment`),
  }
}

const parseVocReturnComment: Parser<VocReturnCommentEntry> = (raw, path) => {
  const r = rec(raw, path)
  return {
    memo: strOrNull(r.memo, `${path}.memo`),
    orderId: strOrNull(r.orderId, `${path}.orderId`),
    returnTime: strOrNull(r.returnTime, `${path}.returnTime`),
  }
}

const parseVocReturnSummary: Parser<VocReturnSummaryEntry> = (raw, path) => {
  const r = rec(raw, path)
  return {
    comment: strOrNull(r.comment, `${path}.comment`),
    orderId: strOrNull(r.orderId, `${path}.orderId`),
  }
}

const parseVocReasonBucket: Parser<VocReasonBucketEntry> = (raw, path) => {
  const r = rec(raw, path)
  return {
    returnReason: strOrNull(r.returnReason, `${path}.returnReason`),
    count: decStringOrNull(r.count, `${path}.count`),
    percent: decStringOrNull(r.percent, `${path}.percent`),
  }
}

export const parseVocRow: Parser<VocRow> = (raw, path) => {
  const r = rec(raw, path)
  const s = (key: string): string | null => strOrNull(r[key], `${path}.${key}`)
  return {
    rowKey: str(r.rowKey, `${path}.rowKey`),
    batchId: str(r.batchId, `${path}.batchId`),
    id: s('id'),
    sku: s('sku'),
    asin: s('asin'),
    msku: s('msku'),
    fnsku: s('fnsku'),
    marketId: s('marketId'),
    marketName: s('marketName'),
    imageUrl: s('imageUrl'),
    itemName: s('itemName'),
    productName: s('productName'),
    categoryName: s('categoryName'),
    pcxHealth: s('pcxHealth'),
    ncxRate: decStringOrNull(r.ncxRate, `${path}.ncxRate`),
    ncxCount: decStringOrNull(r.ncxCount, `${path}.ncxCount`),
    orderCount: decStringOrNull(r.orderCount, `${path}.orderCount`),
    lastUpdate: s('lastUpdate'),
    updateTime: s('updateTime'),
    mostCommonReturnReasonBucket: s('mostCommonReturnReasonBucket'),
    mostCommonReturnReasonBucketCount: decStringOrNull(
      r.mostCommonReturnReasonBucketCount,
      `${path}.mostCommonReturnReasonBucketCount`,
    ),
    mostCommonReturnReasonBucketPercent: decStringOrNull(
      r.mostCommonReturnReasonBucketPercent,
      `${path}.mostCommonReturnReasonBucketPercent`,
    ),
    productReviews: nullable(r.productReviews, `${path}.productReviews`, (entry, p) =>
      arr(entry, p, parseVocProductReview),
    ),
    returnComments: nullable(r.returnComments, `${path}.returnComments`, (entry, p) =>
      arr(entry, p, parseVocReturnComment),
    ),
    returnSummaries: nullable(r.returnSummaries, `${path}.returnSummaries`, (entry, p) =>
      arr(entry, p, parseVocReturnSummary),
    ),
    returnReasonBuckets: nullable(r.returnReasonBuckets, `${path}.returnReasonBuckets`, (entry, p) =>
      arr(entry, p, parseVocReasonBucket),
    ),
  }
}

/** Row parser per source, for the shared inspector (which knows its source only at runtime). */
export const REVIEW_ROW_PARSERS: Record<ReviewSource, Parser<ReviewsRow>> = {
  reviews: parseReviewRow,
  returns: parseReturnRow,
  voc: parseVocRow,
}

const parseCapability: Parser<Capability> = (raw, path) => {
  const r = rec(raw, path)
  return {
    key: str(r.key, `${path}.key`),
    available: r.available === true,
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

function parseSourceOptions(raw: unknown, path: string): ReviewsSourceOptions {
  const r = rec(raw, path)
  return {
    sortableFields: strArr(r.sortableFields, `${path}.sortableFields`),
    columns: strArr(r.columns, `${path}.columns`),
    capabilities: r.capabilities === undefined ? [] : arr(r.capabilities, `${path}.capabilities`, parseCapability),
  }
}

function optionSetAt(r: Record<string, unknown>, key: string, path: string): OptionSet | undefined {
  return r[key] === undefined ? undefined : parseOptionSet(r[key], `${path}.${key}`)
}

export function fetchReviewsOptions(_params: null, signal: AbortSignal): Promise<ReviewsOptions> {
  return getJson(endpoints.productReviews.options, { signal }, (raw) => {
    const r = rec(raw, '$')
    const sources = rec(r.sources, '$.sources')
    const paging = rec(r.paging, '$.paging')
    return {
      asOf: strOrNull(r.asOf, '$.asOf'),
      processedAsOf: strOrNull(r.processedAsOf, '$.processedAsOf'),
      markets: parseOptionSet(r.markets, '$.markets'),
      returnReasons: optionSetAt(r, 'returnReasons', '$'),
      healths: optionSetAt(r, 'healths', '$'),
      sources: {
        reviews: parseSourceOptions(sources.reviews, '$.sources.reviews'),
        returns: parseSourceOptions(sources.returns, '$.sources.returns'),
        voc: parseSourceOptions(sources.voc, '$.sources.voc'),
      },
      paging: {
        sizes: arr(paging.sizes, '$.paging.sizes', int),
        defaultSize: int(paging.defaultSize, '$.paging.defaultSize'),
      },
    }
  })
}

/**
 * The request body is the server's shared shape: keys a source does not support are sent empty, so a shared
 * body builder serves all three tabs. `queryEcho` must mirror it (echoMatching).
 */
export function fetchReviewRows<Row>(source: ReviewSource, parseRow: Parser<Row>) {
  return (params: { body: ReviewsQueryBody }, signal: AbortSignal): Promise<ReviewsListResponse<Row>> =>
    postJson(
      endpoints.productReviews.query(source),
      { body: params.body, signal },
      (raw) => {
        const envelope = parseListEnvelope(raw, parseRow, echoMatching(params.body))
        return { ...envelope, columns: strArr(rec(raw, '$').columns, '$.columns') }
      },
    )
}

/** A stale key answers 404 with a truthful message; the inspector never substitutes another row. */
export function fetchReviewRow<Row>(source: ReviewSource, parseRow: Parser<Row>) {
  return (params: ReviewsRowRequest, signal: AbortSignal): Promise<ReviewsRowResponse<Row>> =>
    getJson(
      endpoints.productReviews.row(source),
      { query: { rowKey: params.rowKey }, signal },
      (raw) => {
        const envelope = parseItemEnvelope(raw, parseRow, echoMatching(params))
        return { ...envelope, columns: strArr(rec(raw, '$').columns, '$.columns') }
      },
    )
}

/**
 * Tab count probe: the same list endpoint with the shared scope only. Only `count` and the completeness
 * state are read, so a tab can say "unavailable" instead of showing a fabricated zero.
 */
export function fetchReviewsCountProbe(source: ReviewSource) {
  return (_params: ReviewsQueryBody, signal: AbortSignal): Promise<ReviewsCountProbe> =>
    postJson(endpoints.productReviews.query(source), { body: _params, signal }, (raw): ReviewsCountProbe => {
      const r = rec(raw, '$')
      return {
        count: intOrNull(r.count, '$.count'),
        completeness: oneOf(r.completeness, '$.completeness', ['complete', 'partial', 'unavailable'] as const),
        unavailableReason: strOrNull(r.unavailableReason, '$.unavailableReason'),
      }
    })
}

// ---------------------------------------------------------------- integrated overview (API_CONTRACT.md 4 and 5)

const AGGREGATE_STATES = ['available', 'empty', 'unavailable'] as const
const BUCKET_UNITS = ['day', 'week', 'month'] as const

/** A raw source value with its source count. A null value is "the source reports none", never a zero. */
const parseAggregateCount: Parser<ReviewsAggregateCount> = (raw, path) => {
  const r = rec(raw, path)
  return { value: strOrNull(r.value, `${path}.value`), count: decStringOrNull(r.count, `${path}.count`) }
}

const parseDateBucket: Parser<ReviewsDateBucket> = (raw, path) => {
  const r = rec(raw, path)
  return {
    bucket: strOrNull(r.bucket, `${path}.bucket`),
    count: decStringOrNull(r.count, `${path}.count`),
    quantity: decStringOrNull(r.quantity, `${path}.quantity`),
  }
}

const parseDateSeries: Parser<ReviewsDateSeries> = (raw, path) => {
  const r = rec(raw, path)
  return {
    granularity: oneOf(r.granularity, `${path}.granularity`, BUCKET_UNITS),
    basis: str(r.basis, `${path}.basis`),
    buckets: r.buckets === undefined ? [] : arr(r.buckets, `${path}.buckets`, parseDateBucket),
  }
}

const parseReasonPeriod: Parser<ReviewsReasonPeriod> = (raw, path) => {
  const r = rec(raw, path)
  return { bucket: strOrNull(r.bucket, `${path}.bucket`), records: decStringOrNull(r.records, `${path}.records`) }
}

/** A sparse cell. `reason` is read as `strOrNull` on purpose: null and "" are two reasons and both survive. */
const parseReasonCell: Parser<ReviewsReasonCell> = (raw, path) => {
  const r = rec(raw, path)
  return {
    bucket: strOrNull(r.bucket, `${path}.bucket`),
    reason: strOrNull(r.reason, `${path}.reason`),
    records: decStringOrNull(r.records, `${path}.records`),
  }
}

/** The additive return reason trend: the period denominators plus the sparse per-reason cells of the same scope. */
const parseReasonTrend: Parser<ReviewsReasonTrend> = (raw, path) => {
  const r = rec(raw, path)
  return {
    granularity: oneOf(r.granularity, `${path}.granularity`, BUCKET_UNITS),
    basis: str(r.basis, `${path}.basis`),
    periods: r.periods === undefined ? [] : arr(r.periods, `${path}.periods`, parseReasonPeriod),
    cells: r.cells === undefined ? [] : arr(r.cells, `${path}.cells`, parseReasonCell),
  }
}
/**
 * One aggregate block. The per-source lists are optional because the server omits the keys a source has no field
 * for; a block is read as it is sent and is never combined with another block.
 */
export const parseAggregateBlock: Parser<ReviewsAggregateBlock> = (raw, path) => {
  const r = rec(raw, path)
  const s = (key: string): string | null => strOrNull(r[key], `${path}.${key}`)
  const counts = (key: string): ReviewsAggregateCount[] | undefined =>
    r[key] === undefined ? undefined : arr(r[key], `${path}.${key}`, parseAggregateCount)
  return {
    source: oneOf(r.source, `${path}.source`, REVIEW_SOURCES),
    grain: str(r.grain, `${path}.grain`),
    state: oneOf(r.state, `${path}.state`, AGGREGATE_STATES),
    unavailableReason: s('unavailableReason'),
    asOf: s('asOf'),
    processedAt: s('processedAt'),
    matchedRows: decStringOrNull(r.matchedRows, `${path}.matchedRows`),
    productKeys: decStringOrNull(r.productKeys, `${path}.productKeys`),
    rowsWithoutAsin: decStringOrNull(r.rowsWithoutAsin, `${path}.rowsWithoutAsin`),
    rowsWithoutDate: decStringOrNull(r.rowsWithoutDate, `${path}.rowsWithoutDate`),
    filtersApplied: r.filtersApplied === undefined ? [] : strArr(r.filtersApplied, `${path}.filtersApplied`),
    filtersIgnored: r.filtersIgnored === undefined ? [] : strArr(r.filtersIgnored, `${path}.filtersIgnored`),
    dates: nullable(r.dates, `${path}.dates`, parseDateSeries),
    reasonTrend: nullable(r.reasonTrend, `${path}.reasonTrend`, parseReasonTrend),
    stars: counts('stars'),
    quantityTotal: decStringOrNull(r.quantityTotal, `${path}.quantityTotal`),
    quantityRows: decStringOrNull(r.quantityRows, `${path}.quantityRows`),
    reasons: counts('reasons'),
    statuses: counts('statuses'),
    dispositions: counts('dispositions'),
    healths: counts('healths'),
    vocReturnReasons: counts('vocReturnReasons'),
    rowsWithoutReasonBuckets: decStringOrNull(r.rowsWithoutReasonBuckets, `${path}.rowsWithoutReasonBuckets`),
    snapshotNote: s('snapshotNote'),
  }
}

/** One independent count per source. A source without a matched row is "0", and the three are never added up. */
const parseProductCounts: Parser<Record<ReviewSource, string | null>> = (raw, path) => {
  const r = rec(raw, path)
  return {
    reviews: decStringOrNull(r.reviews, `${path}.reviews`),
    returns: decStringOrNull(r.returns, `${path}.returns`),
    voc: decStringOrNull(r.voc, `${path}.voc`),
  }
}

export const parseProductRow: Parser<ReviewsProductRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    sourceAccount: strOrNull(r.sourceAccount, `${path}.sourceAccount`),
    marketId: strOrNull(r.marketId, `${path}.marketId`),
    asin: str(r.asin, `${path}.asin`),
    skus: r.skus === undefined ? [] : strArr(r.skus, `${path}.skus`),
    counts: parseProductCounts(r.counts, `${path}.counts`),
    returnQuantity: decStringOrNull(r.returnQuantity, `${path}.returnQuantity`),
  }
}

const parseFilterUse: Parser<ReviewsFilterUse> = (raw, path) => {
  const r = rec(raw, path)
  return {
    filtersApplied: r.filtersApplied === undefined ? [] : strArr(r.filtersApplied, `${path}.filtersApplied`),
    filtersIgnored: r.filtersIgnored === undefined ? [] : strArr(r.filtersIgnored, `${path}.filtersIgnored`),
  }
}

/**
 * The aggregate endpoints echo the shared scope keys only: the bucket unit and the paging are stated outside the
 * echo, and a filter a source could not honour is reported per source instead of changing the echo.
 */
function scopeEchoOf(q: ReviewsScopeEcho): ReviewsScopeEcho {
  return {
    terms: q.terms,
    marketIds: q.marketIds,
    productKeys: q.productKeys,
    startDate: q.startDate,
    endDate: q.endDate,
    stars: q.stars,
    returnReasons: q.returnReasons,
    healths: q.healths,
  }
}

export function fetchReviewsVisualization(
  params: { body: ReviewsVisualizationQuery },
  signal: AbortSignal,
): Promise<ReviewsVisualizationResponse> {
  return postJson(endpoints.productReviews.visualization, { body: params.body, signal }, (raw) => {
    const r = rec(raw, '$')
    return {
      ...parseListEnvelope(raw, parseAggregateBlock, echoMatching(scopeEchoOf(params.body))),
      processedAsOf: strOrNull(r.processedAsOf, '$.processedAsOf'),
      bucket: oneOf(r.bucket, '$.bucket', BUCKET_UNITS),
      dateRange: parseDateRange(r.dateRange, '$.dateRange'),
    }
  })
}

export function fetchReviewsProducts(
  params: { body: ReviewsProductsQuery },
  signal: AbortSignal,
): Promise<ReviewsProductsResponse> {
  return postJson(endpoints.productReviews.products, { body: params.body, signal }, (raw) => {
    const r = rec(raw, '$')
    const sources = rec(r.sources, '$.sources')
    return {
      ...parseListEnvelope(raw, parseProductRow, echoMatching(scopeEchoOf(params.body))),
      processedAsOf: strOrNull(r.processedAsOf, '$.processedAsOf'),
      sources: {
        reviews: parseFilterUse(sources.reviews, '$.sources.reviews'),
        returns: parseFilterUse(sources.returns, '$.sources.returns'),
        voc: parseFilterUse(sources.voc, '$.sources.voc'),
      },
    }
  })
}