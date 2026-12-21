// Pure ECharts option builders for the Overview. Only line and bar series are used because the shared EChart host
// registers nothing else. Rules every builder keeps: an unknown value is a gap (the '-' point), never a zero; labels that
// come from the server are HTML-escaped before they reach a tooltip; colours come from tokens (overview.css / tokens.css).
import type { BarSeriesOption, LineSeriesOption } from 'echarts/charts'
import { cssToken, type TrendChartOption } from '../../components/metrics/chartTypes'
import { resolvedTheme } from '../../composables/useTheme'
import { t } from '../../i18n'
import type { MetricMap, MetricValue } from '../../types/common'
import type { OverviewStockBucket } from '../../types/overview'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { DISPLAY_LOCALE, formatCount } from '../../utils/format'
import {
  bucketLabel,
  reasonText,
  type BalanceDef,
  chartNumber,
  isSyntheticKind,
  metricText,
  type KpiDef,
} from './overviewMetrics'

/** Height of one horizontal bar row, in px (mirrors --ov-bar-row in overview.css). */
export const BAR_ROW_PX = 26
/** Largest height a bar chart grows to before its box scrolls (mirrors the CSS max-height of .ov-scroll). */
export const BAR_BOX_MAX_PX = 420

const SHARED_FONT_FALLBACKS: Readonly<Record<string, string>> = {
  '--yfn-font-sans': '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", Arial, sans-serif',
  '--yfn-font-mono': '"Cascadia Mono", ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", monospace',
}

const LIGHT_TOKEN_FALLBACKS: Readonly<Record<string, string>> = {
  ...SHARED_FONT_FALLBACKS,
  '--yfn-chart-text': '#586c87',
  '--yfn-chart-grid': '#dce5f1',
  '--yfn-border-control': '#aabbd2',
  '--yfn-surface-overlay': '#ffffff',
  '--yfn-text-primary': '#0f1d33',
  '--yfn-info-50': 'rgba(32, 89, 207, 0.09)',
  '--ov-c-units': '#375785',
  '--ov-c-gmv': '#2059cf',
  '--ov-c-profit': '#133982',
  '--ov-c-loss': '#c53030',
  '--ov-c-margin': '#b45309',
  '--ov-c-ad-spend': '#c53030',
  '--ov-c-ad-sales': '#2059cf',
  '--ov-c-acos': '#b45309',
  '--ov-c-fba': '#2059cf',
  '--ov-c-domestic': '#375785',
  '--ov-c-synthetic': '#8395ad',
}

const DARK_TOKEN_FALLBACKS: Readonly<Record<string, string>> = {
  ...SHARED_FONT_FALLBACKS,
  '--yfn-chart-text': '#8da2c2',
  '--yfn-chart-grid': '#22324c',
  '--yfn-border-control': '#3b537a',
  '--yfn-surface-overlay': '#18253a',
  '--yfn-text-primary': '#e8f0fc',
  '--yfn-info-50': 'rgba(100, 153, 251, 0.12)',
  '--ov-c-units': '#8ca8d4',
  '--ov-c-gmv': '#538df8',
  '--ov-c-profit': '#a5c7ff',
  '--ov-c-loss': '#ef4444',
  '--ov-c-margin': '#f59e0b',
  '--ov-c-ad-spend': '#ef4444',
  '--ov-c-ad-sales': '#538df8',
  '--ov-c-acos': '#f59e0b',
  '--ov-c-fba': '#538df8',
  '--ov-c-domestic': '#8ca8d4',
  '--ov-c-synthetic': '#728196',
}

/** Tracks `resolvedTheme` so chart `computed()`s recompute whenever `data-theme` changes. */
export function tokenColor(name: string): string {
  const fallbacks = resolvedTheme.value === 'dark' ? DARK_TOKEN_FALLBACKS : LIGHT_TOKEN_FALLBACKS
  return cssToken(name, fallbacks[name] ?? fallbacks['--yfn-chart-text'] ?? '#4b596b')
}

const compactFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { notation: 'compact', maximumFractionDigits: 1 })

function compact(value: number): string {
  return compactFormat.format(value)
}

