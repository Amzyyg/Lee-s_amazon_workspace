# Overview anomalies — implementation contract

Status: enabled locally on 2026-10-31 14:06 +08 after explicit user authorization. API5080 PID25004 serves the new build, Vite17388/tunnel2876 unchanged. Real mart GETs and frontend parsing verified; data remains partial (EU turnover cannot be fully assessed), browser acceptance not performed. Activation details below supersede the original pre-activation delivery notes.

## Scope and ownership

- Add `/overview/anomalies` under the Overview navigation group, keeping `/overview` intact. Three tabs: turnover, net profit, advertising.
- Replace the wide desktop dock + section panel with one compact, collapsible navigation rail. Preserve all links, nested settings, dynamic operations projects and mobile drawer. Use the existing visual language and dependencies.
- Backend owns only backend source/checks. Frontend owns only frontend source/checks. Parent owns this contract and project records.
- Read existing mart only. Implementation made no migration, collector, credential, provider or scheduler changes. API activation was separately authorized and completed below; no browser use.

## Grounded sources

- `mart.fba_inventory_current`: `source_account`, `region` (actual UK/EU), `warehouse_id`, `asin`, `available`, `published_at`, product/image fields, and stable source location `batch_id/page_no/ordinal`. Current FBA only, not domestic, reserved or inbound stock.
- `mart.shops`: exact `(source_account,market_id)` maps to `warehouse_id` and `country_code`. Actual published sample has UK warehouses 21/37 and EU warehouses 22/38. Do NOT hardcode these IDs or derive identity from display names. Several country markets reference the same EU warehouse.
- `mart.reporting_sales_daily`: only `source_key='salesAnalysis' AND dimension='asin'` (072). Fields `units`, `sales`, `net_profit`, `impressions`, `clicks`, `ad_orders`, `ad_spend`, currency, business_date, source_account, market_id, asin. Never combine overlapping dimensions or source 070.
- `collectors/reporting_project.py` maps `net_profit` to `salesNetProfit` (or its Amount.currencyAmount), not `salesGrossProfit`; sales is `orderProductSales`; units is `unitsOrdered`; advertising fields are the source's consolidated ASIN advertising measures. Use absolute ad spend consistently with the existing sales report convention.
- `mart.reporting_ad_daily`: campaign report_kind only for campaign metrics; product report_kind only for exact related-ASIN identities, not to allocate a multi-product campaign's cost to each ASIN. Source identity includes account, market, ad_type, campaign_id and currency.
- `mart.reporting_coverage`, `mart.fba_publications`, `mart.listings`, `mart.exchange_rates` provide publication coverage, identity/title/image and monthly account-scoped FX. No raw reads from the business API.
- Actual read-only discovery: raw107 preview first 5 then all 97 currently published pages (final short page), 977 FBA records across two UK/two EU warehouses; no ASIN delimiter sample found. Raw072 first 5 pages yielded separate salesNetProfit and salesGrossProfit with real zero and negative values. Mart shops all 20 rows inspected. A later raw072 pageSize200 request returned HTTP500 and supplied no evidence. These samples are not proof of historical completeness.

## Scope, dates, stock and missing values

- `businessDate` is Asia/Shanghai today; `endDate` is yesterday (businessDate-1), never unfinished today. d7 = endDate-6..endDate, d14 = endDate-13..endDate; preceding seven days = endDate-13..endDate-7. The displayed current stock timestamp is separate; do not imply historical stock.
- ASIN identity = `(source_account, region, asin)`. Never combine source accounts. UK and EU never mix.
- Aggregate current available stock directly from physical inventory rows once, before any shop join. A warehouse referenced by 8 marketplaces must NOT multiply its inventory 8 times. Preserve multiple real SKU/FNSKU stock rows. Deduplicate only exact source locations if necessary; do not collapse different records by ASIN or equal quantity.
- Resolve sales-market region through the exact same-account shop warehouse mapping to current FBA warehouse region. An ambiguous/unmapped region remains unassessable. Use source warehouse association, not a guessed country list (the current source even associates TR with an EU warehouse).
- Region sales aggregate the markets associated with the region and the ASIN. Expected market membership should use actual same-account listing/fact evidence; an absent market-day is NOT automatically zero. Missing numeric fields or unavailable required source days remain null. A published all-market 072 coverage row without market_id alone does not prove every marketplace is complete.
- Keep observed explicit zero separate from no record. A missing day breaks a no-sales streak and prevents asserting a full 3/7/14-day average. Mark/explain insufficient coverage and report unassessable counts; never show a clean bill of health when evaluation was incomplete.
- Use decimal backend calculations and decimal strings in JSON. Ratios are fractions (0.02 means 2%); round only for display, not threshold comparison.
- Regional ASIN money: GBP for UK, EUR for EU, converting each source month/account using existing Currency helpers before aggregation. Missing or conflicting FX makes the affected money/ratio unknown, not a mixed-currency sum. Metric counts are not converted. Campaign money/CPA always remains original currency.

