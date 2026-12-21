// Shared inventory reconciliation adapter (server seam: backend/Modules/InventoryReconciliationQueries.cs).
// Read-only GET /api/inventory/reconciliation and batch POST /api/inventory/reconciliation/page.
// Quantities are decimal strings or null; null is never coerced to zero and cross-unit totals are never computed.
import { ApiError, getJson, postJson } from './http'
import { arr, bool, decOrNull, int, oneOf, rec, str, strArr, strOrNull, ValidationError, type Rec } from './validate'

export const INVENTORY_RECONCILIATION_PATH = '/inventory/reconciliation'
export const INVENTORY_RECONCILIATION_PAGE_PATH = '/inventory/reconciliation/page'
export const MAX_RECONCILIATION_PAGE_KEYS = 100

export const RECONCILIATION_KINDS = ['domestic', 'fba'] as const
export type ReconciliationKind = (typeof RECONCILIATION_KINDS)[number]

export const RECONCILIATION_GROUPS = ['sku', 'warehouse'] as const
export type ReconciliationGroup = (typeof RECONCILIATION_GROUPS)[number]

export const RECONCILIATION_UNIT_STATES = ['single', 'mixed', 'missing'] as const
export type ReconciliationUnitState = (typeof RECONCILIATION_UNIT_STATES)[number]

export const FBA_RECONCILIATION_WAREHOUSE_IDS = ['21', '22', '37', '38'] as const
export type ReconciliationCoverage = 'observedOnly'

export type ReconciliationKey = {
  sourceAccount: string
  warehouseId: string | null
  sku: string
}

export interface ReconciliationStageQuantities {
  orderedQuantity: string | null
  deliveredQuantity: string | null
  receivedQuantity: string | null
  undeliveredQuantity: string | null
  deliveredNotReceivedQuantity: string | null
  pendingShipment: string | null
  shippedNotArrived: string | null
  arrivedNotReceived: string | null
  unknownStage: string | null
  overReceived: string | null
  closedShortage: string | null
  closedOverReceived: string | null
}

export interface ReconciliationMeasures extends ReconciliationStageQuantities {
  stockKeys: number
  unmatchedKeys: number
  evidenceRows: number
  incompleteRows: number
  erpQuantity: string | null
  observedQuantity: string | null
  difference: string | null
  positiveGap: string | null
  excess: string | null
}

export interface ReconciliationUnit extends ReconciliationMeasures {
  unit: string | null
  unitState: ReconciliationUnitState
}

export interface ReconciliationSummary extends ReconciliationMeasures {
  byUnit: ReconciliationUnit[]
  unitState: ReconciliationUnitState | null
  unit: string | null
  stockAt: string | null
  evidenceAt: string | null
  missingHeaderRows: number
  unknownStatusRows: number
  cancelledRows: number
  documentOnlyKeys: number
  documentOnlyRows: number
  unmappedRows: number
  gaps: string[]
}

export interface ReconciliationRow extends ReconciliationStageQuantities {
  sourceAccount: string
  warehouseId: string | null
  sku: string
  unit: string | null
  stockMissing: boolean
  stockAt: string | null
  evidenceAt: string | null
  evidenceRows: number
  missingHeaderRows: number
  incompleteRows: number
  unknownStatusRows: number
  cancelledRows: number
  gaps: string[]
  erpQuantity: string | null
  observedQuantity: string | null
  difference: string | null
  positiveGap: string | null
  excess: string | null
}

export interface ReconciliationResponse {
  kind: ReconciliationKind
  groupBy: ReconciliationGroup
  coverage: ReconciliationCoverage
  total: number
  page: number
  pageSize: number
  summary: ReconciliationSummary
  rows: ReconciliationRow[]
}

export interface ReconciliationQuery {
  kind: ReconciliationKind
  groupBy?: ReconciliationGroup
  page?: number
  pageSize?: number
  gapsOnly?: boolean
  warehouseId?: string
  sourceAccount?: string
  sku?: string
}

