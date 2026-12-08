// 销售人员分配 (nav id `personnel`): monthly operator allocation with the module revision (decimal string) owned by
// the server, group views, exact row selection, XLSX preview/import/export, row editing and explicit confirmations.
// Endpoints: /api/sales-personnel/{settings,months,rows,rows/{rowId},imports/preview,imports,operators,export}.
import {
  el, card, chip, notice, button, textInput, textArea, selectBox, checkbox, field, tableNode, pager, dialog, confirmBox,
  createScope, scoped, urlState, empty, ensureStyles,
} from './core.js'
import { formatBytes, formatMoment } from './format.js'

const BASE = '/api/sales-personnel'
const MODES = ['sequence', 'sku', 'asin']
const MODE_LABEL = { sequence: '按序号', sku: '按 SKU', asin: '按 ASIN' }
const FIELDS = ['date', 'sequence', 'sku', 'asin', 'parentAsin', 'shop', 'site', 'operatorName', 'operatorGroup']
const OPTIONAL_FIELDS = ['parentAsin']
const MODE_SIZES = [50, 100, 200, 500]
const UNASSIGNED = '\u0000unassigned'
const PREV_LABEL = { matched: '上月一致', missing: '上月缺失', conflict: '上月冲突' }

const failure = error => {
  if (error?.kind === 'aborted') return null
  if (error?.kind === 'timeout') return { kind: 'timeout', title: '请求超时，结果未知', detail: '不会自动重试；请先刷新核对后再决定是否提交。' }
  if (error?.kind === 'unavailable') return { kind: 'unavailable', title: '分配模块暂不可用', detail: error.detail ?? '数据表或权限未就绪，请按授权迁移后再试。' }
  if (error?.kind === 'network') return { kind: 'network', title: '网络请求失败，结果未知', detail: '不会自动重试；请先刷新核对。' }
  if (error?.status === 409 && error.code === 'staleRevision') return { kind: 'stale', title: '模块版本已过期，未写入', detail: `当前版本 r${error.context?.currentRevision ?? '?'}，请刷新后重新提交。` }
  if (error?.status === 409 && error.code === 'duplicateMonths') return { kind: 'conflict', title: '存在重复月份', detail: `月份 ${(error.context?.months ?? []).join('、')} 已存在，请在预览中选择替换或追加。` }
  if (error?.status && error.status >= 400 && error.status < 500) return { kind: 'rejected', title: `请求被拒绝（${error.code ?? `HTTP ${error.status}`}）`, detail: error.detail ?? '' }
  return { kind: 'server', title: `请求失败${error?.status ? `（HTTP ${error.status}）` : ''}`, detail: error?.detail ?? error?.message ?? '' }
}

const compareRevision = (a, b) => {
  const strip = value => { const text = String(value).replace(/^0+/, ''); return text === '' ? '0' : text }
  const x = strip(a), y = strip(b)
  if (x.length !== y.length) return x.length < y.length ? -1 : 1
  return x === y ? 0 : x < y ? -1 : 1
}
const newerRevision = (current, incoming) => (current === null || compareRevision(incoming, current) > 0 ? incoming : current)

// ---------------------------------------------------------------- grouping (presentational only)
const keyOf = (row, mode) => String((mode === 'sequence' ? row.sequence : mode === 'sku' ? row.sku : row.asin) ?? '').trim()
const rowAnomaly = (row, mode) => (mode === 'sequence' ? row.skuConflict || row.asinConflict : mode === 'sku' ? row.skuConflict : row.asinConflict)

function finishGroup(id, key, rows, mode) {
  const sites = [], operators = []
  let unassigned = 0, anomaly = false
  for (const row of rows) {
    const site = String(row.site ?? '').trim()
    if (site !== '' && !sites.includes(site)) sites.push(site)
    const operator = String(row.operatorName ?? '').trim()
    if (operator === '') unassigned += 1
    else if (!operators.includes(operator)) operators.push(operator)
    if (rowAnomaly(row, mode)) anomaly = true
  }
  return { id, key, rows, rowIds: rows.map(row => row.rowId), sites, operators, unassigned, anomaly, multi: rows.length > 1 }
}

function buildGroups(rows, mode) {
  const byKey = new Map(), blanks = [], order = []
  for (const row of rows) {
    const key = keyOf(row, mode)
    if (key === '') { blanks.push(row); continue }
    if (byKey.has(key)) byKey.get(key).push(row)
    else { byKey.set(key, [row]); order.push(key) }
  }
  const keys = mode === 'sequence' ? order : [...order].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const groups = keys.map(key => finishGroup(`${mode}:${key}`, key, byKey.get(key) ?? [], mode))
  const singles = blanks.map(row => finishGroup(`${mode}:#${row.rowId}`, '', [row], mode))
  if (mode !== 'sequence') return [...groups, ...singles]
  const position = new Map()
  rows.forEach((row, index) => position.set(row.rowId, index))
  return [...groups, ...singles].sort((a, b) => (position.get(a.rows[0].rowId) ?? 0) - (position.get(b.rows[0].rowId) ?? 0))
}

const filterActive = filter => Boolean(filter.operator || filter.shop || filter.site || filter.previous || String(filter.text ?? '').trim() !== '')

function rowMatches(row, filter) {
  if (filter.operator === UNASSIGNED) { if (String(row.operatorName ?? '').trim() !== '') return false }
  else if (filter.operator && row.operatorName !== filter.operator) return false
  if (filter.shop && row.shop !== filter.shop) return false
  if (filter.site && row.site !== filter.site) return false
  if (filter.previous && row.previousStatus !== filter.previous) return false
  const needle = String(filter.text ?? '').trim().toLowerCase()
  if (needle !== '') {
    const hay = `${row.sequence}\n${row.sku}\n${row.asin}\n${row.parentAsin}\n${row.shop}\n${row.operatorName}`.toLowerCase()
    if (!hay.includes(needle)) return false
  }
  return true
}

function viewGroups(groups, filter, anomaliesOnly) {
  const out = []
  for (const group of groups) {
    if (anomaliesOnly && !group.anomaly) continue
    const rows = filterActive(filter) ? group.rows.filter(row => rowMatches(row, filter)) : group.rows
    if (rows.length > 0) out.push({ group, rows })
  }
  return out
}

