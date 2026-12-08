<script setup lang="ts">
// XLSX import: choose file -> server preview (sheet, header row, column mapping, months, operators, errors) -> explicit
// commit. Any change of file / sheet / header row / mapping invalidates the preview until it is re-run. Existing months need
// an explicit replace or append choice (never automatic); cancel is just closing the dialog. A preview persists nothing.
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { commitSpImport, previewSpImport } from '../../api/salesPersonnel'
import { t } from '../../i18n'
import { SP_FIELDS, type SpField, type SpImportInput, type SpImportResult, type SpMapping, type SpPreview } from '../../types/salesPersonnel'
import {
  columnLetter,
  describeSpError,
  duplicateMappedColumns,
  duplicateMonthsOf,
  fileIssue,
  formatBytes,
  importGate,
  importModeFor,
  isRequiredField,
  type ImportChoice,
  type SpErrorView,
  type SpWriter,
} from './spModel'

const props = defineProps<{ modelValue: boolean; revision: string | null; write: SpWriter; blocked: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; imported: [result: SpImportResult]; reload: [] }>()

const file = shallowRef<File | null>(null)
const fileProblem = ref<string | null>(null)
const draftSheet = ref('')
const draftHeader = ref('')
const draftMapping = shallowRef<SpMapping>({})
const mappingTouched = ref(false)
const preview = shallowRef<SpPreview | null>(null)
const previewStale = ref(true)
const previewing = ref(false)
const previewError = shallowRef<SpErrorView | null>(null)
const choice = ref<ImportChoice>(null)
const committing = ref(false)
const commitError = shallowRef<SpErrorView | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
let previewController: AbortController | null = null
let previewTicket = 0

function resetAll(): void {
  previewTicket++
  previewController?.abort()
  file.value = null
  fileProblem.value = null
  draftSheet.value = ''
  draftHeader.value = ''
  draftMapping.value = {}
  mappingTouched.value = false
  preview.value = null
  previewStale.value = true
  previewing.value = false
  previewError.value = null
  choice.value = null
  committing.value = false
  commitError.value = null
  if (fileInput.value) fileInput.value.value = ''
}
watch(() => props.modelValue, (open) => { if (open) resetAll(); else { previewTicket++; previewController?.abort() } }, { immediate: true })
onBeforeUnmount(() => previewController?.abort())

const gate = computed(() => importGate({ preview: preview.value, previewStale: previewStale.value, revision: props.revision, choice: choice.value }))
const duplicates = computed(() => (preview.value === null ? [] : duplicateMonthsOf(preview.value)))
const sheetChanged = computed(() => preview.value !== null && draftSheet.value !== preview.value.sheetName)
const headerValue = computed(() => (/^\d+$/.test(draftHeader.value.trim()) ? Number(draftHeader.value.trim()) : null))
const headerInvalid = computed(() => draftHeader.value.trim() !== '' && (headerValue.value === null || headerValue.value < 1))
const headerChanged = computed(() => preview.value !== null && headerValue.value !== preview.value.headerRow)
/** Mapping selects list the columns of the LAST preview; they are meaningless once the sheet / header row was changed. */
const columnsOutdated = computed(() => sheetChanged.value || headerChanged.value)
const duplicateColumns = computed(() => duplicateMappedColumns(draftMapping.value))
const missingNow = computed(() => new Set<string>(preview.value?.missingFields ?? []))
const busy = computed(() => previewing.value || committing.value)
const canPreview = computed(() => file.value !== null && fileProblem.value === null && !busy.value && !headerInvalid.value)
const canCommit = computed(() => gate.value === 'ready' && !busy.value && !props.blocked && file.value !== null)
const sampleKeys = ['sourceRow', 'month', 'sequence', 'sku', 'asin', 'parentAsin', 'shop', 'site', 'operatorName', 'operatorGroup'] as const

function invalidate(): void {
  previewStale.value = true
  choice.value = null
  commitError.value = null
}

