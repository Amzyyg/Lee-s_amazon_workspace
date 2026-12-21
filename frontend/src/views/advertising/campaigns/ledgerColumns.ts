// Fixed legacy column order of the campaign ledger: identity, state, serving status, budget, spend, the remaining metrics,
// then the three contribution (share) bars as the LAST three columns. Frontend design owner.
import type { MessageKey } from '../../../i18n'
import type { CampaignMetricKey, CampaignRow } from '../../../types/advertising'
import type { ShareKey } from '../../../types/adsWorkflow'

/** Stable per-row identity shared by flat ledger, classified hierarchy and the right detail panel. */
export function campaignRowKey(row: Pick<CampaignRow, 'identity'>): string {
  return `${row.identity.marketId}:${row.identity.campaignId}:${row.identity.adType}:${row.identity.currency}`
}

/** Metric columns between the status columns and the share columns. */
export const LEDGER_METRICS: readonly CampaignMetricKey[] = [
  'dailyBudget', 'cost', 'cvr', 'impressions', 'clicks', 'adOrders', 'adSales', 'acos', 'cpc', 'cpa',
]

export const LEDGER_SHARES: readonly { field: ShareKey; tone: 'cost' | 'clicks' | 'orders'; labelKey: MessageKey }[] = [
  { field: 'costShare', tone: 'cost', labelKey: 'metric.costShare' },
  { field: 'clicksShare', tone: 'clicks', labelKey: 'metric.clicksShare' },
  { field: 'ordersShare', tone: 'orders', labelKey: 'metric.ordersShare' },
]

/** number + campaign + state + serving + metrics + shares */
export const LEDGER_COLUMN_COUNT = 4 + LEDGER_METRICS.length + LEDGER_SHARES.length
