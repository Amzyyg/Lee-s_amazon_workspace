// 店铺资料 (nav id `shops`): read-only shop ledger with country / authorization filters, pagination and an exact
// shop inspector keyed by shopId + siteId. Endpoints: GET /api/shops/options, GET /api/shops.
import { el, card, chip, notice, button, textInput, selectBox, field, tableNode, pager, dialog, createScope, scoped, urlState, empty, ensureStyles } from './core.js'
import { formatMoment } from './format.js'

const BASE = '/api/shops'
const PAGE_SIZES = [25, 50, 100, 200]

const failure = error => {
  if (error?.kind === 'aborted') return null
  if (error?.kind === 'unavailable') return { title: '店铺接口暂不可用', detail: error.detail ?? '服务或数据表未就绪，请稍后重试。' }
  return { title: `读取失败${error?.status ? `（HTTP ${error.status}）` : ''}`, detail: error?.detail ?? error?.message ?? '' }
}

const optionList = set => (Array.isArray(set?.options) ? set.options : []).map(item => ({ value: String(item.value ?? item.id ?? ''), label: item.label ?? String(item.value ?? item.id ?? '') }))

export function createShopsPage(main, client) {
  ensureStyles(import.meta.url)
  const url = urlState('shp.')
  let host = null, scope = null, inspector = null
  let options = null, optionsError = null, data = null, error = null, loading = false
  let applied = { text: '', country: '', authorizationState: '', page: 1, pageSize: 50 }
  let draft = { ...applied }
  let revision = 0

  const restore = () => {
    const saved = url.read()
    applied = {
      text: saved.q ?? '', country: saved.country ?? '', authorizationState: saved.auth ?? '',
      page: Math.max(1, Number(saved.page ?? 1) || 1), pageSize: PAGE_SIZES.includes(Number(saved.size)) ? Number(saved.size) : 50,
    }
    draft = { ...applied }
  }
  const persist = () => url.write({ q: applied.text, country: applied.country, auth: applied.authorizationState, page: applied.page === 1 ? '' : applied.page, size: applied.pageSize === 50 ? '' : applied.pageSize })
  const keyOf = row => `${row.shopId}:${row.siteId}`

  async function loadOptions() {
    try {
      const result = await scoped(scope, signal => client.readJson(`${BASE}/options`, null, signal))
      if (result.skipped) return
      options = result.value
      optionsError = null
    } catch (caught) {
      options = null
      optionsError = caught
    }
    render()
  }

  async function loadShops() {
    const token = ++revision
    loading = true
    error = null
    render()
    try {
      const result = await scoped(scope, signal => client.readJson(BASE, { ...applied }, signal))
      if (result.skipped || token !== revision) return
      const payload = result.value ?? {}
      data = {
        rows: Array.isArray(payload.rows) ? payload.rows : [], count: typeof payload.count === 'number' ? payload.count : null,
        page: payload.page ?? applied.page, pageSize: payload.pageSize ?? applied.pageSize, queryEcho: payload.queryEcho ?? null,
        source: payload.source ?? null, asOf: payload.asOf ?? null, warnings: Array.isArray(payload.warnings) ? payload.warnings : [],
      }
      error = null
    } catch (caught) {
      if (token !== revision) return
      data = null
      error = caught
    } finally {
      if (token === revision) { loading = false; render() }
    }
  }

  function filters() {
    const bar = el('form', 'md-toolbar md-toolbar--wrap')
    bar.addEventListener('submit', event => { event.preventDefault(); applied = { ...draft, page: 1 }; persist(); void loadShops() })
    const countries = optionList(options?.countries), auths = optionList(options?.authorizationStates)
    const disabled = (options?.countries?.state ?? 'unavailable') !== 'available'
    bar.append(
      field('文本', textInput({ value: draft.text, placeholder: '店铺 / 市场 / 卖家 / 国家', label: '文本', onInput: e => { draft.text = e.target.value } }), 'md-field--lg'),
      field('国家', selectBox({ options: [{ value: '', label: '全部' }, ...countries], value: draft.country, disabled, label: '国家', onChange: v => { draft.country = v } })),
      field('授权状态', selectBox({ options: [{ value: '', label: '全部' }, ...auths], value: draft.authorizationState, disabled: (options?.authorizationStates?.state ?? 'unavailable') !== 'available', label: '授权状态', onChange: v => { draft.authorizationState = v } })),
      button('应用', null, { tone: 'primary' }),
    )
    for (const [set, label] of [[options?.countries, '国家'], [options?.authorizationStates, '授权状态']]) {
      if (set?.unavailableReason) bar.append(notice(`${label}选项不可用：${set.unavailableReason}`, 'warn'))
    }
    return bar
  }

  function scopeBar() {
    const box = el('div', 'md-scopebar')
    const echo = data?.queryEcho ?? applied
    if (echo.text) box.append(chip(`文本 ${echo.text}`))
    if (echo.country) box.append(chip(`国家 ${echo.country}`))
    if (echo.authorizationState) box.append(chip(`授权 ${echo.authorizationState}`))
    if (!echo.text && !echo.country && !echo.authorizationState) box.append(chip('范围 全部'))
    if (data?.source) box.append(el('span', 'md-hint', `${data.source}${data.asOf ? ` · 发布 ${formatMoment(data.asOf)}` : ''}${typeof data.count === 'number' ? ` · 全量 ${data.count} 条` : ''}`))
    for (const warning of data?.warnings ?? []) box.append(notice(warning, 'warn'))
    return box
  }

  function openInspector(row) {
    inspector?.destroy()
    const box = dialog({ title: `店铺详情 · ${row.shopName ?? row.shopId}`, width: '760px', onClose: () => { inspector = null } })
    inspector = box
    box.footer.append(button('关闭', () => box.close()))
    const list = el('dl', 'md-kv')
    const pairs = [
      ['店铺名称', row.shopName ?? '—'], ['店铺 ID', row.shopId], ['站点 ID', row.siteId], ['国家', row.country ?? '—'],
      ['市场 ID', row.marketId ?? '—'], ['卖家 ID', row.sellerId ?? '—'], ['授权状态', row.authorizationState ?? '—'],
    ]
    for (const [label, value] of pairs) {
      const wrap = el('div')
      wrap.append(el('dt', '', label), el('dd', '', String(value)))
      list.append(wrap)
    }
    box.body.append(el('p', 'md-hint', `身份键 ${keyOf(row)}（店铺 ID + 站点 ID，不按名称匹配）`), list)
    const warehouses = Array.isArray(row.warehouseAssociations) ? row.warehouseAssociations : []
    box.body.append(el('h3', 'md-section__title', '关联仓库'))
    if (warehouses.length === 0) box.body.append(el('p', 'md-hint', '未关联仓库'))
    else box.body.append(tableNode(['仓库', '仓库 ID'], warehouses.map(w => ({ cells: [w.name ?? '未命名仓库', w.warehouseId] }))))
    box.show()
  }

  function ledger() {
    const box = card('店铺资料')
    if (error) {
      const view = failure(error)
      box.body.append(notice(view.title, 'error'), el('p', 'md-hint', view.detail ?? ''), button('重试', () => void loadShops()))
      return box.root
    }
    if (loading && data === null) { box.body.append(el('p', 'md-hint', '正在读取店铺资料…')); return box.root }
    if (data === null) { box.body.append(empty('尚未读取', '点击“应用”读取当前范围。')); return box.root }
    if (data.rows.length === 0) { box.body.append(empty('没有匹配的店铺', '请调整筛选条件。')); return box.root }
    const rows = data.rows.map(row => {
      const warehouses = Array.isArray(row.warehouseAssociations) ? row.warehouseAssociations : []
      const wh = el('span', '', warehouses.length === 0 ? '未关联' : warehouses.map(w => w.name ?? w.warehouseId).join(' / '))
      return { cells: [row.shopName ?? row.shopId, `${row.siteId} · ${row.country ?? '国家未知'}`, row.shopId, row.marketId ?? '—', row.sellerId ?? '—', wh, row.authorizationState ?? '—', button('详情', () => openInspector(row), { tone: 'ghost' })] }
    })
    box.body.append(tableNode(['店铺', '站点 / 国家', '店铺 ID', '市场 ID', '卖家 ID', '仓库', '授权状态', '操作'], rows, { label: '店铺列表' }))
    box.body.append(pager({ page: data.page, pageSize: data.pageSize, count: data.count, rows: data.rows.length, sizes: PAGE_SIZES, disabled: loading, onPage: page => { applied.page = page; draft.page = page; persist(); void loadShops() }, onSize: size => { applied.pageSize = size; applied.page = 1; draft.pageSize = size; draft.page = 1; persist(); void loadShops() } }))
    return box.root
  }

  function render() {
    if (host === null) return
    const box = el('div', 'md-page')
    const head = el('header', 'md-pagehead')
    head.append(el('h1', 'md-pagehead__title', '店铺资料'), el('span', 'md-hint', '只读浏览 · 授权状态仅为展示，不在此处修改'))
    box.append(head, filters())
    if (optionsError) {
      const view = failure(optionsError)
      box.append(notice(`${view.title}：筛选项不可用，仍可按文本查询。`, 'warn'))
    }
    box.append(scopeBar(), ledger())
    host.replaceChildren(box)
  }

  return {
    enter() {
      if (scope !== null) return
      scope = createScope()
      host = el('div', 'md-host')
      main.append(host)
      restore()
      render()
      void loadOptions()
      void loadShops()
    },
    stop() {
      if (scope === null) return
      scope.stop()
      scope = null
      revision += 1
      if (inspector) { inspector.destroy(); inspector = null }
      host?.remove()
      host = null
      data = null
      error = null
      options = null
      optionsError = null
      loading = false
    },
  }
}