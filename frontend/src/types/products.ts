// Products module contracts aligned with docs/frontend-design/amazon-redesign/API-CONTRACT.md.
// Counts, amounts, and ratios remain decimal strings or explicit null; pagination fields are integers.

export type ProductsTabKey = 'overview' | 'listings'

export type ProductStatusFilter = 'all' | 'onsale' | 'offsale'

export type ProductDataStatus = 'ready' | 'partial' | 'empty'

export type ProductListingStatus = 'onsale' | 'offsale' | 'unknown'

export type ProductPageSize = 20 | 50 | 100

export type ProductErrorCode =
  | 'INVALID_REQUEST'
  | 'STATUS_MAPPING_UNAVAILABLE'
  | 'LISTING_NOT_FOUND'
  | 'DATA_UNAVAILABLE'

export interface ProductOption {
  value: string
  label: string
}

export interface ProductCategoryOption extends ProductOption {
  parentValue: string
}

export interface ProductDataMeta {
  status: ProductDataStatus
  publishedAt: string | null
  warnings: string[]
  /** True when status rules are enabled; unknown raw codes stay unknown. Never infer from stock. */
  statusMappingAvailable: boolean
}

export interface ProductSalesRange {
  startDate: string
  endDate: string
  missingDates: string[]
}

export interface ProductCategorySku {
  key: string
  label: string
  skuCount: string
  shareRatio: string | null
}

export interface ProductOperatorCount {
  key: string
  operatorName: string
  onSaleCount: string | null
}

export interface ProductSiteCount {
  key: string
  siteLabel: string
  onSaleCount: string | null
}

export interface ProductOverviewResponse extends ProductDataMeta {
  asinTotal: string
  listingTotal: string
  onSaleListingTotal: string | null
  offSaleListingTotal: string | null
  /** Available stock at warehouse grain, never summed across marketplace Listing quantities. */
  fbaSellableTotal: string | null
  fbaPublishedAt: string | null
  fbaSource: 'mart.fba_inventory_current.available'
  /** Actual sold units over the last 30 complete Asia/Shanghai dates, never money or daily-average multiplication. */
  sales30dTotal: string | null
  salesRange: ProductSalesRange
  totalSkuCount: string
  categoriesBySku: ProductCategorySku[]
  operatorsOnSale: ProductOperatorCount[]
  sitesOnSale: ProductSiteCount[]
}

export interface ProductFiltersResponse extends ProductDataMeta {
  sites: ProductOption[]
  shops: ProductOption[]
  operators: ProductOption[]
  developers: ProductOption[]
  categoryL1: ProductOption[]
  categoryL2: ProductCategoryOption[]
}

export interface ProductListingsRequest {
  status?: ProductStatusFilter
  site?: string
  shop?: string
  operator?: string
  developer?: string
  categoryL1?: string
  categoryL2?: string
  page?: number
  pageSize?: ProductPageSize
}

export interface ProductListing {
  /** Opaque canonical tuple identity (account + market + listing_id). Never regenerate on the client. */
  id: string
  imageUrl: string | null
  productName: string | null
  asin: string | null
  sku: string | null
  fnsku: string | null
  categoryName: string | null
  site: string | null
  store: string | null
  avgUnits7d: string | null
  avgUnits15d: string | null
  avgUnits30d: string | null
  ratingStar: string | null
  ratingCount: string | null
  salePrice: string | null
  currency: string | null
  fbaQuantity: string | null
  status: ProductListingStatus
  rawStatus: string | null
  statusLabel: string
  salesManager: string | null
  productManager: string | null
}

export interface ProductListingsResponse extends ProductDataMeta {
  rows: ProductListing[]
  total: number
  page: number
  pageSize: ProductPageSize
  salesMetric: 'daily_average'
}

export interface ProductDetailResponse extends ProductDataMeta {
  id: string
  fee: string | null
  feeCurrency: string | null
  feeSource: string | null
  lengthInches: string | null
  widthInches: string | null
  heightInches: string | null
  weightPounds: string | null
  /** Original source units are preserved; unsupported units yield null converted fields and are never relabelled. */
  dimensionUnit: string | null
  weightUnit: string | null
  updatedAt: string | null
}
