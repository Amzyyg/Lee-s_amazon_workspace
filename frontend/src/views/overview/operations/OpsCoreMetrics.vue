<script setup lang="ts">
// Six CNY period measures (sales, net profit + rate, units, ad spend + TACOS) and the daily trend. The sales cell also
// shows the current month's overall goal and completion, labelled with that month; it is not a period total.
import { computed } from 'vue'
import EChart from '../../../components/metrics/EChart.vue'
import { t } from '../../../i18n'
import type { OpsMonthlyResponse, OpsPeriodResponse } from '../../../types/operationsOverview'
import { opsTrendOption } from './opsChart'
import { OPS_TREND_FOCUS, exact, money, negative, overallTargetText, percent, units, type OpsPeriodStatus, type OpsTrendFocus } from './opsModel'

const props = defineProps<{
  status: OpsPeriodStatus
  data: OpsPeriodResponse | null
  errorText: string | null
  monthly: OpsMonthlyResponse | null
  month: string
  trendFocus: OpsTrendFocus
}>()

const emit = defineEmits<{ 'update:trendFocus': [value: OpsTrendFocus]; retry: [] }>()

const summary = computed(() => props.data?.summary ?? null)
// A held monthly target is labelled with the month that response belongs to, never with a newer requested anchor.
const monthTag = computed(() => {
  const month = props.monthly?.filters.month ?? props.month
  const m = Number(month.slice(5, 7))
  return m >= 1 && m <= 12 ? t('opov.kpi.monthTag', { month: m }) : month
})
const monthTarget = computed(() => (props.monthly === null ? '—' : overallTargetText(props.monthly.overall.salesTarget, props.monthly.targetsStatus)))
const monthRate = computed(() => percent(props.monthly?.overall.salesCompletionRate ?? null))

const option = computed(() =>
  props.data === null
    ? null
    : opsTrendOption({ startDate: props.data.filters.startDate, endDate: props.data.filters.endDate, trend: props.data.trend, focus: props.trendFocus }),
)
const chartLabel = computed(() =>
  props.data === null ? t('opov.trend.title') : t('opov.trend.aria', { start: props.data.filters.startDate, end: props.data.filters.endDate }),
)
const dim = (key: OpsTrendFocus): boolean => props.trendFocus !== 'all' && props.trendFocus !== key
</script>

