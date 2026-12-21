<script setup lang="ts">
// Multi-keyword ABA weekly search volume chart (DESIGN.md 6.2). Renders only what operationsChart.ts builds.
import { computed } from 'vue'
import EChart from '../../../components/metrics/EChart.vue'
import { cssToken } from '../../../components/metrics/chartTypes'
import { t } from '../../../i18n'
import type { SourceWeek } from '../../../types/operations'
import { buildTrendOption, type ChartSeriesInput, type TrafficMetric } from '../operationsChart'

const props = defineProps<{ axis: SourceWeek[]; series: ChartSeriesInput[]; metric: TrafficMetric }>()

const option = computed(() =>
  buildTrendOption(props.axis, props.series, {
    axisName: t(props.metric === 'rank' ? 'ops.mt.chart.rank' : 'ops.mt.chart.axis'),
    sourceWeek: t('ops.mt.chart.sourceWeek'),
    zero: t('ops.mt.chart.zero'),
    missing: t('ops.mt.chart.missing'),
    textColor: cssToken('--yfn-chart-text', 'currentColor'),
    gridColor: cssToken('--yfn-chart-grid', 'currentColor'),
    tipBg: cssToken('--yfn-surface-overlay', ''),
    tipBorder: cssToken('--yfn-border-strong', ''),
    tipText: cssToken('--yfn-text-primary', ''),
    monoFont: cssToken('--yfn-font-mono', ''),
  }, props.metric),
)
</script>

<template>
  <EChart :option="option" height="var(--od-chart-h)" :label="t(metric === 'rank' ? 'ops.mt.chart.rankAria' : 'ops.mt.chart.aria', { n: series.length })" />
</template>
