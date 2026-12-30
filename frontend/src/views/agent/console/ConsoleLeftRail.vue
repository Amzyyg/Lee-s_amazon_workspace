<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import './consoleChat.css'
import {
  classifyHistoryGroup,
  filterHistoryByQuery,
  formatHistoryUpdatedAt,
  HISTORY_GROUP_LABELS,
  HISTORY_GROUP_ORDER,
  sortHistoryByUpdatedAt,
  type HistoryGroupKey,
} from './consoleHistory'
import {
  CONSOLE_SPACES,
  filterHistoryBySpace,
  mapSessionRailStatus,
  RESERVED_SPACE_BADGE,
  RESERVED_SPACE_LABEL,
  spaceForAgent,
  spaceForPackage,
  type ConsoleSpaceId,
  type RailStatusDisplay,
} from './consoleSpaces'
import type { JijiaState } from './internalData'
import type { PackageRecord, PackageRunSummary } from './packageTypes'
import type { AgentId, ConsoleAgentItem, HistoryMark } from './useAgentConsole'

export interface RailSessionItem {
  id: string
  title: string
  state: string
  updatedAt?: number | string
}

interface RailHistoryEntry {
  kind: 'agent' | 'package'
  key: string
  id: string
  agent?: AgentId
  packageId?: string
  space: ConsoleSpaceId
  title: string
  modeLabel: string
  state: string
  updatedAt?: number | string | null
}

const props = withDefaults(
  defineProps<{
    activeSpace: ConsoleSpaceId
    agents: readonly ConsoleAgentItem[]
    activeAgent: AgentId
    activeSessionId: string | null
    inHome: boolean
    inSettings: boolean
    inPackages?: boolean
    inSources?: boolean
    inPackageRun?: boolean
    inInternalData?: boolean
    activePackageRunId?: string | null
    selectedPackageId?: string | null
    activePackages?: readonly PackageRecord[]
    packagesById?: Readonly<Record<string, PackageRecord | undefined>>
    jijiaState?: JijiaState | null
    collapsed: boolean
    sessionsByAgent: Record<AgentId, readonly RailSessionItem[]>
    loadingByAgent?: Partial<Record<AgentId, boolean>>
    errorByAgent?: Partial<Record<AgentId, string>>
    packageRuns?: readonly PackageRunSummary[]
    packageTitlesById?: Record<string, string>
    packageRunsLoading?: boolean
    packageRunsError?: string
    resolveMark: (
      agent: AgentId,
      sessionId: string,
      state: string,
      isCurrent: boolean,
      updatedAt?: number | string,
    ) => HistoryMark | null
  }>(),
  {
    inPackages: false,
    inSources: false,
    inPackageRun: false,
    inInternalData: false,
    activePackageRunId: null,
    selectedPackageId: null,
    activePackages: () => [],
    packagesById: () => ({}),
    jijiaState: null,
    loadingByAgent: () => ({}),
    errorByAgent: () => ({}),
    packageRuns: () => [],
    packageTitlesById: () => ({}),
    packageRunsLoading: false,
    packageRunsError: '',
  },
)

const emit = defineEmits<{
  (e: 'select-space', space: ConsoleSpaceId): void
  (e: 'new-analysis'): void
  (e: 'select-agent', agent: AgentId): void
  (e: 'select-package', packageId: string): void
  (e: 'open-internal-data'): void
  (e: 'select-session', agent: AgentId, sessionId: string): void
  (e: 'select-package-run', runId: string): void
  (e: 'retry-history'): void
  (e: 'open-packages'): void
  (e: 'open-sources'): void
  (e: 'open-settings'): void
}>()

const AGENT_IDS: readonly AgentId[] = ['category', 'product', 'voc']

const AGENT_LABELS: Record<AgentId, string> = {
  category: '① 类目市场调研',
  product: '② 指定产品调研',
  voc: '单 ASIN VOC',
}

