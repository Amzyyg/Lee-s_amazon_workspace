// Shared MCP services API adapter (docs/operations-shared-services.md 4).
// - Credentials are global: no request here carries a projectId or siteCode, and any payload with a `secret` field
//   is rejected instead of being held in memory.
// - Runs and usage are central: every row is checked against the filters that were requested, so a late or foreign
//   answer is an 'invalid' error and is never rendered. All reads are local (no provider, no scheduler, no quota).
import { endpoints } from './endpoints'
import { deleteJson, getJson, patchJson, postJson, type QueryParams } from './http'
import {
  MODULE_KEYS,
  PROVIDER_IDS,
  RUN_CHANNELS,
  RUN_STATES,
  UNITS,
  isoDate,
  parseModule,
  parseProvider,
  parseRingCounts,
  parseRun,
  parseSiteRef,
  provider,
  site,
} from './operations'
import { ValidationError, arr, bool, decOrNull, int, oneOf, rec, str, strArr, strOrNull, type Parser } from './validate'
import type { ChargeState, ModuleKey, ProviderId, UsageGranularity } from '../types/operations'
import type {
  ActivityScopeFilters,
  CredentialState,
  MonthlyProviderSummary,
  MonthlyUnitSummary,
  MonthlyUsageSummary,
  RunsPage,
  RunsQuery,
  ServiceConsumer,
  ServiceCredential,
  SharedOptions,
  SharedProject,
  SharedProvider,
  SharedUsageRow,
  UsagePage,
  UsageQuery,
} from '../types/sharedServices'

const CREDENTIAL_STATES: readonly CredentialState[] = ['active', 'invalid', 'disabled']
const CHARGE_STATES: readonly ChargeState[] = ['estimated', 'confirmed', 'unknown', 'notCharged']
const GRANULARITIES: readonly UsageGranularity[] = ['daily', 'weekly']

const moduleKey: Parser<ModuleKey> = (raw, path) => oneOf(raw, path, MODULE_KEYS)

export const parseCredential: Parser<ServiceCredential> = (raw, path) => {
  const r = rec(raw, path)
  if ('secret' in r) throw new ValidationError(`${path}.secret`, 'no secret in a response')
  return {
    credentialId: str(r.credentialId, `${path}.credentialId`),
    providerId: provider(r.providerId, `${path}.providerId`),
    maskedHint: str(r.maskedHint, `${path}.maskedHint`),
    priority: int(r.priority, `${path}.priority`),
    state: oneOf(r.state, `${path}.state`, CREDENTIAL_STATES),
    createdAt: str(r.createdAt, `${path}.createdAt`),
    updatedAt: str(r.updatedAt, `${path}.updatedAt`),
    lastInvalidAt: strOrNull(r.lastInvalidAt, `${path}.lastInvalidAt`),
  }
}

const parseConsumer: Parser<ServiceConsumer> = (raw, path) => {
  const r = rec(raw, path)
  return {
    moduleKey: moduleKey(r.moduleKey, `${path}.moduleKey`),
    label: str(r.label, `${path}.label`),
    providerId: provider(r.providerId, `${path}.providerId`),
    interfaceId: str(r.interfaceId, `${path}.interfaceId`),
  }
}

const parseSharedProvider: Parser<SharedProvider> = (raw, path) => {
  const r = rec(raw, path)
  const base = parseProvider(raw, path)
  const credentials = arr(r.credentials, `${path}.credentials`, parseCredential)
  credentials.forEach((credential, index) => {
    if (credential.providerId !== base.providerId) throw new ValidationError(`${path}.credentials[${index}].providerId`, base.providerId)
  })
  const ring = parseRingCounts(r.ring, `${path}.ring`)
  if (ring.providerId !== base.providerId) throw new ValidationError(`${path}.ring.providerId`, base.providerId)
  return {
    ...base,
    credentials,
    ring,
    consumers: arr(r.consumers, `${path}.consumers`, (value, p) => {
      const x = rec(value, p)
      return { moduleKey: moduleKey(x.moduleKey, `${p}.moduleKey`), label: str(x.label, `${p}.label`), interfaceId: str(x.interfaceId, `${p}.interfaceId`) }
    }),
  }
}

