// FBA inventory table columns. Column order follows the approved design; group visibility comes from
// `ColumnGroupChooser` and every column is additionally gated by the server-owned `columns` list, so a
// column the source does not provide is never rendered as an empty shell.
import type { MetricGroupDef } from '../../config/metrics'
import type { MessageKey } from '../../i18n'
import type { FbaMode } from '../../types/inventory'

export type FbaCellKind = 'image' | 'product' | 'id' | 'text' | 'date' | 'tag' | 'quantity' | 'category' | 'timestamp'
export type FbaHeaderBand = 'stock' | 'erp' | 'shipment'
export type FbaReconStage = 'pendingShipment' | 'shippedNotArrived' | 'arrivedNotReceived' | 'unknownStage' | 'discrepancy'

export interface FbaColumnDef {
  /** Server `columns` presence key (the same string the API publishes). */
  key: string
  labelKey: MessageKey
  kind: FbaCellKind
  source: 'identity' | 'quantities' | 'row'
  /** Row field when it differs from `key`. */
  field?: string
  width?: number
  minWidth?: number
  align?: 'right'
  pinned?: boolean
  /**
   * Server sort field when it differs from `key`; `null` means the column is never sortable because no
   * published field orders the value the cell shows.
   */
  sortField?: string | null
  headerBand?: FbaHeaderBand
  reconStage?: FbaReconStage
  alwaysPresent?: boolean
}

export interface FbaGroupDef extends MetricGroupDef {
  defaultOn: boolean
}

/** Identity columns are always shown and are not part of the chooser. */
export const FBA_IDENTITY_GROUP = 'identity'

const IMAGE: FbaColumnDef = { key: 'image', labelKey: 'listing.image', kind: 'image', source: 'identity', field: 'imageUrl', width: 44, pinned: true, sortField: null }
// The cell shows the product name with the brand beneath it; only the primary line (`productName`) is ordered.
const PRODUCT_NAME: FbaColumnDef = { key: 'productName', labelKey: 'fba.column.product', kind: 'product', source: 'identity', minWidth: 200, pinned: true, sortField: 'productName' }
const SKU: FbaColumnDef = { key: 'sku', labelKey: 'listing.sku', kind: 'id', source: 'identity', minWidth: 130 }
const ASIN: FbaColumnDef = { key: 'asin', labelKey: 'listing.asin', kind: 'id', source: 'identity', minWidth: 112 }
const MSKU: FbaColumnDef = { key: 'msku', labelKey: 'listing.msku', kind: 'id', source: 'identity', minWidth: 130 }
const FNSKU: FbaColumnDef = { key: 'fnsku', labelKey: 'listing.fnsku', kind: 'id', source: 'identity', minWidth: 118 }
// The cell shows the warehouse name, so the header sorts on `warehouseName`.
const WAREHOUSE: FbaColumnDef = { key: 'warehouse', labelKey: 'fba.column.warehouse', kind: 'text', source: 'identity', field: 'warehouseName', minWidth: 130, sortField: 'warehouseName' }
const SOURCE_CREATED: FbaColumnDef = { key: 'sourceCreatedAt', labelKey: 'fba.column.sourceCreatedAt', kind: 'timestamp', source: 'row', minWidth: 150 }
const SOURCE_UPDATED: FbaColumnDef = { key: 'sourceUpdatedAt', labelKey: 'fba.column.sourceUpdatedAt', kind: 'timestamp', source: 'row', minWidth: 150 }

function quantity(key: string, labelKey: MessageKey, width = 92): FbaColumnDef {
  return { key, labelKey, kind: 'quantity', source: 'quantities', align: 'right', width }
}

function bandQuantity(key: string, labelKey: MessageKey, headerBand: FbaHeaderBand, width = 92): FbaColumnDef {
  return { key, labelKey, kind: 'quantity', source: 'quantities', align: 'right', width, headerBand }
}

function reconColumn(reconStage: FbaReconStage, width = 96): FbaColumnDef {
  return {
    key: reconStage,
    labelKey: 'fba.column.inbound',
    kind: 'quantity',
    source: 'quantities',
    align: 'right',
    width,
    sortField: null,
    headerBand: 'shipment',
    reconStage,
    alwaysPresent: true,
  }
}

