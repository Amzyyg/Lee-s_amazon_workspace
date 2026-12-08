---
name: yfn-skill-authoring-delivery
description: 在 YFN 项目中校验、打包或交付已审阅的经营 Agent Skill 时使用，负责现有宿主格式、单包版本保护、分步云端发布与准确回读；需求讨论、方法设计和改进先用 yfn-skill-creator。讨论只读，发布按当前明确授权，不用于经营 Agent 自行写库。
---

# YFN 对话制作 Skill 与云端交付

本 Skill 指导开发助手，不是导入正式经营 Agent 的业务包。项目内本文件为可维护来源，Settings → Skills 注册副本只用于发现；项目内规则/工具更新后同步注册副本。不建立新插件、运行模型工具或另一套业务 Skill 格式。

## When to Use

- 需求讨论、经验提炼、方法设计或误判改进先进入[yfn-skill-creator](../yfn-skill-creator/SKILL.md)，不要只按交付清单生成内容。
- 方法已确认，用户要求本地校验、候选打包或继续正式交付。
- 用户明确要求把目标 Skill 上传云端、发布正式使用，或反馈一个需要复现/改进的 Skill 问题。
- 新窗口续接上述工作时，不能只靠前一窗口记忆。

不用于：普通经营问答、自动学习/发版、全库迁移、任意脚本执行、部署整个应用，或在没有授权时读取云端/付费模型。用户只想讨论时不写任何包。云端才是正式环境，但本地制作许可不自动延伸为云端操作许可。

## Procedure

### 1. 确认根目录与当前范围

用 PI `read` 读取项目根 `项目要求.md`、`agent/AGENTS.md`、`agent/README.md`、`docs/agent/PROGRESS.md` 当前相关阶段，以及 `docs/agent/SKILL-AUTHORING-DELIVERY.md`。普通只读讨论不通读状态；实施才读简短当前摘要。路径不确定用 `glob`，搜索限定相关模块，不扫描 private、node_modules、构建产物或全历史。

项目内流程文档是命令和参数的唯一说明，包格式以 `docs/agent/SKILL-CENTRIC-API.md` 为准。不要依据旧文章改为 YAML 机器配置：业务包的机器字段只在 `skill.json`，业务 `SKILL.md` 采用固定七段正文；本开发助手 Skill 的 frontmatter 不代表业务包格式。

### 2. 讨论与独立协作

创作方法以[yfn-skill-creator](../yfn-skill-creator/SKILL.md)为准：已有经验与不完整方案都应检查依据、反例和替代解释，提出有价值的不同见解与验证办法；不迎合、不强造异议，不重复六问。

默认路线 A 由当前助手完成，用户说“头脑风暴”时走路线 B（见[多Agent协作规则](../../../多Agent协作规则.md)）；资料与数据派 Flash / Luna，英文通信。Skill 草稿与交付 0 模型审计，只靠 validate 与读回核对；用户点名时才加 1 次只读审查。当前助手负责最终写入与验证，同一路径一个写者。用户采纳、多人同意和模型 completed 都不是业务正确性证明。

创作可以多轮讨论，不强制固定问卷。确认“制作”后才执行下一步。修改已有包需要知道稳定 ID、准确基线和云端是否有网页未发布编辑；未知时不能凭旧本地覆盖。云端读取也需要本次范围授权。

### 3. 本地制作（实际命令，项目根 Windows PowerShell）

```powershell
node .\agent\scripts\skill-workflow.mjs init --source .\agent\skill-sources\my-skill --id my-skill --title '我的 Skill'
node .\agent\scripts\skill-workflow.mjs validate --source .\agent\skill-sources\my-skill
```

用 `edit` / `write` 完成：

- `package/SKILL.md` 固定七段：能力目标、适用与不适用场景、所需输入与前置条件、执行方法、资源导航、输出要求、限制与缺数处理。
- `package/skill.json` 保存 description/triggers/access/collaborators/guides/requiresExecution，不复制发布/管理版本。
- 固定 references/sops/diagrams/scripts，空目录保留；脚本只存不跑，不靠改目录绕开限制。
- `BRIEF.md` 记录已讨论目标，`authoring.json` 写明确方法权威。包内规则或原稿→生成选择一种，不独立维护两份；原始完整 SOP 不删分支。
- `review.json` 诚实填写审阅 checks、典型用例、反例/缺数、已知限制和实际 trials。status=approved 表示人工已审阅，不是模型测试通过。没运行就空 trials，不能虚构评分。

不要调用旧文字 Skill 导入脚本写真实 private，不把 `agent/resources/skills/*` 旧 schema1 样板当作新模板，不自动迁移旧数据。本地源包不放秘密/原始业务实数。原始私有证据放项目 private，案例脱敏。

`validate` 使用临时 SkillPackageStore 的真实 save→publish→export→独立存储 reimport，不写真实库、不联网。必要时补原文哈希、分段可重组和 Pi 假供应商检查；少量真实模型用例需明确预算，不把大规模 benchmark 设为所有 Skill 的门槛。

