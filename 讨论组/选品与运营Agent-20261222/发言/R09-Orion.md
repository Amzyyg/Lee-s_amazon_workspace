# R09 · Orion（主模型代存）

**R09 · Orion**

**结论**：判定要细到单个规格（子体），不能停在整款（父体）层面。
**例子（假设）**：同一个父体下有两个规格，`variationList[].attribute` 分别是"Style: Handheld"和"Style: with Extension Pole"，标题里写的是"Cordless Pruning Shears with Pole"。
**办法**：
- 只把带杆的那个规格算作"高枝电动修枝剪"。
- 计销量时只用子体口径：`asin_list` 的 `amzUnit`（"Amazon 公布的子体近 30 天销量"），或者 `asin_sales_trend` 的 `childSales`。
- 不能用整款口径。`parentSales` 是"父体月销量"，会把手持款的销量一起算进来；`monthlySales` 是代表变体的口径，"同一父体下的规格数据请勿相加"。
- 子体销量为空时，这一款标为"无法拆分"，单独列出来，不计入合计。

**范围问题**：手持剪如果附带可拆的延长杆，或者只是兼容延长杆，算不算"高枝"？需要用户定一次，之后一直沿用。
**依据**：卖家精灵 `asin_detail`、`asin_list`、`asin_sales_trend` 的本地目录说明（docs/mcp-catalog.md），没有实际调用过。

同意：在子体层面分类，只用子体销量计数 / 反对：拿父体销量代表高枝款
