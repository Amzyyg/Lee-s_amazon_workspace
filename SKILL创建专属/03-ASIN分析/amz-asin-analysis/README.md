# 单 ASIN 昨日经营复盘 · 3.0.0

面向每天查看指定子 ASIN 的运营人员。输入一个账号、一个站点和报告日，输出行动优先级、原因和可以核对的计算依据。脚本负责算数，模型负责选择季节和写结论。

- 运行入口与离线示例见 [使用说明](使用说明.md)。
- [业务规则](references/workflow-rules.md)解释平时基准、库存干预和判词口径。
- [取数清单](references/mart-sql-pack.md)列出查询范围和预期规模。[数据契约](references/data-contract.md)说明缺失、覆盖和币种。
- [流程图](SKILL-ONE-PAGER.html)及[报告契约](references/deliverable-one-pager.md)说明交付内容。

运行环境为 Python 3.9 或以上。离线运行只需要标准库。运行 `python -B scripts/self_test.py` 可用合成数据检查分析、报告、台账和快照。

出品署名：观己 · 无界 · Lee
