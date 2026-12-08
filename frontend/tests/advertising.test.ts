import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import {
  fetchCampaignDetail,
  fetchCampaigns,
  fetchDetailSubset,
  fetchTermItems,
  parseSimulationResponse,
  runSimulation,
} from '../src/api/advertising'
import { ApiError } from '../src/api/http'
import type {
  AdsCampaignListRequest,
  CampaignDetailAddress,
  DetailSubsetRequest,
  SimulationRequest,
  TermItemsRequest,
} from '../src/types/advertising'
import { itemBody, jsonResponse, listBody, metaFields, missing, present, stubFetch, syntheticIdentity, zero } from './helpers'

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

const signal = (): AbortSignal => new AbortController().signal

function listRequest(overrides: Partial<AdsCampaignListRequest> = {}): AdsCampaignListRequest {
  return {
    displayCurrency: 'original', asinText: '', skuText: '',
    adType: 'all',
    campaignState: 'all',
    targetingMode: 'all',
    preset: 'custom',
    startDate: '2026-01-01',
    endDate: '2026-01-31',
    shopIds: [],
    siteIds: [],
    campaignText: '',
    campaignIds: [],
    portfolioIds: [],
    ownerIds: [],
    comparisonEnabled: true,
    sort: { field: 'cost', direction: 'desc' },
    page: 1,
    pageSize: 50,
    ...overrides,
  }
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (caught) {
    assert.ok(caught instanceof ApiError)
    return caught
  }
  throw new Error('expected failure')
}

describe('campaign list adapter (AC-ADV-04..09, AC-ADV-16/17)', () => {
  const request = listRequest()
  const comparisonPresent = { current: '10.00', previous: '8.00', baselineState: 'present', absoluteChange: '2.00', relativeChange: '0.25' }
  const comparisonMissing = { current: '10.00', previous: null, baselineState: 'missing', absoluteChange: null, relativeChange: null }
  const row = {
    identity: syntheticIdentity(),
    metrics: { cost: present('10.00'), acos: missing(), clicks: zero() },
    comparison: { cost: comparisonPresent, clicks: comparisonMissing },
  }
  const body = listBody([row], request, {
    count: 120,
    totals: [{ currency: 'USD', metrics: { cost: present('1000.00'), dailyBudget: present('50.00') }, comparison: null }],
    comparison: {
      enabled: true,
      currentPeriod: { start: '2026-01-01', end: '2026-01-31' },
      previousPeriod: { start: '2025-12-01', end: '2025-12-31' },
      unavailableReason: null,
    },
  })

  it('posts the full applied request and returns rows, full-scope totals and count separately', async () => {
    const stub = stubFetch(() => jsonResponse(body))
    restore = stub.restore
    const result = await fetchCampaigns(request, signal())
    assert.equal(stub.calls[0]?.method, 'POST')
    assert.ok(stub.calls[0]?.url.endsWith('/ads/campaigns/query'))
    assert.deepEqual(stub.calls[0]?.body, request)
    assert.equal(result.count, 120)
    assert.equal(result.rows.length, 1)
    assert.equal(result.totals?.[0]?.metrics.cost?.value, '1000.00')
    assert.equal(result.comparison?.previousPeriod?.start, '2025-12-01')
  })

  it('keeps missing, zero and present metric states distinct', async () => {
    const stub = stubFetch(() => jsonResponse(body))
    restore = stub.restore
    const result = await fetchCampaigns(request, signal())
    const metrics = result.rows[0]?.metrics
    assert.equal(metrics?.acos?.state, 'missing')
    assert.equal(metrics?.acos?.value, null)
    assert.equal(metrics?.clicks?.state, 'zero')
    assert.equal(metrics?.cost?.state, 'present')
    // A metric key that the source does not provide stays absent (rendered as "Not provided").
    assert.equal('impressions' in (metrics ?? {}), false)
  })

  it('keeps a missing baseline distinct from a zero baseline', async () => {
    const stub = stubFetch(() => jsonResponse(body))
    restore = stub.restore
    const result = await fetchCampaigns(request, signal())
    assert.equal(result.rows[0]?.comparison?.clicks?.baselineState, 'missing')
    assert.equal(result.rows[0]?.comparison?.clicks?.absoluteChange, null)
    assert.equal(result.rows[0]?.comparison?.cost?.relativeChange, '0.25')
  })

  it('returns the server echo (not the client request) as provenance', async () => {
    const stub = stubFetch(() => jsonResponse({ ...body, queryEcho: { ...request, startDate: '2026-01-02' } }))
    restore = stub.restore
    const result = await fetchCampaigns(request, signal())
    assert.equal(result.queryEcho.startDate, '2026-01-02')
  })

  it('rejects a response without queryEcho instead of inventing one', async () => {
    const stub = stubFetch(() => jsonResponse({ ...body, queryEcho: undefined }))
    restore = stub.restore
    const error = await failure(fetchCampaigns(request, signal()))
    assert.equal(error.kind, 'invalid')
  })

  it('rejects an unknown ad type and a decimal sent as a JS number', async () => {
    const badType = { ...row, identity: syntheticIdentity({ adType: 'XX' }) }
    let stub = stubFetch(() => jsonResponse(listBody([badType], request)))
    assert.equal((await failure(fetchCampaigns(request, signal()))).kind, 'invalid')
    stub.restore()
    const badNumber = { ...row, metrics: { cost: { value: 10, state: 'present' } } }
    stub = stubFetch(() => jsonResponse(listBody([badNumber], request)))
    restore = stub.restore
    assert.equal((await failure(fetchCampaigns(request, signal()))).kind, 'invalid')
  })

  it('surfaces an unavailable backend as an explicit state, never data', async () => {
    const stub = stubFetch(() => jsonResponse({ unavailableReason: 'not integrated yet' }, 503))
    restore = stub.restore
    const error = await failure(fetchCampaigns(request, signal()))
    assert.equal(error.kind, 'unavailable')
    assert.equal(error.reason, 'not integrated yet')
  })

  it('passes through a partial response with its warnings', async () => {
    const partial = listBody([row], request, {
      completeness: 'partial',
      warnings: ['one day missing'],
      coverage: { expected: { start: '2026-01-01', end: '2026-01-31' }, coveredDays: 30, expectedDays: 31, missingDates: ['2026-01-15'], sources: [] },
    })
    const stub = stubFetch(() => jsonResponse(partial))
    restore = stub.restore
    const result = await fetchCampaigns(request, signal())
    assert.equal(result.completeness, 'partial')
    assert.deepEqual(result.coverage?.missingDates, ['2026-01-15'])
  })
})

