// Synthetic fixtures for the overview anomalies tests (SYN-* identifiers, invented numbers; nothing here is business data).
import type { AnomalyQuery } from '../src/types/anomalies'

export const END = '2026-10-30'
export const DAYS = ['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30']

export const baseQuery = (over: Partial<AnomalyQuery> = {}): AnomalyQuery => ({
  section: 'turnover',
  region: 'all',
  asin: '',
  rule: 'all',
  page: 1,
  pageSize: 50,
  ...over,
})

export const metricsJson = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  impressions: null,
  clicks: null,
  ctr: null,
  adOrders: null,
  cvr: null,
  adSpend: null,
  cpa: null,
  sales: null,
  netProfit: null,
  netMargin: null,
  tacos: null,
  ...over,
})

/** A turnover row: seven dated sales where the FIRST day is an observed zero ("0") and the second has no record (null). */
export const rowJson = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  key: 'SYN-ACC|UK|SYNASIN001',
  kind: 'asin',
  sourceAccount: 'SYN-ACC',
  region: 'UK',
  asin: 'SYNASIN001',
  title: 'Synthetic product',
  imageUrl: null,
  campaign: null,
  ruleCodes: ['slowStock'],
  periodDays: null,
  currency: 'GBP',
  available: '120',
  weightedDailyUnits: '1.25',
  sellableDays: '96',
  sellableDaysState: 'finite',
  zeroSalesDays: 0,
  dailySales: DAYS.map((date, index) => ({ date, units: index === 0 ? '0' : index === 1 ? null : String(index) })),
  metrics: metricsJson(),
  previousNetMargin: null,
  coverage: { state: 'complete', missingDates: [], reasonCodes: [] },
  ...over,
})

export const profitRowJson = (over: Record<string, unknown> = {}): Record<string, unknown> =>
  rowJson({
    key: 'SYN-ACC|UK|SYNASIN001|7',
    ruleCodes: ['netLoss', 'marginDrop'],
    periodDays: 7,
    available: null,
    weightedDailyUnits: null,
    sellableDays: null,
    sellableDaysState: 'missing',
    zeroSalesDays: null,
    dailySales: [],
    metrics: metricsJson({ sales: '200.00', netProfit: '-12.50', netMargin: '-0.0625', adSpend: '30.00', tacos: '0.15' }),
    previousNetMargin: '0.12',
    ...over,
  })

export const campaignRowJson = (over: Record<string, unknown> = {}): Record<string, unknown> =>
  rowJson({
    key: 'SYN-ACC|SYN-M1|SP|SYN-C1|USD|7',
    kind: 'campaign',
    asin: null,
    title: null,
    campaign: {
      marketId: 'SYN-M1',
      campaignId: 'SYN-C1',
      adType: 'SP',
      name: 'Synthetic campaign',
      asins: ['SYNASIN001'],
      shopName: 'SYN Shop',
      siteCode: 'DE',
      siteName: 'Germany',
      marketName: 'SYN Market DE',
    },
    ruleCodes: ['clicksNoOrders'],
    periodDays: 7,
    currency: 'USD',
    available: null,
    weightedDailyUnits: null,
    sellableDays: null,
    sellableDaysState: 'missing',
    zeroSalesDays: null,
    dailySales: [],
    metrics: metricsJson({ impressions: '1200', clicks: '35', ctr: '0.0291666', adOrders: '0', cvr: '0', adSpend: '18.40', cpa: null }),
    ...over,
  })

/** The campaign object an OLD runtime sends: none of the additive shop / site labels. */
export const oldRuntimeCampaignJson = (): Record<string, unknown> => ({ marketId: 'SYN-M1', campaignId: 'SYN-C1', adType: 'SP', name: null, asins: ['SYNASIN001'] })

/** Seven dated sales for the turnover grid from seven unit strings (null = no record). */
export const dailyFrom = (units: Array<string | null>): Array<{ date: string; units: string | null }> => DAYS.map((date, index) => ({ date, units: units[index] ?? null }))

export const tacosRowJson = (over: Record<string, unknown> = {}): Record<string, unknown> =>
  profitRowJson({
    key: 'SYN-ACC|EU|SYNASIN002|14',
    region: 'EU',
    asin: 'SYNASIN002',
    currency: 'EUR',
    ruleCodes: ['highTacos'],
    periodDays: 14,
    previousNetMargin: null,
    metrics: metricsJson({ sales: '100.00', adSpend: '22.00', tacos: '0.22' }),
    ...over,
  })

export function responseJson(query: AnomalyQuery, rows: unknown[], over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    queryEcho: { ...query },
    businessDate: '2026-10-31',
    endDate: END,
    stockAsOf: '2026-10-31T03:00:00+08:00',
    windows: { d7: { start: '2026-10-24', end: END }, d14: { start: '2026-10-17', end: END } },
    total: rows.length,
    completeness: 'complete',
    quality: { assessedCount: rows.length, unassessableCount: 0, reasons: [] },
    warnings: [],
    rows,
    ...over,
  }
}
