// Stale-result detection (DESIGN_APPROVAL 8.1, AC-SAL-05, AC-XC-05).
// A held result is stale when the query that produced it differs from the query that is applied now
// and no request for the applied query is currently in flight. While a request is in flight the
// content overlay (dimmed, aria-busy) already tells the user that the data is being replaced.

/** Key-order independent string form of a plain JSON-like value. */
export function canonical(value: unknown): string {
  return JSON.stringify(sortKeys(value))
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(source).sort()) {
      if (source[key] !== undefined) out[key] = sortKeys(source[key])
    }
    return out
  }
  return value
}

/** True when both values are present and describe the same query (key order independent). */
export function sameQuery(a: unknown, b: unknown): boolean {
  if (a === null || a === undefined || b === null || b === undefined) return false
  return canonical(a) === canonical(b)
}

export type StalePhase = 'idle' | 'loading' | 'success' | 'error'

/**
 * @param phase request phase of the request that holds the data
 * @param dataParams parameters that produced the held data (null when nothing is held)
 * @param current parameters of the query applied now (null when no valid query exists)
 */
export function isResultStale(phase: StalePhase, dataParams: unknown, current: unknown): boolean {
  if (phase === 'loading') return false
  if (dataParams === null || dataParams === undefined) return false
  if (current === null || current === undefined) return false
  return canonical(dataParams) !== canonical(current)
}
