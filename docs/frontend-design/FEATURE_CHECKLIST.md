# YFN Workbench - Feature Checklist

> 2026-10-24 parent integration update: the planning-time WAITING counts below are historical, not the current runtime status. Claude v1.1/v1.2 implementation, backend activation, fixed-window collection and base snapshot projection are documented in [DELIVERY_V1_2.md](./DELIVERY_V1_2.md). Existing five-module real adapter checks passed29/29, v1.2 additions11/11, final affected snapshot/status checks4/4; one real fixed sales run verified18/18 scopes. No browser/visual acceptance or complete historical-data claim.

Traceability: each row maps a capability from FEATURE_EVIDENCE.md to an acceptance ID defined in PRD_LITE.md and fields in CONTENT_SCHEMA.md. No structural or layout content.

Status columns (kept separate as required):
- FE = frontend status (updated by the implementation run, see IMPLEMENTATION_STATUS.md):
  - BUILT+TESTED = implemented in the approved skeleton; `npm run typecheck` and `npm run build` pass; the business logic behind it is covered by offline synthetic tests named in the "Offline evidence" column.
  - BUILT = implemented in the approved skeleton; typecheck and build pass; the behavior sits in Vue components or server-owned rules and has NO automated test.
  - PARTIAL = implemented except one part that needs a structure decision; the part is waiting in LAYOUT_CHANGE_REQUESTS.md (status PENDING, Opus decides).
  - MISSING = not built. EXCLUDED = intentionally out of scope.
  - None of these statuses means a browser render, a visual check, or any real API or data was verified. No browser was used and no service was contacted.
- Offline evidence = test files under tests/ (synthetic, non-business values only). `-` means no automated test.
- BE/Data = backend/data readiness per evidence: READY-LOCAL (local API exists, not production), WAITING (backend or data not yet available), N/A. This column is UNCHANGED by the implementation run: synthetic tests and compilation do not prove API or data readiness.

Baseline at planning time: no frontend source existed in the workspace, so every non-excluded row was MISSING. The Opus skeleton and this implementation run changed the FE column only. Only shops and listings query interfaces exist in the local API; everything else is WAITING for backend/data, or N/A where the rule is purely a frontend behavior.

## A. Data exploration
| ID | Capability | Acceptance | FE | Offline evidence | BE/Data |
|---|---|---|---|---|---|
| F-DAT-01 | Catalog search | AC-DAT-01 | BUILT+TESTED (adapter sends text/layer only) | tests/dataExplorer.test.ts | WAITING |
| F-DAT-02 | Schema, field names, explanations | AC-DAT-02 | BUILT (schema table; adapter parse not covered by a test) | - | WAITING |
| F-DAT-03 | Record preview | AC-DAT-03 | BUILT+TESTED | tests/dataExplorer.test.ts | WAITING |
| F-DAT-04 | Ordering rule and freshness | AC-DAT-04 | BUILT+TESTED (ordering rule + as-of parsed) | tests/dataExplorer.test.ts | WAITING |
| F-DAT-05 | Refresh existing data | AC-DAT-05 | BUILT (Re-query re-reads catalog/metadata/schema/preview only) | - | WAITING |
| F-DAT-06 | Protected dataset distinction | AC-DAT-06 | BUILT (LCR-2 resolved by Opus: metadata-unknown banner with Retry; template edit not yet re-compiled, see DESIGN_REVIEW.md) | tests/dataExplorer.test.ts | WAITING |
| F-DAT-07 | Full cell value inspect and copy | AC-DAT-07 | BUILT+TESTED (cell parser) | tests/dataExplorer.test.ts | WAITING |
| F-DAT-08 | Null/empty/unknown/redacted distinct | AC-DAT-08 | BUILT+TESTED (six states, consistency enforced) | tests/dataExplorer.test.ts | WAITING |
| F-DAT-09 | Allowlist, no arbitrary SQL, no credentials | AC-DAT-09 | BUILT+TESTED (non-allowlisted dataset rejected; no free-form input exists) | tests/dataExplorer.test.ts, tests/http.test.ts | WAITING |
| F-DAT-10 | raw/core/mart layers | AC-DAT-10 | BUILT+TESTED (unknown layer rejected) | tests/dataExplorer.test.ts | WAITING |
| F-DAT-11 | Long JSON/ID inspect and copy untruncated | AC-DAT-11 | BUILT+TESTED (truncated full value rejected) | tests/dataExplorer.test.ts | WAITING |

