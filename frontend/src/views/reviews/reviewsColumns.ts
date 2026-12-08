// Product Reviews table columns. Column order follows the approved design; group visibility comes from
// `ColumnGroupChooser`, and every column is additionally gated by the server-owned `columns` presence list,
// so a column the source does not provide is never rendered as an empty shell.
import type { MetricGroupDef } from '../../config/metrics'
import type { MessageKey } from '../../i18n'
import type { ReviewSource, ReviewsRow } from '../../types/reviews'

export type ReviewsCellKind =
  | 'productReview'
  | 'productReturn'
  | 'productVoc'
  | 'marketReview'
  | 'marketReturn'
  | 'marketVoc'
  | 'reviewText'
  | 'comment'
  | 'star'
  | 'verified'
  | 'media'
  | 'text'
  | 'id'
  | 'date'
  | 'timestamp'
  | 'tag'
  | 'integer'
  | 'health'
  | 'points'
  | 'bucket'

export interface ReviewsColumnDef {
  /** Server `columns` presence key (the same row key the API publishes). */
  key: string
  labelKey: MessageKey
  kind: ReviewsCellKind
  group: string
  /** Source semantics that must not be guessed away, shown as a header tooltip. */
  hintKey?: MessageKey
  width?: number
  minWidth?: number
  align?: 'right'
  pinned?: boolean
  /** Server sort field when it differs from `key`; `null` means the header never sorts. */
  sortField?: string | null
}

export interface ReviewsGroupDef extends MetricGroupDef {
  defaultOn: boolean
}

/** Identity columns are always shown and are not part of the chooser. */
export const REVIEWS_IDENTITY_GROUP = 'identity'

const REVIEW_COLUMNS: readonly ReviewsColumnDef[] = [
  {
    key: 'productName',
    labelKey: 'reviews.col.product',
    kind: 'productReview',
    group: REVIEWS_IDENTITY_GROUP,
    minWidth: 230,
    pinned: true,
  },
  { key: 'star', labelKey: 'reviews.col.star', kind: 'star', group: 'review', width: 78 },
  { key: 'content', labelKey: 'reviews.col.review', kind: 'reviewText', group: 'review', minWidth: 320 },
  { key: 'reviewDate', labelKey: 'reviews.col.reviewDate', kind: 'date', group: 'review', width: 104, hintKey: 'reviews.col.sourceTimeTip' },
  { key: 'verified', labelKey: 'reviews.col.verified', kind: 'verified', group: 'engagement', width: 96 },
  { key: 'helpfulNum', labelKey: 'reviews.col.helpfulNum', kind: 'integer', group: 'engagement', width: 84, align: 'right' },
  { key: 'existImage', labelKey: 'reviews.col.media', kind: 'media', group: 'engagement', width: 104, sortField: null },
  { key: 'marketId', labelKey: 'reviews.col.market', kind: 'marketReview', group: REVIEWS_IDENTITY_GROUP, minWidth: 132, sortField: null },
  { key: 'state', labelKey: 'reviews.col.state', kind: 'tag', group: 'status', width: 108, sortField: null },
  { key: 'result', labelKey: 'reviews.col.result', kind: 'tag', group: 'status', width: 150, sortField: null },
  { key: 'updateDate', labelKey: 'reviews.col.updateDate', kind: 'timestamp', group: 'dates', minWidth: 150 },
  { key: 'createTime', labelKey: 'reviews.col.createTime', kind: 'timestamp', group: 'dates', minWidth: 150, sortField: null },
  { key: 'categoryName', labelKey: 'reviews.col.categoryName', kind: 'text', group: 'context', minWidth: 150, sortField: null },
  {
    key: 'sellingManagerName',
    labelKey: 'reviews.col.sellingManagerName',
    kind: 'text',
    group: 'context',
    minWidth: 130,
    sortField: null,
  },
  {
    key: 'product',
    labelKey: 'reviews.col.productSource',
    kind: 'text',
    group: 'context',
    minWidth: 130,
    sortField: null,
  },
]

