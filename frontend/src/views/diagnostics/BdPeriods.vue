<script setup lang="ts">
// Behaviour over time of one ASIN. (1) Nested 7 / 14 / 30-day windows side by side (never added). (2) The three
// disjoint segments earlier16 → previous7 → recent7 as bars of one chosen metric; additive metrics are compared as a
// daily average (total ÷ window days, stated) because the segments have different lengths, ratios as they are. (3) The
// server's recent7-vs-previous7 classification (persistent / recent decline / recovering / stable / insufficient).
import { computed, ref } from 'vue'
import { t, type MessageKey } from '../../i18n'
import { BD_SEGMENTS, type BdTrend, type BdWindowMetrics, type DiagnosticsAsin } from '../../types/businessDiagnostics'
import { evidenceText, fmt, fmtPct, reasonText, toNum, trendClassText, tx } from './diagnosticsFormat'

const props = defineProps<{ performance: DiagnosticsAsin['performance']; trend: BdTrend; unit: string | null }>()

type RowKind = 'money' | 'count' | 'pct'
interface Row {
  key: string
  labelKey: MessageKey
  kind: RowKind
  read: (window: BdWindowMetrics) => number | null
  text: (window: BdWindowMetrics) => string
}

const ROWS: readonly Row[] = [
  { key: 'netProfit', labelKey: 'bd.metric.netProfit', kind: 'money', read: (w) => toNum(w.metrics.netProfit), text: (w) => fmt(w.metrics.netProfit, 'money') },
  { key: 'netMargin', labelKey: 'bd.metric.netMargin', kind: 'pct', read: (w) => w.metrics.ratios.netMargin, text: (w) => fmtPct(w.metrics.ratios.netMargin) },
  { key: 'units', labelKey: 'bd.metric.units', kind: 'count', read: (w) => toNum(w.metrics.units), text: (w) => fmt(w.metrics.units, 'count') },
  { key: 'sales', labelKey: 'bd.metric.sales', kind: 'money', read: (w) => toNum(w.metrics.sales), text: (w) => fmt(w.metrics.sales, 'money') },
  { key: 'adSpend', labelKey: 'bd.metric.adSpendAsin', kind: 'money', read: (w) => toNum(w.metrics.adSpend), text: (w) => fmt(w.metrics.adSpend, 'money') },
  { key: 'cvr', labelKey: 'bd.metric.cvr', kind: 'pct', read: (w) => w.metrics.ratios.cvr, text: (w) => fmtPct(w.metrics.ratios.cvr) },
  { key: 'acos', labelKey: 'bd.metric.acos', kind: 'pct', read: (w) => w.metrics.ratios.acos, text: (w) => fmtPct(w.metrics.ratios.acos) },
]

const windows = computed(() => [
  { key: 'd7', label: t('bd.window.d7'), data: props.performance.d7 },
  { key: 'd14', label: t('bd.window.d14'), data: props.performance.d14 },
  { key: 'd30', label: t('bd.window.d30'), data: props.performance.d30 },
])

const segmentKey = ref('netMargin')
const segmentRow = computed(() => ROWS.find((row) => row.key === segmentKey.value) ?? ROWS[0]!)
/** Chronological order so the eye reads the development left to right / top to bottom. */
const ORDER = [...BD_SEGMENTS].reverse()
const segmentBars = computed(() => {
  const row = segmentRow.value
  const entries = ORDER.map((code) => {
    const data = props.performance.segments[code] ?? null
    if (data === null) return { code, data, value: null as number | null, text: t('bd.ws.segmentMissing') }
    const raw = row.read(data)
    const value = raw === null ? null : row.kind === 'pct' ? raw : raw / data.window.days
    const text = value === null ? '—' : row.kind === 'pct' ? fmtPct(value) : fmt(String(value), row.kind === 'money' ? 'money' : 'count')
    return { code, data, value, text }
  })
  const max = Math.max(1e-9, ...entries.map((entry) => Math.abs(entry.value ?? 0)))
  return entries.map((entry) => ({ ...entry, width: entry.value === null ? 0 : (Math.abs(entry.value) / max) * 100 }))
})

const ratioChanges = computed(() =>
  ['cvr', 'acos', 'ctr', 'cpc', 'cpa']
    .map((key) => ({ key, change: props.trend.ratioChanges[key] ?? null }))
    .filter((entry) => entry.change !== null)
    .map((entry) => {
      const pct = entry.key === 'cvr' || entry.key === 'acos' || entry.key === 'ctr'
      const now = toNum(entry.change!.current)
      const before = toNum(entry.change!.previous)
      return {
        key: entry.key,
        current: pct ? fmtPct(now) : fmt(entry.change!.current, 'money'),
        previous: pct ? fmtPct(before) : fmt(entry.change!.previous, 'money'),
        known: now !== null || before !== null,
      }
    }),
)
</script>

