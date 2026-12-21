<script setup lang="ts">
// Advertising overview trend (legacy behaviour): ANY number of the supported metrics can be overlaid; every metric is
// scaled independently to its own range (zero-based) so amounts, counts and ratios share one plot; the legend states
// each metric's real range and the tooltip shows the REAL values. A calendar day without a point (or without a value)
// is a gap: never zero and never connected. The previous period (comparison mode) is drawn dashed under the same scale.
import { computed, ref, watch } from 'vue'
import { cssToken, type TrendChartOption } from '../../../components/metrics/chartTypes'
import EChart from '../../../components/metrics/EChart.vue'
import { CAMPAIGN_METRICS, TREND_METRIC_KEYS, metricDef, type MetricDef } from '../../../config/metrics'
import { t } from '../../../i18n'
import type { CampaignMetricKey, TrendSeries } from '../../../types/advertising'
import type { ComparisonMeta, Coverage } from '../../../types/common'
import { formatDecimal } from '../../../utils/format'
import { buildAxis, previousOffsetDays, previousOnAxis, valuesOnAxis } from '../../../utils/trend'

const props = defineProps<{
  series: TrendSeries[] | null
  selected: CampaignMetricKey[]
  coverage: Coverage | null
  comparison: ComparisonMeta | null
}>()
const emit = defineEmits<{ 'update:selected': [value: CampaignMetricKey[]] }>()

// Collapsed by default like the legacy overview strip: one 32px line until the operator opens the daily trend.
const open = ref(false)
const currencyIndex = ref(0)
watch(
  () => props.series?.length ?? 0,
  (length) => {
    if (currencyIndex.value >= length) currencyIndex.value = 0
  },
)

const defs: readonly MetricDef<CampaignMetricKey>[] = TREND_METRIC_KEYS.map((key) => metricDef(CAMPAIGN_METRICS, key))
const PALETTE = [
  '--yfn-chart-1',
  '--yfn-chart-2',
  '--yfn-chart-3',
  '--yfn-chart-4',
  '--yfn-chart-5',
  '--yfn-chart-6',
  '--yfn-chart-7',
  '--yfn-chart-8',
] as const
// Eight mineral hues x solid / dashed: reads live theme tokens from tokens.css with zero hex literals.
function styleOf(index: number): { token: string; color: string; dashed: boolean } {
  const token = PALETTE[index % PALETTE.length] ?? '--yfn-chart-1'
  return { token, color: cssToken(token, ''), dashed: Math.floor(index / PALETTE.length) % 2 === 1 }
}

const active = computed(() => props.series?.[currencyIndex.value] ?? null)
const axis = computed(() =>
  buildAxis(active.value?.points.map((p) => p.date) ?? [], props.coverage?.expected ?? props.comparison?.currentPeriod ?? null),
)
const offset = computed(() => previousOffsetDays(props.comparison?.currentPeriod, props.comparison?.previousPeriod))

