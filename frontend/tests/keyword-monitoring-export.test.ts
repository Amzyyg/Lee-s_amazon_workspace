import assert from 'node:assert/strict'
import { it } from 'node:test'
import type { MonitorState, RankMatrix, RankPoint } from '../src/api/keywordMonitoring'
import { buildRankExport, exportRange, EXPORT_LAYOUT, loadRankExport, planExportPages, RankExportError,
  type ExportSnapshot, type ExportTransport, type KeywordExportRequest, type RankExportSheet } from '../src/views/operations/keywordMonitoring/rankExport'
import { downloadExportImage, drawRankExportPage, exportFileName, renderRankExport, wrapExportText, loadExportThumbnails, EXPORT_THUMBNAIL_SIZE,
  type ExportLabels } from '../src/views/operations/keywordMonitoring/rankExportPng'

const A1 = 'B000000001', A2 = 'B000000002'
const K1 = 'soplador de aire potente', K2 = 'soplador de hojas'
const scope = { projectId: 'p1', siteCode: 'DE' as const }
const snapshot: ExportSnapshot = { scope, projectName: 'Leaf tools', position: 'or', providerId: 'sorftime-legacy',
  keywords: [K1, K2], asins: [A1, A2], from: '2026-10-07', to: '2026-11-05' }
const request: KeywordExportRequest = { scope, projectName: 'Leaf tools', position: 'or', allKeywords: true,
  keyword: K1, rangeMode: 'auto', startDate: '', endDate: '' }
function point(date: string, page = 2, pageRank = 31): RankPoint {
  return { asin: A1, date, page, pageRank, totalRank: 9999, providerId: 'sorftime-legacy', observedTime: null, collectedAt: '2026-11-05T01:00:00Z' }
}
function matrix(keyword: string, rows: RankPoint[] = []): RankMatrix {
  return { ...scope, keyword, position: 'or', providerId: 'sorftime-legacy', asins: [A1, A2],
    dates: [...new Set(rows.map(r => r.date))].sort(), rows, pairStates: [], naturalFailures: [],
    range: { from: snapshot.from, to: snapshot.to, maxDays: 30 } }
}
function example(): RankExportSheet {
  return buildRankExport(snapshot, [matrix(K1, [point('2026-10-29'), point('2026-10-30', 1, 50)]),
    matrix(K2, [point('2026-10-08', 3, 4), point('2026-10-10', 2, 4)])])
}
function state(keywords = [K1, K2]): MonitorState {
  return { config: { ...scope, asins: [A1, A2], keywords, enabledPairs: [], enabled: false, updatedAt: null, providerId: 'sorftime-legacy' },
    businessDate: '2026-11-05', lastRun: null }
}
const signal = () => new AbortController().signal

it('10/29 and 10/08 keywords share a continuous 10/08 axis and leading values stay dashes', () => {
  const sheet = example()
  assert.deepEqual(sheet.groups.map(g => g.keyword), [K1, K2])
  assert.equal(sheet.dates[0], '2026-10-08')
  assert.equal(sheet.dates.at(-1), '2026-10-30')
  assert.equal(sheet.dates.length, 23)
  assert.ok(sheet.groups[0]!.rows[0]!.cells.slice(0, 21).every(c => c.label === '-' && !c.failed && !c.trend))
  assert.equal(sheet.groups[0]!.rows[0]!.cells[21]!.label, 'P2-31')
  assert.equal(sheet.groups[0]!.rows[0]!.cells[22]!.trend, 'up')
  assert.equal(sheet.groups[1]!.rows[0]!.cells[1]!.label, '-')
  assert.equal(sheet.groups[1]!.rows[0]!.cells[2]!.trend, '', 'no comparison across a missing day')
  assert.ok(sheet.groups.every(g => g.rows.length === 2 && g.rows[1]!.cells.every(c => c.label === '-')))
})

