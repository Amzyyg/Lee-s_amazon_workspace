// View-local types of the Operations Dashboard components.
import type { RouteLocationRaw } from 'vue-router'
import type { NoticeKind } from '../../components/state/notice'
import type { ProviderId, SourceWeek } from '../../types/operations'
import type { PeriodCell } from './operationsChart'

/** One banner of the scope notice slot (DESIGN.md 5; SHARED_SERVICES_DESIGN.md 5). */
export interface ScopeNotice {
  id: string
  kind: NoticeKind
  title: string
  detail?: string | null
  items?: string[]
  /** Optional link into a central area (for example all runs of this scope). */
  link?: { label: string; to: RouteLocationRaw }
}

/** Section of the scope setup drawer. Keys are not a section: they are global (服务密钥). */
export type SetupSection = 'keywords' | 'provider'

/** Route of the global key page, optionally focused on one provider card. */
export function credentialsRoute(providerId: ProviderId | null): RouteLocationRaw {
  return providerId ? { name: 'mcp-credentials', query: { provider: providerId } } : { name: 'mcp-credentials' }
}

/** One keyword row of the Market Traffic series list. */
export interface SeriesRow {
  keywordId: string
  keyword: string
  color: string | null
  checked: boolean
  latest: { week: SourceWeek; cell: PeriodCell } | null
  covered: number
}

/** One keyword row of the weekly values table (cells aligned with the period axis). */
export interface WeekTableRow {
  keywordId: string
  keyword: string
  cells: PeriodCell[]
}
