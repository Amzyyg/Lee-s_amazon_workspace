<script setup lang="ts">
// Screening table of one exact shop and day: one row per returned ASIN, grouped columns (verdict / sales / profit / ads /
// planning / data quality) chosen with the shared column chooser. Filtering, sorting and paging are LOCAL to the returned
// cohort; when the server truncated the cohort that limit is stated and no global total is pretended.
import { computed, ref, watch } from 'vue'
import ColumnGroupChooser from '../../components/table/ColumnGroupChooser.vue'
import TablePager from '../../components/table/TablePager.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import { DR_COMPARISONS, DR_PROFIT_STATES, DR_SALES_STATES, type DrSummary } from '../../types/dailyReview'
import { fmtPct, fmtRate } from '../diagnostics/diagnosticsFormat'
import BdThumb from '../diagnostics/BdThumb.vue'
import { DR_DEFAULT_GROUPS, DR_SCREEN_COLUMNS, DR_SCREEN_GROUPS, sortRows, type DrScreenColumn } from './drColumns'
import { COMPARISON_ARROW, comparisonText, comparisonTone, coverageText, fmt, planStateText, profitStateText, salesStateText } from './drFormat'

const props = defineProps<{ rows: readonly DrSummary[]; totalRows: number; truncated: boolean; selected: string | null; unit: string | null }>()
const emit = defineEmits<{ open: [asin: string] }>()

const bp = useBreakpoint()
const fixed = computed(() => bp.atLeast('sm'))
const groups = ref<string[]>([...DR_DEFAULT_GROUPS])
const columns = computed(() => DR_SCREEN_COLUMNS.filter((column) => groups.value.includes(column.group)))

const search = ref('')
const salesFilter = ref<string>('')
const profitFilter = ref<string>('')
const cvrFilter = ref<string>('')
const sortKey = ref<string | null>(null)
const sortDir = ref<'asc' | 'desc'>('desc')
const page = ref(1)
const pageSize = ref(50)

