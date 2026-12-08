# 从 facts 到同源报告

准备一个 judgment.json（UTF-8），以下示例把 facts 的身份与两句结论原样传入；数组和对象为空是无附加建议的一种有效判断，不应在缺数时编造建议：

~~~python
from pathlib import Path
import json
work = Path('../review')
facts = json.loads((work / 'facts.json').read_text(encoding='utf-8'))
keys = ('source_account','market_id','asin','as_of')
judgment = dict(schema_version='2.0.0', scope={k: facts['meta'][k] for k in keys},
                status=facts['business_lines'][0], core_conclusion=facts['business_lines'][1],
                actions=[], factor_comments={})
with (work / 'judgment.json').open('x', encoding='utf-8') as file:
    json.dump(judgment, file, ensure_ascii=False, indent=2)
~~~

动作条目包含 kind、target、reason_code、comment、review_after；target 是 {type,key}，可指 asin、campaign、target 或 search_term（ASIN 直接用 ASIN，广告用事实对象的 key）。对照 [渲染代码](../scripts/render_one_pager.py) 中的 ACTIONS、REASONS、REVIEWS、EXPLANATIONS，选准确的理由说明和复看条件，或填不早于 D 的 ISO 复看日。例：observe、asin、observe、保留下一次可比日报再复看。、下次可比日报。调整建议须满足对象身份、多日转化、观察期、保本和供给门槛；不得任意生成额外结论。factor_comments 用表键加冒号加行键，值为该表允许的说明，或 {comment,claims}，claims 精确引用事实表中的显示列和值。数据缺口才可追加固定 data_note：当日销售数据尚未到齐。

脚本在写文件前完成判断验证和双目标冲突检查。顶部保留状态、核心结论、今日操作；只有当日销售缺口才允许短说明。下方按多周期指标、销量与利润、库存与补货接力、广告四层明细展示相同单元格、行和缺失状态。缺失值显示 N/A (缺失)。HTML 直接使用 [自带模板](../assets/deliverable-one-pager.html)，宽表可横向滚动，不加载网络内容。