it('recorded failures survive, ordinary gaps do not become failures and empty keyword groups are retained', () => {
  const first = matrix(K1, [point('2026-10-29')])
  first.dates.push('2026-10-30')
  first.naturalFailures = [{ asin: A1, date: '2026-10-30', reason: 'noData', requestId: 'checked' }]
  const sheet = buildRankExport(snapshot, [first, matrix(K2)])
  assert.equal(sheet.groups.length, 2)
  assert.equal(sheet.groups[0]!.rows[0]!.cells[1]!.failed, true)
  assert.equal(sheet.groups[0]!.rows[0]!.cells[1]!.trend, '')
  assert.ok(sheet.groups[1]!.rows.every(r => r.cells.every(c => c.label === '-' && !c.failed)))
  const empty = buildRankExport(snapshot, [matrix(K1), matrix(K2)])
  assert.deepEqual(empty.dates, [])
  assert.equal(empty.groups.flatMap(g => g.rows).length, 4)
})

it('export ranges preserve the existing 30-day query limit and validate calendar dates', () => {
  assert.deepEqual(exportRange('auto', '', '', '2026-11-05'), { from: '2026-10-07', to: '2026-11-05' })
  assert.deepEqual(exportRange('custom', '2026-10-08', '2026-11-05', ''), { from: '2026-10-08', to: '2026-11-05' })
  for (const [from, to] of [['2026-10-01', '2026-11-05'], ['2026-11-05', '2026-11-01'], ['2026-02-30', '2026-03-01'], ['', '2026-11-05']]) {
    assert.throws(() => exportRange('custom', from!, to!, ''), (e: unknown) => e instanceof RankExportError && e.code === 'range')
  }
})

it('export rejects mismatched scopes, provider, ASIN order, range, outside rows and duplicate cells', () => {
  const base = matrix(K1, [point('2026-10-29')])
  for (const changed of [{ ...base, siteCode: 'ES' }, { ...base, projectId: 'other' }, { ...base, keyword: 'other' },
    { ...base, providerId: 'xydc' }, { ...base, position: 'sbv' }, { ...base, asins: [A2, A1] },
    { ...base, range: { ...base.range!, from: '2026-10-08' } }, { ...base, dates: ['2026-10-06'] },
    { ...base, rows: [point('2026-10-30')] }, { ...base, rows: [base.rows[0]!, base.rows[0]!] }]) {
    assert.throws(() => buildRankExport(snapshot, [changed as RankMatrix, matrix(K2)]), RankExportError)
  }
  assert.throws(() => buildRankExport(snapshot, [base]), RankExportError)
})

it('all keywords read in saved order, with a fixed scope/window and at most two concurrent queries', async () => {
  const keywords = [K1, K2, 'third', 'fourth'], calls: unknown[][] = [], progress: number[] = []
  let active = 0, maxActive = 0, monitorCalls = 0
  const transport: ExportTransport = {
    monitor: async () => { monitorCalls++; return state(keywords) },
    ranks: async (...args) => {
      calls.push(args); maxActive = Math.max(maxActive, ++active)
      await new Promise(resolve => setTimeout(resolve, args[1] === K1 ? 10 : 1))
      active--
      return matrix(args[1], [point('2026-10-29')])
    },
  }
  const sheet = await loadRankExport(request, signal(), done => progress.push(done), transport)
  assert.equal(monitorCalls, 1); assert.equal(calls.length, 4); assert.equal(maxActive, 2)
  assert.deepEqual(sheet.groups.map(g => g.keyword), keywords)
  assert.deepEqual(progress, [0, 1, 2, 3, 4])
  for (const args of calls) {
    assert.deepEqual(args[0], scope); assert.equal(args[2], 'or')
    assert.equal(args[3], snapshot.from); assert.equal(args[4], snapshot.to); assert.equal(args[6], 'sorftime-legacy')
  }
})

it('unchecked mode reads only the current keyword and keeps the chosen placement', async () => {
  const calls: string[] = []
  const result = await loadRankExport({ ...request, allKeywords: false, keyword: K2, position: 'sbv' }, signal(), undefined, {
    monitor: async () => state(), ranks: async (_scope, word) => { calls.push(word); return { ...matrix(word), position: 'sbv' } },
  })
  assert.deepEqual(calls, [K2]); assert.equal(result.snapshot.position, 'sbv')
})

