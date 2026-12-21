// Performance Management API adapter (/api/performance-goals).
// - All monetary amounts and rates stay invariant decimal STRINGS (or null); JSON numbers are rejected as invalid.
// - Strict query builders send ONLY the keys allowed for each endpoint/mode so backend StrictKeys never rejects with 400.
// - Every network function accepts an AbortSignal for clean cancellation on filter/tab/unmount changes.
import { getJson, putJson } from './http'
import { arr, bool, decOrNull, int, intOrNull, oneOf, rec, str, strOrNull, ValidationError, type Rec } from './validate'
import type {
  PgActualState,
  PgAudit,
  PgAuditQuery,
  PgAuditRow,
  PgContext,
  PgCurrency,
  PgListingMatchKind,
  PgListingRow,
  PgMetric,
  PgMonthBreakdown,
  PgOperatorListings,
  PgOperatorListingsQuery,
  PgOperatorRow,
  PgOverview,
  PgOverviewQuery,
  PgPaceState,
  PgPeriod,
  PgPeriodMode,
  PgPrevActual,
  PgQuarter,
  PgQuarterRoster,
  PgQuarterSheet,
  PgQuarterSheetQuery,
  PgRosterName,
  PgSavedRevision,
  PgSheetCell,
  PgSheetRow,
  PgSheetSaveBody,
  PgSheetSaveResponse,
  PgTargetState,
  PgTotals,
} from '../types/performanceGoals'

const BASE = '/performance-goals'

const CURRENCIES: readonly PgCurrency[] = ['CNY']
const PERIOD_MODES: readonly PgPeriodMode[] = ['month', 'quarter', 'year']
const TARGET_STATES: readonly PgTargetState[] = ['unset', 'partial', 'complete', 'conflict']
const ACTUAL_STATES: readonly PgActualState[] = ['notStarted', 'unknown', 'partialCoverage', 'complete']
const PACE_STATES: readonly PgPaceState[] = ['notStarted', 'noTarget', 'completed', 'ahead', 'onTrack', 'behind']
const MATCH_KINDS: readonly PgListingMatchKind[] = ['sku', 'asin', 'unmatched', 'listingOnly']

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const REVISION = /^\d+$/

function need(r: Rec, key: string, path: string): unknown {
  if (!Object.prototype.hasOwnProperty.call(r, key)) throw new ValidationError(`${path}.${key}`, 'present')
  return r[key]
}

function dec(r: Rec, key: string, path: string): string | null {
  const raw = need(r, key, path)
  return raw === null ? null : decRequired(raw, `${path}.${key}`)
}

function decRequired(value: unknown, path: string): string {
  const parsed = decOrNull(value, path)
  if (parsed === null) throw new ValidationError(path, 'decimal string')
  return parsed
}

function isoDate(value: unknown, path: string): string {
  const text = str(value, path)
  if (!ISO_DATE.test(text)) throw new ValidationError(path, 'YYYY-MM-DD')
  return text
}

function isoDateOrNull(r: Rec, key: string, path: string): string | null {
  const raw = need(r, key, path)
  return raw === null ? null : isoDate(raw, `${path}.${key}`)
}

function quarterNum(value: unknown, path: string): PgQuarter {
  const q = int(value, path)
  if (q !== 1 && q !== 2 && q !== 3 && q !== 4) throw new ValidationError(path, 'quarter 1..4')
  return q
}

function quarterOrNull(r: Rec, key: string, path: string): PgQuarter | null {
  const raw = need(r, key, path)
  return raw === null ? null : quarterNum(raw, `${path}.${key}`)
}

function monthNum(value: unknown, path: string): number {
  const m = int(value, path)
  if (m < 1 || m > 12) throw new ValidationError(path, 'month 1..12')
  return m
}

function monthOrNull(r: Rec, key: string, path: string): number | null {
  const raw = need(r, key, path)
  return raw === null ? null : monthNum(raw, `${path}.${key}`)
}

function revisionStr(value: unknown, path: string): string {
  const text = str(value, path)
  if (!REVISION.test(text)) throw new ValidationError(path, 'non-negative integer string')
  return text
}

function nonNegInt(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 0) throw new ValidationError(path, 'non-negative integer')
  return n
}

function rosterRevisionStr(value: unknown, path: string): string {
  const text = str(value, path)
  if (text.trim() === '') throw new ValidationError(path, 'non-empty string')
  return text
}

