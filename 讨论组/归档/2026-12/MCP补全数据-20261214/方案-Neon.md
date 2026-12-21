## 需求理解

Add 18 read-only Gerpgo MCP tools (14 Ads v2 `*_page`/`*_trend` across 7 levels, `negativeTarget_page`, `deal_page`, `fbaFeeDiff_page`, `sellingExternal_page`) as a deterministic Python-on-Qinglong data pipeline into PostgreSQL (`raw -> core -> mart`), covering 49 authorized Amazon sites with historical backfill back to 2022-02 where available, plus automated cross-checks against existing Open API V3 ads (`033–053`), deals (`045`), and listings (`028`). AI stays strictly out of the collection, transform, and reconciliation path; existing V3 truth, atomic raw publishing, single-day isolation, currency/NULL semantics, and private secret boundaries remain intact.

## 方案要点

1. **Persist vs. Reconciliation-Only**
   - **Persist full `raw -> core -> mart` (11 `*_page` tools)**: all 7 Ads v2 `*_page` tools (`campaign`, `group`, `placement`, `portfolio`, `product`, `search_team`, `target`), `negativeTarget_page`, `fbaFeeDiff_page`, `sellingExternal_page`, and `deal_page`. Keep `deal_page` persisted alongside API `045` (not replacing it) because it carries 50 richer fields (`dealGoodsList`, `glanceViews`, `conversionRate`, `feeRate`, `workflowStatus`) and enables direct deal-level reconciliation.
   - **Reconciliation & backfill control only (7 `*_trend` tools)**: do not create 7 core/mart fact tables for `*_trend` (single aggregated row per period, no entity split; `placement_trend` without filter duplicates `campaign_trend`). Persist only lightweight daily/monthly control totals from `campaign_trend` (and on-demand `group`/`placement`/`target` trends during backfill audits) into one shared `raw.mcp_ads_trend_page` -> `core.mcp_ads_trend_control`.

2. **Relationship with Existing V3 Ads Data & Mixing Rules**
   - Existing Open API V3 (`033–053` -> `core.sp_*` / existing `mart.*`) remains the **sole system of record** for all existing pages until cross-source parity is proven and the user authorizes any cutover.
   - Strict dual-track isolation: MCP lands in dedicated `mcp_*` tables/views (`data_source = 'gerpgo_mcp'`). Never UNION, coalesce, or silently backfill V3 tables with MCP rows.
   - New capabilities absent from V3 (portfolios, negative targets, unified SP/SB/SD rollups, 2022–2026 history, FBA fee diffs, listing BSR/bullets/reviews) read from `mart.mcp_*` with source and completeness metadata exposed.

3. **Daily Performance Grain, Filtering & Multi-Site Paging**
   - **Active-only filter**: daily `*_page` jobs request single days (`startDate = endDate`) with `extendSearch: [{"field": "impressions", "minValue": 1}]`, cutting target rows from 283,610 to 2,828 (~100x reduction) and campaign/group/product by 22–32x without losing active metrics.
   - **Zero-impression attribution guard**: compare daily `SUM(active page)` against `campaign_trend` per `(market_id, data_date, currency)`; if cost/clicks/ads_sales/orders fall short (e.g., late-attributed sales on a 0-impression day), run a targeted single-market supplement (`cost >= 0.01` / `adsSales >= 0.01` / `clicks >= 1`) and record `filter_mode` in batch scope.
   - **Multi-site paging**: use `pageSize = 1000`. Daily active `*_page` (1–3 pages total across 49 sites) queries all 49 Amazon `marketIds` in one batch (`scope_key = day:<date>:markets:amazon49:active`), falling back to 25-site chunks only if a day exceeds 20 pages. Heavy unfiltered snapshots (`negativeTarget`, full `target`) partition **per `marketId`** so failures and `TOTAL_CHANGED` restarts stay single-site isolated.

