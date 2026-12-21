# 覆盖差距：020 = 18127 单 vs 072 date = 27962（窗口 2026-10-01..2026-11-30，只读）
SQL `tmp/出单时间分布-20261211/gap.sql`，输出 `tmp/出单时间分布-20261211/gap-run{1,2,3}.txt`（3 次运行，17 条查询）。单账号 jijia-main。

## 1. 不是表内重复行
- `dimension='date'`：61 行 / 61 天，每天最多 1 行，多行天 = 0（run1 Q2）→ 一天一行，无重复。
- `dimension='market'`：858 行 / 61 天（每天 11-15 行），16 个 market_id；date 维度 market_id 全 NULL，scope_key 每天唯一（`{"groupByType":"date","showCurrencyType":"YUAN","viewType":"DAY"}`）。
- 各维度合计：date 27962 ｜ country 27962 ｜ market 17116 ｜ asin 17158 ｜ seller_sku 17158。27962 只出现在 date 和 country。

## 2. date 恒等于 country 之和，且比 market 大 1.4-1.7 倍
- country 每天 11-12 行（EUR 7 行 + GBP/SEK/PLN/CAD/USD），date = 当天 country 之和，61/61 天完全相等，max_diff = 0（run3 T3）。
- 同一天：11-26 country 594 / date 594 / market 337 / 020 362；逐日 date÷market = 1.39-1.68（run3 T4），全窗口 27962÷17116 = 1.634。
- 所以 27962 与 020 不可比：它是 date/country 口径，不是订单口径的 market 口径。

## 3. 改用 market 维度，差距缩到 5.4%
- 16 个 market 两侧都有行，没有“072 有、020 无”的 market；逐日 020÷072 = 1.03-1.11（run2 R6），全窗口 18127÷17116 = 1.059。
- 逐 market：49 = 3883 vs 4125（1.0623）｜48 = 3783 vs 3890（1.0283）｜52 = 2778 vs 2975（1.0709）｜26 = 953 vs 995（1.0441）｜30 = 2 vs 3。
- 020 的 `order_status`：3 = 17145，4 = 977，0 = 5；`fulfillment` 全为 AFN；`sales_channel` 全为 Amazon.* 加 Non-Amazon UK 25。977+5 = 982 ≈ 1011 单差额（占 5.4%）。

## 4. 不是件数/订单行错位，也不缺天
- 072 market units 17458，与 `mart.sale_order_items.quantity_ordered` 几乎相等：49 = 3947 vs 3954｜48 = 3868 vs 3886｜52 = 2832 vs 2831。
- 072 orders 明显小于 item 行数：49 = 3883 vs 4134 行（4125 单）；52 = 2778 vs 2984 行（2975 单）→ orders 是单量，不是件数、不是订单行。
- 61 天两侧都有数据，无“020 为 0 而 072 有单”的日期。

## 5. 一句话结论
口径不对等：65% 是拿 020 订单数去除 072 的 `dimension='date'` 合计，而该合计与 `country` 完全等同、比 072 自己的 `market` 合计大 1.63 倍；用 `dimension='market'` 比，020 覆盖 105.9%，剩余 5.4% 由 `order_status` 4/0 的订单解释。date/country 为何比 market 大，mart 层查不出（每日仅一行、无重复），需查 072 原始 payload，reader 无 raw 权限 → 这一项属“口径不明”，不是重复计数。
