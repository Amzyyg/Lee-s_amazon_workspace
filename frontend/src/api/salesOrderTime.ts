// Order-time distribution v2 API adapter, runtime validators & calendar/timezone helpers (/api/sales/order-time/*).
import { t } from '../i18n'
import { getJson, postJson, type QueryParams } from './http'
import { ValidationError, arr, int, intOrNull, nullable, oneOf, rec, str, strArr, strOrNull, type Parser } from './validate'

export const UNCLASSIFIED_CATEGORY_ID = '__uncategorized__'

export type OrderTimeTarget = 'all' | 'category' | 'asin'
export type OrderTimePeriodMode = 'week' | 'month' | 'year'
export type OrderTimeWeeks = 4 | 8 | 12
export type OrderTimeMetric = 'orders' | 'units'
export type OrderTimeDisplay = 'share' | 'count' | 'daily'
export type OrderTimeMultiMode = 'merged' | 'split'
export type OrderTimeCompareMode = 'none' | 'previous' | 'lastYear'
export type OrderTimeHeatView = 'dist' | 'diff'
export type OrderTimeAsinMode = 'search' | 'exact'
export type OrderTimeCoverageState = 'complete' | 'partial' | 'unknown'
export type OrderTimeCategoryCoverageState = 'complete' | 'partial' | 'unknown' | 'notApplicable'

export interface OrderTimeCountryOption {
  code: string
  label: string
}

export interface OrderTimeCategoryOption {
  id: string
  label: string
  parentId: string | null
}

export interface OrderTimePromotionOption {
  id: string
  name: string
  countryCodes: string[]
  start: string
  end: string
}

export interface OrderTimeOptionsResponse {
  countries: OrderTimeCountryOption[]
  categories: OrderTimeCategoryOption[]
  promotions: OrderTimePromotionOption[]
  observedStart: string | null
  observedEnd: string | null
  lastFinishedDate: string | null
  hasLastFinishedDate: boolean
  verifiedThrough: string | null
  timeZones: string[]
}

export interface OrderTimeAsinQuery {
  q: string
  mode: OrderTimeAsinMode
  after?: string | null
}

export interface OrderTimeAsinResponse {
  items: string[]
  nextCursor: string | null
}

export interface OrderTimeCount {
  orders: number
  units: number
}

export interface OrderTimeCommonFilter {
  countryCodes: string[]
  target: OrderTimeTarget
  value: string | null
  periodMode: OrderTimePeriodMode
  weeks?: OrderTimeWeeks
  from?: string
  to?: string
  excludePromotions: boolean
  promotionIds?: string[]
}

export interface OrderTimeQueryRequest extends OrderTimeCommonFilter {
  compare: OrderTimeCompareMode
}

export type OrderTimeCategoryCountsRequest = Omit<OrderTimeCommonFilter, 'target' | 'value'>

export interface OrderTimeCellRequest extends OrderTimeCommonFilter {
  weekday: number
  hour: number
  siteCode?: string
}

export interface OrderTimePeriod {
  mode: OrderTimePeriodMode
  weeks: number | null
  requestedStart: string | null
  requestedEnd: string | null
  start: string | null
  end: string | null
  calendarDays: number
  weekdayCounts: number[]
  excludedDates: string[]
}

export interface OrderTimeCoverage {
  state: OrderTimeCoverageState
  verifiedThrough: string | null
  gapDates: string[]
  categoryState: OrderTimeCategoryCoverageState
}

export interface OrderTimeBlock {
  cells: OrderTimeCount[][]
  byHour: OrderTimeCount[]
  byWeekday: OrderTimeCount[]
  total: OrderTimeCount
  missingHour: OrderTimeCount
  period: OrderTimePeriod
}

export interface OrderTimeSiteSlice {
  cells: OrderTimeCount[][]
  total: OrderTimeCount
  missingHour: OrderTimeCount
}

export interface OrderTimeSiteBlock {
  code: string
  label: string
  timeZones: string[]
  current: OrderTimeSiteSlice
  comparison: OrderTimeSiteSlice | null
}

