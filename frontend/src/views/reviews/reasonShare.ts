// Return reason share: the arithmetic between the additive `reasonTrend` the aggregate endpoint publishes and the
// ranking, the period matrix, the chart series, the tooltip and the accessible table. The numerator and the
// denominator both come from the aggregate response, so nothing here is derived from a loaded page of detail rows.
// A period the response does not list stays a gap — no point and no bar — and never becomes a zero share, while a
// reason absent inside a listed period is a real zero. A raw value is kept as published: null ("not reported") and ""
// ("reported empty") are two different reasons and are never merged, even when their labels would read alike.
import { cssToken } from '../../components/metrics/chartTypes'
import { t } from '../../i18n'
import type { ReviewsAggregateCount, ReviewsBucketUnit, ReviewsReasonTrend } from '../../types/reviews'
import { DISPLAY_LOCALE } from '../../utils/format'
import { fillBuckets } from './reviewsOverview'
import { returnReasonLabel } from './reviewsFormat'

/** A raw return reason as the source stores it. */
export type RawReason = string | null

/** How many reasons may be drawn at once, and how many are drawn before the reader chooses. */
export const MAX_SERIES = 8
export const DEFAULT_SERIES = 5

/** The chart slot palette: eight stable slots, read through tokens so no colour literal lives outside tokens.css. */
export const SLOT_COLORS: readonly (readonly [string, string])[] = [
  ['--yfn-chart-1', 'teal'],
  ['--yfn-chart-2', 'royalblue'],
  ['--yfn-chart-3', 'darkgoldenrod'],
  ['--yfn-chart-4', 'slategray'],
  ['--yfn-chart-5', 'mediumorchid'],
  ['--yfn-chart-6', 'mediumvioletred'],
  ['--yfn-chart-7', 'olivedrab'],
  ['--yfn-chart-8', 'sienna'],
]

const shareFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const countFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 0 })

export function slotColor(slot: number): string {
  const entry = SLOT_COLORS[slot]
  return entry === undefined ? cssToken('--yfn-chart-1', 'teal') : cssToken(entry[0], entry[1])
}

/** The identity of a raw reason. null and "" are different reasons and must not share a key. */
export function reasonKey(reason: RawReason): string {
  return reason === null ? 'reason:null' : `reason:${JSON.stringify(reason)}`
}

/** The display label of a raw reason; the raw value itself stays in the tooltip. */
export function reasonLabel(reason: RawReason): string {
  if (reason === null) return t('reviews.share.noReason')
  if (reason === '') return t('reviews.share.emptyReason')
  return returnReasonLabel(reason) ?? reason
}

/** Only a reported, non-empty reason can be sent as a detail filter, so only it offers a drill. */
export function drillableReason(reason: RawReason): reason is string {
  return reason !== null && reason !== ''
}

