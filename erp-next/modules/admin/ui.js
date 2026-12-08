// Shared DOM helpers of the admin migration group. Only document.createElement is used, so the pages render into any
// host (the erp-next shell passes #main). No markup strings, no innerHTML, no demo data.
export const $ = (tag, cls = '', text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node }
export const chip = (label, tone = '') => $('span', `adm-chip${tone ? ' is-' + tone : ''}`, label)
export const note = (label, cls = 'hint') => $('p', cls, label)
export const waiting = (label = '正在读取…') => $('div', 'state', label)
export const empty = (label) => $('div', 'empty', label)
export const notice = (label, error = false) => $('div', `state ${error ? 'error' : 'warn'}`, label)

/** A card with a head and a body that callers fill; keeping both references avoids index-based lookups. */
export function panel(title, subtitle = '') {
  const node = $('section', 'card adm-panel'), head = $('div', 'card-head'), body = $('div', 'card-body')
  head.append($('h2', '', title))
  if (subtitle) head.append($('span', 'hint', subtitle))
  node.append(head, body)
  return { node, head, body }
}

export function button(label, action, cls = 'btn') {
  const node = $('button', cls, label)
  node.type = 'button'
  if (action) node.addEventListener('click', action)
  return node
}

export function field(label, control) {
  const wrap = $('label', 'field')
  wrap.append($('span', '', label), control)
  return wrap
}

export function select(options, value, onChange) {
  const node = $('select')
  for (const [key, label] of options) { const option = $('option', '', label); option.value = key; node.append(option) }
  node.value = value === null || value === undefined ? '' : String(value)
  if (onChange) node.addEventListener('change', onChange)
  return node
}

export function input(value = '', type = 'text') {
  const node = $('input')
  node.type = type
  node.value = value === null || value === undefined ? '' : String(value)
  return node
}

/** headers: string[]; cells: string | number | Node. A Node is appended, everything else becomes text. */
export function table(headers, rows, cls = 'metrics-table') {
  const wrap = $('div', 'scroll adm-scroll'), node = $('table', cls), head = $('tr')
  for (const label of headers) head.append($('th', '', label))
  const thead = $('thead'); thead.append(head)
  const tbody = $('tbody')
  for (const row of rows) {
    const tr = $('tr')
    for (const cell of row) {
      const td = $('td', typeof cell === 'number' ? 'num' : '')
      if (cell !== null && typeof cell === 'object') td.append(cell)
      else td.textContent = cell === null || cell === undefined ? '未知' : String(cell)
      tr.append(td)
    }
    tbody.append(tr)
  }
  node.append(thead, tbody)
  wrap.append(node)
  return wrap
}

export const pageSizes = [25, 50, 100, 200]

/**
 * Prev/next pager. `count === null` means the source cannot count the full scope (the data preview has no total): the
 * next page is then offered only for a FULL page, and no total is invented.
 */
export function pager({ page, pageSize, count, rowsOnPage, onPage, onSize }) {
  const box = $('div', 'pager adm-pager')
  const prev = button('上一页', () => onPage(page - 1))
  const next = button('下一页', () => onPage(page + 1))
  prev.disabled = page <= 1
  const last = count === null ? rowsOnPage < pageSize : page * pageSize >= count
  next.disabled = last
  const size = select(pageSizes.map((value) => [String(value), String(value)]), String(pageSize), () => onSize(Number(size.value)))
  const sizeField = $('label', 'field')
  sizeField.append($('span', '', '每页'), size)
  box.append(prev, next, $('span', 'hint', count === null ? `第 ${page} 页 · 总数未知（不推断）` : `第 ${page} 页 · 共 ${count} 条`), sizeField)
  return box
}
/** Explicit confirmation; destructive writes and paid calls never happen from a bare link click. */
export const confirmAction = (title, detail) => window.confirm(detail ? `${title}\n\n${detail}` : title)

export const text = (value) => value === null || value === undefined || value === '' ? '未知' : String(value)
export const time = (value) => value || '未知'
export const count = (value) => value === null || value === undefined ? '未知' : new Intl.NumberFormat('en-US').format(Number(value))
export const ratio = (value) => value === null || value === undefined ? '未知' : `${Number(value) * 100}%`
export const mono = (value) => $('span', 'adm-mono', text(value))

export const stateTones = { active: 'ok', invalid: 'bad', disabled: 'muted', succeeded: 'ok', partial: 'warn', failed: 'bad', pending: 'info', queued: 'info', running: 'info', completed: 'ok', stopped: 'muted', processing: 'info' }
export const collectionState = { pending: '等待中', queued: '已排队', running: '运行中', succeeded: '成功', partial: '部分成功', failed: '失败' }
export const blockCode = { backfillActive: '历史回填进行中', sourceIncomplete: '数据源不完整', timezoneUnverified: '时区未核实', schedulerUnreachable: '调度器不可达', notConfigured: '未配置', activeRun: '已有运行', other: '其他原因' }
export const opsRunState = { pending: '等待中', processing: '处理中', completed: '已完成', failed: '失败', stopped: '已停止' }
export const unitLabel = { credits: '积分 credits', request: '请求 request', callConsumption: '调用消耗 callConsumption' }
export const moduleLabel = { marketTraffic: '市场流量', top100: 'Top100', keywordMonitoring: '关键词监控', competitorMonitoring: '竞品监控', ownedAsin: '自有 ASIN' }
