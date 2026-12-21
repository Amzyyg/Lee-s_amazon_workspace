<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  describeCountryOption,
  type OrderTimeBlock,
  type OrderTimeCompareMode,
  type OrderTimeDisplay,
  type OrderTimeHeatView,
  type OrderTimeMetric,
  type OrderTimeMultiMode,
  type OrderTimeSiteBlock,
} from '../../../api/salesOrderTime'
import { t } from '../../../i18n'

const props = defineProps<{
  current: OrderTimeBlock
  comparison: OrderTimeBlock | null
  sites: readonly OrderTimeSiteBlock[]
  compare: OrderTimeCompareMode
  metric: OrderTimeMetric
  display: OrderTimeDisplay
  multiMode: OrderTimeMultiMode
  heatView: OrderTimeHeatView
}>()

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const SITE_PALETTE = [
  '#1d4f88',
  '#5b4fc4',
  '#0284c7',
  '#be3c52',
  '#7c3aed',
  '#475569',
  '#2563a6',
  '#9f1239',
  '#4338ca',
  '#64748b',
] as const

const isUnits = computed(() => props.metric === 'units')
const unitWord = computed(() => (isUnits.value ? t('orderTime.unit.units') : t('orderTime.unit.orders')))
const isSplit = computed(() => props.sites.length >= 2 && props.multiMode === 'split')
const isDiff = computed(() => props.comparison !== null && props.heatView === 'diff')
const cmpLabel = computed(() =>
  props.compare === 'lastYear' ? t('orderTime.filter.cmpLastYear') : t('orderTime.filter.cmpPrevious'),
)

interface CurveSeries {
  key: string
  groupKey: string
  name: string
  color: string
  dashed: boolean
  values: number[]
}

function extractHours(
  cells: ReadonlyArray<ReadonlyArray<{ orders: number; units: number }>>,
  fromD: number,
  toD: number,
  units: boolean,
): number[] {
  return HOURS.map((_, h) => {
    let sum = 0
    for (let d = fromD; d <= toD; d++) {
      const c = cells[d]?.[h]
      if (c) sum += units ? c.units : c.orders
    }
    return sum
  })
}

function sumSlice(arr: readonly number[], from: number, to: number): number {
  let s = 0
  for (let i = from; i <= to; i++) s += arr[i] ?? 0
  return s
}

