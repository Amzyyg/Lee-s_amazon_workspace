import { getJson } from './http'
import { arr, bool, int, oneOf, rec, str, strOrNull } from './validate'

export const PROMOTION_KINDS = ['deal', 'coupon', 'prime', 'promotion'] as const
export type PromotionKind = typeof PROMOTION_KINDS[number]
export const PROMOTION_STATUSES = ['active', 'waiting', 'attention', 'draft', 'unknown'] as const
export type PromotionStatus = typeof PROMOTION_STATUSES[number]
export const DEFAULT_PROMOTION_STATUSES: PromotionStatus[] = ['active', 'waiting', 'attention']
export interface PromotionQuery {
  month: string
  kind: 'all' | PromotionKind
  statuses: string
  sourceAccount: string
  marketId: string
  asin: string
  page: number
  pageSize: number
}
export interface PromotionEvent {
  key: string
  activityKey: string
  kind: PromotionKind
  sourceId: string
  activityId: string | null
  name: string | null
  sourceAccount: string
  marketId: string | null
  shopName: string | null
  country: string | null
  asin: string | null
  msku: string | null
  productTitle: string | null
  status: string | null
  statusGroup: PromotionStatus | 'closed'
  imageUrl: string | null
  startsAt: string | null
  endsAt: string | null
  startDay: string | null
  endDay: string | null
  dateIssue: 'schemaUnconfirmed' | 'missingDate' | 'invalidRange' | null
  discount: string | null
  discountType: string | null
  discountCurrency: string | null
  dealType: string | null
  sourceUpdatedAt: string | null
  observedAt: string | null
  mappingConfirmed: boolean
}
export interface PromotionGroup {
  key: string
  sourceAccount: string
  marketId: string | null
  shopName: string | null
  country: string | null
  asin: string | null
  imageUrl: string | null
  events: PromotionEvent[]
}
export interface PromotionSource {
  kind: PromotionKind
  publishedAt: string | null
  mappingConfirmed: boolean
  activityCount: number
}
export interface PromotionShop { sourceAccount: string; marketId: string; name: string; country: string | null }
export interface PromotionCalendar {
  queryEcho: PromotionQuery
  startDay: string
  endDay: string
  businessDate: string
  rows: PromotionGroup[]
  totalGroups: number
  activityCount: number
  undatedActivityCount: number
  sources: PromotionSource[]
  shops: PromotionShop[]
}
export function parsePromotionEvent(raw: unknown, path = 'event'): PromotionEvent {
  const r = rec(raw, path)
  const s = (k: string) => strOrNull(r[k], `${path}.${k}`)
  return {
    key: str(r.key, `${path}.key`), activityKey: str(r.activityKey, `${path}.activityKey`),
    kind: oneOf(r.kind, `${path}.kind`, PROMOTION_KINDS), sourceId: str(r.sourceId, `${path}.sourceId`),
    sourceAccount: str(r.sourceAccount, `${path}.sourceAccount`), activityId: s('activityId'), name: s('name'),
    marketId: s('marketId'), shopName: s('shopName'), country: s('country'), asin: s('asin'), msku: s('msku'),
    productTitle: s('productTitle'), status: s('status'), startsAt: s('startsAt'), endsAt: s('endsAt'),
    statusGroup: oneOf(r.statusGroup, `${path}.statusGroup`, [...PROMOTION_STATUSES, 'closed']), imageUrl: s('imageUrl'),
    startDay: s('startDay'), endDay: s('endDay'), dateIssue: r.dateIssue == null ? null :
      oneOf(r.dateIssue, `${path}.dateIssue`, ['schemaUnconfirmed', 'missingDate', 'invalidRange'] as const),
    discount: s('discount'), discountType: s('discountType'), discountCurrency: s('discountCurrency'),
    dealType: s('dealType'), sourceUpdatedAt: s('sourceUpdatedAt'), observedAt: s('observedAt'),
    mappingConfirmed: bool(r.mappingConfirmed, `${path}.mappingConfirmed`),
  }
}
export function parsePromotionCalendar(raw: unknown): PromotionCalendar {
  const r = rec(raw, 'calendar'); const q = rec(r.queryEcho, 'queryEcho')
  return {
    queryEcho: { month: str(q.month, 'month'), kind: oneOf(q.kind, 'kind', ['all', ...PROMOTION_KINDS]),
      sourceAccount: str(q.sourceAccount, 'sourceAccount'), marketId: str(q.marketId, 'marketId'),
      statuses: str(q.statuses, 'statuses'),
      asin: str(q.asin, 'asin'), page: int(q.page, 'page'), pageSize: int(q.pageSize, 'pageSize') },
    startDay: str(r.startDay, 'startDay'), endDay: str(r.endDay, 'endDay'),
    businessDate: str(r.businessDate, 'businessDate'),
    totalGroups: int(r.totalGroups, 'totalGroups'), activityCount: int(r.activityCount, 'activityCount'),
    undatedActivityCount: int(r.undatedActivityCount, 'undatedActivityCount'),
    rows: arr(r.rows, 'rows', (raw, path) => {
      const row = rec(raw, path)
      return { key: str(row.key, `${path}.key`), sourceAccount: str(row.sourceAccount, `${path}.sourceAccount`),
        marketId: strOrNull(row.marketId, `${path}.marketId`), shopName: strOrNull(row.shopName, `${path}.shopName`),
        country: strOrNull(row.country, `${path}.country`), asin: strOrNull(row.asin, `${path}.asin`),
        imageUrl: strOrNull(row.imageUrl, `${path}.imageUrl`),
        events: arr(row.events, `${path}.events`, parsePromotionEvent) }
    }),
    sources: arr(r.sources, 'sources', (raw, path) => {
      const s = rec(raw, path)
      return { kind: oneOf(s.kind, `${path}.kind`, PROMOTION_KINDS),
        publishedAt: strOrNull(s.publishedAt, `${path}.publishedAt`),
        mappingConfirmed: bool(s.mappingConfirmed, `${path}.mappingConfirmed`), activityCount: int(s.activityCount, `${path}.activityCount`) }
    }),
    shops: arr(r.shops, 'shops', (raw, path) => {
      const s = rec(raw, path)
      return { sourceAccount: str(s.sourceAccount, `${path}.sourceAccount`), marketId: str(s.marketId, `${path}.marketId`),
        name: str(s.name, `${path}.name`), country: strOrNull(s.country, `${path}.country`) }
    }),
  }
}
export const fetchPromotionCalendar = (query: PromotionQuery, signal: AbortSignal) =>
  getJson('/operations/promotion-calendar', { query: { ...query }, signal }, parsePromotionCalendar)
