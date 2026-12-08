// JEV helpers of the Daily Operating Review (pure, no request). The click-share denominator is EVERY known click of the
// ENTIRE returned term table (never only the judged terms); rows without click evidence are counted separately and never
// coerced to 0; clicks of terms without an existing semantic label stay an explicit "not judged" share.
import type { JevScopeInput } from '../../composables/useJevJudgements'
import type { TargetFamily } from '../../types/adsWorkflow'
import type { JevSemanticLabel, JevTermResult } from '../../types/jevJudgement'
import type { DrAdQuery, DrTable } from '../../types/dailyReview'
import { cell, findColumn, toNum } from './drFormat'

export interface DrJevShares {
  /** Sum of known clicks over all returned rows (the denominator). */
  knownClicks: number
  /** Rows whose click value is unknown: excluded from numerator AND denominator, reported, never treated as 0. */
  unknownRows: number
  rows: number
  /** Fractions of knownClicks; null when there is no known click at all. */
  irrelevant: number | null
  relevant: number | null
  uncertain: number | null
  unjudged: number | null
}

/** The semantic label JEV really returned for one exact spelling (judged, cached or code-gated), else null. */
export function semanticLabel(results: Readonly<Record<string, JevTermResult>>, term: string): JevSemanticLabel | null {
  const label = results[term]?.semantic.label ?? null
  return label === 'relevant' || label === 'irrelevant' || label === 'uncertain' ? label : null
}

/** Exact original spellings of the table rows (rows without an exact term identity are never sent). */
export function jevTerms(table: DrTable | null): string[] {
  return [...new Set((table?.rows ?? []).map((row) => row.identity?.searchTerm?.trim() ?? '').filter((term) => term.length > 0))]
}

export type DrJevKind = 'campaign' | 'target'

/**
 * JEV request scope of one panel. `campaign` = the whole campaign for this ASIN (no group / family / target restriction);
 * `target` = the exact target of the search-term level. The day is the module's analysis day (JEV keeps its own
 * selected/7/30/60 windows anchored on it). A target scope whose family is not keyword/productTarget yields null.
 */
export function jevScopeOf(kind: DrJevKind, query: DrAdQuery, day: string, asin: string): JevScopeInput | null {
  const address = { marketId: query.marketId, campaignId: query.campaignId ?? '', startDate: day, endDate: day, displayCurrency: query.displayCurrency }
  if (kind === 'campaign') return { address, adGroupId: null, targetFamily: null, targetId: null, asin, disabled: false }
  const family: TargetFamily | null = query.targetFamily === 'keyword' || query.targetFamily === 'productTarget' ? query.targetFamily : null
  if (family === null || !query.adGroupId || !query.targetId) return null
  return { address, adGroupId: query.adGroupId, targetFamily: family, targetId: query.targetId, asin, disabled: false }
}

/** null when there is no table or no `clicks` column (no share can be stated). */
export function jevClickShares(table: DrTable | null, labelOf: (term: string) => JevSemanticLabel | null): DrJevShares | null {
  if (!table || !findColumn(table, 'clicks')) return null
  let known = 0
  let unknownRows = 0
  const bucket = { irrelevant: 0, relevant: 0, uncertain: 0, unjudged: 0 }
  for (const row of table.rows) {
    const clicks = toNum(cell(row, 'clicks'))
    if (clicks === null || clicks < 0) {
      unknownRows++
      continue
    }
    known += clicks
    const term = row.identity?.searchTerm?.trim() ?? ''
    const label = term === '' ? null : labelOf(term)
    if (label === null) bucket.unjudged += clicks
    else bucket[label] += clicks
  }
  const share = (value: number): number | null => (known > 0 ? value / known : null)
  return {
    knownClicks: known,
    unknownRows,
    rows: table.rows.length,
    irrelevant: share(bucket.irrelevant),
    relevant: share(bucket.relevant),
    uncertain: share(bucket.uncertain),
    unjudged: share(bucket.unjudged),
  }
}
