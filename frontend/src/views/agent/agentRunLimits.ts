// Pure helpers for the Agent per-message execution limits section (drafts, validation, write payload). No DOM, no storage,
// no network. The service stays authoritative: it normalizes and re-validates whatever is sent.
import type { MessageKey } from '../../i18n'
import { DEFAULT_RUN_LIMITS, RUN_LIMIT_BOUNDS, RUN_LIMIT_KEYS, type RunLimitKey, type RunLimits, type Settings, type SettingsWrite } from '../../types/agent'
import { buildSettingsWrite, channelToWrite } from './agentModel'

export interface LimitFieldDraft {
  /** True = this single limit is disabled (sent as null). The typed `value` is kept so toggling back restores it. */
  unlimited: boolean
  value: string
}

export type RunLimitsDraft = Record<RunLimitKey, LimitFieldDraft>

export interface RunLimitIssue {
  field: RunLimitKey
  min: number
  max: number
}

export const RUN_LIMIT_LABEL_KEYS: Record<RunLimitKey, MessageKey> = {
  maxBusinessReads: 'agent.limits.reads.label',
  maxModelSteps: 'agent.limits.steps.label',
  timeoutSeconds: 'agent.limits.timeout.label',
}
export const RUN_LIMIT_UNIT_KEYS: Record<RunLimitKey, MessageKey> = {
  maxBusinessReads: 'agent.limits.reads.unit',
  maxModelSteps: 'agent.limits.steps.unit',
  timeoutSeconds: 'agent.limits.timeout.unit',
}
export const RUN_LIMIT_HINT_KEYS: Record<RunLimitKey, MessageKey> = {
  maxBusinessReads: 'agent.limits.reads.hint',
  maxModelSteps: 'agent.limits.steps.hint',
  timeoutSeconds: 'agent.limits.timeout.hint',
}

export function draftFromRunLimits(limits: Readonly<RunLimits>): RunLimitsDraft {
  const draft = {} as RunLimitsDraft
  for (const key of RUN_LIMIT_KEYS) {
    const stored = limits[key]
    // An unlimited field still offers the default as the number to come back to when "Unlimited" is switched off.
    draft[key] = { unlimited: stored === null, value: String(stored ?? DEFAULT_RUN_LIMITS[key]) }
  }
  return draft
}

/** Strict whole number inside the key's bounds; empty, 0, fractions, signs, exponents and non-digits are all invalid. */
export function parseLimitText(key: RunLimitKey, text: string): number | null {
  const trimmed = text.trim()
  if (!/^\d{1,9}$/.test(trimmed)) return null
  const value = Number(trimmed)
  const { min, max } = RUN_LIMIT_BOUNDS[key]
  return value >= min && value <= max ? value : null
}

/** null = unlimited, number = valid limit, undefined = the field is currently invalid. */
export function fieldLimit(key: RunLimitKey, field: LimitFieldDraft): number | null | undefined {
  return field.unlimited ? null : (parseLimitText(key, field.value) ?? undefined)
}

export function validateRunLimitsDraft(draft: RunLimitsDraft): RunLimitIssue[] {
  const issues: RunLimitIssue[] = []
  for (const key of RUN_LIMIT_KEYS) {
    if (fieldLimit(key, draft[key]) === undefined) issues.push({ field: key, ...RUN_LIMIT_BOUNDS[key] })
  }
  return issues
}

/** The complete effective limits a draft stands for, or null while any field is invalid. */
export function runLimitsFromDraft(draft: RunLimitsDraft): RunLimits | null {
  const out = {} as RunLimits
  for (const key of RUN_LIMIT_KEYS) {
    const value = fieldLimit(key, draft[key])
    if (value === undefined) return null
    out[key] = value
  }
  return out
}

/** True when the draft differs from the saved limits (an invalid field always counts as a pending edit). */
export function runLimitsDraftDirty(draft: RunLimitsDraft, saved: Readonly<RunLimits>): boolean {
  return RUN_LIMIT_KEYS.some((key) => fieldLimit(key, draft[key]) !== saved[key])
}

export const runLimitsEqual = (a: Readonly<RunLimits>, b: Readonly<RunLimits>): boolean => RUN_LIMIT_KEYS.every((key) => a[key] === b[key])

/**
 * Explicit "Save limits" body: the three limits plus every saved channel pass-through (no apiKey, so stored keys are
 * preserved) and the saved default selection. Null while the draft is invalid.
 */
export function buildRunLimitsWrite(settings: Settings, draft: RunLimitsDraft): SettingsWrite | null {
  const limits = runLimitsFromDraft(draft)
  if (limits === null) return null
  return buildSettingsWrite(settings.revision, settings.channels.map(channelToWrite), settings.defaultSelection, limits)
}