4. **Settings History Strategy (1.17M Negatives / 284k Targets)**
   - Because `*_page` always returns today's settings (no historical backfill), start forward-looking **SCD Type 2** tracking (`valid_from`, `valid_to`, `is_current`, `row_hash`) in `core` while `raw` keeps only the latest complete batch per scope:
     - **Light entities (`campaign`, `group`, `portfolio`, `product`, ~11–17 pages/day)**: daily full unfiltered snapshot -> SCD2 diff on `state`, `servingStatus`, `defaultBid`, `budget`, `budgetType`, `shareBudget`.
     - **Medium entity (`target`, 284k rows / ~284 pages)**: weekly per-market full baseline (Sunday) + daily incremental SCD2 updates from active `target_page` rows.
     - **Heavy entity (`negativeTarget`, 1.17M rows / ~1,170 pages)**: one-time per-market baseline across 49 sites, then **rolling weekly per-market sweep (7 markets/day, ~165 pages/day)** plus optional daily `createTime` lookback (if filter supported) to capture additions, status flips, and removals without storing 365 full raw copies.

5. **Backfill Start Dates, Ordering & Throttling**
   - **Step 0 manifest scan**: call `campaign_trend(dimension='month', 2022-02..now)` per site (49 calls ≈ 90s) to populate `core.mcp_ads_backfill_manifest`, skipping all 14 zero-ad sites and dead periods (e.g., AZ01UK `2023-01..2024-01`).
   - **Per-level start dates**: `campaign`, `target`, `search_team`, `portfolio`, `product`, `deal` from **2022-02-01** (flag 2022 `search_team` completeness % and expected `product` 60–100% SB exclusion); `placement` from **2022-07-01**; `group` from **2023-02-01** (verify other sites via `group_trend` vs `campaign_trend`; optional 2022 flagged partial). No historical backfill for `negativeTarget`, `fbaFeeDiff`, `sellingExternal`.
   - **Order & throttling**: reverse chronological (recent 60d -> 2026 -> 2022) and priority `campaign -> target -> search_team -> product -> placement -> group -> portfolio -> deal`; 1.5–2.0s min interval/tool, max 2–3 concurrent MCP backfill jobs in off-peak hours, exponential backoff on 429/rate limits.

6. **Table Design Across `raw` / `core` / `mart`**
   - **Interface IDs & Raw**: assign IDs `201–218` (reusing existing `raw.collection_batch`, `raw.current_batch`, `raw.entity_head`, `raw.interface_catalog` with `transport='mcp'`, and tunnel ports `16201–16218`). Create 11 `raw.mcp_<id>_<tool>` page tables + 1 `raw.mcp_ads_trend_page` matching `0002` page schema (full JSONB payload, no field trimming, no credentials). Map strictly from verified fields in `返回字段清单.md`, never Gerpgo's template doc.
   - **Core**: physical PK `(batch_id, row_no)` on daily facts (`core.mcp_ads_<level>_daily`, 7 tables) — critical because `search_team_page` has no `id` field. Store additive counts/amounts (`BIGINT`/`NUMERIC`), explicit `currency TEXT` (never guessed from country), raw status `TEXT`, `IDs` as `TEXT` (preserves stringified IDs like `fbaFeeDiff.id`), and `NULL != 0`. Separate mutable attributes into `core.mcp_ads_<entity>_settings_hist` (SCD2). Normalize `core.mcp_ads_deal` + `core.mcp_ads_deal_goods`, `core.mcp_fba_fee_diff_current` + `change_log`, `core.mcp_listing_ops_current` + `daily_snap` + `change_log`, and `core.mcp_reconciliation_run`/`diff`.
   - **Mart**: published-batch-only views (`mart.mcp_ads_<level>_daily`, `mart.mcp_ads_negative_target_current`, `mart.mcp_ads_deals`, `mart.mcp_fba_fee_diff`, `mart.mcp_listing_ops`, `mart.mcp_reconciliation_summary`). Always group by `(market_id, currency)` and recompute ratios (`ctr`, `cpc`, `cvr`, `acos`, `roas`, `cpa`) from `SUM(num)/NULLIF(SUM(den), 0)`.

