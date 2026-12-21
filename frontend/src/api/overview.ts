// Overview adapter (docs/OVERVIEW_CONTRACT.md). Sales, categories, marketplaces and the two stock positions come from
// POST /api/overview/query; advertising reuses the existing advertising overview call with a scope derived from the
// Overview query (contract section 9). No mock or fallback data: a response that breaks the contract is rejected as invalid.
import type { AdTypeFilter, AdsOverviewResponse, AdsScope } from '../types/advertising'
import type { MetricMap } from '../types/common'
import {
  DOMESTIC_BALANCE_KEYS,
  FBA_BALANCE_KEYS,
  OVERVIEW_BUCKET_METRIC_KEYS,
  OVERVIEW_METRIC_KEYS,
  type CategoryBucketKind,
  type MarketBucketKind,
  type OverviewBlockState,
  type OverviewBucket,
  type OverviewCategories,
  type OverviewContributionLine,
  type OverviewInventory,
  type OverviewItem,
  type OverviewMarketplaces,
  type OverviewQuery,
  type OverviewResponse,
  type OverviewSales,
  type OverviewStockBucket,
  type OverviewStockPosition,
  type OverviewStockState,
  type OverviewStockUnit,
  type OverviewTotalsLine,
  type OverviewTrendPoint,
  type OverviewTrendSeries,
  type OverviewUnitState,
  type StockBucketKind,
} from '../types/overview'
import { fetchAdsOverview } from './advertising'
import { conversionOf, enforceConversion } from './conversion'
import { endpoints } from './endpoints'
import { postJson } from './http'
import {
  arr,
  bool,
  echoMatching,
  int,
  intOrNull,
  oneOf,
  parseItemEnvelope,
  parseMetricMap,
  rec,
  str,
  strOrNull,
  type Parser,
} from './validate'

const BLOCK_STATES: readonly OverviewBlockState[] = ['available', 'partial', 'empty', 'unavailable']
const STOCK_STATES: readonly OverviewStockState[] = ['available', 'empty', 'unavailable']
const UNIT_STATES: readonly OverviewUnitState[] = ['single', 'mixed', 'missing']
const CATEGORY_KINDS: readonly CategoryBucketKind[] = ['category', 'unclassified', 'ambiguous']
const MARKET_KINDS: readonly MarketBucketKind[] = ['market', 'unknown']
const STOCK_KINDS: readonly StockBucketKind[] = ['category', 'unclassified']

const SOURCE_SALES = { source: 'salesAnalysis', sourceId: '072', dimension: 'asin' } as const
const SOURCE_FBA = 'mart.fba_inventory_current'
const SOURCE_DOMESTIC = 'mart.domestic_inventory_current'

/** Absent lists are read as empty; a present non-array is still invalid. */
function listOf<T>(value: unknown, path: string, item: Parser<T>): T[] {
  return value === undefined || value === null ? [] : arr(value, path, item)
}

/** A block that has nothing published may send no metrics at all (absent, null or an empty list). */
function looseMetrics<K extends string>(raw: unknown, path: string, keys: readonly K[]): MetricMap<K> {
  if (raw === undefined || raw === null) return {}
  if (Array.isArray(raw) && raw.length === 0) return {}
  return parseMetricMap(raw, path, keys)
}

function unitStateOrNull(value: unknown, path: string): OverviewUnitState | null {
  return value === undefined || value === null ? null : oneOf(value, path, UNIT_STATES)
}

// ---- item.sales ----

const parseTotalsLine: Parser<OverviewTotalsLine> = (raw, path) => {
  const r = rec(raw, path)
  return {
    currency: strOrNull(r.currency, `${path}.currency`),
    metrics: parseMetricMap(r.metrics, `${path}.metrics`, OVERVIEW_METRIC_KEYS),
  }
}

const parseTrendPoint: Parser<OverviewTrendPoint> = (raw, path) => {
  const r = rec(raw, path)
  return {
    date: str(r.date, `${path}.date`),
    metrics: parseMetricMap(r.metrics, `${path}.metrics`, OVERVIEW_METRIC_KEYS),
  }
}

const parseTrendSeries: Parser<OverviewTrendSeries> = (raw, path) => {
  const r = rec(raw, path)
  return {
    currency: strOrNull(r.currency, `${path}.currency`),
    points: listOf(r.points, `${path}.points`, parseTrendPoint),
  }
}

const parseSales: Parser<OverviewSales> = (raw, path) => {
  const r = rec(raw, path)
  return {
    source: str(r.source, `${path}.source`),
    sourceId: str(r.sourceId, `${path}.sourceId`),
    dimension: str(r.dimension, `${path}.dimension`),
    view: str(r.view, `${path}.view`),
    state: oneOf(r.state, `${path}.state`, BLOCK_STATES),
    asOf: strOrNull(r.asOf, `${path}.asOf`),
    totals: listOf(r.totals, `${path}.totals`, parseTotalsLine),
    trend: listOf(r.trend, `${path}.trend`, parseTrendSeries),
  }
}

