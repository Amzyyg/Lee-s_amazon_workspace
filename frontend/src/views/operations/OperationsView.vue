<script setup lang="ts">
// Operations Dashboard (docs/frontend-design/operations-dashboard/DESIGN.md, concept A "Scope stack").
// Isolation: every scoped request is tagged with scopeKey(projectId + site) and every held result is shown only while
// that key is current; switching scope resets all scoped state, closes the drawer/dialog and stops polling.
// Opening the page, switching tabs, polling and re-reading only call the local API. The only dispatches are the
// confirmed "立即刷新" of the current scope (market traffic here, Top100 inside top100/Top100Panel.vue). Run history and consumption are central (MCP 服务 / 运行与用量) and keys
// are global (MCP 服务 / 服务密钥): this page keeps only the current-refresh feedback (SHARED_SERVICES_DESIGN.md 5).
import './operations.css'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toApiError } from '../../api/http'
import { fetchScope, queryMarketTraffic, startMarketTrafficRun } from '../../api/operations'
import PageFrame from '../../components/layout/PageFrame.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import { announce } from '../../composables/useAnnouncer'
import { t } from '../../i18n'
import { useOperationsProjects } from '../../stores/operationsProjects'
import type {
  MarketTrafficQuery,
  MarketTrafficResult,
  ModuleInfo,
  ModuleKey,
  RunRecord,
  ScopeDetail,
  ScopeRef,
  SiteCode,
} from '../../types/operations'
import MtMetricFamilies from './market/MtMetricFamilies.vue'
import MtPanel from './market/MtPanel.vue'
import OpModulePlaceholder from './OpModulePlaceholder.vue'
import OpModuleTabs from './OpModuleTabs.vue'
import OpProjectDialog from './OpProjectDialog.vue'
import OpProjectTabs from './OpProjectTabs.vue'
import OpRefreshDialog from './OpRefreshDialog.vue'
import OpScopeNotices from './OpScopeNotices.vue'
import OpScopeStrip from './OpScopeStrip.vue'
import OpSetupDrawer from './OpSetupDrawer.vue'
import OpSiteTabs from './OpSiteTabs.vue'
import Top100Panel from './top100/Top100Panel.vue'
import KeywordMonitoringPanel from './keywordMonitoring/KeywordMonitoringPanel.vue'
import CompetitorMonitoringPanel from './competitorMonitoring/CompetitorMonitoringPanel.vue'
import { DEFAULT_WEEKS, WEEK_WINDOWS, projectSites, resolveSelection, scopeKey, selectionRoute, type Selection } from './operationsCodec'
import { blockLabel, channelLabel, errorLabel, noteLabel, periodFull, runStateLabel } from './operationsFormat'
import { useScopedRequest, type ScopedParams } from './useScopedRequest'
import { writeErrorText } from './useWriteAction'
import type { ScopeNotice, SetupSection } from './viewTypes'

const POLL_MS = 15_000

const store = useOperationsProjects()
const route = useRoute()
const router = useRouter()

onMounted(() => {
  void store.ensureLoaded()
})

// ---------------------------------------------------------------- selection (route = single source of truth)
const allowedWeeks = computed<readonly number[]>(() => {
  const allowed = store.options?.weeksWindow.allowed ?? []
  return allowed.length > 0 ? allowed : WEEK_WINDOWS
})

const selection = computed<Selection | null>(() => {
  if (route.name !== 'operations' || !store.options) return null
  return resolveSelection(route.params, route.query, store.projects, store.lastSiteByProject, allowedWeeks.value)
})

watch(
  selection,
  (value) => {
    if (value?.kind === 'redirect') void router.replace(value.to)
    if (value?.kind === 'ok') store.rememberSite(value.project.projectId, value.siteCode)
  },
  { immediate: true },
)