function pageGroups(view, pageRows) {
  const pages = []
  let current = [], count = 0
  for (const entry of view) {
    current.push(entry)
    count += entry.rows.length
    if (count >= pageRows) { pages.push(current); current = []; count = 0 }
  }
  if (current.length > 0) pages.push(current)
  return pages
}

const visibleRowIds = view => view.flatMap(entry => entry.rows.map(row => row.rowId))
const visibleRowCount = view => view.reduce((sum, entry) => sum + entry.rows.length, 0)

function distinct(rows, pick) {
  const set = new Set()
  for (const row of rows) { const value = String(pick(row) ?? '').trim(); if (value !== '') set.add(value) }
  return [...set].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

const setIds = (selection, ids, on) => { const next = new Set(selection); for (const id of ids) { if (on) next.add(id); else next.delete(id) } return next }
const pruneSelection = (selection, rows) => { const live = new Set(rows.map(row => row.rowId)); return new Set([...selection].filter(id => live.has(id))) }

const mappingJson = mapping => {
  const out = {}
  for (const name of FIELDS) if (mapping[name] !== undefined && mapping[name] !== '') out[name] = Number(mapping[name])
  return out
}
const unmappedRequired = mapping => FIELDS.filter(name => !OPTIONAL_FIELDS.includes(name) && (mapping[name] === undefined || mapping[name] === ''))
const duplicateMappedColumns = mapping => {
  const seen = new Map()
  for (const name of FIELDS) {
    const index = mapping[name]
    if (index === undefined || index === '') continue
    seen.set(Number(index), (seen.get(Number(index)) ?? 0) + 1)
  }
  return [...seen.entries()].filter(([, count]) => count > 1).map(([index]) => index)
}
const columnLetter = index => { let n = index, out = ''; while (n > 0) { const rem = (n - 1) % 26; out = String.fromCharCode(65 + rem) + out; n = Math.floor((n - 1) / 26) } return out }
export function createPersonnelPage(main, client) {
  ensureStyles(import.meta.url)
  const url = urlState('sp.')
  let host = null, scope = null
  let settings = null, months = null, rows = null
  let errorSettings = null, errorMonths = null, errorRows = null
  let revision = null, activeGroup = null, month = null, mode = 'sequence', anomalies = false
  let filter = { operator: '', shop: '', site: '', previous: '', text: '' }
  let pageRows = 100, pageIndex = 1
  let selection = new Set()
  let writing = false, exporting = false
  let needsReload = null, writeError = null, flash = null
  let rowsLoading = false
  let dialogs = []
  let rowsToken = 0
  // Optional leave probe of the single open editor dialog (settings / import / row editor); null when clean.
  let leaveProbe = null

  const persist = () => url.write({ month: month ?? '', mode: mode === 'sequence' ? '' : mode, op: filter.operator, shop: filter.shop, site: filter.site, prev: filter.previous, text: filter.text, anom: anomalies ? '1' : '', page: pageIndex === 1 ? '' : pageIndex, rows: pageRows === 100 ? '' : pageRows })
  const noteRevision = next => { if (typeof next === 'string' && /^\d+$/.test(next)) revision = newerRevision(revision, next) }
  const openDialog = box => { dialogs.push(box); return box }
  const closeAllDialogs = () => { for (const box of dialogs) box.destroy(); dialogs = []; leaveProbe = null }

  const rowsView = () => (rows !== null && rows.month === month && rows.targetGroup === activeGroup ? rows : null)
  const monthList = () => months?.months ?? []
  const operators = () => settings?.selectedOperators ?? []
  const pendingOperators = () => settings?.pendingOperators ?? []
  const allRows = () => rowsView()?.rows ?? []
  const groups = () => buildGroups(allRows(), mode)
  const view = () => viewGroups(groups(), filter, anomalies)
  const pages = () => pageGroups(view(), pageRows)
  const pageNo = () => Math.min(pageIndex, Math.max(1, pages().length))
  const pageEntries = () => pages()[pageNo() - 1] ?? []
  const hiddenSelected = () => { const visible = new Set(visibleRowIds(view())); return [...selection].filter(id => !visible.has(id)).length }
  const locksWrites = () => needsReload !== null || revision === null || settings === null

  async function loadSettings() {
    try {
      const result = await scoped(scope, signal => client.readJson(`${BASE}/settings`, null, signal))
      if (result.skipped) return
      settings = result.value
      noteRevision(settings.revision)
      errorSettings = null
    } catch (caught) {
      errorSettings = caught
      settings = null
    }
  }

  async function loadMonths() {
    try {
      const result = await scoped(scope, signal => client.readJson(`${BASE}/months`, null, signal))
      if (result.skipped) return
      months = result.value
      noteRevision(months.revision)
      errorMonths = null
    } catch (caught) {
      errorMonths = caught
      months = null
    }
  }

  async function loadRows() {
    if (month === null) { rows = null; render(); return }
    const token = ++rowsToken
    rowsLoading = true
    render()
    try {
      const result = await scoped(scope, signal => client.readJson(`${BASE}/rows`, { month }, signal))
      if (result.skipped || token !== rowsToken) return
      const payload = result.value
      if (payload?.month !== month) return
      rows = payload
      noteRevision(payload.revision)
      selection = pruneSelection(selection, payload.rows ?? [])
      errorRows = null
    } catch (caught) {
      if (token !== rowsToken) return
      errorRows = caught
      rows = null
    } finally {
      if (token === rowsToken) { rowsLoading = false; render() }
    }
  }

  async function syncScope() {
    if (months === null) return
    if (activeGroup !== null && activeGroup !== months.targetGroup) { month = null; rows = null; selection = new Set() }
    activeGroup = months.targetGroup
    const names = monthList().map(item => item.month)
    if (month === null || !names.includes(month)) { month = names[0] ?? null; selection = new Set(); pageIndex = 1 }
    await loadRows()
  }

  async function refreshAll() {
    await Promise.all([loadSettings(), loadMonths()])
    await syncScope()
    render()
  }

  async function write(call, inline = false) {
    if (writing || locksWrites()) return { ok: false, error: { kind: 'conflict', title: '当前不可写入', detail: needsReload ? '请先刷新核对数据。' : '版本或设置尚未就绪。' } }
    writing = true
    if (!inline) writeError = null
    render()
    try {
      const value = await call(revision)
      noteRevision(value?.revision)
      return { ok: true, value }
    } catch (caught) {
      const viewError = failure(caught)
      if (viewError) {
        if (viewError.kind === 'stale' || viewError.kind === 'timeout' || viewError.kind === 'network') needsReload = viewError
        else if (!inline) writeError = viewError
      }
      return { ok: false, error: viewError }
    } finally {
      writing = false
      render()
    }
  }

  const monthInfo = () => monthList().find(item => item.month === month) ?? null
  const templateRowId = importId => allRows().find(row => row.importId === importId)?.rowId ?? null

  function openSettings() {
    if (settings === null) return
    let targetGroup = settings.targetGroup
    const selected = new Set(settings.selectedOperators)
    let custom = ''
    const savedGroup = settings.targetGroup, savedSelected = [...settings.selectedOperators]
    const probe = () => (targetGroup.trim() !== savedGroup || selected.size !== savedSelected.length || savedSelected.some(name => !selected.has(name)) ? '分配设置' : null)
    leaveProbe = probe
    const box = openDialog(dialog({ title: '分配设置', width: '720px', onClose: () => { if (leaveProbe === probe) leaveProbe = null } }))
    const error = el('div')
    const body = el('div', 'md-form')
    const groupInput = textInput({ value: targetGroup, label: '目标分组', maxLength: 120, onInput: e => { targetGroup = e.target.value } })
    body.append(field('目标分组（保存后当前分组视图随之切换）', groupInput))
    const list = el('div', 'md-checklist')
    const drawOperators = () => {
      list.replaceChildren()
      for (const name of settings.knownOperators) {
        const isPending = settings.pendingOperators.includes(name)
        list.append(checkbox(isPending ? `${name}（新发现，需确认）` : name, selected.has(name), on => { if (on) selected.add(name); else selected.delete(name); drawOperators() }))
      }
      if (settings.knownOperators.length === 0) list.append(el('p', 'md-hint', '尚未发现运营负责人；导入 XLSX 后会列出。'))
    }
    drawOperators()
    body.append(el('h3', 'md-section__title', '有效运营负责人'), list)
    const customInput = textInput({ placeholder: '输入姓名', label: '新增负责人', onInput: e => { custom = e.target.value } })
    const customRow = el('div', 'md-inline')
    customRow.append(customInput, button('加入', () => { const name = custom.trim(); if (name === '') return; selected.add(name); custom = ''; customInput.value = ''; drawOperators() }, { tone: 'ghost' }))
    body.append(field('新增负责人', customRow))
    body.append(el('p', 'md-hint', '移除负责人不会删除历史分配；新发现的负责人只有保留在有效负责人中才算确认。'))
    box.body.append(body, error)
    box.footer.append(button('取消', () => box.close()))
    box.footer.append(button('保存设置', async () => {
      error.replaceChildren()
      if (targetGroup.trim() === '') { error.append(notice('目标分组不能为空', 'error')); return }
      if (selected.size === 0) { error.append(notice('至少保留一个有效负责人', 'error')); return }
      const payload = { targetGroup: targetGroup.trim(), selectedOperators: [...selected], acknowledgedOperators: settings.pendingOperators.filter(name => selected.has(name)) }
      const outcome = await write(rev => client.write('PUT', `${BASE}/settings`, { body: { ...payload, revision: rev } }), true)
      if (!outcome.ok) { if (outcome.error) error.append(notice(outcome.error.title, 'error')); return }
      box.close()
      flash = '分配设置已保存'
      await refreshAll()
    }, { tone: 'primary' }))
    box.show()
  }

  function openExport() {
    const available = monthList()
    let chosen = new Set(month !== null && available.some(item => item.month === month) ? [month] : available.length > 0 ? [available[0].month] : [])
    let busy = false, error = null, done = null
    const box = openDialog(dialog({ title: '导出原始工作簿', width: '640px' }))
    const body = el('div', 'md-form')
    box.body.append(body)
    const renderExport = () => {
      body.replaceChildren()
      body.append(el('p', 'md-hint', '服务端按来源导入包原样生成文件：单来源为 XLSX，多来源为 ZIP；前端不重建文件内容。'))
      if (available.length === 0) body.append(notice('没有可导出的月份', 'warn'))
      const list = el('div', 'md-checklist')
      for (const item of available) list.append(checkbox(`${item.month} · ${item.rowCount} 行`, chosen.has(item.month), on => { if (on) chosen.add(item.month); else chosen.delete(item.month); renderExport() }, { disabled: busy }))
      body.append(list)
      const rowsTotal = available.filter(item => chosen.has(item.month)).reduce((sum, item) => sum + item.rowCount, 0)
      body.append(el('p', 'md-hint', `已选 ${chosen.size} 个月 · ${rowsTotal} 行 · 版本 r${revision ?? '?'}`))
      if (needsReload) body.append(notice('当前处于待刷新状态，导出已锁定。', 'warn'))
      if (busy) body.append(el('p', 'md-hint', '正在导出…'))
      if (done) body.append(notice(done, 'ok'))
      if (error) body.append(notice(`${error.title}${error.detail ? `：${error.detail}` : ''}`, 'error'))
      body.append(button('下载', async () => {
        if (busy || needsReload !== null || revision === null || chosen.size === 0) return
        busy = true; error = null; done = null; exporting = true
        renderExport()
        const monthsParam = available.map(item => item.month).filter(name => chosen.has(name)).join(',')
        try {
          const file = await client.download(`${BASE}/export`, { query: { months: monthsParam, revision } })
          const name = (file.filename ?? `sales-personnel-${monthsParam.split(',').join('_')}.${/zip/i.test(file.contentType ?? '') ? 'zip' : 'xlsx'}`).replace(/[\\/:*?"<>|]/g, '_')
          const objectUrl = URL.createObjectURL(file.blob)
          const link = document.createElement('a')
          link.href = objectUrl; link.download = name; link.rel = 'noopener'
          document.body.append(link); link.click(); link.remove()
          setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000)
          done = `已下载 ${name} · ${formatBytes(file.blob.size)}（服务端原始文件）`
        } catch (caught) {
          const viewError = failure(caught)
          if (viewError) { error = viewError; if (viewError.kind === 'stale') needsReload = viewError }
        } finally { busy = false; exporting = false; renderExport(); render() }
      }, { tone: 'primary', disabled: busy || needsReload !== null || chosen.size === 0 }))
    }
    renderExport()
    box.footer.append(button('关闭', () => box.close()))
    box.show()
  }
  function openImport() {
    let file = null, sheetName = '', headerRow = 0, mapping = {}
    let preview = null, previewError = null, choice = null, busy = false, commitError = null
    const probe = () => (file !== null || preview !== null || choice !== null ? '导入预览' : null)
    leaveProbe = probe
    const box = openDialog(dialog({ title: '导入销售分配 XLSX', width: '980px', onClose: () => { if (leaveProbe === probe) leaveProbe = null } }))
    const body = el('div')
    box.body.append(body)
    const buildForm = extra => {
      const form = new FormData()
      form.append('file', file, file.name)
      if (sheetName) form.append('sheetName', sheetName)
      if (headerRow > 0) form.append('headerRow', String(headerRow))
      const json = mappingJson(mapping)
      if (Object.keys(json).length > 0) form.append('mapping', JSON.stringify(json))
      if (extra) { form.append('revision', extra.revision); form.append('mode', extra.mode) }
      return form
    }
    const runPreview = async () => {
      if (file === null) return
      busy = true; previewError = null; commitError = null
      renderDialog()
      try {
        const result = await scoped(scope, signal => client.upload(`${BASE}/imports/preview`, buildForm(null), { signal }))
        if (result.skipped) return
        preview = result.value
        sheetName = preview.sheetName ?? sheetName
        headerRow = preview.headerRow ?? headerRow
        mapping = { ...(preview.mapping ?? {}) }
        noteRevision(preview.revision)
      } catch (caught) { previewError = caught; preview = null }
      finally { busy = false; renderDialog() }
    }
    const gate = () => {
      if (preview === null) return 'noPreview'
      if (revision === null || compareRevision(preview.revision, revision) !== 0) return 'outdated'
      if ((preview.errors ?? []).length > 0) return 'errors'
      if ((preview.missingFields ?? []).length > 0 || unmappedRequired(mapping).length > 0) return 'missingFields'
      if (duplicateMappedColumns(mapping).length > 0) return 'duplicateColumns'
      if ((preview.retainedRows ?? 0) === 0 || (preview.months ?? []).length === 0) return 'nothingToImport'
      if ((preview.months ?? []).some(item => item.existingRows > 0) && choice === null) return 'chooseMode'
      return 'ready'
    }
    const GATE_TEXT = {
      noPreview: '请先选择文件并生成预览。', outdated: '预览版本与当前模块版本不一致，请重新预览。', errors: '预览存在错误，修正文件后重新预览。',
      missingFields: '必填字段未映射，请补齐映射。', duplicateColumns: '同一列被映射到多个字段，请修正映射。', nothingToImport: '没有可导入的行。',
      chooseMode: '存在已导入月份，请明确选择“替换”或“追加”。', ready: '校验通过，可提交导入。',
    }
    const renderDialog = () => {
      body.replaceChildren()
      const form = el('div', 'md-form')
      const fileInput = el('input')
      fileInput.type = 'file'; fileInput.accept = '.xlsx'; fileInput.setAttribute('aria-label', '选择 XLSX')
      fileInput.addEventListener('change', () => { file = fileInput.files?.[0] ?? null; preview = null; choice = null; renderDialog() })
      const fileRow = el('div', 'md-inline')
      fileRow.append(fileInput, button('生成预览', () => void runPreview(), { disabled: busy || file === null }))
      form.append(field('XLSX 文件（≤20 MiB，仅 .xlsx）', fileRow))
      if (preview !== null) {
        form.append(field('工作表', selectBox({ options: (preview.sheets ?? []).map(name => ({ value: name, label: name })), value: sheetName, label: '工作表', disabled: busy, onChange: value => { sheetName = value; preview = null; renderDialog() } })))
        form.append(field('表头行', textInput({ value: String(headerRow || 1), type: 'number', label: '表头行', onInput: e => { headerRow = Number(e.target.value) || 0 } })))
        const mappingWrap = el('div', 'md-mapping')
        const columns = preview.columns ?? []
        for (const name of FIELDS) {
          const options = [{ value: '', label: '未映射' }, ...columns.map(column => ({ value: column.index, label: `${columnLetter(column.index)} · ${column.name}` }))]
          mappingWrap.append(field(`${name}${OPTIONAL_FIELDS.includes(name) ? '（可选）' : ''}`, selectBox({ options, value: mapping[name] ?? '', label: name, disabled: busy, onChange: value => { if (value === '') delete mapping[name]; else mapping[name] = Number(value); preview = null; renderDialog() } })))
        }
        form.append(mappingWrap)
        const facts = el('dl', 'md-kv md-kv--row')
        for (const [label, value] of [['文件', preview.fileName], ['目标分组', preview.targetGroup], ['总行数', preview.totalRows], ['保留行', preview.retainedRows], ['过滤行', preview.filteredRows], ['预览版本', `r${preview.revision}`]]) {
          const wrap = el('div'); wrap.append(el('dt', '', label), el('dd', '', String(value ?? '—'))); facts.append(wrap)
        }
        form.append(facts)
        if ((preview.errors ?? []).length > 0) form.append(notice(`预览错误：${preview.errors.join('；')}`, 'error'))
        if ((preview.missingFields ?? []).length > 0) form.append(notice(`缺失必填字段：${preview.missingFields.join('、')}`, 'warn'))
        form.append(tableNode(['月份', '导入行', '已有行'], (preview.months ?? []).map(item => ({ cells: [item.month, String(item.incomingRows), item.existingRows > 0 ? `${item.existingRows}（需选择替换或追加）` : '0'] })), { label: '涉及月份' }))
        if ((preview.newOperators ?? []).length > 0) form.append(notice(`新发现负责人：${preview.newOperators.join('、')}（导入后在设置中确认）`, 'warn'))
        if ((preview.discoveredOperators ?? []).length > 0) form.append(el('p', 'md-hint', `发现的负责人：${preview.discoveredOperators.join('、')}`))
        const samples = (preview.sampleRows ?? []).slice(0, 20)
        if (samples.length > 0) form.append(tableNode(['源行', '月份', '序号', 'SKU', 'ASIN', '店铺', '站点', '负责人'], samples.map(row => ({ cells: [String(row.sourceRow), row.month, row.sequence, row.sku, row.asin, row.shop, row.site, row.operatorName] })), { label: '样例行' }))
        const duplicates = (preview.months ?? []).filter(item => item.existingRows > 0)
        if (duplicates.length > 0) {
          form.append(el('h3', 'md-section__title', `冲突处理：${duplicates.map(item => item.month).join('、')}`))
          const conflictRow = el('div', 'md-inline')
          conflictRow.append(
            checkbox('替换已有月份', choice === 'replace', on => { choice = on ? 'replace' : null; renderDialog() }),
            checkbox('追加到已有月份', choice === 'append', on => { choice = on ? 'append' : null; renderDialog() }),
          )
          form.append(conflictRow)
        }
        const gateState = gate()
        form.append(notice(GATE_TEXT[gateState], gateState === 'ready' ? 'ok' : 'warn'))
        form.append(button('提交导入', async () => {
          if (gate() !== 'ready' || preview === null) return
          commitError = null
          const outcome = await write(rev => client.upload(`${BASE}/imports`, buildForm({ revision: rev, mode: duplicates.length > 0 && choice !== null ? choice : 'reject' }), {}), true)
          if (!outcome.ok) { if (outcome.error) commitError = outcome.error; renderDialog(); return }
          box.close()
          const result = outcome.value
          const newest = [...(result.months ?? [])].sort().pop() ?? null
          flash = `已导入 ${result.importedRows} 行（${(result.months ?? []).join(', ')}），过滤 ${result.filteredRows} 行`
          if (newest !== null) { month = newest; selection = new Set() }
          await refreshAll()
        }, { tone: 'primary', disabled: gate() !== 'ready' || writing }))
      }
      if (busy) form.append(el('p', 'md-hint', '正在读取工作簿…'))
      if (previewError) { const viewError = failure(previewError); if (viewError) form.append(notice(`${viewError.title}${viewError.detail ? `：${viewError.detail}` : ''}`, 'error')) }
      if (commitError) form.append(notice(`${commitError.title}${commitError.detail ? `：${commitError.detail}` : ''}`, 'error'))
      body.append(form)
    }
    renderDialog()
    box.footer.append(button('关闭', () => box.close()))
    box.show()
  }

  function openRowEditor(modeName, rowId) {
    let detail = null, cells = [], original = null, busy = false, saving = false
    const rowChanged = () => detail !== null && (cells.length !== (detail.cells?.length ?? 0) || cells.some((cell, index) => (cell ?? '') !== (detail.cells?.[index] ?? '')))
    const probe = () => (rowChanged() ? '行编辑' : null)
    leaveProbe = probe
    const box = openDialog(dialog({ title: modeName === 'add' ? '新增行' : '编辑行', width: '900px', onClose: () => { if (leaveProbe === probe) leaveProbe = null } }))
    const body = el('div', 'md-form')
    const errorBox = el('div')
    box.body.append(body, errorBox)
    const cellIndex = name => {
      const one = Number(detail?.mapping?.[name] ?? 0)
      return one >= 1 && one <= (detail?.columns?.length ?? 0) ? one - 1 : null
    }
    const issues = () => {
      const out = []
      const date = cellIndex('date')
      if (date !== null && String(cells[date] ?? '').trim() === '') out.push('日期不能为空（日期列决定月份）')
      const operator = cellIndex('operatorName')
      if (operator !== null) {
        const value = String(cells[operator] ?? '').trim()
        if (value === '') out.push('负责人不能为空')
        else if (!operators().includes(value) && !(original !== null && String(original[operator] ?? '').trim() === value)) out.push('负责人必须是设置中的有效负责人')
      }
      return out
    }
    let save = () => {}
    const draw = () => {
      body.replaceChildren()
      if (detail === null) { body.append(el('p', 'md-hint', busy ? '正在读取行…' : '未读取行数据。')); return }
      body.append(el('p', 'md-hint', `${modeName === 'add' ? '以模板行结构新增（日期列决定月份）' : `行 ${detail.row.rowId} · 月份 ${detail.row.month}`} · 行版本 r${detail.revision}`))
      const grid = el('div', 'md-cellgrid')
      detail.columns.forEach((column, index) => {
        grid.append(field(`${columnLetter(column.index)} · ${column.name}`, textInput({ value: cells[index] ?? '', label: column.name, onInput: e => { cells[index] = e.target.value } })))
      })
      body.append(grid)
      const mapped = Object.entries(detail.mapping ?? {})
      body.append(el('p', 'md-hint', mapped.length === 0 ? '该行未记录字段映射。' : `映射：${mapped.map(([name, index]) => `${name}→${columnLetter(Number(index))}`).join('，')}`))
      const action = button(modeName === 'add' ? '提交新增' : '保存修改', () => void save(), { tone: 'primary', disabled: busy || saving })
      body.append(action)
    }
    save = async () => {
      if (detail === null || saving) return
      errorBox.replaceChildren()
      const problems = issues()
      if (problems.length > 0) { for (const problem of problems) errorBox.append(notice(problem, 'error')); return }
      saving = true; draw()
      const snapshot = detail.revision
      const outcome = modeName === 'edit'
        ? await write(() => client.write('PUT', `${BASE}/rows/${encodeURIComponent(detail.row.rowId)}`, { body: { revision: snapshot, cells } }), true)
        : await write(() => client.write('POST', `${BASE}/rows`, { body: { revision: snapshot, templateImportId: detail.row.importId, cells } }), true)
      saving = false
      if (!outcome.ok) { if (outcome.error) errorBox.append(notice(`${outcome.error.title}${outcome.error.detail ? `：${outcome.error.detail}` : ''}`, 'error')); draw(); return }
      box.close()
      flash = modeName === 'add' ? `已新增行（月份 ${outcome.value.month}）` : `已保存行（月份 ${outcome.value.month}）`
      await refreshAll()
    }
    void (async () => {
      busy = true; draw()
      try {
        const imports = rowsView()?.imports ?? []
        const templateImportId = imports[0]?.importId ?? null
        const targetRowId = modeName === 'add' ? templateRowId(templateImportId) : rowId
        if (targetRowId === null) { errorBox.append(notice('当前月份没有可用的导入模板行，请先导入 XLSX。', 'error')); return }
        const result = await scoped(scope, signal => client.readJson(`${BASE}/rows/${encodeURIComponent(targetRowId)}`, null, signal))
        if (result.skipped) return
        detail = result.value
        cells = [...(detail.cells ?? [])]
        original = modeName === 'add' ? null : [...cells]
        noteRevision(detail.revision)
      } catch (caught) {
        const viewError = failure(caught)
        if (viewError) errorBox.append(notice(`${viewError.title}${viewError.detail ? `：${viewError.detail}` : ''}`, 'error'))
      } finally { busy = false; draw() }
    })()
    box.footer.append(button('关闭', () => box.close()))
    box.show()
  }

  function askAssign(ids, hidden) {
    if (ids.length === 0) return
    let target = operators()[0] ?? ''
    const box = openDialog(dialog({ title: ids.length === 1 ? '改派该行' : `批量改派 ${ids.length} 行`, width: '640px' }))
    const info = el('div', 'md-form')
    info.append(el('p', '', `范围：${activeGroup ?? '—'} · ${month ?? '—'} · 精确 ${ids.length} 行`))
    if (hidden > 0) info.append(notice(`其中 ${hidden} 行被当前筛选隐藏，仍会被改派。`, 'warn'))
    info.append(field('目标负责人', selectBox({ options: operators().map(name => ({ value: name, label: name })), value: target, label: '目标负责人', onChange: value => { target = value } })))
    box.body.append(info)
    const error = el('div')
    box.body.append(error)
    box.footer.append(button('取消', () => box.close()))
    box.footer.append(button('确认改派', async () => {
      error.replaceChildren()
      if (target === '') { error.append(notice('请选择目标负责人', 'error')); return }
      const outcome = await write(rev => client.write('PATCH', `${BASE}/operators`, { body: { revision: rev, month, rowIds: ids, operatorName: target } }), true)
      if (!outcome.ok) { if (outcome.error) error.append(notice(outcome.error.title, 'error')); return }
      box.close()
      selection = new Set()
      flash = `已改派 ${outcome.value.changedRows} 行 → ${target}`
      await refreshAll()
    }, { tone: 'primary' }))
    box.show()
  }

  async function askDeleteRows(ids, hidden) {
    if (ids.length === 0) return
    const ok = await confirmBox({ title: `删除 ${ids.length} 行`, lines: [`月份 ${month ?? '—'} · 分组 ${activeGroup ?? '—'} · 精确 ${ids.length} 行`, '删除后分配行不可恢复；原始导入包保留。', ...(hidden > 0 ? [`其中 ${hidden} 行被筛选隐藏，仍会被删除。`] : [])], label: `删除 ${ids.length} 行`, danger: true })
    if (!ok) return
    const outcome = await write(rev => client.write('DELETE', `${BASE}/rows`, { body: { revision: rev, month, rowIds: ids } }))
    if (!outcome.ok) return
    selection = new Set()
    flash = `已删除 ${outcome.value.deletedRows} 行（${month}）`
    await refreshAll()
  }

  async function askDeleteMonth() {
    const info = monthInfo()
    if (info === null) return
    const ok = await confirmBox({ title: `删除月份 ${info.month}`, lines: [`将删除 ${info.month} 的 ${info.rowCount} 行分配记录（分组 ${activeGroup ?? '—'}）。`, '原始导入包与审计记录保留。', '该操作不可撤销。'], label: `删除 ${info.month}`, danger: true, requireText: info.month })
    if (!ok) return
    const outcome = await write(rev => client.write('DELETE', `${BASE}/months/${encodeURIComponent(info.month)}`, { query: { revision: rev } }))
    if (!outcome.ok) return
    flash = `已删除月份 ${info.month}（${outcome.value.deletedRows} 行）`
    month = null
    selection = new Set()
    await refreshAll()
  }
  // ---------------------------------------------------------------- render
  function toolbar() {
    const bar = el('div', 'md-toolbar md-toolbar--wrap')
    const locked = writing || exporting
    bar.append(field('月份', selectBox({ options: monthList().map(item => ({ value: item.month, label: `${item.month} · ${item.rowCount} 行` })), value: month ?? '', disabled: locked || monthList().length === 0, placeholder: '无月份', label: '月份', onChange: value => { if (value === month) return; month = value; selection = new Set(); pageIndex = 1; persist(); void loadRows() } }), 'md-field--tight'))
    bar.append(button('删除本月', () => void askDeleteMonth(), { tone: 'danger', disabled: locked || locksWrites() || month === null }))
    bar.append(field('负责人', selectBox({ options: [{ value: '', label: '全部' }, { value: UNASSIGNED, label: '未分配' }, ...distinct(allRows(), row => row.operatorName).map(name => ({ value: name, label: name }))], value: filter.operator, disabled: rowsView() === null, label: '负责人', onChange: value => { filter.operator = value; pageIndex = 1; persist(); render() } })))
    bar.append(field('店铺', selectBox({ options: [{ value: '', label: '全部' }, ...distinct(allRows(), row => row.shop).map(name => ({ value: name, label: name }))], value: filter.shop, disabled: rowsView() === null, label: '店铺', onChange: value => { filter.shop = value; pageIndex = 1; persist(); render() } })))
    bar.append(field('站点', selectBox({ options: [{ value: '', label: '全部' }, ...distinct(allRows(), row => row.site).map(name => ({ value: name, label: name }))], value: filter.site, disabled: rowsView() === null, label: '站点', onChange: value => { filter.site = value; pageIndex = 1; persist(); render() } })))
    bar.append(field('上月状态', selectBox({ options: [{ value: '', label: '全部' }, ...Object.entries(PREV_LABEL).map(([value, label]) => ({ value, label }))], value: filter.previous, disabled: rowsView() === null, label: '上月状态', onChange: value => { filter.previous = value; pageIndex = 1; persist(); render() } })))
    bar.append(field('文本', textInput({ value: filter.text, placeholder: '序号 / SKU / ASIN / 店铺 / 负责人', label: '文本', onInput: e => { filter.text = e.target.value } }), 'md-field--lg'))
    bar.append(button('筛选', () => { pageIndex = 1; persist(); render() }, { tone: 'primary' }))
    bar.append(checkbox(`只看异常（${groups().filter(group => group.anomaly).length} 组）`, anomalies, on => { anomalies = on; pageIndex = 1; persist(); render() }))
    if (filterActive(filter) || anomalies) bar.append(button('重置筛选', () => { filter = { operator: '', shop: '', site: '', previous: '', text: '' }; anomalies = false; pageIndex = 1; persist(); render() }))
    return bar
  }

  function noticesArea() {
    const box = el('div', 'md-notices')
    if (needsReload) {
      box.append(el('div', 'md-notice md-notice--error', `${needsReload.title}${needsReload.detail ? `：${needsReload.detail}` : ''}`))
      box.append(button('重新读取数据', () => reload()))
    }
    if (writeError && writeError !== needsReload) box.append(el('div', 'md-notice md-notice--error', `${writeError.title}${writeError.detail ? `：${writeError.detail}` : ''}`))
    if (flash) box.append(el('div', 'md-notice md-notice--ok', flash))
    if (pendingOperators().length > 0) box.append(el('div', 'md-notice md-notice--warn', `有 ${pendingOperators().length} 个新发现负责人待确认：${pendingOperators().join('、')}`))
    if (settings !== null && months !== null && settings.targetGroup !== months.targetGroup) box.append(el('div', 'md-notice md-notice--warn', '设置分组与月份分组不一致，请刷新核对。'))
    return box
  }

  function summary() {
    const viewRows = rowsView()
    if (viewRows === null) return el('div')
    const box = el('section', 'md-summary')
    const facts = el('dl', 'md-kv md-kv--row')
    for (const [label, value] of [['分组', viewRows.targetGroup], ['月份', viewRows.month], ['行数', viewRows.totalRows], ['上月', viewRows.previousMonth ?? '无'], ['异常组', groups().filter(group => group.anomaly).length]]) {
      const wrap = el('div'); wrap.append(el('dt', '', label), el('dd', '', String(value))); facts.append(wrap)
    }
    box.append(facts)
    const actions = el('div', 'md-inline')
    const imports = viewRows.imports ?? []
    actions.append(button('新增行', () => openRowEditor('add', null), { disabled: writing || locksWrites() || imports.length === 0, title: imports.length === 0 ? '当前月份没有导入模板' : '' }))
    if (rowsLoading) actions.append(el('span', 'md-hint', '正在刷新…'))
    box.append(actions)
    return box
  }

  function selectionBar() {
    const box = el('div', 'md-toolbar md-toolbar--wrap md-selection')
    const visible = view()
    box.append(el('span', '', `已选 ${selection.size} 行（匹配 ${visibleRowCount(visible)} 行 / ${visible.length} 组）`))
    if (hiddenSelected() > 0) box.append(chip(`其中 ${hiddenSelected()} 行被筛选隐藏`, 'warn'))
    box.append(button('选择全部匹配', () => { selection = setIds(selection, visibleRowIds(visible), true); render() }, { disabled: writing || visible.length === 0 }))
    const sites = distinct(visible.flatMap(entry => entry.rows), row => row.site)
    if (sites.length > 0) box.append(field('按站点选择', selectBox({ options: sites.map(site => ({ value: site, label: site })), value: '', placeholder: '选择站点', label: '按站点选择', onChange: site => { if (!site) return; const ids = visible.flatMap(entry => entry.rows.filter(row => String(row.site ?? '').trim() === site).map(row => row.rowId)); selection = setIds(selection, ids, true); render() } })))
    box.append(button('清空选择', () => { selection = new Set(); render() }, { disabled: selection.size === 0 }))
    box.append(button('批量改派', () => askAssign([...selection], hiddenSelected()), { tone: 'primary', disabled: writing || locksWrites() || selection.size === 0 }))
    box.append(button('删除所选', () => void askDeleteRows([...selection], hiddenSelected()), { tone: 'danger', disabled: writing || locksWrites() || selection.size === 0 }))
    return box
  }

  function tableArea() {
    if (rowsView() === null) return el('div')
    if (view().length === 0) return empty(filterActive(filter) || anomalies ? '当前筛选没有匹配行' : '该月份还没有分配行', filterActive(filter) || anomalies ? '请调整筛选或重置。' : '请先导入 XLSX。')
    const out = []
    for (const entry of pageEntries()) {
      if (entry.group.multi) out.push({ cls: 'md-grouprow', cells: [`组 ${entry.group.key}`, `${entry.rows.length}/${entry.group.rows.length} 行 · 负责人 ${entry.group.operators.join('、') || '未分配'}${entry.group.anomaly ? ' · 异常' : ''}`, '', '', '', '', '', '', ''] })
      for (const row of entry.rows) {
        const check = el('input')
        check.type = 'checkbox'
        check.checked = selection.has(row.rowId)
        check.setAttribute('aria-label', `选择行 ${row.rowId}`)
        check.disabled = writing
        check.addEventListener('change', () => { selection = setIds(selection, [row.rowId], check.checked); render() })
        const prev = el('div', 'md-stack')
        prev.append(el('span', '', PREV_LABEL[row.previousStatus] ?? row.previousStatus))
        if (row.previousOperator) prev.append(el('span', 'md-hint', `上月 ${row.previousOperator}`))
        if ((row.previousCandidates ?? []).length > 0) prev.append(el('span', 'md-hint', `候选 ${row.previousCandidates.join('、')}`))
        const flags = el('div', 'md-stack')
        if (row.skuConflict) flags.append(chip('SKU 冲突', 'warn'))
        if (row.asinConflict) flags.append(chip('ASIN 冲突', 'warn'))
        if (!row.skuConflict && !row.asinConflict) flags.append(el('span', 'md-hint', '无冲突'))
        const actions = el('div', 'md-inline')
        actions.append(button('改派', () => askAssign([row.rowId], 0), { tone: 'ghost', disabled: writing || locksWrites() }))
        actions.append(button('编辑', () => openRowEditor('edit', row.rowId), { tone: 'ghost', disabled: writing || locksWrites() }))
        actions.append(button('删除', () => void askDeleteRows([row.rowId], 0), { tone: 'ghost', disabled: writing || locksWrites() }))
        out.push({ cells: [check, [row.sequence || '—', el('span', 'md-hint', row.rowId.slice(0, 10))], `${row.sku || '—'} / ${row.asin || '—'}${row.parentAsin ? ` / 父 ${row.parentAsin}` : ''}`, `${row.shop || '—'} · ${row.site || '—'}`, row.operatorName || '未分配', row.operatorGroup || '—', prev, flags, actions], cls: rowAnomaly(row, mode) ? 'md-row--anomaly' : '' })
      }
    }
    const wrap = el('div')
    wrap.append(tableNode(['选择', '序号', 'SKU / ASIN', '店铺 · 站点', '负责人', '分组', '上月状态', '冲突', '操作'], out, { label: '分配行' }))
    const pageCount = pages().length
    const footer = el('div', 'md-pager')
    footer.append(el('span', 'md-hint', `本页 ${visibleRowCount(pageEntries())} 行 · 第 ${pageNo()} / ${pageCount} 页 · 整组分页（每页至少 ${pageRows} 行）`))
    const ctl = el('span', 'md-pager__ctl')
    ctl.append(button('上一页', () => { pageIndex = Math.max(1, pageNo() - 1); persist(); render() }, { disabled: pageNo() <= 1 }))
    ctl.append(button('下一页', () => { pageIndex = Math.min(pageCount, pageNo() + 1); persist(); render() }, { disabled: pageNo() >= pageCount }))
    ctl.append(selectBox({ options: MODE_SIZES.map(n => ({ value: n, label: `每页 ${n}` })), value: pageRows, label: '每页行数', onChange: value => { pageRows = Number(value); pageIndex = 1; persist(); render() } }))
    footer.append(ctl)
    wrap.append(footer)
    return wrap
  }

  function reload() {
    closeAllDialogs()
    writeError = null
    void (async () => {
      await refreshAll()
      needsReload = null
      render()
    })()
  }

  function render() {
    if (host === null || scope === null || !scope.alive) return
    const page = el('div', 'md-page')
    const head = el('header', 'md-pagehead')
    const actions = el('div', 'md-inline')
    const locked = writing || exporting
    actions.append(button('导入 XLSX', () => openImport(), { tone: 'primary', disabled: locked || locksWrites() }))
    actions.append(button('导出原始文件', () => openExport(), { disabled: locked || monthList().length === 0 }))
    actions.append(button(`分配设置${pendingOperators().length > 0 ? `（${pendingOperators().length}）` : ''}`, () => openSettings(), { disabled: locked || settings === null }))
    actions.append(button('刷新', () => reload(), { disabled: locked }))
    head.append(el('h1', 'md-pagehead__title', '销售人员分配'), el('span', 'md-hint', `模块版本 r${revision ?? '—'} · 写入需版本校验与显式确认，失败不自动重试`), actions)
    page.append(head)
    const tabs = el('div', 'md-tabs')
    for (const name of MODES) tabs.append(button(MODE_LABEL[name], () => { if (mode === name) return; mode = name; pageIndex = 1; persist(); render() }, { tone: mode === name ? 'primary' : 'ghost', disabled: locked }))
    page.append(tabs)
    if (errorSettings || errorMonths) {
      const viewError = failure(errorSettings ?? errorMonths)
      if (viewError) {
        page.append(notice(`${viewError.title}${viewError.detail ? `：${viewError.detail}` : ''}`, 'error'), button('重试读取', () => void refreshAll()))
        host.replaceChildren(page)
        return
      }
    }
    if (months === null) { page.append(el('p', 'md-hint', '正在读取分配模块…')); host.replaceChildren(page); return }
    page.append(noticesArea(), toolbar())
    if (monthList().length === 0) {
      page.append(empty(`分组 ${months.targetGroup} 还没有导入月份`, '导入销售分配 XLSX 后才会出现分配行。'), button('导入 XLSX', () => openImport(), { tone: 'primary' }))
      host.replaceChildren(page)
      return
    }
    if (errorRows) {
      const viewError = failure(errorRows)
      if (viewError) page.append(notice(`${viewError.title}${viewError.detail ? `：${viewError.detail}` : ''}`, 'error'))
    }
    page.append(summary())
    if (rowsView() === null) {
      page.append(el('p', 'md-hint', rowsLoading ? `正在读取 ${month ?? ''} 的分配行…` : '尚未读取所选月份。'), button('读取所选月份', () => void loadRows()))
    } else {
      page.append(selectionBar(), tableArea())
    }
    host.replaceChildren(page)
  }

  function restore() {
    const saved = url.read()
    mode = MODES.includes(saved.mode) ? saved.mode : 'sequence'
    filter = { operator: saved.op ?? '', shop: saved.shop ?? '', site: saved.site ?? '', previous: saved.prev ?? '', text: saved.text ?? '' }
    anomalies = saved.anom === '1'
    pageRows = MODE_SIZES.includes(Number(saved.rows)) ? Number(saved.rows) : 100
    pageIndex = Math.max(1, Number(saved.page ?? 1) || 1)
    month = saved.month || null
  }

  return {
    enter() {
      if (scope !== null) return
      scope = createScope()
      host = el('div', 'md-host')
      main.append(host)
      restore()
      render()
      void (async () => {
        await refreshAll()
        persist()
        render()
      })()
    },
    stop() {
      if (scope === null) return
      scope.stop()
      scope = null
      rowsToken += 1
      closeAllDialogs()
      host?.remove()
      host = null
      settings = null; months = null; rows = null
      errorSettings = null; errorMonths = null; errorRows = null
      revision = null; activeGroup = null; month = null
      selection = new Set(); writing = false; exporting = false
      needsReload = null; writeError = null; flash = null; rowsLoading = false
    },
    // Optional page contract: the shell awaits canLeave() before stop() and before undoing a declined
    // hash/query change. Only in-flight work, an unconfirmed write and real dialog edits ask.
    async canLeave() {
      if (scope === null) return true
      if (writing || exporting) {
        return confirmBox({
          title: `${writing ? '写入' : '导出'}尚未结束，仍要离开？`,
          lines: [`${writing ? '写入请求' : '导出请求'}仍在进行中；离开后无法确认服务端结果，请重新进入后核对版本与行数据。`],
          label: '仍然离开', danger: true,
        })
      }
      if (needsReload !== null) {
        const unconfirmed = needsReload.kind === 'timeout' || needsReload.kind === 'network'
        return confirmBox({
          title: unconfirmed ? '上次写入结果未确认，仍要离开？' : '模块版本已变化，仍要离开？',
          lines: [needsReload.title, unconfirmed ? '离开后无法确认服务端是否已写入；请重新进入后先核对再写入。' : '需要重新读取后才能继续写入；离开后本页不再提示。'],
          label: '仍然离开', danger: true,
        })
      }
      const pending = leaveProbe?.() ?? null
      if (pending === null) return true
      return confirmBox({
        title: `离开页面并放弃未保存的${pending}？`,
        lines: [`${pending}有未保存的修改，离开后不会被保存。`],
        label: '放弃并离开', danger: true,
      })
    },
  }
}