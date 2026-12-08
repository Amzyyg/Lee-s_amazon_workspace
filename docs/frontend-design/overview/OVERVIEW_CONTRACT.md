# Overview — API and content contract (non-design)

Status: proposal, corrected per review and awaiting final sign-off. This document fixes the request, response,
aggregation and state semantics of the Overview section. It contains no layout, chart-type, ordering, responsive
or copy decision, and no mandatory component choice.

Companion document: `docs/OVERVIEW_PRD.md`.

All amounts and ratios travel as decimal strings or `null`, never as JavaScript numbers. Every metric carries a
state so a zero is distinguishable from an unknown. No field is invented at request time.

## 1. Endpoint

| Item | Value |
|---|---|
| Method and path | `POST /api/overview/query` |
| Read-only | Yes. No write, no trigger, no projection, no migration. |
| Backend | New file `backend/Modules/OverviewQueries.cs` plus exactly one registration line in `Program.cs` (`app.MapOverviewQueries();`). No existing module is modified. |
| Isolation | One `RepeatableRead` transaction, like the existing reporting queries. |
| Aggregation | Full-scope aggregate computed in the request from existing published mart views. No fan-out loop over dates or pages. |
| Subjects | Sales period figures, daily development, category contribution, marketplace contribution and the two current stock snapshots. Advertising is **not** duplicated here; it reuses `POST /api/ads/overview/query` (section 9). |

## 2. Request

```json
POST /api/overview/query
{
  "preset": "last30",
  "startDate": "2026-09-30",
  "endDate": "2026-10-29",
  "includeToday": false,
  "displayCurrency": "CNY",
  "siteIds": []
}
```

| Field | Type | Default | Meaning |
|---|---|---|---|
| `preset` | string, <= 64 chars | `"custom"` | Presentation preset name, echoed only. The server never derives dates from it. |
| `startDate` | string `yyyy-MM-dd` | required | First business date, inclusive. |
| `endDate` | string `yyyy-MM-dd` | required | Last business date, inclusive. |
| `includeToday` | bool | `false` | Explicit opt-in to a provisional business today (Asia/Shanghai). |
| `displayCurrency` | `original` \| `CNY` \| `EUR` \| `GBP` \| `USD` | `"CNY"` | Requested presentation currency for sales money. The response states what was applied. |
| `siteIds` | string[] | `[]` | Marketplace ids (`market_id`). Empty means every marketplace. Applies to sales subjects and to the coverage expectation; it never applies to stock. |

Validation, mirroring the existing reporting contracts: both dates parse as ISO; `startDate <= endDate`; span at
most 366 days; `endDate` not after the business today; `endDate == today` requires `includeToday: true`;
`displayCurrency` in the supported list; at most 100 site ids (section 14), each at most 128 characters; `preset` at most 64
characters. A violation returns `400` with `{ "title": "<stable English reason>" }`. Absence of data is never an
error; it is a state (section 11).

Default scope is the existing last-30-days behaviour excluding today, resolved by the frontend preset helper and
echoed back by the server.

## 3. Response — top level

Reuses the existing response envelope (`Envelope(...)`) so the current parsers keep working.

```json
{
  "source": "overview",
  "grain": "period",
  "asOf": "2026-10-30T02:11:04+08:00",
  "lastPublishedAt": "2026-10-30T02:11:04+08:00",
  "currency": null,
  "completeness": "complete",
  "coverage": { "... Coverage ...": null },
  "warnings": [],
  "unavailableReason": null,
  "queryEcho": {
    "preset": "last30",
    "startDate": "2026-09-30",
    "endDate": "2026-10-29",
    "includeToday": false,
    "displayCurrency": "CNY",
    "siteIds": []
  },
  "rows": [],
  "count": 0,
  "total": 0,
  "page": 1,
  "pageSize": 1,
  "totals": null,
  "comparison": null,
  "conversion": { "... see section 10 ...": null },
  "item": {
    "sales": { "...": null },
    "categories": { "...": null },
    "marketplaces": { "...": null },
    "inventory": { "...": null }
  }
}
```

