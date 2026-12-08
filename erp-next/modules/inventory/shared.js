// Inventory group shared primitives: DOM building, business tables, honest formatting, paging,
// provenance and the URL key space. Nothing here fetches or caches business data.
export const SRC = 'inventory-group'

export function el(tag, cls = '', text) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text !== undefined) node.textContent = text
  return node
}

export function button(text, action, cls = 'btn') {
  const node = el('button', cls, text)
  node.type = 'button'
  if (action) node.addEventListener('click', action)
  return node
}

export function attr(node, values) {
  for (const [name, value] of Object.entries(values)) if (value !== undefined && value !== null) node.setAttribute(name, String(value))
  return node
}

export function chip(text, tone = '') {
  return el('span', `inv-chip ${tone}`.trim(), text)
}

/** `kind`: warn (default) or error. A notice is a state, never a row. */
export function note(text, kind = 'warn') {
  return el('div', `inv-note ${kind}`.trim(), text)
}

export function root() {
  return el('div', 'next-inventory')
}

export function card(title, subtitle = '') {
  const box = el('section', 'inv-card')
  const head = el('div', 'inv-card-head')
  head.append(el('h2', '', title))
  if (subtitle) head.append(el('span', 'inv-hint', subtitle))
  const body = el('div', 'inv-card-body')
  box.append(head, body)
  return { box, body, head }
}

export function seg(entries, current, onPick, label = '') {
  const group = el('div', 'inv-seg')
  if (label) group.setAttribute('aria-label', label)
  for (const [value, text] of entries) {
    const node = button(text, () => onPick(value))
    node.setAttribute('aria-pressed', String(value === current))
    group.append(node)
  }
  return group
}

export const num = (value, digits = 2) =>
  value === null || value === undefined || value === '' ? '未知' : new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(Number(value))

export const count = value => (value === null || value === undefined ? '未知' : new Intl.NumberFormat('en-US').format(Number(value)))

/** Percentage points as published by a source ("12.31" = 12.31%), never rescaled. */
export const points = value => (value === null || value === undefined || value === '' ? '未知' : `${num(value, 4)}%`)

/** A fraction (0.1231 = 12.31%). */
export const fraction = value => (value === null || value === undefined || value === '' ? '未知' : `${num(Number(value) * 100, 2)}%`)

export const text = value => (value === null || value === undefined ? '未知' : String(value))

/** Columns: string | { label, onSort, active, dir }. Cells: string | number | Node | null. */
export function table(columns, rows, opts = {}) {
  const wrap = el('div', `inv-scroll ${opts.cls || ''}`.trim())
  const node = el('table', 'inv-table')
  const head = el('thead')
  const headRow = el('tr')
  for (const column of columns) {
    const th = el('th')
    if (typeof column === 'string') th.textContent = column
    else {
      if (column.onSort) {
        const label = `${column.label}${column.active ? (column.dir === 'asc' ? ' ▲' : ' ▼') : ''}`
        const control = button(label, () => column.onSort(), 'inv-sort')
        control.setAttribute('aria-label', `${column.label} 排序`)
        th.append(control)
      } else th.textContent = column.label
      if (column.align) th.className = `inv-${column.align}`
    }
    headRow.append(th)
  }
  head.append(headRow)
  const body = el('tbody')
  if (!rows.length) {
    const row = el('tr')
    const cell = el('td', 'inv-empty', opts.empty || '没有记录')
    cell.setAttribute('colspan', String(columns.length))
    row.append(cell)
    body.append(row)
  }
  for (const [rowIndex, values] of rows.entries()) {
    const tr = el('tr')
    if (opts.onRow) tr.addEventListener('click', () => opts.onRow(rowIndex))
    for (const [index, value] of values.entries()) {
      const column = columns[index]
      const td = el('td')
      if (typeof column === 'object' && column && column.align) td.className = `inv-${column.align}`
      if (value instanceof Node || (value !== null && typeof value === 'object')) td.append(value)
      else td.textContent = value === null || value === undefined ? '未知' : String(value)
      tr.append(td)
    }
    body.append(tr)
  }
  node.append(head, body)
  wrap.append(node)
  return wrap
}

