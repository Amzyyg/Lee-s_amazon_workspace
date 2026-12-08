import { parseAds, parseOptions, parseOverview, metric } from './contract.js'
import { addDays, today, defaults, decode, encode, validate as valid, range, currencies } from './overview-query.js'
import { stockBars, advertisingChart } from './charts.js'
import { createAdvertising } from './advertising.js'
import { createPages as createAnalyticsPages } from './modules/analytics/index.js'
import { createPages as createInventoryPages } from './modules/inventory/index.js'
import { createPages as createMasterdataPages } from './modules/masterdata/index.js'
import { createPages as createAdminPages } from './modules/admin/index.js'
import { navGroups, routeTitles, createResolver, NOT_FOUND } from './routes.js'
import { createRouter, anchorHistory } from './router.js'

const $ = (tag, cls = '', text) => { const n = document.createElement(tag); n.className = cls; if (text !== undefined) n.textContent = text; return n }
const main = document.querySelector('#main'), nav = document.querySelector('#nav'), shell = document.querySelector('.shell'), menu = document.querySelector('#menu')
const keys = ['units', 'sales', 'netProfit', 'netMargin']
const labels = { units: '销量', sales: '销售额', netProfit: '净利润', netMargin: '净利率', cost: '广告花费' }
const stockKeys = { fba: [['available','可售'],['inbound','在途'],['reserved','预留'],['fcTransfer','运营中心调拨'],['erpAwaitingOut','ERP待出库'],['erpAwaitingShipment','ERP待发货'],['onHand','在库'],['unsellable','不可售']], domestic: [['availableQuantity','可用'],['inventoryQuantity','库存'],['reservedQuantity','预留'],['reservedFCTransfer','调拨预留'],['erpInboundWorking','ERP入库处理中'],['erpInboundWaitShipped','ERP待发运'],['inboundQuantity','在途'],['defectiveQuantity','不良品']] }
let applied = decode(location.search), draft = structuredClone(applied), options = null, optionError = ''
let sales = null, ads = null, salesError = '', adsError = '', adType = 'all', activeCurrency = undefined, activeMetric = 'sales'
let adCurrencyIndex = 0, adMetric = 'cost'
let salesRequest = null, adsRequest = null, salesRevision = 0, adsRevision = 0
const dirty = () => JSON.stringify(applied) !== JSON.stringify(draft)
const money = (raw, currency) => raw === null ? '未知' : `${number(raw)} ${currency || '币种未知'}`
const number = raw => raw === null ? '未知' : new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(raw))
const percent = raw => raw === null ? '未知' : `${number(String(Number(raw) * 100))}%`
const chip = (text, tone = '') => $('span', `chip ${tone}`, text)
const card = (title, subtitle = '') => { const node = $('section', 'card'), head = $('div', 'card-head'); head.append($('h2', '', title)); if (subtitle) head.append($('span', 'hint', subtitle)); node.append(head); return node }
const notice = (text, error = false) => $('div', `state ${error ? 'error' : 'warn'}`, text)
function saveQuery() { const params = new URLSearchParams(location.search); for (const [key, value] of new URLSearchParams(encode(applied))) params.set(key, value); history.pushState(null, '', `${location.pathname}?${params}${location.hash || '#overview'}`) }
const textField = value => typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, 400) : null
/** Keeps status/code/detail/context of a failed read so the business modules keep their own semantics. */
async function readError(response) {
  const body = await response.json().catch(() => null)
  const record = body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}
  const reason = textField(record.reason) ?? textField(record.unavailableReason) ?? textField(record.title) ?? textField(record.message)
  const error = new Error(`HTTP ${response.status}${reason ? `：${reason}` : ''}，读取未成功`)
  error.name = 'ReadError'
  error.status = response.status
  error.code = textField(record.code) ?? textField(record.blockCode) ?? textField(record.errorCode)
  error.detail = textField(record.detail)
  error.context = record.context ?? null
  error.reason = reason
  return error
}
async function read(path, payload, signal) {
  const response = await fetch(path, { method: payload ? 'POST' : 'GET', credentials: 'same-origin', headers: payload ? { 'Content-Type': 'application/json' } : {}, body: payload ? JSON.stringify(payload) : undefined, signal })
  if (!response.ok) throw await readError(response)
  if (response.status === 204) return null
  return response.json()
}
function setNav(open) { shell.classList.toggle('nav-open', open); menu.setAttribute('aria-expanded', String(open)) }
menu.addEventListener('click', () => setNav(!shell.classList.contains('nav-open')))
document.addEventListener('keydown', event => { if (event.key === 'Escape') setNav(false) })
for (const [group, links] of navGroups) { const block = $('div', 'nav-group'); block.append($('h2', '', group)); for (const [label, id] of links) { const a = $('a', 'nav-link'); a.href = `#${id}`; a.append($('span', 'nav-icon', id === 'overview' ? '◈' : '◇'), $('span', '', label)); block.append(a) } nav.append(block) }
const shade = $('div', 'mobile-shade'); shade.addEventListener('click', () => setNav(false)); shell.append(shade)
const currentUrl = () => `${location.pathname}${location.search}${location.hash}`
function writeUrl(url) { history.replaceState(null, '', url) }
function subscribe(handler) { window.addEventListener('popstate', handler); window.addEventListener('hashchange', handler) }
function showRoute(id) {
  document.querySelector('#title').textContent = routeTitles.get(id) || '页面未找到'
  nav.querySelectorAll('a').forEach(a => { if (a.getAttribute('href') === `#${id}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current') })
  setNav(false)
}
// Overview state lives in the shell: a changed query drops the previous answer instead of reusing it, and leaving
// the page aborts its in-flight reads.
function overviewStop() { salesRequest?.abort(); adsRequest?.abort(); salesRevision++; adsRevision++ }
function overviewEnter() {
  const decoded = decode(location.search)
  if (encode(decoded) !== encode(applied)) { applied = decoded; draft = structuredClone(applied); activeCurrency = undefined; sales = null; ads = null; salesError = ''; adsError = '' }
  render()
  if (!options && !optionError) loadOptions()
  if (!sales && !salesError) loadSales()
  if (!ads && !adsError) loadAds()
}
const notFound = { enter() { const box = card('页面未找到'); box.append($('div', 'pending', '该地址不存在。')); main.append(box) }, stop() {} }
const advertising = createAdvertising(main, read)
const pages = Object.assign(
  { overview: { enter: overviewEnter, stop: overviewStop }, campaigns: advertising },
  createAnalyticsPages(main, read),
  createInventoryPages(main, read),
  createMasterdataPages(main, read),
  createAdminPages(main, read),
  { [NOT_FOUND]: notFound },
)
// A page whose canLeave() cannot answer keeps the shell on that page; say so in #main, where the page lives, and
// reuse one banner per attempt instead of stacking them or hiding the refusal in the console.
let leaveNotice = null
function leaveRefused(previous, target, error) {
  const detail = error instanceof Error && typeof error.message === 'string' && error.message.trim() !== '' ? `：${error.message.trim().slice(0, 160)}` : ''
  const text = `无法确认是否离开“${routeTitles.get(previous) || previous}”${detail}；已保留当前页面和未保存的修改，“${routeTitles.get(target) || '目标页面'}”未进入。`
  if (leaveNotice === null || leaveNotice.parentNode !== main) { leaveNotice = notice(text, true); main.append(leaveNotice) } else leaveNotice.textContent = text
}
const router = createRouter({
  pages,
  resolve: createResolver(pages),
  readUrl: currentUrl,
  writeUrl,
  subscribe,
  beforeEnter: () => main.replaceChildren(),
  afterEnter: (previous, next) => showRoute(next),
  onLeaveBlocked: leaveRefused,
})
anchorHistory(history, router)
function makeTable(headers, rows) { const wrap = $('div', 'scroll'), table = $('table', 'metrics-table'), header = $('tr'); headers.forEach(h => header.append($('th', '', h))); const thead = $('thead'); thead.append(header); const tbody = $('tbody'); for (const row of rows) { const tr = $('tr'); row.forEach((v, i) => tr.append($('td', i ? 'num' : '', v))); tbody.append(tr) } table.append(thead, tbody); wrap.append(table); return wrap }
function coverage(meta) { const c = meta.coverage; const lines = []; if (c?.coveredDays !== null && c?.coveredDays !== undefined && c.expectedDays !== null && c.expectedDays !== undefined) lines.push(`日期 ${c.coveredDays}/${c.expectedDays}`); if (c?.missingDates?.length) lines.push(`缺日 ${c.missingDates.join('、')}`); if (meta.completeness === 'partial') lines.push('部分覆盖；其他站点完整性仍需核实'); return lines.join(' · ') }
function graph(series, key, currency) {
  const wrap = $('div', 'chart-scroll')
  if (!series) { wrap.append($('div', 'empty', '当前币种无趋势记录')); return wrap }
  const byDate = new Map(series.points.map(p => [p.date, p.metrics])), dates = []
  for (let d = applied.startDate; d <= applied.endDate; d = addDays(d, 1)) dates.push(d)
  const values = dates.map(d => metric(byDate.get(d), key)), known = values.map(v => v === null ? null : Number(v)), plotted = known.filter(v => v !== null)
  const format = value => ['netMargin', 'acos'].includes(key) ? percent(value) : number(value)
  if (!plotted.length) wrap.append($('div', 'empty', '没有可绘制的已知值；未知和缺日不当作零'))
  else {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('class', 'chart'); svg.setAttribute('viewBox', '0 0 740 240'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `${labels[key] || key}每日趋势 ${currency || ''}，缺值留空`)
    const add = (type, attrs, label) => { const e = document.createElementNS(svg.namespaceURI, type); for (const [name, value] of Object.entries(attrs)) e.setAttribute(name, value); if (label !== undefined) e.textContent = label; svg.append(e); return e }
    const low = Math.min(0, ...plotted), high = Math.max(1, ...plotted), span = high - low
    for (let i = 0; i < 4; i++) { const y = 22 + i * 58; add('line', { x1: 74, y1: y, x2: 730, y2: y, stroke: '#e6ebf2', 'stroke-dasharray': '4 4' }); add('text', { x: 3, y: y + 4 }, format(String(high - span * i / 3))) }
    let segment = []
    const draw = () => { if (segment.length > 1) add('polyline', { points: segment.join(' '), fill: 'none', stroke: '#2563eb', 'stroke-width': 2.5 }); segment = [] }
    known.forEach((value, i) => { if (value === null) { draw(); return } const x = 76 + i * 650 / Math.max(1, known.length - 1), y = 196 - (value - low) / span * 174; segment.push(`${x},${y}`); const dot = add('circle', { cx: x, cy: y, r: 2.5, fill: '#2563eb' }); const title = document.createElementNS(svg.namespaceURI, 'title'); title.textContent = `${dates[i]} · ${format(values[i])} ${currency || ''}`; dot.append(title) })
    draw(); add('text', { x: 74, y: 231 }, dates[0]); add('text', { x: 627, y: 231 }, dates.at(-1)); wrap.append(svg)
  }
  const details = $('details', 'trend-details'); details.append($('summary', '', `每日数据 · ${dates.length - plotted.length} 天缺值`), makeTable(['日期', `${labels[key] || key} ${currency || ''}`], dates.map((date, i) => [date, format(values[i])])))
  wrap.append(details); return wrap
}
function stockPanel(position, kind) {
  const box = card(kind === 'fba' ? 'FBA 当前库存' : '国内仓当前库存', `${position.asOf || '时间未知'} · ${position.source}`), body = $('div', 'card-body')
  body.append(chip(position.state === 'available' ? '已发布快照' : position.state === 'empty' ? '快照无行' : '不可用'))
  body.append($('p', 'hint', `数据集 ${position.dataset || '未知'} · 快照 ${position.snapshot || '未知'} · 来源行数 ${number(position.rows ?? null)}`))
  if (position.state === 'available') {
    if (position.unitState !== 'single') body.append(notice(`库存单位未知或混合：${position.unitReasonCode || '原因未提供'}；不合计。`))
    else { const rows = stockKeys[kind].map(([key, label]) => ({ label, value: metric(position.totals, key) })); body.append(stockBars(rows, kind === 'fba' ? '#2563eb' : '#10b981'), makeTable(['余额项目', '数量（来源单位）'], rows.map(row => [row.label, number(row.value)]))) }
    const categories = position.byCategory || []
    if (categories.length) {
      const select = $('select'), title = $('label', 'field'), detail = $('div')
      for (const [key, label] of stockKeys[kind]) { const o = $('option', '', label); o.value = key; select.append(o) }
      const draw = () => { const rows = categories.map(bucket => ({ label: bucket.kind === 'unclassified' ? '未分类' : bucket.label || bucket.key, value: bucket.unitState === 'single' ? metric(bucket.metrics, select.value) : null })); detail.replaceChildren(stockBars(rows, kind === 'fba' ? '#2563eb' : '#10b981'), makeTable(['分类', '来源行数', '数量', '单位状态/原因'], categories.map((bucket, i) => [rows[i].label, number(bucket.rows ?? null), number(rows[i].value), `${bucket.unitState || '未知'}${bucket.unitReasonCode ? ' · ' + bucket.unitReasonCode : ''}`]))) }
      select.addEventListener('change', draw); title.append($('span', '', '按分类查看余额'), select); body.append(title, detail); draw()
    } else body.append($('p', 'hint', '无分类明细'))
    body.append($('p', 'hint', '余额项目可能重叠，不求和。销售日期及站点筛选不应用于此快照。'))
  }
  box.append(body); return box
}
function filters() {
  const box = card('查询范围', '应用后更新销售与广告；库存使用当前快照'), form = $('form', 'filters')
  const field = (name, control) => { const label = $('label', 'field'); label.append($('span', '', name), control); return label }
  const preset = $('select'), from = $('input'), to = $('input'), site = $('select'), currency = $('select'), include = $('input')
  for (const [value, label] of [['last7','近7天'],['last14','近14天'],['last30','近30天'],['last60','近60天'],['monthToDate','本月至今'],['lastMonth','上月'],['custom','自定义']]) { const o = $('option', '', label); o.value = value; preset.append(o) }
  from.type = to.type = 'date'; include.type = 'checkbox'; site.multiple = true; site.size = 3
  const capability = options?.conversion
  for (const cur of currencies) { const o = $('option', '', cur === 'original' ? '来源原币' : cur); o.value = cur; o.disabled = cur !== 'original' && (capability?.state !== 'available' || (capability.currencies.length > 0 && !capability.currencies.includes(cur))); currency.append(o) }
  currency.disabled = capability?.state !== 'available'
  for (const option of options?.sites || []) { const o = $('option', '', option.label); o.value = option.id; site.append(o) }
  for (const id of draft.siteIds) if (![...site.options].some(o => o.value === id)) { const o = $('option', '', `${id}（当前选项未返回）`); o.value = id; site.append(o) }
  site.disabled = options?.status !== 'available'
  const info = $('span', 'draft-info hint')
  const sync = () => { preset.value = draft.preset; from.value = draft.startDate; to.value = draft.endDate; for (const o of site.options) o.selected = draft.siteIds.includes(o.value); include.checked = draft.includeToday; currency.value = draft.displayCurrency }
  const update = () => { draft = { preset: preset.value, startDate: from.value, endDate: to.value, includeToday: include.checked, displayCurrency: currency.value, siteIds: [...site.selectedOptions].map(o => o.value) }; info.textContent = dirty() ? '筛选未应用；下方是已应用范围' : '' }
  const resolve = () => { if (preset.value !== 'custom') { const dates = range(preset.value, include.checked); from.value = dates.startDate; to.value = dates.endDate } update() }
  preset.addEventListener('change', resolve); include.addEventListener('change', resolve)
  for (const control of [from, to, site, currency]) control.addEventListener('change', () => { if (control === from || control === to) preset.value = 'custom'; update() })
  const apply = $('button', 'btn primary', '应用查询'), discard = $('button', 'btn', '放弃改动'), reset = $('button', 'btn', '重置草稿'), clear = $('button', 'btn', '全部站点')
  apply.type = 'submit'; discard.type = reset.type = clear.type = 'button'
  discard.addEventListener('click', () => { draft = structuredClone(applied); sync(); update() })
  reset.addEventListener('click', () => { draft = defaults(); sync(); update() })
  clear.addEventListener('click', () => { for (const o of site.options) o.selected = false; update() })
  form.append(field('时间', preset), field('起始', from), field('结束', to), field('站点（多选；不选为全部）', site), clear, field('币种', currency), field('含今日', include), apply, discard, reset, info)
  form.addEventListener('submit', event => { event.preventDefault(); update(); const issue = valid(draft); if (issue) { info.textContent = issue; return } applied = structuredClone(draft); saveQuery(); activeCurrency = undefined; loadSales(); loadAds() })
  form.addEventListener('keydown', event => { if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); form.requestSubmit() } })
  box.append(form); sync(); if (optionError) { box.append(notice(optionError, true), retryButton('重试选项', loadOptions)) }
  if (options?.status === 'unavailable') box.append(notice(options.reason || '站点选项不可用，保留原筛选；不擅自改为全部站点'))
  if (capability?.state !== 'available') box.append(notice(`${capability?.unavailableReason || '换汇能力尚不可用'}；当前请求仍为 ${draft.displayCurrency}，以响应实际币种为准。`))
  return box
}
function retryButton(label, action) { const b = $('button', 'btn', label); b.type = 'button'; b.addEventListener('click', action); return b }
function render() {
  if ((location.hash.slice(1) || 'overview') !== 'overview') return
  main.replaceChildren(filters())
  const scope = $('div', 'scope')
  scope.append(chip(`${applied.startDate} — ${applied.endDate}`), chip(applied.displayCurrency === 'original' ? '来源原币' : applied.displayCurrency), chip(applied.siteIds.length ? `已选 ${applied.siteIds.length} 个站点` : '全部站点'), chip('库存独立快照', 'muted'))
  main.append(scope)
  if (dirty()) main.append(notice('草稿筛选尚未应用；下方结果属于已应用查询'))
  if (salesError) main.append(notice(salesError, true), retryButton('重试总览', loadSales))
  if (!sales && !salesError) main.append($('div', 'state', '正在读取总览数据…'))
  if (sales) {
    const { response, totals, trend, inventory } = sales
    if (response.completeness === 'partial' || sales.sales.state === 'partial') main.append(notice(coverage(response) || '销售部分覆盖'))
    if (response.completeness === 'unavailable' || sales.sales.state === 'unavailable') main.append(notice(response.unavailableReason || '销售不可用'))
    main.append(sourceDetails(response, '销售来源与换汇'))
    if (sales.sales.state === 'empty') main.append(notice('所选范围没有已发布销售记录；不代表销量或金额为零。'))
    if (['available', 'partial'].includes(sales.sales.state)) {
      if (!totals.length) main.append(notice('所选范围暂无已发布的销售金额行'))
      else {
        const choices = $('div', 'seg')
        for (const entry of totals) {
          const button = $('button', '', entry.currency || '币种未知')
          button.type = 'button'
          button.setAttribute('aria-pressed', String(entry.currency === (activeCurrency === undefined ? totals[0].currency : activeCurrency)))
          button.addEventListener('click', () => { activeCurrency = entry.currency; render() })
          choices.append(button)
        }
        main.append(choices)
        const line = totals.find(x => x.currency === (activeCurrency === undefined ? totals[0].currency : activeCurrency)) || totals[0]
        const kpis = $('div', 'kpis')
        for (const key of keys) {
          const item = $('button', 'card kpi')
          item.type = 'button'
          item.setAttribute('aria-pressed', String(activeMetric === key))
          item.append($('span', '', labels[key]), $('strong', '', key === 'units' ? number(metric(line.metrics, key)) : key === 'netMargin' ? percent(metric(line.metrics, key)) : money(metric(line.metrics, key), line.currency)), $('small', '', key === activeMetric ? '当前趋势指标' : '查看趋势'))
          item.addEventListener('click', () => { activeMetric = key; render() })
          kpis.append(item)
        }
        main.append(kpis)
        const pair = $('div', 'two'), series = trend.find(x => x.currency === line.currency) || null
        const plot = card(`${labels[activeMetric]} · 按日趋势`, line.currency || '币种未知')
        plot.append(graph(series, activeMetric, line.currency))
        const provenance = card('销售来源与覆盖', '独立于广告'), detail = $('div', 'card-body')
        detail.append($('p', 'subtitle', `来源截至：${sales.sales.asOf || response.asOf || '未知'}`), $('p', 'subtitle', `完整性：${response.completeness} · ${coverage(response) || '覆盖明细未提供'}`), $('p', 'subtitle', '未知与缺日留空，不补 0，也不从广告推算利润。'))
        provenance.append(detail)
        pair.append(plot, provenance)
        main.append(pair)
      }
    }
    const stock = $('div', 'two')
    stock.append(stockPanel(inventory.fba, 'fba'), stockPanel(inventory.domestic, 'domestic'))
    main.append(stock)
  }
  const box = card('广告概览 · 独立请求'), content = $('div', 'card-body'), choice = $('div', 'seg')
  for (const value of ['all', 'SP', 'SB', 'SD']) {
    const button = $('button', '', value === 'all' ? '全部' : value)
    button.type = 'button'
    button.setAttribute('aria-pressed', String(value === adType))
    button.addEventListener('click', () => { adType = value; loadAds() })
    choice.append(button)
  }
  content.append(choice)
  if (adsError) content.append(notice(adsError, true), retryButton('重试广告', loadAds))
  else if (!ads) content.append($('div', 'empty', '正在读取广告数据…'))
  else {
    if (ads.response.completeness === 'partial') content.append(notice(coverage(ads.response) || '广告部分覆盖'))
    if (ads.response.completeness === 'unavailable') content.append(notice(ads.response.unavailableReason || '广告不可用'))
    content.append(sourceDetails(ads.response, '广告来源与换汇'))
    if (ads.totals.length) {
      content.append(makeTable(['币种', '广告花费', '广告销售', '广告订单', 'ACOS'], ads.totals.map(line => [line.currency || '未知', money(metric(line.metrics, 'cost'), line.currency), money(metric(line.metrics, 'adSales'), line.currency), number(metric(line.metrics, 'adOrders')), percent(metric(line.metrics, 'acos'))])))
      const currencyChoice = $('div', 'seg'), metricChoice = $('div', 'seg')
      if (adCurrencyIndex >= ads.totals.length) adCurrencyIndex = 0
      ads.totals.forEach((line, index) => { const b = retryButton(line.currency || '币种未知', () => { adCurrencyIndex = index; render() }); b.setAttribute('aria-pressed', String(index === adCurrencyIndex)); currencyChoice.append(b) })
      for (const [key, label] of [['cost','花费'],['adSales','广告销售'],['acos','ACOS']]) { const b = retryButton(label, () => { adMetric = key; render() }); b.setAttribute('aria-pressed', String(key === adMetric)); metricChoice.append(b) }
      const currency = ads.totals[adCurrencyIndex].currency
      const series = ads.trend.find(line => line.currency === currency) || null
      content.append(currencyChoice, advertisingChart(series, applied.startDate, applied.endDate, currency), metricChoice, graph(series, adMetric, currency), $('p', 'hint', '广告销售不等于全店销售，广告花费不再从 ERP 净利润中二次扣减。不同币种不相加。'))
    } else content.append($('div', 'empty', '当前筛选无广告金额行；不代表销售额为零'))
  }
  box.append(content)
  main.append(box)
}
function sourceDetails(response, title) {
  const details = $('details', 'source-details'), conversion = response.conversion
  details.append($('summary', '', title), $('p', 'hint', `来源 ${response.source || '未知'} · 截至 ${response.asOf || '未知'} · 完整性 ${response.completeness} · ${coverage(response) || '覆盖明细未提供'}`))
  if (conversion) details.append($('p', 'hint', `请求 ${conversion.requested || applied.displayCurrency} · 实际 ${conversion.applied} · 汇率来源 ${conversion.rateSource || '未提供'} · 汇率截至 ${conversion.rateAsOf || '未提供'}${conversion.unavailableReason ? ' · ' + conversion.unavailableReason : ''}`))
  else details.append($('p', 'hint', '响应未提供转换说明；金额按来源币种解释，不宣称已完成换汇。'))
  if (response.warnings?.length) { const list = $('ul', 'notice-list'); response.warnings.forEach(warning => list.append($('li', '', warning))); details.append(list) }
  if (response.queryEcho) details.append($('pre', 'query-echo', JSON.stringify(response.queryEcho, null, 2)))
  return details
}
async function loadOptions() { try { options=parseOptions(await read('/api/sales/options'));optionError='' } catch(error){optionError=error.message}render() }
function loadSales() { const issue=valid(applied); if(issue){salesRequest?.abort(); salesRevision++; sales=null; salesError=issue; render(); return} const id=++salesRevision; salesRequest?.abort(); salesRequest=new AbortController(); sales=null;salesError='';render();const query={...applied,siteIds:[...applied.siteIds]};read('/api/overview/query',query,salesRequest.signal).then(raw=>{if(id!==salesRevision)return;sales=parseOverview(raw,query);render()}).catch(error=>{if(id!==salesRevision||error.name==='AbortError')return;salesError=error.message;render()}) }
function loadAds() { const issue=valid(applied); if(issue){adsRequest?.abort(); adsRevision++; ads=null; adsError=issue; render(); return} const id=++adsRevision; adsRequest?.abort(); adsRequest=new AbortController(); ads=null;adsError='';render();const q=applied;const scope={displayCurrency:q.displayCurrency,adType,campaignState:'all',targetingMode:'all',preset:q.preset,startDate:q.startDate,endDate:q.endDate,shopIds:[],siteIds:[...q.siteIds],campaignText:'',campaignIds:[],portfolioIds:[],ownerIds:[],asinText:'',skuText:'',comparisonEnabled:false};read('/api/ads/overview/query',scope,adsRequest.signal).then(raw=>{if(id!==adsRevision)return;ads=parseAds(raw,scope);render()}).catch(error=>{if(id!==adsRevision||error.name==='AbortError')return;adsError=error.message;render()}) }
void router.start()
