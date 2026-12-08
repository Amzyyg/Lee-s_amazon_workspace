// FBA "Amazon inventory distribution" (亚马逊库存分布) wire types. Contract: backend/Modules/FbaDistributionContracts.cs
// (camelCase JSON). Quantities are decimal strings in the source stock unit (null = not reported, "0" = real zero);
// sellableShare is a JSON-number fraction or null. Main quantities are the CONFIRMED latest daily ending balance of one
// exact sourceAccount + warehouse pool: newer movements and in-transit are never added, current-stock values never fill.

export const FBD_LIST_STATES = ['complete', 'partial', 'empty', 'unavailable'] as const
export type FbdListState = (typeof FBD_LIST_STATES)[number]
export const FBD_PERIODS = ['snapshotDay', 'afterSnapshot'] as const
export type FbdPeriod = (typeof FBD_PERIODS)[number]
export const FBD_RECON_STATES = ['matched', 'difference', 'insufficient'] as const
export type FbdReconState = (typeof FBD_RECON_STATES)[number]

/** Server page sizes; default 50. */
export const FBD_PAGE_SIZES: readonly number[] = [25, 50, 100, 200]
export const FBD_DEFAULT_PAGE_SIZE = 50
export const FBD_TEXT_MAX = 200
/** Movement rows shown at most; the total and truncation flag come from the server. */
export const FBD_MOVEMENT_ROWS_MAX = 200

export interface FbdScope {
  sourceAccount: string
  warehouseId: string
  warehouseName: string | null
  /** Confirmed inventory day (latest daily-ledger day with balances); may be null in options. */
  reportDate: string | null
  latestMovementDate: string | null
  latestLedgerPublicationDate: string | null
  latestMovementPublicationDate: string | null
  ledgerPublishedAt: string | null
  movementPublishedAt: string | null
  /** Opaque; the list scope is authoritative (the options value is a hint only). */
  snapshotVersion: string
}

export interface FbdOptions {
  scopes: FbdScope[]
  generatedAt: string
  warnings: string[]
}

export interface FbdIdentity {
  sourceAccount: string
  warehouseId: string
  sku: string | null
  msku: string | null
  asin: string | null
  fnsku: string | null
  sourceMsku: string | null
}

export interface FbdCountry {
  /** Physical storage country of the stock (not a sales-market allocation); null = unspecified. */
  country: string | null
  sellable: string | null
  other: string | null
  total: string | null
  sellableShare: number | null
  ledgerRows: number
  hasMissingQuantities: boolean
}

export interface FbdProduct {
  /** Opaque exact identity key; sent back unchanged to the detail endpoint. */
  key: string
  identity: FbdIdentity
  productName: string | null
  sellable: string | null
  other: string | null
  total: string | null
  countries: FbdCountry[]
  hasMissingQuantities: boolean
}

export interface FbdTotals {
  sellable: string | null
  other: string | null
  total: string | null
  productCount: number
  countryCount: number
}

export interface FbdQueryEcho {
  sourceAccount: string
  warehouseId: string
  text: string
  page: number
  pageSize: number
}

export interface FbdList {
  scope: FbdScope
  queryEcho: FbdQueryEcho
  rows: FbdProduct[]
  totalRows: number
  /** All products matched by the search (not the current page). */
  totals: FbdTotals
  state: FbdListState
  warnings: string[]
  generatedAt: string
}

export interface FbdDetailEcho {
  sourceAccount: string
  warehouseId: string
  key: string
  snapshotVersion: string
}

export interface FbdLedgerEvidence {
  rowKey: string
  country: string | null
  disposition: string | null
  startingBalance: string | null
  endingBalance: string | null
  netChange: string | null
  flows: Record<string, string | null>
  inTransitBetweenWarehouses: string | null
}

export interface FbdMovementEvidence {
  rowKey: string
  reportDate: string
  period: FbdPeriod
  country: string | null
  disposition: string | null
  eventType: string | null
  quantity: string | null
  fulfillmentCenter: string | null
  referenceId: string | null
  reason: string | null
  reconciledQuantity: string | null
  unreconciledQuantity: string | null
}

export interface FbdReconciliation {
  country: string | null
  disposition: string | null
  startingBalance: string | null
  endingBalance: string | null
  ledgerNetChange: string | null
  movementNetChange: string | null
  difference: string | null
  state: FbdReconState
}

export interface FbdCoverage {
  startDate: string | null
  endDate: string | null
  expectedDays: number
  coveredDays: number
  missingDates: string[]
}

export interface FbdDetail {
  scope: FbdScope
  queryEcho: FbdDetailEcho
  identity: FbdIdentity
  ledger: FbdLedgerEvidence[]
  movements: FbdMovementEvidence[]
  reconciliation: FbdReconciliation[]
  movementCoverage: FbdCoverage
  totalMovementRows: number
  movementsTruncated: boolean
  warnings: string[]
  generatedAt: string
}

// ---- requests ----

export interface FbdListQuery {
  sourceAccount: string
  warehouseId: string
  text: string
  page: number
  pageSize: number
}

export interface FbdDetailQuery {
  sourceAccount: string
  warehouseId: string
  key: string
  snapshotVersion: string
}
