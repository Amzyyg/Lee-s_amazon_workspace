// FBA inventory contracts (server seam: server/backend/Modules/FbaInventoryQueries.cs).
// All identifiers are strings. Quantities are decimal strings or null; a missing value is never 0.
// Nothing here is a total: `totals` and `comparison` are always null for this feature.
import type {
  Capability,
  DatePreset,
  DecimalString,
  Id,
  IsoDate,
  IsoTimestamp,
  ItemEnvelope,
  ListEnvelope,
  Option,
  OptionSet,
  SortSpec,
} from './common'

export type FbaMode = 'current' | 'daily' | 'movements'

export const FBA_MODES: readonly FbaMode[] = ['current', 'daily', 'movements']

/**
 * Exact identity carried across tabs. A null member imposes no constraint; the server ANDs the
 * supplied members. It is never turned into a text search.
 */
export interface FbaExactIdentity {
  sourceAccount: string | null
  warehouseId: string | null
  sku: string | null
  msku: string | null
  asin: string | null
  fnsku: string | null
  country: string | null
  disposition: string | null
}

/** Current stock only: any stock field > 0, or every stock field 0/null (negative rows stay under `all`). */
export type FbaStockPresence = 'all' | 'hasStock' | 'zeroOrMissing'

/** Movements only. */
export type FbaReconciliation = 'all' | 'unreconciled'

export interface FbaCurrentQuery {
  text: string
  /** Warehouse region (EU/UK). Never a ledger country. */
  regionIds: string[]
  warehouseIds: string[]
  categoryIds: string[]
  ownerIds: string[]
  stockPresence: FbaStockPresence
  /** Server-side order; null means the source default order. */
  sort: SortSpec | null
  page: number
  pageSize: number
}

export interface FbaLedgerQuery {
  preset: DatePreset
  startDate: IsoDate | ''
  endDate: IsoDate | ''
  /** Ledger country (CZ, DE, ...). Never a warehouse region. */
  countryIds: string[]
  warehouseIds: string[]
  dispositionIds: string[]
  eventTypes: string[]
  referenceIds: string[]
  reconciliation: FbaReconciliation
  exactIdentity: FbaExactIdentity
  /** Display context only (EU/UK). Never sent to the server and never a country filter. */
  carryRegion: string
  text: string
  /** Server-side order; null means the source default order. */
  sort: SortSpec | null
  page: number
  pageSize: number
}

/** One shared request body for the three modes; keys a mode does not support stay empty. */
export interface FbaQueryBody {
  exactIdentity: FbaExactIdentity
  sourceAccount: string | null
  regionIds: string[]
  countryIds: string[]
  warehouseIds: string[]
  categoryIds: string[]
  ownerIds: string[]
  dispositionIds: string[]
  text: string
  stockPresence: FbaStockPresence
  startDate: string
  endDate: string
  preset: DatePreset
  eventTypes: string[]
  referenceIds: string[]
  reconciliation: FbaReconciliation
  /** Only a server-declared sortable field is ever sent; null keeps the source default order. */
  sort: SortSpec | null
  page: number
  pageSize: number
}

