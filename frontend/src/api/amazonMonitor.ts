// Cloud monitor: reads of stored data, and explicit versioned management of collection configuration.
// Keep typed error codes (including conflict/unknown outcome), cancellation and the existing session-auth behavior.
import { reportUnauthorized } from '../auth/authEvents'
import type {
  AmzAutomationResult,
  AmzCreateTarget,
  AmzEnabledWrite,
  AmzHistoryPoint,
  AmzKeywordCell,
  AmzKeywordHour,
  AmzKeywordMatrixRow,
  AmzKeywordResult,
  AmzKeywords,
  AmzKeywordsQuery,
  AmzOptions,
  AmzProduct,
  AmzProductDetail,
  AmzProductDetailQuery,
  AmzProducts,
  AmzProductsQuery,
  AmzRankSlot,
  AmzRun,
  AmzRuns,
  AmzShopDay,
  AmzShopDayItem,
  AmzShopDayQuery,
  AmzTarget,
  AmzTargetConfig,
  AmzVariant,
} from '../types/amazonMonitor'
import { AMZ_COMPARISON_STATUSES, AMZ_DAY_VIEWS, AMZ_SCOPES, AMZ_TARGET_TYPES } from '../types/amazonMonitor'
import { ApiError, LOGIN_REQUIRED, buildUrl, type QueryParams } from './http'
import { ValidationError, arr, bool, int, intOrNull, nullable, oneOf, rec, str, strArr, strOrNull } from './validate'

export const AMZ_CODE_NOT_CONFIGURED = 'amazonMonitorNotConfigured'
export const AMZ_CODE_UNAVAILABLE = 'amazonMonitorUnavailable'
export const AMZ_CODE_INVALID_QUERY = 'invalidAmazonMonitorQuery'
export const AMZ_CODE_NOT_FOUND = 'amazonMonitorNotFound'

/** A slot is a source value: text or an integer. It is shown exactly as received and never reinterpreted. */
function slotText(value: unknown, path: string): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isInteger(value)) return String(value)
  throw new ValidationError(path, 'string or integer')
}

export function parseAmzTarget(raw: unknown, path = 'target'): AmzTarget {
  const r = rec(raw, path)
  return {
    id: str(r.id, `${path}.id`),
    type: oneOf(r.type, `${path}.type`, AMZ_TARGET_TYPES),
    site: str(r.site, `${path}.site`),
    name: str(r.name, `${path}.name`),
    sellerId: strOrNull(r.sellerId, `${path}.sellerId`),
    asin: strOrNull(r.asin, `${path}.asin`),
    keyword: strOrNull(r.keyword, `${path}.keyword`),
    enabled: bool(r.enabled, `${path}.enabled`),
    revision: str(r.revision, `${path}.revision`),
  }
}

export function parseAmzRun(raw: unknown, path = 'run'): AmzRun {
  const r = rec(raw, path)
  return {
    id: str(r.id, `${path}.id`),
    targetId: str(r.targetId, `${path}.targetId`),
    targetType: oneOf(r.targetType, `${path}.targetType`, AMZ_TARGET_TYPES),
    site: str(r.site, `${path}.site`),
    runDate: str(r.runDate, `${path}.runDate`),
    slot: slotText(r.slot, `${path}.slot`),
    createdAt: str(r.createdAt, `${path}.createdAt`),
    updatedAt: strOrNull(r.updatedAt, `${path}.updatedAt`),
    state: str(r.state, `${path}.state`),
    listingComplete: bool(r.listingComplete, `${path}.listingComplete`),
    published: bool(r.published, `${path}.published`),
    error: strOrNull(r.error, `${path}.error`),
  }
}

/* ---------------------------------------------------------------- rating evidence */

const RATING_NUMBER = '(\\d(?:[.,]\\d{1,2})?)'
/** Only unambiguous "x of 5" shapes (plain number, "3,9 von 5 Sternen", "4.5 out of 5 stars", "4,5/5", "5つ星のうち4.5"). */
const RATING_PATTERNS: readonly RegExp[] = [
  new RegExp(`^${RATING_NUMBER}$`),
  new RegExp(`^${RATING_NUMBER}\\s*(?:von|out of|sur|su|de|of|van|z|av|na|/)\\s*5(?:[.,]0)?(?=\\s|$)`, 'i'),
  new RegExp(`^5\\s*(?:つ星のうち|星，最多|颗星，最多|星中)\\s*${RATING_NUMBER}`),
]

