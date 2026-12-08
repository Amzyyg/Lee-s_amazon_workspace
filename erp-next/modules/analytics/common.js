// Shared vanilla-DOM helpers for the analytics migration group.
// No dependencies, no demo data: every helper only formats values that a real response provided.
export const DASH = '—'
export const UNKNOWN = '未知'
export const TZ = 'Asia/Shanghai'

export const isNode = value => value !== null && typeof value === 'object' && typeof value.append === 'function'
export const $ = (tag, cls = '', text) => {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text !== undefined && text !== null) node.textContent = String(text)
  return node
}
export const btn = (label, action, cls = 'btn', extra = {}) => {
  const node = $('button', cls, label)
  node.type = 'button'
  if (action) node.addEventListener('click', action)
  for (const [name, value] of Object.entries(extra)) {
    if (value === undefined || value === null || value === false) continue
    node.setAttribute(name, String(value))
  }
  return node
}
export const chip = (text, tone = '') => $('span', `chip ${tone}`.trim(), text)
export const card = (title, subtitle = '') => {
  const root = $('section', 'card'), head = $('div', 'card-head')
  head.append($('h2', '', title))
  if (subtitle) head.append($('span', 'hint', subtitle))
  root.append(head)
  const body = $('div', 'card-body')
  root.append(body)
  return { root, head, body }
}
export const noticeEl = (text, kind = 'warn') => $('div', `state ${kind}`, text)
export const emptyEl = text => $('div', 'empty', text)
export const sectionEl = (title, cls = 'na-panel') => {
  const root = $('section', cls), head = $('div', 'na-panel-head')
  if (title) head.append($('h3', 'na-panel-title', title))
  root.append(head)
  return { root, head, body: root }
}
export const field = (label, ...controls) => {
  const node = $('label', 'field')
  node.append($('span', '', label), ...controls)
  return node
}
export const inlineField = (label, ...controls) => {
  const node = $('div', 'na-field')
  node.append($('span', 'na-field-label', label), ...controls)
  return node
}
export const selectEl = ({ options = [], value = '', onChange, multiple = false, size = 3, disabled = false, ariaLabel } = {}) => {
  const node = $('select')
  node.multiple = multiple
  if (multiple) node.size = size
  node.disabled = disabled
  if (ariaLabel) node.setAttribute('aria-label', ariaLabel)
  for (const option of options) {
    const item = $('option', '', option.label ?? option)
    item.value = String(option.value ?? option)
    item.selected = multiple ? (Array.isArray(value) ? value.includes(item.value) : false) : item.value === String(value ?? '')
    node.append(item)
  }
  if (onChange) node.addEventListener('change', onChange)
  return node
}
export const textInput = ({ value = '', type = 'text', placeholder = '', maxLength, onInput, ariaLabel, min, max } = {}) => {
  const node = $('input')
  node.type = type
  node.value = value
  if (placeholder) node.placeholder = placeholder
  if (maxLength) node.maxLength = maxLength
  if (min !== undefined) node.min = min
  if (max !== undefined) node.max = max
  if (ariaLabel) node.setAttribute('aria-label', ariaLabel)
  if (onInput) node.addEventListener('input', () => onInput(node.value))
  return node
}
export const checkInput = ({ checked = false, label = '', onChange } = {}) => {
  const node = $('label', 'na-check')
  const input = $('input')
  input.type = 'checkbox'
  input.checked = checked
  if (onChange) input.addEventListener('change', () => onChange(input.checked))
  node.append(input, $('span', '', label))
  node.input = input
  return node
}

