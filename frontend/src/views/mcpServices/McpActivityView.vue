<script setup lang="ts">
// 运行与用量 (SHARED_SERVICES_DESIGN.md 4): central runs and consumption of every implemented MCP consumer across
// projects and sites. Tab in the path, filters in the query; every read is local (no provider, no scheduler, no
// quota) and every held answer is shown only while its request signature equals the current filters.
import '../operations/operations.css'
import './mcpServices.css'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchCentralRuns, fetchCentralUsage, fetchSharedOptions } from '../../api/sharedServices'
import PageFrame from '../../components/layout/PageFrame.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { RunsPage, RunsQuery, SharedOptions, UsagePage, UsageQuery } from '../../types/sharedServices'
import { channelLabel, isOpenRun, runStateLabel } from '../operations/operationsFormat'
import { useScopedRequest } from '../operations/useScopedRequest'
import McpActivityFilters from './McpActivityFilters.vue'
import McpRunsTable from './McpRunsTable.vue'
import McpMonthlySummary from './McpMonthlySummary.vue'
import McpUsageGroups from './McpUsageGroups.vue'
import {
  EMPTY_FILTERS,
  RUNS_MAX,
  RUNS_PAGE,
  activeFilterCount,
  activityQuery,
  consumerModules,
  parseActivityQuery,
  parseActivityTab,
  runsQuery,
  signatureOf,
  usageQuery,
  type ActivityFilters,
  type ActivityTab,
} from './mcpServicesCodec'

const POLL_MS = 15_000

const route = useRoute()
const router = useRouter()

const optionsReq = useRequest<{ at: number }, SharedOptions>((_params, signal) => fetchSharedOptions(signal))
const options = computed(() => optionsReq.data.value)
onMounted(() => void optionsReq.run({ at: Date.now() }))

// ---------------------------------------------------------------- tab + filters (URL is the single source)
const tab = computed<ActivityTab | null>(() => parseActivityTab(route.params.tab))
watch(
  () => [route.name, route.params.tab] as const,
  ([name]) => {
    if (name === 'mcp-activity' && tab.value === null) void router.replace({ name: 'mcp-activity', params: { tab: 'runs' }, query: route.query })
  },
  { immediate: true },
)

const parsed = computed(() => (options.value ? parseActivityQuery(route.query, options.value) : { filters: EMPTY_FILTERS, invalid: [] }))
const filters = computed<ActivityFilters>(() => parsed.value.filters)

function setFilters(next: ActivityFilters): void {
  void router.push({ name: 'mcp-activity', params: { tab: tab.value ?? 'runs' }, query: activityQuery(next) })
}

function clearFilters(): void {
  setFilters({ ...EMPTY_FILTERS })
}

function selectTab(name: string | number): void {
  const next = parseActivityTab(String(name))
  if (next) void router.push({ name: 'mcp-activity', params: { tab: next }, query: route.query })
}

// ---------------------------------------------------------------- requests gated by their signature
const runsLimit = ref(RUNS_PAGE)
const currentRunsQuery = computed<RunsQuery | null>(() => (options.value && tab.value === 'runs' ? runsQuery(filters.value, runsLimit.value) : null))
const currentUsageQuery = computed<UsageQuery | null>(() =>
  options.value && tab.value === 'usage' ? usageQuery(filters.value, options.value.businessDate) : null,
)
const runsKey = computed(() => (currentRunsQuery.value ? signatureOf(currentRunsQuery.value) : null))
const usageKey = computed(() => (currentUsageQuery.value ? signatureOf(currentUsageQuery.value) : null))

const runsReq = useScopedRequest<RunsQuery & { key: string }, RunsPage>(runsKey, (params, signal) => fetchCentralRuns(params, signal))
const usageReq = useScopedRequest<UsageQuery & { key: string }, UsagePage>(usageKey, (params, signal) => fetchCentralUsage(params, signal))

// A filter change starts again at the first page; "load more" only widens the newest-first window.
watch(
  () => (options.value && tab.value === 'runs' ? signatureOf(runsQuery(filters.value, RUNS_PAGE)) : null),
  () => {
    runsLimit.value = RUNS_PAGE
  },
)

watch(
  runsKey,
  (key) => {
    if (key && currentRunsQuery.value) void runsReq.handle.run({ ...currentRunsQuery.value, key })
  },
  { immediate: true },
)
watch(
  usageKey,
  (key) => {
    if (key && currentUsageQuery.value) void usageReq.handle.run({ ...currentUsageQuery.value, key })
  },
  { immediate: true },
)

