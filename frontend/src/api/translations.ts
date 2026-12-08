import { getJson, postJson, type ApiError } from './http'
import { arr, bool, int, oneOf, rec, str, strOrNull, ValidationError, type Parser } from './validate'

export interface TranslationItem {
  text: string
  translation: string | null
  status: 'cached' | 'translated' | 'missing' | 'failed'
  errorCode: string | null
}
/** Exact source identity; never use advertising's sorted-word / lowercase merge key. */
export const translationTexts = (texts: readonly (string | null)[]): string[] => [...new Set(texts.map(text => text?.trim() ?? '').filter(Boolean))]
export function translationBatches(texts: readonly string[]): string[][] {
  const batches: string[][] = []
  let batch: string[] = [], size = 0
  for (const text of texts) {
    if (text.length > 500) continue
    if (batch.length === 50 || size + text.length > 10000) { batches.push(batch); batch = []; size = 0 }
    batch.push(text); size += text.length
  }
  if (batch.length) batches.push(batch)
  return batches
}
export function parseTranslations(raw: unknown, texts: readonly string[]): TranslationItem[] {
  const r = rec(raw, 'translations')
  oneOf(r.targetLanguage, 'targetLanguage', ['zh-CN'] as const)
  const items = arr(r.items, 'items', (value, path) => {
    const item = rec(value, path)
    const status = oneOf(item.status, `${path}.status`, ['cached', 'translated', 'missing', 'failed'] as const)
    const translation = strOrNull(item.translation, `${path}.translation`)
    if ((status === 'cached' || status === 'translated') && !translation?.trim()) throw new ValidationError(path, 'nonempty translation')
    if ((status === 'missing' || status === 'failed') && translation !== null) throw new ValidationError(path, 'no translation for missing or failed result')
    return { text: str(item.text, `${path}.text`), translation, status, errorCode: strOrNull(item.errorCode, `${path}.errorCode`) }
  })
  if (items.length !== texts.length || new Set(items.map(item => item.text)).size !== items.length || items.some(item => !texts.includes(item.text))) throw new ValidationError('items', 'one result per requested text')
  return items
}
export function lookupTranslations(texts: string[], signal: AbortSignal): Promise<TranslationItem[]> {
  return postJson('/translations/lookup', { body: { texts }, signal }, raw => parseTranslations(raw, texts))
}
export function translateTexts(texts: string[], signal: AbortSignal): Promise<TranslationItem[]> {
  return postJson('/translations/translate', { body: { texts }, signal, timeoutMs: 100_000 }, raw => parseTranslations(raw, texts))
}

// ---------------- background translation automation (Qinglong) ----------------

export type TranslationSyncState = 'notConfigured' | 'pending' | 'synced' | 'failed'
export interface TranslationSyncStatus {
  state: TranslationSyncState
  desiredRevision: string | null
  appliedRevision: string | null
  lastSyncedAt: string | null
  errorCode: string | null
}
export interface TranslationAutomationCounts {
  total: number
  cached: number
  /** Missing + failed terms still waiting for the scheduled job. */
  pending: number
  failed: number
  /** Terms skipped on purpose (e.g. ASIN-only or length); informational, never part of pending. */
  excluded: number
}
export interface TranslationAutomationChannel {
  channel: string
  model: string | null
  translated: number
  failed: number
  errorCode: string | null
}
export type TranslationAutomationRunStatus = 'running' | 'completed' | 'partial' | 'failed'
export interface TranslationAutomationRun {
  startedAt: string
  finishedAt: string | null
  status: TranslationAutomationRunStatus
  translated: number
  failed: number
  channels: TranslationAutomationChannel[]
}
export interface TranslationAutomationSchedule {
  configured: boolean
  enabled: boolean
  cron: string | null
  reason: string | null
}
export interface TranslationAutomationStatus {
  /** Server-side automation flag; false before deployment or after an explicit disable. */
  enabled: boolean
  intervalMinutes: number
  sync: TranslationSyncStatus
  counts: TranslationAutomationCounts
  lastRun: TranslationAutomationRun | null
  schedule: TranslationAutomationSchedule
}
export interface TranslationAutomationRunResult {
  accepted: boolean
  alreadyRunning: boolean
  requestId: string | null
}

const SYNC_STATES: readonly TranslationSyncState[] = ['notConfigured', 'pending', 'synced', 'failed']
const RUN_STATUSES: readonly TranslationAutomationRunStatus[] = ['running', 'completed', 'partial', 'failed']

function count(value: unknown, path: string): number {
  const parsed = int(value, path)
  if (parsed < 0) throw new ValidationError(path, 'non-negative integer')
  return parsed
}

export const parseTranslationSync: Parser<TranslationSyncStatus> = (raw, path) => {
  const r = rec(raw, path)
  return {
    state: oneOf(r.state, `${path}.state`, SYNC_STATES),
    desiredRevision: strOrNull(r.desiredRevision, `${path}.desiredRevision`),
    appliedRevision: strOrNull(r.appliedRevision, `${path}.appliedRevision`),
    lastSyncedAt: strOrNull(r.lastSyncedAt, `${path}.lastSyncedAt`),
    errorCode: strOrNull(r.errorCode, `${path}.errorCode`),
  }
}

