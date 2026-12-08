// FBA inventory (FBA 库存): three ledger modes (current / daily / movements) plus the separate
// "亚马逊库存分布" tab. Contract: frontend/src/api/inventory.ts, types/inventory.ts; distribution lives in
// fba-distribution.js because it owns its own endpoints and options.
// Read-only. Every mode keeps its own URL key space; only the active tab requests data.
import { el, button, chip, note, root, card, seg, num, count, text, table, pager, field, optionControl, selected, setNote, saveUrl, params, provenance, scopes, detailDrawer } from './shared.js'
import { whitelisted, checkEcho, gatedColumns } from './contract.js'
import { createDistribution } from './fba-distribution.js'

const HASH = 'fba'
const TABS = [['current', '当前库存'], ['daily', '每日台账'], ['movements', '库存变动'], ['distribution', '亚马逊库存分布']]
const MODES = ['current', 'daily', 'movements']
const PRESETS = [['last7', '近7天'], ['last14', '近14天'], ['last30', '近30天'], ['last60', '近60天'], ['monthToDate', '本月至今'], ['lastMonth', '上月'], ['custom', '自定义']]
const PRESENCE = [['all', '全部'], ['hasStock', '有库存'], ['zeroOrMissing', '零或缺失']]
const RECONCILIATION = [['all', '全部'], ['unreconciled', '未对账']]
const CURRENT_QUANTITIES = [
  ['available', '可售'], ['inbound', '在途'], ['reserved', '预留'], ['fcTransfer', '运营中心调拨'],
  ['erpAwaitingOut', 'ERP待出库'], ['erpAwaitingShipment', 'ERP待发货'], ['onHand', '在库'], ['unsellable', '不可售'],
  ['age0To30', '0-30天'], ['age31To60', '31-60天'], ['age61To90', '61-90天'], ['age91To180', '91-180天'], ['ageOver180', '180天以上'],
]
const DAILY_QUANTITIES = [
  ['startingBalance', '期初余额'], ['endingBalance', '期末余额'], ['receipts', '收货'], ['customerShipments', '客户发货'],
  ['customerReturns', '客户退货'], ['vendorReturns', '供应商退货'], ['warehouseTransfers', '仓库调拨'], ['found', '找到'],
  ['lost', '丢失'], ['damaged', '损坏'], ['disposed', '弃置'], ['otherEvents', '其他事件'], ['unknownEvents', '未知事件'],
  ['inTransitBetweenWarehouses', '仓间在途'],
]
const MOVEMENT_QUANTITIES = [['quantity', '数量'], ['reconciledQuantity', '已对账数量'], ['unreconciledQuantity', '未对账数量']]
const LEDGER_IDENTITY = ['sourceAccount', 'warehouseId', 'sku', 'msku', 'asin', 'fnsku', 'productName', 'sourceMsku', 'disposition', 'country', 'warehouseName']
const CURRENT_IDENTITY = ['sourceAccount', 'warehouseId', 'sku', 'msku', 'asin', 'fnsku', 'productName', 'imageUrl', 'brandName', 'categoryCode', 'categoryName', 'categoryMatched', 'categoryState', 'ownerId', 'ownerName', 'productState', 'unit', 'warehouseName', 'region', 'owner']
const ALL_KEYS = new Set([
  ...CURRENT_QUANTITIES.map(([key]) => key), ...DAILY_QUANTITIES.map(([key]) => key), ...MOVEMENT_QUANTITIES.map(([key]) => key),
  ...LEDGER_IDENTITY, ...CURRENT_IDENTITY, 'reportDate', 'eventType', 'reason', 'referenceId', 'fulfillmentCenter',
])

const emptyIdentity = () => ({ sourceAccount: null, warehouseId: null, sku: null, msku: null, asin: null, fnsku: null, country: null, disposition: null })

export function currentQuery(pageSize = 50) {
  return { text: '', regionIds: [], warehouseIds: [], categoryIds: [], ownerIds: [], stockPresence: 'all', sort: null, page: 1, pageSize }
}

export function ledgerQuery(limits, pageSize = 50) {
  return {
    preset: 'custom', startDate: limits?.defaultStartDate || '', endDate: limits?.defaultEndDate || '',
    countryIds: [], warehouseIds: [], dispositionIds: [], eventTypes: [], referenceIds: [],
    reconciliation: 'all', exactIdentity: emptyIdentity(), carryRegion: '', text: '', sort: null, page: 1, pageSize,
  }
}

export function fbaBody(mode, q) {
  const ledger = mode !== 'current'
  return {
    exactIdentity: ledger ? q.exactIdentity : emptyIdentity(),
    sourceAccount: ledger ? q.exactIdentity.sourceAccount : null,
    regionIds: mode === 'current' ? [...q.regionIds] : [],
    countryIds: ledger ? [...q.countryIds] : [],
    warehouseIds: [...q.warehouseIds],
    categoryIds: mode === 'current' ? [...q.categoryIds] : [],
    ownerIds: mode === 'current' ? [...q.ownerIds] : [],
    dispositionIds: ledger ? [...q.dispositionIds] : [],
    text: q.text,
    stockPresence: mode === 'current' ? q.stockPresence : 'all',
    startDate: ledger ? q.startDate : '',
    endDate: ledger ? q.endDate : '',
    preset: ledger ? q.preset : 'custom',
    eventTypes: mode === 'movements' ? [...q.eventTypes] : [],
    referenceIds: mode === 'movements' ? [...q.referenceIds] : [],
    reconciliation: mode === 'movements' ? q.reconciliation : 'all',
    sort: q.sort,
    page: q.page,
    pageSize: q.pageSize,
  }
}

