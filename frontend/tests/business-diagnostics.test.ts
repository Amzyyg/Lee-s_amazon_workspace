// Business diagnostics (经营诊断) adapter + presentation helpers + navigation wiring.
// Payloads are REPRESENTATIVE SYNTHETIC replies shaped exactly like docs/business-diagnostics.md (values mirror the
// backend's serialized synthetic DTO samples: string decimals, number ratios, explicit nulls, shop.currency null).
// No network, no backend call. Passing tests do NOT prove real API or data readiness.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import {
  adQueryParams,
  campaignLevelQuery,
  campaignRootQuery,
  childDrillQuery,
  diagnosticsErrorKind,
  familyTargetId,
  parseChange,
  parseDiagnosticsAdvertising,
  parseDiagnosticsAsin,
  parseDiagnosticsDashboard,
  parseDiagnosticsOptions,
} from '../src/api/businessDiagnostics'
import { ApiError } from '../src/api/http'
import { ValidationError } from '../src/api/validate'
import { setThemeMode } from '../src/composables/useTheme'
import { NAVIGATION } from '../src/config/navigation'
import { t } from '../src/i18n'
import { enDiagnostics } from '../src/i18n/en.diagnostics'
import { zhCNDiagnostics } from '../src/i18n/zh-CN.diagnostics'
import type { DiagnosticsAdQuery, DiagnosticsAsinQuery, DiagnosticsScopeQuery } from '../src/types/businessDiagnostics'
import { token, trendOption } from '../src/views/diagnostics/diagnosticsCharts'
import {
  campaignAdSpendChange,
  coverageNote,
  defaultShop,
  fmt,
  matchTypeText,
  trendValues,
  unavailableDetailKey,
  windowDates,
} from '../src/views/diagnostics/diagnosticsFormat'

// ---------------------------------------------------------------- synthetic builders (contract shapes)

type Json = Record<string, unknown>
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const END = '2026-03-10'
const BUSINESS = '2026-03-11'
const SCOPE: DiagnosticsScopeQuery = { sourceAccount: 'acct-a', marketId: 'm1', endDate: null, displayCurrency: 'CNY' }
const ASIN_SCOPE: DiagnosticsAsinQuery = { ...SCOPE, asin: 'B0A' }

function shop(marketId: string, siteCode: string | null, sourceAccount = 'acct-a'): Json {
  return {
    sourceAccount, marketId, label: `Synthetic ${marketId}`, shopName: `Synthetic ${marketId}`, marketName: `Synthetic:${siteCode ?? '-'}`,
    siteCode, countryName: null, region: siteCode === 'UK' ? 'UK' : 'EU', regionState: 'resolved',
    currency: null,
    currencyReason: 'No market currency is proven: mart.shops carries no currency code and the FBA warehouse region is an inventory grouping, not the marketplace\'s native currency. Amounts are converted from each published row\'s own currency.',
  }
}

const SHOP = shop('m1', 'UK')

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
const win = (start: string, end: string): Json => ({ start, end, days: Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1 })
const back = (days: number): Json => win(addDays(END, -(days - 1)), END)

function coverage(state = 'complete', expectedDays = 1, missingDates: string[] = [], reasonCodes: string[] = []): Json {
  return { state, expectedDays, presentDays: expectedDays - missingDates.length, missingDates, reasonCodes }
}

const METRIC_KEYS = ['units', 'orders', 'sales', 'actualSales', 'netProfit', 'adSpend', 'adSales', 'clicks', 'impressions', 'adOrders', 'refunds', 'refundAmount', 'returns']
const RATIO_KEYS = ['netMargin', 'acos', 'adCostOfSales', 'ctr', 'cvr', 'cpc', 'cpa', 'realizedSalesPerUnit', 'netProfitPerUnit', 'adSpendPerUnit', 'refundRate', 'returnRate']

function metrics(values: Record<string, string | null>, cov: Json = coverage(), ratios: Record<string, number | null> = {}): Json {
  const out: Json = {}
  for (const key of METRIC_KEYS) out[key] = values[key] ?? null
  const r: Json = {}
  for (const key of RATIO_KEYS) r[key] = ratios[key] ?? null
  return { ...out, ratios: r, coverage: cov, provenance: 'mart.reporting_sales_daily (072 salesAnalysis dimension=asin)' }
}
const wm = (window: Json, m: Json): Json => ({ window, metrics: m })

function change(current: string | null, previous: string | null): Json {
  const prev = previous === null ? null : Number(previous)
  const baselineState = prev === null ? 'missing' : prev === 0 ? 'zero' : prev < 0 ? 'negative' : 'positive'
  const delta = current !== null && previous !== null ? String(Number(current) - Number(previous)) : null
  return {
    current, previous, delta,
    relativeChange: baselineState === 'positive' && delta !== null ? Number(delta) / (prev as number) : null,
    baselineState, deltaState: delta === null ? 'missing' : 'present',
  }
}

function windows(): Json {
  return {
    yesterday: back(1), previousDay: win(addDays(END, -1), addDays(END, -1)), previousWeekSameDay: win(addDays(END, -7), addDays(END, -7)),
    d7: back(7), d14: back(14), d30: back(30), recent7: back(7), previous7: win(addDays(END, -13), addDays(END, -7)),
    earlier16: win(addDays(END, -29), addDays(END, -14)), trend30: back(30),
    adAttributionNote: 'Latest-7-day advertising conclusions are provisional.',
  }
}

