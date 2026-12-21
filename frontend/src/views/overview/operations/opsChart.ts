// Daily trend option for the shared EChart host: overlapping sales/net-profit bars (CNY) and a net-profit-rate line on
// its own axis. The axis is every calendar date of the returned range; a date without a point (or a null value) is a
// gap, never a zero. Number is used only for geometry; the tooltip shows the exact returned strings.
import type { BarSeriesOption, LineSeriesOption } from 'echarts/charts'
import { cssToken, type TrendChartOption } from '../../../components/metrics/chartTypes'
import { resolvedTheme } from '../../../composables/useTheme'
import { t } from '../../../i18n'
import type { OpsTrendPoint } from '../../../types/operationsOverview'
import { calendarDates, geometry, money, percent, type OpsTrendFocus } from './opsModel'

const compactFormat = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 })
const compact = (value: number): string => compactFormat.format(value)

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function dataIndexOf(params: unknown): number {
  const first: unknown = Array.isArray(params) ? params[0] : params
  if (first !== null && typeof first === 'object') {
    const index = (first as Record<string, unknown>).dataIndex
    if (typeof index === 'number') return index
  }
  return -1
}

export function opsTrendOption(input: { startDate: string; endDate: string; trend: readonly OpsTrendPoint[]; focus: OpsTrendFocus }): TrendChartOption {
  const dates = calendarDates(input.startDate, input.endDate)
  const byDate = new Map<string, OpsTrendPoint>()
  for (const point of input.trend) byDate.set(point.date, point)
  const pick = (key: 'sales' | 'netProfit' | 'netProfitRate'): Array<number | '-'> =>
    dates.map((date) => {
      const point = byDate.get(date)
      const n = point === undefined ? null : geometry(point[key])
      return n === null ? '-' : n
    })

  const isDark = resolvedTheme.value === 'dark'
  const brand = cssToken('--yfn-chart-1', isDark ? '#538df8' : '#2059cf')
  const salesFill = cssToken('--yfn-chart-sales-fill', isDark ? 'rgba(83, 141, 248, 0.34)' : 'rgba(32, 89, 207, 0.24)')
  const profit = cssToken('--yfn-chart-5', isDark ? '#a5c7ff' : '#133982')
  const rate = cssToken('--yfn-chart-3', isDark ? '#f59e0b' : '#b45309')
  const loss = cssToken('--yfn-danger-600', isDark ? '#ef4444' : '#c53030')
  const text = cssToken('--yfn-chart-text', isDark ? '#8da2c2' : '#586c87')
  const grid = cssToken('--yfn-chart-grid', isDark ? '#22324c' : '#dce5f1')
  const axisLine = cssToken('--yfn-border-control', isDark ? '#3b537a' : '#aabbd2')
  const panelBg = cssToken('--yfn-surface-panel', isDark ? '#162338' : '#ffffff')
  const tipBg = cssToken('--yfn-surface-overlay', isDark ? '#18253a' : '#ffffff')
  const tipText = cssToken('--yfn-text-primary', isDark ? '#e8f0fc' : '#0f1d33')
  const pointerFill = cssToken('--yfn-info-50', isDark ? 'rgba(100, 153, 251, 0.12)' : 'rgba(32, 89, 207, 0.08)')
  const sansFont = cssToken('--yfn-font-sans', '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", Arial, sans-serif')
  const monoFont = cssToken('--yfn-font-mono', '"Cascadia Mono", ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", monospace')
  const showSales = input.focus === 'all' || input.focus === 'sales'
  const showProfit = input.focus === 'all' || input.focus === 'netProfit'
  const showRate = input.focus === 'all' || input.focus === 'netProfit' || input.focus === 'netProfitRate'
  const leftAxis = showSales || showProfit

  const series: Array<BarSeriesOption | LineSeriesOption> = []
  if (showSales) {
    series.push({
      id: 'sales', type: 'bar', name: t('opov.metric.sales'), yAxisIndex: 0, barMaxWidth: 24,
      itemStyle: { color: salesFill, borderColor: brand, borderWidth: 1, borderRadius: [2, 2, 0, 0] },
      data: pick('sales').map((v) => (typeof v === 'number' && v < 0 ? { value: v, itemStyle: { color: loss, borderColor: loss } } : v)),
    })
  }
  if (showProfit) {
    if (input.focus === 'all') {
      series.push({
        id: 'netProfit', type: 'line', name: t('opov.metric.netProfit'), yAxisIndex: 0, connectNulls: false, showSymbol: true, symbol: 'circle', symbolSize: 5,
        lineStyle: { color: profit, width: 2 },
        itemStyle: { color: panelBg, borderColor: profit, borderWidth: 2 },
        data: pick('netProfit').map((v) => (typeof v === 'number' && v < 0 ? { value: v, itemStyle: { color: panelBg, borderColor: loss, borderWidth: 2 } } : v)),
      })
    } else {
      series.push({
        id: 'netProfit', type: 'bar', name: t('opov.metric.netProfit'), yAxisIndex: 0, barMaxWidth: 24,
        itemStyle: { color: salesFill, borderColor: profit, borderWidth: 1, borderRadius: [2, 2, 0, 0] },
        data: pick('netProfit').map((v) => (typeof v === 'number' && v < 0 ? { value: v, itemStyle: { color: loss, borderColor: loss } } : v)),
      })
    }
  }
  if (showRate) {
    series.push({
      id: 'netProfitRate', type: 'line', name: t('opov.metric.netProfitRate'), yAxisIndex: 1, connectNulls: false, showSymbol: true, symbol: 'circle', symbolSize: 5,
      lineStyle: { color: rate, width: 1.8, type: 'dashed' }, itemStyle: { color: panelBg, borderColor: rate, borderWidth: 1.8 }, data: pick('netProfitRate'),
    })
  }

  return {
    animation: false,
    textStyle: { fontFamily: sansFont },
    grid: { left: 56, right: showRate && leftAxis ? 52 : 16, top: 16, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tipBg,
      borderColor: axisLine,
      borderWidth: 1,
      textStyle: { color: tipText, fontSize: 12, fontFamily: monoFont },
      axisPointer: { type: 'shadow', shadowStyle: { color: pointerFill } },
      formatter: (params: unknown) => {
        const date = dates[dataIndexOf(params)]
        if (date === undefined) return ''
        const point = byDate.get(date)
        const lines = [`<b>${escapeHtml(date)}</b>`]
        if (point === undefined) lines.push(escapeHtml(t('opov.trend.noPoint')))
        else {
          lines.push(escapeHtml(`${t('opov.metric.sales')}: ${money(point.sales)}`))
          lines.push(escapeHtml(`${t('opov.metric.netProfit')}: ${money(point.netProfit)}`))
          lines.push(escapeHtml(`${t('opov.metric.netProfitRate')}: ${percent(point.netProfitRate)}`))
        }
        return lines.join('<br/>')
      },
    },
    xAxis: {
      type: 'category', data: dates, axisTick: { show: false }, axisLine: { lineStyle: { color: axisLine } },
      axisLabel: { color: text, fontSize: 10.5, fontFamily: monoFont, formatter: (value: string) => value.slice(5) },
    },
    yAxis: [
      {
        type: 'value', show: leftAxis, axisLine: { show: false }, axisLabel: { color: text, fontSize: 10, fontFamily: monoFont, formatter: (v: number) => `¥${compact(v)}` },
        splitLine: { lineStyle: { color: grid } },
      },
      {
        type: 'value', show: showRate, position: leftAxis ? 'right' : 'left', axisLine: { show: false },
        axisLabel: { color: text, fontSize: 10, fontFamily: monoFont, formatter: (v: number) => `${compact(v * 100)}%` },
        splitLine: { show: !leftAxis, lineStyle: { color: grid } },
      },
    ],
    series,
  } as TrendChartOption
}
