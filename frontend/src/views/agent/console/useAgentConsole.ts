import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { buildUrl, noteFirstPageRequestDispatched } from '../../../api/http'
import { reportUnauthorized } from '../../../auth/authEvents'

export type AgentId = 'category' | 'product' | 'voc'
export type ThinkingLevel = 'low' | 'medium' | 'high' | 'xhigh'
export type ExportFormat = 'md' | 'html'
export type HistoryMarkKind = 'waiting' | 'error' | 'running' | 'unread'
export type ChannelProtocol = 'openai-completions' | 'openai-responses' | 'anthropic-messages'
export type ProbeKind = 'stream' | 'tool' | 'thinking'
export type McpProviderId = 'sellersprite' | 'xydc' | 'jijia'
export type McpKeyState = 'missing' | 'active' | 'verified' | 'rejected' | 'unavailable'

export const THINKING_LEVELS: readonly ThinkingLevel[] = ['low', 'medium', 'high', 'xhigh']

export const THINKING_LABELS: Record<ThinkingLevel, string> = {
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '超高',
}

export interface ChannelModelConfig {
  id: string
  enabled: boolean
  thinking: ThinkingLevel[]
  contextWindow: number | null
  maxTokens: number | null
}

export interface ChannelConfig {
  id: string
  name: string
  protocol: ChannelProtocol
  baseUrl: string
  hasKey: boolean
  enabled: boolean
  models: ChannelModelConfig[]
}

export interface ChannelsSnapshot {
  revision: number
  writable: boolean
  channels: ChannelConfig[]
}

export interface DiscoveredModel {
  id: string
  contextWindow: number | null
  maxTokens: number | null
  thinking: ThinkingLevel[]
  known: boolean
}

export type ChannelMutation =
  | {
      op: 'createChannel'
      revision: number
      channel: {
        name: string
        protocol: ChannelProtocol
        baseUrl: string
        key: string
        enabled: boolean
        models?: ChannelModelConfig[]
      }
    }
  | {
      op: 'updateChannel'
      revision: number
      channelId: string
      patch: {
        name?: string
        protocol?: ChannelProtocol
        baseUrl?: string
        key?: string
        enabled?: boolean
      }
    }
  | { op: 'deleteChannel'; revision: number; channelId: string }
  | { op: 'createModel'; revision: number; channelId: string; model: ChannelModelConfig }
  | { op: 'createModels'; revision: number; channelId: string; models: ChannelModelConfig[] }
  | {
      op: 'updateModel'
      revision: number
      channelId: string
      modelId: string
      patch: Partial<ChannelModelConfig>
    }
  | { op: 'deleteModel'; revision: number; channelId: string; modelId: string }

export interface ChannelApiFailure {
  ok: false
  status: number | null
  code: string | null
  message: string
  usedBy?: Array<'global' | AgentId>
}

export type ChannelsResult = ({ ok: true } & ChannelsSnapshot) | ChannelApiFailure
export type DiscoverModelsResult = { ok: true; models: DiscoveredModel[] } | ChannelApiFailure
export type DetailedProbeResult =
  | { ok: true; latencyMs: number; kind: ProbeKind }
  | { ok: false; latencyMs: number; code: string | null }

export interface McpUsage {
  monthCalls: number
  monthUncertain: number
}

export interface McpLastProbe {
  status: string
  tools: string[]
  billingKnown: boolean
}

export interface McpService {
  providerId: McpProviderId
  revision: number
  enabled: boolean
  agents: AgentId[]
  tools: string[]
  availableTools: string[]
  maxBillableCalls: number
  keyState: McpKeyState
  lastProbe: McpLastProbe | null
  usage: McpUsage
}

export interface ModelChoice {
  channel: string
  model: string
}

export interface ConsoleAgentItem {
  id: AgentId
  available: boolean
}

export interface ConsoleRunning {
  active: number
  limit: number
  queued: number
}

export interface ConsoleModel {
  channel: string
  model: string
  ready: boolean
  thinking: ThinkingLevel[]
}

export interface AgentSettingsEntry {
  model: ModelChoice | null
  thinking: ThinkingLevel | null
}

export interface ConsoleSettings {
  revision: number
  writable: boolean
  global: AgentSettingsEntry
  agents: Record<AgentId, AgentSettingsEntry>
}

export interface EffectiveRun {
  channel: string
  model: string
  thinking: ThinkingLevel | null
  ready: boolean
}

