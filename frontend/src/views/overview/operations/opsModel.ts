// Operations Overview view model: reference date presets (Asia/Shanghai), exact decimal display, local sorting and
// request keys. Facts stay exact strings; Number is only used for decorative geometry (bars, chart axes).
import type { ApiError } from '../../../api/http'
import { t, type MessageKey } from '../../../i18n'
import type { OpsCategory, OpsDistributionMetrics, OpsOperator, OpsShop, OpsTargetsStatus } from '../../../types/operationsOverview'
import { barWidth, compareDecimals, formatMoney, formatMoneyExact, formatPercent, formatWanSmart, groupDigits, isNegativeDecimal } from '../../goals/pgDecimal'

export type OpsDatePreset = 'last7' | 'last30' | 'thisMonth' | 'lastMonth' | 'custom'
export type OpsTrendFocus = 'all' | 'sales' | 'netProfit' | 'netProfitRate'
export type OpsRankingMetric = keyof OpsDistributionMetrics
export interface OpsSortState { metric: OpsRankingMetric; direction: 'desc' | 'asc' }
export interface OpsResolvedRange { startDate: string; endDate: string; dayCount: number }
export interface OpsMonthlyAnchor { month: string; independentOfPeriod: boolean }
export type OpsPeriodStatus = 'idle' | 'invalid' | 'loading' | 'error' | 'ok'
export type OpsMonthlyStatus = 'idle' | 'loading' | 'error' | 'ok'
/** Identity-preserving row of a distribution matrix (site or category). */
export interface OpsMatrixRow {
  id: string
  tag: string
  tagClass: string
  primary: string
  secondary: string | null
  metrics: OpsDistributionMetrics
}

export const OPS_PRESETS: ReadonlyArray<{ value: OpsDatePreset; labelKey: MessageKey }> = [
  { value: 'last7', labelKey: 'opov.preset.last7' },
  { value: 'last30', labelKey: 'opov.preset.last30' },
  { value: 'thisMonth', labelKey: 'opov.preset.thisMonth' },
  { value: 'lastMonth', labelKey: 'opov.preset.lastMonth' },
  { value: 'custom', labelKey: 'opov.preset.custom' },
]
export const OPS_CATEGORY_OPTIONS: ReadonlyArray<{ value: OpsCategory; labelKey: MessageKey }> = [
  { value: 'all', labelKey: 'opov.category.all' },
  { value: 'hose', labelKey: 'opov.category.hose' },
  { value: 'tools', labelKey: 'opov.category.tools' },
]
export const OPS_SHOP_OPTIONS: ReadonlyArray<{ value: OpsShop; labelKey: MessageKey }> = [
  { value: 'all', labelKey: 'opov.shop.all' },
  { value: '01', labelKey: 'opov.shop.01' },
  { value: '12', labelKey: 'opov.shop.12' },
]
export const OPS_TREND_FOCUS: ReadonlyArray<{ value: OpsTrendFocus; labelKey: MessageKey }> = [
  { value: 'all', labelKey: 'opov.trend.all' },
  { value: 'sales', labelKey: 'opov.metric.sales' },
  { value: 'netProfit', labelKey: 'opov.metric.netProfit' },
  { value: 'netProfitRate', labelKey: 'opov.metric.netProfitRate' },
]

// ---------------------------------------------------------------- dates (calendar arithmetic in UTC, today in Shanghai)
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const MS_PER_DAY = 86_400_000
const pad2 = (value: number): string => String(value).padStart(2, '0')

/** UTC midnight of a calendar date; setUTCFullYear keeps years 0000-0099 literal (Date.UTC maps them to 1900+). */
export function utcDate(year: number, monthIndex: number, day: number): Date {
  const date = new Date(0)
  date.setUTCFullYear(year, monthIndex, day)
  date.setUTCHours(0, 0, 0, 0)
  return date
}

export function utcToIso(date: Date): string {
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
}

