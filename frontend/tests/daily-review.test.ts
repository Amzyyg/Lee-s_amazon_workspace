// Daily Operating Review (每日经营复盘): adapter scope + baseline proof, exact drill identity, latest-response / cancellation /
// clearing of the workspace state, graph linkage + action de-duplication, null handling and navigation registration.
// Payloads are SYNTHETIC replies shaped like backend/Modules/DailyReviewContracts.cs. No network, no backend call, no
// business formula is tested here (the server owns every rule). Passing tests do NOT prove real API or data readiness.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { campaignQuery, drAdParams, drillQuery, parseDrResponse } from '../src/api/dailyReview'
import { NAVIGATION } from '../src/config/navigation'
import { t } from '../src/i18n'
import { enDailyReview } from '../src/i18n/en.dailyReview'
import { zhCNDailyReview } from '../src/i18n/zh-CN.dailyReview'
import { BD_METRIC_KEYS, BD_RATIO_KEYS } from '../src/types/businessDiagnostics'
import type { DrAdQuery, DrAsinQuery, DrNode, DrResponse, DrScopeQuery } from '../src/types/dailyReview'
import { collectActions, mergeBundles, relatedIds, type DrBundle } from '../src/views/dailyReview/drGraph'
import { buildForest, treeNeighbour } from '../src/views/dailyReview/drTree'
import { enumCellText, fmtUnit, isRemainderRow, isSharedAssociation } from '../src/views/dailyReview/drFormat'
import { jevClickShares, jevScopeOf, jevTerms } from '../src/views/dailyReview/drJev'
import { useDailyReviewDetail } from '../src/views/dailyReview/useDailyReviewDetail'

type Json = Record<string, unknown>
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const DAY = '2026-11-04'
const BUSINESS = '2026-11-05'
const SCOPE: DrScopeQuery = { sourceAccount: 'acct-a', marketId: 'm1', endDate: null, displayCurrency: 'original' }
const ASIN_SCOPE: DrAsinQuery = { ...SCOPE, endDate: DAY, asin: 'B0SYN1' }

const WINDOWS = {
  yesterday: { start: DAY, end: DAY, days: 1 },
  d7: { start: '2026-10-28', end: '2026-11-03', days: 7 },
  d14: { start: '2026-10-21', end: '2026-11-03', days: 14 },
  baselineIncludesAnalysisDay: false,
}

function shop(sourceAccount = 'acct-a', marketId = 'm1'): Json {
  return {
    sourceAccount, marketId, label: 'SYN shop', shopName: 'SYN shop', marketName: 'SYN:UK', siteCode: 'UK', countryName: null,
    region: 'UK', regionState: 'resolved', currency: null, currencyReason: null,
  }
}

function metrics(window: Json, values: Record<string, string | null> = {}): Json {
  const m: Json = {}
  for (const key of BD_METRIC_KEYS) m[key] = Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null
  const ratios: Json = {}
  for (const key of BD_RATIO_KEYS) ratios[key] = null
  return {
    window,
    metrics: { ...m, ratios, coverage: { state: 'complete', expectedDays: window.days, presentDays: window.days, missingDates: [], reasonCodes: [] }, provenance: 'SYN' },
  }
}

function summary(asin: string, units: Record<string, string | null> = {}): Json {
  return {
    asin, title: `SYN ${asin}`, imageUrl: null, currency: 'GBP',
    yesterday: metrics(WINDOWS.yesterday, units), d7: metrics(WINDOWS.d7), d14: metrics(WINDOWS.d14),
    dailyUnits7: null, realizedPrice: null, baselinePrice: null,
    salesState: 'unknown', profitState: 'unknown', cvrComparison: 'unknown', priceComparison: 'unknown',
    planning: {
      observedAdShare: null, observedOrganicOrders7: null, targetAdOrders: null, requiredClicks: null, requiredImpressions: null,
      clickGap: null, impressionGap: null, state: 'insufficient', definition: 'SYN definition', reasonCodes: [],
    },
  }
}

function echo(route: string, extra: Json = {}): Json {
  return {
    route, sourceAccount: 'acct-a', marketId: 'm1', shop: shop(), asin: null, endDate: DAY, businessDate: BUSINESS, displayCurrency: 'original',
    level: null, adType: null, campaignId: null, adGroupId: null, targetFamily: null, targetId: null, page: null, pageSize: null, ...extra,
  }
}

function reply(route: string, extra: Json = {}, echoExtra: Json = {}): Json {
  return {
    queryEcho: echo(route, echoExtra), windows: clone(WINDOWS), generatedAt: '2026-11-05T01:00:00Z',
    rows: [], totalRows: 0, truncated: false, summary: null, nodes: [], tables: [], stock: null, loss: null,
    conversion: { requested: 'original', applied: 'original', rateAsOf: null, rateSource: null, unavailableReason: null },
    warnings: [], ...extra,
  }
}