async function runPreview(initial: boolean): Promise<void> {
  const chosen = file.value
  if (chosen === null || !canPreview.value) return
  previewController?.abort()
  const mine = (previewController = new AbortController())
  const ticket = ++previewTicket
  previewing.value = true
  previewError.value = null
  const input: SpImportInput = { file: chosen }
  if (!initial) {
    if (draftSheet.value !== '') input.sheetName = draftSheet.value
    if (headerValue.value !== null) input.headerRow = headerValue.value
    // A hand-edited mapping is sent as is; otherwise the server detects the columns again for the sheet / header row.
    if (mappingTouched.value) input.mapping = draftMapping.value
  }
  try {
    const result = await previewSpImport(input, mine.signal)
    if (ticket !== previewTicket) return
    preview.value = result
    draftSheet.value = result.sheetName
    draftHeader.value = String(result.headerRow)
    draftMapping.value = { ...result.mapping }
    mappingTouched.value = false
    previewStale.value = false
    choice.value = null
  } catch (caught) {
    if (ticket !== previewTicket) return
    const view = describeSpError(caught)
    if (view.kind !== 'aborted') previewError.value = view
  } finally {
    if (ticket === previewTicket) previewing.value = false
  }
}

function onFile(event: Event): void {
  const input = event.target as HTMLInputElement
  const chosen = input.files?.[0] ?? null
  previewTicket++
  previewController?.abort()
  preview.value = null
  draftSheet.value = ''
  draftHeader.value = ''
  draftMapping.value = {}
  mappingTouched.value = false
  previewError.value = null
  previewing.value = false
  invalidate()
  file.value = chosen
  fileProblem.value = null
  if (chosen === null) return
  const issue = fileIssue(chosen)
  if (issue !== null) {
    fileProblem.value = t(`sp.import.fileIssue.${issue}`)
    return
  }
  void runPreview(true)
}

function onSheet(value: string): void {
  draftSheet.value = value
  mappingTouched.value = false
  invalidate()
}

function onHeader(value: string): void {
  draftHeader.value = value
  mappingTouched.value = false
  invalidate()
}

function repreview(): void {
  commitError.value = null
  void runPreview(false)
}

function onMap(field: SpField, value: unknown): void {
  const next: SpMapping = { ...draftMapping.value }
  if (typeof value === 'number') next[field] = value
  else delete next[field]
  draftMapping.value = next
  mappingTouched.value = true
  invalidate()
}

async function commit(): Promise<void> {
  const chosen = file.value
  const current = preview.value
  if (chosen === null || current === null || !canCommit.value) return
  committing.value = true
  commitError.value = null
  const mode = importModeFor(current, choice.value)
  const input: SpImportInput = { file: chosen, sheetName: current.sheetName, headerRow: current.headerRow, mapping: current.mapping }
  const outcome = await props.write((revision, signal) => commitSpImport(input, { revision, mode }, signal), { inline: true })
  committing.value = false
  if (outcome.ok) {
    emit('update:modelValue', false)
    emit('imported', outcome.value)
    return
  }
  commitError.value = outcome.error
  // Whatever happened, the preview no longer describes the stored data: it must be re-run before another attempt.
  previewStale.value = true
  choice.value = null
  // A duplicate-month 409 only means the picture changed: refresh the (read-only) preview so the explicit choice shows.
  if (outcome.error.kind === 'duplicateMonths') await runPreview(false)
}

function close(): void {
  if (!committing.value) emit('update:modelValue', false)
}

function columnLabel(column: { index: number; name: string }): string {
  return `${columnLetter(column.index)} · ${column.name === '' ? t('sp.import.blankHeader') : column.name}`
}

function chooseFile(): void {
  fileInput.value?.click()
}
</script>

