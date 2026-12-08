// 异常监控: GET /api/overview/anomalies (backend owns every rule; this page only presents it).
import {
  $, btn, chip, card, noticeEl, emptyEl, textInput, selectEl, pagerEl, tableEl, metricText, num, pctStr, count,
  writeNamespace, readSearch, nsGet, addDays, sourceDetails, api, DASH, UNKNOWN, isIsoDate,
} from './common.js'

export const SECTIONS = [['turnover', '库存周转'], ['profit', '净利润'], ['advertising', '广告']]
export const REGIONS = [['all', '全部'], ['UK', 'UK'], ['EU', 'EU']]
export const RULES = {
  turnover: ['slowStock', 'noSales4d', 'lowStock'],
  profit: ['netLoss', 'lowNetMargin', 'marginDrop'],
  advertising: ['clicksNoOrders', 'zeroOrderWatch', 'lowCvr', 'highCpa', 'highTacos'],
}
const RULE_TEXT = {
  all: '全部规则', slowStock: '滞销库存', noSales4d: '4天无销量', lowStock: '低库存',
  netLoss: '净亏损', lowNetMargin: '低净利率', marginDrop: '净利率下降',
  clicksNoOrders: '有点击无订单', zeroOrderWatch: '零订单观察', lowCvr: '低转化率', highCpa: '高CPA', highTacos: '高TACOS',
}
const REASON_TEXT = {
  missingSalesDays: '缺少销售日期', missingSalesValues: '缺少销售值', missingStock: '缺少库存', unmappedMarket: '站点未映射',
  missingFx: '缺少汇率', missingAdDays: '缺少广告日期', missingAdValues: '缺少广告值', unverifiedMarketCoverage: '站点覆盖未核实',
}
const PAGE_SIZES = [25, 50, 100]
export const ASIN_MAX = 50
export const ruleLabel = code => RULE_TEXT[code] || code
export const reasonLabel = code => REASON_TEXT[code] || code
export const ruleFilters = section => ['all', ...(RULES[section] || [])]
export const anomalyDefaults = () => ({ section: 'turnover', region: 'all', asin: '', rule: 'all', page: 1, pageSize: 50 })
export const normalizeAsin = value => String(value || '').trim().toUpperCase()

