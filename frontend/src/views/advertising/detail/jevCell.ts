// Aggregation of one JEV column over an aggregated search-term row. Pure and DOM-free so the offline checks exercise the
// real rule: compare against EVERY unique non-empty requested spelling, never only the spellings that happened to return.
//
// - `common` is set ONLY when every requested spelling has a returned result with a successful/gated label and all labels
//   agree. One returned spelling out of two can never look like a common label.
// - `pending`/`unjudged` list the exact spellings without a label, so a partial row never hides them. `failed` lists the
//   returned spellings whose decision really failed.
// - A returned label is never null for a successful/cached/gated decision (the API parser keeps a label there), so a
//   read-only cache MISS (`status: 'missing'`, `label: null`) is "not judged yet", not a failure: only returned results
//   are `failed` when every one of them failed, an all-miss set stays `pending`, and real failures mixed with misses are
//   `partial` with the failed spellings listed.
import type { JevKind, JevLabel, JevTermResult } from '../../../types/jevJudgement'

export interface JevCellEntry {
  term: string
  result: JevTermResult
  decision: JevTermResult['semantic']
}

export type JevCellStatus = 'empty' | 'pending' | 'notAttempted' | 'partial' | 'failed' | 'agree' | 'disagree'

export interface JevCellSummary {
  /** Every unique trimmed non-empty requested spelling, in page order. */
  requested: string[]
  entries: JevCellEntry[]
  /** Requested spellings without a returned result at all (lookup/judge never returned them). */
  pending: string[]
  /** Requested spellings whose returned label is null (failed or not judged yet). */
  unjudged: string[]
  /** Returned spellings whose decision status is `failed`; empty for a cache miss that was never judged. */
  failed: string[]
  /** Returned spellings skipped after an earlier failure, never sent to the provider. */
  notAttempted: string[]
  /** One label only when every requested spelling has a returned, labeled result and all labels agree. */
  common: JevLabel | null
  /** All requested spellings are labeled and at least two labels differ. */
  differs: boolean
  status: JevCellStatus
}

export function summarizeJevCell(
  terms: Array<string | null>,
  results: Record<string, JevTermResult>,
  kind: JevKind,
): JevCellSummary {
  const requested: string[] = []
  const seen = new Set<string>()
  for (const value of terms) {
    const term = (value ?? '').trim()
    if (term.length === 0 || seen.has(term)) continue
    seen.add(term)
    requested.push(term)
  }
  const entries: JevCellEntry[] = []
  const pending: string[] = []
  const unjudged: string[] = []
  const failed: string[] = []
  const notAttempted: string[] = []
  for (const term of requested) {
    const result = results[term]
    if (!result) {
      pending.push(term)
      continue
    }
    const decision = result[kind]
    entries.push({ term, result, decision })
    if (decision.label === null) {
      unjudged.push(term)
      if (decision.origin === 'notAttempted') notAttempted.push(term)
      else if (decision.status === 'failed') failed.push(term)
    }
  }
  const labeled = entries.filter((entry) => entry.decision.label !== null)
  const complete = requested.length > 0 && entries.length === requested.length && labeled.length === requested.length
  const first = labeled[0]?.decision.label ?? null
  const common = complete && first !== null && labeled.every((entry) => entry.decision.label === first)
    ? first
    : null
  const differs = complete && common === null
  // Nothing was returned at all, or returned results carry no label and no failure: still not judged.
  // A real failure needs a returned `failed` decision; a never-judged spelling must not look like a failure.
  const status: JevCellStatus =
    requested.length === 0 ? 'empty'
      : entries.length === 0 ? 'pending'
        : labeled.length === requested.length ? (differs ? 'disagree' : 'agree')
          : notAttempted.length === requested.length ? 'notAttempted'
            : labeled.length === 0 && failed.length === 0 && notAttempted.length === 0 ? 'pending'
              : failed.length === requested.length ? 'failed'
                : 'partial'
  return { requested, entries, pending, unjudged, failed, notAttempted, common, differs, status }
}
