<script setup lang="ts">
// One day of the turnover grid. Zero units are ALWAYS red; a non-zero day is green / orange / neutral against the previous
// calendar day's KNOWN units (never across a day with no record). The direction is also spelled out in the title and for
// screen readers, so colour is never the only signal. A day with no record stays the neutral "no data" dash (never 0).
// The comparison itself is exact decimal-string arithmetic in anomalyFormat (no Number); no business threshold is involved.
import { computed } from 'vue'
import { cellView, trendLabel, type DayTrend } from './anomalyFormat'
import AnomalyValue from './AnomalyValue.vue'
import './anomalies.css'

const props = defineProps<{ value: string | null; trend: DayTrend }>()
const text = computed(() => (props.value === null ? null : cellView(props.value, 'decimal')))
const label = computed(() => (props.trend === 'missing' ? null : trendLabel(props.trend)))
const glyph = computed(() => (props.trend === 'up' ? '▲' : props.trend === 'down' ? '▾' : props.trend === 'zero' ? '⚠' : ''))
</script>

<template>
  <AnomalyValue v-if="text === null || label === null || text.kind === 'missing'" :value="null" format="decimal" />
  <span v-else class="an-v an-day yfn-num" :class="`an-day--${trend}`" :title="label"><span v-if="glyph" aria-hidden="true" class="an-day__glyph">{{ glyph }}</span>{{ text.text }}<span class="yfn-sr-only"> ({{ label }})</span></span>
</template>
