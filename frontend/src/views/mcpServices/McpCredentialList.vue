<script setup lang="ts">
// Global provider ring; secrets are replaced write-only and deleted without removing historical identities.
import { loadMessageBox } from '../../plugins/elementPlus'
import { computed, ref } from 'vue'
import { deleteServiceCredential, disableServiceCredential, updateServiceCredential } from '../../api/sharedServices'
import TagBadge from '../../components/value/TagBadge.vue'
import { t, type MessageKey } from '../../i18n'
import type { ServiceCredential } from '../../types/sharedServices'
import { formatShanghai } from '../operations/operationsFormat'
import { useWriteAction } from '../operations/useWriteAction'

const props = defineProps<{ credentials: ServiceCredential[]; disabled: boolean }>()
const emit = defineEmits<{ changed: []; unavailable: [reason: string] }>()

const writer = useWriteAction((reason) => emit('unavailable', reason))
const ring = computed(() => props.credentials.filter((credential) => credential.state !== 'disabled'))
const retired = computed(() => props.credentials.filter((credential) => credential.state === 'disabled'))

const editing = ref<ServiceCredential | null>(null)
const secret = ref('')

function edit(credential: ServiceCredential): void {
  secret.value = ''
  writer.error.value = null
  editing.value = credential
}

function cancelEdit(): void {
  secret.value = ''
  editing.value = null
}

async function saveEdit(): Promise<void> {
  if (!editing.value || !secret.value || writer.busy.value) return
  const credentialId = editing.value.credentialId
  const value = secret.value
  secret.value = ''
  const result = await writer.run((signal) => updateServiceCredential(credentialId, value, signal))
  if (result) {
    cancelEdit()
    emit('changed')
  }
}

async function remove(credential: ServiceCredential): Promise<void> {
  try {
    const messageBox = await loadMessageBox()
    await messageBox.confirm(t('mcpsvc.key.deleteConfirm', { hint: credential.maskedHint }), t('mcpsvc.key.delete'), {
      confirmButtonText: t('mcpsvc.key.delete'),
      cancelButtonText: t('ops.cancel'),
      type: 'warning',
    })
  } catch {
    return
  }
  const result = await writer.run((signal) => deleteServiceCredential(credential.credentialId, signal))
  if (result) emit('changed')
}

function tone(state: ServiceCredential['state']): 'success' | 'danger' | 'neutral' {
  if (state === 'active') return 'success'
  return state === 'invalid' ? 'danger' : 'neutral'
}

async function disable(credential: ServiceCredential): Promise<void> {
  try {
    const messageBox = await loadMessageBox()
    await messageBox.confirm(t('mcpsvc.key.disableConfirm', { hint: credential.maskedHint }), t('mcpsvc.key.disable'), {
      confirmButtonText: t('ops.confirm'),
      cancelButtonText: t('ops.cancel'),
      type: 'warning',
    })
  } catch {
    return
  }
  const result = await writer.run((signal) => disableServiceCredential(credential.credentialId, signal))
  if (result) emit('changed')
}
</script>