describe('campaign detail and subsets (AC-ADV-20..31)', () => {
  const address: CampaignDetailAddress = { marketId: 'SYN-M1', campaignId: 'SYN-C1', startDate: '2026-01-01', endDate: '2026-01-31', displayCurrency: 'original' }

  it('requests the durable address with market, campaign, dates and explicit money presentation', async () => {
    const stub = stubFetch(() => jsonResponse(itemBody({ identity: syntheticIdentity(), overview: null }, address)))
    restore = stub.restore
    const result = await fetchCampaignDetail(address, signal())
    const url = stub.calls[0]?.url ?? ''
    assert.ok(url.includes('/ads/campaigns/SYN-M1/SYN-C1'))
    assert.ok(url.includes('startDate=2026-01-01'))
    assert.ok(url.includes('endDate=2026-01-31'))
    assert.deepEqual([...new URL(url, 'https://synthetic.invalid').searchParams.entries()].sort(), [['displayCurrency', 'original'], ['endDate', '2026-01-31'], ['startDate', '2026-01-01']])
    assert.equal(result.item?.identity.campaignId, 'SYN-C1')
  })

  it('narrows subsets by stable IDs only', async () => {
    const req: DetailSubsetRequest = { address, adGroupId: 'SYN-G1', targetId: 'SYN-T9', sort: null, page: 2, pageSize: 25 }
    const stub = stubFetch(() => jsonResponse(listBody([], req, { page: 2, pageSize: 25 })))
    restore = stub.restore
    await fetchDetailSubset('products', req, signal())
    const url = stub.calls[0]?.url ?? ''
    assert.ok(url.includes('adGroupId=SYN-G1'))
    assert.ok(url.includes('targetId=SYN-T9'))
    assert.ok(url.includes('/products?'))
  })

  it('parses product state and ad-group state as separate fields, with parent override provenance', async () => {
    const status = (stateCode: string, overridden: boolean) => ({
      stateCode,
      deliveryStatus: 'budgetExhausted',
      observedAt: '2026-01-05T00:00:00Z',
      source: 'synthetic',
      overriddenByParent: overridden,
      parentStateCode: overridden ? 'paused' : null,
      parentObservedAt: overridden ? '2026-01-06T00:00:00Z' : null,
    })
    const req: DetailSubsetRequest = { address, adGroupId: null, targetId: null, sort: null, page: 1, pageSize: 50 }
    const productRow = {
      productAdId: null,
      asin: 'SYN-ASIN',
      sku: null,
      adGroupId: 'SYN-G1',
      adGroupName: null,
      productState: status('enabled', true),
      adGroupState: status('paused', false),
      metrics: {},
    }
    const stub = stubFetch(() => jsonResponse(listBody([productRow], req)))
    restore = stub.restore
    const result = await fetchDetailSubset('products', req, signal())
    const parsed = result.rows[0]
    assert.equal(parsed?.productState.stateCode, 'enabled')
    assert.equal(parsed?.productState.overriddenByParent, true)
    assert.equal(parsed?.productState.parentStateCode, 'paused')
    assert.equal(parsed?.adGroupState.stateCode, 'paused')
    assert.equal(parsed?.productAdId, null)
  })

  it('keeps unknown delivery status as null (not invented)', async () => {
    const req: DetailSubsetRequest = { address, adGroupId: null, targetId: null, sort: null, page: 1, pageSize: 50 }
    const stub = stubFetch(() =>
      jsonResponse(listBody([{ adGroupId: 'SYN-G1', name: 'Group', state: { stateCode: null, deliveryStatus: null }, metrics: {} }], req)),
    )
    restore = stub.restore
    const result = await fetchDetailSubset('adGroups', req, signal())
    assert.equal(result.rows[0]?.state.stateCode, null)
    assert.equal(result.rows[0]?.state.deliveryStatus, null)
    assert.equal(result.rows[0]?.state.overriddenByParent, false)
  })
})