<template>
  <el-dialog :model-value="modelValue" :title="t('sp.import.title')" width="min(1040px, 96vw)" top="4vh" :close-on-click-modal="false" :close-on-press-escape="!committing" :show-close="!committing" @update:model-value="(v: boolean) => (v ? emit('update:modelValue', true) : close())">
    <div class="spi">
      <p class="spi__help">{{ t('sp.import.help') }}</p>

      <section class="spi__file-bar" :aria-label="t('sp.import.file')">
        <div class="spi__file-left">
          <input ref="fileInput" class="spi__file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" :disabled="busy" :aria-label="t('sp.import.file')" @change="onFile" />
          <el-button size="small" type="primary" plain :disabled="busy" @click="chooseFile">{{ file ? t('sp.import.changeFile') : t('sp.import.chooseFile') }}</el-button>
          <span v-if="file" class="spi__filename yfn-mono">{{ file.name }} · {{ formatBytes(file.size) }}</span>
          <span v-else class="yfn-muted spi__limits">{{ t('sp.import.limits') }}</span>
        </div>
        <span v-if="previewing" class="spi__busy" role="status">{{ t('sp.import.previewing') }}</span>
      </section>
      <p v-if="fileProblem" class="spi__bad" role="alert">{{ fileProblem }}</p>
      <div v-if="previewError" class="spi__error" role="alert">
        <strong>{{ previewError.title }}</strong>
        <p v-if="previewError.detail">{{ previewError.detail }}</p>
        <p>{{ t('sp.import.previewFailedNote') }}</p>
      </div>

      <template v-if="preview">
        <p v-if="previewStale" class="spi__warn" role="status">{{ t('sp.import.previewStale') }}</p>

        <section class="spi__panel" :aria-label="t('sp.import.parameters')">
          <header class="spi__panel-head">
            <h3 class="spi__h">{{ t('sp.import.parameters') }}</h3>
          </header>
          <div class="spi__panel-body spi__params">
            <label class="spi__field">
              <span class="spi__label">{{ t('sp.import.sheet') }}</span>
              <el-select size="small" :model-value="draftSheet" :disabled="busy" :aria-label="t('sp.import.sheet')" @update:model-value="(v: string) => onSheet(v)">
                <el-option v-for="s in preview.sheets" :key="s" :value="s" :label="s" />
              </el-select>
            </label>
            <label class="spi__field spi__field--narrow">
              <span class="spi__label">{{ t('sp.import.headerRow') }}</span>
              <el-input size="small" :model-value="draftHeader" :disabled="busy" inputmode="numeric" :aria-label="t('sp.import.headerRow')" @update:model-value="(v: string) => onHeader(v)" />
            </label>
            <el-button size="small" type="primary" plain :loading="previewing" :disabled="!canPreview" @click="repreview">{{ t('sp.import.repreview') }}</el-button>
          </div>
          <p v-if="headerInvalid" class="spi__bad spi__inline-bad" role="alert">{{ t('sp.import.headerInvalid') }}</p>
        </section>

        <section class="spi__panel" :aria-label="t('sp.import.mapping')">
          <header class="spi__panel-head">
            <h3 class="spi__h">{{ t('sp.import.mapping') }}</h3>
            <span class="spi__sub">{{ t('sp.import.mappingHelp') }}</span>
          </header>
          <div class="spi__panel-body">
            <p v-if="columnsOutdated" class="spi__warn" role="status">{{ t('sp.import.columnsOutdated') }}</p>
            <div class="spi__map">
              <label v-for="field in SP_FIELDS" :key="field" class="spi__map-row" :class="{ 'spi__field--bad': isRequiredField(field) && draftMapping[field] === undefined }">
                <span class="spi__label">
                  {{ t(`sp.field.${field}`) }}
                  <span v-if="isRequiredField(field)" class="spi__req" :title="t('sp.import.required')">*</span>
                  <span v-else class="spi__opt">({{ t('sp.import.optional') }})</span>
                  <el-tag v-if="missingNow.has(field) && draftMapping[field] === undefined" size="small" type="danger" effect="plain">{{ t('sp.import.notFound') }}</el-tag>
                </span>
                <el-select size="small" :model-value="draftMapping[field] ?? null" clearable filterable :disabled="busy || columnsOutdated" :placeholder="t('sp.import.notMapped')" :aria-label="t(`sp.field.${field}`)" @update:model-value="(v: unknown) => onMap(field, v)">
                  <el-option v-for="c in preview.columns" :key="c.index" :value="c.index" :label="columnLabel(c)" />
                </el-select>
              </label>
            </div>
            <p v-if="duplicateColumns.length > 0" class="spi__warn" role="status">{{ t('sp.import.duplicateColumns', { columns: duplicateColumns.map(columnLetter).join(', ') }) }}</p>
          </div>
        </section>

        <section class="spi__panel" :class="{ 'spi__outdated': previewStale }" :aria-label="t('sp.import.previewResult')">
          <header class="spi__panel-head">
            <h3 class="spi__h">{{ t('sp.import.previewResult') }}</h3>
          </header>
          <dl class="spi__stats">
            <div class="spi__stat-cell"><dt>{{ t('sp.import.targetGroup') }}</dt><dd>{{ preview.targetGroup }}</dd></div>
            <div class="spi__stat-cell"><dt>{{ t('sp.import.totalRows') }}</dt><dd class="yfn-num">{{ preview.totalRows }}</dd></div>
            <div class="spi__stat-cell"><dt>{{ t('sp.import.retainedRows') }}</dt><dd class="yfn-num spi__good">{{ preview.retainedRows }}</dd></div>
            <div class="spi__stat-cell"><dt>{{ t('sp.import.filteredRows') }}</dt><dd class="yfn-num">{{ preview.filteredRows }}</dd></div>
          </dl>

          <div class="spi__panel-body spi__stack">
            <div v-if="preview.errors.length > 0" class="spi__error" role="alert">
              <strong>{{ t('sp.import.errorsTitle', { count: preview.errors.length }) }}</strong>
              <ul>
                <li v-for="(e, index) in preview.errors" :key="index">{{ e }}</li>
              </ul>
              <p>{{ t('sp.import.errorsBlock') }}</p>
            </div>
            <p v-if="preview.missingFields.length > 0" class="spi__bad" role="alert">{{ t('sp.import.missingFields', { fields: preview.missingFields.join(', ') }) }}</p>

            <div class="spi__split">
              <div class="spi__subcard">
                <table v-if="preview.months.length > 0" class="spi__table">
                  <caption>{{ t('sp.import.monthsTitle') }}</caption>
                  <thead>
                    <tr><th scope="col">{{ t('sp.month') }}</th><th scope="col">{{ t('sp.import.incoming') }}</th><th scope="col">{{ t('sp.import.existing') }}</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="m in preview.months" :key="m.month" :class="{ 'spi__dup': m.existingRows > 0 }">
                      <th scope="row" class="yfn-num">{{ m.month }}</th>
                      <td class="yfn-num">{{ m.incomingRows }}</td>
                      <td class="yfn-num">{{ m.existingRows }}<span v-if="m.existingRows > 0" class="spi__dup-tag"> · {{ t('sp.import.exists') }}</span></td>
                    </tr>
                  </tbody>
                </table>
                <p v-else class="yfn-muted">{{ t('sp.import.noMonths') }}</p>
              </div>

              <div class="spi__subcard spi__ops">
                <div>
                  <h4 class="spi__h4">{{ t('sp.import.discovered', { count: preview.discoveredOperators.length }) }}</h4>
                  <p v-if="preview.discoveredOperators.length === 0" class="yfn-muted">{{ t('sp.import.noOperators') }}</p>
                  <ul v-else class="spi__chips">
                    <li v-for="name in preview.discoveredOperators" :key="name">
                      {{ name }}<el-tag v-if="preview.newOperators.includes(name)" size="small" type="warning" effect="plain">{{ t('sp.settings.newTag') }}</el-tag>
                    </li>
                  </ul>
                </div>
                <p v-if="preview.newOperators.length > 0" class="spi__note">{{ t('sp.import.newOperatorsNote', { count: preview.newOperators.length }) }}</p>
              </div>
            </div>

            <div v-if="preview.sampleRows.length > 0" class="spi__scroll">
              <table class="spi__table spi__table--sample">
                <caption>{{ t('sp.import.sample') }}</caption>
                <thead>
                  <tr><th v-for="key in sampleKeys" :key="key" scope="col">{{ key === 'sourceRow' ? t('sp.col.sourceRow') : key === 'month' ? t('sp.month') : t(`sp.field.${key}`) }}</th></tr>
                </thead>
                <tbody>
                  <tr v-for="row in preview.sampleRows" :key="row.sourceRow">
                    <td v-for="key in sampleKeys" :key="key">{{ row[key] }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section v-if="duplicates.length > 0 && !previewStale" class="spi__dupbox" :aria-label="t('sp.import.duplicateTitle')">
          <h3 class="spi__h">{{ t('sp.import.duplicateTitle') }}</h3>
          <p>{{ t('sp.import.duplicateIntro', { months: duplicates.map((d) => d.month).join(', ') }) }}</p>
          <el-radio-group v-model="choice" class="spi__choices" :disabled="busy" :aria-label="t('sp.import.duplicateTitle')">
            <el-radio value="replace">
              <strong>{{ t('sp.import.replace') }}</strong>
              <span class="spi__choice-help">{{ t('sp.import.replaceHelp', { group: preview.targetGroup }) }}</span>
            </el-radio>
            <el-radio value="append">
              <strong>{{ t('sp.import.append') }}</strong>
              <span class="spi__choice-help">{{ t('sp.import.appendHelp') }}</span>
            </el-radio>
          </el-radio-group>
          <p class="spi__choice-help spi__cancel-note">{{ t('sp.import.cancelHelp') }}</p>
        </section>
      </template>

      <div v-if="commitError" class="spi__error" role="alert">
        <strong>{{ commitError.title }}</strong>
        <p v-if="commitError.kind === 'duplicateMonths' && commitError.months.length > 0">{{ t('sp.import.duplicateMonthsNow', { months: commitError.months.join(', ') }) }}</p>
        <p v-if="commitError.detail">{{ commitError.detail }}</p>
        <p>{{ commitError.outcomeUnknown ? t('sp.import.unknownNote') : t('sp.import.notImported') }}</p>
        <el-button v-if="commitError.kind === 'stale' || commitError.outcomeUnknown" size="small" @click="emit('reload')">{{ t('sp.reloadData') }}</el-button>
      </div>
      <p v-if="blocked" class="spi__warn" role="status">{{ t('sp.writesBlocked') }}</p>
    </div>

    <template #footer>
      <div class="spi__footer">
        <span class="spi__gate" role="status">{{ gate === 'ready' ? '' : t(`sp.import.gate.${gate}`) }}</span>
        <div class="spi__footer-btns">
          <el-button size="small" :disabled="committing" @click="close">{{ t('sp.import.cancel') }}</el-button>
          <el-button size="small" type="primary" :loading="committing" :disabled="!canCommit" @click="commit">
            {{ choice === 'replace' && duplicates.length > 0 ? t('sp.import.commitReplace') : choice === 'append' && duplicates.length > 0 ? t('sp.import.commitAppend') : t('sp.import.commit') }}
          </el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.spi {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.spi__help {
  margin: 0;
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-secondary);
}

.spi__file-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 8px var(--yfn-bar-px);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-subtle);
}

