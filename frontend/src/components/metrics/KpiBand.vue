<script setup lang="ts" generic="K extends string">
// Full-scope KPI strip, one band per currency. Never derived from visible page rows.
import type { MetricDef } from '../../config/metrics'
import { t } from '../../i18n'
import type { CurrencyTotals } from '../../types/common'
import KpiTile from './KpiTile.vue'

defineProps<{
  totals: CurrencyTotals<K>[] | null
  defs: readonly MetricDef<K>[]
  comparisonEnabled: boolean
  label: string
}>()
</script>

<template>
  <section class="kpis" :aria-label="label">
    <p v-if="totals !== null && totals.length === 0" class="kpis__none">{{ t('kpi.noTotals') }}</p>
    <div v-for="(group, index) in totals ?? []" :key="group.currency ?? `none-${index}`" class="kpis__group">
      <div v-if="(totals?.length ?? 0) > 1 || group.currency" class="kpis__currency">
        <span class="kpis__currency-bar" aria-hidden="true" />
        <span>{{ group.currency ? t('kpi.currency', { currency: group.currency }) : t('kpi.noCurrency') }}</span>
      </div>
      <div class="kpis__grid">
        <KpiTile
          v-for="def in defs"
          :key="def.key"
          :label="t(def.labelKey)"
          :hint="def.hintKey ? t(def.hintKey) : null"
          :metric="group.metrics[def.key]"
          :format="def.format"
          :polarity="def.polarity"
          :comparison="group.comparison?.[def.key] ?? null"
          :comparison-enabled="comparisonEnabled"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.kpis {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.kpis__group {
  display: flex;
  flex-direction: column;
  gap: 0;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.kpis__currency {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-secondary);
}

.kpis__currency-bar {
  width: 3px;
  height: 11px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.kpis__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(144px, 1fr));
  gap: 0;
}

.kpis__grid :deep(.kpi) {
  border: 0;
  border-right: 1px solid var(--yfn-border-subtle);
  border-bottom: 1px solid var(--yfn-border-subtle);
  border-radius: 0;
  box-shadow: none;
}

.kpis__grid :deep(.kpi:last-child) {
  border-right: 0;
}

.kpis__none {
  margin: 0;
  padding: 6px 10px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
  background: var(--yfn-surface-subtle);
  border: 1px dashed var(--yfn-border-strong);
  border-radius: var(--yfn-radius-sm);
}

@media (max-width: 1023px) {
  .kpis__grid {
    grid-template-columns: repeat(auto-fill, minmax(144px, 1fr));
  }
}

@media (max-width: 639px) {
  .kpis__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
