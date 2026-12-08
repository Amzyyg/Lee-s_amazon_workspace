// Independent ASIN diagnostics page (F1-F6): route/tab identity, contract additions (profitDiagnosis, stock aging), the four KPI
// cards, the loss-diagnosis view model, aging bars, advertising priority objects and the page wiring. Payloads are SYNTHETIC
// (business-diagnostics-asin-fixtures.ts). No network, no browser: passing tests do NOT prove visual layout or real API readiness.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, it } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { parseDiagnosticsAsin, parseDiagnosticsAdvertising, campaignLevelQuery } from '../src/api/businessDiagnostics'
import { ValidationError } from '../src/api/validate'
import PageTabs from '../src/components/shell/PageTabs.vue'
import { t } from '../src/i18n'
import { enDiagnostics } from '../src/i18n/en.diagnostics'
import { zhCNDiagnostics } from '../src/i18n/zh-CN.diagnostics'
import { usePageTabsStore } from '../src/stores/pageTabs'
import type { DiagnosticsAsinQuery } from '../src/types/businessDiagnostics'
import BdAsinKpis from '../src/views/diagnostics/BdAsinKpis.vue'
import BdLossDiagnosis from '../src/views/diagnostics/BdLossDiagnosis.vue'
import BdStockPanel from '../src/views/diagnostics/BdStockPanel.vue'
import { buildAgingView, buildAsinKpis, buildLossDiagnosis, convention, priorSevenCompare, priorityChildren, priorityRoots } from '../src/views/diagnostics/asinDiagnosis'
import { ASIN_ROUTE_NAME, asinPageLocation, cockpitLocation, legacyAsinRedirect, readAsinPageParams } from '../src/views/diagnostics/asinRoute'
import { fmtPct, reasonText, shanghaiDate } from '../src/views/diagnostics/diagnosticsFormat'
import { FIX, advertisingReply, asinReply, routeReply, setVariant, type AsinVariant } from './business-diagnostics-asin-fixtures'

const SCOPE: DiagnosticsAsinQuery = { sourceAccount: FIX.acct, marketId: FIX.mkt, endDate: null, displayCurrency: 'CNY', asin: FIX.asin }
const src = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
const load = (variant: AsinVariant = 'beforeAds', mutate?: (raw: Record<string, any>) => void) => {
  setVariant(variant)
  const raw = asinReply(new URLSearchParams({ displayCurrency: 'CNY' })) as Record<string, any>
  mutate?.(raw)
  return parseDiagnosticsAsin(raw, SCOPE)
}
const throwsValidation = (fn: () => unknown, path: RegExp): void => assert.throws(fn, (error: unknown) => error instanceof ValidationError && path.test(error.message))

beforeEach(() => setVariant('beforeAds'))

