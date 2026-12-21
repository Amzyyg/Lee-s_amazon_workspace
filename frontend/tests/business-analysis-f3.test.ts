import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import type { BaTabResponseMap } from '../src/api/businessAnalysis'
import type { BaViewState } from '../src/views/business-analysis/tabRegistry'
import breakevenTab from '../src/views/business-analysis/tab-breakeven'
import profitTab from '../src/views/business-analysis/tab-profit'
import seasonTab, { computeSeason } from '../src/views/business-analysis/tab-season'

type DraftDataset = BaTabResponseMap['breakeven'] & BaTabResponseMap['profit'] & BaTabResponseMap['season']

function loadDraftData(): DraftDataset {
  const here = dirname(fileURLToPath(import.meta.url))
  const dataPath = resolve(here, '../../tmp/经营分析草稿-20261212/draft-carbon/data.js')
  const code = readFileSync(dataPath, 'utf8')
  const sandbox: { window: { YFN_DRAFT_DATA?: DraftDataset } } = { window: {} }
  runInNewContext(code, sandbox)
  assert.ok(sandbox.window.YFN_DRAFT_DATA, 'window.YFN_DRAFT_DATA must be populated from draft data.js')
  return sandbox.window.YFN_DRAFT_DATA
}

describe('business analysis F3 compute parity', () => {
  const draftData = loadDraftData()

  it('computes breakeven, profit, and season for site ALL against draft data', () => {
    const beState: BaViewState = { tab: 'breakeven', site: 'ALL', window: '6m', grain: 'asin', params: {} }
    const be = breakevenTab.compute(draftData, beState)
    assert.equal(be.summary.loss.count, 145)

    const pfState: BaViewState = { tab: 'profit', site: 'ALL', window: '3m', grain: 'asin', params: {} }
    const pf = profitTab.compute(draftData, pfState)
    const novSummary = pf.summary.months.find((m) => m.month === '2026-11')
    const novWaterfall = pf.excl.find((m) => m.month === '2026-11')
    assert.equal(novWaterfall?.profit_wan, -4.8)
    assert.equal(novWaterfall?.margin, -1.5)
    assert.equal(novSummary?.finProfitWan, -4.8)
    assert.equal(novSummary?.margin, -1.5)

    const snState: BaViewState = { tab: 'season', site: 'ALL', window: '24m', grain: 'asin', params: {} }
    assert.equal(seasonTab.id, 'season')
    const sn = computeSeason(draftData, snState, '2026-12-13')
    const ukSea = sn.timelineRows.find((r) => r.site === 'UK' && r.mode === 'sea')
    assert.equal(ukSea?.orderBy, '2026-12-25')
    assert.equal(ukSea?.daysLeft, 12)
    assert.equal(ukSea?.status, 'urgent')
  })
})
