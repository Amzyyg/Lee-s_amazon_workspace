<script setup lang="ts">
// Keyword and search-term analysis (DESIGN_APPROVAL 4.3): tabs + GroupNavigator | TermTable | SelectionTray.
// v1.2 (DESIGN_APPROVAL_V1_2 4.1, 4.2): Advertised-ASIN field, RelatedScopePanel, WindowLens, WindowTotalsTable.
import { computed, onMounted, ref, watch } from 'vue'
import { fetchAdsOptions, fetchKeywordOptions, fetchTermGroups, fetchTermItems } from '../../api/advertising'
import DateRangeField from '../../components/date/DateRangeField.vue'
import OptionSelect from '../../components/form/OptionSelect.vue'
import ShopGroupSelect from '../../components/form/ShopGroupSelect.vue'
import { scopedSiteSet, sitesAfterShopChange } from '../../components/form/shopScope'
import QueryField from '../../components/form/QueryField.vue'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import CurrencySelect from '../../components/form/CurrencySelect.vue'
import ConversionNote from '../../components/value/ConversionNote.vue'
import AppliedScope from '../../components/layout/AppliedScope.vue'
import PageFrame from '../../components/layout/PageFrame.vue'
import ProvenanceBar from '../../components/layout/ProvenanceBar.vue'
import QueryBar from '../../components/layout/QueryBar.vue'
import type { ScopeChip } from '../../components/layout/scope'
import DataState from '../../components/state/DataState.vue'
import TablePager from '../../components/table/TablePager.vue'
import TotalsStrip from '../../components/table/TotalsStrip.vue'
import MetricValue from '../../components/value/MetricValue.vue'
import ValueText from '../../components/value/ValueText.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useQueryState, type QueryIssue } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { CAMPAIGN_METRICS, TERM_METRIC_KEYS, metricDef } from '../../config/metrics'
import { t } from '../../i18n'
import { useTermSelectionStore, withRowScope } from '../../stores/termSelection'
import type {
  CampaignMetricKey,
  SelectionItem,
  SimulationType,
  TermGroupsRequest,
  TermItem,
  TermItemsRequest,
  TermKind,
  TermSortField,
  TermTab,
} from '../../types/advertising'
import {
  TERM_WINDOW_KEYS,
  type IdentityMode,
  type RelatedScope,
  type TermIdentityInfo,
  type WindowMetricMap,
  type WindowTotals,
  type WindowsMeta,
} from '../../types/adsParity'
import type { SortSpec } from '../../types/common'
import { isResultStale, sameQuery } from '../../utils/stale'
import { campaignOptionId, parseCampaignOptionId } from '../../utils/termKeys'
import {
  asinNotOfferedBy,
  isWindowSort,
  termCodec,
  termDefaults,
  termParityChips,
  termScopeChips,
  termScopeKey,
  toSelectionItem,
  toTermScope,
} from './termCodec'
import { useAsinBinding } from './useAsinBinding'
import AsinScopeField from './terms/AsinScopeField.vue'
import GroupNavigator from './terms/GroupNavigator.vue'
import QueryCompareTool from './terms/QueryCompareTool.vue'
import SelectionTray from './terms/SelectionTray.vue'
import SimulationDrawer from './terms/SimulationDrawer.vue'
import RelatedScopePanel from './terms/RelatedScopePanel.vue'
import TermTable from './terms/TermTable.vue'
import WindowLens from './terms/WindowLens.vue'
import WindowTotalsTable from './terms/WindowTotalsTable.vue'

const qs = useQueryState(termCodec)
const selection = useTermSelectionStore()
const bp = useBreakpoint()

const options = useRequest(fetchAdsOptions)
/** Site choices follow the chosen shops; a user shop change clears site values that belong to another shop. */
const termSiteSet = computed(() => scopedSiteSet(options.data.value?.sites, qs.draft.value.shopIds, qs.draft.value.siteIds))
function onTermShops(ids: string[]): void {
  qs.draft.value.shopIds = ids
  qs.draft.value.siteIds = sitesAfterShopChange(ids, qs.draft.value.siteIds)
}
const keywordOptions = useRequest(fetchKeywordOptions)
const groups = useRequest(fetchTermGroups)
const items = useRequest(fetchTermItems)

