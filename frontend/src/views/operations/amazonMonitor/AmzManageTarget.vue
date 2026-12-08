<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { deleteAmzTarget, fetchAmzTargetConfig, updateAmzTarget } from '../../../api/amazonMonitor'
import { ApiError } from '../../../api/http'
import { t } from '../../../i18n'
import type { AmzTarget, AmzTargetAction, AmzTargetConfig } from '../../../types/amazonMonitor'
import AmzTargetFields from './AmzTargetFields.vue'
import { useAmzTargetWrite } from './useAmzTargetWrite'

const props = defineProps<{ target: AmzTarget; action: AmzTargetAction; sites: string[]; writable: boolean; globalEnabled: boolean | null }>()
const emit = defineEmits<{ close: []; saved: [target: AmzTarget]; deleted: [target: AmzTarget]; reconcile: [] }>()
const fields = shallowRef<InstanceType<typeof AmzTargetFields> | null>(null)
const { run, busy, locked, uncertain, error } = useAmzTargetWrite(() => emit('reconcile'))
const config = shallowRef<AmzTargetConfig | null>(null), readError = ref('')
const target = computed(() => config.value?.target ?? props.target)
const identity = computed(() => target.value.type === 'shop' ? target.value.sellerId : target.value.type === 'asin' ? target.value.asin : target.value.keyword)
const title = computed(() => `${t(`amz.manage.${props.action}`)} · ${target.value.name || identity.value || target.value.id}`)
const read = new AbortController()
onBeforeUnmount(() => read.abort())
async function load() {
  try {
    const result = await fetchAmzTargetConfig(props.target.id, read.signal)
    if (read.signal.aborted) return
    if (result.target.id !== props.target.id || result.target.type !== props.target.type) throw new Error('Unexpected target')
    config.value = result
  } catch (cause) {
    if (!read.signal.aborted) readError.value = (cause instanceof ApiError && cause.reason) || t('amz.manage.readFailed')
  }
}
void load()
function close() { if (!busy.value) emit('close') }
function saveEdit() {
  const existing = config.value?.target
  if (props.action !== 'edit' || !existing || !props.writable || locked.value) return
  const body = fields.value?.payload()
  if (body) void run(signal => updateAmzTarget(existing.id, existing.revision, body, signal), result => emit('saved', result))
}
function confirmDelete() {
  const existing = config.value?.target
  if (props.action !== 'delete' || !existing || !props.writable || locked.value) return
  void run(signal => deleteAmzTarget(existing.id, existing.revision, signal), () => emit('deleted', existing))
}
</script>
<template>
  <el-dialog :model-value="true" :title="title" width="min(460px, 94vw)" :close-on-click-modal="false" :show-close="!busy" :close-on-press-escape="!busy" @update:model-value="close">
    <p v-if="readError" role="alert">{{ readError }}</p>
    <p v-else-if="!config" role="status">{{ t('amz.manage.loading') }}</p>
    <template v-else>
      <AmzTargetFields v-if="action === 'edit'" ref="fields" :initial="config" :type="target.type" :sites="sites" :global-enabled="globalEnabled" :locked="locked" @submit="saveEdit" />
      <template v-else>
        <p v-if="action === 'delete'" class="delete-note">{{ t('amz.manage.deleteNote') }}</p>
        <dl class="target-details">
          <dt>{{ t('amz.manage.name') }}</dt><dd>{{ target.name }}</dd>
          <dt>{{ t('amz.target.site') }}</dt><dd>{{ target.site }}</dd>
          <dt>{{ t(target.type === 'shop' ? 'amz.target.seller' : target.type === 'asin' ? 'amz.target.asinId' : 'amz.target.keyword') }}</dt><dd>{{ identity }}</dd>
          <template v-if="action === 'view'"><dt>{{ t('amz.manage.state') }}</dt><dd>{{ t(target.enabled ? 'amz.switch.on' : 'amz.switch.off') }}</dd>
            <template v-if="target.type === 'keyword'"><dt>{{ t('amz.manage.focus') }}</dt><dd>{{ config.targetAsins?.join(', ') || '—' }}</dd><dt>{{ t('amz.add.pages') }}</dt><dd>{{ config.maxPages ?? t('amz.manage.unset') }}</dd></template>
          </template>
        </dl>
      </template>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <template #footer>
      <el-button :disabled="busy" data-amz="manage-close" @click="close">{{ t(action === 'view' || readError ? 'amz.manage.close' : uncertain ? 'amz.add.close' : 'amz.switch.cancel') }}</el-button>
      <el-button v-if="config && action === 'edit'" type="primary" data-amz="edit-save" :loading="busy" :disabled="locked || !writable || fields?.needsConfirmation" @click="saveEdit">{{ t('amz.manage.saveChanges') }}</el-button>
      <el-button v-if="config && action === 'delete'" type="danger" data-amz="delete-confirm" :loading="busy" :disabled="locked || !writable" @click="confirmDelete">{{ t('amz.manage.confirmDelete') }}</el-button>
    </template>
  </el-dialog>
</template>
<style scoped>
.target-details { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 0; padding: 8px 10px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-subtle); font-size: var(--yfn-fs-xs); }
.target-details dt { color: var(--yfn-text-muted); }
.target-details dd { margin: 0; color: var(--yfn-text-primary); font-weight: var(--yfn-fw-medium); overflow-wrap: anywhere; }
.delete-note { margin: 0 0 8px; padding: 7px 10px; border: 1px solid var(--yfn-danger-border); border-left: 3px solid var(--yfn-danger-600); border-radius: var(--yfn-radius-sm); background: var(--yfn-danger-50); color: var(--yfn-danger-600); font-size: var(--yfn-fs-xs); }
[role=alert] { margin: 8px 0 0; padding: 6px 10px; border: 1px solid var(--yfn-danger-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-danger-50); color: var(--yfn-danger-600); font-size: var(--yfn-fs-xs); }
</style>
