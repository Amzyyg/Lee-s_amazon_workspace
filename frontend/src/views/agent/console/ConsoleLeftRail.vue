<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  classifyHistoryGroup,
  HISTORY_GROUP_LABELS,
  HISTORY_GROUP_ORDER,
  parseHistoryTimestamp,
  type HistoryGroupKey,
} from './consoleHistory'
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
  title: string
  modeLabel: string
  state: string
  updatedAt?: number | string | null
}

const props = withDefaults(
  defineProps<{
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
    loadingByAgent: () => ({}),
    errorByAgent: () => ({}),
    packageRuns: () => [],
    packageTitlesById: () => ({}),
    packageRunsLoading: false,
    packageRunsError: '',
  },
)

const emit = defineEmits<{
  (e: 'new-analysis'): void
  (e: 'select-agent', agent: AgentId): void
  (e: 'select-package', packageId: string): void
  (e: 'open-internal-data'): void
  (e: 'select-session', agent: AgentId, sessionId: string): void
  (e: 'select-package-run', runId: string): void
  (e: 'open-packages'): void
  (e: 'open-sources'): void
  (e: 'open-settings'): void
}>()

const AGENT_IDS: readonly AgentId[] = ['category', 'product', 'voc']

const AGENT_LABELS: Record<AgentId, string> = {
  category: '类目市场调研',
  product: '指定产品调研',
  voc: 'VOC 分析',
}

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

const searchQuery = ref('')
const railEl = ref<HTMLElement | null>(null)

watch(
  () => props.collapsed,
  (isCollapsed) => {
    if (!isCollapsed || typeof document === 'undefined') return
    const active = document.activeElement
    if (active instanceof HTMLElement && railEl.value?.contains(active)) {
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
        title: item.title || '未命名记录',
        modeLabel: AGENT_LABELS[agent],
        state: item.state,
        updatedAt: item.updatedAt,
      })
    }
  }
  for (const run of props.packageRuns) {
    if (run.mode !== 'run') continue
    const pkgTitle = props.packageTitlesById[run.packageId] || run.packageId
    merged.push({
      kind: 'package',
      key: `pkg:${run.id}`,
      id: run.id,
      packageId: run.packageId,
      title: run.title || pkgTitle,
      modeLabel: `${pkgTitle} · 第 ${run.version} 版`,
      state: run.state,
      updatedAt: run.updatedAt,
    })
  }
  return merged
})

const historyGroups = computed<Array<{ key: HistoryGroupKey; label: string; items: RailHistoryEntry[] }>>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const filtered = q
    ? allHistoryItems.value.filter((item) => {
        if (item.title.toLowerCase().includes(q)) return true
        return item.kind === 'package' && item.modeLabel.toLowerCase().includes(q)
      })
    : allHistoryItems.value
  const decorated = filtered.map((item, idx) => ({
    item,
    idx,
    ts: parseHistoryTimestamp(item.updatedAt),
  }))
  decorated.sort((a, b) => {
    if (a.ts !== null && b.ts !== null) {
      if (b.ts !== a.ts) return b.ts - a.ts
      return a.idx - b.idx
    }
    if (a.ts !== null) return -1
    if (b.ts !== null) return 1
    return a.idx - b.idx
  })
  const nowMs = Date.now()
  const buckets: Record<HistoryGroupKey, RailHistoryEntry[]> = {
    today: [],
    recent7: [],
    earlier: [],
  }
  for (const entry of decorated) {
    buckets[classifyHistoryGroup(entry.item.updatedAt, nowMs)].push(entry.item)
  }
  const groups: Array<{ key: HistoryGroupKey; label: string; items: RailHistoryEntry[] }> = []
  for (const key of HISTORY_GROUP_ORDER) {
    if (buckets[key].length > 0) {
      groups.push({ key, label: HISTORY_GROUP_LABELS[key], items: buckets[key] })
    }
  }
  return groups
})

const anyLoading = computed(
  () => props.packageRunsLoading || AGENT_IDS.some((id) => Boolean(props.loadingByAgent[id])),
)