export interface OrderTimeQueryResponse {
  current: OrderTimeBlock
  comparison: OrderTimeBlock | null
  sites: OrderTimeSiteBlock[]
  coverage: OrderTimeCoverage
  timeZones: string[]
  asOf: string | null
}

export interface OrderTimeCategoryCountItem {
  id: string
  orders: number
}

export interface OrderTimeCategoryCountsResponse {
  periodStart: string | null
  periodEnd: string | null
  items: OrderTimeCategoryCountItem[]
}

export interface OrderTimeCellAsin {
  asin: string
  title: string | null
  orders: number
  units: number
}

export interface OrderTimeCellSite {
  code: string
  label: string
  orders: number
  units: number
}

export interface OrderTimeCellResponse {
  total: OrderTimeCount
  asins: OrderTimeCellAsin[]
  otherAsins: OrderTimeCount
  sites: OrderTimeCellSite[]
}

export interface CalendarPeriodChoice {
  value: string
  label: string
}

export type UnavailablePeriodReason = 'unknown-timezone' | 'zero-elapsed-days' | 'undetermined'

export interface UnavailablePeriodContext {
  period: OrderTimePeriod
  timeZones: readonly string[]
  lastFinishedDate: string | null
  hasLastFinishedDate: boolean
}

export interface ResolvedCountryNames {
  code: string
  sourceLabel: string
  zhName: string | null
  primaryName: string
  display: string
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const REGION_SUBTAG = /^(?:[A-Z]{2}|\d{3})$/
const CJK_CHAR = /[\u4e00-\u9fff]/
const ZH_REGION_NAMES: Intl.DisplayNames | null = (() => {
  try {
    return typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
      ? new Intl.DisplayNames('zh-CN', { type: 'region' })
      : null
  } catch {
    return null
  }
})()

export function resolveCountryZhName(code: string): string | null {
  const upper = code.trim().toUpperCase()
  if (!upper || upper === 'ALL' || upper === 'ZZ') return null
  const isoCode = upper === 'UK' ? 'GB' : upper
  if (!REGION_SUBTAG.test(isoCode) || ZH_REGION_NAMES === null) return null
  try {
    const resolved = ZH_REGION_NAMES.of(isoCode)?.trim()
    if (!resolved || resolved === '未知地区' || resolved.toUpperCase() === isoCode || resolved.toUpperCase() === upper) {
      return null
    }
    return resolved
  } catch {
    return null
  }
}

export function describeCountryOption(code: string, rawLabel?: string | null): ResolvedCountryNames {
  const trimmedCode = code.trim()
  if (trimmedCode === 'ALL') {
    const allLabel = t('orderTime.filter.allSites')
    return {
      code: 'ALL',
      sourceLabel: allLabel,
      zhName: allLabel,
      primaryName: allLabel,
      display: allLabel,
    }
  }
  const sourceLabel = (rawLabel ?? '').trim()
  const hasDistinctSource = sourceLabel !== '' && sourceLabel.toUpperCase() !== trimmedCode.toUpperCase()
  const zhName = resolveCountryZhName(trimmedCode)
  const primaryName =
    hasDistinctSource && CJK_CHAR.test(sourceLabel)
      ? sourceLabel
      : (zhName ?? (hasDistinctSource ? sourceLabel : trimmedCode))
  const display =
    primaryName !== '' && primaryName.toUpperCase() !== trimmedCode.toUpperCase()
      ? `${trimmedCode} · ${primaryName}`
      : trimmedCode
  return { code: trimmedCode, sourceLabel, zhName, primaryName, display }
}

const PERIOD_MODES: readonly OrderTimePeriodMode[] = ['week', 'month', 'year']
const COVERAGE_STATES: readonly OrderTimeCoverageState[] = ['complete', 'partial', 'unknown']
const CATEGORY_STATES: readonly OrderTimeCategoryCoverageState[] = ['complete', 'partial', 'unknown', 'notApplicable']

function nonNegInt(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 0) throw new ValidationError(path, 'non-negative integer')
  return n
}

