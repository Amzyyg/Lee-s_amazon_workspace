// Listing contracts (CONTENT_SCHEMA.md section 4). Opus-owned shape.
import type { DecimalString, Id, IsoDate, IsoTimestamp, ItemEnvelope, ListEnvelope, OptionSet } from './common'
import type { Conversion, ConversionCapability, DisplayCurrency } from './currency'

export interface ListingQuery {
  /** Requested money presentation; the response `conversion` block states what was really applied. */
  displayCurrency: DisplayCurrency
  text: string
  asin: string
  sku: string
  owner: string
  status: string
  siteId: string
  page: number
  pageSize: number
}

export interface Listing {
  listingId: Id
  asin: string | null
  parentAsin: string | null
  sku: string | null
  msku: string | null
  fnsku: string | null
  title: string | null
  imageUrl: string | null
  brand: string | null
  category: string | null
  owner: string | null
  productOwner: string | null
  status: string | null
  fulfillment: string | null
  currency: string | null
  price: DecimalString | null
  /** Snapshot quantity; never summed across days (AC-LST-11). */
  stock: number | null
  stockSnapshotDate: IsoDate | null
  fees: DecimalString | null
  length: DecimalString | null
  width: DecimalString | null
  height: DecimalString | null
  dimensionUnit: string | null
  weight: DecimalString | null
  weightUnit: string | null
  avgUnits7: DecimalString | null
  avgUnits15: DecimalString | null
  avgUnits30: DecimalString | null
  rating: DecimalString | null
  reviewCount: number | null
  siteId: Id
  shopId: Id
  groupId: Id | null
}

export type ListingsResponse = ListEnvelope<Listing, ListingQuery> & { conversion: Conversion | null }

/** Address of one listing detail / group request, with the requested money presentation. */
export interface ListingRequest {
  listingId: Id
  displayCurrency: DisplayCurrency
}

export type ListingResponse = ItemEnvelope<Listing, { listingId: Id }> & { conversion: Conversion | null }

export interface ListingGroup {
  groupId: Id
  snapshotDate: IsoDate | null
  parentAsin: string | null
  relationSource: string
  members: Listing[]
}

export type ListingGroupResponse = ItemEnvelope<ListingGroup, { listingId: Id }> & { conversion: Conversion | null }

/** Which filters the source supports (DQ-04). Unavailable option sets disable fields with reason. */
export interface ListingOptions {
  conversion: ConversionCapability
  owners: OptionSet
  statuses: OptionSet
  sites: OptionSet
  asOf: IsoTimestamp | null
}