| Field | Meaning |
|---|---|
| `source` | Always `"overview"`. The concrete source of each block is inside the block. |
| `grain` | Always `"period"`: the envelope itself has no row grain. |
| `asOf` / `lastPublishedAt` | Latest `projected_at` of the sales source in the requested scope (`mart.reporting_coverage`, interface `072`, `dimension='asin'`, restricted to the requested marketplaces); `null` when nothing is projected. |
| `currency` | Always `null`: the response can carry more than one currency line. The applied currency is stated in `conversion` and in each line's `currency`. |
| `completeness` | Completeness of the **period sales data** for the requested days **and marketplaces**: `complete`, `partial` or `unavailable` (section 11). Stock blocks state their own state and are not folded into this field. |
| `coverage` | Sales coverage object, same shape as the existing coverage contract (`expected`, `coveredDays`, `expectedDays`, `missingDates`, `sources[]`), derived from the published 072 ASIN coverage (section 11). |
| `warnings` | Stable English diagnostics (unconvertible amounts, coverage gaps). Diagnostic text, not UI copy. |
| `unavailableReason` | Set when `completeness == "unavailable"`. |
| `queryEcho` | The applied request as the server understood it. A field the server did not apply must not be echoed. |
| `conversion` | Conversion statement for the sales money in this response (section 10). |
| `rows`, `count`, `total`, `page`, `pageSize`, `totals`, `comparison` | Envelope placeholders: empty/`1`/`null` as shown. This endpoint is not paged and carries no comparison (`comparison: null`). |

## 4. `item.sales` — period figures and daily development

