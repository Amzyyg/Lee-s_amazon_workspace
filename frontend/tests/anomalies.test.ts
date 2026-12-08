// Overview anomalies: adapter (strict contract parsing + request), URL codec, pure presentation helpers, i18n parity and the
// navigation entry. Offline: fetch is a stub, no browser, no network. SYNTHETIC values only (tests/anomalyFixtures.ts).
// Passing proves the frontend side of the written contract (docs/overview-anomalies.md), not that a backend serves it.
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { fetchAnomalies, parseAnomalyResponse } from '../src/api/anomalies'
import { ApiError } from '../src/api/http'
import { NAVIGATION } from '../src/config/navigation'
import { t } from '../src/i18n'
import { enAnomalies } from '../src/i18n/en.anomalies'
import { zhCNAnomalies } from '../src/i18n/zh-CN.anomalies'
import { ANOMALY_RULES } from '../src/types/anomalies'
import { anomaliesCodec, normalizeAsin, ruleFilters } from '../src/views/anomalies/anomaliesCodec'
import {
  campaignPlace,
  campaignPlaceText,
  cellText,
  cellView,
  compareDecimal,
  dayTrends,
  classifyError,
  coverageLabel,
  emptyKind,
  evaluationState,
  evidenceView,
  isZeroDecimal,
  legacyNoSalesProof,
  missingDatesText,
  presentError,
  proofGroups,
  reasonLabel,
  ruleLabel,
  ruleTone,
  ruleProofs,
  sellableView,
  sevenDates,
  splitByKind,
  streakText,
  streakView,
  trendLabel,
  unitsOn,
  windowFor,
} from '../src/views/anomalies/anomalyFormat'
import { groupItems } from '../src/components/shell/navGroups'
import { END, DAYS, baseQuery, campaignRowJson, dailyFrom, metricsJson, oldRuntimeCampaignJson, profitRowJson, responseJson, rowJson, tacosRowJson } from './anomalyFixtures'
import { jsonResponse, stubFetch } from './helpers'

const parse = (raw: unknown, query = baseQuery()) => parseAnomalyResponse(raw, query)
const invalid = (raw: unknown, query = baseQuery()): RegExp => {
  assert.throws(() => parse(raw, query), /Invalid response at/)
  return /Invalid response at/
}
/** Clones a plain JSON fixture so one test can break it without touching the others. */
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const param = (url: string, name: string): string | null => new URL(url, 'http://x').searchParams.get(name)

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

describe('anomalies adapter: accepted shapes', () => {
  it('parses a turnover response and keeps decimals as strings, nulls as nulls and an observed zero as "0"', () => {
    const out = parse(responseJson(baseQuery(), [rowJson()]))
    const row = out.rows[0]!
    assert.equal(out.endDate, END)
    assert.equal(out.windows.d7.start, '2026-10-24')
    assert.equal(out.windows.d14.start, '2026-10-17')
    assert.equal(row.available, '120')
    assert.equal(row.weightedDailyUnits, '1.25')
    assert.equal(row.sellableDays, '96')
    assert.equal(row.dailySales.length, 7)
    assert.equal(row.dailySales[0]!.units, '0', 'observed zero is kept as a string')
    assert.equal(row.dailySales[1]!.units, null, 'no record stays null')
    assert.equal(typeof row.metrics.impressions, 'object')
    assert.equal(row.metrics.impressions, null)
  })

  it('uses the confirmed rule counts from the whole cohort even on an empty filtered page', () => {
    const query = baseQuery({ rule: 'lowStock' })
    const counts = { all: 30, slowStock: 30, noSales4d: 30, lowStock: 0 }
    assert.deepEqual(parse(responseJson(query, [], { ruleMatchCounts: counts }), query).ruleMatchCounts, counts)
    assert.equal(parse(responseJson(query, []), query).ruleMatchCounts, null)
  })

  it('parses profit and advertising rows (campaign with original currency, ASIN with regional currency)', () => {
    const profit = parse(responseJson(baseQuery({ section: 'profit' }), [profitRowJson()]), baseQuery({ section: 'profit' }))
    assert.equal(profit.rows[0]!.periodDays, 7)
    assert.equal(profit.rows[0]!.previousNetMargin, '0.12')
    assert.equal(profit.rows[0]!.metrics.netProfit, '-12.50')

    const query = baseQuery({ section: 'advertising' })
    const ads = parse(responseJson(query, [campaignRowJson(), tacosRowJson()]), query)
    assert.equal(ads.rows[0]!.kind, 'campaign')
    assert.equal(ads.rows[0]!.campaign!.asins[0], 'SYNASIN001')
    assert.equal(ads.rows[0]!.currency, 'USD')
    assert.equal(ads.rows[0]!.metrics.cpa, null, 'zero-order CPA is undefined (null), never 0')
    assert.equal(ads.rows[1]!.currency, 'EUR')
    assert.equal(ads.rows[1]!.periodDays, 14)
  })

  it('accepts the infinite sellable-days state without a number and keeps unknown rule / reason codes', () => {
    const row = rowJson({
      sellableDays: null,
      sellableDaysState: 'infinite',
      ruleCodes: ['slowStock', 'SYN-NEW-RULE'],
      coverage: { state: 'partial', missingDates: ['2026-10-25'], reasonCodes: ['missingSalesDays', 'SYN-NEW-REASON'] },
    })
    const out = parse(responseJson(baseQuery(), [row], { completeness: 'partial', quality: { assessedCount: 1, unassessableCount: 1, reasons: ['SYN-NEW-REASON'] } }))
    assert.equal(out.rows[0]!.sellableDaysState, 'infinite')
    assert.equal(out.rows[0]!.sellableDays, null)
    assert.deepEqual(out.rows[0]!.ruleCodes, ['slowStock', 'SYN-NEW-RULE'])
    assert.deepEqual(out.rows[0]!.coverage.reasonCodes, ['missingSalesDays', 'SYN-NEW-REASON'])
    assert.deepEqual(out.quality.reasons, ['SYN-NEW-REASON'])
  })

  it('accepts an empty page and a streak capped at 14', () => {
    assert.equal(parse(responseJson(baseQuery(), [])).rows.length, 0)
    assert.equal(parse(responseJson(baseQuery(), [rowJson({ zeroSalesDays: 14 })])).rows[0]!.zeroSalesDays, 14)
  })
})

