// FBA "Amazon inventory distribution" adapter (read-only GETs, backend/Modules/FbaDistributionContracts.cs):
//   /inventory/fba/distribution/options | query | detail
// This tab NEVER calls the three-mode FBA endpoints. Every reply is strictly parsed (decimal strings / null quantities,
// number-or-null ratios) and only accepted for the exact request that produced it: one sourceAccount + warehouse pool,
// the same text and page size, and for details the same opaque key and snapshotVersion. No quantity is derived here.
import {
  FBD_LIST_STATES,
  FBD_MOVEMENT_ROWS_MAX,
  FBD_PERIODS,
  FBD_RECON_STATES,
  type FbdCountry,
  type FbdCoverage,
  type FbdDetail,
  type FbdDetailQuery,
  type FbdIdentity,
  type FbdLedgerEvidence,
  type FbdList,
  type FbdListQuery,
  type FbdMovementEvidence,
  type FbdOptions,
  type FbdProduct,
  type FbdReconciliation,
  type FbdScope,
  type FbdTotals,
} from '../types/fbaDistribution'
import { isIsoDate } from '../utils/dates'
import { getJson, type QueryParams } from './http'
import { arr, bool, decOrNull, int, oneOf, rec, str, strArr, strOrNull, ValidationError, type Parser, type Rec } from './validate'

const BASE = '/inventory/fba/distribution'

function requireKeys(r: Rec, keys: readonly string[], path: string): void {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(r, key)) throw new ValidationError(`${path}.${key}`, 'present (all contract keys are required)')
  }
}

function dateOrNull(value: unknown, path: string): string | null {
  const text = strOrNull(value, path)
  if (text !== null && !isIsoDate(text)) throw new ValidationError(path, 'ISO date YYYY-MM-DD or null')
  return text
}

function ratioOrNull(value: unknown, path: string): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ValidationError(path, 'finite number or null')
  return value
}

function count(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 0) throw new ValidationError(path, 'non-negative integer')
  return n
}

function mismatch(path: string, expected: unknown, received: unknown): never {
  throw new ValidationError(path, `${String(expected)} (request identity) but received ${String(received)}`)
}

const SCOPE_KEYS = [
  'sourceAccount', 'warehouseId', 'warehouseName', 'reportDate', 'latestMovementDate', 'latestLedgerPublicationDate',
  'latestMovementPublicationDate', 'ledgerPublishedAt', 'movementPublishedAt', 'snapshotVersion',
] as const

export const parseFbdScope: Parser<FbdScope> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, SCOPE_KEYS, path)
  return {
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`),
    warehouseId: str(r.warehouseId, `${path}.warehouseId`),
    warehouseName: strOrNull(r.warehouseName, `${path}.warehouseName`),
    reportDate: dateOrNull(r.reportDate, `${path}.reportDate`),
    latestMovementDate: dateOrNull(r.latestMovementDate, `${path}.latestMovementDate`),
    latestLedgerPublicationDate: dateOrNull(r.latestLedgerPublicationDate, `${path}.latestLedgerPublicationDate`),
    latestMovementPublicationDate: dateOrNull(r.latestMovementPublicationDate, `${path}.latestMovementPublicationDate`),
    ledgerPublishedAt: strOrNull(r.ledgerPublishedAt, `${path}.ledgerPublishedAt`),
    movementPublishedAt: strOrNull(r.movementPublishedAt, `${path}.movementPublishedAt`),
    snapshotVersion: str(r.snapshotVersion, `${path}.snapshotVersion`),
  }
}

export function parseFbdOptions(raw: unknown): FbdOptions {
  const r = rec(raw, '$')
  requireKeys(r, ['scopes', 'generatedAt', 'warnings'], '$')
  const scopes = arr(r.scopes, '$.scopes', parseFbdScope)
  const seen = new Set<string>()
  scopes.forEach((scope, index) => {
    const key = scopeId(scope)
    if (seen.has(key)) throw new ValidationError(`$.scopes[${index}]`, 'a unique sourceAccount+warehouseId pool')
    seen.add(key)
  })
  return { scopes, generatedAt: str(r.generatedAt, '$.generatedAt'), warnings: strArr(r.warnings, '$.warnings') }
}

/** Stable id of one exact sourceAccount + warehouse pool (used for selection and URL state). */
export function scopeId(scope: Pick<FbdScope, 'sourceAccount' | 'warehouseId'>): string {
  return JSON.stringify([scope.sourceAccount, scope.warehouseId])
}

const parseIdentity: Parser<FbdIdentity> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['sourceAccount', 'warehouseId', 'sku', 'msku', 'asin', 'fnsku', 'sourceMsku'], path)
  return {
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`),
    warehouseId: str(r.warehouseId, `${path}.warehouseId`),
    sku: strOrNull(r.sku, `${path}.sku`),
    msku: strOrNull(r.msku, `${path}.msku`),
    asin: strOrNull(r.asin, `${path}.asin`),
    fnsku: strOrNull(r.fnsku, `${path}.fnsku`),
    sourceMsku: strOrNull(r.sourceMsku, `${path}.sourceMsku`),
  }
}

