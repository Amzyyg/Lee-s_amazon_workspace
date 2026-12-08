import { metric } from './contract.js'
import { addDays } from './overview-query.js'
const ns = 'http://www.w3.org/2000/svg'
const node = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text !== undefined) e.textContent = text; return e }
const fmt = value => value === null ? '未知' : new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(value))
export function stockBars(rows, color = '#2563eb') {
  const box = node('div', 'stock-bars'), max = Math.max(1, ...rows.map(row => Math.abs(Number(row.value ?? 0))))
  for (const row of rows) {
    const line = node('div', 'stock-bar'), label = node('span', 'stock-bar-label', row.label), track = node('span', 'stock-bar-track'), bar = node('span', 'stock-bar-fill')
    bar.style.width = `${row.value === null ? 0 : Math.abs(Number(row.value)) / max * 100}%`; bar.style.backgroundColor = color
    track.append(bar); line.append(label, track, node('strong', '', fmt(row.value))); box.append(line)
  }
  return box
}
export function adChartData(series, start, end) {
  const map = new Map((series?.points || []).map(point => [point.date, point.metrics])), rows = []
  for (let date = start; date <= end; date = addDays(date, 1)) rows.push({ date, cost: metric(map.get(date), 'cost'), adSales: metric(map.get(date), 'adSales'), acos: metric(map.get(date), 'acos') })
  return rows
}
export function advertisingChart(series, start, end, currency) {
  const rows = adChartData(series, start, end), wrap = node('div', 'chart-scroll'), svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('class', 'chart'); svg.setAttribute('viewBox', '0 0 820 270'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `广告花费、销售和ACOS每日组合图 ${currency || '币种未知'}，缺值断线`)
  const add = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; svg.append(e); return e }
  const moneyValues = rows.flatMap(row => [row.cost, row.adSales]).filter(v => v !== null).map(Number), ratios = rows.map(row => row.acos).filter(v => v !== null).map(Number)
  if (!moneyValues.length && !ratios.length) { wrap.append(node('p', 'empty', '没有可绘制的已知广告值；未知不当作0')); return wrap }
  const moneyLow = Math.min(0, ...moneyValues), moneyHigh = Math.max(1, ...moneyValues), ratioLow = Math.min(0, ...ratios), ratioHigh = Math.max(.01, ...ratios)
  for (let i = 0; i < 4; i++) { const y = 25 + i * 60; add('line', { x1: 74, x2: 742, y1: y, y2: y, stroke: '#e6ebf2' }); add('text', { x: 2, y: y + 4 }, fmt(String(moneyHigh - (moneyHigh - moneyLow) * i / 3))); add('text', { x: 750, y: y + 4 }, `${fmt(String((ratioHigh - (ratioHigh - ratioLow) * i / 3) * 100))}%`) }
  for (const [key, color] of [['cost','#2563eb'],['adSales','#10b981'],['acos','#f59e0b']]) {
    let points = []
    const draw = () => { if (points.length > 1) add('polyline', { points: points.join(' '), fill: 'none', stroke: color, 'stroke-width': 2.5 }); points = [] }
    rows.forEach((row, index) => {
      if (row[key] === null) { draw(); return }
      const low = key === 'acos' ? ratioLow : moneyLow, high = key === 'acos' ? ratioHigh : moneyHigh
      const x = 76 + index * 662 / Math.max(1, rows.length - 1), y = 205 - (Number(row[key]) - low) / (high - low) * 180
      points.push(`${x},${y}`)
      const dot = add('circle', { cx: x, cy: y, r: 2.4, fill: color }), title = document.createElementNS(ns, 'title')
      title.textContent = `${row.date} · ${key}: ${row[key]} ${key === 'acos' ? '比例' : currency || ''}`; dot.append(title)
    }); draw()
  }
  add('text', { x: 74, y: 240 }, start); add('text', { x: 657, y: 240 }, end)
  const legend = node('div', 'legend')
  for (const [text, color] of [['花费 · 左轴','#2563eb'],['广告销售 · 左轴','#10b981'],['ACOS · 右轴','#f59e0b']]) { const item = node('span', '', text); item.style.color = color; legend.append(item) }
  wrap.append(legend, svg); return wrap
}