function isoDate(value: unknown, path: string): string {
  const text = str(value, path)
  if (!ISO_DATE.test(text)) throw new ValidationError(path, 'ISO date YYYY-MM-DD')
  return text
}

function isoDateOrNull(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null
  return isoDate(value, path)
}

const parseCount: Parser<OrderTimeCount> = (raw, path) => {
  const r = rec(raw, path)
  return {
    orders: nonNegInt(r.orders, `${path}.orders`),
    units: nonNegInt(r.units, `${path}.units`),
  }
}

function parseCells(raw: unknown, path: string): OrderTimeCount[][] {
  const cells = arr(raw, path, (rowRaw, rp) => {
    const row = arr(rowRaw, rp, parseCount)
    if (row.length !== 24) throw new ValidationError(rp, '24 hourly counts')
    return row
  })
  if (cells.length !== 7) throw new ValidationError(path, '7 weekday rows')
  return cells
}

const parsePeriod: Parser<OrderTimePeriod> = (raw, path) => {
  const pr = rec(raw, path)
  const weekdayCounts = arr(pr.weekdayCounts, `${path}.weekdayCounts`, nonNegInt)
  if (weekdayCounts.length !== 7) throw new ValidationError(`${path}.weekdayCounts`, '7 weekday counts')
  return {
    mode: oneOf(pr.mode, `${path}.mode`, PERIOD_MODES),
    weeks: intOrNull(pr.weeks, `${path}.weeks`),
    requestedStart: isoDateOrNull(pr.requestedStart, `${path}.requestedStart`),
    requestedEnd: isoDateOrNull(pr.requestedEnd, `${path}.requestedEnd`),
    start: isoDateOrNull(pr.start, `${path}.start`),
    end: isoDateOrNull(pr.end, `${path}.end`),
    calendarDays: nonNegInt(pr.calendarDays, `${path}.calendarDays`),
    weekdayCounts,
    excludedDates: arr(pr.excludedDates, `${path}.excludedDates`, isoDate),
  }
}

const parseBlock: Parser<OrderTimeBlock> = (raw, path) => {
  const r = rec(raw, path)
  const byHour = arr(r.byHour, `${path}.byHour`, parseCount)
  if (byHour.length !== 24) throw new ValidationError(`${path}.byHour`, '24 hourly counts')
  const byWeekday = arr(r.byWeekday, `${path}.byWeekday`, parseCount)
  if (byWeekday.length !== 7) throw new ValidationError(`${path}.byWeekday`, '7 weekday counts')
  return {
    cells: parseCells(r.cells, `${path}.cells`),
    byHour,
    byWeekday,
    total: parseCount(r.total, `${path}.total`),
    missingHour: parseCount(r.missingHour, `${path}.missingHour`),
    period: parsePeriod(r.period, `${path}.period`),
  }
}

const parseSiteSlice: Parser<OrderTimeSiteSlice> = (raw, path) => {
  const r = rec(raw, path)
  return {
    cells: parseCells(r.cells, `${path}.cells`),
    total: parseCount(r.total, `${path}.total`),
    missingHour: parseCount(r.missingHour, `${path}.missingHour`),
  }
}

const parseSiteBlock: Parser<OrderTimeSiteBlock> = (raw, path) => {
  const r = rec(raw, path)
  return {
    code: str(r.code, `${path}.code`),
    label: str(r.label, `${path}.label`),
    timeZones: strArr(r.timeZones, `${path}.timeZones`),
    current: parseSiteSlice(r.current, `${path}.current`),
    comparison: nullable(r.comparison, `${path}.comparison`, parseSiteSlice),
  }
}