const parseCountry: Parser<FbdCountry> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['country', 'sellable', 'other', 'total', 'sellableShare', 'ledgerRows', 'hasMissingQuantities'], path)
  return {
    country: strOrNull(r.country, `${path}.country`),
    sellable: decOrNull(r.sellable, `${path}.sellable`),
    other: decOrNull(r.other, `${path}.other`),
    total: decOrNull(r.total, `${path}.total`),
    sellableShare: ratioOrNull(r.sellableShare, `${path}.sellableShare`),
    ledgerRows: count(r.ledgerRows, `${path}.ledgerRows`),
    hasMissingQuantities: bool(r.hasMissingQuantities, `${path}.hasMissingQuantities`),
  }
}

function sameScope(identity: { sourceAccount: string; warehouseId: string }, expected: { sourceAccount: string; warehouseId: string }, path: string): void {
  if (identity.sourceAccount !== expected.sourceAccount) mismatch(`${path}.sourceAccount`, expected.sourceAccount, identity.sourceAccount)
  if (identity.warehouseId !== expected.warehouseId) mismatch(`${path}.warehouseId`, expected.warehouseId, identity.warehouseId)
}

function parseProduct(raw: unknown, path: string, pool: { sourceAccount: string; warehouseId: string }): FbdProduct {
  const r = rec(raw, path)
  requireKeys(r, ['key', 'identity', 'productName', 'sellable', 'other', 'total', 'countries', 'hasMissingQuantities'], path)
  const key = str(r.key, `${path}.key`)
  if (key === '') throw new ValidationError(`${path}.key`, 'non-empty opaque key')
  const identity = parseIdentity(r.identity, `${path}.identity`)
  // A product of another account or warehouse would be a cross-pool total.
  sameScope(identity, pool, `${path}.identity`)
  return {
    key,
    identity,
    productName: strOrNull(r.productName, `${path}.productName`),
    sellable: decOrNull(r.sellable, `${path}.sellable`),
    other: decOrNull(r.other, `${path}.other`),
    total: decOrNull(r.total, `${path}.total`),
    countries: arr(r.countries, `${path}.countries`, parseCountry),
    hasMissingQuantities: bool(r.hasMissingQuantities, `${path}.hasMissingQuantities`),
  }
}

const parseTotals: Parser<FbdTotals> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['sellable', 'other', 'total', 'productCount', 'countryCount'], path)
  return {
    sellable: decOrNull(r.sellable, `${path}.sellable`),
    other: decOrNull(r.other, `${path}.other`),
    total: decOrNull(r.total, `${path}.total`),
    productCount: count(r.productCount, `${path}.productCount`),
    countryCount: count(r.countryCount, `${path}.countryCount`),
  }
}

export function parseFbdList(raw: unknown, expected?: FbdListQuery): FbdList {
  const r = rec(raw, '$')
  requireKeys(r, ['scope', 'queryEcho', 'rows', 'totalRows', 'totals', 'state', 'warnings', 'generatedAt'], '$')
  const scope = parseFbdScope(r.scope, '$.scope')
  const e = rec(r.queryEcho, '$.queryEcho')
  requireKeys(e, ['sourceAccount', 'warehouseId', 'text', 'page', 'pageSize'], '$.queryEcho')
  const queryEcho = {
    sourceAccount: str(e.sourceAccount, '$.queryEcho.sourceAccount'),
    warehouseId: str(e.warehouseId, '$.queryEcho.warehouseId'),
    text: str(e.text, '$.queryEcho.text'),
    page: int(e.page, '$.queryEcho.page'),
    pageSize: int(e.pageSize, '$.queryEcho.pageSize'),
  }
  sameScope(scope, queryEcho, '$.scope')
  if (expected !== undefined) {
    sameScope(queryEcho, expected, '$.queryEcho')
    if (queryEcho.text.trim() !== expected.text.trim()) mismatch('$.queryEcho.text', expected.text, queryEcho.text)
    if (queryEcho.pageSize !== expected.pageSize) mismatch('$.queryEcho.pageSize', expected.pageSize, queryEcho.pageSize)
  }
  const rows = arr(r.rows, '$.rows', (value, path) => parseProduct(value, path, queryEcho))
  const keys = new Set<string>()
  rows.forEach((row, index) => {
    if (keys.has(row.key)) throw new ValidationError(`$.rows[${index}].key`, 'unique product key')
    keys.add(row.key)
  })
  const totalRows = count(r.totalRows, '$.totalRows')
  if (rows.length > totalRows) throw new ValidationError('$.totalRows', `at least rows.length (${rows.length})`)
  if (rows.length > queryEcho.pageSize) throw new ValidationError('$.rows', `at most pageSize (${queryEcho.pageSize}) rows`)
  return {
    scope,
    queryEcho,
    rows,
    totalRows,
    totals: parseTotals(r.totals, '$.totals'),
    state: oneOf(r.state, '$.state', FBD_LIST_STATES),
    warnings: strArr(r.warnings, '$.warnings'),
    generatedAt: str(r.generatedAt, '$.generatedAt'),
  }
}

