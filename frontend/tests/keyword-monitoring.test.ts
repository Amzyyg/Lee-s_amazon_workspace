import assert from 'node:assert/strict'
import { afterEach, it } from 'node:test'
import { compareRanks, matrixRows, pageLabel, lines, dateBefore } from '../src/views/operations/keywordMonitoring/rankMatrix'
import { allState, columnState, normalizeKeywords, pairCounts, pairRows, rowState, selectedPairs, selectionFromPairs, setAll, setColumn, setPair, setRow, toggleTarget } from '../src/views/operations/keywordMonitoring/pairSelection'
import { fetchMonitor, fetchRanks, fetchRefreshRun, imageUrlOrNull, isRunFinished, saveMonitor, startRefresh, MONITOR_PROVIDERS, RANK_POSITIONS, NATURAL_GAP_POLICY } from '../src/api/keywordMonitoring'
import type { RankPoint } from '../src/api/keywordMonitoring'
import { jsonResponse, stubFetch } from './helpers'

const point = (date: string, totalRank: number | null): RankPoint => ({
  asin: 'B012345678', date, totalRank, page: 1, pageRank: totalRank,
  providerId: 'xydc', observedTime: null, collectedAt: '2026-10-29T01:00:00Z',
})
it('colors compare only consecutive dates within the same ASIN', () => {
  const points = [point('2026-10-29', 20), point('2026-10-30', 15), point('2026-10-31', 18), point('2026-11-01', 16), point('2026-11-02', 16)]
  const rows = matrixRows({ projectId: 'p', siteCode: 'DE', keyword: 'key1', position: 'or', asins: ['B012345678'], dates: points.map(p => p.date), rows: points, pairStates: [], range: null })
  assert.deepEqual(rows[0]?.cells.map(c => c.trend), ['', 'up', 'down', 'up', 'same'])
  assert.equal(compareRanks(point('2026-10-31', 12), points[0]), '')
  assert.equal(compareRanks(point('2026-10-30', null), points[0]), '')
})
it('page labels remain usable without total rank; multiline settings and 30-day window', () => {
  assert.equal(pageLabel({ ...point('2026-10-29', null), providerId: 'sorftime-legacy', page: 2, pageRank: 4 }), 'P2-4')
  assert.deepEqual(lines('b012345678\r\n\nB012345678\n', true), ['B012345678'])
  assert.equal(dateBefore('2026-10-30', 29), '2026-10-01')
})

const placement = (date: string, page: number | null, pageRank: number | null, providerId: RankPoint['providerId'] = 'sorftime-legacy'): RankPoint => ({
  ...point(date, null), page, pageRank, providerId,
})
it('page-only observations have up/down/unchanged colors without a total rank', () => {
  const points = [placement('2026-10-29', 3, 5), placement('2026-10-30', 2, 31), placement('2026-10-31', 2, 32), placement('2026-11-01', 1, 50), placement('2026-11-02', 1, 50)]
  const rows = matrixRows({ projectId: 'p', siteCode: 'DE', keyword: 'key1', position: 'or', asins: ['B012345678'], dates: points.map(p => p.date), rows: points, pairStates: [], range: null })
  assert.deepEqual(rows[0]?.cells.map(c => c.trend), ['', 'up', 'down', 'up', 'same'])
  assert.deepEqual(rows[0]?.cells.map(c => c.pageLabel), ['P3-5', 'P2-31', 'P2-32', 'P1-50', 'P1-50'])
})
it('page number takes precedence over within-page rank', () => {
  const previous = placement('2026-11-01', 2, 1)
  assert.equal(compareRanks(placement('2026-11-02', 1, 57), previous), 'up')
  assert.equal(compareRanks(placement('2026-11-02', 3, 1), previous), 'down')
  assert.equal(compareRanks(placement('2026-11-02', 1, null), previous), 'up', 'known earlier page alone establishes improvement')
})
it('display comparison ignores total rank and works across saved providers', () => {
  const previous = { ...placement('2026-11-01', 2, 31, 'xydc'), totalRank: 1 }
  const current = { ...placement('2026-11-02', 2, 30), totalRank: 999 }
  assert.equal(compareRanks(current, previous), 'up')
  assert.equal(compareRanks({ ...current, totalRank: null }, previous), 'up')
})
it('missing days, different ASINs, missing pages and unknown same-page ranks are not colored', () => {
  const previous = placement('2026-11-01', 2, 31)
  assert.equal(compareRanks(placement('2026-11-03', 1, 1), previous), '')
  assert.equal(compareRanks({ ...placement('2026-11-02', 1, 1), asin: 'B000000001' }, previous), '')
  assert.equal(compareRanks(placement('2026-11-02', null, 30), previous), '')
  assert.equal(compareRanks(placement('2026-11-02', 2, null), previous), '')
  assert.equal(compareRanks(placement('2026-11-02', 2, 30), { ...previous, pageRank: null }), '')
  assert.equal(compareRanks(undefined, previous), '')
})