const screening = (): Json => reply('screening', { rows: [summary('B0SYN1', { units: '0', sales: null }), summary('B0SYN2')], totalRows: 2 })

function node(id: string, lane: string, state: string, parents: string[] = [], action: Json | null = null): Json {
  return { id, lane, title: `SYN ${id}`, state, detail: 'SYN', parents, operands: [{ key: 'k', label: 'SYN', value: null, unit: 'count' }], tableIds: [], action }
}

// ---------------------------------------------------------------- adapter

describe('daily review adapter: scope, baseline and nulls', () => {
  it('accepts a screening reply of exactly the requested shop and keeps decimals / nulls as sent', () => {
    const parsed = parseDrResponse(screening(), 'screening', SCOPE)
    assert.equal(parsed.rows.length, 2)
    assert.equal(parsed.rows[0]!.yesterday.metrics.units, '0', 'a real zero stays "0"')
    assert.equal(parsed.rows[0]!.yesterday.metrics.sales, null, 'unknown stays null')
    assert.equal(parsed.windows.baselineIncludesAnalysisDay, false)
    assert.equal(fmtUnit(null, 'money'), '—')
    assert.equal(fmtUnit('0', 'count'), '0')
    assert.equal(fmtUnit('未定义规则', 'text'), '未定义规则', 'server text is shown verbatim')
  })

  it('rejects a reply for another source account, market, route or currency', () => {
    const foreign = screening()
    ;(foreign.queryEcho as Json).sourceAccount = 'acct-b'
    ;(foreign.queryEcho as Json).shop = shop('acct-b')
    assert.throws(() => parseDrResponse(foreign, 'screening', SCOPE), /sourceAccount/)
    const market = screening()
    ;(market.queryEcho as Json).marketId = 'm2'
    ;(market.queryEcho as Json).shop = shop('acct-a', 'm2')
    assert.throws(() => parseDrResponse(market, 'screening', SCOPE), /marketId/)
    assert.throws(() => parseDrResponse(screening(), 'asin', ASIN_SCOPE), /route/)
    assert.throws(() => parseDrResponse(screening(), 'screening', { ...SCOPE, displayCurrency: 'CNY' }), /displayCurrency/)
  })

  it('proves the baseline excludes the analysis day (D7 = day-7..day-1, D14 = day-14..day-1)', () => {
    const included = screening()
    ;(included.windows as Json).d7 = { start: '2026-10-29', end: DAY, days: 7 }
    assert.throws(() => parseDrResponse(included, 'screening', SCOPE), /\$\.windows\.d7/)
    const flagged = screening()
    ;(flagged.windows as Json).baselineIncludesAnalysisDay = true
    assert.throws(() => parseDrResponse(flagged, 'screening', SCOPE), /baselineIncludesAnalysisDay/)
    const d14 = screening()
    ;(d14.windows as Json).d14 = { start: '2026-10-22', end: '2026-11-04', days: 14 }
    assert.throws(() => parseDrResponse(d14, 'screening', SCOPE), /\$\.windows\.d14/)
    // A row whose own D7 metrics use another window is rejected too (no silent mixing of baselines).
    const row = screening()
    const first = (row.rows as Json[])[0]!
    first.d7 = metrics({ start: '2026-10-29', end: DAY, days: 7 })
    assert.throws(() => parseDrResponse(row, 'screening', SCOPE), /d7\.window/)
  })

  it('keeps the truncated cohort explicit and consistent', () => {
    const truncated = screening()
    truncated.totalRows = 5000
    truncated.truncated = true
    const parsed = parseDrResponse(truncated, 'screening', SCOPE)
    assert.equal(parsed.totalRows, 5000)
    assert.equal(parsed.rows.length, 2)
    const lying = screening()
    lying.totalRows = 5000
    assert.throws(() => parseDrResponse(lying, 'screening', SCOPE), /truncated/)
    const duplicate = screening()
    ;(duplicate.rows as Json[])[1] = summary('B0SYN1')
    assert.throws(() => parseDrResponse(duplicate, 'screening', SCOPE), /unique ASIN/)
  })

  it('requires the asin reply to be the requested ASIN and the advertising echo to keep every parent id', () => {
    const asin = reply('asin', { summary: summary('B0SYN1') }, { asin: 'B0SYN1' })
    assert.equal(parseDrResponse(asin, 'asin', ASIN_SCOPE).summary?.asin, 'B0SYN1')
    const other = reply('asin', { summary: summary('B0OTHER') }, { asin: 'B0OTHER' })
    assert.throws(() => parseDrResponse(other, 'asin', ASIN_SCOPE), /asin/)
    const target: DrAdQuery = { ...ASIN_SCOPE, level: 'target', adType: 'SP', campaignId: 'c-1', adGroupId: null, targetFamily: null, targetId: null }
    const ok = reply('advertising', {}, { asin: 'B0SYN1', level: 'target', adType: 'SP', campaignId: 'c-1' })
    assert.equal(parseDrResponse(ok, 'advertising', target).queryEcho.campaignId, 'c-1')
    const otherCampaign = reply('advertising', {}, { asin: 'B0SYN1', level: 'target', adType: 'SP', campaignId: 'c-2' })
    assert.throws(() => parseDrResponse(otherCampaign, 'advertising', target), /campaignId/)
    const term: DrAdQuery = { ...target, level: 'searchTerm', adGroupId: 'g-1', targetFamily: 'keyword', targetId: 't-1' }
    const otherTarget = reply('advertising', {}, { asin: 'B0SYN1', level: 'searchTerm', adType: 'SP', campaignId: 'c-1', adGroupId: 'g-1', targetFamily: 'keyword', targetId: 't-9' })
    assert.throws(() => parseDrResponse(otherTarget, 'advertising', term), /targetId/)
  })

  it('rejects unknown node states and lanes (no invented evaluation)', () => {
    const bad = reply('asin', { summary: summary('B0SYN1'), nodes: [node('S0', 'sales', 'maybe')] }, { asin: 'B0SYN1' })
    assert.throws(() => parseDrResponse(bad, 'asin', ASIN_SCOPE), /state/)
    const lane = reply('asin', { summary: summary('B0SYN1'), nodes: [node('S0', 'inventory', 'clear')] }, { asin: 'B0SYN1' })
    assert.throws(() => parseDrResponse(lane, 'asin', ASIN_SCOPE), /lane/)
  })
})

