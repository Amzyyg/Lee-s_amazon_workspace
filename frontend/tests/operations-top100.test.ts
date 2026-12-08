// Top100 binding check (narrow, offline). SYNTHETIC FIXTURES ONLY (SYN-*): no network, browser, provider or Qinglong.
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { ApiError } from '../src/api/http'
import {
  deleteTop100Config,
  fetchTop100Config,
  fetchTop100Snapshot,
  fetchTop100Snapshots,
  parseTop100Detail,
  refreshTop100,
  safeAmazonUrl,
  safeHttpsUrl,
  saveTop100Config,
  stopTop100Run,
} from '../src/api/top100'
import type { ScopeRef, Top100SnapshotQuery } from '../src/types/operations'
import {
  TODAY_FILTER,
  buildSnapshotQuery,
  flagView,
  formatCount,
  formatListingDays,
  formatPrice,
  querySignature,
  rankTitle,
  rankView,
  scheduleView,
  validateDateFilter,
} from '../src/views/operations/top100/top100Format'
import { jsonResponse, stubFetch } from './helpers'

const SCOPE: ScopeRef = { projectId: 'SYN-PA', siteCode: 'UK' }
let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

const listSnapshot = (overrides: Record<string, unknown> = {}) => ({
  snapshotId: 'SYN-S1',
  projectId: 'SYN-PA',
  siteCode: 'UK',
  siteLabel: 'SYN UK',
  businessDate: '2026-10-28',
  categoryConfigId: 'SYN-C1',
  categoryLabelAtCollection: 'SYN old label',
  providerId: 'sorftime-legacy',
  providerName: 'Sorftime',
  interfaceId: 'sorftime-legacy:category_products',
  categoryNodeIdAtCollection: 'SYN-NODE',
  categoryPathAtCollection: null,
  rankKind: 'bestSellers',
  expectedCount: 100,
  productCount: 2,
  pageCount: 1,
  collectedAt: '2026-10-28T09:01:00+08:00',
  publishedAt: '2026-10-28T09:02:00+08:00',
  runId: 'SYN-R1',
  completeness: 'partial',
  ...overrides,
})

const product = (overrides: Record<string, unknown> = {}) => ({
  position: 1,
  rank: 7,
  majorCategoryRank: 120,
  minorCategoryRank: 3,
  minorCategoryName: 'SYN minor',
  imageUrl: 'https://example.invalid/a.jpg',
  asin: 'B0SYNTHET1',
  asinUrl: 'https://www.amazon.co.uk/dp/B0SYNTHET1',
  brand: 'SYN brand',
  price: '0.00',
  currency: 'GBP',
  rating: '4.5',
  reviewCount: 0,
  listedAt: '2025-01-01',
  listingDays: 665,
  fulfillment: 'FBA',
  hasAPlus: true,
  hasVideo: null,
  rawProductIndex: 0,
  ...overrides,
})

const detailBody = (products: unknown[]) => ({
  snapshot: {
    snapshotId: 'SYN-S1',
    projectId: 'SYN-PA',
    siteCode: 'UK',
    siteLabel: 'SYN UK',
    businessDate: '2026-10-28',
    configId: 'SYN-C1',
    categoryLabelAtCollection: 'SYN old label',
    providerId: 'sorftime-legacy',
    providerName: 'Sorftime',
    interfaceId: 'sorftime-legacy:category_products',
    categoryNodeId: 'SYN-NODE',
    categoryPath: 'SYN>PATH',
    rankKind: 'bestSellers',
    expectedCount: 100,
    productCount: products.length,
    pageCount: 1,
    collectedAt: '2026-10-28T09:01:00+08:00',
    publishedAt: '2026-10-28T09:02:00+08:00',
    completeness: 'complete',
    runId: 'SYN-R1',
    currency: 'GBP',
    rawResponseLinked: true,
    rawEvidence: { link: 'x', exposedIds: false },
    products,
  },
})

const configBody = (overrides: Record<string, unknown> = {}) => ({
  config: {
    configId: 'SYN-C1',
    projectId: 'SYN-PA',
    projectName: 'SYN project',
    siteCode: 'UK',
    siteLabel: 'SYN UK',
    label: 'SYN label',
    providerId: 'sellersprite',
    providerName: '卖家精灵',
    interfaceId: 'sellersprite:bsr_category_best_seller',
    categoryNodeId: 'SYN-NODE',
    categoryPath: null,
    categoryIdentity: 'SYN-NODE',
    enabled: true,
    state: 'active',
    createdAt: '2026-10-27T09:00:00+08:00',
    updatedAt: '2026-10-27T09:00:00+08:00',
    openRun: null,
    lastRun: null,
    lastSnapshot: listSnapshot(),
    dispatchBlock: { blockCode: 'categoryUnconfirmed', unavailableReason: 'SYN server reason' },
    categoryConfirmation: { state: 'unconfirmed', unavailableReason: 'SYN server reason' },
    interfaceState: 'schemaUnconfirmed',
    dataLayer: 'installed',
    businessTimeZone: 'Asia/Shanghai',
    businessDate: '2026-10-28',
    asOf: '2026-10-28T10:00:00+08:00',
    ...overrides,
  },
})