// ---------------------------------------------------------------- per-pair collection matrix
const A1 = 'B012345678'
const A2 = 'B0ABCDEFGH'

it('keyword normalization matches the API: trimmed, case-insensitive duplicates dropped, first spelling kept', () => {
  assert.deepEqual(normalizeKeywords(' Key1 \r\n\nkey1\nKEY2'), ['Key1', 'KEY2'])
})
it('new combinations are off; only ticked cells are part of enabledPairs', () => {
  const rows = pairRows([A1, A2], ['key1', 'key2'], selectionFromPairs([{ asin: A1, keyword: 'key2' }]))
  assert.deepEqual(rows.map(r => r.cells.map(c => c.enabled)), [[false, true], [false, false]])
  assert.deepEqual(selectedPairs([A1, A2], ['key1', 'key2'], selectionFromPairs([])), [])
})
it('cells toggle independently without mutating the previous selection', () => {
  const none = selectionFromPairs([])
  const one = setPair(none, A1, 'key1', true)
  const two = setPair(one, A2, 'key1', true)
  assert.equal(none.size, 0)
  assert.deepEqual(selectedPairs([A1, A2], ['key1'], setPair(two, A1, 'key1', false)), [{ asin: A2, keyword: 'key1' }])
})
it('selection survives case/whitespace edits and drops removed associations on submit only', () => {
  const selected = selectionFromPairs([{ asin: A1, keyword: 'Key1' }, { asin: A2, keyword: 'Key1' }])
  assert.deepEqual(selectedPairs([A1], ['key1'], selected), [{ asin: A1, keyword: 'key1' }])
  assert.deepEqual(pairCounts([A1], ['key1', 'key2'], selected), { selected: 1, total: 2 })
  assert.deepEqual(selectedPairs([A1, A2], [], selected), [])
})

let restore: (() => void) | null = null
afterEach(() => { restore?.(); restore = null })
const SCOPE = { projectId: 'P-1', siteCode: 'DE' } as const
const configBody = (enabledPairs: unknown) => ({ config: { projectId: 'P-1', siteCode: 'DE', asins: [A1], keywords: ['key1'], enabledPairs, enabled: true, updatedAt: null },
  lastRun: null, businessDate: '2026-10-20', schedule: '0 9 * * *', timeZone: 'Asia/Shanghai' })

it('reads enabledPairs and sends them on save; a response without them is not accepted', async () => {
  const stub = stubFetch(() => jsonResponse(configBody([{ asin: A1, keyword: 'key1' }])))
  restore = stub.restore
  const state = await fetchMonitor(SCOPE, new AbortController().signal)
  assert.deepEqual(state.config.enabledPairs, [{ asin: A1, keyword: 'key1' }])
  await saveMonitor(SCOPE, { asins: [A1], keywords: ['key1'], enabled: true, enabledPairs: [] }, new AbortController().signal)
  assert.deepEqual(stub.calls[1]?.body, { asins: [A1], keywords: ['key1'], enabled: true, enabledPairs: [] })
  stub.restore()
  restore = stubFetch(() => jsonResponse(configBody(undefined))).restore
  await assert.rejects(() => fetchMonitor(SCOPE, new AbortController().signal))
})
it('rank answers carry pair states, shown per ASIN without inventing ranks', async () => {
  const body = { projectId: 'P-1', siteCode: 'DE', keyword: 'key1', position: 'or', asins: [A1, A2], dates: ['2026-10-20'], rows: [],
    pairStates: [{ asin: A1, enabled: false }] }
  restore = stubFetch(() => jsonResponse(body)).restore
  const matrix = await fetchRanks(SCOPE, 'key1', 'or', '2026-10-20', '2026-10-20', new AbortController().signal)
  const rows = matrixRows(matrix)
  assert.deepEqual(rows.map(r => r.pairEnabled), [false, null])
  assert.equal(rows[0]?.cells[0]?.point, undefined)
})

