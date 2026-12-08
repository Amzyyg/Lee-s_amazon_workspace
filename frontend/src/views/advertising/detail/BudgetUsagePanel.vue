<script setup lang="ts">
// v1.2 Budget usage (DESIGN_APPROVAL_V1_2 4.3). Campaign detail Overview tab, after TrendPanel.
// Order: header > summary grid (period usage + delta, paired sums, day coverage, last known daily budget)
// > partial banner > collapsible daily breakdown. Every number comes from the server; nothing is computed here.
// The last known daily budget is shown as a separate reference tile and never feeds the ratio.
import { computed, ref } from 'vue'
import type { ApiError } from '../../../api/http'
import DataState from '../../../components/state/DataState.vue'
import StateNotice from '../../../components/state/StateNotice.vue'
import ComparisonDelta from '../../../components/value/ComparisonDelta.vue'
import MetricValue from '../../../components/value/MetricValue.vue'
import UsageValue from '../../../components/value/UsageValue.vue'
import type { RequestPhase } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { BudgetUsageResponse } from '../../../types/adsParity'
import type { MetricValue as MetricValueType } from '../../../types/common'
import { formatTimestamp } from '../../../utils/format'

const props = withDefaults(
  defineProps<{
    response: BudgetUsageResponse | null
    phase: RequestPhase
    error: ApiError | null
    stale?: boolean
  }>(),
  { stale: false },
)

const emit = defineEmits<{ retry: [] }>()

const item = computed(() => props.response?.item ?? null)
const current = computed(() => item.value?.current ?? null)
const previous = computed(() => item.value?.previous ?? null)
const partial = computed(() => current.value !== null && current.value.pairedDays < current.value.expectedDays)
const dailyOpen = ref(false)

const lastKnown = computed<MetricValueType | undefined>(() => {
  const value = item.value?.lastKnownDailyBudget
  return value ? { value: value.value, state: value.state } : undefined
})

const gapCounts = computed(() => {
  const c = current.value
  if (c === null) return []
  return [
    { key: 'cost', text: t('budget.missingCostDays', { count: c.missingCostDates.length }), dates: c.missingCostDates },
    { key: 'budget', text: t('budget.missingBudgetDays', { count: c.missingBudgetDates.length }), dates: c.missingBudgetDates },
    { key: 'zero', text: t('budget.zeroBudgetDays', { count: c.zeroBudgetDates.length }), dates: c.zeroBudgetDates },
    { key: 'invalid', text: t('budget.invalidDays', { count: c.invalidDates.length }), dates: c.invalidDates },
  ].filter((entry) => entry.dates.length > 0)
})
</script>

