import type { EChartsCoreOption } from 'echarts/core'
import type { BaFin063WaterfallRow, BaProfitGrain, BaSiteId, BaTabId, BaTabResponseMap } from '../../api/businessAnalysis'
import { fmt } from './baFormat'
import type { BaPalette } from './baColors'
import type { BaActionItem } from './baUiTypes'
import type { BaNavParams, BaTabDefinition, BaViewState } from './tabRegistry'
import ProfitTab from './ProfitTab.vue'

// F1's BaFin063WaterfallRow omits promo_in_sales added in 0046; extended locally per card F3.
export type ProfitWaterfallRow = BaFin063WaterfallRow & {
  promo_in_sales?: number
}

export const PROFIT_COST_LINES = [
  { key: 'purchase', label: '采购', highlight: true },
  { key: 'freight', label: '头程', highlight: false },
  { key: 'commission', label: '佣金', highlight: false },
  { key: 'fba_fee', label: 'FBA配送', highlight: false },
  { key: 'storage', label: '仓储', highlight: false },
  { key: 'ads', label: '广告', highlight: true },
  { key: 'refunds', label: '退款', highlight: false },
  { key: 'tax_net', label: '税差', highlight: false },
  { key: 'other', label: '其他', highlight: false },
] as const

export type ProfitCostLineKey = (typeof PROFIT_COST_LINES)[number]['key']

export const PROFIT_GRAIN_OPTIONS: ReadonlyArray<{ id: BaProfitGrain; label: string }> = [
  { id: 'asin', label: 'ASIN' },
  { id: 'category', label: '品类' },
  { id: 'father_asin', label: '父ASIN' },
  { id: 'spu', label: 'SPU' },
  { id: 'sku', label: 'SKU' },
  { id: 'msku', label: 'MSKU' },
]

const FX_CURS = ['EUR', 'GBP', 'SEK'] as const

export interface ProfitAsinAnomalyRow {
  asin: string
  title: string
  hasTitle: boolean
  s09: number
  s11: number
  p09: number
  p11: number
  profitDrop: number
  m09: number | null
  m11: number | null
  adShare11: number | null
  cogsChg: number | null
}

export interface ProfitFxDetail {
  cur: string
  r09: number | undefined
  rM: number | undefined
  rateChg: number
  share: number
  pts: number
}

export interface ProfitFxHit {
  month: string
  cogsPct: number
  totalPts: number
  wanImpact: number
  details: ProfitFxDetail[]
}

export interface ProfitMonthSummary {
  month: string
  finProfitWan: number
  opsProfitWan: number
  margin: number
}

export interface ProfitComputed {
  excl: ProfitWaterfallRow[]
  allCur: ProfitWaterfallRow[]
  months: string[]
  firstMonth: string
  lastMonth: string
  opsMap: Record<string, number>
  opsAllMap: Record<string, number>
  fxMap: Record<string, Record<string, number>>
  fxMonths: string[]
  curSalesByMonth: Record<string, Record<string, number>>
  calcFxHit: (wfRow: ProfitWaterfallRow) => ProfitFxHit
  topDrop: ProfitAsinAnomalyRow[]
  topNovLoss: ProfitAsinAnomalyRow[]
  summary: { months: ProfitMonthSummary[] }
}

export function shortYm(ym: string): string {
  const m = Number.parseInt(String(ym).slice(5, 7), 10)
  return Number.isNaN(m) ? ym : `${m}月`
}

