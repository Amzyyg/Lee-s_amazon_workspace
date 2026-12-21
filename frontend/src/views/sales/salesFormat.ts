// Sales sheet presentation helpers. Presentation only: nothing here changes an identifier, a filter, a request or a value.
import type { LocationQuery, RouteLocationRaw } from 'vue-router'
import type { MessageKey } from '../../i18n'
import type { MetricValue, OptionSet } from '../../types/common'
import type { SalesCategoryOption, SalesMetricKey, SalesOptions, SalesQuery, SalesRow, SalesRowIdentity } from '../../types/sales'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { compareDecimal } from '../anomalies/anomalyFormat'

// ---------- compact shop : site label ----------

// "AZ01EU" / "01UK" style shop codes: optional "AZ" prefix, the shop number, an optional two-letter region suffix.
const SHOP_CODE = /^(?:AZ)?(\d+)(?:[A-Z]{2})?$/i

/**
 * Compact single-line form of an already joined "shop:site" label: "AZ01EU:DE" -> "01:DE", "01UK:UK" -> "01:UK".
 * Only a shop part that really looks like such a code is shortened; any other label (an unknown shop name, a label without
 * a site part, a name with a different pattern) is returned unchanged so it stays recognizable. The full label belongs in the
 * title attribute, and identifiers/filters never use this text.
 */
export function compactShopSite(label: string | null): string | null {
  if (label === null) return null
  const text = label.trim()
  if (text === '') return null
  const at = text.search(/[:\uFF1A]/)
  if (at <= 0) return text
  const shop = text.slice(0, at).trim()
  const site = text.slice(at + 1).trim()
  const match = SHOP_CODE.exec(shop)
  if (match === null || site === '') return text
  return `${match[1]}:${site}`
}

// ---------- anomaly highlight (per cell, raw ratios, strict inequalities) ----------

export type CellFlagSeverity = 'severe' | 'warn'

export interface CellFlag {
  severity: CellFlagSeverity
  /** Plain-language reason (title and screen-reader text). */
  messageKey: MessageKey
}

/** The exact decimal string of a metric that holds a known value; null for missing, unknown or not provided. */
function knownDecimal(metric: MetricValue | undefined): string | null {
  if (metric === undefined) return null
  if (metric.state !== 'present' && metric.state !== 'zero') return null
  return metric.value
}

const below = (value: string, limit: string): boolean => compareDecimal(value, limit) < 0
const above = (value: string, limit: string): boolean => compareDecimal(value, limit) > 0

/**
 * Highlight rule of ONE cell, evaluated on the raw ratio the server sent (never on the rounded, formatted percentage):
 *   net margin < 0, net profit < 0, ACOAS > 0.15, refund rate > 0.08 (strict),
 *   advertising CVR < 0.03 severe, 0.03 < CVR < 0.05 warning (exactly 0.03 and 0.05 are neither).
 * An unknown / missing / absent value is never highlighted. These are display aids only and do not mirror or change the
 * Anomalies module thresholds.
 */
export function cellFlag(key: SalesMetricKey, metric: MetricValue | undefined): CellFlag | null {
  const value = knownDecimal(metric)
  if (value === null) return null
  switch (key) {
    case 'netMargin':
      return below(value, '0') ? { severity: 'severe', messageKey: 'sales.flag.netMargin' } : null
    case 'netProfit':
      return below(value, '0') ? { severity: 'severe', messageKey: 'sales.flag.netProfit' } : null
    case 'cvr':
      if (below(value, '0.03')) return { severity: 'severe', messageKey: 'sales.flag.cvrSevere' }
      if (above(value, '0.03') && below(value, '0.05')) return { severity: 'warn', messageKey: 'sales.flag.cvrWarn' }
      return null
    case 'acoas':
      return above(value, '0.15') ? { severity: 'severe', messageKey: 'sales.flag.acoas' } : null
    case 'refundRate':
      return above(value, '0.08') ? { severity: 'severe', messageKey: 'sales.flag.refundRate' } : null
    default:
      return null
  }
}

// ---------- ASIN -> business diagnostics ----------

/**
 * Deep link to the existing ASIN diagnostic workbench (/overview/diagnostics?acct=&mkt=&asin=, default original currency).
 * Built only from the row's REAL source account + marketplace id + ASIN; null when any of them is absent, so an ambiguous
 * row is never routed to a guessed shop (and a formatted shop/site label is never used as identity).
 */
export function diagnosticsLink(identity: Pick<SalesRowIdentity, 'sourceAccount' | 'marketId' | 'asin'>): RouteLocationRaw | null {
  const acct = identity.sourceAccount ?? ''
  const mkt = identity.marketId ?? ''
  const asin = identity.asin ?? ''
  if (acct.trim() === '' || mkt.trim() === '' || asin.trim() === '') return null
  return { name: 'business-diagnostics', query: { acct, mkt, asin } }
}

export function rowIdentityKey(row: SalesRow): string {
  const id = row.identity
  return [id.sourceId, id.sourceAccount ?? '-', id.shopId, id.siteId, id.asin ?? '-', id.sku ?? '-'].join('|')
}

