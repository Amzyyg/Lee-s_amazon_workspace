// 经营诊断: read-only GET /api/business-diagnostics/{options|dashboard|asin|advertising}.
import {
  $, btn, chip, card, noticeEl, emptyEl, field, selectEl, textInput, tableEl, pagerEl, openDialog, num, count, money,
  pctNum, pctStr, lineChart, barList, sparkline, writeNamespace, readSearch, nsGet, isIsoDate, addDays, api,
  sourceDetails, DASH, UNKNOWN, formatTimestamp,
} from './common.js'

export const BD_RATIOS = [
  ['netMargin', '净利率'], ['acos', 'ACOS'], ['adCostOfSales', '广告销售成本'], ['ctr', 'CTR'], ['cvr', 'CVR'],
  ['cpc', 'CPC'], ['cpa', 'CPA'], ['realizedSalesPerUnit', '实际单价'], ['netProfitPerUnit', '单件净利'],
  ['adSpendPerUnit', '单件广告费'], ['refundRate', '退款率'], ['returnRate', '退货率'],
]
export const BD_METRICS = [['units', '销量'], ['orders', '订单'], ['sales', '销售额'], ['actualSales', '实际销售额'], ['netProfit', '净利润'], ['adSpend', '广告花费'], ['adSales', '广告销售'], ['clicks', '点击'], ['impressions', '曝光'], ['adOrders', '广告订单'], ['refunds', '退款'], ['refundAmount', '退款金额'], ['returns', '退货']]
export const SEVERITY = { critical: '严重', high: '高', medium: '中', low: '低', info: '提示' }
export const EVIDENCE = { confirmedContribution: '已确认贡献', suspected: '疑似', insufficient: '证据不足' }
export const LEVEL_TEXT = { campaign: '活动', adGroup: '广告组', target: '投放', searchTerm: '搜索词' }
export const TREND_TEXT = { persistentPoor: '持续不佳', recentDeterioration: '近期恶化', recovering: '回升中', stable: '稳定', insufficient: '数据不足' }
export const money2 = (raw, unit) => (raw === null || raw === undefined ? DASH : `${num(raw)}${unit ? ` ${unit}` : ''}`)
export const changeText = (change, kind = 'money') => {
  if (!change || change.delta === null) return { text: DASH, cls: 'na-muted', title: `基线与变化未知（基期状态 ${change?.baselineState || 'missing'}）` }
  const value = kind === 'pct' ? pctNum(Number(change.delta)) : kind === 'count' ? count(change.delta) : num(change.delta)
  const relative = change.relativeChange === null ? '' : ` (${num(Number(change.relativeChange) * 100)}%)`
  const negative = Number(change.delta) < 0
  return { text: `${negative ? '' : '+'}${value}${relative}`, cls: negative ? 'na-down' : 'na-up', title: `上期 ${change.previous ?? UNKNOWN} → 本期 ${change.current ?? UNKNOWN}` }
}

export const shopKey = shop => `${shop.sourceAccount}\u001f${shop.marketId}`
export const shopLabel = shop => shop.label || [shop.shopName, shop.marketName || shop.siteCode || shop.marketId].filter(Boolean).join(' · ') || shop.sourceAccount
export function defaultShop(shops) {
  return shops.find(shop => ['UK', 'GB', 'DE'].includes(shop.siteCode)) || shops[0] || null
}
export function decodeBdUrl(search) {
  const params = readSearch(search)
  return { acct: nsGet(params, 'bd', 'acct') || '', mkt: nsGet(params, 'bd', 'mkt') || '', end: nsGet(params, 'bd', 'end') || '', cur: nsGet(params, 'bd', 'cur') || 'original', asin: nsGet(params, 'bd', 'asin') || '' }
}
export const encodeBdUrl = state => ({ acct: state.acct, mkt: state.mkt, end: state.end, cur: state.cur === 'original' ? '' : state.cur, asin: state.asin })

/** Shared response identity check: the echoed shop/day/currency must be exactly the request. */
export function checkBdEcho(raw, expected, route) {
  if (!raw || typeof raw !== 'object') throw new Error('响应不是有效对象')
  const echo = raw.queryEcho
  if (!echo) throw new Error('响应缺少 queryEcho')
  if (echo.route !== route) throw new Error(`响应路由 ${echo.route} 与页面 ${route} 不一致`)
  if (echo.sourceAccount !== expected.sourceAccount || echo.marketId !== expected.marketId) throw new Error('响应的店铺身份与请求不一致')
  if (expected.endDate !== null && echo.endDate !== expected.endDate) throw new Error('响应的分析日与请求不一致')
  if (echo.displayCurrency !== expected.displayCurrency) throw new Error('响应的展示币种与请求不一致')
  if (expected.asin !== undefined && (echo.asin || '') !== expected.asin) throw new Error('响应的 ASIN 与请求不一致')
  return raw
}

