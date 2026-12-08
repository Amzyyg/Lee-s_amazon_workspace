// Advertising workflow adapter (legacy-parity endpoints, see API_REQUESTS.md).
// Parsers check shape and internal consistency only. They never compute, normalize or substitute a value:
// an absent optional block stays null / unknown, and a window without a record can never become zero.
import { CAMPAIGN_METRIC_KEYS, parseRelatedScope, SIM_METRIC_KEYS } from './advertising'
import { conversionOf, enforceConversion, totalLines } from './conversion'
import { endpoints } from './endpoints'
import { getJson, postJson, type QueryParams } from './http'
import {
  arr,
  bool,
  int,
  intOrNull,
  nullable,
  oneOf,
  parseCoverage,
  parseCurrencyTotals,
  parseItemEnvelope,
  parseListEnvelope,
  parseMetricMap,
  rec,
  str,
  strArr,
  strOrNull,
  ValidationError,
  type Parser,
} from './validate'
import type { AdsScope, CampaignTotals } from '../types/advertising'
import {
  ADDITIVE_KEYS,
  MATCH_KINDS,
  PRESENCE_KINDS,
  TERM_WINDOW_IDS,
  WINDOW_METRIC_KEYS,
  type AdGroupReportRow,
  type AdTypeSection,
  type AggregateTarget,
  type CampaignSimulationRequest,
  type CampaignSimulationResponse,
  type CampaignSimulationResult,
  type CategorySection,
  type DeliveryState,
  type GlobalCampaign,
  type GlobalDetail,
  type GlobalItem,
  type GlobalRequest,
  type GlobalResponse,
  type GlobalTerm,
  type KeywordPickRequest,
  type KeywordPickResponse,
  type KeywordPickRow,
  type MatchGroup,
  type MatchKind,
  type PlacementReportRow,
  type Presence,
  type ReportKind,
  type ReportRequest,
  type ReportResponse,
  type ReportRowMap,
  type ReportScopeEcho,
  type SectionsItem,
  type SectionsResponse,
  type SimBlock,
  type SimGroupResult,
  type SourceLatest,
  type Spelling,
  type TargetReportRow,
  type TermAggregateRow,
  type TermDetailRow,
  type TermReportRow,
  type WindowCell,
  type WindowCells,
  type WindowPeriod,
  type WindowsItem,
  type WindowsRequest,
  type WindowsResponse,
} from '../types/adsWorkflow'


const FAMILIES = ['keyword', 'productTarget'] as const
const DELIVERY_STATES = ['enabled', 'paused', 'archived', 'unknown'] as const
const DELIVERY_LEVELS = ['campaign', 'adGroupProduct', 'keyword', 'target'] as const
const SECTION_STATUS = ['connected', 'notConnected', 'excluded'] as const
const AD_TYPES = ['SP', 'SB', 'SD'] as const
const CATEGORIES = ['automatic', 'broad', 'phrase', 'exact', 'mixed', 'unclassified'] as const
const SHARE_KEYS = ['costShare', 'clicksShare', 'ordersShare'] as const
const WINDOW_STATES = ['present', 'noRecord', 'uncovered'] as const
const WINDOW_COVERAGE = ['complete', 'partial', 'unavailable'] as const
const GLOBAL_STATUS = ['enabled', 'unknown'] as const

/** Echo of the new GET endpoints is provenance only; the request itself is the applied query. */
const looseEcho: Parser<Record<string, unknown>> = (raw, path) => rec(raw, path)

const metrics = (raw: unknown, path: string) => parseMetricMap(raw, path, CAMPAIGN_METRIC_KEYS)
const totals: Parser<CampaignTotals> = (raw, path) => parseCurrencyTotals(raw, path, CAMPAIGN_METRIC_KEYS)

function rowId(r: Record<string, unknown>, path: string): string {
  return r.rowId === undefined || r.rowId === null ? path : str(r.rowId, `${path}.rowId`)
}

function matchKind(value: unknown, path: string): MatchKind {
  return value === undefined || value === null ? 'unknown' : oneOf(value, path, MATCH_KINDS)
}

