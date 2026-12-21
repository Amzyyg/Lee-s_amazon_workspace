<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchDomesticRows, fetchDomesticSkuGroups } from '../../api/domesticInventory'
import type { ReconciliationKey, ReconciliationRow } from '../../api/inventoryReconciliation'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import ColumnGroupChooser from '../../components/table/ColumnGroupChooser.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { SortSpec } from '../../types/common'
import type { DomesticOptions, DomesticQueryBody, DomesticRow, DomesticSkuGroup } from '../../types/domesticInventory'
import { formatCount } from '../../utils/format'
import { isResultStale } from '../../utils/stale'
import DomesticFilters from './DomesticFilters.vue'
import DomesticRowInspector from './DomesticRowInspector.vue'
import DomesticSkuTable from './DomesticSkuTable.vue'
import DomesticTransitTable from './DomesticTransitTable.vue'
import { DOMESTIC_ROW_KEY, domesticBody, domesticCodec, type DomesticView } from './domesticCodec'
import {
  DOMESTIC_GROUPS,
  DOMESTIC_SKU_COLUMNS,
  defaultDomesticGroupKeys,
  groupOfDomesticColumn,
  isDomesticObservedColumn,
} from './domesticColumns'
import {
  dedupeReconciliationKeys,
  formatDomesticDigits,
  isPositiveDomesticDecimal,
  reconciliationKeyOfRow,
  reconciliationKeyOfSkuGroup,
  summarizeDomesticPageByUnit,
  type DomesticDecimalSum,
  type DomesticUnitBucketSummary,
} from './domesticSkuRows'
import { FBA_IDENTITY_GROUP } from './fbaColumns'
import { useDomesticSnapshot } from './useDomesticSnapshot'
import { useInventoryReconciliation } from './useInventoryReconciliation'

const props = defineProps<{ view: DomesticView; options: DomesticOptions }>()
const route = useRoute()
const router = useRouter()
const bp = useBreakpoint()
const compact = computed(() => bp.below('md'))
const filterOpen = ref(false)
watch(compact, narrow => { if (!narrow) filterOpen.value = false })

// The route keys this component by grain. Neither a child selection nor t.row is in the query body.
const sortable = props.view === 'sku' ? props.options.skuSortableFields : props.options.sortableFields
const qs = useQueryState(domesticCodec(props.options.paging.defaultSize, sortable))
const applied = qs.applied
const body = computed(() => domesticBody(applied.value))
const rows = useRequest(async (params: { body: DomesticQueryBody }, signal: AbortSignal) => {
  // Local discriminant, not a wire field: the two page types never share a row interpretation.
  if (props.view === 'sku') return { ...await fetchDomesticSkuGroups(params, signal), view: 'sku' as const }
  return { ...await fetchDomesticRows(params, signal), view: 'warehouse' as const }
})
const { displayed, versionConflict, acceptNext } = useDomesticSnapshot(rows)
watch([() => JSON.stringify(body.value), qs.revision], () => { void rows.run({ body: body.value }) }, { immediate: true })

const loading = computed(() => rows.phase.value === 'loading')
const page = computed(() => rows.phase.value === 'success' ? displayed.value : null)
const stale = computed(() => qs.isDirty.value || isResultStale(rows.phase.value, rows.dataParams.value, { body: body.value }))

const reconciliationKeys = computed<ReconciliationKey[]>(() => {
  const current = page.value
  if (!current || !current.rows.length) return []
  if (current.view === 'sku') return dedupeReconciliationKeys(current.rows.map(reconciliationKeyOfSkuGroup))
  return dedupeReconciliationKeys(current.rows.map(reconciliationKeyOfRow))
})
const recon = useInventoryReconciliation('domestic', () => props.view, () => reconciliationKeys.value)
function findSkuRecon(group: DomesticSkuGroup): ReconciliationRow | undefined {
  const key = reconciliationKeyOfSkuGroup(group)
  return key ? recon.find(key) : undefined
}
function findRowRecon(row: DomesticRow): ReconciliationRow | undefined {
  const key = reconciliationKeyOfRow(row)
  return key ? recon.find(key) : undefined
}

