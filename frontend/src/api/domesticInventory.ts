// Domestic transit stock adapter (server seam: DomesticInventoryQueries.cs). Read-only options / query /
// SKU groups. There is no row-detail endpoint in this contract, so no row fetch exists here: a deep link to a
// row that is not on the loaded page is reported as such instead of being resolved from another endpoint.
import { endpoints } from './endpoints'
import { getJson, postJson } from './http'
import {
  arr,
  bool,
  decOrNull,
  echoMatching,
  int,
  parseListEnvelope,
  parseOption,
  parseOptionSet,
  rec,
  str,
  strArr,
  strOrNull,
  type Parser,
} from './validate'
import type { Capability } from '../types/common'
import { DOMESTIC_QUANTITY_KEYS } from '../types/domesticInventory'
import type { FbaCategoryOption, FbaCategorySet } from '../types/inventory'
import type {
  DomesticListResponse,
  DomesticOptions,
  DomesticQueryBody,
  DomesticRow,
  DomesticSkuGroup,
  DomesticSkuListResponse,
  DomesticSkuTotal,
  DomesticSkuTotals,
} from '../types/domesticInventory'

/** `categoryMatched` is published as a boolean; a missing value stays missing rather than becoming false. */
function boolOrNull(value: unknown, path: string): boolean | null {
  if (value === null || value === undefined) return null
  return bool(value, path)
}

const parseCategoryOption: Parser<FbaCategoryOption> = (raw, path) => {
  const option = parseOption(raw, path)
  const r = rec(raw, path)
  return { ...option, parentCode: strOrNull(r.parentCode, `${path}.parentCode`), state: strOrNull(r.state, `${path}.state`) }
}

