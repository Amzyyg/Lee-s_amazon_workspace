// Legacy-parity advertising workflow contracts (see API_REQUESTS.md). Frontend design owner.
// Every value is server-computed; the client only displays, selects and sends identities.
import type { AdType, CampaignMetricKey, CampaignTotals, CategorySummary, SimMetricKey, TargetingCategory } from './advertising'
import type { RelatedScope } from './adsParity'
import type { Conversion, DisplayCurrency } from './currency'
import type { Coverage, Id, IsoDate, IsoTimestamp, ItemEnvelope, ListEnvelope, MetricMap, SortSpec } from './common'

export type MatchKind = 'broad' | 'phrase' | 'exact' | 'auto' | 'product' | 'mixed' | 'unknown'
export const MATCH_KINDS: readonly MatchKind[] = ['broad', 'phrase', 'exact', 'auto', 'product', 'mixed', 'unknown']
export type TargetFamily = 'keyword' | 'productTarget'
export type PresenceKind = 'broad' | 'phrase' | 'exact'
export const PRESENCE_KINDS: readonly PresenceKind[] = ['broad', 'phrase', 'exact']

// ---------------- delivery (latest observed evidence; not tied to the selected dates) ----------------

export type DeliveryLevel = 'campaign' | 'adGroupProduct' | 'keyword' | 'target'
export interface DeliveryEvidence {
  level: DeliveryLevel
  raw: string | null
  businessDate: IsoDate | null
  observedAt: IsoTimestamp | null
}
export type DeliveryCode = 'enabled' | 'paused' | 'archived' | 'unknown'
export interface DeliveryState {
  state: DeliveryCode
  reason: string | null
  evidence: DeliveryEvidence[]
}

// ---------------- sections / classified view ----------------

export type SectionStatus = 'connected' | 'notConnected' | 'excluded'
export type ShareKey = 'costShare' | 'clicksShare' | 'ordersShare'
export interface CategorySection {
  category: TargetingCategory
  campaignCount: number | null
  totals: CampaignTotals
  share: MetricMap<ShareKey> | null
}
export interface AdTypeSection {
  adType: AdType
  status: SectionStatus
  reason: string | null
  campaignCount: number | null
  totals: CampaignTotals
  share: MetricMap<ShareKey> | null
  categories: CategorySection[]
}
export interface SectionsItem {
  overall: { campaignCount: number | null; totals: CampaignTotals }
  sections: AdTypeSection[]
}
export type SectionsResponse = ItemEnvelope<SectionsItem, Record<string, unknown>> & { conversion: Conversion | null }
// Re-exported for the classified view (the list endpoint of one category keeps its previous shape).
export type { CategorySummary }

// ---------------- campaign detail reports ----------------

export type ReportKind = 'adGroups' | 'targets' | 'searchTerms' | 'placements'
export type ReportMetricKey = Extract<
  CampaignMetricKey,
  'impressions' | 'clicks' | 'ctr' | 'cost' | 'cpc' | 'adSales' | 'acos' | 'adOrders' | 'cvr' | 'cpa' | 'roiOrRoas'
>
/** Fixed legacy column order of every report table. */
export const REPORT_METRICS: readonly ReportMetricKey[] = [
  'impressions', 'clicks', 'ctr', 'cost', 'cpc', 'adSales', 'acos', 'adOrders', 'cvr', 'cpa', 'roiOrRoas',
]

export type TermWindowId = 'selected' | 'd7' | 'd14' | 'd30'
export const TERM_WINDOW_IDS: readonly TermWindowId[] = ['selected', 'd7', 'd14', 'd30']
export type WindowMetricKey = 'clicks' | 'cost' | 'adSales' | 'adOrders' | 'cvr'
export const WINDOW_METRIC_KEYS: readonly WindowMetricKey[] = ['clicks', 'cost', 'adSales', 'adOrders', 'cvr']

export interface CampaignAddress {
  marketId: Id
  campaignId: Id
  startDate: IsoDate
  endDate: IsoDate
  /** Requested money presentation; the response `conversion` block states what was really applied. */
  displayCurrency: DisplayCurrency
}

export interface DrillScope {
  adGroupId: Id
  adGroupName: string | null
  target: { family: TargetFamily; id: Id; label: string | null } | null
}

export interface ReportRequest {
  address: CampaignAddress
  report: ReportKind
  adGroupId: Id | null
  targetFamily: TargetFamily | null
  targetId: Id | null
  aggregate: boolean
  sort: SortSpec<string> | null
  page: number
  pageSize: number
}

export type WindowsRequest = Omit<ReportRequest, 'report'>

export interface AdGroupReportRow {
  rowId: string
  adGroupId: Id | null
  name: string | null
  delivery: DeliveryState
  metrics: MetricMap<CampaignMetricKey>
}

