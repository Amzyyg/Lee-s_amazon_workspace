<script setup lang="ts">
// Quarterly Target Entry Sheet (季度目标录入): Excel-style sticky matrix in 万 (10k CNY),
// previous-quarter actual reference, multi-cell TSV paste, live BigInt totals, + 新增人员, and atomic save.
import { computed, onScopeDispose, ref, shallowRef, watch, type ComponentPublicInstance } from 'vue'
import { toApiError, type ApiError } from '../../api/http'
import { fetchPgQuarterSheet, savePgQuarterSheet } from '../../api/performanceGoals'
import DataState from '../../components/state/DataState.vue'
import type { RequestPhase } from '../../composables/useRequest'
import { t } from '../../i18n'
import type {
  PgConflictInfo,
  PgContext,
  PgQuarter,
  PgQuarterRoster,
  PgQuarterSheet,
  PgRosterName,
  PgSheetRow,
  PgTargetState,
} from '../../types/performanceGoals'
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
  indexSheetRows,
  monthsOfQuarter,
  stepQuarter,
  yearOptions,
  type EvaluatedSheetCell,
  type SheetField,
  type SheetRowDraft,
} from './pgModel'
import PgQuarterRosterDrawer from './PgQuarterRosterDrawer.vue'

const props = defineProps<{ context: PgContext }>()
const emit = defineEmits<{
  saved: []
  dirty: [value: boolean]
  saving: [value: boolean]
  pending: [rosterPeople: number, dirtyCells: number]
}>()

const initial = defaultSheetQuarter(props.context)
const year = ref<number>(initial.year)
const quarter = ref<PgQuarter>(initial.quarter)

const phase = ref<RequestPhase>('idle')
const loadError = shallowRef<ApiError | null>(null)
const sheet = shallowRef<PgQuarterSheet | null>(null)
const indexedRows = shallowRef<ReadonlyMap<string, PgSheetRow>>(new Map())
const draftRows = ref<SheetRowDraft[]>([])
const note = ref('')
const refCompact = ref(false)
const rosterDrawerOpen = ref(false)
const quickRemoveOp = ref<string | null>(null)

const saving = ref(false)
const saveError = ref('')
const conflictInfo = shallowRef<PgConflictInfo | null>(null)
const savedBanner = ref('')
const saveWarnings = shallowRef<string[]>([])
const pasteOverflowMsg = ref('')

let openDrawerAfterLoad = false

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
const visibleRows = computed(() => draftRows.value.filter((r) => !r.removed))
const visibleRowSummaries = computed(() => visibleRows.value.map(computeSheetRowSummary))
const teamSummary = computed(() =>
  computeSheetTeamSummary(draftRows.value, months.value, sheet.value?.roster ?? null),
)
const baselineActiveSet = computed(
  () => new Set((sheet.value?.roster.active ?? []).map((entry) => entry.operator)),
)

const rosterMetaByOp = computed(() => {
  const map = new Map<string, PgRosterName>()
  const base = sheet.value?.roster
  if (base) {
    for (const item of [...base.active, ...base.removed, ...base.candidates]) {
      if (!map.has(item.operator)) map.set(item.operator, item)
    }
  }
  return map
})

const draftRoster = computed<PgQuarterRoster | null>(() => {
  const base = sheet.value?.roster
  if (!base) return null
  const activeSet = new Set(visibleRows.value.map((r) => r.operator))
  const active: PgRosterName[] = visibleRows.value.map((r) => ({
    operator: r.operator,
    listingCount: rosterMetaByOp.value.get(r.operator)?.listingCount ?? r.listingCount,
    isNew: false,
  }))
  const removed: PgRosterName[] = []
  const seenRemoved = new Set<string>()
  for (const item of [...base.removed, ...base.active]) {
    if (activeSet.has(item.operator) || seenRemoved.has(item.operator)) continue
    seenRemoved.add(item.operator)
    removed.push({ operator: item.operator, listingCount: item.listingCount, isNew: false })
  }
  const candidates = base.candidates.filter((item) => !activeSet.has(item.operator))
  return {
    year: base.year,
    quarter: base.quarter,
    rosterRevision: base.rosterRevision,
    active,
    removed,
    candidates,
  }
})

