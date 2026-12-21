<script setup lang="ts">
// The hero panel of the overview: what share of the matched return records each reason holds, and how those shares
// moved from period to period. Both figures come from the aggregate endpoint of this scope, never from a loaded page:
// the period share is reason records ÷ all records of the same period, the overall share is reason records ÷ every
// matched record, and a period the response does not list is a gap rather than a zero. Selecting a reason only decides
// which series are drawn — the denominator is never renormalised — and only a reported, non-empty reason can be sent
// as the detail tab's reason filter, so a null or empty reason drills to its period alone.
import { computed, ref, watch } from 'vue'
import EChart from '../../components/metrics/EChart.vue'
import InfoTip from '../../components/value/InfoTip.vue'
import { cssToken, type ChartPick, type TrendChartOption } from '../../components/metrics/chartTypes'
import { resolvedTheme } from '../../composables/useTheme'
import { t } from '../../i18n'
import type { ReviewsAggregateBlock, ReviewsBucketUnit } from '../../types/reviews'
import { formatTimestamp } from '../../utils/format'
import OverviewReturns from './OverviewReturns.vue'
import { BUCKET_UNITS, bucketRange, unitOf } from './reviewsOverview'
import { blockStateText } from './reviewsFormat'
import {
  DEFAULT_SERIES,
  DENOMINATOR_SERIES,
  MAX_SERIES,
  assignSlots,
  changeSpan,
  denominatorSeries,
  drawnReasons,
  drillableReason,
  formatPointsDelta,
  formatRecords,
  formatSharePercent,
  periodTooltip,
  rankRows,
  reasonLabel,
  reasonMatrix,
  reasonSeriesId,
  reasonShares,
  recordsOfText,
  slotColor,
  tableRows,
  type RawReason,
  type ReasonRankRow,
} from './reasonShare'

const props = defineProps<{
  block: ReviewsAggregateBlock | null
  unit: ReviewsBucketUnit
  dayAllowed: boolean
  loading: boolean
  failed: boolean
}>()

const emit = defineEmits<{
  /** A reported, non-empty reason of one period, or of the whole scope when the range is null. */
  reason: [value: string, range: { start: string; end: string } | null]
  /** One period only: the only drill a null or an empty reason allows. */
  period: [range: { start: string; end: string } | null]
  /** The return orders of this scope without a reason filter. */
  scope: []
  unit: [value: ReviewsBucketUnit]
}>()

const trend = computed(() => props.block?.reasonTrend ?? null)
const matrix = computed(() => reasonMatrix(trend.value, props.unit))
/** The unit the labels are cut with: the one the response states, never the one that was asked for. */
const granularity = computed<ReviewsBucketUnit>(() => trend.value?.granularity ?? props.unit)
const rows = computed(() => rankRows(props.block?.reasons ?? [], props.block?.matchedRows ?? null, matrix.value))

const selected = ref<string[]>([])
const slots = ref<ReadonlyMap<string, number>>(new Map())

const explicitlyCleared = ref(false)
// The selection follows the published reasons: a reason that disappears is dropped, and a scope with no usable
// selection falls back to the most frequent reasons. An empty selection is a choice ("None") and stays empty.
watch(
  () => rows.value.map((row) => row.key),
  (keys) => {
    const known = new Set(keys)
    const kept = selected.value.filter((key) => known.has(key))
    selected.value = kept.length === 0 && !explicitlyCleared.value ? rows.value.slice(0, DEFAULT_SERIES).map((row) => row.key) : kept
  },
  { immediate: true },
)

watch(
  selected,
  (keys) => {
    slots.value = assignSlots(slots.value, keys)
  },
  { immediate: true },
)

const drawn = computed(() => drawnReasons(rows.value, selected.value, slots.value))

function isDrawn(key: string): boolean {
  return selected.value.includes(key)
}

function pickDisabled(key: string): boolean {
  return !isDrawn(key) && selected.value.length >= MAX_SERIES
}