.spi__file-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  min-width: 0;
}

.spi__file {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}

.spi__filename {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.spi__limits {
  font-size: var(--yfn-fs-xs);
}

.spi__panel {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}

.spi__panel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.spi__panel-body {
  padding: var(--yfn-panel-pad);
}

.spi__stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.spi__h {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.spi__h::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.spi__sub {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.spi__h4 {
  margin: 0 0 6px;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-secondary);
}

.spi__params {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 10px 12px;
}

.spi__inline-bad {
  padding: 0 var(--yfn-bar-px) 8px;
}

.spi__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 210px;
}

.spi__field--narrow {
  min-width: 112px;
  max-width: 132px;
}

.spi__label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.spi__opt {
  font-weight: var(--yfn-fw-regular);
  color: var(--yfn-text-muted);
}

.spi__req {
  color: var(--yfn-danger-600);
}

.spi__map {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 290px), 1fr));
  gap: 6px 12px;
}

.spi__map-row {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  min-width: 0;
}

.spi__field--bad {
  border-color: var(--yfn-danger-border);
  background: var(--yfn-danger-50);
}

.spi__field--bad .spi__label {
  color: var(--yfn-danger-600);
}

.spi__stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin: 0;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.spi__stat-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px var(--yfn-bar-px);
  border-right: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-subtle);
}

