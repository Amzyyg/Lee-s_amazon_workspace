---
name: amz-asin-analysis
description: 复盘单一账号、站点、子 ASIN 的昨日经营，判断销量、利润、库存消耗和补货接力，逐层核对广告。Trigger on yesterday ASIN review, sales and profit diagnosis, stock coverage, and ASIN advertising review. 只用内部 mart 或同粒度导出，交付同源完整文字与 HTML；不做竞品、外部调查、改广告或写库。
---

# 单 ASIN 昨日经营复盘

适用于每天决定是否处理单个子 ASIN。NOT for：竞品、排行、外部研究、跨账号汇总、父 ASIN 扩展、广告/定价/库存操作及发起采集。

1. 确认账号、站点、子 ASIN、D、经营季节；D 缺省为北京时间昨日。确认输出工作目录在安装包之外。仅在当前明确许可和只读连接条件就绪时运行 `fetch_mart.py`。否则用既有 bundle 或明细文件。见 references/data-contract.md 和 references/mart-sql-pack.md。
2. 用 `scripts/engine.py` 计算 `facts.json`。读取当日覆盖、结论和行动门槛，再读四层广告和库存接力。不得自行填补缺数、重算金额、转化率或改变门槛。按 references/workflow-rules.md 判断；缺 D 只建议核对日报，不判核心经营。不把不同广告粒度加总。
3. 按 references/deliverable-one-pager.md 生成 `judgment.json`。复制 `business_lines` 的状态和结论；没有支持的调整就不要加动作。建议限于事实和复看条件，永不执行。无已验证库存接力不承诺扩预算；不得在其他动作藏入扩预算措辞。
4. 运行 `scripts/render_one_pager.py`，把同一次校验的完整 Markdown 和 HTML 交给使用者。确认顶部操作、四块明细、时间和缺值一致，不运行浏览器或对外发布，除非另有明确许可。
