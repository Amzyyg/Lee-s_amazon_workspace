<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SessionControl from '../../../components/auth/SessionControl.vue'
import { planWorkbenchReturn, WORKBENCH_PATH } from '../agentWorkspace'
import { useResearchAgent } from '../research/useResearchAgent'
import { useVocAgent } from '../voc/useVocAgent'
import ConsoleHome from './ConsoleHome.vue'
import ConsoleLeftRail, { type RailSessionItem } from './ConsoleLeftRail.vue'
import ConsoleReportPanel from './ConsoleReportPanel.vue'
import ConsoleSettingsPane from './ConsoleSettingsPane.vue'
import DataSourcesPane from './DataSourcesPane.vue'
import InternalDataPane from './InternalDataPane.vue'
import PackageManagerPane from './PackageManagerPane.vue'
import PackageReportView from './PackageReportView.vue'
import PackageRunPane from './PackageRunPane.vue'
import ResearchPane from './ResearchPane.vue'
import VocPane from './VocPane.vue'
import { useInternalData } from './internalData'
import type { PackageInputsMap, PackageRecord } from './packageTypes'
import { usePackageConsole } from './usePackageConsole'
import {
  loadLastUsedAgent,
  loadRailCollapsed,
  saveLastUsedAgent,
  saveRailCollapsed,
  useAgentConsole,
  type AgentId,
  type AgentSettingsEntry,
  type ExportFormat,
  type ModelChoice,
  type ProbeResult,
} from './useAgentConsole'
import './console.css'

const AGENT_LABELS: Record<AgentId, string> = {
  category: '类目市场调研',
  product: '指定产品调研',
  voc: 'VOC 分析',
}

const LAST_PACKAGE_STORAGE_KEY = 'yfn.agentConsole.lastPackage.v1'

function loadLastUsedPackage(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(LAST_PACKAGE_STORAGE_KEY)
    return raw && raw.trim() !== '' ? raw : null
  } catch {
    return null
  }
}

function saveLastUsedPackage(packageId: string | null): void {
  if (typeof window === 'undefined') return
  try {
    if (packageId) window.localStorage.setItem(LAST_PACKAGE_STORAGE_KEY, packageId)
    else window.localStorage.removeItem(LAST_PACKAGE_STORAGE_KEY)
  } catch {
    // Ignore storage restrictions.
  }
}

function parseExplicitAgentParam(raw: unknown): AgentId | null {
  if (raw === 'product' || raw === 'voc' || raw === 'category') return raw
  return null
}

const route = useRoute()
const router = useRouter()

const consoleStore = useAgentConsole()
const pkgConsole = usePackageConsole()
const internalData = useInternalData()
const categoryAgent = useResearchAgent('category')
const productAgent = useResearchAgent('product')
const vocAgent = useVocAgent()

const initialRouteAgent = parseExplicitAgentParam(route.params.agent)
const activeAgent = ref<AgentId>(initialRouteAgent ?? loadLastUsedAgent() ?? 'category')
const consoleMode = ref<'home' | 'agent' | 'package' | 'packages' | 'sources' | 'settings' | 'internal'>('home')
const inHome = computed(() => consoleMode.value === 'home')
const inSettings = computed(() => consoleMode.value === 'settings')
const inPackages = computed(() => consoleMode.value === 'packages')
const inSources = computed(() => consoleMode.value === 'sources')
const inPackageRun = computed(() => consoleMode.value === 'package')
const inInternalData = computed(() => consoleMode.value === 'internal')
const internalVisited = ref(false)
const selectedPackageId = ref<string | null>(null)
const homePackageSubmitting = ref(false)
const packageFocusStepId = ref<string | null>(null)
const packageFocusSeq = ref(0)
const settingsTab = ref<'agent' | 'global'>('global')
const storedRailCollapsed = loadRailCollapsed()
const leftCollapsed = ref<boolean>(
  storedRailCollapsed !== null
    ? storedRailCollapsed
    : typeof window !== 'undefined' && window.innerWidth <= 960,
)
const homeSubmitting = ref(false)
const homeError = ref('')

const reportOpen = ref(false)
const reportFull = ref(false)
const reportTab = ref<'onepage' | 'full'>('onepage')
const onePageHtml = ref('')
const onePageLoading = ref(false)
const onePageError = ref('')
const loadedOnePageKey = ref('')
const downloading = ref(false)
const downloadError = ref('')

const probeResult = ref<ProbeResult | null>(null)
const probeTarget = ref<ModelChoice | null>(null)

const leftRailWrapEl = ref<HTMLElement | null>(null)
const convAreaEl = ref<HTMLElement | null>(null)
const toggleRailBtnEl = ref<HTMLButtonElement | null>(null)
const settingsTriggerEl = ref<HTMLElement | null>(null)
const reportOpenerEl = ref<HTMLElement | null>(null)
const reportWrapEl = ref<HTMLElement | null>(null)

let onePageSeq = 0
const loadedLists = ref<Record<AgentId, boolean>>({ category: false, product: false, voc: false })

const activeAgentName = computed(() => AGENT_LABELS[activeAgent.value])

function isAgentAvailable(id: AgentId): boolean {
  const found = consoleStore.agents.value.find((a) => a.id === id)
  return found ? found.available : false
}

const activeAvailable = computed(() => isAgentAvailable(activeAgent.value))

const activeSessionId = computed<string | null>(() => {
  if (activeAgent.value === 'category') return categoryAgent.currentSession.value?.id ?? null
  if (activeAgent.value === 'product') return productAgent.currentSession.value?.id ?? null
  return vocAgent.currentSession.value?.id ?? null
})