const parseDelivery: Parser<DeliveryState> = (raw, path) => {
  // An absent block is honestly "unknown"; it is never presented as enabled.
  if (raw === undefined || raw === null) return { state: 'unknown', reason: null, evidence: [] }
  const r = rec(raw, path)
  return {
    state: oneOf(r.state, `${path}.state`, DELIVERY_STATES),
    reason: strOrNull(r.reason, `${path}.reason`),
    evidence:
      r.evidence === undefined || r.evidence === null
        ? []
        : arr(r.evidence, `${path}.evidence`, (v, p) => {
            const e = rec(v, p)
            return {
              level: oneOf(e.level, `${p}.level`, DELIVERY_LEVELS),
              raw: strOrNull(e.raw, `${p}.raw`),
              businessDate: strOrNull(e.businessDate, `${p}.businessDate`),
              observedAt: strOrNull(e.observedAt, `${p}.observedAt`),
            }
          }),
  }
}

// ---------------- sections ----------------

const parseShare = (raw: unknown, path: string) =>
  raw === undefined || raw === null ? null : parseMetricMap(raw, path, SHARE_KEYS)

const parseCategorySection: Parser<CategorySection> = (raw, path) => {
  const r = rec(raw, path)
  return {
    category: oneOf(r.category, `${path}.category`, CATEGORIES),
    campaignCount: intOrNull(r.campaignCount, `${path}.campaignCount`),
    totals: r.totals === undefined ? [] : totals(r.totals, `${path}.totals`),
    share: parseShare(r.share, `${path}.share`),
  }
}

const parseAdTypeSection: Parser<AdTypeSection> = (raw, path) => {
  const r = rec(raw, path)
  return {
    adType: oneOf(r.adType, `${path}.adType`, AD_TYPES),
    status: oneOf(r.status, `${path}.status`, SECTION_STATUS),
    reason: strOrNull(r.reason, `${path}.reason`),
    campaignCount: intOrNull(r.campaignCount, `${path}.campaignCount`),
    totals: r.totals === undefined ? [] : totals(r.totals, `${path}.totals`),
    share: parseShare(r.share, `${path}.share`),
    categories: r.categories === undefined ? [] : arr(r.categories, `${path}.categories`, parseCategorySection),
  }
}

export function fetchSections(scope: AdsScope, signal: AbortSignal): Promise<SectionsResponse> {
  return postJson(endpoints.ads.sections, { body: scope, signal }, (raw) => {
    const parsed = parseItemEnvelope<SectionsItem, Record<string, unknown>>(
      raw,
      (v, p) => {
        const r = rec(v, p)
        const overall = rec(r.overall, `${p}.overall`)
        return {
          overall: {
            campaignCount: intOrNull(overall.campaignCount, `${p}.overall.campaignCount`),
            totals: overall.totals === undefined ? [] : totals(overall.totals, `${p}.overall.totals`),
          },
          sections: arr(r.sections, `${p}.sections`, parseAdTypeSection),
        }
      },
      looseEcho,
    )
    const response: SectionsResponse = { ...parsed, conversion: conversionOf(raw) }
    enforceConversion(
      response.conversion,
      scope.displayCurrency,
      (response.item?.overall.totals ?? []).map((line, i) => ({ path: `$.item.overall.totals[${i}].currency`, currency: line.currency })),
    )
    return response
  })
}

// ---------------- detail reports ----------------

const parseAdGroupRow: Parser<AdGroupReportRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    rowId: rowId(r, path),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    name: strOrNull(r.name, `${path}.name`),
    delivery: parseDelivery(r.delivery, `${path}.delivery`),
    metrics: metrics(r.metrics, `${path}.metrics`),
  }
}

const parseTargetRow: Parser<TargetReportRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    rowId: rowId(r, path),
    targetFamily: oneOf(r.targetFamily, `${path}.targetFamily`, FAMILIES),
    targetId: strOrNull(r.targetId, `${path}.targetId`),
    text: strOrNull(r.text, `${path}.text`),
    matchKind: matchKind(r.matchKind, `${path}.matchKind`),
    matchType: strOrNull(r.matchType, `${path}.matchType`),
    matchLabel: strOrNull(r.matchLabel, `${path}.matchLabel`),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    adGroupName: strOrNull(r.adGroupName, `${path}.adGroupName`),
    bid: strOrNull(r.bid, `${path}.bid`),
    delivery: parseDelivery(r.delivery, `${path}.delivery`),
    metrics: metrics(r.metrics, `${path}.metrics`),
  }
}

