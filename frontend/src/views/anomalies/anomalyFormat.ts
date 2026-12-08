// Pure presentation helpers for the anomalies page (offline-testable, no DOM). Nothing here evaluates a business rule or a
// threshold: the backend owns that. Decimal strings are only ever formatted for DISPLAY through the project utilities
// (utils/format.ts); sign / zero detection reads the string, never Number(), and the zero-vs-missing distinction is kept.
import { ApiError } from '../../api/http'
import { t, type MessageKey } from '../../i18n'
import type { AnomalyCampaign, AnomalyCompleteness, AnomalyResponse, AnomalyRow, AnomalyWindow } from '../../types/anomalies'
import { addDays } from '../../utils/dates'
import { formatDecimal } from '../../utils/format'
import type { MetricFormat } from '../../config/metrics'
import type { BadgeTone } from '../../components/value/badge'

/** A decimal string is zero when every digit is 0 ("0", "-0.00", "0.000"). */
export function isZeroDecimal(value: string): boolean {
  return /^-?0+(\.0+)?$/.test(value)
}

export type CellView =
  | { kind: 'missing' }
  | { kind: 'zero'; text: string }
  | { kind: 'value'; text: string; negative: boolean }

/** null -> missing (no evidence, never 0); an observed zero stays a distinct kind; anything else is formatted. */
export function cellView(value: string | null, format: MetricFormat): CellView {
  if (value === null) return { kind: 'missing' }
  const text = formatDecimal(value, format)
  if (isZeroDecimal(value)) return { kind: 'zero', text }
  return { kind: 'value', text, negative: value.startsWith('-') }
}

/** Plain text of a cell; missing is null so the caller renders a dash with an accessible label. */
export function cellText(value: string | null, format: MetricFormat): string | null {
  const view = cellView(value, format)
  return view.kind === 'missing' ? null : view.text
}

// ---------- rule and reason labels ----------

const RULE_KEYS: Record<string, MessageKey> = {
  slowStock: 'anomalies.rule.slowStock',
  noSales4d: 'anomalies.rule.noSales4d',
  lowStock: 'anomalies.rule.lowStock',
  netLoss: 'anomalies.rule.netLoss',
  lowNetMargin: 'anomalies.rule.lowNetMargin',
  marginDrop: 'anomalies.rule.marginDrop',
  clicksNoOrders: 'anomalies.rule.clicksNoOrders',
  zeroOrderWatch: 'anomalies.rule.zeroOrderWatch',
  lowCvr: 'anomalies.rule.lowCvr',
  highCpa: 'anomalies.rule.highCpa',
  highTacos: 'anomalies.rule.highTacos',
}

/** Localized rule name; an unknown code stays visible as the raw code. */
export function ruleLabel(code: string): string {
  const key = RULE_KEYS[code]
  return key === undefined ? code : t(key)
}

export function isKnownRule(code: string): boolean {
  return RULE_KEYS[code] !== undefined
}

export function ruleTone(code: string): BadgeTone {
  if (code === 'netLoss' || code === 'lowStock' || code === 'clicksNoOrders') return 'danger'
  // Watch-level observation: lower severity than an alert, so neutral information rather than warning / danger.
  if (code === 'zeroOrderWatch') return 'info'
  return isKnownRule(code) ? 'warning' : 'neutral'
}

const REASON_KEYS: Record<string, MessageKey> = {
  missingSalesDays: 'anomalies.reason.missingSalesDays',
  missingSalesValues: 'anomalies.reason.missingSalesValues',
  missingStock: 'anomalies.reason.missingStock',
  unmappedMarket: 'anomalies.reason.unmappedMarket',
  missingFx: 'anomalies.reason.missingFx',
  missingAdDays: 'anomalies.reason.missingAdDays',
  missingAdValues: 'anomalies.reason.missingAdValues',
  unverifiedMarketCoverage: 'anomalies.reason.unverifiedMarketCoverage',
}

