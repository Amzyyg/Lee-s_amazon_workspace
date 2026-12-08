// Competitor monitoring client. Reads/writes the local API only (watchlist configuration + mart snapshots); the daily
// 09:10 run belongs to the Qinglong task, and the only dispatch this client can ask for is ONE manual snapshot of the
// current project+site, which the server gates and records itself.
import { getJson, postJson, putJson } from './http'
import { arr, bool, decOrNull, intOrNull, oneOf, rec, str, strArr, strOrNull, ValidationError } from './validate'
import { isoDate, SITE_CODES } from './operations'
import { isRunFinished } from './keywordMonitoring'
import type { ScopeRef } from '../types/operations'

export const ASIN_PATTERN = /^[A-Z0-9]{10}$/
export const PRODUCT_STATUSES = ['available', 'disabled', 'noData'] as const
export type ProductStatus = typeof PRODUCT_STATUSES[number]
export const PRICE_BASES = ['listed', 'afterCoupon'] as const
export type PriceBasis = typeof PRICE_BASES[number]

export interface WatchItem {
  asin: string
  enabled: boolean
}
export interface CompetitorConfig extends ScopeRef {
  items: WatchItem[]
  updatedAt: string | null
}
export interface CompetitorRun {
  requestId: string | null
  state: string
  errorCode: string | null
  finishedAt: string | null
  requestedAt: string | null
}
export interface CompetitorConfigState {
  config: CompetitorConfig
  businessDate: string
  schedule: string
  timeZone: string
  lastRun: CompetitorRun | null
}
export interface SubcategoryRank {
  name: string
  code: string | null
  /** null = the provider gave no rank for this category (unknown, never zero). */
  rank: number | null
}
export interface CompetitorProduct {
  asin: string
  enabled: boolean
  status: ProductStatus
  dataDate: string | null
  imageUrl: string | null
  title: string | null
  /** Decimal string; null = unknown (never zero). */
  price: string | null
  priceBasis: PriceBasis | null
  currency: string | null
  /** null = not reported / unknown; '' = explicitly no coupon; otherwise the coupon text as normalized by the server (e.g. '20%', 'EUR 5'). */
  coupon: string | null
  subcategoryRanks: SubcategoryRank[]
  providerId: string | null
  sourceUpdatedAt: string | null
  collectedAt: string | null
}
export interface CompetitorProducts extends ScopeRef {
  date: string
  businessDate: string
  items: CompetitorProduct[]
}

const base = '/operations/competitor-monitoring'
const configPath = (scope: ScopeRef) => `${base}/config/${encodeURIComponent(scope.projectId)}/${encodeURIComponent(scope.siteCode)}`

function checkScope(path: string, r: Record<string, unknown>, scope: ScopeRef): void {
  if (str(r.projectId, `${path}.projectId`) !== scope.projectId || oneOf(r.siteCode, `${path}.siteCode`, SITE_CODES) !== scope.siteCode) {
    throw new ValidationError(path, 'requested scope')
  }
}

function asin(value: unknown, path: string): string {
  const text = str(value, path)
  if (!ASIN_PATTERN.test(text)) throw new ValidationError(path, 'ASIN')
  return text
}

export function parseConfig(raw: unknown, scope: ScopeRef): CompetitorConfig {
  const r = rec(raw, 'config')
  checkScope('config', r, scope)
  const items = arr(r.items, 'items', (value, path) => {
    const item = rec(value, path)
    return { asin: asin(item.asin, `${path}.asin`), enabled: bool(item.enabled, `${path}.enabled`) }
  })
  if (new Set(items.map(item => item.asin)).size !== items.length) throw new ValidationError('items', 'unique ASINs')
  return { projectId: scope.projectId, siteCode: scope.siteCode, items, updatedAt: strOrNull(r.updatedAt, 'updatedAt') }
}

export function parseProduct(value: unknown, path: string): CompetitorProduct {
  const r = rec(value, path)
  const status = oneOf(r.status, `${path}.status`, PRODUCT_STATUSES)
  const identity = {
    asin: asin(r.asin, `${path}.asin`),
    enabled: bool(r.enabled, `${path}.enabled`),
    status,
  }
  // Only an available snapshot carries daily metrics. Anything else is shown as no data: a disabled or empty
  // day never displays a price, coupon or rank, even if a payload carried one.
  if (status !== 'available') {
    return { ...identity, dataDate: null, imageUrl: null, title: null, price: null, priceBasis: null, currency: null, coupon: null,
      subcategoryRanks: [], providerId: null, sourceUpdatedAt: null, collectedAt: null }
  }
  return {
    ...identity,
    dataDate: r.dataDate === null || r.dataDate === undefined ? null : isoDate(r.dataDate, `${path}.dataDate`),
    imageUrl: strOrNull(r.imageUrl, `${path}.imageUrl`),
    title: strOrNull(r.title, `${path}.title`),
    price: decOrNull(r.price, `${path}.price`),
    priceBasis: r.priceBasis === null || r.priceBasis === undefined ? null : oneOf(r.priceBasis, `${path}.priceBasis`, PRICE_BASES),
    currency: strOrNull(r.currency, `${path}.currency`),
    coupon: strOrNull(r.coupon, `${path}.coupon`),
    subcategoryRanks: arr(r.subcategoryRanks, `${path}.subcategoryRanks`, (entry, p) => {
      const rank = rec(entry, p)
      return { name: str(rank.name, `${p}.name`), code: strOrNull(rank.code, `${p}.code`), rank: intOrNull(rank.rank, `${p}.rank`) }
    }),
    providerId: strOrNull(r.providerId, `${path}.providerId`),
    sourceUpdatedAt: strOrNull(r.sourceUpdatedAt, `${path}.sourceUpdatedAt`),
    collectedAt: strOrNull(r.collectedAt, `${path}.collectedAt`),
  }
}