it('default transport only GETs stored config/ranks; exporting never calls collection endpoints', async t => {
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), 'http://offline.invalid')
    assert.equal(init?.method, 'GET'); assert.equal(init?.body, undefined)
    calls.push(url.pathname)
    const body = url.pathname.includes('/config/') ? state() : matrix(url.searchParams.get('keyword')!)
    assert.ok(url.pathname.includes('/config/') || url.pathname.endsWith('/ranks'))
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  const result = await loadRankExport(request, signal())
  assert.equal(result.groups.length, 2); assert.equal(calls.length, 3)
})

it('closing before or during reads cancels remaining work and never returns a partial export', async () => {
  const early = new AbortController(); early.abort()
  await assert.rejects(() => loadRankExport(request, early.signal, undefined, {
    monitor: async () => { throw Error('must not read') }, ranks: async () => { throw Error('must not read') },
  }), { name: 'AbortError' })
  const controller = new AbortController(), signals: AbortSignal[] = []
  const pending = loadRankExport(request, controller.signal, undefined, {
    monitor: async () => state([K1, K2, 'third']),
    ranks: (_scope, _word, _position, _from, _to, s) => { signals.push(s); return new Promise((_resolve, reject) => s.addEventListener('abort', () => reject(s.reason), { once: true })) },
  })
  await Promise.resolve(); assert.equal(signals.length, 2)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(signals.length, 2); assert.ok(signals.every(s => s.aborted))
})

it('one failed read aborts its peer without retries or exporting an incomplete keyword list', async () => {
  const calls: string[] = [], peers: AbortSignal[] = []
  await assert.rejects(() => loadRankExport(request, signal(), undefined, {
    monitor: async () => state([K1, K2, 'third']),
    ranks: async (_scope, word, _position, _from, _to, s) => {
      calls.push(word); peers.push(s)
      if (word === K1) throw Error('read failed')
      return new Promise((_resolve, reject) => s.addEventListener('abort', () => reject(s.reason), { once: true }))
    },
  }), /read failed/)
  assert.deepEqual(calls, [K1, K2]); assert.ok(peers.every(s => s.aborted))
})

it('merged keyword blocks have one blank gap, and long exports preserve every row across bounded pages', () => {
  const small = example(), pages = planExportPages(small, [40, 40], 71)
  assert.equal(pages.length, 1)
  assert.equal(pages[0]!.blocks[0]!.height, 2 * EXPORT_LAYOUT.rowHeight)
  assert.equal(pages[0]!.blocks[1]!.y - pages[0]!.blocks[0]!.y - pages[0]!.blocks[0]!.height, EXPORT_LAYOUT.gap)
  const many: RankExportSheet = { ...small, groups: Array.from({ length: 12 }, (_, k) => ({ keyword: `word${k}`, rows: Array.from({ length: 100 }, (_, a) => ({ asin: `A${a}`, imageUrl: null, cells: [] })) })) }
  const split = planExportPages(many, many.groups.map(() => 40), 71)
  assert.ok(split.length > 1)
  assert.deepEqual(split.flatMap(p => p.blocks.flatMap(b => b.rows.map(r => `${b.keyword}:${r.asin}`))), many.groups.flatMap(g => g.rows.map(r => `${g.keyword}:${r.asin}`)))
  assert.ok(split.every(p => p.width * p.height * 4 <= 32_000_000 && p.width * 2 <= 16_000 && p.height * 2 <= 16_000))
  assert.throws(() => planExportPages(small, [40, 40], 71, { maxPixels: 100, maxSide: 100 }), RankExportError)
})