const ok = computed(() => (selection.value?.kind === 'ok' ? selection.value : null))
const project = computed(() => {
  const value = selection.value
  if (!value) return null
  if (value.kind === 'ok') return value.project
  if (value.kind === 'invalid' && value.reason !== 'project') return value.project
  return null
})
const projectSiteRefs = computed(() => {
  const current = project.value
  if (!current) return []
  return projectSites(current).map((code) => current.sites.find((site) => site.siteCode === code) ?? { siteCode: code, label: code })
})
const modules = computed<ModuleInfo[]>(() => store.options?.modules ?? [])
const activeModule = computed<ModuleInfo | null>(() => modules.value.find((module) => module.moduleKey === ok.value?.moduleKey) ?? null)
const isMarket = computed(() => ok.value?.moduleKey === 'marketTraffic' && activeModule.value?.state === 'implemented')
/** Top100 is rendered only while the server catalogue marks it implemented; otherwise the placeholder with the server reason stays. */
const isTop100 = computed(() => ok.value?.moduleKey === 'top100' && activeModule.value?.state === 'implemented')
const currentScope = computed<ScopeRef | null>(() => (ok.value ? { projectId: ok.value.project.projectId, siteCode: ok.value.siteCode } : null))
const activeKey = computed(() => (currentScope.value ? scopeKey(currentScope.value) : null))
/** Scoped reads exist only for the implemented module. */
const scopedKey = computed(() => (isMarket.value ? activeKey.value : null))
const weeks = computed(() => ok.value?.weeks ?? DEFAULT_WEEKS)
const siteLabel = computed(() => projectSiteRefs.value.find((site) => site.siteCode === ok.value?.siteCode)?.label ?? ok.value?.siteCode ?? '')

function selectProject(projectId: string): void {
  void router.push(selectionRoute(projectId))
}

function selectSite(siteCode: SiteCode): void {
  if (!project.value) return
  void router.push(selectionRoute(project.value.projectId, siteCode, ok.value?.moduleKey ?? 'marketTraffic', weeks.value))
}

function selectModule(moduleKey: ModuleKey): void {
  if (!ok.value) return
  void router.push(selectionRoute(ok.value.project.projectId, ok.value.siteCode, moduleKey, weeks.value))
}

function selectWeeks(value: number): void {
  if (!ok.value) return
  void router.push(selectionRoute(ok.value.project.projectId, ok.value.siteCode, ok.value.moduleKey, value))
}

// ---------------------------------------------------------------- scoped requests (local API reads only)
type ScopeParams = ScopeRef & ScopedParams
type TrafficParams = MarketTrafficQuery & ScopedParams

const scopeReq = useScopedRequest<ScopeParams, ScopeDetail>(scopedKey, (p, signal) =>
  fetchScope({ projectId: p.projectId, siteCode: p.siteCode }, signal),
)
const trafficReq = useScopedRequest<TrafficParams, MarketTrafficResult>(scopedKey, (p, signal) =>
  queryMarketTraffic({ projectId: p.projectId, siteCode: p.siteCode, keywordIds: p.keywordIds, weeks: p.weeks }, signal),
)

/** True while a 15 s poll of the scope read is in flight: the body is not dimmed for a background poll. */
const pollInFlight = ref(false)
/** Bumped when the current run reaches a terminal state, so the market query re-reads once. */
const trafficNonce = ref(0)

function loadScope(): void {
  const scope = currentScope.value
  const key = scopedKey.value
  if (scope && key) void scopeReq.handle.run({ ...scope, key })
}

const scope = computed(() => scopeReq.data.value)
const activeKeywords = computed(() => scope.value?.keywords.filter((keyword) => keyword.removedAt === null) ?? [])
const maxActiveKeywords = computed(() => store.options?.maxActiveKeywords ?? 50)
const queryKeywords = computed(() => activeKeywords.value.slice(0, maxActiveKeywords.value))
const queryKeywordIds = computed(() => queryKeywords.value.map((keyword) => keyword.keywordId))
const canQuery = computed(() => !!scope.value && scope.value.primaryProviderId !== null && queryKeywordIds.value.length > 0)

/** The market query re-runs only when its inputs change (scope, keywords, provider, weeks, published state). */
const trafficSignature = computed(() => {
  const current = scope.value
  if (!current || !scopedKey.value || !canQuery.value) return null
  const latest = current.latestAvailableWeek ? periodFull(current.latestAvailableWeek) : '-'
  return [scopedKey.value, current.primaryProviderId, queryKeywordIds.value.join(','), weeks.value, current.storedWeeks, latest, trafficNonce.value].join('|')
})