const conversion = (): Json => ({ requested: 'CNY', applied: 'CNY', rateAsOf: '2026-03', rateSource: '012', unavailableReason: null, rates: [{ currency: 'GBP', month: '2026-03', rate: '9', field: 'custom' }] })
const ai = (): Json => ({ status: 'pending', nextVersion: true, available: false, reason: 'V1 has no model integration.', reservedCapabilities: ['evidence.explain'] })
const source = (): Json => ({ sales: 's', ads: 'a', stock: 'st', coverage: 'c', shops: 'sh', exchangeRates: 'fx' })

function echo(route: string, extra: Json = {}): Json {
  return {
    route, sourceAccount: 'acct-a', marketId: 'm1', shop: SHOP, asin: null, endDate: END, businessDate: BUSINESS, displayCurrency: 'CNY',
    level: null, adType: null, campaignId: null, adGroupId: null, targetFamily: null, targetId: null, page: null, pageSize: null, ...extra,
  }
}

function envelope(route: string, extra: Json = {}): Json {
  return {
    queryEcho: echo(route, extra), generatedAt: '2026-03-11T01:02:03Z', businessDate: BUSINESS, endDate: END, source: source(),
    publication: { salesAsOf: '2026-03-11T00:40:00Z', adsAsOf: null, stockAsOf: null, note: 'n' },
    coverage: coverage('partial', 30, [addDays(END, -20)], ['coverageIncomplete']), completeness: 'partial', conversion: conversion(), warnings: [], ai: ai(),
  }
}

function bridge(): Json {
  const line = (code: string, amount: string | null, kind = 'confirmedObservation'): Json => ({ code, label: code, amount, kind, evidenceState: 'confirmedContribution', change: change('1', '1'), caveat: null })
  return {
    current: back(1), baseline: win(addDays(END, -1), addDays(END, -1)),
    convention: { state: 'unconfirmed', netProfitIncludesAdSpend: null, basis: 'b', caveat: 'c' },
    lines: [line('salesDelta', '0'), line('adSpendDelta', '-20'), line('netProfitDelta', '0'), line('unitsDelta', '0'), line('volumeEffect', '0', 'arithmeticScenario'), line('unitEconomicsEffect', '0', 'arithmeticScenario')],
    unitEconomics: {
      units: change('10', '10'), realizedSalesPerUnit: change('20', '20'), netProfitPerUnit: change('2', '2'), adSpendPerUnit: change('10', '12'),
      volumeEffect: '0', unitEconomicsEffect: '0', reconciled: true, interpretation: 'i', caveat: 'c',
    },
    scenario: { code: 'adExpenseArithmeticScenario', adSpendDelta: '-20', profitChangeBeforeAdMovement: '-20', profitChangeAfterAdMovement: '0', assumption: 'a', caveat: 'c' },
    unallocatedResidual: {
      label: 'Unallocated reconciliation residual', formula: 'salesDelta - adSpendDelta - netProfitDelta', amount: '20', alternativeFormula: 'salesDelta - netProfitDelta',
      alternativeAmount: '0', evidenceState: 'suspected', deductionClaimed: false, reason: 'r', caveat: 'c', reasonCodes: ['cogsNotTyped', 'netProfitInclusionUnconfirmed'],
    },
  }
}

/** Trend: 30 dates minus `gapDate` (absent point), one null-valued point, campaign-grain ad spend per day. */
function trend30(gapDate: string | null = addDays(END, -20)): Json[] {
  const points: Json[] = []
  for (let i = 29; i >= 0; i--) {
    const date = addDays(END, -i)
    if (date === gapDate) continue
    const segment = i < 7 ? 'recent7' : i < 14 ? 'previous7' : 'earlier16'
    points.push({
      date, segment, units: '10', sales: '200', actualSales: null, netProfit: i === 3 ? null : '20', adSpend: '12',
      campaignAdSpend: i === 0 ? '100' : i === 1 ? '120' : i === 7 ? '80' : '90',
      campaignAdSpendProvenance: 'mart.reporting_ad_daily report_kind=campaign', adSales: null, clicks: '40', adOrders: '0', refundAmount: null,
      state: 'present', reasonCodes: [],
    })
  }
  return points
}

function risk(asin: string): Json {
  return {
    asin, title: null, imageUrl: null, severity: 'critical', score: 13, findingCodes: ['netLoss', 'negativeUnitEconomics', 'clicksNoOrders'], assessed: true,
    evidenceState: 'suspected', netProfit7: '-10', netMargin7: -0.1, units7: '10', sales7: '100', available: '900', sellableDays: '90', sellableDaysState: 'finite',
    clicks7: null, adSpend7: null, reasonCodes: [], drill: { endpoint: '/api/business-diagnostics/asin', level: 'asin', parameters: { asin } },
  }
}

