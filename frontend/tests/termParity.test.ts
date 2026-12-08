// Focused checks for the v1.2 legacy-parity BIND slots (DESIGN_APPROVAL_V1_2 section 8):
// the URL codec keys asin/ident/win/wm and window sorts, the ASIN-option and related-scope parsers, the
// windows / windowTotals envelope, the strict parity echo, and the optional collection fields.
// Every fixture is synthetic. No network, browser or real service is used.
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { fetchAsinOptions, fetchTermGroups, fetchTermItems } from '../src/api/advertising'
import { ApiError } from '../src/api/http'
import type { TermGroupsRequest, TermItemsRequest } from '../src/types/advertising'
import type { AsinScopeOptions } from '../src/types/adsParity'
import { termCodec, termDefaults, termParityChips, termScopeKey, asinNotOfferedBy } from '../src/views/advertising/termCodec'
import { itemBody, jsonResponse, listBody, present, stubFetch } from './helpers'

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

const signal = (): AbortSignal => new AbortController().signal

type Url = Record<string, string | string[]>

function toUrl(encoded: Record<string, unknown>): Url {
  const url: Url = {}
  for (const [key, value] of Object.entries(encoded)) {
    if (value !== undefined) url[key] = value as string | string[]
  }
  return url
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

const scopeFields = {
  preset: 'custom' as const,
  startDate: '2026-01-01',
  endDate: '2026-01-30',
  shopIds: [],
  siteIds: [],
  marketId: 'SYN-M1',
  campaignId: 'SYN-C1',
  keywordText: '',
}

const itemsRequest = (overrides: Partial<TermItemsRequest> = {}): TermItemsRequest => ({
  ...scopeFields,
  displayCurrency: 'original',
  kind: 'searchTerms',
  groupKey: null,
  sort: { field: 'cost', direction: 'desc' },
  page: 1,
  pageSize: 50,
  ...overrides,
})

const groupsRequest = (overrides: Partial<TermGroupsRequest> = {}): TermGroupsRequest => ({
  ...scopeFields,
  kind: 'searchTerms',
  ...overrides,
})

const termRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  itemKey: 'SYN-K1',
  kind: 'searchTerms',
  text: 'synthetic query',
  origin: 'automatic',
  sourceFamily: 'keyword',
  matchType: null,
  campaignId: 'SYN-C1',
  campaignName: 'Synthetic campaign',
  adGroupId: 'SYN-G1',
  adGroupName: 'Synthetic group',
  groupKey: 'SYN-M1:SYN-C1:SYN-G1',
  targetId: null,
  relationToCurrent: 'current',
  metrics: { cost: present('10.00') },
  related: null,
  sourceDetail: { marketId: 'SYN-M1' },
  ...overrides,
})

const relatedScopeResolved = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  state: 'resolved',
  resolution: 'explicit',
  selectedAsin: 'SYN-A1',
  choices: ['SYN-A1', 'SYN-A2'],
  includedCampaigns: [
    {
      marketId: 'SYN-M1',
      campaignId: 'SYN-C2',
      name: 'Synthetic related campaign',
      status: { stateCode: 'enabled', deliveryStatus: 'serving', observedAt: null, source: 'synthetic' },
      alsoAdvertisesOtherAsins: true,
      otherAsinCount: 1,
    },
  ],
  mixedAsinCoverage: { includedCampaignCount: 1, withOtherAsinsCount: 1, unknownCount: 0 },
  currentCampaignAdvertisesOtherAsins: true,
  unavailableReason: null,
  ...overrides,
})