export interface ReconciliationPageRequest {
  kind: ReconciliationKind
  groupBy: ReconciliationGroup
  keys: readonly ReconciliationKey[]
}

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f-\u009f]/
const DOMESTIC_STAGE_KEYS = [
  'orderedQuantity', 'deliveredQuantity', 'receivedQuantity', 'undeliveredQuantity', 'deliveredNotReceivedQuantity',
] as const
const FBA_STAGE_KEYS = [
  'pendingShipment', 'shippedNotArrived', 'arrivedNotReceived', 'unknownStage',
  'overReceived', 'closedShortage', 'closedOverReceived',
] as const

export function isExactReconciliationToken(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 && value === value.trim() && !CONTROL_CHAR_RE.test(value)
}

export function isValidReconciliationKey(kind: ReconciliationKind, groupBy: ReconciliationGroup, key: ReconciliationKey): boolean {
  if (!isExactReconciliationToken(key.sourceAccount) || !isExactReconciliationToken(key.sku)) return false
  if (groupBy === 'sku') return kind === 'domestic' && key.warehouseId === null
  if (!isExactReconciliationToken(key.warehouseId)) return false
  return kind !== 'fba' || (FBA_RECONCILIATION_WAREHOUSE_IDS as readonly string[]).includes(key.warehouseId)
}

function nonNegativeInt(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 0) throw new ValidationError(path, 'non-negative integer')
  return n
}

function reqDecOrNull(r: Rec, key: string, path: string): string | null {
  if (!(key in r)) throw new ValidationError(`${path}.${key}`, 'decimal string or null')
  return decOrNull(r[key], `${path}.${key}`)
}

function reqStrOrNull(r: Rec, key: string, path: string): string | null {
  if (!(key in r)) throw new ValidationError(`${path}.${key}`, 'string or null')
  return strOrNull(r[key], `${path}.${key}`)
}

function stageField(r: Rec, key: string, path: string, active: boolean, enforced: boolean): string | null {
  if (enforced && active && !(key in r)) throw new ValidationError(`${path}.${key}`, 'decimal string or null')
  const val = decOrNull(r[key], `${path}.${key}`)
  if (enforced && !active && val !== null) throw new ValidationError(`${path}.${key}`, 'null for inactive kind')
  return val
}

function parseStageQuantities(r: Rec, path: string, kind?: ReconciliationKind): ReconciliationStageQuantities {
  const enforced = kind !== undefined
  const dom = kind === 'domestic'
  const fba = kind === 'fba'
  const out: Record<string, string | null> = {}
  for (const k of DOMESTIC_STAGE_KEYS) out[k] = stageField(r, k, path, dom, enforced)
  for (const k of FBA_STAGE_KEYS) out[k] = stageField(r, k, path, fba, enforced)
  return out as unknown as ReconciliationStageQuantities
}

function parseMeasures(r: Rec, path: string, kind?: ReconciliationKind): ReconciliationMeasures {
  return {
    stockKeys: nonNegativeInt(r.stockKeys, `${path}.stockKeys`),
    unmatchedKeys: nonNegativeInt(r.unmatchedKeys, `${path}.unmatchedKeys`),
    evidenceRows: nonNegativeInt(r.evidenceRows, `${path}.evidenceRows`),
    incompleteRows: nonNegativeInt(r.incompleteRows, `${path}.incompleteRows`),
    erpQuantity: reqDecOrNull(r, 'erpQuantity', path),
    observedQuantity: reqDecOrNull(r, 'observedQuantity', path),
    difference: reqDecOrNull(r, 'difference', path),
    positiveGap: reqDecOrNull(r, 'positiveGap', path),
    excess: reqDecOrNull(r, 'excess', path),
    ...parseStageQuantities(r, path, kind),
  }
}

