<script setup lang="ts">
// Collapsible precision trend panel: metric picker, coverage, comparison periods.
// Null points render as gaps, never zero. Previous period renders as dashed lines when aligned.
import type { LineSeriesOption } from 'echarts/charts'
import { computed, ref, watch } from 'vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import type { MetricDef } from '../../config/metrics'
import { t } from '../../i18n'
import type { CampaignMetricKey, TrendSeries } from '../../types/advertising'
import type { ComparisonMeta, Coverage } from '../../types/common'
import { buildAxis, previousOffsetDays, previousOnAxis, valuesOnAxis } from '../../utils/trend'
import { cssToken, type TrendChartOption } from './chartTypes'
import EChart from './EChart.vue'
import MetricPicker from './MetricPicker.vue'

const props = defineProps<{
  series: TrendSeries[] | null
  defs: readonly MetricDef<CampaignMetricKey>[]
  selected: CampaignMetricKey[]
  coverage: Coverage | null
  comparison: ComparisonMeta | null
}>()

const emit = defineEmits<{ 'update:selected': [value: CampaignMetricKey[]] }>()

const bp = useBreakpoint()
const open = ref(!bp.below('sm'))
const height = computed(() => (bp.atLeast('lg') ? '248px' : '204px'))
const currencyIndex = ref(0)

watch(
  () => props.series?.length ?? 0,
  (length) => {
    if (currencyIndex.value >= length) currencyIndex.value = 0
  },
)

const activeSeries = computed(() => props.series?.[currencyIndex.value] ?? null)

const PALETTE_TOKENS = ['--yfn-chart-1', '--yfn-chart-2', '--yfn-chart-3', '--yfn-chart-4']
const PALETTE_FALLBACK = ['#4f46e5', '#059669', '#d97706', '#64748b']

function toPoint(value: string | null | undefined): number | '-' {
  if (value === null || value === undefined) return '-'
  const n = Number(value)
  return Number.isFinite(n) ? n : '-'
}

const axis = computed(() =>
  buildAxis(
    activeSeries.value?.points.map((p) => p.date) ?? [],
    props.coverage?.expected ?? props.comparison?.currentPeriod ?? null,
  ),
)
const previousOffset = computed(() => previousOffsetDays(props.comparison?.currentPeriod, props.comparison?.previousPeriod))

const option = computed<TrendChartOption>(() => {
  const s = activeSeries.value
  const dates = axis.value
  const lines: LineSeriesOption[] = []
  props.selected.forEach((key, index) => {
    const def = props.defs.find((d) => d.key === key)
    if (!def || !s) return
    const color = cssToken(PALETTE_TOKENS[index % 4] ?? '--yfn-chart-1', PALETTE_FALLBACK[index % 4] ?? '#4f46e5')
    const axisIndex = def.format === 'percent' || def.format === 'ratio' ? 1 : 0
    lines.push({
      type: 'line',
      name: t(def.labelKey),
      yAxisIndex: axisIndex,
      showSymbol: false,
      connectNulls: false,
      lineStyle: { color, width: 2 },
      itemStyle: { color },
      data: valuesOnAxis(dates, s.points, (p) => p.metrics[key]?.value).map(toPoint),
    })
    if (s.previousPoints) {
      const previous = previousOnAxis(dates, s.previousPoints, previousOffset.value, (p) => p.metrics[key]?.value)
      if (previous !== null) {
        lines.push({
          type: 'line',
          name: `${t(def.labelKey)} (${t('trend.previous')})`,
          yAxisIndex: axisIndex,
          showSymbol: false,
          connectNulls: false,
          lineStyle: { color, width: 1, type: 'dashed' },
          itemStyle: { color },
          data: previous.map(toPoint),
        })
      }
    }
  })
  const textColor = cssToken('--yfn-chart-text', '#475569')
  const gridColor = cssToken('--yfn-chart-grid', '#e6ecf5')
  return {
    aria: { enabled: true },
    animation: false,
    grid: { left: 48, right: 48, top: 28, bottom: 24 },
    tooltip: { trigger: 'axis' },
    legend: { top: 0, textStyle: { color: textColor, fontSize: 11 } },
    xAxis: { type: 'category', data: dates, axisLabel: { color: textColor, fontSize: 11 } },
    yAxis: [
      { type: 'value', axisLabel: { color: textColor, fontSize: 11 }, splitLine: { lineStyle: { color: gridColor } } },
      { type: 'value', axisLabel: { color: textColor, fontSize: 11 }, splitLine: { show: false } },
    ],
    series: lines,
  }
})

