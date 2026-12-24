<script setup lang="ts">
import { computed } from 'vue'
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
  (e: 'select-agent', agent: AgentId): void
  (e: 'new-session', agent: AgentId): void
  (e: 'select-session', agent: AgentId, sessionId: string): void
  (e: 'open-global-settings'): void
}>()

const AGENT_LABELS: Record<AgentId, string> = {
  category: '类目市场调研',
  product: '指定产品调研',
  voc: 'VOC 分析',
}

const GROUPS: ReadonlyArray<{ label: string; ids: readonly AgentId[] }> = [
  { label: '选品', ids: ['category', 'product'] },
  { label: '运营', ids: ['voc'] },
]

const availabilityMap = computed<Record<AgentId, boolean>>(() => {
  const map: Record<AgentId, boolean> = { category: false, product: false, voc: false }
  for (const item of props.agents) {
    map[item.id] = item.available
  }
  return map
})

function isAvailable(id: AgentId): boolean {
  return availabilityMap.value[id]
}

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
  return !props.inSettings && props.activeAgent === agentId && props.activeSessionId === sessionId
}
</script>

<template>
  <aside
    class="left-rail"
    :aria-hidden="collapsed ? 'true' : undefined"
    aria-label="智能体与历史记录列表"
  >
    <div class="rail-scroll">
      <div v-for="group in GROUPS" :key="group.label" class="rail-group">
        <div class="rail-group-hd">
          <span>{{ group.label }}</span>
        </div>

        <template v-for="id in group.ids" :key="id">
          <div class="agent-row">
            <button
              type="button"
              class="agent-btn"
              :class="{ 'is-active': activeAgent === id && isAvailable(id) }"
              :aria-disabled="isAvailable(id) ? undefined : 'true'"
              :disabled="!isAvailable(id)"
              @click="isAvailable(id) && emit('select-agent', id)"
            >
              <span>{{ AGENT_LABELS[id] }}</span>
              <span v-if="!isAvailable(id)" class="tag tag-warn">未配置</span>
            </button>
            <button
              v-if="isAvailable(id)"
              type="button"
              class="agent-new-btn"
              :aria-label="`新建${AGENT_LABELS[id]}`"
              :title="`新建${AGENT_LABELS[id]}`"
              @click="emit('new-session', id)"
            >
              +
            </button>
          </div>

          <div
            v-if="activeAgent === id && isAvailable(id)"
            class="hist-list-wrap"
          >
            <div v-if="errorByAgent[id]" class="rail-err" role="alert">
              {{ errorByAgent[id] }}
            </div>
            <div
              v-else-if="loadingByAgent[id] && sessionsByAgent[id].length === 0"
              class="rail-empty"
            >
              正在加载历史记录…
            </div>
            <div v-else-if="sessionsByAgent[id].length === 0" class="rail-empty">
              暂无历史记录
            </div>
            <ul
              v-else
              class="hist-list"
              :aria-label="`${AGENT_LABELS[id]}历史记录`"
            >
              <li v-for="item in sessionsByAgent[id]" :key="item.id" class="hist-item">
                <button
                  type="button"
                  class="hist-row"
                  :class="{ 'is-active': isCurrentRow(id, item.id) }"
                  @click="emit('select-session', id, item.id)"
                >
                  <span class="hist-name">{{ item.title || '未命名记录' }}</span>
                  <span
                    v-if="resolveMark(id, item.id, item.state, isCurrentRow(id, item.id), item.updatedAt)"
                    class="hist-mark"
                    :class="markClass(resolveMark(id, item.id, item.state, isCurrentRow(id, item.id), item.updatedAt)!)"
                  >
                    <span
                      class="dot"
                      :class="dotClass(resolveMark(id, item.id, item.state, isCurrentRow(id, item.id), item.updatedAt)!)"
                      aria-hidden="true"
                    ></span>
                    <span>{{ resolveMark(id, item.id, item.state, isCurrentRow(id, item.id), item.updatedAt)!.text }}</span>
                  </span>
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
        class="btn btn-ghost rail-foot-btn"
        @click="emit('open-global-settings')"
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <circle cx="8" cy="8" r="2.2" />
          <path d="M8 1.8v1.5M8 12.7v1.5M1.8 8h1.5M12.7 8h1.5M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1" />
        </svg>
        <span>全局默认设置</span>
      </button>
    </div>
  </aside>
</template>
