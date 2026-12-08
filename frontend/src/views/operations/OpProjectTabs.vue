<script setup lang="ts">
// Compact route-bound project selector; creation remains an explicit action.
import { t } from '../../i18n'
import type { OperationsProject } from '../../types/operations'
defineProps<{ projects: OperationsProject[]; activeId: string | null }>()
const emit = defineEmits<{ select: [projectId: string]; create: [] }>()
</script>
<template>
  <div class="opt" :aria-label="t('ops.projects.label')">
    <label class="opt__label" for="ops-project-select">{{ t('ops.projects.label') }}</label>
    <select id="ops-project-select" class="opt__select" :value="activeId ?? ''" @change="emit('select', ($event.target as HTMLSelectElement).value)">
      <option v-if="activeId === null" value="" disabled>{{ t('ops.projects.label') }}</option>
      <option v-for="project in projects" :key="project.projectId" :value="project.projectId">{{ project.name }}</option>
    </select>
    <el-button size="small" @click="emit('create')">+ {{ t('ops.projects.create') }}</el-button>
  </div>
</template>
<style scoped>
.opt {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.opt__label {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
}
.opt__select {
  width: clamp(118px, 12vw, 176px);
  max-width: 100%;
  min-width: 0;
  height: 26px;
  padding: 0 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-primary);
  font: inherit;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}
.opt__select:hover {
  border-color: var(--yfn-border-strong);
  background: var(--yfn-surface-panel);
}
.opt__select:focus-visible {
  outline: none;
  border-color: var(--yfn-brand-600);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-brand-focus-glow);
}
</style>
