// Pure helpers for the Agent M1 pages: reasoning capability tables, channel drafts, validation, selection availability and
// the streaming-transcript reducer. No DOM, no storage, no network (unit-testable under node).
import { ApiError } from '../../api/http'
import type { ToolFrame } from '../../types/agent'
import type { KnowledgeSource, ResourceTrace, ToolTraceStatus } from '../../types/agentWorkspace'
import { t, type MessageKey } from '../../i18n'
import {
  IMAGE_MIME_TYPES,
  DISPLAY_CURRENCIES,
  THINKING_LEVELS,
  type AgentModel,
  type BusinessOptions,
  type BusinessScope,
  type BusinessShop,
  type CompactionPhase,
  type Channel,
  type ChannelWrite,
  type Conversation,
  type DiscoveredModel,
  type DisplayCurrency,
  type EvidenceRef,
  type DiscoverRequest,
  type ImageMime,
  type Message,
  type MessageImage,
  type ModelRecommendation,
  type Protocol,
  type ReasoningMode,
  type RunLimits,
  type Selection,
  type SettingsWrite,
  type StreamFrame,
  type Thinking,
} from '../../types/agent'

export const DEFAULT_CONTEXT_WINDOW = 32768
export const DEFAULT_MAX_TOKENS = 4096
export const MAX_MODELS_PER_CHANNEL = 50

/** Contract: allowed reasoning modes per protocol. */
export const MODES_BY_PROTOCOL: Record<Protocol, readonly ReasoningMode[]> = {
  'openai-completions': ['none', 'effort', 'deepseek'],
  'openai-responses': ['none', 'effort'],
  'anthropic-messages': ['none', 'budget', 'adaptive'],
}

