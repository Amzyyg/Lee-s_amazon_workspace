// Advertising contracts (CONTENT_SCHEMA.md section 2). Opus-owned shape.
import type { Conversion, ConversionCapability, DisplayCurrency } from './currency'
import type {
  ComparisonMap,
  Coverage,
  CurrencyTotals,
  DatePreset,
  Id,
  IsoDate,
  IsoTimestamp,
  ItemEnvelope,
  ListEnvelope,
  MetricMap,
  MetricValue,
  OptionSet,
  SortSpec,
} from './common'
import type {
  IdentityMode,
  PeriodUsageState,
  TermGroupsParityEnvelope,
  TermParityEnvelope,
  WindowMetricMap,
} from './adsParity'

export type AdType = 'SP' | 'SB' | 'SD'
export type AdTypeFilter = AdType | 'all'
export type CampaignStateFilter = 'enabled' | 'paused' | 'archived' | 'all'
export type TargetingModeFilter = 'manual' | 'automatic' | 'all'
export type TargetingMode = 'manual' | 'automatic' | 'unknown'
export type TargetingCategory = 'automatic' | 'broad' | 'phrase' | 'exact' | 'mixed' | 'unclassified'
export type Origin = 'manual' | 'automatic'
export type SourceFamily = 'keyword' | 'productTarget'
export type MatchType = 'broad' | 'phrase' | 'exact' | 'unknown'

/** Fixed presentation order (DESIGN_APPROVAL 4.1). */
export const TARGETING_CATEGORIES: readonly TargetingCategory[] = [
  'automatic',
  'broad',
  'phrase',
  'exact',
  'mixed',
  'unclassified',
]

export type CampaignMetricKey =
  | 'dailyBudget'
  | 'cost'
  | 'impressions'
  | 'clicks'
  | 'adOrders'
  | 'adSales'
  | 'ctr'
  | 'cvr'
  | 'acos'
  | 'cpc'
  | 'cpa'
  | 'roiOrRoas'
  | 'costShare'
  | 'clicksShare'
  | 'ordersShare'

export type CampaignSortField = CampaignMetricKey | 'name' | 'state' | 'servingStatus'

/** Scope shared by overview, category summaries and lists (one applied query). */
export interface AdsScope {
  /** Requested money presentation. The response `conversion` block states what the server really applied. */
  displayCurrency: DisplayCurrency
  adType: AdTypeFilter
  campaignState: CampaignStateFilter
  targetingMode: TargetingModeFilter
  preset: DatePreset
  startDate: IsoDate
  endDate: IsoDate
  shopIds: Id[]
  siteIds: Id[]
  campaignText: string
  campaignIds: Id[]
  portfolioIds: Id[]
  ownerIds: Id[]
  /** Legacy filters: contains match on the ASIN / SKU of the campaign's advertised products. */
  asinText: string
  skuText: string
  comparisonEnabled: boolean
}

export interface AdsCampaignListRequest extends AdsScope {
  sort: SortSpec<CampaignSortField> | null
  page: number
  pageSize: number
}

export interface AdsCategoryCampaignsRequest extends AdsCampaignListRequest {
  category: TargetingCategory
}

export interface AdTypeAvailability {
  adType: AdType
  available: boolean
  unavailableReason: string | null
}

export interface AdsOptions {
  /** Currency-conversion capability of the advertising list / overview / category endpoints. */
  conversion: ConversionCapability
  shops: OptionSet
  sites: OptionSet
  portfolios: OptionSet
  owners: OptionSet
  campaigns: OptionSet
  asOf: IsoTimestamp | null
  /** Per ad type source availability. null = the server did not report it (never assumed available). */
  adTypes: AdTypeAvailability[] | null
  /** Asia/Shanghai calendar date reported by the server; null = not reported. */
  businessToday: IsoDate | null
}

/** Status provenance (AC-ADV-11, AC-ADV-31). */
export interface StateProvenance {
  /** Source state code, e.g. enabled / paused / archived / other source value. */
  stateCode: string | null
  /** Serving status, e.g. serving, budgetExhausted, paymentFailure, or a raw source value. */
  deliveryStatus: string | null
  observedAt: IsoTimestamp | null
  source: string | null
  /** True when a newer parent paused/archived state overrides an older child state. */
  overriddenByParent: boolean
  parentStateCode: string | null
  parentObservedAt: IsoTimestamp | null
}