// ---------------------------------------------------------------- drill identity

describe('daily review drill identity', () => {
  it('builds the next level from the returned drill with this module\'s exact source account', () => {
    const query = drillQuery(ASIN_SCOPE, { level: 'target', adType: 'SP', campaignId: ' c-1 ', adGroupId: 'g-x', targetFamily: 'keyword', targetId: 't-x' })
    assert.ok(query)
    assert.equal(query.sourceAccount, 'acct-a')
    assert.equal(query.marketId, 'm1')
    assert.equal(query.endDate, DAY)
    assert.equal(query.campaignId, 'c-1')
    assert.equal(query.adGroupId, null, 'a target-level request carries no deeper id')
    const params = drAdParams(query)
    assert.equal(params.adGroupId, null)
    assert.equal(params.sourceAccount, 'acct-a')
    const term = drillQuery(ASIN_SCOPE, { level: 'searchTerm', adType: 'SP', campaignId: 'c-1', adGroupId: 'g-1', targetFamily: 'keyword', targetId: 't-1' })
    assert.deepEqual([term?.adGroupId, term?.targetFamily, term?.targetId], ['g-1', 'keyword', 't-1'])
    assert.equal(campaignQuery(ASIN_SCOPE).campaignId, null)
  })

  it('offers no drill when a stable id is missing or the level is unknown', () => {
    assert.equal(drillQuery(ASIN_SCOPE, null), null)
    assert.equal(drillQuery(ASIN_SCOPE, { level: 'searchTerm', adType: 'SP', campaignId: 'c-1', adGroupId: 'g-1', targetFamily: 'keyword', targetId: null }), null)
    assert.equal(drillQuery(ASIN_SCOPE, { level: 'searchTerm', adType: 'SP', campaignId: 'c-1', adGroupId: '', targetFamily: 'keyword', targetId: 't-1' }), null)
    assert.equal(drillQuery(ASIN_SCOPE, { level: 'target', adType: '', campaignId: 'c-1', adGroupId: null, targetFamily: null, targetId: null }), null)
    assert.equal(drillQuery(ASIN_SCOPE, { level: 'campaign', adType: 'SP', campaignId: 'c-1', adGroupId: null, targetFamily: null, targetId: null }), null)
  })
})

// ---------------------------------------------------------------- graph

function bundle(key: string, level: DrBundle['level'], nodes: Json[]): DrBundle {
  const echoExtra: Json = level === 'asin' ? { asin: 'B0SYN1' } : { asin: 'B0SYN1', level: level === 'campaign' ? 'campaign' : level, adType: level === 'campaign' ? null : 'SP', campaignId: level === 'campaign' ? null : 'c-1' }
  const route = level === 'asin' ? 'asin' : 'advertising'
  const raw = reply(route, { summary: level === 'asin' ? summary('B0SYN1') : null, nodes }, echoExtra)
  return { key, level, response: parseDrResponse(raw, route) }
}