export function parseOrderTimeOptions(raw: unknown): OrderTimeOptionsResponse {
  const r = rec(raw, '$')
  const countries = arr(r.countries, '$.countries', (entry, p) => {
    const c = rec(entry, p)
    return { code: str(c.code, `${p}.code`), label: str(c.label, `${p}.label`) }
  })
  const categories = arr(r.categories, '$.categories', (entry, p) => {
    const c = rec(entry, p)
    const parentRaw = strOrNull(c.parentId, `${p}.parentId`)
    return {
      id: str(c.id, `${p}.id`),
      label: str(c.label, `${p}.label`),
      parentId: parentRaw !== null && parentRaw.trim() !== '' ? parentRaw : null,
    }
  })
  const promotions = arr(r.promotions, '$.promotions', (entry, p) => {
    const pr = rec(entry, p)
    return {
      id: str(pr.id, `${p}.id`),
      name: str(pr.name, `${p}.name`),
      countryCodes: strArr(pr.countryCodes, `${p}.countryCodes`),
      start: isoDate(pr.start, `${p}.start`),
      end: isoDate(pr.end, `${p}.end`),
    }
  })
  const hasLastFinishedDate = Object.prototype.hasOwnProperty.call(r, 'lastFinishedDate')
  return {
    countries,
    categories,
    promotions,
    observedStart: isoDateOrNull(r.observedStart, '$.observedStart'),
    observedEnd: isoDateOrNull(r.observedEnd, '$.observedEnd'),
    lastFinishedDate: hasLastFinishedDate ? isoDateOrNull(r.lastFinishedDate, '$.lastFinishedDate') : null,
    hasLastFinishedDate,
    verifiedThrough: isoDateOrNull(r.verifiedThrough, '$.verifiedThrough'),
    timeZones: strArr(r.timeZones, '$.timeZones'),
  }
}

export function parseOrderTimeAsins(raw: unknown): OrderTimeAsinResponse {
  const r = rec(raw, '$')
  return {
    items: strArr(r.items, '$.items'),
    nextCursor: strOrNull(r.nextCursor, '$.nextCursor'),
  }
}

export function parseOrderTimeQueryResponse(raw: unknown): OrderTimeQueryResponse {
  const r = rec(raw, '$')
  const cr = rec(r.coverage, '$.coverage')
  return {
    current: parseBlock(r.current, '$.current'),
    comparison: nullable(r.comparison, '$.comparison', parseBlock),
    sites: arr(r.sites, '$.sites', parseSiteBlock),
    coverage: {
      state: oneOf(cr.state, '$.coverage.state', COVERAGE_STATES),
      verifiedThrough: isoDateOrNull(cr.verifiedThrough, '$.coverage.verifiedThrough'),
      gapDates: arr(cr.gapDates, '$.coverage.gapDates', isoDate),
      categoryState: oneOf(cr.categoryState, '$.coverage.categoryState', CATEGORY_STATES),
    },
    timeZones: strArr(r.timeZones, '$.timeZones'),
    asOf: strOrNull(r.asOf, '$.asOf'),
  }
}

export function parseOrderTimeCategoryCounts(raw: unknown): OrderTimeCategoryCountsResponse {
  const r = rec(raw, '$')
  return {
    periodStart: isoDateOrNull(r.periodStart, '$.periodStart'),
    periodEnd: isoDateOrNull(r.periodEnd, '$.periodEnd'),
    items: arr(r.items, '$.items', (entry, p) => {
      const it = rec(entry, p)
      return {
        id: str(it.id, `${p}.id`),
        orders: nonNegInt(it.orders, `${p}.orders`),
      }
    }),
  }
}

export function parseOrderTimeCellResponse(raw: unknown): OrderTimeCellResponse {
  const r = rec(raw, '$')
  return {
    total: parseCount(r.total, '$.total'),
    asins: arr(r.asins, '$.asins', (entry, p) => {
      const a = rec(entry, p)
      return {
        asin: str(a.asin, `${p}.asin`),
        title: strOrNull(a.title, `${p}.title`),
        orders: nonNegInt(a.orders, `${p}.orders`),
        units: nonNegInt(a.units, `${p}.units`),
      }
    }),
    otherAsins: parseCount(r.otherAsins, '$.otherAsins'),
    sites: arr(r.sites, '$.sites', (entry, p) => {
      const s = rec(entry, p)
      return {
        code: str(s.code, `${p}.code`),
        label: str(s.label, `${p}.label`),
        orders: nonNegInt(s.orders, `${p}.orders`),
        units: nonNegInt(s.units, `${p}.units`),
      }
    }),
  }
}