export interface CampaignIdentity {
  marketId: Id
  campaignId: Id
  name: string
  portfolioId: Id | null
  portfolioName: string | null
  adType: AdType
  targetingMode: TargetingMode
  targetingCategory: TargetingCategory
  currency: string
  shopId: Id | null
  siteId: Id | null
  status: StateProvenance
  /** Date of the campaign record that supplied budget/state/type/portfolio (latest on or before the end date). */
  metadataDate: IsoDate | null
  shopName: string | null
  siteName: string | null
}

/** Budget utilization summary of one period (paired days only). Daily detail comes from the budget-usage endpoint. */
export interface UsageSummary {
  state: PeriodUsageState
  ratio: string | null
  sumCost: MetricValue
  sumBudget: MetricValue
  pairedDays: number
  expectedDays: number
}

export interface CampaignUsage {
  current: UsageSummary
  previous: UsageSummary | null
}

export interface CampaignRow {
  identity: CampaignIdentity
  metrics: MetricMap<CampaignMetricKey>
  comparison: ComparisonMap<CampaignMetricKey> | null
  /** null = the server did not report utilization for this row (never shown as a ratio). */
  usage: CampaignUsage | null
}

export type CampaignTotals = CurrencyTotals<CampaignMetricKey>[]

export type CampaignListResponse = ListEnvelope<CampaignRow, AdsCampaignListRequest, CampaignTotals> & {
  /** null = the server sent no conversion statement (amounts are original currencies). */
  conversion: Conversion | null
  /** Filtered campaigns that have previous-period data (unknown when null). */
  comparisonCohort: { campaignsWithPreviousData: number } | null
}

export interface CategorySummary {
  category: TargetingCategory
  campaignCount: number | null
  totals: CampaignTotals
}

export type CategorySummaryResponse = ListEnvelope<CategorySummary, AdsScope> & { conversion: Conversion | null }

export interface TrendPoint {
  date: IsoDate
  metrics: MetricMap<CampaignMetricKey>
}

export interface TrendSeries {
  currency: string | null
  points: TrendPoint[]
  previousPoints: TrendPoint[] | null
}

export interface AdsOverview {
  totals: CampaignTotals
  trend: TrendSeries[]
  coverage: Coverage | null
}

export type AdsOverviewResponse = ItemEnvelope<AdsOverview, AdsScope> & { conversion: Conversion | null }

/** Durable detail address: only these four inputs (AC-ADV-20). */
export interface CampaignDetailAddress {
  marketId: Id
  campaignId: Id
  startDate: IsoDate
  endDate: IsoDate
  /** Requested money presentation (not part of the durable identity; carried in the URL as `cur`). */
  displayCurrency: DisplayCurrency
}

export interface UsageEvidenceItem {
  targetId: Id | null
  targetType: string
  text: string
  sourceFamily: SourceFamily
  firstSeen: IsoDate | null
  lastSeen: IsoDate | null
  source: string
}

export type UsageEvidenceResponse = ListEnvelope<UsageEvidenceItem, CampaignDetailAddress>

export interface CampaignDetail {
  identity: CampaignIdentity
  overview: AdsOverview | null
}

export type CampaignDetailResponse = ItemEnvelope<CampaignDetail, CampaignDetailAddress> & { conversion: Conversion | null }

export type DetailSubsetKey = 'adGroups' | 'products' | 'keywords' | 'targets' | 'searchTerms' | 'placements'

export interface DetailSubsetRequest {
  address: CampaignDetailAddress
  /** Narrowing by stable ID only (AC-ADV-29). */
  adGroupId: Id | null
  targetId: Id | null
  sort: SortSpec<CampaignMetricKey> | null
  page: number
  pageSize: number
}

export interface AdGroupRow {
  adGroupId: Id
  name: string
  state: StateProvenance
  metrics: MetricMap<CampaignMetricKey>
}

export interface ProductAdRow {
  productAdId: Id | null
  asin: string
  sku: string | null
  adGroupId: Id
  adGroupName: string | null
  /** Product state is not ad-group state (AC-ADV-30). */
  productState: StateProvenance
  adGroupState: StateProvenance
  metrics: MetricMap<CampaignMetricKey>
}