function percentTick(value: number): string {
  return `${compact(value * 100)}%`
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Tooltip body: the first line is emphasised, every line is escaped. */
function tipHtml(lines: readonly string[]): string {
  return lines.map((line, index) => (index === 0 ? `<b>${escapeHtml(line)}</b>` : escapeHtml(line))).join('<br/>')
}

/** Index of the hovered category/point in an ECharts tooltip callback (-1 when it cannot be read). */
function dataIndexOf(params: unknown): number {
  const first: unknown = Array.isArray(params) ? params[0] : params
  if (first !== null && typeof first === 'object') {
    const index = (first as Record<string, unknown>).dataIndex
    if (typeof index === 'number') return index
  }
  return -1
}

/** Text of a value with its currency code, e.g. "1,234.00 CNY". The code is never a symbol. */
function withCurrency(text: string, currency: string | null, money: boolean): string {
  return money && currency !== null && currency !== '' ? `${text} ${currency}` : text
}

function axisStyle(): { text: string; grid: string; axisLine: string; tipBg: string; tipText: string; pointer: string; sansFont: string; monoFont: string } {
  return {
    text: tokenColor('--yfn-chart-text'),
    grid: tokenColor('--yfn-chart-grid'),
    axisLine: tokenColor('--yfn-border-control'),
    tipBg: tokenColor('--yfn-surface-overlay'),
    tipText: tokenColor('--yfn-text-primary'),
    pointer: tokenColor('--yfn-info-50'),
    sansFont: tokenColor('--yfn-font-sans'),
    monoFont: tokenColor('--yfn-font-mono'),
  }
}

// ---- daily development ----

/** Value objects of one metric on the axis; undefined where the date has no point or the point omits the key. */
export function metricsOnAxis<K extends string>(
  dates: readonly string[],
  points: ReadonlyArray<{ date: string; metrics: Partial<Record<K, MetricValue>> }>,
  key: K,
): Array<MetricValue | undefined> {
  const byDate = new Map<string, { date: string; metrics: Partial<Record<K, MetricValue>> }>()
  for (const point of points) byDate.set(point.date, point)
  return dates.map((date) => byDate.get(date)?.metrics[key])
}

/** Number of days on the axis whose value is not known (they are drawn as gaps). */
export function gapCount(metrics: ReadonlyArray<MetricValue | undefined>): number {
  return metrics.filter((metric) => chartNumber(metric) === null).length
}

type BarDatum = number | '-' | { value: number; itemStyle: { color: string } }

export function trendOption(input: {
  def: KpiDef
  dates: readonly string[]
  metrics: ReadonlyArray<MetricValue | undefined>
  currency: string | null
}): TrendChartOption {
  const { def, dates, metrics, currency } = input
  const color = tokenColor(def.colorToken)
  const loss = tokenColor('--ov-c-loss')
  const style = axisStyle()
  const label = t(def.labelKey)
  const numbers = metrics.map(chartNumber)
  const isBar = def.key === 'units' || def.key === 'netProfit'

  let series: BarSeriesOption | LineSeriesOption
  if (isBar) {
    const data: BarDatum[] = numbers.map((n) =>
      n === null ? '-' : def.key === 'netProfit' && n < 0 ? { value: n, itemStyle: { color: loss } } : n,
    )
    series = { type: 'bar', name: label, itemStyle: { color }, barMaxWidth: 18, data }
  } else {
    const data = numbers.map((n) => (n === null ? '-' : n))
    series = {
      type: 'line',
      name: label,
      showSymbol: false,
      connectNulls: false,
      lineStyle: { color, width: 2 },
      itemStyle: { color },
      ...(def.key === 'sales' ? { areaStyle: { color, opacity: 0.12 } } : {}),
      data,
    }
  }

  return {
    aria: { enabled: true },
    animation: false,
    textStyle: { fontFamily: style.sansFont },
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'axis',
      backgroundColor: style.tipBg,
      borderColor: style.axisLine,
      borderWidth: 1,
      textStyle: { color: style.tipText, fontSize: 12, fontFamily: style.monoFont },
      axisPointer: isBar
        ? { type: 'shadow', shadowStyle: { color: style.pointer } }
        : { type: 'line', lineStyle: { color: style.axisLine } },
      formatter: (params: unknown) => {
        const index = dataIndexOf(params)
        const date = dates[index]
        if (date === undefined) return ''
        const metric = metrics[index]
        const value =
          metric === undefined
            ? t('overview.tip.noData')
            : withCurrency(metricText(metric, def.format), currency, def.money && chartNumber(metric) !== null)
        return tipHtml([date, `${label}: ${value}`])
      },
    },
    xAxis: {
      type: 'category',
      data: [...dates],
      axisTick: { show: false },
      axisLine: { lineStyle: { color: style.axisLine } },
      axisLabel: { color: style.text, fontFamily: style.monoFont, hideOverlap: true, formatter: (value: string | number) => String(value).slice(5) },
    },
    yAxis: {
      type: 'value',
      axisLine: { show: false },
      axisLabel: { color: style.text, fontFamily: style.monoFont, formatter: (value: string | number) => (def.format === 'percent' ? percentTick(Number(value)) : compact(Number(value))) },
      splitLine: { lineStyle: { color: style.grid } },
    },
    series: [series],
  }
}

