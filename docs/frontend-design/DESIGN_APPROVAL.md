# YFN Workbench - Design Approval (binding)

Authority: Claude Opus, sole frontend design authority. Selected concept: C1 "Ledger Workbench" (see DESIGN_CONCEPTS.md).
Scope: information architecture, navigation, layout, block order, component hierarchy and positions, responsive rules, tokens, interactive states and the frontend skeleton under `src/`.
Version: 1.1 (2026-10-23). v1.1 = review amendments from DESIGN_REVIEW.md (LCR-1..3 approved; decisions D1-D5 recorded in sections 4.1, 4.2, 4.3, 4.7 and 6).

Implementers (Sonnet or any non-Opus writer) may only fill `BIND` slots and business logic inside the approved structure. Every structural change goes through section 12 (Layout Change Requests).

---

## 1. Information architecture and navigation (OQ-01)

### 1.1 Navigation rail (fixed order)

| Order | Group label key | Item label key | Route | Feature IDs |
|---|---|---|---|---|
| 1 | nav.group.advertising | nav.campaigns | /advertising/campaigns | F-ADV-01..31 |
| 2 | nav.group.advertising | nav.terms | /advertising/terms | F-ADV-32..49 |
| 3 | nav.group.performance | nav.sales | /sales | F-SAL-* |
| 4 | nav.group.catalog | nav.listings | /listings | F-LST-* |
| 5 | nav.group.catalog | nav.shops | /shops | F-SHP-* |
| 6 | nav.group.platform | nav.data | /data | F-DAT-* |
| 7 | nav.group.platform | nav.collection | /collection | F-COL-* |

Order rationale: daily analysis comes first (advertising, sales), lookups next (listings, shops), platform tools last. There is no home dashboard: a dashboard would have to show data that does not exist yet, which would be a placeholder (AC-XC-12). `/` redirects to `/advertising/campaigns`.

Navigation config lives in `src/config/navigation.ts`. Only Opus edits it.

### 1.2 Routes and URL scheme (OQ-11, AC-ADV-20)

Each module owns its applied query in its own URL query string. There is NO global shared scope, so filters never leak between modules or into a new window.

| Route name | Path | View | URL query keys (applied state only) |
|---|---|---|---|
| adv-campaigns | /advertising/campaigns | CampaignsView | type, state, targeting, preset, from, to, shops, sites, q, campaigns, portfolios, owners, cmp, sort, dir, page, size, view (flat or category), metrics |
| adv-campaign-detail | /advertising/campaigns/:marketId/:campaignId | CampaignDetailView | from, to, tab |
| adv-terms | /advertising/terms | TermAnalysisView | preset, from, to, shops, sites, market, campaign, kw, tab, group, sort, dir, page, size |
| sales | /sales | SalesView | source, preset, from, to, today, sites, shops, owners, terms, cmp, sort, dir, page, size |
| listings | /listings | ListingsView | q, asin, sku, owner, status, site, page, size, listing (inspector) |
| shops | /shops | ShopsView | q, country, auth, page, size, shop (inspector) |
| data | /data/:datasetId? | DataExplorerView | q, layer, tab, page, size (one route for catalog and dataset, so the view instance and its URL state stay consistent) |
| collection | /collection | CollectionView | none |
| not-found | /:pathMatch(.*)* | NotFoundView | none |

Campaign detail address rule: the path carries `marketId` and `campaignId`. The query carries only `from`, `to` and the view key `tab`. `tab` is a view selector, not a data filter. In-page narrowing (ad group or target) lives in component state, never in the URL. "Open in new window" builds the URL with `router.resolve` and the same rule.

Draft filter values are NEVER written to the URL. Only Apply writes the URL. Sort and page changes apply immediately to the applied query and update the URL.

`App.vue` keys `RouterView` by route name. Views remount when the module changes and are reused inside a module, for example from one campaign detail to another.

---

## 2. Application shell

```
+--------------------------------------------------------------------------+
| TopBar 48px: [menu] YFN Workbench / Breadcrumb ...  [Collection pill]    |
+-----------+--------------------------------------------------------------+
| NavRail   |  PageFrame (scrolls)                                         |
| 224px     |                                                              |
| (56px     |                                                              |
| collapsed)|                                                              |
+-----------+--------------------------------------------------------------+
```

- `AppShell.vue` uses a CSS grid: `topbar` row plus `rail | main` columns. The main column is the only scroll container for page content.
- The TopBar holds, in order: the rail toggle (md and up) or menu button (sm and down), the product name, the breadcrumb from `route.meta.titleKey`, a flexible spacer and `CollectionStatusPill`.
- `CollectionStatusPill` is visible on every page. It shows the collection summary and links to /collection. It never starts a collection.
- `LiveRegion` (visually hidden, `aria-live=polite`) sits in the shell and announces copy, selection and apply results.

---

## 3. Analysis Frame - fixed block order (OQ-02, OQ-03)

Every module page is a `PageFrame`. Block order is fixed. A slot may be left empty only where this document says so.