/** Contract: allowed thinking levels per reasoning mode (canonical order). */
export const LEVELS_BY_MODE: Record<ReasoningMode, readonly Thinking[]> = {
  none: ['auto'],
  effort: ['auto', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh'],
  deepseek: ['auto', 'off', 'low', 'medium', 'high'],
  budget: ['auto', 'off', 'low', 'medium', 'high'],
  adaptive: ['auto', 'off', 'low', 'medium', 'high', 'xhigh', 'max'],
}

export const protocolLabelKey = (protocol: Protocol): MessageKey => `agent.protocol.${protocol}` as MessageKey
export const modeLabelKey = (mode: ReasoningMode): MessageKey => `agent.mode.${mode}` as MessageKey
export const levelLabelKey = (level: Thinking): MessageKey => `agent.level.${level}` as MessageKey

// ---------------------------------------------------------------- ids

/** crypto.randomUUID is limited to secure contexts; fall back to getRandomValues so a LAN http origin still works. */
export function generateUuid(): string {
  const c = globalThis.crypto
  if (typeof c?.randomUUID === 'function') return c.randomUUID()
  const bytes = new Uint8Array(16)
  c.getRandomValues(bytes)
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10).join('')}`
}

// ---------------------------------------------------------------- drafts

export interface ModelDraft {
  /** Local list key only; never sent. */
  uid: number
  id: string
  name: string
  enabled: boolean
  reasoningMode: ReasoningMode
  thinkingLevels: Thinking[]
  contextWindow: string
  maxTokens: string
  /** Accepts image input. Unknown models stay false unless the user confirms. */
  supportsImages: boolean
  /** UI-only reference from discovery / lookup; never sent. Valid only while `recFor` matches protocol + model ID. */
  rec: ModelRecommendation | null
  recFor: string
  recStatus: RecStatus
}

export interface ChannelDraft {
  id: string
  name: string
  baseUrl: string
  protocol: Protocol
  enabled: boolean
  /** Typed key; lives only in this in-memory draft. Blank on an existing channel preserves the stored key. */
  apiKey: string
  models: ModelDraft[]
  isNew: boolean
  hasKey: boolean
  maskedKey: string | null
}

let nextUid = 1

export function newModelDraft(): ModelDraft {
  return {
    uid: nextUid++,
    id: '',
    name: '',
    enabled: true,
    reasoningMode: 'none',
    thinkingLevels: ['auto'],
    contextWindow: String(DEFAULT_CONTEXT_WINDOW),
    maxTokens: String(DEFAULT_MAX_TOKENS),
    supportsImages: false,
    rec: null,
    recFor: '',
    recStatus: 'idle',
  }
}

export function newChannelDraft(): ChannelDraft {
  return {
    id: generateUuid(),
    name: '',
    baseUrl: '',
    protocol: 'openai-completions',
    enabled: true,
    apiKey: '',
    models: [newModelDraft()],
    isNew: true,
    hasKey: false,
    maskedKey: null,
  }
}

export function draftFromChannel(channel: Channel): ChannelDraft {
  return {
    id: channel.id,
    name: channel.name,
    baseUrl: channel.baseUrl,
    protocol: channel.protocol,
    enabled: channel.enabled,
    apiKey: '',
    models: channel.models.map((model) => ({
      uid: nextUid++,
      id: model.id,
      name: model.name,
      enabled: model.enabled,
      reasoningMode: model.reasoningMode,
      thinkingLevels: [...model.thinkingLevels],
      contextWindow: String(model.contextWindow),
      maxTokens: String(model.maxTokens),
      supportsImages: model.supportsImages === true,
      rec: null,
      recFor: '',
      recStatus: 'idle' as RecStatus,
    })),
    isNew: false,
    hasKey: channel.hasKey,
    maskedKey: channel.maskedKey,
  }
}

/** Canonical order, `auto` always present, duplicates and levels outside the mode's table dropped. */
export function normalizeLevels(levels: readonly Thinking[], mode: ReasoningMode): Thinking[] {
  const allowed = LEVELS_BY_MODE[mode]
  return THINKING_LEVELS.filter((level) => allowed.includes(level) && (level === 'auto' || levels.includes(level)))
}

/** Changing the mode resets to the conservative `[auto]`: capability is configured, never assumed. */
export function applyReasoningMode(model: ModelDraft, mode: ReasoningMode): void {
  model.reasoningMode = mode
  model.thinkingLevels = ['auto']
}

export function setModelLevels(model: ModelDraft, levels: readonly Thinking[]): void {
  model.thinkingLevels = normalizeLevels(levels, model.reasoningMode)
}

/** Switching protocol resets any model whose mode the new protocol does not allow; returns how many were reset. */
export function applyProtocol(draft: ChannelDraft, protocol: Protocol): number {
  draft.protocol = protocol
  let reset = 0
  for (const model of draft.models) {
    if (!MODES_BY_PROTOCOL[protocol].includes(model.reasoningMode)) {
      applyReasoningMode(model, 'none')
      reset += 1
    }
  }
  return reset
}

/** https, or http only for loopback (local models). No credentials, query or fragment. Path is allowed (server normalizes). */
export function isValidBaseUrl(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.username || url.password || url.search || url.hash) return false
  if (url.protocol === 'https:') return url.hostname !== ''
  if (url.protocol === 'http:') {
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host)
  }
  return false
}

export interface DraftIssue {
  key: MessageKey
  params?: Record<string, string | number>
}

function positiveInt(text: string): number | null {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

/** Client-side checks only for obvious mistakes; the service remains authoritative and rejects invalid combinations. */
export function validateChannelDraft(draft: ChannelDraft): DraftIssue[] {
  const issues: DraftIssue[] = []
  if (draft.name.trim() === '') issues.push({ key: 'agent.err.name' })
  if (!isValidBaseUrl(draft.baseUrl.trim())) issues.push({ key: 'agent.err.baseUrl' })
  if (draft.isNew && draft.apiKey.trim() === '') issues.push({ key: 'agent.err.keyRequired' })
  if (draft.models.length > MAX_MODELS_PER_CHANNEL) issues.push({ key: 'agent.err.modelLimit', params: { n: MAX_MODELS_PER_CHANNEL } })
  const seen = new Set<string>()
  draft.models.forEach((model, index) => {
    const label = model.id.trim() || `#${index + 1}`
    if (model.id.trim() === '') issues.push({ key: 'agent.err.modelId', params: { n: index + 1 } })
    else if (seen.has(model.id.trim())) issues.push({ key: 'agent.err.modelDuplicate', params: { id: model.id.trim() } })
    seen.add(model.id.trim())
    const context = positiveInt(model.contextWindow)
    const output = positiveInt(model.maxTokens)
    if (context === null) issues.push({ key: 'agent.err.context', params: { id: label } })
    if (output === null) issues.push({ key: 'agent.err.maxTokens', params: { id: label } })
    if (context !== null && output !== null && output > context) issues.push({ key: 'agent.err.maxTokensOverContext', params: { id: label } })
    if (!MODES_BY_PROTOCOL[draft.protocol].includes(model.reasoningMode)) issues.push({ key: 'agent.err.mode', params: { id: label } })
    if (!model.thinkingLevels.includes('auto')) issues.push({ key: 'agent.err.levels', params: { id: label } })
  })
  return issues
}

export function draftToWrite(draft: ChannelDraft): ChannelWrite {
  const models: AgentModel[] = draft.models.map((model) => ({
    id: model.id.trim(),
    name: model.name.trim() || model.id.trim(),
    enabled: model.enabled,
    reasoningMode: model.reasoningMode,
    thinkingLevels: normalizeLevels(model.thinkingLevels, model.reasoningMode),
    contextWindow: Number(model.contextWindow.trim()),
    maxTokens: Number(model.maxTokens.trim()),
    supportsImages: model.supportsImages,
  }))
  const write: ChannelWrite = {
    id: draft.id,
    name: draft.name.trim(),
    baseUrl: draft.baseUrl.trim(),
    protocol: draft.protocol,
    enabled: draft.enabled,
    models,
  }
  // Blank/omitted apiKey on an existing channel preserves the stored key.
  if (draft.apiKey.trim() !== '') write.apiKey = draft.apiKey.trim()
  return write
}