/** Numeric 0..5 rating from source text, or null when the text is missing or not unambiguous. Never a default 0. */
export function ratingFromText(text: string | null | undefined): number | null {
  if (typeof text !== 'string') return null
  const source = text.trim().replace(/\s+/g, ' ')
  if (source === '') return null
  for (const pattern of RATING_PATTERNS) {
    const match = pattern.exec(source)
    if (!match?.[1]) continue
    const value = Number(match[1].replace(',', '.'))
    return Number.isFinite(value) && value >= 0 && value <= 5 ? value : null
  }
  return null
}

/** Server value wins (validated 0..5 or explicit null). Only an OLDER payload without the key derives it from the text. */
function ratingValueOf(r: Record<string, unknown>, path: string, rating: string | null): number | null {
  const value = r.ratingValue
  if (value === undefined) return ratingFromText(rating)
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 5) throw new ValidationError(`${path}.ratingValue`, 'number 0..5 or null')
  return value
}

/** Deal flags are positive evidence only: absent (older payload) is "not evidenced", i.e. false. */
function flagOf(value: unknown, path: string): boolean {
  return value === undefined || value === null ? false : bool(value, path)
}

export function parseAmzProduct(raw: unknown, path = 'product'): AmzProduct {
  const r = rec(raw, path)
  const s = (key: string): string | null => strOrNull(r[key], `${path}.${key}`)
  const rating = s('rating')
  return {
    runId: str(r.runId, `${path}.runId`),
    asin: str(r.asin, `${path}.asin`),
    title: s('title'),
    imageUrl: s('imageUrl'),
    url: s('url'),
    brand: s('brand'),
    price: s('price'),
    listPrice: s('listPrice'),
    currency: s('currency'),
    rating,
    ratingValue: ratingValueOf(r, path, rating),
    reviewsCount: s('reviewsCount'),
    coupon: s('coupon'),
    promotion: s('promotion'),
    dealBadge: s('dealBadge'),
    isLightningDeal: flagOf(r.isLightningDeal, `${path}.isLightningDeal`),
    isLimitedTimeDeal: flagOf(r.isLimitedTimeDeal, `${path}.isLimitedTimeDeal`),
    badge: s('badge'),
    firstObservedDate: s('firstObservedDate'),
    detailStatus: s('detailStatus'),
    detailReason: s('detailReason'),
    isListing: bool(r.isListing, `${path}.isListing`),
  }
}

/** A positive source page number, or null (organic / unknown). Absent on an older payload = null, never page 1. */
function pageOf(value: unknown, path: string): number | null {
  if (value === undefined || value === null) return null
  const page = int(value, path)
  if (page < 1) throw new ValidationError(path, 'positive page number or null')
  return page
}

