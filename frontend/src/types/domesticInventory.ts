// Domestic transit stock contracts (server seam: backend/Modules/DomesticInventoryQueries.cs).
// All identifiers are strings. Quantities are decimal strings or null; a missing value is never 0.
// Domestic transit stock is a separate stock position between purchasing and FBA: nothing here is a total,
// and no value is ever added to an FBA quantity or labelled as FBA in-transit.
import type {
  Capability,
  DecimalString,
  Id,
  IsoTimestamp,
  ListEnvelope,
  OptionSet,
  SortSpec,
} from './common'
import type { FbaCategorySet } from './inventory'

/** Any stock field > 0, or every stock field 0/null (negative rows stay under `all`). */
export type DomesticStockPresence = 'all' | 'hasStock' | 'zeroOrMissing'

/** Exact drill identity. A null member imposes no constraint; it is never turned into a text search. */
export interface DomesticExactIdentity {
  sourceAccount: string | null
  warehouseId: string | null
  sku: string | null
  msku: string | null
  asin: string | null
  fnsku: string | null
}

export interface DomesticQuery {
  text: string
  warehouseIds: string[]
  categoryIds: string[]
  ownerIds: string[]
  stockPresence: DomesticStockPresence
  /** Server-side order; null means the source default order. */
  sort: SortSpec | null
  page: number
  pageSize: number
}

/**
 * The only keys this read model accepts. A date range, a ledger country or region, a disposition, a
 * movement event, a reference id and a reconciliation state belong to other sources; the server rejects
 * them instead of approximating them from the snapshot, so they are never sent.
 */
export interface DomesticQueryBody {
  exactIdentity: DomesticExactIdentity
  sourceAccount: string | null
  warehouseIds: string[]
  categoryIds: string[]
  ownerIds: string[]
  text: string
  stockPresence: DomesticStockPresence
  sort: SortSpec | null
  page: number
  pageSize: number
}

export interface DomesticIdentity {
  sourceAccount: string | null
  warehouseId: string | null
  warehouseName: string | null
  /** Source `warehouseCountry`. Never a filter or a column: a domestic warehouse has no EU/UK region. */
  warehouseCountry: string | null
  sku: string | null
  msku: string | null
  asin: string | null
  fnsku: string | null
  productId: string | null
  productName: string | null
  imageUrl: string | null
  brandName: string | null
  categoryCode: string | null
  /** Dictionary name, else the source `categoryName`, else null. Never invented. */
  categoryName: string | null
  /** false = the code has no dictionary entry (still shown, tagged as unclassified). */
  categoryMatched: boolean | null
  categoryState: string | null
  ownerId: string | null
  ownerName: string | null
  productState: string | null
  unit: string | null
}

/**
 * The api_107 quantity columns under their source field names, which are the only documented meanings.
 * They are separate published balances: nothing here is derived, summed or renamed, and no FBA term is
 * reused for a domestic warehouse. A column absent from the server-owned `columns` list is not rendered.
 */
export interface DomesticQuantities {
  availableQuantity: DecimalString | null
  inboundQuantity: DecimalString | null
  reservedQuantity: DecimalString | null
  reservedFCTransfer: DecimalString | null
  erpInboundWorking: DecimalString | null
  erpInboundWaitShipped: DecimalString | null
  inventoryQuantity: DecimalString | null
  defectiveQuantity: DecimalString | null
  /** Independent purchase-related source quantities; not added to physical stock or each other. */
  poQuantity: DecimalString | null
  purchaseQuantity: DecimalString | null
  plQuantity: DecimalString | null
}

/**
 * The balance keys a SKU group reports, in the order the server publishes them. One entry per source
 * column; iterating this list never mixes two balances.
 */
export const DOMESTIC_QUANTITY_KEYS: readonly (keyof DomesticQuantities)[] = [
  'availableQuantity',
  'inventoryQuantity',
  'reservedQuantity',
  'reservedFCTransfer',
  'erpInboundWorking',
  'erpInboundWaitShipped',
  'inboundQuantity',
  'defectiveQuantity',
  'poQuantity',
  'purchaseQuantity',
  'plQuantity',
]

export interface DomesticRow {
  rowKey: Id
  batchId: Id
  identity: DomesticIdentity
  quantities: DomesticQuantities
  sourceCreatedAt: string | null
  sourceUpdatedAt: string | null
  /** Publication time of the snapshot; not the source `updateTime`. */
  snapshotPublishedAt: IsoTimestamp | null
}

export type DomesticListResponse = ListEnvelope<DomesticRow, DomesticQueryBody> & {
  /** `current:api_107:<orderedBatchIds>`; a change means the publication changed. */
  dataVersion: string
  batchIds: string[]
  /** Server-owned column presence list; a column absent here is not rendered. */
  columns: string[]
}

/**
 * One balance of a SKU group. `sum` is null when no matched row publishes the balance; `missing` counts the
 * matched rows whose value is null. `reported + missing` is the group's matched warehouse count, so a null
 * value is never shown as a zero and a group total is never implied by an absent one.
 */
export interface DomesticSkuTotal {
  sum: DecimalString | null
  reported: number
  missing: number
}

export type DomesticSkuTotals = Partial<Record<keyof DomesticQuantities, DomesticSkuTotal>>

/**
 * One (source account, SKU) group of the published snapshot. A name, image, brand or unit is present only
 * when every matched warehouse row agrees on it; otherwise it is null rather than picked from one row.
 * `unitConflict` means the matched rows publish more than one unit, so the per-balance sums are not one
 * comparable quantity.
 */
export interface DomesticSkuGroup {
  groupKey: Id
  sourceAccount: string | null
  sku: string | null
  productName: string | null
  imageUrl: string | null
  brandName: string | null
  unit: string | null
  unitConflict: boolean
  /** Matched warehouse rows in this group; the published grain is one row per account, warehouse and SKU. */
  warehouseCount: number
  totals: DomesticSkuTotals
  /** The matched rows themselves, so a parent and its children always describe one publication. */
  warehouses: DomesticRow[]
}

export type DomesticSkuListResponse = ListEnvelope<DomesticSkuGroup, DomesticQueryBody> & {
  dataVersion: string
  batchIds: string[]
  columns: string[]
}

/**
 * Top-level options (there are no per-mode option sets): domestic stock is one snapshot, and the warehouse
 * set is only the published domestic scope, never a client-side list.
 */
export interface DomesticOptions {
  asOf: IsoTimestamp | null
  warehouses: OptionSet
  owners: OptionSet
  categories: FbaCategorySet
  columns: string[]
  /** Server whitelist of sortable field names for warehouse rows; headers sort only on these. */
  sortableFields: string[]
  /** Server whitelist for SKU groups: the group columns and one sum per balance. */
  skuSortableFields: string[]
  capabilities: Capability[]
  paging: { sizes: number[]; defaultSize: number }
}