describe('anomalies adapter: rejected shapes (never silently defaulted)', () => {
  it('requires every top-level, row, metric, coverage and quality key', () => {
    for (const key of ['queryEcho', 'businessDate', 'endDate', 'stockAsOf', 'windows', 'total', 'completeness', 'quality', 'warnings', 'rows']) {
      const body = responseJson(baseQuery(), [rowJson()])
      delete body[key]
      invalid(body)
    }
    for (const key of ['key', 'kind', 'imageUrl', 'campaign', 'periodDays', 'currency', 'available', 'sellableDays', 'zeroSalesDays', 'previousNetMargin', 'coverage']) {
      const row = rowJson()
      delete row[key]
      invalid(responseJson(baseQuery(), [row]))
    }
    for (const key of Object.keys(metricsJson())) {
      const metrics = metricsJson()
      delete metrics[key]
      invalid(responseJson(baseQuery(), [rowJson({ metrics })]))
    }
    const body = responseJson(baseQuery(), [rowJson()])
    delete (body.quality as Record<string, unknown>).reasons
    invalid(body)
    invalid(responseJson(baseQuery(), [rowJson({ coverage: { state: 'complete', missingDates: [] } })]))
  })

  it('rejects malformed decimal strings, JSON numbers and Infinity for any money / ratio / quantity field', () => {
    for (const bad of ['1e3', 'NaN', 'Infinity', '1,000', ' 1', '', 5, true]) {
      invalid(responseJson(baseQuery(), [rowJson({ available: bad })]))
      invalid(responseJson(baseQuery(), [rowJson({ metrics: metricsJson({ netProfit: bad }) })]))
    }
    invalid(responseJson(baseQuery(), [rowJson({ dailySales: DAYS.map((date) => ({ date, units: 3 })) })]))
  })

  it('rejects a queryEcho that does not mirror the request', () => {
    const query = baseQuery({ region: 'UK', asin: 'SYNASIN', rule: 'slowStock', page: 2, pageSize: 25 })
    parse(responseJson(query, []), query)
    for (const wrong of [{ section: 'profit' }, { region: 'EU' }, { asin: 'OTHER' }, { rule: 'all' }, { page: 1 }, { pageSize: 50 }]) {
      invalid(responseJson({ ...query, ...wrong } as typeof query, []), query)
    }
  })

  it('rejects windows or dates that contradict the fixed endDate contract', () => {
    const body = responseJson(baseQuery(), [rowJson()])
    invalid({ ...body, windows: { d7: { start: '2026-10-25', end: END }, d14: { start: '2026-10-17', end: END } } })
    invalid({ ...body, windows: { d7: { start: '2026-10-24', end: END }, d14: { start: '2026-10-18', end: END } } })
    invalid({ ...body, endDate: '2026-13-40' })
    invalid({ ...body, businessDate: 'yesterday' })
    invalid({ ...body, stockAsOf: 5 })
  })

  it('rejects an inconsistent sellable-days state, an out-of-range streak and a wrong turnover grid', () => {
    invalid(responseJson(baseQuery(), [rowJson({ sellableDaysState: 'infinite', sellableDays: '96' })]))
    invalid(responseJson(baseQuery(), [rowJson({ sellableDaysState: 'finite', sellableDays: null })]))
    invalid(responseJson(baseQuery(), [rowJson({ sellableDaysState: 'unknown' })]))
    invalid(responseJson(baseQuery(), [rowJson({ zeroSalesDays: 15 })]))
    invalid(responseJson(baseQuery(), [rowJson({ zeroSalesDays: -1 })]))
    invalid(responseJson(baseQuery(), [rowJson({ dailySales: clone(rowJson().dailySales as unknown[]).slice(1) })]))
    invalid(responseJson(baseQuery(), [rowJson({ dailySales: DAYS.map((date, index) => ({ date: index === 3 ? '2026-10-20' : date, units: '1' })) })]))
    invalid(responseJson(baseQuery(), [rowJson({ periodDays: 7 })]))
  })

  it('rejects mismatching kind / campaign, missing periodDays outside turnover, unknown enums and bad counts', () => {
    const profit = baseQuery({ section: 'profit' })
    invalid(responseJson(profit, [profitRowJson({ periodDays: null })]), profit)
    invalid(responseJson(profit, [profitRowJson({ periodDays: 30 })]), profit)
    invalid(responseJson(profit, [campaignRowJson()]), profit)
    const ads = baseQuery({ section: 'advertising' })
    invalid(responseJson(ads, [campaignRowJson({ campaign: null })]), ads)
    invalid(responseJson(ads, [tacosRowJson({ campaign: { marketId: 'M', campaignId: 'C', adType: 'SP', name: null, asins: [] } })]), ads)
    invalid(responseJson(baseQuery(), [rowJson({ region: 'US' })]))
    invalid(responseJson(baseQuery(), [rowJson({ coverage: { state: 'ok', missingDates: [], reasonCodes: [] } })]))
    invalid(responseJson(baseQuery(), [], { completeness: 'maybe' }))
    invalid(responseJson(baseQuery(), [], { total: -1 }))
    invalid(responseJson(baseQuery(), [rowJson()], { total: 0 }))
    invalid(responseJson(baseQuery(), [rowJson()], { quality: { assessedCount: -1, unassessableCount: 0, reasons: [] } }))
    invalid(responseJson(baseQuery(), [rowJson(), rowJson()], { total: 2 }), baseQuery())
  })

  it('rejects more rows than the page size', () => {
    const query = baseQuery({ pageSize: 25 })
    const rows = Array.from({ length: 26 }, (_, index) => rowJson({ key: `SYN-${index}` }))
    invalid(responseJson(query, rows, { total: 26 }), query)
  })
})

