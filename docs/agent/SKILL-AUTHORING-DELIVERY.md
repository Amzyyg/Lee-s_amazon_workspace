# 对话制作 Skill 与云端单包交付

## 1. 产品定位与授权

用户主要在开发协作对话中提出、讨论、纠正和验收 Skill，开发助手负责整理本地源包、检查、生成交付候选，并在本次明确授权范围内交付云端。**本地是开发环境，云端是正式运行环境**。网页沿用现有管理、导入、草稿编辑、版本、发布及启停；网页 AI 创作后置，不删除现有能力。

开发助手以目录型[yfn-skill-creator](./skills/yfn-skill-creator/SKILL.md)负责需求引导、独立判断、方法设计、写作与案例迭代；`yfn-skill-authoring-delivery`负责既有校验、候选及云端单包交付。二者不是给经营 Agent 导入的业务包，也不是 PI 插件；不改变 Pi SDK、业务权限或网页。

- “讨论”只读；“整理成 Skill”允许本地制作，不自然包含云端或付费调用。
- “制作并交付云端正式使用”包含该目标包的云端保存、发布及明确的可用状态处置，但不包含修改整个应用、搬迁 private、付费质量测试或新增工具权限。
- 有当前完整交付授权，不重复索要同义许可；仍遵守项目服务器每步先提供本地无秘密 TXT、执行、核对回执再推进。
- 最终汇报分开：本地候选完成、格式与保全检查、云端准确版本及可用条件、真实模型选用、经营质量。不能把任意前一项当成后一项。

实现/检查/启用事实仅在 [PROGRESS.md](./PROGRESS.md)；包格式继续以 [SKILL-CENTRIC-API.md](./SKILL-CENTRIC-API.md) 为准。本说明不是新的云端操作授权。

## 2. 创作分工

1. 按创建器从已有材料提取六维信息，只追问关键缺口。无论成熟经验还是不完整方案，都提出有依据的判断、不同见解、替代方案及验证办法；不只复述迎合，也不为反对而反对。保全原稿，用户确认变更后才改规则；用户保留未经验证的经验时记录选择、边界与待验项。
2. 按[多Agent协作规则](../多Agent协作规则.md)：默认路线 A，由当前模型与用户讨论定稿并撰写 Skill 正文（方法与文字属于讨论产出）；用户说“头脑风暴”时走路线 B。所需数据与现有 Skill 内容派 Flash / Luna 收集，英文通信。Skill 草稿与本地迭代 **0 模型审计**，只跑下文 `validate` 与人工 `review.json` 声明；用户点名时才加 1 次只读审查。同一路径一个写者，当前模型对最终内容与验证负责；不伪称模型参与或擅自替换模型。
3. 讨论定稿后才制作。固定 schema2、七段正文、`skill.json` 唯一机器配置，不套用旧 schema1 样板或新增 frontmatter 配置源。
4. 明确一个方法权威来源：包内 SOP，或者外部原稿→生成副本；MMD 和文字不独立维护相同规则。长原稿不为长度、UI 或目录重整删分支；需要时逐字节或可重组核对。
5. 保留反例、适用条件和未核实经验；一次回答、多人同意、点赞、用户采纳均不是方法实证。

## 3. 本地源与产物

```text
agent/skill-sources/<id>/
├─ authoring.json       制作元信息、方法权威、取回时的云端基线
├─ BRIEF.md             讨论确认的目标和验收；不上传
├─ review.json          人工审阅声明、案例、已执行试用；不上传
└─ package/             唯一运行包内容
   ├─ SKILL.md          固定七段
   ├─ skill.json        唯一机器配置
   ├─ references/
   ├─ sops/
   ├─ diagrams/
   └─ scripts/          只存不执行
```

- 新工具不会自动创建任何正式业务样例或导入旧包。`agent/resources/skills/*` 为旧可选样板，不是 schema2 新建模板。
- `authoring.json` 不是第二份运行配置，不记录手写发布版本。云端管理 `version`、草稿 `draftVersion`、发布 `publishedVersion` 不同，也不直接复制本地计数。
- `review.json` 的 approved 是人工声明，不是模型评测结果。checks 六项分别检查方法来源、输入输出、反例、触发职责、权限、资料与隐私。`cases` 至少一条，包含 `name/input/expected/kind`，kind 为 positive/negative/missing-data；复杂包通常补正反例与缺数例，简单包不强制大量用例。
- `knownLimits` 记录缺口，`trials` 只记录实际执行的试用与证据，没运行就保持空数组。案例定义不等于案例已通过。
- 创建及取回拒绝覆盖已有源目录、符号链接和 private 路径；包须为无 BOM 的合法 UTF-8 文本，保留原字节，不自动转码。
- 交付候选/基线/回执默认置于项目 `private/agent/skill-delivery/<id>/<batch>/`，因为包与来源可能包含业务私有资料；工具不自动创建或读凭据。临时试验用 session scratch。需长期留存的无敏感发布摘要可放 docs，不能回显完整包/凭据。
- 包自身无秘密，源目录也不放业务实数或凭据；敏感原始证据留 private，以必要脱敏案例表达。不以忽略规则代替实际交付文件审查。

