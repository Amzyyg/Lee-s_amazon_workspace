<script setup lang="ts">
// Quarterly Target Entry Sheet (季度目标录入): Excel-style sticky matrix in 万 (10k CNY),
// previous-quarter actual reference, multi-cell TSV paste, live BigInt totals, + 新增人员, and atomic save.
import { computed, nextTick, onScopeDispose, ref, shallowRef, watch, type ComponentPublicInstance } from 'vue'
import { toApiError, type ApiError } from '../../api/http'
import { fetchPgQuarterSheet, savePgQuarterSheet } from '../../api/performanceGoals'
import DataState from '../../components/state/DataState.vue'
import type { RequestPhase } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { PgConflictInfo, PgContext, PgQuarter, PgQuarterSheet, PgTargetState } from '../../types/performanceGoals'
import {
  formatMoneyExact,
  formatPercent,
  formatWanSmart,
  groupDigits,
  isNegativeDecimal,
  parseWanTargetInput,
  yuanTargetToWanInput,
} from './pgDecimal'
import { confirmDiscard } from './pgGuard'
import {
  MAX_NOTE_LENGTH,
  MAX_OPERATOR_NAME_LENGTH,
  QUARTERS,
  applySheetPaste,
  buildQuarterSheetSaveBody,
  computeSheetRowSummary,
  computeSheetTeamSummary,
  createNewOperatorDraft,
  createSheetDrafts,
  defaultSheetQuarter,
  describePgError,
  extractPgConflict,
  formatSignedPercent,
  monthsOfQuarter,
  stepQuarter,
  validateNewOperatorName,
  yearOptions,
  type EvaluatedSheetCell,
  type SheetField,
  type SheetRowDraft,
} from './pgModel'

const props = defineProps<{ context: PgContext }>()
const emit = defineEmits<{
  saved: []
  dirty: [value: boolean]
  saving: [value: boolean]
}>()

const initial = defaultSheetQuarter(props.context)
const year = ref<number>(initial.year)
const quarter = ref<PgQuarter>(initial.quarter)

const phase = ref<RequestPhase>('idle')
const loadError = shallowRef<ApiError | null>(null)
const sheet = shallowRef<PgQuarterSheet | null>(null)
const draftRows = ref<SheetRowDraft[]>([])
const note = ref('')

const saving = ref(false)
const saveError = ref('')
const conflictInfo = shallowRef<PgConflictInfo | null>(null)
const savedBanner = ref('')
const saveWarnings = shallowRef<string[]>([])
const pasteOverflowMsg = ref('')

const addingOp = ref(false)
const newOpInput = ref('')
const newOpError = ref('')
const addOpInputEl = ref<{ focus?: () => void } | null>(null)

const cellRefs = new Map<string, HTMLInputElement>()
function setCellRef(rowIdx: number, colIdx: number, el: Element | ComponentPublicInstance | null): void {
  const key = `${rowIdx}:${colIdx}`
  if (el instanceof HTMLInputElement) cellRefs.set(key, el)
  else cellRefs.delete(key)
}
function focusCell(rowIdx: number, colIdx: number): void {
  const input = cellRefs.get(`${rowIdx}:${colIdx}`)
  if (input) {
    input.focus()
    input.select()
  }
}

let loadController: AbortController | null = null
let saveController: AbortController | null = null
let loadSeq = 0

function abortAll(): void {
  loadController?.abort()
  loadController = null
  saveController?.abort()
  saveController = null
  loadSeq += 1
}
onScopeDispose(abortAll)

const years = computed(() => yearOptions(props.context, year.value))
const months = computed<readonly number[]>(() => sheet.value?.months ?? monthsOfQuarter(quarter.value))
const rowSummaries = computed(() => draftRows.value.map(computeSheetRowSummary))
const teamSummary = computed(() => computeSheetTeamSummary(draftRows.value, months.value))

const combinedWarnings = computed(() => {
  const base = sheet.value?.warnings ?? []
  const extra = saveWarnings.value.filter((w) => !base.includes(w))
  return [...base, ...extra]
})