export function computeProfit(data: BaTabResponseMap['profit'], state: BaViewState): ProfitComputed {
  const site: BaSiteId = (state && state.site) || 'ALL'
  const wfAll = data.fin063_waterfall || { excluding_pln: [], all_currencies: [] }
  const excl = (wfAll.excluding_pln || []) as ProfitWaterfallRow[]
  const allCur = (wfAll.all_currencies || []) as ProfitWaterfallRow[]

  const metaMonths = data.meta?.windows?.finance_months
  const wfSource = excl.length > 0 ? excl : allCur
  const months =
    metaMonths && metaMonths.length > 0
      ? [...metaMonths]
      : wfSource.map((w) => w.month)
  const firstMonth = months[0] ?? ''
  const lastMonth = months[months.length - 1] ?? ''

  const opsMap: Record<string, number> = {}
  const opsAllMap: Record<string, number> = {}
  const cms = data.country_month_sales || []
  for (let i = 0; i < cms.length; i += 1) {
    const r = cms[i]!
    if (site !== 'ALL' && r.site !== site) continue
    opsAllMap[r.month] = (opsAllMap[r.month] || 0) + (r.profit || 0)
    if (r.site === 'PL') continue
    opsMap[r.month] = (opsMap[r.month] || 0) + (r.profit || 0)
  }

  const fxMap: Record<string, Record<string, number>> = {}
  const fxMonthsSet = new Set<string>()
  const fxList = data.fx_monthly || []
  for (let f = 0; f < fxList.length; f += 1) {
    const fr = fxList[f]!
    if (!fxMap[fr.currency]) fxMap[fr.currency] = {}
    fxMap[fr.currency]![fr.month] = fr.rate
    fxMonthsSet.add(fr.month)
  }
  const fxMonths = [...fxMonthsSet].sort()

  const curSalesByMonth: Record<string, Record<string, number>> = {}
  const asinMap: Record<
    string,
    { asin: string; s09: number; p09: number; a09: number; c09: number; s11: number; p11: number; a11: number; c11: number }
  > = {}
  const finRows = data.fin063_asin_month || []
  for (let k = 0; k < finRows.length; k += 1) {
    const row = finRows[k]!
    const rate = fxMap[row.cur]?.[row.m] || 1
    const sCny = (row.sales || 0) * rate
    const pCny = (row.profit || 0) * rate
    const aCny = (row.ads || 0) * rate
    const cCny = (row.cogs || 0) * rate

    if (!curSalesByMonth[row.m]) curSalesByMonth[row.m] = {}
    curSalesByMonth[row.m]![row.cur] = (curSalesByMonth[row.m]![row.cur] || 0) + sCny

    if (row.m === firstMonth || row.m === lastMonth) {
      if (!asinMap[row.asin]) {
        asinMap[row.asin] = { asin: row.asin, s09: 0, p09: 0, a09: 0, c09: 0, s11: 0, p11: 0, a11: 0, c11: 0 }
      }
      const agg = asinMap[row.asin]!
      if (row.m === firstMonth) {
        agg.s09 += sCny
        agg.p09 += pCny
        agg.a09 += aCny
        agg.c09 += cCny
      }
      if (row.m === lastMonth) {
        agg.s11 += sCny
        agg.p11 += pCny
        agg.a11 += aCny
        agg.c11 += cCny
      }
    }
  }

  const titleMap: Record<string, string> = {}
  const asins12m = data.asin_site_12m || []
  for (let t = 0; t < asins12m.length; t += 1) {
    const ar = asins12m[t]!
    if (!titleMap[ar.asin] && ar.title) titleMap[ar.asin] = ar.title
  }

  const allAsins: ProfitAsinAnomalyRow[] = Object.keys(asinMap).map((asin) => {
    const x = asinMap[asin]!
    const m09 = x.s09 > 0 ? x.p09 / x.s09 : null
    const m11 = x.s11 > 0 ? x.p11 / x.s11 : null
    const adShare11 = x.s11 > 0 ? Math.abs(x.a11) / x.s11 : null
    const cogs09 = x.s09 > 0 ? Math.abs(x.c09) / x.s09 : null
    const cogs11 = x.s11 > 0 ? Math.abs(x.c11) / x.s11 : null
    const cogsChg = cogs11 != null && cogs09 != null ? cogs11 - cogs09 : null
    return {
      asin,
      title: titleMap[asin] || '—',
      hasTitle: Boolean(titleMap[asin]),
      s09: x.s09,
      s11: x.s11,
      p09: x.p09,
      p11: x.p11,
      profitDrop: x.p11 - x.p09,
      m09,
      m11,
      adShare11,
      cogsChg,
    }
  })

  const topDrop = allAsins.slice().sort((a, b) => a.profitDrop - b.profitDrop).slice(0, 15)
  const topNovLoss = allAsins.slice().sort((a, b) => a.p11 - b.p11).slice(0, 15)

  function calcFxHit(wfRow: ProfitWaterfallRow): ProfitFxHit {
    const m = wfRow.month
    const byCur = curSalesByMonth[m] || {}
    let totalS = 0
    for (const c of FX_CURS) totalS += byCur[c] || 0
    const cogsPct = Math.abs(wfRow.purchase) + Math.abs(wfRow.freight)
    const details: ProfitFxDetail[] = []
    let totalPts = 0
    for (const c of FX_CURS) {
      const r09 = firstMonth ? fxMap[c]?.[firstMonth] : undefined
      const rM = fxMap[c]?.[m]
      const share = totalS > 0 ? (byCur[c] || 0) / totalS : 0
      const pts = r09 && rM ? share * cogsPct * (1 - rM / r09) : 0
      totalPts += pts
      details.push({ cur: c, r09, rM, rateChg: r09 && rM ? rM / r09 - 1 : 0, share, pts })
    }
    return { month: m, cogsPct, totalPts, wanImpact: (-totalPts * wfRow.sales_ex_vat_wan) / 100, details }
  }

  const monthsSummary: ProfitMonthSummary[] = excl.map((w) => ({
    month: w.month,
    finProfitWan: w.profit_wan,
    opsProfitWan: Number(((opsMap[w.month] || 0) / 10000).toFixed(1)),
    margin: w.margin,
  }))

  return {
    excl,
    allCur,
    months,
    firstMonth,
    lastMonth,
    opsMap,
    opsAllMap,
    fxMap,
    fxMonths,
    curSalesByMonth,
    calcFxHit,
    topDrop,
    topNovLoss,
    summary: { months: monthsSummary },
  }
}

