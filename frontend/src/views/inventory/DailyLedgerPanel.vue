<script setup lang="ts">
// Daily FBA ledger: one row per report date, country, product, warehouse and disposition.
// Starting and ending balances are daily values and are never summed across dates. Ledger rows carry
// no category code, so the category filter is not offered and the server's reason stays reachable.
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchFbaRows, parseDailyRow } from '../../api/inventory'
import FbaReportPeriod from './FbaReportPeriod.vue'
import OptionSelect from '../../components/form/OptionSelect.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { OptionSet } from '../../types/common'
import type { FbaDailyRow, FbaListResponse, FbaOptions } from '../../types/inventory'
import { isResultStale } from '../../utils/stale'
import './fba.css'
import './fbaWorkspace.css'
import FbaField from './FbaField.vue'
import FbaScopeDesk from './FbaScopeDesk.vue'
import FbaPublicationHeader from './FbaPublicationHeader.vue'
import FbaColumnFocus from './FbaColumnFocus.vue'
import FbaSheetColumn from './FbaSheetColumn.vue'
import {
  carriedScope,
  emptyExactIdentity,
  hasExactIdentity,
  ledgerBody,
  ledgerChips,
  ledgerCodec,
  nextSort,
  rowKeyOf,
  scopeKey,
} from './fbaCodec'
import { defaultGroupKeys, FBA_COLUMNS, FBA_GROUPS, groupOfColumn, isTextualColumn, sortFieldOf, type FbaColumnDef } from './fbaColumns'
import StockRowInspector from './StockRowInspector.vue'

const props = defineProps<{ options: FbaOptions }>()

const route = useRoute()
const router = useRouter()
const bp = useBreakpoint()
const fixed = computed(() => bp.atLeast('md'))

const qs = useQueryState(ledgerCodec('daily', props.options.dateLimits, props.options.paging.defaultSize, props.options.modes.daily.sortableFields))
const applied = computed(() => qs.applied.value)
const rows = useRequest(fetchFbaRows('daily', parseDailyRow))

/**
 * One response is displayed at a time. A later response for the same non-pagination scope but a new
 * publication is held back so pages of two publications are never mixed; only an explicit reload from
 * page 1 accepts the new version.
 */
const displayed = shallowRef<FbaListResponse<FbaDailyRow> | null>(null)
const displayedScope = ref('')
const displayedVersion = ref('')
const versionConflict = ref(false)
let acceptNext = false

watch(rows.data, (next) => {
  const params = rows.dataParams.value
  if (next === null || params === null) return
  const scope = scopeKey(params.body)
  if (acceptNext || scope !== displayedScope.value || next.dataVersion === displayedVersion.value) {
    displayed.value = next
    displayedScope.value = scope
    displayedVersion.value = next.dataVersion
    versionConflict.value = false
    acceptNext = false
    return
  }
  versionConflict.value = true
})

watch(
  [() => JSON.stringify(applied.value), qs.revision],
  () => {
    void rows.run({ body: ledgerBody('daily', applied.value) })
  },
  { immediate: true },
)

const modeOptions = computed(() => props.options.modes.daily)
const publication = computed(() => rows.phase.value === 'success' ? displayed.value : null)

const selectedGroups = ref<string[]>(defaultGroupKeys('daily'))
const serverColumns = computed(() => new Set(displayed.value?.columns ?? []))
const published = computed(() => FBA_COLUMNS.daily.filter((column) => serverColumns.value.has(column.key)))
const groups = computed(() => FBA_GROUPS.daily.filter(({ key }) => published.value.some((column) => groupOfColumn('daily', column) === key)))
const leadingKeys = ['reportDate', 'productName', 'country', 'warehouse', 'disposition']
const lead = computed(() => leadingKeys.flatMap((key) => published.value.filter((column) => column.key === key)))
const measures = computed(() => groups.value.filter(({ key }) => selectedGroups.value.includes(key)).map((group) => ({
  ...group, columns: published.value.filter((column) => groupOfColumn('daily', column) === group.key),
})))
const identifiers = computed(() => published.value.filter((column) => groupOfColumn('daily', column) === 'identity' && !leadingKeys.includes(column.key)))

const chips = computed(() => ledgerChips('daily', applied.value, props.options))
const provisionalChips = computed(() => displayed.value === null || displayedScope.value !== scopeKey(ledgerBody('daily', applied.value)))
const stale = computed(() =>
  qs.isDirty.value || isResultStale(rows.phase.value, rows.dataParams.value, { body: ledgerBody('daily', applied.value) }),
)

const reason = (set: OptionSet | undefined): string | null =>
  set?.state === 'unavailable' ? (set.unavailableReason ?? t('options.unavailable')) : null

const categoryReason = computed<string | null>(() => {
  const capability = modeOptions.value.capabilities.find((entry) => entry.key === 'category')
  return capability && !capability.available ? (capability.unavailableReason ?? t('fba.category.unavailable')) : null
})

