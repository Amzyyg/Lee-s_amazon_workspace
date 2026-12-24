import { zhCNBaseCatalog } from '../../../i18n/zh-CN.base.catalog'
import {
  dispositionLabel as reviewsDispositionLabel,
  healthLabel as reviewsHealthLabel,
  returnReasonLabel as reviewsReturnReasonLabel,
} from '../../reviews/reviewsFormat'

export type VocItemSource = 'review' | 'return_comment' | (string & {})
export type VocItemStatus = 'new' | 'complete' | (string & {})
export type VocTagKind = 'part' | 'issue' | 'praise' | 'theme' | (string & {})
export type VocTagStatus = 'active' | 'merged' | (string & {})
export type VocIssueCategory =
  | 'function'
  | 'durability'
  | 'fit'
  | 'usability'
  | 'specification'
  | 'instructions'
  | 'completeness'
  | 'packaging_delivery'
  | (string & {})
export type VocSentiment = 'positive' | 'neutral' | 'negative' | (string & {})
export type VocStage = 'unboxing' | 'firstUse' | 'earlyUse' | 'inUse' | 'unknown' | (string & {})
export type VocMentionPolarity = 'negative' | 'positive' | (string & {})
export type VocSeverity = 'severe' | 'moderate' | 'minor' | (string & {})
export type VocCohortSuppressed = 'matchRate' | 'orderedUnits' | (string & {})
export type VocScopeMode = 'selected' | 'europe'

export interface VocItemRef {
  source: VocItemSource
  sourceKey: string
  textHash: string
}

export interface VocSourceText {
  itemRef: VocItemRef
  market: string
  date: string | null
  star: number | null
  reasonCode: string | null
  productTitle: string | null
  text: string
  status: VocItemStatus
}

export interface VocTag {
  id: string
  kind: VocTagKind
  name: string
  synonyms: string[]
  definition: string
  issueCategory: VocIssueCategory | null
  status: VocTagStatus
  mergedInto: string | null
}

export interface VocReasonMismatch {
  actualReason: string
}

export interface VocMention {
  polarity: VocMentionPolarity
  partId: string
  issueId: string | null
  praiseId: string | null
  themeId: string | null
  severity: VocSeverity | null
  quote: string
  needsReview: boolean
}

export interface VocAnalysis {
  translationZh: string
  sentiment: VocSentiment
  stage: VocStage
  scenes: string[]
  reasonMismatch: VocReasonMismatch | null
  mentions: VocMention[]
}

export interface VocTagProposal {
  kind: VocTagKind
  name: string
  definition: string
  issueCategory?: VocIssueCategory | null
  sameAsId?: string | null
}

export interface VocTagRef {
  id?: string | null
  proposal?: VocTagProposal | null
}

export interface VocMentionInput {
  polarity: VocMentionPolarity
  part: VocTagRef
  issue: VocTagRef | null
  praise: VocTagRef | null
  theme: VocTagRef | null
  severity: VocSeverity | null
  quote: string
  needsReview: boolean
}

export interface VocAnalysisInput {
  translationZh: string
  sentiment: VocSentiment
  stage: VocStage
  scenes: string[]
  reasonMismatch: VocReasonMismatch | null
  mentions: VocMentionInput[]
}

export interface VocScope {
  asin: string
  sku: string
  title: string | null
  market: string
  otherMarkets: string[]
  from: string
  to: string
  asOf: string
}

export interface VocCohort {
  matureDays: number
  orderedUnits: number | null
  returnedUnits: number | null
  returnRate: number | null
  suppressed: VocCohortSuppressed | null
}

export interface VocMarketCoverage {
  market: string
  reviewTexts: number
  returnComments: number
  reviewFrom: string | null
  reviewTo: string | null
  commentFrom: string | null
  commentTo: string | null
  starCounts: Record<string, number>
  returnedUnits: number | null
  orderedUnits: number | null
  matchedUnits: number | null
  matchRate: number | null
  cohort: VocCohort
}

export interface VocCoverage {
  markets: VocMarketCoverage[]
  europe: VocMarketCoverage | null
}

export interface VocAmazonHealth {
  health: string | null
  ncxRate: number | null
  ncxCount: number | null
  orderCount: number | null
  asOf: string | null
}

export interface VocItem extends VocSourceText {
  analysis: VocAnalysis | null
}

export interface VocThemeMarket {
  market: string
  reviewCount: number
  commentCount: number
}

export interface VocThemePair {
  partId: string
  issueId: string
  textCount: number
}

