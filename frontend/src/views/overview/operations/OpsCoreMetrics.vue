<script setup lang="ts">
// Hero Daily Trend split card: left selected CNY KPI rail (focal Sales & Net Profit selectors + Units & Ad Spend/TACOS
// tiles) linked to the right daily trend chart, summary strip and coverage/warnings disclosure footer.
import { computed } from 'vue'
import EChart from '../../../components/metrics/EChart.vue'
import { t } from '../../../i18n'
import type { OpsMonthlyResponse, OpsPeriodResponse, OpsTrendPoint } from '../../../types/operationsOverview'
import { compareDecimals } from '../../goals/pgDecimal'
import { opsTrendOption } from './opsChart'
import {
  OPS_TREND_FOCUS,
  exact,
  inclusiveDays,
  marginTier,
  money,
  negative,
  opsLocalText,
  overallTargetText,
  percent,
  units,
  type OpsMarginTier,
  type OpsPeriodStatus,
  type OpsTrendFocus,
} from './opsModel'

const props = defineProps<{
  status: OpsPeriodStatus
  data: OpsPeriodResponse | null
  errorText: string | null
  monthly: OpsMonthlyResponse | null
  month: string
  trendFocus: OpsTrendFocus
}>()

const emit = defineEmits<{ 'update:trendFocus': [value: OpsTrendFocus]; retry: [] }>()

const isLoading = computed(() => props.status === 'loading' || props.status === 'idle')
const salesFocal = computed(() => props.trendFocus === 'sales')
const profitFocal = computed(() => props.trendFocus === 'netProfit' || props.trendFocus === 'netProfitRate')

const summary = computed(() => props.data?.summary ?? null)
const summaryTier = computed(() => marginTier(summary.value?.netProfitRate ?? null))
// A held monthly target is labelled with the month that response belongs to, never with a newer requested anchor.
const monthTag = computed(() => {
  const month = props.monthly?.filters.month ?? props.month
  const m = Number(month.slice(5, 7))
  return m >= 1 && m <= 12 ? t('opov.kpi.monthTag', { month: m }) : month
})
const monthTarget = computed(() => (props.monthly === null ? '—' : overallTargetText(props.monthly.overall.salesTarget, props.monthly.targetsStatus)))
const monthRate = computed(() => percent(props.monthly?.overall.salesCompletionRate ?? null))
const monthProfitTarget = computed(() =>
  props.monthly === null ? '—' : overallTargetText(props.monthly.overall.netProfitTarget, props.monthly.targetsStatus),
)
const monthProfitRate = computed(() => percent(props.monthly?.overall.netProfitCompletionRate ?? null))

function tierText(rateText: string | null, tier: OpsMarginTier): string {
  const formatted = percent(rateText)
  return tier.sign ? `${tier.sign} ${formatted}` : formatted
}

function selectKpi(next: 'sales' | 'netProfit'): void {
  emit('update:trendFocus', next)
}

const peakKey = computed<'sales' | 'netProfit' | 'netProfitRate'>(() => {
  if (props.trendFocus === 'netProfit') return 'netProfit'
  if (props.trendFocus === 'netProfitRate') return 'netProfitRate'
  return 'sales'
})

const peakPoint = computed<{ date: string; value: string } | null>(() => {
  const points = props.data?.trend ?? []
  const key = peakKey.value
  let best: OpsTrendPoint | null = null
  for (const pt of points) {
    const val = pt[key]
    if (val === null) continue
    if (best === null || best[key] === null || compareDecimals(val, best[key]!) > 0) best = pt
  }
  if (best === null || best[key] === null) return null
  return { date: best.date, value: key === 'netProfitRate' ? percent(best[key]) : money(best[key]) }
})
const peakLabel = computed(() => opsLocalText('峰值', 'Peak'))

const coverageText = computed(() => {
  const d = props.data
  if (!d) return ''
  const total = inclusiveDays(d.filters.startDate, d.filters.endDate)
  const covered = Math.max(0, total - d.coverage.missingDates.length)
  return opsLocalText(`已覆盖 ${covered}/${total} 天`, `Covered ${covered}/${total} days`)
})

const option = computed(() =>
  props.data === null
    ? null
    : opsTrendOption({ startDate: props.data.filters.startDate, endDate: props.data.filters.endDate, trend: props.data.trend, focus: props.trendFocus }),
)
const chartLabel = computed(() =>
  props.data === null ? t('opov.trend.title') : t('opov.trend.aria', { start: props.data.filters.startDate, end: props.data.filters.endDate }),
)
const showSalesLegend = computed(() => props.trendFocus === 'all' || props.trendFocus === 'sales')
const showProfitLegend = computed(() => props.trendFocus === 'all' || props.trendFocus === 'netProfit')
const showRateLegend = computed(() => props.trendFocus === 'all' || props.trendFocus === 'netProfit' || props.trendFocus === 'netProfitRate')
</script>