## B. Advertising
| ID | Capability | Acceptance | FE | Offline evidence | BE/Data |
|---|---|---|---|---|---|
| F-ADV-01 | Source-backed options | AC-ADV-01 | BUILT (options adapter; not covered by a test) | - | WAITING |
| F-ADV-02 | Filters (type/state/targeting/date/shop/site/text/ownership) | AC-ADV-02 | BUILT+TESTED | tests/codecs.test.ts | WAITING |
| F-ADV-03 | Draft vs applied, date validation, presets, reset | AC-ADV-03 | BUILT+TESTED (draft/applied composable itself not covered (needs router)) | tests/codecs.test.ts, tests/utils.test.ts | WAITING |
| F-ADV-04 | Filter/sort/page/totals/comparison agreement | AC-ADV-04 | BUILT+TESTED (totals/count/echo are separate; agreement is server-owned) | tests/advertising.test.ts | WAITING |
| F-ADV-05 | Page size, sortable fields, count, provenance | AC-ADV-05 | BUILT+TESTED | tests/codecs.test.ts | WAITING |
| F-ADV-06 | Campaign metrics set | AC-ADV-06 | BUILT+TESTED | tests/advertising.test.ts | WAITING |
| F-ADV-07 | Daily budget last-known, counted once | AC-ADV-07 | BUILT (server-owned: last-known budget, once per campaign; client only displays envelope totals) | - | WAITING |
| F-ADV-08 | Contribution shares | AC-ADV-08 | BUILT (shares displayed from the server) | - | WAITING |
| F-ADV-09 | Aggregate ratio rule | AC-ADV-09 | BUILT+TESTED (client never computes ratios; totals come from the envelope) | tests/advertising.test.ts | WAITING |
| F-ADV-10 | Campaign identity fields | AC-ADV-10 | BUILT+TESTED | tests/advertising.test.ts | WAITING |
| F-ADV-11 | State vs delivery status, unknown kept | AC-ADV-11 | BUILT+TESTED (state code and delivery status separate; unknown stays null) | tests/advertising.test.ts | WAITING |
| F-ADV-12 | Flat campaign analysis (not split by targeting category) retained | AC-ADV-12 | BUILT (flat view) | - | WAITING |
| F-ADV-13 | Targeting classification (6 categories) | AC-ADV-13 | BUILT (six fixed categories) | - | WAITING |
| F-ADV-14 | Independent group expansion/load/retry/pagination | AC-ADV-14 | BUILT (per-group request, retry, pager; component logic not covered by a test) | - | WAITING |
| F-ADV-15 | Keyword/targeting usage evidence | AC-ADV-15 | BUILT (usage evidence panel and drawer) | - | WAITING |
| F-ADV-16 | Current vs previous comparison | AC-ADV-16 | BUILT+TESTED | tests/advertising.test.ts, tests/validate.test.ts | WAITING |
| F-ADV-17 | Missing vs zero baseline | AC-ADV-17 | BUILT+TESTED (missing vs zero baseline enforced at parse) | tests/advertising.test.ts, tests/validate.test.ts | WAITING |
| F-ADV-18 | Overview aggregates and trends | AC-ADV-18 | BUILT+TESTED (trend axis/gap binding) | tests/utils.test.ts | WAITING |
| F-ADV-19 | Metric choice, coverage, comparison periods | AC-ADV-19 | BUILT (LCR-3 resolved by Opus: footer text when the previous period is not drawn; not yet re-compiled) | tests/utils.test.ts, tests/codecs.test.ts | WAITING |
| F-ADV-20 | Durable source-ID detail address, new window, no filter leak | AC-ADV-20 | BUILT+TESTED (durable address; request carries only market, campaign, dates) | tests/advertising.test.ts | WAITING |
| F-ADV-21 | Detail identity/state/freshness | AC-ADV-21 | BUILT+TESTED | tests/advertising.test.ts | WAITING |
| F-ADV-22 | Detail overview/trends | AC-ADV-22 | BUILT (overview/trend tab) | - | WAITING |
| F-ADV-23 | Detail ad groups | AC-ADV-23 | BUILT (ad groups subset) | - | WAITING |
| F-ADV-24 | Detail advertised products | AC-ADV-24 | BUILT+TESTED | tests/advertising.test.ts | WAITING |
| F-ADV-25 | Detail keywords | AC-ADV-25 | BUILT (keywords subset) | - | WAITING |
| F-ADV-26 | Detail product/automatic targeting | AC-ADV-26 | BUILT (targets subset) | - | WAITING |
| F-ADV-27 | Detail search terms | AC-ADV-27 | BUILT (search terms subset) | - | WAITING |
| F-ADV-28 | Detail placements, not summed | AC-ADV-28 | BUILT (placements subset; never summed (notice always shown)) | - | WAITING |
| F-ADV-29 | Narrowing by stable group/target IDs | AC-ADV-29 | BUILT+TESTED (IDs only; option list reports partial loads) | tests/advertising.test.ts | WAITING |
| F-ADV-30 | Product state separate from ad-group state | AC-ADV-30 | BUILT+TESTED | tests/advertising.test.ts | WAITING |
| F-ADV-31 | Status provenance, parent-vs-child recency | AC-ADV-31 | BUILT+TESTED (parent override provenance parsed) | tests/advertising.test.ts | WAITING |
| F-ADV-32 | Manual vs automatic origin | AC-ADV-32 | BUILT+TESTED | tests/advertising.test.ts | WAITING |
| F-ADV-33 | Keyword search and selection | AC-ADV-33 | BUILT+TESTED (keyword search UI not covered by a test) | tests/termSelection.test.ts | WAITING |
| F-ADV-34 | Current vs related campaigns | AC-ADV-34 | BUILT+TESTED (related summary parsed) | tests/advertising.test.ts | WAITING |
| F-ADV-35 | Source-level detail | AC-ADV-35 | BUILT+TESTED | tests/advertising.test.ts | WAITING |
| F-ADV-36 | Cross-group selection | AC-ADV-36 | BUILT+TESTED | tests/termSelection.test.ts | WAITING |
| F-ADV-37 | Search-term source family kept | AC-ADV-37 | BUILT+TESTED | tests/advertising.test.ts, tests/utils.test.ts | WAITING |
| F-ADV-38 | Selection persistence and other-group warning | AC-ADV-38 | BUILT+TESTED | tests/termSelection.test.ts | WAITING |
| F-ADV-39 | Copy actual selected text/identities | AC-ADV-39 | BUILT+TESTED | tests/utils.test.ts | WAITING |
| F-ADV-40 | Missing target ID copy-only | AC-ADV-40 | BUILT+TESTED | tests/termSelection.test.ts, tests/utils.test.ts | WAITING |
| F-ADV-41 | Simulation: query compare | AC-ADV-41 | BUILT+TESTED (queryCompare; waits for server capability) | tests/advertising.test.ts | WAITING |
| F-ADV-42 | Simulation: single search-term removal | AC-ADV-42 | BUILT+TESTED (singleSearchTermRemoval; waits for server capability) | tests/advertising.test.ts | WAITING |
| F-ADV-43 | Simulation: batch search-term removal | AC-ADV-43 | BUILT+TESTED (batchSearchTermRemoval; waits for server capability) | tests/advertising.test.ts, tests/termSelection.test.ts | WAITING |
| F-ADV-44 | Simulation: batch keyword/product-target removal | AC-ADV-44 | BUILT+TESTED (batchTargetRemoval; waits for server capability) | tests/advertising.test.ts, tests/termSelection.test.ts | WAITING |
| F-ADV-45 | Before/removed/after, per-group+combined, coverage, dedupe | AC-ADV-45 | BUILT+TESTED | tests/advertising.test.ts | WAITING |
| F-ADV-46 | Read-only guarantee | AC-ADV-46 | BUILT+TESTED (contract has no mutation fields) | tests/advertising.test.ts | N/A |
| F-ADV-47 | What-if separated from measured data | AC-ADV-47 | BUILT+TESTED (non what-if result rejected) | tests/advertising.test.ts | N/A |
| F-ADV-48 | Selection clear/remove/retry/error, keyboard access | AC-ADV-48 | BUILT+TESTED (keyboard handling is in components and not covered by a test) | tests/termSelection.test.ts | N/A |
| F-ADV-49 | Disabled with reason when capability unavailable | AC-ADV-49 | BUILT+TESTED (HTTP 501/503 mapped to unavailable; gate component not covered) | tests/advertising.test.ts | WAITING |
| F-ADV-50 | 12 legacy API behaviors covered | AC-ADV-50 | BUILT (12 adapter functions in src/api/advertising.ts; 8 exercised by tests) | - | WAITING |

