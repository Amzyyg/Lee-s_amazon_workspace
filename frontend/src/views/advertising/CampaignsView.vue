<script setup lang="ts">
// Campaign workbench (recomposed per approved blue workbench mockup). Order: compact header (title, applied range + currency,
// segmented Flat | Classified view, reporting refresh) -> compact inline unified filter bar -> concise full-scope summary
// ribbon + collapsible daily trend -> ONE results sheet: bar (title, view, count, targeting segment, comparison switch),
// mixed-currency note, substantial sortable Flat ledger or Classified hierarchy paired with a closable right detail panel
// (inline split on desktop, fixed drawer with scrim on narrow screens, Esc to close), footer pager.
// The campaign name opens the detail in a new tab with the dates of the displayed result.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { fetchAdsOptions, fetchAdsOverview, fetchCampaigns } from '../../api/advertising'
import PageFrame from '../../components/layout/PageFrame.vue'
import ComparisonDelta from '../../components/value/ComparisonDelta.vue'
import ConversionNote from '../../components/value/ConversionNote.vue'
import MetricValue from '../../components/value/MetricValue.vue'
import DataState from '../../components/state/DataState.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import { useQueryState } from '../../composables/useQueryState'
import { provideDisplayCurrency } from '../../composables/useDisplayCurrency'
import { useRequest } from '../../composables/useRequest'
import { CAMPAIGN_METRICS, metricDef } from '../../config/metrics'
import { t, type MessageKey } from '../../i18n'
import type { CampaignMetricKey, CampaignRow, CampaignSortField } from '../../types/advertising'
import type { CampaignAddress } from '../../types/adsWorkflow'
import type { SortSpec } from '../../types/common'
import { DEFAULT_DISPLAY_CURRENCY } from '../../types/currency'
import { formatShopSite, formatTimestamp } from '../../utils/format'
import { isResultStale } from '../../utils/stale'
import './ads.css'
import { usageArcFraction, usageLabel, usageTone } from './adsFormat'
import { LEDGER_PAGE_SIZES, campaignCodec, scopeKey, toListRequest, toScope, type CampaignView } from './campaignCodec'
import AdsTrendPanel from './components/AdsTrendPanel.vue'
import AdsFilterBar from './components/AdsFilterBar.vue'
import BudgetUsageCell from './components/BudgetUsageCell.vue'
import CodeTag from './components/CodeTag.vue'
import MetricCell from './components/MetricCell.vue'
import ReportingRefresh from './components/ReportingRefresh.vue'
import CampaignLedger from './campaigns/CampaignLedger.vue'
import ClassifiedView from './campaigns/ClassifiedView.vue'
import { campaignRowKey } from './campaigns/ledgerColumns'

const router = useRouter()
const qs = useQueryState(campaignCodec)
const options = useRequest(fetchAdsOptions)
const overview = useRequest(fetchAdsOverview)
const list = useRequest(fetchCampaigns)

const applied = computed(() => qs.applied.value)
// Nested money widgets (detail links, budget popovers) follow the applied display currency.
provideDisplayCurrency(computed(() => applied.value.displayCurrency))
const scope = computed(() => toScope(applied.value))
const listRequest = computed(() => toListRequest(applied.value))
const currentScopeKey = computed(() => scopeKey(applied.value))

// An ad type that the server reports as not connected is shown honestly and never queried.
const unavailableType = computed(() => {
  const type = applied.value.adType
  if (type === 'all') return null
  return options.data.value?.adTypes?.find((entry) => entry.adType === type && !entry.available) ?? null
})

