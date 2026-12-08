// Daily Operating Review adapter. Read-only GETs of backend/Modules/DailyReviewContracts.cs:
//   /daily-review/options | screening | asin | advertising (level campaign | target | searchTerm)
// No mock or fallback data, no polling, no write, no model/provider call. Decimals stay strings, ratios numbers. A reply is
// only accepted when its queryEcho is the request that was sent (exact sourceAccount + marketId, ASIN, level and every
// requested parent id) and when its windows prove the baseline excludes the analysis day (D7 = date-7..date-1,
// D14 = date-14..date-1). The client never evaluates a rule: node states, branch states and planning come from the server.
import type { DiagnosticsOptions } from '../types/businessDiagnostics'
import type { DisplayCurrency } from '../types/currency'
import {
  DR_COMPARISONS,
  DR_LANES,
  DR_LOSS_STATES,
  DR_NODE_STATES,
  DR_PROFIT_STATES,
  DR_ROUTES,
  DR_SALES_STATES,
  DR_SCREEN_MAX,
  type DrAction,
  type DrAdQuery,
  type DrAsinQuery,
  type DrColumn,
  type DrDrill,
  type DrEntity,
  type DrLoss,
  type DrNode,
  type DrPlanning,
  type DrQueryEcho,
  type DrResponse,
  type DrRoute,
  type DrScopeQuery,
  type DrSummary,
  type DrTable,
  type DrTableRow,
  type DrValue,
  type DrWindows,
} from '../types/dailyReview'
import { addDays, isIsoDate } from '../utils/dates'
import { normalizeAsin, parseDiagnosticsOptions, parseShop, parseStock, parseWindow, parseWindowMetrics } from './businessDiagnostics'
import { enforceConversion, parseConversion } from './conversion'
import { getJson, type QueryParams } from './http'
import { arr, bool, decOrNull, int, intOrNull, oneOf, rec, str, strArr, strOrNull, ValidationError, type Parser, type Rec } from './validate'

const BASE = '/daily-review'

// ---------------------------------------------------------------- primitives

function requireKeys(r: Rec, keys: readonly string[], path: string): void {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(r, key)) throw new ValidationError(`${path}.${key}`, 'present (all contract keys are required)')
  }
}

function isoDate(value: unknown, path: string): string {
  const text = str(value, path)
  if (!isIsoDate(text)) throw new ValidationError(path, 'ISO date YYYY-MM-DD')
  return text
}

function ratioOrNull(value: unknown, path: string): number | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ValidationError(path, 'finite number or null')
  return value
}

/** Trimmed id text; '' and null are the same absent value. */
export function idText(value: string | null | undefined): string | null {
  const text = value?.trim() ?? ''
  return text === '' ? null : text
}

function mismatch(path: string, expected: unknown, received: unknown): never {
  throw new ValidationError(path, `${String(expected)} (request identity) but received ${String(received)}`)
}

/** Optional C# record members (`= null` defaults) may be omitted by a null-ignoring serializer: absent = null. */
function optional(r: Rec, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(r, key) ? r[key] : null
}

// ---------------------------------------------------------------- blocks

const ECHO_KEYS = [
  'route', 'sourceAccount', 'marketId', 'shop', 'asin', 'endDate', 'businessDate', 'displayCurrency', 'level', 'adType',
  'campaignId', 'adGroupId', 'targetFamily', 'targetId', 'page', 'pageSize',
] as const

