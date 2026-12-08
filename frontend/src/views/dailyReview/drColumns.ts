// Screening columns of the Daily Operating Review (one row = one ASIN of one exact shop and day). Every value is read
// from the returned DrSummary; D7 amounts are full-period sums of the 7 days BEFORE the analysis day and `dailyUnits7`
// is the server's explicit daily figure. Sorting is local to the returned cohort only.
import type { MetricGroupDef } from '../../config/metrics'
import type { MessageKey } from '../../i18n'
import type { DrSummary } from '../../types/dailyReview'

export type DrColumnKind = 'money' | 'count' | 'ratio' | 'rate' | 'sales' | 'profit' | 'cmp' | 'coverage' | 'plan' | 'text'

export interface DrScreenColumn {
  key: string
  group: string
  labelKey: MessageKey
  kind: DrColumnKind
  width: number
  /** Decimal string, JSON ratio number or state code; null = unknown. */
  get: (row: DrSummary) => string | number | null
}

export const DR_SCREEN_GROUPS: readonly MetricGroupDef[] = [
  { key: 'verdict', labelKey: 'dr.col.group.verdict' },
  { key: 'sales', labelKey: 'dr.col.group.sales' },
  { key: 'profit', labelKey: 'dr.col.group.profit' },
  { key: 'ads', labelKey: 'dr.col.group.ads' },
  { key: 'planning', labelKey: 'dr.col.group.planning' },
  { key: 'quality', labelKey: 'dr.col.group.quality' },
]

export const DR_DEFAULT_GROUPS: readonly string[] = ['verdict', 'sales', 'profit', 'ads']

