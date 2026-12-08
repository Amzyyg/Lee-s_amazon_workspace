// Operations Dashboard transport types (docs/operations-dashboard.md section 4).
// The strict isolation unit is projectId + siteCode; every scoped payload carries both and is checked on parse.
import type { MetricValue } from './common'

export type SiteCode = 'UK' | 'DE' | 'FR' | 'IT' | 'ES'
export type ModuleKey = 'marketTraffic' | 'top100' | 'keywordMonitoring' | 'competitorMonitoring' | 'ownedAsin'
export type ProviderId = 'xydc' | 'sellersprite' | 'sorftime-legacy'
export type UsageUnit = 'credits' | 'request' | 'callConsumption'
export type ChargeState = 'estimated' | 'confirmed' | 'unknown' | 'notCharged'
/** `stopped` is a terminal state (a user-confirmed stop of a Top100 run); it is never an open run. */
export type OpsRunState = 'pending' | 'processing' | 'completed' | 'failed' | 'stopped'
export type RunChannel = 'manual' | 'schedule'
export type ModuleAvailability = 'implemented' | 'notImplemented' | 'blocked'
export type MetricFamilyKey = 'abaWeeklySearchVolume' | 'googleSearchInterest'
export type MetricFamilyState = 'available' | 'blocked' | 'notConnected'
export type ProviderContractState = 'documented' | 'schemaUnconfirmed'
export type Completeness = 'complete' | 'partial' | 'unavailable'
export type UsageGranularity = 'daily' | 'weekly'
export type KeywordRejectReason = 'empty' | 'tooLong' | 'duplicate'

export interface SiteRef {
  siteCode: SiteCode
  label: string
}

export interface OperationsProject {
  projectId: string
  name: string
  sites: SiteRef[]
  createdAt: string
  updatedAt: string
}

export interface ModuleInfo {
  moduleKey: ModuleKey
  label: string
  state: ModuleAvailability
  unavailableReason: string | null
}

export interface ProviderInfo {
  providerId: ProviderId
  name: string
  interfaceId: string
  unit: UsageUnit
  unitLabel: string
  countingRule: string
  state: ProviderContractState
  unavailableReason: string | null
}

export interface MetricFamily {
  family: MetricFamilyKey
  state: MetricFamilyState
  unit: string | null
  axisRole: string | null
  unavailableReason: string | null
}

export interface WeeksWindow {
  defaultWeeks: number
  allowed: number[]
  max: number
}

export interface OperationsOptions {
  projects: OperationsProject[]
  sites: SiteRef[]
  modules: ModuleInfo[]
  providers: ProviderInfo[]
  metricFamilies: MetricFamily[]
  maxActiveKeywords: number
  weeksWindow: WeeksWindow
  businessTimeZone: string
  businessDate: string
  asOf: string | null
}

/** Exact source report period as returned by the provider (never a local or cron-derived week). */
export interface SourceWeek {
  periodFrom: string
  periodTo: string
}

export interface TrafficKeyword {
  keywordId: string
  keyword: string
  createdAt: string
  removedAt: string | null
}

/** Counts of one provider's GLOBAL credential ring (shared by every project, site and module). */
export interface CredentialRingCounts {
  providerId: ProviderId
  active: number
  invalid: number
  disabled: number
  total: number
}

export interface DispatchBlock {
  blockCode: string
  unavailableReason: string | null
}

export interface RunRecord {
  runId: string
  moduleKey: ModuleKey
  projectId: string
  siteCode: SiteCode
  /** Provenance of the scope as recorded; a removed project/site keeps its name with active=false. */
  projectName: string | null
  projectActive: boolean
  siteActive: boolean
  channel: RunChannel
  interfaceId: string | null
  providerId: ProviderId | null
  state: OpsRunState
  requestedAt: string
  startedAt: string | null
  finishedAt: string | null
  progress: string | null
  requestedWeeks: number
  resolvedWindow: { from: string; to: string } | null
  errorCode: string | null
  errorMessage: string | null
  notes: string[]
  missingWeeks: SourceWeek[]
}

