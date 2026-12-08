// Products read-only API client using the shared HTTP transport and strict shape validators.
// Preserves session/401 handling, AbortSignal cancellation, and explicit unavailable vs empty separation.
import { ApiError, getJson, toApiError, type QueryParams } from './http'
import {
  ValidationError,
  arr,
  bool,
  decOrNull,
  int,
  oneOf,
  rec,
  str,
  strArr,
  type Parser,
  type Rec,
} from './validate'
import type {
  ProductCategoryOption,
  ProductCategorySku,
  ProductDataMeta,
  ProductDataStatus,
  ProductDetailResponse,
  ProductFiltersResponse,
  ProductListing,
  ProductListingStatus,
  ProductListingsRequest,
  ProductListingsResponse,
  ProductOperatorCount,
  ProductOption,
  ProductOverviewResponse,
  ProductPageSize,
  ProductSalesRange,
  ProductSiteCount,
  ProductStatusFilter,
} from '../types/products'

const PRODUCT_DATA_STATUSES: readonly ProductDataStatus[] = ['ready', 'partial', 'empty']
const PRODUCT_STATUS_FILTERS: readonly ProductStatusFilter[] = ['all', 'onsale', 'offsale']
const PRODUCT_LISTING_STATUSES: readonly ProductListingStatus[] = ['onsale', 'offsale', 'unknown']
const PRODUCT_PAGE_SIZES: readonly ProductPageSize[] = [20, 50, 100]
const FBA_SOURCE_LITERAL = 'mart.fba_inventory_current.available' as const
const SALES_METRIC_LITERAL = 'daily_average' as const
const MAX_PRODUCTS_PAGE = 100_000

export type ProductFailureKind = 'unavailable' | 'notFound' | 'invalidRequest' | 'error'

export interface ProductRequestFailure {
  kind: ProductFailureKind
  status: number | null
  code: string | null
  serverMessage: string | null
  apiError: ApiError
}

export function isProductAbortError(caught: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true
  if (caught instanceof ApiError && caught.kind === 'aborted') return true
  return caught instanceof DOMException && caught.name === 'AbortError'
}

export function toProductFailure(caught: unknown): ProductRequestFailure {
  const err = toApiError(caught)
  const serverMessage = pickServerMessage(err.detail, err.reason)
  if (err.kind === 'unavailable' || err.status === 503 || err.code === 'DATA_UNAVAILABLE') {
    return { kind: 'unavailable', status: err.status, code: err.code, serverMessage, apiError: err }
  }
  if (err.status === 404 || err.code === 'LISTING_NOT_FOUND') {
    return { kind: 'notFound', status: err.status, code: err.code, serverMessage, apiError: err }
  }
  if (err.status === 400 || err.code === 'INVALID_REQUEST' || err.code === 'STATUS_MAPPING_UNAVAILABLE') {
    return { kind: 'invalidRequest', status: err.status, code: err.code, serverMessage, apiError: err }
  }
  return { kind: 'error', status: err.status, code: err.code, serverMessage, apiError: err }
}

function pickServerMessage(detail: string | null, reason: string | null): string | null {
  if (detail && detail.trim().length > 0) return detail.trim()
  if (reason && reason.trim().length > 0 && reason !== detail) return reason.trim()
  return null
}

function nonEmptyStr(value: unknown, path: string): string {
  const text = str(value, path)
  if (text.length === 0) throw new ValidationError(path, 'non-empty string')
  return text
}

function explicitStrOrNull(value: unknown, path: string): string | null {
  if (value === undefined) throw new ValidationError(path, 'string or null')
  if (value === null) return null
  return str(value, path)
}

function dec(value: unknown, path: string): string {
  if (value === null || value === undefined) throw new ValidationError(path, 'decimal string')
  const parsed = decOrNull(value, path)
  if (parsed === null) throw new ValidationError(path, 'decimal string')
  return parsed
}

function explicitDecOrNull(value: unknown, path: string): string | null {
  if (value === undefined) throw new ValidationError(path, 'decimal string or null')
  if (value === null) return null
  return decOrNull(value, path)
}

