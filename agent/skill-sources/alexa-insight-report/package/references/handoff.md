# 两个 Skill 的题集交接协议 v1

链路固定：选题Skill→用户确认题集→外部采集工具取得问答→洞察Skill。不是模型自动调用采集器，也不是Skill 1直接把题目交Skill 2让它编答案。已有问答可直接用洞察Skill，不要求重跑选题。

## 题集

题集身份与具体文字必须一起保存，改题、适用条件或样本范围后递增版本，重新确认，不能只换标签。同一题集的ID在本批次稳定；未确认的status为draft，实际确认后才frozen。

```json
{
  "schema_version": 1,
  "status": "draft",
  "question_set_id": "填写稳定题集ID",
  "question_set_version": "1",
  "site": "填写站点，不凭语言推断",
  "category": "填写细分类目",
  "batch_id": "填写本次采集批次",
  "context_mode": "fresh-question",
  "expected_asins": {"market": [], "own": []},
  "questions": [
    {
      "question_id": "common-01",
      "question_kind": "common",
      "origin": "top5",
      "source_cluster_id": "填写真实意图ID",
      "source_question": "逐字保留实际原题",
      "collection_question": "本次实际发给采集器的题",
      "rewrite_note": "与原题不同时说明修改；相同可为空字符串",
      "conditions": "这题适用的共同前提"
    }
  ]
}
```

这是待填写模板，不是现成采集数据。question_kind为common或supplementary；origin为top5/core/additional。核心及追加题是新拟题，source_question设null，不伪造采集来源。Top5题保留原文与source_cluster_id；原文改写只进入collection_question，不改变原问题统计。

原题含特定型号、两块电池、具体价格或“上面那个”等依赖原商品/前文的表述时，不直接批量复制。可以改成中性完整的本页问题，但要保留影响答案的条件并说明；若条件不适用于全部样本，放入supplementary，或先划分可比子组，不能把条件抹掉伪装共性。

核心题与Top5意图重合时复用已有题，在创作说明注明覆盖的核心方向，不为凑数重复提问。多个不同Top5意图不得仅为减少条数合成大复合题。每个common问题应适用于expected_asins的全部对象；自身不能同时当作市场竞品。

`context_mode`记录真实提问方式：推荐每题独立上下文fresh-question；若使用连续对话，记录threaded，并额外保留实际前序问题/顺序。两边相同模式也不自动证明上下文相同；前序或采集条件未核实时只做探索，不能假称严格对照。

## 采集工具应保留的结果字段

每条至少有ASIN、question、answer；新批次同时带：question_set_id、question_set_version、question_id、question_kind、site、category、batch_id、context_mode。所有元数据均用字符串，版本也用字符串。实际发出的question必须与collection_question一致；不要事后从答案猜题目身份。

角色由市场文件/自身文件或明确分组指定，不根据ASIN自动推断。保留空答案/报错/截断及原始定位，不能只导出成功回答后宣称全量采集。重复结果保留来源；同单元多次不同回答不挑选有利一次，明确选择一致批次并留存其他结果。

## 第二步的两层分析

1. **全部问答探索**：包含共同题和追加题。按实际来源、对象、立场分析线索；问答数量和提及率只描述这批文本，不比较为竞争强弱。
2. **共同基础题对照**：检查题集已冻结、同版本、站点/类目/批次/上下文可比，expected_asins×全部common题每个单元有且仅有一个去重后的可用回答。缺题、错误、改题、混版本或重试歧义就报告不满足，不能静默删除失败商品缩小分母。保留可读证据的定性对照，但不输出完整可比矩阵。

旧数据没有题集仍允许报告，标记“可比条件未知”，不要求重采集才能交付，也不补造元数据。所有问答均有内容不等于事实已核实；严格题目对照也不证明真实商品性能。