function countOf(value: unknown, path: string): number | null {
  const count = intOrNull(value, path)
  if (count !== null && count < 0) throw new ValidationError(path, 'non-negative integer or null')
  return count
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
function dayOrNull(value: unknown, path: string): string | null {
  const text = strOrNull(value, path)
  if (text !== null && !DAY_PATTERN.test(text)) throw new ValidationError(path, 'YYYY-MM-DD or null')
  return text
}

function parseShopDayItem(raw: unknown, path: string): AmzShopDayItem {
  const r = rec(raw, path)
  return {
    product: parseAmzProduct(r.product, `${path}.product`),
    isNew: r.isNew === undefined || r.isNew === null ? null : bool(r.isNew, `${path}.isNew`),
  }
}

export function parseAmzShopDay(raw: unknown): AmzShopDay {
  const r = rec(raw, 'shopDay')
  const counts = rec(r.counts, 'shopDay.counts')
  return {
    targetId: str(r.targetId, 'shopDay.targetId'),
    date: dayOrNull(r.date, 'shopDay.date'),
    previousDate: dayOrNull(r.previousDate, 'shopDay.previousDate'),
    view: oneOf(r.view, 'shopDay.view', AMZ_DAY_VIEWS),
    comparisonStatus: oneOf(r.comparisonStatus, 'shopDay.comparisonStatus', AMZ_COMPARISON_STATUSES),
    counts: {
      all: countOf(counts.all, 'shopDay.counts.all'),
      added: countOf(counts.added, 'shopDay.counts.added'),
      removed: countOf(counts.removed, 'shopDay.counts.removed'),
    },
    page: int(r.page, 'shopDay.page'),
    pageSize: int(r.pageSize, 'shopDay.pageSize'),
    total: countOf(r.total, 'shopDay.total'),
    items: arr(r.items, 'shopDay.items', parseShopDayItem),
    warnings: strArr(r.warnings, 'shopDay.warnings'),
  }
}

function parseVariant(raw: unknown, path: string): AmzVariant {
  const r = rec(raw, path)
  return {
    asin: str(r.asin, `${path}.asin`),
    sourceAsin: strOrNull(r.sourceAsin, `${path}.sourceAsin`),
    parentAsin: strOrNull(r.parentAsin, `${path}.parentAsin`),
    sourceUrl: strOrNull(r.sourceUrl, `${path}.sourceUrl`),
    evidence: strOrNull(r.evidence, `${path}.evidence`),
  }
}

function parseHistory(raw: unknown, path: string): AmzHistoryPoint {
  const r = rec(raw, path)
  return {
    runId: str(r.runId, `${path}.runId`),
    runDate: str(r.runDate, `${path}.runDate`),
    slot: slotText(r.slot, `${path}.slot`),
    collectedAt: str(r.collectedAt, `${path}.collectedAt`),
    price: strOrNull(r.price, `${path}.price`),
    currency: strOrNull(r.currency, `${path}.currency`),
    rating: strOrNull(r.rating, `${path}.rating`),
    reviewsCount: strOrNull(r.reviewsCount, `${path}.reviewsCount`),
  }
}

function parseKeywordResult(raw: unknown, path: string): AmzKeywordResult {
  const r = rec(raw, path)
  const s = (key: string): string | null => strOrNull(r[key], `${path}.${key}`)
  return {
    runId: str(r.runId, `${path}.runId`),
    asin: str(r.asin, `${path}.asin`),
    position: int(r.position, `${path}.position`),
    pageNumber: pageOf(r.pageNumber, `${path}.pageNumber`),
    organicPosition: intOrNull(r.organicPosition, `${path}.organicPosition`),
    placement: str(r.placement, `${path}.placement`),
    title: s('title'),
    url: s('url'),
    imageUrl: s('imageUrl'),
    price: s('price'),
    listPrice: s('listPrice'),
    currency: s('currency'),
    rating: s('rating'),
    reviewsCount: s('reviewsCount'),
    deal: s('deal'),
  }
}

function parseKeywordHour(raw: unknown, path: string): AmzKeywordHour {
  const r = rec(raw, path)
  return {
    hour: hourOf(r.hour, `${path}.hour`),
    run: parseAmzRun(r.run, `${path}.run`),
    resultCount: int(r.resultCount, `${path}.resultCount`),
    complete: bool(r.complete, `${path}.complete`),
  }
}

function hourOf(value: unknown, path: string): number {
  const hour = int(value, path)
  if (hour < 0 || hour > 23) throw new ValidationError(path, 'hour 0..23')
  return hour
}

function parseKeywordCell(raw: unknown, path: string): AmzKeywordCell {
  const r = rec(raw, path)
  return {
    hour: hourOf(r.hour, `${path}.hour`),
    rank: intOrNull(r.rank, `${path}.rank`),
    pageNumber: pageOf(r.pageNumber, `${path}.pageNumber`),
    placements: strArr(r.placements, `${path}.placements`),
  }
}

function parseKeywordRow(raw: unknown, path: string): AmzKeywordMatrixRow {
  const r = rec(raw, path)
  return {
    asin: str(r.asin, `${path}.asin`),
    title: strOrNull(r.title, `${path}.title`),
    imageUrl: strOrNull(r.imageUrl, `${path}.imageUrl`),
    focused: bool(r.focused, `${path}.focused`),
    cells: arr(r.cells, `${path}.cells`, parseKeywordCell),
  }
}

function parseRankSlot(raw: unknown, path: string): AmzRankSlot {
  const r = rec(raw, path)
  return {
    hour: hourOf(r.hour, `${path}.hour`),
    rank: int(r.rank, `${path}.rank`),
    pageNumber: pageOf(r.pageNumber, `${path}.pageNumber`),
    asin: str(r.asin, `${path}.asin`),
    placement: str(r.placement, `${path}.placement`),
  }
}

export function parseAmzOptions(raw: unknown): AmzOptions {
  const r = rec(raw, 'options')
  return {
    targets: arr(r.targets, 'options.targets', parseAmzTarget),
    // Tri-state: absent / null stays null (unknown). It is never coerced to false and never means "online".
    automationEnabled: r.automationEnabled === undefined || r.automationEnabled === null ? null : bool(r.automationEnabled, 'options.automationEnabled'),
    automationRevision: r.automationRevision === null ? null : str(r.automationRevision, 'options.automationRevision'),
    configWritable: bool(r.configWritable, 'options.configWritable'),
    ...(r.createSites === undefined ? {} : { createSites: strArr(r.createSites, 'options.createSites') }),
    generatedAt: str(r.generatedAt, 'options.generatedAt'),
    warnings: strArr(r.warnings, 'options.warnings'),
  }
}

export function parseAmzAutomationResult(raw: unknown): AmzAutomationResult {
  const r = rec(raw, 'automation')
  return {
    automationEnabled: bool(r.automationEnabled, 'automation.automationEnabled'),
    automationRevision: str(r.automationRevision, 'automation.automationRevision'),
  }
}

export function parseAmzRuns(raw: unknown): AmzRuns {
  const r = rec(raw, 'runs')
  return {
    targetId: str(r.targetId, 'runs.targetId'),
    runs: arr(r.runs, 'runs.runs', parseAmzRun),
    truncated: bool(r.truncated, 'runs.truncated'),
    warnings: strArr(r.warnings, 'runs.warnings'),
  }
}

export function parseAmzProducts(raw: unknown): AmzProducts {
  const r = rec(raw, 'products')
  return {
    targetId: str(r.targetId, 'products.targetId'),
    run: parseAmzRun(r.run, 'products.run'),
    page: int(r.page, 'products.page'),
    pageSize: int(r.pageSize, 'products.pageSize'),
    total: int(r.total, 'products.total'),
    products: arr(r.products, 'products.products', parseAmzProduct),
    warnings: strArr(r.warnings, 'products.warnings'),
  }
}

export function parseAmzProductDetail(raw: unknown): AmzProductDetail {
  const r = rec(raw, 'detail')
  return {
    targetId: str(r.targetId, 'detail.targetId'),
    run: parseAmzRun(r.run, 'detail.run'),
    product: parseAmzProduct(r.product, 'detail.product'),
    variants: arr(r.variants, 'detail.variants', parseVariant),
    history: arr(r.history, 'detail.history', parseHistory),
    historyTruncated: bool(r.historyTruncated, 'detail.historyTruncated'),
    warnings: strArr(r.warnings, 'detail.warnings'),
  }
}

export function parseAmzKeywords(raw: unknown): AmzKeywords {
  const r = rec(raw, 'keywords')
  return {
    targetId: str(r.targetId, 'keywords.targetId'),
    date: str(r.date, 'keywords.date'),
    scope: oneOf(r.scope, 'keywords.scope', AMZ_SCOPES),
    topN: int(r.topN, 'keywords.topN'),
    hours: arr(r.hours, 'keywords.hours', parseKeywordHour),
    matrix: arr(r.matrix, 'keywords.matrix', parseKeywordRow),
    // Older servers do not send placements: null keeps "unavailable" distinct from "no placement".
    rankSlots: r.rankSlots === undefined || r.rankSlots === null ? null : arr(r.rankSlots, 'keywords.rankSlots', parseRankSlot),
    selectedHour: r.selectedHour === undefined || r.selectedHour === null ? null : hourOf(r.selectedHour, 'keywords.selectedHour'),
    selectedRun: nullable(r.selectedRun, 'keywords.selectedRun', parseAmzRun),
    results: arr(r.results, 'keywords.results', parseKeywordResult),
    page: int(r.page, 'keywords.page'),
    pageSize: int(r.pageSize, 'keywords.pageSize'),
    total: int(r.total, 'keywords.total'),
    truncated: bool(r.truncated, 'keywords.truncated'),
    warnings: strArr(r.warnings, 'keywords.warnings'),
  }
}

async function bodyOf(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown
  } catch {
    return null
  }
}