```
+--------------------------------------------------------------------------+
| 1 Header: H1 title + subtitle             [header actions slot]          |
| 1b Tabs strip (optional: Sales source tabs, Term tabs)                   |
+--------------------------------------------------------------------------+
| 2 QueryBar (sticky top:0 in main scroller)                               |
|   [primary fields ...] [More filters v]   (Unapplied changes) Discard    |
|   [validation issues]                                     Reset  APPLY   |
+--------------------------------------------------------------------------+
| 3 AppliedScope chips (from queryEcho) | ProvenanceBar (source, as-of,    |
|   grain, currency, completeness, warnings)                               |
+--------------------------------------------------------------------------+
| 4 Notices: stale / partial / unavailable banners (StateNotice)           |
+--------------------------------------------------------------------------+
| 5 Summary: KpiBand (one band per currency, comparison deltas)            |
+--------------------------------------------------------------------------+
| 6 Trend: TrendPanel (collapsible, metric picker, coverage, periods)      |
+--------------------------------------------------------------------------+
| 7 Result region: toolbar (view switch, column groups) + TotalsStrip      |
|   (full-scope totals from envelope, ABOVE the table) + table + pager     |
+--------------------------------------------------------------------------+
  Inspector: right drawer over the page (InspectorDrawer)
```

Block use per module:

| Module | 1b Tabs | 2 Query | 3 Scope | 5 KPI | 6 Trend | 7 Result | Inspector |
|---|---|---|---|---|---|---|---|
| Campaigns | - | yes | yes | yes (overview totals) | yes | Flat or By-category view switch | Usage evidence |
| Campaign detail | detail subset tabs (inside 7) | date range only | yes | yes | yes (Overview tab) | Subset tabs | Source detail |
| Terms | Targets / Search terms / Query compare | yes | yes | - | - | 3-region workspace | Source detail; What-if drawer |
| Sales | Source tabs (2 sources) | yes | yes + coverage panel | yes | - | Table | - |
| Listings | - | yes | yes | - | - | Table | Listing detail + Group |
| Shops | - | yes | yes | - | - | Table | Shop detail |
| Data | - | catalog search in left pane | dataset header | - | - | Schema / Preview tabs | Value inspector |
| Collection | - | - | backfill banner | - | - | Task rows + run history | - |

---

## 4. Module layouts

### 4.1 Campaigns (`/advertising/campaigns`)

QueryBar
- Primary fields: date range with presets, ad type, campaign state, targeting mode, shop, site, campaign text, and the comparison switch.
- "More filters": campaign IDs, portfolio, owner.
- Every option list comes from `GET options`. An unavailable option set disables its field and shows the reason. An empty option set shows "No options".

Result toolbar
- Left: a segmented control "All campaigns" (view=flat) or "By targeting category" (view=category). These are alternate views of ONE applied query (AC-ADV-12).
- Right: the metric column-group chooser and the count.

Flat view (`CampaignTable`)
- Column order: Campaign (fixed left: name link + market ID / campaign ID in mono), Ad type, Targeting, Category, State and delivery (`StatusPair`), Portfolio, Currency, then the metric groups.
- Metric groups: Budget and cost (dailyBudget, cost, costShare), Traffic (impressions, clicks, clicksShare, ctr, cpc), Conversion (adOrders, ordersShare, adSales, cvr), Efficiency (acos, cpa, roiOrRoas). Actions sit fixed right: Details, New window, Evidence.
- Sorting is server-side (`sortable="custom"`).
- Totals (v1.1, LCR-1): when `totals` is null the strip position shows "Full-scope totals: Not provided for this query"; when it is `[]` it shows "No totals were returned for this scope". Both use a dashed, sunken one-line state. The strip never disappears silently.
- Totals: `TotalsStrip` sits directly ABOVE the table and is labelled "Full-scope totals". It is rendered from `envelope.totals`, never summed from rows, and has one line per currency. A strip outside the table is used instead of a summary row inside it, so the totals can never be read as a sum of the visible page (AC-XC-10), and because Element Plus summary rows cannot render the value-state components.

By-category view (`CategoryGroups`)
- Six `CategoryGroupPanel`s in this fixed order: automatic, broad, phrase, exact, mixed, unclassified.
- Each header is a button (`aria-expanded`) that shows the label, campaign count, cost, ad sales, ACOS, ad orders, cost share and orders share.
- The first expand triggers that group's own request. Each group has its own loading, error and Retry, empty state, sort and pager.
- Collapsing keeps the loaded data. When the applied query changes, every group resets to "not loaded" (stale). One group's failure never affects another (AC-ADV-14).

Trend
- `TrendPanel` with `MetricPicker`: up to 4 metrics, default cost and adSales. The picker writes `metrics` to the URL.
- Below the chart: a coverage line (covered/expected days, missing dates) and the comparison periods.
- Trend axis spans the expected date range; days without points are gaps. The previous period is aligned by calendar offset; when it cannot be aligned it is not drawn and the footer says "Previous period not drawn..." in warning colour (v1.1, LCR-3).