const coverageText = computed(() => {
  const c = props.coverage
  if (!c) return t('trend.coverageUnknown')
  return t('trend.coverage', {
    covered: c.coveredDays ?? '?',
    expected: c.expectedDays ?? '?',
    missing: c.missingDates.length,
  })
})

const hasPoints = computed(() => (activeSeries.value?.points.length ?? 0) > 0)

const previousNotAligned = computed(() => {
  const previous = activeSeries.value?.previousPoints
  if (!previous || previous.length === 0) return false
  return previousOnAxis(axis.value, previous, previousOffset.value, () => null) === null
})

function onSelected(value: CampaignMetricKey[]): void {
  emit('update:selected', value)
}
</script>

<template>
  <section class="trend yfn-panel">
    <header class="trend__head" :class="{ 'trend__head--open': open }">
      <button type="button" class="trend__toggle" :aria-expanded="open" @click="open = !open">
        <span class="trend__bar" aria-hidden="true" />
        <h2 class="trend__title">{{ t('trend.title') }}</h2>
        <span class="trend__chev" :class="{ 'trend__chev--open': open }" aria-hidden="true" />
      </button>
      <div v-if="open" class="trend__tools">
        <el-radio-group v-if="(series?.length ?? 0) > 1" v-model="currencyIndex" class="yfn-seg" size="small">
          <el-radio-button v-for="(s, index) in series ?? []" :key="s.currency ?? index" :value="index">
            {{ s.currency ?? t('kpi.noCurrency') }}
          </el-radio-button>
        </el-radio-group>
        <MetricPicker :model-value="selected" :defs="defs" @update:model-value="onSelected" />
      </div>
    </header>
    <div v-if="open" class="trend__body">
      <EChart v-if="hasPoints && selected.length > 0" :option="option" :height="height" :label="t('trend.chartLabel')" />
      <p v-else-if="selected.length === 0" class="trend__empty">{{ t('trend.noMetric') }}</p>
      <p v-else class="trend__empty">{{ t('trend.noPoints') }}</p>
      <footer class="trend__foot">
        <span class="yfn-num">{{ coverageText }}</span>
        <span v-if="coverage && coverage.missingDates.length > 0" class="trend__missing" :title="coverage.missingDates.join(', ')">
          {{ t('trend.missingDates', { dates: coverage.missingDates.slice(0, 5).join(', ') }) }}
        </span>
        <span v-if="comparison?.enabled && comparison.previousPeriod" class="yfn-num">
          {{ t('trend.previousPeriod', { start: comparison.previousPeriod.start, end: comparison.previousPeriod.end }) }}
        </span>
        <span v-if="previousNotAligned && selected.length > 0" class="trend__missing">{{ t('trend.previousNotAligned') }}</span>
      </footer>
    </div>
  </section>
</template>

<style scoped>
.trend {
  overflow: hidden;
}

.trend__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
  padding: 6px 12px;
  background: var(--yfn-surface-head);
}

.trend__head--open {
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.trend__toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 2px 0;
  border: 0;
  background: transparent;
  font: inherit;
  cursor: pointer;
}

.trend__bar {
  width: 3px;
  height: 13px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.trend__title {
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.trend__chev {
  width: 5px;
  height: 5px;
  margin-left: 2px;
  border-right: 1.5px solid var(--yfn-text-muted);
  border-bottom: 1.5px solid var(--yfn-text-muted);
  transform: rotate(-45deg);
  transition: transform var(--yfn-dur-fast) var(--yfn-ease);
}

.trend__chev--open {
  transform: rotate(45deg);
}

.trend__tools {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.trend__body {
  padding: 8px 12px 6px;
}

.trend__empty {
  margin: 0;
  padding: 20px 12px;
  text-align: center;
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-muted);
}

.trend__foot {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.trend__missing {
  color: var(--yfn-warning-600);
  font-weight: var(--yfn-fw-medium);
}
</style>