describe('daily review graph linkage and action de-duplication', () => {
  const asin = bundle('asin', 'asin', [
    node('S0', 'sales', 'triggered'),
    node('P0', 'profit', 'clear', [], { key: 'act:budget:c-1', label: 'Increase budget' }),
    node('A0', 'advertising', 'clear'),
    node('G1', 'advertising', 'notLoaded', ['S0', 'P0']),
    node('C0', 'advertising', 'notLoaded', ['A0']),
  ])
  const campaign = bundle('campaign', 'campaign', [
    node('G1', 'advertising', 'triggered', ['S0', 'P0'], { key: 'act:budget:c-1', label: 'Increase budget' }),
    node('G2:SP:c-1', 'advertising', 'candidate', ['G1'], { key: 'act:budget:c-1', label: 'Increase budget' }),
  ])
  const target = bundle('target', 'target', [node('C0', 'advertising', 'notLoaded', ['A0']), node('C1:t-1', 'advertising', 'insufficient', ['C0', 'G2:SP:c-1'])])

  it('merges deeper replies without erasing other branches; a placeholder never replaces evaluated evidence', () => {
    const graph = mergeBundles([asin, campaign, target])
    assert.equal(graph.byId.get('G1')?.node.state, 'triggered', 'evaluated G1 replaced the pending placeholder')
    assert.equal(graph.byId.get('G1')?.bundleKey, 'campaign')
    assert.equal(graph.byId.get('S0')?.node.state, 'triggered', 'the sales branch is kept')
    assert.equal(graph.byId.get('C0')?.bundleKey, 'target', 'same-id placeholder of a deeper level keeps the node')
    assert.deepEqual(graph.byId.get('S0')?.children, ['G1'])
    assert.equal(graph.byId.get('C1:t-1')?.depth, 3)
    assert.deepEqual(graph.lanes.advertising.map((entry) => entry.node.id), ['A0', 'G1', 'C0', 'G2:SP:c-1', 'C1:t-1'])
    // evaluated node is never downgraded back to notLoaded by a later placeholder
    const regress = mergeBundles([campaign, bundle('asin', 'asin', [node('G1', 'advertising', 'notLoaded')])])
    assert.equal(regress.byId.get('G1')?.node.state, 'triggered')
  })

  it('de-duplicates actions by key and keeps every recommending node', () => {
    const graph = mergeBundles([asin, campaign, target])
    assert.equal(graph.actions.length, 1)
    assert.equal(graph.actions[0]!.key, 'act:budget:c-1')
    assert.deepEqual(graph.actions[0]!.origins, ['P0', 'G1', 'G2:SP:c-1'])
    const nodes = [{ ...asin.response.nodes[1]! }, { ...asin.response.nodes[1]! }] as DrNode[]
    assert.equal(collectActions(nodes)[0]!.origins.length, 1, 'the same node is listed once')
  })

  it('highlights ancestors and descendants of the focused node and tolerates missing parents', () => {
    const graph = mergeBundles([asin, campaign])
    const related = relatedIds(graph, 'G1')
    assert.ok(related.has('S0') && related.has('P0') && related.has('G2:SP:c-1'))
    assert.ok(!related.has('A0'))
    const orphan = mergeBundles([bundle('target', 'target', [node('C1:t-1', 'advertising', 'clear', ['C0'])])])
    assert.deepEqual(orphan.byId.get('C1:t-1')?.missingParents, ['C0'])
    assert.equal(orphan.byId.get('C1:t-1')?.depth, 0)
  })
})

describe('daily review path tree layout', () => {
  const graph = mergeBundles([
    bundle('asin', 'asin', [
      node('S0', 'sales', 'triggered'),
      node('S-low', 'sales', 'triggered', ['S0']),
      node('S-normal', 'sales', 'clear', ['S0']),
      node('G2', 'advertising', 'notLoaded', ['S0']),
      node('C1', 'advertising', 'notLoaded'),
      node('C3', 'advertising', 'notLoaded'),
      node('C1:x', 'advertising', 'insufficient', ['C1']),
      node('C3:x', 'advertising', 'clear', ['C3', 'C1:x']),
      node('X', 'profit', 'clear', ['Y']),
      node('Y', 'profit', 'clear', ['X']),
    ]),
  ])
  const forest = buildForest(graph)

  it('shows every node exactly once and groups each parent\'s branches under it', () => {
    assert.deepEqual([...forest.order].sort(), graph.nodes.map((entry) => entry.node.id).sort())
    assert.deepEqual(forest.byId.get('S0')!.children.map((child) => child.entry.node.id), ['S-low', 'S-normal'], 'both explicit sales branches sit under S0')
  })

  it('keeps other-lane and second parents as disclosed links instead of duplicating or crossing the tree', () => {
    assert.equal(forest.parentOf.get('G2'), null, 'a cross-lane parent never becomes the layout parent')
    assert.deepEqual(forest.byId.get('G2')!.extraParents, ['S0'])
    assert.equal(forest.parentOf.get('C3:x'), 'C1:x', 'the deeper same-lane parent groups the identity subtree')
    assert.deepEqual(forest.byId.get('C3:x')!.extraParents, ['C3'])
  })

  it('survives a parent cycle and navigates parent / first branch / next node', () => {
    assert.equal(forest.byId.size, graph.nodes.length)
    assert.ok(forest.parentOf.get('X') === null || forest.parentOf.get('Y') === null, 'one link of the cycle is demoted')
    assert.equal(treeNeighbour(forest, 'S0', 'right'), 'S-low')
    assert.equal(treeNeighbour(forest, 'S-low', 'left'), 'S0')
    assert.equal(treeNeighbour(forest, 'S-low', 'down'), 'S-normal')
  })
})

