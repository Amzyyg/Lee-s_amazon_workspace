// FBA inventory aging (库存库龄): one GET /api/inventory/aging per applied query.
// Contract: frontend/src/api/inventoryAging.ts, types/inventoryAging.ts, docs/inventory-aging-contract.md.
// Money is CNY yuan (decimal strings, null = unknown); a Metric is only complete when every operand is known.
import { el, button, chip, note, root, card, seg, num, count, text, table, donut, saveUrl, params, provenance, scopes } from './shared.js'

const HASH = 'aging'
const SHOPS = [['all', '全部'], ['AZ01', 'AZ01'], ['AZ12', 'AZ12']]
const REGIONS = [['all', '全部'], ['UK', 'UK'], ['EU', 'EU']]
const BUCKETS = [
  ['age0To30', '0-30 天'], ['age31To60', '31-60 天'], ['age61To90', '61-90 天'],
  ['age91To180', '91-180 天'], ['ageOver180', '180 天以上'],
]
const KPIS = [
  ['inventoryValue', '库存金额', 'money'], ['sellingValue', '在售金额', 'money'], ['transitValue', '在途金额', 'money'],
  ['sellingQuantity', '在售件数', 'qty'], ['over90Quantity', '超 90 天件数', 'qty'], ['over180Quantity', '超 180 天件数', 'qty'],
  ['over90Ratio', '超 90 天占比', 'ratio'], ['over180Ratio', '超 180 天占比', 'ratio'],
  ['over90SkuCount', '超 90 天 SKU 数', 'int'], ['over180SkuCount', '超 180 天 SKU 数', 'int'],
]

export function defaults() {
  return { shop: 'all', region: 'all' }
}

export function agingPath(q) {
  return `/api/inventory/aging?${new URLSearchParams({ shop: q.shop, region: q.region }).toString()}`
}

/** The echo is the server's applied query and must equal the request; currency and unit are fixed by contract. */
export function checkAging(raw, requested) {
  if (!raw?.queryEcho) throw new Error('响应缺少 queryEcho，无法确认库龄范围')
  if (raw.queryEcho.shop !== requested.shop || raw.queryEcho.region !== requested.region) throw new Error('响应回显的店铺/区域与请求不一致，未渲染')
  if (raw.currency !== 'CNY') throw new Error(`库龄金额币种应为 CNY，响应为 ${text(raw.currency)}；未渲染`)
  if (raw.unit !== 'yuan') throw new Error(`库龄金额单位应为 yuan，响应为 ${text(raw.unit)}；未渲染`)
  if (!raw.summary || !Array.isArray(raw.buckets)) throw new Error('响应缺少 summary/buckets，未渲染')
}

const money = value => (value === null || value === undefined ? '未知' : `¥${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))}`)

function metricValue(metric, kind) {
  if (!metric) return el('span', 'inv-hint', '未提供')
  if (metric.value === null || metric.value === undefined) {
    const box = el('div', 'inv-total')
    box.append(el('span', 'inv-num', '未知'))
    box.append(el('small', 'inv-hint', `已知部分 ${kind === 'money' ? money(metric.knownValue) : num(metric.knownValue, 4)} · 缺 ${count(metric.missingRows)} 行`))
    return box
  }
  return el('span', 'inv-num', kind === 'money' ? money(metric.value) : num(metric.value, 4))
}