export function decodeAnomalies(search) {
  const query = anomalyDefaults(), params = readSearch(search)
  const section = nsGet(params, 'an', 'tab'), region = nsGet(params, 'an', 'region'), rule = nsGet(params, 'an', 'rule')
  if (SECTIONS.some(([key]) => key === section)) query.section = section
  if (REGIONS.some(([key]) => key === region)) query.region = region
  query.asin = normalizeAsin(nsGet(params, 'an', 'asin') || '').slice(0, ASIN_MAX)
  if (ruleFilters(query.section).includes(rule)) query.rule = rule
  const page = Number(nsGet(params, 'an', 'page')), size = Number(nsGet(params, 'an', 'size'))
  if (Number.isSafeInteger(page) && page > 0) query.page = page
  if (PAGE_SIZES.includes(size)) query.pageSize = size
  return query
}
export const encodeAnomalies = query => ({ tab: query.section, region: query.region, asin: query.asin, rule: query.rule, page: query.page, size: query.pageSize })
/** Envelope + echo + window + row invariants of the fixed anomalies contract. */
export function parseAnomalies(raw, query) {
  if (!raw || typeof raw !== 'object') throw new Error('响应不是有效对象')
  if (!Array.isArray(raw.rows)) throw new Error('响应缺少 rows')
  const echo = raw.queryEcho
  if (!echo) throw new Error('响应缺少 queryEcho')
  for (const key of ['section', 'region', 'asin', 'rule', 'page', 'pageSize']) if (echo[key] !== query[key]) throw new Error(`响应回显 ${key} 与请求不一致`)
  if (!isIsoDate(raw.endDate)) throw new Error('响应 endDate 无效')
  if (!raw.windows?.d7 || raw.windows.d7.end !== raw.endDate || raw.windows.d7.start !== addDays(raw.endDate, -6)) throw new Error('d7 窗口与 endDate 不一致')
  if (raw.windows.d14.start !== addDays(raw.endDate, -13) || raw.windows.d14.end !== raw.endDate) throw new Error('d14 窗口与 endDate 不一致')
  if (raw.rows.length > query.pageSize) throw new Error('返回行数超过分页上限')
  if (Number(raw.total) < raw.rows.length) throw new Error('total 小于返回行数')
  const keys = new Set()
  for (const row of raw.rows) {
    if (!row.key || keys.has(row.key)) throw new Error('行 key 缺失或重复')
    keys.add(row.key)
    if ((row.kind === 'campaign') !== (row.campaign !== null)) throw new Error('campaign 与 kind 不一致')
    if (row.kind === 'asin' && row.asin === null) throw new Error('ASIN 行为空')
    if ((row.sellableDaysState === 'finite') !== (row.sellableDays !== null)) throw new Error('sellableDays 状态与值不一致')
  }
  return raw
}
export const splitByKind = rows => ({ asin: rows.filter(row => row.kind === 'asin'), campaign: rows.filter(row => row.kind === 'campaign') })
export const presentError = error => {
  const message = String(error?.message || error)
  if (/404|HTTP 404/.test(message)) return '接口不存在（当前运行的服务端可能尚未提供异常监控路由）'
  if (/HTTP 5/.test(message)) return `服务端不可用或读取失败：${message}`
  return message
}
export function emptyKind(response) {
  if (!response || response.rows.length > 0) return null
  if (response.total > 0) return 'pageBeyond'
  if (response.completeness === 'unavailable') return 'unavailable'
  if (response.quality.assessedCount === 0) return 'none'
  if (response.quality.unassessableCount > 0 && response.completeness !== 'complete') return 'incomplete'
  if (response.quality.assessedCount === 0 && response.quality.unassessableCount > 0) return 'unassessable'
  return 'noItems'
}
export const evidenceView = row => {
  const proofs = row.ruleCoverage ?? row.ruleCodes.map(code => ({ ruleCode: code, state: row.coverage.state, missingDates: row.coverage.missingDates, reasonCodes: row.coverage.reasonCodes }))
  return proofs.map(proof => {
    const parts = []
    if (proof.missingDates?.length) parts.push(`缺日 ${proof.missingDates.join('、')}`)
    if (proof.reasonCodes?.length) parts.push(`原因 ${proof.reasonCodes.map(reasonLabel).join('、')}`)
    return { rule: proof.ruleCode, state: proof.state, text: parts.join(' · ') || '证据完整' }
  })
}
const cell = (value, kind, currency) => {
  if (value === null || value === undefined) return $('span', 'na-missing', DASH)
  const text = kind === 'integer' ? count(value) : kind === 'percent' ? pctStr(value) : kind === 'currency' ? `${num(value)} ${currency || ''}`.trim() : num(value)
  return $('span', kind === 'percent' || kind === 'integer' ? '' : 'na-num', text)
}
const productCell = row => {
  const box = $('span', 'na-product')
  box.append($('strong', 'na-asin', row.asin || DASH), $('span', 'na-title', row.title || (row.asin ? '' : '无标题')))
  if (row.campaign) {
    const camp = $('span', 'na-sub')
    camp.append($('span', 'chip', row.region), $('span', '', ` · ${row.campaign.adType} · ${row.campaign.name || '未命名活动'}`))
    box.append(camp)
  } else box.append($('span', 'na-sub', `${row.region} · ${row.sourceAccount}`))
  return box
}
const rulesCell = codes => {
  const box = $('span', 'na-rules')
  for (const code of codes) box.append($('span', 'chip warn', ruleLabel(code)))
  return box
}
const evidenceCell = row => {
  const box = $('ul', 'na-evidence')
  for (const proof of evidenceView(row)) {
    box.append($('li', '', `${ruleLabel(proof.rule)} · ${proof.state === 'complete' ? '证据完整' : proof.text}`))
  }
  return box
}
const sellable = row => row.sellableDaysState === 'infinite' ? '无限' : row.sellableDaysState === 'missing' ? DASH : num(row.sellableDays)

