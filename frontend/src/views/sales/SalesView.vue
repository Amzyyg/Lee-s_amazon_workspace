<script setup lang="ts">
// Sales performance: compact header (title, source switch, back-to-overview, refresh) -> server filter panel ->
// full-scope KPI band -> results sheet: head + context bar, quick refinement toolbar (product search, site, margin tier),
// dense split table + linked row detail pane (closable overlay drawer on narrow viewports), and sticky pager footer.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { fetchDiagnosticsAsin } from '../../api/businessDiagnostics'
import { fetchSales, fetchSalesOptions } from '../../api/sales'
import PageFrame from '../../components/layout/PageFrame.vue'
import KpiBand from '../../components/metrics/KpiBand.vue'
import DataState from '../../components/state/DataState.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import CopyButton from '../../components/value/CopyButton.vue'
import ValueText from '../../components/value/ValueText.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { SALES_COMPACT_GROUPS, SALES_METRICS, SALES_METRIC_GROUPS, metricDef } from '../../config/metrics'
import { t } from '../../i18n'
import type { DiagnosticsAsinQuery } from '../../types/businessDiagnostics'
import type { SortSpec } from '../../types/common'
import { SALES_SOURCES, type SalesRow, type SalesSortField, type SalesSourceKey } from '../../types/sales'
import { localTodayIso } from '../../utils/dates'
import { formatDecimal, formatShopSite } from '../../utils/format'
import { isResultStale, sameQuery } from '../../utils/stale'
import { matchesSalesLocalFilter, parseTerms, salesCodec, salesScopeChips } from './salesCodec'
import {
  MARGIN_TIER_OPTIONS,
  buildQuickSiteChoices,
  buildTrendSparkline,
  cellFlag,
  compactShopSite,
  diagnosticsLink,
  marginTierOf,
  resolveOverviewHandoff,
  rowIdentityKey,
  type SalesMarginFilter,
} from './salesFormat'
import './sales.css'
import SalesFilterBar from './SalesFilterBar.vue'
import SalesInfoBar from './SalesInfoBar.vue'
import SalesMetricCell from './SalesMetricCell.vue'
import SalesTable from './SalesTable.vue'
import ReportingRefresh from '../advertising/components/ReportingRefresh.vue'

const route = useRoute()
const qs = useQueryState(salesCodec)
const bp = useBreakpoint()
const options = useRequest(fetchSalesOptions)
const sales = useRequest(fetchSales)
const asinDetail = useRequest(fetchDiagnosticsAsin)

const applied = computed(() => qs.applied.value)
const visibleGroups = ref<string[]>(bp.below('md') ? [...SALES_COMPACT_GROUPS] : SALES_METRIC_GROUPS.map((group) => group.key))
const highlightAnomalies = ref(false)

function queryStr(key1: string, key2: string): string {
  const raw = route.query[key1] ?? route.query[key2]
  const val = Array.isArray(raw) ? raw[0] : raw
  return typeof val === 'string' ? val.trim() : ''
}
function readMarginParam(): SalesMarginFilter {
  const raw = queryStr('tier', 'margin')
  return MARGIN_TIER_OPTIONS.some((o) => o.value === raw) ? (raw as SalesMarginFilter) : 'all'
}

const asinInput = ref<string>(applied.value.termField === 'asin' ? applied.value.asinSkuTerms.join(', ') : '')
const skuInput = ref<string>(applied.value.termField === 'sku' ? applied.value.asinSkuTerms.join(', ') : '')
const ownerInput = ref<string>('')
const marginFilter = ref<SalesMarginFilter>(readMarginParam())
const selectedRowKey = ref<string | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)
const sheetRef = ref<HTMLElement | null>(null)
const isNarrowDrawer = computed(() => bp.below('lg'))

watch(
  () => [route.query.tier, route.query.margin],
  () => {
    const m = queryStr('tier', 'margin')
    if (m !== '') marginFilter.value = readMarginParam()
  },
)

let handoffSig = ''
watch(
  [() => options.data.value, () => route.fullPath],
  ([opts]) => {
    if (!opts) return
    const sig = JSON.stringify([route.query.shop, route.query.site, route.query.siteCode, route.query.category, route.query.cat])
    if (sig === handoffSig) return
    handoffSig = sig
    const patch = resolveOverviewHandoff(route.query, applied.value, opts)
    if (patch) qs.patchApplied(patch)
  },
  { immediate: true },
)