<template>
  <section class="ops-core" :aria-label="t('opov.core.label')">
    <div class="ops-kpis">
      <article class="ops-kpi ops-kpi--brand">
        <div class="ops-kpi__label"><span>{{ t('opov.metric.sales') }}</span><span class="ops-unit">CNY</span></div>
        <div class="ops-kpi__row">
          <span class="ops-kpi__val ops-mono" :class="{ 'is-empty': summary?.sales == null }" :title="exact(summary?.sales ?? null)">{{ money(summary?.sales ?? null) }}</span>
        </div>
        <div class="ops-kpi__sub">
          <span>{{ monthTag }}{{ t('opov.kpi.target') }} <strong class="ops-mono" :class="{ 'is-muted': monthly?.overall.salesTarget == null }">{{ monthTarget }}</strong></span>
          <span>{{ t('opov.kpi.monthCompletion') }} <strong class="ops-mono" :class="{ 'is-muted': monthRate === '—', 'is-neg': negative(monthly?.overall.salesCompletionRate ?? null) }">{{ monthRate }}</strong></span>
        </div>
      </article>
      <article class="ops-kpi ops-kpi--profit">
        <div class="ops-kpi__label"><span>{{ t('opov.metric.netProfit') }}</span><span class="ops-unit">CNY</span></div>
        <div class="ops-kpi__row">
          <span class="ops-kpi__val ops-mono" :class="{ 'is-empty': summary?.netProfit == null, 'is-neg': negative(summary?.netProfit ?? null) }" :title="exact(summary?.netProfit ?? null)">{{ money(summary?.netProfit ?? null) }}</span>
          <span class="ops-pill">{{ t('opov.metric.netProfitRate') }} <strong class="ops-mono" :class="{ 'is-neg': negative(summary?.netProfitRate ?? null) }">{{ percent(summary?.netProfitRate ?? null) }}</strong></span>
        </div>
      </article>
      <article class="ops-kpi">
        <div class="ops-kpi__label"><span>{{ t('opov.metric.units') }}</span><span class="ops-unit">{{ t('opov.unit.pieces') }}</span></div>
        <div class="ops-kpi__row">
          <span class="ops-kpi__val ops-mono" :class="{ 'is-empty': summary?.units == null }">{{ units(summary?.units ?? null) }}</span>
        </div>
      </article>
      <article class="ops-kpi ops-kpi--ads">
        <div class="ops-kpi__label"><span>{{ t('opov.metric.adSpend') }}</span><span class="ops-unit">CNY</span></div>
        <div class="ops-kpi__row">
          <span class="ops-kpi__val ops-mono" :class="{ 'is-empty': summary?.adSpend == null }" :title="exact(summary?.adSpend ?? null)">{{ money(summary?.adSpend ?? null) }}</span>
          <span class="ops-pill">TACOS <strong class="ops-mono">{{ percent(summary?.tacos ?? null) }}</strong></span>
        </div>
      </article>
    </div>

    <div v-if="data && (data.coverage.missingDates.length || data.warnings.length)" class="ops-quality" data-period-quality>
      <span class="ops-mono">{{ t('opov.coverage.range') }} {{ data.coverage.startDate ?? '—' }} ~ {{ data.coverage.endDate ?? '—' }}</span>
      <details v-if="data.coverage.missingDates.length" class="ops-warns">
        <summary>{{ t('opov.coverage.missing', { count: data.coverage.missingDates.length }) }}</summary>
        <p class="ops-mono">{{ data.coverage.missingDates.join(', ') }}</p>
      </details>
      <details v-if="data.warnings.length" class="ops-warns">
        <summary>{{ t('opov.warnings', { count: data.warnings.length }) }}</summary>
        <ul><li v-for="(warning, index) in data.warnings" :key="index">{{ warning }}</li></ul>
      </details>
    </div>

    <div class="ops-panel">
      <div class="ops-panel__head">
        <div class="ops-panel__head-l">
          <h2 class="ops-panel__title"><span class="ops-panel__bar" aria-hidden="true" />{{ t('opov.trend.title') }}</h2>
          <div class="ops-legend" aria-hidden="true">
            <span :class="{ 'is-dim': dim('sales') }"><i class="ops-swatch ops-swatch--sales" />{{ t('opov.metric.sales') }} (CNY)</span>
            <span :class="{ 'is-dim': dim('netProfit') }"><i class="ops-swatch ops-swatch--profit" />{{ t('opov.metric.netProfit') }} (CNY)</span>
            <span :class="{ 'is-dim': dim('netProfitRate') }"><i class="ops-swatch ops-swatch--rate" />{{ t('opov.metric.netProfitRate') }} (%)</span>
          </div>
          <span v-if="data" class="ops-sub ops-mono">{{ data.filters.startDate }} ~ {{ data.filters.endDate }}</span>
        </div>
        <div class="ops-seg" role="group" :aria-label="t('opov.trend.view')">
          <button v-for="opt in OPS_TREND_FOCUS" :key="opt.value" type="button" class="ops-seg__btn" :class="{ 'is-on': trendFocus === opt.value }"
            :aria-pressed="trendFocus === opt.value" :data-trend="opt.value" @click="emit('update:trendFocus', opt.value)">{{ t(opt.labelKey) }}</button>
        </div>
      </div>
      <div v-if="status === 'invalid'" class="ops-frame"><span class="ops-badge ops-badge--warn">{{ t('opov.state.fixDate') }}</span></div>
      <div v-else-if="status === 'loading' || status === 'idle'" class="ops-frame"><span class="ops-badge ops-badge--info">{{ t('opov.state.loading') }}</span></div>
      <div v-else-if="status === 'error'" class="ops-frame">
        <span class="ops-badge ops-badge--danger" role="alert">{{ errorText }}</span>
        <button type="button" class="ops-btn" @click="emit('retry')">{{ t('opov.action.retry') }}</button>
      </div>
      <div v-else-if="data && data.dataStatus === 'empty'" class="ops-frame"><span class="ops-badge">{{ t('opov.state.empty') }}</span></div>
      <EChart v-else-if="option" :option="option" height="232px" :label="chartLabel" />
    </div>
  </section>
</template>
