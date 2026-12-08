// Shared MCP services transport types (docs/operations-shared-services.md 4). Credentials are GLOBAL per provider;
// runs and usage are central across projects/sites, and every row keeps its exact project/site/module attribution.
import type {
  ChargeState,
  CredentialRingCounts,
  ModuleInfo,
  ModuleKey,
  OpsRunState,
  ProviderId,
  ProviderInfo,
  RunChannel,
  RunRecord,
  SiteCode,
  SiteRef,
  UsageGranularity,
  UsageUnit,
} from './operations'

export type CredentialState = 'active' | 'invalid' | 'disabled'

/** Masked credential row: the secret is write-only and never part of any response. */
export interface ServiceCredential {
  credentialId: string
  providerId: ProviderId
  maskedHint: string
  priority: number
  state: CredentialState
  createdAt: string
  updatedAt: string
  lastInvalidAt: string | null
}

/** An implemented MCP consumer (module → provider → interface) from the server catalogue. */
export interface ServiceConsumer {
  moduleKey: ModuleKey
  label: string
  providerId: ProviderId
  interfaceId: string
}

export interface SharedProvider extends ProviderInfo {
  credentials: ServiceCredential[]
  ring: CredentialRingCounts
  consumers: Array<{ moduleKey: ModuleKey; label: string; interfaceId: string }>
}

/** Project as recorded, including soft-removed projects and deselected sites (active=false). */
export interface SharedProject {
  projectId: string
  name: string
  active: boolean
  sites: Array<{ siteCode: SiteCode; label: string; active: boolean }>
}

export interface SharedOptions {
  providers: SharedProvider[]
  modules: ModuleInfo[]
  consumers: ServiceConsumer[]
  projects: SharedProject[]
  sites: SiteRef[]
  runStates: OpsRunState[]
  channels: RunChannel[]
  usageLimits: { dailyMaxDays: number; weeklyMaxWeeks: number }
  businessTimeZone: string
  businessDate: string
  asOf: string | null
}

/** Filters shared by the central runs and usage reads; null = no filter. */
export interface ActivityScopeFilters {
  providerId: ProviderId | null
  interfaceId: string | null
  moduleKey: ModuleKey | null
  projectId: string | null
  siteCode: SiteCode | null
}

export interface RunsQuery extends ActivityScopeFilters {
  states: OpsRunState[]
  channel: RunChannel | null
  limit: number
  offset: number
}

export interface RunsPage {
  runs: RunRecord[]
  limit: number
  offset: number
  hasMore: boolean
  businessDate: string
}

export interface UsageQuery extends ActivityScopeFilters {
  granularity: UsageGranularity
  from: string
  to: string
}

export interface SharedUsageRow {
  periodStart: string
  periodEnd: string
  projectId: string
  siteCode: SiteCode
  projectName: string | null
  projectActive: boolean
  siteActive: boolean
  moduleKey: ModuleKey
  providerId: ProviderId
  interfaceId: string
  unit: UsageUnit
  unitLabel: string
  chargeState: ChargeState
  /** null = unknown charge; never rendered or counted as zero. */
  quantity: string | null
  attempts: number
  sentRequests: number
  failedSends: number
  notSentAttempts: number
  notes: string[]
}

export interface UsagePage {
  granularity: UsageGranularity
  rows: SharedUsageRow[]
  appliedFrom: string
  appliedTo: string
  businessDate: string
}

/** One unit of a provider in the current-month summary. Quantities are exact decimal strings; null = not known (never 0). */
export interface MonthlyUnitSummary {
  unit: UsageUnit
  unitLabel: string
  confirmedQuantity: string | null
  estimatedQuantity: string | null
  unknownAttempts: number
  notChargedAttempts: number
}

/** One provider card. Units of a provider are listed side by side and never added together. */
export interface MonthlyProviderSummary {
  providerId: ProviderId
  name: string
  attempts: number
  sentRequests: number
  failedSends: number
  notSentAttempts: number
  units: MonthlyUnitSummary[]
}

/**
 * GET /shared-services/usage/monthly-summary (contract B2): the current Asia/Shanghai natural month through today across
 * ALL projects/sites/modules/interfaces, independent of the detail filters. Always the three providers; no grand total.
 */
export interface MonthlyUsageSummary {
  from: string
  to: string
  businessDate: string
  businessTimeZone: string
  asOf: string | null
  providers: MonthlyProviderSummary[]
}
