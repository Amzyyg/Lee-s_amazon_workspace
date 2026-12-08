// Grouped, actionable summary of a failed JEV run (contract B4). Display only; it never triggers a retry.
// The three causes stay distinct:
//  - upstream: the provider request of a column did not succeed (e.g. "HTTP404" is an UPSTREAM non-success status, not a
//    missing route of this application), grouped by origin with the server reason kept verbatim;
//  - notSent: batches never sent because the run stopped at the first failed batch, plus columns the server marked
//    notAttempted (status 'missing', origin 'notAttempted': not sent after an earlier failure). NOT retried automatically;
//  - persistence: results came back but saving them failed (response.persisted === 'failed', or the judge route's
//    503 jevResultNotPersisted answer).
// Successful columns stay cached/reusable and are counted, so the user knows they are not re-sent.
import type { JevDecision, JevResponse } from '../types/jevJudgement'

export interface JevFailureGroup {
  origin: string
  reasons: string[]
  columns: number
}

export interface JevFailureSummary {
  upstream: JevFailureGroup[]
  notAttemptedColumns: number
  unsentBatches: number
  persistenceFailed: boolean
  /** Server reason of a persistence failure, verbatim (null when none was given). */
  persistenceReason: string | null
  succeededColumns: number
  /** Whole-request failure (no per-column result), e.g. the judge call itself failed. */
  requestFailed: boolean
}

export function emptyJevFailure(): JevFailureSummary {
  return { upstream: [], notAttemptedColumns: 0, unsentBatches: 0, persistenceFailed: false, persistenceReason: null, succeededColumns: 0, requestFailed: false }
}

function groupUpstream(decisions: ReadonlyArray<Pick<JevDecision, 'origin' | 'reason'>>): JevFailureGroup[] {
  const groups = new Map<string, JevFailureGroup>()
  for (const decision of decisions) {
    const origin = decision.origin ?? 'unknown'
    const group = groups.get(origin) ?? { origin, reasons: [], columns: 0 }
    group.columns += 1
    if (decision.reason && !group.reasons.includes(decision.reason)) group.reasons.push(decision.reason)
    groups.set(origin, group)
  }
  return [...groups.values()]
}

/** Not sent after an earlier failure: the backend marks it status 'missing' with origin 'notAttempted' (never upstream). */
const isNotAttempted = (decision: Pick<JevDecision, 'status' | 'origin'>): boolean => decision.origin === 'notAttempted'
/** A usable conclusion: judged / cached / gated WITH a label. 'missing' and 'failed' are never successes. */
const isSuccess = (decision: Pick<JevDecision, 'status' | 'label'>): boolean =>
  (decision.status === 'judged' || decision.status === 'cached' || decision.status === 'gated') && decision.label !== null

/** Summary of one failed/partial batch response; `unsentBatches` = batches of this run that were never sent. */
export function summarizeJevResponse(response: JevResponse, unsentBatches: number): JevFailureSummary {
  const decisions = response.terms.flatMap((term) => [term.semantic, term.data])
  const failed = decisions.filter((decision) => decision.status === 'failed' && !isNotAttempted(decision))
  const notAttempted = decisions.filter(isNotAttempted)
  // failedCodes are de-duplicated against the per-column decisions: a column that already has a decision is counted from
  // that decision only. Remaining codes: 'notAttempted' is a not-sent column, anything else an upstream failure.
  const unmatched = response.failedCodes.filter((code) => !response.terms.some((term) => term.term === code.term))
  const extraNotAttempted = unmatched.filter((code) => code.code === 'notAttempted').length
  const extraUpstream = unmatched.filter((code) => code.code !== 'notAttempted').map((code) => ({ origin: code.code, reason: null }))
  return {
    upstream: groupUpstream([...failed, ...extraUpstream]),
    notAttemptedColumns: notAttempted.length + extraNotAttempted,
    unsentBatches: Math.max(0, unsentBatches),
    persistenceFailed: response.persisted === 'failed',
    persistenceReason: null,
    succeededColumns: decisions.filter(isSuccess).length,
    requestFailed: false,
  }
}

/** The judge route's own "results not saved" answer (HTTP 503, code jevResultNotPersisted); never an upstream failure. */
export const JEV_NOT_PERSISTED = 'jevResultNotPersisted'

/**
 * Summary when the judge request itself failed (HTTP/transport): nothing per column came back. `code` is the error code
 * the caller resolved; jevResultNotPersisted is a persistence failure (the provider may already have been called and
 * billed), everything else is grouped as an upstream / request failure. Nothing is retried.
 */
export function summarizeJevRequestFailure(code: string, reason: string | null, unsentBatches: number): JevFailureSummary {
  if (code === JEV_NOT_PERSISTED) {
    return { ...emptyJevFailure(), persistenceFailed: true, persistenceReason: reason, unsentBatches: Math.max(0, unsentBatches), requestFailed: true }
  }
  return {
    ...emptyJevFailure(),
    upstream: [{ origin: code, reasons: reason ? [reason] : [], columns: 0 }],
    unsentBatches: Math.max(0, unsentBatches),
    requestFailed: true,
  }
}
