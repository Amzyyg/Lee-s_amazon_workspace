// 销售分析: independent vanilla-ESM migration of the current sales page.
// Read-only POST /api/sales/{source}/query. Sources are never merged; unknown/missing/zero stay distinct.
import {
  $, btn, chip, card, noticeEl, emptyEl, field, selectEl, textInput, checkInput, tableEl, pagerEl, openDialog,
  metricText, metricTitle, num, count, money, pctStr, PRESETS, presetRange, todayIso, isIsoDate,
  writeNamespace, readSearch, nsGet, nsAll, sourceDetails, api, DASH, UNKNOWN, formatTimestamp, isNode,
} from './common.js'

export const SOURCES = [['salesAnalysis', '销售分析'], ['productAnalyzeMultiIndex', '商品多指标']]
export const SOURCE_IDS = { salesAnalysis: 'salesAnalysis/page', productAnalyzeMultiIndex: 'productAnalyzeMultiIndex/page' }
export const CURRENCIES = ['original', 'CNY', 'EUR', 'GBP', 'USD']
export const GROUPS = [['profit', '利润'], ['sales', '销售'], ['orders', '订单'], ['traffic', '流量'], ['advertising', '广告'], ['refunds', '退款退货']]
export const METRICS = [
  { key: 'netProfit', label: '净利润', group: 'profit', format: 'money', hint: '来源定义的净利润（非毛利）' },
  { key: 'netMargin', label: '净利率', group: 'profit', format: 'percent' },
  { key: 'units', label: '销量', group: 'sales', format: 'integer' },
  { key: 'sales', label: '销售额', group: 'sales', format: 'money' },
  { key: 'actualSales', label: '实际销售额', group: 'sales', format: 'money', hint: '来源定义的实际销售额' },
  { key: 'orders', label: '订单', group: 'orders', format: 'integer' },
  { key: 'adOrders', label: '广告订单', group: 'orders', format: 'integer' },
  { key: 'organicOrders', label: '自然订单', group: 'orders', format: 'integer', hint: '有符号值，缺失不按 0 处理' },
  { key: 'impressions', label: '曝光', group: 'traffic', format: 'integer' },
  { key: 'clicks', label: '点击', group: 'traffic', format: 'integer' },
  { key: 'ctr', label: 'CTR', group: 'traffic', format: 'percent' },
  { key: 'cvr', label: 'CVR', group: 'traffic', format: 'percent' },
  { key: 'adSpend', label: '广告花费', group: 'advertising', format: 'money' },
  { key: 'cpc', label: 'CPC', group: 'advertising', format: 'money' },
  { key: 'acos', label: 'ACOS', group: 'advertising', format: 'percent' },
  { key: 'acoas', label: 'ACOAS', group: 'advertising', format: 'percent' },
  { key: 'refunds', label: '退款', group: 'refunds', format: 'integer' },
  { key: 'refundRate', label: '退款率', group: 'refunds', format: 'percent' },
  { key: 'refundAmount', label: '退款金额', group: 'refunds', format: 'money' },
  { key: 'returns', label: '退货', group: 'refunds', format: 'integer' },
  { key: 'returnRate', label: '退货率', group: 'refunds', format: 'percent' },
]
const SORT_FIELDS = ['asin', 'sku', ...METRICS.map(metric => metric.key)]
const PAGE_SIZES = [25, 50, 100, 200]
export const MAX_TERMS = 200