describe('ASIN page: route identity, legacy redirect and shell tab', () => {
  it('builds the page location from the exact shop + ASIN and omits default date/currency', () => {
    const loc = asinPageLocation({ sourceAccount: 'a', marketId: '49', asin: ' b0dhn79dmw ', endDate: null, displayCurrency: 'original' }) as { name: string; params: Record<string, string>; query: Record<string, string> }
    assert.equal(loc.name, ASIN_ROUTE_NAME)
    assert.deepEqual(loc.params, { asin: 'B0DHN79DMW' })
    assert.deepEqual(loc.query, { acct: 'a', mkt: '49' })
    const full = asinPageLocation({ sourceAccount: 'a', marketId: '49', asin: 'B0A', endDate: '2026-11-15', displayCurrency: 'CNY' }) as { query: Record<string, string> }
    assert.deepEqual(full.query, { acct: 'a', mkt: '49', end: '2026-11-15', cur: 'CNY' })
    assert.deepEqual(cockpitLocation({ sourceAccount: 'a', marketId: '49', endDate: '2026-11-15', displayCurrency: 'CNY' }), { name: 'business-diagnostics', query: { acct: 'a', mkt: '49', end: '2026-11-15', cur: 'CNY' } })
  })

  it('redirects only an old link that names account + market + a plausible ASIN; end/cur pass through untouched', () => {
    const hit = legacyAsinRedirect({ acct: 'a', mkt: '49', asin: 'b0x', end: '2026-11-15', cur: 'CNY' }) as { name: string; params: Record<string, string>; query: Record<string, string>; replace: boolean }
    assert.equal(hit.name, ASIN_ROUTE_NAME)
    assert.deepEqual(hit.params, { asin: 'B0X' })
    assert.deepEqual(hit.query, { acct: 'a', mkt: '49', end: '2026-11-15', cur: 'CNY' })
    assert.equal(hit.replace, true)
    assert.equal(legacyAsinRedirect({ acct: 'a', asin: 'B0X' }), null, 'no market → stays a plain cockpit visit')
    assert.equal(legacyAsinRedirect({ mkt: '49', asin: 'B0X' }), null)
    assert.equal(legacyAsinRedirect({ acct: 'a', mkt: '49' }), null)
    assert.equal(legacyAsinRedirect({ acct: 'a', mkt: '49', asin: 'X'.repeat(65) }), null)
    assert.equal(legacyAsinRedirect({ acct: 'a', mkt: '49', asin: ['B0A', 'B0B'] }), null)
    const bad = legacyAsinRedirect({ acct: 'a', mkt: '49', asin: 'B0A', end: 'nope' }) as { query: Record<string, string> }
    assert.equal(bad.query.end, 'nope', 'an invalid end is reported by the page, never silently replaced here')
  })

  it('reads the page scope and reports invalid URL values instead of replacing them silently', () => {
    const ok = readAsinPageParams({ asin: 'b0a' }, { acct: 'a', mkt: '1', end: '2026-11-15', cur: 'GBP' })
    assert.deepEqual([ok.asin, ok.endDate, ok.currency, ok.problem, ok.invalidEnd, ok.invalidCurrency], ['B0A', '2026-11-15', 'GBP', null, null, null])
    const bad = readAsinPageParams({ asin: 'B0A' }, { acct: 'a', mkt: '1', end: '2026-13-99', cur: 'XXX' })
    assert.deepEqual([bad.endDate, bad.currency, bad.invalidEnd, bad.invalidCurrency], [null, 'original', '2026-13-99', 'XXX'])
    assert.equal(readAsinPageParams({ asin: 'B0A' }, { mkt: '1' }).problem, 'shop')
    assert.equal(readAsinPageParams({ asin: ' ' }, { acct: 'a', mkt: '1' }).problem, 'asin')
  })

  it('is a real route with a distinct tab per account + market + ASIN and a guard before the auth gate; no drawer remains', () => {
    const router = src('src/router/index.ts')
    assert.match(router, /path: '\/overview\/diagnostics\/asin\/:asin',\s*name: 'business-diagnostics-asin',\s*component: \(\) => import\('\.\.\/views\/diagnostics\/AsinDiagnosticsView\.vue'\)/)
    assert.match(router, /tabQuery: ASIN_TAB_QUERY/)
    assert.ok(router.indexOf('router.beforeEach') < router.indexOf('installAuthGuard(router)'))
    assert.doesNotMatch(src('src/views/diagnostics/DiagnosticsView.vue'), /el-drawer|BdAsinWorkspace|selectedAsin/)
    assert.doesNotMatch(src('src/views/diagnostics/BdAsinWorkspace.vue'), /el-drawer|direction="rtl"/)
    assert.match(src('src/views/diagnostics/DiagnosticsView.vue'), /router\.push\(target\)/)
    assert.match(src('src/views/diagnostics/BdRiskBoard.vue'), /'router-link'/)
  })

  it('keeps the same ASIN of two shops as two shell tabs (and one tab per shop + ASIN)', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const Stub = { render: () => h('div') }
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/overview/diagnostics', name: 'business-diagnostics', component: Stub, meta: { titleKey: 'bd.title' } },
        { path: '/overview/diagnostics/asin/:asin', name: ASIN_ROUTE_NAME, component: Stub, meta: { titleKey: 'bd.asin.tabTitle', navRoute: 'business-diagnostics', tabQuery: ['acct', 'mkt'] } },
      ],
    })
    const render = async (path: string): Promise<string> => {
      await router.push(path)
      await router.isReady()
      const app = createSSRApp({ render: () => h(PageTabs) })
      app.use(router)
      app.use(pinia)
      return renderToString(app)
    }
    await render('/overview/diagnostics/asin/B0DHN79DMW?acct=jijia-main&mkt=49')
    await render('/overview/diagnostics/asin/B0DHN79DMW?acct=other-main&mkt=49')
    const html = await render('/overview/diagnostics/asin/B0DHN79DMW?acct=jijia-main&mkt=49&end=2026-11-15&cur=CNY')
    const tabs = usePageTabsStore().tabs
    assert.equal(tabs.length, 2, 'same ASIN in two shops = two tabs; a date/currency change refreshes the same tab')
    assert.equal(new Set(tabs.map((tab) => tab.key)).size, 2)
    assert.ok(tabs.some((tab) => tab.to.includes('end=2026-11-15') && tab.to.includes('acct=jijia-main')), 'the tab keeps the full path (date and currency)')
    assert.ok(html.includes(`${t('bd.asin.tabTitle')} · B0DHN79DMW`))
    assert.ok(html.includes('other-main/49'), 'the shop is part of the visible tab label')
  })
})