/** Pass-through of an unchanged saved channel: hasKey/maskedKey dropped, no apiKey (stored key preserved). */
export function channelToWrite(channel: Channel): ChannelWrite {
  return {
    id: channel.id,
    name: channel.name,
    baseUrl: channel.baseUrl,
    protocol: channel.protocol,
    enabled: channel.enabled,
    models: channel.models.map((model) => ({ ...model, supportsImages: model.supportsImages === true, thinkingLevels: [...model.thinkingLevels] })),
  }
}

/** `runLimits` is omitted by default so channel/default writes make the service keep its current effective limits. */
export function buildSettingsWrite(revision: number, channels: ChannelWrite[], defaultSelection: Selection | null, runLimits?: RunLimits): SettingsWrite {
  return runLimits === undefined ? { revision, channels, defaultSelection } : { revision, channels, defaultSelection, runLimits: { ...runLimits } }
}

/** Replaces (or appends) one channel; every other channel passes through unchanged. */
export function withChannel(channels: readonly Channel[], replacement: ChannelWrite): ChannelWrite[] {
  const out = channels.map((channel) => (channel.id === replacement.id ? replacement : channelToWrite(channel)))
  if (!channels.some((channel) => channel.id === replacement.id)) out.push(replacement)
  return out
}

export const withoutChannel = (channels: readonly Channel[], id: string): ChannelWrite[] =>
  channels.filter((channel) => channel.id !== id).map(channelToWrite)

export function withModelEnabled(channels: readonly Channel[], channelId: string, modelId: string, enabled: boolean): ChannelWrite[] {
  return channels.map((channel) => {
    const write = channelToWrite(channel)
    if (channel.id === channelId) write.models = write.models.map((model) => (model.id === modelId ? { ...model, enabled } : model))
    return write
  })
}

export function withChannelEnabled(channels: readonly Channel[], channelId: string, enabled: boolean): ChannelWrite[] {
  return channels.map((channel) => ({ ...channelToWrite(channel), enabled: channel.id === channelId ? enabled : channel.enabled }))
}

// ---------------------------------------------------------------- selection availability

export type SelectionIssue = 'channel-missing' | 'channel-disabled' | 'no-key' | 'model-missing' | 'model-disabled' | 'level-unsupported'

type ChannelLike = Pick<Channel, 'id' | 'enabled' | 'hasKey' | 'models'>

/** Why a selection cannot run against the given channels, or null when it can. No silent fallback is ever applied. */
export function selectionIssue(channels: readonly ChannelLike[], selection: Selection): SelectionIssue | null {
  const channel = channels.find((item) => item.id === selection.channelId)
  if (!channel) return 'channel-missing'
  if (!channel.enabled) return 'channel-disabled'
  if (!channel.hasKey) return 'no-key'
  const model = channel.models.find((item) => item.id === selection.modelId)
  if (!model) return 'model-missing'
  if (!model.enabled) return 'model-disabled'
  if (!model.thinkingLevels.includes(selection.thinkingLevel)) return 'level-unsupported'
  return null
}

export const selectionIssueKey = (issue: SelectionIssue): MessageKey => `agent.issue.${issue}` as MessageKey

/**
 * Whether the global default would stop being usable after saving `writes`. A disabled or removed default must be explicitly
 * replaced or cleared first; it is never silently changed. Keys count as present for stored channels and for a typed new key.
 */
export function defaultSelectionIssue(
  writes: readonly ChannelWrite[],
  existing: readonly Channel[],
  selection: Selection | null,
): SelectionIssue | null {
  if (selection === null) return null
  const projected: ChannelLike[] = writes.map((write) => ({
    id: write.id,
    enabled: write.enabled,
    hasKey: (existing.find((channel) => channel.id === write.id)?.hasKey ?? false) || write.apiKey !== undefined,
    models: write.models,
  }))
  return selectionIssue(projected, selection)
}

/** Channels that can actually serve a selection: enabled, keyed, with at least one enabled model. */
export function selectableChannels(channels: readonly Channel[]): Channel[] {
  return channels.filter((channel) => channel.enabled && channel.hasKey && channel.models.some((model) => model.enabled))
}

export const enabledModels = (channel: Channel | undefined): AgentModel[] => channel?.models.filter((model) => model.enabled) ?? []

export function levelsOf(channels: readonly Channel[], channelId: string, modelId: string): Thinking[] {
  return channels.find((channel) => channel.id === channelId)?.models.find((model) => model.id === modelId)?.thinkingLevels ?? ['auto']
}