/** Localized data-quality reason; an unknown code stays visible as the raw code. */
export function reasonLabel(code: string): string {
  const key = REASON_KEYS[code]
  return key === undefined ? code : t(key)
}

export function isKnownReason(code: string): boolean {
  return REASON_KEYS[code] !== undefined
}

// ---------- dates and windows ----------

/** MM-DD of an ISO date (the year is in the window caption). */
export function shortDate(iso: string): string {
  return iso.length >= 10 ? iso.slice(5, 10) : iso
}

/** The seven dates of the turnover grid, oldest first, derived from the server's endDate. */
export function sevenDates(endDate: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(endDate, index - 6))
}

export function windowFor(response: Pick<AnomalyResponse, 'windows'>, periodDays: 7 | 14 | null): AnomalyWindow | null {
  if (periodDays === 7) return response.windows.d7
  if (periodDays === 14) return response.windows.d14
  return null
}

/** Units sold on one grid date. A date the row carries no entry for is null = no data (never zero). */
export function unitsOn(row: Pick<AnomalyRow, 'dailySales'>, date: string): string | null {
  const entry = row.dailySales.find((sale) => sale.date === date)
  return entry === undefined ? null : entry.units
}

// ---------- turnover specifics ----------

export type SellableView = { kind: 'finite'; text: string } | { kind: 'infinite' } | { kind: 'missing' }

/** Infinite (known stock, zero demand) and missing (cannot compute) are different states, never a number. */
export function sellableView(row: Pick<AnomalyRow, 'sellableDays' | 'sellableDaysState'>): SellableView {
  if (row.sellableDaysState === 'infinite') return { kind: 'infinite' }
  if (row.sellableDaysState === 'finite' && row.sellableDays !== null) return { kind: 'finite', text: formatDecimal(row.sellableDays, 'ratio') }
  return { kind: 'missing' }
}

export const STREAK_CAP = 14

export type StreakView = { kind: 'missing' } | { kind: 'days'; days: number; capped: boolean }

/** The streak is counted over at most 14 inspected days; reaching 14 means "14 or more", not a known history. */
export function streakView(zeroSalesDays: number | null): StreakView {
  if (zeroSalesDays === null) return { kind: 'missing' }
  return { kind: 'days', days: zeroSalesDays, capped: zeroSalesDays >= STREAK_CAP }
}

export function streakText(view: StreakView): string | null {
  if (view.kind === 'missing') return null
  return view.capped ? t('anomalies.streak.capped', { days: view.days }) : t('anomalies.streak.days', { days: view.days })
}

// ---------- completeness ----------

/**
 * The effective evaluation state. The backend's `completeness` is never trusted to be cleaner than its own quality block:
 * a "complete" response that still reports unassessable identities or reasons is shown as partial.
 */
export function evaluationState(response: Pick<AnomalyResponse, 'completeness' | 'quality'>): AnomalyCompleteness {
  if (response.completeness === 'unavailable') return 'unavailable'
  if (response.completeness === 'partial') return 'partial'
  if (response.quality.unassessableCount > 0 || response.quality.reasons.length > 0) return 'partial'
  return 'complete'
}

export type EmptyKind = 'none' | 'noItems' | 'incomplete' | 'unassessable' | 'unavailable'

/**
 * Why a page with no rows is empty. Only a COMPLETE evaluation with assessed items may say "no alerts"; an incomplete or
 * unavailable evaluation must never read as healthy.
 */
export function emptyKind(response: Pick<AnomalyResponse, 'completeness' | 'quality'>): EmptyKind {
  const state = evaluationState(response)
  if (state === 'unavailable') return 'unavailable'
  if (state === 'partial') return response.quality.assessedCount === 0 && response.quality.unassessableCount > 0 ? 'unassessable' : 'incomplete'
  return response.quality.assessedCount === 0 ? 'noItems' : 'none'
}

export function coverageTone(state: AnomalyCompleteness): BadgeTone {
  if (state === 'complete') return 'success'
  return state === 'partial' ? 'warning' : 'danger'
}

