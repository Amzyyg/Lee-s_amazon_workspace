// Pure display formatting, unit conversion, route tab resolution, and lazy load coordination for Products.
// Counts and monetary amounts stay exact decimal strings end-to-end (never routed through Number);
// Number is used strictly for decorative SVG proportions and physical unit display conversion (in->cm, lb->kg).
import type { ProductRequestFailure } from '../../api/products'
import { t, type MessageKey } from '../../i18n'
import type { ProductListingsRequest, ProductsTabKey } from '../../types/products'
import { compareDecimals, groupDigits, roundDecimal, shiftDecimal } from '../goals/pgDecimal'

export type ProductsAsyncStatus = 'idle' | 'loading' | 'ok' | 'error'

export const INCH_TO_CM = 2.54
export const POUND_TO_KG = 0.45359237

const STRICT_DECIMAL_PARTS_RE = /^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))$/

const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
  USD: '$',
  GBP: '£',
  EUR: '€',
  JPY: '¥',
  CAD: 'C$',
  AUD: 'A$',
  MXN: 'MX$',
  SGD: 'S$',
  INR: '₹',
}

const shanghaiDateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

interface NormalizedDecimal {
  neg: boolean
  int: string
  frac: string
  trimmedFrac: string
  isZero: boolean
  /** Canonical form accepted by pgDecimal (`^(-)?(\d+)(?:\.(\d+))?$`). */
  canonical: string
}

function normalizeDecimalString(raw: number | string | null | undefined): NormalizedDecimal | null {
  if (raw === null || raw === undefined) return null
  let text: string
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null
    text = Object.is(raw, -0) ? '0' : String(raw)
  } else {
    text = raw.trim()
  }
  if (!text) return null
  const match = STRICT_DECIMAL_PARTS_RE.exec(text)
  if (!match) return null

  const sign = match[1]
  const intDigits = (match[2] ?? '0').replace(/^0+(?=\d)/, '') || '0'
  const fracDigits = match[3] ?? match[4] ?? ''
  const trimmedFrac = fracDigits.replace(/0+$/, '')
  const isZero = !/[1-9]/.test(intDigits + fracDigits)
  const neg = sign === '-' && !isZero
  const canonical = `${neg ? '-' : ''}${intDigits}${fracDigits.length > 0 ? `.${fracDigits}` : ''}`

  return {
    neg,
    int: intDigits,
    frac: fracDigits,
    trimmedFrac,
    isZero,
    canonical,
  }
}

/**
 * Resolves `/overview/products/:tab?`:
 * - absent (`undefined` or `''`) -> `'overview'`
 * - `'overview'` | `'listings'` -> exact tab
 * - any other value -> `null` (invalid)
 */
export function parseProductsTabParam(raw: unknown): ProductsTabKey | null {
  if (raw === undefined || raw === '') return 'overview'
  if (raw === 'overview' || raw === 'listings') return raw
  return null
}

export interface ProductsLoadNeeds {
  loadOverview: boolean
  loadFilters: boolean
  loadListings: boolean
}

/**
 * Lazy tab request decision:
 * - Direct or active `'listings'` tab only requests filters + listings, never overview.
 * - Direct or active `'overview'` tab only requests overview, never filters or listings.
 */
export function resolveProductsTabLoadNeeds(
  activeTab: ProductsTabKey,
  statuses: {
    overview: ProductsAsyncStatus
    filters: ProductsAsyncStatus
    listings: ProductsAsyncStatus
  },
  listingsKeyChanged = false,
): ProductsLoadNeeds {
  if (activeTab === 'overview') {
    return {
      loadOverview: statuses.overview === 'idle',
      loadFilters: false,
      loadListings: false,
    }
  }
  return {
    loadOverview: false,
    loadFilters: statuses.filters === 'idle',
    loadListings: statuses.listings === 'idle' || listingsKeyChanged,
  }
}

export function buildListingsRequestKey(params: ProductListingsRequest): string {
  const categoryL1 = params.categoryL1 ?? ''
  const categoryL2 = categoryL1 ? (params.categoryL2 ?? '') : ''
  return JSON.stringify([
    params.status ?? 'all',
    params.site ?? '',
    params.shop ?? '',
    params.operator ?? '',
    params.developer ?? '',
    categoryL1,
    categoryL2,
    params.page ?? 1,
    params.pageSize ?? 50,
  ])
}

/**
 * Decorative / physical-conversion number parser ONLY (SVG donut/bar widths and in->cm / lb->kg display).
 * Never use for monetary amounts or count strings.
 */
export function parseStrictNumber(raw: number | string | null | undefined): number | null {
  const d = normalizeDecimalString(raw)
  if (!d) return null
  const parsed = Number(d.canonical)
  if (!Number.isFinite(parsed)) return null
  return Object.is(parsed, -0) ? 0 : parsed
}

