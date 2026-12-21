<script setup lang="ts">
// Sales personnel allocation (/sales-personnel): finance spreadsheet allocation of operators per month and active group.
// Contract: docs/sales-personnel-contract.md. The page holds the module revision (a decimal string) from the latest response,
// loads the COMPLETE selected month, groups it locally, and sends exact row ids for every mutation. A write is never
// replayed: after a stale revision (409) or an unknown outcome (timeout / lost answer) further writes stay blocked until
// the data was reloaded. Scope changes (month, selection, other actions) are disabled while a write or export is running.
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { assignSpOperator, deleteSpMonth, deleteSpRows, fetchSpMonths, fetchSpRows, fetchSpSettings } from '../../api/salesPersonnel'
import AppliedScope from '../../components/layout/AppliedScope.vue'
import PageFrame from '../../components/layout/PageFrame.vue'
import type { ScopeChip } from '../../components/layout/scope'
import StateNotice from '../../components/state/StateNotice.vue'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { SpImportResult, SpRowWriteResult } from '../../types/salesPersonnel'
import SpConfirmDialog from './SpConfirmDialog.vue'
import SpExportDialog from './SpExportDialog.vue'
import SpImportDialog from './SpImportDialog.vue'
import SpRowDialog from './SpRowDialog.vue'
import SpSelectionBar from './SpSelectionBar.vue'
import SpSettingsDialog from './SpSettingsDialog.vue'
import SpTable from './SpTable.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import {
  EMPTY_FILTER,
  GROUP_MODES,
  UNASSIGNED,
  buildGroups,
  describeSpError,
  distinct,
  filterActive,
  hiddenSelectedCount,
  newerRevision,
  pageGroups,
  pruneSelection,
  setIds,
  viewGroups,
  visibleRowCount,
  visibleRowIds,
  sitesOfShop,
  type SpErrorView,
  type SpFilter,
  type SpGroupMode,
  type SpWriteOutcome,
  type SpWriter,
} from './spModel'

const settings = useRequest(fetchSpSettings)
const months = useRequest(fetchSpMonths)
const rows = useRequest(fetchSpRows)

// ---------------------------------------------------------------- scope state
const revision = ref<string | null>(null)
const activeGroup = ref<string | null>(null)
const selectedMonth = ref<string | null>(null)
const mode = ref<SpGroupMode>('sequence')
const anomaliesOnly = ref(false)
const filter = ref<SpFilter>({ ...EMPTY_FILTER })
const pageRows = ref(100)
const pageIndex = ref(1)
const selection = shallowRef<Set<string>>(new Set())

// ---------------------------------------------------------------- write / lock state
const writing = ref(false)
const exporting = ref(false)
const needsReload = shallowRef<SpErrorView | null>(null)
const writeError = shallowRef<SpErrorView | null>(null)
const flash = ref<string | null>(null)

const importOpen = ref(false)
const settingsOpen = ref(false)
const exportOpen = ref(false)
const rowDialog = ref<{ open: boolean; mode: 'edit' | 'add'; rowId: string | null }>({ open: false, mode: 'edit', rowId: null })

type Confirm =
  | { kind: 'deleteRows'; ids: string[]; month: string; hidden: number }
  | { kind: 'assign'; ids: string[]; month: string; operator: string; hidden: number }
  | { kind: 'deleteMonth'; month: string; count: number }
const confirm = shallowRef<Confirm | null>(null)
const confirmBusy = ref(false)
const confirmError = shallowRef<SpErrorView | null>(null)

const locked = computed(() => writing.value || exporting.value)
const writesBlocked = computed(() => needsReload.value !== null || revision.value === null || settings.data.value === null)

function noteRevision(next: string): void {
  revision.value = newerRevision(revision.value, next)
}

watch(() => settings.data.value, (d) => { if (d) noteRevision(d.revision) })
watch(() => months.data.value, (d) => { if (d) noteRevision(d.revision) })
watch(
  () => rows.data.value,
  (d) => {
    if (d === null) return
    noteRevision(d.revision)
    if (d.month === selectedMonth.value) selection.value = pruneSelection(selection.value, d.rows)
  },
)

// ---------------------------------------------------------------- loading
function allLoaded(): boolean {
  return settings.phase.value === 'success' && months.phase.value === 'success' && (selectedMonth.value === null || rows.phase.value === 'success')
}

function clearScope(): void {
  selection.value = new Set()
  filter.value = { ...EMPTY_FILTER }
  pageIndex.value = 1
}

/** After settings / months arrived: keep the month when it still exists, drop everything on a group change, load its rows. */
async function syncScope(): Promise<boolean> {
  const list = months.data.value
  if (months.phase.value !== 'success' || list === null) return false
  if (activeGroup.value !== null && activeGroup.value !== list.targetGroup) {
    selectedMonth.value = null
    rows.reset()
    clearScope()
  }
  activeGroup.value = list.targetGroup
  const names = list.months.map((m) => m.month)
  if (selectedMonth.value === null || !names.includes(selectedMonth.value)) {
    selectedMonth.value = names[0] ?? null
    clearScope()
  }
  if (selectedMonth.value === null) rows.reset()
  else await rows.run(selectedMonth.value)
  return allLoaded()
}

