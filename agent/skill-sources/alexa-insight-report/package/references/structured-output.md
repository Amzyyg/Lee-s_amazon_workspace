# report：按原方法写 analysis.json，再运行原固定脚本

完整阅读随请求提供的 prepared.json 和已绑定题集。question/answer 保留原字符串，不是段号数组。review.md 是同一问答的阅读副本，需要回查时用 workflow_read；不能用摘要替代全文。

## 文件式执行

1. 依照 Skill、洞察SOP和报告结构完成完整分析，自行安排分析、写入与修正的顺序。宿主不分配下一章或下一来源，也不代填任何语义标签。
2. 用 `workflow_write({path:"analysis.json",data:{title:"报告题目",data_state:"ready"},mode:"set"})` 提交原生分析对象；宿主负责JSON编码。set只更新明确给出的字段、保留其他字段；数组可分批append完整条目，例如 `data:{record_reviews:[{source_id:"M01",status:"used",note_zh:"实际审核说明"}]}`。例子只是结构，不是实际判定。每次data紧凑序列化后最多64000字符、整份2MiB，不传content或字符串化JSON。
3. 用 `workflow_read({path:"analysis.json",offset:0,count:16000})` 回读。局部数组修正用 `workflow_edit({path:"analysis.json",data:{record_reviews:[{source_id:"M01",status:"used",note_zh:"修正后的实际说明"}]},index:0,deleteCount:1})`；替换第0项且保留其余条目及其他字段，index须按当前文件核对，不是序号或source_id。标量或完整字段修正用write/set。
4. 可用 `workflow_run({action:"check"})` 调用原固定校验。失败时按安全错误位置修改同一文件，再校验；不得删除原有质量要求、改输入或编造证据以过关。
5. 最后用 `workflow_run({action:"finish"})` 校验并实际生成文件。只有 `completed:true` 和实际输出清单才代表生成成功；写入成功、check通过或聊天总结均不是成果。

只有 analysis.json 可写，输入不可改，无任意文件系统、Shell、SQL或网络权限。没有固定修正次数；本次运行预算、停止、资料期限、容量及重复无进展保护仍有效。

## analysis.json 必需部分

- `title`：简体中文报告题目。
- `data_state`：`"ready"` 或 `"insufficient"`。审核后至少一个usable才为ready。
- `insufficient_reason`：无可用答案时给有依据的原因。
- `conclusions`：对象数组，每项 `{text,evidence}`。ready至少一条有证据结论；insufficient必须为空。
- `sections`：下面顺序的十三项。每项 `{id,columns:string[],rows:object[]}`；每行 `{cells:string[],evidence}`，cells长度等于columns。该维度确无证据时 `rows:[]` 并写具体 `absence_note`；不能借缺数略过已有证据。insufficient时全部rows为空。
- `record_reviews`：全部prepared.records恰好一次，每项 `{source_id,status,note_zh}`；status为used/context/unreliable/empty/duplicate，重复和空答案与来源一致。
- `qa_catalog`、`qa_assignments`、`issue_catalog`、`issue_reviews`：按下文覆盖全部记录，不只覆盖被引用记录。

sections顺序：`profile,positioning,market,audiences,scenarios,comparison,gaps,business,decisions,actions,keywords,opportunities,contradictions`。分别为QA派生画像、自身定位、市场关注、人群、场景、替代对照、差距、商业选择、买家选择、行动、关键词、类目机会、矛盾。

证据只使用原脚本格式 `{source_id,field:"question"|"answer",quote}`。quote须为对应原字段4–600个Unicode字符的连续原文，保留空格、标点与词尾；不能改写、拼接、删除原文里的表情。需要避开报告禁用符号时另选直接支持论断的连续短摘。精确存在不等于支持主题、对象或立场，须由模型判断。资料ID不是经营evidenceId。

keywords行另有 `keyword:{term,origin:"source"|"derived",use:"candidate"|"conditional"|"exclude"}`，cells[0]=term。source词逐字出现在所引原文；derived的可见cells标明“非原文”。

## 全量审核

`qa_catalog`每项 `{id,question_zh,representative_source_id,answer_summary_zh,content_takeaway_zh,evidence}`。id为ASCII字母开头的字母数字/下划线/连字符。代表来源归入该QA；原题由程序取出。没有usable答案可evidence=[]并说明未回答。按原问题的真实意图归并，不把不同问题全压成泛化一题；不把回答偶然提到的内容当作原问题已经问过。

`qa_assignments`每项示例（仅合成结构，不是实际判定）：

```json
{"source_id":"M01","answer_quality":"usable","quality_note_zh":"按本条原文审核","topic_reviews":[{"topic_id":"Q01","answer_state":"substantive","note_zh":"有对题内容，不代表参数已独立核实。"}]}
```

每个source恰好一次。answer_quality为usable/empty/error/truncated/unusable。机器初筛可据原文修正并说明理由，空答案不能usable。topic_reviews每项有topic_id/answer_state/note_zh，状态为substantive/nonanswer/uncertain/empty/error；复合问题逐主题分别判断，不用一个已答覆盖全部子问题。重复记录与原记录质量/主题一致；truncated/unusable不得substantive。

`issue_catalog`每项 `{id,name_zh,definition_zh}`，按实际品类定义关注点及纳入/排除边界。

`issue_reviews`每项示例（仅合成结构）：

```json
{"source_id":"M01","complete":true,"findings":[{"issue_id":"noise","subject":"page","stance":"unknown","evidence":[{"source_id":"M01","field":"answer","quote":"对应原答案中的直接精确短摘"}]}]}
```

全部source恰好一次，模型完整检查所有主题后才complete=true；空findings代表确已检查且未提及，不得默认填空表。subject为page/alternative/unclear；stance为positive/negative/conditional/unknown/conflict/neutral。每条每主题最多一项；conflict须至少两条不同的本条answer精确引文，且语义确实支持冲突。不可用回答不得有计数finding；重复审核保持一致，原脚本去重计票。

题集由宿主从人类绑定版本注入，不由模型改写question_set。缺冻结题集、严格条件不完整、只有市场或旧数据仍交探索报告；严格共同题比较不可用原因保留，不套用探索率判优劣。零记录时不造目录、审核或结论。

## 实际成果与边界

finish成功实际同源生成report.md、report.html、evidence.json、校验后的analysis.json、coverage.json及类目QA清单/提问作答矩阵/问题点提及矩阵/提及归属审计四TSV。HTML无脚本和外部资源。宿主直接保存此次脚本成果，不在模型结束后重复渲染。

失败时保留当前分析文件为invalid草稿；宿主序列化保证JSON编码有效，但业务字段或内容仍可能不完整，不能冒充正式分析。输入到期时停止并清理，副本不延长期限。原脚本的结构、精确引用和算术通过不等于主题、语义或商业结论合格，仍需模型按原Skill复核。
