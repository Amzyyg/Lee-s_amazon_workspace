## 需求理解

- Persist 18 user-selected read-only Gerpgo MCP tools across all 49 Amazon store-sites into PostgreSQL (`raw → core → mart`) via deterministic Python jobs on Qinglong (**zero AI/LLM in the runtime path**), and cross-check existing Gerpgo Open API datasets (`033–043`, `045`, `048–053`, `028`).
- Key empirical constraints driving the design:
  - **Catalog inflation & state overwrite on `*_page`**: Unfiltered queries left-join today's entire catalog onto past dates (`target_page`: 283,610 rows/day vs. 2,828 active with `impressions >= 1`; future-created campaigns appear on older dates with 0s) and stamp today's `state`/`bid` onto historical rows.
  - **Template mismatch & field gaps**: Gerpgo's shared 47-field doc template mismatches real payloads; `campaign_page` lacks budget amount (only `budgetType`, whereas `portfolio_page` has `budget`); `sellingExternal_page` lacks sales/product owners (`fbaFeeDiff_page` returns `manageList`/`saleManageNames`).
  - **Level-dependent history floors & shared backend**: Earliest data is `2022-02` (14/49 sites have no ads history), with uneven pre-2023 completeness across levels and structural SB exclusion on `product_page`; MCP hits the same Gerpgo backend as our 105 Open API jobs with unknown quota sharing, ≤50 sites/call, and ≤1,000 rows/page.

## 方案要点

1. **What to persist vs. use only for reconciliation (all 18 tools)**:
   - **Full persistence (`raw → core → mart`, 10 tools)**: 7 Ads v2 `*_page` (`campaign`, `group`, `placement`, `portfolio`, `product`, `search_team`, `target`), `negativeTarget_page`, `fbaFeeDiff_page`, and `sellingExternal_page`.
   - **Persist `raw → core` + selective child `mart` (`deal_page`, 1 tool)**: Volume is tiny (33 rows in DE; <10 calls across 49 sites). Persist via policy `E` upsert by `(market_id, deal_id)` to cross-check header totals/fees/status against Open API `045`, while exposing nested `dealGoodsList` (per-ASIN/MSKU deal price, units, sales) in `mart.mcp_deal_items` without unioning or summing with `045`.
   - **Reconciliation & scan gate only (`7 *_trend` tools)**: `*_trend` returns only 1 aggregate row per period with no entity split (and unfiltered `placement_trend` duplicates `campaign_trend`). Persist responses in `raw` + `core.mcp_ads_trend_daily` only — never in business entity `mart` views. Use `campaign_trend` (`dimension=month`, 49 calls once) to map non-empty site-months before backfill, and (`dimension=day`, 14d per active site) as a daily completeness gate; invoke the other 6 `*_trend` tools only for monthly backfill audits and mismatch diagnosis.

2. **Relationship with existing Open API V3 ads & mixing rules**:
   - **Truth for existing pages**: Open API V3 (`033–043`, `048–053`) remains the source of truth for existing `core.sp_*` / `mart.sp_*` tables and V3-backed pages within V3's collected window.
   - **Truth for new & long-horizon capabilities**: MCP Ads v2 is primary truth for Ad Groups (`group_page`), Portfolios & portfolio budgets (`portfolio_page`), Negative Targets (`negativeTarget_page`), direct vs. indirect attribution (`adsProductSales` vs. `otherProductSales`), product `acoas`/`asoas`, and unified multi-year SP+SB+SD analytics from `2022-02` in `mart.mcp_ads_*`.
   - **Strict non-mixing rules**: Separate physical namespaces (`raw.mcp_*`, `core.mcp_*`, `mart.mcp_*`). Never `UNION` or `SUM` V3 and MCP rows in one query; never splice V3 and MCP across a date cutover inside one trend chart without an explicit source switch (multi-year views read pure `mart.mcp_ads_*` to avoid attribution seam jumps); never roll `product_page` up as total ad spend (SB is unattributed).