/** Dashboard: yesterday is 072 grain (adSpend 12, units 0 = a real zero, orders unknown); comparisons ad fields campaign grain. */
function dashboard(): Json {
  const yesterday = metrics({ units: '0', sales: '200', netProfit: '20', adSpend: '12', clicks: '40', adOrders: '0' }, coverage('partial', 1, [], ['missingSalesValues']))
  const changes = (prevSpend: string): Json => ({
    units: change('0', '10'), sales: change('200', '200'), actualSales: change(null, null), netProfit: change('20', '-4'),
    adSpend: change('100', prevSpend), adSales: change('0', '0'), clicks: change('40', '40'), impressions: change(null, null), adOrders: change('0', '0'),
    refunds: change(null, null), refundAmount: change(null, null), returns: change(null, null), orders: change(null, null),
  })
  return {
    ...envelope('dashboard'),
    windows: windows(),
    yesterday: wm(back(1), yesterday),
    comparisons: {
      previousDay: { baseline: wm(win(addDays(END, -1), addDays(END, -1)), metrics({ adSpend: '120' })), changes: changes('120') },
      previousWeekSameDay: { baseline: wm(win(addDays(END, -7), addDays(END, -7)), metrics({ adSpend: '80' })), changes: changes('80') },
    },
    trend30: trend30(),
    adContext: {
      campaignGrain: wm(back(1), metrics({ adSpend: '100', clicks: '40', adOrders: '0' }, coverage('complete'))),
      asinGrain: wm(back(1), metrics({ adSpend: '12' })),
      note: 'campaign grain vs 072 ASIN grain',
    },
    profitBridge: bridge(),
    summary: { issueGroups: [{ code: 'netLoss', group: 'profit', severity: 'critical', title: 'Net loss', asinCount: 1, evidenceState: 'suspected', caveat: null }], assessedAsins: 12, unassessableAsins: 4, spendCaveat: 's', reasonCodes: ['coverageIncomplete'] },
    risks: { top: [risk('B0LOSS')], totalAssessed: 12, totalUnassessable: 4, truncated: false, rankingNote: 'r' },
  }
}

function options(shops: Json[] = [shop('m-ie', 'IE'), shop('m1', 'UK'), shop('m-de', 'DE')]): Json {
  return {
    businessDate: BUSINESS, timeZone: 'Asia/Shanghai', defaultEndDate: END, lastCompleteDay: END, endDateRule: 'r',
    selectionPolicy: { mode: 'singleShop', multiSelect: false, mixedScopeSum: false, note: 'n' }, ai: ai(),
    currencies: { state: 'available', modes: ['original', 'CNY', 'EUR', 'GBP', 'USD'], default: 'CNY', rateAsOf: '2026-03', rateSource: '012', unavailableReason: null },
    shops, shopCount: shops.length, generatedAt: '2026-03-11T01:02:03Z', source: source(), warnings: [],
  }
}

const adMetrics = (spend: string): Json => {
  const m = metrics({ adSpend: spend, adSales: '0', clicks: '40', impressions: '900', adOrders: '0' }, coverage('partial', 7, ['2026-03-04'], ['coverageIncomplete']), { ctr: 0.0444, cvr: 0, cpc: 0.3 })
  return { d7: wm(back(7), m), d14: wm(back(14), m), d30: wm(back(30), m), segments: { recent7: wm(back(7), m) } }
}
const adTrend = (): Json => ({ classification: 'insufficient', evidenceState: 'suspected', segments: [], ratioChanges: { cvr: change('0', '0') }, reasonCodes: ['provisionalAttribution'], caveat: 'c' })
const association = (status = 'mixed', asins = ['B0A', 'B0B']): Json => ({ status, asinCount: asins.length, asins, caveat: 'shared context' })

function identity(level: string, extra: Json): Json {
  return {
    level, key: Buffer.from(JSON.stringify([level, extra])).toString('base64'), sourceAccount: 'acct-a', marketId: 'm1', adType: 'SP',
    campaignId: null, adGroupId: null, targetFamily: null, targetId: null, keywordId: null, searchTerm: null, normalizedSearchTerm: null,
    reportKind: 'campaign', currency: 'GBP', ...extra,
  }
}
const labels = (extra: Json = {}): Json => ({ campaignName: null, adGroupName: null, targetText: null, matchType: null, targetingType: null, origin: null, searchTerm: null, ...extra })

function child(level: string, id: Json, drill: Json | null): Json {
  return { identity: identity(level, id), labels: labels(), metrics: adMetrics('12'), trend: adTrend(), association: association(), coverage: coverage('partial', 30), drill }
}
const drillTo = (level: string, parameters: Json): Json => ({ endpoint: '/api/business-diagnostics/advertising', level, parameters: { asin: 'B0A', level, ...parameters } })

const PARENT_OF: Record<string, string> = { campaign: 'shop', adGroup: 'campaign', target: 'adGroup', searchTerm: 'target' }

function advertising(query: DiagnosticsAdQuery, children: Json[]): Json {
  const ids = { campaignId: query.campaignId, adGroupId: query.adGroupId }
  return {
    ...envelope('advertising', {
      asin: query.asin, level: query.level, adType: query.adType, campaignId: query.campaignId, adGroupId: query.adGroupId,
      targetFamily: query.targetFamily, targetId: query.targetId, page: query.page, pageSize: query.pageSize,
    }),
    parent: { level: PARENT_OF[query.level], identity: identity(PARENT_OF[query.level]!, ids), labels: labels(), association: association(), coverage: coverage('partial', 30), note: 'n' },
    children, page: query.page, pageSize: query.pageSize, total: children.length, count: children.length,
    totals: { d7: wm(back(7), metrics({})), d14: wm(back(14), metrics({})), d30: wm(back(30), metrics({})), additive: false, note: 'not additive across levels' },
  }
}

