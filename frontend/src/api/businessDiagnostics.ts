// Business diagnostics adapter (经营诊断). Read-only GETs of the FINAL contract docs/business-diagnostics.md:
//   /business-diagnostics/options | dashboard | asin | advertising
// No mock or fallback data, no polling, no write, no model/provider call. Every contract key is REQUIRED (an explicit
// null is fine, an absent key is not); decimals stay strings, ratios stay numbers. A reply is only accepted when its
// queryEcho and identities belong to the request that was sent (stale or foreign replies are invalid responses).
import type { DisplayCurrency } from '../types/currency'
import { DISPLAY_CURRENCIES } from '../types/currency'
import { isIsoDate } from '../utils/dates'
import { enforceConversion, parseConversion } from './conversion'
import { getJson, type ApiError, type QueryParams } from './http'
import { arr, bool, decOrNull, int, intOrNull, oneOf, rec, str, strArr, strOrNull, ValidationError, type Parser, type Rec } from './validate'
import {
  BD_AD_TYPES,
  BD_AGING_KEYS,
  BD_AGING_STATES,
  BD_PROFIT_CLASSES,
  BD_ASSOCIATION,
  BD_BASELINE_STATES,
  BD_COMPLETENESS,
  BD_COVERAGE_STATES,
  BD_EVIDENCE,
  BD_FAMILIES,
  BD_LEVELS,
  BD_METRIC_KEYS,
  BD_OPERAND_UNITS,
  BD_RATIO_KEYS,
  BD_SEGMENTS,
  BD_SELLABLE_STATES,
  BD_SEVERITIES,
  BD_TOP_RISK_MAX,
  BD_TREND_CLASSES,
  type BdAdChild,
  type BdAdIdentity,
  type BdAdLabels,
  type BdAgingBucket,
  type BdAi,
  type BdAssociation,
  type BdBridgeLine,
  type BdCampaignRoot,
  type BdChange,
  type BdComparison,
  type BdComparisons,
  type BdCoverage,
  type BdDrill,
  type BdEnvelope,
  type BdFinding,
  type BdIssueGroup,
  type BdLevel,
  type BdMetrics,
  type BdOperand,
  type BdProfitBridge,
  type BdProfitDiagnosis,
  type BdPublication,
  type BdQueryEcho,
  type BdRiskCandidate,
  type BdSegments,
  type BdShop,
  type BdSource,
  type BdStock,
  type BdStockAging,
  type BdTrend,
  type BdTrendPoint,
  type BdTrendSegment,
  type BdWindow,
  type BdWindowMetrics,
  type BdWindows,
  type DiagnosticsAdQuery,
  type DiagnosticsAdvertising,
  type DiagnosticsAsin,
  type DiagnosticsAsinQuery,
  type DiagnosticsDashboard,
  type DiagnosticsOptions,
  type DiagnosticsScopeQuery,
} from '../types/businessDiagnostics'

const BASE = '/business-diagnostics'

// ---------------------------------------------------------------- primitives

function requireKeys(r: Rec, keys: readonly string[], path: string): void {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(r, key)) throw new ValidationError(`${path}.${key}`, 'present (all contract keys are required)')
  }
}

function isoDate(value: unknown, path: string): string {
  const text = str(value, path)
  if (!isIsoDate(text)) throw new ValidationError(path, 'ISO date YYYY-MM-DD')
  return text
}

function nonNegativeInt(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 0) throw new ValidationError(path, 'non-negative integer')
  return n
}

/** A ratio: a finite JSON number (decimal fraction) or null. A string is a contract violation. */
function ratio(value: unknown, path: string): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ValidationError(path, 'finite number or null')
  return value
}

function boolOrNull(value: unknown, path: string): boolean | null {
  return value === null ? null : bool(value, path)
}

function nullableObj<T>(value: unknown, path: string, parser: Parser<T>): T | null {
  return value === null ? null : parser(value, path)
}

/** Trimmed id text; '' and null are the same "absent" value (the server echoes an absent optional id as ''). */
function idText(value: string | null | undefined): string | null {
  const text = value?.trim() ?? ''
  return text === '' ? null : text
}

export function normalizeAsin(value: string): string {
  return value.trim().toUpperCase()
}

// ---------------------------------------------------------------- shared blocks

export const parseWindow: Parser<BdWindow> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['start', 'end', 'days'], path)
  const start = isoDate(r.start, `${path}.start`)
  const end = isoDate(r.end, `${path}.end`)
  if (start > end) throw new ValidationError(path, 'start <= end')
  const days = int(r.days, `${path}.days`)
  if (days < 1) throw new ValidationError(`${path}.days`, 'positive integer')
  return { start, end, days }
}

export const parseChange: Parser<BdChange> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['current', 'previous', 'delta', 'relativeChange', 'baselineState', 'deltaState'], path)
  const change: BdChange = {
    current: decOrNull(r.current, `${path}.current`),
    previous: decOrNull(r.previous, `${path}.previous`),
    delta: decOrNull(r.delta, `${path}.delta`),
    relativeChange: ratio(r.relativeChange, `${path}.relativeChange`),
    baselineState: oneOf(r.baselineState, `${path}.baselineState`, BD_BASELINE_STATES),
    deltaState: oneOf(r.deltaState, `${path}.deltaState`, ['present', 'missing'] as const),
  }
  // A percentage is only defined against a known positive base (contract §2); anything else is self-contradicting.
  if (change.relativeChange !== null && change.baselineState !== 'positive') {
    throw new ValidationError(`${path}.relativeChange`, 'null unless baselineState is positive')
  }
  if ((change.deltaState === 'present') !== (change.delta !== null)) {
    throw new ValidationError(`${path}.deltaState`, 'present exactly when delta is not null')
  }
  return change
}

export const parseCoverage: Parser<BdCoverage> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['state', 'expectedDays', 'presentDays', 'missingDates', 'reasonCodes'], path)
  return {
    state: oneOf(r.state, `${path}.state`, BD_COVERAGE_STATES),
    expectedDays: nonNegativeInt(r.expectedDays, `${path}.expectedDays`),
    presentDays: nonNegativeInt(r.presentDays, `${path}.presentDays`),
    missingDates: arr(r.missingDates, `${path}.missingDates`, isoDate),
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
  }
}

export const parseMetrics: Parser<BdMetrics> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, [...BD_METRIC_KEYS, 'ratios', 'coverage', 'provenance'], path)
  const ratiosRaw = rec(r.ratios, `${path}.ratios`)
  requireKeys(ratiosRaw, BD_RATIO_KEYS, `${path}.ratios`)
  const ratios = {} as BdMetrics['ratios']
  for (const key of BD_RATIO_KEYS) ratios[key] = ratio(ratiosRaw[key], `${path}.ratios.${key}`)
  const values = {} as Record<(typeof BD_METRIC_KEYS)[number], string | null>
  for (const key of BD_METRIC_KEYS) values[key] = decOrNull(r[key], `${path}.${key}`)
  return {
    ...values,
    ratios,
    coverage: parseCoverage(r.coverage, `${path}.coverage`),
    provenance: str(r.provenance, `${path}.provenance`),
  }
}

export const parseWindowMetrics: Parser<BdWindowMetrics> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['window', 'metrics'], path)
  return { window: parseWindow(r.window, `${path}.window`), metrics: parseMetrics(r.metrics, `${path}.metrics`) }
}

/** Disjoint segments; a segment the server did not send stays absent (never synthesised from another window). */
const parseSegments: Parser<BdSegments> = (raw, path) => {
  const r = rec(raw, path)
  const out: BdSegments = {}
  for (const key of Object.keys(r)) {
    if (!(BD_SEGMENTS as readonly string[]).includes(key)) throw new ValidationError(`${path}.${key}`, `segment key ${BD_SEGMENTS.join('|')}`)
  }
  for (const code of BD_SEGMENTS) if (r[code] !== undefined) out[code] = parseWindowMetrics(r[code], `${path}.${code}`)
  return out
}