const prevQLabel = computed(() =>
  sheet.value ? `${sheet.value.prevYear} Q${sheet.value.prevQuarter}` : '',
)

const removedNamesText = computed(() =>
  (draftRoster.value?.removed ?? []).map((item) => item.operator).join('、'),
)

const quickRemoveRow = computed(() =>
  quickRemoveOp.value ? visibleRows.value.find((r) => r.operator === quickRemoveOp.value) ?? null : null,
)

const quickRemoveListings = computed(() => {
  if (!quickRemoveOp.value) return 0
  return rosterMetaByOp.value.get(quickRemoveOp.value)?.listingCount ?? quickRemoveRow.value?.listingCount ?? 0
})

const dirtyStatusText = computed(() => {
  const parts: string[] = []
  if (teamSummary.value.dirtyRows > 0) {
    parts.push(
      t('pg.sheet.dirtyTargetsPart', {
        rows: teamSummary.value.dirtyRows,
        cells: teamSummary.value.dirtyCells,
      }),
    )
  }
  if (teamSummary.value.rosterChanges > 0) {
    parts.push(t('pg.sheet.dirtyRosterPart', { count: teamSummary.value.rosterChanges }))
  }
  return parts.length > 0 ? t('pg.sheet.dirtyStatus', { parts: parts.join(' · ') }) : t('pg.sheet.savedClean')
})

const conflictBannerText = computed(() => {
  const info = conflictInfo.value
  if (!info) return ''
  if (info.code === 'staleRevision') {
    return t('pg.sheet.conflictBanner.stale', {
      operator: info.operator ?? '—',
      revision: info.currentRevision ?? '?',
    })
  }
  if (info.code === 'staleRosterRevision') {
    return t('pg.sheet.conflictBanner.staleRoster', {
      year: info.year ?? year.value,
      quarter: info.quarter ?? quarter.value,
    })
  }
  return t('pg.sheet.conflictBanner.duplicate', { operator: info.operator ?? '—' })
})

const combinedWarnings = computed(() => {
  const base = sheet.value?.warnings ?? []
  const extra = saveWarnings.value.filter((w) => !base.includes(w))
  return [...base, ...extra]
})

watch(
  () => teamSummary.value.hasPendingChanges,
  (isDirty) => emit('dirty', isDirty),
  { immediate: true },
)

watch(
  () => [teamSummary.value.rosterChanges, teamSummary.value.dirtyCells] as const,
  ([rosterPeople, dirtyCells]) => emit('pending', rosterPeople, dirtyCells),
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
  sheet.value = null
  indexedRows.value = new Map()
  draftRows.value = []
  quickRemoveOp.value = null
  if (!preserveSaveFeedback) {
    savedBanner.value = ''
    saveWarnings.value = []
  }
  saveError.value = ''
  conflictInfo.value = null
  pasteOverflowMsg.value = ''

  try {
    const res = await fetchPgQuarterSheet({ year: year.value, quarter: quarter.value }, current.signal)
    if (ticket !== loadSeq) return
    sheet.value = res
    indexedRows.value = indexSheetRows(res)
    draftRows.value = createSheetDrafts(res)
    note.value = ''
    phase.value = 'success'
    if (openDrawerAfterLoad) {
      openDrawerAfterLoad = false
      rosterDrawerOpen.value = true
    }
  } catch (caught) {
    if (ticket !== loadSeq) return
    const apiErr = toApiError(caught)
    if (apiErr.kind === 'aborted') return
    openDrawerAfterLoad = false
    sheet.value = null
    indexedRows.value = new Map()
    draftRows.value = []
    loadError.value = apiErr
    phase.value = 'error'
  } finally {
    if (ticket === loadSeq) loadController = null
  }
}

void loadSheet(false)

async function switchQuarter(nextYear: number, nextQuarter: PgQuarter): Promise<boolean> {
  if (saving.value) return false
  if (nextYear === year.value && nextQuarter === quarter.value) return true
  if (nextYear < props.context.minYear || nextYear > props.context.maxYear) return false
  if (teamSummary.value.hasPendingChanges && !(await confirmDiscard())) return false
  if (saving.value) return false
  year.value = nextYear
  quarter.value = nextQuarter
  await loadSheet(false)
  return true
}