/**
 * Rows depend on the months list only, so they start as soon as months settle and never wait for settings (a slow
 * settings read used to hold the whole table back). Settings stays the gate for writes (writesBlocked) and is still part
 * of allLoaded(), which is evaluated once every requested read has settled.
 */
async function refresh(parts: { settings?: boolean; months?: boolean }): Promise<boolean> {
  const settingsJob: Promise<void> = parts.settings === true ? settings.run(null) : Promise.resolve()
  let scopeJob: Promise<unknown>
  if (parts.months === true) scopeJob = months.run(null).then(() => syncScope())
  else if (selectedMonth.value !== null) scopeJob = rows.run(selectedMonth.value)
  else scopeJob = Promise.resolve()
  await Promise.all([settingsJob, scopeJob])
  return allLoaded()
}

onMounted(() => {
  void refresh({ settings: true, months: true })
})

function closeDialogs(): void {
  settingsOpen.value = false
  rowDialog.value = { ...rowDialog.value, open: false }
  confirm.value = null
  confirmError.value = null
}

/** The only way out of a stale / unknown-outcome state: read everything again. Nothing is replayed. */
async function reload(): Promise<void> {
  closeDialogs()
  writeError.value = null
  const ok = await refresh({ settings: true, months: true })
  if (ok) needsReload.value = null
}

async function selectMonth(next: string): Promise<void> {
  if (locked.value || next === selectedMonth.value) return
  selectedMonth.value = next
  clearScope()
  await rows.run(next)
}

// ---------------------------------------------------------------- derived view
const monthList = computed(() => months.data.value?.months ?? [])
const rowsView = computed(() => {
  const d = rows.data.value
  return d !== null && d.month === selectedMonth.value && d.targetGroup === activeGroup.value ? d : null
})
const allRows = computed(() => rowsView.value?.rows ?? [])
const operators = computed(() => settings.data.value?.selectedOperators ?? [])
const pendingOperators = computed(() => settings.data.value?.pendingOperators ?? [])
const groupMismatch = computed(() => settings.data.value !== null && months.data.value !== null && settings.data.value.targetGroup !== months.data.value.targetGroup)

const groups = computed(() => buildGroups(allRows.value, mode.value))
const view = computed(() => viewGroups(groups.value, filter.value, anomaliesOnly.value))
const pages = computed(() => pageGroups(view.value, pageRows.value))
const pageNo = computed(() => Math.min(pageIndex.value, Math.max(1, pages.value.length)))
const pageEntries = computed(() => pages.value[pageNo.value - 1] ?? [])
const matchingCount = computed(() => visibleRowCount(view.value))
const anomalyGroupCount = computed(() => groups.value.filter((g) => g.anomaly).length)
const hiddenSelected = computed(() => hiddenSelectedCount(selection.value, view.value))
const filtering = computed(() => filterActive(filter.value) || anomaliesOnly.value)
const scopeChips = computed<ScopeChip[]>(() => {
  const out: ScopeChip[] = []
  if (filter.value.operator) out.push({ label: t('sp.filter.operator'), value: filter.value.operator === UNASSIGNED ? t('sp.unassigned') : filter.value.operator })
  if (filter.value.shop) out.push({ label: t('sp.field.shop'), value: filter.value.shop })
  if (filter.value.site) out.push({ label: t('sp.field.site'), value: filter.value.site })
  if (filter.value.previous) out.push({ label: t('sp.filter.previous'), value: t(`sp.prev.status.${filter.value.previous}`) })
  if (filter.value.text.trim()) out.push({ label: t('filter.text'), value: filter.value.text.trim() })
  if (anomaliesOnly.value) out.push({ label: t('sp.filter.anomalies'), value: t('common.yes') })
  return out
})

const shopOptions = computed(() => distinct(allRows.value, (r) => r.shop))
const siteOptions = computed(() => distinct(allRows.value, (r) => r.site))
/** Site filter choices follow the chosen shop (only sites that really occur with it); the bulk site selection keeps all sites. */
const siteFilterOptions = computed(() => sitesOfShop(allRows.value, filter.value.shop ?? ''))
/** A user shop change drops a site choice that does not belong to the new shop (fires on user input only). */
function onShopFilterChange(): void {
  if (filter.value.site && !siteFilterOptions.value.includes(filter.value.site)) filter.value.site = ''
}
const operatorOptions = computed(() => distinct(allRows.value, (r) => r.operatorName))
const templateRows = computed(() => {
  const out: Record<string, string> = {}
  for (const row of allRows.value) if (out[row.importId] === undefined) out[row.importId] = row.rowId
  return out
})
const defaultImportId = computed(() => {
  if (selection.value.size === 1) {
    const only = allRows.value.find((r) => selection.value.has(r.rowId))
    if (only) return only.importId
  }
  return rowsView.value?.imports[0]?.importId ?? null
})
const currentMonthInfo = computed(() => monthList.value.find((m) => m.month === selectedMonth.value) ?? null)

watch([mode, anomaliesOnly, pageRows, selectedMonth, () => ({ ...filter.value })], () => { pageIndex.value = 1 })

