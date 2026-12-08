# YFN Workbench - Content Schema (fields and constraints only)

Source: FEATURE_EVIDENCE.md. This schema lists business content, field types and rules. It states nothing about placement, order, grouping on screen, navigation or layout. Order of rows in this document is NOT a display order. Structure is an open question for Claude Opus.

Legend: type S = string, D = decimal string, I = integer, T = ISO timestamp string, DT = ISO date string, B = boolean, E = enum. "null" means value may be null and null means missing/unknown, never zero. Field names are conceptual labels, not mandated API names.

## 0. Shared types

### 0.1 Value state (applies to any displayed value)
States: present, null (missing), empty-string, unknown, redacted, zero. All six must be distinguishable. Also record-level: empty (no rows), unavailable (capability off, with reason), partial (incomplete coverage), error, stale (scope changed).

### 0.2 Response envelope (every data response)
| Field | Type | Notes |
|---|---|---|
| source | S | Source interface/dataset identity |
| asOf | T null | Freshness of data |
| grain | E | e.g. day, campaign, ASIN, snapshot |
| currency | S null | ISO code; per-row where mixed |
| completeness | E | complete, partial, unavailable |
| coverage | object null | Covered vs expected dates/sources |
| warnings | S[] | Human-readable warnings |
| unavailableReason | S null | Why a capability is off |
| totals | object null | Full-scope totals, separate from rows |
| comparison | object null | Comparison metadata, separate from rows |
| rows | array | Visible rows only |
| count | I null | Full-scope count |
| page, pageSize | I | Pagination |
| queryEcho | object | Applied query (provenance) |

### 0.3 Metric value
| Field | Type | Notes |
|---|---|---|
| value | D null | Decimal string |
| unit/currency | S null | |
| state | E | present, missing, zero, unknown |

### 0.4 Comparison value
| Field | Type | Notes |
|---|---|---|
| current | D null | |
| previous | D null | |
| baselineState | E | present, missing, zero |
| absoluteChange | D null | null if baseline missing |
| relativeChange | D null | null if baseline missing or zero |
| currentPeriod, previousPeriod | {start, end} DT | Equal scope length |

## 1. Data exploration

### 1.1 Dataset (catalog entry)
datasetId S; displayName S; layer E(raw, core, mart); description S null; isProtected B; protectionReason S null; rowCountEstimate I null; recordOrderingRule S null; freshnessAsOf T null; allowlisted B (always true for listed items).

### 1.2 Dataset field
fieldName S; dataType S; explanation S null; isProtected/redacted B; nullable B.

### 1.3 Record preview
datasetId S; rows: map fieldName -> cell; each cell = {valueState E, display S, fullValue S null, isJson B, length I}. Constraint: fullValue is never truncated; display may be shortened without altering fullValue.

### 1.4 Constraints
No free-form query input. No credentials in any field. Legacy schema names are not used for new sources.

## 2. Advertising

### 2.1 Advertising query filter (draft vs applied are separate objects)
adType E(SP, SB, SD, all); campaignState E(enabled, paused, archived, all); targetingMode E(manual, automatic, all); startDate DT; endDate DT; shopIds S[]; siteIds S[]; campaignText S null; campaignIds S[]; portfolioIds S[]; owner S null (when available); sort {field, direction}; page I; pageSize I; metricSelection S[]; comparisonEnabled B.
Rules: startDate <= endDate; range validated; reset restores defaults; applied query is echoed in responses.

### 2.2 Filter option sets (source-backed)
Options for ad type, state, targeting, shops/sites, portfolios, owners, keywords. Each option: id S, label S, source S. Empty set is distinct from unavailable.

### 2.3 Campaign
| Field | Type | Notes |
|---|---|---|
| marketId | S | Source market ID |
| campaignId | S | Source campaign ID; with marketId forms durable identity |
| name | S | |
| portfolioId, portfolioName | S null | |
| adType | E | SP, SB, SD |
| targetingMode | E | manual, automatic, unknown |
| targetingCategory | E | automatic, broad, phrase, exact, mixed, unclassified |
| currency | S | |
| stateCode | S | Source state code (enabled/paused/archived/other) |
| deliveryStatus | S null | Serving status, e.g. budget exhausted, payment failure, unknown |
| statusObservedAt | T null | |
| statusSource | S null | |

### 2.4 Campaign metrics
dailyBudget D null (last known as of end date; once per campaign in totals); cost D; impressions I; clicks I; adOrders I; adSales D; ctr D null; cvr D null; acos D null; cpc D null; cpa D null; roiOrRoas D null (definition per source contract; DQ-03).
Contribution shares: costShare D null; clicksShare D null; ordersShare D null (share of full-scope total).
Rule: aggregate ratios = aggregate numerator / aggregate denominator; division by zero yields null/unavailable, not zero.

### 2.5 Campaign list response
Envelope (0.2) with rows of Campaign + Campaign metrics + per-metric comparison (0.4), totals of full scope, count, provenance.

### 2.6 Targeting-category summary
category E; campaignCount I; metrics (2.4 totals); contribution shares; per-group requested B (user-triggered on-demand load), loadState E(idle, loading, loaded, error), per-group page, retryable B. Each group state is independent.

### 2.7 Campaign overview
Aggregate metrics (2.4) for applied scope; trend points: date DT, metric values; selectable metrics; coverage {datesCovered, datesExpected, sources}; comparison periods.

### 2.8 Keyword/targeting usage evidence
campaignId S; evidence items: targetId S null; targetType E; text S; sourceFamily E; firstSeen/lastSeen DT null; source S.