/** Stable display name for a selection against current settings; falls back to raw ids when the entry no longer exists. */
export function selectionLabel(channels: readonly Channel[], selection: Selection): string {
  const channel = channels.find((item) => item.id === selection.channelId)
  const model = channel?.models.find((item) => item.id === selection.modelId)
  return `${channel?.name ?? selection.channelId} / ${model?.name ?? selection.modelId}`
}

// ---------------------------------------------------------------- errors

/** User-facing description of an API failure. Server `detail` is already sanitized by the service; transport text is not shown. */
export function describeAgentError(caught: unknown, fallback: MessageKey = 'agent.error.generic'): string {
  if (!(caught instanceof ApiError)) return t(fallback)
  switch (caught.kind) {
    case 'unavailable':
      return caught.detail ? `${t('agent.error.unavailable')} ${caught.detail}` : t('agent.error.unavailable')
    case 'network':
      return t('agent.error.network')
    case 'timeout':
      return t('agent.error.timeout')
    case 'invalid':
      return t('agent.error.invalid')
    case 'aborted':
      return t('agent.error.aborted')
    case 'http':
      if (caught.code === IMAGE_MODEL_REQUIRED || caught.reason === IMAGE_MODEL_REQUIRED) return t('agent.error.imageModelRequired')
      if (caught.code === 'scopeLocked' || caught.reason === 'scopeLocked') return t('agent.error.scopeLocked')
      if (caught.status === 409) return caught.detail ? `${t('agent.error.conflict')} ${caught.detail}` : t('agent.error.conflict')
      if (caught.status === 401) return t('agent.error.unauthorized')
      return caught.detail ?? caught.code ?? t(fallback)
  }
}

export const isConflict = (caught: unknown): boolean => caught instanceof ApiError && caught.kind === 'http' && caught.status === 409
export const isAborted = (caught: unknown): boolean => caught instanceof ApiError && caught.kind === 'aborted'

/**
 * Failure text for the optional business-scope area. The scope-specific wording keeps it clearly separate from ordinary chat
 * errors; the service's already-sanitized `detail` (e.g. the business backend is unavailable) is appended when present.
 */
export function describeScopeError(caught: unknown, fallback: MessageKey): string {
  if (caught instanceof ApiError && caught.kind === 'http' && (caught.code === 'scopeLocked' || caught.reason === 'scopeLocked')) return t('agent.error.scopeLocked')
  if (caught instanceof ApiError && caught.kind !== 'aborted' && caught.detail) return `${t(fallback)} ${caught.detail}`
  return t(fallback)
}

// ---------------------------------------------------------------- streaming transcript

export interface CompactionProgress {
  phase: CompactionPhase
  tokensBefore: number | null
  estimatedTokensAfter: number | null
  message: string | null
}

/** Active model-request retry (B1). Cleared by the next delta / thinking / tool / done frame. */
export interface RetryProgress {
  attempt: number
  maxRetries: number
  delayMs: number
  message: string
}

/** Output of a model attempt that timed out and was rolled back (kept apart, shown collapsed; never part of the answer). */
export interface FailedAttempt {
  attempt: number
  text: string
  thinking: string
}

/** One live runtime tool call of the current run (presentation only; evidence stays in `evidence`). */
export interface LiveTool {
  name: string
  running: boolean
  /** Workspace Next: host timing, attached only when the frame carried it (never a frontend timer). */
  callId?: string
  status?: ToolTraceStatus
  startedAt?: string
  endedAt?: string | null
  elapsedMs?: number | null
  error?: string | null
}

/** Copies only the host timing fields a tool frame actually carried. */
function toolTiming(frame: ToolFrame): Partial<LiveTool> {
  const out: Partial<LiveTool> = {}
  if (frame.callId !== undefined) out.callId = frame.callId
  if (frame.status !== undefined) out.status = frame.status
  if (frame.startedAt !== undefined) out.startedAt = frame.startedAt
  if (frame.endedAt !== undefined) out.endedAt = frame.endedAt
  if (frame.elapsedMs !== undefined) out.elapsedMs = frame.elapsedMs
  if (frame.error !== undefined) out.error = frame.error
  return out
}

export interface StreamState {
  sessionId: string | null
  /** Streamed text so far; replaced wholesale by the authoritative transcript on `done`. */
  text: string
  thinking: string
  /** Name of the harmless runtime tool currently running, if any. */
  tool: string | null
  /** Latest automatic-compaction progress of this run (start → end/failed); never a fabricated summary. */
  compaction: CompactionProgress | null
  /** Evidence refs announced during this run; only shown for the conversation the run belongs to (see sessionEvidence). */
  evidence: EvidenceRef[]
  error: { code: string; message: string } | null
  done: Conversation | null
  /** B1: visible retry status while a timed-out model request is retried; null otherwise. */
  retry: RetryProgress | null
  /** B1: number of retry frames received in this run (an exhausted failure says all retries failed). */
  retriesUsed: number
  /** B1: rolled-back partial output of failed attempts, in order. */
  failedAttempts: FailedAttempt[]
  /**
   * Lengths of `text` / `thinking` when the CURRENT model step began (start of the run or the last tool call). A rollback can
   * never cut below them, so completed earlier steps are never deleted even if a server count were too large.
   */
  stepTextStart: number
  stepThinkingStart: number
  /** Tool calls of this run in order (collapsed display with a visible running state). */
  tools: LiveTool[]
  /** Workspace Next: host run identity/start time from the `start` frame (absent for older hosts). */
  runId?: string | null
  startedAt?: string | null
  /** Workspace Next: document-library sources announced by `retrieval` frames of this run (local evidence, not business IDs). */
  retrieval?: KnowledgeSource[]
  /** Skill-centric API §3: resources announced by `knowledge` frames of this run, with their phase (hint ≠ read ≠ cited). */
  resources?: ResourceTrace[]
}