export function salesDefaults() {
  const range = presetRange('last30', false)
  return {
    source: 'salesAnalysis', preset: 'last30', startDate: range.startDate, endDate: range.endDate, includeToday: false,
    siteIds: [], shopIds: [], ownerIds: [], categoryIds: [], termField: 'asin', asinSkuTerms: [], displayCurrency: 'CNY',
    comparisonEnabled: false, sort: { field: 'sales', direction: 'desc' }, page: 1, pageSize: 50,
  }
}
export function parseTerms(text) {
  return [...new Set(String(text || '').split(/[\r\n,;\t，；]+/).map(term => term.trim()).filter(Boolean))]
}
export function decodeSales(search) {
  const query = salesDefaults()
  const params = readSearch(search)
  const source = nsGet(params, 'sales', 'source')
  if (SOURCES.some(([key]) => key === source)) query.source = source
  const preset = nsGet(params, 'sales', 'preset')
  if (PRESETS.some(([key]) => key === preset)) query.preset = preset
  query.includeToday = nsGet(params, 'sales', 'today') === '1'
  if (query.preset !== 'custom') Object.assign(query, presetRange(query.preset, query.includeToday))
  const from = nsGet(params, 'sales', 'from'), to = nsGet(params, 'sales', 'to')
  if (isIsoDate(from)) query.startDate = from
  if (isIsoDate(to)) query.endDate = to
  query.siteIds = nsAll(params, 'sales', 'sites')
  query.shopIds = nsAll(params, 'sales', 'shops')
  query.ownerIds = nsAll(params, 'sales', 'owners')
  query.categoryIds = nsAll(params, 'sales', 'cats')
  query.termField = nsGet(params, 'sales', 'tf') === 'sku' ? 'sku' : 'asin'
  query.asinSkuTerms = parseTerms(nsGet(params, 'sales', 'terms') || '')
  const currency = nsGet(params, 'sales', 'cur')
  if (CURRENCIES.includes(currency)) query.displayCurrency = currency
  query.comparisonEnabled = nsGet(params, 'sales', 'cmp') === '1'
  const field = nsGet(params, 'sales', 'sort')
  if (SORT_FIELDS.includes(field)) query.sort = { field, direction: nsGet(params, 'sales', 'dir') === 'asc' ? 'asc' : 'desc' }
  else if (field === '') query.sort = null
  const page = Number(nsGet(params, 'sales', 'page')), size = Number(nsGet(params, 'sales', 'size'))
  if (Number.isSafeInteger(page) && page > 0) query.page = page
  if (PAGE_SIZES.includes(size)) query.pageSize = size
  return query
}
export function encodeSales(query) {
  return {
    source: query.source, preset: query.preset, from: query.startDate, to: query.endDate,
    today: query.includeToday, sites: query.siteIds, shops: query.shopIds, owners: query.ownerIds, cats: query.categoryIds,
    tf: query.termField, terms: query.asinSkuTerms.join('\n'), cur: query.displayCurrency, cmp: query.comparisonEnabled,
    sort: query.sort ? query.sort.field : '', dir: query.sort ? query.sort.direction : undefined, page: query.page, size: query.pageSize,
  }
}
export function salesIssues(query) {
  const issues = []
  if (!isIsoDate(query.startDate) || !isIsoDate(query.endDate)) issues.push('请选择有效的起止日期')
  else if (query.startDate > query.endDate) issues.push('起始日期不能晚于结束日期')
  if (!query.includeToday && query.preset === 'custom' && query.endDate >= todayIso()) issues.push('自定义区间包含今天，请显式勾选“含今日”')
  if (query.asinSkuTerms.length > MAX_TERMS) issues.push(`ASIN/SKU 最多 ${MAX_TERMS} 个，当前 ${query.asinSkuTerms.length} 个`)
  return issues
}
/** Envelope + source identity + applied-currency integrity of a real sales response. */
export function parseSales(raw, query) {
  if (!raw || typeof raw !== 'object') throw new Error('响应不是有效对象')
  const expected = SOURCE_IDS[query.source]
  if (raw.source !== expected) throw new Error(`响应来源不符：期望 ${expected}，实际 ${raw.source ?? '缺失'}`)
  if (!Array.isArray(raw.rows)) throw new Error('响应缺少 rows')
  if (raw.page !== query.page || raw.pageSize !== query.pageSize) throw new Error('响应分页与请求不一致')
  const applied = raw.conversion?.applied
  if (applied && applied !== 'original') {
    if (applied !== query.displayCurrency) throw new Error(`响应实际币种 ${applied} 与请求 ${query.displayCurrency} 不一致`)
    raw.rows.forEach((row, index) => {
      if (row.identity?.currency !== applied) throw new Error(`第 ${index + 1} 行币种 ${row.identity?.currency ?? '缺失'} 与已应用换汇 ${applied} 不一致`)
    })
    for (const line of raw.totals || []) if (line.currency !== applied) throw new Error(`合计行币种 ${line.currency ?? '缺失'} 与已应用换汇 ${applied} 不一致`)
  }
  raw.rows.forEach((row, index) => {
    if (row.identity?.sourceId !== expected) throw new Error(`第 ${index + 1} 行来源 ${row.identity?.sourceId ?? '缺失'} 不属于 ${expected}`)
  })
  if (raw.sourceCoverage && raw.sourceCoverage.sourceId !== expected) throw new Error('来源覆盖信息不属于请求的来源')
  return raw
}

