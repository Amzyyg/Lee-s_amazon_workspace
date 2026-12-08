// Metric presentation definitions (Opus-owned): label, format, polarity, column group.
// Polarity drives delta colour only; colour is never the sole signal (arrow + sign + text).
import type { MessageKey } from '../i18n'
import type { CampaignMetricKey, SimMetricKey } from '../types/advertising'
import type { SalesMetricKey } from '../types/sales'

export type MetricFormat = 'integer' | 'decimal' | 'currency' | 'percent' | 'ratio'
export type Polarity = 'higherIsBetter' | 'lowerIsBetter' | 'neutral'

export interface MetricDef<K extends string> {
  key: K
  labelKey: MessageKey
  format: MetricFormat
  polarity: Polarity
  group: string
  hintKey?: MessageKey
}

export interface MetricGroupDef {
  key: string
  labelKey: MessageKey
}

// ---------------- Advertising ----------------

export const CAMPAIGN_METRIC_GROUPS: readonly MetricGroupDef[] = [
  { key: 'budget', labelKey: 'metricGroup.budgetCost' },
  { key: 'traffic', labelKey: 'metricGroup.traffic' },
  { key: 'conversion', labelKey: 'metricGroup.conversion' },
  { key: 'efficiency', labelKey: 'metricGroup.efficiency' },
]

/** Column order within the tables is approved (DESIGN_APPROVAL 4.1). */
export const CAMPAIGN_METRICS: readonly MetricDef<CampaignMetricKey>[] = [
  { key: 'dailyBudget', labelKey: 'metric.dailyBudget', format: 'currency', polarity: 'neutral', group: 'budget', hintKey: 'metric.hint.dailyBudget' },
  { key: 'cost', labelKey: 'metric.cost', format: 'currency', polarity: 'neutral', group: 'budget' },
  { key: 'costShare', labelKey: 'metric.costShare', format: 'percent', polarity: 'neutral', group: 'budget', hintKey: 'metric.hint.share' },
  { key: 'impressions', labelKey: 'metric.impressions', format: 'integer', polarity: 'higherIsBetter', group: 'traffic' },
  { key: 'clicks', labelKey: 'metric.clicks', format: 'integer', polarity: 'higherIsBetter', group: 'traffic' },
  { key: 'clicksShare', labelKey: 'metric.clicksShare', format: 'percent', polarity: 'neutral', group: 'traffic', hintKey: 'metric.hint.share' },
  { key: 'ctr', labelKey: 'metric.ctr', format: 'percent', polarity: 'higherIsBetter', group: 'traffic' },
  { key: 'cpc', labelKey: 'metric.cpc', format: 'currency', polarity: 'lowerIsBetter', group: 'traffic' },
  { key: 'adOrders', labelKey: 'metric.adOrders', format: 'integer', polarity: 'higherIsBetter', group: 'conversion' },
  { key: 'ordersShare', labelKey: 'metric.ordersShare', format: 'percent', polarity: 'neutral', group: 'conversion', hintKey: 'metric.hint.share' },
  { key: 'adSales', labelKey: 'metric.adSales', format: 'currency', polarity: 'higherIsBetter', group: 'conversion' },
  { key: 'cvr', labelKey: 'metric.cvr', format: 'percent', polarity: 'higherIsBetter', group: 'conversion' },
  { key: 'acos', labelKey: 'metric.acos', format: 'percent', polarity: 'lowerIsBetter', group: 'efficiency' },
  { key: 'cpa', labelKey: 'metric.cpa', format: 'currency', polarity: 'lowerIsBetter', group: 'efficiency', hintKey: 'metric.hint.sourceDefined' },
  { key: 'roiOrRoas', labelKey: 'metric.roiOrRoas', format: 'ratio', polarity: 'higherIsBetter', group: 'efficiency', hintKey: 'metric.hint.sourceDefined' },
]

export const CAMPAIGN_COMPACT_GROUPS: readonly string[] = ['budget', 'conversion']

/** KPI band order for advertising overview / detail. */
export const CAMPAIGN_KPI_KEYS: readonly CampaignMetricKey[] = [
  'cost', 'adSales', 'acos', 'adOrders', 'clicks', 'impressions', 'ctr', 'cvr', 'cpc', 'cpa', 'roiOrRoas', 'dailyBudget',
]

/** Header metrics for a targeting category panel. */
export const CATEGORY_HEADER_KEYS: readonly CampaignMetricKey[] = ['cost', 'adSales', 'acos', 'adOrders', 'costShare', 'ordersShare']

/** Trendable metrics (shares are not trendable). */
export const TREND_METRIC_KEYS: readonly CampaignMetricKey[] = [
  'cost', 'adSales', 'impressions', 'clicks', 'adOrders', 'ctr', 'cvr', 'acos', 'cpc', 'cpa', 'roiOrRoas',
]
export const DEFAULT_TREND_METRICS: readonly CampaignMetricKey[] = ['cost', 'adSales']
export const MAX_TREND_METRICS = 4

/** Term table metrics. */
export const TERM_METRIC_KEYS: readonly CampaignMetricKey[] = ['impressions', 'clicks', 'cost', 'adOrders', 'adSales', 'ctr', 'cvr', 'acos', 'cpc']

