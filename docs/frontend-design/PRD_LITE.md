# YFN Workbench - PRD Lite (business content only)

Source: FEATURE_EVIDENCE.md (only input). This document states goals, user tasks, functional scope, constraints and acceptance. It deliberately contains NO layout, navigation, ordering of content, grids, hierarchy, responsive behavior or frontend skeleton. All such matters are listed in section 9 as open design questions for Claude Opus.

Stable acceptance IDs (AC-*) are defined here and referenced by FEATURE_CHECKLIST.md. Fields are defined in CONTENT_SCHEMA.md.

## 1. Business goal

Give Amazon operations staff one application to analyze data, advertising, listings, shops and sales performance, with functional equivalence to the legacy application (not visual equivalence). Rebuild on Vue 3 + TypeScript + Vite + Element Plus + Pinia + Vue Router + ECharts, backed by a .NET 10 / PostgreSQL service owned by the parent.

## 2. Users and tasks

The user is an Amazon operations analyst or manager. Tasks:

- T1 Find a dataset, understand its fields, preview rows, judge freshness, and inspect or copy a full value.
- T2 Query advertising campaigns by scope, compare against a previous period, and understand totals and contributions.
- T3 Examine one campaign in depth (groups, products, keywords, targets, search terms, placements).
- T4 Analyze keywords and search terms across campaigns, select items, copy them, and run read-only what-if simulations.
- T5 Analyze sales performance for a scope and compare with a previous period.
- T6 Look up listings and their group details.
- T7 Look up shops/sites and copy identifiers.
- T8 See the status of fixed source-collection tasks and start permitted ones.

## 3. In scope

Data exploration; Advertising analytics (campaigns, overview, targeting classification, campaign detail, global keyword/search-term analysis, simulations); Sales performance; Listing information; Shop information; Fixed collection status and actions; cross-cutting data-state rules and an API adapter contract.

## 4. Out of scope (intentionally excluded)

- X1 AI features (later delivery).
- X2 Any create/edit/delete of ads, orders, products, stock, ERP records, listings, shops, or authorization changes.
- X3 Arbitrary SQL, arbitrary shell commands, client-supplied job IDs.
- X4 Importing React or legacy Python API code; legacy visual equivalence.
- X5 Mock/fabricated business data in the shipped UI.
- X6 New dependencies or other plotting packages without supervisor approval.
- X7 Production authentication (parent-owned, not implemented).

## 5. Global constraints

- ERP sources are read-only. Allowed: local simulation, client-side selection, copy, and server-owned fixed collection requests, none of which may be presented as an ERP mutation.
- Empty, unavailable, partial, zero, null, unknown and redacted are distinct states everywhere.
- All identifiers are strings. Amounts and precise ratios are decimal strings or null. Date, timestamp, currency and grain are explicit.
- Every data response can expose completeness, source/as-of, warnings and unavailable-capability reasons. Totals and comparison metadata are separate from visible rows.
- Obsolete requests are aborted or their responses ignored. HTTP errors and invalid responses are handled. Errors never fall back to mock data.
- No assumption that all historical dates or source fields exist.
- All user-facing strings are English; the parent localizes approved strings later without design change.
- Frontend compilation is not evidence of API or data readiness.

## 6. Functional requirements and acceptance

Each AC is testable; "show" means the information is available to the user, not where or how.

### 6.1 Data exploration (DAT)

- AC-DAT-01 User can search the dataset catalog by text.
- AC-DAT-02 User can inspect a dataset schema: field names and field explanations.
- AC-DAT-03 User can preview records of a dataset.
- AC-DAT-04 Record ordering rule and data freshness (as-of) are stated for each preview.
- AC-DAT-05 User can refresh existing data (a re-query of existing data); this is labeled and behaves distinctly from source collection (see AC-COL-01).
- AC-DAT-06 Protected datasets are distinguishable from unprotected ones, with the reason/handling stated.
- AC-DAT-07 User can inspect the full value of any cell and copy it.
- AC-DAT-08 Null, empty string, unknown and redacted values are visibly distinct.
- AC-DAT-09 Only allowlisted tables are reachable; no arbitrary SQL input exists; no credential is exposed.
- AC-DAT-10 New sources are described using raw/core/mart layers, never the legacy schema.
- AC-DAT-11 Long JSON values and identifiers can be inspected and copied in full; display shortening never alters the underlying value.

### 6.2 Advertising: campaign query and analysis (ADV)

