// Sales sheet presentation helpers. Presentation only: nothing here changes an identifier, a filter, a request or a value.
import type { RouteLocationRaw } from 'vue-router'
import type { MessageKey } from '../../i18n'
import type { MetricValue } from '../../types/common'
import type { SalesMetricKey, SalesRowIdentity } from '../../types/sales'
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