const errorMessages = computed(() => {
  const msgs = AGENT_IDS.map((id) => {
    const msg = props.errorByAgent[id]
    return msg ? `${AGENT_LABELS[id]}：${msg}` : ''
  }).filter(Boolean)
  if (props.packageRunsError) msgs.push(`功能包历史：${props.packageRunsError}`)
  return msgs
})

function markClass(mark: HistoryMark): string {
  if (mark.kind === 'waiting') return 'hist-mark--wait'
  if (mark.kind === 'error') return 'hist-mark--err'
  if (mark.kind === 'running') return 'hist-mark--run'
  return 'hist-mark--unread'
}

function dotClass(mark: HistoryMark): string {
  if (mark.kind === 'waiting') return 'dot-wait'
  if (mark.kind === 'error') return 'dot-err'
  if (mark.kind === 'running') return 'dot-live'
  return 'dot-unread'
}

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

function getRowMark(item: RailHistoryEntry): HistoryMark | null {
  if (item.kind === 'package') {
    if (item.state === 'queued') return { kind: 'waiting', text: '排队中' }
    if (item.state === 'running') return { kind: 'running', text: '运行中' }
    if (item.state === 'partial') return { kind: 'waiting', text: '部分完成' }
    if (item.state === 'failed' || item.state === 'interrupted') return { kind: 'error', text: '出错' }
    return null
  }
  if (!item.agent) return null
  return props.resolveMark(
    item.agent,
    item.id,
    item.state,
    isCurrentEntry(item),
    item.updatedAt ?? undefined,
  )
}

function selectHistoryEntry(item: RailHistoryEntry): void {
  if (item.kind === 'package') {
    emit('select-package-run', item.id)
    return
  }
  if (item.agent) emit('select-session', item.agent, item.id)
}
</script>