export const DR_SCREEN_COLUMNS: readonly DrScreenColumn[] = [
  { key: 'salesState', group: 'verdict', labelKey: 'dr.col.salesState', kind: 'sales', width: 96, get: (r) => r.salesState },
  { key: 'profitState', group: 'verdict', labelKey: 'dr.col.profitState', kind: 'profit', width: 96, get: (r) => r.profitState },
  { key: 'cvrCmp', group: 'verdict', labelKey: 'dr.col.cvrCmp', kind: 'cmp', width: 104, get: (r) => r.cvrComparison },
  { key: 'priceCmp', group: 'verdict', labelKey: 'dr.col.priceCmp', kind: 'cmp', width: 104, get: (r) => r.priceComparison },

  { key: 'units', group: 'sales', labelKey: 'dr.col.units', kind: 'count', width: 88, get: (r) => r.yesterday.metrics.units },
  { key: 'dailyUnits7', group: 'sales', labelKey: 'dr.col.dailyUnits7', kind: 'count', width: 104, get: (r) => r.dailyUnits7 },
  { key: 'units7', group: 'sales', labelKey: 'dr.col.units7', kind: 'count', width: 96, get: (r) => r.d7.metrics.units },
  { key: 'sales', group: 'sales', labelKey: 'dr.col.sales', kind: 'money', width: 112, get: (r) => r.yesterday.metrics.sales },
  { key: 'price', group: 'sales', labelKey: 'dr.col.price', kind: 'money', width: 104, get: (r) => r.realizedPrice },
  { key: 'price7', group: 'sales', labelKey: 'dr.col.price7', kind: 'money', width: 104, get: (r) => r.baselinePrice },

  { key: 'netProfit', group: 'profit', labelKey: 'dr.col.netProfit', kind: 'money', width: 112, get: (r) => r.yesterday.metrics.netProfit },
  { key: 'netMargin', group: 'profit', labelKey: 'dr.col.netMargin', kind: 'ratio', width: 96, get: (r) => r.yesterday.metrics.ratios.netMargin },
  { key: 'netProfit7', group: 'profit', labelKey: 'dr.col.netProfit7', kind: 'money', width: 112, get: (r) => r.d7.metrics.netProfit },
  { key: 'refundAmount', group: 'profit', labelKey: 'dr.col.refundAmount', kind: 'money', width: 104, get: (r) => r.yesterday.metrics.refundAmount },

  { key: 'impressions', group: 'ads', labelKey: 'dr.col.impressions', kind: 'count', width: 104, get: (r) => r.yesterday.metrics.impressions },
  { key: 'clicks', group: 'ads', labelKey: 'dr.col.clicks', kind: 'count', width: 88, get: (r) => r.yesterday.metrics.clicks },
  { key: 'ctr', group: 'ads', labelKey: 'dr.col.ctr', kind: 'ratio', width: 88, get: (r) => r.yesterday.metrics.ratios.ctr },
  { key: 'cvr', group: 'ads', labelKey: 'dr.col.cvr', kind: 'ratio', width: 88, get: (r) => r.yesterday.metrics.ratios.cvr },
  { key: 'cvr7', group: 'ads', labelKey: 'dr.col.cvr7', kind: 'ratio', width: 96, get: (r) => r.d7.metrics.ratios.cvr },
  { key: 'cpc', group: 'ads', labelKey: 'dr.col.cpc', kind: 'rate', width: 88, get: (r) => r.yesterday.metrics.ratios.cpc },
  { key: 'cpc7', group: 'ads', labelKey: 'dr.col.cpc7', kind: 'rate', width: 96, get: (r) => r.d7.metrics.ratios.cpc },
  { key: 'adSpend', group: 'ads', labelKey: 'dr.col.adSpend', kind: 'money', width: 104, get: (r) => r.yesterday.metrics.adSpend },
  { key: 'adOrders', group: 'ads', labelKey: 'dr.col.adOrders', kind: 'count', width: 88, get: (r) => r.yesterday.metrics.adOrders },
  { key: 'acos', group: 'ads', labelKey: 'dr.col.acos', kind: 'ratio', width: 88, get: (r) => r.yesterday.metrics.ratios.acos },

  { key: 'adShare', group: 'planning', labelKey: 'dr.col.adShare', kind: 'ratio', width: 104, get: (r) => r.planning.observedAdShare },
  { key: 'targetAdOrders', group: 'planning', labelKey: 'dr.col.targetAdOrders', kind: 'count', width: 104, get: (r) => r.planning.targetAdOrders },
  { key: 'requiredClicks', group: 'planning', labelKey: 'dr.col.requiredClicks', kind: 'count', width: 104, get: (r) => r.planning.requiredClicks },
  { key: 'clickGap', group: 'planning', labelKey: 'dr.col.clickGap', kind: 'count', width: 96, get: (r) => r.planning.clickGap },
  { key: 'requiredImpressions', group: 'planning', labelKey: 'dr.col.requiredImpressions', kind: 'count', width: 112, get: (r) => r.planning.requiredImpressions },
  { key: 'impressionGap', group: 'planning', labelKey: 'dr.col.impressionGap', kind: 'count', width: 104, get: (r) => r.planning.impressionGap },
  { key: 'planState', group: 'planning', labelKey: 'dr.col.planState', kind: 'plan', width: 104, get: (r) => r.planning.state },

  { key: 'coverageY', group: 'quality', labelKey: 'dr.col.coverageY', kind: 'coverage', width: 104, get: (r) => r.yesterday.metrics.coverage.state },
  { key: 'coverage7', group: 'quality', labelKey: 'dr.col.coverage7', kind: 'coverage', width: 104, get: (r) => r.d7.metrics.coverage.state },
  { key: 'currency', group: 'quality', labelKey: 'dr.col.currency', kind: 'text', width: 80, get: (r) => r.currency },
]

/** Numeric sort key (decimal string or ratio number); state/text columns sort by their code. Unknown is null. */
export function sortValue(column: DrScreenColumn, row: DrSummary): number | string | null {
  const value = column.get(row)
  if (value === null) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (column.kind === 'money' || column.kind === 'count') {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return value
}

/** Stable local sort; unknown values always last regardless of direction. */
export function sortRows(rows: readonly DrSummary[], column: DrScreenColumn | null, direction: 'asc' | 'desc'): DrSummary[] {
  if (column === null) return [...rows]
  const sign = direction === 'asc' ? 1 : -1
  return rows
    .map((row, index) => ({ row, index, value: sortValue(column, row) }))
    .sort((a, b) => {
      if (a.value === null && b.value === null) return a.index - b.index
      if (a.value === null) return 1
      if (b.value === null) return -1
      const cmp = typeof a.value === 'number' && typeof b.value === 'number' ? a.value - b.value : String(a.value).localeCompare(String(b.value))
      return cmp === 0 ? a.index - b.index : cmp * sign
    })
    .map((entry) => entry.row)
}