function costColors(palette: BaPalette): string[] {
  const s = palette.series
  return [s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], palette.neutral]
}

export function buildMarginBridgeOption(
  wFirst: ProfitWaterfallRow,
  wTarget: ProfitWaterfallRow,
  palette: BaPalette,
): EChartsCoreOption {
  const fLabel = shortYm(wFirst.month)
  const tLabel = shortYm(wTarget.month)
  const items = PROFIT_COST_LINES.map((cl) => {
    const v09 = -(wFirst[cl.key] || 0)
    const v11 = -(wTarget[cl.key] || 0)
    const impact = Number(((wTarget[cl.key] || 0) - (wFirst[cl.key] || 0)).toFixed(2))
    return { label: cl.label, v09, v11, impact }
  }).sort((a, b) => a.impact - b.impact)
  const minImpact = Math.min(0, ...items.map((it) => it.impact))
  const labels = items.map((it) => it.label)
  return {
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number }) => {
        const it = items[p.dataIndex]
        if (!it) return ''
        return (
          `<b>${it.label}</b>（${it.impact < 0 ? '成本上升拖累' : '成本下降改善'}）<br/>` +
          `${fLabel}占比 ${it.v09.toFixed(1)}% → ${tLabel}占比 ${it.v11.toFixed(1)}%<br/>` +
          `利润率影响：<b>${it.impact > 0 ? '+' : ''}${it.impact.toFixed(1)} 个百分点</b>`
        )
      },
    },
    legend: { top: 0, left: 0, itemWidth: 9, itemHeight: 8, textStyle: { color: palette.text } },
    grid: { left: 66, right: 54, top: 30, bottom: 22 },
    xAxis: {
      type: 'value',
      name: '百分点',
      min: minImpact < 0 ? Number((minImpact * 1.32 - 0.5).toFixed(1)) : 0,
      axisLabel: { fontSize: 10, color: palette.text },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    yAxis: {
      type: 'category',
      data: labels,
      inverse: true,
      axisLabel: { fontSize: 11, fontWeight: 600, color: palette.text },
    },
    series: [
      {
        name: '成本上升（拖累）',
        type: 'bar',
        stack: 'br',
        barMaxWidth: 13,
        itemStyle: { color: palette.neg, borderRadius: [3, 0, 0, 3] },
        label: {
          show: true,
          position: 'left',
          fontSize: 10,
          color: palette.text,
          formatter: (p: { value?: number | null }) => (p.value != null ? p.value.toFixed(1) : ''),
        },
        data: items.map((it) => (it.impact < 0 ? it.impact : null)),
      },
      {
        name: '成本下降（改善）',
        type: 'bar',
        stack: 'br',
        barMaxWidth: 13,
        itemStyle: { color: palette.pos, borderRadius: [0, 3, 3, 0] },
        label: {
          show: true,
          position: 'right',
          fontSize: 10,
          color: palette.text,
          formatter: (p: { value?: number | null }) => (p.value != null ? `+${p.value.toFixed(1)}` : ''),
        },
        data: items.map((it) => (it.impact >= 0 ? it.impact : null)),
      },
    ],
  }
}

