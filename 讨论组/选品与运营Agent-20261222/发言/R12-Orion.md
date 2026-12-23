# R12 · Orion（主模型代存）

**R12 · Orion**

**结论**：提出三组组合，每组都会改变一个具体的选品决定。

1. **价格带 × 分档评论**：判断"贵的款有没有解决痛点"。
   - 做法：在 `category_trend` 的 price 档位里，每档取几个代表父体，用 `asin_review_list` 统计 1～3 星评论里"续航"类问题的提及率。
   - 比较单位：每个父体的"提及条数 / 抽样评论数"。
   - 证伪：如果高价档的提及率明显更低，说明加钱就能解决，这里没有空档。
   - 陷阱：各父体评论的起止日期（coverageStartDate 到 coverageEndDate）不一致时不能直接比。

2. **搜索季节 × 销量季节**：判断什么时候备货和上新。
   - 做法：`category_demand_trend` 的 `searches` 和 `category_report_detail` 的 `monthlyList[].totalSales`，按 yyyyMM 逐月对齐。
   - 比较单位：每条曲线除以它自己 12 个月的均值，得到月度指数（无单位）。
   - 陷阱：Top10 词里可能混有品牌词；头部样本的商品每月都在换。

3. **裸机 × 带电池套装**：电动工具特有，判断首单带不带电池。
   - 做法：在同一个父体内，用 `asin_detail` 的 `variationList[].attribute` 区分两个规格，再用 `asin_sales_trend` 的 `childSales` 比较。
   - 比较单位：同一父体内两个子体的月销量。
   - 陷阱：`childSales` 来自搜索页"X+ bought"的快照，缺失时要记为未知，不能当零。

同意：用组合判断定价、时机和是否带电池 / 反对：跨父体直接比评论绝对数