async function openRosterFor(targetYear: number, targetQuarter: PgQuarter): Promise<void> {
  if (saving.value) return
  if (targetYear === year.value && targetQuarter === quarter.value) {
    if (sheet.value !== null) {
      rosterDrawerOpen.value = true
    } else {
      openDrawerAfterLoad = true
    }
    return
  }
  if (targetYear < props.context.minYear || targetYear > props.context.maxYear) return
  if (teamSummary.value.hasPendingChanges && !(await confirmDiscard())) return
  if (saving.value) return
  year.value = targetYear
  quarter.value = targetQuarter
  openDrawerAfterLoad = true
  await loadSheet(false)
}

defineExpose({ openRosterFor })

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
  if (teamSummary.value.hasPendingChanges && !(await confirmDiscard())) return
  draftRows.value = createSheetDrafts(sheet.value)
  note.value = ''
  saveError.value = ''
  conflictInfo.value = null
  savedBanner.value = ''
  saveWarnings.value = []
  pasteOverflowMsg.value = ''
  quickRemoveOp.value = null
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
    body = buildQuarterSheetSaveBody(draftRows.value, note.value, sheet.value.roster)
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
    if (resp.savedRosterChanges > 0 && resp.savedOperators > 0) {
      savedBanner.value = t('pg.sheet.savedMixedBanner', {
        year: resp.year,
        quarter: resp.quarter,
        operators: resp.savedOperators,
        months: resp.savedMonths,
        rosterChanges: resp.savedRosterChanges,
      })
    } else if (resp.savedRosterChanges > 0) {
      savedBanner.value = t('pg.sheet.savedRosterBanner', {
        year: resp.year,
        quarter: resp.quarter,
        rosterChanges: resp.savedRosterChanges,
      })
    } else {
      savedBanner.value = t('pg.sheet.savedBanner', {
        operators: resp.savedOperators,
        months: resp.savedMonths,
      })
    }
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

function onCellInput(row: SheetRowDraft, monthIdx: number, field: SheetField, event: Event): void {
  const cell = row.cells[monthIdx]
  if (!cell) return
  const val = (event.target as HTMLInputElement).value
  if (field === 'sales') cell.salesInput = val
  else cell.profitInput = val
  savedBanner.value = ''
}

function onCellBlur(row: SheetRowDraft, monthIdx: number, field: SheetField): void {
  const cell = row.cells[monthIdx]
  if (!cell) return
  const raw = field === 'sales' ? cell.salesInput : cell.profitInput
  const parsed = parseWanTargetInput(raw)
  if (parsed.valid) {
    if (field === 'sales') cell.salesInput = parsed.normalized
    else cell.profitInput = parsed.normalized
  }
}

function onCellKeydown(
  event: KeyboardEvent,
  visibleRowIdx: number,
  row: SheetRowDraft,
  monthIdx: number,
  field: SheetField,
): void {
  const colIdx = monthIdx * 2 + (field === 'sales' ? 0 : 1)
  if (event.key === 'Enter' || event.key === 'ArrowDown') {
    event.preventDefault()
    if (visibleRowIdx + 1 < visibleRows.value.length) focusCell(visibleRowIdx + 1, colIdx)
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    if (visibleRowIdx > 0) focusCell(visibleRowIdx - 1, colIdx)
    return
  }
  if (event.key === 'Escape') {
    const cell = row.cells[monthIdx]
    if (!cell) return
    if (field === 'sales') cell.salesInput = yuanTargetToWanInput(cell.baseSales)
    else cell.profitInput = yuanTargetToWanInput(cell.baseProfit)
  }
}