// ---------- net margin tier (exact decimal comparison, non-color sign cue) ----------

export type SalesMarginTier = 'hi' | 'mid' | 'low' | 'neg' | 'null'
export type SalesMarginFilter = 'all' | SalesMarginTier

export interface SalesMarginMeta {
  tier: SalesMarginTier
  sign: '' | '▲' | '▾' | '⚠'
}

export const MARGIN_TIER_OPTIONS: ReadonlyArray<{ value: SalesMarginFilter; label: string }> = [
  { value: 'all', label: '全部净毛利率' },
  { value: 'hi', label: '高利润率 (▲ ≥17%)' },
  { value: 'mid', label: '常规利润率 (12%~<17%)' },
  { value: 'low', label: '低利润率 (▾ 0%~<12%)' },
  { value: 'neg', label: '亏损 (⚠ <0%)' },
  { value: 'null', label: '缺失 / 未知 (—)' },
]

export function marginTierOf(metric: MetricValue | undefined): SalesMarginMeta {
  const value = knownDecimal(metric)
  if (value === null) return { tier: 'null', sign: '' }
  if (below(value, '0')) return { tier: 'neg', sign: '⚠' }
  if (below(value, '0.12')) return { tier: 'low', sign: '▾' }
  if (compareDecimal(value, '0.17') >= 0) return { tier: 'hi', sign: '▲' }
  return { tier: 'mid', sign: '' }
}

// ---------- quick site choices & Overview route handoff ----------

export function extractShopNumber(label: string): string | null {
  const match = SHOP_CODE.exec(label.trim())
  return match === null ? null : match[1]!
}

export function extractSiteCode(label: string): string {
  const text = label.trim()
  const at = text.search(/[:\uFF1A]/)
  if (at > 0 && at < text.length - 1) return text.slice(at + 1).trim()
  const paren = /\(([A-Z]{2,3})\)/.exec(text)
  return paren ? paren[1]! : text
}

export interface QuickSiteChoice {
  code: string
  label: string
  ids: string[]
}

export function buildQuickSiteChoices(sites: OptionSet | null | undefined, shopIds: readonly string[]): QuickSiteChoice[] {
  if (!sites || sites.state !== 'available') return []
  const allowed = shopIds.length > 0 ? new Set(shopIds) : null
  const byCode = new Map<string, QuickSiteChoice>()
  for (const opt of sites.options) {
    if (allowed !== null && !allowed.has(opt.id)) continue
    const code = extractSiteCode(opt.label)
    if (code === '') continue
    const existing = byCode.get(code)
    if (existing) {
      if (!existing.ids.includes(opt.id)) existing.ids.push(opt.id)
    } else {
      byCode.set(code, { code, label: code, ids: [opt.id] })
    }
  }
  return [...byCode.values()]
}

function collectCategorySubtree(options: readonly SalesCategoryOption[], seedIds: ReadonlySet<string>): string[] {
  const included = new Set(seedIds)
  let changed = true
  while (changed) {
    changed = false
    for (const opt of options) {
      if (opt.parentId !== null && included.has(opt.parentId) && !included.has(opt.id)) {
        included.add(opt.id)
        changed = true
      }
    }
  }
  return options.filter((opt) => included.has(opt.id)).map((opt) => opt.id)
}

function firstParam(q: LocationQuery, ...keys: string[]): string {
  for (const key of keys) {
    const raw = q[key]
    const v = Array.isArray(raw) ? raw[0] : raw
    if (typeof v === 'string' && v.trim() !== '') return v.trim()
  }
  return ''
}

export function resolveOverviewHandoff(q: LocationQuery, applied: SalesQuery, options: SalesOptions): Partial<SalesQuery> | null {
  const rawShop = firstParam(q, 'shop')
  const rawSite = firstParam(q, 'site', 'siteCode')
  const rawCat = firstParam(q, 'category', 'cat')
  const patch: Partial<SalesQuery> = {}
  let shopToken = rawShop
  let siteToken = rawSite
  if (siteToken.includes(':')) {
    const [left, right] = siteToken.split(':', 2)
    if (!shopToken && left) shopToken = left.trim()
    siteToken = (right ?? '').trim()
  }
  if (shopToken && shopToken !== 'all' && applied.shopIds.length === 0 && options.shops.state === 'available') {
    const matched = options.shops.options
      .filter((o) => o.id === shopToken || o.label === shopToken || extractShopNumber(o.label) === shopToken)
      .map((o) => o.id)
    if (matched.length > 0) patch.shopIds = matched
  }
  const activeShops = patch.shopIds ?? applied.shopIds
  if (siteToken && siteToken !== 'all' && applied.siteIds.length === 0 && options.sites.state === 'available') {
    const shopSet = activeShops.length > 0 ? new Set(activeShops) : null
    const upper = siteToken.toUpperCase()
    const matched = options.sites.options
      .filter((o) => (shopSet === null || shopSet.has(o.id)) && (o.id === siteToken || extractSiteCode(o.label).toUpperCase() === upper))
      .map((o) => o.id)
    if (matched.length > 0) patch.siteIds = matched
  }
  if (rawCat && rawCat !== 'all' && applied.categoryIds.length === 0 && options.categories.state === 'available') {
    const clean = rawCat.replace(/^(?:tools|hose):category:/, '').trim()
    const list = options.categories.options
    const seeds = new Set<string>()
    for (const opt of list) {
      if (clean === 'tools' && opt.parentId === null && opt.label.includes('工具')) seeds.add(opt.id)
      else if (clean === 'hose' && opt.parentId === null && opt.label.includes('水管')) seeds.add(opt.id)
      else if (opt.id === clean || opt.label === clean || categoryDisplayName(opt.label) === clean) seeds.add(opt.id)
    }
    const expanded = seeds.size > 0 ? collectCategorySubtree(list, seeds) : []
    if (expanded.length > 0) patch.categoryIds = expanded
  }
  return Object.keys(patch).length > 0 ? { ...patch, page: 1 } : null
}