const applied = computed(() => qs.applied.value)
const kind = computed<TermKind | null>(() => (applied.value.tab === 'queryCompare' ? null : applied.value.tab))
const appliedIssues = computed(() => termCodec.validate(applied.value))
const scopeKey = computed(() => termScopeKey(applied.value))
const totalsDefs = TERM_METRIC_KEYS.map((key) => metricDef(CAMPAIGN_METRICS, key))
const allGroups = ['budget', 'traffic', 'conversion', 'efficiency']
const workspaceClass = computed(() => (bp.atLeast('lg') ? 'ws--three' : bp.atLeast('md') ? 'ws--two' : 'ws--one'))

// ---- v1.2 parity bindings (DESIGN_APPROVAL_V1_2 section 8) ----
// BIND(F-ADV-51) bound: the ASIN field of the DRAFT market + campaign and the APPLIED-FIRST proof of the applied ASIN
// (useAsinBinding). The applied scope owns its own options question, so editing or discarding the draft neither
// validates nor invalidates it; the draft only borrows an answer asked for the same identity. No substitute option
// list is ever produced.
const asinBinding = useAsinBinding(
  () => ({ marketId: qs.draft.value.marketId, campaignId: qs.draft.value.campaignId, selectedAsin: qs.draft.value.selectedAsin }),
  () => ({ marketId: applied.value.marketId, campaignId: applied.value.campaignId, selectedAsin: applied.value.selectedAsin }),
)
const asinOptions = asinBinding.draftOptions
const asinLoading = asinBinding.draftLoading
const asinFailed = asinBinding.draftFailed

// Server `relatedScope` of the APPLIED query. A held result for another query is not used (stale echo).
const heldItems = computed(() => {
  const held = items.data.value
  return held !== null && sameQuery(items.dataParams.value, currentItemsRequest.value) ? held : null
})
const relatedScope = computed<RelatedScope | null>(() => heldItems.value?.relatedScope ?? null)
// BIND(F-ADV-52) bound: envelope `windows` / `windowTotals` of the applied Search terms query (null when the server
// did not report them, so the table shows its explicit "not provided" state instead of summing rows).
const windowsMeta = computed<WindowsMeta | null>(() => (kind.value === 'searchTerms' ? (heldItems.value?.windows ?? null) : null))
const windowTotals = computed<WindowTotals | null>(() => (kind.value === 'searchTerms' ? (heldItems.value?.windowTotals ?? null) : null))
// BIND(F-ADV-52) bound: row accessors for the parsed window metrics and identity fields.
function windowMetricsOf(row: TermItem): WindowMetricMap | null {
  return row.windowMetrics ?? null
}
function identityOf(row: TermItem): TermIdentityInfo | null {
  if (row.identityMode === undefined) return null
  return {
    identityMode: row.identityMode,
    normalizedQuery: row.normalizedQuery ?? row.text,
    memberCount: row.memberCount ?? null,
    memberFamilies: row.memberFamilies ?? [row.sourceFamily],
  }
}

// An ASIN that the chosen campaign does not advertise blocks Apply (it is never sent and never substituted).
// Only a resolved option answer (single / multiple / none) can establish that; an unavailable answer cannot.
const asinDraftIssues = computed<QueryIssue[]>(() => {
  const chosen = qs.draft.value.selectedAsin
  const set = asinOptions.value
  if (chosen === null || set === null) return []
  if (set.marketId !== qs.draft.value.marketId || set.campaignId !== qs.draft.value.campaignId) return []
  return asinNotOfferedBy(set, chosen) ? [{ field: 'asin', messageKey: 'validation.asinNotOffered' }] : []
})
// The same rule for an applied ASIN that came from the URL, but proved by the answer for the APPLIED scope only.
// Until that answer arrives the scope is pending, a failed request blocks it, and an answer with no usable evidence
// blocks it too: only a resolved single/multiple/none answer that does not list the ASIN is a proven rejection
// (validation.asinNotOffered). One reason per ASIN, never a guess and never a wider substitute query.
const asinAppliedIssues = computed<QueryIssue[]>(() => {
  const chosen = applied.value.selectedAsin
  if (chosen === null) return []
  // Without an applied campaign the codec issue already blocks the query; no second reason is added here.
  if (applied.value.marketId === null || applied.value.campaignId === null) return []
  if (asinBinding.appliedPending.value) return [{ field: 'asin', messageKey: 'asin.loading' }]
  if (asinBinding.appliedFailed.value) return [{ field: 'asin', messageKey: 'asin.failed' }]
  if (asinBinding.appliedReady.value) return []
  const set = asinBinding.appliedOptions.value
  return [{ field: 'asin', messageKey: asinNotOfferedBy(set, chosen) ? 'validation.asinNotOffered' : 'asin.unavailable' }]
})
const queryIssues = computed<QueryIssue[]>(() => [...qs.issues.value, ...asinDraftIssues.value])
const effectiveAppliedIssues = computed<QueryIssue[]>(() => [...appliedIssues.value, ...asinAppliedIssues.value])
// An explicit applied ASIN is proved by its own options answer before any groups/items request is sent.
const appliedValid = computed(() => effectiveAppliedIssues.value.length === 0 && asinBinding.appliedReady.value)

