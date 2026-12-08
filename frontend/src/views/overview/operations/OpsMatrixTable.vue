<script setup lang="ts">
// One sortable distribution matrix (sites or categories). Sorting is local and exact (decimal strings), unknowns sort
// last, every returned row stays visible with its own identity. Sort controls are buttons inside th with aria-sort.
// The table scrolls horizontally inside its own box; figures are never truncated.
import { computed } from 'vue'
import { t, type MessageKey } from '../../../i18n'
import OpsShareBar from './OpsShareBar.vue'
import { exact, geometry, money, negative, percent, sortRows, units, type OpsMatrixRow, type OpsPeriodStatus, type OpsRankingMetric, type OpsSortState } from './opsModel'

const props = defineProps<{
  title: string
  identityHeader: string
  rows: OpsMatrixRow[]
  sort: OpsSortState
  status: OpsPeriodStatus
  errorText: string | null
}>()

const emit = defineEmits<{ sort: [metric: OpsRankingMetric]; retry: [] }>()

const sorted = computed(() => sortRows(props.rows, props.sort))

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
  <div class="ops-panel ops-matrix">
    <div class="ops-panel__head">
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
          </tr>
        </thead>
        <tbody>
          <tr v-if="status === 'invalid'"><td colspan="6"><span class="ops-badge ops-badge--warn">{{ t('opov.state.fixDate') }}</span></td></tr>
          <tr v-else-if="status === 'loading' || status === 'idle'"><td colspan="6"><span class="ops-badge ops-badge--info">{{ t('opov.state.loading') }}</span></td></tr>
          <tr v-else-if="status === 'error'">
            <td colspan="6">
              <span class="ops-badge ops-badge--danger" role="alert">{{ errorText }}</span>
              <button type="button" class="ops-btn" @click="emit('retry')">{{ t('opov.action.retry') }}</button>
            </td>
          </tr>
          <tr v-else-if="sorted.length === 0"><td colspan="6"><span class="ops-badge">{{ t('opov.state.empty') }}</span></td></tr>
          <template v-else>
            <tr v-for="row in sorted" :key="row.id" :data-row-id="row.id">
              <th scope="row" class="ops-ident">
                <span class="ops-tag" :class="row.tagClass">{{ row.tag }}</span>
                <span class="ops-ident__name">{{ row.primary }}</span>
                <span v-if="row.secondary" class="ops-ident__code ops-mono">{{ row.secondary }}</span>
              </th>
              <td class="is-num ops-mono" :class="{ 'is-sorted': sort.metric === 'sales' }">
                <div class="ops-barcell"><span :title="exact(row.metrics.sales)">{{ money(row.metrics.sales) }}</span>
                  <OpsShareBar :share="row.metrics.salesShare" :min="salesDomain.min" :max="salesDomain.max" tone="brand" :label="t('opov.share.sales')" /></div>
              </td>
              <td class="is-num ops-mono" :class="{ 'is-sorted': sort.metric === 'netProfit' }">
                <div class="ops-barcell"><span :class="{ 'is-neg': negative(row.metrics.netProfit) }" :title="exact(row.metrics.netProfit)">{{ money(row.metrics.netProfit) }}</span>
                  <OpsShareBar :share="row.metrics.netProfitShare" :min="profitDomain.min" :max="profitDomain.max" tone="profit" :label="t('opov.share.netProfit')" /></div>
              </td>
              <td class="is-num ops-mono" :class="{ 'is-sorted': sort.metric === 'units' }">
                <div class="ops-barcell"><span>{{ units(row.metrics.units) }}</span>
                  <OpsShareBar :share="row.metrics.unitsShare" :min="unitsDomain.min" :max="unitsDomain.max" tone="units" :label="t('opov.share.units')" /></div>
              </td>
              <td class="is-num ops-mono" :class="{ 'is-sorted': sort.metric === 'netProfitRate', 'is-neg': negative(row.metrics.netProfitRate) }">{{ percent(row.metrics.netProfitRate) }}</td>
              <td class="is-num ops-mono" :class="{ 'is-sorted': sort.metric === 'tacos' }">{{ percent(row.metrics.tacos) }}</td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </div>
</template>