export interface RunOverride {
  model?: ModelChoice
  thinking?: ThinkingLevel
}

export interface ConsoleBootstrap {
  agents: ConsoleAgentItem[]
  running: ConsoleRunning
  models: ConsoleModel[]
  mcps: McpService[]
  settings: ConsoleSettings
  effective: Record<AgentId, EffectiveRun | null>
}

export interface HistoryMark {
  kind: HistoryMarkKind
  text: string
}

export type ProbeResult =
  | { ok: true; latencyMs: number }
  | { ok: false; error: string }

export type OnePageResult =
  | { ok: true; html: string }
  | { ok: false; error: string }

export type DownloadResult =
  | { ok: true }
  | { ok: false; error: string }

const AGENT_IDS: readonly AgentId[] = ['category', 'product', 'voc']
const SEEN_STORAGE_KEY = 'yfn.agentConsole.seen.v1'
const LAST_AGENT_STORAGE_KEY = 'yfn.agentConsole.lastAgent.v1'
const RAIL_COLLAPSED_STORAGE_KEY = 'yfn.agentConsole.railCollapsed.v1'

export function loadLastUsedAgent(): AgentId | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(LAST_AGENT_STORAGE_KEY)
    if (raw === 'category' || raw === 'product' || raw === 'voc') return raw
    return null
  } catch {
    return null
  }
}

export function saveLastUsedAgent(agent: AgentId): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LAST_AGENT_STORAGE_KEY, agent)
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function loadRailCollapsed(): boolean | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(RAIL_COLLAPSED_STORAGE_KEY)
    if (raw === '1') return true
    if (raw === '0') return false
    return null
  } catch {
    return null
  }
}

