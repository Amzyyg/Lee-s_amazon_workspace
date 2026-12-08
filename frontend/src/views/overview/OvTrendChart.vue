<script setup lang="ts">
// Daily development of one metric for one currency line. Every day of the requested period is on the axis; a day with
// no value is a gap (no point, no bar), never a zero.
import { computed, ref } from 'vue'
import EChart from '../../components/metrics/EChart.vue'
import { t } from '../../i18n'
import type { DateRange } from '../../types/common'
import type { OverviewTrendSeries } from '../../types/overview'
import { buildAxis } from '../../utils/trend'
import { gapCount, metricsOnAxis, trendOption } from './overviewCharts'
import { metricText, type KpiDef } from './overviewMetrics'

const props = defineProps<{
  def: KpiDef
  series: OverviewTrendSeries | null
  /** Requested period, so days the series omits still appear as gaps. */
  period: DateRange | null
}>()

const display = ref<'chart' | 'rows'>('chart')
const dates = computed(() =>
  props.series === null ? [] : buildAxis(props.series.points.map((point) => point.date), props.period),
)
const metrics = computed(() => (props.series === null ? [] : metricsOnAxis(dates.value, props.series.points, props.def.key)))
const gaps = computed(() => gapCount(metrics.value))
const currency = computed(() => props.series?.currency ?? null)
const option = computed(() => trendOption({ def: props.def, dates: dates.value, metrics: metrics.value, currency: currency.value }))
const ariaLabel = computed(() =>
  t('overview.trend.aria', {
    metric: t(props.def.labelKey),
    start: dates.value[0] ?? '',
    end: dates.value[dates.value.length - 1] ?? '',
    currency: props.def.money ? (currency.value ?? '') : '',
  }),
)
</script>

<template>
  <section class="ov-plot" aria-labelledby="ov-sales-plot-title">
    <header class="ov-plot__head">
      <div>
        <span class="ov-kicker">{{ t('overview.trend.title') }}</span>
        <h3 id="ov-sales-plot-title">{{ t(def.labelKey) }} <small v-if="def.money && currency">{{ currency }}</small></h3>
      </div>
      <div class="ov-display" role="group" :aria-label="t('overview.ws.display')">
        <button type="button" :aria-pressed="display === 'chart'" @click="display = 'chart'">{{ t('overview.ws.chart') }}</button>
        <button type="button" :aria-pressed="display === 'rows'" @click="display = 'rows'">{{ t('overview.ws.dailyValues') }}</button>
      </div>
    </header>
    <template v-if="series !== null && dates.length > 0">
      <EChart v-show="display === 'chart'" :option="option" height="var(--ov-chart-h-hero)" :label="ariaLabel" />
      <div v-if="display === 'rows'" class="ov-daily-scroll" role="region" tabindex="0" :aria-label="ariaLabel">
        <table class="ov-register">
          <caption class="yfn-sr-only">{{ ariaLabel }}</caption>
          <thead><tr><th scope="col">{{ t('overview.ws.day') }}</th><th scope="col">{{ t(def.labelKey) }} {{ def.money ? currency : '' }}</th></tr></thead>
          <tbody><tr v-for="(date, index) in dates" :key="date">
            <th scope="row">{{ date }}</th>
            <td>{{ metrics[index] === undefined ? t('overview.tip.noData') : metricText(metrics[index], def.format) }}</td>
          </tr></tbody>
        </table>
      </div>
    </template>
    <p v-else class="ov-note">{{ t('overview.trend.none') }}</p>
    <p v-if="gaps > 0" class="ov-note ov-note--warn">{{ t('overview.trend.gaps', { count: gaps }) }}</p>
  </section>
</template>