const parseLedger: Parser<FbdLedgerEvidence> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['rowKey', 'country', 'disposition', 'startingBalance', 'endingBalance', 'netChange', 'flows', 'inTransitBetweenWarehouses'], path)
  const flowsRaw = rec(r.flows, `${path}.flows`)
  const flows: Record<string, string | null> = {}
  for (const [key, value] of Object.entries(flowsRaw)) flows[key] = decOrNull(value, `${path}.flows.${key}`)
  return {
    rowKey: str(r.rowKey, `${path}.rowKey`),
    country: strOrNull(r.country, `${path}.country`),
    disposition: strOrNull(r.disposition, `${path}.disposition`),
    startingBalance: decOrNull(r.startingBalance, `${path}.startingBalance`),
    endingBalance: decOrNull(r.endingBalance, `${path}.endingBalance`),
    netChange: decOrNull(r.netChange, `${path}.netChange`),
    flows,
    inTransitBetweenWarehouses: decOrNull(r.inTransitBetweenWarehouses, `${path}.inTransitBetweenWarehouses`),
  }
}

const MOVEMENT_KEYS = [
  'rowKey', 'reportDate', 'period', 'country', 'disposition', 'eventType', 'quantity', 'fulfillmentCenter', 'referenceId',
  'reason', 'reconciledQuantity', 'unreconciledQuantity',
] as const

const parseMovement: Parser<FbdMovementEvidence> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, MOVEMENT_KEYS, path)
  const reportDate = str(r.reportDate, `${path}.reportDate`)
  if (!isIsoDate(reportDate)) throw new ValidationError(`${path}.reportDate`, 'ISO date YYYY-MM-DD')
  return {
    rowKey: str(r.rowKey, `${path}.rowKey`),
    reportDate,
    period: oneOf(r.period, `${path}.period`, FBD_PERIODS),
    country: strOrNull(r.country, `${path}.country`),
    disposition: strOrNull(r.disposition, `${path}.disposition`),
    eventType: strOrNull(r.eventType, `${path}.eventType`),
    quantity: decOrNull(r.quantity, `${path}.quantity`),
    fulfillmentCenter: strOrNull(r.fulfillmentCenter, `${path}.fulfillmentCenter`),
    referenceId: strOrNull(r.referenceId, `${path}.referenceId`),
    reason: strOrNull(r.reason, `${path}.reason`),
    reconciledQuantity: decOrNull(r.reconciledQuantity, `${path}.reconciledQuantity`),
    unreconciledQuantity: decOrNull(r.unreconciledQuantity, `${path}.unreconciledQuantity`),
  }
}

const parseReconciliation: Parser<FbdReconciliation> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['country', 'disposition', 'startingBalance', 'endingBalance', 'ledgerNetChange', 'movementNetChange', 'difference', 'state'], path)
  return {
    country: strOrNull(r.country, `${path}.country`),
    disposition: strOrNull(r.disposition, `${path}.disposition`),
    startingBalance: decOrNull(r.startingBalance, `${path}.startingBalance`),
    endingBalance: decOrNull(r.endingBalance, `${path}.endingBalance`),
    ledgerNetChange: decOrNull(r.ledgerNetChange, `${path}.ledgerNetChange`),
    movementNetChange: decOrNull(r.movementNetChange, `${path}.movementNetChange`),
    difference: decOrNull(r.difference, `${path}.difference`),
    state: oneOf(r.state, `${path}.state`, FBD_RECON_STATES),
  }
}

