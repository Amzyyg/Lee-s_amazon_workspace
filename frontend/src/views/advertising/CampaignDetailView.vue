<script setup lang="ts">
// Campaign detail (legacy workflow). Order: back + campaign name + context status strip (combined site, status, serving,
// budget, ad type + targeting, portfolio) | currency + refresh -> date command card (dates, apply, budget utilization) ->
// module navigation strip Ad groups | Targets | Search terms | Global search terms | Global target terms ->
// campaign-wide placements panel (collapsible, lazy) -> ONE report panel: head (active module title, row count | the
// report's range / source / notes), context line (report conversion), drilldown scope bar, selection, copy and read-only
// removal simulations. Opened in its own tab from the campaign list.
// Dates are this page's own (URL). Applying new dates clears every selection and simulation result.
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { DisplayCurrency } from '../../types/currency'
import { fetchAdsOptions, fetchCampaignDetail } from '../../api/advertising'
import { fetchReport, fetchWindows } from '../../api/adsWorkflow'
import PageFrame from '../../components/layout/PageFrame.vue'
import KpiBand from '../../components/metrics/KpiBand.vue'
import DataState from '../../components/state/DataState.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import CurrencySelect from '../../components/form/CurrencySelect.vue'
import ConversionNote from '../../components/value/ConversionNote.vue'
import { provideDisplayCurrency } from '../../composables/useDisplayCurrency'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { CAMPAIGN_METRICS, metricDef } from '../../config/metrics'
import { t, type MessageKey } from '../../i18n'
import { useAdsSelectionStore } from '../../stores/adsSelection'
import {
  type CampaignAddress,
  type GlobalSubject,
  type ReportKind,
  type ReportRequest,
  type ReportResponse,
  type SourceLatest,
  type TargetReportRow,
  type TermWindowId,
  type WindowsState,
} from '../../types/adsWorkflow'
import type { SortSpec } from '../../types/common'
import { localTodayIso } from '../../utils/dates'
import { isResultStale } from '../../utils/stale'
import './ads.css'
import { presetRange } from './adsDates'
import { LEDGER_PAGE_SIZES } from './campaignCodec'
import { DETAIL_TABS, detailCodec, drillOf, type DetailTab } from './detailCodec'
import ReportingRefresh from './components/ReportingRefresh.vue'
import ContextBand from './detail/ContextBand.vue'
import CampaignContextStatus from './detail/CampaignContextStatus.vue'
import GlobalPanel from './detail/GlobalPanel.vue'
import PlacementSection from './detail/PlacementSection.vue'
import ReportInfo from './detail/ReportInfo.vue'
import ReportTable from './detail/ReportTable.vue'
import { useReportLoader } from './detail/useReportLoader'
import ScopeBar from './detail/ScopeBar.vue'
import SearchTermsPanel from './detail/SearchTermsPanel.vue'
import SelectionTray from './detail/SelectionTray.vue'
import SimulationDock from './detail/SimulationDock.vue'
import TermInspector from './detail/TermInspector.vue'
import { distinctLines, groupCount, selectionScopeKey } from './selection'

const route = useRoute()
const router = useRouter()
const qs = useQueryState(detailCodec)
const selection = useAdsSelectionStore()

const applied = computed(() => qs.applied.value)
provideDisplayCurrency(computed(() => applied.value.currency))
const address = computed<CampaignAddress>(() => ({
  marketId: String(route.params.marketId ?? ''),
  campaignId: String(route.params.campaignId ?? ''),
  startDate: applied.value.startDate,
  endDate: applied.value.endDate,
  displayCurrency: applied.value.currency,
}))
const datesIssues = computed(() => detailCodec.validate(applied.value).map((issue) => t(issue.messageKey)))
const valid = computed(() => datesIssues.value.length === 0 && address.value.marketId !== '' && address.value.campaignId !== '')
const draftIssues = computed(() => qs.issues.value.map((issue) => t(issue.messageKey)))
const identityKey = computed(() => `${address.value.marketId}:${address.value.campaignId}`)
// Bumped when a fixed reporting refresh finishes: the page re-reads its results (this page starts no collection).
const refreshTick = ref(0)
const revision = computed(() => qs.revision.value + refreshTick.value)

