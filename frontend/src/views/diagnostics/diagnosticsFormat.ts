// Pure presentation helpers of the business diagnostics cockpit. Nothing here evaluates a business rule: values come
// from the response, unknown stays unknown (never 0), and every stable code is shown through the zh-CN/en dictionaries.
import { addDays, isIsoDate } from '../../utils/dates'
import { DISPLAY_LOCALE, formatShopSite } from '../../utils/format'
import { t, type MessageKey, type MessageParams } from '../../i18n'
import { enDiagnostics } from '../../i18n/en.diagnostics'
import { hasText, matchDisplayText } from '../advertising/adsFormat'
import type {
  BdAdChild,
  BdBaselineState,
  BdChange,
  BdFinding,
  BdOperand,
  BdSeverity,
  BdShop,
  BdTrendPoint,
  BdWindow,
  BdWindowMetrics,
  DiagnosticsAsin,
  DiagnosticsDashboard,
} from '../../types/businessDiagnostics'
import type { Conversion } from '../../types/currency'

// ---------------------------------------------------------------- dictionary lookups

function isKey(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(enDiagnostics, key)
}

/** Dictionary text of a dynamic key, or the fallback (the stable code itself) when the code is not known yet. */
export function tx(key: string, fallback: string, params?: MessageParams): string {
  return isKey(key) ? t(key, params) : fallback
}

export const reasonText = (code: string): string => tx(`bd.reason.${code}`, code)
export const severityText = (severity: string): string => tx(`bd.severity.${severity}`, severity)
export const evidenceText = (state: string): string => tx(`bd.evidence.${state}`, state)
export const trendClassText = (value: string): string => tx(`bd.trendClass.${value}`, value)
export const groupText = (group: string): string => tx(`bd.group.${group}`, group)
export const findingTitle = (code: string, fallback: string): string => tx(`bd.fc.${code}.title`, fallback)
export const findingRule = (code: string, fallback: string | null): string | null => tx(`bd.fc.${code}.rule`, fallback ?? '') || null
export const actionText = (code: string, fallback: string): string => tx(`bd.action.${code}`, fallback)
export const operandLabel = (name: string, fallback: string): string => tx(`bd.op.${name}`, fallback)
export const levelText = (level: string): string => tx(`bd.ads.level.${level}`, level)
export const regionText = (region: string | null): string | null => (region === null ? null : tx(`bd.region.${region}`, region))

/**
 * Localized cause of a 409 `unavailable` reply. The shared HTTP error keeps only the server detail (not the
 * reasonCodes array), so the two fixed backend sentences are recognised: the 20,000-row ad read cap (`adRowCap`) and a
 * level without any published report interface/coverage (`noPublishedScope`). Anything else returns null.
 */
export function unavailableDetailKey(detail: string | null): MessageKey | null {
  if (detail === null) return null
  if (detail.includes('row read cap') || detail.includes('adRowCap')) return 'bd.err.adRowCap'
  if (detail.includes('has no published report interface') || /^No published .* coverage exists/.test(detail) || detail.includes('noPublishedScope')) return 'bd.err.noPublishedScope'
  return null
}

export const SEVERITY_RANK: Record<BdSeverity, number> = { critical: 5, high: 4, medium: 3, low: 2, info: 1 }

// ---------------------------------------------------------------- numbers

export function toNum(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

const money = new Intl.NumberFormat(DISPLAY_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const count = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 2 })
const oneDecimal = new Intl.NumberFormat(DISPLAY_LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const compactFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { notation: 'compact', maximumFractionDigits: 1 })

export const DASH = '—'

export type ValueKind = 'money' | 'count' | 'ratio' | 'days'

/** Display text of a decimal string; null is the unknown dash (never "0"). */
export function fmt(value: string | null | undefined, kind: ValueKind): string {
  const n = toNum(value)
  if (n === null) return DASH
  switch (kind) {
    case 'money':
      return money.format(n)
    case 'ratio':
      return `${oneDecimal.format(n * 100)}%`
    case 'days':
      return oneDecimal.format(n)
    default:
      return count.format(n)
  }
}