describe('anomalies adapter: request', () => {
  it('sends one GET with the fixed query parameters and parses the answer', async () => {
    const query = baseQuery({ section: 'profit', region: 'UK', asin: 'SYNASIN', rule: 'netLoss', page: 2, pageSize: 25 })
    const stub = stubFetch(() => jsonResponse(responseJson(query, [profitRowJson()], { total: 26 })))
    restore = stub.restore
    const out = await fetchAnomalies(query, new AbortController().signal)
    assert.equal(stub.calls.length, 1)
    const call = stub.calls[0]!
    assert.equal(call.method, 'GET')
    assert.equal(new URL(call.url, 'http://x').pathname, '/api/overview/anomalies')
    assert.equal(param(call.url, 'section'), 'profit')
    assert.equal(param(call.url, 'region'), 'UK')
    assert.equal(param(call.url, 'asin'), 'SYNASIN')
    assert.equal(param(call.url, 'rule'), 'netLoss')
    assert.equal(param(call.url, 'page'), '2')
    assert.equal(param(call.url, 'pageSize'), '25')
    assert.equal(out.total, 26)
  })

  it('omits an empty ASIN filter (matches all) and never sends a body', async () => {
    const stub = stubFetch(() => jsonResponse(responseJson(baseQuery(), [])))
    restore = stub.restore
    await fetchAnomalies(baseQuery(), new AbortController().signal)
    assert.equal(param(stub.calls[0]!.url, 'asin'), null)
    assert.equal(stub.calls[0]!.body, undefined)
  })

  it('aborts in flight (kind aborted) and surfaces an invalid shape as an invalid error', async () => {
    const stub = stubFetch(() => new Promise<Response>(() => undefined))
    restore = stub.restore
    const controller = new AbortController()
    const pending = fetchAnomalies(baseQuery(), controller.signal)
    controller.abort()
    await assert.rejects(() => pending, (error) => error instanceof ApiError && error.kind === 'aborted')
    stub.restore()
    const bad = stubFetch(() => jsonResponse({ rows: [] }))
    restore = bad.restore
    await assert.rejects(() => fetchAnomalies(baseQuery(), new AbortController().signal), (error) => error instanceof ApiError && error.kind === 'invalid')
  })

  it('maps HTTP failures to typed errors: 400 {title,detail}, 404 (old runtime), 503, 500', async () => {
    const cases: Array<[number, unknown]> = [
      [400, { title: 'SYN bad request', detail: 'SYN detail text' }],
      [404, { title: 'Not Found' }],
      [503, { title: 'Unavailable', unavailableReason: 'SYN reason' }],
      [500, { title: 'Server' }],
    ]
    const seen: ApiError[] = []
    for (const [status, body] of cases) {
      const stub = stubFetch(() => jsonResponse(body, status))
      restore = stub.restore
      try {
        await fetchAnomalies(baseQuery(), new AbortController().signal)
        assert.fail('expected an error')
      } catch (error) {
        assert.ok(error instanceof ApiError)
        seen.push(error)
      }
      stub.restore()
    }
    assert.deepEqual(seen.map((error) => classifyError(error)), ['badQuery', 'endpointMissing', 'unavailable', 'other'])
    assert.equal(seen[0]!.detail, 'SYN detail text')
    assert.equal(seen[2]!.reason, 'SYN reason')
  })
})

