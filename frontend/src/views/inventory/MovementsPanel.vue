<script setup lang="ts">
// FBA movement events: one row per published source event. Events are never merged or summarised, and
// signs are displayed as received. Event types are shown raw when the source has no label for them.
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchFbaRows, parseMovementRow } from '../../api/inventory'
import FbaReportPeriod from './FbaReportPeriod.vue'
import OptionSelect from '../../components/form/OptionSelect.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import ColumnGroupChooser from '../../components/table/ColumnGroupChooser.vue'
import IdText from '../../components/value/IdText.vue'
import ValueText from '../../components/value/ValueText.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { OptionSet } from '../../types/common'
import type { FbaListResponse, FbaMovementRow, FbaOptions } from '../../types/inventory'
import { isResultStale } from '../../utils/stale'
import './fba.css'
import './fbaWorkspace.css'
import FbaField from './FbaField.vue'
import FbaScopeDesk from './FbaScopeDesk.vue'
import FbaPublicationHeader from './FbaPublicationHeader.vue'
import FbaSheetColumn from './FbaSheetColumn.vue'
import {
  carriedScope,
  emptyExactIdentity,
  hasExactIdentity,
  ledgerBody,
  ledgerChips,
  ledgerCodec,
  parseReferenceIds,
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

const qs = useQueryState(ledgerCodec('movements', props.options.dateLimits, props.options.paging.defaultSize, props.options.modes.movements.sortableFields))
const applied = computed(() => qs.applied.value)
const rows = useRequest(fetchFbaRows('movements', parseMovementRow))

/**
 * One response is displayed at a time. A later response for the same non-pagination scope but a new
 * publication is held back so pages of two publications are never mixed; only an explicit reload from
 * page 1 accepts the new version.
 */
const displayed = shallowRef<FbaListResponse<FbaMovementRow> | null>(null)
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
    void rows.run({ body: ledgerBody('movements', applied.value) })
  },
  { immediate: true },
)

const modeOptions = computed(() => props.options.modes.movements)
const publication = computed(() => rows.phase.value === 'success' ? displayed.value : null)

const presentation = ref<'register' | 'fields'>('register')
const selectedGroups = ref<string[]>(defaultGroupKeys('movements'))
const serverColumns = computed(() => new Set(displayed.value?.columns ?? []))
const published = computed(() => FBA_COLUMNS.movements.filter((column) => serverColumns.value.has(column.key)))
const groups = computed(() => FBA_GROUPS.movements.filter(({ key }) => published.value.some((column) => groupOfColumn('movements', column) === key)))
const visibleColumns = computed(() => published.value.filter((column) => {
  const group = groupOfColumn('movements', column)
  return group === 'identity' || selectedGroups.value.includes(group)
}))
const registerDate = computed(() => published.value.find((column) => column.key === 'reportDate'))
const registerUnits = computed(() => published.value.filter((column) => groupOfColumn('movements', column) === 'quantity'))
const registerProduct = computed(() => ['productName', 'sku', 'warehouse', 'country', 'disposition'].some((key) => serverColumns.value.has(key)))

const chips = computed(() => ledgerChips('movements', applied.value, props.options))
const provisionalChips = computed(() => displayed.value === null || displayedScope.value !== scopeKey(ledgerBody('movements', applied.value)))
const stale = computed(() =>
  qs.isDirty.value || isResultStale(rows.phase.value, rows.dataParams.value, { body: ledgerBody('movements', applied.value) }),
)

const reason = (set: OptionSet | undefined): string | null =>
  set?.state === 'unavailable' ? (set.unavailableReason ?? t('options.unavailable')) : null

const categoryReason = computed<string | null>(() => {
  const capability = modeOptions.value.capabilities.find((entry) => entry.key === 'category')
  return capability && !capability.available ? (capability.unavailableReason ?? t('fba.category.unavailable')) : null
})

// Keep the category limitation in the source notes; it is not an event filter.
const categoryUnavailableText = computed(() =>
  categoryReason.value ? `${categoryReason.value} ${t('fba.category.ledgerHint')}` : t('fba.category.ledgerHint'),
)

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
  [t('fba.note.movements'), categoryUnavailableText.value, ownerNote.value, costsNote.value,
    modeOptions.value.capabilities.find((entry) => entry.key === 'reconciliation' && !entry.available)?.unavailableReason ?? null,
  ].filter((entry): entry is string => entry !== null),
)