const parseSharedProject: Parser<SharedProject> = (raw, path) => {
  const r = rec(raw, path)
  return {
    projectId: str(r.projectId, `${path}.projectId`),
    name: str(r.name, `${path}.name`),
    active: bool(r.active, `${path}.active`),
    sites: arr(r.sites, `${path}.sites`, (value, p) => {
      const x = rec(value, p)
      return { siteCode: site(x.siteCode, `${p}.siteCode`), label: str(x.label, `${p}.label`), active: bool(x.active, `${p}.active`) }
    }),
  }
}

export function parseSharedOptions(raw: unknown): SharedOptions {
  const r = rec(raw, 'sharedOptions')
  const limits = rec(r.usageLimits, 'sharedOptions.usageLimits')
  return {
    providers: arr(r.providers, 'sharedOptions.providers', parseSharedProvider),
    modules: arr(r.modules, 'sharedOptions.modules', parseModule),
    consumers: arr(r.consumers, 'sharedOptions.consumers', parseConsumer),
    projects: arr(r.projects, 'sharedOptions.projects', parseSharedProject),
    sites: arr(r.sites, 'sharedOptions.sites', parseSiteRef),
    runStates: arr(r.runStates, 'sharedOptions.runStates', (v, p) => oneOf(v, p, RUN_STATES)),
    channels: arr(r.channels, 'sharedOptions.channels', (v, p) => oneOf(v, p, RUN_CHANNELS)),
    usageLimits: {
      dailyMaxDays: int(limits.dailyMaxDays, 'sharedOptions.usageLimits.dailyMaxDays'),
      weeklyMaxWeeks: int(limits.weeklyMaxWeeks, 'sharedOptions.usageLimits.weeklyMaxWeeks'),
    },
    businessTimeZone: str(r.businessTimeZone, 'sharedOptions.businessTimeZone'),
    businessDate: isoDate(r.businessDate, 'sharedOptions.businessDate'),
    asOf: strOrNull(r.asOf, 'sharedOptions.asOf'),
  }
}

/** Throws unless a row matches every requested filter (null filter = any value). */
function matchesFilters(path: string, filters: ActivityScopeFilters, row: Record<'providerId' | 'interfaceId' | 'moduleKey' | 'projectId' | 'siteCode', string | null>): void {
  for (const key of ['providerId', 'interfaceId', 'moduleKey', 'projectId', 'siteCode'] as const) {
    const wanted = filters[key]
    if (wanted !== null && row[key] !== wanted) throw new ValidationError(`${path}.${key}`, String(wanted))
  }
}

export function parseRunsPage(raw: unknown, query: RunsQuery): RunsPage {
  const r = rec(raw, 'runs')
  const runs = arr(r.runs, 'runs.runs', parseRun)
  runs.forEach((run, index) => {
    const path = `runs.runs[${index}]`
    matchesFilters(path, query, run)
    if (query.states.length > 0 && !query.states.includes(run.state)) throw new ValidationError(`${path}.state`, query.states.join(','))
    if (query.channel !== null && run.channel !== query.channel) throw new ValidationError(`${path}.channel`, query.channel)
  })
  const offset = int(r.offset, 'runs.offset')
  if (offset !== query.offset) throw new ValidationError('runs.offset', String(query.offset))
  return { runs, limit: int(r.limit, 'runs.limit'), offset, hasMore: bool(r.hasMore, 'runs.hasMore'), businessDate: isoDate(r.businessDate, 'runs.businessDate') }
}

