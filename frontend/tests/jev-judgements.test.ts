// Offline checks for the JEV search-term judgement frontend: strict response parsing, the explicit-only request flow,
// bounded batching, cache status, late-response protection and the two table columns. No network, no browser, no model.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, describe, it } from 'node:test'
import { createSSRApp, effectScope, nextTick, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { JUDGE_TIMEOUT_MS, fetchJevOptions, jevBatches, judgeJevTerms } from '../src/api/jevJudgement'
import { parseModelSettings } from '../src/api/modelSettings'
import { useJevJudgements, type JevScopeInput } from '../src/composables/useJevJudgements'
import { summarizeJevCell } from '../src/views/advertising/detail/jevCell'
import JevJudgementCell from '../src/views/advertising/detail/JevJudgementCell.vue'
import type { JevDecision, JevLabel, JevTermResult } from '../src/types/jevJudgement'
import { jsonResponse, stubFetch, hangingResponse } from './helpers'

const signal = () => new AbortController().signal
const scope = (overrides: Record<string, unknown> = {}) => ({
  marketId: 'SYN-M1',
  campaignId: 'SYN-C1',
  startDate: '2026-03-05',
  endDate: '2026-03-10',
  adGroupId: null,
  targetFamily: null,
  targetId: null,
  ...overrides,
})
const windows = () => [
  { key: 'selected', start: '2026-03-05', end: '2026-03-10' },
  { key: 'd7', start: '2026-02-21', end: '2026-02-27' },
  { key: 'd30', start: '2026-01-29', end: '2026-02-27' },
  { key: 'd60', start: '2025-12-30', end: '2026-02-27' },
]
const optionsBody = (overrides: Record<string, unknown> = {}) => ({
  available: true,
  jevStatus: 'implemented',
  settingsPath: '/settings/api-keys',
  scope: scope(),
  timezone: 'Asia/Shanghai',
  anchorDate: '2026-03-08',
  maxTermsPerRequest: 10,
  windows: windows(),
  source: { sourceAccount: 'SYN-A1', adType: 'SP' },
  asin: { state: 'single', resolution: 'auto', selectedAsin: 'SYN-ASIN-1', choices: ['SYN-ASIN-1'], reason: null },
  models: [
    {
      credentialId: 'mc_jev_1',
      channel: 'TypeSafe',
      model: 'jev-1.14.0',
      provider: 'typesafe',
      endpoint: 'https://api.typesafe.ai/v1/systemone',
      priority: 1,
      selectedByDefault: true,
    },
  ],
  unsupported: [],
  warnings: [],
  ...overrides,
})
const probabilities = (kind: 'semantic' | 'data'): Record<string, number> => kind === 'semantic'
  ? { relevant: 0.82, irrelevant: 0.1, uncertain: 0.08 }
  : { conversionSupported: 0.6, wasteRisk: 0.2, mixed: 0.1, insufficientEvidence: 0.1 }
const decision = <const T extends Record<string, unknown> = Record<never, never>>(kind: 'semantic' | 'data', label: JevLabel, overrides?: T) => ({ ...({
  kind,
  status: 'judged',
  label,
  confidence: 0.82,
  probabilities: probabilities(kind),
  origin: 'model',
  requestedModel: 'jev-1.14.0',
  returnedModel: 'jev-1.14.0-20260101',
  reason: null,
  resultId: 'SYN-RESULT-1',
  judgedAt: '2026-03-11T00:00:00Z',
  usage: { inputTokens: 100, outputTokens: 5 },
  fromCache: false,
} satisfies JevDecision), ...overrides })
const termBody = <const T extends Record<string, unknown> = Record<never, never>>(term: string, overrides?: T) => ({ ...({
  term,
  termKey: term,
  windows: [
    {
      key: 'selected',
      start: '2026-03-05',
      end: '2026-03-10',
      coverage: { state: 'complete', expectedDays: 6, coveredDays: 6, missingDates: [] },
      state: 'present',
      currency: 'USD',
      currencyMixed: false,
      currencyUnknown: false,
      rowCount: 2,
      metrics: {
        impressions: '100',
        clicks: '4',
        cost: '4',
        adOrders: '1',
        adSales: '10',
        ctr: '0.04',
        cvr: '0.25',
        acos: '0.4',
        cpc: '1',
        roas: '2.5',
      },
    },
    {
      key: 'd30',
      start: '2026-01-29',
      end: '2026-02-27',
      coverage: { state: 'partial', expectedDays: 30, coveredDays: 25, missingDates: ['2026-02-01'] },
      state: 'uncovered',
      currency: null,
      currencyMixed: false,
      currencyUnknown: false,
      rowCount: 0,
      metrics: null,
    },
  ],
  exclusions: { otherAsinGroups: 0, unknownAsinGroups: 1 },
  semantic: decision('semantic', 'relevant'),
  data: decision('data', 'conversionSupported'),
} satisfies JevTermResult), ...overrides })
const responseBody = (terms: unknown[], overrides: Record<string, unknown> = {}) => ({
  scope: scope(),
  model: {
    credentialId: 'mc_jev_1',
    channel: 'TypeSafe',
    model: 'jev-1.14.0',
    provider: 'typesafe',
    endpoint: 'https://api.typesafe.ai/v1/systemone',
    requestedModel: 'jev-1.14.0',
  },
  asin: { selected: 'SYN-ASIN-1', resolution: 'auto', choices: ['SYN-ASIN-1'], sourceAccount: 'SYN-A1', adType: 'SP' },
  product: {
    asin: 'SYN-ASIN-1',
    titles: [{ title: 'SYN TITLE', source: 'mart.listings', date: '2026-03-01' }],
    site: { marketId: 'SYN-M1', marketName: 'SYN SHOP', countryCode: 'US', countryKnown: true },
  },
  coverageWarnings: [],
  attribution: {
    associatedGroups: 2,
    associatedCampaigns: 1,
    mixedAsinGroups: 1,
    mixedAsinCampaigns: 1,
    otherAsinGroups: 0,
    unknownAsinGroups: 1,
    mixedAsinWarning: true,
  },
  windows: windows().map(window => ({
    ...window,
    coverage: { state: 'complete', expectedDays: 6, coveredDays: 6, missingDates: [] },
  })),
  terms,
  partial: false,
  persisted: 'saved',
  fee: { state: 'unknown', charged: 'unknown', note: null },
  warnings: [],
  failedCodes: [],
  ...overrides,
})

const flush = async () => {
  for (let index = 0; index < 14; index++) {
    await Promise.resolve()
    await nextTick()
  }
}

const scopes: ReturnType<typeof effectScope>[] = []
let cleanup: (() => void) | null = null
afterEach(() => {
  for (const item of scopes.splice(0)) item.stop()
  cleanup?.()
  cleanup = null
})

describe('JEV search-term judgement', () => {
  it('never calls a provider on mount and only opens options on the explicit action', async () => {
    const stub = stubFetch(call => (call.url.includes('/options') ? jsonResponse(optionsBody()) : jsonResponse(responseBody([]))))
    cleanup = stub.restore
    const scopeRef = ref<JevScopeInput>({
      address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
      adGroupId: null,
      targetFamily: null,
      targetId: null,
      asin: null,
      disabled: false,
    })
    const scopeHandle = effectScope()
    scopes.push(scopeHandle)
    const jev = scopeHandle.run(() => useJevJudgements(() => ({ scope: scopeRef.value, terms: ['Blue Ring'] })))!
    await flush()
    assert.equal(stub.calls.length, 0)
    jev.toggle()
    await flush()
    assert.equal(stub.calls.length, 1)
    assert.equal(jev.state.error, null)
    assert.ok(stub.calls[0]!.url.startsWith('/api/ads/jev/options'))
    assert.equal(jev.state.options?.asin.selectedAsin, 'SYN-ASIN-1')
    assert.equal(jev.state.credentialId, 'mc_jev_1')
  })
  it('parses a strict choices response and keeps per-column confidence/probabilities', async () => {
    const stub = stubFetch(() => jsonResponse(responseBody([termBody('Blue Ring')])))
    cleanup = stub.restore
    const request = {
      address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' as const },
      adGroupId: null,
      targetFamily: null,
      targetId: null,
      asin: 'SYN-ASIN-1',
      credentialId: 'mc_jev_1',
      terms: ['Blue Ring'],
    }
    const response = await judgeJevTerms(request, signal())
    assert.equal(response.terms[0]!.semantic.confidence, 0.82)
    assert.equal(response.terms[0]!.semantic.probabilities?.uncertain, 0.08)
    assert.equal(response.terms[0]!.data.label, 'conversionSupported')
    assert.equal(response.terms[0]!.windows[1]!.state, 'uncovered')
    assert.equal(response.terms[0]!.windows[1]!.metrics, null)
    assert.equal(response.attribution.mixedAsinWarning, true)
    assert.equal(response.fee.state, 'unknown')
    assert.deepEqual(stub.calls[0]!.body, {
      marketId: 'SYN-M1',
      campaignId: 'SYN-C1',
      startDate: '2026-03-05',
      endDate: '2026-03-10',
      adGroupId: null,
      targetFamily: null,
      targetId: null,
      asin: 'SYN-ASIN-1',
      credentialId: 'mc_jev_1',
      terms: ['Blue Ring'],
    })
    assert.equal(JSON.stringify(stub.calls[0]!.body).includes('metrics'), false)
    assert.equal(stub.calls[0]!.url, '/api/ads/jev/judge')
  })

  it('rejects an unknown label, a non-string metric or a confidence outside 0..1', async () => {
    const bad = [
      responseBody([termBody('t', { semantic: decision('semantic', 'relevant', { label: 'wasteRisk' }) })]),
      responseBody([termBody('t', { windows: [{ ...termBody('t').windows[0], metrics: { cost: 4 } }] })]),
      responseBody([termBody('t', { data: decision('data', 'mixed', { confidence: 1.4 }) })]),
      responseBody([termBody('t', { semantic: decision('semantic', 'relevant', { status: 'unknown' }) })]),
    ]
    for (const body of bad) {
      const stub = stubFetch(() => jsonResponse(body))
      cleanup = stub.restore
      await assert.rejects(
        () => judgeJevTerms({ address: {
          marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY',
        }, adGroupId: null, targetFamily: null, targetId: null, asin: 'SYN-ASIN-1', credentialId: 'mc_jev_1', terms: ['t'] }, signal()),
      )
    }
  })

  it('keeps exact spellings, deduplicates and batches at the backend limit', () => {
    const batches = jevBatches([' Blue  Ring ', 'blue ring', 'blue ring', 'ring blue', '  ', '', ...Array.from({ length: 21 }, (_, index) => `term-${index}`)], 10)
    assert.deepEqual(batches[0], ['Blue  Ring', 'blue ring', 'ring blue', 'term-0', 'term-1', 'term-2', 'term-3', 'term-4', 'term-5', 'term-6'])
    assert.equal(batches.length, 3)
    assert.equal(batches.flat().length, 24)
  })

  it('requires an explicit ASIN when several are advertised and never picks the first', async () => {
    const stub = stubFetch(call => call.url.includes('/options')
      ? jsonResponse(optionsBody({
          asin: { state: 'selectionRequired', resolution: null, selectedAsin: null, choices: ['SYN-ASIN-1', 'SYN-ASIN-2'], reason: 'multiple' },
        }))
      : jsonResponse(responseBody([])))
    cleanup = stub.restore
    const scopeRef = ref<JevScopeInput>({
      address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
      adGroupId: null, targetFamily: null, targetId: null, asin: null, disabled: false,
    })
    const scopeHandle = effectScope()
    scopes.push(scopeHandle)
    const jev = scopeHandle.run(() => useJevJudgements(() => ({ scope: scopeRef.value, terms: ['Blue Ring'] })))!
    jev.toggle()
    await flush()
    assert.equal(jev.state.selectedAsin, null)
    const before = stub.calls.length
    await jev.judge()
    assert.equal(stub.calls.length, before)
    assert.equal(jev.state.errorCode, 'jevAsinRequired')
  })

  it('judges the page in sequential bounded batches and shows progress without trimming', async () => {
    const terms = Array.from({ length: 23 }, (_, index) => `term-${index}`)
    const stub = stubFetch(call => {
      if (call.url.includes('/options')) return jsonResponse(optionsBody())
      const body = call.body as { terms: string[] }
      return jsonResponse(responseBody(body.terms.map(term => termBody(term))))
    })
    cleanup = stub.restore
    const scopeHandle = effectScope()
    scopes.push(scopeHandle)
    const jev = scopeHandle.run(() => useJevJudgements(() => ({
      scope: {
        address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
        adGroupId: null, targetFamily: null, targetId: null, asin: null, disabled: false,
      },
      terms,
    })))!
    jev.toggle()
    await flush()
    await jev.judge()
    await flush()
    const judgeCalls = stub.calls.filter(call => call.url.endsWith('/judge'))
    assert.equal(judgeCalls.length, 3)
    assert.deepEqual((judgeCalls[0]!.body as { terms: string[] }).terms.length, 10)
    assert.deepEqual((judgeCalls[2]!.body as { terms: string[] }).terms.length, 3)
    assert.equal(Object.keys(jev.state.results).length, 23)
    assert.equal(jev.state.progress.done, 3)
    assert.equal(jev.state.progress.total, 3)
    assert.equal(stub.calls.some(call => call.url.includes('/lookup')), false)
  })

  it('stops the remaining batches after a partial or failed batch', async () => {
    const terms = Array.from({ length: 25 }, (_, index) => `term-${index}`)
    let judgeCalls = 0
    const stub = stubFetch(call => {
      if (call.url.includes('/options')) return jsonResponse(optionsBody())
      judgeCalls++
      const body = call.body as { terms: string[] }
      const termsOut = body.terms.map((term, index) =>
        index === 0
          ? termBody(term, { semantic: decision('semantic', 'uncertain', { status: 'failed', label: null, confidence: null, origin: 'malformed', reason: 'malformed' }) })
          : termBody(term))
      return jsonResponse(responseBody(termsOut, { partial: true, failedCodes: [{ term: body.terms[0], kind: 'semantic', code: 'malformed' }] }))
    })
    cleanup = stub.restore
    const scopeHandle = effectScope()
    scopes.push(scopeHandle)
    const jev = scopeHandle.run(() => useJevJudgements(() => ({
      scope: {
        address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
        adGroupId: null, targetFamily: null, targetId: null, asin: null, disabled: false,
      },
      terms,
    })))!
    jev.toggle()
    await flush()
    await jev.judge()
    await flush()
    assert.equal(judgeCalls, 1)
    assert.ok(jev.state.stopped)
    assert.equal(jev.state.results['term-0']!.semantic.status, 'failed')
    assert.equal(jev.state.error, 'malformed')
    assert.equal(jev.state.errorCode, 'malformed')
  })

  it('reads cached decisions without any judge call and flags them as cache results', async () => {
    const stub = stubFetch(call => {
      if (call.url.includes('/options')) return jsonResponse(optionsBody())
      return jsonResponse(responseBody([
        termBody('Blue Ring', {
          semantic: decision('semantic', 'relevant', { status: 'cached', origin: 'cache', fromCache: true }),
          data: decision('data', 'insufficientEvidence', { status: 'cached', origin: 'cache', fromCache: true }),
        }),
      ], { persisted: 'notRequested' }))
    })
    cleanup = stub.restore
    const scopeHandle = effectScope()
    scopes.push(scopeHandle)
    const jev = scopeHandle.run(() => useJevJudgements(() => ({
      scope: {
        address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
        adGroupId: null, targetFamily: null, targetId: null, asin: null, disabled: false,
      },
      terms: ['Blue Ring'],
    })))!
    jev.toggle()
    await flush()
    await jev.lookup()
    await flush()
    assert.equal(stub.calls.filter(call => call.url.endsWith('/judge')).length, 0)
    assert.equal(jev.state.results['Blue Ring']!.semantic.fromCache, true)
    assert.equal(jev.state.results['Blue Ring']!.data.label, 'insufficientEvidence')
  })

  it('shows the previous backend as not enabled instead of fake results', async () => {
    const stub = stubFetch(() => jsonResponse({ title: 'Not Found' }, 404))
    cleanup = stub.restore
    const scopeHandle = effectScope()
    scopes.push(scopeHandle)
    const jev = scopeHandle.run(() => useJevJudgements(() => ({
      scope: {
        address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
        adGroupId: null, targetFamily: null, targetId: null, asin: null, disabled: false,
      },
      terms: ['Blue Ring'],
    })))!
    jev.toggle()
    await flush()
    assert.equal(jev.state.errorCode, 'jevNotEnabled')
    assert.ok(jev.state.error)
    assert.equal(Object.keys(jev.state.results).length, 0)
  })

  it('ignores late responses and clears results after a scope change', async () => {
    const pending: { release?: () => void } = {}
    const stub = stubFetch(call => {
      if (call.url.includes('/options')) return jsonResponse(optionsBody())
      return new Promise<Response>(resolve => {
        pending.release = () => resolve(jsonResponse(responseBody([termBody('Blue Ring')])))
      })
    })
    cleanup = stub.restore
    const scopeRef = ref<JevScopeInput>({
      address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
      adGroupId: null, targetFamily: null, targetId: null, asin: null, disabled: false,
    })
    const scopeHandle = effectScope()
    scopes.push(scopeHandle)
    const jev = scopeHandle.run(() => useJevJudgements(() => ({ scope: scopeRef.value, terms: ['Blue Ring'] })))!
    jev.toggle()
    await flush()
    const running = jev.judge()
    await flush()
    assert.ok(jev.busy())
    scopeRef.value = { ...scopeRef.value, address: { ...scopeRef.value.address, endDate: '2026-03-09' } }
    await flush()
    assert.ok(pending.release); pending.release()
    await running
    await flush()
    assert.equal(Object.keys(jev.state.results).length, 0)
    assert.equal(stub.calls.filter(call => call.url.endsWith('/judge')).length, 1)
  })

  it('aborts an in-flight request with stop and keeps what already arrived', async () => {
    const stub = stubFetch(call => {
      if (call.url.includes('/options')) return jsonResponse(optionsBody())
      return hangingResponse()
    })
    cleanup = stub.restore
    const scopeHandle = effectScope()
    scopes.push(scopeHandle)
    const jev = scopeHandle.run(() => useJevJudgements(() => ({
      scope: {
        address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
        adGroupId: null, targetFamily: null, targetId: null, asin: null, disabled: false,
      },
      terms: ['Blue Ring'],
    })))!
    jev.toggle()
    await flush()
    const running = jev.judge()
    await flush()
    assert.equal(jev.busy(), true)
    jev.stop()
    await running
    assert.equal(jev.busy(), false)
    assert.ok(jev.state.stopped)
  })

  it('disables judgement while the report is stale', async () => {
    const stub = stubFetch(() => jsonResponse(optionsBody()))
    cleanup = stub.restore
    const scopeHandle = effectScope()
    scopes.push(scopeHandle)
    const jev = scopeHandle.run(() => useJevJudgements(() => ({
      scope: {
        address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
        adGroupId: null, targetFamily: null, targetId: null, asin: null, disabled: true,
      },
      terms: ['Blue Ring'],
    })))!
    jev.toggle()
    await flush()
    assert.equal(stub.calls.length, 0)
    await jev.judge()
    assert.equal(stub.calls.length, 0)
    assert.equal(jev.state.errorCode, 'stale')
  })

  it('reads options with the exact scope and never sends a key or a title', async () => {
    const stub = stubFetch(() => jsonResponse(optionsBody({
      scope: scope({ adGroupId: 'SYN-G1', targetFamily: 'productTarget', targetId: 'SYN-T1' }),
    })))
    cleanup = stub.restore
    await fetchJevOptions({
      address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
      adGroupId: 'SYN-G1',
      targetFamily: 'productTarget',
      targetId: 'SYN-T1',
      asin: 'SYN-ASIN-1',
      credentialId: null,
      terms: [],
    }, signal())
    const url = stub.calls[0]!.url
    assert.ok(url.includes('adGroupId=SYN-G1'))
    assert.ok(url.includes('targetFamily=productTarget'))
    assert.ok(url.includes('targetId=SYN-T1'))
    assert.equal(url.includes('key'), false)
    assert.equal(stub.calls[0]!.method, 'GET')
  })

  it('accepts implemented and pending model-settings states and rejects an unknown one', () => {
    const credential = {
      id: 'mc_jev_1', priority: 1, purpose: 'jev', channel: 'TypeSafe', baseUrl: 'https://api.typesafe.ai/v1',
      model: 'jev-1.14.0', secretHint: '****1234', enabled: true,
    }
    assert.equal(parseModelSettings({ translation: [], jev: [credential], jevStatus: 'implemented' }).jevStatus, 'implemented')
    assert.equal(parseModelSettings({ translation: [], jev: [credential], jevStatus: 'pending' }).jevStatus, 'pending')
    assert.throws(() => parseModelSettings({ translation: [], jev: [credential], jevStatus: 'connected' }))
  })

  it('rejects a response for another scope, ASIN, credential or term set instead of merging it', async () => {
    const base = {
      address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' as const },
      adGroupId: null, targetFamily: null, targetId: null, asin: 'SYN-ASIN-1', credentialId: 'mc_jev_1',
      terms: ['Blue Ring'],
    }
    const bodies: unknown[] = [
      responseBody([termBody('Blue Ring')], { scope: scope({ campaignId: 'SYN-OTHER' }) }),
      responseBody([termBody('Blue Ring')], {
        asin: { selected: 'SYN-ASIN-2', resolution: 'explicit', choices: ['SYN-ASIN-1', 'SYN-ASIN-2'], sourceAccount: 'SYN-A1', adType: 'SP' },
      }),
      responseBody([termBody('Blue Ring')], {
        model: { credentialId: 'mc_jev_other', channel: 'TypeSafe', model: 'jev-1.14.0', provider: 'typesafe', endpoint: 'x', requestedModel: 'jev-1.14.0' },
      }),
      responseBody([termBody('Blue Ring'), termBody('Blue Ring')]),
      responseBody([termBody('blue ring')]),
      responseBody([]),
    ]
    for (const body of bodies) {
      const stub = stubFetch(() => jsonResponse(body))
      cleanup = stub.restore
      await assert.rejects(() => judgeJevTerms(base, signal()))
    }
  })

  it('clears and invalidates results on an ASIN/model change and never mixes batches of two ASINs', async () => {
    const bodies: Array<{ terms: string[]; asin: string | null }> = []
    const pending: { release?: () => void } = {}
    const stub = stubFetch(call => {
      if (call.url.includes('/options')) {
        return jsonResponse(optionsBody({
          asin: { state: 'selectionRequired', resolution: null, selectedAsin: null, choices: ['SYN-ASIN-1', 'SYN-ASIN-2'], reason: 'multiple' },
        }))
      }
      const body = call.body as { terms: string[]; asin: string | null }
      bodies.push({ terms: body.terms, asin: body.asin })
      if (bodies.length === 1) {
        return new Promise<Response>(resolve => {
          pending.release = () => resolve(jsonResponse(responseBody(body.terms.map(term => termBody(term)))))
        })
      }
      return jsonResponse(responseBody(body.terms.map(term => termBody(term, {
        semantic: decision('semantic', 'relevant', { status: 'failed', label: null, confidence: null, probabilities: null, origin: 'malformed' }),
      })), { partial: true }))
    })
    cleanup = stub.restore
    const terms = Array.from({ length: 12 }, (_, index) => `term-${index}`)
    const scopeHandle = effectScope()
    scopes.push(scopeHandle)
    const jev = scopeHandle.run(() => useJevJudgements(() => ({
      scope: {
        address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
        adGroupId: null, targetFamily: null, targetId: null, asin: null, disabled: false,
      },
      terms,
    })))!
    jev.toggle()
    await flush()
    jev.selectAsin('SYN-ASIN-1')
    const running = jev.judge()
    await flush()
    assert.equal(jev.busy(), true)
    jev.selectAsin('SYN-ASIN-2')
    assert.equal(jev.busy(), false)
    assert.equal(Object.keys(jev.state.results).length, 0)
    assert.ok(pending.release); pending.release()
    await running
    await flush()
    // The first (aborted) run must not have merged anything, and no further batch was sent with the new ASIN.
    assert.equal(Object.keys(jev.state.results).length, 0)
    assert.equal(bodies.every(call => call.asin === 'SYN-ASIN-1'), true)
  })

  it('clears the internal selection when the page ASIN changes and aborts on dispose', async () => {
    const stub = stubFetch(call => (call.url.includes('/options') ? jsonResponse(optionsBody()) : hangingResponse()))
    cleanup = stub.restore
    const scopeRef = ref<JevScopeInput>({
      address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
      adGroupId: null, targetFamily: null, targetId: null, asin: 'SYN-ASIN-1', disabled: false,
    })
    const scopeHandle = effectScope()
    scopes.push(scopeHandle)
    const jev = scopeHandle.run(() => useJevJudgements(() => ({ scope: scopeRef.value, terms: ['Blue Ring'] })))!
    jev.toggle()
    await flush()
    assert.equal(jev.state.selectedAsin, 'SYN-ASIN-1')
    const running = jev.judge()
    await flush()
    scopeRef.value = { ...scopeRef.value, asin: 'SYN-ASIN-2', address: { ...scopeRef.value.address, campaignId: 'SYN-C2' } }
    await flush()
    assert.equal(jev.state.selectedAsin, null)
    assert.equal(jev.state.credentialId, null)
    assert.equal(Object.keys(jev.state.results).length, 0)
    scopeHandle.stop()
    await running
    assert.equal(jev.busy(), false)
  })

  it('gives the paid judge request a finite timeout that covers two provider calls', () => {
    assert.equal(JUDGE_TIMEOUT_MS, 120_000)
    const http = readFileSync('src/api/http.ts', 'utf8')
    assert.ok(http.includes('timeoutMs?: number'))
    const api = readFileSync('src/api/jevJudgement.ts', 'utf8')
    assert.ok(api.includes('timeoutMs: JUDGE_TIMEOUT_MS'))
  })

  it('aggregates a column against EVERY requested spelling, never only the returned ones', () => {
    const results = (entries: Record<string, 'relevant' | 'uncertain' | null>) =>
      Object.fromEntries(Object.entries(entries).map(([term, label]) => [term, termBody(term, {
        semantic: decision('semantic', label ?? 'uncertain', {
          status: label === null ? 'failed' : 'judged', label, confidence: label === null ? null : 0.8,
          probabilities: label === null ? null : { relevant: 0.8, irrelevant: 0.1, uncertain: 0.1 },
        }),
      })]))
    const oneOfTwo = summarizeJevCell(['Blue Ring', 'blue ring'], results({ 'Blue Ring': 'relevant' }), 'semantic')
    assert.equal(oneOfTwo.common, null)
    assert.equal(oneOfTwo.pending.length, 1)
    assert.equal(oneOfTwo.status, 'partial')
    const allMissing = summarizeJevCell(['Blue Ring', 'blue ring'], {}, 'semantic')
    assert.equal(allMissing.common, null)
    assert.equal(allMissing.status, 'pending')
    assert.equal(allMissing.pending.length, 2)
    const failed = summarizeJevCell(['Blue Ring', 'blue ring'], results({ 'Blue Ring': null, 'blue ring': null }), 'semantic')
    assert.equal(failed.status, 'failed')
    assert.equal(failed.differs, false)
    const agree = summarizeJevCell(['Blue Ring', 'blue ring'], results({ 'Blue Ring': 'relevant', 'blue ring': 'relevant' }), 'semantic')
    assert.equal(agree.common, 'relevant')
    assert.equal(agree.status, 'agree')
    const disagree = summarizeJevCell(['Blue Ring', 'blue ring'], results({ 'Blue Ring': 'relevant', 'blue ring': 'uncertain' }), 'semantic')
    assert.equal(disagree.common, null)
    assert.equal(disagree.differs, true)
    assert.equal(disagree.status, 'disagree')
  })

  it('keeps a read-only cache miss as not judged instead of calling it a failure', () => {
    const semantic = (status: 'missing' | 'failed' | 'gated', label: JevLabel | null) =>
      decision('semantic', label ?? 'uncertain', {
        status,
        label,
        confidence: null,
        probabilities: null,
        origin: status === 'failed' ? 'malformed' : status === 'gated' ? 'noTitleEvidence' : 'cache',
        reason: status === 'failed' ? 'malformed' : null,
        resultId: status === 'missing' ? null : 'SYN-RESULT-1',
        judgedAt: status === 'missing' ? null : '2026-03-11T00:00:00Z',
        usage: status === 'missing' ? null : { inputTokens: 100, outputTokens: 5 },
        fromCache: false,
      })
    const terms = ['Blue Ring', 'blue ring']
    const miss = (term: string) => termBody(term, { semantic: semantic('missing', null) })
    const failed = (term: string) => termBody(term, { semantic: semantic('failed', null) })

    // A never-judged row: lookup returned every spelling with status missing and no label.
    const allMissing = summarizeJevCell(terms, Object.fromEntries(terms.map(term => [term, miss(term)])), 'semantic')
    assert.equal(allMissing.status, 'pending')
    assert.equal(allMissing.common, null)
    assert.deepEqual(allMissing.pending, [])
    assert.deepEqual(allMissing.unjudged, terms)
    assert.deepEqual(allMissing.failed, [])

    // A real failure beside a spelling that was never judged stays partial and names the failed spelling.
    const mixed = summarizeJevCell(terms, { 'Blue Ring': failed('Blue Ring'), 'blue ring': miss('blue ring') }, 'semantic')
    assert.equal(mixed.status, 'partial')
    assert.equal(mixed.common, null)
    assert.deepEqual(mixed.failed, ['Blue Ring'])
    assert.deepEqual(mixed.unjudged, terms)

    // Every returned decision really failed: that is a failure, not "different conclusions".
    const allFailed = summarizeJevCell(terms, Object.fromEntries(terms.map(term => [term, failed(term)])), 'semantic')
    assert.equal(allFailed.status, 'failed')
    assert.equal(allFailed.differs, false)
    assert.deepEqual(allFailed.failed, terms)
    assert.deepEqual(allFailed.unjudged, terms)

    // One judged spelling beside one failure is partially judged, never a common label.
    const judgedPlusFailed = summarizeJevCell(terms, { 'Blue Ring': termBody('Blue Ring'), 'blue ring': failed('blue ring') }, 'semantic')
    assert.equal(judgedPlusFailed.status, 'partial')
    assert.equal(judgedPlusFailed.common, null)
    assert.deepEqual(judgedPlusFailed.failed, ['blue ring'])

    // A code-gated label is a real conclusion: the existing common/agree behaviour is unchanged.
    const gated = summarizeJevCell(['Blue Ring'], { 'Blue Ring': termBody('Blue Ring', { semantic: semantic('gated', 'relevant') }) }, 'semantic')
    assert.equal(gated.status, 'agree')
    assert.equal(gated.common, 'relevant')
    assert.deepEqual(gated.failed, [])
    assert.deepEqual(gated.unjudged, [])
  })

  it('shows the pending JEV state of an older backend as configuration-only', () => {
    const view = readFileSync('src/views/modelSettings/ModelSettingsView.vue', 'utf8')
    assert.ok(view.includes("settings?.jevStatus === 'pending'"))
    assert.ok(view.includes("t('models.jevStatusPending')"))
    assert.ok(view.includes("t('models.jevNotePending')"))
    const en = readFileSync('src/i18n/en.models.ts', 'utf8')
    const zh = readFileSync('src/i18n/zh-CN.models.ts', 'utf8')
    for (const key of ["'models.jevStatusPending'", "'models.jevNotePending'"]) {
      assert.ok(en.includes(key) && zh.includes(key))
    }
  })

  it('wires two JEV columns and the shared evidence cell into both search-term tables', () => {
    const read = (path: string): string => readFileSync(path, 'utf8')
    const searchTerms = read('src/views/advertising/detail/SearchTermsPanel.vue')
    assert.ok(searchTerms.includes("t('jev.column.semantic')") && searchTerms.includes("t('jev.column.data')"))
    assert.ok(searchTerms.includes('<JevJudgementCell kind="semantic"') && searchTerms.includes('<JevJudgementCell kind="data"'))
    assert.ok(searchTerms.includes('row.spellings.map((spelling) => spelling.query)'))
    assert.ok(searchTerms.includes('const emptyColspan = computed(() => 7 + totalCols.value)'))
    assert.ok(searchTerms.includes('colspan="7"'))
    assert.ok(searchTerms.includes('<JevJudgementBar'))
    assert.ok(searchTerms.includes("t('jev.error.stale')"))

    const globalPanel = read('src/views/advertising/detail/GlobalPanel.vue')
    assert.ok(globalPanel.includes(`v-if="mode === 'campaignTerms' && !cumulativeOn" scope="col" rowspan="2"`))
    assert.ok(globalPanel.includes("t('jev.column.semantic')") && globalPanel.includes("t('jev.column.data')"))
    assert.ok(globalPanel.includes('<JevJudgementCell kind="semantic"'))
    assert.ok(globalPanel.includes(':colspan="termColumns"') && globalPanel.includes("mode.value === 'campaignTerms' ? 5 : 3"))
    assert.ok(globalPanel.includes(':disabled="stale || !resolved"'))
  })
})

it('distinguishes an unsent column from a provider failure, including the older backend response', () => {
  for (const status of ['missing', 'failed'] as const) {
    const result = termBody('Blue Ring', {
      data: decision('data', 'mixed', {
        status, label: null, confidence: null, probabilities: null,
        origin: 'notAttempted', reason: 'The previous column failed; no request sent.',
      }),
    })
    const summary = summarizeJevCell(['Blue Ring'], { 'Blue Ring': result }, 'data')
    assert.equal(summary.status, 'notAttempted')
    assert.deepEqual(summary.failed, [])
    assert.deepEqual(summary.notAttempted, ['Blue Ring'])
  }
})

it('shows the single decision confidence inline as label(NN%) and never invents one', async () => {
  const result = (term: string, overrides?: Record<string, unknown>): JevTermResult => termBody(term, overrides) as unknown as JevTermResult
  const text = async (kind: 'semantic' | 'data', terms: string[], results: Record<string, JevTermResult>): Promise<string> =>
    (await renderToString(createSSRApp(JevJudgementCell, { kind, terms, results }))).replace(/<[^>]+>/g, '')

  const semantic = await text('semantic', ['Blue Ring'], { 'Blue Ring': result('Blue Ring') })
  assert.ok(semantic.includes('相关(82%)'), semantic)
  assert.equal(semantic.includes('置信度 82%'), false, 'no separate confidence line')
  const data = await text('data', ['Blue Ring'], { 'Blue Ring': result('Blue Ring', { data: decision('data', 'wasteRisk', { confidence: 0.41 }) }) })
  assert.ok(data.includes('浪费风险(41%)'), data)
  const irrelevant = await text('semantic', ['Blue Ring'], { 'Blue Ring': result('Blue Ring', { semantic: decision('semantic', 'irrelevant', { confidence: 0.56 }) }) })
  assert.ok(irrelevant.includes('不相关(56%)'), irrelevant)

  const nullConfidence = await text('semantic', ['Blue Ring'], { 'Blue Ring': result('Blue Ring', { semantic: decision('semantic', 'relevant', { confidence: null }) }) })
  assert.equal(/相关\(/.test(nullConfidence), false, 'null confidence is not fabricated')
  const gated = await text('data', ['Blue Ring'], { 'Blue Ring': result('Blue Ring', { data: decision('data', 'insufficientEvidence', { status: 'gated', origin: 'rule', confidence: 0.9 }) }) })
  assert.equal(/证据不足\(/.test(gated), false, 'a code-gated rule result carries no model confidence')
  const several = await text('semantic', ['Blue Ring', 'blue ring'], { 'Blue Ring': result('Blue Ring'), 'blue ring': result('blue ring') })
  assert.equal(/相关\(/.test(several), false, 'aggregated spellings show no single confidence')
  assert.ok(several.includes('相关'))
})

it('accepts the saved Emrank commandcode model and does not tell existing users to add duplicate keys', async () => {
  const body = optionsBody({
    models: [{ credentialId: 'mc_emrank_saved', channel: 'Emrank', model: 'commandcode/jev-1.14.0',
      provider: 'emrank', endpoint: 'https://emrank.tech/v1/decisions', priority: 3, selectedByDefault: true }],
  })
  const stub = stubFetch(() => jsonResponse(body))
  cleanup = stub.restore
  const parsed = await fetchJevOptions({
    address: { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-03-05', endDate: '2026-03-10', displayCurrency: 'CNY' },
    adGroupId: null, targetFamily: null, targetId: null, asin: 'SYN-ASIN-1', credentialId: null, terms: [],
  }, signal())
  assert.equal(parsed.available, true)
  assert.equal(parsed.models[0]?.model, 'commandcode/jev-1.14.0')
  assert.equal(parsed.models[0]?.selectedByDefault, true)
  for (const locale of ['zh-CN', 'en']) {
    const text = readFileSync(`src/i18n/${locale}.jev.ts`, 'utf8')
    assert.ok(text.includes(locale === 'zh-CN' ? '已有配置请检查启用状态、基址和模型名' : 'Check the enabled state, base URL and model name of existing entries'))
    assert.equal(text.includes(locale === 'zh-CN' ? '请到设置页添加 Emrank 配置' : 'Add an Emrank configuration in settings.'), false)
  }
})
