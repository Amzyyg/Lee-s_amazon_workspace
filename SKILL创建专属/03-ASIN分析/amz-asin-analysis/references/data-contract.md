# 内部数据与文件入口

主键固定为账号、站点、子 ASIN，前后空白裁掉，ASIN 统一大写；业务日 D 默认为北京时间昨日。明细窗口 D-35 至 D。库存、店铺和挂牌是实际发布时间的快照，不代替历史时点。

引擎二选一：使用 2.0.0 mart bundle，或提供明确的 ASIN 销售导出与按需文件。CSV 必须有表头，UTF-8/BOM 均可；JSON 为对象数组或含 rows 的对象。文件模式缺少账号列时才使用命令行账号，已有不一致值报错。仅在确定是 072 salesAnalysis ASIN 导出时使用未标明来源的旧文件；旧文件缺少的接口/来源/维度会固定为该口径，其他维度不汇总。未给可选文件与文件内容为空分别表达；显式但读不出的文件报错。

销售覆盖优先由已投影的 072/asin 批次与日期确认。只有文件模式不提供覆盖时使用显式存在的销售行；已提供空覆盖文件不会退回该规则。已投影的无行日只确认销量/订单为零。金额单币，不换算；空值与有效零分开。广告成本同一行同币种时才接受 ad_spend 作为 cost 的缺失替代，双方不同即报错。

重传用 batch_id、page_no、row_no 去重，库存和流水使用 ordinal。促销按账号、站点、类型、事件、批次、页、商品序号。明细与广告日报优先按物理行身份关联；不齐全的导出严格采用 source_account、market_id、business_date、ad_type、report_kind、campaign_id、group_id、source_id、target_id、keyword_id、match_type、keyword_text、expression、search_term、placement、asin、msku 的自然键。冲突或多义不选择任一行。区域销量只有单位数量，不进入本站金额。

可另给 relay-plan 数组：每笔需 plan_id、source_account、asin、region、quantity、available_date、source_bucket、confirmed，国内仓记录还需 warehouse_id。source_bucket 可为 fba_inbound、fc_transfer、domestic_available、domestic_po、domestic_purchase；不得超过原桶、重复拨用或用未证实的库存覆盖。两处同时提供计划时必须一致。

可附物理批次 `lot_id`（非空字符串，区分大小写）、`disjoint_confirmed`、`split_delivery`（仅 JSON 布尔，缺省为 false）。分批到货必须同一库存桶、仓库或物理池、目的区，且逐笔日期不同；累计检查余额。计划 ID 不是物理批次。对于 FBA 在途/调拨、国内 PO/采购，仅双方均有不同物理批次且明确确认互不重叠时才可合并。缺少信息仍可单独使用，在报告中保留重叠未核实的记录。

recent-actions 为数组，每笔含 action_date、action_type、description、executed，可附 campaign_id、group_id、target_id、keyword_id、search_term、review_after；人工未执行的建议不启动观察期。业务日期最多接受 D+1 的已知动作。
