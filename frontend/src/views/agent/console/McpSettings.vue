<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { buildUrl, noteFirstPageRequestDispatched } from '../../../api/http'
import { reportUnauthorized } from '../../../auth/authEvents'
import {
  reloadActiveConsole,
  sharedConsoleMcps,
  type AgentId,
  type McpKeyState,
  type McpLastProbe,
  type McpProviderId,
  type McpService,
} from './useAgentConsole'

const props = defineProps<{
  writable: boolean
}>()

const emit = defineEmits<{
  (e: 'changed'): void
}>()

const PROVIDER_NAMES: Record<McpProviderId, string> = {
  sellersprite: '卖家精灵',
  xydc: '西柚',
  jijia: '积加 ERP',
}

const KEY_STATE_META: Record<McpKeyState, { label: string; cls: string }> = {
  verified: { label: '已验证可用', cls: 'tag-brand' },
  active: { label: '已填密钥（未测试）', cls: '' },
  missing: { label: '未配置密钥', cls: 'tag-warn' },
  rejected: { label: '密钥被拒绝', cls: 'tag-danger' },
  unavailable: { label: '服务离线', cls: 'tag-danger' },
}

const TOOL_DICT: Record<string, { label: string; group: string }> = {
  category_search: { label: '类目搜索', group: '市场与类目' },
  category_trend: { label: '类目趋势报告', group: '市场与类目' },
  category_report_detail: { label: '类目详情报告', group: '市场与类目' },
  category_demand_report: { label: '类目需求报告', group: '市场与类目' },
  asin_list: { label: '商品榜单查询', group: '商品与评论' },
  asin_detail: { label: '商品详情查询', group: '商品与评论' },
  asin_review_list: { label: '商品评论列表（限 20 条/页）', group: '商品与评论' },
  keyword_batch_info: { label: '关键词批量信息', group: '关键词' },
  keyword_trend: { label: '关键词趋势', group: '关键词' },
  get_asin_orders_last_30_days: { label: '近 30 天子体订单', group: '子体订单补充' },
  get_keyword_info: { label: '关键词信息查询', group: '关键词对比' },
  get_multi_asin_keyword_comparison: { label: '多商品关键词对比', group: '关键词对比' },
}

interface ServiceDraft {
  enabled: boolean
  agents: AgentId[]
  tools: string[]
  maxBillableCalls: number
}

interface ServiceUiState {
  saving: boolean
  probing: boolean
  confirmingProbe: boolean
  error: string
  conflict: boolean
  probeResult: McpLastProbe | null
}

const drafts = reactive<Record<McpProviderId, ServiceDraft>>({
  sellersprite: { enabled: false, agents: [], tools: [], maxBillableCalls: 0 },
  xydc: { enabled: false, agents: [], tools: [], maxBillableCalls: 0 },
  jijia: { enabled: false, agents: [], tools: [], maxBillableCalls: 0 },
})

const ui = reactive<Record<McpProviderId, ServiceUiState>>({
  sellersprite: { saving: false, probing: false, confirmingProbe: false, error: '', conflict: false, probeResult: null },
  xydc: { saving: false, probing: false, confirmingProbe: false, error: '', conflict: false, probeResult: null },
  jijia: { saving: false, probing: false, confirmingProbe: false, error: '', conflict: false, probeResult: null },
})

const refreshing = ref(false)

const baseDrafts = reactive<Record<McpProviderId, ServiceDraft | null>>({
  sellersprite: null,
  xydc: null,
  jijia: null,
})

const baseRevisions = reactive<Record<McpProviderId, number | null>>({
  sellersprite: null,
  xydc: null,
  jijia: null,
})

const forceSyncProviders = new Set<McpProviderId>()

function sameStringSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const sa = [...a].sort()
  const sb = [...b].sort()
  return sa.every((v, i) => v === sb[i])
}

function isDraftDirty(providerId: McpProviderId): boolean {
  const base = baseDrafts[providerId]
  if (!base) return false
  const cur = drafts[providerId]
  return (
    cur.enabled !== base.enabled ||
    cur.maxBillableCalls !== base.maxBillableCalls ||
    !sameStringSet(cur.agents, base.agents) ||
    !sameStringSet(cur.tools, base.tools)
  )
}

function syncServiceFromServer(svc: McpService): void {
  const snapshot: ServiceDraft = {
    enabled: svc.enabled,
    agents: [...svc.agents],
    tools: [...svc.tools],
    maxBillableCalls: svc.maxBillableCalls,
  }
  drafts[svc.providerId] = {
    enabled: snapshot.enabled,
    agents: [...snapshot.agents],
    tools: [...snapshot.tools],
    maxBillableCalls: snapshot.maxBillableCalls,
  }
  baseDrafts[svc.providerId] = snapshot
  baseRevisions[svc.providerId] = svc.revision
}

