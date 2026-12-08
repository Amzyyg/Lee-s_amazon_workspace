// Shared DOM / request-scope / URL helpers for the master-data pages (goals, listings, shops, personnel).
// Vanilla DOM only; nothing here imports the current frontend or its components.

export const el = (tag, cls = '', text) => {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text !== undefined && text !== null) node.textContent = String(text)
  return node
}

export const frag = (...nodes) => {
  const box = document.createDocumentFragment()
  for (const node of nodes) if (node) box.append(node)
  return box
}

export const chip = (text, tone = '') => el('span', `md-chip ${tone}`.trim(), text)

export const notice = (text, tone = 'warn') => el('p', `md-notice md-notice--${tone}`, text)

export function button(label, onClick, opts = {}) {
  const node = el('button', `md-btn ${opts.tone ? `md-btn--${opts.tone}` : ''}`.trim(), label)
  node.type = 'button'
  if (opts.disabled) node.disabled = true
  if (opts.title) node.title = opts.title
  if (onClick) node.addEventListener('click', onClick)
  return node
}

export function textInput({ value = '', placeholder = '', maxLength = 0, type = 'text', min = '', onInput = null, onChange = null, disabled = false, label = '' } = {}) {
  const node = el('input', 'md-input')
  node.type = type
  node.value = value ?? ''
  if (placeholder) node.placeholder = placeholder
  if (maxLength > 0) node.maxLength = maxLength
  if (min) node.min = min
  if (label) node.setAttribute('aria-label', label)
  node.disabled = disabled
  if (onInput) node.addEventListener('input', onInput)
  if (onChange) node.addEventListener('change', onChange)
  return node
}

export function textArea({ value = '', placeholder = '', maxLength = 0, rows = 2, onInput = null, disabled = false, label = '' } = {}) {
  const node = el('textarea', 'md-input')
  node.value = value ?? ''
  node.rows = rows
  if (placeholder) node.placeholder = placeholder
  if (maxLength > 0) node.maxLength = maxLength
  if (label) node.setAttribute('aria-label', label)
  node.disabled = disabled
  if (onInput) node.addEventListener('input', onInput)
  return node
}

/** options: [{ value, label, disabled?, title? }]; `value` may be an array when `multiple`. */
export function selectBox({ options = [], value = '', onChange = null, disabled = false, multiple = false, size = 1, label = '', placeholder = '' } = {}) {
  const node = el('select', 'md-select')
  node.multiple = multiple
  node.size = multiple ? size : 1
  if (label) node.setAttribute('aria-label', label)
  if (placeholder && !multiple) {
    const blank = el('option', '', placeholder)
    blank.value = ''
    node.append(blank)
  }
  const selected = new Set(Array.isArray(value) ? value.map(String) : [String(value ?? '')])
  for (const item of options) {
    const opt = el('option', '', item.label)
    opt.value = String(item.value)
    if (item.disabled) opt.disabled = true
    if (item.title) opt.title = item.title
    if (selected.has(opt.value)) opt.selected = true
    node.append(opt)
  }
  node.disabled = disabled
  if (onChange) {
    node.addEventListener('change', () => {
      if (!multiple) return onChange(node.value)
      onChange([...node.selectedOptions].map(option => option.value))
    })
  }
  return node
}

export function checkbox(labelText, checked, onChange, opts = {}) {
  const wrap = el('label', 'md-check')
  const input = el('input')
  input.type = 'checkbox'
  input.checked = !!checked
  if (opts.disabled) input.disabled = true
  if (opts.label) input.setAttribute('aria-label', opts.label)
  input.addEventListener('change', () => onChange(input.checked))
  wrap.append(input, el('span', '', labelText))
  return wrap
}

export function field(labelText, control, cls = '') {
  const wrap = el('label', `md-field ${cls}`.trim())
  wrap.append(el('span', 'md-field__label', labelText), control)
  return wrap
}