<template>
  <section class="ops-panel ops-hero-card" aria-labelledby="ops-hero-title">
    <div class="ops-panel__head">
      <div class="ops-panel__head-l">
        <h2 id="ops-hero-title" class="ops-panel__title"><span class="ops-panel__bar" aria-hidden="true" />{{ t('opov.trend.title') }}</h2>
        <span v-if="data" class="ops-sub ops-mono">{{ data.filters.startDate }} ~ {{ data.filters.endDate }}</span>
      </div>
      <div class="ops-seg" role="group" :aria-label="t('opov.trend.view')">
        <button v-for="opt in OPS_TREND_FOCUS" :key="opt.value" type="button" class="ops-seg__btn" :class="{ 'is-on': trendFocus === opt.value }"
          :aria-pressed="trendFocus === opt.value" :data-trend="opt.value" @click="emit('update:trendFocus', opt.value)">{{ t(opt.labelKey) }}</button>
      </div>
    </div>

    <div class="ops-hero">
      <div class="ops-kpi-rail" role="group" :aria-label="t('opov.core.label')">
        <button type="button" class="ops-kpi-btn" :class="{ 'is-focal': salesFocal }" :aria-pressed="salesFocal" data-kpi="sales" @click="selectKpi('sales')">
          <span class="ops-kpi__label"><span>{{ t('opov.metric.sales') }}</span><span class="ops-unit">CNY</span></span>
          <span class="ops-kpi__row">
            <span v-if="isLoading" class="ops-skel-bar ops-skel-bar--kpi" aria-hidden="true" />
            <template v-else>
              <span class="ops-kpi__val ops-mono" :class="{ 'is-empty': summary?.sales == null }" :title="exact(summary?.sales ?? null)">{{ money(summary?.sales ?? null) }}</span>
              <span v-if="monthRate !== '—'" class="ops-pill ops-pill--hi ops-mono">{{ monthRate }}</span>
            </template>
          </span>
          <div class="ops-kpi__sub">
            <span>{{ monthTag }}{{ t('opov.kpi.target') }} <strong class="ops-mono" :class="{ 'is-muted': !salesFocal && monthly?.overall.salesTarget == null }">{{ monthTarget }}</strong></span>
            <span>{{ t('opov.kpi.monthCompletion') }} <strong class="ops-mono" :class="{ 'is-muted': !salesFocal && monthRate === '—', 'is-neg': !salesFocal && negative(monthly?.overall.salesCompletionRate ?? null) }">{{ monthRate }}</strong></span>
          </div>
        </button>

        <button type="button" class="ops-kpi-btn" :class="{ 'is-focal': profitFocal }" :aria-pressed="profitFocal" data-kpi="netProfit" @click="selectKpi('netProfit')">
          <span class="ops-kpi__label"><span>{{ t('opov.metric.netProfit') }}</span><span class="ops-unit">CNY</span></span>
          <span class="ops-kpi__row">
            <span v-if="isLoading" class="ops-skel-bar ops-skel-bar--kpi" aria-hidden="true" />
            <template v-else>
              <span class="ops-kpi__val ops-mono" :class="{ 'is-empty': summary?.netProfit == null, 'is-neg': !profitFocal && negative(summary?.netProfit ?? null) }" :title="exact(summary?.netProfit ?? null)">{{ money(summary?.netProfit ?? null) }}</span>
              <span class="ops-pill" :class="`ops-pill--${summaryTier.tier}`">{{ t('opov.metric.netProfitRate') }} <strong class="ops-mono" :class="{ 'is-neg': !profitFocal && negative(summary?.netProfitRate ?? null) }">{{ tierText(summary?.netProfitRate ?? null, summaryTier) }}</strong></span>
            </template>
          </span>
          <span class="ops-kpi__meta">
            <span>{{ monthTag }}{{ t('opov.kpi.target') }} <strong class="ops-mono" :class="{ 'is-muted': !profitFocal && monthly?.overall.netProfitTarget == null }">{{ monthProfitTarget }}</strong></span>
            <span>{{ t('opov.kpi.monthCompletion') }} <strong class="ops-mono" :class="{ 'is-muted': !profitFocal && monthProfitRate === '—', 'is-neg': !profitFocal && negative(monthly?.overall.netProfitCompletionRate ?? null) }">{{ monthProfitRate }}</strong></span>
          </span>
        </button>

        <article class="ops-kpi-tile">
          <div class="ops-kpi__label"><span>{{ t('opov.metric.units') }}</span><span class="ops-unit">{{ t('opov.unit.pieces') }}</span></div>
          <div class="ops-kpi__row">
            <span v-if="isLoading" class="ops-skel-bar ops-skel-bar--kpi" aria-hidden="true" />
            <template v-else>
              <span class="ops-kpi__val ops-mono" :class="{ 'is-empty': summary?.units == null }">{{ units(summary?.units ?? null) }}</span>
              <span class="ops-pill ops-pill--mid">{{ t('opov.unit.pieces') }}</span>
            </template>
          </div>
          <div class="ops-kpi__meta">
            <span class="ops-mono">{{ data ? `${data.filters.startDate} ~ ${data.filters.endDate}` : '—' }}</span>
          </div>
        </article>

        <article class="ops-kpi-tile">
          <div class="ops-kpi__label"><span>{{ t('opov.metric.adSpend') }}</span><span class="ops-unit">CNY</span></div>
          <div class="ops-kpi__row">
            <span v-if="isLoading" class="ops-skel-bar ops-skel-bar--kpi" aria-hidden="true" />
            <template v-else>
              <span class="ops-kpi__val ops-mono" :class="{ 'is-empty': summary?.adSpend == null }" :title="exact(summary?.adSpend ?? null)">{{ money(summary?.adSpend ?? null) }}</span>
              <span class="ops-pill ops-pill--low">TACOS <strong class="ops-mono">{{ percent(summary?.tacos ?? null) }}</strong></span>
            </template>
          </div>
          <div class="ops-kpi__meta">
            <span>CNY</span>
            <RouterLink :to="{ name: 'adv-campaigns' }" class="ops-link">{{ t('nav.campaigns') }} <span aria-hidden="true">↗</span></RouterLink>
          </div>
        </article>
      </div>

      <div class="ops-plot-pane">
        <div class="ops-plot-bar">
          <div v-if="data" class="ops-plot-summary">
            <span>{{ t('opov.metric.sales') }} <strong class="ops-mono">{{ money(summary?.sales ?? null) }}</strong></span>
            <span>{{ t('opov.metric.netProfit') }} <strong class="ops-mono" :class="{ 'is-neg': negative(summary?.netProfit ?? null) }">{{ money(summary?.netProfit ?? null) }}</strong></span>
            <span>{{ t('opov.metric.netProfitRate') }} <strong class="ops-mono" :class="{ 'is-neg': negative(summary?.netProfitRate ?? null) }">{{ tierText(summary?.netProfitRate ?? null, summaryTier) }}</strong></span>
            <span v-if="peakPoint">{{ peakLabel }} <strong class="ops-mono">{{ peakPoint.value }}</strong> ({{ peakPoint.date.slice(5) }})</span>
          </div>
          <div class="ops-legend" aria-hidden="true">
            <span :class="{ 'is-dim': !showSalesLegend }"><i class="ops-swatch ops-swatch--sales" />{{ t('opov.metric.sales') }} (CNY)</span>
            <span :class="{ 'is-dim': !showProfitLegend }"><i class="ops-swatch ops-swatch--profit" />{{ t('opov.metric.netProfit') }} (CNY)</span>
            <span :class="{ 'is-dim': !showRateLegend }"><i class="ops-swatch ops-swatch--rate" />{{ t('opov.metric.netProfitRate') }} (%)</span>
          </div>
        </div>

        <div v-if="status === 'invalid'" class="ops-frame"><span class="ops-badge ops-badge--warn">{{ t('opov.state.fixDate') }}</span></div>
        <div v-else-if="isLoading" class="ops-skel ops-skel--chart" :aria-label="t('opov.state.loading')">
          <div class="ops-skel__top"><span class="ops-skel__pill">{{ t('opov.state.loading') }}</span></div>
          <div class="ops-skel-bar ops-skel-bar--plot" />
        </div>
        <div v-else-if="status === 'error'" class="ops-frame">
          <span class="ops-badge ops-badge--danger" role="alert">{{ errorText }}</span>
          <button type="button" class="ops-btn" @click="emit('retry')">{{ t('opov.action.retry') }}</button>
        </div>
        <div v-else-if="data && data.dataStatus === 'empty'" class="ops-frame"><span class="ops-badge">{{ t('opov.state.empty') }}</span></div>
        <EChart v-else-if="option" :option="option" height="244px" :label="chartLabel" />

        <div v-if="data" class="ops-plot-foot" :data-period-quality="data.coverage.missingDates.length || data.warnings.length ? '' : undefined">
          <span class="ops-mono">{{ coverageText }} · {{ t('opov.coverage.range') }} {{ data.coverage.startDate ?? '—' }} ~ {{ data.coverage.endDate ?? '—' }}</span>
          <div v-if="data.coverage.missingDates.length || data.warnings.length" class="ops-plot-foot__warns">
            <details v-if="data.coverage.missingDates.length" class="ops-warns">
              <summary>{{ t('opov.coverage.missing', { count: data.coverage.missingDates.length }) }}</summary>
              <p class="ops-mono">{{ data.coverage.missingDates.join(', ') }}</p>
            </details>
            <details v-if="data.warnings.length" class="ops-warns">
              <summary>{{ t('opov.warnings', { count: data.warnings.length }) }}</summary>
              <ul><li v-for="(warning, index) in data.warnings" :key="index">{{ warning }}</li></ul>
            </details>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