/** Reconciliation is a movements capability; the control is not rendered when the source lacks it. */
const reconciliationAvailable = computed(() => {
  const capability = modeOptions.value.capabilities.find((entry) => entry.key === 'reconciliation')
  return capability ? capability.available : false
})

const range = computed(() => ({ start: applied.value.startDate, end: applied.value.endDate }))
const carried = computed(() => carriedScope(applied.value, props.options, 'movements'))
const hasCarry = computed(() => hasExactIdentity(applied.value.exactIdentity))
const emptyTitle = computed(() => (hasCarry.value ? t('fba.empty.exact') : t('fba.empty.covered')))

// Keep the text buffer while typing: a newline must survive until the next exact ID is entered.
const referenceText = ref(qs.draft.value.referenceIds.join('\n'))
watch(qs.draft, (draft) => { referenceText.value = draft.referenceIds.join('\n') })
function editReferences(value: string): void {
  referenceText.value = value
  qs.draft.value.referenceIds = parseReferenceIds(value)
}

function clearCarry(): void {
  qs.patchApplied({ exactIdentity: emptyExactIdentity(), carryRegion: '' })
}

function backToSource(): void {
  void router.push({ name: 'fba-inventory', params: { mode: 'daily' } })
}

function setReconciliation(value: string | number | boolean): void {
  qs.draft.value.reconciliation = String(value) as typeof qs.draft.value.reconciliation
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
  const value = route.query[rowKeyOf('movements')]
  const single = Array.isArray(value) ? value[0] : value
  return typeof single === 'string' && single.length > 0 ? single : null
})

const inspectedRow = computed<FbaMovementRow | null>(
  () => displayed.value?.rows.find((row) => row.rowKey === inspectedKey.value) ?? null,
)

function inspect(row: FbaMovementRow): void {
  if (versionConflict.value) return
  void router.push({ query: { ...route.query, [rowKeyOf('movements')]: row.rowKey } })
}

function closeInspector(): void {
  const query = { ...route.query }
  delete query[rowKeyOf('movements')]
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
  void rows.run({ body: ledgerBody('movements', applied.value) })
}

function reload(): void {
  // An explicit refresh on page 1 accepts a newly published version; deeper pages keep the held page.
  if (applied.value.page <= 1) acceptNext = true
  void rows.run({ body: ledgerBody('movements', applied.value) })
}
</script>