// ---------------------------------------------------------------- writes
function revisionOf(value: unknown): string | null {
  if (value !== null && typeof value === 'object' && typeof (value as { revision?: unknown }).revision === 'string') return (value as { revision: string }).revision
  return null
}

const write: SpWriter = async <T,>(call: (rev: string, signal: AbortSignal) => Promise<T>, options?: { inline?: boolean }): Promise<SpWriteOutcome<T>> => {
  if (writing.value || revision.value === null || needsReload.value !== null || settings.data.value === null) {
    return { ok: false, error: { kind: 'conflict', status: null, title: t('sp.writesBlockedTitle'), detail: t('sp.writesBlocked'), currentRevision: null, months: [], outcomeUnknown: false } }
  }
  writing.value = true
  flash.value = null
  if (options?.inline !== true) writeError.value = null
  try {
    const value = await call(revision.value, new AbortController().signal)
    const next = revisionOf(value)
    if (next !== null) noteRevision(next)
    return { ok: true, value }
  } catch (caught) {
    const error = describeSpError(caught, { write: true })
    if (error.kind === 'stale' || error.outcomeUnknown) needsReload.value = error
    if (options?.inline !== true) writeError.value = error
    return { ok: false, error }
  } finally {
    writing.value = false
  }
}

async function assignRows(ids: string[], operator: string, month: string): Promise<boolean> {
  const outcome = await write((rev, signal) => assignSpOperator({ revision: rev, month, rowIds: ids, operatorName: operator }, signal))
  if (!outcome.ok) return false
  flash.value = t('sp.flash.assigned', { changed: outcome.value.changedRows, count: ids.length, name: operator })
  await refresh({})
  return true
}

function assignOne(rowId: string, operator: string): void {
  const month = rowsView.value?.month
  if (month === undefined || locked.value || writesBlocked.value) return
  void assignRows([rowId], operator, month)
}

function ask(next: Confirm): void {
  confirmError.value = null
  confirm.value = next
}

// Settings is the write gate: while it has not loaded, no write confirmation opens (rows may already be visible).
function askAssign(operator: string): void {
  const month = rowsView.value?.month
  if (month === undefined || selection.value.size === 0 || settings.data.value === null) return
  ask({ kind: 'assign', ids: [...selection.value], month, operator, hidden: hiddenSelected.value })
}

function askDeleteSelected(): void {
  const month = rowsView.value?.month
  if (month === undefined || selection.value.size === 0 || settings.data.value === null) return
  ask({ kind: 'deleteRows', ids: [...selection.value], month, hidden: hiddenSelected.value })
}

function askDeleteRow(rowId: string): void {
  const month = rowsView.value?.month
  if (month === undefined || settings.data.value === null) return
  ask({ kind: 'deleteRows', ids: [rowId], month, hidden: 0 })
}

function askDeleteMonth(): void {
  const info = currentMonthInfo.value
  if (info === null || settings.data.value === null) return
  ask({ kind: 'deleteMonth', month: info.month, count: info.rowCount })
}

function closeConfirm(): void {
  if (confirmBusy.value) return
  confirm.value = null
  confirmError.value = null
}

async function runConfirm(): Promise<void> {
  const c = confirm.value
  if (c === null) return
  confirmBusy.value = true
  confirmError.value = null
  try {
    if (c.kind === 'assign') {
      const outcome = await write((rev, signal) => assignSpOperator({ revision: rev, month: c.month, rowIds: c.ids, operatorName: c.operator }, signal), { inline: true })
      if (!outcome.ok) {
        confirmError.value = outcome.error
        return
      }
      confirm.value = null
      selection.value = new Set()
      flash.value = t('sp.flash.assigned', { changed: outcome.value.changedRows, count: c.ids.length, name: c.operator })
      await refresh({})
    } else if (c.kind === 'deleteRows') {
      const outcome = await write((rev, signal) => deleteSpRows({ revision: rev, month: c.month, rowIds: c.ids }, signal), { inline: true })
      if (!outcome.ok) {
        confirmError.value = outcome.error
        return
      }
      confirm.value = null
      selection.value = new Set()
      flash.value = t('sp.flash.rowsDeleted', { count: outcome.value.deletedRows, month: c.month })
      await refresh({ months: true })
    } else {
      const outcome = await write((rev, signal) => deleteSpMonth(c.month, rev, signal), { inline: true })
      if (!outcome.ok) {
        confirmError.value = outcome.error
        return
      }
      confirm.value = null
      flash.value = t('sp.flash.monthDeleted', { month: c.month, count: outcome.value.deletedRows })
      selectedMonth.value = null
      clearScope()
      await refresh({ months: true })
    }
  } finally {
    confirmBusy.value = false
  }
}

