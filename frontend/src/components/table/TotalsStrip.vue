<script setup lang="ts" generic="K extends string">
// Full-scope totals strip placed above the result table.
// Values come strictly from envelope.totals; null or empty shows an explicit concise one-line status.
import { computed } from 'vue'
import type { MetricDef } from '../../config/metrics'
import { t } from '../../i18n'
import type { CurrencyTotals } from '../../types/common'
import ComparisonDelta from '../value/ComparisonDelta.vue'
import MetricValue from '../value/MetricValue.vue'

const props = defineProps<{
  totals: CurrencyTotals<K>[] | null
  defs: readonly MetricDef<K>[]
  visibleGroups: string[]
  comparisonEnabled: boolean
}>()

const visibleDefs = computed(() => props.defs.filter((def) => props.visibleGroups.includes(def.group)))
</script>

<template>
  <p v-if="totals === null" class="totals-state" role="status">
    <span class="totals-state__label">{{ t('totals.label') }}</span>
    <span>{{ t('totals.notProvided') }}</span>
  </p>
  <p v-else-if="totals.length === 0" class="totals-state" role="status">
    <span class="totals-state__label">{{ t('totals.label') }}</span>
    <span>{{ t('totals.empty') }}</span>
  </p>
  <div v-else class="totals" role="region" :aria-label="t('totals.label')">
    <div v-for="(group, index) in totals" :key="group.currency ?? `none-${index}`" class="totals__line">
      <span class="totals__head">
        <span>{{ t('totals.label') }}</span>
        <span class="totals__currency">{{ group.currency ?? t('kpi.noCurrency') }}</span>
      </span>
      <dl class="totals__items">
        <div v-for="def in visibleDefs" :key="def.key" class="totals__item">
          <dt>{{ t(def.labelKey) }}</dt>
          <dd>
            <MetricValue :metric="group.metrics[def.key]" :format="def.format" />
            <ComparisonDelta
              v-if="comparisonEnabled"
              :cmp="group.comparison?.[def.key] ?? null"
              :format="def.format"
              :polarity="def.polarity"
              compact
            />
          </dd>
        </div>
      </dl>
    </div>
  </div>
</template>

<style scoped>
.totals-state {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
  margin: 0;
  padding: 4px 10px;
  border: 1px dashed var(--yfn-border-strong);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.totals-state__label {
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-muted);
}

.totals {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow-x: auto;
  font-variant-numeric: tabular-nums;
}

.totals__line {
  display: flex;
  align-items: stretch;
  gap: 0;
  min-width: max-content;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.totals__line:last-child {
  border-bottom: 0;
}

.totals__head {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  min-width: 98px;
  padding: 6px 10px;
  background: var(--yfn-surface-head);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-secondary);
}

.totals__currency {
  display: inline-flex;
  align-self: flex-start;
  padding: 0 5px;
  border-radius: 3px;
  border: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-panel);
  color: var(--yfn-brand-600);
  font-size: 10px;
  font-weight: var(--yfn-fw-bold);
  line-height: 15px;
}

.totals__items {
  display: flex;
  gap: 0;
  margin: 0;
}

.totals__item {
  min-width: 112px;
  padding: 6px 10px;
  border-left: 1px solid var(--yfn-border-subtle);
}

.totals__item dt {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-muted);
  white-space: nowrap;
}

.totals__item dd {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin: 2px 0 0;
  font-size: 14.5px;
  font-family: var(--yfn-font-mono);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}
</style>
