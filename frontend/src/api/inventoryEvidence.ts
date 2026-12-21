// Inventory document & shipment evidence adapter (server seam: backend/Modules/InventoryEvidenceQueries.cs,
// views: 0049 mart.inventory_shipment_lines & 0051 mart.inventory_purchase_lines).
// Read-only GET /api/inventory/evidence. Decimal strings and null quantities are preserved as-is; missing is never zero.
import { getJson } from './http'
import { arr, bool, decOrNull, int, oneOf, rec, str, strArr, strOrNull, ValidationError, type Parser } from './validate'

export const INVENTORY_EVIDENCE_PATH = '/inventory/evidence'

export const INVENTORY_EVIDENCE_KINDS = ['order', 'plan', 'delivery', 'shipment'] as const
export type InventoryEvidenceKind = (typeof INVENTORY_EVIDENCE_KINDS)[number]

export const PURCHASE_EVIDENCE_KINDS = ['order', 'plan', 'delivery'] as const
export type PurchaseEvidenceKind = (typeof PURCHASE_EVIDENCE_KINDS)[number]

export const SHIPMENT_WAREHOUSE_IDS = ['21', '22', '37', '38'] as const
export type ShipmentWarehouseId = (typeof SHIPMENT_WAREHOUSE_IDS)[number]

export const SHIPMENT_BUCKETS = ['active', 'pending', 'closed', 'unknown'] as const
export type ShipmentBucket = (typeof SHIPMENT_BUCKETS)[number]

export const SHIPMENT_STAGES = ['arrived', 'shipped', 'unknown'] as const
export type ShipmentStage = (typeof SHIPMENT_STAGES)[number]

export type InventoryEvidenceCoverage = 'observedOnly'

export const EVIDENCE_PAGE_SIZES = [25, 50, 100] as const
export const DEFAULT_EVIDENCE_PAGE_SIZE = 50

export const INVENTORY_EVIDENCE_GROUPS = ['warehouse', 'sku'] as const
export type InventoryEvidenceGroup = (typeof INVENTORY_EVIDENCE_GROUPS)[number]

export interface InventoryEvidenceQuery {
  sourceAccount: string
  warehouseId?: string | null
  groupBy?: InventoryEvidenceGroup
  sku: string
  kind: InventoryEvidenceKind
  page?: number
  pageSize?: number
}

/** Exact detail keys projected by 0051_inventory_purchase_stages.sql (plan / order / delivery & 129 linkOnly). */
export interface PurchaseLineDetail {
  documentId: string | null
  missingHeader: boolean
  status: string | null
  statusName: string | null
  lineStatus: string | null
  lineStatusName: string | null
  supplierCode: string | null
  supplierName: string | null
  createdAt: string | null
  planCode: string | null
  poCode: string | null
  poItemId: string | null
  batchCode: string | null
  deliveryCode: string | null
  planQuantity: string | null
  convertedQuantity: string | null
  unconvertedQuantity: string | null
  orderedQuantity: string | null
  deliveredQuantity: string | null
  receivedQuantity: string | null
  undeliveredQuantity: string | null
  deliveredNotReceivedQuantity: string | null
  unInboundQuantity: string | null
  balanceQuantity: string | null
  expectDeliveryDate: string | null
  planExpectDeliveryDate: string | null
  delayExpectDeliveryDate: string | null
  deliveryDate: string | null
  shipmentDate: string | null
  receiptDate: string | null
  unstableLineId: boolean
  linkOnly: boolean
  gaps: string[]
}

/** Exact detail keys projected by 0049_inventory_shipment_lines.sql (FBA shipment). */
export interface ShipmentLineDetail {
  shipmentId: string | null
  warehouseId: string | null
  id: string | null
  sku: string | null
  status: string | null
  bucket: ShipmentBucket
  quantityShipped: string | null
  quantityReceived: string | null
  inTransit: string | null
  overReceived: string | null
  closedShortage: string | null
  closedOverReceived: string | null
  deliveryCode: string | null
  confirmShipmentDate: string | null
  expectArrivalDate: string | null
  actualArrivalDate: string | null
  receivingAt: string | null
  stage: ShipmentStage
  gaps: string[]
}

