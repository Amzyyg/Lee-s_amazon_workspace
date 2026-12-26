<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  classifyHistoryGroup,
  HISTORY_GROUP_LABELS,
  HISTORY_GROUP_ORDER,
  parseHistoryTimestamp,
  type HistoryGroupKey,
} from './consoleHistory'
import {
  CONSOLE_SPACES,
  filterHistoryBySpace,
  mapSessionRailStatus,
  RESERVED_SPACE_BADGE,
  RESERVED_SPACE_LABEL,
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
        modeLabel: AGENT_MODE_LABELS[agent],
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

const spaceHistoryItems = computed<RailHistoryEntry[]>(() =>
  filterHistoryBySpace(allHistoryItems.value, props.activeSpace, props.packagesById),
)

const historyGroups = computed<Array<{ key: HistoryGroupKey; label: string; items: RailHistoryEntry[] }>>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const filtered = q
    ? spaceHistoryItems.value.filter((item) => {
        if (item.title.toLowerCase().includes(q)) return true
        return item.modeLabel.toLowerCase().includes(q)
      })
    : spaceHistoryItems.value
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
    aria-label="岗位空间与历史记录"
  >
    <!-- 岗位空间切换 -->
    <div class="ac-space-block" role="region" aria-label="岗位空间切换">
      <div class="ac-space-hd">
        <span>岗位空间</span>
        <span>{{ CONSOLE_SPACES.length }} 已启用</span>
      </div>
      <div class="ac-space-list" role="group" aria-label="选择岗位空间">
        <button
          v-for="sp in CONSOLE_SPACES"
          :key="sp.id"
          type="button"
          class="ac-space-btn"
          :class="{ 'is-active': activeSpace === sp.id }"
          :aria-pressed="activeSpace === sp.id ? 'true' : 'false'"
          @click="emit('select-space', sp.id)"
        >
          <span class="ac-space-btn-l">
            <span class="ac-space-ic" aria-hidden="true">{{ sp.icon }}</span>
            <span class="ac-space-name">{{ sp.label }}</span>
          </span>
          <span class="ac-space-tag">{{ sp.badge }}</span>
        </button>

        <button
          type="button"
          class="ac-space-btn is-disabled"
          disabled
          aria-disabled="true"
          title="二期预留，暂未开放"
        >
          <span class="ac-space-btn-l">
            <span class="ac-space-ic" aria-hidden="true">综</span>
            <span class="ac-space-name">{{ RESERVED_SPACE_LABEL }}</span>
          </span>
          <span class="ac-space-reserved">{{ RESERVED_SPACE_BADGE }}</span>
        </button>
      </div>
    </div>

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
      <nav class="rail-nav" aria-label="本空间专项直达">
        <!-- 运营空间专项 -->
        <div v-if="activeSpace === 'ops'" class="rail-sec">
          <div class="rail-sec-hd">运营专项直达</div>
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
              <span v-else class="rail-sec-meta">自家库</span>
            </button>

            <button
              type="button"
              class="rail-sec-btn"
              :aria-current="inInternalData ? 'page' : undefined"
              @click="emit('open-internal-data')"
            >
              <span class="rail-sec-name">内部数据查询</span>
              <span class="rail-sec-meta">
                {{ jijiaState === 'unconfigured' ? '库 · 积加未接入' : '库 + 积加' }}
              </span>
            </button>

            <button
              v-for="pkg in spacePackages"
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

        <!-- 选品空间专项 -->
        <div v-else class="rail-sec">
          <div class="rail-sec-hd">选品专项直达</div>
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

            <button
              v-for="pkg in spacePackages"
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
      </nav>

      <div class="rail-hist" aria-label="本空间会话记录">
        <div class="rail-sec-hd rail-hist-hd">
          <span>{{ activeSpace === 'ops' ? '运营会话' : '选品会话' }}</span>
        </div>

        <div v-if="errorMessages.length > 0" class="rail-err-box" role="alert">
          <div v-for="(err, idx) in errorMessages" :key="idx" class="rail-err">{{ err }}</div>
          <button
            type="button"
            class="btn btn-sm"
            :disabled="anyLoading"
            @click="emit('retry-history')"
          >
            {{ anyLoading ? '重试中…' : '重试加载' }}
          </button>
        </div>

        <div v-if="anyLoading && spaceHistoryItems.length === 0" class="hist-empty">
          正在加载历史记录…
        </div>
        <div v-else-if="spaceHistoryItems.length === 0" class="hist-empty">
          本空间暂无历史记录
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
                    <span class="dot" :class="getRowStatus(item).dotClass" aria-hidden="true"></span>
                    <span class="hist-name">{{ item.title }}</span>
                    <span class="hist-mark" :class="getRowStatus(item).badgeClass">
                      {{ getRowStatus(item).text }}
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
