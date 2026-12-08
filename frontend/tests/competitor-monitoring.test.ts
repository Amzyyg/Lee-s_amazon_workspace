import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import {
  fetchCompetitorConfig, fetchCompetitorProducts, fetchCompetitorRefreshRun, isCompetitorRunFinished, parseProduct,
  saveCompetitorConfig, startCompetitorRefresh,
} from '../src/api/competitorMonitoring'
import type { CompetitorProduct } from '../src/api/competitorMonitoring'
import {
  addWatchItems, couponView, parseAsinInput, priceView, rankViews, removeWatchItem, sameWatchItems, setWatchEnabled, stateText,
} from '../src/views/operations/competitorMonitoring/competitorCards'
import { jsonResponse, stubFetch } from './helpers'

const SCOPE = { projectId: 'P-1', siteCode: 'DE' } as const
const signal = () => new AbortController().signal

const rawProduct = (over: Record<string, unknown> = {}) => ({
  asin: 'B012345678', enabled: true, status: 'available', dataDate: '2026-10-20', imageUrl: 'https://img.example/a.jpg',
  title: 'Synthetic title', price: '54.99', priceBasis: 'listed', currency: 'EUR', coupon: '5%',
  subcategoryRanks: [{ name: 'Sub A', code: 'c1', rank: 8 }], providerId: 'sellersprite', sourceUpdatedAt: null, collectedAt: null, ...over,
})
const product = (over: Record<string, unknown> = {}): CompetitorProduct => parseProduct(rawProduct(over), 'p')

let restore: (() => void) | null = null
afterEach(() => { restore?.(); restore = null })

describe('competitor card parsing', () => {
  it('keeps decimal price text, coupon null vs empty and rank data of an available snapshot', () => {
    const p = product()
    assert.equal(p.price, '54.99')
    assert.equal(product({ coupon: null }).coupon, null)
    assert.equal(product({ coupon: '' }).coupon, '')
    assert.deepEqual(p.subcategoryRanks, [{ name: 'Sub A', code: 'c1', rank: 8 }])
  })
  it('drops every daily metric of a disabled or no-data card, even if the payload carried some', () => {
    for (const status of ['disabled', 'noData']) {
      const p = product({ status, enabled: status === 'noData' })
      assert.equal(p.price, null)
      assert.equal(p.title, null)
      assert.equal(p.imageUrl, null)
      assert.equal(p.coupon, null)
      assert.deepEqual(p.subcategoryRanks, [])
      assert.notEqual(stateText(p), null)
    }
    assert.equal(stateText(product()), null)
  })
  it('rejects an unknown status, a malformed ASIN and a non-decimal price', () => {
    assert.throws(() => product({ status: 'stale' }))
    assert.throws(() => product({ asin: 'bad' }))
    assert.throws(() => product({ price: 'free' }))
    assert.throws(() => product({ priceBasis: 'net' }))
  })
})

describe('competitor price, coupon and category display', () => {
  it('labels listing vs after-coupon price and never changes the amount', () => {
    const listed = priceView(product({ priceBasis: 'listed', coupon: '10%' }))
    const after = priceView(product({ priceBasis: 'afterCoupon', coupon: '10%', price: '49.50' }))
    assert.notEqual(listed.label, after.label)
    assert.match(listed.text, /54\.99/)
    assert.match(after.text, /49\.50/)
    assert.equal(priceView(product({ price: null })).text, '-')
  })
  it('distinguishes no coupon, empty coupon and coupon text', () => {
    assert.equal(couponView(product({ coupon: '5%' })).kind, 'text')
    assert.equal(couponView(product({ coupon: '' })).kind, 'emptyText')
    assert.equal(couponView(product({ coupon: null })).kind, 'none')
  })
  it('keeps an unknown minor-category rank as null and renders it as unknown, not zero', () => {
    const p = product({ subcategoryRanks: [{ name: 'Sub A', code: null, rank: null }, { name: 'Sub B', code: null, rank: 3 }] })
    assert.deepEqual(p.subcategoryRanks.map(r => r.rank), [null, 3])
    const view = rankViews(p)
    assert.doesNotMatch(view.shown[0] ?? '', /0/)
    assert.match(view.shown[0] ?? '', /Sub A/)
    assert.match(view.shown[1] ?? '', /3/)
  })
  it('limits visible minor-category ranks but keeps all in the title text', () => {
    const many = product({ subcategoryRanks: [1, 2, 3, 4, 5].map(rank => ({ name: `S${rank}`, code: null, rank })) })
    const view = rankViews(many)
    assert.equal(view.shown.length, 3)
    assert.equal(view.more, 2)
    assert.equal(view.all.split(' · ').length, 5)
  })
})

describe('competitor watchlist editing', () => {
  it('parses mixed separators, uppercases, de-duplicates and separates invalid tokens', () => {
    assert.deepEqual(parseAsinInput('b012345678, B012345678\nB0ABCDEFGH;short'), { asins: ['B012345678', 'B0ABCDEFGH'], invalid: ['SHORT'] })
  })
  it('adds new ASINs disabled, reports known ones and edits one item at a time', () => {
    const start = [{ asin: 'B012345678', enabled: true }]
    const added = addWatchItems(start, ['B012345678', 'B0ABCDEFGH'])
    assert.deepEqual(added.items, [{ asin: 'B012345678', enabled: true }, { asin: 'B0ABCDEFGH', enabled: false }])
    assert.deepEqual(added.existing, ['B012345678'])
    const toggled = setWatchEnabled(added.items, 'B0ABCDEFGH', true)
    assert.deepEqual(toggled.map(item => item.enabled), [true, true])
    assert.equal(sameWatchItems(start, added.items), false)
    assert.deepEqual(removeWatchItem(toggled, 'B012345678'), [{ asin: 'B0ABCDEFGH', enabled: true }])
    assert.equal(start[0]?.enabled, true)
  })
})