const RETURN_COLUMNS: readonly ReviewsColumnDef[] = [
  {
    key: 'productName',
    labelKey: 'reviews.col.product',
    kind: 'productReturn',
    group: REVIEWS_IDENTITY_GROUP,
    minWidth: 230,
    pinned: true,
  },
  { key: 'reason', labelKey: 'reviews.col.reason', kind: 'text', group: 'text', minWidth: 150, sortField: null },
  {
    key: 'listingTitle',
    labelKey: 'reviews.col.listingTitle',
    kind: 'text',
    group: 'text',
    minWidth: 190,
    hintKey: 'reviews.col.listingTitleTip',
    sortField: null,
  },
  { key: 'customerComments', labelKey: 'reviews.col.customerComments', kind: 'comment', group: 'text', minWidth: 280, sortField: null },
  { key: 'returnDate', labelKey: 'reviews.col.returnDate', kind: 'date', group: 'return', width: 104, hintKey: 'reviews.col.sourceTimeTip' },
  { key: 'status', labelKey: 'reviews.col.status', kind: 'tag', group: 'return', width: 110, sortField: null },
  { key: 'disposition', labelKey: 'reviews.col.disposition', kind: 'tag', group: 'return', width: 120, sortField: null },
  { key: 'quantity', labelKey: 'reviews.col.quantity', kind: 'integer', group: 'return', width: 68, align: 'right' },
  { key: 'orderId', labelKey: 'reviews.col.orderId', kind: 'id', group: REVIEWS_IDENTITY_GROUP, minWidth: 132, sortField: null },
  { key: 'marketId', labelKey: 'reviews.col.market', kind: 'marketReturn', group: REVIEWS_IDENTITY_GROUP, minWidth: 120, sortField: null },
  { key: 'id', labelKey: 'reviews.col.id', kind: 'id', group: 'identifiers', minWidth: 120, sortField: null },
  { key: 'spu', labelKey: 'reviews.col.spu', kind: 'id', group: 'identifiers', minWidth: 120, sortField: null },
  { key: 'msku', labelKey: 'reviews.col.msku', kind: 'id', group: 'identifiers', minWidth: 120, sortField: null },
  { key: 'fnsku', labelKey: 'reviews.col.fnsku', kind: 'id', group: 'identifiers', minWidth: 118, sortField: null },
  { key: 'variationAsin', labelKey: 'reviews.col.variationAsin', kind: 'id', group: 'identifiers', minWidth: 118, sortField: null },
  { key: 'purchaseDate', labelKey: 'reviews.col.purchaseDate', kind: 'timestamp', group: 'dates', minWidth: 150 },
  { key: 'createTime', labelKey: 'reviews.col.createTime', kind: 'timestamp', group: 'dates', minWidth: 150, sortField: null },
  { key: 'updateTime', labelKey: 'reviews.col.updateDate', kind: 'timestamp', group: 'dates', minWidth: 150, sortField: null },
  { key: 'returnDateTime', labelKey: 'reviews.col.returnDateTime', kind: 'timestamp', group: 'dates', minWidth: 160, sortField: null },
  { key: 'categoryName', labelKey: 'reviews.col.categoryName', kind: 'text', group: 'context', minWidth: 150, sortField: null },
]

const VOC_COLUMNS: readonly ReviewsColumnDef[] = [
  {
    key: 'itemName',
    labelKey: 'reviews.col.product',
    kind: 'productVoc',
    group: REVIEWS_IDENTITY_GROUP,
    minWidth: 230,
    pinned: true,
  },
  { key: 'marketId', labelKey: 'reviews.col.market', kind: 'marketVoc', group: REVIEWS_IDENTITY_GROUP, minWidth: 140, sortField: null },
  { key: 'pcxHealth', labelKey: 'reviews.col.health', kind: 'health', group: 'metrics', width: 104, sortField: null },
  { key: 'ncxRate', labelKey: 'reviews.col.ncxRate', kind: 'points', group: 'metrics', width: 96, align: 'right', hintKey: 'reviews.col.ncxRateTip' },
  { key: 'ncxCount', labelKey: 'reviews.col.ncxCount', kind: 'integer', group: 'metrics', width: 96, align: 'right' },
  {
    key: 'orderCount',
    labelKey: 'reviews.col.orderCount',
    kind: 'integer',
    group: 'metrics',
    width: 104,
    align: 'right',
    hintKey: 'reviews.col.orderCountTip',
  },
  { key: 'mostCommonReturnReasonBucket', labelKey: 'reviews.col.topReason', kind: 'bucket', group: 'bucket', minWidth: 220, sortField: null },
  {
    key: 'lastUpdate',
    labelKey: 'reviews.col.reportDate',
    kind: 'date',
    group: 'report',
    width: 108,
    hintKey: 'reviews.col.reportDateTip',
  },
  { key: 'id', labelKey: 'reviews.col.id', kind: 'id', group: 'identifiers', minWidth: 120, sortField: null },
  { key: 'msku', labelKey: 'reviews.col.msku', kind: 'id', group: 'identifiers', minWidth: 120, sortField: null },
  { key: 'fnsku', labelKey: 'reviews.col.fnsku', kind: 'id', group: 'identifiers', minWidth: 118, sortField: null },
  { key: 'updateTime', labelKey: 'reviews.col.updateDate', kind: 'timestamp', group: 'dates', minWidth: 150 },
  { key: 'categoryName', labelKey: 'reviews.col.categoryName', kind: 'text', group: 'context', minWidth: 150, sortField: null },
]