const toNumber = (value: string | null): number | null => {
  if (value === null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

interface Line {
  key: CampaignMetricKey
  def: MetricDef<CampaignMetricKey>
  token: string
  color: string
  dashed: boolean
  current: Array<string | null>
  previous: Array<string | null> | null
  low: number | null
  high: number | null
}

const lines = computed<Line[]>(() => {
  const s = active.value
  if (!s) return []
  return props.selected.map((key, index) => {
    const def = metricDef(CAMPAIGN_METRICS, key)
    const current = valuesOnAxis(axis.value, s.points, (p) => p.metrics[key]?.value)
    const previous = s.previousPoints ? previousOnAxis(axis.value, s.previousPoints, offset.value, (p) => p.metrics[key]?.value) : null
    const known = [...current, ...(previous ?? [])].map(toNumber).filter((n): n is number => n !== null)
    const style = styleOf(index)
    return {
      key,
      def,
      ...style,
      current,
      previous,
      low: known.length ? Math.min(0, ...known) : null,
      high: known.length ? Math.max(0, ...known) : null,
    }
  })
})

const hasData = computed(() => lines.value.some((line) => line.low !== null))
const rangeText = (line: Line): string =>
  line.low === null || line.high === null
    ? t('ads.trend.noData')
    : `${formatDecimal(String(line.low), line.def.format)} ~ ${formatDecimal(String(line.high), line.def.format)}`

const option = computed<TrendChartOption>(() => {
  const dates = axis.value
  const textColor = cssToken('--yfn-chart-text', '')
  const gridColor = cssToken('--yfn-chart-grid', '')
  const tipBg = cssToken('--yfn-surface-overlay', '')
  const tipBorder = cssToken('--yfn-border-strong', '')
  const tipText = cssToken('--yfn-text-primary', '')
  const monoFont = cssToken('--yfn-font-mono', '')
  const plot = (values: Array<string | null>, line: Line) =>
    values.map((value, index) => {
      const n = toNumber(value)
      if (n === null || line.low === null || line.high === null) return { value: [dates[index] ?? '', '-'], text: '\u2014' }
      const span = line.high - line.low
      return { value: [dates[index] ?? '', span === 0 ? 0.5 : (n - line.low) / span], text: formatDecimal(String(value), line.def.format) }
    })
  return {
    aria: { enabled: true },
    animation: false,
    grid: { left: 16, right: 16, top: 16, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tipBg || undefined,
      borderColor: tipBorder || undefined,
      borderWidth: 1,
      textStyle: { color: tipText || undefined, fontSize: 12, fontFamily: monoFont || undefined },
      axisPointer: { lineStyle: { color: gridColor || undefined, type: 'dashed' } },
      formatter: (params: unknown) => {
        const list = (Array.isArray(params) ? params : [params]) as Array<{ axisValueLabel?: string; seriesName?: string; data?: { text: string } }>
        const head = list[0]?.axisValueLabel ?? ''
        const rows = list.map((item) => `<div>${item.seriesName ?? ''}: <strong>${item.data?.text ?? '\u2014'}</strong></div>`).join('')
        return `<div><strong>${head}</strong></div>${rows}`
      },
    },
    xAxis: {
      type: 'category',
      data: dates,
      axisLine: { lineStyle: { color: gridColor || undefined } },
      axisTick: { show: false },
      axisLabel: { color: textColor || undefined, fontFamily: monoFont || undefined, fontSize: 11 },
    },
    // One hidden 0..1 axis: every metric is scaled to its own range, real values are in the legend and tooltip.
    yAxis: { type: 'value', min: 0, max: 1, show: false, splitLine: { show: true, lineStyle: { color: gridColor || undefined, type: 'dashed' } } },
    series: lines.value.flatMap((line) => {
      const base = {
        type: 'line' as const,
        showSymbol: dates.length <= 31,
        connectNulls: false,
        itemStyle: { color: line.color },
      }
      const result = [
        { ...base, name: t(line.def.labelKey), lineStyle: { color: line.color, width: 2, type: line.dashed ? ('dashed' as const) : ('solid' as const) }, data: plot(line.current, line) },
      ]
      if (line.previous) {
        result.push({
          ...base,
          name: `${t(line.def.labelKey)} (${t('trend.previous')})`,
          lineStyle: { color: line.color, width: 1, type: 'dotted' as never },
          data: plot(line.previous, line),
        })
      }
      return result
    }),
  }
})

const missingDays = computed(() => {
  const present = new Set(active.value?.points.map((p) => p.date) ?? [])
  return axis.value.filter((date) => !present.has(date))
})

function toggle(key: CampaignMetricKey, on: boolean): void {
  emit('update:selected', on ? [...props.selected, key] : props.selected.filter((entry) => entry !== key))
}
</script>

<template>
  <section class="atp yfn-panel" :aria-label="t('trend.title')">
    <header class="atp__head" :class="{ 'is-open': open }">
      <button type="button" class="atp__toggle" :aria-expanded="open" @click="open = !open">
        <span class="atp__caret" aria-hidden="true">{{ open ? '▾' : '▸' }}</span>
        <h2 class="atp__title">{{ t('trend.title') }}</h2>
        <span class="ads-sub atp__caption">{{ t('ads.trend.caption') }}</span>
      </button>
      <span v-if="$slots.context" class="atp__ctx"><slot name="context" /></span>
      <el-radio-group v-if="open && (series?.length ?? 0) > 1" v-model="currencyIndex" size="small" class="atp__cur yfn-seg">
        <el-radio-button v-for="(s, index) in series ?? []" :key="s.currency ?? index" :value="index">{{ s.currency ?? t('kpi.noCurrency') }}</el-radio-button>
      </el-radio-group>
    </header>
    <div v-if="open" class="atp__body">
      <fieldset class="atp__chips">
        <legend class="yfn-sr-only">{{ t('ads.trend.pick') }}</legend>
        <label v-for="def in defs" :key="def.key" class="atp__chip" :class="{ 'is-on': selected.includes(def.key) }">
          <input type="checkbox" :checked="selected.includes(def.key)" @change="toggle(def.key, ($event.target as HTMLInputElement).checked)" />
          <span>{{ t(def.labelKey) }}</span>
        </label>
      </fieldset>
      <ul v-if="lines.length > 0" class="atp__legend">
        <li v-for="line in lines" :key="line.key">
          <i class="atp__dot" :class="{ 'is-dashed': line.dashed }" :style="{ '--c': `var(${line.token})` }" aria-hidden="true" />
          <strong>{{ t(line.def.labelKey) }}</strong>
          <span class="yfn-num ads-sub">{{ rangeText(line) }}</span>
        </li>
      </ul>
      <EChart v-if="hasData" :option="option" height="168px" :label="t('trend.chartLabel')" />
      <p v-else-if="selected.length === 0" class="atp__empty">{{ t('ads.trend.selectOne') }}</p>
      <p v-else class="atp__empty">{{ t('ads.trend.noPoints') }}</p>
      <footer class="atp__foot ads-sub">
        <el-tooltip :content="t('ads.trend.scaleNote')" placement="top"><span tabindex="0" class="atp__help">?</span></el-tooltip>
        <span v-if="coverage">{{ t('trend.coverage', { covered: coverage.coveredDays ?? '?', expected: coverage.expectedDays ?? '?', missing: coverage.missingDates.length }) }}</span>
        <span v-else>{{ t('trend.coverageUnknown') }}</span>
        <span v-if="missingDays.length > 0" class="atp__missing" :title="missingDays.join(', ')">{{ t('ads.trend.gapDays', { count: missingDays.length }) }}</span>
        <span v-if="comparison?.enabled && comparison.previousPeriod" class="yfn-num">{{ t('trend.previousPeriod', { start: comparison.previousPeriod.start, end: comparison.previousPeriod.end }) }}</span>
        <span v-if="comparison?.enabled && active?.previousPoints && lines.some((l) => l.previous === null)" class="atp__missing">{{ t('trend.previousNotAligned') }}</span>
      </footer>
    </div>
  </section>
</template>

<style scoped>
.atp {
  min-width: 0;
}

.atp__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-1) var(--yfn-space-3);
  min-height: 34px;
  padding: 3px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-radius: var(--yfn-radius-panel);
}