watch(trafficSignature, (signature) => {
  const current = currentScope.value
  const key = scopedKey.value
  if (signature === null || !current || !key) {
    trafficReq.handle.reset()
    return
  }
  void trafficReq.handle.run({ ...current, key, keywordIds: queryKeywordIds.value, weeks: weeks.value })
})

// ---------------------------------------------------------------- overlays
const drawerOpen = ref(false)
const drawerSection = ref<SetupSection | null>(null)
const drawerKey = ref<string | null>(null)
const refreshOpen = ref(false)
const projectDialogOpen = ref(false)
const projectDialogMode = ref<'create' | 'edit'>('create')

function openSetup(section: SetupSection | null = null): void {
  drawerSection.value = section
  drawerKey.value = scopedKey.value
  drawerOpen.value = true
}

function onSetupChanged(): void {
  // A write that finishes after the scope changed never reloads another scope.
  if (drawerKey.value !== null && drawerKey.value === scopedKey.value) loadScope()
}

function openProjectDialog(mode: 'create' | 'edit'): void {
  projectDialogMode.value = mode
  projectDialogOpen.value = true
}

async function onProjectSaved(projectId: string): Promise<void> {
  const editingSite = projectDialogMode.value === 'edit' ? ok.value?.siteCode : undefined
  const module = ok.value?.moduleKey
  projectDialogOpen.value = false
  await store.reload()
  const saved = store.projects.find((item) => item.projectId === projectId)
  const keepSite = saved && editingSite && projectSites(saved).includes(editingSite) ? editingSite : undefined
  await router.push(selectionRoute(projectId, keepSite, keepSite ? module : undefined))
  if (keepSite) loadScope()
}

async function onProjectDeleted(): Promise<void> {
  projectDialogOpen.value = false
  await store.reload()
  await router.push({ name: 'operations' })
}

// ---------------------------------------------------------------- runs, polling and dispatch
const openRun = computed<RunRecord | null>(() => scope.value?.openRun ?? null)
const shownRun = computed<RunRecord | null>(() => openRun.value ?? scope.value?.lastRun ?? null)

let pollTimer: ReturnType<typeof setInterval> | null = null

function stopPolling(): void {
  if (pollTimer !== null) clearInterval(pollTimer)
  pollTimer = null
}

/** Background re-read of the scope (it reconciles its own open run on the server); never dims the body. */
async function pollScope(): Promise<void> {
  const current = currentScope.value
  const key = scopedKey.value
  if (!current || !key || pollInFlight.value) return
  pollInFlight.value = true
  try {
    await scopeReq.handle.run({ ...current, key })
  } finally {
    pollInFlight.value = false
  }
}

function startPolling(): void {
  if (pollTimer !== null) return
  pollTimer = setInterval(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') void pollScope()
  }, POLL_MS)
}

watch(
  () => [scopedKey.value, openRun.value?.runId ?? null] as const,
  ([key, runId], previous) => {
    if (key && runId) startPolling()
    else stopPolling()
    const [previousKey, previousRunId] = previous ?? [null, null]
    // Transition of an open run of the SAME scope to a terminal state: re-read once, announce once.
    if (key && previousKey === key && previousRunId && previousRunId !== runId) {
      const finished = scope.value?.lastRun?.runId === previousRunId ? scope.value.lastRun : null
      if (finished && ok.value) {
        announce(t('ops.announce.run', { project: ok.value.project.name, site: ok.value.siteCode, state: runStateLabel(finished.state) }))
      }
      trafficNonce.value += 1
    }
  },
)

interface DispatchState {
  key: string
  busy: boolean
  /** Run accepted by the server for this action; its state is then followed through the scope read. */
  runId: string | null
  notice: ScopeNotice | null
}
const dispatch = shallowRef<DispatchState | null>(null)
/** Deep link into the central runs page, pre-filtered to this project + site + module. */
const activityLink = computed(() =>
  currentScope.value
    ? {
        label: t('ops.notice.viewActivity'),
        to: {
          name: 'mcp-activity',
          params: { tab: 'runs' },
          query: { projectId: currentScope.value.projectId, siteCode: currentScope.value.siteCode, moduleKey: 'marketTraffic' },
        },
      }
    : undefined,
)
const dispatchHere = computed(() => (dispatch.value && dispatch.value.key === scopedKey.value ? dispatch.value : null))

