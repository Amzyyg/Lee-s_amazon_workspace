// Overview metric, balance and bucket vocabulary: label keys, formats, colour tokens and small value helpers.
// Pure definitions; nothing here reads a response or computes a business figure.
import type { MetricFormat } from '../../config/metrics'
import { t, type MessageKey } from '../../i18n'
import type { Coverage, MetricValue } from '../../types/common'
import type { DomesticBalanceKey, FbaBalanceKey } from '../../types/overview'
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

export type BalanceStageGroup = 'stock' | 'erp' | 'plan'

export interface BalanceDef<K extends string> {
  key: K
  labelKey: MessageKey
  hintKey?: MessageKey
  stageGroup?: BalanceStageGroup
}

const FBA_ORDER: ReadonlyArray<{ key: FbaBalanceKey; stageGroup: BalanceStageGroup }> = [
  { key: 'onHand', stageGroup: 'stock' },
  { key: 'goodAvailable', stageGroup: 'stock' },
  { key: 'available', stageGroup: 'stock' },
  { key: 'unsellable', stageGroup: 'stock' },
  { key: 'reserved', stageGroup: 'stock' },
  { key: 'customerOrders', stageGroup: 'stock' },
  { key: 'fcProcessing', stageGroup: 'stock' },
  { key: 'fcTransfer', stageGroup: 'stock' },
  { key: 'erpAwaitingOut', stageGroup: 'erp' },
  { key: 'erpAwaitingShipment', stageGroup: 'erp' },
  { key: 'erpInboundShipped', stageGroup: 'erp' },
  { key: 'erpInboundReceiving', stageGroup: 'erp' },
  { key: 'inbound', stageGroup: 'erp' },
]

const DOMESTIC_ORDER: ReadonlyArray<{ key: DomesticBalanceKey; stageGroup: BalanceStageGroup }> = [
  { key: 'inventoryQuantity', stageGroup: 'stock' },
  { key: 'availableQuantity', stageGroup: 'stock' },
  { key: 'reservedQuantity', stageGroup: 'stock' },
  { key: 'reservedFCTransfer', stageGroup: 'stock' },
  { key: 'defectiveQuantity', stageGroup: 'stock' },
  { key: 'erpInboundWorking', stageGroup: 'erp' },
  { key: 'erpInboundWaitShipped', stageGroup: 'erp' },
  { key: 'inboundQuantity', stageGroup: 'erp' },
  { key: 'plQuantity', stageGroup: 'plan' },
  { key: 'poQuantity', stageGroup: 'plan' },
  { key: 'purchaseQuantity', stageGroup: 'plan' },
]

export const FBA_BALANCES: readonly BalanceDef<FbaBalanceKey>[] = FBA_ORDER.map(({ key, stageGroup }) => ({
  key,
  labelKey: `overview.balance.${key}` as MessageKey,
  hintKey: `overview.balanceHint.${key}` as MessageKey,
  stageGroup,
}))