function asinReply(): Json {
  const m = metrics({ units: '70', sales: '700', netProfit: '-35', adSpend: '84' }, coverage('complete', 7))
  return {
    ...envelope('asin', { asin: 'B0A' }),
    identity: { sourceAccount: 'acct-a', marketId: 'm1', asin: 'B0A', title: null, imageUrl: null, imageState: 'missing', region: 'UK', regionState: 'resolved', shop: SHOP },
    windows: windows(), trend30: trend30(null),
    performance: {
      d7: wm(back(7), m), d14: wm(back(14), m), d30: wm(back(30), m), segments: { recent7: wm(back(7), m), previous7: wm(back(7), m) },
      comparisons: { previousDay: { baseline: wm(back(1), m), changes: { units: change('10', '10') } }, previousWeekSameDay: { baseline: wm(back(1), m), changes: {} } },
    },
    findings: [{
      code: 'netLoss', group: 'profit', severity: 'critical', evidenceState: 'suspected', title: 'Net profit is negative in the recent 7 days', detail: 'd', window: back(7),
      operands: [{ name: 'netProfit7', label: 'Net profit 7d', value: '-35', unit: 'money' }, { name: 'netMargin7', label: 'Net margin 7d', value: '-0.05', unit: 'ratio' }],
      threshold: 'netProfit < 0', caveat: null, action: { code: 'reviewProfitInputs', label: 'Review' },
      drill: { endpoint: '/api/business-diagnostics/advertising', level: 'campaign', parameters: { asin: 'B0A', level: 'campaign', campaignId: null } }, reasonCodes: ['coverageIncomplete'],
    }],
    profitBridge: bridge(),
    stock: {
      region: 'UK', regionState: 'resolved', available: '900', availableState: 'present', asOf: '2026-03-10T00:00:00Z', asOfKind: 'currentSnapshot',
      dailyUnits3: '10', dailyUnits7: '10', dailyUnits14: '10', weightedDailyUnits: '10', sellableDays: '90', sellableDaysState: 'finite',
      units7: '70', units14: '140', units30: '300', lowStock: false, slowStock: false, noSalesWithStock: false, denominatorMarkets: ['m1', 'm2'], denominatorState: 'complete',
      definition: 'd', caveat: 'c', reasonCodes: [],
      linkedAnomaly: { endpoint: '/api/overview/anomalies', section: 'turnover', parameters: { section: 'turnover', region: 'UK', asin: 'B0A' }, reason: 'r' },
    },
    advertising: {
      asinGrain: wm(back(7), m), segments: { recent7: wm(back(7), m) }, trend: adTrend(),
      campaignRoots: [{
        campaignId: 'c1', adType: 'SB', campaignName: 'Synthetic Campaign', currency: null, association: association(), groups: 3, spend7: '30', clicks7: '45', adOrders7: '0',
        coverage: coverage('partial', 7), caveat: 'c',
        drill: drillTo('adGroup', { adType: 'SB', campaignId: 'c1', adGroupId: null, targetFamily: null, targetId: null }),
      }],
      provenance: 'p', caveat: 'c',
    },
  }
}

const throwsValidation = (fn: () => unknown, path?: RegExp): void => {
  assert.throws(fn, (error: unknown) => error instanceof ValidationError && (path === undefined || path.test(error.message)))
}

// ---------------------------------------------------------------- options + default shop

describe('business diagnostics: options and the single default shop', () => {
  it('parses shops with currency null + currencyReason (never inferred from the warehouse region)', () => {
    const parsed = parseDiagnosticsOptions(options())
    assert.equal(parsed.shops.length, 3)
    assert.equal(parsed.shops[1]!.currency, null)
    assert.match(parsed.shops[1]!.currencyReason ?? '', /No market currency is proven/)
  })

  it('rejects a duplicated shop identity and a shopCount mismatch', () => {
    throwsValidation(() => parseDiagnosticsOptions(options([shop('m1', 'UK'), shop('m1', 'UK')])), /shops\[1\]/)
    const bad = options()
    bad.shopCount = 2
    throwsValidation(() => parseDiagnosticsOptions(bad), /shopCount/)
  })

  it('defaults deterministically to the first listed UK shop, else DE, else the first shop; never invents one', () => {
    const shops = parseDiagnosticsOptions(options()).shops
    assert.equal(defaultShop(shops)?.marketId, 'm1')
    assert.equal(defaultShop(shops.filter((s) => s.siteCode !== 'UK'))?.marketId, 'm-de')
    assert.equal(defaultShop(shops.filter((s) => s.siteCode === 'IE'))?.marketId, 'm-ie')
    assert.equal(defaultShop([]), null)
  })
})

// ---------------------------------------------------------------- dashboard