export function saveRailCollapsed(collapsed: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(RAIL_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0')
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

function asObj(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function parseThinking(v: unknown): ThinkingLevel | null {
  return v === 'low' || v === 'medium' || v === 'high' || v === 'xhigh' ? v : null
}

function parsePositiveIntOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null
}

function parseProtocol(v: unknown): ChannelProtocol | null {
  return v === 'openai-completions' || v === 'openai-responses' || v === 'anthropic-messages' ? v : null
}

function parseMcpService(v: unknown): McpService | null {
  const o = asObj(v)
  if (!o || (o.providerId !== 'sellersprite' && o.providerId !== 'xydc' && o.providerId !== 'jijia')) return null
  const ks = o.keyState
  const keyState: McpKeyState =
    ks === 'missing' || ks === 'active' || ks === 'verified' || ks === 'rejected' || ks === 'unavailable'
      ? ks
      : 'unavailable'
  const agents = Array.isArray(o.agents)
    ? o.agents.filter((a): a is AgentId => a === 'category' || a === 'product' || a === 'voc')
    : []
  const tools = Array.isArray(o.tools) ? o.tools.filter((t): t is string => typeof t === 'string') : []
  const availableTools = Array.isArray(o.availableTools)
    ? o.availableTools.filter((t): t is string => typeof t === 'string')
    : []
  const lp = asObj(o.lastProbe)
  const lastProbe: McpLastProbe | null =
    lp && typeof lp.status === 'string'
      ? {
          status: lp.status,
          tools: Array.isArray(lp.tools) ? lp.tools.filter((t): t is string => typeof t === 'string') : [],
          billingKnown: Boolean(lp.billingKnown),
        }
      : null
  const u = asObj(o.usage)
  const usage: McpUsage = {
    monthCalls: typeof u?.monthCalls === 'number' && Number.isFinite(u.monthCalls) ? u.monthCalls : 0,
    monthUncertain:
      typeof u?.monthUncertain === 'number' && Number.isFinite(u.monthUncertain) ? u.monthUncertain : 0,
  }
  return {
    providerId: o.providerId,
    revision: typeof o.revision === 'number' ? o.revision : 0,
    enabled: Boolean(o.enabled),
    agents,
    tools,
    availableTools,
    maxBillableCalls:
      typeof o.maxBillableCalls === 'number' && Number.isFinite(o.maxBillableCalls) ? o.maxBillableCalls : 0,
    keyState,
    lastProbe,
    usage,
  }
}

function parseChannelsSnapshot(raw: unknown): ChannelsSnapshot | null {
  const root = asObj(raw)
  if (!root || !Array.isArray(root.channels)) return null
  const channels: ChannelConfig[] = root.channels
    .map((item) => {
      const o = asObj(item)
      const protocol = parseProtocol(o?.protocol)
      if (!o || typeof o.id !== 'string' || typeof o.name !== 'string' || !protocol || typeof o.baseUrl !== 'string') {
        return null
      }
      const models: ChannelModelConfig[] = Array.isArray(o.models)
        ? o.models
            .map((m) => {
              const mo = asObj(m)
              if (!mo || typeof mo.id !== 'string') return null
              const thinking = Array.isArray(mo.thinking)
                ? mo.thinking.map(parseThinking).filter((t): t is ThinkingLevel => t !== null)
                : []
              return {
                id: mo.id,
                enabled: Boolean(mo.enabled),
                thinking,
                contextWindow: parsePositiveIntOrNull(mo.contextWindow),
                maxTokens: parsePositiveIntOrNull(mo.maxTokens),
              }
            })
            .filter((m): m is ChannelModelConfig => m !== null)
        : []
      return {
        id: o.id,
        name: o.name,
        protocol,
        baseUrl: o.baseUrl,
        hasKey: Boolean(o.hasKey),
        enabled: Boolean(o.enabled),
        models,
      }
    })
    .filter((c): c is ChannelConfig => c !== null)
  return {
    revision: typeof root.revision === 'number' ? root.revision : 0,
    writable: Boolean(root.writable),
    channels,
  }
}

function parseModelChoice(v: unknown): ModelChoice | null {
  const o = asObj(v)
  if (!o || typeof o.channel !== 'string' || typeof o.model !== 'string') return null
  return { channel: o.channel, model: o.model }
}

function parseSettingsEntry(v: unknown): AgentSettingsEntry {
  const o = asObj(v)
  return {
    model: parseModelChoice(o?.model),
    thinking: parseThinking(o?.thinking),
  }
}

function parseEffectiveRun(v: unknown): EffectiveRun | null {
  const o = asObj(v)
  if (!o || typeof o.channel !== 'string' || typeof o.model !== 'string') return null
  return {
    channel: o.channel,
    model: o.model,
    thinking: parseThinking(o.thinking),
    ready: Boolean(o.ready),
  }
}

function parseBootstrap(raw: unknown): ConsoleBootstrap {
  const root = asObj(raw)
  if (!root) throw new Error('Invalid console response')

  const agentsRaw = Array.isArray(root.agents) ? root.agents : []
  const agents: ConsoleAgentItem[] = agentsRaw
    .map((item) => {
      const o = asObj(item)
      if (!o || (o.id !== 'category' && o.id !== 'product' && o.id !== 'voc')) return null
      return { id: o.id as AgentId, available: Boolean(o.available) }
    })
    .filter((item): item is ConsoleAgentItem => item !== null)

  const runObj = asObj(root.running)
  const running: ConsoleRunning = {
    active: typeof runObj?.active === 'number' && Number.isFinite(runObj.active) ? runObj.active : 0,
    limit: typeof runObj?.limit === 'number' && Number.isFinite(runObj.limit) ? runObj.limit : 2,
    queued:
      typeof runObj?.queued === 'number' && Number.isFinite(runObj.queued) && runObj.queued > 0
        ? Math.trunc(runObj.queued)
        : 0,
  }

  const modelsRaw = Array.isArray(root.models) ? root.models : []
  const models: ConsoleModel[] = modelsRaw
    .map((item) => {
      const o = asObj(item)
      if (!o || typeof o.channel !== 'string' || typeof o.model !== 'string') return null
      const thinking = Array.isArray(o.thinking)
        ? o.thinking.map(parseThinking).filter((t): t is ThinkingLevel => t !== null)
        : []
      return { channel: o.channel, model: o.model, ready: Boolean(o.ready), thinking }
    })
    .filter((item): item is ConsoleModel => item !== null)

  const settingsObj = asObj(root.settings)
  const agentsSettingsObj = asObj(settingsObj?.agents)
  const settings: ConsoleSettings = {
    revision: typeof settingsObj?.revision === 'number' ? settingsObj.revision : 0,
    writable: Boolean(settingsObj?.writable),
    global: parseSettingsEntry(settingsObj?.global),
    agents: {
      category: parseSettingsEntry(agentsSettingsObj?.category),
      product: parseSettingsEntry(agentsSettingsObj?.product),
      voc: parseSettingsEntry(agentsSettingsObj?.voc),
    },
  }

  const effObj = asObj(root.effective)
  const effective: Record<AgentId, EffectiveRun | null> = {
    category: parseEffectiveRun(effObj?.category),
    product: parseEffectiveRun(effObj?.product),
    voc: parseEffectiveRun(effObj?.voc),
  }

  return {
    agents:
      agents.length > 0
        ? agents
        : AGENT_IDS.map((id) => ({ id, available: false })),
    running,
    models,
    mcps: Array.isArray(root.mcps)
      ? root.mcps.map(parseMcpService).filter((m): m is McpService => m !== null)
      : [],
    settings,
    effective,
  }
}

function readServerError(body: unknown): {
  code: string | null
  message: string
  usedBy?: Array<'global' | AgentId>
} {
  const root = asObj(body)
  const errObj = asObj(root?.error) ?? root
  const code = typeof errObj?.code === 'string' ? errObj.code : null
  const message = typeof errObj?.message === 'string' ? errObj.message : ''
  const usedBy = Array.isArray(errObj?.usedBy)
    ? errObj.usedBy.filter(
        (u): u is 'global' | AgentId =>
          u === 'global' || u === 'category' || u === 'product' || u === 'voc',
      )
    : undefined
  return { code, message, usedBy }
}

async function readSafeJson(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown
  } catch {
    return null
  }
}

function describeConsoleError(status: number | null, code: string | null, message: string, fallback: string): string {
  if (status === 401 || code === 'loginRequired') return '当前登录已过期或已被撤销，正在返回登录页'
  if (code === 'authUnavailable') return '登录校验服务暂时不可用，请稍后重试'
  if (code === 'originRejected') return '请求来源校验未通过，请通过站点同源地址访问'
  if (code === 'settingsConflict' || status === 409) {
    return '设置已被其他窗口修改，已加载最新设置；你的修改已保留，可确认后重新保存'
  }
  if (code === 'invalidSettings') return message || '所选模型或思考档不在可用列表内'
  if (code === 'settingsUnavailable') return '服务端未配置设置持久化目录，当前仅支持只读查看'
  if (status === 503) return message || '经营台服务暂不可用，请稍后重试'
  if (status === null) return '无法连接经营台服务，请检查网络后重试'
  return message || fallback
}

function describeExportError(status: number | null, code: string | null, message: string): string {
  if (status === 401 || code === 'loginRequired') return '当前登录已过期或已被撤销，请重新登录后导出'
  if (status === 404 || code === 'notFound') return '未找到对应的会话记录，无法导出报告'
  if (status === 409 || code === 'reportNotReady') return '报告尚未生成完成，暂时无法导出'
  if (status === 503) return '报告导出服务暂不可用，请稍后重试'
  if (status === null) return '无法连接服务，报告导出失败，请检查网络后重试'
  return message || `报告导出失败（HTTP ${status}），请稍后重试`
}

function describeProbeError(status: number | null, code: string | null, message: string): string {
  if (status === 401 || code === 'loginRequired') return '当前登录已过期或已被撤销，请重新登录'
  if (code === 'turnLimit') return '当前并发运行已满，请等待其他任务完成后再测试'
  if (code === 'modelUnavailable' || status === 422) return '所选渠道或模型当前不可用'
  if (code === 'probeFailed' || status === 502) return '连通测试失败，上游渠道未正常响应'
  if (code === 'serviceError' || status === 500) return '连通测试服务异常，请稍后重试'
  if (status === 503) return '经营台服务暂不可用，无法执行连通测试'
  if (status === null) return '无法连接服务端，请检查网络后重试'
  return message || '连通测试失败，请稍后重试'
}

function exportSubpath(agent: AgentId, sessionId: string, format: ExportFormat): string {
  const encoded = encodeURIComponent(sessionId)
  if (agent === 'voc') return `/agent/v2/voc/sessions/${encoded}/export/${format}`
  return `/agent/v2/research/${agent}/sessions/${encoded}/export/${format}`
}

function parseAttachmentFilename(header: string | null, fallback: string): string {
  if (!header) return fallback
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header)
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^"|"$/g, ''))
    } catch {
      return fallback
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(header)
  return plainMatch?.[1]?.trim() || fallback
}

