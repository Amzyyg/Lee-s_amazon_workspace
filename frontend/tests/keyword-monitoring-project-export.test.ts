import assert from 'node:assert/strict'
import { it } from 'node:test'
import { readFileSync } from 'node:fs'
import type { MonitorState, RankMatrix, RankPoint } from '../src/api/keywordMonitoring'
import type { ScopeRef, SiteCode } from '../src/types/operations'
import { EXPORT_DATE_PRESETS, exportRange, exportQueryRanges, loadRankExport, planSingleExportPage, planExportPages, RankExportError,
  type KeywordExportRequest, type RankExportSheet, type ExportTransport } from '../src/views/operations/keywordMonitoring/rankExport'
import { renderRankExport, exportFileName, type ExportLabels } from '../src/views/operations/keywordMonitoring/rankExportPng'

const A1 = 'B000000001', A2 = 'B000000002'
const request: KeywordExportRequest = { scope: { projectId: 'p1', siteCode: 'UK' }, projectName: 'Project One', position: 'or',
  allKeywords: false, keyword: 'current-tab', rangeMode: 'auto', startDate: '', endDate: '', siteCodes: ['ES', 'IT', 'FR', 'DE', 'UK'] }
const signal = () => new AbortController().signal
function state(scope: ScopeRef, keywords = scope.siteCode === 'UK' ? [] : ['shared']): MonitorState {
  return { config: { ...scope, asins: [A1, A2], keywords, enabled: false, enabledPairs: [], updatedAt: null,
    providerId: scope.siteCode === 'FR' ? 'xydc' : 'sorftime-legacy' }, businessDate: '2026-11-05', lastRun: null }
}
function point(date: string, page = 2): RankPoint {
  return { asin: A1, date, page, pageRank: 10, totalRank: null, providerId: 'sorftime-legacy', observedTime: null, collectedAt: '2026-11-05T00:00:00Z' }
}
const emptyRanks: ExportTransport['ranks'] = async (scope, keyword, position, from, to, _signal, providerId) => ({
  ...scope, keyword, position, providerId, asins: [A1, A2], dates: [], rows: [], pairStates: [], naturalFailures: [], productImages: [],
  range: { from: from!, to: to!, maxDays: 30 },
})
function makeMatrix(scope: ScopeRef, keyword: string, from: string, to: string, rows: RankPoint[] = []): RankMatrix {
  return { ...scope, keyword, position: 'or', providerId: state(scope).config.providerId, asins: [A1, A2], dates: [...new Set(rows.map(row => row.date))].sort(),
    rows, pairStates: [], range: { from, to, maxDays: 30 } }
}
const isChanged = (error: unknown) => error instanceof RankExportError && error.code === 'changed'

it('quick export dates use businessDate, include today, and resolve full calendar months across years/leap years', () => {
  assert.deepEqual(EXPORT_DATE_PRESETS, ['current', '7d', '14d', '30d', 'lastMonth', 'thisMonth'])
  const range = (preset: typeof EXPORT_DATE_PRESETS[number], today = '2026-11-05') => exportRange('custom', '', '', today, preset)
  assert.deepEqual(range('7d'), { from: '2026-10-30', to: '2026-11-05' })
  assert.deepEqual(range('14d'), { from: '2026-10-23', to: '2026-11-05' })
  assert.deepEqual(range('30d'), { from: '2026-10-07', to: '2026-11-05' })
  assert.deepEqual(range('thisMonth'), { from: '2026-11-01', to: '2026-11-05' })
  assert.deepEqual(range('thisMonth', '2026-10-31'), { from: '2026-10-01', to: '2026-10-31' })
  assert.deepEqual(range('lastMonth'), { from: '2026-10-01', to: '2026-10-31' })
  assert.deepEqual(range('lastMonth', '2027-01-01'), { from: '2026-12-01', to: '2026-12-31' })
  assert.deepEqual(range('lastMonth', '2028-03-01'), { from: '2028-02-01', to: '2028-02-29' })
  assert.deepEqual(range('lastMonth', '2027-03-01'), { from: '2027-02-01', to: '2027-02-28' })
  assert.deepEqual(range('thisMonth', '2026-11-01'), { from: '2026-11-01', to: '2026-11-01' })
  assert.throws(() => range('7d', '2026-02-30'), RankExportError)
  assert.throws(() => exportRange('custom', '2026-10-01', '2026-10-31', '', 'current'), RankExportError, 'old custom-query cap remains 30')
})