describe('term URL codec v1.2 keys (DESIGN_APPROVAL_V1_2 section 2)', () => {
  it('defaults keep windows off and the v1.1 request identical', () => {
    const defaults = termDefaults()
    assert.equal(defaults.selectedAsin, null)
    assert.equal(defaults.identityMode, 'separate')
    assert.equal(defaults.windowsOn, false)
    assert.deepEqual(defaults.windowMetrics, ['cost', 'adOrders', 'acos'])
    const url = toUrl(termCodec.encode(defaults) as Record<string, unknown>)
    for (const key of ['asin', 'ident', 'win', 'wm']) assert.equal(key in url, false, key)
  })

  it('round-trips asin, ident, win, wm and a window sort', () => {
    const state = {
      ...termDefaults(),
      tab: 'searchTerms' as const,
      selectedAsin: 'SYN-A1',
      identityMode: 'merged' as const,
      windowsOn: true,
      windowMetrics: ['cost', 'adOrders'] as const,
      sort: { field: 'd7.cost' as const, direction: 'desc' as const },
    }
    const decoded = termCodec.decode(toUrl(termCodec.encode({ ...state, windowMetrics: [...state.windowMetrics] }) as Record<string, unknown>))
    assert.equal(decoded.selectedAsin, 'SYN-A1')
    assert.equal(decoded.identityMode, 'merged')
    assert.equal(decoded.windowsOn, true)
    assert.deepEqual(decoded.windowMetrics, ['cost', 'adOrders'])
    assert.deepEqual(decoded.sort, { field: 'd7.cost', direction: 'desc' })
  })

  it('decodes a window sort only while windows are on, on search terms, for a shown metric', () => {
    const decode = (q: Record<string, string | string[]>) => termCodec.decode(q).sort?.field
    assert.equal(decode({ sort: 'd7.cost', win: '1', tab: 'searchTerms', wm: 'cost' }), 'd7.cost')
    assert.equal(decode({ sort: 'd7.cost', tab: 'searchTerms', wm: 'cost' }), 'cost')
    assert.equal(decode({ sort: 'd7.cost', win: '1', tab: 'targets', wm: 'cost' }), 'cost')
    assert.equal(decode({ sort: 'd7.cost', win: '1', tab: 'searchTerms', wm: 'adSales' }), 'cost')
  })

  it('keeps window metrics within 1..3 known values', () => {
    assert.deepEqual(termCodec.decode({ wm: ['cost', 'adSales', 'adOrders', 'clicks'] }).windowMetrics, ['cost', 'adSales', 'adOrders'])
    assert.deepEqual(termCodec.decode({ wm: ['unknown', 'cost'] }).windowMetrics, ['cost'])
    assert.deepEqual(termCodec.decode({ wm: [] }).windowMetrics, ['cost', 'adOrders', 'acos'])
  })

  it('requires a current campaign for an ASIN and blocks Apply without one', () => {
    const issues = termCodec.validate({ ...termDefaults(), selectedAsin: 'SYN-A1' })
    assert.ok(issues.some((issue) => issue.messageKey === 'validation.asinNeedsCampaign'))
    const withCampaign = termCodec.validate({ ...termDefaults(), selectedAsin: 'SYN-A1', marketId: 'SYN-M1', campaignId: 'SYN-C1' })
    assert.equal(withCampaign.some((issue) => issue.messageKey === 'validation.asinNeedsCampaign'), false)
  })

  it('puts the applied ASIN and identity mode into the selection scope key', () => {
    const base = termDefaults()
    const key = termScopeKey(base)
    assert.equal(termScopeKey({ ...base, page: 3, sort: null, groupKey: 'SYN-G1' }), key)
    assert.notEqual(termScopeKey({ ...base, selectedAsin: 'SYN-A1' }), key)
    assert.notEqual(termScopeKey({ ...base, identityMode: 'merged' }), key)
  })

  it('adds an ASIN chip and a merged-identity chip only when they apply', () => {
    const base = { ...termDefaults(), tab: 'searchTerms' as const }
    assert.deepEqual(termParityChips(base, null), [])
    const auto = termParityChips({ ...base, selectedAsin: 'SYN-A1' }, { selectedAsin: 'SYN-A1', resolution: 'auto' })
    assert.equal(auto[0]?.label, 'ASIN')
    assert.ok(auto[0]?.value.includes('SYN-A1'))
    const merged = termParityChips({ ...base, identityMode: 'merged' }, null)
    assert.equal(merged.length, 1)
    const targets = termParityChips({ ...base, tab: 'targets', identityMode: 'merged' }, null)
    assert.equal(targets.some((chip) => chip.label === 'Identity'), false)
  })
})

