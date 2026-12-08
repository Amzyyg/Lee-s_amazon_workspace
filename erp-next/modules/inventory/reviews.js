// Product reviews / returns / customer voice (产品评论与退货): four tabs — the integrated overview (one aggregate
// block per source, never combined) and the three detail sources, each with its own key space and request.
// Contract: frontend/src/api/reviews.ts, types/reviews.ts. Read-only; a count probe per source is a list request
// over the shared scope only.
import { el, button, chip, note, root, card, seg, num, count, text, table, pager, field, optionControl, selected, saveUrl, params, provenance, scopes, detailDrawer, bars, parseLines, isIsoDate } from './shared.js'

const HASH = 'reviews'
const TABS = [['overview', '总览'], ['reviews', '评论'], ['returns', '退货'], ['voc', '客户之声']]
const SOURCES = ['reviews', 'returns', 'voc']
const SOURCE_LABEL = { reviews: '评论', returns: '退货', voc: '客户之声' }
const STARS = ['5', '4', '3', '2', '1']
const BUCKETS = [['day', '按日'], ['week', '按周'], ['month', '按月']]
const PAGE_SIZES = [25, 50, 100, 200]
const MAX_TERMS = 50
const MAX_TERM_LENGTH = 100
const MAX_PRODUCT_KEYS = 20

const PREFIX = { reviews: 'rw.r.', returns: 'rw.t.', voc: 'rw.v.' }

export const keyId = key => JSON.stringify([key.sourceAccount, key.marketId ?? null, key.asin])

export function keyLabel(key) {
  return `${key.asin} · ${key.marketId === null ? '无市场' : key.marketId} · ${key.sourceAccount}`
}

export function defaults(source) {
  return source === 'reviews'
    ? { startDate: '', endDate: '', stars: [], sort: null, page: 1, pageSize: 50 }
    : source === 'returns'
      ? { startDate: '', endDate: '', returnReasons: [], sort: null, page: 1, pageSize: 50 }
      : { healths: [], sort: null, page: 1, pageSize: 50 }
}

export function sharedScope(terms, marketIds, productKeys) {
  return { terms: [...terms], marketIds: [...marketIds], productKeys: productKeys.map(key => ({ ...key })) }
}

export function listBody(source, scope, query) {
  return {
    terms: [...scope.terms],
    marketIds: [...scope.marketIds],
    productKeys: scope.productKeys.map(key => ({ ...key })),
    startDate: source === 'voc' ? '' : query.startDate || '',
    endDate: source === 'voc' ? '' : query.endDate || '',
    stars: source === 'reviews' ? [...query.stars] : [],
    returnReasons: source === 'returns' ? [...query.returnReasons] : [],
    healths: source === 'voc' ? [...query.healths] : [],
    sort: query.sort,
    page: query.page,
    pageSize: query.pageSize,
  }
}

export function probeBody(scope, pageSize) {
  return { ...sharedScope(scope.terms, scope.marketIds, scope.productKeys), startDate: '', endDate: '', stars: [], returnReasons: [], healths: [], sort: null, page: 1, pageSize }
}

export function visualizationBody(scope, overview) {
  return {
    ...sharedScope(scope.terms, scope.marketIds, scope.productKeys),
    startDate: overview.startDate || '', endDate: overview.endDate || '',
    stars: [...overview.stars], returnReasons: [], healths: [], bucket: overview.bucket,
  }
}

export function productsBody(scope, page, pageSize) {
  return {
    ...sharedScope(scope.terms, scope.marketIds, scope.productKeys),
    startDate: '', endDate: '', stars: [], returnReasons: [], healths: [], page, pageSize,
  }
}

function sameJson(left, right) {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}

/** The reply must echo the exact scope this request sent. */
export function checkScopeEcho(echo, body, keys) {
  if (!echo) throw new Error('响应缺少 queryEcho，无法确认查询范围')
  for (const key of keys) {
    if (!(key in echo)) continue
    const got = echo[key]
    const want = body[key]
    const ok = Array.isArray(want) || (want && typeof want === 'object') ? sameJson(want, got) : String(want ?? '') === String(got ?? '')
    if (!ok) throw new Error(`响应回显与请求不一致（${key}），未渲染`)
  }
}

export function dateIssues(startDate, endDate) {
  if (!startDate && !endDate) return []
  if (!startDate || !endDate) return ['评论/退货日期需同时填写起始与结束']
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) return ['日期格式应为 YYYY-MM-DD']
  if (startDate > endDate) return ['起始日期不能晚于结束日期']
  return []
}

const reviewColumns = [
  ['reviewDate', '评论日期'], ['star', '星级'], ['title', '标题'], ['asin', 'ASIN'], ['product', '来源商品字段'],
  ['marketId', '市场'], ['countryName', '国家'], ['productName', '商品名称'], ['listingTitle', 'Listing 标题'],
  ['categoryName', '分类'], ['sellingManagerName', '销售负责人'], ['verified', '已验证（源值）'],
  ['existImage', '含图（源值）'], ['existVideo', '含视频（源值）'], ['helpfulNum', '有用数'], ['state', '状态'], ['result', '结果'],
]
const returnColumns = [
  ['returnDate', '退货日期'], ['orderId', '订单号'], ['sku', 'SKU'], ['asin', 'ASIN'], ['msku', 'MSKU'], ['fnsku', 'FNSKU'],
  ['reason', '退货原因'], ['status', '状态'], ['disposition', '处置'], ['quantity', '数量'], ['marketId', '市场'],
  ['productName', '商品名称'], ['categoryName', '分类'], ['listingTitle', 'Listing 标题'], ['customerComments', '客户备注'],
]
const vocColumns = [
  ['marketName', '市场名称'], ['marketId', '市场'], ['asin', 'ASIN'], ['msku', 'MSKU'], ['sku', 'SKU'],
  ['itemName', '条目名称'], ['productName', '商品名称'], ['categoryName', '分类'], ['pcxHealth', 'PCX 健康度'],
  ['ncxRate', 'NCX 率（源百分点）'], ['ncxCount', 'NCX 数'], ['orderCount', '订单数（来源未说明窗口）'],
  ['mostCommonReturnReasonBucket', '最常见退货原因'], ['mostCommonReturnReasonBucketCount', '原因数量'],
  ['mostCommonReturnReasonBucketPercent', '原因占比（源百分点）'], ['lastUpdate', '来源报表日期'],
]