/** Server-side paging only; `count === null` means the source cannot count. */
export function pager(state, onChange, opts = {}) {
  const bar = el('div', 'inv-pager')
  const sizes = opts.sizes || [25, 50, 100]
  const prev = button('上一页', () => onChange({ ...state, page: state.page - 1 }))
  const next = button('下一页', () => onChange({ ...state, page: state.page + 1 }))
  prev.disabled = state.page <= 1
  next.disabled = state.count === null || state.count === undefined ? state.rows < state.pageSize : state.page * state.pageSize >= state.count
  const size = el('select')
  for (const value of sizes) {
    const option = el('option', '', `${value} 条/页`)
    option.value = value
    size.append(option)
  }
  size.value = String(state.pageSize)
  size.addEventListener('change', () => onChange({ ...state, page: 1, pageSize: Number(size.value) }))
  const total = state.count === null || state.count === undefined ? `全范围数量未知 · 本页 ${state.rows} 条` : `全范围 ${state.count} 条`
  bar.append(prev, el('span', 'inv-hint', `第 ${state.page} 页 · ${total}`), next, size)
  return bar
}

export function field(labelText, control, hint = '') {
  const label = el('label', 'inv-field')
  label.append(el('span', '', labelText), control)
  if (hint) label.append(el('small', 'inv-hint', hint))
  return label
}

/** Multi-select over a server option set; a still-selected id the server no longer returns stays visible. */
export function optionControl(set, ids, opts = {}) {
  const select = el('select')
  const multiple = opts.multiple !== false
  if (multiple) {
    select.multiple = true
    select.size = opts.size || 3
  }
  const available = set?.options || []
  for (const option of available) {
    const node = el('option', '', option.label)
    node.value = option.id
    select.append(node)
  }
  for (const id of ids) {
    if (![...select.options].some(option => option.value === id)) {
      const node = el('option', '', `${id}（当前选项未返回）`)
      node.value = id
      select.append(node)
    }
  }
  if (multiple) for (const option of [...select.options]) option.selected = ids.includes(option.value)
  else select.value = ids[0] ?? ''
  select.disabled = opts.disabled === true || set?.state === 'unavailable'
  return select
}

export function selected(select) {
  return [...select.selectedOptions].map(option => option.value)
}

export function setNote(set) {
  if (!set) return null
  if (set.state === 'unavailable') return note(`${set.unavailableReason || '选项不可用'}；相关筛选已禁用`)
  if (set.state === 'empty') return note('该范围没有可选项')
  return null
}

export function parseLines(value) {
  const seen = new Set()
  const out = []
  for (const raw of String(value || '').split(/[\r\n,;\t，；]+/)) {
    const item = raw.trim()
    if (!item || seen.has(item.toLowerCase())) continue
    seen.add(item.toLowerCase())
    out.push(item)
  }
  return out
}

export const isIsoDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)

export function addDays(date, days) {
  const time = Date.parse(`${date}T00:00:00Z`) + days * 86400000
  return new Date(time).toISOString().slice(0, 10)
}

export function todayIso() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  return parts
}

export function currentMonth() {
  return todayIso().slice(0, 7)
}

export function monthDays(month) {
  const [year, part] = month.split('-').map(Number)
  const length = new Date(Date.UTC(year, part, 0)).getUTCDate()
  return Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
}

export function shiftMonth(month, step) {
  const [year, part] = month.split('-').map(Number)
  return new Date(Date.UTC(year, part - 1 + step, 1)).toISOString().slice(0, 7)
}

export function dayRange(start, end) {
  if (!isIsoDate(start) || !isIsoDate(end) || start > end) return []
  const out = []
  for (let day = start; day <= end; day = addDays(day, 1)) {
    out.push(day)
    if (out.length > 400) break
  }
  return out
}

export function params() {
  return new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
}

export function readParam(name) {
  return params().get(name) || ''
}

/** Writes only the keys this page owns; every other module's key survives. */
export function saveUrl(hash, pairs, opts = {}) {
  if (typeof location === 'undefined' || typeof history === 'undefined') return
  const search = params()
  for (const [key, value] of Object.entries(pairs)) {
    if (value === undefined || value === null || value === '') search.delete(key)
    else search.set(key, String(value))
  }
  const query = search.toString()
  const url = `${location.pathname}${query ? `?${query}` : ''}#${hash}`
  history[opts.push ? 'pushState' : 'replaceState'](null, '', url)
}

export function provenance(meta, lines = [], title = '来源、覆盖与回显') {
  const box = el('details', 'inv-prov')
  box.append(el('summary', '', title))
  for (const line of lines) if (line) box.append(el('p', 'inv-hint', line))
  if (meta !== undefined) box.append(el('pre', 'inv-echo', JSON.stringify(meta, null, 2)))
  return box
}

export function scopes(chips) {
  const bar = el('div', 'inv-scopes')
  for (const entry of chips) if (entry) bar.append(typeof entry === 'string' ? chip(entry, 'muted') : entry)
  return bar
}