function seenKey(agent: AgentId, sessionId: string): string {
  return `${agent}:${sessionId}`
}

function loadSeenMap(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(SEEN_STORAGE_KEY)
    if (!raw) return {}
    const parsed = asObj(JSON.parse(raw))
    if (!parsed) return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

function persistSeenMap(map: Record<string, string>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

const sharedMcpsRef = shallowRef<McpService[]>([])
let activeConsoleReloader: (() => Promise<ConsoleBootstrap | null>) | null = null
let pendingFocusJijiaSettings = false

export const sharedConsoleMcps = computed<McpService[]>(() => sharedMcpsRef.value)

export async function reloadActiveConsole(): Promise<ConsoleBootstrap | null> {
  if (!activeConsoleReloader) return null
  return activeConsoleReloader()
}

export function requestFocusJijiaSettings(): void {
  pendingFocusJijiaSettings = true
}

export function consumeFocusJijiaSettings(): boolean {
  const shouldFocus = pendingFocusJijiaSettings
  pendingFocusJijiaSettings = false
  return shouldFocus
}

export async function fetchChannels(signal?: AbortSignal): Promise<ChannelsResult> {
  try {
    const path = '/agent/v2/channels'
    noteFirstPageRequestDispatched(`/api${path}`)
    const res = await fetch(buildUrl(path), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
    const raw = await readSafeJson(res)
    if (!res.ok) {
      const parsed = readServerError(raw)
      const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
      return {
        ok: false,
        status: res.status,
        code: expired ? 'loginRequired' : parsed.code,
        message: parsed.message || '读取模型渠道失败，请稍后重试',
        usedBy: parsed.usedBy,
      }
    }
    const snap = parseChannelsSnapshot(raw)
    if (!snap) {
      return { ok: false, status: res.status, code: 'serviceError', message: '渠道数据格式异常' }
    }
    return { ok: true, ...snap }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, status: null, code: 'aborted', message: '' }
    }
    return { ok: false, status: null, code: null, message: '无法连接服务端，请检查网络后重试' }
  }
}

export async function mutateChannels(payload: ChannelMutation): Promise<ChannelsResult> {
  try {
    const path = '/agent/v2/channels'
    noteFirstPageRequestDispatched(`/api${path}`)
    const res = await fetch(buildUrl(path), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'same-origin',
      cache: 'no-store',
    })
    const raw = await readSafeJson(res)
    if (!res.ok) {
      const parsed = readServerError(raw)
      const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
      return {
        ok: false,
        status: res.status,
        code: expired ? 'loginRequired' : parsed.code,
        message: parsed.message || '保存模型渠道失败，请稍后重试',
        usedBy: parsed.usedBy,
      }
    }
    const snap = parseChannelsSnapshot(raw)
    if (!snap) {
      return { ok: false, status: res.status, code: 'serviceError', message: '渠道数据格式异常' }
    }
    return { ok: true, ...snap }
  } catch {
    return { ok: false, status: null, code: null, message: '无法连接服务端，请检查网络后重试' }
  }
}

