# R11 · Orion（主模型代存）

**R11 · Orion**

**结论**：类目调研清单里每一项都要能对应到卖家精灵 V2 的某个字段，对不上的写"无数据"，不要靠推测补上。

**必备的硬证据**：
- **全年趋势**：`category_report_detail` 设成近 24 个月，看 `monthlyList[].totalSales` 和 `weightedAvgPrice`（docs/mcp-catalog.md:5406 起）。
- **价格带**：`category_trend` 的 `metrics=price`，看 `buckets[].label/products/salesShare`（:5713 起）。目录原文说它"基于类目头部样本"，"不代表类目全量"。
- **需求走势**：`category_demand_trend` 的 `trendList[].trendList[].searches`，近 24 个月（:5932 起）。
- **痛点**：`asin_review_list` 取 1～3 星评论，按 `skus` 分规格看（:7578 起）。

**容易夸大的一点**：`category_ai_feature_list` 的标签不能当作痛点。目录原文是"标签由商品信息归纳得出……不是消费者调研"（:6197 起）。痛点只能来自评论原文，并且要写明来自几个父体、多少条评论。

同意：清单逐项对应字段，没有数据就写无 / 反对：把 AI 画像标签当痛点
