<script setup lang="ts">
// Current FBA stock: one row per product and warehouse at the latest published snapshot.
// Rows are never summed across snapshots or sources, and region (EU/UK) is never a ledger country.
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchFbaRows, parseCurrentRow } from '../../api/inventory'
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
import type { FbaCategoryOption, FbaCurrentRow, FbaListResponse, FbaOptions } from '../../types/inventory'
import { isResultStale } from '../../utils/stale'
import './fba.css'
import './fbaWorkspace.css'
import FbaField from './FbaField.vue'
import FbaScopeDesk from './FbaScopeDesk.vue'
import FbaPublicationHeader from './FbaPublicationHeader.vue'
import FbaColumnFocus from './FbaColumnFocus.vue'
import FbaSheetColumn from './FbaSheetColumn.vue'
import {
  currentBody,
  currentChips,
  currentCodec,
  FBA_STOCK_PRESENCE,
  rowKeyOf,
  scopeKey,
  nextSort,
} from './fbaCodec'
import { defaultGroupKeys, FBA_COLUMNS, FBA_GROUPS, groupOfColumn, isTextualColumn, sortFieldOf, type FbaColumnDef } from './fbaColumns'
import StockRowInspector from './StockRowInspector.vue'

const props = defineProps<{ options: FbaOptions }>()

const route = useRoute()
const router = useRouter()
const bp = useBreakpoint()
const fixed = computed(() => bp.atLeast('md'))

const qs = useQueryState(currentCodec(props.options.paging.defaultSize, props.options.modes.current.sortableFields))
const applied = computed(() => qs.applied.value)
const rows = useRequest(fetchFbaRows('current', parseCurrentRow))

/**
 * The table only ever shows one response. A response for the same non-pagination scope but a different
 * publication is held back: pages of two publications are never mixed, and only an explicit reload from
 * page 1 accepts the new version.
 */
const displayed = shallowRef<FbaListResponse<FbaCurrentRow> | null>(null)
const displayedScope = ref('')
const displayedVersion = ref('')
const versionConflict = ref(false)
let acceptNext = false

