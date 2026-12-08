# Advertising frontend: API requests for the backend lane (English only)

Author: frontend design owner. Audience: parent -> DeepSeek (sole backend writer). The frontend is being rebuilt around the legacy
workflow (campaign list -> campaign detail with ad group / target / search-term drilldown, global target/search-term tabs,
selection + read-only removal simulations). Everything below is a PAYLOAD/CAPABILITY request. Where the legacy backend reference
(`reference/legacy/backend/*.txt`) defines the population or arithmetic, **that reference is the semantic source**; this document
only fixes names and shapes in the new conventions.

## 0. Conventions (unchanged)
- Existing envelopes: `ListEnvelope` (`rows,count,page,pageSize,totals,comparison,queryEcho` + meta) and `ItemEnvelope` (`item,...`).
- `MetricValue = {value: decimal-string|null, state: present|zero|missing|unknown}`, `ComparisonValue`, `CurrencyTotals {currency, metrics, comparison}`.
- IDs are strings. Dates `YYYY-MM-DD`. Business timezone `Asia/Shanghai`. Ratios are fractions. `roiOrRoas` = adSales / cost (a multiple).
- Missing / null / zero stay distinct. Ratios in totals are computed from summed numerators and denominators. No currency mixing: totals
  are one line per currency.
- Strict `queryEcho` mirrors the request keys (the client validates it). New request keys below must be echoed.
- Metric keys used by all report rows: `impressions, clicks, ctr, cost, cpc, adSales, acos, adOrders, cvr, cpa, roiOrRoas`
  (campaign rows additionally `dailyBudget, costShare, clicksShare, ordersShare`).
- Page sizes accepted: 25, 50, 100 (default 50). Hard 400 otherwise.

Shared small shapes
```
MatchKind      = "broad"|"phrase"|"exact"|"auto"|"product"|"mixed"|"unknown"   // server decides; raw value kept next to it
DeliveryState  = { state: "enabled"|"paused"|"archived"|"unknown", reason: string|null,
                   evidence: [{ level: "campaign"|"adGroupProduct"|"keyword"|"target", raw: string|null,
                                businessDate: date|null, observedAt: timestamp|null }] }
   // legacy delivery.py `resolve` + `attach_delivery`: latest collected evidence up to the business "today", NOT tied to the selected dates.
UsageSummary   = { state: "ratio"|"zeroBudget"|"noPairedDays"|"missingCost"|"missingBudget"|"missingBoth"|"invalidInput",
                   ratio: decimal|null, sumCost: MetricValue, sumBudget: MetricValue, pairedDays: int, expectedDays: int }
   // same arithmetic as the existing budget-usage `current` period block (only days where cost AND budget both exist are paired).
WindowCell     = { state: "present"|"noRecord"|"uncovered", metrics: MetricMap<clicks|cost|adSales|adOrders|cvr> | null }
```

## 1. `GET /api/ads/options` (additive)
- `adTypes: [{ adType: "SP"|"SB"|"SD", available: boolean, unavailableReason: string|null }]` (available = source data exists).
- `businessToday: "YYYY-MM-DD"` (Asia/Shanghai). Used for the default range and date validation.