export function createAging(main, read) {
  let active = false
  let applied = defaults()
  let draft = defaults()
  let data = null
  let error = ''
  let request = null
  let revision = 0

  const dirty = () => JSON.stringify(applied) !== JSON.stringify(draft)

  function stop() {
    active = false
    request?.abort()
    revision++
  }

  function writeUrl() {
    saveUrl(HASH, { 'ag.shop': applied.shop === 'all' ? '' : applied.shop, 'ag.region': applied.region === 'all' ? '' : applied.region })
  }

  function restore() {
    const search = params()
    applied = {
      shop: SHOPS.some(([value]) => value === search.get('ag.shop')) ? search.get('ag.shop') : 'all',
      region: REGIONS.some(([value]) => value === search.get('ag.region')) ? search.get('ag.region') : 'all',
    }
    draft = { ...applied }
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
    const requested = { ...applied }
    try {
      const raw = await read(agingPath(requested), null, request.signal)
      if (id !== revision || !active) return
      checkAging(raw, requested)
      data = raw
      render()
    } catch (issue) {
      if (id !== revision || issue.name === 'AbortError') return
      error = issue.message
      render()
    }
  }

  function filterForm() {
    const form = el('form', 'inv-filters')
    const message = el('span', 'inv-hint', dirty() ? '筛选尚未应用' : '')
    const shops = seg(SHOPS, draft.shop, value => { draft.shop = value; message.textContent = '筛选尚未应用'; render() }, '店铺')
    const regions = seg(REGIONS, draft.region, value => { draft.region = value; message.textContent = '筛选尚未应用'; render() }, '区域')
    const apply = el('button', 'btn primary', dirty() ? '应用查询' : '重新读取')
    apply.type = 'submit'
    form.append(shops, regions, apply,
      button('放弃改动', () => { draft = { ...applied }; render() }),
      button('重置', () => { draft = defaults(); render() }),
      message)
    form.addEventListener('submit', event => {
      event.preventDefault()
      applied = { ...draft }
      load()
    })
    form.addEventListener('keydown', event => {
      if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); form.requestSubmit() }
    })
    return form
  }

  function kpis(summary) {
    const grid = el('div', 'inv-kpis')
    for (const [key, label, kind] of KPIS) {
      const metric = summary[key]
      const item = el('div', 'inv-kpi')
      item.append(el('span', 'inv-hint', label))
      if (kind === 'ratio') item.append(el('strong', 'inv-num', metric === null || metric === undefined ? '未知' : `${num(Number(metric) * 100, 2)}%`))
      else if (kind === 'int') item.append(el('strong', 'inv-num', metric === null || metric === undefined ? '未知' : count(metric)))
      else item.append(metricValue(metric, kind === 'money' ? 'money' : 'qty'))
      grid.append(item)
    }
    return grid
  }

  function bucketsCharts() {
    const wrap = el('div', 'inv-charts')
    const valueBox = card('库龄金额构成', '仅完整值入环；未知留在图例')
    valueBox.body.append(donut(BUCKETS.map(([key, label]) => {
      const bucket = (data.buckets || []).find(entry => entry.key === key)
      return {
        label, value: bucket?.value?.value ?? null,
        display: bucket?.value?.value === null || bucket?.value?.value === undefined ? '未知' : money(bucket.value.value),
        missing: bucket?.value ? `缺 ${count(bucket.value.missingRows)} 行` : '未返回该桶',
      }
    }), { totalDisplay: '金额', label: '库龄金额构成' }))
    const quantityBox = card('库龄件数构成', '按源数量分桶')
    quantityBox.body.append(donut(BUCKETS.map(([key, label]) => {
      const bucket = (data.buckets || []).find(entry => entry.key === key)
      return {
        label, value: bucket?.quantity?.value ?? null,
        display: bucket?.quantity?.value === null || bucket?.quantity?.value === undefined ? '未知' : num(bucket.quantity.value, 4),
        missing: bucket?.quantity ? `缺 ${count(bucket.quantity.missingRows)} 行` : '未返回该桶',
      }
    }), { totalDisplay: '件数', label: '库龄件数构成' }))
    wrap.append(valueBox.box, quantityBox.box)
    return wrap
  }

  function bucketTable() {
    const card1 = card('库龄分桶', '按服务端固定顺序：由新到旧')
    card1.body.append(table(['分桶', '天数区间', '件数（完整值）', '件数已知部分', '缺行', '金额（完整值）', '金额已知部分', '缺行'], (data.buckets || []).map(bucket => [
      BUCKETS.find(([key]) => key === bucket.key)?.[1] || bucket.key,
      `${bucket.minDays}${bucket.maxDays === null ? ' 天以上' : `-${bucket.maxDays} 天`}`,
      metricValue(bucket.quantity, 'qty'), num(bucket.quantity?.knownValue, 4), count(bucket.quantity?.missingRows),
      metricValue(bucket.value, 'money'), money(bucket.value?.knownValue), count(bucket.value?.missingRows),
    ]), { empty: '来源未返回任何库龄分桶' }))
    card1.body.append(el('p', 'inv-hint', '“完整值”只在全部参与项已知时出现；缺失不补 0，也不用已知部分代替合计。'))
    return card1.box
  }

  function categoryTable() {
    const total = data.summary?.over90Quantity?.value === null || data.summary?.over90Quantity?.value === undefined ? null : Number(data.summary.over90Quantity.value)
    const rows = (data.categories || []).map(entry => {
      const value = entry.quantity?.value === null || entry.quantity?.value === undefined ? null : Number(entry.quantity.value)
      return [
        entry.categoryName || entry.categoryCode || '未分类',
        entry.categoryCode || '—',
        metricValue(entry.quantity, 'qty'),
        num(entry.quantity?.knownValue, 4),
        count(entry.quantity?.missingRows),
        entry.skuCount === null || entry.skuCount === undefined ? '未知' : count(entry.skuCount),
        value === null || total === null || total === 0 ? '未知' : `${num((value / total) * 100, 1)}%`,
      ]
    })
    const card1 = card('超 90 天分类构成', `${(data.categories || []).length} 个分类`)
    card1.body.append(table(['分类', '分类代码', '超 90 天件数', '已知部分', '缺行', 'SKU 数', '占超 90 天件数'], rows, { empty: '来源未返回分类明细' }))
    card1.body.append(el('p', 'inv-hint', '占比由本页用同一响应的超 90 天总件数与分类件数计算；总额未知时不显示占比。'))
    return card1.box
  }

  function warningText(code) {
    const quality = data.quality || {}
    const known = {
      ageBalanceMismatchRows: `库龄与余额不一致行 ${count(quality.ageBalanceMismatchRows)}`,
      missingSkuRows: `缺 SKU 行 ${count(quality.missingSkuRows)}`,
      noPublishedSnapshot: '没有已发布快照',
    }
    return known[code] || `来源警告代码 ${code}`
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
      box.append(el('div', 'inv-state', '正在读取库龄快照…'))
      main.replaceChildren(box)
      return
    }
    const status = [
      chip(`完整性 ${data.completeness}`, data.completeness === 'complete' ? 'ok' : data.completeness === 'partial' ? 'warn' : 'bad'),
      chip(`截至 ${data.asOf || '未知'}`, 'muted'),
      chip(`行数 ${count(data.rowCount)}`, 'muted'),
      chip(`币种 ${data.currency} · 单位 ${data.unit}`, 'muted'),
      chip(`店铺 ${data.queryEcho.shop} · 区域 ${data.queryEcho.region}`, 'muted'),
    ]
    box.append(scopes(status))
    if (data.completeness === 'unavailable') box.append(note('库龄数据不可用；这不等于没有库龄库存。', 'error'))
    if (data.completeness === 'partial') box.append(note('部分覆盖：缺失参与项不当作 0，金额与件数只在完整时给出合计。'))
    if (data.completeness === 'empty' || data.rowCount === 0) box.append(note('该范围没有已发布库龄行；不代表金额或件数为零。'))
    for (const code of data.warnings || []) box.append(note(warningText(code)))
    box.append(provenance({
      queryEcho: data.queryEcho, currency: data.currency, unit: data.unit, asOf: data.asOf,
      completeness: data.completeness, rowCount: data.rowCount, warnings: data.warnings, quality: data.quality,
    }, ['没有精确或平均库龄；只有按源分桶的数量与金额。', 'over90/over180 占比来自来源，不由前端重算。'], '来源与已应用条件'))
    if (data.completeness === 'unavailable' || data.completeness === 'empty' || data.rowCount === 0) {
      main.replaceChildren(box)
      return
    }
    box.append(kpis(data.summary || {}))
    box.append(bucketsCharts())
    box.append(bucketTable())
    box.append(categoryTable())
    box.append(el('p', 'inv-hint', `质量：库龄与余额不一致 ${count(data.quality?.ageBalanceMismatchRows)} 行 · 缺 SKU ${count(data.quality?.missingSkuRows)} 行。`))
    main.replaceChildren(box)
  }

  return {
    enter() {
      active = true
      restore()
      load()
    },
    stop,
  }
}