describe('anomalies error presentation', () => {
  it('presents a missing route as "not available yet" with the fixed localized explanation (no raw server text)', () => {
    const shown = presentError(new ApiError('http', 'HTTP 404', 404, 'Not Found', 'Not Found'))
    assert.equal(shown.kind, 'unavailable')
    assert.equal(shown.reason, t('anomalies.error.endpointMissing'))
    assert.ok(!String(shown.reason).includes('Not Found'))
    assert.equal(presentError(new ApiError('http', 'HTTP 405', 405)).kind, 'unavailable')
  })

  it('keeps a backend reason for 501 / 503, explains a 400 and leaves network / timeout / invalid errors retryable as they are', () => {
    assert.equal(presentError(new ApiError('unavailable', 'x', 503, 'SYN reason')).reason, 'SYN reason')
    assert.equal(presentError(new ApiError('unavailable', 'x', 503)).reason, t('anomalies.error.unavailable'))
    const bad = presentError(new ApiError('http', 'HTTP 400', 400, 'SYN title', 'SYN title', 'SYN detail'))
    assert.equal(bad.kind, 'http')
    assert.ok(String(bad.reason).includes(t('anomalies.error.badQuery')) && String(bad.reason).includes('SYN detail'))
    for (const kind of ['network', 'timeout', 'invalid'] as const) {
      const error = new ApiError(kind, 'SYN message')
      assert.equal(presentError(error), error)
    }
    const server = new ApiError('http', 'HTTP 500', 500)
    assert.equal(presentError(server), server)
  })
})

describe('anomalies URL codec', () => {
  it('defaults every field and keeps defaults out of the URL', () => {
    const defaults = anomaliesCodec.defaults()
    assert.deepEqual(defaults, baseQuery())
    const encoded = anomaliesCodec.encode(defaults) as Record<string, unknown>
    assert.ok(Object.values(encoded).every((value) => value === undefined))
    assert.deepEqual(anomaliesCodec.decode({}), defaults)
  })

  it('round-trips a full query and normalizes the ASIN to trimmed upper case (max 50)', () => {
    const decoded = anomaliesCodec.decode({ tab: 'advertising', region: 'EU', asin: '  b0abc  ', rule: 'highTacos', page: '3', size: '100' })
    assert.deepEqual(decoded, { section: 'advertising', region: 'EU', asin: 'B0ABC', rule: 'highTacos', page: 3, pageSize: 100 })
    const encoded = anomaliesCodec.encode(decoded) as Record<string, string>
    assert.deepEqual(encoded, { tab: 'advertising', region: 'EU', asin: 'B0ABC', rule: 'highTacos', page: '3', size: '100' })
    assert.equal(anomaliesCodec.decode({ asin: 'x'.repeat(80) }).asin.length, 50)
    assert.equal(normalizeAsin(' b0 '), 'B0')
  })

  it('falls back for unknown tabs, regions, page sizes, pages and for a rule that does not apply to the tab', () => {
    assert.equal(anomaliesCodec.decode({ tab: 'nope' }).section, 'turnover')
    assert.equal(anomaliesCodec.decode({ region: 'US' }).region, 'all')
    assert.equal(anomaliesCodec.decode({ size: '37' }).pageSize, 50)
    assert.equal(anomaliesCodec.decode({ page: '0' }).page, 1)
    assert.equal(anomaliesCodec.decode({ page: 'x' }).page, 1)
    assert.equal(anomaliesCodec.decode({ tab: 'profit', rule: 'slowStock' }).rule, 'all')
    assert.equal(anomaliesCodec.decode({ tab: 'turnover', rule: 'slowStock' }).rule, 'slowStock')
  })

  it('offers exactly the applicable rules per tab, "all" first, in contract order', () => {
    assert.deepEqual(ruleFilters('turnover'), ['all', 'slowStock', 'noSales4d', 'lowStock'])
    assert.deepEqual(ruleFilters('profit'), ['all', 'netLoss', 'lowNetMargin', 'marginDrop'])
    assert.deepEqual(ruleFilters('advertising'), ['all', 'clicksNoOrders', 'zeroOrderWatch', 'lowCvr', 'highCpa', 'highTacos'])
    assert.deepEqual(Object.keys(ANOMALY_RULES), ['turnover', 'profit', 'advertising'])
  })

  it('blocks an over-long ASIN draft and applying a draft resets to page 1 with a normalized ASIN', () => {
    assert.equal(anomaliesCodec.validate(baseQuery({ asin: 'A'.repeat(50) })).length, 0)
    assert.equal(anomaliesCodec.validate(baseQuery({ asin: 'A'.repeat(51) })).length, 1)
    assert.deepEqual(anomaliesCodec.onApply!(baseQuery({ asin: ' b0x ', page: 4 })), baseQuery({ asin: 'B0X', page: 1 }))
  })
})

