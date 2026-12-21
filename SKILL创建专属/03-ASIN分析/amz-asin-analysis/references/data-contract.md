# 输入契约

运行身份由 source_account、market_id、asin、as_of 确定。bundle 版本 3.0.0；旧 2.0.0 缺少新增数据源时按拿不到展示。表值为行对象数组，table_status 的 state 为 available 或 unavailable，后者需给出 reason，行数组为空。业务日期为 YYYY-MM-DD。

| 数据 | 必需粒度与字段 |
|---|---|
| sales | 账号、站点、子 ASIN、business_date。interface_code=072、source_key=salesAnalysis、dimension=asin。orders、units、sales、net_profit、ad_spend、refund_amount、impressions、clicks、ad_orders、currency；负数退款和广告费已计入净利。 |
| coverage | 账户级 072 / asin 日覆盖，market_id 为空，scope_key 不含市场或 ASIN。实际加载以 COALESCE(projected_rows, row_count) > 0 为准。 |
| market_sales_days | 指定市场有任意 ASIN 销售行的日期，从同口径事实表取。账户当天加载成功且本站有销售行时，本 ASIN 未出现则销售表指标均置零。覆盖历史前只按本 ASIN 销售行推断。覆盖期内无有效账户覆盖，或无法确认本站有销售行时，保持缺失。 |
| ad_daily / ad_details | SP、SB、SD 分开。仅 product 行关联 ASIN，完整商品行识别共用活动。关键词或定位 ID 连接搜索词。日期、活动、广告组、词、匹配方式、位置和币种保留。详情补 serving_status、state 和 bid_adjustment。 |
| regional_sales / shops | 同账号同共享仓各站的日订单；warehouse_id 映射供给池。其他站点金额不纳入报告。 |
| inventory / domestic / ledger | FBA 可售、在途、库龄，国内可用，报告日可售结余。当前库存必须与复盘日相符。按站点对应的供给池计算。 |
| parent_sales | 本站对应父体的所有子款，按本站币种筛选，保留 parent_asin、币种、订单、净利、广告费和退款金额。父体字段允许逗号列表。 |
| promotions / returns / reviews | 促销种类、状态、起止日；退货日期、原订单月、数量和原因；子 ASIN 低星差评日期与数量。 |
| rates / prior_year / store_targets | 月汇率、去年同期平均订单、店内其他活动中的词和匹配方式。 |

统计区间覆盖 D 和之前九十天。单词判断到 D−3，近三天可显示状态、流量和花费。缺字段保持空值。混合或未知币种不计算金额。SEK、PLN 换算欧元采用当月本币汇率除以欧元汇率（方向为推断）。