const parseAutomationChannel: Parser<TranslationAutomationChannel> = (raw, path) => {
  const r = rec(raw, path)
  return {
    channel: str(r.channel, `${path}.channel`),
    model: strOrNull(r.model, `${path}.model`),
    translated: count(r.translated, `${path}.translated`),
    failed: count(r.failed, `${path}.failed`),
    errorCode: strOrNull(r.errorCode, `${path}.errorCode`),
  }
}

export const parseTranslationRun: Parser<TranslationAutomationRun> = (raw, path) => {
  const r = rec(raw, path)
  const status = oneOf(r.status, `${path}.status`, RUN_STATUSES)
  const finishedAt = strOrNull(r.finishedAt, `${path}.finishedAt`)
  // A run still reported as running cannot carry a finish time; do not display a dishonest timeline.
  if (status === 'running' && finishedAt !== null) throw new ValidationError(`${path}.finishedAt`, 'null while the run is running')
  return {
    startedAt: str(r.startedAt, `${path}.startedAt`),
    finishedAt,
    status,
    translated: count(r.translated, `${path}.translated`),
    failed: count(r.failed, `${path}.failed`),
    channels: arr(r.channels, `${path}.channels`, parseAutomationChannel),
  }
}

export const parseTranslationAutomation: Parser<TranslationAutomationStatus> = (raw, path) => {
  const r = rec(raw, path)
  const counts = rec(r.counts, `${path}.counts`)
  const schedule = rec(r.schedule, `${path}.schedule`)
  const intervalMinutes = count(r.intervalMinutes, `${path}.intervalMinutes`)
  if (intervalMinutes < 1) throw new ValidationError(`${path}.intervalMinutes`, 'positive integer')
  return {
    enabled: bool(r.enabled, `${path}.enabled`),
    intervalMinutes,
    sync: parseTranslationSync(r.sync, `${path}.sync`),
    counts: {
      total: count(counts.total, `${path}.counts.total`),
      cached: count(counts.cached, `${path}.counts.cached`),
      pending: count(counts.pending, `${path}.counts.pending`),
      failed: count(counts.failed, `${path}.counts.failed`),
      excluded: count(counts.excluded, `${path}.counts.excluded`),
    },
    lastRun: r.lastRun === null || r.lastRun === undefined ? null : parseTranslationRun(r.lastRun, `${path}.lastRun`),
    schedule: {
      configured: bool(schedule.configured, `${path}.schedule.configured`),
      enabled: bool(schedule.enabled, `${path}.schedule.enabled`),
      cron: strOrNull(schedule.cron, `${path}.schedule.cron`),
      reason: strOrNull(schedule.reason, `${path}.schedule.reason`),
    },
  }
}

export const parseTranslationAutomationRunResult: Parser<TranslationAutomationRunResult> = (raw, path) => {
  const r = rec(raw, path)
  const accepted = bool(r.accepted, `${path}.accepted`)
  const alreadyRunning = bool(r.alreadyRunning, `${path}.alreadyRunning`)
  // A 2xx answer must say either that this dispatch was queued or that a run is already in progress.
  if (!accepted && !alreadyRunning) throw new ValidationError(path, 'accepted or alreadyRunning true')
  return { accepted, alreadyRunning, requestId: strOrNull(r.requestId, `${path}.requestId`) }
}

/** Cache-only read of the automation status. A paid provider call is never made from here. */
export const fetchTranslationAutomation = (signal: AbortSignal): Promise<TranslationAutomationStatus> =>
  getJson('/translations/automation', { signal }, raw => parseTranslationAutomation(raw, 'automation'))

/** Explicit dispatch of the mapped Qinglong job; an unknown outcome must never be resubmitted automatically. */
export const runTranslationAutomation = (signal: AbortSignal): Promise<TranslationAutomationRunResult> =>
  postJson('/translations/automation/run', { body: {}, signal, timeoutMs: 60_000 }, raw => parseTranslationAutomationRunResult(raw, 'run'))

/** Missing endpoint (older backend, 404) or missing schema/storage (503) means unavailable, never zero counts. */
export function isTranslationAutomationUnavailable(error: ApiError): boolean {
  return error.kind === 'unavailable' || error.status === 404
}

/** ASIN-only search terms carry no natural language, so they are never sent for translation. */
const ASIN_ONLY = /^B0[0-9A-Z]{8}$/i
export function isAsinOnlyTerm(text: string | null | undefined): boolean {
  const value = text?.trim()
  return Boolean(value) && ASIN_ONLY.test(value!)
}
/** Exact trimmed identities (no normalization), skipping blank and ASIN-only terms. */
export function translatableTermTexts(texts: readonly (string | null)[]): string[] {
  return translationTexts(texts).filter(text => !isAsinOnlyTerm(text))
}