// ---------------------------------------------------------------- latest response / cancellation / clearing

interface Pending { params: unknown; resolve: (value: DrResponse) => void }

function deferredFetcher(): { calls: Pending[]; fetch: (params: unknown, signal: AbortSignal) => Promise<DrResponse> } {
  const calls: Pending[] = []
  return {
    calls,
    fetch: (params) => new Promise<DrResponse>((resolve) => {
      calls.push({ params, resolve })
    }),
  }
}

const asinReply = (asin: string): DrResponse => parseDrResponse(reply('asin', { summary: summary(asin), nodes: [node(`S0-${asin}`, 'sales', 'clear')] }, { asin }), 'asin')
const targetReply = (campaignId: string): DrResponse =>
  parseDrResponse(reply('advertising', { nodes: [node(`C1:${campaignId}`, 'advertising', 'clear')] }, { asin: 'B0SYN1', level: 'target', adType: 'SP', campaignId }), 'advertising')
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('daily review workspace state', () => {
  it('keeps only the latest scope reply and clears everything on a scope change', async () => {
    const asinFetch = deferredFetcher()
    const adFetch = deferredFetcher()
    const detail = useDailyReviewDetail({ asin: asinFetch.fetch as never, advertising: adFetch.fetch as never })
    void detail.open({ ...ASIN_SCOPE, asin: 'B0SYN1' })
    void detail.open({ ...ASIN_SCOPE, asin: 'B0SYN2' })
    assert.equal(asinFetch.calls.length, 2)
    asinFetch.calls[0]!.resolve(asinReply('B0SYN1'))
    await flush()
    assert.equal(detail.bundles.value.length, 0, 'a superseded reply is never shown')
    asinFetch.calls[1]!.resolve(asinReply('B0SYN2'))
    await flush()
    assert.deepEqual(detail.graph.value.nodes.map((entry) => entry.node.id), ['S0-B0SYN2'])
    detail.close()
    assert.equal(detail.bundles.value.length, 0)
    assert.equal(detail.scope.value, null)
  })

  it('drops a late target reply of a previously chosen campaign and nothing is requested without a stable drill', async () => {
    const asinFetch = deferredFetcher()
    const adFetch = deferredFetcher()
    const detail = useDailyReviewDetail({ asin: asinFetch.fetch as never, advertising: adFetch.fetch as never })
    void detail.open(ASIN_SCOPE)
    asinFetch.calls[0]!.resolve(asinReply('B0SYN1'))
    await flush()
    assert.equal(adFetch.calls.length, 0, 'opening the workspace requests no advertising level')
    assert.equal(await detail.loadTargets({ level: 'target', adType: 'SP', campaignId: '', adGroupId: null, targetFamily: null, targetId: null }), false)
    assert.equal(adFetch.calls.length, 0)
    void detail.loadTargets({ level: 'target', adType: 'SP', campaignId: 'c-1', adGroupId: null, targetFamily: null, targetId: null })
    void detail.loadTargets({ level: 'target', adType: 'SP', campaignId: 'c-2', adGroupId: null, targetFamily: null, targetId: null })
    assert.equal((adFetch.calls[0]!.params as DrAdQuery).sourceAccount, 'acct-a')
    adFetch.calls[1]!.resolve(targetReply('c-2'))
    await flush()
    adFetch.calls[0]!.resolve(targetReply('c-1'))
    await flush()
    const ids = detail.graph.value.nodes.map((entry) => entry.node.id)
    assert.ok(ids.includes('C1:c-2'))
    assert.ok(!ids.includes('C1:c-1'), 'the superseded campaign reply is ignored')
    assert.equal(detail.targetQuery.value?.campaignId, 'c-2')
    // A scope change clears the advertising branch too; a reply that lands afterwards is dropped.
    void detail.loadTargets({ level: 'target', adType: 'SP', campaignId: 'c-3', adGroupId: null, targetFamily: null, targetId: null })
    void detail.open({ ...ASIN_SCOPE, displayCurrency: 'CNY' })
    adFetch.calls[2]!.resolve(targetReply('c-3'))
    await flush()
    assert.equal(detail.bundles.value.length, 0)
    assert.equal(detail.targetQuery.value, null)
  })
})

