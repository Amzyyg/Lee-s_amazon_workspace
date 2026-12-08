// Shop adapter (read-only; local API exists).
import { endpoints } from './endpoints'
import { getJson } from './http'
import { arr, echoMatching, parseListEnvelope, parseOptionSet, rec, str, strOrNull, type Parser } from './validate'
import type { ShopOptions, ShopQuery, ShopRecord, ShopsResponse } from '../types/shops'

const parseShop: Parser<ShopRecord> = (raw, path) => {
  const r = rec(raw, path)
  return {
    shopId: str(r.shopId, `${path}.shopId`),
    shopName: str(r.shopName, `${path}.shopName`),
    siteId: str(r.siteId, `${path}.siteId`),
    country: str(r.country, `${path}.country`),
    marketId: str(r.marketId, `${path}.marketId`),
    sellerId: str(r.sellerId, `${path}.sellerId`),
    warehouseAssociations:
      r.warehouseAssociations === undefined
        ? []
        : arr(r.warehouseAssociations, `${path}.warehouseAssociations`, (v, p) => {
            const w = rec(v, p)
            return { warehouseId: str(w.warehouseId, `${p}.warehouseId`), name: strOrNull(w.name, `${p}.name`) }
          }),
    authorizationState: str(r.authorizationState, `${path}.authorizationState`),
  }
}

export function fetchShopOptions(_params: null, signal: AbortSignal): Promise<ShopOptions> {
  return getJson(endpoints.shops.options, { signal }, (raw) => {
    const r = rec(raw, '$')
    return {
      countries: parseOptionSet(r.countries, '$.countries'),
      authorizationStates: parseOptionSet(r.authorizationStates, '$.authorizationStates'),
      asOf: strOrNull(r.asOf, '$.asOf'),
    }
  })
}

export function fetchShops(query: ShopQuery, signal: AbortSignal): Promise<ShopsResponse> {
  // Query parameter names are a contract PROPOSAL (API_CONTRACT.md section 7); the parent confirms them against the
  // local shop API (DQ-02). Empty values are not sent.
  return getJson(
    endpoints.shops.list,
    {
      query: {
        text: query.text,
        country: query.country,
        authorizationState: query.authorizationState,
        page: query.page,
        pageSize: query.pageSize,
      },
      signal,
    },
    (raw) => parseListEnvelope(raw, parseShop, echoMatching(query)),
  )
}
