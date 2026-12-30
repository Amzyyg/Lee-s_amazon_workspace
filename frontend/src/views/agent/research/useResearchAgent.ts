import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { buildUrl, noteFirstPageRequestDispatched, type QueryParams } from '../../../api/http'
import { reportUnauthorized } from '../../../auth/authEvents'
import { registerRunningWork } from '../../../auth/session'
import {
  canPerformSessionAction,
  shouldAcceptSessionUpdate,
  type ActionSnapshot,
  type AgentStep,
  type StepState,
  type StepWaiting,
} from '../console/consoleSteps'

export type ResearchEntry = 'category' | 'product'
export type ResearchState =
  | 'clarifying'
  | 'draft'
  | 'queued'
  | 'running'
  | 'reported'
  | 'blocked'
  | 'stopped'
  | 'interrupted'
  | 'failed'
export type ResearchActivePhase = 'collect' | 'model' | null
export type ResearchDepth = 'basic' | 'standard' | 'advanced'
export type ResearchThinkingLevel = 'low' | 'medium' | 'high' | 'xhigh'

export interface ResearchRunModelChoice {
  channel: string
  model: string
}

export interface ResearchRunOverride {
  model?: ResearchRunModelChoice
  thinking?: ResearchThinkingLevel
}

export interface ResearchSessionRun {
  channel: string
  model: string
  thinking: ResearchThinkingLevel | null
}

export interface ResearchCategoryNode {
  id: string
  path: string
}

export interface ResearchBaseDraft {
  market: string | null
  depth: ResearchDepth | null
  object: string | null
}

export interface ResearchCategoryDraft extends ResearchBaseDraft {
  node: ResearchCategoryNode | null
  months: number | null
  topN: number | null
}

export interface ResearchProductDraft extends ResearchBaseDraft {
  keywords: string[]
  asins: string[]
  lengths: string[]
  exclusions: string[]
  supplementScope: string | null
}

export type ResearchDraft = ResearchCategoryDraft | ResearchProductDraft
export type ResearchDraftPatch = Partial<ResearchCategoryDraft> & Partial<ResearchProductDraft>

export interface ResearchQuestionOption {
  value: string
  label: string
  path?: string
}

export interface ResearchQuestion {
  kind: 'market' | 'node' | 'object'
  text: string
  options: ResearchQuestionOption[]
}

export interface ResearchEstimate {
  total: number | null
  reusable: number | null
  estimatedNewCalls: number | null
  authorizedCap: number
}

export interface ResearchGap {
  evidenceSet: string
  label: string
  requested: number | string | null
  available: number | string | null
  reason: string
}

export interface ResearchPlanStep {
  tool: string
  calls: number
}

export interface ResearchPlanService {
  providerId: string
  policyRevision: number
  steps: ResearchPlanStep[]
  plannedCalls: number
  maxBillableCalls: number
  unit: string
  estimatedUnits: number
}

export interface ResearchPlan {
  planId: string
  revision: number
  services: ResearchPlanService[]
}

export interface ResearchConfirmConsent {
  planId: string
  services: Array<{ providerId: string; plannedCalls: number }>
}

export type ResearchSegment = { text: string } | { evidenceId: string }

export interface ResearchMessage {
  id: string
  role: 'user' | 'assistant'
  segments: ResearchSegment[]
  createdAt: number | string
  evidence?: Record<string, ResearchEvidenceItem>
}

export interface ResearchEvidenceWindow {
  start: string | null
  end: string | null
  observedAt: string | null
}

export interface ResearchEvidenceItem {
  label: string | null
  value: number | string | null
  unit: string | null
  display: string | null
  scope: string | null
  window: ResearchEvidenceWindow | null
  denominator: number | string | null
  missingCount: number | null
  sourceCount: number | null
}

export interface ResearchCategoryCard {
  type: string
  rating: 'priority' | 'watch' | 'insufficient'
  window: string | null
  support: ResearchSegment[]
  counter: ResearchSegment[]
  changeCondition: ResearchSegment[]
}

export interface ResearchProductCard {
  name: ResearchSegment[]
  mainSpec: ResearchSegment[]
  backupSpec: ResearchSegment[]
  priceEvidenceId: string | null
  benchmarkAsins: string[]
  improvement: ResearchSegment[]
  support: ResearchSegment[]
  counter: ResearchSegment[]
  validation: ResearchSegment[]
}

export interface ResearchReportColumn {
  key: string
  label: string
  align?: 'left' | 'right' | 'center'
}

export interface ResearchReportTable {
  columns: ResearchReportColumn[]
  rows: Array<Record<string, ResearchSegment>>
}

export interface ResearchReportSection {
  id: string
  title: string
  intro: ResearchSegment[]
  table: ResearchReportTable | null
}

export interface ResearchReport {
  title: string
  observedAt: string | null
  limitations: ResearchSegment[]
  cards: Array<ResearchCategoryCard | ResearchProductCard>
  sections: ResearchReportSection[]
  evidence: Record<string, ResearchEvidenceItem>
}

export interface ResearchErrorPayload {
  code: string
  message: string
  gaps?: ResearchGap[]
}

export interface ResearchSessionSummary {
  id: string
  title: string
  state: ResearchState
  updatedAt: number | string
}

export interface ResearchSession {
  id: string
  entry: ResearchEntry
  title: string
  state: ResearchState
  revision: number
  confirmedRevision: number | null
  draft: ResearchDraft
  question: ResearchQuestion | null
  estimate: ResearchEstimate | null
  plan: ResearchPlan | null
  gaps: ResearchGap[]
  runId: string | null
  run: ResearchSessionRun | null
  report: ResearchReport | null
  messages: ResearchMessage[]
  cursor: number
  error: ResearchErrorPayload | null
  steps: AgentStep[]
  activePhase: ResearchActivePhase
  canContinueWithReadData: boolean
  queuePosition: number | null
  waiting: StepWaiting | null
}

