# 固定取数语句与预期规模

一个 repeatable-read 只读事务，statement_timeout 30000 毫秒。Python 与 Node 共用同一组固定参数化查询。节点表先取商品行定位活动，再按 report_kind 分开并按日汇总，所有广告查询同时绑定账号、站点、粒度和日期。预期规模指返回行数，实际耗时由协调者在真实库核验。

| 查询键 | 来源与筛选 | 单次预期规模 |
|---|---|---|
| sales | 销售日报，本站子款、asin 维度，D−90 至 D | 每个快照/子款每日少量行 |
| shops | 同账号本站对应仓的店铺维表，按发布日期 | 每个共享站点少量行 |
| coverage | 指定账户、072、asin，按业务日，不加市场过滤 | 最多九十一日 |
| market_sales_days | 指定账户与市场，从 072 ASIN 销售明细取有行的业务日，不筛 ASIN | 最多九十一日 |
| regional_sales | 同池 asin 维度、当期业务日，只取件数和单量 | 站点数 × 九十一日 × 日记录数 |
| prior_year | 同池同款 asin 维度，去年同期七天 | 每站一行 |
| parent_sales | 本站同父体及逗号列表交集、asin 维度、当期日期、本站销售币种，包含退款金额 | 子款数 × 九十一日 × 日记录数 |
| inventory、domestic | FBA 按仓与 ASIN，国内库存按 ASIN 和站点映射，发布日期限制 | 每仓每库存项少量行 |
| ledger | 本站国家、可售状态、日期、ASIN | 每日每仓少量行 |
| promotions | 本站 ASIN、活动类型有效、日期重叠 | 每活动及商品一行 |
| listings | 本站子款的商品快照、发布日期 | 每 SKU 少量行 |
| returns、reviews | 本站子款；退回日与原订单月及原因，或低星评论日 | 每日每原因/月一行，或每日一行 |
| rates | 本站映射存在、币种和会计月份 | 每币种每月一行 |
| campaign_keys | 本站子款 product，D−90 至 D | 每广告类型和活动一行 |
| ad_{粒度}_{偏移} | campaign、product、keyword、target、placement、search_keyword、search_target；偏移 0、7、…、84，各取最多七日 | 每实体 × 日期 × 币种一行，共九十一条查询 |
| details_placement_{偏移} | 本站 placement，D−32 至 D，每次最多七天，先按日汇总再匹配活动 | 每活动、广告位、币种和日期一行，共五条；活动状态和出价直接来自日表 |
| history_keys、target_registry | 本站截至报告日的全部可查历史；先按 product 定位本品活动，再按 keyword 检查各种匹配方式 | 每历史活动一行、每历史词与匹配方式一行 |
| store_targets | 本站 keyword、其他活动、同词、当期日期 | 每词与匹配方式一行 |

`coverage` 保留零行数的发布记录供引擎区分。账户日只有在 `COALESCE(projected_rows, row_count) > 0` 时才视为成功加载，市场日再用 `market_sales_days` 或本品销售明细确认。覆盖历史前按本品销售明细推断。

库存和维表本身没有 report_kind 或 market_id 列，使用物理表种类、站点到仓/国家的映射和快照日期约束。退货无金额，在途无 ASIN。SQL 清单在 scripts/mart_queries.py，Node 传输镜像在 scripts/mart-query-program.json。
