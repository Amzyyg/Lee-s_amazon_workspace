# FBA inventory aging — local implementation contract

## Scope and confirmed decisions

- Current FBA only, source `api_107`; exclude domestic and transit warehouses. Physical quantities count each published source row once, never once per marketplace.
- The two confirmed seller identities in `jijia-main` are AZ01 (`A1JWOUE79MEWHZ`, current warehouses 37/38) and AZ12 (`AH9EW5IVXV3GY`, 21/22). Filter via EXISTS on `mart.shops` with source account + warehouse + seller identity, not a fact-expanding join.
- User explicitly confirmed the business convention: `purchaseCost` is CNY unit purchase cost; `arrivedCost` is CNY unit first-leg freight, excluding purchase cost. Unit value = their sum. This is user-confirmed, not proven by vendor response documentation (which only contains request parameters).
- User accepted five actual source buckets: 0–30, 31–60, 61–90, 91–180, >180 days. Source has no 91–120 / 121–180 split; no estimation. These are bucket quantities, not an exact per-unit age or a computed average age.
- Trend is not implemented in this iteration; do not manufacture historical points from current snapshots.

## Data mapping

Migration 0030 appends fields to the existing `mart.fba_inventory_current`, retaining all existing column positions. API business reads stay in mart. No collector changes.

| API / mart | api_107 source |
|---|---|
| age0To30 / age_0_30 | inventoryAge0to1Month |
| age31To60 / age_31_60 | inventoryAge1to2Month |
| age61To90 / age_61_90 | inventoryAge2to3Month |
| age91To180 / age_91_180 | inventoryAge3to6Month |
| ageOver180 / age_over_180 | inventoryAge6to9Month + inventoryAge9to12Month + inventoryAge12MonthUp |
| purchase_cost | purchaseCost |
| first_leg_cost | arrivedCost |

Do not add overlapping aggregate fields (`inventoryAge0to3Month`, `inventoryAge9to11Month`, `inventoryAge11to12Month`). Missing operands remain null.

Existing FBA current row response: add the five age quantity keys under `quantities` and declare them in `columns`. Offer their `sortableFields` only once the migration is available. They are quantity columns whose headers are day ranges. Detail inspector includes the same fields. Historical daily/movement tabs remain unchanged. Before migration, these fields remain null; new sortable fields are not offered.

## Analysis API

`GET /api/inventory/aging?shop=all&region=all`

- shop: `all` (default), `AZ01`, `AZ12`.
- region: `all` (default), `UK`, `EU`.
- Unknown values: HTTP 400. Missing migration: HTTP 503 with title `FBA aging migration 0030 is not installed.`
- All decimal values are exact numeric strings or null; frontend monetary rendering divides CNY yuan by 10,000 and labels **RMB · W**. Counts remain pieces/SKUs, not monetary units.
- `Metric = { value: string|null, knownValue: string, missingRows: number }`. `knownValue` is a partial subtotal, never silently presented as the complete total. `value` is null when any contributing operand is missing. A real zero remains zero.

Response:
```ts
{
  queryEcho: { shop: 'all'|'AZ01'|'AZ12', region: 'all'|'UK'|'EU' },
  currency: 'CNY', unit: 'yuan', asOf: string|null,
  completeness: 'complete'|'partial'|'empty'|'unavailable',
  rowCount: number,
  warnings: string[], // codes listed below
  quality: { ageBalanceMismatchRows: number, missingSkuRows: number },
  summary: {
    inventoryValue: Metric, sellingValue: Metric, transitValue: Metric,
    sellingQuantity: Metric, over90Quantity: Metric, over180Quantity: Metric,
    over90Ratio: string|null, over180Ratio: string|null, // fraction 0..1 normally; never capped
    over90SkuCount: number|null, over180SkuCount: number|null
  },
  buckets: Array<{
    key: 'age0To30'|'age31To60'|'age61To90'|'age91To180'|'ageOver180',
    minDays: number, maxDays: number|null, quantity: Metric, value: Metric
  }>,
  categories: Array<{
    categoryCode: string|null, categoryName: string|null,
    quantity: Metric, skuCount: number|null // >90-day stock only; unknown category stays separate
  }>
}
```