const parsePlacementRow: Parser<PlacementReportRow> = (raw, path) => {
  const r = rec(raw, path)
  const bid = r.bidAdjustment === undefined || r.bidAdjustment === null ? null : rec(r.bidAdjustment, `${path}.bidAdjustment`)
  return {
    rowId: rowId(r, path),
    placement: strOrNull(r.placement, `${path}.placement`),
    bidAdjustment: { text: bid ? strOrNull(bid.text, `${path}.bidAdjustment.text`) : null, raw: bid ? strOrNull(bid.raw, `${path}.bidAdjustment.raw`) : null },
    metrics: metrics(r.metrics, `${path}.metrics`),
  }
}

const parseAdditive = (raw: unknown, path: string) => parseMetricMap(raw, path, ADDITIVE_KEYS)

const parseSpelling: Parser<Spelling> = (raw, path) => {
  const r = rec(raw, path)
  return {
    query: str(r.query, `${path}.query`),
    additive: parseAdditive(r.additive, `${path}.additive`),
    groups: arr(r.groups, `${path}.groups`, (v, p) => {
      const g = rec(v, p)
      return {
        adGroupId: strOrNull(g.adGroupId, `${p}.adGroupId`),
        adGroupName: strOrNull(g.adGroupName, `${p}.adGroupName`),
        additive: parseAdditive(g.additive, `${p}.additive`),
      }
    }),
  }
}

const parseAggregateTarget: Parser<AggregateTarget> = (raw, path) => {
  const r = rec(raw, path)
  return {
    sourceFamily: oneOf(r.sourceFamily, `${path}.sourceFamily`, FAMILIES),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    adGroupName: strOrNull(r.adGroupName, `${path}.adGroupName`),
    targetId: strOrNull(r.targetId, `${path}.targetId`),
    text: strOrNull(r.text, `${path}.text`),
    matchType: strOrNull(r.matchType, `${path}.matchType`),
    matchLabel: strOrNull(r.matchLabel, `${path}.matchLabel`),
    matchKind: matchKind(r.matchKind, `${path}.matchKind`),
  }
}

const parseTermRow: Parser<TermReportRow> = (raw, path) => {
  const r = rec(raw, path)
  const kind = oneOf(r.rowKind, `${path}.rowKind`, ['detail', 'aggregate'] as const)
  if (kind === 'detail') {
    const row: TermDetailRow = {
      rowKind: 'detail',
      rowId: rowId(r, path),
      stKey: str(r.stKey, `${path}.stKey`),
      searchTerm: strOrNull(r.searchTerm, `${path}.searchTerm`),
      sourceFamily: oneOf(r.sourceFamily, `${path}.sourceFamily`, FAMILIES),
      targetId: strOrNull(r.targetId, `${path}.targetId`),
      targetText: strOrNull(r.targetText, `${path}.targetText`),
      matchKind: matchKind(r.matchKind, `${path}.matchKind`),
      matchType: strOrNull(r.matchType, `${path}.matchType`),
      matchLabel: strOrNull(r.matchLabel, `${path}.matchLabel`),
      adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
      adGroupName: strOrNull(r.adGroupName, `${path}.adGroupName`),
      metadataDate: strOrNull(r.metadataDate, `${path}.metadataDate`),
      metrics: metrics(r.metrics, `${path}.metrics`),
    }
    return row
  }
  const row: TermAggregateRow = {
    rowKind: 'aggregate',
    rowId: rowId(r, path),
    stKey: str(r.stKey, `${path}.stKey`),
    aggregateKey: str(r.aggregateKey, `${path}.aggregateKey`),
    displayQuery: str(r.displayQuery, `${path}.displayQuery`),
    matchKind: matchKind(r.matchKind, `${path}.matchKind`),
    recordCount: int(r.recordCount, `${path}.recordCount`),
    sources: r.sources === undefined ? [] : strArr(r.sources, `${path}.sources`),
    spellings: arr(r.spellings, `${path}.spellings`, parseSpelling),
    groups: arr(r.groups, `${path}.groups`, (v, p) => {
      const g = rec(v, p)
      return { adGroupId: strOrNull(g.adGroupId, `${p}.adGroupId`), adGroupName: strOrNull(g.adGroupName, `${p}.adGroupName`) }
    }),
    targets: arr(r.targets, `${path}.targets`, parseAggregateTarget),
    metrics: metrics(r.metrics, `${path}.metrics`),
  }
  return row
}