const parseWindows: Parser<BdWindows> = (raw, path) => {
  const r = rec(raw, path)
  const keys = ['yesterday', 'previousDay', 'previousWeekSameDay', 'd7', 'd14', 'd30', 'recent7', 'previous7', 'earlier16', 'trend30'] as const
  requireKeys(r, [...keys, 'adAttributionNote'], path)
  const out = {} as Record<(typeof keys)[number], BdWindow>
  for (const key of keys) out[key] = parseWindow(r[key], `${path}.${key}`)
  return { ...out, adAttributionNote: str(r.adAttributionNote, `${path}.adAttributionNote`) }
}

const parseChanges = (raw: unknown, path: string): Record<string, BdChange> => {
  const r = rec(raw, path)
  const out: Record<string, BdChange> = {}
  for (const [key, value] of Object.entries(r)) out[key] = parseChange(value, `${path}.${key}`)
  return out
}

const parseComparison: Parser<BdComparison> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['baseline', 'changes'], path)
  return { baseline: parseWindowMetrics(r.baseline, `${path}.baseline`), changes: parseChanges(r.changes, `${path}.changes`) }
}

const parseComparisons: Parser<BdComparisons> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['previousDay', 'previousWeekSameDay'], path)
  return {
    previousDay: parseComparison(r.previousDay, `${path}.previousDay`),
    previousWeekSameDay: parseComparison(r.previousWeekSameDay, `${path}.previousWeekSameDay`),
  }
}

const TREND_POINT_DECIMALS = ['units', 'sales', 'actualSales', 'netProfit', 'adSpend', 'campaignAdSpend', 'adSales', 'clicks', 'adOrders', 'refundAmount'] as const

const parseTrendPoint: Parser<BdTrendPoint> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['date', 'segment', ...TREND_POINT_DECIMALS, 'campaignAdSpendProvenance', 'state', 'reasonCodes'], path)
  const values = {} as Record<(typeof TREND_POINT_DECIMALS)[number], string | null>
  for (const key of TREND_POINT_DECIMALS) values[key] = decOrNull(r[key], `${path}.${key}`)
  return {
    date: isoDate(r.date, `${path}.date`),
    segment: oneOf(r.segment, `${path}.segment`, BD_SEGMENTS),
    ...values,
    campaignAdSpendProvenance: str(r.campaignAdSpendProvenance, `${path}.campaignAdSpendProvenance`),
    state: oneOf(r.state, `${path}.state`, ['present', 'missing'] as const),
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
  }
}

/** Dated points inside the trend window, strictly ascending, no duplicate: a gap stays a gap (never re-ordered/merged). */
function parseTrend30(raw: unknown, path: string, window: BdWindow): BdTrendPoint[] {
  const points = arr(raw, path, parseTrendPoint)
  let previous = ''
  points.forEach((point, index) => {
    if (point.date < window.start || point.date > window.end) throw new ValidationError(`${path}[${index}].date`, `date inside ${window.start}..${window.end}`)
    if (point.date <= previous) throw new ValidationError(`${path}[${index}].date`, 'strictly ascending unique dates')
    previous = point.date
  })
  if (points.length > window.days) throw new ValidationError(path, `at most ${window.days} daily points`)
  return points
}

const parseDrill: Parser<BdDrill> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['endpoint', 'level', 'parameters'], path)
  const params = rec(r.parameters, `${path}.parameters`)
  const parameters: Record<string, string | null> = {}
  for (const [key, value] of Object.entries(params)) parameters[key] = strOrNull(value, `${path}.parameters.${key}`)
  return { endpoint: str(r.endpoint, `${path}.endpoint`), level: str(r.level, `${path}.level`), parameters }
}

export const parseShop: Parser<BdShop> = (raw, path) => {
  const r = rec(raw, path)
  const keys = ['sourceAccount', 'marketId', 'label', 'shopName', 'marketName', 'siteCode', 'countryName', 'region', 'regionState', 'currency', 'currencyReason'] as const
  requireKeys(r, keys, path)
  return {
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`),
    marketId: str(r.marketId, `${path}.marketId`),
    label: strOrNull(r.label, `${path}.label`),
    shopName: strOrNull(r.shopName, `${path}.shopName`),
    marketName: strOrNull(r.marketName, `${path}.marketName`),
    siteCode: strOrNull(r.siteCode, `${path}.siteCode`),
    countryName: strOrNull(r.countryName, `${path}.countryName`),
    region: strOrNull(r.region, `${path}.region`),
    regionState: str(r.regionState, `${path}.regionState`),
    currency: strOrNull(r.currency, `${path}.currency`),
    currencyReason: strOrNull(r.currencyReason, `${path}.currencyReason`),
  }
}

const parseAi: Parser<BdAi> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['status', 'nextVersion', 'available', 'reason', 'reservedCapabilities'], path)
  return {
    status: str(r.status, `${path}.status`),
    nextVersion: bool(r.nextVersion, `${path}.nextVersion`),
    available: bool(r.available, `${path}.available`),
    reason: str(r.reason, `${path}.reason`),
    reservedCapabilities: strArr(r.reservedCapabilities, `${path}.reservedCapabilities`),
  }
}

const parseSource: Parser<BdSource> = (raw, path) => {
  const r = rec(raw, path)
  const keys = ['sales', 'ads', 'stock', 'coverage', 'shops', 'exchangeRates'] as const
  requireKeys(r, keys, path)
  const out = {} as BdSource
  for (const key of keys) out[key] = str(r[key], `${path}.${key}`)
  return out
}

const parsePublication: Parser<BdPublication> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['salesAsOf', 'adsAsOf', 'stockAsOf', 'note'], path)
  return {
    salesAsOf: strOrNull(r.salesAsOf, `${path}.salesAsOf`),
    adsAsOf: strOrNull(r.adsAsOf, `${path}.adsAsOf`),
    stockAsOf: strOrNull(r.stockAsOf, `${path}.stockAsOf`),
    note: str(r.note, `${path}.note`),
  }
}

const ECHO_KEYS = [
  'route', 'sourceAccount', 'marketId', 'shop', 'asin', 'endDate', 'businessDate', 'displayCurrency', 'level', 'adType',
  'campaignId', 'adGroupId', 'targetFamily', 'targetId', 'page', 'pageSize',
] as const

const parseEcho: Parser<BdQueryEcho> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ECHO_KEYS, path)
  return {
    route: oneOf(r.route, `${path}.route`, ['dashboard', 'asin', 'advertising'] as const),
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`),
    marketId: str(r.marketId, `${path}.marketId`),
    shop: parseShop(r.shop, `${path}.shop`),
    asin: strOrNull(r.asin, `${path}.asin`),
    endDate: isoDate(r.endDate, `${path}.endDate`),
    businessDate: isoDate(r.businessDate, `${path}.businessDate`),
    displayCurrency: str(r.displayCurrency, `${path}.displayCurrency`),
    level: strOrNull(r.level, `${path}.level`),
    adType: strOrNull(r.adType, `${path}.adType`),
    campaignId: strOrNull(r.campaignId, `${path}.campaignId`),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    targetFamily: strOrNull(r.targetFamily, `${path}.targetFamily`),
    targetId: strOrNull(r.targetId, `${path}.targetId`),
    page: intOrNull(r.page, `${path}.page`),
    pageSize: intOrNull(r.pageSize, `${path}.pageSize`),
  }
}

function mismatch(path: string, expected: unknown, received: unknown): never {
  throw new ValidationError(path, `${String(expected)} (request identity) but received ${String(received)}`)
}