3. **Daily performance grain, active filter & multi-site paging**:
   - **Single-day requests (`startDate = endDate = D`, rolling 14d `T-1..T-14` reversed) with `extendSearch: [{field: "impressions", minValue: 1}]`** on all 7 `*_page` tools: cuts daily volume 23×–100× (~15–20 pages/day total across all 7 tools) and strips zero-metric/future-created catalog noise from historical dates.
   - **Zero-impression conversion guard**: Daily reconciliation checks active `*_page` sums against unfiltered `campaign_trend` per `(market_id, D)`; if `cost`, `adsSales`, or `clicks` diverges beyond rounding (rare 0-impression restatement), enqueue a single-site unfiltered capture for `(market_id, D)`.
   - **Fixed 3-region sharding (`≤50` site limit guard)**: Partition the 49 Amazon `market_ids` into **3 fixed regional shards (`NA`, `EU`, `FE_OTHER`, ~10–22 sites each, permanently `<50`)** with `scope_key = shard:<region>:day:<YYYY-MM-DD>` and `pageSize = 1000`. This avoids breaking when a 51st site is added, cuts calls ~16× vs. per-site loops, aligns with regional day-close timezones, reuses `total_change_restarts=2`, and preserves row-level `market_id` and `currency`.

4. **Settings history snapshot strategy (1.17M negatives / 284k targets / 43k upper entities)**:
   - Settings history cannot be backfilled; record forward changes via **Policy `S` atomic `raw` replacement** (only 1 live raw snapshot kept) + **`core` SCD Type-2 hash-diff (`valid_from`, `valid_to`, `is_current`, `disappeared_at`, `row_hash`)** so unchanged entities write **0 new rows**.
   - **Daily full snapshot (~43 pages total, off-peak)**: Unfiltered `campaign`, `group`, `portfolio`, `product` — captures daily `state`, `servingStatus`, `defaultBid`, `budget`, and `shareBudget` changes.
   - **Hybrid daily-active + weekly-full (`target`, 284k rows / ~284 pages)**: Extract daily `bid`/`state` changes for active targets from the already-fetched daily `target_page` (0 extra calls); run an unfiltered full sweep every Sunday afternoon off-peak to catch edits on 0-impression targets.
   - **Baseline + weekly per-site full sweep (`negativeTarget_page`, 1.17M rows / ~1,170 pages)**: Scoped per site (`scope_key = market:<id>`, ~90 pages for DE) so a single site retry never discards other sites; capture one initial baseline (`createTime` supplies historical creation dates) followed by Sunday off-peak sweeps diffing `state`/`servingStatus`/deletions.

5. **Backfill start date per level, execution order & throttling**:
   - **Start dates (matching verified completeness floors)**: `campaign`, `target`, `portfolio`, `product` (SP+SD), `deal_page` from **`2022-02-01`**; `placement` from **`2022-07-01`** (excluding 3–25% partial months); `search_team` from **`2023-01-01`** (excluding 2022 60–96% partial coverage); `group` from **`2023-02-01`**; snapshots (`negativeTarget`, `fbaFeeDiff`, `sellingExternal`) **forward-only from cutover (no backfill)**.
   - **Order**: Pre-scan 49 sites via monthly `campaign_trend` (`2022-01..2026-12`, 49 calls) to skip the 14 zero-ad sites and empty site-months (e.g., UK `2023-01..2024-01`). Backfill **reverse-chronologically** (Wave 1: recent 60d overlapping Open API; Wave 2: `2026→2025`; Wave 3: `2024→2022-02`) in level order `campaign → portfolio → placement → group → product → target → search_team`.
   - **Throttling**: `interval_seconds = 1.0`, max 2 concurrent backfill workers, quiet-window pause during Open API schedules (`00:00–02:30`, `03:10–04:50` CST), exponential backoff + 15-min cooldown on HTTP 429 (~28k active-only calls finish in ~6–10 off-peak hours).

6. **Table design across `raw` / `core` / `mart` (`0003_mcp_sources.sql`)**:
   - **`raw`**: Assign numeric interface IDs **`201–218`** (compatible with `tunnel_port = 16201–16218`, `raw.collection_batch`, `raw.current_batch`, `raw.entity_head`). Create 18 page tables `raw.mcp_201_ads_campaign_page` .. `raw.mcp_218_selling_external_page` storing full JSONB pages mapped strictly from **measured real fields**, never Gerpgo's template docs.
   - **`core`**: IDs `text` (preserving string-serialized int64 IDs in `fbaFeeDiff`), amounts/ratios `numeric`, counts `bigint`, `NULL`/`''`/`0` distinct, every row carrying `(batch_id, page_no, raw_path)`. Daily facts (`core.mcp_ads_{campaign,group,placement,portfolio,product,search_term,target}_daily`) use PK `(batch_id, row_no)` + atomic `core.published_batch` pointer switch and prefix capture-time attributes as `captured_state`/`captured_bid`. Unpack nested arrays/beans into typed tables: `core.mcp_deal` + `core.mcp_deal_good`; `core.mcp_ads_negative_target_scd`; `core.mcp_ads_entity_scd`; `core.mcp_fba_fee_diff` + `_scd` + `_region_ref` + `_manager`; `core.mcp_listing_ops` + `_scd` (paired `(amount numeric, currency_code text)`).
   - **`mart`**: Published views `mart.mcp_ads_<level>_daily` (grouped by `market_id, currency` — never summing across currencies; ratios recomputed from `SUM(num)/NULLIF(SUM(den),0)`), `mart.mcp_ads_negative_targets`, `mart.mcp_fba_fee_diff`, `mart.mcp_listing_ops`, `mart.data_reconciliation_daily`.