const trendMetrics = ref<CampaignMetricKey[]>(['cost', 'adOrders'])
const SUMMARY_KPI_KEYS = ['cost', 'adSales', 'acos', 'roiOrRoas', 'adOrders', 'clicks', 'ctr', 'cpc'] as const
const summaryKpiDefs = SUMMARY_KPI_KEYS.map((key) => metricDef(CAMPAIGN_METRICS, key))
const DETAIL_KPI_KEYS = ['cost', 'adSales', 'acos', 'roiOrRoas'] as const
const detailKpiDefs = DETAIL_KPI_KEYS.map((key) => metricDef(CAMPAIGN_METRICS, key))
// Bumped when a fixed reporting refresh finishes: every result of this page is read again (no collection is started here).
const refreshTick = ref(0)

const isZh = computed(() => /[\u4e00-\u9fff]/.test(t('campaigns.title')))
const rowInspectHint = computed(() => (isZh.value ? '点击行查看详情（Esc 关闭）' : 'Select row for detail (Esc to close)'))
const openFullDetailLabel = computed(() => `${t('detail.title')} ↗`)

const selectedRow = ref<CampaignRow | null>(null)
const detailCloseRef = ref<HTMLButtonElement | null>(null)
const selectedKey = computed(() => (selectedRow.value ? campaignRowKey(selectedRow.value) : null))

function onSelectRow(row: CampaignRow | null): void {
  selectedRow.value = row
  if (row && typeof window !== 'undefined' && window.innerWidth <= 1220) {
    void nextTick(() => detailCloseRef.value?.focus({ preventScroll: true }))
  }
}

function closeDetail(): void {
  const key = selectedKey.value
  selectedRow.value = null
  if (!key || typeof document === 'undefined') return
  void nextTick(() => {
    for (const el of document.querySelectorAll<HTMLElement>('[data-campaign-key]')) {
      if (el.dataset.campaignKey === key) {
        el.focus({ preventScroll: true })
        break
      }
    }
  })
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented || !selectedRow.value) return
  if (typeof document !== 'undefined' && document.querySelector('.el-popper[aria-hidden="false"]')) return
  event.preventDefault()
  closeDetail()
}

onMounted(() => {
  void options.run(null)
  if (typeof window !== 'undefined') window.addEventListener('keydown', onWindowKeydown)
})
onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('keydown', onWindowKeydown)
})

watch([currentScopeKey, qs.revision, refreshTick, unavailableType], () => {
  selectedRow.value = null
})

watch(
  [currentScopeKey, qs.revision, refreshTick, unavailableType],
  () => {
    if (unavailableType.value) {
      overview.abort()
      overview.reset()
      return
    }
    void overview.run(scope.value)
  },
  { immediate: true },
)

// Returning to the flat ledger verifies the current published result. Only an identical in-flight read is shared.
// Completed data is never reused without a server read; Apply, refresh and query changes still re-query.
let flatKey: string | null = null
watch(
  [() => JSON.stringify(listRequest.value), () => applied.value.view, qs.revision, refreshTick, unavailableType],
  () => {
    if (unavailableType.value) {
      flatKey = null
      list.abort()
      list.reset()
      return
    }
    if (applied.value.view !== 'flat') return
    const key = `${JSON.stringify(listRequest.value)}#${qs.revision.value}#${refreshTick.value}`
    if (key === flatKey && list.phase.value === 'loading') return
    flatKey = key
    void list.run(listRequest.value)
  },
  { immediate: true },
)

const overviewStale = computed(() => qs.isDirty.value || isResultStale(overview.phase.value, overview.dataParams.value, scope.value))
const listStale = computed(() => qs.isDirty.value || isResultStale(list.phase.value, list.dataParams.value, listRequest.value))

const listData = computed(() => (applied.value.view === 'flat' ? list.data.value : null))
const currencyLines = computed(() => listData.value?.totals?.length ?? 0)
const overviewTotals = computed(() => overview.data.value?.item?.totals ?? null)
const activeConversion = computed(() => listData.value?.conversion ?? overview.data.value?.conversion ?? null)
// Classified view: every filter / sort / size / comparison change returns its category pagers to page 1.
const resetKey = computed(() => JSON.stringify([currentScopeKey.value, applied.value.sort, applied.value.pageSize]))