export function createDiagnostics(main, read) {
  const request = api(read)
  let active = false, options = null, optionError = '', optionController = null
  let dashboard = null, dashError = '', dashPhase = 'idle', dashController = null, dashRevision = 0, dashKey = ''
  let acct = '', mkt = '', end = '', currency = 'original', selectedAsin = null, pendingAsin = null, notices = []
  let drawer = null, drawerState = null, dialogs = []

  const scope = () => (acct && mkt ? { sourceAccount: acct, marketId: mkt, endDate: end || null, displayCurrency: currency } : null)
  const save = () => { if (typeof location !== 'undefined') writeNamespace('bd', encodeBdUrl({ acct, mkt, end: end || '', cur: currency, asin: selectedAsin || '' }), true) }

  async function loadOptions() {
    optionController?.abort(); optionController = new AbortController()
    try { options = await request.get('/api/business-diagnostics/options', {}, optionController.signal); optionError = '' }
    catch (caught) { if (caught.name !== 'AbortError') optionError = caught.message }
    if (!active) return
    if (options && !acct) acceptUrlScope()
    loadDashboard()
  }
  /** URL scope acceptance: exact shop/day/currency + an ASIN only when that exact shop was proven. */
  function acceptUrlScope() {
    if (!options) return
    const url = decodeBdUrl(typeof location === 'undefined' ? '' : location.search)
    const wanted = options.shops.find(shop => shop.sourceAccount === url.acct && shop.marketId === url.mkt)
    notices = []
    if (!wanted && (url.acct || url.mkt)) notices.push(`URL 中的店铺 ${url.acct || DASH}/${url.mkt || DASH} 不在当前店铺列表；已改用默认店铺，未静默替换为其他身份`)
    const chosen = wanted || defaultShop(options.shops)
    acct = chosen?.sourceAccount || ''; mkt = chosen?.marketId || ''
    if (url.end) {
      const valid = isIsoDate(url.end) && url.end <= options.lastCompleteDay
      if (!valid) notices.push(`URL 日期 ${url.end} 无效或晚于最后完整日 ${options.lastCompleteDay}；已使用服务端默认日期`)
      end = valid && url.end !== options.defaultEndDate ? url.end : ''
    }
    if (options.currencies.modes.includes(url.cur) && (url.cur === 'original' || options.currencies.state === 'available')) currency = url.cur
    const asin = (url.asin || '').trim().toUpperCase()
    selectedAsin = wanted && asin && asin.length <= 64 ? asin : null
    pendingAsin = selectedAsin
    save()
  }
  async function loadDashboard(keep = false) {
    const current = scope()
    dashController?.abort(); dashRevision += 1
    if (!current) return
    const id = dashRevision
    dashController = new AbortController()
    dashPhase = 'loading'; dashError = ''
    if (!keep) dashboard = null
    render()
    try {
      const raw = await request.get('/api/business-diagnostics/dashboard', current, dashController.signal)
      if (id !== dashRevision || !active) return
      dashboard = checkBdEcho(raw, current, 'dashboard')
      dashKey = JSON.stringify(current)
      dashPhase = 'success'
      if (pendingAsin && !drawerState) await openAsin(pendingAsin, true)
      render()
    } catch (caught) {
      if (id !== dashRevision || caught.name === 'AbortError') return
      dashPhase = 'error'; dashError = caught.message
      render()
    }
  }
  function patchScope(next) {
    const reopenAsin = drawerState ? selectedAsin : null
    if (next.acct !== undefined) acct = next.acct
    if (next.mkt !== undefined) mkt = next.mkt
    if (next.end !== undefined) end = next.end
    if (next.currency !== undefined) currency = next.currency
    if (next.resetAsin) { selectedAsin = null; pendingAsin = null }
    // An open ASIN is re-read with the new identity: the exact shop/day/currency the dashboard proves, never a stale one.
    if (drawerState) { closeDrawer(); pendingAsin = reopenAsin }
    save()
    loadDashboard()
  }
  /** URL/deep-link scope: reuse the dashboard echo only when it proves exactly the current scope. */
  const pinnedScope = () => (dashboard && dashKey === JSON.stringify(scope())
    ? { sourceAccount: dashboard.queryEcho.sourceAccount, marketId: dashboard.queryEcho.marketId, endDate: dashboard.queryEcho.endDate, displayCurrency: dashboard.queryEcho.displayCurrency }
    : scope())
  async function openAsin(asin, pin = false) {
    const current = pin ? pinnedScope() : scope()
    if (!current) return
    const normalized = String(asin || '').trim().toUpperCase()
    if (!normalized) return
    closeDrawer()
    selectedAsin = normalized
    pendingAsin = null
    save()
    drawerState = { ...current, asin: normalized, response: null, error: '', phase: 'loading', ads: null, adError: '', adPhase: 'idle', adQuery: null, adController: null, adRevision: 0, asinController: null }
    const state = drawerState
    drawer = openDialog({ title: `经营诊断 · ${normalized}`, onClose: () => {
      state.asinController?.abort(); state.adController?.abort()
      if (drawerState !== state) return
      drawerState = null; drawer = null; selectedAsin = null; pendingAsin = null; save()
      if (active) render()
    } })
    dialogs.push(drawer)
    renderDrawer()
    state.asinController = new AbortController()
    try {
      const raw = await request.get('/api/business-diagnostics/asin', { ...current, asin: normalized }, state.asinController.signal)
      if (drawerState !== state) return
      state.response = checkBdEcho(raw, { ...current, asin: normalized }, 'asin')
      state.phase = 'success'
    } catch (caught) {
      if (caught.name === 'AbortError' || drawerState !== state) return
      state.error = caught.message; state.phase = 'error'
    }
    renderDrawer()
  }
  function closeDrawer() { if (drawer) { drawer.close(); drawer = null; drawerState = null } }

  function kpis(root, data) {
    const yesterday = data.yesterday.metrics
    const changes = data.comparisons.previousDay.changes, week = data.comparisons.previousWeekSameDay.changes
    const campaign = data.adContext.campaignGrain?.metrics ?? null
    const unit = data.conversion?.applied && data.conversion.applied !== 'original' ? data.conversion.applied : null
    const trend = data.trend30
    const dates = trend.map(point => point.date)
    const seriesOf = key => dates.map(date => {
      const point = trend.find(entry => entry.date === date)
      const raw = point?.[key]
      return raw === null || raw === undefined ? null : Number(raw)
    })
    const cards = [
      { label: '销售额', value: yesterday.sales, key: 'sales', change: changes.sales, week: week.sales, color: '#4f46e5' },
      { label: '销量', value: yesterday.units, key: 'units', change: changes.units, week: week.units, color: '#0ea5e9', count: true },
      { label: '净利润', value: yesterday.netProfit, key: 'netProfit', change: changes.netProfit, week: week.netProfit, color: '#10b981' },
      { label: '广告花费（活动口径）', value: campaign?.adSpend ?? null, key: 'campaignAdSpend', change: changes.adSpend, week: week.adSpend, color: '#f59e0b', note: 'ASIN 口径广告花费见副值', secondary: yesterday.adSpend },
    ]
    const band = $('div', 'kpis na-kpis')
    for (const entry of cards) {
      const box = $('div', 'card kpi')
      const prev = changeText(entry.change, entry.count ? 'count' : 'money'), prevWeek = changeText(entry.week, entry.count ? 'count' : 'money')
      box.append($('span', '', entry.label), $('strong', '', entry.count ? count(entry.value) : money2(entry.value, unit)))
      const line = $('small', 'na-change')
      line.append($('span', prev.cls, `环比昨日 ${prev.text}`), $('span', prevWeek.cls, `· 同周 ${prevWeek.text}`))
      line.setAttribute('title', `${prev.title} / ${prevWeek.title}`)
      box.append(line)
      if (entry.secondary !== undefined) box.append($('small', 'na-muted', `ASIN 口径广告花费 ${money2(entry.secondary, unit)}`))
      box.append(sparkline(seriesOf(entry.key), entry.color))
      band.append(box)
    }
    root.append(band)
    return { unit, dates, seriesOf }
  }
  function trendPanel(root, data, helper) {
    const { root: box, body, head } = card('近 30 天趋势', `${data.windows.trend30.start} ~ ${data.windows.trend30.end}`)
    const choice = $('div', 'seg')
    const metrics = [['sales', '销售额', '#4f46e5'], ['units', '销量', '#0ea5e9'], ['netProfit', '净利润', '#10b981'], ['campaignAdSpend', '广告花费', '#f59e0b']]
    let selected = 'sales'
    const draw = () => {
      const found = metrics.find(([key]) => key === selected)
      body.replaceChildren(choice, lineChart({ dates: helper.dates, series: [{ name: found[1], color: found[2], values: helper.seriesOf(selected) }], format: value => num(value), aria: `${found[1]}近30天趋势，缺日为断点` }))
      for (const [key, label] of metrics) {
        const button = btn(label, () => { selected = key; draw() })
        button.setAttribute('aria-pressed', String(key === selected))
        choice.append(button)
      }
    }
    draw()
    head.append(chip(data.trend30.some(point => point.state === 'missing') ? '存在缺日：不补 0' : '每日有记录', 'muted'))
    root.append(box)
  }
  function riskBoard(root, data, unit) {
    const { root: box, body } = card('优先关注 ASIN', `已评估 ${data.risks.totalAssessed} · 无法评估 ${data.risks.totalUnassessable}${data.risks.truncated ? ' · 已截断' : ''}`)
    const head = [['ASIN', '商品', '严重度', '评分', '净利润(7天)', '净利率(7天)', '销量(7天)', '销售额(7天)', '可售', '可售天数', '点击(7天)', '花费(7天)', '原因', '']]
    const rows = data.risks.top.map(risk => {
      const open = btn('诊断', () => openAsin(risk.asin), 'btn')
      return [risk.asin, risk.title || DASH, { text: SEVERITY[risk.severity] || risk.severity, cls: `na-sev na-sev--${risk.severity}` }, count(risk.score),
        money2(risk.netProfit7, unit), pctNum(risk.netMargin7), count(risk.units7), money2(risk.sales7, unit), count(risk.available),
        risk.sellableDaysState === 'infinite' ? '无限' : risk.sellableDaysState === 'missing' ? DASH : num(risk.sellableDays), count(risk.clicks7), money2(risk.adSpend7, unit), risk.reasonCodes.join('、') || DASH, open]
    })
    body.append(tableEl({ head, rows, cls: 'metrics-table na-risk', caption: '优先关注 ASIN' }), $('p', 'hint', data.risks.rankingNote))
    root.append(box)
  }
  function bridgePanel(root, bridge, unit) {
    const { root: box, body } = card('利润桥', `${bridge.current.start} ~ ${bridge.current.end} 对比 ${bridge.baseline.start} ~ ${bridge.baseline.end}`)
    body.append($('p', 'hint', `口径：${bridge.convention.basis}；净利润${bridge.convention.netProfitIncludesAdSpend === null ? '是否' : bridge.convention.netProfitIncludesAdSpend ? '已' : '未'}含广告花费。${bridge.convention.caveat}`))
    const head = [['项目', '金额', '变化', '证据', '说明']]
    const rows = bridge.lines.map(line => {
      const change = changeText(line.change)
      return [line.label, money2(line.amount, unit), { text: change.text, cls: change.cls, title: change.title }, EVIDENCE[line.evidenceState] || line.evidenceState, line.caveat || DASH]
    })
    body.append(tableEl({ head, rows, cls: 'metrics-table na-bridge', caption: '利润桥' }))
    const u = bridge.unitEconomics
    body.append($('p', 'hint', `量效应 ${money2(u.volumeEffect, unit)} · 单位经济效应 ${money2(u.unitEconomicsEffect, unit)} · ${u.reconciled ? '可对账' : '不可对账'}：${u.interpretation}`))
    body.append($('p', 'hint', `情景：${bridge.scenario.assumption} · 广告变化 ${money2(bridge.scenario.adSpendDelta, unit)} · 广告变动前利润变化 ${money2(bridge.scenario.profitChangeBeforeAdMovement, unit)} · 之后 ${money2(bridge.scenario.profitChangeAfterAdMovement, unit)}`))
    body.append($('p', 'hint', `未分摊残差：${bridge.unallocatedResidual.formula} = ${money2(bridge.unallocatedResidual.amount, unit)}（替代 ${bridge.unallocatedResidual.alternativeFormula} = ${money2(bridge.unallocatedResidual.alternativeAmount, unit)}）· ${bridge.unallocatedResidual.reason}`))
    root.append(box)
  }
  function qualityRibbon(root, data) {
    const ribbon = $('div', 'na-ribbon')
    ribbon.append(
      chip(shopLabel(data.queryEcho.shop)), chip(`分析日 ${data.endDate}`, 'muted'), chip(`完整性 ${data.completeness}`, data.completeness === 'complete' ? 'muted' : 'warn'),
      chip(`销售截至 ${formatTimestamp(data.publication.salesAsOf) || UNKNOWN}`, 'muted'), chip(`广告截至 ${formatTimestamp(data.publication.adsAsOf) || UNKNOWN}`, 'muted'),
      chip(`${data.conversion?.requested || currency} → ${data.conversion?.applied || UNKNOWN}`, data.conversion?.unavailableReason ? 'warn' : 'muted'),
    )
    if (data.coverage) ribbon.append(chip(`覆盖 ${data.coverage.presentDays}/${data.coverage.expectedDays}` + (data.coverage.missingDates.length ? ` · 缺 ${data.coverage.missingDates.length} 天` : ''), data.coverage.state === 'complete' ? 'muted' : 'warn'))
    root.append(ribbon)
    if (data.warnings?.length) root.append(noticeEl(`警告：${data.warnings.join('；')}`, 'warn'))
    if (data.completeness === 'partial' || data.coverage?.state === 'partial') root.append(noticeEl('部分覆盖：未知日期不补 0，结论需结合覆盖原因', 'warn'))
    if (data.completeness === 'unavailable') root.append(noticeEl(data.unavailableReason || '来源不可用', 'error'))
  }

  function render() {
    if (!active) return
    const root = $('div', 'next-analytics na-diagnostics')
    main.replaceChildren(root)
    const { root: bar, body } = card('范围', '一个店铺 + 一个分析日 + 一个展示币种；不跨店铺合计')
    const shops = options?.shops || []
    const select = selectEl({ options: shops.map(shop => ({ value: shopKey(shop), label: `${shopLabel(shop)}${shop.countryName ? ` · ${shop.countryName}` : ''}` })), value: acct ? `${acct}\u001f${mkt}` : '', disabled: !shops.length, onChange: () => { const shop = shops.find(entry => shopKey(entry) === select.value); if (shop) patchScope({ acct: shop.sourceAccount, mkt: shop.marketId, resetAsin: true }) } })
    const last = options?.lastCompleteDay || ''
    const date = textInput({ type: 'date', value: end || options?.defaultEndDate || '', max: last, ariaLabel: '分析日', onInput: value => { if (isIsoDate(value) && (!last || value <= last)) patchScope({ end: value === options?.defaultEndDate ? '' : value }) } })
    const modes = options?.currencies?.modes || ['original']
    const currencySelect = selectEl({ options: modes.map(mode => ({ value: mode, label: mode === 'original' ? '来源原币' : mode })), value: currency, disabled: !options, onChange: () => patchScope({ currency: currencySelect.value }) })
    const refresh = btn(dashPhase === 'loading' ? '读取中…' : '刷新', () => loadDashboard(true), 'btn')
    refresh.disabled = !scope()
    const row = $('div', 'na-toolbar')
    row.append(field('店铺', select), field('分析日', date), field('币种', currencySelect), chip(`时区 ${options?.timeZone || 'Asia/Shanghai'}`, 'muted'), chip(`最后完整日 ${last || UNKNOWN}`, 'muted'), refresh)
    body.append(row)
    if (options?.selectionPolicy) body.append($('p', 'hint', `选择策略：${options.selectionPolicy.note}${options.selectionPolicy.mixedScopeSum ? '' : '（不支持跨范围合计）'}`))
    if (optionError) body.append(noticeEl(`选项读取失败：${optionError}`, 'error'), btn('重试选项', loadOptions))
    if (options && shops.length === 0) body.append(noticeEl('当前没有可选店铺；不展示任何合成数据', 'warn'))
    root.append(bar)
    for (const notice of notices) root.append(noticeEl(notice, 'warn'))
    if (dashError) root.append(noticeEl(dashError, 'error'), btn('重试诊断', () => loadDashboard(true)))
    if (!dashboard) { if (!dashError) root.append(noticeEl(dashPhase === 'loading' ? '正在读取经营诊断…' : '尚未读取', 'warn')); return }
    qualityRibbon(root, dashboard)
    const helper = kpis(root, dashboard)
    const two = $('div', 'na-two')
    const trend = $('div')
    trendPanel(trend, dashboard, helper)
    const aside = card('问题分布', `已评估 ${dashboard.summary.assessedAsins} · 无法评估 ${dashboard.summary.unassessableAsins}`)
    aside.body.append(barList((dashboard.summary.issueGroups || []).slice(0, 10).map(group => ({ label: `${group.title}（${SEVERITY[group.severity] || group.severity}）`, value: group.asinCount, text: `${group.asinCount} 个 ASIN` }))))
    const ai = dashboard.ai
    aside.body.append($('h3', 'na-panel-title', 'AI 建议（保留位）'), $('p', 'hint', ai.available ? `状态 ${ai.status}：可用能力 ${ai.reservedCapabilities.join('、') || '未列出'}` : `未开放：${ai.reason || ai.status}；本页不调用任何模型`))
    two.append(trend, aside.root)
    root.append(two)
    riskBoard(root, dashboard, helper.unit)
    bridgePanel(root, dashboard.profitBridge, helper.unit)
    root.append(sourceDetails(dashboard, '来源、发布与查询回显'))
  }

  function renderDrawer() {
    const state = drawerState
    if (!drawer || !state) return
    const body = drawer.body
    body.replaceChildren()
    if (state.phase === 'loading' && !state.response) { body.append(noticeEl('正在读取 ASIN 工作台…', 'warn')); return }
    if (state.error && !state.response) { body.append(noticeEl(state.error, 'error'), btn('重试', () => openAsin(state.asin))); return }
    const data = state.response
    if (!data) return
    const unit = data.conversion?.applied && data.conversion.applied !== 'original' ? data.conversion.applied : data.identity.shop.currency
    body.append($('p', 'hint', `${data.identity.asin} · ${data.identity.title || '无标题'} · ${shopLabel(data.identity.shop)} · 分析日 ${data.endDate}`))
    if (data.completeness !== 'complete') body.append(noticeEl(`完整性 ${data.completeness}；覆盖 ${data.coverage.presentDays}/${data.coverage.expectedDays}${data.coverage.missingDates.length ? `，缺 ${data.coverage.missingDates.join('、')}` : ''}`, 'warn'))
    const summary = $('div', 'na-kpis')
    const d7 = data.performance.d7.metrics
    for (const [label, value] of [['净利润(7天)', money2(d7.netProfit, unit)], ['净利率(7天)', pctNum(d7.ratios.netMargin)], ['销量(7天)', count(d7.units)], ['销售额(7天)', money2(d7.sales, unit)], ['广告花费(7天)', money2(d7.adSpend, unit)], ['可售', count(data.stock.available)], ['可售天数', data.stock.sellableDaysState === 'infinite' ? '无限' : data.stock.sellableDaysState === 'missing' ? DASH : num(data.stock.sellableDays)]]) {
      const cardNode = $('div', 'card kpi')
      cardNode.append($('span', '', label), $('strong', '', value))
      summary.append(cardNode)
    }
    body.append(summary)
    const findings = card('规则证据', `${data.findings.length} 项`)
    if (!data.findings.length) findings.body.append(emptyEl(data.completeness === 'complete' ? '在完整评估下没有触发规则' : '没有可展示的规则结论；不视为健康'))
    for (const finding of data.findings) {
      const item = $('div', 'na-finding')
      item.append($('strong', '', `${SEVERITY[finding.severity] || finding.severity} · ${finding.title}`), $('p', '', finding.detail))
      item.append($('p', 'hint', `${finding.window.start}~${finding.window.end} · 证据 ${EVIDENCE[finding.evidenceState] || finding.evidenceState}${finding.threshold ? ` · 阈值 ${finding.threshold}` : ''}`))
      if (finding.operands?.length) item.append($('p', 'hint', finding.operands.map(operand => `${operand.label}=${operand.value ?? UNKNOWN}${operand.unit === 'ratio' ? '' : ` ${operand.unit}`}`).join(' · ')))
      if (finding.caveat) item.append($('p', 'hint', `注意：${finding.caveat}`))
      if (finding.reasonCodes?.length) item.append($('p', 'hint', `原因：${finding.reasonCodes.join('、')}`))
      findings.body.append(item)
    }
    body.append(findings.root)
    const stock = card('库存与售罄', `截至 ${data.stock.asOf || UNKNOWN}（${data.stock.asOfKind}）`)
    stock.body.append($('p', '', `区域 ${data.stock.region || UNKNOWN} · 可售 ${count(data.stock.available)}（${data.stock.availableState}） · 加权日均 ${num(data.stock.weightedDailyUnits)} · 低库存 ${data.stock.lowStock === null ? UNKNOWN : data.stock.lowStock ? '是' : '否'} · 滞销 ${data.stock.slowStock === null ? UNKNOWN : data.stock.slowStock ? '是' : '否'}`), $('p', 'hint', `${data.stock.definition}；${data.stock.caveat}`))
    if (data.stock.linkedAnomaly) {
      const link = data.stock.linkedAnomaly
      const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
      for (const [key, value] of Object.entries(link.parameters || {})) if (value !== null) params.set(`an.${key}`, value)
      const anchor = $('a', 'text-link', '在异常监控中查看库存规则证据')
      anchor.href = `${typeof location === 'undefined' ? '' : location.pathname}?${params.toString()}#anomalies`
      stock.body.append(anchor)
    }
    body.append(stock.root)
    body.append(lineChart({ dates: data.trend30.map(point => point.date), series: [{ name: '净利润', color: '#10b981', values: data.trend30.map(point => point.netProfit === null ? null : Number(point.netProfit)) }], aria: 'ASIN 近30天净利润趋势' }))
    const periods = card('7/14/30 天与分段', '基线由服务端提供')
    const head = [['窗口', '销售额', '净利润', '净利率', '销量', '广告花费', '点击', 'ACOS', '覆盖']]
    const line = (label, windowMetrics) => [label, money2(windowMetrics.metrics.sales, unit), money2(windowMetrics.metrics.netProfit, unit), pctNum(windowMetrics.metrics.ratios.netMargin), count(windowMetrics.metrics.units), money2(windowMetrics.metrics.adSpend, unit), count(windowMetrics.metrics.clicks), pctNum(windowMetrics.metrics.ratios.acos), `${windowMetrics.metrics.coverage.presentDays}/${windowMetrics.metrics.coverage.expectedDays}`]
    const rows = [['D7', data.performance.d7], ['D14', data.performance.d14], ['D30', data.performance.d30]].map(([label, windowMetrics]) => line(label, windowMetrics))
    for (const [code, segment] of Object.entries(data.performance.segments || {})) rows.push(line(`分段 ${code}`, segment))
    periods.body.append(tableEl({ head, rows, cls: 'metrics-table', caption: '多窗口与分段指标' }))
    body.append(periods.root)
    bridgePanel(body, data.profitBridge, unit)
    body.append(adExplorer(state, data, unit))
    const quality = data.warnings?.length ? `警告：${data.warnings.join('；')}` : ''
    if (quality) body.append(noticeEl(quality, 'warn'))
    body.append(sourceDetails(data, '来源与查询回显'))
  }

  function adExplorer(state, data, unit) {
    const box = card('广告下钻', '按层级按需读取；身份/回显/币种均校验')
    const bar = $('div', 'na-toolbar')
    const roots = data.advertising?.campaignRoots || []
    const campaign = selectEl({ options: [{ value: '', label: '选择活动' }, ...roots.map(root => ({ value: root.campaignId, label: `${root.campaignName || root.campaignId}（${root.adType}）` }))], value: state.adQuery?.campaignId || '' })
    const level = selectEl({ options: [['adGroup', '广告组'], ['target', '投放'], ['searchTerm', '搜索词']].map(([value, label]) => ({ value, label })), value: state.adQuery?.level || 'adGroup' })
    const family = selectEl({ options: [['all', '全部'], ['keyword', '关键词'], ['productTarget', '商品投放']].map(([value, label]) => ({ value, label })), value: state.adQuery?.targetFamily || 'all' })
    const load = btn('读取下一层', () => {
      const root = roots.find(entry => entry.campaignId === campaign.value)
      if (!root) return
      const next = {
        ...scope(),
        asin: data.identity.asin, level: level.value, adType: root.adType, campaignId: root.campaignId,
        adGroupId: state.adQuery?.adGroupId ?? null, targetFamily: level.value === 'campaign' ? null : family.value,
        targetId: state.adQuery?.targetId ?? null, page: 1, pageSize: 50,
      }
      loadAds(state, next, unit)
    })
    bar.append(field('活动', campaign), field('层级', level), field('投放类型', family), load)
    box.body.append(bar)
    const rootHead = [['活动', '广告类型', '关联', '组数', '花费(7天)', '点击(7天)', '订单(7天)', 'CTR', 'CVR', '币种', '']]
    const rootRows = roots.map(root => [root.campaignName || DASH, root.adType, `${root.association.asinCount} 个 ASIN（${root.association.status}）`, root.groups === null ? UNKNOWN : count(root.groups), money2(root.spend7, root.currency), count(root.clicks7), count(root.adOrders7), pctNum(root.ctr7), pctNum(root.cvr7), root.currency || UNKNOWN, btn('下钻', () => loadAds(state, { ...scope(), asin: data.identity.asin, level: 'adGroup', adType: root.adType, campaignId: root.campaignId, adGroupId: null, targetFamily: 'all', targetId: null, page: 1, pageSize: 50 }, unit))])
    box.body.append(tableEl({ head: rootHead, rows: rootRows, cls: 'metrics-table', caption: '活动根节点' }))
    const panel = $('div', 'na-adchildren')
    box.body.append(panel)
    const draw = () => {
      panel.replaceChildren()
      if (state.adError) { panel.append(noticeEl(state.adError, 'error'), btn('重试广告下钻', () => state.adQuery && loadAds(state, state.adQuery, unit))); return }
      if (state.adPhase === 'loading') { panel.append(noticeEl('正在读取广告层级…', 'warn')); return }
      const ads = state.ads
      if (!ads) { panel.append($('p', 'hint', '选择活动后读取广告组/投放/搜索词；不会自动预取其他层级')); return }
      const parent = ads.parent
      panel.append($('p', 'hint', `父级 ${LEVEL_TEXT[parent.level] || parent.level} · ${parent.labels.campaignName || parent.identity.campaignId} · 关联 ${parent.association.asinCount} 个 ASIN · 覆盖 ${parent.coverage.presentDays}/${parent.coverage.expectedDays}`))
      const head = [['层级', '名称', '投放类型/匹配', '花费(7天)', '点击(7天)', '订单(7天)', '广告销售(7天)', 'ACOS', 'CVR', '关联', '覆盖', '']]
      const rows = ads.children.map(child => {
        const m = child.metrics.d7.metrics
        const drill = child.drill
        return [LEVEL_TEXT[child.identity.level] || child.identity.level, child.labels.adGroupName || child.labels.targetText || child.labels.searchTerm || child.identity.searchTerm || child.identity.key, `${child.identity.targetFamily || ''} ${child.labels.matchType || ''}`.trim() || DASH,
          money2(m.adSpend, child.identity.currency), count(m.clicks), count(m.adOrders), money2(m.adSales, child.identity.currency), pctNum(m.ratios.acos), pctNum(m.ratios.cvr),
          `${child.association.asinCount}（${child.association.status}）`, `${child.coverage.presentDays}/${child.coverage.expectedDays}`,
          drill ? btn('下钻', () => loadAds(state, { ...scope(), asin: data.identity.asin, level: drill.level, adType: drill.adType, campaignId: drill.campaignId, adGroupId: drill.adGroupId, targetFamily: drill.targetFamily, targetId: drill.targetId, page: 1, pageSize: 50 }, unit)) : DASH]
      })
      panel.append(tableEl({ head, rows, cls: 'metrics-table', caption: '广告子级' }))
      panel.append(pagerEl({ page: ads.page, pageSize: ads.pageSize, count: ads.total, sizes: [50, 100, 200], onPage: value => state.adQuery && loadAds(state, { ...state.adQuery, page: value }, unit), onSize: value => state.adQuery && loadAds(state, { ...state.adQuery, pageSize: value, page: 1 }, unit) }))
      const totals = ads.totals
      panel.append($('p', 'hint', `合计（d7，${totals.additive ? '可加总' : '不可加总'}）：花费 ${money2(totals.d7.metrics.adSpend, unit)} · 点击 ${count(totals.d7.metrics.clicks)} · 订单 ${count(totals.d7.metrics.adOrders)} · 广告销售 ${money2(totals.d7.metrics.adSales, unit)}。${totals.note}`))
    }
    state.drawAds = draw
    draw()
    return box.root
  }
  async function loadAds(state, query, unit) {
    if (!state || !drawer) return
    state.adController?.abort(); state.adRevision += 1
    const id = state.adRevision
    state.adController = new AbortController()
    state.adQuery = query; state.adPhase = 'loading'; state.adError = ''
    state.drawAds?.()
    try {
      const raw = await request.get('/api/business-diagnostics/advertising', { ...query, campaignId: query.level === 'campaign' ? null : query.campaignId, adGroupId: query.level === 'target' || query.level === 'searchTerm' ? query.adGroupId : null }, state.adController.signal)
      if (id !== state.adRevision || drawerState !== state) return
      state.ads = checkBdEcho(raw, { ...query, asin: query.asin }, 'advertising')
      state.adPhase = 'success'
    } catch (caught) {
      if (caught.name === 'AbortError' || drawerState !== state) return
      state.adError = caught.message; state.adPhase = 'error'
    }
    state.drawAds?.()
  }

  return {
    enter() {
      active = true
      acct = ''; mkt = ''; end = ''; currency = 'original'; selectedAsin = null; pendingAsin = null; notices = []
      dashboard = null; dashError = ''; dashPhase = 'idle'
      if (options) { acceptUrlScope(); loadDashboard() } else loadOptions()
      render()
    },
    stop() {
      active = false
      dashController?.abort(); dashRevision += 1
      optionController?.abort()
      closeDrawer()
      for (const dialog of dialogs) dialog.close()
      dialogs = []
    },
  }
}