describe('contract additions: profitDiagnosis and stock aging', () => {
  it('parses profitDiagnosis, inbound, reserved and aging; null stays null and "0" stays a real zero', () => {
    const data = load('beforeAds', (raw) => {
      raw.stock.reserved = '0'
    })
    assert.equal(data.profitDiagnosis?.classification, 'beforeAdsNonPositive')
    assert.equal(data.profitDiagnosis?.netProfit, '-375.25')
    assert.equal(data.profitDiagnosis?.changes.refundAmount.current, '84.00')
    assert.equal(data.stock.inbound, '300')
    assert.equal(data.stock.reserved, '0')
    assert.equal(data.stock.aging?.buckets.length, 5)
    assert.equal(data.stock.aging?.buckets[4]?.maxDays, null)
    assert.equal(data.profitBridge.convention.state, 'userConfirmed')
    const nulls = load('beforeAds', (raw) => {
      raw.stock.inbound = null
      raw.profitDiagnosis.adSpendShare = null
    })
    assert.equal(nulls.stock.inbound, null)
    assert.equal(nulls.profitDiagnosis?.adSpendShare, null)
  })

  it('an older payload without the new fields parses as unavailable (null), never as a fabricated success', () => {
    const data = load('oldApi')
    assert.equal(data.profitDiagnosis, null)
    assert.equal(data.stock.inbound, null)
    assert.equal(data.stock.reserved, null)
    assert.equal(data.stock.aging, null)
    assert.equal(data.profitBridge.convention.state, 'unconfirmed')
    assert.equal(data.profitBridge.convention.netProfitIncludesAdSpend, null, 'the convention is not inferred from an older payload')
    assert.equal(convention(data).confirmed, false, 'so the page makes no "final, all costs included" claim')
    assert.equal(typeof data.profitBridge.scenario.assumption, 'string')
    assert.equal(typeof data.profitBridge.unallocatedResidual.alternativeFormula, 'string')
  })

  it('keeps the bridge text fields required strings (only the legacy monetary fields may be null)', () => {
    throwsValidation(() => load('beforeAds', (raw) => { raw.profitBridge.scenario.assumption = null }), /assumption/)
    throwsValidation(() => load('beforeAds', (raw) => { raw.profitBridge.scenario.code = null }), /scenario\.code/)
    throwsValidation(() => load('beforeAds', (raw) => { delete raw.profitBridge.scenario.caveat }), /caveat/)
    throwsValidation(() => load('beforeAds', (raw) => { raw.profitBridge.unallocatedResidual.alternativeFormula = null }), /alternativeFormula/)
    assert.equal(load('beforeAds', (raw) => { raw.profitBridge.scenario.adSpendDelta = null }).profitBridge.scenario.adSpendDelta, null)
  })

  it('maps the new stock reason codes to bilingual text and shows no server original section in normal business UI', () => {
    for (const code of ['missingAgeValues', 'nonPositiveAgeDenominator', 'ageBalanceMismatch', 'mixedStockSnapshotTimes', 'missingStockTimestamp']) {
      const key = `bd.reason.${code}` as keyof typeof zhCNDiagnostics
      assert.ok(zhCNDiagnostics[key] && enDiagnostics[key as keyof typeof enDiagnostics], key)
      assert.notEqual(zhCNDiagnostics[key], code)
      assert.equal(reasonText(code), zhCNDiagnostics[key])
    }
    for (const file of ['BdBridge', 'BdStockPanel', 'BdFindings', 'BdProfitEvidence', 'BdLossDiagnosis', 'BdAsinKpis', 'BdAdPriority', 'BdAsinWorkspace']) {
      assert.doesNotMatch(src(`src/views/diagnostics/${file}.vue`), /bd-raw|<details|finding\.original|bd\.quality\.raw/, `${file}: no server-original disclosure`)
    }
  })

  it('validates present fields strictly', () => {
    throwsValidation(() => load('beforeAds', (raw) => { raw.profitDiagnosis.classification = 'stopAds' }), /classification/)
    throwsValidation(() => load('beforeAds', (raw) => { raw.profitDiagnosis.window.end = '2026-12-31' }), /window\.end/)
    throwsValidation(() => load('beforeAds', (raw) => { delete raw.profitDiagnosis.changes.refundAmount }), /refundAmount/)
    throwsValidation(() => load('beforeAds', (raw) => { raw.profitDiagnosis.netProfit = -375.25 }), /netProfit/)
    throwsValidation(() => load('beforeAds', (raw) => { raw.stock.inbound = 'many' }), /inbound/)
    throwsValidation(() => load('beforeAds', (raw) => { raw.stock.aging.buckets[1].key = 'age0To30' }), /key/)
    throwsValidation(() => load('beforeAds', (raw) => { raw.stock.aging.buckets[0].key = 'age1To5' }), /key/)
    throwsValidation(() => load('beforeAds', (raw) => { raw.stock.aging.state = 'whole' }), /state/)
    throwsValidation(() => load('beforeAds', (raw) => { raw.stock.aging.buckets[0].ratio = '0.2' }), /ratio/)
  })
})