export interface ScopeReadiness {
  activeKeywords: number
  activeCredentials: number
  providerContractState: ProviderContractState | null
  ready: boolean
}

export interface ScopeDetail {
  projectId: string
  projectName: string
  siteCode: SiteCode
  siteLabel: string
  primaryProviderId: ProviderId | null
  provider: ProviderInfo | null
  keywords: TrafficKeyword[]
  /** Shared ring counts of the primary provider; null when no primary provider is selected. */
  credentials: CredentialRingCounts | null
  modules: ModuleInfo[]
  metricFamilies: MetricFamily[]
  latestAvailableWeek: SourceWeek | null
  storedWeeks: number
  readiness: ScopeReadiness
  dispatchBlock: DispatchBlock | null
  openRun: RunRecord | null
  lastRun: RunRecord | null
  dataLayer: 'installed' | 'unavailable'
  unavailableReason: string | null
  businessDate: string
  asOf: string | null
}

export interface WeekPoint extends SourceWeek {
  searchVolume: MetricValue
  rank: MetricValue | null
}

export interface MarketTrafficSeries {
  keywordId: string
  keywordText: string
  providerId: ProviderId
  points: WeekPoint[]
  latestAvailableWeek: SourceWeek | null
  missingWeeks: SourceWeek[]
}

export interface MarketTrafficQuery {
  projectId: string
  siteCode: SiteCode
  keywordIds: string[]
  weeks: number
}

export interface MarketTrafficResult {
  providerId: ProviderId | null
  interfaceId: string | null
  metricFamilies: MetricFamily[]
  series: MarketTrafficSeries[]
  weeks: SourceWeek[]
  expectedWeeks: number
  coveredWeeks: number
  storedWeeks: number
  missingWeeks: SourceWeek[]
  latestAvailableWeek: SourceWeek | null
  completeness: Completeness
  warnings: string[]
  unavailableReason: string | null
  asOf: string | null
}

export interface KeywordAddResult {
  created: TrafficKeyword[]
  rejected: Array<{ keyword: string; reason: KeywordRejectReason }>
}

/** A project + site isolation scope. */
export interface ScopeRef {
  projectId: string
  siteCode: SiteCode
}

// ---------------------------------------------------------------------------------------------------------------------
// Top100 (backend/Modules/Top100Queries.cs). One category configuration per project + site; published daily snapshots.
// ---------------------------------------------------------------------------------------------------------------------

/** Providers that can name a Top100 category. SellerSprite is listed first (user preference); Sorftime stays selectable. */
export type Top100ProviderId = 'sellersprite' | 'sorftime-legacy'
export type Top100RunState = 'pending' | 'processing' | 'completed' | 'failed' | 'stopped'
export type Top100Completeness = 'complete' | 'partial'

/** Server run record of the Top100 module (RunDto). `stopped` is a terminal state of this module only. */
export interface Top100Run {
  runId: string
  projectId: string
  siteCode: SiteCode
  channel: RunChannel
  providerId: string | null
  interfaceId: string | null
  categoryConfigId: string | null
  categoryLabel: string | null
  categoryNodeId: string | null
  categoryPath: string | null
  state: Top100RunState
  requestedAt: string
  startedAt: string | null
  finishedAt: string | null
  progress: string | null
  businessDate: string | null
  snapshotId: string | null
  stopRequestedAt: string | null
  errorCode: string | null
  errorMessage: string | null
  notes: string[]
}

/**
 * One published daily snapshot. The list (`categoryConfigId`, `categoryLabelAtCollection`, `categoryNodeIdAtCollection`,
 * `categoryPathAtCollection`) and the detail (`configId`, `CategoryLabelAtCollection`, `categoryNodeId`, `categoryPath`)
 * name their provenance differently; both are normalised into this single shape on parse.
 */
