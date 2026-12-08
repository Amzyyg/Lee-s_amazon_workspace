// Overview anomalies adapter. One read-only GET with the fixed contract (docs/overview-anomalies.md); no mock or
// fallback data, no write endpoint, no polling. Every contract key is REQUIRED (nulls explicitly present): a missing
// key, a malformed decimal string, a mismatching queryEcho or a self-contradicting row is an explicit invalid-response
// error, never a silent default. Decimals stay strings; nothing here evaluates a rule or a threshold.
import { addDays, isIsoDate } from '../utils/dates'
import { getJson } from './http'
import { arr, decOrNull, int, intOrNull, oneOf, rec, str, strArr, strOrNull, ValidationError, type Parser, type Rec } from './validate'
import {
  ANOMALY_METRIC_KEYS,
  ANOMALY_REGIONS,
  ANOMALY_REGION_FILTERS,
  ANOMALY_RULES,
  ANOMALY_SECTIONS,
  type AnomalyCampaign,
  type AnomalyCampaignProduct,
  type AnomalyCoverage,
  type AnomalyDailySale,
  type AnomalyMetrics,
  type AnomalyQuality,
  type AnomalyQuery,
  type AnomalyResponse,
  type AnomalyRow,
  type AnomalyRuleCoverage,
  type AnomalyWindow,
} from '../types/anomalies'

const PATH = '/overview/anomalies'
const COMPLETENESS = ['complete', 'partial', 'unavailable'] as const
const SELLABLE_STATES = ['finite', 'infinite', 'missing'] as const

/** All contract keys must be present on the object (a present null is fine, an absent key is not). */
function requireKeys(r: Rec, keys: readonly string[], path: string): void {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(r, key)) throw new ValidationError(`${path}.${key}`, 'present (all contract keys are required)')
  }
}

function nonNegativeInt(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 0) throw new ValidationError(path, 'non-negative integer')
  return n
}

function isoDate(value: unknown, path: string): string {
  const text = str(value, path)
  if (!isIsoDate(text)) throw new ValidationError(path, 'ISO date YYYY-MM-DD')
  return text
}

const parseWindow: Parser<AnomalyWindow> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['start', 'end'], path)
  return { start: isoDate(r.start, `${path}.start`), end: isoDate(r.end, `${path}.end`) }
}

const parseQuality: Parser<AnomalyQuality> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['assessedCount', 'unassessableCount', 'reasons'], path)
  return {
    assessedCount: nonNegativeInt(r.assessedCount, `${path}.assessedCount`),
    unassessableCount: nonNegativeInt(r.unassessableCount, `${path}.unassessableCount`),
    reasons: strArr(r.reasons, `${path}.reasons`),
  }
}

/** Additive field: an old runtime does not send it, which is the same as null (never a default label or a guessed value). */
function additiveStrOrNull(r: Rec, key: string, path: string): string | null {
  return r[key] === undefined ? null : strOrNull(r[key], `${path}.${key}`)
}

const parseCampaignProduct: Parser<AnomalyCampaignProduct> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['asin'], path)
  return { asin: str(r.asin, `${path}.asin`), imageUrl: additiveStrOrNull(r, 'imageUrl', path), title: additiveStrOrNull(r, 'title', path) }
}

const parseCampaign: Parser<AnomalyCampaign> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['marketId', 'campaignId', 'adType', 'name', 'asins'], path)
  return {
    marketId: str(r.marketId, `${path}.marketId`),
    campaignId: str(r.campaignId, `${path}.campaignId`),
    adType: str(r.adType, `${path}.adType`),
    name: strOrNull(r.name, `${path}.name`),
    asins: strArr(r.asins, `${path}.asins`),
    // Additive: absent (old runtime) = no product details; the ASIN list above is always the source of what is shown.
    products: r.products === undefined || r.products === null ? [] : arr(r.products, `${path}.products`, parseCampaignProduct),
    shopName: additiveStrOrNull(r, 'shopName', path),
    siteCode: additiveStrOrNull(r, 'siteCode', path),
    siteName: additiveStrOrNull(r, 'siteName', path),
    marketName: additiveStrOrNull(r, 'marketName', path),
  }
}

const parseDailySale: Parser<AnomalyDailySale> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['date', 'units'], path)
  return { date: isoDate(r.date, `${path}.date`), units: decOrNull(r.units, `${path}.units`) }
}

const parseMetrics: Parser<AnomalyMetrics> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ANOMALY_METRIC_KEYS, path)
  const out = {} as Record<(typeof ANOMALY_METRIC_KEYS)[number], string | null>
  for (const key of ANOMALY_METRIC_KEYS) out[key] = decOrNull(r[key], `${path}.${key}`)
  return out
}

