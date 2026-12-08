<script setup lang="ts" generic="K extends string">
// Renders metric columns inside an el-table in config order, filtered by visible groups.
import { computed } from 'vue'
import type { MetricDef } from '../../config/metrics'
import { t } from '../../i18n'
import type { ComparisonMap, MetricMap } from '../../types/common'
import ComparisonDelta from '../value/ComparisonDelta.vue'
import MetricValue from '../value/MetricValue.vue'

const props = withDefaults(
  defineProps<{
    defs: readonly MetricDef<K>[]
    visibleGroups?: string[] | null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    metricsOf: (row: any) => MetricMap<K>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    comparisonOf?: ((row: any) => ComparisonMap<K> | null) | null
    comparisonEnabled?: boolean
    sortable?: boolean
  }>(),
  { visibleGroups: null, comparisonOf: null, comparisonEnabled: false, sortable: true },
)

const columns = computed(() =>
  props.visibleGroups === null ? props.defs : props.defs.filter((def) => props.visibleGroups?.includes(def.group)),
)

function metricOf(row: unknown, key: K) {
  return props.metricsOf(row)[key]
}

function cmpOf(row: unknown, key: K) {
  return props.comparisonOf ? (props.comparisonOf(row)?.[key] ?? null) : null
}
</script>

<template>
  <el-table-column
    v-for="def in columns"
    :key="def.key"
    :prop="def.key"
    :label="t(def.labelKey)"
    :sortable="sortable ? 'custom' : false"
    align="right"
    min-width="104"
  >
    <template #header>
      <span :title="def.hintKey ? t(def.hintKey) : undefined">{{ t(def.labelKey) }}</span>
    </template>
    <template #default="{ row }">
      <span class="yfn-cell-stack mcol">
        <MetricValue :metric="metricOf(row, def.key)" :format="def.format" />
        <ComparisonDelta
          v-if="comparisonEnabled"
          :cmp="cmpOf(row, def.key)"
          :format="def.format"
          :polarity="def.polarity"
          compact
        />
      </span>
    </template>
  </el-table-column>
</template>

<style scoped>
.mcol {
  align-items: flex-end;
}
</style>