const runsPage = computed(() => runsReq.data.value)
const usagePage = computed(() => usageReq.data.value)

function loadMore(): void {
  runsLimit.value = Math.min(RUNS_MAX, runsLimit.value + RUNS_PAGE)
}

// ---------------------------------------------------------------- polling of open runs (local reads only)
const pollInFlight = ref(false)
const hasOpenRun = computed(() => (runsPage.value?.runs ?? []).some((run) => isOpenRun(run)))
let pollTimer: ReturnType<typeof setInterval> | null = null

async function pollRuns(): Promise<void> {
  const query = currentRunsQuery.value
  const key = runsKey.value
  if (!query || !key || pollInFlight.value) return
  pollInFlight.value = true
  try {
    await runsReq.handle.run({ ...query, key })
  } finally {
    pollInFlight.value = false
  }
}

function stopPolling(): void {
  if (pollTimer !== null) clearInterval(pollTimer)
  pollTimer = null
}

watch(
  () => tab.value === 'runs' && hasOpenRun.value,
  (active) => {
    if (!active) {
      stopPolling()
      return
    }
    if (pollTimer !== null) return
    pollTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') void pollRuns()
    }, POLL_MS)
  },
  { immediate: true },
)
onBeforeUnmount(stopPolling)

// ---------------------------------------------------------------- derived view state
const pageUnavailable = computed(() =>
  optionsReq.error.value?.kind === 'unavailable' && !options.value ? (optionsReq.error.value.reason ?? t('state.unavailable.noReason')) : null,
)
const filtered = computed(() => (tab.value ? activeFilterCount(tab.value, filters.value) > 0 : false))
const moduleList = computed(() => (options.value ? consumerModules(options.value).map((item) => item.label).join('、') : ''))
const appliedRange = computed(() => (usagePage.value ? { from: usagePage.value.appliedFrom, to: usagePage.value.appliedTo } : null))

const chips = computed(() => {
  const current = options.value
  if (!current) return []
  const f = filters.value
  const list: Array<{ key: keyof ActivityFilters; label: string }> = []
  if (f.providerId) list.push({ key: 'providerId', label: current.providers.find((item) => item.providerId === f.providerId)?.name ?? f.providerId })
  if (f.interfaceId) list.push({ key: 'interfaceId', label: f.interfaceId })
  if (f.moduleKey) list.push({ key: 'moduleKey', label: consumerModules(current).find((item) => item.moduleKey === f.moduleKey)?.label ?? f.moduleKey })
  if (f.projectId) {
    const project = current.projects.find((item) => item.projectId === f.projectId)
    list.push({ key: 'projectId', label: project ? project.name + (project.active ? '' : t('mcpsvc.filter.removedProject')) : f.projectId })
  }
  if (f.siteCode) list.push({ key: 'siteCode', label: f.siteCode })
  if (tab.value === 'runs') {
    if (f.state) list.push({ key: 'state', label: f.state === 'open' ? t('mcpsvc.filter.open') : runStateLabel(f.state) })
    if (f.channel) list.push({ key: 'channel', label: channelLabel(f.channel) })
  }
  return list
})

function removeChip(key: keyof ActivityFilters): void {
  const next: ActivityFilters = { ...filters.value, [key]: null }
  if (key === 'providerId') next.interfaceId = null
  if (key === 'projectId') next.siteCode = null
  setFilters(next)
}
</script>

