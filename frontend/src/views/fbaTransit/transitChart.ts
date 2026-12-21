// Data-to-chart mapping for the FBA transit overview. The only input is the server summary (full-range aggregates
// per region and mode, both windows): nothing is derived from detail rows, nothing is averaged across groups, and
// a window without samples has no bar (never a zero-day bar). A true zero-day average with samples stays a value.
import type { BarSeriesOption } from 'echarts/charts'
import { cssToken, type TrendChartOption } from '../../components/metrics/chartTypes'
import { t } from '../../i18n'
import {
  TRANSIT_MODES,
  TRANSIT_REGIONS,
  type TransitSummaryRow,
  type TransitWindow,
  type TransitWindowStat,
} from '../../types/fbaTransit'
import { formatCount } from '../../utils/format'

/** Fixed display order: UK before Europe, truck, rail, sea. */
export function orderTransitSummary(summary: TransitSummaryRow[]): TransitSummaryRow[] {
  const rank = (row: TransitSummaryRow): number => TRANSIT_REGIONS.indexOf(row.region) * TRANSIT_MODES.length + TRANSIT_MODES.indexOf(row.mode)
  return [...summary].sort((a, b) => rank(a) - rank(b))
}

/** One decimal, locale independent; null stays null. Same rounding as the table. */
export function averageText(stat: TransitWindowStat): string | null {
  return stat.averageDays === null ? null : stat.averageDays.toFixed(1)
}

export function countText(stat: TransitWindowStat): string {
  return formatCount(stat.count) ?? String(stat.count)
}

export function laneKey(row: Pick<TransitSummaryRow, 'region' | 'mode'>): string {
  return `${row.region}:${row.mode}`
}

export interface TransitChartModel {
  option: TrendChartOption
  /** False when no window of any group has an average: the host shows a note instead of an empty plot. */
  hasBars: boolean
  height: string
}

interface WindowSeries {
  window: TransitWindow
  colorToken: string
  stats: TransitWindowStat[]
}

/** ECharts hands callbacks an event object with optional fields; only the row index is read, defensively. */
function indexOf(params: unknown): number {
  const first = Array.isArray(params) ? params[0] : params
  if (first === null || typeof first !== 'object') return -1
  const index = (first as Record<string, unknown>).dataIndex
  return typeof index === 'number' ? index : -1
}

export function groupLabel(row: TransitSummaryRow): string {
  return `${t(`fbaTransit.region.${row.region}`)} · ${t(`fbaTransit.mode.${row.mode}`)}`
}

function statLine(window: TransitWindow, stat: TransitWindowStat): string {
  const average = averageText(stat)
  const value = average === null ? t('fbaTransit.noSample') : t('fbaTransit.chart.tipValue', { days: average, count: countText(stat) })
  return `${t(`fbaTransit.window.${window}`)}: ${value}`
}

