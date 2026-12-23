# R02 · Orion（主模型代存）

**R02 · Orion**

**结论**：先做"评估给定想法"，不先做"找未满足需求"。评估的输入范围是收窄的，调用次数可以事先估算，结论也能用历史成败案例回测。开放式挖需求很费额度：西柚 `find_keyword_opportunities` 按返回词数计费，每个词 10 Credits（docs/mcp-catalog.md:2811），而且挖出来的机会很难验证。

**例子**（假设）：某个老品线的相邻细分款，做不做？
- 需求：看卖家精灵 `category_demand_report`（搜索量、退货率、搜索购买比，:6071）和 `category_ai_feature_list`（人群和场景标签，:6197）。
- 竞争：看 Sorftime `category_report`（Top3 垄断占比、退货率、平均上架天数，:10425）。这份是用户提供的摘录，没有在线复核。
- 新品空间：看西柚 `get_category_new_release_opportunity_trends` 和 `get_category_price_segment_trends`（:3719、:3742）。这两个接口的 MCP 字段 schema 还没拿到，具体能返回哪些字段**未核实**。
- 痛点：看 Sorftime `product_customers_say`（:9238）。

**什么能推翻这个想法**：
- Top3 占比过高；
- 新品存活率低；
- 退货率高于我们自家这条品线；
- 落进可做价格带后，按自家成本算不出毛利；
- 不同来源对同一指标的数据矛盾，这时标"待核"，不下结论。

**待议分歧**：无新增。

同意：先做给定想法评估，用老品案例回测 / 反对：先做开放式机会挖掘