export function fetchOrderTimeOptions(countryCodes: readonly string[], signal: AbortSignal): Promise<OrderTimeOptionsResponse> {
  const cleaned = countryCodes.map((c) => c.trim().toUpperCase()).filter((c) => c !== '' && c !== 'ALL')
  const query: QueryParams | undefined = cleaned.length > 0 ? { countryCodes: cleaned.join(',') } : undefined
  return getJson('/sales/order-time/options', { query, signal }, parseOrderTimeOptions)
}

export function fetchOrderTimeAsins(params: OrderTimeAsinQuery, signal: AbortSignal): Promise<OrderTimeAsinResponse> {
  const query: QueryParams = { q: params.q.trim().toUpperCase(), mode: params.mode }
  if (params.mode === 'search' && params.after) query.after = params.after.trim().toUpperCase()
  return getJson('/sales/order-time/asins', { query, signal }, parseOrderTimeAsins)
}

export function fetchOrderTimeQuery(body: OrderTimeQueryRequest, signal: AbortSignal): Promise<OrderTimeQueryResponse> {
  return postJson('/sales/order-time/query', { body, signal }, parseOrderTimeQueryResponse)
}

export function fetchOrderTimeCategoryCounts(body: OrderTimeCategoryCountsRequest, signal: AbortSignal): Promise<OrderTimeCategoryCountsResponse> {
  return postJson('/sales/order-time/category-counts', { body, signal }, parseOrderTimeCategoryCounts)
}

export function fetchOrderTimeCell(body: OrderTimeCellRequest, signal: AbortSignal): Promise<OrderTimeCellResponse> {
  return postJson('/sales/order-time/cell', { body, signal }, parseOrderTimeCellResponse)
}

export function addIsoDays(ymd: string, deltaDays: number): string {
  const y = Number(ymd.slice(0, 4))
  const m = Number(ymd.slice(5, 7))
  const d = Number(ymd.slice(8, 10))
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
}

export function commonLocalToday(lastFinishedDate?: string | null): string | null {
  if (!lastFinishedDate || !ISO_DATE.test(lastFinishedDate)) return null
  return addIsoDays(lastFinishedDate, 1)
}

const MAX_MONTH_CHOICES = 240
const MAX_YEAR_CHOICES = 40
const ISO_TIMESTAMP_PREFIX = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/
const BEIJING_OFFSET_MS = 8 * 3600_000
const BEIJING_OFFSET_MIN = 8 * 60

function resolveCalendarChoiceBounds(
  observedStart: string | null,
  observedEnd: string | null,
  lastFinishedDate?: string | null,
): { start: string; end: string } | null {
  const localToday = commonLocalToday(lastFinishedDate)
  const hasObserved = Boolean(observedStart && observedEnd && observedStart <= observedEnd)
  if (localToday !== null) {
    const start = hasObserved && observedStart! <= localToday ? observedStart! : localToday
    return { start, end: localToday }
  }
  if (hasObserved) return { start: observedStart!, end: observedEnd! }
  return null
}

export function monthLastDay(ym: string): string {
  const [yStr, mStr] = ym.split('-')
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr), 0))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
}

export function buildMonthChoices(
  observedStart: string | null,
  observedEnd: string | null,
  lastFinishedDate?: string | null,
): CalendarPeriodChoice[] {
  const bounds = resolveCalendarChoiceBounds(observedStart, observedEnd, lastFinishedDate)
  if (!bounds) return []
  const sy = Number(bounds.start.slice(0, 4))
  const sm = Number(bounds.start.slice(5, 7))
  const ey = Number(bounds.end.slice(0, 4))
  const em = Number(bounds.end.slice(5, 7))
  const startIdx = sy * 12 + (sm - 1)
  const endIdx = ey * 12 + (em - 1)
  if (endIdx < startIdx) return []
  const firstIdx = Math.max(startIdx, endIdx - (MAX_MONTH_CHOICES - 1))
  const out: CalendarPeriodChoice[] = []
  for (let idx = firstIdx; idx <= endIdx; idx++) {
    const y = Math.floor(idx / 12)
    const mm = String((idx % 12) + 1).padStart(2, '0')
    out.push({ value: `${y}-${mm}`, label: `${y}年${mm}月` })
  }
  return out
}