const allSeries = computed<CurveSeries[]>(() => {
  const u = isUnits.value
  const cmpOn = props.comparison !== null
  const out: CurveSeries[] = []

  const calcValues = (
    curArr: number[],
    curDenom: number,
    curDays: number,
    cmpArr: number[] | null,
    cmpDenom: number,
    cmpDays: number,
    forComparisonLine: boolean,
  ): number[] => {
    if (isDiff.value) {
      return curArr.map((v, h) => {
        const cSh = curDenom > 0 ? (v / curDenom) * 100 : 0
        const pSh = cmpArr && cmpDenom > 0 ? ((cmpArr[h] ?? 0) / cmpDenom) * 100 : 0
        return cSh - pSh
      })
    }
    const arr = forComparisonLine ? (cmpArr ?? new Array<number>(24).fill(0)) : curArr
    const denom = forComparisonLine ? cmpDenom : curDenom
    const days = forComparisonLine ? cmpDays : curDays
    if (props.display === 'daily') return arr.map((v) => (days > 0 ? v / days : 0))
    if (props.display === 'count') return arr
    return arr.map((v) => (denom > 0 ? (v / denom) * 100 : 0))
  }

  if (isSplit.value) {
    const curDays = props.current.period.calendarDays
    const cmpDays = props.comparison?.period.calendarDays ?? 0
    props.sites.forEach((site, idx) => {
      const color = SITE_PALETTE[idx % SITE_PALETTE.length]!
      const label = describeCountryOption(site.code, site.label).display
      const curH = extractHours(site.current.cells, 0, 6, u)
      const curDenom = u ? site.current.total.units : site.current.total.orders
      const cmpH = site.comparison ? extractHours(site.comparison.cells, 0, 6, u) : null
      const cmpDenom = site.comparison ? (u ? site.comparison.total.units : site.comparison.total.orders) : 0

      out.push({
        key: `${site.code}:cur`,
        groupKey: site.code,
        name: label,
        color,
        dashed: false,
        values: calcValues(curH, curDenom, curDays, cmpH, cmpDenom, cmpDays, false),
      })
      if (cmpOn && !isDiff.value && site.comparison) {
        out.push({
          key: `${site.code}:cmp`,
          groupKey: site.code,
          name: `${site.code} (${cmpLabel.value})`,
          color,
          dashed: true,
          values: calcValues(curH, curDenom, curDays, cmpH, cmpDenom, cmpDays, true),
        })
      }
    })
    return out
  }

  const curWd = extractHours(props.current.cells, 0, 4, u)
  const curWk = extractHours(props.current.cells, 5, 6, u)
  const curWdDenom = curWd.reduce((a, b) => a + b, 0)
  const curWkDenom = curWk.reduce((a, b) => a + b, 0)
  const curWdDays = sumSlice(props.current.period.weekdayCounts, 0, 4)
  const curWkDays = sumSlice(props.current.period.weekdayCounts, 5, 6)

  const cmpWd = props.comparison ? extractHours(props.comparison.cells, 0, 4, u) : null
  const cmpWk = props.comparison ? extractHours(props.comparison.cells, 5, 6, u) : null
  const cmpWdDenom = cmpWd ? cmpWd.reduce((a, b) => a + b, 0) : 0
  const cmpWkDenom = cmpWk ? cmpWk.reduce((a, b) => a + b, 0) : 0
  const cmpWdDays = props.comparison ? sumSlice(props.comparison.period.weekdayCounts, 0, 4) : 0
  const cmpWkDays = props.comparison ? sumSlice(props.comparison.period.weekdayCounts, 5, 6) : 0

  out.push({
    key: 'wd:cur',
    groupKey: 'wd',
    name: t('orderTime.curve.workday'),
    color: '#1d4f88',
    dashed: false,
    values: calcValues(curWd, curWdDenom, curWdDays, cmpWd, cmpWdDenom, cmpWdDays, false),
  })
  out.push({
    key: 'wk:cur',
    groupKey: 'wk',
    name: t('orderTime.curve.weekend'),
    color: '#5b4fc4',
    dashed: false,
    values: calcValues(curWk, curWkDenom, curWkDays, cmpWk, cmpWkDenom, cmpWkDays, false),
  })

  if (cmpOn && !isDiff.value && props.comparison) {
    out.push({
      key: 'wd:cmp',
      groupKey: 'wd',
      name: `${t('orderTime.curve.workday')} (${cmpLabel.value})`,
      color: '#1d4f88',
      dashed: true,
      values: calcValues(curWd, curWdDenom, curWdDays, cmpWd, cmpWdDenom, cmpWdDays, true),
    })
    out.push({
      key: 'wk:cmp',
      groupKey: 'wk',
      name: `${t('orderTime.curve.weekend')} (${cmpLabel.value})`,
      color: '#5b4fc4',
      dashed: true,
      values: calcValues(curWk, curWkDenom, curWkDays, cmpWk, cmpWkDenom, cmpWkDays, true),
    })
  }
  return out
})

const mutedGroups = ref<Set<string>>(new Set())

function toggleGroup(groupKey: string): void {
  const next = new Set(mutedGroups.value)
  if (next.has(groupKey)) next.delete(groupKey)
  else {
    const distinctGroups = new Set(allSeries.value.map((s) => s.groupKey))
    if (next.size + 1 < distinctGroups.size) next.add(groupKey)
  }
  mutedGroups.value = next
}

const visibleSeries = computed(() => allSeries.value.filter((s) => !mutedGroups.value.has(s.groupKey)))

const curveSubtitle = computed(() => {
  if (isDiff.value) return t('orderTime.curve.subDiff')
  const base =
    props.display === 'daily'
      ? t('orderTime.curve.subDaily', { unit: unitWord.value })
      : props.display === 'count'
        ? t('orderTime.curve.subCount', { unit: unitWord.value })
        : t('orderTime.curve.subShare')
  const tail = props.comparison !== null ? t('orderTime.curve.cmpSuffix', { cmp: cmpLabel.value }) : ''
  return `${base}${tail}`
})

const hostEl = ref<HTMLElement | null>(null)
const svgW = ref(960)
const svgH = 224
const padL = 54
const padR = 20
const padT = 16
const padB = 28
let resizeObs: ResizeObserver | null = null

onMounted(() => {
  if (hostEl.value) {
    const w = hostEl.value.clientWidth
    if (w > 240) svgW.value = Math.round(w)
    if (typeof ResizeObserver !== 'undefined') {
      resizeObs = new ResizeObserver((entries) => {
        const cr = entries[0]?.contentRect
        if (cr && cr.width > 240) svgW.value = Math.round(cr.width)
      })
      resizeObs.observe(hostEl.value)
    }
  }
})

