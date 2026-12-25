import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { buildUrl, noteFirstPageRequestDispatched, type QueryParams } from '../../../api/http'
import { reportUnauthorized } from '../../../auth/authEvents'
import { registerRunningWork } from '../../../auth/session'
import type {
  VocAdviceMap,
  VocCohort,
  VocCoverage,
  VocMarketCoverage,
  VocReport,
  VocScope,
  VocThemeAdvice,
} from './vocReportModel'

export type {
  VocAdviceMap,
  VocCohort,
  VocCoverage,
  VocMarketCoverage,
  VocReport,
  VocScope,
  VocThemeAdvice,
}
export type Scope = VocScope
export type MarketCohort = VocCohort
export type MarketCoverage = VocMarketCoverage
export type Coverage = VocCoverage
export type Report = VocReport

export type VocState =
  | 'clarifying'
  | 'draft'
  | 'running'
  | 'reported'
  | 'blocked'
  | 'stopped'
  | 'interrupted'
  | 'failed'

export interface Variant {
  asin: string
  sku: string
  parentAsin: string | null
  title: string | null
}

export interface VocTextStatus {
  new: number
  complete: number
}

export interface VocProgress {
  total: number
  done: number
  failed: number
}

export interface VocRequest {
  input: string
  market: string
  from?: string | null
  to?: string | null
}

export interface VocErrorPayload {
  code: string
  message: string
}

export interface SessionSummary {
  id: string
  state: VocState
  request: VocRequest
  title: string
  updatedAt: number | string
}

export type VocThinkingLevel = 'low' | 'medium' | 'high' | 'xhigh'

export interface VocRunModelChoice {
  channel: string
  model: string
}

export interface VocRunOverride {
  model?: VocRunModelChoice
  thinking?: VocThinkingLevel
}

export interface VocSessionRun {
  channel: string
  model: string
  thinking: VocThinkingLevel | null
}

export interface Session {
  id: string
  state: VocState
  revision: number
  confirmedRevision: number | null
  runId: string | null
  run: VocSessionRun | null
  request: VocRequest
  scope: VocScope | null
  variants: Variant[]
  coverage: VocCoverage | null
  textStatus: VocTextStatus | null
  progress: VocProgress | null
  report: VocReport | null
  advice: VocAdviceMap
  cursor: number
  error: VocErrorPayload | null
  updatedAt: number | string
}

export class VocApiError extends Error {
  readonly status: number | null
  readonly code: string | null
  readonly aborted: boolean

  constructor(
    message: string,
    status: number | null = null,
    code: string | null = null,
    aborted = false,
  ) {
    super(message)
    this.name = 'VocApiError'
    this.status = status
    this.code = code
    this.aborted = aborted
  }
}

export function describeVocError(err: unknown, fallback = '请求失败，请稍后重试'): string {
  if (err instanceof VocApiError) {
    if (err.aborted) return ''
    switch (err.code) {
      case 'loginRequired':
        return '当前登录已过期或已被撤销，正在返回登录页'
      case 'authUnavailable':
        return '登录校验服务暂时不可用，请稍后重试'
      case 'originRejected':
        return '请求来源校验未通过，请通过站点同源地址访问'
      case 'notFound':
        return '该分析记录不存在或已过期'
      case 'staleRevision':
        return '当前分析范围已更新，请核对最新内容后再操作'
      case 'running':
        return '当前分析正在进行中，请等待完成或先点击停止'
      case 'modelUnavailable':
        return '所选模型当前不可用，请更换其他模型后重试'
      case 'invalidRequest':
        return err.message || '输入内容有误，请检查后重试'
    }
    if (err.status === null) return '无法连接分析服务，请检查网络后重试'
    return err.message || fallback
  }
  if (err instanceof DOMException && err.name === 'AbortError') return ''
  return fallback
}
const VOC_BASE = '/agent/v2/voc/sessions'

interface SseFrame {
  id: number | null
  event: string
  data: unknown
}

function asObj(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function readServerError(body: unknown): { code: string | null; message: string } {
  const root = asObj(body)
  const errObj = asObj(root?.error) ?? root
  const code = typeof errObj?.code === 'string' ? errObj.code : null
  const message = typeof errObj?.message === 'string' ? errObj.message : ''
  return { code, message }
}

async function readSafeBody(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown
  } catch {
    return null
  }
}

