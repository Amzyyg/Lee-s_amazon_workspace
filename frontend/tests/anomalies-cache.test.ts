// Anomaly answer reuse (anomalyCache.ts) in isolation, with an injected clock and a fake fetcher (no network, no real waiting).
// SYNTHETIC values only. The page-level behaviour (clicks, Refresh, Retry, reopen) is covered in anomalies-page.test.ts.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { parseAnomalyResponse } from '../src/api/anomalies'
import { ApiError } from '../src/api/http'
import type { AnomalyQuery, AnomalyResponse } from '../src/types/anomalies'
import {
  ANOMALY_CACHE_MAX_ENTRIES,
  ANOMALY_CACHE_TTL_MS,
  anomalyCacheSize,
  clearAnomalyCache,
  fetchAnomaliesCached,
  setAnomalyCacheClock,
  shanghaiDay,
} from '../src/views/anomalies/anomalyCache'
import { baseQuery, responseJson } from './anomalyFixtures'

const T0 = Date.UTC(2026, 9, 31, 4, 0, 0) // 12:00 Asia/Shanghai
let now = T0
let calls: AnomalyQuery[] = []

function answer(query: AnomalyQuery, over: Record<string, unknown> = {}): AnomalyResponse {
  // no rows: valid for every section (the adapter's row rules differ per tab; only the envelope matters here)
  return parseAnomalyResponse(responseJson(query, [], { total: 0, ...over }), query)
}
/** A fetcher that records each query and answers it (optionally overridden). */
function fetcher(over: (query: AnomalyQuery) => Record<string, unknown> = () => ({})) {
  return (query: AnomalyQuery): Promise<AnomalyResponse> => {
    calls.push(query)
    return Promise.resolve(answer(query, over(query)))
  }
}
const live = (): AbortSignal => new AbortController().signal

beforeEach(() => {
  now = T0
  calls = []
  setAnomalyCacheClock(() => now)
})
afterEach(() => {
  setAnomalyCacheClock(null)
})

describe('anomaly cache: key', () => {
  it('reuses only the exact section + region + asin + rule + page + pageSize', async () => {
    const fetch = fetcher()
    const query = baseQuery({ section: 'advertising', region: 'UK', asin: 'B0X', rule: 'lowCvr', page: 2, pageSize: 25 })
    const first = await fetchAnomaliesCached(query, live(), fetch)
    assert.equal(await fetchAnomaliesCached({ ...query }, live(), fetch), first, 'the identical query is answered by the held value')
    assert.equal(calls.length, 1)
    const variants: Partial<AnomalyQuery>[] = [{ section: 'profit', rule: 'all' }, { region: 'EU' }, { asin: 'B0Y' }, { rule: 'highCpa' }, { page: 3 }, { pageSize: 50 }]
    for (const [index, change] of variants.entries()) {
      const other = { ...query, ...change }
      const got = await fetchAnomaliesCached(other, live(), fetch)
      assert.equal(calls.length, index + 2, `${JSON.stringify(change)} is a different query`)
      assert.deepEqual(got.queryEcho, other, 'and carries its own echo')
    }
  })

  it('computes the Asia/Shanghai day with the fixed +08:00 offset', () => {
    assert.equal(shanghaiDay(Date.UTC(2026, 9, 31, 15, 59, 59)), '2026-10-31')
    assert.equal(shanghaiDay(Date.UTC(2026, 9, 31, 16, 0, 0)), '2026-11-01')
    assert.equal(shanghaiDay(Date.UTC(2026, 11, 31, 16, 0, 0)), '2027-01-01')
  })

  it('does not reuse across the Shanghai day change, even inside 60 s and within one UTC day', async () => {
    const fetch = fetcher()
    now = Date.UTC(2026, 9, 31, 15, 59, 50)
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    now = Date.UTC(2026, 9, 31, 15, 59, 59)
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    assert.equal(calls.length, 1)
    now = Date.UTC(2026, 9, 31, 16, 0, 5)
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    assert.equal(calls.length, 2)
  })

  it('does not store an answer that crossed the Shanghai midnight while it was in flight', async () => {
    now = Date.UTC(2026, 9, 31, 15, 59, 59)
    const crossing = (query: AnomalyQuery): Promise<AnomalyResponse> => {
      calls.push(query)
      now = Date.UTC(2026, 9, 31, 16, 0, 1)
      return Promise.resolve(answer(query))
    }
    await fetchAnomaliesCached(baseQuery(), live(), crossing)
    assert.equal(anomalyCacheSize(), 0)
  })
})

describe('anomaly cache: age', () => {
  it('is an absolute 60 s from the start of the request and a read never renews it', async () => {
    assert.equal(ANOMALY_CACHE_TTL_MS, 60_000)
    const fetch = fetcher()
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    now = T0 + 30_000
    await fetchAnomaliesCached(baseQuery(), live(), fetch) // a read at 30 s
    now = T0 + 59_999
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    assert.equal(calls.length, 1, 'still reused at 59.999 s')
    now = T0 + 60_000
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    assert.equal(calls.length, 2, 'asks again at 60 s although it was read at 30 s and 59.999 s')
    now = T0 + 60_000 + 59_999
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    assert.equal(calls.length, 2, 'the new answer has its own 60 s')
  })

  it('treats a clock that went backwards as expired', async () => {
    const fetch = fetcher()
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    now = T0 - 1
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    assert.equal(calls.length, 2)
  })
})