export function buildYearChoices(
  observedStart: string | null,
  observedEnd: string | null,
  lastFinishedDate?: string | null,
): CalendarPeriodChoice[] {
  const bounds = resolveCalendarChoiceBounds(observedStart, observedEnd, lastFinishedDate)
  if (!bounds) return []
  const sy = Number(bounds.start.slice(0, 4))
  const ey = Number(bounds.end.slice(0, 4))
  if (ey < sy) return []
  const firstY = Math.max(sy, ey - (MAX_YEAR_CHOICES - 1))
  const out: CalendarPeriodChoice[] = []
  for (let y = firstY; y <= ey; y++) {
    out.push({ value: String(y), label: `${y}年` })
  }
  return out
}

export function isEffectiveOpenPeriod(period: OrderTimePeriod): boolean {
  return (
    period.mode !== 'week' &&
    period.start !== null &&
    period.end !== null &&
    period.calendarDays > 0 &&
    period.requestedEnd !== null &&
    period.end < period.requestedEnd
  )
}

export function formatPublicationTimestamp(asOf: string | null | undefined): {
  known: boolean
  formatted: string | null
  freshnessText: string
} {
  const trimmed = (asOf ?? '').trim()
  if (!trimmed || !ISO_TIMESTAMP_PREFIX.test(trimmed)) {
    return { known: false, formatted: null, freshnessText: '数据更新时间未知' }
  }
  const ms = Date.parse(trimmed)
  if (Number.isNaN(ms)) {
    return { known: false, formatted: null, freshnessText: '数据更新时间未知' }
  }
  const bj = new Date(ms + BEIJING_OFFSET_MS)
  const pad = (n: number): string => String(n).padStart(2, '0')
  const formatted = `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth() + 1)}-${pad(bj.getUTCDate())} ${pad(bj.getUTCHours())}:${pad(bj.getUTCMinutes())}（北京时间）`
  return { known: true, formatted, freshnessText: `数据更新于 ${formatted}` }
}

export function formatOpenFreshnessSuffix(asOf: string | null | undefined): string {
  const pub = formatPublicationTimestamp(asOf)
  return `${pub.freshnessText}，后续可能补入`
}

export function classifyUnavailablePeriod(ctx: UnavailablePeriodContext): UnavailablePeriodReason {
  if (ctx.timeZones.length === 0 || ctx.period.mode === 'week') return 'unknown-timezone'
  if (ctx.lastFinishedDate !== null && ctx.period.requestedStart !== null && ctx.period.requestedStart > ctx.lastFinishedDate) {
    return 'zero-elapsed-days'
  }
  if (ctx.hasLastFinishedDate && ctx.lastFinishedDate === null) return 'unknown-timezone'
  return 'undetermined'
}

export function formatCalendarTitle(req: Pick<OrderTimeCommonFilter, 'periodMode' | 'from' | 'to'> | null): string {
  if (!req || !req.from || !req.to) return '自然日历范围'
  if (req.periodMode === 'month') {
    return req.from === req.to ? `${req.from.slice(0, 4)}年${req.from.slice(5, 7)}月` : `${req.from} 至 ${req.to}`
  }
  return req.from === req.to ? `${req.from}年` : `${req.from} 至 ${req.to}年`
}