function pickTitle(key: string): string {
  return pickDisabled(key) ? t('reviews.share.maxHint', { max: MAX_SERIES }) : t('reviews.share.col.select')
}

function toggle(key: string): void {
  if (pickDisabled(key)) return
  explicitlyCleared.value = false
  selected.value = isDrawn(key) ? selected.value.filter((entry) => entry !== key) : [...selected.value, key]
}

function selectTop(): void {
  explicitlyCleared.value = false
  selected.value = rows.value.slice(0, DEFAULT_SERIES).map((row) => row.key)
}

function selectNone(): void {
  explicitlyCleared.value = true
  selected.value = []
}

const matchedRows = computed(() => props.block?.matchedRows ?? null)
const undatedRows = computed(() => props.block?.rowsWithoutDate ?? null)
/** Rows on the timeline: matched rows minus the rows the source publishes without a return date. */
const datedRows = computed(() => {
  const total = matchedRows.value === null ? Number.NaN : Number(matchedRows.value)
  const undated = undatedRows.value === null ? Number.NaN : Number(undatedRows.value)
  if (!Number.isFinite(total) || !Number.isFinite(undated)) return null
  return String(Math.max(0, total - undated))
})
const reasonCount = computed(() =>
  props.block?.reasons === undefined ? null : formatRecords(String(props.block.reasons.length)),
)
const quantityTotal = computed(() =>
  props.block?.quantityTotal === undefined || props.block?.quantityTotal === null
    ? null
    : formatRecords(props.block.quantityTotal),
)

const stateText = computed(() => blockStateText(props.block, props.loading, props.failed))

/** Why the chart cannot be drawn. Null means it can. */
const chartState = computed<string | null>(() => {
  if (matrix.value.labels.length > 0) return null
  if (trend.value === null) return t('reviews.share.noTrend')
  const dated = datedRows.value === null ? 0 : Number(datedRows.value)
  if (dated > 0) return t('reviews.share.noRecords')
  return t('reviews.share.noDatedTimeline', { count: formatRecords(matchedRows.value) ?? '' })
})

const span = computed(() => changeSpan(matrix.value))
const headChangeTip = computed(() =>
  span.value.latest === null || span.value.previous === null
    ? t('reviews.share.changeTipShort')
    : t('reviews.share.changeTip', { latest: span.value.latest, previous: span.value.previous }),
)

function changeTipOf(row: ReasonRankRow): string {
  const change = row.change
  if (change.points === null || change.latest === null || change.previous === null) {
    return t('reviews.share.changeTipShort')
  }
  return t('reviews.share.changeTip', { latest: change.latest, previous: change.previous })
}

function barWidth(row: ReasonRankRow): string {
  if (row.share === null) return '0%'
  return `${Math.min(100, Math.max(0, row.share))}%`
}

function rawTip(reason: RawReason): string {
  return reason === null ? t('reviews.share.noReason') : t('reviews.label.sourceValue', { value: reason })
}

function openTitle(reason: RawReason): string {
  return drillableReason(reason) ? t('reviews.share.col.open') : t('reviews.share.col.openNone')
}

function openReason(reason: RawReason): void {
  if (!drillableReason(reason)) return
  emit('reason', reason, null)
}

/** Minimal escaping: a label is never interpreted as markup inside the tooltip. */
function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function tooltipHtml(params: unknown): string {
  if (!Array.isArray(params) || params.length === 0) return ''
  const first = params[0] as { dataIndex?: number }
  const tip = periodTooltip(matrix.value, drawn.value, first.dataIndex ?? -1)
  if (tip === null) return ''
  if (tip.gap) return `${esc(tip.bucket)}<br/>${esc(t('reviews.share.noRecords'))}`
  const lines = [
    esc(tip.bucket),
    esc(t('reviews.share.recordsInPeriod', { count: formatRecords(tip.denominator) ?? '' })),
  ]
  for (const entry of tip.reasons) {
    const share = formatSharePercent(entry.share) ?? t('value.missing')
    lines.push(esc(`${entry.label}: ${share} (${recordsOfText(entry.records, entry.denominator)})`))
  }
  return lines.join('<br/>')
}