const filtered = computed(() => {
  const needle = search.value.trim().toUpperCase()
  return props.rows.filter((row) =>
    (needle === '' || row.asin.toUpperCase().includes(needle) || (row.title ?? '').toUpperCase().includes(needle)) &&
    (salesFilter.value === '' || row.salesState === salesFilter.value) &&
    (profitFilter.value === '' || row.profitState === profitFilter.value) &&
    (cvrFilter.value === '' || row.cvrComparison === cvrFilter.value))
})
const sortColumn = computed<DrScreenColumn | null>(() => DR_SCREEN_COLUMNS.find((column) => column.key === sortKey.value) ?? null)
const sorted = computed(() => sortRows(filtered.value, sortColumn.value, sortDir.value))
const paged = computed(() => sorted.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
watch([search, salesFilter, profitFilter, cvrFilter, pageSize, () => props.rows], () => {
  page.value = 1
})

function onSort({ prop, order }: { prop: string | null; order: 'ascending' | 'descending' | null }): void {
  if (prop === null || order === null) {
    sortKey.value = null
    return
  }
  sortKey.value = prop
  sortDir.value = order === 'ascending' ? 'asc' : 'desc'
}

function display(column: DrScreenColumn, row: DrSummary): string {
  const value = column.get(row)
  switch (column.kind) {
    case 'money': {
      const formatted = fmt(value as string | null, 'money')
      return column.key.startsWith('netProfit') && value !== null && Number(value) < 0 ? `▼ ${formatted}` : formatted
    }
    case 'count': return fmt(value as string | null, 'count')
    case 'ratio': return fmtPct(value as number | null)
    case 'rate': return fmtRate(value as number | null)
    case 'sales': {
      const s = String(value)
      const g = s === 'normal' ? '▲ ' : s === 'low' ? '⚠ ' : ''
      return `${g}${salesStateText(s)}`
    }
    case 'profit': {
      const p = String(value)
      const g = p === 'profit' ? '▲ ' : p === 'loss' ? '⚠ ' : p === 'breakeven' ? '■ ' : ''
      return `${g}${profitStateText(p)}`
    }
    case 'cmp': return `${COMPARISON_ARROW[String(value)] ?? ''} ${comparisonText(String(value))}`
    case 'coverage': return value === null ? '—' : coverageText(String(value))
    case 'plan': return value === null ? '—' : planStateText(String(value))
    default: return value === null ? '—' : String(value)
  }
}
function toneOf(column: DrScreenColumn, row: DrSummary): string {
  const value = String(column.get(row))
  if (column.kind === 'sales') return value === 'normal' ? 'good' : value === 'low' ? 'bad' : 'muted'
  if (column.kind === 'profit') return value === 'profit' ? 'good' : value === 'loss' ? 'bad' : value === 'breakeven' ? 'neutral' : 'muted'
  if (column.kind === 'cmp') return column.key === 'priceCmp' ? (value === 'unknown' ? 'muted' : 'neutral') : comparisonTone(value, true)
  if (column.kind === 'money' && column.key.startsWith('netProfit')) return Number(column.get(row)) < 0 ? 'bad' : ''
  return ''
}
const numeric = (column: DrScreenColumn): boolean => column.kind === 'money' || column.kind === 'count' || column.kind === 'ratio' || column.kind === 'rate'
/** Compact columns: the declared widths are generous, the screening table is read as a dense list. */
const colWidth = (column: DrScreenColumn): number => Math.max(60, Math.round(column.width * 0.72))
const rowClass = ({ row }: { row: DrSummary }): string => (row.asin === props.selected ? 'dr-row--selected' : '')
</script>

<template>
  <section class="dr-screen" :aria-label="t('dr.screen.label')">
    <header class="dr-screen__head">
      <div class="dr-screen__head-main">
        <h2 class="bd-panel__title">{{ t('dr.screen.label') }}</h2>
        <span class="bd-chip bd-chip--scope dr-screen__count">{{ t('dr.screen.count', { shown: filtered.length, returned: rows.length, total: totalRows }) }}</span>
        <span v-if="truncated" class="bd-chip bd-chip--warn" role="note">{{ t('dr.screen.truncated', { returned: rows.length, total: totalRows }) }}</span>
      </div>
      <div class="dr-screen__tools">
        <ColumnGroupChooser v-model="groups" :groups="DR_SCREEN_GROUPS" />
      </div>
    </header>
    <div class="dr-screen__bar">
      <el-input v-model="search" size="small" clearable class="dr-screen__search" :placeholder="t('dr.screen.search')" :aria-label="t('dr.screen.search')" />
      <el-select v-model="salesFilter" size="small" clearable class="dr-screen__filter" :placeholder="t('dr.col.salesState')" :aria-label="t('dr.col.salesState')">
        <el-option v-for="state in DR_SALES_STATES" :key="state" :value="state" :label="salesStateText(state)" />
      </el-select>
      <el-select v-model="profitFilter" size="small" clearable class="dr-screen__filter" :placeholder="t('dr.col.profitState')" :aria-label="t('dr.col.profitState')">
        <el-option v-for="state in DR_PROFIT_STATES" :key="state" :value="state" :label="profitStateText(state)" />
      </el-select>
      <el-select v-model="cvrFilter" size="small" clearable class="dr-screen__filter" :placeholder="t('dr.col.cvrCmp')" :aria-label="t('dr.col.cvrCmp')">
        <el-option v-for="state in DR_COMPARISONS" :key="state" :value="state" :label="comparisonText(state)" />
      </el-select>
    </div>

    <el-table
      :data="paged"
      row-key="asin"
      size="small"
      border
      max-height="var(--yfn-table-max-h)"
      class="dr-screen__table"
      :row-class-name="rowClass"
      :empty-text="t('dr.screen.empty')"
      @sort-change="onSort"
      @row-click="(row: DrSummary) => emit('open', row.asin)"
    >
      <el-table-column :fixed="fixed ? 'left' : false" :label="t('dr.col.asin')" min-width="176">
        <template #default="{ row }">
          <span class="dr-screen__id">
            <BdThumb :url="row.imageUrl" :asin="row.asin" />
            <span class="yfn-cell-stack">
              <button type="button" class="bd-link dr-screen__asin" :aria-current="row.asin === selected ? 'true' : undefined" @click.stop="emit('open', row.asin)">{{ row.asin }}</button>
              <span class="dr-screen__title" :title="row.title ?? undefined">{{ row.title ?? t('dr.screen.noTitle') }}</span>
            </span>
          </span>
        </template>
      </el-table-column>
      <el-table-column
        v-for="column in columns"
        :key="column.key"
        :prop="column.key"
        :label="t(column.labelKey)"
        :min-width="colWidth(column)"
        :align="numeric(column) ? 'right' : 'left'"
        sortable="custom"
      >
        <template #default="{ row }">
          <span :class="[numeric(column) ? 'yfn-num' : '', toneOf(column, row) ? `bd-tone--${toneOf(column, row)}` : '', column.get(row) === null ? 'bd-muted' : '']">{{ display(column, row) }}</span>
        </template>
      </el-table-column>
    </el-table>
    <footer class="dr-screen__foot">
      <p v-if="unit" class="bd-muted">{{ t('dr.screen.unit', { unit }) }}</p>
      <TablePager v-model:page="page" v-model:page-size="pageSize" :count="filtered.length" :rows-on-page="paged.length" :count-text="t('dr.screen.pagerCount', { count: filtered.length })" />
    </footer>
  </section>
</template>