const parseCategorySet: Parser<FbaCategorySet> = (raw, path) => {
  const r = rec(raw, path)
  return {
    state: str(r.state, `${path}.state`) === 'available' ? 'available' : 'unavailable',
    options: r.options === undefined ? [] : arr(r.options, `${path}.options`, parseCategoryOption),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

const parseCapability: Parser<Capability> = (raw, path) => {
  const r = rec(raw, path)
  return {
    key: str(r.key, `${path}.key`),
    available: bool(r.available, `${path}.available`),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

export const parseDomesticRow: Parser<DomesticRow> = (raw, path) => {
  const r = rec(raw, path)
  const identity = rec(r.identity, `${path}.identity`)
  const quantities = rec(r.quantities, `${path}.quantities`)
  const i = (key: string) => strOrNull(identity[key], `${path}.identity.${key}`)
  const q = (key: string) => decOrNull(quantities[key], `${path}.quantities.${key}`)
  return {
    rowKey: str(r.rowKey, `${path}.rowKey`),
    batchId: str(r.batchId, `${path}.batchId`),
    identity: {
      sourceAccount: i('sourceAccount'),
      warehouseId: i('warehouseId'),
      warehouseName: i('warehouseName'),
      // Read so the contract stays complete; it is never rendered, filtered or turned into a ledger country.
      warehouseCountry: i('warehouseCountry'),
      sku: i('sku'),
      msku: i('msku'),
      asin: i('asin'),
      fnsku: i('fnsku'),
      productId: i('productId'),
      productName: i('productName'),
      imageUrl: i('imageUrl'),
      brandName: i('brandName'),
      categoryCode: i('categoryCode'),
      categoryName: i('categoryName'),
      categoryMatched: boolOrNull(identity.categoryMatched, `${path}.identity.categoryMatched`),
      categoryState: i('categoryState'),
      ownerId: i('ownerId'),
      ownerName: i('ownerName'),
      productState: i('productState'),
      unit: i('unit'),
    },
    quantities: {
      availableQuantity: q('availableQuantity'),
      inboundQuantity: q('inboundQuantity'),
      reservedQuantity: q('reservedQuantity'),
      reservedFCTransfer: q('reservedFCTransfer'),
      erpInboundWorking: q('erpInboundWorking'),
      erpInboundWaitShipped: q('erpInboundWaitShipped'),
      inventoryQuantity: q('inventoryQuantity'),
      defectiveQuantity: q('defectiveQuantity'),
      poQuantity: q('poQuantity'),
      purchaseQuantity: q('purchaseQuantity'),
      plQuantity: q('plQuantity'),
    },
    sourceCreatedAt: strOrNull(r.sourceCreatedAt, `${path}.sourceCreatedAt`),
    sourceUpdatedAt: strOrNull(r.sourceUpdatedAt, `${path}.sourceUpdatedAt`),
    snapshotPublishedAt: strOrNull(r.snapshotPublishedAt, `${path}.snapshotPublishedAt`),
  }
}

const parseSkuTotal: Parser<DomesticSkuTotal> = (raw, path) => {
  const r = rec(raw, path)
  return {
    sum: decOrNull(r.sum, `${path}.sum`),
    reported: int(r.reported, `${path}.reported`),
    missing: int(r.missing, `${path}.missing`),
  }
}

/** Only the balance keys the server publishes are read; an absent balance stays absent, never a zero. */
const parseSkuTotals: Parser<DomesticSkuTotals> = (raw, path) => {
  const r = rec(raw, path)
  const totals: DomesticSkuTotals = {}
  for (const key of DOMESTIC_QUANTITY_KEYS) {
    if (r[key] !== undefined) totals[key] = parseSkuTotal(r[key], `${path}.${key}`)
  }
  return totals
}

export const parseDomesticSkuGroup: Parser<DomesticSkuGroup> = (raw, path) => {
  const r = rec(raw, path)
  return {
    groupKey: str(r.groupKey, `${path}.groupKey`),
    sourceAccount: strOrNull(r.sourceAccount, `${path}.sourceAccount`),
    sku: strOrNull(r.sku, `${path}.sku`),
    productName: strOrNull(r.productName, `${path}.productName`),
    imageUrl: strOrNull(r.imageUrl, `${path}.imageUrl`),
    brandName: strOrNull(r.brandName, `${path}.brandName`),
    unit: strOrNull(r.unit, `${path}.unit`),
    unitConflict: bool(r.unitConflict, `${path}.unitConflict`),
    warehouseCount: int(r.warehouseCount, `${path}.warehouseCount`),
    totals: parseSkuTotals(r.totals, `${path}.totals`),
    warehouses: arr(r.warehouses, `${path}.warehouses`, parseDomesticRow),
  }
}

export function fetchDomesticOptions(_params: null, signal: AbortSignal): Promise<DomesticOptions> {
  return getJson(endpoints.domesticInventory.options, { signal }, (raw) => {
    const r = rec(raw, '$')
    const paging = rec(r.paging, '$.paging')
    return {
      asOf: strOrNull(r.asOf, '$.asOf'),
      warehouses: parseOptionSet(r.warehouses, '$.warehouses'),
      owners: parseOptionSet(r.owners, '$.owners'),
      categories: parseCategorySet(r.categories, '$.categories'),
      columns: strArr(r.columns, '$.columns'),
      sortableFields: r.sortableFields === undefined ? [] : strArr(r.sortableFields, '$.sortableFields'),
      skuSortableFields: r.skuSortableFields === undefined ? [] : strArr(r.skuSortableFields, '$.skuSortableFields'),
      capabilities: r.capabilities === undefined ? [] : arr(r.capabilities, '$.capabilities', parseCapability),
      paging: { sizes: arr(paging.sizes, '$.paging.sizes', int), defaultSize: int(paging.defaultSize, '$.paging.defaultSize') },
    }
  })
}

/** The request body carries only the keys this read model honours; `queryEcho` must mirror it. */
export function fetchDomesticRows(params: { body: DomesticQueryBody }, signal: AbortSignal): Promise<DomesticListResponse> {
  return postJson(endpoints.domesticInventory.query, { body: params.body, signal }, (raw) => {
    const envelope = parseListEnvelope(raw, parseDomesticRow, echoMatching(params.body))
    const r = rec(raw, '$')
    return {
      ...envelope,
      dataVersion: str(r.dataVersion, '$.dataVersion'),
      batchIds: strArr(r.batchIds, '$.batchIds'),
      columns: strArr(r.columns, '$.columns'),
    }
  })
}

/** SKU groups of the same snapshot and the same filters; the group page, not the row page, is paginated. */
export function fetchDomesticSkuGroups(params: { body: DomesticQueryBody }, signal: AbortSignal): Promise<DomesticSkuListResponse> {
  return postJson(endpoints.domesticInventory.skus, { body: params.body, signal }, (raw) => {
    const envelope = parseListEnvelope(raw, parseDomesticSkuGroup, echoMatching(params.body))
    const r = rec(raw, '$')
    return {
      ...envelope,
      dataVersion: str(r.dataVersion, '$.dataVersion'),
      batchIds: strArr(r.batchIds, '$.batchIds'),
      columns: strArr(r.columns, '$.columns'),
    }
  })
}