export interface Top100Snapshot {
  snapshotId: string
  projectId: string
  siteCode: SiteCode
  /** Asia/Shanghai business date (yyyy-MM-dd) this snapshot belongs to. */
  businessDate: string
  configId: string
  /** Category label / node / path exactly as they were at collection time (immutable provenance). */
  categoryLabel: string
  categoryNodeId: string
  categoryPath: string | null
  providerId: string
  providerName: string | null
  interfaceId: string
  rankKind: string
  expectedCount: number
  productCount: number
  pageCount: number
  collectedAt: string | null
  publishedAt: string | null
  runId: string
  completeness: Top100Completeness
}

/** Product row of a snapshot detail. Every nullable field is "unknown" when null; none is ever defaulted. */
export interface Top100Product {
  /** 1-based position of the row in the stored list (NOT the rank). */
  position: number
  /** Overall list rank when the provider stated one. */
  rank: number | null
  majorCategoryRank: number | null
  minorCategoryRank: number | null
  minorCategoryName: string | null
  imageUrl: string | null
  asin: string | null
  /** Safe, backend-derived Amazon URL; null when the ASIN is absent/malformed. */
  asinUrl: string | null
  brand: string | null
  /** Exact decimal string; null = unknown. */
  price: string | null
  /** ISO currency of the price column (site marketplace currency; never converted). */
  currency: string | null
  rating: string | null
  reviewCount: number | null
  /** yyyy-MM-dd; null = unknown. */
  listedAt: string | null
  /** Days since listing as of the TODAY of the snapshot read (backend-computed); null = unknown. */
  listingDays: number | null
  fulfillment: string | null
  /** true / false only when the provider stated it; null = unknown (must not be shown as false). */
  hasAPlus: boolean | null
  hasVideo: boolean | null
  /** SellerSprite raw parent ASIN (10 uppercase alphanumerics); null = no valid parent evidence. */
  parentAsin: string | null
  /** Parent MONTHLY unit sales as non-negative integral decimal text (repeated on every child of the parent); null = unknown. */
  parentMonthlySales: string | null
  /** This child's LAST-30-DAY unit sales as non-negative integral decimal text; null = unknown (never the parent figure). */
  childSales30d: string | null
}

export interface Top100SnapshotDetail extends Top100Snapshot {
  currency: string
  products: Top100Product[]
}

export interface Top100SnapshotQuery {
  projectId: string
  siteCode: SiteCode
  /** Exactly one of date / (from+to); the default window is the Shanghai business date (TODAY). */
  date: string | null
  from: string | null
  to: string | null
  categoryConfigId: string | null
  providerId: Top100ProviderId | null
  limit: number
  offset: number
}

export interface Top100SnapshotPage {
  snapshots: Top100Snapshot[]
  limit: number
  offset: number
  hasMore: boolean
  businessDate: string
  asOf: string | null
}

export type Top100ConfirmationState = 'confirmed' | 'unconfirmed'

/** Current category configuration of one project + site (single, soft-deletable). */
export interface Top100Config {
  configId: string
  projectId: string
  siteCode: SiteCode
  label: string
  providerId: string
  providerName: string | null
  interfaceId: string | null
  categoryNodeId: string
  categoryPath: string | null
  categoryIdentity: string | null
  /** false = paused: no daily collection, manual refresh refused. */
  enabled: boolean
  state: string
  createdAt: string
  updatedAt: string
  openRun: Top100Run | null
  lastRun: Top100Run | null
  lastSnapshot: Top100Snapshot | null
  dispatchBlock: DispatchBlock | null
  categoryConfirmation: { state: Top100ConfirmationState; unavailableReason: string | null }
  dataLayer: 'installed' | 'unavailable'
  businessDate: string
  asOf: string | null
}

export interface Top100ConfigWrite {
  label: string
  providerId: Top100ProviderId
  categoryNodeId: string
  categoryPath: string | null
  enabled: boolean
}