Legacy behavior mapping for F-ADV-50: options -> F-ADV-01; overview -> F-ADV-18; campaign list -> F-ADV-04/05/06; targeting-category summaries -> F-ADV-13; campaign identity detail -> F-ADV-21; keyword options -> F-ADV-33; global keyword comparisons -> F-ADV-34; grouped reports -> F-ADV-14; search-term comparison -> F-ADV-41; single search-term simulation -> F-ADV-42; batch search-term simulation -> F-ADV-43; batch targeting simulation -> F-ADV-44.

## C. Sales performance
| ID | Capability | Acceptance | FE | Offline evidence | BE/Data |
|---|---|---|---|---|---|
| F-SAL-01 | Filters incl. multiline fuzzy ASIN/SKU | AC-SAL-01 | BUILT+TESTED | tests/sales.test.ts | WAITING |
| F-SAL-02 | Presets, include/exclude today | AC-SAL-02 | BUILT+TESTED | tests/sales.test.ts, tests/utils.test.ts | WAITING |
| F-SAL-03 | Source identity, currency, aggregates | AC-SAL-03 | BUILT+TESTED | tests/sales.test.ts | WAITING |
| F-SAL-04 | Full-scope totals/ratios/previous-period | AC-SAL-04 | BUILT+TESTED (totals per currency separate from rows) | tests/sales.test.ts | WAITING |
| F-SAL-05 | Loading/invalid/retry/missing/stale handling | AC-SAL-05 | BUILT+TESTED (stale rule + unavailable; loading/retry are in DataState (not covered)) | tests/utils.test.ts, tests/sales.test.ts | N/A |
| F-SAL-06 | Net profit, net margin | AC-SAL-06 | BUILT+TESTED | tests/sales.test.ts | WAITING |
| F-SAL-07 | Units, sales, actual sales | AC-SAL-07 | BUILT+TESTED | tests/sales.test.ts | WAITING |
| F-SAL-08 | Orders, ad orders, organic orders | AC-SAL-08 | BUILT+TESTED (organic orders may be negative) | tests/sales.test.ts | WAITING |
| F-SAL-09 | Impressions, clicks, CTR, CVR | AC-SAL-09 | BUILT (displayed from the server) | - | WAITING |
| F-SAL-10 | Ad spend, CPC, ACOS, ACOAS | AC-SAL-10 | BUILT (displayed from the server) | - | WAITING |
| F-SAL-11 | Refunds, refund rate, refund amount | AC-SAL-11 | BUILT (displayed from the server) | - | WAITING |
| F-SAL-12 | Returns, return rate (unknown not zero) | AC-SAL-12 | BUILT+TESTED (unknown returns stay unknown) | tests/sales.test.ts | WAITING |
| F-SAL-13 | Two sources not merged | AC-SAL-13 | BUILT+TESTED (rows, coverage and envelope must name the requested source) | tests/sales.test.ts | WAITING |
| F-SAL-14 | Coverage metadata, missing-field explanation | AC-SAL-14 | BUILT+TESTED | tests/sales.test.ts | WAITING |

