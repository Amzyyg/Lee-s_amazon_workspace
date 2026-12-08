# Amazon-reference migration API contract

## Ownership and implementation status

Latest human instruction (2026-12-03 21:58): **parent Astra directly owns backend implementation; all frontend implementation remains agy**. This supersedes the earlier independent-backend conversation plan. Do not start a second backend writer.

Current local source:
- Implemented: four `/api/products/*` reads, `GET /api/operations/overview` and `GET /api/operations/overview/monthly`.
- Monthly read reuses the current goal store and historical identity rules. Its documented nullable actual range, actual-state fields and target-scope safeguards are intentional adaptations from the reference, not missing implementation.
- Registered in current `backend/Program.cs`, behind the existing transport/session guards. Old `/api/listings*`, `/api/overview/query`, `/api/performance-goals/*` remain unchanged.
- Frontend source consumers are now wired: `api/products.ts` + `/overview/products/:tab?`, and `api/operationsOverview.ts` + default `/overview` period/monthly workspace. Old ads/stock remain separate lazy workspaces and goals writes still use the existing API. This is NOT a runtime-activation claim.
- No database migrations, dependencies, application startup, real database reads/writes or deployment performed. Source implementation does not prove SQL execution or runtime availability.
- Final current backend build: 0 warnings / 0 errors. Product/period `--only reference-migration`: 23 offline checks previously passed; final monthly `--only operations-monthly`: 18 offline checks passed, databaseConnections=0. The untouched product/period checks were not repeated. These verify pure parser/parameter/mapping and goal identity/coverage/comparison behavior, NOT live PostgreSQL execution.
- Build output is isolated at `tmp/amazon-redesign-20261203/backend-checks`; no running API DLL was overwritten. Overall frontend progress remains [PROGRESS.md](./PROGRESS.md).

## Transport and errors

Use existing `frontend/src/api/http.ts` transport (it already adds `/api`, sends the shared session and preserves cancellation/401 behavior). No frontend database access or new proxy is needed.

All endpoints below are GET and pure reads. Request values are parameters, not SQL fragments. For new business errors:

```ts
{ title: code, message: string, detail: string, error: { code, message: string } }
```

`title/message/detail` preserve the current HTTP adapter's error extraction; nested `error` preserves the reference shape. Status 400 = `INVALID_REQUEST`; product detail 404 = `LISTING_NOT_FOUND`; failed read/timeout = 503 `DATA_UNAVAILABLE`. Infrastructure authentication may still return the existing 401 body. Do not turn unavailable/error into an empty successful list.

## Products — implemented local source

Success JSON field names match the read-only reference `D:/Amazon工作台/shared/contracts/src/products/catalog.ts`. Copy/adapt the types into the current frontend, never import runtime modules from the reference project.

### Common metadata

```ts
type ProductDataMeta = {
  status: 'ready' | 'partial' | 'empty'
  publishedAt: string | null
  warnings: string[]
  statusMappingAvailable: boolean
}
```

Counts/amounts/ratios are decimal STRINGS or explicit null; pagination numbers are JSON numbers. Null is not zero. Unknown raw status does not become off-sale.

### GET /api/products/overview

No filters. Returns metadata plus:

```ts
{
  asinTotal: string; listingTotal: string
  onSaleListingTotal: string | null; offSaleListingTotal: string | null
  fbaSellableTotal: string | null; fbaPublishedAt: string | null
  fbaSource: 'mart.fba_inventory_current.available'
  sales30dTotal: string | null
  salesRange: { startDate: string; endDate: string; missingDates: string[] }
  totalSkuCount: string
  categoriesBySku: { key: string; label: string; skuCount: string; shareRatio: string | null }[]
  operatorsOnSale: { key: string; operatorName: string; onSaleCount: string | null }[]
  sitesOnSale: { key: string; siteLabel: string; onSaleCount: string | null }[]
}
```

`sales30dTotal` is actual sold UNITS over the last 30 complete Shanghai dates, NOT money or daily-average multiplication. Missing per-account report coverage/units yields null. FBA stock is independently aggregated at warehouse grain, never summed across Listing marketplaces. SKU categories deduplicate account+SKU and retain unclassified/conflict buckets. Operator counts preserve account+operator identity and may overlap when a Listing has multiple operators; do not sum them into a fabricated distinct total.

### GET /api/products/filters

Returns metadata plus `sites`, `shops`, `operators`, `developers`, `categoryL1` arrays of `{ value:string, label:string }`, and `categoryL2` array of `{ value:string, label:string, parentValue:string }`.

Site values are source country codes. Every other dimension value is an opaque account-bearing token. Use returned values verbatim, not labels, row indices or reconstructed names. Level-2 selection must belong to selected level-1; clear dependent selection when the root changes.

### GET /api/products/listings