export async function discoverChannelModels(
  params: { protocol: ChannelProtocol; baseUrl: string; key?: string; channelId?: string },
  signal?: AbortSignal,
): Promise<DiscoverModelsResult> {
  try {
    const path = '/agent/v2/channels/models'
    noteFirstPageRequestDispatched(`/api${path}`)
    const body: Record<string, string> = { protocol: params.protocol, baseUrl: params.baseUrl }
    if (params.key !== undefined) body.key = params.key
    if (params.channelId !== undefined) body.channelId = params.channelId
    const res = await fetch(buildUrl(path), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
    const raw = await readSafeJson(res)
    if (!res.ok) {
      const parsed = readServerError(raw)
      const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
      return {
        ok: false,
        status: res.status,
        code: expired ? 'loginRequired' : parsed.code,
        message: parsed.message || '无法获取模型列表，可手动输入模型。',
      }
    }
    const root = asObj(raw)
    const list = Array.isArray(root?.models) ? root.models : []
    const models: DiscoveredModel[] = list
      .map((item) => {
        const o = asObj(item)
        if (!o || typeof o.id !== 'string') return null
        const thinking = Array.isArray(o.thinking)
          ? o.thinking.map(parseThinking).filter((t): t is ThinkingLevel => t !== null)
          : []
        return {
          id: o.id,
          contextWindow: parsePositiveIntOrNull(o.contextWindow),
          maxTokens: parsePositiveIntOrNull(o.maxTokens),
          thinking,
          known: Boolean(o.known),
        }
      })
      .filter((m): m is DiscoveredModel => m !== null)
    return { ok: true, models }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, status: null, code: 'aborted', message: '' }
    }
    return { ok: false, status: null, code: null, message: '无法连接服务端，请检查网络后重试' }
  }
}

