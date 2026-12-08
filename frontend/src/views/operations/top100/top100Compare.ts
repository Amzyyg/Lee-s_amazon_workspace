// Rank comparisons use stored small-category ranks and complete, same-scope previous-day snapshots.
// The table keeps per-child changes; the Top10 lists use one best real rank per parent ASIN (or the child ASIN when
// parent identity is unavailable). An unknown rank never becomes a mover, and 101 is arithmetic-only for outside/absent.
import { t } from '../../../i18n'
import type { Top100Product, Top100Snapshot, Top100SnapshotDetail, Top100SnapshotPage } from '../../../types/operations'
import { DASH, dayBefore, formatCount, sortByMinorRank } from './top100Format'

/** Rank used for arithmetic when a product is outside the Top100 or absent from that day's list. Never displayed. */
export const OUTSIDE_RANK = 101

/** Top100 rank of a row: 1..100 stays, a larger rank means outside (101), null/invalid means unknown (null). */
export function comparisonRank(rank: number | null): number | null {
  if (rank === null || !Number.isInteger(rank) || rank < 1) return null
  return rank <= 100 ? rank : OUTSIDE_RANK
}

// ---------------------------------------------------------------- movement of one row

export type RankMovement =
  | { kind: 'up'; delta: number; prior: number; current: number }
  | { kind: 'down'; delta: number; prior: number; current: number }
  | { kind: 'same'; prior: number; current: number }
  | { kind: 'new'; current: number }
  | { kind: 'unknown'; reason: 'todayRank' | 'priorRank' | 'outsideToday' }

/** First row per ASIN in table order; a missing ASIN is not an identity and is skipped. Input must be in table order. */
export function rowsByAsin(sorted: readonly Top100Product[]): Map<string, Top100Product> {
  const map = new Map<string, Top100Product>()
  for (const product of sorted) {
    const asin = product.asin
    if (asin === null || asin === '' || map.has(asin)) continue
    map.set(asin, product)
  }
  return map
}

/**
 * Movement of ONE row against the previous day's rows of the same scope+category+source (matched by its own ASIN).
 * Absent yesterday and outside yesterday both mean "not in yesterday's list": 新增 when today is 1..100, unknown when
 * today is outside the list too. Only the mover lists turn outside into the arithmetic place 101.
 */
export function rankMovementOf(product: Top100Product, priorByAsin: ReadonlyMap<string, Top100Product>): RankMovement {
  const current = comparisonRank(product.minorCategoryRank)
  if (current === null) return { kind: 'unknown', reason: 'todayRank' }
  const prior = product.asin === null ? undefined : priorByAsin.get(product.asin)
  if (prior === undefined) return current === OUTSIDE_RANK ? { kind: 'unknown', reason: 'outsideToday' } : { kind: 'new', current }
  const priorRank = comparisonRank(prior.minorCategoryRank)
  if (priorRank === null) return { kind: 'unknown', reason: 'priorRank' }
  // Yesterday's row was outside the Top100 list, so today's real rank is an entry of that list, not a rise inside it.
  if (priorRank === OUTSIDE_RANK && current !== OUTSIDE_RANK) return { kind: 'new', current }
  const delta = priorRank - current
  if (delta > 0) return { kind: 'up', delta, prior: priorRank, current }
  if (delta < 0) return { kind: 'down', delta: -delta, prior: priorRank, current }
  return { kind: 'same', prior: priorRank, current }
}

/** Movement per ASIN of the shown rows; both snapshots are compared as stored, never truncated to 100 physical rows. */
export function rankMovementIndex(today: readonly Top100Product[], prior: readonly Top100Product[]): ReadonlyMap<string, RankMovement> {
  const priorByAsin = rowsByAsin(sortByMinorRank(prior))
  const index = new Map<string, RankMovement>()
  for (const product of sortByMinorRank(today)) {
    const asin = product.asin
    if (asin === null || asin === '' || index.has(asin)) continue
    index.set(asin, rankMovementOf(product, priorByAsin))
  }
  return index
}

// ---------------------------------------------------------------- mover lists

export const MOVER_LIMIT = 10

export interface RankMover {
  asin: string
  prior: number | null
  current: number | null
  delta: number
  direction: 'up' | 'down'
  imageUrl: string | null
  brand: string | null
}

/** One ranked entry per proven parent. Multiple children never take multiple Top10 places. */
function familyRanks(products: readonly Top100Product[]): Map<string, Top100Product> {
  const families = new Map<string, Top100Product>()
  for (const product of sortByMinorRank(products)) {
    const key = product.parentAsin && /^[A-Z0-9]{10}$/.test(product.parentAsin) ? product.parentAsin : product.asin
    if (!key) continue
    const held = families.get(key)
    if (!held || (comparisonRank(held.minorCategoryRank) === null && comparisonRank(product.minorCategoryRank) !== null)) families.set(key, product)
  }
  return families
}