const runBody = (overrides: Record<string, unknown> = {}) => ({
  runId: 'SYN-R1',
  requestId: 'SYN-Q1',
  moduleKey: 'top100',
  projectId: 'SYN-PA',
  siteCode: 'UK',
  siteLabel: 'SYN UK',
  channel: 'manual',
  providerId: 'sorftime-legacy',
  interfaceId: 'sorftime-legacy:category_products',
  categoryConfigId: 'SYN-C1',
  categoryLabel: 'SYN label',
  categoryNodeId: 'SYN-NODE',
  categoryPath: null,
  state: 'processing',
  requestedAt: '2026-10-28T09:00:00+08:00',
  startedAt: null,
  finishedAt: null,
  progress: null,
  businessDate: '2026-10-28',
  snapshotId: null,
  stopRequestedAt: null,
  errorCode: null,
  errorMessage: null,
  notes: [],
  warnings: [],
  businessTimeZone: 'Asia/Shanghai',
  ...overrides,
})

describe('top100 API: list vs detail field names, null semantics, scope isolation', () => {
  it('normalises the LIST names and the DETAIL names into the same provenance shape', () => {
    const detail = parseTop100Detail(detailBody([product()]), 'SYN-S1', SCOPE)
    assert.equal(detail.configId, 'SYN-C1')
    assert.equal(detail.categoryLabel, 'SYN old label')
    assert.equal(detail.categoryNodeId, 'SYN-NODE')
    assert.equal(detail.categoryPath, 'SYN>PATH')
    assert.equal(detail.currency, 'GBP')
  })

  it('keeps zero as 0, unknown as null and an unstated A+/video as null (never false)', () => {
    const detail = parseTop100Detail(
      detailBody([product(), product({ position: 2, rank: null, majorCategoryRank: null, minorCategoryRank: null, price: null, rating: null, reviewCount: null, listedAt: null, listingDays: null, hasAPlus: false, hasVideo: null })]),
      'SYN-S1',
      SCOPE,
    )
    const [a, b] = detail.products
    assert.equal(a.price, '0.00')
    assert.equal(a.reviewCount, 0)
    assert.equal(a.hasAPlus, true)
    assert.equal(a.hasVideo, null)
    assert.equal(b.price, null)
    assert.equal(b.reviewCount, null)
    assert.equal(b.listingDays, null)
    assert.equal(b.hasAPlus, false)
    assert.equal(b.hasVideo, null)
    assert.equal(b.rank, null)
  })

  it('rejects a detail or list payload of another project, site or snapshot', () => {
    assert.throws(() => parseTop100Detail(detailBody([]), 'SYN-S1', { projectId: 'SYN-PB', siteCode: 'UK' }))
    assert.throws(() => parseTop100Detail(detailBody([]), 'SYN-S1', { projectId: 'SYN-PA', siteCode: 'DE' }))
    assert.throws(() => parseTop100Detail(detailBody([]), 'SYN-OTHER', SCOPE))
  })

  it('reads the config (null when none), checks its scope and keeps the unconfirmed server reason', async () => {
    restore = stubFetch(() => jsonResponse({ config: null })).restore
    assert.equal(await fetchTop100Config(SCOPE, new AbortController().signal), null)
    restore()
    const stub = stubFetch(() => jsonResponse(configBody()))
    restore = stub.restore
    const config = await fetchTop100Config(SCOPE, new AbortController().signal)
    assert.equal(stub.calls[0].url, '/api/operations/top100/config/SYN-PA/UK')
    assert.equal(config?.categoryConfirmation.state, 'unconfirmed')
    assert.equal(config?.categoryConfirmation.unavailableReason, 'SYN server reason')
    assert.equal(config?.dispatchBlock?.blockCode, 'categoryUnconfirmed')
    assert.equal(config?.lastSnapshot?.categoryLabel, 'SYN old label')
    restore()
    restore = stubFetch(() => jsonResponse(configBody({ siteCode: 'DE' }))).restore
    await assert.rejects(() => fetchTop100Config(SCOPE, new AbortController().signal), (e: unknown) => e instanceof ApiError && e.kind === 'invalid')
  })

  it('sends exactly one of date or from+to, and the default TODAY query carries the server business date', async () => {
    const page = (echo: Record<string, unknown>) => ({ snapshots: [listSnapshot()], limit: 20, offset: 0, hasMore: false, queryEcho: { projectId: 'SYN-PA', siteCode: 'UK', ...echo }, businessTimeZone: 'Asia/Shanghai', businessDate: '2026-10-28', asOf: null })
    const stub = stubFetch(() => jsonResponse(page({})))
    restore = stub.restore
    const today = buildSnapshotQuery(SCOPE, TODAY_FILTER, '2026-10-28', null, null, 0)
    await fetchTop100Snapshots(today, new AbortController().signal)
    const range = buildSnapshotQuery(SCOPE, { mode: 'range', date: null, from: '2026-10-01', to: '2026-10-07' }, '2026-10-28', 'SYN-C1', 'sellersprite', 20)
    await fetchTop100Snapshots(range, new AbortController().signal)
    const urlOf = (i: number) => new URL(stub.calls[i].url, 'http://x')
    assert.equal(urlOf(0).searchParams.get('date'), '2026-10-28')
    assert.equal(urlOf(0).searchParams.has('from'), false)
    assert.equal(urlOf(1).searchParams.has('date'), false)
    assert.equal(urlOf(1).searchParams.get('from'), '2026-10-01')
    assert.equal(urlOf(1).searchParams.get('to'), '2026-10-07')
    assert.equal(urlOf(1).searchParams.get('categoryConfigId'), 'SYN-C1')
    assert.equal(urlOf(1).searchParams.get('offset'), '20')
    // history is not implicitly limited to the current configuration
    assert.equal(urlOf(0).searchParams.has('categoryConfigId'), false)
  })

  it('rejects a list whose echo names another scope', async () => {
    const body = { snapshots: [], limit: 20, offset: 0, hasMore: false, queryEcho: { projectId: 'SYN-PB', siteCode: 'UK' }, businessDate: '2026-10-28', asOf: null }
    restore = stubFetch(() => jsonResponse(body)).restore
    const query: Top100SnapshotQuery = buildSnapshotQuery(SCOPE, TODAY_FILTER, '2026-10-28', null, null, 0)
    await assert.rejects(() => fetchTop100Snapshots(query, new AbortController().signal), (e: unknown) => e instanceof ApiError && e.kind === 'invalid')
  })

  it('reads one snapshot detail through its own id', async () => {
    const stub = stubFetch(() => jsonResponse(detailBody([product()])))
    restore = stub.restore
    const detail = await fetchTop100Snapshot(SCOPE, 'SYN-S1', new AbortController().signal)
    assert.equal(stub.calls[0].url, '/api/operations/top100/snapshots/SYN-S1')
    assert.equal(detail.products.length, 1)
  })
})

