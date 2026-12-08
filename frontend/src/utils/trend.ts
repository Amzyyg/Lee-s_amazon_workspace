// Trend data binding helpers (AC-ADV-18/19). Pure functions; the chart host only renders what these return.
// Rules: a date without a point is a gap (never zero); the previous period is aligned by calendar offset,
// and is not drawn at all when it cannot be aligned honestly.
import type { DateRange } from '../types/common'
import { addDays, isIsoDate } from './dates'

const DAY_MS = 86_400_000

/** Whole days from a to b (b - a), both ISO dates. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS)
}

/**
 * X axis for a trend: every date of the expected range (so that missing days show as gaps) merged with the
 * dates of the returned points. When the expected range is unknown or longer than maxDays, only the point
 * dates are used. Result is sorted ascending without duplicates.
 */
export function buildAxis(pointDates: readonly string[], expected: DateRange | null | undefined, maxDays = 400): string[] {
  const set = new Set<string>(pointDates)
  if (expected && isIsoDate(expected.start) && isIsoDate(expected.end) && expected.start <= expected.end) {
    const span = daysBetween(expected.start, expected.end)
    if (span + 1 <= maxDays) {
      for (let offset = 0; offset <= span; offset++) set.add(addDays(expected.start, offset))
    }
  }
  return [...set].sort()
}

/** Values of one metric on the axis; null where there is no point or the point has no value. */
export function valuesOnAxis<T extends { date: string }>(
  axis: readonly string[],
  points: readonly T[],
  pick: (point: T) => string | null | undefined,
): Array<string | null> {
  const byDate = new Map<string, T>()
  for (const point of points) byDate.set(point.date, point)
  return axis.map((date) => {
    const point = byDate.get(date)
    if (point === undefined) return null
    return pick(point) ?? null
  })
}

/** Days by which the previous period lies before the current one (null when either period is unknown). */
export function previousOffsetDays(current: DateRange | null | undefined, previous: DateRange | null | undefined): number | null {
  if (!current || !previous) return null
  if (!isIsoDate(current.start) || !isIsoDate(previous.start)) return null
  return daysBetween(previous.start, current.start)
}

/**
 * Previous-period values placed under the current axis dates.
 * With a known offset each axis date d reads the previous point dated d - offset.
 * Without an offset, points are aligned by position only when the counts are equal and the axis is gap-free.
 * Returns null when no honest alignment exists (the previous line is then not drawn).
 */
export function previousOnAxis<T extends { date: string }>(
  axis: readonly string[],
  previousPoints: readonly T[],
  offsetDays: number | null,
  pick: (point: T) => string | null | undefined,
): Array<string | null> | null {
  if (offsetDays !== null) {
    const shifted = previousPoints.map((point) => ({ ...point, date: addDays(point.date, offsetDays) }))
    return valuesOnAxis(axis, shifted, pick)
  }
  if (previousPoints.length === axis.length) {
    return previousPoints.map((point) => pick(point) ?? null)
  }
  return null
}