Comparison
- When `cmp=1`, every metric cell shows the value with a `ComparisonDelta` line under it, and KPI tiles show the delta.
- With no previous period, every delta shows "No baseline". It is never shown as 0.

Usage evidence: the row action opens `UsageEvidenceDrawer` (inspector) for that campaign.

### 4.2 Campaign detail (`/advertising/campaigns/:marketId/:campaignId`)

```
| Back to campaigns    [Analyze terms] [Open in new window]           |
| Campaign name (H1)                                                  |
| [SP] [Manual] [Category] StatusPair  Portfolio  Currency            |
| Market ID [copy]  Campaign ID [copy]   Data as of ...               |
| Date range field (writes from/to only)                              |
| NarrowBar: Ad group [select by ID]  Target [select by ID]  [clear]  |
| Tabs: Overview | Ad groups | Products | Keywords | Targets |        |
|       Search terms | Placements | Usage evidence                    |
| Tab body: DataState + table + totals + pager (DetailSubsetPanel)    |
```

- NarrowBar options come from the ad-group and target subsets (ID plus name label). When the server count exceeds the loaded options (200), the field's reason line states that only part is listed (v1.1, D2). Remote search waits for a subset text-search contract (DESIGN_REVIEW 5). The selected IDs are sent as `adGroupId` and `targetId` and are never matched by name (AC-ADV-29). Narrowing applies to Products, Keywords, Targets and Search terms. It is disabled on Overview, Ad groups and Placements, with a hint.
- The Placements tab always shows the notice `detail.placements.notSummed`. Its totals are separate (AC-ADV-28).
- Products show `Product state` and `Ad group state` as two separate StatusPair columns (AC-ADV-30).
- Every state cell shows observation time and source in a tooltip. When `overriddenByParent` is true, a "Parent paused (newer)" badge shows (AC-ADV-31).
- The Search terms tab row action "Estimate removal" opens the What-if drawer with `singleSearchTermRemoval`.

### 4.3 Keyword and search-term analysis (`/advertising/terms`)

Tabs (1b): Keywords and targets (`targets`) | Search terms (`searchTerms`) | Query compare (`queryCompare`).

```
xl/lg:
+--------------+------------------------------------+----------------+
| GroupNavigator| TermTable                         | SelectionTray  |
| (All groups,  | [select] text origin family match | Selected (n)   |
|  current      | relation campaign group targetId  | warnings       |
|  campaign     | metrics ... [Source] [Estimate]   | item list (x)  |
|  groups,      | totals row, pager                 | Copy TSV/Text  |
|  related)     |                                   | Clear  Estimate|
+--------------+------------------------------------+----------------+
```

- Selection is kept separately per kind: target selection on the targets tab and search-term selection on the searchTerms tab. Each tab's tray shows its own kind. Batch simulations are therefore never mixed (AC-ADV-43/44).
- Selection persists across group and page changes. When the applied term scope changes (dates, shops, sites, market, campaign, keyword text), selection is cleared and the tray shows `terms.selection.clearedScope`. The keyword is part of the scope because it changes which items exist (v1.1, D1).
- When the viewed group differs from the group of a selected item, a warning banner in the tray counts the "other group" items, and each such item shows an "Other group" badge (AC-ADV-38).
- Items without `targetId` show a "No target ID" badge. They can be copied but are excluded from identity-dependent simulations, and the reason is shown (AC-ADV-40).
- Copy is exact: no spreadsheet formula escaping is applied, because AC-ADV-39 requires the actual text (v1.1, D3).
- Copy (AC-ADV-39): "Copy as table" copies TSV with the header `text, itemKey, targetId, campaignId, adGroupId, sourceFamily, origin`. "Copy text" copies one text per line. Both copy exactly the selected items.
- Query compare tab: `QueryCompareTool` is a `WhatIfFrame` holding one text input. "Open comparison" opens the What-if drawer with `queryCompare`, so every simulation result is presented the same way.
- Group navigator: a list on lg and up; a select above the table below lg. Source detail (`terms.sourceDetail`) opens an InspectorDrawer showing current vs related metrics (AC-ADV-34) and the source fields (AC-ADV-35).

What-if drawer (`SimulationDrawer`)
- A right drawer, 640px on lg and up, full screen below md.
- Violet hatched header with the fixed text `whatIf.banner`.
- Body order: request summary, then excluded items and reasons, then Run (CapabilityGate), then `SimulationResultView`.
- `SimulationResultView` order: combined before/removed/after, then per-group table, then matched coverage, then deduplication, then warnings.
- The What-if drawer never shows a control that changes bids, budgets, keywords or negatives.

### 4.4 Sales performance (`/sales`)