export interface VocThemeRank {
  themeId: string
  reviewCount: number
  commentCount: number
  maxSeverity: VocSeverity
  byMarket: VocThemeMarket[]
  pairs: VocThemePair[]
  itemRefs: VocItemRef[]
}

export interface VocPartReputation {
  partId: string
  praiseTexts: number
  issueTexts: number
}

export interface VocReturnReason {
  code: string | null
  units: number | null
}

export interface VocReturnMarket {
  market: string
  returnedUnits: number | null
  reasons: VocReturnReason[]
  dispositions: VocReturnReason[]
}

export interface VocMismatchItem {
  itemRef: VocItemRef
  code: string | null
  actualReason: string
}

export interface VocReturns {
  byMarket: VocReturnMarket[]
  mismatches: VocMismatchItem[]
}

export interface VocTimingStage {
  stage: VocStage
  severeTexts: number
}

export interface VocTimingMonth {
  month: string
  highStarReviews: number
  lowStarReviews: number
  returnComments: number
}

export interface VocTiming {
  stages: VocTimingStage[]
  months: VocTimingMonth[]
}

export interface VocPraise {
  partId: string
  praiseId: string
  textCount: number
  itemRefs: VocItemRef[]
}

export interface VocScene {
  scene: string
  textCount: number
  itemRefs: VocItemRef[]
}

export interface VocHiddenIssue {
  itemRef: VocItemRef
  star: number
  mentionIndexes: number[]
}

export interface VocBlock {
  textCount: number
  percentAllowed: boolean
  fixFirst: VocThemeRank[]
  partReputation: VocPartReputation[]
  returns: VocReturns
  timing: VocTiming
  praise: VocPraise[]
  scenes: VocScene[]
  hiddenInGoodReviews: VocHiddenIssue[]
}

export interface VocReport {
  scope: VocScope
  coverage: VocCoverage
  selected: VocBlock
  europe: VocBlock | null
  items: VocItem[]
  tags: VocTag[]
  amazonHealth: VocAmazonHealth | null
}

export interface VocThemeAdvice {
  owner: string
  action: string
  recheck: string
}

export type VocAdviceMap = Record<string, VocThemeAdvice>

export interface VocReportSession {
  scope: VocScope | null
  coverage: VocCoverage | null
  report: VocReport | null
  advice?: VocAdviceMap | null
}

export interface TextHighlightSegment {
  text: string
  tone: 'plain' | 'neg' | 'pos'
}

export const MARKET_LABELS: Readonly<Record<string, string>> = {
  DE: '德国',
  FR: '法国',
  IT: '意大利',
  ES: '西班牙',
  NL: '荷兰',
  BE: '比利时',
  SE: '瑞典',
  PL: '波兰',
  IE: '爱尔兰',
  UK: '英国',
  GB: '英国',
  US: '美国',
  CA: '加拿大',
  MX: '墨西哥',
  JP: '日本',
  AU: '澳大利亚',
}

export const STAGE_LABELS: Readonly<Record<string, string>> = {
  unboxing: '开箱',
  firstUse: '首次使用',
  earlyUse: '前两次使用',
  inUse: '使用中',
  unknown: '未写明',
}

export const SENTIMENT_LABELS: Readonly<Record<string, string>> = {
  positive: '好评',
  neutral: '中性',
  negative: '差评',
}

export const SEVERITY_LABELS: Readonly<Record<string, string>> = {
  severe: '严重',
  moderate: '中等',
  minor: '轻微',
}

export const ISSUE_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  function: '功能故障',
  durability: '耐用性',
  fit: '适配与尺寸',
  usability: '易用性',
  specification: '规格参数',
  instructions: '说明书与指引',
  completeness: '配件完整性',
  packaging_delivery: '包装与物流',
}

export const SOURCE_LABELS: Readonly<Record<string, string>> = {
  review: '评论',
  return_comment: '退货留言',
}

