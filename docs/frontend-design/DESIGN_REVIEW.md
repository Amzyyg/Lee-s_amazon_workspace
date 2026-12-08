# YFN Workbench - Design Review (Opus, sole frontend design authority)

Date: 2026-10-23. This review covers the workspace after the Sonnet implementation run, checked against DESIGN_APPROVAL.md (now v1.1), PRD_LITE.md, CONTENT_SCHEMA.md and FEATURE_CHECKLIST.md.
Rules followed: English/ASCII only; no network, browser, Git, deployment, new dependency or outside access.
Tooling limit: this review session had file tools only and NO command tool. Typecheck, build and tests were not run by this review (section 6).

## 1. Verdict

- **Structure: APPROVED.** The implementation keeps the approved information architecture, routes, block order, regions, columns, tabs, drawers, tokens and breakpoints. All three layout change requests are approved, and I implemented them myself (section 3).
- **Delivery: NOT COMPLETE as a product.** Every module except the local shop and listing queries waits for backend/data. Nothing has been verified in a browser or against a service. Missing business features and backend/data gaps are NOT waived (section 5).

## 2. Approved structure (confirmed by reading the code)

| Area | Checked | Result |
|---|---|---|
| Shell | AppShell grid; TopBar (toggle, brand, breadcrumb, CollectionStatusPill); NavRail order from config/navigation.ts; LiveRegion | Conforms |
| Routes / URL | Route table in router/index.ts matches DESIGN_APPROVAL 1.2. Only Apply writes the URL; sort, page and view patch the applied query. The detail URL carries only marketId, campaignId, from, to and tab | Conforms |
| Analysis Frame | PageFrame slot order header > tabs > query (sticky) > scope > notices > summary > trend > body, in every view | Conforms |
| Campaigns | QueryBar primary/more fields; AppliedScope (now built from the server echo, provisional before that); ProvenanceBar; KPI in DataState; TrendPanel; flat/category switch; TotalsStrip above CampaignTable; pager; six CategoryGroupPanels in fixed order; UsageEvidenceDrawer | Conforms |
| Campaign detail | leading Back, actions (Analyze terms, New window), date-only QueryBar, IdentityHeader, NarrowBar, tabs Overview / 6 subsets / Usage evidence, single-term SimulationDrawer | Conforms |
| Terms | tabs targets / searchTerms / queryCompare; 3-region workspace (nav, table, tray) with 3/2/1-column responsive classes; source-detail InspectorDrawer; SimulationDrawer (WhatIfFrame, CapabilityGate, result). The implementer added an abort on close | Conforms |
| Sales | source tabs never merged (other-source rows now dropped on switch); scope + provenance + SourceCoveragePanel; KPI; column chooser; TotalsStrip; SalesTable; pager | Conforms |
| Listings / Shops | QueryBar; scope; table column order as approved; inspectors by `?listing=` / `?shop=`; no create or edit control | Conforms |
| Data explorer | TwoPane catalog/detail; header with Re-query and hint; protected banner; Schema/Preview tabs; ValueInspector drawer; no SQL input | Conforms (plus LCR-2) |
| Collection | intro; backfill banner; 3 task rows in fixed order with gated Start + confirm; lifecycle; history | Conforms |
| Tokens | No colour literals outside tokens.css, except TrendPanel fallbacks that mirror the chart tokens (recorded as exception D5) | Conforms |
| BIND slots | `grep "BIND(" src` returns nothing; every slot is resolved or documented in IMPLEMENTATION_STATUS 2.3 | Conforms |
| Mock data | Only the "no mock" comment in api/http.ts matches; no business values in src | Conforms |

The implementer's binding-only template edits (`:stale`, `:reason`, `:provisional`, `:meta`) fill props that already existed in their approved positions. **Approved.**

## 3. Resolved layout change requests

### 3.1 LCR-1 Totals absent - APPROVED (implemented by Opus)
- `src/components/table/TotalsStrip.vue`: `totals === null` renders a one-line state in the strip position: "Full-scope totals: Not provided for this query. Visible rows are not summed in their place." `totals = []` renders "No totals were returned for this scope." Both are a dashed, sunken line with `role=status`. The data case is unchanged.
- Strings: `totals.notProvided`, `totals.empty`.
- Closes F-XC-12 (and the related AC-XC-03 / AC-XC-10).

### 3.2 LCR-2 Dataset metadata unknown - APPROVED (implemented by Opus)
- `src/views/data/DataExplorerView.vue`: new computed `metaUnknown`. It is true when the open dataset is not known from either the catalog or the by-id read: the read failed, is unavailable, returned no item, or returned another id.
- In that case a `partial` (warning) banner sits in the protected banner's position: "Dataset details could not be loaded". The detail is the server reason, or "Its protection status, record ordering and freshness are unknown. Retry to load them." A Retry button re-runs `datasetMeta`.
- Strings: `data.metaUnknownTitle`, `data.metaUnknownDetail`.
- Closes F-DAT-06.

### 3.3 LCR-3 Previous period not aligned - APPROVED (implemented by Opus)
- `src/components/metrics/TrendPanel.vue`: new computed `previousNotAligned`. It is true when the series has previous points but `previousOnAxis` (utils/trend.ts) returns null.
- In that case the footer adds, in warning colour, "Previous period not drawn: its dates could not be matched to the current period." This keeps it distinct from "No baseline". It appears only while at least one metric is selected.
- String: `trend.previousNotAligned`.
- Closes F-ADV-19.