- Source tabs (1b): "Sales analysis (salesAnalysis/page)" and "Product multi-index (productAnalyzeMultiIndex/page)". Switching tabs changes `source` in the applied query at once. The two sources are never merged; each tab shows only its own source (AC-SAL-13).
- QueryBar primary: date range with presets plus the include-today switch, site, shop, owner, and comparison. More: the ASIN/SKU multiline textarea, one term per line (fuzzy).
- `SourceCoveragePanel` sits below the scope. It lists fields available and fields missing with their reasons, plus date coverage and as-of. It is collapsed when nothing is missing and expanded when anything is.
- KPI band (per currency): net profit, net margin, sales, actual sales, units, orders, ad orders, organic orders, ad spend, ACOS, ACOAS, refund rate, return rate.
- Table identity columns: ASIN, SKU, shop, site, owner, currency. Then the metric groups: Profit, Sales, Orders, Traffic, Advertising, Refunds and returns.
- Organic orders may be negative and are shown as signed. Returns that are null show "Unknown", never 0.

### 4.5 Listings (`/listings`)

- QueryBar: text, ASIN, SKU, owner, status, site. A filter the source does not support is disabled, with the reason from the options response (DQ-04).
- Table columns: Image (40px thumb), Title and brand, ASIN / parent ASIN / SKU (mono + copy), Site, Status, Fulfillment, Price, Stock (with a "Snapshot <date>" sub-label), Avg units 7/15/30, Rating / reviews, and the Inspect action.
- The inspector opens with `?listing=<listingId>`.
- Inspector Details tab, section order: Image, Identifiers, Stock snapshot (with date and the never-summed note), Attributes, Price and fees, Dimensions and weight (with units), Sales velocity, Reviews.
- Inspector Group tab: group ID, snapshot date, relation source, and a members table. It is loaded on demand.
- There are no create or edit controls anywhere (AC-LST-12).

### 4.6 Shops (`/shops`)

- QueryBar: text, country, authorization state.
- Table: shop name, site / country, shop ID, market ID, seller ID (each mono + copy), warehouses (first two tags plus a "+n" popover), and an authorization badge (display only).
- The inspector (`?shop=`) shows every identifier, with "Copy all identifiers" as TSV.

### 4.7 Data explorer (`/data/:datasetId?`)

```
+---------------------+--------------------------------------------------+
| Catalog             | Dataset header: name, ID copy, layer, protected, |
| [search]            | ordering rule, as-of, row estimate  [Re-query]   |
| [All|raw|core|mart] | Tabs: Schema | Preview                           |
| list items:         | Schema: field, type, nullable, protected, expl.  |
|  name  layer  lock  | Preview: grid; click/Enter on a cell -> Value    |
|  as-of              |   Inspector drawer (full value, JSON, copy)      |
+---------------------+--------------------------------------------------+
```

- The catalog lists only the server allowlist. There is NO SQL or free query input (AC-DAT-09).
- The "Re-query" button re-reads stored data. Its hint is `data.requery.hint`, which says it does not collect from source (AC-DAT-05, AC-COL-01).
- Protected datasets show a lock badge and a reason banner. Redacted cells render in the redacted value state.
- Dataset metadata is read by id. When it is not known from either the catalog or the by-id read, a warning banner "Dataset details could not be loaded" with Retry sits in the protected banner's position, saying protection, ordering and freshness are unknown (v1.1, LCR-2).

### 4.8 Collection (`/collection`)

- Header explanation `collection.intro`: collection fetches from sources and is distinct from Re-query.
- Backfill banner: shown when the server reports backfill as active, with the server's description.
- Three `CollectionTaskRow`s in fixed order: recentTwoDayAdsSales, todaySpSales, salesYesterdayToday.
- Each row shows: the label, the server window description, an availability badge with reason, Start (CapabilityGate plus a confirm dialog), Check status, then `RunLifecycle` (pending > queued > running > succeeded/partial/failed), progress, start and finish times, error summary and warnings.
- The run history table (with its own pager) sits below the rows.
- A start-request timeout or network error keeps Start disabled for UNCONFIRMED_HOLD_MS (60s) while status is re-checked; it is never shown as "failed" (AC-COL-07). Polling runs every 5s while anything is active or unconfirmed and every 60s otherwise.

---

## 5. Component map

Every path is under `src/`. "Owner" means who may edit what: OPUS = structure, template and styles; SONNET = only the `BIND` slots inside the file.

### 5.1 Shell and frame
| Component | Path | Responsibility |
|---|---|---|
| AppShell | components/shell/AppShell.vue | Grid shell, responsive rail/drawer, LiveRegion |
| TopBar | components/shell/TopBar.vue | Toggle, brand, breadcrumb, CollectionStatusPill |
| NavRail | components/shell/NavRail.vue | Navigation from config/navigation.ts |
| CollectionStatusPill | components/shell/CollectionStatusPill.vue | Global collection summary (read-only) |
| LiveRegion | components/shell/LiveRegion.vue | aria-live announcer |
| PageFrame | components/layout/PageFrame.vue | Fixed block order slots: leading, header, actions, tabs, query, scope, notices, summary, trend, default |
| QueryBar | components/layout/QueryBar.vue | Draft/applied controls, issues, Ctrl+Enter, mobile drawer |
| AppliedScope | components/layout/AppliedScope.vue | Applied chips + comparison periods |
| ProvenanceBar | components/layout/ProvenanceBar.vue | Source, as-of, grain, currency, completeness, warnings |
| TwoPane | components/layout/TwoPane.vue | Left list / right detail responsive pane |
| QueryField | components/form/QueryField.vue | Labelled field, visible disabled reason / hint, id slot prop |
| OptionSelect | components/form/OptionSelect.vue | Source-backed select; available / empty / unavailable / failed |