function parsePgRosterName(raw: unknown, path: string): PgRosterName {
  const r = rec(raw, path)
  const operator = str(need(r, 'operator', path), `${path}.operator`)
  if (operator === '') throw new ValidationError(`${path}.operator`, 'non-empty string')
  return {
    operator,
    listingCount: nonNegInt(need(r, 'listingCount', path), `${path}.listingCount`),
    isNew: bool(need(r, 'isNew', path), `${path}.isNew`),
  }
}

function parsePgQuarterRoster(raw: unknown, path: string): PgQuarterRoster {
  const r = rec(raw, path)
  return {
    year: int(need(r, 'year', path), `${path}.year`),
    quarter: quarterNum(need(r, 'quarter', path), `${path}.quarter`),
    rosterRevision: rosterRevisionStr(need(r, 'rosterRevision', path), `${path}.rosterRevision`),
    active: arr(need(r, 'active', path), `${path}.active`, parsePgRosterName),
    removed: arr(need(r, 'removed', path), `${path}.removed`, parsePgRosterName),
    candidates: arr(need(r, 'candidates', path), `${path}.candidates`, parsePgRosterName),
  }
}

// ---------------------------------------------------------------- context & period
export function parsePgContext(raw: unknown): PgContext {
  const r = rec(raw, '$')
  return {
    currency: oneOf(need(r, 'currency', '$'), '$.currency', CURRENCIES),
    timeZone: str(need(r, 'timeZone', '$'), '$.timeZone'),
    today: isoDate(need(r, 'today', '$'), '$.today'),
    lastElapsedDay: isoDate(need(r, 'lastElapsedDay', '$'), '$.lastElapsedDay'),
    defaultYear: int(need(r, 'defaultYear', '$'), '$.defaultYear'),
    defaultQuarter: quarterNum(need(r, 'defaultQuarter', '$'), '$.defaultQuarter'),
    defaultMonth: monthNum(need(r, 'defaultMonth', '$'), '$.defaultMonth'),
    minYear: int(need(r, 'minYear', '$'), '$.minYear'),
    maxYear: int(need(r, 'maxYear', '$'), '$.maxYear'),
    availableYears: arr(need(r, 'availableYears', '$'), '$.availableYears', int),
  }
}

export function parsePgPeriod(raw: unknown, path = '$.period'): PgPeriod {
  const r = rec(raw, path)
  return {
    mode: oneOf(need(r, 'mode', path), `${path}.mode`, PERIOD_MODES),
    year: int(need(r, 'year', path), `${path}.year`),
    quarter: quarterOrNull(r, 'quarter', path),
    month: monthOrNull(r, 'month', path),
    startDate: isoDate(need(r, 'startDate', path), `${path}.startDate`),
    endDate: isoDate(need(r, 'endDate', path), `${path}.endDate`),
    lastElapsedDay: isoDate(need(r, 'lastElapsedDay', path), `${path}.lastElapsedDay`),
    actualFrom: isoDateOrNull(r, 'actualFrom', path),
    actualTo: isoDateOrNull(r, 'actualTo', path),
    elapsedDays: int(need(r, 'elapsedDays', path), `${path}.elapsedDays`),
    totalDays: int(need(r, 'totalDays', path), `${path}.totalDays`),
    remainingDays: int(need(r, 'remainingDays', path), `${path}.remainingDays`),
    timeProgressRate: decRequired(need(r, 'timeProgressRate', path), `${path}.timeProgressRate`),
  }
}

// ---------------------------------------------------------------- metrics & overview
function parsePgMetric(raw: unknown, path: string): PgMetric {
  const r = rec(raw, path)
  const paceRaw = need(r, 'paceState', path)
  return {
    target: dec(r, 'target', path),
    targetState: oneOf(need(r, 'targetState', path), `${path}.targetState`, TARGET_STATES),
    actual: dec(r, 'actual', path),
    knownActual: dec(r, 'knownActual', path),
    actualState: oneOf(need(r, 'actualState', path), `${path}.actualState`, ACTUAL_STATES),
    completionRate: dec(r, 'completionRate', path),
    paceState: paceRaw === null ? null : oneOf(paceRaw, `${path}.paceState`, PACE_STATES),
    dailyRequired: dec(r, 'dailyRequired', path),
  }
}

function parsePgTotals(raw: unknown, path: string): PgTotals {
  const r = rec(raw, path)
  return {
    sales: parsePgMetric(need(r, 'sales', path), `${path}.sales`),
    profit: parsePgMetric(need(r, 'profit', path), `${path}.profit`),
    netProfitRate: dec(r, 'netProfitRate', path),
    targetProfitRate: dec(r, 'targetProfitRate', path),
    dailyRequiredSales: dec(r, 'dailyRequiredSales', path),
    dailyRequiredProfit: dec(r, 'dailyRequiredProfit', path),
  }
}