/** The common envelope plus the scope checks every scoped reply must pass. */
function parseEnvelope(r: Rec, route: BdQueryEcho['route'], expected: DiagnosticsScopeQuery | undefined): BdEnvelope {
  requireKeys(r, ['queryEcho', 'generatedAt', 'businessDate', 'endDate', 'source', 'publication', 'coverage', 'completeness', 'conversion', 'warnings', 'ai'], '$')
  const echo = parseEcho(r.queryEcho, '$.queryEcho')
  if (echo.route !== route) mismatch('$.queryEcho.route', route, echo.route)
  const endDate = isoDate(r.endDate, '$.endDate')
  const businessDate = isoDate(r.businessDate, '$.businessDate')
  if (echo.endDate !== endDate) mismatch('$.queryEcho.endDate', endDate, echo.endDate)
  if (echo.businessDate !== businessDate) mismatch('$.queryEcho.businessDate', businessDate, echo.businessDate)
  if (endDate >= businessDate) throw new ValidationError('$.endDate', 'a day before businessDate (last complete day at most)')
  if (echo.shop.sourceAccount !== echo.sourceAccount || echo.shop.marketId !== echo.marketId) {
    mismatch('$.queryEcho.shop', `${echo.sourceAccount}/${echo.marketId}`, `${echo.shop.sourceAccount}/${echo.shop.marketId}`)
  }
  if (expected !== undefined) {
    if (echo.sourceAccount !== expected.sourceAccount) mismatch('$.queryEcho.sourceAccount', expected.sourceAccount, echo.sourceAccount)
    if (echo.marketId !== expected.marketId) mismatch('$.queryEcho.marketId', expected.marketId, echo.marketId)
    if (expected.endDate !== null && echo.endDate !== expected.endDate) mismatch('$.queryEcho.endDate', expected.endDate, echo.endDate)
    if (echo.displayCurrency !== expected.displayCurrency) mismatch('$.queryEcho.displayCurrency', expected.displayCurrency, echo.displayCurrency)
  }
  const conversion = parseConversion(r.conversion, '$.conversion')
  // A conversion claim must be the requested one (or none). No money line carries a currency here, so only the claim is checked.
  enforceConversion(conversion, (expected?.displayCurrency ?? echo.displayCurrency) as DisplayCurrency, [])
  return {
    queryEcho: echo,
    generatedAt: str(r.generatedAt, '$.generatedAt'),
    businessDate,
    endDate,
    source: parseSource(r.source, '$.source'),
    publication: parsePublication(r.publication, '$.publication'),
    coverage: parseCoverage(r.coverage, '$.coverage'),
    completeness: oneOf(r.completeness, '$.completeness', BD_COMPLETENESS),
    conversion,
    warnings: strArr(r.warnings, '$.warnings'),
    ai: parseAi(r.ai, '$.ai'),
  }
}

// ---------------------------------------------------------------- profit bridge

const parseBridgeLine: Parser<BdBridgeLine> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['code', 'label', 'amount', 'kind', 'evidenceState', 'change', 'caveat'], path)
  return {
    code: str(r.code, `${path}.code`),
    label: str(r.label, `${path}.label`),
    amount: decOrNull(r.amount, `${path}.amount`),
    kind: str(r.kind, `${path}.kind`),
    evidenceState: oneOf(r.evidenceState, `${path}.evidenceState`, BD_EVIDENCE),
    change: parseChange(r.change, `${path}.change`),
    caveat: strOrNull(r.caveat, `${path}.caveat`),
  }
}

const parseBridge: Parser<BdProfitBridge> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['current', 'baseline', 'convention', 'lines', 'unitEconomics', 'scenario', 'unallocatedResidual'], path)
  const c = rec(r.convention, `${path}.convention`)
  requireKeys(c, ['state', 'netProfitIncludesAdSpend', 'basis', 'caveat'], `${path}.convention`)
  const u = rec(r.unitEconomics, `${path}.unitEconomics`)
  const up = `${path}.unitEconomics`
  requireKeys(u, ['units', 'realizedSalesPerUnit', 'netProfitPerUnit', 'adSpendPerUnit', 'volumeEffect', 'unitEconomicsEffect', 'reconciled', 'interpretation', 'caveat'], up)
  const s = rec(r.scenario, `${path}.scenario`)
  const sp = `${path}.scenario`
  requireKeys(s, ['code', 'adSpendDelta', 'profitChangeBeforeAdMovement', 'profitChangeAfterAdMovement', 'assumption', 'caveat'], sp)
  const x = rec(r.unallocatedResidual, `${path}.unallocatedResidual`)
  const xp = `${path}.unallocatedResidual`
  requireKeys(x, ['label', 'formula', 'amount', 'alternativeFormula', 'alternativeAmount', 'evidenceState', 'deductionClaimed', 'reason', 'caveat', 'reasonCodes'], xp)
  return {
    current: parseWindow(r.current, `${path}.current`),
    baseline: parseWindow(r.baseline, `${path}.baseline`),
    convention: {
      state: str(c.state, `${path}.convention.state`),
      netProfitIncludesAdSpend: boolOrNull(c.netProfitIncludesAdSpend, `${path}.convention.netProfitIncludesAdSpend`),
      basis: str(c.basis, `${path}.convention.basis`),
      caveat: str(c.caveat, `${path}.convention.caveat`),
    },
    lines: arr(r.lines, `${path}.lines`, parseBridgeLine),
    unitEconomics: {
      units: parseChange(u.units, `${up}.units`),
      realizedSalesPerUnit: parseChange(u.realizedSalesPerUnit, `${up}.realizedSalesPerUnit`),
      netProfitPerUnit: parseChange(u.netProfitPerUnit, `${up}.netProfitPerUnit`),
      adSpendPerUnit: parseChange(u.adSpendPerUnit, `${up}.adSpendPerUnit`),
      volumeEffect: decOrNull(u.volumeEffect, `${up}.volumeEffect`),
      unitEconomicsEffect: decOrNull(u.unitEconomicsEffect, `${up}.unitEconomicsEffect`),
      reconciled: bool(u.reconciled, `${up}.reconciled`),
      interpretation: str(u.interpretation, `${up}.interpretation`),
      caveat: str(u.caveat, `${up}.caveat`),
    },
    scenario: {
      // Text fields stay required strings (the backend keeps them); only the legacy monetary fields may be null (unknown, never invented).
      code: str(s.code, `${sp}.code`),
      adSpendDelta: decOrNull(s.adSpendDelta, `${sp}.adSpendDelta`),
      profitChangeBeforeAdMovement: decOrNull(s.profitChangeBeforeAdMovement, `${sp}.profitChangeBeforeAdMovement`),
      profitChangeAfterAdMovement: decOrNull(s.profitChangeAfterAdMovement, `${sp}.profitChangeAfterAdMovement`),
      assumption: str(s.assumption, `${sp}.assumption`),
      caveat: str(s.caveat, `${sp}.caveat`),
    },
    unallocatedResidual: {
      label: str(x.label, `${xp}.label`),
      formula: str(x.formula, `${xp}.formula`),
      amount: decOrNull(x.amount, `${xp}.amount`),
      alternativeFormula: str(x.alternativeFormula, `${xp}.alternativeFormula`),
      alternativeAmount: decOrNull(x.alternativeAmount, `${xp}.alternativeAmount`),
      evidenceState: oneOf(x.evidenceState, `${xp}.evidenceState`, BD_EVIDENCE),
      deductionClaimed: bool(x.deductionClaimed, `${xp}.deductionClaimed`),
      reason: str(x.reason, `${xp}.reason`),
      caveat: str(x.caveat, `${xp}.caveat`),
      reasonCodes: strArr(x.reasonCodes, `${xp}.reasonCodes`),
    },
  }
}

// ---------------------------------------------------------------- options

/**
 * Options reply. Every shop is an exact sourceAccount+marketId identity (unique); the default end date is the last
 * complete Asia/Shanghai day; currency modes are a subset of the known display currencies.
 */