## D. Listing information
| ID | Capability | Acceptance | FE | Offline evidence | BE/Data |
|---|---|---|---|---|---|
| F-LST-01 | Search/filter | AC-LST-01 | BUILT+TESTED (unsupported filters are disabled via options (DQ-04)) | tests/listingsShops.test.ts | READY-LOCAL (filter support to confirm, DQ-04) |
| F-LST-02 | Pagination and full count | AC-LST-02 | BUILT+TESTED | tests/listingsShops.test.ts | READY-LOCAL |
| F-LST-03 | Parent-child/group detail | AC-LST-03 | BUILT+TESTED (group detail loaded on demand) | tests/listingsShops.test.ts | WAITING |
| F-LST-04 | Identifiers | AC-LST-04 | BUILT+TESTED | tests/listingsShops.test.ts | READY-LOCAL |
| F-LST-05 | Descriptive attributes | AC-LST-05 | BUILT (attributes displayed) | - | READY-LOCAL |
| F-LST-06 | Price, stock, fees | AC-LST-06 | BUILT (price, fees, stock displayed) | - | READY-LOCAL |
| F-LST-07 | Dimensions/weight with units | AC-LST-07 | BUILT (dimensions with units) | - | READY-LOCAL |
| F-LST-08 | 7/15/30-day average units | AC-LST-08 | BUILT (7/15/30-day averages) | - | READY-LOCAL |
| F-LST-09 | Ratings and reviews | AC-LST-09 | BUILT (rating and review count) | - | READY-LOCAL |
| F-LST-10 | Missing fields shown as missing | AC-LST-10 | BUILT+TESTED (missing stays null) | tests/listingsShops.test.ts | N/A |
| F-LST-11 | Stock is snapshot | AC-LST-11 | BUILT+TESTED (snapshot date shown; never summed) | tests/listingsShops.test.ts | N/A |
| F-LST-12 | No create/edit | AC-LST-12 | BUILT (no create/edit control or write endpoint exists) | - | N/A |
| F-LST-13 | Group identity and snapshot date | AC-LST-13 | BUILT+TESTED | tests/listingsShops.test.ts | WAITING |