/** A JSON-number ratio (fraction) as a percentage; null stays unknown. */
export function fmtPct(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? DASH : `${oneDecimal.format(value * 100)}%`
}

/** A JSON-number per-unit money ratio (CPC, CPA, per-unit values). */
export function fmtRate(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? DASH : money.format(value)
}

export function fmtSigned(value: string | null | undefined, kind: ValueKind): string {
  const n = toNum(value)
  if (n === null) return DASH
  const body = fmt(String(Math.abs(n)), kind)
  return n > 0 ? `+${body}` : n < 0 ? `-${body}` : body
}

export function fmtRelative(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return DASH
  const body = `${oneDecimal.format(Math.abs(value) * 100)}%`
  return value > 0 ? `+${body}` : value < 0 ? `-${body}` : body
}

export function compact(value: number): string {
  return compactFormat.format(value)
}

/** The value of one finding operand in its own unit. */
export function fmtOperand(operand: BdOperand): string {
  switch (operand.unit) {
    case 'money':
      return fmt(operand.value, 'money')
    case 'ratio':
      return fmt(operand.value, 'ratio')
    case 'days':
      return operand.value === null ? DASH : t('bd.days', { value: fmt(operand.value, 'days') })
    case 'percentPoint': {
      const n = toNum(operand.value)
      return n === null ? DASH : t('bd.unit.percentPoint', { value: oneDecimal.format(n * 100) })
    }
    default:
      return fmt(operand.value, 'count')
  }
}

// ---------------------------------------------------------------- exact decimal arithmetic (display derivations only)

function scaled(text: string): { digits: bigint; scale: number } {
  const negative = text.startsWith('-')
  const body = negative ? text.slice(1) : text
  const [whole, fraction = ''] = body.split('.')
  const digits = BigInt(`${whole}${fraction}` || '0')
  return { digits: negative ? -digits : digits, scale: fraction.length }
}

/** a − b on decimal strings without floating-point drift (both must be valid decimal strings). */
export function decimalSub(a: string, b: string): string {
  const x = scaled(a)
  const y = scaled(b)
  const scale = Math.max(x.scale, y.scale)
  const diff = x.digits * 10n ** BigInt(scale - x.scale) - y.digits * 10n ** BigInt(scale - y.scale)
  const negative = diff < 0n
  let text = (negative ? -diff : diff).toString().padStart(scale + 1, '0')
  if (scale > 0) {
    text = `${text.slice(0, text.length - scale)}.${text.slice(text.length - scale)}`.replace(/\.?0+$/, '')
  }
  return negative && text !== '0' ? `-${text}` : text
}

/**
 * The contract's change semantics (BdChangeDto.Of) for a comparison the server did not pre-compute: delta when both
 * sides are known, a relative change only against a known positive baseline.
 */
export function deriveChange(current: string | null, previous: string | null): BdChange {
  const prev = toNum(previous)
  const baselineState: BdBaselineState = prev === null ? 'missing' : prev === 0 ? 'zero' : prev < 0 ? 'negative' : 'positive'
  const delta = current !== null && previous !== null ? decimalSub(current, previous) : null
  return {
    current,
    previous,
    delta,
    relativeChange: baselineState === 'positive' && delta !== null ? Number(delta) / (prev as number) : null,
    baselineState,
    deltaState: delta === null ? 'missing' : 'present',
  }
}

// ---------------------------------------------------------------- comparisons

export type Tone = 'good' | 'bad' | 'neutral' | 'muted'

export interface ChangeView {
  delta: string
  relative: string
  tone: Tone
  direction: 'up' | 'down' | 'flat' | null
  /** Why no percentage is shown (baseline zero / negative / missing). */
  note: string | null
}

/**
 * Presentation of one comparison. `polarity` 'higherBetter' colours a rise green and a fall red; 'neutral' (ad spend)
 * never judges the direction. A percentage is only shown when the server defined it (positive baseline).
 */