const CATALOG_REASON_KEYS: Readonly<Record<string, keyof typeof zhCNBaseCatalog>> = {
  damaged_by_carrier: 'reviews.reason.DAMAGED_BY_CARRIER',
  damaged_by_fc: 'reviews.reason.DAMAGED_BY_FC',
  defective: 'reviews.reason.DEFECTIVE',
  extra_item: 'reviews.reason.EXTRA_ITEM',
  found_better_price: 'reviews.reason.FOUND_BETTER_PRICE',
  missed_estimated_delivery: 'reviews.reason.MISSED_ESTIMATED_DELIVERY',
  missing_parts: 'reviews.reason.MISSING_PARTS',
  never_arrived: 'reviews.reason.NEVER_ARRIVED',
  no_reason_given: 'reviews.reason.NO_REASON_GIVEN',
  not_as_described: 'reviews.reason.NOT_AS_DESCRIBED',
  not_compatible: 'reviews.reason.NOT_COMPATIBLE',
  ordered_wrong_item: 'reviews.reason.ORDERED_WRONG_ITEM',
  quality_unacceptable: 'reviews.reason.QUALITY_UNACCEPTABLE',
  recall: 'reviews.reason.RECALL',
  switcheroo: 'reviews.reason.SWITCHEROO',
  unauthorized_purchase: 'reviews.reason.UNAUTHORIZED_PURCHASE',
  undeliverable_refused: 'reviews.reason.UNDELIVERABLE_REFUSED',
  undeliverable_unknown: 'reviews.reason.UNDELIVERABLE_UNKNOWN',
  unwanted_item: 'reviews.reason.UNWANTED_ITEM',
  'damaged item': 'reviews.reason.damaged item',
  'defective item': 'reviews.reason.defective item',
  'different product version': 'reviews.reason.different product version',
  'inaccurate website desc': 'reviews.reason.inaccurate website desc',
  'performance or quality not adequate': 'reviews.reason.performance or quality not adequate',
  'product condition not as expected': 'reviews.reason.product condition not as expected',
  'wrong item was sent': 'reviews.reason.wrong item was sent',
}

const CATALOG_DISPOSITION_KEYS: Readonly<Record<string, keyof typeof zhCNBaseCatalog>> = {
  customer_damaged: 'reviews.disposition.customerDamaged',
  defective: 'reviews.disposition.defective',
  sellable: 'reviews.disposition.sellable',
  carrier_damaged: 'reviews.disposition.carrierDamaged',
  damaged: 'reviews.disposition.damaged',
}

const CATALOG_HEALTH_KEYS: Readonly<Record<string, keyof typeof zhCNBaseCatalog>> = {
  excellent: 'reviews.health.excellent',
  good: 'reviews.health.good',
  fair: 'reviews.health.fair',
  poor: 'reviews.health.poor',
  verypoor: 'reviews.health.verypoor',
}

export function marketLabel(code: string | null | undefined): string {
  if (!code) return '未知'
  const trimmed = code.trim()
  if (!trimmed) return '未知'
  return MARKET_LABELS[trimmed.toUpperCase()] ?? trimmed
}

export function stageLabel(stage: string | null | undefined): string {
  if (!stage) return '未写明'
  return STAGE_LABELS[stage] ?? stage
}

export function isEarlyStage(stage: string | null | undefined): boolean {
  return stage === 'unboxing' || stage === 'firstUse' || stage === 'earlyUse'
}

export function sentimentLabel(sentiment: string | null | undefined): string {
  if (!sentiment) return '未知'
  return SENTIMENT_LABELS[sentiment] ?? sentiment
}

export function severityLabel(severity: string | null | undefined): string {
  if (!severity) return '—'
  return SEVERITY_LABELS[severity] ?? severity
}

export function severityRank(severity: string | null | undefined): number {
  if (severity === 'severe') return 3
  if (severity === 'moderate') return 2
  if (severity === 'minor') return 1
  return 0
}

export function issueCategoryLabel(category: string | null | undefined): string {
  if (!category) return ''
  return ISSUE_CATEGORY_LABELS[category] ?? category
}

export function sourceLabel(source: string | null | undefined): string {
  if (!source) return '未知'
  return SOURCE_LABELS[source] ?? source
}

export function reasonLabel(code: string | null | undefined): string {
  if (code === null || code === undefined || code.trim() === '') return '未写原因'
  const fromReviews = reviewsReturnReasonLabel(code)
  if (typeof fromReviews === 'string' && fromReviews.length > 0 && fromReviews !== code) {
    return fromReviews
  }
  const key = CATALOG_REASON_KEYS[code.trim().toLowerCase()]
  const fallback = key ? zhCNBaseCatalog[key] : undefined
  return fallback ?? code
}

export function dispositionLabelZh(code: string | null | undefined): string {
  if (code === null || code === undefined || code.trim() === '') return '未写明'
  const fromReviews = reviewsDispositionLabel(code)
  if (typeof fromReviews === 'string' && fromReviews.length > 0 && fromReviews !== code) {
    return fromReviews
  }
  const key = CATALOG_DISPOSITION_KEYS[code.trim().toLowerCase()]
  const fallback = key ? zhCNBaseCatalog[key] : undefined
  return fallback ?? code
}