export function parseDiagnosticsOptions(raw: unknown): DiagnosticsOptions {
  const r = rec(raw, '$')
  requireKeys(r, ['businessDate', 'timeZone', 'defaultEndDate', 'lastCompleteDay', 'endDateRule', 'selectionPolicy', 'ai', 'currencies', 'shops', 'shopCount', 'generatedAt', 'source', 'warnings'], '$')
  const businessDate = isoDate(r.businessDate, '$.businessDate')
  const defaultEndDate = isoDate(r.defaultEndDate, '$.defaultEndDate')
  const lastCompleteDay = isoDate(r.lastCompleteDay, '$.lastCompleteDay')
  if (defaultEndDate > lastCompleteDay) throw new ValidationError('$.defaultEndDate', 'not after lastCompleteDay')
  if (lastCompleteDay >= businessDate) throw new ValidationError('$.lastCompleteDay', 'before businessDate')
  const policy = rec(r.selectionPolicy, '$.selectionPolicy')
  requireKeys(policy, ['mode', 'multiSelect', 'mixedScopeSum', 'note'], '$.selectionPolicy')
  const cur = rec(r.currencies, '$.currencies')
  requireKeys(cur, ['state', 'modes', 'default', 'rateAsOf', 'rateSource', 'unavailableReason'], '$.currencies')
  const modes = arr(cur.modes, '$.currencies.modes', (value, path) => oneOf(value, path, DISPLAY_CURRENCIES))
  const fallback = oneOf(cur.default, '$.currencies.default', DISPLAY_CURRENCIES)
  if (!modes.includes(fallback)) throw new ValidationError('$.currencies.default', 'one of currencies.modes')
  const shops = arr(r.shops, '$.shops', parseShop)
  const seen = new Set<string>()
  shops.forEach((shop, index) => {
    const key = JSON.stringify([shop.sourceAccount, shop.marketId])
    if (seen.has(key)) throw new ValidationError(`$.shops[${index}]`, 'a unique sourceAccount+marketId identity')
    seen.add(key)
  })
  const shopCount = nonNegativeInt(r.shopCount, '$.shopCount')
  if (shopCount !== shops.length) throw new ValidationError('$.shopCount', `shops.length (${shops.length})`)
  return {
    businessDate,
    timeZone: str(r.timeZone, '$.timeZone'),
    defaultEndDate,
    lastCompleteDay,
    endDateRule: str(r.endDateRule, '$.endDateRule'),
    selectionPolicy: {
      mode: str(policy.mode, '$.selectionPolicy.mode'),
      multiSelect: bool(policy.multiSelect, '$.selectionPolicy.multiSelect'),
      mixedScopeSum: bool(policy.mixedScopeSum, '$.selectionPolicy.mixedScopeSum'),
      note: str(policy.note, '$.selectionPolicy.note'),
    },
    ai: parseAi(r.ai, '$.ai'),
    currencies: {
      state: oneOf(cur.state, '$.currencies.state', ['available', 'unavailable'] as const),
      modes,
      default: fallback,
      rateAsOf: strOrNull(cur.rateAsOf, '$.currencies.rateAsOf'),
      rateSource: strOrNull(cur.rateSource, '$.currencies.rateSource'),
      unavailableReason: strOrNull(cur.unavailableReason, '$.currencies.unavailableReason'),
    },
    shops,
    shopCount,
    generatedAt: str(r.generatedAt, '$.generatedAt'),
    source: parseSource(r.source, '$.source'),
    warnings: strArr(r.warnings, '$.warnings'),
  }
}

// ---------------------------------------------------------------- dashboard

const parseIssueGroup: Parser<BdIssueGroup> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['code', 'group', 'severity', 'title', 'asinCount', 'evidenceState', 'caveat'], path)
  return {
    code: str(r.code, `${path}.code`),
    group: str(r.group, `${path}.group`),
    severity: oneOf(r.severity, `${path}.severity`, BD_SEVERITIES),
    title: str(r.title, `${path}.title`),
    asinCount: nonNegativeInt(r.asinCount, `${path}.asinCount`),
    evidenceState: oneOf(r.evidenceState, `${path}.evidenceState`, BD_EVIDENCE),
    caveat: strOrNull(r.caveat, `${path}.caveat`),
  }
}

const RISK_KEYS = [
  'asin', 'title', 'imageUrl', 'severity', 'score', 'findingCodes', 'assessed', 'evidenceState', 'netProfit7', 'netMargin7',
  'units7', 'sales7', 'available', 'sellableDays', 'sellableDaysState', 'clicks7', 'adSpend7', 'reasonCodes', 'drill',
] as const

const parseRisk: Parser<BdRiskCandidate> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, RISK_KEYS, path)
  const asin = str(r.asin, `${path}.asin`)
  if (asin.trim() === '') throw new ValidationError(`${path}.asin`, 'non-empty ASIN')
  return {
    asin,
    title: strOrNull(r.title, `${path}.title`),
    imageUrl: strOrNull(r.imageUrl, `${path}.imageUrl`),
    severity: oneOf(r.severity, `${path}.severity`, BD_SEVERITIES),
    score: int(r.score, `${path}.score`),
    findingCodes: strArr(r.findingCodes, `${path}.findingCodes`),
    assessed: bool(r.assessed, `${path}.assessed`),
    evidenceState: oneOf(r.evidenceState, `${path}.evidenceState`, BD_EVIDENCE),
    netProfit7: decOrNull(r.netProfit7, `${path}.netProfit7`),
    netMargin7: ratio(r.netMargin7, `${path}.netMargin7`),
    units7: decOrNull(r.units7, `${path}.units7`),
    sales7: decOrNull(r.sales7, `${path}.sales7`),
    available: decOrNull(r.available, `${path}.available`),
    sellableDays: decOrNull(r.sellableDays, `${path}.sellableDays`),
    sellableDaysState: oneOf(r.sellableDaysState, `${path}.sellableDaysState`, BD_SELLABLE_STATES),
    clicks7: decOrNull(r.clicks7, `${path}.clicks7`),
    adSpend7: decOrNull(r.adSpend7, `${path}.adSpend7`),
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
    drill: parseDrill(r.drill, `${path}.drill`),
  }
}

/**
 * Dashboard reply of one exact shop. `expected` (optional) is the request; when given, the echo must match its shop,
 * explicit end date and display currency.
 */
export function parseDiagnosticsDashboard(raw: unknown, expected?: DiagnosticsScopeQuery): DiagnosticsDashboard {
  const r = rec(raw, '$')
  requireKeys(r, ['windows', 'yesterday', 'comparisons', 'trend30', 'adContext', 'profitBridge', 'summary', 'risks'], '$')
  const envelope = parseEnvelope(r, 'dashboard', expected)
  if (envelope.queryEcho.asin !== null || envelope.queryEcho.level !== null) throw new ValidationError('$.queryEcho', 'no asin/level on the dashboard route')
  const windows = parseWindows(r.windows, '$.windows')
  if (windows.yesterday.end !== envelope.endDate) mismatch('$.windows.yesterday.end', envelope.endDate, windows.yesterday.end)
  const ad = rec(r.adContext, '$.adContext')
  requireKeys(ad, ['campaignGrain', 'asinGrain', 'note'], '$.adContext')
  const summary = rec(r.summary, '$.summary')
  requireKeys(summary, ['issueGroups', 'assessedAsins', 'unassessableAsins', 'spendCaveat', 'reasonCodes'], '$.summary')
  const risks = rec(r.risks, '$.risks')
  requireKeys(risks, ['top', 'totalAssessed', 'totalUnassessable', 'truncated', 'rankingNote'], '$.risks')
  const top = arr(risks.top, '$.risks.top', parseRisk)
  if (top.length > BD_TOP_RISK_MAX) throw new ValidationError('$.risks.top', `at most ${BD_TOP_RISK_MAX} entries`)
  const asins = new Set<string>()
  top.forEach((risk, index) => {
    if (asins.has(risk.asin)) throw new ValidationError(`$.risks.top[${index}].asin`, 'unique ASIN')
    asins.add(risk.asin)
  })
  const totalAssessed = nonNegativeInt(risks.totalAssessed, '$.risks.totalAssessed')
  if (top.length > totalAssessed) throw new ValidationError('$.risks.totalAssessed', 'at least risks.top.length')
  return {
    ...envelope,
    windows,
    yesterday: parseWindowMetrics(r.yesterday, '$.yesterday'),
    comparisons: parseComparisons(r.comparisons, '$.comparisons'),
    trend30: parseTrend30(r.trend30, '$.trend30', windows.trend30),
    adContext: {
      campaignGrain: nullableObj(ad.campaignGrain, '$.adContext.campaignGrain', parseWindowMetrics),
      asinGrain: nullableObj(ad.asinGrain, '$.adContext.asinGrain', parseWindowMetrics),
      note: str(ad.note, '$.adContext.note'),
    },
    profitBridge: parseBridge(r.profitBridge, '$.profitBridge'),
    summary: {
      issueGroups: arr(summary.issueGroups, '$.summary.issueGroups', parseIssueGroup),
      assessedAsins: nonNegativeInt(summary.assessedAsins, '$.summary.assessedAsins'),
      unassessableAsins: nonNegativeInt(summary.unassessableAsins, '$.summary.unassessableAsins'),
      spendCaveat: str(summary.spendCaveat, '$.summary.spendCaveat'),
      reasonCodes: strArr(summary.reasonCodes, '$.summary.reasonCodes'),
    },
    risks: {
      top,
      totalAssessed,
      totalUnassessable: nonNegativeInt(risks.totalUnassessable, '$.risks.totalUnassessable'),
      truncated: bool(risks.truncated, '$.risks.truncated'),
      rankingNote: str(risks.rankingNote, '$.risks.rankingNote'),
    },
  }
}