function parsePageSize(value: unknown, path: string): ProductPageSize {
  const n = int(value, path)
  if (n !== 20 && n !== 50 && n !== 100) {
    throw new ValidationError(path, '20 | 50 | 100')
  }
  return n
}

export function parseProductDataMeta(r: Rec, path: string): ProductDataMeta {
  return {
    status: oneOf(r.status, `${path}.status`, PRODUCT_DATA_STATUSES),
    publishedAt: explicitStrOrNull(r.publishedAt, `${path}.publishedAt`),
    warnings: strArr(r.warnings, `${path}.warnings`),
    statusMappingAvailable: bool(r.statusMappingAvailable, `${path}.statusMappingAvailable`),
  }
}

const parseProductOption: Parser<ProductOption> = (raw, path) => {
  const r = rec(raw, path)
  return {
    value: str(r.value, `${path}.value`),
    label: str(r.label, `${path}.label`),
  }
}

const parseProductCategoryOption: Parser<ProductCategoryOption> = (raw, path) => {
  const r = rec(raw, path)
  return {
    value: str(r.value, `${path}.value`),
    label: str(r.label, `${path}.label`),
    parentValue: str(r.parentValue, `${path}.parentValue`),
  }
}

const parseProductSalesRange: Parser<ProductSalesRange> = (raw, path) => {
  const r = rec(raw, path)
  return {
    startDate: nonEmptyStr(r.startDate, `${path}.startDate`),
    endDate: nonEmptyStr(r.endDate, `${path}.endDate`),
    missingDates: strArr(r.missingDates, `${path}.missingDates`),
  }
}

const parseProductCategorySku: Parser<ProductCategorySku> = (raw, path) => {
  const r = rec(raw, path)
  return {
    key: nonEmptyStr(r.key, `${path}.key`),
    label: str(r.label, `${path}.label`),
    skuCount: dec(r.skuCount, `${path}.skuCount`),
    shareRatio: explicitDecOrNull(r.shareRatio, `${path}.shareRatio`),
  }
}

const parseProductOperatorCount: Parser<ProductOperatorCount> = (raw, path) => {
  const r = rec(raw, path)
  return {
    key: nonEmptyStr(r.key, `${path}.key`),
    operatorName: str(r.operatorName, `${path}.operatorName`),
    onSaleCount: explicitDecOrNull(r.onSaleCount, `${path}.onSaleCount`),
  }
}

const parseProductSiteCount: Parser<ProductSiteCount> = (raw, path) => {
  const r = rec(raw, path)
  return {
    key: nonEmptyStr(r.key, `${path}.key`),
    siteLabel: str(r.siteLabel, `${path}.siteLabel`),
    onSaleCount: explicitDecOrNull(r.onSaleCount, `${path}.onSaleCount`),
  }
}

export function parseProductOverviewResponse(raw: unknown): ProductOverviewResponse {
  const r = rec(raw, '$')
  const fbaSource = str(r.fbaSource, '$.fbaSource')
  if (fbaSource !== FBA_SOURCE_LITERAL) {
    throw new ValidationError('$.fbaSource', FBA_SOURCE_LITERAL)
  }
  return {
    ...parseProductDataMeta(r, '$'),
    asinTotal: dec(r.asinTotal, '$.asinTotal'),
    listingTotal: dec(r.listingTotal, '$.listingTotal'),
    onSaleListingTotal: explicitDecOrNull(r.onSaleListingTotal, '$.onSaleListingTotal'),
    offSaleListingTotal: explicitDecOrNull(r.offSaleListingTotal, '$.offSaleListingTotal'),
    fbaSellableTotal: explicitDecOrNull(r.fbaSellableTotal, '$.fbaSellableTotal'),
    fbaPublishedAt: explicitStrOrNull(r.fbaPublishedAt, '$.fbaPublishedAt'),
    fbaSource: FBA_SOURCE_LITERAL,
    sales30dTotal: explicitDecOrNull(r.sales30dTotal, '$.sales30dTotal'),
    salesRange: parseProductSalesRange(r.salesRange, '$.salesRange'),
    totalSkuCount: dec(r.totalSkuCount, '$.totalSkuCount'),
    categoriesBySku: arr(r.categoriesBySku, '$.categoriesBySku', parseProductCategorySku),
    operatorsOnSale: arr(r.operatorsOnSale, '$.operatorsOnSale', parseProductOperatorCount),
    sitesOnSale: arr(r.sitesOnSale, '$.sitesOnSale', parseProductSiteCount),
  }
}