const REPORT_PARSERS: { [K in ReportKind]: Parser<ReportRowMap[K]> } = {
  adGroups: parseAdGroupRow,
  targets: parseTargetRow,
  searchTerms: parseTermRow,
  placements: parsePlacementRow,
}

function parseScope(raw: unknown): ReportScopeEcho | null {
  const r = rec(raw, '$')
  return nullable(r.scope, '$.scope', (v, p) => {
    const s = rec(v, p)
    return {
      adGroupId: strOrNull(s.adGroupId, `${p}.adGroupId`),
      adGroupName: strOrNull(s.adGroupName, `${p}.adGroupName`),
      targetFamily: s.targetFamily === undefined || s.targetFamily === null ? null : oneOf(s.targetFamily, `${p}.targetFamily`, FAMILIES),
      targetId: strOrNull(s.targetId, `${p}.targetId`),
      targetLabel: strOrNull(s.targetLabel, `${p}.targetLabel`),
      matched: bool(s.matched, `${p}.matched`),
    }
  })
}

function parseSourcesLatest(raw: unknown): SourceLatest[] {
  const r = rec(raw, '$')
  if (r.coverage === undefined || r.coverage === null) return []
  const coverage = rec(r.coverage, '$.coverage')
  if (coverage.sources === undefined || coverage.sources === null) return []
  return arr(coverage.sources, '$.coverage.sources', (v, p) => {
    const s = rec(v, p)
    return { source: str(s.source, `${p}.source`), latestDate: strOrNull(s.latestDate, `${p}.latestDate`) }
  })
}

export function reportQuery(req: ReportRequest): QueryParams {
  return {
    startDate: req.address.startDate,
    endDate: req.address.endDate,
    displayCurrency: req.address.displayCurrency,
    page: req.page,
    pageSize: req.pageSize,
    sortField: req.sort?.field,
    sortDirection: req.sort?.direction,
    adGroupId: req.adGroupId,
    targetFamily: req.targetFamily,
    targetId: req.targetId,
    aggregate: req.report === 'searchTerms' && req.aggregate ? true : undefined,
  }
}

export function fetchReport<K extends ReportKind>(req: ReportRequest & { report: K }, signal: AbortSignal): Promise<ReportResponse<K>> {
  return getJson(
    endpoints.ads.report(req.address.marketId, req.address.campaignId, req.report),
    { query: { ...reportQuery(req), includeTermWindows: req.report === 'searchTerms' ? false : undefined }, signal },
    (raw) => {
      const response = {
        ...parseListEnvelope(raw, REPORT_PARSERS[req.report] as Parser<ReportRowMap[K]>, looseEcho, totals),
        scope: parseScope(raw),
        sourcesLatest: parseSourcesLatest(raw),
        conversion: conversionOf(raw),
      }
      enforceConversion(response.conversion, req.address.displayCurrency, totalLines(response.totals))
      return response
    },
  )
}

// ---------------- search-term period comparison ----------------

const parseWindowCell: Parser<WindowCell> = (raw, path) => {
  const r = rec(raw, path)
  const state = oneOf(r.state, `${path}.state`, WINDOW_STATES)
  const present = state === 'present'
  const hasMetrics = r.metrics !== undefined && r.metrics !== null
  if (present && !hasMetrics) throw new ValidationError(`${path}.metrics`, 'metrics when state is present')
  if (!present && hasMetrics) throw new ValidationError(`${path}.metrics`, 'null unless state is present')
  return { state, metrics: present ? parseMetricMap(r.metrics, `${path}.metrics`, WINDOW_METRIC_KEYS) : null }
}