export function coverageLabel(state: AnomalyCompleteness): string {
  if (state === 'complete') return t('anomalies.coverage.complete')
  return state === 'partial' ? t('anomalies.coverage.partial') : t('anomalies.coverage.unavailable')
}

/** Missing dates as a compact list: the first `max` dates and a "+N more" tail. */
export function missingDatesText(dates: readonly string[], max = 3): string {
  if (dates.length === 0) return ''
  const shown = dates.slice(0, max).map(shortDate).join(', ')
  return dates.length > max ? `${shown} ${t('anomalies.coverage.more', { count: dates.length - max })}` : shown
}

// ---------- errors ----------

export type ErrorClass = 'endpointMissing' | 'unavailable' | 'badQuery' | 'other'

/**
 * 404 / 405 mean the running backend has no such route yet (old runtime); 501 / 503 are the shared "capability
 * unavailable" kinds; 400 is a rejected query. Everything else is a generic, retryable failure.
 */
export function classifyError(error: ApiError): ErrorClass {
  if (error.kind === 'http' && (error.status === 404 || error.status === 405)) return 'endpointMissing'
  if (error.kind === 'unavailable') return 'unavailable'
  if (error.kind === 'http' && error.status === 400) return 'badQuery'
  return 'other'
}

/** The error DataState shows: fixed localized wording for known classes (never a raw server dump), the original otherwise. */
export function presentError(error: ApiError): ApiError {
  switch (classifyError(error)) {
    case 'endpointMissing':
      return new ApiError('unavailable', error.message, error.status, t('anomalies.error.endpointMissing'))
    case 'unavailable':
      return new ApiError('unavailable', error.message, error.status, error.reason ?? t('anomalies.error.unavailable'))
    case 'badQuery':
      return new ApiError('http', error.message, error.status, error.detail ? `${t('anomalies.error.badQuery')} ${error.detail}` : t('anomalies.error.badQuery'))
    default:
      return error
  }
}

// ---------- row grouping ----------

/** Advertising pages mix campaign rows and regional-ASIN (TACOS) rows; they are different tables. */
export function splitByKind(rows: readonly AnomalyRow[]): { asin: AnomalyRow[]; campaign: AnomalyRow[] } {
  return { asin: rows.filter((row) => row.kind === 'asin'), campaign: rows.filter((row) => row.kind === 'campaign') }
}

// ---------- exact decimal-string comparison ----------

interface DecimalParts {
  negative: boolean
  whole: string
  fraction: string
}

/** Splits a validated decimal string ("-0012.500") into sign, whole digits and fraction digits, without any Number(). */
function decimalParts(value: string): DecimalParts {
  const negative = value.startsWith('-')
  const body = negative ? value.slice(1) : value
  const dot = body.indexOf('.')
  const whole = (dot === -1 ? body : body.slice(0, dot)).replace(/^0+/, '')
  const fraction = (dot === -1 ? '' : body.slice(dot + 1)).replace(/0+$/, '')
  return { negative: negative && (whole !== '' || fraction !== ''), whole, fraction }
}

function compareMagnitude(a: DecimalParts, b: DecimalParts): -1 | 0 | 1 {
  if (a.whole.length !== b.whole.length) return a.whole.length < b.whole.length ? -1 : 1
  if (a.whole !== b.whole) return a.whole < b.whole ? -1 : 1
  const width = Math.max(a.fraction.length, b.fraction.length)
  const fa = a.fraction.padEnd(width, '0')
  const fb = b.fraction.padEnd(width, '0')
  if (fa === fb) return 0
  return fa < fb ? -1 : 1
}

/** Exact comparison of two decimal strings (arbitrary length, no floating point). */
export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
  const pa = decimalParts(a)
  const pb = decimalParts(b)
  if (pa.negative !== pb.negative) return pa.negative ? -1 : 1
  const magnitude = compareMagnitude(pa, pb)
  if (magnitude === 0) return 0
  return pa.negative ? (magnitude === 1 ? -1 : 1) : magnitude
}

// ---------- daily units: direction against the previous calendar day ----------