// ---------------------------------------------------------------- bulk draft selection (row / column / everything)
const A3 = 'B0ZZZZZZZZ'
const ASINS = [A1, A2, A3]
const WORDS = ['key1', 'key2']

it('row and column toggles show none/partial/all and deselect from the full state', () => {
  let sel: ReadonlySet<string> = selectionFromPairs([{ asin: A1, keyword: 'key1' }])
  assert.equal(rowState(sel, A1, WORDS), 'some')
  assert.equal(rowState(sel, A2, WORDS), 'none')
  assert.equal(columnState(sel, 'key1', ASINS), 'some')
  assert.equal(toggleTarget('some'), true)
  assert.equal(toggleTarget('none'), true)
  sel = setRow(sel, A1, WORDS, toggleTarget(rowState(sel, A1, WORDS)))
  assert.equal(rowState(sel, A1, WORDS), 'all')
  assert.equal(toggleTarget('all'), false)
  sel = setRow(sel, A1, WORDS, toggleTarget(rowState(sel, A1, WORDS)))
  assert.equal(rowState(sel, A1, WORDS), 'none')
  sel = setColumn(sel, 'key2', ASINS, true)
  assert.equal(columnState(sel, 'key2', ASINS), 'all')
  assert.equal(columnState(sel, 'key1', ASINS), 'none')
  sel = setColumn(sel, 'key2', ASINS, false)
  assert.equal(selectedPairs(ASINS, WORDS, sel).length, 0)
})

it('select-all / clear-all touch only the current draft lists and keep other entries and input lists', () => {
  const kept = selectionFromPairs([{ asin: 'B0OLDOLDOL', keyword: 'gone' }, { asin: A1, keyword: 'KEY1' }])
  const all = setAll(kept, ASINS, WORDS, true)
  assert.equal(allState(all, ASINS, WORDS), 'all')
  assert.deepEqual(pairCounts(ASINS, WORDS, all), { selected: 6, total: 6 })
  const cleared = setAll(all, ASINS, WORDS, false)
  assert.equal(allState(cleared, ASINS, WORDS), 'none')
  assert.equal(cleared.size, 1) // the entry of an ASIN/keyword that is not in the lists survives
  assert.equal(all.size, 7)
  assert.equal(allState(new Set(), [], WORDS), 'none') // empty sets: nothing to select
  assert.equal(setAll(new Set(), [], WORDS, true).size, 0)
  // a combination that appears later (new keyword) starts off while the retained selection stays on
  assert.deepEqual(selectedPairs(ASINS, [...WORDS, 'key3'], all).filter(p => p.keyword === 'key3'), [])
  assert.equal(rowState(all, A1, [...WORDS, 'key3']), 'some')
})

// ---------------------------------------------------------------- observed-date columns
const matrixOf = (dates: string[], rows: RankPoint[], asins = [A1, A2, A3]) => ({ projectId: 'p', siteCode: 'DE' as const, keyword: 'key1', position: 'or' as const, asins, dates, rows, pairStates: [], range: null })
const pointOf = (asin: string, date: string, totalRank: number | null, page: number | null = 1): RankPoint => ({ ...point(date, totalRank), asin, page, pageRank: totalRank })

it('mixed ASINs: the union of dates is shown; ASINs without data on a date get a dash cell, not a color', () => {
  const rows = matrixRows(matrixOf(['2026-10-18', '2026-10-19', '2026-10-20'], [pointOf(A1, '2026-10-18', 9), pointOf(A1, '2026-10-19', 8), pointOf(A2, '2026-10-20', 4)]))
  assert.equal(rows[0]?.cells.length, 3)
  assert.deepEqual(rows[0]?.cells.map(c => c.point?.totalRank ?? null), [9, 8, null])
  assert.deepEqual(rows[0]?.cells.map(c => c.trend), ['', 'up', ''])
  assert.deepEqual(rows[1]?.cells.map(c => c.point?.totalRank ?? null), [null, null, 4])
  assert.deepEqual(rows[2]?.cells.map(c => c.point), [undefined, undefined, undefined])
})