watch(
  () => teamSummary.value.dirtyRows > 0,
  (isDirty) => emit('dirty', isDirty),
  { immediate: true },
)

watch(
  saving,
  (isSaving) => emit('saving', isSaving),
  { immediate: true },
)

const prevQuarterTarget = computed(() =>
  stepQuarter(year.value, quarter.value, -1, props.context.minYear, props.context.maxYear),
)
const nextQuarterTarget = computed(() =>
  stepQuarter(year.value, quarter.value, 1, props.context.minYear, props.context.maxYear),
)

async function loadSheet(preserveSaveFeedback = false): Promise<void> {
  loadController?.abort()
  const current = new AbortController()
  loadController = current
  const ticket = ++loadSeq

  phase.value = 'loading'
  loadError.value = null
  if (!preserveSaveFeedback) {
    savedBanner.value = ''
    saveWarnings.value = []
  }
  saveError.value = ''
  conflictInfo.value = null
  pasteOverflowMsg.value = ''
  addingOp.value = false
  newOpInput.value = ''
  newOpError.value = ''

  try {
    const res = await fetchPgQuarterSheet({ year: year.value, quarter: quarter.value }, current.signal)
    if (ticket !== loadSeq) return
    sheet.value = res
    draftRows.value = createSheetDrafts(res)
    note.value = ''
    phase.value = 'success'
  } catch (caught) {
    if (ticket !== loadSeq) return
    const apiErr = toApiError(caught)
    if (apiErr.kind === 'aborted') return
    sheet.value = null
    draftRows.value = []
    loadError.value = apiErr
    phase.value = 'error'
  } finally {
    if (ticket === loadSeq) loadController = null
  }
}

void loadSheet(false)

async function switchQuarter(nextYear: number, nextQuarter: PgQuarter): Promise<void> {
  if (saving.value) return
  if (nextYear === year.value && nextQuarter === quarter.value) return
  if (nextYear < props.context.minYear || nextYear > props.context.maxYear) return
  if (teamSummary.value.dirtyRows > 0 && !(await confirmDiscard())) return
  if (saving.value) return
  year.value = nextYear
  quarter.value = nextQuarter
  await loadSheet(false)
}

function onStepQuarter(delta: -1 | 1): void {
  const target = delta < 0 ? prevQuarterTarget.value : nextQuarterTarget.value
  if (!target) return
  void switchQuarter(target.year, target.quarter)
}

function onSelectYear(val: unknown): void {
  const num = Number(val)
  if (!Number.isInteger(num)) return
  void switchQuarter(num, quarter.value)
}

function onSelectQuarter(val: unknown): void {
  if (val !== 1 && val !== 2 && val !== 3 && val !== 4) return
  void switchQuarter(year.value, val)
}

async function resetDrafts(): Promise<void> {
  if (saving.value || !sheet.value) return
  if (teamSummary.value.dirtyRows > 0 && !(await confirmDiscard())) return
  draftRows.value = createSheetDrafts(sheet.value)
  note.value = ''
  saveError.value = ''
  conflictInfo.value = null
  savedBanner.value = ''
  saveWarnings.value = []
  pasteOverflowMsg.value = ''
}

async function reloadAfterConflict(): Promise<void> {
  if (saving.value) return
  await loadSheet(false)
}

async function saveSheet(): Promise<void> {
  if (saving.value || !teamSummary.value.canSave || !sheet.value) return
  saveError.value = ''
  conflictInfo.value = null
  savedBanner.value = ''
  pasteOverflowMsg.value = ''

  let body
  try {
    body = buildQuarterSheetSaveBody(draftRows.value, note.value)
  } catch (err) {
    saveError.value = err instanceof Error ? err.message : t('pg.err.generic')
    return
  }

  saveController?.abort()
  const current = new AbortController()
  saveController = current
  saving.value = true

  try {
    const resp = await savePgQuarterSheet(year.value, quarter.value, body, current.signal)
    saveWarnings.value = resp.warnings
    savedBanner.value = t('pg.sheet.savedBanner', {
      operators: resp.savedOperators,
      months: resp.savedMonths,
    })
    emit('saved')
    await loadSheet(true)
  } catch (caught) {
    const apiErr = toApiError(caught)
    if (apiErr.kind === 'aborted') return
    const conflict = extractPgConflict(apiErr)
    if (conflict) {
      conflictInfo.value = conflict
    } else {
      saveError.value = describePgError(apiErr)
    }
  } finally {
    if (saveController === current) saveController = null
    saving.value = false
  }
}

function onPanelKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (teamSummary.value.canSave && !saving.value) {
      void saveSheet()
    }
  }
}

function onCellInput(rowIdx: number, monthIdx: number, field: SheetField, event: Event): void {
  const row = draftRows.value[rowIdx]
  const cell = row?.cells[monthIdx]
  if (!cell) return
  const val = (event.target as HTMLInputElement).value
  if (field === 'sales') cell.salesInput = val
  else cell.profitInput = val
  savedBanner.value = ''
}

function onCellBlur(rowIdx: number, monthIdx: number, field: SheetField): void {
  const row = draftRows.value[rowIdx]
  const cell = row?.cells[monthIdx]
  if (!cell) return
  const raw = field === 'sales' ? cell.salesInput : cell.profitInput
  const parsed = parseWanTargetInput(raw)
  if (parsed.valid) {
    if (field === 'sales') cell.salesInput = parsed.normalized
    else cell.profitInput = parsed.normalized
  }
}

function onCellKeydown(event: KeyboardEvent, rowIdx: number, monthIdx: number, field: SheetField): void {
  const colIdx = monthIdx * 2 + (field === 'sales' ? 0 : 1)
  if (event.key === 'Enter' || event.key === 'ArrowDown') {
    event.preventDefault()
    if (rowIdx + 1 < draftRows.value.length) focusCell(rowIdx + 1, colIdx)
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    if (rowIdx > 0) focusCell(rowIdx - 1, colIdx)
    return
  }
  if (event.key === 'Escape') {
    const cell = draftRows.value[rowIdx]?.cells[monthIdx]
    if (!cell) return
    if (field === 'sales') cell.salesInput = yuanTargetToWanInput(cell.baseSales)
    else cell.profitInput = yuanTargetToWanInput(cell.baseProfit)
  }
}

function onCellPaste(event: ClipboardEvent, rowIdx: number, monthIdx: number, field: SheetField): void {
  const text = event.clipboardData?.getData('text/plain') ?? ''
  if (text === '') return
  const colIdx = monthIdx * 2 + (field === 'sales' ? 0 : 1)
  const result = applySheetPaste(draftRows.value, months.value, rowIdx, colIdx, text)
  savedBanner.value = ''
  if (result.overflowRows > 0 || result.overflowCols > 0) {
    pasteOverflowMsg.value = t('pg.sheet.pasteOverflow', {
      rows: result.overflowRows,
      cols: result.overflowCols,
    })
  } else {
    pasteOverflowMsg.value = ''
  }
}

function openAddOperator(): void {
  if (saving.value || !sheet.value) return
  addingOp.value = true
  newOpInput.value = ''
  newOpError.value = ''
  void nextTick(() => addOpInputEl.value?.focus?.())
}

function cancelAddOperator(): void {
  addingOp.value = false
  newOpInput.value = ''
  newOpError.value = ''
}

function confirmAddOperator(): void {
  if (saving.value || !sheet.value) return
  const existing = draftRows.value.map((r) => r.operator)
  const res = validateNewOperatorName(newOpInput.value, existing)
  if (!res.ok) {
    newOpError.value =
      res.reason === 'duplicate'
        ? t('pg.sheet.opErr.duplicate', { name: res.normalized })
        : t(`pg.sheet.opErr.${res.reason}`)
    return
  }
  draftRows.value.push(createNewOperatorDraft(res.operator, sheet.value))
  addingOp.value = false
  newOpInput.value = ''
  newOpError.value = ''
  savedBanner.value = ''
  const newIdx = draftRows.value.length - 1
  void nextTick(() => focusCell(newIdx, 0))
}

