// SYNTHETIC fixtures of the independent ASIN diagnostics page (no private data, no network, not a production mode).
// Shapes follow docs/business-diagnostics.md plus the agreed profitDiagnosis / stock aging additions. They are shared by
// business-diagnostics-asin-page.test.ts and are meant to be reused by a scratch browser harness:
//   import { routeReply } from './business-diagnostics-asin-fixtures'
//   page.route('**/api/business-diagnostics/**', (r) => { const hit = routeReply(new URL(r.request().url())); ... r.fulfill({ status: hit.status, json: hit.body }) })
// `routeReply` answers /api/business-diagnostics/options | asin | advertising for the fixed identity below; dashboard is
// deliberately NOT answered (the ASIN page must never request it). Call `setVariant('beforeAds'|'exceeds'|'profitable'|'oldApi'|
// 'agingPartial'|'agingMismatch')` before the page loads to switch the diagnosis branch / old payload / aging state. Use the
// default end date (2026-11-15): profitDiagnosis windows are fixed to it. Page URL: /overview/diagnostics/asin/B0DHN79DMW?acct=jijia-main&mkt=49
type Json = Record<string, unknown>

export const FIX = { acct: 'jijia-main', mkt: '49', asin: 'B0DHN79DMW', end: '2026-11-15', business: '2026-11-16' } as const
export type AsinVariant = 'beforeAds' | 'exceeds' | 'profitable' | 'oldApi' | 'agingPartial' | 'agingMismatch'
let variant: AsinVariant = 'beforeAds'
export const setVariant = (next: AsinVariant): void => {
  variant = next
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
const win = (start: string, end: string): Json => ({ start, end, days: Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1 })
const back = (days: number, end: string = FIX.end): Json => win(addDays(end, -(days - 1)), end)

const coverage = (state = 'complete', expected = 7, missing: string[] = []): Json => ({ state, expectedDays: expected, presentDays: expected - missing.length, missingDates: missing, reasonCodes: state === 'complete' ? [] : ['coverageIncomplete'] })
const METRICS = ['units', 'orders', 'sales', 'actualSales', 'netProfit', 'adSpend', 'adSales', 'clicks', 'impressions', 'adOrders', 'refunds', 'refundAmount', 'returns']
const RATIOS = ['netMargin', 'acos', 'adCostOfSales', 'ctr', 'cvr', 'cpc', 'cpa', 'realizedSalesPerUnit', 'netProfitPerUnit', 'adSpendPerUnit', 'refundRate', 'returnRate']
export function metrics(values: Record<string, string | null>, ratios: Record<string, number | null> = {}, cov: Json = coverage()): Json {
  const out: Json = {}
  for (const key of METRICS) out[key] = values[key] ?? null
  const r: Json = {}
  for (const key of RATIOS) r[key] = ratios[key] ?? null
  return { ...out, ratios: r, coverage: cov, provenance: 'SYN mart.reporting_sales_daily' }
}
const wm = (window: Json, m: Json): Json => ({ window, metrics: m })

export function change(current: string | null, previous: string | null): Json {
  const prev = previous === null ? null : Number(previous)
  const baselineState = prev === null ? 'missing' : prev === 0 ? 'zero' : prev < 0 ? 'negative' : 'positive'
  const delta = current !== null && previous !== null ? String(Math.round((Number(current) - Number(previous)) * 100) / 100) : null
  return { current, previous, delta, relativeChange: baselineState === 'positive' && delta !== null ? Number(delta) / (prev as number) : null, baselineState, deltaState: delta === null ? 'missing' : 'present' }
}

const SHOP: Json = { sourceAccount: FIX.acct, marketId: FIX.mkt, label: 'SYN shop', shopName: 'SYN shop', marketName: 'SYN:UK', siteCode: 'UK', countryName: null, region: 'UK', regionState: 'resolved', currency: null, currencyReason: null }
const ai = (): Json => ({ status: 'pending', nextVersion: true, available: false, reason: 'n', reservedCapabilities: [] })
const source = (): Json => ({ sales: 's', ads: 'a', stock: 'st', coverage: 'c', shops: 'sh', exchangeRates: 'fx' })
const conversion = (cur: string): Json => (cur === 'original' ? { requested: 'original', applied: 'original', rateAsOf: null, rateSource: null, unavailableReason: null, rates: [] } : { requested: cur, applied: cur, rateAsOf: '2026-11', rateSource: '012', unavailableReason: null, rates: [{ currency: 'GBP', month: '2026-11', rate: '9', field: 'custom' }] })

function envelope(route: string, q: URLSearchParams, extra: Json = {}): Json {
  const cur = q.get('displayCurrency') ?? 'original'
  const end = q.get('endDate') ?? FIX.end
  return {
    queryEcho: { route, sourceAccount: FIX.acct, marketId: FIX.mkt, shop: SHOP, asin: null, endDate: end, businessDate: FIX.business, displayCurrency: cur, level: null, adType: null, campaignId: null, adGroupId: null, targetFamily: null, targetId: null, page: null, pageSize: null, ...extra },
    generatedAt: '2026-11-16T01:02:03Z', businessDate: FIX.business, endDate: end, source: source(),
    publication: { salesAsOf: '2026-11-16T00:40:00Z', adsAsOf: '2026-11-16T00:41:00Z', stockAsOf: '2026-11-15T16:30:00Z', note: 'n' },
    coverage: coverage('complete', 30), completeness: 'complete', conversion: conversion(cur), warnings: [], ai: ai(),
  }
}

export function optionsReply(): Json {
  return {
    businessDate: FIX.business, timeZone: 'Asia/Shanghai', defaultEndDate: FIX.end, lastCompleteDay: FIX.end, endDateRule: 'r',
    selectionPolicy: { mode: 'singleShop', multiSelect: false, mixedScopeSum: false, note: 'n' }, ai: ai(),
    currencies: { state: 'available', modes: ['original', 'CNY', 'EUR', 'GBP', 'USD'], default: 'CNY', rateAsOf: '2026-11', rateSource: '012', unavailableReason: null },
    shops: [SHOP, { ...SHOP, sourceAccount: 'other-main', label: 'SYN other', shopName: 'SYN other' }], shopCount: 2, generatedAt: '2026-11-16T01:02:03Z', source: source(), warnings: [],
  }
}

const AGING_KEYS: Array<[string, number, number | null, string]> = [['age0To30', 0, 30, '420'], ['age31To60', 31, 60, '380'], ['age61To90', 61, 90, '300'], ['age91To180', 91, 180, '285'], ['ageOver180', 181, null, '180']]
function aging(): Json {
  const total = 1565
  const buckets = AGING_KEYS.map(([key, minDays, maxDays, quantity]) => ({ key, minDays, maxDays, quantity, ratio: Number(quantity) / total }))
  if (variant === 'agingPartial') {
    const partial = buckets.filter((bucket) => bucket.key !== 'age61To90').map((bucket) => (bucket.key === 'ageOver180' ? { ...bucket, quantity: null, ratio: null } : bucket))
    return { state: 'partial', denominator: '1565', bucketTotal: null, balanceDifference: null, buckets: partial, reasonCodes: ['agingPartial'] }
  }
  if (variant === 'agingMismatch') return { state: 'complete', denominator: '1565', bucketTotal: '1565', balanceDifference: '20', buckets: buckets.map((bucket) => (bucket.key === 'age0To30' ? { ...bucket, ratio: 1.12 } : bucket)), reasonCodes: [] }
  return { state: 'complete', denominator: '1565', bucketTotal: '1565', balanceDifference: '0', buckets, reasonCodes: [] }
}

function stock(): Json {
  const base: Json = {
    region: 'UK', regionState: 'resolved', available: '1520', availableState: 'present', asOf: '2026-11-15T16:30:00Z', asOfKind: 'currentSnapshot',
    dailyUnits3: '11', dailyUnits7: '10.8', dailyUnits14: '10.5', weightedDailyUnits: '10.9', sellableDays: '139.4', sellableDaysState: 'finite',
    units7: '76', units14: '150', units30: '320', lowStock: false, slowStock: true, noSalesWithStock: false,
    denominatorMarkets: ['49', '50'], denominatorState: 'complete', definition: 'd', caveat: 'c', reasonCodes: [],
    linkedAnomaly: { endpoint: '/api/overview/anomalies', section: 'turnover', parameters: { section: 'turnover', region: 'UK', asin: FIX.asin }, reason: 'r' },
  }
  return variant === 'oldApi' ? base : { ...base, inbound: '300', reserved: '45', aging: aging() }
}

function diagnosis(): Json | undefined {
  if (variant === 'oldApi') return undefined
  const exceeds = variant === 'exceeds'
  const profitable = variant === 'profitable'
  const net = profitable ? '210.00' : exceeds ? '-40.00' : '-375.25'
  const before = profitable ? '330.00' : exceeds ? '80.00' : '-255.25'
  return {
    window: back(7), baselineWindow: win(addDays(FIX.end, -13), addDays(FIX.end, -7)),
    classification: profitable ? 'profitable' : exceeds ? 'adSpendExceedsContribution' : 'beforeAdsNonPositive', evidenceState: 'confirmedContribution',
    netProfit: net, adSpend: '120.00', profitBeforeAds: before, adSpendShare: 120 / 3789.55, netProfitPerUnit: Number(net) / 76, profitBeforeAdsPerUnit: Number(before) / 76,
    changes: {
      netProfit: change(net, '-120.50'), profitBeforeAds: change(before, '-30.00'), adSpend: change('120.00', '90.00'),
      realizedSalesPerUnit: change('49.86', '53.10'), refundAmount: change('84.00', '20.00'),
    },
    reasonCodes: [],
  }
}

function bridge(): Json {
  const line = (code: string, amount: string | null): Json => ({ code, label: code, amount, kind: 'confirmedObservation', evidenceState: 'confirmedContribution', change: change('1', '1'), caveat: null })
  const confirmed = variant !== 'oldApi'
  return {
    current: back(7), baseline: win(addDays(FIX.end, -13), addDays(FIX.end, -7)),
    convention: confirmed ? { state: 'userConfirmed', netProfitIncludesAdSpend: true, basis: 'b', caveat: 'c' } : { state: 'unconfirmed', netProfitIncludesAdSpend: null, basis: 'b', caveat: 'c' },
    lines: [line('salesDelta', '-600'), line('adSpendDelta', '30'), line('netProfitDelta', '-254.75'), line('unitsDelta', '-8')],
    unitEconomics: { units: change('76', '84'), realizedSalesPerUnit: change('49.86', '53.10'), netProfitPerUnit: change('-4.94', '-1.43'), adSpendPerUnit: change('1.58', '1.07'), volumeEffect: '-11.4', unitEconomicsEffect: '-243.35', reconciled: true, interpretation: 'i', caveat: 'c' },
    scenario: { code: confirmed ? '' : 'adExpenseArithmeticScenario', adSpendDelta: confirmed ? null : '30', profitChangeBeforeAdMovement: confirmed ? null : '-254.75', profitChangeAfterAdMovement: confirmed ? null : '-284.75', assumption: confirmed ? '' : 'a', caveat: confirmed ? '' : 'c' },
    unallocatedResidual: { label: 'Unallocated residual', formula: 'salesDelta - netProfitDelta', amount: '-345.25', alternativeFormula: confirmed ? '' : 'alt', alternativeAmount: confirmed ? null : '0', evidenceState: 'suspected', deductionClaimed: false, reason: 'r', caveat: 'c', reasonCodes: ['cogsNotTyped'] },
  }
}

const drillTo = (level: string, parameters: Json): Json => ({ endpoint: '/api/business-diagnostics/advertising', level, parameters: { asin: FIX.asin, level, ...parameters } })
const association = (status: string, asins: string[]): Json => ({ status, asinCount: asins.length, asins, caveat: null })

function roots(): Json[] {
  const root = (campaignId: string, adType: string, campaignName: string, spend: string, clicks: string, orders: string, assoc: Json): Json => ({
    campaignId, adType, campaignName, currency: 'GBP', association: assoc, groups: 2, spend7: spend, clicks7: clicks, adOrders7: orders, impressions7: '9000', ctr7: 0.012, cvr7: orders === '0' ? 0 : 0.03,
    coverage: coverage('complete', 7), caveat: 'c', drill: drillTo('adGroup', { adType, campaignId, adGroupId: null, targetFamily: null, targetId: null }),
  })
  return [
    root('c-auto', 'SP', 'SYN Auto - Main', '48.30', '120', '0', association('exclusive', [FIX.asin])),
    root('c-exact', 'SP', 'SYN SP Exact', '30.00', '95', '4', association('exclusive', [FIX.asin])),
    root('c-brand', 'SB', 'SYN SB Brand (shared)', '22.50', '60', '0', association('mixed', [FIX.asin, 'B0OTHER001'])),
  ]
}

const adTrend = (): Json => ({ classification: 'insufficient', evidenceState: 'suspected', segments: [], ratioChanges: {}, reasonCodes: variant === 'oldApi' ? [] : ['provisionalAttribution'], caveat: 'c' })

export function asinReply(q: URLSearchParams = new URLSearchParams()): Json {
  const m7 = metrics({ units: '76', sales: '3789.55', netProfit: '-375.25', adSpend: '120.00', clicks: '410', adOrders: '3', impressions: '30000', refundAmount: '84.00' }, { netMargin: -0.099, cvr: 0.0073 })
  const m14 = metrics({ units: '160', sales: '8100.00', netProfit: '-500.00', adSpend: '210.00', clicks: '800', adOrders: '9' }, { netMargin: -0.061 }, coverage('complete', 14))
  const m30 = metrics({ units: '320', sales: '16000.00', netProfit: '-640.00', adSpend: '430.00' }, { netMargin: -0.04 }, coverage('complete', 30))
  const prev = metrics({ units: '84', sales: '4389.55', netProfit: '-120.50', adSpend: '90.00' }, { netMargin: -0.027 })
  const diag = diagnosis()
  const end = q.get('endDate') ?? FIX.end
  const trend: Json[] = []
  for (let i = 29; i >= 0; i--) trend.push({ date: addDays(end, -i), segment: i < 7 ? 'recent7' : i < 14 ? 'previous7' : 'earlier16', units: '10', sales: '500', actualSales: null, netProfit: i < 7 ? '-50' : '-17', adSpend: '17', campaignAdSpend: '20', campaignAdSpendProvenance: 'p', adSales: null, clicks: '50', adOrders: '1', refundAmount: null, state: 'present', reasonCodes: [] })
  const out: Json = {
    ...envelope('asin', q, { asin: FIX.asin }),
    identity: { sourceAccount: FIX.acct, marketId: FIX.mkt, asin: FIX.asin, title: 'SYN Wireless Garden Lights, 12-pack warm white', imageUrl: null, imageState: 'missing', region: 'UK', regionState: 'resolved', shop: SHOP },
    windows: { yesterday: back(1, end), previousDay: win(addDays(end, -1), addDays(end, -1)), previousWeekSameDay: win(addDays(end, -7), addDays(end, -7)), d7: back(7, end), d14: back(14, end), d30: back(30, end), recent7: back(7, end), previous7: win(addDays(end, -13), addDays(end, -7)), earlier16: win(addDays(end, -29), addDays(end, -14)), trend30: back(30, end), adAttributionNote: 'n' },
    trend30: trend,
    performance: { d7: wm(back(7, end), m7), d14: wm(back(14, end), m14), d30: wm(back(30, end), m30), segments: { recent7: wm(back(7, end), m7), previous7: wm(win(addDays(end, -13), addDays(end, -7)), prev) }, comparisons: { previousDay: { baseline: wm(back(1, end), m7), changes: {} }, previousWeekSameDay: { baseline: wm(back(1, end), m7), changes: {} } } },
    findings: [
      { code: 'netLoss', group: 'profit', severity: 'critical', evidenceState: 'confirmedContribution', title: 'Net loss', detail: 'd', window: back(7, end), operands: [{ name: 'netProfit7', label: 'Net profit 7d', value: '-375.25', unit: 'money' }], threshold: 'netProfit < 0', caveat: null, action: { code: 'reviewProfitInputs', label: 'Review' }, drill: null, reasonCodes: [] },
      { code: 'negativeUnitEconomics', group: 'profit', severity: 'high', evidenceState: 'confirmedContribution', title: 'Negative avg', detail: 'd', window: back(7, end), operands: [{ name: 'netProfitPerUnit7', label: 'per unit', value: '-4.94', unit: 'money' }], threshold: 't', caveat: null, action: null, drill: null, reasonCodes: [] },
      { code: 'slowStock', group: 'turnover', severity: 'medium', evidenceState: 'confirmedContribution', title: 'Slow stock', detail: 'd', window: back(7, end), operands: [], threshold: null, caveat: null, action: null, drill: null, reasonCodes: [] },
      { code: 'clicksNoOrders', group: 'advertising', severity: 'medium', evidenceState: 'suspected', title: 'Clicks no orders', detail: 'd', window: back(7, end), operands: [], threshold: null, caveat: null, action: null, drill: drillTo('campaign', { campaignId: null }), reasonCodes: ['provisionalAttribution'] },
    ],
    profitBridge: bridge(), stock: stock(),
    advertising: { asinGrain: wm(back(7, end), metrics({ adSpend: '120.00', clicks: '410', adOrders: '3' })), segments: { recent7: wm(back(7, end), m7) }, trend: adTrend(), campaignRoots: roots(), provenance: 'p', caveat: 'c' },
  }
  if (diag !== undefined) out.profitDiagnosis = diag
  return out
}

const LEVEL_PARENT: Record<string, string> = { campaign: 'shop', adGroup: 'campaign', target: 'adGroup', searchTerm: 'target' }
const NEXT: Record<string, string | null> = { campaign: 'adGroup', adGroup: 'target', target: 'searchTerm', searchTerm: null }

/** One drill level (2 children). The next-level drill is built from the REQUESTED ids, so the parser's echo checks hold. */
export function advertisingReply(q: URLSearchParams): Json {
  const level = q.get('level') ?? 'campaign'
  const page = Number(q.get('page') ?? '1')
  const pageSize = Number(q.get('pageSize') ?? '50')
  const campaignId = q.get('campaignId') || null
  const adGroupId = q.get('adGroupId') || null
  const family = q.get('targetFamily') || null
  const targetId = q.get('targetId') || null
  const adType = q.get('adType') ?? 'all'
  const end = q.get('endDate') ?? FIX.end
  const winMetrics = (spend: string, orders: string, previousSpend: string | null): Json => {
    const m = (s: string, o: string): Json => metrics({ adSpend: s, adSales: o === '0' ? '0' : '90', clicks: '40', impressions: '900', adOrders: o }, { cpc: 0.4, ctr: 0.04, cvr: o === '0' ? 0 : 0.05 })
    const segments: Json = { recent7: wm(back(7, end), m(spend, orders)) }
    if (previousSpend !== null) segments.previous7 = wm(win(addDays(end, -13), addDays(end, -7)), m(previousSpend, '1'))
    return { d7: wm(back(7, end), m(spend, orders)), d14: wm(back(14, end), m(spend, orders)), d30: wm(back(30, end), m(spend, orders)), segments }
  }
  const child = (key: string, spend: string, orders: string, previousSpend: string | null, mixed: boolean): Json => {
    const id: Json = {
      level, key: `${level}:${key}`, sourceAccount: FIX.acct, marketId: FIX.mkt, adType: adType === 'all' ? 'SP' : adType, campaignId: level === 'campaign' ? key : campaignId, adGroupId: level === 'adGroup' ? key : adGroupId,
      targetFamily: level === 'target' || level === 'searchTerm' ? (family === 'productTarget' ? 'productTarget' : 'keyword') : null, targetId: null, keywordId: level === 'target' ? key : null, searchTerm: level === 'searchTerm' ? key : null, normalizedSearchTerm: null, reportKind: level, currency: 'GBP',
    }
    const next = NEXT[level] ?? null
    return {
      identity: id, labels: { campaignName: level === 'campaign' ? `SYN ${key}` : null, adGroupName: level === 'adGroup' ? `SYN group ${key}` : null, targetText: level === 'target' ? `syn keyword ${key}` : null, matchType: level === 'target' ? '1' : null, targetingType: null, origin: null, searchTerm: null },
      metrics: winMetrics(spend, orders, previousSpend), trend: adTrend(), association: association(mixed ? 'mixed' : 'exclusive', mixed ? [FIX.asin, 'B0OTHER001'] : [FIX.asin]), coverage: coverage('complete', 30),
      drill: next === null ? null : drillTo(next, { adType: id.adType, campaignId: id.campaignId, adGroupId: level === 'adGroup' ? key : adGroupId, targetFamily: level === 'target' ? 'keyword' : null, targetId: level === 'target' ? key : null }),
    }
  }
  const children = [child('a1', '48.30', '0', '30.00', false), child('a2', '12.00', '3', '15.00', level === 'adGroup')]
  const parentId: Json = { level: LEVEL_PARENT[level], key: `parent:${level}`, sourceAccount: FIX.acct, marketId: FIX.mkt, adType: adType === 'all' ? 'SP' : adType, campaignId, adGroupId, targetFamily: null, targetId: null, keywordId: null, searchTerm: null, normalizedSearchTerm: null, reportKind: null, currency: 'GBP' }
  return {
    ...envelope('advertising', q, { asin: FIX.asin, level, adType, campaignId, adGroupId, targetFamily: family, targetId, page, pageSize }),
    parent: { level: LEVEL_PARENT[level], identity: parentId, labels: { campaignName: null, adGroupName: null, targetText: null, matchType: null, targetingType: null, origin: null, searchTerm: null }, association: association('exclusive', [FIX.asin]), coverage: coverage('complete', 30), note: 'n' },
    children, page, pageSize, total: children.length, count: children.length,
    totals: { d7: wm(back(7, end), metrics({ adSpend: '60.30' })), d14: wm(back(14, end), metrics({ adSpend: '60.30' })), d30: wm(back(30, end), metrics({ adSpend: '60.30' })), additive: false, note: 'n' },
  }
}

/** Answers the three read-only routes the ASIN page uses; anything else (notably /dashboard) is a 404 (never requested by this page). */
export function routeReply(url: URL): { status: number; body: unknown } | null {
  const path = url.pathname.replace(/^.*\/api\/business-diagnostics/, '')
  if (path === '/options') return { status: 200, body: optionsReply() }
  if (path === '/asin') return { status: 200, body: asinReply(url.searchParams) }
  if (path === '/advertising') return { status: 200, body: advertisingReply(url.searchParams) }
  return null
}