// ---------------------------------------------------------------- ASIN detail

const parseOperand: Parser<BdOperand> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['name', 'label', 'value', 'unit'], path)
  return {
    name: str(r.name, `${path}.name`),
    label: str(r.label, `${path}.label`),
    value: decOrNull(r.value, `${path}.value`),
    unit: oneOf(r.unit, `${path}.unit`, BD_OPERAND_UNITS),
  }
}

const parseFinding: Parser<BdFinding> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['code', 'group', 'severity', 'evidenceState', 'title', 'detail', 'window', 'operands', 'threshold', 'caveat', 'action', 'drill', 'reasonCodes'], path)
  const action = nullableObj(r.action, `${path}.action`, (value, p) => {
    const a = rec(value, p)
    requireKeys(a, ['code', 'label'], p)
    return { code: str(a.code, `${p}.code`), label: str(a.label, `${p}.label`) }
  })
  return {
    code: str(r.code, `${path}.code`),
    group: str(r.group, `${path}.group`),
    severity: oneOf(r.severity, `${path}.severity`, BD_SEVERITIES),
    evidenceState: oneOf(r.evidenceState, `${path}.evidenceState`, BD_EVIDENCE),
    title: str(r.title, `${path}.title`),
    detail: str(r.detail, `${path}.detail`),
    window: parseWindow(r.window, `${path}.window`),
    operands: arr(r.operands, `${path}.operands`, parseOperand),
    threshold: strOrNull(r.threshold, `${path}.threshold`),
    caveat: strOrNull(r.caveat, `${path}.caveat`),
    action,
    drill: nullableObj(r.drill, `${path}.drill`, parseDrill),
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
  }
}

const parseAssociation: Parser<BdAssociation> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['status', 'asinCount', 'asins', 'caveat'], path)
  const asins = strArr(r.asins, `${path}.asins`)
  const asinCount = nonNegativeInt(r.asinCount, `${path}.asinCount`)
  if (asinCount !== asins.length) throw new ValidationError(`${path}.asinCount`, `asins.length (${asins.length})`)
  return { status: oneOf(r.status, `${path}.status`, BD_ASSOCIATION), asinCount, asins, caveat: strOrNull(r.caveat, `${path}.caveat`) }
}

const parseTrendSegment: Parser<BdTrendSegment> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['code', 'window', 'metrics', 'comparable', 'poorState', 'reasonCodes'], path)
  return {
    code: oneOf(r.code, `${path}.code`, BD_SEGMENTS),
    window: parseWindow(r.window, `${path}.window`),
    metrics: parseMetrics(r.metrics, `${path}.metrics`),
    comparable: bool(r.comparable, `${path}.comparable`),
    poorState: str(r.poorState, `${path}.poorState`),
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
  }
}

const parseTrend: Parser<BdTrend> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['classification', 'evidenceState', 'segments', 'ratioChanges', 'reasonCodes', 'caveat'], path)
  return {
    classification: oneOf(r.classification, `${path}.classification`, BD_TREND_CLASSES),
    evidenceState: oneOf(r.evidenceState, `${path}.evidenceState`, BD_EVIDENCE),
    segments: arr(r.segments, `${path}.segments`, parseTrendSegment),
    ratioChanges: parseChanges(r.ratioChanges, `${path}.ratioChanges`),
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
    caveat: str(r.caveat, `${path}.caveat`),
  }
}

const parseCampaignRoot: Parser<BdCampaignRoot> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['campaignId', 'adType', 'campaignName', 'currency', 'association', 'groups', 'spend7', 'clicks7', 'adOrders7', 'coverage', 'caveat', 'drill'], path)
  const campaignId = str(r.campaignId, `${path}.campaignId`)
  const drill = parseDrill(r.drill, `${path}.drill`)
  const drillCampaign = idText(drill.parameters.campaignId)
  if (drillCampaign !== null && drillCampaign !== campaignId) mismatch(`${path}.drill.parameters.campaignId`, campaignId, drillCampaign)
  return {
    campaignId,
    adType: str(r.adType, `${path}.adType`),
    campaignName: strOrNull(r.campaignName, `${path}.campaignName`),
    currency: strOrNull(r.currency, `${path}.currency`),
    association: parseAssociation(r.association, `${path}.association`),
    groups: intOrNull(r.groups, `${path}.groups`),
    spend7: decOrNull(r.spend7, `${path}.spend7`),
    clicks7: decOrNull(r.clicks7, `${path}.clicks7`),
    adOrders7: decOrNull(r.adOrders7, `${path}.adOrders7`),
    impressions7: decOrNull(r.impressions7 ?? null, `${path}.impressions7`),
    ctr7: ratio(r.ctr7 ?? null, `${path}.ctr7`),
    cvr7: ratio(r.cvr7 ?? null, `${path}.cvr7`),
    coverage: parseCoverage(r.coverage, `${path}.coverage`),
    caveat: str(r.caveat, `${path}.caveat`),
    drill,
  }
}

const parseAgingBucket: Parser<BdAgingBucket> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['key', 'minDays', 'maxDays', 'quantity', 'ratio'], path)
  const minDays = nonNegativeInt(r.minDays, `${path}.minDays`)
  const maxDays = r.maxDays === null ? null : nonNegativeInt(r.maxDays, `${path}.maxDays`)
  if (maxDays !== null && maxDays < minDays) throw new ValidationError(`${path}.maxDays`, 'at least minDays (or null for an open bucket)')
  const quantity = decOrNull(r.quantity, `${path}.quantity`)
  if (quantity !== null && quantity.startsWith('-')) throw new ValidationError(`${path}.quantity`, 'non-negative quantity or null')
  const share = ratio(r.ratio, `${path}.ratio`)
  if (share !== null && share < 0) throw new ValidationError(`${path}.ratio`, 'non-negative ratio or null')
  return { key: oneOf(r.key, `${path}.key`, BD_AGING_KEYS), minDays, maxDays, quantity, ratio: share }
}

/** Aging block: bucket keys are unique; missing buckets/values stay missing (the client never fills or normalises them). */
const parseAging: Parser<BdStockAging> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['state', 'denominator', 'bucketTotal', 'balanceDifference', 'buckets', 'reasonCodes'], path)
  const buckets = arr(r.buckets, `${path}.buckets`, parseAgingBucket)
  const seen = new Set<string>()
  buckets.forEach((bucket, index) => {
    if (seen.has(bucket.key)) throw new ValidationError(`${path}.buckets[${index}].key`, 'unique bucket key')
    seen.add(bucket.key)
  })
  return {
    state: oneOf(r.state, `${path}.state`, BD_AGING_STATES),
    denominator: decOrNull(r.denominator, `${path}.denominator`),
    bucketTotal: decOrNull(r.bucketTotal, `${path}.bucketTotal`),
    balanceDifference: decOrNull(r.balanceDifference, `${path}.balanceDifference`),
    buckets,
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
  }
}

const PROFIT_CHANGE_KEYS = ['netProfit', 'profitBeforeAds', 'adSpend', 'realizedSalesPerUnit', 'refundAmount'] as const

/**
 * profitDiagnosis (recent7 vs previous7). Strict when present; `windows` and the reply end date bind it to the exact windows
 * of the reply. Absent/null is handled by the caller (the diagnosis is then unavailable, never invented).
 */
