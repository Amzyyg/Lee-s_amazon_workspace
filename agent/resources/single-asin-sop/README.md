# 单ASIN诊断｜完整 SOP · 本地 Agent 文字 Skill

## 目标与完整性

参考既有“昨日销量与利润｜完整SOP”的工作区文字 Skill 导入方式，新增一条独立的 **单ASIN诊断｜完整SOP**，不覆盖旧 Skill。

方法主稿：[`docs/agent/methods/单ASIN诊断SOP-讨论整合版.mmd`](../../../docs/agent/methods/单ASIN诊断SOP-讨论整合版.mmd)，当前方法版本 v0.3，25 分区、334 节点、423 连接、95 项原图映射。

- `原始流程.mmd`：主稿的逐字节快照，包含全部缩进、空行、注释、条件、公式、连线与样式。
- `SKILL.md`：短执行边界说明加 **MMD 全文**。Mermaid 块逐字符等于主稿，不是摘要，也未拆成多条 Skill。
- `manifest.json`：原稿及 Skill 的字符数、字节数、SHA-256、节点/连接/分区和非空行数。
- `import-receipt.json`：正式导入成功后才生成的本地 ID、版本、状态及保全回执；不包含密钥和配置正文。

这里是明确导入时的版本快照，不自动同步主稿，也不自动同步云端。修改主稿后需重新生成、核对并显式决定版本更新。

## 容量与权限

用户明确授权仅将本地文字 Skills 正文上限从 8000 扩为 **60000 字符**。记忆和角色仍为 8000，单消息选择数量仍为记忆5/Skills3/角色1，普通消息仍为32000。服务端创建/编辑校验、前端表单和计数保持一致；不添加工具、广告执行、SQL/Shell/文件能力或自动学习。

**AI 草稿整理入口仍保持原限制**：单段上下文/候选8000字符、组合输入24000字符。本次支持全文手动维护、保存、选择及发送，不声称该短文本AI整理入口已经能处理整份长文，也不允许为了该入口静默截断。

完整 SOP 选用后占用更多模型上下文；原有上下文预算与压缩行为仍生效，完整输入不保证模型逐项遵循。请用合适的模型上下文窗口，保留原始证据与缺口说明。

## 使用

1. 打开本地 `http://127.0.0.1:5174/agent`，刷新后进入 **Skills** 管理，显式加载列表。
2. 找到 **单ASIN诊断｜完整SOP**；准确启用状态和版本以导入回执及 [Agent唯一进度](../../../docs/agent/PROGRESS.md) 为准。
3. 在本轮消息的 Skills 选择器中显式选中。启用不等于自动选用；未选不自动注入，旧会话中的选择也不自动沿用。
4. 调查业务数据仍须宿主已有的 ASIN 范围或明确工作台只读授权。普通聊天选 Skill 不获得经营工具，单 ASIN 方法不能自动冒充全店汇总。
5. 建议先在新会话只选择这一份完整单 ASIN 方法，避免混入已选旧方法的冲突定义；是否结合其他日报 SOP 由用户明确决定。
6. 可要求：“按完整SOP核查这个ASIN，区分事实、原因假设、正向证据、反向核对与未知项，列出未覆盖分支。”没有真实读取不能写已核实，不执行文档中的人工动作。

本轮不进行真实经营案例或真实模型试跑。已有假响应测试证明全文进入实际SDK请求和消息快照，但不是模型质量、业务正确性或视觉验收。

## 可复现命令

在项目根运行：

```powershell
node --check .\agent\scripts\single-asin-sop-skill.mjs
node .\agent\scripts\single-asin-sop-skill.mjs build
node --test .\agent\tests\library.test.mjs .\agent\tests\daily-sales-profit-skill.test.mjs .\agent\tests\single-asin-sop-skill.test.mjs
node .\agent\scripts\single-asin-sop-skill.mjs verify
```

构建与离线测试不读取正式模型配置、不查询经营数据、不调用真实模型。超过60000、源文不符合原始单Flowchart或资料包不一致时明确失败，不删改规则以凑长度。

## 正式本地导入

正在运行的 Agent 使用认证的回环管理 API，不直接离线改写 `skills.json`。

1. `node .\agent\scripts\single-asin-sop-skill.mjs preflight`：验证当前Agent可读、会话空闲，私下备份Skill库及记录既有设置/会话等文件摘要；只输出检查点ID和计数，不回显密钥。
2. 经授权的代码重载仅针对本地Agent。前端/API/隧道及云端保持，不用历史PID盲停进程。
3. `node .\agent\scripts\single-asin-sop-skill.mjs import --confirm --checkpoint 检查点ID`：核对检查点、完整来源及资料保全，通过官方创建草稿再启用，随后读回全部正文与版本。
4. 比较旧版本前缀和旧Skill最新记录不变，模型/运行配置、角色、记忆、知识及会话摘要不变。所有备份留在项目 `private/agent/import-backups/`，不复制到公开资料包。

稳定来源标识为 `local-methodology:single-asin-diagnosis-complete`。同源同内容已启用时不重复创建；同源多条、不同内容、用户主动停用或同标题冲突时停止，需版本化决定。不自动重试结果未知的写入；先读回核查。

实际服务启用、导入时间、版本及检查结果只记入 [PROGRESS.md](../../../docs/agent/PROGRESS.md) 与成功回执，不把本说明当运行状态。