const CURRENT_COLUMNS: readonly FbaColumnDef[] = [
  IMAGE,
  PRODUCT_NAME,
  SKU,
  { key: 'unit', labelKey: 'fba.column.unit', kind: 'tag', source: 'identity', width: 72, sortField: null, alwaysPresent: true },
  ASIN,
  MSKU,
  FNSKU,
  { key: 'region', labelKey: 'fba.column.region', kind: 'tag', source: 'identity', width: 72 },
  WAREHOUSE,
  bandQuantity('onHand', 'fba.column.onHand', 'stock', 88),
  bandQuantity('available', 'fba.column.available', 'stock', 92),
  bandQuantity('fcProcessing', 'fba.column.reserved', 'stock', 84),
  bandQuantity('fcTransfer', 'fba.column.fcTransfer', 'stock', 84),
  bandQuantity('unsellable', 'fba.column.unsellable', 'stock', 80),
  bandQuantity('reserved', 'fba.column.reserved', 'stock', 132),
  bandQuantity('goodAvailable', 'fba.column.available', 'stock', 92),
  bandQuantity('customerOrders', 'fba.column.reserved', 'stock', 104),
  bandQuantity('erpAwaitingOut', 'fba.column.erpAwaitingOut', 'erp', 96),
  bandQuantity('erpAwaitingShipment', 'fba.column.erpAwaitingShipment', 'erp', 96),
  bandQuantity('erpInboundShipped', 'fba.column.inbound', 'erp', 96),
  bandQuantity('erpInboundReceiving', 'fba.column.inbound', 'erp', 96),
  bandQuantity('inbound', 'fba.column.inbound', 'erp', 96),
  reconColumn('pendingShipment', 96),
  reconColumn('shippedNotArrived', 96),
  reconColumn('arrivedNotReceived', 96),
  reconColumn('unknownStage', 98),
  reconColumn('discrepancy', 128),
  // Inventory-age bucket quantities; the header is the day range. Sorting follows the server `sortableFields`.
  quantity('age0To30', 'fba.column.age0To30', 96),
  quantity('age31To60', 'fba.column.age31To60', 96),
  quantity('age61To90', 'fba.column.age61To90', 96),
  quantity('age91To180', 'fba.column.age91To180', 100),
  quantity('ageOver180', 'fba.column.ageOver180', 96),
  // The cell shows the dictionary name; no published field orders by it, so this header never sorts.
  { key: 'category', labelKey: 'fba.column.category', kind: 'category', source: 'identity', minWidth: 190, sortField: null },
  { key: 'owner', labelKey: 'fba.column.productManager', kind: 'text', source: 'identity', field: 'ownerName', minWidth: 110, sortField: 'owner' },
  { key: 'productState', labelKey: 'fba.column.productState', kind: 'text', source: 'identity', minWidth: 96 },
  SOURCE_CREATED,
  SOURCE_UPDATED,
]

const DAILY_COLUMNS: readonly FbaColumnDef[] = [
  { key: 'reportDate', labelKey: 'fba.column.reportDate', kind: 'date', source: 'row', width: 96, pinned: true },
  { key: 'country', labelKey: 'fba.column.country', kind: 'tag', source: 'identity', width: 76 },
  PRODUCT_NAME,
  ASIN,
  MSKU,
  SKU,
  FNSKU,
  { key: 'sourceMsku', labelKey: 'fba.column.sourceMsku', kind: 'id', source: 'identity', minWidth: 130 },
  WAREHOUSE,
  { key: 'disposition', labelKey: 'fba.column.disposition', kind: 'tag', source: 'identity', width: 104 },
  quantity('startingBalance', 'fba.column.startingBalance', 104),
  quantity('endingBalance', 'fba.column.endingBalance', 104),
  quantity('receipts', 'fba.column.receipts'),
  quantity('customerShipments', 'fba.column.customerShipments', 116),
  quantity('customerReturns', 'fba.column.customerReturns', 108),
  quantity('vendorReturns', 'fba.column.vendorReturns', 104),
  quantity('warehouseTransfers', 'fba.column.warehouseTransfers', 120),
  quantity('found', 'fba.column.found'),
  quantity('lost', 'fba.column.lost'),
  quantity('damaged', 'fba.column.damaged'),
  quantity('disposed', 'fba.column.disposed'),
  quantity('otherEvents', 'fba.column.otherEvents', 100),
  quantity('unknownEvents', 'fba.column.unknownEvents', 108),
  quantity('inTransitBetweenWarehouses', 'fba.column.inTransitBetweenWarehouses', 132),
  SOURCE_CREATED,
  SOURCE_UPDATED,
]