const confirmView = computed(() => {
  const c = confirm.value
  if (c === null) return { title: '', lines: [] as string[], label: '', danger: false, requireText: null as string | null }
  const group = activeGroup.value ?? ''
  if (c.kind === 'assign') {
    const lines = [t('sp.confirm.assign.main', { count: c.ids.length, name: c.operator, month: c.month }), t('sp.confirm.assign.scope', { group })]
    if (c.hidden > 0) lines.push(t('sp.confirm.hiddenWarn', { count: c.hidden }))
    return { title: t('sp.confirm.assign.title'), lines, label: t('sp.confirm.assign.ok', { count: c.ids.length }), danger: false, requireText: null }
  }
  if (c.kind === 'deleteRows') {
    const lines = [t('sp.confirm.rows.main', { count: c.ids.length, month: c.month, group }), t('sp.confirm.rows.preserved')]
    if (c.hidden > 0) lines.push(t('sp.confirm.hiddenWarn', { count: c.hidden }))
    return { title: t('sp.confirm.rows.title'), lines, label: t('sp.confirm.rows.ok', { count: c.ids.length }), danger: true, requireText: null }
  }
  return {
    title: t('sp.confirm.month.title', { month: c.month }),
    lines: [t('sp.confirm.month.main', { month: c.month, count: c.count, group }), t('sp.confirm.month.preserved'), t('sp.confirm.month.irreversible')],
    label: t('sp.confirm.month.ok', { month: c.month }),
    danger: true,
    requireText: c.month,
  }
})

// ---------------------------------------------------------------- selection
function onSelect(ids: string[], on: boolean): void {
  if (locked.value) return
  selection.value = setIds(selection.value, ids, on)
}

function selectMatching(): void {
  if (locked.value) return
  selection.value = setIds(selection.value, visibleRowIds(view.value), true)
}

function selectSite(site: string): void {
  if (locked.value) return
  const ids = view.value.flatMap((entry) => entry.rows.filter((row) => row.site.trim() === site).map((row) => row.rowId))
  selection.value = setIds(selection.value, ids, true)
}

function clearSelection(): void {
  selection.value = new Set()
}

function resetFilters(): void {
  filter.value = { ...EMPTY_FILTER }
  anomaliesOnly.value = false
}

// ---------------------------------------------------------------- dialogs
function openEdit(rowId: string): void {
  if (locked.value || writesBlocked.value) return
  rowDialog.value = { open: true, mode: 'edit', rowId }
}

function openAdd(): void {
  if (locked.value || writesBlocked.value) return
  rowDialog.value = { open: true, mode: 'add', rowId: null }
}

function setRowDialog(open: boolean): void {
  rowDialog.value = { ...rowDialog.value, open }
}

async function onRowSaved(result: SpRowWriteResult, kind: 'edit' | 'add'): Promise<void> {
  const base = kind === 'edit' ? t('sp.flash.rowSaved', { month: result.month }) : t('sp.flash.rowAdded', { month: result.month })
  flash.value = result.month !== selectedMonth.value ? `${base} ${t('sp.flash.otherMonth', { month: result.month })}` : base
  await refresh({ months: true })
}

async function onImported(result: SpImportResult): Promise<void> {
  const newest = [...result.months].sort().pop() ?? null
  flash.value = t('sp.flash.imported', { rows: result.importedRows, months: result.months.join(', '), filtered: result.filteredRows })
  if (newest !== null) {
    selectedMonth.value = newest
    clearScope()
  }
  await refresh({ settings: true, months: true })
}

async function onSettingsSaved(): Promise<void> {
  flash.value = t('sp.flash.settingsSaved')
  await refresh({ settings: true, months: true })
}

function onExportFailed(error: SpErrorView): void {
  if (error.kind === 'stale') needsReload.value = error
}

// ---------------------------------------------------------------- presentation helpers
const readError = computed(() => {
  const err = settings.error.value ?? months.error.value
  return err === null ? null : describeSpError(err)
})
const rowsError = computed(() => (rows.error.value === null ? null : describeSpError(rows.error.value)))
// The page body waits for the months list only (rows depend on it alone); settings gates the write controls via writesBlocked.
const pageLoading = computed(() => months.phase.value === 'loading' && months.data.value === null)
// Reload stays disabled until both initial reads have settled, as before.
const initialLoading = computed(() => (settings.phase.value === 'loading' && settings.data.value === null) || pageLoading.value)
const rowsLoading = computed(() => rows.phase.value === 'loading')
const tableLocked = computed(() => locked.value || rowsLoading.value)
const modeLabel = (m: SpGroupMode): string => t(`sp.mode.${m}`)
const addDisabled = computed(() => locked.value || writesBlocked.value || (rowsView.value?.imports.length ?? 0) === 0)
</script>

