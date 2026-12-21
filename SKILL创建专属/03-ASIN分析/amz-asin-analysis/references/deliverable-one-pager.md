# 双格式报告

模型读 facts.json，选择一个已算好的 scenarios 键。若 requested_stage 非空，只能选该档。按 season_signals 的月份、品类、趋势和去年同期说明理由。若与用户指定季节相冲突，保留该档并在 warning 提醒确认。距季末天数优先取 `--days-to-season-end`。只有独立依据时才在 `days_to_season_end` 写估计，再用同一输入加 `engine.py --judgment judgment.json --overwrite` 重算事实。没有依据时省略该字段。conclusion、season_reason、warning 只写中文原因与结论，不写金额、数字或新建议。

```json
{"scope":{"source_account":"demo","market_id":"TEST","asin":"DEMOCHILD","as_of":"2031-04-15"},"stage":"off_season","conclusion":"销量处于平时范围","season_reason":"近期订单平稳，按平季守盘","days_to_season_end":40,"warning":""}
```

必须复制 facts.scope。脚本统一输出十四节：顶部口径和动作、核心指标、每日明细、库存、销量、利润退款保本、广告树、投放词对照、搜索词跨位置、掉单拆解、好词未投放与候选、促销时间线、退货原因与词、拿不到的数据。HTML 可折叠；Markdown 提供完整表格。每节注明数据截至日。动作按紧急程度、预计每日欧元排序，前五项加星。只在销量正常、没有动作且库存健康时用两行顶部。