describe('anomalies presentation helpers', () => {
  it('keeps an observed zero distinct from no data and formats through the project utilities', () => {
    assert.deepEqual(cellView(null, 'decimal'), { kind: 'missing' })
    assert.deepEqual(cellView('0', 'decimal'), { kind: 'zero', text: '0' })
    assert.deepEqual(cellView('0.00', 'currency'), { kind: 'zero', text: '0.00' })
    assert.deepEqual(cellView('-0.000', 'decimal').kind, 'zero')
    assert.deepEqual(cellView('-12.5', 'currency'), { kind: 'value', text: '-12.50', negative: true })
    assert.deepEqual(cellView('0.0291666', 'percent'), { kind: 'value', text: '2.92%', negative: false })
    assert.equal(cellText('1200', 'integer'), '1,200')
    assert.equal(cellText(null, 'integer'), null)
    assert.ok(isZeroDecimal('0') && isZeroDecimal('-0.00') && !isZeroDecimal('0.01') && !isZeroDecimal('10'))
  })

  it('tells finite, infinite and missing sellable days apart', () => {
    assert.deepEqual(sellableView({ sellableDays: '96', sellableDaysState: 'finite' }), { kind: 'finite', text: '96.00' })
    assert.deepEqual(sellableView({ sellableDays: null, sellableDaysState: 'infinite' }), { kind: 'infinite' })
    assert.deepEqual(sellableView({ sellableDays: null, sellableDaysState: 'missing' }), { kind: 'missing' })
  })

  it('shows a zero-sales streak and marks 14 as capped, null as no data', () => {
    assert.deepEqual(streakView(null), { kind: 'missing' })
    assert.deepEqual(streakView(0), { kind: 'days', days: 0, capped: false })
    assert.deepEqual(streakView(13), { kind: 'days', days: 13, capped: false })
    assert.deepEqual(streakView(14), { kind: 'days', days: 14, capped: true })
    assert.equal(streakText(streakView(4)), t('anomalies.streak.days', { days: 4 }))
    assert.equal(streakText(streakView(14)), t('anomalies.streak.capped', { days: 14 }))
    assert.equal(streakText(streakView(null)), null)
  })

  it('derives the seven dated columns from the server end date and treats an absent date as no data', () => {
    assert.deepEqual(sevenDates(END), DAYS)
    const row = { dailySales: [{ date: '2026-10-30', units: '0' }, { date: '2026-10-29', units: null }] }
    assert.equal(unitsOn(row, '2026-10-30'), '0')
    assert.equal(unitsOn(row, '2026-10-29'), null)
    assert.equal(unitsOn(row, '2026-10-28'), null)
  })

  it('resolves the d7 / d14 window of a row from the response', () => {
    const windows = { d7: { start: '2026-10-24', end: END }, d14: { start: '2026-10-17', end: END } }
    assert.deepEqual(windowFor({ windows }, 7), windows.d7)
    assert.deepEqual(windowFor({ windows }, 14), windows.d14)
    assert.equal(windowFor({ windows }, null), null)
  })

  it('never reports a clean evaluation when the quality block or completeness says otherwise', () => {
    const clean = { completeness: 'complete' as const, quality: { assessedCount: 5, unassessableCount: 0, reasons: [] } }
    assert.equal(evaluationState(clean), 'complete')
    assert.equal(evaluationState({ ...clean, completeness: 'partial' }), 'partial')
    assert.equal(evaluationState({ ...clean, completeness: 'unavailable' }), 'unavailable')
    assert.equal(evaluationState({ ...clean, quality: { assessedCount: 5, unassessableCount: 1, reasons: [] } }), 'partial', 'complete + unassessable is partial')
    assert.equal(evaluationState({ ...clean, quality: { assessedCount: 5, unassessableCount: 0, reasons: ['missingFx'] } }), 'partial')
  })

  it('says "no alerts" only for a complete evaluation of assessed items', () => {
    const quality = (assessedCount: number, unassessableCount = 0) => ({ assessedCount, unassessableCount, reasons: [] as string[] })
    assert.equal(emptyKind({ completeness: 'complete', quality: quality(7) }), 'none')
    assert.equal(emptyKind({ completeness: 'complete', quality: quality(0) }), 'noItems')
    assert.equal(emptyKind({ completeness: 'complete', quality: quality(7, 2) }), 'incomplete')
    assert.equal(emptyKind({ completeness: 'partial', quality: quality(7) }), 'incomplete')
    assert.equal(emptyKind({ completeness: 'partial', quality: quality(0) }), 'incomplete')
    assert.equal(emptyKind({ completeness: 'unavailable', quality: quality(0) }), 'unavailable')
  })

  it('localizes known rule / reason codes and keeps unknown ones visible as raw text', () => {
    assert.equal(ruleLabel('lowStock'), t('anomalies.rule.lowStock'))
    assert.equal(ruleLabel('SYN-NEW-RULE'), 'SYN-NEW-RULE')
    assert.equal(reasonLabel('missingFx'), t('anomalies.reason.missingFx'))
    assert.equal(reasonLabel('SYN-NEW-REASON'), 'SYN-NEW-REASON')
    for (const code of Object.values(ANOMALY_RULES).flat()) assert.notEqual(ruleLabel(code), code, `${code} has a label`)
    assert.equal(coverageLabel('partial'), t('anomalies.coverage.partial'))
  })

  it('lists missing dates compactly and splits advertising rows by kind', () => {
    assert.equal(missingDatesText([]), '')
    assert.equal(missingDatesText(['2026-10-25', '2026-10-26']), '10-25, 10-26')
    assert.ok(missingDatesText(['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28']).includes(t('anomalies.coverage.more', { count: 2 })))
    const out = parse(responseJson(baseQuery({ section: 'advertising' }), [campaignRowJson(), tacosRowJson()]), baseQuery({ section: 'advertising' }))
    const split = splitByKind(out.rows)
    assert.equal(split.campaign.length, 1)
    assert.equal(split.asin.length, 1)
  })
})

