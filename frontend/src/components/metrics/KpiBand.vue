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
          :unit="def.format === 'currency' ? group.currency : def.format === 'percent' ? '%' : null"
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
  gap: 10px;
}

.kpis__group {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 8px;
}

.kpis__currency {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 0 10px 0 0;
  border-right: 1px solid var(--yfn-border-subtle);
  font-family: var(--yfn-font-mono);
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
  flex: 1 1 240px;
  min-width: 0;
  grid-template-columns: repeat(auto-fit, minmax(168px, 1fr));
  gap: 8px;
}

.kpis__none {
  margin: 0;
  padding: 6px 10px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
  background: var(--yfn-surface-sunken);
  border: 1px dashed var(--yfn-border-strong);
  border-radius: var(--yfn-radius-sm);
}

@media (max-width: 1023px) {
  .kpis__grid {
    grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
  }
}

@media (max-width: 639px) {
  .kpis__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