function optionSet(set, fallbackReason) {
  if (!set) return { options: [], state: 'unavailable', reason: fallbackReason || '选项未返回' }
  return { options: set.options || [], state: set.state, reason: set.unavailableReason || (set.state === 'unavailable' ? fallbackReason : null) }
}
function multiSelect(set, selected, onChange, size = 4) {
  const normalized = optionSet(set)
  const options = normalized.options.map(option => ({ value: option.id, label: option.label }))
  const known = new Set(options.map(option => option.value))
  for (const id of selected) if (!known.has(id)) options.push({ value: id, label: `${id}（当前选项未返回）` })
  const node = selectEl({ options, value: selected, multiple: true, size, disabled: normalized.state !== 'available', onChange: () => onChange([...node.selectedOptions].map(option => option.value)) })
  return { node, unavailable: normalized.state === 'unavailable', reason: normalized.reason }
}
const sortCycle = (current, field, textual) => {
  if (!current || current.field !== field) return { field, direction: textual ? 'asc' : 'desc' }
  const first = textual ? 'asc' : 'desc'
  if (current.direction === first) return { field, direction: first === 'asc' ? 'desc' : 'asc' }
  return null
}
export function cellFlag(key, metric) {
  if (!metric || metric.state !== 'present' || metric.value === null) return null
  const value = Number(metric.value)
  if (!Number.isFinite(value)) return null
  if (key === 'netProfit' && value < 0) return { severity: 'severe', label: '净利润为负' }
  if (key === 'netMargin' && value < 0) return { severity: 'severe', label: '净利率为负' }
  if (key === 'acos' && value > 1) return { severity: 'warn', label: 'ACOS 超过 100%' }
  if ((key === 'refundRate' || key === 'returnRate') && value > 0.1) return { severity: 'warn', label: '比率超过 10%' }
  return null
}

