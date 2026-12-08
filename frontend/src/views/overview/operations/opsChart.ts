// Daily trend option for the shared EChart host: overlapping sales/net-profit bars (CNY) and a net-profit-rate line on
// its own axis. The axis is every calendar date of the returned range; a date without a point (or a null value) is a
// gap, never a zero. Number is used only for geometry; the tooltip shows the exact returned strings.
import type { BarSeriesOption, LineSeriesOption } from 'echarts/charts'
import { cssToken, type TrendChartOption } from '../../../components/metrics/chartTypes'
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

  const brand = cssToken('--yfn-chart-1', '#4f46e5')
  const profit = cssToken('--yfn-chart-2', '#059669')
  const rate = cssToken('--yfn-chart-3', '#d97706')
  const loss = cssToken('--yfn-danger-600', '#dc2626')
  const text = cssToken('--yfn-chart-text', '#64748b')
  const grid = cssToken('--yfn-chart-grid', '#e6ecf5')
  const showSales = input.focus === 'all' || input.focus === 'sales'
  const showProfit = input.focus === 'all' || input.focus === 'netProfit'
  const showRate = input.focus === 'all' || input.focus === 'netProfitRate'
  const bars = showSales || showProfit

  const series: Array<BarSeriesOption | LineSeriesOption> = []
  if (showSales) {
    series.push({
      id: 'sales', type: 'bar', name: t('opov.metric.sales'), yAxisIndex: 0, barMaxWidth: 28, barGap: '-100%',
      itemStyle: { color: `${brand}33`, borderColor: brand, borderWidth: 1 },
      data: pick('sales').map((v) => (typeof v === 'number' && v < 0 ? { value: v, itemStyle: { color: loss } } : v)),
    })
  }
  if (showProfit) {
    series.push({
      id: 'netProfit', type: 'bar', name: t('opov.metric.netProfit'), yAxisIndex: 0, barMaxWidth: input.focus === 'all' ? 14 : 28, barGap: '-100%',
      itemStyle: { color: profit },
      data: pick('netProfit').map((v) => (typeof v === 'number' && v < 0 ? { value: v, itemStyle: { color: loss } } : v)),
    })
  }
  if (showRate) {
    series.push({
      id: 'netProfitRate', type: 'line', name: t('opov.metric.netProfitRate'), yAxisIndex: 1, connectNulls: false, showSymbol: true, symbolSize: 5,
      lineStyle: { color: rate, width: 2 }, itemStyle: { color: rate }, data: pick('netProfitRate'),
    })
  }

  return {
    animation: false,
    grid: { left: 56, right: showRate && bars ? 52 : 16, top: 16, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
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
      type: 'category', data: dates, axisTick: { show: false }, axisLine: { lineStyle: { color: grid } },
      axisLabel: { color: text, fontSize: 10, formatter: (value: string) => value.slice(5) },
    },
    yAxis: [
      {
        type: 'value', show: bars, axisLabel: { color: text, fontSize: 10, formatter: (v: number) => `¥${compact(v)}` },
        splitLine: { lineStyle: { color: grid } },
      },
      {
        type: 'value', show: showRate, position: bars ? 'right' : 'left',
        axisLabel: { color: text, fontSize: 10, formatter: (v: number) => `${compact(v * 100)}%` },
        splitLine: { show: !bars, lineStyle: { color: grid } },
      },
    ],
    series,
  } as TrendChartOption
}
