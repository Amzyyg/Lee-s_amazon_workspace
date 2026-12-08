<script setup lang="ts">
// Original-column maintenance of ONE row. Edit: GET /rows/{id}, change any original cell, PUT all cells. Add: pick an existing
// import as the template (its columns / styles / mapping), start blank (or from a copy of that import's first row) and POST.
// Nothing is inserted automatically. The date decides the month; the operator must be one of the selected names.
import { computed, ref, shallowRef, watch } from 'vue'
import { fetchSpRowDetail, submitSpRowSnapshot } from '../../api/salesPersonnel'
import { t } from '../../i18n'
import type { SpField, SpImportRef, SpRowDetail, SpRowWriteResult } from '../../types/salesPersonnel'
import { SP_FIELDS } from '../../types/salesPersonnel'
import { cellIndexOf, changedCellCount, columnLetter, describeSpError, validateCells, type SpErrorView, type SpWriter } from './spModel'

const props = defineProps<{
  modelValue: boolean
  mode: 'edit' | 'add'
  /** Edit target. */
  rowId: string | null
  /** Add: the month's imports and the first row of each (templates are existing imports only). */
  imports: SpImportRef[]
  templateRows: Record<string, string>
  defaultImportId: string | null
  selectedOperators: string[]
  write: SpWriter
  blocked: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; saved: [result: SpRowWriteResult, mode: 'edit' | 'add']; reload: [] }>()

const detail = shallowRef<SpRowDetail | null>(null)
const cells = ref<string[]>([])
const original = ref<string[]>([])
const loading = ref(false)
const loadError = shallowRef<SpErrorView | null>(null)
const submitError = shallowRef<SpErrorView | null>(null)
const busy = ref(false)
const templateImportId = ref('')
const prefill = ref(false)
const showIssues = ref(false)
let controller: AbortController | null = null
let ticket = 0

const fieldOf = computed(() => {
  const map = new Map<number, SpField>()
  const d = detail.value
  if (d === null) return map
  for (const field of SP_FIELDS) {
    const index = cellIndexOf(d.mapping, field, d.columns.length)
    if (index !== null) map.set(index, field)
  }
  return map
})
const operatorIndex = computed(() => (detail.value === null ? null : cellIndexOf(detail.value.mapping, 'operatorName', detail.value.columns.length)))
const dateIndex = computed(() => (detail.value === null ? null : cellIndexOf(detail.value.mapping, 'date', detail.value.columns.length)))

/** Operator choices: the selected names, plus (edit only) the row's current text so keeping it stays possible. */
const operatorChoices = computed(() => {
  const names = [...props.selectedOperators]
  const i = operatorIndex.value
  if (props.mode === 'edit' && i !== null) {
    const current = (original.value[i] ?? '').trim()
    if (current !== '' && !names.includes(current)) names.push(current)
  }
  return names
})

const issues = computed(() => {
  const d = detail.value
  if (d === null) return []
  return validateCells({ cells: cells.value, columns: d.columns, mapping: d.mapping, selectedOperators: props.selectedOperators, original: props.mode === 'edit' ? original.value : null })
})
const changed = computed(() => changedCellCount(cells.value, original.value))
const canSubmit = computed(() => detail.value !== null && !busy.value && !loading.value && !props.blocked && (props.mode === 'add' || changed.value > 0))

async function loadDetail(rowId: string | null): Promise<void> {
  controller?.abort()
  detail.value = null
  cells.value = []
  original.value = []
  loadError.value = null
  submitError.value = null
  showIssues.value = false
  if (rowId === null) return
  const mine = (controller = new AbortController())
  const mineTicket = ++ticket
  loading.value = true
  try {
    const result = await fetchSpRowDetail(rowId, mine.signal)
    if (mineTicket !== ticket) return
    detail.value = result
    original.value = [...result.cells]
    cells.value = props.mode === 'add' && !prefill.value ? result.cells.map(() => '') : [...result.cells]
  } catch (caught) {
    if (mineTicket !== ticket) return
    const view = describeSpError(caught)
    if (view.kind !== 'aborted') loadError.value = view
  } finally {
    if (mineTicket === ticket) loading.value = false
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (!open) {
      ticket++
      controller?.abort()
      return
    }
    prefill.value = false
    if (props.mode === 'edit') {
      void loadDetail(props.rowId)
    } else {
      const first = props.defaultImportId ?? props.imports[0]?.importId ?? ''
      templateImportId.value = first
      void loadDetail(props.templateRows[first] ?? null)
    }
  },
  { immediate: true },
)