function parseWindowCells(raw: unknown, path: string): WindowCells {
  const r = rec(raw, path)
  const out: WindowCells = {}
  for (const key of TERM_WINDOW_IDS) if (r[key] !== undefined && r[key] !== null) out[key] = parseWindowCell(r[key], `${path}.${key}`)
  return out
}

export function fetchWindows(req: WindowsRequest, signal: AbortSignal): Promise<WindowsResponse> {
  return getJson(
    endpoints.ads.searchTermWindows(req.address.marketId, req.address.campaignId),
    { query: reportQuery({ ...req, report: 'searchTerms' }), signal },
    (raw) => ({
      ...parseItemEnvelope<WindowsItem, Record<string, unknown>>(
        raw,
        (v, p) => {
          const r = rec(v, p)
          const rows: Record<string, WindowCells> = {}
          for (const [key, cells] of Object.entries(rec(r.rows, `${p}.rows`))) rows[key] = parseWindowCells(cells, `${p}.rows.${key}`)
          const withRecord = r.withRecordCount === undefined || r.withRecordCount === null ? {} : rec(r.withRecordCount, `${p}.withRecordCount`)
          const counts: WindowsItem['withRecordCount'] = {}
          for (const key of ['d7', 'd14', 'd30'] as const) if (withRecord[key] !== undefined) counts[key] = int(withRecord[key], `${p}.withRecordCount.${key}`)
          return {
            timezone: str(r.timezone, `${p}.timezone`),
            anchorDate: strOrNull(r.anchorDate, `${p}.anchorDate`),
            populationCount: intOrNull(r.populationCount, `${p}.populationCount`),
            periods: arr(r.periods, `${p}.periods`, (pv, pp): WindowPeriod => {
              const pr = rec(pv, pp)
              return {
                key: oneOf(pr.key, `${pp}.key`, TERM_WINDOW_IDS),
                start: str(pr.start, `${pp}.start`),
                end: str(pr.end, `${pp}.end`),
                coverage: pr.coverage === undefined || pr.coverage === null ? null : oneOf(pr.coverage, `${pp}.coverage`, WINDOW_COVERAGE),
              }
            }),
            rows,
            totals: parseWindowCells(r.totals, `${p}.totals`),
            withRecordCount: counts,
          }
        },
        looseEcho,
      ),
      conversion: conversionOf(raw),
    }),
  )
}

// ---------------- global tabs ----------------

const parseGlobalCampaign: Parser<GlobalCampaign> = (raw, path) => {
  const r = rec(raw, path)
  return {
    campaignId: str(r.campaignId, `${path}.campaignId`),
    name: strOrNull(r.name, `${path}.name`),
    stateCode: strOrNull(r.stateCode, `${path}.stateCode`),
    metadataDate: strOrNull(r.metadataDate, `${path}.metadataDate`),
    asins: r.asins === undefined ? [] : strArr(r.asins, `${path}.asins`),
    multiAsin: r.multiAsin === undefined ? false : bool(r.multiAsin, `${path}.multiAsin`),
  }
}

const parseGlobalDetail: Parser<GlobalDetail> = (raw, path) => {
  const r = rec(raw, path)
  return {
    rowId: rowId(r, path),
    campaign: parseGlobalCampaign(r.campaign, `${path}.campaign`),
    currentSource: r.currentSource === undefined ? false : bool(r.currentSource, `${path}.currentSource`),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    adGroupName: strOrNull(r.adGroupName, `${path}.adGroupName`),
    targetId: strOrNull(r.targetId, `${path}.targetId`),
    text: strOrNull(r.text, `${path}.text`),
    searchTerm: strOrNull(r.searchTerm, `${path}.searchTerm`),
    matchKind: matchKind(r.matchKind, `${path}.matchKind`),
    matchType: strOrNull(r.matchType, `${path}.matchType`),
    matchLabel: strOrNull(r.matchLabel, `${path}.matchLabel`),
    bid: strOrNull(r.bid, `${path}.bid`),
    metadataDate: strOrNull(r.metadataDate, `${path}.metadataDate`),
    delivery: parseDelivery(r.delivery, `${path}.delivery`),
    groupDelivery: parseDelivery(r.groupDelivery, `${path}.groupDelivery`),
    metrics: metrics(r.metrics, `${path}.metrics`),
  }
}