export function createAnomalies(main, read) {
  const request = api(read)
  let applied = decodeAnomalies(''), draft = structuredClone(applied), data = null, error = '', loading = false
  let controller = null, revision = 0, active = false, cache = null

  const save = (replace = false) => writeNamespace('an', encodeAnomalies(applied), replace)
  async function load() {
    controller?.abort(); revision += 1
    const id = revision
    controller = new AbortController()
    error = ''; loading = true
    data = null
    render()
    const query = structuredClone(applied), key = JSON.stringify(query)
    try {
      if (cache && cache.key === key && Date.now() - cache.at < 60000) {
        data = cache.data
      } else {
        data = parseAnomalies(await request.get('/api/overview/anomalies', query, controller.signal), query)
        cache = { key, at: Date.now(), data }
      }
      if (id !== revision || !active) return
      loading = false
      render()
    } catch (caught) {
      if (id !== revision || caught.name === 'AbortError') return
      loading = false
      error = presentError(caught)
      render()
    }
  }
  const apply = next => {
    applied = { ...applied, ...next }
    save(true)
    load()
  }
  const patchDraft = next => { draft = { ...draft, ...next }; render() }

  function context(response) {
    const box = $('div', 'na-context')
    if (!response) return box
    box.append(
      chip(`业务日 ${response.businessDate}`), chip(`分析日 ${response.endDate}`),
      chip(`库存截至 ${response.stockAsOf || UNKNOWN}`, 'muted'),
      chip(`d7 ${response.windows.d7.start}~${response.windows.d7.end}`), chip(`d14 ${response.windows.d14.start}~${response.windows.d14.end}`, 'muted'),
      chip(`已评估 ${response.quality.assessedCount} · 无法评估 ${response.quality.unassessableCount}`, response.quality.unassessableCount ? 'warn' : 'muted'),
      chip(`完整性 ${response.completeness}`, response.completeness === 'complete' ? 'muted' : 'warn'),
    )
    if (response.quality.reasons?.length) box.append($('span', 'hint', `数据原因：${response.quality.reasons.map(reasonLabel).join('、')}`))
    return box
  }

  function tables(response) {
    const wrap = $('div', 'na-tables')
    if (response.queryEcho.section === 'turnover') {
      const dates = Array.from({ length: 7 }, (_, index) => addDays(response.endDate, index - 6))
      const head = [[
        { text: '商品', rowspan: 2 }, { text: '规则', rowspan: 2 }, { text: '库存', colspan: 4, cls: 'na-group' },
        { text: '每日销量', colspan: 7, cls: 'na-group' }, { text: '币种', rowspan: 2 }, { text: '广告（7天）', colspan: 6, cls: 'na-group' },
        { text: '销售与利润（7天）', colspan: 3, cls: 'na-group' }, { text: '证据', rowspan: 2 },
      ], ['可售', '加权日均', '可售天数', '零销天数', ...dates.map(date => date.slice(5)), '曝光', '点击', 'CTR', '广告订单', 'CVR', '花费', '销售额', '净利润', '净利率']]
      const rows = response.rows.map(row => {
        const byDate = new Map(row.dailySales.map(entry => [entry.date, entry.units]))
        return [
          productCell(row), rulesCell(row.ruleCodes), cell(row.available, 'decimal'), cell(row.weightedDailyUnits, 'decimal'), sellable(row), row.zeroSalesDays === null ? DASH : `${row.zeroSalesDays}${row.zeroSalesDays >= 14 ? '+' : ''}`,
          ...dates.map(date => cell(byDate.get(date) ?? null, 'decimal')), row.currency || UNKNOWN,
          cell(row.metrics.impressions, 'integer'), cell(row.metrics.clicks, 'integer'), cell(row.metrics.ctr, 'percent'), cell(row.metrics.adOrders, 'integer'), cell(row.metrics.cvr, 'percent'), cell(row.metrics.adSpend, 'currency', row.currency),
          cell(row.metrics.sales, 'currency', row.currency), cell(row.metrics.netProfit, 'currency', row.currency), cell(row.metrics.netMargin, 'percent'), evidenceCell(row),
        ]
      })
      wrap.append(tableEl({ head, rows, cls: 'metrics-table na-anomaly-table', caption: '库存周转异常' }))
    } else if (response.queryEcho.section === 'profit') {
      const head = [['商品', '窗口', '规则', '销售额', '净利润', '净利率', '前期净利率', '广告花费', 'TACOS', '币种', '证据']]
      const rows = response.rows.map(row => [productCell(row), row.periodDays ? `${row.periodDays}天` : DASH, rulesCell(row.ruleCodes),
        cell(row.metrics.sales, 'currency', row.currency), cell(row.metrics.netProfit, 'currency', row.currency), cell(row.metrics.netMargin, 'percent'),
        cell(row.previousNetMargin, 'percent'), cell(row.metrics.adSpend, 'currency', row.currency), cell(row.metrics.tacos, 'percent'), row.currency || UNKNOWN, evidenceCell(row)])
      wrap.append(tableEl({ head, rows, cls: 'metrics-table na-anomaly-table', caption: '净利润异常' }))
    } else {
      const split = splitByKind(response.rows)
      if (split.campaign.length || response.rows.length === 0) {
        const head = [['活动', 'ASIN', '窗口', '规则', '曝光', '点击', 'CTR', '广告订单', 'CVR', '花费', 'CPA', '币种', '证据']]
        const rows = split.campaign.map(row => [productCell(row), (row.campaign.asins || []).slice(0, 4).join('、') || DASH, row.periodDays ? `${row.periodDays}天` : DASH, rulesCell(row.ruleCodes),
          cell(row.metrics.impressions, 'integer'), cell(row.metrics.clicks, 'integer'), cell(row.metrics.ctr, 'percent'), cell(row.metrics.adOrders, 'integer'), cell(row.metrics.cvr, 'percent'),
          cell(row.metrics.adSpend, 'currency', row.currency), cell(row.metrics.cpa, 'currency', row.currency), row.currency || UNKNOWN, evidenceCell(row)])
        wrap.append($('h3', 'na-panel-title', `活动异常（${split.campaign.length}）`), tableEl({ head, rows, cls: 'metrics-table na-anomaly-table', caption: '活动异常' }))
      }
      if (split.asin.length || response.rows.length === 0) {
        const head = [['商品', '窗口', '规则', '销售额', '广告花费', 'TACOS', '币种', '证据']]
        const rows = split.asin.map(row => [productCell(row), row.periodDays ? `${row.periodDays}天` : DASH, rulesCell(row.ruleCodes),
          cell(row.metrics.sales, 'currency', row.currency), cell(row.metrics.adSpend, 'currency', row.currency), cell(row.metrics.tacos, 'percent'), row.currency || UNKNOWN, evidenceCell(row)])
        wrap.append($('h3', 'na-panel-title', `ASIN TACOS 异常（${split.asin.length}）`), tableEl({ head, rows, cls: 'metrics-table na-anomaly-table', caption: 'ASIN TACOS 异常' }))
      }
    }
    return wrap
  }

  function render() {
    if (!active) return
    const root = $('div', 'next-analytics na-anomalies')
    main.replaceChildren(root)
    const tabs = $('div', 'seg')
    for (const [key, label] of SECTIONS) {
      const button = btn(label, () => apply({ section: key, rule: 'all', page: 1 }))
      button.setAttribute('aria-pressed', String(key === applied.section))
      tabs.append(button)
    }
    root.append(tabs)
    const { root: bar, body } = card('筛选', '规则与站点即时生效；ASIN 文本按回车或搜索应用')
    const regionSeg = $('div', 'seg')
    for (const [key, label] of REGIONS) {
      const button = btn(label, () => apply({ region: key, page: 1 }))
      button.setAttribute('aria-pressed', String(key === applied.region))
      regionSeg.append(button)
    }
    const chips = $('div', 'na-chips')
    for (const code of ruleFilters(applied.section)) {
      const button = btn(ruleLabel(code), () => { if (code !== applied.rule) apply({ rule: code, page: 1 }) }, `na-chip${code === applied.rule ? ' na-chip--on' : ''}`)
      button.setAttribute('aria-pressed', String(code === applied.rule))
      chips.append(button)
    }
    const asin = textInput({ value: draft.asin, maxLength: ASIN_MAX, placeholder: 'ASIN 子串（大写，最多 50）', onInput: value => patchDraft({ asin: normalizeAsin(value) }) })
    const search = btn('搜索', () => apply({ asin: normalizeAsin(draft.asin).slice(0, ASIN_MAX), page: 1 }), 'btn primary')
    search.disabled = normalizeAsin(draft.asin).length > ASIN_MAX
    asin.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); search.click() } })
    const actions = $('div', 'na-actions')
    actions.append(inlineRegion(regionSeg), chips.length ? chips : null, $('span', 'na-field-label', 'ASIN'), asin, search)
    if (JSON.stringify(draft) !== JSON.stringify(applied)) actions.append($('span', 'na-dirty', '筛选未应用'), btn('放弃改动', () => { draft = structuredClone(applied); render() }))
    const refresh = btn(loading ? '读取中…' : '刷新', () => { cache = null; load() })
    refresh.disabled = loading
    actions.append(refresh)
    body.append(actions, context(data))
    root.append(bar)
    if (error) root.append(noticeEl(error, 'error'), btn('重试', () => { cache = null; load() }))
    if (!data && !error) root.append(noticeEl(loading ? '正在读取异常数据…' : '尚无数据', 'warn'))
    if (data) {
      if (data.warnings?.length) root.append(noticeEl(`警告：${data.warnings.join('；')}`, 'warn'))
      root.append(sourceDetails(data, '来源、覆盖与查询回显'))
      const empty = emptyKind(data)
      if (empty === 'pageBeyond') root.append(noticeEl(`第 ${applied.page} 页已超出范围，共 ${data.total} 条`, 'warn'))
      else if (empty === 'none') root.append(noticeEl(`评估完整：已评估 ${data.quality.assessedCount} 条，未发现触发规则；这不等于业务健康结论`, 'warn'))
      else if (empty === 'noItems') root.append(noticeEl('当前范围没有可展示的异常项', 'warn'))
      else if (empty === 'incomplete') root.append(noticeEl(`评估不完整：已评估 ${data.quality.assessedCount}，无法评估 ${data.quality.unassessableCount}；不能称为无异常`, 'warn'))
      else if (empty === 'unassessable') root.append(noticeEl(`全部无法评估（${data.quality.unassessableCount}）；不代表没有异常`, 'error'))
      else if (empty === 'unavailable') root.append(noticeEl('来源不可用；不展示为 0 或健康', 'error'))
      root.append(tables(data))
      if (data.total > 0) root.append(pagerEl({ page: applied.page, pageSize: applied.pageSize, count: data.total, sizes: PAGE_SIZES, disabled: loading, onPage: value => apply({ page: value }), onSize: value => apply({ pageSize: value, page: 1 }), countText: `共 ${data.total} 条` }))
    }
  }
  const inlineRegion = seg => { const box = $('span', 'na-inline'); box.append($('span', 'na-field-label', '站点'), seg); return box }

  return {
    enter() {
      active = true
      applied = decodeAnomalies(typeof location === 'undefined' ? '' : location.search)
      draft = structuredClone(applied)
      data = null; error = ''
      load()
    },
    stop() {
      active = false
      controller?.abort(); controller = null; revision += 1
    },
  }
}
