# 系统报告 Harness 修复：最小 Agent 发布（2026-11-23）

## 当前结果
- 新授权：用户明确允许最小Agent云端发布＋最多2个新增Luna付费根；第2个仅用于定位并修复明确缺陷后的复验。不自动换模型，不改全局设置，不重传/续期原资料。旧#9/#10额度不复用。
- `workflow-20261123T075430Z` 01–05已通过，07:57:50Z正式验证完成；随后#11技术生成成功但语义审核失败。本版已被[逐主题审核修复版](../workflow-20261123T083436Z/RESULT.md)替代；不重放本批发布。

## 发布与保全
- 只两个生产文件：`agent/src/pi-runtime.mjs`、`agent/src/workflow-model.mjs`；精确hash见本批manifest和[源码安全收据](../../../diagnostics/WORKFLOW-REPORT-20261123-HARNESS-REPAIR.json)。Agent-only白名单仅新增必要pi-runtime，不放宽其他资源。
- 差量30,756字节，SHA256 `4947c39d6214a8e0f53f7b2ede8c1ffb359004c83c0fa9be7ca03e62453d1bc9`，实际包为两模块＋manifest，前端/private/tests/deps上传0，秘密扫描及独立解包通过。
- 候选保全261其他公共文件、15,372依赖布局项/锁，Linux语法和导入通过。124私有文件、revision9/2渠道/13普通会话、云端前端/API/Web/三容器保全。
- 15:57:29 CST仅Agent重启，API仍原purchase-api cwd且未重启；未触发回退、无数据/配置回滚。
- 05验证两模块、4正式Host静态资源、匿名工作流401及受限Python/报告模块；发布模型/业务/采集调用0。

## 修复/离线边界
- 空对象/来源覆盖保护＋字段绑定原生data＋SDK前置拒收安全工作单与无进展回接；原Python/方法hash及普通聊天保持。
- 受影响62项离线检查已通过，执行口径59＋修正合成原文空格预期后定点3；双协议逐块13章/54源/双主题/108发现、同根修正/续办与独立矩阵/TSV验证，详见[根因§9](../../../diagnostics/WORKFLOW-REPORT-20261123-ROOT-CAUSE.md)。不等于真实模型语义验收。

## 新真实验收
- [本次操作边界](./06-luna-acceptance.txt)。启动前重新核对任务空闲/原3输入有效与Luna选择，Start仅一次，未知响应先GET。
- #11 `29c8cdab-c2ad-49bb-a224-7ae83f66f7a6`，08:00:44.843Z→08:16:33.603Z，948.760秒，52请求/5次全检/1次timeout恢复；一次Start202、Settings PUT0，Luna/auto16384/272000/global三限null保持。
- 实际13章44行、54来源三种审核、108原字段、218引文出现/45唯一引文、MD53770B/HTML75172B/四TSV，1787项技术检查通过；但54条均只交1个finding，S11/M32多主题漏标和导语不能支撑具体论断已确认。语义不合格，不改其completed历史。HTML沙箱已挂载，但两次截图超时，视觉未验。详见[#11安全证据](../../../diagnostics/WORKFLOW-REPORT-20261123-LUNA-29c8cdab.json)。
- 新预算第1/2根用于#11；修复明确缺陷后，最后1根#12已在上述新发布版受理，预算另在新RESULT记录。