const refreshBlockedReason = computed<string | null>(() => {
  const current = scope.value
  if (!current) return null
  if (openRun.value) return blockLabel('activeRun')
  if (current.dispatchBlock) {
    const label = blockLabel(current.dispatchBlock.blockCode)
    return current.dispatchBlock.unavailableReason ? `${label}：${current.dispatchBlock.unavailableReason}` : label
  }
  return null
})

function requestRefresh(): void {
  if (!scope.value || dispatchHere.value?.busy || refreshBlockedReason.value !== null) return
  refreshOpen.value = true
}

async function confirmRefresh(): Promise<void> {
  refreshOpen.value = false
  const target = currentScope.value
  const key = scopedKey.value
  if (!target || !key || dispatchHere.value?.busy) return
  dispatch.value = { key, busy: true, runId: null, notice: null }
  let notice: ScopeNotice
  let runId: string | null = null
  try {
    const accepted = await startMarketTrafficRun(target, new AbortController().signal)
    runId = accepted.runId
    notice = { id: 'dispatch', kind: 'info', title: t('ops.notice.submitted'), link: activityLink.value }
  } catch (caught) {
    const error = toApiError(caught)
    if (error.kind === 'timeout' || error.kind === 'network') {
      // Outcome unknown: the accepted request row may exist. Re-read runs; never resubmit automatically.
      notice = { id: 'dispatch', kind: 'stale', title: t('ops.notice.refreshUnknown'), link: activityLink.value }
    } else if (error.status === 409) {
      notice = { id: 'dispatch', kind: 'partial', title: t('ops.notice.refreshRefused', { label: blockLabel(error.code) }), detail: error.reason }
    } else if (error.kind === 'unavailable') {
      notice = { id: 'dispatch', kind: 'unavailable', title: t('ops.notice.refreshError'), detail: error.reason }
    } else {
      notice = { id: 'dispatch', kind: 'error', title: t('ops.notice.refreshError'), detail: writeErrorText(error) }
    }
  }
  if (dispatch.value?.key !== key) return
  dispatch.value = { key, busy: false, runId, notice }
  if (scopedKey.value === key) loadScope()
}

// ---------------------------------------------------------------- scope switch: reset everything scoped
watch(
  scopedKey,
  (key) => {
    stopPolling()
    scopeReq.handle.reset()
    trafficReq.handle.reset()
    drawerOpen.value = false
    refreshOpen.value = false
    if (key) loadScope()
  },
  { immediate: true },
)

onBeforeUnmount(stopPolling)

// ---------------------------------------------------------------- derived states
/** Active keys of the primary provider in the GLOBAL ring (counts only). */
const activePrimaryKeys = computed(() => scope.value?.credentials?.active ?? 0)
const notReady = computed(() => {
  const current = scope.value
  if (!current) return false
  return activeKeywords.value.length === 0 || current.provider === null || activePrimaryKeys.value === 0 || current.provider.state !== 'documented'
})
const neverCollected = computed(() => {
  const current = scope.value
  if (!current) return false
  return current.storedWeeks === 0 && current.latestAvailableWeek === null && current.lastRun === null && openRun.value === null
})
const families = computed(() => scope.value?.metricFamilies ?? store.options?.metricFamilies ?? [])

function runErrorText(run: RunRecord): string | null {
  const detail = [run.errorCode ? errorLabel(run.errorCode) : null, run.errorMessage].filter((part) => part).join(' · ')
  return detail || null
}

/**
 * Feedback of the user's current refresh action only: the accepted run is followed through the scope read
 * (pending → processing → completed/failed). Unknown or refused outcomes keep the dispatch notice.
 */