it('page-only data is data; a gap between visible columns never gets a trend color; empty dates give no columns', () => {
  const pageOnly = pointOf(A1, '2026-10-20', null, 2)
  const gap = matrixRows(matrixOf(['2026-10-15', '2026-10-20'], [pointOf(A1, '2026-10-15', 20), pointOf(A1, '2026-10-20', 10)], [A1]))
  assert.deepEqual(gap[0]?.cells.map(c => c.trend), ['', ''])
  assert.equal(matrixRows(matrixOf(['2026-10-20'], [pageOnly], [A1]))[0]?.cells[0]?.pageLabel, 'P2-—')
  assert.deepEqual(matrixRows(matrixOf([], [], [A1, A2])).map(r => r.cells.length), [0, 0])
  // 15 accumulated days are all kept: nothing clips the server's dates
  const days = Array.from({ length: 15 }, (_, i) => dateBefore('2026-10-20', 14 - i))
  assert.equal(matrixRows(matrixOf(days, days.map(d => pointOf(A1, d, 5)), [A1]))[0]?.cells.length, 15)
})

// ---------------------------------------------------------------- ranks query + refresh contract
it('automatic range sends no dates; an explicit range sends both; range/dates are parsed', async () => {
  const body = { projectId: 'P-1', siteCode: 'DE', keyword: 'key1', position: 'or', asins: [A1], dates: [], rows: [], pairStates: [], range: { from: '2026-10-16', to: '2026-10-20', maxDays: 30 } }
  const stub = stubFetch(() => jsonResponse(body))
  restore = stub.restore
  const auto = await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal)
  assert.ok(!stub.calls[0]?.url.includes('startDate') && !stub.calls[0]?.url.includes('endDate'))
  assert.deepEqual(auto.dates, [])
  assert.deepEqual(auto.range, { from: '2026-10-16', to: '2026-10-20', maxDays: 30 })
  await fetchRanks(SCOPE, 'key1', 'or', '2026-10-01', '2026-10-20', new AbortController().signal)
  assert.ok(stub.calls[1]?.url.includes('startDate=2026-10-01') && stub.calls[1]?.url.includes('endDate=2026-10-20'))
})

const runBody = (state: string, extra: Record<string, unknown> = {}) => ({ projectId: 'P-1', siteCode: 'DE', warnings: ['no scheduler instance seen'],
  run: { requestId: 42, state, channel: 'manual', requestedAt: '2026-10-20T01:00:00Z', startedAt: null, finishedAt: null, errorCode: null, errorMessage: null, progress: null, notes: [], window: null, ...extra } })

it('refresh posts exactly once with scope and the confirmed policy; pending stays pending; warnings are kept verbatim', async () => {
  const stub = stubFetch(() => jsonResponse(runBody('pending'), 202))
  restore = stub.restore
  const answer = await startRefresh(SCOPE, new AbortController().signal)
  assert.equal(stub.calls.length, 1)
  assert.equal(stub.calls[0]?.method, 'POST')
  assert.ok(stub.calls[0]?.url.endsWith('/operations/keyword-monitoring/refresh'))
  assert.deepEqual(stub.calls[0]?.body, { projectId: 'P-1', siteCode: 'DE', collectionPolicy: NATURAL_GAP_POLICY })
  assert.equal(answer.run.requestId, '42')
  assert.equal(answer.run.state, 'pending')
  assert.equal(isRunFinished(answer.run.state), false)
  assert.deepEqual(answer.warnings, ['no scheduler instance seen'])
})

