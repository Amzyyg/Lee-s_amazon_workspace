// Focused offline checks for the 2026-11 feedback round (F1-F6 frontend + B1/B2/B3/B4 integration). SYNTHETIC values only;
// no network, no browser. Passing tests prove parser/state/layout-source invariants, NOT real API or visual readiness.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, describe, it } from 'node:test'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { fetchCollectionHealth, parseCollectionHealth } from '../src/api/collection'
import { ApiError } from '../src/api/http'
import { fetchMonthlyUsageSummary, parseMonthlyUsageSummary } from '../src/api/sharedServices'
import { summarizeJevRequestFailure, summarizeJevResponse } from '../src/composables/jevFailure'
import { isNotPersistedError } from '../src/composables/useJevJudgements'
import { t } from '../src/i18n'
import type { JevResponse } from '../src/types/jevJudgement'
import { isTechnicalMatchLabel, placementDisplayText, usageArcFraction, usageLabel, usageTone } from '../src/views/advertising/adsFormat'
import { createCategoryLoader } from '../src/views/advertising/campaigns/categoryLoads'
import MatchChip from '../src/views/advertising/components/MatchChip.vue'
import { healthTone, summaryChips, taskCountText } from '../src/views/collection/collectionHealth'
import { buildAgingInfo } from '../src/views/inventoryAging/agingInfo'
import type { AgingResponse } from '../src/types/inventoryAging'
import { jsonResponse, stubFetch } from './helpers'

const src = (path: string): string => readFileSync(`src/${path}`, 'utf8').replace(/\r\n/g, '\n')
let cleanup: (() => void) | null = null
afterEach(() => {
  cleanup?.()
  cleanup = null
})

// ------------------------------------------------------------------------------------------------ B2 monthly summary
const provider = (providerId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  providerId, name: `SYN ${providerId}`, attempts: 0, sentRequests: 0, failedSends: 0, notSentAttempts: 0, units: [], ...overrides,
})
const summaryBody = (providers: unknown[]): Record<string, unknown> => ({
  from: '2026-11-01', to: '2026-11-09', businessDate: '2026-11-09', businessTimeZone: 'Asia/Shanghai', asOf: null, providers,
})

describe('B2 monthly usage summary', () => {
  it('parses exactly three providers into the fixed order and keeps unknown quantities null (never 0)', () => {
    const parsed = parseMonthlyUsageSummary(summaryBody([
      provider('sorftime-legacy'),
      provider('xydc', { attempts: 3, sentRequests: 2, failedSends: 1, units: [{ unit: 'credits', unitLabel: 'credits', confirmedQuantity: null, estimatedQuantity: '12.50', unknownAttempts: 1, notChargedAttempts: 0 }] }),
      provider('sellersprite'),
    ]))
    assert.deepEqual(parsed.providers.map((p) => p.providerId), ['xydc', 'sellersprite', 'sorftime-legacy'])
    assert.equal(parsed.providers[0]!.units[0]!.confirmedQuantity, null)
    assert.equal(parsed.providers[0]!.units[0]!.estimatedQuantity, '12.50')
  })
  it('rejects a missing / duplicated provider card and a duplicated unit (contract drift, not filled)', () => {
    assert.throws(() => parseMonthlyUsageSummary(summaryBody([provider('xydc'), provider('sellersprite')])))
    assert.throws(() => parseMonthlyUsageSummary(summaryBody([provider('xydc'), provider('xydc'), provider('sellersprite')])))
    const unit = { unit: 'request', unitLabel: 'request', confirmedQuantity: '1', estimatedQuantity: null, unknownAttempts: 0, notChargedAttempts: 0 }
    assert.throws(() => parseMonthlyUsageSummary(summaryBody([provider('xydc', { units: [unit, unit] }), provider('sellersprite'), provider('sorftime-legacy')])))
  })
  it('sends no filter or query parameter and surfaces a 503 as an error (no fake cards)', async () => {
    const stub = stubFetch(() => jsonResponse({ reason: 'store unavailable' }, 503))
    cleanup = stub.restore
    await assert.rejects(fetchMonthlyUsageSummary(new AbortController().signal), (error: unknown) => error instanceof ApiError)
    assert.equal(stub.calls.length, 1)
    assert.match(stub.calls[0]!.url, /\/shared-services\/usage\/monthly-summary$/)
  })
})