export async function probeChannelModel(params: {
  channel: string
  model: string
  kind: ProbeKind
  thinking?: ThinkingLevel
}): Promise<DetailedProbeResult> {
  const startedAt = Date.now()
  try {
    const path = '/agent/v2/probe'
    noteFirstPageRequestDispatched(`/api${path}`)
    const body: Record<string, string> = {
      channel: params.channel,
      model: params.model,
      kind: params.kind,
    }
    if (params.kind === 'thinking' && params.thinking) body.thinking = params.thinking
    const res = await fetch(buildUrl(path), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    })
    const raw = await readSafeJson(res)
    const elapsed = Math.max(1, Date.now() - startedAt)
    if (!res.ok) {
      const parsed = readServerError(raw)
      const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
      return { ok: false, latencyMs: elapsed, code: expired ? 'loginRequired' : parsed.code }
    }
    const obj = asObj(raw)
    const latencyMs = typeof obj?.latencyMs === 'number' ? obj.latencyMs : elapsed
    if (!obj || obj.ok !== true) {
      return { ok: false, latencyMs, code: 'probeFailed' }
    }
    return { ok: true, latencyMs, kind: params.kind }
  } catch {
    return { ok: false, latencyMs: Math.max(1, Date.now() - startedAt), code: null }
  }
}