```ts
{
  status?: 'all' | 'onsale' | 'offsale' // default all
  site?: string; shop?: string; operator?: string; developer?: string
  categoryL1?: string; categoryL2?: string // opaque values from filters
  page?: number // integer 1..100000, default 1
  pageSize?: 20 | 50 | 100 // default 50
}
```

Empty dimension strings are omitted/all; do not send the literal `all` as a dimension value. Unknown/duplicate query keys are invalid. Count, filtering and pagination run on the server in one query/snapshot.

Returns metadata plus `{ rows: ProductListing[], total:number, page:number, pageSize:20|50|100, salesMetric:'daily_average' }`:

```ts
type ProductListing = {
  id: string
  imageUrl: string | null; productName: string | null
  asin: string | null; sku: string | null; fnsku: string | null
  categoryName: string | null; site: string | null; store: string | null
  avgUnits7d: string | null; avgUnits15d: string | null; avgUnits30d: string | null
  ratingStar: string | null; ratingCount: string | null
  salePrice: string | null; currency: string | null; fbaQuantity: string | null
  status: 'onsale' | 'offsale' | 'unknown'; rawStatus: string | null; statusLabel: string
  salesManager: string | null; productManager: string | null
}
```

`id` is opaque account+market+listing identity (canonical base64url UTF-8 JSON tuple); frontend must not regenerate it. Mappings: raw `0` on-sale; `2` stopped, `3` incomplete/provisional, `4` deleted are off-sale, retaining distinct returned labels. Everything else remains unknown. `total` is not a sum/count of current page rows.

### GET /api/products/listings/detail?id=<returned row.id>

Lazy load only when the user opens a row. Returns metadata plus:

```ts
{
  id: string
  fee: string | null; feeCurrency: string | null; feeSource: string | null
  lengthInches: string | null; widthInches: string | null; heightInches: string | null
  weightPounds: string | null
  dimensionUnit: string | null; weightUnit: string | null
  updatedAt: string | null
}
```

Fee currency is independent of sale-price currency. Inches/pounds values exist only when source units already match; no guessed conversion or relabelling. Original unit metadata and warnings remain available. Exact source tuple must match one row; no cross-account/market first-row fallback.

## Operations period — implemented local source

### GET /api/operations/overview

Required `startDate`, `endDate`: strict calendar `YYYY-MM-DD`, inclusive, ordered, end <= Shanghai today. Optional `category=all|hose|tools`, `shop=all|01|12` default `all`. Preserve reference custom multi-year ranges; no added span cap. Unknown/duplicate query keys rejected.

Success matches `D:/Amazon工作台/shared/contracts/src/operations/overview.ts` period response:

```ts
type OperationsMetrics = {
  sales: string | null; netProfit: string | null; netProfitRate: string | null
  units: string | null; adSpend: string | null; tacos: string | null
}
type OperationsDistribution = OperationsMetrics & {
  unitsShare: string | null; salesShare: string | null; netProfitShare: string | null
}
type OperationsPeriod = {
  filters: { startDate:string; endDate:string; category:'all'|'hose'|'tools'; shop:'all'|'01'|'12' }
  currency: 'CNY'; dataStatus: 'available'|'partial'|'empty'
  summary: OperationsMetrics
  trend: { date:string; sales:string|null; netProfit:string|null; netProfitRate:string|null }[]
  sites: { id:string; shop:'01'|'12'; siteCode:string; siteName:string; metrics:OperationsDistribution }[]
  categories: { id:string; group:'hose'|'tools'; label:string; metrics:OperationsDistribution }[]
  coverage: { startDate:string|null; endDate:string|null; missingDates:string[] }
  warnings: string[]
}
```

This NEW workspace uses reference scope: AZ01EU/AZ01UK -> 01; AZ12EU/AZ12UK -> 12. Report category containing 水管类 -> hose, otherwise tools (unclassified remains separately labelled). Old sales/overview scopes are not changed. Facts match their exact published account/scope/batch/date; monthly account-specific FX supplies CNY. Missing/conflicting FX or source values remain null. Net profit is not reduced by advertising a second time. Ad spend follows reference `abs(sum(ad_spend_cny))`. Ratios and shares divide same-scope operands, never averages of row percentages. Date coverage reports published dates, not proof all marketplaces are complete.

## Monthly operating progress — implemented local source

### GET /api/operations/overview/monthly

Required `month=YYYY-MM`: current goal-module years 2000..2100, no later than the current Shanghai month. Optional `category=all|hose|tools`, `shop=all|01|12` default all. Unknown/duplicate keys rejected. Month selection uses the existing goal scope resolver, not browser-local date arithmetic.