function parsePgMonthBreakdown(raw: unknown, path: string): PgMonthBreakdown {
  const r = rec(raw, path)
  return {
    month: monthNum(need(r, 'month', path), `${path}.month`),
    sales: parsePgMetric(need(r, 'sales', path), `${path}.sales`),
    profit: parsePgMetric(need(r, 'profit', path), `${path}.profit`),
  }
}

function parsePgOperatorRow(raw: unknown, path: string): PgOperatorRow {
  const r = rec(raw, path)
  const personRaw = need(r, 'personId', path)
  return {
    operator: str(need(r, 'operator', path), `${path}.operator`),
    displayName: str(need(r, 'displayName', path), `${path}.displayName`),
    personId: personRaw === null ? null : str(personRaw, `${path}.personId`),
    isUnassigned: bool(need(r, 'isUnassigned', path), `${path}.isUnassigned`),
    listingCount: int(need(r, 'listingCount', path), `${path}.listingCount`),
    totals: parsePgTotals(need(r, 'totals', path), `${path}.totals`),
  }
}

export function parsePgOverview(raw: unknown): PgOverview {
  const r = rec(raw, '$')
  return {
    currency: oneOf(need(r, 'currency', '$'), '$.currency', CURRENCIES),
    period: parsePgPeriod(need(r, 'period', '$'), '$.period'),
    team: parsePgTotals(need(r, 'team', '$'), '$.team'),
    listingCount: nonNegInt(need(r, 'listingCount', '$'), '$.listingCount'),
    rosters: arr(need(r, 'rosters', '$'), '$.rosters', parsePgQuarterRoster),
    months: arr(need(r, 'months', '$'), '$.months', parsePgMonthBreakdown),
    operators: arr(need(r, 'operators', '$'), '$.operators', parsePgOperatorRow),
    warnings: arr(need(r, 'warnings', '$'), '$.warnings', str),
  }
}

// ---------------------------------------------------------------- operator listings
function optStr(r: Rec, key: string, path: string): string | null {
  const raw = need(r, key, path)
  return raw === null ? null : str(raw, `${path}.${key}`)
}

function parsePgListingRow(raw: unknown, path: string): PgListingRow {
  const r = rec(raw, path)
  const unitsRaw = need(r, 'units', path)
  return {
    sourceAccount: str(need(r, 'sourceAccount', path), `${path}.sourceAccount`),
    storeName: optStr(r, 'storeName', path),
    site: optStr(r, 'site', path),
    marketId: optStr(r, 'marketId', path),
    listingId: optStr(r, 'listingId', path),
    sku: optStr(r, 'sku', path),
    asin: optStr(r, 'asin', path),
    title: optStr(r, 'title', path),
    salesState: optStr(r, 'salesState', path),
    matchKind: oneOf(need(r, 'matchKind', path), `${path}.matchKind`, MATCH_KINDS),
    units: unitsRaw === null ? null : int(unitsRaw, `${path}.units`),
    sales: dec(r, 'sales', path),
    profit: dec(r, 'profit', path),
    knownSales: dec(r, 'knownSales', path),
    knownProfit: dec(r, 'knownProfit', path),
    netProfitRate: dec(r, 'netProfitRate', path),
  }
}

export function parsePgOperatorListings(raw: unknown): PgOperatorListings {
  const r = rec(raw, '$')
  return {
    currency: oneOf(need(r, 'currency', '$'), '$.currency', CURRENCIES),
    period: parsePgPeriod(need(r, 'period', '$'), '$.period'),
    operator: str(need(r, 'operator', '$'), '$.operator'),
    displayName: str(need(r, 'displayName', '$'), '$.displayName'),
    listingCount: int(need(r, 'listingCount', '$'), '$.listingCount'),
    totals: parsePgTotals(need(r, 'totals', '$'), '$.totals'),
    rows: arr(need(r, 'rows', '$'), '$.rows', parsePgListingRow),
    limit: int(need(r, 'limit', '$'), '$.limit'),
    offset: int(need(r, 'offset', '$'), '$.offset'),
    total: int(need(r, 'total', '$'), '$.total'),
    warnings: arr(need(r, 'warnings', '$'), '$.warnings', str),
  }
}

