<script setup lang="ts">
// Fixed four-module template (DESIGN.md 4): always the four keys in fixed order. Non-implemented modules stay
// selectable so their unavailable reason can be read; they carry a "未开放" tag inside the accessible name.
import { computed } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { ModuleInfo, ModuleKey } from '../../types/operations'
import { MODULE_ORDER } from './operationsCodec'

const props = defineProps<{ modules: ModuleInfo[]; active: ModuleKey | null }>()
const emit = defineEmits<{ select: [moduleKey: ModuleKey] }>()

const ordered = computed(() =>
  MODULE_ORDER.map((key) => props.modules.find((module) => module.moduleKey === key)).filter((module): module is ModuleInfo => !!module),
)

function onChange(name: string | number): void {
  emit('select', String(name) as ModuleKey)
}
</script>

<template>
  <el-tabs class="omt" :model-value="active ?? ''" :aria-label="t('ops.modules.label')" @tab-change="onChange">
    <el-tab-pane v-for="module in ordered" :key="module.moduleKey" :name="module.moduleKey">
      <template #label>
        <span class="omt__label">
          {{ module.label }}
          <TagBadge v-if="module.state !== 'implemented'" :label="t('ops.modules.notOpen')" :title="module.unavailableReason" />
        </span>
      </template>
    </el-tab-pane>
  </el-tabs>
</template>

<style scoped>
.omt :deep(.el-tabs__header) {
  margin: 0;
}

.omt :deep(.el-tabs__content) {
  display: none;
}

.omt__label {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-1);
}

.omt__label :deep(.badge) {
  border-style: dashed;
  border-color: var(--od-unavailable-border);
  background: var(--od-unavailable-bg);
}
</style>