describe('F3: exactly four merged KPI cards', () => {
  it('shows net profit (margin), units (GMV), stock (sellable days) with labelled quantities and ad spend (share of GMV)', () => {
    const data = load()
    const cards = buildAsinKpis(data, 'CNY')
    assert.deepEqual(cards.map((card) => card.key), ['netProfit', 'units', 'stock', 'adSpend'])
    assert.deepEqual([cards[0]!.main, cards[0]!.suffix, cards[0]!.loss, cards[0]!.unit], ['-375.25', '(-9.9%)', true, 'CNY'])
    assert.deepEqual([cards[1]!.main, cards[1]!.suffix], ['76', '(3,789.55 CNY)'])
    assert.deepEqual([cards[2]!.main, cards[2]!.suffix], ['1,520', '(139.4 天)'])
    assert.deepEqual(cards[2]!.rows.map((row) => [row.label, row.value]), [['可售', '1,520'], ['在途', '300'], ['预留', '45']])
    assert.equal(cards[3]!.main, '120.00')
    assert.equal(cards[3]!.suffix, `(${fmtPct(120 / 3789.55)})`, 'the share is ad spend ÷ GMV from profitDiagnosis (NOT ACoS)')
    assert.match(cards[3]!.tip, /不是 ACoS/)
    assert.match(cards[0]!.tip, /已扣除广告、退款等全部费用/)
  })

  it('keeps unknown unknown: a missing inbound/reserved/share is the dash, and an unconfirmed convention makes no claim', () => {
    const cards = buildAsinKpis(load('oldApi'), 'CNY')
    assert.deepEqual(cards[2]!.rows.map((row) => row.value), ['1,520', '—', '—'])
    assert.equal(cards[3]!.suffix, '(—)')
    assert.doesNotMatch(cards[0]!.tip, /已扣除广告、退款等全部费用/)
    const zero = buildAsinKpis(load('beforeAds', (raw) => { raw.stock.inbound = '0' }), 'CNY')
    assert.equal(zero[2]!.rows[1]!.value, '0', 'a real zero is shown as 0')
  })

  it('renders four cards with the "?" help reachable by keyboard focus', async () => {
    const html = await renderToString(createSSRApp({ render: () => h(BdAsinKpis, { cards: buildAsinKpis(load(), 'CNY') }) }))
    assert.equal((html.match(/class="bd-akpi /g) ?? []).length, 4)
    assert.equal((html.match(/<button type="button" class="bd-help"/g) ?? []).length, 4)
    assert.ok(html.includes('-375.25') && html.includes('(-9.9%)') && html.includes('在途'))
  })
})

describe('F4: concise loss diagnosis', () => {
  const view = (variant: AsinVariant = 'beforeAds', mutate?: (raw: Record<string, any>) => void) => buildLossDiagnosis(load(variant, mutate), 'CNY', 'SYN Auto - Main')

  it('beforeAdsNonPositive: zero is included and no sold-unit loss is claimed; one merged per-unit fact', () => {
    const v = view()
    assert.equal(v.classification, 'beforeAdsNonPositive')
    assert.match(v.headline, /已不为正（含 0）/)
    assert.deepEqual(v.investigate.map((item) => item.id), ['profit', 'ads', 'stock'])
    assert.equal(v.facts.filter((fact) => fact.key === 'perUnit').length, 1)
    assert.equal(v.facts.find((fact) => fact.key === 'net')?.label, '净利润（最终，已含全部费用）')
    assert.match(v.facts.find((fact) => fact.key === 'perUnit')!.hint ?? '', /不代表每一件都亏损/)
    assert.doesNotMatch(JSON.stringify(v), /每一件都在亏|每卖一件|negativeUnitEconomics/)
    assert.match(v.pending.join(' '), /成本与平台费用明细（COGS 等）未分类/)
  })

  it('adSpendExceedsContribution compares accounting figures and never predicts that stopping ads keeps the sales', () => {
    const v = view('exceeds')
    assert.equal(v.classification, 'adSpendExceedsContribution')
    assert.deepEqual(v.investigate.map((item) => item.id), ['ads', 'profit', 'stock'])
    const ads = v.investigate[0]!
    assert.match(ads.detail, /不代表停止广告就能保住销量，也不是因果证明/)
    assert.equal(ads.action, '查看「SYN Auto - Main」的广告组', 'the action names the direct applicable object')
    assert.match(v.headline, /超过了该贡献/)
  })

  it('stock turnover is an associated operating risk, not a proven cause; profitable has no loss conclusion', () => {
    const stock = view().investigate.find((item) => item.id === 'stock')!
    assert.match(stock.detail, /不证明是净亏损的原因/)
    const ok = view('profitable')
    assert.match(ok.headline, /为正，当前没有亏损结论/)
    assert.deepEqual(ok.investigate.map((item) => item.id), ['stock'])
    assert.ok(ok.others.includes('profit') && ok.others.includes('ads'), 'unflagged evidence stays one click away')
  })

  it('a missing profitDiagnosis is explicitly unavailable with only the known metrics', () => {
    const v = buildLossDiagnosis(load('oldApi'), 'CNY', null)
    assert.equal(v.state, 'unavailable')
    assert.equal(v.classification, null)
    assert.match(v.headline, /没有返回亏损诊断字段/)
    assert.deepEqual(v.facts.map((fact) => fact.key), ['net', 'ad'])
    assert.equal(v.investigate.length, 0)
    assert.deepEqual(v.others, ['profit', 'ads', 'stock'])
  })

  it('flags partial windows and renders without rule boundaries or server original text', async () => {
    const partial = view('beforeAds', (raw) => { raw.performance.d7.metrics.coverage = { state: 'partial', expectedDays: 7, presentDays: 5, missingDates: ['2026-11-10', '2026-11-11'], reasonCodes: ['coverageIncomplete'] } })
    assert.match(partial.pending.join(' '), /近 7 日数据覆盖 5\/7 天/)
    assert.match(view().pending.join(' '), /近 7 日广告归因可能尚未成熟/)
    const html = await renderToString(createSSRApp({ render: () => h(BdLossDiagnosis, { view: view(), selected: 'profit', headingId: 'x' }) }))
    assert.ok(html.includes(t('bd.dx.title')) && html.includes(t('bd.dx.pending')) && html.includes('data-target="ads"'))
    assert.doesNotMatch(html, /规则边界|服务器原文|建议动作|注意/)
  })
})

describe('F5: stock panel and aging', () => {
  it('shows five aging bars with server counts and ratios, a Shanghai snapshot date, and the exact formula tooltip', async () => {
    const data = load()
    const aging = buildAgingView(data.stock.aging)
    assert.deepEqual(aging.bars.map((bar) => bar.label), ['0–30 天', '31–60 天', '61–90 天', '91–180 天', '180 天以上'])
    assert.deepEqual(aging.bars.map((bar) => bar.quantity), ['420', '380', '300', '285', '180'])
    assert.equal(aging.denominator, '1,565')
    assert.deepEqual(aging.warnings, [])
    assert.equal(shanghaiDate('2026-11-15T16:30:00Z'), '2026-11-16', 'Asia/Shanghai calendar date only')
    assert.equal(shanghaiDate('2026-11-15'), '2026-11-15')
    assert.equal(shanghaiDate('not a date'), null)
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => h('div') } }, { path: '/a', name: 'overview-anomalies', component: { render: () => h('div') } }] })
    await router.push('/')
    const app = createSSRApp({ render: () => h(BdStockPanel, { stock: data.stock, asin: data.identity.asin }) })
    app.use(router)
    const html = await renderToString(app)
    assert.ok(html.includes('快照时间 2026-11-16'))
    assert.ok(html.includes('加权日均 = 近3日销量/3×30% + 近7日销量/7×60% + 近14日销量/14×10%；可售天数 = 可售库存 ÷ 加权日均；&gt;90天为滞销，&lt;15天为偏低'))
    assert.equal((html.match(/<li class="bd-aging__bar"/g) ?? []).length, 5)
    assert.doesNotMatch(html, /区域合并分母|当前区域库存快照|不是销售截止日|完整<|49, 50/)
    assert.match(zhCNDiagnostics['bd.stock.formula'], /^加权日均 = 近3日销量\/3×30% \+ 近7日销量\/7×60% \+ 近14日销量\/14×10%；可售天数 = 可售库存 ÷ 加权日均；>90天为滞销，<15天为偏低$/)
    assert.ok(enDiagnostics['bd.stock.formula'].includes('>90 days is slow'))
  })

  it('never normalises a partial block to 100% or turns an unknown bucket into 0', () => {
    setVariant('agingPartial')
    const view = buildAgingView(load('agingPartial').stock.aging)
    const by = Object.fromEntries(view.bars.map((bar) => [bar.key, bar]))
    assert.equal(by.age61To90!.missing, true)
    assert.deepEqual([by.age61To90!.quantity, by.age61To90!.ratioText, by.age61To90!.fill], ['—', '—', 0])
    assert.deepEqual([by.ageOver180!.quantity, by.ageOver180!.ratioText], ['—', '—'])
    assert.equal(by.age0To30!.ratioText, fmtPct(420 / 1565), 'the real server ratio, not re-scaled')
    assert.ok(view.warnings.some((text) => text === t('bd.stock.aging.partial')))
  })

  it('warns on a balance mismatch and clips only the visual track of a ratio above 100% while keeping the real number', () => {
    const view = buildAgingView(load('agingMismatch').stock.aging)
    const first = view.bars[0]!
    assert.deepEqual([first.fill, first.over, first.ratioText], [100, true, '112.0%'])
    assert.ok(view.warnings.some((text) => text.includes('相差 20')))
    assert.ok(view.warnings.some((text) => text.includes('0–30 天') && text.includes('超过 100%')))
    const none = buildAgingView(load('oldApi').stock.aging)
    assert.equal(none.state, 'absent')
    assert.equal(none.bars.length, 0)
    assert.deepEqual(none.warnings, [t('bd.stock.aging.noBlock')])
  })
})