const activeResearchSession = computed(() => {
  if (activeAgent.value === 'category') return categoryAgent.currentSession.value
  if (activeAgent.value === 'product') return productAgent.currentSession.value
  return null
})

const activeVocSession = computed(() =>
  activeAgent.value === 'voc' ? vocAgent.currentSession.value : null,
)

const packageTitlesById = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {}
  for (const pkg of pkgConsole.packages.value) map[pkg.id] = pkg.title
  return map
})

const selectedPackageRecord = computed<PackageRecord | null>(() => {
  const id = selectedPackageId.value ?? pkgConsole.currentRun.value?.packageId ?? null
  if (!id) return null
  return pkgConsole.packages.value.find((p) => p.id === id) ?? null
})

const hasActiveReport = computed(() => {
  if (inPackageRun.value) return Boolean(pkgConsole.currentRun.value?.report)
  if (activeAgent.value === 'voc') return Boolean(activeVocSession.value?.report)
  return Boolean(activeResearchSession.value?.report)
})

const showTopReportBtn = computed(
  () =>
    !inSettings.value &&
    !inPackages.value &&
    !inSources.value &&
    !inHome.value &&
    !inInternalData.value &&
    hasActiveReport.value,
)

const showReportPanel = computed(
  () => reportOpen.value && showTopReportBtn.value,
)

const topTitle = computed(() => {
  if (inSettings.value) {
    return settingsTab.value === 'global' ? '设置 · 全局默认' : `设置 · ${activeAgentName.value}`
  }
  if (inPackages.value) return '功能包管理'
  if (inSources.value) return '数据来源'
  if (inInternalData.value) return '内部数据查询'
  if (inHome.value) return '开始分析'
  if (inPackageRun.value) {
    return pkgConsole.currentRun.value?.title || selectedPackageRecord.value?.title || '功能包运行'
  }
  if (activeAgent.value === 'voc') {
    const s = vocAgent.currentSession.value
    if (!s) return 'VOC 分析'
    return s.scope?.sku ? `${s.scope.sku} · ${s.scope.market}` : s.request.input || 'VOC 分析'
  }
  const s = activeResearchSession.value
  return s ? s.title || activeAgentName.value : activeAgentName.value
})

const topStatusChip = computed<{ text: string; cls: string } | null>(() => {
  if (inInternalData.value) return { text: '只读 · 0 付费', cls: 'chip-brand' }
  if (inSettings.value || inPackages.value || inSources.value || inHome.value) return null
  if (inPackageRun.value) {
    const st = pkgConsole.currentRun.value?.state
    if (!st) return null
    if (st === 'running') return { text: '运行中', cls: 'chip-brand' }
    if (st === 'queued') return { text: '排队中', cls: 'chip-warn' }
    if (st === 'partial') return { text: '部分完成', cls: 'chip-warn' }
    if (st === 'failed') return { text: '出错', cls: 'chip-danger' }
    if (st === 'interrupted') return { text: '已中断', cls: 'chip-danger' }
    if (st === 'stopped') return { text: '已停止', cls: '' }
    if (st === 'done') return { text: '✓ 已完成', cls: '' }
    return null
  }
  if (activeAgent.value !== 'voc' && activeResearchSession.value?.waiting) {
    return { text: '待处理', cls: 'chip-warn' }
  }
  const st =
    activeAgent.value === 'voc'
      ? vocAgent.currentSession.value?.state
      : activeResearchSession.value?.state
  if (!st) return null
  if (st === 'running') return { text: '运行中', cls: 'chip-brand' }
  if (st === 'queued') return { text: '排队中', cls: 'chip-warn' }
  if (st === 'draft') return { text: '待确认', cls: 'chip-warn' }
  if (st === 'clarifying') {
    return { text: activeAgent.value === 'voc' ? '待选变体' : '待补充', cls: 'chip-warn' }
  }
  if (st === 'blocked') return { text: '无可用数据', cls: 'chip-warn' }
  if (st === 'failed') return { text: '出错', cls: 'chip-danger' }
  if (st === 'interrupted') return { text: '已中断', cls: 'chip-danger' }
  if (st === 'stopped') return { text: '已停止', cls: '' }
  if (st === 'reported') return { text: '✓ 已完成', cls: '' }
  return null
})

const runningSlotText = computed(() => {
  if (!consoleStore.bootstrap.value) return '未知'
  const r = consoleStore.running.value
  const base = `${r.active} / ${r.limit} 运行`
  return r.queued > 0 ? `${base} · ${r.queued} 排队` : base
})

const isRunningFull = computed(
  () =>
    Boolean(consoleStore.bootstrap.value) &&
    ((consoleStore.running.value.limit > 0 &&
      consoleStore.running.value.active >= consoleStore.running.value.limit) ||
      consoleStore.running.value.queued > 0),
)

const runningDotClass = computed(() => {
  if (isRunningFull.value) return 'dot-wait'
  if (consoleStore.bootstrap.value && consoleStore.running.value.active > 0) return 'dot-live'
  return ''
})

const sessionsByAgent = computed<Record<AgentId, readonly RailSessionItem[]>>(() => ({
  category: categoryAgent.sessions.value,
  product: productAgent.sessions.value,
  voc: vocAgent.sessions.value,
}))

const loadingByAgent = computed<Record<AgentId, boolean>>(() => ({
  category: categoryAgent.sessionsLoading.value,
  product: productAgent.sessionsLoading.value,
  voc: vocAgent.sessionsLoading.value,
}))

const errorByAgent = computed<Record<AgentId, string>>(() => ({
  category: categoryAgent.sessionsError.value,
  product: productAgent.sessionsError.value,
  voc: vocAgent.sessionsError.value,
}))