### 5.2 State and values
| Component | Path | Responsibility |
|---|---|---|
| DataState | components/state/DataState.vue | Record-state precedence (section 8.1) around content |
| StateNotice | components/state/StateNotice.vue | One visual per record state |
| CapabilityGate | components/state/CapabilityGate.vue | Disabled-with-reason wrapper for actions |
| ValueText | components/value/ValueText.vue | Six value states |
| MetricValue | components/value/MetricValue.vue | Metric value formatting + states |
| ComparisonDelta | components/value/ComparisonDelta.vue | Abs/rel change, missing vs zero baseline, polarity |
| IdText | components/value/IdText.vue | Mono identifier, display shortening, full copy |
| CopyButton | components/value/CopyButton.vue | Copy with feedback |
| StatusPair | components/value/StatusPair.vue | State code vs delivery status + provenance |
| TagBadge | components/value/TagBadge.vue | Tone badge |

### 5.3 Metrics, tables, inspector, what-if
| Component | Path | Responsibility |
|---|---|---|
| KpiBand / KpiTile | components/metrics/KpiBand.vue, KpiTile.vue | Totals per currency with deltas |
| TrendPanel | components/metrics/TrendPanel.vue | Collapsible chart, picker, coverage, periods |
| MetricPicker | components/metrics/MetricPicker.vue | Up to 4 trend metrics |
| EChart | components/metrics/EChart.vue | ECharts lifecycle (only chart host) |
| TablePager | components/table/TablePager.vue | Page/size/count (count null = unavailable) |
| ColumnGroupChooser | components/table/ColumnGroupChooser.vue | Visible metric groups |
| TotalsStrip | components/table/TotalsStrip.vue | Full-scope totals strip above the table, one line per currency |
| MetricColumns | components/table/MetricColumns.vue | Approved metric columns (value + delta) inside any el-table |
| InspectorDrawer | components/inspector/InspectorDrawer.vue | Responsive right drawer |
| ValueInspector | components/inspector/ValueInspector.vue | Full value, JSON pretty, length, copy |
| WhatIfFrame | components/whatif/WhatIfFrame.vue | Hatched violet what-if container + banner |
| SimulationResultView | components/whatif/SimulationResultView.vue | Before/removed/after, groups, coverage, dedupe |
| DateRangeField | components/date/DateRangeField.vue | Presets, range, include-today |

### 5.4 Views
| View | Path | Children |
|---|---|---|
| CampaignsView | views/advertising/CampaignsView.vue (+ campaignCodec.ts) | components/CampaignQueryFields, components/CampaignTable, components/CategoryGroupPanel x6 (rendered in fixed order by the view), components/UsageEvidenceDrawer (+ UsageEvidencePanel) |
| CampaignDetailView | views/advertising/CampaignDetailView.vue | detail/CampaignIdentityHeader, detail/DetailNarrowBar, detail/DetailSubsetPanel, components/UsageEvidencePanel, terms/SimulationDrawer |
| TermAnalysisView | views/advertising/TermAnalysisView.vue (+ termCodec.ts) | terms/GroupNavigator, terms/TermTable, terms/SelectionTray (+ SelectionTrayBody), terms/SimulationDrawer, terms/QueryCompareTool; scope fields and source-detail inspector are inline |
| SalesView | views/sales/SalesView.vue (+ salesCodec.ts) | SourceCoveragePanel, SalesTable; query fields inline |
| ListingsView | views/listings/ListingsView.vue | ListingInspector; table inline |
| ShopsView | views/shops/ShopsView.vue | table and inspector inline |
| DataExplorerView | views/data/DataExplorerView.vue | DatasetCatalog, RecordPreviewGrid; header and schema table inline |
| CollectionView | views/collection/CollectionView.vue | CollectionTaskRow, RunLifecycle; run history table inline |
| NotFoundView | views/NotFoundView.vue | - |