// ---------------------------------------------------------------- one-click chain: campaign → selected campaign's targets → selected target's terms

const drill = (level: string, campaignId: string, targetId: string | null = null): Json => ({
  level, adType: 'SP', campaignId, adGroupId: targetId === null ? null : 'g-1', targetFamily: targetId === null ? null : 'keyword', targetId,
})
const tableRow = (key: string, label: string, rowDrill: Json | null): Json => ({ key, label, values: {}, state: '', note: null, identity: null, drill: rowDrill })
const adTable = (id: string, rows: Json[]): Json => ({ id, title: id, grain: 'SYN', columns: [], rows, note: '' })

function chainFetchers(calls: DrAdQuery[]): { asin: never; advertising: never } {
  const campaigns = parseDrResponse(
    reply('advertising', { tables: [adTable('budget', [tableRow('b1', 'Camp 1', drill('target', 'c-1')), tableRow('b2', 'Camp 2', drill('target', 'c-2'))])] }, { asin: 'B0SYN1', level: 'campaign' }),
    'advertising',
  )
  const targets = (campaignId: string): DrResponse =>
    parseDrResponse(
      reply('advertising', {
        nodes: [node(`C1:${campaignId}`, 'advertising', 'clear')],
        tables: [adTable('targets', [
          tableRow('campaign-remainder', 'Unallocated', null),
          tableRow(`${campaignId}|t-a`, 'Target A', drill('searchTerm', campaignId, `${campaignId}-t-a`)),
          tableRow(`${campaignId}|t-b`, 'Target B', drill('searchTerm', campaignId, `${campaignId}-t-b`)),
        ])],
      }, { asin: 'B0SYN1', level: 'target', adType: 'SP', campaignId }),
      'advertising',
    )
  const terms = (query: DrAdQuery): DrResponse =>
    parseDrResponse(
      reply('advertising', { nodes: [node(`C4:${query.targetId}`, 'advertising', 'clear')] }, { asin: 'B0SYN1', level: 'searchTerm', adType: 'SP', campaignId: query.campaignId, adGroupId: query.adGroupId, targetFamily: query.targetFamily, targetId: query.targetId }),
      'advertising',
    )
  return {
    asin: (async () => asinReply('B0SYN1')) as never,
    advertising: (async (query: DrAdQuery) => {
      calls.push(query)
      return query.level === 'campaign' ? campaigns : query.level === 'target' ? targets(query.campaignId!) : terms(query)
    }) as never,
  }
}
const callLog = (calls: DrAdQuery[]): string[] => calls.map((query) => `${query.level}:${query.campaignId ?? ''}:${query.targetId ?? ''}`)

describe('daily review advertising chain loads from one click along the selection only', () => {
  it('loads campaigns → first valid campaign\'s targets → first valid target\'s terms, never fans out, and does not repeat on a second click', async () => {
    const calls: DrAdQuery[] = []
    const detail = useDailyReviewDetail(chainFetchers(calls))
    await detail.open(ASIN_SCOPE)
    await detail.loadChain()
    assert.deepEqual(callLog(calls), ['campaign::', 'target:c-1:', 'searchTerm:c-1:c-1-t-a'], 'the unallocated remainder (no drill) is skipped; c-2 and Target B are not requested')
    assert.equal(detail.targetQuery.value?.campaignId, 'c-1', 'the first valid campaign is the visible selection')
    assert.equal(detail.termQuery.value?.targetId, 'c-1-t-a')
    await detail.loadChain()
    assert.equal(calls.length, 3, 'an already loaded selection is not requested again')
  })

  it('clears the old downstream scope at once when another campaign is chosen and loads its first target\'s terms', async () => {
    const calls: DrAdQuery[] = []
    const detail = useDailyReviewDetail(chainFetchers(calls))
    await detail.open(ASIN_SCOPE)
    await detail.loadChain()
    const second = detail.selectCampaign(drill('target', 'c-2') as never)
    assert.equal(detail.termQuery.value, null, 'the old target selection is cleared before any reply')
    assert.ok(!detail.graph.value.byId.has('C1:c-1') && !detail.graph.value.byId.has('C4:c-1-t-a'), 'old campaign nodes leave the graph immediately')
    await second
    assert.deepEqual(callLog(calls).slice(3), ['target:c-2:', 'searchTerm:c-2:c-2-t-a'])
    assert.ok(detail.graph.value.byId.has('C1:c-2') && detail.graph.value.byId.has('C4:c-2-t-a'))
  })

  it('loads exactly the chosen target\'s terms when another target is chosen', async () => {
    const calls: DrAdQuery[] = []
    const detail = useDailyReviewDetail(chainFetchers(calls))
    await detail.open(ASIN_SCOPE)
    await detail.loadChain()
    await detail.loadTerms(drill('searchTerm', 'c-1', 'c-1-t-b') as never)
    assert.equal(callLog(calls).at(-1), 'searchTerm:c-1:c-1-t-b')
    assert.equal(detail.termQuery.value?.targetId, 'c-1-t-b')
    assert.ok(detail.graph.value.byId.has('C4:c-1-t-b') && !detail.graph.value.byId.has('C4:c-1-t-a'), 'the previous target\'s term nodes are gone')
  })
})

