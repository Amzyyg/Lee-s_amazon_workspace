// Amazon browser monitor frontend (offline, no browser, no network, no DOM). SYNTHETIC values only: passing tests do NOT prove the
// real API, real data or the visual result. Covers the contract parsers (incl. shop-day, rating evidence, rank slots), the pure
// display model (date defaults, honest states, stars / price / offers, hour-over-hour trend, rank pivot, late-response guards),
// the GET helpers with a stubbed fetch, SSR markup safety and static wiring.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, describe, it } from 'node:test'
import { createSSRApp, h, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import {
  fetchAmzKeywords,
  fetchAmzOptions,
  fetchAmzRuns,
  fetchAmzShopDay,
  parseAmzKeywords,
  parseAmzOptions,
  parseAmzProduct,
  parseAmzRun,
  parseAmzShopDay,
  parseAmzAutomationResult,
  parseAmzTarget,
  putAmzAutomation,
  putAmzTargetEnabled,
  ratingFromText,
} from '../src/api/amazonMonitor'
import { ApiError } from '../src/api/http'
import { NAVIGATION } from '../src/config/navigation'
import { t } from '../src/i18n'
import type { AmzKeywordHour, AmzKeywordMatrixRow, AmzKeywords, AmzProduct, AmzProducts, AmzRankSlot, AmzRun, AmzShopDay, AmzShopDayQuery, AmzTarget } from '../src/types/amazonMonitor'
import AmzImage from '../src/views/operations/amazonMonitor/AmzImage.vue'
import AmzKeywordMatrix from '../src/views/operations/amazonMonitor/AmzKeywordMatrix.vue'
import AmzKeywordPivot from '../src/views/operations/amazonMonitor/AmzKeywordPivot.vue'
import AmzProductCards from '../src/views/operations/amazonMonitor/AmzProductCards.vue'
import AmzProductTable from '../src/views/operations/amazonMonitor/AmzProductTable.vue'
import AmzRequestState from '../src/views/operations/amazonMonitor/AmzRequestState.vue'
import AmzTargetRail from '../src/views/operations/amazonMonitor/AmzTargetRail.vue'
import AmzKeywordPicker from '../src/views/operations/amazonMonitor/AmzKeywordPicker.vue'
import { enAmazonMonitor } from '../src/i18n/en.amazonMonitor'
import { zhCNAmazonMonitor } from '../src/i18n/zh-CN.amazonMonitor'
import {
  adjacentDate,
  automationKind,
  availableRunDates,
  buildHourColumns,
  buildRankPivot,
  classifyAmzError,
  cleanSourceText,
  comparisonNoteKey,
  defaultTargetId,
  groupBySite,
  hourDetailState,
  isSkippedDetail,
  keywordsMatch,
  offerChips,
  orDash,
  priceText,
  productsMatch,
  ratingText,
  resolveRunDate,
  resolveTargetId,
  rowCells,
  runForDate,
  safeHttpUrl,
  shiftDay,
  shopDayMatch,
  shortTitle,
  starFill,
} from '../src/views/operations/amazonMonitor/amazonMonitorModel'
import { useRequest } from '../src/composables/useRequest'
import { useAmzSwitches } from '../src/views/operations/amazonMonitor/useAmzSwitches'
import AmzCollectionSwitch from '../src/views/operations/amazonMonitor/AmzCollectionSwitch.vue'
import type { AmzOptions } from '../src/types/amazonMonitor'

const run = (over: Partial<AmzRun> = {}): AmzRun => ({
  id: 'r1', targetId: 't1', targetType: 'shop', site: 'UK', runDate: '2026-11-15', slot: '1', createdAt: '2026-11-15T01:00:00Z',
  updatedAt: null, state: 'completed', listingComplete: true, published: false, error: null, ...over,
})
const rawRun = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ ...run(), ...over })
const target = (over: Partial<AmzTarget> = {}): AmzTarget => ({
  id: 't1', type: 'shop', site: 'UK', name: 'Shop', sellerId: null, asin: null, keyword: null, enabled: true, revision: '1', ...over,
})
const product = (over: Partial<AmzProduct> = {}): AmzProduct => ({
  runId: 'r1', asin: 'B000000001', title: 'Title', imageUrl: null, url: null, brand: null, price: null, listPrice: null, currency: null,
  rating: null, ratingValue: null, reviewsCount: null, coupon: null, promotion: null, dealBadge: null, isLightningDeal: false, isLimitedTimeDeal: false,
  badge: null, firstObservedDate: null, detailStatus: null, detailReason: null, isListing: true, ...over,
})
const item = (over: Partial<AmzProduct> = {}, isNew: boolean | null = null) => ({ product: product(over), isNew })
const hourEntry = (hour: number, over: Partial<AmzKeywordHour> = {}): AmzKeywordHour => ({
  hour, run: run({ id: `h${hour}`, targetType: 'keyword' }), resultCount: 5, complete: true, ...over,
})
const keywords = (over: Partial<AmzKeywords> = {}): AmzKeywords => ({
  targetId: 'k1', date: '2026-11-15', scope: 'organic', topN: 20, hours: [], matrix: [], rankSlots: [], selectedHour: null, selectedRun: null,
  results: [], page: 1, pageSize: 20, total: 0, truncated: false, warnings: [], ...over,
})
const shopDay = (over: Partial<AmzShopDay> = {}): AmzShopDay => ({
  targetId: 's1', date: '2026-11-17', previousDate: '2026-11-16', view: 'all', comparisonStatus: 'comparable', counts: { all: 3, added: 1, removed: 2 },
  page: 1, pageSize: 20, total: 3, items: [], warnings: [], ...over,
})

