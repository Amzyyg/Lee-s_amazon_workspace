import { deleteJson, getJson, postJson, putJson } from './http'
import { parseTranslationSync, type TranslationSyncStatus } from './translations'
import { arr, bool, int, oneOf, rec, str, ValidationError } from './validate'

export const MODEL_PURPOSES = ['translation', 'jev'] as const
export type ModelPurpose = typeof MODEL_PURPOSES[number]
export interface ModelCredential {
  id: string
  purpose: ModelPurpose
  channel: string
  baseUrl: string
  model: string
  secretHint: string
  enabled: boolean
  priority: number
}
export interface ModelSettings {
  translation: ModelCredential[]
  jev: ModelCredential[]
  /** `implemented` = the JEV Choice protocol exists in source; `pending` = an older backend. Neither means "ready". */
  jevStatus: 'pending' | 'implemented'
}
export interface ModelCredentialWrite {
  purpose: ModelPurpose
  channel: string
  baseUrl: string
  model: string
  secret?: string | null
  enabled: boolean
}
export function parseModelCredential(raw: unknown, path = 'credential'): ModelCredential {
  const r = rec(raw, path)
  return {
    id: str(r.id, `${path}.id`), purpose: oneOf(r.purpose, `${path}.purpose`, MODEL_PURPOSES),
    channel: str(r.channel, `${path}.channel`), baseUrl: str(r.baseUrl, `${path}.baseUrl`),
    model: str(r.model, `${path}.model`), secretHint: str(r.secretHint, `${path}.secretHint`),
    enabled: bool(r.enabled, `${path}.enabled`), priority: int(r.priority, `${path}.priority`),
  }
}
export function parseModelSettings(raw: unknown): ModelSettings {
  const r = rec(raw, 'settings')
  const group = (purpose: ModelPurpose) => {
    const rows = arr(r[purpose], purpose, parseModelCredential)
    if (rows.some(row => row.purpose !== purpose) || new Set(rows.map(row => row.id)).size !== rows.length) throw new ValidationError(purpose, 'unique IDs in the requested purpose')
    return rows.sort((a, b) => a.priority - b.priority)
  }
  // `implemented` is the source-implemented JEV protocol; an older backend only reports `pending`, which stays accepted.
  return { translation: group('translation'), jev: group('jev'), jevStatus: oneOf(r.jevStatus, 'jevStatus', ['pending', 'implemented'] as const) }
}
export const fetchModelSettings = (signal: AbortSignal) => getJson('/model-settings', { signal }, parseModelSettings)
export function saveModelCredential(id: string | null, body: ModelCredentialWrite, signal: AbortSignal): Promise<ModelCredential> {
  const parse = (raw: unknown) => parseModelCredential(rec(raw, 'response').credential)
  return id ? putJson(`/model-settings/credentials/${encodeURIComponent(id)}`, { body, signal }, parse)
    : postJson('/model-settings/credentials', { body, signal }, parse)
}
export function removeModelCredential(id: string, signal: AbortSignal): Promise<boolean> {
  return deleteJson(`/model-settings/credentials/${encodeURIComponent(id)}`, { signal }, raw => {
    const removed = bool(rec(raw, 'response').removed, 'removed')
    if (!removed) throw new ValidationError('removed', 'true')
    return removed
  })
}
export const reorderModelCredentials = (purpose: ModelPurpose, ids: string[], signal: AbortSignal) =>
  putJson('/model-settings/order', { signal, body: { purpose, ids } }, parseModelSettings)

export interface ModelSettingsSyncResult {
  synced: boolean
  sync: TranslationSyncStatus
}
/**
 * Explicit retry of the Qinglong key sync (not a repeat of the key write). A 2xx answer must be synced:true;
 * any other outcome is an error body {code,reason} and is surfaced as an ApiError.
 */
export function syncModelSettings(signal: AbortSignal): Promise<ModelSettingsSyncResult> {
  return postJson('/model-settings/sync', { body: {}, signal, timeoutMs: 60_000 }, raw => {
    const r = rec(raw, 'syncResult')
    const synced = bool(r.synced, 'syncResult.synced')
    if (!synced) throw new ValidationError('syncResult.synced', 'true')
    return { synced, sync: parseTranslationSync(r.sync, 'syncResult.sync') }
  })
}
