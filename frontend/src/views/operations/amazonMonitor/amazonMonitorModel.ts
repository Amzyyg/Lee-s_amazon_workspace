// Pure display model of the cloud monitoring dashboard: target / date selection, shop-day comparison states, merchandise
// card formatting (stars, price, offers), keyword hour cells with hour-over-hour trend, the fixed-keyword rank pivot, safe
// links and late-response guards. No Vue, no network. Nothing here invents a value: missing stays missing.
import {
  AMZ_CODE_INVALID_QUERY,
  AMZ_CODE_NOT_CONFIGURED,
  AMZ_CODE_NOT_FOUND,
  AMZ_CODE_UNAVAILABLE,
} from '../../../api/amazonMonitor'
import { LOGIN_REQUIRED, type ApiError } from '../../../api/http'
import { t, type MessageKey } from '../../../i18n'
import type {
  AmzComparisonStatus,
  AmzDayView,
  AmzKeywordHour,
  AmzKeywordMatrixRow,
  AmzKeywords,
  AmzKeywordsQuery,
  AmzProduct,
  AmzProducts,
  AmzRankSlot,
  AmzRun,
  AmzScope,
  AmzShopDay,
  AmzShopDayQuery,
  AmzTarget,
  AmzTargetType,
} from '../../../types/amazonMonitor'

export const AMZ_TABS = ['shop', 'asin', 'keyword'] as const
export type AmzLayout = 'table' | 'cards'
export type AmzTab = (typeof AMZ_TABS)[number]
export const AMZ_HOURS: readonly number[] = Array.from({ length: 24 }, (_, hour) => hour)
export const PRODUCT_PAGE_SIZES = [20, 50, 100] as const
export const RESULT_PAGE_SIZES = [20, 50, 100] as const
export const DEFAULT_TOP_N = 20
export const TITLE_CHARS = 30
export type KeywordMode = 'asin' | 'keyword'

/* ---------------------------------------------------------------- text / links */

/** Empty or missing -> an em dash. A zero or a "0" is a real value and is kept as is. */
export function orDash(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  return String(value)
}

/** Only http(s) URLs are ever linked or loaded. Anything else (javascript:, data:, relative, malformed) yields null. */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (text === '' || text.length > 2048) return null
  try {
    const url = new URL(text)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.username !== '' || url.password !== '') return null
    return url.href
  } catch {
    return null
  }
}

/**
 * Price text exactly as stored plus the explicit source currency code ("32,34 €" + "EUR" -> "32,34 € EUR": a symbol is not a
 * code). The code is not appended a second time when the text already contains that same code, and never inferred.
 */
export function priceText(price: string | null, currency: string | null): string {
  if (price === null || price.trim() === '') return '—'
  const code = currency?.trim() ?? ''
  if (code === '') return price
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (new RegExp(`(^|[^A-Za-z])${escaped}([^A-Za-z]|$)`, 'i').test(price)) return price
  return `${price} ${code}`
}

/** A source list price is shown as received (e.g. "40,43 €"): the current price already conveys the currency code. */
export function hasValue(value: string | null): value is string {
  return value !== null && value.trim() !== ''
}

export function ratingText(rating: string | null, reviews: string | null): string {
  const hasRating = rating !== null && rating !== ''
  const hasReviews = reviews !== null && reviews !== ''
  if (!hasRating && !hasReviews) return '—'
  return `${hasRating ? rating : '—'} (${hasReviews ? reviews : '—'})`
}

export function isSkippedDetail(status: string | null): boolean {
  return status !== null && /skip/i.test(status)
}

/** The first `max` Unicode characters (code points) of a title; the full title stays available to the caller. */
export function shortTitle(title: string | null, max = TITLE_CHARS): string {
  if (title === null) return ''
  const chars = Array.from(title.trim())
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('')
}

/** Star fill as a CSS percentage of five stars, from the REAL fractional value (3.9 -> 78%). null = no stars at all. */
export function starFill(value: number | null): string | null {
  if (value === null || !Number.isFinite(value) || value < 0 || value > 5) return null
  return `${Math.round((value / 5) * 1000) / 10}%`
}

/** A rating value as written locally (3.9, 4, 4.25), never padded or rounded up. */
export function ratingNumber(value: number): string {
  return String(Math.round(value * 100) / 100)
}

/**
 * Plain text of a source promotion / coupon / badge string. Source strings may carry HTML or CSS text; it is stripped here
 * (never rendered as markup anywhere) so only genuine words remain. Empty result = no meaningful text.
 */
