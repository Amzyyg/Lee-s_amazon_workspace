// Operations Dashboard API adapter (docs/operations-dashboard.md section 4).
// Isolation: every scoped response is checked against the project + site that was requested, so a payload that
// belongs to another scope is an 'invalid' error and is never rendered. No mock or fallback data exists.
// Provider keys, run history and consumption are NOT here: they are global/central (api/sharedServices.ts).
import { endpoints } from './endpoints'
import { deleteJson, getJson, patchJson, postJson } from './http'
import {
  ValidationError,
  arr,
  bool,
  decOrNull,
  int,
  nullable,
  oneOf,
  parseMetricValue,
  rec,
  str,
  strArr,
  strOrNull,
  type Parser,
} from './validate'
import type {
  Completeness,
  CredentialRingCounts,
  DispatchBlock,
  KeywordAddResult,
  KeywordRejectReason,
  MarketTrafficQuery,
  MarketTrafficResult,
  MarketTrafficSeries,
  MetricFamily,
  MetricFamilyKey,
  MetricFamilyState,
  ModuleAvailability,
  ModuleInfo,
  ModuleKey,
  OperationsOptions,
  OperationsProject,
  OpsRunState,
  ProviderContractState,
  ProviderId,
  ProviderInfo,
  RunChannel,
  RunRecord,
  ScopeDetail,
  ScopeRef,
  SiteCode,
  SiteRef,
  SourceWeek,
  TrafficKeyword,
  UsageUnit,
  WeekPoint,
} from '../types/operations'

export const SITE_CODES: readonly SiteCode[] = ['UK', 'DE', 'FR', 'IT', 'ES']
export const MODULE_KEYS: readonly ModuleKey[] = ['marketTraffic', 'top100', 'keywordMonitoring', 'competitorMonitoring', 'ownedAsin']
export const PROVIDER_IDS: readonly ProviderId[] = ['xydc', 'sellersprite', 'sorftime-legacy']
export const UNITS: readonly UsageUnit[] = ['credits', 'request', 'callConsumption']
export const RUN_STATES: readonly OpsRunState[] = ['pending', 'processing', 'completed', 'failed', 'stopped']
export const RUN_CHANNELS: readonly RunChannel[] = ['manual', 'schedule']
const MODULE_STATES: readonly ModuleAvailability[] = ['implemented', 'notImplemented', 'blocked']
const FAMILIES: readonly MetricFamilyKey[] = ['abaWeeklySearchVolume', 'googleSearchInterest']
const FAMILY_STATES: readonly MetricFamilyState[] = ['available', 'blocked', 'notConnected']
const CONTRACT_STATES: readonly ProviderContractState[] = ['documented', 'schemaUnconfirmed']
const COMPLETENESS: readonly Completeness[] = ['complete', 'partial', 'unavailable']
const REJECT_REASONS: readonly KeywordRejectReason[] = ['empty', 'tooLong', 'duplicate']

/** Client-side request timeout for the refresh dispatch; a timeout never means the server refused or failed. */
export const RUN_DISPATCH_TIMEOUT_MS = 20_000

export function isoDate(value: unknown, path: string): string {
  const text = str(value, path)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new ValidationError(path, 'yyyy-MM-dd date')
  return text
}

export const site: Parser<SiteCode> = (raw, path) => oneOf(raw, path, SITE_CODES)
export const provider: Parser<ProviderId> = (raw, path) => oneOf(raw, path, PROVIDER_IDS)

/** Throws unless a scoped payload belongs to exactly the requested project + site. */
function sameScope(path: string, expected: ScopeRef, projectId: string, siteCode: SiteCode): void {
  if (projectId !== expected.projectId) throw new ValidationError(`${path}.projectId`, `project ${expected.projectId}`)
  if (siteCode !== expected.siteCode) throw new ValidationError(`${path}.siteCode`, `site ${expected.siteCode}`)
}

export const parseSourceWeek: Parser<SourceWeek> = (raw, path) => {
  const r = rec(raw, path)
  return { periodFrom: isoDate(r.periodFrom, `${path}.periodFrom`), periodTo: isoDate(r.periodTo, `${path}.periodTo`) }
}

const weekList = (raw: unknown, path: string): SourceWeek[] => (raw === undefined ? [] : arr(raw, path, parseSourceWeek))