// ---- header ----
const detail = useRequest((params: CampaignAddress, signal) => fetchCampaignDetail(params, signal, false))
const adsOptions = useRequest(fetchAdsOptions)
function setCurrency(value: DisplayCurrency): void {
  qs.patchApplied({ currency: value })
}
const detailStale = computed(() => qs.isDirty.value || isResultStale(detail.phase.value, detail.dataParams.value, address.value))
const identity = computed(() => detail.data.value?.item?.identity ?? null)
const automatic = computed(() => identity.value?.targetingMode === 'automatic')
const DETAIL_KPI_KEYS = ['cost', 'adSales', 'acos', 'adOrders', 'clicks', 'ctr'] as const
const detailKpiDefs = DETAIL_KPI_KEYS.map((key) => metricDef(CAMPAIGN_METRICS, key))
const detailTotals = computed(() => detail.data.value?.item?.overview?.totals ?? null)

// ---- local (not URL) table state ----
const DEFAULT_SORT: SortSpec<string> = { field: 'cost', direction: 'desc' }
const sorts = reactive<Record<'adGroups' | 'targets' | 'searchTerms', SortSpec<string> | null>>({
  adGroups: { ...DEFAULT_SORT },
  targets: { ...DEFAULT_SORT },
  searchTerms: { ...DEFAULT_SORT },
})
const page = ref(1)
const pageSize = ref(50)
const aggregate = ref(false)
const compare = ref(false)
const shown = ref<Record<TermWindowId, boolean>>({ selected: true, d7: true, d14: true, d30: true })
const inspectKey = ref<string | null>(null)
const termDock = ref<'term' | 'sim' | null>(null)
const targetSimOpen = ref(false)
const names = ref<{ group: string | null; target: string | null }>({ group: null, target: null })

// Global tabs: one reusable subject, ASIN choice, aggregation, filter and page (kept across tab switches).
const globalSubject = ref<GlobalSubject | null>(null)
const globalAsin = ref<string | null>(null)
const globalAggregate = ref(false)
const globalText = ref('')
const globalPage = ref(1)

const tab = computed<DetailTab>(() => (automatic.value && applied.value.tab === 'globalTargets' ? 'globalTerms' : applied.value.tab))
const drill = computed(() => drillOf(applied.value, names.value))
const tabs = computed(() => DETAIL_TABS.filter((entry) => !(entry === 'globalTargets' && automatic.value)))
const tabLabel = (entry: DetailTab): string => t(`ads.tab.${entry}` as MessageKey)

function closeInspect(): void {
  inspectKey.value = null
  if (termDock.value === 'term') termDock.value = null
}

// ---- reports (only the active tab is requested) ----
const groupsReq = useRequest<ReportRequest, ReportResponse<'adGroups'>>((p, s) => fetchReport({ ...p, report: 'adGroups' as const }, s))
const targetsReq = useRequest<ReportRequest, ReportResponse<'targets'>>((p, s) => fetchReport({ ...p, report: 'targets' as const }, s))
const termsReq = useRequest<ReportRequest, ReportResponse<'searchTerms'>>((p, s) => fetchReport({ ...p, report: 'searchTerms' as const }, s))
const windowsReq = useRequest(fetchWindows)

function reportRequest(report: Exclude<ReportKind, 'placements'>): ReportRequest {
  const scope = drill.value
  const useGroup = report !== 'adGroups' && scope !== null
  const useTarget = report === 'searchTerms' && scope?.target != null
  return {
    address: address.value,
    report,
    adGroupId: useGroup ? scope.adGroupId : null,
    targetFamily: useTarget ? scope!.target!.family : null,
    targetId: useTarget ? scope!.target!.id : null,
    aggregate: report === 'searchTerms' && aggregate.value,
    sort: sorts[report],
    page: page.value,
    pageSize: pageSize.value,
  }
}

const currentReport = computed<ReportRequest | null>(() =>
  valid.value && (tab.value === 'adGroups' || tab.value === 'targets' || tab.value === 'searchTerms') ? reportRequest(tab.value) : null,
)
const activeHandle = computed(() => (tab.value === 'adGroups' ? groupsReq : tab.value === 'targets' ? targetsReq : termsReq))

// One watcher starts the active tab's report. A tab revisited with the exact same request and revision whose handle still
// holds/awaits that answer is not requested again; idle/error handles, Apply, refresh and every changed query still send.
const reportLoader = useReportLoader({
  request: () => currentReport.value,
  revision: () => revision.value,
  handleFor: (report) => (report === 'adGroups' ? groupsReq : report === 'targets' ? targetsReq : termsReq),
})