class FakeContext {
  font = ''; fillStyle = ''; strokeStyle = ''; lineWidth = 1; textBaseline = ''; textAlign = ''
  texts: { text: string; x: number; y: number; color: string }[] = []
  borders: number[][] = []
  fills: { args: number[]; color: string }[] = []
  draws: { image: CanvasImageSource; args: number[] }[] = []
  drawImage(image: CanvasImageSource, ...args: number[]) { this.draws.push({ image, args }) }
  scale(_x: number, _y: number) {}
  measureText(text: string) { return { width: [...text].length * 7 } }
  fillText(text: string, x: number, y: number) { this.texts.push({ text, x, y, color: this.fillStyle }) }
  fillRect(...args: number[]) { this.fills.push({ args, color: this.fillStyle }) }
  strokeRect(...args: number[]) { this.borders.push(args) }
}
const labels: ExportLabels = { title: 'Leaf tools · DE · Organic', subtitle: '2026-10-08 to 2026-10-30', keyword: '关键词', asin: 'ASIN', noDates: '暂无日期', failed: '抓取失败', page: (i, n) => `${i}/${n}` }

it('drawing merges keyword labels once per block, keeps dates/ASINs aligned and does not render total rank or sources', () => {
  const sheet = example(), page = planExportPages(sheet, [40, 40], 71)[0]!, ctx = new FakeContext()
  drawRankExportPage(ctx as unknown as CanvasRenderingContext2D, sheet, page, labels, [labels.title], [labels.subtitle], new Map([[K1, [K1]], [K2, [K2]]]), 0, 1)
  for (const word of [K1, K2]) assert.equal(ctx.texts.filter(x => x.text === word).length, 1)
  assert.equal(ctx.borders.filter(r => r[2] === EXPORT_LAYOUT.keywordWidth && r[3] === 72).length, 2)
  assert.equal(ctx.texts.filter(x => x.text === A1).length, 2)
  assert.ok(ctx.texts.some(x => x.text === '10/08'))
  assert.ok(ctx.texts.some(x => x.text === 'P1-50 ↑' && x.color === '#237544'))
  assert.ok(!ctx.texts.some(x => /9999|sorftime|xydc/i.test(x.text)))
})

it('PNG keeps noData / requestFailed / notSent distinct, with no rank, arrow or false zero on those cells', () => {
  const first = matrix(K1, [point('2026-10-29')])
  first.dates.push('2026-10-30', '2026-10-31', '2026-11-01')
  first.naturalFailures = [
    { asin: A1, date: '2026-10-30', reason: 'noData', requestId: 'r1' },
    { asin: A1, date: '2026-10-31', reason: 'requestFailed', requestId: 'r2' },
    { asin: A1, date: '2026-11-01', reason: 'notSent', requestId: 'r3' },
    { asin: A1, date: '2026-10-29', reason: 'requestFailed', requestId: 'stale' },
  ]
  const sheet = buildRankExport(snapshot, [first, matrix(K2)])
  const cells = sheet.groups[0]!.rows[0]!.cells
  assert.deepEqual(cells.map(c => c.failure), [undefined, 'noData', 'requestFailed', 'notSent'])
  assert.equal(cells[0]!.label, 'P2-31', 'a real rank wins over a stale failure marker')
  assert.ok(cells.slice(1).every(c => c.label === '-' && c.trend === ''))
  const ctx = new FakeContext(), page = planExportPages(sheet, [40, 40], 71)[0]!
  drawRankExportPage(ctx as unknown as CanvasRenderingContext2D, sheet, page, { ...labels, failed: 'Fetch failed', noData: 'No data', notSent: 'Not sent' },
    [labels.title], [labels.subtitle], new Map([[K1, [K1]], [K2, [K2]]]), 0, 1)
  const text = ctx.texts.map(x => x.text)
  for (const word of ['No data', 'Fetch failed', 'Not sent']) assert.equal(text.filter(x => x === word).length, 1, word)
  assert.ok(text.includes('P2-31') && !text.some(x => /^P\d/.test(x) && x.includes('↑')) && !text.includes('0'))
})

it('long accented/Unicode keywords wrap without losing non-space characters', () => {
  const text = 'soplador de aire potente 气流🌿é'
  const lines = wrapExportText(text, 70, s => [...s].length * 7)
  assert.ok(lines.every(line => [...line].length <= 10))
  assert.equal(lines.join('').replaceAll(' ', ''), text.replaceAll(' ', ''))
  assert.ok(lines.join('').includes('🌿'))
})