export interface PurchaseEvidenceRow {
  kind: PurchaseEvidenceKind
  warehouseId: string | null
  documentCode: string
  lineId: string
  observedAt: string | null
  detail: PurchaseLineDetail
}

export interface ShipmentEvidenceRow {
  kind: 'shipment'
  warehouseId: string | null
  documentCode: string
  lineId: string
  observedAt: string | null
  detail: ShipmentLineDetail
}

export type InventoryEvidenceRow = PurchaseEvidenceRow | ShipmentEvidenceRow

export interface ShipmentEvidenceSummary {
  active: number
  pending: number
  closed: number
  unknown: number
  inTransit: string | null
  overReceived: string | null
  missingActiveQuantities: number
}

export interface InventoryEvidenceResponse<R extends InventoryEvidenceRow = InventoryEvidenceRow> {
  rows: R[]
  total: number
  page: number
  pageSize: number
  groupBy: InventoryEvidenceGroup
  warehouseId: string | null
  coverage: InventoryEvidenceCoverage
  unmappedRows: number
  summary: ShipmentEvidenceSummary | null
}

/** True only when an order row carries a verified stable PO item key (never an unstable batch ordinal or 129 link). */
export function hasStableOrderLineKey(row: PurchaseEvidenceRow): boolean {
  return (
    row.kind === 'order' &&
    !row.detail.unstableLineId &&
    !row.detail.linkOnly &&
    row.documentCode.trim().length > 0 &&
    row.lineId.trim().length > 0 &&
    !row.lineId.startsWith('batch:') &&
    !row.lineId.startsWith('129:') &&
    !row.detail.gaps.includes('unstableLineId') &&
    !row.detail.gaps.includes('unresolved129Link')
  )
}

/** Strict line-level relation: never assumes a delivery belongs to an order line from SKU or PO code alone. */
export function matchesOrderDeliveryLine(orderRow: PurchaseEvidenceRow, deliveryRow: PurchaseEvidenceRow): boolean {
  return (
    hasStableOrderLineKey(orderRow) &&
    deliveryRow.kind === 'delivery' &&
    deliveryRow.detail.poCode !== null &&
    deliveryRow.detail.poCode === orderRow.documentCode &&
    deliveryRow.detail.poItemId !== null &&
    deliveryRow.detail.poItemId === orderRow.lineId
  )
}

function nonNegativeInt(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 0) throw new ValidationError(path, 'non-negative integer')
  return n
}

function boolDefaultFalse(value: unknown, path: string): boolean {
  if (value === undefined || value === null) return false
  return bool(value, path)
}

function parseBucket(value: unknown, path: string): ShipmentBucket {
  if (value === null || value === undefined) return 'unknown'
  const text = str(value, path)
  return (SHIPMENT_BUCKETS as readonly string[]).includes(text) ? (text as ShipmentBucket) : 'unknown'
}

function parseStage(value: unknown, path: string): ShipmentStage {
  if (value === null || value === undefined) return 'unknown'
  const text = str(value, path)
  return (SHIPMENT_STAGES as readonly string[]).includes(text) ? (text as ShipmentStage) : 'unknown'
}