// ---------------------------------------------------------------- quarter sheet & save
function parsePgSheetCell(raw: unknown, path: string): PgSheetCell {
  const r = rec(raw, path)
  return {
    month: monthNum(need(r, 'month', path), `${path}.month`),
    salesTarget: dec(r, 'salesTarget', path),
    profitTarget: dec(r, 'profitTarget', path),
    conflicted: bool(need(r, 'conflicted', path), `${path}.conflicted`),
  }
}

function parsePgPrevActual(raw: unknown, path: string): PgPrevActual {
  const r = rec(raw, path)
  return {
    year: int(need(r, 'year', path), `${path}.year`),
    quarter: quarterNum(need(r, 'quarter', path), `${path}.quarter`),
    sales: dec(r, 'sales', path),
    profit: dec(r, 'profit', path),
    knownSales: dec(r, 'knownSales', path),
    knownProfit: dec(r, 'knownProfit', path),
    netProfitRate: dec(r, 'netProfitRate', path),
    actualState: oneOf(need(r, 'actualState', path), `${path}.actualState`, ACTUAL_STATES),
  }
}

function parsePgSheetRow(raw: unknown, path: string): PgSheetRow {
  const r = rec(raw, path)
  const personRaw = need(r, 'personId', path)
  return {
    operator: str(need(r, 'operator', path), `${path}.operator`),
    personId: personRaw === null ? null : str(personRaw, `${path}.personId`),
    planRevision: revisionStr(need(r, 'planRevision', path), `${path}.planRevision`),
    listingCount: int(need(r, 'listingCount', path), `${path}.listingCount`),
    prevActual: parsePgPrevActual(need(r, 'prevActual', path), `${path}.prevActual`),
    months: arr(need(r, 'months', path), `${path}.months`, parsePgSheetCell),
  }
}

export function parsePgQuarterSheet(raw: unknown): PgQuarterSheet {
  const r = rec(raw, '$')
  return {
    year: int(need(r, 'year', '$'), '$.year'),
    quarter: quarterNum(need(r, 'quarter', '$'), '$.quarter'),
    prevYear: int(need(r, 'prevYear', '$'), '$.prevYear'),
    prevQuarter: quarterNum(need(r, 'prevQuarter', '$'), '$.prevQuarter'),
    currency: oneOf(need(r, 'currency', '$'), '$.currency', CURRENCIES),
    months: arr(need(r, 'months', '$'), '$.months', monthNum),
    roster: parsePgQuarterRoster(need(r, 'roster', '$'), '$.roster'),
    rows: arr(need(r, 'rows', '$'), '$.rows', parsePgSheetRow),
    availableRows: arr(need(r, 'availableRows', '$'), '$.availableRows', parsePgSheetRow),
    warnings: arr(need(r, 'warnings', '$'), '$.warnings', str),
  }
}

function parsePgSavedRevision(raw: unknown, path: string): PgSavedRevision {
  const r = rec(raw, path)
  return {
    operator: str(need(r, 'operator', path), `${path}.operator`),
    personId: str(need(r, 'personId', path), `${path}.personId`),
    planRevision: revisionStr(need(r, 'planRevision', path), `${path}.planRevision`),
  }
}

export function parsePgSaveResponse(raw: unknown): PgSheetSaveResponse {
  const r = rec(raw, '$')
  return {
    year: int(need(r, 'year', '$'), '$.year'),
    quarter: quarterNum(need(r, 'quarter', '$'), '$.quarter'),
    savedOperators: int(need(r, 'savedOperators', '$'), '$.savedOperators'),
    savedMonths: int(need(r, 'savedMonths', '$'), '$.savedMonths'),
    rosterRevision: rosterRevisionStr(need(r, 'rosterRevision', '$'), '$.rosterRevision'),
    savedRosterChanges: nonNegInt(need(r, 'savedRosterChanges', '$'), '$.savedRosterChanges'),
    revisions: arr(need(r, 'revisions', '$'), '$.revisions', parsePgSavedRevision),
    warnings: arr(need(r, 'warnings', '$'), '$.warnings', str),
  }
}

// ---------------------------------------------------------------- audit
function parseAuditRow(raw: unknown, path: string): PgAuditRow {
  const r = rec(raw, path)
  return {
    auditId: int(need(r, 'auditId', path), `${path}.auditId`),
    occurredAt: str(need(r, 'occurredAt', path), `${path}.occurredAt`),
    actor: str(need(r, 'actor', path), `${path}.actor`),
    action: str(need(r, 'action', path), `${path}.action`),
    year: intOrNull(r.year, `${path}.year`),
    month: intOrNull(r.month, `${path}.month`),
    personId: strOrNull(r.personId, `${path}.personId`),
    personDisplayName: strOrNull(r.personDisplayName, `${path}.personDisplayName`),
    relatedPersonId: strOrNull(r.relatedPersonId, `${path}.relatedPersonId`),
    relatedPersonDisplayName: strOrNull(r.relatedPersonDisplayName, `${path}.relatedPersonDisplayName`),
    revision: intOrNull(r.revision, `${path}.revision`),
    reason: strOrNull(r.reason, `${path}.reason`),
    before: r.before ?? null,
    after: r.after ?? null,
  }
}

