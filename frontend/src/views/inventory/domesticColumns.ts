// Domestic transit stock table columns. Same column contract as the FBA tabs (order, groups, cell kinds) but
// its own definitions: the quantity columns carry domestic labels, there is no region column, and every
// column is additionally gated by the server-owned `columns` list, so a column the source does not publish
// is never rendered as an empty shell.
//
// The quantity labels follow the source field names. Nothing here is derived, summed or renamed, and no
// FBA label (Inbound, In transit between warehouses) is reused for a domestic meaning.
import type { MessageKey } from '../../i18n'
import { FBA_IDENTITY_GROUP, type FbaColumnDef, type FbaGroupDef } from './fbaColumns'

const IMAGE: FbaColumnDef = { key: 'image', labelKey: 'listing.image', kind: 'image', source: 'identity', field: 'imageUrl', width: 44, pinned: true, sortField: null }
// The cell shows the product name with the brand beneath it; only the primary line (`productName`) is ordered.
const PRODUCT_NAME: FbaColumnDef = { key: 'productName', labelKey: 'fba.column.product', kind: 'product', source: 'identity', minWidth: 200, pinned: true, sortField: 'productName' }
const SKU: FbaColumnDef = { key: 'sku', labelKey: 'listing.sku', kind: 'id', source: 'identity', minWidth: 130 }
// The cell shows the warehouse name, so the header sorts on `warehouseName`.
const WAREHOUSE: FbaColumnDef = { key: 'warehouse', labelKey: 'fba.column.warehouse', kind: 'text', source: 'identity', field: 'warehouseName', minWidth: 130, sortField: 'warehouseName' }
// The SKU view reports one unit per group; the warehouse rows show their own. A blank unit stays blank.
const UNIT: FbaColumnDef = { key: 'unit', labelKey: 'domestic.column.unit', kind: 'text', source: 'identity', field: 'unit', minWidth: 76 }
const SOURCE_CREATED: FbaColumnDef = { key: 'sourceCreatedAt', labelKey: 'fba.column.sourceCreatedAt', kind: 'timestamp', source: 'row', minWidth: 150 }
const SOURCE_UPDATED: FbaColumnDef = { key: 'sourceUpdatedAt', labelKey: 'fba.column.sourceUpdatedAt', kind: 'timestamp', source: 'row', minWidth: 150 }

function quantity(key: string, labelKey: MessageKey, width = 92): FbaColumnDef {
  return { key, labelKey, kind: 'quantity', source: 'quantities', align: 'right', width }
}

export const DOMESTIC_OBSERVED_KEYS = [
  'undeliveredQuantity',
  'deliveredNotReceivedQuantity',
  'receivedQuantity',
  'positiveGap',
  'excess',
] as const

export type DomesticObservedKey = (typeof DOMESTIC_OBSERVED_KEYS)[number]

const OBSERVED_KEY_SET: ReadonlySet<string> = new Set(DOMESTIC_OBSERVED_KEYS)

export function isDomesticObservedColumn(column: FbaColumnDef): boolean {
  return OBSERVED_KEY_SET.has(column.key)
}

function observed(key: DomesticObservedKey, labelKey: MessageKey, width = 96): FbaColumnDef {
  return { key, labelKey, kind: 'quantity', source: 'row', align: 'right', width, sortField: null }
}