```json
{
  "source": "salesAnalysis",
  "sourceId": "072",
  "dimension": "asin",
  "view": "mart.reporting_sales_daily",
  "state": "available",
  "asOf": "2026-10-30T02:11:04+08:00",
  "totals": [
    {
      "currency": "CNY",
      "metrics": {
        "units":      { "value": "1234", "state": "present" },
        "sales":      { "value": "45678.9000", "state": "present" },
        "actualSales":{ "value": "43120.1000", "state": "present" },
        "netProfit":  { "value": "7890.4000", "state": "present" },
        "netMargin":  { "value": "0.1727", "state": "present" },
        "orders":     { "value": "1100", "state": "present" }
      }
    }
  ],
  "trend": [
    {
      "currency": "CNY",
      "points": [
        { "date": "2026-09-30", "metrics": { "... same six keys ...": null } },
        { "date": "2026-10-01", "metrics": { "...": null } }
      ]
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `source` / `sourceId` / `dimension` / `view` | Fixed provenance: `salesAnalysis`, `072`, `asin`, `mart.reporting_sales_daily`. The block never mixes sources and offers no source switch. |
| `state` | `available` (facts found and coverage complete), `partial` (facts or coverage with gaps), `empty` (fully covered, no facts), `unavailable` (nothing projected for the scope). |
| `asOf` | Latest `projected_at` for this source in the requested scope. |
| `totals` | Full-scope totals, one line per currency. Empty array when nothing is available. Never derived from visible rows. |
| `trend` | One series per currency. Every date of the range appears as a point; a date without facts keeps all six metrics `missing` (a gap, never a zero). Empty series list when nothing is available. |


Metric keys and their source columns are fixed in section 8. Money ratios (`netMargin`) are recomputed from the
aggregated operands of the same line; they are never averaged and never converted on their own.

## 5. `item.categories` — category contribution

```json
{
  "basis": "factRowCategory",
  "state": "available",
  "unclassifiedReasonCode": "missingRowCategory",
  "ambiguousReasonCode": "multipleRowCategories",
  "lines": [
    {
      "currency": "CNY",
      "buckets": [
        { "key": "Home & Kitchen", "kind": "category",     "label": "Home & Kitchen", "factRows": 1280, "metrics": { "...": null } },
        { "key": "unclassified",   "kind": "unclassified", "label": null,             "factRows": 340,  "metrics": { "...": null } },
        { "key": "ambiguous",      "kind": "ambiguous",    "label": null,             "factRows": 12,   "metrics": { "...": null } }
      ],
      "totals": { "metrics": { "... six period keys ...": null } }
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `basis` | Always `"factRowCategory"`: the category is the value the business-day fact row published, not today's listing snapshot. |
| `lines` | One line per currency, the same currency lines as `item.sales.totals`. |
| `buckets[].key` | Category label as published, or the literal `unclassified` / `ambiguous`. |
| `buckets[].kind` | `category` \| `unclassified` \| `ambiguous`. **Bucket identity is the pair (`kind`, `key`)**, so a real category whose label reads `unclassified` or `ambiguous` never collides with a synthetic bucket. |
| `buckets[].label` | Published label for `kind: "category"`; `null` for the two synthetic buckets (the frontend supplies translated text from `kind`). |
| `buckets[].factRows` | How many fact rows fell into the bucket (context, not a metric). |
| `buckets[].metrics` | `units`, `sales`, `netProfit`, `netMargin` for the bucket. |
| `totals` | The same line total as `item.sales.totals`; the buckets add back to it exactly, because each fact row belongs to exactly one bucket. |
| `unclassifiedReasonCode` / `ambiguousReasonCode` | Stable codes (`missingRowCategory`, `multipleRowCategories`), not sentences: the frontend maps them to typed i18n keys. |

Bucket assignment, in this order:

1. Trim the published value; split on `,` or a full-width comma; trim each member; drop empty members; drop
   repeated identical members.
2. Zero distinct members (no value, blank value, or only separators) -> `kind: "unclassified"`.
3. Exactly one distinct member -> `kind: "category"`, `key` = that member, even if the label is not in the
   dictionary (a published label is never merged into unclassified).
4. More than one distinct member -> `kind: "ambiguous"`; the row is never split by an invented allocation.

No row contributes to two buckets.

## 6. `item.marketplaces` — marketplace contribution

```json
{
  "basis": "factMarketId",
  "state": "available",
  "unknownReasonCode": "missingMarketId",
  "lines": [
    {
      "currency": "CNY",
      "buckets": [
        { "key": "US", "kind": "market",  "label": "Amazon.com", "factRows": 920, "metrics": { "...": null } },
        { "key": "unknown", "kind": "unknown", "label": null, "factRows": 4, "metrics": { "...": null } }
      ],
      "totals": { "metrics": { "...": null } }
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `basis` | Always `"factMarketId"`. |
| `buckets[].key` | `market_id`, or the literal `unknown`. Identity is the pair (`kind`, `key`). |
| `buckets[].kind` | `market` \| `unknown`. |
| `buckets[].label` | `market_name` from `mart.shops` for the same source account, falling back to `store_name` and then the id; `null` for `unknown`. |
| `buckets[].metrics` | `units`, `sales`, `netProfit`, `netMargin`. |
| `totals` | The same line total as `item.sales.totals`; buckets add back to it exactly. |

Sales facts publish no store/storefront grain, so this block is marketplace grain only and never imitates a shop
breakdown. The label lookup is deduplicated per (`source_account`, `market_id`) with a single row (LATERAL
`LIMIT 1`), or applied after the facts are aggregated, so it can never multiply fact rows or metrics.

## 7. `item.inventory` — two separate current stock positions

```json
{
  "dateScopeApplied": false,
  "marketplaceScopeApplied": false,
  "scopeReasonCode": "noPeriodOrMarketplaceMapping",
  "fba": {
    "source": "mart.fba_inventory_current",
    "dataset": "api_107",
    "snapshot": "current",
    "state": "available",
    "asOf": "2026-10-30T01:40:12+08:00",
    "rows": 4120,
    "unitState": "single",
    "unitReasonCode": null,
    "unitVariants": 1,
    "totals": {
      "available":           { "value": "9120", "state": "present" },
      "inbound":             { "value": "1480", "state": "present" },
      "reserved":            { "value": "620",  "state": "present" },
      "fcTransfer":          { "value": "85",   "state": "present" },
      "erpAwaitingOut":      { "value": null,   "state": "missing" },
      "erpAwaitingShipment": { "value": null,   "state": "missing" },
      "onHand":              { "value": "10420","state": "present" },
      "unsellable":          { "value": "37",   "state": "present" }
    },
    "byCategory": [
      { "key": "C_HOME", "kind": "category", "label": "C_HOME-Home", "rows": 210,
        "unitState": "single", "unitReasonCode": null, "unitVariants": 1, "metrics": { "... same eight keys ...": null } },
      { "key": "unclassified", "kind": "unclassified", "label": null, "rows": 12,
        "unitState": "missing", "unitReasonCode": "missingUnitValues", "unitVariants": 0, "metrics": { "...": null } }
    ]
  },
  "domestic": {
    "source": "mart.domestic_inventory_current",
    "dataset": "api_107",
    "snapshot": "current",
    "state": "available",
    "asOf": "2026-10-30T01:12:58+08:00",
    "rows": 980,
    "unitState": "mixed",
    "unitReasonCode": "differingUnits",
    "unitVariants": 2,
    "totals": {
      "availableQuantity":    { "value": null, "state": "missing" },
      "inventoryQuantity":    { "value": null, "state": "missing" },
      "reservedQuantity":     { "value": null, "state": "missing" },
      "reservedFCTransfer":   { "value": null, "state": "missing" },
      "erpInboundWorking":    { "value": null, "state": "missing" },
      "erpInboundWaitShipped":{ "value": null, "state": "missing" },
      "inboundQuantity":      { "value": null, "state": "missing" },
      "defectiveQuantity":    { "value": null, "state": "missing" }
    },
    "byCategory": [
      { "key": "C_HOME", "kind": "category", "label": "C_HOME-Home", "rows": 90,
        "unitState": "single", "unitReasonCode": null, "unitVariants": 1, "metrics": { "...": null } },
      { "key": "unclassified", "kind": "unclassified", "label": null, "rows": 4,
        "unitState": "missing", "unitReasonCode": "missingUnitValues", "unitVariants": 0, "metrics": { "...": null } }
    ]
  }
}
```

| Field | Meaning |
|---|---|
| `dateScopeApplied` / `marketplaceScopeApplied` | Always `false`: neither snapshot carries a sales period or a marketplace dimension, so the period scope and `siteIds` are not applied and the response says so instead of pretending. |
| `scopeReasonCode` | Always `noPeriodOrMarketplaceMapping`. |
| `fba` / `domestic` | Two independent stock positions, always separate objects. There is **no** combined stock figure anywhere in the response. |
| `source` / `dataset` / `snapshot` | Provenance: the current published snapshot of dataset `api_107` in each of the two stock views. |
| `state` | `available` (rows found), `empty` (published snapshot with zero rows), `unavailable` (no published snapshot). |
| `asOf` | `published_at` of the current snapshot (`mart.fba_publications` / `mart.domestic_inventory_publications`), not a query time. |
| `rows` | Number of snapshot rows in scope. A row count, never a quantity. |
| `unitState` / `unitReasonCode` / `unitVariants` | Unit comparability of the rows behind an aggregate: `single` (all rows carry the same non-null unit), `mixed` (`differingUnits`: more than one distinct unit), `missing` (`missingUnitValues`: at least one row carries no unit). `unitVariants` is the number of distinct non-null units. |
| `totals` | One metric per **source balance field**, never composed: FBA `available`, `inbound`, `reserved`, `fcTransfer`, `erpAwaitingOut`, `erpAwaitingShipment`, `onHand`, `unsellable`; domestic `availableQuantity`, `inventoryQuantity`, `reservedQuantity`, `reservedFCTransfer`, `erpInboundWorking`, `erpInboundWaitShipped`, `inboundQuantity`, `defectiveQuantity`. |
| `byCategory` | The same balance metrics per category bucket of the **current snapshot**. `kind: "unclassified"` for rows with no matched category code; identity is (`kind`, `key`). The category label is joined per (`source_account`, category code) through a single de-duplicated dictionary row, or after aggregation, so it can never multiply rows. |

Inventory rules enforced by the contract:

1. Each figure is the sum of that one balance over the single current snapshot in scope. Balances are never added
   to each other, and no snapshot or day is ever added to another.
2. A balance is unknown (`state: "missing"`) when any row in scope has no value for it (the same count-gate the
   existing reporting sums use). Missing is never treated as zero.
3. A quantity aggregate whose rows do not provably share one unit is unknown: `unitState` `mixed` or `missing`
   makes **every** balance metric of that aggregate `{ "value": null, "state": "missing" }`, with
   `unitReasonCode` stating why. No per-unit conversion is invented and no mixed figure is labelled with one
   unit. Comparability is evaluated per returned aggregate, so a single-unit category bucket can still report a
   figure while a mixed block total does not.
4. FBA warehouse region is not a marketplace: the response exposes no marketplace or country grouping for stock.
5. No cost field is returned. The source publishes purchase and arrived cost without a currency and no landed cost
   is verified.

## 8. Metric semantics and value states

| Metric key | Source column (mart) | Meaning |
|---|---|---|
| `units` | `units` | Ordered units. |
| `sales` | `sales` (projected from `orderProductSales`) | GMV: the published order product sales amount. |
| `actualSales` | `actual_sales` (from `discountCostSales`) | Discounted sales amount, context only. |
| `netProfit` | `net_profit` (from `salesNetProfit`) | Published net profit amount. |
| `netMargin` | derived | Period `netProfit` / period `sales`, computed once per line after conversion. `null` when the denominator is `null` or `0`. Never the average of row margins. |
| `orders` | `orders` | Order count, context only. |

Advertising numbers are deliberately absent from this endpoint; ad spend, ad sales, ACOS and ad orders come from
the advertising endpoint (section 9) and are not inputs to profit or margin here.

Value object: `{ "value": "<decimal string>" | null, "state": "present" | "zero" | "missing" }`, exactly the
existing metric object. `missing` means unknown, `zero` means a known zero. There is no derived placeholder.

Aggregation gate for every sum: a group's field is only summed when every contributing row of that group has a
value for it (`count(col) = count(*)`); otherwise the group's value is `null` with state `missing`.

## 9. Advertising subject — reuse, not duplication

The Overview does not re-project or re-aggregate advertising data. It calls the existing
`POST /api/ads/overview/query` with the existing `AdsQuery` shape and its full defaults derived from the Overview
scope:

| `AdsQuery` field (actual type) | Value |
|---|---|
| `adType` | `all` (the endpoint also accepts `SP`, `SB`, `SD` if Claude offers that narrowing) |
| `campaignState` | `all` |
| `targetingMode` | `all` |
| `preset` | Echoed preset |
| `startDate` / `endDate` | Same period as the Overview request |
| `shopIds` / `siteIds` | Same `siteIds` / `[]` |
| `campaignText` | `""` |
| `campaignIds`, `portfolioIds`, `ownerIds` | `[]` |
| `asinText`, `skuText` | `""` |
| `displayCurrency` | Same requested currency |
| `comparisonEnabled` | `false` |
| `sort` | `null` |
| `page`, `pageSize` | not sent; the `AdsQuery` defaults apply and paging is ignored (section 14) |

Consequences preserved by the contract:

- Only `report_kind='campaign'` facts feed the block. Campaign, keyword, target and placement reports are never
  summed together.
- Ad sales are never labelled GMV, and business profit is never recomputed from ad spend.
- The advertising response carries its **own** `totals`, `trend`, `coverage` and `conversion`. Its `conversion.applied`
  is independent of the sales block's applied currency and may differ (for example when no rates exist for the
  requested currency, or for the months of one source only). Each block must display the conversion it actually
  received; nothing promises one shared applied currency.
- Advertising figures are never added to the sales block's figures.

## 10. Aggregation and currency pipeline (mandatory)

1. Read the sales scope with the same filter set as the existing sales query for source `salesAnalysis`
   (`source_key = 'salesAnalysis' AND dimension = 'asin' AND business_date BETWEEN start AND end` plus the optional
   `market_id = ANY(siteIds)`), grouped per `(source_account, group key, currency, rate_month)` where `rate_month`
   is `date_trunc('month', business_date)`. Source account is part of every aggregation and rate identity, because
   rates are account-scoped. The overview reuses the monthly-aggregation-then-assemble pattern; it must not
   introduce a variant that aggregates first and converts later.
2. When `displayCurrency` is not `original`, load the monthly rates for the accounts and months present and scale
   each per-month money partial sum with its own month **and account** rate, then sum. Ratios are recomputed
   afterwards from the converted operands.
3. The identity used when merging month partial sums keeps the source account and drops the currency once a
   conversion is applied (all rows then carry the applied currency), so a currency switch mid-range cannot split
   one identity into two lines.
4. Money fields only (`sales`, `actual_sales`, `net_profit`) are scaled. `units`, `orders` and `factRows` are
   currency-free and stay untouched. `netMargin` is never scaled.
5. Label joins (`mart.shops` for marketplaces, `mart.product_categories` for stock category labels) are
   deduplicated per (`source_account`, key) or applied after aggregation, so an extra dictionary or shop row can
   never multiply a fact row, a `factRows` count or a metric.
6. `conversion` is the existing conversion statement:
   `{ requested, applied, rateAsOf (yyyy-MM | null), rateSource, unavailableReason, rates[] }`. `applied` is what
   really happened, not what was requested; an unknown currency or a missing month makes the affected amount
   unknown and is listed in `warnings`.

## 11. Coverage, state and truthfulness rules

Coverage is computed from the published 072 ASIN coverage (`mart.reporting_coverage`, `interface_code = '072'`,
`dimension = 'asin'`, one row per business date and marketplace) for the requested days **and** the requested
marketplaces:

- Expected marketplaces are the requested `siteIds` when supplied; otherwise every marketplace the source has
  published ASIN coverage for.
- A day is covered only when **every** expected marketplace has a projected coverage row for that day. A day that
  covers only some of them is a gap, listed in `missingDates` and reported as a warning; it is never reported as a
  complete day because one marketplace was projected.
- A covered day with no facts is `empty`, not missing. A period that is partially covered **and** has no facts stays
  `partial`, never "complete empty" and never zero.
- A period with nothing projected is `unavailable` with `unavailableReason` set.
- `completeness` is `complete` (all expected days and marketplaces covered), `partial` (at least one covered, at
  least one gap) or `unavailable` (nothing covered). A missing period is a gap and never a zero figure.

Other rules:

- `400` only for a malformed or out-of-scope request (section 2). Never for "no data".
- Per-block `state`: `available` | `partial` | `empty` | `unavailable`; a block with nothing published carries no
  figures (`totals: []`, `trend: []`, `buckets: []`, stock `state: "unavailable"` with `asOf: null`).
- Stock `asOf` is the snapshot publication time; the sales `asOf` is the projection time. Both are returned, and the
  stock snapshot is never presented as period data.
- Echo only what was applied. No hidden default that changes the result.

## 12. Non-binding implementation references

Binding: the response envelope, the metric value object, the decimal-string encoding and the option-set shape are
the existing contracts, so current parsers and value components can consume them. The server must not require a
new dependency or a new frontend package.

Optional references only (Claude decides what is used, and no component is mandated): the existing HTTP and parse
helpers, `DateRangeField`-style period control, the existing ECharts host and trend axis helpers, the existing
state/notice components, the existing advertising overview call, and the existing `GET /api/sales/options` for
marketplace options and conversion capability (so no new options endpoint is needed). A new endpoint constant and a
small overview API module are the natural wiring, but their shape is an implementation choice.

New typed i18n keys are added at implementation time for block titles, the stock balance labels, the bucket kinds
(`category`/`unclassified`/`ambiguous`/`unknown`), the three reason codes and the stock scope statement; English
values go in `en.parity.ts` and the new Simplified Chinese values are supplied only as `translations.json` with
escaped Unicode. Existing metric label keys are reused for the six sales metrics.

## 13. Explicitly out of scope of this contract

- No source switch (`productAnalyzeMultiIndex` is never read by the Overview).
- No ASIN/SKU/owner/term filter, no paging, no sort, no prior-period comparison.
- No shop/storefront breakdown, no warehouse-region or country breakdown for stock.
- No refund/return, review, transit, budget or simulation subject.
- No stock history and no stock movement series.
- No change to `SalesQueries.cs`, `AdvertisingQueries.cs`, `FbaInventoryQueries.cs`,
  `DomesticInventoryQueries.cs`, the marts, the projections or the collectors.
- No new dependency, package, database migration or configuration key.

## 14. Clarifications recorded after the frontend design review (supervisor-approved, binding)

These narrow clarifications change no field name and no semantics above; they fix details the sections above left open.

1. **Marketplace options.** The `sites` option ids of `GET /api/sales/options` are exactly `mart.shops.market_id`, i.e. the same value as the fact
   `market_id` and as `siteIds`. The Overview reuses that option set; no new options endpoint exists.
2. **`siteIds` maximum is 100** (not 200). The Overview sends the same `siteIds` to the advertising query, whose existing validation
   (`ReportingContracts.Valid`) limits each id array to 100, so the same accepted filter can never fail only in the advertising call. Each id is still at
   most 128 characters. A violation returns `400` as in section 2.
3. **Stock objects, all states.** `source`, `dataset`, `snapshot` and `state` are present in every state. The other fields are exactly:

   | Field | `available` | `empty` | `unavailable` |
   |---|---|---|---|
   | `asOf` | publication time of the current snapshot | actual publication time of the (empty) snapshot | `null` |
   | `rows` | row count | `0` | `null` |
   | `unitState` | `single` / `mixed` / `missing` | `null` | `null` |
   | `unitReasonCode` | per section 7 | `null` | `null` |
   | `unitVariants` | per section 7 | `0` | `null` |
   | `totals` | per section 7 | `null` | `null` |
   | `byCategory` | per section 7 | `[]` | `[]` |

   No quantity zero is ever invented for an empty or unavailable snapshot. The `available` shape is unchanged.
4. **Advertising request.** The frontend sends the existing `AdsScope` shape only (no `sort`, `page`, `pageSize`). The existing `AdsQuery` defaults
   (`Page = 1`, `PageSize = 50`) apply and the Overview ignores pagination. The `page`/`pageSize` row of the table in section 9 is superseded by this
   item. The existing advertising backend is not modified.