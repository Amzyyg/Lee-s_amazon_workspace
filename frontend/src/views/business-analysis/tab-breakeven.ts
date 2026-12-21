import type { EChartsCoreOption } from 'echarts/core'
import type { BaSkuUnitCostRow, BaTabResponseMap } from '../../api/businessAnalysis'
import { fmt } from './baFormat'
import type { BaPalette, BaTone } from './baColors'
import type { BaActionItem } from './baUiTypes'
import type { BaTabDefinition, BaViewState } from './tabRegistry'
import BreakevenTab from './BreakevenTab.vue'

export type BreakevenLight = 'loss' | 'thin' | 'healthy'

export interface BreakevenBucketSummary {
  count: number
  sales: number
  ad: number
  profit: number
  excess: number
}

export interface BreakevenRow {
  sku: string
  site: string
  asins: string
  title: string
  light: BreakevenLight
  sales: number
  ad: number
  profit: number
  units: number
  refund: number
  adSales: number
  margin: number
  tacosNow: number
  tacosBe: number
  tacos10: number
  acosNow: number | null
  acosBe: number | null
  excessBe: number
  excess10: number
  excess: number
  vat: number
  vatFactor: number
  price: number
  hasCost: boolean
  purchase: number | null
  firstLeg: number | null
  fba: number | null
  minPriceNoAd: number | null
  minPriceCurAd: number | null
  adRatioTooHigh: boolean
}

export interface BreakevenComputed {
  rows: BreakevenRow[]
  summary: Record<BreakevenLight, BreakevenBucketSummary>
  commRate: number
  marginLine: number
}

export interface UnitCostSegment {
  name: string
  val: number
  color: string
  miss?: boolean
}

export const BREAKEVEN_LIGHT_META: Record<BreakevenLight, { label: string; tone: BaTone; desc: string }> = {
  loss: { label: '亏损', tone: 'neg', desc: '利润率 < 0%' },
  thin: { label: '薄利', tone: 'warn', desc: '利润率 0%–10%' },
  healthy: { label: '健康', tone: 'pos', desc: '利润率 ≥ 10%' },
}

export function computeBreakeven(data: BaTabResponseMap['breakeven'], state: BaViewState): BreakevenComputed {
  const site = (state && state.site) || 'ALL'
  const q = state && state.params && state.params.q ? String(state.params.q).trim().toLowerCase() : ''
  const meta = data.meta
  const vatMap = meta.vat || {}
  const commRate = meta.commission_rate || 0.15
  const marginLine = meta.margin_line || 0.1

  const costMap: Record<string, BaSkuUnitCostRow> = {}
  const costs = data.sku_unit_costs || []
  for (let i = 0; i < costs.length; i += 1) {
    costMap[costs[i]!.sku] = costs[i]!
  }

  const summary: Record<BreakevenLight, BreakevenBucketSummary> = {
    healthy: { count: 0, sales: 0, ad: 0, profit: 0, excess: 0 },
    thin: { count: 0, sales: 0, ad: 0, profit: 0, excess: 0 },
    loss: { count: 0, sales: 0, ad: 0, profit: 0, excess: 0 },
  }

  const rows: BreakevenRow[] = []
  const list = data.sku_site_periods || []
  for (let j = 0; j < list.length; j += 1) {
    const r = list[j]!
    const ad = r.cur_ad || 0
    const sales = r.cur_sales || 0
    if (ad <= 0 || sales <= 0) continue
    if (site !== 'ALL' && r.site !== site) continue
    if (q) {
      const hitSku = (r.sku || '').toLowerCase().includes(q)
      const hitAsin = (r.asins || '').toLowerCase().includes(q)
      if (!hitSku && !hitAsin) continue
    }

    const profit = r.cur_profit || 0
    const units = r.cur_units || 0
    const refund = r.cur_refund || 0
    const adSales = r.cur_ad_sales || 0
    const margin = profit / sales
    const light: BreakevenLight = margin >= marginLine ? 'healthy' : margin >= 0 ? 'thin' : 'loss'

    const tacosNow = ad / sales
    const tacosBe = (profit + ad) / sales
    const tacos10 = (profit + ad - marginLine * sales) / sales
    const acosNow = adSales > 0 ? ad / adSales : null
    const acosBe = adSales > 0 ? (profit + ad) / adSales : null

    const excessBe = Math.min(ad, Math.max(0, -profit))
    const excess10 = Math.min(ad, Math.max(0, marginLine * sales - profit))
    const excess = light === 'loss' ? excessBe : light === 'thin' ? excess10 : 0

    const vat = vatMap[r.site] || 0
    const vatFactor = vat / (1 + vat)
    const price = units > 0 ? sales / units : 0
    const c = costMap[r.sku]
    const hasCost = Boolean(c && c.purchase_cost != null && c.first_leg_cost != null)
    const purchase = hasCost ? c!.purchase_cost! : null
    const firstLeg = hasCost ? c!.first_leg_cost! : null
    const fba = hasCost ? (c!.fba_fee_cny || 0) : null
    const base = hasCost ? purchase! + firstLeg! + fba! : null
    const denomNoAd = 1 - commRate - vatFactor
    const minPriceNoAd = hasCost && denomNoAd > 0 ? base! / denomNoAd : null
    const denomCurAd = 1 - commRate - vatFactor - tacosNow
    const minPriceCurAd = hasCost && denomCurAd > 0 ? base! / denomCurAd : null
    const adRatioTooHigh = hasCost && denomCurAd <= 0

    const bucket = summary[light]
    bucket.count += 1
    bucket.sales += sales
    bucket.ad += ad
    bucket.profit += profit
    bucket.excess += excess

    rows.push({
      sku: r.sku,
      site: r.site,
      asins: r.asins || '',
      title: c ? c.title || '' : '',
      light,
      sales,
      ad,
      profit,
      units,
      refund,
      adSales,
      margin,
      tacosNow,
      tacosBe,
      tacos10,
      acosNow,
      acosBe,
      excessBe,
      excess10,
      excess,
      vat,
      vatFactor,
      price,
      hasCost,
      purchase,
      firstLeg,
      fba,
      minPriceNoAd,
      minPriceCurAd,
      adRatioTooHigh,
    })
  }

  rows.sort((a, b) => b.excess - a.excess || b.sales - a.sales)

  return { rows, summary, commRate, marginLine }
}