const reportStale = computed(
  () => qs.isDirty.value || (currentReport.value !== null && isResultStale(activeHandle.value.phase.value, activeHandle.value.dataParams.value, currentReport.value)),
)

// Period comparison is a SEPARATE request for the same page: toggling it never reloads the main table.
const windowsRequest = computed<ReportRequest | null>(() => (valid.value && tab.value === 'searchTerms' && compare.value ? reportRequest('searchTerms') : null))
watch(
  () => `${JSON.stringify(windowsRequest.value)}#${revision.value}`,
  () => {
    const request = windowsRequest.value
    if (request === null) {
      windowsReq.abort()
      return
    }
    const { report: _report, ...rest } = request
    void _report
    void windowsReq.run(rest)
  },
  { immediate: true },
)
const windowsState = computed<WindowsState>(() => {
  if (!compare.value) return { status: 'off' }
  if (windowsReq.phase.value === 'error') return { status: 'error', message: windowsReq.error.value?.reason ?? windowsReq.error.value?.message ?? t('ads.window.failedShort') }
  const item = windowsReq.data.value?.item ?? null
  const request = windowsRequest.value
  if (item === null || request === null || windowsReq.phase.value === 'loading') return { status: 'loading' }
  const { report: _report, ...rest } = request
  void _report
  return isResultStale('success', windowsReq.dataParams.value, rest) ? { status: 'loading' } : { status: 'ready', data: item }
})
function retryWindows(): void {
  void windowsReq.retry()
}

// ---- detail header + store scope ----
const scopeKey = computed(() => selectionScopeKey(address.value.marketId, address.value.campaignId, address.value.startDate, address.value.endDate))
watch(
  scopeKey,
  (key) => {
    selection.setScope(key)
  },
  { immediate: true },
)
let loadedIdentity: string | null = null
watch(
  [() => JSON.stringify(address.value), revision, () => JSON.stringify(applied.value), refreshTick],
  ([addressKey, , queryKey, refresh], previous) => {
    // Tab/group/target changes affect reports, not the already validated campaign header.
    // An explicit same-query apply or reporting refresh still reloads the header.
    if (previous && addressKey === previous[0] && queryKey !== previous[2] && refresh === previous[3]) return
    if (loadedIdentity !== null && loadedIdentity !== identityKey.value) {
      detail.reset()
      resetLocal()
    }
    loadedIdentity = identityKey.value
    if (valid.value) void detail.run(address.value)
  },
  { immediate: true },
)
// New dates: results and selections belong to the old dates; paging returns to 1; the drilldown scope is kept.
watch(
  () => `${address.value.startDate}|${address.value.endDate}`,
  () => {
    page.value = 1
    globalPage.value = 1
    closeInspect()
  },
)

function resetLocal(): void {
  reportLoader.clear() // another campaign: no earlier report key may be reused
  page.value = 1
  aggregate.value = false
  compare.value = false
  names.value = { group: null, target: null }
  globalSubject.value = null
  globalAsin.value = null
  globalAggregate.value = false
  globalText.value = ''
  globalPage.value = 1
  inspectKey.value = null
  termDock.value = null
  targetSimOpen.value = false
  selection.reset()
  selection.setScope(scopeKey.value)
}

onMounted(() => {
  void adsOptions.run(null)
  // A link without a valid range is shown as such; the form is pre-filled so a range can be chosen explicitly.
  if (!valid.value && !qs.draft.value.startDate) {
    const range = presetRange('last7', localTodayIso())
    qs.draft.value.startDate = range.start
    qs.draft.value.endDate = range.end
  }
})
onBeforeUnmount(() => selection.reset())

// ---- handlers ----
function setTab(value: string | number): void {
  qs.patchApplied({ tab: String(value) as DetailTab })
  page.value = 1
  closeInspect()
}
function setSort(report: 'adGroups' | 'targets' | 'searchTerms', value: SortSpec<string>): void {
  sorts[report] = value
  page.value = 1
  closeInspect()
}
function setPage(value: number): void {
  page.value = value
  closeInspect()
}
function setPageSize(value: number): void {
  pageSize.value = value
  page.value = 1
  globalPage.value = 1
  closeInspect()
}
function setAggregate(value: boolean): void {
  aggregate.value = value
  page.value = 1
  closeInspect()
}
// Leaving comparison: a selected-period sort becomes the same current metric; another period's sort falls back to cost.
function setCompare(value: boolean): void {
  compare.value = value
  if (value) return
  const field = sorts.searchTerms?.field ?? ''
  const [period, metric] = field.split('.')
  if (!metric) return
  sorts.searchTerms = period === 'selected' ? { field: metric, direction: sorts.searchTerms?.direction ?? 'desc' } : { ...DEFAULT_SORT }
  page.value = 1
}