.spi__stat-cell:last-child {
  border-right: 0;
}

.spi__stats dt {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.spi__stats dd {
  margin: 0;
  font-size: var(--yfn-fs-lg);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  font-variant-numeric: tabular-nums;
}

.spi__good {
  color: var(--yfn-brand-600) !important;
}

.spi__outdated {
  opacity: 0.56;
}

.spi__split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
}

.spi__subcard {
  padding: 8px 10px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  min-width: 0;
}

.spi__table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: var(--yfn-fs-xs);
}

.spi__table caption {
  padding-bottom: 6px;
  text-align: left;
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-secondary);
}

.spi__table th,
.spi__table td {
  padding: 4px 8px;
  border-bottom: 1px solid var(--yfn-table-border);
  border-right: 1px solid var(--yfn-table-cell-divider);
  text-align: left;
  white-space: nowrap;
  background: var(--yfn-surface-panel);
  font-variant-numeric: tabular-nums;
}

.spi__table th:last-child,
.spi__table td:last-child {
  border-right: 0;
}

.spi__table thead th {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--yfn-table-head-bg);
  border-bottom: 1px solid var(--yfn-table-head-border);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-table-head-fg);
}

.spi__dup th,
.spi__dup td {
  background: var(--yfn-warning-50);
}

.spi__dup-tag {
  color: var(--yfn-warning-600);
  font-weight: var(--yfn-fw-semibold);
}

