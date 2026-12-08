# Overview — PRD-lite (content and data scope)

Status: planning deliverable, approved with corrections. Non-design: this document defines goals, user tasks,
content, data semantics and acceptance. It deliberately contains no layout, ordering, navigation, responsive or
wireframe decision, and no mandatory component choice; every structural question is labelled
`open design question for Claude`.

Companion document: `docs/OVERVIEW_CONTRACT.md` (exact request/response fields).

## 1. Goal

Add one new **Overview** section to the existing workbench that answers the first questions a seller asks about a
period: how much did we sell, in which markets, with what profit and margin, how did advertising perform, and how
much stock do we hold now.

The section is chart-first: every required subject is shown as a visualization, not as a data table. How many
panels or views the section has, their hierarchy, their density and which existing components they use are Claude's
decisions; only the business content is fixed here.

## 2. Non-goals

- No new collection, projection, mart view, database migration, package or service.
- No change to any existing module's behaviour, copy, contracts or queries.
- No forecast, target, budget planning or simulated transaction.
- No new filter model that pretends to scope data that has no real mapping (see 6.6 and 6.7).
- No prior-period comparison in v1.
- No table view of the detail grain; drill-down remains the job of the existing Sales, Advertising, FBA
  inventory and Domestic inventory pages.

## 3. User tasks (what the section must let a user do)

1. Pick a period and see the period's sales units, GMV, profit and profit margin for the whole business, not
   just for a page of rows.
2. See how those four figures developed day by day inside the period, with missing days visible as gaps.
3. See which product categories contributed the units, GMV and profit of the period, and how much of the
   period could not be attributed to one category.
4. See which marketplaces contributed the period's units, GMV and profit.
5. See advertising performance for the same period (spend, ad sales, ad orders, efficiency) without having to
   open the Advertising module.
6. See current stock for both stock positions the business actually keeps (FBA and domestic), without
   mistaking one for the other and without reading the numbers as marketplace- or period-scoped.
7. Recognise when a block is empty, incomplete or unavailable, and what currency the money figures are really in.

## 4. Required content inventory

Each item below is a required *content block*. Its presentation (chart family, size, position, interaction) is
Claude's decision.

| # | Block | Required reading | Source of truth |
|---|-------|------------------|-----------------|
| C1 | Period KPIs | units, GMV, profit, profit margin for the whole filtered period | sales facts, `source_key='salesAnalysis'`, `dimension='asin'` |
| C2 | Period development | the same metrics per business day | same facts, one row per day |
| C3 | Category contribution | units, GMV, profit per category bucket, plus explicit unclassified and ambiguous buckets | same facts, row-published `category` |
| C4 | Marketplace contribution | units, GMV, profit per marketplace, plus an explicit unknown bucket | same facts, `market_id` + `mart.shops` label |
| C5 | Advertising performance | campaign-grain spend, ad sales, ad orders and their ratios, plus ad trend | existing campaign-performance facts via the existing advertising overview endpoint |
| C6 | FBA stock | current published FBA snapshot, one figure per balance field | `mart.fba_inventory_current` (dataset `api_107`) |
| C7 | Domestic stock | current published domestic snapshot, one figure per balance field | `mart.domestic_inventory_current` |
| C8 | Provenance and state | applied period, applied currency, per-block state, coverage gaps, data timestamps | response metadata |

Blocks C1-C4 and C6-C7 come from one new read-only endpoint. C5 reuses the existing advertising overview endpoint.
Inventory is part of the new endpoint because no existing endpoint aggregates stock (see 6.7).

## 5. Scope

In scope: one new read-only ASP.NET endpoint plus an Overview section reachable from the existing shell; eight
content blocks; a period scope, a marketplace scope and a display-currency scope.

Out of scope: product-level or ASIN-level visuals, shop/storefront-level visuals, refund/return subject, review
subject, shipment transit subject, ad keyword/target/placement visuals, any write action, any export.

## 6. Data semantics that the content must preserve

### 6.1 Sales source choice

Two sales sources exist, published from two different interfaces with two different pinned dimensions:

- `salesAnalysis` = interface **072**, published with `dimension='asin'`.
- `productAnalyzeMultiIndex` = interface **070**, published with `dimension='source'`.

The Overview uses **`salesAnalysis` (072) only**, because:

1. It is the source the existing Sales module reports its default totals from, so the Overview's units, GMV,
   profit and margin can be compared with the Sales page for the same scope without a second definition.
2. It carries the row-published category of the business day when the source row has one
   (the projection reads `row.category` for **either** interface; a missing, blank or non-string value stays
   `NULL`, it is never stringified into a fake category). Absent categories are shown as unclassified; the
   Overview claims no category completeness it cannot prove.
3. The two sources are separate fact sets with different dimensions. They are never merged or summed, so the
   Overview names its source explicitly and offers no source switch.