it('run status is a GET with the scope; finished states are recognised; foreign scope or garbage is rejected', async () => {
  const stub = stubFetch(() => jsonResponse(runBody('failed', { errorCode: 'keywordNotStarted', notes: ['dispatchUnclaimed'] })))
  restore = stub.restore
  const answer = await fetchRefreshRun(SCOPE, '42', new AbortController().signal)
  assert.equal(stub.calls[0]?.method, 'GET')
  assert.ok(stub.calls[0]?.url.includes('/runs/42') && stub.calls[0]?.url.includes('projectId=P-1') && stub.calls[0]?.url.includes('siteCode=DE'))
  assert.equal(isRunFinished(answer.run.state), true)
  assert.equal(isRunFinished('processing'), false)
  assert.equal(isRunFinished('somethingNew'), false)
  assert.deepEqual(answer.run.notes, ['dispatchUnclaimed'])
  stub.restore()
  restore = stubFetch(() => jsonResponse({ ...runBody('completed'), siteCode: 'FR' })).restore
  await assert.rejects(() => fetchRefreshRun(SCOPE, '42', new AbortController().signal))
  restore()
  restore = stubFetch(() => jsonResponse({ projectId: 'P-1', siteCode: 'DE', run: { requestId: '1' } })).restore
  await assert.rejects(() => fetchRefreshRun(SCOPE, '1', new AbortController().signal))
})

it('config lastRun carries the optional requestId', async () => {
  const body = { ...configBody([]), lastRun: { requestId: 7, state: 'processing', errorCode: null, finishedAt: null } }
  restore = stubFetch(() => jsonResponse(body)).restore
  const state = await fetchMonitor(SCOPE, new AbortController().signal)
  assert.equal(state.lastRun?.requestId, '7')
})

// ---------------------------------------------------------------- product thumbnails (productImages contract)
const rankBody = (extra: Record<string, unknown> = {}) => ({ projectId: 'P-1', siteCode: 'DE', keyword: 'key1', position: 'or', asins: [A1, A2], dates: ['2026-10-20'],
  rows: [{ asin: A1, date: '2026-10-20', totalRank: 7, page: 1, pageRank: 7, providerId: 'xydc', observedTime: null, collectedAt: '2026-10-20T01:00:00Z' }], pairStates: [], ...extra })

