import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { ApiError } from '../src/api/http'
import { fetchListingGroup, fetchListings } from '../src/api/listings'
import { fetchShops } from '../src/api/shops'
import type { ListingQuery } from '../src/types/listings'
import type { ShopQuery } from '../src/types/shops'
import { itemBody, jsonResponse, listBody, stubFetch } from './helpers'

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

const signal = (): AbortSignal => new AbortController().signal

const listing = (overrides: Record<string, unknown> = {}) => ({
  listingId: 'SYN-L1',
  asin: 'SYN-ASIN',
  parentAsin: null,
  sku: null,
  msku: null,
  fnsku: null,
  title: null,
  imageUrl: null,
  brand: null,
  category: null,
  owner: null,
  productOwner: null,
  status: null,
  fulfillment: null,
  currency: null,
  price: null,
  stock: null,
  stockSnapshotDate: null,
  fees: null,
  length: null,
  width: null,
  height: null,
  dimensionUnit: null,
  weight: null,
  weightUnit: null,
  avgUnits7: null,
  avgUnits15: null,
  avgUnits30: null,
  rating: null,
  reviewCount: null,
  siteId: 'SYN-T1',
  shopId: 'SYN-S1',
  groupId: null,
  ...overrides,
})

describe('listings adapter (AC-LST-01/02/10/11)', () => {
  const query: ListingQuery = { text: 'syn', asin: '', sku: '', owner: '', status: '', siteId: 'SYN-T1', page: 2, pageSize: 25, displayCurrency: 'original' }

  it('sends only non-empty filters and paging; no create/edit verb exists', async () => {
    const stub = stubFetch(() => jsonResponse(listBody([listing()], query, { count: 4095, page: 2, pageSize: 25 })))
    restore = stub.restore
    const result = await fetchListings(query, signal())
    const url = stub.calls[0]?.url ?? ''
    assert.equal(stub.calls[0]?.method, 'GET')
    assert.ok(url.includes('text=syn'))
    assert.ok(url.includes('siteId=SYN-T1'))
    assert.ok(url.includes('page=2'))
    assert.equal(url.includes('asin='), false)
    assert.equal(result.count, 4095)
  })

  it('keeps missing fields null (not zero, not empty) and does not invent a stock snapshot date', async () => {
    const stub = stubFetch(() => jsonResponse(listBody([listing({ stock: 0, stockSnapshotDate: null })], query)))
    restore = stub.restore
    const result = await fetchListings(query, signal())
    const row = result.rows[0]
    assert.equal(row?.price, null)
    assert.equal(row?.rating, null)
    assert.equal(row?.avgUnits7, null)
    assert.equal(row?.stock, 0)
    assert.equal(row?.stockSnapshotDate, null)
  })

  it('shows what the server applied: an unsupported filter echoed as null is visible as dropped', async () => {
    const stub = stubFetch(() => jsonResponse(listBody([], { ...query, siteId: null })))
    restore = stub.restore
    const result = await fetchListings(query, signal())
    assert.equal(result.queryEcho.siteId, null)
  })

  it('rejects an echo that is missing a filter that was sent', async () => {
    const { siteId: _omit, ...withoutSite } = query
    const stub = stubFetch(() => jsonResponse(listBody([], withoutSite)))
    restore = stub.restore
    await assert.rejects(
      () => fetchListings(query, signal()),
      (error) => error instanceof ApiError && error.kind === 'invalid',
    )
  })

  it('group detail carries the source group identity and snapshot date', async () => {
    const group = { groupId: 'SYN-G1', snapshotDate: '2026-01-31', parentAsin: 'SYN-PARENT', relationSource: 'synthetic relation', members: [listing()] }
    const stub = stubFetch(() => jsonResponse(itemBody(group, { listingId: 'SYN-L1' })))
    restore = stub.restore
    const result = await fetchListingGroup({ listingId: 'SYN-L1', displayCurrency: 'original' }, signal())
    assert.equal(result.item?.groupId, 'SYN-G1')
    assert.equal(result.item?.snapshotDate, '2026-01-31')
    assert.equal(result.item?.members.length, 1)
  })

  it('rejects an invalid decimal price', async () => {
    const stub = stubFetch(() => jsonResponse(listBody([listing({ price: 12.5 })], query)))
    restore = stub.restore
    await assert.rejects(
      () => fetchListings(query, signal()),
      (error) => error instanceof ApiError && error.kind === 'invalid',
    )
  })
})

describe('shops adapter (AC-SHP-01..06)', () => {
  const query: ShopQuery = { text: '', country: 'SYN', authorizationState: '', page: 1, pageSize: 50 }
  const shop = {
    shopId: 'SYN-S1',
    shopName: 'Synthetic shop',
    siteId: 'SYN-T1',
    country: 'SYN',
    marketId: 'SYN-M1',
    sellerId: 'SYN-SELLER',
    warehouseAssociations: [{ warehouseId: 'SYN-W1', name: null }],
    authorizationState: 'authorized',
  }

  it('lists records keeping every identifier as a string', async () => {
    const stub = stubFetch(() => jsonResponse(listBody([shop], query, { count: 20 })))
    restore = stub.restore
    const result = await fetchShops(query, signal())
    assert.equal(stub.calls[0]?.method, 'GET')
    assert.ok(stub.calls[0]?.url.includes('country=SYN'))
    assert.equal(result.count, 20)
    assert.equal(result.rows[0]?.sellerId, 'SYN-SELLER')
    assert.equal(result.rows[0]?.warehouseAssociations[0]?.name, null)
  })

  it('rejects numeric identifiers (ids are strings)', async () => {
    const stub = stubFetch(() => jsonResponse(listBody([{ ...shop, marketId: 123 }], query)))
    restore = stub.restore
    await assert.rejects(
      () => fetchShops(query, signal()),
      (error) => error instanceof ApiError && error.kind === 'invalid',
    )
  })
})