export function unitCostSegments(
  row: BreakevenRow,
  commRate: number,
  shortOther: boolean,
  palette: BaPalette,
): UnitCostSegment[] {
  const price = row.price
  const commU = commRate * price
  const vatU = price * row.vatFactor
  const adU = row.ad / row.units
  const refU = row.refund / row.units
  const profU = row.profit / row.units
  const purU = row.hasCost ? (row.purchase ?? 0) : 0
  const flU = row.hasCost ? (row.firstLeg ?? 0) : 0
  const fbaU = row.hasCost ? (row.fba ?? 0) : 0
  const otherU = price - (purU + flU + fbaU + commU + vatU + adU + refU + profU)
  const otherName = shortOther ? '其他/未拆解' : row.hasCost ? '其他/差额' : '未拆解(缺成本)'
  return [
    { name: '采购', val: purU, color: palette.series[0], miss: !row.hasCost },
    { name: '头程', val: flU, color: palette.series[1], miss: !row.hasCost },
    { name: 'FBA费', val: fbaU, color: palette.series[2], miss: !row.hasCost },
    { name: '佣金(估)', val: commU, color: palette.series[3] },
    { name: '增值税(估)', val: vatU, color: palette.series[4] },
    { name: '广告', val: adU, color: palette.series[5] },
    { name: '退款', val: refU, color: palette.series[6] },
    { name: 'ERP净利', val: profU, color: palette.series[7] },
    { name: otherName, val: otherU, color: palette.neutral },
  ]
}