it('31-day export requests split into non-overlapping <=30-day reads without losing the final day', () => {
  assert.deepEqual(exportQueryRanges('2026-10-01', '2026-10-31'), [{ from: '2026-10-01', to: '2026-10-30' }, { from: '2026-10-31', to: '2026-10-31' }])
  assert.deepEqual(exportQueryRanges('2028-02-01', '2028-02-29'), [{ from: '2028-02-01', to: '2028-02-29' }])
  assert.throws(() => exportQueryRanges('2026-10-01', '2026-11-01'), RankExportError)
  assert.throws(() => exportQueryRanges('2026-11-05', '2026-11-01'), RankExportError)
})

it('all sites skip unconfigured UK, preserve project site order and include all saved keywords even when paused', async () => {
  const configs: SiteCode[] = [], ranks: string[] = [], progresses: number[] = []
  let active = 0, maxActive = 0
  const sheet = await loadRankExport({ ...request, datePreset: '7d' }, signal(), done => progresses.push(done), {
    monitor: async scope => { assert.equal(scope.projectId, 'p1'); configs.push(scope.siteCode); return state(scope, scope.siteCode === 'DE' ? ['shared', 'second'] : undefined) },
    ranks: async (...args) => {
      ranks.push(`${args[0].siteCode}:${args[1]}`); maxActive = Math.max(maxActive, ++active)
      await new Promise(resolve => setTimeout(resolve, args[0].siteCode === 'DE' ? 2 : 0)); active--
      assert.equal(args[2], 'or'); assert.equal(args[3], '2026-10-30'); assert.equal(args[4], '2026-11-05')
      return emptyRanks(...args)
    },
  })
  assert.deepEqual(configs, ['UK', 'DE', 'FR', 'IT', 'ES'])
  assert.deepEqual(sheet.siteSnapshots!.map(snapshot => snapshot.scope.siteCode), ['DE', 'FR', 'IT', 'ES'])
  assert.deepEqual(sheet.groups.map(group => `${group.siteCode}:${group.keyword}`), ['DE:shared', 'DE:second', 'FR:shared', 'IT:shared', 'ES:shared'])
  assert.deepEqual(ranks, ['DE:shared', 'DE:second', 'FR:shared', 'IT:shared', 'ES:shared'])
  assert.equal(maxActive, 2); assert.deepEqual(progresses, [0, 1, 2, 3, 4, 5])
  assert.equal(sheet.groups.flatMap(group => group.rows).length, 10)
  assert.equal(sheet.dates.length, 7)
  assert.ok(sheet.groups.every(group => group.rows.every(row => row.cells.length === 7 && row.cells.every(cell => cell.label === '-' && !cell.failed && !cell.trend))))
})

it('same keyword/ASIN in different sites stays separate with one common axis and no cross-site colors', async () => {
  const sheet = await loadRankExport({ ...request, siteCodes: ['FR', 'DE'] }, signal(), undefined, {
    monitor: async scope => state(scope),
    ranks: async (scope, word, _position, from, to, _signal, provider) => {
      const date = scope.siteCode === 'DE' ? '2026-10-29' : '2026-10-08'
      const value = makeMatrix(scope, word, from!, to!, [{ ...point(date, scope.siteCode === 'DE' ? 2 : 9), providerId: provider! }])
      value.productImages = [{ asin: A1, imageUrl: `https://images.invalid/${scope.siteCode}.jpg` }]
      return value
    },
  })
  assert.equal(sheet.dates[0], '2026-10-08'); assert.equal(sheet.dates.at(-1), '2026-10-29')
  assert.deepEqual(sheet.groups.map(group => group.siteCode), ['DE', 'FR'])
  assert.equal(sheet.groups[0]!.rows[0]!.cells[0]!.label, '-')
  assert.equal(sheet.groups[0]!.rows[0]!.cells.at(-1)!.label, 'P2-10')
  assert.equal(sheet.groups[1]!.rows[0]!.cells[0]!.label, 'P9-10')
  assert.equal(sheet.groups[1]!.rows[0]!.cells.at(-1)!.label, '-')
  assert.ok(sheet.groups.every(group => group.rows[0]!.cells.every(cell => !cell.trend)))
  assert.equal(sheet.groups[0]!.rows[0]!.imageUrl, 'https://images.invalid/DE.jpg')
  assert.equal(sheet.groups[1]!.rows[0]!.imageUrl, 'https://images.invalid/FR.jpg')
})