/** The applied ASIN is sent only when its own options answer proved the campaign advertises it. */
const sentAsin = computed<string | null>(() => (asinBinding.appliedReady.value ? applied.value.selectedAsin : null))

const shownWindowKeys = computed(() => (kind.value === 'searchTerms' && applied.value.windowsOn ? [...TERM_WINDOW_KEYS] : []))
// xs shows the first window metric only (DESIGN_APPROVAL_V1_2 section 7); the URL keeps the full choice.
const shownWindowMetrics = computed(() => (bp.atLeast('sm') ? applied.value.windowMetrics : applied.value.windowMetrics.slice(0, 1)))

onMounted(() => {
  void options.run(null)
})

// F1 (LEGACY_PARITY_ADDENDUM A): the market of the applied scope is removal identity evidence, passed explicitly.
watch(
  scopeKey,
  (key) => {
    selection.setScope(key, applied.value.marketId)
  },
  { immediate: true },
)

// v1.2 parity request fields. `selectedAsin` is omitted when no ASIN applies and is never sent while the applied
// ASIN is not offered; `identityMode` is a search-term concept; `windows` is items-only (the groups endpoint
// rejects it) and the key is omitted while windows are off, so the request stays the v1.1 request in that case.
const itemsParityFields = computed<Pick<TermItemsRequest, 'selectedAsin' | 'identityMode' | 'windows'>>(() => {
  const asin = sentAsin.value
  const base: Pick<TermItemsRequest, 'selectedAsin'> = asin === null ? {} : { selectedAsin: asin }
  if (kind.value !== 'searchTerms') return base
  return {
    ...base,
    identityMode: applied.value.identityMode,
    ...(applied.value.windowsOn ? { windows: [...TERM_WINDOW_KEYS] } : {}),
  }
})
const groupsParityFields = computed<Pick<TermGroupsRequest, 'selectedAsin' | 'identityMode'>>(() => {
  const asin = sentAsin.value
  const base: Pick<TermGroupsRequest, 'selectedAsin'> = asin === null ? {} : { selectedAsin: asin }
  if (kind.value !== 'searchTerms') return base
  return { ...base, identityMode: applied.value.identityMode }
})

// Targets and search terms are different kinds with different rows. When the kind changes, the rows and groups
// held for the other kind are dropped so they can never be shown (or selected) under the wrong tab.
// `appliedValid` and the applied ASIN fields are triggers: an applied scope that becomes invalid (for example an
// applied ASIN the campaign does not advertise) aborts and drops the held groups, and one that becomes valid
// issues that applied request exactly once.
let loadedKind: TermKind | null = null
watch(
  [scopeKey, kind, qs.revision, appliedValid, () => JSON.stringify(groupsParityFields.value)],
  () => {
    if (!appliedValid.value) {
      if (kind.value !== null) {
        groups.abort()
        groups.reset()
      }
      return
    }
    if (kind.value === null) return
    if (loadedKind !== null && loadedKind !== kind.value) {
      groups.reset()
      items.reset()
    }
    loadedKind = kind.value
    void groups.run({ ...toTermScope(applied.value), kind: kind.value, ...groupsParityFields.value })
  },
  { immediate: true },
)