export function createReviews(main, read) {
  let active = false
  let tab = 'overview'
  let options = null
  let optionError = ''
  let scope = { terms: [], marketIds: [], productKeys: [] }
  let draftScope = { terms: [], marketIds: [], productKeys: [] }
  let states = { reviews: defaults('reviews'), returns: defaults('returns'), voc: defaults('voc') }
  let overview = { startDate: '', endDate: '', stars: [], bucket: 'day', page: 1, pageSize: 25 }
  let data = null
  let error = ''
  let visualization = null
  let products = null
  let productsError = ''
  let probes = { reviews: null, returns: null, voc: null }
  let request = null
  let revision = 0
  let productRequest = null
  let productRevision = 0
  let drawer = null
  let rowKey = ''
  let message = ''

  const sorting = source => options?.sources?.[source]?.sortableFields || []
  const pagingSizes = () => options?.paging?.sizes || PAGE_SIZES

  function stop() {
    active = false
    request?.abort()
    productRequest?.abort()
    revision++
    productRevision++
    closeRow(false)
  }

  function closeRow(save = true) {
    if (drawer) { drawer.onClose = null; drawer.close(); drawer = null }
    if (rowKey) { rowKey = ''; if (save && active) writeUrl() }
  }

  function writeUrl(push = false) {
    const pairs = {
      'rw.tab': tab === 'overview' ? '' : tab,
      'rw.q': scope.terms.join('\n'),
      'rw.mk': scope.marketIds.join(','),
      'rw.pk': scope.productKeys.map(key => JSON.stringify([key.sourceAccount, key.marketId ?? null, key.asin])).join('\n'),
      'rw.ov.bucket': overview.bucket === 'day' ? '' : overview.bucket,
      'rw.ov.from': overview.startDate,
      'rw.ov.to': overview.endDate,
      'rw.ov.star': overview.stars.join(','),
      'rw.ov.page': overview.page > 1 ? String(overview.page) : '',
      'rw.ov.size': overview.pageSize !== 25 ? String(overview.pageSize) : '',
    }
    for (const source of SOURCES) {
      const query = states[source]
      const key = PREFIX[source]
      pairs[`${key}from`] = query.startDate || ''
      pairs[`${key}to`] = query.endDate || ''
      pairs[`${key}sort`] = query.sort ? query.sort.field : ''
      pairs[`${key}dir`] = query.sort ? query.sort.direction : ''
      pairs[`${key}page`] = query.page > 1 ? String(query.page) : ''
      pairs[`${key}size`] = query.pageSize !== 50 ? String(query.pageSize) : ''
      pairs[`${key}row`] = tab === source ? rowKey : ''
      if (source === 'reviews') pairs['rw.r.star'] = query.stars.join(',')
      if (source === 'returns') pairs['rw.t.reason'] = query.returnReasons.join(',')
      if (source === 'voc') pairs['rw.v.health'] = query.healths.join(',')
    }
    saveUrl(HASH, pairs, { push })
  }

  function readProductKeys(raw) {
    const keys = []
    const seen = new Set()
    for (const line of String(raw || '').split(/[\r\n]+/)) {
      const value = line.trim()
      if (!value) continue
      let parsed
      try { parsed = JSON.parse(value) } catch { continue }
      if (!Array.isArray(parsed) || parsed.length !== 3) continue
      const [sourceAccount, marketId, asin] = parsed
      if (typeof sourceAccount !== 'string' || !sourceAccount || typeof asin !== 'string' || !asin) continue
      if (marketId !== null && typeof marketId !== 'string') continue
      const key = { sourceAccount, marketId, asin }
      const id = keyId(key)
      if (seen.has(id)) continue
      seen.add(id)
      keys.push(key)
      if (keys.length >= MAX_PRODUCT_KEYS) break
    }
    return keys
  }

  function restore() {
    const search = params()
    tab = TABS.some(([value]) => value === search.get('rw.tab')) ? search.get('rw.tab') : 'overview'
    scope = {
      terms: parseLines(search.get('rw.q') || ''),
      marketIds: (search.get('rw.mk') || '').split(',').map(value => value.trim()).filter(Boolean),
      productKeys: readProductKeys(search.get('rw.pk')),
    }
    overview = {
      startDate: search.get('rw.ov.from') || '',
      endDate: search.get('rw.ov.to') || '',
      stars: (search.get('rw.ov.star') || '').split(',').filter(value => STARS.includes(value)),
      bucket: BUCKETS.some(([value]) => value === search.get('rw.ov.bucket')) ? search.get('rw.ov.bucket') : 'day',
      page: Math.max(1, Number(search.get('rw.ov.page')) || 1),
      pageSize: PAGE_SIZES.includes(Number(search.get('rw.ov.size'))) ? Number(search.get('rw.ov.size')) : 25,
    }
    for (const source of SOURCES) {
      const key = PREFIX[source]
      const base = defaults(source)
      const field = search.get(`${key}sort`)
      states[source] = {
        ...base,
        startDate: search.get(`${key}from`) || '',
        endDate: search.get(`${key}to`) || '',
        page: Math.max(1, Number(search.get(`${key}page`)) || 1),
        pageSize: PAGE_SIZES.includes(Number(search.get(`${key}size`))) ? Number(search.get(`${key}size`)) : 50,
        sort: field ? { field, direction: search.get(`${key}dir`) === 'asc' ? 'asc' : 'desc' } : null,
        ...(source === 'reviews' ? { stars: (search.get('rw.r.star') || '').split(',').filter(value => STARS.includes(value)) } : {}),
        ...(source === 'returns' ? { returnReasons: (search.get('rw.t.reason') || '').split(',').filter(Boolean) } : {}),
        ...(source === 'voc' ? { healths: (search.get('rw.v.health') || '').split(',').filter(Boolean) } : {}),
      }
    }
    rowKey = search.get(`${PREFIX[tab] || 'rw.r.'}row`) || ''
    draftScope = { terms: [...scope.terms], marketIds: [...scope.marketIds], productKeys: scope.productKeys.map(key => ({ ...key })) }
  }

  async function loadOptions(force = false) {
    if (options && !force) return
    optionError = ''
    try {
      const raw = await read('/api/product-reviews/options', null)
      const set = value => value || { state: 'unavailable', options: [], unavailableReason: '选项未返回' }
      options = {
        asOf: raw?.asOf ?? null,
        processedAsOf: raw?.processedAsOf ?? null,
        markets: set(raw?.markets),
        returnReasons: raw?.returnReasons,
        healths: raw?.healths,
        sources: {
          reviews: raw?.sources?.reviews || { sortableFields: [], columns: [], capabilities: [] },
          returns: raw?.sources?.returns || { sortableFields: [], columns: [], capabilities: [] },
          voc: raw?.sources?.voc || { sortableFields: [], columns: [], capabilities: [] },
        },
        paging: raw?.paging || { sizes: PAGE_SIZES, defaultSize: 50 },
      }
    } catch (issue) {
      optionError = issue.message
    }
    if (active) loadAll()
  }

  function loadAll() {
    if (tab === 'overview') { loadOverview(); loadProducts(); loadProbes() }
    else { loadList(tab); loadProbes() }
  }

  async function loadList(source) {
    if (!active) return
    const query = states[source]
    const issues = source === 'voc' ? [] : dateIssues(query.startDate, query.endDate)
    if (issues.length) { error = issues.join('；'); data = null; writeUrl(); render(); return }
    const id = ++revision
    request?.abort()
    request = new AbortController()
    data = null
    error = ''
    const body = listBody(source, scope, query)
    writeUrl()
    render()
    try {
      const raw = await read(`/api/product-reviews/${source}/query`, body, request.signal)
      if (id !== revision || !active) return
      checkScopeEcho(raw?.queryEcho, body, ['terms', 'marketIds', 'productKeys', 'startDate', 'endDate', 'stars', 'returnReasons', 'healths', 'page', 'pageSize'])
      if (!Array.isArray(raw?.rows)) throw new Error('响应缺少 rows，未渲染')
      data = {
        source, rows: raw.rows, count: raw.count ?? null, page: raw.page ?? body.page, pageSize: raw.pageSize ?? body.pageSize,
        completeness: raw.completeness || 'unavailable', unavailableReason: raw.unavailableReason || null, warnings: raw.warnings || [],
        asOf: raw.asOf || null, processedAsOf: raw.processedAsOf || null, grain: raw.grain || null, sourceName: raw.source || null,
        coverage: raw.coverage || null, queryEcho: raw.queryEcho, columns: raw.columns || [],
      }
      render()
      if (rowKey) openRowByKey(rowKey)
    } catch (issue) {
      if (id !== revision || issue.name === 'AbortError') return
      error = issue.message
      render()
    }
  }

  async function loadProbes() {
    if (!options || !scope.terms.length) {
      probes = { reviews: null, returns: null, voc: null }
      return
    }
    const size = pagingSizes()[0] || 50
    for (const source of SOURCES) {
      const body = probeBody(scope, size)
      try {
        const raw = await read(`/api/product-reviews/${source}/query`, body)
        probes[source] = { count: raw?.count ?? null, completeness: raw?.completeness || 'unavailable', unavailableReason: raw?.unavailableReason || null }
      } catch (issue) {
        probes[source] = { count: null, completeness: 'error', unavailableReason: issue.message }
      }
      if (active) render()
    }
  }

  async function loadOverview() {
    if (!active) return
    const issues = dateIssues(overview.startDate, overview.endDate)
    if (issues.length) { error = issues.join('；'); visualization = null; writeUrl(); render(); return }
    const id = ++revision
    request?.abort()
    request = new AbortController()
    visualization = null
    error = ''
    const body = visualizationBody(scope, overview)
    writeUrl()
    render()
    try {
      const raw = await read('/api/product-reviews/visualization', body, request.signal)
      if (id !== revision || !active) return
      const echo = { terms: body.terms, marketIds: body.marketIds, productKeys: body.productKeys, startDate: body.startDate, endDate: body.endDate, stars: body.stars, returnReasons: body.returnReasons, healths: body.healths }
      checkScopeEcho(raw?.queryEcho, echo, ['terms', 'marketIds', 'productKeys', 'startDate', 'endDate', 'stars', 'returnReasons', 'healths'])
      if (!Array.isArray(raw?.rows)) throw new Error('响应缺少聚合块 rows，未渲染')
      visualization = {
        blocks: raw.rows, processedAsOf: raw.processedAsOf || null, bucket: raw.bucket || overview.bucket,
        dateRange: raw.dateRange || null, completeness: raw.completeness || 'unavailable', unavailableReason: raw.unavailableReason || null,
        warnings: raw.warnings || [], queryEcho: raw.queryEcho,
      }
      render()
    } catch (issue) {
      if (id !== revision || issue.name === 'AbortError') return
      error = issue.message
      render()
    }
  }

  async function loadProducts() {
    if (!active) return
    const id = ++productRevision
    productRequest?.abort()
    productRequest = new AbortController()
    products = null
    productsError = ''
    const body = productsBody(scope, overview.page, overview.pageSize)
    try {
      const raw = await read('/api/product-reviews/products', body, productRequest.signal)
      if (id !== productRevision || !active) return
      if (!Array.isArray(raw?.rows)) throw new Error('响应缺少产品行')
      products = { rows: raw.rows, count: raw.count ?? null, page: raw.page ?? body.page, pageSize: raw.pageSize ?? body.pageSize, sources: raw.sources || {}, processedAsOf: raw.processedAsOf || null }
      render()
    } catch (issue) {
      if (id !== productRevision || issue.name === 'AbortError') return
      productsError = issue.message
      render()
    }
  }

  function scopeForm() {
    const form = el('form', 'inv-filters')
    const info = el('span', 'inv-hint', message)
    const terms = el('textarea')
    terms.value = draftScope.terms.join('\n')
    terms.placeholder = '每行一个精确标识符（最多 50 个，每个 ≤100 字符）'
    terms.addEventListener('input', () => {
      draftScope.terms = parseLines(terms.value).slice(0, MAX_TERMS)
      info.textContent = '范围尚未应用'
    })
    const markets = optionControl(options?.markets, draftScope.marketIds)
    markets.addEventListener('change', () => { draftScope.marketIds = selected(markets); info.textContent = '范围尚未应用' })
    const apply = el('button', 'btn primary', '应用范围')
    apply.type = 'submit'
    const keyChips = el('div', 'inv-scopes')
    if (draftScope.productKeys.length) {
      keyChips.append(chip(`已聚焦 ${draftScope.productKeys.length} 个商品`, 'muted'))
      for (const key of draftScope.productKeys) {
        const node = chip(keyLabel(key), 'muted')
        node.append(button('×', () => {
          draftScope.productKeys = draftScope.productKeys.filter(entry => keyId(entry) !== keyId(key))
          info.textContent = '范围尚未应用'
          render()
        }, 'inv-link'))
        keyChips.append(node)
      }
      keyChips.append(button('清除全部聚焦', () => { draftScope.productKeys = []; info.textContent = '范围尚未应用'; render() }))
    }
    const applyScope = () => {
      const long = draftScope.terms.find(term => term.length > MAX_TERM_LENGTH)
      if (long) { info.textContent = `标识符超过 ${MAX_TERM_LENGTH} 字符：${long.slice(0, 20)}…`; return }
      scope = { terms: [...draftScope.terms], marketIds: [...draftScope.marketIds], productKeys: draftScope.productKeys.map(key => ({ ...key })) }
      message = ''
      closeRow(false)
      loadAll()
    }
    form.append(seg(TABS.map(([value, label]) => [value, probesAllowed(value) ? `${label} ${probeText(value)}` : label]), tab, next => {
      if (next === tab) return
      closeRow(false)
      tab = next
      data = null
      error = ''
      if (!options) { loadOptions(); return }
      tab === 'overview' ? (loadOverview(), loadProducts()) : loadList(tab)
      loadProbes()
    }, '数据来源'),
      field('标识符（精确匹配）', terms), field('市场（多选）', markets), keyChips, apply, info)
    form.addEventListener('submit', event => { event.preventDefault(); applyScope() })
    form.addEventListener('keydown', event => {
      if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); form.requestSubmit() }
    })
    return form
  }

  const probesAllowed = value => value !== 'overview' && scope.terms.length > 0
  const probeText = value => {
    const probe = probes[value]
    if (!probe) return ''
    if (probe.completeness === 'error') return '（计数失败）'
    if (probe.completeness === 'unavailable' || probe.count === null) return '（计数不可用）'
    return `(${count(probe.count)})`
  }

  function queryForm(source) {
    const query = states[source]
    const draft = structuredClone(query)
    const form = el('form', 'inv-filters')
    const info = el('span', 'inv-hint', '')
    form.append(seg(TABS.map(([value, label]) => [value, label]), tab, next => {
      if (next === tab) return
      closeRow(false)
      tab = next
      data = null
      error = ''
      tab === 'overview' ? (loadOverview(), loadProducts()) : loadList(tab)
    }, '数据来源'))
    if (source !== 'voc') {
      const from = el('input'); from.type = 'date'; from.value = draft.startDate
      const to = el('input'); to.type = 'date'; to.value = draft.endDate
      from.addEventListener('change', () => { draft.startDate = from.value; info.textContent = '筛选尚未应用' })
      to.addEventListener('change', () => { draft.endDate = to.value; info.textContent = '筛选尚未应用' })
      form.append(field(source === 'reviews' ? '评论日期起' : '退货日期起', from), field('结束', to), field('备注', el('span', 'inv-hint', '两个日期都留空表示全部已存历史')))
    }
    if (source === 'reviews') {
      const stars = el('select')
      stars.multiple = true
      stars.size = 5
      for (const value of STARS) { const option = el('option', '', `${value} 星`); option.value = value; stars.append(option) }
      for (const option of [...stars.options]) option.selected = draft.stars.includes(option.value)
      stars.addEventListener('change', () => { draft.stars = [...stars.selectedOptions].map(option => option.value); info.textContent = '筛选尚未应用' })
      form.append(field('星级（源值，多选）', stars, 'starFinal 含义未文档化，不作为筛选'))
    }
    if (source === 'returns') {
      const reasons = optionControl(options?.returnReasons, draft.returnReasons)
      reasons.addEventListener('change', () => { draft.returnReasons = selected(reasons); info.textContent = '筛选尚未应用' })
      form.append(field('退货原因（多选）', reasons))
    }
    if (source === 'voc') {
      const healths = optionControl(options?.healths, draft.healths)
      healths.addEventListener('change', () => { draft.healths = selected(healths); info.textContent = '筛选尚未应用' })
      form.append(field('PCX 健康度（多选）', healths, '客户之声是快照，没有日期范围'))
    }
    const sort = el('select')
    for (const key of sorting(source)) for (const direction of ['desc', 'asc']) {
      const option = el('option', '', `${key} ${direction === 'desc' ? '降序' : '升序'}`)
      option.value = `${key}:${direction}`
      sort.append(option)
    }
    if (sort.options.length) {
      sort.value = draft.sort ? `${draft.sort.field}:${draft.sort.direction}` : `${sorting(source)[0]}:desc`
      sort.addEventListener('change', () => {
        const [key, direction] = sort.value.split(':')
        draft.sort = { field: key, direction }
        info.textContent = '筛选尚未应用'
      })
      form.append(field('排序（服务端可排序字段）', sort))
    }
    const apply = el('button', 'btn primary', '应用查询')
    apply.type = 'submit'
    form.append(apply, button('重置', () => { states[source] = { ...defaults(source), pageSize: states[source].pageSize }; loadList(source) }), info)
    form.addEventListener('submit', event => {
      event.preventDefault()
      states[source] = { ...structuredClone(draft), page: 1 }
      loadList(source)
    })
    form.addEventListener('keydown', event => {
      if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); form.requestSubmit() }
    })
    return form
  }

  function overviewForm() {
    const draft = structuredClone(overview)
    const form = el('form', 'inv-filters')
    const info = el('span', 'inv-hint', '')
    const bucket = el('select')
    for (const [value, label] of BUCKETS) { const option = el('option', '', label); option.value = value; bucket.append(option) }
    bucket.value = draft.bucket
    bucket.addEventListener('change', () => { draft.bucket = bucket.value; info.textContent = '筛选尚未应用' })
    const from = el('input'); from.type = 'date'; from.value = draft.startDate
    const to = el('input'); to.type = 'date'; to.value = draft.endDate
    from.addEventListener('change', () => { draft.startDate = from.value; info.textContent = '筛选尚未应用' })
    to.addEventListener('change', () => { draft.endDate = to.value; info.textContent = '筛选尚未应用' })
    const stars = el('select')
    stars.multiple = true
    stars.size = 5
    for (const value of STARS) { const option = el('option', '', `${value} 星`); option.value = value; stars.append(option) }
    for (const option of [...stars.options]) option.selected = draft.stars.includes(option.value)
    stars.addEventListener('change', () => { draft.stars = [...stars.selectedOptions].map(option => option.value); info.textContent = '筛选尚未应用' })
    const apply = el('button', 'btn primary', '应用查询')
    apply.type = 'submit'
    form.append(seg(TABS.map(([value, label]) => [value, label]), tab, next => {
      if (next === tab) return
      closeRow(false)
      tab = next
      data = null
      error = ''
      tab === 'overview' ? (loadOverview(), loadProducts()) : loadList(tab)
      loadProbes()
    }, '数据来源'), field('聚合粒度', bucket), field('日期起（留空为全部历史）', from), field('日期止', to),
      field('星级（源值，多选）', stars), apply, info)
    form.addEventListener('submit', event => {
      event.preventDefault()
      overview = { ...structuredClone(draft), page: 1 }
      loadOverview()
      loadProducts()
    })
    form.addEventListener('keydown', event => {
      if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); form.requestSubmit() }
    })
    return form
  }

  function countTable(label, rows, source) {
    if (!rows) return null
    const box = el('div', 'inv-counts')
    box.append(el('h4', '', label))
    const drillable = source === 'reviews' && label === '星级分布'
    box.append(table(['源值', '计数'], rows.map(entry => {
      const value = entry.value === null ? '未报告' : entry.value
      if (!drillable) return [value, count(entry.count)]
      return [button(`${value}`, () => {
        tab = 'reviews'
        states.reviews = { ...states.reviews, stars: STARS.includes(String(entry.value)) ? [String(entry.value)] : states.reviews.stars, page: 1 }
        closeRow(false)
        loadList('reviews')
      }, 'inv-link'), count(entry.count)]
    })))
    return box
  }

  function dateLane(block) {
    const lane = block.dates
    if (!lane) return null
    const box = el('div', 'inv-lane')
    box.append(el('h4', '', `日期分布（粒度 ${lane.granularity === 'day' ? '日' : lane.granularity === 'week' ? '周' : '月'} · 基准 ${lane.basis}）`))
    box.append(bars((lane.buckets || []).map(bucket => ({
      label: bucket.bucket || '未标注',
      value: bucket.count === null ? null : Number(bucket.count),
      display: `${count(bucket.count)}${bucket.quantity === null || bucket.quantity === undefined ? '' : ` · 数量 ${num(bucket.quantity, 4)}`}`,
    })), { color: '#10b981' }))
    box.append(table(['桶', '计数', '数量'], (lane.buckets || []).map(bucket => [text(bucket.bucket), count(bucket.count), bucket.quantity === null ? '—' : num(bucket.quantity, 4)])))
    return box
  }

  function reasonTrend(block) {
    const trend = block.reasonTrend
    if (!trend) return null
    const periods = trend.periods || []
    const cells = trend.cells || []
    const reasons = []
    for (const cell of cells) {
      const key = JSON.stringify(cell.reason ?? null)
      if (!reasons.some(entry => JSON.stringify(entry.reason ?? null) === key)) reasons.push(cell)
    }
    const box = el('div', 'inv-lane')
    box.append(el('h4', '', `退货原因趋势（粒度 ${trend.granularity === 'day' ? '日' : trend.granularity === 'week' ? '周' : '月'} · 基准 ${trend.basis}）`))
    box.append(table(['期间', '退货记录数'], periods.map(period => [text(period.bucket), count(period.records)]), { empty: '该范围没有期间记录' }))
    box.append(table(['原因', ...periods.map(period => text(period.bucket))], reasons.map(reason => {
      const label = reason.reason === null ? '未报告' : reason.reason === '' ? '空字符串（源值）' : reason.reason
      const values = periods.map(period => {
        const cell = cells.find(entry => (entry.bucket ?? null) === (period.bucket ?? null) && (entry.reason ?? null) === (reason.reason ?? null))
        return cell ? count(cell.records) : '—'
      })
      return [label, ...values]
    }), { empty: '该范围没有原因单元格' }))
    box.append(el('p', 'inv-hint', '稀疏单元格：缺格显示“—”，不是 0；null 与空字符串是两个来源原因。'))
    return box
  }

  function blockCard(block) {
    const box = card(`${SOURCE_LABEL[block.source] || block.source} · ${block.grain}`, `状态 ${block.state}`)
    box.body.append(scopes([
      chip(block.state, block.state === 'available' ? 'ok' : block.state === 'empty' ? 'muted' : 'bad'),
      chip(`匹配行 ${count(block.matchedRows)}`, 'muted'),
      chip(`商品键 ${count(block.productKeys)}`, 'muted'),
      chip(`无 ASIN 行 ${count(block.rowsWithoutAsin)}`, 'muted'),
      chip(`无日期行 ${count(block.rowsWithoutDate)}`, 'muted'),
      chip(`截至 ${block.asOf || '未知'} · 处理 ${block.processedAt || '未知'}`, 'muted'),
    ]))
    if (block.state === 'unavailable') box.body.append(note(`不可用${block.unavailableReason ? `：${block.unavailableReason}` : ''}；这不是 0 行。`, 'error'))
    if (block.state === 'empty') box.body.append(note('该范围没有匹配行；这是已发布数据中的空结果。'))
    if (block.filtersApplied?.length) box.body.append(el('p', 'inv-hint', `已应用筛选：${block.filtersApplied.join('、')}`))
    if (block.filtersIgnored?.length) box.body.append(note(`该来源无法应用：${block.filtersIgnored.join('、')}（响应逐来源说明，不改写回显）`))
    if (block.snapshotNote) box.body.append(el('p', 'inv-hint', `快照说明：${block.snapshotNote}`))
    const lane = dateLane(block)
    if (lane) box.body.append(lane)
    const trend = reasonTrend(block)
    if (trend) box.body.append(trend)
    const tables = [
      ['星级分布', block.stars], ['退货原因分布', block.reasons], ['状态分布', block.statuses],
      ['处置分布', block.dispositions], ['健康度分布', block.healths], ['客户之声退货原因', block.vocReturnReasons],
    ]
    for (const [label, rows] of tables) {
      const node = countTable(label, rows, block.source)
      if (node) box.body.append(node)
    }
    if (block.quantityTotal !== undefined && block.quantityTotal !== null) {
      box.body.append(el('p', 'inv-hint', `退货数量合计 ${num(block.quantityTotal, 4)}（${count(block.quantityRows)} 行带数量；未带数量不算 0）`))
    }
    if (block.rowsWithoutReasonBuckets !== undefined && block.rowsWithoutReasonBuckets !== null) {
      box.body.append(el('p', 'inv-hint', `缺少原因桶的行：${count(block.rowsWithoutReasonBuckets)}`))
    }
    return box.box
  }

  function productsCard() {
    const box = card('商品范围', products ? `${count(products.count)} 个商品键` : '独立于聚合块')
    if (productsError) { box.body.append(note(productsError, 'error'), button('重试商品', loadProducts)); return box.box }
    if (!products) { box.body.append(el('p', 'inv-hint', '正在读取商品计数…')); return box.box }
    box.body.append(table(['ASIN / 市场', 'SKU', '评论', '退货', '客户之声', '退货数量', '聚焦'], products.rows.map(row => {
      const cell = el('div', 'inv-product')
      cell.append(el('span', '', row.asin), el('small', 'inv-hint', `${row.marketId || '无市场'} · ${row.sourceAccount || '账号未知'}`))
      const counts = row.counts || {}
      return [cell, (row.skus || []).join(', ') || '—', count(counts.reviews), count(counts.returns), count(counts.voc),
        row.returnQuantity === null ? '未知' : num(row.returnQuantity, 4),
        button('聚焦该商品', () => {
          const key = { sourceAccount: row.sourceAccount, marketId: row.marketId ?? null, asin: row.asin }
          if (!draftScope.productKeys.some(entry => keyId(entry) === keyId(key))) draftScope.productKeys = [...draftScope.productKeys, key].slice(0, MAX_PRODUCT_KEYS)
          render()
        })]
    }), { empty: '该范围没有商品键' }))
    box.body.append(pager({ page: products.page, pageSize: products.pageSize, count: products.count, rows: products.rows.length }, change => {
      overview = { ...overview, page: change.page, pageSize: change.pageSize }
      loadProducts()
    }, { sizes: pagingSizes() }))
    box.body.append(el('p', 'inv-hint', '每个来源独立计数，不相加、不去重合并。'))
    return box.box
  }

  function listTable(source) {
    const columns = source === 'reviews' ? reviewColumns : source === 'returns' ? returnColumns : vocColumns
    const rows = (data.rows || []).map((row, index) => {
      const values = columns.map(([key, label]) => {
        const value = row[key]
        if (key === 'asin' && value) return button(String(value), () => openRow(row), 'inv-link')
        if (key === 'customerComments' || key === 'title') return value === null || value === undefined ? '未知' : `${String(value).slice(0, 80)}${String(value).length > 80 ? '…' : ''}`
        if (key === 'ncxRate' || key === 'mostCommonReturnReasonBucketPercent') return value === null || value === undefined ? '未知' : `${num(value, 4)}%`
        if (key === 'quantity' || key === 'helpfulNum' || key === 'ncxCount' || key === 'orderCount') return value === null || value === undefined ? '未知' : num(value, 4)
        return text(value)
      })
      return values
    })
    const head = columns.map(([key, label]) => {
      if (!sorting(source).includes(key)) return { label }
      const current = states[source].sort
      const direction = current?.field === key ? current.direction : null
      return {
        label, active: direction !== null, dir: direction,
        onSort: () => {
          const first = ['quantity', 'helpfulNum', 'ncxCount'].includes(key) ? 'desc' : 'asc'
          const next = direction === null ? { field: key, direction: first } : direction === first ? { field: key, direction: first === 'asc' ? 'desc' : 'asc' } : null
          states[source] = { ...states[source], sort: next, page: 1 }
          loadList(source)
        },
      }
    })
    const box = card(SOURCE_LABEL[source], `${count(data.count)} 行`)
    box.body.append(table(head, rows, { empty: '该范围没有行；不代表记录数为零', onRow: index => openRow(data.rows[index]) }))
    box.body.append(pager({ page: data.page, pageSize: data.pageSize, count: data.count, rows: data.rows.length }, change => {
      states[source] = { ...states[source], page: change.page, pageSize: change.pageSize }
      loadList(source)
    }, { sizes: pagingSizes() }))
    box.body.append(el('p', 'inv-hint', '点击行查看完整记录（按 rowKey 单独读取）。数值缺失显示“未知”，空字符串保留为源值。'))
    return box.box
  }

  function render() {
    if (!active) return
    const box = root()
    box.append(scopeForm())
    if (optionError) box.append(note(optionError, 'error'), button('重试选项', () => loadOptions(true)))
    if (options) {
      const status = [chip(`选项截至 ${options.asOf || '未知'}`, 'muted'), chip(`处理层写入 ${options.processedAsOf || '未知'}`, 'muted')]
      if (scope.terms.length) status.push(chip(`标识符 ${scope.terms.length} 个`, 'muted'))
      if (scope.marketIds.length) status.push(chip(`市场 ${scope.marketIds.length} 个`, 'muted'))
      if (scope.productKeys.length) status.push(chip(`聚焦商品 ${scope.productKeys.length} 个`, 'muted'))
      box.append(scopes(status))
    }
    if (tab === 'overview') {
      box.append(overviewForm())
      if (error) { box.append(note(error, 'error'), button('重试聚合', loadOverview)); main.replaceChildren(box); return }
      if (!visualization) { box.append(el('div', 'inv-state', '正在读取三个来源的聚合块…')); main.replaceChildren(box); return }
      const meta = [chip(`聚合完整性 ${visualization.completeness}`, visualization.completeness === 'complete' ? 'ok' : visualization.completeness === 'partial' ? 'warn' : 'bad')]
      meta.push(chip(`粒度 ${visualization.bucket}`, 'muted'))
      if (visualization.dateRange) meta.push(chip(`范围 ${visualization.dateRange.start || '不限'} — ${visualization.dateRange.end || '不限'}`, 'muted'))
      box.append(scopes(meta))
      if (visualization.completeness === 'unavailable') box.append(note(`聚合不可用${visualization.unavailableReason ? `：${visualization.unavailableReason}` : ''}`, 'error'))
      for (const warning of visualization.warnings || []) box.append(note(warning))
      box.append(provenance({ queryEcho: visualization.queryEcho, bucket: visualization.bucket, dateRange: visualization.dateRange, processedAsOf: visualization.processedAsOf, warnings: visualization.warnings },
        ['三个来源各自独立成块：不相加、不平均、不合并成一个总数或评分。'], '来源与已应用条件'))
      box.append(el('p', 'inv-hint', '点击星级行的数值可跳转到评论页并带上该星级筛选。'))
      const grid = el('div', 'inv-lanes')
      for (const block of visualization.blocks) grid.append(blockCard(block))
      box.append(grid)
      box.append(productsCard())
      main.replaceChildren(box)
      return
    }
    box.append(queryForm(tab))
    const sets = tab === 'returns' ? [options?.returnReasons] : tab === 'voc' ? [options?.healths] : []
    for (const set of sets) {
      if (set?.state === 'unavailable') box.append(note(`${set.unavailableReason || '选项不可用'}；相关筛选已禁用`))
    }
    if (error) {
      box.append(note(error, 'error'), button('重试', () => loadList(tab)))
      main.replaceChildren(box)
      return
    }
    if (!data) {
      box.append(el('div', 'inv-state', `正在读取${SOURCE_LABEL[tab]}…`))
      main.replaceChildren(box)
      return
    }
    const status = [chip(`完整性 ${data.completeness}`, data.completeness === 'complete' ? 'ok' : data.completeness === 'partial' ? 'warn' : 'bad')]
    if (data.asOf) status.push(chip(`截至 ${data.asOf}`, 'muted'))
    if (data.processedAsOf) status.push(chip(`处理层写入 ${data.processedAsOf}`, 'muted'))
    if (data.grain) status.push(chip(`粒度 ${data.grain}`, 'muted'))
    box.append(scopes(status))
    if (data.completeness === 'unavailable') box.append(note(`来源不可用${data.unavailableReason ? `：${data.unavailableReason}` : ''}；这不等于 0 行。`, 'error'))
    if (data.completeness === 'partial') box.append(note('部分覆盖：未返回的行不当作 0。'))
    for (const warning of data.warnings || []) box.append(note(warning))
    box.append(provenance({ source: data.sourceName, grain: data.grain, asOf: data.asOf, processedAsOf: data.processedAsOf, completeness: data.completeness, coverage: data.coverage, columns: data.columns, queryEcho: data.queryEcho },
      ['三个来源从不互相合并；本页只显示当前来源。'], '来源与已应用条件'))
    box.append(listTable(tab))
    main.replaceChildren(box)
  }

  function openRow(row) {
    if (!row) return
    closeRow(false)
    rowKey = row.rowKey
    writeUrl()
    drawer = detailDrawer(`${SOURCE_LABEL[tab]}记录 · ${row.asin || row.rowKey}`)
    drawer.onClose = () => { drawer = null; if (rowKey) { rowKey = ''; if (active) writeUrl() } }
    const source = tab
    const body = drawer.body
    body.append(el('p', 'inv-hint', '正在按 rowKey 读取完整记录…'))
    loadRow(source, row, body)
  }

  async function loadRow(source, row, body) {
    const id = ++revision
    request?.abort()
    request = new AbortController()
    try {
      const raw = await read(`/api/product-reviews/${source}/row?${new URLSearchParams({ rowKey: row.rowKey })}`, null, request.signal)
      if (id !== revision || !active || !drawer) return
      if (raw?.queryEcho?.rowKey && raw.queryEcho.rowKey !== row.rowKey) throw new Error('单行响应与请求的行身份不一致')
      body.replaceChildren()
      if (!raw?.item) {
        body.append(note('单行读取未返回该记录（可能已换发布）；下面是列表页中的同一行，未做替换。'))
        body.append(recordBody(source, row))
        return
      }
      body.append(recordBody(source, raw.item))
      body.append(provenance({ source: raw.source, completeness: raw.completeness, asOf: raw.asOf, columns: raw.columns, queryEcho: raw.queryEcho }, [], '单行回显'))
    } catch (issue) {
      if (id !== revision || issue.name === 'AbortError' || !drawer) return
      body.replaceChildren(note(`单行读取失败：${issue.message}；下面是列表页中的同一行，未做替换。`), recordBody(source, row))
    }
  }

  function recordBody(source, row) {
    const wrap = el('div', 'inv-detail')
    const columns = source === 'reviews' ? reviewColumns : source === 'returns' ? returnColumns : vocColumns
    wrap.append(table(['字段', '值'], [...columns, ['rowKey', 'rowKey'], ['batchId', 'batchId']].map(([key, label]) => {
      const value = row[key]
      return [label, value === null || value === undefined ? '未知' : String(value)]
    })))
    if (source === 'reviews') {
      const links = []
      if (row.reviewUrl) links.push(['评论链接', row.reviewUrl])
      if (row.asinUrl) links.push(['ASIN 链接', row.asinUrl])
      if (links.length) {
        const box = card('来源链接')
        for (const [label, href] of links) {
          const anchor = el('a', 'inv-link', label)
          anchor.setAttribute('href', href)
          anchor.setAttribute('rel', 'noopener noreferrer')
          anchor.setAttribute('target', '_blank')
          box.body.append(anchor)
        }
        wrap.append(box.box)
      }
      const boxes = card('评论内容')
      boxes.body.append(el('p', 'inv-hint', `标题：${text(row.title)}`))
      boxes.body.append(el('p', 'inv-hint', `正文：${text(row.content)}`))
      wrap.append(boxes.box)
    }
    if (source === 'voc') {
      for (const [key, label] of [['productReviews', '商品评论'], ['returnComments', '退货备注'], ['returnSummaries', '退货摘要'], ['returnReasonBuckets', '退货原因桶']]) {
        const entries = row[key]
        const box = card(label, entries === null || entries === undefined ? '来源未提供' : `${entries.length} 条`)
        if (entries === null || entries === undefined) box.body.append(el('p', 'inv-hint', 'null 表示来源未报告该字段；空数组表示已报告但没有条目。'))
        else if (!entries.length) box.body.append(el('p', 'inv-hint', '已报告，但没有条目。'))
        else {
          const heads = key === 'productReviews' ? ['标题', '评论'] : key === 'returnComments' ? ['备注', '订单', '退货时间'] : key === 'returnSummaries' ? ['摘要', '订单'] : ['原因', '计数', '占比（源百分点）']
          box.body.append(table(heads, entries.map(entry => key === 'productReviews' ? [text(entry.title), text(entry.comment)]
            : key === 'returnComments' ? [text(entry.memo), text(entry.orderId), text(entry.returnTime)]
              : key === 'returnSummaries' ? [text(entry.comment), text(entry.orderId)]
                : [text(entry.returnReason), count(entry.count), entry.percent === null ? '未知' : `${num(entry.percent, 4)}%`])))
        }
        wrap.append(box.box)
      }
    }
    return wrap
  }

  function openRowByKey(key) {
    const row = (data?.rows || []).find(entry => entry.rowKey === key)
    if (row) openRow(row)
    else main.append(note('地址中的记录不在当前页；本模块不跨页替换读取。'))
  }

  return {
    enter() {
      active = true
      restore()
      render()
      loadOptions()
    },
    stop,
  }
}