function drillGroup(adGroupId: string, adGroupName: string | null): void {
  names.value = { group: adGroupName, target: null }
  qs.patchApplied({ adGroupId, targetFamily: null, targetId: null, tab: 'targets' })
  page.value = 1
  closeInspect()
}
function drillTarget(row: TargetReportRow): void {
  if (!row.adGroupId || !row.targetId) return
  names.value = { group: row.adGroupName, target: row.text }
  qs.patchApplied({ adGroupId: row.adGroupId, targetFamily: row.targetFamily, targetId: row.targetId, tab: 'searchTerms' })
  page.value = 1
  closeInspect()
}
function clearTarget(): void {
  names.value = { ...names.value, target: null }
  qs.patchApplied({ targetFamily: null, targetId: null })
  page.value = 1
  closeInspect()
}
function clearScope(): void {
  names.value = { group: null, target: null }
  qs.patchApplied({ adGroupId: null, targetFamily: null, targetId: null })
  page.value = 1
  closeInspect()
}

// Global handlers: a new subject resets the page; re-opening the same subject keeps ASIN and page.
function selectSubject(subject: GlobalSubject): void {
  if (!globalSubject.value || globalSubject.value.adGroupId !== subject.adGroupId || globalSubject.value.targetId !== subject.targetId) globalPage.value = 1
  globalSubject.value = subject
  qs.patchApplied({ tab: 'globalTargets' })
}
function openTargetRow(row: TargetReportRow): void {
  if (!row.adGroupId || !row.targetId) return
  selectSubject({ adGroupId: row.adGroupId, targetId: row.targetId, text: row.text, adGroupName: row.adGroupName, matchKind: row.matchKind, matchLabel: row.matchLabel, matchType: row.matchType })
}
function openAllKeywords(): void {
  if (globalSubject.value !== null) globalPage.value = 1
  globalSubject.value = null
  qs.patchApplied({ tab: 'globalTargets' })
}
function chooseAsin(value: string | null): void {
  globalAsin.value = value
  globalPage.value = 1
}
function setGlobalAggregate(value: boolean): void {
  globalAggregate.value = value
  globalPage.value = 1
}
function setGlobalText(value: string): void {
  globalText.value = value
  globalPage.value = 1
}

function toggleTermSim(): void {
  termDock.value = termDock.value === 'sim' ? null : 'sim'
}
function openInspect(key: string | null): void {
  inspectKey.value = key
  termDock.value = key === null ? (termDock.value === 'term' ? null : termDock.value) : 'term'
}
const inspectRow = computed(() => (inspectKey.value === null ? null : (termsReq.data.value?.rows.find((row) => row.stKey === inspectKey.value) ?? null)))

function goBack(): void {
  if (window.history.length > 1) router.back()
  else void router.push({ name: 'adv-campaigns' })
}
function onRange(value: { start: string; end: string }): void {
  qs.draft.value.startDate = value.start
  qs.draft.value.endDate = value.end
}

const targetLines = computed(() => distinctLines(selection.targets.map((c) => c.text)))
const targetGroups = computed(() => groupCount(selection.targets))
const targetBlocked = computed(() => selection.targets.filter((c) => !c.simulatable).length)
const activeGlobalKey = computed(() => (globalSubject.value ? JSON.stringify([globalSubject.value.adGroupId, globalSubject.value.targetId]) : null))
const pageOptions = LEDGER_PAGE_SIZES

// The report info line (range, source coverage / delay, notes) of the active report sits in the tab row, not in its own bar.
const activeInfo = computed<{ sources: SourceLatest[]; notes: string[] } | null>(() => {
  if (tab.value === 'adGroups') {
    const data = groupsReq.data.value
    return data ? { sources: data.sourcesLatest, notes: [...data.warnings, t('ads.report.adGroupNote')] } : null
  }
  const data = tab.value === 'targets' ? targetsReq.data.value : tab.value === 'searchTerms' ? termsReq.data.value : null
  return data ? { sources: data.sourcesLatest, notes: data.warnings } : null
})
</script>