function returnToWorkbench(): void {
  const prev = router.options.history.state?.back
  if (planWorkbenchReturn(prev).kind === 'back') router.back()
  else void router.push(WORKBENCH_PATH)
}

function ensureAgentListLoaded(id: AgentId): void {
  if (!isAgentAvailable(id) || loadedLists.value[id]) return
  loadedLists.value[id] = true
  if (id === 'category') void categoryAgent.listSessions()
  else if (id === 'product') void productAgent.listSessions()
  else void vocAgent.listSessions()
}

function currentReportCacheKey(): string {
  const id = activeSessionId.value
  if (!id) return ''
  if (activeAgent.value === 'voc') {
    const s = vocAgent.currentSession.value
    return s ? `voc:${s.id}:${s.revision}:${s.updatedAt}` : ''
  }
  const s = activeResearchSession.value
  return s ? `${activeAgent.value}:${s.id}:${s.revision}:${s.report?.observedAt ?? ''}` : ''
}

function closeReportPanel(restoreFocus = false): void {
  reportOpen.value = false
  reportFull.value = false
  downloadError.value = ''
  if (restoreFocus && reportOpenerEl.value?.isConnected) {
    void nextTick(() => reportOpenerEl.value?.focus())
  }
}

async function loadOnePage(force = false): Promise<void> {
  const agentId = activeAgent.value
  const sessId = activeSessionId.value
  if (!sessId || !reportOpen.value || reportTab.value !== 'onepage' || !hasActiveReport.value) return
  const key = currentReportCacheKey()
  if (!force && key && loadedOnePageKey.value === key && onePageHtml.value) return

  const seq = ++onePageSeq
  onePageLoading.value = true
  onePageError.value = ''
  const res = await consoleStore.fetchOnePageHtml(agentId, sessId)
  if (
    seq !== onePageSeq ||
    activeAgent.value !== agentId ||
    activeSessionId.value !== sessId ||
    !reportOpen.value
  ) {
    return
  }
  onePageLoading.value = false
  if (res.ok) {
    onePageHtml.value = res.html
    loadedOnePageKey.value = key
  } else if (res.error) {
    onePageError.value = res.error
  }
}

function handleToggleReport(): void {
  if (!hasActiveReport.value) return
  if (reportOpen.value) {
    closeReportPanel(false)
    return
  }
  if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
    reportOpenerEl.value = document.activeElement
  }
  reportOpen.value = true
  reportFull.value = false
  downloadError.value = ''
  if (!inPackageRun.value && reportTab.value === 'onepage') void loadOnePage(false)
}

function handleReportTabChange(nextTab: 'onepage' | 'full'): void {
  reportTab.value = nextTab
  if (nextTab === 'onepage' && reportOpen.value) void loadOnePage(false)
}

async function handleDownload(format: ExportFormat): Promise<void> {
  const sessId = activeSessionId.value
  if (!sessId || downloading.value) return
  downloading.value = true
  downloadError.value = ''
  const res = await consoleStore.downloadReport(activeAgent.value, sessId, format)
  downloading.value = false
  if (!res.ok && res.error) downloadError.value = res.error
}

function moveFocusOutOfRail(preferMain: boolean): void {
  if (typeof document === 'undefined') return
  const active = document.activeElement
  if (!(active instanceof HTMLElement)) return
  if (!leftRailWrapEl.value?.contains(active)) return
  const target = preferMain
    ? (convAreaEl.value ?? toggleRailBtnEl.value)
    : (toggleRailBtnEl.value ?? convAreaEl.value)
  if (target?.isConnected) target.focus({ preventScroll: true })
  else active.blur()
}

function collapseLeftRailIfNarrow(preferMain = true): void {
  if (typeof window === 'undefined' || window.innerWidth > 960) return
  moveFocusOutOfRail(preferMain)
  leftCollapsed.value = true
}

function toggleLeftRail(): void {
  const next = !leftCollapsed.value
  if (next) moveFocusOutOfRail(false)
  leftCollapsed.value = next
  saveRailCollapsed(leftCollapsed.value)
}

const returnMode = ref<'home' | 'agent' | 'package' | 'internal'>('home')

function selectAgent(id: AgentId): void {
  saveLastUsedAgent(id)
  saveLastUsedPackage(null)
  selectedPackageId.value = null
  if (activeAgent.value !== id) {
    activeAgent.value = id
    closeReportPanel(false)
    onePageHtml.value = ''
    onePageError.value = ''
    loadedOnePageKey.value = ''
  }
  consoleMode.value = 'agent'
  if (route.params.agent !== id) {
    void router.replace({ name: 'agent-console', params: { agent: id }, query: route.query })
  }
  ensureAgentListLoaded(id)
  collapseLeftRailIfNarrow(true)
}

function hasAgentContent(id: AgentId): boolean {
  if (id === 'category') {
    return Boolean(
      categoryAgent.currentSession.value ||
        categoryAgent.sessionLoading.value ||
        categoryAgent.pendingUserMessage.value ||
        categoryAgent.creating.value ||
        categoryAgent.sending.value,
    )
  }
  if (id === 'product') {
    return Boolean(
      productAgent.currentSession.value ||
        productAgent.sessionLoading.value ||
        productAgent.pendingUserMessage.value ||
        productAgent.creating.value ||
        productAgent.sending.value,
    )
  }
  return Boolean(
    vocAgent.currentSession.value ||
      vocAgent.sessionLoading.value ||
      vocAgent.creating.value,
  )
}

function handleSelectHomeAgent(id: AgentId): void {
  activeAgent.value = id
  selectedPackageId.value = null
  saveLastUsedAgent(id)
  saveLastUsedPackage(null)
  homeError.value = ''
  if (route.params.agent && route.params.agent !== id) {
    void router.replace({ name: 'agent-console', params: { agent: id }, query: route.query })
  }
}

