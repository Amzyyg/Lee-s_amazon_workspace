<script setup lang="ts">
import { shallowRef } from 'vue'
import { createAmzTarget } from '../../../api/amazonMonitor'
import { t } from '../../../i18n'
import type { AmzTarget, AmzTargetType } from '../../../types/amazonMonitor'
import AmzTargetFields from './AmzTargetFields.vue'
import { useAmzTargetWrite } from './useAmzTargetWrite'

const props = defineProps<{ type: AmzTargetType; sites: string[]; writable: boolean; globalEnabled: boolean | null }>()
const emit = defineEmits<{ close: []; saved: [target: AmzTarget]; reconcile: [] }>()
const fields = shallowRef<InstanceType<typeof AmzTargetFields> | null>(null)
const { run, busy, locked, uncertain, error } = useAmzTargetWrite(() => emit('reconcile'))
function close() { if (!busy.value) emit('close') }
function save() {
  if (!props.writable || locked.value) return
  const body = fields.value?.payload()
  if (body) void run(signal => createAmzTarget(body, signal), saved => emit('saved', saved))
}
</script>
<template>
  <el-dialog :model-value="true" :title="t(`amz.add.${type}`)" width="min(460px, 94vw)" :close-on-click-modal="false" :show-close="!busy" :close-on-press-escape="!busy" @update:model-value="close">
    <AmzTargetFields ref="fields" :type="type" :sites="sites" :global-enabled="globalEnabled" :locked="locked" @submit="save" />
    <p v-if="error" role="alert">{{ error }}</p>
    <template #footer>
      <el-button :disabled="busy" data-amz="add-cancel" @click="close">{{ t(uncertain ? 'amz.add.close' : 'amz.switch.cancel') }}</el-button>
      <el-button type="primary" data-amz="add-save" :loading="busy" :disabled="locked || !writable" @click="save">{{ t(fields?.enabled !== false ? 'amz.add.saveEnabled' : 'amz.add.save') }}</el-button>
    </template>
  </el-dialog>
</template>
<style scoped>
[role=alert] { margin: 8px 0 0; padding: 6px 10px; border: 1px solid var(--yfn-danger-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-danger-50); color: var(--yfn-danger-600); font-size: var(--yfn-fs-xs); }
</style>
