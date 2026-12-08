# 文件式工作流与普通对话边界

## 工作流库

工作流沿用本地方法：原固定脚本prepare → 模型完整阅读与分析、写JSON文件 → 原固定脚本校验/统计/渲染。Skill负责语义方法，宿主只提供任务文件和受控执行能力，不逐章或逐来源安排分析，也不生成语义标签。

本轮工具只有：

- workflow_read：读取目录中本任务的输入/准备文件，或本轮分析文件；offset/count按字符，每页最多16000，沿nextOffset/more续读。可选pointer按RFC6901定位JSON值，如`{path:"prepared.json",pointer:"/records/11"}`读取第12条原文；数组下标从0开始，pointer≤512字符/32层，禁止原型路径。offset/count此时针对该值的JSON文本，子节点读取不计作全文覆盖，仍计入总读取额度。
- workflow_write：`{path,data,mode?:"set"|"append"|"upsert"}`，data是原生对象，不是字符串。仅写select的decisions.json或report的analysis.json；set替换明确提供的整个顶层字段，append追加完整数组条目。report局部修稿优先显式upsert：record_reviews/qa_assignments/issue_reviews按source_id，sections/qa_catalog/issue_catalog按id，仅替换明确提交的完整条目，新身份追加，其余条目及顺序保持；重复身份拒绝，不猜选、不合并嵌套findings。select不支持upsert。每次data紧凑序列化后最多64000字符，整份文件2MiB；宿主JSON.stringify负责编码。
- workflow_edit：`{path,data,index,deleteCount}`，data恰好包含一个数组字段和替换条目。index从0开始，删除deleteCount项后插入这些条目，0表示插入；超范围不改。report的set/edit若丢失已有三类来源审核或章节身份，会在落盘前整次拒绝；不要清空数组再分批重建，局部来源修正用upsert。其他条目/字段保持，标量或conclusions完整替换用set，无文本匹配、隐式身份合并或语义补全。
- workflow_run：只允许check或finish入口，不接受命令、代码或任意路径。check调用原脚本校验，不完成任务；finish在原校验通过后直接调用原脚本生成报告，返回实际文件清单。分析和内容检查按本Skill执行，宿主不另设独立复核模型、复核表或零缺陷门禁。

必需prepared.json及已绑定题集全文随请求提供，question/answer原字符串保持；review.md为同一问答的阅读副本，按需回查，不必为证明阅读而重复翻页。只有文件名/摘要时仍需读完。实际容量与所选模型上下文不足则明确停止，不做部分冒充全量。

失败回执给安全位置与原因，修改同一分析文件后在同一模型运行继续。没有固定修正次数；相同文件状态重复同一失败操作、提醒后仍无文件进展会停止。原运行预算、取消、附件期限、读写容量保留；不另开付费根、不换模型、不跨渠道自动fallback。
精确证据失败给实际path及已知sourceId/sourcePointer；先用prepared.json的sourcePointer回读，再自行选择连续原文短摘，不拼接或改写引用。参数在SDK前置拒绝时回给安全字段路径；诊断不应用任何候选修改、不回显Received arguments或原始参数。组级覆盖错误不误指最后来源。

data的具体字段与嵌套类型由工具定义，直接填写原文字符串；不要再JSON.stringify、手工拼逗号/引号或给content、old_text/new_text。宿主统一JSON编码，解码后的引号、反斜杠、换行、emoji保持原样。可分批提供业务字段，但每次写入后文件均是合法JSON；合法JSON不代表业务完整。空占位对象/错误类型/未知字段在修改前拒绝，不丢字段或填默认标签。写入回执的arrays给当前顶层数组长度，changed=false不算进展。

固定脚本只运行宿主内置的版本，不执行包内scripts、上传代码或模型代码。原Python以净化环境、固定入口、路径边界、禁网络/子进程、时限和输出限制执行；这是受限可信程序，不是通用恶意代码OS沙箱。模型没有任意文件系统、Shell、SQL、业务写入或采集权限。工作流内写分析文件不扩大普通聊天权限。

两步由用户分别明确执行，中间外部采集由用户控制。select产实际selection/TXT与题集草稿，模型不冻结；report同源产MD/HTML、分析/证据/矩阵与四TSV。绑定的人类题集由宿主注入，模型不改；严格对照资格不足仍可探索，不伪造冻结或可比性。

只有真实artifact可提供下载；脚本生成结果直接保存，不在模型结束后重复渲染。失败保存当前宿主序列化文件为invalid草稿，可能缺少业务字段，但不是破损JSON。上传、准备、草稿和成果按既有72小时规则处理，副本不续期；过期停止并清理。离开页面不取消，服务重启标中断不自动付费续跑。

脚本通过只证明其结构、出处与算术检查，不证明语义、翻译、产品能力或商业判断。按Skill检查直接证据、问题意图、对象、立场和完整性，不能把文件齐全当作内容合格。

## 普通对话

普通解释对话仅可读取本次明确提供的任务文件和安全阶段回执，没有写文件、重跑或固定脚本工具。本机路径不等于可读附件；没有工具证据不能声称已经运行或导出。

本包access=none、requiresExecution=false不授予经营权限或任意执行权限。skill_result只登记有界摘要，M01/S01等资料ID不是经营evidenceId，无真实经营证据时evidenceIds=[]、findings=[]。完整报告以工作流实际文件为准，不用短摘要替代。