export function formatPeriodDateNote(
  data: OrderTimeQueryResponse | null,
  unavailableReason: UnavailablePeriodReason | null,
): string {
  if (data === null) return ''
  const p = data.current.period
  if (p.start !== null && p.end !== null && p.calendarDays > 0) {
    const exclNote = p.excludedDates.length > 0 ? ` · 去大促剩 ${p.calendarDays} 天` : ''
    if (p.mode === 'week') return `${p.start} 至 ${p.end}${exclNote}`
    const openTail = isEffectiveOpenPeriod(p) ? ` · ${formatOpenFreshnessSuffix(data.asOf)}` : ''
    return `${p.start} 至 ${p.end}（有效 ${p.calendarDays} 天${openTail}）`
  }
  const reqSpan = p.requestedStart && p.requestedEnd ? `请求 ${p.requestedStart} 至 ${p.requestedEnd}` : ''
  if (unavailableReason === 'zero-elapsed-days') {
    return reqSpan ? `${reqSpan}（当地尚无已过完自然日）` : '当地尚无已过完自然日'
  }
  if (unavailableReason === 'unknown-timezone') {
    return reqSpan ? `${reqSpan}（缺少可用当地时区）` : '缺少可用当地时区'
  }
  return reqSpan ? `${reqSpan}（无法确定统计区间）` : '无法确定统计区间'
}

export function formatPeriodFact(
  data: OrderTimeQueryResponse | null,
  applied: OrderTimeQueryRequest | null,
  draftMode: OrderTimePeriodMode,
  draftWeeks: OrderTimeWeeks,
  unavailableReason: UnavailablePeriodReason | null,
): string {
  if (!data) {
    if (draftMode === 'week') return `完整 ${draftWeeks} 周`
    return draftMode === 'month' ? '按自然月' : '按自然年'
  }
  const p = data.current.period
  if (p.start !== null && p.end !== null && p.calendarDays > 0) {
    const excl = p.excludedDates.length > 0 ? ` · 去大促剩 ${p.calendarDays} 天` : ''
    if (p.mode === 'week') return `完整 ${p.weeks ?? draftWeeks} 周 (${p.start} ~ ${p.end}${excl})`
    const openTail = isEffectiveOpenPeriod(p) ? ` · ${formatOpenFreshnessSuffix(data.asOf)}` : ''
    return `${formatCalendarTitle(applied)} (${p.start} ~ ${p.end} · 有效 ${p.calendarDays} 天${openTail})`
  }
  const suffix =
    unavailableReason === 'zero-elapsed-days'
      ? '当地尚无已过完自然日'
      : unavailableReason === 'unknown-timezone'
        ? '缺少可用当地时区'
        : '无法确定统计区间'
  if (p.requestedStart && p.requestedEnd) {
    return `${formatCalendarTitle(applied)} (${p.requestedStart} ~ ${p.requestedEnd} · ${suffix})`
  }
  return suffix
}

export function buildUnavailablePeriodCopy(ctx: UnavailablePeriodContext): {
  reason: UnavailablePeriodReason
  title: string
  detail: string
} {
  const reason = classifyUnavailablePeriod(ctx)
  const p = ctx.period
  const reqSpan = p.requestedStart && p.requestedEnd ? `（${p.requestedStart} ~ ${p.requestedEnd}）` : ''
  if (reason === 'zero-elapsed-days') {
    const localToday = commonLocalToday(ctx.lastFinishedDate)
    const isFirstDay = localToday !== null && p.requestedStart === localToday
    return {
      reason,
      title: '所选期间尚无当地已过完的自然日',
      detail: isFirstDay
        ? `所选站点当前共同当地日期为 ${localToday}（首个自然日尚未结束，最近已过完自然日为 ${ctx.lastFinishedDate}），请求范围${reqSpan}目前共 0 个已完结自然日；待当地首日结束后将纳入统计。`
        : `所选站点最近共同已过完自然日为 ${ctx.lastFinishedDate}，请求范围${reqSpan}在当地日历中尚无已过完的自然日（0 天）。`,
    }
  }
  if (reason === 'unknown-timezone') {
    if (ctx.timeZones.length === 0) {
      return {
        reason,
        title: '当前站点缺少可用当地时区，无法确定统计区间',
        detail: `所选范围${reqSpan}内的店铺暂无带有效 IANA 时区的订单记录，服务器未合成当地日历边界；请切换其他站点查看。`,
      }
    }
    return {
      reason,
      title: '部分店铺缺少可用当地时区，无法确定统计区间',
      detail: `所选范围${reqSpan}内存在有历史订单但缺少有效 IANA 时区的店铺，服务器无法确定共同当地日历边界；请切换单站点查看。`,
    }
  }
  return {
    reason,
    title: '当前条件暂无法确定当地统计区间',
    detail: `所选范围${reqSpan}未解析出有效的当地起止日期；请调整时间范围或切换站点查看。`,
  }
}

