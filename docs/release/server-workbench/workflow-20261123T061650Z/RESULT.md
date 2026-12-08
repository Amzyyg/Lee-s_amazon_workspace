# 互斥引用协议修复：workflow-20261123T061650Z

## 当前结果

源码、38/38直接相关离线测试及01–05最小Agent-only发布核验通过。**本批Luna#9真实验收失败：引用缺口已越过，结论提交的data/content契约暴露新缺口；没有正式报告，不能称质量合格。**

用户确认最多2个新增付费根运行，本批第一根`54175e77-1ae2-4e61-a8fd-064d7fa55f64`在06:22:23.372Z受理，06:28:41.138Z失败，377.766秒/19模型请求，Start POST1、Settings PUT0。13章/60正文行保留，5次坏提交、0全检、无timeout/length，最后conclusions重复混传data/content而无进展停止。最后参数仅1626字节排除64000字符容量分支，字段值未保存。见[#9安全证据](../../../diagnostics/WORKFLOW-REPORT-20261123-LUNA-54175e77.json)。后续针对性原生data-only修复与最后一根验收见[新批次](../workflow-20261123T064030Z/RESULT.md)，本批失败不回写成成功。

## 实际原因与改动

用户明确允许以现有自用Pro_gpt/gpt-6-luna/auto对照；旧#8在217.552秒、12模型请求后因重复坏引用无进展失败，不是DeepSeek那次timeout。实际999字节invalid稿的首引用同时含source_id/field/quote/quote_id/part/offset/count，原文5字短摘精确但引用形式混合，已知编号分支必然拒绝位置字段。旧状态/原稿/输入不改，见[#8安全证据](../../../diagnostics/WORKFLOW-REPORT-20261123-LUNA-a32e6c37.json)及[实际截图](../../../diagnostics/WORKFLOW-REPORT-20261123-LUNA-a32e6c37.jpg)。

真实Pi SDK出站模拟与同一SDK校验器离线确认：原native和actual-wire证据schema均接受七字段混合，receiver对相同合成引用返回quoteIdMismatch。出站未把七字段全部标必填，不能编造成“SDK强制必填”；根因是声明允许、接收拒绝的契约缺口。0真实供应商调用的[旧协议复现](../../../diagnostics/WORKFLOW-REPORT-20261123-EVIDENCE-SCHEMA-BEFORE.json)保留。

只改一个生产模块`agent/src/workflow-model.mjs`：

- native章节证据明确四种互斥形式：仅quote_id、source_id/field/quote、source_id/field/part、source_id/field/part/offset/count；每分支required完整、additionalProperties=false。原文登记仅后三种，不接收伪造编号。
- 成功workflow_quote回执增加只含quote_id的items[].citation，供原样引用，避免复制整份回执；保留原matched/quote_id/来源/原文和收费/读量口径。
- 错误反馈明确未知编号应先登记、编号与位置不能混用、未用字段应省略；宿主说明和tool描述一致。绝不自动删字段、改写/清洗原话或接受不精确引文。
- 原接收器精确原文/来源/长度/null/编号隔离、安全/emoji、全量Python校验和历史兼容身份检查保持。无进展停止、容量、手动Stop、原runLimits和同一步timeout恢复不变；没有为换模型放宽质量。

方法包/版本/hash、原54条来源、题集draft与72h期限不变。Luna现有16384输出/272000上下文与DeepSeek38400/1000000不同且渠道不同，只作现有调用链对照，不宣称纯模型因果归因或100%未来可用。

## 离线验证

B19定点2/2通过；最终两组`workflow-model-receipt.test.mjs`与`workflows.test.mjs` **38/38**和生产语法通过。真实SDK native/出站schema均拒绝混合/缺项/显式null，四种合法引用均可使用；未知ID/非原文继续拒绝，原Python实际产13章、MD/HTML/4TSV。包含已有取消/到期/无进展、超时回滚和全源审核保护。未变更的独立retry13项保留上轮证据，未重复或合算为本批51项。日志：本会话scratch `workflow-evidence-contract-final-tests.log`。

## 发布与保全

- 01–05每步先提供本地TXT，成功回执后推进；原始回执在`tmp/workflow-20261123T061650Z/01-preflight.json`至`05-verify.json`。
- 包16,232字节，SHA256 `8d5933b769da17988bb47fd4fc0e4d1847157e3f7ef86d14a7cc03d4a9a2f581`。实际仅workflow-model和manifest；前端/私有/测试/依赖上传0。
- 262个未改公共文件、15,372个依赖布局条目与锁保持；本批119私有文件、配置revision9/2渠道和13普通会话保全。
- 14:18:48 CST仅Agent重启，PID1253346仅为历史回执；API2122811/Web559403及三容器身份/启动时间保持，API实际purchase-api目录未改，本机服务未操作。
- 05在06:19:10Z通过：4个正式Host静态资源、匿名工作流401、实际报告模块/资源可用。发布模型/业务/采集调用0。

## 当前真实验收边界

第9次AgentRun `d55e349b-3bcf-4ca2-b29e-9d81cd678f74`、AgentTask `0f744117-2797-4c0a-91fb-cadc70302582`；原3份输入、Luna/auto/global三限null与revision9未改。完整质量验收未到达；已有章节数量不能代替54源映射/矩阵/语义合格。原failed与草稿保留、72h期限不改。

## 回退

上一公共版本workflow-20261123T050551Z保留，含本记录已确认的旧引用契约缺口。任何回退须重新确认授权、空闲和实际进程，仅回退公共代码并重启Agent，不恢复private；本批未回退。