// Request for the items of the applied query (null when the applied query cannot be sent).
const currentItemsRequest = computed<TermItemsRequest | null>(() =>
  appliedValid.value && kind.value !== null
    ? {
        ...toTermScope(applied.value),
        displayCurrency: applied.value.currency,
        ...itemsParityFields.value,
        kind: kind.value,
        groupKey: applied.value.groupKey,
        sort: applied.value.sort,
        page: applied.value.page,
        pageSize: applied.value.pageSize,
      }
    : null,
)

watch(
  [() => JSON.stringify(currentItemsRequest.value), qs.revision],
  () => {
    const request = currentItemsRequest.value
    if (request === null) {
      // An applied scope that became invalid must not keep showing (or asking for) its previous result.
      if (!appliedValid.value) {
        items.abort()
        items.reset()
      }
      return
    }
    void items.run(request)
  },
  { immediate: true },
)

const itemsStale = computed(
  () => qs.isDirty.value || isResultStale(items.phase.value, items.dataParams.value, currentItemsRequest.value),
)

// Campaign option ids are "marketId:campaignId" (API_CONTRACT.md section 4, open question Q4).
const campaignKey = computed<string[]>({
  get: () => {
    const id = campaignOptionId(qs.draft.value.marketId, qs.draft.value.campaignId)
    return id === null ? [] : [id]
  },
  set: (value) => {
    const parsed = value[0] ? parseCampaignOptionId(value[0]) : null
    const marketId = parsed?.marketId ?? null
    const campaignId = parsed?.campaignId ?? null
    // v1.2: an ASIN is never carried to another campaign.
    if (marketId !== qs.draft.value.marketId || campaignId !== qs.draft.value.campaignId) qs.draft.value.selectedAsin = null
    qs.draft.value.marketId = marketId
    qs.draft.value.campaignId = campaignId
  },
})

// Why the keyword suggestions are not usable: a server reason, or a failed request. Never silent.
const keywordReason = computed<string | null>(() => {
  const set = keywordOptions.data.value
  if (set?.state === 'unavailable') return set.unavailableReason ?? t('options.unavailable')
  if (keywordOptions.phase.value === 'error') {
    const error = keywordOptions.error.value
    return error?.kind === 'unavailable' ? (error.reason ?? t('options.unavailable')) : t('options.failed')
  }
  return null
})

function searchKeywords(text: string): void {
  if (text.trim().length < 2) return
  void keywordOptions.run({ text, marketId: qs.draft.value.marketId, campaignId: qs.draft.value.campaignId })
}

function onKeyword(value: string | undefined | null): void {
  qs.draft.value.keywordText = value ?? ''
}

// Chips show the server's queryEcho once a result for the applied query is held; otherwise the client's applied
// values are shown and flagged provisional (never presented as server provenance).
const shownEcho = computed(() => {
  const held = items.data.value
  return held !== null && sameQuery(items.dataParams.value, currentItemsRequest.value) ? held.queryEcho : null
})
const chips = computed<ScopeChip[]>(() => [
  ...termScopeChips(shownEcho.value ?? toTermScope(applied.value)),
  ...termParityChips(
    applied.value,
    relatedScope.value ? { selectedAsin: relatedScope.value.selectedAsin, resolution: relatedScope.value.resolution } : null,
  ),
])

const defaultSort = termDefaults().sort

function setTab(value: string | number): void {
  // A window sort exists only on Search terms; any other tab falls back to the default sort.
  const sort = isWindowSort(applied.value.sort) ? { sort: defaultSort } : {}
  qs.patchApplied({ tab: String(value) as TermTab, groupKey: null, page: 1, ...sort })
}

function setIdentityMode(value: IdentityMode): void {
  qs.patchApplied({ identityMode: value, page: 1 })
}

function setWindowsOn(value: boolean): void {
  const sort = !value && isWindowSort(applied.value.sort) ? { sort: defaultSort } : {}
  qs.patchApplied({ windowsOn: value, page: 1, ...sort })
}