### 2.9 Campaign detail
Identity (2.3), freshness asOf T, overview/trends (2.7), and subsets, each addressable and filterable by stable IDs:
- Ad group: adGroupId S; name S; stateCode S; observedAt T; metrics.
- Advertised product: productAdId S null; asin S; sku S null; adGroupId S; productState S (distinct from ad-group state); metrics.
- Keyword: keywordId S null; keywordText S; matchType E(broad, phrase, exact, unknown); adGroupId S; state; origin E(manual, automatic); metrics.
- Product/automatic target: targetId S null; targetExpression S; targetType E; adGroupId S; state; metrics.
- Search term: searchTerm S; sourceFamily E(keyword, productTarget); targetId S null; adGroupId S null; origin; metrics.
- Placement: placementName S; metrics. Constraint: never summed with campaign/product facts.
Narrowing filter: adGroupId S, targetId S (IDs only, never names).
Status provenance: each state has observedAt T and source S; parent paused state newer than child LIVE wins and is stated.
Detail address inputs: marketId S, campaignId S, startDate DT, endDate DT only (no other filters carried).

### 2.10 Global keyword / search-term item
itemKey S; text S; origin E(manual, automatic); sourceFamily E(keyword, productTarget); campaignId S; adGroupId S null; targetId S null; relationToCurrent E(current, related); metrics; sourceDetail object.
Comparison: current campaign vs related campaigns, per item.

### 2.11 Selection
items: {itemKey S, text S, targetId S null, campaignId S, adGroupId S null, sourceFamily E}; derived: crossGroup B; otherGroupWarning B; eligibleForSimulation B (false when targetId null, with reason). Operations: add, remove one, clear all, retry. Persists across group/page changes within supported scope.

### 2.12 Copy payload
Actual selected text and identities (itemKey, targetId when present, campaignId, adGroupId). Items missing targetId are copyable.

### 2.13 Simulation request
simulationType E(queryCompare, singleSearchTermRemoval, batchSearchTermRemoval, batchTargetRemoval); query S null; selection items; scope (2.1 date, shop/site); marketId, campaignId S.
Server-owned capability flag: available B; unavailableReason S null.

### 2.14 Simulation result
mode = "what-if" (always labeled); before, removed, after metrics (2.4 subset); per-group results; combined result; matchedSourceCoverage; deduplication {inputCount, uniqueCount, duplicatesRemoved}; warnings; asOf. No result stored as measured data. Read-only: no mutation fields exist.

## 3. Sales performance

### 3.1 Sales filter
startDate DT; endDate DT; includeToday B; preset E; siteIds S[]; shopIds S[]; ownerIds S[]; asinSkuTerms S[] (multiline input split per line; fuzzy matching); sort; page; pageSize; comparisonEnabled B.

### 3.2 Sales row
Identity: sourceId S (source interface), shopId S, siteId S, marketId S null, asin S null, sku S null, owner S null, currency S.
Metrics (all D null unless noted): netProfit (source net gross profit, source currency); netMargin; units I; sales; actualSales (source discounted sales, not sales minus refunds); orders I; organicOrders I null (orders - adOrders, null if either missing, may be negative); adOrders I; impressions I; clicks I; ctr; cvr; adSpend (absolute); cpc; acos; acoas; refunds I; refundRate; refundAmount (source refund sales); returns I null; returnRate null (unknown when return data absent).
Comparison per metric (0.4). Totals computed over full scope from aggregate numerators/denominators.

### 3.3 Source coverage
sourceId S in {salesAnalysis/page, productAnalyzeMultiIndex/page}; fieldsAvailable S[]; fieldsMissing S[] with reason; datesCovered; asOf. Sources never merged or relabeled.

## 4. Listing information

### 4.1 Listing filter
text S; asin S; sku S; owner S; status S; siteId S; page I; pageSize I (only where source supports; DQ-04).

### 4.2 Listing
listingId S; asin S null; parentAsin S null; sku S null; msku S null; fnsku S null; title S null; imageUrl S null; brand S null; category S null; owner S null; productOwner S null; status S null; fulfillment S null; currency S null; price D null; stock I null (snapshot, snapshotDate DT); fees D null; length/width/height D null with dimensionUnit S; weight D null with weightUnit S; avgUnits7, avgUnits15, avgUnits30 D null; rating D null; reviewCount I null; siteId S; shopId S.
Rule: any field may be missing; stock never summed across days.

### 4.3 Listing group
groupId S (source group identity); snapshotDate DT; parentAsin S null; members: Listing[]; relationSource S. No guessed joins.

## 5. Shop information

### 5.1 Shop/site record
shopId S; shopName S; siteId S; country S; marketId S; sellerId S; warehouseAssociations: {warehouseId S, name S null}[]; authorizationState S (display only).
Filter: text, country, authorizationState. Join by IDs only. Currently 20 published site records.

## 6. Collection status and actions

### 6.1 Collection capability (server-owned)
capabilityKey E(recentTwoDayAdsSales, todaySpSales, salesYesterdayToday); label S; windowDescription S (server-owned); available B; unavailableReason S null (e.g. initial backfill running).

### 6.2 Collection run
runId S (server-issued); capabilityKey; state E(pending, queued, running, succeeded, partial, failed); progress D null (0-1); startedAt T null; finishedAt T null; errorSummary S null (no credentials); warnings S[].
Request: capabilityKey only. No command, job ID, window or credential from client.
Rules: active run blocks a new request; timeout on request does not imply failure, so status is re-queried.

## 7. Data-contract constraints (all modules)
String IDs; decimal strings; explicit date/timestamp/currency/grain; completeness/source/as-of/warnings; totals and comparison apart from rows; stale responses discarded; errors never replaced by mock data.