const parsePresence: Parser<Presence> = (raw, path) => {
  const r = rec(raw, path)
  return {
    matchKind: oneOf(r.matchKind, `${path}.matchKind`, PRESENCE_KINDS),
    recordCount: int(r.recordCount, `${path}.recordCount`),
    enabledCount: int(r.enabledCount, `${path}.enabledCount`),
    status: oneOf(r.status, `${path}.status`, GLOBAL_STATUS),
    latestRecordDate: strOrNull(r.latestRecordDate, `${path}.latestRecordDate`),
  }
}

const parseMatchGroup: Parser<MatchGroup> = (raw, path) => {
  const r = rec(raw, path)
  return {
    ...parsePresence(raw, path),
    metrics: metrics(r.metrics, `${path}.metrics`),
    details: r.details === undefined ? [] : arr(r.details, `${path}.details`, parseGlobalDetail),
  }
}

const parseGlobalTerm: Parser<GlobalTerm> = (raw, path) => {
  const r = rec(raw, path)
  return {
    query: str(r.query, `${path}.query`),
    termKey: str(r.termKey, `${path}.termKey`),
    spellings: strArr(r.spellings, `${path}.spellings`),
    current: metrics(r.current, `${path}.current`),
    global: metrics(r.global, `${path}.global`),
    includesMultiAsin: r.includesMultiAsin === undefined ? false : bool(r.includesMultiAsin, `${path}.includesMultiAsin`),
    targeting: r.targeting === undefined ? [] : arr(r.targeting, `${path}.targeting`, parsePresence),
    details: r.details === undefined ? [] : arr(r.details, `${path}.details`, parseGlobalDetail),
  }
}

export function fetchGlobal(req: GlobalRequest, signal: AbortSignal): Promise<GlobalResponse> {
  return getJson(
    endpoints.ads.global(req.address.marketId, req.address.campaignId),
    {
      query: {
        startDate: req.address.startDate,
        endDate: req.address.endDate,
        displayCurrency: req.address.displayCurrency,
        mode: req.mode,
        adGroupId: req.mode === 'keyword' ? req.adGroupId : undefined,
        targetId: req.mode === 'keyword' ? req.targetId : undefined,
        asin: req.asin,
        aggregate: req.mode === 'campaignKeywords' ? undefined : req.aggregate,
        text: req.mode === 'campaignKeywords' ? req.text : undefined,
        page: req.page,
        pageSize: req.pageSize,
      },
      signal,
    },
    (raw) => ({
      ...parseItemEnvelope<GlobalItem, Record<string, unknown>>(
        raw,
        (v, p) => {
          const r = rec(v, p)
          return {
            mode: oneOf(r.mode, `${p}.mode`, ['keyword', 'campaignTerms', 'campaignKeywords'] as const),
            businessToday: strOrNull(r.businessToday, `${p}.businessToday`),
            relatedScope: nullable(r.relatedScope, `${p}.relatedScope`, parseRelatedScope),
            campaign: parseGlobalCampaign(r.campaign, `${p}.campaign`),
            current: nullable(r.current, `${p}.current`, parseGlobalDetail),
            matches: r.matches === undefined ? [] : arr(r.matches, `${p}.matches`, parseMatchGroup),
            keywords:
              r.keywords === undefined
                ? []
                : arr(r.keywords, `${p}.keywords`, (kv, kp) => {
                    const k = rec(kv, kp)
                    return {
                      current: parseGlobalDetail(k.current, `${kp}.current`),
                      matches: k.matches === undefined ? [] : arr(k.matches, `${kp}.matches`, parseMatchGroup),
                    }
                  }),
            searchTerms: r.searchTerms === undefined ? [] : arr(r.searchTerms, `${p}.searchTerms`, parseGlobalTerm),
            totalKeywords: r.totalKeywords === undefined ? 0 : int(r.totalKeywords, `${p}.totalKeywords`),
            totalTerms: r.totalTerms === undefined ? 0 : int(r.totalTerms, `${p}.totalTerms`),
            hasMore: r.hasMore === undefined ? false : bool(r.hasMore, `${p}.hasMore`),
            includesMultiAsin: r.includesMultiAsin === undefined ? false : bool(r.includesMultiAsin, `${p}.includesMultiAsin`),
          }
        },
        looseEcho,
      ),
      conversion: conversionOf(raw),
    }),
  )
}

