// Workspace Next pure presentation helpers (no requests, no timers, no storage). Everything here derives from wire data only.
import type { AssetRuntimeOptions } from '../../types/agentAssets'
import type { KnowledgeSelection, LibraryRef, Message } from '../../types/agent'
import type { ContextBreakdown, ExecutionStatus, MessageExecution, ToolTraceStatus, WorkspaceView } from '../../types/agentWorkspace'
import type { LiveTool } from './agentModel'
import { countText, nt, type NextKey } from './agentNextText'

/** Primary sections of the approved shell. Old view names are secondary tabs inside one of them. */
export type HubName = 'chat' | 'skills' | 'knowledge' | 'roles' | 'mcp' | 'models'
export type ViewName =
  | 'chat'
  | 'packages' | 'skills' | 'methods'
  | 'documents' | 'cards' | 'memory' | 'knowledge' | 'embedding'
  | 'roles' | 'authoring'
  | 'mcp'
  | 'settings' | 'models-embedding'

export const HUB_OF: Record<ViewName, HubName> = {
  chat: 'chat',
  packages: 'skills', skills: 'skills', methods: 'skills',
  documents: 'knowledge', cards: 'knowledge', memory: 'knowledge', knowledge: 'knowledge', embedding: 'knowledge',
  roles: 'roles', authoring: 'roles',
  mcp: 'mcp',
  settings: 'models', 'models-embedding': 'models',
}

export interface HubTab { name: ViewName; label: string }
/**
 * Skill-centric primary tabs (API §6): ordinary Skills are packages only; old text Skills and standalone methods live behind ONE
 * explicit compatibility tab. Knowledge has four sections: cards / documents / standing agreements / retrieval management. The
 * separate stores stay separate: "standing agreements" groups memories and scoped knowledge as two sub-tabs, never merged.
 */
export const HUB_TABS: Record<Exclude<HubName, 'chat' | 'mcp'>, HubTab[]> = {
  skills: [
    { name: 'packages', label: nt('tabSkillsMain') },
    { name: 'skills', label: nt('tabCompat') },
  ],
  knowledge: [
    { name: 'cards', label: nt('tabCards') },
    { name: 'documents', label: nt('tabDocs') },
    { name: 'memory', label: nt('tabAgreements') },
    { name: 'embedding', label: nt('tabIndex') },
  ],
  roles: [
    { name: 'roles', label: nt('tabRoles') },
    { name: 'authoring', label: nt('tabAuthoring') },
  ],
  models: [
    { name: 'settings', label: nt('tabChatModels') },
    { name: 'models-embedding', label: nt('tabEmbedModels') },
  ],
}
/** Second-level tabs inside one primary tab (each still a separate view and store). */
export const SUB_TABS: { compat: HubTab[]; agreements: HubTab[] } = {
  compat: [
    { name: 'skills', label: nt('tabTextSkills') },
    { name: 'methods', label: nt('tabMethods') },
  ],
  agreements: [
    { name: 'memory', label: nt('tabMemory') },
    { name: 'knowledge', label: nt('tabScoped') },
  ],
}
/** The primary tab a view belongs to (a sub-tab view selects its parent primary tab). */
export function primaryTabOf(view: ViewName): ViewName {
  if (view === 'methods') return 'skills'
  if (view === 'knowledge') return 'memory'
  return view
}
export function subTabsOf(view: ViewName): HubTab[] {
  if (view === 'skills' || view === 'methods') return SUB_TABS.compat
  if (view === 'memory' || view === 'knowledge') return SUB_TABS.agreements
  return []
}

export const HUB_TITLE: Record<HubName, NextKey> = {
  chat: 'navChat', skills: 'hubSkills', knowledge: 'hubKnowledge', roles: 'hubRoles', mcp: 'hubMcp', models: 'hubModels',
}

/** Nav counts from GET /workspace only; an unloaded or failed summary stays unknown ("—"), never 0. */
export interface NavCounts { chat: string; skills: string; knowledge: string; roles: string; mcp: string; models: string }
export function navCounts(view: WorkspaceView | null): NavCounts {
  if (!view) return { chat: nt('countUnknown'), skills: nt('countUnknown'), knowledge: nt('countUnknown'), roles: nt('countUnknown'), mcp: nt('countUnknown'), models: nt('countUnknown') }
  const c = view.counts
  return {
    chat: String(c.conversations),
    skills: countText({ enabled: c.packageSkills.enabled + c.textSkills.enabled, total: c.packageSkills.total + c.textSkills.total }),
    knowledge: countText(c.knowledgeLibraries),
    roles: countText(c.roles),
    mcp: `${c.mcp.configured}/${c.mcp.total}`,
    models: countText(c.models),
  }
}

// ---------------------------------------------------------------- execution record
export type StepStatus = ToolTraceStatus | 'unknown'
export interface StepRow { key: string; name: string; status: StepStatus; startedAt: string | null; elapsedMs: number | null; error: string | null }