export class ResearchApiError extends Error {
  readonly status: number | null
  readonly code: string | null
  readonly gaps: ResearchGap[]
  readonly aborted: boolean

  constructor(
    message: string,
    status: number | null = null,
    code: string | null = null,
    gaps: ResearchGap[] = [],
    aborted = false,
  ) {
    super(message)
    this.name = 'ResearchApiError'
    this.status = status
    this.code = code
    this.gaps = gaps
    this.aborted = aborted
  }
}

export function describeResearchError(err: unknown, fallback = '请求失败，请稍后重试'): string {
  if (err instanceof ResearchApiError) {
    if (err.aborted) return ''
    switch (err.code) {
      case 'loginRequired':
        return '当前登录已过期或已被撤销，正在返回登录页'
      case 'authUnavailable':
        return '登录校验服务暂时不可用，请稍后重试'
      case 'originRejected':
        return '请求来源校验未通过，请通过站点同源地址访问'
      case 'notFound':
        return '该调研会话不存在或已过期'
      case 'staleRevision':
        return '当前范围已更新，请核对最新内容后再操作'
      case 'planChanged':
        return err.message || '取数计划已变更，已重新计算，请重新确认'
      case 'running':
        return '当前调研正在运行中，请等待完成或先点击停止'
      case 'snapshotGap':
        return '存在数据缺口，仅可选择「仅用已有数据生成报告」'
      case 'modelUnavailable':
        return '所选模型当前不可用，请更换其他模型后重试'
      case 'turnLimit':
        return '当前同时运行已达上限，请稍后再试'
      case 'stepChanged':
        return '当前步骤状态已变化，已刷新最新进度'
      case 'retryUnavailable':
        return '该步骤当前不可重试（结果不明或已达调用上限），请选择跳过'
      case 'invalidRequest':
        return err.message || '请求参数无效，请检查后重试'
    }
    if (err.status === null) return '无法连接调研服务，请检查网络后重试'
    return err.message || fallback
  }
  if (err instanceof DOMException && err.name === 'AbortError') return ''
  return fallback
}

function asObj(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function readServerError(body: unknown): { code: string | null; message: string; gaps: ResearchGap[] } {
  const root = asObj(body)
  const errObj = asObj(root?.error) ?? root
  const code = typeof errObj?.code === 'string' ? errObj.code : null
  const message = typeof errObj?.message === 'string' ? errObj.message : ''
  const gaps = Array.isArray(errObj?.gaps) ? (errObj.gaps as ResearchGap[]) : []
  return { code, message, gaps }
}

async function readSafeBody(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown
  } catch {
    return null
  }
}

function basePrefix(entry: ResearchEntry): string {
  return `/agent/v2/research/${entry}/sessions`
}

async function researchFetchJson<T>(
  entry: ResearchEntry,
  method: 'GET' | 'POST',
  subpath: string,
  signal: AbortSignal,
  parse: (raw: unknown) => T,
  options?: { body?: Record<string, unknown>; query?: QueryParams },
): Promise<T> {
  const path = `${basePrefix(entry)}${subpath}`
  noteFirstPageRequestDispatched(`/api${path}`)
  let res: Response
  try {
    const headers: Record<string, string> = { Accept: 'application/json' }
    let payload: string | undefined
    if (method === 'POST') {
      headers['Content-Type'] = 'application/json'
      payload = JSON.stringify(options?.body ?? {})
    }
    res = await fetch(buildUrl(path, options?.query), {
      method,
      headers,
      body: payload,
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
  } catch (caught) {
    if (signal.aborted || (caught instanceof DOMException && caught.name === 'AbortError')) {
      throw new ResearchApiError('Aborted', null, null, [], true)
    }
    throw new ResearchApiError('Network failure', null, null)
  }

  const raw = await readSafeBody(res)
  if (!res.ok) {
    const parsed = readServerError(raw)
    const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
    throw new ResearchApiError(
      parsed.message || `HTTP ${res.status}`,
      res.status,
      expired ? 'loginRequired' : parsed.code,
      parsed.gaps,
    )
  }
  return parse(raw)
}

function parseSessionsResponse(raw: unknown): ResearchSessionSummary[] {
  const root = asObj(raw)
  if (!root || !Array.isArray(root.sessions)) throw new ResearchApiError('Invalid sessions response')
  return root.sessions.filter((item): item is ResearchSessionSummary => {
    const s = asObj(item)
    return !!s && typeof s.id === 'string' && typeof s.state === 'string'
  })
}

export function resolveEvidenceDisplay(
  evidence: Record<string, ResearchEvidenceItem> | null | undefined,
  evidenceId: string,
): { text: string; missing: boolean } {
  const item = evidence?.[evidenceId]
  if (!item || item.value === null || item.value === undefined) {
    return { text: '未知', missing: true }
  }
  if (typeof item.display !== 'string' || item.display.trim() === '') {
    return { text: '未知', missing: true }
  }
  return { text: item.display, missing: false }
}

function parseEvidenceWindow(raw: unknown): ResearchEvidenceWindow | null {
  const w = asObj(raw)
  if (!w) return null
  const start = typeof w.start === 'string' && w.start.trim() !== '' ? w.start.trim() : null
  const end = typeof w.end === 'string' && w.end.trim() !== '' ? w.end.trim() : null
  const observedAt =
    typeof w.observedAt === 'string' && w.observedAt.trim() !== '' ? w.observedAt.trim() : null
  if (!start && !end && !observedAt) return null
  return { start, end, observedAt }
}

function parseEvidenceMap(raw: unknown): Record<string, ResearchEvidenceItem> {
  const mapObj = asObj(raw)
  if (!mapObj) return {}
  const out: Record<string, ResearchEvidenceItem> = {}
  for (const [id, val] of Object.entries(mapObj)) {
    const item = asObj(val)
    if (!item) continue
    out[id] = {
      label: typeof item.label === 'string' && item.label.trim() !== '' ? item.label : null,
      value:
        typeof item.value === 'number' || typeof item.value === 'string' ? item.value : null,
      unit: typeof item.unit === 'string' ? item.unit : null,
      display: typeof item.display === 'string' ? item.display : null,
      scope: typeof item.scope === 'string' ? item.scope : null,
      window: parseEvidenceWindow(item.window),
      denominator:
        typeof item.denominator === 'number' || typeof item.denominator === 'string'
          ? item.denominator
          : null,
      missingCount: typeof item.missingCount === 'number' ? item.missingCount : null,
      sourceCount:
        typeof item.sourceCount === 'number' && Number.isFinite(item.sourceCount)
          ? item.sourceCount
          : null,
    }
  }
  return out
}

function normalizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const item of raw) {
    if (typeof item === 'string') {
      const t = item.trim()
      if (t !== '') out.push(t)
    } else if (typeof item === 'number' && Number.isFinite(item)) {
      out.push(String(item))
    }
  }
  return out
}