export function parseProductFiltersResponse(raw: unknown): ProductFiltersResponse {
  const r = rec(raw, '$')
  return {
    ...parseProductDataMeta(r, '$'),
    sites: arr(r.sites, '$.sites', parseProductOption),
    shops: arr(r.shops, '$.shops', parseProductOption),
    operators: arr(r.operators, '$.operators', parseProductOption),
    developers: arr(r.developers, '$.developers', parseProductOption),
    categoryL1: arr(r.categoryL1, '$.categoryL1', parseProductOption),
    categoryL2: arr(r.categoryL2, '$.categoryL2', parseProductCategoryOption),
  }
}

export const parseProductListing: Parser<ProductListing> = (raw, path) => {
  const r = rec(raw, path)
  return {
    id: nonEmptyStr(r.id, `${path}.id`),
    imageUrl: explicitStrOrNull(r.imageUrl, `${path}.imageUrl`),
    productName: explicitStrOrNull(r.productName, `${path}.productName`),
    asin: explicitStrOrNull(r.asin, `${path}.asin`),
    sku: explicitStrOrNull(r.sku, `${path}.sku`),
    fnsku: explicitStrOrNull(r.fnsku, `${path}.fnsku`),
    categoryName: explicitStrOrNull(r.categoryName, `${path}.categoryName`),
    site: explicitStrOrNull(r.site, `${path}.site`),
    store: explicitStrOrNull(r.store, `${path}.store`),
    avgUnits7d: explicitDecOrNull(r.avgUnits7d, `${path}.avgUnits7d`),
    avgUnits15d: explicitDecOrNull(r.avgUnits15d, `${path}.avgUnits15d`),
    avgUnits30d: explicitDecOrNull(r.avgUnits30d, `${path}.avgUnits30d`),
    ratingStar: explicitDecOrNull(r.ratingStar, `${path}.ratingStar`),
    ratingCount: explicitDecOrNull(r.ratingCount, `${path}.ratingCount`),
    salePrice: explicitDecOrNull(r.salePrice, `${path}.salePrice`),
    currency: explicitStrOrNull(r.currency, `${path}.currency`),
    fbaQuantity: explicitDecOrNull(r.fbaQuantity, `${path}.fbaQuantity`),
    status: oneOf(r.status, `${path}.status`, PRODUCT_LISTING_STATUSES),
    rawStatus: explicitStrOrNull(r.rawStatus, `${path}.rawStatus`),
    statusLabel: str(r.statusLabel, `${path}.statusLabel`),
    salesManager: explicitStrOrNull(r.salesManager, `${path}.salesManager`),
    productManager: explicitStrOrNull(r.productManager, `${path}.productManager`),
  }
}

export function parseProductListingsResponse(raw: unknown): ProductListingsResponse {
  const r = rec(raw, '$')
  const total = int(r.total, '$.total')
  if (total < 0) throw new ValidationError('$.total', 'non-negative integer')
  const page = int(r.page, '$.page')
  if (page < 1) throw new ValidationError('$.page', 'integer >= 1')
  const pageSize = parsePageSize(r.pageSize, '$.pageSize')
  const salesMetric = str(r.salesMetric, '$.salesMetric')
  if (salesMetric !== SALES_METRIC_LITERAL) {
    throw new ValidationError('$.salesMetric', SALES_METRIC_LITERAL)
  }
  return {
    ...parseProductDataMeta(r, '$'),
    rows: arr(r.rows, '$.rows', parseProductListing),
    total,
    page,
    pageSize,
    salesMetric: SALES_METRIC_LITERAL,
  }
}