const parseUsageRow: Parser<SharedUsageRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    periodStart: isoDate(r.periodStart, `${path}.periodStart`),
    periodEnd: isoDate(r.periodEnd, `${path}.periodEnd`),
    projectId: str(r.projectId, `${path}.projectId`),
    siteCode: site(r.siteCode, `${path}.siteCode`),
    projectName: strOrNull(r.projectName, `${path}.projectName`),
    projectActive: bool(r.projectActive, `${path}.projectActive`),
    siteActive: bool(r.siteActive, `${path}.siteActive`),
    moduleKey: moduleKey(r.moduleKey, `${path}.moduleKey`),
    providerId: provider(r.providerId, `${path}.providerId`),
    interfaceId: str(r.interfaceId, `${path}.interfaceId`),
    unit: oneOf(r.unit, `${path}.unit`, UNITS),
    unitLabel: str(r.unitLabel, `${path}.unitLabel`),
    chargeState: oneOf(r.chargeState, `${path}.chargeState`, CHARGE_STATES),
    quantity: decOrNull(r.quantity, `${path}.quantity`),
    attempts: int(r.attempts, `${path}.attempts`),
    sentRequests: int(r.sentRequests, `${path}.sentRequests`),
    failedSends: int(r.failedSends, `${path}.failedSends`),
    notSentAttempts: int(r.notSentAttempts, `${path}.notSentAttempts`),
    notes: r.notes === undefined || r.notes === null ? [] : strArr(r.notes, `${path}.notes`),
  }
}

export function parseUsagePage(raw: unknown, query: UsageQuery): UsagePage {
  const r = rec(raw, 'usage')
  const granularity = oneOf(r.granularity, 'usage.granularity', GRANULARITIES)
  if (granularity !== query.granularity) throw new ValidationError('usage.granularity', query.granularity)
  const rows = arr(r.rows, 'usage.rows', parseUsageRow)
  rows.forEach((row, index) => matchesFilters(`usage.rows[${index}]`, query, row))
  return {
    granularity,
    rows,
    appliedFrom: isoDate(r.appliedFrom, 'usage.appliedFrom'),
    appliedTo: isoDate(r.appliedTo, 'usage.appliedTo'),
    businessDate: isoDate(r.businessDate, 'usage.businessDate'),
  }
}

const parseMonthlyUnit: Parser<MonthlyUnitSummary> = (raw, path) => {
  const r = rec(raw, path)
  return {
    unit: oneOf(r.unit, `${path}.unit`, UNITS),
    unitLabel: str(r.unitLabel, `${path}.unitLabel`),
    confirmedQuantity: decOrNull(r.confirmedQuantity, `${path}.confirmedQuantity`),
    estimatedQuantity: decOrNull(r.estimatedQuantity, `${path}.estimatedQuantity`),
    unknownAttempts: int(r.unknownAttempts, `${path}.unknownAttempts`),
    notChargedAttempts: int(r.notChargedAttempts, `${path}.notChargedAttempts`),
  }
}

const parseMonthlyProvider: Parser<MonthlyProviderSummary> = (raw, path) => {
  const r = rec(raw, path)
  const units = arr(r.units, `${path}.units`, parseMonthlyUnit)
  const seen = new Set<string>()
  units.forEach((unit, index) => {
    if (seen.has(unit.unit)) throw new ValidationError(`${path}.units[${index}].unit`, 'unique unit')
    seen.add(unit.unit)
  })
  return {
    providerId: provider(r.providerId, `${path}.providerId`),
    name: str(r.name, `${path}.name`),
    attempts: int(r.attempts, `${path}.attempts`),
    sentRequests: int(r.sentRequests, `${path}.sentRequests`),
    failedSends: int(r.failedSends, `${path}.failedSends`),
    notSentAttempts: int(r.notSentAttempts, `${path}.notSentAttempts`),
    units,
  }
}

/**
 * B2 monthly summary: plain JSON. Exactly the three providers, each once, in the fixed provider order (a missing or extra
 * card is a contract drift, never silently filled). Quantities stay exact strings or null.
 */
export function parseMonthlyUsageSummary(raw: unknown): MonthlyUsageSummary {
  const r = rec(raw, 'monthlySummary')
  const providers = arr(r.providers, 'monthlySummary.providers', parseMonthlyProvider)
  const ids = providers.map((entry) => entry.providerId)
  if (ids.length !== PROVIDER_IDS.length || PROVIDER_IDS.some((id) => !ids.includes(id)))
    throw new ValidationError('monthlySummary.providers', PROVIDER_IDS.join(','))
  return {
    from: isoDate(r.from, 'monthlySummary.from'),
    to: isoDate(r.to, 'monthlySummary.to'),
    businessDate: isoDate(r.businessDate, 'monthlySummary.businessDate'),
    businessTimeZone: str(r.businessTimeZone, 'monthlySummary.businessTimeZone'),
    asOf: strOrNull(r.asOf, 'monthlySummary.asOf'),
    providers: PROVIDER_IDS.map((id) => providers.find((entry) => entry.providerId === id)!),
  }
}