onBeforeUnmount(() => {
  resizeObs?.disconnect()
  resizeObs = null
})

const yDomain = computed<{ min: number; max: number; ticks: number[] }>(() => {
  const vals = visibleSeries.value.flatMap((s) => s.values)
  if (isDiff.value) {
    const peak = Math.max(0.5, ...vals.map((v) => Math.abs(v)))
    const bound = Math.ceil(peak * 11.5) / 10
    return {
      min: -bound,
      max: bound,
      ticks: [-bound, -bound / 2, 0, bound / 2, bound],
    }
  }
  const rawMax = Math.max(0, ...vals)
  const max =
    props.display === 'count'
      ? Math.max(4, Math.ceil((rawMax * 1.15) / 4) * 4)
      : props.display === 'daily'
        ? Math.max(1, Math.ceil(rawMax * 11.5) / 10)
        : Math.max(4, Math.ceil(rawMax * 1.15))
  return {
    min: 0,
    max,
    ticks: [0, max * 0.25, max * 0.5, max * 0.75, max],
  }
})

function xAt(h: number): number {
  const plotW = Math.max(100, svgW.value - padL - padR)
  return padL + (h / 23) * plotW
}

function yAt(v: number): number {
  const plotH = svgH - padT - padB
  const { min, max } = yDomain.value
  const span = max - min || 1
  return padT + plotH - ((v - min) / span) * plotH
}

function formatYVal(v: number): string {
  if (isDiff.value) return `${v > 0 ? '+' : ''}${v.toFixed(1)}pp`
  if (props.display === 'count') return Math.round(v).toLocaleString('zh-CN')
  if (props.display === 'daily') return v.toFixed(1)
  return `${v.toFixed(1)}%`
}

function formatPointVal(v: number): string {
  if (isDiff.value) return `${v > 0 ? '+' : ''}${v.toFixed(2)}pp`
  if (props.display === 'count') return `${Math.round(v).toLocaleString('zh-CN')} ${unitWord.value}`
  if (props.display === 'daily') return `${v.toFixed(2)} ${unitWord.value}`
  return `${v.toFixed(2)}%`
}

