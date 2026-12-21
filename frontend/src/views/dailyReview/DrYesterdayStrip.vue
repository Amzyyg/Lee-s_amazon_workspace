<script setup lang="ts">
// Yesterday vs the D7 baseline (the 7 days BEFORE the analysis day) of one ASIN. Values and the three branch verdicts
// (sales state, CVR comparison, realized-price comparison) come from the server; the client draws no comparison itself.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { DrSummary, DrWindows } from '../../types/dailyReview'
import { coverageNote, fmtPct, fmtRate } from '../diagnostics/diagnosticsFormat'
import { COMPARISON_ARROW, comparisonText, comparisonTone, fmt, profitStateText, salesStateText } from './drFormat'

const props = defineProps<{ summary: DrSummary; windows: DrWindows; unit: string | null }>()

const y = computed(() => props.summary.yesterday.metrics)
const b = computed(() => props.summary.d7.metrics)
const coverage = computed(() => coverageNote(y.value.coverage))
const baselineCoverage = computed(() => coverageNote(b.value.coverage))

interface Tile {
  key: string
  label: string
  value: string
  money: boolean
  base: string
  baseLabel: string
  verdict: { text: string; tone: string; arrow: string } | null
}

const tiles = computed<Tile[]>(() => {
  const s = props.summary
  const sales = s.salesState
  return [
    {
      key: 'units', label: t('dr.kpi.units'), value: fmt(y.value.units, 'count'), money: false,
      base: fmt(s.dailyUnits7, 'count'), baseLabel: t('dr.kpi.dailyUnits7'),
      verdict: { text: salesStateText(sales), tone: sales === 'normal' ? 'good' : sales === 'low' ? 'bad' : 'muted', arrow: sales === 'normal' ? '▲' : sales === 'low' ? '⚠' : '' },
    },
    { key: 'sales', label: t('dr.kpi.sales'), value: fmt(y.value.sales, 'money'), money: true, base: fmt(b.value.sales, 'money'), baseLabel: t('dr.kpi.sum7'), verdict: null },
    {
      key: 'price', label: t('dr.kpi.price'), value: fmt(s.realizedPrice, 'money'), money: true, base: fmt(s.baselinePrice, 'money'), baseLabel: t('dr.kpi.price7'),
      verdict: { text: comparisonText(s.priceComparison), tone: comparisonTone(s.priceComparison, true) === 'muted' ? 'muted' : 'neutral', arrow: COMPARISON_ARROW[s.priceComparison] ?? '' },
    },
    {
      key: 'np', label: t('dr.kpi.netProfit'), value: fmt(y.value.netProfit, 'money'), money: true, base: fmt(b.value.netProfit, 'money'), baseLabel: t('dr.kpi.sum7'),
      verdict: { text: profitStateText(s.profitState), tone: s.profitState === 'profit' ? 'good' : s.profitState === 'loss' ? 'bad' : s.profitState === 'breakeven' ? 'neutral' : 'muted', arrow: s.profitState === 'profit' ? '▲' : s.profitState === 'loss' ? '⚠' : s.profitState === 'breakeven' ? '■' : '' },
    },
    { key: 'ad', label: t('dr.kpi.adSpend'), value: fmt(y.value.adSpend, 'money'), money: true, base: fmt(b.value.adSpend, 'money'), baseLabel: t('dr.kpi.sum7'), verdict: null },
    { key: 'imp', label: t('dr.kpi.impressions'), value: fmt(y.value.impressions, 'count'), money: false, base: fmt(b.value.impressions, 'count'), baseLabel: t('dr.kpi.sum7'), verdict: null },
    { key: 'clk', label: t('dr.kpi.clicks'), value: fmt(y.value.clicks, 'count'), money: false, base: fmt(b.value.clicks, 'count'), baseLabel: t('dr.kpi.sum7'), verdict: null },
    {
      key: 'cvr', label: t('dr.kpi.cvr'), value: fmtPct(y.value.ratios.cvr), money: false, base: fmtPct(b.value.ratios.cvr), baseLabel: t('dr.kpi.agg7'),
      verdict: { text: comparisonText(s.cvrComparison), tone: comparisonTone(s.cvrComparison, true), arrow: COMPARISON_ARROW[s.cvrComparison] ?? '' },
    },
    { key: 'cpc', label: t('dr.kpi.cpc'), value: fmtRate(y.value.ratios.cpc), money: true, base: fmtRate(b.value.ratios.cpc), baseLabel: t('dr.kpi.agg7'), verdict: null },
  ]
})
</script>

<template>
  <section class="dr-strip" :aria-label="t('dr.kpi.label')">
    <header class="dr-strip__head">
      <h3 class="bd-panel__title">{{ t('dr.kpi.label') }}</h3>
      <p class="dr-strip__windows">
        <span class="bd-chip bd-chip--today">{{ t('dr.win.yesterday', { date: windows.yesterday.end }) }}</span>
        <span class="bd-chip bd-chip--scope">{{ t('dr.win.d7', { start: windows.d7.start, end: windows.d7.end }) }}</span>
        <span class="bd-chip bd-chip--ghost">{{ t('dr.win.d14', { start: windows.d14.start, end: windows.d14.end }) }}</span>
        <span class="bd-muted">{{ t('dr.win.excludes') }}</span>
        <span v-if="coverage" class="bd-chip bd-chip--warn">{{ t('dr.kpi.coverageY', { note: coverage }) }}</span>
        <span v-if="baselineCoverage" class="bd-chip bd-chip--warn">{{ t('dr.kpi.coverage7', { note: baselineCoverage }) }}</span>
      </p>
    </header>
    <div class="dr-strip__scroll">
      <table class="dr-strip__matrix">
        <caption class="yfn-sr-only">{{ t('dr.kpi.label') }}</caption>
        <thead><tr><th scope="col">{{ t('dr.kpi.metric') }}</th><th scope="col">{{ t('dr.win.yesterday', { date: windows.yesterday.end }) }}</th><th scope="col">{{ t('dr.kpi.baseline') }}</th><th scope="col">{{ t('dr.kpi.conclusion') }}</th></tr></thead>
        <tbody>
          <tr v-for="tile in tiles" :key="tile.key" class="dr-tile">
            <th scope="row" class="dr-tile__label">{{ tile.label }}</th>
            <td class="dr-tile__value yfn-num">{{ tile.value }}<small v-if="tile.money && unit && tile.value !== '—'"> {{ unit }}</small></td>
            <td class="dr-tile__base"><span class="bd-muted">{{ tile.baseLabel }}</span> <span class="yfn-num">{{ tile.base }}</span></td>
            <td class="dr-tile__verdict"><span v-if="tile.verdict" :class="`bd-tone--${tile.verdict.tone}`"><span v-if="tile.verdict.arrow" aria-hidden="true">{{ tile.verdict.arrow }}</span> {{ tile.verdict.text }}</span><span v-else class="bd-muted">—</span></td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
