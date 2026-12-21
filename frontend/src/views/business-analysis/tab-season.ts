import type { EChartsCoreOption } from 'echarts/core'
import type { BaMeta, BaTabResponseMap } from '../../api/businessAnalysis'
import { fmt } from './baFormat'
import type { BaPalette } from './baColors'
import type { BaActionItem } from './baUiTypes'
import type { BaTabDefinition, BaViewState } from './tabRegistry'
import SeasonTab from './SeasonTab.vue'

export const SEASON_MAJOR_SITES = ['ALL', 'UK', 'DE', 'FR', 'IT', 'ES'] as const
export type SeasonMajorSite = (typeof SEASON_MAJOR_SITES)[number]

const HEAT_SITES = ['UK', 'DE', 'FR', 'IT', 'ES', 'NL', 'SE', 'PL', 'BE', 'IE'] as const
export const SEASON_SITE_LABELS: Record<string, string> = {
  ALL: '全欧洲',
  UK: 'UK',
  DE: 'DE',
  FR: 'FR',
  IT: 'IT',
  ES: 'ES',
}
export const SEASON_SITE_CN: Record<string, string> = {
  UK: '英国',
  DE: '德国',
  FR: '法国',
  IT: '意大利',
  ES: '西班牙',
  NL: '荷兰',
  SE: '瑞典',
  PL: '波兰',
  BE: '比利时',
  IE: '爱尔兰',
}
const MODE_LABELS: Record<string, string> = { rail: '铁路', sea: '海运', truck: '卡航' }
const HEAT_RAMP = ['#f3f7fc', '#dce9fb', '#b8d3f8', '#7aaaf2', '#2059cf']
const MONTHS_SHORT = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']
const MONTHS_12 = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']
const DAY_MS = 86400000

export interface SeasonPeakItem {
  site: string
  month: number
}

export interface SeasonPeriodInfo {
  prevYear: number
  curYear: number
  curEndMonth: number
}

export interface SeasonTimelineRow {
  site: string
  peakMonth: number
  mode: string
  modeLabel: string
  transitDays: number
  prodDays: number
  shipments: number
  peakSales25: number
  arriveBy: string
  shipBy: string
  orderBy: string
  arriveMs: number
  shipMs: number
  orderMs: number
  daysLeft: number
  status: 'missed' | 'urgent' | 'ok'
}

export interface SeasonSeriesResult {
  y25: number[]
  y26: Array<number | null>
  sum25: number
  sum26: number
}

export interface SeasonComputed {
  site: SeasonMajorSite
  isMinorSite: boolean
  today: string
  period: SeasonPeriodInfo
  prodDays: number
  peaks: SeasonPeakItem[]
  timelineRows: SeasonTimelineRow[]
  summary: {
    timeline: Array<{ site: string; peakMonth: number; mode: string; shipBy: string; orderBy: string }>
  }
}