const services = computed<McpService[]>(() => sharedConsoleMcps.value)
const researchServices = computed<McpService[]>(() =>
  services.value.filter((s) => s.providerId !== 'jijia'),
)
const jijiaService = computed<McpService | null>(
  () => services.value.find((s) => s.providerId === 'jijia') ?? null,
)
const allOffline = computed(
  () => researchServices.value.length > 0 && researchServices.value.every((s) => s.keyState === 'unavailable'),
)

watch(
  services,
  (list) => {
    for (const svc of list) {
      const id = svc.providerId
      if (forceSyncProviders.has(id) || baseDrafts[id] === null || !isDraftDirty(id)) {
        syncServiceFromServer(svc)
        forceSyncProviders.delete(id)
      }
      if (svc.lastProbe && !ui[id].probeResult) {
        ui[id].probeResult = svc.lastProbe
      }
    }
  },
  { immediate: true },
)

function groupedTools(svc: McpService): Array<{ group: string; items: Array<{ id: string; label: string }> }> {
  const names = Array.from(new Set([...svc.availableTools, ...svc.tools]))
  const map = new Map<string, Array<{ id: string; label: string }>>()
  for (const id of names) {
    const entry = TOOL_DICT[id]
    const group = entry?.group ?? '其他工具'
    const label = entry?.label ?? id
    const list = map.get(group) ?? []
    list.push({ id, label })
    map.set(group, list)
  }
  return Array.from(map.entries()).map(([group, items]) => ({ group, items }))
}

function isServiceLocked(svc: McpService): boolean {
  return !props.writable || svc.keyState === 'unavailable' || ui[svc.providerId].saving
}

function toggleAgent(providerId: McpProviderId, agent: AgentId): void {
  const cur = drafts[providerId].agents
  drafts[providerId].agents = cur.includes(agent) ? cur.filter((a) => a !== agent) : [...cur, agent]
}

function toggleTool(providerId: McpProviderId, tool: string): void {
  const cur = drafts[providerId].tools
  drafts[providerId].tools = cur.includes(tool) ? cur.filter((t) => t !== tool) : [...cur, tool]
}

async function readApiError(res: Response): Promise<{ code: string | null; message: string }> {
  try {
    const raw = (await res.json()) as Record<string, unknown>
    const err = (raw?.error && typeof raw.error === 'object' ? raw.error : raw) as Record<string, unknown>
    const code = typeof err?.code === 'string' ? err.code : null
    const message = typeof err?.message === 'string' ? err.message : ''
    reportUnauthorized(res.status, code ? { code } : raw)
    return { code, message }
  } catch {
    reportUnauthorized(res.status, null)
    return { code: null, message: '' }
  }
}

async function onRefresh(providerId: McpProviderId): Promise<void> {
  refreshing.value = true
  forceSyncProviders.add(providerId)
  await reloadActiveConsole()
  const latest = services.value.find((s) => s.providerId === providerId)
  if (latest && forceSyncProviders.has(providerId)) {
    syncServiceFromServer(latest)
    forceSyncProviders.delete(providerId)
  }
  ui[providerId].conflict = false
  ui[providerId].error = ''
  refreshing.value = false
}

async function onSaveService(svc: McpService): Promise<void> {
  const st = ui[svc.providerId]
  if (isServiceLocked(svc)) return
  const expectedRevision = baseRevisions[svc.providerId]
  if (expectedRevision !== null && svc.revision !== expectedRevision) {
    st.conflict = true
    st.error = '设置已更新，请刷新后重试。'
    return
  }
  const draft = drafts[svc.providerId]
  const limit = Math.max(0, Math.min(100, Math.trunc(Number(draft.maxBillableCalls) || 0)))
  draft.maxBillableCalls = limit
  st.saving = true
  st.error = ''
  st.conflict = false
  try {
    const path = `/agent/v2/mcps/${encodeURIComponent(svc.providerId)}/settings`
    noteFirstPageRequestDispatched(`/api${path}`)
    const res = await fetch(buildUrl(path), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        revision: svc.revision,
        enabled: draft.enabled,
        agents: draft.agents,
        tools: draft.tools,
        maxBillableCalls: limit,
      }),
      credentials: 'same-origin',
      cache: 'no-store',
    })
    if (!res.ok) {
      const err = await readApiError(res)
      if (res.status === 409 || err.code === 'settingsConflict') st.conflict = true
      st.error = err.message || '保存服务设置失败，请稍后重试。'
      return
    }
    forceSyncProviders.add(svc.providerId)
    emit('changed')
  } catch {
    st.error = '无法连接服务端，请检查网络后重试。'
  } finally {
    st.saving = false
  }
}

