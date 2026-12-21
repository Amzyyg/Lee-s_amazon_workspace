# amz-asin-analysis — advertising and profit decisions (Section 8)
上级索引：[amz-asin-analysis-contract.md](amz-asin-analysis-contract.md)（Section 编号对照见索引末尾的子契约表）。

## 8. Advertising and profit decision contract

### 8.1 ACOAS dual check

Display the operational **10%–20%** band and the single-ASIN clean 14-day breakeven line:

`breakeven_acoas = (sum(net_profit) + sum(ad_spend)) / sum(sales)`.

The 10–20% band alone cannot label a thin-margin ASIN healthy; <10% is not automatic permission to expand, and >20% is not proof of loss by itself. Compare actual net profit and the computed breakeven line. Pre-peak or consumption goals may justify relaxing the operational band toward the breakeven line, never bypassing stockout/cooldown/data gates. Null/zero-sales denominators give no invented breakeven percentage.

Emit `facts.advertising.operational_acoas_band = [0.10, 0.20]`, `breakeven_acoas` and deterministic `effective_acoas_ceiling`. With a valid breakeven B: if B <=0.20, use B; if B >0.20 and (`stage == 'pre_peak'` OR `inventory.consumption_triggered == true`), use B; otherwise use 0.20. Missing/undefined B yields a null ceiling, not a fabricated permission to spend. This preserves the 10–20% operational band while permitting the audited relaxation up to breakeven and respecting a lower actual breakeven line. The ceiling cannot override a false expansion gate or cooldown.

### 8.2 Association, normalization, and four-level completeness

Establish dated link tuples inside D-35..D from exact account/market rows with explicit target ASIN, using product rows as the primary association. Never open the entire marketplace when no link exists. Match campaign and placement context by `(ad_type, campaign_id)` even with null group_id. Match keyword/target/search_keyword/search_target (and normalized fallback search_term) by `(ad_type, campaign_id, group_id)` when BOTH link and row have non-null group IDs; use campaign-only matching only when at least one group ID is null. A non-null mismatching group ID must not fall through. Exclude EVERY row with a non-null ASIN different from the target. Preserve group/target/keyword/match identity and flag null-group/shared context rather than invent ASIN allocation. Query ad_details only for placement/target/keyword and enrich by the exact row/natural key in Section 3.4.

Normalize `search_keyword` and `search_target` to an analytical search-term family while retaining source kind and parent target identity. Accept fallback `search_term` exports under the same normalized family. No keyword/target/search-term report summation into campaign totals; no ad_daily + ad_details duplication. Shared-campaign/placement totals are labeled campaign context, never allocated to this ASIN as exact spend or profit without an attribution key.

Always produce all four levels, including in normal/double-up cases:

1. **Every linked campaign**: D and comparison values for impressions, clicks, spend, ad orders/sales, CTR, CPC, CVR, ACOS, budget/utilization; identify its own impression/CTR/CPC/CVR driver. If no comparable data exists, the driver is unknown, not fabricated.
2. **All in-scope targets and buyer search terms**, with 14-day spend descending (stable ties by full object identity), zero-order/high-ACOS flags, clicks/orders/sales/CVR/ACOS, sample qualification, and exact dates. No top-6/top-25 clipping.
3. **Cross-campaign same-term performance and budget-constrained good targets/campaigns**: preserve good and poor peers, match types, amounts and spend shares. Multiple campaign appearances alone do not prove self-competition; low impressions alone do not prove budget constraint. Audited candidate screen: `daily_budget > 0`, D cost/budget >0.80, complete `prev_7d` sum(cost)/sum(daily_budget) >0.70, qualified sample, and CVR not deteriorating against the own-ASIN baseline. Label `预算受限候选`, never confirmed budget exhaustion. Good-target status needs an explicit CVR/profitability comparison; ASIN ACOAS breakeven is not a target ACOS threshold. All expansion candidates remain subject to the deterministic expansion gate and object cooldown.
4. **Placement**: 搜索结果顶部 / 商品页面 / 其余位置 plus unknown source placements retained; impressions, CTR, CPC, CVR, spend, orders, ACOS, raw `bid_adjustment` and `bid_adjustment_name`, and date. Do not guess whether the adjustment uses percentage points or a multiplier.

A supplied dataset must not be silently truncated. A row/page cap reached is a completeness failure for that module, not “all campaigns checked.” Empty and unavailable sections have different concise business states.

### 8.3 Own-ASIN adaptive threshold and action cooldown

Use `mart.reporting_sales_daily` 072/asin `clicks` and `ad_orders` as the primary own-ASIN CVR source. Fall back to the exact ASIN's `reporting_ad_daily` product rows ONLY when sales ad columns are absent; never replace known zero/null values with better-looking product statistics or combine the two sources. Preserve the chosen source. Qualify a complete baseline window only when `0 < p < 1` (`ad_orders >= 1 AND ad_orders < clicks`) AND `(clicks >= 30 OR (ad_orders >= 3 AND clicks >= 15))`. Start with D-14..D-1; whenever it fails qualification, including p=0, p=1, micro-sample or incomplete data, try D-30..D-1 using the same source precedence. If neither qualifies, no finite kill/review click line is generated; rank by 14-day spend descending.

For a qualified baseline, the adaptive zero-order click line is `max(10, ceil(log(0.05)/log(1-p)))`, with no upper cap. The 95% level and floor 10 are audited technical defaults. No 25-click fallback, no 80-click cap, and no one-click line for p=1. This is a manual-review candidate threshold, never an automatic kill verdict.

With insufficient sample, rank zero-order/high-ACOS objects strictly by 14-day spend descending; no fabricated pause/negative-target verdict. Even with sufficient sample, D zero orders alone never authorizes keyword cutting. Check multi-day behavior, recent 1–3-day attribution sensitivity, cross-campaign results and cooldown before proposing an object-level change. One good peer blocks a blanket same-term kill across all campaigns.

Detect heuristic >=20% CPC/spend step-downs only with supporting observations. Testing D uses the complete D-7..D-1 baseline; testing D-1 uses D-8..D-2. CPC drop requires `tested_day_clicks >= 2` AND `preceding_7d_clicks >= 10`. Spend-only drop without qualifying CPC decline is eligible only at campaign level, or at a target with `preceding_7d_clicks >= 21`, or with observed paused state / `daily_budget` below baseline daily spend. A low-volume target's ordinary 0–1-click day alone cannot start a cooldown. Store object/date and label an inferred change as suspected observation, not an executed bid/budget change.

An executed action with `action_date <= D+1` starts the explicit cooldown; a qualifying heuristic uses its tested change date. Default `review_after = change_date + 3 days`; it remains active exactly while `D < review_after` and expires on equality. Respect a supplied valid review date; `executed=false` suggestions do not count. No repeated/opposite keyword/budget intervention during that object's cooldown; urgent inventory/peak-zero alerts remain visible.