7. **Reconciliation (comparisons, thresholds, storage & mismatch handling)**:
   - **Three pairs**: (A) Internal MCP `SUM(*_page)` vs. `campaign_trend` per `(market_id, data_date, currency)` (`product_page` vs. SP+SD campaigns only); (B) MCP `*_page` vs. Open API V3 (`035/038/040`, `041/049`, `039/042`, `037/043/048/051`, `050/052/053/034`) per `(market_id, data_date, ads_type, currency)`; (C) `deal_page` vs. `045` per `(market_id, deal_id)` and `sellingExternal`/`fbaFeeDiff` vs. `028` per `(market_id, msku)`.
   - **Thresholds**: `OK` when `cost`/`sales` diff `<= 0.05` (or `<= 0.1%`), `orders` diff `== 0`, and `clicks`/`impressions` `<= 0.5%` (absorbs minor placement rounding observed in DE); `WARN` at `0.1%–1.0%` inside the 14d attribution window; `FAIL` at `> 1.0%` (and `> 1.00` currency unit) or missing site-day/currency.
   - **Landing & action**: Persist every check to `core.data_reconciliation_result` → `mart.data_reconciliation_daily`. Schema/date/pagination errors abort batch publish (`status='failed'`, old published batch retained); Pair-A shortfall triggers single-site unfiltered re-fetch; Pair-B/C cross-source mismatches **never block or overwrite either source**, surfacing persistent (>2 runs or >14d) `FAIL` badges in `mart` for operator review.