export interface KeywordRow {
  keywordId: Id | null
  keywordText: string
  matchType: MatchType
  adGroupId: Id
  adGroupName: string | null
  origin: Origin
  state: StateProvenance
  metrics: MetricMap<CampaignMetricKey>
}

export interface TargetRow {
  targetId: Id | null
  targetExpression: string
  targetType: string
  adGroupId: Id
  adGroupName: string | null
  origin: Origin
  state: StateProvenance
  metrics: MetricMap<CampaignMetricKey>
}

export interface SearchTermRow {
  searchTerm: string
  sourceFamily: SourceFamily
  targetId: Id | null
  targetText: string | null
  adGroupId: Id | null
  adGroupName: string | null
  origin: Origin
  metrics: MetricMap<CampaignMetricKey>
}

export interface PlacementRow {
  placementName: string
  metrics: MetricMap<CampaignMetricKey>
}

export interface DetailSubsetRowMap {
  adGroups: AdGroupRow
  products: ProductAdRow
  keywords: KeywordRow
  targets: TargetRow
  searchTerms: SearchTermRow
  placements: PlacementRow
}

export type DetailSubsetResponse<K extends DetailSubsetKey> = ListEnvelope<
  DetailSubsetRowMap[K],
  DetailSubsetRequest,
  CampaignTotals
> & { conversion: Conversion | null }

// ---- Global keyword / search-term analysis (CONTENT_SCHEMA 2.10-2.12) ----

export type TermKind = 'targets' | 'searchTerms'
export type TermTab = TermKind | 'queryCompare'
export type RelationToCurrent = 'current' | 'related'

export interface TermScope {
  preset: DatePreset
  startDate: IsoDate
  endDate: IsoDate
  shopIds: Id[]
  siteIds: Id[]
  marketId: Id | null
  campaignId: Id | null
  keywordText: string
}

export interface TermGroup {
  /** Stable key: campaignId + ":" + (adGroupId or "-"). Server-issued. */
  groupKey: string
  campaignId: Id
  campaignName: string | null
  adGroupId: Id | null
  adGroupName: string | null
  relationToCurrent: RelationToCurrent | null
  itemCount: number | null
}

export interface TermGroupsRequest extends TermScope {
  kind: TermKind
  /** v1.2 ASIN scope (Addendum B). Omitted when no ASIN applies; never sent while the ASIN is not offered. */
  selectedAsin?: string | null
  /** v1.2 search-term identity population. The server keeps targets on the separate identity. */
  identityMode?: IdentityMode
  // There is deliberately no `windows` field here: /ads/terms/groups/query rejects window requests.
}

export type TermGroupsResponse = ListEnvelope<TermGroup, TermGroupsRequest> & TermGroupsParityEnvelope

/** v1.2: latest 7/14/30 complete days ending Asia/Shanghai today - 2 (search terms only). */
export type TermWindowKey = 'd7' | 'd14' | 'd30'

/** v1.2: selected-period metric, text, or `<window>.<metric>` (window sorts are nulls-last on the server). */
export type TermSortField = CampaignMetricKey | 'text' | `${TermWindowKey}.${CampaignMetricKey}`

export interface TermItemsRequest extends TermScope {
  /** Requested money presentation of the items (the groups endpoint carries no money and takes no currency). */
  displayCurrency: DisplayCurrency
  kind: TermKind
  groupKey: string | null
  sort: SortSpec<TermSortField> | null
  page: number
  pageSize: number
  /** v1.2 ASIN scope (Addendum B). Omitted when no ASIN applies; never sent while the ASIN is not offered. */
  selectedAsin?: string | null
  /** v1.2 search-term identity population (search terms only; the server forces targets to separate). */
  identityMode?: IdentityMode
  /** v1.2 complete-day windows. Items only; the groups endpoint rejects them. */
  windows?: TermWindowKey[]
}

export interface RelatedSummary {
  relatedCampaignCount: number | null
  relatedMetrics: MetricMap<CampaignMetricKey>
}