export interface FbaCurrentIdentity {
  sourceAccount: string | null
  warehouseId: string | null
  warehouseName: string | null
  /** Warehouse region (EU/UK). Not a ledger country. */
  region: string | null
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

export interface FbaCurrentQuantities {
  available: DecimalString | null
  inbound: DecimalString | null
  reserved: DecimalString | null
  fcTransfer: DecimalString | null
  erpAwaitingOut: DecimalString | null
  erpAwaitingShipment: DecimalString | null
  onHand: DecimalString | null
  unsellable: DecimalString | null
  erpInboundShipped: DecimalString | null
  erpInboundReceiving: DecimalString | null
  fcProcessing: DecimalString | null
  customerOrders: DecimalString | null
  goodAvailable: DecimalString | null
  /**
   * Quantity per source inventory-age bucket (days). Bucket quantities only: there is no exact or average age.
   * null = not published (an API without the aging fields, or a missing source value); never 0.
   */
  age0To30: DecimalString | null
  age31To60: DecimalString | null
  age61To90: DecimalString | null
  age91To180: DecimalString | null
  ageOver180: DecimalString | null
}

export interface FbaCurrentRow {
  mode: 'current'
  rowKey: Id
  batchId: Id
  identity: FbaCurrentIdentity
  quantities: FbaCurrentQuantities
  sourceCreatedAt: string | null
  sourceUpdatedAt: string | null
  /** Publication time of the snapshot; not the source `updateTime`. */
  snapshotPublishedAt: IsoTimestamp | null
}

export interface FbaLedgerIdentity {
  sourceAccount: string | null
  warehouseId: string | null
  warehouseName: string | null
  /** Ledger country (CZ, DE, ...). Not a warehouse region. */
  country: string | null
  sku: string | null
  msku: string | null
  asin: string | null
  fnsku: string | null
  productName: string | null
  sourceMsku: string | null
  disposition: string | null
}

export interface FbaDailyQuantities {
  startingBalance: DecimalString | null
  endingBalance: DecimalString | null
  receipts: DecimalString | null
  customerShipments: DecimalString | null
  customerReturns: DecimalString | null
  vendorReturns: DecimalString | null
  warehouseTransfers: DecimalString | null
  found: DecimalString | null
  lost: DecimalString | null
  damaged: DecimalString | null
  disposed: DecimalString | null
  otherEvents: DecimalString | null
  unknownEvents: DecimalString | null
  inTransitBetweenWarehouses: DecimalString | null
}

export interface FbaDailyRow {
  mode: 'daily'
  rowKey: Id
  batchId: Id
  identity: FbaLedgerIdentity
  quantities: FbaDailyQuantities
  reportDate: IsoDate
  sourceCreatedAt: string | null
  sourceUpdatedAt: string | null
}

export interface FbaMovementQuantities {
  quantity: DecimalString | null
  reconciledQuantity: DecimalString | null
  unreconciledQuantity: DecimalString | null
}

export interface FbaMovementRow {
  mode: 'movements'
  rowKey: Id
  batchId: Id
  identity: FbaLedgerIdentity
  quantities: FbaMovementQuantities
  reportDate: IsoDate
  /** Raw source event type; there is no label map. */
  eventType: string
  reason: string | null
  referenceId: string | null
  fulfillmentCenter: string | null
  sourceCreatedAt: string | null
  sourceUpdatedAt: string | null
}

export type FbaRow = FbaCurrentRow | FbaDailyRow | FbaMovementRow

export type FbaListResponse<Row> = ListEnvelope<Row, FbaQueryBody> & {
  /** `<mode>:<dataset>:<orderedBatchIds>`; a change means the publication changed. */
  dataVersion: string
  batchIds: string[]
  /** Server-owned column presence list; a column absent here is not rendered. */
  columns: string[]
}

export interface FbaRowRequest {
  rowKey: Id
  dataVersion: string
}

export type FbaRowEcho = FbaRowRequest

export type FbaRowResponse<Row> = ItemEnvelope<Row, FbaRowEcho> & {
  columns: string[]
  dataVersion: string
}

/** Category option adds the published hierarchy to the shared option shape. */
export interface FbaCategoryOption extends Option {
  parentCode: string | null
  state: string | null
}

/** Deliberately not a bare OptionSet: the client builds a tree from the published hierarchy. */
export interface FbaCategorySet {
  state: 'available' | 'unavailable'
  options: FbaCategoryOption[]
  unavailableReason: string | null
}

export interface FbaModeOptions {
  asOf: IsoTimestamp | null
  /** Current tab only. */
  regions?: OptionSet
  /** Ledger tabs only. */
  countries?: OptionSet
  warehouses: OptionSet
  /** Current tab only. */
  owners?: OptionSet
  /** Ledger tabs only. */
  dispositions?: OptionSet
  /** Movements only. */
  eventTypes?: OptionSet
  /** Current tab only. */
  categories?: FbaCategorySet
  columns: string[]
  /** Server whitelist of sortable field names for this mode; headers sort only on these. */
  sortableFields: string[]
  capabilities: Capability[]
}

export interface FbaDateLimits {
  maxSpanDays: number
  /** Business today (Asia/Shanghai). */
  today: IsoDate
  /** The end date must be before this value. */
  endExclusiveDate: IsoDate
  defaultStartDate: IsoDate
  defaultEndDate: IsoDate
}

/** Options contract required by current-stock mode (satisfied by both `?mode=current` and full `FbaOptions`). */
export interface FbaCurrentOptions {
  modes: { current: FbaModeOptions }
  dateLimits: FbaDateLimits
  paging: { sizes: number[]; defaultSize: number }
  asOf: IsoTimestamp | null
}

/** Exact response of `GET /api/inventory/fba/options?mode=current`. */
export interface FbaScopedCurrentOptions extends FbaCurrentOptions {
  mode: 'current'
  scoped: true
}

export interface FbaOptions {
  modes: Record<FbaMode, FbaModeOptions>
  dateLimits: FbaDateLimits
  paging: { sizes: number[]; defaultSize: number }
  asOf: IsoTimestamp | null
}