<template>
  <PageFrame layout="editor" :title="t('sp.title')" :subtitle="t('sp.subtitle')" dense>
    <template #actions>
      <el-button size="small" type="primary" :disabled="locked || writesBlocked" @click="importOpen = true">{{ t('sp.action.import') }}</el-button>
      <el-button size="small" :disabled="locked || monthList.length === 0" @click="exportOpen = true">{{ t('sp.action.export') }}</el-button>
      <el-button size="small" :disabled="locked || settings.data.value === null" @click="settingsOpen = true">
        {{ t('sp.action.settings') }}<span v-if="pendingOperators.length > 0" class="sp__badge yfn-num" :aria-label="t('sp.pending.badge', { count: pendingOperators.length })">{{ pendingOperators.length }}</span>
      </el-button>
      <el-button size="small" :disabled="locked || initialLoading" :loading="settings.phase.value === 'loading' || months.phase.value === 'loading' || rowsLoading" @click="reload">{{ t('sp.action.reload') }}</el-button>
    </template>
    <template #tabs>
      <el-radio-group v-model="mode" class="yfn-seg" size="small" :aria-label="t('sp.mode.label')">
        <el-radio-button v-for="m in GROUP_MODES" :key="m" :value="m">{{ modeLabel(m) }}</el-radio-button>
      </el-radio-group>
    </template>
    <template #query>
      <div class="sp__bar" role="group" :aria-label="t('sp.bar.label')">
        <div class="sp__cluster sp__cluster--scope">
          <label class="sp__field">
            <span class="sp__label">{{ t('sp.month') }}</span>
            <el-select class="sp__ctl sp__ctl--month" size="small" :model-value="selectedMonth ?? ''" :disabled="locked || monthList.length === 0" :placeholder="t('sp.month.none')" :aria-label="t('sp.month')" @update:model-value="(v: string) => selectMonth(v)">
              <el-option v-for="m in monthList" :key="m.month" :value="m.month" :label="`${m.month} · ${t('sp.rowsCount', { count: m.rowCount })}`" />
            </el-select>
          </label>
          <el-button v-if="currentMonthInfo" type="danger" plain size="small" :disabled="locked || writesBlocked" @click="askDeleteMonth">{{ t('sp.month.delete') }}</el-button>
        </div>

        <div class="sp__cluster sp__cluster--filters">
          <label class="sp__field">
            <span class="sp__label">{{ t('sp.filter.operator') }}</span>
            <el-select v-model="filter.operator" class="sp__ctl sp__ctl--md" clearable size="small" :disabled="rowsView === null" :placeholder="t('filter.all')" :aria-label="t('sp.filter.operator')">
              <el-option :value="UNASSIGNED" :label="t('sp.unassigned')" />
              <el-option v-for="name in operatorOptions" :key="name" :value="name" :label="name" />
            </el-select>
          </label>
          <label class="sp__field">
            <span class="sp__label">{{ t('sp.field.shop') }}</span>
            <el-select v-model="filter.shop" class="sp__ctl sp__ctl--md" clearable filterable size="small" :disabled="rowsView === null" :placeholder="t('filter.all')" :aria-label="t('sp.field.shop')" @change="onShopFilterChange">
              <el-option v-for="name in shopOptions" :key="name" :value="name" :label="name" />
            </el-select>
          </label>
          <label class="sp__field">
            <span class="sp__label">{{ t('sp.field.site') }}</span>
            <el-select v-model="filter.site" class="sp__ctl sp__ctl--sm" clearable size="small" :disabled="rowsView === null" :placeholder="t('filter.all')" :aria-label="t('sp.field.site')">
              <el-option v-for="name in siteFilterOptions" :key="name" :value="name" :label="name" />
            </el-select>
          </label>
          <label class="sp__field">
            <span class="sp__label">{{ t('sp.filter.previous') }}</span>
            <el-select v-model="filter.previous" class="sp__ctl sp__ctl--md" clearable size="small" :disabled="rowsView === null" :placeholder="t('filter.all')" :aria-label="t('sp.filter.previous')">
              <el-option value="matched" :label="t('sp.prev.status.matched')" />
              <el-option value="missing" :label="t('sp.prev.status.missing')" />
              <el-option value="conflict" :label="t('sp.prev.status.conflict')" />
            </el-select>
          </label>
          <label class="sp__field">
            <span class="sp__label">{{ t('filter.text') }}</span>
            <el-input v-model="filter.text" class="sp__ctl sp__ctl--lg" clearable size="small" :disabled="rowsView === null" :placeholder="t('sp.filter.textPlaceholder')" :aria-label="t('filter.text')" />
          </label>
          <div class="sp__switch-pill" :class="{ 'is-active': anomaliesOnly }">
            <el-switch v-model="anomaliesOnly" size="small" :disabled="rowsView === null" :aria-label="t('sp.filter.anomalies')" />
            <span class="sp__label yfn-num">{{ t('sp.filter.anomaliesCount', { count: anomalyGroupCount }) }}</span>
          </div>
          <el-button v-if="filtering" size="small" @click="resetFilters">{{ t('query.reset') }}</el-button>
        </div>
      </div>
    </template>

    <template #notices>
      <StateNotice v-if="needsReload" kind="stale" variant="banner" :title="needsReload.title" :detail="needsReload.detail ?? t('sp.reloadNeeded')">
        <template #actions><el-button size="small" :disabled="writing" @click="reload">{{ t('sp.reloadData') }}</el-button></template>
      </StateNotice>
      <StateNotice v-if="writeError && writeError !== needsReload" kind="error" variant="banner" :title="writeError.title" :detail="writeError.detail">
        <template #actions><el-button size="small" @click="writeError = null">{{ t('common.dismiss') }}</el-button></template>
      </StateNotice>
      <StateNotice v-if="flash" kind="info" variant="banner" :title="flash">
        <template #actions><el-button size="small" @click="flash = null">{{ t('common.dismiss') }}</el-button></template>
      </StateNotice>
      <StateNotice v-if="pendingOperators.length > 0" kind="partial" variant="banner" :title="t('sp.pending.title', { count: pendingOperators.length })" :detail="`${pendingOperators.join(', ')} — ${t('sp.pending.detail')}`">
        <template #actions><el-button size="small" :disabled="locked" @click="settingsOpen = true">{{ t('sp.pending.review') }}</el-button></template>
      </StateNotice>
      <StateNotice v-if="groupMismatch" kind="partial" variant="banner" :title="t('sp.groupMismatch')">
        <template #actions><el-button size="small" :disabled="locked" @click="reload">{{ t('sp.reloadData') }}</el-button></template>
      </StateNotice>
    </template>

    <!-- primary states -->
    <div v-if="pageLoading" class="sp__skel" role="status" aria-busy="true">
      <span class="yfn-sr-only">{{ t('sp.loading') }}</span>
      <div class="sp__skel-kpis" aria-hidden="true">
        <div v-for="n in 5" :key="n" class="sp__skel-tile">
          <span class="sp__skel-bar sp__skel-bar--sm" />
          <span class="sp__skel-bar sp__skel-bar--lg" />
        </div>
      </div>
      <div class="sp__skel-sheet" aria-hidden="true">
        <div class="sp__skel-head" />
        <div v-for="n in 8" :key="n" class="sp__skel-row">
          <span class="sp__skel-cell sp__skel-cell--id" />
          <span class="sp__skel-cell sp__skel-cell--wide" />
          <span class="sp__skel-cell sp__skel-cell--md" />
          <span class="sp__skel-cell sp__skel-cell--sm" />
        </div>
      </div>
    </div>
    <StateNotice v-else-if="readError && (settings.data.value === null || months.data.value === null)" :kind="readError.kind === 'unavailable' ? 'unavailable' : 'error'" :title="readError.title" :detail="readError.detail">
      <template #actions><el-button size="small" @click="refresh({ settings: true, months: true })">{{ t('sp.retry') }}</el-button></template>
    </StateNotice>
    <template v-else-if="months.data.value !== null">
      <StateNotice v-if="readError" kind="error" variant="banner" :title="readError.title" :detail="t('sp.staleView')">
        <template #actions><el-button size="small" @click="refresh({ settings: true, months: true })">{{ t('sp.retry') }}</el-button></template>
      </StateNotice>

      <StateNotice v-if="monthList.length === 0" kind="empty" :title="t('sp.empty.title', { group: months.data.value.targetGroup })" :detail="t('sp.empty.detail')">
        <template #actions><el-button type="primary" :disabled="locked || writesBlocked" @click="importOpen = true">{{ t('sp.action.import') }}</el-button></template>
      </StateNotice>

      <template v-else>
        <div v-if="rowsLoading" class="sp__skel" role="status" aria-busy="true">
          <span class="yfn-sr-only">{{ t('sp.loadingRows', { month: selectedMonth ?? '' }) }}</span>
          <div class="sp__skel-kpis" aria-hidden="true">
            <div v-for="n in 5" :key="n" class="sp__skel-tile">
              <span class="sp__skel-bar sp__skel-bar--sm" />
              <span class="sp__skel-bar sp__skel-bar--lg" />
            </div>
          </div>
          <div class="sp__skel-sheet" aria-hidden="true">
            <div class="sp__skel-head" />
            <div v-for="n in 8" :key="n" class="sp__skel-row">
              <span class="sp__skel-cell sp__skel-cell--id" />
              <span class="sp__skel-cell sp__skel-cell--wide" />
              <span class="sp__skel-cell sp__skel-cell--md" />
              <span class="sp__skel-cell sp__skel-cell--sm" />
            </div>
          </div>
        </div>
        <StateNotice v-else-if="rowsError && rowsView === null" :kind="rowsError.kind === 'unavailable' ? 'unavailable' : 'error'" :title="rowsError.title" :detail="rowsError.detail">
          <template #actions><el-button size="small" @click="rows.retry">{{ t('sp.retry') }}</el-button></template>
        </StateNotice>
        <template v-else-if="rowsView">
          <StateNotice v-if="rowsError" kind="error" variant="banner" :title="rowsError.title" :detail="t('sp.staleView')">
            <template #actions><el-button size="small" @click="rows.retry">{{ t('sp.retry') }}</el-button></template>
          </StateNotice>

          <section class="sp__summary" :aria-label="t('sp.summary.label')">
            <dl class="sp__kpis">
              <div class="sp__kpi sp__kpi--brand">
                <dt class="sp__kpi-label">{{ t('sp.summary.group') }}</dt>
                <dd class="sp__kpi-val">{{ rowsView.targetGroup }}</dd>
              </div>
              <div class="sp__kpi sp__kpi--brand">
                <dt class="sp__kpi-label">{{ t('sp.month') }}</dt>
                <dd class="sp__kpi-val yfn-mono">{{ rowsView.month }}</dd>
              </div>
              <div class="sp__kpi sp__kpi--info">
                <dt class="sp__kpi-label">{{ t('sp.summary.rows') }}</dt>
                <dd class="sp__kpi-val yfn-mono">{{ rowsView.totalRows }}</dd>
              </div>
              <div class="sp__kpi sp__kpi--info">
                <dt class="sp__kpi-label">{{ t('sp.summary.previous') }}</dt>
                <dd class="sp__kpi-val yfn-mono">{{ rowsView.previousMonth ?? t('sp.summary.noPrevious') }}</dd>
              </div>
              <div class="sp__kpi" :class="anomalyGroupCount > 0 ? 'sp__kpi--warn' : 'sp__kpi--brand'">
                <dt class="sp__kpi-label">{{ t('sp.summary.anomalyGroups') }}</dt>
                <dd class="sp__kpi-val yfn-mono" :class="{ 'sp__warn': anomalyGroupCount > 0 }">
                  <span v-if="anomalyGroupCount > 0" class="sp__warn-sign" aria-hidden="true">&#x26a0;</span>
                  {{ anomalyGroupCount }}
                </dd>
              </div>
            </dl>
            <div class="sp__summary-bar">
              <div class="sp__summary-main">
                <span class="sp__scope-stat yfn-num">{{ t('sp.pager.summary', { shown: matchingCount, groups: view.length }) }}</span>
                <AppliedScope :chips="scopeChips" />
                <p v-if="!filtering" class="sp__help">{{ t('sp.previousHelp') }}</p>
              </div>
              <div class="sp__summary-actions">
                <el-button size="small" type="primary" plain :disabled="addDisabled" :title="(rowsView.imports.length === 0) ? t('sp.row.noTemplate') : undefined" @click="openAdd">{{ t('sp.row.add') }}</el-button>
              </div>
            </div>
          </section>

          <SpSelectionBar
            :selected-count="selection.size"
            :hidden-count="hiddenSelected"
            :matching-count="matchingCount"
            :sites="siteOptions"
            :operators="operators"
            :locked="tableLocked"
            :writes-blocked="writesBlocked"
            @select-matching="selectMatching"
            @select-site="selectSite"
            @clear="clearSelection"
            @assign="askAssign"
            @remove="askDeleteSelected"
          />

          <StateNotice v-if="view.length === 0" kind="empty" :title="filtering ? t('sp.noMatch.title') : t('sp.noRows.title')" :detail="filtering ? t('sp.noMatch.detail') : null">
            <template v-if="filtering" #actions><el-button size="small" @click="resetFilters">{{ t('query.reset') }}</el-button></template>
          </StateNotice>
          <div v-else v-table-viewport="'.spt'" class="sp__zone">
            <SpTable
              :entries="pageEntries"
              :mode="mode"
              :selection="selection"
              :operators="operators"
              :locked="tableLocked"
              :previous-month="rowsView.previousMonth"
              @select="onSelect"
              @assign="assignOne"
              @edit="openEdit"
              @remove="askDeleteRow"
            />
            <div class="sp__pager" role="navigation" :aria-label="t('sp.pager.label')">
              <div class="sp__pager-left">
                <span class="sp__pager-stat yfn-num">{{ t('sp.pager.summary', { shown: matchingCount, groups: view.length }) }}</span>
                <span class="sp__pager-rule">{{ t('sp.pager.wholeGroups') }}</span>
              </div>
              <span class="sp__pager-ctl">
                <el-button size="small" :disabled="pageNo <= 1" @click="pageIndex = pageNo - 1">{{ t('pager.prev') }}</el-button>
                <span class="sp__page-ind yfn-num" aria-live="polite">{{ t('sp.pager.page', { page: pageNo, pages: pages.length }) }}</span>
                <el-button size="small" :disabled="pageNo >= pages.length" @click="pageIndex = pageNo + 1">{{ t('pager.next') }}</el-button>
                <el-select v-model="pageRows" class="sp__ctl sp__ctl--sm" size="small" :aria-label="t('sp.pager.rowsPerPage')">
                  <el-option v-for="n in [50, 100, 200, 500]" :key="n" :value="n" :label="t('sp.pager.perPage', { count: n })" />
                </el-select>
              </span>
            </div>
          </div>
        </template>
      </template>
    </template>

    <SpImportDialog v-model="importOpen" :revision="revision" :write="write" :blocked="writesBlocked" @imported="onImported" @reload="reload" />
    <SpSettingsDialog v-model="settingsOpen" :settings="settings.data.value" :write="write" :blocked="writesBlocked" @saved="onSettingsSaved" @reload="reload" />
    <SpExportDialog v-model="exportOpen" :months="monthList" :selected-month="selectedMonth" :revision="revision" :blocked="needsReload !== null || writing" @update:busy="(v: boolean) => (exporting = v)" @failed="onExportFailed" @reload="reload" />
    <SpRowDialog
      :model-value="rowDialog.open"
      :mode="rowDialog.mode"
      :row-id="rowDialog.rowId"
      :imports="rowsView?.imports ?? []"
      :template-rows="templateRows"
      :default-import-id="defaultImportId"
      :selected-operators="operators"
      :write="write"
      :blocked="writesBlocked"
      @update:model-value="setRowDialog"
      @saved="onRowSaved"
      @reload="reload"
    />
    <SpConfirmDialog
      :model-value="confirm !== null"
      :title="confirmView.title"
      :lines="confirmView.lines"
      :confirm-label="confirmView.label"
      :danger="confirmView.danger"
      :require-text="confirmView.requireText"
      :busy="confirmBusy"
      :error="confirmError"
      @update:model-value="(v: boolean) => { if (!v) closeConfirm() }"
      @confirm="runConfirm"
      @reload="reload"
    />
  </PageFrame>
