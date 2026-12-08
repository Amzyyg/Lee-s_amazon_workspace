import type { BarSeriesOption, LineSeriesOption, PieSeriesOption } from 'echarts/charts'
import type {
  AriaComponentOption,
  AxisPointerComponentOption,
  GridComponentOption,
  LegendComponentOption,
  TooltipComponentOption,
} from 'echarts/components'
import type { ComposeOption } from 'echarts/core'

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

/** Reads a CSS custom property so chart colours stay in tokens.css. */
export function cssToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value.length > 0 ? value : fallback
}
