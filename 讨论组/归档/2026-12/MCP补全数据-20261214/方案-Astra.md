## 需求理解

Give the 49 authorized Amazon sites a separate, replayable Gerpgo MCP source in PostgreSQL. Keep V3 and API 045 authoritative for existing pages. Use V2 to expose additional detail, measure disagreements and show exactly which dates each level covers. A past report date establishes performance. Only a successful observation establishes settings.

## 方案要点

1. **Persist all 18 responses, with different uses.**
   - Publish daily detail from the seven ads pages. Store the seven trends as audit evidence in raw and normalized period totals in core. Expose comparisons in mart. A trend row represents its entire filter, never an entity.
   - Persist negative settings, FBA fee differences and listing operations as observed versions. Keep MCP deals as a separate document mirror for checking 045, including goods and fee details. Do not feed either audit source into existing totals.
   - Pull deals daily over the last 14 days plus unresolved events. Verify whether the range selects starts, overlap or updates before scanning older windows back to the earliest retrievable authorized event. Revisit open events by their original windows if necessary. Overlapping ranges may return the same cumulative document.

2. **Keep source boundaries visible.**
   - Leave existing V3 marts, 028 listings and 045 unchanged. A new V2 query selects one source, level, business calendar, currency, ad type and attribution definition at a time. Never fill a V3 gap with V2, add parent and child totals, or combine a trend with page metrics.
   - Aggregate each source independently to a proven common grain before joining. Track source and coverage even when one side has no rows. Both channels use Gerpgo, so agreement establishes consistency only.

3. **Collect daily performance economically.**
   - Send explicit, sorted Amazon market IDs in fixed disjoint sets of at most 50, initially one set of 49 if all are authorized and native values survive batching. Freeze membership per run. Split by currency/calendar or site if the service converts or merges. Never request all 165 by omission.
   - For each level set model.startDate = model.endDate to one closed business day and pin the verified dataType. Refresh yesterday first through D−14. Page at up to 1,000. Record request, total, page count, row count and site coverage, including confirmed empty scopes.
   - Start with unfiltered campaign, group, placement, portfolio, product and search_team. Use extendSearch with field impressions and minValue 1 for target only after paired full pulls prove that excluded rows carry no clicks, spend, orders, units, sales or unknown components. Preserve the active-only label even on equal totals.
   - Compare full and filtered per site/day/type/currency on pilot dates, then weekly on a rotating sample and against compatible daily controls. Any excluded activity or unresolved difference triggers unfiltered replay of affected days since the last clean check. Keep one current performance pointer per scope, recording filter mode on the batch.
   - Validate site membership, returned dataDate when present, total stability, page progression and duplicate pages. Retain the failed attempt on drift. Restart a changed total once from page one in a fresh batch. Only a complete, validated empty response may replace a scope.

4. **Build settings history from observations.**
   - Baseline all settings with unfiltered current pulls. Reuse complete daily campaign, group and portfolio extracts for current attributes. Scan all targets and negatives weekly on separate days. Record current bid/state sightings for active targets daily as partial observations in a separate scope. Only full scans establish absence.
   - Compare stable settings fields by validated account/site/entity ID and a canonical hash preserving presence and nulls. Ignore performance and request dates. Store observed_from, last_seen, observed_until and source pointers. Close missing versions only after complete same-scope scans. Reappearance starts another interval.
   - Keep negative rangeType, campaign/group context, target and createTime. Creation does not establish past state. Ignore settings embedded in history and older refresh requests when advancing current versions. Changes between scans can go unseen.

