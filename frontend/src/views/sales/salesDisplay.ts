// Sales table display configuration (presentation only). Nothing here changes a metric, a request, a sort or a total:
// the hidden gross `sales` metric is still requested, parsed, summed and sortable on the server; it is just not a column.
import { SALES_METRICS, SALES_METRIC_GROUPS, type MetricDef } from '../../config/metrics'
import type { MessageKey } from '../../i18n'
import type { SalesMetricKey } from '../../types/sales'

/** Metrics that are kept in the data contract but have no table column. */
export const HIDDEN_SALES_COLUMNS: ReadonlySet<SalesMetricKey> = new Set<SalesMetricKey>(['sales'])

/** Concise sales-only labels used inside the Orders group (other pages keep the shared metric labels). */
const ORDER_GROUP_LABELS: Partial<Record<SalesMetricKey, MessageKey>> = {
  orders: 'sales.metric.orders',
  adOrders: 'sales.metric.adOrders',
  organicOrders: 'sales.metric.organicOrders',
}

export interface SalesColumnGroup {
  key: string
  labelKey: MessageKey
  defs: MetricDef<SalesMetricKey>[]
}

/** Visible column groups: chosen groups only, without hidden metrics; a group left without columns is dropped. */
export function salesColumnGroups(visibleGroups: readonly string[]): SalesColumnGroup[] {
  return SALES_METRIC_GROUPS.filter((group) => visibleGroups.includes(group.key))
    .map((group) => ({
      key: group.key,
      labelKey: group.labelKey,
      defs: SALES_METRICS.filter((def) => def.group === group.key && !HIDDEN_SALES_COLUMNS.has(def.key)),
    }))
    .filter((group) => group.defs.length > 0)
}

/** Header label key of a column: the concise Orders-group label when there is one, else the shared metric label. */
export function salesMetricLabelKey(def: MetricDef<SalesMetricKey>): MessageKey {
  return (def.group === 'orders' ? ORDER_GROUP_LABELS[def.key] : undefined) ?? def.labelKey
}

/** True when the header shows a shorter label than the shared metric name (the full name stays in title / accessible name). */
export const hasConciseLabel = (def: MetricDef<SalesMetricKey>): boolean => salesMetricLabelKey(def) !== def.labelKey