// ---------------------------------------------------------------- numbers / states
export const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value)
export const num = (raw, digits = 2) => {
  if (raw === null || raw === undefined || raw === '' || !Number.isFinite(Number(raw))) return UNKNOWN
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(Number(raw))
}
export const count = raw => (raw === null || raw === undefined || !Number.isFinite(Number(raw)) ? UNKNOWN : num(raw, 0))
export const money = (raw, currency) => (raw === null || raw === undefined ? UNKNOWN : `${num(raw)} ${currency || '币种未知'}`)
export const pctStr = raw => (raw === null || raw === undefined || !Number.isFinite(Number(raw)) ? UNKNOWN : `${num(Number(raw) * 100)}%`)
export const pctNum = raw => (isFiniteNumber(raw) ? `${num(raw * 100)}%` : UNKNOWN)
export const signed = text => (text === UNKNOWN || text === DASH ? text : text.startsWith('-') ? text : `+${text}`)
export const formatTimestamp = raw => {
  if (raw === null || raw === undefined || raw === '') return null
  const ms = Date.parse(raw)
  if (Number.isNaN(ms)) return String(raw)
  return `${new Intl.DateTimeFormat('zh-CN', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms))} (+08:00)`
}
const KINDS = {
  integer: raw => count(raw),
  decimal: raw => num(raw),
  money: (raw, currency) => money(raw, currency),
  percent: raw => pctStr(raw),
  ratio: raw => num(raw),
}
/** Metric value object from the shared list envelope ({value,state}); absent key = the source does not provide it. */
export const metricText = (metric, kind = 'decimal', currency) => {
  if (!metric) return DASH
  if (metric.state === 'unknown' || metric.state === 'missing') return UNKNOWN
  if (metric.state === 'zero') return kind === 'percent' ? '0%' : kind === 'integer' ? '0' : kind === 'money' ? money('0', currency) : '0'
  const format = KINDS[kind] || KINDS.decimal
  return format(metric.value ?? null, currency)
}
export const metricTitle = (metric, kind = 'decimal') => {
  if (!metric) return '来源未提供该指标'
  if (metric.state === 'unknown') return '未知：来源明确表示无法计算'
  if (metric.state === 'missing') return '缺失：来源没有该值（不是 0）'
  if (metric.state === 'zero') return '来源观测到的 0'
  return '已知值'
}

// ---------------------------------------------------------------- dates
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
export const isIsoDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
export const addDays = (iso, days) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}
export const monthStart = iso => `${iso.slice(0, 7)}-01`
export const monthEnd = iso => {
  const [y, m] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}
export const PRESETS = [['last7', '近7天'], ['last14', '近14天'], ['last30', '近30天'], ['last60', '近60天'], ['monthToDate', '本月至今'], ['lastMonth', '上月'], ['custom', '自定义']]
/** End day excludes today unless opted in (the source has no complete data for today). */
export function presetRange(preset, includeToday = false, base = null) {
  const today = base || todayIso()
  const end = includeToday ? today : addDays(today, -1)
  if (preset === 'last7') return { startDate: addDays(end, -6), endDate: end }
  if (preset === 'last14') return { startDate: addDays(end, -13), endDate: end }
  if (preset === 'last30') return { startDate: addDays(end, -29), endDate: end }
  if (preset === 'last60') return { startDate: addDays(end, -59), endDate: end }
  if (preset === 'monthToDate') return { startDate: monthStart(end), endDate: end }
  if (preset === 'lastMonth') return { startDate: monthStart(addDays(monthStart(end), -1)), endDate: monthEnd(addDays(monthStart(end), -1)) }
  return { startDate: addDays(end, -29), endDate: end }
}

