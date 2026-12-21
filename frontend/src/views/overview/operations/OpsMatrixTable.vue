<script setup lang="ts">
// One sortable distribution matrix (sites or categories). Sorting is local and exact (decimal strings), unknowns sort
// last, every returned row stays visible with its own identity. Sort controls are buttons inside th with aria-sort.
// The table scrolls horizontally inside its own box; figures are never truncated.
import { computed } from 'vue'
import { t, type MessageKey } from '../../../i18n'
import type { OpsMetrics } from '../../../types/operationsOverview'
import OpsShareBar from './OpsShareBar.vue'
import {
  exact,
  geometry,
  marginTier,
  money,
  negative,
  opsLocalText,
  percent,
  sortRows,
  units,
  type OpsMatrixRow,
  type OpsPeriodStatus,
  type OpsRankingMetric,
  type OpsSalesDrillPlan,
  type OpsSortState,
} from './opsModel'
import { compareDecimals } from '../../goals/pgDecimal'

const props = defineProps<{
  title: string
  identityHeader: string
  rows: OpsMatrixRow[]
  summary?: OpsMetrics | null
  sort: OpsSortState
  status: OpsPeriodStatus
  errorText: string | null
  embedded?: boolean
  selectedId?: string | null
  drillPlans?: Readonly<Record<string, OpsSalesDrillPlan>>
}>()

const emit = defineEmits<{
  sort: [metric: OpsRankingMetric]
  selectRow: [rowId: string]
  drillSales: [rowId: string]
  retry: []
}>()

const sorted = computed(() => sortRows(props.rows, props.sort))
const totalLabel = computed(() => opsLocalText(`合计（${sorted.value.length} 项）`, `Total (${sorted.value.length})`))

const fallbackPlan = computed<OpsSalesDrillPlan>(() => ({
  supported: false,
  exactRowScope: false,
  query: {},
  buttonLabel: opsLocalText('不可下钻', 'Unavailable'),
  disclosure: '',
}))

const positive = (text: string | null): boolean => text !== null && compareDecimals(text, '0') > 0
function planOf(rowId: string): OpsSalesDrillPlan {
  return props.drillPlans?.[rowId] ?? fallbackPlan.value
}

function onRowKey(rowId: string, event: KeyboardEvent): void {
  if (event.target !== event.currentTarget) return
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    emit('selectRow', rowId)
  }
}

function domain(key: 'salesShare' | 'netProfitShare' | 'unitsShare'): { min: number; max: number } {
  let min = 0
  let max = 1
  for (const row of props.rows) {
    const v = geometry(row.metrics[key])
    if (v !== null) {
      if (v < min) min = v
      if (v > max) max = v
    }
  }
  return { min, max }
}
const salesDomain = computed(() => domain('salesShare'))
const profitDomain = computed(() => domain('netProfitShare'))
const unitsDomain = computed(() => domain('unitsShare'))

const columns: ReadonlyArray<{ metric: OpsRankingMetric; labelKey: MessageKey }> = [
  { metric: 'sales', labelKey: 'opov.metric.sales' },
  { metric: 'netProfit', labelKey: 'opov.metric.netProfit' },
  { metric: 'units', labelKey: 'opov.metric.unitsPieces' },
  { metric: 'netProfitRate', labelKey: 'opov.metric.netProfitRate' },
  { metric: 'tacos', labelKey: 'opov.metric.tacos' },
]

function ariaSort(metric: OpsRankingMetric): 'ascending' | 'descending' | 'none' {
  if (props.sort.metric !== metric) return 'none'
  return props.sort.direction === 'desc' ? 'descending' : 'ascending'
}
function arrow(metric: OpsRankingMetric): string {
  if (props.sort.metric !== metric) return ''
  return props.sort.direction === 'desc' ? '↓' : '↑'
}
</script>

