<script setup lang="ts">
// Visible metric column groups. Column order inside groups is fixed by config/metrics.ts.
import type { MetricGroupDef } from '../../config/metrics'
import { t } from '../../i18n'

defineProps<{ groups: readonly MetricGroupDef[]; modelValue: string[] }>()
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()

function onChange(value: Array<string | number | boolean>): void {
  emit('update:modelValue', value.map(String))
}
</script>

<template>
  <el-popover trigger="click" placement="bottom-end" :width="240">
    <template #reference>
      <el-button size="small">{{ t('columns.button', { count: modelValue.length }) }}</el-button>
    </template>
    <fieldset class="chooser">
      <legend class="yfn-section-title">{{ t('columns.legend') }}</legend>
      <el-checkbox-group :model-value="modelValue" class="chooser__list" @update:model-value="onChange">
        <el-checkbox v-for="group in groups" :key="group.key" :value="group.key">{{ t(group.labelKey) }}</el-checkbox>
      </el-checkbox-group>
    </fieldset>
  </el-popover>
</template>

<style scoped>
.chooser {
  margin: 0;
  padding: 0;
  border: 0;
}

.chooser__list {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}
</style>