// ---------------------------------------------------------------- URL (namespaced, never touches other modules' keys)
export const readSearch = search => new URLSearchParams(search || '')
export const nsGet = (params, ns, key) => params.get(`${ns}.${key}`)
export const nsAll = (params, ns, key) => params.getAll(`${ns}.${key}`).filter(value => value !== '')
export function writeNamespace(ns, values, replace = false) {
  if (typeof location === 'undefined' || typeof history === 'undefined') return
  const params = new URLSearchParams(location.search)
  for (const key of [...params.keys()]) if (key.startsWith(`${ns}.`)) params.delete(key)
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === '' || value === false) continue
    if (Array.isArray(value)) {
      for (const item of value) if (item !== undefined && item !== null && item !== '') params.append(`${ns}.${key}`, String(item))
    } else params.set(`${ns}.${key}`, value === true ? '1' : String(value))
  }
  const url = `${location.pathname}?${params.toString()}${location.hash || ''}`
  history[replace ? 'replaceState' : 'pushState'](null, '', url)
}
export const withQuery = (path, query) => {
  const entries = Object.entries(query || {}).filter(([, value]) => value !== null && value !== undefined && value !== '')
  if (!entries.length) return path
  const params = new URLSearchParams()
  for (const [key, value] of entries) {
    if (Array.isArray(value)) for (const item of value) params.append(key, String(item))
    else params.set(key, String(value))
  }
  return `${path}?${params.toString()}`
}
export const api = read => ({
  get: (path, query, signal) => read(withQuery(path, query), null, signal),
  post: (path, body, signal) => read(path, body, signal),
})
/** PUT / PATCH / DELETE only: the shell `read` handles GET and POST. Same-origin JSON, no retry. */
export async function send(method, path, body, signal) {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}，写入未成功`)
  return response.json()
}

// ---------------------------------------------------------------- tables / pager
function cellNode(spec, tag = 'td') {
  if (isNode(spec)) return spec
  if (spec === null || spec === undefined) return $(tag, 'na-missing', DASH)
  if (typeof spec === 'object') {
    const node = $(tag, spec.cls || '')
    if (spec.title) node.setAttribute('title', spec.title)
    if (spec.colspan) node.colSpan = spec.colspan
    if (spec.rowspan) node.rowSpan = spec.rowspan
    if (spec.node) node.append(spec.node)
    else if (spec.text !== undefined) node.textContent = String(spec.text)
    return node
  }
  return $(tag, '', spec)
}
export function tableEl({ caption, head = [], rows = [], foot = [], cls = 'metrics-table', scrollCls = 'scroll' } = {}) {
  const wrap = $('div', scrollCls)
  const table = $('table', cls)
  if (caption) table.append($('caption', 'na-sr', caption))
  if (head.length) {
    const thead = $('thead')
    for (const line of head) {
      const tr = $('tr')
      for (const spec of line) {
        const th = cellNode(spec, 'th')
        if (spec && typeof spec === 'object' && !isNode(spec) && spec.cls) th.className = spec.cls
        tr.append(th)
      }
      thead.append(tr)
    }
    table.append(thead)
  }
  const tbody = $('tbody')
  for (const row of rows) {
    const tr = $('tr', row && row.cls ? row.cls : '')
    const cells = Array.isArray(row) ? row : row.cells
    for (const spec of cells) tr.append(cellNode(spec))
    tbody.append(tr)
  }
  table.append(tbody)
  if (foot.length) {
    const tfoot = $('tfoot')
    for (const line of foot) {
      const tr = $('tr', line && line.cls ? line.cls : '')
      const cells = Array.isArray(line) ? line : line.cells
      for (const spec of cells) tr.append(cellNode(spec))
      tfoot.append(tr)
    }
    table.append(tfoot)
  }
  wrap.append(table)
  return wrap
}
export function pagerEl({ page = 1, pageSize = 50, count = null, sizes = [25, 50, 100, 200], disabled = false, onPage, onSize, countText } = {}) {
  const root = $('div', 'pager')
  const pages = count === null ? null : Math.max(1, Math.ceil(count / pageSize))
  const size = selectEl({ options: sizes.map(value => ({ value: String(value), label: `${value} 条/页` })), value: String(pageSize), disabled, onChange: () => onSize?.(Number(size.value)) })
  const label = count === null ? `第 ${page} 页 · 总数未知` : `第 ${page} / ${pages} 页 · 共 ${count} 条${countText ? ` · ${countText}` : ''}`
  root.append(
    btn('上一页', () => onPage?.(page - 1), 'btn', { disabled: disabled || page <= 1 ? 'disabled' : undefined }),
    $('span', 'hint', label),
    btn('下一页', () => onPage?.(page + 1), 'btn', { disabled: disabled || (pages !== null && page >= pages) ? 'disabled' : undefined }),
    size,
  )
  return root
}

// ---------------------------------------------------------------- dialogs
export function openDialog({ title, cls = 'detail-drawer', onClose } = {}) {
  const dialog = $('dialog', cls)
  const head = $('div', 'card-head'), body = $('div', 'drawer-body'), foot = $('div', 'drawer-foot')
  let closed = false
  const finish = () => {
    if (closed) return
    closed = true
    onClose?.()
    dialog.remove()
  }
  head.append($('h2', '', title || ''), btn('关闭', () => { dialog.close?.(); finish() }))
  dialog.append(head, body, foot)
  dialog.addEventListener?.('close', finish)
  dialog.addEventListener?.('keydown', event => {
    if (event.key === 'Escape') { event.stopPropagation?.(); dialog.close?.(); finish() }
  })
  document.body.append(dialog)
  dialog.showModal?.()
  return { dialog, head, body, foot, close: () => { dialog.close?.(); finish() }, done: finish }
}
export function confirmDialog({ title, message, confirm = '确认', cancel = '取消' }) {
  return new Promise(resolve => {
    let settled = false
    const settle = value => { if (!settled) { settled = true; resolve(value) } }
    const dialog = openDialog({ title, cls: 'na-dialog', onClose: () => settle(false) })
    dialog.body.append($('p', 'subtitle', message))
    dialog.foot.append(
      btn(cancel, () => { settle(false); dialog.close() }),
      btn(confirm, () => { settle(true); dialog.close() }, 'btn primary'),
    )
  })
}
export const gateText = () => '该操作会写入服务器或触发采集；仅在你明确确认后执行，本次开发验证不会真正调用。'

// ---------------------------------------------------------------- provenance
export const completenessText = value => ({ complete: '完整', partial: '部分覆盖', unavailable: '不可用' }[value] || String(value ?? UNKNOWN))
export const coverageText = meta => {
  const coverage = meta?.coverage
  const parts = []
  if (!coverage) return ''
  if (coverage.coveredDays !== null && coverage.coveredDays !== undefined && coverage.expectedDays !== null && coverage.expectedDays !== undefined) parts.push(`日期 ${coverage.coveredDays}/${coverage.expectedDays}`)
  if (coverage.missingDates?.length) parts.push(`缺日 ${coverage.missingDates.slice(0, 5).join('、')}${coverage.missingDates.length > 5 ? ` 等 ${coverage.missingDates.length} 天` : ''}`)
  return parts.join(' · ')
}
export function conversionText(conversion) {
  if (!conversion) return '响应未提供换汇说明；金额按来源币种解释，不宣称已换汇。'
  return `请求 ${conversion.requested || UNKNOWN} · 实际 ${conversion.applied || UNKNOWN} · 汇率来源 ${conversion.rateSource || '未提供'} · 汇率截至 ${conversion.rateAsOf || '未提供'}${conversion.unavailableReason ? ` · ${conversion.unavailableReason}` : ''}`
}
export function sourceDetails(meta, title) {
  const details = $('details', 'source-details')
  details.append($('summary', '', title))
  details.append($('p', 'hint', `来源 ${meta?.source || UNKNOWN} · 截至 ${formatTimestamp(meta?.asOf) || UNKNOWN} · 完整性 ${completenessText(meta?.completeness)} · ${coverageText(meta) || '覆盖明细未提供'}`))
  details.append($('p', 'hint', conversionText(meta?.conversion)))
  if (meta?.warnings?.length) {
    const list = $('ul', 'notice-list')
    for (const warning of meta.warnings) list.append($('li', '', warning))
    details.append(list)
  }
  if (meta?.queryEcho) details.append($('pre', 'query-echo', JSON.stringify(meta.queryEcho, null, 2)))
  return details
}

// ---------------------------------------------------------------- charts
const SVG = 'http://www.w3.org/2000/svg'
const svgEl = (tag, attrs = {}, text) => {
  const node = document.createElementNS(SVG, tag)
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value))
  if (text !== undefined) node.textContent = String(text)
  return node
}
/** Line chart with explicit gaps: null values break the line instead of becoming zero. */
export function lineChart({ dates = [], series = [], format = value => num(value), aria = '趋势图', height = 240, width = 780 } = {}) {
  const wrap = $('div', 'chart-scroll')
  const svg = svgEl('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': aria })
  const all = series.flatMap(line => line.values).filter(value => value !== null && Number.isFinite(value))
  if (!all.length) { wrap.append(emptyEl('没有可绘制的已知值；未知与缺日不补 0')); return wrap }
  const low = Math.min(0, ...all), high = Math.max(1, ...all), span = high - low || 1
  const left = 74, right = width - 18, top = 20, bottom = height - 44
  for (let index = 0; index < 4; index += 1) {
    const y = top + (index * (bottom - top)) / 3
    svg.append(svgEl('line', { x1: left, y1: y, x2: right, y2: y, stroke: '#e6ebf2', 'stroke-dasharray': '4 4' }))
    svg.append(svgEl('text', { x: 3, y: y + 4 }, format(high - (span * index) / 3)))
  }
  const xAt = index => left + (dates.length <= 1 ? 0 : (index * (right - left)) / (dates.length - 1))
  for (const line of series) {
    let segment = []
    const flush = () => {
      if (segment.length > 1) svg.append(svgEl('polyline', { points: segment.join(' '), fill: 'none', stroke: line.color || '#2563eb', 'stroke-width': 2.5 }))
      segment = []
    }
    line.values.forEach((value, index) => {
      if (value === null || !Number.isFinite(value)) { flush(); return }
      const x = xAt(index), y = bottom - ((value - low) / span) * (bottom - top)
      segment.push(`${x},${y}`)
      const dot = svgEl('circle', { cx: x, cy: y, r: 2.5, fill: line.color || '#2563eb' })
      dot.append(svgEl('title', {}, `${dates[index] || ''} · ${line.name || ''} ${format(value)}`))
      svg.append(dot)
    })
    flush()
  }
  if (dates.length) {
    svg.append(svgEl('text', { x: left, y: height - 12 }, dates[0]))
    svg.append(svgEl('text', { x: right - 90, y: height - 12 }, dates[dates.length - 1]))
  }
  wrap.append(svg)
  if (series.length) {
    const legend = $('div', 'legend')
    for (const line of series) {
      const item = $('span')
      const swatch = $('i')
      swatch.style.backgroundColor = line.color || '#2563eb'
      item.append(swatch, $('span', '', line.name || ''))
      legend.append(item)
    }
    wrap.append(legend)
  }
  return wrap
}
export function barList(rows, color = '#4f46e5') {
  const root = $('div', 'na-bars')
  const max = Math.max(1, ...rows.map(row => Number(row.value) || 0))
  for (const row of rows) {
    const line = $('div', 'na-bar')
    const track = $('span', 'na-bar-track'), fill = $('span', 'na-bar-fill')
    fill.style.width = `${((Number(row.value) || 0) / max) * 100}%`
    fill.style.backgroundColor = row.color || color
    track.append(fill)
    line.append($('span', 'na-bar-label', row.label), track, $('strong', '', row.text ?? row.value))
    root.append(line)
  }
  return root
}
export const sparkline = (values, color = '#4f46e5') => {
  const known = values.filter(value => value !== null && Number.isFinite(value))
  const box = $('span', 'na-spark')
  if (known.length < 2) return box
  const low = Math.min(...known), high = Math.max(...known), span = high - low || 1
  const svg = svgEl('svg', { viewBox: `0 0 ${values.length - 1} 24`, role: 'img', 'aria-label': '近30日走势' })
  let segment = []
  values.forEach((value, index) => {
    if (value === null || !Number.isFinite(value)) { if (segment.length > 1) svg.append(svgEl('polyline', { points: segment.join(' '), fill: 'none', stroke: color, 'stroke-width': 1.4 })); segment = []; return }
    segment.push(`${index},${22 - ((value - low) / span) * 20}`)
  })
  if (segment.length > 1) svg.append(svgEl('polyline', { points: segment.join(' '), fill: 'none', stroke: color, 'stroke-width': 1.4 }))
  box.append(svg)
  return box
}