<template>
  <div class="mcl">
    <p v-if="writer.error.value && !editing" class="mcl__error" role="alert">{{ writer.error.value }}</p>
    <ol v-if="ring.length > 0" class="mcl__ring">
      <li v-for="credential in ring" :key="credential.credentialId" class="mcl__row">
        <span class="mcl__main">
          <span class="mcl__prio yfn-num">{{ t('mcpsvc.key.priority', { n: credential.priority }) }}</span>
          <span class="mcl__hint od-mono">{{ credential.maskedHint }}</span>
          <TagBadge :tone="tone(credential.state)" :label="t(`mcpsvc.key.state.${credential.state}` as MessageKey)" />
        </span>
        <span class="mcl__meta yfn-muted yfn-num">
          <template v-if="credential.state === 'invalid' && credential.lastInvalidAt">
            {{ t('mcpsvc.key.invalidAt', { at: formatShanghai(credential.lastInvalidAt) ?? credential.lastInvalidAt }) }}
          </template>
          <template v-else>{{ t('mcpsvc.key.addedAt', { at: formatShanghai(credential.createdAt) ?? credential.createdAt }) }}</template>
        </span>
        <span class="mcl__action">
          <el-button size="small" link type="primary" :disabled="disabled || writer.busy.value || editing !== null" @click="edit(credential)">{{ t('mcpsvc.key.edit') }}</el-button>
          <el-button size="small" link :disabled="disabled || writer.busy.value || editing !== null" @click="disable(credential)">{{ t('mcpsvc.key.disable') }}</el-button>
          <el-button size="small" link type="danger" :disabled="disabled || writer.busy.value || editing !== null" @click="remove(credential)">{{ t('mcpsvc.key.delete') }}</el-button>
        </span>
      </li>
    </ol>
    <details v-if="retired.length > 0" class="mcl__retired">
      <summary>{{ t('mcpsvc.key.disabledGroup', { n: retired.length }) }}</summary>
      <ul class="mcl__ring mcl__ring--retired">
        <li v-for="credential in retired" :key="credential.credentialId" class="mcl__row">
          <span class="mcl__main">
            <span class="mcl__hint od-mono">{{ credential.maskedHint }}</span>
            <TagBadge tone="neutral" :label="t('mcpsvc.key.state.disabled')" />
          </span>
          <span class="mcl__meta yfn-muted yfn-num">{{ t('mcpsvc.key.addedAt', { at: formatShanghai(credential.createdAt) ?? credential.createdAt }) }}</span>
          <span class="mcl__action">
            <el-button size="small" link type="primary" :disabled="disabled || writer.busy.value || editing !== null" @click="edit(credential)">{{ t('mcpsvc.key.edit') }}</el-button>
            <el-button size="small" link type="danger" :disabled="disabled || writer.busy.value || editing !== null" @click="remove(credential)">{{ t('mcpsvc.key.delete') }}</el-button>
          </span>
        </li>
      </ul>
    </details>
    <el-dialog
      :model-value="editing !== null"
      :title="editing ? `${t('mcpsvc.key.edit')} · ${editing.maskedHint}` : ''"
      width="min(480px, calc(100vw - 24px))"
      :close-on-click-modal="!writer.busy.value"
      :close-on-press-escape="!writer.busy.value"
      :show-close="!writer.busy.value"
      destroy-on-close
      @update:model-value="(open: boolean) => { if (!open && !writer.busy.value) cancelEdit() }"
    >
      <form v-if="editing" class="mcl__edit" autocomplete="off" @submit.prevent="saveEdit">
        <p class="od-note">{{ t('mcpsvc.key.editNote', { hint: editing.maskedHint }) }}</p>
        <p v-if="writer.error.value" class="mcl__error" role="alert">{{ writer.error.value }}</p>
        <div class="mcl__edit-row">
          <el-input v-model="secret" class="mcl__edit-input" type="password" show-password autocomplete="new-password" size="small" :aria-label="t('mcpsvc.key.newSecret')" :placeholder="t('mcpsvc.key.newSecret')" :disabled="disabled || writer.busy.value" />
          <div class="mcl__edit-btns">
            <el-button size="small" type="primary" native-type="submit" :loading="writer.busy.value" :disabled="disabled || !secret">{{ t('mcpsvc.form.save') }}</el-button>
            <el-button size="small" :disabled="writer.busy.value" @click="cancelEdit">{{ t('ops.cancel') }}</el-button>
          </div>
        </div>
      </form>
    </el-dialog>
  </div>
</template>

<style scoped>
.mcl {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mcl__ring {
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}

.mcl__ring--retired {
  margin-top: 6px;
  background: var(--yfn-surface-subtle);
}

.mcl__row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px 12px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-sm);
  transition: background-color var(--yfn-dur-fast) var(--yfn-ease);
}

.mcl__row:last-child {
  border-bottom: 0;
}

.mcl__row:hover {
  background: var(--yfn-table-row-hover);
}

.mcl__main {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.mcl__prio {
  padding: 0 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-secondary);
}

.mcl__hint {
  padding: 1px 6px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-vs-redacted-bg);
  color: var(--yfn-vs-redacted-fg);
  font-weight: var(--yfn-fw-semibold);
}

.mcl__meta {
  font-size: var(--yfn-fs-xs);
  overflow-wrap: anywhere;
}

.mcl__action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.mcl__retired {
  padding: 6px 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
}

.mcl__retired summary {
  cursor: pointer;
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

.mcl__edit {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mcl__edit-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.mcl__edit-input {
  flex: 1 1 220px;
}

.mcl__edit-btns {
  display: inline-flex;
  gap: 6px;
}

.mcl__error {
  margin: 0;
  padding: 5px 8px;
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
}

@media (max-width: 639px) {
  .mcl__row {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .mcl__meta {
    grid-column: 1 / 2;
    grid-row: 2;
  }

  .mcl__action {
    grid-column: 2;
    grid-row: 1 / 3;
  }
}
</style>