export function card(title, note = '') {
  const root = el('section', 'md-card')
  const head = el('div', 'md-card__head')
  head.append(el('h2', 'md-card__title', title))
  if (note) head.append(el('span', 'md-hint', note))
  const body = el('div', 'md-card__body')
  root.append(head, body)
  return { root, body, head }
}

export const empty = (title, detail = '') => {
  const box = el('div', 'md-empty')
  box.append(el('strong', '', title))
  if (detail) box.append(el('p', 'md-hint', detail))
  return box
}

/** headers: string[]; rows: Array<Array<node|string|null>>; first cell of a row becomes a row header by default. */
export function tableNode(headers, rows, opts = {}) {
  const wrap = el('div', 'md-scroll')
  wrap.tabIndex = 0
  if (opts.label) wrap.setAttribute('role', 'region'), wrap.setAttribute('aria-label', opts.label)
  const table = el('table', `md-table ${opts.cls ?? ''}`.trim())
  const thead = el('thead'), headRow = el('tr')
  for (const head of headers) headRow.append(el('th', opts.headCls ?? '', head))
  thead.append(headRow)
  const tbody = el('tbody')
  for (const row of rows) {
    const tr = el('tr', row.cls ?? '')
    row.cells.forEach((cell, index) => {
      const isHead = index === 0 && opts.rowHeader !== false
      const td = isHead ? el('th', 'md-rowhead') : el('td')
      if (isHead) td.scope = 'row'
      const content = Array.isArray(cell) ? frag(...cell) : cell
      if (content === null || content === undefined) td.append(el('span', 'md-hint', '—'))
      else if (typeof content === 'object' && content.nodeType) td.append(content)
      else td.append(document.createTextNode(String(content)))
      tr.append(td)
    })
    tbody.append(tr)
  }
  table.append(thead, tbody)
  wrap.append(table)
  if (opts.footer) wrap.append(opts.footer)
  return wrap
}

export function pager({ page = 1, count = null, rows = 0, sizes = [25, 50, 100, 200], pageSize = 50, disabled = false, onPage = null, onSize = null } = {}) {
  const wrap = el('div', 'md-pager')
  const known = typeof count === 'number'
  const pages = known ? Math.max(1, Math.ceil(count / pageSize)) : null
  wrap.append(el('span', 'md-hint', known ? `第 ${page} / ${pages} 页 · 共 ${count} 条 · 本页 ${rows} 条` : `第 ${page} 页 · 本页 ${rows} 条 · 总数未提供`))
  const controls = el('span', 'md-pager__ctl')
  const prev = button('上一页', () => onPage && onPage(page - 1), { disabled: disabled || page <= 1 })
  const next = button('下一页', () => onPage && onPage(page + 1), { disabled: disabled || (known ? page >= pages : rows < pageSize) })
  controls.append(prev, next)
  if (onSize) {
    const size = selectBox({ options: sizes.map(n => ({ value: n, label: `每页 ${n}` })), value: pageSize, disabled, label: '每页条数', onChange: value => onSize(Number(value)) })
    controls.append(size)
  }
  wrap.append(controls)
  return wrap
}

// ---------------------------------------------------------------- request scope
/** Abort controller registry: stop() aborts every pending read/write of one page instance. */
export function createScope() {
  let alive = true
  const pending = new Set()
  return {
    get alive() { return alive },
    begin() {
      if (!alive) return null
      const controller = new AbortController()
      pending.add(controller)
      return { signal: controller.signal, end: () => pending.delete(controller), abort: () => controller.abort() }
    },
    stop() {
      alive = false
      for (const controller of pending) controller.abort()
      pending.clear()
    },
  }
}

/** A read bound to the page scope; a late answer after stop() is dropped. */
export async function scoped(scope, work) {
  const token = scope.begin()
  if (token === null) return { skipped: true }
  try {
    return { value: await work(token.signal) }
  } catch (error) {
    if (error?.name === 'AbortError' && !scope.alive) return { skipped: true }
    throw error
  } finally {
    token.end()
  }
}