function normalizeDraft(raw: unknown, entry: ResearchEntry): ResearchDraft {
  const d = asObj(raw) ?? {}
  const depth: ResearchDepth | null =
    d.depth === 'basic' || d.depth === 'standard' || d.depth === 'advanced' ? d.depth : null
  const base: ResearchBaseDraft = {
    market: typeof d.market === 'string' && d.market.trim() !== '' ? d.market.trim() : null,
    depth,
    object: typeof d.object === 'string' && d.object.trim() !== '' ? d.object.trim() : null,
  }
  if (entry === 'category') {
    const nodeObj = asObj(d.node)
    const node =
      nodeObj && typeof nodeObj.id === 'string' && typeof nodeObj.path === 'string'
        ? { id: nodeObj.id, path: nodeObj.path }
        : null
    return {
      ...base,
      node,
      months: typeof d.months === 'number' && Number.isFinite(d.months) ? d.months : null,
      topN: typeof d.topN === 'number' && Number.isFinite(d.topN) ? d.topN : null,
    }
  }
  return {
    ...base,
    keywords: normalizeStringList(d.keywords),
    asins: normalizeStringList(d.asins),
    lengths: normalizeStringList(d.lengths),
    exclusions: normalizeStringList(d.exclusions),
    supplementScope:
      typeof d.supplementScope === 'string' && d.supplementScope.trim() !== ''
        ? d.supplementScope.trim()
        : null,
  }
}

function parseMessages(raw: unknown): ResearchMessage[] {
  if (!Array.isArray(raw)) return []
  const out: ResearchMessage[] = []
  for (const item of raw) {
    const m = asObj(item)
    if (!m || typeof m.id !== 'string' || (m.role !== 'user' && m.role !== 'assistant')) continue
    const msg: ResearchMessage = {
      id: m.id,
      role: m.role,
      segments: Array.isArray(m.segments) ? (m.segments as ResearchSegment[]) : [],
      createdAt:
        typeof m.createdAt === 'number' || typeof m.createdAt === 'string' ? m.createdAt : '',
    }
    if (asObj(m.evidence)) {
      msg.evidence = parseEvidenceMap(m.evidence)
    }
    out.push(msg)
  }
  return out
}

function parseSessionRun(raw: unknown): ResearchSessionRun | null {
  const r = asObj(raw)
  if (!r || typeof r.channel !== 'string' || typeof r.model !== 'string') return null
  const thinking: ResearchThinkingLevel | null =
    r.thinking === 'low' || r.thinking === 'medium' || r.thinking === 'high' || r.thinking === 'xhigh'
      ? r.thinking
      : null
  return { channel: r.channel, model: r.model, thinking }
}

function parsePlan(raw: unknown): ResearchPlan | null {
  const p = asObj(raw)
  if (!p || typeof p.planId !== 'string' || typeof p.revision !== 'number' || !Array.isArray(p.services)) {
    return null
  }
  const services: ResearchPlanService[] = p.services
    .map((item) => {
      const s = asObj(item)
      if (!s || typeof s.providerId !== 'string' || typeof s.plannedCalls !== 'number') return null
      const steps: ResearchPlanStep[] = Array.isArray(s.steps)
        ? s.steps
            .map((st) => {
              const o = asObj(st)
              if (!o || typeof o.tool !== 'string' || typeof o.calls !== 'number') return null
              return { tool: o.tool, calls: o.calls }
            })
            .filter((st): st is ResearchPlanStep => st !== null)
        : []
      return {
        providerId: s.providerId,
        policyRevision: typeof s.policyRevision === 'number' ? s.policyRevision : 0,
        steps,
        plannedCalls: s.plannedCalls,
        maxBillableCalls: typeof s.maxBillableCalls === 'number' ? s.maxBillableCalls : 0,
        unit: typeof s.unit === 'string' ? s.unit : 'request',
        estimatedUnits: typeof s.estimatedUnits === 'number' ? s.estimatedUnits : s.plannedCalls,
      }
    })
    .filter((s): s is ResearchPlanService => s !== null)
  return { planId: p.planId, revision: p.revision, services }
}

const VALID_STEP_STATES: ReadonlySet<string> = new Set([
  'pending',
  'running',
  'done',
  'failed',
  'skipped',
  'stopped',
])