export const parseSiteRef: Parser<SiteRef> = (raw, path) => {
  const r = rec(raw, path)
  return { siteCode: site(r.siteCode, `${path}.siteCode`), label: str(r.label, `${path}.label`) }
}

export const parseProject: Parser<OperationsProject> = (raw, path) => {
  const r = rec(raw, path)
  return {
    projectId: str(r.projectId, `${path}.projectId`),
    name: str(r.name, `${path}.name`),
    sites: arr(r.sites, `${path}.sites`, parseSiteRef),
    createdAt: str(r.createdAt, `${path}.createdAt`),
    updatedAt: str(r.updatedAt, `${path}.updatedAt`),
  }
}

export const parseModule: Parser<ModuleInfo> = (raw, path) => {
  const r = rec(raw, path)
  return {
    moduleKey: oneOf(r.moduleKey, `${path}.moduleKey`, MODULE_KEYS),
    label: str(r.label, `${path}.label`),
    state: oneOf(r.state, `${path}.state`, MODULE_STATES),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

export const parseProvider: Parser<ProviderInfo> = (raw, path) => {
  const r = rec(raw, path)
  return {
    providerId: provider(r.providerId, `${path}.providerId`),
    name: str(r.name, `${path}.name`),
    interfaceId: str(r.interfaceId, `${path}.interfaceId`),
    unit: oneOf(r.unit, `${path}.unit`, UNITS),
    unitLabel: str(r.unitLabel, `${path}.unitLabel`),
    countingRule: str(r.countingRule, `${path}.countingRule`),
    state: oneOf(r.state, `${path}.state`, CONTRACT_STATES),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

const parseFamily: Parser<MetricFamily> = (raw, path) => {
  const r = rec(raw, path)
  return {
    family: oneOf(r.family, `${path}.family`, FAMILIES),
    state: oneOf(r.state, `${path}.state`, FAMILY_STATES),
    unit: strOrNull(r.unit, `${path}.unit`),
    axisRole: strOrNull(r.axisRole, `${path}.axisRole`),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

export function parseOptions(raw: unknown): OperationsOptions {
  const r = rec(raw, 'options')
  const window = rec(r.weeksWindow, 'options.weeksWindow')
  return {
    projects: arr(r.projects, 'options.projects', parseProject),
    sites: arr(r.sites, 'options.sites', parseSiteRef),
    modules: arr(r.modules, 'options.modules', parseModule),
    providers: arr(r.providers, 'options.providers', parseProvider),
    metricFamilies: arr(r.metricFamilies, 'options.metricFamilies', parseFamily),
    maxActiveKeywords: int(r.maxActiveKeywords, 'options.maxActiveKeywords'),
    weeksWindow: {
      defaultWeeks: int(window.default, 'options.weeksWindow.default'),
      allowed: arr(window.allowed, 'options.weeksWindow.allowed', int),
      max: int(window.max, 'options.weeksWindow.max'),
    },
    businessTimeZone: str(r.businessTimeZone, 'options.businessTimeZone'),
    businessDate: isoDate(r.businessDate, 'options.businessDate'),
    asOf: strOrNull(r.asOf, 'options.asOf'),
  }
}

export const parseKeyword: Parser<TrafficKeyword> = (raw, path) => {
  const r = rec(raw, path)
  return {
    keywordId: str(r.keywordId, `${path}.keywordId`),
    keyword: str(r.keyword, `${path}.keyword`),
    createdAt: str(r.createdAt, `${path}.createdAt`),
    removedAt: strOrNull(r.removedAt, `${path}.removedAt`),
  }
}

export const parseRun: Parser<RunRecord> = (raw, path) => {
  const r = rec(raw, path)
  const window = nullable(r.resolvedWindow, `${path}.resolvedWindow`, (value, p) => {
    const w = rec(value, p)
    return { from: isoDate(w.from, `${p}.from`), to: isoDate(w.to, `${p}.to`) }
  })
  return {
    runId: str(r.runId, `${path}.runId`),
    moduleKey: oneOf(r.moduleKey, `${path}.moduleKey`, MODULE_KEYS),
    projectId: str(r.projectId, `${path}.projectId`),
    siteCode: site(r.siteCode, `${path}.siteCode`),
    projectName: strOrNull(r.projectName, `${path}.projectName`),
    projectActive: bool(r.projectActive, `${path}.projectActive`),
    siteActive: bool(r.siteActive, `${path}.siteActive`),
    channel: oneOf(r.channel, `${path}.channel`, RUN_CHANNELS),
    interfaceId: strOrNull(r.interfaceId, `${path}.interfaceId`),
    providerId: nullable(r.providerId, `${path}.providerId`, provider),
    state: oneOf(r.state, `${path}.state`, RUN_STATES),
    requestedAt: str(r.requestedAt, `${path}.requestedAt`),
    startedAt: strOrNull(r.startedAt, `${path}.startedAt`),
    finishedAt: strOrNull(r.finishedAt, `${path}.finishedAt`),
    progress: decOrNull(r.progress, `${path}.progress`),
    requestedWeeks: int(r.requestedWeeks, `${path}.requestedWeeks`),
    resolvedWindow: window,
    errorCode: strOrNull(r.errorCode, `${path}.errorCode`),
    errorMessage: strOrNull(r.errorMessage, `${path}.errorMessage`),
    notes: r.notes === undefined || r.notes === null ? [] : strArr(r.notes, `${path}.notes`),
    missingWeeks: weekList(r.missingWeeks ?? undefined, `${path}.missingWeeks`),
  }
}

function scopedRun(raw: unknown, path: string, expected: ScopeRef): RunRecord {
  const run = parseRun(raw, path)
  sameScope(path, expected, run.projectId, run.siteCode)
  return run
}

/** Shared ring counts of one provider; any secret-like field is rejected instead of being held in memory. */
export const parseRingCounts: Parser<CredentialRingCounts> = (raw, path) => {
  const r = rec(raw, path)
  if ('secret' in r) throw new ValidationError(`${path}.secret`, 'no secret in a response')
  return {
    providerId: provider(r.providerId, `${path}.providerId`),
    active: int(r.active, `${path}.active`),
    invalid: int(r.invalid, `${path}.invalid`),
    disabled: int(r.disabled, `${path}.disabled`),
    total: int(r.total, `${path}.total`),
  }
}

const parseBlock: Parser<DispatchBlock> = (raw, path) => {
  const r = rec(raw, path)
  return { blockCode: str(r.blockCode, `${path}.blockCode`), unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`) }
}

export function parseScope(raw: unknown, expected: ScopeRef): ScopeDetail {
  const r = rec(rec(raw, 'body').scope, 'scope')
  const projectId = str(r.projectId, 'scope.projectId')
  const siteCode = site(r.siteCode, 'scope.siteCode')
  sameScope('scope', expected, projectId, siteCode)
  const readiness = rec(r.readiness, 'scope.readiness')
  const coverage = r.coverage === undefined || r.coverage === null ? {} : rec(r.coverage, 'scope.coverage')
  return {
    projectId,
    projectName: str(r.projectName, 'scope.projectName'),
    siteCode,
    siteLabel: str(r.siteLabel, 'scope.siteLabel'),
    primaryProviderId: nullable(r.primaryProviderId, 'scope.primaryProviderId', provider),
    provider: nullable(r.provider, 'scope.provider', parseProvider),
    keywords: arr(r.keywords, 'scope.keywords', parseKeyword),
    credentials: nullable(r.credentials, 'scope.credentials', parseRingCounts),
    modules: arr(r.modules, 'scope.modules', parseModule),
    metricFamilies: arr(r.metricFamilies, 'scope.metricFamilies', parseFamily),
    latestAvailableWeek: nullable(r.latestAvailableWeek, 'scope.latestAvailableWeek', parseSourceWeek),
    storedWeeks: coverage.storedWeeks === undefined || coverage.storedWeeks === null ? 0 : int(coverage.storedWeeks, 'scope.coverage.storedWeeks'),
    readiness: {
      activeKeywords: int(readiness.activeKeywords, 'scope.readiness.activeKeywords'),
      activeCredentials: int(readiness.activeCredentials, 'scope.readiness.activeCredentials'),
      providerContractState: nullable(readiness.providerContractState, 'scope.readiness.providerContractState', (v, p) =>
        oneOf(v, p, CONTRACT_STATES),
      ),
      ready: bool(readiness.ready, 'scope.readiness.ready'),
    },
    dispatchBlock: nullable(r.dispatchBlock, 'scope.dispatchBlock', parseBlock),
    openRun: nullable(r.openRun, 'scope.openRun', (v, p) => scopedRun(v, p, expected)),
    lastRun: nullable(r.lastRun, 'scope.lastRun', (v, p) => scopedRun(v, p, expected)),
    dataLayer: oneOf(r.dataLayer, 'scope.dataLayer', ['installed', 'unavailable'] as const),
    unavailableReason: strOrNull(r.unavailableReason, 'scope.unavailableReason'),
    businessDate: isoDate(r.businessDate, 'scope.businessDate'),
    asOf: strOrNull(r.asOf, 'scope.asOf'),
  }
}

const parseWeekPoint: Parser<WeekPoint> = (raw, path) => {
  const r = rec(raw, path)
  const volume = parseMetricValue(r.searchVolume, `${path}.searchVolume`)
  if (volume.state === 'unknown') throw new ValidationError(`${path}.searchVolume.state`, 'present|zero|missing')
  return {
    periodFrom: isoDate(r.periodFrom, `${path}.periodFrom`),
    periodTo: isoDate(r.periodTo, `${path}.periodTo`),
    searchVolume: volume,
    rank: nullable(r.rank, `${path}.rank`, parseMetricValue),
  }
}

const parseSeries: Parser<MarketTrafficSeries> = (raw, path) => {
  const r = rec(raw, path)
  return {
    keywordId: str(r.keywordId, `${path}.keywordId`),
    keywordText: str(r.keywordText, `${path}.keywordText`),
    providerId: provider(r.providerId, `${path}.providerId`),
    points: arr(r.points, `${path}.points`, parseWeekPoint),
    latestAvailableWeek: nullable(r.latestAvailableWeek, `${path}.latestAvailableWeek`, parseSourceWeek),
    missingWeeks: weekList(r.missingWeeks, `${path}.missingWeeks`),
  }
}

/**
 * Market traffic read. The echo (when it names a scope) must match the request, and every series must be one of
 * the requested keywords: a series of another scope or an aggregate series is rejected, never drawn.
 */
export function parseMarketTraffic(raw: unknown, query: MarketTrafficQuery): MarketTrafficResult {
  const r = rec(raw, 'marketTraffic')
  const echo = rec(r.queryEcho, 'marketTraffic.queryEcho')
  if (echo.projectId !== undefined && echo.projectId !== query.projectId) {
    throw new ValidationError('marketTraffic.queryEcho.projectId', `project ${query.projectId}`)
  }
  if (echo.siteCode !== undefined && echo.siteCode !== query.siteCode) {
    throw new ValidationError('marketTraffic.queryEcho.siteCode', `site ${query.siteCode}`)
  }
  const echoWeeks = int(echo.weeks, 'marketTraffic.queryEcho.weeks')
  if (echoWeeks !== query.weeks) throw new ValidationError('marketTraffic.queryEcho.weeks', `${query.weeks}`)
  const requested = new Set(query.keywordIds)
  const series = arr(r.series, 'marketTraffic.series', parseSeries)
  series.forEach((item, index) => {
    if (!requested.has(item.keywordId)) throw new ValidationError(`marketTraffic.series[${index}].keywordId`, 'a requested keyword')
  })
  const coverage = rec(r.coverage, 'marketTraffic.coverage')
  return {
    providerId: nullable(r.providerId, 'marketTraffic.providerId', provider),
    interfaceId: strOrNull(r.interfaceId, 'marketTraffic.interfaceId'),
    metricFamilies: arr(r.metricFamilies, 'marketTraffic.metricFamilies', parseFamily),
    series,
    weeks: weekList(r.weeks, 'marketTraffic.weeks'),
    expectedWeeks: int(coverage.expectedWeeks, 'marketTraffic.coverage.expectedWeeks'),
    coveredWeeks: int(coverage.coveredWeeks, 'marketTraffic.coverage.coveredWeeks'),
    storedWeeks: int(coverage.storedWeeks, 'marketTraffic.coverage.storedWeeks'),
    missingWeeks: weekList(coverage.missingWeeks, 'marketTraffic.coverage.missingWeeks'),
    latestAvailableWeek: nullable(r.latestAvailableWeek, 'marketTraffic.latestAvailableWeek', parseSourceWeek),
    completeness: oneOf(r.completeness, 'marketTraffic.completeness', COMPLETENESS),
    warnings: r.warnings === undefined ? [] : strArr(r.warnings, 'marketTraffic.warnings'),
    unavailableReason: strOrNull(r.unavailableReason, 'marketTraffic.unavailableReason'),
    asOf: strOrNull(r.asOf, 'marketTraffic.asOf'),
  }
}

export function parseKeywordAdd(raw: unknown): KeywordAddResult {
  const r = rec(raw, 'keywords')
  return {
    created: arr(r.created, 'keywords.created', parseKeyword),
    rejected: arr(r.rejected, 'keywords.rejected', (v, p) => {
      const x = rec(v, p)
      return { keyword: str(x.keyword, `${p}.keyword`), reason: oneOf(x.reason, `${p}.reason`, REJECT_REASONS) }
    }),
  }
}

// ---- Reads (local API only; never a provider or Qinglong call) ----

export function fetchOperationsOptions(signal: AbortSignal): Promise<OperationsOptions> {
  return getJson(endpoints.operations.options, { signal }, parseOptions)
}

export function fetchScope(scope: ScopeRef, signal: AbortSignal): Promise<ScopeDetail> {
  return getJson(endpoints.operations.scope(scope.projectId, scope.siteCode), { signal }, (raw) => parseScope(raw, scope))
}

export function queryMarketTraffic(query: MarketTrafficQuery, signal: AbortSignal): Promise<MarketTrafficResult> {
  const body = { projectId: query.projectId, siteCode: query.siteCode, keywordIds: query.keywordIds, weeks: query.weeks }
  return postJson(endpoints.operations.marketTrafficQuery, { signal, body }, (raw) => parseMarketTraffic(raw, query))
}

// ---- Configuration writes (explicit user actions only) ----

export function createProject(input: { name: string; sites: SiteCode[] }, signal: AbortSignal): Promise<OperationsProject> {
  return postJson(endpoints.operations.projects, { signal, body: input }, (raw) => parseProject(rec(raw, 'body').project, 'project'))
}

export function updateProject(
  projectId: string,
  input: { name?: string; sites?: SiteCode[] },
  signal: AbortSignal,
): Promise<OperationsProject> {
  return patchJson(endpoints.operations.project(projectId), { signal, body: input }, (raw) => {
    const project = parseProject(rec(raw, 'body').project, 'project')
    if (project.projectId !== projectId) throw new ValidationError('project.projectId', projectId)
    return project
  })
}

export function deleteProject(projectId: string, signal: AbortSignal): Promise<true> {
  return deleteJson(endpoints.operations.project(projectId), { signal }, (raw) => {
    if (rec(raw, 'body').removed !== true) throw new ValidationError('body.removed', 'true')
    return true as const
  })
}

export function addKeywords(scope: ScopeRef, keywords: string[], signal: AbortSignal): Promise<KeywordAddResult> {
  return postJson(endpoints.operations.keywords(scope.projectId, scope.siteCode), { signal, body: { keywords } }, parseKeywordAdd)
}

export function removeKeyword(keywordId: string, signal: AbortSignal): Promise<TrafficKeyword> {
  return deleteJson(endpoints.operations.keyword(keywordId), { signal }, (raw) => {
    const keyword = parseKeyword(rec(raw, 'body').keyword, 'keyword')
    if (keyword.keywordId !== keywordId) throw new ValidationError('keyword.keywordId', keywordId)
    return keyword
  })
}

export function setPrimaryProvider(scope: ScopeRef, providerId: ProviderId, signal: AbortSignal): Promise<ProviderId> {
  return postJson(endpoints.operations.primaryProvider(scope.projectId, scope.siteCode), { signal, body: { providerId } }, (raw) => {
    const selected = provider(rec(raw, 'body').primaryProviderId, 'primaryProviderId')
    if (selected !== providerId) throw new ValidationError('primaryProviderId', providerId)
    return selected
  })
}

/**
 * Manual refresh for exactly one project + site + module. The body never carries a date, week, keyword, provider,
 * task id or command; a timeout is surfaced as 'timeout' and must be followed by a runs re-read, never a resubmit.
 */
export function startMarketTrafficRun(scope: ScopeRef, signal: AbortSignal): Promise<RunRecord> {
  const body = { projectId: scope.projectId, siteCode: scope.siteCode, moduleKey: 'marketTraffic' as const }
  return postJson(endpoints.operations.runs, { signal, body, timeoutMs: RUN_DISPATCH_TIMEOUT_MS }, (raw) =>
    scopedRun(rec(raw, 'body').run, 'run', scope),
  )
}