// Historical ledger rows have no category; keep the limitation in the sheet's source notes.
const categoryUnavailableText = computed(() =>
  categoryReason.value ? `${categoryReason.value} ${t('fba.category.ledgerHint')}` : t('fba.category.ledgerHint'),
)

/** Ledger rows carry no product manager; the control is not rendered, the reason is stated in the popover. */
const ownerNote = computed<string | null>(() => {
  const capability = modeOptions.value.capabilities.find((entry) => entry.key === 'owner')
  return capability && !capability.available ? capability.unavailableReason : null
})

const costsNote = computed<string | null>(() => {
  const capability = modeOptions.value.capabilities.find((entry) => entry.key === 'costs')
  return capability && !capability.available ? (capability.unavailableReason ?? t('fba.costs.notShown')) : null
})

/** The mode note and the source limitations are static, so they live in the "scope & source" popover. */
const notes = computed<string[]>(() =>
  [t('fba.note.daily'), categoryUnavailableText.value, ownerNote.value, costsNote.value].filter((entry): entry is string => entry !== null),
)

const range = computed(() => ({ start: applied.value.startDate, end: applied.value.endDate }))
const carried = computed(() => carriedScope(applied.value, props.options, 'daily'))
const hasCarry = computed(() => hasExactIdentity(applied.value.exactIdentity))

const emptyTitle = computed(() => (hasCarry.value ? t('fba.empty.exact') : t('fba.empty.covered')))

function clearCarry(): void {
  qs.patchApplied({ exactIdentity: emptyExactIdentity(), carryRegion: '' })
}

function backToSource(): void {
  void router.push({ name: 'fba-inventory', params: { mode: 'current' } })
}

const allowedSort = computed<ReadonlySet<string>>(() => new Set(modeOptions.value.sortableFields))

/** A header sorts only when the server declares the field as sortable for this mode. */
function sortFieldFor(column: FbaColumnDef): string | null {
  const field = sortFieldOf(column)
  return field !== null && allowedSort.value.has(field) ? field : null
}

function sortArrow(column: FbaColumnDef): string {
  const field = sortFieldFor(column)
  const sort = applied.value.sort
  if (field === null || sort === null || sort.field !== field) return '\u2195'
  return sort.direction === 'asc' ? '\u2191' : '\u2193'
}

function sortTitle(column: FbaColumnDef): string {
  const field = sortFieldFor(column)
  if (field === null) return t(column.labelKey)
  const next = nextSort(applied.value.sort, field, isTextualColumn(column))
  if (next === null) return t(column.labelKey)
  return t('ads.sort.title', { label: t(column.labelKey), direction: next.direction === 'asc' ? t('ads.sort.asc') : t('ads.sort.desc') })
}

/** Sorting is server-side only; changing it starts again at page 1. */
function toggleSort(column: FbaColumnDef): void {
  const field = sortFieldFor(column)
  if (field === null || versionConflict.value) return
  qs.patchApplied({ sort: nextSort(applied.value.sort, field, isTextualColumn(column)), page: 1 })
}

const inspectedKey = computed(() => {
  const value = route.query[rowKeyOf('daily')]
  const single = Array.isArray(value) ? value[0] : value
  return typeof single === 'string' && single.length > 0 ? single : null
})

const inspectedRow = computed<FbaDailyRow | null>(
  () => displayed.value?.rows.find((row) => row.rowKey === inspectedKey.value) ?? null,
)

function inspect(row: FbaDailyRow): void {
  if (versionConflict.value) return
  void router.push({ query: { ...route.query, [rowKeyOf('daily')]: row.rowKey } })
}

function closeInspector(): void {
  const query = { ...route.query }
  delete query[rowKeyOf('daily')]
  void router.push({ query })
}

function setPage(value: number): void {
  if (versionConflict.value) return
  qs.patchApplied({ page: value })
}

function setPageSize(value: number): void {
  if (versionConflict.value) return
  qs.patchApplied({ pageSize: value, page: 1 })
}

function reloadFromPageOne(): void {
  acceptNext = true
  qs.patchApplied({ page: 1 })
  void rows.run({ body: ledgerBody('daily', applied.value) })
}

function reload(): void {
  // An explicit refresh on page 1 accepts a newly published version; deeper pages keep the held page.
  if (applied.value.page <= 1) acceptNext = true
  void rows.run({ body: ledgerBody('daily', applied.value) })
}
</script>

