// Promotion calendar (促销日历): one read-only GET /api/operations/promotion-calendar.
// Contract: frontend/src/api/promotionCalendar.ts, frontend/src/views/operations/promotionCalendar/calendar.ts.
// Calendar and list are two presentations of the same response; a month range and a rolling range are one request.
import { el, button, chip, note, root, card, seg, count, text, table, pager, field, saveUrl, params, provenance, scopes, detailDrawer, dayRange, currentMonth, shiftMonth } from './shared.js'

const HASH = 'promotions'
const KINDS = [['all', '全部'], ['deal', 'Deal'], ['coupon', 'Coupon'], ['prime', 'Prime'], ['promotion', '促销']]
const KIND_LABEL = { deal: 'Deal', coupon: 'Coupon', prime: 'Prime', promotion: '促销' }
const STATUSES = [['active', '进行中'], ['waiting', '待开始'], ['attention', '需关注'], ['draft', '草稿'], ['unknown', '未知']]
const STATUS_TONE = { active: 'ok', waiting: 'muted', attention: 'warn', draft: 'muted', unknown: 'bad' }
const DEFAULT_STATUSES = ['active', 'waiting', 'attention']
const PAGE_SIZES = [25, 50, 100]
const STATUS_LABEL = {
  RUNNING: '进行中', ACTIVE: '进行中', APPROVED: '待开始', ACTIVE_WITH_SUPPRESSIONS: '进行中（含抑制）',
  SUPPRESSED: '已抑制', DRAFT: '草稿', ENDED: '已结束', EXPIRED: '已过期', CANCELLED: '已取消', CANCELED: '已取消',
}
const DATE_ISSUE = {
  schemaUnconfirmed: '来源日期字段尚未确认，不在日历上定位',
  missingDate: '来源未提供开始或结束日期',
  invalidRange: '来源起止日期无效（结束早于开始或格式不符）',
}

export const statusLabel = status => STATUS_LABEL[String(status || '').trim().toUpperCase()] || '未知状态'

export function defaults() {
  return { month: '', kind: 'all', statuses: [...DEFAULT_STATUSES], sourceAccount: '', marketId: '', asin: '', page: 1, pageSize: 25 }
}

export function promotionsPath(q) {
  return `/api/operations/promotion-calendar?${new URLSearchParams({
    month: q.month, kind: q.kind, statuses: q.statuses.join(','), sourceAccount: q.sourceAccount,
    marketId: q.marketId, asin: q.asin, page: String(q.page), pageSize: String(q.pageSize),
  }).toString()}`
}

export function checkPromotions(raw, requested) {
  const echo = raw?.queryEcho
  if (!echo) throw new Error('响应缺少 queryEcho，无法确认促销范围')
  if ((echo.month || '') !== requested.month) throw new Error('响应回显的月份与请求不一致，未渲染')
  if (echo.kind !== requested.kind) throw new Error('响应回显的类型与请求不一致，未渲染')
  if ((echo.sourceAccount || '') !== requested.sourceAccount || (echo.marketId || '') !== requested.marketId) throw new Error('响应回显的店铺与请求不一致，未渲染')
  if ((echo.asin || '') !== requested.asin) throw new Error('响应回显的 ASIN 与请求不一致，未渲染')
  if (Number(echo.page) !== requested.page || Number(echo.pageSize) !== requested.pageSize) throw new Error('响应回显的分页与请求不一致，未渲染')
  if ((echo.statuses || '') !== requested.statuses.join(',')) throw new Error('响应回显的状态筛选与请求不一致，未渲染')
  if (!Array.isArray(raw.rows)) throw new Error('响应缺少 rows，未渲染')
}

/** One bar per activity (a coupon may carry several MSKUs); every source row stays in the list. */
export function calendarEvents(group) {
  const seen = new Map()
  for (const event of group.events || []) if (!seen.has(event.activityKey)) seen.set(event.activityKey, event)
  return [...seen.values()]
}

export function eventSpan(event, days) {
  if (event.dateIssue !== null || !event.startDay || !event.endDay || !days.length) return null
  const indices = []
  days.forEach((day, index) => { if (day >= event.startDay && day <= event.endDay) indices.push(index) })
  if (!indices.length) return null
  return { start: indices[0] + 1, span: indices.length }
}