export function browserTodayIso(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function parseIsoUtc(iso: string): number {
  const p = iso.split('-')
  return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
}

function fmtIsoUtc(ms: number): string {
  const d = new Date(ms)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function nextPeakFirstUtc(refIso: string, peakMonth: number): number {
  const refMs = parseIsoUtc(refIso)
  const y = Number(refIso.slice(0, 4))
  let cand = Date.UTC(y, peakMonth - 1, 1)
  if (cand <= refMs) cand = Date.UTC(y + 1, peakMonth - 1, 1)
  return cand
}

export function resolveSeasonPeriod(meta: BaMeta): SeasonPeriodInfo {
  const seasonMonths = meta.windows?.season
  let lastYm = seasonMonths && seasonMonths.length > 0 ? seasonMonths[seasonMonths.length - 1]! : ''
  if (!lastYm) {
    const asOf = meta.data_as_of
    const y = Number(asOf.slice(0, 4))
    const m = Number(asOf.slice(5, 7))
    const day = Number(asOf.slice(8, 10))
    const lastDayOfMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const closedDate = day < lastDayOfMonth ? new Date(Date.UTC(y, m - 2, 1)) : new Date(Date.UTC(y, m - 1, 1))
    lastYm = `${closedDate.getUTCFullYear()}-${String(closedDate.getUTCMonth() + 1).padStart(2, '0')}`
  }
  const curYear = Number(lastYm.slice(0, 4))
  const curEndMonth = Number(lastYm.slice(5, 7))
  return { prevYear: curYear - 1, curYear, curEndMonth }
}

function sitePeakSalesPrevYear(
  data: BaTabResponseMap['season'],
  site: string,
  peakMonth: number,
  prevYear: number,
): number {
  const cms = data.country_month_sales || []
  const targetM = `${prevYear}-${String(peakMonth).padStart(2, '0')}`
  let sum = 0
  for (let i = 0; i < cms.length; i += 1) {
    const r = cms[i]!
    if (r.site === site && r.month === targetM) sum += r.sales || 0
  }
  return sum
}

export function buildTimeline(
  data: BaTabResponseMap['season'],
  site: string,
  peaks: readonly SeasonPeakItem[],
  prodDays: number,
  transitKey: 'p50' | 'p90',
  todayIso: string,
  prevYear: number,
): SeasonTimelineRow[] {
  const todayMs = parseIsoUtc(todayIso)
  const transits = data.transit_stats || []
  const rows: SeasonTimelineRow[] = []

  for (let i = 0; i < peaks.length; i += 1) {
    const pk = peaks[i]!
    if (site !== 'ALL' && pk.site !== site) continue
    const arriveMs = nextPeakFirstUtc(todayIso, pk.month)
    const arriveBy = fmtIsoUtc(arriveMs)
    const peakSales = sitePeakSalesPrevYear(data, pk.site, pk.month, prevYear)
    for (let t = 0; t < transits.length; t += 1) {
      const tr = transits[t]!
      const tDays = Math.round(tr[transitKey])
      const shipMs = arriveMs - tDays * DAY_MS
      const orderMs = shipMs - prodDays * DAY_MS
      const daysLeft = Math.round((orderMs - todayMs) / DAY_MS)
      const status: 'missed' | 'urgent' | 'ok' = daysLeft < 0 ? 'missed' : daysLeft <= 14 ? 'urgent' : 'ok'
      rows.push({
        site: pk.site,
        peakMonth: pk.month,
        mode: tr.mode,
        modeLabel: MODE_LABELS[tr.mode] || tr.mode,
        transitDays: tDays,
        prodDays,
        shipments: tr.shipments,
        peakSales25: peakSales,
        arriveBy,
        shipBy: fmtIsoUtc(shipMs),
        orderBy: fmtIsoUtc(orderMs),
        arriveMs,
        shipMs,
        orderMs,
        daysLeft,
        status,
      })
    }
  }
  return rows
}

export function computeSeasonSeries(
  data: BaTabResponseMap['season'],
  site: string,
  category: string,
  period: SeasonPeriodInfo,
): SeasonSeriesResult {
  const y25 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  const y26Raw = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  const prevYrStr = String(period.prevYear)
  const curYrStr = String(period.curYear)
  if (!category || category === 'ALL') {
    const src = data.country_month_sales || []
    for (let i = 0; i < src.length; i += 1) {
      const r = src[i]!
      if (site !== 'ALL' && r.site !== site) continue
      const yr = r.month.slice(0, 4)
      const mo = Number(r.month.slice(5, 7)) - 1
      if (yr === prevYrStr && mo >= 0 && mo < 12) y25[mo]! += r.sales || 0
      else if (yr === curYrStr && mo >= 0 && mo < period.curEndMonth) y26Raw[mo]! += r.sales || 0
    }
  } else {
    const src = data.site_category_month || []
    for (let i = 0; i < src.length; i += 1) {
      const r = src[i]!
      if (site !== 'ALL' && r.site !== site) continue
      if (r.category !== category) continue
      const yr = r.month.slice(0, 4)
      const mo = Number(r.month.slice(5, 7)) - 1
      if (yr === prevYrStr && mo >= 0 && mo < 12) y25[mo]! += r.sales || 0
      else if (yr === curYrStr && mo >= 0 && mo < period.curEndMonth) y26Raw[mo]! += r.sales || 0
    }
  }
  const y26: Array<number | null> = y26Raw.map((v, idx) => (idx < period.curEndMonth ? v : null))
  const sum25 = y25.reduce((a, b) => a + (b || 0), 0)
  const sum26 = y26.reduce<number>((a, b) => a + (b || 0), 0)
  return { y25, y26, sum25, sum26 }
}

export function topSeasonCategories(
  data: BaTabResponseMap['season'],
  site: string,
): Array<{ category: string; sales: number }> {
  const totals: Record<string, number> = {}
  const scm = data.site_category_month || []
  for (let i = 0; i < scm.length; i += 1) {
    const r = scm[i]!
    if (site !== 'ALL' && r.site !== site) continue
    totals[r.category] = (totals[r.category] || 0) + (r.sales || 0)
  }
  return Object.keys(totals)
    .sort((a, b) => (totals[b] || 0) - (totals[a] || 0))
    .slice(0, 15)
    .map((c) => ({ category: c, sales: totals[c] || 0 }))
}

export function computeSeason(
  data: BaTabResponseMap['season'],
  state: BaViewState,
  todayIso = browserTodayIso(),
): SeasonComputed {
  const rawSite = (state && state.site) || 'ALL'
  const isMinorSite = !(SEASON_MAJOR_SITES as readonly string[]).includes(rawSite)
  const site: SeasonMajorSite = isMinorSite ? 'ALL' : (rawSite as SeasonMajorSite)
  const period = resolveSeasonPeriod(data.meta)
  const prodDays = data.meta.production_days_default || 20
  const peaks = (data.meta.peak_start_defaults || []).map((p) => ({ site: p.site, month: p.month }))
  const tl = buildTimeline(data, site, peaks, prodDays, 'p90', todayIso, period.prevYear)
  const summaryTimeline = tl.map((r) => ({
    site: r.site,
    peakMonth: r.peakMonth,
    mode: r.mode,
    shipBy: r.shipBy,
    orderBy: r.orderBy,
  }))
  return {
    site,
    isMinorSite,
    today: todayIso,
    period,
    prodDays,
    peaks,
    timelineRows: tl,
    summary: { timeline: summaryTimeline },
  }
}

function buildHeatmapChart(
  rowsLabels: readonly string[],
  fullNames: readonly string[],
  rawMatrix: readonly (readonly number[])[],
  shareMatrix: readonly (readonly number[])[],
  yLeft: number,
  prevYear: number,
  palette: BaPalette,
  isNarrow: boolean,
): EChartsCoreOption {
  let maxPct = 10
  for (let r = 0; r < rowsLabels.length; r += 1) {
    for (let m = 0; m < 12; m += 1) {
      const pct = shareMatrix[r]![m]!
      if (pct > maxPct) maxPct = pct
    }
  }
  const threshold = maxPct * 0.6
  const cells: Array<{ value: [number, number, number, number]; label: { color: string } }> = []
  for (let r = 0; r < rowsLabels.length; r += 1) {
    for (let m = 0; m < 12; m += 1) {
      const pct = shareMatrix[r]![m]!
      cells.push({
        value: [m, r, pct, rawMatrix[r]![m]!],
        label: { color: pct > threshold ? '#ffffff' : '#0f1d33' },
      })
    }
  }
  return {
    tooltip: {
      trigger: 'item',
      formatter: (p: { value?: [number, number, number, number]; data?: { value: [number, number, number, number] } }) => {
        const v = p.value ?? p.data?.value
        if (!v) return ''
        return (
          `<b>${fullNames[v[1]]} · ${MONTHS_12[v[0]]}</b><br/>` +
          `占全年比例：<b>${v[2].toFixed(1)}%</b><br/>` +
          `${prevYear} 销售额：${fmt.wan(v[3])}`
        )
      },
    },
    grid: { left: yLeft, right: 8, top: 8, bottom: 22 },
    xAxis: {
      type: 'category',
      data: MONTHS_SHORT,
      splitArea: { show: false },
      axisLabel: {
        fontSize: isNarrow ? 9.5 : 10,
        interval: 0,
        color: palette.text,
        formatter: isNarrow ? '{value}' : '{value}月',
      },
    },
    yAxis: {
      type: 'category',
      data: [...rowsLabels],
      inverse: true,
      axisLabel: { fontSize: 10, color: palette.text, width: yLeft - 8, overflow: 'truncate' },
    },
    visualMap: { min: 0, max: Math.ceil(maxPct), show: false, inRange: { color: HEAT_RAMP } },
    series: [
      {
        name: `${prevYear}月占比`,
        type: 'heatmap',
        data: cells,
        itemStyle: { borderColor: palette.surface, borderWidth: 1.5, borderRadius: 2 },
        label: {
          show: true,
          fontSize: 9,
          fontFamily: palette.fontMono,
          formatter: (p: { value?: [number, number, number, number]; data?: { value: [number, number, number, number] } }) => {
            const pct = (p.value ?? p.data?.value)?.[2] ?? 0
            return pct >= 1 ? String(Math.round(pct)) : pct > 0 ? pct.toFixed(1) : ''
          },
        },
      },
    ],
  }
}

export function buildSiteHeatmapOption(
  data: BaTabResponseMap['season'],
  prevYear: number,
  palette: BaPalette,
  isNarrow: boolean,
): { count: number; option: EChartsCoreOption } {
  const bySite: Record<string, { total: number; months: number[] }> = {}
  for (const s of HEAT_SITES) bySite[s] = { total: 0, months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }
  const prevStr = String(prevYear)
  const cms = data.country_month_sales || []
  for (let i = 0; i < cms.length; i += 1) {
    const r = cms[i]!
    if (!bySite[r.site] || String(r.month).slice(0, 4) !== prevStr) continue
    const mo = Number(r.month.slice(5, 7)) - 1
    if (mo >= 0 && mo < 12) {
      bySite[r.site]!.months[mo]! += r.sales || 0
      bySite[r.site]!.total += r.sales || 0
    }
  }
  const ordered = [...HEAT_SITES].sort((a, b) => bySite[b]!.total - bySite[a]!.total)
  const rawMat = ordered.map((s) => bySite[s]!.months)
  const shareMat = ordered.map((s) => {
    const tot = bySite[s]!.total
    return bySite[s]!.months.map((v) => (tot > 0 ? Number(((v / tot) * 100).toFixed(1)) : 0))
  })
  const fullNames = ordered.map((s) => `${s}（${SEASON_SITE_CN[s] || s}）`)
  return {
    count: ordered.length,
    option: buildHeatmapChart(ordered, fullNames, rawMat, shareMat, 36, prevYear, palette, isNarrow),
  }
}

export function buildCatHeatmapOption(
  data: BaTabResponseMap['season'],
  site: string,
  prevYear: number,
  palette: BaPalette,
  isNarrow: boolean,
): { count: number; option: EChartsCoreOption | null } {
  const byCat: Record<string, { total: number; months: number[] }> = {}
  const prevStr = String(prevYear)
  const scm = data.site_category_month || []
  for (let i = 0; i < scm.length; i += 1) {
    const r = scm[i]!
    if (site !== 'ALL' && r.site !== site) continue
    if (String(r.month).slice(0, 4) !== prevStr) continue
    const mo = Number(r.month.slice(5, 7)) - 1
    if (mo < 0 || mo >= 12) continue
    if (!byCat[r.category]) byCat[r.category] = { total: 0, months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }
    byCat[r.category]!.months[mo]! += r.sales || 0
    byCat[r.category]!.total += r.sales || 0
  }
  const cats = Object.keys(byCat)
    .sort((a, b) => byCat[b]!.total - byCat[a]!.total)
    .slice(0, 12)
  if (!cats.length) return { count: 0, option: null }
  const rawMat = cats.map((c) => byCat[c]!.months)
  const shareMat = cats.map((c) => {
    const tot = byCat[c]!.total
    return byCat[c]!.months.map((v) => (tot > 0 ? Number(((v / tot) * 100).toFixed(1)) : 0))
  })
  return {
    count: cats.length,
    option: buildHeatmapChart(cats, cats, rawMat, shareMat, 82, prevYear, palette, isNarrow),
  }
}

export function buildCurveOption(
  ser: SeasonSeriesResult,
  mode: 'amount' | 'pct',
  site: string,
  peaks: readonly SeasonPeakItem[],
  period: SeasonPeriodInfo,
  palette: BaPalette,
  isNarrow: boolean,
): EChartsCoreOption {
  const isPct = mode === 'pct'
  const d25 = ser.y25.map((v) =>
    isPct ? (ser.sum25 > 0 ? Number(((v / ser.sum25) * 100).toFixed(1)) : 0) : Number((v / 10000).toFixed(1)),
  )
  const d26 = ser.y26.map((v) => {
    if (v == null) return null
    return isPct ? (ser.sum26 > 0 ? Number(((v / ser.sum26) * 100).toFixed(1)) : 0) : Number((v / 10000).toFixed(1))
  })
  const markData: Array<Record<string, unknown>> = []
  if (site !== 'ALL') {
    for (const pk of peaks) {
      if (pk.site === site) {
        markData.push({
          xAxis: pk.month - 1,
          label: { formatter: `${pk.month}月旺季`, fontSize: 10, color: palette.text },
        })
      }
    }
  }
  const prevName = `${period.prevYear}全年`
  const curName = period.curEndMonth >= 12 ? `${period.curYear}全年` : `${period.curYear}(1-${period.curEndMonth}月)`
  return {
    tooltip: {
      trigger: 'axis',
      formatter: (params: Array<{ dataIndex: number; value?: number | null; seriesName: string; marker: string }>) => {
        if (!params.length) return ''
        const idx = params[0]!.dataIndex
        const lines = [`<b>${MONTHS_12[idx]}</b>`]
        for (const p of params) {
          if (p.value == null) continue
          const raw = p.seriesName === prevName ? ser.y25[idx] : ser.y26[idx]
          lines.push(
            `${p.marker}${p.seriesName}：<b>${isPct ? `${p.value.toFixed(1)}%（${fmt.wan(raw)}）` : fmt.wan(raw)}</b>`,
          )
        }
        return lines.join('<br/>')
      },
    },
    legend: { top: 0, left: 0, itemWidth: 10, itemHeight: 8, textStyle: { color: palette.text } },
    grid: { left: 46, right: 14, top: 32, bottom: 24 },
    xAxis: {
      type: 'category',
      data: MONTHS_SHORT.map((m) => (isNarrow ? m : `${m}月`)),
      axisLabel: { fontSize: 10, interval: 0, color: palette.text },
    },
    yAxis: {
      type: 'value',
      axisLabel: { fontSize: 10, color: palette.text, formatter: isPct ? '{value}%' : '{value}万' },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    series: [
      {
        name: prevName,
        type: 'line',
        symbolSize: 5,
        lineStyle: { width: 1.8, type: 'dashed', color: palette.neutral },
        itemStyle: { color: palette.neutral },
        data: d25,
      },
      {
        name: curName,
        type: 'line',
        symbolSize: 6,
        lineStyle: { width: 2.2, color: palette.pos },
        itemStyle: { color: palette.pos },
        markLine: markData.length
          ? { symbol: ['none', 'none'], lineStyle: { color: palette.warn, type: 'dashed', width: 1.4 }, data: markData }
          : undefined,
        data: d26,
      },
    ],
  }
}

export function buildTimelineOption(
  rows: readonly SeasonTimelineRow[],
  todayIso: string,
  palette: BaPalette,
): EChartsCoreOption {
  const todayMs = parseIsoUtc(todayIso)
  let minMs = todayMs - 10 * DAY_MS
  let maxMs = todayMs + 60 * DAY_MS
  for (const r of rows) {
    if (r.orderMs - 7 * DAY_MS < minMs) minMs = r.orderMs - 7 * DAY_MS
    if (r.arriveMs + 7 * DAY_MS > maxMs) maxMs = r.arriveMs + 7 * DAY_MS
  }
  const labels = rows.map((r) => `${r.site} ${r.peakMonth}月·${r.modeLabel}`)
  const barStyle = (status: SeasonTimelineRow['status'], phase: 'prod' | 'transit') => {
    if (status === 'missed') return { color: palette.neutral, opacity: phase === 'prod' ? 0.65 : 0.38 }
    if (status === 'urgent') return { color: palette.neg, opacity: phase === 'prod' ? 1 : 0.58 }
    return { color: palette.pos, opacity: phase === 'prod' ? 1 : 0.6 }
  }
  const totalSpanDays = Math.ceil((maxMs - minMs) / DAY_MS)
  const todayX = (todayMs - minMs) / DAY_MS
  return {
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number }) => {
        const r = rows[p.dataIndex]
        if (!r) return ''
        const stText = r.status === 'missed' ? '已错过' : r.status === 'urgent' ? '临期（≤14天）' : '正常'
        return (
          `<b>${labels[p.dataIndex]}</b> [${stText}]<br/>` +
          `最晚下单：<b>${r.orderBy}</b>（${r.daysLeft < 0 ? `已过 ${Math.abs(r.daysLeft)}` : `还剩 ${r.daysLeft}`} 天）<br/>` +
          `最晚发货：${r.shipBy}（生产 ${r.prodDays} 天）<br/>` +
          `目标到仓：${r.arriveBy}（运输 ${r.transitDays} 天）`
        )
      },
    },
    legend: { top: 0, left: 0, itemWidth: 10, itemHeight: 8, data: ['生产周期', '运输周期'], textStyle: { color: palette.text } },
    grid: { left: 96, right: 16, top: 32, bottom: 24 },
    xAxis: {
      type: 'value',
      min: 0,
      max: totalSpanDays,
      axisLabel: { fontSize: 9.5, color: palette.text, formatter: (v: number) => fmtIsoUtc(minMs + Math.round(v) * DAY_MS).slice(5, 10) },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    yAxis: { type: 'category', data: labels, inverse: true, axisLabel: { fontSize: 10.5, color: palette.text } },
    series: [
      { type: 'bar', stack: 'tl', silent: true, itemStyle: { color: 'transparent' }, data: rows.map((r) => (r.orderMs - minMs) / DAY_MS) },
      {
        name: '生产周期',
        type: 'bar',
        stack: 'tl',
        barMaxWidth: 12,
        data: rows.map((r) => ({
          value: (r.shipMs - r.orderMs) / DAY_MS,
          itemStyle: { ...barStyle(r.status, 'prod'), borderColor: palette.surface, borderWidth: 1.5, borderRadius: 2 },
        })),
        markLine: {
          symbol: ['none', 'none'],
          lineStyle: { color: palette.neg, width: 1.8 },
          label: { show: true, position: 'end', formatter: `今 ${todayIso.slice(5)}`, fontSize: 10, color: palette.neg, fontWeight: 700 },
          data: [{ xAxis: todayX }],
        },
      },
      {
        name: '运输周期',
        type: 'bar',
        stack: 'tl',
        barMaxWidth: 12,
        data: rows.map((r) => ({
          value: (r.arriveMs - r.shipMs) / DAY_MS,
          itemStyle: { ...barStyle(r.status, 'transit'), borderColor: palette.surface, borderWidth: 1.5, borderRadius: 2 },
        })),
      },
    ],
  }
}

export function buildSeasonActions(tlRows: readonly SeasonTimelineRow[], prevYear: number): BaActionItem[] {
  const yrShort = String(prevYear).slice(-2)
  const sorted = tlRows.slice().sort((a, b) => {
    const rankA = a.status === 'urgent' ? 0 : a.status === 'missed' ? 1 : 2
    const rankB = b.status === 'urgent' ? 0 : b.status === 'missed' ? 1 : 2
    return rankA - rankB || a.daysLeft - b.daysLeft
  })
  return sorted.slice(0, 5).map((r) => {
    const cn = SEASON_SITE_CN[r.site] || r.site
    const benchTxt = r.peakSales25 > 0 ? `${yrShort}年同月销 ${fmt.wan(r.peakSales25)}` : `${r.site} ${r.peakMonth}月旺季`
    if (r.status === 'urgent') {
      return {
        tone: 'neg',
        tag: `临期催单 · 剩 ${r.daysLeft} 天`,
        money: benchTxt,
        title: `${cn}（${r.site}）${r.peakMonth} 月旺季${r.modeLabel}：须在 ${fmt.date(r.orderBy)} 前向工厂下单`,
        detail: `按生产 ${r.prodDays} 天 + ${r.modeLabel} ${r.transitDays} 天倒推，最晚 ${fmt.date(r.shipBy)} 发货才能赶上 ${r.peakMonth}月1日入仓。`,
      }
    }
    if (r.status === 'missed') {
      return {
        tone: 'warn',
        tag: `已过截单 · 过 ${Math.abs(r.daysLeft)} 天`,
        money: benchTxt,
        title: `${cn}（${r.site}）${r.peakMonth} 月旺季${r.modeLabel}截单日（${fmt.date(r.orderBy)}）已过，改走更快渠道或核现有库存`,
        detail: `若仍有补货缺口，请切换铁路/卡航测算能否在 ${fmt.date(r.arriveBy)} 前补齐。`,
      }
    }
    return {
      tone: 'pos',
      tag: `按期排产 · 剩 ${r.daysLeft} 天`,
      money: benchTxt,
      title: `${cn}（${r.site}）${r.peakMonth} 月旺季${r.modeLabel}：锁定 ${fmt.date(r.orderBy)} 下单节点`,
      detail: `目标 ${fmt.date(r.shipBy)} 发货、${fmt.date(r.arriveBy)} 到仓（未扣现有库存）。`,
    }
  })
}

export function buildHeadlineText(tlRows: readonly SeasonTimelineRow[]): string {
  if (!tlRows.length) return '当前站点暂无旺季备货倒推计划。'
  const sorted = tlRows.slice().sort((a, b) => a.daysLeft - b.daysLeft)
  const upcoming = sorted.filter((r) => r.daysLeft >= 0)
  const first = upcoming[0] ?? sorted[0]!
  const same = sorted.filter((r) => r.orderBy === first.orderBy && r.mode === first.mode && r.peakMonth === first.peakMonth)
  const siteNames = same.map((r) => SEASON_SITE_CN[r.site] || r.site).join('、')
  const dayPart =
    first.daysLeft < 0
      ? `已过 ${Math.abs(first.daysLeft)} 天`
      : `距今仅剩 ${first.daysLeft} 天${first.daysLeft <= 14 ? '，已触发红线临期预警' : ''}`
  return `${siteNames} ${first.peakMonth} 月旺季备货：走${first.modeLabel}最晚 ${fmt.date(first.orderBy)} 下单（${dayPart}）。`
}

const seasonTab: BaTabDefinition<'season', SeasonComputed> = {
  id: 'season',
  title: '季节规律',
  compute: computeSeason,
  component: SeasonTab,
}

export default seasonTab
