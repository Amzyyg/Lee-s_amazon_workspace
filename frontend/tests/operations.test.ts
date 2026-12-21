// Operations Dashboard binding check (narrow, offline). SYNTHETIC FIXTURES ONLY: every id, keyword and value below is a
// labelled test value (SYN-*), never production or demo data. No network, browser, provider or Qinglong is used.
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { ref } from 'vue'
import { ApiError } from '../src/api/http'
import { fetchScope, parseMarketTraffic, queryMarketTraffic, startMarketTrafficRun } from '../src/api/operations'
import type { MarketTrafficQuery, OperationsProject, ScopeDetail, ScopeRef } from '../src/types/operations'
import { cellsOnPeriods, periodAxis, valuesOnPeriods } from '../src/views/operations/operationsChart'
import { resolveSelection, scopeKey } from '../src/views/operations/operationsCodec'
import { formatVolume } from '../src/views/operations/operationsFormat'
import { useScopedRequest } from '../src/views/operations/useScopedRequest'
import { jsonResponse, stubFetch } from './helpers'

const A_DE: ScopeRef = { projectId: 'SYN-PA', siteCode: 'DE' }
const A_FR: ScopeRef = { projectId: 'SYN-PA', siteCode: 'FR' }
const B_DE: ScopeRef = { projectId: 'SYN-PB', siteCode: 'DE' }
/** Identical literal keyword in all three scopes; each scope owns its own keyword id. */
const SAME_TEXT = 'SYN phone  stand'

const keywordIdOf = (scope: ScopeRef): string => `SYN-KW-${scope.projectId}-${scope.siteCode}`

const run = (scope: ScopeRef, overrides: Record<string, unknown> = {}) => ({
  runId: `SYN-R-${scope.projectId}-${scope.siteCode}`,
  moduleKey: 'marketTraffic',
  projectId: scope.projectId,
  siteCode: scope.siteCode,
  projectName: `SYN project ${scope.projectId}`,
  projectActive: true,
  siteActive: true,
  channel: 'manual',
  interfaceId: 'sellersprite:keyword_aba_trend',
  providerId: 'sellersprite',
  state: 'pending',
  requestedAt: '2026-10-27T09:00:00+08:00',
  startedAt: null,
  finishedAt: null,
  progress: null,
  requestedWeeks: 5,
  resolvedWindow: null,
  errorCode: null,
  errorMessage: null,
  notes: [],
  missingWeeks: [],
  businessTimeZone: 'Asia/Shanghai',
  ...overrides,
})

const scopeBody = (scope: ScopeRef, overrides: Record<string, unknown> = {}) => ({
  scope: {
    projectId: scope.projectId,
    projectName: `SYN project ${scope.projectId}`,
    siteCode: scope.siteCode,
    siteLabel: `SYN ${scope.siteCode}`,
    primaryProviderId: null,
    provider: null,
    keywords: [{ keywordId: keywordIdOf(scope), keyword: SAME_TEXT, createdAt: '2026-10-27T08:00:00+08:00', removedAt: null }],
    credentials: null,
    modules: [{ moduleKey: 'marketTraffic', label: 'SYN module', state: 'implemented', unavailableReason: null }],
    metricFamilies: [],
    latestAvailableWeek: null,
    coverage: { expectedWeeks: 5, storedWeeks: 0, asOf: null },
    readiness: { activeKeywords: 1, activeCredentials: 0, providerContractState: null, ready: false },
    dispatchBlock: { blockCode: 'noPrimaryProvider', unavailableReason: 'SYN reason' },
    openRun: null,
    lastRun: null,
    dataLayer: 'installed',
    unavailableReason: null,
    businessTimeZone: 'Asia/Shanghai',
    businessDate: '2026-10-27',
    asOf: null,
    ...overrides,
  },
})

const week = (from: string, to: string) => ({ periodFrom: from, periodTo: to })
const W1 = week('2026-09-20', '2026-09-26')
const W2 = week('2026-09-27', '2026-10-03')
const W3 = week('2026-10-04', '2026-10-10')
const W4 = week('2026-10-11', '2026-10-17')