describe('advertised ASIN options adapter (BIND F-ADV-51)', () => {
  const request = { marketId: 'SYN-M1', campaignId: 'SYN-C1' }
  const option = (overrides: Record<string, unknown> = {}) => ({
    asin: 'SYN-A1',
    adGroupIds: ['SYN-G1'],
    productState: 'enabled',
    productStateObservedAt: '2026-01-02T03:04:05Z',
    stateBasis: 'observed',
    evidenceThrough: '2026-01-29',
    relatedCampaignCount: 2,
    ...overrides,
  })
  const asinItem = (overrides: Record<string, unknown> = {}) => ({
    marketId: 'SYN-M1',
    campaignId: 'SYN-C1',
    state: 'single',
    options: [option()],
    autoSelectedAsin: 'SYN-A1',
    unavailableReason: null,
    ...overrides,
  })

  it('requests the draft market and campaign and returns the option item', async () => {
    const stub = stubFetch(() => jsonResponse(itemBody(asinItem(), request)))
    restore = stub.restore
    const response = await fetchAsinOptions(request, signal())
    assert.ok(stub.calls[0]?.url.includes('/ads/terms/asin-options'))
    assert.ok(stub.calls[0]?.url.includes('marketId=SYN-M1'))
    assert.ok(stub.calls[0]?.url.includes('campaignId=SYN-C1'))
    assert.equal(response.item?.state, 'single')
    assert.equal(response.item?.autoSelectedAsin, 'SYN-A1')
    assert.equal(response.item?.options[0]?.relatedCampaignCount, 2)
  })

  it('maps the observed state basis to historical evidence, never to a current state', async () => {
    const stub = stubFetch(() => jsonResponse(itemBody(asinItem(), request)))
    restore = stub.restore
    const response = await fetchAsinOptions(request, signal())
    assert.equal(response.item?.options[0]?.stateBasis, 'historical')
    const unknown = stubFetch(() => jsonResponse(itemBody(asinItem({ options: [option({ stateBasis: 'unknown' })] }), request)))
    assert.equal((await fetchAsinOptions(request, signal()))?.item?.options[0]?.stateBasis, 'unknown')
    unknown.restore()
  })

  it('rejects an option set whose automatic ASIN is not the single offered ASIN', async () => {
    let stub = stubFetch(() => jsonResponse(itemBody(asinItem({ autoSelectedAsin: 'SYN-A9' }), request)))
    assert.equal((await failure(fetchAsinOptions(request, signal()))).kind, 'invalid')
    stub.restore()
    stub = stubFetch(() =>
      jsonResponse(
        itemBody(asinItem({ state: 'multiple', options: [option(), option({ asin: 'SYN-A2' })], autoSelectedAsin: 'SYN-A1' }), request),
      ),
    )
    restore = stub.restore
    assert.equal((await failure(fetchAsinOptions(request, signal()))).kind, 'invalid')
  })

  it('keeps an unavailable option set explicit instead of inventing options', async () => {
    const item = asinItem({ state: 'unavailable', options: [], autoSelectedAsin: null, unavailableReason: 'source missing' })
    const stub = stubFetch(() => jsonResponse(itemBody(item, request)))
    restore = stub.restore
    const response = await fetchAsinOptions(request, signal())
    assert.equal(response.item?.state, 'unavailable')
    assert.deepEqual(response.item?.options, [])
    assert.equal(response.item?.unavailableReason, 'source missing')
  })
})