export function fetchCompetitorConfig(scope: ScopeRef, signal: AbortSignal): Promise<CompetitorConfigState> {
  return getJson(configPath(scope), { signal }, raw => {
    const r = rec(raw, 'competitorConfig')
    const run = r.lastRun === null || r.lastRun === undefined ? null : rec(r.lastRun, 'lastRun')
    return {
      config: parseConfig(r.config, scope),
      businessDate: isoDate(r.businessDate, 'businessDate'),
      schedule: str(r.schedule, 'schedule'),
      timeZone: str(r.timeZone, 'timeZone'),
      // The latest run of the scope is only a summary: an accepted one-off request is identified by its own requestId,
      // so the page can follow exactly that run instead of guessing which run is open.
      lastRun: run ? {
        requestId: run.requestId === undefined || run.requestId === null ? null : str(run.requestId, 'lastRun.requestId'),
        state: str(run.state, 'lastRun.state'),
        errorCode: strOrNull(run.errorCode, 'lastRun.errorCode'),
        finishedAt: strOrNull(run.finishedAt, 'lastRun.finishedAt'),
        requestedAt: run.requestedAt === undefined || run.requestedAt === null ? null : str(run.requestedAt, 'lastRun.requestedAt'),
      } : null,
    }
  })
}

/** The submitted list is the whole watchlist: an absent ASIN loses its configuration row only (history is kept). */
export function saveCompetitorConfig(scope: ScopeRef, items: readonly WatchItem[], signal: AbortSignal): Promise<CompetitorConfig> {
  return putJson(configPath(scope), { signal, body: { items: items.map(item => ({ asin: item.asin, enabled: item.enabled })) } },
    raw => parseConfig(rec(raw, 'response').config, scope))
}

export function fetchCompetitorProducts(scope: ScopeRef, date: string, signal: AbortSignal): Promise<CompetitorProducts> {
  return getJson(`${base}/products`, { signal, query: { ...scope, date } }, raw => {
    const r = rec(raw, 'competitorProducts')
    checkScope('competitorProducts', r, scope)
    const answered = isoDate(r.date, 'date')
    if (answered !== date) throw new ValidationError('date', `requested date ${date}`)
    const items = arr(r.items, 'items', parseProduct)
    if (new Set(items.map(item => item.asin)).size !== items.length) throw new ValidationError('items', 'unique ASINs')
    return { ...scope, date: answered, businessDate: isoDate(r.businessDate, 'businessDate'), items }
  })
}

// ---------------------------------------------------------------- immediate manual collection

/** One accepted collection request. `pending` means accepted, not collected. */
export interface CompetitorRefreshRun {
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
export interface CompetitorRefreshAnswer {
  run: CompetitorRefreshRun
  /** Server warnings about an unverified or ambiguous dispatch; shown verbatim. */
  warnings: string[]
}

export const isCompetitorRunFinished = (state: string): boolean => isRunFinished(state)

function parseRefreshRun(raw: unknown): CompetitorRefreshRun {
  const r = rec(raw, 'run')
  return {
    requestId: str(r.requestId, 'run.requestId'), state: str(r.state, 'run.state'),
    channel: strOrNull(r.channel, 'run.channel'), requestedAt: strOrNull(r.requestedAt, 'run.requestedAt'),
    startedAt: strOrNull(r.startedAt, 'run.startedAt'), finishedAt: strOrNull(r.finishedAt, 'run.finishedAt'),
    errorCode: strOrNull(r.errorCode, 'run.errorCode'), errorMessage: strOrNull(r.errorMessage, 'run.errorMessage'),
    notes: r.notes === undefined || r.notes === null ? [] : strArr(r.notes, 'run.notes'),
  }
}

function parseRefreshAnswer(raw: unknown, scope: ScopeRef): CompetitorRefreshAnswer {
  const r = rec(raw, 'refresh')
  checkScope('refresh', r, scope)
  return { run: parseRefreshRun(r.run), warnings: r.warnings === undefined || r.warnings === null ? [] : strArr(r.warnings, 'warnings') }
}

/**
 * Asks the server for ONE snapshot of the saved, enabled targets of this scope. Never retried by the caller: a timeout
 * or a lost answer is ambiguous, so the state is read again instead of resending.
 */
export function startCompetitorRefresh(scope: ScopeRef, signal: AbortSignal): Promise<CompetitorRefreshAnswer> {
  return postJson(`${base}/refresh`, { signal, body: { projectId: scope.projectId, siteCode: scope.siteCode }, timeoutMs: 45_000 },
    raw => parseRefreshAnswer(raw, scope))
}

/** Read-only status of one accepted request; never starts or repeats a collection. */
export function fetchCompetitorRefreshRun(scope: ScopeRef, requestId: string, signal: AbortSignal): Promise<CompetitorRefreshAnswer> {
  return getJson(`${base}/runs/${encodeURIComponent(requestId)}`, { signal, query: { projectId: scope.projectId, siteCode: scope.siteCode } },
    raw => parseRefreshAnswer(raw, scope))
}
