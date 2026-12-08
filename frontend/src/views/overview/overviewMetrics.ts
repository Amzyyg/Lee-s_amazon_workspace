// Overview metric, balance and bucket vocabulary: label keys, formats, colour tokens and small value helpers.
// Pure definitions; nothing here reads a response or computes a business figure.
import type { MetricFormat } from '../../config/metrics'
import { t, type MessageKey } from '../../i18n'
import type { Coverage, MetricValue } from '../../types/common'
import {
  DOMESTIC_BALANCE_KEYS,
  FBA_BALANCE_KEYS,
  type DomesticBalanceKey,
  type FbaBalanceKey,
} from '../../types/overview'
import { formatDecimal } from '../../utils/format'

/** Metrics shown as KPI tiles and as the daily chart (contract: units, GMV, net profit, net margin). */
export type KpiKey = 'units' | 'sales' | 'netProfit' | 'netMargin'

export interface KpiDef {
  key: KpiKey
  labelKey: MessageKey
  hintKey: MessageKey | null
  format: MetricFormat
  /** True for amounts: the currency code is shown beside the figure. */
  money: boolean
  /** CSS custom property (overview.css) that carries the series colour. */
  colorToken: string
}

export const KPI_DEFS: readonly KpiDef[] = [
  { key: 'units', labelKey: 'metric.units', hintKey: null, format: 'integer', money: false, colorToken: '--ov-c-units' },
  { key: 'sales', labelKey: 'overview.metric.gmv', hintKey: 'overview.metric.gmv.hint', format: 'currency', money: true, colorToken: '--ov-c-gmv' },
  { key: 'netProfit', labelKey: 'overview.metric.netProfit', hintKey: 'overview.metric.netProfit.hint', format: 'currency', money: true, colorToken: '--ov-c-profit' },
  { key: 'netMargin', labelKey: 'metric.netMargin', hintKey: 'overview.metric.margin.hint', format: 'percent', money: false, colorToken: '--ov-c-margin' },
]

export function kpiDef(key: KpiKey): KpiDef {
  return KPI_DEFS.find((def) => def.key === key) ?? KPI_DEFS[0]!
}

/** One entry of the in-page jump strip. */
export interface JumpItem {
  /** DOM id of the band section. */
  id: string
  labelKey: MessageKey
}

export interface BalanceDef<K extends string> {
  key: K
  labelKey: MessageKey
}

export const FBA_BALANCES: readonly BalanceDef<FbaBalanceKey>[] = FBA_BALANCE_KEYS.map((key) => ({
  key,
  labelKey: `overview.balance.${key}` as MessageKey,
}))

export const DOMESTIC_BALANCES: readonly BalanceDef<DomesticBalanceKey>[] = DOMESTIC_BALANCE_KEYS.map((key) => ({
  key,
  labelKey: `overview.balance.${key}` as MessageKey,
}))

/** The decimal string of a metric that holds a known value; null for missing, unknown or not provided. */
export function knownValue(metric: MetricValue | undefined): string | null {
  if (metric === undefined) return null
  if (metric.state === 'missing' || metric.state === 'unknown') return null
  return metric.value
}

/** Chart coordinate of a metric: null where the value is not known (a gap, never zero). */
export function chartNumber(metric: MetricValue | undefined): number | null {
  const value = knownValue(metric)
  if (value === null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** Display text of a metric: the formatted value, or the explicit "Unknown" wording. */
export function metricText(metric: MetricValue | undefined, format: MetricFormat): string {
  const value = knownValue(metric)
  return value === null ? t('overview.value.unknown') : formatDecimal(value, format)
}

// ---- buckets ----

const SYNTHETIC_LABELS: Readonly<Record<string, MessageKey>> = {
  unclassified: 'overview.bucket.unclassified',
  ambiguous: 'overview.bucket.ambiguous',
  unknown: 'overview.bucket.unknown',
}

/** True for the explicit buckets that are not a real category or marketplace. */
export function isSyntheticKind(kind: string): boolean {
  return Object.prototype.hasOwnProperty.call(SYNTHETIC_LABELS, kind)
}

/** Label of a bucket: the published label of a real bucket, translated text for a synthetic one. */
export function bucketLabel(kind: string, key: string, label: string | null): string {
  if (isSyntheticKind(kind)) return t(SYNTHETIC_LABELS[kind]!)
  return label !== null && label.trim() !== '' ? label : key
}

export interface CoverageNotice {
  /** One line per independent finding; dates and other completeness are never merged into one claim. */
  lines: string[]
}

/**
 * Honest wording of a partial period (contract: ResponseMeta.coverage + completeness). Two independent findings:
 *  1. date coverage - from coveredDays / expectedDays / missingDates; a date list is only shown when the server sent one;
 *  2. other completeness - a partial period whose dates are all covered is partial for another reason (the server could
 *     not verify marketplace coverage), so it is never called complete just because every date exists.
 * The server sends no machine reason code for (2); it is inferred from "partial + all dates covered" only.
 */
export function coverageNotice(coverage: Coverage | null, completeness: string): CoverageNotice {
  const lines: string[] = []
  const covered = coverage?.coveredDays ?? null
  const expected = coverage?.expectedDays ?? null
  const missing = coverage?.missingDates ?? []
  let datesFullyCovered = false
  if (covered !== null && expected !== null) {
    if (missing.length > 0) {
      lines.push(t('overview.coverage.datesMissing', { covered, expected, missing: missing.join(', ') }))
    } else if (covered >= expected) {
      datesFullyCovered = true
      lines.push(t('overview.coverage.datesCovered', { expected }))
    } else {
      lines.push(t('overview.coverage.datesShort', { covered, expected }))
    }
  } else if (missing.length > 0) {
    lines.push(t('overview.coverage.datesListed', { missing: missing.join(', ') }))
  }
  if (completeness === 'partial') {
    if (datesFullyCovered) lines.push(t('overview.coverage.otherUnverified'))
    else if (lines.length === 0) lines.push(t('overview.coverage.noDetail'))
  }
  return { lines }
}

const REASON_KEYS: Readonly<Record<string, MessageKey>> = {
  differingUnits: 'overview.reason.differingUnits',
  missingUnitValues: 'overview.reason.missingUnitValues',
  noPeriodOrMarketplaceMapping: 'overview.reason.noPeriodOrMarketplaceMapping',
}

/** Translated text of a stable server reason code; an unknown code is shown as its code. */
export function reasonText(code: string | null): string | null {
  if (code === null) return null
  if (!Object.prototype.hasOwnProperty.call(REASON_KEYS, code)) return t('overview.reason.other', { code })
  return t(REASON_KEYS[code]!)
}