<template>
  <el-config-provider size="small">
  <PageFrame dense layout="editor" :title="identity?.name ?? t('detail.title')">
    <template #leading>
      <el-button type="primary" size="small" class="cd__back" @click="goBack"><span aria-hidden="true">←&nbsp;</span>{{ t('detail.back') }}</el-button>
    </template>
    <template #context>
      <CampaignContextStatus :detail="detail.data.value?.item ?? null" :applied-end="applied.endDate" />
    </template>
    <template #actions>
      <CurrencySelect :model-value="applied.currency" :capability="adsOptions.data.value?.conversion ?? null" :loading="adsOptions.phase.value === 'loading'" @update:model-value="setCurrency" />
      <ReportingRefresh @completed="refreshTick++" />
    </template>
    <template #notices>
    <p v-if="!valid" class="ads-notice ads-notice--err" role="alert">
      <strong>{{ t('ads.detail.invalidLink') }}</strong> {{ datesIssues.length > 0 ? datesIssues.join(' · ') : t('ads.detail.invalidIds') }}
    </p>
    </template>

    <template #scope>
    <div v-if="detail.data.value" class="ads-conv">
      <ConversionNote :conversion="detail.data.value.conversion" :requested="applied.currency" />
    </div>
    </template>

    <template #query>
    <ContextBand
      :detail="detail.data.value?.item ?? null"
      :draft-start="qs.draft.value.startDate"
      :draft-end="qs.draft.value.endDate"
      :applied-start="applied.startDate"
      :applied-end="applied.endDate"
      :today="null"
      :dirty="qs.isDirty.value"
      :issues="draftIssues"
      :address="address"
      @update:range="onRange"
      @apply="qs.apply"
      @discard="qs.discard"
    />
    </template>

    <DataState
      v-if="valid"
      :phase="detail.phase.value"
      :error="detail.error.value"
      :has-data="detail.data.value !== null"
      :is-empty="identity === null"
      :meta="detail.data.value"
      :stale="detailStale"
      :empty-title="t('detail.notFound')"
      :skeleton-rows="2"
      @retry="detail.retry"
    >
      <div v-if="identity" class="cd">
        <!-- Order: context + dates (query slot) -> telemetry KPIs -> module tabs -> campaign-wide placements -> the active report panel. -->
        <KpiBand
          v-if="(detailTotals?.length ?? 0) > 0"
          :totals="detailTotals"
          :defs="detailKpiDefs"
          :comparison-enabled="false"
          :label="identity.name"
        />
        <nav class="cd__tabbar" :aria-label="t('ads.detail.reports')">
          <el-tabs :model-value="tab" class="cd__tabs" @update:model-value="setTab">
            <el-tab-pane v-for="entry in tabs" :key="entry" :name="entry" :label="tabLabel(entry)" />
          </el-tabs>
        </nav>
        <PlacementSection :address="address" :revision="revision" />
        <section v-table-viewport="tab === 'adGroups' || tab === 'targets' || tab === 'searchTerms' ? '.ads-scroll' : false" class="ads-sheet" :aria-label="t('ads.detail.reports')">
          <header class="ads-head">
            <div class="ads-head__main">
              <h2 class="ads-title">{{ tabLabel(tab) }}</h2>
              <span v-if="activeHandle.data.value && activeHandle.data.value.count !== null && !reportStale && (tab === 'adGroups' || tab === 'targets' || tab === 'searchTerms')" class="ads-chip yfn-num">{{ activeHandle.data.value.count }}</span>
            </div>
            <ReportInfo v-if="activeInfo" class="ads-head__tools" :start="address.startDate" :end="address.endDate" :sources="activeInfo.sources" :notes="activeInfo.notes" />
          </header>
          <div class="ads-ctx">
            <template v-if="activeHandle.data.value && (tab === 'adGroups' || tab === 'targets' || tab === 'searchTerms')">
              <ConversionNote :conversion="activeHandle.data.value.conversion" :requested="applied.currency" />
            </template>
          </div>
          <p v-if="selection.clearedByScope" class="ads-notice ads-notice--info cd__cleared" role="status">
            {{ t('ads.select.clearedByDates') }}
            <el-button link size="small" @click="selection.dismissClearedNotice()">{{ t('ads.select.dismiss') }}</el-button>
          </p>
          <ScopeBar v-if="drill && (tab === 'adGroups' || tab === 'targets' || tab === 'searchTerms')" :scope="drill" :echo="activeHandle.data.value?.scope ?? null" :tab="tab" @clear-target="clearTarget" @clear-scope="clearScope" />

          <!-- Ad groups -->
          <template v-if="tab === 'adGroups'">
            <DataState :phase="groupsReq.phase.value" :error="groupsReq.error.value" :has-data="groupsReq.data.value !== null" :is-empty="false" :meta="groupsReq.data.value" :stale="reportStale" :skeleton-rows="5" @retry="groupsReq.retry">
              <ReportTable kind="adGroups" :rows="groupsReq.data.value?.rows ?? []" :totals="groupsReq.data.value?.totals ?? null" :sort="sorts.adGroups" :scope="drill" :address="address" :conversion="groupsReq.data.value?.conversion ?? null" :comparison-ready="groupsReq.phase.value === 'success' && !reportStale" :revision="revision" @sort="setSort('adGroups', $event)" @drill-group="drillGroup" />
            </DataState>
          </template>

          <!-- Targets -->
          <template v-else-if="tab === 'targets'">
            <div class="ads-sheet__bar cd__toolbar">
              <div class="ads-sheet__bar-start">
                <el-button v-if="!automatic" size="small" @click="openAllKeywords">{{ t('ads.global.allSameText') }}</el-button>
              </div>
              <div class="ads-sheet__bar-end">
                <SelectionTray
                  :title="t('ads.targets.selected')"
                  :count="selection.targets.length"
                  :group-count="targetGroups"
                  :lines="targetLines"
                  :sim-open="targetSimOpen"
                  :sim-label="t('ads.targets.simulation')"
                  :notice="selection.targetNotice"
                  :blocked="targetBlocked"
                  :empty-hint="t('ads.targets.emptyHint')"
                  @open-sim="targetSimOpen = !targetSimOpen"
                  @clear="selection.clearTargets()"
                  @dismiss="selection.dismissNotice('targets')"
                />
              </div>
            </div>
            <div class="ads-split" :class="{ 'ads-split--dock': targetSimOpen }">
              <DataState :phase="targetsReq.phase.value" :error="targetsReq.error.value" :has-data="targetsReq.data.value !== null" :is-empty="false" :meta="targetsReq.data.value" :stale="reportStale" :skeleton-rows="5" @retry="targetsReq.retry">
                <ReportTable
                  kind="targets"
                  :rows="targetsReq.data.value?.rows ?? []"
                  :totals="targetsReq.data.value?.totals ?? null"
                  :sort="sorts.targets"
                  :scope="drill"
                  :address="address"
                  :conversion="targetsReq.data.value?.conversion ?? null"
                  :comparison-ready="targetsReq.phase.value === 'success' && !reportStale"
                  :revision="revision"
                  :selected-keys="selection.targetKeys"
                  :global-enabled="!automatic"
                  :active-global-key="activeGlobalKey"
                  :translation-disabled="reportStale"
                  @sort="setSort('targets', $event)"
                  @drill-group="drillGroup"
                  @drill-target="drillTarget"
                  @add-targets="selection.addTargets($event)"
                  @remove-targets="selection.removeTargets($event)"
                  @open-global="openTargetRow"
                />
              </DataState>
              <aside v-if="targetSimOpen" class="ads-dock ads-dock--whatif" :aria-label="t('ads.targets.simulation')">
                <header class="ads-dock__head">
                  <h2>{{ t('ads.targets.simulationTitle') }}</h2>
                  <el-button size="small" text @click="targetSimOpen = false">{{ t('ads.dock.close') }}</el-button>
                </header>
                <SimulationDock kind="targets" :address="address" :scope-ad-group-id="drill?.adGroupId ?? null" />
              </aside>
            </div>
          </template>

          <!-- Search terms -->
          <template v-else-if="tab === 'searchTerms'">
            <div class="ads-split" :class="{ 'ads-split--dock': termDock !== null }">
              <DataState :phase="termsReq.phase.value" :error="termsReq.error.value" :has-data="termsReq.data.value !== null" :is-empty="false" :meta="termsReq.data.value" :stale="reportStale" :skeleton-rows="5" @retry="termsReq.retry">
                <SearchTermsPanel
                  :rows="termsReq.data.value?.rows ?? []"
                  :translation-disabled="reportStale"
                  :totals="termsReq.data.value?.totals ?? null"
                  :sort="sorts.searchTerms"
                  :aggregate="aggregate"
                  :compare="compare"
                  :windows="windowsState"
                  :shown="shown"
                  :inspect-key="inspectKey"
                  :sim-open="termDock === 'sim'"
                  :address="address"
                  :scope="drill"
                  :revision="revision"
                  @sort="setSort('searchTerms', $event)"
                  @update:aggregate="setAggregate"
                  @update:compare="setCompare"
                  @update:shown="shown = $event"
                  @retry-windows="retryWindows"
                  @inspect="openInspect"
                  @toggle-sim="toggleTermSim"
                />
              </DataState>
              <aside v-if="termDock !== null" class="ads-dock" :class="{ 'ads-dock--whatif': termDock === 'sim' }" :aria-label="t('ads.terms.dock')">
                <header class="ads-dock__head">
                  <span class="cd__seg" role="group" :aria-label="t('ads.terms.dock')">
                    <el-button size="small" :type="termDock === 'term' ? 'primary' : 'default'" :disabled="inspectRow === null" @click="termDock = 'term'">{{ t('ads.terms.details') }}</el-button>
                    <el-button size="small" :type="termDock === 'sim' ? 'primary' : 'default'" @click="termDock = 'sim'">{{ t('ads.terms.simulation') }} <span class="ads-chip">{{ selection.terms.length }}</span></el-button>
                  </span>
                  <el-button size="small" text @click="termDock = null; inspectKey = null">{{ t('ads.dock.close') }}</el-button>
                </header>
                <div v-if="termDock === 'term'" class="ads-dock__body">
                  <TermInspector v-if="inspectRow" :key="inspectRow.stKey" :row="inspectRow" @open-sim="termDock = 'sim'" />
                  <p v-else class="ads-sub">{{ t('ads.terms.selectToInspect') }}</p>
                </div>
                <SimulationDock v-else kind="terms" :address="address" :scope-ad-group-id="drill?.adGroupId ?? null" />
              </aside>
            </div>
          </template>

          <!-- Global tabs -->
          <GlobalPanel
            v-else
            :address="address"
            :tab="tab === 'globalTargets' ? 'globalTargets' : 'globalTerms'"
            :subject="globalSubject"
            :asin="globalAsin"
            :aggregate="globalAggregate"
            :text="globalText"
            :page="globalPage"
            :page-size="pageSize"
            :revision="revision"
            @select="selectSubject"
            @all-keywords="openAllKeywords"
            @update:asin="chooseAsin"
            @update:aggregate="setGlobalAggregate"
            @update:text="setGlobalText"
            @update:page="globalPage = $event"
            @update:page-size="setPageSize"
          />

          <footer v-if="tab === 'adGroups' || tab === 'targets' || tab === 'searchTerms'" class="ads-sheet__foot">
            <span class="ads-sub">{{ t('ads.detail.tableNotes') }}</span>
            <TablePager
              :page="page"
              :page-size="pageSize"
              :count="activeHandle.data.value?.count ?? null"
              :rows-on-page="activeHandle.data.value?.rows.length ?? 0"
              :page-sizes="pageOptions"
              :disabled="activeHandle.phase.value === 'loading'"
              @update:page="setPage"
              @update:page-size="setPageSize"
            />
          </footer>
        </section>
      </div>
    </DataState>
  </PageFrame>
  </el-config-provider>
</template>

<style scoped>
.cd {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
}

/* Module navigation strip: a white panel carrying the shared underline tabs (styles/base.css); the panes are empty, the
   report panel below is the content. */
.cd__tabbar {
  min-width: 0;
  padding: 0 var(--yfn-bar-px);
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.cd__tabs {
  min-width: 0;
}

.cd__tabs :deep(.el-tabs__header) {
  margin: 0;
}

.cd__tabs :deep(.el-tabs__nav-wrap::after) {
  display: none;
}

.cd__tabs :deep(.el-tabs__content) {
  display: none;
}

/* Visibly blue back action next to the campaign name (no technical ID subtitle). */
.cd__back {
  align-self: center;
}

/* Secondary command strip inside the report (targets: global keywords + selection tray). */
.cd__toolbar {
  min-height: 34px;
  background: var(--yfn-surface-panel);
  border-bottom-color: var(--yfn-border);
}

.cd__cleared {
  margin: 6px var(--yfn-space-3) 0;
}

.cd__seg {
  display: inline-flex;
  gap: var(--yfn-space-1);
}
</style>