const option = computed<TrendChartOption | null>(() => {
  if (chartState.value !== null) return null
  void resolvedTheme.value
  const axis = matrix.value.labels
  const textColor = cssToken('--yfn-chart-text', 'slategray')
  const gridColor = cssToken('--yfn-chart-grid', 'lightgray')
  const axisLineColor = cssToken('--yfn-border-control', 'darkgray')
  const tipBg = cssToken('--yfn-surface-overlay', 'Canvas')
  const tipText = cssToken('--yfn-text-primary', 'CanvasText')
  const monoFont = cssToken('--yfn-font-mono', 'ui-monospace, monospace')
  const denominatorColor = cssToken('--yfn-chart-4', 'slategray')
  return {
    aria: { enabled: true },
    animation: false,
    // One crosshair over both grids: a period is read on the share line and on its denominator at the same time.
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tipBg,
      borderColor: axisLineColor,
      borderWidth: 1,
      textStyle: { color: tipText, fontSize: 12, fontFamily: monoFont },
      axisPointer: { type: 'line', lineStyle: { color: axisLineColor } },
      formatter: (params: unknown) => tooltipHtml(params),
    },
    grid: [
      { left: 48, right: 16, top: 12, height: '60%' },
      { left: 48, right: 16, top: '76%', bottom: 26 },
    ],
    xAxis: [
      {
        type: 'category',
        gridIndex: 0,
        data: axis,
        axisTick: { show: false },
        axisLabel: { show: false },
        axisLine: { lineStyle: { color: axisLineColor } },
      },
      {
        type: 'category',
        gridIndex: 1,
        data: axis,
        axisLabel: { color: textColor, fontSize: 10.5, fontFamily: monoFont, hideOverlap: true },
        axisLine: { lineStyle: { color: axisLineColor } },
      },
    ],
    yAxis: [
      {
        type: 'value',
        gridIndex: 0,
        min: 0,
        axisLabel: { color: textColor, fontSize: 10, fontFamily: monoFont, formatter: '{value}%' },
        splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
      },
      {
        type: 'value',
        gridIndex: 1,
        minInterval: 1,
        axisLabel: { color: textColor, fontSize: 10, fontFamily: monoFont },
        splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
      },
    ],
    series: [
      ...drawn.value.map((entry) => ({
        id: reasonSeriesId(entry.slot),
        type: 'line' as const,
        name: reasonLabel(entry.reason),
        xAxisIndex: 0,
        yAxisIndex: 0,
        showSymbol: true,
        symbolSize: 5,
        // A gap period stays a gap: the line never bridges periods the response does not carry.
        connectNulls: false,
        itemStyle: { color: slotColor(entry.slot) },
        lineStyle: { width: 2, color: slotColor(entry.slot) },
        data: reasonShares(matrix.value, entry.reason),
      })),
      {
        id: DENOMINATOR_SERIES,
        type: 'bar' as const,
        name: t('reviews.share.recordsInPeriodShort'),
        xAxisIndex: 1,
        yAxisIndex: 1,
        barMaxWidth: 28,
        itemStyle: { color: denominatorColor, opacity: 0.35 },
        data: denominatorSeries(matrix.value),
      },
    ],
  }
})

const table = computed(() => tableRows(matrix.value, drawn.value))

function onPick(pick: ChartPick): void {
  const range = bucketRange(pick.name, granularity.value)
  if (range === null) return
  if (pick.seriesId === DENOMINATOR_SERIES) {
    emit('period', range)
    return
  }
  const entry = drawn.value.find((candidate) => reasonSeriesId(candidate.slot) === pick.seriesId)
  if (entry === undefined) return
  if (drillableReason(entry.reason)) {
    emit('reason', entry.reason, range)
    return
  }
  // A null or an empty reason has no detail filter, so its mark opens the period alone.
  emit('period', range)
}

