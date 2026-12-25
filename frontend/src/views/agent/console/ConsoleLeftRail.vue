<script setup lang="ts">
import { computed, ref } from 'vue'
import { buildHistoryGroups, type UnifiedHistoryItem } from './consoleHistory'
import type { AgentId, ConsoleAgentItem, HistoryMark } from './useAgentConsole'

export interface RailSessionItem {
  id: string
  title: string
  state: string
  updatedAt?: number | string
}

const props = withDefaults(
  defineProps<{
    agents: readonly ConsoleAgentItem[]
    activeAgent: AgentId
    activeSessionId: string | null
    inHome: boolean
    inSettings: boolean
    collapsed: boolean
    sessionsByAgent: Record<AgentId, readonly RailSessionItem[]>
    loadingByAgent?: Partial<Record<AgentId, boolean>>
    errorByAgent?: Partial<Record<AgentId, string>>
    resolveMark: (
      agent: AgentId,
      sessionId: string,
      state: string,
      isCurrent: boolean,
      updatedAt?: number | string,
    ) => HistoryMark | null
  }>(),
  {
    loadingByAgent: () => ({}),
    errorByAgent: () => ({}),
  },
)

const emit = defineEmits<{
  (e: 'new-analysis'): void
  (e: 'select-session', agent: AgentId, sessionId: string): void
  (e: 'open-settings'): void
}>()

const AGENT_IDS: readonly AgentId[] = ['category', 'product', 'voc']

const AGENT_LABELS: Record<AgentId, string> = {
  category: '类目市场调研',
  product: '指定产品调研',
  voc: 'VOC 分析',
}

const searchQuery = ref('')

const allHistoryItems = computed<UnifiedHistoryItem[]>(() => {
  const merged: UnifiedHistoryItem[] = []
  for (const agent of AGENT_IDS) {
    for (const item of props.sessionsByAgent[agent] ?? []) {
      merged.push({
        agent,
        id: item.id,
        title: item.title || '未命名记录',
        state: item.state,
        updatedAt: item.updatedAt,
      })
    }
  }
  return merged
})

const historyGroups = computed(() => buildHistoryGroups(allHistoryItems.value, searchQuery.value))

const anyLoading = computed(() => AGENT_IDS.some((id) => Boolean(props.loadingByAgent[id])))

const errorMessages = computed(() =>
  AGENT_IDS.map((id) => {
    const msg = props.errorByAgent[id]
    return msg ? `${AGENT_LABELS[id]}：${msg}` : ''
  }).filter(Boolean),
)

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

function isCurrentRow(agentId: AgentId, sessionId: string): boolean {
  return (
    !props.inSettings &&
    !props.inHome &&
    props.activeAgent === agentId &&
    props.activeSessionId === sessionId
  )
}

function getRowMark(item: UnifiedHistoryItem): HistoryMark | null {
  return props.resolveMark(
    item.agent,
    item.id,
    item.state,
    isCurrentRow(item.agent, item.id),
    item.updatedAt ?? undefined,
  )
}
</script>

<template>
  <aside
    class="left-rail"
    :aria-hidden="collapsed ? 'true' : undefined"
    aria-label="导航与历史记录"
  >
    <div class="rail-top">
      <button
        type="button"
        class="rail-new"
        :aria-current="inHome && !inSettings ? 'page' : undefined"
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
            <li v-for="item in group.items" :key="`${item.agent}:${item.id}`" class="hist-item">
              <button
                type="button"
                class="hist-btn"
                :aria-current="isCurrentRow(item.agent, item.id) ? 'true' : undefined"
                @click="emit('select-session', item.agent, item.id)"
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
                <span class="hist-mode">{{ AGENT_LABELS[item.agent] }}</span>
              </button>
            </li>
          </ul>
        </div>
      </template>
    </div>

    <div class="rail-foot">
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
