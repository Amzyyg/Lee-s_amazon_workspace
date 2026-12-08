# Advertising frontend: workflow and legacy coverage map

Owner: frontend design lead (exclusive design authority for this run). English only. Replaces the earlier standalone "term analysis" model.

## 1. Workflow (information architecture)

```
/advertising/campaigns                         Campaign workbench (list)
  filter form (apply/reset)  ->  Overview (daily trend, collapsible)  ->  Results sheet
  results: [Flat | Classified] + targeting-type + compare + page size
  campaign name  --opens in a NEW tab-->  /advertising/campaigns/:marketId/:campaignId?from&to&tab&group&family&target

/advertising/campaigns/:marketId/:campaignId   Campaign detail (one page, own dates)
  title + context band (shop, market, state, budget/day, ad type, targeting, portfolio, settings as of)
  date form + 7 presets  (applying new dates clears every selection and simulation result)
  Placements (campaign-wide, collapsible)
  tabs: Ad groups | Targets | Search terms | Global search terms | Global target terms (manual campaigns only)
  scope bar  (ad group  ->  ad group + target)  drives Targets (group) and Search terms (group/target)
  report sheet: toolbar, table (server sort, whole-population totals row), single pager (25/50/100)
  side docks: term inspector, search-term simulation, target simulation
```
`/advertising/terms` is retired (redirects to the campaign list): the legacy app had no standalone term page; keyword-global and
search-term-global are tabs inside the campaign detail and are always evaluated for ONE campaign and its ASIN-related campaigns.

## 2. Key rules implemented in the UI
- Selection (search terms / targets) lives in a Pinia store keyed by `market:campaign:startDate:endDate`; it survives paging, sorting,
  page-size, aggregation, comparison, tab and drilldown changes; a different dates key clears it and the held simulation result.
- Page tri-state and whole aggregate-row selection call ONE atomic `addMany` (all-or-nothing against the 2000 limit, with a visible notice).
  A row is "fully selected" only when every (ad group, spelling) pair of that row is selected.
- Search-term candidate identity = ad group ID + normalized COMPLETE query (trim, collapse whitespace, case-fold). Target identity = ad group + family + target ID.
  Rows without a stable ID may still be copied (target text) but are excluded from simulation and said so.
- Copy writes the distinct ORIGINAL spellings (search terms) / clean target texts (targets), first appearance order, one per line.
- A simulation result is shown only while its selection key and dates equal the current selection (stale otherwise); nothing is written anywhere.
- Period comparison is a second request for the same page. Windows d7/d14/d30 end the Beijing day BEFORE yesterday; the UI displays the server's dates and
  presents `noRecord` / `uncovered` as distinct states, never 0.
- Budget utilization: inline bar from the row summary (paired days only); click/hover opens a calendar fed by `budget-usage`; zero budget, missing and ratio are distinct.
- Contribution (share) bars use whole-filter denominators supplied by the server; cost share may be withheld ("unknown") in a mixed-currency scope.
- Totals row is the whole filtered population, never the page; one line per currency. Missing = dash, zero = 0.
- Metadata (budget, state, type, portfolio) is "as of the selected end date" with its date; delivery state of ad groups/targets is the latest observed evidence (popover lists evidence).
- SB / SD: honest "not connected" sections/states from `options.adTypes` and the sections endpoint; nothing is faked.

## 3. Legacy -> new coverage map
| Legacy capability | New location | Backend contract |
|---|---|---|
| List filters (shop, market, ad type, dates + 7 presets, name, portfolio, ASIN, SKU, state default Enabled, targeting) | `AdsFilterBar` | list request `asinText/skuText`, options.adTypes |
| Flat ledger: server sort of whole population, 25/50/100, bottom total, compare previous period, contribution bars, state/serving, budget as of end date | `CampaignLedger` | list query (+usage, metadataDate, comparisonCohort) |
| Classified view SP(6 categories)/SD/SB, independent per-category paging, whole-scope shares | `ClassifiedView` | sections query + category campaigns query |
| Overview daily trend (8 metrics) | existing `TrendPanel` | overview query |
| Budget-utilization bar + daily calendar | `BudgetUsageBar`, `BudgetUsageCalendar` | list `usage`, budget-usage |
| Detail header, settings-as-of | `ContextBand` | header query |
| Placements section | `PlacementSection` | `placements` report |
| Ad group tab with delivery state | `ReportTable` (kind adGroups) | `adGroups` report |
| Target tab (keyword + product/auto targets, match chip, bid, state), group drilldown, target selection/copy | `ReportTable` (kind targets) + `SelectionTray` | `targets` report |
| Target removal simulation | `SimulationDock` (targets) | simulations `batchTargetRemoval` |
| Search terms detail / Merge same words (multiset) | `SearchTermsPanel` | `searchTerms` report (aggregate) |
| Period comparison selected/d7/d14/d30, per-period visibility | `SearchTermsPanel` + `PeriodStrip` | `searchTerms/windows` |
| Term inspector (spellings x groups, source targets) and whole-row selection | `TermInspector` | aggregate row members |
| Negative-term batch simulation (per-group + combined before/removed/after/change) | `SimulationDock` (terms) | simulations `batchSearchTermRemoval` |
| Drilldown ad group -> target, scope bar, URL deep link | `ScopeBar`, route query | report `scope` echo |
| Global target terms (keyword picker, same-text presence by match type, expandable details, ASIN choice) | `GlobalPanel` | `global` (mode keyword/campaignKeywords), `keyword-picks` |
| Global search terms (current vs global, same-word aggregation, copy) | `GlobalPanel` | `global` (mode campaignTerms/keyword) |
| Source coverage / notices / delayed data warning | `ReportInfo` | `coverage.sources[].latestDate`, `warnings` |

## 4. Integration follow-up additions
- **Overview trend** is advertising-specific (AdsTrendPanel, shared TrendPanel untouched): any number of the 11 trend metrics, each scaled independently (0..own max), legend with real ranges, tooltip with real values, calendar days without a value are gaps (never zero, never connected), previous period dotted under the same scale, currency switch.
- **Reporting refresh** (`ReportingRefresh`, header action of the campaign list and detail): reuses the existing collection store, gating, confirmation and pending/running/history mechanism for `recentTwoDayAdsSales` (legacy "Update reporting data") and `todaySpSales` (legacy "Today sales + SP ads refresh"). Nothing starts on render; only a confirmed click sends `{capabilityKey}`. When a run finishes (succeeded/partial), the existing detail revision also re-reads the active global report and keyword picker. `salesYesterdayToday` is sales-only and stays on the Collection page.- Single search-term removal / single-target removal are the batch simulations with one selected item (inspector "Add to simulation" then Run) and return the same before/removed/after/change figures.