The Overview does not assert what 070 can or cannot carry beyond its pinned dimension; it simply does not read it.

### 6.2 Metric definitions (must not be redefined)

- **Units** = sum of the published ordered-units fact (`units`).
- **GMV** = sum of the published order product sales amount (`sales`, projected from `orderProductSales`).
  Ad sales is never called GMV.
- **Profit** = sum of the published net profit amount (`net_profit`, projected from `salesNetProfit`).
- **Profit margin** = period net profit / period GMV, computed **once on the aggregate**. It is never the
  average of per-row margins.
- **Orders** = sum of the published order count (`orders`), context only.
- Money ratios are computed from the converted operands after currency conversion, never converted themselves.

### 6.3 Currency

- A request may ask for `original`, `CNY`, `EUR`, `GBP` or `USD`; `CNY` is the default, as elsewhere in the
  workbench.
- Conversion uses the existing monthly rate helper and the same rate source. Conversion is applied per business
  month before cross-month aggregation, and the response states what was really applied.
- When conversion cannot be applied, figures stay in their source currencies and the response says why. Amounts
  whose month or currency has no rate are **unknown**, never zero, and never copied from another month.
- A multi-currency period in `original` mode yields one totals line and one trend series per currency; those lines
  are never added together.
- Stock quantities are currency-free; inventory costs are not shown at all (the source publishes
  `purchaseCost`/`arrivedCost` without a currency and no landed cost is verified).

### 6.4 Missing data

A period total is unknown when any contributing fact row has no value for that field. A missing day is a gap in
the trend, not a zero point. Missing is never treated as zero, and no demo, mock or derived placeholder number is
ever shown.

### 6.5 Category attribution

- The category of a fact row is the value the source published for that business day.
- Repeated identical members inside one published value (after trimming) are deduplicated **before** the
  ambiguity test: a value that collapses to one distinct member is that category.
- A row whose distinct member count is greater than one cannot be assigned to one category without inventing an
  allocation, so it belongs to an explicit **ambiguous** bucket.
- A row with no published category, or a blank one, belongs to an explicit **unclassified** bucket.
- No row contributes to two buckets, so the buckets add back to the period total.
- A published label the dictionary does not know is still shown under its published label; it is not merged into
  unclassified.
- Bucket identity is the pair (bucket kind, bucket key). A real category whose label happens to read
  "unclassified" or "ambiguous" therefore never collides with the synthetic buckets.

### 6.6 Marketplace attribution

The marketplace of a contribution is the fact row's `market_id`, labelled per source account from `mart.shops`. A
fact row with no marketplace belongs to an explicit **unknown** bucket. Sales facts publish no store/storefront
grain, so the Overview presents marketplaces only; it never imitates a shop breakdown.

### 6.7 Inventory (two separate stock positions)

- **FBA stock** is the current published FBA snapshot (`mart.fba_inventory_current`, dataset `api_107`).
- **Domestic stock** is the current published domestic snapshot (`mart.domestic_inventory_current`).
- They are two separate stock positions and are shown as two separate content blocks. They are never added
  together, never compared as if they were one balance, and never presented as one "total stock" number.
- Balance fields keep their source meaning and are never added across: FBA `available`, `inbound`, `reserved`,
  `fc_transfer`, `erp_awaiting_out`, `erp_awaiting_shipment`, `on_hand`, `unsellable`; domestic
  `available_quantity`, `inventory_quantity`, `reserved_quantity`, `reserved_fc_transfer`,
  `erp_inbound_working`, `erp_inbound_wait_shipped`, `inbound_quantity`, `defective_quantity`.
- Each figure is the sum of that one balance over the **single current snapshot** in scope. Stock balances are
  never added across snapshots or days, and a missing balance is unknown, not zero.
- A quantity aggregate is only reported when the rows behind it carry comparable units. If the scope of an
  aggregate contains differing unit values, or a row with no unit value, the aggregate is **unknown** and the
  response states why. Units are never converted into each other and never silently qualified as "mixed".
- The date range and the marketplace filter do **not** apply to stock: neither snapshot carries a marketplace or
  a sales-period dimension, and FBA warehouse regions (EU/UK) are warehouse regions, not marketplace countries.
  Both blocks state this in their own scope statement rather than silently ignoring the filters.

### 6.8 Advertising

- Advertising content reuses the existing campaign-performance facts (`report_kind='campaign'`) through the
  existing advertising overview endpoint, so the SP/SB/SD split and the campaign grain stay the ones the business
  already reports.
- Campaign, keyword, target and placement reports are never summed together; only campaign-grain facts feed the
  block.
- Ad spend and ad sales stay advertising-source figures. Business profit and margin come only from the sales
  facts; the screen must not recompute profit from ad spend, and must not present ad sales as GMV.
- Attribution and window differences between the advertising source and the sales source stay as they are. The two
  blocks are labelled with their own source and their figures are not added to each other.