export function compactDateRanges(dates: readonly string[]): string[] {
  const sorted = [...new Set(dates.filter((d) => ISO_DATE.test(d)))].sort()
  if (sorted.length === 0) return []
  const out: string[] = []
  let start = sorted[0]!
  let prev = start
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!
    if (addIsoDays(prev, 1) === cur) {
      prev = cur
    } else {
      out.push(start === prev ? start : start.slice(0, 4) === prev.slice(0, 4) ? `${start}~${prev.slice(5)}` : `${start}~${prev}`)
      start = cur
      prev = cur
    }
  }
  out.push(start === prev ? start : start.slice(0, 4) === prev.slice(0, 4) ? `${start}~${prev.slice(5)}` : `${start}~${prev}`)
  return out
}

function zoneOffsetMinutesAt(timeZone: string, utcMs: number): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(utcMs))
    const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 'NaN')
    const y = get('year')
    const m = get('month')
    const d = get('day')
    const h = get('hour')
    const min = get('minute')
    if ([y, m, d, h, min].some(Number.isNaN)) return null
    const localUtcMs = Date.UTC(y, m - 1, d, h === 24 ? 0 : h, min)
    return Math.round((localUtcMs - utcMs) / 60_000)
  } catch {
    return null
  }
}

function formatShiftedSlot(localHour: number, tzOffsetMin: number): string {
  const bjStart = localHour * 60 + (BEIJING_OFFSET_MIN - tzOffsetMin)
  const bjEnd = bjStart + 60
  const norm = (mins: number): string => {
    const wrapped = ((mins % 1440) + 1440) % 1440
    const hh = String(Math.floor(wrapped / 60)).padStart(2, '0')
    const mm = String(wrapped % 60).padStart(2, '0')
    return `${hh}:${mm}`
  }
  const range = `${norm(bjStart)}–${norm(bjEnd)}`
  if (bjStart < 0) return t('orderTime.bj.prevDay', { range })
  if (bjStart >= 1440) return t('orderTime.bj.nextDay', { range })
  return t('orderTime.bj.sameDay', { range })
}

export function formatSiteBeijingSlot(
  code: string,
  timeZones: readonly string[],
  localHour: number,
  refYear = 2026,
): string {
  if (timeZones.length === 0) return t('orderTime.bj.noZone', { code })
  const janUtc = Date.UTC(refYear, 0, 15, 12, 0, 0)
  const julUtc = Date.UTC(refYear, 6, 15, 12, 0, 0)
  const lines: string[] = []
  for (const tz of timeZones) {
    const janOff = zoneOffsetMinutesAt(tz, janUtc)
    const julOff = zoneOffsetMinutesAt(tz, julUtc)
    const tag = timeZones.length > 1 ? `${code} (${tz})` : code
    if (janOff === null || julOff === null) {
      lines.push(t('orderTime.bj.noZone', { code: tag }))
      continue
    }
    const summerOff = Math.max(janOff, julOff)
    const winterOff = Math.min(janOff, julOff)
    if (summerOff === winterOff) {
      lines.push(t('orderTime.bj.noDst', { code: tag, slot: formatShiftedSlot(localHour, winterOff) }))
    } else {
      lines.push(
        t('orderTime.bj.withDst', {
          code: tag,
          summer: formatShiftedSlot(localHour, summerOff),
          winter: formatShiftedSlot(localHour, winterOff),
        }),
      )
    }
  }
  return [...new Set(lines)].join(' / ')
}
