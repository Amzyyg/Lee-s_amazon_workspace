// Route selection model of the Operations Dashboard (DESIGN.md 4 and 13). Pure: no request, no router access.
// The path holds project / site / module; query `w` holds the weeks window. An invalid selection is reported,
// never silently redirected to another project or site.
import type { LocationQuery, RouteLocationRaw, RouteParams } from 'vue-router'
import { MODULE_KEYS, SITE_CODES } from '../../api/operations'
import type { ModuleKey, OperationsProject, ScopeRef, SiteCode } from '../../types/operations'

export const SITE_ORDER = SITE_CODES
export const MODULE_ORDER = MODULE_KEYS
export const WEEK_WINDOWS: readonly number[] = [5, 13, 26, 52]
export const DEFAULT_WEEKS = 5
export const MAX_PLOTTED_SERIES = 8

export type Selection =
  | { kind: 'none' }
  | { kind: 'redirect'; to: RouteLocationRaw }
  | { kind: 'invalid'; reason: 'project'; value: string }
  | { kind: 'invalid'; reason: 'site'; value: string; project: OperationsProject }
  | { kind: 'invalid'; reason: 'module'; value: string; project: OperationsProject }
  | { kind: 'ok'; project: OperationsProject; siteCode: SiteCode; moduleKey: ModuleKey; weeks: number }

function param(value: RouteParams[string] | undefined): string | null {
  if (Array.isArray(value)) return value.length > 0 && value[0] !== '' ? value[0] : null
  return typeof value === 'string' && value !== '' ? value : null
}

function isSite(value: string): value is SiteCode {
  return (SITE_ORDER as readonly string[]).includes(value)
}

function isModule(value: string): value is ModuleKey {
  return (MODULE_ORDER as readonly string[]).includes(value)
}

/** Sites selected for a project, in the fixed vocabulary order UK, DE, FR, IT, ES. */
export function projectSites(project: OperationsProject): SiteCode[] {
  const selected = new Set(project.sites.map((site) => site.siteCode))
  return SITE_ORDER.filter((code) => selected.has(code))
}

export function parseWeeks(raw: LocationQuery[string] | undefined, allowed: readonly number[]): number | null {
  const text = Array.isArray(raw) ? raw[0] : raw
  if (text === undefined || text === null || text === '') return DEFAULT_WEEKS
  if (!/^\d+$/.test(text)) return null
  const value = Number(text)
  return allowed.includes(value) ? value : null
}

export function selectionRoute(projectId: string, siteCode?: SiteCode, moduleKey?: ModuleKey, weeks = DEFAULT_WEEKS): RouteLocationRaw {
  const params: Record<string, string> = { projectId }
  if (siteCode) params.siteCode = siteCode
  if (siteCode && moduleKey) params.moduleKey = moduleKey
  return { name: 'operations', params, query: weeks === DEFAULT_WEEKS ? {} : { w: String(weeks) } }
}

export function resolveSelection(
  params: RouteParams,
  query: LocationQuery,
  projects: readonly OperationsProject[],
  lastSite: Readonly<Record<string, SiteCode>>,
  allowedWeeks: readonly number[] = WEEK_WINDOWS,
): Selection {
  const projectId = param(params.projectId)
  if (projectId === null) {
    const first = projects[0]
    return first ? { kind: 'redirect', to: selectionRoute(first.projectId) } : { kind: 'none' }
  }
  const project = projects.find((item) => item.projectId === projectId)
  if (!project) return { kind: 'invalid', reason: 'project', value: projectId }

  const sites = projectSites(project)
  const siteCode = param(params.siteCode)
  if (siteCode === null) {
    const remembered = lastSite[project.projectId]
    const target = remembered && sites.includes(remembered) ? remembered : sites[0]
    if (!target) return { kind: 'invalid', reason: 'site', value: '', project }
    return { kind: 'redirect', to: selectionRoute(project.projectId, target, 'marketTraffic') }
  }
  if (!isSite(siteCode) || !sites.includes(siteCode)) return { kind: 'invalid', reason: 'site', value: siteCode, project }

  const moduleKey = param(params.moduleKey)
  if (moduleKey === null) return { kind: 'redirect', to: selectionRoute(project.projectId, siteCode, 'marketTraffic') }
  if (!isModule(moduleKey)) return { kind: 'invalid', reason: 'module', value: moduleKey, project }

  const weeks = parseWeeks(query.w, allowedWeeks)
  if (weeks === null) return { kind: 'redirect', to: selectionRoute(project.projectId, siteCode, moduleKey) }
  return { kind: 'ok', project, siteCode, moduleKey, weeks }
}

/** Stable key of one isolation scope; every scoped request and response is tagged with it. */
export function scopeKey(scope: ScopeRef): string {
  return `${scope.projectId}\u001f${scope.siteCode}`
}
