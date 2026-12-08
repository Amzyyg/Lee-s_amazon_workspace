// Domestic transit stock (国内仓库存): one published snapshot, two independent views over the same filters.
// Contract: frontend/src/api/domesticInventory.ts + types/domesticInventory.ts. Read-only; the contract has no row
// endpoint, so a deep-linked row that is not on the loaded page is reported instead of being fetched elsewhere.
import { el, button, chip, note, root, card, seg, num, count, text, table, pager, field, optionControl, selected, setNote, saveUrl, params, provenance, scopes, detailDrawer } from './shared.js'
import { whitelisted, checkEcho, gatedColumns } from './contract.js'

const HASH = 'domestic'
const VIEWS = ['sku', 'warehouse']
const PRESENCE = [['all', '全部'], ['hasStock', '有库存'], ['zeroOrMissing', '零或缺失']]
const QUANTITIES = [
  ['availableQuantity', '可用'], ['inboundQuantity', '在途'], ['reservedQuantity', '预留'],
  ['reservedFCTransfer', '调拨预留'], ['erpInboundWorking', 'ERP入库处理中'], ['erpInboundWaitShipped', 'ERP待发运'],
  ['inventoryQuantity', '库存'], ['defectiveQuantity', '不良品'],
]
const IDENTITY_KEYS = ['sourceAccount', 'warehouseId', 'sku', 'msku', 'asin', 'fnsku', 'productName', 'imageUrl', 'brandName', 'categoryCode', 'categoryName', 'categoryMatched', 'categoryState', 'ownerId', 'ownerName', 'productState', 'unit', 'warehouseName', 'warehouseCountry', 'owner']
const ALL_KEYS = new Set([...QUANTITIES.map(([key]) => key), ...IDENTITY_KEYS])

export function defaultQuery(pageSize = 50) {
  return { text: '', warehouseIds: [], categoryIds: [], ownerIds: [], stockPresence: 'all', sort: null, page: 1, pageSize }
}

export function domesticBody(q) {
  return {
    exactIdentity: { sourceAccount: null, warehouseId: null, sku: null, msku: null, asin: null, fnsku: null },
    sourceAccount: null,
    warehouseIds: [...q.warehouseIds],
    categoryIds: [...q.categoryIds],
    ownerIds: [...q.ownerIds],
    text: q.text,
    stockPresence: q.stockPresence,
    sort: q.sort,
    page: q.page,
    pageSize: q.pageSize,
  }
}