export function buildTransitChart(
  summary: TransitSummaryRow[],
  activeWindow: TransitWindow = 30,
  focusedLaneKey: string | null = null,
): TransitChartModel {
  const rows = orderTransitSummary(summary)
  const labels = rows.map(groupLabel)
  const textColor = cssToken('--yfn-chart-text', '')
  const primaryText = cssToken('--yfn-text-primary', '')
  const mutedText = cssToken('--yfn-text-muted', '')
  const gridColor = cssToken('--yfn-chart-grid', '')
  const tipBg = cssToken('--yfn-surface-overlay', '')
  const tipBorder = cssToken('--yfn-border-strong', '')
  const monoFont = cssToken('--yfn-font-mono', '')

  const windows: WindowSeries[] = [
    { window: 30, colorToken: '--yfn-chart-1', stats: rows.map((row) => row.days30) },
    { window: 60, colorToken: '--yfn-chart-2', stats: rows.map((row) => row.days60) },
  ]

  const series: BarSeriesOption[] = windows.map((entry) => {
    const isWindowFocused = entry.window === activeWindow
    const baseColor = cssToken(entry.colorToken, '') || undefined
    return {
      type: 'bar',
      id: `days${entry.window}`,
      name: t(`fbaTransit.window.${entry.window}`),
      barMaxWidth: 20,
      barGap: '30%',
      itemStyle: {
        color: baseColor,
        opacity: isWindowFocused ? 1 : 0.72,
        borderRadius: [0, 4, 4, 0],
      },
      // '-' is an empty point in ECharts: no bar and no label for an empty sample.
      data: entry.stats.map((stat, index) => {
        if (stat.averageDays === null) return '-'
        const row = rows[index]
        const rowMatchesFocus = focusedLaneKey === null || (row !== undefined && laneKey(row) === focusedLaneKey)
        const baseOpacity = isWindowFocused ? 1 : 0.74
        return {
          value: stat.averageDays,
          itemStyle: {
            color: baseColor,
            opacity: rowMatchesFocus ? baseOpacity : baseOpacity * 0.42,
            borderRadius: [0, 4, 4, 0],
          },
        }
      }),
      label: {
        show: true,
        position: 'right',
        distance: 10,
        color: (isWindowFocused ? primaryText : textColor) || undefined,
        fontWeight: isWindowFocused ? 600 : 400,
        fontSize: 12,
        fontFamily: monoFont || undefined,
        formatter: (params: unknown): string => {
          const stat = entry.stats[indexOf(params)]
          if (stat === undefined) return ''
          const average = averageText(stat)
          return average === null ? '' : t('fbaTransit.chart.barLabel', { days: average, count: countText(stat) })
        },
      },
    }
  })

  const option: TrendChartOption = {
    aria: { enabled: true },
    animation: false,
    grid: { left: 16, right: 168, top: 42, bottom: 38, containLabel: true },
    legend: {
      top: 4,
      left: 0,
      itemWidth: 16,
      itemHeight: 10,
      itemGap: 20,
      textStyle: { color: primaryText || undefined, fontSize: 12, fontWeight: 600 },
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      confine: true,
      backgroundColor: tipBg || undefined,
      borderColor: tipBorder || undefined,
      borderWidth: 1,
      textStyle: { color: primaryText || undefined, fontSize: 12, fontFamily: monoFont || undefined },
      formatter: (params: unknown): string => {
        const row = rows[indexOf(params)]
        if (row === undefined) return ''
        return [`<strong>${groupLabel(row)}</strong>`, statLine(30, row.days30), statLine(60, row.days60)].join('<br/>')
      },
    },
    xAxis: {
      type: 'value',
      min: 0,
      name: t('fbaTransit.col.average'),
      nameLocation: 'middle',
      nameGap: 26,
      nameTextStyle: { color: textColor || undefined, fontSize: 12, fontWeight: 600 },
      axisLabel: { color: textColor || undefined, fontSize: 12, fontFamily: monoFont || undefined, hideOverlap: true },
      splitLine: { lineStyle: { color: gridColor || undefined, type: 'dashed' } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: labels,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: gridColor || undefined } },
      axisLabel: {
        color: primaryText || undefined,
        fontSize: 12,
        fontWeight: 600,
        lineHeight: 17,
        // Second line: sample counts of both windows, so a thin sample is visible even where a bar is missing.
        formatter: (value: string, index: number): string => {
          const row = rows[index]
          if (row === undefined) return value
          return `${value}\n{sub|${t('fbaTransit.chart.samplesAxis', { count30: countText(row.days30), count60: countText(row.days60) })}}`
        },
        rich: { sub: { color: mutedText || undefined, fontSize: 11, fontWeight: 400 } },
      },
    },
    series,
  }

  const hasBars = rows.some((row) => row.days30.averageDays !== null || row.days60.averageDays !== null)
  return { option, hasBars, height: `${Math.max(268, 96 + rows.length * 58)}px` }
}