export function parseIsoDate(iso: string): Date | null {
  const match = ISO_DATE.exec(iso)
  if (!match || match[1] === '0000') return null
  const utc = utcDate(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return utcToIso(utc) === iso ? utc : null
}

export function addDays(iso: string, delta: number): string {
  const utc = parseIsoDate(iso)
  return utc === null ? iso : utcToIso(new Date(utc.getTime() + delta * MS_PER_DAY))
}

export function inclusiveDays(startDate: string, endDate: string): number {
  const start = parseIsoDate(startDate)
  const end = parseIsoDate(endDate)
  if (start === null || end === null || start.getTime() > end.getTime()) return 0
  return Math.round((end.getTime() - start.getTime()) / MS_PER_DAY) + 1
}

/** Every calendar date of an inclusive range (the trend axis; dates without a point stay gaps). */
export function calendarDates(startDate: string, endDate: string): string[] {
  const count = inclusiveDays(startDate, endDate)
  const out: string[] = []
  for (let i = 0; i < count; i++) out.push(addDays(startDate, i))
  return out
}

/** Current calendar day in Asia/Shanghai (YYYY-MM-DD). */
export function shanghaiToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const pick = (type: string): string | undefined => parts.find((part) => part.type === type)?.value
  const year = pick('year')
  const month = pick('month')
  const day = pick('day')
  return year && month && day ? `${year}-${month}-${day}` : utcToIso(now)
}

/**
 * Reference preset rules (Shanghai today): last 7 / last 30 = [today - N, yesterday]; this month = [1st, today];
 * last month = the whole previous calendar month.
 */
export function resolvePresetRange(preset: Exclude<OpsDatePreset, 'custom'>, today: string): OpsResolvedRange {
  const utc = parseIsoDate(today) ?? new Date()
  const year = utc.getUTCFullYear()
  const month = utc.getUTCMonth()
  let startDate: string
  let endDate: string
  if (preset === 'last7' || preset === 'last30') {
    startDate = addDays(today, preset === 'last7' ? -7 : -30)
    endDate = addDays(today, -1)
  } else if (preset === 'thisMonth') {
    startDate = utcToIso(utcDate(year, month, 1))
    endDate = today
  } else {
    startDate = utcToIso(utcDate(year, month - 1, 1))
    endDate = utcToIso(utcDate(year, month, 0))
  }
  return { startDate, endDate, dayCount: inclusiveDays(startDate, endDate) }
}

/** Inclusive custom range: complete, valid, ordered, not after Shanghai today. No span cap. Null when valid. */
export function customRangeIssue(startDate: string, endDate: string, today: string): MessageKey | null {
  if (!startDate || !endDate) return 'opov.date.incomplete'
  if (parseIsoDate(startDate) === null || parseIsoDate(endDate) === null) return 'opov.date.invalid'
  if (startDate > endDate) return 'opov.date.order'
  if (endDate > today || startDate > today) return 'opov.date.future'
  return null
}

/**
 * Reference anchor: monthly progress always reads the current Shanghai month. It is independent of the period panel
 * when the period is last month or custom; each panel displays its own returned range.
 */
export function resolveMonthlyAnchor(preset: OpsDatePreset, today: string): OpsMonthlyAnchor {
  return { month: today.slice(0, 7), independentOfPeriod: preset === 'lastMonth' || preset === 'custom' }
}

export const periodKey = (startDate: string, endDate: string, category: OpsCategory, shop: OpsShop): string =>
  `${startDate}|${endDate}|${category}|${shop}`
export const monthlyKey = (month: string, category: OpsCategory, shop: OpsShop): string => `${month}|${category}|${shop}`

// ---------------------------------------------------------------- exact display
const DEC = /^(-)?(\d+)(?:\.(\d+))?$/

export const money = (text: string | null): string => formatMoney(text)
export const wan = (text: string | null): string => formatWanSmart(text)
export const yuanExact = (text: string | null): string | undefined => formatMoneyExact(text) || undefined
export const percent = (text: string | null): string => formatPercent(text)
export const negative = (text: string | null): boolean => isNegativeDecimal(text)
export const progressWidth = (rate: string | null): number => barWidth(rate)

