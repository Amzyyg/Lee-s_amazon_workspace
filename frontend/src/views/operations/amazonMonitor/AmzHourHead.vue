<script setup lang="ts">
// The 24 hour header cells shared by both keyword grids (fixed ASIN and fixed keyword). Every hour is a selection button
// (explicit hour 0 included) showing its stored result count; a missing hour is hatched ("no synced record", never 0) and
// a partial hour is flagged. Arrow / Home / End move focus across hours, Enter / Space (native click) selects.
import { t } from '../../../i18n'
import { hourLabel, type HourColumn } from './amazonMonitorModel'

const props = defineProps<{ columns: HourColumn[]; selectedHour: number | null }>()
const emit = defineEmits<{ hour: [hour: number] }>()

function columnTitle(column: HourColumn): string {
  if (column.state === 'missing') return t('amz.kw.hour.missing', { hour: hourLabel(column.hour) })
  const count = t('amz.kw.hour.count', { hour: hourLabel(column.hour), count: column.resultCount ?? 0 })
  return column.state === 'partial' ? `${count} · ${t('amz.kw.hour.partial')}` : count
}
function isTabStop(hour: number): boolean {
  return props.selectedHour === null ? hour === 0 : hour === props.selectedHour
}
function onKey(event: KeyboardEvent, index: number): void {
  const last = props.columns.length - 1
  const next = event.key === 'ArrowRight' ? Math.min(last, index + 1) : event.key === 'ArrowLeft' ? Math.max(0, index - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1
  if (next < 0) return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement | null)?.closest('tr')?.querySelectorAll<HTMLButtonElement>('[data-amz-hour]')[next]?.focus()
}
</script>

<template>
  <th
    v-for="(column, index) in columns"
    :key="column.hour"
    scope="col"
    class="hh"
    :class="[`hh--${column.state}`, { 'hh--sel': column.hour === selectedHour }]"
  >
    <button
      type="button"
      class="hh__btn"
      :data-amz-hour="column.hour"
      :aria-pressed="column.hour === selectedHour"
      :aria-label="columnTitle(column)"
      :title="columnTitle(column)"
      :tabindex="isTabStop(column.hour) ? 0 : -1"
      @click="emit('hour', column.hour)"
      @keydown="onKey($event, index)"
    >
      <span class="hh__h">{{ String(column.hour).padStart(2, '0') }}</span>
      <span class="hh__c">{{ column.resultCount === null ? '—' : column.resultCount }}</span>
      <span v-if="column.state === 'partial'" class="hh__flag" aria-hidden="true">!</span>
    </button>
  </th>
</template>

<style scoped>
.hh { position: sticky; top: 0; z-index: 2; padding: 0 !important; background: var(--yfn-table-head-bg); border-bottom: 1px solid var(--yfn-table-head-border); border-left: 1px solid var(--yfn-table-cell-divider); text-align: center; }
.hh__btn { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; min-height: 36px; padding: 2px 0; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.hh__btn:hover { background: var(--yfn-table-row-hover); }
.hh__btn:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring-inset); }
.hh__h { color: var(--yfn-table-head-fg); font-size: 11.5px; font-weight: var(--yfn-fw-semibold); font-variant-numeric: tabular-nums; }
.hh__c { color: var(--yfn-text-muted); font-size: 9.5px; font-variant-numeric: tabular-nums; }
.hh__flag { position: absolute; top: 2px; right: 3px; color: var(--yfn-warning-600); font-size: 9px; font-weight: 800; }
.hh--missing { background: repeating-linear-gradient(45deg, var(--yfn-surface-subtle), var(--yfn-surface-subtle) 3px, var(--yfn-gray-100) 3px, var(--yfn-gray-100) 6px); }
.hh--missing .hh__h { color: var(--yfn-text-muted); font-weight: var(--yfn-fw-medium); }
.hh--partial { box-shadow: inset 0 -2px 0 var(--yfn-warning-600); }
.hh--sel { background: var(--yfn-brand-600) !important; }
.hh--sel .hh__btn:hover { background: transparent; }
.hh--sel .hh__h, .hh--sel .hh__c, .hh--sel .hh__flag { color: var(--yfn-text-inverse); }
</style>