async function onConfirmProbe(svc: McpService): Promise<void> {
  const st = ui[svc.providerId]
  if (st.probing || svc.keyState === 'unavailable' || svc.keyState === 'missing') return
  st.confirmingProbe = false
  st.probing = true
  st.error = ''
  try {
    const path = `/agent/v2/mcps/${encodeURIComponent(svc.providerId)}/probe`
    noteFirstPageRequestDispatched(`/api${path}`)
    const res = await fetch(buildUrl(path), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmPossibleCharge: true }),
      credentials: 'same-origin',
      cache: 'no-store',
    })
    if (!res.ok) {
      const err = await readApiError(res)
      st.error = err.message || '连接测试失败，请稍后重试。'
      return
    }
    const data = (await res.json()) as Partial<McpLastProbe>
    st.probeResult = {
      status: typeof data.status === 'string' ? data.status : 'ok',
      tools: Array.isArray(data.tools) ? data.tools.filter((t): t is string => typeof t === 'string') : [],
      billingKnown: Boolean(data.billingKnown),
    }
    emit('changed')
  } catch {
    st.error = '无法连接服务端，请检查网络后重试。'
  } finally {
    st.probing = false
  }
}
</script>

<template>
  <section class="sec-block" aria-labelledby="acMcpTitle">
    <div class="sec-hd">
      <div class="sec-hd-left">
        <h2 id="acMcpTitle" class="sec-title">MCP 数据服务</h2>
        <span class="set-sub">
          控制调研智能体可调用的外部数据服务与单次付费上限；密钥统一在系统设置维护，本页不填写密钥。
        </span>
      </div>
    </div>

    <div v-if="allOffline" class="inline-banner is-err" role="alert">
      MCP 数据代理服务当前离线，无法保存开关或发起连接测试。对话与仅用已有数据的调研不受影响。
    </div>

    <div v-if="researchServices.length === 0" class="set-sub">
      当前暂无可用的调研 MCP 数据服务配置。
    </div>

    <div v-else class="ch-stack">
      <article v-for="svc in researchServices" :key="svc.providerId" class="mcp-card">
        <div class="mcp-hd">
          <div class="ch-name-row">
            <span class="ch-name">{{ PROVIDER_NAMES[svc.providerId] }}</span>
            <span class="tag" :class="KEY_STATE_META[svc.keyState].cls">
              {{ KEY_STATE_META[svc.keyState].label }}
            </span>
            <span v-if="svc.providerId === 'xydc'" class="tag">暂不参与调研取数</span>
          </div>
          <div class="ch-actions">
            <router-link
              :to="{ path: '/mcp-services/credentials', query: { provider: svc.providerId } }"
              class="mcp-link"
            >
              设置 → MCP服务 → MCP密钥
            </router-link>
            <button
              v-if="svc.keyState !== 'unavailable'"
              type="button"
              class="sw"
              role="switch"
              :aria-checked="drafts[svc.providerId].enabled ? 'true' : 'false'"
              :disabled="isServiceLocked(svc) || svc.keyState === 'missing'"
              @click="drafts[svc.providerId].enabled = !drafts[svc.providerId].enabled"
            >
              <span class="sw-track"><span class="sw-thumb"></span></span>
              <span class="sw-lbl">{{ drafts[svc.providerId].enabled ? '已启用' : '已停用' }}</span>
            </button>
          </div>
        </div>

        <div class="mcp-body">
          <div v-if="svc.keyState === 'unavailable'" class="set-sub">
            服务离线，暂时读不到设置和用量
          </div>

          <template v-else>
          <div v-if="svc.keyState === 'missing'" class="inline-banner" role="status">
            尚未配置{{ PROVIDER_NAMES[svc.providerId] }}密钥。请先前往「设置 → MCP服务 → MCP密钥」添加密钥，再启用本服务。
          </div>

          <div v-else-if="svc.keyState === 'rejected'" class="inline-banner is-err" role="alert">
            当前密钥已被服务商拒绝，调用已暂停。请前往「设置 → MCP服务 → MCP密钥」更换有效密钥。
          </div>

          <div v-if="ui[svc.providerId].error" class="inline-banner is-err" role="alert">
            <span>{{ ui[svc.providerId].error }}</span>
            <div v-if="ui[svc.providerId].conflict" class="ctl-grp">
              <button type="button" class="btn btn-sm" :disabled="refreshing" @click="onRefresh(svc.providerId)">
                刷新最新配置
              </button>
            </div>
          </div>

          <div class="mcp-row">
            <span class="mcp-k">可用智能体</span>
            <div class="mcp-v">
              <div class="ctl-grp">
                <label class="chk">
                  <input
                    type="checkbox"
                    :checked="drafts[svc.providerId].agents.includes('category')"
                    :disabled="isServiceLocked(svc) || svc.keyState === 'missing'"
                    @change="toggleAgent(svc.providerId, 'category')"
                  />
                  类目市场调研
                </label>
                <label class="chk">
                  <input
                    type="checkbox"
                    :checked="drafts[svc.providerId].agents.includes('product')"
                    :disabled="isServiceLocked(svc) || svc.keyState === 'missing'"
                    @change="toggleAgent(svc.providerId, 'product')"
                  />
                  指定产品调研
                </label>
                <span class="tag">VOC 分析（暂未接入）</span>
              </div>
            </div>
          </div>

          <div class="mcp-row">
            <span class="mcp-k">允许调用的工具</span>
            <div class="mcp-v">
              <details class="tool-details">
                <summary>
                  <span>
                    已勾选 {{ drafts[svc.providerId].tools.length }} /
                    {{ Array.from(new Set([...svc.availableTools, ...svc.tools])).length }} 个只读工具
                  </span>
                  <span class="set-sub">展开 / 收起分组</span>
                </summary>
                <div class="tool-groups">
                  <div v-if="groupedTools(svc).length === 0" class="set-sub">暂无可用工具列表</div>
                  <div v-for="grp in groupedTools(svc)" :key="grp.group">
                    <div class="tool-grp-lbl">{{ grp.group }}</div>
                    <div class="tool-grid">
                      <label v-for="item in grp.items" :key="item.id" class="chk">
                        <input
                          type="checkbox"
                          :checked="drafts[svc.providerId].tools.includes(item.id)"
                          :disabled="isServiceLocked(svc) || svc.keyState === 'missing'"
                          @change="toggleTool(svc.providerId, item.id)"
                        />
                        {{ item.label }}
                      </label>
                    </div>
                  </div>
                </div>
              </details>
            </div>
          </div>

          <div class="mcp-row">
            <span class="mcp-k">单次付费上限</span>
            <div class="mcp-v">
              <div class="limit-box">
                <input
                  v-model.number="drafts[svc.providerId].maxBillableCalls"
                  type="number"
                  min="0"
                  max="100"
                  class="field-input limit-input num"
                  :disabled="isServiceLocked(svc) || svc.keyState === 'missing'"
                  :aria-label="`${PROVIDER_NAMES[svc.providerId]}单次调研付费调用上限`"
                />
                <span class="set-sub">次（范围 0–100，设为 0 表示禁止发起新查询）</span>
              </div>
            </div>
          </div>

          <div class="mcp-row">
            <span class="mcp-k">本月已用统计</span>
            <div class="mcp-v">
              <div class="usage-strip">
                <span>本月已用 <strong class="num">{{ svc.usage.monthCalls }}</strong> 次</span>
                <span v-if="svc.usage.monthUncertain > 0" class="tag tag-warn num">
                  结果未明 {{ svc.usage.monthUncertain }} 次（已计入已用）
                </span>
                <span v-else class="set-sub">无结果未明记录</span>
              </div>
            </div>
          </div>

          <div v-if="ui[svc.providerId].confirmingProbe" class="probe-confirm" role="region" aria-label="确认连接测试">
            <span>
              服务商未说明连接测试是否免费。测试仅做握手与可用工具列表检查，不执行数据查询，但仍可能计费。确认发起一次连接测试？
            </span>
            <div class="ctl-grp">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="ui[svc.providerId].probing"
                @keydown.enter.prevent.stop
                @keydown.space.prevent.stop
                @keyup.space.prevent.stop
                @click="onConfirmProbe(svc)"
              >
                确认发起测试
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                @click="ui[svc.providerId].confirmingProbe = false"
              >
                取消
              </button>
            </div>
          </div>
          </template>
        </div>

        <div class="mcp-foot">
          <div class="ctl-grp">
            <button
              type="button"
              class="btn btn-sm"
              :disabled="
                ui[svc.providerId].probing ||
                svc.keyState === 'unavailable' ||
                svc.keyState === 'missing'
              "
              @click="ui[svc.providerId].confirmingProbe = true"
            >
              {{ ui[svc.providerId].probing ? '测试中…' : '测试连接' }}
            </button>
            <span
              v-if="ui[svc.providerId].probeResult"
              class="tag"
              :class="ui[svc.providerId].probeResult?.status === 'ok' ? 'tag-brand' : 'tag-danger'"
              role="status"
              aria-live="polite"
            >
              {{
                ui[svc.providerId].probeResult?.status === 'ok'
                  ? `连接正常 · 发现 ${ui[svc.providerId].probeResult?.tools.length ?? 0} 个工具${
                      ui[svc.providerId].probeResult?.billingKnown ? '' : '（服务商未注明是否计费）'
                    }`
                  : '连接测试未通过'
              }}
            </span>
          </div>

          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="isServiceLocked(svc) || svc.keyState === 'missing'"
            @click="onSaveService(svc)"
          >
            {{ ui[svc.providerId].saving ? '保存中…' : `保存${PROVIDER_NAMES[svc.providerId]}设置` }}
          </button>
        </div>
      </article>
    </div>

    <article class="mcp-card" aria-label="积加 ERP 自有只读说明">
      <div class="mcp-hd">
        <div class="ch-name-row">
          <span class="ch-name">积加 ERP（自有只读）</span>
          <span class="tag tag-brand">内部数据查询</span>
          <span v-if="jijiaService" class="tag" :class="KEY_STATE_META[jijiaService.keyState].cls">
            {{ KEY_STATE_META[jijiaService.keyState].label }}
          </span>
          <span class="tag">自有免费 · 全 ERP 共 60 次/分</span>
        </div>
      </div>
      <div class="mcp-body">
        <div class="mcp-row">
          <span class="mcp-k">账号与权限口径</span>
          <div class="mcp-v">
            <span class="set-sub">
              请由管理员在经营台服务端通过 jijia 配置项统一配置积加只读账号（不在系统 MCP 密钥页配置）。管理员共用仅授权必要只读的积加账号；部分工具不控数据权限且同令牌权限相同。仅开放服务端核准的自有只读工具，不接第三方付费工具与任何写操作，也不会自动带入内部库数据外发。
            </span>
          </div>
        </div>
        <div class="mcp-row">
          <span class="mcp-k">工具查看与授权</span>
          <div class="mcp-v">
            <span class="set-sub">
              可在「内部数据查询」按模块查看待开通的工具名与参数，再由管理员在经营台服务端精确授权；经营台页面不支持直接输入密钥或批准工具。
            </span>
          </div>
        </div>
      </div>
    </article>
  </section>