export function createSales(main, read) {
  const request = api(read)
  let options = null, optionsError = '', data = null, error = '', issue = '', loading = false
  let controller = null, revision = 0, dataQuery = '', dialogs = []
  let applied = decodeSales(typeof location === 'undefined' ? '' : location.search)
  let draft = structuredClone(applied)
  let visibleGroups = GROUPS.map(([key]) => key)
  let highlight = false
  let optionController = null

  const dirty = () => JSON.stringify(applied) !== JSON.stringify(draft)
  const save = (replace = false) => { if (typeof location !== 'undefined') writeNamespace('sales', encodeSales(applied), replace) }
  const labelMap = set => new Map((set?.options || []).map(option => [option.id, option.label]))
  const shopLabels = () => labelMap(options?.shops)
  const siteLabels = () => labelMap(options?.sites)
  const storeLabel = row => {
    const shop = shopLabels().get(row.identity?.shopId) || null
    const site = siteLabels().get(row.identity?.siteId) || null
    if (shop && site) return site.includes(shop) ? site : `${shop}:${site}`
    return shop || site || null
  }
  const diagnosticsLink = identity => {
    if (!identity || !identity.asin || !identity.marketId || !identity.sourceAccount) return null
    if (typeof location === 'undefined') return null
    const params = new URLSearchParams(location.search)
    params.set('bd.acct', identity.sourceAccount)
    params.set('bd.mkt', identity.marketId)
    params.set('bd.asin', identity.asin)
    return `${location.pathname}?${params.toString()}#diagnostics`
  }

  async function loadOptions() {
    optionController?.abort()
    optionController = new AbortController()
    try {
      options = await request.get('/api/sales/options', {}, optionController.signal)
      optionsError = ''
    } catch (caught) {
      if (caught.name === 'AbortError') return
      optionsError = caught.message || '销售选项读取失败'
    }
    render()
  }
  async function load({ keep = false } = {}) {
    issue = salesIssues(applied).join('；')
    controller?.abort()
    revision += 1
    if (issue) { controller = null; data = null; error = issue; loading = false; render(); return }
    const id = revision
    controller = new AbortController()
    loading = true
    if (!keep) data = null
    error = ''
    render()
    const query = structuredClone(applied)
    try {
      const raw = await request.post(`/api/sales/${encodeURIComponent(query.source)}/query`, query, controller.signal)
      if (id !== revision || !active) return
      data = parseSales(raw, query)
      dataQuery = JSON.stringify(query)
      loading = false
      render()
    } catch (caught) {
      if (id !== revision || caught.name === 'AbortError') return
      loading = false
      error = caught.message || '销售数据读取失败'
      render()
    }
  }

  let active = false
  function apply() {
    const issues = salesIssues(draft)
    if (issues.length) { issue = issues.join('；'); render(); return }
    applied = structuredClone(draft)
    applied.page = 1
    save()
    load()
  }
  function patch(next, reload = true) {
    applied = { ...applied, ...next }
    save(true)
    if (reload) load({ keep: true })
    else render()
  }
  function sortBy(field) {
    const next = sortCycle(applied.sort, field, field === 'asin' || field === 'sku')
    patch({ sort: next, page: 1 })
  }

  function toolbar(root) {
    const { root: box, body } = card('查询范围', '应用后按来源分别读取；来源之间不合并不重标')
    const sources = $('div', 'seg')
    for (const [key, label] of SOURCES) {
      const button = btn(label, () => {
        draft = structuredClone(applied)
        applied = { ...applied, source: key, page: 1, sort: { field: 'sales', direction: 'desc' } }
        save(true)
        load()
      })
      button.setAttribute('aria-pressed', String(key === applied.source))
      sources.append(button)
    }
    body.append(sources)

    const form = $('form', 'filters')
    const preset = selectEl({ options: PRESETS.map(([value, label]) => ({ value, label })), value: draft.preset })
    const from = textInput({ type: 'date', value: draft.startDate })
    const to = textInput({ type: 'date', value: draft.endDate })
    const include = checkInput({ checked: draft.includeToday, label: '含今日' })
    const syncMulti = (node, ids) => { for (const option of node.options) option.selected = ids.includes(option.value) }
    const sync = () => {
      preset.value = draft.preset
      from.value = draft.startDate
      to.value = draft.endDate
      include.input.checked = draft.includeToday
      termField.value = draft.termField
      terms.value = draft.asinSkuTerms.join(', ')
      terms.placeholder = draft.termField === 'sku' ? '输入 SKU，逗号分隔' : '输入 ASIN，逗号分隔'
      currency.value = draft.displayCurrency
      compare.input.checked = draft.comparisonEnabled
      for (const [node, ids] of [[site.node, draft.siteIds], [shop.node, draft.shopIds], [owner.node, draft.ownerIds], [category.node, draft.categoryIds]]) syncMulti(node, ids)
    }
    const resolve = () => {
      if (draft.preset !== 'custom') Object.assign(draft, presetRange(draft.preset, draft.includeToday))
      sync()
    }
    preset.addEventListener('change', () => { draft.preset = preset.value; resolve() })
    include.input.addEventListener('change', () => { draft.includeToday = include.input.checked; resolve() })
    from.addEventListener('change', () => { draft.preset = 'custom'; draft.startDate = from.value })
    to.addEventListener('change', () => { draft.preset = 'custom'; draft.endDate = to.value })

    const site = multiSelect(options?.sites, draft.siteIds, value => { draft.siteIds = value })
    const shop = multiSelect(options?.shops, draft.shopIds, value => { draft.shopIds = value })
    const owner = multiSelect(options?.owners, draft.ownerIds, value => { draft.ownerIds = value })
    const category = multiSelect(options?.categories, draft.categoryIds, value => { draft.categoryIds = value })

    const termField = selectEl({ options: [{ value: 'asin', label: 'ASIN' }, { value: 'sku', label: 'SKU' }], value: draft.termField, onChange: () => { draft.termField = termField.value } })
    const terms = textInput({ value: draft.asinSkuTerms.join(', '), placeholder: draft.termField === 'sku' ? '输入 SKU，逗号分隔' : '输入 ASIN，逗号分隔', onInput: value => { draft.asinSkuTerms = parseTerms(value) } })
    const more = btn('…', () => {
      const dialog = openDialog({ title: `多个 ${draft.termField === 'sku' ? 'SKU' : 'ASIN'}`, cls: 'na-dialog', onClose: () => { dialogs = dialogs.filter(item => item !== dialog) } })
      dialogs.push(dialog)
      const area = $('textarea', 'na-textarea')
      area.rows = 8
      area.value = draft.asinSkuTerms.join('\n')
      area.addEventListener('input', () => { draft.asinSkuTerms = parseTerms(area.value) })
      dialog.body.append($('p', 'hint', `每行一个，或用逗号/分号分隔；OR 语义；上限 ${MAX_TERMS} 个`), area)
      dialog.foot.append(btn('清空', () => { area.value = ''; draft.asinSkuTerms = [] }), btn('完成', () => dialog.close(), 'btn primary'))
    })
    const capability = options?.conversion
    const currency = selectEl({
      options: CURRENCIES.map(value => ({ value, label: value === 'original' ? '来源原币' : value })),
      value: draft.displayCurrency,
      disabled: capability?.state !== 'available',
      onChange: () => { draft.displayCurrency = currency.value },
    })
    const compare = checkInput({ checked: draft.comparisonEnabled, label: '比较上期', onChange: checked => { draft.comparisonEnabled = checked } })

    form.append(
      field('时间', preset), field('起始', from), field('结束', to), include,
      field('站点（多选）', site.node), field('店铺（多选）', shop.node), field('负责人（多选）', owner.node), field('分类（多选）', category.node),
      field('字段', termField), field('ASIN/SKU', terms), more, field('币种', currency), compare,
    )
    const actions = $('div', 'na-actions')
    if (dirty()) actions.append($('span', 'na-dirty', '筛选未应用；下方为已应用范围'))
    if (dirty()) actions.append(btn('放弃改动', () => { draft = structuredClone(applied); sync(); render() }))
    actions.append(btn('重置', () => { draft = salesDefaults(); sync(); render() }))
    const applyBtn = btn(dirty() ? '应用查询' : '重新查询', apply, 'btn primary')
    applyBtn.disabled = salesIssues(draft).length > 0 || loading
    actions.append(applyBtn)
    form.append(actions)
    form.addEventListener('submit', event => { event.preventDefault(); apply() })
    form.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); apply() } })
    body.append(form)
    const reasons = [site, shop, owner, category].filter(selector => selector.unavailable)
    for (const selector of reasons) body.append(noticeEl(`部分选项不可用：${selector.reason || '服务端未返回该选项'}；已选 ID 不会被清空或改成全部`))
    if (capability?.state !== 'available') body.append(noticeEl(`${capability?.unavailableReason || '换汇能力未就绪'}；当前仍按 ${draft.displayCurrency} 请求，以响应实际币种为准。`))
    if (optionsError) body.append(noticeEl(optionsError, 'error'), btn('重试选项', loadOptions))
    if (options?.categories?.state === 'unavailable') body.append(noticeEl(`分类筛选不可用：${options.categories.unavailableReason || '服务端未发布分类选项'}`, 'warn'))
    root.append(box)
  }

  function infoBar(root) {
    const scope = $('div', 'scope')
    const shown = data && dataQuery === JSON.stringify(applied) ? data.queryEcho || applied : applied
    scope.append(
      chip(`${shown.startDate} — ${shown.endDate}`),
      chip(SOURCES.find(([key]) => key === shown.source)?.[1] || shown.source),
      chip(shown.displayCurrency === 'original' ? '来源原币' : shown.displayCurrency),
      shown.comparisonEnabled ? chip('比较上期', 'muted') : null,
      chip(shown.siteIds?.length ? `站点 ${shown.siteIds.length}` : '全部站点', 'muted'),
      chip(data && dataQuery !== JSON.stringify(applied) ? '结果属于旧查询' : '已应用范围', data && dataQuery !== JSON.stringify(applied) ? 'warn' : 'muted'),
    )
    root.append(scope)
    const bar = $('div', 'na-infobar')
    if (data) {
      const echoed = data.queryEcho || applied
      bar.append(
        $('span', 'hint', `共 ${data.count === null ? '未知' : data.count} 条 · 每页 ${data.pageSize} · 第 ${data.page} 页`),
        $('span', 'hint', `完整性 ${data.completeness || UNKNOWN} · 截至 ${formatTimestamp(data.asOf) || UNKNOWN}`),
        chip(`含今日：${echoed.includeToday ? '是' : '否'}`, 'muted'),
      )
      if (data.unconfirmed?.length) bar.append(chip(`服务端未确认字段：${data.unconfirmed.join('、')}`, 'warn'))
    }
    const groups = $('div', 'na-groups')
    groups.append($('span', 'hint', '显示指标组'))
    for (const [key, label] of GROUPS) {
      const toggle = checkInput({ checked: visibleGroups.includes(key), label, onChange: checked => { visibleGroups = checked ? [...visibleGroups, key] : visibleGroups.filter(group => group !== key); render() } })
      groups.append(toggle)
    }
    groups.append(checkInput({ checked: highlight, label: '标出异常单元格', onChange: checked => { highlight = checked; render() } }))
    bar.append(groups)
    root.append(bar)
    if (data) root.append(sourceDetails(data, '来源、覆盖与换汇'))
    if (data?.sourceCoverage) {
      const details = $('details', 'source-details')
      details.append($('summary', '', '来源字段覆盖'))
      details.append($('p', 'hint', `来源 ${data.sourceCoverage.sourceId} · 截至 ${formatTimestamp(data.sourceCoverage.asOf) || UNKNOWN}`))
      if (data.sourceCoverage.fieldsAvailable?.length) details.append($('p', 'hint', `可用字段：${data.sourceCoverage.fieldsAvailable.join('、')}`))
      if (data.sourceCoverage.fieldsMissing?.length) details.append($('p', 'hint', `缺失字段：${data.sourceCoverage.fieldsMissing.map(item => `${item.field}（${item.reason}）`).join('、')}`))
      root.append(details)
    }
    const notes = []
    if (data?.completeness === 'partial') notes.push('部分覆盖；其他日期或站点仍需核实')
    if (data?.completeness === 'unavailable') notes.push(data.unavailableReason || '来源不可用')
    if (data && data.rows.length === 0) notes.push('所选范围没有返回销售行；不代表销售额或销量为 0')
    if (applied.page > 1 && data && data.rows.length === 0 && data.count !== null) notes.push(`第 ${applied.page} 页已超出范围（共 ${data.count} 条）`)
    if (dirty()) notes.push('草稿筛选尚未应用；下方结果属于已应用查询')
    for (const note of notes) root.append(noticeEl(note, note.includes('不可用') ? 'error' : 'warn'))
  }

  function metricCell(row, metric, currency) {
    const metricValue = row.metrics?.[metric.key]
    if (metricValue === undefined) return { text: DASH, title: '来源未提供该指标', cls: 'num na-missing' }
    const text = metricText(metricValue, metric.format, currency)
    const flag = highlight ? cellFlag(metric.key, metricValue) : null
    const cell = $('span', `na-metric${flag ? ` na-flag na-flag--${flag.severity}` : ''}`, text)
    cell.setAttribute('title', flag ? `${flag.label} · ${metricTitle(metricValue)}` : metricTitle(metricValue))
    if (row.comparison && applied.comparisonEnabled) {
      const delta = row.comparison[metric.key]
      if (delta && delta.absoluteChange !== null && delta.absoluteChange !== undefined) {
        const previous = metricText({ state: delta.previous === null ? 'missing' : 'present', value: delta.previous }, metric.format, currency)
        const relative = delta.relativeChange === null || delta.relativeChange === undefined ? '' : ` (${num(Number(delta.relativeChange) * 100)}%)`
        const text2 = `${Number(delta.absoluteChange) > 0 ? '+' : ''}${num(delta.absoluteChange)}${relative}`
        cell.append($('small', 'na-delta', `Δ ${text2} · 上期 ${previous}`))
      } else cell.append($('small', 'na-delta', '比较缺失或基线为 0'))
    }
    return cell
  }

  function sheet(root) {
    const { root: box, head, body } = card('销售明细', '来源之间不合并不重标；未知、缺失与 0 分开显示')
    const visible = METRICS.filter(metric => visibleGroups.includes(metric.group))
    const head1 = [
      { text: 'ASIN', rowspan: 2, cls: 'na-pin' }, { text: 'SKU', rowspan: 2 }, { text: '店铺/站点', rowspan: 2 },
      { text: '负责人', rowspan: 2 }, { text: '币种', rowspan: 2 },
      ...GROUPS.filter(([key]) => visibleGroups.includes(key)).map(([key, label]) => ({ text: label, colspan: METRICS.filter(metric => metric.group === key).length, cls: 'na-group' })),
    ]
    const head2 = visible.map((metric, index) => {
      const isFirst = index === 0 || visible[index - 1].group !== metric.group
      const th = $('th', `na-num${isFirst ? ' na-gstart' : ''}`)
      const sort = btn(`${metric.label} ${applied.sort?.field === metric.key ? (applied.sort.direction === 'asc' ? '↑' : '↓') : '↕'}`, () => sortBy(metric.key), 'na-sort')
      sort.setAttribute('title', metric.hint || '点击排序；再次点击切换方向，第三次清除排序')
      th.append(sort)
      return th
    })
    const rows = (data?.rows || []).map(row => {
      const currency = row.identity.currency
      const asinCell = $('td', 'na-pin')
      const link = diagnosticsLink(row.identity)
      if (row.identity.asin === null) asinCell.append($('span', 'na-missing', UNKNOWN))
      else if (link) {
        const anchor = $('a', 'text-link', row.identity.asin)
        anchor.href = link
        anchor.setAttribute('title', '在经营诊断中打开该 ASIN 的精确店铺身份')
        asinCell.append(anchor)
      } else asinCell.append($('span', 'na-code', row.identity.asin))
      const cells = [
        asinCell,
        { text: row.identity.sku ?? UNKNOWN, cls: 'na-code' },
        { text: storeLabel(row) ?? UNKNOWN, title: storeLabel(row) ? undefined : '选项未返回店铺/站点标签' },
        { text: row.identity.owner ?? DASH },
        { text: currency || UNKNOWN, cls: 'na-cur' },
        ...visible.map((metric, index) => {
          const isFirst = index === 0 || visible[index - 1].group !== metric.group
          const node = metricCell(row, metric, currency)
          if (isFirst) node.className = `${node.className} na-gstart`.trim()
          const td = $('td', 'na-num')
          td.append(node)
          return td
        }),
      ]
      return { cells, key: [row.identity.sourceId, row.identity.shopId, row.identity.siteId, row.identity.asin, row.identity.sku].join('|') }
    })
    const foot = []
    if (!data || data.totals === null) foot.push([{ text: '合计 · 来源未提供全范围合计', colspan: 5 + visible.length, cls: 'na-totmsg' }])
    else if (data.totals.length === 0) foot.push([{ text: '合计 · 当前范围没有合计行', colspan: 5 + visible.length, cls: 'na-totmsg' }])
    else for (const line of data.totals) {
      foot.push({
        cls: 'na-total',
        cells: [
          { text: '合计', cls: 'na-pin' }, { text: '', colspan: 3 }, { text: line.currency ?? '币种未知', cls: 'na-cur' },
          ...visible.map((metric, index) => {
            const td = $('td', `na-num${index === 0 || visible[index - 1].group !== metric.group ? ' na-gstart' : ''}`)
            td.append(metricCell(line, metric, line.currency))
            return td
          }),
        ],
      })
    }
    body.append(tableEl({ head: [head1, head2], rows, foot, cls: 'metrics-table na-sales-table', caption: '销售明细（全范围合计来自服务端）' }))
    const pager = pagerEl({
      page: applied.page, pageSize: applied.pageSize, count: data?.count ?? null, sizes: PAGE_SIZES, disabled: loading,
      onPage: value => patch({ page: value }), onSize: value => patch({ pageSize: value, page: 1 }),
    })
    body.append(pager)
    if (loading) head.append(chip('读取中…', 'muted'))
    root.append(box)
  }

  function render() {
    if (!active) return
    const root = $('div', 'next-analytics na-sales')
    main.replaceChildren(root)
    toolbar(root)
    if (error) root.append(noticeEl(error, 'error'), btn('重试当前查询', () => load({ keep: true })))
    if (!data && !error) root.append(noticeEl(loading ? '正在读取销售数据…' : '尚未读取销售数据', 'warn'))
    infoBar(root)
    sheet(root)
  }

  return {
    enter() {
      active = true
      applied = decodeSales(typeof location === 'undefined' ? '' : location.search)
      draft = structuredClone(applied)
      data = null; error = ''; issue = ''; dataQuery = ''
      if (!options && !optionsError) loadOptions()
      load()
    },
    stop() {
      active = false
      controller?.abort(); controller = null; revision += 1
      optionController?.abort(); optionController = null
      for (const dialog of dialogs) dialog.close()
      dialogs = []
    },
  }
}