const parseCoverage: Parser<AnomalyCoverage> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['state', 'missingDates', 'reasonCodes'], path)
  return {
    state: oneOf(r.state, `${path}.state`, COMPLETENESS),
    missingDates: arr(r.missingDates, `${path}.missingDates`, isoDate),
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
  }
}

const parseRuleCoverage: Parser<AnomalyRuleCoverage> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['ruleCode', 'state', 'missingDates', 'reasonCodes'], path)
  return {
    ruleCode: str(r.ruleCode, `${path}.ruleCode`),
    state: oneOf(r.state, `${path}.state`, COMPLETENESS),
    missingDates: arr(r.missingDates, `${path}.missingDates`, isoDate),
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
  }
}

function parsePeriodDays(value: unknown, path: string): 7 | 14 | null {
  const n = intOrNull(value, path)
  if (n !== null && n !== 7 && n !== 14) throw new ValidationError(path, '7, 14 or null')
  return n
}

const ROW_KEYS = [
  'key', 'kind', 'sourceAccount', 'region', 'asin', 'title', 'imageUrl', 'campaign', 'ruleCodes', 'periodDays', 'currency',
  'available', 'weightedDailyUnits', 'sellableDays', 'sellableDaysState', 'zeroSalesDays', 'dailySales', 'metrics',
  'previousNetMargin', 'coverage',
] as const