const parseEcho: Parser<DrQueryEcho> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ECHO_KEYS, path)
  return {
    route: oneOf(r.route, `${path}.route`, DR_ROUTES),
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`),
    marketId: str(r.marketId, `${path}.marketId`),
    shop: parseShop(r.shop, `${path}.shop`),
    asin: strOrNull(r.asin, `${path}.asin`),
    endDate: isoDate(r.endDate, `${path}.endDate`),
    businessDate: isoDate(r.businessDate, `${path}.businessDate`),
    displayCurrency: str(r.displayCurrency, `${path}.displayCurrency`),
    level: strOrNull(r.level, `${path}.level`),
    adType: strOrNull(r.adType, `${path}.adType`),
    campaignId: strOrNull(r.campaignId, `${path}.campaignId`),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    targetFamily: strOrNull(r.targetFamily, `${path}.targetFamily`),
    targetId: strOrNull(r.targetId, `${path}.targetId`),
    page: intOrNull(r.page, `${path}.page`),
    pageSize: intOrNull(r.pageSize, `${path}.pageSize`),
  }
}

/**
 * Windows of the analysis day `date`: yesterday = date..date, D7 = date-7..date-1, D14 = date-14..date-1, and an
 * explicit `baselineIncludesAnalysisDay: false`. Anything else would compare a day with itself and is rejected.
 */
export function parseDrWindows(raw: unknown, path: string, date: string): DrWindows {
  const r = rec(raw, path)
  requireKeys(r, ['yesterday', 'd7', 'd14', 'baselineIncludesAnalysisDay'], path)
  const yesterday = parseWindow(r.yesterday, `${path}.yesterday`)
  const d7 = parseWindow(r.d7, `${path}.d7`)
  const d14 = parseWindow(r.d14, `${path}.d14`)
  if (bool(r.baselineIncludesAnalysisDay, `${path}.baselineIncludesAnalysisDay`)) {
    throw new ValidationError(`${path}.baselineIncludesAnalysisDay`, 'false (the baseline excludes the analysis day)')
  }
  if (yesterday.start !== date || yesterday.end !== date) mismatch(`${path}.yesterday`, `${date}..${date}`, `${yesterday.start}..${yesterday.end}`)
  const before = addDays(date, -1)
  const d7Start = addDays(date, -7)
  const d14Start = addDays(date, -14)
  if (d7.start !== d7Start || d7.end !== before) mismatch(`${path}.d7`, `${d7Start}..${before}`, `${d7.start}..${d7.end}`)
  if (d14.start !== d14Start || d14.end !== before) mismatch(`${path}.d14`, `${d14Start}..${before}`, `${d14.start}..${d14.end}`)
  return { yesterday, d7, d14, baselineIncludesAnalysisDay: false }
}

const parseValue: Parser<DrValue> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['key', 'label', 'value', 'unit'], path)
  return { key: str(r.key, `${path}.key`), label: str(r.label, `${path}.label`), value: strOrNull(r.value, `${path}.value`), unit: str(r.unit, `${path}.unit`) }
}

const parseAction: Parser<DrAction> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['key', 'label'], path)
  const key = str(r.key, `${path}.key`)
  if (key.trim() === '') throw new ValidationError(`${path}.key`, 'non-empty action key')
  return { key, label: str(r.label, `${path}.label`) }
}

const parseNode: Parser<DrNode> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['id', 'lane', 'title', 'state', 'detail', 'parents', 'operands', 'tableIds'], path)
  const id = str(r.id, `${path}.id`)
  if (id.trim() === '') throw new ValidationError(`${path}.id`, 'non-empty node id')
  const action = optional(r, 'action')
  return {
    id,
    lane: oneOf(r.lane, `${path}.lane`, DR_LANES),
    title: str(r.title, `${path}.title`),
    state: oneOf(r.state, `${path}.state`, DR_NODE_STATES),
    detail: str(r.detail, `${path}.detail`),
    parents: strArr(r.parents, `${path}.parents`),
    operands: arr(r.operands, `${path}.operands`, parseValue),
    tableIds: strArr(r.tableIds, `${path}.tableIds`),
    action: action === null ? null : parseAction(action, `${path}.action`),
  }
}

const parseColumn: Parser<DrColumn> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['key', 'label'], path)
  const unit = optional(r, 'unit')
  return { key: str(r.key, `${path}.key`), label: str(r.label, `${path}.label`), unit: unit === null ? 'text' : str(unit, `${path}.unit`) }
}

const parseDrill: Parser<DrDrill> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['level', 'adType', 'campaignId'], path)
  return {
    level: str(r.level, `${path}.level`),
    adType: str(r.adType, `${path}.adType`),
    campaignId: str(r.campaignId, `${path}.campaignId`),
    adGroupId: strOrNull(optional(r, 'adGroupId'), `${path}.adGroupId`),
    targetFamily: strOrNull(optional(r, 'targetFamily'), `${path}.targetFamily`),
    targetId: strOrNull(optional(r, 'targetId'), `${path}.targetId`),
  }
}

const parseEntity: Parser<DrEntity> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['adType', 'campaignId', 'adGroupId', 'targetFamily', 'targetId', 'searchTerm', 'matchType', 'currency', 'association'], path)
  return {
    adType: str(r.adType, `${path}.adType`),
    campaignId: str(r.campaignId, `${path}.campaignId`),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    targetFamily: strOrNull(r.targetFamily, `${path}.targetFamily`),
    targetId: strOrNull(r.targetId, `${path}.targetId`),
    searchTerm: strOrNull(r.searchTerm, `${path}.searchTerm`),
    matchType: strOrNull(r.matchType, `${path}.matchType`),
    currency: strOrNull(r.currency, `${path}.currency`),
    association: str(r.association, `${path}.association`),
  }
}

const parseRow: Parser<DrTableRow> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['key', 'label', 'values', 'state'], path)
  const valuesRaw = rec(r.values, `${path}.values`)
  const values: Record<string, string | null> = {}
  for (const [key, value] of Object.entries(valuesRaw)) values[key] = strOrNull(value, `${path}.values.${key}`)
  const identity = optional(r, 'identity')
  const drill = optional(r, 'drill')
  return {
    key: str(r.key, `${path}.key`),
    label: str(r.label, `${path}.label`),
    values,
    state: str(r.state, `${path}.state`),
    note: strOrNull(optional(r, 'note'), `${path}.note`),
    identity: identity === null ? null : parseEntity(identity, `${path}.identity`),
    drill: drill === null ? null : parseDrill(drill, `${path}.drill`),
  }
}

const parseTable: Parser<DrTable> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['id', 'title', 'grain', 'columns', 'rows', 'note'], path)
  const columns = arr(r.columns, `${path}.columns`, parseColumn)
  const seen = new Set<string>()
  columns.forEach((column, index) => {
    if (seen.has(column.key)) throw new ValidationError(`${path}.columns[${index}].key`, 'unique column key')
    seen.add(column.key)
  })
  return {
    id: str(r.id, `${path}.id`),
    title: str(r.title, `${path}.title`),
    grain: str(r.grain, `${path}.grain`),
    columns,
    rows: arr(r.rows, `${path}.rows`, parseRow),
    note: str(r.note, `${path}.note`),
  }
}

const parsePlanning: Parser<DrPlanning> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['observedAdShare', 'observedOrganicOrders7', 'targetAdOrders', 'requiredClicks', 'requiredImpressions', 'clickGap', 'impressionGap', 'state', 'definition', 'reasonCodes'], path)
  return {
    observedAdShare: ratioOrNull(r.observedAdShare, `${path}.observedAdShare`),
    observedOrganicOrders7: decOrNull(r.observedOrganicOrders7, `${path}.observedOrganicOrders7`),
    targetAdOrders: decOrNull(r.targetAdOrders, `${path}.targetAdOrders`),
    requiredClicks: decOrNull(r.requiredClicks, `${path}.requiredClicks`),
    requiredImpressions: decOrNull(r.requiredImpressions, `${path}.requiredImpressions`),
    clickGap: decOrNull(r.clickGap, `${path}.clickGap`),
    impressionGap: decOrNull(r.impressionGap, `${path}.impressionGap`),
    state: str(r.state, `${path}.state`),
    definition: str(r.definition, `${path}.definition`),
    reasonCodes: strArr(r.reasonCodes, `${path}.reasonCodes`),
  }
}

const SUMMARY_KEYS = [
  'asin', 'title', 'imageUrl', 'currency', 'yesterday', 'd7', 'd14', 'dailyUnits7', 'realizedPrice', 'baselinePrice',
  'salesState', 'profitState', 'cvrComparison', 'priceComparison', 'planning',
] as const

function parseSummary(raw: unknown, path: string, windows: DrWindows): DrSummary {
  const r = rec(raw, path)
  requireKeys(r, SUMMARY_KEYS, path)
  const asin = str(r.asin, `${path}.asin`)
  if (asin.trim() === '') throw new ValidationError(`${path}.asin`, 'non-empty ASIN')
  const yesterday = parseWindowMetrics(r.yesterday, `${path}.yesterday`)
  const d7 = parseWindowMetrics(r.d7, `${path}.d7`)
  const d14 = parseWindowMetrics(r.d14, `${path}.d14`)
  // The per-ASIN metric windows must be exactly the response windows (same day, same baseline, never overlapping).
  const same = (a: { start: string; end: string }, b: { start: string; end: string }): boolean => a.start === b.start && a.end === b.end
  if (!same(yesterday.window, windows.yesterday)) mismatch(`${path}.yesterday.window`, `${windows.yesterday.start}..${windows.yesterday.end}`, `${yesterday.window.start}..${yesterday.window.end}`)
  if (!same(d7.window, windows.d7)) mismatch(`${path}.d7.window`, `${windows.d7.start}..${windows.d7.end}`, `${d7.window.start}..${d7.window.end}`)
  if (!same(d14.window, windows.d14)) mismatch(`${path}.d14.window`, `${windows.d14.start}..${windows.d14.end}`, `${d14.window.start}..${d14.window.end}`)
  return {
    asin,
    title: strOrNull(r.title, `${path}.title`),
    imageUrl: strOrNull(r.imageUrl, `${path}.imageUrl`),
    currency: strOrNull(r.currency, `${path}.currency`),
    yesterday,
    d7,
    d14,
    dailyUnits7: decOrNull(r.dailyUnits7, `${path}.dailyUnits7`),
    realizedPrice: decOrNull(r.realizedPrice, `${path}.realizedPrice`),
    baselinePrice: decOrNull(r.baselinePrice, `${path}.baselinePrice`),
    salesState: oneOf(r.salesState, `${path}.salesState`, DR_SALES_STATES),
    profitState: oneOf(r.profitState, `${path}.profitState`, DR_PROFIT_STATES),
    cvrComparison: oneOf(r.cvrComparison, `${path}.cvrComparison`, DR_COMPARISONS),
    priceComparison: oneOf(r.priceComparison, `${path}.priceComparison`, DR_COMPARISONS),
    planning: parsePlanning(r.planning, `${path}.planning`),
  }
}

const parseLoss: Parser<DrLoss> = (raw, path) => {
  const r = rec(raw, path)
  requireKeys(r, ['state', 'netProfit', 'refundAmount', 'adSpend', 'afterRefund', 'afterAdvertising', 'refundShare', 'advertisingShare', 'definition'], path)
  return {
    state: oneOf(r.state, `${path}.state`, DR_LOSS_STATES),
    netProfit: decOrNull(r.netProfit, `${path}.netProfit`),
    refundAmount: decOrNull(r.refundAmount, `${path}.refundAmount`),
    adSpend: decOrNull(r.adSpend, `${path}.adSpend`),
    afterRefund: decOrNull(r.afterRefund, `${path}.afterRefund`),
    afterAdvertising: decOrNull(r.afterAdvertising, `${path}.afterAdvertising`),
    refundShare: ratioOrNull(r.refundShare, `${path}.refundShare`),
    advertisingShare: ratioOrNull(r.advertisingShare, `${path}.advertisingShare`),
    definition: str(r.definition, `${path}.definition`),
  }
}

type Expected = DrScopeQuery | DrAsinQuery | DrAdQuery

const sameId = (a: string | null | undefined, b: string | null | undefined): boolean => idText(a) === idText(b)

/** Echo checks: exact shop, day, currency, ASIN and (advertising) level plus every requested parent id. */
function checkEcho(echo: DrQueryEcho, route: DrRoute, expected: Expected | undefined): void {
  if (echo.route !== route) mismatch('$.queryEcho.route', route, echo.route)
  if (echo.endDate >= echo.businessDate) throw new ValidationError('$.queryEcho.endDate', 'a day before businessDate')
  if (echo.shop.sourceAccount !== echo.sourceAccount || echo.shop.marketId !== echo.marketId) {
    mismatch('$.queryEcho.shop', `${echo.sourceAccount}/${echo.marketId}`, `${echo.shop.sourceAccount}/${echo.shop.marketId}`)
  }
  if (route === 'screening' && echo.asin !== null) throw new ValidationError('$.queryEcho.asin', 'null on the screening route')
  if (route !== 'screening' && (echo.asin === null || echo.asin.trim() === '')) throw new ValidationError('$.queryEcho.asin', 'the requested ASIN')
  if (expected === undefined) return
  if (echo.sourceAccount !== expected.sourceAccount) mismatch('$.queryEcho.sourceAccount', expected.sourceAccount, echo.sourceAccount)
  if (echo.marketId !== expected.marketId) mismatch('$.queryEcho.marketId', expected.marketId, echo.marketId)
  if (expected.endDate !== null && echo.endDate !== expected.endDate) mismatch('$.queryEcho.endDate', expected.endDate, echo.endDate)
  if (echo.displayCurrency !== expected.displayCurrency) mismatch('$.queryEcho.displayCurrency', expected.displayCurrency, echo.displayCurrency)
  if ('asin' in expected && normalizeAsin(echo.asin ?? '') !== normalizeAsin(expected.asin)) mismatch('$.queryEcho.asin', normalizeAsin(expected.asin), echo.asin)
  if ('level' in expected) {
    if (echo.level !== expected.level) mismatch('$.queryEcho.level', expected.level, echo.level)
    if (expected.level === 'target' || expected.level === 'searchTerm') {
      if (!sameId(echo.adType, expected.adType)) mismatch('$.queryEcho.adType', expected.adType, echo.adType)
      if (!sameId(echo.campaignId, expected.campaignId)) mismatch('$.queryEcho.campaignId', expected.campaignId, echo.campaignId)
    }
    if (expected.level === 'searchTerm') {
      if (!sameId(echo.adGroupId, expected.adGroupId)) mismatch('$.queryEcho.adGroupId', expected.adGroupId, echo.adGroupId)
      if (!sameId(echo.targetFamily, expected.targetFamily)) mismatch('$.queryEcho.targetFamily', expected.targetFamily, echo.targetFamily)
      if (!sameId(echo.targetId, expected.targetId)) mismatch('$.queryEcho.targetId', expected.targetId, echo.targetId)
    }
  }
}

/** One DrResponse of `route`; with `expected`, it must be the reply to exactly that request. */
export function parseDrResponse(raw: unknown, route: DrRoute, expected?: Expected): DrResponse {
  const r = rec(raw, '$')
  requireKeys(r, ['queryEcho', 'windows', 'generatedAt', 'rows', 'totalRows', 'truncated', 'summary', 'nodes', 'tables', 'stock', 'loss', 'conversion', 'warnings'], '$')
  const queryEcho = parseEcho(r.queryEcho, '$.queryEcho')
  checkEcho(queryEcho, route, expected)
  const windows = parseDrWindows(r.windows, '$.windows', queryEcho.endDate)
  const rows = arr(r.rows, '$.rows', (value, path) => parseSummary(value, path, windows))
  const totalRows = int(r.totalRows, '$.totalRows')
  const truncated = bool(r.truncated, '$.truncated')
  if (route === 'screening') {
    if (rows.length > DR_SCREEN_MAX) throw new ValidationError('$.rows', `at most ${DR_SCREEN_MAX} rows`)
    if (totalRows < rows.length) throw new ValidationError('$.totalRows', `at least rows.length (${rows.length})`)
    if (!truncated && totalRows !== rows.length) throw new ValidationError('$.truncated', `true when totalRows (${totalRows}) exceeds rows.length (${rows.length})`)
    if (truncated && totalRows === rows.length) throw new ValidationError('$.truncated', 'false when every cohort row was returned')
    const asins = new Set<string>()
    rows.forEach((row, index) => {
      const key = normalizeAsin(row.asin)
      if (asins.has(key)) throw new ValidationError(`$.rows[${index}].asin`, 'unique ASIN')
      asins.add(key)
    })
  } else if (rows.length !== 0) {
    throw new ValidationError('$.rows', 'empty outside the screening route')
  }
  const summary = r.summary === null ? null : parseSummary(r.summary, '$.summary', windows)
  if (route === 'asin' && summary === null) throw new ValidationError('$.summary', 'the requested ASIN summary')
  if (summary !== null && route !== 'screening' && normalizeAsin(summary.asin) !== normalizeAsin(queryEcho.asin ?? '')) {
    mismatch('$.summary.asin', queryEcho.asin, summary.asin)
  }
  const nodes = arr(r.nodes, '$.nodes', parseNode)
  const nodeIds = new Set<string>()
  nodes.forEach((node, index) => {
    if (nodeIds.has(node.id)) throw new ValidationError(`$.nodes[${index}].id`, 'unique node id')
    nodeIds.add(node.id)
  })
  const tables = arr(r.tables, '$.tables', parseTable)
  const tableIds = new Set<string>()
  tables.forEach((table, index) => {
    if (tableIds.has(table.id)) throw new ValidationError(`$.tables[${index}].id`, 'unique table id')
    tableIds.add(table.id)
  })
  const conversion = parseConversion(r.conversion, '$.conversion')
  enforceConversion(conversion, (expected?.displayCurrency ?? queryEcho.displayCurrency) as DisplayCurrency, [])
  return {
    queryEcho,
    windows,
    generatedAt: str(r.generatedAt, '$.generatedAt'),
    rows,
    totalRows,
    truncated,
    summary,
    nodes,
    tables,
    stock: r.stock === null ? null : parseStock(r.stock, '$.stock'),
    loss: r.loss === null ? null : parseLoss(r.loss, '$.loss'),
    conversion,
    warnings: strArr(r.warnings, '$.warnings'),
  }
}

// ---------------------------------------------------------------- requests

function scopeParams(q: DrScopeQuery): QueryParams {
  return { sourceAccount: q.sourceAccount, marketId: q.marketId, endDate: q.endDate, displayCurrency: q.displayCurrency }
}

export function drAdParams(q: DrAdQuery): QueryParams {
  const deep = q.level === 'target' || q.level === 'searchTerm'
  const deeper = q.level === 'searchTerm'
  return {
    ...scopeParams(q),
    asin: normalizeAsin(q.asin),
    level: q.level,
    adType: deep ? q.adType : null,
    campaignId: deep ? q.campaignId : null,
    adGroupId: deeper ? q.adGroupId : null,
    targetFamily: deeper ? q.targetFamily : null,
    targetId: deeper ? q.targetId : null,
  }
}

/** Campaign-level query of the selected ASIN. Shop/day/currency always come from the module's own scope. */
export function campaignQuery(scope: DrAsinQuery): DrAdQuery {
  return {
    sourceAccount: scope.sourceAccount, marketId: scope.marketId, endDate: scope.endDate, displayCurrency: scope.displayCurrency,
    asin: normalizeAsin(scope.asin), level: 'campaign', adType: null, campaignId: null, adGroupId: null, targetFamily: null, targetId: null,
  }
}

/**
 * Next-level query from a RETURNED row drill. The exact source account, market, day, currency and ASIN come from this
 * module's scope (never from an old ad address); every id comes from the drill as returned. A drill that lacks a stable
 * id for its level yields null: no drill is invented.
 */
export function drillQuery(scope: DrAsinQuery, drill: DrDrill | null): DrAdQuery | null {
  if (drill === null) return null
  const level = drill.level
  if (level !== 'target' && level !== 'searchTerm') return null
  const adType = idText(drill.adType)
  const campaignId = idText(drill.campaignId)
  if (adType === null || campaignId === null) return null
  const base: DrAdQuery = {
    sourceAccount: scope.sourceAccount, marketId: scope.marketId, endDate: scope.endDate, displayCurrency: scope.displayCurrency,
    asin: normalizeAsin(scope.asin), level, adType, campaignId, adGroupId: null, targetFamily: null, targetId: null,
  }
  if (level === 'target') return base
  const adGroupId = idText(drill.adGroupId)
  const targetFamily = idText(drill.targetFamily)
  const targetId = idText(drill.targetId)
  if (adGroupId === null || targetFamily === null || targetId === null) return null
  return { ...base, adGroupId, targetFamily, targetId }
}

/** Stable key of one advertising request identity (used for bundles, URL state and stale checks). */
export function adQueryKey(q: DrAdQuery): string {
  return JSON.stringify([q.level, q.adType, q.campaignId, q.adGroupId, q.targetFamily, q.targetId])
}

export function fetchDrOptions(_params: null, signal: AbortSignal): Promise<DiagnosticsOptions> {
  return getJson(`${BASE}/options`, { signal }, parseDiagnosticsOptions)
}

export function fetchDrScreening(query: DrScopeQuery, signal: AbortSignal): Promise<DrResponse> {
  return getJson(`${BASE}/screening`, { signal, query: scopeParams(query) }, (raw) => parseDrResponse(raw, 'screening', query))
}

export function fetchDrAsin(query: DrAsinQuery, signal: AbortSignal): Promise<DrResponse> {
  return getJson(`${BASE}/asin`, { signal, query: { ...scopeParams(query), asin: normalizeAsin(query.asin) } }, (raw) => parseDrResponse(raw, 'asin', query))
}

export function fetchDrAdvertising(query: DrAdQuery, signal: AbortSignal): Promise<DrResponse> {
  return getJson(`${BASE}/advertising`, { signal, query: drAdParams(query) }, (raw) => parseDrResponse(raw, 'advertising', query))
}