function removeNewRow(rowIdx: number): void {
  if (saving.value) return
  const row = draftRows.value[rowIdx]
  if (!row || !row.isNew) return
  draftRows.value.splice(rowIdx, 1)
}

function exactTip(yuan: string | null): string | undefined {
  return formatMoneyExact(yuan) || undefined
}

function cellClasses(ev: EvaluatedSheetCell, field: SheetField): Record<string, boolean> {
  const parsed = field === 'sales' ? ev.sales : ev.profit
  const dirty = field === 'sales' ? ev.salesDirty : ev.profitDirty
  return {
    'is-blank': parsed.empty && !ev.conflicted,
    'is-dirty': dirty && parsed.valid,
    'is-suspect': parsed.suspectYuan,
    'is-conflict': ev.conflicted && !dirty,
    'is-invalid': !parsed.valid,
  }
}

function cellTitle(ev: EvaluatedSheetCell, field: SheetField): string | undefined {
  const parsed = field === 'sales' ? ev.sales : ev.profit
  const dirty = field === 'sales' ? ev.salesDirty : ev.profitDirty
  if (!parsed.valid) return t('pg.sheet.invalidCellHint')
  if (ev.conflicted && !dirty) return t('pg.sheet.conflictCellHint')
  if (parsed.yuan === null) return undefined
  const exact = formatMoneyExact(parsed.yuan)
  return parsed.suspectYuan ? `${exact} · ${t('pg.sheet.suspectBanner')}` : exact
}

function sumText(sum: string | null, state: PgTargetState): string {
  if (state === 'conflict' && sum === null) return t('pg.dash.targetState.conflict')
  if (sum === null) return '—'
  return formatWanSmart(sum)
}

function prevValText(actual: string | null, known: string | null): string {
  if (actual !== null) return formatWanSmart(actual)
  if (known !== null) return `~${formatWanSmart(known)}`
  return '—'
}
</script>