function setWindowMetrics(value: CampaignMetricKey[]): void {
  const current = applied.value.sort
  const keeps = !isWindowSort(current) || value.includes(current?.field.split('.')[1] as CampaignMetricKey)
  qs.patchApplied(keeps ? { windowMetrics: value } : { windowMetrics: value, sort: defaultSort, page: 1 })
}

function setGroup(value: string | null): void {
  qs.patchApplied({ groupKey: value, page: 1 })
}

function setSort(value: SortSpec<TermSortField> | null): void {
  qs.patchApplied({ sort: value, page: 1 })
}

function setPage(value: number): void {
  qs.patchApplied({ page: value })
}

function setPageSize(value: number): void {
  qs.patchApplied({ pageSize: value, page: 1 })
}

// Source detail inspector (AC-ADV-34/35).
const detailItem = ref<TermItem | null>(null)
const detailOpen = ref(false)

function openDetail(item: TermItem): void {
  detailItem.value = item
  detailOpen.value = true
}

// Simulations (AC-ADV-41..44).
const simOpen = ref(false)
const simType = ref<SimulationType>('batchTargetRemoval')
const simItems = ref<SelectionItem[]>([])
const simQuery = ref<string | null>(null)
const simScope = computed(() => ({
  startDate: applied.value.startDate,
  endDate: applied.value.endDate,
  shopIds: applied.value.shopIds,
  siteIds: applied.value.siteIds,
}))

function simulateSelection(): void {
  if (kind.value === null) return
  simType.value = kind.value === 'targets' ? 'batchTargetRemoval' : 'batchSearchTermRemoval'
  simItems.value = [...selection.list(kind.value)]
  simQuery.value = null
  simOpen.value = true
}

function estimateOne(item: TermItem): void {
  simType.value = 'singleSearchTermRemoval'
  // F1: the row's own scope evidence (market) travels with the selection; opaque keys are never parsed.
  simItems.value = [withRowScope(toSelectionItem(item), item)]
  simQuery.value = null
  simOpen.value = true
}

function runQueryCompare(query: string): void {
  simType.value = 'queryCompare'
  simItems.value = []
  simQuery.value = query
  simOpen.value = true
}
</script>