export function ledgerIssues(q, limits) {
  const issues = []
  if (!q.startDate || !q.endDate) return ['日期必填']
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(q.endDate)) return ['日期格式应为 YYYY-MM-DD']
  if (q.startDate > q.endDate) issues.push('起始日期不能晚于结束日期')
  if (limits?.endExclusiveDate && q.endDate >= limits.endExclusiveDate) issues.push(`结束日期必须早于 ${limits.endExclusiveDate}（业务今日 ${limits.today || '未知'}）`)
  if (limits?.maxSpanDays) {
    const span = Math.round((Date.parse(`${q.endDate}T00:00:00Z`) - Date.parse(`${q.startDate}T00:00:00Z`)) / 86400000) + 1
    if (span > limits.maxSpanDays) issues.push(`日期跨度 ${span} 天超过上限 ${limits.maxSpanDays} 天`)
  }
  return issues
}

/** Server-owned presets resolved against the server's business today; the range is always sent explicitly. */
export function presetRange(preset, limits) {
  const today = limits?.today || new Date().toISOString().slice(0, 10)
  const end = limits?.endExclusiveDate ? shiftDays(limits.endExclusiveDate, -1) : shiftDays(today, -1)
  if (preset === 'custom') return null
  if (preset === 'monthToDate') return { startDate: `${today.slice(0, 7)}-01`, endDate: end }
  if (preset === 'lastMonth') {
    const first = `${shiftMonth(today.slice(0, 7), -1)}-01`
    const [year, month] = first.split('-').map(Number)
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
    return { startDate: first, endDate: `${first.slice(0, 7)}-${String(last).padStart(2, '0')}` }
  }
  const days = Number(String(preset).replace('last', '')) || 30
  return { startDate: shiftDays(end, -(days - 1)), endDate: end }
}

function shiftDays(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
}

function shiftMonth(month, step) {
  const [year, part] = month.split('-').map(Number)
  return new Date(Date.UTC(year, part - 1 + step, 1)).toISOString().slice(0, 7)
}