- AC-ADV-01 Campaign options (filter value lists) come from source-backed data.
- AC-ADV-02 Filters: ad type (SP/SB/SD/all); campaign state (enabled/paused/archived/all); targeting (manual/automatic/all); date range; shop/site; campaign identity or text; ownership/portfolio attributes where available.
- AC-ADV-03 Draft filter values are separate from the applied query; date ranges are validated; date presets and reset exist.
- AC-ADV-04 Filtering, sorting, pagination, full-scope totals and comparisons agree with each other for the same applied query.
- AC-ADV-05 Page size is selectable; metric and contribution fields are sortable; total count and query provenance are shown.
- AC-ADV-06 Campaign metrics available: daily budget, cost, impressions, clicks, ad orders, ad sales, CTR, CVR, ACOS, CPC, CPA, ROI/ROAS per source contract definitions.
- AC-ADV-07 Daily budget is the last known value as of the selected end date and is counted once per campaign in totals.
- AC-ADV-08 Contribution shares exist for cost, clicks and orders.
- AC-ADV-09 Aggregate ratios are computed from aggregate numerators and denominators, never as averages of row ratios.
- AC-ADV-10 Campaign identity includes source market ID + campaign ID, name, portfolio, ad type, targeting mode, currency, source state.
- AC-ADV-11 State code and delivery/serving status are separate; budget exhaustion and payment failure are distinguishable; unknown source status is shown as unknown, not invented.
- AC-ADV-12 Flat campaign analysis (one analysis of all campaigns in the applied scope, not split by targeting category) remains available, and so does the classified analysis (AC-ADV-13). Whether they coexist or are alternates is OQ-03/OQ-04.
- AC-ADV-13 Campaigns are classified into automatic, broad, phrase, exact, mixed, unclassified targeting categories, with category summaries.
- AC-ADV-14 Each classification group can be expanded/loaded on demand, retried and paginated independently; one group's state or failure does not affect others. How expansion is presented is OQ-04.
- AC-ADV-15 User can inspect keyword/targeting usage evidence for a campaign.
- AC-ADV-16 Current period vs previous equally scoped period comparison with absolute and relative change.
- AC-ADV-17 A missing baseline is distinct from a zero baseline; missing comparison data is never shown as zero.
- AC-ADV-18 Overview provides aggregate metrics and date trends for exactly the applied scope.
- AC-ADV-19 User chooses which metrics to trend and can inspect source coverage and the comparison periods.
- AC-ADV-20 A campaign detail can be reached by a durable source-ID address, preserves date scope, and works in a new window without leaking unrelated filters.

### 6.3 Advertising: campaign detail (ADV)

- AC-ADV-21 Detail shows identity, state and freshness.
- AC-ADV-22 Detail shows overview metrics and trends.
- AC-ADV-23 Detail covers ad groups.
- AC-ADV-24 Detail covers advertised products.
- AC-ADV-25 Detail covers keywords.
- AC-ADV-26 Detail covers product targeting and automatic targeting.
- AC-ADV-27 Detail covers search terms.
- AC-ADV-28 Detail covers placements; placement figures are never summed with campaign/product facts.
- AC-ADV-29 Subsets can be narrowed to a group or target using stable IDs, never names.
- AC-ADV-30 Product state is shown separately from ad-group state.
- AC-ADV-31 Ad status shows observation time and source; an older child LIVE is never treated as newer than a paused parent state.

### 6.4 Advertising: global keyword and search-term analysis (ADV)

- AC-ADV-32 Manual vs automatic origin is preserved on every keyword/search-term item.
- AC-ADV-33 User can search and select keywords.
- AC-ADV-34 Current campaign vs related campaigns comparison is available.
- AC-ADV-35 Source-level detail is available.
- AC-ADV-36 Selection can span groups.
- AC-ADV-37 Search-term results keep their source family (keyword-sourced vs product-target-sourced).
- AC-ADV-38 Selection persists while changing group/page within the supported scope; a warning appears when a selected item belongs to another group.
- AC-ADV-39 Copy outputs the actual selected text and identities.
- AC-ADV-40 Items with missing target IDs can be copied but cannot take part in identity-dependent simulations; the reason is stated.

### 6.5 Advertising: read-only simulations (ADV)