## Rules

Multiple matches on one identity/window are returned as multiple ruleCodes on one row.

The local source also returns `ruleMatchCounts` for the rule index: one count for `all` and one per applicable rule, after section/region/ASIN scope, **before** rule selection and pagination. Counts are confirmed matching records at the section’s existing identity/window grain, not unique ASINs, healthy objects or exposure estimates. A multi-rule record counts once in `all` and once for each matched rule. `total` remains the selected rule’s count; missing coverage is still reported separately. The previous API omits this field, so the UI leaves the counts undisplayed on that version.

### Turnover (regional ASIN, periodDays null; dailySales always seven dated entries)

- Weighted daily units = `(sum(last3)/3)*0.30 + (sum(last7)/7)*0.60 + (sum(last14)/14)*0.10`. This is the user's weighted score, not a statistical confidence interval. Require known, nonnegative complete units inputs.
- Sellable days = current available / weighted daily units.
- `slowStock`: sellable days strictly >90. If known positive stock and weighted daily units=0, state is infinite and qualifies; never encode Infinity as a JSON number.
- `noSales4d`: current available >10 and at least four consecutive known zero-unit days ending at endDate. Count up to 14 inspected days; UI states capped streak when it reaches 14. Do not infer earlier history.
- `lowStock`: finite sellable days strictly <15, including zero available with positive daily demand. Negative/unknown stock is not a valid denominator input.
- All turnover rows include seven dated sales values and seven-day consolidated ASIN ad impressions/clicks/CTR/orders/CVR/spend. Include seven-day sales/netProfit/netMargin, especially for low stock. Missing ad/profit evidence does not hide a valid stock alert.

### Net profit (regional ASIN, proposed initial defaults)

- Evaluate d7 and d14 separately, return periodDays=7/14.
- `netLoss`: netProfit <0 (also valid when sales=0).
- `lowNetMargin`: sales>0 and netMargin=netProfit/sales <0.05.
- `marginDrop`: d7 netMargin at least 0.05 lower than preceding seven-day netMargin, both sales denominators positive and complete; only on periodDays=7 row.
- Display sales, NET profit, NET margin, prior-seven-day margin where applicable, and advertising spend/TACOS as context. No gross-profit substitution or double deduction of ad cost.

### Advertising

- Campaign identity includes original currency. d7 and d14 separately:
  - `clicksNoOrders`: clicks>30 and adOrders=0.
  - `lowCvr`: clicks>0 and adOrders/clicks <0.02 (no extra minimum-click gate invented).
  - `highCpa`: adOrders>0 and adSpend/adOrders >20, in original currency. Zero-order CPA is undefined, not 0; it remains covered by other rules.
- ASIN regional d7 and d14: `highTacos` when sales>0 and adSpend/sales>0.15. TACOS uses total ASIN sales, NOT attributed advertising sales/ACOS. Unknown/zero denominator is not a fabricated percentage.
- Campaign rows display same-window impressions/clicks/CTR/adOrders/CVR/adSpend/CPA, original currency, campaign name, market and related ASINs. Campaign names/ASINs are labels only, never keys.

## HTTP contract (fixed for both implementers)

`GET /api/overview/anomalies?section=turnover&region=all&asin=&rule=all&page=1&pageSize=50`

- section: turnover|profit|advertising; default turnover.
- region: all|UK|EU; default all.
- asin: trimmed uppercase literal ASIN substring, max 50 characters. Campaign filter uses exact product evidence from that campaign in the same window; no first-ASIN guess. Empty matches all.
- rule: all or one applicable rule code above. Invalid section/region/rule/page/pageSize ->400 with `{title,detail}`. Page 1..100000, pageSize 25|50|100, default50.
- Filter and count BEFORE pagination; deterministic ordering by rule priority, sourceAccount, region, asin/campaign identity, periodDays. Do not truncate the source cohort to a page before calculating.
- Response is a standalone object (not the old overview envelope):

