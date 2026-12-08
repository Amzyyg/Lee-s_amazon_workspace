<script setup lang="ts">
// Campaign workbench (legacy list/overview/classified workflow). Order: compact header (title, applied range, segmented
// Flat | Classified view) -> filter panel (label-over-control grid) -> collapsible overview trend panel -> ONE results
// panel: head (title, campaign count | targeting segment, comparison switch), context line (range, previous period,
// conversion, mixed-currency note), Flat ledger (server sort/page of the whole filtered population) or Classified
// (SP/SD/SB sections, SP categories), footer pager.
// The campaign name opens the detail in a new tab with the dates of the displayed result.
import { computed, onMounted, ref, watch } from 'vue'
import { fetchAdsOptions, fetchAdsOverview, fetchCampaigns } from '../../api/advertising'
import PageFrame from '../../components/layout/PageFrame.vue'
import ConversionNote from '../../components/value/ConversionNote.vue'
import DataState from '../../components/state/DataState.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import { useQueryState } from '../../composables/useQueryState'
import { provideDisplayCurrency } from '../../composables/useDisplayCurrency'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { CampaignMetricKey, CampaignSortField } from '../../types/advertising'
import type { SortSpec } from '../../types/common'
import { isResultStale } from '../../utils/stale'
import './ads.css'
import { LEDGER_PAGE_SIZES, campaignCodec, scopeKey, toListRequest, toScope, type CampaignView } from './campaignCodec'
import AdsTrendPanel from './components/AdsTrendPanel.vue'
import AdsFilterBar from './components/AdsFilterBar.vue'
import ReportingRefresh from './components/ReportingRefresh.vue'
import CampaignLedger from './campaigns/CampaignLedger.vue'
import ClassifiedView from './campaigns/ClassifiedView.vue'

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

onMounted(() => void options.run(null))

// An ad type that the server reports as not connected is shown honestly and never queried.
const unavailableType = computed(() => {
  const type = applied.value.adType
  if (type === 'all') return null
  return options.data.value?.adTypes?.find((entry) => entry.adType === type && !entry.available) ?? null
})

const trendMetrics = ref<CampaignMetricKey[]>(['cost', 'adOrders'])
// Bumped when a fixed reporting refresh finishes: every result of this page is read again (no collection is started here).
const refreshTick = ref(0)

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
// Classified view: every filter / sort / size / comparison change returns its category pagers to page 1.
const resetKey = computed(() => JSON.stringify([currentScopeKey.value, applied.value.sort, applied.value.pageSize]))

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
    <template #tabs>
      <el-radio-group :model-value="applied.view" size="small" :aria-label="t('ads.view.label')" @update:model-value="setView">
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
        :skeleton-rows="2"
        @retry="overview.retry"
      >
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
      </DataState>
    </template>

    <section v-table-viewport="'.ads-scroll'" class="ads-sheet" :aria-label="t('campaigns.results')">
      <div class="ads-sheet__bar">
        <div class="ads-head__main">
          <h2 class="ads-title">{{ t('campaigns.results') }}</h2>
          <span class="ads-chip ads-chip--on">{{ applied.view === 'flat' ? t('campaigns.viewFlat') : t('ads.view.classified') }}</span>
          <strong v-if="listData && listData.count !== null" class="ads-fact yfn-num">{{ t('ads.total.campaigns', { count: listData.count }) }}</strong>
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
      <template v-else-if="applied.view === 'flat'">
        <DataState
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
            @sort="setSort"
          />
        </DataState>
        <div class="ads-sheet__foot">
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
      </template>
      <template v-else>
        <ClassifiedView
          :scope="scope"
          :sort="applied.sort"
          :page-size="applied.pageSize"
          :compare="applied.comparisonEnabled"
          :start-date="applied.startDate"
          :end-date="applied.endDate"
          :reset-key="resetKey"
          :revision="qs.revision.value + refreshTick"
          @sort="setSort"
        />
        <div class="ads-sheet__foot">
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

.campaign-size {
  width: 132px;
}
</style>
