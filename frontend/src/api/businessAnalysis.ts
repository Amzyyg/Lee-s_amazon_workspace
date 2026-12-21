// Read-only adapter for GET /api/business-analysis/{tab}. Keeps exact snake_case YFN.data keys.
import { getJson, type QueryParams } from './http'

export const BA_TAB_IDS = ['pareto', 'quadrant', 'decomp', 'breakeven', 'profit', 'season'] as const
export type BaTabId = (typeof BA_TAB_IDS)[number]

export const BA_SITE_IDS = ['ALL', 'UK', 'DE', 'FR', 'IT', 'ES', 'NL', 'SE', 'PL', 'BE', 'IE'] as const
export type BaSiteId = (typeof BA_SITE_IDS)[number]

export type BaWindow = '3m' | '6m' | '12m' | '24m'

export const BA_PROFIT_GRAINS = ['asin', 'category', 'father_asin', 'spu', 'sku', 'msku'] as const
export type BaProfitGrain = (typeof BA_PROFIT_GRAINS)[number]

export const BA_TAB_WINDOWS: Record<BaTabId, readonly BaWindow[]> = {
  pareto: ['12m'],
  quadrant: ['6m', '3m', '12m'],
  decomp: ['6m', '3m', '12m'],
  breakeven: ['6m'],
  profit: ['3m'],
  season: ['24m'],
}

export const BA_DEFAULT_WINDOW: Record<BaTabId, BaWindow> = {
  pareto: '12m',
  quadrant: '6m',
  decomp: '6m',
  breakeven: '6m',
  profit: '3m',
  season: '24m',
}

export interface BaAsinSite12mRow {
  asin: string
  site: string
  title: string | null
  manager: string | null
  sales: number
  units: number
  profit: number
  ad: number
  refund: number
  ad_sales: number
  months_present_last3: number
  [monthProfit: `p_${string}`]: number | null | undefined
}

export interface BaSkuSitePeriodRow {
  sku: string
  site: string
  currency: string
  asins: string | null
  first_sale: string | null
  cur_sales: number | null
  prev_sales: number | null
  cur_sales_local: number | null
  prev_sales_local: number | null
  cur_units: number | null
  prev_units: number | null
  cur_orders: number | null
  prev_orders: number | null
  cur_ad_orders: number | null
  prev_ad_orders: number | null
  cur_impr: number | null
  prev_impr: number | null
  cur_clicks: number | null
  prev_clicks: number | null
  cur_profit: number | null
  prev_profit: number | null
  cur_ad: number | null
  prev_ad: number | null
  cur_refund: number | null
  prev_refund: number | null
  cur_ad_sales: number | null
  last3_sales: number | null
  prev3_sales: number | null
  last3_profit: number | null
}

export interface BaSkuUnitCostRow {
  sku: string
  title: string | null
  purchase_cost: number | null
  first_leg_cost: number | null
  fba_fee_cny: number | null
}

export interface BaCountryMonthSalesRow {
  site: string
  month: string
  sales: number
  units: number
  profit: number
}

export interface BaSiteCategoryMonthRow {
  site: string
  category: string
  month: string
  sales: number
  units: number
}

export interface BaFxMonthlyRow {
  currency: string
  month: string
  rate: number
}

export interface BaTransitStatRow {
  mode: string
  shipments: number
  p50: number
  p90: number
}

export interface BaFin063AsinMonthRow {
  m: string
  asin: string
  cur: string
  sales: number
  profit: number
  ads: number
  cogs: number
  refunds: number
  storage: number
}
export interface BaFin063WaterfallRow {
  month: string
  sales_ex_vat_wan: number
  purchase: number
  freight: number
  commission: number
  fba_fee: number
  storage: number
  ads: number
  promo: number
  /** Promotions already inside sales_ex_vat, % of sales; informational, not a cost line (decision D-064). */
  promo_in_sales?: number
  refunds: number
  tax_net: number
  other: number
  profit_wan: number
  margin: number
}

export interface BaFin063Waterfall {
  excluding_pln: BaFin063WaterfallRow[]
  all_currencies: BaFin063WaterfallRow[]
}

export interface BaPeakStartDefault {
  site: string
  month: number
}

export interface BaWindows {
  pareto_12m?: [string, string]
  cur?: [string, string]
  prev?: [string, string]
  last3?: [string, string]
  prev3?: [string, string]
  clearance_months?: string[]
  finance_months?: string[]
  season?: string[]
}