function polylinePoints(vals: readonly number[]): string {
  return vals.map((v, h) => `${xAt(h).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ')
}

const hoverHour = ref<number | null>(null)

function onSvgMove(event: MouseEvent): void {
  const svg = event.currentTarget as SVGSVGElement | null
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  const relX = event.clientX - rect.left
  const plotW = Math.max(100, svgW.value - padL - padR)
  const h = Math.round(((relX - padL) / plotW) * 23)
  hoverHour.value = Math.max(0, Math.min(23, h))
}
</script>

<template>
  <section class="otv-curve" :aria-label="isSplit ? t('orderTime.curve.titleSplit') : t('orderTime.curve.titleMerged')">
    <header class="otv-curve__head">
      <div class="otv-curve__left">
        <h2 class="otv-curve__title">{{ isSplit ? t('orderTime.curve.titleSplit') : t('orderTime.curve.titleMerged') }}</h2>
        <span class="otv-curve__sub">{{ curveSubtitle }}</span>
      </div>

      <div class="otv-curve__legend" :title="t('orderTime.curve.toggleHint')">
        <button
          v-for="s in allSeries"
          :key="s.key"
          type="button"
          class="otv-curve__leg"
          :class="{ 'is-muted': mutedGroups.has(s.groupKey) }"
          @click="toggleGroup(s.groupKey)"
        >
          <span
            class="otv-curve__swatch"
            :class="{ 'otv-curve__swatch--dash': s.dashed }"
            :style="{ borderTopColor: s.color }"
          />
          <span>{{ s.name }}</span>
        </button>
      </div>
    </header>

    <div v-if="hoverHour !== null" class="otv-curve__readout">
      <strong class="otv-curve__hr">{{ HOURS[hoverHour] }}:00–{{ HOURS[hoverHour] }}:59</strong>
      <span v-for="s in visibleSeries" :key="`ro-${s.key}`" class="otv-curve__ro-item">
        <span class="otv-curve__dot" :style="{ background: s.color }" />
        <span>{{ s.name }}:</span>
        <strong>{{ formatPointVal(s.values[hoverHour] ?? 0) }}</strong>
      </span>
    </div>

    <div ref="hostEl" class="otv-curve__body">
      <svg
        class="otv-curve__svg"
        :viewBox="`0 0 ${svgW} ${svgH}`"
        @mousemove="onSvgMove"
        @mouseleave="hoverHour = null"
      >
        <!-- Horizontal grid lines & Y labels -->
        <template v-for="(tick, idx) in yDomain.ticks" :key="`yt-${idx}`">
          <line
            :x1="padL"
            :y1="yAt(tick)"
            :x2="svgW - padR"
            :y2="yAt(tick)"
            :stroke="isDiff && Math.abs(tick) < 0.001 ? '#94a3b8' : 'var(--yfn-chart-grid)'"
            :stroke-dasharray="isDiff && Math.abs(tick) < 0.001 ? '4 3' : undefined"
            stroke-width="1"
          />
          <text
            :x="padL - 8"
            :y="yAt(tick) + 4"
            text-anchor="end"
            fill="var(--yfn-chart-text)"
            font-size="11"
            font-family="var(--yfn-font-mono)"
          >
            {{ formatYVal(tick) }}
          </text>
        </template>

        <!-- Hover vertical guide -->
        <line
          v-if="hoverHour !== null"
          :x1="xAt(hoverHour)"
          :y1="padT"
          :x2="xAt(hoverHour)"
          :y2="svgH - padB"
          stroke="var(--ot-blue-400)"
          stroke-dasharray="3 3"
          stroke-width="1"
        />

        <!-- X-axis hour ticks -->
        <template v-for="(hr, h) in HOURS" :key="`xt-${h}`">
          <text
            v-if="h % 2 === 0 || h === 23"
            :x="xAt(h)"
            :y="svgH - 8"
            text-anchor="middle"
            fill="var(--yfn-chart-text)"
            font-size="11"
            font-family="var(--yfn-font-mono)"
          >
            {{ hr }}:00
          </text>
        </template>

        <!-- Series Polylines & Dots -->
        <template v-for="s in visibleSeries" :key="`pl-${s.key}`">
          <polyline
            fill="none"
            :stroke="s.color"
            :stroke-width="s.dashed ? 1.8 : 2.4"
            :stroke-dasharray="s.dashed ? '5 4' : undefined"
            :opacity="s.dashed ? 0.72 : 1"
            :points="polylinePoints(s.values)"
          />
          <template v-if="!s.dashed">
            <circle
              v-for="(v, h) in s.values"
              :key="`pt-${s.key}-${h}`"
              :cx="xAt(h)"
              :cy="yAt(v)"
              :r="hoverHour === h ? 4.2 : 2.6"
              :fill="s.color"
            />
          </template>
        </template>
      </svg>
    </div>
  </section>
</template>

<style scoped>
.otv-curve {
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.otv-curve__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 7px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-panel) var(--yfn-radius-panel) 0 0;
}
.otv-curve__left { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.otv-curve__title {
  margin: 0;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.otv-curve__title::before { content: ''; width: 3px; height: 13px; border-radius: 2px; background: var(--ot-blue-600); }
.otv-curve__sub {
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-secondary);
  padding-left: 10px;
  border-left: 1px solid var(--yfn-border);
}
.otv-curve__legend { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.otv-curve__leg {
  border: 0;
  background: transparent;
  padding: 2px 5px;
  border-radius: 4px;
  font: inherit;
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-secondary);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}
.otv-curve__leg:hover { background: var(--ot-blue-50); color: var(--ot-blue-700); }
.otv-curve__leg.is-muted { opacity: 0.42; text-decoration: line-through; }
.otv-curve__swatch { width: 16px; height: 0; border-top: 2.5px solid var(--ot-blue-600); }
.otv-curve__swatch--dash { border-top-style: dashed; border-top-width: 2px; }
.otv-curve__readout {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  padding: 4px var(--yfn-bar-px);
  background: var(--yfn-surface-subtle);
  border-bottom: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-xs);
  font-family: var(--yfn-font-mono);
}
.otv-curve__hr { color: var(--ot-blue-700); }
.otv-curve__ro-item { display: inline-flex; align-items: center; gap: 4px; color: var(--yfn-text-secondary); }
.otv-curve__ro-item strong { color: var(--yfn-text-primary); }
.otv-curve__dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.otv-curve__body { padding: 8px 12px 10px; min-width: 0; }
.otv-curve__svg { width: 100%; height: 224px; display: block; }
</style>
