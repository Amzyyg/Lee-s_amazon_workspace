# 时区核对（真实数据，只读；窗口 2026-10-01..2026-11-30）
SQL: `tmp/出单时间分布-20261211/tz.sql`，输出 `tmp/出单时间分布-20261211/tz-run{1,2,3}.txt`（3 次运行，18 条查询）。

## 1. `time_zone` × 国家（`mart.sale_orders` join `mart.shops`）
只有 10 个店铺（全是欧洲站，无 US/JP）。`time_zone` 与该国 IANA 区一一对应，无第二个值：
UK `Europe/London` 4885（未取消 4758）｜DE `Europe/Berlin` 4562（4301）｜IT `Europe/Rome` 2978（2779）｜FR `Europe/Paris` 2784（2589）｜ES `Europe/Madrid` 2121（1995）｜BE 329｜NL 237｜SE 177｜IE 33｜PL 21。合计 18127 单（未取消 17150）。
所有 `purchase_date` 均为 19 字符 `yyyy-MM-dd HH:mm:ss`，无偏移后缀、无第二个值。

## 2. 一天内小时分布（未取消，存储钟点 0-23）
- UK（4758）：谷 03 时 17 单（0.36%），峰 15 时 343（7.2%），12-16 时平台 331-343。
- DE（4301）：谷 03 时 14 单（0.33%），峰 11 时 314（7.3%），次高 18 时 301、17 时 299。
- IT（2779）：谷 03 时 6 单（0.22%），峰 17 时 216（7.8%），次高 14 时 201。
三国都在存储钟点 02-05 谷、白天峰，形态与“当地顾客作息”一致。

## 3. 日界对照：`mart.sale_orders`（purchase_day） vs 072 `mart.reporting_sales_daily`（business_date）
- 逐日全站对照 61 天（072 `dimension='date'`，`orders` 列）：同日相关 0.962；错 1 天 0.604 / 0.582。
- 日环比变化相关：同日 0.960，错 1 天 −0.141 → 日界完全对齐，无相邻日搬移。
- 总量差：020 合计 18127，072 日维度合计 27962（比率 0.648），覆盖口径不同，但逐日峰值（10-06/07、11-19/20/27）同日出现。
- 按国家逐日不可比：072 `dimension='country'` 的 market_id/asin/sku 全为 NULL，只有 `currency`（EUR 7 行＝7 个欧元国）；per-market 的 `dimension='market'` 才有 market_id（97/97 非空），本次运行额度已用完，未跑。

## 4. 带偏移或 UTC 的列
- 订单三表（`core.sale_order_processed`、`sale_order_item_processed`、`sale_refund_order_processed`）内**不存在** timestamp 类型列，也没有名字含 zone/utc/offset/gmt/time 的列（S3：0 行）；`purchase_date` 等全是 text。
- `raw` schema 不可读：`yfn_reader` 的 `has_schema_privilege('raw','USAGE') = false`，可读 raw 表数 0 → api_020 原始 JSON 的键无法取样。
- 同族接口的时区对照（`mart.sale_refund_orders`）：`settlement_time` 恒等于 `settlement_time_market` 减该市场 UTC 偏移——DE/IT/FR/ES/NL/SE/BE/PL 有 −1h 与 −2h 两个值（后者来自 10-25 前夏令时），UK 为 −1h 与 0。样本：DE `settlement_time` 2026-12-10 12:46:45 / `settlement_time_market` 13:46:45；UK 偏移 0。即无 Market 后缀的 `settlementTime` = UTC，`settlementTimeMarket` = 市场当地时间。

## 5. 结论（每国一行）
- UK / DE / IT / FR / ES / BE / NL / SE / IE / PL：`purchase_date` 是**店铺所在市场当地壁钟时间**（由 `time_zone` 指明），不是北京、不是 UTC。
- 排除北京：若为北京时间，存储钟点的 02-05 谷对应 UK 当地 18-21、DE 当地 19-22（峰 11 时对应 DE 当地 04 时），与真实下单作息相反；实测存储钟点谷 02-05 恰是当地深夜。
- 排除 UTC（欧洲只差 1-2h，用夏令时切换做判别）：10-25 前后分段的归一化小时分布，按 0/±1/±2h 平移算总变差距离，UK 与 DE 都在 **0h 平移最小**（DE 0.054 vs ±1h 0.089/0.096；UK 0.064 vs 0.084/0.109）→ 存储钟点随当地夏令时一起变，即本地壁钟；若为 UTC，两段需 +1h 平移才对得上。
- 一致性旁证：072 是亚马逊自家报表日（市场当地日），与 `purchase_day` 同日对齐（变化相关 0.960，错 1 天 −0.141）。
- 未确认项：020 原始 JSON 里是否还有 `purchaseDateUtc`/`purchaseDateLocal` 之类的键——reader 无 raw 权限，无法取样；`time_zone` 是唯一随订单返回时区标识的字段。