export function parseReconciliationUnit(raw: unknown, path: string, kind?: ReconciliationKind): ReconciliationUnit {
  const r = rec(raw, path)
  return {
    unit: reqStrOrNull(r, 'unit', path),
    unitState: oneOf(r.unitState, `${path}.unitState`, RECONCILIATION_UNIT_STATES),
    ...parseMeasures(r, path, kind),
  }
}

export function parseReconciliationSummary(raw: unknown, path: string, kind?: ReconciliationKind): ReconciliationSummary {
  const r = rec(raw, path)
  if (!('unitState' in r)) throw new ValidationError(`${path}.unitState`, 'unitState or null')
  const unitState = r.unitState === null ? null : oneOf(r.unitState, `${path}.unitState`, RECONCILIATION_UNIT_STATES)
  return {
    ...parseMeasures(r, path, kind),
    byUnit: arr(r.byUnit, `${path}.byUnit`, (entry, p) => parseReconciliationUnit(entry, p, kind)),
    unitState,
    unit: reqStrOrNull(r, 'unit', path),
    stockAt: reqStrOrNull(r, 'stockAt', path),
    evidenceAt: reqStrOrNull(r, 'evidenceAt', path),
    missingHeaderRows: nonNegativeInt(r.missingHeaderRows, `${path}.missingHeaderRows`),
    unknownStatusRows: nonNegativeInt(r.unknownStatusRows, `${path}.unknownStatusRows`),
    cancelledRows: nonNegativeInt(r.cancelledRows, `${path}.cancelledRows`),
    documentOnlyKeys: nonNegativeInt(r.documentOnlyKeys, `${path}.documentOnlyKeys`),
    documentOnlyRows: nonNegativeInt(r.documentOnlyRows, `${path}.documentOnlyRows`),
    unmappedRows: nonNegativeInt(r.unmappedRows, `${path}.unmappedRows`),
    gaps: strArr(r.gaps, `${path}.gaps`),
  }
}

export function parseReconciliationRow(raw: unknown, path: string, kind?: ReconciliationKind, groupBy?: ReconciliationGroup): ReconciliationRow {
  const r = rec(raw, path)
  const sourceAccount = str(r.sourceAccount, `${path}.sourceAccount`)
  const sku = str(r.sku, `${path}.sku`)
  if (!isExactReconciliationToken(sourceAccount)) throw new ValidationError(`${path}.sourceAccount`, 'exact non-empty string')
  if (!isExactReconciliationToken(sku)) throw new ValidationError(`${path}.sku`, 'exact non-empty string')
  const warehouseId = reqStrOrNull(r, 'warehouseId', path)
  if (groupBy === 'sku' && warehouseId !== null) throw new ValidationError(`${path}.warehouseId`, 'null for sku grouping')
  if (groupBy === 'warehouse' && !isExactReconciliationToken(warehouseId)) throw new ValidationError(`${path}.warehouseId`, 'exact warehouseId')
  if (kind === 'fba' && (warehouseId === null || !(FBA_RECONCILIATION_WAREHOUSE_IDS as readonly string[]).includes(warehouseId))) {
    throw new ValidationError(`${path}.warehouseId`, 'one of 21|22|37|38')
  }
  return {
    sourceAccount, warehouseId, sku,
    unit: reqStrOrNull(r, 'unit', path),
    stockMissing: bool(r.stockMissing, `${path}.stockMissing`),
    stockAt: reqStrOrNull(r, 'stockAt', path),
    evidenceAt: reqStrOrNull(r, 'evidenceAt', path),
    evidenceRows: nonNegativeInt(r.evidenceRows, `${path}.evidenceRows`),
    missingHeaderRows: nonNegativeInt(r.missingHeaderRows, `${path}.missingHeaderRows`),
    incompleteRows: nonNegativeInt(r.incompleteRows, `${path}.incompleteRows`),
    unknownStatusRows: nonNegativeInt(r.unknownStatusRows, `${path}.unknownStatusRows`),
    cancelledRows: nonNegativeInt(r.cancelledRows, `${path}.cancelledRows`),
    gaps: strArr(r.gaps, `${path}.gaps`),
    erpQuantity: reqDecOrNull(r, 'erpQuantity', path),
    observedQuantity: reqDecOrNull(r, 'observedQuantity', path),
    difference: reqDecOrNull(r, 'difference', path),
    positiveGap: reqDecOrNull(r, 'positiveGap', path),
    excess: reqDecOrNull(r, 'excess', path),
    ...parseStageQuantities(r, path, kind),
  }
}

