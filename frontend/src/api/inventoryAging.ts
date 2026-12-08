// FBA inventory aging adapter (docs/inventory-aging-contract.md). One read-only GET; no mock or fallback data.
// Unsupported shapes (unknown enum, wrong currency/unit, mismatching queryEcho) are explicit invalid-response errors:
// the page would otherwise explain, convert or label the wrong metric.
import { endpoints } from './endpoints'
import { getJson } from './http'
import { arr, decOrNull, int, intOrNull, oneOf, rec, strArr, strOrNull, ValidationError, type Parser } from './validate'
import {
  AGING_BUCKET_KEYS,
  AGING_COMPLETENESS,
  AGING_REGIONS,
  AGING_SHOPS,
  type AgingBucket,
  type AgingCategory,
  type AgingMetric,
  type AgingQuality,
  type AgingQuery,
  type AgingResponse,
  type AgingSummary,
} from '../types/inventoryAging'

function nonNegativeInt(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 0) throw new ValidationError(path, 'non-negative integer')
  return n
}

function nonNegativeIntOrNull(value: unknown, path: string): number | null {
  const n = intOrNull(value, path)
  if (n !== null && n < 0) throw new ValidationError(path, 'non-negative integer or null')
  return n
}

export const parseAgingMetric: Parser<AgingMetric> = (raw, path) => {
  const r = rec(raw, path)
  const known = decOrNull(r.knownValue, `${path}.knownValue`)
  if (known === null) throw new ValidationError(`${path}.knownValue`, 'decimal string')
  return {
    value: decOrNull(r.value, `${path}.value`),
    knownValue: known,
    missingRows: nonNegativeInt(r.missingRows, `${path}.missingRows`),
  }
}

const parseBucket: Parser<AgingBucket> = (raw, path) => {
  const r = rec(raw, path)
  return {
    key: oneOf(r.key, `${path}.key`, AGING_BUCKET_KEYS),
    minDays: nonNegativeInt(r.minDays, `${path}.minDays`),
    maxDays: nonNegativeIntOrNull(r.maxDays, `${path}.maxDays`),
    quantity: parseAgingMetric(r.quantity, `${path}.quantity`),
    value: parseAgingMetric(r.value, `${path}.value`),
  }
}

const parseCategory: Parser<AgingCategory> = (raw, path) => {
  const r = rec(raw, path)
  return {
    categoryCode: strOrNull(r.categoryCode, `${path}.categoryCode`),
    categoryName: strOrNull(r.categoryName, `${path}.categoryName`),
    quantity: parseAgingMetric(r.quantity, `${path}.quantity`),
    skuCount: nonNegativeIntOrNull(r.skuCount, `${path}.skuCount`),
  }
}

const parseSummary: Parser<AgingSummary> = (raw, path) => {
  const r = rec(raw, path)
  return {
    inventoryValue: parseAgingMetric(r.inventoryValue, `${path}.inventoryValue`),
    sellingValue: parseAgingMetric(r.sellingValue, `${path}.sellingValue`),
    transitValue: parseAgingMetric(r.transitValue, `${path}.transitValue`),
    sellingQuantity: parseAgingMetric(r.sellingQuantity, `${path}.sellingQuantity`),
    over90Quantity: parseAgingMetric(r.over90Quantity, `${path}.over90Quantity`),
    over180Quantity: parseAgingMetric(r.over180Quantity, `${path}.over180Quantity`),
    over90Ratio: decOrNull(r.over90Ratio, `${path}.over90Ratio`),
    over180Ratio: decOrNull(r.over180Ratio, `${path}.over180Ratio`),
    over90SkuCount: nonNegativeIntOrNull(r.over90SkuCount, `${path}.over90SkuCount`),
    over180SkuCount: nonNegativeIntOrNull(r.over180SkuCount, `${path}.over180SkuCount`),
  }
}

const parseQuality: Parser<AgingQuality> = (raw, path) => {
  const r = rec(raw, path)
  return {
    ageBalanceMismatchRows: nonNegativeInt(r.ageBalanceMismatchRows, `${path}.ageBalanceMismatchRows`),
    missingSkuRows: nonNegativeInt(r.missingSkuRows, `${path}.missingSkuRows`),
  }
}

/** The echo is the server's applied query. It must equal the request: there is no client-side substitute. */
function parseEcho(raw: unknown, path: string, request: AgingQuery): AgingQuery {
  const r = rec(raw, path)
  const echo: AgingQuery = {
    shop: oneOf(r.shop, `${path}.shop`, AGING_SHOPS),
    region: oneOf(r.region, `${path}.region`, AGING_REGIONS),
  }
  if (echo.shop !== request.shop) throw new ValidationError(`${path}.shop`, `${request.shop} (queryEcho must mirror the request)`)
  if (echo.region !== request.region) throw new ValidationError(`${path}.region`, `${request.region} (queryEcho must mirror the request)`)
  return echo
}

export function parseAgingResponse(raw: unknown, request: AgingQuery): AgingResponse {
  const r = rec(raw, '$')
  const buckets = arr(r.buckets, '$.buckets', parseBucket)
  const seen = new Set<string>()
  for (const bucket of buckets) {
    if (seen.has(bucket.key)) throw new ValidationError('$.buckets', `unique bucket keys (duplicate ${bucket.key})`)
    seen.add(bucket.key)
  }
  return {
    queryEcho: parseEcho(r.queryEcho, '$.queryEcho', request),
    currency: oneOf(r.currency, '$.currency', ['CNY'] as const),
    unit: oneOf(r.unit, '$.unit', ['yuan'] as const),
    asOf: strOrNull(r.asOf, '$.asOf'),
    completeness: oneOf(r.completeness, '$.completeness', AGING_COMPLETENESS),
    rowCount: nonNegativeInt(r.rowCount, '$.rowCount'),
    warnings: strArr(r.warnings, '$.warnings'),
    quality: parseQuality(r.quality, '$.quality'),
    summary: parseSummary(r.summary, '$.summary'),
    buckets,
    categories: arr(r.categories, '$.categories', parseCategory),
  }
}

export function fetchInventoryAging(params: AgingQuery, signal: AbortSignal): Promise<AgingResponse> {
  return getJson(endpoints.inventoryAging.query, { query: { shop: params.shop, region: params.region }, signal }, (raw) =>
    parseAgingResponse(raw, params),
  )
}