```typescript
interface AnomalyResponse {
  queryEcho: { section: 'turnover'|'profit'|'advertising'; region: 'all'|'UK'|'EU'; asin: string; rule: string; page: number; pageSize: number }
  businessDate: string; endDate: string; stockAsOf: string|null
  windows: { d7: {start:string;end:string}; d14: {start:string;end:string} }
  total: number
  completeness: 'complete'|'partial'|'unavailable'
  quality: { assessedCount:number; unassessableCount:number; reasons:string[] }
  warnings: string[] // English factual text from backend; UI may render readable localized reason keys separately
  rows: AnomalyRow[]
}
interface AnomalyRow {
  key:string; kind:'asin'|'campaign'; sourceAccount:string; region:'UK'|'EU'
  asin:string|null; title:string|null; imageUrl:string|null
  campaign: { marketId:string; campaignId:string; adType:string; name:string|null; asins:string[] }|null
  ruleCodes:string[]; periodDays:7|14|null; currency:string|null
  available:string|null; weightedDailyUnits:string|null; sellableDays:string|null
  sellableDaysState:'finite'|'infinite'|'missing'; zeroSalesDays:number|null
  dailySales:{date:string;units:string|null}[]
  metrics: { impressions:string|null; clicks:string|null; ctr:string|null; adOrders:string|null; cvr:string|null; adSpend:string|null; cpa:string|null; sales:string|null; netProfit:string|null; netMargin:string|null; tacos:string|null }
  previousNetMargin:string|null
  coverage: {state:'complete'|'partial'|'unavailable'; missingDates:string[]; reasonCodes:string[]}
}
```

All listed keys are required (nulls explicitly present); keys not applicable to campaigns are null/empty. `assessedCount` is the TOTAL evaluated cohort of identities/windows after region/ASIN filtering, before rule filtering; `unassessableCount` is its SUBSET with at least one unevaluable applicable rule, not an additional count to add. A row may still trigger a different assessable rule. Total is matched rows after rule filtering. Unmapped evidence is filter-aware, counted per applicable 7/14-day window, and never guessed into a region. Valid alerts with incomplete other rules are partial, not wholly unavailable.

`quality.reasons` and row `reasonCodes` stable codes: `missingSalesDays`, `missingSalesValues`, `missingStock`, `unmappedMarket`, `missingFx`, `missingAdDays`, `missingAdValues`, `unverifiedMarketCoverage` (only those actually applicable). Unknown codes remain visible. Backend failures are honest errors, never a success containing empty rows. No background polling or write endpoint.

## UI acceptance

- Compact navigation frees meaningful desktop space, all existing destinations remain reachable, mobile drawer and collapse remain usable.
- Overview group has Overview and Anomalies entries; existing overview data/queries untouched.
- Three anomaly tabs; UK/EU filter; ASIN search; rule filter; page control; manual read-only refresh.
- Visibly show d7/d14 dates, current-stock timestamp, weighting formula, proposed profit thresholds, regional FX vs original campaign CPA, and partial/unknown data warnings (details may be collapsible).
- Turnover rows show daily units for each of last seven dates, stock/days/trigger and ad evidence. Low-stock rows include net profit and margin. Dense readable tables/cards; no fake data.
- Distinguish loading, endpoint unavailable, error/retry, no matched alerts, and incomplete evaluation. Abort/discard stale requests on every query change. Do not claim old backend has the new route.

## Minimal verification and delivery

- Backend Release build --no-restore and focused offline suite for weights, strict boundaries, real zero vs missing, streak gaps, UK/EU isolation, shared-warehouse stock not multiplied, currencies/CPA, net profit and pagination. Do not run the full unrelated suite.
- Frontend typechecked build, focused anomaly adapter/UI logic and affected navigation checks. No browser without user authorization.
- Verify route/DTO agreement and recorded logs. Source completion, API activation, real SQL verification, browser acceptance are separate claims.
- Runtime activation was subsequently authorized and completed; see Activation. Do not infer data completeness or browser acceptance from HTTP success.

## Delivery