// ---- item.categories / item.marketplaces ----

function bucketParser<Kind extends string>(kinds: readonly Kind[]): Parser<OverviewBucket<Kind>> {
  return (raw, path) => {
    const r = rec(raw, path)
    return {
      key: str(r.key, `${path}.key`),
      kind: oneOf(r.kind, `${path}.kind`, kinds),
      label: strOrNull(r.label, `${path}.label`),
      factRows: int(r.factRows, `${path}.factRows`),
      metrics: parseMetricMap(r.metrics, `${path}.metrics`, OVERVIEW_BUCKET_METRIC_KEYS),
    }
  }
}

function lineParser<Kind extends string>(kinds: readonly Kind[]): Parser<OverviewContributionLine<Kind>> {
  const bucket = bucketParser(kinds)
  return (raw, path) => {
    const r = rec(raw, path)
    const totals = rec(r.totals, `${path}.totals`)
    return {
      currency: strOrNull(r.currency, `${path}.currency`),
      buckets: listOf(r.buckets, `${path}.buckets`, bucket),
      totals: parseMetricMap(totals.metrics, `${path}.totals.metrics`, OVERVIEW_METRIC_KEYS),
    }
  }
}

const parseCategoryLine = lineParser(CATEGORY_KINDS)
const parseMarketLine = lineParser(MARKET_KINDS)

const parseCategories: Parser<OverviewCategories> = (raw, path) => {
  const r = rec(raw, path)
  return {
    basis: str(r.basis, `${path}.basis`),
    state: oneOf(r.state, `${path}.state`, BLOCK_STATES),
    unclassifiedReasonCode: strOrNull(r.unclassifiedReasonCode, `${path}.unclassifiedReasonCode`),
    ambiguousReasonCode: strOrNull(r.ambiguousReasonCode, `${path}.ambiguousReasonCode`),
    lines: listOf(r.lines, `${path}.lines`, parseCategoryLine),
  }
}

const parseMarketplaces: Parser<OverviewMarketplaces> = (raw, path) => {
  const r = rec(raw, path)
  return {
    basis: str(r.basis, `${path}.basis`),
    state: oneOf(r.state, `${path}.state`, BLOCK_STATES),
    unknownReasonCode: strOrNull(r.unknownReasonCode, `${path}.unknownReasonCode`),
    lines: listOf(r.lines, `${path}.lines`, parseMarketLine),
  }
}

// ---- item.inventory ----

function stockBucketParser<K extends string>(keys: readonly K[]): Parser<OverviewStockBucket<K>> {
  return (raw, path) => {
    const r = rec(raw, path)
    return {
      key: str(r.key, `${path}.key`),
      kind: oneOf(r.kind, `${path}.kind`, STOCK_KINDS),
      label: strOrNull(r.label, `${path}.label`),
      rows: intOrNull(r.rows, `${path}.rows`),
      unitState: unitStateOrNull(r.unitState, `${path}.unitState`),
      unitReasonCode: strOrNull(r.unitReasonCode, `${path}.unitReasonCode`),
      unitVariants: intOrNull(r.unitVariants, `${path}.unitVariants`),
      metrics: looseMetrics(r.metrics, `${path}.metrics`, keys),
    }
  }
}

function stockUnitParser<K extends string>(keys: readonly K[]): Parser<OverviewStockUnit<K>> {
  return (raw, path) => {
    const r = rec(raw, path)
    return {
      unit: strOrNull(r.unit, `${path}.unit`),
      unitState: unitStateOrNull(r.unitState, `${path}.unitState`),
      rows: intOrNull(r.rows, `${path}.rows`),
      totals: looseMetrics(r.totals, `${path}.totals`, keys),
    }
  }
}

function stockParser<K extends string>(keys: readonly K[]): Parser<OverviewStockPosition<K>> {
  const bucket = stockBucketParser(keys)
  const unitBucket = stockUnitParser(keys)
  return (raw, path) => {
    const r = rec(raw, path)
    return {
      source: str(r.source, `${path}.source`),
      dataset: str(r.dataset, `${path}.dataset`),
      snapshot: str(r.snapshot, `${path}.snapshot`),
      state: oneOf(r.state, `${path}.state`, STOCK_STATES),
      asOf: strOrNull(r.asOf, `${path}.asOf`),
      rows: intOrNull(r.rows, `${path}.rows`),
      unitState: unitStateOrNull(r.unitState, `${path}.unitState`),
      unitReasonCode: strOrNull(r.unitReasonCode, `${path}.unitReasonCode`),
      unitVariants: intOrNull(r.unitVariants, `${path}.unitVariants`),
      totals: looseMetrics(r.totals, `${path}.totals`, keys),
      byCategory: listOf(r.byCategory, `${path}.byCategory`, bucket),
      byUnit: listOf(r.byUnit, `${path}.byUnit`, unitBucket),
    }
  }
}