export const emptyStream = (): StreamState => ({
  sessionId: null,
  text: '',
  thinking: '',
  tool: null,
  compaction: null,
  evidence: [],
  error: null,
  done: null,
  retry: null,
  retriesUsed: 0,
  failedAttempts: [],
  stepTextStart: 0,
  stepThinkingStart: 0,
  tools: [],
})

/** Apply a tool frame to the ordered live tool list: a start appends a running entry, an end closes the latest running one. */
function foldTool(tools: readonly LiveTool[], frame: ToolFrame): LiveTool[] {
  const { name, phase } = frame
  const timing = toolTiming(frame)
  if (phase === 'start') return [...tools, { name, running: true, ...timing }]
  const next = [...tools]
  for (let index = next.length - 1; index >= 0; index -= 1) {
    const item = next[index]!
    const same = frame.callId !== undefined && item.callId !== undefined ? item.callId === frame.callId : item.name === name
    if (item.running && same) {
      next[index] = { ...item, name, running: false, ...timing }
      return next
    }
  }
  return next
}

function mergeSources(current: readonly KnowledgeSource[], incoming: readonly KnowledgeSource[]): KnowledgeSource[] {
  const seen = new Set(current.map((item) => item.id))
  return [...current, ...incoming.filter((item) => !seen.has(item.id) && seen.add(item.id))]
}

/**
 * Folds one NDJSON frame into the live state. `done` keeps the authoritative session untouched so the caller can replace the
 * whole transcript with it (never append it to the streamed deltas, which would duplicate the answer).
 *
 * `retry` (B1) removes ONLY the suffix the failed attempt emitted (bounded by the start of the current model step, so
 * completed earlier steps and tool evidence are untouched), keeps the removed output as a separate failed attempt, and
 * shows the retry status until the next delta / thinking / tool / done frame.
 */
export function applyStreamFrame(state: StreamState, frame: StreamFrame): StreamState {
  switch (frame.type) {
    case 'asset':
    case 'delegate':
      return state // Separate asset/task state owns these; never append child output to the parent answer.
    case 'start':
      return frame.runId !== undefined || frame.startedAt !== undefined
        ? { ...state, sessionId: frame.sessionId, runId: frame.runId ?? null, startedAt: frame.startedAt ?? null }
        : { ...state, sessionId: frame.sessionId }
    case 'retrieval':
      return { ...state, retrieval: mergeSources(state.retrieval ?? [], frame.sources) }
    case 'knowledge':
      return { ...state, resources: [...(state.resources ?? []), { ...frame.source, phase: frame.phase }] }
    case 'delta':
      return { ...state, text: state.text + frame.text, retry: null }
    case 'thinking':
      return { ...state, thinking: state.thinking + frame.text, retry: null }
    case 'tool': {
      // A tool call ends the current model step: later rollbacks can never reach the text/thinking before it.
      return {
        ...state,
        tool: frame.phase === 'start' ? frame.name : null,
        tools: foldTool(state.tools, frame),
        retry: null,
        stepTextStart: state.text.length,
        stepThinkingStart: state.thinking.length,
      }
    }
    case 'compaction':
      return {
        ...state,
        compaction: {
          phase: frame.phase,
          tokensBefore: frame.tokensBefore ?? state.compaction?.tokensBefore ?? null,
          estimatedTokensAfter: frame.estimatedTokensAfter ?? null,
          message: frame.message ?? null,
        },
      }
    case 'evidence':
      return { ...state, evidence: mergeEvidence(state.evidence, [frame.reference]) }
    case 'error':
      return { ...state, error: { code: frame.code, message: frame.message }, tool: null, retry: null }
    case 'done':
      return { ...state, done: frame.session, tool: null, retry: null }
    case 'retry': {
      const textCut = Math.min(frame.rollbackTextChars, Math.max(0, state.text.length - state.stepTextStart))
      const thinkingCut = Math.min(frame.rollbackThinkingChars, Math.max(0, state.thinking.length - state.stepThinkingStart))
      const removedText = textCut > 0 ? state.text.slice(state.text.length - textCut) : ''
      const removedThinking = thinkingCut > 0 ? state.thinking.slice(state.thinking.length - thinkingCut) : ''
      const failedAttempts = removedText !== '' || removedThinking !== ''
        ? [...state.failedAttempts, { attempt: frame.attempt, text: removedText, thinking: removedThinking }]
        : state.failedAttempts
      return {
        ...state,
        text: state.text.slice(0, state.text.length - textCut),
        thinking: state.thinking.slice(0, state.thinking.length - thinkingCut),
        failedAttempts,
        retriesUsed: state.retriesUsed + 1,
        retry: { attempt: frame.attempt, maxRetries: frame.maxRetries, delayMs: frame.delayMs, message: frame.message },
      }
    }
  }
}