/** Rises/drops of parent identities, sorted by magnitude before applying the Top10 limit. */
export function rankMovers(today: readonly Top100Product[], prior: readonly Top100Product[]): { rises: RankMover[]; falls: RankMover[] } {
  const todayByFamily = familyRanks(today)
  const priorByFamily = familyRanks(prior)
  const risers: RankMover[] = []
  const fallers: RankMover[] = []
  for (const asin of new Set([...priorByFamily.keys(), ...todayByFamily.keys()])) {
    const todayRow = todayByFamily.get(asin)
    const priorRow = priorByFamily.get(asin)
    const current = todayRow ? comparisonRank(todayRow.minorCategoryRank) : OUTSIDE_RANK
    const priorRank = priorRow ? comparisonRank(priorRow.minorCategoryRank) : OUTSIDE_RANK
    if (current === null || priorRank === null) continue
    const delta = priorRank - current
    if (delta === 0) continue
    const mover: RankMover = { asin, prior: priorRank, current, delta, direction: delta > 0 ? 'up' : 'down', imageUrl: moverImageUrl(todayRow, priorRow), brand: todayRow?.brand?.trim() || priorRow?.brand?.trim() || null }
    if (delta > 0) risers.push(mover)
    else fallers.push(mover)
  }
  const order = (rise: boolean) => (a: RankMover, b: RankMover): number =>
    (rise ? b.delta - a.delta : a.delta - b.delta) ||
    (a.current ?? OUTSIDE_RANK) - (b.current ?? OUTSIDE_RANK) ||
    (a.prior ?? OUTSIDE_RANK) - (b.prior ?? OUTSIDE_RANK) ||
    (a.asin < b.asin ? -1 : a.asin > b.asin ? 1 : 0)
  return { rises: risers.sort(order(true)).slice(0, MOVER_LIMIT), falls: fallers.sort(order(false)).slice(0, MOVER_LIMIT) }
}

/** Real image URL of the current row, falling back to the previous row; blank / missing is null (no generated image). */
export function moverImageUrl(todayRow: Top100Product | undefined, priorRow: Top100Product | undefined): string | null {
  for (const row of [todayRow, priorRow]) {
    const url = row?.imageUrl?.trim()
    if (url) return url
  }
  return null
}


/** `new` = entered the list (prior outside/absent, now 1..100); `out` = left the list; otherwise an ordinary move inside it. */
export function moverEntry(mover: RankMover): 'new' | 'out' | null {
  if (mover.prior === OUTSIDE_RANK && mover.current !== null && mover.current !== OUTSIDE_RANK) return 'new'
  if (mover.current === OUTSIDE_RANK && mover.prior !== null && mover.prior !== OUTSIDE_RANK) return 'out'
  return null
}

/** Rank of a mover for display: a real 1..100, otherwise 未进 (previous) / 未在榜单 (selected) instead of a fake 101. */
export function moverRankText(rank: number | null, side: 'prior' | 'current'): string {
  if (rank === null) return t('ops.t100.movement.unknown')
  if (rank === OUTSIDE_RANK) return t(side === 'prior' ? 'ops.t100.movers.priorOut' : 'ops.t100.movers.currentOut')
  return formatCount(rank)
}

export function moverDeltaText(mover: RankMover): string {
  const places = formatCount(Math.abs(mover.delta))
  return mover.delta > 0 ? t('ops.t100.movement.up', { n: places }) : t('ops.t100.movement.down', { n: places })
}

// ---------------------------------------------------------------- table cell

export interface RankMovementCell {
  kind: 'up' | 'down' | 'same' | 'new' | 'pending' | 'unknown'
  text: string
  /** Always names the state (dates, reason), so a dash is never confused with "not compared". */
  label: string
}

/**
 * Cell text of the 变化 column. `note` is the reason shown while no complete previous-day baseline is available;
 * `undefined` movement with an ASIN means the comparison is still loading. A row without ASIN cannot be compared.
 */