export const REVIEWS_COLUMNS: Record<ReviewSource, readonly ReviewsColumnDef[]> = {
  reviews: REVIEW_COLUMNS,
  returns: RETURN_COLUMNS,
  voc: VOC_COLUMNS,
}

const REVIEW_GROUPS: readonly ReviewsGroupDef[] = [
  { key: 'review', labelKey: 'reviews.group.review', defaultOn: true },
  { key: 'engagement', labelKey: 'reviews.group.engagement', defaultOn: true },
  { key: 'status', labelKey: 'reviews.group.status', defaultOn: false },
  { key: 'dates', labelKey: 'reviews.group.dates', defaultOn: false },
  { key: 'context', labelKey: 'reviews.group.context', defaultOn: false },
]

const RETURN_GROUPS: readonly ReviewsGroupDef[] = [
  { key: 'text', labelKey: 'reviews.group.text', defaultOn: true },
  { key: 'return', labelKey: 'reviews.group.return', defaultOn: true },
  { key: 'identifiers', labelKey: 'reviews.group.identifiers', defaultOn: false },
  { key: 'dates', labelKey: 'reviews.group.dates', defaultOn: false },
  { key: 'context', labelKey: 'reviews.group.context', defaultOn: false },
]

const VOC_GROUPS: readonly ReviewsGroupDef[] = [
  { key: 'metrics', labelKey: 'reviews.group.metrics', defaultOn: true },
  { key: 'bucket', labelKey: 'reviews.group.bucket', defaultOn: true },
  { key: 'report', labelKey: 'reviews.group.report', defaultOn: true },
  { key: 'identifiers', labelKey: 'reviews.group.identifiers', defaultOn: false },
  { key: 'dates', labelKey: 'reviews.group.dates', defaultOn: false },
  { key: 'context', labelKey: 'reviews.group.context', defaultOn: false },
]

export const REVIEWS_GROUPS: Record<ReviewSource, readonly ReviewsGroupDef[]> = {
  reviews: REVIEW_GROUPS,
  returns: RETURN_GROUPS,
  voc: VOC_GROUPS,
}

export function defaultGroupKeys(source: ReviewSource): string[] {
  return REVIEWS_GROUPS[source].filter((group) => group.defaultOn).map((group) => group.key)
}

/** Server sort field for a header, or null when the column must not offer sorting. */
export function sortFieldOf(column: ReviewsColumnDef): string | null {
  return column.sortField === undefined ? column.key : column.sortField
}

/** Source dates and counts sort ascending first; business quantities sort descending first. */
export function isTextualColumn(column: ReviewsColumnDef): boolean {
  return column.kind !== 'integer' && column.kind !== 'points'
}

/**
 * A cell value as published: a missing value stays null so `ValueText` can render the missing state and an
 * empty source string stays '' so it renders as Empty. A number is never fabricated from a null.
 */
export function cellValue(row: ReviewsRow, key: string): string | null {
  const value = (row as unknown as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : null
}

/** The product name a table row shows: `itemName` first for customer voice, never an invented label. */
export function productNameOf(row: ReviewsRow): string | null {
  const record = row as unknown as Record<string, unknown>
  const name = typeof record.productName === 'string' ? record.productName : null
  const item = typeof record.itemName === 'string' ? record.itemName : null
  return item ?? name
}
