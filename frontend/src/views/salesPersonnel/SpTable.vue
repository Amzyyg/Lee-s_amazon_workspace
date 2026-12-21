<script setup lang="ts">
// The grouped allocation table of ONE page of whole groups. Grouping is presentational: every record stays its own row with
// its own checkbox. A group checkbox selects the COMPLETE group (all of its rows in the month, also rows hidden by filters
// or on other pages), and each site chip selects the rows of that site inside the complete group.
import { computed, ref } from 'vue'
import { t } from '../../i18n'
import type { SpRow } from '../../types/salesPersonnel'
import { rowAnomaly, selectionState, siteRowIds, type SpGroupMode, type SpViewGroup } from './spModel'

const props = defineProps<{
  entries: SpViewGroup[]
  mode: SpGroupMode
  selection: ReadonlySet<string>
  operators: string[]
  locked: boolean
  previousMonth: string | null
}>()
const emit = defineEmits<{ select: [ids: string[], on: boolean]; assign: [rowId: string, operatorName: string]; edit: [rowId: string]; remove: [rowId: string] }>()

const COLUMNS = 11
const pageIds = computed(() => props.entries.flatMap((entry) => entry.rows.map((row) => row.rowId)))
const pageState = computed(() => selectionState(props.selection, pageIds.value))
const activeRowId = ref<string | null>(null)
function setActiveRow(rowId: string): void {
  activeRowId.value = activeRowId.value === rowId ? null : rowId
}

function checked(event: Event): boolean {
  return (event.target as HTMLInputElement).checked
}

function onAssign(event: Event, rowId: string): void {
  const select = event.target as HTMLSelectElement
  const value = select.value
  select.value = ''
  if (value !== '') emit('assign', rowId, value)
}

function groupLabel(key: string): string {
  return t(`sp.mode.${props.mode}`) + ': ' + key
}

function siteState(entry: SpViewGroup, site: string): 'none' | 'some' | 'all' {
  return selectionState(props.selection, siteRowIds(entry.group.rows, site))
}

function siteIds(entry: SpViewGroup, site: string): string[] {
  return siteRowIds(entry.group.rows, site)
}

function previousText(row: SpRow): string {
  if (row.previousStatus === 'matched') return row.previousOperator ?? ''
  if (row.previousStatus === 'conflict') return row.previousCandidates.join(' / ')
  return ''
}

function previousChanged(row: SpRow): boolean {
  return row.previousStatus === 'matched' && (row.previousOperator ?? '').trim() !== row.operatorName.trim()
}
</script>