function textField(body: unknown, key: 'code' | 'message'): string | null {
  if (body !== null && typeof body === 'object') {
    const value = (body as Record<string, unknown>)[key]
    if (typeof value === 'string' && value.length > 0) return value
  }
  return null
}

async function amzRequest<T>(path: string, query: QueryParams, signal: AbortSignal, validate: (raw: unknown) => T, body?: AmzEnabledWrite | AmzCreateTarget | { expectedRevision: string; target?: AmzCreateTarget }, method: 'GET' | 'PUT' | 'POST' | 'DELETE' = body === undefined ? 'GET' : 'PUT'): Promise<T> {
  let response: Response
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal, credentials: 'same-origin',
    })
  } catch (caught) {
    if (signal.aborted) throw new ApiError('aborted', 'Request aborted')
    throw new ApiError('network', caught instanceof Error ? caught.message : 'Network error')
  }
  if (!response.ok) {
    const body = await bodyOf(response)
    if (signal.aborted) throw new ApiError('aborted', 'Request aborted')
    const message = textField(body, 'message')
    const expired = reportUnauthorized(response.status, body)
    const kind = response.status === 501 || response.status === 503 ? 'unavailable' : 'http'
    throw new ApiError(kind, `HTTP ${response.status}`, response.status, message, expired ? LOGIN_REQUIRED : textField(body, 'code'), message)
  }
  let raw: unknown
  try {
    raw = (await response.json()) as unknown
  } catch {
    if (signal.aborted) throw new ApiError('aborted', 'Request aborted')
    throw new ApiError('invalid', 'Response is not valid JSON', response.status)
  }
  if (signal.aborted) throw new ApiError('aborted', 'Request aborted')
  try {
    return validate(raw)
  } catch (caught) {
    throw new ApiError('invalid', caught instanceof Error ? caught.message : 'Invalid response shape', response.status)
  }
}