describe('business diagnostics: dashboard parser', () => {
  it('keeps null unknown and "0" a real zero', () => {
    const d = parseDiagnosticsDashboard(dashboard(), SCOPE)
    assert.equal(d.yesterday.metrics.units, '0')
    assert.equal(d.yesterday.metrics.orders, null)
    assert.equal(fmt(d.yesterday.metrics.units, 'count'), '0')
    assert.equal(fmt(d.yesterday.metrics.orders, 'count'), '—')
    assert.equal(d.comparisons.previousDay.changes.actualSales!.baselineState, 'missing')
    assert.equal(d.comparisons.previousDay.changes.netProfit!.relativeChange, null)
  })

  it('rejects a reply of another scope (shop, explicit end date, display currency) and an asin echo', () => {
    throwsValidation(() => parseDiagnosticsDashboard(dashboard(), { ...SCOPE, marketId: 'm2' }), /marketId/)
    throwsValidation(() => parseDiagnosticsDashboard(dashboard(), { ...SCOPE, sourceAccount: 'acct-b' }), /sourceAccount/)
    throwsValidation(() => parseDiagnosticsDashboard(dashboard(), { ...SCOPE, endDate: '2026-03-09' }), /endDate/)
    throwsValidation(() => parseDiagnosticsDashboard(dashboard(), { ...SCOPE, displayCurrency: 'EUR' }), /displayCurrency/)
    const foreign = dashboard()
    ;(foreign.queryEcho as Json).asin = 'B0A'
    throwsValidation(() => parseDiagnosticsDashboard(foreign, SCOPE), /queryEcho/)
  })

  it('rejects a missing contract key and a self-contradicting change', () => {
    const missing = dashboard()
    delete (missing.adContext as Json).campaignGrain
    throwsValidation(() => parseDiagnosticsDashboard(missing, SCOPE), /campaignGrain/)
    throwsValidation(() => parseChange({ ...change('1', '0'), relativeChange: 0.5 }, '$.c'), /relativeChange/)
  })

  it('uses the server campaign-grain ad comparisons (never the 072 yesterday ad spend)', () => {
    const d = parseDiagnosticsDashboard(dashboard(), SCOPE)
    assert.equal(d.yesterday.metrics.adSpend, '12', '072 ASIN grain stays separate')
    const prev = campaignAdSpendChange(d, 'previousDay')
    const week = campaignAdSpendChange(d, 'previousWeekSameDay')
    assert.equal(prev.source, 'server')
    assert.deepEqual([prev.change.current, prev.change.previous, prev.change.delta], ['100', '120', '-20'])
    assert.equal(week.source, 'server')
    assert.deepEqual([week.change.current, week.change.previous, week.change.delta], ['100', '80', '20'])
    assert.equal(week.change.relativeChange, 0.25)
  })

  it('falls back to the campaign-grain trend when the server comparison is not on the KPI grain', () => {
    const raw = dashboard()
    const comparisons = raw.comparisons as Record<string, { changes: Json }>
    comparisons.previousDay!.changes.adSpend = change('12', '10') // older runtime: 072 ASIN columns
    comparisons.previousWeekSameDay!.changes.adSpend = change('12', '10')
    const points = raw.trend30 as Json[]
    raw.trend30 = points.filter((p) => p.date !== addDays(END, -7)) // the week baseline day is absent
    const d = parseDiagnosticsDashboard(raw, SCOPE)
    const prev = campaignAdSpendChange(d, 'previousDay')
    assert.equal(prev.source, 'trend')
    assert.deepEqual([prev.change.current, prev.change.previous, prev.change.delta], ['100', '120', '-20'])
    const week = campaignAdSpendChange(d, 'previousWeekSameDay')
    assert.equal(week.source, 'trend')
    assert.equal(week.change.previous, null)
    assert.equal(week.change.delta, null, 'a missing baseline day stays missing, never 0')
    assert.equal(week.change.baselineState, 'missing')
  })

  it('keeps chart gaps: an absent date and a null value are null, never 0', () => {
    const d = parseDiagnosticsDashboard(dashboard(), SCOPE)
    const dates = windowDates(d.windows.trend30)
    assert.equal(dates.length, 30)
    assert.equal(d.trend30.length, 29)
    const profit = trendValues(d.trend30, dates, 'netProfit')
    assert.equal(profit[dates.indexOf(addDays(END, -20))], null, 'absent day')
    assert.equal(profit[dates.indexOf(addDays(END, -3))], null, 'null value')
    assert.equal(profit[dates.indexOf(END)], 20)
    const spend = trendValues(d.trend30, dates, 'campaignAdSpend')
    assert.equal(spend[29], 100)
  })

  it('rejects unordered, duplicated or out-of-window trend points', () => {
    const swapped = dashboard()
    const points = swapped.trend30 as Json[]
    ;[points[0], points[1]] = [points[1]!, points[0]!]
    throwsValidation(() => parseDiagnosticsDashboard(swapped, SCOPE), /trend30/)
    const outside = dashboard()
    ;(outside.trend30 as Json[])[0]!.date = addDays(END, -40)
    throwsValidation(() => parseDiagnosticsDashboard(outside, SCOPE), /trend30/)
  })

  it('labels incomplete coverage instead of implying healthy data', () => {
    const d = parseDiagnosticsDashboard(dashboard(), SCOPE)
    assert.equal(coverageNote(d.yesterday.metrics.coverage), t('bd.kpi.coverage.partial'))
    assert.equal(coverageNote(d.adContext.campaignGrain!.metrics.coverage), null)
    assert.equal(coverageNote(null), t('bd.kpi.coverage.unavailable'))
    assert.equal(coverageNote({ state: 'noRecord', reasonCodes: [] }), t('bd.kpi.coverage.noRecord'))
  })
})

