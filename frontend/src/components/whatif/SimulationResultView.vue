<script setup lang="ts">
// Simulation result: combined, per-group, coverage, dedupe, excluded, warnings.
import { computed } from 'vue'
import { SIM_METRICS } from '../../config/metrics'
import { t } from '../../i18n'
import type { SimulationResult } from '../../types/advertising'
import { formatTimestamp } from '../../utils/format'
import MetricValue from '../value/MetricValue.vue'

const props = defineProps<{ result: SimulationResult }>()

const isRemoval = computed(() => props.result.simulationType !== 'queryCompare')
</script>

<template>
  <div class="sim">
    <p class="sim__asof yfn-num">{{ t('whatIf.asOf', { time: formatTimestamp(result.asOf) ?? t('provenance.asOfUnknown') }) }}</p>

    <h3 class="yfn-section-title">{{ t('whatIf.combined') }}</h3>
    <div class="sim__scroll">
      <table class="sim__table">
        <thead>
          <tr>
            <th scope="col">{{ t('whatIf.metric') }}</th>
            <th scope="col" class="sim__num">{{ isRemoval ? t('whatIf.before') : t('whatIf.measured') }}</th>
            <th v-if="isRemoval" scope="col" class="sim__num">{{ t('whatIf.removed') }}</th>
            <th v-if="isRemoval" scope="col" class="sim__num">{{ t('whatIf.after') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="def in SIM_METRICS" :key="def.key">
            <th scope="row">{{ t(def.labelKey) }}</th>
            <td class="sim__num"><MetricValue :metric="result.combined.before[def.key]" :format="def.format" /></td>
            <td v-if="isRemoval" class="sim__num"><MetricValue :metric="result.combined.removed?.[def.key]" :format="def.format" /></td>
            <td v-if="isRemoval" class="sim__num"><MetricValue :metric="result.combined.after?.[def.key]" :format="def.format" /></td>
          </tr>
        </tbody>
      </table>
    </div>

    <h3 class="yfn-section-title">{{ t('whatIf.perGroup') }}</h3>
    <p v-if="result.groups.length === 0" class="yfn-muted">{{ t('whatIf.noGroups') }}</p>
    <div v-else class="sim__scroll">
      <table class="sim__table">
        <thead>
          <tr>
            <th scope="col">{{ t('whatIf.group') }}</th>
            <th scope="col" class="sim__num">{{ t('whatIf.matched') }}</th>
            <th v-for="def in SIM_METRICS.slice(0, 5)" :key="def.key" scope="col" class="sim__num">
              {{ t(def.labelKey) }} {{ isRemoval ? t('whatIf.beforeAfterShort') : '' }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="group in result.groups" :key="group.groupKey">
            <th scope="row">
              <span>{{ group.campaignName ?? group.campaignId }}</span>
              <span class="yfn-muted"> / {{ group.adGroupName ?? group.adGroupId ?? t('whatIf.noAdGroup') }}</span>
            </th>
            <td class="yfn-num sim__num">{{ group.matchedItemCount ?? t('value.unknown') }}</td>
            <td v-for="def in SIM_METRICS.slice(0, 5)" :key="def.key" class="sim__num">
              <MetricValue :metric="group.metrics.before[def.key]" :format="def.format" />
              <template v-if="isRemoval">
                <span class="yfn-muted"> &rarr; </span>
                <MetricValue :metric="group.metrics.after?.[def.key]" :format="def.format" />
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <h3 class="yfn-section-title">{{ t('whatIf.coverage') }}</h3>
    <p v-if="result.matchedSourceCoverage" class="sim__meta yfn-num">
      {{
        t('trend.coverage', {
          covered: result.matchedSourceCoverage.coveredDays ?? '?',
          expected: result.matchedSourceCoverage.expectedDays ?? '?',
          missing: result.matchedSourceCoverage.missingDates.length,
        })
      }}
    </p>
    <p v-else class="sim__meta yfn-muted">{{ t('trend.coverageUnknown') }}</p>

    <h3 class="yfn-section-title">{{ t('whatIf.dedupe') }}</h3>
    <p v-if="result.deduplication" class="sim__meta yfn-num">
      {{
        t('whatIf.dedupeText', {
          input: result.deduplication.inputCount,
          unique: result.deduplication.uniqueCount,
          removed: result.deduplication.duplicatesRemoved,
        })
      }}
    </p>
    <p v-else class="sim__meta yfn-muted">{{ t('whatIf.dedupeNone') }}</p>

    <template v-if="result.excludedItems.length > 0">
      <h3 class="yfn-section-title">{{ t('whatIf.excluded') }}</h3>
      <ul class="sim__list">
        <li v-for="item in result.excludedItems" :key="item.itemKey">
          <span class="yfn-mono">{{ item.itemKey }}</span>: {{ item.reason }}
        </li>
      </ul>
    </template>

    <template v-if="result.warnings.length > 0">
      <h3 class="yfn-section-title">{{ t('whatIf.warnings') }}</h3>
      <ul class="sim__list">
        <li v-for="(warning, index) in result.warnings" :key="index">{{ warning }}</li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.sim {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sim__asof,
.sim__meta {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.sim__scroll {
  position: relative;
  overflow-x: auto;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
}

.sim__table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--yfn-fs-sm);
  font-variant-numeric: tabular-nums;
  color: var(--yfn-text-primary);
}

.sim__table th,
.sim__table td {
  padding: 5px 8px;
  border-bottom: 1px solid var(--yfn-table-border);
  border-right: 1px solid var(--yfn-table-cell-divider);
  text-align: left;
  white-space: nowrap;
  transition: background-color var(--yfn-dur-fast) var(--yfn-ease);
}

.sim__table th:last-child,
.sim__table td:last-child {
  border-right: 0;
}

.sim__table .sim__num {
  text-align: right;
}

.sim__table thead th {
  background: var(--yfn-whatif-50);
  color: var(--yfn-whatif-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  border-bottom-color: var(--yfn-whatif-100);
}

.sim__table tbody tr:hover > :is(td, th) {
  background: var(--yfn-table-row-hover);
}

.sim__table tbody tr:last-child > :is(td, th) {
  border-bottom: 0;
}

.sim__list {
  margin: 0;
  padding-left: 16px;
  font-size: var(--yfn-fs-xs);
}
</style>