const actionNotice = computed<ScopeNotice | null>(() => {
  const current = dispatchHere.value
  if (!current || current.busy) return null
  const run =
    current.runId === null
      ? null
      : openRun.value?.runId === current.runId
        ? openRun.value
        : scope.value?.lastRun?.runId === current.runId
          ? scope.value.lastRun
          : null
  if (!run) return current.notice
  const link = activityLink.value
  if (run.state === 'pending') return { id: 'action', kind: 'info', title: t('ops.notice.submitted'), link }
  if (run.state === 'processing') return { id: 'action', kind: 'info', title: t('ops.notice.actionProcessing'), link }
  if (run.state === 'completed') {
    return { id: 'action', kind: 'info', title: t('ops.notice.actionCompleted'), items: run.notes.map(noteLabel), link }
  }
  return { id: 'action', kind: 'error', title: t('ops.notice.actionFailed'), detail: runErrorText(run), items: run.notes.map(noteLabel), link }
})

const notices = computed<ScopeNotice[]>(() => {
  const list: ScopeNotice[] = []
  const current = scope.value
  if (!current) return list
  if (current.dataLayer === 'unavailable') {
    list.push({ id: 'layer', kind: 'unavailable', title: t('ops.mt.unavailable'), detail: current.unavailableReason })
  }
  if (current.provider?.state === 'schemaUnconfirmed') {
    list.push({ id: 'adapter', kind: 'unavailable', title: t('ops.notice.adapterUnconfirmed'), detail: current.provider.unavailableReason })
  }
  const action = actionNotice.value
  if (action) list.push(action)
  const actionRunId = dispatchHere.value?.runId ?? null
  const run = openRun.value
  if (run && run.runId !== actionRunId) {
    list.push({
      id: 'open',
      kind: 'info',
      title: t('ops.notice.openRun', { channel: channelLabel(run.channel), state: runStateLabel(run.state) }),
      link: activityLink.value,
    })
  } else if (!run && shownRun.value?.state === 'failed' && shownRun.value.runId !== actionRunId) {
    const failed = shownRun.value
    list.push({
      id: 'failed',
      kind: 'error',
      title: t('ops.notice.lastFailed'),
      detail: runErrorText(failed),
      items: failed.notes.map(noteLabel),
      link: activityLink.value,
    })
  }
  const traffic = trafficReq.data.value
  if (traffic && traffic.completeness !== 'unavailable' && traffic.missingWeeks.length > 0) {
    list.push({
      id: 'missing',
      kind: 'partial',
      title: t('ops.notice.missingWeeks', { n: traffic.missingWeeks.length }),
      detail: t('ops.notice.missingDetail'),
      items: traffic.missingWeeks.map(periodFull),
    })
  }
  return list
})

const pageUnavailable = computed(() => (store.error?.kind === 'unavailable' ? (store.error.reason ?? t('state.unavailable.noReason')) : null))
</script>

