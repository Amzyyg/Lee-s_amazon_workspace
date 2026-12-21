// Operations Overview API (GET /api/operations/overview and /api/operations/overview/monthly).
// Transport, shared session/401, cancellation and typed errors come from http.ts. Responses are validated strictly:
// every contract key must be present, decimals stay exact strings, enums are closed and the filter echo must equal
// the request exactly, so a foreign or mismatched result is rejected instead of being shown.
import { getJson } from './http'
import { ValidationError, arr, bool, decOrNull, oneOf, rec, str, strArr, type Rec } from './validate'
import {
  OPS_ACTUAL_STATES,
  OPS_ASSIGNMENT_STATUSES,
  OPS_CATEGORIES,
  OPS_COMPARISON_STATES,
  OPS_DATA_STATUSES,
  OPS_PERSONNEL_STATUSES,
  OPS_SHOPS,
  OPS_TARGETS_STATUSES,
  type OpsCategoryRow,
  type OpsCoverage,
  type OpsDistributionMetrics,
  type OpsGoalMetrics,
  type OpsMetrics,
  type OpsMonthlyRequest,
  type OpsMonthlyResponse,
  type OpsOperator,
  type OpsOwner,
  type OpsPeriodRequest,
  type OpsPeriodResponse,
  type OpsSiteRow,
  type OpsTrendPoint,
} from '../types/operationsOverview'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const ISO_MONTH = /^\d{4}-\d{2}$/

/** A required key: present in the object (its value may still be null where the contract allows it). */
function need(r: Rec, key: string, path: string): unknown {
  if (!Object.prototype.hasOwnProperty.call(r, key)) throw new ValidationError(`${path}.${key}`, 'present')
  return r[key]
}

function dec(r: Rec, key: string, path: string): string | null {
  return decOrNull(need(r, key, path), `${path}.${key}`)
}

function isoDate(value: unknown, path: string): string {
  const text = str(value, path)
  if (!ISO_DATE.test(text)) throw new ValidationError(path, 'YYYY-MM-DD')
  return text
}

function isoDateOrNull(r: Rec, key: string, path: string): string | null {
  const value = need(r, key, path)
  return value === null ? null : isoDate(value, `${path}.${key}`)
}

function parseMetrics(raw: unknown, path: string): OpsMetrics {
  const r = rec(raw, path)
  return {
    sales: dec(r, 'sales', path),
    netProfit: dec(r, 'netProfit', path),
    netProfitRate: dec(r, 'netProfitRate', path),
    units: dec(r, 'units', path),
    adSpend: dec(r, 'adSpend', path),
    tacos: dec(r, 'tacos', path),
  }
}

function parseDistribution(raw: unknown, path: string): OpsDistributionMetrics {
  const r = rec(raw, path)
  return {
    ...parseMetrics(r, path),
    unitsShare: dec(r, 'unitsShare', path),
    salesShare: dec(r, 'salesShare', path),
    netProfitShare: dec(r, 'netProfitShare', path),
  }
}

function parseGoalMetrics(raw: unknown, path: string): OpsGoalMetrics {
  const r = rec(raw, path)
  return {
    ...parseMetrics(r, path),
    salesTarget: dec(r, 'salesTarget', path),
    netProfitTarget: dec(r, 'netProfitTarget', path),
    salesCompletionRate: dec(r, 'salesCompletionRate', path),
    netProfitCompletionRate: dec(r, 'netProfitCompletionRate', path),
  }
}

function parseCoverage(raw: unknown, path: string): OpsCoverage {
  const r = rec(raw, path)
  return {
    startDate: isoDateOrNull(r, 'startDate', path),
    endDate: isoDateOrNull(r, 'endDate', path),
    missingDates: arr(need(r, 'missingDates', path), `${path}.missingDates`, isoDate),
  }
}

function currency(r: Rec, path: string): 'CNY' {
  return oneOf(need(r, 'currency', path), `${path}.currency`, ['CNY'] as const)
}

function uniqueIds<T extends { id: string }>(rows: T[], path: string): T[] {
  const seen = new Set<string>()
  for (const row of rows) {
    if (seen.has(row.id)) throw new ValidationError(path, `unique id (duplicate ${row.id})`)
    seen.add(row.id)
  }
  return rows
}