it('last month retains 31 days, boundary colors, real failures and images from either chunk', async () => {
  const calls: string[][] = []
  const sheet = await loadRankExport({ ...request, scope: { projectId: 'p1', siteCode: 'DE' }, siteCodes: undefined, allKeywords: false, keyword: 'shared', datePreset: 'lastMonth' }, signal(), undefined, {
    monitor: async scope => state(scope),
    ranks: async (scope, word, _position, from, to) => {
      calls.push([from!, to!])
      const value = makeMatrix(scope, word, from!, to!, [point(to!, to === '2026-10-31' ? 1 : 2)])
      if (to === '2026-10-31') {
        value.naturalFailures = [{ asin: A2, date: to, reason: 'noData', requestId: 'actual-check' }]
        value.productImages = [{ asin: A2, imageUrl: 'https://images.invalid/second-chunk.jpg' }]
      }
      return value
    },
  })
  assert.deepEqual(calls, [['2026-10-01', '2026-10-30'], ['2026-10-31', '2026-10-31']])
  assert.equal(sheet.dates.length, 31); assert.equal(sheet.dates.at(-1), '2026-10-31')
  assert.equal(sheet.groups[0]!.rows[0]!.cells[30]!.trend, 'up')
  assert.equal(sheet.groups[0]!.rows[1]!.cells[30]!.failed, true)
  assert.ok(sheet.groups[0]!.rows[1]!.cells.slice(0, 30).every(cell => !cell.failed))
  assert.equal(sheet.groups[0]!.rows[1]!.imageUrl, 'https://images.invalid/second-chunk.jpg')
  assert.equal(sheet.groups.length, 1); assert.equal(sheet.siteSnapshots, undefined)
})

it('no-config sites can be skipped but config errors, foreign identity and changed business dates cannot', async () => {
  let rankReads = 0
  const ranks: ExportTransport['ranks'] = async (...args) => { rankReads++; return emptyRanks(...args) }
  await assert.rejects(loadRankExport({ ...request, siteCodes: ['UK'] }, signal(), undefined, { monitor: async scope => state(scope), ranks }),
    (error: unknown) => error instanceof RankExportError && error.code === 'empty')
  await assert.rejects(loadRankExport({ ...request, siteCodes: ['UK', 'DE'] }, signal(), undefined, {
    monitor: async scope => { if (scope.siteCode === 'DE') throw Error('config unavailable'); return state(scope) }, ranks,
  }), /config unavailable/)
  for (const change of ['project', 'site', 'date']) {
    await assert.rejects(loadRankExport({ ...request, siteCodes: ['UK', 'DE'] }, signal(), undefined, {
      monitor: async scope => {
        const value = state(scope)
        if (scope.siteCode === 'DE') {
          if (change === 'project') value.config.projectId = 'other'
          if (change === 'site') value.config.siteCode = 'ES'
          if (change === 'date') value.businessDate = '2026-11-06'
        }
        return value
      }, ranks,
    }), isChanged)
  }
  assert.equal(rankReads, 0)
})

it('all-site request validation rejects duplicate/unknown sites without expanding the supplied project list', async () => {
  let reads = 0
  for (const sites of [[], ['DE', 'DE'], ['US']] as SiteCode[][]) {
    await assert.rejects(loadRankExport({ ...request, siteCodes: sites }, signal(), undefined, {
      monitor: async scope => { reads++; return state(scope) }, ranks: emptyRanks,
    }), isChanged)
  }
  assert.equal(reads, 0)
  const seen: SiteCode[] = []
  await loadRankExport({ ...request, siteCodes: ['ES', 'DE'] }, signal(), undefined, {
    monitor: async scope => { seen.push(scope.siteCode); return state(scope) }, ranks: emptyRanks,
  })
  assert.deepEqual(seen, ['DE', 'ES'])
})

it('a second monthly chunk failure aborts a peer and never returns a partially exported month/site', async () => {
  const calls: string[] = [], peerSignals: AbortSignal[] = []
  await assert.rejects(loadRankExport({ ...request, siteCodes: ['DE', 'FR'], datePreset: 'lastMonth' }, signal(), undefined, {
    monitor: async scope => state(scope),
    ranks: async (scope, word, _position, from, to, s) => {
      calls.push(`${scope.siteCode}:${from}`); peerSignals.push(s)
      if (scope.siteCode === 'FR') return new Promise((_resolve, reject) => s.addEventListener('abort', () => reject(s.reason), { once: true }))
      if (from === '2026-10-31') throw Error('day31 failed')
      return makeMatrix(scope, word, from!, to!)
    },
  }), /day31 failed/)
  assert.deepEqual(calls, ['DE:2026-10-01', 'FR:2026-10-01', 'DE:2026-10-31'])
  assert.ok(peerSignals.every(s => s.aborted))
})

it('cancelling a project export cancels both global workers before any further sites are queried', async () => {
  const controller = new AbortController(), calls: SiteCode[] = [], peers: AbortSignal[] = []
  let started!: () => void
  const ready = new Promise<void>(resolve => { started = resolve })
  const pending = loadRankExport(request, controller.signal, undefined, {
    monitor: async scope => state(scope),
    ranks: (scope, _word, _position, _from, _to, s) => {
      calls.push(scope.siteCode); peers.push(s); if (calls.length === 2) started()
      return new Promise((_resolve, reject) => s.addEventListener('abort', () => reject(s.reason), { once: true }))
    },
  })
  await ready; controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.deepEqual(calls, ['DE', 'FR']); assert.ok(peers.every(s => s.aborted))
})