function handleSelectHomePackage(packageId: string): void {
  selectedPackageId.value = packageId
  saveLastUsedPackage(packageId)
  homeError.value = ''
}

function handleNewAnalysis(): void {
  consoleMode.value = 'home'
  homeError.value = ''
  packageFocusStepId.value = null
  closeReportPanel(false)
  if (route.params.agent) {
    void router.replace({ name: 'agent-console', params: { agent: '' }, query: route.query })
  }
  collapseLeftRailIfNarrow(true)
}

async function handleHomeSubmitPackage(payload: {
  packageId: string
  version: number
  inputs: PackageInputsMap
}): Promise<void> {
  if (homePackageSubmitting.value) return
  homePackageSubmitting.value = true
  homeError.value = ''
  selectedPackageId.value = payload.packageId
  saveLastUsedPackage(payload.packageId)
  packageFocusStepId.value = null
  closeReportPanel(false)
  try {
    const res = await pkgConsole.startRun(payload.packageId, {
      version: payload.version,
      inputs: payload.inputs,
    })
    if (!res.ok) {
      homeError.value = res.message || '启动功能包失败，请稍后重试'
      return
    }
    consoleMode.value = 'package'
    if (route.params.agent) {
      void router.replace({ name: 'agent-console', params: { agent: '' }, query: route.query })
    }
    handleRunStarted()
  } finally {
    homePackageSubmitting.value = false
  }
}

async function handleSelectPackageRun(runId: string): Promise<void> {
  if (pkgConsole.currentRun.value?.id !== runId) {
    closeReportPanel(false)
    packageFocusStepId.value = null
  }
  consoleMode.value = 'package'
  const summary = pkgConsole.runs.value.find((r) => r.id === runId)
  selectedPackageId.value = summary?.packageId ?? null
  if (route.params.agent) {
    void router.replace({ name: 'agent-console', params: { agent: '' }, query: route.query })
  }
  collapseLeftRailIfNarrow(true)
  await pkgConsole.openRun(runId)
  if (pkgConsole.currentRun.value) {
    selectedPackageId.value = pkgConsole.currentRun.value.packageId
  }
}

function handleOpenPackageFromManager(packageId: string): void {
  selectedPackageId.value = packageId
  saveLastUsedPackage(packageId)
  pkgConsole.clearCurrentRun()
  packageFocusStepId.value = null
  closeReportPanel(false)
  consoleMode.value = 'package'
  if (route.params.agent) {
    void router.replace({ name: 'agent-console', params: { agent: '' }, query: route.query })
  }
  collapseLeftRailIfNarrow(true)
}

function openInternalData(): void {
  internalVisited.value = true
  closeReportPanel(false)
  consoleMode.value = 'internal'
  if (route.params.agent) {
    void router.replace({ name: 'agent-console', params: { agent: '' }, query: route.query })
  }
  if (!pkgConsole.sourcesLoaded.value && !pkgConsole.sourcesLoading.value) {
    void pkgConsole.loadSources()
  }
  collapseLeftRailIfNarrow(true)
}

function openPackages(): void {
  if (
    consoleMode.value === 'home' ||
    consoleMode.value === 'agent' ||
    consoleMode.value === 'package' ||
    consoleMode.value === 'internal'
  ) {
    returnMode.value = consoleMode.value
  }
  closeReportPanel(false)
  consoleMode.value = 'packages'
  void pkgConsole.loadPackages()
  collapseLeftRailIfNarrow(true)
}

function openSources(): void {
  if (
    consoleMode.value === 'home' ||
    consoleMode.value === 'agent' ||
    consoleMode.value === 'package' ||
    consoleMode.value === 'internal'
  ) {
    returnMode.value = consoleMode.value
  }
  closeReportPanel(false)
  consoleMode.value = 'sources'
  if (!pkgConsole.sourcesLoaded.value && !pkgConsole.sourcesLoading.value) {
    void pkgConsole.loadSources()
  }
  if (!internalData.optionsLoaded.value && !internalData.optionsLoading.value) {
    void internalData.loadOptions()
  }
  collapseLeftRailIfNarrow(true)
}

function closeOverlayPane(): void {
  consoleMode.value = returnMode.value
}

function handleLocatePackageStep(stepId: string): void {
  if (reportFull.value) reportFull.value = false
  if (typeof window !== 'undefined' && window.innerWidth <= 960) closeReportPanel(false)
  packageFocusStepId.value = stepId
  packageFocusSeq.value += 1
}

async function handleHomeSubmit(payload: {
  agent: AgentId
  text: string
  vocMarket: string
}): Promise<void> {
  if (homeSubmitting.value) return
  const { agent, text, vocMarket } = payload
  if (!isAgentAvailable(agent)) return
  homeSubmitting.value = true
  homeError.value = ''
  try {
    if (agent === 'voc') {
      vocAgent.resetToStart()
      const res = await vocAgent.createSession({
        input: text,
        market: vocMarket || 'DE',
        from: null,
        to: null,
      })
      if (!res) {
        homeError.value = vocAgent.actionError.value || '查询可用数据失败，请稍后重试'
        return
      }
      selectAgent('voc')
      closeReportPanel(false)
      onePageHtml.value = ''
      onePageError.value = ''
      loadedOnePageKey.value = ''
      return
    }

    selectAgent(agent)
    closeReportPanel(false)
    onePageHtml.value = ''
    onePageError.value = ''
    loadedOnePageKey.value = ''
    const target = agent === 'category' ? categoryAgent : productAgent
    const ov = consoleStore.runOverrides.value[agent] ?? undefined
    target.resetToNew()
    const res = await target.sendMessage(text, ov)
    if (res) {
      if (ov) consoleStore.clearRunOverride(agent)
      if (res.state === 'running' || res.state === 'queued') handleRunStarted()
    } else if (!target.currentSession.value) {
      homeError.value = target.actionError.value || '启动分析失败，请稍后重试'
      consoleMode.value = 'home'
    }
  } finally {
    homeSubmitting.value = false
  }
}