export function buildScatterOption(rows: readonly BreakevenRow[], palette: BaPalette): EChartsCoreOption {
  let maxSales = 1
  let maxX = 25
  let maxY = 25
  for (const r of rows) {
    if (r.sales > maxSales) maxSales = r.sales
    const x = Math.min(80, r.tacosNow * 100)
    const y = Math.min(80, Math.max(-40, r.tacosBe * 100))
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  const diagMax = Math.max(15, Math.min(Math.ceil(maxX), Math.max(Math.ceil(maxY), 25)))
  const groups: Array<{ key: BreakevenLight; name: string; color: string }> = [
    { key: 'loss', name: '亏损(<0%)', color: palette.neg },
    { key: 'thin', name: '薄利(0-10%)', color: palette.warn },
    { key: 'healthy', name: '健康(≥10%)', color: palette.pos },
  ]
  return {
    tooltip: {
      trigger: 'item',
      formatter: (p: { data?: { row?: BreakevenRow } }) => {
        const r = p.data?.row
        if (!r) return ''
        const beTxt = r.tacosBe < 0 ? '不投也亏' : fmt.pct(r.tacosBe)
        return (
          `<b>${r.sku} · ${r.site}</b> [${BREAKEVEN_LIGHT_META[r.light].label}]<br/>` +
          `销售额：${fmt.cny(r.sales)} · 利润率：${fmt.pct(r.margin)}<br/>` +
          `现广告占总销售(TACoS) / 保本线：<b>${fmt.pct(r.tacosNow)} / ${beTxt}</b><br/>` +
          `超线广告：${fmt.cny(r.excess)}<br/><span style="color:${palette.pos}">点击载入试算器（再点直达）</span>`
        )
      },
    },
    legend: { top: 0, left: 0, itemWidth: 9, itemHeight: 9, textStyle: { color: palette.text } },
    grid: { left: 46, right: 16, top: 34, bottom: 34 },
    dataZoom: [
      { type: 'inside', xAxisIndex: 0, filterMode: 'none' },
      { type: 'inside', yAxisIndex: 0, filterMode: 'none' },
    ],
    xAxis: {
      type: 'value',
      name: '现广告占总销售 TACoS %',
      nameLocation: 'middle',
      nameGap: 20,
      min: 0,
      max: Math.min(80, Math.ceil(maxX + 2)),
      axisLabel: { fontSize: 10, color: palette.text, formatter: '{value}%' },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    yAxis: {
      type: 'value',
      name: '保本 TACoS %',
      min: -35,
      max: Math.min(80, Math.ceil(maxY + 4)),
      axisLabel: { fontSize: 10, color: palette.text, formatter: '{value}%' },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    series: groups.map((g, idx) => {
      const pts = rows
        .filter((r) => r.light === g.key)
        .map((r) => ({
          value: [Number(Math.min(80, r.tacosNow * 100).toFixed(2)), Number(Math.min(80, Math.max(-35, r.tacosBe * 100)).toFixed(2)), r.sales],
          row: r,
        }))
      return {
        name: g.name,
        type: 'scatter',
        data: pts,
        symbolSize: (val: number[]) => Math.max(6, Math.min(24, 5 + Math.sqrt((val[2] || 0) / maxSales) * 18)),
        itemStyle: { color: g.color, opacity: 0.78 },
        ...(idx === 0
          ? {
              markLine: {
                silent: true,
                symbol: ['none', 'none'],
                lineStyle: { color: palette.neg, type: 'dashed', width: 1.4 },
                label: { show: true, position: 'insideEndBottom', formatter: 'y=x 保本线（右下=超投）', fontSize: 10, color: palette.text },
                data: [[{ coord: [0, 0] }, { coord: [diagMax, diagMax] }]],
              },
            }
          : {}),
      }
    }),
  }
}

export function buildTopExcessOption(
  rows: readonly BreakevenRow[],
  palette: BaPalette,
): { list: BreakevenRow[]; option: EChartsCoreOption } {
  const top = rows.filter((r) => r.excess > 0).slice(0, 12)
  const labels = top.map((r) => `${r.sku}·${r.site}`)
  const groups: Array<{ key: 'loss' | 'thin'; name: string; color: string }> = [
    { key: 'loss', name: '亏损（超保本线）', color: palette.neg },
    { key: 'thin', name: '薄利（超10%线）', color: palette.warn },
  ]
  return {
    list: top,
    option: {
      tooltip: {
        trigger: 'item',
        formatter: (p: { data?: { row?: BreakevenRow } }) => {
          const r = p.data?.row
          if (!r) return ''
          return (
            `<b>${r.sku} · ${r.site}</b> [${BREAKEVEN_LIGHT_META[r.light].label}]<br/>` +
            `超线广告：<b>${fmt.cny(r.excess)}</b><br/>` +
            `广告费：${fmt.cny(r.ad)} · 净利：${fmt.cny(r.profit)}<br/>` +
            `<span style="color:${palette.pos}">点击载入试算器（再点直达）</span>`
          )
        },
      },
      legend: { top: 0, left: 0, itemWidth: 9, itemHeight: 9, textStyle: { color: palette.text } },
      grid: { left: 10, right: 62, top: 30, bottom: 20, containLabel: true },
      xAxis: {
        type: 'value',
        axisLabel: { fontSize: 10, color: palette.text, formatter: (v: number) => fmt.axisCny(v) },
        splitLine: { lineStyle: { color: palette.grid } },
      },
      yAxis: {
        type: 'category',
        data: labels,
        inverse: true,
        axisLabel: { fontSize: 10, color: palette.text, fontFamily: palette.fontMono },
      },
      series: groups.map((g) => ({
        name: g.name,
        type: 'bar',
        stack: 'ex',
        barMaxWidth: 13,
        itemStyle: { color: g.color, borderRadius: [0, 3, 3, 0] },
        label: {
          show: true,
          position: 'right',
          fontSize: 10,
          color: palette.text,
          formatter: (p: { value?: number }) => (p.value ? fmt.cny(p.value) : ''),
        },
        data: top.map((r) => (r.light === g.key ? { value: Math.round(r.excess), row: r } : null)),
      })),
    },
  }
}

export function buildTopSellersCostOption(
  rows: readonly BreakevenRow[],
  commRate: number,
  palette: BaPalette,
): { list: BreakevenRow[]; option: EChartsCoreOption } | null {
  const top8 = rows
    .filter((r) => r.units > 0 && r.price > 0)
    .slice()
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 8)
  if (!top8.length) return null
  const segLists = top8.map((r) => unitCostSegments(r, commRate, true, palette))
  const segNames = segLists[0]!.map((s) => ({ name: s.name, color: s.color }))
  const yLabels = top8.map((r) => `${r.sku}·${r.site}${r.hasCost ? '' : '*'}`)
  return {
    list: top8,
    option: {
      tooltip: {
        trigger: 'item',
        formatter: (p: { dataIndex: number; seriesIndex: number; seriesName: string }) => {
          const r = top8[p.dataIndex]
          const seg = segLists[p.dataIndex]?.[p.seriesIndex]
          if (!r || !seg) return ''
          return (
            `<b>${r.sku} · ${r.site}</b>（均价 ${fmt.cny(r.price)}）<br/>` +
            `${p.seriesName}：<b>${fmt.cny(seg.val)}/件</b>（占售价 ${fmt.pct(seg.val / r.price, 1)}）` +
            (seg.miss ? '<br/>*缺采购/头程/FBA成本' : '')
          )
        },
      },
      legend: { bottom: 0, type: 'scroll', itemWidth: 9, itemHeight: 8, textStyle: { fontSize: 10, color: palette.text } },
      grid: { left: 10, right: 16, top: 8, bottom: 36, containLabel: true },
      xAxis: {
        type: 'value',
        axisLabel: { fontSize: 10, color: palette.text, formatter: '¥{value}' },
        splitLine: { lineStyle: { color: palette.grid } },
      },
      yAxis: {
        type: 'category',
        data: yLabels,
        inverse: true,
        axisLabel: { fontSize: 10, color: palette.text, fontFamily: palette.fontMono },
      },
      series: segNames.map((sn, sIdx) => ({
        name: sn.name,
        type: 'bar',
        stack: 'u8',
        barMaxWidth: 14,
        itemStyle: { color: sn.color, borderColor: palette.surface, borderWidth: 1.5, borderRadius: 2 },
        data: segLists.map((list) => Number(list[sIdx]!.val.toFixed(2))),
      })),
    },
  }
}

export function buildUnitCostBarOption(row: BreakevenRow, commRate: number, palette: BaPalette): EChartsCoreOption {
  const segs = unitCostSegments(row, commRate, false, palette)
  return {
    tooltip: {
      trigger: 'item',
      formatter: (p: { seriesName: string; value: number }) =>
        `${p.seriesName}：<b>${fmt.cny(p.value)}/件</b>（占 ${fmt.pct(p.value / row.price)}）`,
    },
    legend: { bottom: 0, type: 'scroll', itemWidth: 9, itemHeight: 8, textStyle: { fontSize: 10, color: palette.text } },
    grid: { left: 8, right: 14, top: 8, bottom: 38 },
    xAxis: { type: 'value', axisLabel: { fontSize: 10, color: palette.text, formatter: '¥{value}' }, splitLine: { lineStyle: { color: palette.grid } } },
    yAxis: { type: 'category', data: ['单件'], show: false },
    series: segs.map((it) => ({
      name: it.name,
      type: 'bar',
      stack: 'u1',
      barWidth: 16,
      itemStyle: { color: it.color, borderColor: palette.surface, borderWidth: 1.5, borderRadius: 2 },
      data: [Number(it.val.toFixed(2))],
    })),
  }
}

export function buildSimCurveOption(
  row: BreakevenRow,
  commRate: number,
  marginLine: number,
  simPricePct: number,
  simTacos: number,
  palette: BaPalette,
): EChartsCoreOption {
  const delta = (simPricePct || 0) / 100
  const newSales = row.sales * (1 + delta)
  const baseProfit = row.profit + (newSales - row.sales) * (1 - commRate - row.vatFactor) + row.ad
  const maxT = Math.max(40, Math.ceil((simTacos || 0) + 4), Math.ceil(row.tacosNow * 100 + 2))
  const pts: Array<[number, number]> = []
  for (let t = 0; t <= maxT; t += 1) {
    pts.push([t, Math.round(baseProfit - (t / 100) * newSales)])
  }
  const simProfit = Math.round(baseProfit - ((simTacos || 0) / 100) * newSales)
  const curT = row.tacosNow * 100
  const beT = newSales > 0 ? (baseProfit / newSales) * 100 : -1
  const t10 = newSales > 0 ? ((baseProfit - marginLine * newSales) / newSales) * 100 : -1
  const marks: Array<Record<string, unknown>> = [
    {
      yAxis: 0,
      lineStyle: { color: palette.neutral, type: 'dashed', width: 1.2 },
      label: { show: true, position: 'insideEndTop', formatter: '保本 ¥0', fontSize: 10, color: palette.text },
    },
  ]
  if (curT >= 0 && curT <= maxT) {
    marks.push({
      xAxis: Number(curT.toFixed(1)),
      lineStyle: { color: palette.warn, type: 'dashed' },
      label: { show: true, position: 'end', formatter: `现${curT.toFixed(1)}%`, fontSize: 9.5, color: palette.text },
    })
  }
  if (beT >= 0 && beT <= maxT) {
    marks.push({
      xAxis: Number(beT.toFixed(1)),
      lineStyle: { color: palette.neg, type: 'dashed' },
      label: { show: true, position: 'insideEndTop', formatter: `保本${beT.toFixed(1)}%`, fontSize: 9.5, color: palette.text },
    })
  }
  if (t10 >= 0 && t10 <= maxT) {
    marks.push({
      xAxis: Number(t10.toFixed(1)),
      lineStyle: { color: palette.pos, type: 'dashed' },
      label: { show: true, position: 'insideEndBottom', formatter: `10%线${t10.toFixed(1)}%`, fontSize: 9.5, color: palette.text },
    })
  }
  return {
    tooltip: {
      trigger: 'axis',
      formatter: (params: Array<{ data?: [number, number] }>) => {
        const pt = params[0]?.data
        if (!pt) return ''
        const m = newSales > 0 ? pt[1] / newSales : 0
        return `广告占总销售(TACoS)：<b>${pt[0]}%</b><br/>估算净利：<b>${fmt.cny(pt[1])}</b>（利润率 ${fmt.pct(m)}）`
      },
    },
    grid: { left: 50, right: 16, top: 22, bottom: 28 },
    xAxis: {
      type: 'value',
      min: 0,
      max: maxT,
      name: '广告占总销售 TACoS%',
      nameLocation: 'middle',
      nameGap: 17,
      axisLabel: { fontSize: 10, color: palette.text, formatter: '{value}%' },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    yAxis: {
      type: 'value',
      axisLabel: { fontSize: 10, color: palette.text, formatter: (v: number) => fmt.axisCny(v) },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    series: [
      {
        name: '估算净利',
        type: 'line',
        showSymbol: false,
        lineStyle: { width: 2.2, color: palette.pos },
        itemStyle: { color: palette.pos },
        markLine: { silent: true, symbol: ['none', 'none'], data: marks },
        markPoint: {
          symbolSize: 10,
          symbol: 'circle',
          itemStyle: { color: simProfit >= 0 ? palette.pos : palette.neg, borderColor: palette.surface, borderWidth: 2 },
          label: { show: false },
          data: [{ coord: [Number((simTacos || 0).toFixed(1)), simProfit] }],
        },
        data: pts,
      },
    ],
  }
}

export function buildBreakevenActions(
  res: BreakevenComputed,
  onPickSku: (row: BreakevenRow) => void,
): BaActionItem[] {
  const acts: BaActionItem[] = []
  const canSaveByAd = res.rows.filter((r) => r.light === 'loss' && r.tacosBe >= 0).sort((a, b) => b.excessBe - a.excessBe)
  canSaveByAd.slice(0, 2).forEach((r, idx) => {
    acts.push({
      tone: 'neg',
      tag: `${idx === 0 ? '头号超投' : '二号超投'} · 亏损`,
      money: `超保本 ${fmt.cny(r.excessBe)}`,
      title: `将 ${r.sku}·${r.site} 的广告占总销售（TACoS）从 ${fmt.pct(r.tacosNow)} 压向保本线 ${fmt.pct(r.tacosBe)}`,
      detail: `当前销售 ${fmt.cny(r.sales)}、广告费 ${fmt.cny(r.ad)}、净亏 ${fmt.cny(r.profit)}（压广告也会少单，超线额为理论上界）。`,
      cta: '载入试算',
      onAction: () => onPickSku(r),
    })
  })
  const noAdStillLoss = res.rows.filter((r) => r.light === 'loss' && r.tacosBe < 0).sort((a, b) => a.profit - b.profit)
  if (noAdStillLoss.length) {
    const naLoss = noAdStillLoss.reduce((s, r) => s + r.profit, 0)
    const r0 = noAdStillLoss[0]!
    acts.push({
      tone: 'neg',
      tag: '不投也亏 · 需提价/停投',
      money: `净亏 ${fmt.wan(naLoss)}`,
      title: `立即停掉或提价修复 ${noAdStillLoss.slice(0, 3).map((r) => `${r.sku}·${r.site}`).join('、')} 等 ${noAdStillLoss.length} 个负毛利品`,
      detail: `首项 ${r0.sku}·${r0.site} 均价 ${fmt.cny(r0.price)}${r0.hasCost ? `，不投广告最低保本价（估算）需 ${fmt.cny(r0.minPriceNoAd)}` : '（缺采购成本）'}。`,
      cta: '试算提价',
      onAction: () => onPickSku(r0),
    })
  }
  const thinOver = res.rows.filter((r) => r.light === 'thin' && r.excess10 > 0).sort((a, b) => b.excess10 - a.excess10)
  if (thinOver.length) {
    const thSum = thinOver.reduce((s, r) => s + r.excess10, 0)
    const t0 = thinOver[0]!
    acts.push({
      tone: 'warn',
      tag: '薄利提效 · 冲10%线',
      money: `超10%线 ${fmt.wan(thSum)}`,
      title: `微调 ${thinOver.slice(0, 3).map((r) => `${r.sku}·${r.site}`).join('、')} 等 ${thinOver.length} 个薄利品的广告占广告销售（ACoS）/ 广告占总销售（TACoS）`,
      detail: `首项 ${t0.sku}·${t0.site} 现利润率 ${fmt.pct(t0.margin)}，距 10% 目标线广告超投 ${fmt.cny(t0.excess10)}。`,
      cta: '载入试算',
      onAction: () => onPickSku(t0),
    })
  }
  const missCost = res.rows.filter((r) => !r.hasCost)
  if (missCost.length && acts.length < 5) {
    const mcSales = missCost.reduce((s, r) => s + r.sales, 0)
    acts.push({
      tone: 'info',
      tag: '补齐成本档案',
      money: `涉及销 ${fmt.wan(mcSales)}`,
      title: `补录 ${missCost.slice(0, 3).map((r) => r.sku).join('、')} 等 ${missCost.length} 条缺采购/头程成本记录`,
      detail: '当前成本仅覆盖约 85% SKU，缺成本项暂无法给出最低保本售价（估算）。',
      cta: '看首项',
      onAction: () => onPickSku(missCost[0]!),
    })
  }
  return acts.slice(0, 5)
}

const breakevenTab: BaTabDefinition<'breakeven', BreakevenComputed> = {
  id: 'breakeven',
  title: '盈亏平衡',
  compute: computeBreakeven,
  component: BreakevenTab,
}

export default breakevenTab
