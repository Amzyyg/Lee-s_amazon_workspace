// Sales-only compact comparison line. A metric cell shows its current value and ONE change representation below it:
// the server's relative change (%) for ordinary metrics, or the server's absolute change expressed in percentage
// points for rate metrics (format 'percent', where both periods are already fractions of 1). The previous value and the
// full shared ComparisonDelta stay available in the cell's details. Nothing is recomputed from the two periods: the
// served `absoluteChange` / `relativeChange` strings are only formatted. A missing baseline, a zero baseline, an
// unavailable change and an absent comparison stay four distinct states; a zero baseline never becomes infinite growth
// for an ordinary metric and a null is never shown as 0.
import type { MetricFormat, Polarity } from '../../config/metrics'
import type { ComparisonValue } from '../../types/common'
import { formatRelative, signOf } from '../../utils/format'

export type SalesChangeKind =
  /** The response carries no comparison object for this metric. */
  | 'notProvided'
  /** The previous period has no value (baselineState 'missing'). */
  | 'noBaseline'
  /** A baseline exists but the server could not compute a change. */
  | 'unavailable'
  /** Ordinary metric over a zero baseline: no relative change exists, so none is shown. */
  | 'fromZero'
  /** Ordinary metric whose relative change is not served although an absolute change is. */
  | 'relativeNa'
  /** Ordinary metric: relative change in percent. */
  | 'relative'
  /** Rate metric: absolute change in percentage points (a zero baseline is still a finite point change). */
  | 'points'

export type SalesChangeTone = 'good' | 'bad' | 'neutral'

export interface SalesChangeLine {
  kind: SalesChangeKind
  /** Formatted signed figure for 'relative' ("+12.30%") and 'points' ("+1.25"); null for every state without a figure. */
  value: string | null
  direction: -1 | 0 | 1 | null
  tone: SalesChangeTone
}

const pointFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Rate metrics are the fraction-of-one metrics; their change is read in percentage points, never as a ratio of rates. */
export function isRateFormat(format: MetricFormat): boolean {
  return format === 'percent'
}

/** Signed percentage points of a served fraction difference (0.0125 -> "+1.25"). Display only. */
export function formatPoints(absoluteChange: string): string | null {
  const n = Number(absoluteChange)
  if (!Number.isFinite(n)) return null
  const points = n * 100
  const body = pointFormat.format(Math.abs(points))
  if (body === pointFormat.format(0)) return body
  return points > 0 ? `+${body}` : `-${body}`
}

function toneOf(direction: -1 | 0 | 1 | null, polarity: Polarity): SalesChangeTone {
  if (direction === null || direction === 0 || polarity === 'neutral') return 'neutral'
  const good = polarity === 'higherIsBetter' ? direction > 0 : direction < 0
  return good ? 'good' : 'bad'
}

export function salesChangeLine(
  cmp: ComparisonValue | null | undefined,
  format: MetricFormat,
  polarity: Polarity,
): SalesChangeLine {
  const none = (kind: SalesChangeKind): SalesChangeLine => ({ kind, value: null, direction: null, tone: 'neutral' })
  if (cmp === null || cmp === undefined) return none('notProvided')
  if (cmp.baselineState === 'missing') return none('noBaseline')
  if (cmp.absoluteChange === null) return none('unavailable')
  const direction = signOf(cmp.absoluteChange)
  const tone = toneOf(direction, polarity)

  if (isRateFormat(format)) {
    const value = formatPoints(cmp.absoluteChange)
    return value === null ? none('unavailable') : { kind: 'points', value, direction, tone }
  }
  if (cmp.baselineState === 'zero') return { kind: 'fromZero', value: null, direction, tone }
  if (cmp.relativeChange === null) return { kind: 'relativeNa', value: null, direction, tone }
  const n = Number(cmp.relativeChange)
  if (!Number.isFinite(n)) return { kind: 'relativeNa', value: null, direction, tone }
  return { kind: 'relative', value: formatRelative(cmp.relativeChange), direction, tone }
}