export function useAgentConsole() {
  const bootstrap = shallowRef<ConsoleBootstrap | null>(null)
  const consoleLoading = ref(false)
  const consoleError = ref('')
  const savingSettings = ref(false)
  const settingsError = ref('')
  const settingsConflict = ref(false)
  const probing = ref(false)

  const runOverrides = ref<Record<AgentId, RunOverride | null>>({
    category: null,
    product: null,
    voc: null,
  })
  const seenMap = ref<Record<string, string>>(loadSeenMap())
  const unreadKeys = ref<Record<string, boolean>>({})

  const agents = computed<ConsoleAgentItem[]>(
    () => bootstrap.value?.agents ?? AGENT_IDS.map((id) => ({ id, available: false })),
  )
  const running = computed<ConsoleRunning>(() => bootstrap.value?.running ?? { active: 0, limit: 2, queued: 0 })
  const models = computed<ConsoleModel[]>(() => bootstrap.value?.models ?? [])
  const mcps = computed<McpService[]>(() => bootstrap.value?.mcps ?? [])
  const settings = computed<ConsoleSettings | null>(() => bootstrap.value?.settings ?? null)
  const effective = computed<Record<AgentId, EffectiveRun | null>>(
    () => bootstrap.value?.effective ?? { category: null, product: null, voc: null },
  )

  let consoleController: AbortController | null = null
  let saveController: AbortController | null = null
  let probeController: AbortController | null = null
  let previewController: AbortController | null = null
  let downloadController: AbortController | null = null

  function abortAll(): void {
    consoleController?.abort()
    saveController?.abort()
    probeController?.abort()
    previewController?.abort()
    downloadController?.abort()
  }

  async function loadConsole(): Promise<ConsoleBootstrap | null> {
    consoleController?.abort()
    const controller = new AbortController()
    consoleController = controller
    consoleLoading.value = true
    consoleError.value = ''
    try {
      const path = '/agent/v2/console'
      noteFirstPageRequestDispatched(`/api${path}`)
      const res = await fetch(buildUrl(path), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
        credentials: 'same-origin',
        cache: 'no-store',
      })
      const raw = await readSafeJson(res)
      if (controller.signal.aborted) return bootstrap.value
      if (!res.ok) {
        const parsed = readServerError(raw)
        const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
        consoleError.value = describeConsoleError(
          res.status,
          expired ? 'loginRequired' : parsed.code,
          parsed.message,
          '读取经营台配置失败，请稍后重试',
        )
        return null
      }
      const parsed = parseBootstrap(raw)
      bootstrap.value = parsed
      sharedMcpsRef.value = parsed.mcps
      return parsed
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return bootstrap.value
      }
      consoleError.value = describeConsoleError(null, null, '', '读取经营台配置失败，请稍后重试')
      return null
    } finally {
      if (consoleController === controller) consoleLoading.value = false
    }
  }

  async function saveSettings(payload: {
    revision: number
    global: AgentSettingsEntry
    agents: Record<AgentId, AgentSettingsEntry>
  }): Promise<ConsoleBootstrap | null> {
    if (savingSettings.value) return null
    saveController?.abort()
    const controller = new AbortController()
    saveController = controller
    savingSettings.value = true
    settingsError.value = ''
    settingsConflict.value = false
    try {
      const path = '/agent/v2/settings'
      noteFirstPageRequestDispatched(`/api${path}`)
      const res = await fetch(buildUrl(path), {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
        credentials: 'same-origin',
        cache: 'no-store',
      })
      const raw = await readSafeJson(res)
      if (controller.signal.aborted) return null
      if (!res.ok) {
        const parsed = readServerError(raw)
        const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
        settingsError.value = describeConsoleError(
          res.status,
          expired ? 'loginRequired' : parsed.code,
          parsed.message,
          '保存设置失败，请稍后重试',
        )
        if (res.status === 409 || parsed.code === 'settingsConflict') {
          settingsConflict.value = true
          void loadConsole()
        }
        return null
      }
      const next = parseBootstrap(raw)
      bootstrap.value = next
      sharedMcpsRef.value = next.mcps
      return next
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return null
      }
      settingsError.value = describeConsoleError(null, null, '', '保存设置失败，请稍后重试')
      return null
    } finally {
      if (saveController === controller) savingSettings.value = false
    }
  }

  async function probeModel(choice: ModelChoice): Promise<ProbeResult> {
    probeController?.abort()
    const controller = new AbortController()
    probeController = controller
    probing.value = true
    try {
      const path = '/agent/v2/probe'
      noteFirstPageRequestDispatched(`/api${path}`)
      const res = await fetch(buildUrl(path), {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: choice.channel, model: choice.model, kind: 'stream' }),
        signal: controller.signal,
        credentials: 'same-origin',
        cache: 'no-store',
      })
      const raw = await readSafeJson(res)
      if (controller.signal.aborted) return { ok: false, error: '已取消连通测试' }
      if (!res.ok) {
        const parsed = readServerError(raw)
        const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
        return {
          ok: false,
          error: describeProbeError(res.status, expired ? 'loginRequired' : parsed.code, parsed.message),
        }
      }
      const obj = asObj(raw)
      if (!obj || typeof obj.ok !== 'boolean' || typeof obj.latencyMs !== 'number') {
        return { ok: false, error: '连通测试返回格式异常，请稍后重试' }
      }
      if (!obj.ok) return { ok: false, error: '上游已响应但未通过最小流式校验' }
      return { ok: true, latencyMs: obj.latencyMs }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return { ok: false, error: '已取消连通测试' }
      }
      return { ok: false, error: describeProbeError(null, null, '') }
    } finally {
      if (probeController === controller) probing.value = false
    }
  }

  async function fetchOnePageHtml(agent: AgentId, sessionId: string): Promise<OnePageResult> {
    previewController?.abort()
    const controller = new AbortController()
    previewController = controller
    try {
      const path = exportSubpath(agent, sessionId, 'html')
      noteFirstPageRequestDispatched(`/api${path}`)
      const res = await fetch(buildUrl(path), {
        method: 'GET',
        headers: { Accept: 'text/html' },
        signal: controller.signal,
        credentials: 'same-origin',
        cache: 'no-store',
      })
      if (controller.signal.aborted) return { ok: false, error: '' }
      if (!res.ok) {
        const raw = await readSafeJson(res)
        const parsed = readServerError(raw)
        const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
        return {
          ok: false,
          error: describeExportError(res.status, expired ? 'loginRequired' : parsed.code, parsed.message),
        }
      }
      const html = await res.text()
      if (controller.signal.aborted) return { ok: false, error: '' }
      return { ok: true, html }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return { ok: false, error: '' }
      }
      return { ok: false, error: describeExportError(null, null, '') }
    }
  }

  async function downloadReport(
    agent: AgentId,
    sessionId: string,
    format: ExportFormat,
  ): Promise<DownloadResult> {
    downloadController?.abort()
    const controller = new AbortController()
    downloadController = controller
    try {
      const path = exportSubpath(agent, sessionId, format)
      noteFirstPageRequestDispatched(`/api${path}`)
      const res = await fetch(buildUrl(path), {
        method: 'GET',
        headers: { Accept: format === 'html' ? 'text/html' : 'text/markdown' },
        signal: controller.signal,
        credentials: 'same-origin',
        cache: 'no-store',
      })
      if (controller.signal.aborted) return { ok: false, error: '' }
      if (!res.ok) {
        const raw = await readSafeJson(res)
        const parsed = readServerError(raw)
        const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
        return {
          ok: false,
          error: describeExportError(res.status, expired ? 'loginRequired' : parsed.code, parsed.message),
        }
      }
      const blob = await res.blob()
      if (controller.signal.aborted) return { ok: false, error: '' }
      const filename = parseAttachmentFilename(
        res.headers.get('Content-Disposition'),
        `${agent}-${sessionId}.${format}`,
      )
      if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        a.style.display = 'none'
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      return { ok: true }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return { ok: false, error: '' }
      }
      return { ok: false, error: describeExportError(null, null, '') }
    }
  }

  function setRunOverride(agent: AgentId, override: RunOverride | null): void {
    runOverrides.value = { ...runOverrides.value, [agent]: override }
  }

  function clearRunOverride(agent: AgentId): void {
    setRunOverride(agent, null)
  }

  function resolveEffectiveRun(agent: AgentId): (EffectiveRun & { isOverride: boolean }) | null {
    const base = effective.value[agent]
    const ov = runOverrides.value[agent]
    if (!ov && !base) return null
    const channel = ov?.model?.channel ?? base?.channel
    const model = ov?.model?.model ?? base?.model
    if (!channel || !model) return null
    const matched = models.value.find((m) => m.channel === channel && m.model === model)
    const allowed = matched?.thinking ?? []
    let thinking: ThinkingLevel | null = ov?.thinking ?? base?.thinking ?? null
    if (allowed.length === 0) {
      thinking = null
    } else if (!thinking || !allowed.includes(thinking)) {
      thinking = allowed[0] ?? null
    }
    return {
      channel,
      model,
      thinking,
      ready: matched ? matched.ready : Boolean(base?.ready),
      isOverride: ov !== null,
    }
  }

  function markSessionSeen(agent: AgentId, sessionId: string, updatedAt?: number | string): void {
    const key = seenKey(agent, sessionId)
    const stamp = updatedAt !== undefined && updatedAt !== '' ? String(updatedAt) : 'seen'
    if (seenMap.value[key] !== stamp) {
      const next = { ...seenMap.value, [key]: stamp }
      seenMap.value = next
      persistSeenMap(next)
    }
    if (unreadKeys.value[key]) {
      const nextUnread = { ...unreadKeys.value }
      delete nextUnread[key]
      unreadKeys.value = nextUnread
    }
  }

  function markSessionUnread(agent: AgentId, sessionId: string): void {
    const key = seenKey(agent, sessionId)
    if (!unreadKeys.value[key]) {
      unreadKeys.value = { ...unreadKeys.value, [key]: true }
    }
  }

  function resolveHistoryMark(
    agent: AgentId,
    sessionId: string,
    state: string,
    isCurrent: boolean,
    updatedAt?: number | string,
  ): HistoryMark | null {
    if (state === 'clarifying') return { kind: 'waiting', text: '待补充' }
    if (state === 'draft') return { kind: 'waiting', text: '待确认' }
    if (state === 'blocked') return { kind: 'waiting', text: '无可用数据' }
    if (state === 'failed' || state === 'interrupted') {
      return { kind: 'error', text: '出错' }
    }
    if (state === 'queued') return { kind: 'waiting', text: '排队中' }
    if (state === 'running') {
      return { kind: 'running', text: '运行中' }
    }
    if (!isCurrent) {
      const key = seenKey(agent, sessionId)
      if (unreadKeys.value[key]) return { kind: 'unread', text: '未读' }
      if (state === 'reported' && updatedAt !== undefined && updatedAt !== '') {
        const seen = seenMap.value[key]
        if (seen !== undefined && seen !== 'seen' && seen !== String(updatedAt)) {
          return { kind: 'unread', text: '未读' }
        }
      }
    }
    return null
  }

  activeConsoleReloader = loadConsole

  onBeforeUnmount(() => {
    if (activeConsoleReloader === loadConsole) activeConsoleReloader = null
    abortAll()
  })

  return {
    bootstrap,
    consoleLoading,
    consoleError,
    savingSettings,
    settingsError,
    settingsConflict,
    probing,
    agents,
    running,
    models,
    mcps,
    settings,
    effective,
    runOverrides,
    loadConsole,
    saveSettings,
    probeModel,
    fetchOnePageHtml,
    downloadReport,
    setRunOverride,
    clearRunOverride,
    resolveEffectiveRun,
    markSessionSeen,
    markSessionUnread,
    resolveHistoryMark,
    abortAll,
  }
}