describe('competitor API scope and date', () => {
  const config = (siteCode = 'DE') => ({ config: { projectId: 'P-1', siteCode, items: [{ asin: 'B012345678', enabled: false }], updatedAt: null },
    businessDate: '2026-10-20', schedule: '10 9 * * *', timeZone: 'Asia/Shanghai', lastRun: null })

  it('reads the config of the current project + site and keeps the business date', async () => {
    const stub = stubFetch(() => jsonResponse(config()))
    restore = stub.restore
    const state = await fetchCompetitorConfig(SCOPE, signal())
    assert.match(stub.calls[0]?.url ?? '', /competitor-monitoring\/config\/P-1\/DE$/)
    assert.equal(state.businessDate, '2026-10-20')
    assert.equal(state.config.items[0]?.enabled, false)
  })
  it('refuses a config answered for another site', async () => {
    restore = stubFetch(() => jsonResponse(config('FR'))).restore
    await assert.rejects(() => fetchCompetitorConfig(SCOPE, signal()))
  })
  it('requests one date and refuses an answer for a different date or scope', async () => {
    const body = (date: string, siteCode = 'DE') => ({ projectId: 'P-1', siteCode, date, businessDate: '2026-10-20', items: [rawProduct()] })
    const stub = stubFetch(call => jsonResponse(body(new URL(call.url, 'http://x').searchParams.get('date') ?? '')))
    restore = stub.restore
    const result = await fetchCompetitorProducts(SCOPE, '2026-10-01', signal())
    assert.match(stub.calls[0]?.url ?? '', /date=2026-10-01/)
    assert.equal(result.date, '2026-10-01')
    stub.restore()
    restore = stubFetch(() => jsonResponse(body('2026-10-02'))).restore
    await assert.rejects(() => fetchCompetitorProducts(SCOPE, '2026-10-01', signal()))
    restore?.()
    restore = stubFetch(() => jsonResponse(body('2026-10-01', 'UK'))).restore
    await assert.rejects(() => fetchCompetitorProducts(SCOPE, '2026-10-01', signal()))
  })
  it('surfaces a failed response instead of an empty success', async () => {
    restore = stubFetch(() => jsonResponse({ error: 'competitorMonitoringUnavailable' }, 503)).restore
    await assert.rejects(() => fetchCompetitorProducts(SCOPE, '2026-10-01', signal()))
  })
  it('writes the whole watchlist for the current scope with explicit enabled flags', async () => {
    const stub = stubFetch(() => jsonResponse({ config: config().config }))
    restore = stub.restore
    await saveCompetitorConfig(SCOPE, [{ asin: 'B012345678', enabled: false }], signal())
    assert.equal(stub.calls[0]?.method, 'PUT')
    assert.deepEqual(stub.calls[0]?.body, { items: [{ asin: 'B012345678', enabled: false }] })
  })
})

describe('competitor manual collection requests', () => {
  const run = (over: Record<string, unknown> = {}) => ({
    requestId: 'cmq_1', state: 'pending', channel: 'manual', requestedAt: '2026-10-30T01:00:00Z',
    startedAt: null, finishedAt: null, errorCode: null, errorMessage: null, notes: [], ...over,
  })
  const answer = (over: Record<string, unknown> = {}, siteCode = 'DE') => ({
    projectId: 'P-1', siteCode, run: run(over), warnings: [],
  })

  it('starts exactly one snapshot of the current scope and parses the accepted request', async () => {
    const stub = stubFetch(() => jsonResponse(answer({ state: 'pending' })))
    restore = stub.restore
    const started = await startCompetitorRefresh(SCOPE, signal())
    assert.equal(stub.calls[0]?.method, 'POST')
    assert.match(stub.calls[0]?.url ?? '', /competitor-monitoring\/refresh$/)
    assert.deepEqual(stub.calls[0]?.body, { projectId: 'P-1', siteCode: 'DE' })
    assert.equal(started.run.requestId, 'cmq_1')
    assert.equal(isCompetitorRunFinished(started.run.state), false)
    assert.equal(isCompetitorRunFinished('completed'), true)
  })
  it('reads one accepted request by id with the scope as query and never dispatches again', async () => {
    const stub = stubFetch(() => jsonResponse(answer({ state: 'completed', finishedAt: '2026-10-30T01:00:05Z' })))
    restore = stub.restore
    const status = await fetchCompetitorRefreshRun(SCOPE, 'cmq_1', signal())
    assert.equal(stub.calls[0]?.method, 'GET')
    assert.match(stub.calls[0]?.url ?? '', /competitor-monitoring\/runs\/cmq_1\?/)
    assert.match(stub.calls[0]?.url ?? '', /projectId=P-1/)
    assert.equal(status.run.state, 'completed')
    assert.equal(isCompetitorRunFinished(status.run.state), true)
  })
  it('refuses an answer of another scope and surfaces a refused dispatch instead of an empty success', async () => {
    restore = stubFetch(() => jsonResponse(answer({}, 'FR'))).restore
    await assert.rejects(() => startCompetitorRefresh(SCOPE, signal()))
    restore?.()
    restore = stubFetch(() => jsonResponse({ code: 'noEnabledTargets', message: 'refused' }, 409)).restore
    await assert.rejects(() => startCompetitorRefresh(SCOPE, signal()))
  })
})