async function vocFetchJson<T>(
  method: 'GET' | 'POST',
  subpath: string,
  signal: AbortSignal,
  parse: (raw: unknown) => T,
  options?: { body?: Record<string, unknown>; query?: QueryParams },
): Promise<T> {
  const path = `${VOC_BASE}${subpath}`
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
      throw new VocApiError('Aborted', null, null, true)
    }
    throw new VocApiError('Network failure', null, null)
  }

  const raw = await readSafeBody(res)
  if (!res.ok) {
    const parsed = readServerError(raw)
    const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
    throw new VocApiError(
      parsed.message || `HTTP ${res.status}`,
      res.status,
      expired ? 'loginRequired' : parsed.code,
    )
  }
  return parse(raw)
}

function parseSessionsResponse(raw: unknown): SessionSummary[] {
  const root = asObj(raw)
  if (!root || !Array.isArray(root.sessions)) throw new VocApiError('Invalid sessions response')
  return root.sessions.filter((item): item is SessionSummary => {
    const s = asObj(item)
    return !!s && typeof s.id === 'string' && typeof s.state === 'string'
  })
}

function parseSessionRun(raw: unknown): VocSessionRun | null {
  const r = asObj(raw)
  if (!r || typeof r.channel !== 'string' || typeof r.model !== 'string') return null
  const thinking: VocThinkingLevel | null =
    r.thinking === 'low' || r.thinking === 'medium' || r.thinking === 'high' || r.thinking === 'xhigh'
      ? r.thinking
      : null
  return { channel: r.channel, model: r.model, thinking }
}

function parseSession(raw: unknown): Session {
  const s = asObj(raw)
  if (!s || typeof s.id !== 'string' || typeof s.state !== 'string') {
    throw new VocApiError('Invalid session response')
  }
  return {
    id: s.id,
    state: s.state as VocState,
    revision: typeof s.revision === 'number' ? s.revision : 0,
    confirmedRevision: typeof s.confirmedRevision === 'number' ? s.confirmedRevision : null,
    runId: typeof s.runId === 'string' ? s.runId : null,
    run: parseSessionRun(s.run),
    request: (asObj(s.request) as VocRequest | null) ?? { input: '', market: 'DE' },
    scope: (asObj(s.scope) as Scope | null) ?? null,
    variants: Array.isArray(s.variants) ? (s.variants as Variant[]) : [],
    coverage: (asObj(s.coverage) as Coverage | null) ?? null,
    textStatus: (asObj(s.textStatus) as VocTextStatus | null) ?? null,
    progress: (asObj(s.progress) as VocProgress | null) ?? null,
    report: (asObj(s.report) as Report | null) ?? null,
    advice: (asObj(s.advice) as Record<string, VocThemeAdvice> | null) ?? {},
    cursor: typeof s.cursor === 'number' ? s.cursor : 0,
    error: (asObj(s.error) as VocErrorPayload | null) ?? null,
    updatedAt: typeof s.updatedAt === 'number' || typeof s.updatedAt === 'string' ? s.updatedAt : '',
  }
}

