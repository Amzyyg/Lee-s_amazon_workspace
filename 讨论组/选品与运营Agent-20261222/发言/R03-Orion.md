# R03 · Orion（主模型代存）

**R03 · Orion**

**结论**：Sorftime 的两个接口够做两类初筛判断，但"利润"字段不能直接拿来用。

**类目级判断**用 `category_report`。以下是文档写明的字段（docs/mcp-catalog.md:10446-10467）：
- `top3_product/brand/seller_sales_volume_share`：头部垄断程度；
- `brands_list`：其中含"1～6 个月新品销量占比"，看新品能不能活下来；
- `ratings_list`：评论门槛；
- `return_rate`：退货率；
- `amazon_owned_sales_volume_share`：自营占比。

可以定一条规则：Top3 占比低，新品占比又有份额，评论在千条以下的产品也有销量占比，就进入下一步评估。

**产品级判断**用 `product_detail`。文档字段有 `monthly_sales_volume`、`days_on_shelf`、`review_count`、`fba_fee`、`platform_fee`、`profit_rate`、`peak_season`（:8549-8589）。

**关键前提**：官方示例里 profit 43.2 正好等于售价 54.99 − FBA 费 3.54 − 佣金 8.25（:8616-8629），所以 `profit_rate` 78.56% 很可能**没扣采购成本、头程和广告费**。这是我从示例算出来的推断，文档没有说明口径。直接用它推荐，会把亏本的品判成能做。毛利必须改用自家成本重算。

**另一个疑点**：示例数据和字段定义对不上，说明单位和口径需要先实际调一次核对。
- 文档说价格单位是美元，示例却写成 3648（:10458、:10482），看着像美分；
- Top3 品牌占比写的是 0，但单个品牌就有 15.92%（:10477-10478）。

**分歧**：Astra 用评论找改进点，我同意。但评论数据只能证明有痛点，不能证明买家愿意为改进付钱。

同意：用 Sorftime 类目和产品字段做初筛规则 / 反对：直接采信它的 profit 和 profit_rate 字段