export function parseAudit(raw: unknown): PgAudit {
  const r = rec(raw, '$')
  const filters = rec(need(r, 'filters', '$'), '$.filters')
  return {
    rows: arr(need(r, 'rows', '$'), '$.rows', parseAuditRow),
    page: int(need(r, 'page', '$'), '$.page'),
    offset: int(need(r, 'offset', '$'), '$.offset'),
    hasMore: bool(need(r, 'hasMore', '$'), '$.hasMore'),
    filters: {
      year: intOrNull(filters.year, '$.filters.year'),
      personId: strOrNull(filters.personId, '$.filters.personId'),
      action: strOrNull(filters.action, '$.filters.action'),
    },
    actions: r.actions === undefined || r.actions === null ? [] : arr(r.actions, '$.actions', str),
    notes: r.notes === undefined || r.notes === null ? [] : arr(r.notes, '$.notes', str),
  }
}

// ---------------------------------------------------------------- strict query builders & network calls
export function overviewQueryParams(query: PgOverviewQuery): Record<string, string | number> {
  if (query.mode === 'month') return { mode: 'month', year: query.year, month: query.month }
  if (query.mode === 'quarter') return { mode: 'quarter', year: query.year, quarter: query.quarter }
  return { mode: 'year', year: query.year }
}

export function operatorListingsQueryParams(query: PgOperatorListingsQuery): Record<string, string | number> {
  if (query.mode === 'month') {
    return {
      mode: 'month',
      year: query.year,
      month: query.month,
      operator: query.operator,
      limit: query.limit,
      offset: query.offset,
    }
  }
  if (query.mode === 'quarter') {
    return {
      mode: 'quarter',
      year: query.year,
      quarter: query.quarter,
      operator: query.operator,
      limit: query.limit,
      offset: query.offset,
    }
  }
  return {
    mode: 'year',
    year: query.year,
    operator: query.operator,
    limit: query.limit,
    offset: query.offset,
  }
}

export function quarterSheetQueryParams(query: PgQuarterSheetQuery): Record<string, number> {
  return { year: query.year, quarter: query.quarter }
}

export function auditQueryParams(query: PgAuditQuery): Record<string, string | number | undefined> {
  const operator = query.operator ? query.operator.replace(/^ +| +$/g, '') : ''
  return {
    year: query.year ?? undefined,
    operator: operator || undefined,
    personId: query.personId || undefined,
    action: query.action || undefined,
    limit: query.limit,
    offset: query.offset,
  }
}

export const fetchPgContext = (signal: AbortSignal): Promise<PgContext> =>
  getJson(`${BASE}/context`, { signal }, parsePgContext)

export const fetchPgOverview = (query: PgOverviewQuery, signal: AbortSignal): Promise<PgOverview> =>
  getJson(`${BASE}/overview`, { query: overviewQueryParams(query), signal }, parsePgOverview)

export const fetchPgOperatorListings = (query: PgOperatorListingsQuery, signal: AbortSignal): Promise<PgOperatorListings> =>
  getJson(`${BASE}/operator-listings`, { query: operatorListingsQueryParams(query), signal }, parsePgOperatorListings)

export const fetchPgQuarterSheet = (query: PgQuarterSheetQuery, signal: AbortSignal): Promise<PgQuarterSheet> =>
  getJson(`${BASE}/quarter-sheet`, { query: quarterSheetQueryParams(query), signal }, parsePgQuarterSheet)

export const savePgQuarterSheet = (
  year: number,
  quarter: PgQuarter,
  body: PgSheetSaveBody,
  signal: AbortSignal,
): Promise<PgSheetSaveResponse> =>
  putJson(`${BASE}/quarter-sheet/${year}/${quarter}`, { body, signal }, parsePgSaveResponse)

export const fetchPgAudit = (query: PgAuditQuery, signal: AbortSignal): Promise<PgAudit> =>
  getJson(`${BASE}/audit`, { query: auditQueryParams(query), signal }, parseAudit)