const AGENT_MODE_LABELS: Record<AgentId, string> = {
  category: '类目市场调研',
  product: '指定产品调研',
  voc: '单 ASIN VOC',
}

const SPACE_SHORT_LABELS: Record<ConsoleSpaceId, string> = {
  selection: '产品开发·选品',
  ops: '运营空间',
}

const SPACE_DISPLAY_ORDER: readonly ConsoleSpaceId[] = ['selection', 'ops']

const orderedSpaces = computed(() =>
  SPACE_DISPLAY_ORDER.map((id) => CONSOLE_SPACES.find((sp) => sp.id === id)).filter(
    (sp): sp is (typeof CONSOLE_SPACES)[number] => Boolean(sp),
  ),
)

const SELECTION_AGENTS: readonly AgentId[] = ['category', 'product']

const availabilityMap = computed<Record<AgentId, boolean>>(() => {
  const map: Record<AgentId, boolean> = { category: false, product: false, voc: false }
  for (const item of props.agents) map[item.id] = item.available
  return map
})

function isAgentAvailable(id: AgentId): boolean {
  return availabilityMap.value[id]
}

const inAgentPane = computed(
  () =>
    !props.inHome &&
    !props.inSettings &&
    !props.inPackages &&
    !props.inSources &&
    !props.inPackageRun &&
    !props.inInternalData,
)

function isAgentNavCurrent(id: AgentId): boolean {
  return inAgentPane.value && props.activeAgent === id
}

function isPackageNavCurrent(packageId: string): boolean {
  return props.inPackageRun && props.selectedPackageId === packageId && !props.activePackageRunId
}

const spacePackages = computed(() =>
  props.activePackages.filter((pkg) => spaceForPackage(pkg) === props.activeSpace),
)

const spaceAgents = computed<readonly AgentId[]>(() =>
  props.activeSpace === 'selection' ? SELECTION_AGENTS : ['voc'],
)

const railEl = ref<HTMLElement | null>(null)
const searchModalOpen = ref(false)
const modalQuery = ref('')
const modalInputEl = ref<HTMLInputElement | null>(null)
const searchTriggerEl = ref<HTMLButtonElement | null>(null)
let lastFocusedBeforeModal: HTMLElement | null = null

const canTeleportToBody = computed(
  () =>
    typeof document !== 'undefined' &&
    Boolean(document.body && typeof document.body.appendChild === 'function'),
)

const isMacPlatform = computed(() => {
  if (typeof navigator === 'undefined') return false
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '')
})

const shortcutHint = computed(() => (isMacPlatform.value ? '⌘K' : 'Ctrl+K'))

function isFocusableElement(el: unknown): el is HTMLElement {
  return typeof el === 'object' && el !== null && typeof (el as HTMLElement).focus === 'function'
}

watch(
  () => props.collapsed,
  (isCollapsed) => {
    if (!isCollapsed || typeof document === 'undefined') return
    const active = document.activeElement
    if (isFocusableElement(active) && railEl.value?.contains(active)) {
      active.blur()
    }
  },
  { flush: 'sync' },
)

const allHistoryItems = computed<RailHistoryEntry[]>(() => {
  const merged: RailHistoryEntry[] = []
  for (const agent of AGENT_IDS) {
    for (const item of props.sessionsByAgent[agent] ?? []) {
      merged.push({
        kind: 'agent',
        key: `${agent}:${item.id}`,
        id: item.id,
        agent,
        space: spaceForAgent(agent),
        title: item.title || '未命名记录',
        modeLabel: AGENT_MODE_LABELS[agent],
        state: item.state,
        updatedAt: item.updatedAt,
      })
    }
  }
  for (const run of props.packageRuns) {
    if (run.mode !== 'run') continue
    const pkgTitle = props.packageTitlesById[run.packageId] || run.packageId
    const pkgRec = props.packagesById[run.packageId]
    merged.push({
      kind: 'package',
      key: `pkg:${run.id}`,
      id: run.id,
      packageId: run.packageId,
      space: spaceForPackage(pkgRec),
      title: run.title || pkgTitle,
      modeLabel: `${pkgTitle} · 第 ${run.version} 版`,
      state: run.state,
      updatedAt: run.updatedAt,
    })
  }
  return merged
})