async function largeSheet(): Promise<RankExportSheet> {
  const sheet = await loadRankExport({ ...request, datePreset: 'lastMonth' }, signal(), undefined, { monitor: async scope => state(scope), ranks: emptyRanks })
  sheet.groups = sheet.groups.map(group => ({ ...group, rows: Array.from({ length: 50 }, (_, index) => ({ ...group.rows[0]!, asin: `${group.siteCode}-${index}` })) }))
  return sheet
}

it('all sites fit one full page by scaling, with ordered site headings and every row preserved', async () => {
  const sheet = await largeSheet(), heights = sheet.groups.map(() => 40)
  assert.ok(planExportPages(sheet, heights, 71).length > 1, 'fixture would previously require multiple pages')
  const page = planSingleExportPage(sheet, heights, 71)
  assert.deepEqual(page.siteHeaders!.map(header => header.siteCode), ['DE', 'FR', 'IT', 'ES'])
  assert.deepEqual(page.blocks.flatMap(block => block.rows.map(row => row.asin)), sheet.groups.flatMap(group => group.rows.map(row => row.asin)))
  assert.ok(page.scale! < 2 && page.scale! >= 0.5)
  const width = Math.floor(page.width * page.scale!), height = Math.floor(page.height * page.scale!)
  assert.ok(width <= 16_000 && height <= 16_000 && width * height <= 32_000_000)
  assert.ok(page.blocks.every((block, index) => block.y > page.siteHeaders![index]!.y))
  assert.throws(() => planSingleExportPage(sheet, heights, 71, { maxPixels: 100, maxSide: 100 }),
    (error: unknown) => error instanceof RankExportError && error.code === 'size')
})

it('single-image rendering encodes once and includes site labels, final ASIN and all 31 date columns', async () => {
  const sheet = await largeSheet(), texts: string[] = [], scales: number[] = [], canvases: { width: number; height: number }[] = []
  let encodes = 0
  const factory = () => {
    const ctx = { measureText: (text: string) => ({ width: text.length * 7 }), fillRect() {}, strokeRect() {},
      fillText(text: string) { texts.push(text) }, scale(x: number) { scales.push(x) } }
    const canvas = { width: 1, height: 1, getContext: () => ctx, toBlob(cb: BlobCallback, type: string) { encodes++; assert.equal(type, 'image/png'); cb(new Blob(['mock'], { type })) } }
    canvases.push(canvas); return canvas as unknown as HTMLCanvasElement
  }
  const labels: ExportLabels = { title: 'Project One · All sites', subtitle: 'October 2026', keyword: 'Keyword', asin: 'ASIN', noDates: 'No dates', failed: 'Failed', page: (i, n) => `${i}/${n}`, site: code => `Site ${code}` }
  const images = await renderRankExport(sheet, labels, signal(), undefined, factory)
  assert.equal(images.length, 1); assert.equal(encodes, 1); assert.ok(scales[0]! < 2)
  assert.deepEqual(texts.filter(text => text.startsWith('Site ')), ['Site DE', 'Site FR', 'Site IT', 'Site ES'])
  assert.equal(texts.filter(text => text === 'shared').length, 4, 'same keyword across sites is never merged')
  assert.ok(texts.includes('ES-49') && texts.includes('10/01') && texts.includes('10/31'))
  assert.ok(canvases.every(canvas => canvas.width === 0 && canvas.height === 0))
  assert.match(exportFileName(sheet, 0, 1), /all-sites_DE-FR-IT-ES_or_2026-10-01_2026-10-31\.png$/)
})

it('Vue wiring exposes all-sites action on empty current-site configs and does not auto-query on export date selection', () => {
  // Source integration contract, not a browser interaction test.
  const panel = readFileSync('src/views/operations/keywordMonitoring/KeywordMonitoringPanel.vue', 'utf8')
  const parent = readFileSync('src/views/operations/OperationsView.vue', 'utf8')
  assert.match(parent, /:project-site-codes="projectSiteRefs\.map\(site => site\.siteCode\)"/)
  const allButton = panel.split('\n').find(line => line.includes('@click="openExport(true)"'))!
  assert.ok(allButton && !allButton.includes('config.asins') && !allButton.includes('config.keywords'))
  const preset = panel.split('\n').find(line => line.includes('v-model="exportPreset"'))!
  assert.ok(preset && !preset.includes('@change="query"'))
  assert.match(panel, /@click="openExport\(false\)"/)
  assert.match(panel, /allKeywords: allSites \|\| exportAllKeywords\.value/)
  assert.match(panel, /siteCodes: allSites \? \[\.\.\.\(props\.projectSiteCodes/)
})
