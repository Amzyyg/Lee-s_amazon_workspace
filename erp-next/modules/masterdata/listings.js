// 商品资料 (nav id `listings`): read-only listing ledger with the server-published option sets, an exact listing
// inspector and the parent/child listing group. Endpoints: GET /api/listings/options, GET /api/listings,
// GET /api/listings/{listingId}, GET /api/listings/{listingId}/group (displayCurrency query).
import { el, card, chip, notice, button, textInput, selectBox, field, tableNode, pager, dialog, createScope, scoped, urlState, empty, ensureStyles } from './core.js'
import { formatNumber, formatMoment } from './format.js'

const BASE = '/api/listings'
const CURRENCIES = ['original', 'CNY', 'EUR', 'GBP', 'USD']
const PAGE_SIZES = [25, 50, 100, 200]

const failure = error => {
  if (error?.kind === 'aborted') return null
  if (error?.kind === 'unavailable') return { title: '商品接口暂不可用', detail: error.detail ?? '服务或数据表未就绪，请稍后重试。' }
  if (error?.kind === 'timeout') return { title: '读取超时', detail: '未确认数据是否返回，请手动重试。' }
  return { title: `读取失败${error?.status ? `（HTTP ${error.status}）` : ''}`, detail: error?.detail ?? error?.message ?? '' }
}

const optionSet = raw => {
  const state = raw?.state ?? 'unavailable'
  const options = Array.isArray(raw?.options) ? raw.options : []
  return { state, options, reason: raw?.unavailableReason ?? null, disabled: state !== 'available' || options.length === 0 }
}

const valueOf = item => String(item.value ?? item.id ?? '')