describe('contract parsers', () => {
  it('keeps the automation flag tri-state: absent / null is unknown, never false', () => {
    const base = { targets: [], automationRevision: null, configWritable: false, generatedAt: '2026-11-16T00:00:00Z', warnings: [] }
    assert.equal(parseAmzOptions(base).automationEnabled, null)
    assert.equal(parseAmzOptions({ ...base, automationEnabled: null }).automationEnabled, null)
    assert.equal(parseAmzOptions({ ...base, automationEnabled: false }).automationEnabled, false)
    assert.equal(parseAmzOptions({ ...base, automationEnabled: true }).automationEnabled, true)
    assert.throws(() => parseAmzOptions({ ...base, automationEnabled: 'on' }))
  })

  it('requires the options keys and validates both PUT responses without losing bigint revisions', () => {
    const base = { targets: [target()], automationEnabled: false, automationRevision: '9007199254740993', configWritable: true, generatedAt: 'now', warnings: [] }
    assert.equal(parseAmzOptions(base).automationRevision, '9007199254740993')
    assert.equal(parseAmzOptions(base).configWritable, true)
    assert.equal(parseAmzOptions({ ...base, automationRevision: null }).automationRevision, null)
    for (const patch of [{ automationRevision: undefined }, { automationRevision: 1 }, { configWritable: undefined }, { configWritable: 'true' }]) assert.throws(() => parseAmzOptions({ ...base, ...patch }))
    assert.deepEqual(parseAmzAutomationResult({ automationEnabled: true, automationRevision: '9007199254740994' }), { automationEnabled: true, automationRevision: '9007199254740994' })
    assert.throws(() => parseAmzAutomationResult({ automationEnabled: null, automationRevision: '2' }))
    assert.throws(() => parseAmzAutomationResult({ automationEnabled: true, automationRevision: 2 }))
    assert.equal(parseAmzTarget(target({ enabled: false, revision: '9007199254740994' })).enabled, false)
    assert.throws(() => parseAmzTarget({ ...target(), revision: 2 }))
  })

  it('preserves source run values: slot text or integer as text, unknown state, nullable error', () => {
    const parsed = parseAmzRun(rawRun({ slot: 3, state: 'weird-state', error: null, updatedAt: null }))
    assert.equal(parsed.slot, '3')
    assert.equal(parsed.state, 'weird-state')
    assert.equal(parsed.error, null)
    assert.equal(parseAmzRun(rawRun({ slot: '20:00' })).slot, '20:00')
    assert.throws(() => parseAmzRun(rawRun({ slot: 1.5 })))
    assert.throws(() => parseAmzRun(rawRun({ published: 'yes' })))
  })

  it('keeps null product fields null, a "0" price real, and derives a rating only from unambiguous evidence', () => {
    const { ratingValue: _r, dealBadge: _d, isLightningDeal: _l, isLimitedTimeDeal: _t, ...older } = product({ price: '0' })
    const parsed = parseAmzProduct(older)
    assert.equal(parsed.price, '0')
    assert.equal(parsed.rating, null)
    assert.equal(parsed.ratingValue, null, 'no rating text -> no rating, never 0')
    assert.equal(parsed.dealBadge, null)
    assert.equal(parsed.isLightningDeal, false)
    assert.equal(parsed.isLimitedTimeDeal, false)
    assert.equal(parseAmzProduct({ ...older, rating: '3,9 von 5 Sternen', reviewsCount: '15693' }).ratingValue, 3.9)
    assert.equal(parseAmzProduct({ ...older, rating: 'Neu', reviewsCount: null }).ratingValue, null, 'ambiguous text stays unknown')
    assert.equal(parseAmzProduct({ ...older, rating: '3,9 von 5 Sternen', ratingValue: null }).ratingValue, null, 'an explicit server null is never overridden')
    assert.equal(parseAmzProduct({ ...older, rating: 'x', ratingValue: 4.25 }).ratingValue, 4.25, 'server value wins')
    assert.throws(() => parseAmzProduct({ ...older, ratingValue: 7 }))
    assert.throws(() => parseAmzProduct({ ...older, isLightningDeal: 'yes' }))
    assert.equal(parseAmzProduct({ ...older, isLightningDeal: true, dealBadge: 'Blitzangebot' }).isLightningDeal, true)
    assert.throws(() => parseAmzProduct({ runId: 'r', asin: 'B', title: null }))
    assert.equal(ratingFromText('4.5 out of 5 stars'), 4.5)
    assert.equal(ratingFromText('4,5/5'), 4.5)
    assert.equal(ratingFromText('5つ星のうち4.2'), 4.2)
    assert.equal(ratingFromText('15693 Bewertungen'), null)
    assert.equal(ratingFromText(''), null)
  })

  it('parses the shop-day contract with unknown counts / total and nullable NEW, rejecting malformed values', () => {
    const raw = {
      ...shopDay({ comparisonStatus: 'missingPrevious', counts: { all: 3, added: null, removed: null }, total: null }),
      items: [{ product: product({ asin: 'B1' }), isNew: null }, { product: product({ asin: 'B2' }), isNew: true }],
    }
    const parsed = parseAmzShopDay(raw)
    assert.equal(parsed.counts.added, null, 'unknown delta is null, not 0')
    assert.equal(parsed.counts.all, 3)
    assert.equal(parsed.total, null)
    assert.equal(parsed.items[0]!.isNew, null)
    assert.equal(parsed.items[1]!.isNew, true)
    assert.equal(parseAmzShopDay({ ...raw, date: null, previousDate: null }).date, null)
    for (const bad of [{ view: 'new' }, { comparisonStatus: 'ok' }, { date: '17.11.2026' }, { counts: { all: -1, added: 0, removed: 0 } }, { total: 1.5 }, { items: [{ product: product(), isNew: 'yes' }] }]) {
      assert.throws(() => parseAmzShopDay({ ...raw, ...bad }), JSON.stringify(bad))
    }
  })

  it('parses keyword rank slots and page numbers; an older payload without them stays "unavailable", never page 1', () => {
    const raw = {
      ...keywords({ selectedHour: 5 }),
      hours: [hourEntry(17)],
      matrix: [{ asin: 'B1', title: null, imageUrl: null, focused: true, cells: [{ hour: 17, rank: null, placements: ['sponsored'] }] }],
      rankSlots: [{ hour: 17, rank: 3, pageNumber: 2, asin: 'B1', placement: 'sponsored' }, { hour: 17, rank: 4, pageNumber: null, asin: 'B1', placement: 'organic' }],
      results: [{ runId: 'r', asin: 'B1', position: 3, pageNumber: 2, organicPosition: null, placement: 'sponsored', title: null, url: null, imageUrl: null, price: null, listPrice: null, currency: null, rating: null, reviewsCount: null, deal: null }],
    }
    const parsed = parseAmzKeywords(raw)
    assert.equal(parsed.selectedRun, null)
    assert.equal(parsed.matrix[0]!.cells[0]!.rank, null)
    assert.equal(parsed.matrix[0]!.cells[0]!.pageNumber, null, 'absent cell page = unknown')
    assert.equal(parsed.rankSlots?.length, 2)
    assert.equal(parsed.rankSlots?.[0]!.pageNumber, 2)
    assert.equal(parsed.results[0]!.pageNumber, 2)
    const { rankSlots: _s, ...older } = raw
    assert.equal(parseAmzKeywords(older).rankSlots, null)
    assert.throws(() => parseAmzKeywords({ ...raw, rankSlots: [{ hour: 24, rank: 1, pageNumber: 1, asin: 'B', placement: 'organic' }] }))
    assert.throws(() => parseAmzKeywords({ ...raw, rankSlots: [{ hour: 1, rank: 1, pageNumber: 0, asin: 'B', placement: 'organic' }] }))
    assert.throws(() => parseAmzKeywords({ ...raw, hours: [{ ...hourEntry(24) }] }))
    assert.equal(parseAmzKeywords({ ...raw, selectedHour: null }).selectedHour, null)
  })
})

describe('date and target selection', () => {
  it('defaults to the latest stored date (not today), keeps an explicit date even without data, and never falls back', () => {
    const dates = availableRunDates([run({ runDate: '2026-11-13' }), run({ runDate: '2026-11-15' }), run({ runDate: '2026-11-15' }), run({ runDate: 'not-a-date' })])
    assert.deepEqual(dates, ['2026-11-15', '2026-11-13'])
    assert.deepEqual(resolveRunDate(dates, null), { date: '2026-11-15', pinned: false, unstored: false })
    assert.deepEqual(resolveRunDate(dates, '2026-11-13'), { date: '2026-11-13', pinned: true, unstored: false })
    assert.deepEqual(resolveRunDate(dates, '2026-11-14'), { date: '2026-11-14', pinned: true, unstored: true })
    assert.deepEqual(resolveRunDate([], null), { date: null, pinned: false, unstored: false })
    assert.equal(adjacentDate(dates, '2026-11-15', -1), '2026-11-13')
    assert.equal(adjacentDate(dates, '2026-11-15', 1), null)
    assert.equal(shiftDay('2026-03-01', -1), '2026-02-28')
    assert.equal(shiftDay('2026-12-31', 1), '2027-01-01')
  })

  it('maps a date to its stored collection: published first, else latest completed, else latest of that date only', () => {
    const runs = [run({ id: 'a', runDate: '2026-11-16', state: 'running' }), run({ id: 'b', runDate: '2026-11-16' }), run({ id: 'c', runDate: '2026-11-16', published: true }), run({ id: 'd', runDate: '2026-11-15', state: 'running' })]
    assert.equal(runForDate(runs, '2026-11-16')?.id, 'c')
    assert.equal(runForDate(runs.filter((entry) => entry.id !== 'c'), '2026-11-16')?.id, 'b')
    assert.equal(runForDate(runs, '2026-11-15')?.id, 'd', 'partial evidence stays reachable')
    assert.equal(runForDate(runs, '2026-11-14'), null, 'no other date substitutes')
  })

  it('selects the first enabled target but keeps a disabled target selectable; keywords group by exact site', () => {
    const off = target({ id: 'off', enabled: false })
    const on = target({ id: 'on' })
    assert.equal(defaultTargetId([off, on]), 'on')
    assert.equal(defaultTargetId([off]), 'off')
    assert.equal(defaultTargetId([]), null)
    assert.equal(resolveTargetId([off, on], 'off'), 'off')
    assert.equal(resolveTargetId([off, on], 'gone'), 'on')
    const groups = groupBySite([target({ id: 'k1', site: 'Amazon.de' }), target({ id: 'k2', site: 'Amazon.co.uk' }), target({ id: 'k3', site: 'Amazon.de', enabled: false })])
    assert.deepEqual(groups.map((group) => [group.site, group.targets.map((entry) => entry.id)]), [['Amazon.de', ['k1', 'k3']], ['Amazon.co.uk', ['k2']]])
  })
})

