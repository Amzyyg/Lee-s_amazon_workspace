// Operations Overview view model: reference date presets (Asia/Shanghai), exact decimal display, local sorting and
// request keys. Facts stay exact strings; Number is only used for decorative geometry (bars, chart axes).
import type { ApiError } from '../../../api/http'
import { t, type MessageKey } from '../../../i18n'
import type { OpsCategory, OpsDistributionMetrics, OpsOperator, OpsShop, OpsTargetsStatus } from '../../../types/operationsOverview'
import { barWidth, compareDecimals, formatMoney, formatMoneyExact, formatPercent, formatWanSmart, groupDigits, isNegativeDecimal } from '../../goals/pgDecimal'

export type OpsDatePreset = 'last7' | 'last30' | 'thisMonth' | 'lastMonth' | 'custom'
export type OpsTrendFocus = 'all' | 'sales' | 'netProfit' | 'netProfitRate'
export type OpsDistTab = 'sites' | 'categories' | 'matrix'
export type OpsRankingMetric = keyof OpsDistributionMetrics
export interface OpsSortState { metric: OpsRankingMetric; direction: 'desc' | 'asc' }
export interface OpsResolvedRange { startDate: string; endDate: string; dayCount: number }
export interface OpsMonthlyAnchor { month: string; independentOfPeriod: boolean }
export type OpsPeriodStatus = 'idle' | 'invalid' | 'loading' | 'error' | 'ok'
export type OpsMonthlyStatus = 'idle' | 'loading' | 'error' | 'ok'
/** Identity-preserving row of a distribution matrix (site or category). */
export interface OpsMatrixRow {
  id: string
  kind?: 'site' | 'category'
  tag: string
  tagClass: string
  primary: string
  rawPrimary?: string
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

export type OpsMarginTierKey = 'hi' | 'mid' | 'low' | 'neg' | 'null'
export interface OpsMarginTier {
  tier: OpsMarginTierKey
  sign: '' | '▲' | '▾' | '⚠'
  bad: boolean
}

/** Decorative heat tier & non-colour direction symbol for net margin cells (▲ >=17%, ▾ 0..12%, ⚠ <0%). */
export function marginTier(rateText: string | null): OpsMarginTier {
  const rate = geometry(rateText)
  if (rate === null) return { tier: 'null', sign: '', bad: false }
  if (rate < 0) return { tier: 'neg', sign: '⚠', bad: true }
  if (rate < 0.12) return { tier: 'low', sign: '▾', bad: true }
  if (rate >= 0.17) return { tier: 'hi', sign: '▲', bad: false }
  return { tier: 'mid', sign: '', bad: false }
}

/** Decorative 20-segment LED count (0..total) derived from completion rate width. */
export function ledSegments(rateText: string | null, total = 20): number {
  return Math.min(total, Math.max(0, Math.round((progressWidth(rateText) / 100) * total)))
}

/** Decorative elapsed-month pace marker percentage (0..100) from returned actualRange.endDate. */
export function elapsedPacePct(actualRange: { startDate: string; endDate: string } | null): number | null {
  if (actualRange === null) return null
  const end = parseIsoDate(actualRange.endDate)
  if (end === null) return null
  const daysInMonth = utcDate(end.getUTCFullYear(), end.getUTCMonth() + 1, 0).getUTCDate()
  return daysInMonth > 0 ? Math.min(100, Math.max(0, Number(((end.getUTCDate() / daysInMonth) * 100).toFixed(1)))) : null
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

// ---------------------------------------------------------------- local labels & sales drill scope
/** Resolves overview-only copy in the active locale without touching shared i18n slices. */
export function opsLocalText(zh: string, en: string): string {
  return t('opov.metric.sales') === 'Sales' ? en : zh
}

const SITE_TUPLE_ID = /^\[\s*"(?:[^"\\]|\\.)*"\s*,\s*"((?:[^"\\]|\\.)+)"\s*\]$/
const TOOLS_CAT_PREFIX = 'tools:category:'

/** Extracts market_id from an OpsSiteRow JSON tuple id `["account", "market_id"]` when present. */
export function extractSiteMarketId(rowId: string): string | null {
  const match = SITE_TUPLE_ID.exec(rowId)
  if (!match) return null
  const marketId = match[1]!.replace(/\\(["\\/])/g, '$1').trim()
  return marketId.length > 0 ? marketId : null
}

/** Extracts an exact fact category string from `tools:category:<raw>` (synthetic `hose` / `tools:unclassified` have no single `/sales` category ID). */
export function extractCategoryFilterId(rowId: string): string | null {
  if (!rowId.startsWith(TOOLS_CAT_PREFIX)) return null
  const raw = rowId.slice(TOOLS_CAT_PREFIX.length).trim()
  return raw.length > 0 ? raw : null
}

const SALES_SORT_MAP: Record<OpsRankingMetric, string> = {
  sales: 'sales',
  netProfit: 'netProfit',
  units: 'units',
  netProfitRate: 'netMargin',
  adSpend: 'adSpend',
  tacos: 'acoas',
  salesShare: 'sales',
  netProfitShare: 'netProfit',
  unitsShare: 'units',
}

export interface OpsSalesDrillPlan {
  supported: boolean
  exactRowScope: boolean
  query: Record<string, string | string[]>
  buttonLabel: string
  disclosure: string
}

/**
 * Verifies site (source_account + market_id) and active shop/category constraints against `/sales` filter IDs.
 * - Never falls back silently to all sites or all categories: missing market_id or synthetic category buckets (`hose`,
 *   `tools:unclassified`) return `supported: false` so the UI disables row drill.
 * - Whenever `/sales` would show a broader scope than the clicked Overview row (e.g. Site drill while Overview's
 *   `hose`/`tools` category group filter is active, multiple `source_account`s sharing one `market_id`, or partial site
 *   ID mapping), `exactRowScope` is `false` and `buttonLabel` + `disclosure` explicitly state the broader scope before navigation.
 */
export function describeSalesDrill(input: {
  preset: OpsDatePreset
  startDate: string
  endDate: string
  today: string
  activeCategory: OpsCategory
  activeShop: OpsShop
  allSites: ReadonlyArray<{ id: string; shop: '01' | '12' }>
  kind: 'site' | 'category'
  rowId: string
  sort?: OpsSortState
  owner: string
}): OpsSalesDrillPlan {
  const salesPreset = input.preset === 'thisMonth' ? 'monthToDate' : input.preset
  const baseQuery: Record<string, string | string[]> = {
    from: input.startDate,
    to: input.endDate,
    cur: 'CNY',
  }
  if (input.owner !== '') baseQuery.owners = [input.owner]
  if (salesPreset !== 'last30') baseQuery.preset = salesPreset
  if (input.endDate >= input.today) baseQuery.today = '1'
  if (input.sort) {
    baseQuery.sort = SALES_SORT_MAP[input.sort.metric]
    baseQuery.dir = input.sort.direction
  }

  if (input.kind === 'site') {
    const marketId = extractSiteMarketId(input.rowId)
    if (marketId === null) {
      return {
        supported: false,
        exactRowScope: false,
        query: {},
        buttonLabel: opsLocalText('不可跳转', 'No site ID · Unavailable'),
        disclosure: opsLocalText(
          '该行缺少可用站点标识，无法跳转。',
          'Row lacks a valid market_id; drill disabled to avoid an all-site fallback.',
        ),
      }
    }
    const query: Record<string, string | string[]> = { ...baseQuery, shops: [marketId], sites: [marketId] }
    const matchingAccounts = input.allSites.filter((s) => extractSiteMarketId(s.id) === marketId).length
    const sharedMarket = matchingAccounts > 1
    const unmappedCategoryGroup = input.activeCategory !== 'all'
    if (!sharedMarket && !unmappedCategoryGroup) {
      return {
        supported: true,
        exactRowScope: true,
        query,
        buttonLabel: opsLocalText('查看销售 ↗', 'Open in Sales ↗'),
        disclosure: opsLocalText(
          '按当前期间、人民币与该店铺站点跳转销售表现。',
          'Opens Sales scoped to this period, CNY, and site market_id (Sales filters by market_id, not source_account).',
        ),
      }
    }
    if (unmappedCategoryGroup && sharedMarket) {
      return {
        supported: true,
        exactRowScope: false,
        query,
        buttonLabel: opsLocalText('查看销售（范围更大）↗', 'Sales (site, all categories & accounts) ↗'),
        disclosure: opsLocalText(
          '销售页不支持大类分组与来源账户过滤，将展示该站点全部品类和账户。',
          'Broader scope: Sales does not filter by hose/tools group or source_account; opens all categories and accounts for this market_id.',
        ),
      }
    }
    if (unmappedCategoryGroup) {
      return {
        supported: true,
        exactRowScope: false,
        query,
        buttonLabel: opsLocalText('查看销售（范围更大）↗', 'Sales (site, all categories) ↗'),
        disclosure: opsLocalText(
          '销售页不支持大类分组过滤，将展示该站点全部品类。',
          'Broader scope: Sales has no hose/tools group filter; opens all categories for this site.',
        ),
      }
    }
    return {
      supported: true,
      exactRowScope: false,
      query,
      buttonLabel: opsLocalText('查看销售（范围更大）↗', 'Sales (shared market_id) ↗'),
      disclosure: opsLocalText(
        '多个来源账户共用该站点，销售页按站点合并展示。',
        'Broader scope: Multiple source accounts share this market_id; Sales filters by market_id only.',
      ),
    }
  }

  const categoryId = extractCategoryFilterId(input.rowId)
  if (categoryId === null) {
    return {
      supported: false,
      exactRowScope: false,
      query: {},
      buttonLabel: opsLocalText('不可跳转', 'Aggregate bucket · Unavailable'),
      disclosure: opsLocalText(
        '该汇总分组在销售页没有对应的单一品类，无法跳转。',
        'Hose aggregate and Unclassified buckets have no single category ID in Sales; drill disabled to avoid an all-category fallback.',
      ),
    }
  }
  const scopedRows = input.activeShop === 'all' ? input.allSites : input.allSites.filter((s) => s.shop === input.activeShop)
  const extractedMarketIds = scopedRows.map((s) => extractSiteMarketId(s.id))
  const validMarketIds = [...new Set(extractedMarketIds.filter((id): id is string => id !== null))]
  if (validMarketIds.length === 0) {
    return {
      supported: false,
      exactRowScope: false,
      query: {},
      buttonLabel: opsLocalText('不可跳转', 'No shop IDs · Unavailable'),
      disclosure: opsLocalText(
        '当前结果缺少可用的店铺站点信息，无法跳转。',
        'Current shop scope lacks mappable market_ids; drill disabled to avoid an all-site fallback.',
      ),
    }
  }
  const partialShopMap = extractedMarketIds.some((id) => id === null)
  const query: Record<string, string | string[]> = { ...baseQuery, shops: validMarketIds, cats: [categoryId] }
  if (partialShopMap) {
    return {
      supported: true,
      exactRowScope: false,
      query,
      buttonLabel: opsLocalText('查看销售（部分站点）↗', 'Sales (mapped sites subset) ↗'),
      disclosure: opsLocalText(
        '部分站点缺少对应标识，仅按已识别的站点与该品类跳转。',
        'Scope notice: Some site rows lack market_id; opens Sales with mapped shop market_ids and this category (including 087 descendants).',
      ),
    }
  }
  return {
    supported: true,
    exactRowScope: false,
    query,
    buttonLabel: opsLocalText('查看销售（含子类目）↗', 'Sales (incl. subcategories) ↗'),
    disclosure: opsLocalText(
      '按当前期间、所选店铺与该品类跳转，包含其下属子类目。',
      'Scope notice: Opens Sales with period, CNY, active shop market_ids, and this category (Sales filters by market_id and includes 087 subcategories).',
    ),
  }
}
