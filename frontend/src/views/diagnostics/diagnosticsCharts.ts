// ECharts option builders of the diagnostics cockpit. Only line and bar series (the shared EChart host registers
// nothing else). Rules: an unknown day is a gap ('-'), never 0; one metric per chart (no arbitrary shared axis); every
// tooltip line is plain text escaped before it reaches the HTML tooltip; colours come from dual-theme tokens.
import { cssToken, type TrendChartOption } from '../../components/metrics/chartTypes'
import { resolvedTheme } from '../../composables/useTheme'
import { t } from '../../i18n'
import { compact, tx } from './diagnosticsFormat'

const LIGHT_FALLBACKS: Readonly<Record<string, string>> = {
  '--bd-c-gmv': '#2059cf',
  '--bd-c-units': '#375785',
  '--bd-c-profit': '#1c4fc0',
  '--bd-c-ad': '#c53030',
  '--bd-loss': '#c53030',
  '--bd-mark-selected': '#2059cf',
  '--bd-mark-prev': '#b45309',
  '--bd-mark-week': '#375785',
  '--bd-seg-earlier': '#aabbd2',
  '--bd-seg-previous': '#586c87',
  '--yfn-chart-text': '#465b78',
  '--yfn-chart-grid': '#dce5f1',
  '--yfn-border-control': '#aabbd2',
  '--yfn-surface-overlay': '#ffffff',
  '--yfn-text-primary': '#0f1d33',
  '--yfn-info-50': 'rgba(32, 89, 207, 0.09)',
}

const DARK_FALLBACKS: Readonly<Record<string, string>> = {
  '--bd-c-gmv': '#3b7af5',
  '--bd-c-units': '#8ca8d4',
  '--bd-c-profit': '#74a9ff',
  '--bd-c-ad': '#ef4444',
  '--bd-loss': '#ef4444',
  '--bd-mark-selected': '#74a9ff',
  '--bd-mark-prev': '#f59e0b',
  '--bd-mark-week': '#8ca8d4',
  '--bd-seg-earlier': '#2a3d5c',
  '--bd-seg-previous': '#5c7292',
  '--yfn-chart-text': '#93a8c7',
  '--yfn-chart-grid': '#22324c',
  '--yfn-border-control': '#3b537a',
  '--yfn-surface-overlay': '#18253a',
  '--yfn-text-primary': '#e8f0fc',
  '--yfn-info-50': 'rgba(59, 122, 245, 0.16)',
}

