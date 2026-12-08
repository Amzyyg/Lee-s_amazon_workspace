# amz-asin-analysis · 2.0.0

独立 Tier 3 Skill：判断单个子 ASIN 昨日是否要动，交付一份可读的完整 Markdown 和一份单页滚动 HTML。计算与渲染用 Python 3.9+ 标准库；模型只在事实边界内选择核对项。

- [使用说明](使用说明.md)：离线起步、只读连接和 CLI。
- [运算口径](references/workflow-rules.md) · [数据接口](references/data-contract.md) · [交付模板](references/deliverable-one-pager.md) · [架构一页纸](SKILL-ONE-PAGER.html)。
- [验证](scripts/self_test.py)：运行本地合成案例，不需要网络、数据库和已安装的 PostgreSQL 客户端。

本包不自动安装依赖；连接数据库才需要已装好的受支持客户端。未提供到货日期或库存资格时不会给出安全扩预算结论。只用于内部经营分析，不执行操作。

出品署名：观己 · 无界 · Lee
