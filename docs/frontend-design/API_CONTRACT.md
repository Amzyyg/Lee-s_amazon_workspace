# YFN Workbench - API Contract (frontend adapter, proposal for parent approval)

Status: PROPOSAL. Written from `src/types/*.ts`, `src/api/*.ts` and `src/api/endpoints.ts` as they exist after the implementation run.
Nothing here was verified against a running service: no backend was contacted and none exists for most of these paths.
Paths, query-parameter names and field names are NON-DESIGN data contracts. The parent may rename them by editing `src/api/endpoints.ts`
and the adapter file of the module, with no design change. Shapes marked MUST are enforced at runtime by the parsers in `src/api/validate.ts`;
a response that violates them is rejected as `invalid` and the UI shows an error state (never mock or partial-looking data).

English/ASCII only. All examples use obviously synthetic values.

## 1. Transport and conventions

| Topic | Rule |
|---|---|
| Base URL | `import.meta.env.VITE_API_BASE`, default `/api`. The dev server has no proxy. |
| Credentials | `fetch(..., { credentials: 'same-origin' })`. No Authorization header, no token handling. Production authentication is parent-owned (X7). |
| Methods | `GET` with query parameters for lookups; `POST` with a JSON body for structured READ-ONLY queries and for the two server-owned actions (collection start, read-only simulations). No PUT, PATCH or DELETE exists in the client. |
| Content type | Requests: `Accept: application/json`; `Content-Type: application/json` only when a body is sent. Responses MUST be JSON. |
| Empty query values | `null`, `undefined` and `''` are not sent as query parameters. Lists repeat the parameter. |
| Identifiers | Always strings (never JSON numbers). |
| Amounts and ratios | Decimal strings matching `^-?\d+(\.\d+)?$` (no exponent, no `+`) or `null`. Never JSON numbers. |
| Ratios | Fractions: `"0.1234"` means 12.34 percent. Relative change uses the same convention (open question Q2). |
| Dates | `YYYY-MM-DD`. Timestamps: ISO 8601 with offset. Client-resolved preset dates are provisional; the server `queryEcho` is authoritative (open question Q1). |
| Counts | `count` is an integer >= 0 or `null` (the source cannot count). `page` and `pageSize` are integers >= 1. |
| Request abort | The client aborts the previous request of the same screen region and ignores late responses. Servers should treat a closed connection as cancellation. |
| Client timeout | Only the collection start request has one (15 s). A timeout is NOT treated as "failed" (see 9). All other requests have no client timeout. |

### 1.1 Error and unavailable semantics (`src/api/http.ts`)

| Condition | Client kind | UI result |
|---|---|---|
| HTTP 501 or 503 | `unavailable` | Explicit "unavailable" state with the reason from the JSON body (`unavailableReason`, else `reason`, else `message`, else `title`). |
| Other non-2xx | `http` (status kept) | Error state with status and the same reason fields, plus Retry. |
| Body is not JSON | `invalid` | Error state ("invalid response"). |
| Body breaks a MUST rule | `invalid` | Error state naming the JSON path, e.g. `Invalid response at $.rows[0].metrics.cost.value: ...`. |
| Connection failure | `network` | Error state. |
| Client abort | `aborted` | Ignored silently (a newer request exists or the screen closed). |
| Client timeout | `timeout` | Error state; for collection start it means "launch not confirmed". |

On any error the client keeps previously loaded data of the same query region visibly marked (refresh failed / stale) and never substitutes other data.
A server that cannot serve a capability SHOULD answer 501 or 503 with `{ "unavailableReason": "..." }`. A 200 with `completeness: "unavailable"` is also rendered as unavailable (it must still carry `rows: []` and the full `queryEcho`).

## 2. Response envelope (CONTENT_SCHEMA 0.2)

List responses (`ListEnvelope`) and single-item responses (`ItemEnvelope`) share this metadata. Fields marked MUST must be present.