describe('anomalies i18n and navigation', () => {
  it('has identical English and Chinese key sets with the same placeholders', () => {
    const en = enAnomalies as Record<string, string>
    const zh = zhCNAnomalies as Record<string, string>
    assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
    const placeholders = (text: string): string[] => (text.match(/\{\w+\}/g) ?? []).sort()
    for (const key of Object.keys(en)) {
      assert.ok(en[key]!.trim() !== '' && zh[key]!.trim() !== '', `${key} is not empty`)
      assert.deepEqual(placeholders(zh[key]!), placeholders(en[key]!), `${key} placeholders`)
    }
  })

  it('titles the Overview entry "异常" and keeps the existing Overview text', () => {
    assert.equal(t('nav.anomalies'), '异常')
    assert.equal(t('anomalies.title'), '异常')
    assert.equal(t('nav.overview'), '总览')
  })

  it('keeps /overview/anomalies in Overview after Overview and Products and as a shortcut in Operations, with no standalone group', () => {
    const overview = NAVIGATION.find((group) => group.labelKey === 'nav.group.overview')
    assert.ok(overview)
    assert.notEqual(overview.standalone, true)
    // Exact current order: the redesign added the product workspace (/overview/products) between Overview and Anomalies.
    assert.deepEqual(groupItems(overview).map((item) => item.routeName), ['overview', 'products', 'overview-anomalies'])
    const operations = NAVIGATION.find((group) => group.labelKey === 'nav.group.operations')!
    assert.ok(groupItems(operations).some((item) => item.routeName === 'overview-anomalies'), 'legitimate duplicate shortcut')
    assert.equal(NAVIGATION[0], overview, 'Overview stays the first group')
    assert.equal(NAVIGATION.filter((group) => group.standalone).length, 0)
  })
})

describe('anomalies refinement: additive DTO fields', () => {
  it('reads the additive campaign labels and ruleCoverage when present', () => {
    const query = baseQuery({ section: 'advertising' })
    const ruleCoverage = [{ ruleCode: 'noSales4d', state: 'complete', missingDates: [], reasonCodes: [] }]
    const out = parse(responseJson(query, [campaignRowJson({ ruleCoverage })]), query)
    const row = out.rows[0]!
    assert.equal(row.campaign!.shopName, 'SYN Shop')
    assert.equal(row.campaign!.siteCode, 'DE')
    assert.equal(row.campaign!.siteName, 'Germany')
    assert.equal(row.campaign!.marketName, 'SYN Market DE')
    assert.deepEqual(row.ruleCoverage, ruleCoverage)
  })

  it('accepts an old runtime without any additive field as null (no default, no guessed label)', () => {
    const query = baseQuery({ section: 'advertising' })
    const out = parse(responseJson(query, [campaignRowJson({ campaign: oldRuntimeCampaignJson() })]), query)
    const campaign = out.rows[0]!.campaign!
    assert.deepEqual([campaign.shopName, campaign.siteCode, campaign.siteName, campaign.marketName], [null, null, null, null])
    assert.equal(campaign.campaignId, 'SYN-C1', 'the technical identity is kept internally')
    assert.equal(out.rows[0]!.sourceAccount, 'SYN-ACC')
    assert.equal(out.rows[0]!.ruleCoverage, null)
    assert.equal(parse(responseJson(baseQuery(), [rowJson({ ruleCoverage: null })])).rows[0]!.ruleCoverage, null)
  })

  it('reads additive campaign products (one per ASIN) and treats an absent list as empty', () => {
    const query = baseQuery({ section: 'advertising' })
    const products = [{ asin: 'SYNASIN001', imageUrl: 'https://img.example.invalid/a.jpg', title: 'Synthetic title' }]
    const withProducts = parse(responseJson(query, [campaignRowJson({ campaign: { ...oldRuntimeCampaignJson(), products } })]), query)
    assert.deepEqual(withProducts.rows[0]!.campaign!.products, products)
    assert.deepEqual(withProducts.rows[0]!.campaign!.asins, ['SYNASIN001'], 'the ASIN list is unchanged')
    const partial = parse(responseJson(query, [campaignRowJson({ campaign: { ...oldRuntimeCampaignJson(), products: [{ asin: 'SYNASIN001' }] } })]), query)
    assert.deepEqual(partial.rows[0]!.campaign!.products, [{ asin: 'SYNASIN001', imageUrl: null, title: null }])
    const old = parse(responseJson(query, [campaignRowJson({ campaign: oldRuntimeCampaignJson() })]), query)
    assert.deepEqual(old.rows[0]!.campaign!.products, [])
    invalid(responseJson(query, [campaignRowJson({ campaign: { ...oldRuntimeCampaignJson(), products: [{ imageUrl: null }] } })]), query)
  })

  it('labels the zero-order watch rule with a lower-severity info tone and groups identical proofs', () => {
    assert.notEqual(ruleLabel('zeroOrderWatch'), 'zeroOrderWatch')
    assert.equal(ruleTone('zeroOrderWatch'), 'info')
    assert.equal(ruleTone('clicksNoOrders'), 'danger')
    const proof = (ruleCode: string, state: 'complete' | 'partial') => ({ ruleCode, state, missingDates: [], reasonCodes: [], source: 'backend' as const })
    assert.equal(proofGroups([proof('clicksNoOrders', 'complete'), proof('lowCvr', 'complete')]).length, 1)
    assert.deepEqual(proofGroups([proof('clicksNoOrders', 'complete'), proof('lowCvr', 'partial')]).map((group) => group.ruleCodes), [['clicksNoOrders'], ['lowCvr']])
  })

  it('rejects a malformed additive value instead of silently dropping it', () => {
    const query = baseQuery({ section: 'advertising' })
    invalid(responseJson(query, [campaignRowJson({ campaign: { ...oldRuntimeCampaignJson(), shopName: 5 } })]), query)
    invalid(responseJson(baseQuery(), [rowJson({ ruleCoverage: [{ ruleCode: 'noSales4d', state: 'ok', missingDates: [], reasonCodes: [] }] })]))
    invalid(responseJson(baseQuery(), [rowJson({ ruleCoverage: [{ ruleCode: 'noSales4d', state: 'complete', missingDates: ['x'], reasonCodes: [] }] })]))
    invalid(responseJson(baseQuery(), [rowJson({ ruleCoverage: [{ ruleCode: 'noSales4d' }] })]))
    invalid(responseJson(baseQuery(), [rowJson({ ruleCoverage: 'complete' })]))
  })
})

