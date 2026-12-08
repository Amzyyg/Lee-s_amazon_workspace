// 数据浏览 (/data). Allowlisted datasets only: catalog → metadata → schema → paginated preview. Re-query re-reads
// stored data and never starts a collection (AC-DAT-05, AC-COL-01). No SQL input exists.
import { $, button, chip, count, empty, field, input, mono, notice, panel, pager, pageSizes, select, table, text, time, waiting } from './ui.js'
import { query } from './api.js'
import { parseCatalog, parseDatasetItem, parsePreview, parseSchema } from './parse.js'

const layerLabels = [['all', '全部层'], ['raw', 'raw 原始'], ['core', 'core 核心'], ['mart', 'mart 汇总']]
const cellLabel = (cell) => cell.valueState === 'null' ? 'NULL'
  : cell.valueState === 'unknown' ? '未知'
    : cell.valueState === 'redacted' ? '不可见'
      : cell.valueState === 'emptyString' ? '（空字符串）'
        : cell.valueState === 'zero' ? `${cell.display}（零值）` : cell.display

export function createDataPage(main, read) {
  let catalog = null, catalogError = '', catalogBusy = false
  let selectedId = null, dataset = null, metaError = '', metaBusy = false
  let schema = null, schemaError = ''
  let preview = null, previewError = '', previewBusy = false
  let tab = 'schema', page = 1, pageSize = 50
  let searchText = '', layer = 'all'
  let inspecting = null
  let catalogCtrl = null, detailCtrl = null, previewCtrl = null
  let catalogRev = 0, detailRev = 0, previewRev = 0

  function stop() {
    catalogCtrl?.abort(); detailCtrl?.abort(); previewCtrl?.abort()
    catalogCtrl = detailCtrl = previewCtrl = null
    catalogRev += 1; detailRev += 1; previewRev += 1
    catalog = dataset = schema = preview = null
    main.replaceChildren()
  }

  async function loadCatalog() {
    const rev = ++catalogRev
    catalogCtrl?.abort(); catalogCtrl = new AbortController()
    catalogBusy = true; catalogError = ''; render()
    try {
      const raw = await read(`/api/data/datasets${query({ text: searchText || null, layer: layer === 'all' ? null : layer })}`, null, catalogCtrl.signal)
      if (rev !== catalogRev) return
      catalog = parseCatalog(raw, { text: searchText, layer })
    } catch (caught) {
      if (rev !== catalogRev || caught.name === 'AbortError') return
      catalogError = caught.message
    } finally {
      if (rev === catalogRev) { catalogBusy = false; render() }
    }
  }

  async function loadMeta(id) {
    const rev = ++detailRev
    detailCtrl?.abort(); detailCtrl = new AbortController()
    metaBusy = true; metaError = ''; schemaError = ''; schema = null; dataset = null; render()
    try {
      const raw = await read(`/api/data/datasets/${encodeURIComponent(id)}`, null, detailCtrl.signal)
      if (rev !== detailRev) return
      dataset = parseDatasetItem(raw, id)
    } catch (caught) {
      if (rev !== detailRev || caught.name === 'AbortError') return
      metaError = caught.message
    } finally {
      if (rev === detailRev) { metaBusy = false; render() }
    }
    try {
      const raw = await read(`/api/data/datasets/${encodeURIComponent(id)}/schema`, null, detailCtrl.signal)
      if (rev !== detailRev) return
      schema = parseSchema(raw, id)
    } catch (caught) {
      if (rev !== detailRev || caught.name === 'AbortError') return
      schemaError = caught.message
    } finally {
      if (rev === detailRev) render()
    }
  }

  async function loadPreview(id) {
    const rev = ++previewRev
    previewCtrl?.abort(); previewCtrl = new AbortController()
    previewBusy = true; previewError = ''; render()
    const request = { datasetId: id, page, pageSize }
    try {
      const raw = await read(`/api/data/datasets/${encodeURIComponent(id)}/preview${query({ page: request.page, pageSize: request.pageSize })}`, null, previewCtrl.signal)
      if (rev !== previewRev) return
      preview = parsePreview(raw, request)
    } catch (caught) {
      if (rev !== previewRev || caught.name === 'AbortError') return
      previewError = caught.message
    } finally {
      if (rev === previewRev) { previewBusy = false; render() }
    }
  }

  function open(id) {
    selectedId = id; tab = 'schema'; page = 1; inspecting = null; preview = null; previewError = ''
    render()
    loadMeta(id)
  }

  function requery() {
    loadCatalog()
    if (!selectedId) return
    loadMeta(selectedId)
    if (tab === 'preview') loadPreview(selectedId)
  }

  function filters() {
    const form = $('form', 'filters')
    const search = input(searchText, 'search')
    search.placeholder = '数据集名、ID 或说明'
    const layerSelect = select(layerLabels, layer)
    const submit = $('button', 'btn primary', '读取目录')
    submit.type = 'submit'
    submit.disabled = catalogBusy
    form.append(field('搜索', search), field('层级', layerSelect), submit)
    form.addEventListener('submit', (event) => { event.preventDefault(); searchText = search.value.trim(); layer = layerSelect.value; loadCatalog() })
    return form
  }

  function catalogList() {
    const box = panel('数据集目录', `${count(catalog?.rows.length ?? null)} 个白名单数据集`)
    box.body.append(filters())
    if (catalogError) box.body.append(notice(catalogError, true), button('重试目录', loadCatalog))
    if (!catalog && !catalogError) box.body.append(waiting('正在读取数据集目录…'))
    if (catalog && catalog.rows.length === 0) box.body.append(empty('该条件下没有数据集；不代表没有数据表。'))
    if (catalog) {
      const list = $('div', 'adm-list')
      for (const row of catalog.rows) {
        const item = $('button', `adm-list__item${row.datasetId === selectedId ? ' is-current' : ''}`)
        item.type = 'button'
        const head = $('span', 'adm-list__head')
        head.append($('strong', '', row.displayName), chip(row.layer, row.layer === 'raw' ? 'info' : row.layer === 'core' ? 'ok' : 'muted'))
        if (row.isProtected) head.append(chip('受保护', 'warn'))
        item.append(head, $('code', 'adm-mono', row.datasetId))
        item.append($('span', 'hint', `排序 ${text(row.recordOrderingRule)} · 截至 ${time(row.freshnessAsOf)}`))
        item.addEventListener('click', () => open(row.datasetId))
        list.append(item)
      }
      box.body.append(list)
    }
    return box
  }

  function inspectorPanel() {
    const box = panel('单元格检查', `${inspecting.field} · ${inspecting.cell.valueState}`)
    box.body.append(
      $('p', 'subtitle', `显示：${inspecting.cell.display}`),
      $('p', 'subtitle', `完整值：${inspecting.cell.fullValue === null ? `（无，状态 ${inspecting.cell.valueState}）` : inspecting.cell.fullValue}`),
      $('p', 'hint', `声明长度：${inspecting.cell.length === null ? '未知' : inspecting.cell.length} · JSON：${inspecting.cell.isJson ? '是' : '否'}`),
      button('关闭检查', () => { inspecting = null; render() }),
    )
    return box.node
  }

  function previewTable() {
    const wrap = $('div', 'scroll adm-grid-scroll')
    const grid = $('table', 'metrics-table adm-grid')
    const head = $('tr')
    for (const name of preview.fields) { const th = $('th'); th.append($('span', 'adm-grid__label', name)); head.append(th) }
    const thead = $('thead'); thead.append(head)
    const tbody = $('tbody')
    for (const row of preview.rows) {
      const tr = $('tr')
      for (const name of preview.fields) {
        const td = $('td'), cell = row[name]
        if (!cell) td.append($('span', 'hint', '字段缺失'))
        else {
          const target = $('button', 'adm-cell')
          target.type = 'button'
          target.append($('span', '', cellLabel(cell)))
          if (cell.isJson) target.append(chip('JSON', 'info'))
          if (cell.fullValue !== null) target.title = cell.fullValue
          target.addEventListener('click', () => { inspecting = { field: name, cell }; render() })
          td.append(target)
        }
        tr.append(td)
      }
      tbody.append(tr)
    }
    grid.append(thead, tbody)
    wrap.append(grid)
    return wrap
  }

  function detail() {
    if (!selectedId) {
      const box = panel('数据集详情')
      box.body.append(empty('请选择左侧数据集；页面不会自动预览未经选择的数据集。'))
      return box
    }
    const box = panel(dataset?.displayName || selectedId, '按 ID 读取元数据，避免目录搜索隐藏保护标记')
    box.body.append(
      $('p', 'subtitle', `数据集 ${selectedId}`),
      $('p', 'hint', `排序规则：${text(preview?.recordOrderingRule ?? dataset?.recordOrderingRule)} · 行数估计：${count(dataset?.rowCountEstimate ?? null)} · 截至：${time(dataset?.freshnessAsOf)}`),
    )
    if (dataset?.description) box.body.append($('p', 'hint', dataset.description))
    box.body.append(button('重新读取（只读，不触发采集）', requery))
    if (metaBusy && !dataset) box.body.append(waiting('正在读取数据集元数据…'))
    if (metaError) box.body.append(notice(metaError, true), button('重试元数据', () => loadMeta(selectedId)))
    if (dataset?.isProtected) box.body.append(notice(`受保护数据集：${text(dataset.protectionReason)}`, false))
    if (!dataset && !metaError && !metaBusy) box.body.append(notice('数据集元数据不可用：保护、排序与新鲜度视为未知，不臆测。', false))
    const tabs = $('div', 'seg')
    for (const [key, label] of [['schema', '结构'], ['preview', '预览']]) {
      const node = button(label, () => { tab = key; if (key === 'preview') loadPreview(selectedId); else render() })
      node.setAttribute('aria-pressed', String(tab === key))
      tabs.append(node)
    }
    box.body.append(tabs)
    if (tab === 'schema') {
      if (schemaError) box.body.append(notice(schemaError, true), button('重试结构', () => loadMeta(selectedId)))
      else if (!schema) box.body.append(waiting('正在读取字段结构…'))
      else if (schema.rows.length === 0) box.body.append(empty('该数据集没有登记字段。'))
      else box.body.append(table(['字段', '类型', '可空', '脱敏', '说明'], schema.rows.map((row) => [mono(row.fieldName), row.dataType, row.nullable ? '是' : '否', row.isRedacted ? chip('脱敏', 'warn') : '否', text(row.explanation)])))
    } else if (previewError) box.body.append(notice(previewError, true), button('重试预览', () => loadPreview(selectedId)))
    else if (!preview) box.body.append(waiting(previewBusy ? '正在读取预览行…' : '尚未读取预览。'))
    else {
      if (preview.warnings.length) box.body.append(notice(preview.warnings.join(' '), false))
      if (preview.rows.length === 0) box.body.append(empty('该页没有记录；预览不是业务报表总数。'))
      else box.body.append(previewTable())
      if (inspecting) box.body.append(inspectorPanel())
      box.body.append(pager({
        page, pageSize, count: preview.count, rowsOnPage: preview.rows.length,
        onPage: (next) => { if (next < 1) return; page = next; loadPreview(selectedId) },
        onSize: (size) => { if (!pageSizes.includes(size)) return; pageSize = size; page = 1; if (preview) loadPreview(selectedId) },
      }))
    }
    return box
  }

  function render() {
    main.replaceChildren()
    const split = $('div', 'adm-split')
    split.append(catalogList().node, detail().node)
    main.append(split)
  }

  return {
    enter() {
      catalog = null; dataset = null; schema = null; preview = null; selectedId = null; inspecting = null
      catalogError = metaError = schemaError = previewError = ''
      catalogBusy = metaBusy = previewBusy = false
      tab = 'schema'; page = 1
      render()
      loadCatalog()
    },
    stop,
  }
}