| Field | Type | Rule |
|---|---|---|
| `source` | string | MUST. Source interface or dataset identity. For sales it MUST equal the requested source id (section 6). |
| `asOf` | timestamp or null | MUST (nullable). Freshness of the data. |
| `grain` | string | MUST. e.g. `day`, `campaign`, `adGroup`, `target`, `searchTerm`, `placement`, `asin`, `listing`, `shop`, `snapshot`, `dataset`, `run`. |
| `currency` | string or null | MUST (nullable). ISO code; mixed currencies are reported per totals line / per row. |
| `completeness` | `complete` / `partial` / `unavailable` | MUST. `partial` shows a coverage banner; `unavailable` shows the reason. |
| `coverage` | object or null | `{ expected: {start,end}\|null, coveredDays, expectedDays, missingDates[], sources[{source,coveredDays,expectedDays,missingDates[],asOf,note}] }`. |
| `warnings` | string[] | Optional (default empty). Shown in the provenance popover. |
| `unavailableReason` | string or null | Why a capability is off. |
| `rows` (list) / `item` (item) | array / object or null | Visible rows only. `item: null` means "not found / empty". |
| `count` (list) | integer or null | Full-scope count, separate from `rows.length`. |
| `page`, `pageSize` (list) | integers >= 1 | MUST. |
| `totals` (list, where defined) | `CurrencyTotals[]` or null | Full-scope totals, one entry per currency: `{ currency, metrics, comparison }`. Separate from rows. The client never sums rows. |
| `comparison` | object or null | `{ enabled, currentPeriod:{start,end}\|null, previousPeriod:{start,end}\|null, unavailableReason }`. Metadata only; per-metric values are in `comparison` maps. |
| `queryEcho` | object | MUST. The applied query as the server understood it (section 2.3). |

### 2.1 Metric value (CONTENT_SCHEMA 0.3) - MUST be consistent

`{ "value": "12.50" | null, "state": "present" | "zero" | "missing" | "unknown" }`

| state | value |
|---|---|
| `present` | decimal string (MUST be non-null; may be negative, e.g. organic orders) |
| `zero` | numerically zero decimal string (`"0"`, `"0.00"`) |
| `missing` | `null` (MUST) |
| `unknown` | `null` (MUST) - e.g. returns when return data is absent |

A metric map (`metrics`) lists only the metrics the source provides. A key that is absent means "not provided by the source" and is rendered "Not provided"; it is different from a present key whose state is `missing`.
Division by zero MUST be `missing` or `unknown`, never `zero`.

### 2.2 Comparison value (CONTENT_SCHEMA 0.4) - MUST be consistent

`{ current, previous, baselineState: "present" | "zero" | "missing", absoluteChange, relativeChange }` (all decimal strings or null)

| baselineState | rule |
|---|---|
| `present` | `previous` non-null |
| `zero` | `previous` numerically zero; `relativeChange` MUST be null (shown "from 0") |
| `missing` | `previous`, `absoluteChange`, `relativeChange` MUST all be null (shown "No baseline", never 0) |

`absoluteChange` MUST be null when `current` is null.

### 2.3 queryEcho rule (replaces the former client-side fallback)

`queryEcho` MUST be a JSON object that mirrors the request: every key the client sent with a non-empty value MUST be present with a value of the same JSON kind
(string, number, boolean, array, object). A key may be `null` to say "the server did not apply this filter" (the scope chips then show it as dropped).
Keys the client sent as `null`, `""` or `[]` may be omitted. A missing echo or a missing non-empty key makes the response `invalid`; the client no longer
fills the echo from its own request. Servers that normalize values (for example resolve preset dates) put the normalized values in the echo; the UI shows the echo.
Endpoints with no query (options, capabilities, collection status) need no echo.

## 3. Capabilities

`GET /capabilities` -> `{ "capabilities": [ { "key": string, "available": boolean, "unavailableReason": string|null } ] }`

Keys the UI gates on: `ads.sim.queryCompare`, `ads.sim.singleSearchTermRemoval`, `ads.sim.batchSearchTermRemoval`, `ads.sim.batchTargetRemoval`.
A simulation Run button is enabled only when the key is declared and `available` is true. Undeclared, loading, failed or unavailable all keep it disabled with the reason as visible text.
Collection actions are gated by the collection status (section 9), not by this endpoint.