// ---------- gap-preserving SVG sparkline for ASIN daily sales & net profit ----------

export interface TrendSparkPointInput {
  date: string
  state: 'present' | 'missing'
  sales: string | null
  actualSales: string | null
  netProfit: string | null
}

export interface TrendSparkGeometry {
  windowStart: string
  windowEnd: string
  startLabel: string
  endLabel: string
  presentDays: number
  totalDays: number
  minSales: string | null
  maxSales: string | null
  zeroY: string | null
  baselineY: string
  salesSegments: string[]
  salesDots: Array<{ x: string; y: string }>
  profitSegments: string[]
  profitDots: Array<{ x: string; y: string }>
}

export function buildTrendSparkline(
  points: readonly TrendSparkPointInput[],
  startDate: string,
  endDate: string,
): TrendSparkGeometry | null {
  if (points.length === 0) return null
  const inRange = startDate && endDate ? points.filter((p) => p.date >= startDate && p.date <= endDate) : []
  const slice = inRange.length >= 2 ? inRange : points
  if (slice.length === 0) return null

  const nums: number[] = []
  let minSalesDec: string | null = null
  let maxSalesDec: string | null = null
  let presentDays = 0

  const salesVals: Array<number | null> = []
  const profitVals: Array<number | null> = []

  for (const p of slice) {
    if (p.state === 'missing') {
      salesVals.push(null)
      profitVals.push(null)
      continue
    }
    const sRaw = p.actualSales ?? p.sales
    const pRaw = p.netProfit
    const sNum = sRaw !== null ? Number(sRaw) : Number.NaN
    const pNum = pRaw !== null ? Number(pRaw) : Number.NaN
    const sOk = Number.isFinite(sNum)
    const pOk = Number.isFinite(pNum)
    if (sOk || pOk) presentDays++
    if (sOk && sRaw !== null) {
      salesVals.push(sNum)
      nums.push(sNum)
      if (minSalesDec === null || compareDecimal(sRaw, minSalesDec) < 0) minSalesDec = sRaw
      if (maxSalesDec === null || compareDecimal(sRaw, maxSalesDec) > 0) maxSalesDec = sRaw
    } else {
      salesVals.push(null)
    }
    if (pOk) {
      profitVals.push(pNum)
      nums.push(pNum)
    } else {
      profitVals.push(null)
    }
  }
  if (nums.length === 0) return null

  const sw = 320
  const padL = 6
  const padR = 6
  const padT = 8
  const plotW = sw - padL - padR
  const plotH = 50
  const minV = Math.min(0, ...nums)
  const maxV = Math.max(...nums, minV + 1)
  const span = maxV - minV || 1
  const xAt = (i: number): number => (slice.length === 1 ? padL + plotW / 2 : padL + (i / (slice.length - 1)) * plotW)
  const yAt = (v: number): number => padT + plotH - ((v - minV) / span) * plotH

  const trace = (vals: ReadonlyArray<number | null>) => {
    const segments: string[] = []
    const dots: Array<{ x: string; y: string }> = []
    let cur: Array<{ x: string; y: string }> = []
    const flush = () => {
      if (cur.length >= 2) segments.push(cur.map((pt) => `${pt.x},${pt.y}`).join(' '))
      else if (cur.length === 1) dots.push(cur[0]!)
      cur = []
    }
    vals.forEach((v, idx) => {
      if (v === null) flush()
      else cur.push({ x: xAt(idx).toFixed(1), y: yAt(v).toFixed(1) })
    })
    flush()
    return { segments, dots }
  }

  const sTrace = trace(salesVals)
  const pTrace = trace(profitVals)
  const firstDate = slice[0]!.date
  const lastDate = slice[slice.length - 1]!.date

  return {
    windowStart: firstDate,
    windowEnd: lastDate,
    startLabel: firstDate.slice(5),
    endLabel: lastDate.slice(5),
    presentDays,
    totalDays: slice.length,
    minSales: minSalesDec,
    maxSales: maxSalesDec,
    zeroY: minV < 0 ? yAt(0).toFixed(1) : null,
    baselineY: (padT + plotH).toFixed(1),
    salesSegments: sTrace.segments,
    salesDots: sTrace.dots,
    profitSegments: pTrace.segments,
    profitDots: pTrace.dots,
  }
}