// ---------------------------------------------------------------- namespaced URL query
/** Only this page's own prefix is read/written; other groups' parameters survive untouched. */
export function urlState(prefix) {
  return {
    read() {
      const params = new URLSearchParams(location.search)
      const out = {}
      for (const [key, value] of params) if (key.startsWith(prefix)) out[key.slice(prefix.length)] = value
      return out
    },
    write(entries) {
      const params = new URLSearchParams(location.search)
      for (const key of [...params.keys()]) if (key.startsWith(prefix)) params.delete(key)
      for (const [key, value] of Object.entries(entries)) {
        if (value === null || value === undefined || value === '' || value === false) continue
        params.set(prefix + key, String(value))
      }
      const search = params.toString()
      const url = `${location.pathname}${search ? `?${search}` : ''}${location.hash || ''}`
      try { history.replaceState(history.state ?? null, '', url) } catch { /* a host without history keeps state in memory only */ }
    },
  }
}

// ---------------------------------------------------------------- dialogs
/**
 * One native <dialog> owned by the page. Every dialog instance must be destroyed on stop() so no
 * cross-scope state (unsaved drafts, errors, file handles) outlives the page.
 */
export function dialog({ title, width = '720px', onClose = null } = {}) {
  const node = el('dialog', 'md-dialog')
  node.style.maxWidth = width
  const head = el('div', 'md-dialog__head')
  const body = el('div', 'md-dialog__body')
  const footer = el('div', 'md-dialog__foot')
  head.append(el('h2', 'md-dialog__title', title), button('关闭', () => close(), { tone: 'ghost' }))
  node.append(head, body, footer)
  let open = false
  const close = () => {
    if (!open) return
    open = false
    if (typeof node.close === 'function') { try { node.close() } catch { node.removeAttribute('open') } } else node.removeAttribute('open')
    if (onClose) onClose()
  }
  node.addEventListener('cancel', event => { event.preventDefault(); close() })
  return {
    node, body, footer,
    get open() { return open },
    show() {
      if (open) return
      open = true
      if (!node.isConnected) document.body.append(node)
      if (typeof node.showModal === 'function') { try { node.showModal() } catch { node.setAttribute('open', '') } } else node.setAttribute('open', '')
    },
    close,
    destroy() {
      open = false
      node.remove()
    },
  }
}

/** Explicit confirmation dialog (no native confirm()); resolves false if the page stops while open. */
export function confirmBox({ title, lines = [], label = '确认', danger = false, requireText = null }) {
  const box = dialog({ title, width: '560px' })
  return new Promise(resolve => {
    const wrap = el('div', 'md-form')
    for (const line of lines) wrap.append(el('p', '', line))
    let input = null
    if (requireText !== null) {
      input = textInput({ placeholder: `请输入 ${requireText} 以确认`, label: '确认文本' })
      wrap.append(field(`输入 ${requireText} 以确认`, input))
    }
    box.body.append(wrap)
    const error = el('p', 'md-notice md-notice--error', '')
    error.style.display = 'none'
    box.body.append(error)
    const finish = value => { box.destroy(); resolve(value) }
    box.footer.append(button('取消', () => finish(false)))
    box.footer.append(button(label, () => {
      if (requireText !== null && (input.value ?? '').trim() !== requireText) {
        error.textContent = `确认文本不匹配：需要 ${requireText}`
        error.style.display = ''
        return
      }
      finish(true)
    }, { tone: danger ? 'danger' : 'primary' }))
    box.show()
  })
}

let styled = false
/** The page's own stylesheet; the shared index.html/styles.css are not modified. */
export function ensureStyles(moduleUrl) {
  if (styled) return
  styled = true
  const href = new URL('./masterdata.css', moduleUrl).href
  if (document.querySelector(`link[data-md-styles="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  link.dataset.mdStyles = href
  document.head.append(link)
}

export const clear = node => { node.replaceChildren(); return node }