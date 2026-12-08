// Pure derivation for the competitor monitoring tab. No request, no router, no DOM.
// Null semantics: null = unknown/none and is never shown as zero; a non-available card shows no daily metric at all.
import { t, type MessageKey } from '../../../i18n'
import { ASIN_PATTERN, type CompetitorProduct, type SubcategoryRank, type WatchItem } from '../../../api/competitorMonitoring'
import { formatCount, formatPrice, priceTitle } from '../top100/top100Format'

export const MAX_VISIBLE_RANKS = 3

/** Splits free text on whitespace, commas and semicolons; upper-cases, de-duplicates and separates invalid tokens. */
export function parseAsinInput(text: string): { asins: string[]; invalid: string[] } {
  const asins: string[] = []
  const invalid: string[] = []
  for (const token of text.split(/[\s,;，；、]+/).map(entry => entry.trim().toUpperCase()).filter(Boolean)) {
    if (!ASIN_PATTERN.test(token)) { if (!invalid.includes(token)) invalid.push(token) }
    else if (!asins.includes(token)) asins.push(token)
  }
  return { asins, invalid }
}

/** New ASINs are appended DISABLED (a new entry never starts a paid collection implicitly); known ASINs are reported, not duplicated. */
export function addWatchItems(items: readonly WatchItem[], asins: readonly string[]): { items: WatchItem[]; added: string[]; existing: string[] } {
  const known = new Set(items.map(item => item.asin))
  const added = asins.filter(asin => !known.has(asin))
  return {
    items: [...items, ...added.map(asin => ({ asin, enabled: false }))],
    added,
    existing: asins.filter(asin => known.has(asin)),
  }
}

export const setWatchEnabled = (items: readonly WatchItem[], asin: string, enabled: boolean): WatchItem[] =>
  items.map(item => item.asin === asin ? { asin, enabled } : item)

export const removeWatchItem = (items: readonly WatchItem[], asin: string): WatchItem[] => items.filter(item => item.asin !== asin)

export function sameWatchItems(a: readonly WatchItem[], b: readonly WatchItem[]): boolean {
  return a.length === b.length && a.every((item, index) => item.asin === b[index]?.asin && item.enabled === b[index]?.enabled)
}

export interface PriceView {
  label: string
  text: string
  /** Names the ISO currency and, for a Sorftime price, that the coupon is already included. */
  title: string
}

/** The label states the basis: listing price vs Sorftime after-coupon price. The coupon is never subtracted here. */
export function priceView(product: CompetitorProduct): PriceView {
  const labelKey: MessageKey = product.priceBasis === 'listed' ? 'cm.price.listed'
    : product.priceBasis === 'afterCoupon' ? 'cm.price.afterCoupon' : 'cm.price.unstated'
  const note = product.priceBasis === 'afterCoupon' ? t('cm.priceNote.afterCoupon')
    : product.priceBasis === 'listed' ? t('cm.priceNote.listed') : ''
  const title = [priceTitle(product.price, product.currency), note].filter(Boolean).join(' · ')
  return { label: t(labelKey), text: formatPrice(product.price, product.currency), title }
}

export type CouponView =
  | { kind: 'text'; text: string }
  | { kind: 'emptyText'; text: string }
  | { kind: 'none'; text: string }

/** coupon: null = not reported (unknown); '' = explicitly no coupon; otherwise the server-normalized text, shown as received (no arithmetic). */
export function couponView(product: CompetitorProduct): CouponView {
  if (product.coupon === null) return { kind: 'none', text: t('cm.coupon.none') }
  if (product.coupon === '') return { kind: 'emptyText', text: t('cm.coupon.emptyText') }
  return { kind: 'text', text: product.coupon }
}

export function rankText(rank: SubcategoryRank): string {
  if (rank.rank === null) return t('cm.rankUnknown', { name: rank.name })
  return t('cm.rankItem', { name: rank.name, rank: formatCount(rank.rank) })
}

export function rankViews(product: CompetitorProduct, limit = MAX_VISIBLE_RANKS): { shown: string[]; more: number; all: string } {
  const all = product.subcategoryRanks.map(rankText)
  return { shown: all.slice(0, limit), more: Math.max(0, all.length - limit), all: all.join(' · ') }
}

/** Short state line of a card that has no daily metrics; null for an available card. */
export function stateText(product: CompetitorProduct): string | null {
  if (product.status === 'available') return null
  return t(product.status === 'disabled' ? 'cm.status.disabled' : 'cm.status.noData')
}
