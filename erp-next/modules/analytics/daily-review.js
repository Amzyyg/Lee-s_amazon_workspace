// 每日经营复盘: read-only GET /api/daily-review/{options|screening|asin|advertising}.
import {
  $, btn, chip, card, noticeEl, emptyEl, field, selectEl, textInput, tableEl, pagerEl, openDialog, num, count, money,
  pctNum, pctStr, lineChart, writeNamespace, readSearch, nsGet, isIsoDate, addDays, api, sourceDetails, DASH, UNKNOWN,
} from './common.js'
import { shopKey, shopLabel, defaultShop } from './diagnostics.js'

export const SALES_STATE = { normal: '正常', low: '偏低', unknown: '未知' }
export const PROFIT_STATE = { profit: '盈利', loss: '亏损', breakeven: '持平', unknown: '未知' }
export const COMPARISON = { higher: '高于', equal: '持平', lower: '低于', unknown: '未知' }
export const NODE_STATE = { triggered: '已触发', clear: '未触发', candidate: '候选', insufficient: '证据不足', notApplicable: '不适用', notLoaded: '未加载' }
export const LOSS_STATE = { refund: '退款为主', refundAndAdvertising: '退款与广告', advertising: '广告为主', pricingCandidate: '定价候选', breakeven: '收支平衡', notLoss: '非亏损', insufficient: '证据不足' }
export const SCREEN_GROUPS = [['verdict', '结论'], ['sales', '销售'], ['profit', '利润'], ['ads', '广告'], ['planning', '规划'], ['quality', '质量']]
export const DEFAULT_GROUPS = ['verdict', 'sales', 'profit', 'ads']
const fmtCell = (value, unit) => {
  if (value === null || value === undefined) return DASH
  if (unit === 'money') return num(value)
  if (unit === 'count') return count(value)
  if (unit === 'ratio') return pctStr(value)
  if (unit === 'days') return `${num(value)} 天`
  return String(value)
}
/** Screening columns mirror the current page (server summary fields only). */
export const SCREEN_COLUMNS = [
  { key: 'salesState', group: 'verdict', label: '销售状态', get: r => r.salesState, kind: 'state' },
  { key: 'profitState', group: 'verdict', label: '利润状态', get: r => r.profitState, kind: 'state' },
  { key: 'cvrCmp', group: 'verdict', label: 'CVR 对比', get: r => r.cvrComparison, kind: 'cmp' },
  { key: 'priceCmp', group: 'verdict', label: '价格对比', get: r => r.priceComparison, kind: 'cmp' },
  { key: 'units', group: 'sales', label: '昨日销量', get: r => r.yesterday.metrics.units, kind: 'count' },
  { key: 'dailyUnits7', group: 'sales', label: 'D7 日均销量', get: r => r.dailyUnits7, kind: 'count' },
  { key: 'units7', group: 'sales', label: 'D7 销量合计', get: r => r.d7.metrics.units, kind: 'count' },
  { key: 'sales', group: 'sales', label: '昨日销售额', get: r => r.yesterday.metrics.sales, kind: 'money' },
  { key: 'price', group: 'sales', label: '实际单价', get: r => r.realizedPrice, kind: 'money' },
  { key: 'price7', group: 'sales', label: 'D7 基准单价', get: r => r.baselinePrice, kind: 'money' },
  { key: 'netProfit', group: 'profit', label: '昨日净利润', get: r => r.yesterday.metrics.netProfit, kind: 'money' },
  { key: 'netMargin', group: 'profit', label: '昨日净利率', get: r => r.yesterday.metrics.ratios.netMargin, kind: 'ratio' },
  { key: 'netProfit7', group: 'profit', label: 'D7 净利润', get: r => r.d7.metrics.netProfit, kind: 'money' },
  { key: 'refundAmount', group: 'profit', label: '昨日退款金额', get: r => r.yesterday.metrics.refundAmount, kind: 'money' },
  { key: 'impressions', group: 'ads', label: '曝光', get: r => r.yesterday.metrics.impressions, kind: 'count' },
  { key: 'clicks', group: 'ads', label: '点击', get: r => r.yesterday.metrics.clicks, kind: 'count' },
  { key: 'ctr', group: 'ads', label: 'CTR', get: r => r.yesterday.metrics.ratios.ctr, kind: 'ratio' },
  { key: 'cvr', group: 'ads', label: 'CVR', get: r => r.yesterday.metrics.ratios.cvr, kind: 'ratio' },
  { key: 'cvr7', group: 'ads', label: 'D7 CVR', get: r => r.d7.metrics.ratios.cvr, kind: 'ratio' },
  { key: 'cpc', group: 'ads', label: 'CPC', get: r => r.yesterday.metrics.ratios.cpc, kind: 'ratio' },
  { key: 'cpc7', group: 'ads', label: 'D7 CPC', get: r => r.d7.metrics.ratios.cpc, kind: 'ratio' },
  { key: 'adSpend', group: 'ads', label: '广告花费', get: r => r.yesterday.metrics.adSpend, kind: 'money' },
  { key: 'adOrders', group: 'ads', label: '广告订单', get: r => r.yesterday.metrics.adOrders, kind: 'count' },
  { key: 'acos', group: 'ads', label: 'ACOS', get: r => r.yesterday.metrics.ratios.acos, kind: 'ratio' },
  { key: 'adShare', group: 'planning', label: '观测广告占比', get: r => r.planning.observedAdShare, kind: 'ratio' },
  { key: 'targetAdOrders', group: 'planning', label: '目标广告订单', get: r => r.planning.targetAdOrders, kind: 'count' },
  { key: 'requiredClicks', group: 'planning', label: '所需点击', get: r => r.planning.requiredClicks, kind: 'count' },
  { key: 'clickGap', group: 'planning', label: '点击缺口', get: r => r.planning.clickGap, kind: 'count' },
  { key: 'requiredImpressions', group: 'planning', label: '所需曝光', get: r => r.planning.requiredImpressions, kind: 'count' },
  { key: 'impressionGap', group: 'planning', label: '曝光缺口', get: r => r.planning.impressionGap, kind: 'count' },
  { key: 'planState', group: 'planning', label: '规划状态', get: r => r.planning.state, kind: 'text' },
  { key: 'coverageY', group: 'quality', label: '昨日覆盖', get: r => r.yesterday.metrics.coverage.state, kind: 'text' },
  { key: 'coverage7', group: 'quality', label: 'D7 覆盖', get: r => r.d7.metrics.coverage.state, kind: 'text' },
  { key: 'currency', group: 'quality', label: '币种', get: r => r.currency, kind: 'text' },
]
export const decodeDrUrl = search => {
  const params = readSearch(search)
  return { acct: nsGet(params, 'dr', 'acct') || '', mkt: nsGet(params, 'dr', 'mkt') || '', end: nsGet(params, 'dr', 'end') || '', cur: nsGet(params, 'dr', 'cur') || 'original', asin: nsGet(params, 'dr', 'asin') || '', node: nsGet(params, 'dr', 'node') || '', ad: nsGet(params, 'dr', 'ad') || '', camp: nsGet(params, 'dr', 'camp') || '', grp: nsGet(params, 'dr', 'grp') || '', fam: nsGet(params, 'dr', 'fam') || '', tgt: nsGet(params, 'dr', 'tgt') || '' }
}
export const encodeDrUrl = state => ({ acct: state.acct, mkt: state.mkt, end: state.end, cur: state.cur === 'original' ? '' : state.cur, asin: state.asin, node: state.node, ad: state.ad, camp: state.camp, grp: state.grp, fam: state.fam, tgt: state.tgt })
export function checkDrEcho(raw, expected, route) {
  if (!raw || typeof raw !== 'object') throw new Error('响应不是有效对象')
  const echo = raw.queryEcho
  if (!echo) throw new Error('响应缺少 queryEcho')
  if (echo.route !== route) throw new Error(`响应路由 ${echo.route} 与页面 ${route} 不一致`)
  if (echo.sourceAccount !== expected.sourceAccount || echo.marketId !== expected.marketId) throw new Error('响应店铺身份与请求不一致')
  if (echo.displayCurrency !== expected.displayCurrency) throw new Error('响应币种与请求不一致')
  if (expected.endDate && echo.endDate !== expected.endDate) throw new Error('响应分析日与请求不一致')
  if (expected.asin && (echo.asin || '') !== String(expected.asin).toUpperCase()) throw new Error('响应 ASIN 与请求不一致')
  return raw
}
/** Merge the ASIN + lazily loaded ad replies into one path map; deeper evidence replaces placeholders only. */
export function mergeBundles(bundles) {
  const order = { asin: 0, campaign: 1, target: 2, searchTerm: 3 }
  const merged = new Map()
  for (const bundle of [...bundles].sort((a, b) => order[a.level] - order[b.level])) {
    for (const node of bundle.response.nodes) {
      const existing = merged.get(node.id)
      if (existing && node.state === 'notLoaded' && existing.node.state !== 'notLoaded') continue
      merged.set(node.id, { node, bundle })
    }
  }
  const list = [...merged.values()], ids = new Set(list.map(entry => entry.node.id))
  const children = new Map()
  for (const entry of list) for (const parent of entry.node.parents || []) {
    if (!ids.has(parent) || parent === entry.node.id) continue
    children.set(parent, [...(children.get(parent) || []), entry.node.id])
  }
  const byId = new Map(list.map(entry => [entry.node.id, entry]))
  const lanes = { sales: [], profit: [], advertising: [] }
  const depth = id => {
    const entry = byId.get(id)
    const parents = (entry?.node.parents || []).filter(parent => ids.has(parent) && parent !== id)
    return parents.length ? 1 + Math.max(...parents.map(depth)) : 0
  }
  for (const entry of list) entry.depth = depth(entry.node.id)
  for (const entry of list) lanes[entry.node.lane]?.push(entry)
  return { entries: list, byId, lanes, children }
}