- AC-ADV-41 Simulation: compare a search query across campaigns/groups.
- AC-ADV-42 Simulation: estimate removing a single search term.
- AC-ADV-43 Simulation: estimate removing selected search terms across groups.
- AC-ADV-44 Simulation: estimate removing selected keyword/product targets.
- AC-ADV-45 Results include before, removed and after metrics; per-group and combined selected-group results; matched source coverage; deduplication outcome.
- AC-ADV-46 No simulation mutates bids, budgets, keywords, exclusions or live ads; no control implies it does.
- AC-ADV-47 What-if results are clearly separated from measured business data.
- AC-ADV-48 Selection supports clear, remove-one, retry and error handling; all interactions are keyboard-accessible.
- AC-ADV-49 If the backend capability is unavailable, execution is disabled with an explicit reason; no calculated fake result is ever produced.
- AC-ADV-50 Every legacy advertising behavior has a functional equivalent: options, overview, campaign list, targeting-category summaries, campaign identity detail, keyword options, global keyword comparisons, grouped reports, search-term comparison, single search-term simulation, batch search-term simulation, batch targeting simulation. URL names are not mandated.

### 6.6 Sales performance (SAL)

- AC-SAL-01 Filters: business date range, site, shop, responsible owner, multiline ASIN/SKU terms with fuzzy matching.
- AC-SAL-02 Date presets, and explicit choice to include or exclude today.
- AC-SAL-03 Source identity, currency and aggregated metrics are shown.
- AC-SAL-04 Totals, ratios and previous-period comparison cover the full scope, never only the visible rows.
- AC-SAL-05 Loading, invalid query, retry, missing data and stale-scope conditions are handled and distinct.
- AC-SAL-06 Net profit (source net gross profit, source currency preserved) and net margin.
- AC-SAL-07 Units, sales, and actual sales (source discounted sales; NOT sales minus refunds).
- AC-SAL-08 Orders; ad orders; organic orders (same-source orders minus ad orders; null if either is missing; may be negative).
- AC-SAL-09 Impressions, clicks, CTR, CVR.
- AC-SAL-10 Ad spend (absolute cost convention), CPC, ACOS, ACOAS.
- AC-SAL-11 Refunds, refund rate, refund amount (source refund sales, not an arbitrary refund total).
- AC-SAL-12 Returns and return rate; absent return data is unknown, not zero.
- AC-SAL-13 salesAnalysis/page and productAnalyzeMultiIndex/page are separate sources: never silently merged or relabeled. The legacy "Product Performance" was salesAnalysis/page grouped by ASIN. Semantic mapping is finalized by the parent.
- AC-SAL-14 Source/coverage metadata is carried and missing fields are explained.

### 6.7 Listing information (LST)

- AC-LST-01 Search/filter listings by identity, owner, status, site where the source supports it.
- AC-LST-02 Pagination with full count.
- AC-LST-03 Parent-child/group detail is available.
- AC-LST-04 Identifiers shown: listing ID, ASIN, parent ASIN, SKU, MSKU, FNSKU.
- AC-LST-05 Attributes: title, image, brand, category, owner/product owner, status, fulfillment.
- AC-LST-06 Currency/price, stock and fees.
- AC-LST-07 Dimensions and weight with units.
- AC-LST-08 7/15/30-day average units.
- AC-LST-09 Ratings and review counts.
- AC-LST-10 Missing source fields are shown as missing, not blank-as-zero.
- AC-LST-11 Current stock is labeled as a snapshot and is never summed across days.
- AC-LST-12 No listing creation or editing control exists.
- AC-LST-13 Group details show source group identity and snapshot date, not guessed joins.

### 6.8 Shop information (SHP)

- AC-SHP-01 User can browse all authorized shop/site records.
- AC-SHP-02 Fields: names, countries, market IDs, seller IDs, warehouse associations, authorization state.
- AC-SHP-03 Search/filter shops.
- AC-SHP-04 Identifiers can be copied.
- AC-SHP-05 Any join uses stable IDs, not parsed display names.
- AC-SHP-06 No shop creation, editing or authorization change control exists.

### 6.9 Fixed collection status and actions (COL)

