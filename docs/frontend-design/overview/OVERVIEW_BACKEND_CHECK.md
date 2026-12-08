# Overview backend - offline check status and expectations

Status: this document records the expected behaviour of the nontrivial parts of
`backend/Modules/OverviewQueries.cs` and the one part that is executable offline. Only the coverage classification
is executed by a check; every other case below is a hand-traced expectation, not a test result.

- Executed offline check: `tmp/overview-coverage-check.cs` (runs the pure helpers of the compiled API assembly).
- Not executed here: no SQL statement was run, no endpoint was called, no database or service was contacted, and no
  frontend parsing or rendering was exercised. The backend and frontend builds are the parent's responsibility.

## 0. How to run the one executable check

```
dotnet run tmp/overview-coverage-check.cs -- <path to Yfn.Workbench.Api.dll>
```

It needs the .NET 10 SDK (the API project already targets `net10.0`) and the built API assembly supplied by the
caller; nothing is compiled by this repository change. It loads the assembly by reflection and calls
`Yfn.Workbench.Api.Modules.OverviewCoverage.Classify` / `.SalesState`, so the assertions compare against the shipped
implementation, not a copy of the algorithm.

Cases it covers:

| case | assertion |
|---|---|
| partial coverage, no fully covered day (US projected every day, DE never) | `Classify(true, 0, 3, false)` = `partial` |
| fully covered period | `Classify(true, 3, 3, false)` = `complete` |
| no scoped publication | `Classify(false, 0, 3, false)` = `unavailable` |
| known marketplace absent for the whole range (all-market request) | `Classify(true, 2, 3, false)` = `partial` |
| marketplace identity not published | `Classify(true, 3, 3, true)` = `partial` |
| published facts under a coverage gap | `SalesState("partial", 5)` = `partial`, `SalesState("unavailable", 5)` = `partial` |
| no facts | `SalesState("complete", 0)` = `empty`, `SalesState("unavailable", 0)` = `unavailable` |
| facts, fully covered | `SalesState("complete", 7)` = `available` |