export function changeView(change: BdChange | null | undefined, kind: ValueKind, polarity: 'higherBetter' | 'neutral'): ChangeView {
  if (change === null || change === undefined || change.delta === null) {
    const note = change === null || change === undefined || change.baselineState === 'missing' ? t('bd.change.baseMissing') : null
    return { delta: t('bd.change.missing'), relative: '', tone: 'muted', direction: null, note }
  }
  const n = toNum(change.delta) ?? 0
  const direction = n > 0 ? 'up' : n < 0 ? 'down' : 'flat'
  const tone: Tone = polarity === 'neutral' || n === 0 ? 'neutral' : n > 0 ? 'good' : 'bad'
  let note: string | null = null
  if (change.relativeChange === null) {
    note = change.baselineState === 'zero' ? t('bd.change.baseZero') : change.baselineState === 'negative' ? t('bd.change.baseNegative') : change.baselineState === 'missing' ? t('bd.change.baseMissing') : null
  }
  return {
    delta: n === 0 ? t('bd.change.flat') : fmtSigned(change.delta, kind),
    relative: change.relativeChange === null ? '' : fmtRelative(change.relativeChange),
    tone,
    direction,
    note,
  }
}

// ---------------------------------------------------------------- dates and trend axis

/** Every date of a window, ascending. */
export function windowDates(window: BdWindow): string[] {
  const dates: string[] = []
  for (let date = window.start; date <= window.end; date = addDays(date, 1)) dates.push(date)
  return dates
}

export type TrendKey = 'units' | 'sales' | 'netProfit' | 'adSpend' | 'campaignAdSpend'

export interface TrendMetricDef {
  key: TrendKey
  labelKey: MessageKey
  kind: 'money' | 'count'
  colorToken: string
  signed: boolean
}

/** Shop trend: the ad series is the campaign report grain (the KPI grain), never the 072 ASIN ad columns. */
export const SHOP_TREND_METRICS: readonly TrendMetricDef[] = [
  { key: 'sales', labelKey: 'bd.kpi.sales', kind: 'money', colorToken: '--bd-c-gmv', signed: false },
  { key: 'units', labelKey: 'bd.kpi.units', kind: 'count', colorToken: '--bd-c-units', signed: false },
  { key: 'netProfit', labelKey: 'bd.kpi.netProfit', kind: 'money', colorToken: '--bd-c-profit', signed: true },
  { key: 'campaignAdSpend', labelKey: 'bd.metric.adSpendCampaign', kind: 'money', colorToken: '--bd-c-ad', signed: false },
]

/** ASIN trend: its ad series is the 072 ASIN ad context of the same rows. */
export const ASIN_TREND_METRICS: readonly TrendMetricDef[] = [
  { key: 'netProfit', labelKey: 'bd.kpi.netProfit', kind: 'money', colorToken: '--bd-c-profit', signed: true },
  { key: 'units', labelKey: 'bd.kpi.units', kind: 'count', colorToken: '--bd-c-units', signed: false },
  { key: 'sales', labelKey: 'bd.kpi.sales', kind: 'money', colorToken: '--bd-c-gmv', signed: false },
  { key: 'adSpend', labelKey: 'bd.metric.adSpendAsin', kind: 'money', colorToken: '--bd-c-ad', signed: false },
]

/** One value per axis date; a date without a point, or a point whose value is null, stays null (a gap, never 0). */
export function trendValues(points: readonly BdTrendPoint[], dates: readonly string[], key: TrendKey): Array<number | null> {
  const byDate = new Map(points.map((point) => [point.date, point]))
  return dates.map((date) => toNum(byDate.get(date)?.[key] ?? null))
}

export function trendPointOf(points: readonly BdTrendPoint[], date: string): BdTrendPoint | null {
  return points.find((point) => point.date === date) ?? null
}

function sameDecimal(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b
  const x = toNum(a)
  const y = toNum(b)
  return x !== null && y !== null && x === y
}