const parseTrendPoint = (raw: unknown, path: string): OpsTrendPoint => {
  const r = rec(raw, path)
  return {
    date: isoDate(need(r, 'date', path), `${path}.date`),
    sales: dec(r, 'sales', path),
    netProfit: dec(r, 'netProfit', path),
    netProfitRate: dec(r, 'netProfitRate', path),
  }
}

const parseSite = (raw: unknown, path: string): OpsSiteRow => {
  const r = rec(raw, path)
  return {
    id: str(need(r, 'id', path), `${path}.id`),
    shop: oneOf(need(r, 'shop', path), `${path}.shop`, ['01', '12'] as const),
    siteCode: str(need(r, 'siteCode', path), `${path}.siteCode`),
    siteName: str(need(r, 'siteName', path), `${path}.siteName`),
    metrics: parseDistribution(need(r, 'metrics', path), `${path}.metrics`),
  }
}

const parseCategory = (raw: unknown, path: string): OpsCategoryRow => {
  const r = rec(raw, path)
  return {
    id: str(need(r, 'id', path), `${path}.id`),
    group: oneOf(need(r, 'group', path), `${path}.group`, ['hose', 'tools'] as const),
    label: str(need(r, 'label', path), `${path}.label`),
    metrics: parseDistribution(need(r, 'metrics', path), `${path}.metrics`),
  }
}

const parseOwner = (raw: unknown, path: string): OpsOwner => {
  const r = rec(raw, path)
  return {
    name: str(need(r, 'name', path), `${path}.name`),
    sales: dec(r, 'sales', path),
  }
}

const parseOperator = (raw: unknown, path: string): OpsOperator => {
  const r = rec(raw, path)
  const known = rec(need(r, 'knownActuals', path), `${path}.knownActuals`)
  return {
    id: str(need(r, 'id', path), `${path}.id`),
    name: str(need(r, 'name', path), `${path}.name`),
    assignmentStatus: oneOf(need(r, 'assignmentStatus', path), `${path}.assignmentStatus`, OPS_ASSIGNMENT_STATUSES),
    hasMonthlyTarget: bool(need(r, 'hasMonthlyTarget', path), `${path}.hasMonthlyTarget`),
    targetScopeMatches: bool(need(r, 'targetScopeMatches', path), `${path}.targetScopeMatches`),
    actualState: oneOf(need(r, 'actualState', path), `${path}.actualState`, OPS_ACTUAL_STATES),
    knownActuals: { sales: dec(known, 'sales', `${path}.knownActuals`), netProfit: dec(known, 'netProfit', `${path}.knownActuals`) },
    metrics: parseGoalMetrics(need(r, 'metrics', path), `${path}.metrics`),
  }
}

function sameFilter(path: string, key: string, actual: unknown, expected: string): void {
  if (actual !== expected) throw new ValidationError(`${path}.${key}`, `${expected} (request echo)`)
}

/** Strict parser of the period response; `expected` is the exact request, which the filter echo must mirror. */
export function parseOperationsPeriod(raw: unknown, expected: OpsPeriodRequest): OpsPeriodResponse {
  const r = rec(raw, '$')
  const f = rec(need(r, 'filters', '$'), '$.filters')
  const filters: OpsPeriodRequest = {
    startDate: isoDate(need(f, 'startDate', '$.filters'), '$.filters.startDate'),
    endDate: isoDate(need(f, 'endDate', '$.filters'), '$.filters.endDate'),
    category: oneOf(need(f, 'category', '$.filters'), '$.filters.category', OPS_CATEGORIES),
    shop: oneOf(need(f, 'shop', '$.filters'), '$.filters.shop', OPS_SHOPS),
    owner: str(need(f, 'owner', '$.filters'), '$.filters.owner'),
  }
  for (const key of ['startDate', 'endDate', 'category', 'shop', 'owner'] as const) sameFilter('$.filters', key, filters[key], expected[key])
  return {
    filters,
    currency: currency(r, '$'),
    dataStatus: oneOf(need(r, 'dataStatus', '$'), '$.dataStatus', OPS_DATA_STATUSES),
    summary: parseMetrics(need(r, 'summary', '$'), '$.summary'),
    trend: arr(need(r, 'trend', '$'), '$.trend', parseTrendPoint),
    sites: uniqueIds(arr(need(r, 'sites', '$'), '$.sites', parseSite), '$.sites'),
    categories: uniqueIds(arr(need(r, 'categories', '$'), '$.categories', parseCategory), '$.categories'),
    owners: arr(need(r, 'owners', '$'), '$.owners', parseOwner),
    coverage: parseCoverage(need(r, 'coverage', '$'), '$.coverage'),
    warnings: strArr(need(r, 'warnings', '$'), '$.warnings'),
  }
}