// ---------------------------------------------------------------- ASIN detail

describe('business diagnostics: ASIN workspace parser', () => {
  it('parses the ASIN reply and rejects another ASIN or shop', () => {
    const a = parseDiagnosticsAsin(asinReply(), ASIN_SCOPE)
    assert.equal(a.identity.asin, 'B0A')
    assert.equal(a.stock.asOfKind, 'currentSnapshot')
    assert.equal(a.stock.dailyUnits7, '10', 'daily average')
    assert.equal(a.stock.units7, '70', 'window sum')
    assert.equal(a.findings[0]!.evidenceState, 'suspected')
    throwsValidation(() => parseDiagnosticsAsin(asinReply(), { ...ASIN_SCOPE, asin: 'B0B' }), /asin/)
    throwsValidation(() => parseDiagnosticsAsin(asinReply(), { ...ASIN_SCOPE, marketId: 'm9' }), /marketId/)
  })

  it('starts a campaign root drill with the root\'s own ad type and the campaign list with all types', () => {
    const a = parseDiagnosticsAsin(asinReply(), ASIN_SCOPE)
    const root = campaignRootQuery(ASIN_SCOPE, a.advertising.campaignRoots[0]!, 50)
    assert.ok(root)
    assert.equal(root.level, 'adGroup')
    assert.equal(root.adType, 'SB')
    assert.equal(root.campaignId, 'c1')
    const list = campaignLevelQuery(ASIN_SCOPE, 50)
    assert.deepEqual([list.level, list.adType, list.campaignId], ['campaign', 'all', null])
    const params = adQueryParams(list)
    assert.equal(params.campaignId, null)
    assert.equal(params.adGroupId, null)
    assert.equal(params.targetFamily, null)
  })
})

// ---------------------------------------------------------------- advertising drill