/**
 * Shop KPI ad-spend comparison on the campaign report grain. The final contract computes dashboard
 * `comparisons.*.changes.adSpend` on the campaign grain on BOTH sides; it is used as is when its current value is the
 * KPI value (`adContext.campaignGrain.metrics.adSpend`). Otherwise (an older runtime that still compared the 072 ASIN
 * ad columns) the comparison is derived from the campaign-grain daily values of the 30-day trend, so the two grains
 * are never mixed. A missing baseline day stays missing (never 0).
 */
export function campaignAdSpendChange(d: DiagnosticsDashboard, which: 'previousDay' | 'previousWeekSameDay'): { change: BdChange; source: 'server' | 'trend' } {
  const current = d.adContext.campaignGrain?.metrics.adSpend ?? null
  const exact = d.comparisons[which].changes.adSpend
  if (exact !== undefined && sameDecimal(exact.current, current)) return { change: exact, source: 'server' }
  const previous = trendPointOf(d.trend30, d.windows[which].end)?.campaignAdSpend ?? null
  return { change: deriveChange(current, previous), source: 'trend' }
}

/** Coverage chip of one KPI: null when the coverage is complete, else the localized state (never "all healthy"). */
export function coverageNote(coverage: { state: string; reasonCodes: readonly string[] } | null | undefined): string | null {
  if (coverage === null || coverage === undefined) return t('bd.kpi.coverage.unavailable')
  if (coverage.state === 'complete') return null
  return tx(`bd.kpi.coverage.${coverage.state}`, coverage.state)
}

/** Preferred default shop sites, in order; only an actually listed shop is ever chosen. */
export const PREFERRED_DEFAULT_SITES = ['UK', 'GB', 'DE'] as const

/** Deterministic default shop: the first listed shop of the first preferred site, else the first listed shop. */
export function defaultShop<T extends Pick<BdShop, 'siteCode'>>(shops: readonly T[]): T | null {
  for (const site of PREFERRED_DEFAULT_SITES) {
    const hit = shops.find((shop) => (shop.siteCode ?? '').trim().toUpperCase() === site)
    if (hit) return hit
  }
  return shops[0] ?? null
}

// ---------------------------------------------------------------- currency and labels

/** Display currency of converted amounts; null when the server applied no conversion (original currencies). */
export function displayCurrency(conversion: Conversion | null | undefined): string | null {
  const applied = conversion?.applied ?? 'original'
  return applied === 'original' ? null : applied
}

/** Currency label of amounts of one exact report identity: converted display currency, else the source currency. */
export function amountCurrency(conversion: Conversion | null | undefined, sourceCurrency: string | null): string {
  return displayCurrency(conversion) ?? (sourceCurrency !== null && sourceCurrency !== '' ? sourceCurrency : t('bd.currency.original'))
}

export function shopLabel(shop: BdShop): string {
  return formatShopSite(shop.shopName ?? shop.label, shop.siteCode ?? shop.marketName ?? shop.marketId) ?? `${shop.sourceAccount}/${shop.marketId}`
}

export function shopKey(shop: Pick<BdShop, 'sourceAccount' | 'marketId'>): string {
  return JSON.stringify([shop.sourceAccount, shop.marketId])
}

export function safeImage(url: string | null | undefined): string | null {
  return url !== null && url !== undefined && /^https?:\/\//i.test(url) ? url : null
}

/** Known fixed server warnings in the dictionary; anything else stays in the collapsed original-text section. */
export function warningText(warning: string): string | null {
  if (warning.startsWith('Only the first ')) return t('bd.warn.cohort')
  if (warning.includes('not fully covered by verified publications')) return t('bd.warn.coverage')
  return null
}

/**
 * Dictionary wording of the fixed contract caveats (BdNotes and the rule-specific sentences). An unknown sentence
 * returns null and stays available in the collapsed original-text disclosure.
 */
