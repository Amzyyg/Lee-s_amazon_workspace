<script setup lang="ts">
// One explicit confirmation step for destructive or bulk writes. It never closes by clicking outside, shows the write
// error inline (the scope stays untouched), and can demand that the user types a phrase (month deletion).
import { computed, ref, watch } from 'vue'
import { t } from '../../i18n'
import type { SpErrorView } from './spModel'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    title: string
    lines: string[]
    confirmLabel: string
    danger?: boolean
    busy?: boolean
    /** When set, the confirm button stays disabled until this exact text is typed. */
    requireText?: string | null
    error?: SpErrorView | null
  }>(),
  { danger: false, busy: false, requireText: null, error: null },
)
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; confirm: []; reload: [] }>()

const typed = ref('')
watch(
  () => props.modelValue,
  (open) => {
    if (open) typed.value = ''
  },
)
const allowed = computed(() => props.requireText === null || typed.value.trim() === props.requireText)

function close(): void {
  if (!props.busy) emit('update:modelValue', false)
}
</script>

<template>
  <el-dialog :model-value="modelValue" :title="title" width="min(520px, 94vw)" :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy" @update:model-value="(v: boolean) => (v ? emit('update:modelValue', true) : close())">
    <div class="spc">
      <div class="spc__box" :class="{ 'is-danger': danger }">
        <ul class="spc__lines">
          <li v-for="(line, index) in lines" :key="index">{{ line }}</li>
        </ul>
      </div>
      <label v-if="requireText !== null" class="spc__type">
        <span class="spc__type-label">{{ t('sp.confirm.typeToConfirm', { text: requireText }) }}</span>
        <el-input v-model="typed" size="small" :disabled="busy" :aria-label="t('sp.confirm.typeToConfirm', { text: requireText })" autocomplete="off" />
      </label>
      <div v-if="error" class="spc__error" role="alert">
        <strong>{{ error.title }}</strong>
        <p v-if="error.detail">{{ error.detail }}</p>
        <p>{{ t('sp.confirm.notApplied') }}</p>
        <el-button v-if="error.kind === 'stale' || error.outcomeUnknown" size="small" @click="emit('reload')">{{ t('sp.reloadData') }}</el-button>
      </div>
    </div>
    <template #footer>
      <el-button size="small" :disabled="busy" @click="close">{{ t('sp.cancel') }}</el-button>
      <el-button size="small" :type="danger ? 'danger' : 'primary'" :loading="busy" :disabled="!allowed || busy" @click="emit('confirm')">{{ confirmLabel }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.spc {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.spc__box {
  padding: 8px 12px;
  border: 1px solid var(--yfn-border);
  border-left: 3px solid var(--yfn-brand-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
}

.spc__box.is-danger {
  border-color: var(--yfn-danger-border);
  border-left-color: var(--yfn-danger-600);
  background: var(--yfn-danger-50);
}

.spc__lines {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding-left: 16px;
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-primary);
}

.spc__type {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
}

.spc__type-label {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.spc__error {
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: flex-start;
  padding: 8px 10px;
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-danger-50);
  font-size: var(--yfn-fs-sm);
}

.spc__error p {
  margin: 0;
}
</style>