## 4. 本地制作与校验（开发助手执行）

从项目根 Windows PowerShell：

```powershell
node .\agent\scripts\skill-workflow.mjs init --source .\agent\skill-sources\my-skill --id my-skill --title '我的 Skill'
node .\agent\scripts\skill-workflow.mjs validate --source .\agent\skill-sources\my-skill
```

`init` 不覆盖已有目录，生成草稿与固定空目录。使用 Edit/Write 填写源包及创作说明。`validate` 在 session scratch（无环境变量时系统临时目录）中复用 `SkillPackageStore` 做 save→publish→export→独立存储 reimport，检查文件、格式、引用、配置及空目录往返，最后清理临时存储。不会写真实本机库、调用模型或联网。宿主的 60000 字符入口、100 文件、每文件300KB、包1.5MB上限保持。
CLI所有相对路径统一相对本项目根解析，stage将路径写成绝对路径；从其他工作目录运行仍指向同一文件。名称与来源必须是无首尾空白的规范文本，否则在打包前拒绝，避免宿主规范化导致回读不一致。


完成必要人工审阅后，将 authoring.methodAuthority 明确为真实权威来源、review.status 设置 approved，对已审阅 checks 逐项填写 true，并记录案例、缺口和已执行试用。不得因想打包就虚勾确认。再生成不可覆盖的候选：

```powershell
node .\agent\scripts\skill-workflow.mjs bundle --source .\agent\skill-sources\my-skill --out .\private\agent\skill-delivery\my-skill\batch-01\candidate.json
```

只有 `payload` 进入云端保存请求，BRIEF/review/authoring/测试日志不随包进入运行目录。候选包含完整文件 SHA-256/UTF-8字节数、目录、审阅与检查证据及整体 candidateHash；hash 只保护意外内容变化，不是签名或用户授权。`validation.businessQuality` 始终 not-evaluated。声明依赖脚本执行的包不能生成可交付候选。

复杂度较高时，再按本次授权做原文保全、Pi假供应商传输或少量真实模型案例。无预算不做真实测试；不为每个包写独立构建脚本或强制完整 benchmark。

云端交付同样不加模型审计：只靠本节 `validate`、第 6 节 save/publish 的读回核对与 `verify`。

## 5. 云端连接与每步命令

认证配置仅放项目 `private/agent/skill-delivery-connection.json`，键为 `baseUrl / headers / protectedLoopback`。不从本地 models/runtime 猜云端凭据，不读取整个 private 寻找连接方式。

- 优先已核实的 SSH 隧道回环或有效证书 HTTPS。HTTP 只允许显式 `protectedLoopback:true` 的 `127.0.0.1` 或 `::1`；这只是调用者声明，**不能证明隧道及远端身份**，每次仍需按既有 SSH 主机身份与隧道规则核对，不能仅给公网 HTTP 加布尔值绕过。
- headers 只接受 `X-Yfn-Agent-Key / Cookie / Origin`。只发给精确 base origin，禁重定向，不打印认证头或原始服务器错误。若用隧道直连云端回环 Agent，采用其现有内部鉴权；不得为此把内部接口暴露公网。工具不自动登录、创建隧道、读取运行 Key 或改防火墙。
- 每个远程 CLI 命令必须配套 `--command-file`，先用 stage 生成同参数 TXT，再提供给用户，获得本次授权后执行同一命令。stage 不联网，TXT 不含凭据，只有路径。工具验证文本与执行参数完全一致；这不是替代用户授权的机制。
- CLI 仅允许 Skill 资产相关端点及只读 workspace/health；不访问经营数据、模型、角色、任务、配置写入或采集。

示例仅展示 **inspect 这一单步**，不要把多步远程动作串成一条 shell 命令：