export function rankMovementCell(movement: RankMovement | undefined, note: string | null, hasAsin: boolean): RankMovementCell {
  if (!hasAsin) return { kind: 'unknown', text: t('ops.t100.movement.unknown'), label: t('ops.t100.movement.titleNoAsin') }
  if (note !== null) return { kind: 'pending', text: t('ops.t100.movement.pending'), label: note }
  if (movement === undefined) return { kind: 'pending', text: t('ops.t100.movement.pending'), label: t('ops.t100.compare.loading', { date: '-' }) }
  if (movement.kind === 'up') {
    return {
      kind: 'up',
      text: t('ops.t100.movement.up', { n: formatCount(movement.delta) }),
      label: t('ops.t100.movement.titleUp', { prior: moverRankText(movement.prior, 'prior'), current: moverRankText(movement.current, 'current'), n: formatCount(movement.delta) }),
    }
  }
  if (movement.kind === 'down') {
    return {
      kind: 'down',
      text: t('ops.t100.movement.down', { n: formatCount(movement.delta) }),
      label: t('ops.t100.movement.titleDown', { prior: moverRankText(movement.prior, 'prior'), current: moverRankText(movement.current, 'current'), n: formatCount(movement.delta) }),
    }
  }
  if (movement.kind === 'same') {
    return {
      kind: 'same',
      text: DASH,
      label:
        movement.prior === OUTSIDE_RANK
          ? t('ops.t100.movement.titleSameOutside')
          : t('ops.t100.movement.titleSame', { current: moverRankText(movement.current, 'current') }),
    }
  }
  if (movement.kind === 'new') {
    return {
      kind: 'new',
      text: t('ops.t100.movement.new'),
      label: t('ops.t100.movement.titleNew', { current: moverRankText(movement.current, 'current') }),
    }
  }
  const label =
    movement.reason === 'todayRank'
      ? t('ops.t100.movement.titleTodayUnknown')
      : movement.reason === 'priorRank'
        ? t('ops.t100.movement.titlePriorUnknown')
        : t('ops.t100.movement.titleOutsideToday')
  return { kind: 'unknown', text: t('ops.t100.movement.unknown'), label }
}

// ---------------------------------------------------------------- previous-day baseline

/** Identity a comparison may never cross: same category node, data source, interface and rank kind. */
export interface RankBaselineIdentity {
  categoryNodeId: string
  providerId: string
  interfaceId: string
  rankKind: string
}

export function sameRankIdentity(candidate: Top100Snapshot, current: Top100Snapshot): boolean {
  return (
    candidate.categoryNodeId === current.categoryNodeId &&
    candidate.providerId === current.providerId &&
    candidate.interfaceId === current.interfaceId &&
    candidate.rankKind === current.rankKind
  )
}

/** Publication time for ordering; an unknown/unparsable publishedAt is the oldest possible value. */
function publishedValue(snapshot: Top100Snapshot): number {
  if (snapshot.publishedAt === null) return Number.NEGATIVE_INFINITY
  const value = Date.parse(snapshot.publishedAt)
  return Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY
}

/**
 * Complete snapshots of exactly the previous business day with the same identity, latest published first; equal
 * publishedAt times are ordered by snapshotId so every page picks the same baseline.
 */
export function baselineCandidates(candidates: readonly Top100Snapshot[], current: Top100Snapshot, businessDate: string): Top100Snapshot[] {
  return candidates
    .filter((candidate) => candidate.businessDate === businessDate && candidate.completeness === 'complete' && sameRankIdentity(candidate, current))
    .sort((a, b) => publishedValue(b) - publishedValue(a) || (a.snapshotId < b.snapshotId ? -1 : a.snapshotId > b.snapshotId ? 1 : 0))
}

/** A comparison needs a complete current snapshot whose detail rows match its own metadata; otherwise nothing is claimed. */
export function isComparable(detail: Top100SnapshotDetail): boolean {
  return detail.completeness === 'complete' && detail.products.length === detail.productCount
}

export interface RankBaselineDeps {
  /** One page of the previous day's snapshot list (offset is managed here, the UI list page/filters are ignored). */
  list: (offset: number, signal: AbortSignal) => Promise<Top100SnapshotPage>
  detail: (snapshotId: string, signal: AbortSignal) => Promise<Top100SnapshotDetail>
}

export type RankBaselineResult = { state: 'ready'; snapshot: Top100SnapshotDetail } | { state: 'missing' }

/**
 * Reads EVERY list page of the previous business day and returns the latest complete snapshot of the same identity
 * whose detail proves complete and row-consistent. `missing` means the whole day holds no such snapshot; a read
 * failure is thrown so the caller can report it (never reported as "no baseline").
 */
export async function resolveRankBaseline(current: Top100SnapshotDetail, deps: RankBaselineDeps, signal: AbortSignal): Promise<RankBaselineResult> {
  const businessDate = dayBefore(current.businessDate)
  const held: Top100Snapshot[] = []
  let offset = 0
  for (;;) {
    const page = await deps.list(offset, signal)
    held.push(...page.snapshots)
    if (!page.hasMore || page.snapshots.length === 0) break
    offset += page.snapshots.length
  }
  for (const candidate of baselineCandidates(held, current, businessDate)) {
    const detail = await deps.detail(candidate.snapshotId, signal)
    if (detail.snapshotId !== candidate.snapshotId) continue
    if (!isComparable(detail)) continue
    return { state: 'ready', snapshot: detail }
  }
  return { state: 'missing' }
}