export function createDailyReview(main, read) {
  const request = api(read)
  let active = false, options = null, optionError = '', optionController = null
  let screening = null, screenError = '', screenPhase = 'idle', screenController = null, screenRevision = 0
  let acct = '', mkt = '', end = '', currency = 'original', selectedAsin = null, notices = []
  let search = '', salesFilter = '', profitFilter = '', cvrFilter = '', groups = [...DEFAULT_GROUPS], sortKey = null, sortDir = 'desc', page = 1, pageSize = 50
  let workspace = null, wsState = null, wsController = null, wsRevision = 0, adController = null, adRevision = 0, adBundles = [], adLevel = 'campaign', focused = null, pendingNode = null, dialogs = [], pendingRestore = null, adSelection = null

  const scope = () => (acct && mkt ? { sourceAccount: acct, marketId: mkt, endDate: end || null, displayCurrency: currency } : null)
  /** Exact workspace state that belongs in the URL (focused node + the exact drill identity currently selected). */
  const currentRestore = () => {
    const source = adSelection ? { ad: adSelection.adType, camp: adSelection.campaignId, grp: adSelection.adGroupId, fam: adSelection.targetFamily, tgt: adSelection.targetId } : (pendingRestore || {})
    return { node: focused || source.node || '', ad: source.ad || '', camp: source.camp || '', grp: source.grp || '', fam: source.fam || '', tgt: source.tgt || '' }
  }
  const save = () => { if (typeof location !== 'undefined') writeNamespace('dr', encodeDrUrl({ acct, mkt, end: end || '', cur: currency, asin: selectedAsin || '', ...currentRestore() }), true) }

  async function loadOptions() {
    optionController?.abort(); optionController = new AbortController()
    try { options = await request.get('/api/daily-review/options', {}, optionController.signal); optionError = '' }
    catch (caught) { if (caught.name !== 'AbortError') optionError = caught.message }
    if (!active) return
    if (options && !acct) acceptUrlScope()
    loadScreening()
  }
  /** URL scope acceptance: exact shop/day/currency, and the ASIN + drill identity it names (nothing is invented). */
  function acceptUrlScope() {
    if (!options) return
    const url = decodeDrUrl(typeof location === 'undefined' ? '' : location.search)
    const wanted = options.shops.find(shop => shop.sourceAccount === url.acct && shop.marketId === url.mkt)
    notices = []
    if (!wanted && (url.acct || url.mkt)) notices.push(`URL 店铺 ${url.acct || DASH}/${url.mkt || DASH} 不在列表；已改用默认店铺`)
    const chosen = wanted || defaultShop(options.shops)
    acct = chosen?.sourceAccount || ''; mkt = chosen?.marketId || ''
    if (url.end) {
      const valid = isIsoDate(url.end) && url.end <= options.lastCompleteDay
      if (!valid) notices.push(`URL 日期 ${url.end} 无效；已使用服务端默认分析日`)
      end = valid && url.end !== options.defaultEndDate ? url.end : ''
    }
    if (options.currencies.modes.includes(url.cur) && (url.cur === 'original' || options.currencies.state === 'available')) currency = url.cur
    const asin = (url.asin || '').trim().toUpperCase()
    selectedAsin = wanted && asin && asin.length <= 64 ? asin : null
    pendingRestore = selectedAsin ? { node: url.node, ad: url.ad, camp: url.camp, grp: url.grp, fam: url.fam, tgt: url.tgt } : null
    save()
  }
  async function loadScreening(keep = false) {
    const current = scope()
    screenController?.abort(); screenRevision += 1
    if (!current) return
    const id = screenRevision
    screenController = new AbortController()
    screenPhase = 'loading'; screenError = ''
    if (!keep) screening = null
    render()
    try {
      const raw = await request.get('/api/daily-review/screening', current, screenController.signal)
      if (id !== screenRevision || !active) return
      screening = checkDrEcho(raw, current, 'screening')
      screenPhase = 'success'
      page = 1
      if (selectedAsin && !workspace) {
        const restore = pendingRestore
        pendingRestore = null
        await openWorkspace(selectedAsin, restore)
      }
      render()
    } catch (caught) {
      if (id !== screenRevision || caught.name === 'AbortError') return
      screenPhase = 'error'; screenError = caught.message
      render()
    }
  }
  function patchScope(next) {
    if (next.acct !== undefined || next.mkt !== undefined) { selectedAsin = null; pendingRestore = null; closeWorkspace(false) }
    else if (selectedAsin) { pendingRestore = currentRestore(); closeWorkspace(false, true) }
    if (next.acct !== undefined) acct = next.acct
    if (next.mkt !== undefined) mkt = next.mkt
    if (next.end !== undefined) end = next.end
    if (next.currency !== undefined) currency = next.currency
    save()
    loadScreening()
  }
  const filteredRows = () => {
    const needle = search.trim().toUpperCase()
    return (screening?.rows || []).filter(row =>
      (!needle || row.asin.toUpperCase().includes(needle) || (row.title || '').toUpperCase().includes(needle)) &&
      (!salesFilter || row.salesState === salesFilter) && (!profitFilter || row.profitState === profitFilter) && (!cvrFilter || row.cvrComparison === cvrFilter))
  }
  const sortValue = (column, row) => {
    const value = column.get(row)
    if (value === null || value === undefined) return null
    if (column.kind === 'money' || column.kind === 'count') return Number.isFinite(Number(value)) ? Number(value) : null
    if (column.kind === 'ratio') return Number.isFinite(Number(value)) ? Number(value) : null
    return String(value)
  }
  const sortedRows = () => {
    const rows = filteredRows(), column = SCREEN_COLUMNS.find(entry => entry.key === sortKey)
    if (!column) return rows
    const sign = sortDir === 'asc' ? 1 : -1
    return rows.map((row, index) => ({ row, index, value: sortValue(column, row) })).sort((a, b) => {
      if (a.value === null && b.value === null) return a.index - b.index
      if (a.value === null) return 1
      if (b.value === null) return -1
      const cmp = typeof a.value === 'number' && typeof b.value === 'number' ? a.value - b.value : String(a.value).localeCompare(String(b.value))
      return cmp === 0 ? a.index - b.index : cmp * sign
    }).map(entry => entry.row)
  }

  function screeningTable(root) {
    const box = card('当日筛选清单', '筛选/排序/分页只作用于已返回的队列；截断时不冒充全量')
    const bar = $('div', 'na-toolbar')
    const searchInput = textInput({ value: search, placeholder: 'ASIN 或标题', onInput: value => { search = value; page = 1; render() } })
    const sales = selectEl({ options: [{ value: '', label: '全部销售状态' }, ...Object.entries(SALES_STATE).map(([value, label]) => ({ value, label }))], value: salesFilter, onChange: () => { salesFilter = sales.value; page = 1; render() } })
    const profit = selectEl({ options: [{ value: '', label: '全部利润状态' }, ...Object.entries(PROFIT_STATE).map(([value, label]) => ({ value, label }))], value: profitFilter, onChange: () => { profitFilter = profit.value; page = 1; render() } })
    const cvr = selectEl({ options: [{ value: '', label: '全部 CVR 对比' }, ...Object.entries(COMPARISON).map(([value, label]) => ({ value, label }))], value: cvrFilter, onChange: () => { cvrFilter = cvr.value; page = 1; render() } })
    bar.append(searchInput, sales, profit, cvr, $('span', 'hint', `显示 ${filteredRows().length} / 返回 ${screening.rows.length} / 全量 ${screening.totalRows}`))
    const groupBox = $('span', 'na-groups')
    for (const [key, label] of SCREEN_GROUPS) groupBox.append(btn(label, () => { groups = groups.includes(key) ? groups.filter(group => group !== key) : [...groups, key]; render() }, `na-chip${groups.includes(key) ? ' na-chip--on' : ''}`))
    bar.append(groupBox)
    box.body.append(bar)
    if (screening.truncated) box.body.append(noticeEl(`服务端已截断：返回 ${screening.rows.length} / 共 ${screening.totalRows} 行`, 'warn'))
    const columns = SCREEN_COLUMNS.filter(column => groups.includes(column.group))
    const headRow = [{ text: 'ASIN / 商品', cls: 'na-pin' }, ...columns.map(column => ({ node: btn(`${column.label}${sortKey === column.key ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}`, () => { if (sortKey === column.key) sortDir = sortDir === 'asc' ? 'desc' : 'asc'; else { sortKey = column.key; sortDir = 'desc' } render() }, 'na-sort') }))]
    const rows = sortedRows().slice((page - 1) * pageSize, page * pageSize).map(row => {
      const open = btn(row.asin, () => openWorkspace(row.asin), 'text-link')
      return [{ node: (() => { const box2 = $('span', 'na-product'); box2.append(open, $('span', 'na-title', row.title || '无标题')); return box2 })(), cls: 'na-pin' },
        ...columns.map(column => ({ text: fmtCell(column.get(row), column.kind === 'state' || column.kind === 'cmp' ? 'text' : column.kind), cls: 'na-num' }))]
    })
    box.body.append(tableEl({ head: [headRow], rows, cls: 'metrics-table na-screen', caption: '每日复盘筛选清单' }), pagerEl({ page, pageSize, count: filteredRows().length, sizes: [25, 50, 100], onPage: value => { page = value; render() }, onSize: value => { pageSize = value; page = 1; render() } }))
    root.append(box.root)
  }

  async function openWorkspace(asin, restore = null, force = false) {
    const current = scope()
    if (!current || !screening) return
    const normalized = String(asin).trim().toUpperCase()
    if (selectedAsin === normalized && workspace && !force) return
    if (workspace) closeWorkspace(false, true)
    selectedAsin = normalized
    pendingRestore = null
    focused = restore?.node || null
    pendingNode = restore?.node || null
    pendingRestore = restore
    adSelection = null
    adBundles = []
    save()
    const pinned = { sourceAccount: screening.queryEcho.sourceAccount, marketId: screening.queryEcho.marketId, endDate: screening.queryEcho.endDate, displayCurrency: currency, asin: normalized }
    wsState = { scope: pinned, response: null, error: '', phase: 'loading', bundles: [], adError: '', adPhase: 'idle', adQuery: null }
    workspace = wsState
    wsController = new AbortController()
    wsRevision += 1
    render()
    try {
      const raw = await request.get('/api/daily-review/asin', pinned, wsController.signal)
      if (workspace !== wsState) return
      const response = checkDrEcho(raw, pinned, 'asin')
      wsState.response = response
      wsState.bundles = [{ level: 'asin', response }]
      wsState.phase = 'success'
      // The URL node is focused when this reply proves it; otherwise it waits for the deeper level that carries it.
      if (restore?.node && !response.nodes.some(node => node.id === restore.node)) pendingNode = restore.node
      applyFocus()
    } catch (caught) {
      if (caught.name === 'AbortError' || workspace !== wsState) return
      wsState.error = caught.message; wsState.phase = 'error'
    }
    render()
    if (workspace === wsState && wsState.phase === 'success' && restore?.ad && restore?.camp) await restoreDrill(restore)
  }
  function closeWorkspace(doRender = true, keepSelection = false) {
    wsController?.abort(); adController?.abort(); wsRevision += 1; adRevision += 1
    workspace = null; wsState = null; adBundles = []; focused = null; pendingNode = null; adSelection = null
    if (!keepSelection) selectedAsin = null
    save()
    if (doRender) render()
  }
  /** Focus the URL node as soon as its level exists, else the first node of the reply. */
  function applyFocus() {
    const ids = (wsState?.bundles || []).flatMap(bundle => (bundle.response?.nodes || []).map(node => node.id))
    if (pendingNode && ids.includes(pendingNode)) { focused = pendingNode; pendingNode = null }
    else if (!focused || !ids.includes(focused)) focused = ids[0] || null
    save()
  }
  const adSelectionKey = (level, selection) => (selection ? [level, selection.adType, selection.campaignId, selection.adGroupId || '', selection.targetFamily || '', selection.targetId || ''].join('\u001f') : level)
  function applySelection(level, selection) {
    if (level === 'campaign') return
    const sameCampaign = adSelection && adSelection.adType === selection.adType && adSelection.campaignId === selection.campaignId
    const sameTarget = sameCampaign && adSelection.adGroupId === selection.adGroupId && adSelection.targetFamily === selection.targetFamily && adSelection.targetId === selection.targetId
    if (!sameCampaign) adBundles = adBundles.filter(bundle => bundle.level === 'campaign')
    else if (level === 'searchTerm' && !sameTarget) adBundles = adBundles.filter(bundle => bundle.level !== 'searchTerm')
    adSelection = selection
    if (wsState) wsState.bundles = [{ level: 'asin', response: wsState.response }, ...adBundles]
    save()
  }
  /** Exact URL drill restore: campaign budgets → the named campaign's targets → the named target's search terms. */
  async function restoreDrill(restore) {
    const state = wsState
    await loadAds('campaign')
    if (workspace !== state) return
    const ok = await loadAds('target', restore.ad, restore.camp)
    if (!ok || workspace !== state) { pendingRestore = null; save(); return }
    if (restore.grp && restore.fam && restore.tgt) await loadAds('searchTerm', restore.ad, restore.camp, restore.grp, restore.fam, restore.tgt)
    pendingRestore = null
    save()
  }
  /** One explicit chain load: campaigns → the first valid target → the first valid search term (no fan-out). */
  async function loadChain() {
    const state = wsState
    if (!state) return
    await loadAds('campaign')
    if (workspace !== state) return
    const budget = adBundles.find(bundle => bundle.level === 'campaign')?.response.tables?.find(table => table.id === 'budget')
    const target = (budget?.rows || []).find(row => row.drill?.level === 'target' && row.drill.adType && row.drill.campaignId)
    if (!target) return
    const ok = await loadAds('target', target.drill.adType, target.drill.campaignId)
    if (!ok || workspace !== state) return
    const targets = adBundles.find(bundle => bundle.level === 'target' && adSelection && bundle.key === adSelectionKey('target', adSelection))?.response.tables?.find(table => table.id === 'targets')
    const term = (targets?.rows || []).find(row => row.drill?.level === 'searchTerm' && row.drill.adGroupId && row.drill.targetFamily && row.drill.targetId)
    if (term) await loadAds('searchTerm', term.drill.adType, term.drill.campaignId, term.drill.adGroupId, term.drill.targetFamily, term.drill.targetId)
  }
  async function loadAds(level, adType = null, campaignId = null, adGroupId = null, targetFamily = null, targetId = null, refresh = false) {
    if (!wsState) return false
    if (level === 'target' && (!adType || !campaignId)) return false
    if (level === 'searchTerm' && (!adType || !campaignId || !adGroupId || !targetFamily || !targetId)) return false
    const selection = level === 'campaign' ? null : { adType, campaignId, adGroupId: level === 'searchTerm' ? adGroupId : null, targetFamily: level === 'searchTerm' ? targetFamily : null, targetId: level === 'searchTerm' ? targetId : null }
    applySelection(level, selection)
    const key = adSelectionKey(level, selection)
    if (adBundles.some(bundle => bundle.key === key) && !refresh) { applyFocus(); render(); return true }
    adController?.abort(); adRevision += 1
    const id = adRevision
    adController = new AbortController()
    const query = { ...wsState.scope, level, adType: level === 'campaign' ? null : adType, campaignId: level === 'campaign' ? null : campaignId, adGroupId: level === 'searchTerm' ? adGroupId : null, targetFamily: level === 'searchTerm' ? targetFamily : null, targetId: level === 'searchTerm' ? targetId : null }
    wsState.adPhase = 'loading'; wsState.adError = ''; wsState.adQuery = query
    adLevel = level
    render()
    try {
      const raw = await request.get('/api/daily-review/advertising', query, adController.signal)
      if (id !== adRevision || !wsState) return false
      const response = checkDrEcho(raw, query, 'advertising')
      adBundles = [...adBundles.filter(bundle => bundle.key !== key), { level, key, selection, response }]
      wsState.bundles = [{ level: 'asin', response: wsState.response }, ...adBundles]
      wsState.adPhase = 'success'
      applyFocus()
      render()
      return true
    } catch (caught) {
      if (caught.name === 'AbortError' || !wsState) return false
      wsState.adError = caught.message; wsState.adPhase = 'error'
      render()
      return false
    }
  }

  function workspacePanel(root) {
    if (!wsState) return
    const box = card(`复盘工作台 · ${selectedAsin}`, '分支树、证据表与广告链均来自服务端；未评估节点不等于正常')
    box.head.append(btn('返回清单', () => closeWorkspace(), 'btn'))
    const body = box.body
    if (wsState.error) { body.append(noticeEl(wsState.error, 'error'), btn('重试', () => openWorkspace(selectedAsin, null, true))); root.append(box.root); return }
    const response = wsState.response
    if (!response) { body.append(noticeEl('正在读取复复盘工作台…', 'warn')); root.append(box.root); return }
    if (response.warnings?.length) body.append(noticeEl(`警告：${response.warnings.join('；')}`, 'warn'))
    body.append($('div', 'scope').append(chip(`分析日 ${response.windows.yesterday.end}`), chip(`D7 ${response.windows.d7.start}~${response.windows.d7.end}`, 'muted'), chip(`D14 ${response.windows.d14.start}~${response.windows.d14.end}`, 'muted'), chip('基线不含分析日', 'muted')))
    const summary = response.summary
    if (summary) {
      const strip = $('div', 'na-kpis')
      const unit = summary.currency
      for (const [label, value] of [['昨日销量', count(summary.yesterday.metrics.units)], ['昨日销售额', num(summary.yesterday.metrics.sales)], ['昨日净利润', num(summary.yesterday.metrics.netProfit)], ['昨日净利率', pctNum(summary.yesterday.metrics.ratios.netMargin)], ['D7 日均销量', count(summary.dailyUnits7)], ['实际单价', num(summary.realizedPrice)], ['D7 基准单价', num(summary.baselinePrice)], ['CVR 对比', COMPARISON[summary.cvrComparison] || summary.cvrComparison]]) {
        const node = $('div', 'card kpi')
        node.append($('span', '', label), $('strong', '', value), $('small', '', unit || ''))
        strip.append(node)
      }
      body.append(strip)
    }
    const graph = mergeBundles(wsState.bundles.filter(bundle => bundle.response))
    const map = $('div', 'na-pathmap')
    for (const lane of ['sales', 'profit', 'advertising']) {
      const column = $('div', 'na-lane')
      column.append($('h4', '', { sales: '销售', profit: '利润', advertising: '广告' }[lane]))
      for (const entry of graph.lanes[lane]) {
        const button = btn(`${NODE_STATE[entry.node.state] || entry.node.state} · ${entry.node.title}`, () => { focused = entry.node.id; save(); render() }, `na-node${focused === entry.node.id ? ' na-node--on' : ''} na-node--${entry.node.state}`)
        button.setAttribute('aria-pressed', String(focused === entry.node.id))
        button.setAttribute('title', entry.node.detail)
        column.append(button)
      }
      map.append(column)
    }
    body.append($('h3', 'na-panel-title', '推理分支树'), map)
    const entry = focused ? graph.byId.get(focused) : graph.entries[0]
    if (entry) {
      const node = entry.node
      const detail = $('div', 'na-node-detail')
      detail.append($('h4', '', `${NODE_STATE[node.state] || node.state} · ${node.title}`), $('p', '', node.detail))
      if (node.operands?.length) {
        const list = $('ul', 'na-operands')
        for (const operand of node.operands) list.append($('li', '', `${operand.label}：${fmtCell(operand.value, operand.unit) === DASH ? UNKNOWN : fmtCell(operand.value, operand.unit)}`))
        detail.append(list)
      }
      if (node.parents?.length) detail.append($('p', 'hint', `上游节点：${node.parents.map(id => graph.byId.get(id)?.node.title || id).join('；')}`))
      if (node.action) detail.append($('p', 'hint', `建议动作：${node.action.label}（${node.action.key}；仅建议，不执行）`))
      const tables = (node.tableIds || []).map(id => entry.bundle.response.tables.find(table => table.id === id)).filter(Boolean)
      const missing = (node.tableIds || []).filter(id => !entry.bundle.response.tables.some(table => table.id === id))
      for (const table of tables) detail.append(evidenceTable(table))
      if (missing.length) detail.append($('p', 'hint', `未返回证据表：${missing.join('、')}`))
      body.append(detail)
    }
    const actions = graph.entries.map(entry => entry.node.action).filter(Boolean)
    if (actions.length) body.append($('p', 'hint', `建议动作（去重）：${[...new Map(actions.map(action => [action.key, action])).values()].map(action => action.label).join('；')}`))
    const loss = response.loss
    if (loss) body.append($('p', '', `亏损结构：${LOSS_STATE[loss.state] || loss.state} · 净利润 ${num(loss.netProfit)} · 退款 ${num(loss.refundAmount)} · 广告花费 ${num(loss.adSpend)} · 退款后 ${num(loss.afterRefund)} · 广告后 ${num(loss.afterAdvertising)} · 退款占比 ${pctNum(loss.refundShare)} · 广告占比 ${pctNum(loss.advertisingShare)}`))
    if (response.stock) body.append($('p', '', `库存：可售 ${count(response.stock.available)} · 加权日均 ${num(response.stock.weightedDailyUnits)} · 可售天数 ${response.stock.sellableDaysState === 'infinite' ? '无限' : response.stock.sellableDaysState === 'missing' ? DASH : num(response.stock.sellableDays)} · 低库存 ${response.stock.lowStock === null ? UNKNOWN : response.stock.lowStock ? '是' : '否'} · ${response.stock.caveat}`))
    const plan = summary?.planning
    if (plan) body.append($('p', '', `规划：观测广告占比 ${pctNum(plan.observedAdShare)} · 目标广告订单 ${count(plan.targetAdOrders)} · 所需点击 ${count(plan.requiredClicks)}（缺口 ${count(plan.clickGap)}） · 所需曝光 ${count(plan.requiredImpressions)}（缺口 ${count(plan.impressionGap)}） · 状态 ${plan.state} · ${plan.definition}`))
    const tables = response.tables || []
    if (tables.length) {
      body.append($('h3', 'na-panel-title', '证据表'))
      for (const table of tables) body.append(evidenceTable(table))
    }
    const chain = $('div', 'na-chain')
    chain.append($('h3', 'na-panel-title', '广告链（按需读取）'))
    const chainBar = $('div', 'na-toolbar')
    chainBar.append(
      btn('读取活动链', () => loadChain(), 'btn'),
      btn('读取活动层', () => loadAds('campaign'), 'btn'),
    )
    chain.append(chainBar)
    if (adSelection) {
      const parts = [adSelection.campaignId]
      if (adSelection.adGroupId) parts.push(adSelection.adGroupId)
      if (adSelection.targetFamily) parts.push(adSelection.targetFamily)
      if (adSelection.targetId) parts.push(adSelection.targetId)
      chain.append($('div', 'scope').append(chip(`投放类型 ${adSelection.adType}`, 'muted'), chip(`已选 ${parts.join(' · ')}`)))
    }
    if (wsState.adError) chain.append(noticeEl(wsState.adError, 'error'), btn('重试广告层', () => wsState?.adQuery && loadAds(wsState.adQuery.level, wsState.adQuery.adType, wsState.adQuery.campaignId, wsState.adQuery.adGroupId, wsState.adQuery.targetFamily, wsState.adQuery.targetId, true)))
    if (wsState.adPhase === 'loading') chain.append(noticeEl('正在读取广告层…', 'warn'))
    for (const bundle of adBundles) {
      const tables = bundle.response.tables || []
      const levelText = { campaign: '活动层', target: '投放层', searchTerm: '搜索词层' }[bundle.level] || bundle.level
      chain.append($('p', 'hint', `${levelText}：${bundle.response.nodes.length} 个节点`))
      for (const table of tables) {
        const nextLevel = bundle.level === 'campaign' && table.id === 'budget' ? 'target' : bundle.level === 'target' && table.id === 'targets' ? 'searchTerm' : null
        chain.append(evidenceTable(table, nextLevel ? row => selectionButton(row, nextLevel) : undefined))
      }
    }
    if (!adBundles.length) chain.append($('p', 'hint', '广告链只在你点击后读取；不会自动采集或预取'))
    body.append(chain)
    body.append(sourceDetails(response, '来源、窗口与查询回显'))
    root.append(box.root)
  }
  /** Selectable drill row: the exact identity of a returned drill becomes the next level's request (no fan-out). */
  function selectionButton(row, level) {
    const drill = row?.drill
    if (!drill || drill.level !== level) return DASH
    if (!drill.adType || !drill.campaignId) return DASH
    if (level === 'searchTerm' && (!drill.adGroupId || !drill.targetFamily || !drill.targetId)) return DASH
    const on = adSelection && level === 'target'
      ? adSelection.adType === drill.adType && adSelection.campaignId === drill.campaignId
      : adSelection && adSelection.adType === drill.adType && adSelection.campaignId === drill.campaignId &&
        adSelection.adGroupId === drill.adGroupId && adSelection.targetFamily === drill.targetFamily && adSelection.targetId === drill.targetId
    const label = level === 'target' ? (on ? '已选活动' : '选择活动') : (on ? '已选投放' : '选择投放')
    return btn(label, () => (level === 'target'
      ? loadAds('target', drill.adType, drill.campaignId)
      : loadAds('searchTerm', drill.adType, drill.campaignId, drill.adGroupId, drill.targetFamily, drill.targetId)), 'btn')
  }
  function evidenceTable(table, extra) {
    const head = [[...(table.rows.some(row => row.label || row.note || row.identity?.searchTerm) ? ['项目'] : []), ...table.columns.map(column => ({ text: column.label, title: `单位 ${column.unit}` })), ...(table.rows.some(row => row.state) ? ['状态'] : []), ...(extra ? [''] : [])]]
    const rows = table.rows.map(row => {
      const cells = []
      if (head[0].length && head[0][0].text === '项目') {
        const label = $('span', 'na-product')
        label.append($('strong', '', row.label || row.identity?.searchTerm || row.key))
        if (row.identity?.searchTerm && row.label) label.append($('span', 'na-title', row.identity.searchTerm))
        if (row.note) label.append($('span', 'na-sub', row.note))
        cells.push(label)
      }
      for (const column of table.columns) cells.push({ text: fmtCell(row.values?.[column.key] ?? null, column.unit), cls: 'na-num' })
      if (head[0].some(cell => cell.text === '状态')) cells.push({ text: row.state || DASH, cls: 'na-num' })
      if (extra) cells.push(extra(row) || DASH)
      return cells
    })
    const box = $('div', 'na-etable')
    box.append($('p', 'hint', `${table.title} · 粒度 ${table.grain} · ${table.rows.length} 行${table.note ? ` · ${table.note}` : ''}`))
    box.append(tableEl({ head, rows, cls: 'metrics-table', caption: table.title }))
    return box
  }

  function render() {
    if (!active) return
    const root = $('div', 'next-analytics na-dailyreview')
    main.replaceChildren(root)
    const { root: bar, body } = card('范围', '一个店铺 + 一个分析日 + 一个展示币种')
    const shops = options?.shops || []
    const select = selectEl({ options: shops.map(shop => ({ value: shopKey(shop), label: shopLabel(shop) })), value: acct ? `${acct}\u001f${mkt}` : '', disabled: !shops.length, onChange: () => { const shop = shops.find(entry => shopKey(entry) === select.value); if (shop) patchScope({ acct: shop.sourceAccount, mkt: shop.marketId }) } })
    const last = options?.lastCompleteDay || ''
    const date = textInput({ type: 'date', value: end || options?.defaultEndDate || '', max: last, onInput: value => { if (isIsoDate(value) && (!last || value <= last)) patchScope({ end: value === options?.defaultEndDate ? '' : value }) } })
    const modes = options?.currencies?.modes || ['original']
    const currencySelect = selectEl({ options: modes.map(mode => ({ value: mode, label: mode === 'original' ? '来源原币' : mode })), value: currency, disabled: !options, onChange: () => patchScope({ currency: currencySelect.value }) })
    const refresh = btn(screenPhase === 'loading' ? '读取中…' : '刷新', () => loadScreening(true), 'btn')
    refresh.disabled = !scope()
    const row = $('div', 'na-toolbar')
    row.append(field('店铺', select), field('分析日', date), field('币种', currencySelect), chip(`时区 ${options?.timeZone || 'Asia/Shanghai'}`, 'muted'), chip(`最后完整日 ${last || UNKNOWN}`, 'muted'), refresh)
    body.append(row)
    if (optionError) body.append(noticeEl(`选项读取失败：${optionError}`, 'error'), btn('重试选项', loadOptions))
    if (options && !shops.length) body.append(noticeEl('当前没有可选店铺', 'warn'))
    root.append(bar)
    for (const notice of notices) root.append(noticeEl(notice, 'warn'))
    if (screenError) root.append(noticeEl(screenError, 'error'), btn('重试清单', () => loadScreening(true)))
    if (!screening) { if (!screenError) root.append(noticeEl(screenPhase === 'loading' ? '正在读取复盘清单…' : '尚未读取', 'warn')); return }
    const ribbon = $('div', 'na-ribbon')
    ribbon.append(chip(shopLabel(screening.queryEcho.shop)), chip(`分析日 ${screening.windows.yesterday.end}`), chip(`D7 ${screening.windows.d7.start}~${screening.windows.d7.end}`, 'muted'), chip(`D14 ${screening.windows.d14.start}~${screening.windows.d14.end}`, 'muted'), chip(`返回 ${screening.rows.length}/${screening.totalRows}`, screening.truncated ? 'warn' : 'muted'), chip(`生成 ${screening.generatedAt}`, 'muted'))
    root.append(ribbon)
    if (screening.warnings?.length) root.append(noticeEl(`警告：${screening.warnings.join('；')}`, 'warn'))
    if (selectedAsin) workspacePanel(root)
    else screeningTable(root)
    root.append(sourceDetails(screening, '来源、窗口与查询回显'))
  }

  return {
    enter() {
      active = true
      acct = ''; mkt = ''; end = ''; currency = 'original'
      selectedAsin = null; pendingRestore = null; notices = []
      wsController?.abort(); adController?.abort(); wsRevision += 1; adRevision += 1
      workspace = null; wsState = null; adBundles = []; focused = null; pendingNode = null
      groupReset()
      screening = null; screenError = ''
      if (options) { acceptUrlScope(); loadScreening() } else loadOptions()
      render()
    },
    stop() {
      active = false
      screenController?.abort(); screenRevision += 1
      wsController?.abort(); adController?.abort(); wsRevision += 1; adRevision += 1
      optionController?.abort()
      for (const dialog of dialogs) dialog.close()
      dialogs = []
    },
  }
  function groupReset() { groups = [...DEFAULT_GROUPS]; search = ''; salesFilter = ''; profitFilter = ''; cvrFilter = ''; sortKey = null; page = 1; pageSize = 50; focused = null; pendingNode = null; adBundles = []; adSelection = null }
}