5. **Backfill in independently resumable slices.**

   | Level | First daily requests | Interpretation |
   | --- | --- | --- |
   | campaign, target | 2022-02-01 | Campaign is the coverage reference. Validate target parity per site. |
   | search_team | 2022-02-01 | Flag 2022 as partial where measured at 60–96% of campaign spend. |
   | placement | 2022-07-01 first, then February–June 2022 | Retain earlier 3–25% coverage with warnings. |
   | group | 2023-02-01 first, then February 2022–January 2023 | DE evidence only. Classify other sites independently. |
   | product | 2022-02-01 | Expect 60–100% coverage. Separate unallocated SB spend. |
   | portfolio | Probe from 2022-02-01 | Verify historical attribution and unassigned campaigns before labeling coverage. |

   - Start with the rolling window, then campaign, target, search terms, placement, group, product and portfolio in that priority order. Backfill newest missing months first, one day per page scope. Fetch dimension=day trends in fixed, non-overlapping ranges per site and currency for the same periods.
   - Use monthly probes to prioritize work. Check UK 2022-02-27 and the 2023-01 through 2024-01 gap explicitly. The UK monthly and daily probes disagree on first availability. Mark 14 sites with no observed ads separately from confirmed zero metrics. Never skip history solely on a blank trend.
   - Checkpoint successful scopes by tool/account/site set/day/contract. Advance contiguous coverage only across verified days. Yield after each bounded slice to current refreshes. Historical completion must never suppress a new rolling refresh.

6. **Preserve source rows and publish atomically.**
   - Register 18 distinct datasets in raw.interface_catalog with one physical raw.mcp_<tool> page table each, keyed by batch_id and page_no. Use raw.collection_batch for account, scope, phase and attempt. Store complete redacted JSONB, nested data, safe request parameters, status, counts and capture time as pages arrive.
   - Use core.mcp_ads_<level>_daily with (batch_id, row_no) as primary key and page_no/raw_path for lineage. Retain marketId, dataDate, adsType, currency and applicable source IDs. Campaign ID alone is unsafe. Keep groupId, placement plus placementMerge, portfolioId, adId/MSKU, targetId/type/expression and exact searchTerm/matchType at their respective levels. search_team lacks an id.
   - Key core.mcp_ads_trend by batch, filter identity, level, dimension, period and currency with source row lineage. Key settings, fee and listing versions by dataset/account/marketId/verified source id/observation batch. Reject missing or duplicate required entity keys before switching heads.
   - Use raw.entity_head for deals by account/site/verified document id, independent of fetch window. Map dealId to 045 only after verifying identity. Guard older revisions with validated latestSyncTime ordering. Store goods by parent version and child id or raw position. Never repeat header sales per child.
   - Use text IDs, numeric money and rates, bigint counts, date and timestamptz. Preserve null, empty, absent, unknown and zero with field presence and raw values. Keep currency codes with amounts. Suppress incomplete sums and rates with missing inputs or zero divisors. Recompute ratios from totals.
   - Stage core rows privately. After all checks, commit status, raw.current_batch or entity heads and core.published_batch together. Scope daily data by dataset/account/fixed market set/day/dataType/currency mode. Switch complete snapshots by fixed scope. mart.mcp_* reads successful pointers only. Failed batches retain raw and leave old pointers untouched.
   - Use a dedicated MCP publisher. The non-entity branch of collectors/raw_collect.py publish deletes prior pages, which would break observation lineage. Retain referenced pages and failed attempts. Do not change API retention.

7. **Reconcile independently published batches.**
   - Compare per account, site, local day, native currency and matched ad type. Check page sums against same-filter daily trends, then V2 campaign against SP 040, SB 035 and SD 038. A trend lacking an ad-type split can check only the matching combined scope.
   - Map placement to 041/049, product to 042/039, product targets to 043/037, keywords to 051/048 and search terms to 052/053/050 by separate matching segments. Use 033/034 as independent controls. For group and portfolio use compatible rollups or report coverage only.
   - Check impressions, clicks and cost first. Compare adsOrders and adsSales only with aligned attribution windows. Treat placement splits as diagnostic given the DE seven-day differences of +94 impressions, −2 clicks and −€0.08. Track spend coverage against campaign separately from like-for-like checks.
   - Compare deals by matched site/document, currency and comparable revision for presence, status, units and cumulative sales. Preserve dealFee ranges as text. Compare 028 and listing ops by verified site/listing identity at similar capture times. Flag stale or ambiguous matches as uncomparable.
   - Proposed tolerances for equivalent scopes are exact counts and money within the larger of one currency minor unit or 0.1% of the absolute reference. Record every delta. Use absolute tolerance at zero and no relative percentage. Missing inputs or unsupported scopes get a reason, never a pass.
   - Append both batch IDs, scope, metric, values, delta, tolerance, coverage and verdict to core.mcp_reconciliation. Expose latest and unresolved results in mart.mcp_reconciliation. Mark recent differences provisional, recheck after refresh, escalate persistent breaches on two comparable runs or at D−14. Flag affected V2 scopes and queue targeted replay. Structural errors block publication. External disagreement preserves both sources.