it('PNG encoder uses native image/png and releases raster canvases after encoding', async () => {
  const canvases: { width: number; height: number }[] = [], contexts: FakeContext[] = []
  const factory = () => {
    const context = new FakeContext(); contexts.push(context)
    const canvas = { width: 300, height: 150, getContext: () => context,
      toBlob: (callback: BlobCallback, type: string) => { assert.equal(type, 'image/png'); callback(new Blob(['mock encoder output'], { type })) } }
    canvases.push(canvas); return canvas as unknown as HTMLCanvasElement
  }
  const sheet = example(); sheet.groups[0]!.rows[0]!.imageUrl = 'https://images.invalid/product.jpg'
  const images = await renderRankExport(sheet, labels, signal(), undefined, factory,
    () => new FakeThumbnail(image => queueMicrotask(() => image.onload?.())) as unknown as HTMLImageElement)
  assert.equal(contexts.reduce((n, ctx) => n + ctx.draws.length, 0), 1, 'loaded thumbnail is passed to PNG drawing')
  assert.equal(images.length, 1); assert.equal(images[0]!.blob.type, 'image/png')
  assert.ok(images[0]!.width > 0 && images[0]!.height > 0)
  assert.ok(canvases.every(c => c.width === 0 && c.height === 0))
})

it('encoding failure or closing while encoding rejects rather than returning partial images', async () => {
  let canvas: { width: number; height: number } | undefined, callback: BlobCallback | undefined
  const factory = () => {
    const c = { width: 300, height: 150, getContext: () => new FakeContext(), toBlob: (cb: BlobCallback) => { callback = cb } }
    canvas = c; return c as unknown as HTMLCanvasElement
  }
  const controller = new AbortController(), pending = renderRankExport(example(), labels, controller.signal, undefined, factory)
  await Promise.resolve() // Empty thumbnail preparation still yields before encoding.
  assert.ok(callback); controller.abort(); callback(new Blob(['mock'], { type: 'image/png' }))
  await assert.rejects(pending, { name: 'AbortError' }); assert.equal(canvas!.width, 0)
  const failed = renderRankExport(example(), labels, signal(), undefined, () => ({ width: 300, height: 150, getContext: () => new FakeContext(), toBlob: (cb: BlobCallback) => cb(null) }) as unknown as HTMLCanvasElement)
  await assert.rejects(failed, (e: unknown) => e instanceof RankExportError && e.code === 'image')
})

it('download uses a separate revocable blob URL and a safe project/site/range PNG filename', t => {
  const sheet = example(); sheet.snapshot = { ...sheet.snapshot, projectName: 'Leaf/tools:test' }
  const name = exportFileName(sheet, 0, 2)
  assert.ok(name.endsWith('_1-2.png') && name.includes('_DE_or_2026-10-08_2026-10-30'))
  assert.ok(!/[\\/:*?"<>|]/.test(name))
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'document'), revocations: string[] = [], later: (() => void)[] = []
  let clicked = 0, removed = 0, attached = 0
  const anchor = { href: '', download: '', style: { display: '' }, click: () => clicked++, remove: () => removed++ }
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => anchor, body: { appendChild: () => attached++ } } })
  t.after(() => { if (descriptor) Object.defineProperty(globalThis, 'document', descriptor); else Reflect.deleteProperty(globalThis, 'document') })
  t.mock.method(URL, 'createObjectURL', () => 'blob:download-test')
  t.mock.method(URL, 'revokeObjectURL', (url: string) => revocations.push(url))
  t.mock.method(globalThis, 'setTimeout', ((fn: () => void) => { later.push(fn); return 0 }) as unknown as typeof setTimeout)
  downloadExportImage(new Blob(['mock'], { type: 'image/png' }), name)
  assert.equal(anchor.download, name); assert.equal(anchor.href, 'blob:download-test')
  assert.equal(clicked, 1); assert.equal(attached, 1); assert.equal(removed, 1)
  assert.deepEqual(revocations, []); later[0]!(); assert.deepEqual(revocations, ['blob:download-test'])
})

