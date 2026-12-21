// Display-only helpers for the Product Reviews module. Nothing here recomputes a source value:
// percentage points are formatted as sent, source dates and times are shown unchanged, and only an
// absolute `https:` URL is ever turned into a link or an image.
import type { BadgeTone } from '../../components/value/badge'
import { t, type MessageKey } from '../../i18n'
import type { ValueState } from '../../types/common'
import type { ReviewsAggregateBlock, VocRow } from '../../types/reviews'
import { DISPLAY_LOCALE } from '../../utils/format'

const pointsFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * Source percentage points: the source value "12.31" is 12.31%, never 1231%. It is not scaled, recomputed
 * or averaged, and a non-numeric source value is shown as received rather than guessed.
 */
export function formatPoints(value: string | null): string | null {
  if (value === null) return null
  const n = Number(value)
  if (!Number.isFinite(n)) return value
  return `${pointsFormat.format(n)}%`
}

/** Only an absolute https URL is used for a link or an image; anything else stays plain text. */
export function safeHttpsUrl(value: string | null): string | null {
  if (value === null || value === '') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

/** null is a missing value, '' is a reported empty string, anything else is text: never merged. */
export function valueStateOf(value: string | null): ValueState {
  if (value === null) return 'null'
  if (value === '') return 'emptyString'
  return 'present'
}

const REVIEW_STATE_LABELS: Record<string, MessageKey> = {
  '0': 'reviews.state.0',
  '1': 'reviews.state.1',
  '2': 'reviews.state.2',
  '3': 'reviews.state.3',
}

const REVIEW_RESULT_LABELS: Record<string, MessageKey> = {
  '0': 'reviews.result.0',
  '1': 'reviews.result.1',
  '3': 'reviews.result.3',
  '4': 'reviews.result.4',
  '5': 'reviews.result.5',
  '6': 'reviews.result.6',
}

/** A documented code gets its documented label; any other code keeps the raw value, never a guess. */
function codeLabel(value: string | null, labels: Record<string, MessageKey>): string | null {
  if (value === null) return null
  const key = labels[value]
  return key === undefined ? t('reviews.code', { code: value }) : t(key)
}

export function reviewStateLabel(value: string | null): string | null {
  return codeLabel(value, REVIEW_STATE_LABELS)
}

export function reviewResultLabel(value: string | null): string | null {
  return codeLabel(value, REVIEW_RESULT_LABELS)
}

/** `"1"` is the only observed "true" source flag; every other value stays unknown. */
export function isSourceFlag(value: string | null): boolean {
  return value === '1'
}

/** A visual treatment of the source's own health enum, not a score and not a sentiment inference. */
export function healthTone(value: string | null): BadgeTone {
  switch ((value ?? '').toLowerCase()) {
    case 'excellent':
    case 'good':
      return 'success'
    case 'fair':
      return 'warning'
    case 'poor':
    case 'verypoor':
      return 'danger'
    default:
      return 'neutral'
  }
}

/** The documented health enum in the reader's language; any other value stays as published. */
const HEALTH_LABELS: Record<string, MessageKey> = {
  excellent: 'reviews.health.excellent',
  good: 'reviews.health.good',
  fair: 'reviews.health.fair',
  poor: 'reviews.health.poor',
  verypoor: 'reviews.health.verypoor',
}

export function healthLabel(value: string | null): string | null {
  if (value === null) return null
  const key = HEALTH_LABELS[value.trim().toLowerCase().replace(/[\s_]+/g, '')]
  return key === undefined ? value : t(key)
}

/** One normalised detail entry: the four arrays have different shapes but only three renderable parts. */
export interface VocSectionEntry {
  /** Review title or return reason. */
  title: string | null
  /** Return comment, return summary or review comment. */
  text: string | null
  orderId: string | null
  /** Source time, shown exactly as received. */
  time: string | null
  count: string | null
  /** Source percentage points. */
  percent: string | null
}

export function bucketEntries(entries: VocRow['returnReasonBuckets']): VocSectionEntry[] {
  return (entries ?? []).map((entry) => ({
    title: entry.returnReason,
    text: null,
    orderId: null,
    time: null,
    count: entry.count,
    percent: entry.percent,
  }))
}

export function summaryEntries(entries: VocRow['returnSummaries']): VocSectionEntry[] {
  return (entries ?? []).map((entry) => ({
    title: null,
    text: entry.comment,
    orderId: entry.orderId,
    time: null,
    count: null,
    percent: null,
  }))
}

export function commentEntries(entries: VocRow['returnComments']): VocSectionEntry[] {
  return (entries ?? []).map((entry) => ({
    title: null,
    text: entry.memo,
    orderId: entry.orderId,
    time: entry.returnTime,
    count: null,
    percent: null,
  }))
}

export function reviewEntries(entries: VocRow['productReviews']): VocSectionEntry[] {
  return (entries ?? []).map((entry) => ({
    title: entry.title,
    text: entry.comment,
    orderId: null,
    time: null,
    count: null,
    percent: null,
  }))
}
/** True when the snapshot carries at least one detail array that the inspector can read. */
export function hasDetailArrays(row: VocRow): boolean {
  return (
    (row.productReviews?.length ?? 0) > 0 ||
    (row.returnComments?.length ?? 0) > 0 ||
    (row.returnSummaries?.length ?? 0) > 0 ||
    (row.returnReasonBuckets?.length ?? 0) > 0
  )
}

// Display labels only: queries, sorting and source data keep the original reason.
const RETURN_REASON_LABELS: Record<string, MessageKey> = {
  "DAMAGED_BY_CARRIER": "reviews.reason.DAMAGED_BY_CARRIER",
  "DAMAGED_BY_FC": "reviews.reason.DAMAGED_BY_FC",
  "DEFECTIVE": "reviews.reason.DEFECTIVE",
  "EXTRA_ITEM": "reviews.reason.EXTRA_ITEM",
  "FOUND_BETTER_PRICE": "reviews.reason.FOUND_BETTER_PRICE",
  "MISSED_ESTIMATED_DELIVERY": "reviews.reason.MISSED_ESTIMATED_DELIVERY",
  "MISSING_PARTS": "reviews.reason.MISSING_PARTS",
  "NEVER_ARRIVED": "reviews.reason.NEVER_ARRIVED",
  "NO_REASON_GIVEN": "reviews.reason.NO_REASON_GIVEN",
  "NOT_AS_DESCRIBED": "reviews.reason.NOT_AS_DESCRIBED",
  "NOT_COMPATIBLE": "reviews.reason.NOT_COMPATIBLE",
  "ORDERED_WRONG_ITEM": "reviews.reason.ORDERED_WRONG_ITEM",
  "QUALITY_UNACCEPTABLE": "reviews.reason.QUALITY_UNACCEPTABLE",
  "RECALL": "reviews.reason.RECALL",
  "SWITCHEROO": "reviews.reason.SWITCHEROO",
  "UNAUTHORIZED_PURCHASE": "reviews.reason.UNAUTHORIZED_PURCHASE",
  "UNDELIVERABLE_REFUSED": "reviews.reason.UNDELIVERABLE_REFUSED",
  "UNDELIVERABLE_UNKNOWN": "reviews.reason.UNDELIVERABLE_UNKNOWN",
  "UNWANTED_ITEM": "reviews.reason.UNWANTED_ITEM",
  "damaged item": "reviews.reason.damaged item",
  "defective item": "reviews.reason.defective item",
  "different product version": "reviews.reason.different product version",
  "inaccurate website desc": "reviews.reason.inaccurate website desc",
  "performance or quality not adequate": "reviews.reason.performance or quality not adequate",
  "product condition not as expected": "reviews.reason.product condition not as expected",
  "wrong item was sent": "reviews.reason.wrong item was sent",
}

export function returnReasonLabel(value: string | null): string | null {
  return mappedLabel(value, RETURN_REASON_LABELS)
}

/** Documented return status values. Any other value keeps the raw source text instead of a guessed label. */
const RETURN_STATUS_LABELS: Record<string, MessageKey> = {
  'Unit returned to inventory': 'reviews.status.returnedToInventory',
  Reimbursed: 'reviews.status.reimbursed',
  'Repackaged Successfully': 'reviews.status.repackaged',
}

/** Documented disposition values. Any other code keeps the raw source text. */
const DISPOSITION_LABELS: Record<string, MessageKey> = {
  CUSTOMER_DAMAGED: 'reviews.disposition.customerDamaged',
  DEFECTIVE: 'reviews.disposition.defective',
  SELLABLE: 'reviews.disposition.sellable',
  CARRIER_DAMAGED: 'reviews.disposition.carrierDamaged',
  DAMAGED: 'reviews.disposition.damaged',
}

/** A documented value gets its documented label; a null stays null and an unknown value stays as published. */
function mappedLabel(value: string | null, labels: Record<string, MessageKey>): string | null {
  if (value === null) return null
  const wanted = value.trim().toLowerCase()
  const match = Object.entries(labels).find(([code]) => code.toLowerCase() === wanted)
  return match === undefined ? value : t(match[1])
}

export function returnStatusLabel(value: string | null): string | null {
  return mappedLabel(value, RETURN_STATUS_LABELS)
}

export function dispositionLabel(value: string | null): string | null {
  return mappedLabel(value, DISPOSITION_LABELS)
}

/** The tooltip of a mapped code names the source value, so a label never hides what the source published. */
export function sourceValueTip(value: string | null): string | null {
  return value === null ? null : t('reviews.label.sourceValue', { value })
}
/**
 * The one state line of an aggregate block. Null means the block has content to draw; every other value is the
 * honest reason why it has none, per source instead of per page.
 */
export function blockStateText(block: ReviewsAggregateBlock | null, loading: boolean, failed: boolean): string | null {
  if (block === null) {
    if (failed) return t('state.error.generic')
    return loading ? t('state.loading') : t('state.idle.title')
  }
  if (block.state === 'unavailable') return block.unavailableReason ?? t('reviews.overview.state.unavailable')
  if (block.state === 'empty') return t('reviews.overview.state.empty')
  return null
}