<template>
  <div class="spt" role="region" :aria-label="t('sp.table.label')" tabindex="0">
    <table class="spt__table">
      <thead>
        <tr>
          <th scope="col" class="spt__check">
            <input type="checkbox" :checked="pageState === 'all'" :indeterminate.prop="pageState === 'some'" :disabled="locked || pageIds.length === 0" :aria-label="t('sp.table.selectPage', { count: pageIds.length })" :title="t('sp.table.selectPage', { count: pageIds.length })" @change="emit('select', pageIds, checked($event))" />
          </th>
          <th scope="col">{{ t('sp.field.sequence') }}</th>
          <th scope="col">{{ t('sp.field.sku') }}</th>
          <th scope="col">{{ t('sp.field.asin') }}</th>
          <th scope="col">{{ t('sp.field.parentAsin') }}</th>
          <th scope="col">{{ t('sp.field.shop') }}</th>
          <th scope="col">{{ t('sp.field.site') }}</th>
          <th scope="col">{{ t('sp.table.operator') }}</th>
          <th scope="col">{{ previousMonth ? t('sp.table.previousIn', { month: previousMonth }) : t('sp.table.previous') }}</th>
          <th scope="col">{{ t('sp.table.flags') }}</th>
          <th scope="col">{{ t('table.actions') }}</th>
        </tr>
      </thead>
      <tbody v-for="entry in entries" :key="entry.group.id" :class="{ 'spt__grp': entry.group.multi }">
        <tr v-if="entry.group.multi" class="spt__ghead" :class="{ 'spt__ghead--anomaly': entry.group.anomaly }">
          <td :colspan="COLUMNS">
            <div class="spt__gbar">
              <label class="spt__gsel">
                <input type="checkbox" :checked="selectionState(selection, entry.group.rowIds) === 'all'" :indeterminate.prop="selectionState(selection, entry.group.rowIds) === 'some'" :disabled="locked" @change="emit('select', entry.group.rowIds, checked($event))" />
                <strong class="spt__gkey">{{ groupLabel(entry.group.key) }}</strong>
                <span class="spt__gcount">{{ t('sp.group.selectWhole', { count: entry.group.rows.length }) }}</span>
              </label>
              <span v-if="entry.rows.length !== entry.group.rows.length" class="spt__gcount">{{ t('sp.group.shown', { shown: entry.rows.length, total: entry.group.rows.length }) }}</span>
              <span class="spt__gops">
                <span v-for="name in entry.group.operators" :key="name" class="spt__chip">{{ name }}</span>
                <span v-if="entry.group.unassigned > 0" class="spt__chip spt__chip--none">{{ t('sp.group.unassigned', { count: entry.group.unassigned }) }}</span>
              </span>
              <el-tag v-if="entry.group.anomaly" size="small" type="warning" effect="plain">&#x26a0; {{ t('sp.group.anomaly') }}</el-tag>
              <span v-if="entry.group.sites.length > 0" class="spt__sites">
                <span class="spt__gcount">{{ t('sp.group.sites') }}</span>
                <button
                  v-for="site in entry.group.sites"
                  :key="site"
                  type="button"
                  class="spt__site"
                  :class="{ 'is-all': siteState(entry, site) === 'all', 'is-some': siteState(entry, site) === 'some' }"
                  :aria-pressed="siteState(entry, site) === 'all'"
                  :disabled="locked"
                  :title="t('sp.group.selectSite', { site, count: siteIds(entry, site).length })"
                  @click="emit('select', siteIds(entry, site), siteState(entry, site) !== 'all')"
                >
                  {{ site }} · {{ siteIds(entry, site).length }}
                </button>
              </span>
            </div>
          </td>
        </tr>
        <tr
          v-for="row in entry.rows"
          :key="row.rowId"
          class="spt__row"
          :class="{
            'spt__row--selected': selection.has(row.rowId),
            'spt__row--current': activeRowId === row.rowId,
            'spt__row--anomaly': rowAnomaly(row, mode),
            'spt__row--grouped': entry.group.multi,
          }"
          @click="setActiveRow(row.rowId)"
        >
          <td class="spt__check" @click.stop>
            <input type="checkbox" :checked="selection.has(row.rowId)" :disabled="locked" :aria-label="t('sp.table.selectRow', { id: row.sku || row.asin || row.sequence || row.rowId })" @change="emit('select', [row.rowId], checked($event))" />
          </td>
          <td class="yfn-mono">{{ row.sequence }}</td>
          <td class="spt__wrap">{{ row.sku }}</td>
          <td class="yfn-mono">{{ row.asin }}</td>
          <td class="yfn-mono">{{ row.parentAsin }}</td>
          <td>{{ row.shop }}</td>
          <td>{{ row.site }}</td>
          <td class="spt__op" :class="{ 'spt__op--conflict': rowAnomaly(row, mode) }">
            <span class="spt__opwrap">
              <span v-if="rowAnomaly(row, mode)" class="spt__warn-mark" aria-hidden="true">&#x26a0;</span>
              <span v-if="row.operatorName.trim() !== ''" class="spt__opname">{{ row.operatorName }}</span>
              <span v-else class="spt__none">{{ t('sp.unassigned') }}</span>
              <select class="spt__assign" :disabled="locked || operators.length === 0" :aria-label="t('sp.assign.rowAria', { id: row.sku || row.asin || row.sequence || row.rowId })" :title="operators.length === 0 ? t('sp.assign.noOperators') : t('sp.assign.rowTitle')" @click.stop @change="onAssign($event, row.rowId)">
                <option value="" selected disabled>{{ t('sp.assign.placeholder') }}</option>
                <option v-for="name in operators" :key="name" :value="name">{{ name }}</option>
              </select>
            </span>
          </td>
          <td class="spt__prev">
            <template v-if="row.previousStatus === 'matched'">
              <span>{{ previousText(row) }}</span>
              <el-tag v-if="previousChanged(row)" size="small" type="info" effect="plain">{{ t('sp.prev.changed') }}</el-tag>
            </template>
            <template v-else-if="row.previousStatus === 'conflict'">
              <el-tag size="small" type="warning" effect="plain">&#x26a0; {{ t('sp.prev.conflict') }}</el-tag>
              <span class="spt__cands" :title="t('sp.prev.candidates')">{{ previousText(row) }}</span>
            </template>
            <span v-else class="spt__none">{{ t('sp.prev.missing') }}</span>
          </td>
          <td class="spt__flags">
            <el-tag v-if="row.skuConflict" size="small" type="danger" effect="plain">&#x26a0; {{ t('sp.flag.sku') }}</el-tag>
            <el-tag v-if="row.asinConflict" size="small" type="danger" effect="plain">&#x26a0; {{ t('sp.flag.asin') }}</el-tag>
          </td>
          <td class="spt__actions" @click.stop>
            <el-button link size="small" :disabled="locked" @click="emit('edit', row.rowId)">{{ t('sp.row.edit') }}</el-button>
            <el-button link size="small" type="danger" :disabled="locked" @click="emit('remove', row.rowId)">{{ t('sp.row.delete') }}</el-button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.spt {
  position: relative;
  max-height: var(--yfn-table-max-h);
  overflow: auto;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
}

.spt:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
}

.spt__table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: var(--yfn-fs-base);
  font-variant-numeric: tabular-nums;
}

.spt__table th,
.spt__table td {
  padding: 3px var(--yfn-table-cell-px);
  border-bottom: 1px solid var(--yfn-table-border);
  border-right: 1px solid var(--yfn-table-cell-divider);
  text-align: left;
  vertical-align: middle;
}

