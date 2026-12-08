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

export const DOMESTIC_COLUMNS: readonly FbaColumnDef[] = [
  IMAGE,
  PRODUCT_NAME,
  SKU,
  { key: 'owner', labelKey: 'domestic.column.owner', kind: 'text', source: 'identity', field: 'ownerName', minWidth: 110, sortField: 'owner' },
  WAREHOUSE,
  quantity('poQuantity', 'domestic.column.poQuantity', 112),
  quantity('purchaseQuantity', 'domestic.column.purchaseQuantity', 104),
  quantity('availableQuantity', 'domestic.column.available'),
  quantity('inboundQuantity', 'domestic.column.inbound'),
  quantity('reservedQuantity', 'domestic.column.reserved'),
  quantity('reservedFCTransfer', 'domestic.column.fcTransfer'),
  quantity('erpInboundWorking', 'domestic.column.erpAwaitingOut', 104),
  quantity('erpInboundWaitShipped', 'domestic.column.erpAwaitingShipment', 116),
  quantity('inventoryQuantity', 'domestic.column.onHand'),
  quantity('defectiveQuantity', 'domestic.column.unsellable'),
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
  column.key === 'warehouse' ? [column, UNIT] : [column],
)

// Same concepts as the FBA groups, so the same labels apply; none of them mentions FBA transit.
export const DOMESTIC_GROUPS: readonly FbaGroupDef[] = [
  { key: 'stock', labelKey: 'fba.group.stock', defaultOn: true },
  { key: 'erp', labelKey: 'fba.group.erp', defaultOn: true },
  { key: 'stockDetail', labelKey: 'fba.group.stockDetail', defaultOn: false },
  { key: 'classification', labelKey: 'fba.group.classification', defaultOn: false },
  { key: 'snapshot', labelKey: 'fba.group.snapshot', defaultOn: false },
]

const DOMESTIC_GROUP_OF: Record<string, string> = {
  image: FBA_IDENTITY_GROUP,
  productName: FBA_IDENTITY_GROUP,
  sku: FBA_IDENTITY_GROUP,
  owner: FBA_IDENTITY_GROUP,
  warehouse: FBA_IDENTITY_GROUP,
  unit: FBA_IDENTITY_GROUP,
  poQuantity: 'erp',
  purchaseQuantity: 'erp',
  availableQuantity: 'stock',
  inboundQuantity: 'stock',
  reservedQuantity: 'stock',
  reservedFCTransfer: 'stock',
  erpInboundWorking: 'erp',
  erpInboundWaitShipped: 'erp',
  inventoryQuantity: 'stockDetail',
  defectiveQuantity: 'stockDetail',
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