export const parsePurchaseLineDetail: Parser<PurchaseLineDetail> = (raw, path) => {
  const r = rec(raw, path)
  const s = (key: string): string | null => strOrNull(r[key], `${path}.${key}`)
  const d = (key: string): string | null => decOrNull(r[key], `${path}.${key}`)
  const gaps = r.gaps === undefined || r.gaps === null ? [] : strArr(r.gaps, `${path}.gaps`)
  const missingHeader =
    r.missingHeader === undefined || r.missingHeader === null
      ? gaps.includes('missingHeader')
      : bool(r.missingHeader, `${path}.missingHeader`)
  return {
    documentId: s('documentId'),
    missingHeader,
    status: s('status'),
    statusName: s('statusName'),
    lineStatus: s('lineStatus'),
    lineStatusName: s('lineStatusName'),
    supplierCode: s('supplierCode'),
    supplierName: s('supplierName'),
    createdAt: s('createdAt'),
    planCode: s('planCode'),
    poCode: s('poCode'),
    poItemId: s('poItemId'),
    batchCode: s('batchCode'),
    deliveryCode: s('deliveryCode'),
    planQuantity: d('planQuantity'),
    convertedQuantity: d('convertedQuantity'),
    unconvertedQuantity: d('unconvertedQuantity'),
    orderedQuantity: d('orderedQuantity'),
    deliveredQuantity: d('deliveredQuantity'),
    receivedQuantity: d('receivedQuantity'),
    undeliveredQuantity: d('undeliveredQuantity'),
    deliveredNotReceivedQuantity: d('deliveredNotReceivedQuantity'),
    unInboundQuantity: d('unInboundQuantity'),
    balanceQuantity: d('balanceQuantity'),
    expectDeliveryDate: s('expectDeliveryDate'),
    planExpectDeliveryDate: s('planExpectDeliveryDate'),
    delayExpectDeliveryDate: s('delayExpectDeliveryDate'),
    deliveryDate: s('deliveryDate'),
    shipmentDate: s('shipmentDate'),
    receiptDate: s('receiptDate'),
    unstableLineId: boolDefaultFalse(r.unstableLineId, `${path}.unstableLineId`),
    linkOnly: boolDefaultFalse(r.linkOnly, `${path}.linkOnly`),
    gaps,
  }
}

export const parseShipmentLineDetail: Parser<ShipmentLineDetail> = (raw, path) => {
  const r = rec(raw, path)
  const s = (key: string): string | null => strOrNull(r[key], `${path}.${key}`)
  const d = (key: string): string | null => decOrNull(r[key], `${path}.${key}`)
  return {
    shipmentId: s('shipmentId'),
    warehouseId: s('warehouseId'),
    id: s('id'),
    sku: s('sku'),
    status: s('status'),
    bucket: parseBucket(r.bucket, `${path}.bucket`),
    quantityShipped: d('quantityShipped'),
    quantityReceived: d('quantityReceived'),
    inTransit: d('inTransit'),
    overReceived: d('overReceived'),
    closedShortage: d('closedShortage'),
    closedOverReceived: d('closedOverReceived'),
    deliveryCode: s('deliveryCode'),
    confirmShipmentDate: s('confirmShipmentDate'),
    expectArrivalDate: s('expectArrivalDate'),
    actualArrivalDate: s('actualArrivalDate'),
    receivingAt: s('receivingAt'),
    stage: parseStage(r.stage, `${path}.stage`),
    gaps: r.gaps === undefined || r.gaps === null ? [] : strArr(r.gaps, `${path}.gaps`),
  }
}

export function parseInventoryEvidenceRow(
  raw: unknown,
  path: string,
  expectedKind?: InventoryEvidenceKind,
): InventoryEvidenceRow {
  const r = rec(raw, path)
  const kind = oneOf(r.kind, `${path}.kind`, INVENTORY_EVIDENCE_KINDS)
  if (expectedKind !== undefined && kind !== expectedKind) {
    throw new ValidationError(`${path}.kind`, expectedKind)
  }
  const warehouseId = strOrNull(r.warehouseId, `${path}.warehouseId`)
  const documentCode = str(r.documentCode, `${path}.documentCode`)
  const lineId = str(r.lineId, `${path}.lineId`)
  const observedAt = strOrNull(r.observedAt, `${path}.observedAt`)
  if (kind === 'shipment') {
    return {
      kind,
      warehouseId,
      documentCode,
      lineId,
      observedAt,
      detail: parseShipmentLineDetail(r.detail, `${path}.detail`),
    }
  }
  return {
    kind,
    warehouseId,
    documentCode,
    lineId,
    observedAt,
    detail: parsePurchaseLineDetail(r.detail, `${path}.detail`),
  }
}

