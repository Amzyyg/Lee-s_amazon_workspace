// Advertising adapter. Covers the 12 legacy behaviors (AC-ADV-50):
// options, overview, campaign list, targeting-category summaries, campaign identity detail,
// keyword options, global keyword comparisons (term items), grouped reports (category campaigns),
// search-term comparison (queryCompare), single / batch search-term simulation, batch targeting simulation.
import { capabilityOf, conversionOf, enforceConversion, totalLines } from './conversion'
import { endpoints } from './endpoints'
import { getJson, postJson } from './http'
import {
  arr,
  bool,
  decOrNull,
  echoMatching,
  int,
  intOrNull,
  nullable,
  oneOf,
  parseComparisonMap,
  parseComparisonValue,
  parseCoverage,
  parseCurrencyTotals,
  parseDateRange,
  parseMetricValue,
  parseItemEnvelope,
  parseListEnvelope,
  parseMetricMap,
  parseOptionSet,
  rec,
  str,
  strArr,
  strOrNull,
  strRecord,
  ValidationError,
  type Parser,
} from './validate'
import type {
  AdGroupRow,
  AdsCampaignListRequest,
  AdsCategoryCampaignsRequest,
  AdsOptions,
  AdsOverview,
  AdsOverviewResponse,
  AdsScope,
  CampaignDetail,
  CampaignDetailAddress,
  CampaignDetailResponse,
  CampaignIdentity,
  CampaignListResponse,
  CampaignMetricKey,
  CampaignRow,
  CampaignTotals,
  CategorySummary,
  CategorySummaryResponse,
  DetailSubsetKey,
  DetailSubsetRequest,
  DetailSubsetResponse,
  DetailSubsetRowMap,
  KeywordOptionsRequest,
  KeywordRow,
  PlacementRow,
  ProductAdRow,
  SearchTermRow,
  SimMetricKey,
  SimulationMetrics,
  SimulationRequest,
  SimulationResponse,
  SimulationResult,
  StateProvenance,
  TargetRow,
  TermGroup,
  TermGroupsRequest,
  TermGroupsResponse,
  TermItem,
  TermItemsRequest,
  TermItemsResponse,
  TrendPoint,
  TrendSeries,
  UsageEvidenceItem,
  UsageEvidenceResponse,
  TermWindowKey,
  UsageSummary,
} from '../types/advertising'
import type { OptionSet } from '../types/common'
import { IDENTITY_MODES, TERM_WINDOW_KEYS } from '../types/adsParity'
import type {
  AsinScopeOption,
  AsinScopeOptions,
  AsinScopeOptionsResponse,
  BudgetUsageDay,
  BudgetUsageItem,
  BudgetUsagePeriod,
  BudgetUsageQuery,
  BudgetUsageResponse,
  IdentityMode,
  RelatedCampaign,
  RelatedScope,
  UsageState,
  PeriodUsageState,
  WindowMetricMap,
  WindowTotals,
  WindowTotalsEntry,
  WindowsMeta,
} from '../types/adsParity'

export const CAMPAIGN_METRIC_KEYS: readonly CampaignMetricKey[] = [
  'dailyBudget', 'cost', 'impressions', 'clicks', 'adOrders', 'adSales', 'ctr', 'cvr', 'acos', 'cpc', 'cpa', 'roiOrRoas',
  'costShare', 'clicksShare', 'ordersShare',
]
export const SIM_METRIC_KEYS: readonly SimMetricKey[] = ['cost', 'impressions', 'clicks', 'adOrders', 'adSales', 'ctr', 'cvr', 'acos', 'cpc', 'cpa']

const AD_TYPES = ['SP', 'SB', 'SD'] as const
const TARGETING_MODES = ['manual', 'automatic', 'unknown'] as const
const CATEGORIES = ['automatic', 'broad', 'phrase', 'exact', 'mixed', 'unclassified'] as const
const ORIGINS = ['manual', 'automatic'] as const
const FAMILIES = ['keyword', 'productTarget'] as const
const MATCH_TYPES = ['broad', 'phrase', 'exact', 'unknown'] as const
const TERM_KINDS = ['targets', 'searchTerms'] as const
const RELATIONS = ['current', 'related'] as const
const SIM_TYPES = ['queryCompare', 'singleSearchTermRemoval', 'batchSearchTermRemoval', 'batchTargetRemoval'] as const

const metrics = (raw: unknown, path: string) => parseMetricMap(raw, path, CAMPAIGN_METRIC_KEYS)
const totals: Parser<CampaignTotals> = (raw, path) => parseCurrencyTotals(raw, path, CAMPAIGN_METRIC_KEYS)

export const parseStateProvenance: Parser<StateProvenance> = (raw, path) => {
  const r = rec(raw, path)
  return {
    stateCode: strOrNull(r.stateCode, `${path}.stateCode`),
    deliveryStatus: strOrNull(r.deliveryStatus, `${path}.deliveryStatus`),
    observedAt: strOrNull(r.observedAt, `${path}.observedAt`),
    source: strOrNull(r.source, `${path}.source`),
    overriddenByParent: r.overriddenByParent === undefined ? false : bool(r.overriddenByParent, `${path}.overriddenByParent`),
    parentStateCode: strOrNull(r.parentStateCode, `${path}.parentStateCode`),
    parentObservedAt: strOrNull(r.parentObservedAt, `${path}.parentObservedAt`),
  }
}

export const parseCampaignIdentity: Parser<CampaignIdentity> = (raw, path) => {
  const r = rec(raw, path)
  return {
    marketId: str(r.marketId, `${path}.marketId`),
    campaignId: str(r.campaignId, `${path}.campaignId`),
    name: str(r.name, `${path}.name`),
    portfolioId: strOrNull(r.portfolioId, `${path}.portfolioId`),
    portfolioName: strOrNull(r.portfolioName, `${path}.portfolioName`),
    adType: oneOf(r.adType, `${path}.adType`, AD_TYPES),
    targetingMode: oneOf(r.targetingMode, `${path}.targetingMode`, TARGETING_MODES),
    targetingCategory: oneOf(r.targetingCategory, `${path}.targetingCategory`, CATEGORIES),
    currency: str(r.currency, `${path}.currency`),
    shopId: strOrNull(r.shopId, `${path}.shopId`),
    siteId: strOrNull(r.siteId, `${path}.siteId`),
    status: parseStateProvenance(r.status, `${path}.status`),
    metadataDate: strOrNull(r.metadataDate, `${path}.metadataDate`),
    shopName: strOrNull(r.shopName, `${path}.shopName`),
    siteName: strOrNull(r.siteName, `${path}.siteName`),
  }
}

const parseCampaignRow: Parser<CampaignRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    identity: parseCampaignIdentity(r.identity, `${path}.identity`),
    metrics: metrics(r.metrics, `${path}.metrics`),
    comparison: parseComparisonMap(r.comparison, `${path}.comparison`, CAMPAIGN_METRIC_KEYS),
    usage: nullable(r.usage, `${path}.usage`, (v, p) => {
      const u = rec(v, p)
      return {
        current: parseUsageSummary(u.current, `${p}.current`),
        previous: nullable(u.previous, `${p}.previous`, parseUsageSummary),
      }
    }),
  }
}

function parseComparisonCohort(raw: unknown): CampaignListResponse['comparisonCohort'] {
  const r = rec(raw, '$')
  return nullable(r.comparisonCohort, '$.comparisonCohort', (v, p) => ({
    campaignsWithPreviousData: int(rec(v, p).campaignsWithPreviousData, `${p}.campaignsWithPreviousData`),
  }))
}