export function buildHundredStackOption(wfList: readonly ProfitWaterfallRow[], palette: BaPalette): EChartsCoreOption {
  const pal = costColors(palette)
  const months = wfList.map((w) => w.month)
  const minMargin = Math.min(0, ...wfList.map((w) => w.margin))
  const series: Record<string, unknown>[] = PROFIT_COST_LINES.map((cl, idx) => ({
    name: cl.label,
    type: 'bar',
    stack: 'h100',
    barMaxWidth: 24,
    itemStyle: { color: pal[idx], borderColor: palette.surface, borderWidth: 1.5, borderRadius: 2 },
    data: wfList.map((w) => Number((-(w[cl.key] || 0)).toFixed(1))),
  }))
  series.push({
    name: '净利',
    type: 'bar',
    stack: 'h100',
    barMaxWidth: 24,
    data: wfList.map((w) => ({
      value: Number(w.margin.toFixed(1)),
      itemStyle: {
        color: w.margin >= 0 ? palette.pos : palette.neg,
        borderColor: palette.surface,
        borderWidth: 1.5,
        borderRadius: 2,
      },
      label: {
        show: true,
        position: w.margin >= 0 ? 'right' : 'left',
        fontSize: 10,
        fontWeight: 700,
        color: w.margin >= 0 ? palette.pos : palette.text,
        formatter: `利 ${w.margin.toFixed(1)}`,
      },
    })),
  })
  return {
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number; seriesName: string; value: number }) => {
        const w = wfList[p.dataIndex]
        if (!w) return ''
        const wan = ((p.value * w.sales_ex_vat_wan) / 100).toFixed(1)
        return `<b>${w.month} · ${p.seriesName}</b><br/>每 100 元占：<b>${p.value.toFixed(1)} 元</b>（折合 ${wan} 万）`
      },
    },
    legend: { bottom: 0, type: 'scroll', itemWidth: 9, itemHeight: 8, textStyle: { fontSize: 10, color: palette.text } },
    grid: { left: 66, right: 54, top: 10, bottom: 38 },
    xAxis: {
      type: 'value',
      min: minMargin < 0 ? Math.floor(minMargin - 22) : 0,
      axisLabel: { fontSize: 10, color: palette.text, formatter: '{value}元' },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    yAxis: {
      type: 'category',
      data: months,
      inverse: true,
      axisLabel: { fontSize: 11, fontWeight: 600, color: palette.text },
    },
    series,
  }
}

