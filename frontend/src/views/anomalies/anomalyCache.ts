// Anomaly-local, in-memory reuse of SUCCESSFUL anomaly answers (opening / re-opening / switching back to a query within a
// short time must not repeat the same read-only GET). Deliberately small and strict:
//  - key = Asia/Shanghai business day + the EXACT applied query (section, region, asin, rule, page, pageSize); a changed
//    query can never read another query's entry, and a new Shanghai day never reads yesterday's entries;
//  - ABSOLUTE max age 60 s from the moment the request started; a read never renews it (no sliding expiry);
//  - at most 24 entries, oldest written entry evicted first; module memory only (no storage, no prefetch, no timers);
//  - only an answer that fetchAnomalies already validated (queryEcho mirrors the request, every contract key present) AND
//    whose evaluation is not `unavailable` is stored; errors, aborted requests and superseded (aborted-signal)
//    completions never write. Partial answers are stored as received, warnings and quality included, unchanged;
//  - nothing is derived, filtered or paged on the client: the held value is the backend page, byte for byte.
// An explicit Refresh, a same-query Search / re-apply and Retry call clearAnomalyCache() first, so they always hit the server.
import { fetchAnomalies } from '../../api/anomalies'
import type { AnomalyQuery, AnomalyResponse } from '../../types/anomalies'

export const ANOMALY_CACHE_TTL_MS = 60_000
export const ANOMALY_CACHE_MAX_ENTRIES = 24

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000

interface Entry {
  response: AnomalyResponse
  /** Clock reading when the request STARTED: the data is at least this fresh, never fresher. */
  fetchedAt: number
}

const entries = new Map<string, Entry>()
let clock: () => number = () => Date.now()

/** Asia/Shanghai calendar day (YYYY-MM-DD) of an epoch-ms instant; the zone has a fixed +08:00 offset (no DST). */
export function shanghaiDay(epochMs: number): string {
  return new Date(epochMs + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10)
}

export function anomalyCacheKey(query: AnomalyQuery, epochMs: number): string {
  return JSON.stringify([shanghaiDay(epochMs), query.section, query.region, query.asin, query.rule, query.page, query.pageSize])
}

export function clearAnomalyCache(): void {
  entries.clear()
}

export function anomalyCacheSize(): number {
  return entries.size
}

/** Test seam: replaces the clock (null restores Date.now) and always empties the cache so no test sees another's entries. */
export function setAnomalyCacheClock(next: (() => number) | null): void {
  clock = next ?? (() => Date.now())
  entries.clear()
}

export function readAnomalyCache(query: AnomalyQuery): AnomalyResponse | null {
  const now = clock()
  const key = anomalyCacheKey(query, now)
  const entry = entries.get(key)
  if (entry === undefined) return null
  const age = now - entry.fetchedAt
  if (age < 0 || age >= ANOMALY_CACHE_TTL_MS) {
    entries.delete(key)
    return null
  }
  return entry.response
}

function sameQuery(a: AnomalyQuery, b: AnomalyQuery): boolean {
  return a.section === b.section && a.region === b.region && a.asin === b.asin && a.rule === b.rule && a.page === b.page && a.pageSize === b.pageSize
}

function writeAnomalyCache(key: string, query: AnomalyQuery, response: AnomalyResponse, fetchedAt: number): void {
  if (response.completeness === 'unavailable' || !sameQuery(response.queryEcho, query)) return
  const now = clock()
  for (const [oldKey, entry] of entries) {
    if (now - entry.fetchedAt >= ANOMALY_CACHE_TTL_MS || now < entry.fetchedAt) entries.delete(oldKey)
  }
  entries.delete(key)
  entries.set(key, { response, fetchedAt })
  while (entries.size > ANOMALY_CACHE_MAX_ENTRIES) {
    const oldest = entries.keys().next()
    if (oldest.done) break
    entries.delete(oldest.value)
  }
}

/**
 * The request function of the anomalies page: a fresh exact-key entry is returned without a request, otherwise the real
 * fetchAnomalies runs and a successful, still-current completion is remembered. A failure propagates unchanged and is never
 * answered from an older entry.
 */
export async function fetchAnomaliesCached(query: AnomalyQuery, signal: AbortSignal, fetcher: typeof fetchAnomalies = fetchAnomalies): Promise<AnomalyResponse> {
  const startedAt = clock()
  const key = anomalyCacheKey(query, startedAt)
  const hit = readAnomalyCache(query)
  if (hit !== null) return hit
  const response = await fetcher(query, signal)
  // A superseded / reset request has an aborted signal: its late answer is returned to nobody and is not stored. An answer
  // that crossed Shanghai midnight is not stored either (its key day no longer matches the current day).
  if (!signal.aborted && anomalyCacheKey(query, clock()) === key) writeAnomalyCache(key, query, response, startedAt)
  return response
}