export function createDomestic(main, read) {
  let active = false
  let view = 'sku'
  let applied = defaultQuery()
  let draft = structuredClone(applied)
  let options = null
  let optionError = ''
  let data = null
  let error = ''
  let request = null
  let revision = 0
  let drawer = null
  let expanded = new Set()
  let rowKey = ''
  let rowNotice = ''

  const fields = () => (view === 'sku' ? options?.skuSortableFields || [] : options?.sortableFields || [])
  const visible = (gate, key) => !gate || gate.has(key)
  let gate = null

  function stop() {
    active = false
    request?.abort()
    revision++
    closeDrawer(false)
  }

  function closeDrawer(save = true) {
    if (drawer) {
      drawer.onClose = null
      drawer.close()
      drawer = null
    }
    if (rowKey) {
      rowKey = ''
      if (save && active) writeUrl()
    }
  }

  function writeUrl(push = false) {
    saveUrl(HASH, {
      'dm.view': view === 'sku' ? '' : 'warehouse',
      'dm.q': applied.text,
      'dm.wh': applied.warehouseIds.join(','),
      'dm.cat': applied.categoryIds.join(','),
      'dm.owner': applied.ownerIds.join(','),
      'dm.stock': applied.stockPresence === 'all' ? '' : applied.stockPresence,
      'dm.sort': applied.sort ? applied.sort.field : '',
      'dm.dir': applied.sort ? applied.sort.direction : '',
      'dm.page': applied.page > 1 ? String(applied.page) : '',
      'dm.size': applied.pageSize !== 50 ? String(applied.pageSize) : '',
      'dm.row': rowKey,
    }, { push })
  }

  function restore() {
    const search = params()
    const list = key => (search.get(key) || '').split(',').map(value => value.trim()).filter(Boolean)
    view = VIEWS.includes(search.get('dm.view')) ? search.get('dm.view') : 'sku'
    applied = {
      ...defaultQuery(),
      text: search.get('dm.q') || '',
      warehouseIds: list('dm.wh'),
      categoryIds: list('dm.cat'),
      ownerIds: list('dm.owner'),
      stockPresence: PRESENCE.some(([value]) => value === search.get('dm.stock')) ? search.get('dm.stock') : 'all',
      page: Math.max(1, Number(search.get('dm.page')) || 1),
      pageSize: [10, 25, 50, 100, 200].includes(Number(search.get('dm.size'))) ? Number(search.get('dm.size')) : 50,
    }
    const field = search.get('dm.sort')
    applied.sort = field ? { field, direction: search.get('dm.dir') === 'asc' ? 'asc' : 'desc' } : null
    rowKey = search.get('dm.row') || ''
    draft = structuredClone(applied)
  }

  async function loadOptions(force = false) {
    if (options && !force) return
    optionError = ''
    try {
      const raw = await read('/api/inventory/domestic/options', null)
      options = {
        asOf: raw?.asOf ?? null,
        warehouses: raw?.warehouses || { state: 'unavailable', options: [], unavailableReason: '选项未返回' },
        owners: raw?.owners || { state: 'unavailable', options: [], unavailableReason: '选项未返回' },
        categories: raw?.categories || { state: 'unavailable', options: [], unavailableReason: '选项未返回' },
        columns: raw?.columns || [],
        sortableFields: raw?.sortableFields || [],
        skuSortableFields: raw?.skuSortableFields || [],
        capabilities: raw?.capabilities || [],
        paging: raw?.paging || { sizes: [25, 50, 100], defaultSize: 50 },
      }
      applied.sort = whitelisted(applied.sort, fields())
      draft.sort = applied.sort
    } catch (issue) {
      optionError = issue.message
    }
    if (active) load()
  }

  async function load() {
    if (!active) return
    const id = ++revision
    request?.abort()
    request = new AbortController()
    data = null
    error = ''
    rowNotice = ''
    const query = { ...structuredClone(applied), sort: whitelisted(applied.sort, fields()) }
    applied.sort = query.sort
    const payload = domesticBody(query)
    writeUrl()
    render()
    try {
      const raw = await read(view === 'sku' ? '/api/inventory/domestic/skus' : '/api/inventory/domestic/query', payload, request.signal)
      if (id !== revision || !active) return
      checkEcho(raw?.queryEcho, payload, ['text', 'warehouseIds', 'categoryIds', 'ownerIds', 'stockPresence', 'page', 'pageSize'])
      if (!Array.isArray(raw?.rows)) throw new Error('响应缺少 rows，未渲染')
      data = {
        rows: raw.rows,
        count: raw.count ?? null,
        page: raw.page ?? payload.page,
        pageSize: raw.pageSize ?? payload.pageSize,
        completeness: raw.completeness || 'unavailable',
        unavailableReason: raw.unavailableReason || null,
        warnings: raw.warnings || [],
        asOf: raw.asOf || null,
        grain: raw.grain || null,
        source: raw.source || null,
        coverage: raw.coverage || null,
        queryEcho: raw.queryEcho,
        dataVersion: raw.dataVersion || null,
        batchIds: raw.batchIds || [],
        columns: raw.columns || [],
      }
      render()
      if (rowKey) deepLinkRow(rowKey)
    } catch (issue) {
      if (id !== revision || issue.name === 'AbortError') return
      error = issue.message
      render()
    }
  }

  function categoryLabel(option) {
    let level = 0
    let current = option
    const seen = new Set([option.id])
    while (current?.parentCode && level < 8) {
      const parent = (options?.categories?.options || []).find(entry => entry.id === current.parentCode)
      if (!parent || seen.has(parent.id)) break
      seen.add(parent.id)
      current = parent
      level++
    }
    const state = option.state && option.state !== 'Active' ? ` · ${option.state}` : ''
    return `${'　'.repeat(level)}${option.label}${state}`
  }

  function dirty() {
    return JSON.stringify(applied) !== JSON.stringify(draft)
  }

  function filterForm() {
    const form = el('form', 'inv-filters')
    const info = el('span', 'inv-hint', dirty() ? '筛选尚未应用' : '')
    const refreshInfo = () => { info.textContent = dirty() ? '筛选尚未应用' : '' }
    const textInput = el('input')
    textInput.value = draft.text
    textInput.placeholder = 'SKU / MSKU / ASIN / 商品名'
    textInput.addEventListener('input', () => { draft.text = textInput.value; refreshInfo() })
    const warehouses = optionControl(options?.warehouses, draft.warehouseIds)
    warehouses.addEventListener('change', () => { draft.warehouseIds = selected(warehouses); refreshInfo() })
    const owners = optionControl(options?.owners, draft.ownerIds)
    owners.addEventListener('change', () => { draft.ownerIds = selected(owners); refreshInfo() })
    const categorySet = options?.categories
    const capability = (options?.capabilities || []).find(entry => entry.key === 'category')
    const categoryBlocked = capability ? !capability.available : categorySet?.state !== 'available'
    const categories = el('select')
    categories.multiple = true
    categories.size = 4
    for (const option of categorySet?.options || []) {
      const node = el('option', '', categoryLabel(option))
      node.value = option.id
      categories.append(node)
    }
    for (const id of draft.categoryIds) {
      if (![...categories.options].some(option => option.value === id)) {
        const node = el('option', '', `${id}（当前选项未返回）`)
        node.value = id
        categories.append(node)
      }
    }
    for (const option of [...categories.options]) option.selected = draft.categoryIds.includes(option.value)
    categories.disabled = categoryBlocked
    categories.addEventListener('change', () => { draft.categoryIds = selected(categories); refreshInfo() })
    const presence = seg(PRESENCE, draft.stockPresence, value => { draft.stockPresence = value; refreshInfo() }, '库存存在性')
    const apply = el('button', 'btn primary', '应用查询')
    apply.type = 'submit'
    form.append(
      seg([['sku', '按 SKU 汇总'], ['warehouse', '按仓库行']], view, switchView, '视图'),
      field('文本', textInput),
      field('仓库（多选；不选为全部）', warehouses),
      field('商品负责人（多选）', owners),
      field('分类（多选）', categories, categoryBlocked ? `分类不可用${capability?.unavailableReason ? `：${capability.unavailableReason}` : ''}` : '层级来自服务端选项'),
      field('库存存在性', presence),
      apply,
      button('放弃改动', () => { draft = structuredClone(applied); render() }),
      button('重置草稿', () => { draft = defaultQuery(applied.pageSize); render() }),
      info,
    )
    form.addEventListener('submit', event => {
      event.preventDefault()
      applied = { ...structuredClone(draft), page: 1 }
      applied.sort = whitelisted(applied.sort, fields())
      load()
    })
    form.addEventListener('keydown', event => {
      if (event.ctrlKey && event.key === 'Enter') {
        event.preventDefault()
        form.requestSubmit()
      }
    })
    return form
  }

  function switchView(next) {
    if (next === view) return
    view = next
    applied = { ...applied, page: 1, sort: null }
    draft = { ...draft, page: 1, sort: null }
    expanded = new Set()
    closeDrawer(false)
    load()
  }

  function sortColumn(key, label, textual = false) {
    if (!fields().includes(key)) return { label }
    const direction = applied.sort?.field === key ? applied.sort.direction : null
    return {
      label,
      active: direction !== null,
      dir: direction,
      onSort: () => {
        const first = textual ? 'asc' : 'desc'
        const next = direction === null ? { field: key, direction: first } : direction === first ? { field: key, direction: first === 'asc' ? 'desc' : 'asc' } : null
        applied = { ...applied, sort: next, page: 1 }
        draft = { ...draft, sort: next, page: 1 }
        load()
      },
    }
  }

  function imageCell(url) {
    const box = el('div', 'inv-thumb')
    if (url) {
      const image = el('img')
      image.setAttribute('src', url)
      image.setAttribute('alt', '')
      image.setAttribute('loading', 'lazy')
      image.setAttribute('referrerpolicy', 'no-referrer')
      box.append(image)
    } else box.append(el('span', 'inv-hint', '无图'))
    return box
  }

  function productCell(identity) {
    const box = el('div', 'inv-product')
    box.append(el('span', '', text(identity?.productName)))
    if (identity?.brandName) box.append(el('small', 'inv-hint', identity.brandName))
    return box
  }

  function categoryCell(identity) {
    const box = el('div', 'inv-product')
    box.append(el('span', '', identity?.categoryName || identity?.categoryCode || '未分类'))
    if (identity?.categoryMatched === false) box.append(chip('字典未匹配', 'warn'))
    return box
  }

  function amountCell(value) {
    return el('span', 'inv-num', num(value, 4))
  }

  function rowColumns() {
    const columns = [sortColumn('image', '图片'), sortColumn('productName', '商品名称', true)]
    if (visible(gate, 'sku')) columns.push(sortColumn('sku', 'SKU', true))
    if (visible(gate, 'asin')) columns.push(sortColumn('asin', 'ASIN', true))
    if (visible(gate, 'msku')) columns.push(sortColumn('msku', 'MSKU', true))
    if (visible(gate, 'fnsku')) columns.push(sortColumn('fnsku', 'FNSKU', true))
    if (visible(gate, 'warehouseName')) columns.push(sortColumn('warehouseName', '仓库', true))
    if (view === 'sku') columns.push({ label: '单位' })
    for (const [key, label] of QUANTITIES) if (visible(gate, key)) columns.push(sortColumn(key, label))
    columns.push({ label: '分类' }, sortColumn('owner', '负责人', true), { label: '商品状态' }, { label: '来源创建时间' }, { label: '来源更新时间' })
    return columns
  }

  function identityCells(identity) {
    const values = [imageCell(identity?.imageUrl), productCell(identity)]
    if (visible(gate, 'sku')) values.push(text(identity?.sku))
    if (visible(gate, 'asin')) values.push(text(identity?.asin))
    if (visible(gate, 'msku')) values.push(text(identity?.msku))
    if (visible(gate, 'fnsku')) values.push(text(identity?.fnsku))
    if (visible(gate, 'warehouseName')) values.push(el('span', 'inv-wrap', `${identity?.warehouseName || '未知'}${identity?.warehouseId ? ` (${identity.warehouseId})` : ''}`))
    return values
  }

  function rowValues(row) {
    const identity = row.identity || {}
    const quantities = row.quantities || {}
    const values = identityCells(identity)
    if (view === 'sku') values.push(text(identity.unit))
    for (const [key] of QUANTITIES) if (visible(gate, key)) values.push(amountCell(quantities[key]))
    values.push(categoryCell(identity), text(identity.ownerName), text(identity.productState), text(row.sourceCreatedAt), text(row.sourceUpdatedAt))
    return values
  }

  function skuRows(groups) {
    const rows = []
    for (const group of groups) {
      const open = expanded.has(group.groupKey)
      const totals = group.totals || {}
      const first = identityCells({ productName: null, imageUrl: group.imageUrl })
      const toggle = button(`${open ? '▾' : '▸'} ${group.productName || '商品名称未知'}`, () => {
        if (open) expanded.delete(group.groupKey)
        else expanded.add(group.groupKey)
        render()
      }, 'inv-link')
      const product = el('div', 'inv-product')
      product.append(toggle)
      if (group.brandName) product.append(el('small', 'inv-hint', group.brandName))
      first[1] = product
      const row = [...first]
      if (visible(gate, 'sku')) row.push(text(group.sku))
      if (visible(gate, 'asin')) row.push(chip(`${count(group.warehouseCount)} 个仓库`, 'muted'))
      if (visible(gate, 'msku')) row.push('')
      if (visible(gate, 'fnsku')) row.push('')
      if (visible(gate, 'warehouseName')) row.push(el('span', 'inv-hint', '组内仓库见展开行'))
      row.push(group.unitConflict ? chip('单位冲突', 'bad') : text(group.unit))
      for (const [key] of QUANTITIES) {
        if (!visible(gate, key)) continue
        const total = totals[key]
        if (!total) row.push(el('span', 'inv-hint', '未发布'))
        else {
          const box = el('div', 'inv-total')
          box.append(amountCell(total.sum))
          box.append(el('small', 'inv-hint', `已报 ${count(total.reported)} · 缺 ${count(total.missing)}`))
          row.push(box)
        }
      }
      row.push('', '', '', '', '')
      rows.push(row)
      if (open) for (const warehouse of group.warehouses || []) rows.push(rowValues(warehouse))
    }
    return rows
  }

  function render() {
    if (!active) return
    const box = root()
    box.append(filterForm())
    if (optionError) box.append(note(optionError, 'error'), button('重试选项', () => loadOptions(true)))
    for (const set of [options?.warehouses, options?.owners]) {
      const entry = setNote(set)
      if (entry) box.append(entry)
    }
    if (options?.asOf) box.append(el('p', 'inv-hint', `选项截至 ${options.asOf}。国内仓为独立库存位置，不与 FBA 在途相加。`))
    if (error) {
      box.append(note(error, 'error'), button('重试', load))
      main.replaceChildren(box)
      return
    }
    if (!data) {
      box.append(el('div', 'inv-state', '正在读取国内仓已发布快照…'))
      main.replaceChildren(box)
      return
    }
    gate = gatedColumns(data.columns, ALL_KEYS)
    const status = [chip(`完整性 ${data.completeness}`, data.completeness === 'complete' ? 'ok' : data.completeness === 'partial' ? 'warn' : 'bad')]
    if (data.asOf) status.push(chip(`快照 ${data.asOf}`, 'muted'))
    if (data.dataVersion) status.push(chip(`数据版本 ${data.dataVersion}`, 'muted'))
    if (data.batchIds.length) status.push(chip(`批次 ${data.batchIds.length} 个`, 'muted'))
    box.append(scopes(status))
    if (data.completeness === 'unavailable') box.append(note(`快照不可用${data.unavailableReason ? `：${data.unavailableReason}` : ''}；这不等于零库存。`, 'error'))
    if (data.completeness === 'partial') box.append(note('部分覆盖：未返回的行不当作 0。'))
    for (const warning of data.warnings) box.append(note(warning))
    box.append(provenance(
      { source: data.source, grain: data.grain, asOf: data.asOf, completeness: data.completeness, coverage: data.coverage, dataVersion: data.dataVersion, batchIds: data.batchIds, columns: data.columns, queryEcho: data.queryEcho },
      [`视图：${view === 'sku' ? '按 SKU 汇总（仓库为子行）' : '按仓库行'}`, '八个余额是源字段的独立发布值：不衍生、不相加，也不复用 FBA 口径。'],
      '来源与已应用条件',
    ))
    const next = change => {
      applied = { ...applied, page: change.page, pageSize: change.pageSize }
      draft = { ...draft, page: change.page, pageSize: change.pageSize }
      load()
    }
    if (view === 'sku') {
      const box1 = card('SKU 汇总', `${count(data.count)} 组`)
      box1.body.append(table(rowColumns(), skuRows(data.rows), { empty: '当前范围没有 SKU 组；不代表库存为零' }))
      box1.body.append(pager({ page: data.page, pageSize: data.pageSize, count: data.count, rows: data.rows.length }, next, { sizes: options?.paging?.sizes }))
      box.append(box1.box)
      box.append(el('p', 'inv-hint', '组内合计只有在全部匹配仓库都发布该余额时才是完整值；“已报/缺”用于区分缺失与 0。展开组可看到该 SKU 的每个仓库行。'))
    } else {
      const box2 = card('仓库行', `${count(data.count)} 行`)
      box2.body.append(table(rowColumns(), data.rows.map(rowValues), {
        empty: '当前范围没有仓库行；不代表库存为零',
        onRow: index => openDrawer(data.rows[index]),
      }))
      box2.body.append(pager({ page: data.page, pageSize: data.pageSize, count: data.count, rows: data.rows.length }, next, { sizes: options?.paging?.sizes }))
      box.append(box2.box)
      box.append(el('p', 'inv-hint', '点击行查看该行全部已发布字段。本合同没有单行读取接口：不在当前页的行不会被替换读取。'))
    }
    if (rowNotice) box.append(note(rowNotice))
    main.replaceChildren(box)
  }

  function openDrawer(row) {
    closeDrawer(false)
    rowKey = row.rowKey
    writeUrl()
    drawer = detailDrawer(`国内仓库存行 · ${row.identity?.sku || row.rowKey}`)
    const body = drawer.body
    drawer.onClose = () => {
      drawer = null
      if (rowKey) {
        rowKey = ''
        if (active) writeUrl()
      }
    }
    const identity = row.identity || {}
    const quantities = row.quantities || {}
    body.append(el('p', 'inv-hint', `rowKey ${row.rowKey} · batch ${row.batchId} · 快照 ${text(row.snapshotPublishedAt)}`))
    const left = card('商品与仓库身份')
    left.body.append(table(['字段', '值'], [
      ['来源账号', identity.sourceAccount], ['仓库', `${text(identity.warehouseName)} (${text(identity.warehouseId)})`],
      ['仓库国家（仅读取，不参与筛选）', identity.warehouseCountry], ['SKU', identity.sku], ['MSKU', identity.msku], ['ASIN', identity.asin],
      ['FNSKU', identity.fnsku], ['商品 ID', identity.productId], ['商品名称', identity.productName], ['品牌', identity.brandName],
      ['分类', `${text(identity.categoryName)} (${text(identity.categoryCode)})`],
      ['分类字典匹配', identity.categoryMatched === null || identity.categoryMatched === undefined ? '未知' : identity.categoryMatched ? '已匹配' : '未匹配（仍展示源值）'],
      ['分类状态', identity.categoryState], ['负责人', `${text(identity.ownerName)} (${text(identity.ownerId)})`],
      ['商品状态', identity.productState], ['单位', identity.unit],
    ].map(([label, value]) => [label, text(value)])))
    const right = card('八个已发布余额（源字段）')
    right.body.append(table(['余额项目', '数量'], QUANTITIES.map(([key, label]) => [label, num(quantities[key], 4)])))
    right.body.append(el('p', 'inv-hint', '缺失显示“未知”，真实的 0 显示 0。项目之间可能重叠，不合计。'))
    body.append(left.box, right.box)
    body.append(table(['来源创建时间', '来源更新时间'], [[text(row.sourceCreatedAt), text(row.sourceUpdatedAt)]]))
  }

  /** A row key from the address resolves only against rows this page actually loaded. */
  function deepLinkRow(key) {
    const rows = (data?.rows || []).flatMap(entry => (entry.warehouses ? [...(entry.warehouses || [])] : [entry]))
    const row = rows.find(entry => entry.rowKey === key)
    if (row) openDrawer(row)
    else {
      rowNotice = `地址中的行 ${key} 不在当前已加载的页面或当前发布中；本合同没有单行读取接口，因此不做替换读取。`
      render()
    }
  }

  return {
    enter() {
      active = true
      restore()
      render()
      loadOptions()
      load()
    },
    stop,
  }
}