function onCellPaste(event: ClipboardEvent, visibleRowIdx: number, monthIdx: number, field: SheetField): void {
  const text = event.clipboardData?.getData('text/plain') ?? ''
  if (text === '') return
  const colIdx = monthIdx * 2 + (field === 'sales' ? 0 : 1)
  const result = applySheetPaste(draftRows.value, months.value, visibleRowIdx, colIdx, text)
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

function onRosterAdd(operator: string): void {
  if (saving.value || !sheet.value) return
  const existing = draftRows.value.find((r) => r.operator === operator)
  if (existing) {
    if (existing.removed) existing.removed = false
  } else {
    draftRows.value.push(createNewOperatorDraft(operator, sheet.value, indexedRows.value))
  }
  savedBanner.value = ''
}

function onRosterRemove(operator: string): void {
  if (saving.value || !sheet.value) return
  const idx = draftRows.value.findIndex((r) => r.operator === operator)
  if (idx < 0) return
  if (baselineActiveSet.value.has(operator)) {
    draftRows.value[idx]!.removed = true
  } else {
    draftRows.value.splice(idx, 1)
  }
  if (quickRemoveOp.value === operator) quickRemoveOp.value = null
  savedBanner.value = ''
}

function openQuickRemove(operator: string): void {
  if (saving.value) return
  quickRemoveOp.value = operator
}

function confirmQuickRemove(): void {
  if (!quickRemoveOp.value) return
  onRosterRemove(quickRemoveOp.value)
}

function prevCompactTip(row: SheetRowDraft): string | undefined {
  const parts: string[] = []
  const salesTip = exactTip(row.prevActual.sales ?? row.prevActual.knownSales)
  const profitTip = exactTip(row.prevActual.profit ?? row.prevActual.knownProfit)
  if (salesTip) parts.push(`${t('pg.sales')} ${salesTip}`)
  if (profitTip) parts.push(`${t('pg.profit')} ${profitTip}`)
  parts.push(t('pg.roster.listingsCount', { count: row.listingCount }))
  parts.push(`${t('pg.marginShort')} ${formatPercent(row.prevActual.netProfitRate)}`)
  return parts.join(' · ')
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

        <button
          v-if="draftRoster"
          type="button"
          class="pgs-btn pgs-btn--sage"
          :disabled="saving"
          @click="rosterDrawerOpen = true"
        >
          <span>
            {{
              draftRoster.removed.length > 0
                ? t('pg.roster.manageBtnWithRemoved', {
                    active: draftRoster.active.length,
                    removed: draftRoster.removed.length,
                  })
                : t('pg.roster.manageBtn', { active: draftRoster.active.length })
            }}
          </span>
          <span v-if="draftRoster.candidates.length > 0" class="pg-badge pg-badge--warn">
            {{ t('pg.roster.candidatesShortBadge', { count: draftRoster.candidates.length }) }}
          </span>
          <span v-if="teamSummary.rosterChanges > 0" class="pg-badge pg-badge--new">
            {{ t('pg.sheet.pendingRosterChip', { count: teamSummary.rosterChanges }) }}
          </span>
        </button>

        <button
          v-if="sheet"
          type="button"
          class="pgs-btn"
          :disabled="saving"
          @click="refCompact = !refCompact"
        >
          ⇄
          {{
            refCompact
              ? t('pg.sheet.refExpandBtn', { label: prevQLabel })
              : t('pg.sheet.refCompactBtn', { label: prevQLabel })
          }}
        </button>

        <span v-if="teamSummary.invalidCells > 0" class="pg-chip pg-chip--danger">
          {{ t('pg.sheet.invalidChip', { count: teamSummary.invalidCells }) }}
        </span>
        <span v-if="teamSummary.conflictCells > 0" class="pg-chip pg-chip--warn">
          {{ t('pg.sheet.conflictChip', { count: teamSummary.conflictCells }) }}
        </span>
      </div>

      <div class="pg-bar__right">
        <button
          v-if="draftRoster && draftRoster.removed.length > 0"
          type="button"
          class="pg-chip pg-chip--btn pgs-removed-chip"
          :disabled="saving"
          @click="rosterDrawerOpen = true"
        >
          {{
            t('pg.roster.removedSummaryChip', {
              count: draftRoster.removed.length,
              names: removedNamesText,
            })
          }}
        </button>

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
      <span>{{ conflictBannerText }}</span>
      <el-button @click="reloadAfterConflict">{{ t('pg.sheet.loadLatestBtn') }}</el-button>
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
            <table class="pg-grid pg-grid--sheet" :class="{ 'pgs-grid--compact': refCompact }">
              <thead>
                <tr>
                  <th rowspan="2" class="pg-sticky-left">{{ t('pg.operator') }}</th>
                  <th v-if="refCompact" rowspan="2" class="pg-group-th pg-num">
                    {{ t('pg.sheet.refCompactHead', { label: prevQLabel }) }}
                  </th>
                  <th v-else colspan="4" class="pg-group-th">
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
                  <template v-if="!refCompact">
                    <th class="pg-num pg-col-sep">{{ t('pg.sheet.salesWan') }}</th>
                    <th class="pg-num">{{ t('pg.sheet.profitWan') }}</th>
                    <th class="pg-num">{{ t('pg.marginShort') }}</th>
                    <th class="pg-num">{{ t('pg.listings') }}</th>
                  </template>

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
                <tr v-if="visibleRows.length === 0">
                  <td :colspan="1 + (refCompact ? 1 : 4) + months.length * 3 + 4" class="pg-muted">
                    {{ t('pg.sheet.emptySheet') }}
                  </td>
                </tr>

                <tr
                  v-for="(row, rIdx) in visibleRows"
                  :key="row.operator"
                  :class="{
                    'pg-row-dirty': visibleRowSummaries[rIdx]!.rowDirty || !baselineActiveSet.has(row.operator),
                  }"
                >
                  <th scope="row" class="pg-sticky-left">
                    <div class="pg-op-cell">
                      <span class="pg-op-name">
                        <span>{{ row.operator }}</span>
                        <span v-if="!baselineActiveSet.has(row.operator)" class="pg-badge pg-badge--warn">
                          {{ t('pg.sheet.pendingJoinBadge') }}
                        </span>
                        <span v-if="visibleRowSummaries[rIdx]!.rowDirty" class="pg-badge pg-badge--new">
                          {{ t('pg.sheet.pendingDirtyBadge') }}
                        </span>
                      </span>
                      <button
                        type="button"
                        class="pg-remove-btn"
                        :disabled="saving"
                        :title="t('pg.roster.removeBtn')"
                        :aria-label="`${t('pg.roster.removeBtn')} ${row.operator}`"
                        @click="openQuickRemove(row.operator)"
                      >
                        ×
                      </button>
                    </div>
                  </th>

                  <!-- Previous Quarter Actuals (read-only, 4 <-> 1 cols) -->
                  <td v-if="refCompact" class="pg-num pg-col-sep pg-sub" :title="prevCompactTip(row)">
                    {{ prevValText(row.prevActual.sales, row.prevActual.knownSales) }} /
                    {{ prevValText(row.prevActual.profit, row.prevActual.knownProfit) }}
                  </td>
                  <template v-else>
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
                  </template>

                  <!-- Editable Monthly Target Cells (万) -->
                  <template v-for="(cell, mIdx) in row.cells" :key="`${row.operator}-${cell.month}`">
                    <td class="pg-input-td pg-col-sep">
                      <input
                        :ref="(el) => setCellRef(rIdx, mIdx * 2, el)"
                        :value="cell.salesInput"
                        type="text"
                        inputmode="decimal"
                        class="pg-wan-in"
                        :class="cellClasses(visibleRowSummaries[rIdx]!.cells[mIdx]!, 'sales')"
                        :disabled="saving"
                        placeholder="—"
                        :title="cellTitle(visibleRowSummaries[rIdx]!.cells[mIdx]!, 'sales')"
                        :aria-label="`${row.operator} ${t('pg.monthN', { month: cell.month })} ${t('pg.sales')}`"
                        @input="onCellInput(row, mIdx, 'sales', $event)"
                        @blur="onCellBlur(row, mIdx, 'sales')"
                        @keydown="onCellKeydown($event, rIdx, row, mIdx, 'sales')"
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
                        :class="cellClasses(visibleRowSummaries[rIdx]!.cells[mIdx]!, 'profit')"
                        :disabled="saving"
                        placeholder="—"
                        :title="cellTitle(visibleRowSummaries[rIdx]!.cells[mIdx]!, 'profit')"
                        :aria-label="`${row.operator} ${t('pg.monthN', { month: cell.month })} ${t('pg.profit')}`"
                        @input="onCellInput(row, mIdx, 'profit', $event)"
                        @blur="onCellBlur(row, mIdx, 'profit')"
                        @keydown="onCellKeydown($event, rIdx, row, mIdx, 'profit')"
                        @paste.prevent="onCellPaste($event, rIdx, mIdx, 'profit')"
                      />
                    </td>
                    <td
                      class="pg-num pg-sub"
                      :class="{ 'pg-neg': isNegativeDecimal(visibleRowSummaries[rIdx]!.cells[mIdx]!.marginRate) }"
                    >
                      {{ formatPercent(visibleRowSummaries[rIdx]!.cells[mIdx]!.marginRate) }}
                    </td>
                  </template>

                  <!-- Row Quarter Sum -->
                  <td class="pg-num pg-col-sep" :title="exactTip(visibleRowSummaries[rIdx]!.salesSum)">
                    <span>{{ sumText(visibleRowSummaries[rIdx]!.salesSum, visibleRowSummaries[rIdx]!.salesState) }}</span>
                    <span
                      v-if="visibleRowSummaries[rIdx]!.salesState === 'partial'"
                      class="pg-badge pg-badge--warn"
                    >
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                  </td>
                  <td class="pg-num" :title="exactTip(visibleRowSummaries[rIdx]!.profitSum)">
                    <span>{{ sumText(visibleRowSummaries[rIdx]!.profitSum, visibleRowSummaries[rIdx]!.profitState) }}</span>
                    <span
                      v-if="visibleRowSummaries[rIdx]!.profitState === 'partial'"
                      class="pg-badge pg-badge--warn"
                    >
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                  </td>
                  <td class="pg-num" :class="{ 'pg-neg': isNegativeDecimal(visibleRowSummaries[rIdx]!.marginRate) }">
                    {{ formatPercent(visibleRowSummaries[rIdx]!.marginRate) }}
                  </td>
                  <td
                    class="pg-num"
                    :class="{
                      'pg-neg': isNegativeDecimal(visibleRowSummaries[rIdx]!.vsPrevSalesRate),
                      'pg-pos':
                        visibleRowSummaries[rIdx]!.vsPrevSalesRate !== null &&
                        !isNegativeDecimal(visibleRowSummaries[rIdx]!.vsPrevSalesRate),
                    }"
                  >
                    {{ formatSignedPercent(visibleRowSummaries[rIdx]!.vsPrevSalesRate) }}
                  </td>
                </tr>
              </tbody>

              <tfoot>
                <tr>
                  <th scope="row" class="pg-sticky-left">
                    {{ t('pg.sheet.teamRow') }} ({{ visibleRows.length }})
                  </th>

                  <td
                    v-if="refCompact"
                    class="pg-num pg-col-sep"
                    :title="`${exactTip(teamSummary.prevSalesSum) ?? '—'} / ${exactTip(teamSummary.prevProfitSum) ?? '—'}`"
                  >
                    {{ teamSummary.prevSalesSum !== null ? formatWanSmart(teamSummary.prevSalesSum) : '—' }} /
                    {{ teamSummary.prevProfitSum !== null ? formatWanSmart(teamSummary.prevProfitSum) : '—' }}
                  </td>
                  <template v-else>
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
                  </template>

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

          <!-- Footer hint bar -->
          <div class="pg-add-bar">
            <div class="pg-add-form">
              <button
                type="button"
                class="pgs-btn pgs-btn--sage pgs-btn--xs"
                :disabled="saving || !draftRoster"
                @click="rosterDrawerOpen = true"
              >
                {{ t('pg.sheet.addOrRestoreBtn') }}
              </button>
              <span class="pg-muted">{{ t('pg.roster.effectRemovedNote') }}</span>
            </div>
            <span v-if="draftRoster && draftRoster.removed.length > 0" class="pg-muted pg-mono">
              {{ t('pg.roster.removedSection', { count: draftRoster.removed.length }) }}: {{ removedNamesText }}
            </span>
          </div>
        </div>

        <!-- Pinned Sticky Bottom Save Bar -->
        <div class="pgs-sticky-bar" role="region" :aria-label="t('pg.sheet.saveQuarter')">
          <div class="pgs-sticky-bar__left">
            <span
              class="pg-chip"
              :class="teamSummary.hasPendingChanges ? 'pg-chip--brand' : 'pg-chip--ok'"
            >
              {{ dirtyStatusText }}
            </span>
            <span class="pg-sub pg-mono">
              {{ t('pg.sheet.teamRow') }}:
              <strong :title="exactTip(teamSummary.salesSum)">
                {{ sumText(teamSummary.salesSum, teamSummary.salesState) }}
              </strong>
              ·
              <strong
                :class="{ 'pg-neg': isNegativeDecimal(teamSummary.profitSum), 'pg-pos': teamSummary.profitSum !== null && !isNegativeDecimal(teamSummary.profitSum) }"
                :title="exactTip(teamSummary.profitSum)"
              >
                {{ sumText(teamSummary.profitSum, teamSummary.profitState) }}
              </strong>
              ·
              {{ t('pg.marginShort') }}
              <strong>{{ formatPercent(teamSummary.marginRate) }}</strong>
            </span>
          </div>

          <div class="pgs-sticky-bar__right">
            <el-input
              v-model="note"
              clearable
              :disabled="saving"
              :maxlength="MAX_NOTE_LENGTH"
              class="pg-note-input"
              :placeholder="t('pg.sheet.notePlaceholder')"
              :aria-label="t('pg.sheet.notePlaceholder')"
            />
            <el-button :disabled="saving || !teamSummary.hasPendingChanges" @click="resetDrafts">
              {{ t('pg.sheet.reset') }}
            </el-button>
            <el-button
              type="primary"
              :loading="saving"
              :disabled="!teamSummary.canSave || saving"
              @click="saveSheet"
            >
              {{ t('pg.sheet.saveQuarter') }}
            </el-button>
          </div>
        </div>
      </template>
    </DataState>

    <!-- Row-End Removal Confirmation Dialog -->
    <el-dialog
      :model-value="quickRemoveOp !== null"
      :title="t('pg.roster.removeConfirmTitle', { year, quarter })"
      width="440px"
      @close="quickRemoveOp = null"
    >
      <p class="pgs-confirm-body">
        {{
          t('pg.roster.removeConfirmBody', {
            operator: quickRemoveOp ?? '',
            year,
            quarter,
            listings: quickRemoveListings,
          })
        }}
      </p>
      <template #footer>
        <el-button :disabled="saving" @click="quickRemoveOp = null">{{ t('pg.sheet.cancelAddBtn') }}</el-button>
        <el-button type="danger" :disabled="saving" @click="confirmQuickRemove">
          {{ t('pg.roster.removeConfirmBtn') }}
        </el-button>
      </template>
    </el-dialog>

    <!-- Four-Section Quarter Roster Drawer -->
    <PgQuarterRosterDrawer
      v-model="rosterDrawerOpen"
      :roster="draftRoster"
      :read-only="false"
      :disabled="saving"
      @add="onRosterAdd"
      @remove="onRosterRemove"
    />
  </div>