function onTemplate(importId: string): void {
  templateImportId.value = importId
  void loadDetail(props.templateRows[importId] ?? null)
}

function onPrefill(on: boolean): void {
  prefill.value = on
  if (props.mode === 'add' && detail.value !== null) cells.value = on ? [...detail.value.cells] : detail.value.cells.map(() => '')
}

function setCell(index: number, value: string): void {
  const next = [...cells.value]
  next[index] = value
  cells.value = next
  submitError.value = null
}

async function submit(): Promise<void> {
  const d = detail.value
  if (d === null || !canSubmit.value) return
  showIssues.value = true
  if (issues.value.length > 0) return
  busy.value = true
  submitError.value = null
  const payload = [...cells.value]
  const kind = props.mode
  const templateId = templateImportId.value
  // Bound to the loaded snapshot: the page's latest revision (first callback argument) is deliberately ignored.
  const outcome = await props.write((_latest, signal) => submitSpRowSnapshot({ mode: kind, detail: d, templateImportId: templateId, cells: payload }, signal), { inline: true })
  busy.value = false
  if (outcome.ok) {
    emit('update:modelValue', false)
    emit('saved', outcome.value, props.mode)
  } else submitError.value = outcome.error
}

function close(): void {
  if (!busy.value) emit('update:modelValue', false)
}

const title = computed(() => (props.mode === 'edit' ? t('sp.row.editTitle') : t('sp.row.addTitle')))
</script>