/** A server count read as a number for display and shares only: it is never sent back and never re-counted. */
function toNumber(value: string | null): number | null {
  if (value === null) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function formatRecords(value: string | null): string | null {
  const parsed = toNumber(value)
  return parsed === null ? null : countFormat.format(parsed)
}

/**
 * Reason records ÷ all matching return records of the same period, in percent. A period with no stored rows has no
 * share at all, so this returns null instead of 0.
 */
export function sharePercent(records: string | null, denominator: string | null): number | null {
  const part = toNumber(records)
  const whole = toNumber(denominator)
  if (part === null || whole === null || whole <= 0) return null
  return (part / whole) * 100
}

export function formatSharePercent(value: number | null): string | null {
  return value === null ? null : `${shareFormat.format(value)}%`
}

/** A share change is expressed in percentage points, never as a relative percent. */
export function formatPointsDelta(value: number | null): string | null {
  if (value === null) return null
  if (Math.abs(value) < 0.05) return `${shareFormat.format(0)} pp`
  const body = `${shareFormat.format(Math.abs(value))} pp`
  return value > 0 ? `+${body}` : `\u2212${body}`
}

/** The period matrix of the timeline: the continuous axis, its denominators and the records of every raw reason. */
export interface ReasonShareMatrix {
  /** Labels from the first to the last period the response listed; an unlisted period between them is a gap. */
  labels: string[]
  /** The denominator of each label, or null when the response lists no rows for that period at all. */
  denominators: (string | null)[]
  /** Records per reason key: null where the period is a gap, `"0"` where the period exists without that reason. */
  records: Map<string, (string | null)[]>
}

export function reasonMatrix(trend: ReviewsReasonTrend | null, fallbackUnit: ReviewsBucketUnit): ReasonShareMatrix {
  const listed = (trend?.periods ?? [])
    .filter((period): period is { bucket: string; records: string | null } => period.bucket !== null)
    .sort((left, right) => (left.bucket < right.bucket ? -1 : left.bucket > right.bucket ? 1 : 0))
  const present = listed.map((period) => period.bucket)
  // An unparseable label or an over-long range falls back to the response's own buckets: no axis is invented.
  const filled =
    present.length === 0 ? null : fillBuckets(present[0], present[present.length - 1], trend?.granularity ?? fallbackUnit)
  const labels = filled ?? present
  const position = new Map(labels.map((label, index) => [label, index] as const))

  const denominators: (string | null)[] = labels.map(() => null)
  for (const period of listed) {
    const index = position.get(period.bucket)
    if (index !== undefined) denominators[index] = period.records
  }

  const records = new Map<string, (string | null)[]>()
  for (const cell of trend?.cells ?? []) {
    if (cell.bucket === null) continue
    const index = position.get(cell.bucket)
    if (index === undefined) continue
    const key = reasonKey(cell.reason)
    let row = records.get(key)
    if (row === undefined) {
      row = labels.map(() => null)
      records.set(key, row)
    }
    row[index] = cell.records
  }
  // The server sends cells sparsely: a reason it does not mention in a listed period has no record there.
  for (const row of records.values()) {
    for (let index = 0; index < row.length; index += 1) {
      if (row[index] === null && denominators[index] !== null) row[index] = '0'
    }
  }
  return { labels, denominators, records }
}

/** Records of one reason per label: a reason with no cell at all is "0" in every listed period and a gap elsewhere. */
export function reasonRecords(matrix: ReasonShareMatrix, reason: RawReason): (string | null)[] {
  const row = matrix.records.get(reasonKey(reason))
  if (row !== undefined) return row
  return matrix.denominators.map((denominator) => (denominator === null ? null : '0'))
}

/** Period share of one reason in percent; null on a gap period. */
export function reasonShares(matrix: ReasonShareMatrix, reason: RawReason): (number | null)[] {
  const row = reasonRecords(matrix, reason)
  return row.map((records, index) => sharePercent(records, matrix.denominators[index] ?? null))
}

/** The denominator series of the trend, in records. */
export function denominatorSeries(matrix: ReasonShareMatrix): (number | null)[] {
  return matrix.denominators.map((value) => toNumber(value))
}

/** The two periods a change is read between: the last two that carry return records. */
export interface ChangeSpan {
  latest: string | null
  previous: string | null
}

export function changeSpan(matrix: ReasonShareMatrix): ChangeSpan {
  const dated: number[] = []
  for (let index = 0; index < matrix.labels.length; index += 1) {
    if (matrix.denominators[index] !== null) dated.push(index)
  }
  const latest = dated.length > 0 ? matrix.labels[dated[dated.length - 1]] : null
  const previous = dated.length > 1 ? matrix.labels[dated[dated.length - 2]] : null
  return { latest, previous }
}

export interface ReasonChange extends ChangeSpan {
  /** Percentage points between the latest and the previous period with records; null with fewer than two periods. */
  points: number | null
}

export function reasonChange(matrix: ReasonShareMatrix, reason: RawReason): ReasonChange {
  const span = changeSpan(matrix)
  if (span.latest === null || span.previous === null) return { ...span, points: null }
  const shares = reasonShares(matrix, reason)
  const now = shares[matrix.labels.indexOf(span.latest)]
  const before = shares[matrix.labels.indexOf(span.previous)]
  return { ...span, points: now === null || before === null ? null : now - before }
}

/** One row of the overall ranking: the whole scope, not a period. */
export interface ReasonRankRow {
  key: string
  reason: RawReason
  records: string | null
  /** Overall share: this reason's records ÷ every matched return record. */
  share: number | null
  change: ReasonChange
}

/**
 * The ranking over all matched rows. Every raw value keeps its own row — the two are never merged even when their
 * labels read alike — ordered by records and then by raw value, so a tie is stable.
 */
export function rankRows(
  overall: readonly ReviewsAggregateCount[],
  matchedRows: string | null,
  matrix: ReasonShareMatrix,
): ReasonRankRow[] {
  const rows: ReasonRankRow[] = overall.map((entry) => ({
    key: reasonKey(entry.value),
    reason: entry.value,
    records: entry.count,
    share: sharePercent(entry.count, matchedRows),
    change: reasonChange(matrix, entry.value),
  }))
  rows.sort((left, right) => {
    const difference = (toNumber(right.records) ?? -1) - (toNumber(left.records) ?? -1)
    if (difference !== 0) return difference
    if (left.reason === right.reason) return 0
    if (left.reason === null) return -1
    if (right.reason === null) return 1
    return left.reason < right.reason ? -1 : 1
  })
  return rows
}

/** The reasons drawn before the reader touches the selection: the most frequent ones by overall records. */
export function defaultSelection(rows: readonly ReasonRankRow[]): string[] {
  return rows.slice(0, DEFAULT_SERIES).map((row) => row.key)
}

/**
 * The slot of every selected reason. A reason that stays selected keeps its slot and therefore its colour, and a
 * freed slot is reused by the next reason added.
 */
export function assignSlots(
  current: ReadonlyMap<string, number>,
  keys: readonly string[],
  max: number = MAX_SERIES,
): Map<string, number> {
  const next = new Map<string, number>()
  for (const key of keys) {
    const slot = current.get(key)
    if (slot !== undefined) next.set(key, slot)
  }
  const taken = new Set(next.values())
  for (const key of keys) {
    if (next.has(key)) continue
    let slot = 0
    while (taken.has(slot) && slot < max) slot += 1
    if (slot >= max) continue
    next.set(key, slot)
    taken.add(slot)
  }
  return next
}

export interface DrawnReason {
  key: string
  reason: RawReason
  slot: number
}

/** The drawn reasons in slot order, which is also the order of `reason:<slot>` series ids. */
export function drawnReasons(
  rows: readonly ReasonRankRow[],
  selected: readonly string[],
  slots: ReadonlyMap<string, number>,
): DrawnReason[] {
  const byKey = new Map(rows.map((row) => [row.key, row] as const))
  const drawn: DrawnReason[] = []
  for (const key of selected) {
    const row = byKey.get(key)
    const slot = slots.get(key)
    if (row === undefined || slot === undefined) continue
    drawn.push({ key, reason: row.reason, slot })
  }
  return drawn.sort((left, right) => left.slot - right.slot)
}

export const DENOMINATOR_SERIES = 'denominator'

export function reasonSeriesId(slot: number): string {
  return `reason:${slot}`
}

export interface TooltipReason {
  key: string
  label: string
  /** Period share in percent; null when the period is a gap. */
  share: number | null
  records: string | null
  denominator: string | null
}

export interface PeriodTooltip {
  bucket: string
  denominator: string | null
  /** True when the response lists no rows for this period: a gap, never a zero. */
  gap: boolean
  /** The drawn reasons at this period, by share descending. */
  reasons: TooltipReason[]
}

export function periodTooltip(
  matrix: ReasonShareMatrix,
  drawn: readonly DrawnReason[],
  index: number,
): PeriodTooltip | null {
  const bucket = matrix.labels[index]
  if (bucket === undefined) return null
  const denominator = matrix.denominators[index] ?? null
  const reasons: TooltipReason[] = drawn.map((entry) => {
    const records = reasonRecords(matrix, entry.reason)[index] ?? null
    return {
      key: entry.key,
      label: reasonLabel(entry.reason),
      share: sharePercent(records, denominator),
      records,
      denominator,
    }
  })
  reasons.sort((left, right) => (right.share ?? -1) - (left.share ?? -1))
  return { bucket, denominator, gap: denominator === null, reasons }
}

/** `7 of 56` — the numerator and the period denominator of one reason. */
export function recordsOfText(records: string | null, denominator: string | null): string {
  const part = formatRecords(records)
  const whole = formatRecords(denominator)
  if (part === null || whole === null) return t('reviews.share.gap')
  return t('reviews.share.of', { records: part, denominator: whole })
}

/** One accessible table cell: `7 of 56 · 12.5%`, or a dash on a period with no stored rows. */
export function cellText(records: string | null, denominator: string | null): string {
  const share = formatSharePercent(sharePercent(records, denominator))
  if (share === null) return t('reviews.share.gap')
  return `${recordsOfText(records, denominator)} · ${share}`
}

export interface ReasonTableRow {
  bucket: string
  denominator: string | null
  /** One cell per drawn reason, in the same order as the drawn reasons. */
  cells: string[]
}

/** The accessible fallback table: one row per period, one column per drawn reason. */
export function tableRows(matrix: ReasonShareMatrix, drawn: readonly DrawnReason[]): ReasonTableRow[] {
  return matrix.labels.map((bucket, index) => ({
    bucket,
    denominator: formatRecords(matrix.denominators[index] ?? null),
    cells: drawn.map((entry) => cellText(reasonRecords(matrix, entry.reason)[index] ?? null, matrix.denominators[index] ?? null)),
  }))
}