// ---- horizontal bars (stock balances) ----

export interface BarRow {
  id: string
  label: string
  /** null = unknown: no bar is drawn and the axis label says so. */
  value: number | null
  /** Value text shown at the bar end. */
  text: string
  color: string
  /** Plain tooltip lines (escaped by the builder); the first one is emphasised. */
  tooltip: readonly string[]
}

export function barChartHeight(rowCount: number): number {
  return Math.max(120, 24 + rowCount * BAR_ROW_PX)
}

export function horizontalBarOption(rows: readonly BarRow[], labelWidth: number): TrendChartOption {
  const style = axisStyle()
  const names = rows.map((row) => (row.value === null ? `${row.label} (${t('overview.value.unknown')})` : row.label))
  const data = rows.map((row) =>
    row.value === null
      ? '-'
      : {
          value: row.value,
          itemStyle: { color: row.color, borderRadius: [0, 2, 2, 0] },
          label: { show: true, color: style.tipText, fontFamily: style.monoFont, position: row.value < 0 ? ('left' as const) : ('right' as const), formatter: () => row.text },
        },
  )
  return {
    aria: { enabled: true },
    animation: false,
    textStyle: { fontFamily: style.sansFont },
    grid: { left: 8, right: 96, top: 4, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'item',
      backgroundColor: style.tipBg,
      borderColor: style.axisLine,
      borderWidth: 1,
      textStyle: { color: style.tipText, fontSize: 12, fontFamily: style.monoFont },
      formatter: (params: unknown) => {
        const row = rows[dataIndexOf(params)]
        return row === undefined ? '' : tipHtml(row.tooltip)
      },
    },
    xAxis: {
      type: 'value',
      axisLine: { lineStyle: { color: style.axisLine } },
      axisLabel: { color: style.text, fontFamily: style.monoFont, formatter: (value: string | number) => compact(Number(value)) },
      splitLine: { lineStyle: { color: style.grid } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: rows.map((row) => row.id),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: style.axisLine } },
      axisLabel: {
        color: style.text,
        fontFamily: style.sansFont,
        width: labelWidth,
        overflow: 'truncate',
        formatter: (_id: string | number, index: number) => names[index] ?? '',
      },
    },
    series: [{ type: 'bar', barMaxWidth: 16, data }],
  }
}

// ---- advertising ----

export function adsOption(input: {
  dates: readonly string[]
  cost: ReadonlyArray<MetricValue | undefined>
  adSales: ReadonlyArray<MetricValue | undefined>
  acos: ReadonlyArray<MetricValue | undefined>
  currency: string | null
}): TrendChartOption {
  const { dates, cost, adSales, acos, currency } = input
  const style = axisStyle()
  const spendColor = tokenColor('--ov-c-ad-spend')
  const salesColor = tokenColor('--ov-c-ad-sales')
  const acosColor = tokenColor('--ov-c-acos')
  const spendName = t('metric.adSpend')
  const salesName = t('metric.adSales')
  const acosName = t('metric.acos')
  const asData = (list: ReadonlyArray<MetricValue | undefined>): Array<number | '-'> =>
    list.map((metric) => chartNumber(metric) ?? '-')
  const lines = (index: number): string[] => {
    const part = (name: string, list: ReadonlyArray<MetricValue | undefined>, format: 'currency' | 'percent'): string => {
      const metric = list[index]
      if (metric === undefined) return `${name}: ${t('overview.tip.noData')}`
      return `${name}: ${withCurrency(metricText(metric, format), currency, format === 'currency' && chartNumber(metric) !== null)}`
    }
    return [part(spendName, cost, 'currency'), part(salesName, adSales, 'currency'), part(acosName, acos, 'percent')]
  }
  return {
    aria: { enabled: true },
    animation: false,
    textStyle: { fontFamily: style.sansFont },
    grid: { left: 8, right: 8, top: 36, bottom: 8, containLabel: true },
    legend: { top: 0, textStyle: { color: style.text, fontFamily: style.sansFont } },
    tooltip: {
      trigger: 'axis',
      backgroundColor: style.tipBg,
      borderColor: style.axisLine,
      borderWidth: 1,
      textStyle: { color: style.tipText, fontSize: 12, fontFamily: style.monoFont },
      axisPointer: { type: 'shadow', shadowStyle: { color: style.pointer } },
      formatter: (params: unknown) => {
        const index = dataIndexOf(params)
        const date = dates[index]
        if (date === undefined) return ''
        return tipHtml([date, ...lines(index)])
      },
    },
    xAxis: {
      type: 'category',
      data: [...dates],
      axisTick: { show: false },
      axisLine: { lineStyle: { color: style.axisLine } },
      axisLabel: { color: style.text, fontFamily: style.monoFont, hideOverlap: true, formatter: (value: string | number) => String(value).slice(5) },
    },
    yAxis: [
      { type: 'value', axisLine: { show: false }, axisLabel: { color: style.text, fontFamily: style.monoFont, formatter: (value: string | number) => compact(Number(value)) }, splitLine: { lineStyle: { color: style.grid } } },
      { type: 'value', axisLine: { show: false }, axisLabel: { color: style.text, fontFamily: style.monoFont, formatter: (value: string | number) => percentTick(Number(value)) }, splitLine: { show: false } },
    ],
    series: [
      { type: 'bar', name: spendName, yAxisIndex: 0, itemStyle: { color: spendColor }, barMaxWidth: 18, data: asData(cost) },
      {
        type: 'line',
        name: salesName,
        yAxisIndex: 0,
        showSymbol: false,
        connectNulls: false,
        lineStyle: { color: salesColor, width: 2 },
        itemStyle: { color: salesColor },
        data: asData(adSales),
      },
      {
        type: 'line',
        name: acosName,
        yAxisIndex: 1,
        showSymbol: false,
        connectNulls: false,
        lineStyle: { color: acosColor, width: 1.5, type: 'dashed' },
        itemStyle: { color: acosColor },
        data: asData(acos),
      },
    ],
  }
}