watch(
  () => list.data.value,
  (data) => {
    if (!data || !selectedKey.value) return
    const fresh = data.rows.find((row) => campaignRowKey(row) === selectedKey.value)
    if (fresh) selectedRow.value = fresh
  },
)

const selectedAddress = computed<CampaignAddress | null>(() =>
  selectedRow.value
    ? {
        marketId: selectedRow.value.identity.marketId,
        campaignId: selectedRow.value.identity.campaignId,
        startDate: applied.value.startDate,
        endDate: applied.value.endDate,
        displayCurrency: applied.value.displayCurrency,
      }
    : null,
)
const selectedDetailHref = computed(() =>
  selectedRow.value
    ? router.resolve({
        name: 'adv-campaign-detail',
        params: { marketId: selectedRow.value.identity.marketId, campaignId: selectedRow.value.identity.campaignId },
        query: {
          from: applied.value.startDate,
          to: applied.value.endDate,
          cur: applied.value.displayCurrency === DEFAULT_DISPLAY_CURRENCY ? undefined : applied.value.displayCurrency,
        },
      }).href
    : '',
)
const selectedMarket = computed(() =>
  selectedRow.value ? (formatShopSite(selectedRow.value.identity.shopName, selectedRow.value.identity.siteName) ?? selectedRow.value.identity.marketId) : '',
)
const selectedUsage = computed(() => selectedRow.value?.usage?.current ?? null)
const selectedUsageTone = computed(() => (selectedUsage.value ? usageTone(selectedUsage.value.state, selectedUsage.value.ratio) : 'none'))
const selectedUsagePct = computed(() => `${Math.round(usageArcFraction(selectedUsageTone.value, selectedUsage.value?.ratio ?? null) * 100)}%`)
const selectedUsageText = computed(() =>
  selectedUsage.value
    ? usageLabel(selectedUsage.value.state, selectedUsage.value.ratio, selectedUsage.value.sumCost.value !== null || selectedUsage.value.sumBudget.value !== null)
    : null,
)
const targetingLabel = (mode: string): string => t(`targeting.${mode}` as MessageKey)
const categoryLabel = (category: string): string => t(`category.${category}` as MessageKey)