<template>
  <PageFrame dense layout="monitor" :title="t('ops.title')">
    <template v-if="store.options" #context>
      <OpProjectTabs :projects="store.projects" :active-id="project?.projectId ?? null" @select="selectProject" @create="openProjectDialog('create')" />
      <OpSiteTabs v-if="project" :sites="projectSiteRefs" :active="ok?.siteCode ?? null" @select="selectSite" />
    </template>
    <template #actions>
      <el-button v-if="project" size="small" @click="openProjectDialog('edit')">{{ t('ops.projects.settings') }}</el-button>
    </template>
    <template v-if="store.options && ok" #tabs>
      <OpModuleTabs :modules="modules" :active="ok.moduleKey" @select="selectModule" />
    </template>

    <template v-if="isMarket" #scope>
      <OpScopeStrip
        :market-traffic="isMarket"
        :scope="scope"
        :run="shownRun"
        :refresh-busy="dispatchHere?.busy ?? false"
        :refresh-blocked-reason="refreshBlockedReason"
        @setup="openSetup(null)"
        @refresh="requestRefresh"
      />
    </template>

    <template v-if="isMarket && notices.length > 0" #notices>
      <OpScopeNotices :items="notices" />
    </template>

    <!-- Page level (DESIGN.md 11.1) -->
    <StateNotice v-if="pageUnavailable" kind="unavailable" :title="t('ops.page.layerUnavailable')" :detail="pageUnavailable" />
    <DataState
      v-else-if="!store.options"
      :phase="store.phase === 'idle' ? 'loading' : store.phase"
      :error="store.error"
      :has-data="false"
      :is-empty="false"
      :skeleton-rows="4"
      @retry="store.reload()"
    />
    <StateNotice
      v-else-if="selection?.kind === 'none'"
      kind="empty"
      :title="t('ops.page.noProjects.title')"
      :detail="t('ops.page.noProjects.detail')"
    >
      <template #actions>
        <el-button size="small" type="primary" @click="openProjectDialog('create')">{{ t('ops.projects.create') }}</el-button>
      </template>
    </StateNotice>
    <StateNotice
      v-else-if="selection?.kind === 'invalid'"
      kind="invalid"
      :title="t('ops.invalid.title')"
      :detail="
        selection.reason === 'project'
          ? t('ops.invalid.project')
          : selection.reason === 'site'
            ? t('ops.invalid.site', { site: selection.value, name: selection.project.name })
            : t('ops.invalid.module', { module: selection.value })
      "
    />
    <!-- Top100: keyed by project + site so every scope switch discards all scoped state of the previous scope. -->
    <Top100Panel
      v-else-if="isTop100 && ok && currentScope"
      :key="activeKey ?? ''"
      :scope="currentScope"
      :project-name="ok.project.name"
      :site-label="siteLabel"
      :fallback-business-date="store.options?.businessDate ?? null"
    />
    <KeywordMonitoringPanel
      v-else-if="ok?.moduleKey === 'keywordMonitoring' && activeModule?.state === 'implemented' && currentScope"
      :key="activeKey ?? ''"
      :scope="currentScope"
      :project-name="ok.project.name"
      :project-site-codes="projectSiteRefs.map(site => site.siteCode)"
    />
    <!-- Competitor monitoring: rendered only while the server catalogue marks it implemented; keyed like the keyword panel. -->
    <CompetitorMonitoringPanel
      v-else-if="ok?.moduleKey === 'competitorMonitoring' && activeModule?.state === 'implemented' && currentScope"
      :key="activeKey ?? ''"
      :scope="currentScope"
    />
    <OpModulePlaceholder v-else-if="ok && activeModule && !isMarket" :module="activeModule" />

    <!-- Market Traffic (DESIGN.md 11.2) -->
    <template v-else-if="isMarket">
      <DataState
        :phase="pollInFlight && scope !== null ? 'success' : scopeReq.phase.value"
        :error="scopeReq.error.value"
        :has-data="scope !== null"
        :is-empty="false"
        :skeleton-rows="6"
        @retry="loadScope"
      >
        <div v-if="scope" class="ov-body">
          <MtPanel
            v-if="canQuery && !neverCollected"
            :key="scopedKey ?? ''"
            :families="families"
            :keywords="queryKeywords"
            :total-active-keywords="activeKeywords.length"
            :max-active-keywords="maxActiveKeywords"
            :result="trafficReq.data.value"
            :phase="trafficReq.phase.value"
            :error="trafficReq.error.value"
            :weeks="weeks"
            :allowed-weeks="allowedWeeks"
            :providers="store.options.providers"
            @weeks="selectWeeks"
            @retry="trafficReq.handle.retry()"
          />
          <section v-else class="od-panel">
            <MtMetricFamilies :families="families" />
            <StateNotice
              v-if="!notReady && neverCollected"
              kind="empty"
              :title="t('ops.mt.notCollected.title')"
              :detail="t('ops.mt.notCollected.detail')"
            />
          </section>
        </div>
      </DataState>
    </template>
  </PageFrame>

  <OpSetupDrawer
    v-model:open="drawerOpen"
    :scope="scope"
    :providers="store.options?.providers ?? []"
    :max-active-keywords="maxActiveKeywords"
    :section="drawerSection"
    @changed="onSetupChanged"
  />
  <OpProjectDialog
    v-model:open="projectDialogOpen"
    :mode="projectDialogMode"
    :project="project"
    :sites="store.options?.sites ?? []"
    @saved="onProjectSaved"
    @deleted="onProjectDeleted"
  />
  <OpRefreshDialog v-model:open="refreshOpen" :scope="scope" :active-keywords="activeKeywords.length" @confirm="confirmRefresh" />
</template>

<style scoped>
.ov-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
</style>