describe('term items (AC-ADV-32..37)', () => {
  const req: TermItemsRequest = {
    displayCurrency: 'original',
    preset: 'custom',
    startDate: '2026-01-01',
    endDate: '2026-01-31',
    shopIds: [],
    siteIds: [],
    marketId: 'SYN-M1',
    campaignId: 'SYN-C1',
    keywordText: '',
    kind: 'searchTerms',
    groupKey: null,
    sort: null,
    page: 1,
    pageSize: 50,
  }
  const item = (overrides: Record<string, unknown> = {}) => ({
    itemKey: 'SYN-K1',
    kind: 'searchTerms',
    text: 'synthetic term',
    origin: 'automatic',
    sourceFamily: 'productTarget',
    matchType: null,
    campaignId: 'SYN-C1',
    campaignName: null,
    adGroupId: null,
    adGroupName: null,
    groupKey: 'SYN-C1:-',
    targetId: null,
    relationToCurrent: 'related',
    metrics: { cost: present('1.00') },
    related: { relatedCampaignCount: 3, relatedMetrics: { cost: present('4.00') } },
    sourceDetail: { reportDate: '2026-01-02', note: null },
    ...overrides,
  })

  it('preserves origin, source family, missing target id, relation and source detail', async () => {
    const stub = stubFetch(() => jsonResponse(listBody([item()], req)))
    restore = stub.restore
    const result = await fetchTermItems(req, signal())
    const parsed = result.rows[0]
    assert.equal(parsed?.origin, 'automatic')
    assert.equal(parsed?.sourceFamily, 'productTarget')
    assert.equal(parsed?.targetId, null)
    assert.equal(parsed?.relationToCurrent, 'related')
    assert.equal(parsed?.related?.relatedCampaignCount, 3)
    assert.equal(parsed?.sourceDetail.note, null)
  })

  it('rejects an item with an unknown source family', async () => {
    const stub = stubFetch(() => jsonResponse(listBody([item({ sourceFamily: 'other' })], req)))
    restore = stub.restore
    assert.equal((await failure(fetchTermItems(req, signal()))).kind, 'invalid')
  })
})