<template>
  <aside
    ref="railEl"
    class="left-rail"
    :aria-hidden="collapsed ? 'true' : undefined"
    aria-label="导航与历史记录"
  >
    <div class="rail-top">
      <button
        type="button"
        class="rail-new"
        :aria-current="inHome && !inSettings && !inPackages && !inSources && !inInternalData ? 'page' : undefined"
        aria-label="新建分析"
        @click="emit('new-analysis')"
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
          <path d="M8 3v10M3 8h10" />
        </svg>
        <span>新建分析</span>
      </button>

      <div class="rail-search-wrap">
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
          <circle cx="7" cy="7" r="4.5" />
          <path d="M10.5 10.5L14 14" />
        </svg>
        <input
          v-model="searchQuery"
          type="search"
          class="rail-search"
          placeholder="搜索历史记录…"
          aria-label="搜索历史记录"
        />
      </div>
    </div>

    <div class="rail-body">
      <nav class="rail-nav" aria-label="功能板块">
        <div class="rail-sec">
          <div class="rail-sec-hd">选品</div>
          <div class="rail-sec-list">
            <button
              v-for="id in SELECTION_AGENTS"
              :key="id"
              type="button"
              class="rail-sec-btn"
              :aria-current="isAgentNavCurrent(id) ? 'page' : undefined"
              :disabled="!isAgentAvailable(id)"
              @click="emit('select-agent', id)"
            >
              <span class="rail-sec-name">{{ AGENT_LABELS[id] }}</span>
              <span v-if="!isAgentAvailable(id)" class="rail-sec-meta">未配置</span>
            </button>
          </div>
        </div>

        <div class="rail-sec">
          <div class="rail-sec-hd">运营</div>
          <div class="rail-sec-list">
            <button
              type="button"
              class="rail-sec-btn"
              :aria-current="isAgentNavCurrent('voc') ? 'page' : undefined"
              :disabled="!isAgentAvailable('voc')"
              @click="emit('select-agent', 'voc')"
            >
              <span class="rail-sec-name">{{ AGENT_LABELS.voc }}</span>
              <span v-if="!isAgentAvailable('voc')" class="rail-sec-meta">未配置</span>
            </button>

            <button
              v-for="pkg in activePackages"
              :key="pkg.id"
              type="button"
              class="rail-sec-btn"
              :aria-current="isPackageNavCurrent(pkg.id) ? 'page' : undefined"
              @click="emit('select-package', pkg.id)"
            >
              <span class="rail-sec-name">{{ pkg.title }}</span>
              <span class="rail-sec-meta">功能包</span>
            </button>
          </div>
        </div>

        <div class="rail-sec">
          <div class="rail-sec-hd">内部数据</div>
          <div class="rail-sec-list">
            <button
              type="button"
              class="rail-sec-btn"
              :aria-current="inInternalData ? 'page' : undefined"
              @click="emit('open-internal-data')"
            >
              <span class="rail-sec-name">内部数据查询</span>
              <span class="rail-sec-meta">库 / 积加</span>
            </button>
          </div>
        </div>
      </nav>

      <div class="rail-hist" aria-label="历史分析记录">
      <div v-for="(err, idx) in errorMessages" :key="idx" class="rail-err" role="alert">
        {{ err }}
      </div>

      <div v-if="anyLoading && allHistoryItems.length === 0" class="hist-empty">
        正在加载历史记录…
      </div>
      <div v-else-if="allHistoryItems.length === 0" class="hist-empty">
        暂无历史记录
      </div>
      <div v-else-if="historyGroups.length === 0" class="hist-empty">
        没有匹配的历史记录
      </div>

      <template v-else>
        <div v-for="group in historyGroups" :key="group.key" class="hist-group">
          <div class="hist-grp-hd">{{ group.label }}</div>
          <ul class="hist-group-list" :aria-label="`${group.label}历史记录`">
            <li v-for="item in group.items" :key="item.key" class="hist-item">
              <button
                type="button"
                class="hist-btn"
                :aria-current="isCurrentEntry(item) ? 'true' : undefined"
                @click="selectHistoryEntry(item)"
              >
                <span class="hist-row-top">
                  <span class="hist-name">{{ item.title }}</span>
                  <span
                    v-if="getRowMark(item)"
                    class="hist-mark"
                    :class="markClass(getRowMark(item)!)"
                  >
                    <span class="dot" :class="dotClass(getRowMark(item)!)" aria-hidden="true"></span>
                    <span>{{ getRowMark(item)!.text }}</span>
                  </span>
                </span>
                <span class="hist-mode">{{ item.modeLabel }}</span>
              </button>
            </li>
          </ul>
        </div>
      </template>
      </div>
    </div>

    <div class="rail-foot">
      <button
        type="button"
        class="rail-nav-btn"
        :aria-current="inPackages ? 'page' : undefined"
        aria-label="打开功能包管理"
        @click="emit('open-packages')"
      >
        <span class="rail-nav-l">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
            <path d="M8 2L13.5 5v6L8 14l-5.5-3V5L8 2z" />
            <path d="M8 8l5.5-3M8 8L2.5 5M8 8v6" />
          </svg>
          <span>功能包</span>
        </span>
      </button>

      <button
        type="button"
        class="rail-nav-btn"
        :aria-current="inSources ? 'page' : undefined"
        aria-label="查看数据来源"
        @click="emit('open-sources')"
      >
        <span class="rail-nav-l">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
            <ellipse cx="8" cy="4" rx="5" ry="2" />
            <path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4" />
            <path d="M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" />
          </svg>
          <span>数据来源</span>
        </span>
      </button>

      <button
        type="button"
        class="rail-nav-btn"
        :aria-current="inSettings ? 'page' : undefined"
        aria-label="打开设置"
        @click="emit('open-settings')"
      >
        <span class="rail-nav-l">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
            <circle cx="8" cy="8" r="2.2" />
            <path d="M8 1.8v1.5M8 12.7v1.5M1.8 8h1.5M12.7 8h1.5M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1" />
          </svg>
          <span>设置</span>
        </span>
      </button>
    </div>
  </aside>
</template>