describe('honest states and value formatting', () => {
  it('classifies the contract error codes distinctly (not configured is not unavailable is not empty)', () => {
    const e = (kind: ApiError['kind'], status: number | null, code: string | null): ApiError => new ApiError(kind, 'x', status, null, code)
    assert.equal(classifyAmzError(e('unavailable', 503, 'amazonMonitorNotConfigured')), 'notConfigured')
    assert.equal(classifyAmzError(e('unavailable', 503, 'amazonMonitorUnavailable')), 'unavailable')
    assert.equal(classifyAmzError(e('unavailable', 503, null)), 'unavailable')
    assert.equal(classifyAmzError(e('http', 400, 'invalidAmazonMonitorQuery')), 'invalidQuery')
    assert.equal(classifyAmzError(e('http', 404, 'amazonMonitorNotFound')), 'notFound')
    assert.equal(classifyAmzError(e('http', 404, null)), 'notFound')
    assert.equal(classifyAmzError(e('http', 401, 'loginRequired')), 'loginRequired')
    assert.equal(classifyAmzError(e('network', null, null)), 'network')
    assert.equal(classifyAmzError(e('invalid', 200, null)), 'invalid')
    assert.equal(classifyAmzError(e('http', 500, null)), 'http')
  })

  it('maps the automation flag to on / off / unknown only', () => {
    assert.equal(automationKind(true), 'on')
    assert.equal(automationKind(false), 'off')
    assert.equal(automationKind(null), 'unknown')
  })

  it('links and loads only safe http(s) URLs', () => {
    assert.equal(safeHttpUrl('https://www.amazon.co.uk/dp/B000000001'), 'https://www.amazon.co.uk/dp/B000000001')
    assert.equal(safeHttpUrl('http://example.com/a'), 'http://example.com/a')
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.test/x', '/relative', 'https://user:pw@example.com/', '', '   ', 'not a url', null, undefined]) {
      assert.equal(safeHttpUrl(bad as string | null), null, String(bad))
    }
  })

  it('never turns missing into zero, never infers a currency, and renders a price that already carries its symbol once', () => {
    assert.equal(orDash(null), '—')
    assert.equal(orDash('0'), '0')
    assert.equal(orDash(0), '0')
    assert.equal(priceText(null, 'GBP'), '—')
    assert.equal(priceText('19.99', null), '19.99')
    assert.equal(priceText('0', 'GBP'), '0 GBP')
    assert.equal(priceText('32,34 €', 'EUR'), '32,34 € EUR', 'a symbol is not a code: the explicit source code is kept (attachment example)')
    assert.equal(priceText('32,34 EUR', 'EUR'), '32,34 EUR', 'an already present code is not appended twice')
    assert.equal(priceText('32,34 eur', 'EUR'), '32,34 eur')
    assert.equal(priceText('32,34 €', null), '32,34 €', 'no inferred currency')
    assert.equal(priceText('1.234,50', 'EUR'), '1.234,50 EUR')
    assert.equal(ratingText(null, null), '—')
    assert.equal(ratingText('4.5', null), '4.5 (—)')
    assert.equal(isSkippedDetail('skipped_by_policy'), true)
    assert.equal(isSkippedDetail(null), false)
  })

  it('fills stars from the real fraction, truncates titles by Unicode characters, and cleans markup out of offer text', () => {
    assert.equal(starFill(3.9), '78%')
    assert.equal(starFill(5), '100%')
    assert.equal(starFill(0), '0%')
    assert.equal(starFill(null), null)
    const title = 'Akku-Laubbläser 🍂 mit Turbo-Gebläse und zwei Akkus'
    assert.equal(shortTitle(title), `${Array.from(title).slice(0, 30).join('')}…`)
    assert.equal(Array.from(shortTitle(title)).length, 31)
    assert.equal(shortTitle('Kurz'), 'Kurz')
    assert.equal(cleanSourceText('<span class="a">Spare 10 %</span> .a-color-price{color:#B12704} mit Coupon'), 'Spare 10 % mit Coupon')
    assert.equal(cleanSourceText('<style>.x{a:b}</style>&nbsp;'), '')
  })

  it('builds offer chips only from present evidence: coupon, red deals incl. lightning / limited, promotion, neutral badge', () => {
    assert.deepEqual(offerChips(product()), [], 'missing coupon / promotion -> no labels or placeholders')
    const chips = offerChips(product({ coupon: '5 % Coupon', isLightningDeal: true, dealBadge: 'Blitzangebot', promotion: '<b>2 für 1</b>', badge: 'Bestseller' }))
    assert.deepEqual(chips.map((chip) => chip.kind), ['coupon', 'deal', 'promotion', 'badge'])
    assert.equal(chips[1]!.label, t('amz.offer.lightning'))
    assert.equal(chips[2]!.text, '2 für 1')
    assert.equal(offerChips(product({ isLimitedTimeDeal: true }))[0]!.label, t('amz.offer.limited'))
    assert.deepEqual(offerChips(product({ coupon: '   ' })), [], 'blank text is not an offer')
    assert.deepEqual(offerChips(product({ coupon: '<span class="x"></span>', promotion: '<style>.a{color:red}</style>', dealBadge: '<b></b>', badge: '&nbsp;' })), [], 'markup / style-only strings are no evidence')
    assert.deepEqual(offerChips(product({ isLightningDeal: true, dealBadge: '<i></i>' })).map((chip) => [chip.kind, chip.label, chip.text]), [['deal', t('amz.offer.lightning'), '']], 'an authoritative deal flag stays without text')
  })

  it('shows a stale response only for the selected identity (late-response guards)', () => {
    const data: AmzProducts = { targetId: 't1', run: run({ id: 'r1' }), page: 1, pageSize: 20, total: 0, products: [], warnings: [] }
    assert.equal(productsMatch(data, 't1', 'r1'), true)
    assert.equal(productsMatch(data, 't2', 'r1'), false)
    assert.equal(productsMatch(data, 't1', 'r2'), false)
    const follow: AmzShopDayQuery = { targetId: 's1', date: null, view: 'all', q: '', page: 1, pageSize: 20 }
    assert.equal(shopDayMatch(shopDay(), follow, follow), true, 'following latest accepts the server-resolved date')
    assert.equal(shopDayMatch(shopDay(), follow, { ...follow, page: 2, q: 'x' }), true, 'page / search keep the same identity while refreshing')
    assert.equal(shopDayMatch(shopDay(), follow, { ...follow, view: 'added' }), false)
    assert.equal(shopDayMatch(shopDay(), follow, { ...follow, targetId: 's2' }), false)
    const pinned = { ...follow, date: '2026-11-15' }
    assert.equal(shopDayMatch(shopDay(), follow, pinned), false, 'a latest-date response never stands in for a pinned date')
    assert.equal(shopDayMatch(shopDay({ date: '2026-11-15' }), pinned, pinned), true)
    assert.equal(comparisonNoteKey('comparable'), null)
    assert.equal(comparisonNoteKey('missingPrevious'), 'amz.day.status.missingPrevious')
    const kw = keywords({ selectedHour: 17 })
    const query = { targetId: 'k1', date: '2026-11-15', scope: 'organic' as const, topN: 20, hour: null, page: 1, pageSize: 20 }
    assert.equal(keywordsMatch(kw, query), true)
    assert.equal(keywordsMatch(kw, { ...query, scope: 'all' }), false)
    assert.equal(keywordsMatch(kw, { ...query, hour: 3 }), false, 'no fallback to another hour')
  })
})