.atp__head.is-open {
  border-bottom: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-panel) var(--yfn-radius-panel) 0 0;
}

.atp__title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.atp__title::before {
  content: '';
  flex: none;
  width: 3px;
  height: 13px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
}

.atp__caret {
  width: 10px;
  color: var(--yfn-text-muted);
}

.atp__caption {
  display: inline;
}

.atp__ctx {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.atp__cur {
  margin-left: auto;
}

.atp__help {
  cursor: help;
  color: var(--yfn-text-muted);
}

.atp__toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-2);
  padding: 0;
  border: 0;
  border-radius: var(--yfn-radius-sm);
  background: transparent;
  font: inherit;
  cursor: pointer;
}

.atp__toggle:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

.atp__body {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-1);
  padding: var(--yfn-space-2) var(--yfn-bar-px);
}

.atp__chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-1);
  margin: 0;
  padding: 0;
  border: 0;
}

.atp__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 22px;
  cursor: pointer;
}

.atp__chip:focus-within {
  box-shadow: var(--yfn-focus-ring);
}

.atp__chip.is-on {
  border-color: var(--yfn-brand-200);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-700);
}

.atp__legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-1) var(--yfn-space-4);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--yfn-fs-sm);
}

.atp__legend li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.atp__dot {
  width: 18px;
  height: 0;
  border-top: 3px solid var(--c);
}

.atp__dot.is-dashed {
  border-top-style: dashed;
}

.atp__empty {
  margin: 0;
  padding: var(--yfn-space-3);
  text-align: center;
  color: var(--yfn-text-muted);
}

.atp__foot {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-1) var(--yfn-space-4);
}

.atp__missing {
  color: var(--yfn-warning-600);
}
</style>
