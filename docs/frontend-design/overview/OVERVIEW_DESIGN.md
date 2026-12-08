# Overview - Design record

Status: design authored before implementation (RULES.md, sequence step 2). Sole frontend design authority: Claude.
Inputs: `RULES.md`, `docs/OVERVIEW_PRD.md`, `docs/OVERVIEW_CONTRACT.md` (contract is fixed; nothing below changes it).
Scope of this record: information architecture, navigation, hierarchy, layout, tokens, components, responsive and state rules.

## 1. Facts about the existing frontend that shape the design

- Charts: the only host is `components/metrics/EChart.vue`. It registers line and bar series, grid, legend, tooltip, axis
  pointer and aria only. Therefore every chart in this section is a bar or a line. No pie, heat map, mark line or data zoom
  is used, because they would need a change to a shared component outside this task.
- `tokens.css` is outside the files this task may edit. New visual tokens are therefore declared in
  `views/overview/overview.css` as `--ov-*` aliases of existing `--yfn-*` tokens (no new colour values). The parent may fold
  them into `tokens.css` at integration.
- Reusable, unchanged: `PageFrame`, `QueryBar`, `DateRangeField`, `OptionSelect`, `CurrencySelect`, `DataState`,
  `StateNotice`, `AppliedScope`, `ProvenanceBar`, `ConversionNote`, `MetricValue`, `TagBadge`, `useQueryState`, `useRequest`,
  `useBreakpoint`, `fetchSalesOptions` (marketplace options + conversion capability), `fetchAdsOverview`.
- The shell already collapses the rail at `md` and uses a drawer below `md`; the Overview adds nothing to the shell.

## 2. Three distinct concepts

### Concept A - "Command board" (equal tiles)
One viewport-sized grid of equal chart tiles: KPI tiles on top, then tiles for trend, categories, marketplaces, ads, FBA,
domestic. Everything visible at once at 1600 px.

- For: maximum at-a-glance density on large screens; no scrolling on xl.
- Against: equal weight hides the hierarchy of the seller's questions; 7+ simultaneous charts with their own currency, state
  and scope notes make the screen noisy; the two stock tiles sit next to ordinary sales tiles and invite being read as one
  family of numbers; on small screens it degrades into an unordered pile.

### Concept B - "Subject tabs"
Three tabs (Sales / Advertising / Inventory), each a full-width page of charts.

- For: simple, each tab has room; low density per view.
- Against: a seller's first question spans sales, profit and ads together, and tabs hide blocks behind a click, so the
  acceptance that all eight content blocks are present is only true after interaction; nothing is comparable at a glance;
  tab state needs URL handling; inventory (a separate position, not period data) shares a tab with nothing real.

### Concept C - "Question flow" (selected)
One scrolling page in four bands that follow the seller's questions in order:

1. How much did we sell, and what did it earn? (KPI tiles that also pick the daily chart's metric, then the daily chart)
2. Where did it come from? (categories and marketplaces, one shared measure switch)
3. How did advertising perform? (own source, own currency statement)
4. What do we hold now? (two stock positions, visually separated, with a stated scope)

A slim "jump to" strip lets the user move between bands. The query bar and the applied-scope strip sit above the bands.

- For: hierarchy mirrors the PRD user tasks 1-7; the KPI tiles double as the chart selector, so four metrics need one chart,
  not four; one measure switch drives both contribution charts (six charts become two); stock is last and set apart as
  "now, not the period", which is exactly the semantic difference; mobile uses the same linear order, so there is no separate
  mobile design; every block is visible without interaction.
- Against: more vertical scrolling at xl than concept A. Mitigated by the jump strip and by 2-column bands at wide widths.

## 3. Decision

**Concept C, "Question flow".** Rationale in short: it is the only concept where the information hierarchy, the data
semantics (period data vs. current snapshots; sales source vs. advertising source) and the responsive behaviour come from the
same ordering. It keeps all eight content blocks visible with no hidden state, minimises the number of simultaneous charts,
and keeps stock apart by position (last band), by label, by colour identity and by an explicit scope statement.

## 4. Information architecture and navigation

| Decision | Choice |
|---|---|
| Route | `/overview`, route name `overview`, lazy view `views/overview/OverviewView.vue` |
| Rail placement | New first group `nav.group.overview` ("Overview") holding one item `nav.overview` ("Overview", monogram `Ov`). The same shape as the Advertising group (a group with one item). Existing groups and their order are untouched. |
| Page title / section | `titleKey: overview.title`, `sectionKey: nav.group.overview` |
| Default redirect | **Not changed.** `/` still redirects to `adv-campaigns`. Overview is reachable and discoverable as the first rail item. Making Overview the landing page is a product decision for the parent; it would be a one-line change to the `/` redirect. |
| Existing routes | All unchanged. |
| URL state | Applied query only: `preset`, `from`, `to`, `today`, `sites`, `cur` (same key names the Sales page uses; keys are route-scoped). View-only choices (selected KPI, measure switch, ad type, balance picker, currency line) are local and cause no request except ad type (advertising request only). |
| Cross-links | One link from the advertising band to the existing Campaigns page (plain route, no query: the Campaigns URL scheme is not guessed). No other drill-down; detail grain stays on Sales / Advertising / Inventory pages. |

## 5. Page composition (top to bottom)

```
PageFrame (dense)
  header ......... title "Overview" + subtitle ............................ (no actions)
  tabs slot ...... jump strip: Sales | Where it came from | Advertising | Stock now
  query .......... QueryBar: Period (preset + range + include today) | Marketplaces | Currency | Apply
  scope .......... AppliedScope chips (server queryEcho) + ProvenanceBar (asOf, completeness, warnings) + ConversionNote
  body
    Band 1  Sales and profit      [OvKpiStrip: Units | GMV | Net profit | Net margin]  (tiles select the chart metric)
                                  [OvTrendChart: one metric per day, gaps for missing days]
                                  [currency-line picker only when >1 currency line]
    Band 2  Where it came from    [measure switch: Units | GMV | Net profit]
                                  [OvContributionChart categories] [OvContributionChart marketplaces]
    Band 3  Advertising           [inline KPIs: Ad spend | Ad sales | Ad orders | ACOS]  [ad type: All SP SB SD]
                                  [OvAdsPanel chart: spend bars + ad sales line + ACOS line]  [link: Open campaigns]
    Band 4  Stock now             [scope statement + "never added" statement]
                                  [OvStockPanel FBA]  [OvStockPanel Domestic]
```

Hierarchy: band titles are the only large headings (`--yfn-fs-lg`); each band head carries a one-line question hint, the
source label, a state badge and a data timestamp. KPI numbers are the largest type on the page (24 px). Charts are the main
body of every band; there is no table anywhere.

### Chart family per content block (answers the PRD open questions)

| Block | Presentation |
|---|---|
| C1 Period KPIs | Four tiles (value + state), not a chart; each tile is a toggle that selects the metric of C2. |
| C2 Period development | One chart, one metric at a time: Units = bars, GMV = line with area, Net profit = bars (negative in danger colour), Net margin = line on a percent axis. Missing day = gap (no point, no bar, never zero). |
| C3 Category contribution | Horizontal bars of the chosen measure per bucket. Real categories use the measure colour. `unclassified` and `ambiguous` use one grey identity and are always pinned below the real categories, with their translated label and a tooltip reason. Bucket identity is (kind, key): the axis uses `kind:key` ids, labels are looked up, so a real category called "Unclassified" never merges with the synthetic bucket. No share percentages are computed (a profit "share" with mixed signs would be misleading and the server does not provide one). |
| C4 Marketplace contribution | Same chart type as C3, `unknown` bucket in grey, pinned last. |
| C5 Advertising | Inline KPIs (spend, ad sales, ad orders, ACOS) plus a combined chart: spend as bars and ad sales as a line on the money axis, ACOS as a line on a second percent axis. Ad type segment (All / SP / SB / SD) re-queries the advertising endpoint only. |
| C6 FBA stock | Horizontal bars, one bar per source balance (never stacked, never summed), plus a by-category bar chart for one picked balance. |
| C7 Domestic stock | Same structure as C6 with the domestic balances and a different colour identity. |
| C8 Provenance and state | Scope strip above the bands (applied period/marketplaces/currency from the server echo, as-of, completeness, warnings, conversion) plus per-band head (source, state badge, own timestamp). |

### Keeping the two stock positions apart (open question)

- Separate panels, each with its own heading ("FBA stock", "Domestic warehouse stock"), own source line, own snapshot time.
- Different colour identity (FBA = chart-2 blue, Domestic = chart-8 brown) and a coloured top edge on each panel.
- Panels sit side by side only when each can be at least 520 px wide, otherwise they stack; there is no shared axis, no shared
  legend and no combined or "total stock" figure anywhere.
- A band-level statement says "Current snapshots. The period and marketplace filters do not apply to stock." (rendered from
  `dateScopeApplied` / `marketplaceScopeApplied`) and "FBA and domestic stock are separate positions and are never added."
- Balance bars carry the note "Balances overlap and are not additive."

### Unknown aggregates (open question)

A stock aggregate whose rows have differing or missing units arrives with every balance `missing`. The bar chart is **not**
drawn with empty axes; it is replaced by a bordered "Quantity unknown" block that names the server reason code translated
(`differingUnits`, `missingUnitValues`) and the number of unit variants. A single balance that is `missing` in an otherwise
known aggregate stays on the axis with the label "(unknown)" and no bar. By-category bars follow the same rule per bucket.

### Synthetic buckets (open question)

Grey identity, always last, translated labels ("Unclassified", "Ambiguous", "Unknown marketplace"), a one-line note under
the chart ("Grey bars are explicit buckets, not real categories or marketplaces. All bars add back to the period total."),
tooltips with the stable reason code translated, and the fact-row count of the bucket. Labels are never invented from `null`.

### Multi-currency (open question)

Original mode can return several currency lines. One currency-line picker (segmented control) appears in the Sales band only
when there is more than one line and drives the KPI tiles, the daily chart and both contribution charts at once. Lines are
shown one at a time; the picker note says they are never added. Advertising has its own picker, because its conversion
statement is independent (contract 9). Each block shows the `ConversionNote` of its own response.

## 6. Tokens

New tokens are aliases only; no colour literal is introduced. (`overview.css`, `:root`.)

| Token | Value | Use |
|---|---|---|
| `--ov-c-units` | `var(--yfn-chart-2)` | Units bars, units contribution |
| `--ov-c-gmv` | `var(--yfn-chart-1)` | GMV line / bars |
| `--ov-c-profit` | `var(--yfn-success-600)` | Net profit bars |
| `--ov-c-loss` | `var(--yfn-danger-600)` | Negative profit bars |
| `--ov-c-margin` | `var(--yfn-chart-3)` | Net margin line |
| `--ov-c-ad-spend` | `var(--yfn-chart-6)` | Ad spend bars |
| `--ov-c-ad-sales` | `var(--yfn-chart-4)` | Ad sales line (never GMV colour) |
| `--ov-c-acos` | `var(--yfn-chart-3)` | ACOS line |
| `--ov-c-fba` | `var(--yfn-chart-2)` | FBA position identity |
| `--ov-c-domestic` | `var(--yfn-chart-8)` | Domestic position identity |
| `--ov-c-synthetic` | `var(--yfn-gray-400)` | unclassified / ambiguous / unknown buckets |
| `--ov-band-gap` | `var(--yfn-space-5)` | Space between bands |
| `--ov-panel-pad` | `var(--yfn-space-3)` | Panel padding |
| `--ov-kpi-value-size` | `var(--yfn-fs-xxl)` | KPI numbers |
| `--ov-chart-h-hero` | 220 / 260 / 300 / 340 px by breakpoint | Daily chart height |
| `--ov-chart-h-panel` | 220 / 240 / 260 px by breakpoint | Ads and stock chart height |
| `--ov-bar-row` | 26 px | Row height of horizontal bar charts |
| `--ov-col-min` | 520 px | Minimum column width before two-column bands stack |
| `--ov-scroll-max` | 420 px | Height at which a bar chart scrolls inside its own box |

Typography: existing scale (`--yfn-fs-*`). Band title `fs-lg` semibold; band hint `fs-sm` muted; tile label `fs-xs`
uppercase-free semibold secondary; tile value `fs-xxl` semibold tabular; chart text `--yfn-chart-text`, grid `--yfn-chart-grid`.
Charts read colours with `cssToken`, no literals in components or CSS.

Chart conventions: animation off; grid `containLabel`; tooltip trigger `axis` for time series and `item` for bar rows;
tooltip text always includes the metric, the value (or "Unknown" / "No data (gap)") and the currency code; no symbols on
amounts (currency code shown beside the value, as the rest of the workbench does); labels from the server are HTML-escaped in
tooltips; `aria.enabled` plus a descriptive `aria-label` on each chart host.

## 7. Component map

| Component | Kind | Responsibility |
|---|---|---|
| `OverviewView.vue` | new view | Wiring: URL state, three requests (overview, options, advertising), selection state, band composition |
| `OvFilterBar.vue` | new | `QueryBar` fields: period, marketplaces, currency |
| `OvJumpNav.vue` | new | In-page jump strip (scrolls to band ids) |
| `OvBandHead.vue` | new | Band title, question hint, source label, state badge, timestamp |
| `OvBlockNotice.vue` | new | Maps a block state (`partial`/`empty`/`unavailable`) to `StateNotice` |
| `OvSegment.vue` | new | Small segmented control (currency line, measure, ad type, balance) |
| `OvKpiStrip.vue` | new | Four tiles, each a toggle selecting the daily-chart metric |
| `OvTrendChart.vue` | new | Daily chart of the selected metric |
| `OvContributionChart.vue` | new | Bucket bars for categories or marketplaces |
| `OvAdsPanel.vue` | new | Advertising KPIs, ad type segment, combined chart, link |
| `OvStockPanel.vue` | new | One stock position: head, state, balance bars, by-category bars |
| `overviewCodec.ts` | new | URL codec, validation, scope chips |
| `overviewMetrics.ts` | new | Metric/balance definitions, label keys, number helpers |
| `overviewCharts.ts` | new | Pure ECharts option builders |
| `overview.css` | new | `ov-` classes and `--ov-*` tokens |
| `api/overview.ts`, `types/overview.ts` | new | Typed request/response, runtime parsing, ads scope derivation |
| reused unchanged | | `EChart`, `PageFrame`, `QueryBar`, `DateRangeField`, `OptionSelect`, `CurrencySelect`, `DataState`, `StateNotice`, `AppliedScope`, `ProvenanceBar`, `ConversionNote`, `MetricValue`, `TagBadge` |

## 8. Responsive rules (existing breakpoints: xs <640, sm 640, md 1024, lg 1280, xl 1600)

| Width | Rules |
|---|---|
| xs (<640) | One column. `QueryBar` becomes its bottom drawer (existing behaviour). KPI tiles 2x2 (up to 767 px). Daily chart 220 px. Contribution charts full width; bar labels are truncated to 96 px (stock bars 110 px), 150 px (170 px) from 640 px up. Jump strip scrolls horizontally. Stock panels stacked. |
| sm (640-1023) | One column. KPI tiles 2x2 up to 767 px, one row of four above. Daily chart 260 px. |
| md (1024-1279) | Rail collapsed by the shell. One column for contribution and stock (each panel would be under 520 px). Daily chart 300 px. |
| lg (1280-1599) | Contribution panels two columns when each is at least 520 px (auto-fit grid), stock the same. Daily chart 300 px. |
| xl (>=1600) | Two columns for contribution and stock; daily chart 340 px, panel charts 260 px. Content max width stays the shell's 1920 px. The advertising band is always one panel: KPIs above its chart. |

Horizontal bar charts size to their rows (26 px per bucket plus axis); beyond 420 px the chart scrolls inside its own box
instead of dropping buckets. No bucket is hidden or merged for space.

## 9. State rules

Page level (the overview request), through `DataState`:

| State | Presentation |
|---|---|
| Invalid query (no held data) | `DataState` invalid list, no request is sent |
| Loading, nothing held | `DataState` skeleton |
| Refreshing, data held | Content dims, thin progress line (`DataState`) |
| Error, nothing held | `DataState` error with Retry |
| Error, data held | Banner "Refresh failed. Showing the previous result." |
| Stale (draft differs or held result belongs to an older query) | Banner from `DataState` |

Block level (from the response, independent of each other):

| Block state | Presentation |
|---|---|
| `available` | Content, state badge hidden |
| `partial` | Content plus warning badge in the band head, coverage text (covered / expected days, missing dates) in the Sales band; days without data are chart gaps |
| `empty` | Content replaced by an "empty" notice: covered, no facts, explicitly "not a value of zero" |
| `unavailable` | Dashed notice with the server reason; no chart |
| Metric `missing`/`unknown` | KPI tile shows the existing `MetricValue` unknown/missing mark; chart point is a gap; bar absent with "(unknown)" in the label |
| Metric `zero` | Rendered as a real zero |

The sales state never hides stock and the stock states are never folded into the sales completeness: the Stock band is its own
`DataState` that only depends on the request phase, and each stock panel carries its own `available/empty/unavailable` state.
Advertising has a separate request and its own `DataState`; its meta (`completeness`, `coverage`, `conversion`) comes from its own
response.

Interactions: KPI tile toggles (button, `aria-pressed`, visible focus ring); segmented controls are `el-radio-group` and the stock balance picker is a small `el-select`;
Ctrl/Cmd+Enter applies (inherited from `QueryBar`); no chart click handlers; hover tooltips only; jump strip scrolls with
`prefers-reduced-motion` respected (instant scroll).

## 10. Contract needs raised and their resolution (supervisor-approved; recorded in OVERVIEW_CONTRACT.md section 14)

1. Marketplace option ids from `GET /sales/options` (`sites`) are exactly `mart.shops.market_id`, the value `siteIds` filters. Resolved: the Overview reuses
   that option set.
2. Stock block shape when `state` is `empty` or `unavailable` is now explicit (nulls and `rows`/`unitVariants` of `0` or `null`, `byCategory: []`, no invented
   zero). The parser reads `totals`, `unitState`, `unitReasonCode`, `rows`, `unitVariants` as nullable and `byCategory` as optional, exactly matching that shape.
   Resolved: an `empty` position renders "Empty snapshot", an `unavailable` position renders "No published snapshot"; neither draws a chart or a quantity.
3. The stock quantity unit is never named by the contract (only `single/mixed/missing`); the UI prints no unit text. No change requested.
4. `siteIds` maximum is 100, shared with the advertising query. Resolved: client validation (`MAX_SITE_IDS = 100`) and message updated.
5. The advertising call sends the existing `AdsScope` only; `AdsQuery` defaults (page 1, size 50) apply. Resolved: no frontend change.

## 11. Delivered skeleton (what is implemented, what is not)

Implemented (API-bound, no data of its own): route and rail entry; query bar (period incl. include-today, marketplaces, currency) with URL state; the four bands;
KPI tiles as metric picker; daily chart; category and marketplace contribution charts with explicit synthetic buckets; advertising panel with ad-type segment and
campaigns link; two stock panels with balance bars, unit-unknown block and by-category bars; page, block and advertising state handling; typed parsers that reject
source mix-ups; i18n keys. Not implemented by design: any table, export, drill-down other than the campaigns link, prior-period comparison, forecast, stock
history, shop breakdown, product/ASIN visuals. Not verified: build, type-check and any browser rendering (none was run in this task).

## 12. Design adjustments after the backend landed (OverviewQueries.cs read, no contract mismatch found)

1. A `partial` period with no published facts has no totals line (the backend returns `totals: []`, `trend: []`). The Sales band now says "No sales facts were published for the covered part of this period. This is not a value of zero." instead of drawing four tiles of "not provided"; both contribution charts use the same sentence.
2. The Stock band no longer wraps a second `DataState` around the same request. Loading, error, refresh-failed and stale banners are shown once, by the Sales band; until the response exists the Stock band shows a short "waiting" notice. Stock is still never marked stale by the period.
3. Verified against the backend: envelope and `conversion` block shapes, metric objects (`present`/`zero`/`missing`, decimal strings), category and marketplace buckets (`kind`+`key`, label null for synthetic), stock `empty`/`unavailable` nulls, `coverage.sources[]`, `siteIds` maximum 100. The adapter's tolerances already match; no field was renamed.