const parseCoverage: Parser<FbdCoverage> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['startDate', 'endDate', 'expectedDays', 'coveredDays', 'missingDates'], path)
  return {
    startDate: dateOrNull(r.startDate, `${path}.startDate`),
    endDate: dateOrNull(r.endDate, `${path}.endDate`),
    expectedDays: count(r.expectedDays, `${path}.expectedDays`),
    coveredDays: count(r.coveredDays, `${path}.coveredDays`),
    missingDates: strArr(r.missingDates, `${path}.missingDates`),
  }
}

export function parseFbdDetail(raw: unknown, expected?: FbdDetailQuery): FbdDetail {
  const r = rec(raw, '$')
  requireKeys(r, ['scope', 'queryEcho', 'identity', 'ledger', 'movements', 'reconciliation', 'movementCoverage', 'totalMovementRows', 'movementsTruncated', 'warnings', 'generatedAt'], '$')
  const scope = parseFbdScope(r.scope, '$.scope')
  const e = rec(r.queryEcho, '$.queryEcho')
  requireKeys(e, ['sourceAccount', 'warehouseId', 'key', 'snapshotVersion'], '$.queryEcho')
  const queryEcho = {
    sourceAccount: str(e.sourceAccount, '$.queryEcho.sourceAccount'),
    warehouseId: str(e.warehouseId, '$.queryEcho.warehouseId'),
    key: str(e.key, '$.queryEcho.key'),
    snapshotVersion: str(e.snapshotVersion, '$.queryEcho.snapshotVersion'),
  }
  if (expected !== undefined) {
    sameScope(queryEcho, expected, '$.queryEcho')
    if (queryEcho.key !== expected.key) mismatch('$.queryEcho.key', expected.key, queryEcho.key)
    if (queryEcho.snapshotVersion !== expected.snapshotVersion) mismatch('$.queryEcho.snapshotVersion', expected.snapshotVersion, queryEcho.snapshotVersion)
  }
  sameScope(scope, queryEcho, '$.scope')
  if (scope.snapshotVersion !== queryEcho.snapshotVersion) mismatch('$.scope.snapshotVersion', queryEcho.snapshotVersion, scope.snapshotVersion)
  const identity = parseIdentity(r.identity, '$.identity')
  sameScope(identity, queryEcho, '$.identity')
  const movements = arr(r.movements, '$.movements', parseMovement)
  const totalMovementRows = count(r.totalMovementRows, '$.totalMovementRows')
  const movementsTruncated = bool(r.movementsTruncated, '$.movementsTruncated')
  if (movements.length > FBD_MOVEMENT_ROWS_MAX) throw new ValidationError('$.movements', `at most ${FBD_MOVEMENT_ROWS_MAX} rows`)
  if (movements.length > totalMovementRows) throw new ValidationError('$.totalMovementRows', `at least movements.length (${movements.length})`)
  if (movementsTruncated !== totalMovementRows > movements.length) {
    throw new ValidationError('$.movementsTruncated', `true exactly when totalMovementRows (${totalMovementRows}) exceeds the shown rows (${movements.length})`)
  }
  return {
    scope,
    queryEcho,
    identity,
    ledger: arr(r.ledger, '$.ledger', parseLedger),
    movements,
    reconciliation: arr(r.reconciliation, '$.reconciliation', parseReconciliation),
    movementCoverage: parseCoverage(r.movementCoverage, '$.movementCoverage'),
    totalMovementRows,
    movementsTruncated,
    warnings: strArr(r.warnings, '$.warnings'),
    generatedAt: str(r.generatedAt, '$.generatedAt'),
  }
}

export function fbdListParams(q: FbdListQuery): QueryParams {
  return { sourceAccount: q.sourceAccount, warehouseId: q.warehouseId, text: q.text.trim(), page: q.page, pageSize: q.pageSize }
}

export function fbdDetailParams(q: FbdDetailQuery): QueryParams {
  return { sourceAccount: q.sourceAccount, warehouseId: q.warehouseId, key: q.key, snapshotVersion: q.snapshotVersion }
}

export function fetchFbdOptions(_params: null, signal: AbortSignal): Promise<FbdOptions> {
  return getJson(`${BASE}/options`, { signal }, parseFbdOptions)
}

export function fetchFbdList(query: FbdListQuery, signal: AbortSignal): Promise<FbdList> {
  return getJson(`${BASE}/query`, { signal, query: fbdListParams(query) }, (raw) => parseFbdList(raw, query))
}

export function fetchFbdDetail(query: FbdDetailQuery, signal: AbortSignal): Promise<FbdDetail> {
  return getJson(`${BASE}/detail`, { signal, query: fbdDetailParams(query) }, (raw) => parseFbdDetail(raw, query))
}