<template>
  <div class="fbw-work">
    <FbaScopeDesk :title="t('fbw.scope.events')" :dirty="qs.isDirty.value" :issues="qs.issues.value" :loading="rows.phase.value === 'loading'"
      @apply="qs.apply" @discard="qs.discard" @reset="qs.reset">
      <section class="fbw-fieldset">
        <h3>{{ t('fbw.scope.evidence') }}</h3>
        <FbaField :label="t('fba.filter.referenceId')">
          <template #default="{ id }"><el-input :id="id" :model-value="referenceText" type="textarea" :rows="2" resize="vertical"
            :placeholder="t('fba.reference.placeholder')" @update:model-value="editReferences" /></template>
        </FbaField>
        <FbaField :label="t('fba.filter.eventType')" :reason="reason(modeOptions.eventTypes)">
          <template #default="{ id }"><OptionSelect :id="id" v-model="qs.draft.value.eventTypes" :option-set="modeOptions.eventTypes ?? null" /></template>
        </FbaField>
        <FbaField v-if="reconciliationAvailable" :label="t('fba.filter.reconciliation')" group-label>
          <template #default="{ labelId }">
            <el-radio-group :model-value="qs.draft.value.reconciliation" :aria-labelledby="labelId" @update:model-value="setReconciliation">
              <el-radio-button value="all">{{ t('fba.reconciliation.all') }}</el-radio-button>
              <el-radio-button value="unreconciled">{{ t('fba.reconciliation.unreconciled') }}</el-radio-button>
            </el-radio-group>
          </template>
        </FbaField>
      </section>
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

    <section v-table-viewport class="fbw-sheet" :aria-label="t('fbw.result.events')">
      <FbaPublicationHeader :title="t('fbw.result.events')" :description="t('fbw.read.events')"
        :meta="publication" :count="publication?.count ?? null" :chips="chips" :provisional="!publication || provisionalChips" :notes="notes" :range="range"
        :carried="carried" :carry-region="applied.carryRegion" :exact="applied.exactIdentity" :back-label="t('fba.back.daily')"
        :loading="rows.phase.value === 'loading'" @reload="reload" @clear-carry="clearCarry" @back-to-source="backToSource" />
      <div class="fbw-tools">
        <div class="fbw-picks" role="group" :aria-label="t('fbw.focus')">
          <button type="button" :aria-pressed="presentation === 'register'" @click="presentation = 'register'">{{ t('fbw.register') }}</button>
          <button type="button" :aria-pressed="presentation === 'fields'" @click="presentation = 'fields'">{{ t('fbw.fields') }}</button>
        </div>
        <ColumnGroupChooser v-if="presentation === 'fields'" :groups="groups" :model-value="selectedGroups.filter((key) => groups.some((group) => group.key === key))" @update:model-value="selectedGroups = $event" />
      </div>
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
        <el-table :key="presentation" class="fb-table" :data="displayed?.rows ?? []" row-key="rowKey" size="small" border highlight-current-row max-height="var(--yfn-table-max-h)">
          <template v-if="presentation === 'register'">
            <FbaSheetColumn v-if="registerDate" :column="registerDate" :pinned="fixed" :sortable="sortFieldFor(registerDate) !== null"
              :arrow="sortArrow(registerDate)" :title="sortTitle(registerDate)" :blocked="versionConflict" @sort="toggleSort" />
            <el-table-column v-if="serverColumns.has('eventType') || serverColumns.has('referenceId')" :label="t('fbw.event.record')" min-width="185">
              <template #default="{ row }">
                <div class="fbw-record">
                  <strong v-if="serverColumns.has('eventType')" class="fb-clip" :title="row.eventType">{{ row.eventType }}</strong>
                  <IdText v-if="serverColumns.has('referenceId')" :value="row.referenceId" :label="t('fba.column.referenceId')" :max="22" icon-copy />
                </div>
              </template>
            </el-table-column>
            <el-table-column v-if="registerUnits.length" :label="t('fbw.event.units')" align="center">
              <FbaSheetColumn v-for="column in registerUnits" :key="column.key" :column="column" :sortable="sortFieldFor(column) !== null"
                :title="sortTitle(column)" :arrow="sortArrow(column)" :blocked="versionConflict" @sort="toggleSort" />
            </el-table-column>
            <el-table-column v-if="registerProduct" :label="t('fbw.event.location')" min-width="230">
              <template #default="{ row }">
                <div class="fbw-record">
                  <strong v-if="serverColumns.has('productName')" class="fb-clip" :title="row.identity.productName"><template v-if="row.identity.productName">{{ row.identity.productName }}</template><ValueText v-else state="null" /></strong>
                  <div class="fbw-record__sub">
                    <IdText v-if="serverColumns.has('sku')" :value="row.identity.sku" label="SKU" :max="18" icon-copy />
                    <span v-if="serverColumns.has('country')">{{ row.identity.country ?? '—' }}</span>
                    <span v-if="serverColumns.has('warehouse')" :title="row.identity.warehouseName">{{ row.identity.warehouseName ?? '—' }}</span>
                    <span v-if="serverColumns.has('disposition')">{{ row.identity.disposition ?? '—' }}</span>
                  </div>
                </div>
              </template>
            </el-table-column>
          </template>
          <template v-else>
            <FbaSheetColumn v-for="column in visibleColumns" :key="column.key" :column="column" :pinned="fixed && column.pinned"
              :sortable="sortFieldFor(column) !== null" :title="sortTitle(column)" :arrow="sortArrow(column)" :blocked="versionConflict" @sort="toggleSort" />
          </template>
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
      mode="movements"
      :row-key="inspectedKey"
      :from-row="inspectedRow"
      :data-version="displayed?.dataVersion ?? null"
      :columns="displayed?.columns ?? []"
      :actions-disabled="versionConflict"
      @close="closeInspector"
    />
  </div>
</template>

<style scoped>
.fbw-record {
  display: grid;
  gap: 1px;
  line-height: 1.35;
  padding: 1px 0;
}

.fbw-record > strong {
  color: var(--yfn-text-primary);
  font-weight: var(--yfn-fw-semibold);
}

.fbw-record__sub {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 6px;
  align-items: baseline;
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
}

.fbw-record__sub span {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