`LAYOUT_CHANGE_REQUESTS.md` now marks all three APPROVED, and `FEATURE_CHECKLIST.md` moves F-DAT-06, F-ADV-19 and F-XC-12 from PARTIAL to BUILT. New totals: BUILT+TESTED 80, BUILT 39, PARTIAL 0, MISSING 0, excluded 7.

## 4. Design decisions on items the implementer raised as risks

| ID | Item | Decision |
|---|---|---|
| D1 | Selection clears when the term keyword changes | APPROVED. The keyword changes which items exist, so it is part of the scope. DESIGN_APPROVAL 4.3 is amended |
| D2 | Narrowing options capped at 200; the field states when the list is partial | APPROVED for v1.1. Remote search needs a subset text-search parameter that the contract lacks; this is backend work (section 5) |
| D3 | TSV copy does not escape spreadsheet formula prefixes | APPROVED as is. AC-ADV-39 requires the exact text. Not changed |
| D4 | The status pill polls from every page and shows an unavailable/error pill until the endpoint exists | APPROVED. It honestly reports the state (AC-COL-10, AC-XC-03). No change |
| D5 | TrendPanel fallback colour literals | APPROVED as the single token exception (DESIGN_APPROVAL 6) |
| D6 | Strict queryEcho / metric-consistency / cell-length rules | Not a design decision. The parent must confirm API_CONTRACT N1-N6. The UI already shows violations as an explicit "invalid response" state |

DESIGN_APPROVAL.md is updated to v1.1 with D1, D2, D3, D5 and LCR-1..3.

## 5. Remaining business work (NOT waived)

Backend/data (parent-owned). These block real delivery:
1. Every advertising endpoint: options, overview, campaigns, category summaries and category campaigns, detail, 6 subsets, usage evidence, keyword options, term groups and items, 4 simulations. Also `GET /capabilities` declaring the simulation keys. Covers F-ADV-* (47 rows WAITING).
2. Sales endpoints for BOTH sources, with source coverage. The semantic field mapping is DQ-01 / Q12. Covers F-SAL-* (13 WAITING).
3. Data explorer endpoints over raw/core/mart, including `GET /data/datasets/{id}` (N2). Covers F-DAT-* (11 WAITING).
4. Fixed collection: status, start and history, with server-owned windows, rate limits and backfill state. Real controls stay disabled until the parent enables them. Covers F-COL-* (8 WAITING).
5. The listing group endpoint (F-LST-03/13 WAITING). Production confirmation of the local listing and shop queries: their parameter names, echo and filter support (DQ-04 / Q9).
6. Production authentication (X7, parent-owned).
7. Answers to Q1-Q14 and confirmation of N1-N6 in API_CONTRACT.md 10 (time zone, ratio encoding, FX, IDs, ROI/ROAS/CPA, limits, images, auth, and so on).
8. A subset text-search parameter, so narrowing can use remote search for campaigns with more than 200 groups or targets (D2).

Frontend verification (not yet done):
9. Re-run `npm run typecheck`, `npm run build` and `npm test` after this review's edits (section 6).
10. Browser pass at xs/sm/md/lg/xl covering: the responsive matrix (DESIGN_APPROVAL 7); drawers and focus return; keyboard rules (8.5); ECharts rendering; DataState precedence visuals; and the new LCR states.
11. Component-level tests for useQueryState routing, DataState, the capability store, ListingInspector, DataExplorerView triggers and TrendPanel. None exist yet.
12. Integration against the real local shop and listing API by the parent, after which READY-LOCAL rows can be re-evaluated. Synthetic tests do not prove readiness.

## 6. Validation evidence

Implementer evidence (from `reports/implementation.md` and IMPLEMENTATION_STATUS.md 5; not re-run here):
- `npm run typecheck`: exit 0.
- `npm run typecheck:tests`: exit 0.
- `npm run build`: exit 0; largest chunk about 1.06 MB.
- `npm test`: 153 tests, 32 suites, 0 failures. Synthetic values with a stubbed fetch.
- A mutation check on the strict echo rule made 2 tests fail, as intended.

This review's evidence, from file reads and greps only:
- Read the templates of every changed view against DESIGN_APPROVAL; no structural deviation (section 2).
- `grep "BIND(" src`: no matches.
- Colour-literal grep: only tokens.css and the TrendPanel fallbacks.
- Mock grep: only the "no mock" comment.
- No test imports TotalsStrip, TrendPanel, DataExplorerView or the i18n table structure, so the review edits cannot break an existing assertion. `collection.test.ts` uses `t()` only for existing keys.

Review edits that are NOT compiled. Re-run typecheck/build/test before acceptance:
- `src/components/table/TotalsStrip.vue` (template and style; relies on Volar narrowing of `totals` across v-if / v-else-if / v-else).
- `src/views/data/DataExplorerView.vue` (`metaUnknown`, `metaUnknownDetail`, banner).
- `src/components/metrics/TrendPanel.vue` (`previousNotAligned`, footer span).
- `src/i18n/en.ts` (5 keys added).
- Documents: `DESIGN_APPROVAL.md` (v1.1), `LAYOUT_CHANGE_REQUESTS.md` (statuses), `FEATURE_CHECKLIST.md` (3 rows, F-PRC-02, summary).

No browser, visual, accessibility or service verification has been done by anyone.