const parseFba = stockParser(FBA_BALANCE_KEYS)
const parseDomestic = stockParser(DOMESTIC_BALANCE_KEYS)

const parseInventory: Parser<OverviewInventory> = (raw, path) => {
  const r = rec(raw, path)
  return {
    dateScopeApplied: bool(r.dateScopeApplied, `${path}.dateScopeApplied`),
    marketplaceScopeApplied: bool(r.marketplaceScopeApplied, `${path}.marketplaceScopeApplied`),
    scopeReasonCode: strOrNull(r.scopeReasonCode, `${path}.scopeReasonCode`),
    fba: parseFba(r.fba, `${path}.fba`),
    domestic: parseDomestic(r.domestic, `${path}.domestic`),
  }
}

const parseItem: Parser<OverviewItem> = (raw, path) => {
  const r = rec(raw, path)
  return {
    sales: parseSales(r.sales, `${path}.sales`),
    categories: parseCategories(r.categories, `${path}.categories`),
    marketplaces: parseMarketplaces(r.marketplaces, `${path}.marketplaces`),
    inventory: parseInventory(r.inventory, `${path}.inventory`),
  }
}

/**
 * Parses an Overview response and enforces the source integrity the contract fixes: the sales block must be the 072 ASIN
 * source, the two stock positions must be the two named snapshots (never swapped), and a claimed currency conversion must
 * hold for every money line.
 */
export function parseOverviewResponse(raw: unknown, query: OverviewQuery): OverviewResponse {
  const envelope = parseItemEnvelope(raw, parseItem, echoMatching(query))
  const response: OverviewResponse = { ...envelope, conversion: conversionOf(raw) }
  if (response.source !== 'overview') {
    throw new Error(`Invalid response at $.source: expected overview but received ${response.source}`)
  }
  const item = response.item
  if (item === null) throw new Error('Invalid response at $.item: expected object')
  const { sales, categories, marketplaces, inventory } = item
  if (sales.source !== SOURCE_SALES.source || sales.sourceId !== SOURCE_SALES.sourceId || sales.dimension !== SOURCE_SALES.dimension) {
    throw new Error('Invalid response at $.item.sales: expected source salesAnalysis (072, dimension asin)')
  }
  if (inventory.fba.source !== SOURCE_FBA) {
    throw new Error(`Invalid response at $.item.inventory.fba.source: expected ${SOURCE_FBA}`)
  }
  if (inventory.domestic.source !== SOURCE_DOMESTIC) {
    throw new Error(`Invalid response at $.item.inventory.domestic.source: expected ${SOURCE_DOMESTIC}`)
  }
  enforceConversion(response.conversion, query.displayCurrency, [
    ...sales.totals.map((line, i) => ({ path: `$.item.sales.totals[${i}].currency`, currency: line.currency })),
    ...sales.trend.map((series, i) => ({ path: `$.item.sales.trend[${i}].currency`, currency: series.currency })),
    ...categories.lines.map((line, i) => ({ path: `$.item.categories.lines[${i}].currency`, currency: line.currency })),
    ...marketplaces.lines.map((line, i) => ({ path: `$.item.marketplaces.lines[${i}].currency`, currency: line.currency })),
  ])
  return response
}

export function fetchOverview(query: OverviewQuery, signal: AbortSignal): Promise<OverviewResponse> {
  return postJson(endpoints.overview.query, { body: query, signal }, (raw) => parseOverviewResponse(raw, query))
}

// ---- advertising (reuse, contract section 9) ----

export interface OverviewAdsRequest {
  query: OverviewQuery
  adType: AdTypeFilter
}

/** Advertising scope derived from the Overview scope: same period, same marketplaces, same requested currency. */
export function adsScopeFor(request: OverviewAdsRequest): AdsScope {
  const { query, adType } = request
  return {
    displayCurrency: query.displayCurrency,
    adType,
    campaignState: 'all',
    targetingMode: 'all',
    preset: query.preset,
    startDate: query.startDate,
    endDate: query.endDate,
    shopIds: [],
    siteIds: [...query.siteIds],
    campaignText: '',
    campaignIds: [],
    portfolioIds: [],
    ownerIds: [],
    asinText: '',
    skuText: '',
    comparisonEnabled: false,
  }
}

export function fetchOverviewAds(request: OverviewAdsRequest, signal: AbortSignal): Promise<AdsOverviewResponse> {
  return fetchAdsOverview(adsScopeFor(request), signal)
}