export const DOMESTIC_BALANCES: readonly BalanceDef<DomesticBalanceKey>[] = DOMESTIC_ORDER.map(({ key, stageGroup }) => ({
  key,
  labelKey: `overview.balance.${key}` as MessageKey,
  hintKey: `overview.balanceHint.${key}` as MessageKey,
  stageGroup,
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

// ---- unit selection & reconciliation display helpers (no cross-unit math, null != 0) ----

export const UNIT_KEY_ALL = 'all'
export const UNIT_KEY_MISSING = 'missing'

export function unitKeyOf(unit: string | null): string {
  return unit === null ? UNIT_KEY_MISSING : `u:${unit}`
}

export type ParsedUnitKey =
  | { kind: 'all' }
  | { kind: 'missing' }
  | { kind: 'unit'; unit: string }

export function parseUnitKey(key: string): ParsedUnitKey {
  if (key === UNIT_KEY_MISSING) return { kind: 'missing' }
  if (key.startsWith('u:')) return { kind: 'unit', unit: key.slice(2) }
  return { kind: 'all' }
}

export interface UnitSourceEntry {
  unit: string | null
  rows?: number | null
  stockKeys?: number
}

export interface OverviewUnitOption {
  key: string
  unit: string | null
  domesticCount: number | null
  fbaCount: number | null
}

/** Collects exact distinct unit buckets across domestic and FBA without merging case or aliases. */
export function collectUnitOptions(
  domestic: readonly UnitSourceEntry[],
  fba: readonly UnitSourceEntry[],
): OverviewUnitOption[] {
  const map = new Map<string, OverviewUnitOption>()
  for (const entry of domestic) {
    const key = unitKeyOf(entry.unit)
    const count = entry.rows ?? entry.stockKeys ?? null
    const existing = map.get(key)
    if (existing) existing.domesticCount = existing.domesticCount ?? count
    else map.set(key, { key, unit: entry.unit, domesticCount: count, fbaCount: null })
  }
  for (const entry of fba) {
    const key = unitKeyOf(entry.unit)
    const count = entry.rows ?? entry.stockKeys ?? null
    const existing = map.get(key)
    if (existing) existing.fbaCount = existing.fbaCount ?? count
    else map.set(key, { key, unit: entry.unit, domesticCount: null, fbaCount: count })
  }
  const real: OverviewUnitOption[] = []
  let missingOpt: OverviewUnitOption | null = null
  for (const opt of map.values()) {
    if (opt.unit === null) missingOpt = opt
    else real.push(opt)
  }
  real.sort((a, b) => {
    const aBoth = a.domesticCount !== null && a.fbaCount !== null ? 0 : 1
    const bBoth = b.domesticCount !== null && b.fbaCount !== null ? 0 : 1
    if (aBoth !== bBoth) return aBoth - bBoth
    const aWeight = (a.domesticCount ?? 0) + (a.fbaCount ?? 0)
    const bWeight = (b.domesticCount ?? 0) + (b.fbaCount ?? 0)
    if (aWeight !== bWeight) return bWeight - aWeight
    return (a.unit ?? '') < (b.unit ?? '') ? -1 : (a.unit ?? '') > (b.unit ?? '') ? 1 : 0
  })
  return missingOpt ? [...real, missingOpt] : real
}

const reconQtyFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 })
const shanghaiTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/** Formats a decimal string quantity without ever turning null/empty into 0. */
export function formatReconQty(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (/^-?\d{1,15}(\.\d{1,6})?$/.test(trimmed)) {
    const n = Number(trimmed)
    if (Number.isFinite(n)) return reconQtyFormatter.format(n)
  }
  return trimmed
}

export function isZeroQty(value: string | null | undefined): boolean {
  if (value === null || value === undefined) return false
  return /^-?0+(\.0+)?$/.test(value.trim())
}

export function isPositiveQty(value: string | null | undefined): boolean {
  if (value === null || value === undefined || value.trim().length === 0) return false
  const n = Number(value)
  return Number.isFinite(n) && n > 0
}

export function formatShanghaiTime(value: string | null | undefined): string {
  if (value === null || value === undefined || value.trim().length === 0) return '未知'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return shanghaiTimeFormatter.format(d).replace(/\//g, '-')
}

export const RECON_GAP_LABELS: Readonly<Record<string, string>> = {
  missingWarehouse: '缺仓库映射',
  missingStatus: '状态缺失',
  unstableLineId: '行号未固定',
  missingPlanQuantity: '缺计划数量',
  unconvertedQuantityUnknown: '未转单量未知',
  missingOrderedQuantity: '缺订购数量',
  missingDeliveredQuantity: '缺交货数量',
  missingReceivedQuantity: '缺入库数量',
  missingReceiptDate: '缺入库日期',
  unresolved129Link: '仅计划关联线索',
  unknownStatus: '状态未识别',
  missingQuantityShipped: '缺申报数量',
  missingQuantityReceived: '缺实收数量',
  ambiguousDelivery: '关联发货单冲突',
  missingDelivery: '未关联发货单',
  conflictingDates: '发货单日期冲突',
  missingConfirmShipmentDate: '缺出运日',
  missingExpectArrivalDate: '缺预计到仓日',
  missingActualArrivalDate: '缺实际到仓日',
  missingReceivingAt: '缺开始收货日',
  unknownStage: '阶段待核',
  missingHeader: '缺订单表头',
}

export function reconGapLabel(code: string): string {
  return RECON_GAP_LABELS[code] ?? code
}