8. **Collector integration (MCP client, whitelist, secrets, scheduling & quota)**:
   - **Deterministic Python client (`collectors/mcp_client.py`)**: Stdlib `urllib` + `simplejson(use_decimal=True)` + `NoRedirect` implementing MCP Streamable HTTP JSON-RPC (`initialize` with `Mcp-Session-Id` caching/auto-reinit → `tools/call` supporting JSON and SSE frames), validating HTTP 200, JSON-RPC `error`, and MCP `isError`. Zero AI/SDK dependencies.
   - **Whitelist & secrets**: `yfn_raw.py` enforces an exact 18-tool read-only allowlist + `phase_id` before reading `private/`. MCP URL and `app_id`/`app_key` headers live only in `private/` (`0o600`), are omitted from `request_parameters`, and payloads pass through `redact()`.
   - **Scheduling & quota isolation**: 18 independent Qinglong tasks (`201–218`, initially `@once` disabled), each with its own file/advisory lock, rate marker, log, and tunnel port (`16201–16218`). Daily schedule runs `05:15–07:30` CST (clear of Open API's `00:00–04:45` slots) at `1.0s` interval with a shared 429 cooldown marker.

9. **FBA fee diff & listing ops (cadence, change tracking & missing owner/budget)**:
   - **Cadence & tracking**: Daily Policy `S` snapshot per site (`scope_key = market:<id>`, ~55 calls/day each, <1 min) at `06:30`/`06:40` CST. Atomic raw replacement + `core` SCD2 history tracking Amazon dimension/weight re-measurements & fee diffs (`amazonSpecificationsBean`, `amazonDeliveryFeeApi/Report`, `fbaFeeDiffApi/Report`, `receivableFbaFee`) and daily listing ops changes (`salePriceAmount`, `adjustStandardPriceAmount`, `state`, `listingLevel/State`, `averageStar`, `ratingQuantity`, `reviewQuantity`, `fbaQuantity`, top BSR, bullets/searchTerms).
   - **Missing owner & budget**: Keep `core.mcp_listing_ops` un-fabricated; in `mart.mcp_listing_ops`, left-join sales owners (`manageList`/`saleManageNames`) from `core.mcp_fba_fee_diff` (cross-checked with `028`/`094`) on `(market_id, msku)` with an explicit `owner_source` column (`NULL` for unmatched FBM SKUs; never probe owner filter IDs). For missing `campaign_page` budget amount, join V3 campaign budget (`040/035/038`) in `mart` tagged `budget_source='open_api_v3'` (`NULL` pre-V3), keeping `portfolio_page.budget` separate as `portfolio_budget`.

10. **Rollout phases & verification**:
    - **Phase 1 (Offline schema & contract gate)**: Build `0003_mcp_sources.sql`, `mcp_client.py`, `mcp_contracts.json`, and projector; verify offline via `check_raw_contracts.py` / `check_raw_coordination.py` (whitelist, port `16201–16218`, redaction, shard non-overlap, SQL dry-run).
    - **Phase 2 (`AZ01EU-DE` 7-day manual pilot)**: Manual Qinglong run for `marketId=49` across 18 tools; verify `received == total`, 0 secret leaks, Pair-A `SUM(*_page) == campaign_trend`, and Pair-B/C reconciliation vs. Open API `035–053`/`045`/`028`.
    - **Phase 3 (49-site 60-day overlap + full snapshot baseline)**: Run 49-call monthly `campaign_trend` scan, 60d ads capture overlapping Open API's freeze window, and full baselines for `negativeTarget` (1.17M), `fbaFeeDiff`, and `sellingExternal`; verify 100% shard coverage, SCD2 row counts, and multi-currency V3 cross-check report.
    - **Phase 4 (Historical backfill `2026→2022-02` & cron enablement)**: Run off-peak reverse-chronological backfill per level floor; enable daily/weekly crons only after two-phase audit and timezone verification pass (7 clean daily runs, 0 lock/429 errors).

## 改动范围

- `database/migrations/0003_mcp_sources.sql`: Add 18 `raw.mcp_201..218_*` page tables, `core.mcp_*` fact/document/SCD2 tables, `core.data_reconciliation_result`, and `mart.mcp_*` / `mart.data_reconciliation_daily` views.
- `collectors/mcp_client.py`, `collectors/mcp_contracts.json`, `collectors/raw_plan.py`, `collectors/raw_collect.py`, `collectors/raw_scope_decisions.json`: Add deterministic MCP HTTP JSON-RPC transport, 18-tool read-only whitelist (`201–218`), regional shard & `extendSearch` planning.
- `collectors/` MCP projection & reconciliation script (sibling to `B194`) + offline tests in `collectors/check_raw_contracts.py` and `collectors/check_raw_coordination.py`.
- `docs/逐接口青龙排程.csv`: Register 18 `@once` disabled Qinglong task entries (`201–218`); existing 105 Open API tasks and `core.sp_*` / `mart.sp_*` stay untouched.

## 风险与代价

- **Shared upstream rate quota (unknown)**: Mitigated by scheduling MCP daily jobs in `05:15–07:30` CST outside Open API windows, `1.0s` per-call pacing, regional batching (16× fewer calls), and a shared HTTP 429 cooldown marker.
- **50-site hard limit**: Account is already at 49 Amazon sites; fixed 3-region shards (`NA`/`EU`/`FE_OTHER`) keep every call well below 50 sites as stores grow.
- **Today-stamped settings on historical `*_page` rows**: `state`/`bid` on backfilled dates reflect capture day; mitigated by `captured_*` naming in `core` and forward-only SCD2 tables.
- **Rare 0-impression conversion rows**: Filtered out by `impressions >= 1`, but caught automatically by daily `campaign_trend` reconciliation fallback.
- **Storage footprint**: ~25–35M backfilled active ads rows + ~1.5M SCD2 baseline rows (~15–25 GB indexed), bounded by dropping 99% zero-impression historical noise and atomic `raw` replacement on `S` snapshots.

## 明确不做

- No AI/LLM, agent runtime, or dynamic `tools/list` invocation anywhere in collection, transform, reconciliation, or scheduling.
- No MCP write tools, no brute-force owner-ID filter probing on `sellingExternal_page`, and no edits or deletions to existing Open API `raw.api_*` / `core.sp_*` / `mart.sp_*` tables.
- No fabricated historical backfill for settings (`bid`, `state`, `negativeTarget`, `fbaFeeDiff`, `sellingExternal`) or pre-floor incomplete ads levels (`placement < 2022-07`, `search_team < 2023-01`, `group < 2023-02`) into business marts.
- No business entity `core`/`mart` tables for the 7 `*_trend` tools, and no cross-currency or cross-source (`Open API V3 + MCP v2`) silent union/summation.
- No enabling of Qinglong cron schedules or server deployment before explicit user authorization and completed Phase 1–3 audits; no `.NET` ingestion or DDL.