const spaceHistoryItems = computed<RailHistoryEntry[]>(() =>
  filterHistoryBySpace(allHistoryItems.value, props.activeSpace, props.packagesById),
)

const historyGroups = computed<Array<{ key: HistoryGroupKey; label: string; items: RailHistoryEntry[] }>>(() => {
  const sorted = sortHistoryByUpdatedAt(spaceHistoryItems.value)
  const nowMs = Date.now()
  const buckets: Record<HistoryGroupKey, RailHistoryEntry[]> = {
    today: [],
    recent7: [],
    earlier: [],
  }
  for (const item of sorted) {
    buckets[classifyHistoryGroup(item.updatedAt, nowMs)].push(item)
  }
  const groups: Array<{ key: HistoryGroupKey; label: string; items: RailHistoryEntry[] }> = []
  for (const key of HISTORY_GROUP_ORDER) {
    if (buckets[key].length > 0) {
      groups.push({ key, label: HISTORY_GROUP_LABELS[key], items: buckets[key] })
    }
  }
  return groups
})

const modalResults = computed<RailHistoryEntry[]>(() => {
  const filtered = filterHistoryByQuery(allHistoryItems.value, modalQuery.value)
  return sortHistoryByUpdatedAt(filtered)
})

const anyLoading = computed(() => {
  const pkgLoad = props.activeSpace === 'ops' && props.packageRunsLoading
  return pkgLoad || spaceAgents.value.some((id) => Boolean(props.loadingByAgent[id]))
})

const errorMessages = computed(() => {
  const msgs = spaceAgents.value
    .map((id) => {
      const msg = props.errorByAgent[id]
      return msg ? `${AGENT_MODE_LABELS[id]}：${msg}` : ''
    })
    .filter(Boolean)
  if (props.activeSpace === 'ops' && props.packageRunsError) {
    msgs.push(`功能包历史：${props.packageRunsError}`)
  }
  return msgs
})

function isCurrentEntry(item: RailHistoryEntry): boolean {
  if (props.inSettings || props.inHome || props.inPackages || props.inSources || props.inInternalData) {
    return false
  }
  if (item.kind === 'package') {
    return props.inPackageRun && props.activePackageRunId === item.id
  }
  return (
    !props.inPackageRun &&
    item.agent !== undefined &&
    props.activeAgent === item.agent &&
    props.activeSessionId === item.id
  )
}

function getRowStatus(item: RailHistoryEntry): RailStatusDisplay {
  const current = isCurrentEntry(item)
  let unread = false
  if (item.kind === 'agent' && item.agent) {
    const mark = props.resolveMark(
      item.agent,
      item.id,
      item.state,
      current,
      item.updatedAt ?? undefined,
    )
    unread = mark?.kind === 'unread'
  }
  return mapSessionRailStatus({
    kind: item.kind,
    agent: item.agent,
    state: item.state,
    unread,
  })
}

function formatTimeText(updatedAt?: number | string | null): string {
  return formatHistoryUpdatedAt(updatedAt)
}

function selectHistoryEntry(item: RailHistoryEntry): void {
  if (item.kind === 'package') {
    emit('select-package-run', item.id)
    return
  }
  if (item.agent) emit('select-session', item.agent, item.id)
}

function openSearchModal(): void {
  if (typeof document !== 'undefined' && isFocusableElement(document.activeElement)) {
    lastFocusedBeforeModal = document.activeElement
  } else {
    lastFocusedBeforeModal = null
  }
  modalQuery.value = ''
  searchModalOpen.value = true
  void nextTick(() => {
    modalInputEl.value?.focus()
  })
}

