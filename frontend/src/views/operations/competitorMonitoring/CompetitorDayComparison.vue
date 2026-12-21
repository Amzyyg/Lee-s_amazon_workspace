<script setup lang="ts">
import { computed } from 'vue'
import type { CompetitorProduct } from '../../../api/competitorMonitoring'
import { t } from '../../../i18n'
import { priceView, rankText } from './competitorCards'

const props = defineProps<{
  current: CompetitorProduct
  previous: CompetitorProduct | null
  currentDate: string
  previousDate: string
  today: string
  previousFailed: boolean
  /** The previous-day read has not answered yet: show a loading cue, never "no data" or "read failed". */
  previousLoading?: boolean
}>()
const days = computed(() => [
  { date: props.previousDate, label: props.currentDate === props.today ? t('cm.yesterday') : '', product: props.previous, failed: props.previousFailed, loading: props.previousLoading === true },
  { date: props.currentDate, label: props.currentDate === props.today ? t('cm.today') : '', product: props.current, failed: false, loading: false },
])
</script>

<template>
  <div class="cp-comparison">
    <table class="cp-cmp-table">
      <thead>
        <tr>
          <th scope="col" class="cp-cmp-metric"></th>
          <th v-for="day in days" :key="day.date" scope="col">
            <span v-if="day.label" class="cp-cmp-tag">{{ day.label }}</span>
            <span class="yfn-num">{{ day.date }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row" class="cp-cmp-metric">{{ t('cm.price') }}</th>
          <td v-for="day in days" :key="day.date">
            <template v-if="day.product?.status === 'available'">
              <strong class="cp-cmp-price" :title="priceView(day.product).title">{{ priceView(day.product).text }}</strong>
              <small>{{ priceView(day.product).label }}</small>
            </template>
            <span v-else-if="day.loading" class="muted" role="status" aria-busy="true"><span class="od-skel-bar" aria-hidden="true" /><span class="yfn-sr-only">{{ t('state.loading') }}</span></span>
            <span v-else class="muted">{{ day.failed ? t('cm.readFailed') : t('cm.noDayData') }}</span>
          </td>
        </tr>
        <tr>
          <th scope="row" class="cp-cmp-metric">{{ t('cm.category') }}</th>
          <td v-for="day in days" :key="day.date">
            <template v-if="day.product?.status === 'available' && day.product.subcategoryRanks.length">
              <span v-for="(rank, index) in day.product.subcategoryRanks" :key="index" class="rank">{{ rankText(rank) }}</span>
            </template>
            <span v-else-if="day.loading" class="muted" role="status" aria-busy="true"><span class="od-skel-bar" aria-hidden="true" /><span class="yfn-sr-only">{{ t('state.loading') }}</span></span>
            <span v-else class="muted">{{ day.failed ? t('cm.readFailed') : day.product?.status === 'available' ? t('cm.category.none') : t('cm.noDayData') }}</span>
            <small v-if="day.product?.dataDate && day.product.dataDate !== day.date">{{ t('cm.sourceDate', { date: day.product.dataDate }) }}</small>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.cp-comparison {
  min-width: 0;
  border: 1px solid var(--yfn-table-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}
.cp-cmp-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: var(--yfn-fs-sm);
  font-variant-numeric: tabular-nums;
}
th, td {
  padding: 5px 8px;
  border-bottom: 1px solid var(--yfn-table-cell-divider);
  border-right: 1px solid var(--yfn-table-cell-divider);
  vertical-align: top;
  overflow-wrap: anywhere;
  text-align: left;
}
tr > :last-child {
  border-right: 0;
}
tbody tr:last-child > * {
  border-bottom: 0;
}
thead th {
  padding: 4px 8px;
  background: var(--yfn-table-head-bg);
  border-bottom-color: var(--yfn-table-head-border);
  color: var(--yfn-table-head-fg);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
}
.cp-cmp-metric {
  width: 88px;
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}
thead .cp-cmp-metric {
  background: var(--yfn-table-head-bg);
}
.cp-cmp-tag {
  display: inline-block;
  margin-right: 5px;
  padding: 0 4px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}
.cp-cmp-price {
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  font-variant-numeric: tabular-nums;
}
.rank {
  display: block;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-body);
  font-variant-numeric: tabular-nums;
}
small {
  display: block;
  margin-top: 1px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}
.muted {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}
</style>