describe('anomaly cache: bound', () => {
  it('holds at most 24 entries and evicts the oldest written first', async () => {
    assert.equal(ANOMALY_CACHE_MAX_ENTRIES, 24)
    const fetch = fetcher()
    for (let page = 1; page <= 30; page += 1) {
      now += 10
      await fetchAnomaliesCached(baseQuery({ page }), live(), fetch)
      assert.ok(anomalyCacheSize() <= 24)
    }
    assert.equal(anomalyCacheSize(), 24)
    calls = []
    for (let page = 7; page <= 30; page += 1) await fetchAnomaliesCached(baseQuery({ page }), live(), fetch)
    assert.equal(calls.length, 0, 'pages 7..30 are still held')
    await fetchAnomaliesCached(baseQuery({ page: 1 }), live(), fetch)
    assert.equal(calls.length, 1, 'page 1 was evicted')
  })

  it('a read does not keep an entry alive against eviction (no recency renewal)', async () => {
    const fetch = fetcher()
    for (let page = 1; page <= 24; page += 1) await fetchAnomaliesCached(baseQuery({ page }), live(), fetch)
    await fetchAnomaliesCached(baseQuery({ page: 1 }), live(), fetch) // read
    await fetchAnomaliesCached(baseQuery({ page: 25 }), live(), fetch) // evicts the oldest WRITTEN: page 1
    calls = []
    await fetchAnomaliesCached(baseQuery({ page: 1 }), live(), fetch)
    assert.equal(calls.length, 1)
  })

  it('drops expired entries when it writes, so stale answers do not occupy the bound', async () => {
    const fetch = fetcher()
    for (let page = 1; page <= 5; page += 1) await fetchAnomaliesCached(baseQuery({ page }), live(), fetch)
    now = T0 + 60_000
    await fetchAnomaliesCached(baseQuery({ page: 99 }), live(), fetch)
    assert.equal(anomalyCacheSize(), 1)
  })

  it('clearAnomalyCache empties everything', async () => {
    const fetch = fetcher()
    await fetchAnomaliesCached(baseQuery({ page: 1 }), live(), fetch)
    await fetchAnomaliesCached(baseQuery({ page: 2 }), live(), fetch)
    clearAnomalyCache()
    assert.equal(anomalyCacheSize(), 0)
    await fetchAnomaliesCached(baseQuery({ page: 1 }), live(), fetch)
    assert.equal(calls.length, 3)
  })
})

describe('anomaly cache: what is never stored', () => {
  it('stores nothing when the request fails, and the failure is not answered by an older entry', async () => {
    const ok = fetcher()
    await fetchAnomaliesCached(baseQuery({ page: 1 }), live(), ok)
    now = T0 + 60_000 // the entry above is expired now
    const failing = (): Promise<AnomalyResponse> => Promise.reject(new ApiError('http', 'Server', 500))
    await assert.rejects(fetchAnomaliesCached(baseQuery({ page: 1 }), live(), failing))
    assert.equal(anomalyCacheSize(), 0)
    // a failure for a query is also not served from a fresh entry of the SAME key on the next call
    await assert.rejects(fetchAnomaliesCached(baseQuery({ page: 2 }), live(), failing))
    assert.equal(anomalyCacheSize(), 0)
  })

  it('stores nothing for an unavailable evaluation, but keeps a partial one exactly as received (warnings included)', async () => {
    const unavailable = fetcher(() => ({ completeness: 'unavailable', quality: { assessedCount: 0, unassessableCount: 0, reasons: [] } }))
    await fetchAnomaliesCached(baseQuery({ page: 1 }), live(), unavailable)
    await fetchAnomaliesCached(baseQuery({ page: 1 }), live(), unavailable)
    assert.equal(calls.length, 2)
    assert.equal(anomalyCacheSize(), 0)

    const partial = fetcher(() => ({ completeness: 'partial', warnings: ['SYN a', 'SYN b'], quality: { assessedCount: 3, unassessableCount: 1, reasons: ['missingStock'] } }))
    calls = []
    const first = await fetchAnomaliesCached(baseQuery({ page: 2 }), live(), partial)
    const second = await fetchAnomaliesCached(baseQuery({ page: 2 }), live(), partial)
    assert.equal(calls.length, 1)
    assert.equal(second, first)
    assert.deepEqual(second.warnings, ['SYN a', 'SYN b'])
    assert.equal(second.completeness, 'partial')
    assert.deepEqual(second.quality, { assessedCount: 3, unassessableCount: 1, reasons: ['missingStock'] })
  })

  it('stores nothing for an answer whose echo does not mirror the request, or for an aborted / superseded request', async () => {
    const wrongEcho = (query: AnomalyQuery): Promise<AnomalyResponse> => {
      calls.push(query)
      return Promise.resolve(answer({ ...query, page: query.page + 1 }))
    }
    await fetchAnomaliesCached(baseQuery({ page: 1 }), live(), wrongEcho)
    assert.equal(anomalyCacheSize(), 0)

    const controller = new AbortController()
    const late = (query: AnomalyQuery): Promise<AnomalyResponse> => {
      calls.push(query)
      controller.abort() // superseded while in flight; this fetcher ignores the signal and still answers
      return Promise.resolve(answer(query))
    }
    await fetchAnomaliesCached(baseQuery({ page: 2 }), controller.signal, late)
    assert.equal(anomalyCacheSize(), 0, 'a superseded completion writes nothing')
  })

  it('an expired entry is gone for good: the next answer replaces it', async () => {
    const fetch = fetcher()
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    now = T0 + 61_000
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    now = T0 + 61_000 + 59_000
    await fetchAnomaliesCached(baseQuery(), live(), fetch)
    assert.equal(calls.length, 2)
    assert.equal(anomalyCacheSize(), 1)
  })
})
