<script setup lang="ts">
// Write-only add of one key to a provider's GLOBAL ring (SHARED_SERVICES_DESIGN.md 3.2). No project or site.
// The secret lives only in this password field until submit and in that one request body; the field is cleared
// before the response is awaited, and the value is never stored, logged, announced or put in a URL.
import { ref } from 'vue'
import { addServiceCredential } from '../../api/sharedServices'
import { t } from '../../i18n'
import type { ProviderId } from '../../types/operations'
import { useWriteAction } from '../operations/useWriteAction'

const props = defineProps<{ providerId: ProviderId; providerName: string; disabled: boolean }>()
const emit = defineEmits<{ saved: [maskedHint: string]; unavailable: [reason: string]; cancel: [] }>()

const secret = ref('')
const priority = ref('')
const priorityError = ref(false)
const writer = useWriteAction((reason) => emit('unavailable', reason))

async function save(): Promise<void> {
  const value = secret.value
  const priorityText = priority.value.trim()
  priorityError.value = priorityText !== '' && !/^[1-9]\d*$/.test(priorityText)
  if (value === '' || priorityError.value) return
  // Cleared before the request is awaited, whatever its outcome.
  secret.value = ''
  const credential = await writer.run((signal) =>
    addServiceCredential({ providerId: props.providerId, secret: value, priority: priorityText === '' ? null : Number(priorityText) }, signal),
  )
  if (credential) {
    priority.value = ''
    emit('saved', credential.maskedHint)
  }
}
</script>

<template>
  <form class="mcf" autocomplete="off" @submit.prevent="save">
    <div class="mcf__row">
      <el-input
        v-model="secret"
        class="mcf__secret"
        type="password"
        show-password
        autocomplete="new-password"
        size="small"
        :aria-label="`${providerName} ${t('mcpsvc.form.secret')}`"
        :placeholder="t('mcpsvc.form.secretPlaceholder')"
        :disabled="disabled || writer.busy.value"
      />
      <el-input
        v-model="priority"
        class="mcf__priority"
        size="small"
        inputmode="numeric"
        :aria-label="t('mcpsvc.form.priority')"
        :placeholder="`${t('mcpsvc.form.priority')}：${t('mcpsvc.form.priorityAuto')}`"
        :disabled="disabled || writer.busy.value"
      />
      <div class="mcf__btns">
        <el-button class="mcf__save" size="small" type="primary" native-type="submit" :loading="writer.busy.value" :disabled="disabled || secret === ''">
          {{ t('mcpsvc.form.save') }}
        </el-button>
        <el-button size="small" :disabled="writer.busy.value" @click="emit('cancel')">
          {{ t('common.cancel') }}
        </el-button>
      </div>
    </div>
    <p v-if="priorityError" class="mcf__error" role="alert">{{ t('mcpsvc.form.priorityInvalid') }}</p>
    <p v-if="writer.error.value" class="mcf__error" role="alert">{{ writer.error.value }}</p>
    <p class="od-note">{{ t('mcpsvc.form.failover') }}</p>
    <p class="od-note">{{ t('mcpsvc.form.noValidation') }}</p>
  </form>
</template>

<style scoped>
.mcf {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mcf__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.mcf__secret {
  flex: 1 1 220px;
}

.mcf__priority {
  flex: 0 0 156px;
}

.mcf__btns {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.mcf__error {
  margin: 0;
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

@media (max-width: 639px) {
  .mcf__secret,
  .mcf__priority,
  .mcf__btns {
    flex: 1 1 100%;
    margin-left: 0;
  }
  .mcf__btns :deep(.el-button) {
    flex: 1 1 0;
  }
}
</style>