// ---------------------------------------------------------------- model recommendation (explicit apply only)

export type RecStatus = 'idle' | 'loading' | 'none' | 'error'

export const recKey = (protocol: Protocol, modelId: string): string => `${protocol}\u0000${modelId.trim()}`

/** The recommendation only counts while it still belongs to the current protocol + model ID typed in the draft. */
export function freshRecommendation(model: ModelDraft, protocol: Protocol): ModelRecommendation | null {
  return model.rec !== null && model.recFor === recKey(protocol, model.id) ? model.rec : null
}

/**
 * Explicit apply: fills ONLY contextWindow, maxTokens and supportsImages in the draft. The actual model ID, display name,
 * enabled flag, reasoning mode and thinking levels are preserved, and nothing is saved until the user saves the channel.
 */
export function applyRecommendation(model: ModelDraft, recommendation: ModelRecommendation): void {
  model.contextWindow = String(recommendation.contextWindow)
  model.maxTokens = String(recommendation.maxTokens)
  model.supportsImages = recommendation.supportsImages
}

// ---------------------------------------------------------------- model discovery (explicit, never saved)

const normalizeEndpoint = (url: string): string => url.trim().replace(/\/+$/, '')

/** Everything that makes a discovery result belong to this draft; any change must cancel/ignore it. */
export const discoveryIdentity = (draft: ChannelDraft): string => [draft.id, draft.protocol, normalizeEndpoint(draft.baseUrl), draft.apiKey].join('\u0000')

export type DiscoveryBlocker = 'url' | 'key' | 'keyChanged'

/**
 * Why discovery cannot start yet. With a blank key the service reuses the stored key only for the SAME channel, base URL and
 * protocol, so a changed endpoint needs a newly typed key (checked here conservatively; the service stays authoritative).
 */
export function discoveryBlocker(draft: ChannelDraft, saved: Pick<Channel, 'baseUrl' | 'protocol' | 'hasKey'> | null): DiscoveryBlocker | null {
  if (!isValidBaseUrl(draft.baseUrl.trim())) return 'url'
  if (draft.apiKey.trim() !== '') return null
  if (draft.isNew || saved === null || !saved.hasKey) return 'key'
  if (normalizeEndpoint(saved.baseUrl) !== normalizeEndpoint(draft.baseUrl) || saved.protocol !== draft.protocol) return 'keyChanged'
  return null
}

export function discoveryRequest(draft: ChannelDraft): DiscoverRequest {
  const request: DiscoverRequest = { baseUrl: draft.baseUrl.trim(), protocol: draft.protocol }
  if (!draft.isNew) request.channelId = draft.id
  if (draft.apiKey.trim() !== '') request.apiKey = draft.apiKey.trim()
  return request
}

export const isBlankModelDraft = (model: ModelDraft): boolean => model.id.trim() === '' && model.name.trim() === ''

export const configuredModelIds = (draft: ChannelDraft): Set<string> => new Set(draft.models.map((model) => model.id.trim()).filter((id) => id !== ''))

export type AddDiscoveredResult = { ok: true; added: number; skipped: number } | { ok: false; limit: number }

/**
 * Adds picked discovery results to the draft (never saved here, never duplicating a configured ID, never beyond the per-channel
 * limit). Untouched blank rows are dropped so a fresh channel does not keep an invalid empty row. Capacity values stay at their
 * defaults; the discovery recommendation is attached for an explicit "Apply".
 */
export function addDiscoveredModels(draft: ChannelDraft, picked: readonly DiscoveredModel[]): AddDiscoveredResult {
  const known = configuredModelIds(draft)
  const fresh: DiscoveredModel[] = []
  for (const model of picked) {
    if (known.has(model.id.trim())) continue
    known.add(model.id.trim())
    fresh.push(model)
  }
  const kept = draft.models.filter((model) => !isBlankModelDraft(model))
  if (kept.length + fresh.length > MAX_MODELS_PER_CHANNEL) return { ok: false, limit: MAX_MODELS_PER_CHANNEL }
  if (fresh.length > 0) {
    draft.models = kept
    for (const found of fresh) {
      const model = newModelDraft()
      model.id = found.id
      model.name = found.name !== found.id ? found.name : ''
      model.rec = found.recommendation
      model.recFor = found.recommendation ? recKey(draft.protocol, found.id) : ''
      draft.models.push(model)
    }
  }
  return { ok: true, added: fresh.length, skipped: picked.length - fresh.length }
}