function closeSearchModal(restoreFocus = true): void {
  if (!searchModalOpen.value) return
  searchModalOpen.value = false
  if (!restoreFocus) {
    lastFocusedBeforeModal = null
    return
  }
  const target = lastFocusedBeforeModal
  lastFocusedBeforeModal = null
  void nextTick(() => {
    if (
      target &&
      target.isConnected &&
      !(props.collapsed && railEl.value?.contains(target))
    ) {
      target.focus()
      return
    }
    if (!props.collapsed && searchTriggerEl.value?.isConnected) {
      searchTriggerEl.value.focus()
    }
  })
}

function selectFromModal(item: RailHistoryEntry): void {
  closeSearchModal(false)
  selectHistoryEntry(item)
}

function onGlobalKeydown(e: KeyboardEvent): void {
  if (e.isComposing || e.keyCode === 229) return
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    e.stopPropagation()
    if (searchModalOpen.value) {
      closeSearchModal(true)
    } else {
      openSearchModal()
    }
    return
  }
  if (e.key === 'Escape' && searchModalOpen.value) {
    e.preventDefault()
    e.stopPropagation()
    e.stopImmediatePropagation()
    closeSearchModal(true)
  }
}

onMounted(() => {
  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', onGlobalKeydown, true)
  }
})

onBeforeUnmount(() => {
  if (typeof document !== 'undefined') {
    document.removeEventListener('keydown', onGlobalKeydown, true)
  }
})
</script>

