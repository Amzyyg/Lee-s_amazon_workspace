import { deleteJson, getJson, postJson, putJson } from './http'
import { arr, bool, intOrNull, isRecord, oneOf, rec, str, strArr, strOrNull, ValidationError } from './validate'
import { isoDate, SITE_CODES } from './operations'
import type { ScopeRef } from '../types/operations'

export const RANK_POSITIONS = ['or', 'sbv'] as const
export type RankPosition = typeof RANK_POSITIONS[number]
export const MONITOR_PROVIDERS = ['sorftime-legacy', 'xydc'] as const
export type MonitorProvider = typeof MONITOR_PROVIDERS[number]
/** One ASIN x keyword combination selected for scheduled collection. */
export interface PairRef {
  asin: string
  keyword: string
}
export interface MonitorConfig extends ScopeRef {
  asins: string[]
  keywords: string[]
  /** Only the enabled combinations; any combination absent from this list is off. */
  enabledPairs: PairRef[]
  enabled: boolean
  updatedAt: string | null
  /** Absent only on the old API, which cannot save an explicit source selection. */
  providerId?: MonitorProvider
}
export interface RankPoint {
  asin: string
  date: string
  totalRank: number | null
  page: number | null
  pageRank: number | null
  providerId: 'xydc' | 'sorftime-legacy'
  observedTime: string | null
  collectedAt: string
  /** Optional product image the server may attach directly to a rank row; absent / blank / non-http(s) is simply not set. */
  imageUrl?: string
}
/** Current product identity image of one configured ASIN; null = none known. Independent of the queried dates and of rank points. */
export interface ProductImage {
  asin: string
  imageUrl: string | null
}
/** `enabled` = the pair is selected for the requested keyword; the global switch lives in MonitorConfig.enabled. */
export interface PairState {
  asin: string
  enabled: boolean
}
export const NATURAL_GAP_POLICY = 'naturalGapXiyouV1' as const
export interface NaturalFailure {
  asin: string
  date: string
  reason: 'noData' | 'requestFailed' | 'notSent'
  requestId: string
}
export interface RankMatrix extends ScopeRef {
  keyword: string
  position: RankPosition
  providerId?: MonitorProvider
  asins: string[]
  /** Observed dates plus recorded natural-coverage failures; never fabricated rank values. */
  dates: string[]
  rows: RankPoint[]
  pairStates: PairState[]
  naturalFailures?: NaturalFailure[]
  /** One entry per configured ASIN (server-resolved from stored data). Always set by the parser (an older server that omits it gives []); optional only so hand-built matrices stay valid. */
  productImages?: ProductImage[]
  /** Bounds the server applied; informational only (null when the server sent none). */
  range: { from: string | null; to: string | null; maxDays: number | null } | null
}
export interface MonitorState {
  config: MonitorConfig
  businessDate: string
  collectionPolicy?: typeof NATURAL_GAP_POLICY
  lastRun: { requestId: string | null; state: string; errorCode: string | null; finishedAt: string | null } | null
}
export type MonitorWrite = Pick<MonitorConfig, 'asins' | 'keywords' | 'enabled' | 'enabledPairs' | 'providerId'>

/** Terminal states of a collection request; anything else (pending, processing, unknown) is still treated as open. */
export const FINISHED_RUN_STATES = ['completed', 'failed', 'stopped'] as const
export const isRunFinished = (state: string): boolean => (FINISHED_RUN_STATES as readonly string[]).includes(state)
/** One accepted collection request. `pending` means accepted, not collected. */
export interface RefreshRun {
  requestId: string
  state: string
  channel: string | null
  requestedAt: string | null
  startedAt: string | null
  finishedAt: string | null
  errorCode: string | null
  errorMessage: string | null
  notes: string[]
}
export interface RefreshAnswer {
  run: RefreshRun
  /** Server warnings about an unverified or ambiguous dispatch; shown verbatim. */
  warnings: string[]
}

const base = '/operations/keyword-monitoring'
const configPath = (scope: ScopeRef) => `${base}/config/${encodeURIComponent(scope.projectId)}/${encodeURIComponent(scope.siteCode)}`

/** A request id may be numeric or textual on the wire; it is only ever echoed back in the run path. */
function idText(value: unknown, path: string): string {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
  return str(value, path)
}

