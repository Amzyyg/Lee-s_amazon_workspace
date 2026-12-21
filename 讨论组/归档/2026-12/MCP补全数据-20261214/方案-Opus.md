# Plan — Opus: Gerpgo MCP ads v2 + FBA fee diff + listing ops (2026-12-14)

## 需求理解
- Add 18 read-only Gerpgo MCP tools as a second Gerpgo source, collected by plain Python jobs on Qinglong (MCP is only a JSON-RPC transport here; no LLM anywhere in the path), stored raw → core → mart under the existing batch/publish contract.
- Two different values: (a) **history and levels we do not have** — ads back to 2022-02 (our V3 API history starts 2026-04-23), plus group / portfolio / unified-target / cross-type views and FBA fee diff / listing ops; (b) **an independent check** on the V3 ads we already collect.
- Hard limits from the probes: `*_page` rows carry *today's* settings even for past dates, so settings history only starts the day we start snapshotting; `*_trend` is one total per filter per period (per-site calls needed, otherwise currencies mix); product level never reaches 100% (SB not attributed); Gerpgo field docs are wrong, real fields come from `返回字段清单.md`.

## 方案要点
**1. Persist vs reconcile-only**
- Persist (raw+core+mart): 7 `*_page` performance tools, `negativeTarget_page`, `fbaFeeDiff_page`, `sellingExternal_page`.
- Raw only, no core business table: 7 `*_trend` calls. Their raw pages are kept as evidence for the reconciliation rows they feed; they are never shown as business facts. Only `campaign_trend` per site is needed day to day; the other six trends add nothing beyond the same total and run only in Phase 0 probes.
- `deal_page`: reconcile-only against API 045, which stays the single truth for deals (already E-mode by source key). Reason: same backend, two writers for one business object would create a "which deal row wins" problem. If Phase 0 shows 045 lacks fields that deal_page has (e.g. `dealGoodsList.*` sales), revisit as a separate decision.

**2. Relationship with V3 ads**
- V3 API remains the truth for existing pages that already use it (type-specific SP/SB/SD reports, their own fields and grains).
- MCP v2 becomes the truth for: anything before 2026-04-23, ad-group and portfolio level, and cross-type (SP+SB+SD) views.
- Mixing rule: **one source per series**. A chart or table reads either `mart.ads_v2_*` or the V3 marts for its whole date range; no stitched series (v2 before date X, V3 after), no adding v2 rows to V3 rows. Every mart row carries `source`. Long-range history pages use v2 end to end, so 2022→today is one consistent grain.

**3. Daily grain, filter, paging**
- Grain = level × business day × all 49 Amazon sites in one call (`marketId` list ≤50; if the list ever exceeds 50, split into sorted fixed chunks, each its own scope). Scope key `mcp_ads_v2_<level>:day:<date>` (one batch per level per day, market list recorded in batch scope), pageSize 1000, page until `total` agrees, `id` unique within the batch or the batch is not published.
- Use `extendSearch impressions ≥ 1` (481 vs 10,917 campaign rows; 2,828 vs 283,610 targets). It is only safe if lossless, so the **publish gate** is: per site, Σ filtered `cost / clicks / adsSales / adsOrders` = `campaign_trend` total for that site/day (campaign and target level). Mismatch → batch stays captured-not-published and is reported; a human decides an unfiltered rerun. Phase 0 also tests 10 sample days filtered vs unfiltered and whether extendSearch can OR on cost/orders.
- Ratios (`acos`, `ctr`, `cpc`, `roas`, `cvr`, `cpa`, `spc`, `acoas`, `asoas`) stay in raw only; mart recomputes them from summed numerators/denominators per the existing formulas.
- Re-fetch window 14 days, single day per request, replace that day's batch (standard D mode).

**4. Settings history (cannot be backfilled; start capturing now)**
- Free daily capture: the first fetch of day D-1 for each level records the observed settings (`state`, `servingStatus`, `bid`, `defaultBid`, `budget`, `budgetType`, `bidOptimization`, `targetingExpression`…) of every *active* entity, stamped with `observed_at` = fetch time — **never** with `dataDate`. Window re-fetches do not write state.
- Weekly full snapshot (all rows, no filter) for targets (284k, ~285 pages), campaigns, groups, products, portfolios, and negatives (1.17M, ~1,170 pages, ≈25–40 min). Catches paused/inactive entities and deletions (absence in a *complete* snapshot = removed; incomplete snapshot never implies removal).
- core stores SCD2 versions only on change (`valid_from/valid_to` timestamptz). Raw full snapshots: keep the first baseline plus the latest 2 weekly snapshots; older full-snapshot raw pages are pruned **only after the user approves the retention rule** (negatives ≈1 GB JSON per snapshot — 52 snapshots/year is not worth keeping in raw when core holds every change).
- Negatives: if Phase 0 finds a `createTime` filter, add a daily "created since last snapshot" pull; otherwise weekly only.