export function parseReconciliationResponse(
  raw: unknown,
  expectedKind?: ReconciliationKind,
  expectedGroupBy?: ReconciliationGroup,
): ReconciliationResponse {
  const r = rec(raw, '$')
  const kind = oneOf(r.kind, '$.kind', RECONCILIATION_KINDS)
  if (expectedKind !== undefined && kind !== expectedKind) throw new ValidationError('$.kind', expectedKind)
  const groupBy = oneOf(r.groupBy, '$.groupBy', RECONCILIATION_GROUPS)
  if (kind === 'fba' && groupBy === 'sku') throw new ValidationError('$.groupBy', 'warehouse for fba')
  if (expectedGroupBy !== undefined && groupBy !== expectedGroupBy) throw new ValidationError('$.groupBy', expectedGroupBy)
  const coverage = oneOf(r.coverage, '$.coverage', ['observedOnly'] as const)
  const total = nonNegativeInt(r.total, '$.total')
  const page = int(r.page, '$.page')
  const pageSize = int(r.pageSize, '$.pageSize')
  if (page < 1) throw new ValidationError('$.page', 'integer >= 1')
  if (pageSize < 1 || pageSize > MAX_RECONCILIATION_PAGE_KEYS) throw new ValidationError('$.pageSize', 'integer 1..100')
  const summary = parseReconciliationSummary(r.summary, '$.summary', kind)
  const rows = arr(r.rows, '$.rows', (entry, p) => parseReconciliationRow(entry, p, kind, groupBy))
  return { kind, groupBy, coverage, total, page, pageSize, summary, rows }
}

export function fetchReconciliation(query: ReconciliationQuery, signal: AbortSignal): Promise<ReconciliationResponse> {
  return getJson(
    INVENTORY_RECONCILIATION_PATH,
    {
      query: {
        kind: query.kind,
        groupBy: query.groupBy,
        sourceAccount: query.sourceAccount,
        warehouseId: query.warehouseId,
        sku: query.sku,
        gapsOnly: query.gapsOnly,
        page: query.page,
        pageSize: query.pageSize,
      },
      signal,
    },
    (raw) => parseReconciliationResponse(raw, query.kind, query.groupBy),
  )
}

export function fetchReconciliationPage(body: ReconciliationPageRequest, signal: AbortSignal): Promise<ReconciliationResponse> {
  if (
    !(RECONCILIATION_KINDS as readonly string[]).includes(body.kind) ||
    !(RECONCILIATION_GROUPS as readonly string[]).includes(body.groupBy) ||
    (body.kind === 'fba' && body.groupBy === 'sku') ||
    !Array.isArray(body.keys) ||
    body.keys.length < 1 ||
    body.keys.length > MAX_RECONCILIATION_PAGE_KEYS ||
    !body.keys.every((k) => k !== null && typeof k === 'object' && isValidReconciliationKey(body.kind, body.groupBy, k))
  ) {
    return Promise.reject(
      new ApiError('http', 'Invalid inventory page keys.', 400, 'Invalid inventory page keys.', 'Invalid inventory page keys.'),
    )
  }
  return postJson(
    INVENTORY_RECONCILIATION_PAGE_PATH,
    {
      body: {
        kind: body.kind,
        groupBy: body.groupBy,
        keys: body.keys.map((k) => ({ sourceAccount: k.sourceAccount, warehouseId: k.warehouseId, sku: k.sku })),
      },
      signal,
    },
    (raw) => parseReconciliationResponse(raw, body.kind, body.groupBy),
  )
}