8. **Run only deterministic Python jobs on Qinglong.**
   - Add a separate HTTPS Streamable HTTP JSON-RPC client with initialize, initialized notification and tools/call. Handle negotiated sessions, JSON or event streams, response IDs, RPC errors, tool isError and business errors. Decode actual result shapes with decimal precision. Reject unknown envelopes.
   - Enforce phase, scope and an exact 18-name read-only manifest before loading private credentials. Keep app ID/key in request headers only and sanitize logs and payloads. Use the existing private PostgreSQL tunnel pattern with distinct allocated ports.
   - Give each tool its own disabled-by-default job, schedule, logs, receipts, request clock and account/tool locks. Using the shared MCP URL as the lock key would serialize every job. Disallow overlapping instances. Reconcile from published batches with no API calls.
   - Pilot off peak after checking timezone and actual API load. The CSV lists disabled ad starts at 00:23–00:43. Start with a proposed two-second interval per tool and at most two concurrent MCP requests per account. Measure both channels. Respect Retry-After, back off on 429 and suspend backfill if API throttling rises. Stop contract failures for review.

9. **Track operational changes daily.**
   - Fully scan post_operation_sale_fbaFeeDiff_page and post_operation_sale_sellingExternal_page daily by authorized site. Publish current snapshots plus changed versions from first observation. Verify id stability, compare by content and retain updateTime where supplied. Avoid filtering by creation or first sale.
   - Preserve API/report fees, all four difference fields, local reference, specifications and units. Keep regional arrays with their own currencies, errors and row positions. Compare equivalent fee bases only. Keep manageList and saleManageNames scoped to fee records.
   - Map sellerSku to MSKU and product to local SKU. Preserve listing state, content, ratings, ranks, stock and both price objects with their codes. Owner filters supply no listing owner. Leave sales/product owners and campaign budget amount unavailable. Keep campaign budgetType and portfolio budget/shareBudget separate.

10. **Release in measured phases.**
    - Offline first. Test all 18 contracts with fixtures for pagination drift, RPC errors, mixed currencies, empty scopes, repeated runs, failed publication and nested rows. Prove the old pointer and raw lineage survive failures.
    - Pilot DE and UK for 14 closed days plus historical boundary samples. Compare full versus filtered rows, daily versus monthly totals, separate versus batched sites and matched V3 scopes. Resolve unexplained differences before expansion.
    - Expand to authorized Amazon sites. Verify two full settings scans, observed additions/removals, daily operational changes, deal replay without duplicate totals, capacity and API quota impact. Require a per-site coverage ledger.
    - Enable independent schedules after review, then release capped history slices. Audit each month for missing scopes, known gaps and reconciliation exceptions. Pause any failing tool and retain or restore its prior successful pointers without interrupting V3.

## 改动范围

- Add Python MCP contracts, transport, collector, projection, reconciliation and offline checks under collectors/. Reuse existing coordination conventions. Assign separate numeric interface IDs and ports after checking availability.
- Add versioned PostgreSQL migrations, catalog entries, grants and mart views. Coordinate schema compatibility before migration because raw_collect.py currently accepts only versions 2 and 3. Document the contracts in the model, raw README, update strategy and Qinglong schedule CSV.

## 风险与代价

- At 1,000 rows per page the measured full target and negative scans require at least 284 and 1,167 calls. Together that is about 48 minutes at one start every two seconds before retries or site splits. The 2,828 filtered target rows would fit in three pages for a single 49-site request. Savings depend on the parity test.
- Version differences reduce core growth but full raw pages still accumulate. Measure compressed bytes, indexes, write volume and refresh duration before scaling. Weekly scans bound observation precision. Unknown shared quotas, changing pagination and historic gaps are the main rollout risks.

## 明确不做

No AI in collection, ERP mutations, public database port, .NET ingestion, V3 replacement, fabricated historical settings, inferred owners or budgets, cross-currency totals or automatic deletion. This proposal makes no live calls, deployment or schedule changes.