const trafficQuery: MarketTrafficQuery = { projectId: A_DE.projectId, siteCode: A_DE.siteCode, keywordIds: [keywordIdOf(A_DE)], weeks: 5 }

const trafficBody = (overrides: Record<string, unknown> = {}) => ({
  queryEcho: { projectId: A_DE.projectId, siteCode: A_DE.siteCode, keywordIds: [keywordIdOf(A_DE)], weeks: 5 },
  source: 'mart.market_traffic_week',
  grain: 'project+site+provider+keyword+sourceWeek',
  providerId: 'sellersprite',
  interfaceId: 'sellersprite:keyword_aba_trend',
  metric: { family: 'abaWeeklySearchVolume', state: 'available', unit: 'searchesPerWeek', axisRole: 'demand', unavailableReason: null },
  metricFamilies: [
    { family: 'abaWeeklySearchVolume', state: 'available', unit: 'searchesPerWeek', axisRole: 'demand', unavailableReason: null },
    { family: 'googleSearchInterest', state: 'notConnected', unit: null, axisRole: null, unavailableReason: 'SYN not connected reason' },
  ],
  series: [
    {
      keywordId: keywordIdOf(A_DE),
      keywordText: SAME_TEXT,
      providerId: 'sellersprite',
      points: [
        { ...W1, searchVolume: { value: '12345', state: 'present' }, rank: { value: '812', state: 'present' } },
        { ...W2, searchVolume: { value: '0', state: 'zero' }, rank: { value: null, state: 'missing' } },
        { ...W4, searchVolume: { value: null, state: 'missing' }, rank: null },
      ],
      latestAvailableWeek: W2,
      missingWeeks: [W3],
    },
  ],
  weeks: [W1, W2, W3, W4],
  coverage: { expectedWeeks: 5, coveredWeeks: 2, storedWeeks: 4, missingWeeks: [W3], asOf: null },
  latestAvailableWeek: W4,
  completeness: 'partial',
  warnings: ['missingSourceWeeks'],
  unavailableReason: null,
  businessTimeZone: 'Asia/Shanghai',
  asOf: null,
  ...overrides,
})

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

