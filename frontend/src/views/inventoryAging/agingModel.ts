// Data-to-view mapping for the FBA inventory aging page. The only input is the server response: nothing is estimated,
// no partial total is shown as a total, and an incomplete ring is never drawn as if it were a whole distribution.
// Money arrives as exact CNY-yuan decimal strings and is shown as RMB W (1 W = 10,000 yuan) with exact decimal
// arithmetic (BigInt), not through floating point.
import type { PieSeriesOption } from 'echarts/charts'
import { cssToken, type TrendChartOption } from '../../components/metrics/chartTypes'
import { t, type MessageKey } from '../../i18n'
import {
  AGING_BUCKET_KEYS,
  type AgingBucket,
  type AgingBucketKey,
  type AgingCategory,
  type AgingMetric,
  type AgingQuality,
  type AgingSummary,
} from '../../types/inventoryAging'
import { formatCount, formatDecimal } from '../../utils/format'
import { categoryDisplayName } from '../../utils/categoryLabel'

/* ---------- exact decimal display ---------- */

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/

/**
 * Multiplies a decimal string by 10^(-places) (positive places divide) and rounds half away from zero to `digits`
 * decimals. Returns a plain string like "-1234.57", or null when the input is not a decimal string.
 */
export function scaleDecimal(value: string, places: number, digits: number): string | null {
  const match = DECIMAL.exec(value)
  if (match === null) return null
  const negative = match[1] === '-'
  const fraction = match[3] ?? ''
  let n = BigInt(`${match[2]}${fraction}`)
  let scale = fraction.length + places
  if (scale < 0) {
    n *= 10n ** BigInt(-scale)
    scale = 0
  }
  if (scale <= digits) {
    n *= 10n ** BigInt(digits - scale)
  } else {
    const divisor = 10n ** BigInt(scale - digits)
    const quotient = n / divisor
    n = n % divisor * 2n >= divisor ? quotient + 1n : quotient
  }
  const text = n.toString().padStart(digits + 1, '0')
  const head = digits === 0 ? text : text.slice(0, -digits)
  const tail = digits === 0 ? '' : `.${text.slice(-digits)}`
  return `${negative && n !== 0n ? '-' : ''}${head}${tail}`
}