export function buildWaterfallOption(
  w: ProfitWaterfallRow,
  unit: 'pct' | 'wan',
  palette: BaPalette,
): EChartsCoreOption {
  const isWan = unit === 'wan'
  const scale = isWan ? w.sales_ex_vat_wan / 100 : 1
  const startVal = isWan ? Number(w.sales_ex_vat_wan.toFixed(1)) : 100
  const endVal = isWan ? Number(w.profit_wan.toFixed(1)) : w.margin
  const cats = ['不含税销售']
  const rawPcts = [100]
  const rawVals = [startVal]
  const basePos = [0]
  const valPos = [startVal]
  const baseNeg = [0]
  const valNeg = [0]
  const colorsPos = [palette.info]
  const colorsNeg = [palette.info]
  let cur = startVal
  for (const cl of PROFIT_COST_LINES) {
    const pct = w[cl.key] || 0
    const v = Number((pct * scale).toFixed(2))
    const prev = cur
    const next = Number((cur + v).toFixed(2))
    const col = v >= 0 ? palette.pos : palette.neg
    cats.push(cl.label)
    rawPcts.push(pct)
    rawVals.push(v)
    if (prev >= 0 && next >= 0) {
      basePos.push(Math.min(prev, next))
      valPos.push(Number(Math.abs(v).toFixed(2)))
      baseNeg.push(0)
      valNeg.push(0)
    } else if (prev <= 0 && next <= 0) {
      basePos.push(0)
      valPos.push(0)
      baseNeg.push(Math.max(prev, next))
      valNeg.push(Number((-Math.abs(v)).toFixed(2)))
    } else {
      basePos.push(0)
      valPos.push(Number(Math.max(prev, next).toFixed(2)))
      baseNeg.push(0)
      valNeg.push(Number(Math.min(prev, next).toFixed(2)))
    }
    colorsPos.push(col)
    colorsNeg.push(col)
    cur = next
  }
  cats.push(isWan ? '净利' : '利润率')
  rawPcts.push(w.margin)
  rawVals.push(endVal)
  basePos.push(0)
  baseNeg.push(0)
  if (endVal >= 0) {
    valPos.push(endVal)
    valNeg.push(0)
  } else {
    valPos.push(0)
    valNeg.push(endVal)
  }
  colorsPos.push(palette.info)
  colorsNeg.push(palette.neg)
  const suf = isWan ? '万' : '%'
  const minNeg = Math.min(0, ...baseNeg.map((b, i) => b + (valNeg[i] || 0)))
  return {
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number }) => {
        const i = p.dataIndex
        const pct = rawPcts[i] ?? 0
        const wan = (i === cats.length - 1 ? w.profit_wan : (pct * w.sales_ex_vat_wan) / 100).toFixed(1)
        return `<b>${cats[i]}</b><br/>占比：<b>${pct.toFixed(1)}%</b> · 金额：<b>${wan} 万</b>`
      },
    },
    grid: { left: 68, right: 54, top: 8, bottom: 20 },
    xAxis: {
      type: 'value',
      min: minNeg < 0 ? Math.floor(minNeg - (isWan ? Math.max(8, Math.abs(minNeg) * 0.4) : 18)) : 0,
      axisLabel: { fontSize: 10, color: palette.text, formatter: `{value}${suf}` },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: cats,
      axisLabel: { fontSize: 10.5, fontWeight: 600, color: palette.text },
    },
    series: [
      { type: 'bar', stack: 'wf', silent: true, itemStyle: { color: 'transparent' }, data: basePos },
      {
        type: 'bar',
        stack: 'wf',
        barMaxWidth: 13,
        labelLayout: { hideOverlap: false },
        data: valPos.map((v, i) => ({
          value: v,
          itemStyle: { color: colorsPos[i], borderRadius: 2 },
          label: {
            show: v > 0 && !((valNeg[i] ?? 0) < 0),
            position: 'right',
            fontSize: 9.5,
            color: palette.text,
            formatter: `${i > 0 && i < cats.length - 1 && (rawVals[i] ?? 0) > 0 ? '+' : ''}${(rawVals[i] ?? 0).toFixed(1)}${suf}`,
          },
        })),
      },
      { type: 'bar', stack: 'wf', silent: true, itemStyle: { color: 'transparent' }, data: baseNeg },
      {
        type: 'bar',
        stack: 'wf',
        barMaxWidth: 13,
        labelLayout: { hideOverlap: false },
        data: valNeg.map((v, i) => ({
          value: v,
          itemStyle: { color: colorsNeg[i], borderRadius: 2 },
          label: {
            show: v < 0,
            position: 'left',
            fontSize: 9.5,
            color: palette.text,
            formatter: `${(rawVals[i] ?? 0).toFixed(1)}${suf}`,
          },
        })),
      },
    ],
  }
}