describe('keyword hours: hour-over-hour trend and the fixed-keyword pivot', () => {
  const row = (asin: string, cells: AmzKeywordMatrixRow['cells'], focused = false): AmzKeywordMatrixRow => ({ asin, title: null, imageUrl: null, focused, cells })
  const cell = (hour: number, rank: number | null, pageNumber: number | null = null, placements = ['organic']) => ({ hour, rank, pageNumber, placements })

  it('always has 24 columns and separates missing hour, partial hour and zero results', () => {
    const columns = buildHourColumns([hourEntry(17), hourEntry(18, { complete: false }), hourEntry(19, { resultCount: 0 })])
    assert.equal(columns.length, 24)
    assert.equal(columns[0]!.state, 'missing')
    assert.equal(columns[0]!.resultCount, null)
    assert.equal(columns[18]!.state, 'partial')
    assert.equal(columns[19]!.resultCount, 0, 'a real zero is kept as zero, distinct from a missing hour')
  })

  it('organic: compares with the immediately preceding hour only (8->5 up, 5->8 down, same, gap / partial / hour 0 / nonpositive neutral)', () => {
    const columns = buildHourColumns([0, 1, 2, 3, 4, 6, 7, 8, 9].map((hour) => hourEntry(hour, { complete: hour !== 8 })))
    const cells = rowCells(columns, row('B1', [cell(0, 4), cell(1, 8), cell(2, 5), cell(3, 8), cell(4, 8), cell(6, 3), cell(7, 2), cell(8, 1), cell(9, 0)]), 'organic')
    assert.equal(cells[0]!.trend, 'none', 'hour 0 has no predecessor (no midnight fallback)')
    assert.equal(cells[1]!.trend, 'down')
    assert.equal(cells[2]!.trend, 'up'); assert.equal(cells[2]!.fromRank, 8)
    assert.equal(cells[3]!.trend, 'down')
    assert.equal(cells[4]!.trend, 'same')
    assert.equal(cells[5]!.kind, 'missingHour')
    assert.equal(cells[6]!.trend, 'none', 'hour 5 is missing: no comparison across the gap')
    assert.equal(cells[7]!.trend, 'up')
    assert.equal(cells[8]!.trend, 'none', 'partial hour is not comparable')
    assert.equal(cells[9]!.trend, 'none', 'partial predecessor + nonpositive rank stay neutral')
  })

  it('sponsored / all: compares (page, position) lexicographically; an unknown page is never compared', () => {
    const columns = buildHourColumns([10, 11, 12, 13, 14].map((hour) => hourEntry(hour)))
    const cells = rowCells(columns, row('B1', [cell(10, 8, 1, ['sponsored']), cell(11, 3, 2, ['sponsored']), cell(12, 9, 1, ['sponsored']), cell(13, 9, null, ['sponsored']), cell(14, 2, 1, ['sponsored'])]), 'sponsored')
    assert.equal(cells[11]!.trend, 'down', 'page 2 #3 is worse than page 1 #8 although 3 < 8')
    assert.equal(cells[12]!.trend, 'up', 'page 1 #9 is better than page 2 #3')
    assert.equal(cells[13]!.trend, 'none', 'unknown page')
    assert.equal(cells[14]!.trend, 'none', 'predecessor page unknown')
    assert.equal(cells[11]!.pageNumber, 2)
  })

  it('pivots the actual rank slots: one row per real rank key, repeat ASINs and tied occupants kept, page 2 positions distinct', () => {
    const columns = buildHourColumns([hourEntry(13), hourEntry(14), hourEntry(15, { complete: false })])
    const slots: AmzRankSlot[] = [
      { hour: 13, rank: 1, pageNumber: 1, asin: 'BAAAAAAAA1', placement: 'sponsored' },
      { hour: 13, rank: 5, pageNumber: 1, asin: 'BAAAAAAAA1', placement: 'sponsored' },
      { hour: 13, rank: 1, pageNumber: 2, asin: 'BBBBBBBBB2', placement: 'sponsored' },
      { hour: 14, rank: 1, pageNumber: 1, asin: 'BCCCCCCCC3', placement: 'sponsored' },
      { hour: 14, rank: 1, pageNumber: 1, asin: 'BDDDDDDDD4', placement: 'sponsored' },
    ]
    const rows = buildRankPivot(columns, slots, 'sponsored')
    assert.deepEqual(rows.map((entry) => [entry.pageNumber, entry.rank]), [[1, 1], [1, 5], [2, 1]], 'no invented slot rows; page 2 #1 is its own row after page 1')
    assert.deepEqual(rows[0]!.cells[13]!.occupants.map((o) => o.asin), ['BAAAAAAAA1'])
    assert.deepEqual(rows[1]!.cells[13]!.occupants.map((o) => o.asin), ['BAAAAAAAA1'], 'the same ASIN at a second rank is kept')
    assert.deepEqual(rows[0]!.cells[14]!.occupants.map((o) => o.asin), ['BCCCCCCCC3', 'BDDDDDDDD4'], 'tied occupants of one key are both kept')
    assert.equal(rows[2]!.cells[14]!.state, 'empty')
    assert.equal(rows[2]!.cells[3]!.state, 'missingHour')
    assert.equal(rows[0]!.cells[15]!.hourState, 'partial')
    const organic = buildRankPivot(columns, [{ hour: 13, rank: 12, pageNumber: null, asin: 'B1', placement: 'organic' }], 'organic')
    assert.equal(organic[0]!.pageNumber, null, 'organic rows are cross-page organic positions')
  })

  it('tells apart no hours, a missing selected hour (no fallback), no results and results', () => {
    assert.equal(hourDetailState(keywords()), 'noHours')
    assert.equal(hourDetailState(keywords({ hours: [hourEntry(17)], selectedHour: 5, selectedRun: null })), 'missingHour')
    assert.equal(hourDetailState(keywords({ hours: [hourEntry(17)], selectedHour: 17, selectedRun: run() })), 'noResults')
  })
})