export function token(name: string): string {
  const palette = resolvedTheme.value === 'dark' ? DARK_FALLBACKS : LIGHT_FALLBACKS
  return cssToken(name, palette[name] ?? (resolvedTheme.value === 'dark' ? '#dce3ec' : '#1f2a37'))
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Tooltip body: first line emphasised, every line escaped (server text never reaches the DOM as HTML). */
export function tipHtml(lines: readonly string[]): string {
  return lines.map((line, index) => (index === 0 ? `<b>${escapeHtml(line)}</b>` : escapeHtml(line))).join('<br/>')
}

function dataIndexOf(params: unknown): number {
  const first: unknown = Array.isArray(params) ? params[0] : params
  if (first !== null && typeof first === 'object') {
    const index = (first as Record<string, unknown>).dataIndex
    if (typeof index === 'number') return index
  }
  return -1
}

/** Tiny 30-day line without axes; gaps stay gaps. */
export function sparkOption(values: ReadonlyArray<number | null>, colorToken: string): TrendChartOption {
  const color = token(colorToken)
  return {
    aria: { enabled: false },
    animation: false,
    grid: { left: 2, right: 2, top: 4, bottom: 2 },
    tooltip: { show: false },
    xAxis: { type: 'category', show: false, data: values.map((_, index) => String(index)) },
    yAxis: { type: 'value', show: false, scale: true },
    series: [
      {
        type: 'line',
        data: values.map((value) => (value === null ? '-' : value)),
        showSymbol: false,
        connectNulls: false,
        lineStyle: { color, width: 1.5 },
        areaStyle: { color, opacity: 0.08 },
        silent: true,
      },
    ],
  }
}

export interface TrendHighlight {
  selected: string | null
  prevDay: string | null
  prevWeek: string | null
}

export interface TrendInput {
  dates: readonly string[]
  values: ReadonlyArray<number | null>
  segments: ReadonlyArray<string | null>
  label: string
  /** Formats one known value for labels and tooltips. */
  format: (value: number) => string
  colorToken: string
  /** Negative values drawn in the loss colour (net profit). */
  signed: boolean
  highlight: TrendHighlight
  /** Extra tooltip lines per index (already plain text). */
  extra?: (index: number) => string[]
}

const SEGMENT_TOKENS: Record<string, string> = {
  earlier16: '--bd-seg-earlier',
  previous7: '--bd-seg-previous',
}

/**
 * Daily bars of one metric. Fill encodes the disjoint segment (earlier16 / previous7 / recent7 in the metric colour) and
 * the sign; the selected day, previous day and same day last week get their own fill plus a short label on top.
 */
export function trendOption(input: TrendInput): TrendChartOption {
  const { dates, values, segments, label, format, highlight } = input
  const metricColor = token(input.colorToken)
  const loss = token('--bd-loss')
  const text = token('--yfn-chart-text')
  const grid = token('--yfn-chart-grid')
  const axisLine = token('--yfn-border-control')
  const tipBg = token('--yfn-surface-overlay')
  const tipText = token('--yfn-text-primary')
  const pointerFill = token('--yfn-info-50')
  const sansFont = cssToken('--yfn-font-sans', '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", Arial, sans-serif')
  const monoFont = cssToken('--yfn-font-mono', '"Cascadia Mono", ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", monospace')
  const marks: Record<string, { color: string; short: string; name: string }> = {}
  if (highlight.prevWeek) marks[highlight.prevWeek] = { color: token('--bd-mark-week'), short: t('bd.trend.short.prevWeek'), name: t('bd.trend.prevWeek') }
  if (highlight.prevDay) marks[highlight.prevDay] = { color: token('--bd-mark-prev'), short: t('bd.trend.short.prevDay'), name: t('bd.trend.prevDay') }
  if (highlight.selected) marks[highlight.selected] = { color: token('--bd-mark-selected'), short: t('bd.trend.short.selected'), name: t('bd.trend.selected') }

  const data = values.map((value, index) => {
    if (value === null) return '-'
    const date = dates[index] ?? ''
    const mark = marks[date]
    const segment = segments[index] ?? null
    const base = input.signed && value < 0 ? loss : segment !== null && SEGMENT_TOKENS[segment] ? token(SEGMENT_TOKENS[segment]!) : metricColor
    return {
      value,
      itemStyle: { color: mark ? mark.color : base, borderRadius: [2, 2, 0, 0] },
      label: mark
        ? { show: true, position: value < 0 ? ('bottom' as const) : ('top' as const), formatter: () => mark.short, color: mark.color, fontSize: 10, fontWeight: 600 as const }
        : { show: false },
    }
  })

  return {
    aria: { enabled: true },
    animation: false,
    textStyle: { fontFamily: sansFont },
    grid: { left: 8, right: 12, top: 22, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tipBg,
      borderColor: axisLine,
      borderWidth: 1,
      textStyle: { color: tipText, fontSize: 12, fontFamily: monoFont },
      axisPointer: { type: 'shadow', shadowStyle: { color: pointerFill } },
      formatter: (params: unknown) => {
        const index = dataIndexOf(params)
        const date = dates[index]
        if (date === undefined) return ''
        const value = values[index]
        const lines = [date]
        const mark = marks[date]
        if (mark) lines.push(mark.name)
        const segment = segments[index]
        if (segment) lines.push(tx(`bd.segment.${segment}`, segment))
        lines.push(`${label}: ${value === null || value === undefined ? t('bd.trend.gap') : format(value)}`)
        if (input.extra) lines.push(...input.extra(index))
        return tipHtml(lines)
      },
    },
    xAxis: {
      type: 'category',
      data: [...dates],
      axisTick: { show: false },
      axisLine: { lineStyle: { color: axisLine } },
      axisLabel: { color: text, hideOverlap: true, formatter: (value: string | number) => String(value).slice(5) },
    },
    yAxis: {
      type: 'value',
      axisLabel: { color: text, formatter: (value: string | number) => compact(Number(value)) },
      splitLine: { lineStyle: { color: grid } },
    },
    series: [{ type: 'bar', name: label, barMaxWidth: 16, data }],
  }
}