const parseProfitDiagnosis = (raw: unknown, path: string, endDate: string): BdProfitDiagnosis => {
  const r = rec(raw, path)
  requireKeys(r, ['window', 'baselineWindow', 'classification', 'evidenceState', 'netProfit', 'adSpend', 'profitBeforeAds', 'adSpendShare', 'netProfitPerUnit', 'profitBeforeAdsPerUnit', 'changes', 'reasonCodes'], path)
  const window = parseWindow(r.window, `${path}.window`)
  const baselineWindow = parseWindow(r.baselineWindow, `${path}.baselineWindow`)
  if (window.end !== endDate) mismatch(`${path}.window.end`, endDate, window.end)
  if (window.days !== 7 || baselineWindow.days !== 7) throw new ValidationError(`${path}.window`, 'two 7-day windows (recent7 / previous7)')
  if (baselineWindow.end >= window.start) throw new ValidationError(`${path}.baselineWindow`, 'a window before the current window')
  const changesRaw = rec(r.changes, `${path}.changes`)
  requireKeys(changesRaw, PROFIT_CHANGE_KEYS, `${path}.changes`)
  const changes = {} as BdProfitDiagnosis['changes']
  for (const key of PROFIT_CHANGE_KEYS) changes[key] = parseChange(changesRaw[key], `${path}.changes.${key}`)
  return {
    window,
    baselineWindow,
    classification: oneOf(r.classification, `${path}.classification`, BD_PROFIT_CLASSES),
    evidenceState: oneOf(r.evidenceState, `${path}.evidenceState`, BD_EVIDENCE),
    netProfit: decOrNull(r.netProfit, `${path}.netProfit`),
    adSpend: decOrNull(r.adSpend, `${path}.adSpend`),
    profitBeforeAds: decOrNull(r.profitBeforeAds, `${path}.profitBeforeAds`),
    adSpendShare: ratio(r.adSpendShare, `${path}.adSpendShare`),
    netProfitPerUnit: ratio(r.netProfitPerUnit, `${path}.netProfitPerUnit`),
    profitBeforeAdsPerUnit: ratio(r.profitBeforeAdsPerUnit, `${path}.profitBeforeAdsPerUnit`),
    changes,
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
  }
}

const STOCK_DECIMALS = ['available', 'dailyUnits3', 'dailyUnits7', 'dailyUnits14', 'weightedDailyUnits', 'sellableDays', 'units7', 'units14', 'units30'] as const

export const parseStock: Parser<BdStock> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, [
    'region', 'regionState', 'availableState', 'asOf', 'asOfKind', ...STOCK_DECIMALS, 'sellableDaysState', 'lowStock', 'slowStock',
    'noSalesWithStock', 'denominatorMarkets', 'denominatorState', 'definition', 'caveat', 'reasonCodes', 'linkedAnomaly',
  ], path)
  const values = {} as Record<(typeof STOCK_DECIMALS)[number], string | null>
  for (const key of STOCK_DECIMALS) values[key] = decOrNull(r[key], `${path}.${key}`)
  const link = rec(r.linkedAnomaly, `${path}.linkedAnomaly`)
  requireKeys(link, ['endpoint', 'section', 'parameters', 'reason'], `${path}.linkedAnomaly`)
  const params = rec(link.parameters, `${path}.linkedAnomaly.parameters`)
  const parameters: Record<string, string | null> = {}
  for (const [key, value] of Object.entries(params)) parameters[key] = strOrNull(value, `${path}.linkedAnomaly.parameters.${key}`)
  return {
    ...values,
    // Staggered older payloads omit these: absent stays unknown (null / no aging block), never 0. A present value is validated strictly.
    inbound: decOrNull(r.inbound, `${path}.inbound`),
    reserved: decOrNull(r.reserved, `${path}.reserved`),
    aging: r.aging === undefined || r.aging === null ? null : parseAging(r.aging, `${path}.aging`),
    region: strOrNull(r.region, `${path}.region`),
    regionState: str(r.regionState, `${path}.regionState`),
    availableState: str(r.availableState, `${path}.availableState`),
    asOf: strOrNull(r.asOf, `${path}.asOf`),
    asOfKind: str(r.asOfKind, `${path}.asOfKind`),
    sellableDaysState: oneOf(r.sellableDaysState, `${path}.sellableDaysState`, BD_SELLABLE_STATES),
    lowStock: boolOrNull(r.lowStock, `${path}.lowStock`),
    slowStock: boolOrNull(r.slowStock, `${path}.slowStock`),
    noSalesWithStock: boolOrNull(r.noSalesWithStock, `${path}.noSalesWithStock`),
    denominatorMarkets: strArr(r.denominatorMarkets, `${path}.denominatorMarkets`),
    denominatorState: str(r.denominatorState, `${path}.denominatorState`),
    definition: str(r.definition, `${path}.definition`),
    caveat: str(r.caveat, `${path}.caveat`),
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
    linkedAnomaly: {
      endpoint: str(link.endpoint, `${path}.linkedAnomaly.endpoint`),
      section: str(link.section, `${path}.linkedAnomaly.section`),
      parameters,
      reason: str(link.reason, `${path}.linkedAnomaly.reason`),
    },
  }
}

/** ASIN detail reply. With `expected`, the echoed and identified ASIN must be the requested (normalised) ASIN. */
export function parseDiagnosticsAsin(raw: unknown, expected?: DiagnosticsAsinQuery): DiagnosticsAsin {
  const r = rec(raw, '$')
  requireKeys(r, ['identity', 'windows', 'trend30', 'performance', 'findings', 'profitBridge', 'stock', 'advertising'], '$')
  const envelope = parseEnvelope(r, 'asin', expected)
  const echoAsin = envelope.queryEcho.asin
  if (echoAsin === null) throw new ValidationError('$.queryEcho.asin', 'the requested ASIN')
  if (expected !== undefined && echoAsin !== normalizeAsin(expected.asin)) mismatch('$.queryEcho.asin', normalizeAsin(expected.asin), echoAsin)
  const id = rec(r.identity, '$.identity')
  requireKeys(id, ['sourceAccount', 'marketId', 'asin', 'title', 'imageUrl', 'imageState', 'region', 'regionState', 'shop'], '$.identity')
  const identity = {
    sourceAccount: str(id.sourceAccount, '$.identity.sourceAccount'),
    marketId: str(id.marketId, '$.identity.marketId'),
    asin: str(id.asin, '$.identity.asin'),
    title: strOrNull(id.title, '$.identity.title'),
    imageUrl: strOrNull(id.imageUrl, '$.identity.imageUrl'),
    imageState: str(id.imageState, '$.identity.imageState'),
    region: strOrNull(id.region, '$.identity.region'),
    regionState: str(id.regionState, '$.identity.regionState'),
    shop: parseShop(id.shop, '$.identity.shop'),
  }
  if (identity.asin !== echoAsin) mismatch('$.identity.asin', echoAsin, identity.asin)
  if (identity.sourceAccount !== envelope.queryEcho.sourceAccount || identity.marketId !== envelope.queryEcho.marketId) {
    mismatch('$.identity', `${envelope.queryEcho.sourceAccount}/${envelope.queryEcho.marketId}`, `${identity.sourceAccount}/${identity.marketId}`)
  }
  const windows = parseWindows(r.windows, '$.windows')
  const perf = rec(r.performance, '$.performance')
  requireKeys(perf, ['d7', 'd14', 'd30', 'segments', 'comparisons'], '$.performance')
  const ad = rec(r.advertising, '$.advertising')
  requireKeys(ad, ['asinGrain', 'segments', 'trend', 'campaignRoots', 'provenance', 'caveat'], '$.advertising')
  return {
    ...envelope,
    identity,
    windows,
    trend30: parseTrend30(r.trend30, '$.trend30', windows.trend30),
    performance: {
      d7: parseWindowMetrics(perf.d7, '$.performance.d7'),
      d14: parseWindowMetrics(perf.d14, '$.performance.d14'),
      d30: parseWindowMetrics(perf.d30, '$.performance.d30'),
      segments: parseSegments(perf.segments, '$.performance.segments'),
      comparisons: parseComparisons(perf.comparisons, '$.performance.comparisons'),
    },
    findings: arr(r.findings, '$.findings', parseFinding),
    profitDiagnosis: r.profitDiagnosis === undefined || r.profitDiagnosis === null ? null : parseProfitDiagnosis(r.profitDiagnosis, '$.profitDiagnosis', envelope.endDate),
    profitBridge: parseBridge(r.profitBridge, '$.profitBridge'),
    stock: parseStock(r.stock, '$.stock'),
    advertising: {
      asinGrain: nullableObj(ad.asinGrain, '$.advertising.asinGrain', parseWindowMetrics),
      segments: parseSegments(ad.segments, '$.advertising.segments'),
      trend: parseTrend(ad.trend, '$.advertising.trend'),
      campaignRoots: arr(ad.campaignRoots, '$.advertising.campaignRoots', parseCampaignRoot),
      provenance: str(ad.provenance, '$.advertising.provenance'),
      caveat: str(ad.caveat, '$.advertising.caveat'),
    },
  }
}

