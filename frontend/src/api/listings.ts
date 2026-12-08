// Listing adapter (read-only; local API exists for list queries).
import { endpoints } from './endpoints'
import { getJson } from './http'
import {
  arr,
  decOrNull,
  echoMatching,
  intOrNull,
  parseItemEnvelope,
  parseListEnvelope,
  parseOptionSet,
  rec,
  str,
  strOrNull,
  type Parser,
} from './validate'
import type {
  Listing,
  ListingGroup,
  ListingGroupResponse,
  ListingOptions,
  ListingQuery,
  ListingRequest,
  ListingResponse,
  ListingsResponse,
} from '../types/listings'

export const parseListing: Parser<Listing> = (raw, path) => {
  const r = rec(raw, path)
  const s = (key: string) => strOrNull(r[key], `${path}.${key}`)
  const d = (key: string) => decOrNull(r[key], `${path}.${key}`)
  return {
    listingId: str(r.listingId, `${path}.listingId`),
    asin: s('asin'),
    parentAsin: s('parentAsin'),
    sku: s('sku'),
    msku: s('msku'),
    fnsku: s('fnsku'),
    title: s('title'),
    imageUrl: s('imageUrl'),
    brand: s('brand'),
    category: s('category'),
    owner: s('owner'),
    productOwner: s('productOwner'),
    status: s('status'),
    fulfillment: s('fulfillment'),
    currency: s('currency'),
    price: d('price'),
    stock: intOrNull(r.stock, `${path}.stock`),
    stockSnapshotDate: s('stockSnapshotDate'),
    fees: d('fees'),
    length: d('length'),
    width: d('width'),
    height: d('height'),
    dimensionUnit: s('dimensionUnit'),
    weight: d('weight'),
    weightUnit: s('weightUnit'),
    avgUnits7: d('avgUnits7'),
    avgUnits15: d('avgUnits15'),
    avgUnits30: d('avgUnits30'),
    rating: d('rating'),
    reviewCount: intOrNull(r.reviewCount, `${path}.reviewCount`),
    siteId: str(r.siteId, `${path}.siteId`),
    shopId: str(r.shopId, `${path}.shopId`),
    groupId: s('groupId'),
  }
}

const parseGroup: Parser<ListingGroup> = (raw, path) => {
  const r = rec(raw, path)
  return {
    groupId: str(r.groupId, `${path}.groupId`),
    snapshotDate: strOrNull(r.snapshotDate, `${path}.snapshotDate`),
    parentAsin: strOrNull(r.parentAsin, `${path}.parentAsin`),
    relationSource: str(r.relationSource, `${path}.relationSource`),
    members: arr(r.members, `${path}.members`, parseListing),
  }
}

import { capabilityOf, conversionOf, enforceConversion } from './conversion'

export function fetchListingOptions(_params: null, signal: AbortSignal): Promise<ListingOptions> {
  return getJson(endpoints.listings.options, { signal }, (raw) => {
    const r = rec(raw, '$')
    return {
      owners: parseOptionSet(r.owners, '$.owners'),
      statuses: parseOptionSet(r.statuses, '$.statuses'),
      sites: parseOptionSet(r.sites, '$.sites'),
      conversion: capabilityOf(r),
      asOf: strOrNull(r.asOf, '$.asOf'),
    }
  })
}

export function fetchListings(query: ListingQuery, signal: AbortSignal): Promise<ListingsResponse> {
  // Query parameter names are a contract PROPOSAL (API_CONTRACT.md section 6); the parent confirms them (DQ-02).
  // Filters the source does not support are disabled in the UI via the options response (DQ-04); the server echo
  // (queryEcho) shows what was actually applied. Empty values are not sent.
  return getJson(
    endpoints.listings.list,
    {
      query: {
        displayCurrency: query.displayCurrency,
        text: query.text,
        asin: query.asin,
        sku: query.sku,
        owner: query.owner,
        status: query.status,
        siteId: query.siteId,
        page: query.page,
        pageSize: query.pageSize,
      },
      signal,
    },
    (raw) => {
      const response = { ...parseListEnvelope(raw, parseListing, echoMatching(query)), conversion: conversionOf(raw) }
      enforceConversion(
        response.conversion,
        query.displayCurrency,
        response.rows.map((row, i) => ({ path: `$.rows[${i}].currency`, currency: row.currency })),
      )
      return response
    },
  )
}

export function fetchListing(req: ListingRequest, signal: AbortSignal): Promise<ListingResponse> {
  return getJson(endpoints.listings.item(req.listingId), { query: { displayCurrency: req.displayCurrency }, signal }, (raw) => {
    const response = { ...parseItemEnvelope(raw, parseListing, echoMatching({ listingId: req.listingId })), conversion: conversionOf(raw) }
    enforceConversion(response.conversion, req.displayCurrency, response.item ? [{ path: '$.item.currency', currency: response.item.currency }] : [])
    return response
  })
}

export function fetchListingGroup(req: ListingRequest, signal: AbortSignal): Promise<ListingGroupResponse> {
  return getJson(endpoints.listings.group(req.listingId), { query: { displayCurrency: req.displayCurrency }, signal }, (raw) => {
    const response = { ...parseItemEnvelope(raw, parseGroup, echoMatching({ listingId: req.listingId })), conversion: conversionOf(raw) }
    enforceConversion(
      response.conversion,
      req.displayCurrency,
      (response.item?.members ?? []).map((member, i) => ({ path: `$.item.members[${i}].currency`, currency: member.currency })),
    )
    return response
  })
}