.spt__row td {
  height: 29px;
  box-sizing: border-box;
}

.spt__table th:last-child,
.spt__table td:last-child {
  border-right: 0;
}

.spt__table thead th {
  position: sticky;
  top: 0;
  z-index: 4;
  padding: 7px var(--yfn-table-cell-px);
  background: var(--yfn-table-head-bg);
  border-bottom: 1px solid var(--yfn-table-head-border);
  border-right: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  letter-spacing: var(--yfn-tracking-label);
  color: var(--yfn-table-head-fg);
  white-space: nowrap;
}

.spt__table thead th:last-child {
  border-right: 0;
}

.spt__check {
  width: 34px;
  text-align: center !important;
}

.spt__check input,
.spt__gsel input {
  width: 14px;
  height: 14px;
  accent-color: var(--yfn-brand-600);
  cursor: pointer;
}

.spt__wrap {
  overflow-wrap: anywhere;
  font-weight: var(--yfn-fw-medium);
}

.spt__grp {
  border-bottom: 2px solid var(--yfn-border);
}

.spt__ghead td {
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-table-row-group);
  border-top: 1px solid var(--yfn-border);
  border-right: 0;
  box-shadow: inset 3px 0 0 var(--yfn-brand-600);
}

.spt__ghead--conflict td {
  background: var(--yfn-danger-50);
  box-shadow: inset 3px 0 0 var(--yfn-danger-600);
}

.spt__ghead--anomaly:not(.spt__ghead--conflict) td {
  background: var(--yfn-warning-50);
  box-shadow: inset 3px 0 0 var(--yfn-warning-600);
}

.spt__gbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 12px;
}

.spt__gsel {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.spt__gkey {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.spt__gcount {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.spt__gops,
.spt__sites {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.spt__chip {
  padding: 1px 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-body);
}

.spt__chip--conflict {
  border-color: var(--yfn-danger-border);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
}

.spt__chip--none {
  border-style: dashed;
  color: var(--yfn-text-muted);
}

.spt__site {
  height: 22px;
  padding: 0 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.spt__site:hover:not(:disabled) {
  border-color: var(--yfn-brand-500);
  color: var(--yfn-brand-600);
}

.spt__site:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

.spt__site.is-some {
  border-color: var(--yfn-brand-200);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-700);
}

.spt__site.is-all {
  border-color: var(--yfn-primary-fill);
  background: var(--yfn-primary-fill);
  color: var(--yfn-text-inverse);
}

.spt__site:disabled {
  cursor: not-allowed;
  background: var(--yfn-disabled-bg);
  border-color: var(--yfn-disabled-border);
  color: var(--yfn-text-disabled);
}

.spt__row td {
  background: var(--yfn-table-row-bg);
}

.spt__row:hover td {
  background: var(--yfn-table-row-hover);
}

.spt__row--grouped td:first-child {
  box-shadow: inset 2px 0 0 var(--yfn-border-strong);
}

.spt__row--anomaly td:first-child {
  box-shadow: inset 2px 0 0 var(--yfn-warning-600);
}

.spt__row--selected td {
  background: var(--yfn-table-row-checked);
}

.spt__row--current td,
.spt__row--current:hover td {
  background: var(--yfn-table-row-selected);
}

.spt__row--selected td:first-child,
.spt__row--current td:first-child {
  box-shadow: inset 3px 0 0 var(--yfn-table-row-accent);
}

.spt__op--conflict {
  background: var(--yfn-danger-50) !important;
}

.spt__warn-mark {
  flex: none;
  font-size: 11px;
  line-height: 1;
  color: var(--yfn-danger-600);
}

.spt__opwrap {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.spt__opname {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.spt__op--conflict .spt__opname {
  color: var(--yfn-danger-600);
}

.spt__none {
  color: var(--yfn-vs-missing-fg);
  font-size: var(--yfn-fs-xs);
}

.spt__assign {
  height: 24px;
  max-width: 108px;
  padding: 0 4px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
  color: var(--yfn-text-body);
  transition: var(--yfn-transition-colors);
}

.spt__assign:hover:not(:disabled) {
  border-color: var(--yfn-border-strong);
  background: var(--yfn-surface-panel);
}

.spt__assign:focus-visible {
  outline: none;
  border-color: var(--yfn-brand-600);
  box-shadow: var(--yfn-brand-focus-glow);
}

.spt__assign:disabled {
  cursor: not-allowed;
  background: var(--yfn-disabled-bg);
  border-color: var(--yfn-disabled-border);
  color: var(--yfn-text-disabled);
}

.spt__prev {
  white-space: nowrap;
}

.spt__prev > * + * {
  margin-left: var(--yfn-space-1);
}

.spt__flags {
  white-space: nowrap;
}

.spt__flags > * + * {
  margin-left: var(--yfn-space-1);
}

.spt__actions {
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .spt__site,
  .spt__assign {
    transition: none;
  }
}
</style>