describe('GET helpers (stubbed fetch)', () => {
  const realFetch = globalThis.fetch
  afterEach(() => { globalThis.fetch = realFetch })
  const stub = (status: number, body: unknown, seen?: string[]): void => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      seen?.push(String(input))
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    }) as typeof fetch
  }

  it('exposes the contract body code on a 503 so not-configured and unavailable stay distinct', async () => {
    stub(503, { code: 'amazonMonitorNotConfigured', message: 'not configured' })
    await assert.rejects(fetchAmzOptions(null, new AbortController().signal), (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.code, 'amazonMonitorNotConfigured')
      assert.equal(classifyAmzError(error), 'notConfigured')
      return true
    })
    stub(503, { code: 'amazonMonitorUnavailable', message: 'down' })
    await assert.rejects(fetchAmzRuns('t1', new AbortController().signal), (error: unknown) => error instanceof ApiError && classifyAmzError(error) === 'unavailable')
  })

  it('maps 400 / 404 / invalid JSON shape to typed errors and never to an empty success', async () => {
    stub(404, { code: 'amazonMonitorNotFound', message: 'no' })
    await assert.rejects(fetchAmzRuns('missing', new AbortController().signal), (error: unknown) => error instanceof ApiError && classifyAmzError(error) === 'notFound')
    stub(200, { targets: 'nope' })
    await assert.rejects(fetchAmzOptions(null, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
  })

  it('sends the shop-day query with the exact names; following latest omits date, a pinned date is sent', async () => {
    const seen: string[] = []
    stub(200, shopDay(), seen)
    await fetchAmzShopDay({ targetId: 's1', date: null, view: 'all', q: '', page: 1, pageSize: 20 }, new AbortController().signal)
    await fetchAmzShopDay({ targetId: 's1', date: '2026-11-15', view: 'removed', q: 'akku', page: 2, pageSize: 50 }, new AbortController().signal)
    assert.match(seen[0]!, /\/api\/amazon-monitor\/shop-day\?/)
    assert.ok(!seen[0]!.includes('date='), 'latest is resolved by the server')
    for (const part of ['targetId=s1', 'date=2026-11-15', 'view=removed', 'q=akku', 'page=2', 'pageSize=50']) assert.ok(seen[1]!.includes(part), part)
  })

  it('sends keyword queries with the exact contract names; an explicit hour 0 is sent, a null hour is omitted', async () => {
    const seen: string[] = []
    stub(200, keywords(), seen)
    await fetchAmzKeywords({ targetId: 'k1', date: '2026-11-15', scope: 'all', topN: 20, hour: 0, page: 2, pageSize: 50 }, new AbortController().signal)
    await fetchAmzKeywords({ targetId: 'k1', date: '2026-11-15', scope: 'organic', topN: 20, hour: null, page: 1, pageSize: 20 }, new AbortController().signal)
    for (const part of ['targetId=k1', 'date=2026-11-15', 'scope=all', 'topN=20', 'hour=0', 'page=2', 'pageSize=50']) assert.ok(seen[0]!.includes(part), part)
    assert.ok(!seen[1]!.includes('hour='))
  })

  it('surfaces an aborted request as "aborted" so a cancelled request is never shown as success or empty', async () => {
    const controller = new AbortController()
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })) as typeof fetch
    const pending = fetchAmzOptions(null, controller.signal)
    controller.abort()
    await assert.rejects(pending, (error: unknown) => error instanceof ApiError && error.kind === 'aborted')
  })
})