export function amazonHealthLabel(code: string | null | undefined): string {
  if (code === null || code === undefined || code.trim() === '') return '未知'
  const fromReviews = reviewsHealthLabel(code)
  if (typeof fromReviews === 'string' && fromReviews.length > 0 && fromReviews !== code) {
    return fromReviews
  }
  const normalized = code.trim().toLowerCase().replace(/[\s_]+/g, '')
  const key = CATALOG_HEALTH_KEYS[normalized]
  const fallback = key ? zhCNBaseCatalog[key] : undefined
  return fallback ?? code
}

export function suppressionReasonText(
  suppressed: VocCohortSuppressed | null | undefined,
  matureDays: number,
): string {
  if (suppressed === 'matchRate') return '退货-订单匹配率低于 98% 或未知'
  if (suppressed === 'orderedUnits') return `满 ${matureDays} 天下单不足 100 件或未知`
  if (suppressed) return suppressed
  return '数据不足'
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '未知'
  return String(value)
}

export function formatRatioPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '未知'
  return `${(ratio * 100).toFixed(1)}%`
}

export function formatPercentPoints(points: number | null | undefined): string {
  if (points === null || points === undefined || !Number.isFinite(points)) return '未知'
  return `${Number(points.toFixed(1))}%`
}

export function formatDateRange(
  from: string | null | undefined,
  to: string | null | undefined,
): string {
  const f = from?.trim() || ''
  const t = to?.trim() || ''
  if (f && t) return `${f} ~ ${t}`
  if (f) return `${f} 起`
  if (t) return `截至 ${t}`
  return '未知'
}

export function itemRefKey(ref: VocItemRef): string {
  return `${ref.source}\u0000${ref.sourceKey}\u0000${ref.textHash}`
}

export function buildTagIndex(tags: readonly VocTag[] | null | undefined): Map<string, VocTag> {
  const map = new Map<string, VocTag>()
  if (!Array.isArray(tags)) return map
  for (const tag of tags) {
    map.set(tag.id, tag)
  }
  return map
}

export function resolveTag(tagsById: ReadonlyMap<string, VocTag>, id: string | null | undefined): VocTag | null {
  if (!id) return null
  let current = tagsById.get(id) ?? null
  let steps = tagsById.size
  while (current && current.mergedInto && steps > 0) {
    const next = tagsById.get(current.mergedInto)
    if (!next || next.id === current.id) break
    current = next
    steps -= 1
  }
  return current
}

export function resolveTagName(
  tagsById: ReadonlyMap<string, VocTag>,
  id: string | null | undefined,
  fallback = '未知标签',
): string {
  const tag = resolveTag(tagsById, id)
  return tag?.name?.trim() || fallback
}

export function getItemMaxSeverity(item: VocItem): VocSeverity | null {
  const mentions = item.analysis?.mentions
  if (!Array.isArray(mentions) || mentions.length === 0) return null
  let best: VocSeverity | null = null
  let bestRank = 0
  for (const m of mentions) {
    if (m.needsReview || m.polarity !== 'negative' || !m.severity) continue
    const rank = severityRank(m.severity)
    if (rank > bestRank) {
      bestRank = rank
      best = m.severity
    }
  }
  return best
}

export function buildHighlightSegments(
  text: string,
  mentions: readonly VocMention[] | null | undefined,
): TextHighlightSegment[] {
  if (!text) return []
  if (!Array.isArray(mentions) || mentions.length === 0) {
    return [{ text, tone: 'plain' }]
  }
  const spans: Array<{ start: number; end: number; tone: 'neg' | 'pos' }> = []
  const lower = text.toLowerCase()
  for (const m of mentions) {
    if (m.needsReview || !m.quote) continue
    const q = m.quote.trim()
    if (!q) continue
    let idx = text.indexOf(q)
    if (idx === -1) idx = lower.indexOf(q.toLowerCase())
    if (idx !== -1) {
      spans.push({ start: idx, end: idx + q.length, tone: m.polarity === 'positive' ? 'pos' : 'neg' })
    }
  }
  if (spans.length === 0) return [{ text, tone: 'plain' }]
  spans.sort((a, b) => a.start - b.start || b.end - a.end)
  const merged: Array<{ start: number; end: number; tone: 'neg' | 'pos' }> = []
  for (const span of spans) {
    if (merged.length === 0 || span.start >= merged[merged.length - 1]!.end) {
      merged.push(span)
    }
  }
  const out: TextHighlightSegment[] = []
  let pos = 0
  for (const span of merged) {
    if (span.start > pos) out.push({ text: text.slice(pos, span.start), tone: 'plain' })
    out.push({ text: text.slice(span.start, span.end), tone: span.tone })
    pos = span.end
  }
  if (pos < text.length) out.push({ text: text.slice(pos), tone: 'plain' })
  return out
}