function parseSteps(raw: unknown): AgentStep[] {
  if (!Array.isArray(raw)) return []
  const out: AgentStep[] = []
  for (const item of raw) {
    const o = asObj(item)
    if (!o || typeof o.id !== 'string' || !VALID_STEP_STATES.has(String(o.state))) continue
    const errObj = asObj(o.error)
    out.push({
      id: o.id,
      title: typeof o.title === 'string' && o.title.trim() !== '' ? o.title : null,
      state: o.state as StepState,
      paid: Boolean(o.paid),
      startedAt: typeof o.startedAt === 'number' || typeof o.startedAt === 'string' ? o.startedAt : null,
      elapsedMs: typeof o.elapsedMs === 'number' && Number.isFinite(o.elapsedMs) ? o.elapsedMs : null,
      condition: typeof o.condition === 'string' && o.condition.trim() !== '' ? o.condition : null,
      rule: typeof o.rule === 'string' && o.rule.trim() !== '' ? o.rule : null,
      truncated: typeof o.truncated === 'boolean' ? o.truncated : null,
      done: typeof o.done === 'number' && Number.isFinite(o.done) ? o.done : null,
      total: typeof o.total === 'number' && Number.isFinite(o.total) ? o.total : null,
      error:
        errObj && typeof errObj.message === 'string'
          ? { code: typeof errObj.code === 'string' ? errObj.code : '', message: errObj.message }
          : null,
    })
  }
  return out
}

function parseWaiting(raw: unknown): StepWaiting | null {
  const w = asObj(raw)
  if (!w || typeof w.stepId !== 'string' || typeof w.message !== 'string') return null
  return { stepId: w.stepId, message: w.message, canRetry: Boolean(w.canRetry) }
}

function parseSession(raw: unknown): ResearchSession {
  const s = asObj(raw)
  if (!s || typeof s.id !== 'string' || typeof s.state !== 'string' || typeof s.revision !== 'number') {
    throw new ResearchApiError('Invalid session response')
  }
  const entry: ResearchEntry = s.entry === 'product' ? 'product' : 'category'
  const rawReport = asObj(s.report)
  const report: ResearchReport | null = rawReport
    ? {
        ...(rawReport as unknown as ResearchReport),
        limitations: Array.isArray(rawReport.limitations)
          ? (rawReport.limitations as ResearchSegment[])
          : [],
        cards: Array.isArray(rawReport.cards)
          ? (rawReport.cards as Array<ResearchCategoryCard | ResearchProductCard>)
          : [],
        sections: Array.isArray(rawReport.sections)
          ? (rawReport.sections as ResearchReportSection[])
          : [],
        evidence: parseEvidenceMap(rawReport.evidence),
      }
    : null
  const activePhase: ResearchActivePhase =
    s.activePhase === 'collect' || s.activePhase === 'model' ? s.activePhase : null
  return {
    ...(s as unknown as ResearchSession),
    entry,
    draft: normalizeDraft(s.draft, entry),
    plan: parsePlan(s.plan),
    run: parseSessionRun(s.run),
    report,
    gaps: Array.isArray(s.gaps) ? (s.gaps as ResearchGap[]) : [],
    messages: parseMessages(s.messages),
    cursor: typeof s.cursor === 'number' ? s.cursor : 0,
    steps: parseSteps(s.steps),
    activePhase,
    canContinueWithReadData: Boolean(s.canContinueWithReadData),
    queuePosition:
      s.state === 'queued' && typeof s.queuePosition === 'number' && Number.isFinite(s.queuePosition)
        ? s.queuePosition
        : null,
    waiting: parseWaiting(s.waiting),
  }
}

interface SseFrame {
  id: number | null
  event: string
  data: unknown
}

