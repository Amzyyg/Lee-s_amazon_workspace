// Pure selection rules for the campaign detail (search terms and targets). No Vue, no network, type-only imports,
// so the rules can be asserted without a browser. Frontend design owner.
//
// Identity (legacy):
//  - search term = ad group ID + normalized COMPLETE query. Normalization is trim + whitespace collapse + case-fold
//    only (no stemming, no word-order change). The ORIGINAL spelling is kept for display, copy and the request.
//  - target = ad group ID + family + target ID. A row without a stable ID can still be copied but never simulated.
// Bulk operations are atomic and all-or-nothing against MAX_SELECTIONS.
import type {
  SelectionNotice,
  TargetCandidate,
  TargetFamily,
  TargetReportRow,
  TermAggregateRow,
  TermCandidate,
  TermDetailRow,
  TermReportRow,
} from '../../types/adsWorkflow'

export const MAX_SELECTIONS = 2000

export const hasValue = (value: string | null | undefined): value is string => value !== null && value !== undefined && value.trim() !== ''

export function normalizeQuery(query: string): string {
  return query.trim().split(/\s+/).join(' ').toLowerCase()
}

export const termCandidateKey = (adGroupId: string, query: string): string => JSON.stringify([adGroupId, normalizeQuery(query)])

/** null = cannot take part (missing ad group ID or blank text). */
export function termCandidate(
  adGroupId: string | null | undefined,
  adGroupName: string | null | undefined,
  query: string | null | undefined,
): TermCandidate | null {
  if (!hasValue(adGroupId) || !hasValue(query)) return null
  return { key: termCandidateKey(adGroupId, query), adGroupId, adGroupName: hasValue(adGroupName) ? adGroupName : null, query }
}

export const detailCandidate = (row: TermDetailRow): TermCandidate | null => termCandidate(row.adGroupId, row.adGroupName, row.searchTerm)

/** Every selectable (spelling, ad group) pair of an aggregate row: whole-row selection expands exactly this list. */
export function aggregatePairs(row: TermAggregateRow): TermCandidate[] {
  const out: TermCandidate[] = []
  const seen = new Set<string>()
  for (const spelling of row.spellings) {
    for (const group of spelling.groups) {
      const candidate = termCandidate(group.adGroupId, group.adGroupName, spelling.query)
      if (candidate && !seen.has(candidate.key)) {
        seen.add(candidate.key)
        out.push(candidate)
      }
    }
  }
  return out
}

/** Candidates the row contributes (detail row: itself; aggregate row: all pairs). */
export const rowCandidates = (row: TermReportRow): TermCandidate[] =>
  row.rowKind === 'aggregate' ? aggregatePairs(row) : [detailCandidate(row)].filter((c): c is TermCandidate => c !== null)

/** Every eligible candidate of the current page, deduplicated. Other pages are never touched. */
export function pageCandidates(rows: TermReportRow[]): TermCandidate[] {
  const map = new Map<string, TermCandidate>()
  for (const row of rows) for (const candidate of rowCandidates(row)) if (!map.has(candidate.key)) map.set(candidate.key, candidate)
  return [...map.values()]
}

export const targetIdKey = (adGroupId: string, family: TargetFamily, targetId: string): string => JSON.stringify(['id', adGroupId, family, targetId])
export const targetTextKey = (adGroupId: string | null, family: TargetFamily | null, text: string): string =>
  JSON.stringify(['text', adGroupId ?? '', family ?? '', text])

/** null = not selectable at all (no stable ID and no visible text). */
export function targetCandidate(row: TargetReportRow): TargetCandidate | null {
  const adGroupId = hasValue(row.adGroupId) ? row.adGroupId : null
  const targetId = hasValue(row.targetId) ? row.targetId : null
  const text = hasValue(row.text) ? row.text : null
  const base = {
    adGroupId,
    adGroupName: hasValue(row.adGroupName) ? row.adGroupName : null,
    family: row.targetFamily,
    targetId,
    text,
    matchKind: row.matchKind,
    matchLabel: hasValue(row.matchLabel) ? row.matchLabel : null,
  }
  if (adGroupId && targetId) return { ...base, key: targetIdKey(adGroupId, row.targetFamily, targetId), simulatable: true }
  if (text) return { ...base, key: targetTextKey(adGroupId, row.targetFamily, text), simulatable: false }
  return null
}

export type TriState = 'none' | 'some' | 'all'

/** Truthful state: 'all' only when EVERY eligible key is selected. */
export function triState(eligibleKeys: readonly string[], selected: ReadonlySet<string>): TriState {
  if (eligibleKeys.length === 0) return 'none'
  let hits = 0
  for (const key of eligibleKeys) if (selected.has(key)) hits++
  return hits === 0 ? 'none' : hits === eligibleKeys.length ? 'all' : 'some'
}

/**
 * Atomic bulk add. Deduplicates by key (first wins, insertion order kept). When the result would exceed `max`
 * NOTHING is added and a notice reports how many new items the operation would have added.
 */
export function addMany<T extends { key: string }>(
  previous: readonly T[],
  incoming: readonly T[],
  max: number = MAX_SELECTIONS,
): { next: readonly T[]; notice: SelectionNotice | null; changed: boolean } {
  const known = new Set(previous.map((item) => item.key))
  const missing: T[] = []
  for (const item of incoming) {
    if (known.has(item.key)) continue
    known.add(item.key)
    missing.push(item)
  }
  if (missing.length === 0) return { next: previous, notice: null, changed: false }
  if (previous.length + missing.length > max) return { next: previous, notice: { requested: missing.length, max }, changed: false }
  return { next: [...previous, ...missing], notice: null, changed: true }
}

export function removeMany<T extends { key: string }>(previous: readonly T[], keys: readonly string[]): readonly T[] {
  const drop = new Set(keys)
  const next = previous.filter((item) => !drop.has(item.key))
  return next.length === previous.length ? previous : next
}

/** Order-independent identity of a selection; a held result is shown only while it matches. */
export const selectionKey = (candidates: ReadonlyArray<{ key: string }>): string => candidates.map((c) => c.key).sort().join('\n')

/** Distinct exact strings, first appearance order, blank values dropped. */
export function distinctLines(values: ReadonlyArray<string | null | undefined>): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of values) {
    if (!hasValue(value) || seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return out
}

export function groupCount(candidates: ReadonlyArray<{ adGroupId: string | null }>): number {
  return new Set(candidates.map((c) => c.adGroupId ?? '')).size
}

/** Page/row selection scope key: any change in market, campaign or dates invalidates selections and results. */
export const selectionScopeKey = (marketId: string, campaignId: string, startDate: string, endDate: string): string =>
  JSON.stringify([marketId, campaignId, startDate, endDate])