describe('business diagnostics: advertising drill (lazy, exact identities)', () => {
  const campaignQuery = campaignLevelQuery(ASIN_SCOPE, 50)

  it('builds the next level from the returned identity: actual adType, ids, keywordId vs targetId', () => {
    const campaign = parseDiagnosticsAdvertising(
      advertising(campaignQuery, [child('campaign', { adType: 'SD', campaignId: 'c9' }, drillTo('adGroup', { adType: 'SD', campaignId: 'c9', adGroupId: null }))]),
      campaignQuery,
    )
    const adGroupQuery = childDrillQuery(campaignQuery, campaign.children[0]!)
    assert.ok(adGroupQuery)
    assert.deepEqual([adGroupQuery.level, adGroupQuery.adType, adGroupQuery.campaignId, adGroupQuery.page], ['adGroup', 'SD', 'c9', 1])

    const groupReply = parseDiagnosticsAdvertising(
      advertising(adGroupQuery, [child('adGroup', { adType: 'SD', campaignId: 'c9', adGroupId: 'g1', reportKind: 'product' }, drillTo('target', { adType: 'SD', campaignId: 'c9', adGroupId: 'g1' }))]),
      adGroupQuery,
    )
    const targetQuery = childDrillQuery(adGroupQuery, groupReply.children[0]!)
    assert.ok(targetQuery)
    assert.deepEqual([targetQuery.level, targetQuery.adType, targetQuery.adGroupId, targetQuery.targetFamily, targetQuery.targetId], ['target', 'SD', 'g1', 'all', null])

    const keyword = child('target', { campaignId: 'c9', adGroupId: 'g1', adType: 'SD', targetFamily: 'keyword', keywordId: 'k1', reportKind: 'keyword' },
      drillTo('searchTerm', { adType: 'SD', campaignId: 'c9', adGroupId: 'g1', targetFamily: 'keyword', targetId: 'k1' }))
    const product = child('target', { campaignId: 'c9', adGroupId: 'g1', adType: 'SD', targetFamily: 'productTarget', targetId: 'k1', reportKind: 'target' },
      drillTo('searchTerm', { adType: 'SD', campaignId: 'c9', adGroupId: 'g1', targetFamily: 'productTarget', targetId: 'k1' }))
    const targets = parseDiagnosticsAdvertising(advertising(targetQuery, [keyword, product]), targetQuery)
    assert.equal(targets.children.length, 2, 'the same id in two namespaces is two identities')
    assert.equal(familyTargetId(targets.children[0]!.identity), 'k1')
    const termFromKeyword = childDrillQuery(targetQuery, targets.children[0]!)
    const termFromTarget = childDrillQuery(targetQuery, targets.children[1]!)
    assert.deepEqual([termFromKeyword?.level, termFromKeyword?.targetFamily, termFromKeyword?.targetId, termFromKeyword?.adType], ['searchTerm', 'keyword', 'k1', 'SD'])
    assert.deepEqual([termFromTarget?.targetFamily, termFromTarget?.targetId], ['productTarget', 'k1'])
    const params = adQueryParams(termFromKeyword!)
    assert.deepEqual([params.level, params.adType, params.campaignId, params.adGroupId, params.targetFamily, params.targetId], ['searchTerm', 'SD', 'c9', 'g1', 'keyword', 'k1'])
  })

  it('takes adType from the identity even when drill.parameters carry another value', () => {
    const reply = parseDiagnosticsAdvertising(
      advertising(campaignQuery, [child('campaign', { adType: 'SB', campaignId: 'c2' }, drillTo('adGroup', { adType: 'SP', campaignId: 'c2' }))]),
      campaignQuery,
    )
    assert.equal(childDrillQuery(campaignQuery, reply.children[0]!)?.adType, 'SB')
  })

  it('gives no drill for a leaf or an identity that cannot be requested exactly', () => {
    const leaf = parseDiagnosticsAdvertising(advertising(campaignQuery, [child('campaign', { campaignId: 'c3' }, null)]), campaignQuery)
    assert.equal(childDrillQuery(campaignQuery, leaf.children[0]!), null)
    const unknownType = parseDiagnosticsAdvertising(advertising(campaignQuery, [child('campaign', { adType: 'XX', campaignId: 'c3' }, drillTo('adGroup', { campaignId: 'c3' }))]), campaignQuery)
    assert.equal(childDrillQuery(campaignQuery, unknownType.children[0]!), null)
  })

  it('rejects foreign children, crossed namespaces, duplicate keys and a stale echo', () => {
    const foreign = advertising(campaignQuery, [child('campaign', { campaignId: 'c1', marketId: 'm2' }, null)])
    throwsValidation(() => parseDiagnosticsAdvertising(foreign, campaignQuery), /children\[0\]\.identity/)
    const crossed = advertising(campaignQuery, [child('campaign', { campaignId: 'c1', targetFamily: 'keyword', targetId: 't1' }, null)])
    throwsValidation(() => parseDiagnosticsAdvertising(crossed, campaignQuery), /targetId/)
    const one = child('campaign', { campaignId: 'c1' }, null)
    throwsValidation(() => parseDiagnosticsAdvertising(advertising(campaignQuery, [one, clone(one)]), campaignQuery), /key/)
    const page2 = { ...campaignQuery, page: 2 }
    throwsValidation(() => parseDiagnosticsAdvertising(advertising(campaignQuery, []), page2), /page/)
  })

  it('maps 409 unavailable (adRowCap / noPublishedScope) to localized text, distinct from 404', () => {
    const cap = new ApiError('http', 'conflict', 409, null, 'unavailable', 'The target advertising facts of this ASIN scope exceed the 20000-row read cap, so no partial window, total or page is presented.')
    assert.equal(diagnosticsErrorKind(cap), 'unavailable')
    assert.equal(unavailableDetailKey(cap.detail), 'bd.err.adRowCap')
    assert.equal(unavailableDetailKey('level=adGroup with targetFamily=all has no published report interface for adType=SB.'), 'bd.err.noPublishedScope')
    assert.equal(unavailableDetailKey('No published 040 coverage exists for this marketplace in the loaded 30-day window.'), 'bd.err.noPublishedScope')
    assert.equal(unavailableDetailKey('something else'), null)
    assert.equal(diagnosticsErrorKind(new ApiError('http', 'nf', 404, null, 'notFound', 'x')), 'notFound')
    assert.equal(diagnosticsErrorKind(new ApiError('http', 'nf', 404)), 'endpointMissing')
  })
})

// ---------------------------------------------------------------- wiring, navigation and dictionaries