export const SIM_METRICS: readonly MetricDef<SimMetricKey>[] = [
  { key: 'impressions', labelKey: 'metric.impressions', format: 'integer', polarity: 'higherIsBetter', group: 'sim' },
  { key: 'clicks', labelKey: 'metric.clicks', format: 'integer', polarity: 'higherIsBetter', group: 'sim' },
  { key: 'cost', labelKey: 'metric.cost', format: 'currency', polarity: 'neutral', group: 'sim' },
  { key: 'adOrders', labelKey: 'metric.adOrders', format: 'integer', polarity: 'higherIsBetter', group: 'sim' },
  { key: 'adSales', labelKey: 'metric.adSales', format: 'currency', polarity: 'higherIsBetter', group: 'sim' },
  { key: 'ctr', labelKey: 'metric.ctr', format: 'percent', polarity: 'higherIsBetter', group: 'sim' },
  { key: 'cvr', labelKey: 'metric.cvr', format: 'percent', polarity: 'higherIsBetter', group: 'sim' },
  { key: 'acos', labelKey: 'metric.acos', format: 'percent', polarity: 'lowerIsBetter', group: 'sim' },
  { key: 'cpc', labelKey: 'metric.cpc', format: 'currency', polarity: 'lowerIsBetter', group: 'sim' },
  { key: 'cpa', labelKey: 'metric.cpa', format: 'currency', polarity: 'lowerIsBetter', group: 'sim' },
]

// ---------------- Sales ----------------

export const SALES_METRIC_GROUPS: readonly MetricGroupDef[] = [
  { key: 'profit', labelKey: 'metricGroup.profit' },
  { key: 'sales', labelKey: 'metricGroup.sales' },
  { key: 'orders', labelKey: 'metricGroup.orders' },
  { key: 'traffic', labelKey: 'metricGroup.traffic' },
  { key: 'advertising', labelKey: 'metricGroup.advertising' },
  { key: 'refunds', labelKey: 'metricGroup.refundsReturns' },
]

export const SALES_METRICS: readonly MetricDef<SalesMetricKey>[] = [
  { key: 'netProfit', labelKey: 'metric.netProfit', format: 'currency', polarity: 'higherIsBetter', group: 'profit', hintKey: 'metric.hint.netProfit' },
  { key: 'netMargin', labelKey: 'metric.netMargin', format: 'percent', polarity: 'higherIsBetter', group: 'profit' },
  { key: 'units', labelKey: 'metric.units', format: 'integer', polarity: 'higherIsBetter', group: 'sales' },
  { key: 'sales', labelKey: 'metric.sales', format: 'currency', polarity: 'higherIsBetter', group: 'sales' },
  { key: 'actualSales', labelKey: 'metric.actualSales', format: 'currency', polarity: 'higherIsBetter', group: 'sales', hintKey: 'metric.hint.actualSales' },
  { key: 'orders', labelKey: 'metric.orders', format: 'integer', polarity: 'higherIsBetter', group: 'orders' },
  { key: 'adOrders', labelKey: 'metric.adOrders', format: 'integer', polarity: 'neutral', group: 'orders' },
  { key: 'organicOrders', labelKey: 'metric.organicOrders', format: 'integer', polarity: 'higherIsBetter', group: 'orders', hintKey: 'metric.hint.organicOrders' },
  { key: 'impressions', labelKey: 'metric.impressions', format: 'integer', polarity: 'higherIsBetter', group: 'traffic' },
  { key: 'clicks', labelKey: 'metric.clicks', format: 'integer', polarity: 'higherIsBetter', group: 'traffic' },
  { key: 'ctr', labelKey: 'metric.ctr', format: 'percent', polarity: 'higherIsBetter', group: 'traffic' },
  { key: 'cvr', labelKey: 'metric.cvr', format: 'percent', polarity: 'higherIsBetter', group: 'traffic' },
  { key: 'adSpend', labelKey: 'metric.adSpend', format: 'currency', polarity: 'neutral', group: 'advertising', hintKey: 'metric.hint.adSpend' },
  { key: 'cpc', labelKey: 'metric.cpc', format: 'currency', polarity: 'lowerIsBetter', group: 'advertising' },
  { key: 'acos', labelKey: 'metric.acos', format: 'percent', polarity: 'lowerIsBetter', group: 'advertising' },
  { key: 'acoas', labelKey: 'metric.acoas', format: 'percent', polarity: 'lowerIsBetter', group: 'advertising' },
  { key: 'refunds', labelKey: 'metric.refunds', format: 'integer', polarity: 'lowerIsBetter', group: 'refunds' },
  { key: 'refundRate', labelKey: 'metric.refundRate', format: 'percent', polarity: 'lowerIsBetter', group: 'refunds' },
  { key: 'refundAmount', labelKey: 'metric.refundAmount', format: 'currency', polarity: 'lowerIsBetter', group: 'refunds', hintKey: 'metric.hint.refundAmount' },
  { key: 'returns', labelKey: 'metric.returns', format: 'integer', polarity: 'lowerIsBetter', group: 'refunds', hintKey: 'metric.hint.returns' },
  { key: 'returnRate', labelKey: 'metric.returnRate', format: 'percent', polarity: 'lowerIsBetter', group: 'refunds', hintKey: 'metric.hint.returns' },
]

export const SALES_COMPACT_GROUPS: readonly string[] = ['profit', 'sales']

export const SALES_KPI_KEYS: readonly SalesMetricKey[] = [
  'netProfit', 'netMargin', 'sales', 'actualSales', 'units', 'orders', 'adOrders', 'organicOrders', 'adSpend', 'acos', 'acoas',
  'refundRate', 'returnRate',
]

export function metricDef<K extends string>(defs: readonly MetricDef<K>[], key: K): MetricDef<K> {
  const found = defs.find((d) => d.key === key)
  if (!found) throw new Error(`Unknown metric ${key}`)
  return found
}