// ------------------------------------------------------------------------------------------------ B3 collection health
const healthRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  key: 'erp:SYN-1', source: 'erp', interfaceId: 'SYN-1', label: 'Synthetic interface', dataset: null, taskCount: null,
  state: 'partial', lastRunAt: null, lastSuccessAt: null, dataThrough: null, reason: 'latest scope failed', ...overrides,
})
const healthBody = (rows: unknown[], taskCount: number | null = null): Record<string, unknown> => ({
  checkedAt: '2026-11-09T01:00:00Z', businessDate: '2026-11-09', businessTimeZone: 'Asia/Shanghai',
  summary: { taskCount, interfaceCount: rows.length, succeeded: 0, running: 0, partial: rows.length, failed: 0, stale: 0, unknown: 0, paused: 0 },
  rows,
})

describe('B3 collection health', () => {
  it('parses rows, keeps a null task count null and the server reason verbatim', () => {
    const parsed = parseCollectionHealth(healthBody([healthRow()]))
    assert.equal(parsed.summary.taskCount, null)
    assert.equal(parsed.rows[0]!.reason, 'latest scope failed')
    assert.equal(taskCountText(null), t('collection.health.taskUnknown'))
    assert.notEqual(taskCountText(null), String(parsed.summary.interfaceCount), 'the interface count is never shown as the task count')
  })
  it('rejects an unknown state and duplicate keys', () => {
    assert.throws(() => parseCollectionHealth(healthBody([healthRow({ state: 'green' })])))
    assert.throws(() => parseCollectionHealth(healthBody([healthRow(), healthRow()])))
  })
  it('only succeeded is green; partial / stale / failed / unknown never are', () => {
    assert.equal(healthTone('succeeded'), 'success')
    for (const state of ['partial', 'stale', 'failed', 'unknown', 'paused', 'running'] as const) assert.notEqual(healthTone(state), 'success', state)
    const chips = summaryChips(parseCollectionHealth(healthBody([healthRow()])).summary)
    assert.equal(chips.length, 7, 'zero counts stay visible')
  })
  it('explains the read-only evidence limits and labels the success column as published/success evidence', () => {
    const panel = src('views/collection/CollectionHealthPanel.vue')
    assert.match(panel, /<p class="yfn-muted colh__hint" data-collection="health-scope-note">\{\{ t\('collection\.health\.scopeNote'\) \}\}<\/p>/, 'always visible')
    assert.match(t('collection.health.scopeNote'), /青龙/)
    assert.match(t('collection.health.scopeNote'), /不代表所有采集都已成功/)
    assert.match(t('collection.health.empty'), /不代表采集全部成功/)
    assert.equal(t('collection.health.col.lastSuccess'), '最近已发布/成功证据')
    assert.match(panel, /<span v-else class="yfn-muted" :title="t\('collection\.health\.noRun'\)">—<\/span>/, 'a null lastRunAt is not shown as a run')
  })
  it('reads only the separate health route', async () => {
    const stub = stubFetch(() => jsonResponse(healthBody([])))
    cleanup = stub.restore
    const result = await fetchCollectionHealth(null, new AbortController().signal)
    assert.equal(result.rows.length, 0)
    assert.match(stub.calls[0]!.url, /\/collection\/health$/)
    assert.equal(stub.calls[0]!.method, 'GET')
  })
})