/**
 * zero     observed zero units: ALWAYS red
 * first    the FIRST calendar day of the displayed grid, when non-zero: nothing earlier is shown to compare with (neutral)
 * up/down/same  any later non-zero day against the PREVIOUS calendar day's known units (green / orange / neutral),
 *               even when it is the first non-zero day of the grid (0,0,5 => zero, zero, up)
 * noPrevious    later non-zero day whose previous calendar day has no record: never compared across a gap (neutral)
 * missing  no record for the day itself: unknown, never zero (neutral dash)
 */
export type DayTrend = 'missing' | 'zero' | 'first' | 'up' | 'down' | 'same' | 'noPrevious'

/** One trend per date, in the order given (consecutive calendar days). Presentation only; the backend owns every rule. */
export function dayTrends(row: Pick<AnomalyRow, 'dailySales'>, dates: readonly string[]): DayTrend[] {
  return dates.map((date, index) => {
    const units = unitsOn(row, date)
    if (units === null) return 'missing'
    if (isZeroDecimal(units)) return 'zero'
    if (index === 0) return 'first'
    const previous = unitsOn(row, dates[index - 1]!)
    if (previous === null) return 'noPrevious'
    const order = compareDecimal(units, previous)
    return order > 0 ? 'up' : order < 0 ? 'down' : 'same'
  })
}

const TREND_KEYS: Record<Exclude<DayTrend, 'missing'>, MessageKey> = {
  zero: 'anomalies.trend.zero',
  first: 'anomalies.trend.first',
  up: 'anomalies.trend.up',
  down: 'anomalies.trend.down',
  same: 'anomalies.trend.same',
  noPrevious: 'anomalies.trend.noPrevious',
}

/** Plain-language direction of a day cell (title and screen-reader text). */
export function trendLabel(trend: Exclude<DayTrend, 'missing'>): string {
  return t(TREND_KEYS[trend])
}

// ---------- campaign place labels (exact account + market lookup done by the backend) ----------

const present = (value: string | null): string | null => (value !== null && value.trim() !== '' ? value.trim() : null)

export interface CampaignPlace {
  shop: string | null
  /** "Germany (DE)", "Germany" or "DE"; null when the backend sent no site label. */
  site: string | null
  /** Every label that was sent, for the title attribute. */
  details: string[]
}

/** Shop and site labels of a campaign. Only the backend's additive labels are used: never an ID, never a client-side join. */
export function campaignPlace(campaign: Pick<AnomalyCampaign, 'shopName' | 'siteCode' | 'siteName' | 'marketName'>): CampaignPlace {
  const shop = present(campaign.shopName)
  const code = present(campaign.siteCode)
  const name = present(campaign.siteName) ?? present(campaign.marketName)
  const site = name !== null && code !== null && name.toUpperCase() !== code.toUpperCase() ? `${name} (${code})` : (name ?? code)
  const market = present(campaign.marketName)
  const details = [shop, present(campaign.siteName), code, market].filter((entry, index, all): entry is string => entry !== null && all.indexOf(entry) === index)
  return { shop, site, details }
}

/** "Shop · Site" for a campaign row; every missing part is said to be unavailable (never an ID or another table's name). */
export function campaignPlaceText(place: CampaignPlace): string {
  if (place.shop === null && place.site === null) return t('anomalies.row.shopSiteUnavailable')
  return `${place.shop ?? t('anomalies.row.shopUnavailable')} · ${place.site ?? t('anomalies.row.siteUnavailable')}`
}

// ---------- evidence of triggered rules ----------

/** A row of a turnover grid whose latest four days are explicit zero-unit records and whose stock is above 10. */
export function legacyNoSalesProof(row: Pick<AnomalyRow, 'available' | 'dailySales'>, endDate: string): boolean {
  // Compatibility proof for a backend that does not send ruleCoverage: it only restates the written rule's INPUTS
  // (explicit zeros, never inferred from a missing day). The backend still owns the actual matching.
  if (row.available === null || compareDecimal(row.available, '10') <= 0) return false
  for (let offset = 0; offset < 4; offset += 1) {
    const units = unitsOn(row, addDays(endDate, -offset))
    if (units === null || !isZeroDecimal(units)) return false
  }
  return true
}