READY-LOCAL means a local-only interface exists (4095 published rows); field-level coverage per row is unverified here.

## E. Shop information
| ID | Capability | Acceptance | FE | Offline evidence | BE/Data |
|---|---|---|---|---|---|
| F-SHP-01 | Browse authorized records | AC-SHP-01 | BUILT+TESTED | tests/listingsShops.test.ts | READY-LOCAL (20 records) |
| F-SHP-02 | Names, countries, market/seller IDs, warehouses, authorization | AC-SHP-02 | BUILT+TESTED | tests/listingsShops.test.ts | READY-LOCAL |
| F-SHP-03 | Search/filter | AC-SHP-03 | BUILT+TESTED | tests/listingsShops.test.ts | READY-LOCAL |
| F-SHP-04 | Copy identifiers | AC-SHP-04 | BUILT (copy buttons and copy-all TSV) | - | N/A |
| F-SHP-05 | Stable-ID joins | AC-SHP-05 | BUILT (inspector keyed by shopId:siteId) | - | READY-LOCAL |
| F-SHP-06 | No create/edit/authorization change | AC-SHP-06 | BUILT (no create/edit/authorization control exists) | - | N/A |

## F. Fixed collection
| ID | Capability | Acceptance | FE | Offline evidence | BE/Data |
|---|---|---|---|---|---|
| F-COL-01 | Refresh query vs collection distinct | AC-COL-01 | BUILT (Re-query vs collection are separate labels and calls) | - | N/A |
| F-COL-02 | Recent-two-day ads+sales update | AC-COL-02 | BUILT+TESTED (start disabled until the parent enables it) | tests/collection.test.ts | WAITING (parent-owned) |
| F-COL-03 | Today SP + sales update | AC-COL-03 | BUILT+TESTED (start disabled until the parent enables it) | tests/collection.test.ts | WAITING (parent-owned) |
| F-COL-04 | Sales yesterday/today update | AC-COL-04 | BUILT+TESTED (start disabled until the parent enables it) | tests/collection.test.ts | WAITING (parent-owned) |
| F-COL-05 | Server-owned tasks/windows, no client command | AC-COL-05 | BUILT+TESTED (request body is only capabilityKey) | tests/collection.test.ts | WAITING |
| F-COL-06 | Status lifecycle, progress/time/error | AC-COL-06 | BUILT (lifecycle, progress, times, errors displayed) | - | WAITING |
| F-COL-07 | No rerun of active job; timeout not failure | AC-COL-07 | BUILT+TESTED (active blocks restart; network/timeout = unconfirmed, re-checked) | tests/collection.test.ts | WAITING |
| F-COL-08 | Unavailable with server reason during backfill | AC-COL-08 | BUILT+TESTED (server reason shown) | tests/collection.test.ts | WAITING |
| F-COL-09 | Not presented as ERP mutation | AC-COL-09 | BUILT (collection copy never describes an ERP change) | - | N/A |
| F-COL-10 | Controls disabled with reason until enabled | AC-COL-10 | BUILT+TESTED (disabled with visible reason) | tests/collection.test.ts | WAITING |

