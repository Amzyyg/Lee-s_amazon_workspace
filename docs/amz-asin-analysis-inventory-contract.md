# amz-asin-analysis — regional pool, inventory velocity and consumption (Sections 4.1–4.2, 7–7.2)
上级索引：[amz-asin-analysis-contract.md](amz-asin-analysis-contract.md)（Section 编号对照见索引末尾的子契约表）。

### 4.1 Regional mapping and bounded exceptions to single-market scope

Reproduce the researched C# mapping semantics, not its optional empty-account broadening:

1. Require one source account. Select distinct `(source_account, warehouse_id, upper(trim(region)))` from FBA inventory for relevant shop warehouse IDs. This small mapping projection may need other ASIN rows to establish the warehouse's region; do not fetch their business quantities.
2. Join shops to that projection on **both** `source_account` and `warehouse_id`.
3. For each account/market, assign a region only when the distinct region count is exactly one. Zero or multiple regions means unresolved; no UK/EU country-list fallback.
4. Display shop labels from the latest row ordered by `published_at DESC NULLS LAST, row_no DESC`.
5. The physical supply pool is `(source_account, resolved_region, asin)`. Count its stock once. Sum demand for the same ASIN across only that account's actually mapped markets in this pool. UK and EU cannot subsidize each other.
6. Regional sales queries fetch units/identity/coverage only. Campaign context and shipment statistics are the other documented scope extensions: linked campaign context may be shared; transit is regional historical reference. None becomes an ASIN-specific monetary total.

Domestic stock at a China warehouse is not automatically earmarked for either EU or UK. Display account/ASIN domestic quantities with their actual warehouse. Count them as a regional relay only when an explicit, unambiguous mapping exists in supplied data; otherwise show allocation as unknown, never duplicate the whole domestic balance into every region. `po_quantity` and `purchase_quantity` do not establish distinct PO identities, states, or arrival schedules and must not be blindly added together.

#### Ledger regional resolution: ERP IDs and fulfillment-center IDs are not interchangeable

Fetch ledger rows with `source_account = :account`, `upper(btrim(asin)) = :asin` and `report_date BETWEEN D-35 AND D`; do NOT put ERP warehouse membership in the ledger SQL predicate. Preserve raw `warehouse_id`, `country`, `disposition` and balances in the bundle. `api_177` warehouse IDs may be FC codes or null, unlike the researched `api_107` ERP mapping.

In `engine.py`, after account/ASIN/date scoping, resolve SELLABLE rows deterministically. Compare non-null ledger warehouse IDs to the account's FBA ERP warehouse set. An intersecting ID uses its exact ERP region; include it only in that region's pool and never override its region using country. Rows with null IDs or a disjoint FC-code namespace may use country only when EVERY observed ledger country for that account/ASIN maps to exactly one resolved region through that account's actual `shops.country_code` rows. No hardcoded UK/EU country lists. Missing/unmapped countries (including PL/CZ without a supporting shop mapping), conflicting region mappings or unresolved mixed namespaces make the affected pooled ledger status `unknown`. Preserve unresolved rows/counts; do not silently drop them into an empty pool or combine UK and EU to obtain a balance. A genuine known out-of-region row is excluded explicitly; a zero-row result is never itself proof of a zero SELLABLE balance.

The region map controls stock identity; the country fallback applies only to ledger rows, not a new country-based FBA pool. Active-velocity calculation requires the resolved daily pool and all sibling-market sales coverage.

### 4.2 Snapshot time versus business date

The D-35..D bound applies to dated business observations, coverage, and received transit history. Current-only stock/listing/shop/publication relations are scoped snapshots, labeled with their actual `published_at`; they must not be falsely represented as D's historical state. Promotions overlap the bounded analysis interval; publication timestamps are collection/projection metadata, not substitute business dates. When a historical D cannot be paired with an appropriate inventory observation, historical inventory conclusions remain unavailable. A missing ETA cannot be obtained from historical `transit_days` by inventing an ASIN shipment.

## 7. Seasonal decisions and two-sided inventory

Stage labels: `off_season` = 平季守盘 (default, approximately 1–2 units/day); `pre_peak` = 旺季预热; `peak` = 旺季冲量; `clearance` = 季末收尾.

### 7.1 Low-volume handling and immediate zero-sale alert

Audited technical default: a two-sided 95% Poisson prediction band from the complete clean `prev_7d` units/day; record lambda and interval internally. Use it for off-season small-sample noise screening. Ordinary 1–2-unit swings must not automatically trigger daily intervention. Missing baseline means unknown, not zero lambda.

Override the noise screen when:

- `stage=peak` and a covered D with `D.units == 0 OR D.orders == 0`: immediate action alert on D, not a wait-for-more-days verdict. Coverage is evaluated by Section 6.2, including explicit-row file fallback.
- High/ample available stock with consecutive/unexpected zero sales: positive stock plus a pressure condition (DOS >60, known aged stock, season-end shortfall, or `active_days >= 1 AND active_velocity == 0`) and either at least two consecutive covered zero-sale days ending at D or `D.units == 0` below the Poisson lower bound. Independently, the zero-active-velocity predicate satisfies the >60-day consumption trigger below; it does not wait for a second zero day.
- FBA DOS >60 days or aged stock is present: the result cannot be “healthy, leave it idle” merely because sales are a small sample.

These alerts suggest immediate inspection/consumption action; they do not justify cutting a keyword solely on D's zero orders.

### 7.2 Active selling velocity and consumption

Compute physical-stock DOS from same-account regional shared-stock demand. In the clean seven-day window, exclude days with confirmed pooled SELLABLE ending balance <=0 from the active-velocity denominator and associated units numerator. Do not remove covered zero-sale days when SELLABLE is positive. Unknown ledger/coverage days cannot be treated as in-stock or stockout. Show active days and the separate calendar sales average. A daily ending balance is not a reconstruction of every intraday stockout hour.

Consumption triggers are independent OR conditions:

- FBA `available / active_velocity > 60` days, strictly greater than 60, OR explicitly `available > 0 AND active_days >= 1 AND active_velocity == 0`. The latter means conceptual infinite DOS >60 and must set the same consumption flag even though numeric DOS remains JSON null.
- `age_91_180 + age_over_180 > 0`, displayed as the user-selected `库龄 ≥ 90 天` risk label. The actual source buckets start at 91; do not split day 90 out of `age_61_90` or claim that precision.
- Available stock exceeds expected consumption before `--days-to-season-end` (including zero days remaining).
- Ample stock sitting at zero sales as above.

Any trigger produces **`库存偏多·促消耗`**. Missing one age bucket must not become zero; a known positive bucket can establish aged-stock presence even if the exact combined total is unknown. Zero active velocity with positive stock produces idle-stock pressure and unknown/infinite-in-concept DOS, not a JSON infinity or a green light.