describe('F6: advertising evidence', () => {
  it('lists campaign roots with spend but no attributed orders, biggest first; shared groups are labelled, never allocated, never "top"', () => {
    const data = load()
    const view = priorityRoots(data.advertising.campaignRoots)
    assert.equal(view.considered, 3)
    assert.deepEqual(view.items.map((item) => [item.name, item.shared]), [['SYN Auto - Main', false], ['SYN SB Brand (shared)', true]])
    assert.ok(!view.items.some((item) => item.name === 'SYN SP Exact'), 'a campaign with attributed orders is not flagged')
    assert.match(t('bd.adx.priority.scope', { count: 3 }), /不是完整排名/)
    assert.match(t('bd.adx.sharedNote'), /不分配给本 ASIN/)
  })

  it('compares recent7 with previous7 only when both segments came back, and marks page-limited priority lists', () => {
    const query = campaignLevelQuery(SCOPE, 50)
    const reply = parseDiagnosticsAdvertising(advertisingReply(new URLSearchParams({ level: 'campaign', adType: 'all', page: '1', pageSize: '50', sourceAccount: FIX.acct, marketId: FIX.mkt, asin: FIX.asin, displayCurrency: 'CNY' })), query)
    const compare = priorSevenCompare(reply.children[0]!)
    assert.deepEqual([compare?.recent, compare?.previous, compare?.change.delta], ['48.30', '30.00', '18.3'])
    const lone = structuredClone(reply.children[0]!)
    delete lone.metrics.segments.previous7
    assert.equal(priorSevenCompare(lone), null)
    const flagged = priorityChildren(reply.children)
    assert.equal(flagged.length, 1)
    assert.ok(flagged[0]!.reasons.some((text) => text.includes('无归因订单')))
    assert.ok(flagged[0]!.reasons.some((text) => text.includes('花费上升而广告订单未增加')))
    assert.match(t('bd.adx.priority.pageOnly', { count: 2, total: 9 }), /不是完整排名/)
  })

  it('opens the 7-day window by default and keeps the explorer, hierarchy and pagination reachable', () => {
    const explorer = src('src/views/diagnostics/BdAdExplorer.vue')
    assert.match(explorer, /ref<AdPeriod>\('d7'\)/)
    assert.match(explorer, /defineExpose\(\{ openCampaignList, openRoot \}\)/)
    assert.match(explorer, /<el-pagination/)
    assert.match(explorer, /aria-label="t\('bd\.ads\.breadcrumb'\)"|:aria-label="t\('bd\.ads\.breadcrumb'\)"/)
    const workspace = src('src/views/diagnostics/BdAsinWorkspace.vue')
    assert.match(workspace, /explorer\.value\?\.openRoot\(adPriority\.value\)/)
    assert.match(workspace, /<BdAdExplorer ref="explorer"/)
  })
})