it('an old backend without productImages is normalized to an empty list and nothing gets an image', async () => {
  restore = stubFetch(() => jsonResponse(rankBody())).restore
  const matrix = await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal)
  assert.deepEqual(matrix.productImages, [])
  assert.equal('imageUrl' in (matrix.rows[0] ?? {}), false, 'existing row shape is unchanged when the server sends no image')
  assert.deepEqual(matrixRows(matrix).map(r => r.imageUrl), [null, null])
})
it('productImages covers every configured ASIN, with or without rank points; blank, null and malformed entries mean no image, http is kept', async () => {
  const productImages = [{ asin: A1, imageUrl: 'https://img.example/a1.jpg' }, { asin: A2, imageUrl: null }, { asin: A3, imageUrl: '  ' }, { asin: 'B0HTTPHTTP', imageUrl: 'http://img.example/x.jpg' }, { asin: '' }, 'junk']
  restore = stubFetch(() => jsonResponse(rankBody({ asins: [A1, A2, A3], productImages }))).restore
  const matrix = await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal)
  assert.deepEqual(matrix.productImages?.map(i => [i.asin, i.imageUrl]), [[A1, 'https://img.example/a1.jpg'], [A2, null], [A3, null], ['B0HTTPHTTP', 'http://img.example/x.jpg']])
  assert.deepEqual(matrixRows(matrix).map(r => r.imageUrl), ['https://img.example/a1.jpg', null, null])
})
it('identity imagery is independent of the dates: dates=[] still gives one image-carrying row per ASIN and no date columns', async () => {
  const productImages = [{ asin: A1, imageUrl: 'https://img.example/a1.jpg' }, { asin: A2, imageUrl: 'https://img.example/a2.jpg' }]
  restore = stubFetch(() => jsonResponse(rankBody({ dates: [], rows: [], productImages }))).restore
  const rows = matrixRows(await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal))
  assert.deepEqual(rows.map(r => [r.asin, r.imageUrl, r.cells.length]), [[A1, 'https://img.example/a1.jpg', 0], [A2, 'https://img.example/a2.jpg', 0]])
})
it('an imageUrl supplied directly on a rank row wins over productImages; a blank one falls back to productImages', async () => {
  const rowsBody = [
    { asin: A1, date: '2026-10-19', totalRank: 9, page: 1, pageRank: 9, providerId: 'xydc', observedTime: null, collectedAt: '2026-10-19T01:00:00Z', imageUrl: 'https://img.example/old-row.jpg' },
    { asin: A1, date: '2026-10-20', totalRank: 7, page: 1, pageRank: 7, providerId: 'xydc', observedTime: null, collectedAt: '2026-10-20T01:00:00Z', imageUrl: 'https://img.example/new-row.jpg' },
    { asin: A2, date: '2026-10-20', totalRank: 3, page: 1, pageRank: 3, providerId: 'xydc', observedTime: null, collectedAt: '2026-10-20T01:00:00Z', imageUrl: '' },
  ]
  const productImages = [{ asin: A1, imageUrl: 'https://img.example/list-a1.jpg' }, { asin: A2, imageUrl: 'https://img.example/list-a2.jpg' }]
  restore = stubFetch(() => jsonResponse(rankBody({ dates: ['2026-10-19', '2026-10-20'], rows: rowsBody, productImages }))).restore
  const matrix = await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal)
  assert.deepEqual(matrixRows(matrix).map(r => r.imageUrl), ['https://img.example/new-row.jpg', 'https://img.example/list-a2.jpg'])
  assert.equal(matrix.rows[2]?.imageUrl, undefined, 'a blank row image is not kept')
  // A later reload with a new URL simply yields the new value (no cached null / failure is carried in the data).
  restore()
  restore = stubFetch(() => jsonResponse(rankBody({ productImages: [{ asin: A1, imageUrl: 'https://img.example/reloaded.jpg' }] }))).restore
  const reloaded = await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal)
  assert.equal(matrixRows(reloaded)[0]?.imageUrl, 'https://img.example/reloaded.jpg')
})
it('HTTP and HTTPS images are both kept exactly as stored (trimmed only, never upgraded or rewritten)', async () => {
  const productImages = [{ asin: A1, imageUrl: '  http://img.example/a1.jpg?x=1  ' }, { asin: A2, imageUrl: 'https://img.example/a2.jpg' }]
  restore = stubFetch(() => jsonResponse(rankBody({ productImages }))).restore
  const matrix = await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal)
  assert.deepEqual(matrix.productImages?.map(i => i.imageUrl), ['http://img.example/a1.jpg?x=1', 'https://img.example/a2.jpg'])
  assert.deepEqual(matrixRows(matrix).map(r => r.imageUrl), ['http://img.example/a1.jpg?x=1', 'https://img.example/a2.jpg'])
  assert.equal(imageUrlOrNull('HTTP://IMG.example/b.png'), 'HTTP://IMG.example/b.png')
})
it('imageUrlOrNull rejects null, non-strings, blank, malformed, hostless, control-character and non-http(s) values', () => {
  for (const bad of [null, undefined, 42, {}, '', '   ', 'img.example/a.jpg', '//img.example/a.jpg', '/a.jpg', 'http://', 'https:///a.jpg', 'http:a.jpg', 'ftp://img.example/a.jpg', 'data:image/png;base64,AAAA', 'javascript:alert(1)', 'file:///c:/a.jpg', 'blob:https://img.example/x', 'https://img.example/a\nb.jpg', 'https://img.example/a\tb.jpg', 'https://img.example/\u0000a.jpg', 'https://img.example/a\u007f.jpg', 'https://exa mple.com/a.jpg']) {
    assert.equal(imageUrlOrNull(bad), null, `rejects ${JSON.stringify(bad)}`)
  }
})
it('direct-row HTTP image wins over productImages; an unsupported row scheme falls back to the DB image (HTTP or HTTPS)', async () => {
  const rowsBody = [
    { asin: A1, date: '2026-10-20', totalRank: 7, page: 1, pageRank: 7, providerId: 'xydc', observedTime: null, collectedAt: '2026-10-20T01:00:00Z', imageUrl: 'http://img.example/row-a1.jpg' },
    { asin: A2, date: '2026-10-20', totalRank: 3, page: 1, pageRank: 3, providerId: 'xydc', observedTime: null, collectedAt: '2026-10-20T01:00:00Z', imageUrl: 'javascript:alert(1)' },
    { asin: A3, date: '2026-10-20', totalRank: 5, page: 1, pageRank: 5, providerId: 'xydc', observedTime: null, collectedAt: '2026-10-20T01:00:00Z', imageUrl: null },
  ]
  const productImages = [{ asin: A1, imageUrl: 'https://img.example/db-a1.jpg' }, { asin: A2, imageUrl: 'http://img.example/db-a2.jpg' }, { asin: A3, imageUrl: 'https://img.example/db-a3.jpg' }]
  restore = stubFetch(() => jsonResponse(rankBody({ asins: [A1, A2, A3], rows: rowsBody, productImages }))).restore
  const matrix = await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal)
  assert.deepEqual(matrixRows(matrix).map(r => r.imageUrl), ['http://img.example/row-a1.jpg', 'http://img.example/db-a2.jpg', 'https://img.example/db-a3.jpg'])
  assert.equal(matrix.rows[1]?.imageUrl, undefined, 'an unsupported row image is not kept')
  assert.equal(matrix.rows[2]?.imageUrl, undefined, 'a null row image is not kept')
})