## 4. Advertising (`src/api/advertising.ts`)

Shared request types are in `src/types/advertising.ts`. `AdsScope` = `{ adType: "all"|"SP"|"SB"|"SD", campaignState: "all"|"enabled"|"paused"|"archived", targetingMode: "all"|"manual"|"automatic", preset, startDate, endDate, shopIds[], siteIds[], campaignText, campaignIds[], portfolioIds[], ownerIds[], comparisonEnabled }`.

| Legacy behavior | Method and path | Request | Response |
|---|---|---|---|
| Options | `GET /ads/options` | - | `{ shops, sites, portfolios, owners, campaigns: OptionSet, asOf }` |
| Overview | `POST /ads/overview/query` | `AdsScope` | Item envelope: `item = { totals: CurrencyTotals[], trend: TrendSeries[], coverage }` |
| Campaign list | `POST /ads/campaigns/query` | `AdsScope + { sort: {field,direction}\|null, page, pageSize }` | List envelope with `totals` (full scope), `count`, `comparison` |
| Category summaries | `POST /ads/categories/query` | `AdsScope` | List envelope of `{ category, campaignCount\|null, totals }`, any subset of the six categories |
| Grouped report (one category) | `POST /ads/categories/{category}/campaigns/query` | campaign-list request + `category` | Same as campaign list |
| Campaign identity detail | `GET /ads/campaigns/{marketId}/{campaignId}?startDate&endDate` | durable address (4 inputs only) | Item envelope: `item = { identity, overview\|null }` |
| Detail subsets | `GET /ads/campaigns/{marketId}/{campaignId}/{subset}?startDate&endDate&adGroupId&targetId&sortField&sortDirection&page&pageSize` | subset in `adGroups, products, keywords, targets, searchTerms, placements` | List envelope with `totals` |
| Usage evidence | `GET /ads/campaigns/{marketId}/{campaignId}/usage-evidence?startDate&endDate` | address | List envelope of evidence items |
| Keyword options | `GET /ads/keyword-options?text&marketId&campaignId` | text >= 2 chars | An `OptionSet` (NOT wrapped in an envelope) |
| Term groups | `POST /ads/terms/groups/query` | `TermScope + { kind: "targets"\|"searchTerms" }` | List envelope of groups |
| Global keyword / search-term comparison | `POST /ads/terms/items/query` | `TermScope + { kind, groupKey\|null, sort, page, pageSize }` | List envelope of items with `totals` |
| Simulations (4) | `POST /ads/simulations/{simulationType}` | `SimulationRequest` | Item envelope: `item = SimulationResult` |

Notes that are part of the contract:

- **Identity.** Campaign identity is `marketId + campaignId` (strings). `adType` in `SP|SB|SD`, `targetingMode` in `manual|automatic|unknown`, `targetingCategory` in `automatic|broad|phrase|exact|mixed|unclassified`. Other values are rejected as invalid.
- **State vs delivery.** `status = { stateCode, deliveryStatus, observedAt, source, overriddenByParent, parentStateCode, parentObservedAt }`. `stateCode` and `deliveryStatus` are independent strings or null; unknown stays null (not invented). `overriddenByParent` is true when a newer parent paused/archived state overrides an older child state (UI shows "Parent paused (newer)").
- **Metrics.** Keys: `dailyBudget, cost, impressions, clicks, adOrders, adSales, ctr, cvr, acos, cpc, cpa, roiOrRoas, costShare, clicksShare, ordersShare`. `dailyBudget` is the last known value as of the end date, counted once per campaign in `totals`. Aggregate ratios in `totals` are computed by the server from aggregate numerators and denominators. ROI/ROAS and CPA definitions are the parent's (DQ-03).
- **Detail address.** The durable address carries only `marketId`, `campaignId`, `startDate`, `endDate`. In-page narrowing sends stable IDs only: `adGroupId` and `targetId`. `targetId` accepts a keyword id or a product/auto target id (both are stable IDs); names are never used.
- **Placements** are returned with their own `totals` and are never merged into campaign or product facts.
- **Products** carry `productState` and `adGroupState` as two separate provenance objects.
- **Term items.** Each item MUST carry `itemKey` (server-issued, stable within the scope), `kind`, `text`, `origin` (`manual|automatic`), `sourceFamily` (`keyword|productTarget`), `campaignId`, `groupKey`, `targetId` (nullable), `relationToCurrent` (`current|related|null`), `metrics`, optional `related = { relatedCampaignCount, relatedMetrics }`, and `sourceDetail` (flat map label -> string or null).
- **groupKey** format: `campaignId + ":" + (adGroupId or "-")`.
- **Campaign option ids** for the term-analysis campaign picker (`options.campaigns`) are composite: `marketId + ":" + campaignId` (market id has no colon; campaign id is everything after the first colon). Open question Q4.
- **Search-term rows in campaign detail** have no `itemKey` in the contract. The client builds one from stable ids, source family and text (`utils/termKeys.ts`). Proposal: add `itemKey` to search-term rows; the client will then prefer it.
- **Removal simulations** require a `targetId` per item (open question Q5). The client sends only eligible items; the server's `excludedItems` stays authoritative.