const unitBuckets = computed<DomesticUnitBucketSummary[]>(() => {
  const current = page.value
  if (!current || !current.rows.length) return []
  return summarizeDomesticPageByUnit(current, recon.find, applied.value)
})
const selectedUnitKey = ref<string | null>(null)
const activeUnit = computed<DomesticUnitBucketSummary | null>(() => {
  const list = unitBuckets.value
  if (!list.length) return null
  return list.find(b => b.key === selectedUnitKey.value) ?? list[0] ?? null
})
function unitTabLabel(b: DomesticUnitBucketSummary): string {
  if (b.kind === 'missing') return t('domestic.ws.unitMissingTab', { count: b.itemCount })
  if (b.kind === 'mixed') return t('domestic.ws.unitMixedTab', { count: b.itemCount })
  return t('domestic.ws.unitCountTab', { unit: b.unit ?? '', count: b.itemCount })
}
function fmtSum(s: DomesticDecimalSum): string {
  return formatDomesticDigits(s.sum) ?? t('value.unknown')
}

const countText = computed(() => {
  const count = formatCount(page.value?.count ?? null)
  return count === null ? t('provenance.countUnavailable') : t(props.view === 'sku' ? 'domestic.ws.groupCount' : 'domestic.ws.recordCount', { count })
})
const filterProps = computed(() => ({ options: props.options, draft: qs.draft.value, dirty: qs.isDirty.value, issues: qs.issues.value, loading: loading.value }))
function apply(): void { if (qs.apply()) filterOpen.value = false }

const selectedGroups = ref(defaultDomesticGroupKeys())
const published = computed(() => new Set(page.value?.columns ?? props.options.columns))
const availableColumns = computed(() =>
  DOMESTIC_SKU_COLUMNS.filter(col => isDomesticObservedColumn(col) || published.value.has(col.key)),
)
const groups = computed(() => DOMESTIC_GROUPS
  .filter(g => availableColumns.value.some(c => groupOfDomesticColumn(c) === g.key))
  .map(g => {
    if (g.key === 'snapshot') return { ...g, labelKey: props.view === 'sku' ? 'domestic.ws.childTimes' as const : 'domestic.ws.sourceTimes' as const }
    if (g.key === 'classification' && props.view === 'sku') return { ...g, labelKey: 'domestic.ws.childClassification' as const }
    return g
  }))
const chosen = computed({
  get: () => selectedGroups.value.filter(key => groups.value.some(g => key === g.key)),
  set: (keys: string[]) => { selectedGroups.value = keys },
})
const columns = computed(() => availableColumns.value.filter(col => {
  const group = groupOfDomesticColumn(col)
  return group === FBA_IDENTITY_GROUP || chosen.value.includes(group)
}))

function sort(next: SortSpec | null): void {
  if (!versionConflict.value && (!next || sortable.includes(next.field))) qs.patchApplied({ sort: next, page: 1 })
}
function setPage(value: number): void { if (!loading.value && !versionConflict.value) qs.patchApplied({ page: value }) }
function setSize(value: number): void { if (!loading.value && !versionConflict.value) qs.patchApplied({ pageSize: value, page: 1 }) }
function refresh(): void {
  if (applied.value.page === 1) acceptNext()
  void rows.run({ body: body.value })
  if (recon.error.value) recon.retry()
}
function reloadFromPageOne(): void {
  if (applied.value.page === 1) { refresh(); return }
  acceptNext()
  qs.patchApplied({ page: 1 }) // The applied-query watcher performs the one request.
}
const skuTable = ref<{ findWarehouseReconciliation: (row: DomesticRow) => ReconciliationRow | undefined } | null>(null)
const inspectedKey = computed(() => {
  const entry = route.query[DOMESTIC_ROW_KEY]
  const key = Array.isArray(entry) ? entry[0] : entry
  return typeof key === 'string' && key.length > 0 ? key : null
})
const inspectedRow = computed(() => {
  const key = inspectedKey.value, source = page.value
  if (!key || !source) return null
  if (source.view === 'warehouse') return source.rows.find(r => r.rowKey === key) ?? null
  for (const group of source.rows) {
    const record = group.warehouses.find(r => r.rowKey === key)
    if (record) return record
  }
  return null
})
const inspectedRowRecon = computed(() => {
  const row = inspectedRow.value
  if (!row) return undefined
  return props.view === 'sku' ? skuTable.value?.findWarehouseReconciliation(row) : findRowRecon(row)
})
function inspect(row: DomesticRow): void {
  if (!versionConflict.value) void router.push({ query: { ...route.query, [DOMESTIC_ROW_KEY]: row.rowKey } })
}
function closeInspector(): void {
  const query = { ...route.query }
  delete query[DOMESTIC_ROW_KEY]
  void router.push({ query })
}
</script>