<template>
  <div :class="embedded ? 'ops-matrix ops-matrix--embedded' : 'ops-panel ops-matrix'">
    <div v-if="!embedded" class="ops-panel__head">
      <h2 class="ops-panel__title"><span class="ops-panel__bar" aria-hidden="true" />{{ title }}</h2>
      <span class="ops-sub">CNY · {{ t('opov.unit.pieces') }}</span>
    </div>
    <div class="ops-scroll">
      <table class="ops-table">
        <caption class="ops-sr">{{ title }}</caption>
        <thead>
          <tr>
            <th scope="col">{{ identityHeader }}</th>
            <th v-for="col in columns" :key="col.metric" scope="col" class="is-num" :class="{ 'is-sorted': sort.metric === col.metric }" :aria-sort="ariaSort(col.metric)">
              <button type="button" class="ops-sort" :data-sort="col.metric" @click="emit('sort', col.metric)">{{ t(col.labelKey) }}<span aria-hidden="true">{{ arrow(col.metric) }}</span></button>
            </th>
            <th scope="col" class="is-num">{{ t('table.actions') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="status === 'invalid'"><td colspan="7"><span class="ops-badge ops-badge--warn">{{ t('opov.state.fixDate') }}</span></td></tr>
          <tr v-else-if="status === 'loading' || status === 'idle'">
            <td colspan="7" class="ops-table__skel-cell">
              <div class="ops-skel ops-skel--table" :aria-label="t('opov.state.loading')">
                <div class="ops-skel__top"><span class="ops-skel__pill">{{ t('opov.state.loading') }}</span></div>
                <div v-for="idx in 4" :key="idx" class="ops-skel-bar" />
              </div>
            </td>
          </tr>
          <tr v-else-if="status === 'error'">
            <td colspan="7">
              <span class="ops-badge ops-badge--danger" role="alert">{{ errorText }}</span>
              <button type="button" class="ops-btn" @click="emit('retry')">{{ t('opov.action.retry') }}</button>
            </td>
          </tr>
          <tr v-else-if="sorted.length === 0"><td colspan="7"><span class="ops-badge">{{ t('opov.state.empty') }}</span></td></tr>
          <template v-else>
            <tr v-for="row in sorted" :key="row.id" :data-row-id="row.id" class="ops-table__row"
              :class="{ 'is-selected': selectedId === row.id }" tabindex="0"
              @click="emit('selectRow', row.id)" @keydown="onRowKey(row.id, $event)">
              <th scope="row" class="ops-ident" :title="row.rawPrimary ?? row.primary" :aria-label="row.rawPrimary ? `${row.tag} ${row.rawPrimary}` : undefined">
                <span class="ops-tag" :class="row.tagClass">{{ row.tag }}</span>
                <span class="ops-ident__name" :title="row.rawPrimary ?? row.primary">{{ row.primary }}</span>
                <span v-if="row.secondary" class="ops-ident__code ops-mono">{{ row.secondary }}</span>
              </th>
              <td class="is-num ops-mono" :class="{ 'is-sorted': sort.metric === 'sales' }">
                <div class="ops-barcell">
                  <div class="ops-barcell__top"><span :title="exact(row.metrics.sales)">{{ money(row.metrics.sales) }}</span><span class="ops-barcell__pct">{{ percent(row.metrics.salesShare) }}</span></div>
                  <OpsShareBar :share="row.metrics.salesShare" :min="salesDomain.min" :max="salesDomain.max" tone="brand" :label="t('opov.share.sales')" />
                </div>
              </td>
              <td class="is-num ops-mono" :class="{ 'is-sorted': sort.metric === 'netProfit' }">
                <div class="ops-barcell"><span :class="{ 'is-neg': negative(row.metrics.netProfit), 'is-pos': positive(row.metrics.netProfit) }" :title="exact(row.metrics.netProfit)">{{ money(row.metrics.netProfit) }}</span>
                  <OpsShareBar :share="row.metrics.netProfitShare" :min="profitDomain.min" :max="profitDomain.max" tone="profit" :label="t('opov.share.netProfit')" /></div>
              </td>
              <td class="is-num ops-mono" :class="{ 'is-sorted': sort.metric === 'units' }">
                <div class="ops-barcell">
                  <div class="ops-barcell__top"><span>{{ units(row.metrics.units) }}</span><span class="ops-barcell__pct">{{ percent(row.metrics.unitsShare) }}</span></div>
                  <OpsShareBar :share="row.metrics.unitsShare" :min="unitsDomain.min" :max="unitsDomain.max" tone="units" :label="t('opov.share.units')" />
                </div>
              </td>
              <td class="is-num ops-mono" :class="[`ops-rate--${marginTier(row.metrics.netProfitRate).tier}`, { 'is-sorted': sort.metric === 'netProfitRate', 'is-neg': negative(row.metrics.netProfitRate) }]">
                <span class="ops-rate-chip" :class="`is-${marginTier(row.metrics.netProfitRate).tier}`">
                  <span v-if="marginTier(row.metrics.netProfitRate).sign" aria-hidden="true">{{ marginTier(row.metrics.netProfitRate).sign }} </span>{{ percent(row.metrics.netProfitRate) }}
                </span>
              </td>
              <td class="is-num ops-mono" :class="{ 'is-sorted': sort.metric === 'tacos' }">{{ percent(row.metrics.tacos) }}</td>
              <td class="is-num ops-table__act">
                <button type="button" class="ops-drill-btn"
                  :class="{ 'is-broader': planOf(row.id).supported && !planOf(row.id).exactRowScope }"
                  :disabled="!planOf(row.id).supported" :title="planOf(row.id).disclosure"
                  :data-drill-sales="row.id" @click.stop="emit('drillSales', row.id)">{{ planOf(row.id).buttonLabel }}</button>
              </td>
            </tr>
          </template>
        </tbody>
        <tfoot v-if="status === 'ok' && sorted.length > 0 && summary">
          <tr>
            <th scope="row">{{ totalLabel }}</th>
            <td class="is-num ops-mono" :title="exact(summary.sales)">{{ money(summary.sales) }}</td>
            <td class="is-num ops-mono" :class="{ 'is-neg': negative(summary.netProfit), 'is-pos': positive(summary.netProfit) }" :title="exact(summary.netProfit)">{{ money(summary.netProfit) }}</td>
            <td class="is-num ops-mono">{{ units(summary.units) }}</td>
            <td class="is-num ops-mono">
              <span class="ops-rate-chip" :class="`is-${marginTier(summary.netProfitRate).tier}`">
                <span v-if="marginTier(summary.netProfitRate).sign" aria-hidden="true">{{ marginTier(summary.netProfitRate).sign }} </span>{{ percent(summary.netProfitRate) }}
              </span>
            </td>
            <td class="is-num ops-mono">{{ percent(summary.tacos) }}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  </div>
</template>
