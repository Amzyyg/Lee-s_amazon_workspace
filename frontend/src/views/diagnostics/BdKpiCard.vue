<script setup lang="ts">
// One KPI of the selected day: value, unit, two comparisons and a 30-day sparkline. Ad spend uses a neutral polarity
// (a rise is neither good nor bad by itself); a missing baseline or a zero/negative base shows why no % is given.
import { computed } from 'vue'
import EChart from '../../components/metrics/EChart.vue'
import { t } from '../../i18n'
import type { BdChange } from '../../types/businessDiagnostics'
import { sparkOption } from './diagnosticsCharts'
import { changeView, fmt, type ValueKind } from './diagnosticsFormat'

const props = defineProps<{
  label: string
  value: string | null
  kind: ValueKind
  unit: string | null
  scope?: string | null
  comparisons: ReadonlyArray<{ label: string; change: BdChange | null }>
  polarity: 'higherBetter' | 'neutral'
  spark: ReadonlyArray<number | null>
  colorToken: string
  secondary?: string | null
  note?: string | null
  /** Localized coverage state when the figure's coverage is not complete (null = complete). */
  coverage?: string | null
  coverageTitle?: string | null
}>()

const views = computed(() => props.comparisons.map((entry) => ({ label: entry.label, view: changeView(entry.change, props.kind, props.polarity) })))
const valueText = computed(() => fmt(props.value, props.kind))
const loss = computed(() => props.kind === 'money' && props.polarity === 'higherBetter' && props.value !== null && Number(props.value) < 0)
const sparkKnown = computed(() => props.spark.some((value) => value !== null))
const spark = computed(() => sparkOption(props.spark, props.colorToken))
const arrow = (direction: string | null): string => (direction === 'up' ? '▲' : direction === 'down' ? '▼' : direction === 'flat' ? '■' : '·')
</script>

<template>
  <article class="bd-kpi" :style="{ '--bd-kpi-accent': `var(${colorToken})` }">
    <header class="bd-kpi__head">
      <h3 class="bd-kpi__label">{{ label }}</h3>
      <span class="bd-kpi__tags">
        <span v-if="unit && value !== null" class="bd-unit-tag">{{ unit }}</span>
        <span v-if="scope" class="bd-chip bd-chip--scope">{{ scope }}</span>
        <span v-if="coverage" class="bd-chip bd-chip--warn" :title="coverageTitle ?? undefined">{{ coverage }}</span>
      </span>
    </header>
    <div class="bd-kpi__hero">
      <p class="bd-kpi__value" :class="{ 'bd-kpi__value--loss': loss }" :title="value === null ? t('bd.value.unknown') : valueText">
        <span v-if="loss" aria-hidden="true" class="bd-loss-glyph">⚠</span><span class="bd-kpi__num">{{ valueText }}</span>
      </p>
      <div class="bd-kpi__spark">
        <EChart v-if="sparkKnown" :option="spark" height="34px" :label="t('bd.kpi.spark', { metric: label })" />
      </div>
    </div>
    <ul class="bd-kpi__cmp">
      <li v-for="entry in views" :key="entry.label" class="bd-cmp" :class="`bd-cmp--${entry.view.tone}`">
        <span class="bd-cmp__label">{{ entry.label }}</span>
        <span class="bd-cmp__delta"><span aria-hidden="true" class="bd-cmp__arrow">{{ arrow(entry.view.direction) }}</span>{{ entry.view.delta }}</span>
        <span v-if="entry.view.relative" class="bd-cmp__rel">{{ entry.view.relative }}</span>
        <span v-else-if="entry.view.note" class="bd-cmp__note" :title="entry.view.note">{{ entry.view.note }}</span>
      </li>
    </ul>
    <p v-if="secondary" class="bd-kpi__secondary">{{ secondary }}</p>
    <p v-if="note" class="bd-kpi__note">{{ note }}</p>
  </article>
</template>