<template>
  <div class="dw-workspace">
    <section class="dw-command" :aria-label="t('domestic.ws.scope')">
      <div v-if="compact" class="dw-command__head">
        <button
          type="button"
          class="dw-command__toggle"
          :aria-expanded="filterOpen"
          @click="filterOpen = !filterOpen"
        >
          <span class="dw-command__chev" :class="{ 'dw-command__chev--open': filterOpen }" aria-hidden="true" />
          <span>{{ t('domestic.ws.scope') }}</span>
          <span v-if="qs.isDirty.value" class="dw-dot" :title="t('query.unapplied')" />
        </button>
        <span v-if="qs.isDirty.value" class="dw-dirty" role="status">{{ t('query.unapplied') }}</span>
      </div>
      <div v-show="!compact || filterOpen" class="dw-command__body">
        <DomesticFilters :compact="compact" v-bind="filterProps" @apply="apply" @discard="qs.discard" @reset="qs.reset" />
      </div>
    </section>

    <section v-if="page && activeUnit" class="dw-summary" :aria-label="t('domestic.ws.stageTitle')">
      <header class="dw-summary__head">
        <div class="dw-summary__left">
          <h2 class="dw-summary__title">{{ t('domestic.ws.stageTitle') }}</h2>
          <div class="dw-units" role="group" :aria-label="t('domestic.ws.unitPickerLabel')">
            <button
              v-for="bucket in unitBuckets"
              :key="bucket.key"
              type="button"
              class="dw-unit-btn"
              :class="{ 'dw-unit-btn--active': activeUnit.key === bucket.key }"
              :aria-pressed="activeUnit.key === bucket.key"
              @click="selectedUnitKey = bucket.key"
            >
              {{ unitTabLabel(bucket) }}
            </button>
          </div>
        </div>
        <span class="dw-summary__meta">{{ t('domestic.ws.stagePageOnly') }}</span>
      </header>
      <div class="dw-summary__body">
        <div v-if="!activeUnit.comparable" class="dw-kpis">
          <div class="dw-kpi dw-kpi--warn">
            <span class="dw-kpi__label">{{ activeUnit.kind === 'mixed' ? t('domestic.sku.unitConflict') : t('domestic.ws.unitMissing') }}</span>
            <span class="dw-kpi__val">{{ t('domestic.ws.unitNotSummed') }}</span>
            <span class="dw-kpi__sub">{{ t(activeUnit.kind === 'mixed' ? 'domestic.ws.unitMixedSub' : 'domestic.ws.unitMissingSub', { count: activeUnit.itemCount }) }}</span>
          </div>
          <div class="dw-kpi dw-kpi--ref">
            <span class="dw-kpi__label">{{ t('domestic.ws.groupObserved') }}</span>
            <span class="dw-kpi__val">{{ recon.loading.value ? t('domestic.ws.reconLoading') : t('domestic.ws.unitNotSummed') }}</span>
            <span class="dw-kpi__sub">{{ t('domestic.ws.kpiDocCoverage', { matched: activeUnit.matchedDocItems, unmatched: activeUnit.unmatchedDocItems }) }}</span>
          </div>
        </div>
        <div v-else class="dw-kpis">
          <div class="dw-kpi dw-kpi--brand">
            <span class="dw-kpi__label">{{ t('domestic.ws.kpiInStock') }}</span>
            <span class="dw-kpi__val">{{ fmtSum(activeUnit.inStock) }}<span v-if="activeUnit.inStock.sum !== null" class="dw-kpi__unit">{{ activeUnit.unit }}</span></span>
            <span class="dw-kpi__sub">{{ t('domestic.ws.kpiInStockSub', { available: fmtSum(activeUnit.available) }) }}<template v-if="activeUnit.inStock.missing > 0"> · {{ t('domestic.ws.kpiMissingCount', { count: activeUnit.inStock.missing }) }}</template></span>
          </div>
          <div class="dw-kpi dw-kpi--warn">
            <span class="dw-kpi__label">{{ t('domestic.ws.kpiReserved') }}</span>
            <span class="dw-kpi__val">{{ fmtSum(activeUnit.reserved) }}<span v-if="activeUnit.reserved.sum !== null" class="dw-kpi__unit">{{ activeUnit.unit }}</span></span>
            <span class="dw-kpi__sub">{{ t('domestic.ws.kpiReservedSub') }}<template v-if="activeUnit.reserved.missing > 0"> · {{ t('domestic.ws.kpiMissingCount', { count: activeUnit.reserved.missing }) }}</template></span>
          </div>
          <div class="dw-kpi">
            <span class="dw-kpi__label">{{ t('domestic.ws.kpiDefective') }}</span>
            <span class="dw-kpi__val">{{ fmtSum(activeUnit.defective) }}<span v-if="activeUnit.defective.sum !== null" class="dw-kpi__unit">{{ activeUnit.unit }}</span></span>
            <span class="dw-kpi__sub">{{ t('domestic.ws.kpiDefectiveSub') }}<template v-if="activeUnit.defective.missing > 0"> · {{ t('domestic.ws.kpiMissingCount', { count: activeUnit.defective.missing }) }}</template></span>
          </div>
          <div class="dw-kpi dw-kpi--brand">
            <span class="dw-kpi__label">{{ t('domestic.ws.kpiErpPlan') }}</span>
            <span class="dw-kpi__val">{{ fmtSum(activeUnit.erpPlan) }}<span v-if="activeUnit.erpPlan.sum !== null" class="dw-kpi__unit">{{ activeUnit.unit }}</span></span>
            <span class="dw-kpi__sub">{{ t('domestic.ws.kpiErpPlanSub') }}</span>
          </div>
          <div class="dw-kpi dw-kpi--danger">
            <span class="dw-kpi__label">{{ t('domestic.ws.kpiErpOrder') }}</span>
            <span class="dw-kpi__val">{{ fmtSum(activeUnit.erpOrder) }}<span v-if="activeUnit.erpOrder.sum !== null" class="dw-kpi__unit">{{ activeUnit.unit }}</span></span>
            <span class="dw-kpi__sub">{{ t('domestic.ws.kpiErpOrderSub', { total: fmtSum(activeUnit.refTotal) }) }}</span>
          </div>
          <div class="dw-kpi">
            <span class="dw-kpi__label">{{ t('domestic.ws.kpiDocTransit') }}</span>
            <span class="dw-kpi__val">
              <template v-if="activeUnit.scopeSuppressed">{{ t('domestic.ws.kpiScopeSuppressed') }}</template>
              <template v-else-if="recon.loading.value && activeUnit.undelivered.reported === 0 && activeUnit.matchedDocItems === 0">{{ t('domestic.ws.reconLoading') }}</template>
              <template v-else-if="recon.error.value && activeUnit.undelivered.reported === 0 && activeUnit.matchedDocItems === 0">{{ t('domestic.ws.reconFailedShort') }}</template>
              <template v-else>{{ fmtSum(activeUnit.undelivered) }} / {{ fmtSum(activeUnit.awaitingReceipt) }}<span class="dw-kpi__unit">{{ activeUnit.unit }}</span></template>
            </span>
            <span class="dw-kpi__sub">
              <template v-if="activeUnit.scopeSuppressed">{{ t('domestic.ws.kpiScopeSuppressedSub') }}</template>
              <template v-else>
                {{ t('domestic.ws.kpiDocCoverage', { matched: activeUnit.matchedDocItems, unmatched: activeUnit.unmatchedDocItems }) }}
                <template v-if="activeUnit.missingHeaderRows > 0"> · {{ t('domestic.ws.missingHeaderTag', { count: activeUnit.missingHeaderRows }) }}</template>
                <template v-if="activeUnit.unknownStatusRows > 0"> · {{ t('domestic.ws.unknownStatusTag', { count: activeUnit.unknownStatusRows }) }}</template>
              </template>
            </span>
          </div>
          <div class="dw-kpi dw-kpi--ref">
            <span class="dw-kpi__label">{{ t('domestic.ws.kpiDocGap') }}</span>
            <span class="dw-kpi__val">
              <template v-if="activeUnit.scopeSuppressed">{{ t('domestic.ws.kpiScopeSuppressed') }}</template>
              <template v-else-if="recon.loading.value && activeUnit.positiveGap.reported === 0">{{ t('domestic.ws.reconLoading') }}</template>
              <template v-else-if="recon.error.value && activeUnit.positiveGap.reported === 0">{{ t('domestic.ws.reconFailedShort') }}</template>
              <template v-else>{{ fmtSum(activeUnit.received) }} / {{ fmtSum(activeUnit.positiveGap) }}<span class="dw-kpi__unit">{{ activeUnit.unit }}</span></template>
            </span>
            <span class="dw-kpi__sub">
              <template v-if="activeUnit.scopeSuppressed">{{ t('domestic.ws.kpiScopeSuppressedSub') }}</template>
              <template v-else-if="isPositiveDomesticDecimal(activeUnit.excess.sum)">{{ t('domestic.ws.kpiDocExcessSub', { excess: formatDomesticDigits(activeUnit.excess.sum) ?? '' }) }}</template>
              <template v-else>{{ t('domestic.ws.kpiDocFlowSub') }}</template>
            </span>
          </div>
        </div>
        <div class="dw-summary__foot">{{ t('domestic.ws.stageOverlapNote') }}</div>
      </div>
    </section>

    <div class="dw-stage">
      <section v-table-viewport="'.dw-grid--primary'" class="dw-result" :aria-label="t(view === 'sku' ? 'domestic.ws.skuBook' : 'domestic.ws.register')">
        <header class="dw-result__tools">
          <div class="dw-toolbar">
            <h2>{{ t(view === 'sku' ? 'domestic.ws.skuBook' : 'domestic.ws.register') }}</h2>
            <span class="dw-count yfn-num">{{ countText }}</span>
            <div class="dw-publication">
              <template v-if="page">
                <span v-if="page.completeness !== 'complete'" class="dw-stamp" :class="`dw-stamp--${page.completeness}`">{{ t(`provenance.${page.completeness}`) }}</span>
                <el-popover v-if="page.warnings.length" trigger="click" :width="Math.min(360, bp.width.value - 32)">
                  <template #reference><button type="button" class="dw-chip dw-chip--warn">{{ t('provenance.warnings', { count: page.warnings.length }) }}</button></template>
                  <ul class="dw-notes"><li v-for="(warning, i) in page.warnings" :key="i">{{ warning }}</li></ul>
                </el-popover>
              </template>
            </div>
            <div class="dw-tools">
              <ColumnGroupChooser v-model="chosen" :groups="groups" />
              <el-button size="small" :disabled="loading || versionConflict" :title="t('fba.reload.hint')" @click="refresh">{{ t('fba.reload') }}</el-button>
            </div>
          </div>
        </header>
        <div v-if="recon.error.value" class="dw-recon-alert" role="status">
          <span>{{ t('domestic.ws.reconFailed', { reason: recon.error.value }) }}</span>
          <el-button size="small" :disabled="recon.loading.value" @click="recon.retry">{{ t('domestic.ws.reconRetry') }}</el-button>
        </div>
        <StateNotice v-if="versionConflict" kind="stale" variant="banner" :title="t('fba.version.changed')" :detail="t('fba.version.detail')">
          <template #actions><el-button size="small" :disabled="loading" @click="reloadFromPageOne">{{ t('fba.version.reload') }}</el-button></template>
        </StateNotice>
        <DataState :phase="rows.phase.value" :error="rows.error.value" :has-data="page !== null" :is-empty="!page?.rows.length"
          :meta="page" :stale="stale" :empty-title="t(view === 'sku' ? 'domestic.sku.empty' : 'domestic.empty')" @retry="rows.retry">
          <DomesticSkuTable v-if="page?.view === 'sku'" ref="skuTable" :groups="page.rows" :applied="applied" :inspected-key="inspectedKey" :columns="columns" :published="published"
            :sort="applied.sort" :sortable="sortable" :locked="versionConflict" :find-reconciliation="findSkuRecon" :reconciliation-loading="recon.loading.value"
            :reconciliation-error="recon.error.value" @sort="sort" @inspect="inspect" @close-evidence="closeInspector" @retry-reconciliation="recon.retry" />
          <DomesticTransitTable v-else-if="page?.view === 'warehouse'" :rows="page.rows" :inspected-key="inspectedKey" :columns="columns" :published="published"
            :sort="applied.sort" :sortable="sortable" :locked="versionConflict" :find-reconciliation="findRowRecon" :reconciliation-loading="recon.loading.value"
            :reconciliation-error="recon.error.value" @sort="sort" @inspect="inspect" @retry-reconciliation="recon.retry" />
        </DataState>
        <footer class="dw-pager" :inert="loading || versionConflict">
          <TablePager :page="page?.page ?? applied.page" :page-size="page?.pageSize ?? applied.pageSize" :page-sizes="options.paging.sizes"
            :count="page?.count ?? null" :count-text="countText" :rows-on-page="page?.rows.length ?? 0" :disabled="loading || versionConflict"
            @update:page="setPage" @update:page-size="setSize" />
        </footer>
      </section>
      <DomesticRowInspector v-if="page" :row-key="inspectedKey" :row="inspectedRow" :published="published" :reconciliation="inspectedRowRecon" @close="closeInspector" />
    </div>
  </div>
</template>
