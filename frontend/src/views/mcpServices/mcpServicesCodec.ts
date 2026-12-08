// URL ⇄ filter model of the central 运行与用量 area (SHARED_SERVICES_DESIGN.md 2/4.2). Pure: no request, no router.
// An unknown value is reported in `invalid` and ignored; it is never silently replaced by another value.
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import { RUN_CHANNELS, RUN_STATES, SITE_CODES } from '../../api/operations'
import type { ModuleKey, OpsRunState, ProviderId, RunChannel, SiteCode, UsageGranularity } from '../../types/operations'
import type { ActivityScopeFilters, RunsQuery, SharedOptions, UsageQuery } from '../../types/sharedServices'
import { usageRange } from '../operations/operationsFormat'

export type ActivityTab = 'runs' | 'usage'
export const ACTIVITY_TABS: readonly ActivityTab[] = ['runs', 'usage']
/** `open` = pending or processing (one request with a comma list). */
export type RunStateFilter = 'open' | OpsRunState

export interface ActivityFilters extends ActivityScopeFilters {
  state: RunStateFilter | null
  channel: RunChannel | null
  granularity: UsageGranularity
  /** null = the default range of the granularity, computed from the server business date. */
  from: string | null
  to: string | null
}

export const RUNS_PAGE = 50
export const RUNS_MAX = 200

export const EMPTY_FILTERS: ActivityFilters = {
  providerId: null,
  interfaceId: null,
  moduleKey: null,
  projectId: null,
  siteCode: null,
  state: null,
  channel: null,
  granularity: 'daily',
  from: null,
  to: null,
}