describe('business diagnostics: route, navigation and Chinese labels', () => {
  it('is an Operations hub navigation entry with its own route /overview/diagnostics', () => {
    const overview = NAVIGATION.find((group) => group.labelKey === 'nav.group.operations')
    assert.ok(overview)
    const entry = overview.entries.find((e) => 'routeName' in e && e.routeName === 'business-diagnostics')
    assert.ok(entry, 'nav entry present')
    assert.equal((entry as { labelKey: string }).labelKey, 'nav.businessDiagnostics')
    assert.equal(t('nav.businessDiagnostics'), '经营诊断')
    const router = readFileSync('src/router/index.ts', 'utf8')
    assert.match(router, /path: '\/overview\/diagnostics',\s*name: 'business-diagnostics',\s*component: \(\) => import\('..\/views\/diagnostics\/DiagnosticsView.vue'\)/)
  })

  it('has zh-CN/en parity and Chinese text for every stable contract code', () => {
    assert.deepEqual(Object.keys(zhCNDiagnostics).sort(), Object.keys(enDiagnostics).sort())
    for (const [key, value] of Object.entries(zhCNDiagnostics)) assert.ok(value.trim() !== '', key)
    const reasons = ['invalidQuery', 'notFound', 'unavailable', 'missingSalesDays', 'missingSalesValues', 'missingFx', 'mixedCurrencyOriginal', 'missingAdDays', 'missingAdValues',
      'missingStock', 'unmappedRegion', 'ambiguousRegion', 'publicationNotVerified', 'noPublishedScope', 'noGroundedBreakevenAcos', 'netProfitInclusionUnconfirmed', 'cogsNotTyped',
      'mixedAsinGroup', 'sharedGroupSpendNotAllocated', 'reportsNotAdditive', 'insufficientSample', 'segmentNotComparable', 'coverageIncomplete', 'provisionalAttribution',
      'cohortTruncated', 'adRowCap', 'asinNotInScope']
    const findings = ['netLoss', 'lowNetMargin', 'marginDeterioration', 'negativeUnitEconomics', 'unitEconomicsDeterioration', 'slowStock', 'lowStock', 'noSalesWithPositiveStock',
      'stockUnassessable', 'clicksNoOrders', 'lowCvr', 'highAcosNotAssessed', 'refundObservation', 'sharedCampaignContext', 'netProfitUnassessable', 'adEvidenceUnassessable', 'coverageIncomplete']
    const dict = zhCNDiagnostics as Record<string, string>
    for (const code of reasons) assert.ok(dict[`bd.reason.${code}`], `bd.reason.${code}`)
    for (const code of findings) assert.ok(dict[`bd.fc.${code}.title`], `bd.fc.${code}.title`)
    for (const state of ['complete', 'partial', 'unavailable']) assert.ok(dict[`bd.completeness.${state}`])
    assert.match(dict['bd.stock.recentSums']!, /日均/, 'dailyUnits3/7/14 are daily averages')
    assert.match(dict['bd.stock.units']!, /合计/, 'units7/14/30 are window sums')
  })

  it('describes negativeUnitEconomics as an observed average, never as a loss on every unit', () => {
    const zh = zhCNDiagnostics as Record<string, string>
    const en = enDiagnostics as Record<string, string>
    assert.equal(zh['bd.fc.negativeUnitEconomics.title'], '平均单件净利润为负')
    assert.match(zh['bd.fc.negativeUnitEconomics.rule']!, /平均单件净利润/)
    assert.match(en['bd.fc.negativeUnitEconomics.title']!, /^Average net profit per unit/)
    assert.match(en['bd.fc.negativeUnitEconomics.rule']!, /average net profit per unit/)
    assert.doesNotMatch(zh['bd.fc.negativeUnitEconomics.title']!, /每卖一件|都在亏/)
    assert.doesNotMatch(en['bd.fc.negativeUnitEconomics.title']!, /every unit/i)
  })
})

describe('business diagnostics: source match type labels (advertising mapping)', () => {
  it('maps keyword codes 0/1/2 like the advertising module (TermAggregates.MatchKind): 2 = broad', () => {
    assert.equal(matchTypeText('2', 'keyword'), t('ads.match.broad'))
    assert.equal(matchTypeText('2', 'keyword'), '广泛')
    assert.equal(matchTypeText(' 1 ', 'keyword'), t('ads.match.phrase'))
    assert.equal(matchTypeText('0', 'keyword'), t('ads.match.exact'))
  })

  it('maps textual exact/phrase/broad and the established English labels for any family', () => {
    assert.equal(matchTypeText('EXACT', 'keyword'), t('ads.match.exact'))
    assert.equal(matchTypeText('phrase', 'productTarget'), t('ads.match.phrase'))
    assert.equal(matchTypeText('broad', null), t('ads.match.broad'))
    assert.equal(matchTypeText('Broad match', 'keyword'), t('ads.match.broad'))
  })

  it('keeps unknown or non-keyword numeric codes verbatim and absent values absent', () => {
    assert.equal(matchTypeText('7', 'keyword'), '7')
    assert.equal(matchTypeText('2', 'productTarget'), '2', 'numeric codes are a keyword-family source mapping only')
    assert.equal(matchTypeText('2', null), '2')
    assert.equal(matchTypeText('TARGETING_EXPRESSION', 'productTarget'), 'TARGETING_EXPRESSION')
    assert.equal(matchTypeText(null, 'keyword'), null)
    assert.equal(matchTypeText('  ', 'keyword'), null)
  })

  it('the advertising explorer chip uses the mapped label instead of the raw code', () => {
    const view = readFileSync('src/views/diagnostics/BdAdExplorer.vue', 'utf8')
    assert.match(view, /matchTypeText\(child\.labels\.matchType, child\.identity\.targetFamily\)/)
    assert.match(view, /t\('bd\.ads\.match', \{ value: matchLabel\(row\.child\) \?\? '' \}\)/)
    assert.doesNotMatch(view, /value: row\.child\.labels\.matchType/)
  })
})

describe('business diagnostics: dual-theme ECharts options', () => {
  it('recomputes themed tooltip, axis and series colors across light and dark modes', () => {
    try {
      const input = {
        dates: ['2026-10-29', '2026-10-30'],
        values: [-12.5, 40],
        segments: ['previous7', 'recent7'],
        label: 'GMV',
        format: (value: number) => value.toFixed(2),
        colorToken: '--bd-c-gmv',
        signed: true,
        highlight: { selected: '2026-10-30', prevDay: '2026-10-29', prevWeek: null },
      }
      setThemeMode('light')
      const light = trendOption(input)
      const lightTip = (light.tooltip as { backgroundColor?: string }).backgroundColor
      const lightToken = token('--bd-c-gmv')
      setThemeMode('dark')
      const dark = trendOption(input)
      const darkTip = (dark.tooltip as { backgroundColor?: string }).backgroundColor
      const darkToken = token('--bd-c-gmv')
      assert.notEqual(lightToken, 'currentColor')
      assert.notEqual(lightToken, darkToken)
      assert.notEqual(lightTip, darkTip)
    } finally {
      setThemeMode('light')
    }
  })
})