/** Strict parser of the monthly response; `expected` is the exact request, which the filter echo must mirror. */
export function parseOperationsMonthly(raw: unknown, expected: OpsMonthlyRequest): OpsMonthlyResponse {
  const r = rec(raw, '$')
  const f = rec(need(r, 'filters', '$'), '$.filters')
  const month = str(need(f, 'month', '$.filters'), '$.filters.month')
  if (!ISO_MONTH.test(month)) throw new ValidationError('$.filters.month', 'YYYY-MM')
  const filters: OpsMonthlyRequest = {
    month,
    category: oneOf(need(f, 'category', '$.filters'), '$.filters.category', OPS_CATEGORIES),
    shop: oneOf(need(f, 'shop', '$.filters'), '$.filters.shop', OPS_SHOPS),
  }
  for (const key of ['month', 'category', 'shop'] as const) sameFilter('$.filters', key, filters[key], expected[key])
  const rangeRaw = need(r, 'actualRange', '$')
  let actualRange: OpsMonthlyResponse['actualRange'] = null
  if (rangeRaw !== null) {
    const range = rec(rangeRaw, '$.actualRange')
    actualRange = {
      startDate: isoDate(need(range, 'startDate', '$.actualRange'), '$.actualRange.startDate'),
      endDate: isoDate(need(range, 'endDate', '$.actualRange'), '$.actualRange.endDate'),
    }
  }
  const comparisonState = oneOf(need(r, 'comparisonState', '$'), '$.comparisonState', OPS_COMPARISON_STATES)
  // A month without an elapsed actual range cannot be a complete or to-date comparison.
  if (actualRange === null && comparisonState !== 'notStarted') throw new ValidationError('$.comparisonState', 'notStarted when actualRange is null')
  return {
    filters,
    currency: currency(r, '$'),
    actualRange,
    comparisonState,
    dataStatus: oneOf(need(r, 'dataStatus', '$'), '$.dataStatus', OPS_DATA_STATUSES),
    overall: parseGoalMetrics(need(r, 'overall', '$'), '$.overall'),
    operators: uniqueIds(arr(need(r, 'operators', '$'), '$.operators', parseOperator), '$.operators'),
    targetsStatus: oneOf(need(r, 'targetsStatus', '$'), '$.targetsStatus', OPS_TARGETS_STATUSES),
    personnelStatus: oneOf(need(r, 'personnelStatus', '$'), '$.personnelStatus', OPS_PERSONNEL_STATUSES),
    coverage: parseCoverage(need(r, 'coverage', '$'), '$.coverage'),
    warnings: strArr(need(r, 'warnings', '$'), '$.warnings'),
  }
}

export function fetchOperationsPeriod(params: OpsPeriodRequest, signal: AbortSignal): Promise<OpsPeriodResponse> {
  const request: OpsPeriodRequest = { startDate: params.startDate, endDate: params.endDate, category: params.category, shop: params.shop, owner: params.owner }
  const query: Record<string, string> = { startDate: request.startDate, endDate: request.endDate, category: request.category, shop: request.shop }
  if (request.owner !== '') query.owner = request.owner
  return getJson('/operations/overview', { query, signal }, (raw) => parseOperationsPeriod(raw, request))
}

export function fetchOperationsMonthly(params: OpsMonthlyRequest, signal: AbortSignal): Promise<OpsMonthlyResponse> {
  const request: OpsMonthlyRequest = { month: params.month, category: params.category, shop: params.shop }
  return getJson('/operations/overview/monthly', { query: { ...request }, signal }, (raw) => parseOperationsMonthly(raw, request))
}