export interface TargetReportRow {
  rowId: string
  targetFamily: TargetFamily
  targetId: Id | null
  text: string | null
  matchKind: MatchKind
  matchType: string | null
  matchLabel: string | null
  adGroupId: Id | null
  adGroupName: string | null
  bid: string | null
  delivery: DeliveryState
  metrics: MetricMap<CampaignMetricKey>
}

export interface PlacementReportRow {
  rowId: string
  placement: string | null
  bidAdjustment: { text: string | null; raw: string | null }
  metrics: MetricMap<CampaignMetricKey>
}

export interface TermDetailRow {
  rowKind: 'detail'
  rowId: string
  stKey: string
  searchTerm: string | null
  sourceFamily: TargetFamily
  targetId: Id | null
  targetText: string | null
  matchKind: MatchKind
  matchType: string | null
  matchLabel: string | null
  adGroupId: Id | null
  adGroupName: string | null
  metadataDate: IsoDate | null
  metrics: MetricMap<CampaignMetricKey>
}

export type AdditiveKey = 'impressions' | 'clicks' | 'cost' | 'adSales' | 'adOrders'
export const ADDITIVE_KEYS: readonly AdditiveKey[] = ['impressions', 'clicks', 'cost', 'adSales', 'adOrders']
export interface SpellingGroup {
  adGroupId: Id | null
  adGroupName: string | null
  additive: MetricMap<AdditiveKey>
}
export interface Spelling {
  query: string
  additive: MetricMap<AdditiveKey>
  groups: SpellingGroup[]
}
export interface AggregateTarget {
  sourceFamily: TargetFamily
  adGroupId: Id | null
  adGroupName: string | null
  targetId: Id | null
  text: string | null
  matchType: string | null
  matchLabel: string | null
  matchKind: MatchKind
}
export interface TermAggregateRow {
  rowKind: 'aggregate'
  rowId: string
  stKey: string
  aggregateKey: string
  displayQuery: string
  matchKind: MatchKind
  recordCount: number
  sources: string[]
  spellings: Spelling[]
  groups: Array<{ adGroupId: Id | null; adGroupName: string | null }>
  targets: AggregateTarget[]
  metrics: MetricMap<CampaignMetricKey>
}
export type TermReportRow = TermDetailRow | TermAggregateRow

export interface ReportRowMap {
  adGroups: AdGroupReportRow
  targets: TargetReportRow
  searchTerms: TermReportRow
  placements: PlacementReportRow
}

export interface ReportScopeEcho {
  adGroupId: Id | null
  adGroupName: string | null
  targetFamily: TargetFamily | null
  targetId: Id | null
  targetLabel: string | null
  matched: boolean
}

export interface SourceLatest {
  source: string
  latestDate: IsoDate | null
}

export type ReportResponse<K extends ReportKind> = ListEnvelope<ReportRowMap[K], Record<string, unknown>, CampaignTotals> & {
  conversion: Conversion | null
  scope: ReportScopeEcho | null
  sourcesLatest: SourceLatest[]
}

// ---------------- search-term period comparison ----------------

export type WindowCellState = 'present' | 'noRecord' | 'uncovered'
export interface WindowCell {
  state: WindowCellState
  metrics: MetricMap<WindowMetricKey> | null
}
export interface WindowPeriod {
  key: TermWindowId
  start: IsoDate
  end: IsoDate
  coverage: 'complete' | 'partial' | 'unavailable' | null
}
export type WindowCells = Partial<Record<TermWindowId, WindowCell>>
export interface WindowsItem {
  timezone: string
  anchorDate: IsoDate | null
  populationCount: number | null
  periods: WindowPeriod[]
  rows: Record<string, WindowCells>
  totals: WindowCells
  withRecordCount: Partial<Record<'d7' | 'd14' | 'd30', number>>
}
export type WindowsResponse = ItemEnvelope<WindowsItem, Record<string, unknown>> & { conversion: Conversion | null }
/** View state of the (separate) period-comparison request. `off` = comparison is not requested. */
export type WindowsState =
  | { status: 'off' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: WindowsItem }

// ---------------- global tabs ----------------

export type GlobalMode = 'keyword' | 'campaignTerms' | 'campaignKeywords'

export interface GlobalRequest {
  address: CampaignAddress
  mode: GlobalMode
  adGroupId: Id | null
  targetId: Id | null
  asin: string | null
  aggregate: boolean
  text: string
  page: number
  pageSize: number
}

export interface GlobalCampaign {
  campaignId: Id
  name: string | null
  stateCode: string | null
  metadataDate: IsoDate | null
  asins: string[]
  multiAsin: boolean
}