function one(value: LocationQuery[string] | undefined): string | null {
  const text = Array.isArray(value) ? value[0] : value
  return typeof text === 'string' && text !== '' ? text : null
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function parseActivityTab(raw: unknown): ActivityTab | null {
  const text = Array.isArray(raw) ? raw[0] : raw
  return text === 'runs' || text === 'usage' ? text : null
}

/** Interfaces known to the server catalogue (provider interfaces and implemented consumers). */
export function knownInterfaces(options: SharedOptions, providerId: ProviderId | null): string[] {
  const ids: string[] = []
  const add = (id: string): void => {
    if (!ids.includes(id)) ids.push(id)
  }
  for (const provider of options.providers) {
    if (providerId !== null && provider.providerId !== providerId) continue
    add(provider.interfaceId)
    provider.consumers.forEach((consumer) => add(consumer.interfaceId))
  }
  return ids
}

/** Modules that really call an MCP service (implemented consumers only; never a placeholder module). */
export function consumerModules(options: SharedOptions): Array<{ moduleKey: ModuleKey; label: string }> {
  const list: Array<{ moduleKey: ModuleKey; label: string }> = []
  for (const consumer of options.consumers) {
    if (!list.some((item) => item.moduleKey === consumer.moduleKey)) list.push({ moduleKey: consumer.moduleKey, label: consumer.label })
  }
  return list
}

export function parseActivityQuery(query: LocationQuery, options: SharedOptions): { filters: ActivityFilters; invalid: string[] } {
  const filters: ActivityFilters = { ...EMPTY_FILTERS }
  const invalid: string[] = []
  const take = <T extends string>(key: string, allowed: readonly string[], assign: (value: T) => void): void => {
    const value = one(query[key])
    if (value === null) return
    if (allowed.includes(value)) assign(value as T)
    else invalid.push(`${key}=${value}`)
  }

  take<ProviderId>('providerId', options.providers.map((item) => item.providerId), (value) => (filters.providerId = value))
  take<string>('interfaceId', knownInterfaces(options, filters.providerId), (value) => (filters.interfaceId = value))
  take<ModuleKey>('moduleKey', consumerModules(options).map((item) => item.moduleKey), (value) => (filters.moduleKey = value))
  take<string>('projectId', options.projects.map((item) => item.projectId), (value) => (filters.projectId = value))
  const project = options.projects.find((item) => item.projectId === filters.projectId)
  const siteChoices = project ? project.sites.map((item) => item.siteCode) : SITE_CODES
  take<SiteCode>('siteCode', siteChoices, (value) => (filters.siteCode = value))
  take<RunStateFilter>('state', ['open', ...RUN_STATES], (value) => (filters.state = value))
  take<RunChannel>('channel', RUN_CHANNELS, (value) => (filters.channel = value))
  take<UsageGranularity>('g', ['daily', 'weekly'], (value) => (filters.granularity = value))

  const from = one(query.from)
  const to = one(query.to)
  if (from !== null || to !== null) {
    if (from !== null && to !== null && ISO_DATE.test(from) && ISO_DATE.test(to) && from <= to && withinLimits(filters.granularity, from, to, options)) {
      filters.from = from
      filters.to = to
    } else {
      invalid.push(`from=${from ?? ''}&to=${to ?? ''}`)
    }
  }
  return { filters, invalid }
}

/** Mirrors the server limits: daily ≤ dailyMaxDays days, weekly ≤ weeklyMaxWeeks weeks (inclusive range). */
export function withinLimits(granularity: UsageGranularity, from: string, to: string, options: SharedOptions): boolean {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
  if (!Number.isFinite(days) || days < 0) return false
  return granularity === 'daily' ? days < options.usageLimits.dailyMaxDays : days < options.usageLimits.weeklyMaxWeeks * 7
}

/** URL query of the filters; defaults are omitted. */
export function activityQuery(filters: ActivityFilters): LocationQueryRaw {
  const query: LocationQueryRaw = {}
  if (filters.providerId) query.providerId = filters.providerId
  if (filters.interfaceId) query.interfaceId = filters.interfaceId
  if (filters.moduleKey) query.moduleKey = filters.moduleKey
  if (filters.projectId) query.projectId = filters.projectId
  if (filters.siteCode) query.siteCode = filters.siteCode
  if (filters.state) query.state = filters.state
  if (filters.channel) query.channel = filters.channel
  if (filters.granularity !== 'daily') query.g = filters.granularity
  if (filters.from && filters.to) {
    query.from = filters.from
    query.to = filters.to
  }
  return query
}

function scopeFilters(filters: ActivityFilters): ActivityScopeFilters {
  return {
    providerId: filters.providerId,
    interfaceId: filters.interfaceId,
    moduleKey: filters.moduleKey,
    projectId: filters.projectId,
    siteCode: filters.siteCode,
  }
}

export function runsQuery(filters: ActivityFilters, limit: number): RunsQuery {
  const states: OpsRunState[] = filters.state === null ? [] : filters.state === 'open' ? ['pending', 'processing'] : [filters.state]
  return { ...scopeFilters(filters), states, channel: filters.channel, limit: Math.min(RUNS_MAX, Math.max(1, limit)), offset: 0 }
}

/** Default daily = last 14 business days; weekly = from the Monday 7 weeks before (8 weeks) to the business date. */
export function usageQuery(filters: ActivityFilters, businessDate: string): UsageQuery {
  const range = filters.from && filters.to ? { from: filters.from, to: filters.to } : usageRange(filters.granularity, businessDate)
  return { ...scopeFilters(filters), granularity: filters.granularity, from: range.from, to: range.to }
}

/** Number of non-default filters (shown on the collapsed xs filter toggle). */
export function activeFilterCount(tab: ActivityTab, filters: ActivityFilters): number {
  const shared = [filters.providerId, filters.interfaceId, filters.moduleKey, filters.projectId, filters.siteCode].filter((v) => v !== null).length
  if (tab === 'runs') return shared + [filters.state, filters.channel].filter((v) => v !== null).length
  return shared + (filters.granularity !== 'daily' ? 1 : 0) + (filters.from ? 1 : 0)
}

/** Stable key of one request; held data is shown only while it equals the current key (no late foreign answer). */
export function signatureOf(value: RunsQuery | UsageQuery): string {
  return JSON.stringify(value)
}
