<script setup lang="ts">
// Before / removed / after / change figures of one simulation block. Values come from the server; an unknown value
// stays unknown, an empty removed set is a real zero only when the server says so.
import MetricValue from '../../../components/value/MetricValue.vue'
import { SIM_METRICS, type MetricFormat } from '../../../config/metrics'
import { t } from '../../../i18n'
import type { SimMetricKey } from '../../../types/advertising'
import type { SimBlock } from '../../../types/adsWorkflow'
import { formatSigned } from '../../../utils/format'

defineProps<{ block: SimBlock; caption: string }>()

// Legacy figure set: clicks, spend, sales, orders, CVR.
const KEYS: readonly SimMetricKey[] = ['clicks', 'cost', 'adSales', 'adOrders', 'cvr']
const defs = SIM_METRICS.filter((def) => KEYS.includes(def.key))

/** A CVR change is a difference of two fractions: shown in percentage points. */
function changeText(value: string | null | undefined, format: MetricFormat, key: SimMetricKey): string | null {
  if (value == null) return null
  if (key === 'cvr') {
    const n = Number(value)
    if (!Number.isFinite(n)) return value
    const body = Math.abs(n * 100).toFixed(2)
    return `${n > 0 ? '+' : n < 0 ? '-' : ''}${body} ${t('ads.sim.pp')}`
  }
  return formatSigned(value, format)
}
</script>

<template>
  <table class="sbt">
    <caption class="yfn-sr-only">{{ caption }}</caption>
    <thead>
      <tr>
        <th scope="col">{{ t('whatIf.metric') }}</th>
        <th scope="col">{{ t('ads.sim.before') }}</th>
        <th scope="col">{{ t('ads.sim.removed') }}</th>
        <th scope="col">{{ t('ads.sim.after') }}</th>
        <th scope="col">{{ t('ads.sim.change') }}</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="def in defs" :key="def.key">
        <th scope="row">{{ t(def.labelKey) }}</th>
        <td><MetricValue :metric="block.before[def.key]" :format="def.format" /></td>
        <td><MetricValue v-if="block.removed" :metric="block.removed[def.key]" :format="def.format" /><span v-else class="ads-dash">&mdash;</span></td>
        <td><MetricValue v-if="block.after" :metric="block.after[def.key]" :format="def.format" /><span v-else class="ads-dash">&mdash;</span></td>
        <td>
          <span v-if="changeText(block.change?.[def.key]?.value, def.format, def.key)" class="yfn-num">{{ changeText(block.change?.[def.key]?.value, def.format, def.key) }}</span>
          <span v-else class="ads-dash">&mdash;</span>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
.sbt {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--yfn-fs-sm);
  font-variant-numeric: tabular-nums;
  color: var(--yfn-text-body);
}

.sbt th,
.sbt td {
  padding: 3px 6px;
  border-bottom: 1px solid var(--yfn-table-border);
  text-align: right;
}

.sbt thead th {
  color: var(--yfn-table-head-fg);
  font-weight: var(--yfn-fw-semibold);
  background: var(--yfn-table-head-bg);
  border-bottom-color: var(--yfn-table-head-border);
}

.sbt tbody th {
  font-weight: var(--yfn-fw-medium);
  color: var(--yfn-text-primary);
}

.sbt tbody tr:hover > :is(td, th) {
  background: var(--yfn-table-row-hover);
}

.sbt th:first-child {
  text-align: left;
}
</style>