<template>
  <aside
    ref="railEl"
    class="left-rail crail"
    :class="{ 'is-collapsed': collapsed }"
    data-console-chat
    :aria-hidden="collapsed ? 'true' : undefined"
    aria-label="岗位空间与历史记录"
  >
    <div class="crail-in">
    <!-- 岗位空间：三段标签直接切换 -->
    <div class="crail-space-wrap" role="region" aria-label="岗位空间切换">
      <div class="crail-space-tabs" role="group" aria-label="选择岗位空间">
        <button
          v-for="sp in orderedSpaces"
          :key="sp.id"
          type="button"
          class="crail-space-tab"
          :class="{ 'is-active': activeSpace === sp.id }"
          :aria-pressed="activeSpace === sp.id ? 'true' : 'false'"
          :title="sp.label"
          @click="emit('select-space', sp.id)"
        >
          <span v-if="activeSpace === sp.id" class="crail-space-dot" aria-hidden="true"></span>
          <span class="cchat-truncate">{{ SPACE_SHORT_LABELS[sp.id] }}</span>
        </button>

        <button
          type="button"
          class="crail-space-tab is-disabled"
          disabled
          aria-disabled="true"
          :title="`${RESERVED_SPACE_LABEL}（${RESERVED_SPACE_BADGE}，暂未开放）`"
        >
          <span class="cchat-truncate">综合·二期</span>
        </button>
      </div>
    </div>

    <div class="crail-top">
      <button
        type="button"
        class="crail-nav-act crail-new"
        :class="{ 'is-on': inHome && !inSettings && !inPackages && !inSources && !inInternalData }"
        :aria-current="inHome && !inSettings && !inPackages && !inSources && !inInternalData ? 'page' : undefined"
        aria-label="新建分析"
        @click="emit('new-analysis')"
      >
        <svg class="crail-ic" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" />
          <path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z" />
        </svg>
        <span>新建分析</span>
      </button>

      <button
        ref="searchTriggerEl"
        type="button"
        class="crail-nav-act"
        aria-label="打开全空间搜索历史记录"
        @click="openSearchModal"
      >
        <svg class="crail-ic" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <span>搜索历史记录</span>
        <span class="crail-kbd cchat-mono">{{ shortcutHint }}</span>
      </button>
    </div>

    <div class="rail-body">
      <nav class="crail-nav" aria-label="本空间专项直达">
        <!-- 运营空间专项 -->
        <div v-if="activeSpace === 'ops'" class="crail-sec">
          <div class="crail-grp-hd">运营专项直达</div>
          <div class="crail-sec-list">
            <button
              type="button"
              class="crail-sec-btn"
              :class="{ 'is-on': isAgentNavCurrent('voc') }"
              :aria-current="isAgentNavCurrent('voc') ? 'page' : undefined"
              :disabled="!isAgentAvailable('voc')"
              @click="emit('select-agent', 'voc')"
            >
              <span class="cchat-truncate">{{ AGENT_LABELS.voc }}</span>
              <span v-if="!isAgentAvailable('voc')" class="crail-sec-meta">未配置</span>
              <span v-else class="crail-sec-meta">自家库</span>
            </button>

            <button
              type="button"
              class="crail-sec-btn"
              :class="{ 'is-on': inInternalData }"
              :aria-current="inInternalData ? 'page' : undefined"
              @click="emit('open-internal-data')"
            >
              <span class="cchat-truncate">内部数据查询</span>
              <span class="crail-sec-meta">
                {{ jijiaState === 'unconfigured' ? '库 · 积加未接入' : '库 + 积加' }}
              </span>
            </button>

            <button
              v-for="pkg in spacePackages"
              :key="pkg.id"
              type="button"
              class="crail-sec-btn"
              :class="{ 'is-on': isPackageNavCurrent(pkg.id) }"
              :aria-current="isPackageNavCurrent(pkg.id) ? 'page' : undefined"
              @click="emit('select-package', pkg.id)"
            >
              <span class="cchat-truncate">{{ pkg.title }}</span>
              <span class="crail-sec-meta">功能包</span>
            </button>
          </div>
        </div>

        <!-- 选品空间专项 -->
        <div v-else class="crail-sec">
          <div class="crail-grp-hd">选品专项直达</div>
          <div class="crail-sec-list">
            <button
              v-for="id in SELECTION_AGENTS"
              :key="id"
              type="button"
              class="crail-sec-btn"
              :class="{ 'is-on': isAgentNavCurrent(id) }"
              :aria-current="isAgentNavCurrent(id) ? 'page' : undefined"
              :disabled="!isAgentAvailable(id)"
              @click="emit('select-agent', id)"
            >
              <span class="cchat-truncate">{{ AGENT_LABELS[id] }}</span>
              <span v-if="!isAgentAvailable(id)" class="crail-sec-meta">未配置</span>
            </button>

            <button
              v-for="pkg in spacePackages"
              :key="pkg.id"
              type="button"
              class="crail-sec-btn"
              :class="{ 'is-on': isPackageNavCurrent(pkg.id) }"
              :aria-current="isPackageNavCurrent(pkg.id) ? 'page' : undefined"
              @click="emit('select-package', pkg.id)"
            >
              <span class="cchat-truncate">{{ pkg.title }}</span>
              <span class="crail-sec-meta">功能包</span>
            </button>
          </div>
        </div>
      </nav>

      <div class="crail-hist" aria-label="本空间会话记录">
        <div class="crail-grp-hd">
          <span>{{ activeSpace === 'ops' ? '运营会话' : '选品会话' }}</span>
        </div>

        <div v-if="errorMessages.length > 0" class="crail-err-box" role="alert">
          <div v-for="(err, idx) in errorMessages" :key="idx" class="crail-err">{{ err }}</div>
          <button
            type="button"
            class="cchat-btn cchat-btn-ghost crail-retry"
            :disabled="anyLoading"
            @click="emit('retry-history')"
          >
            {{ anyLoading ? '重试中…' : '重试加载' }}
          </button>
        </div>

        <div v-if="anyLoading && spaceHistoryItems.length === 0" class="crail-empty">
          正在加载历史记录…
        </div>
        <div v-else-if="spaceHistoryItems.length === 0" class="crail-empty">
          本空间暂无历史记录
        </div>
        <div v-else-if="historyGroups.length === 0" class="crail-empty">
          没有匹配的历史记录
        </div>

        <template v-else>
          <div v-for="group in historyGroups" :key="group.key" class="crail-group">
            <div class="crail-grp-hd">{{ group.label }}</div>
            <ul class="crail-group-list" :aria-label="`${group.label}历史记录`">
              <li v-for="item in group.items" :key="item.key" class="crail-hist-item">
                <button
                  type="button"
                  class="crail-sess"
                  :class="{ 'is-on': isCurrentEntry(item) }"
                  :aria-current="isCurrentEntry(item) ? 'true' : undefined"
                  @click="selectHistoryEntry(item)"
                >
                  <span class="crail-sess-body">
                    <span class="crail-sess-top">
                      <span class="crail-sess-title cchat-truncate">{{ item.title }}</span>
                      <span class="crail-sess-st" aria-hidden="true">
                        <span
                          class="crail-dot"
                          :class="`is-${getRowStatus(item).tone}`"
                        ></span>
                      </span>
                    </span>
                    <span class="crail-sess-meta">
                      <span class="cchat-truncate">{{ item.modeLabel }}</span>
                      <span aria-hidden="true">·</span>
                      <span class="crail-sess-status" :class="`is-${getRowStatus(item).tone}`">
                        {{ getRowStatus(item).text }}
                      </span>
                      <span class="crail-sess-time">{{ formatTimeText(item.updatedAt) }}</span>
                    </span>
                  </span>
                </button>
              </li>
            </ul>
          </div>
        </template>
      </div>
    </div>

    <div class="crail-foot">
      <button
        type="button"
        class="crail-nav-act"
        :class="{ 'is-on': inPackages }"
        :aria-current="inPackages ? 'page' : undefined"
        aria-label="打开功能包管理"
        @click="emit('open-packages')"
      >
        <svg class="crail-ic" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z" />
          <path d="M4 7.5 12 12l8-4.5M12 12v9" />
        </svg>
        <span>功能包</span>
      </button>

      <button
        type="button"
        class="crail-nav-act"
        :class="{ 'is-on': inSources }"
        :aria-current="inSources ? 'page' : undefined"
        aria-label="查看数据来源"
        @click="emit('open-sources')"
      >
        <svg class="crail-ic" viewBox="0 0 24 24" aria-hidden="true">
          <ellipse cx="12" cy="5.5" rx="7.5" ry="2.5" />
          <path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5" />
        </svg>
        <span>数据来源</span>
      </button>

      <button
        type="button"
        class="crail-nav-act"
        :class="{ 'is-on': inSettings }"
        :aria-current="inSettings ? 'page' : undefined"
        aria-label="打开设置"
        @click="emit('open-settings')"
      >
        <svg class="crail-ic" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" />
          <circle cx="12" cy="12" r="6.5" />
        </svg>
        <span>设置</span>
      </button>
    </div>
    </div>

    <Teleport to="body" :disabled="!canTeleportToBody">
      <div
        v-if="searchModalOpen"
        class="crail-modal-root"
        data-console-chat
      >
        <div class="crail-scrim" aria-hidden="true" @click="closeSearchModal(true)"></div>
        <div
          class="crail-modal"
          role="dialog"
          aria-modal="true"
          aria-label="搜索历史记录（两个空间）"
        >
          <div class="crail-modal-in">
            <svg class="crail-ic" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              ref="modalInputEl"
              v-model="modalQuery"
              type="search"
              class="crail-modal-input"
              placeholder="搜索历史记录（两个空间）"
              aria-label="搜索全部空间历史记录"
            />
            <button
              type="button"
              class="crail-modal-esc cchat-mono"
              aria-label="关闭搜索弹层"
              @click="closeSearchModal(true)"
            >
              Esc
            </button>
          </div>
          <div class="crail-modal-list">
            <div v-if="modalResults.length === 0" class="crail-modal-empty">
              没有匹配的记录
            </div>
            <button
              v-for="item in modalResults"
              v-else
              :key="item.key"
              type="button"
              class="crail-sess crail-modal-row"
              @click="selectFromModal(item)"
            >
              <span class="crail-sess-body">
                <span class="crail-sess-top">
                  <span class="crail-sess-title cchat-truncate">{{ item.title }}</span>
                  <span class="crail-sess-st" aria-hidden="true">
                    <span class="crail-dot" :class="`is-${getRowStatus(item).tone}`"></span>
                  </span>
                </span>
                <span class="crail-sess-meta">
                  <span>{{ SPACE_SHORT_LABELS[item.space] }}</span>
                  <span aria-hidden="true">·</span>
                  <span class="cchat-truncate">{{ item.modeLabel }}</span>
                  <span aria-hidden="true">·</span>
                  <span class="crail-sess-status" :class="`is-${getRowStatus(item).tone}`">
                    {{ getRowStatus(item).text }}
                  </span>
                  <span class="crail-sess-time">{{ formatTimeText(item.updatedAt) }}</span>
                </span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </aside>