const MOVEMENT_COLUMNS: readonly FbaColumnDef[] = [
  { key: 'reportDate', labelKey: 'fba.column.reportDate', kind: 'date', source: 'row', width: 96, pinned: true },
  { key: 'eventType', labelKey: 'fba.column.eventType', kind: 'tag', source: 'row', width: 120 },
  PRODUCT_NAME,
  ASIN,
  MSKU,
  SKU,
  FNSKU,
  { key: 'sourceMsku', labelKey: 'fba.column.sourceMsku', kind: 'id', source: 'identity', minWidth: 130 },
  { key: 'country', labelKey: 'fba.column.country', kind: 'tag', source: 'identity', width: 76 },
  WAREHOUSE,
  { key: 'disposition', labelKey: 'fba.column.disposition', kind: 'tag', source: 'identity', width: 104 },
  quantity('quantity', 'fba.column.quantity'),
  quantity('reconciledQuantity', 'fba.column.reconciledQuantity', 108),
  quantity('unreconciledQuantity', 'fba.column.unreconciledQuantity', 108),
  { key: 'reason', labelKey: 'fba.column.reason', kind: 'text', source: 'row', minWidth: 150 },
  { key: 'referenceId', labelKey: 'fba.column.referenceId', kind: 'id', source: 'row', minWidth: 130 },
  { key: 'fulfillmentCenter', labelKey: 'fba.column.fulfillmentCenter', kind: 'text', source: 'row', minWidth: 130 },
  SOURCE_CREATED,
  SOURCE_UPDATED,
]

export const FBA_COLUMNS: Record<FbaMode, readonly FbaColumnDef[]> = {
  current: CURRENT_COLUMNS,
  daily: DAILY_COLUMNS,
  movements: MOVEMENT_COLUMNS,
}

const CURRENT_GROUPS: readonly FbaGroupDef[] = [
  { key: 'stock', labelKey: 'fba.group.stock', defaultOn: true },
  { key: 'erp', labelKey: 'fba.group.erp', defaultOn: true },
  { key: 'shipment', labelKey: 'fba.group.quantity', defaultOn: true },
  { key: 'aging', labelKey: 'fba.group.aging', defaultOn: true },
  { key: 'stockDetail', labelKey: 'fba.group.stockDetail', defaultOn: false },
  { key: 'classification', labelKey: 'fba.group.classification', defaultOn: false },
  { key: 'snapshot', labelKey: 'fba.group.snapshot', defaultOn: false },
]

const DAILY_GROUPS: readonly FbaGroupDef[] = [
  { key: 'balance', labelKey: 'fba.group.balance', defaultOn: true },
  { key: 'movement', labelKey: 'fba.group.movement', defaultOn: true },
  { key: 'adjustment', labelKey: 'fba.group.adjustment', defaultOn: true },
  { key: 'other', labelKey: 'fba.group.other', defaultOn: true },
  { key: 'sourceTimes', labelKey: 'fba.group.sourceTimes', defaultOn: false },
]

const MOVEMENT_GROUPS: readonly FbaGroupDef[] = [
  { key: 'quantity', labelKey: 'fba.group.quantity', defaultOn: true },
  { key: 'context', labelKey: 'fba.group.context', defaultOn: true },
  { key: 'sourceTimes', labelKey: 'fba.group.sourceTimes', defaultOn: false },
]

export const FBA_GROUPS: Record<FbaMode, readonly FbaGroupDef[]> = {
  current: CURRENT_GROUPS,
  daily: DAILY_GROUPS,
  movements: MOVEMENT_GROUPS,
}

const CURRENT_GROUP_OF: Record<string, string> = {
  image: FBA_IDENTITY_GROUP,
  productName: FBA_IDENTITY_GROUP,
  sku: FBA_IDENTITY_GROUP,
  unit: FBA_IDENTITY_GROUP,
  asin: FBA_IDENTITY_GROUP,
  msku: FBA_IDENTITY_GROUP,
  fnsku: FBA_IDENTITY_GROUP,
  region: FBA_IDENTITY_GROUP,
  warehouse: FBA_IDENTITY_GROUP,
  onHand: 'stock',
  available: 'stock',
  fcProcessing: 'stock',
  fcTransfer: 'stock',
  unsellable: 'stock',
  reserved: 'stock',
  goodAvailable: 'stockDetail',
  customerOrders: 'stockDetail',
  erpAwaitingOut: 'erp',
  erpAwaitingShipment: 'erp',
  erpInboundShipped: 'erp',
  erpInboundReceiving: 'erp',
  inbound: 'erp',
  pendingShipment: 'shipment',
  shippedNotArrived: 'shipment',
  arrivedNotReceived: 'shipment',
  unknownStage: 'shipment',
  discrepancy: 'shipment',
  age0To30: 'aging',
  age31To60: 'aging',
  age61To90: 'aging',
  age91To180: 'aging',
  ageOver180: 'aging',
  category: 'classification',
  owner: 'classification',
  productState: 'classification',
  sourceCreatedAt: 'snapshot',
  sourceUpdatedAt: 'snapshot',
}

