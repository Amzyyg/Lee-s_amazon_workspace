// Pure query-state transitions for the promotion calendar workspace (no Vue, no I/O; covered by tests).
// Every transition returns the SAME state object when nothing changes, so the view's watcher issues
// exactly one GET per real change and none for a no-op.
import { DEFAULT_PROMOTION_STATUSES, PROMOTION_STATUSES, type PromotionEvent, type PromotionQuery, type PromotionStatus } from '../../../api/promotionCalendar'

/** Backend status group that already means SUPPRESSED + ACTIVE_WITH_SUPPRESSIONS (never draft/unknown). */
export const ANOMALY_STATUSES = 'attention'
export const PAGE_SIZES = [25, 50, 100] as const
export const MIN_MONTH = '1900-01'
export const MAX_MONTH = '9998-12'

export interface WorkspaceState {
  applied: PromotionQuery
  /** Normal applied statuses to restore when anomaly mode is turned off; null = anomaly mode off. */
  restoreStatuses: string | null
}
export interface FilterDrafts {
  statuses: readonly PromotionStatus[]
  shop: { sourceAccount: string; marketId: string } | null
  asin: string
}
export type PendingField = 'shop' | 'asin' | 'statuses'

export function initialState(): WorkspaceState {
  return { applied: { month: '', kind: 'all', statuses: DEFAULT_PROMOTION_STATUSES.join(','), sourceAccount: '', marketId: '', asin: '', page: 1, pageSize: 25 }, restoreStatuses: null }
}
export const isAnomaly = (state: WorkspaceState): boolean => state.restoreStatuses !== null
/** The statuses a normal (non-anomaly) query uses: what anomaly OFF restores. */
export const normalStatuses = (state: WorkspaceState): string => state.restoreStatuses ?? state.applied.statuses

export function isValidMonth(month: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return false
  return month >= MIN_MONTH && month <= MAX_MONTH
}
/** Stable, de-duplicated status list in contract order; unknown tokens are dropped. */
export function statusList(statuses: string | readonly string[]): PromotionStatus[] {
  const set = new Set(typeof statuses === 'string' ? statuses.split(',').map(s => s.trim()) : statuses)
  return PROMOTION_STATUSES.filter(s => set.has(s))
}
const sameQuery = (a: PromotionQuery, b: PromotionQuery): boolean =>
  (Object.keys(a) as Array<keyof PromotionQuery>).every(k => a[k] === b[k])
function next(state: WorkspaceState, patch: Partial<PromotionQuery>, restoreStatuses = state.restoreStatuses): WorkspaceState {
  const applied = { ...state.applied, ...patch }
  const keep = sameQuery(applied, state.applied)
  if (keep && restoreStatuses === state.restoreStatuses) return state
  return { applied: keep ? state.applied : applied, restoreStatuses }
}

/** ON: query statuses=attention, page 1, every other applied field kept. OFF: restore the normal applied statuses.
 *  Unapplied drafts are never read here, so they are neither applied nor discarded. */
export function setAnomaly(state: WorkspaceState, on: boolean): WorkspaceState {
  if (on === isAnomaly(state)) return state
  return on
    ? next(state, { statuses: ANOMALY_STATUSES, page: 1 }, state.applied.statuses)
    : next(state, { statuses: state.restoreStatuses!, page: 1 }, null)
}

/** Applies shop/ASIN (and statuses in normal mode). In anomaly mode the status draft stays a pending draft. */
export function applyFilters(state: WorkspaceState, drafts: FilterDrafts): WorkspaceState | { error: 'statusRequired' } {
  const anomaly = isAnomaly(state)
  if (!anomaly && drafts.statuses.length === 0) return { error: 'statusRequired' }
  return next(state, {
    sourceAccount: drafts.shop?.sourceAccount ?? '', marketId: drafts.shop?.marketId ?? '', asin: drafts.asin.trim(), page: 1,
    ...(anomaly ? {} : { statuses: statusList(drafts.statuses).join(',') }),
  })
}
/** Clears shop/ASIN and restores default statuses; anomaly mode (if on) stays on and its restore target becomes the default. */
export function clearFilters(state: WorkspaceState): WorkspaceState {
  const defaults = DEFAULT_PROMOTION_STATUSES.join(',')
  return isAnomaly(state)
    ? next(state, { sourceAccount: '', marketId: '', asin: '', page: 1 }, defaults)
    : next(state, { sourceAccount: '', marketId: '', asin: '', statuses: defaults, page: 1 })
}
/** '' = rolling 30 days from yesterday; otherwise a full calendar month. Invalid months return null (no request). */
export function setPeriod(state: WorkspaceState, month: string): WorkspaceState | null {
  if (month !== '' && !isValidMonth(month)) return null
  return next(state, { month, page: 1 })
}
export const setKind = (state: WorkspaceState, kind: PromotionQuery['kind']): WorkspaceState => next(state, { kind, page: 1 })
export const setPage = (state: WorkspaceState, page: number): WorkspaceState => next(state, { page })
export function setPageSize(state: WorkspaceState, pageSize: number): WorkspaceState {
  return (PAGE_SIZES as readonly number[]).includes(pageSize) ? next(state, { pageSize, page: 1 }) : state
}

/** Draft fields that differ from what the current (or, in anomaly mode, the restorable normal) query uses. */
export function pendingFields(state: WorkspaceState, drafts: FilterDrafts): PendingField[] {
  const a = state.applied, out: PendingField[] = []
  if ((drafts.shop?.sourceAccount ?? '') !== a.sourceAccount || (drafts.shop?.marketId ?? '') !== a.marketId) out.push('shop')
  if (drafts.asin.trim() !== a.asin) out.push('asin')
  if (statusList(drafts.statuses).join(',') !== statusList(normalStatuses(state)).join(',')) out.push('statuses')
  return out
}
/** Selection is held by source-row key; a refreshed response re-resolves it, a vanished row clears it. */
export function resolveSelection(key: string | null, events: readonly PromotionEvent[]): PromotionEvent | null {
  return key === null ? null : events.find(e => e.key === key) ?? null
}
/** Calendar-day span, inclusive, from the event's normalized source days (null when undated). */
export function spanDays(event: PromotionEvent): number | null {
  if (event.dateIssue !== null || event.startDay === null || event.endDay === null) return null
  return (Date.parse(`${event.endDay}T00:00:00Z`) - Date.parse(`${event.startDay}T00:00:00Z`)) / 86400000 + 1
}
