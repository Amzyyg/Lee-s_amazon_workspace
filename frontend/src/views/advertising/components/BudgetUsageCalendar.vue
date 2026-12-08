<script setup lang="ts">
// Daily budget-utilization calendar for one campaign period (loaded on demand from the budget-usage endpoint).
// Only days where BOTH spend and budget exist are paired into the period ratio; a zero budget and missing data are
// distinct neutral states. Nothing is carried forward from another day.
import { computed, onMounted, ref } from 'vue'
import { fetchBudgetUsage } from '../../../api/advertising'
import DataState from '../../../components/state/DataState.vue'
import ConversionNote from '../../../components/value/ConversionNote.vue'
import { useDisplayCurrency } from '../../../composables/useDisplayCurrency'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { BudgetUsageDay, BudgetUsagePeriod } from '../../../types/adsParity'
import type { CampaignAddress } from '../../../types/adsWorkflow'
import { formatDecimal } from '../../../utils/format'
import { weekdayFromMonday } from '../adsDates'
import { usageLabel, usageTone } from '../adsFormat'

const props = defineProps<{ address: CampaignAddress; period: 'current' | 'previous' }>()

const usage = useRequest(fetchBudgetUsage)
const displayCurrency = useDisplayCurrency()
// The previous period only exists when a comparison is requested; the current-only view needs none.
const comparison = computed(() => props.period === 'previous')

onMounted(() => {
  void usage.run({ ...props.address, comparison: comparison.value, displayCurrency: displayCurrency.value })
})

const item = computed(() => usage.data.value?.item ?? null)
const block = computed<BudgetUsagePeriod | null>(() => (props.period === 'previous' ? (item.value?.previous ?? null) : (item.value?.current ?? null)))
const active = ref<number | null>(null)
const day = computed<BudgetUsageDay | null>(() => {
  const days = block.value?.days ?? []
  const index = active.value ?? days.length - 1
  return days[index] ?? null
})
const offset = computed(() => (block.value && block.value.days[0] ? weekdayFromMonday(block.value.days[0].date) : 0))

function money(metric: { value: string | null } | undefined): string {
  return metric?.value == null ? '—' : formatDecimal(metric.value, 'currency')
}
function dayText(d: BudgetUsageDay): string {
  return usageLabel(d.usage.state, d.usage.value, d.cost.value !== null || d.budget.value !== null)
}
const summaryTone = computed(() => (block.value ? usageTone(block.value.usage.state, block.value.usage.value) : 'none'))
const summaryText = computed(() =>
  block.value ? usageLabel(block.value.usage.state, block.value.usage.value, block.value.sumCost.value !== null || block.value.sumBudget.value !== null) : '',
)
</script>