const discountText = event => {
  if (event.discount === null || event.discount === undefined) return '未提供'
  if (event.discountType === 'percent') return `${event.discount}%`
  return `${event.discount} ${event.discountCurrency || '币种未知'} (${event.discountType || '类型未知'})`
}

export function createPromotions(main, read) {
  let active = false
  let mode = 'calendar'
  let applied = defaults()
  let draft = structuredClone(applied)
  let data = null
  let error = ''
  let validation = ''
  let request = null
  let revision = 0
  let shops = []
  let drawer = null
  let eventKey = ''

  function stop() {
    active = false
    request?.abort()
    revision++
    closeEvent(false)
  }

  function closeEvent(save = true) {
    if (drawer) { drawer.onClose = null; drawer.close(); drawer = null }
    if (eventKey) { eventKey = ''; if (save && active) writeUrl() }
  }

  function writeUrl(push = false) {
    saveUrl(HASH, {
      'pr.mode': mode === 'calendar' ? '' : 'list',
      'pr.month': applied.month,
      'pr.tab': applied.kind === 'all' ? '' : applied.kind,
      'pr.status': applied.statuses.join(','),
      'pr.sa': applied.sourceAccount,
      'pr.mk': applied.marketId,
      'pr.asin': applied.asin,
      'pr.page': applied.page > 1 ? String(applied.page) : '',
      'pr.size': applied.pageSize !== 25 ? String(applied.pageSize) : '',
      'pr.event': eventKey,
    }, { push })
  }

  function restore() {
    const search = params()
    const statuses = (search.get('pr.status') || '').split(',').map(value => value.trim()).filter(value => STATUSES.some(([key]) => key === value))
    mode = search.get('pr.mode') === 'list' ? 'list' : 'calendar'
    applied = {
      month: /^\d{4}-(0[1-9]|1[0-2])$/.test(search.get('pr.month') || '') ? search.get('pr.month') : '',
      kind: KINDS.some(([value]) => value === search.get('pr.tab')) ? search.get('pr.tab') : 'all',
      statuses: statuses.length ? statuses : [...DEFAULT_STATUSES],
      sourceAccount: search.get('pr.sa') || '',
      marketId: search.get('pr.mk') || '',
      asin: search.get('pr.asin') || '',
      page: Math.max(1, Number(search.get('pr.page')) || 1),
      pageSize: PAGE_SIZES.includes(Number(search.get('pr.size'))) ? Number(search.get('pr.size')) : 25,
    }
    eventKey = search.get('pr.event') || ''
    draft = structuredClone(applied)
  }

  async function load() {
    if (!active) return
    const id = ++revision
    request?.abort()
    request = new AbortController()
    data = null
    error = ''
    writeUrl()
    render()
    const requested = { ...applied, statuses: [...applied.statuses] }
    try {
      const raw = await read(promotionsPath(requested), null, request.signal)
      if (id !== revision || !active) return
      checkPromotions(raw, requested)
      data = raw
      shops = raw.shops || []
      render()
      if (eventKey) openByKey(eventKey)
    } catch (issue) {
      if (id !== revision || issue.name === 'AbortError') return
      error = issue.message
      render()
    }
  }

  function shopOptionLabel(shop) {
    return `${shop.name} · ${shop.country || '国家未知'}`
  }

  function filterForm() {
    const form = el('form', 'inv-filters')
    const message = el('span', 'inv-hint', validation)
    const kindTabs = seg(KINDS, draft.kind, value => {
      draft.kind = value
      mode = value === 'all' ? 'calendar' : 'list'
      message.textContent = '筛选尚未应用'
      render()
    }, '促销类型')
    const shop = el('select')
    const any = el('option', '', '全部店铺')
    any.value = ''
    shop.append(any)
    for (const entry of shops) {
      const option = el('option', '', shopOptionLabel(entry))
      option.value = JSON.stringify([entry.sourceAccount, entry.marketId])
      shop.append(option)
    }
    if (draft.sourceAccount || draft.marketId) {
      const key = JSON.stringify([draft.sourceAccount, draft.marketId])
      if (![...shop.options].some(option => option.value === key)) {
        const option = el('option', '', `${draft.marketId || '未知店铺'}（当前选项未返回）`)
        option.value = key
        shop.append(option)
      }
      shop.value = key
    }
    shop.addEventListener('change', () => {
      if (!shop.value) { draft.sourceAccount = ''; draft.marketId = '' }
      else {
        const [sourceAccount, marketId] = JSON.parse(shop.value)
        draft.sourceAccount = sourceAccount
        draft.marketId = marketId
      }
      message.textContent = '筛选尚未应用'
    })
    const asin = el('input')
    asin.value = draft.asin
    asin.placeholder = 'ASIN 精确匹配'
    asin.addEventListener('input', () => { draft.asin = asin.value; message.textContent = '筛选尚未应用' })
    const statuses = el('select')
    statuses.multiple = true
    statuses.size = 4
    for (const [value, label] of STATUSES) {
      const option = el('option', '', label)
      option.value = value
      statuses.append(option)
    }
    for (const option of [...statuses.options]) option.selected = draft.statuses.includes(option.value)
    statuses.addEventListener('change', () => {
      draft.statuses = [...statuses.selectedOptions].map(option => option.value)
      message.textContent = '筛选尚未应用'
    })
    const range = el('select')
    for (const [value, label] of [['rolling', '滚动范围'], ['month', '按月份']]) {
      const option = el('option', '', label)
      option.value = value
      range.append(option)
    }
    range.value = draft.month ? 'month' : 'rolling'
    const month = el('input')
    month.type = 'month'
    month.value = draft.month || currentMonth()
    month.disabled = range.value !== 'month'
    range.addEventListener('change', () => {
      month.disabled = range.value !== 'month'
      draft.month = range.value === 'month' ? month.value : ''
      message.textContent = '筛选尚未应用'
    })
    month.addEventListener('change', () => { draft.month = month.value; message.textContent = '筛选尚未应用' })
    const apply = el('button', 'btn primary', '应用查询')
    apply.type = 'submit'
    const view = seg([['calendar', '日历'], ['list', '列表']], mode, value => { mode = value; writeUrl(); render() }, '展示方式')
    form.append(kindTabs, field('店铺', shop, '店铺来源为已发布数据'), field('ASIN', asin), field('状态（多选，至少一个）', statuses),
      field('范围', range), field('月份', month), field('展示', view), apply, button('重新读取', load), message)
    form.addEventListener('submit', event => {
      event.preventDefault()
      if (draft.month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(draft.month)) { validation = '月份格式应为 YYYY-MM'; message.textContent = validation; return }
      if (!draft.statuses.length) { validation = '至少选择一个状态'; message.textContent = validation; return }
      validation = ''
      applied = { ...structuredClone(draft), page: 1 }
      closeEvent(false)
      load()
    })
    form.addEventListener('keydown', event => {
      if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); form.requestSubmit() }
    })
    return form
  }

  function move(days) {
    const month = shiftMonth(applied.month || currentMonth(), days)
    applied = { ...applied, month, page: 1 }
    draft = { ...draft, month }
    load()
  }

  function openEvent(event) {
    closeEvent(false)
    eventKey = event.key
    writeUrl()
    drawer = detailDrawer(event.name || event.sourceId)
    drawer.onClose = () => { drawer = null; if (eventKey) { eventKey = ''; if (active) writeUrl() } }
    const body = drawer.body
    const rows = [
      ['活动名称', event.name], ['类型', KIND_LABEL[event.kind] || event.kind], ['Deal 类型', event.dealType],
      ['活动 ID', event.activityId], ['来源 ID', event.sourceId], ['来源账号', event.sourceAccount],
      ['店铺', `${text(event.shopName)} (${text(event.marketId)})`], ['国家', event.country],
      ['ASIN / MSKU', `${text(event.asin)} / ${text(event.msku)}`], ['商品标题', event.productTitle],
      ['来源状态', event.status], ['状态分组', event.statusGroup],
      ['开始', event.startsAt], ['结束', event.endsAt], ['开始日', event.startDay], ['结束日', event.endDay],
      ['折扣', discountText(event)], ['来源更新时间', event.sourceUpdatedAt], ['观测时间', event.observedAt],
      ['映射已确认', event.mappingConfirmed ? '是' : '否'],
    ]
    body.append(table(['字段', '值'], rows.map(([label, value]) => [label, text(value)])))
    if (event.dateIssue) body.append(note(`日期问题：${DATE_ISSUE[event.dateIssue] || event.dateIssue}`))
    if (event.imageUrl) {
      const image = el('img')
      image.setAttribute('src', event.imageUrl)
      image.setAttribute('alt', '')
      image.setAttribute('referrerpolicy', 'no-referrer')
      image.className = 'inv-photo'
      body.append(image)
    }
    body.append(el('p', 'inv-hint', '来源字段原样展示：状态、折扣与时间不做推断或换算。'))
  }

  function openByKey(key) {
    const events = (data?.rows || []).flatMap(row => row.events || [])
    const event = events.find(entry => entry.key === key)
    if (event) openEvent(event)
    else main.append(note('地址中的活动不在当前页；本模块不跨页替换读取。'))
  }

  function calendar() {
    const days = dayRange(data.startDay, data.endDay)
    const box = card('日历', `${days.length} 天 · 每个活动一条`)
    if (!days.length) {
      box.body.append(note('响应没有有效的日历区间；不生成虚构日期。'))
      return box.box
    }
    const undated = []
    for (const group of data.rows) {
      const events = calendarEvents(group)
      const located = []
      for (const event of events) {
        const span = eventSpan(event, days)
        if (!span) undated.push(event)
        else located.push({ event, span })
      }
      const row = el('div', 'promo-row')
      const label = el('div', 'promo-label')
      if (group.imageUrl) {
        const image = el('img')
        image.setAttribute('src', group.imageUrl)
        image.setAttribute('alt', '')
        image.setAttribute('loading', 'lazy')
        image.setAttribute('referrerpolicy', 'no-referrer')
        image.className = 'inv-thumb-img'
        label.append(image)
      }
      const textBox = el('div', 'inv-product')
      textBox.append(el('span', '', group.shopName || group.marketId || '店铺未知'), el('small', 'inv-hint', `ASIN ${text(group.asin)} · ${group.country || '国家未知'} · ${events.length} 个活动`))
      label.append(textBox)
      const track = el('div', 'promo-track')
      track.setAttribute('style', `grid-template-columns:repeat(${days.length},minmax(12px,1fr))`)
      for (const [index, day] of days.entries()) {
        const cellDay = el('span', 'promo-day')
        cellDay.setAttribute('style', `grid-column:${index + 1};grid-row:1`)
        if (day === data.businessDate) cellDay.className = 'promo-day is-today'
        cellDay.setAttribute('title', day)
        track.append(cellDay)
      }
      located.forEach((entry, rowIndex) => {
        const bar = el('button', `promo-bar${entry.event.statusGroup === 'closed' ? ' is-closed' : ''}`, `${KIND_LABEL[entry.event.kind] || entry.event.kind}${entry.event.statusGroup ? ` · ${entry.event.statusGroup}` : ''}`)
        bar.type = 'button'
        bar.setAttribute('style', `grid-column:${entry.span.start} / span ${entry.span.span};grid-row:${rowIndex + 2}`)
        bar.setAttribute('aria-label', `${entry.event.name || entry.event.sourceId} ${entry.event.startDay} — ${entry.event.endDay}`)
        bar.addEventListener('click', () => openEvent(entry.event))
        track.append(bar)
      })
      row.append(label, track)
      box.body.append(row)
    }
    if (undated.length) {
      const list = el('details', 'inv-source-details')
      list.append(el('summary', '', `未定位到日历的 ${undated.length} 个活动`))
      list.append(table(['活动', '原因', '开始', '结束'], undated.map(event => [
        (() => { const node = button(event.name || event.sourceId, () => openEvent(event), 'inv-link'); return node })(),
        DATE_ISSUE[event.dateIssue] || '不在当前日历区间', text(event.startsAt), text(event.endsAt),
      ])))
      box.body.append(list)
    }
    box.body.append(el('p', 'inv-hint', `日期依据：响应区间 ${data.startDay} — ${data.endDay}，业务日期 ${data.businessDate}。同一活动的多个 MSKU 合并为一条，列表仍保留全部来源行。`))
    return box.box
  }

  function list() {
    const events = (data?.rows || []).flatMap(row => (row.events || []).map(event => ({ event, group: row })))
    const box = card('活动列表', `${events.length} 行 · 共 ${count(data.totalGroups)} 组`)
    box.body.append(table([
      '店铺', 'ASIN / MSKU', '类型', '活动名称', '状态', '开始', '结束', '折扣',
    ], events.map(({ event, group }) => {
      const product = el('div', 'inv-product')
      product.append(el('span', '', text(event.asin)), el('small', 'inv-hint', `${text(event.msku)} · ${group.country || '国家未知'}`))
      const name = el('div', 'inv-product')
      name.append(button(event.name || event.sourceId, () => openEvent(event), 'inv-link'))
      if (event.dateIssue) name.append(note(`日期问题：${DATE_ISSUE[event.dateIssue] || event.dateIssue}`))
      const status = el('div', 'inv-product')
      status.append(chip(event.statusGroup || 'unknown', STATUS_TONE[event.statusGroup] || 'muted'))
      status.append(el('small', 'inv-hint', statusLabel(event.status)))
      return [event.shopName || event.marketId || '未知', product, KIND_LABEL[event.kind] || event.kind, name, status, text(event.startsAt), text(event.endsAt), discountText(event)]
    }), { empty: '当前范围没有促销活动；不代表没有活动发布' }))
    box.body.append(pager({ page: data.queryEcho.page, pageSize: data.queryEcho.pageSize, count: data.totalGroups, rows: data.rows.length }, change => {
      applied = { ...applied, page: change.page, pageSize: change.pageSize }
      draft = { ...draft, page: change.page, pageSize: change.pageSize }
      load()
    }, { sizes: PAGE_SIZES }))
    box.body.append(el('p', 'inv-hint', '分页按“店铺+商品”组计数，与来源一致；每行是一个来源活动。'))
    return box.box
  }

  function render() {
    if (!active) return
    const box = root()
    box.append(filterForm())
    if (error) {
      box.append(note(error, 'error'), button('重试', load))
      main.replaceChildren(box)
      return
    }
    if (!data) {
      box.append(el('div', 'inv-state', '正在读取促销日历…'))
      main.replaceChildren(box)
      return
    }
    const toolbar = el('div', 'promo-toolbar')
    if (data.queryEcho.month) {
      toolbar.append(button('‹ 上一月', () => move(-1)), button('下一月 ›', () => move(1)))
      toolbar.append(button('回到滚动范围', () => {
        applied = { ...applied, month: '', page: 1 }
        draft = { ...draft, month: '' }
        load()
      }))
    }
    toolbar.append(el('strong', '', `${data.startDay} — ${data.endDay}`))
    toolbar.append(el('span', 'inv-hint', `活动 ${count(data.activityCount)} 个 · 商品组 ${count(data.totalGroups)} 个`))
    box.append(toolbar)
    box.append(el('p', 'inv-hint', '日期口径：来源活动日期字段（观测值）。未定位的活动单独列出，不猜测日期。'))
    if (data.undatedActivityCount) box.append(note(`有 ${count(data.undatedActivityCount)} 个活动没有可用日期，未落在日历上。`))
    const kinds = data.sources || []
    if (kinds.length) {
      box.append(scopes(kinds.map(entry => chip(`${KIND_LABEL[entry.kind] || entry.kind} ${count(entry.activityCount)}`, entry.mappingConfirmed ? 'muted' : 'warn'))))
      const unconfirmed = kinds.filter(entry => !entry.mappingConfirmed)
      if (unconfirmed.length) box.append(note(`${unconfirmed.map(entry => KIND_LABEL[entry.kind] || entry.kind).join(' / ')}：来源结构尚未确认，字段映射按观测处理。`))
    }
    box.append(provenance({ queryEcho: data.queryEcho, sources: data.sources, startDay: data.startDay, endDay: data.endDay, businessDate: data.businessDate },
      [`来源发布时间：${(data.sources || []).map(entry => `${KIND_LABEL[entry.kind] || entry.kind}=${entry.publishedAt || '未发布'}`).join(' · ') || '未提供'}`],
      '来源与已应用条件'))
    if (!data.rows.length) box.append(note('该范围没有促销活动；这是空结果，不是零活动。'))
    else box.append(mode === 'list' ? list() : calendar())
    main.replaceChildren(box)
  }

  return {
    enter() {
      active = true
      restore()
      render()
      load()
    },
    stop,
  }
}