export function buildTrendOption(wfList: readonly ProfitWaterfallRow[], palette: BaPalette): EChartsCoreOption {
  const months = wfList.map((w) => w.month)
  const pal = costColors(palette)
  return {
    tooltip: { trigger: 'axis' },
    legend: { bottom: 0, type: 'scroll', itemWidth: 9, itemHeight: 8, textStyle: { fontSize: 10, color: palette.text } },
    grid: { left: 46, right: 18, top: 18, bottom: 38 },
    xAxis: { type: 'category', data: months, axisLabel: { fontSize: 10.5, color: palette.text } },
    yAxis: {
      type: 'value',
      name: '占比%',
      axisLabel: { fontSize: 10, color: palette.text, formatter: '{value}%' },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    series: PROFIT_COST_LINES.map((cl, idx) => ({
      name: `${cl.label}${cl.highlight ? '(重点)' : ''}`,
      type: 'line',
      symbolSize: cl.highlight ? 6 : 4,
      lineStyle: { width: cl.highlight ? 2.4 : 1.2, color: pal[idx], type: cl.highlight ? 'solid' : 'dashed' },
      itemStyle: { color: pal[idx] },
      label: cl.highlight
        ? { show: true, position: cl.key === 'ads' ? 'bottom' : 'top', fontSize: 10, fontWeight: 600, color: palette.text, formatter: '{c}%' }
        : { show: false },
      data: wfList.map((w) => Number((-(w[cl.key] || 0)).toFixed(1))),
    })),
  }
}

export function buildReconOption(
  wfList: readonly ProfitWaterfallRow[],
  opsMap: Record<string, number>,
  exclPlLabel: boolean,
  palette: BaPalette,
): EChartsCoreOption {
  const opsName = exclPlLabel ? '经营下单净利(不含PL)' : '经营下单净利(072)'
  return {
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (ps: Array<{ axisValue: string; marker: string; seriesName: string; value: number }>) => {
        if (!ps.length) return ''
        const lines = [`<b>${ps[0]!.axisValue} 口径对账</b>`]
        for (const p of ps) lines.push(`${p.marker}${p.seriesName}：<b>${p.value} 万</b>`)
        return lines.join('<br/>')
      },
    },
    legend: { top: 0, left: 0, itemWidth: 10, itemHeight: 8, textStyle: { color: palette.text } },
    grid: { left: 46, right: 16, top: 34, bottom: 24 },
    xAxis: { type: 'category', data: wfList.map((w) => w.month), axisLabel: { fontSize: 11, color: palette.text } },
    yAxis: { type: 'value', name: '万元', axisLabel: { fontSize: 10, color: palette.text }, splitLine: { lineStyle: { color: palette.grid } } },
    series: [
      {
        name: '财务结算净利(063)',
        type: 'bar',
        barMaxWidth: 20,
        itemStyle: { color: palette.series[0] },
        label: { show: true, fontSize: 10, color: palette.text, formatter: '{c}万' },
        data: wfList.map((w) => {
          const v = w.profit_wan
          return { value: v, itemStyle: { borderRadius: v < 0 ? [0, 0, 3, 3] : [3, 3, 0, 0] }, label: { position: v < 0 ? 'bottom' : 'top' } }
        }),
      },
      {
        name: opsName,
        type: 'bar',
        barMaxWidth: 20,
        itemStyle: { color: palette.series[3] },
        label: { show: true, fontSize: 10, color: palette.text, formatter: '{c}万' },
        data: wfList.map((w) => {
          const v = Number(((opsMap[w.month] || 0) / 10000).toFixed(1))
          return { value: v, itemStyle: { borderRadius: v < 0 ? [0, 0, 3, 3] : [3, 3, 0, 0] }, label: { position: v < 0 ? 'bottom' : 'top' } }
        }),
      },
    ],
  }
}