export function cleanSourceText(value: string | null): string {
  if (value === null) return ''
  let text = value.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
  text = text.replace(/<[^>]*>/g, ' ')
  text = text.replace(/(?:[.#@][\w-][^\s{}]*\s*)*\{[^{}]*\}/g, ' ')
  text = text.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/g, "'")
  return text.replace(/\s+/g, ' ').trim()
}

export type OfferKind = 'coupon' | 'promotion' | 'deal' | 'badge'
export interface OfferChip {
  kind: OfferKind
  /** Compact localized label; empty for a non-promotional badge (its own text is the label). */
  label: string
  /** Genuine source words (cleaned); may be empty when the source only proves the offer exists. */
  text: string
}

/**
 * Coupon (green), promotion and deals incl. lightning / limited-time (red), other badges (neutral). Missing, blank or
 * markup / style-only source text is no evidence -> no chip. Authoritative deal flags earn a chip even without text.
 */
export function offerChips(product: AmzProduct): OfferChip[] {
  const chips: OfferChip[] = []
  const coupon = cleanSourceText(product.coupon)
  if (coupon !== '') chips.push({ kind: 'coupon', label: t('amz.offer.coupon'), text: coupon })
  const dealText = cleanSourceText(product.dealBadge)
  if (product.isLightningDeal || product.isLimitedTimeDeal || dealText !== '') {
    const label = t(product.isLightningDeal ? 'amz.offer.lightning' : product.isLimitedTimeDeal ? 'amz.offer.limited' : 'amz.offer.deal')
    chips.push({ kind: 'deal', label, text: dealText.toLowerCase() === label.toLowerCase() ? '' : dealText })
  }
  const promotion = cleanSourceText(product.promotion)
  if (promotion !== '' && promotion !== dealText) chips.push({ kind: 'promotion', label: t('amz.offer.promotion'), text: promotion })
  const badge = cleanSourceText(product.badge)
  if (badge !== '' && badge !== dealText) chips.push({ kind: 'badge', label: '', text: badge })
  return chips
}

/* ---------------------------------------------------------------- targets */

export function targetsOfType(targets: readonly AmzTarget[], type: AmzTargetType): AmzTarget[] {
  return targets.filter((target) => target.type === type)
}

/** The first enabled target, else the first target (a disabled target keeps its stored history readable). */
export function defaultTargetId(targets: readonly AmzTarget[]): string | null {
  return (targets.find((target) => target.enabled) ?? targets[0])?.id ?? null
}

export function resolveTargetId(targets: readonly AmzTarget[], current: string | null): string | null {
  return current !== null && targets.some((target) => target.id === current) ? current : defaultTargetId(targets)
}

export function targetLabel(target: AmzTarget): string {
  const detail = target.type === 'keyword' ? target.keyword : target.type === 'asin' ? target.asin : target.sellerId
  const base = `${target.name} · ${target.site}`
  return detail !== null && detail !== '' && detail !== target.name ? `${base} · ${detail}` : base
}

/** Rail line of a target: its human name, else its source identity. */
export function targetName(target: AmzTarget): string {
  const identity = target.type === 'keyword' ? target.keyword : target.type === 'asin' ? target.asin : target.sellerId
  return target.name !== '' ? target.name : identity || target.id
}

export function isCompletedState(state: string): boolean {
  return state.trim().toLowerCase() === 'completed'
}

export interface SiteGroup { site: string; targets: AmzTarget[] }

/** Keyword targets grouped by their exact site string (first-seen order); disabled targets stay listed for history. */
export function groupBySite(targets: readonly AmzTarget[]): SiteGroup[] {
  const groups = new Map<string, AmzTarget[]>()
  for (const target of targets) {
    const list = groups.get(target.site)
    if (list) list.push(target)
    else groups.set(target.site, [target])
  }
  return [...groups.entries()].map(([site, list]) => ({ site, targets: list }))
}

/* ---------------------------------------------------------------- dates */

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function isDay(value: string | null | undefined): value is string {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/** Calendar day arithmetic on a source yyyy-mm-dd (UTC math, no time zone reinterpretation). */
export function shiftDay(day: string, delta: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + delta)
  return date.toISOString().slice(0, 10)
}

/** Distinct source business dates of the loaded runs, newest first. Only real stored runs contribute (no "today"). */
export function availableRunDates(runs: readonly AmzRun[]): string[] {
  return [...new Set(runs.map((run) => run.runDate).filter((date) => DATE_PATTERN.test(date)))].sort().reverse()
}

export interface DateSelection {
  date: string | null
  /** The user chose this date explicitly; it is kept on refresh and never replaced by another date. */
  pinned: boolean
  /** The pinned date has no stored run among the loaded runs (shown as "no collection", never a fallback). */
  unstored: boolean
}

/** Default = the latest date that actually has a run. An explicit date always wins, even without data (no fallback). */
export function resolveRunDate(dates: readonly string[], explicit: string | null): DateSelection {
  if (explicit !== null) return { date: explicit, pinned: true, unstored: !dates.includes(explicit) }
  return { date: dates[0] ?? null, pinned: false, unstored: false }
}

/** The stored collection of one exact date: published first, else the latest completed, else the latest run of that date. */
export function runForDate(runs: readonly AmzRun[], date: string | null): AmzRun | null {
  if (date === null) return null
  const sameDay = runs.filter((run) => run.runDate === date)
  return sameDay.find((run) => run.published) ?? sameDay.find((run) => isCompletedState(run.state)) ?? sameDay[0] ?? null
}

/** Adjacent stored date (older = +1 step back in time). null at the edge. */
export function adjacentDate(dates: readonly string[], current: string | null, direction: -1 | 1): string | null {
  if (current === null || dates.length === 0) return null
  const sorted = [...dates].sort()
  if (direction < 0) return [...sorted].reverse().find((date) => date < current) ?? null
  return sorted.find((date) => date > current) ?? null
}

/* ---------------------------------------------------------------- shop day */

export const DAY_VIEWS: readonly AmzDayView[] = ['all', 'added', 'removed']

/** Comparison states that make NEW / REMOVED unknown. `comparable` needs no note. */
export function comparisonNoteKey(status: AmzComparisonStatus): MessageKey | null {
  return status === 'comparable' ? null : (`amz.day.status.${status}` as MessageKey)
}

/** A kept shop-day response is shown only for the same shop, view and date identity it was requested for. */
export function shopDayMatch(data: AmzShopDay | null, params: AmzShopDayQuery | null, query: AmzShopDayQuery | null): data is AmzShopDay {
  if (data === null || params === null || query === null) return false
  if (data.targetId !== query.targetId || params.targetId !== query.targetId) return false
  if (params.view !== query.view || data.view !== query.view || params.date !== query.date) return false
  return query.date === null || data.date === query.date
}

/* ---------------------------------------------------------------- errors / automation */

export type AmzErrorKind = 'notConfigured' | 'unavailable' | 'invalidQuery' | 'notFound' | 'loginRequired' | 'network' | 'timeout' | 'invalid' | 'http'

/** Distinct honest failure classes: not configured, database unavailable, bad query and unknown record are never an empty list. */
export function classifyAmzError(error: ApiError): AmzErrorKind {
  const code = error.code
  if (code === LOGIN_REQUIRED) return 'loginRequired'
  if (code === AMZ_CODE_NOT_CONFIGURED) return 'notConfigured'
  if (code === AMZ_CODE_UNAVAILABLE) return 'unavailable'
  if (code === AMZ_CODE_INVALID_QUERY) return 'invalidQuery'
  if (code === AMZ_CODE_NOT_FOUND) return 'notFound'
  if (error.kind === 'unavailable') return 'unavailable'
  if (error.kind === 'network') return 'network'
  if (error.kind === 'timeout') return 'timeout'
  if (error.kind === 'invalid') return 'invalid'
  if (error.status === 404) return 'notFound'
  if (error.status === 400) return 'invalidQuery'
  return 'http'
}

export type AutomationKind = 'on' | 'off' | 'unknown'

/** Settings flag only. `null` is "unknown" - never off and never an online / worker-health claim. */
export function automationKind(flag: boolean | null): AutomationKind {
  return flag === null ? 'unknown' : flag ? 'on' : 'off'
}

/* ---------------------------------------------------------------- late-response guards */

/** A kept previous response must never be shown for a different target / run than the one now selected. */
export function productsMatch(data: AmzProducts | null, targetId: string | null, runId: string | null): data is AmzProducts {
  return data !== null && targetId !== null && runId !== null && data.targetId === targetId && data.run.id === runId
}

export function keywordsMatch(data: AmzKeywords | null, query: AmzKeywordsQuery | null): data is AmzKeywords {
  if (data === null || query === null) return false
  if (data.targetId !== query.targetId || data.date !== query.date || data.scope !== query.scope || data.topN !== query.topN) return false
  return query.hour === null || data.selectedHour === query.hour
}

/* ---------------------------------------------------------------- keyword hours */

export type HourState = 'missing' | 'complete' | 'partial'

export interface HourColumn {
  hour: number
  state: HourState
  resultCount: number | null
  run: AmzRun | null
}

/** Always 24 columns. An hour without a stored run is `missing` (no synced record), never a zero. */
export function buildHourColumns(hours: readonly AmzKeywordHour[]): HourColumn[] {
  const byHour = new Map(hours.map((entry) => [entry.hour, entry]))
  return AMZ_HOURS.map((hour) => {
    const entry = byHour.get(hour)
    if (!entry) return { hour, state: 'missing', resultCount: null, run: null }
    return { hour, state: entry.complete ? 'complete' : 'partial', resultCount: entry.resultCount, run: entry.run }
  })
}

export type CellKind =
  /** No stored run for this hour: "no synced record". */
  | 'missingHour'
  /** The hour has a run but this ASIN was not observed in its TopN / scope. Not a rank, not a zero. */
  | 'notObserved'
  | 'ranked'
  /** Observed but the source gave no rank for the scope. */
  | 'observedNoRank'

/** Hour-over-hour direction against the IMMEDIATELY preceding hour only. `none` = not comparable (gap, partial, unknown page). */
export type Trend = 'up' | 'down' | 'same' | 'none'

export interface CellView {
  hour: number
  kind: CellKind
  rank: number | null
  pageNumber: number | null
  placements: string[]
  hourState: HourState
  trend: Trend
  /** The preceding hour's rank / page when the trend is known. */
  fromRank: number | null
  fromPage: number | null
}

/** Sponsored / all positions restart on every page: they are only comparable as (page, position). */
export function usesPages(scope: AmzScope): boolean {
  return scope !== 'organic'
}

function comparable(scope: AmzScope, cell: CellView): boolean {
  if (cell.kind !== 'ranked' || cell.rank === null || cell.rank <= 0 || cell.hourState !== 'complete') return false
  return !usesPages(scope) || (cell.pageNumber !== null && cell.pageNumber >= 1)
}

/** Lexicographic (page, rank) for sponsored / all; organic_position alone for organic. Negative = `a` ranks better. */
export function compareRankKey(scope: AmzScope, a: { rank: number; pageNumber: number | null }, b: { rank: number; pageNumber: number | null }): number {
  if (usesPages(scope)) {
    const page = (a.pageNumber ?? 0) - (b.pageNumber ?? 0)
    if (page !== 0) return page
  }
  return a.rank - b.rank
}

export function trendBetween(scope: AmzScope, previous: CellView | undefined, current: CellView): Trend {
  if (!previous || previous.hour !== current.hour - 1) return 'none'
  if (!comparable(scope, previous) || !comparable(scope, current)) return 'none'
  const delta = compareRankKey(scope, { rank: current.rank!, pageNumber: current.pageNumber }, { rank: previous.rank!, pageNumber: previous.pageNumber })
  return delta < 0 ? 'up' : delta > 0 ? 'down' : 'same'
}

export function rowCells(columns: readonly HourColumn[], row: AmzKeywordMatrixRow, scope: AmzScope = 'organic'): CellView[] {
  const byHour = new Map(row.cells.map((cell) => [cell.hour, cell]))
  const cells: CellView[] = columns.map((column) => {
    const cell = byHour.get(column.hour)
    const base = { hour: column.hour, hourState: column.state, trend: 'none' as Trend, fromRank: null, fromPage: null }
    if (column.state === 'missing') return { ...base, kind: 'missingHour', rank: null, pageNumber: null, placements: [] }
    if (!cell) return { ...base, kind: 'notObserved', rank: null, pageNumber: null, placements: [] }
    return { ...base, kind: cell.rank === null ? 'observedNoRank' : 'ranked', rank: cell.rank, pageNumber: usesPages(scope) ? cell.pageNumber : null, placements: cell.placements }
  })
  for (let index = 1; index < cells.length; index++) {
    const current = cells[index]!
    const previous = cells[index - 1]
    const trend = trendBetween(scope, previous, current)
    if (trend !== 'none' && previous) cells[index] = { ...current, trend, fromRank: previous.rank, fromPage: previous.pageNumber }
  }
  return cells
}

/** Compact page tag of a sponsored / all rank: nothing on page 1, "P2" on page 2, "P?" when the page is unknown. */
export function pageTag(scope: AmzScope, pageNumber: number | null): string {
  if (!usesPages(scope)) return ''
  if (pageNumber === null) return 'P?'
  return pageNumber === 1 ? '' : `P${pageNumber}`
}

/** Full readable rank: "#5" (organic) or "page 2 · #5" (sponsored / all). */
export function rankPhrase(scope: AmzScope, rank: number, pageNumber: number | null): string {
  if (!usesPages(scope)) return t('amz.kw.rank', { rank })
  return pageNumber === null ? t('amz.kw.rankPageUnknown', { rank }) : t('amz.kw.rankPage', { page: pageNumber, rank })
}

/* ---------------------------------------------------------------- fixed keyword: rank x hour pivot */

export interface PivotOccupant { asin: string; placement: string }
export type PivotCellState = 'missingHour' | 'empty' | 'occupied'
export interface PivotCell { hour: number; state: PivotCellState; hourState: HourState; occupants: PivotOccupant[] }
export interface PivotRow { key: string; rank: number; pageNumber: number | null; cells: PivotCell[] }

/**
 * Rows = the actual rank keys present in the rank slots (organic: organic_position; sponsored / all: (page, position)),
 * columns = 24 hours, cells = every occupying ASIN. Nothing is invented: no empty slot rows, no deduplication of an ASIN
 * that appears at several ranks or of tied occupants of one key. Built ONLY from rankSlots, never from the ASIN matrix.
 */
export function buildRankPivot(columns: readonly HourColumn[], slots: readonly AmzRankSlot[], scope: AmzScope): PivotRow[] {
  const paged = usesPages(scope)
  const rows = new Map<string, { rank: number; pageNumber: number | null; byHour: Map<number, PivotOccupant[]> }>()
  for (const slot of slots) {
    const pageNumber = paged ? slot.pageNumber : null
    const key = `${pageNumber ?? '-'}:${slot.rank}`
    let row = rows.get(key)
    if (!row) { row = { rank: slot.rank, pageNumber, byHour: new Map() }; rows.set(key, row) }
    const list = row.byHour.get(slot.hour)
    if (list) list.push({ asin: slot.asin, placement: slot.placement })
    else row.byHour.set(slot.hour, [{ asin: slot.asin, placement: slot.placement }])
  }
  const pageOrder = (page: number | null): number => (page === null ? Number.MAX_SAFE_INTEGER : page)
  return [...rows.entries()]
    .sort(([, a], [, b]) => pageOrder(a.pageNumber) - pageOrder(b.pageNumber) || a.rank - b.rank)
    .map(([key, row]) => ({
      key,
      rank: row.rank,
      pageNumber: row.pageNumber,
      cells: columns.map((column) => {
        const occupants = row.byHour.get(column.hour) ?? []
        const state: PivotCellState = occupants.length > 0 ? 'occupied' : column.state === 'missing' ? 'missingHour' : 'empty'
        return { hour: column.hour, state, hourState: column.state, occupants }
      }),
    }))
}

/* ---------------------------------------------------------------- placements / hours */

/** One-glyph marker of a placement inside a matrix cell; an unknown source value is shown as received. */
export function placementShort(value: string): string {
  const key = value.trim().toLowerCase()
  if (key === 'organic') return t('amz.placement.organicShort')
  if (key === 'sponsored') return t('amz.placement.sponsoredShort')
  return value
}

/** Matrix rows rendered per step; the union can reach 2400 ASINs, so the rest is revealed on request (never silently dropped). */
export const MATRIX_STEP = 100

export function placementLabel(value: string): string {
  const key = value.trim().toLowerCase()
  if (key === 'organic') return t('amz.placement.organic')
  if (key === 'sponsored') return t('amz.placement.sponsored')
  return value
}

export function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

/** Whether the selected-hour panel shows results, a missing hour, or "nothing in this scope". */
export type HourDetailState = 'noHours' | 'missingHour' | 'noResults' | 'results'

export function hourDetailState(data: AmzKeywords): HourDetailState {
  if (data.hours.length === 0 && data.selectedHour === null) return 'noHours'
  if (data.selectedRun === null) return 'missingHour'
  return data.results.length === 0 ? 'noResults' : 'results'
}