### 4.1 Simulations (read-only)

`SimulationRequest = { simulationType, scope: { startDate, endDate, shopIds[], siteIds[] }, marketId|null, campaignId|null, query|null, items: [ { itemKey, text, targetId|null, campaignId, adGroupId|null, sourceFamily } ] }`
`simulationType` in `queryCompare`, `singleSearchTermRemoval`, `batchSearchTermRemoval`, `batchTargetRemoval`.

`SimulationResult` MUST have `mode: "what-if"` (anything else is rejected), `simulationType` equal to the requested one (else rejected), `combined = { before, removed|null, after|null }`, `groups[] = { groupKey, campaignId, ..., matchedItemCount|null, metrics }`, `matchedSourceCoverage|null`, `deduplication = { inputCount, uniqueCount, duplicatesRemoved }|null`, `excludedItems[] = { itemKey, reason }`, `warnings[]`, `asOf`.
Simulation metric keys: `cost, impressions, clicks, adOrders, adSales, ctr, cvr, acos, cpc, cpa`.
The contract has no field that can change a bid, budget, keyword, negative or ad. Servers MUST NOT mutate anything in response to these POSTs. If the capability is not deployed, answer 501/503 (the UI shows the reason and never calculates a result itself).

## 5. Data exploration (`src/api/dataExplorer.ts`)

| Method and path | Request | Response |
|---|---|---|
| `GET /data/datasets?text&layer` | `layer` in `raw, core, mart` (omitted = all) | List envelope of `Dataset` |
| `GET /data/datasets/{datasetId}` | - | Item envelope of `Dataset` (NEW in this run: reads one dataset by id so protection is known even when a catalog search does not list it) |
| `GET /data/datasets/{datasetId}/schema` | - | List envelope of `DatasetField` |
| `GET /data/datasets/{datasetId}/preview?page&pageSize` | - | List envelope of preview rows plus `fields: string[]` and `recordOrderingRule` |

- `Dataset = { datasetId, displayName, layer: raw|core|mart, description, isProtected, protectionReason, rowCountEstimate, recordOrderingRule, freshnessAsOf, allowlisted }`. A response that contains a dataset with `allowlisted: false` is rejected as invalid (the allowlist is a server rule; there is no SQL or free-form input anywhere in the client).
- `DatasetField = { fieldName, dataType, explanation|null, isRedacted, nullable }`.
- A preview row is a map `fieldName -> cell`; a cell is `{ valueState, display, fullValue|null, isJson, length|null }` with `valueState` in `present, null, emptyString, unknown, redacted, zero`. MUST rules:
  - `null` and `redacted` cells have `fullValue: null` (a redacted value must never be sent);
  - an `emptyString` cell has `fullValue: ""`;
  - `present` and `zero` cells have a non-null `fullValue`;
  - when `length` is given it is the UTF-16 code-unit length of `fullValue` (JavaScript `String.length`, .NET `string.Length`) and the lengths MUST match, otherwise the value looks truncated and the response is rejected;
  - `display` may be shortened; `fullValue` never.