describe('term items parity envelope and strict echo (BIND F-ADV-51/52)', () => {
  const windowsMeta = {
    timezone: 'Asia/Shanghai',
    anchorDate: '2026-02-01',
    selected: { start: '2026-01-01', end: '2026-01-30' },
    d7: { start: '2026-01-24', end: '2026-01-30', coverageState: 'complete', coverage: null },
    d14: { start: '2026-01-17', end: '2026-01-30', coverageState: 'complete', coverage: null },
  }
  const windowTotals = {
    selected: [{ currency: 'USD', metrics: { cost: present('10.00') }, comparison: null }],
    d7: {
      state: 'present',
      coverageState: 'complete',
      totals: [{ currency: 'USD', metrics: { cost: present('1.00') }, comparison: null }],
      populationCount: 12,
      withRecordCount: 3,
      missingRecordCount: 9,
    },
    d14: { state: 'noRecord', coverageState: 'complete', totals: null, populationCount: 12, withRecordCount: 0, missingRecordCount: 12 },
  }
  // The server always echoes the applied identity mode and windows, so every fixture models that.
  const body = (request: TermItemsRequest, overrides: Record<string, unknown> = {}, row: Record<string, unknown> = termRow()) => {
    const withWindows = (request.windows ?? []).length > 0
    return listBody([row], { identityMode: 'separate', windows: [], ...request }, {
      count: 12,
      totals: [{ currency: 'USD', metrics: { cost: present('10.00') }, comparison: null }],
      relatedScope: relatedScopeResolved({ resolution: 'auto', selectedAsin: 'SYN-A1' }),
      ...(withWindows ? { windows: windowsMeta, windowTotals } : {}),
      ...overrides,
    })
  }

  it('parses windows, window totals and per-item window states', async () => {
    const request = itemsRequest({ identityMode: 'merged', windows: ['d7', 'd14'] })
    const row = termRow({
      identityMode: 'merged',
      normalizedQuery: 'synthetic query',
      memberCount: 2,
      memberFamilies: ['keyword', 'productTarget'],
      windowMetrics: {
        d7: { state: 'present', coverageState: 'complete', metrics: { cost: present('1.00') } },
        d14: { state: 'noRecord', coverageState: 'complete', metrics: null },
      },
    })
    const stub = stubFetch(() => jsonResponse(body(request, {}, row)))
    restore = stub.restore
    const result = await fetchTermItems(request, signal())
    // The window population is the server's full-scope count, never the number of rows on the page.
    assert.equal(result.count, 12)
    assert.equal(result.windows?.populationCount, 12)
    assert.equal(result.windows?.d7?.end, '2026-01-30')
    assert.equal(result.windowTotals?.d7?.withRecordCount, 3)
    assert.equal(result.windowTotals?.d7?.populationCount, 12)
    assert.equal(result.rows[0]?.windowMetrics?.d7?.state, 'present')
    assert.equal(result.rows[0]?.windowMetrics?.d7?.metrics?.cost?.value, '1.00')
    // noRecord has no metrics: it is never zero and never an ordinary missing value.
    assert.equal(result.rows[0]?.windowMetrics?.d14?.state, 'noRecord')
    assert.equal(result.rows[0]?.windowMetrics?.d14?.metrics, null)
    assert.equal(result.rows[0]?.identityMode, 'merged')
    assert.equal(result.rows[0]?.memberCount, 2)
    assert.deepEqual(result.rows[0]?.memberFamilies, ['keyword', 'productTarget'])
    // The request carries only the parity fields the endpoint accepts.
    assert.deepEqual(stub.calls[0]?.body, request)
  })

  it('rejects a window value that is not present, and an unresolved scope with related campaigns', async () => {
    const request = itemsRequest({ windows: ['d7'] })
    const badWindow = termRow({
      windowMetrics: { d7: { state: 'noRecord', metrics: { cost: present('1.00') } } },
    })
    let stub = stubFetch(() => jsonResponse(body(request, {}, badWindow)))
    assert.equal((await failure(fetchTermItems(request, signal()))).kind, 'invalid')
    stub.restore()
    const unresolvedWithRows = relatedScopeResolved({ state: 'selectionRequired', resolution: null, selectedAsin: null })
    stub = stubFetch(() => jsonResponse(body(request, { relatedScope: unresolvedWithRows })))
    restore = stub.restore
    assert.equal((await failure(fetchTermItems(request, signal()))).kind, 'invalid')
  })

  it('rejects an echo whose identity mode, windows or ASIN differ from the request', async () => {
    const request = itemsRequest({ identityMode: 'merged', windows: ['d7'], selectedAsin: 'SYN-A2' })
    // Echo with the request's keys but a different identity mode.
    let stub = stubFetch(() => jsonResponse(body(request, { queryEcho: { ...request, identityMode: 'separate' } })))
    assert.equal((await failure(fetchTermItems(request, signal()))).kind, 'invalid')
    stub.restore()
    // Echo that silently drops the requested window.
    stub = stubFetch(() => jsonResponse(body(request, { queryEcho: { ...request, windows: [] } })))
    assert.equal((await failure(fetchTermItems(request, signal()))).kind, 'invalid')
    stub.restore()
    // Echo that substitutes another ASIN.
    stub = stubFetch(() => jsonResponse(body(request, { queryEcho: { ...request, selectedAsin: 'SYN-A1' } })))
    restore = stub.restore
    assert.equal((await failure(fetchTermItems(request, signal()))).kind, 'invalid')
  })

  it('accepts the server-forced separate identity for targets and an automatic single-ASIN resolution', async () => {
    const targets = itemsRequest({ kind: 'targets' })
    const targetRow = termRow({ kind: 'targets', targetId: 'SYN-T1', matchType: 'exact' })
    let stub = stubFetch(() => jsonResponse(listBody([targetRow], { ...targets, identityMode: 'separate', windows: [] })))
    restore = stub.restore
    const targetResult = await fetchTermItems(targets, signal())
    assert.equal(targetResult.queryEcho.identityMode, 'separate')
    stub.restore()
    // An auto-resolved ASIN is only accepted when the related scope reports the same automatic resolution.
    const autoRequest = itemsRequest()
    stub = stubFetch(() =>
      jsonResponse(
        body(autoRequest, { queryEcho: { ...autoRequest, identityMode: 'separate', windows: [], selectedAsin: 'SYN-A1' } }),
      ),
    )
    restore = stub.restore
    const auto = await fetchTermItems(autoRequest, signal())
    assert.equal(auto.relatedScope?.resolution, 'auto')
    assert.equal(auto.queryEcho.selectedAsin, 'SYN-A1')
  })
})