- The advertising response states its **own** applied currency. When rates are unavailable, or for a source whose
  months cannot be converted, it can differ from the sales block's applied currency. Each block displays the
  conversion it actually received; nothing promises one shared applied currency.

### 6.9 Period defaults

The default period follows the existing last-30-days behaviour, excluding today. A user-chosen range and an
explicitly included provisional today are echoed back by the server, so an unconfirmed "today" is never implied.

## 7. Constraints

- Read-only. One new backend endpoint registered with one line in `Program.cs`; no change to existing modules,
  queries or marts.
- No new dependency, no database migration, no collector or projection change, no new mart object.
- Aggregation happens in the request from existing published mart data. No fan-out loop over dates or pages, and
  no client-side sum of paginated rows.
- Existing frontend helpers (HTTP and parse helpers, response envelope, metric value objects, date presets,
  coverage handling, the existing advertising overview call) are available as optional references; which ones are
  used, and which components render the blocks, is Claude's decision.
- Inventory is read from the two current snapshots; no historical stock series is invented.
- English-only content in code and data; user-facing strings go through the typed i18n catalogue. New English keys
  are added to `en.parity.ts` at implementation time and the new Simplified Chinese values are supplied only as
  `translations.json` with escaped Unicode.

## 8. Acceptance criteria

1. An Overview section is reachable inside the existing shell through a discoverable route.
2. All eight content blocks are present, and each required subject (units, GMV, profit, margin, advertising,
   categories, marketplaces, inventory) is represented visually, with no data table used as the presentation.
3. Period figures are full-scope aggregates of the filtered set, identical to the totals the Sales page reports
   for the same scope, and never a sum of visible rows.
4. GMV is the published order product sales amount, profit is the published net profit, and margin equals the
   period profit divided by the period GMV, computed on the aggregate and never as an average of row margins.
5. The applied currency is stated; converted and original figures are never mixed in one line; unconvertible
   amounts read as unknown with a stated reason; the advertising block's own applied currency may differ and is
   shown from its own response.
6. Category buckets add back to the period total, with explicit unclassified and ambiguous buckets; repeated
   identical members are deduplicated before the ambiguity decision; no row is counted twice; a real category can
   never collide with a synthetic bucket.
7. Marketplace buckets add back to the period total, with an explicit unknown bucket.
8. FBA and domestic stock are two distinct blocks with distinct figures; no combined stock number exists; no
   balance is added to another balance; missing balances read as unknown; a quantity aggregate whose rows carry
   differing or missing units reads as unknown with a stated reason.
9. Every block states its own state (available / empty / partial / unavailable), its data timestamp where the
   source has one, and - for stock - that the period and marketplace filters do not apply.
10. Coverage reflects the selected marketplaces as well as the selected days: a day that lacks one selected
    marketplace is a gap and makes the period partial, a partially covered period with no facts is never reported
    as a complete empty period, and a missing period is a gap rather than zero.
11. No mock numbers, no collection trigger, no change to existing features, and one frontend build plus one
    backend build still succeed with the single registered endpoint.

## 9. Open design questions for Claude

These are explicitly **not** decided here:

- open design question for Claude: which chart family renders each block (C1-C8), and whether KPI figures are
  tiles, inline values or part of a chart.
- open design question for Claude: how many views or panels the section has, block grouping, ordering, hierarchy,
  density, page composition, and the route's place in the navigation rail with its title and section label.
- open design question for Claude: which existing components and helpers are reused at all.
- open design question for Claude: how the two stock positions are visually kept apart so they can never be read
  as one number, and how a mixed-unit (unknown) aggregate is shown.
- open design question for Claude: how category "unclassified"/"ambiguous" and marketplace "unknown" buckets are
  rendered without implying a real category or market.
- open design question for Claude: responsive behaviour, chart height, legend/tooltip conventions,
  multi-currency switching, and empty/partial/unavailable/loading/stale presentations in this section.
- open design question for Claude: whether the advertising block links to the existing advertising page and how
  that affordance is presented.

## 10. Documented source map (for the architecture and module maps)

| Subject | Source interface | Current mart object | Grain |
|---|---|---|---|
| Sales units, GMV, profit, margin, category, marketplace | 072 (`salesAnalysis`, `dimension='asin'`) | `mart.reporting_sales_daily` + `mart.reporting_coverage` + `mart.shops` + `mart.product_categories` | business date x marketplace x ASIN/SKU |
| Advertising | 035/038/040 campaign reports (`report_kind='campaign'`) | `mart.reporting_ad_daily` via the existing advertising overview endpoint | business date x marketplace x campaign x ad type |
| FBA stock | `api_107` | `mart.fba_inventory_current`, `mart.fba_publications` | one current snapshot row per source account x warehouse x SKU |
| Domestic stock | `api_107` | `mart.domestic_inventory_current`, `mart.domestic_inventory_publications` | one current snapshot row per source account x warehouse x SKU |