export interface TermItem {
  itemKey: string
  kind: TermKind
  text: string
  origin: Origin
  sourceFamily: SourceFamily
  matchType: MatchType | null
  campaignId: Id
  campaignName: string | null
  adGroupId: Id | null
  adGroupName: string | null
  groupKey: string
  targetId: Id | null
  relationToCurrent: RelationToCurrent | null
  metrics: MetricMap<CampaignMetricKey>
  related: RelatedSummary | null
  /** Source-level detail (AC-ADV-35); flat label -> value map from the source. */
  sourceDetail: Record<string, string | null>
  /** v1.2 (search terms): identity population of this item. */
  identityMode?: IdentityMode
  /** v1.2 (search terms): server-normalized query; display and audit only. */
  normalizedQuery?: string
  /** v1.2 (search terms, merged): source rows combined into this item. */
  memberCount?: number | null
  memberFamilies?: SourceFamily[]
  /** v1.2 (search terms): present when windows were requested; null when the row carries none. */
  windowMetrics?: WindowMetricMap | null
}

export type TermItemsResponse = ListEnvelope<TermItem, TermItemsRequest, CampaignTotals> & TermParityEnvelope & { conversion: Conversion | null }

export interface KeywordOptionsRequest {
  text: string
  marketId: Id | null
  campaignId: Id | null
}

/**
 * Why a selected row cannot take part in a simulation, before the request is sent (AC-ADV-40, Addendum A).
 * The server's excludedItems stays authoritative; this only explains the pre-check to the user.
 */
export type TermExclusionReason =
  | 'missingCampaign'
  | 'missingAdGroup'
  | 'emptyQuery'
  | 'unknownFamily'
  | 'missingTargetId'
  | 'missingMarket'
  | 'marketConflict'

/** Pure eligibility verdict for one selected row and one simulation type. */
export interface SelectionEligibility {
  eligible: boolean
  /** null only when eligible. */
  reasonCode: TermExclusionReason | null
}

export interface SelectionItem {
  itemKey: string
  kind: TermKind
  text: string
  targetId: Id | null
  campaignId: Id
  adGroupId: Id | null
  groupKey: string
  sourceFamily: SourceFamily
  origin: Origin
  /**
   * Market of the row, as stated by the row itself. Removal estimates are matched inside one market, so the market
   * is scope evidence, not part of the opaque server keys. Optional so existing constructors stay valid; never
   * derived by parsing itemKey/groupKey, and never copied from the applied scope (a row that states none keeps null).
   */
  marketId?: Id | null
}

// ---- Read-only simulations (CONTENT_SCHEMA 2.13-2.14) ----

export type SimulationType = 'queryCompare' | 'singleSearchTermRemoval' | 'batchSearchTermRemoval' | 'batchTargetRemoval'

export type SimMetricKey = 'cost' | 'impressions' | 'clicks' | 'adOrders' | 'adSales' | 'ctr' | 'cvr' | 'acos' | 'cpc' | 'cpa'

export interface SimulationRequest {
  simulationType: SimulationType
  scope: {
    startDate: IsoDate
    endDate: IsoDate
    shopIds: Id[]
    siteIds: Id[]
  }
  marketId: Id | null
  campaignId: Id | null
  query: string | null
  items: Array<{
    itemKey: string
    text: string
    targetId: Id | null
    campaignId: Id
    adGroupId: Id | null
    sourceFamily: SourceFamily
  }>
}

export interface SimulationMetrics {
  before: MetricMap<SimMetricKey>
  removed: MetricMap<SimMetricKey> | null
  after: MetricMap<SimMetricKey> | null
}

export interface SimulationGroupResult {
  groupKey: string
  campaignId: Id
  campaignName: string | null
  adGroupId: Id | null
  adGroupName: string | null
  matchedItemCount: number | null
  metrics: SimulationMetrics
}

export interface SimulationResult {
  /** Always "what-if". Never stored as measured data. */
  mode: 'what-if'
  simulationType: SimulationType
  combined: SimulationMetrics
  groups: SimulationGroupResult[]
  matchedSourceCoverage: Coverage | null
  deduplication: {
    inputCount: number
    uniqueCount: number
    duplicatesRemoved: number
  } | null
  excludedItems: Array<{ itemKey: string; reason: string }>
  warnings: string[]
  asOf: IsoTimestamp | null
}

export type SimulationResponse = ItemEnvelope<SimulationResult, SimulationRequest>