describe('top100 writes: exact bodies, scope checks and uncertain outcomes', () => {
  it('PUTs the full setting; pause is the same setting with enabled:false', async () => {
    const stub = stubFetch(() => jsonResponse(configBody({ enabled: false })))
    restore = stub.restore
    const saved = await saveTop100Config(SCOPE, { label: 'SYN label', providerId: 'sellersprite', categoryNodeId: 'SYN-NODE', categoryPath: null, enabled: false }, new AbortController().signal)
    assert.equal(stub.calls[0].method, 'PUT')
    assert.equal(stub.calls[0].url, '/api/operations/top100/config/SYN-PA/UK')
    assert.deepEqual(stub.calls[0].body, { label: 'SYN label', providerId: 'sellersprite', categoryNodeId: 'SYN-NODE', categoryPath: null, enabled: false })
    assert.equal(saved.enabled, false)
  })

  it('DELETEs a setting, POSTs refresh with scope only and stops exactly one run', async () => {
    let stub = stubFetch(() => jsonResponse({ removed: true, configId: 'SYN-C1' }))
    restore = stub.restore
    assert.equal(await deleteTop100Config(SCOPE, new AbortController().signal), true)
    assert.equal(stub.calls[0].method, 'DELETE')
    restore()
    stub = stubFetch(() => jsonResponse({ run: runBody(), warnings: [] }))
    restore = stub.restore
    const run = await refreshTop100(SCOPE, new AbortController().signal)
    assert.deepEqual(stub.calls[0].body, { projectId: 'SYN-PA', siteCode: 'UK' })
    assert.equal(run.state, 'processing')
    restore()
    stub = stubFetch(() => jsonResponse({ run: runBody({ stopRequestedAt: '2026-10-28T09:05:00+08:00' }), stopRequestedAt: '2026-10-28T09:05:00+08:00' }))
    restore = stub.restore
    const stopped = await stopTop100Run(SCOPE, 'SYN-R1', new AbortController().signal)
    assert.equal(stub.calls[0].url, '/api/operations/top100/runs/SYN-R1/stop')
    assert.equal(stopped.stopRequestedAt, '2026-10-28T09:05:00+08:00')
    restore()
    restore = stubFetch(() => jsonResponse({ run: runBody({ runId: 'SYN-OTHER' }) })).restore
    await assert.rejects(() => stopTop100Run(SCOPE, 'SYN-R1', new AbortController().signal), (e: unknown) => e instanceof ApiError && e.kind === 'invalid')
  })

  it('surfaces 409 block code + reason, 400 detail, 503 reason; a network failure is network (not a refusal)', async () => {
    restore = stubFetch(() => jsonResponse({ blockCode: 'categoryUnconfirmed', title: 'categoryUnconfirmed', unavailableReason: 'SYN contract' }, 409)).restore
    await assert.rejects(() => refreshTop100(SCOPE, new AbortController().signal), (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === 'categoryUnconfirmed' && e.reason === 'SYN contract')
    restore()
    restore = stubFetch(() => jsonResponse({ title: 'invalidLabel', detail: 'SYN detail' }, 400)).restore
    await assert.rejects(
      () => saveTop100Config(SCOPE, { label: '', providerId: 'sellersprite', categoryNodeId: 'x', categoryPath: null, enabled: true }, new AbortController().signal),
      (e: unknown) => e instanceof ApiError && e.status === 400 && e.detail === 'SYN detail',
    )
    restore()
    restore = stubFetch(() => jsonResponse({ title: 'top100DataLayerUnavailable', unavailableReason: 'SYN layer', detail: 'SYN layer' }, 503)).restore
    await assert.rejects(() => fetchTop100Config(SCOPE, new AbortController().signal), (e: unknown) => e instanceof ApiError && e.kind === 'unavailable' && e.reason === 'SYN layer')
    restore()
    restore = stubFetch(() => Promise.reject(new TypeError('SYN offline'))).restore
    await assert.rejects(() => saveTop100Config(SCOPE, { label: 'a', providerId: 'sellersprite', categoryNodeId: 'x', categoryPath: null, enabled: true }, new AbortController().signal), (e: unknown) => e instanceof ApiError && e.kind === 'network')
  })
})

describe('top100 display rules', () => {
  it('shows rank from the provider, never the row position, with major/minor when stated', () => {
    const view = rankView(parseTop100Detail(detailBody([product({ position: 9, rank: null, majorCategoryRank: 55, minorCategoryRank: 2 })]), 'SYN-S1', SCOPE).products[0])
    assert.equal(view.rank, null)
    assert.equal(view.position, 9)
    assert.ok(/大类排名 55/.test(rankTitle(view)))
    assert.ok(/小类「SYN minor」排名 2/.test(rankTitle(view)))
    assert.equal(rankTitle({ rank: null, major: null, minor: null, minorName: null, position: 4 }), '未提供排名')
  })

  it('formats unknown as dash and keeps zero; price carries the currency', () => {
    assert.equal(formatCount(null), '-')
    assert.equal(formatCount(0), '0')
    assert.equal(formatListingDays(0), '0 天')
    assert.equal(formatListingDays(null), '-')
    assert.equal(formatPrice('1234.50', 'GBP'), '£1,234.50')
    assert.equal(formatPrice('0.00', 'EUR'), '€0.00')
    assert.equal(formatPrice(null, 'GBP'), '-')
  })

  it('maps true to a check mark, false to a dash, and unknown to a dash with a "not provided" label', () => {
    assert.equal(flagView(true, 'ops.t100.col.aplus').text, '✓')
    assert.equal(flagView(false, 'ops.t100.col.aplus').text, '-')
    assert.equal(flagView(false, 'ops.t100.col.aplus').label, 'A+：无')
    const unknown = flagView(null, 'ops.t100.col.video')
    assert.equal(unknown.text, '-')
    assert.equal(unknown.kind, 'unknown')
    assert.equal(unknown.label, '视频：未提供')
  })

  it('only trusts https Amazon site links with a /dp/<ASIN> path and https images', () => {
    assert.equal(safeAmazonUrl('https://www.amazon.co.uk/dp/B0SYNTHET1'), 'https://www.amazon.co.uk/dp/B0SYNTHET1')
    for (const bad of ['http://www.amazon.de/dp/B0SYNTHET1', 'https://evil.example/dp/B0SYNTHET1', 'javascript:alert(1)', 'https://www.amazon.de/dp/B0SYNTHET1?x=1', 'https://user@www.amazon.de/dp/B0SYNTHET1', 'https://www.amazon.de/gp/B0SYNTHET1']) {
      assert.equal(safeAmazonUrl(bad), null, bad)
    }
    assert.equal(safeHttpsUrl('https://example.invalid/a.jpg'), 'https://example.invalid/a.jpg')
    assert.equal(safeHttpsUrl('http://example.invalid/a.jpg'), null)
    assert.equal(safeHttpsUrl('data:image/png;base64,AAAA'), null)
  })

  it('validates the date filter before any request', () => {
    assert.equal(validateDateFilter(TODAY_FILTER), null)
    assert.equal(validateDateFilter({ mode: 'date', date: null, from: null, to: null }), 'dateMissing')
    assert.equal(validateDateFilter({ mode: 'date', date: '2026-02-30', from: null, to: null }), 'dateMissing')
    assert.equal(validateDateFilter({ mode: 'range', date: null, from: '2026-10-05', to: '2026-10-01' }), 'rangeOrder')
    assert.equal(validateDateFilter({ mode: 'range', date: null, from: '2025-01-01', to: '2026-10-01' }), 'rangeTooLong')
    assert.equal(validateDateFilter({ mode: 'range', date: null, from: '2026-01-01', to: '2026-12-31' }), null)
    assert.equal(validateDateFilter({ mode: 'range', date: null, from: null, to: '2026-10-01' }), 'rangeMissing')
  })

  it('derives the schedule state: none, paused, unavailable (contract/scheduler/data layer), transient busy, ready', () => {
    assert.equal(scheduleView(null).state, 'none')
    const base = fetchlessConfig()
    const confirmed = { ...base, categoryConfirmation: { state: 'confirmed' as const, unavailableReason: null } }
    assert.equal(scheduleView({ ...base, enabled: false }).state, 'paused')

    // an unconfirmed category contract is unavailable, with the server reason attached
    const unconfirmed = scheduleView(base)
    assert.equal(unconfirmed.state, 'unavailable')
    assert.equal(unconfirmed.blockCode, 'categoryUnconfirmed')

    // confirmed + no block + installed layer = the configured daily specification
    assert.equal(scheduleView(confirmed).state, 'ready')

    // scheduler problems must never read as an active schedule, and the reason is kept
    for (const blockCode of ['notConfigured', 'timezoneUnverified', 'schedulerUnreachable', 'credentialsMissing', 'something-new']) {
      const view = scheduleView({ ...confirmed, dispatchBlock: { blockCode, unavailableReason: 'SYN why' } })
      assert.equal(view.state, 'unavailable', blockCode)
      assert.equal(view.blockCode, blockCode)
      assert.ok(view.reason?.includes('SYN why'), blockCode)
    }
    const noLayer = scheduleView({ ...confirmed, dataLayer: 'unavailable' })
    assert.equal(noLayer.state, 'unavailable')

    // an active run is transient: not "unavailable"
    assert.equal(scheduleView({ ...confirmed, dispatchBlock: { blockCode: 'activeRun', unavailableReason: null } }).state, 'busy')
    // paused wins over everything else
    assert.equal(scheduleView({ ...base, enabled: false, dispatchBlock: { blockCode: 'notConfigured', unavailableReason: null } }).state, 'paused')
  })

  it('gives a different signature to a different scope, date or page so a late list is never merged', () => {
    const a = buildSnapshotQuery(SCOPE, TODAY_FILTER, '2026-10-28', null, null, 0)
    const b = buildSnapshotQuery({ projectId: 'SYN-PA', siteCode: 'DE' }, TODAY_FILTER, '2026-10-28', null, null, 0)
    const c = buildSnapshotQuery(SCOPE, TODAY_FILTER, '2026-10-28', null, null, 20)
    assert.notEqual(querySignature('k1', a), querySignature('k2', b))
    assert.notEqual(querySignature('k1', a), querySignature('k1', c))
  })
})

function fetchlessConfig() {
  const body = configBody().config
  return {
    ...body,
    openRun: null,
    lastRun: null,
    lastSnapshot: null,
    dispatchBlock: null,
    categoryConfirmation: { state: 'unconfirmed' as const, unavailableReason: 'SYN' },
    dataLayer: 'installed' as const,
    siteCode: 'UK' as const,
  }
}