export function caveatText(caveat: string | null): string | null {
  if (caveat === null) return null
  const parts: MessageKey[] = []
  if (caveat.includes('does not type COGS')) parts.push('bd.bridge.unsupported.cogs')
  if (caveat.includes('ad attribution may still be maturing')) parts.push('bd.caveat.attribution')
  if (caveat.includes('current regional snapshot') || caveat.includes('Sellable days divide')) parts.push('bd.caveat.stock')
  if (caveat.includes('separate report grains')) parts.push('bd.caveat.shared')
  if (caveat.includes('break-even ACoS threshold')) parts.push('bd.bridge.unsupported.acos')
  if (caveat.includes('supporting observations only')) parts.push('bd.fc.refundObservation.rule')
  if (caveat.includes('cause of the drop is not established')) parts.push('bd.caveat.marginCause')
  if (caveat.includes('cost movement behind the per-unit change')) parts.push('bd.caveat.perUnit')
  return parts.length === 0 ? null : [...new Set(parts)].map((key) => t(key)).join(' ')
}

// ---------------------------------------------------------------- findings

export interface FindingGroup {
  group: string
  findings: BdFinding[]
  topRank: number
}

const GROUP_ORDER = ['profit', 'turnover', 'advertising']

/** Findings grouped by profit / turnover / advertising, strongest first inside a group; groups by their strongest finding. */
export function groupFindings(findings: readonly BdFinding[]): FindingGroup[] {
  const groups = new Map<string, BdFinding[]>()
  for (const finding of findings) {
    const list = groups.get(finding.group) ?? []
    list.push(finding)
    groups.set(finding.group, list)
  }
  const evidenceRank = (finding: BdFinding): number => (finding.evidenceState === 'insufficient' ? 0 : 1)
  return [...groups.entries()]
    .map(([group, list]) => {
      const sorted = [...list].sort((a, b) => evidenceRank(b) - evidenceRank(a) || SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity])
      return { group, findings: sorted, topRank: sorted.length > 0 ? evidenceRank(sorted[0]!) * 10 + SEVERITY_RANK[sorted[0]!.severity] : 0 }
    })
    .sort((a, b) => b.topRank - a.topRank || orderOf(a.group) - orderOf(b.group))
}

function orderOf(group: string): number {
  const index = GROUP_ORDER.indexOf(group)
  return index < 0 ? GROUP_ORDER.length : index
}

/** Unsupported factors the response itself states (never invented): untyped COGS/fees, unproven ad inclusion, no ACoS bound. */
export function unsupportedFactors(asin: DiagnosticsAsin): MessageKey[] {
  const codes = new Set<string>(asin.profitBridge.unallocatedResidual.reasonCodes)
  for (const finding of asin.findings) for (const code of finding.reasonCodes) codes.add(code)
  if (asin.profitBridge.convention.netProfitIncludesAdSpend === null) codes.add('netProfitInclusionUnconfirmed')
  const out: MessageKey[] = []
  if (codes.has('cogsNotTyped')) out.push('bd.bridge.unsupported.cogs')
  if (codes.has('netProfitInclusionUnconfirmed')) out.push('bd.bridge.unsupported.inclusion')
  if (codes.has('noGroundedBreakevenAcos')) out.push('bd.bridge.unsupported.acos')
  return out
}

// ---------------------------------------------------------------- advertising explorer

export const AD_METRICS = ['adSpend', 'clicks', 'adOrders', 'adSales', 'acos', 'cvr', 'cpc', 'cpa'] as const
export type AdMetric = (typeof AD_METRICS)[number]
export const AD_PERIODS = ['d7', 'd14', 'd30'] as const
export type AdPeriod = (typeof AD_PERIODS)[number]

export function adMetricKind(metric: AdMetric): 'money' | 'count' | 'pct' | 'rate' {
  if (metric === 'acos' || metric === 'cvr') return 'pct'
  if (metric === 'cpc' || metric === 'cpa') return 'rate'
  if (metric === 'clicks' || metric === 'adOrders') return 'count'
  return 'money'
}