## G. Cross-cutting
| ID | Capability | Acceptance | FE | Offline evidence | BE/Data |
|---|---|---|---|---|---|
| F-XC-01 | ERP read-only | AC-XC-01 | BUILT (only POSTs: read-only query endpoints, read-only simulations, and the fixed collection start) | - | N/A |
| F-XC-02 | No fabricated data | AC-XC-02 | BUILT+TESTED (no mock path; synthetic values exist only under tests/) | tests/http.test.ts | N/A |
| F-XC-03 | Empty/unavailable/partial/zero distinct | AC-XC-03 | BUILT+TESTED | tests/validate.test.ts | N/A |
| F-XC-04 | Typed adapter | AC-XC-04 | BUILT+TESTED | tests/http.test.ts | N/A |
| F-XC-05 | Abort/ignore stale responses | AC-XC-05 | BUILT+TESTED | tests/useRequest.test.ts | N/A |
| F-XC-06 | Error and invalid-response handling, no mock | AC-XC-06 | BUILT+TESTED | tests/http.test.ts | N/A |
| F-XC-07 | String IDs, decimal strings | AC-XC-07 | BUILT+TESTED | tests/validate.test.ts | WAITING |
| F-XC-08 | Explicit date/time/currency/grain | AC-XC-08 | BUILT (grain, currency, dates carried on envelopes) | - | WAITING |
| F-XC-09 | Completeness/source/as-of/warnings | AC-XC-09 | BUILT+TESTED (strict queryEcho, no client fallback) | tests/validate.test.ts | WAITING |
| F-XC-10 | Totals/comparison apart from rows | AC-XC-10 | BUILT+TESTED | tests/advertising.test.ts, tests/sales.test.ts | WAITING |
| F-XC-11 | No history/field assumptions | AC-XC-11 | BUILT (absent keys render as "Not provided"; gaps are not zero) | - | N/A |
| F-XC-12 | No inert control, no placeholder module | AC-XC-12 | BUILT (LCR-1 resolved by Opus: explicit not-provided / empty totals states; not yet re-compiled) | - | N/A |
| F-XC-13 | ECharts only, no new dependencies | AC-XC-13 | BUILT (ECharts only (EChart.vue); no dependency added) | - | N/A |
| F-XC-14 | English strings, localization-ready | AC-XC-14 | BUILT (English strings via i18n/en.ts) | - | N/A |
| F-XC-15 | Offline synthetic tests; honest limitation reporting | AC-XC-15 | BUILT+TESTED (offline runner; synthetic values only) | tests/run.mjs | N/A |