it('source choices default to Sorftime, retain Xiyou, and expose only organic/video placements', async () => {
  assert.deepEqual(MONITOR_PROVIDERS, ['sorftime-legacy', 'xydc'])
  assert.deepEqual(RANK_POSITIONS, ['or', 'sbv'])
  const body = configBody([])
  const stub = stubFetch(() => jsonResponse({ ...body, config: { ...body.config, providerId: 'sorftime-legacy' } }))
  restore = stub.restore
  assert.equal((await fetchMonitor(SCOPE, new AbortController().signal)).config.providerId, 'sorftime-legacy')
  await saveMonitor(SCOPE, { asins: [A1], keywords: ['key1'], enabled: true, enabledPairs: [], providerId: 'sorftime-legacy' }, new AbortController().signal)
  assert.equal((stub.calls[1]?.body as { providerId: string }).providerId, 'sorftime-legacy')
  stub.restore()
  restore = stubFetch(() => jsonResponse(body)).restore
  assert.equal((await fetchMonitor(SCOPE, new AbortController().signal)).config.providerId, undefined, 'legacy API must not be presented as a Sorftime selection')
})

it('rank queries bind the selected provider and preserve Sorftime page-only video observations', async () => {
  const body = rankBody({ providerId: 'sorftime-legacy', position: 'sbv', dates: ['2026-11-04'], rows: [
    { ...point('2026-11-04', null), providerId: 'sorftime-legacy', page: 2, pageRank: 57, observedTime: '2026-11-04 05:10' },
  ] })
  const stub = stubFetch(() => jsonResponse(body))
  restore = stub.restore
  const matrix = await fetchRanks(SCOPE, 'key1', 'sbv', null, null, new AbortController().signal, 'sorftime-legacy')
  assert.ok(stub.calls[0]?.url.includes('providerId=sorftime-legacy'))
  assert.equal(matrix.providerId, 'sorftime-legacy')
  assert.equal(matrix.rows[0]?.totalRank, null)
  assert.equal(matrixRows(matrix)[0]?.cells[0]?.pageLabel, 'P2-57')
})

it('a changed collection setting still rejects a stale configuration response', async () => {
  restore = stubFetch(() => jsonResponse(rankBody({ providerId: 'xydc' }))).restore
  await assert.rejects(() => fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal, 'sorftime-legacy'))
})

it('both saved providers remain displayable regardless of the current collection choice', async () => {
  for (const providerId of MONITOR_PROVIDERS) {
    const body = rankBody({ providerId, dates: ['2026-10-20', '2026-10-21'], rows: [
      { ...point('2026-10-20', 7), asin: A1 },
      { ...point('2026-10-21', null), asin: A1, providerId: 'sorftime-legacy', page: 2, pageRank: 57 },
    ] })
    restore = stubFetch(() => jsonResponse(body)).restore
    const matrix = await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal, providerId)
    assert.deepEqual(matrix.rows.map(row => row.providerId), ['xydc', 'sorftime-legacy'])
    assert.deepEqual(matrixRows(matrix)[0]?.cells.map(cell => cell.pageLabel), ['P1-7', 'P2-57'])
    assert.equal(matrixRows(matrix)[0]?.cells[1]?.point?.totalRank, null)
    restore()
  }
})

