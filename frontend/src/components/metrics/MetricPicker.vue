<script setup lang="ts" generic="K extends string">
import { MAX_TREND_METRICS, type MetricDef } from '../../config/metrics'
import { t } from '../../i18n'

defineProps<{ modelValue: K[]; defs: readonly MetricDef<K>[]; id?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: K[]] }>()

function onChange(value: K[]): void {
  emit('update:modelValue', value)
}
</script>

<template>
  <el-select
    :id="id"
    class="picker"
    :model-value="modelValue"
    multiple
    :multiple-limit="MAX_TREND_METRICS"
    collapse-tags
    collapse-tags-tooltip
    size="small"
    :placeholder="t('trend.pickMetrics')"
    @update:model-value="onChange"
  >
    <el-option v-for="def in defs" :key="def.key" :label="t(def.labelKey)" :value="def.key" />
  </el-select>
</template>

<style scoped>
.picker {
  width: 236px;
}
</style>
