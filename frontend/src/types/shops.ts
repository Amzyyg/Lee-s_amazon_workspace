// Shop contracts (CONTENT_SCHEMA.md section 5). Opus-owned shape.
import type { Id, IsoTimestamp, ListEnvelope, OptionSet } from './common'

export interface WarehouseAssociation {
  warehouseId: Id
  name: string | null
}

export interface ShopRecord {
  shopId: Id
  shopName: string
  siteId: Id
  country: string
  marketId: Id
  sellerId: Id
  warehouseAssociations: WarehouseAssociation[]
  /** Display only; never editable (AC-SHP-06). */
  authorizationState: string
}

export interface ShopQuery {
  text: string
  country: string
  authorizationState: string
  page: number
  pageSize: number
}

export type ShopsResponse = ListEnvelope<ShopRecord, ShopQuery>

export interface ShopOptions {
  countries: OptionSet
  authorizationStates: OptionSet
  asOf: IsoTimestamp | null
}