7. **Reconciliation Rules, Thresholds & Mismatch Handling**
   - **Gate A (MCP internal)**: daily `SUM(campaign_page)` vs `campaign_trend`, monthly `SUM(daily)` vs monthly `trend`, and cross-level checks (`target` ≈ 100% campaign cost; `product` compared only against `adsType IN ('SP','SD')`).
   - **Gate B (MCP vs Open API V3)**: per `(market_id, data_date, currency)` compare campaign (`040/035/038`), placement (`041/049`), product (`042/039`), target (`051+043/048+037/033`), search term (`052+053+050/034`), deals (`045`), and listing MSKU/price coverage (`028`).
   - **Thresholds**: `PASS` if `|Δcost| <= max(0.05, 0.1%)`, `|Δsales| <= max(0.50, 0.2%)`, `|Δclicks| <= max(2, 0.2%)`, `|Δorders| == 0` (or `<= 1` within 14d attribution); `WARN` up to 1% or known placement micro-drift; `FAIL` if >1%, missing site/day, currency mismatch, or `page < trend`.
   - **On mismatch**: land details in `core.mcp_reconciliation_diff` -> `mart.mcp_reconciliation_summary`; Gate A failure triggers one targeted 0-impression supplement retry; Gate B failure never overwrites V3 or blocks unrelated tasks, surfacing structured root-cause hints for operator review.

8. **Collector Integration, Whitelist, Secrets & Quota Risk**
   - Add pure-Python `collectors/mcp_client.py` (stdlib `urllib` + `simplejson(use_decimal=True)` + `NoRedirect`, HTTPS-only, JSON-RPC `initialize` -> `tools/call` supporting JSON & SSE), `collectors/mcp_contracts.json` (hard allowlist of the exact 18 read-only tools), and `collectors/yfn_mcp.py` enforcing execution gate + allowlist before reading secrets or opening DB tunnels.
   - Store MCP URL/appId/appKey exclusively in `private/` (`0600`, never written to `raw` or logs; passed through `redact()`).
   - **Quota protection**: one Qinglong task per interface (`allow_multiple_instances=0`, cron disabled until verified), staggered into `02:30–03:30` / `05:00–06:00` outside Open API's `00:00–02:10` peak, 1.5s default interval, controller cap of 3 concurrent MCP jobs, and immediate circuit-breaker abort (preserving raw) on 429/rate-limit codes.

9. **FBA Fee Diff & Listing Ops: Cadence, Change Tracking & Missing Fields**
   - **`fbaFeeDiff_page`**: daily full atomic snapshot (~10–15 pages); hash fees, diffs (`Api/Api2/Report/Report2`), dimensions/weights, `salesStatus`, and `saleManageNames` to append real changes into `core.mcp_fba_fee_diff_change_log` (supports fee-spike and re-measurement audits).
   - **`sellingExternal_page`**: daily full atomic snapshot (~12–18 pages); project numeric/volatile KPIs (`salePriceAmount`, `adjustStandardPriceAmount`, `averageStar`, `ratingQuantity`, `reviewQuantity`, `fbaQuantity`, `sellerRankList` BSR) into `core.mcp_listing_ops_daily_snap` for forward trend history, and log text/state diffs (`title`, `bulletPoint1..5`, `searchTerms`, `state`, `listingLevel`) into `core.mcp_listing_ops_change_log`.
   - **Missing fields**: keep `owner = NULL` in `core.mcp_listing_ops_current` (optionally expose `derived_sale_manage_names` + `owner_source` via LEFT JOIN to `fbaFeeDiff` or API `028` in `mart` only); keep `campaign.budget_amount = NULL` (store `budgetType` only, never copy `portfolio.budget` onto campaigns); keep `dealFee` raw text alongside `originalFee`/`feeCharged` when it encodes a range.

