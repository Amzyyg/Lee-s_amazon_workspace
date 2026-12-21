# 对话制作 Skill 与云端单包交付

> **12-16 起云端交付暂停。** 旧 Agent（5091）本地退役，原交付链一并删除：CLI `agent/scripts/skill-workflow.mjs`、源目录 `agent/skill-sources/`、宿主存储 SkillPackageStore 及其测试；现在的经营 Agent 不加载 Skill。用户已决定不恢复旧工具，等新 Agent 建好自己的 Skill 库后重写第 3–5 节。修改前原文见 `tmp/清理备份-20261216/批次2b-Skill交付引用-修改前.zip`。

## 1. 产品定位与授权

用户主要在开发协作对话中提出、讨论、纠正和验收 Skill，开发助手负责整理本地源包和检查；云端交付恢复前只做到本地草稿。**本地是开发环境，云端是正式运行环境**。

开发助手以目录型[yfn-skill-creator](./skills/yfn-skill-creator/SKILL.md)负责需求引导、独立判断、方法设计、写作与案例迭代；[yfn-skill-authoring-delivery](./skills/yfn-skill-authoring-delivery/SKILL.md)原负责校验、候选及云端单包交付，现在只说明暂停。二者不是给经营 Agent 导入的业务包，也不是 PI 插件；不改变 Pi SDK、业务权限或网页。

- “讨论”只读；“整理成 Skill”允许本地制作，不自然包含云端或付费调用。
- “制作并交付云端正式使用”包含该目标包的云端保存、发布及明确的可用状态处置，但不包含修改整个应用、搬迁 private、付费质量测试或新增工具权限。
- 有当前完整交付授权，不重复索要同义许可；仍遵守项目服务器每步先提供本地无秘密 TXT、执行、核对回执再推进。
- 最终汇报分开：本地候选完成、格式与保全检查、云端准确版本及可用条件、真实模型选用、经营质量。不能把任意前一项当成后一项。

原实现进度见 [PROGRESS.md](./PROGRESS.md)，原包格式见 [SKILL-CENTRIC-API.md](./SKILL-CENTRIC-API.md)；二者是旧 Agent 文档，只供新 Skill 库参考。本说明不是新的云端操作授权。

## 2. 创作分工

1. 按创建器从已有材料提取六维信息，只追问关键缺口。无论成熟经验还是不完整方案，都提出有依据的判断、不同见解、替代方案及验证办法；不只复述迎合，也不为反对而反对。保全原稿，用户确认变更后才改规则；用户保留未经验证的经验时记录选择、边界与待验项。
2. 按 [AGENTS.md](../../AGENTS.md)：默认路线 A，由当前模型与用户讨论定稿并撰写 Skill 正文（方法与文字属于讨论产出）；用户说“头脑风暴”时走路线 B。所需数据与现有 Skill 内容：小的当前模型自己看，大范围的派 Flash 收集（Flash 用不了换 Luna），英文通信。Skill 草稿与本地迭代 **0 模型审计**，只做人工 `review.json` 声明；用户点名时才加 1 次只读审查。同一路径一个写者，当前模型对最终内容与验证负责；不伪称模型参与或擅自替换模型。
3. 讨论定稿后才制作。草稿沿用 schema2、七段正文、`skill.json` 唯一机器配置，不套用旧 schema1 样板或新增 frontmatter 配置源。
4. 明确一个方法权威来源：包内 SOP，或者外部原稿→生成副本；MMD 和文字不独立维护相同规则。长原稿不为长度、UI 或目录重整删分支；需要时逐字节或可重组核对。
5. 保留反例、适用条件和未核实经验；一次回答、多人同意、点赞、用户采纳均不是方法实证。

## 3. 本地源（草稿结构）

源目录位置由用户指定，新 Skill 库建好前没有固定目录：

```text
<源目录>/<id>/
├─ authoring.json       制作元信息、方法权威
├─ BRIEF.md             讨论确认的目标和验收
├─ review.json          人工审阅声明、案例、已执行试用
└─ package/             唯一运行包内容
   ├─ SKILL.md          固定七段
   ├─ skill.json        唯一机器配置
   ├─ references/
   ├─ sops/
   ├─ diagrams/
   └─ scripts/          只存不执行
```

- `authoring.json` 不是第二份运行配置，不记录手写发布版本。
- `review.json` 的 approved 是人工声明，不是模型评测结果。checks 六项分别检查方法来源、输入输出、反例、触发职责、权限、资料与隐私。`cases` 至少一条，包含 `name/input/expected/kind`，kind 为 positive/negative/missing-data；复杂包通常补正反例与缺数例，简单包不强制大量用例。
- `knownLimits` 记录缺口，`trials` 只记录实际执行的试用与证据，没运行就保持空数组。案例定义不等于案例已通过。
- 不覆盖已有源目录，不写进 private；包须为无 BOM 的合法 UTF-8 文本，保留原字节，不自动转码。
- 包自身无秘密，源目录也不放业务实数或凭据；敏感原始证据留 private，以必要脱敏案例表达。旧交付候选与回执仍在 `private/agent/skill-delivery/`，不动。

## 4. 本地制作（暂无自动校验）

用 Edit/Write 按第 3 节写源包。原 `init`/`validate`/`bundle` 命令已删除，现在没有格式校验、临时宿主往返或候选打包。

完成必要人工审阅后，将 authoring.methodAuthority 明确为真实权威来源、review.status 设置 approved，对已审阅 checks 逐项填写 true，并记录案例、缺口和已执行试用。不得因想交付就虚勾确认。交付时说明路径、审阅状态和已知限制，并明确“未交付云端”。

## 5. 云端交付（暂停）

原来的连接方式、分步命令（checkout / inspect / save / publish / enable / verify / reconcile）和中断回退规则都依附已删除的 CLI，已移除。重写时保留这些原则：

- 每个服务器动作先给无秘密本地 TXT，执行同一命令并核对回执再推进；不把多步远程动作串成一条命令。
- 连接凭据只放 `private/`，不进命令、对话或产物；只用有效 HTTPS 或核实过主机身份的 SSH 隧道回环，不为方便把内部接口暴露公网。
- 一次只交付一个包；写入结果未知先只读核对，不重试写；网页上未发布的修改不能被旧本地覆盖，不换版本号强推。
- 已启用包发布新版即会生效，不能称“仅上传”；新包首次发布默认不启用，不改任务/角色已固定的版本。
- 恢复旧内容是把旧版本作为新草稿再发布，不覆盖历史版本或恢复整库。

## 6. 开发侧检查

```powershell
node .\docs\agent\skills\yfn-skill-creator\scripts\check.mjs
node --test .\docs\agent\skills\yfn-skill-creator\scripts\check.test.mjs
```

只检查创建器自身的文件、引用与模板结构，不校验业务包，不联网、不调用模型。不为开发侧工具重跑工作台前端或构建。