export function createFba(main, read) {
  let active = false
  let tab = 'current'
  let options = null
  let optionError = ''
  let data = null
  let error = ''
  let request = null
  let revision = 0
  let drawer = null
  let rowKey = ''
  let rowNotice = ''
  let gate = null
  let distribution = null

  const limits = () => options?.dateLimits || null
  const modeOptions = mode => options?.modes?.[mode] || null
  const sortFields = mode => (modeOptions(mode)?.sortableFields || [])
  const state = {
    current: currentQuery(),
    daily: ledgerQuery(null),
    movements: ledgerQuery(null),
  }

  const visible = key => !gate || gate.has(key)

  function stop() {
    active = false
    request?.abort()
    revision++
    closeDrawer(false)
    distribution?.stop()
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

  function prefix(mode) {
    return mode === 'current' ? 'fc' : mode === 'daily' ? 'fd' : 'fm'
  }

  function modePairs(mode) {
    const q = state[mode], key = prefix(mode)
    const base = {
      [`${key}.sort`]: q.sort ? q.sort.field : '',
      [`${key}.dir`]: q.sort ? q.sort.direction : '',
      [`${key}.page`]: q.page > 1 ? String(q.page) : '',
      [`${key}.size`]: q.pageSize !== 50 ? String(q.pageSize) : '',
      [`${key}.row`]: tab === mode ? rowKey : '',
      [`${key}.q`]: q.text,
    }
    if (mode === 'current') return {
      ...base,
      'fc.region': q.regionIds.join(','),
      'fc.wh': q.warehouseIds.join(','),
      'fc.cat': q.categoryIds.join(','),
      'fc.owner': q.ownerIds.join(','),
      'fc.stock': q.stockPresence === 'all' ? '' : q.stockPresence,
    }
    const identity = q.exactIdentity || {}
    const pairs = {
      ...base,
      [`${key}.preset`]: q.preset === 'custom' ? '' : q.preset,
      [`${key}.from`]: q.startDate,
      [`${key}.to`]: q.endDate,
      [`${key}.country`]: q.countryIds.join(','),
      [`${key}.wh`]: q.warehouseIds.join(','),
      [`${key}.disp`]: q.dispositionIds.join(','),
      [`${key}.xa`]: identity.sourceAccount || '',
      [`${key}.xw`]: identity.warehouseId || '',
      [`${key}.xsku`]: identity.sku || '',
      [`${key}.xmsku`]: identity.msku || '',
      [`${key}.xasin`]: identity.asin || '',
      [`${key}.xfnsku`]: identity.fnsku || '',
      [`${key}.xc`]: identity.country || '',
      [`${key}.xd`]: identity.disposition || '',
      [`${key}.xr`]: q.carryRegion || '',
    }
    if (mode === 'movements') {
      pairs['fm.evt'] = q.eventTypes.join(',')
      pairs['fm.ref'] = q.referenceIds.join('\n')
      pairs['fm.rec'] = q.reconciliation === 'all' ? '' : q.reconciliation
    }
    return pairs
  }

  function writeUrl(push = false) {
    saveUrl(HASH, { 'fb.tab': tab === 'current' ? '' : tab, ...modePairs('current'), ...modePairs('daily'), ...modePairs('movements') }, { push })
  }

  function restore() {
    const search = params()
    const list = key => (search.get(key) || '').split(',').map(value => value.trim()).filter(Boolean)
    const wanted = search.get('fb.tab')
    tab = TABS.some(([value]) => value === wanted) ? wanted : 'current'
    state.current = {
      ...currentQuery(),
      text: search.get('fc.q') || '',
      regionIds: list('fc.region'),
      warehouseIds: list('fc.wh'),
      categoryIds: list('fc.cat'),
      ownerIds: list('fc.owner'),
      stockPresence: PRESENCE.some(([value]) => value === search.get('fc.stock')) ? search.get('fc.stock') : 'all',
      page: Math.max(1, Number(search.get('fc.page')) || 1),
      pageSize: [25, 50, 100, 200].includes(Number(search.get('fc.size'))) ? Number(search.get('fc.size')) : 50,
    }
    const sortField = search.get('fc.sort')
    state.current.sort = sortField ? { field: sortField, direction: search.get('fc.dir') === 'asc' ? 'asc' : 'desc' } : null
    for (const mode of ['daily', 'movements']) {
      const key = prefix(mode)
      const q = ledgerQuery(limits())
      const field = search.get(`${key}.sort`)
      state[mode] = {
        ...q,
        preset: PRESETS.some(([value]) => value === search.get(`${key}.preset`)) ? search.get(`${key}.preset`) : 'custom',
        startDate: search.get(`${key}.from`) || q.startDate,
        endDate: search.get(`${key}.to`) || q.endDate,
        countryIds: list(`${key}.country`),
        warehouseIds: list(`${key}.wh`),
        dispositionIds: list(`${key}.disp`),
        eventTypes: mode === 'movements' ? list('fm.evt') : [],
        referenceIds: mode === 'movements' ? (search.get('fm.ref') || '').split(/[\r\n]+/).map(value => value.trim()).filter(Boolean) : [],
        reconciliation: mode === 'movements' && search.get('fm.rec') === 'unreconciled' ? 'unreconciled' : 'all',
        exactIdentity: {
          sourceAccount: search.get(`${key}.xa`) || null, warehouseId: search.get(`${key}.xw`) || null,
          sku: search.get(`${key}.xsku`) || null, msku: search.get(`${key}.xmsku`) || null,
          asin: search.get(`${key}.xasin`) || null, fnsku: search.get(`${key}.xfnsku`) || null,
          country: search.get(`${key}.xc`) || null, disposition: search.get(`${key}.xd`) || null,
        },
        carryRegion: search.get(`${key}.xr`) || '',
        text: search.get(`${key}.q`) || '',
        sort: field ? { field, direction: search.get(`${key}.dir`) === 'asc' ? 'asc' : 'desc' } : null,
        page: Math.max(1, Number(search.get(`${key}.page`)) || 1),
        pageSize: [25, 50, 100, 200].includes(Number(search.get(`${key}.size`))) ? Number(search.get(`${key}.size`)) : 50,
      }
    }
    rowKey = search.get(`${prefix(tab)}.row`) || ''
  }

  async function loadOptions(force = false) {
    if (options && !force) return
    optionError = ''
    try {
      const raw = await read('/api/inventory/fba/options', null)
      const set = value => value || { state: 'unavailable', options: [], unavailableReason: '选项未返回' }
      const modeOf = raw?.modes || {}
      options = {
        asOf: raw?.asOf ?? null,
        dateLimits: raw?.dateLimits || null,
        paging: raw?.paging || { sizes: [25, 50, 100], defaultSize: 50 },
        modes: {
          current: {
            asOf: modeOf.current?.asOf ?? null, regions: set(modeOf.current?.regions), warehouses: set(modeOf.current?.warehouses),
            owners: set(modeOf.current?.owners), categories: modeOf.current?.categories || { state: 'unavailable', options: [], unavailableReason: '选项未返回' },
            columns: modeOf.current?.columns || [], sortableFields: modeOf.current?.sortableFields || [], capabilities: modeOf.current?.capabilities || [],
          },
          daily: {
            asOf: modeOf.daily?.asOf ?? null, countries: set(modeOf.daily?.countries), warehouses: set(modeOf.daily?.warehouses),
            dispositions: set(modeOf.daily?.dispositions), columns: modeOf.daily?.columns || [], sortableFields: modeOf.daily?.sortableFields || [], capabilities: modeOf.daily?.capabilities || [],
          },
          movements: {
            asOf: modeOf.movements?.asOf ?? null, countries: set(modeOf.movements?.countries), warehouses: set(modeOf.movements?.warehouses),
            dispositions: set(modeOf.movements?.dispositions), eventTypes: set(modeOf.movements?.eventTypes), columns: modeOf.movements?.columns || [],
            sortableFields: modeOf.movements?.sortableFields || [], capabilities: modeOf.movements?.capabilities || [],
          },
        },
      }
      for (const mode of MODES) state[mode].sort = whitelisted(state[mode].sort, sortFields(mode))
      for (const mode of ['daily', 'movements']) {
        if (!state[mode].startDate || !state[mode].endDate) {
          const defaults = ledgerQuery(limits(), state[mode].pageSize)
          state[mode] = { ...state[mode], startDate: defaults.startDate, endDate: defaults.endDate }
        }
      }
    } catch (issue) {
      optionError = issue.message
    }
    if (active) load()
  }

  async function load() {
    if (!active) return
    if (tab === 'distribution') {
      writeUrl()
      render()
      distribution?.render()
      return
    }
    const mode = tab
    const q = state[mode]
    const issues = mode === 'current' ? [] : ledgerIssues(q, limits())
    if (issues.length) {
      error = issues.join('；')
      data = null
      writeUrl()
      render()
      return
    }
    const id = ++revision
    request?.abort()
    request = new AbortController()
    data = null
    error = ''
    rowNotice = ''
    const query = { ...structuredClone(q), sort: whitelisted(q.sort, sortFields(mode)) }
    state[mode] = query
    const payload = fbaBody(mode, query)
    writeUrl()
    render()
    try {
      const raw = await read(`/api/inventory/fba/${mode}/query`, payload, request.signal)
      if (id !== revision || !active) return
      checkEcho(raw?.queryEcho, payload, ['text', 'warehouseIds', 'page', 'pageSize', 'stockPresence', 'reconciliation', 'startDate', 'endDate', 'preset', 'countryIds', 'dispositionIds', 'eventTypes'])
      if (!Array.isArray(raw?.rows)) throw new Error('响应缺少 rows，未渲染')
      data = {
        mode, rows: raw.rows, count: raw.count ?? null, page: raw.page ?? payload.page, pageSize: raw.pageSize ?? payload.pageSize,
        completeness: raw.completeness || 'unavailable', unavailableReason: raw.unavailableReason || null, warnings: raw.warnings || [],
        asOf: raw.asOf || null, grain: raw.grain || null, source: raw.source || null, coverage: raw.coverage || null,
        queryEcho: raw.queryEcho, dataVersion: raw.dataVersion || null, batchIds: raw.batchIds || [], columns: raw.columns || [],
      }
      render()
      if (rowKey) openRowByKey(rowKey)
    } catch (issue) {
      if (id !== revision || issue.name === 'AbortError') return
      error = issue.message
      render()
    }
  }

  function switchTab(next) {
    if (next === tab) return
    closeDrawer(false)
    data = null
    error = ''
    tab = next
    if (next === 'distribution') {
      if (!distribution) distribution = createDistribution(read)
      writeUrl(); render(); distribution.enter(); return
    }
    if (!options) { loadOptions(); return }
    load()
  }

  function sortColumn(mode, key, label, textual = false) {
    const q = state[mode]
    if (!sortFields(mode).includes(key)) return { label }
    const direction = q.sort?.field === key ? q.sort.direction : null
    return {
      label, active: direction !== null, dir: direction,
      onSort: () => {
        const first = textual ? 'asc' : 'desc'
        state[mode] = { ...q, page: 1, sort: direction === null ? { field: key, direction: first } : direction === first ? { field: key, direction: first === 'asc' ? 'desc' : 'asc' } : null }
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

  function productCell(name, brand) {
    const box = el('div', 'inv-product')
    box.append(el('span', '', text(name)))
    if (brand) box.append(el('small', 'inv-hint', brand))
    return box
  }

  function amountCell(value) {
    return el('span', 'inv-num', num(value, 4))
  }

  function exactChips(mode) {
    const q = state[mode]
    const identity = q.exactIdentity || {}
    const labels = { sourceAccount: '账号', warehouseId: '仓库', sku: 'SKU', msku: 'MSKU', asin: 'ASIN', fnsku: 'FNSKU', country: '国家', disposition: '库存属性' }
    const bar = el('div', 'inv-scopes')
    const used = Object.entries(identity).filter(([, value]) => value !== null && value !== '')
    if (!used.length) return null
    bar.append(chip(mode === 'daily' ? '来自当前库存的精确身份' : '来自每日台账的精确身份', 'muted'))
    for (const [key, value] of used) bar.append(chip(`${labels[key] || key} ${value}`, 'muted'))
    if (q.carryRegion) bar.append(chip(`展示用区域 ${q.carryRegion}（不发送）`, 'muted'))
    bar.append(button('清除精确身份', () => {
      state[mode] = { ...state[mode], exactIdentity: emptyIdentity(), carryRegion: '', page: 1 }
      load()
    }))
    return bar
  }

  function currentForm() {
    const q = state.current
    const draft = { ...structuredClone(q) }
    const form = el('form', 'inv-filters')
    const message = el('span', 'inv-hint')
    const textInput = el('input')
    textInput.value = draft.text
    textInput.placeholder = 'SKU / MSKU / ASIN / 商品名'
    textInput.addEventListener('input', () => { draft.text = textInput.value; message.textContent = '筛选尚未应用' })
    const control = (set, ids, apply) => {
      const node = optionControl(set, ids)
      node.addEventListener('change', () => apply(selected(node)))
      return node
    }
    const regions = control(modeOptions('current')?.regions, draft.regionIds, ids => { draft.regionIds = ids; message.textContent = '筛选尚未应用' })
    const warehouses = control(modeOptions('current')?.warehouses, draft.warehouseIds, ids => { draft.warehouseIds = ids; message.textContent = '筛选尚未应用' })
    const owners = control(modeOptions('current')?.owners, draft.ownerIds, ids => { draft.ownerIds = ids; message.textContent = '筛选尚未应用' })
    const categories = control(modeOptions('current')?.categories, draft.categoryIds, ids => { draft.categoryIds = ids; message.textContent = '筛选尚未应用' })
    const presence = seg(PRESENCE, draft.stockPresence, value => { draft.stockPresence = value; message.textContent = '筛选尚未应用' }, '库存存在性')
    const apply = el('button', 'btn primary', '应用查询')
    apply.type = 'submit'
    form.append(
      field('文本', textInput),
      field('区域（EU/UK，多选）', regions, '区域是仓库所在区域，不是台账国家'),
      field('仓库（多选）', warehouses),
      field('商品负责人（多选）', owners),
      field('分类（多选）', categories),
      field('库存存在性', presence),
      apply,
      button('放弃改动', () => { render() }),
      button('重置草稿', () => { state.current = currentQuery(state.current.pageSize); load() }),
      message,
    )
    form.addEventListener('submit', event => {
      event.preventDefault()
      state.current = { ...structuredClone(draft), page: 1, sort: q.sort }
      load()
    })
    form.addEventListener('keydown', event => {
      if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); form.requestSubmit() }
    })
    return form
  }

  function ledgerForm(mode) {
    const q = state[mode]
    const draft = structuredClone(q)
    const form = el('form', 'inv-filters')
    const message = el('span', 'inv-hint')
    const preset = el('select')
    for (const [value, label] of PRESETS) { const option = el('option', '', label); option.value = value; preset.append(option) }
    preset.value = draft.preset
    const from = el('input'); from.type = 'date'; from.value = draft.startDate
    const to = el('input'); to.type = 'date'; to.value = draft.endDate
    const apply = el('button', 'btn primary', '应用查询')
    apply.type = 'submit'
    const sync = () => {
      const range = draft.preset === 'custom' ? null : presetRange(draft.preset, limits())
      if (range) { draft.startDate = range.startDate; draft.endDate = range.endDate; from.value = range.startDate; to.value = range.endDate }
      message.textContent = '筛选尚未应用'
    }
    preset.addEventListener('change', () => { draft.preset = preset.value; sync() })
    from.addEventListener('change', () => { draft.startDate = from.value; draft.preset = 'custom'; preset.value = 'custom'; message.textContent = '筛选尚未应用' })
    to.addEventListener('change', () => { draft.endDate = to.value; draft.preset = 'custom'; preset.value = 'custom'; message.textContent = '筛选尚未应用' })
    const textInput = el('input')
    textInput.value = draft.text
    textInput.placeholder = 'SKU / MSKU / ASIN / 事件信息'
    textInput.addEventListener('input', () => { draft.text = textInput.value; message.textContent = '筛选尚未应用' })
    const control = (set, ids, apply) => {
      const node = optionControl(set, ids)
      node.addEventListener('change', () => { apply(selected(node)); message.textContent = '筛选尚未应用' })
      return node
    }
    const sets = modeOptions(mode) || {}
    const countries = control(sets.countries, draft.countryIds, ids => { draft.countryIds = ids })
    const warehouses = control(sets.warehouses, draft.warehouseIds, ids => { draft.warehouseIds = ids })
    const dispositions = control(sets.dispositions, draft.dispositionIds, ids => { draft.dispositionIds = ids })
    form.append(field('时间预设', preset), field('起始', from), field('结束', to), field('文本', textInput),
      field('台账国家（多选）', countries, '国家来自库存台账，与仓库区域不是同一口径'), field('仓库（多选）', warehouses),
      field('库存属性（多选）', dispositions))
    if (mode === 'movements') {
      const events = control(sets.eventTypes, draft.eventTypes, ids => { draft.eventTypes = ids })
      const reference = el('textarea')
      reference.value = draft.referenceIds.join('\n')
      reference.placeholder = '每行一个参考 ID（精确匹配）'
      reference.addEventListener('input', () => { draft.referenceIds = reference.value.split(/[\r\n]+/).map(value => value.trim()).filter(Boolean); message.textContent = '筛选尚未应用' })
      const reconciliation = seg(RECONCILIATION, draft.reconciliation, value => { draft.reconciliation = value; message.textContent = '筛选尚未应用' }, '对账状态')
      form.append(field('事件类型（多选）', events), field('参考 ID', reference), field('对账状态', reconciliation))
    }
    form.append(apply, button('放弃改动', () => { render() }), button('重置草稿', () => { state[mode] = ledgerQuery(limits(), state[mode].pageSize); load() }), message)
    form.addEventListener('submit', event => {
      event.preventDefault()
      const issues = ledgerIssues(draft, limits())
      if (issues.length) { message.textContent = issues.join('；'); return }
      state[mode] = { ...structuredClone(draft), page: 1 }
      load()
    })
    form.addEventListener('keydown', event => {
      if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); form.requestSubmit() }
    })
    return form
  }

  function columnsFor(mode) {
    if (mode === 'current') {
      const columns = [sortColumn(mode, 'image', '图片'), sortColumn(mode, 'productName', '商品名称', true)]
      if (visible('sku')) columns.push(sortColumn(mode, 'sku', 'SKU', true))
      if (visible('asin')) columns.push(sortColumn(mode, 'asin', 'ASIN', true))
      if (visible('msku')) columns.push(sortColumn(mode, 'msku', 'MSKU', true))
      if (visible('fnsku')) columns.push(sortColumn(mode, 'fnsku', 'FNSKU', true))
      if (visible('warehouseName')) columns.push(sortColumn(mode, 'warehouseName', '仓库', true))
      if (visible('region')) columns.push({ label: '区域' })
      for (const [key, label] of CURRENT_QUANTITIES) if (visible(key)) columns.push(sortColumn(mode, key, label))
      columns.push({ label: '分类' }, sortColumn(mode, 'owner', '负责人', true), { label: '商品状态' }, { label: '来源更新时间' })
      return columns
    }
    const columns = [sortColumn(mode, 'reportDate', '报表日期', true)]
    if (mode === 'movements') columns.push({ label: '事件类型' })
    columns.push({ label: '国家' }, sortColumn(mode, 'warehouseName', '仓库', true))
    for (const [key, label] of [['sku', 'SKU'], ['msku', 'MSKU'], ['asin', 'ASIN'], ['fnsku', 'FNSKU'], ['disposition', '库存属性']]) if (visible(key)) columns.push(sortColumn(mode, key, label, true))
    if (mode === 'daily') columns.push({ label: '商品名称' })
    for (const [key, label] of mode === 'daily' ? DAILY_QUANTITIES : MOVEMENT_QUANTITIES) if (visible(key)) columns.push(sortColumn(mode, key, label))
    if (mode === 'movements') columns.push({ label: '原因' }, { label: '参考 ID' }, { label: '运营中心' })
    columns.push({ label: '来源更新时间' })
    return columns
  }

  function currentValues(row) {
    const identity = row.identity || {}
    const quantities = row.quantities || {}
    const values = [imageCell(identity.imageUrl), productCell(identity.productName, identity.brandName)]
    if (visible('sku')) values.push(text(identity.sku))
    if (visible('asin')) values.push(text(identity.asin))
    if (visible('msku')) values.push(text(identity.msku))
    if (visible('fnsku')) values.push(text(identity.fnsku))
    if (visible('warehouseName')) values.push(el('span', 'inv-wrap', `${text(identity.warehouseName)}${identity.warehouseId ? ` (${identity.warehouseId})` : ''}`))
    if (visible('region')) values.push(text(identity.region))
    for (const [key] of CURRENT_QUANTITIES) if (visible(key)) values.push(amountCell(quantities[key]))
    const category = el('div', 'inv-product')
    category.append(el('span', '', identity.categoryName || identity.categoryCode || '未分类'))
    if (identity.categoryMatched === false) category.append(chip('字典未匹配', 'warn'))
    values.push(category, text(identity.ownerName), text(identity.productState), text(row.sourceUpdatedAt))
    return values
  }

  function ledgerValues(row, mode) {
    const identity = row.identity || {}
    const quantities = row.quantities || {}
    const values = [text(row.reportDate)]
    if (mode === 'movements') values.push(text(row.eventType))
    values.push(text(identity.country), el('span', 'inv-wrap', `${text(identity.warehouseName)}${identity.warehouseId ? ` (${identity.warehouseId})` : ''}`))
    for (const key of ['sku', 'msku', 'asin', 'fnsku', 'disposition']) if (visible(key)) values.push(text(identity[key]))
    if (mode === 'daily') values.push(text(identity.productName))
    for (const [key] of mode === 'daily' ? DAILY_QUANTITIES : MOVEMENT_QUANTITIES) if (visible(key)) values.push(amountCell(quantities[key]))
    if (mode === 'movements') values.push(text(row.reason), text(row.referenceId), text(row.fulfillmentCenter))
    values.push(text(row.sourceUpdatedAt))
    return values
  }

  function render() {
    if (!active) return
    const box = root()
    box.append(seg(TABS, tab, switchTab, 'FBA 视图'))
    if (tab === 'distribution') {
      box.append(distribution?.node || el('div', 'inv-state', '正在读取库存分布选项…'))
      main.replaceChildren(box)
      return
    }
    box.append(tab === 'current' ? currentForm() : ledgerForm(tab))
    if (optionError) box.append(note(optionError, 'error'), button('重试 FBA 选项', () => loadOptions(true)))
    const sets = modeOptions(tab)
    for (const set of [sets?.regions, sets?.countries, sets?.warehouses, sets?.owners, sets?.dispositions, sets?.eventTypes]) {
      const entry = setNote(set)
      if (entry) box.append(entry)
    }
    const carried = tab === 'current' ? null : exactChips(tab)
    if (carried) box.append(carried)
    if (tab !== 'current') {
      const q = state[tab]
      box.append(el('p', 'inv-hint', `日期 ${q.startDate} — ${q.endDate}${limits() ? ` · 业务今日 ${limits().today} · 结束须早于 ${limits().endExclusiveDate} · 上限 ${limits().maxSpanDays} 天` : ''}`))
    }
    if (error) {
      box.append(note(error, 'error'), button('重试', load))
      main.replaceChildren(box)
      return
    }
    if (!data) {
      box.append(el('div', 'inv-state', `正在读取${TABS.find(([value]) => value === tab)?.[1] || ''}…`))
      main.replaceChildren(box)
      return
    }
    gate = gatedColumns(data.columns, ALL_KEYS)
    const status = [chip(`完整性 ${data.completeness}`, data.completeness === 'complete' ? 'ok' : data.completeness === 'partial' ? 'warn' : 'bad')]
    if (data.asOf) status.push(chip(`截至 ${data.asOf}`, 'muted'))
    if (data.dataVersion) status.push(chip(`数据版本 ${data.dataVersion}`, 'muted'))
    if (data.batchIds.length) status.push(chip(`批次 ${data.batchIds.length} 个`, 'muted'))
    box.append(scopes(status))
    if (data.completeness === 'unavailable') box.append(note(`来源不可用${data.unavailableReason ? `：${data.unavailableReason}` : ''}；这不等于零库存。`, 'error'))
    if (data.completeness === 'partial') box.append(note('部分覆盖：未返回的行不当作 0。'))
    for (const warning of data.warnings) box.append(note(warning))
    box.append(provenance(
      { source: data.source, grain: data.grain, asOf: data.asOf, completeness: data.completeness, coverage: data.coverage, dataVersion: data.dataVersion, batchIds: data.batchIds, columns: data.columns, queryEcho: data.queryEcho },
      tab === 'current'
        ? ['当前库存是已发布快照；5 个库龄项只是数量分桶，没有精确或平均库龄。', '余额项目可能重叠，不合计。']
        : ['台账为按报表日期的源记录；期初/期末与各事件互不推算。', tab === 'daily' ? '点击行查看详情，并可按该精确身份下钻到库存变动。' : '行来自源变动记录；数量缺失显示“未知”。'],
      '来源与已应用条件',
    ))
    const title = TABS.find(([value]) => value === tab)?.[1] || ''
    const box1 = card(title, `${count(data.count)} 行`)
    if (tab === 'current') {
      box1.body.append(table(columnsFor('current'), data.rows.map(currentValues), { empty: '当前范围没有库存行；不代表库存为零', onRow: index => openRow(data.rows[index]) }))
    } else {
      box1.body.append(table(columnsFor(tab), data.rows.map(row => ledgerValues(row, tab)), { empty: '当前范围没有台账行；不代表没有变动', onRow: index => openRow(data.rows[index]) }))
    }
    box1.body.append(pager({ page: data.page, pageSize: data.pageSize, count: data.count, rows: data.rows.length }, next => {
      state[tab] = { ...state[tab], page: next.page, pageSize: next.pageSize }
      load()
    }, { sizes: options?.paging?.sizes }))
    box.append(box1.box)
    if (rowNotice) box.append(note(rowNotice))
    main.replaceChildren(box)
  }

  function openRow(row) {
    if (!row) return
    drawerRow = row
    closeDrawer(false)
    rowKey = row.rowKey
    writeUrl()
    const mode = tab
    drawer = detailDrawer(`${TABS.find(([value]) => value === mode)?.[1] || ''} · ${row.identity?.sku || row.rowKey}`)
    drawer.onClose = () => {
      drawer = null
      if (rowKey) { rowKey = ''; if (active) writeUrl() }
    }
    const body = drawer.body
    body.append(el('p', 'inv-hint', '正在核对地址中的行身份…'))
    loadRow(mode, row, body)
  }

  async function loadRow(mode, row, body) {
    const id = ++revision
    request?.abort()
    request = new AbortController()
    try {
      const query = new URLSearchParams({ rowKey: row.rowKey, dataVersion: data?.dataVersion || '' })
      const raw = await read(`/api/inventory/fba/${mode}/row?${query}`, null, request.signal)
      if (id !== revision || !active || !drawer) return
      if (raw?.queryEcho?.rowKey && raw.queryEcho.rowKey !== row.rowKey) throw new Error('单行响应与请求的行身份不一致，未渲染')
      body.replaceChildren()
      const item = raw?.item || row
      if (!raw?.item) body.append(note('单行读取未返回该行（可能已换发布）；下面是列表页中的同一行，未做替换。'))
      body.append(fillDetail(mode, item, raw))
    } catch (issue) {
      if (id !== revision || issue.name === 'AbortError' || !drawer) return
      body.replaceChildren(note(`单行读取失败：${issue.message}；下面是列表页中的同一行，未做替换。`), fillDetail(mode, row, null))
    }
  }

  function fillDetail(mode, row, raw) {
    const wrap = el('div', 'inv-detail')
    const identity = row.identity || {}
    const quantities = row.quantities || {}
    wrap.append(el('p', 'inv-hint', `rowKey ${row.rowKey} · batch ${row.batchId}${raw?.dataVersion ? ` · 数据版本 ${raw.dataVersion}` : ''}`))
    const identityCard = card('身份')
    const lines = mode === 'current'
      ? [['来源账号', identity.sourceAccount], ['仓库', `${text(identity.warehouseName)} (${text(identity.warehouseId)})`], ['区域（EU/UK）', identity.region],
        ['SKU', identity.sku], ['MSKU', identity.msku], ['ASIN', identity.asin], ['FNSKU', identity.fnsku], ['商品 ID', identity.productId],
        ['商品名称', identity.productName], ['品牌', identity.brandName], ['分类', `${text(identity.categoryName)} (${text(identity.categoryCode)})`],
        ['分类字典匹配', identity.categoryMatched === null || identity.categoryMatched === undefined ? '未知' : identity.categoryMatched ? '已匹配' : '未匹配'],
        ['分类状态', identity.categoryState], ['负责人', `${text(identity.ownerName)} (${text(identity.ownerId)})`], ['商品状态', identity.productState], ['单位', identity.unit]]
      : [['来源账号', identity.sourceAccount], ['仓库', `${text(identity.warehouseName)} (${text(identity.warehouseId)})`], ['台账国家', identity.country],
        ['SKU', identity.sku], ['MSKU', identity.msku], ['ASIN', identity.asin], ['FNSKU', identity.fnsku], ['商品名称', identity.productName],
        ['源 MSKU', identity.sourceMsku], ['库存属性', identity.disposition], ['报表日期', row.reportDate]]
    if (mode === 'movements') lines.push(['事件类型', row.eventType], ['原因', row.reason], ['参考 ID', row.referenceId], ['运营中心', row.fulfillmentCenter])
    identityCard.body.append(table(['字段', '值'], lines.map(([label, value]) => [label, text(value)])))
    const quantityCard = card('数量（源字段）')
    const keys = mode === 'current' ? CURRENT_QUANTITIES : mode === 'daily' ? DAILY_QUANTITIES : MOVEMENT_QUANTITIES
    quantityCard.body.append(table(['项目', '数量'], keys.map(([key, label]) => [label, num(quantities[key], 4)])))
    quantityCard.body.append(el('p', 'inv-hint', '缺失显示“未知”，真实的 0 显示 0。项目之间不推算、不合计。'))
    wrap.append(identityCard.box, quantityCard.box)
    wrap.append(table(['来源创建时间', '来源更新时间', mode === 'current' ? '快照发布时间' : '批次'], [[text(row.sourceCreatedAt), text(row.sourceUpdatedAt), text(mode === 'current' ? row.snapshotPublishedAt : row.batchId)]]))
    if (mode === 'current') {
      wrap.append(button('按该精确身份查看每日台账', () => drill('daily'), 'btn primary'))
    } else if (mode === 'daily') {
      wrap.append(button('按该精确身份查看库存变动', () => drill('movements'), 'btn primary'))
    }
    if (raw) wrap.append(provenance({ source: raw.source, completeness: raw.completeness, asOf: raw.asOf, columns: raw.columns, queryEcho: raw.queryEcho }, [], '单行响应回显'))
    return wrap
  }

  /** Drill keeps the exact identity of the source row; it never becomes a text search. */
  function drill(target) {
    const row = drawerRow
    if (!row) return
    const identity = row.identity || {}
    const exact = {
      sourceAccount: identity.sourceAccount ?? null, warehouseId: identity.warehouseId ?? null, sku: identity.sku ?? null,
      msku: identity.msku ?? null, asin: identity.asin ?? null, fnsku: identity.fnsku ?? null,
      country: identity.country ?? null, disposition: identity.disposition ?? null,
    }
    const carryRegion = identity.region || ''
    closeDrawer(false)
    tab = target
    state[target] = {
      ...state[target], exactIdentity: exact, carryRegion, page: 1,
      countryIds: identity.country ? [identity.country] : state[target].countryIds,
      dispositionIds: identity.disposition ? [identity.disposition] : state[target].dispositionIds,
    }
    load()
  }

  let drawerRow = null

  function openRowByKey(key) {
    const row = (data?.rows || []).find(entry => entry.rowKey === key)
    if (row) { drawerRow = row; openRow(row); return }
    rowNotice = `地址中的行 ${key} 不在当前页或当前发布中；本模块不跨页替换读取。`
    render()
  }

  return {
    enter() {
      active = true
      restore()
      if (tab === 'distribution') {
        if (!distribution) distribution = createDistribution(read)
        render()
        distribution.enter()
        return
      }
      if (!options) { loadOptions(); return }
      load()
    },
    stop,
  }
}