<template>
  <div class="cal">
    <DataState
      :phase="usage.phase.value"
      :error="usage.error.value"
      :has-data="usage.data.value !== null"
      :is-empty="block === null"
      :meta="usage.data.value"
      :skeleton-rows="3"
      :empty-title="t('ads.usage.noData')"
      @retry="usage.retry"
    >
      <template v-if="block">
        <p class="cal__cur">
          <span v-if="item?.currency" class="yfn-muted">{{ item.currency }}</span>
          <span v-if="item?.inputCurrency && item.inputCurrency !== item.currency" class="yfn-muted">{{ t('currency.budgetInput', { currency: item.inputCurrency }) }}</span>
          <ConversionNote :conversion="usage.data.value?.conversion ?? null" :requested="displayCurrency" />
        </p>
        <div class="cal__summary" :class="`cal__summary--${summaryTone}`">
          <strong class="cal__big">{{ summaryText }}</strong>
          <span class="cal__range yfn-num">{{ block.period.start }} ~ {{ block.period.end }}</span>
          <dl class="ads-facts">
            <dt>{{ t('ads.usage.spend') }}</dt><dd class="yfn-num">{{ money(block.sumCost) }}</dd>
            <dt>{{ t('ads.usage.budgetTotal') }}</dt><dd class="yfn-num">{{ money(block.sumBudget) }}</dd>
            <dt>{{ t('ads.usage.pairedDays') }}</dt><dd class="yfn-num">{{ block.pairedDays }} / {{ block.expectedDays }}</dd>
          </dl>
          <p class="cal__note">{{ t('ads.usage.note') }}</p>
        </div>
        <div class="cal__grid" role="group" :aria-label="t('ads.usage.dailyGrid')">
          <span v-for="n in offset" :key="`pad${n}`" class="cal__pad" aria-hidden="true" />
          <button
            v-for="(d, index) in block.days"
            :key="d.date"
            type="button"
            class="cal__day"
            :class="[`cal__day--${usageTone(d.usage.state, d.usage.value)}`, { 'is-active': index === (active ?? block.days.length - 1) }]"
            :aria-label="`${d.date} ${dayText(d)}; ${t('ads.usage.spend')} ${money(d.cost)}; ${t('ads.usage.budget')} ${money(d.budget)}`"
            @click="active = index"
            @mouseenter="active = index"
            @focus="active = index"
          >
            {{ Number(d.date.slice(8)) }}
          </button>
        </div>
        <div v-if="day" class="cal__detail">
          <strong class="yfn-num">{{ day.date }}</strong>
          <span>{{ dayText(day) }}</span>
          <span class="yfn-num">{{ t('ads.usage.spend') }} {{ money(day.cost) }}</span>
          <span class="yfn-num">{{ t('ads.usage.budget') }} {{ money(day.budget) }}</span>
        </div>
        <ul class="cal__legend" aria-hidden="true">
          <li><i class="cal__sw cal__day--low" />{{ t('ads.usage.low') }}</li>
          <li><i class="cal__sw cal__day--mid" />{{ t('ads.usage.mid') }}</li>
          <li><i class="cal__sw cal__day--over" />{{ t('ads.usage.over') }}</li>
          <li><i class="cal__sw cal__day--none" />{{ t('ads.usage.noData') }}</li>
          <li><i class="cal__sw cal__day--zero" />{{ t('ads.usage.zeroBudget') }}</li>
        </ul>
      </template>
    </DataState>
  </div>
</template>

<style scoped>
.cal__cur {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--yfn-space-2);
  margin: 0 0 var(--yfn-space-1);
  font-size: var(--yfn-fs-xs);
}

.cal {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
  min-width: 280px;
  font-size: var(--yfn-fs-sm);
}

.cal__summary {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-1);
  padding: var(--yfn-space-2);
  border-left: 4px solid var(--yfn-gray-400);
  background: var(--yfn-surface-sunken);
}

.cal__summary--low {
  border-left-color: var(--yfn-success-600);
}

.cal__summary--mid {
  border-left-color: var(--yfn-warning-600);
}

.cal__summary--over {
  border-left-color: var(--yfn-danger-600);
}

.cal__big {
  font-size: var(--yfn-fs-xl);
}

.cal__range,
.cal__note {
  margin: 0;
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
}

.cal__grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 3px;
}

.cal__day {
  height: 28px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  cursor: pointer;
  background: var(--yfn-gray-100);
  color: var(--yfn-text-primary);
}

.cal__day--low {
  background: var(--yfn-success-50);
  border-color: var(--yfn-success-600);
}

.cal__day--mid {
  background: var(--yfn-warning-50);
  border-color: var(--yfn-warning-600);
}

.cal__day--over {
  background: var(--yfn-danger-50);
  border-color: var(--yfn-danger-600);
}

.cal__day--zero {
  background: var(--yfn-whatif-hatch);
}

.cal__day.is-active {
  box-shadow: var(--yfn-focus-ring);
}

.cal__detail {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-1) var(--yfn-space-3);
}

.cal__legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-1) var(--yfn-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
}

.cal__sw {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 4px;
  border: 1px solid var(--yfn-border-strong);
  border-radius: 2px;
}
</style>