function parseRow(raw: unknown, path: string, request: AnomalyQuery, endDate: string): AnomalyRow {
  const r = rec(raw, path)
  requireKeys(r, ROW_KEYS, path)
  const key = str(r.key, `${path}.key`)
  if (key === '') throw new ValidationError(`${path}.key`, 'non-empty string')
  const kind = oneOf(r.kind, `${path}.kind`, ['asin', 'campaign'] as const)
  const asin = strOrNull(r.asin, `${path}.asin`)
  const campaign = r.campaign === null ? null : parseCampaign(r.campaign, `${path}.campaign`)
  if ((kind === 'campaign') !== (campaign !== null)) throw new ValidationError(`${path}.campaign`, 'present exactly when kind is campaign')
  if (kind === 'asin' && asin === null) throw new ValidationError(`${path}.asin`, 'string when kind is asin')
  const periodDays = parsePeriodDays(r.periodDays, `${path}.periodDays`)
  const sellableDays = decOrNull(r.sellableDays, `${path}.sellableDays`)
  const sellableDaysState = oneOf(r.sellableDaysState, `${path}.sellableDaysState`, SELLABLE_STATES)
  // Infinity is never a number and never a decimal string: it is the explicit `infinite` state.
  if ((sellableDaysState === 'finite') !== (sellableDays !== null)) {
    throw new ValidationError(`${path}.sellableDays`, 'decimal string exactly when sellableDaysState is finite')
  }
  const zeroSalesDays = intOrNull(r.zeroSalesDays, `${path}.zeroSalesDays`)
  if (zeroSalesDays !== null && (zeroSalesDays < 0 || zeroSalesDays > 14)) throw new ValidationError(`${path}.zeroSalesDays`, 'integer 0..14 or null')
  const dailySales = arr(r.dailySales, `${path}.dailySales`, parseDailySale)

  if (request.section === 'turnover') {
    if (kind !== 'asin') throw new ValidationError(`${path}.kind`, 'asin (turnover rows are regional ASINs)')
    if (periodDays !== null) throw new ValidationError(`${path}.periodDays`, 'null for turnover')
    const expected = Array.from({ length: 7 }, (_, index) => addDays(endDate, index - 6))
    const dates = dailySales.map((entry) => entry.date)
    if (dates.length !== 7 || new Set(dates).size !== 7 || !expected.every((date) => dates.includes(date))) {
      throw new ValidationError(`${path}.dailySales`, `seven entries dated ${expected[0]}..${endDate}`)
    }
  } else {
    if (periodDays === null) throw new ValidationError(`${path}.periodDays`, '7 or 14')
    if (request.section === 'profit' && kind !== 'asin') throw new ValidationError(`${path}.kind`, 'asin (profit rows are regional ASINs)')
  }

  return {
    key,
    kind,
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`),
    region: oneOf(r.region, `${path}.region`, ANOMALY_REGIONS),
    asin,
    title: strOrNull(r.title, `${path}.title`),
    imageUrl: strOrNull(r.imageUrl, `${path}.imageUrl`),
    campaign,
    ruleCodes: strArr(r.ruleCodes, `${path}.ruleCodes`),
    periodDays,
    currency: strOrNull(r.currency, `${path}.currency`),
    available: decOrNull(r.available, `${path}.available`),
    weightedDailyUnits: decOrNull(r.weightedDailyUnits, `${path}.weightedDailyUnits`),
    sellableDays,
    sellableDaysState,
    zeroSalesDays,
    dailySales,
    metrics: parseMetrics(r.metrics, `${path}.metrics`),
    previousNetMargin: decOrNull(r.previousNetMargin, `${path}.previousNetMargin`),
    coverage: parseCoverage(r.coverage, `${path}.coverage`),
    ruleCoverage: r.ruleCoverage === undefined || r.ruleCoverage === null ? null : arr(r.ruleCoverage, `${path}.ruleCoverage`, parseRuleCoverage),
  }
}

/** The echo is the server's applied query. It must equal the request: there is no client-side substitute. */
function parseEcho(raw: unknown, path: string, request: AnomalyQuery): AnomalyQuery {
  const r = rec(raw, path)
  requireKeys(r, ['section', 'region', 'asin', 'rule', 'page', 'pageSize'], path)
  const echo: AnomalyQuery = {
    section: oneOf(r.section, `${path}.section`, ANOMALY_SECTIONS),
    region: oneOf(r.region, `${path}.region`, ANOMALY_REGION_FILTERS),
    asin: str(r.asin, `${path}.asin`),
    rule: str(r.rule, `${path}.rule`),
    page: int(r.page, `${path}.page`),
    pageSize: int(r.pageSize, `${path}.pageSize`),
  }
  for (const key of Object.keys(echo) as (keyof AnomalyQuery)[]) {
    if (echo[key] !== request[key]) throw new ValidationError(`${path}.${key}`, `${String(request[key])} (queryEcho must mirror the request)`)
  }
  return echo
}

const TOP_KEYS = ['queryEcho', 'businessDate', 'endDate', 'stockAsOf', 'windows', 'total', 'completeness', 'quality', 'warnings', 'rows'] as const

export function parseAnomalyResponse(raw: unknown, request: AnomalyQuery): AnomalyResponse {
  const r = rec(raw, '$')
  requireKeys(r, TOP_KEYS, '$')
  const queryEcho = parseEcho(r.queryEcho, '$.queryEcho', request)
  const endDate = isoDate(r.endDate, '$.endDate')
  const windowsRaw = rec(r.windows, '$.windows')
  requireKeys(windowsRaw, ['d7', 'd14'], '$.windows')
  const d7 = parseWindow(windowsRaw.d7, '$.windows.d7')
  const d14 = parseWindow(windowsRaw.d14, '$.windows.d14')
  // Fixed by the contract: d7 = endDate-6..endDate, d14 = endDate-13..endDate. A drift would mislabel every dated figure.
  if (d7.end !== endDate || d7.start !== addDays(endDate, -6)) throw new ValidationError('$.windows.d7', `${addDays(endDate, -6)}..${endDate}`)
  if (d14.end !== endDate || d14.start !== addDays(endDate, -13)) throw new ValidationError('$.windows.d14', `${addDays(endDate, -13)}..${endDate}`)
  const total = nonNegativeInt(r.total, '$.total')
  // The previous runtime has no rule index. Do not estimate it from this page or turn an absent count into zero.
  const counts = r.ruleMatchCounts === undefined ? null : rec(r.ruleMatchCounts, '$.ruleMatchCounts')
  const ruleMatchCounts = counts === null ? null : Object.fromEntries(['all', ...ANOMALY_RULES[queryEcho.section]].map(
    (code) => [code, nonNegativeInt(counts[code], `$.ruleMatchCounts.${code}`)],
  ))
  const rows = arr(r.rows, '$.rows', (entry, path) => parseRow(entry, path, request, endDate))
  if (rows.length > total) throw new ValidationError('$.total', 'at least the number of returned rows')
  if (rows.length > request.pageSize) throw new ValidationError('$.rows', `at most ${request.pageSize} rows`)
  const keys = new Set<string>()
  for (const row of rows) {
    if (keys.has(row.key)) throw new ValidationError('$.rows', `unique row keys (duplicate ${row.key})`)
    keys.add(row.key)
  }
  return {
    queryEcho,
    businessDate: isoDate(r.businessDate, '$.businessDate'),
    endDate,
    stockAsOf: strOrNull(r.stockAsOf, '$.stockAsOf'),
    windows: { d7, d14 },
    total,
    ruleMatchCounts,
    completeness: oneOf(r.completeness, '$.completeness', COMPLETENESS),
    quality: parseQuality(r.quality, '$.quality'),
    warnings: strArr(r.warnings, '$.warnings'),
    rows,
  }
}

export function fetchAnomalies(params: AnomalyQuery, signal: AbortSignal): Promise<AnomalyResponse> {
  return getJson(
    PATH,
    {
      query: {
        section: params.section,
        region: params.region,
        asin: params.asin,
        rule: params.rule,
        page: params.page,
        pageSize: params.pageSize,
      },
      signal,
    },
    (raw) => parseAnomalyResponse(raw, params),
  )
}