describe('term groups parity (related scope only, windows rejected by the endpoint)', () => {  it('parses the related scope and never sends windows from the client', async () => {
    const request = groupsRequest({ identityMode: 'merged' })
    const row = {
      groupKey: 'SYN-M1:SYN-C1:SYN-G1',
      campaignId: 'SYN-C1',
      campaignName: 'Synthetic campaign',
      adGroupId: 'SYN-G1',
      adGroupName: 'Synthetic group',
      relationToCurrent: 'current',
      itemCount: 3,
    }
    const stub = stubFetch(() => jsonResponse(listBody([row], { ...request }, { relatedScope: relatedScopeResolved() })))
    restore = stub.restore
    const result = await fetchTermGroups(request, signal())
    assert.equal(result.relatedScope?.state, 'resolved')
    assert.equal(result.relatedScope?.includedCampaigns[0]?.alsoAdvertisesOtherAsins, true)
    assert.equal('windows' in (stub.calls[0]?.body as Record<string, unknown>), false)
  })

  it('rejects a resolved scope whose selected ASIN is not one of its choices', async () => {
    const request = groupsRequest()
    const broken = relatedScopeResolved({ selectedAsin: 'SYN-A9' })
    const stub = stubFetch(() =>
      jsonResponse(listBody([], { ...request }, { relatedScope: broken, totals: null })),
    )
    restore = stub.restore
    assert.equal((await failure(fetchTermGroups(request, signal()))).kind, 'invalid')
  })
})