function parseRun(raw: unknown): RefreshRun {
  const r = rec(raw, 'run')
  return { requestId: idText(r.requestId, 'run.requestId'), state: str(r.state, 'run.state'), channel: strOrNull(r.channel, 'run.channel'),
    requestedAt: strOrNull(r.requestedAt, 'run.requestedAt'), startedAt: strOrNull(r.startedAt, 'run.startedAt'), finishedAt: strOrNull(r.finishedAt, 'run.finishedAt'),
    errorCode: strOrNull(r.errorCode, 'run.errorCode'), errorMessage: strOrNull(r.errorMessage, 'run.errorMessage'),
    notes: Array.isArray(r.notes) ? strArr(r.notes, 'run.notes') : [] }
}

function parseRefreshAnswer(raw: unknown, scope: ScopeRef): RefreshAnswer {
  const r = rec(raw, 'refresh')
  if (r.projectId !== scope.projectId || r.siteCode !== scope.siteCode) throw new ValidationError('refresh', 'requested scope')
  return { run: parseRun(r.run), warnings: r.warnings === undefined || r.warnings === null ? [] : strArr(r.warnings, 'warnings') }
}

function parseConfig(raw: unknown, scope: ScopeRef): MonitorConfig {
  const r = rec(raw, 'config')
  const projectId = str(r.projectId, 'projectId')
  const siteCode = oneOf(r.siteCode, 'siteCode', SITE_CODES)
  if (projectId !== scope.projectId || siteCode !== scope.siteCode) throw new ValidationError('config', 'requested scope')
  return { projectId, siteCode, asins: strArr(r.asins, 'asins'), keywords: strArr(r.keywords, 'keywords'),
    providerId: r.providerId === undefined ? undefined : oneOf(r.providerId, 'providerId', MONITOR_PROVIDERS),
    enabledPairs: arr(r.enabledPairs, 'enabledPairs', (value, path) => {
      const pair = rec(value, path)
      return { asin: str(pair.asin, `${path}.asin`), keyword: str(pair.keyword, `${path}.keyword`) }
    }),
    enabled: bool(r.enabled, 'enabled'), updatedAt: strOrNull(r.updatedAt, 'updatedAt') }
}
export function fetchMonitor(scope: ScopeRef, signal: AbortSignal): Promise<MonitorState> {
  return getJson(configPath(scope), { signal }, raw => {
    const r = rec(raw, 'monitor')
    const run = r.lastRun === null ? null : rec(r.lastRun, 'lastRun')
    return { config: parseConfig(r.config, scope), businessDate: isoDate(r.businessDate, 'businessDate'),
      collectionPolicy: r.collectionPolicy === undefined ? undefined : oneOf(r.collectionPolicy, 'collectionPolicy', [NATURAL_GAP_POLICY]),
      lastRun: run ? { requestId: run.requestId === undefined || run.requestId === null ? null : idText(run.requestId, 'requestId'), state: str(run.state, 'state'), errorCode: strOrNull(run.errorCode, 'errorCode'), finishedAt: strOrNull(run.finishedAt, 'finishedAt') } : null }
  })
}
export function saveMonitor(scope: ScopeRef, body: MonitorWrite, signal: AbortSignal): Promise<MonitorConfig> {
  return putJson(configPath(scope), { signal, body }, raw => parseConfig(rec(raw, 'response').config, scope))
}
export function clearMonitor(scope: ScopeRef, signal: AbortSignal): Promise<MonitorConfig> {
  return deleteJson(configPath(scope), { signal }, raw => parseConfig(rec(raw, 'response').config, scope))
}
/** Product images are absolute http(s) URLs with a hostname (the stored link is passed through as-is, never upgraded or rewritten); blank, non-string, control characters, malformed, data:/javascript:/other schemes mean "no image". Returns the trimmed original text. */
export function imageUrlOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  // Literal "http(s)://" plus a host character: the WHATWG parser would otherwise "repair" `http:a.jpg` / `https:///a.jpg` into a host.
  if (!text || /[\u0000-\u001f\u007f-\u009f]/.test(text) || !/^https?:\/\/[^/\\?#]/i.test(text)) return null
  try {
    const url = new URL(text)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname ? text : null
  } catch {
    return null
  }
}
/** Lenient on purpose: imagery is decoration, so an omitted list (older backend) or a malformed entry never fails the rank table. */
function parseProductImages(raw: unknown): ProductImage[] {
  if (!Array.isArray(raw)) return []
  const images: ProductImage[] = []
  for (const item of raw) {
    if (!isRecord(item) || typeof item.asin !== 'string' || !item.asin.trim()) continue
    images.push({ asin: item.asin.trim(), imageUrl: imageUrlOrNull(item.imageUrl) })
  }
  return images
}
/** Both dates null = the server's default lookback (automatic range); both set = an explicit range of at most 30 days. */
export function fetchRanks(scope: ScopeRef, keyword: string, position: RankPosition, startDate: string | null, endDate: string | null, signal: AbortSignal, providerId?: MonitorProvider): Promise<RankMatrix> {
  const source = providerId ? { providerId } : {}
  const query = startDate && endDate ? { ...scope, ...source, keyword, position, startDate, endDate } : { ...scope, ...source, keyword, position }
  return getJson(`${base}/ranks`, { signal, query }, raw => {
    const r = rec(raw, 'matrix')
    if (r.projectId !== scope.projectId || r.siteCode !== scope.siteCode || r.keyword !== keyword || r.position !== position) {
      throw new ValidationError('matrix', 'requested scope and keyword/position')
    }
    // Root provider is the saved collection choice, not the provenance of every historical cell.
    const collectionProvider = r.providerId === undefined ? undefined : oneOf(r.providerId, 'providerId', MONITOR_PROVIDERS)
    if (providerId && collectionProvider !== providerId) throw new ValidationError('matrix.providerId', 'requested collection provider')
    const asins = strArr(r.asins, 'asins'), dates = arr(r.dates, 'dates', isoDate)
    const failureKeys = new Set<string>()
    const naturalFailures = r.naturalFailures === undefined ? [] : arr(r.naturalFailures, 'naturalFailures', (value, path) => {
      const f = rec(value, path)
      const failure: NaturalFailure = { asin: str(f.asin, `${path}.asin`), date: isoDate(f.date, `${path}.date`),
        reason: oneOf(f.reason, `${path}.reason`, ['noData', 'requestFailed', 'notSent']), requestId: str(f.requestId, `${path}.requestId`) }
      const key = `${failure.asin}|${failure.date}`
      if (position !== 'or' || !asins.includes(failure.asin) || !dates.includes(failure.date) || !failure.requestId || failureKeys.has(key))
        throw new ValidationError(path, 'one recorded natural failure within the requested matrix')
      failureKeys.add(key)
      return failure
    })
    return { ...scope, keyword, position, providerId: collectionProvider, asins, dates, naturalFailures,
      rows: arr(r.rows, 'rows', (value, path) => {
        const row = rec(value, path)
        const imageUrl = imageUrlOrNull(row.imageUrl)
        return { asin: str(row.asin, path), date: isoDate(row.date, path), totalRank: intOrNull(row.totalRank, path),
          page: intOrNull(row.page, path), pageRank: intOrNull(row.pageRank, path),
          providerId: oneOf(row.providerId, path, ['xydc', 'sorftime-legacy']),
          observedTime: strOrNull(row.observedTime, path), collectedAt: str(row.collectedAt, path), ...(imageUrl ? { imageUrl } : {}) }
      }),
      pairStates: arr(r.pairStates, 'pairStates', (value, path) => {
        const state = rec(value, path)
        return { asin: str(state.asin, `${path}.asin`), enabled: bool(state.enabled, `${path}.enabled`) }
      }),
      productImages: parseProductImages(r.productImages),
      range: isRecord(r.range) ? { from: strOrNull(r.range.from, 'range.from'), to: strOrNull(r.range.to, 'range.to'), maxDays: intOrNull(r.range.maxDays, 'range.maxDays') } : null }
  })
}
/** Starts one confirmed collection run; Sorftime may add one Xiyou call per pair with natural gaps. No retries. */
export function startRefresh(scope: ScopeRef, signal: AbortSignal): Promise<RefreshAnswer> {
  return postJson(`${base}/refresh`, { signal, body: { projectId: scope.projectId, siteCode: scope.siteCode, collectionPolicy: NATURAL_GAP_POLICY }, timeoutMs: 45_000 }, raw => parseRefreshAnswer(raw, scope))
}
/** Read-only status of one accepted request; never starts or repeats a collection. */
export function fetchRefreshRun(scope: ScopeRef, requestId: string, signal: AbortSignal): Promise<RefreshAnswer> {
  return getJson(`${base}/runs/${encodeURIComponent(requestId)}`, { signal, query: { projectId: scope.projectId, siteCode: scope.siteCode } }, raw => parseRefreshAnswer(raw, scope))
}