/** Quantity with every digit kept: grouped integer part, fractional digits only when not zero. */
export function units(text: string | null): string {
  if (text === null) return '—'
  const match = DEC.exec(text)
  if (!match) return text
  const frac = (match[3] ?? '').replace(/0+$/, '')
  const zero = !/[1-9]/.test(match[2]! + frac)
  return `${match[1] && !zero ? '-' : ''}${groupDigits(match[2]!.replace(/^0+(?=\d)/, ''))}${frac ? `.${frac}` : ''}`
}

/** Exact raw value for a title attribute (unknown has no title). */
export const exact = (text: string | null): string | undefined => (text === null ? undefined : text)

/** Decorative geometry only (charts, share bars). Never used for a displayed fact. */
export function geometry(text: string | null): number | null {
  if (text === null) return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

/** Exact local sort: unknown values sort last in both directions, ties keep a stable identity order. */
export function sortRows<T extends { id: string; metrics: OpsDistributionMetrics }>(rows: readonly T[], sort: OpsSortState): T[] {
  return [...rows].sort((a, b) => {
    const va = a.metrics[sort.metric]
    const vb = b.metrics[sort.metric]
    if (va === null && vb === null) return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    if (va === null) return 1
    if (vb === null) return -1
    const diff = compareDecimals(va, vb)
    const ordered = sort.direction === 'desc' ? -diff : diff
    if (ordered !== 0 && !Number.isNaN(ordered)) return ordered
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

export function nextSort(current: OpsSortState, metric: OpsRankingMetric): OpsSortState {
  if (current.metric === metric) return { metric, direction: current.direction === 'desc' ? 'asc' : 'desc' }
  return { metric, direction: 'desc' }
}

// ---------------------------------------------------------------- monthly targets
/** Overall target text: a value, or why there is no comparable goal (never a substituted actual). */
export function overallTargetText(target: string | null, status: OpsTargetsStatus): string {
  if (target !== null) return money(target)
  if (status === 'not_applicable') return t('opov.target.notApplicable')
  if (status === 'not_configured') return t('opov.target.notSet')
  return t('opov.target.notComparable')
}

/** Personal target text. A saved target (including zero) under a mismatched scope is "not applicable", not "unset". */
export function operatorTargetText(op: OpsOperator, target: string | null, status: OpsTargetsStatus): string {
  if (target !== null) return money(target)
  if (!op.hasMonthlyTarget) return t('opov.target.notSet')
  if (status === 'not_applicable' || !op.targetScopeMatches) return t('opov.target.notApplicable')
  return t('opov.target.notComparable')
}

/** Overall target text in 万元 (万) for OpsMonthlyProgress. */
export function overallTargetWan(target: string | null, status: OpsTargetsStatus): string {
  if (target !== null) return wan(target)
  if (status === 'not_applicable') return t('opov.target.notApplicable')
  if (status === 'not_configured') return t('opov.target.notSet')
  return t('opov.target.notComparable')
}

/** Personal target text in 万元 (万) for OpsMonthlyProgress. */
export function operatorTargetWan(op: OpsOperator, target: string | null, status: OpsTargetsStatus): string {
  if (target !== null) return wan(target)
  if (!op.hasMonthlyTarget) return t('opov.target.notSet')
  if (status === 'not_applicable' || !op.targetScopeMatches) return t('opov.target.notApplicable')
  return t('opov.target.notComparable')
}

// ---------------------------------------------------------------- errors
/** Concise error label from the typed transport error; server prose is appended when present. */
export function opsErrorText(error: ApiError | null): string {
  if (error === null) return t('opov.error.generic')
  let label: string
  if (error.code === 'INVALID_REQUEST') label = t('opov.error.invalidRequest')
  else if (error.code === 'GOALS_UNAVAILABLE') label = t('opov.error.goalsUnavailable')
  else if (error.code === 'DATA_UNAVAILABLE') label = t('opov.error.dataUnavailable')
  else if (error.kind === 'invalid') label = t('opov.error.invalidResponse')
  else if (error.kind === 'network') label = t('opov.error.network')
  else if (error.kind === 'timeout') label = t('opov.error.timeout')
  else if (error.status !== null) label = t('opov.error.http', { status: error.status })
  else label = t('opov.error.generic')
  const detail = error.detail ?? (error.kind === 'invalid' ? error.message : null)
  return detail ? `${label} · ${detail}` : label
}