class FakeThumbnail {
  crossOrigin = ''; referrerPolicy = ''; decoding = ''
  naturalWidth = 80; naturalHeight = 40
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  removed = false
  private source = ''
  constructor(private start: (image: FakeThumbnail) => void = () => {}) {}
  get src() { return this.source }
  set src(value: string) { this.source = value; this.start(this) }
  removeAttribute(name: string) { assert.equal(name, 'src'); this.source = ''; this.removed = true }
}

it('export keeps each ASIN image from the existing model, including rows without ranks', () => {
  const first = matrix(K1, [{ ...point('2026-10-29'), imageUrl: 'https://images.invalid/direct.jpg' }])
  first.productImages = [{ asin: A1, imageUrl: 'https://images.invalid/fallback.jpg' }, { asin: A2, imageUrl: 'https://images.invalid/empty.jpg' }]
  const sheet = buildRankExport(snapshot, [first, matrix(K2)])
  assert.equal(sheet.groups[0]!.rows[0]!.imageUrl, 'https://images.invalid/direct.jpg')
  assert.equal(sheet.groups[0]!.rows[1]!.imageUrl, 'https://images.invalid/empty.jpg')
  assert.ok(sheet.groups[0]!.rows[1]!.cells.every(cell => cell.label === '-'))
  assert.ok(sheet.groups[1]!.rows.every(row => row.imageUrl === null), 'never borrow an image from another row or keyword')
})

it('thumbnails use anonymous CORS before src, deduplicate URLs, cap concurrency at four and skip broken images', async () => {
  const sheet = example(), urls = Array.from({ length: 6 }, (_, i) => `https://images.invalid/${i}.jpg`)
  const requested: string[] = [], candidates: FakeThumbnail[] = []
  sheet.groups[0]!.rows = urls.map((imageUrl, i) => ({ asin: `A${i}`, imageUrl, cells: [] }))
  sheet.groups[1]!.rows[0]!.imageUrl = urls[0]!
  let active = 0, maxActive = 0
  const images = await loadExportThumbnails(sheet, signal(), () => {
    const image = new FakeThumbnail(value => {
      assert.equal(value.crossOrigin, 'anonymous'); assert.equal(value.referrerPolicy, 'no-referrer')
      requested.push(value.src); maxActive = Math.max(maxActive, ++active)
      queueMicrotask(() => {
        active--
        if (value.src === urls[1]) value.onerror?.()
        else { if (value.src === urls[2]) value.naturalWidth = 0; value.onload?.() }
      })
    })
    candidates.push(image); return image as unknown as HTMLImageElement
  })
  assert.deepEqual(requested, urls); assert.equal(maxActive, 4)
  assert.equal(images.size, 4); assert.ok(!images.has(urls[1]!) && !images.has(urls[2]!))
  assert.ok(candidates.every(image => image.onload === null && image.onerror === null))
  assert.equal(candidates.filter(image => image.removed).length, 2)
})

it('missing or unsafe image URLs create no loads and a timed-out image becomes a placeholder', async () => {
  const sheet = example(), candidates: FakeThumbnail[] = []
  sheet.groups[0]!.rows[0]!.imageUrl = 'javascript:alert(1)'
  sheet.groups[0]!.rows[1]!.imageUrl = 'data:image/png;base64,invalid'
  const factory = () => { const image = new FakeThumbnail(); candidates.push(image); return image as unknown as HTMLImageElement }
  assert.equal((await loadExportThumbnails(sheet, signal(), factory)).size, 0)
  assert.equal(candidates.length, 0)
  sheet.groups[1]!.rows[0]!.imageUrl = 'https://images.invalid/slow.jpg'
  assert.equal((await loadExportThumbnails(sheet, signal(), factory, 1)).size, 0)
  assert.equal(candidates.length, 1); assert.ok(candidates[0]!.removed)
  assert.equal(candidates[0]!.onload, null); assert.equal(candidates[0]!.onerror, null)
})

