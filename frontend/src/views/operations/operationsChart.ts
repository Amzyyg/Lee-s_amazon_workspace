// Pure chart builders of the Market Traffic module (DESIGN.md 6.2).
// One line per keyword, never an aggregate. The axis is the exact source periods; a missing week is a gap (null),
// a real zero stays 0, and smoothing is visual only.
import type { TrendChartOption } from '../../components/metrics/chartTypes'
import type { MarketTrafficSeries, SourceWeek, WeekPoint } from '../../types/operations'
import { formatVolume, periodFull, periodShort, weekKey } from './operationsFormat'

export type CellState = 'present' | 'zero' | 'missing'
export type TrafficMetric = 'searchVolume' | 'rank'

export interface PeriodCell {
  state: CellState
  value: string | null
  rank: string | null
}

/** Union of the server axis, every returned point and every listed missing week; sorted by periodFrom, then periodTo. */
export function periodAxis(weeks: readonly SourceWeek[], series: readonly MarketTrafficSeries[], missing: readonly SourceWeek[]): SourceWeek[] {
  const byKey = new Map<string, SourceWeek>()
  const add = (week: SourceWeek): void => {
    byKey.set(weekKey(week), { periodFrom: week.periodFrom, periodTo: week.periodTo })
  }
  weeks.forEach(add)
  missing.forEach(add)
  for (const item of series) {
    item.points.forEach(add)
    item.missingWeeks.forEach(add)
  }
  return [...byKey.values()].sort((a, b) =>
    a.periodFrom === b.periodFrom ? a.periodTo.localeCompare(b.periodTo) : a.periodFrom.localeCompare(b.periodFrom),
  )
}

/** Cell per axis period: a period without a point, or a point whose value is missing, is 'missing'. */
export function cellsOnPeriods(axis: readonly SourceWeek[], points: readonly WeekPoint[], metric: TrafficMetric = 'searchVolume'): PeriodCell[] {
  const byKey = new Map<string, WeekPoint>()
  for (const point of points) byKey.set(weekKey(point), point)
  return axis.map((week) => {
    const point = byKey.get(weekKey(week))
    const rank = point?.rank?.state === 'present' ? point.rank.value : null
    const value = point?.[metric]
    if (!value || value.state === 'missing' || value.value === null) {
      return { state: 'missing', value: null, rank }
    }
    return { state: value.state === 'zero' ? 'zero' : 'present', value: value.value, rank }
  })
}

/** Chart values: null = gap (never 0); zero stays 0. */
export function valuesOnPeriods(axis: readonly SourceWeek[], points: readonly WeekPoint[]): Array<number | null> {
  return cellsOnPeriods(axis, points).map((cell) => {
    if (cell.state === 'missing' || cell.value === null) return null
    return cell.state === 'zero' ? 0 : Number(cell.value)
  })
}

/** Latest period of a series that carries a value (zero counts; missing does not). */
export function latestValue(axis: readonly SourceWeek[], points: readonly WeekPoint[]): { week: SourceWeek; cell: PeriodCell } | null {
  const cells = cellsOnPeriods(axis, points)
  for (let index = cells.length - 1; index >= 0; index--) {
    if (cells[index].state !== 'missing') return { week: axis[index], cell: cells[index] }
  }
  return null
}

export interface ChartSeriesInput {
  id: string
  name: string
  cells: PeriodCell[]
  color: string
}

export interface TrendLabels {
  axisName: string
  sourceWeek: string
  zero: string
  missing: string
  textColor: string
  gridColor: string
  tipBg?: string
  tipBorder?: string
  tipText?: string
  monoFont?: string
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

function dataIndexOf(params: unknown): number | null {
  const first = Array.isArray(params) ? params[0] : params
  if (first === null || typeof first !== 'object') return null
  const index = (first as Record<string, unknown>).dataIndex
  return typeof index === 'number' ? index : null
}

export function buildTrendOption(axis: readonly SourceWeek[], series: readonly ChartSeriesInput[], labels: TrendLabels, metric: TrafficMetric = 'searchVolume'): TrendChartOption {
  return {
    animation: false,
    aria: { enabled: true },
    grid: { left: 12, right: 16, top: 36, bottom: 8, containLabel: true },
    legend: { type: 'scroll', top: 0, textStyle: { color: labels.textColor } },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: labels.tipBg || undefined,
      borderColor: labels.tipBorder || undefined,
      borderWidth: 1,
      textStyle: { color: labels.tipText || undefined, fontSize: 12, fontFamily: labels.monoFont || undefined },
      axisPointer: { lineStyle: { color: labels.gridColor || undefined, type: 'dashed' } },
      formatter: (params: unknown) => {
        const index = dataIndexOf(params)
        if (index === null || !axis[index]) return ''
        const lines = [`<strong>${escapeHtml(periodFull(axis[index]))}</strong>（${escapeHtml(labels.sourceWeek)}）`]
        for (const item of series) {
          const cell = item.cells[index]
          const text = cell.state === 'missing' || cell.value === null ? labels.missing : cell.state === 'zero' ? labels.zero : formatVolume(cell.value)
          lines.push(`<span style="color:${item.color}">●</span> ${escapeHtml(item.name)} · ${escapeHtml(text)}`)
        }
        return lines.join('<br/>')
      },
    },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: axis.map(periodShort),
      axisLabel: { color: labels.textColor, fontFamily: labels.monoFont || undefined, fontSize: 11 },
      axisLine: { lineStyle: { color: labels.gridColor } },
    },
    yAxis: {
      type: 'value',
      name: labels.axisName,
      min: metric === 'rank' ? 1 : 0,
      inverse: metric === 'rank',
      minInterval: 1,
      nameTextStyle: { color: labels.textColor },
      axisLabel: { color: labels.textColor, fontFamily: labels.monoFont || undefined, formatter: (value: number) => formatVolume(String(value)) },
      splitLine: { lineStyle: { color: labels.gridColor, type: 'dashed' } },
    },
    series: series.map((item) => ({
      id: item.id,
      name: item.name,
      type: 'line' as const,
      smooth: 0.35,
      connectNulls: false,
      showSymbol: true,
      symbolSize: 5,
      itemStyle: { color: item.color },
      lineStyle: { color: item.color, width: 2 },
      data: item.cells.map((cell) => (cell.state === 'missing' || cell.value === null ? null : cell.state === 'zero' ? 0 : Number(cell.value))),
    })),
  }
}