describe('anomalies refinement: exact decimal comparison and daily colours', () => {
  it('compares decimal strings exactly (no floating point, sign, padding, length)', () => {
    assert.equal(compareDecimal('2', '0'), 1)
    assert.equal(compareDecimal('1', '4'), -1)
    assert.equal(compareDecimal('3', '3.000'), 0)
    assert.equal(compareDecimal('0.10', '0.1'), 0)
    assert.equal(compareDecimal('0.3', '0.30000000000000001'), -1, 'beyond double precision')
    assert.equal(compareDecimal('9007199254740993', '9007199254740992'), 1, 'beyond 2^53')
    assert.equal(compareDecimal('10', '9'), 1)
    assert.equal(compareDecimal('-1', '1'), -1)
    assert.equal(compareDecimal('-2', '-1'), -1)
    assert.equal(compareDecimal('-0.00', '0'), 0)
    assert.equal(compareDecimal('007', '7'), 0)
  })

  it('colours the user example 3,0,2,4,1,0,0 as neutral, red, green, green, orange, red, red', () => {
    const row = { dailySales: dailyFrom(['3', '0', '2', '4', '1', '0', '0']) }
    assert.deepEqual(dayTrends(row, DAYS), ['first', 'zero', 'up', 'up', 'down', 'zero', 'zero'])
  })

  it('treats equal days as neutral, keeps decimals exact and never compares across a missing day', () => {
    assert.deepEqual(dayTrends({ dailySales: dailyFrom(['5', '5.0', '5.10', '5.1', '12', '9', '10']) }, DAYS), ['first', 'same', 'up', 'same', 'up', 'down', 'up'])
    // a missing day is unknown (never zero) and the day after it has no previous known day: neutral, not compared
    assert.deepEqual(dayTrends({ dailySales: dailyFrom(['1', null, '7', '8', null, null, '2']) }, DAYS), ['first', 'missing', 'noPrevious', 'up', 'missing', 'missing', 'noPrevious'])
    // zero is always red; the first non-zero day after zero(s) is still compared with the previous calendar day (not neutral)
    assert.deepEqual(dayTrends({ dailySales: dailyFrom(['0', '0', '4', '0', null, '0', '3']) }, DAYS), ['zero', 'zero', 'up', 'zero', 'missing', 'zero', 'up'])
    assert.deepEqual(dayTrends({ dailySales: dailyFrom(['0.00', '-0', '1', '0', '1', '0', '2']) }, DAYS), ['zero', 'zero', 'up', 'zero', 'up', 'zero', 'up'])
    assert.deepEqual(dayTrends({ dailySales: dailyFrom(['0', '0', '5', null, null, null, null]) }, DAYS.slice(0, 3)), ['zero', 'zero', 'up'])
    // only the first calendar day of the grid is neutral; a missing first day leaves the next sales day with no previous day
    assert.deepEqual(dayTrends({ dailySales: dailyFrom([null, '5', '5', '0', '0', '0', '0']) }, DAYS), ['missing', 'noPrevious', 'same', 'zero', 'zero', 'zero', 'zero'])
    assert.deepEqual(dayTrends({ dailySales: dailyFrom(['0', '5', '0', '0', '0', '0', '0']) }, DAYS)[1], 'up')
    assert.deepEqual(dayTrends({ dailySales: [] }, DAYS), Array.from({ length: 7 }, () => 'missing'))
  })

  it('has a plain-language label for every coloured direction', () => {
    for (const trend of ['zero', 'first', 'up', 'down', 'same', 'noPrevious'] as const) assert.ok(trendLabel(trend).length > 3, trend)
    assert.equal(trendLabel('zero'), t('anomalies.trend.zero'))
  })
})

describe('anomalies refinement: campaign shop / site labels', () => {
  const campaign = (over: Record<string, string | null> = {}) => ({ shopName: null, siteCode: null, siteName: null, marketName: null, ...over })

  it('uses only the backend labels and never an ID', () => {
    const place = campaignPlace(campaign({ shopName: 'AZ01EU', siteCode: 'DE', siteName: 'Germany', marketName: 'Amazon.de' }))
    assert.deepEqual([place.shop, place.site], ['AZ01EU', 'Germany (DE)'])
    assert.equal(campaignPlaceText(place), 'AZ01EU · Germany (DE)')
    assert.equal(campaignPlace(campaign({ siteCode: 'DE' })).site, 'DE')
    assert.equal(campaignPlace(campaign({ marketName: 'Amazon.de' })).site, 'Amazon.de')
    assert.equal(campaignPlace(campaign({ siteName: 'DE', siteCode: 'de' })).site, 'DE')
  })

  it('says the shop / site is unavailable (old runtime or partial answer) instead of showing a raw ID', () => {
    assert.equal(campaignPlaceText(campaignPlace(campaign())), t('anomalies.row.shopSiteUnavailable'))
    assert.equal(campaignPlaceText(campaignPlace(campaign({ shopName: '  ' }))), t('anomalies.row.shopSiteUnavailable'))
    assert.equal(campaignPlaceText(campaignPlace(campaign({ shopName: 'AZ01EU' }))), `AZ01EU · ${t('anomalies.row.siteUnavailable')}`)
    assert.equal(campaignPlaceText(campaignPlace(campaign({ siteName: 'Germany' }))), `${t('anomalies.row.shopUnavailable')} · Germany`)
  })
})

