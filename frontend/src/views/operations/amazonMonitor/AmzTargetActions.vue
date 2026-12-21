<script setup lang="ts">
import { t } from '../../../i18n'
import type { AmzTarget, AmzTargetAction } from '../../../types/amazonMonitor'

defineProps<{ target: AmzTarget; busy: boolean; reason: string }>()
const emit = defineEmits<{ open: [action: AmzTargetAction, target: AmzTarget]; toggle: [target: AmzTarget] }>()
</script>

<template>
  <div class="target-actions" role="group" :aria-label="target.name">
    <button v-for="action in (['view', 'edit', 'delete'] as const)" :key="action" type="button" :data-amz="`target-${action}`" :disabled="busy || (action !== 'view' && !!reason)" :title="action === 'view' ? undefined : reason || undefined" @click="emit('open', action, target)">{{ t(`amz.manage.${action}`) }}</button>
    <button type="button" data-amz="target-toggle" :disabled="busy || !!reason" :title="reason || undefined" @click="emit('toggle', target)">{{ t(target.enabled ? 'amz.manage.pause' : 'amz.manage.resume') }}</button>
  </div>
</template>

<style scoped>
.target-actions { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.target-actions button { height: 26px; padding: 0 8px; border: 1px solid var(--yfn-border-strong); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-body); font: inherit; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-medium); cursor: pointer; transition: var(--yfn-transition-colors); }
.target-actions button:hover:not(:disabled) { border-color: var(--yfn-brand-500); background: var(--yfn-brand-50); color: var(--yfn-brand-700); }
.target-actions button[data-amz='target-delete']:hover:not(:disabled) { border-color: var(--yfn-danger-600); background: var(--yfn-danger-50); color: var(--yfn-danger-600); }
.target-actions button:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
.target-actions button:disabled { background: var(--yfn-disabled-bg); border-color: var(--yfn-disabled-border); color: var(--yfn-text-disabled); cursor: not-allowed; }
</style>