export function adMetricValue(window: BdWindowMetrics, metric: AdMetric): number | null {
  const m = window.metrics
  switch (metric) {
    case 'acos':
      return m.ratios.acos
    case 'cvr':
      return m.ratios.cvr
    case 'cpc':
      return m.ratios.cpc
    case 'cpa':
      return m.ratios.cpa
    default:
      return toNum(m[metric])
  }
}

export function adMetricText(window: BdWindowMetrics, metric: AdMetric): string {
  const kind = adMetricKind(metric)
  if (kind === 'pct') return fmtPct(adMetricValue(window, metric))
  if (kind === 'rate') return fmtRate(adMetricValue(window, metric))
  return fmt(window.metrics[metric as 'adSpend' | 'clicks' | 'adOrders' | 'adSales'], kind)
}

/** The exact display name of one child at its own level; ids are shown when the report carries no name. */
export function childName(child: BdAdChild): string {
  const id = child.identity
  const labels = child.labels
  switch (id.level) {
    case 'campaign':
      return labels.campaignName ?? id.campaignId ?? t('bd.ads.unnamed')
    case 'adGroup':
      return labels.adGroupName ?? id.adGroupId ?? t('bd.ads.unnamed')
    case 'target':
      return labels.targetText ?? id.keywordId ?? id.targetId ?? t('bd.ads.unnamed')
    default:
      return id.searchTerm ?? labels.searchTerm ?? t('bd.ads.unnamed')
  }
}

// Keyword match types of mart.reporting_ad_daily.match_type, exactly as the advertising module reads them
// (backend TermAggregates.MatchKind: "0"/exact, "1"/phrase, "2"/broad; numeric codes only for the keyword family).
const KEYWORD_MATCH_CODES: Readonly<Record<string, 'exact' | 'phrase' | 'broad'>> = { '0': 'exact', '1': 'phrase', '2': 'broad' }
const MATCH_NAMES: Readonly<Record<string, 'exact' | 'phrase' | 'broad'>> = { exact: 'exact', phrase: 'phrase', broad: 'broad' }

/**
 * Display text of one drilled child's source match type, or null when the source has none. Known codes/names use the
 * shared advertising labels (ads.match.*); any other value is shown verbatim (unknown is never guessed).
 */
export function matchTypeText(raw: string | null | undefined, family: string | null): string | null {
  if (!hasText(raw)) return null
  const source = raw.trim()
  const code = source.toLowerCase()
  const kind = (family === 'keyword' ? KEYWORD_MATCH_CODES[code] : undefined) ?? MATCH_NAMES[code]
  if (kind !== undefined) return t(`ads.match.${kind}`)
  return matchDisplayText(source) ?? source
}

// ---------------------------------------------------------------- ASIN page helpers

const SHANGHAI_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' })

/**
 * Asia/Shanghai calendar date (YYYY-MM-DD) of a timestamp: the time of day is never shown. A plain date stays as it is; a
 * timestamp without any zone designator is taken as the business-day wall time (its date part). Unknown/invalid → null.
 */
export function shanghaiDate(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value.trim() === '') return null
  const text = value.trim()
  if (isIsoDate(text)) return text
  if (/^\d{4}-\d{2}-\d{2}[T ]/.test(text) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) return text.slice(0, 10)
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : SHANGHAI_DAY.format(date)
}

/** A money text with its unit; null is the unknown dash (never 0). */
export function moneyText(value: string | null | undefined, unit: string | null): string {
  const n = toNum(value)
  return n === null ? DASH : unit ? `${fmt(value, 'money')} ${unit}` : fmt(value, 'money')
}

/** Clicks without any ad order in the chosen window (observation only; never "invalid traffic"). */
export function clicksWithoutOrders(window: BdWindowMetrics): boolean {
  const clicks = toNum(window.metrics.clicks)
  const orders = toNum(window.metrics.adOrders)
  return clicks !== null && orders !== null && clicks > 0 && orders === 0
}
