// Sales performance adapter. Each source is queried separately (AC-SAL-13).
import { parseConversion, parseConversionCapability } from './conversion'
import { endpoints } from './endpoints'
import { getJson, postJson } from './http'
import {
  arr,
  echoMatching,
  nullable,
  oneOf,
  parseComparisonMap,
  parseCoverage,
  parseCurrencyTotals,
  parseListEnvelope,
  parseMetricMap,
  parseOption,
  parseOptionSet,
  rec,
  str,
  strArr,
  strOrNull,
  type Parser,
} from './validate'
import {
  SALES_SOURCES,
  type SalesMetricKey,
  type SalesCategoryOption,
  type SalesCategorySet,
  type SalesOptions,
  type SalesQuery,
  type SalesResponse,
  type SalesRow,
  type SalesSourceCoverage,
  type SalesTotals,
} from '../types/sales'

export const SALES_METRIC_KEYS: readonly SalesMetricKey[] = [
  'netProfit', 'netMargin', 'units', 'sales', 'actualSales', 'orders', 'organicOrders', 'adOrders', 'impressions', 'clicks',
  'ctr', 'cvr', 'adSpend', 'cpc', 'acos', 'acoas', 'refunds', 'refundRate', 'refundAmount', 'returns', 'returnRate',
]

const parseSalesRow: Parser<SalesRow> = (raw, path) => {
  const r = rec(raw, path)
  const id = rec(r.identity, `${path}.identity`)
  // The exact source account is optional on the wire: older servers do not send it. It is kept only when really sent and
  // is never derived from a shop/site label or from the marketplace id.
  const sourceAccount = strOrNull(id.sourceAccount, `${path}.identity.sourceAccount`)
  // Top-level presentation field of the row (NOT identity.imageUrl). Absent on older servers: stays null, never invented.
  const imageUrl = typeof r.imageUrl === 'string' && r.imageUrl.trim() !== '' ? r.imageUrl.trim() : null
  return {
    identity: {
      sourceId: str(id.sourceId, `${path}.identity.sourceId`),
      shopId: str(id.shopId, `${path}.identity.shopId`),
      siteId: str(id.siteId, `${path}.identity.siteId`),
      marketId: strOrNull(id.marketId, `${path}.identity.marketId`),
      ...(sourceAccount !== null && sourceAccount.trim() !== '' ? { sourceAccount } : {}),
      asin: strOrNull(id.asin, `${path}.identity.asin`),
      sku: strOrNull(id.sku, `${path}.identity.sku`),
      owner: strOrNull(id.owner, `${path}.identity.owner`),
      currency: str(id.currency, `${path}.identity.currency`),
    },
    imageUrl,
    metrics: parseMetricMap(r.metrics, `${path}.metrics`, SALES_METRIC_KEYS),
    comparison: parseComparisonMap(r.comparison, `${path}.comparison`, SALES_METRIC_KEYS),
  }
}

const parseTotals: Parser<SalesTotals> = (raw, path) => parseCurrencyTotals(raw, path, SALES_METRIC_KEYS)

const parseSourceCoverage: Parser<SalesSourceCoverage> = (raw, path) => {
  const r = rec(raw, path)
  return {
    sourceId: str(r.sourceId, `${path}.sourceId`),
    fieldsAvailable: r.fieldsAvailable === undefined ? [] : strArr(r.fieldsAvailable, `${path}.fieldsAvailable`),
    fieldsMissing:
      r.fieldsMissing === undefined
        ? []
        : arr(r.fieldsMissing, `${path}.fieldsMissing`, (v, p) => {
            const m = rec(v, p)
            return { field: str(m.field, `${p}.field`), reason: str(m.reason, `${p}.reason`) }
          }),
    datesCovered: nullable(r.datesCovered, `${path}.datesCovered`, parseCoverage),
    asOf: strOrNull(r.asOf, `${path}.asOf`),
  }
}

/**
 * Sales-local category option parser: the global option shape plus the presentation-only `parentId`. A missing, null,
 * blank or non-string parentId (older server, root, unknown or ambiguous parent) is an honest "no parent" - never
 * guessed from the label. The set stays valid; the hierarchy is optional display metadata.
 */
const parseCategoryOption: Parser<SalesCategoryOption> = (raw, path) => {
  const base = parseOption(raw, path)
  const parentId = rec(raw, path).parentId
  return { ...base, parentId: typeof parentId === 'string' && parentId.trim() !== '' ? parentId : null }
}