- Frontend: compact 200px expanded / 56px collapsed single rail replaces the 72+232px dock/panel; 264px mobile drawer retained. All navigation, dynamic projects and nested settings remain. New page `/overview/anomalies`, types/adapter, localized dictionaries and `views/anomalies/` components; old Overview view/query unchanged.
- Backend: new `OverviewAnomalyContracts.cs`, `OverviewAnomalyQueries.cs`, `OverviewAnomalyEvaluator.cs`; Program adds one route mapping, checks Program adds only a focused branch. Read-only mart path; no database migration or collection changes.
- One parent acceptance review resulted in one fresh DeepSeek fix round: exact missing-day semantics, account-scoped empty coverage, currency partials converted before summing, today/endDate distinction, filtered unmapped quality, unknown-currency CPA and negative-unit/4-day/zero-demand handling, region-specific labels, partial status with valid alerts.
- Missing ASIN/campaign rows are NOT zero-filled by other entity facts or a nonempty publication. Only an exact account/interface/market/day projected-empty scope (072 must be asin dimension) can establish an absent entity's zero. Otherwise the window stays unknown. This is intentionally conservative; absence is not a 4-day no-sales finding.
- Backend final Release checks-project build (also compiles API): 0 warnings/errors; focused suite 148/148, networkCalls=0/databaseConnections=0. Logs: current session scratch `anomaly-fix1/build.log`, `checks.log`; the initial 106 checks were superseded.
- Frontend final `npm.cmd run build` includes vue-tsc and passed; anomalies 51/51, shell-navigation 26/26, design-tokens 3/3 passed. Logs in session scratch `logs/`. Existing chunk-size warning remains. Extra `typecheck:tests` exited 2: legacy test declarations/RouteMeta and other unrelated old errors; this round's navigation assertions also use the pre-existing undeclared assert.match pattern. No claim that the full test typecheck passed. Extra mutation check restored the production source; not browser testing.
- Parent cross-contract integration: built the actual frontend parser with Vite SSR and parsed backend production-serializer synthetic turnover (1 row) and advertising campaign (2 rows) responses, preserving all metric strings and correct dates. Passed; output `anomaly-integration/result.json`. This is synthetic contract verification, not SQL/business acceptance.
- Current serving check: Vite5174 AppShell and AnomaliesView source HTTP200 with new markers; new API GET HTTP404. Recorded in `anomaly-serving-check.json`. No runtime restarted. The user must authorize API activation before real anomaly queries are available; no migration or collection is needed for this code.
- Not performed: real SQL/query performance/coverage validation, browser visual/click/responsive or external image loading checks, deployment/activation, Git, provider calls, credential changes or dependency changes.

## Activation — 2026-10-31 14:06 +08

- User explicitly authorized switching the API. Preflight found 5080 stopped and no dotnet process, so this was a start, not termination of historical PID27632. Reused verified build (newer than source); copied only 12 deps-derived runtime files with exact hashes into `tmp/overview-anomalies-activation/deploy-20261031-140154/api`. Previous build kept; no old private configuration restored.
- New PID25004, same Development/loopback5080/backend content root/current configuration. Persistent PI background task `be85b270-8407-40d1-8e3e-6f7cbb96befc` hosts it; not a Windows service, no autostart. Vite17388 and SSH2876 unchanged. Only `local-api.pid` and `apiUpdatedAt` in private runtime record updated with compare/readback guards.
- Health direct/proxy passed. Real three-section GETs all200, initial ~5.4/3.7/3.7 seconds. Business date2026-10-31, endDate10-30, stock timestamp2026-10-30T17:50:20Z. Turnover24 (UK24/EU0), profit67 (UK67/EU0), advertising288 (UK35/EU253); 7/14-day rows are separate, not unique product counts.
- Read every page (1/2/6), 379 result rows, totals and keys unique. Each returned rule's threshold evidence and regional currency checked. EU turnover filter and one real ASIN filter preserved stock/demand/days. All11 saved responses accepted by the actual frontend parser unchanged; no browser involved.
- All sections partial: assessed/unassessable = turnover988/938, profit1966/1866, advertising2950/2258. EU turnover554/554 unassessable; zero displayed EU turnover/profit alerts are NOT evidence of no risk. Missing days/stock/market coverage remain unknown; no forced zero fill or new collection. Historical completeness and independent source-total recomputation not claimed.
- Commands `docs/release/overview-anomalies/01–05*.txt`; receipts in `tmp/overview-anomalies-activation/{prepared,live-check,results-verified,frontend-verified,activated}.json`; real responses in session scratch/anomaly-activation-live. No failed step, no migration/collector/provider/credential/dependency change. Source code and successful offline suites not modified/repeated.