export interface RuleProof {
  ruleCode: string
  state: AnomalyCompleteness
  missingDates: string[]
  reasonCodes: string[]
  /** backend = ruleCoverage; derived = compatibility proof (old runtime); row = the broader row.coverage, restated. */
  source: 'backend' | 'derived' | 'row'
}

/** The evidence of each TRIGGERED rule, in the order of row.ruleCodes. */
export function ruleProofs(row: Pick<AnomalyRow, 'ruleCodes' | 'ruleCoverage' | 'coverage' | 'available' | 'dailySales'>, endDate: string): RuleProof[] {
  return row.ruleCodes.map((code): RuleProof => {
    const own = row.ruleCoverage?.find((entry) => entry.ruleCode === code)
    if (own !== undefined) return { ruleCode: code, state: own.state, missingDates: own.missingDates, reasonCodes: own.reasonCodes, source: 'backend' }
    if (row.ruleCoverage === null && code === 'noSales4d' && legacyNoSalesProof(row, endDate)) {
      return { ruleCode: code, state: 'complete', missingDates: [], reasonCodes: [], source: 'derived' }
    }
    return { ruleCode: code, state: row.coverage.state, missingDates: row.coverage.missingDates, reasonCodes: row.coverage.reasonCodes, source: 'row' }
  })
}

export interface ProofGroup {
  ruleCodes: string[]
  proof: RuleProof
}

/**
 * Triggered rules that share the very same proof (state, missing dates, reasons, source) are shown once. The rule names are
 * only needed in the Evidence cell when the proofs differ; otherwise the adjacent Triggered column already names them.
 */
export function proofGroups(proofs: readonly RuleProof[]): ProofGroup[] {
  const groups: ProofGroup[] = []
  const keys: string[] = []
  for (const proof of proofs) {
    const key = JSON.stringify([proof.state, proof.source, proof.missingDates, proof.reasonCodes])
    const at = keys.indexOf(key)
    if (at === -1) {
      keys.push(key)
      groups.push({ ruleCodes: [proof.ruleCode], proof })
    } else {
      groups[at]!.ruleCodes.push(proof.ruleCode)
    }
  }
  return groups
}

export interface EvidenceView {
  proofs: RuleProof[]
  /** Weighted demand (3/7/14-day weights) could not be computed: a separate, short hint, not a verdict on triggered rules. */
  stockDaysUnavailable: boolean
  /** No per-rule proof is available (or none differs from row.coverage): the row's own coverage is the only evidence. */
  rowOnly: boolean
  /** The full row evidence is shown (collapsed) because it says more than the per-rule proofs above it. */
  fullEvidence: boolean
}

export function evidenceView(
  row: Pick<AnomalyRow, 'ruleCodes' | 'ruleCoverage' | 'coverage' | 'available' | 'dailySales' | 'weightedDailyUnits' | 'sellableDaysState'>,
  endDate: string,
  turnover: boolean,
): EvidenceView {
  const proofs = ruleProofs(row, endDate)
  const broader = row.coverage.state !== 'complete' || row.coverage.missingDates.length > 0 || row.coverage.reasonCodes.length > 0
  const rowOnly = proofs.every((proof) => proof.source === 'row')
  return {
    proofs,
    stockDaysUnavailable: turnover && row.weightedDailyUnits === null && row.sellableDaysState === 'missing',
    rowOnly,
    fullEvidence: broader && !rowOnly,
  }
}

/** The one place that formats the d7 / d14 ranges for headers and titles. */
export function windowsTitle(windows: AnomalyResponse['windows']): string {
  return `${t('anomalies.ctx.d7', { start: windows.d7.start, end: windows.d7.end })} · ${t('anomalies.ctx.d14', { start: windows.d14.start, end: windows.d14.end })}`
}