describe('F1/F2: page wiring', () => {
  it('requests only the ASIN (and options), requests no dashboard, and offers the Agent link only for the exactly loaded response', () => {
    const page = src('src/views/diagnostics/AsinDiagnosticsView.vue')
    assert.doesNotMatch(page, /fetchDiagnosticsDashboard/)
    assert.match(page, /fetchDiagnosticsOptions/)
    const workspace = src('src/views/diagnostics/BdAsinWorkspace.vue')
    assert.match(workspace, /request\.dataParams\.value/)
    assert.match(workspace, /candidateFromDiagnostics\(data\.value, props\.scope\)/)
    assert.equal((workspace.match(/data-agent="investigate"/g) ?? []).length, 1)
    assert.match(workspace, /class="bd-ws__actions" role="group"[\s\S]*BdQuality[\s\S]*data-agent="investigate"[\s\S]*bd-ws__back/)
    assert.doesNotMatch(workspace, /截止 .*Asia\/Shanghai|bd\.ws\.scope/)
    assert.doesNotMatch(workspace, /fetchAgent|createAgentSession|streamAgentMessage/)
    assert.equal(routeReply(new URL('http://x/api/business-diagnostics/dashboard')), null, 'the fixture server does not even answer the dashboard')
    assert.equal(routeReply(new URL('http://x/api/business-diagnostics/options'))?.status, 200)
  })

  it('has zh-CN / en parity and the diagnosis wording keys', () => {
    assert.deepEqual(Object.keys(zhCNDiagnostics).sort(), Object.keys(enDiagnostics).sort())
    assert.match(zhCNDiagnostics['bd.dx.item.ads.exceeds'], /不代表停止广告就能保住销量/)
    assert.match(zhCNDiagnostics['bd.dx.headline.beforeAdsNonPositive'], /含 0/)
    assert.match(zhCNDiagnostics['bd.asin.kpi.adSpendTip'], /不是 ACoS/)
  })
})