describe('identity and window consistency (parent review fixes)', () => {
  const groupRow = {
    groupKey: 'SYN-M1:SYN-C1:SYN-G1',
    campaignId: 'SYN-C1',
    campaignName: null,
    adGroupId: 'SYN-G1',
    adGroupName: null,
    relationToCurrent: 'current',
    itemCount: 1,
  }

  it('applies the ASIN/identity echo rules to the groups endpoint too', async () => {
    const request = groupsRequest({ identityMode: 'merged', selectedAsin: 'SYN-A2' })
    // Identity mode silently changed by the server.
    let stub = stubFetch(() =>
      jsonResponse(listBody([groupRow], { ...request, identityMode: 'separate' }, { relatedScope: relatedScopeResolved() })),
    )
    assert.equal((await failure(fetchTermGroups(request, signal()))).kind, 'invalid')
    stub.restore()
    // Another ASIN echoed than the one that was applied.
    stub = stubFetch(() =>
      jsonResponse(listBody([groupRow], { ...request, selectedAsin: 'SYN-A1' }, { relatedScope: relatedScopeResolved() })),
    )
    assert.equal((await failure(fetchTermGroups(request, signal()))).kind, 'invalid')
    stub.restore()
    // The applied ASIN is echoed, but the related scope names a different one.
    stub = stubFetch(() =>
      jsonResponse(
        listBody([groupRow], { ...request }, { relatedScope: relatedScopeResolved({ selectedAsin: 'SYN-A1', choices: ['SYN-A1', 'SYN-A2'] }) }),
      ),
    )
    assert.equal((await failure(fetchTermGroups(request, signal()))).kind, 'invalid')
    stub.restore()
    // An automatic resolution is accepted only when the related scope reports it.
    const autoRequest = groupsRequest()
    stub = stubFetch(() =>
      jsonResponse(
        listBody([groupRow], { ...autoRequest, identityMode: 'separate', selectedAsin: 'SYN-A1' }, { relatedScope: relatedScopeResolved({ resolution: 'auto', selectedAsin: 'SYN-A1' }) }),
      ),
    )
    restore = stub.restore
    const accepted = await fetchTermGroups(autoRequest, signal())
    assert.equal(accepted.relatedScope?.resolution, 'auto')
  })

  it('refuses to send windows to the groups endpoint', async () => {
    const request = { ...groupsRequest(), windows: ['d7'] } as unknown as TermGroupsRequest
    const stub = stubFetch(() => jsonResponse(listBody([], { ...request })))
    restore = stub.restore
    assert.throws(() => fetchTermGroups(request, signal()), /windows/)
    assert.equal(stub.calls.length, 0)
  })

  it('rejects ASIN options that answer another market or campaign', async () => {
    const request = { marketId: 'SYN-M1', campaignId: 'SYN-C1' }
    const options = {
      marketId: 'SYN-M1',
      campaignId: 'SYN-C1',
      state: 'multiple',
      options: [
        { asin: 'SYN-A1', adGroupIds: [], productState: null, productStateObservedAt: null, stateBasis: 'observed', relatedCampaignCount: null },
        { asin: 'SYN-A2', adGroupIds: [], productState: null, productStateObservedAt: null, stateBasis: 'observed', relatedCampaignCount: null },
      ],
      autoSelectedAsin: null,
      unavailableReason: null,
    }
    let stub = stubFetch(() => jsonResponse(itemBody({ ...options, campaignId: 'SYN-C2' }, { ...request })))
    assert.equal((await failure(fetchAsinOptions(request, signal()))).kind, 'invalid')
    stub.restore()
    stub = stubFetch(() => jsonResponse(itemBody(options, { ...request, marketId: 'SYN-M2' })))
    restore = stub.restore
    assert.equal((await failure(fetchAsinOptions(request, signal()))).kind, 'invalid')
  })

  it('only a resolved option answer may establish that an ASIN is not offered', () => {
    const listed = {
      state: 'multiple' as const,
      options: [{ asin: 'SYN-A1' }, { asin: 'SYN-A2' }] as unknown as AsinScopeOptions['options'],
    }
    assert.equal(asinNotOfferedBy(listed, 'SYN-A1'), false)
    assert.equal(asinNotOfferedBy(listed, 'SYN-A9'), true)
    assert.equal(asinNotOfferedBy({ state: 'none', options: [] }, 'SYN-A1'), true)
    // An unavailable answer (or no answer at all) is not evidence about the ASIN.
    assert.equal(asinNotOfferedBy({ state: 'unavailable', options: [] }, 'SYN-A1'), false)
    assert.equal(asinNotOfferedBy(null, 'SYN-A1'), false)
    assert.equal(asinNotOfferedBy(listed, null), false)
  })

  const meta = (overrides: Record<string, unknown> = {}) => ({
    timezone: 'Asia/Shanghai',
    anchorDate: '2026-02-01',
    selected: { start: '2026-01-01', end: '2026-01-30' },
    d7: { start: '2026-01-24', end: '2026-01-30', coverage: null },
    ...overrides,
  })
  const totals = (overrides: Record<string, unknown> = {}) => ({
    selected: [{ currency: 'USD', metrics: { cost: present('10.00') }, comparison: null }],
    d7: { state: 'present', totals: [{ currency: 'USD', metrics: { cost: present('1.00') }, comparison: null }], populationCount: 12, withRecordCount: 3 },
    ...overrides,
  })
  const windowRow = (overrides: Record<string, unknown> = {}) =>
    termRow({ windowMetrics: { d7: { state: 'present', metrics: { cost: present('1.00') } } }, ...overrides })
  const windowBody = (request: TermItemsRequest, overrides: Record<string, unknown> = {}, row: Record<string, unknown> = windowRow()) =>
    listBody([row], { identityMode: 'separate', windows: ['d7'], ...request }, { count: 12, windows: meta(), windowTotals: totals(), ...overrides })

  it('requires window blocks, key sets and population counts that agree with the request and the server count', async () => {
    const request = itemsRequest({ windows: ['d7'] })
    let stub = stubFetch(() => jsonResponse(windowBody(request)))
    restore = stub.restore
    const ok = await fetchTermItems(request, signal())
    assert.equal(ok.windows?.populationCount, 12)
    assert.equal(ok.windowTotals?.d7?.populationCount, 12)
    stub.restore()
    // A population count taken from the page rows instead of the server population.
    stub = stubFetch(() => jsonResponse(windowBody(request, { windowTotals: totals({ d7: { state: 'present', totals: [], populationCount: 1, withRecordCount: 1 } }) })))
    assert.equal((await failure(fetchTermItems(request, signal()))).kind, 'invalid')
    stub.restore()
    // Window totals missing entirely.
    stub = stubFetch(() => jsonResponse(windowBody(request, { windowTotals: null })))
    assert.equal((await failure(fetchTermItems(request, signal()))).kind, 'invalid')
    stub.restore()
    // A window that was not requested.
    stub = stubFetch(() => jsonResponse(windowBody(request, { windows: meta({ d14: { start: '2026-01-17', end: '2026-01-30', coverage: null } }) })))
    assert.equal((await failure(fetchTermItems(request, signal()))).kind, 'invalid')
    stub.restore()
    // A row that silently omits the requested window.
    stub = stubFetch(() => jsonResponse(windowBody(request, {}, termRow({ windowMetrics: {} }))))
    restore = stub.restore
    assert.equal((await failure(fetchTermItems(request, signal()))).kind, 'invalid')
  })

  it('keeps the window-less response identical when no window is requested', async () => {
    const request = itemsRequest()
    const echo = { ...request, identityMode: 'separate', windows: [] }
    let stub = stubFetch(() => jsonResponse(listBody([termRow()], echo, { count: 1 })))
    restore = stub.restore
    const plain = await fetchTermItems(request, signal())
    assert.equal(plain.windows, null)
    assert.equal(plain.windowTotals, null)
    stub.restore()
    // A server that pushes window blocks anyway is a contract drift, not a value to display.
    stub = stubFetch(() => jsonResponse(listBody([termRow()], echo, { count: 1, windows: meta() })))
    restore = stub.restore
    assert.equal((await failure(fetchTermItems(request, signal()))).kind, 'invalid')
  })
})