export interface BaMeta {
  data_as_of: string
  windows: BaWindows
  vat: Record<string, number>
  commission_rate: number
  margin_line: number
  production_days_default: number
  peak_start_defaults: BaPeakStartDefault[]
}

export interface BaData {
  meta: BaMeta
  asin_site_12m?: BaAsinSite12mRow[]
  sku_site_periods?: BaSkuSitePeriodRow[]
  sku_unit_costs?: BaSkuUnitCostRow[]
  country_month_sales?: BaCountryMonthSalesRow[]
  site_category_month?: BaSiteCategoryMonthRow[]
  fx_monthly?: BaFxMonthlyRow[]
  transit_stats?: BaTransitStatRow[]
  fin063_asin_month?: BaFin063AsinMonthRow[]
  fin063_waterfall?: BaFin063Waterfall
}

export interface BaTabResponseMap {
  pareto: { meta: BaMeta; asin_site_12m: BaAsinSite12mRow[] }
  quadrant: { meta: BaMeta; sku_site_periods: BaSkuSitePeriodRow[] }
  decomp: { meta: BaMeta; sku_site_periods: BaSkuSitePeriodRow[] }
  breakeven: { meta: BaMeta; sku_site_periods: BaSkuSitePeriodRow[]; sku_unit_costs: BaSkuUnitCostRow[] }
  profit: {
    meta: BaMeta
    fin063_waterfall: BaFin063Waterfall
    fin063_asin_month: BaFin063AsinMonthRow[]
    country_month_sales: BaCountryMonthSalesRow[]
    fx_monthly: BaFxMonthlyRow[]
    asin_site_12m: BaAsinSite12mRow[]
  }
  season: {
    meta: BaMeta
    country_month_sales: BaCountryMonthSalesRow[]
    site_category_month: BaSiteCategoryMonthRow[]
    transit_stats: BaTransitStatRow[]
  }
}

export interface BaQuery {
  site?: BaSiteId
  window?: BaWindow
  grain?: BaProfitGrain
}

const responseCache = new Map<string, BaData>()

export function baCacheKey(tab: BaTabId, params: BaQuery = {}): string {
  const site: BaSiteId = tab === 'season' ? 'ALL' : (params.site ?? 'ALL')
  const win: BaWindow = params.window && BA_TAB_WINDOWS[tab].includes(params.window) ? params.window : BA_DEFAULT_WINDOW[tab]
  const grain = tab === 'profit' ? (params.grain ?? 'asin') : ''
  const pack = tab === 'quadrant' || tab === 'decomp' ? 'sku_periods' : tab
  return `${pack}|${site}|${win}|${grain}`
}

function validateBaResponse<K extends BaTabId>(raw: unknown): BaTabResponseMap[K] {
  if (raw === null || typeof raw !== 'object') throw new Error('Expected business analysis JSON object')
  const record = raw as Record<string, unknown>
  if (record.meta === null || typeof record.meta !== 'object') throw new Error('Missing business analysis meta')
  const meta = record.meta as Record<string, unknown>
  if (typeof meta.data_as_of !== 'string') throw new Error('Missing meta.data_as_of')
  return raw as BaTabResponseMap[K]
}

export async function getBusinessAnalysis<K extends BaTabId>(
  tab: K,
  params: BaQuery = {},
  options?: AbortSignal | { signal?: AbortSignal; force?: boolean },
): Promise<BaTabResponseMap[K]> {
  const signal = options instanceof AbortSignal ? options : options?.signal
  const force = options instanceof AbortSignal ? false : (options?.force ?? false)
  const site: BaSiteId = tab === 'season' ? 'ALL' : (params.site ?? 'ALL')
  const win: BaWindow = params.window && BA_TAB_WINDOWS[tab].includes(params.window) ? params.window : BA_DEFAULT_WINDOW[tab]
  const grain: BaProfitGrain | undefined = tab === 'profit' ? (params.grain ?? 'asin') : undefined
  const key = baCacheKey(tab, { site, window: win, grain })
  if (!force && responseCache.has(key)) {
    return responseCache.get(key) as BaTabResponseMap[K]
  }
  const query: QueryParams = { site, window: win, ...(grain ? { grain } : {}) }
  const result = await getJson(
    `/business-analysis/${tab}`,
    { query, signal: signal ?? new AbortController().signal },
    (raw) => validateBaResponse<K>(raw),
  )
  responseCache.set(key, result)
  return result
}

export function clearBusinessAnalysisCache(): void {
  responseCache.clear()
}