export function buildFxStackedOption(
  fxMonths: readonly string[],
  fxMap: Record<string, Record<string, number>>,
  palette: BaPalette,
): EChartsCoreOption {
  return {
    tooltip: { trigger: 'axis', axisPointer: { type: 'cross' } },
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    legend: { top: 0, left: 0, itemWidth: 10, itemHeight: 8, textStyle: { color: palette.text } },
    grid: [
      { left: 42, right: 14, top: 28, height: '40%' },
      { left: 42, right: 14, top: '65%', height: '23%' },
    ],
    xAxis: [
      { type: 'category', gridIndex: 0, data: [...fxMonths], axisLabel: { show: false }, axisTick: { show: false } },
      { type: 'category', gridIndex: 1, data: [...fxMonths], axisLabel: { fontSize: 9.5, interval: 4, color: palette.text } },
    ],
    yAxis: [
      { type: 'value', gridIndex: 0, name: 'EUR/GBP', nameTextStyle: { fontSize: 9.5, color: palette.text }, scale: true, splitNumber: 3, axisLabel: { fontSize: 9.5, color: palette.text }, splitLine: { lineStyle: { color: palette.grid } } },
      { type: 'value', gridIndex: 1, name: 'SEK', nameTextStyle: { fontSize: 9.5, color: palette.text }, scale: true, splitNumber: 2, axisLabel: { fontSize: 9.5, color: palette.text }, splitLine: { lineStyle: { color: palette.grid } } },
    ],
    series: [
      { name: 'EUR', type: 'line', xAxisIndex: 0, yAxisIndex: 0, symbol: 'none', lineStyle: { width: 2, color: palette.series[0] }, data: fxMonths.map((m) => fxMap.EUR?.[m] ?? null) },
      { name: 'GBP', type: 'line', xAxisIndex: 0, yAxisIndex: 0, symbol: 'none', lineStyle: { width: 2, color: palette.series[1] }, data: fxMonths.map((m) => fxMap.GBP?.[m] ?? null) },
      { name: 'SEK', type: 'line', xAxisIndex: 1, yAxisIndex: 1, symbol: 'none', lineStyle: { width: 1.8, color: palette.series[2] }, data: fxMonths.map((m) => fxMap.SEK?.[m] ?? null) },
    ],
  }
}

export function buildAnomalyBarOption(
  rows: readonly ProfitAsinAnomalyRow[],
  mode: 'drop' | 'loss',
  firstMonth: string,
  lastMonth: string,
  palette: BaPalette,
): EChartsCoreOption {
  const isDrop = mode === 'drop'
  const fLabel = shortYm(firstMonth)
  const lLabel = shortYm(lastMonth)
  const labels = rows.map((r) => r.asin)
  const vals = rows.map((r) => Math.round(isDrop ? r.profitDrop : r.p11))
  const minVal = Math.min(0, ...vals)
  return {
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number }) => {
        const r = rows[p.dataIndex]
        if (!r) return ''
        const ttl = r.title && r.title !== '—' ? `<br/>${r.title.slice(0, 32)}` : ''
        return (
          `<b>${r.asin}</b>${ttl}<br/>` +
          `${fLabel}利润 ${fmt.cny(r.p09)} → ${lLabel}利润 ${fmt.cny(r.p11)}<br/>` +
          `${fLabel.replace('月', '')}→${lLabel}变化：<b>${fmt.signedCny(r.profitDrop)}</b> · ${lLabel}广告占比 ${fmt.pct(r.adShare11)}`
        )
      },
    },
    grid: { left: 96, right: 64, top: 10, bottom: 20 },
    xAxis: {
      type: 'value',
      min: minVal < 0 ? Math.floor(minVal * 1.35) : 0,
      axisLabel: { fontSize: 10, color: palette.text, formatter: (v: number) => fmt.axisCny(v) },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    yAxis: {
      type: 'category',
      data: labels,
      inverse: true,
      axisLabel: { fontSize: 10, color: palette.text, fontFamily: palette.fontMono },
    },
    series: [
      {
        type: 'bar',
        barMaxWidth: 13,
        data: vals.map((v) => ({
          value: v,
          itemStyle: { color: v < 0 ? palette.neg : palette.pos, borderRadius: v < 0 ? [3, 0, 0, 3] : [0, 3, 3, 0] },
          label: { show: true, position: v < 0 ? 'left' : 'right', fontSize: 9.5, color: palette.text, formatter: () => fmt.cny(v) },
        })),
      },
    ],
  }
}