- AC-COL-01 Refresh query and source collection are distinct concepts in labels and behavior.
- AC-COL-02 Action: recent-two-day combined ads + sales update.
- AC-COL-03 Action: today's SP + sales update.
- AC-COL-04 Action: sales yesterday/today update.
- AC-COL-05 Allowed tasks and windows are owned by the server; the client sends no arbitrary command, job ID or window.
- AC-COL-06 Status lifecycle shown: pending, queued, running, succeeded, partial, failed, with progress, time and error, never credentials.
- AC-COL-07 An active job cannot be re-run; a request timeout is not assumed to mean launch failed (status is re-checked).
- AC-COL-08 During initial backfill, incompatible controls show unavailable with the server-provided reason.
- AC-COL-09 Collection requests are never presented as ERP mutations.
- AC-COL-10 Enabling real controls and the API is parent-owned; until then controls are disabled with a reason, not inert.

### 6.10 Cross-cutting (XC)

- AC-XC-01 Read-only ERP: no control mutates ERP data.
- AC-XC-02 No fabricated business data in the shipped UI.
- AC-XC-03 Empty, unavailable, partial and zero are distinct states.
- AC-XC-04 All data access goes through a typed request/response adapter.
- AC-XC-05 Obsolete requests aborted or stale responses ignored.
- AC-XC-06 HTTP errors and invalid responses handled; no mock fallback.
- AC-XC-07 IDs are strings; amounts/ratios decimal strings or null.
- AC-XC-08 Date, timestamp, currency, grain explicit on data.
- AC-XC-09 Completeness, source/as-of, warnings, unavailable reasons exposed where supplied.
- AC-XC-10 Totals and comparison metadata separate from rows.
- AC-XC-11 Missing history or fields handled without assumptions.
- AC-XC-12 No control is inert and no module is a placeholder in a delivery called complete.
- AC-XC-13 Charts use ECharts only; no new dependencies without approval.
- AC-XC-14 Strings are English and ready for later localization.
- AC-XC-15 Tests and builds run offline with synthetic non-business values only; reports never imply real-service verification.

### 6.11 Process (PRC)

- AC-PRC-01 Opus authors 2-3 distinct design concepts, selects one with reasons, and defines tokens, component map, responsive rules and skeleton before any non-Opus implementation.
- AC-PRC-02 Only Opus decides information architecture, navigation, layout, hierarchy, states and responsiveness; implementers raise layout change requests to Opus.
- AC-PRC-03 Checklist reports implemented / waiting for backend-data / missing / intentionally excluded separately.

## 7. Backend/data reality (constraints on claims)

Local .NET API exposes only shop and listing queries. 20 published site records for shops; 4095 published listing rows. 139 raw source interfaces tabled, 105 selected after exclusions; not yet in reporting views. No production authentication. Data, advertising, sales and collection capabilities therefore wait for backend/data; the frontend must degrade to explicit unavailable states rather than invent results.

Operator-authorized collection plan (parent-owned): stop legacy collection; collect latest 60 complete business days; backfill rest of six months; enable schedules after success; per-source tasks and per-interface rate limits.

## 8. Assumptions

- A0 Evidence says "independent group expansion"; recorded as a functional on-demand-load requirement (AC-ADV-14), presentation deferred to Opus.
- A1 Frontend implementation status is "missing" for all items; no frontend source was inspected (workspace holds only documents).
- A2 Field lists in CONTENT_SCHEMA.md are derived from the evidence text; exact source field names are finalized by the parent.

## 9. Open design questions for Claude Opus (not decided here)

- OQ-01 How are the six capability areas (Data, Advertising, Listings, Shops, Sales Performance, Collection) organized, reached and ordered?
- OQ-02 How are filters, applied-query state and presets arranged and presented?
- OQ-03 How are summaries, trends, comparison and tables related in presentation?
- OQ-04 How do classification groups present independent load/retry/pagination?
- OQ-05 How are campaign detail subsets arranged and how is a new-window detail framed?
- OQ-06 How are selection, copy, warnings and simulation results presented, including keyboard behavior?
- OQ-07 How are full-value inspection, protected datasets and value-state distinctions presented?
- OQ-08 How are the loading / empty / partial / unavailable / error / stale states expressed?
- OQ-09 How are collection status and actions presented, including disabled reasons?
- OQ-10 Which responsive, density, token and component decisions apply?
- OQ-11 Does "advertising detail" need a durable-URL scheme beyond source IDs (route naming is Opus/parent decision)?

## 10. Open data questions for parent

- DQ-01 Final semantic mapping of salesAnalysis/page vs productAnalyzeMultiIndex/page fields.
- DQ-02 API paths, authentication and capability flags for each module.
- DQ-03 Exact ROI/ROAS and CPA definitions from source contracts.
- DQ-04 Which listing filters (owner/status/site) the source truly supports.
