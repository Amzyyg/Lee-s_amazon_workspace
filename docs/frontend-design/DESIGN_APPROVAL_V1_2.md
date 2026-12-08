# YFN Workbench - Design Approval v1.2 amendment (binding)

Authority: Claude Opus, sole frontend design authority. Date: 2026-10-24.
Base: DESIGN_APPROVAL.md v1.1 (C1 "Ledger Workbench"). v1.1 stays binding everywhere this document does not change it.
Inputs: TASK.md, LEGACY_PARITY_ADDENDUM.md (parent-verified business rules A-D), SONNET_PARITY_SPEC.md (functional proposal; not design authority), approved/*.
Scope of this amendment: structure, placement, URL keys, states, tokens, responsive rules and the Vue skeleton for the five legacy-parity gaps. No backend, adapter, parser or business logic is implemented here; those are `BIND` slots.

**Decision: v1.2 APPROVED (structure).** Implementers may fill the `BIND(F-ADV-51..54, F-COL-11)` slots listed in section 8 inside the structure below. Anything else structural goes through DESIGN_APPROVAL.md section 12 (LCR).

Approved structural work vs Sonnet functional contract:
- This document owns: where things are, what they look like, which URL keys exist, which states are visibly distinct, and the component/prop surface.
- SONNET_PARITY_SPEC.md owns (as a proposal the parent approves): endpoint paths, request/response fields, validation, normalization, gates, parser consistency rules and tests. The view-model types in `src/types/adsParity.ts` mirror that proposal; the backend lane may rename fields (names only, never semantics) through the parent.

---

## 1. Design concepts and selection (structurally new elements only)

### 1.1 Gap 1 - choose one ASIN, show related-campaign scope and mixed-ASIN coverage

| Concept | Description | Verdict |
|---|---|---|
| A1 Scope field + scope panel | "Advertised ASIN" select in the Terms QueryBar primary row right after "Current campaign" (draft; Apply writes `asin`). A `RelatedScopePanel` in block 3 (scope), below AppliedScope/ProvenanceBar, states the resolved ASIN, choices, included campaigns and mixed-ASIN coverage. | **SELECTED** |
| A2 Chooser in GroupNavigator | ASIN list at the top of the left group navigator, applied on click. | Rejected: changes scope without Apply (breaks v1.1 draft vs applied), the navigator becomes a select below lg, and it mixes scope with in-result navigation. |
| A3 Blocking modal | When several ASINs exist, a modal forces a choice before anything renders. | Rejected: hides current-campaign rows that are still valid, a modal has no durable URL, and it fails keyboard flow on reload. |

Reasons for A1: the ASIN is scope (it changes which related items exist), so it belongs with the other scope fields under draft/apply and in the URL; the Sales `SourceCoveragePanel` already set the precedent of a collapsible scope-explanation panel in block 3; current-campaign rows stay visible while the related part honestly says "Choose an ASIN".

### 1.2 Gap 2 - selected period vs 7/14/30-day windows, fixed population, merged vs separate identity

| Concept | Description | Verdict |
|---|---|---|
| B1 Window column groups + period totals + lens toolbar | Main metric columns stay the selected period. When "Compare 7 / 14 / 30-day windows" is on, up to 3 chosen metrics get a grouped column each with 7 d / 14 d / 30 d sub-columns (sortable). `WindowTotalsTable` ("Full-scope totals by period") sits directly below TotalsStrip. `WindowLens` at the top of the result region holds identity mode, the window switch, window metrics and a definition line (dates, Asia/Shanghai, fixed population). | **SELECTED** |
| B2 Period switch | One segmented "period" selector re-labels all metric columns to one period at a time. | Rejected: no side-by-side reading, the user has to remember values, and totals/sort silently change meaning. |
| B3 Windows only in the source-detail inspector | Per-row drawer lists the four periods. | Rejected as the primary design: no sort or paging by window, no population totals. Kept as a possible later complement. |

Reasons for B1: comparison across periods is read left to right in one row; the selected-period columns, sort and totals of v1.1 are untouched when windows are off (the request is identical to v1.1); window totals are a separate full-scope object and are presented as such, never as a sum of rows; "no record" and "not covered" have their own visible cell states, so neither can be read as zero or as an ordinary missing value.

Identity mode: a segmented control in `WindowLens` (view selector, applies at once like tabs and sort, writes `ident`). It is not a QueryBar draft field because it does not change which data is read; it changes what one item is. Because it changes item identity, it is part of the selection scope key (selection clears with `terms.selection.clearedScope`).

### 1.3 Gap 3 - daily and period budget utilization

| Concept | Description | Verdict |
|---|---|---|
| C1 Overview panel in campaign detail | `BudgetUsagePanel` in the detail Overview tab after TrendPanel: summary tiles (period usage + delta, paired spend / paired budget, day coverage, last known daily budget as a separate reference tile), a partial-coverage banner, and a collapsible daily breakdown table. | **SELECTED** |
| C2 Campaign list column | A "Period budget usage" column in CampaignTable. | Deferred (R-3): needs a list-level contract; next to `dailyBudget` it invites the exact confusion the Addendum forbids. Can be added later through an LCR. |
| C3 Trend series | Usage as a TrendPanel metric. | Rejected for v1.2: zero-budget and invalid days are non-ratio states that a line chart cannot show honestly; gaps would hide their reasons. |

Reasons for C1: usage is per campaign per day, which is exactly the detail address; the durable address rule (only `from`, `to`, `tab`) is preserved because the panel always asks for the previous period instead of adding a URL key; the last known daily budget is visibly separate (dashed reference tile with "not used to compute usage").

### 1.4 Gap 4 - search terms without targetId

No structural change. Selection, tray, what-if drawer and excluded-items display stay as approved. Display-only decision (implemented): the "No target ID" badge is a warning (blocking) on the Keywords and targets tab only; on Search terms it is neutral with the hint `terms.noTargetIdHintSearchTerm` (usable for search-term removal, matched by campaign, ad group and query). The union wording in the What-if request summary is content text in the existing `whatIf.*` / `terms.selection.*` namespaces and belongs to the functional lane. A per-identity "members to be removed" breakdown is deferred (R-5).

### 1.5 Gap 5 - real fixed-window collection with phase blocking and actual run state

| Concept | Description | Verdict |
|---|---|---|
| E1 Cause badge + phase banner + run window | Each task row adds a server-reported block-cause badge next to the availability badge; the backfill banner title names the reported phase (initial 60-day collection / six-month backfill); RunLifecycle adds "Run window (Asia/Shanghai)" from the run record. | **SELECTED** |
| E2 Six-gate checklist per task | A checklist of the six server gates with pass/fail marks. | Rejected: the contract reports one `blockCode`, not six gate results; drawing a checklist would make the client invent gate states. |

Start gating, confirm dialog, unconfirmed hold and polling stay exactly as v1.1 section 4.8 / 8.4. Nothing on the client can enable Start.

---

## 2. URL scheme amendment (v1.1 section 1.2)

`adv-terms` adds four keys. Other routes are unchanged (campaign detail keeps only `from`, `to`, `tab`).

| Key | State field | Written by | Default (omitted from URL) | Rule |
|---|---|---|---|---|
| asin | selectedAsin | Apply (draft scope) | none | Requires `campaign` (codec issue `validation.asinNeedsCampaign`). Cleared in the draft whenever market or campaign changes. Not offered by the campaign -> blocking issue `validation.asinNotOffered`; never sent, never substituted. |
| ident | identityMode | immediate (view selector) | separate | Search terms only. Page resets to 1. Part of the selection scope key. |
| win | windowsOn | immediate (view selector) | 0 | Kept across tabs, rendered on Search terms only. Turning it off resets a window sort to the default sort. |
| wm | windowMetrics | immediate (view selector) | cost, adOrders, acos | Repeated key like `shops`; 1..3 of `cost, adSales, adOrders, clicks, impressions, acos, ctr, cvr, cpc`. |

Sort (`sort`, `dir`) also accepts `<window>.<metric>` (for example `d7.cost`) only while `win=1`, on Search terms, for a metric in `wm`; otherwise it decodes to the default sort. Changing tab away from Search terms resets a window sort.

Selection scope key (v1.1 D1 extended): `toTermScope + selectedAsin + identityMode`.

---

## 3. Analysis Frame placement (block order is unchanged)

Terms (`/advertising/terms`):

```
1  Header + 1b Tabs (Keywords and targets | Search terms | Query compare)
2  QueryBar primary: Date range | Current campaign | Advertised ASIN (NEW) | Keyword    More: Shop, Site
3  AppliedScope chips (+ ASIN chip, + Identity chip when merged) | ProvenanceBar
   RelatedScopePanel (NEW; when a current campaign is applied and a term tab is open)
7  Workspace: GroupNavigator | result region | SelectionTray
   result region (Search terms tab):
     WindowLens (NEW): [Separate sources | Merged query]  [x] Compare 7/14/30-day windows  [window metrics]
                       hint line; definition line (window end, Asia/Shanghai, fixed population, ranges)
     DataState:
       TotalsStrip (selected period, unchanged)
       WindowTotalsTable (NEW, only when windows on)
       TermTable: ... metric columns (selected period) | <Metric> by window [7 d | 14 d | 30 d] x up to 3 | Actions
       TablePager
```

Campaign detail Overview tab: `KpiBand > TrendPanel > BudgetUsagePanel (NEW)`.

Collection task row header: `[label + window description]  ...  [Available/Unavailable] [block cause (NEW)]`; RunLifecycle times grid adds "Run window (Asia/Shanghai)".

---

## 4. Module details and states

### 4.1 Advertised ASIN field and RelatedScopePanel

`AsinScopeField` (QueryField width lg). Reason line = warning text; hint line = muted text. Never silent.

| Situation | Control | Reason / hint |
|---|---|---|
| No current campaign in draft | disabled | hint `asin.needCampaign` |
| Options loading | disabled, loading | hint `asin.loading` |
| Options request failed | disabled | reason `asin.failed` |
| `unavailable` | disabled | reason = server reason or `asin.unavailable` |
| `none` | disabled | reason `asin.none` |
| `single` | disabled; shows the automatic ASIN; URL stays empty | hint `asin.single` |
| `multiple`, nothing chosen | enabled, placeholder "Choose one ASIN" | reason `asin.chooseOne` (non-blocking: current-campaign rows still load) |
| `multiple`, valid choice | enabled | hint `asin.chosen` |
| chosen ASIN not offered | enabled (so it can be cleared) | reason `asin.notOffered`; QueryBar issue blocks Apply |

Option rows: ASIN (mono), "{n} related" / "related count unknown", and a "Historical" or "State unknown" badge from `stateBasis`.

`RelatedScopePanel` (rendered from the server `relatedScope` only):

| relatedScope.state | Rendering |
|---|---|
| (null, loading) | static line "Resolving related campaigns..." |
| (null) | static line "Not reported by the server" |
| resolved | button line: "ASIN X: n related campaigns in the same market" + [automatic/chosen] + "m also advertise other ASINs" (info) + "u unknown" (warning); expands to: current-campaign mixed line, ASIN choices (selected = brand badge), table Related campaign (name + market/campaign IDs) / State and delivery (StatusPair) / Also advertises other ASINs (Yes (n) / No / Unknown); empty list says so in words |
| selectionRequired | warning line "Choose an ASIN to include related campaigns. Only the current campaign is shown." |
| noAsin | warning line |
| unavailable | dashed sunken line with the server reason |
| notApplicable | not rendered |

TermTable "Related campaigns" column, when the scope is not resolved, shows "ASIN needed" / "No ASIN" / "Unavailable" in warning text instead of "None" (never 0).

### 4.2 Windows and identity

`WindowCell` states (also used in WindowTotalsTable):

| State | Rendering | Meaning |
|---|---|---|
| present | MetricValue (all v1.1 value states apply) | records exist in the window |
| noRecord | dashed-outline chip "No record", tooltip + sr text "...This is not zero." | covered window, no record for this identity |
| uncovered | warning italic chip "Not covered" | window not fully collected |
| not provided | "Not provided" (v1.1 notProvided) | the row carries no window object |

`WindowTotalsTable`: caption "Full-scope totals by period"; columns Period, Currency, With records ("x of N"), chosen metrics. Rows: Selected period (one per currency), then each window (one per currency, or one state row for noRecord/uncovered). `windowTotals` null -> dashed one-line "not provided" state in the same place (LCR-1 pattern).

`WindowLens` definition line (shown while windows are on): "Windows end {date}, which is today minus 2 days in Asia/Shanghai. Rows and window totals use the {N} search terms of the selected period. Terms seen only in a window are not added." plus the three ranges. Before data: the pending variant.

Merged identity: Source family shows "Keyword + product target" when the merged item has both families; Target ID column shows "Merged: n source rows" (info badge).

### 4.3 Budget usage

`UsageValue` states:

| State | Rendering |
|---|---|
| ratio | percent (tabular) + optional 64x4 meter; > 100% uses the over tone and the text "Over budget"; a real 0 shows 0.00% |
| zeroBudget | dashed chip "Budget 0, no ratio" |
| missingCost / missingBudget / missingBoth | dotted chip "No spend" / "No budget" / "No spend or budget" |
| invalidInput | danger-outline chip "Invalid input" |
| noPairedDays (period) | dotted chip "No paired days" |

`BudgetUsagePanel`: header (title, period, "Dates in Asia/Shanghai", as-of), subtitle with the rule, DataState (idle "Budget usage is not loaded", empty, error + Retry, unavailable, partial, stale). Tiles: Period usage (+ ComparisonDelta, neutral polarity, "No baseline" when missing; "vs previous a to b" or "No previous period"), Paired spend / paired budget ("Sums over paired days only"), Day coverage ("p of e days paired" + gap counts with dates in the tooltip; warning border when p < e), Last known daily budget (dashed reference tile, "as of", "not used to compute usage"). Partial banner when p < e. Daily breakdown: collapsed button "Daily breakdown (n days)"; table Date / Spend / Budget / Budget recorded for / Usage.

### 4.4 No-targetId search terms
See 1.4. The Run gate and excluded-items list stay as v1.1.

### 4.5 Collection
Block cause badge tones: backfillActive, sourceIncomplete, timezoneUnverified -> warning; schedulerUnreachable -> danger; notConfigured, other -> neutral; activeRun -> info. Shown only while the capability is unavailable and the server sent a code. Banner title uses `collection.backfill.<phase>` when `backfill.phase` is present. Run window: "a to b" or "Not reported".

---

## 5. Component map (additions and changes)

OPUS = structure/template/styles; SONNET/DeepSeek = only BIND slots and non-visual logic.

| Component / module | Path | Status | Responsibility |
|---|---|---|---|
| AsinScopeField | views/advertising/terms/AsinScopeField.vue | NEW | ASIN draft field with all option states |
| RelatedScopePanel | views/advertising/terms/RelatedScopePanel.vue | NEW | Related-campaign scope, choices, mixed-ASIN coverage |
| WindowLens | views/advertising/terms/WindowLens.vue | NEW | Identity mode, window switch, window metrics, definition line |
| WindowTotalsTable | views/advertising/terms/WindowTotalsTable.vue | NEW | Full-scope totals by period |
| WindowCell | components/value/WindowCell.vue | NEW | present / noRecord / uncovered / not provided |
| UsageValue | components/value/UsageValue.vue | NEW | Usage ratio and non-ratio states, meter |
| BudgetUsagePanel | views/advertising/detail/BudgetUsagePanel.vue | NEW | Budget usage summary, coverage, daily breakdown |
| TermTable | views/advertising/terms/TermTable.vue | CHANGED | Optional props identityMode, windowKeys, windowMetrics, windowMetricsOf, identityOf, relatedState; window column groups; merged display; no-targetId badge by kind. Defaults render v1.1 |
| TermAnalysisView | views/advertising/TermAnalysisView.vue | CHANGED | Placement + BIND slots for ASIN options, relatedScope, windows, identity |
| termCodec | views/advertising/termCodec.ts | CHANGED | Keys asin/ident/win/wm, window sorts, scope key, termParityChips |
| CampaignDetailView | views/advertising/CampaignDetailView.vue | CHANGED | BudgetUsagePanel in Overview + BIND request slot |
| CollectionTaskRow / RunLifecycle / CollectionView | views/collection/* | CHANGED | Cause badge, run window, phase title |
| adsParity types | types/adsParity.ts | NEW | View-model types mirroring SONNET_PARITY_SPEC 2-4 |
| advertising types | types/advertising.ts | CHANGED | TermWindowKey, TermSortField; TermItemsRequest.sort widened |
| collection types | types/collection.ts | CHANGED (additive optional) | blockCode, backfill.phase, run.window |
| Parity strings | i18n/en.parity.ts + i18n/index.ts | NEW / CHANGED | v1.2 keys merged into the typed table |
| Tokens | styles/tokens.css | CHANGED | section 6 |

Untouched on purpose (functional lanes): SelectionTray, SelectionTrayBody, SimulationDrawer, QueryCompareTool, GroupNavigator, stores/termSelection.ts, utils/copyFormats.ts, utils/termKeys.ts, every api/*.ts, en.ts.

---

## 6. Tokens (v1.1 section 6 additions)

| Token | Value | Use |
|---|---|---|
| --yfn-vs-norecord-fg | gray-500 | "No record" text |
| --yfn-vs-norecord-border | gray-300 | "No record" dashed outline; zero-budget chip |
| --yfn-vs-uncovered-fg / -bg | warning-600 / warning-50 | "Not covered" |
| --yfn-period-head-bg / -fg | brand-50 / brand-600 | Window column headers, period caption, definition line rule |
| --yfn-usage-track / -fill / -over | gray-200 / brand-500 / warning-600 | Usage meter |
| --yfn-usage-meter-w / -h | 64px / 4px | Usage meter size |

No new colour literal outside tokens.css. Every new state has a text label; colour is never the only signal. Violet stays reserved for what-if.

---

## 7. Responsive rules (v1.1 section 7 additions)

| Region | xl / lg | md | sm | xs |
|---|---|---|---|---|
| Advertised ASIN field | inline primary row (lg width) | inline primary | in the Filters bottom drawer, stacked | same as sm |
| RelatedScopePanel | one line; table with fixed campaign column, max-height 280 with scroll | same | table without fixed column, scrolls horizontally | same as sm |
| WindowLens | one row, wraps | wraps | wraps | each control full width |
| Window column groups | up to 3 metrics x 3 windows | same | same | first window metric only (URL keeps the full choice) |
| WindowTotalsTable | full width, scrolls horizontally if needed | same | same | same |
| BudgetUsagePanel tiles | auto-fill min 200px | same | same | one column |
| Budget daily table | collapsed by default, max-height 360, horizontal scroll | same | same | same |
| Collection badges | right of the title, wrap | same | same | wrap under the title |

Tables keep the v1.1 rule: values never wrap, the region scrolls, the page never scrolls horizontally.

---

## 8. BIND inventory (v1.2)

| ID | File | Instruction |
|---|---|---|
| BIND(F-ADV-51) | TermAnalysisView.vue `asinOptions/asinLoading/asinFailed` | useRequest(fetchAsinOptions) on the draft market+campaign; stale key `${marketId}:${campaignId}`; reset on clear |
| BIND(F-ADV-51) | TermAnalysisView.vue `relatedScope` | server `relatedScope` of the applied query |
| BIND(F-ADV-51, F-ADV-52) | TermAnalysisView.vue `currentItemsRequest` | add `selectedAsin` (omit null; never while not offered), `identityMode` and `windows` (Search terms) once the backend ships them; strict echo |
| BIND(F-ADV-52) | TermAnalysisView.vue `windowsMeta/windowTotals/windowMetricsOf/identityOf` | parsed envelope `windows`, `windowTotals`, item `windowMetrics` and identity fields |
| BIND(F-ADV-53) | CampaignDetailView.vue `budgetPhase/budgetData/budgetError/budgetStale/retryBudget` | useRequest(fetchBudgetUsage) with `comparison: true`, same watch/reset as the detail |
| (F-COL-11) | api/collection.ts parsers | accept optional `blockCode`, `backfill.phase`, `run.window` (types already allow them) |
| (F-ADV-54) | stores/termSelection.ts, SimulationDrawer request building | functional lane; no template change required |

## 9. Integration notes
- `en.parity.ts` is merged by `i18n/index.ts`; the parent may fold it into en.ts later with the same keys.
- `TermScope` is unchanged, so current requests are byte-identical to v1.1 until the BIND slots are filled. `win` defaults off for the same reason.
- Proposed checklist rows (parent records them): F-ADV-51 ASIN-scoped related campaigns; F-ADV-52 search-term windows and identity mode; F-ADV-53 campaign budget usage; F-ADV-54 query-identity removal without targetId; F-COL-11 server gates and real run state. All FE = SKELETON (structure approved, BIND open), BE = WAITING.

## 10. Remaining decisions (defaults applied; none blocks the skeleton)
- R-1 `multiple` with no ASIN chosen is non-blocking (current rows load; related part says "Choose an ASIN"). SONNET_PARITY_SPEC 2.5 proposed a blocking issue; I chose non-blocking because the Addendum only forbids silent choice and blocking would hide valid current-campaign data. Parent may override as a business rule.
- R-2 Windows default off (`win=0`) to keep the request identical until the backend ships windows. Can flip to on by default after the backend lands, without structure change.
- R-3 Budget usage in the campaign list is deferred (needs a list contract).
- R-4 `queryCompare` with `selectedAsin` (SONNET Q1): unchanged until the parent decides.
- R-5 Per-identity "members to be removed" breakdown in the What-if drawer: deferred, optional.
- No visual acceptance is claimed: nothing was rendered in a browser.