function filterParams(filters: ActivityScopeFilters): QueryParams {
  const params: QueryParams = {}
  if (filters.providerId) params.providerId = filters.providerId
  if (filters.interfaceId) params.interfaceId = filters.interfaceId
  if (filters.moduleKey) params.moduleKey = filters.moduleKey
  if (filters.projectId) params.projectId = filters.projectId
  if (filters.siteCode) params.siteCode = filters.siteCode
  return params
}

// ---- Reads (local API only) ----

export function fetchSharedOptions(signal: AbortSignal): Promise<SharedOptions> {
  return getJson(endpoints.sharedServices.options, { signal }, parseSharedOptions)
}

export function fetchCentralRuns(query: RunsQuery, signal: AbortSignal): Promise<RunsPage> {
  const params: QueryParams = { ...filterParams(query), limit: query.limit, offset: query.offset }
  if (query.states.length > 0) params.state = query.states.join(',')
  if (query.channel) params.channel = query.channel
  return getJson(endpoints.sharedServices.runs, { signal, query: params }, (raw) => parseRunsPage(raw, query))
}

export function fetchCentralUsage(query: UsageQuery, signal: AbortSignal): Promise<UsagePage> {
  const params: QueryParams = { ...filterParams(query), granularity: query.granularity, from: query.from, to: query.to }
  return getJson(endpoints.sharedServices.usage, { signal, query: params }, (raw) => parseUsagePage(raw, query))
}

/** Current-month provider summary; it takes no filter, so the detail filters can never narrow it. */
export function fetchMonthlyUsageSummary(signal: AbortSignal): Promise<MonthlyUsageSummary> {
  return getJson(endpoints.sharedServices.usageMonthlySummary, { signal }, parseMonthlyUsageSummary)
}

// ---- Global credential writes (explicit user actions only; no project, no site, no provider validation call) ----

/**
 * Write-only key submission to a provider's global ring. The secret exists only in this call's request body; the
 * caller must not keep it in reactive state, storage, the URL or any log. The response carries the masked hint only.
 */
export function addServiceCredential(
  input: { providerId: ProviderId; secret: string; priority: number | null },
  signal: AbortSignal,
): Promise<ServiceCredential> {
  const body: Record<string, unknown> = { providerId: input.providerId, secret: input.secret }
  if (input.priority !== null) body.priority = input.priority
  return postJson(endpoints.sharedServices.credentials, { signal, body }, (raw) => {
    const credential = parseCredential(rec(raw, 'body').credential, 'credential')
    if (credential.providerId !== input.providerId) throw new ValidationError('credential.providerId', input.providerId)
    return credential
  })
}

export function updateServiceCredential(credentialId: string, secret: string, signal: AbortSignal): Promise<ServiceCredential> {
  return patchJson(endpoints.sharedServices.credential(credentialId), { signal, body: { secret } }, (raw) => {
    const credential = parseCredential(rec(raw, 'body').credential, 'credential')
    if (credential.credentialId !== credentialId) throw new ValidationError('credential.credentialId', credentialId)
    return credential
  })
}

export function deleteServiceCredential(credentialId: string, signal: AbortSignal): Promise<boolean> {
  return deleteJson(endpoints.sharedServices.credential(credentialId), { signal }, (raw) => {
    const r = rec(raw, 'body')
    if (r.credentialId !== credentialId) throw new ValidationError('credentialId', credentialId)
    if (r.deleted !== true) throw new ValidationError('deleted', 'true')
    return true
  })
}

/** Soft disable; the credential keeps its identity so run and ledger references stay resolvable. */
export function disableServiceCredential(credentialId: string, signal: AbortSignal): Promise<ServiceCredential> {
  return postJson(`${endpoints.sharedServices.credential(credentialId)}/disable`, { signal, body: {} }, (raw) => {
    const credential = parseCredential(rec(raw, 'body').credential, 'credential')
    if (credential.credentialId !== credentialId) throw new ValidationError('credential.credentialId', credentialId)
    if (credential.state !== 'disabled') throw new ValidationError('credential.state', 'disabled')
    return credential
  })
}