const amzGet = <T>(path: string, query: QueryParams, signal: AbortSignal, validate: (raw: unknown) => T): Promise<T> =>
  amzRequest(path, query, signal, validate)

const BASE = '/amazon-monitor'

export const fetchAmzOptions = (_params: null, signal: AbortSignal): Promise<AmzOptions> => amzGet(`${BASE}/options`, {}, signal, parseAmzOptions)

export const fetchAmzRuns = (targetId: string, signal: AbortSignal): Promise<AmzRuns> => amzGet(`${BASE}/runs`, { targetId }, signal, parseAmzRuns)

export const fetchAmzProducts = (query: AmzProductsQuery, signal: AbortSignal): Promise<AmzProducts> =>
  amzGet(`${BASE}/products`, { targetId: query.targetId, runId: query.runId, q: query.q, page: query.page, pageSize: query.pageSize }, signal, parseAmzProducts)

/** One shop + one source date (absent = the server resolves the latest real shop date; an explicit date never falls back). */
export const fetchAmzShopDay = (query: AmzShopDayQuery, signal: AbortSignal): Promise<AmzShopDay> =>
  amzGet(`${BASE}/shop-day`, { targetId: query.targetId, date: query.date, view: query.view, q: query.q, page: query.page, pageSize: query.pageSize }, signal, parseAmzShopDay)

export const fetchAmzProductDetail = (query: AmzProductDetailQuery, signal: AbortSignal): Promise<AmzProductDetail> =>
  amzGet(`${BASE}/product`, { targetId: query.targetId, runId: query.runId, asin: query.asin }, signal, parseAmzProductDetail)

export const fetchAmzKeywords = (query: AmzKeywordsQuery, signal: AbortSignal): Promise<AmzKeywords> =>
  amzGet(
    `${BASE}/keywords`,
    { targetId: query.targetId, date: query.date, scope: query.scope, topN: query.topN, hour: query.hour, page: query.page, pageSize: query.pageSize },
    signal,
    parseAmzKeywords,
  )

export const putAmzAutomation = (body: AmzEnabledWrite, signal: AbortSignal): Promise<AmzAutomationResult> =>
  amzRequest(`${BASE}/automation`, {}, signal, parseAmzAutomationResult, body)

export const putAmzTargetEnabled = (id: string, body: AmzEnabledWrite, signal: AbortSignal): Promise<AmzTarget> =>
  amzRequest(`${BASE}/targets/${encodeURIComponent(id)}/enabled`, {}, signal, parseAmzTarget, body)

export const createAmzTarget = (body: AmzCreateTarget, signal: AbortSignal): Promise<AmzTarget> =>
  amzRequest(`${BASE}/targets`, {}, signal, parseAmzTarget, body, 'POST')

const targetPath = (id: string) => `${BASE}/targets/${encodeURIComponent(id)}`
export const fetchAmzTargetConfig = (id: string, signal: AbortSignal): Promise<AmzTargetConfig> =>
  amzGet(targetPath(id), {}, signal, raw => { const r = rec(raw, 'config'); const target = parseAmzTarget(r.target); if (target.id !== id) throw new ValidationError('config.target.id','requested target'); return { target, targetAsins: nullable(r.targetAsins, 'config.targetAsins', strArr), maxPages: intOrNull(r.maxPages, 'config.maxPages') } })
export const updateAmzTarget = (id: string, expectedRevision: string, target: AmzCreateTarget, signal: AbortSignal) =>
  amzRequest(targetPath(id), {}, signal, parseAmzTarget, { expectedRevision, target }, 'PUT')
export const deleteAmzTarget = (id: string, expectedRevision: string, signal: AbortSignal) =>
  amzRequest(targetPath(id), {}, signal, raw => { const r = rec(raw,'deleted'); if (r.id !== id || r.deleted !== true) throw new ValidationError('deleted','confirmed target'); return id }, { expectedRevision }, 'DELETE')