/** Horizontal magnitude list. A null value keeps its row and is never drawn as zero. */
export function bars(items, opts = {}) {
  const box = el('div', 'inv-bars')
  const known = items.map(item => (item.value === null || item.value === undefined || !Number.isFinite(Number(item.value)) ? null : Number(item.value)))
  const max = Math.max(1, ...known.filter(value => value !== null).map(value => Math.abs(value)))
  items.forEach((item, index) => {
    const row = el('div', 'inv-bar')
    row.append(el('span', 'inv-bar-label', item.label))
    const track = el('span', 'inv-bar-track')
    const value = known[index]
    if (value === null) row.append(track, el('strong', 'inv-bar-value', '未知'))
    else {
      const fill = el('span', 'inv-bar-fill')
      const width = Math.max(1, Math.round((Math.abs(value) / max) * 100))
      fill.setAttribute('style', `width:${width}%;background:${opts.color || '#2563eb'}`)
      track.append(fill)
      row.append(track, el('strong', 'inv-bar-value', item.display ?? num(value)))
    }
    if (item.note) row.append(el('small', 'inv-hint', item.note))
    box.append(row)
  })
  if (!items.length) box.append(el('div', 'inv-empty', '没有可绘制的数据'))
  return box
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value))
  return node
}

/** Donut of known values only; excluded (unknown) items stay in the legend with their own state. */
export function donut(items, opts = {}) {
  const colors = opts.colors || ['#2563eb', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#64748b', '#14b8a6']
  const box = el('div', 'inv-donut')
  const usable = items.map(item => (item.value === null || item.value === undefined || !Number.isFinite(Number(item.value)) || Number(item.value) <= 0 ? null : Number(item.value)))
  const total = usable.reduce((sum, value) => sum + (value || 0), 0)
  if (!total) {
    box.append(el('div', 'inv-empty', '没有可绘制的已知值；未知和缺失不当作 0'))
    return box
  }
  const chart = svg('svg', { viewBox: '0 0 168 168', class: 'inv-donut-svg', role: 'img', 'aria-label': opts.label || '构成' })
  const radius = 60
  const circumference = 2 * Math.PI * radius
  let offset = 0
  items.forEach((item, index) => {
    const value = usable[index]
    if (value === null) return
    const share = value / total
    const circle = svg('circle', {
      cx: 84, cy: 84, r: radius, fill: 'none', stroke: colors[index % colors.length], 'stroke-width': 22,
      'stroke-dasharray': `${(circumference * share).toFixed(2)} ${(circumference * (1 - share)).toFixed(2)}`,
      'stroke-dashoffset': (-offset).toFixed(2), transform: 'rotate(-90 84 84)',
    })
    const title = svg('title')
    title.textContent = `${item.label} · ${item.display ?? num(value)}`
    circle.append(title)
    chart.append(circle)
    offset += circumference * share
  })
  const center = svg('text', { x: 84, y: 84, 'text-anchor': 'middle', 'dominant-baseline': 'middle', class: 'inv-donut-total' })
  center.textContent = opts.totalDisplay ?? num(total)
  chart.append(center)
  box.append(chart)
  const legend = el('ul', 'inv-legend')
  items.forEach((item, index) => {
    const line = el('li')
    const known = usable[index] !== null
    const swatch = el('span', 'inv-swatch')
    if (known) swatch.setAttribute('style', `background:${colors[index % colors.length]}`)
    else swatch.setAttribute('style', 'background:#e2e8f0')
    line.append(swatch, el('span', '', item.label), el('strong', '', item.display ?? (known ? num(usable[index]) : '未知')))
    if (known) line.append(el('small', 'inv-hint', `${num((usable[index] / total) * 100, 1)}%`))
    else if (item.missing) line.append(el('small', 'inv-hint', item.missing))
    legend.append(line)
  })
  box.append(legend)
  return box
}

export function detailDrawer(title) {
  const dialog = el('dialog', 'inv-drawer')
  const head = el('div', 'inv-card-head')
  const body = el('div', 'inv-drawer-body')
  head.append(el('h2', '', title))
  dialog.append(head, body)
  let onClose = null
  const close = () => {
    if (dialog.open !== false) dialog.close()
    dialog.remove()
    if (onClose) onClose()
  }
  head.append(button('关闭', close))
  dialog.addEventListener('click', event => { if (event.target === dialog) close() })
  dialog.addEventListener('close', () => { dialog.remove(); if (onClose) onClose() })
  document.body.append(dialog)
  dialog.showModal()
  return { dialog, body, close, set onClose(fn) { onClose = fn } }
}