<template>
  <PageFrame dense layout="platform" :title="t('mcpsvc.activity.title')" :subtitle="t('mcpsvc.activity.subtitle')">
    <template v-if="options && tab" #tabs>
      <el-tabs class="mav__tabs" :model-value="tab" @tab-change="selectTab">
        <el-tab-pane name="runs" :label="t('mcpsvc.tab.runs')" />
        <el-tab-pane name="usage" :label="t('mcpsvc.tab.usage')" />
      </el-tabs>
    </template>

    <template v-if="options && tab === 'runs'" #query>
      <McpActivityFilters :tab="tab" :filters="filters" :options="options" :applied-range="appliedRange" @change="setFilters" @clear="clearFilters" />
    </template>

    <template v-if="parsed.invalid.length > 0" #notices>
      <StateNotice v-if="parsed.invalid.length > 0" kind="invalid" variant="banner" :title="t('mcpsvc.invalidQuery')" :items="parsed.invalid" />
    </template>

    <!-- Current-month provider summary: fixed month, all scopes, independent of the filters (read when the usage tab opens; filter changes never re-read it). -->
    <McpMonthlySummary v-if="options && tab === 'usage'" />

    <section v-table-viewport="'.od-table-wrap'" class="mav__ledger" :aria-label="tab === 'usage' ? t('mcpsvc.tab.usage') : t('mcpsvc.tab.runs')">
      <header class="mav__head">
        <div class="mav__head-left">
          <h2 class="mav__title">{{ tab === 'usage' ? t('mcpsvc.tab.usage') : t('mcpsvc.tab.runs') }}</h2>
          <div v-if="chips.length > 0" class="mav__chips" :aria-label="t('mcpsvc.filter.applied')">
            <el-tag v-for="chip in chips" :key="chip.key" closable size="small" @close="removeChip(chip.key)">{{ chip.label }}</el-tag>
          </div>
        </div>
        <p v-if="tab === 'usage'" class="mav__usage-note">
          {{ t('mcpsvc.usage.note') }} {{ t('mcpsvc.usage.noTotal') }}
          <template v-if="appliedRange">{{ t('mcpsvc.usage.range', appliedRange) }}</template>
        </p>
      </header>

      <div v-if="options && tab === 'usage'" class="mav__ledger-filters">
        <McpActivityFilters :tab="tab" :filters="filters" :options="options" :applied-range="appliedRange" @change="setFilters" @clear="clearFilters" />
      </div>

      <div class="mav__body">
        <StateNotice v-if="pageUnavailable" kind="unavailable" :title="t('mcpsvc.layerUnavailable')" :detail="pageUnavailable" />
        <DataState
          v-else-if="!options"
          :phase="optionsReq.phase.value === 'idle' ? 'loading' : optionsReq.phase.value"
          :error="optionsReq.error.value"
          :has-data="false"
          :is-empty="false"
          :skeleton-rows="6"
          @retry="optionsReq.run({ at: Date.now() })"
        />

        <DataState
          v-else-if="tab === 'runs'"
          :phase="pollInFlight && runsPage !== null ? 'success' : runsReq.phase.value"
          :error="runsReq.error.value"
          :has-data="runsPage !== null"
          :is-empty="runsPage !== null && runsPage.runs.length === 0"
          :empty-title="filtered ? t('mcpsvc.runs.emptyFiltered') : t('mcpsvc.runs.empty')"
          :empty-detail="filtered ? null : t('mcpsvc.runs.emptyDetail', { modules: moduleList })"
          :skeleton-rows="8"
          @retry="runsReq.handle.retry()"
        >
          <template v-if="runsPage">
            <McpRunsTable :runs="runsPage.runs" :options="options" />
            <div v-if="runsPage.hasMore" class="mav__more">
              <el-button v-if="runsLimit < RUNS_MAX" size="small" @click="loadMore">{{ t('mcpsvc.runs.more') }}</el-button>
              <p v-else class="od-note">{{ t('mcpsvc.runs.cap', { n: RUNS_MAX }) }}</p>
            </div>
          </template>
        </DataState>

        <DataState
          v-else-if="tab === 'usage'"
          :phase="usageReq.phase.value"
          :error="usageReq.error.value"
          :has-data="usagePage !== null"
          :is-empty="usagePage !== null && usagePage.rows.length === 0"
          :empty-title="filtered ? t('mcpsvc.usage.emptyFiltered') : t('mcpsvc.usage.empty')"
          :empty-detail="t('mcpsvc.usage.note')"
          :skeleton-rows="8"
          @retry="usageReq.handle.retry()"
        >
          <McpUsageGroups v-if="usagePage" :rows="usagePage.rows" :options="options" />
        </DataState>
      </div>
    </section>
  </PageFrame>
</template>

<style scoped>
.mav__ledger {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.mav__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-height: var(--yfn-bar-h);
  padding: 5px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.mav__head-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  min-width: 0;
}

.mav__title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: var(--yfn-panel-title-fs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  white-space: nowrap;
}

.mav__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.mav__usage-note {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.mav__ledger-filters {
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-surface-subtle);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.mav__body {
  padding: var(--yfn-panel-pad);
}

.mav__tabs :deep(.el-tabs__header) {
  margin: 0;
}

.mav__tabs :deep(.el-tabs__content) {
  display: none;
}

.mav__chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ss-chip-gap);
}

.mav__more {
  display: flex;
  justify-content: flex-end;
  padding-top: var(--yfn-space-2);
}
</style>
