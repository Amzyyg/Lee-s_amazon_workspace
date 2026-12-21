import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'
import { runInNewContext } from 'node:vm'
import type { BaData } from '../src/api/businessAnalysis'
import { getRegisteredTab, type BaViewState } from '../src/views/business-analysis'
import decompTab, { buildDecompActions, compute as computeDecomp } from '../src/views/business-analysis/tab-decomp'
import paretoTab, {
  buildParetoActions,
  compute as computePareto,
  type ParetoFilterPatch,
} from '../src/views/business-analysis/tab-pareto'
import quadrantTab, {
  buildQuadrantActions,
  compute as computeQuadrant,
  fmtRelBench,
} from '../src/views/business-analysis/tab-quadrant'

function loadDraftData(): Required<Pick<BaData, 'meta' | 'asin_site_12m' | 'sku_site_periods'>> {
  const dataPath = resolve(process.cwd(), '..', 'tmp/经营分析草稿-20261212/draft-carbon/data.js')
  const code = readFileSync(dataPath, 'utf8')
  const sandbox: { window: { YFN_DRAFT_DATA?: BaData } } = { window: {} }
  runInNewContext(code, sandbox)
  const raw = sandbox.window.YFN_DRAFT_DATA
  assert.ok(raw && raw.meta && raw.asin_site_12m && raw.sku_site_periods, 'draft data.js must populate window.YFN_DRAFT_DATA')
  return {
    meta: raw.meta,
    asin_site_12m: raw.asin_site_12m,
    sku_site_periods: raw.sku_site_periods,
  }
}

function makeAllState(tab: BaViewState['tab'], params: Record<string, string> = {}): BaViewState {
  return {
    tab,
    site: 'ALL',
    window: tab === 'pareto' ? '12m' : '6m',
    grain: 'asin',
    params,
  }
}

describe('business-analysis F2 tabs (pareto / quadrant / decomp)', () => {
  const draft = loadDraftData()

  it('matches draft 全欧洲 summaries for pareto, quadrant, and decomp', () => {
    assert.equal(paretoTab.id, 'pareto')
    assert.equal(quadrantTab.id, 'quadrant')
    assert.equal(decompTab.id, 'decomp')
    assert.equal(getRegisteredTab('pareto')?.id, 'pareto')
    assert.equal(getRegisteredTab('quadrant')?.id, 'quadrant')
    assert.equal(getRegisteredTab('decomp')?.id, 'decomp')

    const paretoRes = computePareto(
      { meta: draft.meta, asin_site_12m: draft.asin_site_12m },
      makeAllState('pareto'),
    )
    assert.equal(paretoRes.summary.clearance, 23)
    assert.equal(paretoRes.summary.A.count, 36)
    assert.equal(paretoRes.summary.B.count, 56)
    assert.equal(paretoRes.summary.C.count, 154)

    const quadrantRes = computeQuadrant(
      { meta: draft.meta, sku_site_periods: draft.sku_site_periods },
      makeAllState('quadrant'),
    )
    assert.equal(quadrantRes.summary.star.count, 69)

    const decompRes = computeDecomp(
      { meta: draft.meta, sku_site_periods: draft.sku_site_periods },
      makeAllState('decomp'),
    )
    assert.ok(Math.abs(decompRes.prev - 25396443) <= 1, `expected prev ~25396443, got ${decompRes.prev}`)
    assert.ok(Math.abs(decompRes.cur - 31306184) <= 1, `expected cur ~31306184, got ${decompRes.cur}`)
    assert.ok(Math.abs(decompRes.summary.prev - 25396443) <= 1)
    assert.ok(Math.abs(decompRes.summary.cur - 31306184) <= 1)

    const partsSum = Object.values(decompRes.parts).reduce((s, v) => s + v, 0)
    assert.ok(Math.abs(decompRes.prev + partsSum - decompRes.cur) <= 1)
  })

  it('applies review fixes and decomp drill params (sku, site, group)', () => {
    assert.equal(fmtRelBench(0.035), '较同站快 3.5 个百分点')
    assert.equal(fmtRelBench(-0.02), '较同站慢 2.0 个百分点')

    const paretoRes = computePareto(
      { meta: draft.meta, asin_site_12m: draft.asin_site_12m },
      makeAllState('pareto'),
    )
    const captured: ParetoFilterPatch[] = []
    const pActions = buildParetoActions(paretoRes, (p) => captured.push(p), () => {})
    const adAct = pActions.find((a) => a.tag === '压广告可救')
    assert.ok(adAct && adAct.detail?.includes('理论改善上限'))
    adAct.onAction?.()
    assert.deepEqual(captured[captured.length - 1]?.causes, ['只因广告', '任一改善即可'])

    const quadrantRes = computeQuadrant(
      { meta: draft.meta, sku_site_periods: draft.sku_site_periods },
      makeAllState('quadrant'),
    )
    const qActions = buildQuadrantActions(quadrantRes, () => {}, () => {})
    const potAct = qActions.find((a) => a.tag?.includes('潜力控费'))
    assert.ok(potAct && potAct.detail?.includes('广告占总销售（TACoS）'))

    const decompAll = computeDecomp(
      { meta: draft.meta, sku_site_periods: draft.sku_site_periods },
      makeAllState('decomp'),
    )
    const dActions = buildDecompActions(decompAll, () => {})
    const adUpAct = dActions.find((a) => a.tag?.includes('广告放量'))
    assert.ok(adUpAct && adUpAct.title.includes('广告占总销售（TACoS）'))

    const topRow = decompAll.top20[0]!
    const drilledSku = computeDecomp(
      { meta: draft.meta, sku_site_periods: draft.sku_site_periods },
      makeAllState('decomp', { sku: topRow.sku, site: topRow.site }),
    )
    assert.equal(drilledSku.totalRows, 1)
    assert.equal(drilledSku.scopeLabel, `${topRow.sku} · ${topRow.site}`)

    const drilledDog = computeDecomp(
      { meta: draft.meta, sku_site_periods: draft.sku_site_periods },
      makeAllState('decomp', { group: 'dog' }),
    )
    assert.equal(drilledDog.totalRows, quadrantRes.summary.dog.count)
  })
})