async function handleSelectSession(id: AgentId, sessionId: string): Promise<void> {
  if (activeAgent.value !== id || consoleMode.value !== 'agent') selectAgent(id)
  if (activeSessionId.value !== sessionId) {
    closeReportPanel(false)
    onePageHtml.value = ''
    onePageError.value = ''
    loadedOnePageKey.value = ''
  }
  const summary = sessionsByAgent.value[id].find((s) => s.id === sessionId)
  consoleStore.markSessionSeen(id, sessionId, summary?.updatedAt)
  collapseLeftRailIfNarrow(true)
  if (id === 'category') await categoryAgent.openSession(sessionId)
  else if (id === 'product') await productAgent.openSession(sessionId)
  else await vocAgent.openSession(sessionId)
}

function openSettings(tab: 'agent' | 'global'): void {
  if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
    settingsTriggerEl.value = document.activeElement
  }
  const curId = activeSessionId.value
  if (curId && consoleMode.value === 'agent') {
    const summary = sessionsByAgent.value[activeAgent.value].find((s) => s.id === curId)
    consoleStore.markSessionSeen(activeAgent.value, curId, summary?.updatedAt)
  }
  if (
    consoleMode.value === 'home' ||
    consoleMode.value === 'agent' ||
    consoleMode.value === 'package' ||
    consoleMode.value === 'internal'
  ) {
    returnMode.value = consoleMode.value
  }
  settingsTab.value = tab
  closeReportPanel(false)
  consoleMode.value = 'settings'
  consoleStore.settingsError.value = ''
  consoleStore.settingsConflict.value = false
  void consoleStore.loadConsole()
  collapseLeftRailIfNarrow(true)
}

function closeSettings(): void {
  consoleMode.value = returnMode.value
  if (settingsTriggerEl.value?.isConnected) {
    void nextTick(() => settingsTriggerEl.value?.focus())
  }
}

async function handleSaveSettings(payload: {
  revision: number
  global: AgentSettingsEntry
  agents: Record<AgentId, AgentSettingsEntry>
}): Promise<void> {
  await consoleStore.saveSettings(payload)
}

async function handleProbeModel(choice: ModelChoice): Promise<void> {
  probeTarget.value = { channel: choice.channel, model: choice.model }
  probeResult.value = null
  const res = await consoleStore.probeModel(choice)
  if (
    probeTarget.value &&
    probeTarget.value.channel === choice.channel &&
    probeTarget.value.model === choice.model
  ) {
    probeResult.value = res
  }
}

function handleRunStarted(): void {
  void consoleStore.loadConsole()
}

function watchAgentRunOutcome(
  id: AgentId,
  getSess: () => { id: string; state: string; report: unknown; updatedAt?: number | string } | null,
  refreshList: () => Promise<unknown>,
): void {
  watch(
    () => {
      const s = getSess()
      return [s?.id ?? null, s?.state ?? null, s?.report ? 1 : 0] as const
    },
    async ([sessId, nextState, hasRep], [prevId, prevState]) => {
      if (!sessId || prevId !== sessId) return
      const wasLive = prevState === 'running' || prevState === 'queued'
      const nowLive = nextState === 'running' || nextState === 'queued'
      if (prevState !== nextState && (wasLive || nowLive)) {
        void consoleStore.loadConsole()
      }
      if (wasLive && nextState && !nowLive) {
        if (prevState === 'queued') {
          void refreshList()
          return
        }
        const watching =
          consoleMode.value === 'agent' && activeAgent.value === id && activeSessionId.value === sessId
        if (watching) {
          const s = getSess()
          const preSummary = sessionsByAgent.value[id].find((item) => item.id === sessId)
          consoleStore.markSessionSeen(id, sessId, s?.updatedAt ?? preSummary?.updatedAt)
          if (nextState === 'reported' && hasRep === 1) {
            onePageHtml.value = ''
            loadedOnePageKey.value = ''
            reportOpen.value = true
            reportFull.value = false
            if (reportTab.value === 'onepage') void loadOnePage(true)
          }
          await refreshList()
          const postSummary = sessionsByAgent.value[id].find((item) => item.id === sessId)
          if (postSummary?.updatedAt !== undefined) {
            consoleStore.markSessionSeen(id, sessId, postSummary.updatedAt)
          }
        } else {
          void refreshList()
          consoleStore.markSessionUnread(id, sessId)
        }
      }
    },
  )
}

watchAgentRunOutcome('category', () => categoryAgent.currentSession.value, () => categoryAgent.listSessions())
watchAgentRunOutcome('product', () => productAgent.currentSession.value, () => productAgent.listSessions())
watchAgentRunOutcome('voc', () => vocAgent.currentSession.value, () => vocAgent.listSessions())

watch(
  () => {
    const r = pkgConsole.currentRun.value
    return [r?.id ?? null, r?.state ?? null, r?.report ? 1 : 0] as const
  },
  ([runId, nextState, hasRep], [prevId, prevState]) => {
    if (!runId || prevId !== runId) return
    const wasLive = prevState === 'running' || prevState === 'queued'
    const nowLive = nextState === 'running' || nextState === 'queued'
    if (prevState !== nextState && (wasLive || nowLive)) {
      void consoleStore.loadConsole()
    }
    if (
      wasLive &&
      (nextState === 'done' || nextState === 'partial') &&
      hasRep === 1 &&
      consoleMode.value === 'package'
    ) {
      reportOpen.value = true
      reportFull.value = false
    }
  },
)