<template>
  <div class="pg-panel" @keydown="onPanelKeydown">
    <div class="pg-bar">
      <div class="pg-bar__left">
        <div class="pg-stepper">
          <button
            type="button"
            class="pg-step-btn"
            :disabled="saving || !prevQuarterTarget"
            :aria-label="t('pg.sheet.prevQuarter')"
            :title="t('pg.sheet.prevQuarter')"
            @click="onStepQuarter(-1)"
          >
            ‹
          </button>
          <span class="pg-step-label">{{ year }} Q{{ quarter }}</span>
          <button
            type="button"
            class="pg-step-btn"
            :disabled="saving || !nextQuarterTarget"
            :aria-label="t('pg.sheet.nextQuarter')"
            :title="t('pg.sheet.nextQuarter')"
            @click="onStepQuarter(1)"
          >
            ›
          </button>
        </div>

        <el-select
          :model-value="year"
          :disabled="saving"
          class="pg-select-yr"
          :aria-label="t('pg.year')"
          @update:model-value="onSelectYear"
        >
          <el-option v-for="y in years" :key="y" :value="y" :label="String(y)" />
        </el-select>

        <el-select
          :model-value="quarter"
          :disabled="saving"
          class="pg-select-sub"
          :aria-label="t('pg.quarter')"
          @update:model-value="onSelectQuarter"
        >
          <el-option v-for="q in QUARTERS" :key="q" :value="q" :label="`Q${q}`" />
        </el-select>

        <span v-if="teamSummary.dirtyRows === 0" class="pg-chip pg-chip--ok">{{ t('pg.sheet.savedClean') }}</span>
        <span v-else class="pg-chip pg-chip--brand">
          {{ t('pg.sheet.dirtyChip', { rows: teamSummary.dirtyRows, cells: teamSummary.dirtyCells }) }}
        </span>

        <span v-if="teamSummary.invalidCells > 0" class="pg-chip pg-chip--danger">
          {{ t('pg.sheet.invalidChip', { count: teamSummary.invalidCells }) }}
        </span>
        <span v-if="teamSummary.conflictCells > 0" class="pg-chip pg-chip--warn">
          {{ t('pg.sheet.conflictChip', { count: teamSummary.conflictCells }) }}
        </span>
      </div>

      <div class="pg-bar__right">
        <el-popover
          v-if="combinedWarnings.length > 0"
          placement="bottom-end"
          :width="360"
          trigger="click"
        >
          <template #reference>
            <button type="button" class="pg-chip pg-chip--warn pg-chip--btn">
              {{ t('pg.dash.warningsPill', { count: combinedWarnings.length }) }}
            </button>
          </template>
          <ul class="pg-warn-list">
            <li v-for="(w, idx) in combinedWarnings" :key="idx">{{ w }}</li>
          </ul>
        </el-popover>

        <span class="pg-chip">{{ t('pg.unitWan') }}</span>

        <el-input
          v-model="note"
          clearable
          :disabled="saving"
          :maxlength="MAX_NOTE_LENGTH"
          class="pg-note-input"
          :placeholder="t('pg.sheet.notePlaceholder')"
          :aria-label="t('pg.sheet.notePlaceholder')"
        />

        <el-button :disabled="saving || teamSummary.dirtyRows === 0" @click="resetDrafts">
          {{ t('pg.sheet.reset') }}
        </el-button>

        <el-button
          type="primary"
          :loading="saving"
          :disabled="!teamSummary.canSave || saving"
          @click="saveSheet"
        >
          {{ t('pg.sheet.save') }}
        </el-button>
      </div>
    </div>

    <!-- Contextual Status / Conflict / Warning Banners -->
    <div v-if="teamSummary.suspectCells > 0" class="pg-banner pg-banner--warn" role="status">
      <span>{{ t('pg.sheet.suspectBanner') }}</span>
    </div>

    <div v-if="pasteOverflowMsg" class="pg-banner pg-banner--warn" role="status">
      <span>{{ pasteOverflowMsg }}</span>
    </div>

    <div v-if="conflictInfo" class="pg-banner pg-banner--danger" role="alert">
      <span>
        {{
          conflictInfo.code === 'staleRevision'
            ? t('pg.sheet.conflictBanner.stale', {
                operator: conflictInfo.operator ?? '—',
                revision: conflictInfo.currentRevision ?? '?',
              })
            : t('pg.sheet.conflictBanner.duplicate', { operator: conflictInfo.operator ?? '—' })
        }}
      </span>
      <el-button @click="reloadAfterConflict">{{ t('pg.reloadLatest') }}</el-button>
    </div>

    <div v-if="saveError" class="pg-banner pg-banner--danger" role="alert">
      <span>{{ saveError }}</span>
    </div>

    <div v-if="savedBanner" class="pg-banner pg-banner--ok" role="status">
      <span>{{ savedBanner }}</span>
    </div>

    <DataState
      :phase="phase"
      :error="loadError"
      :has-data="sheet !== null"
      :is-empty="false"
      :skeleton-rows="6"
      @retry="loadSheet(false)"
    >
      <template v-if="sheet">
        <div class="pg-table-panel">
          <div class="pg-scroll pg-scroll--sheet" tabindex="0">
            <table class="pg-grid pg-grid--sheet">
              <thead>
                <tr>
                  <th rowspan="2" class="pg-sticky-left">{{ t('pg.operator') }}</th>
                  <th colspan="4" class="pg-group-th">
                    {{ t('pg.sheet.prevRefGroup', { year: sheet.prevYear, quarter: sheet.prevQuarter }) }}
                  </th>
                  <th
                    v-for="m in months"
                    :key="`head-m-${m}`"
                    colspan="3"
                    class="pg-group-th pg-group-th--month"
                  >
                    {{ t('pg.monthN', { month: m }) }}
                  </th>
                  <th colspan="4" class="pg-group-th pg-group-th--sum">
                    {{ t('pg.sheet.quarterSumGroup') }}
                  </th>
                </tr>
                <tr>
                  <th class="pg-num pg-col-sep">{{ t('pg.sheet.salesWan') }}</th>
                  <th class="pg-num">{{ t('pg.sheet.profitWan') }}</th>
                  <th class="pg-num">{{ t('pg.marginShort') }}</th>
                  <th class="pg-num">{{ t('pg.listings') }}</th>

                  <template v-for="m in months" :key="`sub-m-${m}`">
                    <th class="pg-num pg-col-sep">{{ t('pg.sheet.salesWan') }}</th>
                    <th class="pg-num">{{ t('pg.sheet.profitWan') }}</th>
                    <th class="pg-num">{{ t('pg.rateShort') }}</th>
                  </template>

                  <th class="pg-num pg-col-sep">{{ t('pg.sheet.salesWan') }}</th>
                  <th class="pg-num">{{ t('pg.sheet.profitWan') }}</th>
                  <th class="pg-num">{{ t('pg.rateShort') }}</th>
                  <th class="pg-num">{{ t('pg.sheet.vsPrev') }}</th>
                </tr>
              </thead>

              <tbody>
                <tr v-if="draftRows.length === 0">
                  <td :colspan="1 + 4 + months.length * 3 + 4" class="pg-muted">
                    {{ t('pg.sheet.emptySheet') }}
                  </td>
                </tr>

                <tr
                  v-for="(row, rIdx) in draftRows"
                  :key="row.operator"
                  :class="{ 'pg-row-dirty': rowSummaries[rIdx]!.rowDirty }"
                >
                  <th scope="row" class="pg-sticky-left">
                    <div class="pg-op-cell">
                      <span class="pg-op-name">
                        <span>{{ row.operator }}</span>
                        <span v-if="row.isNew" class="pg-badge pg-badge--new">{{ t('pg.sheet.newBadge') }}</span>
                      </span>
                      <button
                        v-if="row.isNew"
                        type="button"
                        class="pg-remove-btn"
                        :disabled="saving"
                        :title="t('pg.sheet.removeDraftRow')"
                        :aria-label="t('pg.sheet.removeDraftRow')"
                        @click="removeNewRow(rIdx)"
                      >
                        ×
                      </button>
                    </div>
                  </th>

                  <!-- Previous Quarter Actuals (read-only) -->
                  <td
                    class="pg-num pg-col-sep pg-sub"
                    :title="exactTip(row.prevActual.sales ?? row.prevActual.knownSales)"
                  >
                    {{ prevValText(row.prevActual.sales, row.prevActual.knownSales) }}
                  </td>
                  <td
                    class="pg-num pg-sub"
                    :class="{ 'pg-neg': isNegativeDecimal(row.prevActual.profit ?? row.prevActual.knownProfit) }"
                    :title="exactTip(row.prevActual.profit ?? row.prevActual.knownProfit)"
                  >
                    {{ prevValText(row.prevActual.profit, row.prevActual.knownProfit) }}
                  </td>
                  <td class="pg-num pg-sub" :class="{ 'pg-neg': isNegativeDecimal(row.prevActual.netProfitRate) }">
                    {{ formatPercent(row.prevActual.netProfitRate) }}
                  </td>
                  <td class="pg-num pg-sub">{{ groupDigits(String(row.listingCount)) }}</td>

                  <!-- Editable Monthly Target Cells (万) -->
                  <template v-for="(cell, mIdx) in row.cells" :key="`${row.operator}-${cell.month}`">
                    <td class="pg-input-td pg-col-sep">
                      <input
                        :ref="(el) => setCellRef(rIdx, mIdx * 2, el)"
                        :value="cell.salesInput"
                        type="text"
                        inputmode="decimal"
                        class="pg-wan-in"
                        :class="cellClasses(rowSummaries[rIdx]!.cells[mIdx]!, 'sales')"
                        :disabled="saving"
                        placeholder="—"
                        :title="cellTitle(rowSummaries[rIdx]!.cells[mIdx]!, 'sales')"
                        :aria-label="`${row.operator} ${t('pg.monthN', { month: cell.month })} ${t('pg.sales')}`"
                        @input="onCellInput(rIdx, mIdx, 'sales', $event)"
                        @blur="onCellBlur(rIdx, mIdx, 'sales')"
                        @keydown="onCellKeydown($event, rIdx, mIdx, 'sales')"
                        @paste.prevent="onCellPaste($event, rIdx, mIdx, 'sales')"
                      />
                    </td>
                    <td class="pg-input-td">
                      <input
                        :ref="(el) => setCellRef(rIdx, mIdx * 2 + 1, el)"
                        :value="cell.profitInput"
                        type="text"
                        inputmode="decimal"
                        class="pg-wan-in"
                        :class="cellClasses(rowSummaries[rIdx]!.cells[mIdx]!, 'profit')"
                        :disabled="saving"
                        placeholder="—"
                        :title="cellTitle(rowSummaries[rIdx]!.cells[mIdx]!, 'profit')"
                        :aria-label="`${row.operator} ${t('pg.monthN', { month: cell.month })} ${t('pg.profit')}`"
                        @input="onCellInput(rIdx, mIdx, 'profit', $event)"
                        @blur="onCellBlur(rIdx, mIdx, 'profit')"
                        @keydown="onCellKeydown($event, rIdx, mIdx, 'profit')"
                        @paste.prevent="onCellPaste($event, rIdx, mIdx, 'profit')"
                      />
                    </td>
                    <td
                      class="pg-num pg-sub"
                      :class="{ 'pg-neg': isNegativeDecimal(rowSummaries[rIdx]!.cells[mIdx]!.marginRate) }"
                    >
                      {{ formatPercent(rowSummaries[rIdx]!.cells[mIdx]!.marginRate) }}
                    </td>
                  </template>

                  <!-- Row Quarter Sum -->
                  <td class="pg-num pg-col-sep" :title="exactTip(rowSummaries[rIdx]!.salesSum)">
                    <span>{{ sumText(rowSummaries[rIdx]!.salesSum, rowSummaries[rIdx]!.salesState) }}</span>
                    <span
                      v-if="rowSummaries[rIdx]!.salesState === 'partial'"
                      class="pg-badge pg-badge--warn"
                    >
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                  </td>
                  <td class="pg-num" :title="exactTip(rowSummaries[rIdx]!.profitSum)">
                    <span>{{ sumText(rowSummaries[rIdx]!.profitSum, rowSummaries[rIdx]!.profitState) }}</span>
                    <span
                      v-if="rowSummaries[rIdx]!.profitState === 'partial'"
                      class="pg-badge pg-badge--warn"
                    >
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                  </td>
                  <td class="pg-num" :class="{ 'pg-neg': isNegativeDecimal(rowSummaries[rIdx]!.marginRate) }">
                    {{ formatPercent(rowSummaries[rIdx]!.marginRate) }}
                  </td>
                  <td
                    class="pg-num"
                    :class="{
                      'pg-neg': isNegativeDecimal(rowSummaries[rIdx]!.vsPrevSalesRate),
                      'pg-pos':
                        rowSummaries[rIdx]!.vsPrevSalesRate !== null &&
                        !isNegativeDecimal(rowSummaries[rIdx]!.vsPrevSalesRate),
                    }"
                  >
                    {{ formatSignedPercent(rowSummaries[rIdx]!.vsPrevSalesRate) }}
                  </td>
                </tr>
              </tbody>

              <tfoot>
                <tr>
                  <th scope="row" class="pg-sticky-left">{{ t('pg.sheet.teamRow') }}</th>

                  <td class="pg-num pg-col-sep" :title="exactTip(teamSummary.prevSalesSum)">
                    {{ teamSummary.prevSalesSum !== null ? formatWanSmart(teamSummary.prevSalesSum) : '—' }}
                  </td>
                  <td
                    class="pg-num"
                    :class="{ 'pg-neg': isNegativeDecimal(teamSummary.prevProfitSum) }"
                    :title="exactTip(teamSummary.prevProfitSum)"
                  >
                    {{ teamSummary.prevProfitSum !== null ? formatWanSmart(teamSummary.prevProfitSum) : '—' }}
                  </td>
                  <td class="pg-num" :class="{ 'pg-neg': isNegativeDecimal(teamSummary.prevMarginRate) }">
                    {{ formatPercent(teamSummary.prevMarginRate) }}
                  </td>
                  <td class="pg-num">{{ groupDigits(String(teamSummary.prevListingsSum)) }}</td>

                  <template v-for="mSum in teamSummary.months" :key="`foot-m-${mSum.month}`">
                    <td class="pg-num pg-col-sep" :title="exactTip(mSum.salesSum)">
                      <span>{{ sumText(mSum.salesSum, mSum.salesState) }}</span>
                      <span v-if="mSum.salesState === 'partial'" class="pg-badge pg-badge--warn">
                        {{ t('pg.sheet.partialBadge') }}
                      </span>
                    </td>
                    <td class="pg-num" :title="exactTip(mSum.profitSum)">
                      <span>{{ sumText(mSum.profitSum, mSum.profitState) }}</span>
                      <span v-if="mSum.profitState === 'partial'" class="pg-badge pg-badge--warn">
                        {{ t('pg.sheet.partialBadge') }}
                      </span>
                    </td>
                    <td class="pg-num" :class="{ 'pg-neg': isNegativeDecimal(mSum.marginRate) }">
                      {{ formatPercent(mSum.marginRate) }}
                    </td>
                  </template>

                  <td class="pg-num pg-col-sep" :title="exactTip(teamSummary.salesSum)">
                    <span>{{ sumText(teamSummary.salesSum, teamSummary.salesState) }}</span>
                    <span v-if="teamSummary.salesState === 'partial'" class="pg-badge pg-badge--warn">
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                  </td>
                  <td class="pg-num" :title="exactTip(teamSummary.profitSum)">
                    <span>{{ sumText(teamSummary.profitSum, teamSummary.profitState) }}</span>
                    <span v-if="teamSummary.profitState === 'partial'" class="pg-badge pg-badge--warn">
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                  </td>
                  <td class="pg-num" :class="{ 'pg-neg': isNegativeDecimal(teamSummary.marginRate) }">
                    {{ formatPercent(teamSummary.marginRate) }}
                  </td>
                  <td
                    class="pg-num"
                    :class="{
                      'pg-neg': isNegativeDecimal(teamSummary.vsPrevSalesRate),
                      'pg-pos':
                        teamSummary.vsPrevSalesRate !== null && !isNegativeDecimal(teamSummary.vsPrevSalesRate),
                    }"
                  >
                    {{ formatSignedPercent(teamSummary.vsPrevSalesRate) }}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <!-- Inline + 新增人员 Bar -->
          <div class="pg-add-bar">
            <div class="pg-add-form">
              <el-button v-if="!addingOp" :disabled="saving" @click="openAddOperator">
                {{ t('pg.sheet.addOperatorBtn') }}
              </el-button>
              <template v-else>
                <el-input
                  ref="addOpInputEl"
                  v-model="newOpInput"
                  clearable
                  :maxlength="MAX_OPERATOR_NAME_LENGTH"
                  class="pg-add-input"
                  :placeholder="t('pg.sheet.addOperatorPlaceholder')"
                  :aria-label="t('pg.sheet.addOperatorPlaceholder')"
                  @keydown.enter.prevent="confirmAddOperator"
                  @keydown.esc.prevent="cancelAddOperator"
                />
                <el-button type="primary" @click="confirmAddOperator">
                  {{ t('pg.sheet.confirmAddBtn') }}
                </el-button>
                <el-button @click="cancelAddOperator">{{ t('pg.sheet.cancelAddBtn') }}</el-button>
                <span v-if="newOpError" class="pg-neg" role="alert">{{ newOpError }}</span>
              </template>
            </div>
          </div>
        </div>
      </template>
    </DataState>
  </div>
</template>