## H. Process gates
| ID | Gate | Acceptance | Status |
|---|---|---|---|
| F-PRC-01 | Opus concepts, selection, tokens, component map, responsive rules, skeleton before implementation | AC-PRC-01 | DONE by Opus (DESIGN_CONCEPTS.md, DESIGN_APPROVAL.md, reports/opus-design.md); not re-verified by this run |
| F-PRC-02 | Only Opus decides structure; implementers file change requests | AC-PRC-02 | OBSERVED: the implementation run changed no structure; Opus review confirmed this and resolved LCR-1..3 (DESIGN_REVIEW.md) |
| F-PRC-03 | Four-way status reporting maintained | AC-PRC-03 | This file and IMPLEMENTATION_STATUS.md |

## I. Intentionally excluded
| ID | Item | Reason |
|---|---|---|
| X-01 | AI features | Later delivery |
| X-02 | ERP create/edit/delete (ads, orders, products, stock, listings, shops, authorization) | Read-only rule |
| X-03 | Arbitrary SQL / shell / client job IDs | Security |
| X-04 | React or legacy Python code; legacy visual equivalence | Rebuild scope |
| X-05 | Mock data in shipped UI | Data integrity |
| X-06 | New dependencies / other plotting packages | Needs supervisor approval |
| X-07 | Production authentication | Parent-owned, not implemented |

## J. Summary counts (after the implementation run)
- Capability rows (A-F): 11 DAT + 50 ADV + 14 SAL + 13 LST + 6 SHP + 10 COL = 104.
- Cross-cutting rows: 15. Process gates: 3. Exclusions: 7.
- Frontend (119 rows): BUILT+TESTED 80, BUILT 39, PARTIAL 0, MISSING 0. Excluded: 7. (After the Opus review: F-DAT-06, F-ADV-19 and F-XC-12 moved from PARTIAL to BUILT. The review edits must be re-validated with typecheck/build/test, see DESIGN_REVIEW.md section 6.)
- These FE counts say "built and compiled, logic tested offline". They do not say "verified against a service" or "visually verified".
- Backend/data (unchanged from planning, no service evidence exists):
- Backend READY-LOCAL: 12 rows only (shops F-SHP-01/02/03/05 = 4; listings F-LST-01/02/04-09 = 8).
- Backend/data WAITING: 85 rows (DAT 11, ADV 47, SAL 13, LST 2, COL 8, XC 4). Backend N/A (pure frontend rule): 22 rows (ADV 3, SAL 1, LST 3, SHP 2, COL 2, XC 11). 12 + 85 + 22 = 119.
- Four separate reports: implemented in the frontend 119 of 119 (80 with offline tests, 39 without), partial 0; waiting for backend/data 85 (plus 12 local-only, unverified for production); missing frontend 0; intentionally excluded 7.
- Structure decisions: LCR-1, LCR-2, LCR-3 APPROVED and implemented by Opus (DESIGN_REVIEW.md). None pending.

## K. Open design questions for Claude Opus (structure not decided here)
OQ-01 to OQ-11 are listed in PRD_LITE.md section 9. Data questions DQ-01 to DQ-04 are in PRD_LITE.md section 10.