// ------------------------------------------------------------------------------------------------ B4 JEV grouping
describe('B4 JEV failure grouping', () => {
  const decision = (kind: 'semantic' | 'data', status: string, origin: string | null, reason: string | null, label: string | null = null) => ({ kind, status, origin, reason, label })
  it('keeps upstream non-success, not-sent (missing/notAttempted) and persistence failure distinct; successes need a label', () => {
    const response = {
      terms: [
        { term: 'a', semantic: decision('semantic', 'failed', 'httpStatus', 'HTTP404 from upstream'), data: decision('data', 'missing', 'notAttempted', '本列的请求未发送') },
        { term: 'b', semantic: decision('semantic', 'cached', 'cache', null, 'relevant'), data: decision('data', 'gated', 'noUsableData', null, 'insufficientEvidence') },
        { term: 'c', semantic: decision('semantic', 'judged', 'model', null, 'irrelevant'), data: decision('data', 'missing', null, null) },
      ],
      failedCodes: [
        { term: 'a', kind: 'semantic', code: 'httpStatus' },
        { term: 'a', kind: 'data', code: 'notAttempted' },
        { term: 'z', kind: 'data', code: 'notAttempted' },
        { term: 'y', kind: 'semantic', code: 'timeout' },
      ],
      persisted: 'failed',
    } as unknown as JevResponse
    const summary = summarizeJevResponse(response, 2)
    assert.deepEqual(summary.upstream.map((g) => [g.origin, g.columns]), [['httpStatus', 1], ['timeout', 1]], 'failedCodes de-duplicated; notAttempted never upstream')
    assert.deepEqual(summary.upstream[0]!.reasons, ['HTTP404 from upstream'])
    assert.equal(summary.notAttemptedColumns, 2, 'the missing/notAttempted column + an unmatched notAttempted code')
    assert.equal(summary.unsentBatches, 2)
    assert.equal(summary.persistenceFailed, true)
    assert.equal(summary.succeededColumns, 3, 'cached + gated + judged with a label; missing is never a success')
    assert.notEqual(t('jev.failure.origin.httpStatus'), t('jev.notEnabled'), 'an upstream 404 is not "route not enabled"')
  })
  it('classifies the judge 503 jevResultNotPersisted as persistence, not upstream; other request failures stay upstream', () => {
    const persisted = summarizeJevRequestFailure('jevResultNotPersisted', 'cache write failed', 1)
    assert.equal(persisted.persistenceFailed, true)
    assert.equal(persisted.persistenceReason, 'cache write failed')
    assert.deepEqual(persisted.upstream, [])
    const other = summarizeJevRequestFailure('Bad Gateway', 'upstream', 3)
    assert.deepEqual(other.upstream.map((g) => g.origin), ['Bad Gateway'])
    assert.equal(other.persistenceFailed, false)
    // The shared http layer never maps the body `code`; the 503 is recognised by its detail (JEV-local rule).
    const notPersisted = new ApiError('unavailable', 'Capability unavailable (HTTP 503)', 503, 'cache write failed', null, '模型可能已被调用并计费，但判断结果未能写入缓存')
    const storage = new ApiError('unavailable', 'Capability unavailable (HTTP 503)', 503, 'jev store missing', null, null)
    assert.equal(isNotPersistedError(notPersisted), true)
    assert.equal(isNotPersistedError(storage), false)
    const jev = src('composables/useJevJudgements.ts')
    assert.doesNotMatch(jev.slice(jev.indexOf('async function judge()'), jev.indexOf('function stop()')), /setTimeout|retry\(/, 'no silent retry')
  })
})

// ------------------------------------------------------------------------------------------------ F2 ads list
describe('F2 active ledger / classified rows', () => {
  it('draws the ring only for a real ratio (full ring above 100%) and keeps the unclamped label', () => {
    assert.equal(usageArcFraction(usageTone('ratio', '0.4'), '0.4'), 0.4)
    assert.equal(usageArcFraction(usageTone('ratio', '1.5'), '1.5'), 1)
    assert.equal(usageTone('ratio', '1.5'), 'over')
    assert.equal(usageArcFraction(usageTone('zeroBudget', null), null), 0)
    assert.equal(usageArcFraction(usageTone('noPairedDays', null), null), 0)
    assert.match(usageLabel('ratio', '1.5', true), /150/)
  })
  it('the shared row hides portfolio/as-of standing text and puts amount + ring on one line', () => {
    const row = src('views/advertising/campaigns/CampaignRowCells.vue')
    const template = row.slice(row.indexOf('<template>'), row.indexOf('</template>\n\n<style'))
    assert.doesNotMatch(template, /cr__portfolio|identity\.portfolioName \}\}/)
    assert.doesNotMatch(template, /class="ads-sub"[^>]*>\{\{ t\('ads\.campaign\.asOf'/)
    assert.match(template, /<span v-if="field === 'cost'" class="ads-cost">\s*<MetricCell[\s\S]*?<BudgetUsageCell v-if="row\.usage"/)
    const cell = src('views/advertising/components/BudgetUsageCell.vue')
    assert.doesNotMatch(cell, /ads-usage__track"|<span class="yfn-num">\{\{ label \}\}/, 'no standing percentage or horizontal bar')
    assert.match(cell, /<BudgetUsageCalendar v-if="opened"/, 'click still opens the on-demand calendar')
    assert.match(cell, /<el-tooltip :content="tip" placement="top" :trigger="\['hover', 'focus'\]"[^>]*virtual-triggering :virtual-ref="ringRef" \/>/, 'teleported EP tooltip on hover and keyboard focus')
    assert.match(cell, /<button\s+ref="ringRef"/)
    assert.doesNotMatch(cell, /ads-usage__tip/, 'no local tooltip clipped by the scrolling table')
    assert.doesNotMatch(src('views/advertising/ads.css'), /ads-usage__tip/)
  })
})

// ------------------------------------------------------------------------------------------------ F3 ads detail
describe('F3 campaign detail', () => {
  it('translates known placements and keeps unknown codes verbatim', () => {
    assert.equal(placementDisplayText('Top of Search on-Amazon'), t('ads.placement.top'))
    assert.equal(placementDisplayText('Product detail page'), t('ads.placement.detail'))
    assert.equal(placementDisplayText('SYN Unknown Placement'), 'SYN Unknown Placement')
    assert.equal(placementDisplayText(null), null)
  })
  it('never shows a technical expression label as the business match type', async () => {
    assert.equal(isTechnicalMatchLabel('Target expression(Raw record)'), true)
    assert.equal(isTechnicalMatchLabel('TARGETING_EXPRESSION'), true)
    assert.equal(isTechnicalMatchLabel('Exact match'), false)
    assert.equal(isTechnicalMatchLabel('投放表达式（原始记录）'), true)
    assert.equal(isTechnicalMatchLabel('Custom expression rule'), false, 'only the known source markers are hidden')
    assert.equal(isTechnicalMatchLabel('Expression of interest'), false)
    const html = await renderToString(createSSRApp(MatchChip, { kind: 'product', label: 'Target expression(Raw record)', raw: 'asin="SYN0000001"' }))
    assert.ok(html.includes('—'))
    assert.ok(!html.includes('>Target expression'))
    assert.ok(html.includes('title="Target expression(Raw record) · asin=&quot;SYN0000001&quot;"'), 'evidence kept in the tooltip')
  })
  it('orders back+name, context, dates, tabs, placements, then the module table; no technical id subtitle', () => {
    const view = src('views/advertising/CampaignDetailView.vue')
    assert.doesNotMatch(view, /:subtitle="`ID \$\{address\.campaignId\}/)
    assert.match(view, /<el-button type="primary" size="small" class="cd__back" @click="goBack">/)
    assert.doesNotMatch(view, /<template v-if="valid && identity" #tabs>/)
    const body = view.slice(view.indexOf('<div v-if="identity" class="cd">'))
    const tabs = body.indexOf('class="cd__tabs"')
    const placements = body.indexOf('<PlacementSection')
    const table = body.indexOf('<section v-table-viewport=')
    assert.ok(tabs > 0 && tabs < placements && placements < table)
    // The identity context (shop/site, state, budget, portfolio) is CampaignContextStatus in the PageFrame #context slot, rendered
    // once with the loaded detail and the applied end date; ContextBand carries only the date controls and usage tool.
    assert.equal((view.match(/<CampaignContextStatus\b/g) ?? []).length, 1)
    const contextSlot = view.slice(view.indexOf('<template #context>'), view.indexOf('</template>', view.indexOf('<template #context>')))
    assert.match(contextSlot, /^<template #context>\s*<CampaignContextStatus :detail="detail\.data\.value\?\.item \?\? null" :applied-end="applied\.endDate" \/>\s*$/)
    assert.equal((view.match(/<ContextBand\b/g) ?? []).length, 1)
    const band = src('views/advertising/detail/ContextBand.vue')
    assert.doesNotMatch(band, /t\('filter\.shop'\)|t\('filter\.site'\)|formatShopSite|t\('campaign\.portfolio'\)/, 'no second identity copy in the date band')
    assert.doesNotMatch(band, /<dt[^>]*>\{\{ t\('ads\.detail\.asOf'\) \}\}<\/dt>/)
    assert.match(band, /<form class="cb__dates"[^>]*@submit\.prevent="emit\('apply'\)">/)
    const status = src('views/advertising/detail/CampaignContextStatus.vue')
    assert.doesNotMatch(status, /t\('filter\.shop'\)/)
    assert.doesNotMatch(status, /<dt[^>]*>\{\{ t\('ads\.detail\.asOf'\) \}\}<\/dt>/, 'as-of stays a budget hint, not a context row')
    assert.match(status, /formatShopSite\(value\.shopName \?\? value\.shopId, value\.siteName \?\? value\.siteId\) \?\? value\.marketId/)
    assert.equal((status.match(/<dt>\{\{ t\('filter\.site'\) \}\}<\/dt><dd>\{\{ site \}\}<\/dd>/g) ?? []).length, 1, 'shop/site shown once')
    assert.equal((status.match(/t\('campaign\.portfolio'\)/g) ?? []).length, 1, 'portfolio stays in the detail context, once')
  })
})

// ------------------------------------------------------------------------------------------------ F4 global panel
describe('F4 global terms / targets', () => {
  it('tints and separates the current vs global (incl. current) groups, also in the sticky header rows', () => {
    const panel = src('views/advertising/detail/GlobalPanel.vue')
    assert.match(panel, /class="ads-grp-head ads-grp--cur ads-grp-start"/)
    assert.match(panel, /class="ads-grp-head ads-grp--glb ads-grp-start"/)
    assert.equal((panel.match(/'ads-grp-start': index === 0/g) ?? []).length, 4, 'boundary in both header rows and both body groups')
    assert.match(t('ads.global.globalGroup'), /含当前活动/)
    const css = src('views/advertising/ads.css')
    assert.match(css, /\.ads-table thead th\.ads-grp--cur \{[^}]*background: var\(--yfn-group-current-bg\)/)
    assert.match(css, /\.ads-table th\.ads-grp-start,\n\.ads-table td\.ads-grp-start \{[^}]*border-left: 2px solid/)
  })
  it('puts the keyword picker above the data with text-only entries and exact ids', () => {
    const panel = src('views/advertising/detail/GlobalPanel.vue')
    assert.match(panel, /\.gp--picker \{\s*grid-template-columns: minmax\(0, 1fr\);\s*\}/)
    const picker = src('views/advertising/detail/KeywordPicker.vue')
    assert.doesNotMatch(picker, /<MatchChip/)
    assert.match(picker, /<li v-for="row in data\?\.rows \?\? \[\]" :key="row\.rowId">/, 'one entry per row, never merged by text')
    assert.match(picker, />\{\{ row\.text \?\? '—' \}\}<\/button>/)
    assert.match(picker, /emit\('select', \{ adGroupId: row\.adGroupId, targetId: row\.targetId/)
  })
})

// ------------------------------------------------------------------------------------------------ F5 in-flight reuse
describe('F5 classified category loads', () => {
  function deferredFetcher() {
    const calls: Array<{ request: string; signal: AbortSignal; resolve: (value: string) => void; reject: (error: unknown) => void }> = []
    const fetcher = (request: string, signal: AbortSignal): Promise<string> =>
      new Promise<string>((resolve, reject) => {
        calls.push({ request, signal, resolve, reject })
        signal.addEventListener('abort', () => reject(new ApiError('aborted', 'aborted')), { once: true })
      })
    return { calls, fetcher }
  }
  const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

  it('reuses an identical in-flight request when another category is toggled, then reuses the result on reopen', async () => {
    const { calls, fetcher } = deferredFetcher()
    const loader = createCategoryLoader<'exact' | 'broad', string, string>(fetcher)
    loader.sync([{ category: 'exact', key: 'k1', request: 'exact-p1' }])
    loader.sync([{ category: 'exact', key: 'k1', request: 'exact-p1' }, { category: 'broad', key: 'k2', request: 'broad-p1' }])
    assert.equal(calls.length, 2, 'the pending exact request was not restarted')
    assert.equal(calls[0]!.signal.aborted, false)
    calls[0]!.resolve('rows-exact')
    await flush()
    assert.equal(loader.loadOf('exact', 'k1')?.data, 'rows-exact')
    loader.sync([{ category: 'broad', key: 'k2', request: 'broad-p1' }]) // exact collapsed
    loader.sync([{ category: 'broad', key: 'k2', request: 'broad-p1' }, { category: 'exact', key: 'k1', request: 'exact-p1' }]) // reopened
    assert.equal(calls.length, 2, 'collapse/reopen of the same scope reuses the successful data')
  })

  it('a changed key aborts only the superseded request; reset aborts and forgets everything', async () => {
    const { calls, fetcher } = deferredFetcher()
    const loader = createCategoryLoader<'exact' | 'broad', string, string>(fetcher)
    loader.sync([{ category: 'exact', key: 'p1', request: 'p1' }, { category: 'broad', key: 'b1', request: 'b1' }])
    loader.sync([{ category: 'exact', key: 'p2', request: 'p2' }, { category: 'broad', key: 'b1', request: 'b1' }])
    assert.equal(calls[0]!.signal.aborted, true, 'page change aborts the old exact request')
    assert.equal(calls[1]!.signal.aborted, false, 'broad is untouched')
    assert.equal(loader.pendingKey('exact'), 'p2')
    calls[0]!.resolve('late')
    await flush()
    assert.equal(loader.loadOf('exact', 'p1'), null, 'a late answer of an aborted request is ignored')
    loader.reset()
    assert.equal(calls[1]!.signal.aborted, true)
    assert.equal(calls[2]!.signal.aborted, true)
    assert.equal(loader.pendingKey('exact'), null)
  })

  it('stores an error for its key; only a new key (retry version / refresh) asks again', async () => {
    const { calls, fetcher } = deferredFetcher()
    const loader = createCategoryLoader<'exact', string, string>(fetcher)
    loader.sync([{ category: 'exact', key: 'k#0', request: 'r' }])
    calls[0]!.reject(new ApiError('http', 'boom', 500))
    await flush()
    assert.equal(loader.loadOf('exact', 'k#0')?.error?.status, 500)
    loader.sync([{ category: 'exact', key: 'k#0', request: 'r' }])
    assert.equal(calls.length, 1)
    loader.sync([{ category: 'exact', key: 'k#1', request: 'r' }])
    assert.equal(calls.length, 2)
  })

  it('the classified view uses the loader and compares a serialized scope for the sections request', () => {
    const view = src('views/advertising/campaigns/ClassifiedView.vue')
    assert.match(view, /createCategoryLoader</)
    assert.match(view, /\[\(\) => JSON\.stringify\(props\.scope\), \(\) => props\.revision\]/)
    const campaigns = src('views/advertising/CampaignsView.vue')
    // Flat ledger is fresh-only: only an identical IN-FLIGHT read is shared; completed flat data re-reads on return.
    assert.match(campaigns, /if \(key === flatKey && list\.phase\.value === 'loading'\) return/)
    assert.doesNotMatch(campaigns, /key === flatKey && \(?list\.phase\.value === 'success'/, 'completed flat data is never reused without a server read')
    const placements = src('views/advertising/detail/PlacementSection.vue')
    assert.match(placements, /if \(key === lastKey && \(request\.phase\.value === 'success' \|\| request\.phase\.value === 'loading'\)\) return/)
  })
})

// ------------------------------------------------------------------------------------------------ F1 inventory aging
describe('F1 inventory aging', () => {
  const metric = { value: '1', knownValue: '1', missingRows: 0 }
  const response = (overrides: Partial<AgingResponse> = {}): AgingResponse => ({
    queryEcho: { shop: 'all', region: 'all' }, currency: 'CNY', unit: 'yuan', asOf: null, completeness: 'complete', rowCount: 12,
    warnings: [], quality: { ageBalanceMismatchRows: 0, missingSkuRows: 0 },
    summary: { inventoryValue: metric, sellingValue: metric, transitValue: metric, sellingQuantity: metric, over90Quantity: metric, over180Quantity: metric, over90Ratio: null, over180Ratio: null, over90SkuCount: null, over180SkuCount: null },
    buckets: [], categories: [], ...overrides,
  })
  it('orange only with a quality warning / partial snapshot; every warning and the exact mismatch count are kept', () => {
    assert.equal(buildAgingInfo(response()).warn, false)
    const info = buildAgingInfo(response({ completeness: 'partial', warnings: ['ageBalanceMismatch', 'missingSku'], quality: { ageBalanceMismatchRows: 7, missingSkuRows: 2 } }))
    assert.equal(info.warn, true)
    assert.equal(info.warnings.length, 2)
    assert.ok(info.warnings[0]!.text.includes('7'))
    assert.deepEqual(info.quality.map((q) => q.value), ['7', '2'])
    assert.equal(info.notes.length, 5, 'all calculation notes stay reachable')
    assert.ok(info.completenessDetail)
  })
  it('KPI strip is above the three prominent donut charts and bucket ledger; no standing meta line or banners', () => {
    const view = src('views/inventoryAging/InventoryAgingView.vue')
    assert.doesNotMatch(view, /class="ag-meta"|class="ag-notices"/)
    assert.match(view, /<AgingInfoPopover :info="info" \/>/)
    assert.ok(view.indexOf('<AgingKpiStrip') < view.indexOf('class="ag-rings"'), 'KPI before three donut charts')
    assert.ok(view.indexOf('class="ag-rings"') < view.indexOf('<AgingBucketTable'), 'three donut charts before bucket ledger')
    assert.match(view, /AgingDonutCard[\s\S]*buildValueDonut[\s\S]*buildQuantityDonut[\s\S]*buildCategoryDonut|buildCategoryDonut[\s\S]*buildQuantityDonut[\s\S]*buildValueDonut[\s\S]*AgingDonutCard/, 'three donut charts restored')
    assert.doesNotMatch(view, /aging\.subtitle/, 'no permanent subtitle')
    assert.ok(view.indexOf('<template #actions>') >= 0 && view.indexOf('<template #actions>') < view.indexOf('<AgingFilterBar'), 'filter beside the title')
    assert.match(view, /kind="unavailable"/, 'unavailable state kept')
    assert.match(view, /kind="empty"/, 'empty state kept')
    const css = src('views/inventoryAging/aging.css')
    assert.match(css, /\.ag-analysis\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/)
    assert.match(css, /\.ag-kpi-group--money/, 'valuation is grouped separately')
    assert.match(css, /\.ag-kpi-tier--over90/)
    assert.match(css, /\.ag-kpi-tier--over180/)
    assert.match(css, /\.ag-rings\s*\{[^}]*display:\s*grid;/)
    assert.doesNotMatch(css, /grid-template-columns: 224px/)
    const pop = src('views/inventoryAging/AgingInfoPopover.vue')
    assert.match(pop, /@mouseenter="hovered = true"/)
    assert.match(pop, /@focusin="focused = true"/)
    assert.match(pop, /@click="toggle"/)
    assert.match(pop, /@keydown\.esc\.stop="close"/)
  })
})