it('cancelling thumbnail preparation stops pending images and starts no queued loads', async () => {
  const sheet = example(), candidates: FakeThumbnail[] = []
  sheet.groups[0]!.rows = Array.from({ length: 6 }, (_, i) => ({ asin: `A${i}`, imageUrl: `https://images.invalid/${i}.jpg`, cells: [] }))
  const factory = () => { const image = new FakeThumbnail(); candidates.push(image); return image as unknown as HTMLImageElement }
  const early = new AbortController(); early.abort()
  await assert.rejects(loadExportThumbnails(sheet, early.signal, factory), { name: 'AbortError' })
  assert.equal(candidates.length, 0)
  const controller = new AbortController(), pending = loadExportThumbnails(sheet, controller.signal, factory)
  assert.equal(candidates.length, 4); controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(candidates.length, 4)
  assert.ok(candidates.every(image => image.removed && image.onload === null && image.onerror === null))
})

it('ASIN thumbnails fit a 28px box without stretching, changing row heights or moving dates', () => {
  const sheet = example(), page = planExportPages(sheet, [40, 40], 71)[0]!, ctx = new FakeContext()
  const wide = new FakeThumbnail(), tall = new FakeThumbnail(); tall.naturalWidth = 20; tall.naturalHeight = 80
  sheet.groups[0]!.rows[0]!.imageUrl = 'https://images.invalid/wide.jpg'
  sheet.groups[0]!.rows[1]!.imageUrl = 'https://images.invalid/tall.jpg'
  drawRankExportPage(ctx as unknown as CanvasRenderingContext2D, sheet, page, labels, [labels.title], [labels.subtitle], new Map(), 0, 1,
    new Map([[sheet.groups[0]!.rows[0]!.imageUrl!, wide as unknown as HTMLImageElement], [sheet.groups[0]!.rows[1]!.imageUrl!, tall as unknown as HTMLImageElement]]))
  assert.equal(EXPORT_THUMBNAIL_SIZE, 28); assert.equal(EXPORT_LAYOUT.rowHeight, 36)
  assert.deepEqual(ctx.draws.map(draw => draw.args.slice(2)), [[28, 14], [7, 28]])
  const imageX = EXPORT_LAYOUT.padding + EXPORT_LAYOUT.keywordWidth + 8, imageY = page.blocks[0]!.y + 4
  assert.deepEqual(ctx.draws[0]!.args.slice(0, 2), [imageX, imageY + 7])
  assert.deepEqual(ctx.draws[1]!.args.slice(0, 2), [imageX + 10.5, imageY + 36])
  assert.ok(ctx.texts.filter(value => value.text === A1 || value.text === A2).every(value => value.x === imageX + 36))
  assert.equal(ctx.texts.filter(value => value.text === '-' && value.x === imageX + 14).length, 2, 'no-image rows keep their small placeholder')
  assert.equal(ctx.texts.find(value => value.text === '10/08')!.x, EXPORT_LAYOUT.padding + EXPORT_LAYOUT.keywordWidth + EXPORT_LAYOUT.asinWidth + EXPORT_LAYOUT.dateWidth / 2)
})

it('a drawImage failure leaves the ASIN and ranks intact with a thumbnail placeholder', () => {
  const sheet = example(), page = planExportPages(sheet, [40, 40], 71)[0]!, ctx = new FakeContext()
  sheet.groups[0]!.rows[0]!.imageUrl = 'https://images.invalid/broken.jpg'
  ctx.drawImage = () => { throw new Error('image unavailable') }
  assert.doesNotThrow(() => drawRankExportPage(ctx as unknown as CanvasRenderingContext2D, sheet, page, labels, [labels.title], [labels.subtitle], new Map(), 0, 1,
    new Map([[sheet.groups[0]!.rows[0]!.imageUrl!, new FakeThumbnail() as unknown as HTMLImageElement]])))
  assert.equal(ctx.texts.filter(value => value.text === A1).length, 2)
  assert.ok(ctx.texts.some(value => value.text === 'P1-50 ↑'))
  assert.equal(ctx.texts.filter(value => value.text === '-' && value.x === EXPORT_LAYOUT.padding + EXPORT_LAYOUT.keywordWidth + 22).length, 4)
})