// ---------------------------------------------------------------- image input

export const IMAGE_LIMITS = { maxCount: 4, maxBytes: 5 * 1024 * 1024, maxTotalBytes: 10 * 1024 * 1024 } as const

export interface ImageCandidate {
  name: string
  type: string
  size: number
}

const isImageMime = (type: string): type is ImageMime => (IMAGE_MIME_TYPES as readonly string[]).includes(type)

/**
 * Validates a whole picker/paste selection against the exact limits (4 images, 5 MiB each, 10 MiB total including what is
 * already attached). Returns the FIRST problem; the caller rejects the selection with that message instead of dropping files.
 */
export function checkImageSelection(files: readonly ImageCandidate[], existing: { count: number; bytes: number }): DraftIssue | null {
  let total = existing.bytes
  if (existing.count + files.length > IMAGE_LIMITS.maxCount) return { key: 'agent.chat.image.errCount', params: { n: IMAGE_LIMITS.maxCount } }
  for (const file of files) {
    if (!isImageMime(file.type)) return { key: 'agent.chat.image.errType', params: { name: file.name } }
    if (file.size <= 0) return { key: 'agent.chat.image.errEmpty', params: { name: file.name } }
    if (file.size > IMAGE_LIMITS.maxBytes) return { key: 'agent.chat.image.errSize', params: { name: file.name, mb: 5 } }
    total += file.size
  }
  if (total > IMAGE_LIMITS.maxTotalBytes) return { key: 'agent.chat.image.errTotal', params: { mb: 10 } }
  return null
}

const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/

/** Splits a FileReader data URL into MIME + raw base64 (the wire format has no data-URL prefix). Null when not PNG/JPEG/WebP base64. */
export function parseImageDataUrl(url: string): { mimeType: ImageMime; data: string } | null {
  const match = DATA_URL.exec(url)
  return match ? { mimeType: match[1] as ImageMime, data: match[2]! } : null
}

export function base64ByteLength(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0
  return Math.floor((data.length * 3) / 4) - padding
}

export function sanitizeImageName(name: string, fallback: string): string {
  const cleaned = name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120)
  return cleaned === '' ? fallback : cleaned
}

const BASE64_BODY = /^[A-Za-z0-9+/]+={0,2}$/
const srcCache = new WeakMap<object, string | null>()

/**
 * The ONLY way image data reaches an <img src>: strict `data:image/(png|jpeg|webp);base64,` plus a pure-base64 body, else null.
 * Cached per object so long histories are not re-scanned on every streamed delta.
 */
export function imageSrc(image: Pick<MessageImage, 'mimeType' | 'data'>): string | null {
  if (srcCache.has(image)) return srcCache.get(image) ?? null
  const src = isImageMime(image.mimeType) && BASE64_BODY.test(image.data) ? `data:${image.mimeType};base64,${image.data}` : null
  srcCache.set(image, src)
  return src
}

export const messagesHaveImages = (messages: readonly Pick<Message, 'images'>[]): boolean => messages.some((message) => (message.images?.length ?? 0) > 0)

/** Image capability of the selected model as configured; unknown/absent is false. */
export function selectionSupportsImages(channels: readonly Channel[], selection: Pick<Selection, 'channelId' | 'modelId'>): boolean {
  return channels.find((channel) => channel.id === selection.channelId)?.models.find((model) => model.id === selection.modelId)?.supportsImages === true
}

/** Maps the service's stable image error code to guidance; any other code keeps the (already sanitized) service message. */
export const IMAGE_MODEL_REQUIRED = 'imageModelRequired'
export const codeMessage = (code: string, message: string): string => (code === IMAGE_MODEL_REQUIRED ? t('agent.error.imageModelRequired') : message)

// ---------------------------------------------------------------- M2: business scope (explicit, optional, frozen after the first message)

export const ASIN_PATTERN = /^[A-Z0-9]{10}$/

export interface ScopeDraft {
  /** Composite sourceAccount + marketId key of the chosen shop; '' = nothing chosen (never auto-selected). */
  shopKey: string
  asin: string
  endDate: string
  currency: DisplayCurrency
}

export const shopKey = (shop: Pick<BusinessShop, 'sourceAccount' | 'marketId'>): string => `${shop.sourceAccount}\u0000${shop.marketId}`

/** The end date is prefilled with the service default (not a shop/ASIN); shop and ASIN always start empty. */
export const emptyScopeDraft = (options: BusinessOptions | null = null): ScopeDraft => ({ shopKey: '', asin: '', endDate: options?.defaultEndDate ?? '', currency: 'original' })