<template>
  <PageFrame :title="t('terms.title')">
    <template #tabs>
      <el-tabs :model-value="applied.tab" @update:model-value="setTab">
        <el-tab-pane name="targets" :label="t('terms.tab.targets')" />
        <el-tab-pane name="searchTerms" :label="t('terms.tab.searchTerms')" />
        <el-tab-pane name="queryCompare" :label="t('terms.tab.queryCompare')" />
      </el-tabs>
    </template>

    <template #query>
      <QueryBar :dirty="qs.isDirty.value" :issues="queryIssues" :loading="items.phase.value === 'loading'" @apply="qs.apply" @discard="qs.discard" @reset="qs.reset">
        <template #primary>
          <QueryField :label="t('filter.dateRange')" width="xl">
            <template #default="{ id }">
              <DateRangeField :id="id" v-model:preset="qs.draft.value.preset" v-model:start="qs.draft.value.startDate" v-model:end="qs.draft.value.endDate" compact />
            </template>
          </QueryField>
          <QueryField :label="t('terms.currentCampaign')" width="xl" :reason="options.data.value?.campaigns.unavailableReason ?? null">
            <template #default="{ id }">
              <OptionSelect
                :id="id"
                v-model="campaignKey"
                :multiple="false"
                :option-set="options.data.value?.campaigns ?? null"
                :loading="options.phase.value === 'loading'"
                :failed="options.phase.value === 'error'"
              />
            </template>
          </QueryField>
          <AsinScopeField
            v-model="qs.draft.value.selectedAsin"
            :options="asinOptions"
            :loading="asinLoading"
            :failed="asinFailed"
            :campaign-chosen="qs.draft.value.campaignId !== null"
          />
          <QueryField :label="t('terms.keyword')" width="lg" :reason="keywordReason">
            <template #default="{ id }">
              <el-select
                :id="id"
                :model-value="qs.draft.value.keywordText"
                filterable
                remote
                allow-create
                default-first-option
                clearable
                :remote-method="searchKeywords"
                :loading="keywordOptions.phase.value === 'loading'"
                :placeholder="t('terms.keywordPlaceholder')"
                @update:model-value="onKeyword"
              >
                <el-option v-for="option in keywordOptions.data.value?.options ?? []" :key="option.id" :label="option.label" :value="option.label" />
              </el-select>
            </template>
          </QueryField>
        </template>
        <template #more>
          <QueryField :label="t('filter.shop')" :reason="options.data.value?.shops.unavailableReason ?? null">
            <template #default="{ id }">
              <ShopGroupSelect :id="id" :model-value="qs.draft.value.shopIds" :option-set="options.data.value?.shops ?? null" :loading="options.phase.value === 'loading'" :failed="options.phase.value === 'error'" @update:model-value="onTermShops" />
            </template>
          </QueryField>
          <QueryField :label="t('sales.currency')">
            <template #default="{ id }">
              <CurrencySelect :id="id" v-model="qs.draft.value.currency" bare :capability="options.data.value?.conversion ?? null" :loading="options.phase.value === 'loading'" />
            </template>
          </QueryField>
          <QueryField :label="t('filter.site')" :reason="options.data.value?.sites.unavailableReason ?? null">
            <template #default="{ id }">
              <OptionSelect :id="id" v-model="qs.draft.value.siteIds" :option-set="termSiteSet" :loading="options.phase.value === 'loading'" :failed="options.phase.value === 'error'" />
            </template>
          </QueryField>
        </template>
      </QueryBar>
    </template>

    <template #scope>
      <AppliedScope :chips="chips" :provisional="shownEcho === null" />
      <ProvenanceBar v-if="kind !== null" :meta="items.data.value" :count="items.data.value?.count ?? null" />
      <ConversionNote v-if="kind !== null && items.data.value" :conversion="items.data.value.conversion" :requested="applied.currency" />
      <RelatedScopePanel v-if="kind !== null && applied.campaignId !== null" :scope="relatedScope" :loading="items.phase.value === 'loading'" />
    </template>

    <QueryCompareTool v-if="applied.tab === 'queryCompare'" @run="runQueryCompare" />

    <DataState
      v-else-if="!appliedValid"
      phase="idle"
      :error="null"
      :has-data="false"
      :is-empty="true"
      :invalid="effectiveAppliedIssues.map((issue) => t(issue.messageKey))"
    />

    <div v-else class="ws" :class="workspaceClass">
      <div class="ws__nav">
        <GroupNavigator :groups="groups.data.value?.rows ?? []" :model-value="applied.groupKey" :loading="groups.phase.value === 'loading'" @update:model-value="setGroup" />
        <p v-if="groups.phase.value === 'error'" class="ws__nav-error">
          {{ t('terms.groupsFailed') }}
          <el-button link size="small" @click="groups.retry">{{ t('state.retry') }}</el-button>
        </p>
      </div>
      <div class="ws__table">
        <WindowLens
          v-if="kind === 'searchTerms'"
          :identity-mode="applied.identityMode"
          :windows-on="applied.windowsOn"
          :window-metrics="applied.windowMetrics"
          :meta="windowsMeta"
          :disabled="items.phase.value === 'loading'"
          @update:identity-mode="setIdentityMode"
          @update:windows-on="setWindowsOn"
          @update:window-metrics="setWindowMetrics"
        />
        <DataState
          :phase="items.phase.value"
          :error="items.error.value"
          :has-data="items.data.value !== null"
          :is-empty="(items.data.value?.rows.length ?? 0) === 0"
          :meta="items.data.value"
          :stale="itemsStale"
          :empty-title="t('terms.empty')"
          @retry="items.retry"
        >
          <TotalsStrip :totals="items.data.value?.totals ?? null" :defs="totalsDefs" :visible-groups="allGroups" :comparison-enabled="false" />
          <WindowTotalsTable v-if="kind === 'searchTerms' && applied.windowsOn" class="ws__wtotals" :totals="windowTotals" :metrics="applied.windowMetrics" />
          <TermTable
            v-if="kind !== null"
            :rows="items.data.value?.rows ?? []"
            :kind="kind"
            :sort="applied.sort"
            :identity-mode="applied.identityMode"
            :window-keys="shownWindowKeys"
            :window-metrics="shownWindowMetrics"
            :window-metrics-of="windowMetricsOf"
            :identity-of="identityOf"
            :related-state="relatedScope?.state ?? null"
            @sort="setSort"
            @detail="openDetail"
            @estimate="estimateOne"
          />
          <TablePager
            :page="applied.page"
            :page-size="applied.pageSize"
            :count="items.data.value?.count ?? null"
            :rows-on-page="items.data.value?.rows.length ?? 0"
            :disabled="items.phase.value === 'loading'"
            @update:page="setPage"
            @update:page-size="setPageSize"
          />
        </DataState>
      </div>
      <div class="ws__tray">
        <SelectionTray v-if="kind !== null" :kind="kind" :viewed-group-key="applied.groupKey" @simulate="simulateSelection" />
      </div>
    </div>

    <InspectorDrawer v-model="detailOpen" :title="t('terms.sourceDetail')">
      <template v-if="detailItem">
        <h3 class="yfn-section-title">{{ detailItem.text }}</h3>
        <section>
          <h3 class="yfn-section-title">{{ t('terms.currentVsRelated') }}</h3>
          <table class="ws__cmp">
            <thead>
              <tr>
                <th scope="col">{{ t('whatIf.metric') }}</th>
                <th scope="col">{{ t('terms.relationCurrent') }}</th>
                <th scope="col">{{ t('terms.relatedCampaigns') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="def in totalsDefs" :key="def.key">
                <th scope="row">{{ t(def.labelKey) }}</th>
                <td><MetricValue :metric="detailItem.metrics[def.key]" :format="def.format" /></td>
                <td>
                  <MetricValue v-if="detailItem.related" :metric="detailItem.related.relatedMetrics[def.key]" :format="def.format" />
                  <span v-else class="yfn-muted">{{ t('terms.relationNone') }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
        <section>
          <h3 class="yfn-section-title">{{ t('terms.sourceFields') }}</h3>
          <dl class="ws__fields">
            <div v-for="(value, key) in detailItem.sourceDetail" :key="key">
              <dt class="yfn-mono">{{ key }}</dt>
              <dd>
                <span v-if="value !== null" class="ws__value">{{ value }}</span>
                <ValueText v-else state="null" />
              </dd>
            </div>
          </dl>
        </section>
      </template>
    </InspectorDrawer>

    <SimulationDrawer
      v-model:open="simOpen"
      :simulation-type="simType"
      :items="simItems"
      :query="simQuery"
      :scope="simScope"
      :market-id="applied.marketId"
      :campaign-id="applied.campaignId"
    />
  </PageFrame>
</template>

<style scoped>
.ws {
  display: grid;
  gap: var(--yfn-space-3);
  align-items: start;
}

.ws--three {
  grid-template-columns: var(--yfn-nav-w) minmax(0, 1fr) var(--yfn-tray-w);
  grid-template-areas: 'nav table tray';
}

.ws--two {
  grid-template-columns: minmax(0, 1fr) var(--yfn-tray-w);
  grid-template-areas:
    'nav tray'
    'table tray';
}

.ws--one {
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas:
    'nav'
    'table'
    'tray';
}

.ws__nav {
  grid-area: nav;
  min-width: 0;
}

.ws__table {
  grid-area: table;
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
  min-width: 0;
}

.ws__wtotals {
  margin: var(--yfn-space-2) 0;
}

.ws__tray {
  grid-area: tray;
  min-width: 0;
}

.ws__nav-error {
  margin: var(--yfn-space-1) 0 0;
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-danger-600);
}

.ws__cmp {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--yfn-fs-sm);
  font-variant-numeric: tabular-nums;
  color: var(--yfn-text-body);
}

.ws__cmp th,
.ws__cmp td {
  padding: 5px var(--yfn-space-2);
  border-bottom: 1px solid var(--yfn-table-border);
  text-align: left;
}

.ws__cmp thead th {
  background: var(--yfn-table-head-bg);
  color: var(--yfn-table-head-fg);
  font-weight: var(--yfn-fw-semibold);
  border-bottom-color: var(--yfn-table-head-border);
}

.ws__cmp tbody tr:hover > :is(td, th) {
  background: var(--yfn-table-row-hover);
}

.ws__fields {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
  margin: 0;
}

.ws__fields dd {
  margin: 0;
}

.ws__value {
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
