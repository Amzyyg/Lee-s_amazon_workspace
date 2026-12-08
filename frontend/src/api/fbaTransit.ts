// FBA shipment transit adapter. One read-only GET with the fixed contract; no mock or fallback data.
// Unsupported shapes (wrong enums, unknown definition, mismatching queryEcho) are explicit invalid-response errors.
import { getJson } from './http'
import { arr, int, intOrNull, oneOf, rec, str, strArr, strOrNull, ValidationError, type Parser } from './validate'
import {
  TRANSIT_MODES,
  TRANSIT_REGIONS,
  type TransitFreshness,
  type TransitQuality,
  type TransitQuery,
  type TransitResponse,
  type TransitRow,
  type TransitSummaryRow,
  type TransitWindowStat,
} from '../types/fbaTransit'

const PATH = '/fba-transit'

function nonNegativeInt(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 0) throw new ValidationError(path, 'non-negative integer')
  return n
}

function numOrNull(value: unknown, path: string): number | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ValidationError(path, 'number')
  return value
}

const parseWindowStat: Parser<TransitWindowStat> = (raw, path) => {
  const r = rec(raw, path)
  const count = nonNegativeInt(r.count, `${path}.count`)
  const averageDays = numOrNull(r.averageDays, `${path}.averageDays`)
  if (count === 0 && averageDays !== null) throw new ValidationError(`${path}.averageDays`, 'null when count is 0')
  return { count, averageDays }
}

const parseSummaryRow: Parser<TransitSummaryRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    region: oneOf(r.region, `${path}.region`, TRANSIT_REGIONS),
    mode: oneOf(r.mode, `${path}.mode`, TRANSIT_MODES),
    days30: parseWindowStat(r.days30, `${path}.days30`),
    days60: parseWindowStat(r.days60, `${path}.days60`),
  }
}

const parseRow: Parser<TransitRow> = (raw, path) => {
  const r = rec(raw, path)
  const transitDays = intOrNull(r.transitDays, `${path}.transitDays`)
  const exclusionReason = strOrNull(r.exclusionReason, `${path}.exclusionReason`)
  if (transitDays !== null && exclusionReason !== null) {
    throw new ValidationError(path, 'transitDays and exclusionReason are never both set')
  }
  return {
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`),
    shipmentId: str(r.shipmentId, `${path}.shipmentId`),
    shipmentName: strOrNull(r.shipmentName, `${path}.shipmentName`),
    country: str(r.country, `${path}.country`),
    region: oneOf(r.region, `${path}.region`, TRANSIT_REGIONS),
    mode: r.mode === null || r.mode === undefined ? null : oneOf(r.mode, `${path}.mode`, TRANSIT_MODES),
    deliveryCodes: strArr(r.deliveryCodes, `${path}.deliveryCodes`),
    transportName: strOrNull(r.transportName, `${path}.transportName`),
    shippedDate: strOrNull(r.shippedDate, `${path}.shippedDate`),
    receivedDate: str(r.receivedDate, `${path}.receivedDate`),
    transitDays,
    exclusionReason,
  }
}

const parseQuality: Parser<TransitQuality> = (raw, path) => {
  const r = rec(raw, path)
  return {
    receivedCount: nonNegativeInt(r.receivedCount, `${path}.receivedCount`),
    validCount: nonNegativeInt(r.validCount, `${path}.validCount`),
    excludedCount: nonNegativeInt(r.excludedCount, `${path}.excludedCount`),
    missingReceivedCount: nonNegativeInt(r.missingReceivedCount, `${path}.missingReceivedCount`),
  }
}

const parseFreshness: Parser<TransitFreshness> = (raw, path) => {
  const r = rec(raw, path)
  return {
    processedAt: strOrNull(r.processedAt, `${path}.processedAt`),
    shipmentSourceAt: strOrNull(r.shipmentSourceAt, `${path}.shipmentSourceAt`),
    deliverySourceAt: strOrNull(r.deliverySourceAt, `${path}.deliverySourceAt`),
    coverage: oneOf(r.coverage, `${path}.coverage`, ['observedOnly'] as const),
  }
}

/** The definition block is fixed by the contract; anything else means the UI would explain the wrong metric. */
function checkDefinition(raw: unknown, path: string): void {
  const r = rec(raw, path)
  oneOf(r.startField, `${path}.startField`, ['confirmShipmentDate'] as const)
  oneOf(r.endField, `${path}.endField`, ['receivingAt'] as const)
  oneOf(r.unit, `${path}.unit`, ['calendarDays'] as const)
  oneOf(r.weighting, `${path}.weighting`, ['shipment'] as const)
  oneOf(r.dateBasis, `${path}.dateBasis`, ['receivedDate'] as const)
}

/** The echo is the server's applied query. It must equal the request: there is no client-side substitute. */
function parseEcho(raw: unknown, path: string, request: TransitQuery): TransitQuery {
  const r = rec(raw, path)
  const echo: TransitQuery = {
    endDate: str(r.endDate, `${path}.endDate`),
    region: str(r.region, `${path}.region`) as TransitQuery['region'],
    mode: str(r.mode, `${path}.mode`) as TransitQuery['mode'],
    windowDays: int(r.windowDays, '$.queryEcho.windowDays') as TransitQuery['windowDays'],
    page: int(r.page, `${path}.page`),
    pageSize: int(r.pageSize, `${path}.pageSize`),
  }
  for (const key of Object.keys(echo) as (keyof TransitQuery)[]) {
    if (echo[key] !== request[key]) throw new ValidationError(`${path}.${key}`, `${String(request[key])} (queryEcho must mirror the request)`)
  }
  return echo
}

export function parseTransitResponse(raw: unknown, request: TransitQuery): TransitResponse {
  const r = rec(raw, '$')
  checkDefinition(r.definition, '$.definition')
  const summary = arr(r.summary, '$.summary', parseSummaryRow)
  const seen = new Set<string>()
  for (const entry of summary) {
    const key = `${entry.region}:${entry.mode}`
    if (seen.has(key)) throw new ValidationError('$.summary', `unique region/mode pairs (duplicate ${key})`)
    seen.add(key)
  }
  return {
    queryEcho: parseEcho(r.queryEcho, '$.queryEcho', request),
    summary,
    rows: arr(r.rows, '$.rows', parseRow),
    total: nonNegativeInt(r.total, '$.total'),
    quality: parseQuality(r.quality, '$.quality'),
    freshness: parseFreshness(r.freshness, '$.freshness'),
    warnings: strArr(r.warnings, '$.warnings'),
  }
}

export function fetchFbaTransit(params: TransitQuery, signal: AbortSignal): Promise<TransitResponse> {
  return getJson(
    PATH,
    {
      query: {
        endDate: params.endDate,
        region: params.region,
        mode: params.mode,
        windowDays: params.windowDays,
        page: params.page,
        pageSize: params.pageSize,
      },
      signal,
    },
    (raw) => parseTransitResponse(raw, params),
  )
}
