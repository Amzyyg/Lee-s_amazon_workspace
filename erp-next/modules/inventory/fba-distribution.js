// FBA "Amazon inventory distribution" (亚马逊库存分布) tab: its own options, list and detail GETs.
// Contract: frontend/src/api/fbaDistribution.ts, types/fbaDistribution.ts, backend/Modules/FbaDistributionContracts.cs.
// One exact sourceAccount + warehouse pool per request; quantities are confirmed latest daily ending balances only —
// newer movements and current stock never fill them. Read-only, no derived quantity.
import { el, button, chip, note, card, num, count, text, table, pager, field, saveUrl, params, provenance, scopes, detailDrawer } from './shared.js'

const HASH = 'fba'
const BASE = '/api/inventory/fba/distribution'
const PAGE_SIZES = [25, 50, 100, 200]

export const scopeId = scope => JSON.stringify([scope.sourceAccount, scope.warehouseId])

export function listParams(q) {
  return { sourceAccount: q.sourceAccount, warehouseId: q.warehouseId, text: q.text.trim(), page: q.page, pageSize: q.pageSize }
}

export function detailParams(q) {
  return { sourceAccount: q.sourceAccount, warehouseId: q.warehouseId, key: q.key, snapshotVersion: q.snapshotVersion }
}

function query(params) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) search.set(key, String(value))
  return search.toString()
}

/** Only the reply of this exact pool, text and page size is rendered. */
export function checkListEcho(raw, requested) {
  const echo = raw?.queryEcho
  if (!echo) throw new Error('响应缺少 queryEcho，无法确认库存分布范围')
  if (echo.sourceAccount !== requested.sourceAccount || echo.warehouseId !== requested.warehouseId) throw new Error('响应回显的账号/仓库池与请求不一致，未渲染')
  if (String(echo.text || '').trim() !== requested.text.trim()) throw new Error('响应回显的文本筛选与请求不一致，未渲染')
  if (Number(echo.pageSize) !== requested.pageSize) throw new Error('响应回显的每页条数与请求不一致，未渲染')
  if (raw?.scope && (raw.scope.sourceAccount !== requested.sourceAccount || raw.scope.warehouseId !== requested.warehouseId)) throw new Error('响应范围与请求的账号/仓库池不一致，未渲染')
}

export function checkDetailEcho(raw, requested) {
  const echo = raw?.queryEcho
  if (!echo) throw new Error('详情响应缺少 queryEcho')
  if (echo.key !== requested.key) throw new Error('详情响应回显的商品键与请求不一致，未渲染')
  if (echo.sourceAccount !== requested.sourceAccount || echo.warehouseId !== requested.warehouseId) throw new Error('详情响应的账号/仓库池与请求不一致，未渲染')
  if (echo.snapshotVersion !== requested.snapshotVersion) throw new Error('详情响应的快照版本与请求不一致，未渲染')
}