export function createListingsPage(main, client) {
  ensureStyles(import.meta.url)
  const url = urlState('lst.')
  let host = null, scope = null, inspector = null, inspectorToken = 0
  let options = null, optionsError = null
  let data = null, error = null, loading = false
  let applied = { displayCurrency: 'CNY', text: '', asin: '', sku: '', owner: '', status: '', siteId: '', page: 1, pageSize: 50 }
  let draft = { ...applied }
  let queryRevision = 0

  const restore = () => {
    const saved = url.read()
    applied = {
      displayCurrency: CURRENCIES.includes(saved.cur) ? saved.cur : 'CNY',
      text: saved.q ?? '', asin: saved.asin ?? '', sku: saved.sku ?? '', owner: saved.owner ?? '', status: saved.status ?? '',
      siteId: saved.site ?? '',
      page: Math.max(1, Number(saved.page ?? 1) || 1),
      pageSize: PAGE_SIZES.includes(Number(saved.size)) ? Number(saved.size) : 50,
    }
    draft = { ...applied }
  }
  const persist = () => url.write({ q: applied.text, asin: applied.asin, sku: applied.sku, owner: applied.owner, status: applied.status, site: applied.siteId, cur: applied.displayCurrency === 'CNY' ? '' : applied.displayCurrency, page: applied.page === 1 ? '' : applied.page, size: applied.pageSize === 50 ? '' : applied.pageSize })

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

  async function loadList() {
    const revision = ++queryRevision
    loading = true
    error = null
    render()
    const params = {
      displayCurrency: applied.displayCurrency, text: applied.text, asin: applied.asin, sku: applied.sku,
      owner: applied.owner, status: applied.status, siteId: applied.siteId, page: applied.page, pageSize: applied.pageSize,
    }
    try {
      const result = await scoped(scope, signal => client.readJson(BASE, params, signal))
      if (result.skipped || revision !== queryRevision) return
      const payload = result.value
      const echo = payload?.queryEcho ?? {}
      data = {
        rows: Array.isArray(payload?.rows) ? payload.rows : [],
        count: typeof payload?.count === 'number' ? payload.count : null,
        page: payload?.page ?? applied.page,
        pageSize: payload?.pageSize ?? applied.pageSize,
        queryEcho: echo,
        source: payload?.source ?? null,
        asOf: payload?.asOf ?? null,
        warnings: Array.isArray(payload?.warnings) ? payload.warnings : [],
        conversion: payload?.conversion ?? null,
      }
      error = null
    } catch (caught) {
      if (revision !== queryRevision) return
      data = null
      error = caught
    } finally {
      if (revision === queryRevision) { loading = false; render() }
    }
  }

  const refresh = () => { if (applied.page > 1) { applied.page = 1; draft.page = 1 } persist(); void loadList() }

  function singleOptions(set, blankLabel) {
    return [{ value: '', label: blankLabel }, ...set.options.map(item => ({ value: valueOf(item), label: item.label ?? valueOf(item) }))]
  }

  function filters() {
    const bar = el('form', 'md-toolbar md-toolbar--wrap')
    bar.addEventListener('submit', event => { event.preventDefault(); applied = { ...draft, page: 1 }; refresh() })
    const owners = optionSet(options?.owners), statuses = optionSet(options?.statuses), sites = optionSet(options?.sites)
    bar.append(
      field('文本', textInput({ value: draft.text, placeholder: '标题 / ASIN / SKU / MSKU', label: '文本', onInput: e => { draft.text = e.target.value } }), 'md-field--lg'),
      field('ASIN', textInput({ value: draft.asin, label: 'ASIN', onInput: e => { draft.asin = e.target.value } })),
      field('SKU', textInput({ value: draft.sku, label: 'SKU', onInput: e => { draft.sku = e.target.value } })),
      field('负责人', selectBox({ options: singleOptions(owners, '全部'), value: draft.owner, disabled: owners.disabled, label: '负责人', onChange: v => { draft.owner = v } })),
      field('销售状态', selectBox({ options: singleOptions(statuses, '全部'), value: draft.status, disabled: statuses.disabled, label: '销售状态', onChange: v => { draft.status = v } })),
      field('站点', selectBox({ options: singleOptions(sites, '全部'), value: draft.siteId, disabled: sites.disabled, label: '站点', onChange: v => { draft.siteId = v } })),
      field('展示币种', selectBox({ options: CURRENCIES.map(c => ({ value: c, label: c === 'original' ? '原始币种' : c })), value: draft.displayCurrency, label: '展示币种', onChange: v => { draft.displayCurrency = v } })),
      button('应用', null, { tone: 'primary' }),
    )
    for (const [set, label] of [[owners, '负责人'], [statuses, '销售状态'], [sites, '站点']]) {
      if (set.reason) bar.append(notice(`${label}选项不可用：${set.reason}`, 'warn'))
    }
    return bar
  }

  function scopeBar() {
    const box = el('div', 'md-scopebar')
    const echo = data?.queryEcho ?? applied
    const chips = []
    if (echo.text) chips.push(['文本', echo.text])
    if (echo.asin) chips.push(['ASIN', echo.asin])
    if (echo.sku) chips.push(['SKU', echo.sku])
    if (echo.owner) chips.push(['负责人', echo.owner])
    if (echo.status) chips.push(['状态', echo.status])
    if (echo.siteId) chips.push(['站点', echo.siteId])
    if (chips.length === 0) chips.push(['范围', '全部'])
    for (const [label, value] of chips) box.append(chip(`${label} ${value}`))
    const conversion = data?.conversion
    if (conversion) {
      const appliedCurrency = conversion.applied ?? conversion.requested ?? applied.displayCurrency
      box.append(chip(`展示币种 ${conversion.requested ?? applied.displayCurrency} → ${conversion.requested === 'original' ? '原始币种' : appliedCurrency}`, ''))
      if (conversion.rateAsOf) box.append(el('span', 'md-hint', `汇率 ${conversion.rateSource ?? '来源未注明'} · ${formatMoment(conversion.rateAsOf)}`))
      if (conversion.unavailableReason) box.append(notice(`币种换算未应用：${conversion.unavailableReason}`, 'warn'))
    }
    if (data?.source) box.append(el('span', 'md-hint', `${data.source}${data.asOf ? ` · 发布 ${formatMoment(data.asOf)}` : ''}${typeof data.count === 'number' ? ` · 全量 ${data.count} 条` : ''}`))
    for (const warning of data?.warnings ?? []) box.append(notice(warning, 'warn'))
    return box
  }

  function rowCells(row) {
    const title = el('div', 'md-stack')
    title.append(el('strong', '', row.title ?? '标题未知'), el('span', 'md-hint', row.brand ?? '品牌未提供'))
    const ids = el('div', 'md-stack')
    ids.append(el('span', '', `ASIN ${row.asin ?? '—'}`), el('span', 'md-hint', `父 ${row.parentAsin ?? '—'} · SKU ${row.sku ?? '—'}`))
    const stock = el('div', 'md-stack md-num')
    stock.append(el('span', '', row.stock === null || row.stock === undefined ? '—' : String(row.stock)), el('span', 'md-hint', row.stockSnapshotDate ? `快照 ${row.stockSnapshotDate}` : '快照日期未知'))
    const price = el('span', 'md-num', row.price === null || row.price === undefined ? '—' : `${formatNumber(row.price)} ${row.currency ?? '币种未知'}`)
    const avg = el('span', 'md-num', [row.avgUnits7, row.avgUnits15, row.avgUnits30].map(v => (v === null || v === undefined ? '—' : formatNumber(v))).join(' / '))
    const rating = el('span', 'md-num', `${row.rating === null || row.rating === undefined ? '—' : formatNumber(row.rating)} / ${row.reviewCount ?? '—'}`)
    const inspect = button('详情', () => openInspector(row), { tone: 'ghost' })
    return [title, ids, row.siteId ?? '—', row.status ?? '—', row.fulfillment ?? '—', price, stock, avg, rating, inspect]
  }

  function ledger() {
    const box = card('商品资料', data?.count === null || data?.count === undefined ? '' : `全量 ${data.count} 条`)
    if (error) {
      const view = failure(error)
      box.body.append(notice(view.title, 'error'), view.detail ? el('p', 'md-hint', view.detail) : el('span'), button('重试', () => void loadList()))
      return box.root
    }
    if (loading && data === null) { box.body.append(el('p', 'md-hint', '正在读取商品资料…')); return box.root }
    if (data === null) { box.body.append(empty('尚未读取', '点击“应用”读取当前范围。')); return box.root }
    if (data.rows.length === 0) { box.body.append(empty('没有匹配的商品', '请调整筛选条件。')); return box.root }
    const rows = data.rows.map(row => ({ cells: rowCells(row), cls: '' }))
    box.body.append(tableNode(['商品', '标识', '站点', '状态', '配送', '价格', '库存', '7/15/30 日均', '评分 / 评论', '操作'], rows, { label: '商品列表' }))
    box.body.append(pager({ page: data.page, pageSize: data.pageSize, count: data.count, rows: data.rows.length, sizes: PAGE_SIZES, disabled: loading, onPage: page => { applied.page = page; draft.page = page; persist(); void loadList() }, onSize: size => { applied.pageSize = size; applied.page = 1; draft.pageSize = size; draft.page = 1; persist(); void loadList() } }))
    return box.root
  }

  function detailPairs(item, currency) {
    const rows = [
      ['商品 ID', item.listingId], ['ASIN', item.asin ?? '—'], ['父 ASIN', item.parentAsin ?? '—'], ['SKU', item.sku ?? '—'], ['MSKU', item.msku ?? '—'],
      ['FNSKU', item.fnsku ?? '—'], ['品牌', item.brand ?? '—'], ['类目', item.category ?? '—'], ['负责人', item.owner ?? '—'], ['产品负责人', item.productOwner ?? '—'],
      ['销售状态', item.status ?? '—'], ['配送方式', item.fulfillment ?? '—'], ['站点', item.siteId ?? '—'], ['店铺', item.shopId ?? '—'],
      ['价格', item.price === null || item.price === undefined ? '—' : `${formatNumber(item.price)} ${item.currency ?? currency ?? '币种未知'}`],
      ['费用', item.fees === null || item.fees === undefined ? '—' : `${formatNumber(item.fees)} ${item.currency ?? '币种未知'}`],
      ['库存', item.stock === null || item.stock === undefined ? '—' : String(item.stock)], ['库存快照', item.stockSnapshotDate ?? '—'],
      ['尺寸', `${item.length ?? '—'} × ${item.width ?? '—'} × ${item.height ?? '—'} ${item.dimensionUnit ?? ''}`.trim()],
      ['重量', `${item.weight ?? '—'} ${item.weightUnit ?? ''}`.trim()],
      ['7/15/30 日均', [item.avgUnits7, item.avgUnits15, item.avgUnits30].map(v => (v === null || v === undefined ? '—' : formatNumber(v))).join(' / ')],
      ['评分 / 评论', `${item.rating === null || item.rating === undefined ? '—' : formatNumber(item.rating)} / ${item.reviewCount ?? '—'}`],
      ['分组', item.groupId ?? '—'],
    ]
    const list = el('dl', 'md-kv')
    for (const [label, value] of rows) {
      const wrap = el('div')
      wrap.append(el('dt', '', label), el('dd', '', value ?? '—'))
      list.append(wrap)
    }
    return list
  }

  function openInspector(row) {
    closeInspector()
    const box = dialog({ title: `商品详情 · ${row.asin ?? row.listingId}`, width: '980px', onClose: () => { inspector = null } })
    inspector = box
    const revision = ++inspectorToken
    box.body.append(el('p', 'md-hint', '正在读取精确商品与分组…'))
    box.footer.append(button('关闭', () => box.close()))
    box.show()
    void (async () => {
      try {
        const [item, group] = await Promise.all([
          scoped(scope, signal => client.readJson(`${BASE}/${encodeURIComponent(row.listingId)}`, { displayCurrency: applied.displayCurrency }, signal)),
          scoped(scope, signal => client.readJson(`${BASE}/${encodeURIComponent(row.listingId)}/group`, { displayCurrency: applied.displayCurrency }, signal)),
        ])
        if (item.skipped || group.skipped || revision !== inspectorToken || inspector !== box) return
        const detail = item.value?.item ?? null
        const groupPayload = group.value?.item ?? null
        if (detail === null) { box.body.replaceChildren(notice('服务器未返回该商品', 'warn')); return }
        const body = el('div', 'md-detail')
        body.append(detailPairs(detail, applied.displayCurrency))
        const conversion = item.value?.conversion
        if (conversion?.unavailableReason) body.append(notice(`币种换算未应用：${conversion.unavailableReason}`, 'warn'))
        if (groupPayload !== null) {
          const section = el('section', 'md-section')
          section.append(el('h3', 'md-section__title', `同组商品（${groupPayload.members?.length ?? 0}）· 关系来源 ${groupPayload.relationSource ?? '—'} · 快照 ${groupPayload.snapshotDate ?? '—'}`))
          const members = Array.isArray(groupPayload.members) ? groupPayload.members : []
          section.append(tableNode(['商品', 'ASIN / SKU', '价格', '库存', '状态'], members.map(member => ({ cells: [member.title ?? member.listingId, `${member.asin ?? '—'} / ${member.sku ?? '—'}`, member.price === null ? '—' : `${formatNumber(member.price)} ${member.currency ?? ''}`, member.stock === null ? '—' : String(member.stock), member.status ?? '—'] })), { label: '同组商品' }))
          body.append(section)
        }
        box.body.replaceChildren(body)
      } catch (caught) {
        if (revision !== inspectorToken || inspector !== box) return
        const view = failure(caught)
        if (view) box.body.replaceChildren(notice(view.title, 'error'), el('p', 'md-hint', view.detail ?? ''))
      }
    })()
  }

  function closeInspector() {
    inspectorToken += 1
    if (inspector) { inspector.destroy(); inspector = null }
  }

  function render() {
    if (host === null) return
    const box = el('div', 'md-page')
    const head = el('header', 'md-pagehead')
    head.append(el('h1', 'md-pagehead__title', '商品资料'), el('span', 'md-hint', '只读查询 · 价格按所选展示币种由服务端换算，未知不补零'))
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
      void loadList()
    },
    stop() {
      if (scope === null) return
      scope.stop()
      scope = null
      queryRevision += 1
      closeInspector()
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