```powershell
node .\agent\scripts\skill-workflow.mjs stage --out .\private\agent\skill-delivery\my-skill\batch-01\01-inspect.txt inspect --connection .\private\agent\skill-delivery-connection.json --bundle .\private\agent\skill-delivery\my-skill\batch-01\candidate.json --out .\private\agent\skill-delivery\my-skill\batch-01\baseline.json --command-file .\private\agent\skill-delivery\my-skill\batch-01\01-inspect.txt
```

读取并向用户提供 TXT 链接后，执行 TXT 中的同一命令；也可将 TXT 视为 PowerShell 命令文本，但不要使用任意未审阅输入的 Invoke-Expression。每步结束读结果/回执再生成下一步 TXT。

## 6. 分步交付命令

下列为参数规范，每条远程命令都另加 `--connection <private连接文件> --command-file <本步TXT>`，并先 `stage --out <同一TXT> <完整命令参数>`：

| 命令 | 参数 | 含义 |
|---|---|---|
| checkout | `--id <id> --source <新的本地源目录>` | 只读云端最新草稿取回，保存 cloudBase；只支持 schema2，不覆盖现有本地工作副本，不自动迁移旧文字/schema1 |
| inspect | `--bundle <候选> --out <新的baseline.json>` | 只读兼容接口、依赖、目标状态及文件增改删清单；404端点不当新包 |
| save | `--bundle <候选> --baseline <基线> --receipt <新receipt.json>` | 仅一个包的 POST/PUT，更新用云端管理 revision；保存后读回核对 |
| publish | `--bundle <候选> --receipt <回执>` | 发布已核对的准确草稿，保留原 enabled/auto，回读精确不可变发布版本 |
| enable | `--bundle <候选> --receipt <回执>` | 仅本次新建的首次发布包，且当前明确授权启用；已有包不改启用状态 |
| verify | `--bundle <候选> --receipt <回执>` | 回读准确发布内容/哈希、状态及 Skills 总开关，不做模型调用 |
| reconcile | `--bundle <候选> --receipt <回执>` | 写入结果未知时只GET核对，精确匹配后推进回执，否则人工查明 |

更新存在云端未发布修改、缺少匹配 cloudBase，或候选删除文件时，save 默认拒绝。先 checkout 到新目录或导出当前草稿，与记录基线/本地候选/云端三方比较；完成合并和明确差异审阅后才能给 save 加 `--accept-diff`。不能只换 revision 强推；不能通过改名新建绕过冲突。整包保存是完整文件集合，遗漏即删除。

已有启用包：publish 后新发布版本即可被后续符合条件的未固定版本调用，不能当作仅上传备份。不要临时停用来模拟 staging：停用也影响旧 pin。任务/角色精确绑定、历史及旧发布不变；工具根本不写这些端点。已有停用包继续停用，若另需开启，走原管理入口和独立明确意图，不绕过此工具的 new-only enable 保护。

发布的 guides 由宿主按原接口再次校验；协作包检查存在、发布、启用、可运行。不复制本地 guide/角色版本去云端，不擅自创建依赖。需要新宿主能力时停在明确缺口，另做应用发布，不能改包绕开。

## 7. 中断、继续迭代与回退

- 保存/发布/启用前先写 pending 回执；请求异常或回读失败改为 unknown。相同回执不重复提交，先 reconcile，不自动重试 POST。
- 如果确认服务端未执行，不要改 unknown 为 saved；保留原回执，重新 inspect，按新批次重新提交。冲突亦先比较，不机械重试。
- candidate/基线/回执属于同一目标 origin 和候选哈希；重用隧道端口前仍需核对实际远端。已生成候选不手改；改内容后重新校验、评审、打包并用新批次。
- 后续本地迭代先取回云端最新草稿到独立工作副本、与保留的源包和旧交付记录比较。网页不维护第二条资产版本链，不做自动双向同步。
- 需要恢复旧内容：通过明确授权将旧准确版本内容作为新草稿→新发布。不得覆盖不可变 release、恢复整库或修改历史 pin。
- CLI verify 的 `normalCatalogEligible` 仅表示包启用、Skills总开关开启且配置可运行；具体任务权限、角色白名单、候选筛选和模型选用仍独立。实际选用/业务质量保持 not-evaluated，未做真实模型试用不称线上业务验收。

## 8. 开发侧回归

```powershell
node --test .\agent\tests\skill-workflow.test.mjs .\agent\tests\skill-centric.test.mjs
npm.cmd --prefix .\agent run check
```

测试使用临时存储、现有 assetRoutes 和假传输，并有真实临时回环 HTTP 的鉴权/保存/发布/启用/回读链，禁止模型和经营客户端。不是生产服务、云端写入或业务质量测试。不为开发侧工具重跑工作台前端或构建。