## 2. Campaign list `POST /api/ads/campaigns/query` (additive)
Request (`AdsScope` + list paging) gains: `asinText: string`, `skuText: string` (case-insensitive contains on the ASIN / SKU of the
campaign's advertised-product records; legacy `asin`,`sku` filters). `campaignState` default sent by the UI is `enabled`.
`sort.field` additionally accepts `state` and `servingStatus`. `pageSize` in 25/50/100.
Row additions:
- `identity.metadataDate` (date of the campaign record that supplied budget/state/type/portfolio: latest on or before `endDate`), `identity.shopName`, `identity.siteName`.
- `usage: { current: UsageSummary, previous: UsageSummary|null }` (previous only when `comparisonEnabled`). Daily detail is fetched lazily from the existing `budget-usage` endpoint.
Envelope addition: `comparisonCohort: { campaignsWithPreviousData: int }|null` (how many filtered campaigns have previous-period data; absent previous is unknown, not zero).
Share semantics (legacy): `clicksShare`/`ordersShare` denominators = totals of the WHOLE filtered scope (all pages, all currencies).
`costShare` denominator = total cost of the whole filtered scope in the same currency; when the scope contains more than one currency the
server MAY return `costShare` as `{value:null,state:"unknown"}` (no mixing). Shares carry no comparison. `dailyBudget` total counts each campaign once.

## 3. Ad-type sections `POST /api/ads/campaigns/sections/query` (NEW; body = `AdsScope`; ItemEnvelope)
```
item: { overall: { campaignCount:int, totals: CurrencyTotals[] },
        sections: [ { adType:"SP"|"SD"|"SB",
                      status: "connected"|"notConnected"|"excluded",   // excluded = the applied adType filter leaves it out
                      reason: string|null, campaignCount:int, totals: CurrencyTotals[],
                      share: MetricMap<costShare|clicksShare|ordersShare>|null,
                      categories: [ { category:"automatic"|"broad"|"phrase"|"exact"|"mixed"|"unclassified",
                                      campaignCount:int, totals: CurrencyTotals[], share: MetricMap<...>|null } ] } ] }
```
Always three sections in the order SP, SD, SB. Only SP carries `categories` (six, fixed order; every campaign classified exactly once, legacy
`campaign_layers`). `totals[].comparison` present when `comparisonEnabled`. Shares use the same whole-scope denominators as list rows.
Category campaign pages keep using `POST /api/ads/categories/{category}/campaigns/query` (SP only; the client sends `adType:"SP"`).

## 4. Campaign header `GET /api/ads/campaigns/{marketId}/{campaignId}?startDate&endDate`
Additive on `identity`: `metadataDate`, `shopName`, `siteName`. It must answer (item non-null, `overview` may be null) whenever the campaign has
any record on or before `endDate`, even if there are no facts inside the range (legacy header). `item:null` only when nothing exists on or before `endDate`.

## 5. Detail reports `GET /api/ads/campaigns/{marketId}/{campaignId}/{report}`
`report` in `adGroups | targets | searchTerms | placements` (the previous `products`/`keywords` subsets are not used by the new UI).
Query: `startDate,endDate,page,pageSize,sortField,sortDirection,adGroupId,targetFamily,targetId,aggregate`.
- `targetFamily` in `keyword|productTarget`; `targetFamily` and `targetId` must come together and require `adGroupId` (400 otherwise).
- Scope (legacy `search_scope`): `adGroups` ignores the scope (always whole campaign, echoes it); `targets` uses `adGroupId` only; `searchTerms`
  uses `adGroupId` and, when present, `targetFamily+targetId`, applied to raw records BEFORE aggregation, sorting, paging and totals; `placements` ignores it.
- `aggregate=true` only on `searchTerms` (word-multiset aggregation, legacy `aggregate_key`: normalize = trim, collapse whitespace, case-fold; sorted
  words; same words with same repeat counts, any order; no stemming/synonyms). Rows without any words are never merged.
- Sorting/paging/totals all operate on the whole scoped population. Ties are deterministic. Nulls last.
- Sort fields: metric keys above; `name` (adGroups); `text,matchKind,adGroupName,bid` (targets); `text,targetText,matchKind,adGroupName`
  and window sorts `selected|d7|d14|d30` + `.clicks|cost|adSales|adOrders|cvr` (searchTerms; population = selected-period identities, a
  window with no record sorts last); `placement,bidAdjustment` (placements). Default `cost desc`.
- Response = ListEnvelope: `count` = population size (aggregates when aggregate=true), `totals` = ONE currency line over the whole scoped
  population (not the page), `coverage.sources[].latestDate` (latest business date per source, may be null = no data on/before end date), `warnings` =
  report notes, and `scope`: `{ adGroupId, adGroupName, targetFamily, targetId, targetLabel, matched:boolean }|null`.
Rows (every row has `rowId`; metrics are `MetricMap`):
```
adGroups:    { rowId, adGroupId:id|null, name:string|null, delivery: DeliveryState, metrics }
targets:     { rowId, targetFamily, targetId:id|null, text:string|null, matchKind, matchType:string|null, matchLabel:string|null,
               adGroupId:id|null, adGroupName:string|null, bid: decimal|null, delivery: DeliveryState, metrics }
placements:  { rowId, placement:string|null, bidAdjustment: { text:string|null, raw:string|null }, metrics }
searchTerms (aggregate=false) { rowKind:"detail", rowId, stKey, searchTerm:string|null (ORIGINAL spelling), sourceFamily, targetId:id|null,
               targetText:string|null, matchKind, matchType, matchLabel, adGroupId:id|null, adGroupName:string|null, metadataDate:date|null, metrics }
searchTerms (aggregate=true)  { rowKind:"aggregate", rowId, stKey, aggregateKey, displayQuery, matchKind, recordCount:int, sources:string[], metrics,
               spellings: [ { query /*every distinct original spelling*/, additive: MetricMap<impressions|clicks|cost|adSales|adOrders>,
                              groups: [ { adGroupId:id|null, adGroupName:string|null, additive } ] } ],   // EVERY contributing (spelling, group) pair of the in-scope records
               groups:  [ { adGroupId:id|null, adGroupName:string|null } ],
               targets: [ { sourceFamily, adGroupId, adGroupName, targetId, text, matchType, matchLabel, matchKind } ] }
```
`stKey` is stable inside {scope, aggregate} and is the join key for section 6. Keep original spellings and all group/target members; never drop a member to shorten a row.

## 6. Search-term period comparison `GET /api/ads/campaigns/{marketId}/{campaignId}/searchTerms/windows` (NEW)
Same query as `searchTerms` (dates, scope, aggregate, sort, page, pageSize) so it answers exactly the same page. ItemEnvelope:
```
item: { timezone:"Asia/Shanghai", anchorDate:date, populationCount:int,
        periods: [ { key:"selected"|"d7"|"d14"|"d30", start:date, end:date, coverage:"complete"|"partial"|"unavailable" } ],
        rows:   { "<stKey>": { selected:WindowCell, d7:WindowCell, d14:WindowCell, d30:WindowCell } },   // exactly the page's rows
        totals: { selected:WindowCell, d7:WindowCell, d14:WindowCell, d30:WindowCell },                 // over the WHOLE selected-period identity population
        withRecordCount: { d7:int, d14:int, d30:int } }
```
Fixed windows end on `anchorDate - 2` where `anchorDate` is the Asia/Shanghai today (the day BEFORE yesterday), starts `end-6/-13/-29`; they may overlap
each other and the selected range and never enlarge the population. `noRecord` = covered but the identity has no record (never 0);
`uncovered` = the window is not fully collected. Window sort keys in section 5 must use the same cells.

## 7. Global tabs `GET /api/ads/campaigns/{marketId}/{campaignId}/global` (NEW; ItemEnvelope + paging fields)
Query: `startDate,endDate,mode,adGroupId,targetId,asin,aggregate,text,page,pageSize` with `mode` in `keyword|campaignTerms|campaignKeywords`.
Semantics = legacy `keyword_global` verbatim: keyword mode requires `adGroupId`+`targetId` of a KEYWORD (never a product target); ASIN options come from the
current campaign's product records; one ASIN auto-selects, several need an explicit `asin` (422 when not advertised); related campaigns = same-market
campaigns whose product records contain the ASIN; same-text keyword presence uses `lower(trim(text))` over active related campaigns excluding
explicit paused/archived delivery (unknown stays unknown, not enabled); global search terms include current + paused/archived related campaigns and match the
complete lowercased/trimmed query; aggregate = word multiset; "current" half of each term uses exactly the same spellings as the global half.
```
item: { mode, businessToday:date, relatedScope: RelatedScope /* existing shape: state, resolution, selectedAsin, choices, includedCampaigns, mixedAsinCoverage, currentCampaignAdvertisesOtherAsins, unavailableReason */,
        campaign: GlobalCampaign, current: GlobalDetail|null /* keyword mode */, matches: MatchGroup[] /* keyword mode, resolved only */,
        keywords: [ { current: GlobalDetail, matches: MatchGroup[] } ] /* campaignKeywords */,
        searchTerms: GlobalTerm[] /* keyword + campaignTerms */, totalKeywords:int, totalTerms:int, hasMore:boolean, includesMultiAsin:boolean }
GlobalCampaign = { campaignId, name:string|null, stateCode:string|null, metadataDate:date|null, asins:string[], multiAsin:boolean }
GlobalDetail   = { rowId, campaign: GlobalCampaign, currentSource:boolean, adGroupId, adGroupName, targetId, text:string|null, searchTerm:string|null,
                   matchKind, matchType, matchLabel, bid:decimal|null, metadataDate:date|null, delivery: DeliveryState, groupDelivery: DeliveryState, metrics }
MatchGroup     = { matchKind:"broad"|"phrase"|"exact", recordCount:int, enabledCount:int, status:"enabled"|"unknown", latestRecordDate:date|null, metrics, details: GlobalDetail[] }
GlobalTerm     = { query, termKey, spellings:string[], current:MetricMap, global:MetricMap, includesMultiAsin:boolean,
                   targeting: [ { matchKind:"broad"|"phrase"|"exact", recordCount, enabledCount, status, latestRecordDate } ], details: GlobalDetail[] }
```
`count` of the envelope is not needed; paging is `page,pageSize,hasMore` + `totalTerms/totalKeywords`.

## 8. Keyword picker `GET /api/ads/campaigns/{marketId}/{campaignId}/keyword-picks` (NEW; ListEnvelope)
Query `startDate,endDate,text,page,pageSize` (25). Rows = this campaign's KEYWORD targets as of `endDate` (latest record per ad group+keyword+match, selected-date cost sort desc, then id):
`{ rowId, adGroupId:id|null, adGroupName, targetId:id|null, text, matchKind, matchType, matchLabel }`. `text` filter = contains on keyword text or ad group name. `count` = total.

## 9. Simulations `POST /api/ads/simulations/{type}` (existing endpoint, adjustments)
The UI uses `batchSearchTermRemoval` and `batchTargetRemoval` for one campaign (`marketId`,`campaignId` set; `scope.shopIds/siteIds` empty).
- Raise the item limit from 1000 to **2000** (whole-row selections of a 100-row aggregate page).
- Search-term items identify by (campaignId, adGroupId, normalized complete query). `targetId` and `sourceFamily` are NOT required and may be null for them (do not 400 on a null family).
  Target items identify by (campaignId, adGroupId, sourceFamily, targetId).
- Baselines cover ALL selected ad groups and ALL their relevant records for the dates (search-term sim: every search-term record of the group from both sources;
  target sim: every keyword + product-target record of the group), never only visible pages; each record is classified once; combined = sum of those same records once; ratios recomputed.
- Result additions: top-level `baselineName:string`; `SimulationMetrics.change: MetricMap|null` (after - before; CVR as a difference of fractions); on `combined` and each group
  `recordCount:int`, `removedRecordCount:int`. Keep `deduplication` (input vs unique) and `excludedItems` with reasons.
- Capability keys `ads.sim.batchSearchTermRemoval` / `ads.sim.batchTargetRemoval` stay the gate. `queryCompare`/`singleSearchTermRemoval` are no longer used by the UI.
- Nothing is written anywhere.

## 10. What the client enforces (so the backend lane knows what is strict)
- STRICT shapes (a violation shows an "invalid response" error, never a guess): metric values (`state`/`value` consistency), comparison values, `rowKind` + `stKey` on search-term rows, `targetFamily` on target rows,
  window cell consistency (`present` <=> metrics non-null), section `status` and `adType`, `relatedScope` consistency (existing rules), `mode:"what-if"` on simulations.
- STRICT echo: only the POST list/overview/category requests keep the existing strict `queryEcho` mirror (so `asinText`/`skuText` must be echoed). The new GET endpoints, sections, windows, global, keyword-picks and
  simulations only need `queryEcho` to be an object (a flat echo of the applied query parameters is recommended).
- TOLERANT: absent `delivery` = unknown (never enabled); absent `matchKind` = unknown; absent `usage` = no utilization bar; absent `adTypes` = availability not assumed; absent `rowId` = positional key.
- `coverage.sources[].latestDate` is read from the raw JSON (the shared coverage parser is untouched).
- Routing note: `/ads/campaigns/{marketId}/{campaignId}/{report}` must not swallow `searchTerms/windows`, `global`, `keyword-picks` or `budget-usage`; the specific routes win.

## 11. Not requested
No change to collection, budget-usage (reused as is), or any other module. The standalone `/ads/terms/*` term-analysis endpoints are no longer called by the new UI and
may stay or go at the backend lane's discretion.