async function vocConnectEvents(
  sessionId: string,
  cursor: number,
  signal: AbortSignal,
  onFrame: (frame: SseFrame) => void,
): Promise<void> {
  const path = `${VOC_BASE}/${encodeURIComponent(sessionId)}/events`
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
      throw new VocApiError('Aborted', null, null, true)
    }
    throw new VocApiError('Network failure', null, null)
  }

  if (!res.ok) {
    const raw = await readSafeBody(res)
    const parsed = readServerError(raw)
    const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
    throw new VocApiError(
      parsed.message || `HTTP ${res.status}`,
      res.status,
      expired ? 'loginRequired' : parsed.code,
    )
  }

  const contentType = res.headers.get('Content-Type') ?? ''
  if (!res.body || !contentType.toLowerCase().includes('text/event-stream')) {
    await res.body?.cancel().catch(() => undefined)
    throw new VocApiError('Invalid SSE stream', res.status)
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
function deriveTitle(sess: Session): string {
  if (sess.scope?.sku) return `${sess.scope.sku} · ${sess.scope.market}`
  if (sess.request.input) return `${sess.request.input} · ${sess.request.market}`
  return '未命名分析'
}

export function useVocAgent() {
  const sessions = shallowRef<SessionSummary[]>([])
  const sessionsLoading = ref(false)
  const sessionsError = ref('')

  const currentSession = shallowRef<Session | null>(null)
  const sessionLoading = ref(false)
  const sessionError = ref('')

  const creating = ref(false)
  const editing = ref(false)
  const confirming = ref(false)
  const stopping = ref(false)

  const streaming = ref(false)
  const streamDisconnected = ref(false)
  const actionError = ref('')

  const pending = computed(
    () => creating.value || editing.value || confirming.value || stopping.value,
  )
  const isRunning = computed(() => currentSession.value?.state === 'running')

  let activeSessionId: string | null = null
  let mutationSeq = 0
  let streamToken = 0
  let listController: AbortController | null = null
  let detailController: AbortController | null = null
  let actionController: AbortController | null = null
  let stopController: AbortController | null = null
  let streamController: AbortController | null = null
  let releaseWork: (() => void) | null = null

  function syncSummary(sess: Session): void {
    const summary: SessionSummary = {
      id: sess.id,
      state: sess.state,
      request: sess.request,
      title: deriveTitle(sess),
      updatedAt: sess.updatedAt || Date.now(),
    }
    const idx = sessions.value.findIndex((s) => s.id === sess.id)
    if (idx < 0) {
      sessions.value = [summary, ...sessions.value]
    } else {
      const next = [...sessions.value]
      next[idx] = { ...next[idx]!, ...summary }
      sessions.value = next
    }
  }

  function applySession(
    next: Session,
    opts?: { expectSessionId?: string; minRevision?: number; expectMutationSeq?: number },
  ): boolean {
    if (opts?.expectSessionId && activeSessionId !== opts.expectSessionId) return false
    if (opts?.expectMutationSeq !== undefined && opts.expectMutationSeq !== mutationSeq) return false
    const cur = currentSession.value
    if (cur && cur.id === next.id && next.revision < cur.revision) return false
    if (opts?.minRevision !== undefined && next.revision < opts.minRevision) return false
    activeSessionId = next.id
    currentSession.value = next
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

  function resetToStart(): void {
    detachStream()
    detailController?.abort()
    actionController?.abort()
    activeSessionId = null
    mutationSeq += 1
    currentSession.value = null
    sessionError.value = ''
    actionError.value = ''
    streamDisconnected.value = false
  }

  function applySseFrame(sessionId: string, frame: SseFrame): boolean {
    const sess = currentSession.value
    if (!sess || sess.id !== sessionId || activeSessionId !== sessionId) return false
    const nextCursor = frame.id !== null ? Math.max(frame.id, sess.cursor) : sess.cursor

    if (frame.event === 'auth') {
      const d = asObj(frame.data)
      if (d?.status === 'revoked') {
        abortAll()
        reportUnauthorized(401, { code: 'loginRequired' })
        return true
      }
      streamDisconnected.value = true
      actionError.value = '登录校验服务暂时不可用，进度连接已中止'
      return true
    }

    if (frame.event === 'reset') {
      const snap = parseSession(frame.data)
      if (snap.revision < sess.revision) return false
      const merged = { ...snap, cursor: Math.max(snap.cursor, nextCursor) }
      if (!applySession(merged, { expectSessionId: sessionId })) return false
      return merged.state !== 'running'
    }

    if (frame.event === 'state') {
      const d = asObj(frame.data)
      if (!d) return false
      if (typeof d.id === 'string' && typeof d.revision === 'number' && typeof d.state === 'string') {
        const snap = parseSession(d)
        if (snap.revision < sess.revision) return false
        const merged = { ...snap, cursor: Math.max(snap.cursor, nextCursor) }
        applySession(merged, { expectSessionId: sessionId })
        return merged.state !== 'running'
      }
      const nextRev = typeof d.revision === 'number' ? d.revision : sess.revision
      if (nextRev < sess.revision) return false
      const updated: Session = {
        ...sess,
        ...(d as Partial<Session>),
        revision: nextRev,
        cursor: nextCursor,
      }
      applySession(updated, { expectSessionId: sessionId })
      return updated.state !== 'running'
    }

    if (frame.event === 'end') {
      const d = asObj(frame.data)
      if (d && typeof d.id === 'string' && typeof d.revision === 'number' && typeof d.state === 'string') {
        const snap = parseSession(d)
        const merged = { ...snap, cursor: Math.max(snap.cursor, nextCursor) }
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
            msg || describeVocError(new VocApiError(msg || '连接已结束', null, code))
        }
      }
      streamDisconnected.value = false
      return true
    }

    currentSession.value = { ...sess, cursor: nextCursor }
    return false
  }
  async function connectStream(
    sessionId: string,
    cursor: number,
    opts?: { retryLeft?: number },
  ): Promise<void> {
    detachStream()
    const token = ++streamToken
    const controller = new AbortController()
    streamController = controller
    streaming.value = true
    streamDisconnected.value = false
    const retryLeft = opts?.retryLeft ?? 1
    let sawTerminal = false

    try {
      await vocConnectEvents(sessionId, cursor, controller.signal, (frame) => {
        if (token !== streamToken) return
        if (applySseFrame(sessionId, frame)) sawTerminal = true
      })
      if (controller.signal.aborted || token !== streamToken) return
      if (sawTerminal) {
        if (currentSession.value?.id === sessionId && currentSession.value.state === 'reported' && !currentSession.value.report) {
          void openSession(sessionId, { force: true })
        }
        void listSessions()
        return
      }
      if (currentSession.value?.id === sessionId && currentSession.value.state === 'running') {
        const snap = await vocFetchJson('GET', `/${encodeURIComponent(sessionId)}`, controller.signal, parseSession)
        if (controller.signal.aborted || token !== streamToken) return
        applySession(snap, { expectSessionId: sessionId })
        if (currentSession.value?.state === 'running') {
          if (retryLeft > 0) {
            void connectStream(sessionId, currentSession.value.cursor, { retryLeft: retryLeft - 1 })
            return
          }
          streamDisconnected.value = true
        } else {
          void listSessions()
        }
      }
    } catch (err) {
      if (controller.signal.aborted || token !== streamToken) return
      const retryable = !(err instanceof VocApiError && err.status !== null && err.status >= 400 && err.status < 500)
      if (retryLeft > 0 && retryable && currentSession.value?.id === sessionId && currentSession.value.state === 'running') {
        void connectStream(sessionId, currentSession.value.cursor, { retryLeft: retryLeft - 1 })
        return
      }
      streamDisconnected.value = true
      const msg = describeVocError(err, '进度连接已断开，可点击重新连接')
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
    void connectStream(sess.id, sess.cursor, { retryLeft: 1 })
  }

  async function listSessions(): Promise<SessionSummary[]> {
    listController?.abort()
    const controller = new AbortController()
    listController = controller
    sessionsLoading.value = true
    sessionsError.value = ''
    try {
      const list = await vocFetchJson('GET', '', controller.signal, parseSessionsResponse)
      if (controller.signal.aborted) return sessions.value
      sessions.value = list
      return list
    } catch (err) {
      if (controller.signal.aborted) return sessions.value
      const msg = describeVocError(err, '读取历史分析记录失败')
      if (msg) sessionsError.value = msg
      return sessions.value
    } finally {
      if (listController === controller) sessionsLoading.value = false
    }
  }

  async function createSession(req: VocRequest): Promise<Session | null> {
    if (creating.value) return null
    actionError.value = ''
    sessionError.value = ''
    detachStream()
    detailController?.abort()
    actionController?.abort()
    const seq = ++mutationSeq
    const controller = new AbortController()
    actionController = controller
    creating.value = true
    try {
      const body: Record<string, unknown> = { input: req.input.trim(), market: req.market }
      if (req.from) body.from = req.from
      if (req.to) body.to = req.to
      const created = await vocFetchJson('POST', '', controller.signal, parseSession, { body })
      if (controller.signal.aborted || seq !== mutationSeq) return null
      streamDisconnected.value = false
      applySession(created, { expectMutationSeq: seq })
      return created
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeVocError(err, '查询可用数据失败')
      if (msg) actionError.value = msg
      return null
    } finally {
      if (actionController === controller) creating.value = false
    }
  }

  async function openSession(id: string, opts?: { force?: boolean }): Promise<Session | null> {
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
    streamDisconnected.value = false
    try {
      const snap = await vocFetchJson('GET', `/${encodeURIComponent(id)}`, controller.signal, parseSession)
      if (controller.signal.aborted || activeSessionId !== id || seq !== mutationSeq) return null
      currentSession.value = snap
      syncSummary(snap)
      if (snap.state === 'running') {
        void connectStream(snap.id, snap.cursor, { retryLeft: 1 })
      }
      return snap
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeVocError(err, '加载分析记录失败')
      if (msg) sessionError.value = msg
      return null
    } finally {
      if (detailController === controller) sessionLoading.value = false
    }
  }
  async function editSession(req: VocRequest): Promise<Session | null> {
    const sess = currentSession.value
    if (!sess || pending.value) return null
    const targetId = sess.id
    const revision = sess.revision
    const seq = ++mutationSeq
    actionError.value = ''
    actionController?.abort()
    const controller = new AbortController()
    actionController = controller
    editing.value = true
    try {
      const body: Record<string, unknown> = { revision, input: req.input.trim(), market: req.market }
      if (req.from) body.from = req.from
      if (req.to) body.to = req.to
      const snap = await vocFetchJson('POST', `/${encodeURIComponent(targetId)}/edit`, controller.signal, parseSession, { body })
      if (controller.signal.aborted) return null
      if (!applySession(snap, { expectSessionId: targetId, minRevision: revision, expectMutationSeq: seq })) return null
      return snap
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeVocError(err, '修改分析范围失败')
      if (msg) actionError.value = msg
      if (err instanceof VocApiError && err.code === 'staleRevision') {
        void openSession(targetId, { force: true })
      }
      return null
    } finally {
      if (actionController === controller) editing.value = false
    }
  }

  async function confirmRun(run?: VocRunOverride | Event): Promise<Session | null> {
    const sess = currentSession.value
    if (!sess || pending.value) return null
    const targetId = sess.id
    const revision = sess.revision
    const seq = ++mutationSeq
    actionError.value = ''
    actionController?.abort()
    const controller = new AbortController()
    actionController = controller
    confirming.value = true
    try {
      const body: Record<string, unknown> = { revision }
      if (run && !(run instanceof Event) && (run.model || run.thinking)) {
        body.run = run
      }
      const snap = await vocFetchJson(
        'POST',
        `/${encodeURIComponent(targetId)}/confirm`,
        controller.signal,
        parseSession,
        { body },
      )
      if (controller.signal.aborted) return null
      if (!applySession(snap, { expectSessionId: targetId, minRevision: revision, expectMutationSeq: seq })) return null
      if (snap.state === 'running') {
        void connectStream(snap.id, snap.cursor, { retryLeft: 1 })
      }
      return snap
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeVocError(err, '开始分析失败')
      if (msg) actionError.value = msg
      if (err instanceof VocApiError && err.code === 'staleRevision') {
        void openSession(targetId, { force: true })
      }
      return null
    } finally {
      if (actionController === controller) confirming.value = false
    }
  }

  async function stopRun(): Promise<Session | null> {
    if (stopping.value) return null
    const sess = currentSession.value
    if (!sess) {
      detachStream()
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
      const snap = await vocFetchJson('POST', `/${encodeURIComponent(targetId)}/stop`, controller.signal, parseSession)
      if (controller.signal.aborted) return null
      detachStream()
      streamDisconnected.value = false
      if (!applySession(snap, { expectSessionId: targetId, minRevision, expectMutationSeq: seq })) return null
      void listSessions()
      return snap
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeVocError(err, '停止分析失败')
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
      await vocFetchJson('POST', `/${encodeURIComponent(sess.id)}/stop`, controller.signal, parseSession).catch(() => null)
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
    sessions,
    sessionsLoading,
    sessionsError,
    currentSession,
    sessionLoading,
    sessionError,
    creating,
    editing,
    confirming,
    stopping,
    pending,
    streaming,
    streamDisconnected,
    actionError,
    isRunning,
    listSessions,
    createSession,
    openSession,
    editSession,
    confirmRun,
    stopRun,
    reconnectStream,
    resetToStart,
    abortAll,
  }
}