**5. Backfill**
- All levels from 2022-02-01 to 2026-12-(today-15), as the source gives it; incompleteness is labelled, not dropped: `mart.ads_v2_coverage` = level cost ÷ campaign cost per site/month (shows search terms 2022 60–96%, placement <2022-07, group 2022, product SB gap).
- Order: campaign first (it is the control total), then target, search_team, placement, group, portfolio, product. Within each level newest → oldest in monthly chunks, so the 2026-04→12 overlap with V3 is reconciled first and a stop still leaves the most useful history.
- Size: ~1,775 days × 7 levels × 1–3 pages ≈ 16–25k calls ≈ 7–12 h at 1 call/s. Run as phase_id-checkpointed manual runs in a window that does not overlap the V3 ads jobs (00:23–00:43) or the 070/071 1-call/min jobs; max 2 MCP tools concurrent; stop on the first throttle/auth error, never auto-retry an upstream contract error.

**6. Tables**
- raw: 18 per-tool tables `raw.mcp_<tool>` in the existing per-interface layout (full payload JSONB, non-secret request, batch, page, fetch time). New interface ids in a separate range (`M01`–`M18`) and `source_system='gerpgo_mcp'`, so they never collide with open-API ids.
- core (rows reference batch_id/page_no; ids text, money numeric, counts bigint, `currency` from the row, NULL kept):
  - `core.ads_v2_{campaign,group,placement,portfolio,product,search_term,target}_daily` — one source row per day; keys: market_id, data_date, ads_type, campaign_id + level ids (group_id / target_id / ad_id+asin+msku / placement_merge / search_term+target_id / portfolio_id), source `id`; metrics impressions, clicks, cost, ads_sales, ads_orders, ads_unit_sales, ads_product_sales/orders, other_product_sales, indirect_orders (+ product_sales/orders/unit_sales at product level).
  - `core.ads_v2_entity_state` — SCD2, one table: level, market_id, entity_id, common setting columns + `attrs jsonb` for level-specific settings only.
  - `core.ads_v2_negative_target` (latest published snapshot) + `core.ads_v2_negative_change` (added/removed/state, observed_at).
  - `core.fba_fee_diff` (latest) + `core.fba_fee_diff_change`; `core.listing_ops` (latest) + `core.listing_ops_daily_metric` (snapshot_date, price+currency, averageStar, ratingQuantity, reviewQuantity, fbaQuantity, top BSR rank) + `core.listing_ops_content_change` (hash of title/bullets/description/searchTerms/images, SCD2).
- mart: `mart.ads_v2_*_daily` (published batches only, ratios recomputed, grouped by currency), `mart.ads_v2_coverage`, `mart.ads_recon_daily`, `mart.fba_fee_diff_current`, `mart.listing_ops_current` / `_history`.

**7. Reconciliation** (`collectors/mcp_recon.py`, results in `core.recon_result`: check, scope, source_a/b, metric, a, b, diff, status pass/warn/fail, run_at; mart view on top)
- R1 internal (gate): filtered page sum vs per-site `campaign_trend`, campaign & target level, exact for counts, money ±0.01. Fail → not published (see 3). Other levels: record coverage ratio, never fail (known gaps).
- R2 cross-source: v2 vs V3 per site/day/ads_type/campaign for days ≥3 days old: SP↔040, SB↔035, SD↔038; SP placement↔041; SP target↔043; SP search terms↔052/053. Threshold: counts ≤0.5%, cost/sales ≤ max(0.5%, 0.05). Result = warn only; neither source is overwritten; 3 consecutive warn days for the same site/type → listed in the daily report for a human.
- R3 deals: deal_page vs 045 by `dealId` (status, sales, unitSales, fee) weekly → warn only.
- R4 listing ops vs 028 Listing: msku set per site, price/state differences → warn only.