const parseTrendPoint: Parser<TrendPoint> = (raw, path) => {
  const r = rec(raw, path)
  return { date: str(r.date, `${path}.date`), metrics: metrics(r.metrics, `${path}.metrics`) }
}

const parseTrendSeries: Parser<TrendSeries> = (raw, path) => {
  const r = rec(raw, path)
  return {
    currency: strOrNull(r.currency, `${path}.currency`),
    points: arr(r.points, `${path}.points`, parseTrendPoint),
    previousPoints: nullable(r.previousPoints, `${path}.previousPoints`, (v, p) => arr(v, p, parseTrendPoint)),
  }
}

const parseOverview: Parser<AdsOverview> = (raw, path) => {
  const r = rec(raw, path)
  return {
    totals: totals(r.totals, `${path}.totals`),
    trend: arr(r.trend, `${path}.trend`, parseTrendSeries),
    coverage: nullable(r.coverage, `${path}.coverage`, parseCoverage),
  }
}

const parseCategorySummary: Parser<CategorySummary> = (raw, path) => {
  const r = rec(raw, path)
  return {
    category: oneOf(r.category, `${path}.category`, CATEGORIES),
    campaignCount: intOrNull(r.campaignCount, `${path}.campaignCount`),
    totals: totals(r.totals, `${path}.totals`),
  }
}

const parseUsageEvidence: Parser<UsageEvidenceItem> = (raw, path) => {
  const r = rec(raw, path)
  return {
    targetId: strOrNull(r.targetId, `${path}.targetId`),
    targetType: str(r.targetType, `${path}.targetType`),
    text: str(r.text, `${path}.text`),
    sourceFamily: oneOf(r.sourceFamily, `${path}.sourceFamily`, FAMILIES),
    firstSeen: strOrNull(r.firstSeen, `${path}.firstSeen`),
    lastSeen: strOrNull(r.lastSeen, `${path}.lastSeen`),
    source: str(r.source, `${path}.source`),
  }
}

const parseAdGroupRow: Parser<AdGroupRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    adGroupId: str(r.adGroupId, `${path}.adGroupId`),
    name: str(r.name, `${path}.name`),
    state: parseStateProvenance(r.state, `${path}.state`),
    metrics: metrics(r.metrics, `${path}.metrics`),
  }
}

const parseProductAdRow: Parser<ProductAdRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    productAdId: strOrNull(r.productAdId, `${path}.productAdId`),
    asin: str(r.asin, `${path}.asin`),
    sku: strOrNull(r.sku, `${path}.sku`),
    adGroupId: str(r.adGroupId, `${path}.adGroupId`),
    adGroupName: strOrNull(r.adGroupName, `${path}.adGroupName`),
    productState: parseStateProvenance(r.productState, `${path}.productState`),
    adGroupState: parseStateProvenance(r.adGroupState, `${path}.adGroupState`),
    metrics: metrics(r.metrics, `${path}.metrics`),
  }
}

const parseKeywordRow: Parser<KeywordRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    keywordId: strOrNull(r.keywordId, `${path}.keywordId`),
    keywordText: str(r.keywordText, `${path}.keywordText`),
    matchType: oneOf(r.matchType, `${path}.matchType`, MATCH_TYPES),
    adGroupId: str(r.adGroupId, `${path}.adGroupId`),
    adGroupName: strOrNull(r.adGroupName, `${path}.adGroupName`),
    origin: oneOf(r.origin, `${path}.origin`, ORIGINS),
    state: parseStateProvenance(r.state, `${path}.state`),
    metrics: metrics(r.metrics, `${path}.metrics`),
  }
}

const parseTargetRow: Parser<TargetRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    targetId: strOrNull(r.targetId, `${path}.targetId`),
    targetExpression: str(r.targetExpression, `${path}.targetExpression`),
    targetType: str(r.targetType, `${path}.targetType`),
    adGroupId: str(r.adGroupId, `${path}.adGroupId`),
    adGroupName: strOrNull(r.adGroupName, `${path}.adGroupName`),
    origin: oneOf(r.origin, `${path}.origin`, ORIGINS),
    state: parseStateProvenance(r.state, `${path}.state`),
    metrics: metrics(r.metrics, `${path}.metrics`),
  }
}

const parseSearchTermRow: Parser<SearchTermRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    searchTerm: str(r.searchTerm, `${path}.searchTerm`),
    sourceFamily: oneOf(r.sourceFamily, `${path}.sourceFamily`, FAMILIES),
    targetId: strOrNull(r.targetId, `${path}.targetId`),
    targetText: strOrNull(r.targetText, `${path}.targetText`),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    adGroupName: strOrNull(r.adGroupName, `${path}.adGroupName`),
    origin: oneOf(r.origin, `${path}.origin`, ORIGINS),
    metrics: metrics(r.metrics, `${path}.metrics`),
  }
}

const parsePlacementRow: Parser<PlacementRow> = (raw, path) => {
  const r = rec(raw, path)
  return { placementName: str(r.placementName, `${path}.placementName`), metrics: metrics(r.metrics, `${path}.metrics`) }
}

const SUBSET_PARSERS: { [K in DetailSubsetKey]: Parser<DetailSubsetRowMap[K]> } = {
  adGroups: parseAdGroupRow,
  products: parseProductAdRow,
  keywords: parseKeywordRow,
  targets: parseTargetRow,
  searchTerms: parseSearchTermRow,
  placements: parsePlacementRow,
}

// ---- v1.2 legacy-parity parsers (DESIGN_APPROVAL_V1_2 section 8 BIND slots) ----
// Every parity field is server-computed. The parsers only check shape and internal consistency; they never
// compute, normalize or substitute a value, and a non-present window can never become zero.

const ASIN_STATES = ['single', 'multiple', 'none', 'unavailable'] as const
const ASIN_STATE_BASES = ['observed', 'current', 'historical', 'unknown'] as const
const RELATED_STATES = ['resolved', 'selectionRequired', 'noAsin', 'unavailable', 'notApplicable'] as const
const RESOLUTIONS = ['auto', 'explicit'] as const
const WINDOW_STATES = ['present', 'noRecord', 'uncovered'] as const

const parseAsinScopeOption: Parser<AsinScopeOption> = (raw, path) => {
  const r = rec(raw, path)
  const basis = oneOf(r.stateBasis, `${path}.stateBasis`, ASIN_STATE_BASES)
  return {
    asin: str(r.asin, `${path}.asin`),
    adGroupIds: r.adGroupIds === undefined ? [] : strArr(r.adGroupIds, `${path}.adGroupIds`),
    productState: strOrNull(r.productState, `${path}.productState`),
    productStateObservedAt: strOrNull(r.productStateObservedAt, `${path}.productStateObservedAt`),
    // The accepted endpoint reports an observed basis. It is displayed as historical evidence and is never
    // presented as a current product state.
    stateBasis: basis === 'observed' ? 'historical' : basis,
    relatedCampaignCount: intOrNull(r.relatedCampaignCount, `${path}.relatedCampaignCount`),
  }
}