// ---- stock ----

/** One bar per source balance. Balances overlap, so they are separate bars and are never stacked or summed. */
export function stockBalanceBars<K extends string>(defs: readonly BalanceDef<K>[], totals: MetricMap<K>, color: string): BarRow[] {
  return defs.map((def) => {
    const metric = totals[def.key]
    const label = t(def.labelKey)
    const text = metricText(metric, 'integer')
    return { id: def.key, label, value: chartNumber(metric), text, color, tooltip: [label, text] }
  })
}

/**
 * Bars of one balance per category bucket of the current snapshot. A bucket whose rows do not share one unit has no
 * figure (unknown), exactly like a mixed block total. The synthetic bucket is pinned last in grey.
 */
export function stockCategoryBars<K extends string>(
  buckets: ReadonlyArray<OverviewStockBucket<K>>,
  balance: K,
  balanceLabel: string,
  color: string,
): BarRow[] {
  const syntheticColor = tokenColor('--ov-c-synthetic')
  const entries = buckets.map((bucket) => {
    const single = bucket.unitState === 'single'
    const metric = single ? bucket.metrics[balance] : undefined
    const rawLabel = bucketLabel(bucket.kind, bucket.key, bucket.label)
    const synthetic = isSyntheticKind(bucket.kind)
    const label = synthetic ? rawLabel : categoryDisplayName(rawLabel)
    const text = metricText(metric, 'integer')
    const tooltip: string[] = [label, `${balanceLabel}: ${text}`]
    if (synthetic) tooltip.push(t('overview.stock.unclassifiedHint'))
    if (!single) tooltip.push(reasonText(bucket.unitReasonCode) ?? t('overview.stock.unitUnconfirmed'))
    if (bucket.rows !== null) tooltip.push(t('overview.stock.rows', { count: formatCount(bucket.rows) ?? '' }))
    const row: BarRow = {
      id: `${bucket.kind}:${bucket.key}`,
      label,
      value: chartNumber(metric),
      text,
      color: synthetic ? syntheticColor : color,
      tooltip,
    }
    return { row, synthetic, rawLabel }
  })
  const rank = (a: { row: BarRow; rawLabel: string }, b: { row: BarRow; rawLabel: string }): number => {
    if (a.row.value === null && b.row.value === null) return a.rawLabel.localeCompare(b.rawLabel)
    if (a.row.value === null) return 1
    if (b.row.value === null) return -1
    return b.row.value - a.row.value || a.rawLabel.localeCompare(b.rawLabel)
  }
  const real = entries.filter((entry) => !entry.synthetic).sort(rank).map((entry) => entry.row)
  const pinned = entries.filter((entry) => entry.synthetic).map((entry) => entry.row)
  return [...real, ...pinned]
}