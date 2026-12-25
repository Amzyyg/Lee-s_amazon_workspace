<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SessionControl from '../../../components/auth/SessionControl.vue'
import { planWorkbenchReturn, WORKBENCH_PATH } from '../agentWorkspace'
import { useResearchAgent } from '../research/useResearchAgent'
import { useVocAgent } from '../voc/useVocAgent'
import ConsoleLeftRail, { type RailSessionItem } from './ConsoleLeftRail.vue'
import ConsoleReportPanel from './ConsoleReportPanel.vue'
import ConsoleSettingsPane from './ConsoleSettingsPane.vue'
import ResearchPane from './ResearchPane.vue'
import VocPane from './VocPane.vue'
import {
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

function parseAgentParam(raw: unknown): AgentId {
  if (raw === 'product' || raw === 'voc' || raw === 'category') return raw
  return 'category'
}

const route = useRoute()
const router = useRouter()

const consoleStore = useAgentConsole()
const categoryAgent = useResearchAgent('category')
const productAgent = useResearchAgent('product')
const vocAgent = useVocAgent()

const activeAgent = ref<AgentId>(parseAgentParam(route.params.agent))
const inSettings = ref(false)
const settingsTab = ref<'agent' | 'global'>('agent')
const leftCollapsed = ref(typeof window !== 'undefined' && window.innerWidth <= 960)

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

const hasActiveReport = computed(() => {
  if (activeAgent.value === 'voc') return Boolean(activeVocSession.value?.report)
  return Boolean(activeResearchSession.value?.report)
})

const showReportPanel = computed(() => reportOpen.value && hasActiveReport.value)

const convTitle = computed(() => {
  if (inSettings.value) {
    return settingsTab.value === 'global' ? '全局默认设置' : `${activeAgentName.value} · 智能体设置`
  }
  if (activeAgent.value === 'voc') {
    const s = vocAgent.currentSession.value
    if (!s) return 'VOC 分析 · 新分析'
    return s.scope?.sku ? `${s.scope.sku} · ${s.scope.market}` : s.request.input || 'VOC 分析'
  }
  const s = activeResearchSession.value
  return s ? s.title || activeAgentName.value : `${activeAgentName.value} · 新调研`
})

const runningSlotText = computed(() => {
  if (!consoleStore.bootstrap.value) return '未知'
  const r = consoleStore.running.value
  return `${r.active} / ${r.limit} 运行`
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
  if (reportTab.value === 'onepage') void loadOnePage(false)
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

function selectAgent(id: AgentId): void {
  if (activeAgent.value !== id) {
    activeAgent.value = id
    closeReportPanel(false)
    onePageHtml.value = ''
    onePageError.value = ''
    loadedOnePageKey.value = ''
    if (route.params.agent !== id) {
      void router.replace({ name: 'agent-console', params: { agent: id }, query: route.query })
    }
  }
  inSettings.value = false
  ensureAgentListLoaded(id)
  if (typeof window !== 'undefined' && window.innerWidth <= 960) leftCollapsed.value = true
}

function handleNewSession(id: AgentId): void {
  selectAgent(id)
  closeReportPanel(false)
  onePageHtml.value = ''
  onePageError.value = ''
  loadedOnePageKey.value = ''
  if (id === 'category') categoryAgent.resetToNew()
  else if (id === 'product') productAgent.resetToNew()
  else vocAgent.resetToStart()
}

async function handleSelectSession(id: AgentId, sessionId: string): Promise<void> {
  if (activeAgent.value !== id) selectAgent(id)
  else inSettings.value = false
  if (activeSessionId.value !== sessionId) {
    closeReportPanel(false)
    onePageHtml.value = ''
    onePageError.value = ''
    loadedOnePageKey.value = ''
  }
  const summary = sessionsByAgent.value[id].find((s) => s.id === sessionId)
  consoleStore.markSessionSeen(id, sessionId, summary?.updatedAt)
  if (typeof window !== 'undefined' && window.innerWidth <= 960) leftCollapsed.value = true
  if (id === 'category') await categoryAgent.openSession(sessionId)
  else if (id === 'product') await productAgent.openSession(sessionId)
  else await vocAgent.openSession(sessionId)
}

function openSettings(tab: 'agent' | 'global'): void {
  if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
    settingsTriggerEl.value = document.activeElement
  }
  const curId = activeSessionId.value
  if (curId && !inSettings.value) {
    const summary = sessionsByAgent.value[activeAgent.value].find((s) => s.id === curId)
    consoleStore.markSessionSeen(activeAgent.value, curId, summary?.updatedAt)
  }
  settingsTab.value = tab
  inSettings.value = true
  consoleStore.settingsError.value = ''
  consoleStore.settingsConflict.value = false
  void consoleStore.loadConsole()
  if (typeof window !== 'undefined' && window.innerWidth <= 960) {
    closeReportPanel(false)
    leftCollapsed.value = true
  }
}

function closeSettings(): void {
  inSettings.value = false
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
      if (prevState === 'running' && nextState && nextState !== 'running') {
        void consoleStore.loadConsole()
        const watching = !inSettings.value && activeAgent.value === id && activeSessionId.value === sessId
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
  () => route.params.agent,
  (raw) => {
    const next = parseAgentParam(raw)
    if (next !== activeAgent.value) {
      activeAgent.value = next
      inSettings.value = false
      closeReportPanel(false)
      onePageHtml.value = ''
      onePageError.value = ''
      loadedOnePageKey.value = ''
      ensureAgentListLoaded(next)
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

async function initConsole(): Promise<void> {
  const boot = await consoleStore.loadConsole()
  if (!boot) return
  ensureAgentListLoaded(activeAgent.value)
  for (const item of boot.agents) {
    if (item.available && item.id !== activeAgent.value) ensureAgentListLoaded(item.id)
  }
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
          :aria-label="leftCollapsed ? '展开左侧智能体与历史栏' : '收起左侧智能体与历史栏'"
          :aria-expanded="leftCollapsed ? 'false' : 'true'"
          title="收起或展开左栏"
          @click="leftCollapsed = !leftCollapsed"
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

        <span class="topbar-title">Agent 经营台</span>
        <span class="topbar-crumb hide-sm">/ {{ activeAgentName }}</span>

        <span class="slot-pill" aria-label="并发运行状态">
          <span
            class="dot"
            :class="{ 'dot-live': consoleStore.bootstrap.value && consoleStore.running.value.active > 0 }"
            aria-hidden="true"
          ></span>
          <span class="num">{{ runningSlotText }}</span>
        </span>

        <div class="spacer"></div>

        <SessionControl variant="agent" />
      </header>

      <div class="workspace" :class="{ 'is-left-collapsed': leftCollapsed }">
        <div ref="leftRailWrapEl" class="ac-rail-wrap">
          <ConsoleLeftRail
            :agents="consoleStore.agents.value"
            :active-agent="activeAgent"
            :active-session-id="activeSessionId"
            :in-settings="inSettings"
            :collapsed="leftCollapsed"
            :sessions-by-agent="sessionsByAgent"
            :loading-by-agent="loadingByAgent"
            :error-by-agent="errorByAgent"
            :resolve-mark="consoleStore.resolveHistoryMark"
            @select-agent="selectAgent"
            @new-session="handleNewSession"
            @select-session="handleSelectSession"
            @open-global-settings="openSettings('global')"
          />
        </div>

        <main
          class="main-stage"
          :class="{
            'is-report-open': showReportPanel && !reportFull,
            'is-report-full': showReportPanel && reportFull,
          }"
        >
          <section class="conv-area" aria-label="智能体对话与工作区">
            <div class="conv-head">
              <h1 class="conv-head-title">{{ convTitle }}</h1>
              <div class="ctl-grp">
                <button
                  v-if="!inSettings"
                  type="button"
                  class="btn btn-ghost"
                  aria-label="打开当前智能体设置"
                  @click="openSettings('agent')"
                >
                  智能体设置
                </button>
              </div>
            </div>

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

            <div
              v-else-if="consoleStore.bootstrap.value && !activeAvailable"
              class="conv-scroll"
            >
              <div class="conv-stream">
                <div class="inline-banner" role="status">
                  <span>当前智能体（{{ activeAgentName }}）尚未在服务端配置，暂不可用。</span>
                </div>
              </div>
            </div>

            <div
              v-show="
                !(consoleStore.consoleError.value && !consoleStore.bootstrap.value) &&
                !inSettings &&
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
                :report-open="showReportPanel && activeAgent === 'category'"
                :active="!inSettings && activeAgent === 'category' && isAgentAvailable('category')"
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
                !inSettings &&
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
                :report-open="showReportPanel && activeAgent === 'product'"
                :active="!inSettings && activeAgent === 'product' && isAgentAvailable('product')"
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
                !inSettings &&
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
                :report-open="showReportPanel && activeAgent === 'voc'"
                :active="!inSettings && activeAgent === 'voc' && isAgentAvailable('voc')"
                @toggle-report="handleToggleReport"
                @update:run-override="consoleStore.setRunOverride('voc', $event)"
                @clear-run-override="consoleStore.clearRunOverride('voc')"
                @go-settings="openSettings"
                @run-started="handleRunStarted"
              />
            </div>
          </section>

          <div v-if="showReportPanel" ref="reportWrapEl" class="ac-report-slot">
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
          </div>
        </main>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ac-rail-wrap { display: contents; }
.ac-pane-slot { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.ac-report-slot { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.ac-dl-err { margin: 8px 12px 0; flex: none; }
</style>
