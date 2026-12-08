const object = (value, name) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${name} 不是对象`)
  return value
}
const array = (value, name) => { if (!Array.isArray(value)) throw new Error(`${name} 不是列表`); return value }
const text = (value, name) => { if (typeof value !== 'string') throw new Error(`${name} 缺失`); return value }
const state = (value, accepted, name) => { if (!accepted.includes(value)) throw new Error(`${name} 状态未知`); return value }
const decimal = (entry) => {
  if (entry === undefined) return null
  const value = object(entry, '指标')
  state(value.state, ['present', 'zero', 'missing', 'unknown'], '指标')
  if (value.state === 'missing' || value.state === 'unknown') {
    if (value.value !== null) throw new Error('未知指标不能携带数值')
    return null
  }
  if (typeof value.value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value.value)) throw new Error('指标数值格式无效')
  if (value.state === 'zero' && !/^-?0+(\.0+)?$/.test(value.value)) throw new Error('零值指标与数值不一致')
  return value.value
}
const echo = (actual, request) => {
  const found = object(actual, 'queryEcho')
  for (const [key, expected] of Object.entries(request)) {
    if (JSON.stringify(found[key]) !== JSON.stringify(expected)) throw new Error(`queryEcho.${key} 与请求不一致`)
  }
}
const lines = (entries, label) => (entries === undefined || entries === null ? [] : array(entries, label)).map((entry) => {
  const row = object(entry, label)
  const metrics = object(row.metrics, `${label}.metrics`)
  for (const metric of Object.values(metrics)) decimal(metric)
  return { currency: row.currency === null ? null : text(row.currency, `${label}.currency`), metrics }
})
const meta = (raw) => {
  const value = object(raw, '响应')
  state(value.completeness, ['complete', 'partial', 'unavailable'], '完整性')
  if (value.coverage !== null && value.coverage !== undefined) {
    const coverage = object(value.coverage, 'coverage')
    if (coverage.missingDates !== undefined) array(coverage.missingDates, 'missingDates')
  }
  return value
}
const conversion = (raw, requested, currencies) => {
  if (raw === undefined || raw === null) return
  const applied = text(object(raw, 'conversion').applied, 'conversion.applied')
  if (applied === 'original') return
  if (applied !== requested || currencies.some((currency) => currency !== applied)) throw new Error('响应币种与请求或金额行不符')
}
export function parseOptions(raw) {
  const data = object(raw, '站点选项')
  const sites = object(data.sites, 'sites')
  state(sites.state, ['available', 'empty', 'unavailable'], 'sites')
  return {
    sites: sites.state === 'available' ? array(sites.options, 'sites.options').map((entry) => ({ id: text(entry.id, 'site.id'), label: text(entry.label, 'site.label') })) : [],
    status: sites.state,
    reason: sites.unavailableReason ?? null,
    conversion: data.conversion ?? null,
  }
}
export function parseOverview(raw, query) {
  const response = meta(raw)
  if (response.source !== 'overview') throw new Error('总览来源不匹配')
  echo(response.queryEcho, query)
  const item = object(response.item, 'item')
  const sales = object(item.sales, 'sales')
  if (sales.source !== 'salesAnalysis' || sales.sourceId !== '072' || sales.dimension !== 'asin') throw new Error('销售来源不匹配')
  state(sales.state, ['available', 'partial', 'empty', 'unavailable'], '销售')
  const totals = lines(sales.totals, 'sales.totals')
  const trend = (sales.trend === undefined || sales.trend === null ? [] : array(sales.trend, 'sales.trend')).map((entry) => ({
    currency: entry.currency === null ? null : text(entry.currency, 'trend.currency'),
    points: array(entry.points, 'trend.points').map((point) => ({ date: text(point.date, 'trend.date'), metrics: object(point.metrics, 'trend.metrics') })),
  }))
  for (const series of trend) for (const point of series.points) for (const metric of Object.values(point.metrics)) decimal(metric)
  const inventory = object(item.inventory, 'inventory')
  for (const [kind, source] of [['fba', 'mart.fba_inventory_current'], ['domestic', 'mart.domestic_inventory_current']]) {
    const stock = object(inventory[kind], kind)
    if (stock.source !== source) throw new Error(`${kind} 库存来源不匹配`)
    state(stock.state, ['available', 'empty', 'unavailable'], kind)
    const stockTotals = stock.totals === undefined || stock.totals === null || (Array.isArray(stock.totals) && stock.totals.length === 0) ? {} : object(stock.totals, `${kind}.totals`)
    for (const metric of Object.values(stockTotals)) decimal(metric)
    if (stock.byCategory !== undefined && stock.byCategory !== null) for (const bucket of array(stock.byCategory, `${kind}.byCategory`)) {
      object(bucket, '库存分类')
      text(bucket.key, '库存分类.key')
      state(bucket.kind, ['category', 'unclassified'], '库存分类')
      for (const metric of Object.values(object(bucket.metrics, '库存分类.metrics'))) decimal(metric)
    }
  }
  conversion(response.conversion, query.displayCurrency, [...totals.map(v => v.currency), ...trend.map(v => v.currency)])
  return { response, sales, totals, trend, inventory }
}
export function parseAds(raw, scope) {
  const response = meta(raw)
  echo(response.queryEcho, scope)
  if (response.item === null) return { response, totals: [], trend: [] }
  const item = object(response.item, '广告.item')
  const totals = array(item.totals, '广告.totals').map((entry) => {
    const metrics = object(entry.metrics, '广告.指标')
    for (const metric of Object.values(metrics)) decimal(metric)
    return { currency: entry.currency === null ? null : text(entry.currency, '广告.currency'), metrics }
  })
  const trend = array(item.trend, '广告.trend').map((entry) => ({
    currency: entry.currency === null ? null : text(entry.currency, '广告.trend.currency'),
    points: array(entry.points, '广告.trend.points').map((point) => ({ date: text(point.date, '广告.date'), metrics: object(point.metrics, '广告.metrics') })),
  }))
  for (const series of trend) for (const point of series.points) for (const metric of Object.values(point.metrics)) decimal(metric)
  conversion(response.conversion, scope.displayCurrency, [...totals.map(v => v.currency), ...trend.map(v => v.currency)])
  return { response, totals, trend }
}
export function metric(map, key) { return decimal(map?.[key]) }