- Dataset ids appear in URL paths and are percent-encoded by the client. Layers are `raw/core/mart`; legacy schema names are rejected.
- "Re-query" in the UI repeats these GETs. It never starts a collection.

## 6. Sales performance (`src/api/sales.ts`)

| Method and path | Request | Response |
|---|---|---|
| `GET /sales/options` | - | `{ sites, shops, owners: OptionSet, asOf }` |
| `POST /sales/{source}/query` | `SalesQuery` | List envelope of sales rows + `totals` + `sourceCoverage` |

`{source}` is `salesAnalysis` or `productAnalyzeMultiIndex`. They are two separate sources and are never merged or relabeled. The response MUST name the requested source:
`source` (envelope) = `salesAnalysis/page` or `productAnalyzeMultiIndex/page`, every `rows[].identity.sourceId` equals it, and `sourceCoverage.sourceId` (when present) equals it; otherwise the response is rejected as invalid.
Semantic mapping of fields per source is the parent's (DQ-01); the client assumes one row shape and explains missing fields through `sourceCoverage`.

`SalesQuery = { source, preset, startDate, endDate, includeToday, siteIds[], shopIds[], ownerIds[], asinSkuTerms[], comparisonEnabled, sort|null, page, pageSize }`. `asinSkuTerms` has one entry per input line (trimmed, unique, at most 200 in the client; fuzzy matching is server-side).

Row: `{ identity: { sourceId, shopId, siteId, marketId|null, asin|null, sku|null, owner|null, currency }, metrics, comparison|null }`.
Metric keys: `netProfit, netMargin, units, sales, actualSales, orders, organicOrders, adOrders, impressions, clicks, ctr, cvr, adSpend, cpc, acos, acoas, refunds, refundRate, refundAmount, returns, returnRate`.
Server-owned definitions the UI states in hints: `netProfit` = source net gross profit in the source currency; `actualSales` = source discounted sales (not sales minus refunds); `organicOrders` = same-source orders minus ad orders, `missing` if either is missing, may be negative; `adSpend` uses the absolute cost convention; `refundAmount` = source refund sales; `returns` and `returnRate` are `unknown` (not `zero`) when return data is absent.
`sourceCoverage = { sourceId, fieldsAvailable[], fieldsMissing[{field, reason}], datesCovered: Coverage|null, asOf }`.

## 7. Listings (`src/api/listings.ts`) and shops (`src/api/shops.ts`) - local API exists

| Method and path | Query parameters | Response |
|---|---|---|
| `GET /listings/options` | - | `{ owners, statuses, sites: OptionSet, asOf }` |
| `GET /listings` | `text, asin, sku, owner, status, siteId, page, pageSize` | List envelope of `Listing` |
| `GET /listings/{listingId}` | - | Item envelope of `Listing` (used for deep links to a listing that is not on the visible page) |
| `GET /listings/{listingId}/group` | - | Item envelope of `ListingGroup` |
| `GET /shops/options` | - | `{ countries, authorizationStates: OptionSet, asOf }` |
| `GET /shops` | `text, country, authorizationState, page, pageSize` | List envelope of `ShopRecord` |

- The parameter names above are PROPOSALS for the existing local API; the parent aligns them (DQ-02, DQ-04). A filter the source does not support is declared by an `unavailable` option set and the UI disables the field with the reason. If a URL still carries such a filter, the server echoes it as `null` and the scope chips show it as dropped.
- `Listing` fields: `listingId, asin, parentAsin, sku, msku, fnsku, title, imageUrl, brand, category, owner, productOwner, status, fulfillment, currency, price, stock, stockSnapshotDate, fees, length, width, height, dimensionUnit, weight, weightUnit, avgUnits7, avgUnits15, avgUnits30, rating, reviewCount, siteId, shopId, groupId`. Every field except `listingId, siteId, shopId` may be `null` (missing, never zero). `stock` is a snapshot quantity and is never summed; `stockSnapshotDate` says which day. Dimension and weight values travel with their unit fields; a value without a unit is shown as "unit unknown".
- `ListingGroup = { groupId, snapshotDate|null, parentAsin|null, relationSource, members: Listing[] }` - source group identity and snapshot date, no guessed joins.
- `ShopRecord = { shopId, shopName, siteId, country, marketId, sellerId, warehouseAssociations: [{warehouseId, name|null}], authorizationState }`. The shop inspector is keyed by `shopId + ":" + siteId`. Joins use ids, never parsed names. `authorizationState` is display only.
- No endpoint creates, edits or deletes a listing, shop or authorization.