describe('anomalies refinement: evidence of triggered rules', () => {
  const partial = { state: 'partial' as const, missingDates: ['2026-10-17', '2026-10-18'], reasonCodes: ['missingSalesDays'] }
  /** The confirmed old-runtime row: 36 available, 1,1,0,0,0,0,0, only noSales4d, no weighted demand, partial 14-day coverage. */
  const legacy = (over: Record<string, unknown> = {}) =>
    parse(
      responseJson(baseQuery(), [
        rowJson({
          ruleCodes: ['noSales4d'],
          available: '36',
          weightedDailyUnits: null,
          sellableDays: null,
          sellableDaysState: 'missing',
          zeroSalesDays: 5,
          dailySales: dailyFrom(['1', '1', '0', '0', '0', '0', '0']),
          coverage: partial,
          ...over,
        }),
      ]),
    ).rows[0]!

  it('proves noSales4d from explicit latest-4 zero days and stock above 10 for an old runtime, keeping the other gap separate', () => {
    const row = legacy()
    assert.equal(legacyNoSalesProof(row, END), true)
    assert.deepEqual(ruleProofs(row, END).map((proof) => [proof.ruleCode, proof.state, proof.source, proof.missingDates.length]), [['noSales4d', 'complete', 'derived', 0]])
    const view = evidenceView(row, END, true)
    assert.equal(view.stockDaysUnavailable, true, 'weighted stock days could not be computed')
    assert.equal(view.fullEvidence, true, 'the older missing dates stay available in the collapsed full evidence')
    assert.equal(view.rowOnly, false)
  })

  it('does not derive a proof from a missing day, a short zero run, or stock that is not above 10', () => {
    assert.equal(legacyNoSalesProof(legacy({ dailySales: dailyFrom(['1', '1', '0', null, '0', '0', '0']) }), END), false, 'a null is never a zero')
    assert.equal(legacyNoSalesProof(legacy({ dailySales: dailyFrom(['1', '1', '1', '0', '0', '0', '2']) }), END), false)
    assert.equal(legacyNoSalesProof(legacy({ dailySales: dailyFrom(['1', '1', '0', '0', '0', '0', '0.5']) }), END), false)
    assert.equal(legacyNoSalesProof(legacy({ available: '10' }), END), false)
    assert.equal(legacyNoSalesProof(legacy({ available: null }), END), false)
    for (const over of [{ dailySales: dailyFrom(['1', '1', '0', null, '0', '0', '0']) }, { available: '10' }]) {
      const row = legacy(over)
      const proof = ruleProofs(row, END)[0]!
      assert.equal(proof.source, 'row', 'falls back to the honest row coverage')
      assert.equal(proof.state, 'partial')
      assert.deepEqual(proof.missingDates, partial.missingDates)
      assert.equal(evidenceView(row, END, true).rowOnly, true)
    }
  })

  it('never derives a proof for other rules, and never overrides a backend that reports ruleCoverage', () => {
    assert.equal(ruleProofs(legacy({ ruleCodes: ['slowStock'] }), END)[0]!.source, 'row')
    const backend = legacy({ ruleCoverage: [{ ruleCode: 'noSales4d', state: 'partial', missingDates: ['2026-10-29'], reasonCodes: ['missingSalesDays'] }] })
    const proof = ruleProofs(backend, END)[0]!
    assert.deepEqual([proof.source, proof.state, proof.missingDates], ['backend', 'partial', ['2026-10-29']])
    // a rule the backend did not cover is not invented either
    assert.equal(ruleProofs(legacy({ ruleCodes: ['noSales4d', 'lowStock'], ruleCoverage: [{ ruleCode: 'noSales4d', state: 'complete', missingDates: [], reasonCodes: [] }] }), END)[1]!.source, 'row')
  })

  it('shows the stock-days hint only when weighted demand is missing', () => {
    assert.equal(evidenceView(legacy({ weightedDailyUnits: '1.25', sellableDays: '96', sellableDaysState: 'finite' }), END, true).stockDaysUnavailable, false)
    assert.equal(evidenceView(legacy(), END, false).stockDaysUnavailable, false, 'only the turnover table has stock days')
  })

  it('answers an empty result without assessed items as "nothing could be assessed", not as healthy', () => {
    const quality = (assessedCount: number, unassessableCount: number) => ({ assessedCount, unassessableCount, reasons: ['missingSalesDays'] })
    assert.equal(emptyKind({ completeness: 'partial', quality: quality(0, 554) }), 'unassessable')
    assert.equal(emptyKind({ completeness: 'complete', quality: quality(0, 554) }), 'unassessable')
    assert.equal(emptyKind({ completeness: 'partial', quality: quality(3, 554) }), 'incomplete')
    assert.equal(emptyKind({ completeness: 'unavailable', quality: quality(0, 554) }), 'unavailable')
  })
})
