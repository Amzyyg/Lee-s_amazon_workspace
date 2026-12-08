<script setup lang="ts">
// 30-day daily trend of ONE metric at a time (a segmented selector switches it; units and money never share an axis).
// The axis is the full trend window: a date the server did not publish, or a null value, is a visible gap (not 0).
// The selected day, the previous day and the same day last week are marked separately.
import { computed, ref, watch } from 'vue'
import EChart from '../../components/metrics/EChart.vue'
import { t } from '../../i18n'
import type { BdTrendPoint, BdWindow } from '../../types/businessDiagnostics'
import { trendOption } from './diagnosticsCharts'
import { fmt, trendPointOf, trendValues, windowDates, type TrendKey, type TrendMetricDef } from './diagnosticsFormat'

const props = defineProps<{
  headingId: string
  window: BdWindow
  points: readonly BdTrendPoint[]
  metrics: readonly TrendMetricDef[]
  selected: string
  prevDay: string
  prevWeek: string
  unit: string | null
}>()

const metricKey = ref<TrendKey>(props.metrics[0]?.key ?? 'sales')
watch(
  () => props.metrics.map((metric) => metric.key).join(),
  () => {
    if (!props.metrics.some((metric) => metric.key === metricKey.value)) metricKey.value = props.metrics[0]?.key ?? 'sales'
  },
)
const def = computed(() => props.metrics.find((metric) => metric.key === metricKey.value) ?? props.metrics[0]!)
const dates = computed(() => windowDates(props.window))
const values = computed(() => trendValues(props.points, dates.value, def.value.key))
const segments = computed(() => dates.value.map((date) => trendPointOf(props.points, date)?.segment ?? null))
const gaps = computed(() => values.value.filter((value) => value === null).length)
const unitText = computed(() => (def.value.kind === 'money' ? props.unit : null))

const option = computed(() =>
  trendOption({
    dates: dates.value,
    values: values.value,
    segments: segments.value,
    label: t(def.value.labelKey),
    format: (value) => `${fmt(String(value), def.value.kind)}${unitText.value ? ` ${unitText.value}` : ''}`,
    colorToken: def.value.colorToken,
    signed: def.value.signed,
    highlight: { selected: props.selected, prevDay: props.prevDay, prevWeek: props.prevWeek },
    extra: (index) => {
      if (def.value.key !== 'campaignAdSpend') return []
      const point = trendPointOf(props.points, dates.value[index] ?? '')
      return point !== null && point.campaignAdSpend === null ? [t('bd.trend.noCampaignRow')] : []
    },
  }),
)
</script>

<template>
  <section class="bd-panel bd-trend" :aria-labelledby="headingId">
    <header class="bd-panel__head">
      <h2 :id="headingId" class="bd-panel__title">{{ t('bd.trend.title') }}</h2>
      <el-radio-group v-model="metricKey" size="small" class="yfn-seg" :aria-label="t('bd.trend.metric')">
        <el-radio-button v-for="metric in metrics" :key="metric.key" :value="metric.key">{{ t(metric.labelKey) }}</el-radio-button>
      </el-radio-group>
    </header>
    <EChart :option="option" height="var(--bd-trend-h)" :label="t('bd.trend.aria', { metric: t(def.labelKey) })" />
    <footer class="bd-trend__legend">
      <span class="bd-key bd-key--selected">{{ t('bd.trend.selected') }} {{ selected }}</span>
      <span class="bd-key bd-key--prev">{{ t('bd.trend.prevDay') }} {{ prevDay }}</span>
      <span class="bd-key bd-key--week">{{ t('bd.trend.prevWeek') }} {{ prevWeek }}</span>
      <span class="bd-key bd-key--seg-earlier">{{ t('bd.segment.earlier16') }}</span>
      <span class="bd-key bd-key--seg-previous">{{ t('bd.segment.previous7') }}</span>
      <span class="bd-key bd-key--seg-recent" :style="{ '--bd-key-c': `var(${def.colorToken})` }">{{ t('bd.segment.recent7') }}</span>
      <span v-if="gaps > 0" class="bd-trend__gaps">{{ t('bd.trend.gaps', { count: gaps }) }}</span>
    </footer>
  </section>
</template>