.spi__scroll {
  max-width: 100%;
  max-height: 220px;
  overflow: auto;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
}

.spi__ops {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
}

.spi__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.spi__chips li {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
}

.spi__note {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-warning-600);
}

.spi__dupbox {
  padding: 10px var(--yfn-bar-px);
  border: 1px solid var(--yfn-warning-border);
  border-left: 3px solid var(--yfn-warning-600);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-warning-50);
}

.spi__dupbox p {
  margin: 4px 0;
  font-size: var(--yfn-fs-sm);
}

.spi__choices {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  margin: 8px 0;
}

.spi__choice-help {
  margin-left: 6px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.spi__cancel-note {
  margin-left: 0;
}

.spi__warn {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid var(--yfn-warning-border);
  border-left: 3px solid var(--yfn-warning-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
}

.spi__bad {
  margin: 0;
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

.spi__busy {
  padding: 1px 7px;
  border: 1px solid var(--yfn-info-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-info-50);
  color: var(--yfn-info-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

.spi__error {
  padding: 8px 10px;
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-danger-50);
  font-size: var(--yfn-fs-sm);
}

.spi__error p,
.spi__error ul {
  margin: 4px 0 0;
}

.spi__error ul {
  padding-left: 16px;
}

.spi__footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
}

.spi__footer-btns {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.spi__gate {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

@media (max-width: 760px) {
  .spi__stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .spi__split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