/** `original` plus the options' currencies that the contract allows. */
export function currencyChoices(options: BusinessOptions | null): DisplayCurrency[] {
  const offered = new Set(options?.currencies ?? [])
  return DISPLAY_CURRENCIES.filter((currency) => currency === 'original' || offered.has(currency))
}

export function isRealDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** Local calendar date as YYYY-MM-DD (date-picker values are local dates). */
export const isoDateOf = (date: Date): string =>
  `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/** Builds the scope only from an explicit, valid choice. The ASIN is normalized to uppercase; nothing is guessed. */
export function validateScopeDraft(draft: ScopeDraft, options: BusinessOptions | null): { scope: BusinessScope | null; issues: DraftIssue[] } {
  const issues: DraftIssue[] = []
  const shop = options?.shops.find((item) => shopKey(item) === draft.shopKey)
  if (!shop) issues.push({ key: 'agent.scope.err.shop' })
  const asin = draft.asin.trim().toUpperCase()
  if (!ASIN_PATTERN.test(asin)) issues.push({ key: 'agent.scope.err.asin' })
  if (!isRealDate(draft.endDate)) issues.push({ key: 'agent.scope.err.date' })
  else if (options && draft.endDate > options.defaultEndDate) issues.push({ key: 'agent.scope.err.dateLate', params: { date: options.defaultEndDate } })
  if (!currencyChoices(options).includes(draft.currency)) issues.push({ key: 'agent.scope.err.currency' })
  if (issues.length > 0 || !shop) return { scope: null, issues }
  return { scope: { sourceAccount: shop.sourceAccount, marketId: shop.marketId, asin, endDate: draft.endDate, displayCurrency: draft.currency }, issues }
}

export const scopesEqual = (a: BusinessScope | null, b: BusinessScope | null): boolean =>
  a === b || (a !== null && b !== null && a.sourceAccount === b.sourceAccount && a.marketId === b.marketId && a.asin === b.asin && a.endDate === b.endDate && a.displayCurrency === b.displayCurrency)

/** Human summary of a scope; uses the shop label when the options are loaded, otherwise the raw account/market. */
export function describeScope(scope: BusinessScope, options: BusinessOptions | null): string {
  const shop = options?.shops.find((item) => item.sourceAccount === scope.sourceAccount && item.marketId === scope.marketId)
  const currency = scope.displayCurrency === 'original' ? t('agent.scope.currencyOriginal') : scope.displayCurrency
  return t('agent.scope.summary', { shop: shop?.label ?? `${scope.sourceAccount} / ${scope.marketId}`, asin: scope.asin, date: scope.endDate, currency })
}

export type ScopeMode = 'draft' | 'editable' | 'locked'

/** draft = not created yet; editable = created but still without messages; locked = has messages (the scope is frozen). */
export function scopeMode(session: Pick<Conversation, 'messages'> | null): ScopeMode {
  if (session === null) return 'draft'
  return session.messages.length === 0 ? 'editable' : 'locked'
}

// ---------------------------------------------------------------- M2: evidence references

/** Only a server-generated local diagnostics route is ever rendered as a link; anything else is shown as plain text. */
export function safeDiagnosticLink(link: string | null): string | null {
  return link !== null && /^\/overview\/diagnostics(?:\?[A-Za-z0-9_\-.~%:+,=&]*)?$/.test(link) ? link : null
}

const KNOWN_TOOLS = ['business_asin_overview', 'business_sales_windows', 'business_inventory', 'business_advertising'] as const
export const toolLabelKey = (name: string): MessageKey | null => ((KNOWN_TOOLS as readonly string[]).includes(name) ? (`agent.evidence.tool.${name}` as MessageKey) : null)

export function mergeEvidence(persisted: readonly EvidenceRef[], live: readonly EvidenceRef[]): EvidenceRef[] {
  const seen = new Set(persisted.map((item) => item.id))
  const merged = [...persisted]
  for (const item of live) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  return merged
}

/**
 * Evidence shown for one conversation: its persisted list plus the live refs of a run that really belongs to it. A run that
 * started in another conversation (stream.sessionId differs or is unknown) can never leak into this one.
 */
export function sessionEvidence(sessionId: string | null, persisted: readonly EvidenceRef[], stream: Pick<StreamState, 'sessionId' | 'evidence'>): EvidenceRef[] {
  if (sessionId === null) return []
  return mergeEvidence(persisted, stream.sessionId === sessionId ? stream.evidence : [])
}

export const EVIDENCE_DISPLAY_LIMIT = 100_000

/** Raw saved evidence as plain pretty-printed text (rendered with text interpolation only), shortened for display. */
export function formatEvidenceData(data: unknown): { text: string; cut: boolean } {
  let text: string
  try {
    text = JSON.stringify(data, null, 2) ?? String(data)
  } catch {
    text = String(data)
  }
  return text.length > EVIDENCE_DISPLAY_LIMIT ? { text: text.slice(0, EVIDENCE_DISPLAY_LIMIT), cut: true } : { text, cut: false }
}
