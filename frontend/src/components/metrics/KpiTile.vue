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
    comparison?: ComparisonValue | null
    comparisonEnabled?: boolean
    hint?: string | null
  }>(),
  { comparison: null, comparisonEnabled: false, hint: null },
)
</script>

<template>
  <div class="kpi" :title="hint ?? undefined">
    <span class="kpi__label">{{ label }}</span>
    <span class="kpi__value"><MetricValue :metric="metric" :format="format" /></span>
    <ComparisonDelta v-if="comparisonEnabled" :cmp="comparison" :format="format" :polarity="polarity" compact />
  </div>
</template>

<style scoped>
.kpi {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  min-width: 0;
  padding: 8px 11px;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.kpi::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--yfn-brand-600);
  opacity: 0.72;
}

.kpi__label {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.kpi__value {
  font-size: var(--yfn-fs-xl);
  font-family: var(--yfn-font-mono);
  font-weight: var(--yfn-fw-bold);
  font-variant-numeric: tabular-nums;
  letter-spacing: var(--yfn-tracking-tight);
  line-height: 1.2;
  color: var(--yfn-text-primary);
}
</style>