<template>
  <div class="bd-periods">
    <div class="bd-matrix" role="table" :aria-label="t('bd.ws.periods')">
      <div class="bd-matrix__row bd-matrix__row--head" role="row">
        <span role="columnheader" class="bd-matrix__corner" />
        <span v-for="window in windows" :key="window.key" role="columnheader" class="bd-matrix__h">
          {{ window.label }}
          <small>{{ t('bd.window.range', { start: window.data.window.start.slice(5), end: window.data.window.end.slice(5) }) }}</small>
        </span>
      </div>
      <div v-for="row in ROWS" :key="row.key" class="bd-matrix__row" role="row">
        <span role="rowheader" class="bd-matrix__k">{{ t(row.labelKey) }}</span>
        <span v-for="window in windows" :key="window.key" role="cell" class="bd-matrix__v" :class="{ 'bd-loss': (row.read(window.data) ?? 0) < 0 && row.key !== 'adSpend' }">
          {{ row.text(window.data) }}
        </span>
      </div>
      <div class="bd-matrix__row bd-matrix__row--foot" role="row">
        <span role="rowheader" class="bd-matrix__k">{{ t('bd.quality.button') }}</span>
        <span v-for="window in windows" :key="window.key" role="cell" class="bd-matrix__v bd-muted">
          {{ t('bd.ads.coverage', { present: window.data.metrics.coverage.presentDays, expected: window.data.metrics.coverage.expectedDays }) }}
        </span>
      </div>
    </div>
    <p class="bd-note">{{ t('bd.ws.periodsHint') }}<template v-if="unit"> · {{ unit }}</template></p>

    <div class="bd-segs">
      <header class="bd-segs__head">
        <h5 class="bd-subtitle">{{ t('bd.ws.segments') }}</h5>
        <el-radio-group v-model="segmentKey" size="small" class="yfn-seg" :aria-label="t('bd.ws.segments')">
          <el-radio-button v-for="row in ROWS" :key="row.key" :value="row.key">{{ t(row.labelKey) }}</el-radio-button>
        </el-radio-group>
      </header>
      <ul class="bd-bars" role="list">
        <li v-for="bar in segmentBars" :key="bar.code" class="bd-bar bd-bar--seg" :class="`bd-bar--${bar.code}`">
          <span class="bd-bar__label">
            {{ tx(`bd.segment.${bar.code}`, bar.code) }}
            <small v-if="bar.data">{{ t('bd.window.range', { start: bar.data.window.start.slice(5), end: bar.data.window.end.slice(5) }) }}</small>
          </span>
          <span class="bd-bar__track" aria-hidden="true">
            <span class="bd-bar__fill" :class="{ 'bd-bar__fill--neg': (bar.value ?? 0) < 0 }" :style="{ width: `${bar.width}%` }" />
          </span>
          <span class="bd-bar__value" :class="{ 'bd-loss': (bar.value ?? 0) < 0 && segmentRow.key !== 'adSpend' }">{{ bar.text }}</span>
          <span v-if="bar.data && bar.data.metrics.coverage.state !== 'complete'" class="bd-bar__meta bd-tone--bad">
            {{ t('bd.ads.coverage', { present: bar.data.metrics.coverage.presentDays, expected: bar.data.metrics.coverage.expectedDays }) }}
          </span>
        </li>
      </ul>
      <p class="bd-note">{{ t('bd.ws.segmentsHint') }}<template v-if="segmentRow.kind !== 'pct'"> {{ t('bd.ws.segmentsDaily') }}</template></p>
    </div>

    <div class="bd-class" :class="`bd-class--${trend.classification}`">
      <p class="bd-class__head">
        <span class="bd-muted">{{ t('bd.ws.trendClass') }}</span>
        <strong class="bd-class__value">{{ trendClassText(trend.classification) }}</strong>
        <span class="bd-ev" :class="`bd-ev--${trend.evidenceState}`">{{ evidenceText(trend.evidenceState) }}</span>
      </p>
      <p v-if="trend.segments.length > 0" class="bd-class__segs">
        <span v-for="segment in trend.segments" :key="segment.code" class="bd-chip" :class="segment.poorState === 'poor' ? 'bd-chip--bad' : ''">
          {{ tx(`bd.segment.${segment.code}`, segment.code) }}：{{ tx(`bd.poor.${segment.poorState}`, segment.poorState) }}
        </span>
      </p>
      <p v-if="ratioChanges.some((entry) => entry.known)" class="bd-class__ratios">
        <span v-for="entry in ratioChanges.filter((item) => item.known)" :key="entry.key" class="bd-ratio">
          <span class="bd-muted">{{ tx(`bd.metric.${entry.key}`, entry.key) }}</span> {{ entry.previous }} → {{ entry.current }}
        </span>
      </p>
      <p v-if="trend.reasonCodes.length > 0" class="bd-class__reasons">
        <span v-for="code in trend.reasonCodes" :key="code" class="bd-chip" :title="code">{{ reasonText(code) }}</span>
      </p>
    </div>
  </div>
</template>