</template>

<style scoped>
.left-rail.crail[data-console-chat] {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding: 0;
  background: var(--chat-win);
  border-right: 1px solid var(--chat-line);
  color: var(--chat-ink);
  box-sizing: border-box;
  overflow: hidden;
}

.left-rail.crail[data-console-chat].is-collapsed {
  width: 0;
  padding: 0;
  border-right-width: 0;
  box-shadow: none;
}

.crail-in {
  width: var(--ac-sidebar-w, 268px);
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 8px 10px 0;
  box-sizing: border-box;
}

.crail-ic {
  width: 15px;
  height: 15px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  color: var(--chat-ink2);
}

/* 三段岗位标签 */
.crail-space-wrap {
  flex: none;
  margin-bottom: 8px;
}

.crail-space-tabs {
  display: grid;
  grid-template-columns: 1.28fr 0.88fr 0.84fr;
  gap: 2px;
  padding: 3px;
  border-radius: 10px;
  background: var(--chat-sel);
}

.crail-space-tab {
  height: 30px;
  padding: 0 5px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--chat-ink2);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.13s ease, color 0.13s ease, box-shadow 0.13s ease;
}

.crail-space-tab:hover:not(:disabled) {
  color: var(--chat-ink);
}

.crail-space-tab.is-active {
  background: var(--chat-tab);
  color: var(--chat-ink);
  font-weight: 600;
  box-shadow: 0 0 0 1px var(--chat-line), var(--chat-shadow-panel);
}