watch(
  () => pkgConsole.activePackages.value,
  (active) => {
    if (
      inHome.value &&
      selectedPackageId.value &&
      !active.some((p) => p.id === selectedPackageId.value)
    ) {
      selectedPackageId.value = null
      saveLastUsedPackage(null)
    }
  },
)

watch(
  () => route.params.agent,
  (raw) => {
    const next = parseExplicitAgentParam(raw)
    if (next === null) {
      if (consoleMode.value === 'agent') {
        consoleMode.value = 'home'
        closeReportPanel(false)
      }
      return
    }
    if (next === activeAgent.value && consoleMode.value === 'agent') return
    selectedPackageId.value = null
    if (next !== activeAgent.value) {
      activeAgent.value = next
      closeReportPanel(false)
      onePageHtml.value = ''
      onePageError.value = ''
      loadedOnePageKey.value = ''
      ensureAgentListLoaded(next)
    }
    if (!homeSubmitting.value && !hasAgentContent(next)) {
      consoleMode.value = 'home'
    } else if (consoleMode.value !== 'agent') {
      consoleMode.value = 'agent'
    }
  },
)

function onDocumentClick(e: MouseEvent): void {
  if (typeof window === 'undefined' || window.innerWidth > 960 || leftCollapsed.value) return
  const target = e.target as Node | null
  if (
    target &&
    leftRailWrapEl.value &&
    !leftRailWrapEl.value.contains(target) &&
    toggleRailBtnEl.value &&
    !toggleRailBtnEl.value.contains(target)
  ) {
    moveFocusOutOfRail(false)
    leftCollapsed.value = true
  }
}

function onDocumentKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return
  if (e.defaultPrevented) return
  if (typeof document !== 'undefined' && document.querySelector('[aria-modal="true"]')) return
  if (showReportPanel.value && reportFull.value) {
    e.preventDefault()
    reportFull.value = false
    void nextTick(() => {
      const expandBtn = reportWrapEl.value?.querySelector<HTMLButtonElement>('button[aria-pressed]')
      expandBtn?.focus()
    })
    return
  }
  if (showReportPanel.value) {
    e.preventDefault()
    closeReportPanel(true)
  }
}

async function initPackagesSafe(): Promise<void> {
  const [snap] = await Promise.all([pkgConsole.loadPackages(), pkgConsole.loadRuns()])
  if (!snap || !inHome.value || initialRouteAgent !== null) return
  const lastPkg = loadLastUsedPackage()
  if (lastPkg && pkgConsole.activePackages.value.some((p) => p.id === lastPkg)) {
    selectedPackageId.value = lastPkg
  }
}

async function initConsole(): Promise<void> {
  const boot = await consoleStore.loadConsole()
  if (!boot) return
  if (inHome.value && initialRouteAgent === null && !isAgentAvailable(activeAgent.value)) {
    const fallback = boot.agents.find((a) => a.available)
    if (fallback) activeAgent.value = fallback.id
  }
  ensureAgentListLoaded(activeAgent.value)
  for (const item of boot.agents) {
    if (item.available && item.id !== activeAgent.value) ensureAgentListLoaded(item.id)
  }
  void initPackagesSafe()
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
  void initConsole()
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
})
</script>