function group(plain: string): string {
  const negative = plain.startsWith('-')
  const [head = '', tail] = (negative ? plain.slice(1) : plain).split('.')
  const grouped = head.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}${grouped}${tail === undefined ? '' : `.${tail}`}`
}

/** CNY yuan -> "12,345.68" (RMB W, 2 decimals). The unit is shown separately (`aging.unit.rmbW`). */
export function formatWan(yuan: string): string | null {
  const plain = scaleDecimal(yuan, 4, 2)
  return plain === null ? null : group(plain)
}

/** Fraction -> "12.3%". Never capped: 1.2 is "120.0%". */
export function formatPercent(fraction: string): string | null {
  const plain = scaleDecimal(fraction, -2, 1)
  return plain === null ? null : `${group(plain)}%`
}

/** Share of a part in a whole, as "12.3%"; null when the whole is not positive. */
export function formatShare(part: number, whole: number): string | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return null
  return `${((part / whole) * 100).toFixed(1)}%`
}

export function formatPieces(value: string): string {
  return formatDecimal(value, 'decimal')
}

/* ---------- metrics ---------- */

/** A metric is complete only with a value and no missing operand row; `knownValue` never counts as a total. */
export function metricComplete(metric: AgingMetric): boolean {
  return metric.value !== null && metric.missingRows === 0
}

function metricNumber(metric: AgingMetric): number {
  return metric.value === null ? Number.NaN : Number(metric.value)
}

/* ---------- KPIs ---------- */

export type AgingKpiState = 'ok' | 'incomplete' | 'unavailable'
export type AgingKpiKey =
  | 'inventoryValue'
  | 'sellingValue'
  | 'transitValue'
  | 'over90Ratio'
  | 'over90SkuCount'
  | 'over180Ratio'
  | 'over180SkuCount'

export interface AgingKpi {
  key: AgingKpiKey
  label: string
  state: AgingKpiState
  /** Formatted value; null whenever the state is not 'ok'. */
  text: string | null
  /** Unit shown beside the value (RMB · W, SKUs); the ratio has none. */
  unit: string | null
  /** Second line: a partial-subtotal disclosure, a missing reason or the supporting quantity. */
  detail: string | null
}

function moneyKpi(key: AgingKpiKey, label: string, metric: AgingMetric): AgingKpi {
  const unit = t('aging.unit.rmbW')
  if (metricComplete(metric)) {
    return { key, label, state: 'ok', text: formatWan(metric.value ?? ''), unit, detail: null }
  }
  const known = formatWan(metric.knownValue)
  const detail =
    metric.missingRows > 0 && known !== null
      ? t('aging.kpi.knownOnly', { value: known, rows: formatCount(metric.missingRows) ?? metric.missingRows })
      : t('aging.kpi.sourceMissing')
  return { key, label, state: 'incomplete', text: null, unit, detail }
}

function ratioKpi(key: AgingKpiKey, label: string, ratio: string | null, numerator: AgingMetric, denominator: AgingMetric): AgingKpi {
  const text = ratio === null ? null : formatPercent(ratio)
  if (text === null) {
    return { key, label, state: 'unavailable', text: null, unit: null, detail: t('aging.kpi.ratioUnavailable') }
  }
  const detail =
    metricComplete(numerator) && metricComplete(denominator)
      ? t('aging.kpi.ratioBasis', { part: formatPieces(numerator.value ?? ''), whole: formatPieces(denominator.value ?? '') })
      : null
  return { key, label, state: 'ok', text, unit: null, detail }
}

function countKpi(key: AgingKpiKey, label: string, count: number | null): AgingKpi {
  if (count === null) return { key, label, state: 'unavailable', text: null, unit: null, detail: t('aging.kpi.countUnavailable') }
  return { key, label, state: 'ok', text: formatCount(count), unit: t('aging.unit.sku'), detail: null }
}

/** Exactly the seven requested KPIs, in display order. */
export function buildKpis(summary: AgingSummary): AgingKpi[] {
  return [
    moneyKpi('inventoryValue', t('aging.kpi.inventoryValue'), summary.inventoryValue),
    moneyKpi('sellingValue', t('aging.kpi.sellingValue'), summary.sellingValue),
    moneyKpi('transitValue', t('aging.kpi.transitValue'), summary.transitValue),
    ratioKpi('over90Ratio', t('aging.kpi.over90Ratio'), summary.over90Ratio, summary.over90Quantity, summary.sellingQuantity),
    countKpi('over90SkuCount', t('aging.kpi.over90SkuCount'), summary.over90SkuCount),
    ratioKpi('over180Ratio', t('aging.kpi.over180Ratio'), summary.over180Ratio, summary.over180Quantity, summary.sellingQuantity),
    countKpi('over180SkuCount', t('aging.kpi.over180SkuCount'), summary.over180SkuCount),
  ]
}

/* ---------- bucket structure ---------- */

const BUCKET_LABEL: Record<AgingBucketKey, MessageKey> = {
  age0To30: 'fba.column.age0To30',
  age31To60: 'fba.column.age31To60',
  age61To90: 'fba.column.age61To90',
  age91To180: 'fba.column.age91To180',
  ageOver180: 'fba.column.ageOver180',
}

/** Bucket colours run monotonically from fresh to aged risk; they are fixed per bucket so the rings and ledger read identically. */
const BUCKET_COLOR_TOKEN: Record<AgingBucketKey, string> = {
  age0To30: '--yfn-success-600',
  age31To60: '--yfn-chart-2',
  age61To90: '--yfn-brand-600',
  age91To180: '--yfn-chart-3',
  ageOver180: '--yfn-danger-600',
}

export function bucketLabel(key: AgingBucketKey): string {
  return t(BUCKET_LABEL[key])
}

export interface AgingCell {
  /** Complete value text, or null when incomplete. */
  text: string | null
  /** Disclosure shown as a title when the cell is incomplete (partial subtotal, missing rows). */
  hint: string | null
  share: string | null
}

export interface AgingBucketRow {
  key: AgingBucketKey
  label: string
  color: string
  present: boolean
  quantity: AgingCell
  value: AgingCell
}

function metricCell(metric: AgingMetric | undefined, format: (value: string) => string | null, unit: string): AgingCell {
  if (metric === undefined) return { text: null, hint: t('aging.bucket.notReturned'), share: null }
  if (metricComplete(metric)) return { text: format(metric.value ?? ''), hint: null, share: null }
  const known = format(metric.knownValue)
  const hint =
    metric.missingRows > 0 && known !== null
      ? t('aging.cell.knownOnly', { value: known, unit, rows: formatCount(metric.missingRows) ?? metric.missingRows })
      : t('aging.kpi.sourceMissing')
  return { text: null, hint, share: null }
}

/** Always five rows in the fixed order; a bucket the server did not return is shown as not returned, never as 0. */
export function buildBucketRows(buckets: readonly AgingBucket[]): AgingBucketRow[] {
  const byKey = new Map<AgingBucketKey, AgingBucket>(buckets.map((bucket) => [bucket.key, bucket]))
  const pieces = t('aging.unit.pcs')
  const wan = t('aging.unit.rmbW')
  const rows: AgingBucketRow[] = AGING_BUCKET_KEYS.map((key) => {
    const bucket = byKey.get(key)
    const token = BUCKET_COLOR_TOKEN[key]
    return {
      key,
      label: bucketLabel(key),
      color: `var(${token})`,
      present: bucket !== undefined,
      quantity: metricCell(bucket?.quantity, formatPieces, pieces),
      value: metricCell(bucket?.value, formatWan, wan),
    }
  })
  // Shares exist only when the whole distribution is known and positive.
  applyShares(rows, 'quantity', AGING_BUCKET_KEYS.map((key) => byKey.get(key)?.quantity))
  applyShares(rows, 'value', AGING_BUCKET_KEYS.map((key) => byKey.get(key)?.value))
  return rows
}

function applyShares(rows: AgingBucketRow[], field: 'quantity' | 'value', metrics: Array<AgingMetric | undefined>): void {
  if (!metrics.every((metric) => metric !== undefined && metricComplete(metric))) return
  const numbers = metrics.map((metric) => (metric === undefined ? Number.NaN : metricNumber(metric)))
  const total = numbers.reduce((sum, n) => sum + n, 0)
  rows.forEach((row, index) => {
    row[field].share = formatShare(numbers[index] ?? Number.NaN, total)
  })
}

/* ---------- doughnut rings ---------- */

/**
 * ok          every segment is known and the total is positive: the ring is drawn.
 * partial     some segment (or the scope total) is missing: NO ring, a dashed placeholder and the per-segment list.
 * unavailable nothing usable is known.
 * empty       the scope is known to hold none of this stock (a real zero): no ring to draw.
 */
export type DonutState = 'ok' | 'partial' | 'unavailable' | 'empty'

export interface DonutEntry {
  key: string
  label: string
  /** Full unstripped label (e.g. raw category name) for tooltips and aria-label. */
  rawLabel: string
  color: string
  /** Formatted value (pieces or RMB W); null when the segment is incomplete. */
  text: string | null
  hint: string | null
  share: string | null
  /** Extra column text (SKU count for categories); null = not provided. */
  extra: string | null
}

export interface DonutModel {
  state: DonutState
  entries: DonutEntry[]
  option: TrendChartOption | null
  /** Segments whose value is incomplete. */
  missing: number
  /** Total of the drawn ring (formatted), only for state 'ok'. */
  totalText: string | null
}

interface DonutInput {
  key: string
  label: string
  rawLabel?: string
  token: string
  metric: AgingMetric | undefined
  extra?: string | null
}

interface DonutConfig {
  format: (value: string) => string | null
  unit: string
  /** The scope total the segments must add up to; when it is not complete the ring cannot be proven whole. */
  gate?: AgingMetric
  /** Collapse the smallest segments into one "Others" entry beyond this count (complete rings only). */
  maxSegments?: number
}

function tooltipIndex(params: unknown): number {
  const first = Array.isArray(params) ? params[0] : params
  if (first === null || typeof first !== 'object') return -1
  const index = (first as Record<string, unknown>).dataIndex
  return typeof index === 'number' ? index : -1
}

function buildDonut(inputs: DonutInput[], config: DonutConfig): DonutModel {
  const surface = cssToken('--yfn-surface-panel', '')
  const tipBg = cssToken('--yfn-surface-overlay', '')
  const tipBorder = cssToken('--yfn-border-strong', '')
  const tipText = cssToken('--yfn-text-primary', '')
  const monoFont = cssToken('--yfn-font-mono', '')
  const shadowColor = cssToken('--yfn-scrim', '')
  const measured = inputs.map((input) => {
    const complete = input.metric !== undefined && metricComplete(input.metric)
    const number = complete && input.metric !== undefined ? metricNumber(input.metric) : Number.NaN
    return { input, complete, number }
  })
  const missing = measured.filter((entry) => !entry.complete).length
  const gateKnown = config.gate === undefined || metricComplete(config.gate)
  const allKnown = missing === 0 && gateKnown

  let work = measured
  if (allKnown && config.maxSegments !== undefined && measured.length > config.maxSegments) {
    const sorted = [...measured].sort((a, b) => b.number - a.number)
    const head = sorted.slice(0, config.maxSegments)
    const tail = sorted.slice(config.maxSegments)
    const sum = tail.reduce((total, entry) => total + entry.number, 0)
    work = [
      ...head,
      {
        input: { key: '__others', label: t('aging.category.others', { count: tail.length }), token: '--yfn-chart-4', metric: undefined, extra: null },
        complete: true,
        number: sum,
      },
    ]
  }

  const total = allKnown ? work.reduce((sum, entry) => sum + entry.number, 0) : Number.NaN
  const entries: DonutEntry[] = work.map((entry) => {
    const { input } = entry
    const isOthers = input.key === '__others'
    const text = isOthers ? config.format(String(entry.number)) : entry.complete && input.metric !== undefined ? config.format(input.metric.value ?? '') : null
    const known = input.metric !== undefined && !entry.complete ? config.format(input.metric.knownValue) : null
    const hint =
      entry.complete || input.metric === undefined
        ? input.metric === undefined && !isOthers
          ? t('aging.bucket.notReturned')
          : null
        : known !== null && input.metric.missingRows > 0
          ? t('aging.cell.knownOnly', { value: known, unit: config.unit, rows: formatCount(input.metric.missingRows) ?? input.metric.missingRows })
          : t('aging.kpi.sourceMissing')
    return {
      key: input.key,
      label: input.label,
      rawLabel: input.rawLabel ?? input.label,
      color: `var(${input.token})`,
      text,
      hint,
      share: allKnown && entry.complete ? formatShare(entry.number, total) : null,
      extra: input.extra ?? null,
    }
  })

  let state: DonutState
  if (inputs.length === 0) {
    // No segment at all: a real zero only when the known scope total says so, otherwise the segments are not provided.
    state = config.gate !== undefined && gateKnown && metricNumber(config.gate) === 0 ? 'empty' : 'unavailable'
  } else if (!allKnown) {
    // Some segment or the scope total is missing: never a ring. Partial when something is known, else unavailable.
    state = work.some((entry) => entry.complete) ? 'partial' : 'unavailable'
  } else {
    state = total > 0 ? 'ok' : 'empty'
  }

  let option: TrendChartOption | null = null
  if (state === 'ok') {
    const data = work.map((entry) => ({
      name: entry.input.label,
      value: entry.number,
      itemStyle: { color: cssToken(entry.input.token, '') || undefined },
    }))
    const series: PieSeriesOption = {
      type: 'pie',
      radius: ['62%', '86%'],
      center: ['50%', '50%'],
      avoidLabelOverlap: true,
      minAngle: 3,
      label: { show: false },
      labelLine: { show: false },
      itemStyle: { borderColor: surface || undefined, borderWidth: 2.5, borderRadius: 3 },
      emphasis: {
        scale: true,
        scaleSize: 4,
        itemStyle: {
          shadowBlur: 10,
          shadowColor: shadowColor || undefined,
        },
      },
      data,
    }
    option = {
      aria: { enabled: true },
      animation: false,
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: tipBg || undefined,
        borderColor: tipBorder || undefined,
        borderWidth: 1,
        textStyle: { color: tipText || undefined, fontSize: 12, fontFamily: monoFont || undefined },
        formatter: (params: unknown): string => {
          const entry = entries[tooltipIndex(params)]
          if (entry === undefined) return ''
          const share = entry.share === null ? '' : ` · ${entry.share}`
          const extra = entry.extra === null ? '' : `<br/>${t('aging.category.skuHead')}: ${entry.extra}`
          return `<strong>${entry.label}</strong><br/>${entry.text ?? ''} ${config.unit}${share}${extra}`
        },
      },
      series: [series],
    }
  }

  return { state, entries, option, missing, totalText: state === 'ok' ? config.format(String(total)) : null }
}

/** Value by age: bucket value (quantity x unit value), RMB W. */
export function buildValueDonut(buckets: readonly AgingBucket[]): DonutModel {
  const byKey = new Map<AgingBucketKey, AgingBucket>(buckets.map((bucket) => [bucket.key, bucket]))
  const inputs = AGING_BUCKET_KEYS.map((key): DonutInput => ({
    key,
    label: bucketLabel(key),
    token: BUCKET_COLOR_TOKEN[key],
    metric: byKey.get(key)?.value,
  }))
  return buildDonut(inputs, { format: formatWan, unit: t('aging.unit.rmbW') })
}

/** Quantity by age: bucket pieces. */
export function buildQuantityDonut(buckets: readonly AgingBucket[]): DonutModel {
  const byKey = new Map<AgingBucketKey, AgingBucket>(buckets.map((bucket) => [bucket.key, bucket]))
  const inputs = AGING_BUCKET_KEYS.map((key): DonutInput => ({
    key,
    label: bucketLabel(key),
    token: BUCKET_COLOR_TOKEN[key],
    metric: byKey.get(key)?.quantity,
  }))
  return buildDonut(inputs, { format: formatPieces, unit: t('aging.unit.pcs') })
}

const CATEGORY_TOKENS = ['--yfn-chart-1', '--yfn-chart-2', '--yfn-chart-3', '--yfn-chart-5', '--yfn-chart-6', '--yfn-chart-7', '--yfn-chart-8'] as const
export const CATEGORY_MAX_SEGMENTS = 7

export function categoryLabel(category: AgingCategory): string {
  return category.categoryName ?? category.categoryCode ?? t('aging.category.unknown')
}

/** >90-day pieces by category. An unknown category stays its own segment; the ring needs the >90 total to be known. */
export function buildCategoryDonut(categories: readonly AgingCategory[], over90Quantity: AgingMetric): DonutModel {
  const unknownLabel = t('aging.category.unknown')
  const inputs = categories.map((category, index): DonutInput => {
    const raw = categoryLabel(category)
    const display = category.categoryName === null && category.categoryCode === null ? unknownLabel : categoryDisplayName(raw)
    return {
      key: `${category.categoryCode ?? ''}\u0000${category.categoryName ?? ''}\u0000${index}`,
      label: display,
      rawLabel: raw,
      token: CATEGORY_TOKENS[index % CATEGORY_TOKENS.length] ?? '--yfn-chart-1',
      metric: category.quantity,
      extra: category.skuCount === null ? null : (formatCount(category.skuCount) ?? String(category.skuCount)),
    }
  })
  return buildDonut(inputs, { format: formatPieces, unit: t('aging.unit.pcs'), gate: over90Quantity, maxSegments: CATEGORY_MAX_SEGMENTS })
}

/* ---------- warnings ---------- */

/** Concise localized text for a contract warning code; an unknown code is still shown (never dropped). */
export function warningText(code: string, quality: AgingQuality): string {
  switch (code) {
    case 'missingValues':
      return t('aging.warning.missingValues')
    case 'ageBalanceMismatch':
      return t('aging.warning.ageBalanceMismatch', { count: formatCount(quality.ageBalanceMismatchRows) ?? quality.ageBalanceMismatchRows })
    case 'missingSku':
      return t('aging.warning.missingSku', { count: formatCount(quality.missingSkuRows) ?? quality.missingSkuRows })
    case 'noPublishedSnapshot':
      return t('aging.warning.noPublishedSnapshot')
    default:
      return t('aging.warning.other', { code })
  }
}
