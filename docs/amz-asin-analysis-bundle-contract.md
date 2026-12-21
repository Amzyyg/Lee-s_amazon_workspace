# amz-asin-analysis — bundle and relay-plan interface (Sections 5–5.1)
上级索引：[amz-asin-analysis-contract.md](amz-asin-analysis-contract.md)（Section 编号对照见索引末尾的子契约表）。

## 5. Bundle, facts, judgment, and rendering interfaces

These are versioned producer/consumer contracts. One implementation owner must own the complete path; renderer and model prompts cannot independently rename keys or reinterpret windows.

### 5.1 `mart_bundle.json`

Required keys:

- `schema_version`: string `2.0.0`.
- `meta`: `{source_account, market_id, asin, as_of, window_start, window_end, business_timezone, fetched_at, adapter}`; dates ISO, timezone `Asia/Shanghai`; no credentials/host/config paths.
- `tables`: arrays named `sales`, `ad_daily`, `ad_details`, `inventory`, `domestic`, `ledger`, `transit`, `promotions`, `listings`, `shops`, `coverage`, `regional_sales`, `fba_publications`, `domestic_publications`, `transit_publication`; `exchange_rates` optional and unused by default.
- `table_status`: per-table `{state, reason}` with state `available|unavailable`; an available empty array is not unavailable.

Rows preserve the named source columns and NULL values. Native decimal strings may be used for exact cross-adapter transport; all adapters must normalize identically. `regional_sales` is unit-only and explicitly separate from target financial facts. File mode must normalize to the same in-memory shape; `--sales` may contain same-ASIN regional rows, split before target financial aggregation.

Optional user-supplied `relay_plan` metadata (bundle key or `--relay-plan` JSON array) describes internal supply plans absent from the researched mart tables. Each entry requires `plan_id`, `source_account`, `asin`, `region`, `quantity`, `available_date`, `source_bucket` (`fba_inbound|fc_transfer|domestic_available|domestic_po|domestic_purchase`), and `confirmed` boolean; `warehouse_id` is required for domestic stock. The domestic buckets refer respectively to `available_quantity`, `po_quantity`, and `purchase_quantity`. Allocate existing stock only; `fetch_mart.py` must not invent a plan, physical lot ID, disjointness confirmation or arrival date.

#### Physical provenance fields

The following optional fields are accepted identically in bundle metadata and `--relay-plan` input:

| Field | Type/default | Meaning |
|---|---|---|
| `lot_id` | Optional non-empty string | Physical shipment/purchase-lot identity, not a plan-row ID. Trim whitespace, preserve case, and compare within `(source_account, asin)` across ALL regions, warehouses and buckets. A present blank/non-string value is invalid. Do not generate it from `plan_id`, row number, bucket, date or quantity. |
| `disjoint_confirmed` | Optional boolean, default `false` | The supplied internal plan explicitly confirms this physical lot is independent of the other identified lots with which it is combined across overlapping buckets. A distinct ID alone does not establish independence; `true` without `lot_id` does not qualify for cross-bucket addition. |
| `split_delivery` | Optional boolean, default `false` | Explicitly identifies a quantity slice of one physical lot delivered separately within the SAME source bucket. This is the only permitted repeated-lot exception below; it does not assert cross-bucket independence. |

These booleans accept only JSON booleans, not strings or numeric truthiness. `confirmed=true` continues to mean the entry's quantity/date is confirmed; it does NOT imply `disjoint_confirmed=true`. Legacy entries without these fields remain valid as individually confirmed allocations, but cannot prove cross-bucket independence. Source balances and the selected business region remain authoritative; these fields cannot authorize another account, relabel stock, invent quantities or bypass a bucket cap.

Validation and grouping occur before selecting the target region's coverage schedule:

1. `plan_id` must be a non-empty unique string for every plan entry. Reject duplicate plan IDs, even with identical payloads; do not silently replay or merge allocations. Quantities must be positive finite values. An unavailable source-bucket balance cannot establish confirmed coverage.
2. Define a source-bucket balance key as `(source_account, asin, source_bucket, stock-location)`: an explicit warehouse ID uses that exact warehouse; a warehouse-less FBA allocation uses the resolved physical regional pool. A regional aggregate is not an additional balance on top of its warehouses. Validate the union of allocations against its existing source quantity once, including allocations of domestic stock to different destination regions. Reject confirmed allocations exceeding any source-bucket balance; split rows and unverified cross-bucket alternatives still consume their own bucket's cap. Never duplicate a source balance for each destination region or each plan row.
3. A `lot_id` appearing in multiple confirmed entries is a duplicate physical-stock error, regardless of `disjoint_confirmed`, source bucket or claimed destination. The ONLY exception is an explicit split delivery: every entry for that lot has `split_delivery=true`, every entry has the same source bucket, source-bucket balance key and destination region, and each has a different `plan_id` and `available_date`. Each quantity is a non-overlapping slice, not a repeated full-lot quantity; the summed slices plus every other allocation against that bucket stay <= its known balance. Consolidate same-date slices into one input entry. A split marker without a lot ID is invalid. Unconfirmed suggestions do not add coverage or trigger the confirmed-lot duplicate rule.
4. Treat an accepted split as ONE physical-lot allocation with a dated sequence of slices. Its whole quantity is the slice sum; add each slice only on its own date. For cross-bucket checks this allocation has `disjoint_confirmed=true` only when ALL its slices carry `true`. A reused lot across different buckets is rejected, never netted, moved or counted twice as a split.
5. The potentially overlapping bucket groups in this version are exactly `{fba_inbound, fc_transfer}` and `{domestic_po, domestic_purchase}`. Apply cross-bucket checks to confirmed allocations for the same account/ASIN, even when warehouse or destination labels differ; differing labels do not establish physical independence. Two allocations in opposite buckets of one group are additive only when BOTH have non-empty, DISTINCT `lot_id` values and BOTH have `disjoint_confirmed=true`. Missing IDs, a missing/false flag on either side, or distinct `plan_id` values alone do not satisfy that rule. Duplicate lot IDs have already failed rule 3. Within one bucket, separate confirmed allocation slices may be combined subject to the source-bucket cap and duplicate/split rules; across the two different groups or `domestic_available`, no extra overlap edge is inferred beyond repeated lot identity. This enumerated rule is not permission to add an unlisted source bucket.
6. An unverified cross-bucket pair is valid input, not a validation error. Retain both source rows and set internal `overlap_status='cross_bucket_overlap_unverified'`, including the affected plan IDs/buckets. It must not be summed as confirmed additive supply. A short local report label may say `跨库存状态重叠未核实`; do not turn it into a top-level disclaimer. Omitted provenance fields never silently gain a verified status.

Only confirmed, scoped, dated, capacity-valid allocations may enter the Section 7.3 coverage calculation, which selects compatible allocations rather than adding every bucket. Without a plan, keep fixed lead-time ranges as labeled planning scenarios and unknown inbound/FC-transfer arrival dates unknown. `relay_plan` remains optional; the new fields are user-supplied physical-allocation assertions, not new mart columns or automatic verification of the underlying shipment.