describe('collection optional parity fields (F-COL-11, display only)', () => {
  it('accepts blockCode, backfill.phase and run.window when reported and absent when not', async () => {
    const { parseRun, fetchCollectionStatus } = await import('../src/api/collection')
    const run = parseRun(
      {
        runId: 'SYN-R1',
        capabilityKey: 'recentTwoDayAdsSales',
        state: 'queued',
        progress: null,
        requestedAt: null,
        startedAt: null,
        finishedAt: null,
        errorSummary: null,
        warnings: [],
        window: { start: '2026-01-29', end: '2026-01-30', timezone: 'Asia/Shanghai' },
      },
      '$.item',
    )
    assert.deepEqual(run.window, { start: '2026-01-29', end: '2026-01-30', timezone: 'Asia/Shanghai' })
    const noWindow = parseRun({ ...run, window: undefined }, '$.item')
    assert.equal(noWindow.window, null)
    const stub = stubFetch(() =>
      jsonResponse(
        itemBody(
          {
            capabilities: [
              {
                capabilityKey: 'recentTwoDayAdsSales',
                label: 'Synthetic',
                windowDescription: 'synthetic window',
                available: false,
                unavailableReason: 'backfill running',
                activeRunId: null,
                blockCode: 'backfillActive',
              },
            ],
            latestRuns: [],
            backfill: { active: true, description: 'backfill', phase: 'sixMonthBackfill' },
            checkedAt: null,
          },
          {},
        ),
      ),
    )
    restore = stub.restore
    const status = await fetchCollectionStatus(null, signal())
    assert.equal(status.item?.capabilities[0]?.blockCode, 'backfillActive')
    assert.equal(status.item?.backfill?.phase, 'sixMonthBackfill')
  })

  it('rejects an unknown block code instead of guessing a cause', async () => {
    const { parseRun } = await import('../src/api/collection')
    const stub = stubFetch(() =>
      jsonResponse(
        itemBody(
          {
            capabilities: [
              {
                capabilityKey: 'recentTwoDayAdsSales',
                label: 'Synthetic',
                windowDescription: 'synthetic window',
                available: false,
                unavailableReason: null,
                activeRunId: null,
                blockCode: 'somethingElse',
              },
            ],
            latestRuns: [],
            backfill: null,
            checkedAt: null,
          },
          {},
        ),
      ),
    )
    restore = stub.restore
    const { fetchCollectionStatus } = await import('../src/api/collection')
    assert.equal((await failure(fetchCollectionStatus(null, signal()))).kind, 'invalid')
    assert.ok(parseRun)
  })
})