export interface GlobalDetail {
  rowId: string
  campaign: GlobalCampaign
  currentSource: boolean
  adGroupId: Id | null
  adGroupName: string | null
  targetId: Id | null
  text: string | null
  searchTerm: string | null
  matchKind: MatchKind
  matchType: string | null
  matchLabel: string | null
  bid: string | null
  metadataDate: IsoDate | null
  delivery: DeliveryState
  groupDelivery: DeliveryState
  metrics: MetricMap<CampaignMetricKey>
}

export interface Presence {
  matchKind: PresenceKind
  recordCount: number
  enabledCount: number
  status: 'enabled' | 'unknown'
  latestRecordDate: IsoDate | null
}
export interface MatchGroup extends Presence {
  metrics: MetricMap<CampaignMetricKey>
  details: GlobalDetail[]
}
export interface GlobalTerm {
  query: string
  termKey: string
  spellings: string[]
  current: MetricMap<CampaignMetricKey>
  global: MetricMap<CampaignMetricKey>
  includesMultiAsin: boolean
  targeting: Presence[]
  details: GlobalDetail[]
}
export interface GlobalItem {
  mode: GlobalMode
  businessToday: IsoDate | null
  relatedScope: RelatedScope | null
  campaign: GlobalCampaign
  current: GlobalDetail | null
  matches: MatchGroup[]
  keywords: Array<{ current: GlobalDetail; matches: MatchGroup[] }>
  searchTerms: GlobalTerm[]
  totalKeywords: number
  totalTerms: number
  hasMore: boolean
  includesMultiAsin: boolean
}
export type GlobalResponse = ItemEnvelope<GlobalItem, Record<string, unknown>> & { conversion: Conversion | null }

/** The clicked exact keyword target (ad group + keyword ID). Names are display memory only. */
export interface GlobalSubject {
  adGroupId: Id
  targetId: Id
  text: string | null
  adGroupName: string | null
  matchKind: MatchKind
  matchLabel: string | null
  matchType: string | null
}
export const subjectKey = (subject: GlobalSubject): string => JSON.stringify([subject.adGroupId, subject.targetId])

export interface KeywordPickRequest {
  address: CampaignAddress
  text: string
  page: number
  pageSize: number
}
export interface KeywordPickRow {
  rowId: string
  adGroupId: Id | null
  adGroupName: string | null
  targetId: Id | null
  text: string | null
  matchKind: MatchKind
  matchType: string | null
  matchLabel: string | null
}
export type KeywordPickResponse = ListEnvelope<KeywordPickRow, Record<string, unknown>>

// ---------------- selection + read-only removal simulations ----------------

/** One search-term candidate = ad group ID + normalized COMPLETE query; `query` keeps the ORIGINAL spelling. */
export interface TermCandidate {
  key: string
  adGroupId: Id
  adGroupName: string | null
  query: string
}

/** One target candidate = ad group ID + family + target ID. Rows without a stable ID are copy-only. */
export interface TargetCandidate {
  key: string
  simulatable: boolean
  adGroupId: Id | null
  adGroupName: string | null
  family: TargetFamily | null
  targetId: Id | null
  text: string | null
  matchKind: MatchKind
  matchLabel: string | null
}

export type SelectionNotice = { requested: number; max: number }

export type CampaignSimulationType = 'batchSearchTermRemoval' | 'batchTargetRemoval'

export interface CampaignSimulationItem {
  itemKey: string
  text: string
  targetId: Id | null
  campaignId: Id
  adGroupId: Id
  sourceFamily: TargetFamily | null
}

export interface CampaignSimulationRequest {
  simulationType: CampaignSimulationType
  scope: { startDate: IsoDate; endDate: IsoDate; shopIds: Id[]; siteIds: Id[] }
  marketId: Id
  campaignId: Id
  query: null
  items: CampaignSimulationItem[]
}

export interface SimBlock {
  before: MetricMap<SimMetricKey>
  removed: MetricMap<SimMetricKey> | null
  after: MetricMap<SimMetricKey> | null
  change: MetricMap<SimMetricKey> | null
}

export interface SimGroupResult {
  groupKey: string
  adGroupId: Id | null
  adGroupName: string | null
  matchedItemCount: number | null
  recordCount: number | null
  removedRecordCount: number | null
  metrics: SimBlock
}

export interface CampaignSimulationResult {
  mode: 'what-if'
  baselineName: string | null
  combined: SimBlock & { recordCount: number | null; removedRecordCount: number | null }
  groups: SimGroupResult[]
  deduplication: { inputCount: number; uniqueCount: number; duplicatesRemoved: number } | null
  excludedItems: Array<{ itemKey: string; reason: string }>
  warnings: string[]
  matchedSourceCoverage: Coverage | null
  asOf: IsoTimestamp | null
}
export type CampaignSimulationResponse = ItemEnvelope<CampaignSimulationResult, Record<string, unknown>>
