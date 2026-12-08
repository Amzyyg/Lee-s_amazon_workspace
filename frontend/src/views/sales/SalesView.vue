<script setup lang="ts">
// Sales performance. Layout: compact header (title + segmented source switch; sources are never merged) -> filter panel
// (label-over-control field grid) -> ONE results panel: head (title, source, count, completeness, as-of | display tools),
// context line (range, comparison, conversion, warnings, coverage), sticky two-level table with per-currency totals at the
// bottom, pager footer. All query/source/sort behaviour is unchanged.
import { computed, onMounted, ref, watch } from 'vue'
import { fetchSales, fetchSalesOptions } from '../../api/sales'
import PageFrame from '../../components/layout/PageFrame.vue'
import DataState from '../../components/state/DataState.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { SALES_COMPACT_GROUPS, SALES_METRIC_GROUPS } from '../../config/metrics'
import { t } from '../../i18n'
import type { SortSpec } from '../../types/common'
import { SALES_SOURCES, type SalesSortField, type SalesSourceKey } from '../../types/sales'
import { isResultStale, sameQuery } from '../../utils/stale'
import { salesCodec, salesScopeChips } from './salesCodec'
import './sales.css'
import SalesFilterBar from './SalesFilterBar.vue'
import SalesInfoBar from './SalesInfoBar.vue'
import SalesTable from './SalesTable.vue'
import ReportingRefresh from '../advertising/components/ReportingRefresh.vue'

const qs = useQueryState(salesCodec)
const bp = useBreakpoint()
const options = useRequest(fetchSalesOptions)
const sales = useRequest(fetchSales)

const applied = computed(() => qs.applied.value)
const visibleGroups = ref<string[]>(bp.below('md') ? [...SALES_COMPACT_GROUPS] : SALES_METRIC_GROUPS.map((group) => group.key))
// Opt-in display aid (off by default, never part of the query or the URL): marks anomalous cells of the table.
const highlightAnomalies = ref(false)

onMounted(() => {
  void options.run(null)
})

// The two sources are never merged or relabeled (AC-SAL-13). Rows held for the other source are dropped the
// moment the source changes, so they can never appear (dimmed) under the new source's tab while it loads.
let loadedSource: SalesSourceKey | null = null
watch(
  [() => JSON.stringify(applied.value), qs.revision],
  () => {
    if (loadedSource !== null && loadedSource !== applied.value.source) sales.reset()
    loadedSource = applied.value.source
    if (salesCodec.validate(applied.value).length > 0) return
    void sales.run(applied.value)
  },
  { immediate: true },
)

// Held result belongs to an older query (e.g. the new query failed or is invalid): say so (AC-SAL-05).
const salesStale = computed(
  () => qs.isDirty.value || isResultStale(sales.phase.value, sales.dataParams.value, applied.value),
)

// Chips show the server's queryEcho once a result for the applied query is held; otherwise client values, flagged provisional.
const shownEcho = computed(() => {
  const held = sales.data.value
  return held !== null && sameQuery(sales.dataParams.value, applied.value) ? held.queryEcho : null
})
const chips = computed(() => salesScopeChips(shownEcho.value ?? applied.value))

// Human-readable shop / site context for the table comes from the option labels that are already loaded.
function labelMap(set: { options: Array<{ id: string; label: string }> } | undefined): ReadonlyMap<string, string> {
  return new Map((set?.options ?? []).map((option) => [option.id, option.label]))
}
const shopLabels = computed(() => labelMap(options.data.value?.shops))
const siteLabels = computed(() => labelMap(options.data.value?.sites))

const sourceLabels: Record<SalesSourceKey, string> = {
  salesAnalysis: t('sales.source.salesAnalysis'),
  productAnalyzeMultiIndex: t('sales.source.productAnalyzeMultiIndex'),
}

function setSource(value: string | number | boolean | undefined): void {
  qs.patchApplied({ source: String(value) as SalesSourceKey, page: 1, sort: { field: 'sales', direction: 'desc' } })
}

function setSort(value: SortSpec<SalesSortField> | null): void {
  qs.patchApplied({ sort: value, page: 1 })
}

function setPage(value: number): void {
  qs.patchApplied({ page: value })
}

function setPageSize(value: number): void {
  qs.patchApplied({ pageSize: value, page: 1 })
}
</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense layout="data" :title="t('sales.title')">
      <template #tabs>
        <el-radio-group class="yfn-seg" :model-value="applied.source" :aria-label="t('sales.sourceLabel')" @update:model-value="setSource">
          <el-radio-button v-for="source in SALES_SOURCES" :key="source.key" :value="source.key">{{ sourceLabels[source.key] }}</el-radio-button>
        </el-radio-group>
      </template>
      <template #actions>
        <ReportingRefresh capability="salesYesterdayToday" @completed="sales.retry" />
      </template>

      <template #query>
        <SalesFilterBar
          :draft="qs.draft.value"
          :options="options.data.value"
          :options-loading="options.phase.value === 'loading'"
          :options-failed="options.phase.value === 'error'"
          :dirty="qs.isDirty.value"
          :issues="qs.issues.value"
          :loading="sales.phase.value === 'loading'"
          @apply="qs.apply"
          @discard="qs.discard"
          @reset="qs.reset"
        />
      </template>
      <section v-table-viewport="'.sl-scroll'" class="sl-sheet" :aria-label="t('sales.results')">
        <SalesInfoBar v-model:visible-groups="visibleGroups" v-model:highlight="highlightAnomalies" :applied="applied" :data="sales.data.value" :chips="chips" :provisional="shownEcho === null" />
        <DataState
          :phase="sales.phase.value"
          :error="sales.error.value"
          :has-data="sales.data.value !== null"
          :is-empty="(sales.data.value?.rows.length ?? 0) === 0"
          :meta="sales.data.value"
          :stale="salesStale"
          :invalid="salesCodec.validate(applied).map((issue) => t(issue.messageKey))"
          :empty-title="t('sales.empty')"
          @retry="sales.retry"
        >
          <SalesTable
            :rows="sales.data.value?.rows ?? []"
            :totals="sales.data.value?.totals ?? null"
            :visible-groups="visibleGroups"
            :comparison-enabled="applied.comparisonEnabled"
            :sort="applied.sort"
            :shop-labels="shopLabels"
            :site-labels="siteLabels"
            :highlight="highlightAnomalies"
            @sort="setSort"
          />
        </DataState>
        <div class="sl-foot">
          <TablePager
            :page="applied.page"
            :page-size="applied.pageSize"
            :count="sales.data.value?.count ?? null"
            :rows-on-page="sales.data.value?.rows.length ?? 0"
            :disabled="sales.phase.value === 'loading'"
            @update:page="setPage"
            @update:page-size="setPageSize"
          />
        </div>
      </section>
    </PageFrame>
  </el-config-provider>
</template>