watch(isNarrowDrawer, (narrow, prev) => {
  if (narrow && !prev) selectedRowKey.value = null
})

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && !event.defaultPrevented && selectedRowKey.value !== null) {
    closeDetail()
  }
}

onMounted(() => {
  void options.run(null)
  if (typeof window !== 'undefined') window.addEventListener('keydown', onWindowKeydown)
})

onBeforeUnmount(() => {
  asinDetail.abort()
  if (typeof window !== 'undefined') window.removeEventListener('keydown', onWindowKeydown)
})

let loadedSource: SalesSourceKey | null = null
watch(
  [() => JSON.stringify(applied.value), qs.revision],
  () => {
    if (loadedSource !== null && loadedSource !== applied.value.source) {
      selectedRowKey.value = null
      sales.reset()
    }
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

const SALES_SUMMARY_KEYS = ['actualSales', 'units', 'netProfit', 'netMargin', 'adSpend', 'acoas'] as const
const salesKpiDefs = SALES_SUMMARY_KEYS.map((key) => metricDef(SALES_METRICS, key))
const salesValid = computed(() => salesCodec.validate(applied.value).length === 0)
const showKpiSkeleton = computed(() => salesValid.value && sales.phase.value === 'loading')
const showKpiBand = computed(
  () =>
    salesValid.value &&
    sales.phase.value === 'success' &&
    sales.data.value !== null &&
    sales.data.value.rows.length > 0 &&
    (sales.data.value.totals?.length ?? 0) > 0,
)

const quickSiteChoices = computed(() => buildQuickSiteChoices(options.data.value?.sites, applied.value.shopIds))
const activeQuickSite = computed<string>(() => {
  const ids = applied.value.siteIds
  if (ids.length === 0) return 'all'
  const hit = quickSiteChoices.value.find((c) => c.ids.length === ids.length && c.ids.every((id) => ids.includes(id)))
  return hit ? hit.code : '__multi__'
})
function onQuickSiteChange(event: Event): void {
  const val = (event.target as HTMLSelectElement).value
  if (val === 'all') qs.patchApplied({ siteIds: [], page: 1 })
  else {
    const hit = quickSiteChoices.value.find((c) => c.code === val)
    if (hit) qs.patchApplied({ siteIds: [...hit.ids], page: 1 })
  }
}

const rawRows = computed(() => sales.data.value?.rows ?? [])
const hasLocalRefinement = computed(
  () =>
    asinInput.value.trim() !== '' ||
    skuInput.value.trim() !== '' ||
    ownerInput.value.trim() !== '' ||
    marginFilter.value !== 'all',
)
const hasAnyQuickFilter = computed(() => hasLocalRefinement.value || applied.value.siteIds.length > 0)

const filteredRows = computed<SalesRow[]>(() => {
  const filter = { asin: asinInput.value, sku: skuInput.value, owner: ownerInput.value }
  const tier = marginFilter.value
  return rawRows.value.filter((row) => {
    if (tier !== 'all' && marginTierOf(row.metrics.netMargin).tier !== tier) return false
    return matchesSalesLocalFilter(row, filter)
  })
})

function applyTermsToServer(field: 'asin' | 'sku'): void {
  const input = field === 'sku' ? skuInput : asinInput
  const terms = parseTerms(input.value)
  if (terms.length === 0) return
  qs.patchApplied({ termField: field, asinSkuTerms: terms, page: 1 })
}

function resetQuickFilters(): void {
  asinInput.value = ''
  skuInput.value = ''
  ownerInput.value = ''
  marginFilter.value = 'all'
  if (applied.value.siteIds.length > 0) qs.patchApplied({ siteIds: [], page: 1 })
}

const selectedRow = computed<SalesRow | null>(() => filteredRows.value.find((r) => rowIdentityKey(r) === selectedRowKey.value) ?? null)

function focusRowByKey(key: string): void {
  void nextTick(() => {
    const rows = sheetRef.value?.querySelectorAll<HTMLElement>('[data-row-key]')
    if (!rows) return
    for (const el of rows) {
      if (el.getAttribute('data-row-key') === key) {
        el.focus({ preventScroll: true })
        break
      }
    }
  })
}

function onSelectRow(key: string | null): void {
  const prev = selectedRowKey.value
  selectedRowKey.value = key
  if (key !== null && isNarrowDrawer.value) void nextTick(() => closeBtnRef.value?.focus())
  else if (key === null && prev !== null) focusRowByKey(prev)
}

function closeDetail(): void {
  const prev = selectedRowKey.value
  selectedRowKey.value = null
  if (prev !== null) focusRowByKey(prev)
}

const detailFailedImages = ref<ReadonlySet<string>>(new Set())
const showDetailThumb = (row: SalesRow): boolean => row.imageUrl !== null && !detailFailedImages.value.has(row.imageUrl)
function onDetailThumbError(row: SalesRow): void {
  if (row.imageUrl !== null) detailFailedImages.value = new Set(detailFailedImages.value).add(row.imageUrl)
}

const selectedAsinQuery = computed<DiagnosticsAsinQuery | null>(() => {
  const row = selectedRow.value
  if (row === null) return null
  const acct = row.identity.sourceAccount?.trim() ?? ''
  const mkt = row.identity.marketId?.trim() ?? ''
  const asin = row.identity.asin?.trim() ?? ''
  if (acct === '' || mkt === '' || asin === '') return null
  const endDate = applied.value.endDate && applied.value.endDate < localTodayIso() ? applied.value.endDate : null
  return { sourceAccount: acct, marketId: mkt, asin, endDate, displayCurrency: applied.value.displayCurrency }
})

watch(
  () => JSON.stringify(selectedAsinQuery.value),
  () => {
    const q = selectedAsinQuery.value
    if (q === null) {
      asinDetail.abort()
      asinDetail.reset()
      return
    }
    void asinDetail.run(q)
  },
  { immediate: true },
)

const heldAsinDetail = computed(() =>
  selectedAsinQuery.value !== null && asinDetail.phase.value === 'success' && sameQuery(asinDetail.dataParams.value, selectedAsinQuery.value)
    ? asinDetail.data.value
    : null,
)
const detailTitle = computed(() => heldAsinDetail.value?.identity.title ?? selectedRow.value?.identity.asin ?? selectedRow.value?.identity.sku ?? t('campaign.details'))
const detailStoreFull = computed(() => {
  const r = selectedRow.value
  return r ? formatShopSite(shopLabels.value.get(r.identity.shopId) ?? null, siteLabels.value.get(r.identity.siteId) ?? null) : null
})
const detailStoreShort = computed(() => compactShopSite(detailStoreFull.value))
const selectedDiagLink = computed(() => (selectedRow.value ? diagnosticsLink(selectedRow.value.identity) : null))
const trendSpark = computed(() => (heldAsinDetail.value ? buildTrendSparkline(heldAsinDetail.value.trend30, applied.value.startDate, applied.value.endDate) : null))
const detailKpiDefs = (['actualSales', 'netProfit', 'netMargin', 'acoas'] as const).map((key) => metricDef(SALES_METRICS, key))
const detailKvDefs = (
  ['sales', 'units', 'orders', 'adOrders', 'organicOrders', 'impressions', 'clicks', 'ctr', 'cvr', 'adSpend', 'cpc', 'acos', 'refunds', 'refundRate', 'refundAmount', 'returns', 'returnRate'] as const
).map((key) => metricDef(SALES_METRICS, key))
const detailNotes = computed<string[]>(() => {
  const r = selectedRow.value
  if (!r) return []
  const out: string[] = []
  for (const key of ['netProfit', 'netMargin', 'acoas', 'refundRate', 'cvr'] as const) {
    const flag = cellFlag(key, r.metrics[key])
    if (flag) out.push(t(flag.messageKey))
  }
  return [...new Set(out)]
})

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
        <RouterLink class="sl-back-btn" :to="{ name: 'overview' }">← 返回{{ t('nav.overview') }}</RouterLink>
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
      <div v-if="showKpiSkeleton" class="sl-kpis-skel" aria-hidden="true">
        <div v-for="key in SALES_SUMMARY_KEYS" :key="key" class="sl-kpis-skel__tile">
          <span class="sl-kpis-skel__line sl-kpis-skel__line--sm" />
          <span class="sl-kpis-skel__line sl-kpis-skel__line--lg" />
        </div>
      </div>
      <KpiBand
        v-else-if="showKpiBand"
        :totals="sales.data.value?.totals ?? null"
        :defs="salesKpiDefs"
        :comparison-enabled="applied.comparisonEnabled"
        :label="t('sales.results')"
      />
      <section v-table-viewport="'.sl-scroll'" class="sl-sheet" ref="sheetRef" :aria-label="t('sales.results')">
        <SalesInfoBar v-model:visible-groups="visibleGroups" v-model:highlight="highlightAnomalies" :applied="applied" :data="sales.data.value" :chips="chips" :provisional="shownEcho === null" />
        <div class="sl-toolbar" role="region" :aria-label="t('filter.text')">
          <div class="sl-toolbar__group">
            <label class="sl-toolbar__lbl" for="sl-q-asin">{{ t('listing.asin') }}</label>
            <input id="sl-q-asin" v-model="asinInput" type="text" class="sl-qinput" placeholder="回车查询" :aria-label="t('listing.asin')" @keydown.enter.prevent="applyTermsToServer('asin')" />
            <label class="sl-toolbar__lbl" for="sl-q-sku">{{ t('listing.sku') }}</label>
            <input id="sl-q-sku" v-model="skuInput" type="text" class="sl-qinput" placeholder="回车查询" :aria-label="t('listing.sku')" @keydown.enter.prevent="applyTermsToServer('sku')" />
            <label class="sl-toolbar__lbl" for="sl-q-owner">{{ t('filter.owner') }}</label>
            <input id="sl-q-owner" v-model="ownerInput" type="text" class="sl-qinput" :aria-label="t('filter.owner')" />

            <label class="sl-toolbar__lbl" for="sl-quick-site">{{ t('filter.site') }}</label>
            <select
              id="sl-quick-site"
              class="sl-select"
              :value="activeQuickSite"
              :disabled="quickSiteChoices.length === 0"
              :aria-label="t('filter.site')"
              @change="onQuickSiteChange"
            >
              <option value="all">{{ t('options.all') }}{{ t('filter.site') }}</option>
              <option v-if="activeQuickSite === '__multi__'" value="__multi__" disabled>已选多站点 ({{ applied.siteIds.length }})</option>
              <option v-for="choice in quickSiteChoices" :key="choice.code" :value="choice.code">{{ choice.label }}</option>
            </select>

            <label class="sl-toolbar__lbl" for="sl-quick-tier">{{ t('metric.netMargin') }}</label>
            <select id="sl-quick-tier" v-model="marginFilter" class="sl-select" :aria-label="t('metric.netMargin')">
              <option v-for="opt in MARGIN_TIER_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
            </select>
          </div>

          <div class="sl-toolbar__group">
            <span v-if="hasLocalRefinement && rawRows.length > 0" class="sl-chip sl-chip--info yfn-num" role="status">
              本页筛选 {{ filteredRows.length }} / {{ rawRows.length }}
            </span>
            <button v-if="hasAnyQuickFilter" type="button" class="sl-btn" @click="resetQuickFilters">重置列表筛选</button>
          </div>
        </div>

        <div class="sl-split" :class="{ 'sl-split--detail': selectedRow !== null }">
          <div class="sl-split__main">
            <DataState
              :phase="sales.phase.value"
              :error="sales.error.value"
              :has-data="sales.data.value !== null"
              :is-empty="rawRows.length === 0"
              :meta="sales.data.value"
              :stale="salesStale"
              :invalid="salesCodec.validate(applied).map((issue) => t(issue.messageKey))"
              :empty-title="t('sales.empty')"
              @retry="sales.retry"
            >
              <div v-if="filteredRows.length === 0 && rawRows.length > 0" class="sl-local-empty" role="status">
                <span>当前列表筛选条件下本页没有匹配的记录（本页共 {{ rawRows.length }} 条）</span>
                <div class="sl-toolbar__group">
                  <button type="button" class="sl-btn" @click="resetQuickFilters">重置列表筛选</button>
                </div>
              </div>
              <SalesTable
                v-else
                :rows="filteredRows"
                :totals="sales.data.value?.totals ?? null"
                :visible-groups="visibleGroups"
                :comparison-enabled="applied.comparisonEnabled"
                :sort="applied.sort"
                :shop-labels="shopLabels"
                :site-labels="siteLabels"
                :highlight="highlightAnomalies"
                :selected-key="selectedRowKey"
                @sort="setSort"
                @select="onSelectRow"
              />
            </DataState>
          </div>
          <div v-if="selectedRow" class="sl-backdrop" aria-hidden="true" @click="closeDetail" />
          <aside v-if="selectedRow" class="sl-drawer" :aria-label="detailTitle">
            <div class="sl-drawer__head">
              <div class="sl-drawer__title-wrap">
                <div class="sl-drawer__title-row">
                  <img
                    v-if="showDetailThumb(selectedRow)"
                    class="sl-thumb"
                    :src="selectedRow.imageUrl ?? undefined"
                    alt=""
                    width="20"
                    height="20"
                    loading="lazy"
                    decoding="async"
                    @error="onDetailThumbError(selectedRow)"
                  />
                  <h3 class="sl-drawer__title">{{ detailTitle }}</h3>
                </div>
                <div class="sl-drawer__sub">
                  <span class="sl-chip">只读</span>
                  <span v-if="detailStoreFull" class="sl-chip sl-chip--on" :title="detailStoreFull">{{ detailStoreShort }}</span>
                  <span class="sl-cur">{{ selectedRow.identity.currency }}</span>
                  <RouterLink v-if="selectedDiagLink" class="sl-drawer__link" :to="selectedDiagLink" :title="t('sales.asin.openDiagnostics')">
                    ASIN 诊断 ↗
                  </RouterLink>
                </div>
              </div>
              <button
                ref="closeBtnRef"
                type="button"
                class="sl-close-btn"
                :aria-label="t('common.dismiss')"
                :title="`${t('common.dismiss')} (Esc)`"
                @click="closeDetail"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            </div>

            <div class="sl-drawer__body">
              <div class="sl-detail-kpis">
                <div v-for="def in detailKpiDefs" :key="def.key" class="sl-detail-kpi">
                  <span class="sl-detail-kpi__lbl">{{ t(def.labelKey) }}</span>
                  <div
                    class="sl-detail-kpi__val"
                    :class="{ 'sl-detail-kpi__val--neg': def.key === 'netProfit' && marginTierOf(selectedRow.metrics.netProfit).tier === 'neg' }"
                  >
                    <span
                      v-if="def.key === 'netMargin' && marginTierOf(selectedRow.metrics.netMargin).tier !== 'null'"
                      class="sl-rate-pill"
                      :class="`sl-rate-pill--${marginTierOf(selectedRow.metrics.netMargin).tier}`"
                    >
                      <span v-if="marginTierOf(selectedRow.metrics.netMargin).sign" class="sl-rate-pill__sign" aria-hidden="true">{{
                        marginTierOf(selectedRow.metrics.netMargin).sign
                      }}</span>
                      <SalesMetricCell :def="def" :metric="selectedRow.metrics[def.key]" :comparison="selectedRow.comparison?.[def.key] ?? null" :compare="applied.comparisonEnabled" />
                    </span>
                    <SalesMetricCell v-else :def="def" :metric="selectedRow.metrics[def.key]" :comparison="selectedRow.comparison?.[def.key] ?? null" :compare="applied.comparisonEnabled" />
                  </div>
                </div>
              </div>

              <div class="sl-detail-spark">
                <div class="sl-detail-spark__head">
                  <span>{{ t('trend.title') }} ({{ heldAsinDetail?.conversion.applied && heldAsinDetail.conversion.applied !== 'original' ? heldAsinDetail.conversion.applied : selectedRow.identity.currency }})</span>
                  <span v-if="trendSpark && trendSpark.minSales !== null && trendSpark.maxSales !== null" class="yfn-mono">
                    低 {{ formatDecimal(trendSpark.minSales, 'currency') }} · 高 {{ formatDecimal(trendSpark.maxSales, 'currency') }}
                  </span>
                </div>
                <div v-if="asinDetail.phase.value === 'loading'" class="sl-detail-spark__msg">{{ t('state.loading') }}…</div>
                <template v-else-if="trendSpark">
                  <div class="sl-detail-spark__legend">
                    <span class="sl-spark-leg"><i class="sl-spark-sw sl-spark-sw--sales" aria-hidden="true" />{{ t('metric.actualSales') }}</span>
                    <span class="sl-spark-leg"><i class="sl-spark-sw sl-spark-sw--profit" aria-hidden="true" />{{ t('metric.netProfit') }}</span>
                    <span class="yfn-mono sl-spark-cov">{{ trendSpark.presentDays }}/{{ trendSpark.totalDays }}天</span>
                  </div>
                  <svg class="sl-spark-svg" viewBox="0 0 320 76" role="img" :aria-label="t('trend.title')">
                    <line x1="6" :y1="trendSpark.baselineY" x2="314" :y2="trendSpark.baselineY" stroke="var(--yfn-chart-grid)" stroke-width="1" />
                    <line v-if="trendSpark.zeroY !== null" x1="6" :y1="trendSpark.zeroY" x2="314" :y2="trendSpark.zeroY" stroke="var(--yfn-border-strong)" stroke-width="1" stroke-dasharray="3 2" />
                    <polyline v-for="(pts, idx) in trendSpark.salesSegments" :key="`s-${idx}`" fill="none" stroke="var(--yfn-brand-600)" stroke-width="2" :points="pts" />
                    <circle v-for="(pt, idx) in trendSpark.salesDots" :key="`sd-${idx}`" :cx="pt.x" :cy="pt.y" r="2.4" fill="var(--yfn-brand-600)" />
                    <polyline v-for="(pts, idx) in trendSpark.profitSegments" :key="`p-${idx}`" fill="none" stroke="var(--yfn-chart-3)" stroke-width="1.6" stroke-dasharray="4 2" :points="pts" />
                    <circle v-for="(pt, idx) in trendSpark.profitDots" :key="`pd-${idx}`" :cx="pt.x" :cy="pt.y" r="2.2" fill="var(--yfn-chart-3)" />
                    <text x="6" y="73" fill="var(--yfn-chart-text)" font-size="10">{{ trendSpark.startLabel }}</text>
                    <text x="314" y="73" text-anchor="end" fill="var(--yfn-chart-text)" font-size="10">{{ trendSpark.endLabel }}</text>
                  </svg>
                </template>
                <div v-else class="sl-detail-spark__msg">
                  {{ selectedAsinQuery === null ? t('sales.asin.noExactIdentity') : t('trend.noPoints') }}
                </div>
              </div>

              <dl class="sl-detail-kv">
                <div class="sl-detail-kv__row">
                  <dt>{{ t('listing.asin') }}</dt>
                  <dd class="sl-detail-kv__id yfn-mono">
                    <template v-if="selectedRow.identity.asin">
                      <span>{{ selectedRow.identity.asin }}</span>
                      <CopyButton :text="selectedRow.identity.asin" :label="t('listing.asin')" icon />
                    </template>
                    <ValueText v-else state="null" />
                  </dd>
                </div>
                <div class="sl-detail-kv__row">
                  <dt>{{ t('listing.sku') }}</dt>
                  <dd class="sl-detail-kv__id yfn-mono">
                    <template v-if="selectedRow.identity.sku">
                      <span>{{ selectedRow.identity.sku }}</span>
                      <CopyButton :text="selectedRow.identity.sku" :label="t('listing.sku')" icon />
                    </template>
                    <ValueText v-else state="null" />
                  </dd>
                </div>
                <div class="sl-detail-kv__row">
                  <dt>{{ t('filter.owner') }}</dt>
                  <dd>
                    <span v-if="selectedRow.identity.owner">{{ selectedRow.identity.owner }}</span>
                    <ValueText v-else state="null" />
                  </dd>
                </div>
                <div v-for="def in detailKvDefs" :key="def.key" class="sl-detail-kv__row">
                  <dt>{{ t(def.labelKey) }}</dt>
                  <dd><SalesMetricCell :def="def" :metric="selectedRow.metrics[def.key]" :comparison="selectedRow.comparison?.[def.key] ?? null" :compare="applied.comparisonEnabled" /></dd>
                </div>
              </dl>

              <div v-if="detailNotes.length > 0" class="sl-detail-note sl-detail-note--warn">
                {{ detailNotes.join(' · ') }}
              </div>
            </div>
          </aside>
        </div>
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