/**
 * Exact decimal/count string formatter (preserves arbitrary precision > 2^53, negative signs, and 0 vs null).
 */
export function formatRawMetric(raw: number | string | null | undefined): string {
  const d = normalizeDecimalString(raw)
  if (!d) return '—'
  if (d.isZero) return '0'
  return `${d.neg ? '-' : ''}${groupDigits(d.int)}${d.trimmedFrac ? `.${d.trimmedFrac}` : ''}`
}

export function formatSharePercent(shareRatio: string | null | undefined): string {
  const d = normalizeDecimalString(shareRatio)
  if (!d) return '—'
  if (d.isZero) return '0.0%'
  const shifted = shiftDecimal(d.canonical, 2)
  if (!shifted) return '—'
  const absShifted = shifted.startsWith('-') ? shifted.slice(1) : shifted
  if (compareDecimals(absShifted, '0.1') < 0) {
    return `${roundDecimal(shifted, 2)}%`
  }
  return `${roundDecimal(shifted, 1)}%`
}

export function formatRatingStar(raw: number | string | null | undefined): string {
  const d = normalizeDecimalString(raw)
  if (!d) return '—'
  const rounded = roundDecimal(d.canonical, 1)
  return rounded === '-0.0' ? '0.0' : rounded
}

/**
 * Exact local-currency amount formatter (never routes through Number, never converts to CNY, never guesses currency).
 */
export function formatLocalMoney(
  amount: number | string | null | undefined,
  currency: string | null | undefined,
): string {
  const d = normalizeDecimalString(amount)
  if (!d) return '—'

  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : ''
  const sign = d.neg ? '-' : ''
  const groupedInt = groupDigits(d.int)
  const frac = d.trimmedFrac.length > 2 ? d.trimmedFrac : d.trimmedFrac.padEnd(2, '0')

  if (!code) {
    return `${sign}${groupedInt}.${frac} (${t('products.meta.currencyUnstated')})`
  }

  const symbol = CURRENCY_SYMBOLS[code] ?? ''
  const formattedAbs = code === 'JPY' && d.trimmedFrac === '' ? groupedInt : `${groupedInt}.${frac}`

  return symbol ? `${sign}${symbol}${formattedAbs} ${code}` : `${sign}${formattedAbs} ${code}`
}

export function formatRawMoneyTitle(
  amount: string | null | undefined,
  currency: string | null | undefined,
): string | undefined {
  if (amount === null || amount === undefined || amount.trim() === '') return undefined
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : ''
  return code ? `${amount} ${code}` : amount
}

export function convertInchesToCm(inches: number | string | null | undefined): number | null {
  const num = parseStrictNumber(inches)
  if (num === null || num < 0) return null
  return num * INCH_TO_CM
}

export function formatInchesAsCm(inches: number | string | null | undefined, fractionDigits = 2): string {
  const cm = convertInchesToCm(inches)
  if (cm === null) return '—'
  return `${cm.toFixed(fractionDigits)} cm`
}

export function convertPoundsToKg(pounds: number | string | null | undefined): number | null {
  const num = parseStrictNumber(pounds)
  if (num === null || num < 0) return null
  return num * POUND_TO_KG
}

export function formatPoundsAsKg(pounds: number | string | null | undefined, fractionDigits = 3): string {
  const kg = convertPoundsToKg(pounds)
  if (kg === null) return '—'
  return `${kg.toFixed(fractionDigits)} kg`
}

export function formatOriginalImperial(
  raw: number | string | null | undefined,
  unit: 'in' | 'lb',
): string {
  const d = normalizeDecimalString(raw)
  if (!d || d.neg) return '—'
  const text = d.isZero ? '0' : `${groupDigits(d.int)}${d.trimmedFrac ? `.${d.trimmedFrac}` : ''}`
  return `${text} ${unit}`
}

export function formatBeijingDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return shanghaiDateTimeFormatter.format(date).replace(/\//g, '-')
}

export function isSelectableRootCategory(key: string): boolean {
  return key !== 'conflict' && key !== 'unclassified'
}

export function formatProductFailureMessage(
  failure: ProductRequestFailure | null,
  fallbackKey: MessageKey,
): string {
  if (!failure) return t(fallbackKey)
  if (failure.serverMessage) return failure.serverMessage
  if (failure.kind === 'unavailable') return t('products.error.unavailable')
  if (failure.kind === 'notFound') return t('products.error.notFound')
  if (failure.kind === 'invalidRequest') return t('products.error.invalidRequest')
  if (failure.apiError.kind === 'invalid') return t('products.error.invalidShape')
  if (failure.apiError.kind === 'network') return t('products.error.network')
  if (failure.apiError.kind === 'timeout') return t('products.error.timeout')
  return t(fallbackKey)
}
