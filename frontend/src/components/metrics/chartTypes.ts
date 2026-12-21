import type { BarSeriesOption, LineSeriesOption, PieSeriesOption } from 'echarts/charts'
import type {
  AriaComponentOption,
  AxisPointerComponentOption,
  GridComponentOption,
  LegendComponentOption,
  TooltipComponentOption,
} from 'echarts/components'
import type { ComposeOption } from 'echarts/core'
import { resolvedTheme, type ResolvedTheme } from '../../composables/useTheme'

export type TrendChartOption = ComposeOption<
  | LineSeriesOption
  | PieSeriesOption
  | BarSeriesOption
  | GridComponentOption
  | LegendComponentOption
  | TooltipComponentOption
  | AriaComponentOption
  | AxisPointerComponentOption
>

/**
 * A click on a chart mark. `seriesId` is the `id` a consumer declared on its series (falling back to the series
 * name) and `name` is the x-axis category under the mark, so a consumer maps the click back to its own data instead
 * of depending on ECharts' internal indices.
 */
export interface ChartPick {
  seriesId: string
  name: string
}

export const CHART_SERIES_TOKENS = [
  '--yfn-chart-1',
  '--yfn-chart-2',
  '--yfn-chart-3',
  '--yfn-chart-4',
  '--yfn-chart-5',
  '--yfn-chart-6',
  '--yfn-chart-7',
  '--yfn-chart-8',
] as const

export const CHART_TOKEN_FALLBACKS: Readonly<Record<ResolvedTheme, Readonly<Record<string, string>>>> = {
  light: {
    '--yfn-chart-1': '#2059cf',
    '--yfn-chart-2': '#133982',
    '--yfn-chart-3': '#b45309',
    '--yfn-chart-4': '#375785',
    '--yfn-chart-5': '#2b74e2',
    '--yfn-chart-6': '#c53030',
    '--yfn-chart-7': '#4f46e5',
    '--yfn-chart-8': '#7e3af2',
    '--yfn-chart-grid': '#dce5f1',
    '--yfn-chart-text': '#586c87',
    '--yfn-chart-sales-fill': 'rgba(32, 89, 207, 0.24)',
    '--yfn-surface-panel': '#fafbfd',
    '--yfn-surface-pure': '#ffffff',
    '--yfn-surface-overlay': '#ffffff',
    '--yfn-surface-subtle': '#f3f7fc',
    '--yfn-table-head-bg': '#f0f5fb',
    '--yfn-table-border': '#cbd7e6',
    '--yfn-border-control': '#b5c5d9',
    '--yfn-border-strong': '#aabbd2',
    '--yfn-text-primary': '#0f1d33',
    '--yfn-text-secondary': '#465b78',
    '--yfn-text-muted': '#586c87',
    '--yfn-brand-50': 'rgba(32, 89, 207, 0.09)',
    '--yfn-info-50': 'rgba(55, 87, 133, 0.10)',
    '--yfn-warning-50': 'rgba(180, 83, 9, 0.10)',
    '--yfn-warning-600': '#b45309',
    '--yfn-danger-50': 'rgba(197, 48, 48, 0.10)',
    '--yfn-danger-600': '#c53030',
    '--yfn-trend-up-bg': 'rgba(32, 89, 207, 0.09)',
    '--yfn-trend-up-fg': '#1c4fc0',
    '--yfn-trend-down-bg': 'rgba(197, 48, 48, 0.10)',
    '--yfn-trend-down-fg': '#a62626',
    '--yfn-trend-same-bg': 'rgba(55, 87, 133, 0.10)',
    '--yfn-trend-same-fg': '#375785',
    '--yfn-scrim': 'rgba(15, 29, 51, 0.32)',
  },
  dark: {
    '--yfn-chart-1': '#538df8',
    '--yfn-chart-2': '#a5c7ff',
    '--yfn-chart-3': '#f59e0b',
    '--yfn-chart-4': '#8ca8d4',
    '--yfn-chart-5': '#3b7af5',
    '--yfn-chart-6': '#f87171',
    '--yfn-chart-7': '#818cf8',
    '--yfn-chart-8': '#c084fc',
    '--yfn-chart-grid': '#22324c',
    '--yfn-chart-text': '#8da2c2',
    '--yfn-chart-sales-fill': 'rgba(75, 130, 232, 0.34)',
    '--yfn-surface-panel': '#131e30',
    '--yfn-surface-pure': '#162338',
    '--yfn-surface-overlay': '#18253a',
    '--yfn-surface-subtle': '#101a2a',
    '--yfn-table-head-bg': '#19263c',
    '--yfn-table-border': '#2a3d5c',
    '--yfn-border-control': '#354c70',
    '--yfn-border-strong': '#3b537a',
    '--yfn-text-primary': '#e8f0fc',
    '--yfn-text-secondary': '#93a8c7',
    '--yfn-text-muted': '#7f95b5',
    '--yfn-brand-50': 'rgba(59, 122, 245, 0.16)',
    '--yfn-info-50': 'rgba(140, 168, 212, 0.14)',
    '--yfn-warning-50': 'rgba(245, 158, 11, 0.15)',
    '--yfn-warning-600': '#fbbf24',
    '--yfn-danger-50': 'rgba(239, 68, 68, 0.16)',
    '--yfn-danger-600': '#f87171',
    '--yfn-trend-up-bg': 'rgba(59, 122, 245, 0.16)',
    '--yfn-trend-up-fg': '#74a9ff',
    '--yfn-trend-down-bg': 'rgba(239, 68, 68, 0.16)',
    '--yfn-trend-down-fg': '#f87171',
    '--yfn-trend-same-bg': 'rgba(140, 168, 212, 0.14)',
    '--yfn-trend-same-fg': '#8ca8d4',
    '--yfn-scrim': 'rgba(4, 9, 18, 0.58)',
  },
}

/** Reads a CSS custom property (reactive to light/dark theme switches) so chart colours stay in tokens.css. */
export function cssToken(name: string, fallback = ''): string {
  const theme = resolvedTheme.value
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && typeof getComputedStyle === 'function') {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    if (value.length > 0) return value
  }
  return CHART_TOKEN_FALLBACKS[theme][name] ?? fallback
}

/** Resolves one of the 8 shared Blue Workbench chart series tokens by index. */
export function chartSeriesColor(index: number): string {
  const token = CHART_SERIES_TOKENS[((index % CHART_SERIES_TOKENS.length) + CHART_SERIES_TOKENS.length) % CHART_SERIES_TOKENS.length] ?? '--yfn-chart-1'
  return cssToken(token)
}