it('unknown row providers are still rejected in combined history', async () => {
  restore = stubFetch(() => jsonResponse(rankBody({ providerId: 'sorftime-legacy', rows: [
    { ...point('2026-10-20', 7), asin: A1, providerId: 'unknown' },
  ] }))).restore
  await assert.rejects(() => fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal, 'sorftime-legacy'))
})

it('collection policy capability is explicit and absent on an old API', async () => {
  restore = stubFetch(() => jsonResponse(configBody([]))).restore
  assert.equal((await fetchMonitor(SCOPE, new AbortController().signal)).collectionPolicy, undefined)
  restore()
  restore = stubFetch(() => jsonResponse({ ...configBody([]), collectionPolicy: NATURAL_GAP_POLICY })).restore
  assert.equal((await fetchMonitor(SCOPE, new AbortController().signal)).collectionPolicy, NATURAL_GAP_POLICY)
})

it('November 3 ranks and recorded November 4/5 failures coexist without fake zeros or trend arrows', async () => {
  const body = rankBody({ providerId: 'sorftime-legacy', asins: [A1, A2], dates: ['2026-11-03', '2026-11-04', '2026-11-05'],
    rows: [{ ...point('2026-11-03', 7), asin: A1 }], naturalFailures: [
      { asin: A1, date: '2026-11-04', reason: 'noData', requestId: 'checked' },
      { asin: A1, date: '2026-11-05', reason: 'requestFailed', requestId: 'checked' },
      { asin: A2, date: '2026-11-05', reason: 'notSent', requestId: 'checked2' },
    ] })
  restore = stubFetch(() => jsonResponse(body)).restore
  const matrix = await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal, 'sorftime-legacy')
  const rows = matrixRows(matrix)
  assert.equal(matrix.rows.length, 1)
  assert.equal(rows[0]?.cells[0]?.pageLabel, 'P1-7')
  assert.deepEqual(rows[0]?.cells.map(c => c.failure?.reason), [undefined, 'noData', 'requestFailed'])
  assert.ok(rows[0]?.cells.slice(1).every(c => c.point === undefined && c.trend === '' && c.pageLabel === ''))
  assert.equal(rows[1]?.cells[1]?.failure, undefined, 'an unchecked combination is not labelled failed')
  assert.equal(rows[1]?.cells[2]?.failure?.reason, 'notSent')
})

it('failure metadata requires a natural placement, known cell, reason and request identity', async () => {
  const failure = { asin: A1, date: '2026-10-20', reason: 'noData', requestId: 'checked' }
  for (const naturalFailures of [[{ ...failure, asin: 'B000000000' }], [{ ...failure, date: '2026-10-21' }],
    [{ ...failure, reason: 'unknown' }], [{ ...failure, requestId: '' }], [failure, failure]]) {
    restore = stubFetch(() => jsonResponse(rankBody({ naturalFailures }))).restore
    await assert.rejects(() => fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal))
    restore()
  }
  restore = stubFetch(() => jsonResponse(rankBody({ position: 'sbv', naturalFailures: [failure] }))).restore
  await assert.rejects(() => fetchRanks(SCOPE, 'key1', 'sbv', null, null, new AbortController().signal))
})

it('real ranks override a stale failure marker and legacy responses invent no missing checks', async () => {
  restore = stubFetch(() => jsonResponse(rankBody({ naturalFailures: [
    { asin: A1, date: '2026-10-20', reason: 'noData', requestId: 'old' },
  ] }))).restore
  const matrix = await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal)
  assert.equal(matrixRows(matrix)[0]?.cells[0]?.failure, undefined)
  restore()
  restore = stubFetch(() => jsonResponse(rankBody())).restore
  assert.deepEqual((await fetchRanks(SCOPE, 'key1', 'or', null, null, new AbortController().signal)).naturalFailures, [])
})