</template>

<style scoped>
.sp__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
}

.sp__cluster {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
}

.sp__cluster--scope {
  padding-right: 12px;
  border-right: 1px solid var(--yfn-border);
}

.sp__field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.sp__ctl--sm {
  width: 112px;
}

.sp__ctl--md {
  width: 136px;
}

.sp__ctl--month {
  width: 184px;
}

.sp__ctl--lg {
  width: 196px;
}

.sp__switch-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
}

.sp__switch-pill.is-active {
  border-color: var(--yfn-warning-border);
  background: var(--yfn-warning-50);
}

.sp__switch-pill.is-active .sp__label {
  color: var(--yfn-warning-600);
}

.sp__label {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
}

.sp__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  margin-left: 5px;
  padding: 0 5px;
  border: 1px solid var(--yfn-warning-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  line-height: 15px;
}

/* Telemetry KPI cards + compact bar */
.sp__summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sp__kpis {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}

.sp__kpi {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  min-height: 60px;
  padding: 9px 12px 9px 14px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.sp__kpi::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--yfn-brand-600);
}

.sp__kpi--info::before {
  background: var(--yfn-info-600);
}

.sp__kpi--warn {
  border-color: var(--yfn-warning-border);
  background: var(--yfn-warning-50);
}

.sp__kpi--warn::before {
  background: var(--yfn-warning-600);
}