**8. Collector integration**
- `collectors/mcp_client.py`: `McpApi` with the same `page(spec, body)` contract as `RawApi` (initialize → `tools/call`, session header, JSON or SSE response body, per-tool interval marker, timeout), so `capture_pages` / `publish` / phase logic are reused unchanged. `raw_collect.run` picks `McpApi` when the contract has `transport: "mcp"`.
- Whitelist: the 18 tool names live in `raw_contracts.json`; the client refuses any `tools/call` name not in the contract list (the Gerpgo MCP server may also expose write tools). `tools/list` is called only by the Phase 0 probe.
- Secrets: app id/key in `private/` via the existing B private-config loader; headers never logged or stored; `redact` applied to raw.
- Scheduling: one Qinglong task per persisted tool (7 daily ads, 1 weekly negatives, 1 weekly full-settings, FBA fee diff daily, listing ops daily) + 1 recon task after them; placed 02:30–03:30, after the V3 ads block. `interval_seconds` stays `RATE_LIMIT_UNCONFIRMED` until Phase 0 measures it.
- Quota risk: assume MCP and open API share one Gerpgo quota until proven otherwise; Phase 0 runs MCP at 1/s alongside one open-API job for 30 min and watches error codes.

**9. FBA fee diff and listing ops**
- Both S mode, daily full fetch of 49 sites, replace after complete, plus change tables (fee fields / specs; content hash) so history accumulates from day one. Listing daily metrics (price, rating, reviews, BSR, FBA qty) are snapshot facts dated by snapshot day, not business-day backfills.
- Owner: listing ops has none. Truth = API 028 Listing owner; `fbaFeeDiff.manageList` (ids + names) is a second source shown side by side, not merged; no match → NULL ("unknown"), never guessed.
- Campaign budget: NULL in v2 campaign tables. Phase 0 checks whether V3 040/035/038 carry a budget; if yes, mart joins it labelled with its source; portfolio budget from `portfolio_page`.

**10. Rollout and verification**
- P0 probe (no core/mart): rate/quota, filter losslessness, `id` uniqueness, sort stability across pages, extendSearch OR, negative createTime filter, V3 budget field, `tools/list` names. Verify: probe report under `tmp/`.
- P1: migration + McpApi + 7 daily ads levels for the 14-day window + R1/R2. Verify: local contract check + build; R1 exact for 14 days × 49 sites; R2 report reviewed by user.
- P2: backfill by the order in 5. Verify per month: R1 vs monthly trend, coverage table filled, no unpublished batches left.
- P3: settings (daily observed state + weekly full snapshots + SCD2). Verify: two consecutive complete snapshots, change counts plausible, storage measured before retention is approved.
- P4: FBA fee diff + listing ops + R3/R4. Verify: row counts = source totals, owner join hit rate, msku set diff vs 028.
- P5 (separate task): marts consumed by .NET pages; cron enabled only after the two-phase audit, same as other interfaces.

## 改动范围
- New: `collectors/mcp_client.py`, `collectors/mcp_transform.py` (raw→core projection, like B194), `collectors/mcp_recon.py`; one migration `database/…/000N_mcp_ads_v2.sql` (18 raw, core, mart, recon tables/views).
- Changed: `collectors/raw_collect.py` (transport switch only), `collectors/raw_contracts.json` + `raw_scope_decisions.json` (18 entries, whitelist), `collectors/raw_plan.py` (MCP body builder: `model.startDate/endDate/dataType`, `extendSearch`, market-list chunking), `collectors/check_raw_contracts.py`.
- Docs: `docs/原始层接口更新策略.md`, `docs/逐接口青龙排程.csv` (new rows), `collectors/RAW_README.md`, `database/models/三层数据模型.md` (new section).
- User side: add MCP app id/key to `private/`; approve raw retention for full snapshots. No .NET or frontend change in this round.

## 风险与代价
- Shared quota with the open API could slow or break existing jobs; mitigated by P0 test, off-window scheduling, 2-tool concurrency cap, stop-on-first-throttle.
- The active filter could silently drop sales on zero-impression rows; the R1 gate blocks publishing, but a failing day needs a manual unfiltered rerun (284k target rows).
- Settings history is only "as observed at fetch time"; users may read it as point-in-time truth for past dates. mart must label it `observed_at`.
- Storage: weekly negatives ≈1 GB raw each; without a retention rule raw grows ~50 GB/year from negatives alone.
- v2 and V3 will rarely match to the cent; R2 may surface discrepancies the user must rule on (business decision, not code).
- Undocumented, beta MCP fields may change; raw keeps everything, but core mapping can break → batch not published, old data stays.
- Product level is permanently incomplete (SB); the coverage table must be shown or users will under-count spend.

## 明确不做
- No AI/LLM in collection, transform or reconciliation.
- No core/mart business tables for `*_trend` or `deal_page`; 045 stays the deal truth.
- No reconstruction of past settings; no stitched v2+V3 series; no auto-correction of either source from the other.
- No non-Amazon ad sites (116 others), no MCP write/ad-operation tools, no `tools/call` outside the 18-tool whitelist.
- No pruning of raw snapshots before the user approves retention; no cron enablement before the standard audit; no .NET/frontend pages this round.