Exit code 0 means every case matched; 1 means a mismatch (printed); 2 means the check could not run (missing
assembly, missing helper, or a host runtime that cannot load the assembly's target framework).

## 1. Aggregate and null behaviour (sales block) - expectation, not executed

Facts of one scope, one currency, one month (columns as in `mart.reporting_sales_daily`; "null" means the source row
published no value):

| case | facts | expected `units` / `sales` / `netProfit` / `netMargin` |
|---|---|---|
| A1 | (10 units, 100.00, 20.00), (5 units, 50.00, 10.00) | 15 / 150.00 / 30.00 / 0.2 |
| A2 | (90 units, 90.00, 10.00), (10 units, 10.00, 10.00) | 100 / 100.00 / 20.00 / 0.2 |
| B | (10 units, 100.00, 20.00), (null units, 50.00, 10.00) | null / 150.00 / 30.00 / 0.2 |
| C | (10 units, 100.00, null), (5 units, 50.00, 10.00) | 15 / 150.00 / null / null |
| D | (0 units, 0.00, 0.00) | 0 (state `zero`) / 0.00 (`zero`) / 0.00 (`zero`) / null |
| E | no facts, coverage complete | `totals: []`, `trend: []`, `sales.state: "empty"` |

Why: `KnownSum` puts the `count(col)=count(*)` gate on every monthly partial sum, `SumOf` poisons the period value
when any month partial is null, and `Ratio` returns null for a null or zero denominator, which `Metric` turns into
`{ value: null, state: "missing" }`. Case A2 is the margin check: the aggregate is 20.00 / 100.00 = 0.2, while the
average of the two row margins would be (0.1111 + 1.0) / 2 = 0.5556.

## 2. Daily trend and gaps - expectation, not executed

Range 2026-09-30..2026-10-02, facts on 09-30 and 10-02 only: `trend[0].points` has three entries; the 10-01 point
carries all six metrics as `{ value: null, state: "missing" }`. A day with a published zero keeps `state: "zero"`.

## 3. Monthly conversion before aggregation - expectation, not executed

Two facts of one currency: 2026-09-30 with 100.00 sales, 2026-10-31 with 100.00 sales; rate(Sep) = 0.1, rate(Oct) =
0.2. Expected converted `sales` = 30.00. Converting the period aggregate first (200 * one rate) would give 20 or 40
and cannot happen: all four sales queries return `rate_month`, `Currency.Factor` scales each monthly partial sum, and
only then are the partials summed. The rate snapshot is loaded inside the same `RepeatableRead` transaction as the
facts, so facts and rates come from one read scope.

A missing month rate makes that month's amount null, so the period value is null (`missing`) and the month is listed
in `warnings`. A rate conflict for the same account/currency/month marks the month unknown instead of picking one
value, also with a warning.

## 4. Category bucket assignment - expectation, not executed

Published `category` values of four fact rows: `"Home"`, `"Home, Home"`, `"Home，Kitchen"`, `null`.

| row | distinct members after trim/dedupe | bucket |
|---|---|---|
| `"Home"` | 1 | `kind: "category"`, `key: "Home"` |
| `"Home, Home"` | 1 (duplicate collapses) | `kind: "category"`, `key: "Home"` |
| `"Home，Kitchen"` | 2 | `kind: "ambiguous"`, `key: "ambiguous"` |
| `null` | 0 | `kind: "unclassified"`, `key: "unclassified"` |

The buckets' `sales` sum to the period `sales` total and no row appears in two buckets, because the `categorized` CTE
counts `DISTINCT btrim(m)` per fact row over the comma / full-width comma split.

## 5. Coverage classification - executed by the offline check above

Rule as implemented (`OverviewCoverage.Classify`):

1. Nothing projected in the requested scope -> `unavailable`.
2. Otherwise, not every expected day of every expected marketplace projected -> `partial`.
3. Otherwise -> `complete`.

Consequences:

| situation | completeness | sales block |
|---|---|---|
| requested US+DE, US projected every day, DE never | `partial` (not `unavailable`: data is published) | `partial`, facts shown |
| every expected marketplace projected every day, no facts | `complete` | `empty` (never zero) |
| every expected marketplace projected every day, facts exist | `complete` | `available` |
| nothing projected in the requested scope | `unavailable` | `unavailable` with `unavailableReason` |
| coverage rows carry no marketplace identity | `partial`, with a warning that marketplace completeness is unverified | `partial` |
| all-market request and a `mart.shops` marketplace has no coverage for the whole range | `partial` | `partial`, facts shown |

For an all-market request (empty `siteIds`) the expected marketplace set is the union of the markets of the published
coverage, the markets of the facts and the markets `mart.shops` publishes, so a market that is missing for the whole
period cannot disappear from the expected set. For a selected request the expected set is exactly the selected ids.

Facts are never hidden: `SalesState` returns `available` only when coverage is complete and facts exist, `empty` only
when coverage is complete and no fact exists, and `partial` for every other combination that has facts.

## 6. Inventory: two positions, no composition, unknown units - expectation, not executed

| case | expected |
|---|---|
| snapshot rows all `unit = 'pc'`, `available` all set | `state: "available"`, `unitState: "single"`, `available` = sum, other balances reported independently |
| two distinct `unit` values | `unitState: "mixed"`, `unitReasonCode: "differingUnits"`, every balance `{ value: null, state: "missing" }` |
| one row with `unit` null | `unitState: "missing"`, `unitReasonCode: "missingUnitValues"`, every balance unknown |
| one row with `available` null | `available` unknown, other balances still reported |
| published snapshot with zero rows | `state: "empty"`, `rows: 0`, `unitVariants: 0`, `totals: null`, `byCategory: []` |
| no published snapshot | `state: "unavailable"`, `rows: null`, `totals: null`, `byCategory: []` |

FBA and domestic are always separate objects; there is no combined figure and no balance is composed with another.

## 7. Cross-check the parent can run after the integrated build

With the same dates, the same `siteIds` and the same display currency, the Overview totals for `units`, `sales`,
`netProfit` and `netMargin` must equal the totals the Sales page reports for source `salesAnalysis` (per currency
line). The source rows are the same facts, so equality is the expected result; a difference means the scope or the
conversion pipeline diverged.

## 8. Actual limitations

- Only the coverage classification is executed, and only through reflection on the compiled assembly. No other
  behaviour in this document has been run.
- No SQL statement was executed and no endpoint was called, so the queries themselves (grouping sets, lateral split,
  `DISTINCT ON` label lookups, `FILTER` gates) are unverified against a real PostgreSQL instance.
- Mart column names are taken from the existing modules, not from a live schema: `dimension` and `market_id` on
  `mart.reporting_coverage`; `category_name`, `category_code` and `unit` on both inventory views; `dataset` on
  `mart.fba_publications`; `source_account`, `market_id`, `market_name`, `store_name` on `mart.shops`.
- Coverage is only as good as the published coverage rows. If those rows carry no marketplace id, marketplace
  completeness cannot be proven and the period is reported as partial with a warning.
- The all-market expected set includes every `mart.shops` market; if that table lists a marketplace the sales source
  never serves, an all-market period will report `partial` (honestly) rather than silently ignoring it.
- Inventory unit comparability can make a whole position's balances unknown on real data (mixed or empty `unit`).
- The frontend was not exercised: response parsing and rendering are validated only by the parent's build.