describe('server-rendered markup (SSR, no DOM)', () => {
  const render = (component: Component, props: Record<string, unknown>): Promise<string> =>
    renderToString(createSSRApp({ render: () => h(component, props) }))

  it('renders product text as escaped text, cleans offer markup and never links an unsafe source URL', async () => {
    const hostile = item({ title: '<img src=x onerror=alert(1)>', url: 'javascript:alert(1)', imageUrl: 'javascript:alert(2)', price: '0', promotion: '<script>alert(3)</script><b>Spare 10 %</b>' })
    const html = await render(AmzProductCards, { items: [hostile], selectedKey: null })
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'))
    assert.ok(!html.includes('<img'), 'an unsafe image URL loads nothing')
    assert.ok(!html.includes('javascript:'), 'an unsafe URL is not rendered at all')
    assert.ok(!html.includes('<script') && !html.includes('alert(3)'), 'source markup in a promotion never renders')
    assert.ok(html.includes('Spare 10 %'))
    assert.ok(html.includes('>0<'), 'a zero price is shown, not hidden')
  })

  it('card order and content: compact source link, fractional stars, (reviews), 30-character title, price once, struck list price', async () => {
    const title = 'Akku Laubbläser Gebläse mit zwei Akkus und Ladegerät, 40V'
    const html = await render(AmzProductCards, { items: [item({ title, url: 'https://www.amazon.de/dp/B000000001', imageUrl: 'https://m.media-amazon.com/x.jpg', rating: '3,9 von 5 Sternen', ratingValue: 3.9, reviewsCount: '15693', price: '32,34 €', listPrice: '40,43 €', currency: 'EUR' })], selectedKey: 'r1:B000000001' })
    assert.ok(html.includes('href="https://www.amazon.de/dp/B000000001"'))
    assert.ok(html.includes('rel="noopener noreferrer nofollow"'))
    assert.ok(html.includes('referrerpolicy="no-referrer"'))
    assert.ok(html.includes('width:86px'), 'image reduced to ~86 px')
    assert.ok(html.includes(t('amz.rating.aria', { value: '3.9' })) && html.includes('width:78%'), 'amber fill = 3.9 of 5, not five full stars')
    assert.ok(html.includes('(15693)'))
    assert.ok(html.includes(`>${shortTitle(title)}<`), 'visible title is the first 30 characters')
    assert.ok(html.includes(`title="${title}"`) && html.includes(`aria-label="${title}"`), 'full title stays accessible')
    assert.ok(html.includes('>32,34 € EUR<') && !html.includes('EUR EUR'), 'current price + explicit code, once')
    assert.ok(html.includes('<s ') && html.includes('>40,43 €<') && !html.includes('40,43 € EUR'), 'source list price as supplied, subordinate')
    const metaRow = html.slice(html.indexOf('class="pc__line"'), html.indexOf('</p>', html.indexOf('class="pc__line"')))
    assert.ok(metaRow.includes('pc__asin') && metaRow.includes('st__stars') && metaRow.includes('(15693)'), 'ASIN and stars / reviews share one metadata row')
    const same = await render(AmzProductCards, { items: [item({ price: '9,99 €', listPrice: '9,99 €', currency: 'EUR' })], selectedKey: null })
    assert.ok(same.includes('<s ') && same.includes('>9,99 €<'), 'a present list price is not suppressed for equalling the current price')
    assert.ok(html.includes('pc--selected'))
    const order = ['pc__media', 'pc__asin', 'st__stars', 'pc__title', 'pc__figure'].map((name) => html.indexOf(name))
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'image, ASIN, stars, title, price in reading order')
  })

  it('NEW!! only for genuinely new links where shown; no fabricated stars or zero for missing evidence; offers coloured by kind', async () => {
    const items = [item({ asin: 'BNEW000001' }, true), item({ asin: 'BUNKNOWN01' }, null), item({ asin: 'BOLD000001', reviewsCount: '0' }, false)]
    const shown = await render(AmzProductCards, { items, selectedKey: null, showNew: true })
    assert.equal((shown.match(/class="pc__new"/g) ?? []).length, 1, 'isNew null / false never earns the badge')
    assert.ok(shown.includes(t('amz.day.newBadge')))
    assert.ok(!shown.includes('st__stars'), 'no numeric rating -> no stars')
    assert.ok(!shown.includes('pc__price') && !shown.includes('pc__figure'), 'no price -> no price row or placeholder')
    assert.ok(shown.includes('(0)'), 'a real zero review count stays (0)')
    assert.ok(shown.includes(t('amz.rating.none')))
    assert.ok(!shown.includes(t('amz.offer.coupon')) && !shown.includes(t('amz.offer.promotion')), 'missing offers render no labels')
    const hidden = await render(AmzProductCards, { items, selectedKey: null, showNew: false })
    assert.ok(!hidden.includes('class="pc__new"'))
    const offers = await render(AmzProductCards, { items: [item({ coupon: '5 €', promotion: 'Aktion', isLightningDeal: true, badge: 'Bestseller' })], selectedKey: null })
    for (const kind of ['coupon', 'promotion', 'deal', 'badge']) assert.ok(offers.includes(`of__chip--${kind}`), kind)
    assert.ok(offers.includes(t('amz.offer.lightning')))
  })

  it('shows a placeholder, not a broken image, when there is no image', async () => {
    const html = await render(AmzImage, { src: null })
    assert.ok(!html.includes('<img'))
    assert.ok(html.includes(t('amz.image.none')))
  })

  it('renders a not-configured error and a database-unavailable error with different titles, never as an empty list', async () => {
    const notConfigured = await render(AmzRequestState, { phase: 'error', error: new ApiError('unavailable', 'x', 503, 'owner has not configured it', 'amazonMonitorNotConfigured'), hasData: false })
    const unavailable = await render(AmzRequestState, { phase: 'error', error: new ApiError('unavailable', 'x', 503, null, 'amazonMonitorUnavailable'), hasData: false })
    assert.ok(notConfigured.includes(t('amz.error.notConfigured')))
    assert.ok(notConfigured.includes('owner has not configured it'))
    assert.ok(unavailable.includes(t('amz.error.unavailable')))
    assert.ok(!unavailable.includes(t('state.empty.title')))
  })

  it('shows loading (not empty) before the first response and the genuine empty state only with data', async () => {
    const loading = await render(AmzRequestState, { phase: 'loading', error: null, hasData: false })
    assert.ok(loading.includes(t('state.loading')))
    const empty = await render(AmzRequestState, { phase: 'success', error: null, hasData: true, isEmpty: true, emptyTitle: 'EMPTY-TITLE' })
    assert.ok(empty.includes('EMPTY-TITLE'))
    const discarded = await render(AmzRequestState, { phase: 'success', error: null, hasData: false })
    assert.ok(discarded.includes(t('amz.error.discarded')))
  })

  it('table and gallery render the same safe, escaped product values and mark the monitored ASIN', async () => {
    const hostile = item({ title: '<img src=x onerror=alert(1)>', url: 'javascript:alert(1)', price: '0', firstObservedDate: null, detailStatus: 'skipped_by_policy' })
    for (const component of [AmzProductTable, AmzProductCards]) {
      const html = await render(component, { items: [hostile], selectedKey: null, focusAsin: 'B000000001' })
      assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'))
      assert.ok(!html.includes('<img') && !html.includes('javascript:'))
      assert.ok(html.includes('>0<'), 'a zero price is shown')
      assert.ok(html.includes(t('amz.detail.skipped')), 'skipped detail stays visible')
      assert.ok(html.includes(t('amz.products.targetAsin')), 'the monitored ASIN is marked')
      assert.ok(html.includes('data-amz-open="B000000001"'), 'every product has a keyboard-reachable open control')
    }
    const table = await render(AmzProductTable, { items: [hostile], selectedKey: null })
    assert.ok(table.includes(t('amz.field.firstObservedUnknown')), 'unknown first observation stays unknown in the table')
  })

  it('target rail and keyword hierarchy expose exact identity, disabled history and the current choice', async () => {
    const rail = await render(AmzTargetRail, { targets: [target({ id: 's1', name: 'Alpha', sellerId: 'A1' }), target({ id: 's2', name: 'Beta', enabled: false })], selectedId: 's2', kind: 'shop', label: 'Shops' })
    assert.match(rail, /data-amz-target="s2"[^>]*aria-current="true"/)
    assert.ok(rail.includes(t('amz.target.disabledNote')))
    const picker = await render(AmzKeywordPicker, { targets: [target({ id: 'k1', type: 'keyword', site: 'Amazon.de', keyword: 'laubbläser', name: 'laubbläser' }), target({ id: 'k2', type: 'keyword', site: 'Amazon.co.uk', keyword: 'leaf blower', name: 'UK blower', enabled: false })], selectedId: 'k2' })
    assert.match(picker, /aria-selected="true"[^>]*data-amz-site="Amazon.co.uk"/)
    assert.ok(picker.includes('leaf blower') && picker.includes('UK blower'), 'keyword text and its distinct display name')
    assert.ok(!picker.includes('laubbläser'), 'only the active site lists its keywords')
  })

  it('fixed ASIN grid: 24 selectable hours (explicit 0), up / down colouring with arrows, page tags, no absolute rank tint', async () => {
    const columns = buildHourColumns([hourEntry(0, { resultCount: 0 }), hourEntry(13), hourEntry(14), hourEntry(17, { complete: false })])
    const cells = rowCells(columns, { asin: 'B1', title: 'Long product title for the narrow ASIN column', imageUrl: null, focused: true, cells: [{ hour: 13, rank: 8, pageNumber: 1, placements: ['sponsored'] }, { hour: 14, rank: 5, pageNumber: 2, placements: ['sponsored'] }, { hour: 17, rank: 2, pageNumber: 1, placements: ['sponsored'] }] }, 'sponsored')
    const html = await render(AmzKeywordMatrix, { columns, rows: [{ row: { asin: 'B1', title: 'Long product title for the narrow ASIN column', imageUrl: null, focused: true, cells: [] }, cells }], total: 1, selectedHour: 0, highlightAsin: null, scope: 'sponsored', topN: 20, step: 100, hasPartial: true })
    assert.equal((html.match(/data-amz-hour="/g) ?? []).length, 24)
    assert.match(html, /data-amz-hour="0"[^>]*aria-pressed="true"/)
    assert.equal((html.match(/hh--missing/g) ?? []).length, 20, 'hours without a stored run are missing, never zero')
    assert.equal((html.match(/hh--partial/g) ?? []).length, 1)
    assert.ok(html.includes('mx-cell--down') && html.includes('▼'), 'page 1 #8 -> page 2 #5 is worse')
    assert.ok(!html.includes('mx-cell--up'), 'the partial hour 17 is not marked as an improvement')
    assert.ok(html.includes('>P2<'), 'compact page tag')
    assert.ok(html.includes(t('amz.kw.trend.down', { from: t('amz.kw.rankPage', { page: 1, rank: 8 }) })), 'direction also in text, not colour only')
    assert.ok(!/mx-cell--(top|mid)/.test(html), 'no absolute rank tier background')
    assert.ok(html.includes('mx__row--focus'))
    assert.ok(html.includes('Long product title for the narrow ASIN column'), 'full title remains accessible')
  })

  it('fixed keyword pivot renders real rank rows with every occupant, page 2 rows and the same ASIN at several ranks', async () => {
    const columns = buildHourColumns([hourEntry(13), hourEntry(14)])
    const slots: AmzRankSlot[] = [
      { hour: 13, rank: 1, pageNumber: 1, asin: 'BAAAAAAAA1', placement: 'sponsored' },
      { hour: 13, rank: 4, pageNumber: 1, asin: 'BAAAAAAAA1', placement: 'organic' },
      { hour: 14, rank: 1, pageNumber: 2, asin: 'BBBBBBBBB2', placement: 'sponsored' },
    ]
    const rows = buildRankPivot(columns, slots, 'all')
    const imageA = 'https://img.example.test/product-a.jpg'
    const productsByAsin = new Map([['BAAAAAAAA1', { title: 'Title A', imageUrl: imageA }], ['BBBBBBBBB2', { title: 'Title B', imageUrl: null }]])
    const html = await render(AmzKeywordPivot, { columns, rows, total: rows.length, selectedHour: 14, highlightAsin: 'BAAAAAAAA1', focusedAsins: new Set(['BBBBBBBBB2']), productsByAsin, scope: 'all', step: 100, hasPartial: false })
    const occupants = [...html.matchAll(/data-amz-occupant="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)]
    assert.deepEqual(occupants.map(([, asin, body]) => [asin, body!.includes(`src="${imageA}"`), body!.includes('amz-img__none')]), [
      ['BAAAAAAAA1', true, false], ['BAAAAAAAA1', true, false], ['BBBBBBBBB2', false, true],
    ], 'each occupied slot shows its own ASIN image or a placeholder, never its neighbour’s')
    assert.equal((html.match(/data-amz-rank="/g) ?? []).length, 3)
    assert.equal((html.match(/data-amz-occupant="BAAAAAAAA1"/g) ?? []).length, 2, 'same ASIN shown at both of its ranks')
    assert.ok(html.includes('>P2<'), 'page 2 row is labelled')
    assert.ok(html.includes('pv-asin--hl') && html.includes('pv-asin--focus'))
    assert.deepEqual(occupants.map(([, , body]) => body!.match(/class="pv-asin__pl[^>]*>([^<]*)</)?.[1]), ['sponsored','organic','sponsored'].map(p => t(p === 'organic' ? 'amz.placement.organic' : 'amz.placement.sponsored')))
    for (const scope of ['organic','sponsored'] as const) {
      const single = buildRankPivot(columns, slots.filter(s => s.placement === scope), scope)
      const filtered = await render(AmzKeywordPivot, { columns, rows: single, total: single.length, selectedHour: 13, highlightAsin: null, focusedAsins: new Set(), productsByAsin, scope, step: 100, hasPartial: false })
      assert.ok(filtered.includes(`>${t(`amz.placement.${scope}`)}</span>`), 'full visible placement in single scope')
    }
    assert.ok(html.includes('Title A'))
    assert.equal((html.match(/data-amz-hour="/g) ?? []).length, 24)
  })
})

describe('static wiring', () => {
  const dir = 'src/views/operations/amazonMonitor'
  const files = [
    'AmazonMonitorView.vue', 'AmzAsinDay.vue', 'AmzCollectionSwitch.vue', 'AmzCreateTarget.vue', 'AmzDatePicker.vue', 'AmzDayDock.vue', 'AmzHourHead.vue', 'AmzImage.vue',
    'AmzKeywordMatrix.vue', 'AmzKeywordPicker.vue', 'AmzKeywordPivot.vue', 'AmzKeywordResults.vue', 'AmzKeywords.vue', 'AmzMerchToolbar.vue', 'AmzOffers.vue',
    'AmzProductCards.vue', 'AmzProductDrawer.vue', 'AmzProductTable.vue', 'AmzRequestState.vue', 'AmzSegmented.vue', 'AmzShopDay.vue', 'AmzStars.vue',
    'AmzTargetActions.vue', 'AmzTargetRail.vue', 'amazonMonitorModel.ts', 'useAmzRuns.ts',
  ]

  it('uses the exact dashboard title, keeps EN / zh-CN parity, and drops the removed copy and admin run panels', () => {
    assert.equal(zhCNAmazonMonitor['amz.title'], '\u4e91\u7aef\u76d1\u63a7\u770b\u677f')
    assert.equal(zhCNAmazonMonitor['amz.nav'], zhCNAmazonMonitor['amz.title'])
    assert.equal(enAmazonMonitor['amz.title'], 'Cloud Monitoring Dashboard')
    assert.deepEqual(Object.keys(zhCNAmazonMonitor).sort(), Object.keys(enAmazonMonitor).sort(), 'Chinese and English copy parity')
    assert.equal(zhCNAmazonMonitor['amz.kw.mode.asin'], '固定ASIN')
    assert.equal(zhCNAmazonMonitor['amz.kw.mode.keyword'], '固定关键词')
    assert.deepEqual([zhCNAmazonMonitor['amz.day.view.all'], zhCNAmazonMonitor['amz.day.view.added'], zhCNAmazonMonitor['amz.day.view.removed']], ['全部', '新增', '下架'])
    assert.equal(zhCNAmazonMonitor['amz.day.newBadge'], 'NEW！！')
    assert.equal(enAmazonMonitor['amz.day.newBadge'], 'NEW!!')
    const retired = [
      'amz.subtitle', 'amz.readonly', 'amz.options.generatedAt', 'amz.refresh.hint', 'amz.switch.cloudOnly', 'amz.automation.on', 'amz.automation.onDetail', 'amz.kw.dateBasis',
      'amz.run.title', 'amz.run.publication', 'amz.run.published', 'amz.run.slot', 'amz.run.state', 'amz.run.listing', 'amz.run.created', 'amz.run.updated', 'amz.run.basis.published',
      'amz.run.basis.unpublishedCompleted', 'amz.refresh.followDefault', 'amz.refresh.newerRun', 'amz.kw.date',
    ]
    for (const removed of retired) assert.ok(!(removed in enAmazonMonitor), removed)
    const view = readFileSync(`${dir}/AmazonMonitorView.vue`, 'utf8')
    assert.ok(view.includes("t('amz.title')") && view.includes('<h1'))
    assert.ok(!/generatedAt|PageFrame/.test(view), 'no generated-at line and a local page header')
    assert.ok(/role="tablist"/.test(view) && view.includes('data-amz="refresh-all"'))
    assert.ok(view.includes("ref<AmzLayout>('cards')"), 'gallery is the default layout')
    for (const name of files.filter((file) => file.endsWith('.vue'))) {
      const source = readFileSync(`${dir}/${name}`, 'utf8')
      assert.ok(!/\.createdAt|\.updatedAt|\.slot\b|\.published\b/.test(source), `${name} shows no run administration (created / updated / slot / publication)`)
    }
  })

  it('is an independent route and navigation entry in Operations and leaves the existing modules registered', () => {
    const operations = NAVIGATION.find((group) => group.labelKey === 'nav.group.operations')!
    const items = operations.entries.flatMap((entry) => ('items' in entry ? entry.items : [entry]))
    const entry = items.find((candidate) => candidate.routeName === 'amazon-monitor')
    assert.ok(entry)
    assert.equal(entry.labelKey, 'amz.nav')
    assert.ok(items.some((candidate) => candidate.routeName === 'operations'), 'the existing operations dashboard entry is untouched')
    assert.notEqual(t('amz.nav'), t('nav.operations'))
    const routes = readFileSync('src/router/index.ts', 'utf8')
    assert.ok(routes.includes("path: '/operations/amazon-monitor'"))
    assert.ok(routes.indexOf("path: '/operations/amazon-monitor'") < routes.indexOf("path: '/operations/:projectId?"), 'must precede the generic operations route')
    assert.ok(routes.includes('amazonMonitor/AmazonMonitorView.vue'))
  })

  it('never renders raw HTML or touches the DOM string APIs in any monitor file', () => {
    for (const name of files) {
      const source = readFileSync(`${dir}/${name}`, 'utf8')
      assert.ok(!/v-html|innerHTML|insertAdjacentHTML|eval\(|new Function/.test(source), name)
    }
  })

  it('one request per resolved query: layout and keyword mode are never part of a request; presentational parts never fetch', () => {
    const shop = readFileSync(`${dir}/AmzShopDayRows.vue`, 'utf8')
    const shopQuery = shop.slice(shop.indexOf('const query = computed'), shop.indexOf('const request = useRequest'))
    assert.ok(!shopQuery.includes('layout') && shopQuery.includes('date: props.date') && shopQuery.includes('view: props.view') && shopQuery.includes('targetId: props.target.id'))
    const kw = readFileSync(`${dir}/AmzKeywords.vue`, 'utf8')
    const kwQuery = kw.slice(kw.indexOf('const query = computed'), kw.indexOf('const keywords = useRequest'))
    assert.ok(!kwQuery.includes('mode'), 'fixed ASIN / fixed keyword share one response')
    assert.equal((kw.match(/keywords\.run\(/g) ?? []).length, 1)
    for (const name of ['AmzProductTable.vue', 'AmzProductCards.vue', 'AmzKeywordMatrix.vue', 'AmzKeywordPivot.vue', 'AmzTargetRail.vue', 'AmzKeywordPicker.vue', 'AmzDatePicker.vue', 'AmzStars.vue', 'AmzOffers.vue']) {
      assert.ok(!/fetchAmz|useRequest/.test(readFileSync(`${dir}/${name}`, 'utf8')), `${name} is presentational`)
    }
    const pivot = readFileSync(`${dir}/AmzKeywordPivot.vue`, 'utf8')
    assert.ok(!/matrix/.test(pivot.slice(pivot.indexOf('defineProps'), pivot.indexOf('</script>'))), 'the pivot never derives from the ASIN matrix')
  })

  it('configuration writes are confined to management of targets and switches', () => {
    const api = readFileSync('src/api/amazonMonitor.ts', 'utf8')
    assert.ok(!/'PATCH'/.test(api))
    assert.equal((api.match(/, 'DELETE'\)/g) ?? []).length, 1, 'only the versioned target deletion helper')
    assert.ok(api.includes('amzRequest(targetPath(id), {}, signal, parseAmzTarget, { expectedRevision, target }'))
    assert.ok(api.includes("= body === undefined ? 'GET' : 'PUT'"))
    for (const path of ['/options', '/runs', '/products', '/product`', '/shop-day', '/keywords', '/automation', '/targets/${encodeURIComponent(id)}/enabled']) assert.ok(api.includes(path), path)
    assert.equal((api.match(/signal, parse\w+, body\)/g) ?? []).length, 2, 'the two approved PUT helpers')
    assert.equal((api.match(/, body, 'POST'\)/g) ?? []).length, 1)
    assert.ok(api.includes("amzRequest(`${BASE}/targets`, {}, signal, parseAmzTarget, body, 'POST')"))
  })
})

describe('cloud collection switches (real composable, synthetic fetch)', () => {
  const original = globalThis.fetch
  afterEach(() => { globalThis.fetch = original })
  const sample = (patch: Partial<AmzOptions> = {}): AmzOptions => ({ targets: [target()], automationEnabled: false, automationRevision: '9007199254740993', configWritable: true, generatedAt: 'now', warnings: [], ...patch })
  function state(patch: Partial<AmzOptions> = {}) {
    const options = useRequest(fetchAmzOptions)
    options.data.value = sample(patch)
    options.phase.value = 'success'
    return { options, switches: useAmzSwitches(options) }
  }
  it('disables unknown global state and missing write configuration with visible reasons; targets retain history', async () => {
    for (const patch of [{ automationEnabled: null }, { automationRevision: null }, { configWritable: false }] as Partial<AmzOptions>[]) {
      const { switches } = state(patch)
      assert.ok(switches.globalReason.value)
      switches.ask()
      assert.equal(switches.pending.value, null)
      const html = await renderToString(createSSRApp({ render: () => h(AmzCollectionSwitch, { enabled: patch.automationEnabled ?? null, label: 'Global', reason: switches.globalReason.value, busy: false }) }))
      assert.match(html, /role="switch"[^>]*disabled/)
      assert.ok(html.includes(switches.globalReason.value))
    }
    const { switches } = state({ configWritable: false })
    switches.ask(target())
    assert.equal(switches.pending.value, null)
  })
  it('requires confirmation, supports cancel, sends exact revision once and adopts returned global state', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    let resolve!: (response: Response) => void
    globalThis.fetch = ((url, init) => { calls.push({ url: String(url), init }); return new Promise<Response>(done => { resolve = done }) }) as typeof fetch
    const { options, switches } = state()
    switches.ask()
    assert.equal(switches.confirmation.value, t('amz.switch.confirmGlobalOn'))
    assert.equal(calls.length, 0)
    switches.cancel()
    await switches.confirm()
    assert.equal(calls.length, 0)
    switches.ask()
    const pending = switches.confirm()
    await switches.confirm()
    switches.ask(target())
    assert.equal(calls.length, 1)
    assert.equal(switches.busy.value, true)
    assert.equal(calls[0]!.url, '/api/amazon-monitor/automation')
    assert.equal(calls[0]!.init?.method, 'PUT')
    assert.equal(calls[0]!.init?.credentials, 'same-origin')
    assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), { enabled: true, expectedRevision: '9007199254740993' })
    resolve(Response.json({ automationEnabled: true, automationRevision: '9007199254740994' }))
    await pending
    assert.equal(options.data.value?.automationEnabled, true)
    assert.equal(options.data.value?.automationRevision, '9007199254740994')
    assert.equal(switches.busy.value, false)
  })
  it('uses the latest selected-target revision; disabled targets can be re-enabled and path ids are encoded', async () => {
    const calls: { url: string; body: unknown }[] = []
    const latest = target({ id: 'target / one', enabled: false, revision: '88' })
    globalThis.fetch = (async (url, init) => { calls.push({ url: String(url), body: JSON.parse(String(init?.body)) }); return Response.json({ ...latest, enabled: true, revision: '89' }) }) as typeof fetch
    const { options, switches } = state({ targets: [latest] })
    switches.ask({ ...latest, revision: '1', enabled: true })
    assert.equal(calls.length, 0)
    await switches.confirm()
    assert.deepEqual(calls, [{ url: '/api/amazon-monitor/targets/target%20%2F%20one/enabled', body: { enabled: true, expectedRevision: '88' } }])
    assert.equal(options.data.value?.targets[0]?.revision, '89')
    assert.equal(options.data.value?.targets[0]?.enabled, true)
  })
  for (const [status, code, message] of [[409, 'amazonMonitorRevisionConflict', 'amz.switch.conflict'], [503, 'amazonMonitorWriteUnknown', 'amz.switch.resultUnknown']] as const) {
    it(`${code}: reloads options once, retains the warning and never resends`, async () => {
      const calls: string[] = []
      globalThis.fetch = (async (url, init) => {
        calls.push(`${init?.method} ${String(url)}`)
        return init?.method === 'PUT' ? Response.json({ code, message: 'synthetic failure' }, { status }) : Response.json(sample({ automationRevision: '99', automationEnabled: true }))
      }) as typeof fetch
      const { options, switches } = state()
      switches.ask()
      await switches.confirm()
      await switches.confirm()
      assert.deepEqual(calls, ['PUT /api/amazon-monitor/automation', 'GET /api/amazon-monitor/options'])
      assert.equal(switches.notice.value, t(message))
      assert.equal(options.data.value?.automationRevision, '99')
      assert.equal(switches.pending.value, null)
      assert.equal(switches.busy.value, false)
    })
  }
  it('PUT helpers reject malformed replies and preserve typed conflict codes', async () => {
    globalThis.fetch = (async () => Response.json({ automationEnabled: true })) as typeof fetch
    await assert.rejects(putAmzAutomation({ enabled: true, expectedRevision: '1' }, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
    globalThis.fetch = (async () => Response.json({ code: 'amazonMonitorRevisionConflict', message: 'conflict' }, { status: 409 })) as typeof fetch
    await assert.rejects(putAmzTargetEnabled('t1', { enabled: false, expectedRevision: '1' }, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.code === 'amazonMonitorRevisionConflict' && error.status === 409)
  })
})
