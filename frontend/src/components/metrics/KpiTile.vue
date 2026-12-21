<script setup lang="ts">
import type { MetricFormat, Polarity } from '../../config/metrics'
import type { ComparisonValue, MetricValue as MetricValueData } from '../../types/common'
import ComparisonDelta from '../value/ComparisonDelta.vue'
import MetricValue from '../value/MetricValue.vue'

withDefaults(
  defineProps<{
    label: string
    metric: MetricValueData | undefined
    format: MetricFormat
    polarity: Polarity
    unit?: string | null
    comparison?: ComparisonValue | null
    comparisonEnabled?: boolean
    hint?: string | null
  }>(),
  { unit: null, comparison: null, comparisonEnabled: false, hint: null },
)
</script>

<template>
  <article
    class="kpi"
    :class="{
      'kpi--sage': polarity === 'higherIsBetter',
      'kpi--ochre': polarity === 'lowerIsBetter',
      'kpi--sky': polarity === 'neutral',
    }"
    :title="hint ?? undefined"
  >
    <div class="kpi__head">
      <span class="kpi__label">{{ label }}</span>
      <span v-if="unit" class="kpi__unit">{{ unit }}</span>
    </div>
    <div class="kpi__main">
      <span class="kpi__value"><MetricValue :metric="metric" :format="format" /></span>
      <ComparisonDelta v-if="comparisonEnabled" :cmp="comparison" :format="format" :polarity="polarity" compact />
    </div>
  </article>
</template>

<style scoped>
.kpi {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 5px;
  min-width: 0;
  padding: 9px 11px 9px 13px;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.kpi::after {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--yfn-border-strong);
}

.kpi--sage::after {
  background: var(--yfn-brand-600);
}

.kpi--sky::after {
  background: var(--yfn-info-600);
}

.kpi--ochre::after {
  background: var(--yfn-warning-600);
}

.kpi__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.kpi__label {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.kpi__unit {
  flex: none;
  padding: 1px 5px;
  border-radius: 3px;
  background: var(--yfn-surface-sunken);
  border: 1px solid var(--yfn-border-subtle);
  font-family: var(--yfn-font-mono);
  font-size: 10px;
  color: var(--yfn-text-muted);
}

.kpi__main {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 8px;
  min-width: 0;
}

.kpi__value {
  font-size: 19px;
  font-family: var(--yfn-font-mono);
  font-weight: var(--yfn-fw-bold);
  font-variant-numeric: tabular-nums;
  letter-spacing: var(--yfn-tracking-tight);
  line-height: 1.18;
  color: var(--yfn-text-primary);
}
</style>