describe('read-only simulations (AC-ADV-41..49)', () => {
  const sim = (overrides: Partial<SimulationRequest> = {}): SimulationRequest => ({
    simulationType: 'batchTargetRemoval',
    scope: { startDate: '2026-01-01', endDate: '2026-01-31', shopIds: [], siteIds: [] },
    marketId: 'SYN-M1',
    campaignId: 'SYN-C1',
    query: null,
    items: [{ itemKey: 'SYN-K1', text: 't', targetId: 'SYN-T1', campaignId: 'SYN-C1', adGroupId: null, sourceFamily: 'keyword' }],
    ...overrides,
  })
  const result = (overrides: Record<string, unknown> = {}) => ({
    mode: 'what-if',
    simulationType: 'batchTargetRemoval',
    combined: { before: { cost: present('10.00') }, removed: { cost: present('2.00') }, after: { cost: present('8.00') } },
    groups: [
      {
        groupKey: 'SYN-C1:-',
        campaignId: 'SYN-C1',
        campaignName: null,
        adGroupId: null,
        adGroupName: null,
        matchedItemCount: 1,
        metrics: { before: { cost: present('10.00') }, removed: null, after: null },
      },
    ],
    matchedSourceCoverage: null,
    deduplication: { inputCount: 3, uniqueCount: 2, duplicatesRemoved: 1 },
    excludedItems: [{ itemKey: 'SYN-K2', reason: 'missing target id' }],
    warnings: [],
    asOf: null,
    ...overrides,
  })

  it('posts to the simulation endpoint of the requested type and returns before/removed/after and dedup', async () => {
    const req = sim()
    const stub = stubFetch(() => jsonResponse(itemBody(result(), req)))
    restore = stub.restore
    const response = await runSimulation(req, signal())
    assert.ok(stub.calls[0]?.url.endsWith('/ads/simulations/batchTargetRemoval'))
    assert.equal(response.item?.mode, 'what-if')
    assert.equal(response.item?.combined.removed?.cost?.value, '2.00')
    assert.equal(response.item?.deduplication?.duplicatesRemoved, 1)
    assert.equal(response.item?.excludedItems[0]?.reason, 'missing target id')
  })

  it('rejects a result that is not labeled what-if (never presented as measured data)', () => {
    const req = sim()
    assert.throws(() => parseSimulationResponse(itemBody(result({ mode: 'measured' }), req), req), /what-if/)
  })

  it('rejects a result for a different simulation type', () => {
    const req = sim()
    assert.throws(() => parseSimulationResponse(itemBody(result({ simulationType: 'queryCompare' }), req), req), /simulationType/)
  })

  it('maps an unavailable capability (HTTP 501) to an explicit unavailable state with no calculated result', async () => {
    const stub = stubFetch(() => jsonResponse({ unavailableReason: 'simulation engine not deployed' }, 501))
    restore = stub.restore
    const error = await failure(runSimulation(sim(), signal()))
    assert.equal(error.kind, 'unavailable')
    assert.equal(error.reason, 'simulation engine not deployed')
  })

  it('keeps a null removed/after (not computable) as null, not zero', () => {
    const req = sim()
    const response = parseSimulationResponse(
      itemBody(result({ combined: { before: { cost: present('10.00') }, removed: null, after: null } }), req),
      req,
    )
    assert.equal(response.item?.combined.removed, null)
    assert.equal(response.item?.combined.after, null)
  })

  it('does not require any item to carry mutation fields (no bid, budget or keyword fields exist in the contract)', () => {
    const req = sim()
    const keys = Object.keys(req.items[0] ?? {}).concat(Object.keys(req))
    for (const forbidden of ['bid', 'budget', 'newBid', 'negative', 'state', 'action']) {
      assert.equal(keys.includes(forbidden), false, forbidden)
    }
  })
})

describe('meta passthrough', () => {
  it('unavailable completeness is surfaced by the envelope for the UI to render', async () => {
    const stub = stubFetch(() =>
      jsonResponse(listBody([], listRequest(), { ...metaFields({ completeness: 'unavailable', unavailableReason: 'source not collected' }), rows: [] })),
    )
    restore = stub.restore
    const result = await fetchCampaigns(listRequest(), signal())
    assert.equal(result.completeness, 'unavailable')
    assert.equal(result.unavailableReason, 'source not collected')
  })
})