export const parseShipmentEvidenceSummary: Parser<ShipmentEvidenceSummary> = (raw, path) => {
  const r = rec(raw, path)
  return {
    active: nonNegativeInt(r.active, `${path}.active`),
    pending: nonNegativeInt(r.pending, `${path}.pending`),
    closed: nonNegativeInt(r.closed, `${path}.closed`),
    unknown: nonNegativeInt(r.unknown, `${path}.unknown`),
    inTransit: decOrNull(r.inTransit, `${path}.inTransit`),
    overReceived: decOrNull(r.overReceived, `${path}.overReceived`),
    missingActiveQuantities: nonNegativeInt(r.missingActiveQuantities, `${path}.missingActiveQuantities`),
  }
}

export function parseInventoryEvidenceResponse(
  raw: unknown,
  expectedKind?: InventoryEvidenceKind,
  expectedGroupBy?: InventoryEvidenceGroup,
): InventoryEvidenceResponse {
  const r = rec(raw, '$')
  const total = nonNegativeInt(r.total, '$.total')
  const page = int(r.page, '$.page')
  const pageSize = int(r.pageSize, '$.pageSize')
  if (page < 1 || page > 100000) throw new ValidationError('$.page', 'integer 1..100000')
  if (pageSize < 1 || pageSize > 100) throw new ValidationError('$.pageSize', 'integer 1..100')
  const groupBy: InventoryEvidenceGroup =
    r.groupBy === undefined || r.groupBy === null
      ? (expectedGroupBy ?? 'warehouse')
      : oneOf(r.groupBy, '$.groupBy', INVENTORY_EVIDENCE_GROUPS)
  if (expectedGroupBy !== undefined && groupBy !== expectedGroupBy) {
    throw new ValidationError('$.groupBy', expectedGroupBy)
  }
  const warehouseId = strOrNull(r.warehouseId, '$.warehouseId')
  if (groupBy === 'sku' && warehouseId !== null) {
    throw new ValidationError('$.warehouseId', 'null for sku grouping')
  }
  const coverage = oneOf(r.coverage, '$.coverage', ['observedOnly'] as const)
  const unmappedRows = nonNegativeInt(r.unmappedRows, '$.unmappedRows')
  const rows = arr(r.rows, '$.rows', (entry, p) => parseInventoryEvidenceRow(entry, p, expectedKind))
  if (groupBy === 'sku' && (expectedKind === 'shipment' || rows.some((entry) => entry.kind === 'shipment'))) {
    throw new ValidationError('$.groupBy', 'warehouse for shipment')
  }
  let summary: ShipmentEvidenceSummary | null
  if (expectedKind === 'shipment') {
    summary = parseShipmentEvidenceSummary(r.summary, '$.summary')
  } else if (expectedKind !== undefined) {
    if (r.summary !== null && r.summary !== undefined) {
      throw new ValidationError('$.summary', 'null for purchase evidence')
    }
    summary = null
  } else {
    summary = r.summary === null || r.summary === undefined ? null : parseShipmentEvidenceSummary(r.summary, '$.summary')
  }
  return { rows, total, page, pageSize, groupBy, warehouseId, coverage, unmappedRows, summary }
}

export function fetchInventoryEvidence(
  params: InventoryEvidenceQuery,
  signal?: AbortSignal,
): Promise<InventoryEvidenceResponse> {
  const effectiveSignal = signal ?? new AbortController().signal
  const isSkuGroup =
    params.groupBy === 'sku' ||
    (params.groupBy === undefined &&
      params.kind !== 'shipment' &&
      (params.warehouseId === null || params.warehouseId === undefined))
  const groupBy: InventoryEvidenceGroup | undefined = isSkuGroup ? 'sku' : params.groupBy
  return getJson(
    INVENTORY_EVIDENCE_PATH,
    {
      query: {
        sourceAccount: params.sourceAccount,
        warehouseId: isSkuGroup ? undefined : (params.warehouseId ?? undefined),
        groupBy,
        sku: params.sku,
        kind: params.kind,
        page: params.page,
        pageSize: params.pageSize,
      },
      signal: effectiveSignal,
    },
    (raw) => parseInventoryEvidenceResponse(raw, params.kind, groupBy),
  )
}
