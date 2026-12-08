// Display formatting only. Decimal strings may be converted to Number for DISPLAY;
// copy and computation never use the converted value (DESIGN_APPROVAL 9).
import type { MetricFormat } from '../config/metrics'

/** Display locale for numbers. The parent may switch it with localization; layout does not depend on it. */
export const DISPLAY_LOCALE = 'en-US'

const integerFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 0 })
const twoDecimalFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const flexibleFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 4 })

/**
 * Amounts are shown as 2-decimal numbers WITHOUT symbols; the currency code is always shown in a
 * dedicated currency column or caption so that same-symbol currencies are never confused.
 */
export function formatDecimal(value: string, format: MetricFormat): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return value
  switch (format) {
    case 'integer':
      return integerFormat.format(n)
    case 'currency':
    case 'ratio':
      return twoDecimalFormat.format(n)
    case 'percent':
      return `${twoDecimalFormat.format(n * 100)}%`
    case 'decimal':
    default:
      return flexibleFormat.format(n)
  }
}

export function formatSigned(value: string, format: MetricFormat): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return value
  const body = formatDecimal(String(Math.abs(n)), format)
  if (n > 0) return `+${body}`
  if (n < 0) return `-${body}`
  return body
}

/** Relative change is a fraction (0.12 = +12%). */
export function formatRelative(value: string): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return value
  const body = `${twoDecimalFormat.format(Math.abs(n) * 100)}%`
  if (n > 0) return `+${body}`
  if (n < 0) return `-${body}`
  return body
}

export function signOf(value: string | null): -1 | 0 | 1 | null {
  if (value === null) return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return n > 0 ? 1 : n < 0 ? -1 : 0
}

const timestampFormat = new Intl.DateTimeFormat(DISPLAY_LOCALE, {
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
})

export function formatTimestamp(value: string | null): string | null {
  if (value === null) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return timestampFormat.format(date)
}

/** ISO dates are shown as-is (YYYY-MM-DD) to avoid time-zone shifts. */
export function formatDate(value: string | null): string | null {
  return value
}

export function formatCount(value: number | null): string | null {
  return value === null ? null : integerFormat.format(value)
}

/** Shortens display text without altering the underlying value (AC-DAT-11). */
export function shortenMiddle(value: string, max: number): string {
  if (value.length <= max) return value
  const keep = Math.max(4, Math.floor((max - 3) / 2))
  return `${value.slice(0, keep)}...${value.slice(-keep)}`
}

/**
 * One compact "shop:site" label. A site label that already carries the shop (e.g. shop "AZ01EU", site "AZ01EU:IT")
 * is shown alone, so the shop is never repeated; unrelated labels are joined with a colon. Missing parts stay missing (null).
 */
export function formatShopSite(shop: string | null | undefined, site: string | null | undefined): string | null {
  const s = shop?.trim() ? shop.trim() : null
  const m = site?.trim() ? site.trim() : null
  if (s === null) return m
  if (m === null) return s
  const sl = s.toLowerCase()
  const ml = m.toLowerCase()
  if (ml === sl || ml.startsWith(sl + ':')) return m
  if (sl.startsWith(ml + ':')) return s
  return s + ':' + m
}