export const DOMESTIC_COLUMNS: readonly FbaColumnDef[] = [
  IMAGE,
  PRODUCT_NAME,
  SKU,
  WAREHOUSE,
  { key: 'owner', labelKey: 'domestic.column.owner', kind: 'text', source: 'identity', field: 'ownerName', minWidth: 104, sortField: 'owner' },
  quantity('inventoryQuantity', 'domestic.ws.colOnHand', 88),
  quantity('availableQuantity', 'domestic.column.available', 88),
  quantity('reservedQuantity', 'domestic.column.reserved', 88),
  quantity('defectiveQuantity', 'domestic.ws.colDefective', 84),
  quantity('plQuantity', 'domestic.ws.colErpPlan', 100),
  quantity('poQuantity', 'domestic.ws.colErpOrder', 100),
  quantity('purchaseQuantity', 'domestic.ws.colRefTotal', 96),
  observed('undeliveredQuantity', 'domestic.ws.colUndelivered', 98),
  observed('deliveredNotReceivedQuantity', 'domestic.ws.colAwaitingReceipt', 104),
  observed('receivedQuantity', 'domestic.ws.colReceived', 92),
  observed('positiveGap', 'domestic.ws.colPositiveGap', 98),
  observed('excess', 'domestic.ws.colExcess', 92),
  quantity('inboundQuantity', 'domestic.column.inbound', 96),
  quantity('reservedFCTransfer', 'domestic.column.fcTransfer', 112),
  quantity('erpInboundWorking', 'domestic.column.erpAwaitingOut', 116),
  quantity('erpInboundWaitShipped', 'domestic.column.erpAwaitingShipment', 120),
  // The cell shows the dictionary name; no published field orders by it, so this header never sorts.
  { key: 'category', labelKey: 'fba.column.category', kind: 'category', source: 'identity', minWidth: 190, sortField: null },
  { key: 'productState', labelKey: 'fba.column.productState', kind: 'text', source: 'identity', minWidth: 96 },
  SOURCE_CREATED,
  SOURCE_UPDATED,
]

/**
 * The SKU view shows the same columns plus the group's unit, placed next to the warehouse a reader compares.
 * One column set for parent and child rows keeps the warehouses of a SKU aligned; a column the server does
 * not publish stays invisible in both views.
 */
export const DOMESTIC_SKU_COLUMNS: readonly FbaColumnDef[] = DOMESTIC_COLUMNS.flatMap((column) =>
  column.key === 'warehouse' ? [UNIT, column] : [column],
)

export const DOMESTIC_GROUPS: readonly FbaGroupDef[] = [
  { key: 'stock', labelKey: 'domestic.ws.groupStock', defaultOn: true },
  { key: 'purchase', labelKey: 'domestic.ws.groupPurchase', defaultOn: true },
  { key: 'observed', labelKey: 'domestic.ws.groupObserved', defaultOn: true },
  { key: 'erpExtra', labelKey: 'domestic.ws.groupErpExtra', defaultOn: false },
  { key: 'classification', labelKey: 'fba.group.classification', defaultOn: false },
  { key: 'snapshot', labelKey: 'fba.group.snapshot', defaultOn: false },
]

const DOMESTIC_GROUP_OF: Record<string, string> = {
  image: FBA_IDENTITY_GROUP,
  productName: FBA_IDENTITY_GROUP,
  sku: FBA_IDENTITY_GROUP,
  unit: FBA_IDENTITY_GROUP,
  warehouse: FBA_IDENTITY_GROUP,
  owner: FBA_IDENTITY_GROUP,
  inventoryQuantity: 'stock',
  availableQuantity: 'stock',
  reservedQuantity: 'stock',
  defectiveQuantity: 'stock',
  plQuantity: 'purchase',
  poQuantity: 'purchase',
  purchaseQuantity: 'purchase',
  undeliveredQuantity: 'observed',
  deliveredNotReceivedQuantity: 'observed',
  receivedQuantity: 'observed',
  positiveGap: 'observed',
  excess: 'observed',
  inboundQuantity: 'erpExtra',
  reservedFCTransfer: 'erpExtra',
  erpInboundWorking: 'erpExtra',
  erpInboundWaitShipped: 'erpExtra',
  category: 'classification',
  productState: 'classification',
  sourceCreatedAt: 'snapshot',
  sourceUpdatedAt: 'snapshot',
}

export function groupOfDomesticColumn(column: FbaColumnDef): string {
  return DOMESTIC_GROUP_OF[column.key] ?? FBA_IDENTITY_GROUP
}

export function defaultDomesticGroupKeys(): string[] {
  return DOMESTIC_GROUPS.filter((group) => group.defaultOn).map((group) => group.key)
}