<template>
  <div class="agent-console" data-agent="agent-console">
    <div class="app-shell">
      <header class="topbar">
        <button
          ref="toggleRailBtnEl"
          type="button"
          class="btn btn-icon"
          :aria-label="leftCollapsed ? '展开左侧栏' : '收起左侧栏'"
          :aria-expanded="leftCollapsed ? 'false' : 'true'"
          title="收起或展开左侧栏"
          @click="toggleLeftRail"
        >
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
            <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
            <path d="M6 2.5v11" />
          </svg>
        </button>

        <a
          :href="WORKBENCH_PATH"
          class="btn btn-ghost"
          data-agent="return-workbench"
          aria-label="返回数据工作台"
          @click.prevent="returnToWorkbench"
        >
          <span>← 工作台</span>
        </a>

        <h1 class="topbar-title">{{ topTitle }}</h1>
        <span v-if="topStatusChip" class="chip" :class="topStatusChip.cls">{{ topStatusChip.text }}</span>

        <div class="spacer"></div>

        <span
          class="slot-pill"
          :class="{ 'is-full': isRunningFull }"
          aria-label="并发运行状态"
        >
          <span class="dot" :class="runningDotClass" aria-hidden="true"></span>
          <span class="num">{{ runningSlotText }}</span>
        </span>

        <button
          v-if="showTopReportBtn"
          type="button"
          class="btn"
          :class="{ 'btn-primary': showReportPanel }"
          :aria-expanded="showReportPanel ? 'true' : 'false'"
          :aria-label="showReportPanel ? '收起报告面板' : '查看报告面板'"
          @click="handleToggleReport"
        >
          {{ showReportPanel ? '收起报告' : '查看报告' }}
        </button>

        <SessionControl variant="agent" />
      </header>

      <div class="workspace" :class="{ 'is-left-collapsed': leftCollapsed }">
        <div ref="leftRailWrapEl" class="ac-rail-wrap">
          <ConsoleLeftRail
            :agents="consoleStore.agents.value"
            :active-agent="activeAgent"
            :active-session-id="activeSessionId"
            :in-home="inHome"
            :in-settings="inSettings"
            :in-packages="inPackages"
            :in-sources="inSources"
            :in-package-run="inPackageRun"
            :in-internal-data="inInternalData"
            :active-package-run-id="pkgConsole.currentRun.value?.id ?? null"
            :selected-package-id="selectedPackageId"
            :active-packages="pkgConsole.activePackages.value"
            :collapsed="leftCollapsed"
            :sessions-by-agent="sessionsByAgent"
            :loading-by-agent="loadingByAgent"
            :error-by-agent="errorByAgent"
            :package-runs="pkgConsole.runs.value"
            :package-titles-by-id="packageTitlesById"
            :package-runs-loading="pkgConsole.runsLoading.value"
            :package-runs-error="pkgConsole.runsError.value"
            :resolve-mark="consoleStore.resolveHistoryMark"
            @new-analysis="handleNewAnalysis"
            @select-agent="selectAgent"
            @select-package="handleOpenPackageFromManager"
            @open-internal-data="openInternalData"
            @select-session="handleSelectSession"
            @select-package-run="handleSelectPackageRun"
            @open-packages="openPackages"
            @open-sources="openSources"
            @open-settings="openSettings('global')"
          />
        </div>

        <main
          class="main-stage"
          :class="{
            'is-report-open': showReportPanel && !reportFull,
            'is-report-full': showReportPanel && reportFull,
          }"
        >
          <section ref="convAreaEl" class="conv-area" tabindex="-1" aria-label="智能体对话与工作区">
            <div
              v-if="consoleStore.consoleError.value && !consoleStore.bootstrap.value"
              class="conv-scroll"
            >
              <div class="conv-stream">
                <div class="inline-banner is-err" role="alert">
                  <span>{{ consoleStore.consoleError.value }}</span>
                  <div class="ctl-grp">
                    <button
                      type="button"
                      class="btn btn-primary btn-sm"
                      :disabled="consoleStore.consoleLoading.value"
                      @click="initConsole"
                    >
                      {{ consoleStore.consoleLoading.value ? '加载中…' : '重试' }}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <ConsoleSettingsPane
              v-else-if="inSettings"
              :active-agent="activeAgent"
              :tab="settingsTab"
              :models="consoleStore.models.value"
              :settings="consoleStore.settings.value"
              :effective="consoleStore.effective.value"
              :saving="consoleStore.savingSettings.value"
              :error="consoleStore.settingsError.value"
              :probing="consoleStore.probing.value"
              :probe-result="probeResult"
              :probe-target="probeTarget"
              :preserve-draft="consoleStore.settingsConflict.value"
              @update:tab="settingsTab = $event"
              @save="handleSaveSettings"
              @probe="handleProbeModel"
              @close="closeSettings"
            />

            <PackageManagerPane
              v-else-if="inPackages"
              :client="pkgConsole"
              @close="closeOverlayPane"
              @open-package="handleOpenPackageFromManager"
            />

            <DataSourcesPane
              v-else-if="inSources"
              :sources="pkgConsole.sources.value"
              :loading="pkgConsole.sourcesLoading.value"
              :error="pkgConsole.sourcesError.value"
              :jijia-state="internalData.options.value?.jijia.state ?? null"
              :jijia-capabilities="internalData.options.value?.jijia.capabilities ?? []"
              :jijia-preview="internalData.options.value?.jijia.preview === true"
              @refresh="pkgConsole.loadSources(); internalData.loadOptions()"
              @open-internal-data="openInternalData"
              @close="closeOverlayPane"
            />

            <ConsoleHome
              v-else-if="inHome"
              :agents="consoleStore.agents.value"
              :selected-agent="activeAgent"
              :models="consoleStore.models.value"
              :effective-run="consoleStore.resolveEffectiveRun(activeAgent)"
              :run-override="consoleStore.runOverrides.value[activeAgent]"
              :submitting="homeSubmitting"
              :error="homeError"
              :active-packages="pkgConsole.activePackages.value"
              :selected-package-id="selectedPackageId"
              :packages-loading="pkgConsole.packagesLoading.value"
              :packages-error="pkgConsole.packagesError.value"
              :package-submitting="homePackageSubmitting"
              @select-agent="handleSelectHomeAgent"
              @select-package="handleSelectHomePackage"
              @submit="handleHomeSubmit"
              @submit-package="handleHomeSubmitPackage"
              @open-packages="openPackages"
              @open-internal-data="openInternalData"
              @update:run-override="consoleStore.setRunOverride(activeAgent, $event)"
              @clear-run-override="consoleStore.clearRunOverride(activeAgent)"
              @go-settings="openSettings"
            />

            <PackageRunPane
              v-else-if="inPackageRun"
              :client="pkgConsole"
              :package-record="selectedPackageRecord"
              :report-open="showReportPanel"
              :focus-step-id="packageFocusStepId"
              :focus-seq="packageFocusSeq"
              @toggle-report="handleToggleReport"
              @run-started="handleRunStarted"
            />

            <div
              v-else-if="consoleStore.bootstrap.value && !inInternalData && !activeAvailable"
              class="conv-scroll"
            >
              <div class="conv-stream">
                <div class="inline-banner" role="status">
                  <span>当前智能体（{{ activeAgentName }}）尚未在服务端配置，暂不可用。</span>
                </div>
              </div>
            </div>

            <div
              v-if="internalVisited"
              v-show="!(consoleStore.consoleError.value && !consoleStore.bootstrap.value) && inInternalData"
              class="ac-pane-slot"
            >
              <InternalDataPane
                :client="internalData"
                :delayed-dataset-keys="pkgConsole.delayedSourceKeys.value"
                @go-settings="openSettings('global')"
                @open-sources="openSources"
              />
            </div>

            <div
              v-show="
                !(consoleStore.consoleError.value && !consoleStore.bootstrap.value) &&
                consoleMode === 'agent' &&
                activeAgent === 'category' &&
                isAgentAvailable('category')
              "
              class="ac-pane-slot"
            >
              <ResearchPane
                entry="category"
                :agent="categoryAgent"
                :models="consoleStore.models.value"
                :effective-run="consoleStore.resolveEffectiveRun('category')"
                :run-override="consoleStore.runOverrides.value.category"
                :report-open="showReportPanel && consoleMode === 'agent' && activeAgent === 'category'"
                :active="consoleMode === 'agent' && activeAgent === 'category' && isAgentAvailable('category')"
                @toggle-report="handleToggleReport"
                @update:run-override="consoleStore.setRunOverride('category', $event)"
                @clear-run-override="consoleStore.clearRunOverride('category')"
                @go-settings="openSettings"
                @run-started="handleRunStarted"
              />
            </div>

            <div
              v-show="
                !(consoleStore.consoleError.value && !consoleStore.bootstrap.value) &&
                consoleMode === 'agent' &&
                activeAgent === 'product' &&
                isAgentAvailable('product')
              "
              class="ac-pane-slot"
            >
              <ResearchPane
                entry="product"
                :agent="productAgent"
                :models="consoleStore.models.value"
                :effective-run="consoleStore.resolveEffectiveRun('product')"
                :run-override="consoleStore.runOverrides.value.product"
                :report-open="showReportPanel && consoleMode === 'agent' && activeAgent === 'product'"
                :active="consoleMode === 'agent' && activeAgent === 'product' && isAgentAvailable('product')"
                @toggle-report="handleToggleReport"
                @update:run-override="consoleStore.setRunOverride('product', $event)"
                @clear-run-override="consoleStore.clearRunOverride('product')"
                @go-settings="openSettings"
                @run-started="handleRunStarted"
              />
            </div>

            <div
              v-show="
                !(consoleStore.consoleError.value && !consoleStore.bootstrap.value) &&
                consoleMode === 'agent' &&
                activeAgent === 'voc' &&
                isAgentAvailable('voc')
              "
              class="ac-pane-slot"
            >
              <VocPane
                :agent="vocAgent"
                :models="consoleStore.models.value"
                :effective-run="consoleStore.resolveEffectiveRun('voc')"
                :run-override="consoleStore.runOverrides.value.voc"
                :report-open="showReportPanel && consoleMode === 'agent' && activeAgent === 'voc'"
                :active="consoleMode === 'agent' && activeAgent === 'voc' && isAgentAvailable('voc')"
                @toggle-report="handleToggleReport"
                @update:run-override="consoleStore.setRunOverride('voc', $event)"
                @clear-run-override="consoleStore.clearRunOverride('voc')"
                @go-settings="openSettings"
                @run-started="handleRunStarted"
              />
            </div>
          </section>

          <div v-if="showReportPanel" ref="reportWrapEl" class="ac-report-slot">
            <section
              v-if="inPackageRun && pkgConsole.currentRun.value?.report"
              class="report-area"
              aria-label="功能包报告面板"
            >
              <header class="rep-head">
                <div class="ctl-grp">
                  <button
                    type="button"
                    class="btn narrow-back-btn"
                    aria-label="返回步骤"
                    @click="closeReportPanel(true)"
                  >
                    ← 步骤
                  </button>
                  <strong class="ac-pkg-rep-title">{{ pkgConsole.currentRun.value.report.title }}</strong>
                </div>
                <div class="ctl-grp">
                  <button
                    type="button"
                    class="btn"
                    :aria-pressed="reportFull ? 'true' : 'false'"
                    :aria-label="reportFull ? '退出占满主区' : '报告占满主区'"
                    @click="reportFull = !reportFull"
                  >
                    {{ reportFull ? '还原分栏' : '占满主区' }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-icon"
                    aria-label="关闭报告面板"
                    title="关闭报告面板"
                    @click="closeReportPanel(true)"
                  >
                    ×
                  </button>
                </div>
              </header>
              <div class="rep-scroll">
                <PackageReportView
                  :report="pkgConsole.currentRun.value.report"
                  :steps="pkgConsole.currentRun.value.steps"
                  :run-state="pkgConsole.currentRun.value.state"
                  :run-gaps="pkgConsole.currentRun.value.gaps"
                  :updated-at="pkgConsole.currentRun.value.updatedAt"
                  @locate-step="handleLocatePackageStep"
                />
              </div>
            </section>

            <template v-else>
              <div v-if="downloadError" class="inline-banner is-err ac-dl-err" role="alert">
                <span>{{ downloadError }}</span>
              </div>
              <ConsoleReportPanel
                :agent-id="activeAgent"
                :research-session="activeResearchSession"
                :voc-session="activeVocSession"
                :tab="reportTab"
                :full="reportFull"
                :one-page-html="onePageHtml"
                :one-page-loading="onePageLoading"
                :one-page-error="onePageError"
                :downloading="downloading"
                @update:tab="handleReportTabChange"
                @toggle-full="reportFull = !reportFull"
                @close="closeReportPanel(true)"
                @download="handleDownload"
                @reload-onepage="loadOnePage(true)"
              />
            </template>
          </div>
        </main>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ac-rail-wrap { display: contents; }
.conv-area:focus:not(:focus-visible) { outline: none; }
.ac-pane-slot { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.ac-report-slot { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.ac-dl-err { margin: 8px 12px 0; flex: none; }
.ac-pkg-rep-title { font-size: var(--yfn-fs-base); color: var(--yfn-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 320px; }
</style>