/** The bucket unit is the only granularity this panel owns; it lives in the URL, not in local state. */
function onUnit(value: string | number | boolean): void {
  emit('unit', unitOf(value))
}

const publishedText = computed(() => formatTimestamp(props.block?.asOf ?? null) ?? t('provenance.asOfUnknown'))
const processedText = computed(() => formatTimestamp(props.block?.processedAt ?? null) ?? t('provenance.asOfUnknown'))
const ignoredKeys = computed(() => props.block?.filtersIgnored ?? [])
</script>

<template>
  <section class="yfn-panel rv-ovp rv-rs" :aria-label="t('reviews.share.title')">
    <header class="rv-rs__head">
      <h3 class="rv-ovp__title">{{ t('reviews.share.title') }}</h3>
      <InfoTip :text="t('reviews.share.denominator')" />

      <el-radio-group
        class="rv-rs__units"
        :model-value="unit"
        :aria-label="t('reviews.overview.unit.label')"
        @update:model-value="onUnit"
      >
        <el-radio-button v-for="entry in BUCKET_UNITS" :key="entry" :value="entry" :disabled="entry === 'day' && !dayAllowed">
          {{ t(`reviews.overview.unit.${entry}`) }}
        </el-radio-button>
      </el-radio-group>
      <span v-if="!dayAllowed" class="rv-ovp__note">{{ t('reviews.overview.unit.dayNeedsRange') }}</span>

      <span class="rv-rs__prov">
        <span class="rv-chip" :title="t('reviews.overview.asOfTip')">{{ t('reviews.overview.asOf') }} {{ publishedText }}</span>
        <span class="rv-chip" :title="t('reviews.overview.processedAtTip')">
          {{ t('reviews.overview.processedAt') }} {{ processedText }}
        </span>
        <el-tooltip v-if="ignoredKeys.length > 0" :content="t('reviews.overview.ignoredTip')" placement="top">
          <span class="rv-chip rv-chip--warn" tabindex="0">
            {{ t('reviews.overview.ignored', { keys: ignoredKeys.join(', ') }) }}
          </span>
        </el-tooltip>
      </span>
    </header>

    <div v-if="stateText === null" class="rv-rs__subbar">
      <ul class="rv-rs__stats">
        <li>{{ t('reviews.share.stat.records', { count: formatRecords(matchedRows) ?? t('value.missing') }) }}</li>
        <li>{{ t('reviews.share.stat.dated', { count: formatRecords(datedRows) ?? t('value.missing') }) }}</li>
        <li>{{ t('reviews.share.stat.undated', { count: formatRecords(undatedRows) ?? t('value.missing') }) }}</li>
        <li>{{ t('reviews.share.stat.reasons', { count: reasonCount ?? t('value.missing') }) }}</li>
        <li v-if="quantityTotal !== null" class="rv-rs__unitsnote">{{ t('reviews.share.stat.units', { count: quantityTotal }) }}</li>
      </ul>
    </div>

    <div class="rv-rs__content">
      <div v-if="loading && stateText !== null" class="rv-skel" role="status">
        <span class="rv-skel__bar" style="width: 92%" />
        <span class="rv-skel__bar" style="width: 78%" />
        <span class="rv-skel__bar" style="width: 64%" />
        <span class="yfn-sr-only">{{ stateText }}</span>
      </div>
      <p v-else-if="stateText !== null" class="rv-ovp__state">{{ stateText }}</p>
      <template v-else>
        <div class="rv-rs__body">
          <section class="rv-rs__chart" :aria-label="t('reviews.share.shareCaption')">
            <div class="rv-rs__chartframe">
              <div class="rv-rs__chartbox">
                <EChart
                  v-if="option !== null"
                  :option="option"
                  height="100%"
                  :label="`${t('reviews.share.title')} (${t(`reviews.overview.unit.${granularity}`)})`"
                  @pick="onPick"
                />
                <p v-else class="rv-ovp__state">{{ chartState }}</p>
              </div>
            </div>

            <details class="rv-rs__details">
              <summary class="rv-rs__summary">{{ t('reviews.share.tableSummary') }}</summary>
              <div class="rv-rs__tablescroll">
                <table class="rv-rs__table">
                  <caption class="yfn-sr-only">{{ t('reviews.share.tableCaption') }}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{{ t('reviews.share.col.period') }}</th>
                      <th scope="col" class="rv-rs__tnum">{{ t('reviews.share.recordsInPeriodShort') }}</th>
                      <th v-for="entry in drawn" :key="entry.key" scope="col" class="rv-rs__tnum">
                        {{ reasonLabel(entry.reason) }}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in table" :key="row.bucket">
                      <th scope="row">{{ row.bucket }}</th>
                      <td class="rv-rs__tnum yfn-num">{{ row.denominator ?? t('reviews.share.noRecords') }}</td>
                      <td v-for="(cell, index) in row.cells" :key="index" class="rv-rs__tnum yfn-num">{{ cell }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </details>
          </section>

          <section class="rv-rs__rank" :aria-label="t('reviews.share.col.reason')">
            <div class="rv-rs__shortcuts">
              <button type="button" class="rv-chip" @click="selectTop">{{ t('reviews.share.top') }}</button>
              <button type="button" class="rv-chip" @click="selectNone">{{ t('reviews.share.none') }}</button>
            </div>

            <div class="rv-rs__rankbox">
              <div class="rv-rs__rankhead">
                <span aria-hidden="true" />
                <span>{{ t('reviews.share.col.reason') }}</span>
                <span class="rv-rs__n">{{ t('reviews.share.col.records') }}</span>
                <span class="rv-rs__barhead" aria-hidden="true" />
                <span class="rv-rs__n">{{ t('reviews.share.overall', { count: formatRecords(matchedRows) ?? '' }) }}</span>
                <span class="rv-rs__n" :title="headChangeTip">{{ t('reviews.share.col.change') }}</span>
                <span aria-hidden="true" />
              </div>

              <ul class="rv-rs__rows">
                <li v-for="row in rows" :key="row.key" class="rv-rs__row" :class="{ 'rv-rs__row--off': !isDrawn(row.key) }">
                  <input
                    class="rv-rs__pick"
                    type="checkbox"
                    :checked="isDrawn(row.key)"
                    :disabled="pickDisabled(row.key)"
                    :title="pickTitle(row.key)"
                    :aria-label="`${t('reviews.share.col.select')}: ${reasonLabel(row.reason)}`"
                    @change="toggle(row.key)"
                  />
                  <span class="rv-rs__reason" :title="rawTip(row.reason)">{{ reasonLabel(row.reason) }}</span>
                  <span class="rv-rs__n yfn-num">{{ formatRecords(row.records) ?? t('value.missing') }}</span>
                  <span class="rv-rs__bar" aria-hidden="true"><span class="rv-rs__fill" :style="{ width: barWidth(row) }" /></span>
                  <span class="rv-rs__n yfn-num">{{ formatSharePercent(row.share) ?? t('value.missing') }}</span>
                  <span class="rv-rs__n yfn-num" :title="changeTipOf(row)">
                    {{ formatPointsDelta(row.change.points) ?? t('reviews.share.gap') }}
                  </span>
                  <button
                    type="button"
                    class="rv-rs__open"
                    :disabled="!drillableReason(row.reason)"
                    :title="openTitle(row.reason)"
                    :aria-label="openTitle(row.reason)"
                    @click="openReason(row.reason)"
                  >
                    ↗
                  </button>
                </li>
              </ul>
            </div>
          </section>
        </div>

        <OverviewReturns
          :returns-block="block"
          :loading="loading"
          :failed="failed"
          @scope="emit('scope')"
        />
      </template>
    </div>
  </section>
</template>