// ---------------------------------------------------------------- advertising drill

const AD_IDENTITY_KEYS = [
  'level', 'key', 'sourceAccount', 'marketId', 'adType', 'campaignId', 'adGroupId', 'targetFamily', 'targetId', 'keywordId',
  'searchTerm', 'normalizedSearchTerm', 'reportKind', 'currency',
] as const

const parseAdIdentity: Parser<BdAdIdentity> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, AD_IDENTITY_KEYS, path)
  const out = {} as BdAdIdentity
  for (const key of AD_IDENTITY_KEYS) {
    if (key === 'level' || key === 'key' || key === 'sourceAccount' || key === 'marketId' || key === 'adType') out[key] = str(r[key], `${path}.${key}`)
    else out[key] = strOrNull(r[key], `${path}.${key}`)
  }
  if (out.key === '') throw new ValidationError(`${path}.key`, 'non-empty opaque key')
  if (out.targetFamily !== null && !(BD_FAMILIES as readonly string[]).includes(out.targetFamily)) {
    throw new ValidationError(`${path}.targetFamily`, `null or one of ${BD_FAMILIES.join('|')}`)
  }
  // keyword_id and target_id are two namespaces: an identity never carries the id of the other family.
  if (out.targetFamily === 'keyword' && out.targetId !== null) throw new ValidationError(`${path}.targetId`, 'null for the keyword family (keywordId carries the id)')
  if (out.targetFamily === 'productTarget' && out.keywordId !== null) throw new ValidationError(`${path}.keywordId`, 'null for the productTarget family (targetId carries the id)')
  return out
}

const parseAdLabels: Parser<BdAdLabels> = (raw, path) => {
  const r = rec(raw, path)
  const keys = ['campaignName', 'adGroupName', 'targetText', 'matchType', 'targetingType', 'origin', 'searchTerm'] as const
  requireKeys(r, keys, path)
  const out = {} as BdAdLabels
  for (const key of keys) out[key] = strOrNull(r[key], `${path}.${key}`)
  return out
}

const PARENT_LEVEL: Record<BdLevel, string> = { campaign: 'shop', adGroup: 'campaign', target: 'adGroup', searchTerm: 'target' }

/** The id of a target identity in its own namespace (keyword_id for keywords, target_id for product targets). */
export function familyTargetId(identity: Pick<BdAdIdentity, 'targetFamily' | 'targetId' | 'keywordId'>): string | null {
  if (identity.targetFamily === 'keyword') return identity.keywordId
  if (identity.targetFamily === 'productTarget') return identity.targetId
  return null
}

/**
 * One drill level. With `expected`, the echo must carry the same level/parents/family/page, every child must belong to
 * the requested shop and parent identity, and child keys must be unique (same-named identities are never merged).
 */
export function parseDiagnosticsAdvertising(raw: unknown, expected?: DiagnosticsAdQuery): DiagnosticsAdvertising {
  const r = rec(raw, '$')
  requireKeys(r, ['parent', 'children', 'page', 'pageSize', 'total', 'count', 'totals'], '$')
  const envelope = parseEnvelope(r, 'advertising', expected)
  const echo = envelope.queryEcho
  const level = oneOf(echo.level, '$.queryEcho.level', BD_LEVELS)
  if (echo.asin === null) throw new ValidationError('$.queryEcho.asin', 'the requested ASIN')
  if (expected !== undefined) {
    if (echo.asin !== normalizeAsin(expected.asin)) mismatch('$.queryEcho.asin', normalizeAsin(expected.asin), echo.asin)
    if (level !== expected.level) mismatch('$.queryEcho.level', expected.level, level)
    if (echo.adType !== expected.adType) mismatch('$.queryEcho.adType', expected.adType, echo.adType)
    const deep = level !== 'campaign'
    const deeper = level === 'target' || level === 'searchTerm'
    if (deep && idText(echo.campaignId) !== idText(expected.campaignId)) mismatch('$.queryEcho.campaignId', expected.campaignId, echo.campaignId)
    if (deeper && idText(echo.adGroupId) !== idText(expected.adGroupId)) mismatch('$.queryEcho.adGroupId', expected.adGroupId, echo.adGroupId)
    if (deeper && echo.targetFamily !== expected.targetFamily) mismatch('$.queryEcho.targetFamily', expected.targetFamily, echo.targetFamily)
    if (deeper && idText(echo.targetId) !== idText(expected.targetId)) mismatch('$.queryEcho.targetId', expected.targetId, echo.targetId)
    if (echo.page !== expected.page) mismatch('$.queryEcho.page', expected.page, echo.page)
    if (echo.pageSize !== expected.pageSize) mismatch('$.queryEcho.pageSize', expected.pageSize, echo.pageSize)
  }

  const p = rec(r.parent, '$.parent')
  requireKeys(p, ['level', 'identity', 'labels', 'association', 'coverage', 'note'], '$.parent')
  const parent = {
    level: str(p.level, '$.parent.level'),
    identity: parseAdIdentity(p.identity, '$.parent.identity'),
    labels: parseAdLabels(p.labels, '$.parent.labels'),
    association: parseAssociation(p.association, '$.parent.association'),
    coverage: parseCoverage(p.coverage, '$.parent.coverage'),
    note: str(p.note, '$.parent.note'),
  }
  if (parent.level !== PARENT_LEVEL[level]) mismatch('$.parent.level', PARENT_LEVEL[level], parent.level)
  if (parent.identity.sourceAccount !== echo.sourceAccount || parent.identity.marketId !== echo.marketId) {
    mismatch('$.parent.identity', `${echo.sourceAccount}/${echo.marketId}`, `${parent.identity.sourceAccount}/${parent.identity.marketId}`)
  }
  if (level !== 'campaign' && idText(parent.identity.campaignId) !== idText(echo.campaignId)) mismatch('$.parent.identity.campaignId', echo.campaignId, parent.identity.campaignId)

  const children = arr(r.children, '$.children', (value, path): BdAdChild => {
    const c = rec(value, path)
    requireKeys(c, ['identity', 'labels', 'metrics', 'trend', 'association', 'coverage', 'drill'], path)
    const m = rec(c.metrics, `${path}.metrics`)
    requireKeys(m, ['d7', 'd14', 'd30', 'segments'], `${path}.metrics`)
    const child: BdAdChild = {
      identity: parseAdIdentity(c.identity, `${path}.identity`),
      labels: parseAdLabels(c.labels, `${path}.labels`),
      metrics: {
        d7: parseWindowMetrics(m.d7, `${path}.metrics.d7`),
        d14: parseWindowMetrics(m.d14, `${path}.metrics.d14`),
        d30: parseWindowMetrics(m.d30, `${path}.metrics.d30`),
        segments: parseSegments(m.segments, `${path}.metrics.segments`),
      },
      trend: parseTrend(c.trend, `${path}.trend`),
      association: parseAssociation(c.association, `${path}.association`),
      coverage: parseCoverage(c.coverage, `${path}.coverage`),
      drill: nullableObj(c.drill, `${path}.drill`, parseDrill),
    }
    const id = child.identity
    if (id.level !== level) mismatch(`${path}.identity.level`, level, id.level)
    if (id.sourceAccount !== echo.sourceAccount || id.marketId !== echo.marketId) {
      mismatch(`${path}.identity`, `${echo.sourceAccount}/${echo.marketId}`, `${id.sourceAccount}/${id.marketId}`)
    }
    if (echo.adType !== null && echo.adType !== 'all' && id.adType !== echo.adType) mismatch(`${path}.identity.adType`, echo.adType, id.adType)
    if (level !== 'campaign' && idText(id.campaignId) !== idText(echo.campaignId)) mismatch(`${path}.identity.campaignId`, echo.campaignId, id.campaignId)
    if ((level === 'target' || level === 'searchTerm') && idText(id.adGroupId) !== idText(echo.adGroupId)) mismatch(`${path}.identity.adGroupId`, echo.adGroupId, id.adGroupId)
    if (level === 'searchTerm' && echo.targetFamily !== null && echo.targetFamily !== 'all') {
      if (id.targetFamily !== echo.targetFamily) mismatch(`${path}.identity.targetFamily`, echo.targetFamily, id.targetFamily)
      if (idText(echo.targetId) !== null && familyTargetId(id) !== idText(echo.targetId)) mismatch(`${path}.identity.targetId`, echo.targetId, familyTargetId(id))
    }
    return child
  })
  const keys = new Set<string>()
  children.forEach((child, index) => {
    if (keys.has(child.identity.key)) throw new ValidationError(`$.children[${index}].identity.key`, 'unique identity key')
    keys.add(child.identity.key)
  })
  const page = int(r.page, '$.page')
  const pageSize = int(r.pageSize, '$.pageSize')
  const total = nonNegativeInt(r.total, '$.total')
  const count = nonNegativeInt(r.count, '$.count')
  if (count !== children.length) throw new ValidationError('$.count', `children.length (${children.length})`)
  if (count > pageSize) throw new ValidationError('$.count', 'at most pageSize')
  if (echo.page !== null && page !== echo.page) mismatch('$.page', echo.page, page)
  if (echo.pageSize !== null && pageSize !== echo.pageSize) mismatch('$.pageSize', echo.pageSize, pageSize)
  if (count > total) throw new ValidationError('$.total', 'at least count')
  const t = rec(r.totals, '$.totals')
  requireKeys(t, ['d7', 'd14', 'd30', 'additive', 'note'], '$.totals')
  return {
    ...envelope,
    parent,
    children,
    page,
    pageSize,
    total,
    count,
    totals: {
      d7: parseWindowMetrics(t.d7, '$.totals.d7'),
      d14: parseWindowMetrics(t.d14, '$.totals.d14'),
      d30: parseWindowMetrics(t.d30, '$.totals.d30'),
      additive: bool(t.additive, '$.totals.additive'),
      note: str(t.note, '$.totals.note'),
    },
  }
}