export function createDistribution(read) {
  let active = false
  let options = null
  let optionError = ''
  let data = null
  let error = ''
  let request = null
  let revision = 0
  let drawer = null
  let detailKey = ''
  let queryState = { sourceAccount: '', warehouseId: '', text: '', page: 1, pageSize: 50, snapshotVersion: '' }
  const node = el('div', 'next-inventory inv-distribution')
  const main = el('div', 'inv-dist')
  node.append(main)

  function stop() {
    active = false
    request?.abort()
    revision++
    closeDetail()
  }

  function closeDetail() {
    if (drawer) { drawer.onClose = null; drawer.close(); drawer = null }
    if (detailKey) { detailKey = ''; if (active) writeUrl() }
  }

  function writeUrl() {
    saveUrl(HASH, {
      'fdx.tab': 'distribution',
      'fdx.sa': queryState.sourceAccount,
      'fdx.wh': queryState.warehouseId,
      'fdx.q': queryState.text,
      'fdx.page': queryState.page > 1 ? String(queryState.page) : '',
      'fdx.size': queryState.pageSize !== 50 ? String(queryState.pageSize) : '',
      'fdx.key': detailKey,
    })
  }

  function currentScope() {
    return (options?.scopes || []).find(scope => scope.sourceAccount === queryState.sourceAccount && scope.warehouseId === queryState.warehouseId) || null
  }

  function restore() {
    const search = params()
    queryState = {
      sourceAccount: search.get('fdx.sa') || '',
      warehouseId: search.get('fdx.wh') || '',
      text: search.get('fdx.q') || '',
      page: Math.max(1, Number(search.get('fdx.page')) || 1),
      pageSize: PAGE_SIZES.includes(Number(search.get('fdx.size'))) ? Number(search.get('fdx.size')) : 50,
      snapshotVersion: '',
    }
    detailKey = search.get('fdx.key') || ''
  }

  async function loadOptions() {
    optionError = ''
    try {
      const raw = await read(`${BASE}/options`, null)
      options = { scopes: raw?.scopes || [], generatedAt: raw?.generatedAt || null, warnings: raw?.warnings || [] }
      if (!queryState.sourceAccount || !currentScope()) {
        const first = options.scopes[0]
        queryState.sourceAccount = first?.sourceAccount || ''
        queryState.warehouseId = first?.warehouseId || ''
        queryState.snapshotVersion = first?.snapshotVersion || ''
      } else queryState.snapshotVersion = currentScope()?.snapshotVersion || ''
    } catch (issue) {
      optionError = issue.message
    }
    if (!active) return
    if (options?.scopes?.length) load()
    else render()
  }

  async function load() {
    if (!active) return
    if (!queryState.sourceAccount || !queryState.warehouseId) { render(); return }
    const id = ++revision
    request?.abort()
    request = new AbortController()
    data = null
    error = ''
    const requested = listParams(queryState)
    writeUrl()
    render()
    try {
      const raw = await read(`${BASE}/query?${query(requested)}`, null, request.signal)
      if (id !== revision || !active) return
      checkListEcho(raw, requested)
      if (!Array.isArray(raw?.rows)) throw new Error('响应缺少 rows，未渲染')
      data = {
        scope: raw.scope, rows: raw.rows, totalRows: Number(raw.totalRows ?? raw.rows.length), totals: raw.totals || null,
        state: raw.state || 'unavailable', warnings: raw.warnings || [], generatedAt: raw.generatedAt || null, queryEcho: raw.queryEcho,
      }
      if (data.scope?.snapshotVersion) queryState.snapshotVersion = data.scope.snapshotVersion
      render()
      if (detailKey) openDetailByKey(detailKey)
    } catch (issue) {
      if (id !== revision || issue.name === 'AbortError') return
      error = issue.message
      render()
    }
  }

  function scopeOptions() {
    const select = el('select')
    for (const scope of options?.scopes || []) {
      const option = el('option', '', `${scope.warehouseName || scope.warehouseId} · ${scope.sourceAccount}${scope.reportDate ? ` · 确认日 ${scope.reportDate}` : ' · 确认日未知'}`)
      option.value = scopeId(scope)
      select.append(option)
    }
    select.value = scopeId({ sourceAccount: queryState.sourceAccount, warehouseId: queryState.warehouseId })
    select.addEventListener('change', () => {
      const scope = (options?.scopes || []).find(entry => scopeId(entry) === select.value)
      if (!scope) return
      closeDetail()
      queryState = { ...queryState, sourceAccount: scope.sourceAccount, warehouseId: scope.warehouseId, snapshotVersion: scope.snapshotVersion, page: 1 }
      load()
    })
    return select
  }

  function filterForm() {
    const form = el('form', 'inv-filters')
    const input = el('input')
    input.value = queryState.text
    input.placeholder = 'SKU / MSKU / ASIN / 商品名'
    const apply = el('button', 'btn primary', '应用查询')
    apply.type = 'submit'
    form.append(field('账号与仓库池', scopeOptions(), '一个请求只属于一个账号+仓库池'), field('文本', input), apply,
      button('重置草稿', () => { queryState = { ...queryState, text: '', page: 1 }; load() }))
    form.addEventListener('submit', event => {
      event.preventDefault()
      queryState = { ...queryState, text: input.value, page: 1 }
      load()
    })
    return form
  }

  function scopeLine() {
    const scope = data?.scope
    if (!scope) return null
    const chips = [
      chip(`账号 ${scope.sourceAccount}`, 'muted'), chip(`仓库 ${scope.warehouseName || scope.warehouseId}`, 'muted'),
      chip(`确认库存日 ${scope.reportDate || '未知'}`, 'muted'), chip(`最新变动日 ${scope.latestMovementDate || '未知'}`, 'muted'),
      chip(`台账发布 ${scope.latestLedgerPublicationDate || '未知'}`, 'muted'), chip(`变动发布 ${scope.latestMovementPublicationDate || '未知'}`, 'muted'),
      chip(`快照版本 ${scope.snapshotVersion}`, 'muted'),
    ]
    return scopes(chips)
  }

  function countryCell(product, country) {
    const entry = (product.countries || []).find(item => (item.country ?? null) === (country ?? null))
    if (!entry) return el('span', 'inv-hint', '未返回')
    const box = el('div', 'inv-total')
    box.append(el('span', 'inv-num', num(entry.total, 4)))
    box.append(el('small', 'inv-hint', `可售 ${num(entry.sellable, 4)} · 其他 ${num(entry.other, 4)}${entry.sellableShare === null ? ' · 占比未知' : ` · 占比 ${num(entry.sellableShare * 100, 1)}%`}`))
    if (entry.hasMissingQuantities) box.append(chip('存在缺失数量', 'warn'))
    box.append(el('small', 'inv-hint', `${count(entry.ledgerRows)} 台账行`))
    return box
  }

  function render() {
    if (!active) return
    main.replaceChildren()
    main.append(filterForm())
    if (optionError) main.append(note(optionError, 'error'), button('重试库存分布选项', () => loadOptions()))
    for (const warning of options?.warnings || []) main.append(note(warning))
    if (options && !options.scopes.length) {
      main.append(note('没有可用的账号+仓库池；这是选项状态，不是零库存。', 'error'))
      return
    }
    if (error) {
      main.append(note(error, 'error'), button('重试', load))
      return
    }
    if (!data) {
      main.append(el('div', 'inv-state', '正在读取库存分布…'))
      return
    }
    const scope = scopeLine()
    if (scope) main.append(scope)
    const tone = data.state === 'complete' ? 'ok' : data.state === 'partial' ? 'warn' : data.state === 'empty' ? 'muted' : 'bad'
    main.append(scopes([chip(`状态 ${data.state}`, tone), chip(`生成于 ${data.generatedAt || '未知'}`, 'muted')]))
    if (data.state === 'unavailable') main.append(note('该账号+仓库池的库存分布不可用；这不等于没有库存。', 'error'))
    if (data.state === 'partial') main.append(note('部分覆盖：未返回的产品/国家不当作 0。'))
    if (data.state === 'empty') main.append(note('该范围没有已确认的库存分布行；不代表库存为零。'))
    for (const warning of data.warnings) main.append(note(warning))
    main.append(provenance({ scope: data.scope, queryEcho: data.queryEcho, warnings: data.warnings, generatedAt: data.generatedAt, totals: data.totals },
      ['主数量是该账号+仓库池最新已确认的台账期末余额；更新时间的变动和在途不并入，当前库存也不回填。', 'sellableShare 为来源 JSON 比例，null 表示来源未提供。'],
      '范围、来源与回显'))
    const totals = data.totals
    if (totals) {
      const box = card('范围合计', `${count(totals.productCount)} 个商品 · ${count(totals.countryCount)} 个国家/地区`)
      box.body.append(table(['可售', '其他', '合计'], [[num(totals.sellable, 4), num(totals.other, 4), num(totals.total, 4)]]))
      box.body.append(el('p', 'inv-hint', '合计是该次搜索的全部匹配商品（非当前页）；国家/地区是货物的物理存放国，不是销售市场。'))
      main.append(box.box)
    }
    const countries = []
    const seen = new Set()
    for (const product of data.rows) {
      for (const entry of product.countries || []) {
        const key = entry.country ?? ''
        if (seen.has(key)) continue
        seen.add(key)
        countries.push(entry.country)
      }
    }
    const listCard = card('商品分布', `${count(data.totalRows)} 个商品`)
    listCard.body.append(table([
      '商品 / 身份', '可售', '其他', '合计', ...countries.map(country => country || '未指定国家'), '缺失数量',
    ], data.rows.map(product => {
      const identity = product.identity || {}
      const cell = el('div', 'inv-product')
      cell.append(el('span', '', product.productName || '商品名称未知'))
      cell.append(el('small', 'inv-hint', `SKU ${text(identity.sku)} · MSKU ${text(identity.msku)}`))
      cell.append(el('small', 'inv-hint', `ASIN ${text(identity.asin)} · FNSKU ${text(identity.fnsku)} · 源MSKU ${text(identity.sourceMsku)}`))
      const open = button('查看台账与变动证据', () => openDetail(product), 'inv-link')
      cell.append(open)
      return [cell, num(product.sellable, 4), num(product.other, 4), num(product.total, 4),
        ...countries.map(country => countryCell(product, country)),
        product.hasMissingQuantities ? chip('部分数量缺失', 'warn') : chip('完整', 'ok')]
    }), { empty: '该范围没有商品行' }))
    listCard.body.append(pager({ page: data.queryEcho?.page || queryState.page, pageSize: data.queryEcho?.pageSize || queryState.pageSize, count: data.totalRows, rows: data.rows.length }, change => {
      queryState = { ...queryState, page: change.page, pageSize: change.pageSize }
      load()
    }, { sizes: PAGE_SIZES }))
    main.append(listCard.box)
  }

  function openDetail(product) {
    closeDetail()
    detailKey = product.key
    writeUrl()
    drawer = detailDrawer(`库存分布 · ${product.productName || product.identity?.sku || product.key}`)
    drawer.onClose = () => { drawer = null; if (detailKey) { detailKey = ''; if (active) writeUrl() } }
    loadDetail(product)
  }

  function openDetailByKey(key) {
    const product = (data?.rows || []).find(row => row.key === key)
    if (!product) {
      main.append(note(`地址中的商品键不在当前页或当前快照中；本模块不跨页替换读取。`))
      return
    }
    openDetail(product)
  }

  async function loadDetail(product) {
    const body = drawer.body
    const id = ++revision
    request?.abort()
    request = new AbortController()
    body.replaceChildren(el('p', 'inv-hint', '正在读取台账、变动与对账证据…'))
    const requested = detailParams({ ...queryState, key: product.key, snapshotVersion: queryState.snapshotVersion })
    try {
      const raw = await read(`${BASE}/detail?${query(requested)}`, null, request.signal)
      if (id !== revision || !active || !drawer) return
      checkDetailEcho(raw, requested)
      body.replaceChildren(detailBody(raw, product))
    } catch (issue) {
      if (id !== revision || issue.name === 'AbortError' || !drawer) return
      body.replaceChildren(note(`详情读取失败：${issue.message}`, 'error'), button('重试详情', () => loadDetail(product)))
    }
  }

  function detailBody(raw, product) {
    const wrap = el('div', 'inv-detail')
    const identity = raw.identity || product.identity || {}
    const identityCard = card('商品身份与范围')
    identityCard.body.append(table(['字段', '值'], [
      ['来源账号', identity.sourceAccount], ['仓库', `${text(raw.scope?.warehouseName)} (${text(identity.warehouseId)})`],
      ['确认库存日', raw.scope?.reportDate], ['最新变动日', raw.scope?.latestMovementDate], ['快照版本', raw.scope?.snapshotVersion],
      ['SKU', identity.sku], ['MSKU', identity.msku], ['ASIN', identity.asin], ['FNSKU', identity.fnsku], ['源 MSKU', identity.sourceMsku],
      ['商品名称', product.productName],
    ].map(([label, value]) => [label, text(value)])))
    wrap.append(identityCard.box)
    const coverage = raw.movementCoverage
    if (coverage) {
      const coverageCard = card('变动覆盖', `${coverage.coveredDays}/${coverage.expectedDays} 天`)
      coverageCard.body.append(el('p', 'inv-hint', `${text(coverage.startDate)} — ${text(coverage.endDate)}`))
      coverageCard.body.append(note(coverage.missingDates.length ? `缺日：${coverage.missingDates.join('、')}` : '已覆盖全部期望日期'))
      wrap.append(coverageCard.box)
    }
    const ledgerCard = card('台账证据', `${(raw.ledger || []).length} 行`)
    ledgerCard.body.append(table(['国家', '库存属性', '期初', '期末', '净变化', '仓间在途', '事件流水'], (raw.ledger || []).map(entry => [
      text(entry.country), text(entry.disposition), num(entry.startingBalance, 4), num(entry.endingBalance, 4), num(entry.netChange, 4),
      num(entry.inTransitBetweenWarehouses, 4), Object.entries(entry.flows || {}).map(([key, value]) => `${key} ${num(value, 4)}`).join(' · ') || '未发布',
    ]), { empty: '该商品没有台账行' }))
    wrap.append(ledgerCard.box)
    const reconCard = card('对账', `${(raw.reconciliation || []).length} 行`)
    reconCard.body.append(table(['国家', '库存属性', '期初', '期末', '台账净变化', '变动净变化', '差异', '状态'], (raw.reconciliation || []).map(entry => [
      text(entry.country), text(entry.disposition), num(entry.startingBalance, 4), num(entry.endingBalance, 4),
      num(entry.ledgerNetChange, 4), num(entry.movementNetChange, 4), num(entry.difference, 4),
      chip(entry.state === 'matched' ? '一致' : entry.state === 'difference' ? '存在差异' : '证据不足', entry.state === 'matched' ? 'ok' : entry.state === 'difference' ? 'warn' : 'muted'),
    ]), { empty: '该商品没有对账行' }))
    reconCard.body.append(el('p', 'inv-hint', '差异由来源证据直接展示，不在前端重算。'))
    wrap.append(reconCard.box)
    const movementCard = card('变动证据', `${(raw.movements || []).length}/${count(raw.totalMovementRows)} 行`)
    if (raw.movementsTruncated) movementCard.body.append(note(`变动行已截断：仅显示 ${(raw.movements || []).length} 行，来源共 ${count(raw.totalMovementRows)} 行。`))
    movementCard.body.append(table(['报表日期', '期间', '国家', '库存属性', '事件类型', '数量', '运营中心', '参考 ID', '原因', '已对账', '未对账'], (raw.movements || []).map(entry => [
      text(entry.reportDate), entry.period === 'snapshotDay' ? '快照当日' : '快照之后', text(entry.country), text(entry.disposition),
      text(entry.eventType), num(entry.quantity, 4), text(entry.fulfillmentCenter), text(entry.referenceId), text(entry.reason),
      num(entry.reconciledQuantity, 4), num(entry.unreconciledQuantity, 4),
    ]), { empty: '该商品没有变动证据行' }))
    wrap.append(movementCard.box)
    for (const warning of raw.warnings || []) wrap.append(note(warning))
    wrap.append(provenance({ scope: raw.scope, queryEcho: raw.queryEcho, generatedAt: raw.generatedAt }, [], '详情回显'))
    return wrap
  }

  return {
    node,
    render() { if (active) render() },
    enter() {
      if (active) return
      active = true
      restore()
      render()
      loadOptions()
    },
    stop,
  }
}