<template>
  <el-drawer :model-value="modelValue" :title="title" size="min(760px, 96vw)" :close-on-click-modal="false" :close-on-press-escape="!busy" @update:model-value="(v: boolean) => (v ? emit('update:modelValue', true) : close())">
    <div class="spr">
      <p class="spr__help">{{ t('sp.row.help') }}</p>

      <div v-if="mode === 'add'" class="spr__template">
        <label class="spr__field spr__template-sel">
          <span class="spr__label">{{ t('sp.row.template') }}</span>
          <el-select size="small" :model-value="templateImportId" :disabled="busy || imports.length === 0" :aria-label="t('sp.row.template')" @update:model-value="(v: string) => onTemplate(v)">
            <el-option v-for="imp in imports" :key="imp.importId" :value="imp.importId" :label="`${imp.fileName} · ${t('sp.rowsCount', { count: imp.rowCount })}`" />
          </el-select>
        </label>
        <el-checkbox :model-value="prefill" :disabled="busy || detail === null" @update:model-value="(v: unknown) => onPrefill(v === true)">{{ t('sp.row.prefill') }}</el-checkbox>
        <p v-if="imports.length === 0" class="spr__warn" role="status">{{ t('sp.row.noTemplate') }}</p>
      </div>

      <p v-if="loading" class="spr__busy" role="status">{{ t('sp.row.loading') }}</p>
      <div v-if="loadError" class="spr__error" role="alert">
        <strong>{{ loadError.title }}</strong>
        <p v-if="loadError.detail">{{ loadError.detail }}</p>
        <el-button size="small" @click="loadDetail(mode === 'edit' ? rowId : (templateRows[templateImportId] ?? null))">{{ t('sp.retry') }}</el-button>
      </div>

      <section v-if="detail" class="spr__panel">
        <header class="spr__panel-head">
          <span class="spr__panel-title">{{ title }}</span>
          <span class="spr__status yfn-num" :class="{ 'is-dirty': mode === 'edit' && changed > 0 }">
            {{ mode === 'edit' ? t('sp.row.editNote', { count: changed }) : t('sp.row.addNote') }}
          </span>
        </header>
        <div class="spr__grid">
          <label v-for="(column, index) in detail.columns" :key="column.index" class="spr__cell" :class="{ 'spr__cell--changed': mode === 'edit' && cells[index] !== original[index] }">
            <span class="spr__label">
              <span class="spr__col">{{ columnLetter(column.index) }}</span>
              <span class="spr__colname">{{ column.name || t('sp.row.unnamedColumn') }}</span>
              <el-tag v-if="fieldOf.get(index)" size="small" effect="plain">{{ t(`sp.field.${fieldOf.get(index)!}`) }}</el-tag>
            </span>
            <el-select v-if="index === operatorIndex" size="small" :model-value="cells[index] ?? ''" filterable :disabled="busy" :aria-label="column.name" :placeholder="t('sp.row.pickOperator')" @update:model-value="(v: string) => setCell(index, v)">
              <el-option v-for="name in operatorChoices" :key="name" :value="name" :label="name" :disabled="!selectedOperators.includes(name)" />
            </el-select>
            <el-input v-else size="small" :model-value="cells[index] ?? ''" :disabled="busy" :aria-label="column.name || columnLetter(column.index)" @update:model-value="(v: string) => setCell(index, v)" />
            <span v-if="index === dateIndex" class="spr__hint">{{ t('sp.row.dateHint') }}</span>
          </label>
        </div>
      </section>
      <ul v-if="detail && showIssues && issues.length > 0" class="spr__issues" role="alert">
        <li v-for="issue in issues" :key="issue">{{ t(`sp.row.issue.${issue}`) }}</li>
      </ul>

      <div v-if="submitError" class="spr__error" role="alert">
        <strong>{{ submitError.title }}</strong>
        <p v-if="submitError.detail">{{ submitError.detail }}</p>
        <p>{{ t('sp.confirm.notApplied') }}</p>
        <el-button v-if="submitError.kind === 'stale' || submitError.outcomeUnknown" size="small" @click="emit('reload')">{{ t('sp.reloadData') }}</el-button>
      </div>
      <p v-if="blocked" class="spr__warn" role="status">{{ t('sp.writesBlocked') }}</p>
    </div>

    <template #footer>
      <el-button size="small" :disabled="busy" @click="close">{{ t('sp.cancel') }}</el-button>
      <el-button size="small" type="primary" :loading="busy" :disabled="!canSubmit" @click="submit">{{ mode === 'edit' ? t('sp.row.saveEdit') : t('sp.row.saveAdd') }}</el-button>
    </template>
  </el-drawer>
</template>

<style scoped>
.spr {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.spr__help {
  margin: 0;
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-secondary);
}

.spr__template {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 8px 14px;
  padding: 8px var(--yfn-bar-px);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-subtle);
}

.spr__template-sel {
  flex: 1 1 260px;
}

.spr__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.spr__panel {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}

.spr__panel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.spr__panel-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.spr__panel-title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.spr__status {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.spr__status.is-dirty {
  padding: 1px 7px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font-weight: var(--yfn-fw-semibold);
}

.spr__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: var(--yfn-panel-pad);
}

.spr__cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  min-width: 0;
}

.spr__cell--changed {
  border-color: var(--yfn-brand-200);
  background: var(--yfn-brand-50);
}

.spr__cell--changed .spr__label {
  color: var(--yfn-brand-700);
}

.spr__label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  overflow-wrap: anywhere;
}

.spr__colname {
  color: var(--yfn-text-primary);
}

.spr__col {
  padding: 0 5px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-family: var(--yfn-font-mono);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-secondary);
}

.spr__hint {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.spr__busy {
  margin: 0;
  color: var(--yfn-info-600);
  font-size: var(--yfn-fs-sm);
}

.spr__warn {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid var(--yfn-warning-border);
  border-left: 3px solid var(--yfn-warning-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
}

.spr__issues {
  margin: 0;
  padding: 6px 10px 6px 22px;
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
}

.spr__error {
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

.spr__error p {
  margin: 0;
}

@media (max-width: 640px) {
  .spr__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