describe('daily review enum cells are shown in Chinese', () => {
  it('translates coverage / association / applicability / match columns only', () => {
    assert.equal(enumCellText('coverage7', 'partial'), '数据不完整')
    assert.equal(enumCellText('coverage', 'complete'), '数据完整')
    assert.equal(enumCellText('association', 'single'), '活动汇总')
    assert.equal(enumCellText('association', 'mixed'), '与其他 ASIN 共用')
    assert.equal(enumCellText('searchApplicability', 'notApplicable'), '不适用')
    assert.equal(enumCellText('match', 'broad'), '广泛')
    assert.equal(enumCellText('term', 'partial'), 'partial', 'free text columns are never translated')
    assert.equal(enumCellText('coverage', 'someFutureCode'), 'someFutureCode', 'an unknown code stays as sent')
  })
})

// ---------------------------------------------------------------- campaign-wide JEV + campaign remainder (level=target)

const AD_COLS = [{ key: 'impressions', label: '昨日曝光', unit: 'count' }, { key: 'clicks', label: '昨日点击', unit: 'count' }, { key: 'orders', label: '昨日广告单', unit: 'count' }]
const termRow = (term: string, clicks: string | null): Json => ({
  key: `SP|c-1|${term}`, label: term, values: { impressions: null, clicks, orders: null }, state: clicks === null ? 'insufficient' : 'clear',
  note: '同一活动的全部当前ASIN关联广告组/投放合并；不是单个投放词子集。',
  identity: { adType: 'SP', campaignId: 'c-1', adGroupId: null, targetFamily: null, targetId: null, searchTerm: term, matchType: null, currency: 'GBP', association: term === 'shared term' ? 'mixed' : 'single' },
})
function targetLevelReply(): DrResponse {
  const raw = reply('advertising', {
    nodes: [node('C4campaign', 'advertising', 'clear', ['C0'])],
    tables: [
      {
        id: 'targets', title: '同活动广告组与投放词', grain: 'SYN', columns: AD_COLS, note: 'SYN',
        rows: [
          { key: 'SP|c-1|g-1|keyword|t-1', label: 't-1', values: { impressions: '10', clicks: '5', orders: '0' }, state: 'clear', note: null,
            identity: { adType: 'SP', campaignId: 'c-1', adGroupId: 'g-1', targetFamily: 'keyword', targetId: 't-1', searchTerm: null, matchType: 'broad', currency: 'GBP', association: 'exclusive' },
            drill: { level: 'searchTerm', adType: 'SP', campaignId: 'c-1', adGroupId: 'g-1', targetFamily: 'keyword', targetId: 't-1' } },
          { key: 'campaign-remainder', label: '活动花费与已关联投放明细差额', values: { spend: '3.00' }, state: 'candidate', note: '差额可能来自非当前ASIN广告组…', identity: null, drill: null },
        ],
      },
      {
        id: 'campaign-search-terms', title: '本活动整体搜索词与JEV词义', grain: 'SYN', columns: AD_COLS, note: 'SYN',
        rows: [termRow('red mug', '30'), termRow('blue mug', '10'), termRow('no evidence', null), termRow('shared term', '0')],
      },
    ],
  }, { asin: 'B0SYN1', level: 'target', adType: 'SP', campaignId: 'c-1' })
  return parseDrResponse(raw, 'advertising', { ...ASIN_SCOPE, level: 'target', adType: 'SP', campaignId: 'c-1', adGroupId: null, targetFamily: null, targetId: null })
}

