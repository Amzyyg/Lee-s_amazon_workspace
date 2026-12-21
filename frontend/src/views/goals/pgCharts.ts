// Grouped bar ECharts option for quarter/year monthly targets vs actuals in 万 (10k CNY).
// Numbers are used for chart geometry only; tooltips display exact BigInt-formatted 万 and ¥ strings.
import { cssToken, type TrendChartOption } from '../../components/metrics/chartTypes'
import { resolvedTheme } from '../../composables/useTheme'
import { t } from '../../i18n'
import type { PgMetric, PgMonthBreakdown } from '../../types/performanceGoals'
import { tipHtml } from '../diagnostics/diagnosticsCharts'
import { formatMoneyExact, formatPercent, formatWanSmart, shiftDecimal } from './pgDecimal'

function wanGeometry(yuan: string | null): number | '-' {
  if (yuan === null) return '-'
  const shifted = shiftDecimal(yuan, -4)
  if (shifted === null) return '-'
  const value = Number(shifted)
  return Number.isFinite(value) ? value : '-'
}

function metricTargetTip(m: PgMetric): string {
  if (m.targetState === 'conflict') return t('pg.dash.targetState.conflict')
  if (m.target === null) return t('pg.dash.targetState.unset')
  const base = `${formatWanSmart(m.target)} (${formatMoneyExact(m.target)})`
  return m.targetState === 'partial' ? `${base} · ${t('pg.dash.targetState.partial')}` : base
}

function metricActualTip(m: PgMetric): string {
  if (m.actual !== null) {
    const base = `${formatWanSmart(m.actual)} (${formatMoneyExact(m.actual)})`
    return m.actualState === 'partialCoverage' ? `${base} · ${t('pg.dash.actualState.partialCoverage')}` : base
  }
  if (m.actualState === 'notStarted') return t('pg.dash.actualState.notStarted')
  const stateText = m.actualState === 'partialCoverage' ? t('pg.dash.actualState.partialCoverage') : t('pg.dash.actualState.unknown')
  return m.knownActual !== null
    ? `${stateText} · ${t('pg.dash.knownSubtotal', { amount: formatWanSmart(m.knownActual) })}`
    : stateText
}

export function monthBreakdownChartOption(
  months: readonly PgMonthBreakdown[],
  metricKey: 'sales' | 'profit',
): TrendChartOption {
  void resolvedTheme.value
  const categories = months.map((row) => t('pg.monthN', { month: row.month }))
  const text = cssToken('--yfn-chart-text', 'slategray')
  const grid = cssToken('--yfn-chart-grid', 'lightgray')
  const axisLine = cssToken('--yfn-border-control', 'darkgray')
  const tipBg = cssToken('--yfn-surface-overlay', 'Canvas')
  const tipText = cssToken('--yfn-text-primary', 'CanvasText')
  const pointerFill = cssToken('--yfn-info-50', 'transparent')
  const monoFont = cssToken('--yfn-font-mono', 'ui-monospace, monospace')
  const targetColor = cssToken('--yfn-chart-2', 'royalblue')
  const actualColor = cssToken('--yfn-chart-1', 'teal')

  return {
    aria: { enabled: true },
    animation: false,
    grid: { left: 8, right: 12, top: 30, bottom: 4, containLabel: true },
    legend: { top: 0, textStyle: { color: text, fontSize: 11 } },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tipBg,
      borderColor: axisLine,
      borderWidth: 1,
      textStyle: { color: tipText, fontSize: 12, fontFamily: monoFont },
      axisPointer: { type: 'shadow', shadowStyle: { color: pointerFill } },
      formatter: (params: unknown) => {
        const first: unknown = Array.isArray(params) ? params[0] : params
        const index =
          first !== null && typeof first === 'object' && typeof (first as { dataIndex?: unknown }).dataIndex === 'number'
            ? (first as { dataIndex: number }).dataIndex
            : -1
        const row = index >= 0 ? months[index] : undefined
        if (!row) return ''
        const m = metricKey === 'sales' ? row.sales : row.profit
        const lines = [
          categories[index]!,
          `${t('pg.target')}: ${metricTargetTip(m)}`,
          `${t('pg.actual')}: ${metricActualTip(m)}`,
          `${t('pg.completion')}: ${formatPercent(m.completionRate)}`,
        ]
        return tipHtml(lines)
      },
    },
    xAxis: {
      type: 'category',
      data: categories,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: axisLine } },
      axisLabel: { color: text, fontSize: 10.5, fontFamily: monoFont },
    },
    yAxis: {
      type: 'value',
      name: t('pg.dash.chartAxisWan'),
      nameTextStyle: { color: text, align: 'left', fontSize: 10.5 },
      axisLabel: { color: text, fontSize: 10, fontFamily: monoFont },
      splitLine: { lineStyle: { color: grid, type: 'dashed' } },
    },
    series: [
      {
        type: 'bar',
        name: t('pg.target'),
        barMaxWidth: 18,
        itemStyle: { color: targetColor },
        data: months.map((row) => {
          const m = metricKey === 'sales' ? row.sales : row.profit
          return m.targetState === 'conflict' ? '-' : wanGeometry(m.target)
        }),
      },
      {
        type: 'bar',
        name: t('pg.actual'),
        barMaxWidth: 18,
        itemStyle: { color: actualColor },
        data: months.map((row) => {
          const m = metricKey === 'sales' ? row.sales : row.profit
          return wanGeometry(m.actual)
        }),
      },
    ],
  }
}