</template>

<style scoped>
.pgs-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-head);
  color: var(--yfn-text-body);
  font: inherit;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
  white-space: nowrap;
  transition: var(--yfn-transition-colors);
}

.pgs-btn:hover:not(:disabled) {
  border-color: var(--yfn-brand-500);
  color: var(--yfn-text-primary);
}

.pgs-btn:disabled {
  background: var(--yfn-disabled-bg);
  border-color: var(--yfn-disabled-border);
  color: var(--yfn-text-disabled);
  cursor: not-allowed;
}

.pgs-btn--sage {
  background: var(--yfn-brand-50);
  border-color: var(--yfn-brand-200);
  color: var(--yfn-brand-700);
}

.pgs-btn--sage:hover:not(:disabled) {
  background: var(--yfn-brand-100);
  border-color: var(--yfn-brand-500);
}

.pgs-btn--xs {
  height: 22px;
  padding: 0 8px;
  font-size: var(--yfn-fs-xs);
}

.pgs-removed-chip {
  border-style: dashed;
  border-color: var(--yfn-warning-border);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
}

.pgs-grid--compact {
  min-width: 1080px;
}

.pgs-sticky-bar {
  position: sticky;
  bottom: 0;
  z-index: 6;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 8px 12px;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.pgs-sticky-bar__left,
.pgs-sticky-bar__right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.pgs-confirm-body {
  margin: 0;
  font-size: var(--yfn-fs-base);
  line-height: 1.6;
  color: var(--yfn-text-body);
}
</style>