## 8. Option sets

`OptionSet = { state: "available" | "empty" | "unavailable", options: [ { id, label, source } ], unavailableReason|null }`. `empty` ("No options") is different from `unavailable` (field disabled with the reason).

## 9. Fixed collection (`src/api/collection.ts`)

| Method and path | Request | Response |
|---|---|---|
| `GET /collection/status` | - | Item envelope: `item = { capabilities[], latestRuns[], backfill: {active, description}\|null, checkedAt }` |
| `POST /collection/runs` | `{ "capabilityKey": "recentTwoDayAdsSales" \| "todaySpSales" \| "salesYesterdayToday" }` and nothing else | Item envelope: `item = CollectionRun` (the accepted run) |
| `GET /collection/runs?page&pageSize` | - | List envelope of `CollectionRun` (history) |

(`endpoints.collection.run(runId)` is defined but no adapter calls it; reserved.)

- `capabilities[] = { capabilityKey, label, windowDescription, available, unavailableReason|null, activeRunId|null }`. The window text is server-owned; the client never sends a window, command, job id, credential or date.
- `CollectionRun = { runId (server-issued), capabilityKey, state: pending|queued|running|succeeded|partial|failed, progress: "0".."1" decimal|null, requestedAt, startedAt, finishedAt, errorSummary|null (no credentials), warnings[] }`.
- **Start gating in the client.** Start is enabled only when the status is loaded, the capability is declared and `available`, no run of that task is active (`activeRunId` set, or a listed run in an active state), and no accepted-but-unlisted run or unconfirmed launch is held. During the initial backfill the server sets `available: false` with `unavailableReason`; the client shows that reason.
- **Accepted run.** After a successful `POST`, the returned run keeps the task marked active until `GET /collection/status` lists that `runId` (then the status is authoritative) or 60 s pass.
- **Timeout / network error on start** (15 s client timeout): the launch is treated as UNCONFIRMED, Start stays disabled for up to 60 s and the status is re-read (5 s polling while anything is active or unconfirmed, 60 s otherwise). It is never shown as failed.
- A definite rejection (any HTTP error) is shown as a start error with the server reason. The server SHOULD answer 409 when a run of the task is already active.
- The status response MUST be cheap and idempotent: it is polled from every page by the status pill.
- These actions request a source collection owned by the server. They are never presented as ERP changes.

## 10. Open questions for the parent (unchanged by this run, plus new ones)

Carried from `reports/opus-design.md`: Q1 business time zone, Q2 ratio encoding, Q3 mixed-currency totals (per-currency lines vs FX), Q4 composite campaign option ids, Q5 search-term identity and `targetId` requirement, Q6 server-side refresh capability, Q7 queryEcho shapes (now defined in 2.3), Q8 capability flags, Q9 listing filter support (DQ-04), Q10 limits (max date span, 200 terms, page sizes 25/50/100/200), Q11 ROI vs ROAS (DQ-03), Q12 sales source grains and sort fields (DQ-01), Q13 external image URLs, Q14 authentication.

New in this run:
- N1 Confirm the strict `queryEcho` rule (2.3). It is stricter than before: a missing echo is now an invalid response.
- N2 Confirm `GET /data/datasets/{datasetId}` (section 5).
- N3 Confirm the cell `length` unit (UTF-16 code units) and the null/redacted/emptyString `fullValue` rules.
- N4 Confirm that sales responses repeat the requested source id in `source`, `rows[].identity.sourceId` and `sourceCoverage.sourceId`.
- N5 Add `itemKey` to campaign-detail search-term rows (section 4).
- N6 Confirm that `targetId` in detail subsets accepts keyword ids as well as target ids.