const DAILY_GROUP_OF: Record<string, string> = {
  reportDate: FBA_IDENTITY_GROUP,
  country: FBA_IDENTITY_GROUP,
  productName: FBA_IDENTITY_GROUP,
  sku: FBA_IDENTITY_GROUP,
  asin: FBA_IDENTITY_GROUP,
  msku: FBA_IDENTITY_GROUP,
  fnsku: FBA_IDENTITY_GROUP,
  sourceMsku: FBA_IDENTITY_GROUP,
  warehouse: FBA_IDENTITY_GROUP,
  disposition: FBA_IDENTITY_GROUP,
  startingBalance: 'balance',
  endingBalance: 'balance',
  receipts: 'movement',
  customerShipments: 'movement',
  customerReturns: 'movement',
  vendorReturns: 'movement',
  warehouseTransfers: 'movement',
  found: 'adjustment',
  lost: 'adjustment',
  damaged: 'adjustment',
  disposed: 'adjustment',
  otherEvents: 'other',
  unknownEvents: 'other',
  inTransitBetweenWarehouses: 'other',
  sourceCreatedAt: 'sourceTimes',
  sourceUpdatedAt: 'sourceTimes',
}

const MOVEMENT_GROUP_OF: Record<string, string> = {
  reportDate: FBA_IDENTITY_GROUP,
  eventType: FBA_IDENTITY_GROUP,
  productName: FBA_IDENTITY_GROUP,
  sku: FBA_IDENTITY_GROUP,
  asin: FBA_IDENTITY_GROUP,
  msku: FBA_IDENTITY_GROUP,
  fnsku: FBA_IDENTITY_GROUP,
  sourceMsku: FBA_IDENTITY_GROUP,
  country: FBA_IDENTITY_GROUP,
  warehouse: FBA_IDENTITY_GROUP,
  disposition: FBA_IDENTITY_GROUP,
  quantity: 'quantity',
  reconciledQuantity: 'quantity',
  unreconciledQuantity: 'quantity',
  reason: 'context',
  referenceId: 'context',
  fulfillmentCenter: 'context',
  sourceCreatedAt: 'sourceTimes',
  sourceUpdatedAt: 'sourceTimes',
}

const GROUP_OF: Record<FbaMode, Record<string, string>> = {
  current: CURRENT_GROUP_OF,
  daily: DAILY_GROUP_OF,
  movements: MOVEMENT_GROUP_OF,
}

export function groupOfColumn(mode: FbaMode, column: FbaColumnDef): string {
  return GROUP_OF[mode][column.key] ?? FBA_IDENTITY_GROUP
}

export function defaultGroupKeys(mode: FbaMode): string[] {
  return FBA_GROUPS[mode].filter((group) => group.defaultOn).map((group) => group.key)
}

/** Server sort field for a header, or null when the column must not offer sorting. */
export function sortFieldOf(column: FbaColumnDef): string | null {
  return column.sortField === undefined ? column.key : column.sortField
}

/** Textual values sort ascending first; quantities sort descending first. */
export function isTextualColumn(column: FbaColumnDef): boolean {
  return column.kind !== 'quantity'
}

/**
 * A cell value as published: decimal strings stay strings (never re-derived numbers) and a missing
 * value stays null so `ValueText` can render the missing state instead of a zero.
 */
export function columnValue(row: unknown, column: FbaColumnDef): string | null {
  const record = row as Record<string, unknown>
  const field = column.field ?? column.key
  if (column.source === 'row') {
    const value = record[field]
    return typeof value === 'string' ? value : null
  }
  const container = record[column.source] as Record<string, unknown> | undefined
  const value = container?.[field]
  return typeof value === 'string' ? value : null
}
