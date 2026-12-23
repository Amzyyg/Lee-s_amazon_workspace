# R08 · Orion（主模型代存）

**R08 · Orion**

**结论**：四种调研入口都可以用卖家精灵的 `asin_list` 来做：
- 给类目时用 `categoryId` 锚定；
- 给产品或关键词时用 `keyword`；
- 给具体商品时用 `asins`；
- 定时跑就是在选定类目上重复同一组条件。

**例子**：调研"锂电修枝剪"。
- **防止混进别的东西**：只搜 pruning shears 会带出手动剪、替换刀片和电池。处理办法是在花园工具类目下，用 `excludeKeywords` 去掉"manual"这类词。
- **防止误删**：如果标题里写的是 electric pruner、branch cutter，按 pruning shears 搜不到。可以先用 `keyword_related_list` 扩展同义词，再用 `matchType=FUZZY` 搜。另外不要开 `categoryIdExact`，否则相邻类目里的商品会被漏掉。

**区分数据和判断**：
- 平台提供的原始数据：`title`、`nodeLabelPath`、`price`、`monthlySales`、`parent`。
- Agent 自己的判断："这款算不算锂电修枝剪"。每条都要写明理由，拿不准的单独列出来，不直接删掉。
- 同一个父体下的商品只算一次，因为 `sales` 是"父体/月度表口径"。
- `page.cursor` 最大 2000，超过的部分会被截断，需要在结果里标出来。

**最重要的问题**："锂电修枝剪"的范围由谁、按什么定？例如套装和多功能机算不算，需要用户为每个品类定一次，存下来反复用。

同意：卖家精灵一个工具覆盖四种入口，Agent 的判断要写明理由 / 反对：只靠标题词硬过滤