Warning codes: `missingValues`, `ageBalanceMismatch`, `missingSku`, `noPublishedSnapshot`. Show translated concise warnings, not fake data.

Formulas:
- inventoryValue = sum((available + inbound + reserved + erpAwaitingOut + erpAwaitingShipment + unsellable) * unitValue).
- sellingValue = sum((available + reserved) * unitValue).
- transitValue = sum((inbound + erpAwaitingOut + erpAwaitingShipment) * unitValue).
- denominator = sum(available + reserved); >90 numerator = sum(age91To180 + ageOver180); >180 numerator = sum(ageOver180). A zero or missing denominator gives null ratio, not 0%.
- Count distinct `(source_account, sku)` with positive quantity in the chosen age scope. The same SKU across warehouses counts once; missing source age or missing relevant SKU identity makes the count unknown.
- Value donut uses the five bucket quantity × row unitValue amounts; quantity donut uses bucket quantities. Category donut uses >90-day piece counts, not SKU counts. Do not normalize an incomplete ring into an apparently complete 100%; show its unavailable/partial state.
- Compare sum of the five buckets with available + reserved; surface mismatches, never force balance or clip ratios.

## Implementation / activation boundary

Activation authorized on 2026-11-04: migration 0030 was committed on the existing server database and the LOCAL API was switched to the previously verified aging build. This supersedes the earlier source-only boundary. Server web/API deployment, migration 0031, collection and browser usage were not authorized or performed.

## Local verification result

- Backend Release build: passed, 0 warnings / 0 errors, using the project's `private/tools/dotnet/dotnet.exe` (not on shell PATH).
- Focused arithmetic: 10/10 passed (three value formulas, bucket totals, ratios, SKU identity, null/empty and decimal precision).
- Sonnet frontend focused group: `node tests/run.mjs --only inventory-aging`, 14/14 passed. No full suite.
- Final `npm.cmd run build`: passed, including vue-tsc; two newly introduced event parameter types were corrected before the successful build. Existing large-chunk warning remains.
- Calculator-generated synthetic JSON passed the production frontend parser/model and RMB-W/Chinese-label integration check. This is offline contract evidence, NOT a real database response or browser acceptance.
- The original source-only verification did not execute migrations or activate the API. The authorized activation below supersedes that runtime status; browser checks remain unperformed.

## Authorized activation result (2026-11-04 21:54 +08)

- 0030 committed; mart columns 36→43, original field mismatch count 0, unique source rows 977/977. Database start time unchanged. First command failed because JS replacement-string semantics collapsed SQL `$$`; a read-only state check confirmed rollback before correcting to a replacement callback and committing. The migration file itself was unchanged.
- Local API PID 9924, candidate `tmp/ads-global-fix-activation/api-20261104-215025`; frontend PID19828 and existing three tunnels retained. No application files uploaded to the server; no collector changes. Keyword-provider source changes remain outside this activation.
- All/all and AZ01/UK real responses matched independent SQL values, bucket totals and SKU counts; both passed the production frontend parser/model. FBA current options and a 25-row age-sorted query passed; Vite served the real page module. No browser check.
- Current source snapshot: 2026-11-03T17:50:27.184067Z. All shops: inventory CNY3302566.0541, selling CNY2457625.8303, transit CNY767188.7333; selling quantity15473, >90 quantity2464 / 37 SKUs, >180 quantity487 / 13 SKUs. Five buckets: 4126,2985,5388,1977,487.
- Source quality remains partial: 79 rows have age totals different from available+reserved (AZ01/UK:19). Differences are surfaced, not normalized. This is not an activation blocker or a claim of complete business-source consistency.
- Secret-free commands: `docs/release/inventory-aging/`; DB/local-data receipts: `tmp/inventory-aging-activation/`; runtime receipts/logs: session scratch `inventory-aging-local/`.