.sp__kpi-label {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  letter-spacing: var(--yfn-tracking-label);
  color: var(--yfn-text-muted);
}

.sp__kpi-val {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  margin: 0;
  font-size: 18px;
  font-weight: var(--yfn-fw-bold);
  line-height: 1.15;
  letter-spacing: var(--yfn-tracking-tight);
  color: var(--yfn-text-primary);
  font-variant-numeric: tabular-nums;
}

.sp__warn {
  color: var(--yfn-warning-600);
}

.sp__warn-sign {
  font-size: var(--yfn-fs-md);
  line-height: 1;
}

.sp__summary-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 5px var(--yfn-bar-px);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-head);
}

.sp__summary-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
}

.sp__scope-stat {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  white-space: nowrap;
}

.sp__summary-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

/* Fixed-height loading skeleton (matches KPI strip + dense table; zero stale data) */
.sp__skel {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sp__skel-kpis {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}

.sp__skel-tile {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 60px;
  padding: 9px 12px 9px 14px;
  border: 1px solid var(--yfn-border);
  border-left: 3px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
}

.sp__skel-bar,
.sp__skel-head,
.sp__skel-cell {
  display: block;
  border-radius: var(--yfn-radius-sm);
  background: linear-gradient(90deg, var(--yfn-skel-base) 25%, var(--yfn-skel-shine) 50%, var(--yfn-skel-base) 75%);
  background-size: 200% 100%;
  animation: sp-shimmer 1.4s ease-in-out infinite;
}

.sp__skel-bar--sm { width: 46%; height: 11px; }
.sp__skel-bar--lg { width: 68%; height: 19px; }

.sp__skel-sheet {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
}

.sp__skel-head { height: 26px; width: 100%; }

.sp__skel-row {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 29px;
}

.sp__skel-cell { height: 13px; }
.sp__skel-cell--id { flex: 0 0 110px; }
.sp__skel-cell--wide { flex: 1 1 220px; }
.sp__skel-cell--md { flex: 0 0 120px; }
.sp__skel-cell--sm { flex: 0 0 72px; }

@keyframes sp-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

@media (prefers-reduced-motion: reduce) {
  .sp__skel-bar,
  .sp__skel-head,
  .sp__skel-cell { animation: none; }
}

@media (max-width: 960px) {
  .sp__kpis,
  .sp__skel-kpis {
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  }
}

.sp__help {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.sp__zone {
  display: flex;
  flex-direction: column;
  gap: 0;
  min-width: 0;
  box-shadow: var(--yfn-shadow-panel);
  border-radius: var(--yfn-radius-panel);
}

.sp__zone :deep(.spt) {
  border-radius: var(--yfn-radius-panel) var(--yfn-radius-panel) 0 0;
}

.sp__pager {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-height: var(--yfn-foot-h);
  padding: 5px var(--yfn-bar-px);
  border: 1px solid var(--yfn-border);
  border-top: 0;
  border-radius: 0 0 var(--yfn-radius-panel) var(--yfn-radius-panel);
  background: var(--yfn-surface-head);
}

.sp__pager-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  min-width: 0;
}

.sp__pager-stat {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.sp__pager-rule {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.sp__pager-ctl {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.sp__page-ind {
  padding: 0 6px;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

@media (max-width: 900px) {
  .sp__cluster--scope {
    padding-right: 0;
    border-right: 0;
  }
}

@media (max-width: 639px) {
  .sp__cluster {
    width: 100%;
  }
  .sp__field {
    width: 100%;
    display: grid;
    grid-template-columns: 68px minmax(0, 1fr);
  }
  .sp__ctl--sm,
  .sp__ctl--md,
  .sp__ctl--month,
  .sp__ctl--lg {
    width: 100%;
  }
  .sp__summary-actions {
    margin-left: 0;
  }
}
</style>