### 5.5 Non-visual modules
| Module | Path | Owner |
|---|---|---|
| Types (contracts) | types/*.ts | OPUS shape; parent may add fields via change request |
| HTTP adapter | api/http.ts | OPUS (abort, error kinds, no mock) |
| Validation helpers | api/validate.ts | OPUS helpers; SONNET extends |
| Endpoints | api/endpoints.ts | NON-DESIGN proposal, parent approves paths |
| Module adapters | api/*.ts | SONNET fills BIND row parsers |
| Request state | composables/useRequest.ts | OPUS |
| Applied/draft query | composables/useQueryState.ts + utils/queryCodec.ts | OPUS |
| Breakpoints | composables/useBreakpoint.ts | OPUS |
| Copy / announce | composables/useCopy.ts, composables/useAnnouncer.ts | OPUS |
| Stores | stores/shell.ts, capabilities.ts, collection.ts, termSelection.ts | OPUS structure; SONNET BIND. Stores expose only top-level refs/functions (Pinia unwraps nested refs at runtime) |
| Router | router/index.ts | OPUS (routes, meta, lazy views) |
| Metric definitions | config/metrics.ts | OPUS (labels, formats, polarity, groups) |
| Strings | i18n/en.ts | OPUS keys; parent localizes later |

---

## 6. Design tokens (OQ-10)

Defined in `src/styles/tokens.css`. Element Plus variables are mapped there too. No hard-coded colours outside tokens.css. Single exception (v1.1, D5): `TrendPanel.vue` keeps fallback literals that equal the `--yfn-chart-*` tokens, used only if a CSS variable cannot be read at runtime; they must be changed together with the tokens.

### 6.1 Colour
| Token | Value | Use |
|---|---|---|
| --yfn-gray-0..900 | #ffffff, #f7f8fa, #eef0f3, #e1e4e9, #c9ced6, #9aa2ae, #6b7480, #4d5562, #363c46, #23272e, #14171b | Neutral scale |
| --yfn-brand-600 / 500 / 100 / 50 | #0f6466 / #157f82 / #d9efef / #eef8f8 | Primary actions, active nav, focus |
| --yfn-info-600 / 50 | #2a62c9 / #eef3fc | Info, empty-string state |
| --yfn-success-600 / 50 | #1d7a45 / #ebf6ef | Succeeded, favourable delta |
| --yfn-warning-600 / 50 | #9a5b00 / #fdf4e6 | Partial, stale, unknown |
| --yfn-danger-600 / 50 | #b42f25 / #fbeceb | Error, failed, unfavourable delta |
| --yfn-whatif-600 / 100 / 50 | #5b37b0 / #e7defa / #f6f2fe | What-if only |
| --yfn-surface-app / panel / sunken / raised | gray-50 / #fff / gray-100 / #fff | Surfaces |
| --yfn-border / --yfn-border-strong | gray-200 / gray-300 | Dividers |
| --yfn-text-primary / secondary / muted / inverse | gray-900 / gray-600 / gray-500 / #fff | Text |
| --yfn-delta-good / bad / neutral | success-600 / danger-600 / gray-600 | Deltas |

Contrast: all text tokens on panel/app surfaces are at least 4.5:1. Colour never carries meaning alone; a label or glyph always goes with it.

### 6.2 Typography
| Token | Value |
|---|---|
| --yfn-font-sans | system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif |
| --yfn-font-mono | ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace |
| --yfn-fs-xs / sm / base / md / lg / xl / xxl | 11 / 12 / 13 / 14 / 16 / 20 / 24 px |
| --yfn-lh-tight / base | 1.25 / 1.5 |
| --yfn-fw-regular / medium / semibold | 400 / 500 / 600 |

Every numeric cell, KPI and delta uses `font-variant-numeric: tabular-nums` (class `.yfn-num`). Identifiers use mono (class `.yfn-mono`).

### 6.3 Space, size, shape, depth, motion
| Token | Value |
|---|---|
| --yfn-space-1..8 | 4, 8, 12, 16, 20, 24, 32, 40 px |
| --yfn-radius-sm / md / lg | 3 / 6 / 10 px |
| --yfn-shadow-1 / 2 | 0 1px 2px rgba(20,23,27,.06) / 0 4px 16px rgba(20,23,27,.10) |
| --yfn-topbar-h | 48px |
| --yfn-rail-w / --yfn-rail-w-collapsed | 224px / 56px |
| --yfn-inspector-w | 440px |
| --yfn-whatif-w | 640px |
| --yfn-tray-w | 320px (xl 340px) |
| --yfn-nav-w | 248px (term group navigator) |
| --yfn-catalog-w | 320px |
| --yfn-row-h | 34px (compact; the only density) |
| --yfn-content-max | 1920px |
| --yfn-z-sticky / rail / topbar / tray | 20 / 30 / 40 / 50 (Element overlays stay at 2000+) |
| --yfn-dur-fast / base | 120ms / 200ms; respect prefers-reduced-motion |
| --yfn-focus-ring | 0 0 0 2px #fff, 0 0 0 4px brand-500 |

### 6.4 State tokens
| Token | Meaning |
|---|---|
| --yfn-vs-missing-fg | null/missing value glyph colour (gray-500) |
| --yfn-vs-unknown-fg | unknown value colour (warning-600) |
| --yfn-vs-empty-fg / bg | empty-string chip (info-600 / info-50) |
| --yfn-vs-redacted-bg | hatched gray background for redacted |
| --yfn-whatif-hatch | repeating-linear-gradient used only by WhatIfFrame |

---

## 7. Responsive rules (OQ-10)

Breakpoints (`src/config/breakpoints.ts`, `useBreakpoint`): xs < 640, sm 640-1023, md 1024-1279, lg 1280-1599, xl >= 1600. Minimum supported width: 360px.

| Region | xl | lg | md | sm | xs |
|---|---|---|---|---|---|
| NavRail | 224 expanded | 224 expanded | 56 collapsed (toggle expands) | hidden; menu opens left drawer | same as sm |
| TopBar breadcrumb | full | full | full | last item only | hidden |
| QueryBar | inline; More inline | inline; More collapsible | primary inline; More collapsible | collapsed to "Filters" button opening bottom drawer with sticky actions | same as sm |
| KpiBand | auto-fill min 168px | same | same | min 150px | 2 columns |
| Trend | 280px open | 280px open | 220px open | 220px open | collapsed by default |
| Tables | all chosen groups | same | same | default groups "core" only | core only; fixed columns off |
| Inspector | 440px | 440px | 50% | 100% | 100% |
| What-if drawer | 640px | 640px | 80% | 100% | 100% |
| Term workspace | nav 248 / table / tray 340 | nav 248 / table / tray 320 | nav becomes select above table; tray 300 right | nav select; tray becomes bottom bar + bottom drawer | same as sm |
| Data explorer | catalog 320 / detail | same | catalog 280 | one pane at a time (/data list, /data/:id detail with back) | same as sm |
| Campaign detail tabs | inline | inline | inline | scrollable tabs | scrollable tabs |

Tables never wrap metric values; they scroll horizontally inside the result region. The page body never scrolls horizontally.

---

## 8. States (OQ-08)

### 8.1 Record-level state precedence (`DataState`)

`DataState` works out exactly one primary state, in this order:

| # | Condition | Primary rendering | Key |
|---|---|---|---|
| 1 | error.kind = unavailable, or meta.completeness = unavailable | StateNotice "unavailable" with the server reason | state.unavailable.* |
| 2 | phase = idle and the query is invalid | StateNotice "invalid" listing the issues | state.invalid.* |
| 3 | phase = error and no previous data | StateNotice "error" + Retry; HTTP status / invalid response kind | state.error.* |
| 4 | phase = loading and no previous data | Skeleton rows (aria-busy) | state.loading |
| 5 | phase = idle and never requested | StateNotice "idle" (e.g. "Load campaigns" for category groups) | state.idle.* |
| 6 | success and rows empty | StateNotice "empty". Distinct from zero: it is shown instead of the table, never as a table of 0s | state.empty.* |
| 7 | data present | Content, plus the overlays below |

Overlays (can combine with 7):
- loading with previous data: a thin top progress bar, and the content dimmed to 60% opacity with `aria-busy`;
- error with previous data: an inline danger banner "Refresh failed, showing previous result" + Retry;
- stale (the applied query differs from the data's queryEcho, or draft != applied): a warning banner "Results reflect the previous query";
- partial: a warning banner with coverage (covered/expected days, missing dates);
- warnings: listed in the ProvenanceBar popover.

### 8.2 Value-level states (`ValueText`, `MetricValue`)

| State | Rendering | Accessible label |
|---|---|---|
| present | formatted value | value |
| zero | "0" (formatted, e.g. 0.00%, $0.00), normal colour | value |
| null / missing | em-dash glyph in missing colour, dotted underline, tooltip "Missing" | "Missing" |
| emptyString | chip with the two characters `""` and the word "Empty" | "Empty string" |
| unknown | italic "Unknown" in warning colour | "Unknown" |
| redacted | hatched chip "Redacted" | "Redacted" |

A metric value object that is absent (the key is not in the map) renders as "Not provided" (missing style plus tooltip `value.notProvided`). That means the source does not supply the field. This is different from null, which means no value for this row.

### 8.3 Comparison states (`ComparisonDelta`)
| Baseline | Rendering |
|---|---|
| present, previous != 0 | signed absolute change + signed relative % with arrow; colour by metric polarity |
| zero | signed absolute change + "from 0"; relative shows "n/a" |
| missing | badge "No baseline"; no numbers |
| comparison disabled | nothing rendered |

### 8.4 Action and control states
| Control | States |
|---|---|
| Apply | disabled when there are issues (the issue list is shown); labelled "Apply" when the draft is dirty and "Re-run query" when it is not (a re-run bumps the revision and re-queries the same scope); loading while the request runs |
| CapabilityGate | enabled; disabled (loading capabilities); disabled (capability declaration failed); disabled (server reason). The reason text is always visible under the control, not only in a tooltip |
| Collection Start | the CapabilityGate states plus: disabled "A run is already active"; after a timeout, "Launch not confirmed, re-checking status" (never "failed") |
| Copy | idle, copied (2s), failed (message + manual copy dialog) |
| Category group header | not loaded, loading, loaded, error (Retry), stale |
| Selection item | normal, other group, no target ID (copy only) |

### 8.5 Focus and keyboard (OQ-06)
- Ctrl/Cmd+Enter anywhere inside a QueryBar runs Apply.
- Esc closes the topmost drawer and returns focus to its trigger.
- Category group headers are buttons: Enter/Space toggles them, and `aria-controls` points at the body.
- Term table: each row checkbox can be reached with Tab; Space toggles it.
- Selection tray: the list is `role=list`. Delete or Backspace on a focused item removes it and moves focus to the next item, or to the previous one if it was last. Clear asks for confirmation.
- Preview grid cells are focusable buttons; Enter opens the Value Inspector.
- Every icon-only button has an `aria-label`. Focus rings use `--yfn-focus-ring`.

---

## 9. Data, provenance and contract rules carried by the UI

- All IDs are strings. Amounts and ratios are decimal strings or null. Ratios are fractions (0.1234 means 12.34%); see open question Q2.
- The client never computes totals, ratios or comparisons from rows. It shows `envelope.totals` and `comparison` only (AC-ADV-09, AC-XC-10).
- Every response passes through `api/http.ts`, which works out error kinds (http, network, invalid, aborted, unavailable, timeout). HTTP 501 and 503 map to unavailable. No mock data is used on any path.
- `useRequest` aborts the previous request and ignores stale tickets (AC-XC-05).
- Display formatting may convert a decimal string to Number for display only. Copy always uses the original string.

---

## 10. BIND convention for implementers (non-design slots)

Markers:
- TypeScript: `// BIND(<feature IDs>): <instruction>`
- Templates: `<!-- BIND(<feature IDs>): <instruction> -->`

Rules:
1. Fill code only at BIND markers and in non-visual logic: api row parsers, request wiring, store actions marked BIND, tests.
2. Do not add, remove, reorder or restyle any block, region, column group, tab, drawer or navigation item. Do not change tokens or breakpoints.
3. Column order in the tables is approved. Adding a column for a field that exists in CONTENT_SCHEMA.md but was missed needs a change request.
4. New i18n strings may be added under an existing namespace for content text, such as error messages. Label keys for structure are Opus-owned.
5. Never put sample or mock business values in `src/`. Synthetic test fixtures belong under `tests/` only.

The BIND inventory is in `reports/opus-design.md`, and `grep -r "BIND(" src` lists every one.

---

## 11. Feature trace (component homes)

| Features | Home |
|---|---|
| F-DAT-01, 10 | DatasetCatalog (search, layer switch) |
| F-DAT-02, 06 | DataExplorerView dataset header + schema tab |
| F-DAT-03, 04, 05 | RecordPreviewGrid, DataExplorerView header (ordering, as-of, Re-query) |
| F-DAT-07, 08, 11 | ValueText, ValueInspector, IdText |
| F-DAT-09 | DatasetCatalog (allowlist only, no SQL input exists) |
| F-ADV-01..05 | CampaignQueryFields, QueryBar, useQueryState, CampaignTable, TablePager, AppliedScope, ProvenanceBar |
| F-ADV-06..11 | config/metrics.ts, CampaignTable, MetricColumns, TotalsStrip, StatusPair |
| F-ADV-12..14 | CampaignsView view switch, CategoryGroupPanel |
| F-ADV-15 | UsageEvidenceDrawer, detail "Usage evidence" tab |
| F-ADV-16, 17 | ComparisonDelta, KpiTile, AppliedScope periods |
| F-ADV-18, 19 | KpiBand, TrendPanel, MetricPicker |
| F-ADV-20..31 | CampaignDetailView, CampaignIdentityHeader, DetailNarrowBar, DetailSubsetPanel |
| F-ADV-32..40 | TermAnalysisView, GroupNavigator, TermTable, SelectionTray, stores/termSelection.ts, utils/copyFormats.ts |
| F-ADV-41..49 | QueryCompareTool, SimulationDrawer, WhatIfFrame, SimulationResultView, CapabilityGate |
| F-ADV-50 | api/advertising.ts (12 adapter functions) |
| F-SAL-* | SalesView, SourceCoveragePanel, SalesTable, KpiBand, TotalsStrip |
| F-LST-* | ListingsView, ListingInspector |
| F-SHP-* | ShopsView |
| F-COL-* | CollectionView, CollectionTaskRow, RunLifecycle, CollectionStatusPill, stores/collection.ts |
| F-XC-* | api/http.ts, useRequest, DataState, ValueText, i18n, EChart |

---

## 12. Layout change requests

Implementers write `LAYOUT_CHANGE_REQUESTS.md` entries in this form:

```
## LCR-<n>: <title>
- Affected component/path:
- Requirement driving it (AC/F ID):
- Problem with the current structure:
- Proposed change:
- Status: PENDING (Opus decides)
```

The affected part stays as approved, or stays pending, until Opus records APPROVED, REJECTED or REVISED in DESIGN_REVIEW.md.

---

## 13. Open questions (do not block the skeleton)

Q1 to Q10 are listed in `reports/opus-design.md` (section "Unresolved questions"). Until they are answered, the design defaults stated there apply.