// ---------------------------------------------------------------- drill builders

/**
 * Next drill request of an advertising child. The child's own identity is authoritative: `adType` ALWAYS comes from
 * the returned identity (the actual row ad type; drill.parameters.adType echoes it but is not trusted over it), and an id the parameters omit is taken from the identity in its own
 * namespace. Returns null when the child has no deeper level or the identity cannot be requested exactly.
 */
export function childDrillQuery(current: DiagnosticsAdQuery, child: BdAdChild): DiagnosticsAdQuery | null {
  const drill = child.drill
  if (drill === null) return null
  const level = (BD_LEVELS as readonly string[]).includes(drill.level) ? (drill.level as BdLevel) : null
  if (level === null || level === 'campaign') return null
  const adType = (BD_AD_TYPES as readonly string[]).includes(child.identity.adType) ? (child.identity.adType as DiagnosticsAdQuery['adType']) : null
  if (adType === null) return null
  const params = drill.parameters
  const campaignId = idText(params.campaignId) ?? idText(child.identity.campaignId)
  if (campaignId === null) return null
  const next: DiagnosticsAdQuery = { ...current, level, adType, campaignId, adGroupId: null, targetFamily: 'all', targetId: null, page: 1 }
  if (level === 'target' || level === 'searchTerm') {
    const adGroupId = idText(params.adGroupId) ?? idText(child.identity.adGroupId)
    if (adGroupId === null) return null
    next.adGroupId = adGroupId
  }
  if (level === 'searchTerm') {
    const familyText = idText(params.targetFamily) ?? idText(child.identity.targetFamily)
    const family = familyText === 'keyword' || familyText === 'productTarget' ? familyText : null
    const targetId = idText(params.targetId) ?? familyTargetId(child.identity)
    // A target id is only meaningful inside its explicit family namespace.
    if (targetId !== null && family === null) return null
    next.targetFamily = family ?? 'all'
    next.targetId = targetId
  }
  return next
}

/** First drill level of one campaign root of the ASIN detail (its adType is the root's own). */
export function campaignRootQuery(scope: DiagnosticsAsinQuery, root: BdCampaignRoot, pageSize: number): DiagnosticsAdQuery | null {
  const adType = (BD_AD_TYPES as readonly string[]).includes(root.adType) ? (root.adType as DiagnosticsAdQuery['adType']) : null
  if (adType === null) return null
  return {
    ...scope, level: 'adGroup', adType, campaignId: root.campaignId, adGroupId: null, targetFamily: 'all', targetId: null, page: 1, pageSize,
  }
}

/** The campaign list (drill root) of one ASIN. */
export function campaignLevelQuery(scope: DiagnosticsAsinQuery, pageSize: number): DiagnosticsAdQuery {
  return { ...scope, level: 'campaign', adType: 'all', campaignId: null, adGroupId: null, targetFamily: 'all', targetId: null, page: 1, pageSize }
}

// ---------------------------------------------------------------- requests

function scopeParams(q: DiagnosticsScopeQuery): QueryParams {
  return { sourceAccount: q.sourceAccount, marketId: q.marketId, endDate: q.endDate, displayCurrency: q.displayCurrency }
}

export function adQueryParams(q: DiagnosticsAdQuery): QueryParams {
  const deep = q.level !== 'campaign'
  const deeper = q.level === 'target' || q.level === 'searchTerm'
  return {
    ...scopeParams(q),
    asin: normalizeAsin(q.asin),
    level: q.level,
    adType: q.adType,
    campaignId: deep ? q.campaignId : null,
    adGroupId: deeper ? q.adGroupId : null,
    targetFamily: q.level === 'searchTerm' || q.level === 'target' ? q.targetFamily : null,
    targetId: q.level === 'searchTerm' ? q.targetId : null,
    page: q.page,
    pageSize: q.pageSize,
  }
}

export function fetchDiagnosticsOptions(_params: null, signal: AbortSignal): Promise<DiagnosticsOptions> {
  return getJson(`${BASE}/options`, { signal }, parseDiagnosticsOptions)
}

export function fetchDiagnosticsDashboard(query: DiagnosticsScopeQuery, signal: AbortSignal): Promise<DiagnosticsDashboard> {
  return getJson(`${BASE}/dashboard`, { signal, query: scopeParams(query) }, (raw) => parseDiagnosticsDashboard(raw, query))
}

export function fetchDiagnosticsAsin(query: DiagnosticsAsinQuery, signal: AbortSignal): Promise<DiagnosticsAsin> {
  return getJson(`${BASE}/asin`, { signal, query: { ...scopeParams(query), asin: normalizeAsin(query.asin) } }, (raw) => parseDiagnosticsAsin(raw, query))
}

export function fetchDiagnosticsAdvertising(query: DiagnosticsAdQuery, signal: AbortSignal): Promise<DiagnosticsAdvertising> {
  return getJson(`${BASE}/advertising`, { signal, query: adQueryParams(query) }, (raw) => parseDiagnosticsAdvertising(raw, query))
}

// ---------------------------------------------------------------- errors

export type DiagnosticsErrorKind =
  | 'invalidQuery'
  | 'notFound'
  | 'unavailable'
  | 'endpointMissing'
  | 'serviceUnavailable'
  | 'network'
  | 'timeout'
  | 'invalidResponse'
  | 'server'

/**
 * The three contract errors (400 invalidQuery / 404 notFound / 409 unavailable) stay distinct from transport failures.
 * A 404 without the contract body (no title) means the route itself is not served (an older runtime).
 */
export function diagnosticsErrorKind(error: ApiError): DiagnosticsErrorKind {
  if (error.kind === 'network') return 'network'
  if (error.kind === 'timeout') return 'timeout'
  if (error.kind === 'invalid') return 'invalidResponse'
  if (error.kind === 'unavailable') return 'serviceUnavailable'
  if (error.kind === 'http') {
    if (error.status === 400) return 'invalidQuery'
    if (error.status === 404) return error.code === null && error.detail === null ? 'endpointMissing' : 'notFound'
    if (error.status === 405) return 'endpointMissing'
    if (error.status === 409) return 'unavailable'
    if (error.status === 504) return 'timeout'
  }
  return 'server'
}
