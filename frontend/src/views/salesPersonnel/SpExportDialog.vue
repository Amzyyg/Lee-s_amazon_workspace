<script setup lang="ts">
// Export of the selected active-group months in the original file format. Read-only on the server; nothing is exported
// automatically after a save. One source import gives an XLSX, several sources a ZIP (the server decides and names it).
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { exportSpMonths } from '../../api/salesPersonnel'
import { t } from '../../i18n'
import type { SpMonth } from '../../types/salesPersonnel'
import { defaultExportMonths, describeSpError, exportFileName, formatBytes, type SpErrorView } from './spModel'

const props = defineProps<{ modelValue: boolean; months: SpMonth[]; selectedMonth: string | null; revision: string | null; blocked: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; 'update:busy': [value: boolean]; failed: [error: SpErrorView]; reload: [] }>()

const chosen = ref<string[]>([])
const busy = ref(false)
const error = shallowRef<SpErrorView | null>(null)
const doneText = ref<string | null>(null)
let controller: AbortController | null = null

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    chosen.value = defaultExportMonths(props.selectedMonth, props.months.map((m) => m.month))
    error.value = null
    doneText.value = null
  },
  { immediate: true },
)

const totalRows = computed(() => props.months.filter((m) => chosen.value.includes(m.month)).reduce((sum, m) => sum + m.rowCount, 0))
const canExport = computed(() => !busy.value && !props.blocked && props.revision !== null && chosen.value.length > 0)

function setBusy(value: boolean): void {
  busy.value = value
  emit('update:busy', value)
}

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

async function run(): Promise<void> {
  if (!canExport.value || props.revision === null) return
  const months = props.months.map((m) => m.month).filter((m) => chosen.value.includes(m))
  controller = new AbortController()
  const mine = controller
  setBusy(true)
  error.value = null
  doneText.value = null
  try {
    const file = await exportSpMonths(months, props.revision, mine.signal)
    const name = exportFileName(file.filename, file.contentType, months)
    saveBlob(file.blob, name)
    doneText.value = t('sp.export.done', { name, size: formatBytes(file.blob.size) })
  } catch (caught) {
    const view = describeSpError(caught)
    if (view.kind !== 'aborted') {
      error.value = view
      emit('failed', view)
    }
  } finally {
    if (controller === mine) controller = null
    setBusy(false)
  }
}

function cancelRun(): void {
  controller?.abort()
}

function close(): void {
  if (!busy.value) emit('update:modelValue', false)
}

onBeforeUnmount(() => {
  controller?.abort()
})
</script>

<template>
  <el-dialog :model-value="modelValue" :title="t('sp.export.title')" width="min(560px, 96vw)" :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy" @update:model-value="(v: boolean) => (v ? emit('update:modelValue', true) : close())">
    <div class="spx">
      <p class="spx__help">{{ t('sp.export.help') }}</p>

      <section class="spx__panel">
        <header class="spx__panel-head">
          <span class="spx__title">{{ t('sp.export.months') }}</span>
          <span v-if="chosen.length > 0" class="spx__stat yfn-num">{{ t('sp.export.summary', { months: chosen.length, rows: totalRows }) }}</span>
        </header>
        <p v-if="months.length === 0" class="yfn-muted spx__empty">{{ t('sp.export.noMonths') }}</p>
        <el-checkbox-group v-else v-model="chosen" class="spx__months" :disabled="busy" :aria-label="t('sp.export.months')">
          <el-checkbox v-for="m in months" :key="m.month" :value="m.month" class="spx__month-row">
            <span class="yfn-num spx__month-label">{{ m.month }}</span>
            <span class="yfn-num spx__month-count">· {{ t('sp.rowsCount', { count: m.rowCount }) }}</span>
          </el-checkbox>
        </el-checkbox-group>
      </section>

      <p v-if="blocked" class="spx__warn" role="status">{{ t('sp.writesBlocked') }}</p>
      <p v-if="busy" class="spx__busy" role="status">{{ t('sp.export.running') }}</p>
      <p v-if="doneText" class="spx__done" role="status">{{ doneText }}</p>
      <div v-if="error" class="spx__error" role="alert">
        <strong>{{ error.title }}</strong>
        <p v-if="error.detail">{{ error.detail }}</p>
        <p>{{ t('sp.export.failedNote') }}</p>
        <el-button v-if="error.kind === 'stale'" size="small" @click="emit('reload')">{{ t('sp.reloadData') }}</el-button>
      </div>
    </div>
    <template #footer>
      <el-button v-if="busy" size="small" @click="cancelRun">{{ t('sp.export.cancelRun') }}</el-button>
      <el-button v-else size="small" @click="close">{{ t('sp.close') }}</el-button>
      <el-button size="small" type="primary" :loading="busy" :disabled="!canExport" @click="run">{{ t('sp.export.run') }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.spx {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.spx__help {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.spx__panel {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}

.spx__panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.spx__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.spx__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.spx__stat {
  padding: 1px 7px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

.spx__empty {
  margin: 0;
  padding: 10px var(--yfn-bar-px);
}

.spx__months {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  max-height: 260px;
  overflow: auto;
}

.spx__month-row {
  margin: 0;
  padding: 6px var(--yfn-bar-px);
  border-bottom: 1px solid var(--yfn-border-subtle);
  height: auto;
}

.spx__month-row:last-child {
  border-bottom: 0;
}

.spx__month-row:hover {
  background: var(--yfn-table-row-hover);
}

.spx__month-label {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.spx__month-count {
  margin-left: 4px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.spx__warn {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid var(--yfn-warning-border);
  border-left: 3px solid var(--yfn-warning-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
}

.spx__busy {
  margin: 0;
  color: var(--yfn-info-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

.spx__done {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid var(--yfn-success-border);
  border-left: 3px solid var(--yfn-success-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-success-50);
  color: var(--yfn-success-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

.spx__error {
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

.spx__error p {
  margin: 0;
}
</style>