describe('operations isolation: A/DE, A/FR and B/DE with an identical keyword literal', () => {
  it('reads three distinct scopes with their own keyword ids and never mixes them', async () => {
    const stub = stubFetch((call) => {
      const match = /\/operations\/scopes\/([^/]+)\/([^/?]+)$/.exec(call.url)
      assert.ok(match, `unexpected url ${call.url}`)
      return jsonResponse(scopeBody({ projectId: decodeURIComponent(match[1]), siteCode: match[2] as ScopeRef['siteCode'] }))
    })
    restore = stub.restore
    const results: ScopeDetail[] = []
    for (const scope of [A_DE, A_FR, B_DE]) results.push(await fetchScope(scope, new AbortController().signal))
    assert.deepEqual(
      stub.calls.map((call) => call.url),
      ['/api/operations/scopes/SYN-PA/DE', '/api/operations/scopes/SYN-PA/FR', '/api/operations/scopes/SYN-PB/DE'],
    )
    assert.deepEqual(results.map((result) => result.keywords[0].keyword), [SAME_TEXT, SAME_TEXT, SAME_TEXT])
    assert.equal(new Set(results.map((result) => result.keywords[0].keywordId)).size, 3)
    assert.equal(new Set([A_DE, A_FR, B_DE].map(scopeKey)).size, 3)
  })

  it('reads only shared-ring counts in the scope and rejects a secret-like field', async () => {
    const counts = { providerId: 'sellersprite', active: 2, invalid: 1, disabled: 0, total: 3 }
    restore = stubFetch(() => jsonResponse(scopeBody(A_DE, { primaryProviderId: 'sellersprite', credentials: counts }))).restore
    const detail = await fetchScope(A_DE, new AbortController().signal)
    assert.deepEqual(detail.credentials, counts)
    assert.ok(!('providerKeys' in detail))
    restore()
    restore = stubFetch(() => jsonResponse(scopeBody(A_DE, { credentials: { ...counts, secret: 'SYN-LEAK' } }))).restore
    await assert.rejects(() => fetchScope(A_DE, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
  })

  it('rejects a scope payload that belongs to another project or site', async () => {
    restore = stubFetch(() => jsonResponse(scopeBody(A_FR))).restore
    await assert.rejects(() => fetchScope(A_DE, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
    restore()
    restore = stubFetch(() => jsonResponse(scopeBody(A_DE))).restore
    await assert.rejects(() => fetchScope(B_DE, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
  })

  it('never shows a late A/DE response after switching to A/FR', async () => {
    const active = ref<string | null>(scopeKey(A_DE))
    const pending = new Map<string, (value: string) => void>()
    const scoped = useScopedRequest<{ key: string }, string>(active, (params) => new Promise<string>((resolve) => pending.set(params.key, resolve)))
    void scoped.handle.run({ key: scopeKey(A_DE) })
    active.value = scopeKey(A_FR)
    void scoped.handle.run({ key: scopeKey(A_FR) })
    pending.get(scopeKey(A_DE))?.('SYN A/DE data')
    await Promise.resolve()
    assert.equal(scoped.data.value, null)
    pending.get(scopeKey(A_FR))?.('SYN A/FR data')
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(scoped.data.value, 'SYN A/FR data')
    active.value = scopeKey(B_DE)
    assert.equal(scoped.data.value, null, 'data held for A/FR is hidden under B/DE')
  })
})

describe('operations manual refresh scope', () => {
  it('posts exactly projectId + siteCode + moduleKey and accepts only a run of that scope', async () => {
    const stub = stubFetch(() => jsonResponse({ run: run(A_FR), warnings: [] }))
    restore = stub.restore
    const accepted = await startMarketTrafficRun(A_FR, new AbortController().signal)
    assert.equal(stub.calls[0].url, '/api/operations/runs')
    assert.equal(stub.calls[0].method, 'POST')
    assert.deepEqual(stub.calls[0].body, { projectId: 'SYN-PA', siteCode: 'FR', moduleKey: 'marketTraffic' })
    assert.equal(accepted.state, 'pending')
    restore()
    restore = stubFetch(() => jsonResponse({ run: run(A_DE), warnings: [] })).restore
    await assert.rejects(() => startMarketTrafficRun(A_FR, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
  })

  it('surfaces a 409 block code and reason, and a network failure as network (never as a server failure)', async () => {
    restore = stubFetch(() => jsonResponse({ blockCode: 'activeRun', title: 'activeRun', unavailableReason: 'SYN open run' }, 409)).restore
    await assert.rejects(
      () => startMarketTrafficRun(A_DE, new AbortController().signal),
      (error: unknown) => error instanceof ApiError && error.status === 409 && error.code === 'activeRun' && error.reason === 'SYN open run',
    )
    restore()
    restore = stubFetch(() => Promise.reject(new TypeError('SYN offline'))).restore
    await assert.rejects(() => startMarketTrafficRun(A_DE, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'network')
  })
})

describe('operations market traffic binding: exact source weeks, null vs zero, one series per keyword', () => {
  it('keeps a real zero as 0, a missing week as a gap and the exact source periods', () => {
    const result = parseMarketTraffic(trafficBody(), trafficQuery)
    const axis = periodAxis(result.weeks, result.series, result.missingWeeks)
    assert.deepEqual(axis, [W1, W2, W3, W4])
    assert.ok(
      result.weeks.every((item) => new Date(`${item.periodFrom}T00:00:00Z`).getUTCDay() === 0 && new Date(`${item.periodTo}T00:00:00Z`).getUTCDay() === 6),
      'published weeks run Sunday to Saturday',
    )
    const points = result.series[0].points
    assert.deepEqual(valuesOnPeriods(axis, points), [12345, 0, null, null])
    assert.deepEqual(
      cellsOnPeriods(axis, points).map((cell) => cell.state),
      ['present', 'zero', 'missing', 'missing'],
    )
    assert.equal(result.series.length, 1)
    const google = result.metricFamilies.find((family) => family.family === 'googleSearchInterest')
    assert.equal(google?.state, 'notConnected')
    assert.equal(google?.unavailableReason, 'SYN not connected reason')
  })

  it('rejects a series that was not requested (no aggregate or foreign keyword) and a foreign echo', () => {
    const extra = trafficBody()
    ;(extra.series as unknown[]).push({ ...(extra.series as Record<string, unknown>[])[0], keywordId: 'SYN-ALL-KEYWORDS' })
    assert.throws(() => parseMarketTraffic(extra, trafficQuery))
    const foreign = trafficBody({ queryEcho: { projectId: 'SYN-PA', siteCode: 'FR', keywordIds: [keywordIdOf(A_DE)], weeks: 5 } })
    assert.throws(() => parseMarketTraffic(foreign, trafficQuery))
    assert.throws(() => parseMarketTraffic(trafficBody({ queryEcho: { keywordIds: [], weeks: 13 } }), trafficQuery))
  })

  it('posts the scope, keyword ids and weeks only, and accepts an unavailable answer without data', async () => {
    const stub = stubFetch(() =>
      jsonResponse(
        trafficBody({
          queryEcho: { keywordIds: [keywordIdOf(A_DE)], weeks: 5 },
          series: [],
          weeks: [],
          coverage: { expectedWeeks: 5, coveredWeeks: 0, storedWeeks: 0, missingWeeks: [], asOf: null },
          latestAvailableWeek: null,
          completeness: 'unavailable',
          unavailableReason: 'SYN no primary provider',
        }),
      ),
    )
    restore = stub.restore
    const result = await queryMarketTraffic(trafficQuery, new AbortController().signal)
    assert.deepEqual(stub.calls[0].body, { projectId: 'SYN-PA', siteCode: 'DE', keywordIds: [keywordIdOf(A_DE)], weeks: 5 })
    assert.equal(result.completeness, 'unavailable')
    assert.equal(result.series.length, 0)
    assert.equal(result.unavailableReason, 'SYN no primary provider')
  })

  it('formats exact decimal strings without float rounding', () => {
    assert.equal(formatVolume('12345678901234567'), '12,345,678,901,234,567')
    assert.equal(formatVolume('0'), '0')
  })
})

describe('operations selection model', () => {
  const project = (projectId: string, sites: string[]): OperationsProject => ({
    projectId,
    name: `SYN ${projectId}`,
    sites: sites.map((siteCode) => ({ siteCode: siteCode as ScopeRef['siteCode'], label: siteCode })),
    createdAt: '2026-10-27T08:00:00+08:00',
    updatedAt: '2026-10-27T08:00:00+08:00',
  })
  const projects = [project('SYN-PA', ['FR', 'DE']), project('SYN-PB', ['DE'])]

  it('reports a site outside the project instead of redirecting to another site', () => {
    const selection = resolveSelection({ projectId: 'SYN-PB', siteCode: 'FR', moduleKey: 'marketTraffic' }, {}, projects, {})
    assert.equal(selection.kind, 'invalid')
    assert.equal(selection.kind === 'invalid' ? selection.reason : null, 'site')
    assert.equal(resolveSelection({ projectId: 'SYN-PX' }, {}, projects, {}).kind, 'invalid')
  })

  it('canonicalises a missing site to the remembered site, else the first in UK/DE/FR/IT/ES order, default 5 weeks', () => {
    const first = resolveSelection({ projectId: 'SYN-PA' }, {}, projects, {})
    assert.deepEqual(first.kind === 'redirect' ? first.to : null, { name: 'operations', params: { projectId: 'SYN-PA', siteCode: 'DE', moduleKey: 'marketTraffic' }, query: {} })
    const remembered = resolveSelection({ projectId: 'SYN-PA' }, {}, projects, { 'SYN-PA': 'FR' })
    assert.deepEqual(remembered.kind === 'redirect' ? remembered.to : null, { name: 'operations', params: { projectId: 'SYN-PA', siteCode: 'FR', moduleKey: 'marketTraffic' }, query: {} })
    const okSelection = resolveSelection({ projectId: 'SYN-PA', siteCode: 'DE', moduleKey: 'top100' }, {}, projects, {})
    assert.equal(okSelection.kind === 'ok' ? okSelection.weeks : null, 5)
    assert.equal(resolveSelection({ projectId: 'SYN-PA', siteCode: 'DE', moduleKey: 'marketTraffic' }, { w: '7' }, projects, {}).kind, 'redirect')
  })
})