### 4. 冻结已审阅候选

检查源包与方法、用例确实匹配，在用户确认的范围内制作候选：

```powershell
node .\agent\scripts\skill-workflow.mjs bundle --source .\agent\skill-sources\my-skill --out .\private\agent\skill-delivery\my-skill\batch-01\candidate.json
```

候选不覆盖，修改后用新批次。只有 payload 上传；BRIEF/authoring/review/实际测试日志留本地。候选含文件哈希/字节数和整包 candidateHash，不等于签名或授权。只有本地完成时明确说“未交付云端”，不能称正式可用。

### 5. 云端交付（有当前明确授权才执行）

用户“制作并交付云端正式使用”已给具体包完整授权时，不要求重复同义确认；仍每步先生成并提供无秘密 TXT，执行该单步，核对回执再下一步。按文档 stage 参数生成，例如只准备 inspect：

```powershell
node .\agent\scripts\skill-workflow.mjs stage --out .\private\agent\skill-delivery\my-skill\batch-01\01-inspect.txt inspect --connection .\private\agent\skill-delivery-connection.json --bundle .\private\agent\skill-delivery\my-skill\batch-01\candidate.json --out .\private\agent\skill-delivery\my-skill\batch-01\baseline.json --command-file .\private\agent\skill-delivery\my-skill\batch-01\01-inspect.txt
```

读取 TXT 并提供准确本地链接，执行其同参数命令。后续命令必须各自另 stage，不连成一键多步：

1. 已有包先 checkout 到新副本，保留 cloudBase，比较本地/云端/旧基线；不覆盖已有本地目录。
2. inspect 读取兼容接口、目标状态、依赖与增改删差异，形成本次基线。
3. save 只保存一个包，使用云端实际管理 version；存在未发布修改、缺少对应 cloudBase、文件删除时，先合并/审阅，再明确接受差异才加 --accept-diff。版本冲突先重新读和合并，不换 revision 强推。
4. publish 只发已核对准确草稿。已有启用包发布即可能影响后续未固定版本调用；不临时停用、不改旧任务/角色 pin、不覆盖 release。
5. enable 只允许本次新包且明确授权开启。已有停用包保持停用；若要开启，按原管理入口和当前明确意图另行处理。
6. verify 回读准确发布内容、filesHash、版本、enabled 及 Skills 总开关；报告具体权限/角色匹配和真实模型选用仍独立。

连接文件只放项目 private，秘密不进命令/对话/产物。只接受有效 HTTPS 或明确受保护回环隧道，protectedLoopback:true 不是实际 SSH 身份证明，仍核对隧道和主机。不得为方便改内部服务暴露范围，也不复用本地配置猜生产凭据。CLI 不登录、不自动读 runtime Key 或建隧道，不在本轮顺手改 TLS/网关。

请求超时或结果未知时先 reconcile，仅 GET 核对；同一回执不重试 save/publish/enable。确认未提交也需保留原回执、新 inspect、新批次。回退是恢复旧内容为新版本，不回滚 private 整库或改历史。

### 6. 收尾与后续迭代

保持本地可维护源包、准确候选与云端回执对应关系；正式版本和运行状态以云端资产库为准。网页修改进入同一 ID/version 链，不做自动双向同步。下次迭代先取回最新草稿比较，再修改；用户纠正可形成候选回归用例，但不自动学习/发布。

按风险运行直接相关测试，不重跑工作台全站。结果只在 `docs/agent/PROGRESS.md` 维护，结构变动更新两张地图，全局交接仅摘要链接。没有发生云端动作不得写已上线。

## Pitfalls

- 本地源包做好≠云端可用，HTTP 200/字节一致≠真实业务质量。
- 新包首次发布不启用；已有启用包新版发布就有生效影响，不能称仅上传。
- 管理 version、draftVersion、publishedVersion、方法版本不能混用；导出对象不原样 POST，工具只构造白名单 payload。
- 文件集合保存会删除遗漏文件；网页已有编辑和 stale revision 不能被旧本地覆盖。
- 保存、发布、启用不是幂等操作，未知提交先核对，不能靠重试“修复”。
- `normalCatalogEligible` 只是启用/总开关/可运行的合取，不保证角色白名单、权限、候选或真实模型选用。
- CLI case 定义和人工 approved 不是自动测试结果；不造 pass_rate、Token 或“质量分”。
- 本 Skill 是开发助手流程，不给正式经营 Agent 发布、文件、Shell、SQL、任意网络、脚本或业务写权限。

## Verification

```powershell
node --test .\agent\tests\skill-workflow.test.mjs .\agent\tests\skill-centric.test.mjs
npm.cmd --prefix .\agent run check
```

只用临时存储、假传输及临时回环 HTTP。覆盖固定格式/保全、完整单包交付、鉴权、状态保留、旧版本、并发、未发布修改/删除保护、内容哈希、unknown 只读恢复和 TXT 一致性。无经营/付费/正式云端调用。云端真正交付需另有实际回执，最终明确未验项和真实阻塞。