<template>
  <section class="bu yfn-panel" :aria-label="t('budget.title')">
    <header class="bu__head">
      <h3 class="yfn-section-title bu__title">{{ t('budget.title') }}</h3>
      <span v-if="current" class="yfn-num yfn-secondary">{{ current.period.start }} - {{ current.period.end }}</span>
      <span class="yfn-muted bu__tz">{{ t('budget.timezone') }}</span>
      <span v-if="response?.asOf" class="yfn-muted bu__tz">{{ t('provenance.asOf') }}: {{ formatTimestamp(response.asOf) }}</span>
    </header>
    <p class="bu__sub yfn-muted">{{ t('budget.subtitle') }}</p>

    <DataState
      :phase="phase"
      :error="error"
      :has-data="response !== null"
      :is-empty="current === null || current.days.length === 0"
      :meta="response"
      :stale="stale"
      :idle-title="t('budget.idle')"
      :empty-title="t('budget.empty')"
      :skeleton-rows="3"
      @retry="emit('retry')"
    >
      <template v-if="current && item">
        <div class="bu__grid">
          <div class="bu__tile">
            <span class="bu__label">{{ t('budget.periodUsage') }}</span>
            <span class="bu__value"><UsageValue :usage="current.usage" meter /></span>
            <ComparisonDelta :cmp="item.periodUsageComparison" format="percent" polarity="neutral" />
            <span class="yfn-muted bu__note">
              {{ previous ? t('budget.vsPrevious', { start: previous.period.start, end: previous.period.end }) : t('budget.noPrevious') }}
            </span>
          </div>
          <div class="bu__tile">
            <span class="bu__label">{{ t('budget.pairedSums') }}</span>
            <span class="bu__value bu__pair">
              <MetricValue :metric="current.sumCost" format="currency" />
              <span aria-hidden="true">/</span>
              <MetricValue :metric="current.sumBudget" format="currency" />
              <span v-if="item.currency" class="yfn-muted">{{ item.currency }}</span>
            </span>
            <span class="yfn-muted bu__note">{{ t('budget.pairedSumsHint') }}</span>
          </div>
          <div class="bu__tile" :class="{ 'bu__tile--warn': partial }">
            <span class="bu__label">{{ t('budget.coverage') }}</span>
            <span class="bu__value yfn-num">{{ t('budget.pairedDays', { paired: current.pairedDays, expected: current.expectedDays }) }}</span>
            <ul v-if="gapCounts.length > 0" class="bu__gaps">
              <li v-for="gap in gapCounts" :key="gap.key" :title="gap.dates.join(', ')">{{ gap.text }}</li>
            </ul>
          </div>
          <div class="bu__tile bu__tile--ref">
            <span class="bu__label">{{ t('budget.lastKnown') }}</span>
            <span class="bu__value"><MetricValue :metric="lastKnown" format="currency" /></span>
            <span class="yfn-muted bu__note">
              <template v-if="item.lastKnownDailyBudget.asOfDate">{{ t('budget.lastKnownAsOf', { date: item.lastKnownDailyBudget.asOfDate }) }}. </template>
              {{ t('budget.lastKnownHint') }}
            </span>
          </div>
        </div>

        <StateNotice
          v-if="partial"
          kind="partial"
          variant="banner"
          :title="t('budget.partialTitle', { paired: current.pairedDays, expected: current.expectedDays })"
          :detail="t('budget.partialDetail')"
        />

        <div class="bu__daily">
          <button type="button" class="bu__toggle" :aria-expanded="dailyOpen" @click="dailyOpen = !dailyOpen">
            {{ t('budget.daily', { count: current.days.length }) }}
          </button>
          <el-table v-if="dailyOpen" :data="current.days" row-key="date" size="small" border :max-height="360">
            <el-table-column :label="t('budget.date')" width="120">
              <template #default="{ row }"><span class="yfn-num">{{ row.date }}</span></template>
            </el-table-column>
            <el-table-column :label="t('budget.cost')" align="right" min-width="112">
              <template #default="{ row }"><MetricValue :metric="row.cost" format="currency" /></template>
            </el-table-column>
            <el-table-column :label="t('budget.budget')" align="right" min-width="112">
              <template #default="{ row }"><MetricValue :metric="row.budget" format="currency" /></template>
            </el-table-column>
            <el-table-column :label="t('budget.budgetSourceDate')" width="150">
              <template #default="{ row }">
                <span v-if="row.budgetSourceDate" class="yfn-num">{{ row.budgetSourceDate }}</span>
                <span v-else class="yfn-muted">{{ t('value.missing') }}</span>
              </template>
            </el-table-column>
            <el-table-column :label="t('budget.usage')" min-width="180">
              <template #default="{ row }"><UsageValue :usage="row.usage" meter /></template>
            </el-table-column>
          </el-table>
        </div>
      </template>
    </DataState>
  </section>
</template>

<style scoped>
.bu {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
  padding: var(--yfn-space-3) var(--yfn-space-4);
}

.bu__head {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-3);
  align-items: baseline;
}

.bu__title {
  margin: 0;
}

.bu__tz {
  font-size: var(--yfn-fs-xs);
}

.bu__sub {
  margin: 0;
  font-size: var(--yfn-fs-sm);
}

.bu__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: var(--yfn-space-3);
}

.bu__tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: var(--yfn-space-2) var(--yfn-space-3);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
}

.bu__tile--warn {
  border-color: var(--yfn-warning-600);
}

.bu__tile--ref {
  border-style: dashed;
  background: var(--yfn-surface-sunken);
}

.bu__label {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.bu__value {
  font-size: var(--yfn-fs-lg);
}

.bu__pair {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-1);
  align-items: baseline;
}

.bu__note {
  font-size: var(--yfn-fs-xs);
}

.bu__gaps {
  margin: 0;
  padding-left: var(--yfn-space-4);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-warning-600);
}

.bu__daily {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
  margin-top: var(--yfn-space-2);
}

.bu__toggle {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-brand-600);
  cursor: pointer;
}

@media (max-width: 639px) {
  .bu__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