watch(rows.data, (next) => {
  const params = rows.dataParams.value
  if (next === null || params === null) return
  const scope = scopeKey(params.body)
  const sameScope = scope === displayedScope.value
  if (acceptNext || !sameScope || next.dataVersion === displayedVersion.value) {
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
    void rows.run({ body: currentBody(applied.value) })
  },
  { immediate: true },
)

const modeOptions = computed(() => props.options.modes.current)
const publication = computed(() => rows.phase.value === 'success' ? displayed.value : null)

const selectedGroups = ref<string[]>(defaultGroupKeys('current'))
const serverColumns = computed<ReadonlySet<string>>(() => new Set(displayed.value?.columns ?? []))
const groups = computed(() => FBA_GROUPS.current.filter(({ key }) =>
  FBA_COLUMNS.current.some((column) => groupOfColumn('current', column) === key && serverColumns.value.has(column.key)),
))
// Put the active measures next to the position they describe. All exact ID columns remain in the sheet.
const visibleColumns = computed(() => {
  const fields = FBA_COLUMNS.current.filter((column) => serverColumns.value.has(column.key))
  const lead = ['image', 'productName', 'sku', 'region', 'warehouse']
  return [
    ...fields.filter((column) => lead.includes(column.key)),
    ...fields.filter((column) => selectedGroups.value.includes(groupOfColumn('current', column))),
    ...fields.filter((column) => groupOfColumn('current', column) === 'identity' && !lead.includes(column.key)),
  ]
})

const chips = computed(() => currentChips(applied.value, props.options))
const provisionalChips = computed(() => displayed.value === null || displayedScope.value !== scopeKey(currentBody(applied.value)))
const stale = computed(() => qs.isDirty.value || isResultStale(rows.phase.value, rows.dataParams.value, { body: currentBody(applied.value) }))

function reason(set: OptionSet | undefined): string | null {
  return set?.state === 'unavailable' ? (set.unavailableReason ?? t('options.unavailable')) : null
}

/** Cost values carry no currency in this source, so the page states the limitation instead of showing numbers. */
const costsNote = computed<string | null>(() => {
  const capability = modeOptions.value.capabilities.find((entry) => entry.key === 'costs')
  return capability && !capability.available ? (capability.unavailableReason ?? t('fba.costs.notShown')) : null
})

/** The mode note and the source limitations are static, so they live in the "scope & source" popover. */
const notes = computed<string[]>(() => [t('fba.note.current'), costsNote.value].filter((entry): entry is string => entry !== null))

const categorySet = computed(() => modeOptions.value.categories)
const categoryReason = computed<string | null>(() => {
  const capability = modeOptions.value.capabilities.find((entry) => entry.key === 'category')
  if (capability && !capability.available) return capability.unavailableReason ?? t('fba.category.unavailable')
  if (categorySet.value?.state !== 'available') return categorySet.value?.unavailableReason ?? t('fba.category.unavailable')
  return null
})

interface CategoryNode {
  value: string
  label: string
  children: CategoryNode[]
}

/** Labels are the server's `code-name`; an inactive (or unknown-state) node is marked and stays selectable. */
function categoryLabel(option: FbaCategoryOption): string {
  if (!option.state || option.state === 'Active') return option.label
  const state = option.state.toLowerCase() === 'inactive' ? t('fba.category.inactive') : option.state
  return `${option.label} · ${state}`
}

const categoryTree = computed<CategoryNode[]>(() => {
  const options = categorySet.value?.options ?? []
  const nodes = new Map<string, CategoryNode>()
  for (const option of options) nodes.set(option.id, { value: option.id, label: categoryLabel(option), children: [] })
  const roots: CategoryNode[] = []
  for (const option of options) {
    const node = nodes.get(option.id)
    if (!node) continue
    const parent = option.parentCode ? nodes.get(option.parentCode) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return roots
})

function onCategory(value: unknown): void {
  qs.draft.value.categoryIds = Array.isArray(value) ? value.map(String) : []
}

function setPresence(value: string | number | boolean): void {
  qs.draft.value.stockPresence = String(value) as typeof qs.draft.value.stockPresence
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
  const value = route.query[rowKeyOf('current')]
  const single = Array.isArray(value) ? value[0] : value
  return typeof single === 'string' && single.length > 0 ? single : null
})

const inspectedRow = computed<FbaCurrentRow | null>(
  () => displayed.value?.rows.find((row) => row.rowKey === inspectedKey.value) ?? null,
)

function inspect(row: FbaCurrentRow): void {
  if (versionConflict.value) return
  void router.push({ query: { ...route.query, [rowKeyOf('current')]: row.rowKey } })
}

function closeInspector(): void {
  const query = { ...route.query }
  delete query[rowKeyOf('current')]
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
  void rows.run({ body: currentBody({ ...applied.value, page: 1 }) })
}

function reload(): void {
  // An explicit refresh on page 1 accepts a newly published version; deeper pages keep the held page.
  if (applied.value.page <= 1) acceptNext = true
  void rows.run({ body: currentBody(applied.value) })
}
</script>

<template>
  <div class="fbw-work">
    <FbaScopeDesk :title="t('fbw.scope.stock')" :dirty="qs.isDirty.value" :issues="qs.issues.value" :loading="rows.phase.value === 'loading'"
      @apply="qs.apply" @discard="qs.discard" @reset="qs.reset">
      <section class="fbw-fieldset">
        <h3>{{ t('fbw.scope.location') }}</h3>
        <FbaField :label="t('fba.filter.region')" :hint="t('fba.region.tooltip')" :reason="reason(modeOptions.regions)">
          <template #default="{ id }"><OptionSelect :id="id" v-model="qs.draft.value.regionIds" :option-set="modeOptions.regions ?? null" /></template>
        </FbaField>
        <FbaField :label="t('fba.filter.warehouse')" :reason="reason(modeOptions.warehouses)">
          <template #default="{ id }"><OptionSelect :id="id" v-model="qs.draft.value.warehouseIds" :option-set="modeOptions.warehouses" /></template>
        </FbaField>
        <FbaField :label="t('fba.filter.stockPresence')">
          <template #default="{ id }">
            <el-select :id="id" :model-value="qs.draft.value.stockPresence" @update:model-value="setPresence">
              <el-option v-for="presence in FBA_STOCK_PRESENCE" :key="presence" :value="presence" :label="t(`fba.stock.${presence}`)" />
            </el-select>
          </template>
        </FbaField>
      </section>
      <section class="fbw-fieldset">
        <h3>{{ t('fbw.scope.product') }}</h3>
        <FbaField :label="t('filter.text')">
          <template #default="{ id }"><el-input :id="id" v-model="qs.draft.value.text" clearable :placeholder="t('fba.text.placeholder')" /></template>
        </FbaField>
        <FbaField :label="t('fba.filter.category')" :reason="categoryReason" :hint="t('fba.category.treeHint')">
          <template #default="{ id }">
            <el-tree-select :id="id" :model-value="qs.draft.value.categoryIds" :data="categoryTree" :props="{ label: 'label', children: 'children' }"
              node-key="value" multiple show-checkbox check-strictly filterable clearable collapse-tags collapse-tags-tooltip
              :render-after-expand="false" :disabled="categoryReason !== null" :placeholder="t('fba.category.placeholder')" @update:model-value="onCategory" />
          </template>
        </FbaField>
        <FbaField :label="t('fba.filter.productManager')" :reason="reason(modeOptions.owners)">
          <template #default="{ id }"><OptionSelect :id="id" v-model="qs.draft.value.ownerIds" :option-set="modeOptions.owners ?? null" /></template>
        </FbaField>
      </section>
    </FbaScopeDesk>

    <section v-table-viewport class="fbw-sheet" :aria-label="t('fbw.result.stock')">
      <FbaPublicationHeader :title="t('fbw.result.stock')" :description="t('fbw.read.stock')"
        :meta="publication" :count="publication?.count ?? null" :chips="chips" :provisional="!publication || provisionalChips"
        :notes="notes" :loading="rows.phase.value === 'loading'" @reload="reload" />
      <FbaColumnFocus mode="current" v-model="selectedGroups" :groups="groups" />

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
        :empty-title="t('fba.empty.current')"
        @retry="rows.retry"
      >
        <el-table class="fb-table" :data="displayed?.rows ?? []" row-key="rowKey" size="small" border max-height="var(--yfn-table-max-h)">
          <FbaSheetColumn v-for="column in visibleColumns" :key="column.key" :column="column" :brand-published="serverColumns.has('brand')"
            :pinned="fixed && column.pinned" :sortable="sortFieldFor(column) !== null" :arrow="sortArrow(column)" :title="sortTitle(column)"
            :blocked="versionConflict" @sort="toggleSort" />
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
      mode="current"
      :row-key="inspectedKey"
      :from-row="inspectedRow"
      :data-version="displayed?.dataVersion ?? null"
      :columns="displayed?.columns ?? []"
      :actions-disabled="versionConflict"
      @close="closeInspector"
    />
  </div>
</template>