/** Saved trace rows (Message.execution.tools) in their recorded order. */
export function savedSteps(execution: MessageExecution): StepRow[] {
  return execution.tools.map((tool) => ({ key: tool.callId, name: tool.name, status: tool.status, startedAt: tool.startedAt, elapsedMs: tool.elapsedMs, error: tool.error }))
}
/** Live rows from the stream: host timing only when the frame carried it; an older host shows running/done without a duration. */
export function liveSteps(tools: readonly LiveTool[]): StepRow[] {
  return tools.map((tool, index) => ({
    key: tool.callId ?? `${index}:${tool.name}`,
    name: tool.name,
    status: tool.status ?? (tool.running ? 'running' : 'unknown'),
    startedAt: tool.startedAt ?? null,
    elapsedMs: tool.elapsedMs ?? null,
    error: tool.error ?? null,
  }))
}
export const stepDone = (rows: readonly StepRow[]): number => rows.filter((row) => row.status === 'completed').length
export const executionStatusText = (status: ExecutionStatus): string => nt(`status_${status}` as NextKey)
export function stepStatusText(status: StepStatus): string {
  return status === 'unknown' ? nt('stepEnded') : nt(`status_${status}` as NextKey)
}
export const executionTone = (status: ExecutionStatus): 'ok' | 'accent' | 'bad' | 'warn' =>
  status === 'completed' ? 'ok' : status === 'running' ? 'accent' : status === 'failed' || status === 'timeout' ? 'bad' : 'warn'

/** Assistant message the right panel describes: the explicitly focused one when it still exists, otherwise the latest. */
export function focusAssistant(messages: readonly Message[], pinned: string | null): Message | null {
  const replies = messages.filter((message) => message.role === 'assistant')
  return replies.find((message) => message.id === pinned) ?? replies[replies.length - 1] ?? null
}
export function replyOrdinal(messages: readonly Message[], id: string): number {
  return messages.filter((message) => message.role === 'assistant').findIndex((message) => message.id === id) + 1
}

/**
 * The ORIGINAL user-message id a rerun refers to (contract §5 `rerunOf`). A user message is its own target; an assistant reply
 * uses its saved `replyTo`, and an older reply without it the user message directly before it. Anything else has no target.
 */
export function rerunTarget(messages: readonly Message[], index: number): string | null {
  const message = messages[index]
  if (!message) return null
  if (message.role === 'user') return message.id
  if (message.replyTo && messages.some((item) => item.id === message.replyTo && item.role === 'user')) return message.replyTo
  const previous = messages[index - 1]
  return previous && previous.role === 'user' ? previous.id : null
}

// ---------------------------------------------------------------- context breakdown (host estimate, never SDK used / billing)
export interface BreakdownBar { key: 'system' | 'conversation' | 'tools' | 'knowledge'; label: string; value: number; percent: number; cls: string }
export function breakdownBars(breakdown: ContextBreakdown | undefined | null): BreakdownBar[] | null {
  if (!breakdown) return null
  const parts: Array<[BreakdownBar['key'], NextKey, string]> = [['system', 'ctxSystem', ''], ['conversation', 'ctxConversation', 'c2'], ['tools', 'ctxTools', 'c3'], ['knowledge', 'ctxKnowledge', 'c4']]
  return parts.map(([key, label, cls]) => {
    const value = breakdown[key]
    const percent = breakdown.total > 0 ? Math.max(value > 0 ? 2 : 0, (value / breakdown.total) * 100) : 0
    return { key, label: nt(label), value, percent, cls }
  })
}

// ---------------------------------------------------------------- master switches
export interface SendRefs {
  knowledgeRefs: KnowledgeSelection[]
  memoryRefs: LibraryRef[]
  skillRefs: LibraryRef[]
  runtime: AssetRuntimeOptions
}
/**
 * Applies the persistent master switches to what the NEXT message carries. Off removes the newly selected refs of that family
 * (the host enforces the same gate). Unknown preferences (summary not loaded) send exactly what the user explicitly selected;
 * the host still enforces its own saved switches.
 */
export function gateRefs(preferences: { skillsEnabled: boolean; knowledgeEnabled: boolean } | null, refs: SendRefs): SendRefs {
  if (!preferences) return refs
  const knowledgeOff = !preferences.knowledgeEnabled
  const skillsOff = !preferences.skillsEnabled
  return {
    knowledgeRefs: knowledgeOff ? [] : refs.knowledgeRefs,
    memoryRefs: knowledgeOff ? [] : refs.memoryRefs,
    skillRefs: skillsOff ? [] : refs.skillRefs,
    runtime: skillsOff ? { ...refs.runtime, mode: 'off', skillRef: null } : refs.runtime,
  }
}

// ---------------------------------------------------------------- tables
const NUMERIC = /^[+\-−]?\s?[$£€¥]?\s?\d[\d,]*(?:\.\d+)?\s?(?:%|pp|k|K|M|x|×)?$/
/** A table cell is shown as a mono, right-aligned number only when its whole text is one number (presentation only). */
export function isNumericCell(text: string): boolean {
  const value = text.trim()
  return value.length > 0 && value.length <= 32 && NUMERIC.test(value)
}

/** Percentage text of a 0..1 fraction, or the explicit unrecorded label. */
export function rateText(rate: number | null): string {
  return rate === null ? nt('statUnrecorded') : `${(rate * 100).toFixed(rate >= 0.995 || rate === 0 ? 0 : 1)}%`
}