async function researchConnectEvents(
  entry: ResearchEntry,
  sessionId: string,
  cursor: number,
  signal: AbortSignal,
  onFrame: (frame: SseFrame) => void,
): Promise<void> {
  const path = `${basePrefix(entry)}/${encodeURIComponent(sessionId)}/events`
  noteFirstPageRequestDispatched(`/api${path}`)
  let res: Response
  try {
    res = await fetch(buildUrl(path, { cursor }), {
      method: 'GET',
      headers: { Accept: 'text/event-stream' },
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
  } catch (caught) {
    if (signal.aborted || (caught instanceof DOMException && caught.name === 'AbortError')) {
      throw new ResearchApiError('Aborted', null, null, [], true)
    }
    throw new ResearchApiError('Stream network failure', null, null)
  }

  if (!res.ok) {
    const raw = await readSafeBody(res)
    const parsed = readServerError(raw)
    const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
    throw new ResearchApiError(
      parsed.message || `HTTP ${res.status}`,
      res.status,
      expired ? 'loginRequired' : parsed.code,
      parsed.gaps,
    )
  }

  const contentType = res.headers.get('Content-Type') ?? ''
  if (!res.body || !contentType.toLowerCase().includes('text/event-stream')) {
    await res.body?.cancel().catch(() => undefined)
    throw new ResearchApiError('Invalid SSE stream', res.status)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let frameId: number | null = null
  let eventName = 'message'
  let dataLines: string[] = []

  const flushFrame = (): void => {
    if (dataLines.length === 0 && frameId === null && eventName === 'message') return
    const rawText = dataLines.join('\n')
    let parsed: unknown = null
    if (rawText !== '') {
      try {
        parsed = JSON.parse(rawText) as unknown
      } catch {
        parsed = null
      }
    }
    const id = frameId
    const ev = eventName
    frameId = null
    eventName = 'message'
    dataLines = []
    onFrame({ id, event: ev, data: parsed })
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl = buffer.indexOf('\n')
      while (nl >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, '')
        buffer = buffer.slice(nl + 1)
        if (line === '') {
          flushFrame()
        } else if (!line.startsWith(':')) {
          const colon = line.indexOf(':')
          const field = colon >= 0 ? line.slice(0, colon) : line
          const rawVal = colon >= 0 ? line.slice(colon + 1).replace(/^ /, '') : ''
          if (field === 'id' && /^\d+$/.test(rawVal)) frameId = Number(rawVal)
          else if (field === 'event' && rawVal !== '') eventName = rawVal
          else if (field === 'data') dataLines.push(rawVal)
        }
        nl = buffer.indexOf('\n')
      }
    }
    buffer += decoder.decode()
    if (buffer.trim() !== '') {
      for (const rawLine of buffer.split(/\r?\n/)) {
        if (rawLine === '') flushFrame()
        else if (rawLine.startsWith('data:')) dataLines.push(rawLine.slice(5).replace(/^ /, ''))
      }
    }
    flushFrame()
  } finally {
    reader.releaseLock()
  }
}

export function useResearchAgent(entry: ResearchEntry) {
  const sessions = shallowRef<ResearchSessionSummary[]>([])
  const sessionsLoading = ref(false)
  const sessionsError = ref('')

  const currentSession = shallowRef<ResearchSession | null>(null)
  const sessionLoading = ref(false)
  const sessionError = ref('')

  const creating = ref(false)
  const sending = ref(false)
  const editing = ref(false)
  const confirming = ref(false)
  const stopping = ref(false)
  const pendingUserMessage = shallowRef<ResearchMessage | null>(null)

  const streaming = ref(false)
  const streamResumed = ref(false)
  const streamDisconnected = ref(false)
  const streamReconnectAttempt = ref(0)
  const streamRecovered = ref(false)
  const stepActionPending = ref(false)
  const liveDelta = ref('')
  const actionError = ref('')
  const stalePlan = shallowRef<ActionSnapshot | null>(null)
  const planStale = computed(() => {
    const stale = stalePlan.value
    const sess = currentSession.value
    return Boolean(
      stale && sess && stale.sessionId === sess.id &&
      stale.revision === sess.revision && stale.planId === (sess.plan?.planId ?? null),
    )
  })

  const pending = computed(
    () =>
      creating.value ||
      sending.value ||
      editing.value ||
      confirming.value ||
      stopping.value ||
      stepActionPending.value,
  )
  const isRunning = computed(() => currentSession.value?.state === 'running')
  const isQueued = computed(() => currentSession.value?.state === 'queued')

  function isLiveState(state: ResearchState | null | undefined): boolean {
    return state === 'running' || state === 'queued'
  }

  let activeSessionId: string | null = null
  let mutationSeq = 0
  let streamToken = 0
  let listController: AbortController | null = null
  let detailController: AbortController | null = null
  let actionController: AbortController | null = null
  let stopController: AbortController | null = null
  let streamController: AbortController | null = null
  let releaseWork: (() => void) | null = null

  function syncSummary(sess: ResearchSession): void {
    const summary: ResearchSessionSummary = {
      id: sess.id,
      title: sess.title,
      state: sess.state,
      updatedAt: Date.now(),
    }
    const idx = sessions.value.findIndex((s) => s.id === sess.id)
    if (idx < 0) {
      sessions.value = [summary, ...sessions.value]
    } else {
      const next = [...sessions.value]
      next[idx] = { ...next[idx]!, title: summary.title, state: summary.state }
      sessions.value = next
    }
  }

  function currentSnapshot(): ActionSnapshot | null {
    const sess = currentSession.value
    if (!sess) return null
    return {
      sessionId: sess.id,
      revision: sess.revision,
      planId: sess.plan?.planId ?? null,
      planRevision: sess.plan?.revision ?? null,
    }
  }

  function applySession(
    next: ResearchSession,
    opts?: { expectSessionId?: string; minRevision?: number; expectMutationSeq?: number },
  ): boolean {
    if (opts?.expectSessionId && activeSessionId !== opts.expectSessionId) return false
    if (opts?.expectMutationSeq !== undefined && opts.expectMutationSeq !== mutationSeq) return false
    const cur = currentSession.value
    if (!shouldAcceptSessionUpdate(cur, next)) return false
    if (opts?.minRevision !== undefined && next.revision < opts.minRevision) return false
    activeSessionId = next.id
    currentSession.value = next
    if (!planStale.value) stalePlan.value = null
    syncSummary(next)
    return true
  }

  function detachStream(): void {
    streamToken += 1
    streamController?.abort()
    streamController = null
    streaming.value = false
  }

  function abortAll(): void {
    detachStream()
    listController?.abort()
    detailController?.abort()
    actionController?.abort()
    stopController?.abort()
  }

  function resetToNew(): void {
    detachStream()
    detailController?.abort()
    actionController?.abort()
    activeSessionId = null
    mutationSeq += 1
    currentSession.value = null
    stalePlan.value = null
    pendingUserMessage.value = null
    liveDelta.value = ''
    streamResumed.value = false
    streamDisconnected.value = false
    streamReconnectAttempt.value = 0
    streamRecovered.value = false
    sessionError.value = ''
    actionError.value = ''
  }

  function applySseFrame(sessionId: string, frame: SseFrame): boolean {
    const sess = currentSession.value
    if (!sess || sess.id !== sessionId || activeSessionId !== sessionId) return false
    if (frame.id !== null && frame.id < sess.cursor) return false
    const nextCursor = frame.id !== null ? frame.id : sess.cursor

    if (frame.event === 'auth') {
      const d = asObj(frame.data)
      if (d?.status === 'revoked') {
        abortAll()
        reportUnauthorized(401, { code: 'loginRequired' })
        return true
      }
      streamDisconnected.value = true
      actionError.value = '登录校验服务暂时不可用，流式连接已中止'
      return true
    }

    if (streamReconnectAttempt.value > 0 || streamDisconnected.value) {
      streamRecovered.value = true
      streamDisconnected.value = false
    }

    if (frame.event === 'reset') {
      const snap = parseSession(frame.data)
      const effectiveCursor = frame.id !== null ? Math.max(snap.cursor, frame.id) : snap.cursor
      const merged = { ...snap, cursor: effectiveCursor }
      if (!applySession(merged, { expectSessionId: sessionId })) return false
      if (!isLiveState(merged.state)) liveDelta.value = ''
      return !isLiveState(merged.state)
    }

    if (frame.event === 'state') {
      const d = asObj(frame.data)
      if (!d) return false
      if (typeof d.id === 'string' && typeof d.revision === 'number' && typeof d.state === 'string') {
        const snap = parseSession(d)
        const effectiveCursor = frame.id !== null ? Math.max(snap.cursor, frame.id) : snap.cursor
        const merged = { ...snap, cursor: effectiveCursor }
        if (!applySession(merged, { expectSessionId: sessionId })) return false
        return !isLiveState(merged.state)
      }
      const nextRev = typeof d.revision === 'number' ? d.revision : sess.revision
      const patchCursor =
        typeof d.cursor === 'number' && Number.isFinite(d.cursor) ? d.cursor : nextCursor
      const updated: ResearchSession = {
        ...sess,
        ...(d as Partial<ResearchSession>),
        revision: nextRev,
        cursor: patchCursor,
        steps: Array.isArray(d.steps) ? parseSteps(d.steps) : sess.steps,
        waiting: 'waiting' in d ? parseWaiting(d.waiting) : sess.waiting,
      }
      if (!applySession(updated, { expectSessionId: sessionId })) return false
      return !isLiveState(updated.state)
    }

    if (frame.event === 'delta') {
      const d = asObj(frame.data)
      const text = typeof d?.text === 'string' ? d.text : ''
      if (text) liveDelta.value += text
      currentSession.value = { ...sess, cursor: nextCursor }
      return false
    }

    if (frame.event === 'end') {
      const d = asObj(frame.data)
      if (d && typeof d.id === 'string' && typeof d.revision === 'number' && typeof d.state === 'string') {
        const snap = parseSession(d)
        const effectiveCursor = frame.id !== null ? Math.max(snap.cursor, frame.id) : snap.cursor
        const merged = { ...snap, cursor: effectiveCursor }
        applySession(merged, { expectSessionId: sessionId })
      } else {
        currentSession.value = { ...sess, cursor: nextCursor }
        const errObj = asObj(d?.error)
        if (errObj) {
          const code = typeof errObj.code === 'string' ? errObj.code : null
          const msg = typeof errObj.message === 'string' ? errObj.message : ''
          if (code === 'loginRequired') {
            abortAll()
            reportUnauthorized(401, { code: 'loginRequired' })
            return true
          }
          actionError.value =
            msg || describeResearchError(new ResearchApiError(msg || '连接已结束', null, code))
        }
      }
      liveDelta.value = ''
      streamResumed.value = false
      streamDisconnected.value = false
      streamReconnectAttempt.value = 0
      streamRecovered.value = false
      return true
    }

    currentSession.value = { ...sess, cursor: nextCursor }
    return false
  }

  async function connectStream(
    sessionId: string,
    cursor: number,
    opts?: { resumed?: boolean; retryLeft?: number },
  ): Promise<void> {
    detachStream()
    const token = ++streamToken
    const controller = new AbortController()
    streamController = controller
    streaming.value = true
    streamDisconnected.value = false
    if (opts?.resumed) streamResumed.value = true
    const retryLeft = opts?.retryLeft ?? 1
    let sawTerminal = false

    try {
      await researchConnectEvents(entry, sessionId, cursor, controller.signal, (frame) => {
        if (token !== streamToken) return
        if (applySseFrame(sessionId, frame)) sawTerminal = true
      })
      if (controller.signal.aborted || token !== streamToken) return
      if (sawTerminal) {
        void listSessions()
        return
      }
      if (currentSession.value?.id === sessionId && isLiveState(currentSession.value.state)) {
        const snap = await researchFetchJson(
          entry,
          'GET',
          `/${encodeURIComponent(sessionId)}`,
          controller.signal,
          parseSession,
        )
        if (controller.signal.aborted || token !== streamToken) return
        applySession(snap, { expectSessionId: sessionId })
        if (isLiveState(currentSession.value?.state)) {
          if (retryLeft > 0) {
            streamReconnectAttempt.value += 1
            streamRecovered.value = false
            void connectStream(sessionId, currentSession.value!.cursor, { resumed: true, retryLeft: retryLeft - 1 })
            return
          }
          streamDisconnected.value = true
          streamRecovered.value = false
        } else {
          liveDelta.value = ''
          streamResumed.value = false
          streamReconnectAttempt.value = 0
          streamRecovered.value = false
          void listSessions()
        }
      }
    } catch (err) {
      if (controller.signal.aborted || token !== streamToken) return
      const retryable = !(err instanceof ResearchApiError && err.status !== null && err.status >= 400 && err.status < 500)
      if (retryLeft > 0 && retryable && currentSession.value?.id === sessionId && isLiveState(currentSession.value.state)) {
        streamReconnectAttempt.value += 1
        streamRecovered.value = false
        void connectStream(sessionId, currentSession.value.cursor, { resumed: true, retryLeft: retryLeft - 1 })
        return
      }
      streamDisconnected.value = true
      streamRecovered.value = false
      const msg = describeResearchError(err, '流式连接已断开，可点击重新连接')
      if (msg) actionError.value = msg
    } finally {
      if (streamController === controller) {
        streamController = null
        streaming.value = false
      }
    }
  }

  function reconnectStream(): void {
    const sess = currentSession.value
    if (!sess) return
    actionError.value = ''
    streamReconnectAttempt.value += 1
    streamRecovered.value = false
    void connectStream(sess.id, sess.cursor, { resumed: true, retryLeft: 1 })
  }

  async function listSessions(): Promise<ResearchSessionSummary[]> {
    listController?.abort()
    const controller = new AbortController()
    listController = controller
    sessionsLoading.value = true
    sessionsError.value = ''
    try {
      const list = await researchFetchJson(entry, 'GET', '', controller.signal, parseSessionsResponse)
      if (controller.signal.aborted) return sessions.value
      sessions.value = list
      return list
    } catch (err) {
      if (controller.signal.aborted) return sessions.value
      const msg = describeResearchError(err, '读取调研会话列表失败')
      if (msg) sessionsError.value = msg
      return sessions.value
    } finally {
      if (listController === controller) sessionsLoading.value = false
    }
  }

  async function createSession(): Promise<ResearchSession | null> {
    if (creating.value) return null
    actionError.value = ''
    sessionError.value = ''
    pendingUserMessage.value = null
    detachStream()
    detailController?.abort()
    actionController?.abort()
    const seq = ++mutationSeq
    const controller = new AbortController()
    actionController = controller
    creating.value = true
    try {
      const created = await researchFetchJson(entry, 'POST', '', controller.signal, parseSession)
      if (controller.signal.aborted || seq !== mutationSeq) return null
      liveDelta.value = ''
      streamResumed.value = false
      streamDisconnected.value = false
      applySession(created, { expectMutationSeq: seq })
      return created
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeResearchError(err, '新建调研会话失败')
      if (msg) actionError.value = msg
      return null
    } finally {
      if (actionController === controller) creating.value = false
    }
  }

  async function openSession(id: string, opts?: { force?: boolean }): Promise<ResearchSession | null> {
    if (!opts?.force && currentSession.value?.id === id && !sessionError.value && !streamDisconnected.value) {
      return currentSession.value
    }
    detachStream()
    detailController?.abort()
    actionController?.abort()
    activeSessionId = id
    const seq = ++mutationSeq
    const controller = new AbortController()
    detailController = controller
    sessionLoading.value = true
    sessionError.value = ''
    actionError.value = ''
    pendingUserMessage.value = null
    liveDelta.value = ''
    streamResumed.value = false
    streamDisconnected.value = false
    try {
      const snap = await researchFetchJson(entry, 'GET', `/${encodeURIComponent(id)}`, controller.signal, parseSession)
      if (controller.signal.aborted || activeSessionId !== id || seq !== mutationSeq) return null
      if (!applySession(snap, { expectSessionId: id, expectMutationSeq: seq })) {
        return currentSession.value
      }
      if (isLiveState(snap.state)) {
        void connectStream(snap.id, snap.cursor, { resumed: true, retryLeft: 1 })
      }
      return snap
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeResearchError(err, '加载调研会话失败')
      if (msg) sessionError.value = msg
      return null
    } finally {
      if (detailController === controller) sessionLoading.value = false
    }
  }

  async function sendMessage(content: string, run?: ResearchRunOverride): Promise<ResearchSession | null> {
    const trimmed = content.trim()
    if (!trimmed || pending.value) return null
    actionError.value = ''
    pendingUserMessage.value = {
      id: `__pending_user_${Date.now()}`,
      role: 'user',
      segments: [{ text: trimmed }],
      createdAt: Date.now(),
    }
    let target = currentSession.value
    if (!target) {
      target = await createSession()
      if (!target) {
        pendingUserMessage.value = null
        return null
      }
      pendingUserMessage.value = {
        id: `__pending_user_${Date.now()}`,
        role: 'user',
        segments: [{ text: trimmed }],
        createdAt: Date.now(),
      }
    }
    const targetId = target.id
    const minRevision = target.revision
    const seq = ++mutationSeq
    actionController?.abort()
    const controller = new AbortController()
    actionController = controller
    sending.value = true
    try {
      const body: Record<string, unknown> = { content: trimmed }
      if (run && (run.model || run.thinking)) body.run = run
      const snap = await researchFetchJson(
        entry,
        'POST',
        `/${encodeURIComponent(targetId)}/send`,
        controller.signal,
        parseSession,
        { body },
      )
      if (controller.signal.aborted) return null
      pendingUserMessage.value = null
      if (!applySession(snap, { expectSessionId: targetId, minRevision, expectMutationSeq: seq })) return null
      if (snap.state === 'running') {
        void connectStream(snap.id, snap.cursor, { resumed: false, retryLeft: 1 })
      }
      return snap
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeResearchError(err, '发送内容失败')
      if (msg) actionError.value = msg
      return null
    } finally {
      if (actionController === controller) {
        sending.value = false
        pendingUserMessage.value = null
      }
    }
  }

  async function editDraft(
    patch: ResearchDraftPatch,
    expected?: ActionSnapshot,
  ): Promise<ResearchSession | null> {
    const sess = currentSession.value
    if (
      !sess ||
      pending.value ||
      !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentSnapshot(), expected })
    ) {
      return null
    }
    const targetId = sess.id
    const revision = sess.revision
    const seq = ++mutationSeq
    actionError.value = ''
    actionController?.abort()
    const controller = new AbortController()
    actionController = controller
    editing.value = true
    try {
      const snap = await researchFetchJson(
        entry,
        'POST',
        `/${encodeURIComponent(targetId)}/edit`,
        controller.signal,
        parseSession,
        { body: { revision, patch } },
      )
      if (controller.signal.aborted) return null
      if (!applySession(snap, { expectSessionId: targetId, minRevision: revision, expectMutationSeq: seq })) return null
      stalePlan.value = null
      return snap
    } catch (err) {
      if (controller.signal.aborted) return null
      if (err instanceof ResearchApiError && err.code === 'staleRevision') {
        await openSession(targetId, { force: true })
      } else {
        const msg = describeResearchError(err, '修改调研范围失败')
        if (msg) actionError.value = msg
      }
      return null
    } finally {
      if (actionController === controller) editing.value = false
    }
  }

  async function confirmRun(
    useExistingOnly: boolean,
    run?: ResearchRunOverride,
    consent?: ResearchConfirmConsent,
    expected?: ActionSnapshot,
  ): Promise<ResearchSession | null> {
    const sess = currentSession.value
    const shown = currentSnapshot()
    if (
      !sess ||
      pending.value ||
      (!useExistingOnly && planStale.value) ||
      !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown, expected })
    ) {
      return null
    }
    const targetId = sess.id
    const revision = sess.revision
    const seq = ++mutationSeq
    actionError.value = ''
    actionController?.abort()
    const controller = new AbortController()
    actionController = controller
    confirming.value = true
    let shouldRecalculate = false
    let recalculateMessage = ''
    try {
      const body: Record<string, unknown> = { revision, useExistingOnly }
      if (run && (run.model || run.thinking)) body.run = run
      if (!useExistingOnly && consent) body.consent = consent
      const snap = await researchFetchJson(
        entry,
        'POST',
        `/${encodeURIComponent(targetId)}/confirm`,
        controller.signal,
        parseSession,
        { body },
      )
      if (controller.signal.aborted) return null
      if (!applySession(snap, { expectSessionId: targetId, minRevision: revision, expectMutationSeq: seq })) return null
      if (isLiveState(snap.state)) {
        void connectStream(snap.id, snap.cursor, { resumed: false, retryLeft: 1 })
      }
      return snap
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeResearchError(err, '确认并开始生成报告失败')
      if (err instanceof ResearchApiError && err.code === 'planChanged') {
        stalePlan.value = shown
        shouldRecalculate = true
        recalculateMessage = msg || '取数计划已变更，已重新计算，请重新确认'
      } else {
        if (msg) actionError.value = msg
        if (err instanceof ResearchApiError && err.code === 'staleRevision') {
          void openSession(targetId, { force: true })
        }
      }
      return null
    } finally {
      if (actionController === controller) confirming.value = false
      if (shouldRecalculate && seq === mutationSeq) {
        const refreshed = await editDraft({})
        if (refreshed !== null) {
          if (currentSession.value === refreshed && activeSessionId === targetId) {
            actionError.value = recalculateMessage
          }
        } else if (
          activeSessionId === targetId && stalePlan.value === shown && planStale.value &&
          !sessionLoading.value && !sessionError.value && !actionError.value
        ) {
          actionError.value = '取数计划已变更，自动重算失败，请点击「重新计算次数」后再确认'
        }
      }
    }
  }

  async function stepAction(
    stepId: string,
    action: 'retry' | 'skip',
    expected?: ActionSnapshot,
  ): Promise<ResearchSession | null> {
    const sess = currentSession.value
    if (
      !sess ||
      !sess.runId ||
      stepActionPending.value ||
      !canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentSnapshot(), expected })
    ) {
      return null
    }
    const targetId = sess.id
    const seq = ++mutationSeq
    actionError.value = ''
    actionController?.abort()
    const controller = new AbortController()
    actionController = controller
    stepActionPending.value = true
    try {
      const snap = await researchFetchJson(
        entry,
        'POST',
        `/${encodeURIComponent(targetId)}/step`,
        controller.signal,
        parseSession,
        { body: { runId: sess.runId, stepId, action } },
      )
      if (controller.signal.aborted) return null
      if (!applySession(snap, { expectSessionId: targetId, expectMutationSeq: seq })) return null
      if (isLiveState(snap.state) && !streaming.value) {
        void connectStream(snap.id, snap.cursor, { resumed: true, retryLeft: 1 })
      }
      return snap
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeResearchError(err, action === 'retry' ? '重试步骤失败' : '跳过步骤失败')
      if (msg) actionError.value = msg
      if (err instanceof ResearchApiError && err.code === 'stepChanged') {
        void openSession(targetId, { force: true })
      }
      return null
    } finally {
      if (actionController === controller) stepActionPending.value = false
    }
  }

  async function stopRun(expected?: ActionSnapshot | Event): Promise<ResearchSession | null> {
    if (stopping.value || sessionLoading.value) return null
    if (sending.value || creating.value) {
      actionController?.abort()
      sending.value = false
      creating.value = false
      pendingUserMessage.value = null
    }
    const sess = currentSession.value
    if (!sess) {
      detachStream()
      return null
    }
    const expectedSnap = expected && !(expected instanceof Event) ? expected : undefined
    if (!canPerformSessionAction({ sessionLoading: sessionLoading.value, shown: currentSnapshot(), expected: expectedSnap })) {
      return null
    }
    const targetId = sess.id
    const minRevision = sess.revision
    const seq = ++mutationSeq
    stopController?.abort()
    const controller = new AbortController()
    stopController = controller
    stopping.value = true
    actionError.value = ''
    try {
      const snap = await researchFetchJson(
        entry,
        'POST',
        `/${encodeURIComponent(targetId)}/stop`,
        controller.signal,
        parseSession,
      )
      if (controller.signal.aborted) return null
      detachStream()
      liveDelta.value = ''
      streamResumed.value = false
      streamDisconnected.value = false
      if (!applySession(snap, { expectSessionId: targetId, minRevision, expectMutationSeq: seq })) return null
      void listSessions()
      return snap
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeResearchError(err, '停止调研失败')
      if (msg) actionError.value = msg
      return null
    } finally {
      if (stopController === controller) stopping.value = false
    }
  }

  async function stopRunningForLogout(): Promise<void> {
    const sess = currentSession.value
    if (sess && sess.state === 'running') {
      const controller = new AbortController()
      await researchFetchJson(
        entry,
        'POST',
        `/${encodeURIComponent(sess.id)}/stop`,
        controller.signal,
        parseSession,
      ).catch(() => null)
    }
    detachStream()
  }

  onMounted(() => {
    releaseWork = registerRunningWork({
      isRunning: () => isRunning.value || pending.value,
      stop: stopRunningForLogout,
    })
  })

  onBeforeUnmount(() => {
    releaseWork?.()
    releaseWork = null
    abortAll()
  })

  return {
    entry,
    sessions,
    sessionsLoading,
    sessionsError,
    currentSession,
    sessionLoading,
    sessionError,
    creating,
    sending,
    editing,
    confirming,
    stopping,
    pending,
    pendingUserMessage,
    streaming,
    streamResumed,
    streamDisconnected,
    streamReconnectAttempt,
    streamRecovered,
    stepActionPending,
    liveDelta,
    actionError,
    planStale,
    isRunning,
    isQueued,
    listSessions,
    createSession,
    openSession,
    sendMessage,
    editDraft,
    confirmRun,
    stepAction,
    stopRun,
    reconnectStream,
    resetToNew,
    abortAll,
  }
}
