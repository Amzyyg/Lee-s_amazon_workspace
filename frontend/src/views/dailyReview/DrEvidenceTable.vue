<script setup lang="ts">
// One server evidence table (DrTable) with unit-aware cells: numbers right-aligned in their unit, ratio columns with an
// inline share bar, row state chips and an optional next-level drill button. The row label is the meaningful name sent by the
// server (campaign / group / target / term); technical ids stay inside the row's drill and are never printed as badges.
// A table whose rows carry no label (e.g. the price matrix) has no "Item" column. Every label/note/value is rendered as
// plain text (never HTML); enum codes of known columns are translated. Unknown values stay "—".
import { computed } from 'vue'
import { t } from '../../i18n'
import type { DrTable, DrTableRow } from '../../types/dailyReview'
import DrStateChip from './DrStateChip.vue'
import { associationText, cell, fmtCell, fmtUnit, isNumericUnit, isSharedAssociation, ratioWidth } from './drFormat'
import InfoTip from '../../components/value/InfoTip.vue'
const props = withDefaults(
  defineProps<{
    table: DrTable
    anchorId?: string | null
    variant?: 'list' | 'matrix'
    drillLabel?: string | null
    canDrill?: ((row: DrTableRow) => boolean) | null
    selectedKey?: string | null
    emphasize?: ((row: DrTableRow) => boolean) | null
    /** Chip text shown on emphasised rows (e.g. the unallocated campaign remainder). */
    emphasisLabel?: string | null
    compact?: boolean
  }>(),
  { anchorId: null, variant: 'list', drillLabel: null, canDrill: null, selectedKey: null, emphasize: null, emphasisLabel: null, compact: false },
)
const emit = defineEmits<{ drill: [row: DrTableRow] }>()

const showState = computed(() => props.table.rows.some((row) => row.state !== ''))
const showDrill = computed(() => props.drillLabel !== null && props.table.rows.some((row) => row.drill !== null))
const bars = computed(() => props.variant === 'list')
/** The first column names the row; it is dropped when no row has a name, a note or a search term to show. */
const showLabel = computed(() => props.table.rows.some((row) => row.label.trim() !== '' || (row.note ?? '') !== '' || (row.identity?.searchTerm ?? '') !== ''))
const hasSharedAssociation = computed(() => props.table.rows.some((row) => row.identity !== null && isSharedAssociation(row.identity.association)))

function drillable(row: DrTableRow): boolean {
  if (row.drill === null) return false
  return props.canDrill ? props.canDrill(row) : true
}

const overOne = (value: string | null): boolean => value !== null && Number(value) > 1
</script>

<template>
  <section :id="anchorId ?? undefined" :tabindex="anchorId ? -1 : undefined" class="dr-etable" :class="{ 'dr-etable--compact': compact }" :aria-label="table.title">
    <header class="dr-etable__head">
      <h4 class="dr-etable__title">{{ table.title }} <InfoTip v-if="hasSharedAssociation" :text="t('dr.assoc.hint')" /></h4>
      <span class="bd-chip bd-chip--ghost">{{ t('dr.table.grain', { grain: table.grain }) }}</span>
      <span class="bd-muted">{{ t('dr.table.rows', { count: table.rows.length }) }}</span>
    </header>
    <p v-if="table.note" class="dr-etable__note">{{ table.note }}</p>
    <p v-if="table.rows.length === 0" class="bd-empty">{{ t('dr.table.empty') }}</p>
    <div v-else class="dr-etable__scroll" tabindex="0" :aria-label="t('dr.table.scroll', { title: table.title })">
      <table class="dr-table" :class="`dr-table--${variant}`">
        <thead>
          <tr>
            <th v-if="showLabel" scope="col" class="dr-table__label">{{ t('dr.table.item') }}</th>
            <th v-for="column in table.columns" :key="column.key" scope="col" :class="{ 'dr-table__num': isNumericUnit(column.unit) && variant === 'list' }">
              {{ column.label }}
            </th>
            <th v-if="showState" scope="col">{{ t('dr.table.state') }}</th>
            <th v-if="showDrill" scope="col"><span class="yfn-sr-only">{{ t('dr.table.next') }}</span></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in table.rows"
            :key="row.key"
            :class="{
              'dr-table__row--selected': selectedKey !== null && row.key === selectedKey,
              'dr-table__row--emph': emphasize ? emphasize(row) : false,
              [`dr-table__row--${row.state}`]: row.state !== '',
            }"
          >
            <th v-if="showLabel" scope="row" class="dr-table__label">
              <span class="dr-table__name" :title="row.label">{{ row.label }}</span>
              <span v-if="emphasisLabel && emphasize && emphasize(row)" class="bd-chip bd-chip--warn">{{ emphasisLabel }}</span>
              <span v-if="row.identity && isSharedAssociation(row.identity.association)" class="dr-table__ids">
                <span class="bd-chip bd-chip--warn">{{ associationText(row.identity.association) }}</span>
              </span>
              <span v-if="row.identity?.searchTerm" class="dr-table__term" :title="row.identity.searchTerm">{{ row.identity.searchTerm }}</span>
              <span v-if="row.note" class="dr-table__rownote">{{ row.note }}</span>
            </th>
            <td v-for="column in table.columns" :key="column.key" :class="{ 'dr-table__num': isNumericUnit(column.unit) && variant === 'list' }">
              <template v-if="bars && column.unit === 'ratio' && ratioWidth(cell(row, column.key)) !== null">
                <span class="dr-bar" :title="fmtUnit(cell(row, column.key), column.unit)">
                  <span class="dr-bar__track" aria-hidden="true"><span class="dr-bar__fill" :style="{ width: `${ratioWidth(cell(row, column.key))}%` }" /></span>
                  <span class="yfn-num">{{ fmtUnit(cell(row, column.key), column.unit) }}</span>
                  <span v-if="overOne(cell(row, column.key))" class="dr-bar__over" :title="t('dr.table.overOne')">↑</span>
                </span>
              </template>
              <span v-else :class="{ 'yfn-num': isNumericUnit(column.unit), 'bd-muted': cell(row, column.key) === null }">{{ fmtCell(column.key, cell(row, column.key), column.unit) }}</span>
            </td>
            <td v-if="showState"><DrStateChip v-if="row.state" :state="row.state" kind="row" /></td>
            <td v-if="showDrill">
              <el-button
                v-if="drillable(row)"
                size="small"
                :type="selectedKey !== null && row.key === selectedKey ? 'primary' : 'default'"
                :aria-pressed="selectedKey !== null && row.key === selectedKey ? 'true' : 'false'"
                @click="emit('drill', row)"
              >{{ selectedKey !== null && row.key === selectedKey ? t('dr.table.selected') : drillLabel }}</el-button>
              <span v-else-if="row.drill !== null" class="bd-muted" :title="t('dr.table.noDrillHint')">{{ t('dr.table.noDrill') }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