const parseCategorySet: Parser<SalesCategorySet> = (raw, path) => {
  const r = rec(raw, path)
  return {
    state: oneOf(r.state, `${path}.state`, ['available', 'empty', 'unavailable'] as const),
    options: r.options === undefined ? [] : arr(r.options, `${path}.options`, parseCategoryOption),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

export function parseSalesOptions(raw: unknown): SalesOptions {
  const r = rec(raw, '$')
  return {
    sites: parseOptionSet(r.sites, '$.sites'),
    shops: parseOptionSet(r.shops, '$.shops'),
    owners: parseOptionSet(r.owners, '$.owners'),
    // Not yet published by every server build: absent means "unavailable", never an empty or fake list.
    categories:
      r.categories === undefined || r.categories === null
        ? { state: 'unavailable', options: [], unavailableReason: null }
        : parseCategorySet(r.categories, '$.categories'),
    conversion:
      r.conversion === undefined || r.conversion === null
        ? { state: 'unavailable', currencies: [], rateAsOf: null, unavailableReason: null }
        : parseConversionCapability(r.conversion, '$.conversion'),
    asOf: strOrNull(r.asOf, '$.asOf'),
  }
}

export function fetchSalesOptions(_params: null, signal: AbortSignal): Promise<SalesOptions> {
  return getJson(endpoints.sales.options, { signal }, parseSalesOptions)
}

/**
 * Parses a sales response and enforces source integrity (AC-SAL-13): every row, the source coverage and
 * the envelope must name the source that was requested. A response that mixes or relabels sources is
 * rejected as invalid rather than shown.
 */
export function parseSalesResponse(raw: unknown, query: SalesQuery): SalesResponse {
  // termField / categoryIds / displayCurrency are newer request fields: a server that has not adopted them yet omits them
  // from queryEcho. They are therefore matched separately (a wrong echoed value is invalid; a missing one is reported as
  // "unconfirmed" and surfaced to the user) while every older key keeps the strict echo rule.
  const { termField, categoryIds, displayCurrency, ...legacyRequest } = query
  const unconfirmed: SalesResponse['unconfirmed'] = []
  const parseEcho: Parser<SalesQuery> = (rawEcho, path) => {
    const base = echoMatching(legacyRequest)(rawEcho, path)
    const echo = rec(rawEcho, path)
    let echoedField = termField
    if (echo.termField === undefined || echo.termField === null) {
      if (termField !== 'asin') unconfirmed.push('termField')
    } else {
      echoedField = oneOf(echo.termField, `${path}.termField`, ['asin', 'sku'] as const)
      if (echoedField !== termField) throw new Error(`Invalid response at ${path}.termField: expected ${termField}`)
    }
    let echoedCategories = categoryIds
    if (echo.categoryIds === undefined || echo.categoryIds === null) {
      if (categoryIds.length > 0) unconfirmed.push('categoryIds')
    } else {
      echoedCategories = strArr(echo.categoryIds, `${path}.categoryIds`)
      if (echoedCategories.slice().sort().join('\n') !== categoryIds.slice().sort().join('\n')) {
        throw new Error(`Invalid response at ${path}.categoryIds: does not match the request`)
      }
    }
    const echoedCurrency =
      typeof echo.displayCurrency === 'string' && echo.displayCurrency !== '' ? echo.displayCurrency : null
    if (echoedCurrency !== null && echoedCurrency !== displayCurrency) {
      throw new Error(`Invalid response at ${path}.displayCurrency: expected ${displayCurrency}`)
    }
    return { ...base, termField: echoedField, categoryIds: echoedCategories, displayCurrency: echoedCurrency === null ? 'original' : displayCurrency }
  }
  const envelope = parseListEnvelope(raw, parseSalesRow, parseEcho, parseTotals)
  const r = rec(raw, '$')
  const response: SalesResponse = {
    ...envelope,
    sourceCoverage: nullable(r.sourceCoverage, '$.sourceCoverage', parseSourceCoverage),
    conversion: nullable(r.conversion, '$.conversion', parseConversion),
    unconfirmed,
  }
  enforceConversion(response, query)
  const expected = salesSourceId(query.source)
  if (response.source !== expected) {
    throw new Error(`Invalid response at $.source: expected ${expected} but received ${response.source}`)
  }
  response.rows.forEach((row, index) => {
    if (row.identity.sourceId !== expected) {
      throw new Error(`Invalid response at $.rows[${index}].identity.sourceId: expected ${expected}`)
    }
  })
  if (response.sourceCoverage && response.sourceCoverage.sourceId !== expected) {
    throw new Error(`Invalid response at $.sourceCoverage.sourceId: expected ${expected}`)
  }
  return response
}

/**
 * No label-only conversion: a response may only claim a converted currency when every row and every totals line really
 * carries that currency, and it may only apply the currency that was requested.
 */
function enforceConversion(response: SalesResponse, query: SalesQuery): void {
  const applied = response.conversion?.applied
  if (applied === undefined || applied === 'original') return
  if (applied !== query.displayCurrency) {
    throw new Error(`Invalid response at $.conversion.applied: expected ${query.displayCurrency} or original but received ${applied}`)
  }
  response.rows.forEach((row, index) => {
    if (row.identity.currency !== applied) {
      throw new Error(`Invalid response at $.rows[${index}].identity.currency: expected ${applied} (conversion applied)`)
    }
  })
  response.totals?.forEach((line, index) => {
    if (line.currency !== applied) {
      throw new Error(`Invalid response at $.totals[${index}].currency: expected ${applied} (conversion applied)`)
    }
  })
}

export function salesSourceId(key: SalesQuery['source']): string {
  const found = SALES_SOURCES.find((source) => source.key === key)
  if (!found) throw new Error(`Unknown sales source: ${key}`)
  return found.sourceId
}

export function fetchSales(query: SalesQuery, signal: AbortSignal): Promise<SalesResponse> {
  return postJson(endpoints.sales.query(query.source), { body: query, signal }, (raw) => parseSalesResponse(raw, query))
}