describe('daily review campaign-wide JEV and campaign remainder', () => {
  const targetQuery: DrAdQuery = { ...ASIN_SCOPE, level: 'target', adType: 'SP', campaignId: 'c-1', adGroupId: null, targetFamily: null, targetId: null }

  it('scopes the campaign panel to campaign + ASIN only, and the target panel to the exact target', () => {
    const campaign = jevScopeOf('campaign', targetQuery, DAY, 'B0SYN1')
    assert.ok(campaign)
    assert.deepEqual([campaign.adGroupId, campaign.targetFamily, campaign.targetId], [null, null, null])
    assert.deepEqual(campaign.address, { marketId: 'm1', campaignId: 'c-1', startDate: DAY, endDate: DAY, displayCurrency: 'original' })
    assert.equal(campaign.asin, 'B0SYN1')
    const termQuery: DrAdQuery = { ...targetQuery, level: 'searchTerm', adGroupId: 'g-1', targetFamily: 'keyword', targetId: 't-1' }
    const target = jevScopeOf('target', termQuery, DAY, 'B0SYN1')
    assert.deepEqual([target?.adGroupId, target?.targetFamily, target?.targetId], ['g-1', 'keyword', 't-1'])
    assert.equal(jevScopeOf('target', { ...termQuery, targetFamily: 'SYN-family' }, DAY, 'B0SYN1'), null, 'an unknown family is never widened to the campaign')
  })

  it('uses ALL known clicks of the whole campaign table as denominator, keeps unjudged clicks explicit and missing clicks out', () => {
    const table = targetLevelReply().tables.find((entry) => entry.id === 'campaign-search-terms')!
    assert.deepEqual(jevTerms(table), ['red mug', 'blue mug', 'no evidence', 'shared term'])
    const labels: Record<string, 'irrelevant' | 'relevant'> = { 'red mug': 'irrelevant', 'shared term': 'relevant', 'no evidence': 'irrelevant' }
    const shares = jevClickShares(table, (term) => labels[term] ?? null)
    assert.ok(shares)
    assert.equal(shares.knownClicks, 40, '30 + 10 + 0; the null row is not 0 and not in the denominator')
    assert.equal(shares.unknownRows, 1)
    assert.equal(shares.rows, 4)
    assert.equal(shares.irrelevant, 0.75, 'irrelevant / all known clicks (not / judged clicks = 1.0)')
    assert.equal(shares.unjudged, 0.25)
    assert.equal(shares.relevant, 0)
    assert.equal(shares.uncertain, 0)
    const none = jevClickShares({ ...table, rows: [termRow('x', null) as never] }, () => null)
    assert.equal(none?.knownClicks, 0)
    assert.equal(none?.irrelevant, null, 'no known click: no share is invented')
    assert.equal(jevClickShares({ ...table, columns: table.columns.filter((column) => column.key !== 'clicks') }, () => null), null)
    assert.equal(isSharedAssociation('single'), false)
    assert.equal(isSharedAssociation('mixed'), true)
  })

  it('keeps the campaign-remainder row as its own non-drillable unallocated row', () => {
    const targets = targetLevelReply().tables.find((entry) => entry.id === 'targets')!
    const remainder = targets.rows.find((row) => row.key === 'campaign-remainder')!
    assert.ok(remainder, 'the remainder row is not dropped by the parser')
    assert.equal(remainder.state, 'candidate')
    assert.equal(remainder.values.spend, '3.00')
    assert.ok(isRemainderRow(remainder))
    assert.equal(drillQuery(ASIN_SCOPE, remainder.drill), null, 'never a drill')
    const real = targets.rows.find((row) => row.key !== 'campaign-remainder')!
    assert.equal(isRemainderRow(real), false)
    assert.equal(drillQuery(ASIN_SCOPE, real.drill)?.targetId, 't-1')
  })
})

// ---------------------------------------------------------------- navigation + localization

describe('daily review navigation and localization', () => {
  it('sits in the original Operations hub order and retains its own route before the generic project route', () => {
    const operations = NAVIGATION.find((group) => group.labelKey === 'nav.group.operations')!
    const routes = operations.entries.flatMap((entry) => ('items' in entry ? entry.items : [entry])).map((item) => item.routeName)
    // Exact current order: sales and sales-order-time sit in the sales subgroup before adv-campaigns; the browser-collected
    // Amazon monitor (its own /operations/amazon-monitor route) sits between the promotion calendar and after-sales.
    assert.deepEqual(routes, ['operations', 'sales', 'sales-order-time', 'adv-campaigns', 'domestic-inventory', 'fba-inventory', 'inventory-aging', 'fba-transit', 'daily-review', 'business-diagnostics', 'business-analysis', 'business-agent', 'category-research', 'product-research', 'voc-analysis', 'overview-anomalies', 'promotion-calendar', 'amazon-monitor', 'product-reviews'])
    const salesGroup = operations.entries.find((entry) => 'items' in entry && entry.labelKey === 'nav.salesGroup')
    assert.ok(salesGroup && 'items' in salesGroup, 'sales subgroup exists under operations')
    assert.deepEqual(salesGroup.items.map((item) => item.routeName), ['sales', 'sales-order-time'])
    assert.equal(t('nav.dailyReview'), '每日经营复盘')
    const router = readFileSync(new URL('../src/router/index.ts', import.meta.url), 'utf8')
    const own = router.indexOf("path: '/operations/daily-review'")
    assert.ok(own > 0 && router.includes("name: 'daily-review'"))
    assert.ok(own < router.indexOf("path: '/operations/:projectId?"), 'the route precedes the generic operations route')
  })

  it('mirrors every English key in zh-CN', () => {
    assert.deepEqual(Object.keys(zhCNDailyReview).sort(), Object.keys(enDailyReview).sort())
  })
})