export function buildProfitActions(
  res: ProfitComputed,
  wFirst: ProfitWaterfallRow | null,
  wLast: ProfitWaterfallRow | null,
  fxLast: ProfitFxHit | null,
  go: (tab: BaTabId, params?: BaNavParams) => void,
): BaActionItem[] {
  const acts: BaActionItem[] = []
  const fLabel = shortYm(res.firstMonth)
  const lLabel = shortYm(res.lastMonth)
  if (res.topNovLoss.length) {
    const topL = res.topNovLoss.slice(0, 3)
    const lSum = topL.reduce((s, r) => s + r.p11, 0)
    const first = topL[0]!
    acts.push({
      tone: 'neg',
      tag: `${lLabel}失血王 · 亏损`,
      money: `3品净亏 ${fmt.wan(lSum)}`,
      title: `立即复核 ${topL.map((r) => r.asin).join('、')} 的${lLabel}广告与促销折扣`,
      detail: `头号亏损品 ${first.asin} ${lLabel}单月净亏 ${fmt.cny(first.p11)}（${lLabel}广告占不含税销售 ${fmt.pct(first.adShare11)}）。`,
      cta: first.hasTitle ? '去二八定位' : undefined,
      onAction: first.hasTitle ? () => go('pareto', { site: 'ALL', q: first.asin }) : undefined,
    })
  }
  if (res.topDrop.length) {
    const topD = res.topDrop.slice(0, 3)
    const dSum = topD.reduce((s, r) => s + r.profitDrop, 0)
    const first = topD[0]!
    acts.push({
      tone: 'neg',
      tag: `利润跳水 · ${fLabel.replace('月', '')}→${lLabel}`,
      money: `少赚 ${fmt.wan(Math.abs(dSum))}`,
      title: `拆查 ${topD.map((r) => r.asin).join('、')} 从${fLabel}到${lLabel}利润大幅恶化的原因`,
      detail: `首项 ${first.asin} 利润从${fLabel} ${fmt.cny(first.p09)} 变至${lLabel} ${fmt.cny(first.p11)}。`,
      cta: first.hasTitle ? '去算盈亏' : undefined,
      onAction: first.hasTitle ? () => go('breakeven', { site: 'ALL', q: first.asin }) : undefined,
    })
  }
  if (wFirst && wLast) {
    const adRise = -wLast.ads - -wFirst.ads
    const adWanLast = (-wLast.ads * wLast.sales_ex_vat_wan) / 100
    acts.push({
      tone: 'warn',
      tag: '广告费用率膨胀',
      money: `${lLabel}广告 ${adWanLast.toFixed(1)}万`,
      title: `控制全盘旺季广告费率：${fLabel.replace('月', '')}→${lLabel}广告占不含税销售比变化 ${adRise >= 0 ? '+' : ''}${adRise.toFixed(1)} 个百分点`,
      detail: `${lLabel}每卖 100 元不含税销售，广告就吃掉 ${(-wLast.ads).toFixed(1)} 元（${fLabel}为 ${(-wFirst.ads).toFixed(1)} 元）。`,
      cta: '去红线表',
      onAction: () => go('breakeven', {}),
    })
    const purRise = -wLast.purchase - -wFirst.purchase
    const purWanLast = (-wLast.purchase * wLast.sales_ex_vat_wan) / 100
    const fxPts = fxLast?.totalPts ?? 0
    acts.push({
      tone: 'warn',
      tag: '采购成本率上升',
      money: `${lLabel}采购 ${purWanLast.toFixed(1)}万`,
      title: `核查高货值批次结转：${fLabel.replace('月', '')}→${lLabel}采购占不含税销售比变化 ${purRise >= 0 ? '+' : ''}${purRise.toFixed(1)} 个百分点`,
      detail: `叠加汇率冲击估算（较${fLabel}影响 ${fxPts > 0 ? '-' : '+'}${Math.abs(fxPts).toFixed(2)} 个百分点，约 ${(fxLast?.wanImpact ?? 0).toFixed(1)} 万），需在定价中预留汇率缓冲。`,
    })
  }
  acts.push({
    tone: 'info',
    tag: '财务数据治理',
    money: 'PLN单列剔除',
    title: '跟踪 ERP 063 波兰站 PLN 采购成本（约销售额 10 倍）及近月日结算与月报成本差',
    detail: '当前默认剔除 PLN 并单列影响，避免失真成本污染全欧毛利判断。',
  })
  return acts.slice(0, 5)
}

const profitTab: BaTabDefinition<'profit', ProfitComputed> = {
  id: 'profit',
  title: '利润拆解',
  compute: computeProfit,
  component: ProfitTab,
}

export default profitTab