<template>
  <div class="fbw-work">
    <FbaScopeDesk :title="t('fbw.scope.ledger')" :dirty="qs.isDirty.value" :issues="qs.issues.value" :loading="rows.phase.value === 'loading'"
      @apply="qs.apply" @discard="qs.discard" @reset="qs.reset">
      <section class="fbw-fieldset">
        <h3>{{ t('fbw.scope.period') }}</h3>
        <FbaField :label="t('filter.dateRange')" group-label>
          <template #default="{ labelId }"><FbaReportPeriod v-model:preset="qs.draft.value.preset" v-model:start="qs.draft.value.startDate"
            v-model:end="qs.draft.value.endDate" role="group" :aria-labelledby="labelId" /></template>
        </FbaField>
        <FbaField :label="t('filter.text')">
          <template #default="{ id }"><el-input :id="id" v-model="qs.draft.value.text" clearable :placeholder="t('fba.text.placeholder')" /></template>
        </FbaField>
      </section>
      <section class="fbw-fieldset">
        <h3>{{ t('fbw.scope.location') }}</h3>
        <FbaField :label="t('fba.filter.country')" :hint="t('fba.country.tooltip')" :reason="reason(modeOptions.countries)">
          <template #default="{ id }"><OptionSelect :id="id" v-model="qs.draft.value.countryIds" :option-set="modeOptions.countries ?? null" /></template>
        </FbaField>
        <FbaField :label="t('fba.filter.warehouse')" :reason="reason(modeOptions.warehouses)">
          <template #default="{ id }"><OptionSelect :id="id" v-model="qs.draft.value.warehouseIds" :option-set="modeOptions.warehouses" /></template>
        </FbaField>
        <FbaField :label="t('fba.filter.disposition')" :reason="reason(modeOptions.dispositions)">
          <template #default="{ id }"><OptionSelect :id="id" v-model="qs.draft.value.dispositionIds" :option-set="modeOptions.dispositions ?? null" /></template>
        </FbaField>
      </section>
    </FbaScopeDesk>

    <section v-table-viewport class="fbw-sheet" :aria-label="t('fbw.result.ledger')">
      <FbaPublicationHeader :title="t('fbw.result.ledger')" :description="t('fbw.read.ledger')"
        :meta="publication" :count="publication?.count ?? null" :chips="chips" :provisional="!publication || provisionalChips" :notes="notes" :range="range"
        :carried="carried" :carry-region="applied.carryRegion" :exact="applied.exactIdentity" :back-label="t('fba.back.current')"
        :loading="rows.phase.value === 'loading'" @reload="reload" @clear-carry="clearCarry" @back-to-source="backToSource" />
      <FbaColumnFocus mode="daily" v-model="selectedGroups" :groups="groups" />
      <StateNotice v-if="versionConflict && rows.phase.value === 'success'" kind="stale" variant="banner" :title="t('fba.version.changed')" :detail="t('fba.version.detail')">
        <template #actions><el-button size="small" @click="reloadFromPageOne">{{ t('fba.version.reload') }}</el-button></template>
      </StateNotice>

      <DataState
        :phase="rows.phase.value"
        :error="rows.error.value"
        :has-data="displayed !== null"
        :is-empty="(displayed?.rows.length ?? 0) === 0"
        :meta="displayed"
        :stale="stale"
        :empty-title="emptyTitle"
        :empty-detail="t('fba.empty.coveredDetail')"
        @retry="rows.retry"
      >
        <el-table class="fb-table" :data="displayed?.rows ?? []" row-key="rowKey" size="small" border highlight-current-row max-height="var(--yfn-table-max-h)">
          <FbaSheetColumn v-for="column in lead" :key="column.key" :column="column" :pinned="fixed && column.pinned"
            :sortable="sortFieldFor(column) !== null" :title="sortTitle(column)" :arrow="sortArrow(column)" :blocked="versionConflict" @sort="toggleSort" />
          <el-table-column v-for="group in measures" :key="group.key" :label="group.key === 'movement' ? t('fbd.ledger.flows') : t(group.labelKey)" align="center" :label-class-name="'fbw-band-' + group.key">
            <FbaSheetColumn v-for="column in group.columns" :key="column.key" :column="column" :sortable="sortFieldFor(column) !== null"
              :title="sortTitle(column)" :arrow="sortArrow(column)" :blocked="versionConflict" @sort="toggleSort" />
          </el-table-column>
          <el-table-column v-if="identifiers.length" :label="t('fba.inspector.identifiers')" align="center">
            <FbaSheetColumn v-for="column in identifiers" :key="column.key" :column="column" :sortable="sortFieldFor(column) !== null"
              :title="sortTitle(column)" :arrow="sortArrow(column)" :blocked="versionConflict" @sort="toggleSort" />
          </el-table-column>
          <el-table-column :label="t('table.actions')" width="64" :fixed="fixed ? 'right' : false">
            <template #default="{ row }">
              <el-button link size="small" :disabled="versionConflict" @click="inspect(row)">{{ t('common.inspect') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </DataState>

      <div v-if="publication && publication.completeness !== 'unavailable'" class="fb-foot">
        <TablePager
          :page="publication.page"
          :page-size="publication.pageSize"
          :count="publication.count"
          :rows-on-page="publication.rows.length"
          :disabled="rows.phase.value === 'loading' || versionConflict"
          @update:page="setPage"
          @update:page-size="setPageSize"
        />
      </div>
    </section>

    <StockRowInspector
      mode="daily"
      :row-key="inspectedKey"
      :from-row="inspectedRow"
      :data-version="displayed?.dataVersion ?? null"
      :columns="displayed?.columns ?? []"
      :actions-disabled="versionConflict"
      @close="closeInspector"
    />
  </div>
</template>