function setView(value: string | number | boolean | undefined): void {
  qs.patchApplied({ view: value as CampaignView, page: 1 })
}
function setTargeting(value: string | number | boolean | undefined): void {
  qs.patchApplied({ targetingMode: String(value) as 'all' | 'manual' | 'automatic', page: 1 })
}
function setCompare(value: string | number | boolean): void {
  qs.patchApplied({ comparisonEnabled: Boolean(value), page: 1 })
}
function setSort(value: SortSpec<string>): void {
  qs.patchApplied({ sort: value as SortSpec<CampaignSortField>, page: 1 })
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
  <PageFrame dense inline-tabs layout="data" :title="t('campaigns.title')">
    <template #context>
      <span class="ads-date-pill yfn-num">{{ applied.startDate }} ~ {{ applied.endDate }}</span>
      <span class="ads-chip">{{ applied.displayCurrency === 'original' ? t('provenance.currencyPerRow') : applied.displayCurrency }}</span>
    </template>
    <template #tabs>
      <el-radio-group class="yfn-seg" :model-value="applied.view" size="small" :aria-label="t('ads.view.label')" @update:model-value="setView">
        <el-radio-button value="flat">{{ t('campaigns.viewFlat') }}</el-radio-button>
        <el-radio-button value="classified">{{ t('ads.view.classified') }}</el-radio-button>
      </el-radio-group>
    </template>
    <template #actions>
      <ReportingRefresh @completed="refreshTick++" />
    </template>

    <template #query>
      <AdsFilterBar
        :draft="qs.draft.value"
        :options="options.data.value"
        :options-loading="options.phase.value === 'loading'"
        :options-failed="options.phase.value === 'error'"
        :dirty="qs.isDirty.value"
        :issues="qs.issues.value"
        :loading="list.phase.value === 'loading'"
        @apply="qs.apply"
        @discard="qs.discard"
        @reset="qs.reset"
      />
    </template>

    <template #scope>
      <div
        v-if="
          (applied.comparisonEnabled && (listData?.comparison?.previousPeriod || listData?.comparison?.unavailableReason)) ||
          (listData !== null && ((listData.conversion !== null && listData.conversion.applied !== 'original') || applied.displayCurrency !== 'original'))
        "
        class="campaign-scope"
      >
        <span v-if="applied.comparisonEnabled && listData?.comparison?.previousPeriod" class="ads-chip ads-chip--info yfn-num">{{ t('ads.range.previous', { start: listData.comparison.previousPeriod.start, end: listData.comparison.previousPeriod.end }) }}</span>
        <span v-if="applied.comparisonEnabled && listData?.comparison?.unavailableReason" class="ads-chip ads-chip--warn">{{ listData.comparison.unavailableReason }}</span>
        <ConversionNote v-if="listData" :conversion="listData.conversion" :requested="applied.displayCurrency" />
      </div>
    </template>

    <template #trend>
      <p v-if="unavailableType" class="ads-notice ads-notice--info" role="status">{{ unavailableType.unavailableReason ?? t('ads.adType.notConnected') }}</p>
      <DataState
        v-else
        :phase="overview.phase.value"
        :error="overview.error.value"
        :has-data="overview.data.value !== null"
        :is-empty="overview.data.value?.item === null"
        :meta="overview.data.value"
        :stale="overviewStale"
        :skeleton-rows="1"
        @retry="overview.retry"
      >
        <div class="campaign-overview">
          <section v-if="overviewTotals !== null" class="ads-ribbon" :aria-label="t('kpi.overviewLabel')">
            <p v-if="overviewTotals.length === 0" class="ads-sub">{{ t('kpi.noTotals') }}</p>
            <div v-for="(group, index) in overviewTotals" :key="group.currency ?? `none-${index}`" class="ads-ribbon__line">
              <div class="ads-ribbon__metrics">
                <span class="ads-chip ads-chip--on yfn-mono">{{ group.currency ?? t('kpi.noCurrency') }}</span>
                <span v-for="def in summaryKpiDefs" :key="def.key" class="ads-ribbon__item" :title="def.hintKey ? t(def.hintKey) : undefined">
                  <span class="ads-ribbon__lbl">{{ t(def.labelKey) }}</span>
                  <strong class="ads-ribbon__val yfn-num">
                    <MetricValue :metric="group.metrics[def.key]" :format="def.format" /><span v-if="def.key === 'roiOrRoas' && group.metrics[def.key]?.value" class="campaign-roas-x">x</span>
                  </strong>
                  <ComparisonDelta v-if="applied.comparisonEnabled && group.comparison?.[def.key]" :cmp="group.comparison?.[def.key]" :format="def.format" :polarity="def.polarity" compact />
                </span>
              </div>
              <div v-if="index === 0 && (overview.data.value?.item?.coverage?.missingDates.length ?? 0) > 0" class="ads-ribbon__meta">
                <span class="ads-chip ads-chip--warn yfn-num">{{ t('trend.coverage', { covered: overview.data.value?.item?.coverage?.coveredDays ?? '?', expected: overview.data.value?.item?.coverage?.expectedDays ?? '?', missing: overview.data.value?.item?.coverage?.missingDates.length ?? 0 }) }}</span>
              </div>
            </div>
          </section>
          <AdsTrendPanel
            v-model:selected="trendMetrics"
            :series="overview.data.value?.item?.trend ?? null"
            :coverage="overview.data.value?.item?.coverage ?? null"
            :comparison="overview.data.value?.comparison ?? null"
          >
            <template v-if="overview.data.value" #context>
              <ConversionNote :conversion="overview.data.value.conversion" :requested="applied.displayCurrency" />
            </template>
          </AdsTrendPanel>
        </div>
      </DataState>
    </template>

    <section v-table-viewport="'.ads-scroll'" class="ads-sheet" :aria-label="t('campaigns.results')">
      <div class="ads-sheet__bar">
        <div class="ads-head__main">
          <h2 class="ads-title">{{ t('campaigns.results') }}</h2>
          <span class="ads-chip ads-chip--on">{{ applied.view === 'flat' ? t('campaigns.viewFlat') : t('ads.view.classified') }}</span>
          <strong v-if="listData && listData.count !== null" class="ads-fact yfn-num">{{ t('ads.total.campaigns', { count: listData.count }) }}</strong>
          <span class="ads-sub">{{ rowInspectHint }}</span>
        </div>
        <div class="ads-head__tools">
          <span class="ads-toolgroup" role="group" :aria-label="t('ads.targeting.label')">
            <span class="ads-tool__label" aria-hidden="true">{{ t('filter.targeting') }}</span>
            <el-radio-group class="yfn-seg" :model-value="applied.targetingMode" size="small" :aria-label="t('ads.targeting.label')" @update:model-value="setTargeting">
              <el-radio-button value="all">{{ t('ads.targeting.all') }}</el-radio-button>
              <el-radio-button value="automatic">{{ t('targeting.automatic') }}</el-radio-button>
              <el-radio-button value="manual">{{ t('targeting.manual') }}</el-radio-button>
            </el-radio-group>
          </span>
          <label class="ads-toolgroup ads-tool">
            <el-switch :model-value="applied.comparisonEnabled" size="small" :aria-label="t('filter.compare')" @update:model-value="setCompare" />
            <span class="ads-tool__label" :title="t('ads.compare.hint')">{{ t('filter.compare') }}</span>
          </label>
        </div>
      </div>
      <p v-if="currencyLines > 1" class="ads-notice ads-notice--info" role="note">{{ t('ads.total.mixedNote') }}</p>

      <p v-if="unavailableType" class="ads-empty" role="status">
        <strong>{{ unavailableType.adType }} - {{ t('ads.adType.notConnected') }}</strong><br />
        {{ unavailableType.unavailableReason ?? t('ads.adType.notConnectedDetail') }}
      </p>
      <template v-else>
        <div class="ads-work-split" :class="{ 'has-detail': selectedRow !== null }">
          <div class="ads-work-split__main">
            <DataState
              v-if="applied.view === 'flat'"
              :phase="list.phase.value"
              :error="list.error.value"
              :has-data="list.data.value !== null"
              :is-empty="(list.data.value?.rows.length ?? 0) === 0"
              :meta="list.data.value"
              :stale="listStale"
              :empty-title="t('campaigns.empty')"
              @retry="list.retry"
            >
              <CampaignLedger
                :rows="list.data.value?.rows ?? []"
                :totals="list.data.value?.totals ?? null"
                :count="list.data.value?.count ?? null"
                :page="applied.page"
                :page-size="applied.pageSize"
                :sort="applied.sort"
                :compare="applied.comparisonEnabled"
                :start-date="applied.startDate"
                :end-date="applied.endDate"
                :cohort="list.data.value?.comparisonCohort?.campaignsWithPreviousData ?? null"
                :selected-key="selectedKey"
                @sort="setSort"
                @select="onSelectRow"
              />
            </DataState>
            <ClassifiedView
              v-else
              :scope="scope"
              :sort="applied.sort"
              :page-size="applied.pageSize"
              :compare="applied.comparisonEnabled"
              :start-date="applied.startDate"
              :end-date="applied.endDate"
              :reset-key="resetKey"
              :revision="qs.revision.value + refreshTick"
              :selected-key="selectedKey"
              @sort="setSort"
              @select="onSelectRow"
            />
          </div>

          <div v-if="selectedRow" class="ads-detail-backdrop" aria-hidden="true" @click="closeDetail" />
          <aside v-if="selectedRow" class="ads-detail-pane" :aria-label="`${selectedRow.identity.name} - ${t('detail.title')}`">
            <header class="ads-dp__head">
              <div>
                <h3 class="ads-dp__title">{{ selectedRow.identity.name }}</h3>
                <div class="ads-dp__sub">
                  <span class="ads-chip ads-chip--on yfn-mono">{{ selectedRow.identity.adType }}</span>
                  <span v-if="selectedMarket" class="ads-chip">{{ selectedMarket }}</span>
                  <span class="ads-chip yfn-mono">{{ selectedRow.identity.currency }}</span>
                  <CodeTag kind="state" :value="selectedRow.identity.status.stateCode" />
                  <CodeTag kind="serving" :value="selectedRow.identity.status.deliveryStatus" />
                </div>
              </div>
              <button ref="detailCloseRef" type="button" class="ads-dp__close" :aria-label="`${t('common.dismiss')} (Esc)`" :title="`${t('common.dismiss')} (Esc)`" @click="closeDetail">✕</button>
            </header>
            <div class="ads-dp__bar">
              <a :href="selectedDetailHref" target="_blank" rel="noopener noreferrer" class="ads-dp__full" :title="t('ads.campaign.openNewTab')">{{ openFullDetailLabel }}</a>
              <ConversionNote :conversion="activeConversion" :requested="applied.displayCurrency" />
            </div>
            <div class="ads-dp__body">
              <div class="ads-dp__kpis">
                <div v-for="def in detailKpiDefs" :key="def.key" class="ads-dp__kpi">
                  <span class="ads-dp__kpi-lbl">{{ t(def.labelKey) }}</span>
                  <span class="ads-dp__kpi-val"><MetricCell :field="def.key" :metric="selectedRow.metrics[def.key]" :comparison="selectedRow.comparison?.[def.key]" :compare="applied.comparisonEnabled" /></span>
                </div>
              </div>
              <div class="ads-dp__budget">
                <div class="ads-dp__budget-top">
                  <span>{{ t('metric.dailyBudget') }} · {{ t('ads.usage.title') }}</span>
                  <span class="ads-dp__budget-val yfn-num">
                    <MetricValue :metric="selectedRow.metrics.dailyBudget" format="currency" />
                    <span v-if="selectedUsageText" class="ads-sub">({{ selectedUsageText }})</span>
                    <BudgetUsageCell v-if="selectedRow.usage && selectedAddress" :usage="selectedRow.usage.current" :address="selectedAddress" period="current" />
                  </span>
                </div>
                <div v-if="selectedUsage" class="ads-dp__track" aria-hidden="true">
                  <div class="ads-dp__fill" :class="{ 'ads-dp__fill--mid': selectedUsageTone === 'mid', 'ads-dp__fill--over': selectedUsageTone === 'over' }" :style="{ width: selectedUsagePct }" />
                </div>
                <span v-if="selectedUsage" class="ads-sub yfn-num">{{ t('ads.usage.pairedDays') }}: {{ selectedUsage.pairedDays }} / {{ selectedUsage.expectedDays }}</span>
              </div>
              <div class="ads-dp__funnel">
                <div class="ads-dp__step">
                  <span class="ads-dp__step-lbl">{{ t('metric.impressions') }}</span>
                  <span class="ads-dp__step-val yfn-num"><MetricValue :metric="selectedRow.metrics.impressions" format="integer" /></span>
                  <span class="ads-dp__step-rate yfn-num">{{ t('metric.costShare') }} <MetricValue :metric="selectedRow.metrics.costShare" format="percent" /></span>
                </div>
                <div class="ads-dp__step">
                  <span class="ads-dp__step-lbl">{{ t('metric.clicks') }}</span>
                  <span class="ads-dp__step-val yfn-num"><MetricValue :metric="selectedRow.metrics.clicks" format="integer" /></span>
                  <span class="ads-dp__step-rate yfn-num">{{ t('metric.ctr') }} <MetricValue :metric="selectedRow.metrics.ctr" format="percent" /></span>
                </div>
                <div class="ads-dp__step">
                  <span class="ads-dp__step-lbl">{{ t('metric.adOrders') }}</span>
                  <span class="ads-dp__step-val yfn-num"><MetricValue :metric="selectedRow.metrics.adOrders" format="integer" /></span>
                  <span class="ads-dp__step-rate yfn-num">{{ t('metric.cvr') }} <MetricValue :metric="selectedRow.metrics.cvr" format="percent" /></span>
                </div>
              </div>
              <dl class="ads-dp__kv">
                <div class="ads-dp__kv-row"><dt>{{ t('campaign.campaignId') }}</dt><dd class="yfn-mono">{{ selectedRow.identity.campaignId }}</dd></div>
                <div class="ads-dp__kv-row"><dt>{{ t('filter.targeting') }}</dt><dd>{{ targetingLabel(selectedRow.identity.targetingMode) }} · {{ categoryLabel(selectedRow.identity.targetingCategory) }}</dd></div>
                <div class="ads-dp__kv-row"><dt>{{ t('campaign.portfolio') }}</dt><dd>{{ selectedRow.identity.portfolioName ?? '—' }}</dd></div>
                <div class="ads-dp__kv-row"><dt>{{ t('metric.cpc') }} / {{ t('metric.cpa') }}</dt><dd class="yfn-num"><MetricValue :metric="selectedRow.metrics.cpc" format="currency" /> / <MetricValue :metric="selectedRow.metrics.cpa" format="currency" /></dd></div>
                <div v-if="selectedRow.identity.metadataDate" class="ads-dp__kv-row"><dt>{{ t('ads.detail.asOf') }}</dt><dd class="yfn-mono">{{ selectedRow.identity.metadataDate }}</dd></div>
                <div v-if="selectedRow.identity.status.observedAt" class="ads-dp__kv-row"><dt>{{ t('detail.statusObserved') }}</dt><dd class="yfn-mono">{{ formatTimestamp(selectedRow.identity.status.observedAt) ?? selectedRow.identity.status.observedAt }}</dd></div>
              </dl>
              <p v-if="selectedRow.identity.status.overriddenByParent" class="ads-dp__note ads-dp__note--warn">{{ t('status.parentOverride') }}</p>
              <p v-if="currencyLines > 1" class="ads-dp__note">{{ t('ads.share.mixedCurrency') }}</p>
            </div>
          </aside>
        </div>

        <div v-if="applied.view === 'flat'" class="ads-sheet__foot">
          <TablePager
            :page="applied.page"
            :page-size="applied.pageSize"
            :count="list.data.value?.count ?? null"
            :rows-on-page="list.data.value?.rows.length ?? 0"
            :page-sizes="LEDGER_PAGE_SIZES"
            :disabled="list.phase.value === 'loading'"
            @update:page="setPage"
            @update:page-size="setPageSize"
          />
        </div>
        <div v-else class="ads-sheet__foot">
          <el-select :model-value="applied.pageSize" class="campaign-size" :aria-label="t('pager.pageSize')" @update:model-value="setPageSize">
            <el-option v-for="size in LEDGER_PAGE_SIZES" :key="size" :label="t('pager.perPage', { size })" :value="size" />
          </el-select>
        </div>
      </template>
    </section>
  </PageFrame>
  </el-config-provider>
</template>

<style scoped>
/* Applied scope summary under the filters: range, previous period and currency conversion of the displayed result. */
.campaign-scope {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
}

.campaign-overview {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.campaign-roas-x {
  color: var(--yfn-text-secondary);
  font-weight: var(--yfn-fw-semibold);
}

.campaign-size {
  width: 132px;
}
</style>