export function parseProductDetailResponse(raw: unknown, expectedId?: string): ProductDetailResponse {
  const r = rec(raw, '$')
  const id = nonEmptyStr(r.id, '$.id')
  if (expectedId !== undefined && id !== expectedId) {
    throw new ValidationError('$.id', 'exact requested listing id')
  }
  return {
    ...parseProductDataMeta(r, '$'),
    id,
    fee: explicitDecOrNull(r.fee, '$.fee'),
    feeCurrency: explicitStrOrNull(r.feeCurrency, '$.feeCurrency'),
    feeSource: explicitStrOrNull(r.feeSource, '$.feeSource'),
    lengthInches: explicitDecOrNull(r.lengthInches, '$.lengthInches'),
    widthInches: explicitDecOrNull(r.widthInches, '$.widthInches'),
    heightInches: explicitDecOrNull(r.heightInches, '$.heightInches'),
    weightPounds: explicitDecOrNull(r.weightPounds, '$.weightPounds'),
    dimensionUnit: explicitStrOrNull(r.dimensionUnit, '$.dimensionUnit'),
    weightUnit: explicitStrOrNull(r.weightUnit, '$.weightUnit'),
    updatedAt: explicitStrOrNull(r.updatedAt, '$.updatedAt'),
  }
}

function normalizeDimensionParam(value: string | undefined, field: string): string | undefined {
  if (value === undefined || value === '') return undefined
  if (value === 'all') {
    throw new ApiError('invalid', `Dimension "${field}" must be omitted when empty, never literal "all"`)
  }
  return value
}

export function buildProductListingsQuery(params: ProductListingsRequest = {}): QueryParams {
  const status = params.status ?? 'all'
  if (!PRODUCT_STATUS_FILTERS.includes(status)) {
    throw new ApiError('invalid', `Invalid product status filter: ${String(status)}`)
  }
  const page = params.page ?? 1
  if (!Number.isInteger(page) || page < 1 || page > MAX_PRODUCTS_PAGE) {
    throw new ApiError('invalid', `Invalid product page: ${String(page)}`)
  }
  const pageSize = params.pageSize ?? 50
  if (!PRODUCT_PAGE_SIZES.includes(pageSize)) {
    throw new ApiError('invalid', `Invalid product pageSize: ${String(pageSize)}`)
  }

  const categoryL1 = normalizeDimensionParam(params.categoryL1, 'categoryL1')
  const categoryL2 = categoryL1 !== undefined ? normalizeDimensionParam(params.categoryL2, 'categoryL2') : undefined

  const query: QueryParams = { status }
  const site = normalizeDimensionParam(params.site, 'site')
  const shop = normalizeDimensionParam(params.shop, 'shop')
  const operator = normalizeDimensionParam(params.operator, 'operator')
  const developer = normalizeDimensionParam(params.developer, 'developer')

  if (site !== undefined) query.site = site
  if (shop !== undefined) query.shop = shop
  if (operator !== undefined) query.operator = operator
  if (developer !== undefined) query.developer = developer
  if (categoryL1 !== undefined) {
    query.categoryL1 = categoryL1
    if (categoryL2 !== undefined) query.categoryL2 = categoryL2
  }
  query.page = page
  query.pageSize = pageSize
  return query
}

export function fetchProductOverview(signal: AbortSignal): Promise<ProductOverviewResponse> {
  return getJson('/products/overview', { signal }, parseProductOverviewResponse)
}

export function fetchProductFilters(signal: AbortSignal): Promise<ProductFiltersResponse> {
  return getJson('/products/filters', { signal }, parseProductFiltersResponse)
}

export function fetchProductListings(params: ProductListingsRequest, signal: AbortSignal): Promise<ProductListingsResponse> {
  const query = buildProductListingsQuery(params)
  return getJson('/products/listings', { query, signal }, parseProductListingsResponse)
}

export function fetchProductDetail(id: string, signal: AbortSignal): Promise<ProductDetailResponse> {
  if (typeof id !== 'string' || id.length === 0) {
    return Promise.reject(new ApiError('invalid', 'Listing id is required'))
  }
  return getJson('/products/listings/detail', { query: { id }, signal }, (raw) => parseProductDetailResponse(raw, id))
}