</template>

<style scoped>
.mcp-card {
  border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure); box-shadow: var(--yfn-shadow-panel); overflow: hidden;
}
.mcp-hd {
  padding: 10px 12px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border-subtle);
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px;
}
.mcp-body { padding: 10px 12px; display: flex; flex-direction: column; gap: 10px; }
.mcp-row {
  display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap;
  gap: 6px 12px; padding-bottom: 10px; border-bottom: 1px solid var(--yfn-border-subtle);
}
.mcp-row:last-child { padding-bottom: 0; border-bottom: 0; }
.mcp-k {
  font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-secondary);
  min-width: 110px; padding-top: 2px;
}
.mcp-v { flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.mcp-link { color: var(--yfn-brand-700); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); text-decoration: none; }
.mcp-link:hover { text-decoration: underline; }
.tool-details {
  border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle); padding: 6px 8px;
}
.tool-details summary {
  cursor: pointer; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary);
  display: flex; align-items: center; justify-content: space-between; gap: 8px; list-style: none;
}
.tool-details summary::-webkit-details-marker { display: none; }
.tool-groups {
  margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--yfn-border-subtle);
  display: flex; flex-direction: column; gap: 8px;
}
.tool-grp-lbl { font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-bold); color: var(--yfn-text-secondary); margin-bottom: 3px; }
.tool-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px 10px; }
.limit-box { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; }
.field-input.limit-input { width: 96px; flex: 0 0 96px; text-align: right; }
.usage-strip { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; font-size: var(--yfn-fs-xs); color: var(--yfn-text-body); }
.probe-confirm {
  padding: 9px 11px; border-radius: var(--yfn-radius-sm); border: 1px solid var(--yfn-warning-border);
  background: var(--yfn-warning-50); display: flex; flex-direction: column; gap: 7px;
  font-size: var(--yfn-fs-xs); color: var(--yfn-text-primary);
}
.mcp-foot {
  padding: 8px 12px; border-top: 1px solid var(--yfn-border-subtle); background: var(--yfn-surface-subtle);
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;
}
@media (max-width: 600px) {
  .tool-grid { grid-template-columns: minmax(0, 1fr); }
  .mcp-k { min-width: 0; }
}
</style>