.crail-space-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--chat-accent);
  flex: none;
}

.crail-space-tab:disabled,
.crail-space-tab.is-disabled {
  color: var(--chat-muted);
  opacity: 0.65;
  cursor: not-allowed;
}

/* 顶部动作 */
.crail-top {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 4px;
}

.crail-nav-act {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 30px;
  width: 100%;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--chat-ink);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease;
}

.crail-nav-act:hover {
  background: var(--chat-hover);
}

.crail-nav-act.is-on {
  background: var(--chat-sel);
  font-weight: 500;
}

.crail-kbd {
  margin-left: auto;
  font-size: 12px;
  color: var(--chat-muted);
}

/* 滚动主区（保留 rail-body 类名并用高优先级覆盖旧 console.css 的 min-width） */
.crail .rail-body {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  display: block;
  overflow-y: auto;
  overflow-x: hidden;
  margin: 0 -10px;
  padding: 0 4px 8px 10px;
  scrollbar-gutter: stable;
}

.crail-grp-hd {
  font-size: 12px;
  color: var(--chat-head);
  padding: 9px 10px 4px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.crail-sec-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.crail-sec-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 30px;
  width: 100%;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--chat-ink);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease;
}

.crail-sec-btn:hover:not(:disabled) {
  background: var(--chat-hover);
}

.crail-sec-btn.is-on {
  background: var(--chat-sel);
  font-weight: 500;
}

.crail-sec-btn:disabled {
  color: var(--chat-muted);
  opacity: 0.6;
  cursor: not-allowed;
}