```ts
type OperationsGoalMetrics = OperationsMetrics & {
  salesTarget: string | null; netProfitTarget: string | null
  salesCompletionRate: string | null; netProfitCompletionRate: string | null
}
type OperationsMonthly = {
  filters: { month:string; category:'all'|'hose'|'tools'; shop:'all'|'01'|'12' }
  currency: 'CNY'
  actualRange: { startDate:string; endDate:string } | null
  comparisonState: 'completePeriod' | 'toDateProgress' | 'notStarted'
  dataStatus: 'available' | 'partial' | 'empty'
  overall: OperationsGoalMetrics
  operators: {
    id: string; name: string
    assignmentStatus: 'assigned' | 'unassigned' | 'ambiguous'
    hasMonthlyTarget: boolean
    targetScopeMatches: boolean
    actualState: 'complete' | 'partialCoverage' | 'unknown' | 'notParticipating' | 'notStarted'
    knownActuals: { sales:string|null; netProfit:string|null }
    metrics: OperationsGoalMetrics
  }[]
  targetsStatus: 'not_configured' | 'partial' | 'configured' | 'not_applicable'
  personnelStatus: 'available' | 'missing' | 'partial'
  coverage: { startDate:string|null; endDate:string|null; missingDates:string[] }
  warnings: string[]
}
```

### Required adaptations from the reference

- **Current goals remain authoritative:** reads existing `PerformanceGoalStore` persons/plans/targets/identities and reuses `ResolvePersonScope`, `PerformanceGoalActuals.ResolveClaims/Build`, and `PerformanceGoalTotals`. Existing `/api/performance-goals/*` and every write rule are unchanged. No reference JSON goal store or current-Listing-owner reassignment.
- **Roster and stable identities:** ordinary operator IDs are existing YFN personIds participating in this month. Explicit account+historical-owner+effective-month mappings override the existing exact-name fallback. No trimming/fuzzy name merge or current Listing attribution. Transferred target history and nonparticipating source persons do not enter active target sums.
- **Unmapped/conflicting facts stay visible once:** synthetic IDs `__unassigned__` / `__ambiguous__` represent actual facts not uniquely assigned to the current monthly target roster. They have no goals. Known people outside this month's participation also belong to the unassigned bucket for this goal view; this is not a statement that ERP ownership is globally missing. A conflicted fact is not divided or counted twice in the overall total.
- **Elapsed days only:** current month ends yesterday, historical months end on their last day. On the first day of a month `actualRange=null`, `comparisonState='notStarted'`, saved goals still exist and actuals/rates stay null. Do NOT substitute today or fabricate zero. The period panel can include today independently; display each panel's own returned date range.
- **Full goals versus filtered actuals:** category/shop-filtered requests keep actuals but return null target/completion fields and `targetsStatus='not_applicable'`; `hasMonthlyTarget` still reports whether a saved target exists (including zero). For all/all, observed facts of a target person outside the reference's four stores likewise prevent comparing a subset with a complete personal goal. Missing/ambiguous ownership prevents an unjustified overall goal comparison.
- `targetScopeMatches=true` permits displaying the full goal under the nominal/observed scope; it is NOT evidence that identity resolution, FX or actual coverage is complete. An ordinary person's actuals can still be unknown, and the overall rate remains null if any included person's goal actuals are incomplete—even when a known operating subtotal exists.
- **No false partial completion:** per-person full sales/profit use existing goal-module completeness semantics; a partial known amount is only in `knownActuals`, never moved into full `metrics.sales/netProfit` or divided by a goal. Quantity and ad-spend completeness are independent: missing FX may leave observed units known while money remains null. Synthetic row actualState does not say complete when a required value is missing.
- Missing/conflicting shop membership is kept distinct from a proven out-of-scope record. Membership is collapsed once per account+market for the requested shop filter, so joins cannot multiply facts. Unknown membership yields partial/unknown full actuals and no target completion, never a covered zero; confirmed scoped rows may still appear as labelled knownActuals. No external response field was added for this internal distinction.
- Coverage checks every required source account/date and all its published 072/asin scope rows' projection state, following the existing goal module. Missing days/accounts and null source metrics are never filled with zero. A genuinely covered empty set may return zero. `dataStatus='empty'` means no selected actual fact rows, NOT that saved target rows are absent; retain goal cards/rows when operators/targets exist.
- Overall operating metrics count each selected fact once, including synthetic buckets. Overall target/completion only applies when current monthly goals are comparable; do not compute another client total by summing the mixed operator rows or their percentages.
- Ratios are fractions encoded as decimal strings; negative profit and rates above 1 are preserved. Zero/unset targets yield null completion, not zero percent. Do not deduct advertising from already-served net profit again.
- A missing goal-store configuration returns HTTP503 `GOALS_UNAVAILABLE`; other read failures return `DATA_UNAVAILABLE`. Keep this monthly request's error independent of the period request. No fallback empty goals or mock progress.

Implementation: `backend/Modules/OperationsMonthlyOverview.cs`, registered by `OperationsOverviewQueries.MapOperationsOverviewQueries`. The local isolated checks cover historical identity, same-name conflicts, missing FX/coverage, subset/full-target mismatch, transferred history, zero target, unknown person actuals, and month-first-day handling. Live SQL/runtime/visual quality remain unverified.