const parseAsinScopeOptions: Parser<AsinScopeOptions> = (raw, path) => {
  const r = rec(raw, path)
  const state = oneOf(r.state, `${path}.state`, ASIN_STATES)
  const options = r.options === undefined ? [] : arr(r.options, `${path}.options`, parseAsinScopeOption)
  const autoSelectedAsin = strOrNull(r.autoSelectedAsin, `${path}.autoSelectedAsin`)
  // Consistency: exactly one option may be auto-selected, and only when the campaign advertises exactly one ASIN.
  if (state === 'single') {
    if (options.length !== 1) throw new ValidationError(`${path}.options`, 'exactly one option when state is single')
    if (autoSelectedAsin !== options[0]?.asin) {
      throw new ValidationError(`${path}.autoSelectedAsin`, 'the single offered ASIN')
    }
  } else if (autoSelectedAsin !== null) {
    throw new ValidationError(`${path}.autoSelectedAsin`, 'null unless state is single')
  }
  if (state === 'multiple' && options.length < 2) {
    throw new ValidationError(`${path}.options`, 'at least two options when state is multiple')
  }
  if (state === 'none' && options.length !== 0) {
    throw new ValidationError(`${path}.options`, 'no options when state is none')
  }
  if (state === 'unavailable' && options.length !== 0) {
    throw new ValidationError(`${path}.options`, 'no options when state is unavailable')
  }
  return {
    marketId: str(r.marketId, `${path}.marketId`),
    campaignId: str(r.campaignId, `${path}.campaignId`),
    state,
    options,
    autoSelectedAsin,
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

const parseRelatedCampaign: Parser<RelatedCampaign> = (raw, path) => {
  const r = rec(raw, path)
  return {
    marketId: str(r.marketId, `${path}.marketId`),
    campaignId: str(r.campaignId, `${path}.campaignId`),
    name: str(r.name, `${path}.name`),
    status: parseStateProvenance(r.status, `${path}.status`),
    alsoAdvertisesOtherAsins:
      r.alsoAdvertisesOtherAsins === undefined || r.alsoAdvertisesOtherAsins === null
        ? null
        : bool(r.alsoAdvertisesOtherAsins, `${path}.alsoAdvertisesOtherAsins`),
    otherAsinCount: intOrNull(r.otherAsinCount, `${path}.otherAsinCount`),
  }
}

export const parseRelatedScope: Parser<RelatedScope> = (raw, path) => {
  const r = rec(raw, path)
  const state = oneOf(r.state, `${path}.state`, RELATED_STATES)
  const resolution = nullable(r.resolution, `${path}.resolution`, (v, p) => oneOf(v, p, RESOLUTIONS))
  const selectedAsin = strOrNull(r.selectedAsin, `${path}.selectedAsin`)
  const choices = r.choices === undefined ? [] : strArr(r.choices, `${path}.choices`)
  const includedCampaigns = r.includedCampaigns === undefined ? [] : arr(r.includedCampaigns, `${path}.includedCampaigns`, parseRelatedCampaign)
  // Consistency: an unresolved scope can never carry related campaigns, and a resolved one names one of its choices.
  if (state === 'resolved') {
    if (selectedAsin === null || !choices.includes(selectedAsin)) {
      throw new ValidationError(`${path}.selectedAsin`, 'one of the choices when state is resolved')
    }
    if (resolution === null) throw new ValidationError(`${path}.resolution`, 'auto or explicit when state is resolved')
  } else if (includedCampaigns.length > 0) {
    throw new ValidationError(`${path}.includedCampaigns`, 'empty unless state is resolved')
  } else if (selectedAsin !== null) {
    throw new ValidationError(`${path}.selectedAsin`, 'null unless state is resolved')
  }
  return {
    state,
    resolution,
    selectedAsin,
    choices,
    includedCampaigns,
    mixedAsinCoverage: nullable(r.mixedAsinCoverage, `${path}.mixedAsinCoverage`, (v, p) => {
      const m = rec(v, p)
      return {
        includedCampaignCount: int(m.includedCampaignCount, `${p}.includedCampaignCount`),
        withOtherAsinsCount: intOrNull(m.withOtherAsinsCount, `${p}.withOtherAsinsCount`),
        unknownCount: int(m.unknownCount, `${p}.unknownCount`),
      }
    }),
    currentCampaignAdvertisesOtherAsins:
      r.currentCampaignAdvertisesOtherAsins === undefined || r.currentCampaignAdvertisesOtherAsins === null
        ? null
        : bool(r.currentCampaignAdvertisesOtherAsins, `${path}.currentCampaignAdvertisesOtherAsins`),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

/** Per-window metrics: `metrics` exists only for `present`; noRecord/uncovered can never carry a value. */
export const parseWindowMetricMap: Parser<WindowMetricMap> = (raw, path) => {
  const r = rec(raw, path)
  const out: WindowMetricMap = {}
  for (const key of TERM_WINDOW_KEYS) {
    if (r[key] === undefined) continue
    const entryPath = `${path}.${key}`
    const entry = rec(r[key], entryPath)
    const state = oneOf(entry.state, `${entryPath}.state`, WINDOW_STATES)
    const present = state === 'present'
    const metricsRaw = entry.metrics
    if (present && (metricsRaw === null || metricsRaw === undefined)) {
      throw new ValidationError(`${entryPath}.metrics`, 'metrics when state is present')
    }
    if (!present && metricsRaw !== null && metricsRaw !== undefined) {
      throw new ValidationError(`${entryPath}.metrics`, 'null unless state is present')
    }
    out[key] = { state, metrics: present ? metrics(metricsRaw, `${entryPath}.metrics`) : null }
  }
  return out
}

const parseWindowsMeta: Parser<Omit<WindowsMeta, 'populationCount'>> = (raw, path) => {
  const r = rec(raw, path)
  const selected = parseDateRange(r.selected, `${path}.selected`)
  const out: Omit<WindowsMeta, 'populationCount'> = {
    timezone: oneOf(r.timezone, `${path}.timezone`, ['Asia/Shanghai'] as const),
    anchorDate: str(r.anchorDate, `${path}.anchorDate`),
    selected,
  }
  for (const key of TERM_WINDOW_KEYS) {
    if (r[key] === undefined) continue
    const range = rec(r[key], `${path}.${key}`)
    out[key] = {
      start: str(range.start, `${path}.${key}.start`),
      end: str(range.end, `${path}.${key}.end`),
      coverage: nullable(range.coverage, `${path}.${key}.coverage`, parseCoverage),
    }
  }
  return out
}

const parseWindowTotalsEntry: Parser<WindowTotalsEntry> = (raw, path) => {
  const r = rec(raw, path)
  const state = oneOf(r.state, `${path}.state`, WINDOW_STATES)
  const entryTotals = nullable(r.totals, `${path}.totals`, totals)
  if (state === 'present' && entryTotals === null) {
    throw new ValidationError(`${path}.totals`, 'totals when state is present')
  }
  if (state !== 'present' && entryTotals !== null) {
    throw new ValidationError(`${path}.totals`, 'null unless state is present')
  }
  const populationCount = intOrNull(r.populationCount, `${path}.populationCount`)
  const withRecordCount = intOrNull(r.withRecordCount, `${path}.withRecordCount`)
  if (populationCount !== null && withRecordCount !== null && withRecordCount > populationCount) {
    throw new ValidationError(`${path}.withRecordCount`, 'not greater than populationCount')
  }
  return { state, totals: entryTotals, withRecordCount, populationCount }
}

export const parseWindowTotals: Parser<WindowTotals> = (raw, path) => {
  const r = rec(raw, path)
  const out: WindowTotals = { selected: r.selected === undefined ? [] : totals(r.selected, `${path}.selected`) }
  for (const key of TERM_WINDOW_KEYS) {
    if (r[key] === undefined) continue
    out[key] = parseWindowTotalsEntry(r[key], `${path}.${key}`)
  }
  return out
}

const parseTermGroup: Parser<TermGroup> = (raw, path) => {
  const r = rec(raw, path)
  return {
    groupKey: str(r.groupKey, `${path}.groupKey`),
    campaignId: str(r.campaignId, `${path}.campaignId`),
    campaignName: strOrNull(r.campaignName, `${path}.campaignName`),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    adGroupName: strOrNull(r.adGroupName, `${path}.adGroupName`),
    relationToCurrent: nullable(r.relationToCurrent, `${path}.relationToCurrent`, (v, p) => oneOf(v, p, RELATIONS)),
    itemCount: intOrNull(r.itemCount, `${path}.itemCount`),
  }
}

const parseTermItem: Parser<TermItem> = (raw, path) => {
  const r = rec(raw, path)
  const kind = oneOf(r.kind, `${path}.kind`, TERM_KINDS)
  const identityMode = r.identityMode === undefined ? undefined : oneOf(r.identityMode, `${path}.identityMode`, IDENTITY_MODES)
  // v1.2: identity fields belong to search terms; a targets row that reports them would be a contract drift.
  if (identityMode !== undefined && kind !== 'searchTerms') {
    throw new ValidationError(`${path}.identityMode`, 'absent on a targets row')
  }
  return {
    itemKey: str(r.itemKey, `${path}.itemKey`),
    kind,
    text: str(r.text, `${path}.text`),
    origin: oneOf(r.origin, `${path}.origin`, ORIGINS),
    sourceFamily: oneOf(r.sourceFamily, `${path}.sourceFamily`, FAMILIES),
    matchType: nullable(r.matchType, `${path}.matchType`, (v, p) => oneOf(v, p, MATCH_TYPES)),
    campaignId: str(r.campaignId, `${path}.campaignId`),
    campaignName: strOrNull(r.campaignName, `${path}.campaignName`),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    adGroupName: strOrNull(r.adGroupName, `${path}.adGroupName`),
    groupKey: str(r.groupKey, `${path}.groupKey`),
    targetId: strOrNull(r.targetId, `${path}.targetId`),
    relationToCurrent: nullable(r.relationToCurrent, `${path}.relationToCurrent`, (v, p) => oneOf(v, p, RELATIONS)),
    metrics: metrics(r.metrics, `${path}.metrics`),
    related: nullable(r.related, `${path}.related`, (v, p) => {
      const rr = rec(v, p)
      return {
        relatedCampaignCount: intOrNull(rr.relatedCampaignCount, `${p}.relatedCampaignCount`),
        relatedMetrics: metrics(rr.relatedMetrics, `${p}.relatedMetrics`),
      }
    }),
    sourceDetail: r.sourceDetail === undefined ? {} : strRecord(r.sourceDetail, `${path}.sourceDetail`),
    ...(identityMode === undefined ? {} : { identityMode }),
    ...(r.normalizedQuery === undefined ? {} : { normalizedQuery: str(r.normalizedQuery, `${path}.normalizedQuery`) }),
    ...(r.memberCount === undefined ? {} : { memberCount: intOrNull(r.memberCount, `${path}.memberCount`) }),
    ...(r.memberFamilies === undefined
      ? {}
      : { memberFamilies: arr(r.memberFamilies, `${path}.memberFamilies`, (v, p) => oneOf(v, p, FAMILIES)) }),
    ...(r.windowMetrics === undefined
      ? {}
      : { windowMetrics: nullable(r.windowMetrics, `${path}.windowMetrics`, parseWindowMetricMap) }),
  }
}

const parseSimMetrics: Parser<SimulationMetrics> = (raw, path) => {
  const r = rec(raw, path)
  return {
    before: parseMetricMap(r.before, `${path}.before`, SIM_METRIC_KEYS),
    removed: nullable(r.removed, `${path}.removed`, (v, p) => parseMetricMap(v, p, SIM_METRIC_KEYS)),
    after: nullable(r.after, `${path}.after`, (v, p) => parseMetricMap(v, p, SIM_METRIC_KEYS)),
  }
}

const parseSimulationResult: Parser<SimulationResult> = (raw, path) => {
  const r = rec(raw, path)
  if (r.mode !== 'what-if') throw new Error(`Invalid response at ${path}.mode: simulation results must be labeled what-if`)
  return {
    mode: 'what-if',
    simulationType: oneOf(r.simulationType, `${path}.simulationType`, SIM_TYPES),
    combined: parseSimMetrics(r.combined, `${path}.combined`),
    groups: arr(r.groups, `${path}.groups`, (v, p) => {
      const g = rec(v, p)
      return {
        groupKey: str(g.groupKey, `${p}.groupKey`),
        campaignId: str(g.campaignId, `${p}.campaignId`),
        campaignName: strOrNull(g.campaignName, `${p}.campaignName`),
        adGroupId: strOrNull(g.adGroupId, `${p}.adGroupId`),
        adGroupName: strOrNull(g.adGroupName, `${p}.adGroupName`),
        matchedItemCount: intOrNull(g.matchedItemCount, `${p}.matchedItemCount`),
        metrics: parseSimMetrics(g.metrics, `${p}.metrics`),
      }
    }),
    matchedSourceCoverage: nullable(r.matchedSourceCoverage, `${path}.matchedSourceCoverage`, parseCoverage),
    deduplication: nullable(r.deduplication, `${path}.deduplication`, (v, p) => {
      const d = rec(v, p)
      return {
        inputCount: int(d.inputCount, `${p}.inputCount`),
        uniqueCount: int(d.uniqueCount, `${p}.uniqueCount`),
        duplicatesRemoved: int(d.duplicatesRemoved, `${p}.duplicatesRemoved`),
      }
    }),
    excludedItems:
      r.excludedItems === undefined
        ? []
        : arr(r.excludedItems, `${path}.excludedItems`, (v, p) => {
            const e = rec(v, p)
            return { itemKey: str(e.itemKey, `${p}.itemKey`), reason: str(e.reason, `${p}.reason`) }
          }),
    warnings: r.warnings === undefined ? [] : strArr(r.warnings, `${path}.warnings`),
    asOf: strOrNull(r.asOf, `${path}.asOf`),
  }
}

// ---------------- Adapter functions ----------------

export function fetchAdsOptions(_params: null, signal: AbortSignal): Promise<AdsOptions> {
  return getJson(endpoints.ads.options, { signal }, (raw) => {
    const r = rec(raw, '$')
    return {
      shops: parseOptionSet(r.shops, '$.shops'),
      sites: parseOptionSet(r.sites, '$.sites'),
      portfolios: parseOptionSet(r.portfolios, '$.portfolios'),
      owners: parseOptionSet(r.owners, '$.owners'),
      campaigns: parseOptionSet(r.campaigns, '$.campaigns'),
      asOf: strOrNull(r.asOf, '$.asOf'),
      adTypes: nullable(r.adTypes, '$.adTypes', (v, p) =>
        arr(v, p, (entry, ep) => {
          const e = rec(entry, ep)
          return {
            adType: oneOf(e.adType, `${ep}.adType`, AD_TYPES),
            available: bool(e.available, `${ep}.available`),
            unavailableReason: strOrNull(e.unavailableReason, `${ep}.unavailableReason`),
          }
        }),
      ),
      businessToday: strOrNull(r.businessToday, '$.businessToday'),
      conversion: capabilityOf(r),
    }
  })
}

export function fetchAdsOverview(scope: AdsScope, signal: AbortSignal): Promise<AdsOverviewResponse> {
  return postJson(endpoints.ads.overview, { body: scope, signal }, (raw) => {
    const response = { ...parseItemEnvelope(raw, parseOverview, echoMatching(scope)), conversion: conversionOf(raw) }
    enforceConversion(response.conversion, scope.displayCurrency, [
      ...(response.item?.totals ?? []).map((line, i) => ({ path: `$.item.totals[${i}].currency`, currency: line.currency })),
      ...(response.item?.trend ?? []).map((series, i) => ({ path: `$.item.trend[${i}].currency`, currency: series.currency })),
    ])
    return response
  })
}

/** Campaign list envelope + the server's conversion statement; a claimed conversion must hold for every row and totals line. */
function parseCampaignList(raw: unknown, req: AdsCampaignListRequest): CampaignListResponse {
  const response: CampaignListResponse = {
    ...parseListEnvelope(raw, parseCampaignRow, echoMatching(req), totals),
    comparisonCohort: parseComparisonCohort(raw),
    conversion: conversionOf(raw),
  }
  enforceConversion(response.conversion, req.displayCurrency, [
    ...response.rows.map((row, i) => ({ path: `$.rows[${i}].identity.currency`, currency: row.identity.currency })),
    ...(response.totals ?? []).map((line, i) => ({ path: `$.totals[${i}].currency`, currency: line.currency })),
  ])
  return response
}

export function fetchCampaigns(req: AdsCampaignListRequest, signal: AbortSignal): Promise<CampaignListResponse> {
  return postJson(endpoints.ads.campaigns, { body: req, signal }, (raw) => parseCampaignList(raw, req))
}

export function fetchCategorySummaries(scope: AdsScope, signal: AbortSignal): Promise<CategorySummaryResponse> {
  return postJson(endpoints.ads.categorySummaries, { body: scope, signal }, (raw) => {
    const response = { ...parseListEnvelope(raw, parseCategorySummary, echoMatching(scope)), conversion: conversionOf(raw) }
    enforceConversion(
      response.conversion,
      scope.displayCurrency,
      response.rows.flatMap((row, i) => row.totals.map((line, j) => ({ path: `$.rows[${i}].totals[${j}].currency`, currency: line.currency }))),
    )
    return response
  })
}

export function fetchCategoryCampaigns(req: AdsCategoryCampaignsRequest, signal: AbortSignal): Promise<CampaignListResponse> {
  return postJson(endpoints.ads.categoryCampaigns(req.category), { body: req, signal }, (raw) => parseCampaignList(raw, req))
}

export function fetchCampaignDetail(address: CampaignDetailAddress, signal: AbortSignal, includeTrend = true): Promise<CampaignDetailResponse> {
  return getJson(
    endpoints.ads.campaignDetail(address.marketId, address.campaignId),
    { query: { startDate: address.startDate, endDate: address.endDate, displayCurrency: address.displayCurrency, includeTrend: includeTrend ? undefined : false }, signal },
    (raw) => {
      const parsed = parseItemEnvelope<CampaignDetail, CampaignDetailAddress>(
        raw,
        (v, p) => {
          const r = rec(v, p)
          return {
            identity: parseCampaignIdentity(r.identity, `${p}.identity`),
            overview: nullable(r.overview, `${p}.overview`, parseOverview),
          }
        },
        echoMatching(address),
      )
      const response: CampaignDetailResponse = { ...parsed, conversion: conversionOf(raw) }
      enforceConversion(response.conversion, address.displayCurrency, totalLines(response.item?.overview?.totals, '$.item.overview.totals'))
      return response
    },
  )
}

export function fetchDetailSubset<K extends DetailSubsetKey>(
  subset: K,
  req: DetailSubsetRequest,
  signal: AbortSignal,
): Promise<DetailSubsetResponse<K>> {
  const { address } = req
  return getJson(
    endpoints.ads.campaignSubset(address.marketId, address.campaignId, subset),
    {
      query: {
        startDate: address.startDate,
        endDate: address.endDate,
        displayCurrency: address.displayCurrency,
        adGroupId: req.adGroupId,
        targetId: req.targetId,
        sortField: req.sort?.field,
        sortDirection: req.sort?.direction,
        page: req.page,
        pageSize: req.pageSize,
      },
      signal,
    },
    (raw) => {
      const response = { ...parseListEnvelope(raw, SUBSET_PARSERS[subset], echoMatching(req), totals), conversion: conversionOf(raw) }
      enforceConversion(response.conversion, address.displayCurrency, totalLines(response.totals))
      return response
    },
  )
}

export function fetchUsageEvidence(address: CampaignDetailAddress, signal: AbortSignal): Promise<UsageEvidenceResponse> {
  return getJson(
    endpoints.ads.usageEvidence(address.marketId, address.campaignId),
    { query: { startDate: address.startDate, endDate: address.endDate }, signal },
    (raw) => parseListEnvelope(raw, parseUsageEvidence, echoMatching(address)),
  )
}

export function fetchKeywordOptions(req: KeywordOptionsRequest, signal: AbortSignal): Promise<OptionSet> {
  return getJson(
    endpoints.ads.keywordOptions,
    { query: { text: req.text, marketId: req.marketId, campaignId: req.campaignId }, signal },
    (raw) => parseOptionSet(raw, '$'),
  )
}

export function fetchTermGroups(req: TermGroupsRequest, signal: AbortSignal): Promise<TermGroupsResponse> {
  // The groups endpoint has no window concept: the server rejects a window request with 400, so a client that asks
  // for one is a programming error and nothing is sent at all.
  if (req.identityMode !== undefined && req.kind !== 'searchTerms') {
    throw new ValidationError('$.request.identityMode', 'search terms only')
  }
  const sentWindows = (req as { windows?: readonly TermWindowKey[] | null }).windows
  if (sentWindows !== undefined && sentWindows !== null && sentWindows.length > 0) {
    throw new ValidationError('$.request.windows', 'not supported on the groups endpoint')
  }
  return postJson(endpoints.ads.termGroups, { body: req, signal }, (raw) => parseTermGroupsResponse(raw, req))
}

/** Groups response: related scope plus the shared ASIN/identity echo rules (no window echo is possible here). */
export function parseTermGroupsResponse(raw: unknown, req: TermGroupsRequest): TermGroupsResponse {
  const base = parseListEnvelope(raw, parseTermGroup, echoMatching(req))
  const r = rec(raw, '$')
  const relatedScope = nullable(r.relatedScope, '$.relatedScope', parseRelatedScope)
  assertTermIdentityEcho(req, base.queryEcho, relatedScope, '$.queryEcho')
  const echoedWindows = (base.queryEcho as unknown as { windows?: readonly TermWindowKey[] | null }).windows
  if ((echoedWindows ?? []).length > 0) {
    throw new ValidationError('$.queryEcho.windows', '[] (groups never requests windows)')
  }
  return { ...base, relatedScope }
}

/**
 * Term items response, including the v1.2 parity fields. `windows.populationCount` is taken from the envelope
 * `count` (the server's full-scope population size), never from the rows on this page.
 */
export function parseTermItemsResponse(raw: unknown, req: TermItemsRequest): TermItemsResponse {
  const base = parseListEnvelope(raw, parseTermItem, echoMatching(req), totals)
  const conversion = conversionOf(raw)
  enforceConversion(conversion, req.displayCurrency, totalLines(base.totals))
  const r = rec(raw, '$')
  const windows = nullable(r.windows, '$.windows', parseWindowsMeta)
  const response: TermItemsResponse = {
    ...base,
    relatedScope: nullable(r.relatedScope, '$.relatedScope', parseRelatedScope),
    windows: windows === null ? null : { ...windows, populationCount: base.count },
    windowTotals: nullable(r.windowTotals, '$.windowTotals', parseWindowTotals),
    conversion,
  }
  assertTermIdentityEcho(req, response.queryEcho, response.relatedScope, '$.queryEcho')
  assertTermWindowsEcho(req, response)
  assertTermWindowsConsistency(req, response)
  return response
}

/**
 * Shared ASIN/identity echo validator for the terms endpoints (groups and items). A requested value must be echoed
 * exactly. The only accepted difference is a single advertised ASIN the server resolved automatically, and only
 * when the related scope reports that same automatic resolution, so it can never be a silent substitution.
 */
function assertTermIdentityEcho(
  requested: { identityMode?: IdentityMode; selectedAsin?: string | null },
  echo: { identityMode?: IdentityMode; selectedAsin?: string | null },
  relatedScope: RelatedScope | null,
  path: string,
): void {
  // Identity mode is only required when the client asks for one (search terms); a server that omits it must not
  // report another one, and targets are always separate.
  if (requested.identityMode !== undefined) {
    if (echo.identityMode !== requested.identityMode) throw new ValidationError(`${path}.identityMode`, requested.identityMode)
  } else if (echo.identityMode !== undefined && echo.identityMode !== null && echo.identityMode !== 'separate') {
    throw new ValidationError(`${path}.identityMode`, 'separate')
  }
  const requestedAsin = requested.selectedAsin ?? null
  const echoedAsin = echo.selectedAsin ?? null
  if (requestedAsin !== null) {
    if (echoedAsin !== requestedAsin) throw new ValidationError(`${path}.selectedAsin`, requestedAsin)
    // The related scope of the same response must name the ASIN that was actually applied.
    if (relatedScope !== null && relatedScope.state === 'resolved' && relatedScope.selectedAsin !== requestedAsin) {
      throw new ValidationError('$.relatedScope.selectedAsin', requestedAsin)
    }
    return
  }
  if (echoedAsin !== null) {
    const autoResolved =
      relatedScope !== null && relatedScope.state === 'resolved' && relatedScope.resolution === 'auto' && relatedScope.selectedAsin === echoedAsin
    if (!autoResolved) throw new ValidationError(`${path}.selectedAsin`, 'the applied ASIN or an automatic resolution')
  }
}

/** The windows echo must be exactly the requested list (order included) and empty when none was requested. */
function assertTermWindowsEcho(req: TermItemsRequest, response: TermItemsResponse): void {
  const requestedWindows: readonly TermWindowKey[] = req.windows ?? []
  const echoedWindows: readonly TermWindowKey[] | undefined | null = response.queryEcho.windows
  if (requestedWindows.length > 0) {
    const echoed = echoedWindows ?? []
    if (echoed.length !== requestedWindows.length || echoed.some((key, index) => key !== requestedWindows[index])) {
      throw new ValidationError('$.queryEcho.windows', `[${requestedWindows.join(',')}]`)
    }
  } else if ((echoedWindows ?? []).length > 0) {
    throw new ValidationError('$.queryEcho.windows', '[]')
  }
}

function sameWindowSet(actual: readonly TermWindowKey[], requested: readonly TermWindowKey[]): boolean {
  if (actual.length !== requested.length) return false
  const left = [...actual].sort().join(',')
  const right = [...requested].sort().join(',')
  return left === right
}

/**
 * Window blocks must describe exactly the requested windows, on the applied period, over the server's population.
 * Nothing is derived from the page rows: a per-window population count must equal the envelope `count`, and a row
 * must carry the same window keys that were requested (never a silently shorter list).
 */
function assertTermWindowsConsistency(req: TermItemsRequest, response: TermItemsResponse): void {
  const requested = [...(req.windows ?? [])]
  if (requested.length === 0) {
    if (response.windows !== null) throw new ValidationError('$.windows', 'absent when no window was requested')
    if (response.windowTotals !== null) throw new ValidationError('$.windowTotals', 'absent when no window was requested')
    for (const [index, row] of response.rows.entries()) {
      if (row.windowMetrics !== undefined && row.windowMetrics !== null) {
        throw new ValidationError(`$.rows[${index}].windowMetrics`, 'absent when no window was requested')
      }
    }
    return
  }
  const meta = response.windows
  if (meta === null) throw new ValidationError('$.windows', 'window metadata when windows are requested')
  const windowTotals = response.windowTotals
  if (windowTotals === null) throw new ValidationError('$.windowTotals', 'window totals when windows are requested')
  const echo = response.queryEcho
  if (meta.selected.start !== (echo.startDate ?? '') || meta.selected.end !== (echo.endDate ?? '')) {
    throw new ValidationError('$.windows.selected', 'the applied period of the echo')
  }
  const metaKeys = TERM_WINDOW_KEYS.filter((key) => meta[key] !== undefined)
  const totalKeys = TERM_WINDOW_KEYS.filter((key) => windowTotals[key] !== undefined)
  if (!sameWindowSet(metaKeys, requested)) {
    throw new ValidationError('$.windows', `only [${requested.join(',')}]`)
  }
  if (!sameWindowSet(totalKeys, requested)) {
    throw new ValidationError('$.windowTotals', `only [${requested.join(',')}]`)
  }
  const population = response.count
  for (const key of requested) {
    const range = meta[key]
    if (range !== undefined && range.start > range.end) throw new ValidationError(`$.windows.${key}`, 'start <= end')
    const entry = windowTotals[key]
    if (entry !== undefined && population !== null && entry.populationCount !== null && entry.populationCount !== population) {
      throw new ValidationError(`$.windowTotals.${key}.populationCount`, 'the envelope count (server population)')
    }
  }
  for (const [index, row] of response.rows.entries()) {
    const rowKeys = row.windowMetrics ? TERM_WINDOW_KEYS.filter((key) => row.windowMetrics?.[key] !== undefined) : []
    if (!sameWindowSet(rowKeys, requested)) {
      throw new ValidationError(`$.rows[${index}].windowMetrics`, `exactly [${requested.join(',')}]`)
    }
  }
}

export function fetchTermItems(req: TermItemsRequest, signal: AbortSignal): Promise<TermItemsResponse> {
  return postJson(endpoints.ads.termItems, { body: req, signal }, (raw) => parseTermItemsResponse(raw, req))
}

/** Advertised ASINs of one campaign in one market (v1.2 Gap 1). Read-only; no substitute is ever produced. */
export function fetchAsinOptions(
  req: { marketId: string; campaignId: string },
  signal: AbortSignal,
): Promise<AsinScopeOptionsResponse> {
  return getJson(
    endpoints.ads.asinOptions,
    { query: { marketId: req.marketId, campaignId: req.campaignId }, signal },
    (raw) => parseAsinOptionsResponse(raw, req),
  )
}

/**
 * ASIN options response. The item and the echo must both name the requested market and campaign: an option list for
 * another campaign is never accepted as this campaign's evidence.
 */
export function parseAsinOptionsResponse(
  raw: unknown,
  req: { marketId: string; campaignId: string },
): AsinScopeOptionsResponse {
  const response = parseItemEnvelope(raw, parseAsinScopeOptions, echoMatching(req))
  const echo = response.queryEcho
  if (echo.marketId !== req.marketId || echo.campaignId !== req.campaignId) {
    throw new ValidationError('$.queryEcho', 'the requested marketId and campaignId')
  }
  if (response.item !== null) {
    if (response.item.marketId !== req.marketId || response.item.campaignId !== req.campaignId) {
      throw new ValidationError('$.item', 'the requested marketId and campaignId')
    }
  }
  return response
}

// ---- Campaign budget usage (v1.2 Gap 3, BIND F-ADV-53) ----
// Every number is server-computed. The parsers check shape, identity and internal consistency (day list, state
// combinations, coverage) and never compute a ratio or carry a budget forward.

const BUDGET_USAGE_STATES = ['ratio', 'zeroBudget', 'missingCost', 'missingBudget', 'missingBoth', 'invalidInput'] as const
const BUDGET_PERIOD_STATES = [...BUDGET_USAGE_STATES, 'noPairedDays'] as const
const BUDGET_METRIC_STATES = ['present', 'missing', 'zero', 'unknown'] as const
/**
 * Days B2 counts as paired: only a day with both operands known and non-negative (a zero budget is paired).
 * A conflicting or negative `invalidInput` day is never paired.
 */
const PAIRED_DAY_STATES: readonly UsageState[] = ['ratio', 'zeroBudget']
const DAY_MS = 86_400_000

function parseIsoDateUtc(value: unknown, path: string): number {
  const text = str(value, path)
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (match === null) throw new ValidationError(path, 'ISO date YYYY-MM-DD')
  const year = Number(match[1])
  const month = Number(match[2]) - 1
  const day = Number(match[3])
  const time = Date.UTC(year, month, day)
  const check = new Date(time)
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month || check.getUTCDate() !== day) {
    throw new ValidationError(path, 'ISO date YYYY-MM-DD')
  }
  return time
}

function isoDateText(time: number): string {
  return new Date(time).toISOString().slice(0, 10)
}

/** A usage value carries a decimal only for `ratio`; every non-ratio state is explicit and null. */
const parseBudgetUsageValue: Parser<{ value: string | null; state: UsageState }> = (raw, path) => {
  const r = rec(raw, path)
  const state = oneOf(r.state, `${path}.state`, BUDGET_USAGE_STATES)
  const value = decOrNull(r.value, `${path}.value`)
  if (state === 'ratio' && value === null) throw new ValidationError(`${path}.value`, 'decimal string when state is ratio')
  if (state !== 'ratio' && value !== null) throw new ValidationError(`${path}.value`, 'null unless state is ratio')
  return { value, state }
}

/** Row-level utilization summary (paired days only). Daily detail is the budget-usage endpoint. */
export const parseUsageSummary: Parser<UsageSummary> = (raw, path) => {
  const r = rec(raw, path)
  const state = oneOf(r.state, `${path}.state`, BUDGET_PERIOD_STATES)
  const ratio = decOrNull(r.ratio, `${path}.ratio`)
  if (state === 'ratio' && ratio === null) throw new ValidationError(`${path}.ratio`, 'decimal string when state is ratio')
  if (state !== 'ratio' && ratio !== null) throw new ValidationError(`${path}.ratio`, 'null unless state is ratio')
  return {
    state,
    ratio,
    sumCost: parseMetricValue(r.sumCost, `${path}.sumCost`),
    sumBudget: parseMetricValue(r.sumBudget, `${path}.sumBudget`),
    pairedDays: int(r.pairedDays, `${path}.pairedDays`),
    expectedDays: int(r.expectedDays, `${path}.expectedDays`),
  }
}

const parseBudgetPeriodUsage: Parser<{ value: string | null; state: PeriodUsageState }> = (raw, path) => {
  const r = rec(raw, path)
  const state = oneOf(r.state, `${path}.state`, BUDGET_PERIOD_STATES)
  const value = decOrNull(r.value, `${path}.value`)
  if (state === 'ratio' && value === null) throw new ValidationError(`${path}.value`, 'decimal string when state is ratio')
  if (state !== 'ratio' && value !== null) throw new ValidationError(`${path}.value`, 'null unless state is ratio')
  return { value, state }
}

function parseBudgetDay(raw: unknown, path: string): BudgetUsageDay {
  const r = rec(raw, path)
  const date = str(r.date, `${path}.date`)
  parseIsoDateUtc(date, `${path}.date`)
  const sourceDate = r.budgetSourceDate
  if (sourceDate !== undefined && sourceDate !== null) parseIsoDateUtc(sourceDate, `${path}.budgetSourceDate`)
  return {
    date,
    cost: parseMetricValue(r.cost, `${path}.cost`),
    budget: parseMetricValue(r.budget, `${path}.budget`),
    budgetSourceDate: sourceDate === undefined ? null : strOrNull(sourceDate, `${path}.budgetSourceDate`),
    usage: parseBudgetUsageValue(r.usage, `${path}.usage`),
  }
}

/**
 * One budget period. The day list is fixed by the period (one entry per calendar day, in order, gaps retained) and the
 * paired count is the days B2 counts (ratio or zero budget). The server's gap lists stay authoritative and are only
 * checked where the day shape proves them: a conflicting day is `invalidInput` with both operands unknown and is named
 * only by `invalidDates`; a negative operand keeps its day in that missing list, so the lists may overlap. Nothing is
 * computed, filled in or extrapolated here.
 */
function parseBudgetPeriod(raw: unknown, path: string): BudgetUsagePeriod {
  const r = rec(raw, path)
  const period = parseDateRange(r.period, `${path}.period`)
  const startTime = parseIsoDateUtc(period.start, `${path}.period.start`)
  const endTime = parseIsoDateUtc(period.end, `${path}.period.end`)
  if (endTime < startTime) throw new ValidationError(`${path}.period`, 'start <= end')
  const expectedDays = int(r.expectedDays, `${path}.expectedDays`)
  if (expectedDays !== (endTime - startTime) / DAY_MS + 1) {
    throw new ValidationError(`${path}.expectedDays`, 'the number of calendar days in the period')
  }
  const pairedDays = int(r.pairedDays, `${path}.pairedDays`)
  if (pairedDays < 0 || pairedDays > expectedDays) throw new ValidationError(`${path}.pairedDays`, 'between 0 and expectedDays')
  const days = arr(r.days, `${path}.days`, parseBudgetDay)
  if (days.length !== expectedDays) throw new ValidationError(`${path}.days`, 'one entry per expected day')
  days.forEach((day, index) => {
    if (day.date !== isoDateText(startTime + index * DAY_MS)) {
      throw new ValidationError(`${path}.days[${index}].date`, 'the date sequence of the period')
    }
  })
  // The server lists are authoritative for display; they are only checked where the response shape proves the rule.
  const conflict = (day: BudgetUsageDay): boolean =>
    day.usage.state === 'invalidInput' && day.cost.state === 'missing' && day.budget.state === 'missing'
  const datesWhere = (predicate: (day: BudgetUsageDay) => boolean): string[] => days.filter(predicate).map((day) => day.date)
  const gapDates = (value: unknown, listPath: string, expected: string[]): string[] => {
    const list = value === undefined ? [] : strArr(value, listPath)
    const sortedExpected = [...expected].sort()
    const sortedActual = [...list].sort()
    if (sortedExpected.length !== sortedActual.length || sortedExpected.some((date, index) => date !== sortedActual[index])) {
      throw new ValidationError(listPath, 'the dates whose day carries that state')
    }
    return list
  }
  // A conflicting day resolves to no operand at all and is named only by invalidDates. A day with one missing operand
  // stays in that missing list even when a negative other operand makes it invalidInput, so the lists may overlap.
  const missingCostDates = gapDates(
    r.missingCostDates,
    `${path}.missingCostDates`,
    datesWhere((day) => day.cost.state === 'missing' && !conflict(day)),
  )
  const missingBudgetDates = gapDates(
    r.missingBudgetDates,
    `${path}.missingBudgetDates`,
    datesWhere((day) => day.budget.state === 'missing' && !conflict(day)),
  )
  // The zero-budget list follows the budget value itself (the metric state is `zero` only for a numeric zero).
  const zeroBudgetDates = gapDates(r.zeroBudgetDates, `${path}.zeroBudgetDates`, datesWhere((day) => day.budget.state === 'zero'))
  const invalidDates = gapDates(r.invalidDates, `${path}.invalidDates`, datesWhere((day) => day.usage.state === 'invalidInput'))
  const paired = days.filter((day) => PAIRED_DAY_STATES.includes(day.usage.state)).length
  if (paired !== pairedDays) throw new ValidationError(`${path}.pairedDays`, 'the days whose spend and budget both exist')
  const usage = parseBudgetPeriodUsage(r.usage, `${path}.usage`)
  if (pairedDays === 0 && usage.state !== 'noPairedDays') throw new ValidationError(`${path}.usage.state`, 'noPairedDays when pairedDays is 0')
  if (pairedDays > 0 && usage.state === 'noPairedDays') throw new ValidationError(`${path}.usage.state`, 'a ratio state when paired days exist')
  return {
    period,
    expectedDays,
    pairedDays,
    missingCostDates,
    missingBudgetDates,
    zeroBudgetDates,
    invalidDates,
    sumCost: parseMetricValue(r.sumCost, `${path}.sumCost`),
    sumBudget: parseMetricValue(r.sumBudget, `${path}.sumBudget`),
    usage,
    days,
  }
}

const parseBudgetUsageItem: Parser<BudgetUsageItem> = (raw, path) => {
  const r = rec(raw, path)
  const current = parseBudgetPeriod(r.current, `${path}.current`)
  const previous = nullable(r.previous, `${path}.previous`, parseBudgetPeriod)
  if (previous !== null) {
    // The previous period is the equal-length range immediately before the current one, aligned by calendar day.
    if (previous.expectedDays !== current.expectedDays) {
      throw new ValidationError(`${path}.previous.expectedDays`, 'the same length as the current period')
    }
    const previousEnd = parseIsoDateUtc(previous.period.end, `${path}.previous.period.end`)
    const currentStart = parseIsoDateUtc(current.period.start, `${path}.current.period.start`)
    if (previousEnd + DAY_MS !== currentStart) {
      throw new ValidationError(`${path}.previous.period`, 'the period immediately before the current one')
    }
  }
  const inputCurrency = r.inputCurrency === undefined ? null : strOrNull(r.inputCurrency, `${path}.inputCurrency`)
  const last = rec(r.lastKnownDailyBudget, `${path}.lastKnownDailyBudget`)
  const lastState = oneOf(last.state, `${path}.lastKnownDailyBudget.state`, BUDGET_METRIC_STATES)
  const lastValue = decOrNull(last.value, `${path}.lastKnownDailyBudget.value`)
  if ((lastState === 'present' || lastState === 'zero') !== (lastValue !== null)) {
    throw new ValidationError(`${path}.lastKnownDailyBudget`, 'a value exactly when the state is present or zero')
  }
  return {
    inputCurrency,
    marketId: str(r.marketId, `${path}.marketId`),
    campaignId: str(r.campaignId, `${path}.campaignId`),
    currency: strOrNull(r.currency, `${path}.currency`),
    timezone: oneOf(r.timezone, `${path}.timezone`, ['Asia/Shanghai'] as const),
    current,
    previous,
    periodUsageComparison: nullable(r.periodUsageComparison, `${path}.periodUsageComparison`, parseComparisonValue),
    // The last known daily budget is a separate reference metric; it may predate both periods and never feeds usage.
    lastKnownDailyBudget: {
      value: lastValue,
      state: lastState,
      asOfDate: strOrNull(last.asOfDate, `${path}.lastKnownDailyBudget.asOfDate`),
    },
  }
}

/**
 * Budget usage response. The item and echo must answer the exact market, campaign and dates that were requested;
 * the applied period of the item must agree with the echo. Nothing is recomputed or substituted.
 */
export function parseBudgetUsageResponse(raw: unknown, req: BudgetUsageQuery): BudgetUsageResponse {
  const envelope = rec(raw, '$')
  const echo = rec(envelope.queryEcho, '$.queryEcho')
  const parsed = parseItemEnvelope<BudgetUsageItem, BudgetUsageQuery>(
    raw,
    parseBudgetUsageItem,
    echoMatching({ startDate: req.startDate, endDate: req.endDate, comparison: req.comparison }) as Parser<BudgetUsageQuery>,
  )
  const response: BudgetUsageResponse = { ...parsed, conversion: conversionOf(raw) }
  // Utilization is a ratio of two amounts in the same currency; a claimed conversion must show the converted currency.
  enforceConversion(response.conversion, req.displayCurrency, response.item ? [{ path: '$.item.currency', currency: response.item.currency }] : [])
  if (strOrNull(echo.startDate, '$.queryEcho.startDate') !== req.startDate) {
    throw new ValidationError('$.queryEcho.startDate', req.startDate)
  }
  if (strOrNull(echo.endDate, '$.queryEcho.endDate') !== req.endDate) {
    throw new ValidationError('$.queryEcho.endDate', req.endDate)
  }
  if (echo.comparison !== req.comparison) throw new ValidationError('$.queryEcho.comparison', String(req.comparison))
  // B2 always echoes the path identity, so it must name exactly the requested market and campaign.
  if (str(echo.marketId, '$.queryEcho.marketId') !== req.marketId) throw new ValidationError('$.queryEcho.marketId', req.marketId)
  if (str(echo.campaignId, '$.queryEcho.campaignId') !== req.campaignId) {
    throw new ValidationError('$.queryEcho.campaignId', req.campaignId)
  }
  const item = response.item
  if (item !== null) {
    if (item.marketId !== req.marketId || item.campaignId !== req.campaignId) {
      throw new ValidationError('$.item', 'the requested marketId and campaignId')
    }
    if (item.current.period.start !== req.startDate || item.current.period.end !== req.endDate) {
      throw new ValidationError('$.item.current.period', 'the requested dates')
    }
    // A requested comparison either returns the aligned previous period or is rejected before a 200; a 200 always
    // carries both the previous period and the comparison, and without a comparison both are null.
    if (req.comparison) {
      if (item.previous === null) throw new ValidationError('$.item.previous', 'the aligned previous period')
      if (item.periodUsageComparison === null) throw new ValidationError('$.item.periodUsageComparison', 'the comparison')
    } else if (item.previous !== null || item.periodUsageComparison !== null) {
      throw new ValidationError('$.item.previous', 'null when no comparison was requested')
    }
  }
  return response
}

/** Campaign budget usage of one durable detail address (v1.2 Gap 3). Read-only. */
export function fetchBudgetUsage(req: BudgetUsageQuery, signal: AbortSignal): Promise<BudgetUsageResponse> {
  return getJson(
    endpoints.ads.budgetUsage(req.marketId, req.campaignId),
    { query: { startDate: req.startDate, endDate: req.endDate, comparison: req.comparison, displayCurrency: req.displayCurrency }, signal },
    (raw) => parseBudgetUsageResponse(raw, req),
  )
}

/** Read-only what-if. Never mutates bids, budgets, keywords, negatives or ads (AC-ADV-46). */
export function runSimulation(req: SimulationRequest, signal: AbortSignal): Promise<SimulationResponse> {
  return postJson(endpoints.ads.simulation(req.simulationType), { body: req, signal }, (raw) =>
    parseSimulationResponse(raw, req),
  )
}

/**
 * Parses a what-if response. Besides the shape, it enforces that the result is labeled "what-if" (in the item
 * parser) and that it answers the simulation type that was requested, so a result can never be attributed to
 * a different estimate than the one the user asked for.
 */
export function parseSimulationResponse(raw: unknown, req: SimulationRequest): SimulationResponse {
  const response = parseItemEnvelope(raw, parseSimulationResult, echoMatching(req))
  if (response.item !== null && response.item.simulationType !== req.simulationType) {
    throw new Error(
      `Invalid response at $.item.simulationType: expected ${req.simulationType} but received ${response.item.simulationType}`,
    )
  }
  return response
}