10. **Rollout Phases & Verification**
    - **Phase 0 (Local/Dry-run)**: SQL migration `0004_mcp_tables.sql`, `mcp_client.py`, `mcp_contracts.json`, `yfn_mcp.py`, offline `check_mcp_contracts.py`; verify schema, allowlist rejection, redaction, and 1-day DE dry-run field parity vs `返回字段清单.md`.
    - **Phase 1 (Canary & Quota Probe)**: run `campaign_trend` 49-site monthly manifest + daily `fbaFeeDiff`, `sellingExternal`, and 14-day `campaign_page` concurrently with one Open API job; verify zero quota interference, Gate A parity, and row coverage vs API `028`.
    - **Phase 2 (Ads v2 Daily + Reconciliation)**: enable rolling 14-day capture for remaining 6 `*_page` ads tools + `deal_page`, light daily settings snapshots, and `reconcile_mcp_v3.py`; verify Gate A/B results in `mart.mcp_reconciliation_summary`.
    - **Phase 3 (Heavy Settings Baselines)**: per-market baseline for `target` (284k) and `negativeTarget` (1.17M), then switch to weekly rotation; verify source `total` match, zero duplicate keys, and 2-cycle SCD2 diff accuracy.
    - **Phase 4 (2022–2026 Backfill & Scheduling)**: manifest-driven reverse-chronological backfill; verify monthly `SUM(daily) == campaign_trend` for every active market-month before requesting user approval to enable Qinglong crons.

## 改动范围

- **Database**: `database/migrations/0004_mcp_tables.sql` (12 raw tables, ~17 core tables, ~12 mart views, `raw.interface_catalog` entries `201–218`, `core.schema_version = 4`).
- **Collectors**: `collectors/mcp_client.py`, `collectors/mcp_contracts.json`, `collectors/yfn_mcp.py`, `collectors/mcp_project.py` (raw -> core/SCD2 projection), `collectors/reconcile_mcp_v3.py`, `collectors/check_mcp_contracts.py`; update `collectors/raw_collect.py` schema version guard (`in (2, 3, 4)`).
- **Docs & Ops**: `docs/逐接口青龙排程.csv` (append disabled `201–218` entries), `database/models/三层数据模型.md`, `collectors/RAW_README.md`.

## 风险与代价

- **Shared rate-limit quota with Open API**: unknown if MCP shares Gerpgo's backend quota; mitigated by off-peak staggering, 3-worker cap, Phase 1 canary probe, and 429 circuit breaker.
- **Unstable upstream schema/filters**: official Gerpgo docs mismatch real responses; `negativeTarget` `createTime` filtering and MCP pagination `TOTAL_CHANGED` behavior must be verified in Phase 0–1 (fallback: per-market weekly sweep).
- **Storage & backfill runtime**: active-only daily perf stays compact, but 4-year daily backfill across 35 active sites (~1,700 days × 7 levels) still requires ~30k–50k calls (~15–25 hours throttled over several off-peak windows) plus ~1.5M current SCD2 settings rows.
- **Reconciliation noise**: 14-day Amazon attribution shifts, timezone boundaries, SB product exclusion, and minor placement aggregation drift will generate false alarms unless thresholds and `adsType` filters are enforced strictly.

## 明确不做

- No AI/LLM calls anywhere in MCP collection, parsing, or reconciliation.
- No replacing or mutating existing V3 Open API (`033–053`, `045`, `028`) raw/core/mart tables or existing .NET page data sources.
- No historical backfill of settings snapshots (`negativeTarget`, bids/budgets/states), `fbaFeeDiff`, or `sellingExternal`, and no fabrication of missing campaign budgets or listing owners.
- No auto-enabling Qinglong crons, no modifying server ports/public DB exposure, and no adding tools outside the 18-tool read-only whitelist.