.crail-sec-meta {
  flex: none;
  font-size: 12px;
  color: var(--chat-muted);
}

/* 历史会话两行 */
.crail-group-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.crail-sess {
  display: flex;
  align-items: flex-start;
  width: 100%;
  padding: 5px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--chat-ink);
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease;
}

.crail-sess:hover {
  background: var(--chat-hover);
}

.crail-sess.is-on {
  background: var(--chat-sel);
}

.crail-sess-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.crail-sess-top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.crail-sess-title {
  flex: 1;
  font-size: 13px;
  line-height: 20px;
  color: var(--chat-ink);
}

.crail-sess-st {
  width: 14px;
  height: 20px;
  display: grid;
  place-items: center;
  flex: none;
}

.crail-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--chat-muted);
  display: inline-block;
}

.crail-dot.is-running {
  background: var(--chat-accent);
}

.crail-dot.is-warn {
  background: var(--chat-alert);
  box-shadow: 0 0 0 3px var(--chat-halo);
}

.crail-dot.is-ok {
  background: var(--chat-ok);
}

.crail-dot.is-err {
  background: var(--chat-deny);
}

.crail-sess-meta {
  font-size: 12px;
  line-height: 17px;
  color: var(--chat-muted);
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.crail-sess-meta > span {
  flex: none;
}

.crail-sess-meta > .cchat-truncate {
  flex: 0 1 auto;
}

.crail-sess-status.is-running {
  color: var(--chat-accent);
}

.crail-sess-status.is-warn {
  color: var(--chat-need);
}

.crail-sess-status.is-ok {
  color: var(--chat-ok);
}

.crail-sess-status.is-err {
  color: var(--chat-deny);
}

.crail-sess-time {
  margin-left: auto;
  color: var(--chat-muted);
}

.crail-empty {
  padding: 10px;
  font-size: 12px;
  color: var(--chat-muted);
}

.crail-err-box {
  margin: 4px 6px 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--chat-red-bg);
  color: var(--chat-deny);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.crail-retry {
  align-self: flex-start;
  height: 28px;
  font-size: 12px;
}

/* 底部入口 */
.crail-foot {
  flex: none;
  padding: 6px 0 8px;
  border-top: 1px solid var(--chat-line);
  display: flex;
  flex-direction: column;
  gap: 1px;
}

/* 搜索弹层（Teleport 到 body，自带 data-console-chat） */
.crail-scrim {
  position: fixed;
  inset: 0;
  background: var(--yfn-scrim);
  z-index: 1200;
}

.crail-modal {
  position: fixed;
  left: 50%;
  top: 14vh;
  transform: translateX(-50%);
  width: min(560px, calc(100vw - 24px));
  z-index: 1210;
  border: 1px solid var(--chat-line2);
  background: var(--chat-card);
  color: var(--chat-ink);
  border-radius: 16px;
  box-shadow: var(--chat-shadow-modal);
  overflow: hidden;
}

.crail-modal-in {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 14px;
  height: 50px;
  border-bottom: 1px solid var(--chat-line);
}

.crail-modal-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--chat-ink);
  font-size: 14px;
}

.crail-modal-input::placeholder {
  color: var(--chat-ph);
}

.crail-modal-esc {
  border: 1px solid var(--chat-line2);
  background: var(--chat-sel);
  color: var(--chat-muted);
  border-radius: 6px;
  padding: 2px 7px;
  font-size: 12px;
  cursor: pointer;
}

.crail-modal-list {
  max-height: 50vh;
  overflow-y: auto;
  padding: 4px;
}

.crail-modal-empty {
  padding: 24px 12px;
  text-align: center;
  font-size: 13px;
  color: var(--chat-muted);
}

@media (max-width: 760px) {
  .crail-space-tab,
  .crail-nav-act,
  .crail-sec-btn {
    min-height: 36px;
    height: auto;
  }

  .crail-sess {
    min-height: 44px;
  }
}
</style>