const parseKeywordPick: Parser<KeywordPickRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    rowId: rowId(r, path),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    adGroupName: strOrNull(r.adGroupName, `${path}.adGroupName`),
    targetId: strOrNull(r.targetId, `${path}.targetId`),
    text: strOrNull(r.text, `${path}.text`),
    matchKind: matchKind(r.matchKind, `${path}.matchKind`),
    matchType: strOrNull(r.matchType, `${path}.matchType`),
    matchLabel: strOrNull(r.matchLabel, `${path}.matchLabel`),
  }
}

export function fetchKeywordPicks(req: KeywordPickRequest, signal: AbortSignal): Promise<KeywordPickResponse> {
  return getJson(
    endpoints.ads.keywordPicks(req.address.marketId, req.address.campaignId),
    { query: { startDate: req.address.startDate, endDate: req.address.endDate, text: req.text, page: req.page, pageSize: req.pageSize }, signal },
    (raw) => parseListEnvelope(raw, parseKeywordPick, looseEcho),
  )
}

// ---------------- read-only removal simulation ----------------

const parseSimBlock: Parser<SimBlock> = (raw, path) => {
  const r = rec(raw, path)
  const optional = (value: unknown, p: string) => (value === undefined || value === null ? null : parseMetricMap(value, p, SIM_METRIC_KEYS))
  return {
    before: parseMetricMap(r.before, `${path}.before`, SIM_METRIC_KEYS),
    removed: optional(r.removed, `${path}.removed`),
    after: optional(r.after, `${path}.after`),
    change: optional(r.change, `${path}.change`),
  }
}

const parseSimulation: Parser<CampaignSimulationResult> = (raw, path) => {
  const r = rec(raw, path)
  if (r.mode !== 'what-if') throw new ValidationError(`${path}.mode`, 'what-if (simulation results must be labeled)')
  const combined = rec(r.combined, `${path}.combined`)
  return {
    mode: 'what-if',
    baselineName: strOrNull(r.baselineName, `${path}.baselineName`),
    combined: {
      ...parseSimBlock(combined, `${path}.combined`),
      recordCount: intOrNull(combined.recordCount, `${path}.combined.recordCount`),
      removedRecordCount: intOrNull(combined.removedRecordCount, `${path}.combined.removedRecordCount`),
    },
    groups: arr(r.groups, `${path}.groups`, (v, p): SimGroupResult => {
      const g = rec(v, p)
      return {
        groupKey: str(g.groupKey, `${p}.groupKey`),
        adGroupId: strOrNull(g.adGroupId, `${p}.adGroupId`),
        adGroupName: strOrNull(g.adGroupName, `${p}.adGroupName`),
        matchedItemCount: intOrNull(g.matchedItemCount, `${p}.matchedItemCount`),
        recordCount: intOrNull(g.recordCount, `${p}.recordCount`),
        removedRecordCount: intOrNull(g.removedRecordCount, `${p}.removedRecordCount`),
        metrics: parseSimBlock(g.metrics, `${p}.metrics`),
      }
    }),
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
    matchedSourceCoverage: nullable(r.matchedSourceCoverage, `${path}.matchedSourceCoverage`, parseCoverage),
    asOf: strOrNull(r.asOf, `${path}.asOf`),
  }
}

/** Read-only what-if for ONE campaign. Never mutates bids, budgets, keywords, negatives or ads. */
export function runCampaignSimulation(req: CampaignSimulationRequest, signal: AbortSignal): Promise<CampaignSimulationResponse> {
  return postJson(endpoints.ads.simulation(req.simulationType), { body: req, signal }, (raw) =>
    parseItemEnvelope(raw, parseSimulation, looseEcho),
  )
}

