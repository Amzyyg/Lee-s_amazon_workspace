# Agent 资产与角色运行契约

依据：用户批准的 `.pi/plan/agent-知识卡片-文件夹-skill-多-skill-联动及角色子代理实施计划-20261112-1455.md`。本文描述已接入的本地源码契约，不是服务启用、云端发布、浏览器交互或真实模型质量证明。动态状态只见 [PROGRESS](./PROGRESS.md)。

## 1. 权威来源与兼容

- `ProductKnowledgeStore` → `private/agent/product-knowledge.json`：产品卡片、历史、人工适用关系。既有经营目标/约束知识与记忆不合并。
- `SkillPackageStore` → `private/agent/skill-library/registry.json`，`drafts/<id>/<draftVersion>/`，`releases/<id>/<publishedVersion>/`：草稿文件与不可变发布快照。registry 的 `version` 是管理修订号，不是发布版本号。
- 角色仍由原 `roles.json` 管理版本/恢复；唯一提示词正文仍是 `content`。新增可选 `agent` 配置，不自动升级旧角色。
- `TaskStore` → `private/agent/tasks/<task-id>.json`；会话仍由原 SessionStore 保存。旧消息、证据、会话、文本 Skills 不批量改写。
- 随源码的 `agent/resources/skills/` 是三个可选样板，不是私有库的已发布/已启用资产。加载样板只填编辑器，后续须明确保存、发布、启用。旧文本 Skill 转换必须显式点击并记录来源 ID/版本。
- 读取不初始化空文件，损坏文件不以空数据覆盖；实际应用数据写入仍需用户操作。测试只写 scratch/temp。SDK 的个人资源/原生 Skills 列表仍关闭，无任意文件、Shell、SQL、URL、脚本或依赖执行权限；.NET 查询口径和鉴权不变。

## 2. 产品知识卡片

`ProductCardWrite = {title,body,tags,targetType,targetId,market,source,kind,window}`：

- title≤100、body≤12000、tags≤20；targetType 为 general/category/series/product；非 general 需 targetId≤160；market 是可选精确 marketId，不猜站点名。
- source≤1000；kind 为 fact（产品知识）/pattern（有条件经验规律）；window≤1000 表达条件、时窗和未知。人为资料不是后端实时证据。
- 保存接受 `publish:boolean`，编辑附当前 `version`；保存草稿为 draft，保存并启用为 active，停用产生 retired 新版本。ID 稳定、历史保留、维护者 human；AI 来源由候选接口加待核实前缀，仍须人工应用/保存。
- 手工 ASIN 绑定 `{identity:{sourceAccount,marketId,asin},category,series,product}`，来源 manual；只有精确身份匹配或通用卡片可被运行时发现，不按名称推断分类，不改经营主数据。市场限制独立生效。
- 搜索只给摘要与条件/来源；`asset_read` 才读取明确版本正文。已读历史版本可随任务引用，停用明确拒绝；多来源冲突不自动合并成“最新即正确”。

## 3. 文件包与发布

- 标准入口 `SKILL.md`，非空且≤16000字符；最多100文件、每文件≤300KB、包≤1.5MB。允许有界文本 md/mmd/txt/json/csv/py/js/mjs；JSON 传输上限3MiB。
- `resourcePath` 拒绝绝对路径、路径穿越、非法段和类型；草稿/发布读取逐段拒绝符号链接；拒绝仅大小写不同的重复路径。管理 API 不接受服务器目录。
- 用户选择的目录/多文本文件进入编辑器，JSON 文件清单包可导入/导出还原目录；不增加 ZIP 依赖。文件树、文本编辑、Markdown安全预览、MMD原文预览/导出、新增/改名/删除、发布历史比较及快照应用到草稿均已接线。
- `skill.json` 可选字段：`description,triggers,access:'none'|'business',collaborators:string[],guides:GuideRef[],requiresExecution:boolean`。访问声明不是工具授权；依赖执行的包标为不可运行，不能启用。scripts、README、requirements 不进入模型资源读取。
- 发布校验入口/配置、Markdown本包相对链接、所声明指南引用，生成 `.publication.json` 的资源ID清单（r1…）。仅已发布资源 ID 可被模型请求；发布后文件不覆盖，启用/自动匹配配置独立于发布。草稿不进入运行目录。
- 入口正文负责最小独立能力；其他文件是分支/模板/Schema/案例文本，不实现任意 JSON Schema 引擎或自动模型评测。

## 4. 运行、渐进式读取与多 Skill

普通消息可附：

```ts
runtime = {mode:'auto'|'manual'|'off',skillRef:null|{id,version},
 allowDelegation:false,newTask:false,useGuides:true}
```

旧 API 调用无 runtime 且角色无 agent 配置时保留旧提示模式；新聊天界面显式发送 runtime。角色配置或 runtime 才接入轻量任务与资产工具。

- 正常 Pi 请求内提供≤12条小目录（按触发词相关度排序）及当前任务头；没有独立路由模型调用。清楚匹配由同一模型调用 `skill_use`；泛化 ASIN 问题先概览分流，不默认下降诊断。
- 工具为 `skill_catalog`、`skill_use`、`asset_read`、`product_cards_search`、`skill_result`；无执行/写资产工具。首次激活固定已发布版本，追问继续任务固定版本；更换主 Skill 要明确 newTask。角色挂载限制为精确 ID/版本。
- 主→协作只一层、逐个或条件触发；主 Skill 明确声明协作者。交接携问题、宿主范围/日期币种、证据 ID、约束；协作者不是独立 Agent，不增加权限或另获额度。
- `asset_read` 类型 skill/card/method，按 ID/版本/资源 ID 请求；offset/count 是 JS 字符位置，count≤8000。返回 total/more，不静默截断。根请求资源累计最多80000字符，另按有效模型上下文与输出预留收紧；读过原文仍占历史上下文，SDK原有压缩语义保留。
- `skill_result` 保存 facts/hypotheses/counterevidence/gaps/evidenceIds/citedAssets，统一结构校验、证据限本会话；verified 恒 false，结构合格不代表业务结论正确。结果只写任务，不写正式资产。
- 同范围已有证据沿用原只读工具复用规则，新增证据记录真实读取时间/产生者；刷新仍是明确读取，不把旧快照冒充当前。任务分别保留候选提供、正文读取、结果声明引用、人工有用反馈。

## 5. 分析指南和原 SOP

`GuideRef = {kind:'method',id,version} | {kind:'resource',id,version,resourceId}`。

- method 指向现有结构化方法精确版本；resource 指向已发布 Skill 的 MMD。指南通过 Skill/角色版本引用，不建设第二份 MMD 数据库。
- 方法管理页新增指南目录、引用 JSON、文本查看/导出和跳转所属 Skill 编辑；原 CRUD/画布/AI草稿/历史结果图及64节点上限保持。不做 Mermaid↔JSON 任意双向转换，不新增 Mermaid 渲染依赖。
- useGuides=false 时不读 MMD/引用方法；单 Skill 仍有最小分析能力。指南不是强制执行图；可说明理由图外调查，缺数/未调查部分必须诚实表达。
- `asin-analysis` 保存完整原稿 `guides/complete-sop.mmd`；preamble＋25个连续阶段可无损重构原文。334节点原 SOP、旧 `single-asin-sop` 包均未覆盖。新导航区分人工参考/示例/迭代内容，不把历史说明或人为示例当实时经营事实。advertising-analysis/inventory-check 也是可选、未自动导入的独立短包。

## 6. 角色和有效模型

```ts
agent = {mode:'agent',selection:null|{channelId,modelId,thinkingLevel},
 skills:[{id,version}],guides:GuideRef[],delegates:string[],maxDelegations:0..3,
 dataMode:'evidence'|'inherit'}
```

- 明确升级后 content 进入固定宿主 system 之后的独立角色段；不能覆盖宿主边界。旧角色无此配置仍是用户资料中的文本角色，保留原过期引用拒绝机制。
- selection=null 明确沿用会话模型；固定模型优先，不改会话原选择/全局默认，不保存密钥副本，不测试连接，不使用备用渠道。启用/发送时校验模型和挂载资源可用性，接受后新配置角色使用快照。
- 当前消息图片与历史图片兼容性按有效模型校验；会话新增可选 lastEffectiveSelection，依据可附 taskId。上下文测量与主模型用量按实际有效模型记录。
- 角色编辑器提供已有渠道/模型/思考级别、精确 Skill/指南挂载、子角色白名单/次数/数据模式；详情/历史比较保留配置，支持使用此角色对话和确认后作为子代理调用。角色不是用户权限系统。

## 7. 真正的隔离子代理

- `DelegationService` 同时供直接 API 和 `role_delegate` 使用。直接调用需 confirmed=true；模型调用额外需要本轮 allowDelegation 和当前角色白名单，默认关闭，界面披露目标角色与模型渠道。
- 子代理用独立 Pi 上下文，entries=[]；只带子任务与选定已存证据，不复制主会话消息、其他证据/会话或私有文件。子代理资源头也只带子任务；业务证据复用只见选定快照及本子代理新证据。
- evidence 模式没有经营查询工具；inherit 仅继承宿主已授权只读工具，不能获得更宽范围；不注册 role_delegate，所以不递归。
- 根请求默认最多3次，角色可降低；同根请求逐个执行。模型实际请求（含原有重试）、业务读取、绝对截止及资源预算共享；新子代理不重置额度。共享耗尽报 stepLimit/businessReadLimit，停止/断开/截止向子运行传播。既有重试策略不额外叠加。
- 新证据进入原会话证据登记，producer 标记 runId/roleId/roleVersion。返回结果/实际证据ID而不是把资产资源串当业务证据；不回传完整子历史。任务保存角色快照、模型、状态、部分文本、选定/新证据、错误与SDK实际用量。
- 主/子用量分别来自各自已存SDK消息；预算 steps 是实际请求次数，可能包含无可用量的失败/重试。不以记录条数冒充供应商账单；未知保留 null，不造金额或零费用。停止/失败/服务中断为 incomplete/interrupted，不后台续跑或自动重放。

## 8. 接口与流

全部沿用现有鉴权及 Origin 校验；前端 HTTP 适配器仍使用 `/agent/...`，由既有 API_BASE 前缀供应 `/api/agent/...`。

| 路径（省略 `/api/agent`） | 操作 |
|---|---|
| `/assets/cards`，`/assets/cards/:id` | GET列表/POST新建；PUT编辑 |
| `/assets/cards/:id/history`，`/retire` | GET历史；POST停用（当前version） |
| `/assets/bindings` | POST明确人工适用关系 |
| `/assets/skills`，`/assets/skills/:id` | GET目录/POST创建；GET草稿/PUT保存 |
| `/assets/skills/:id/publish`，`/configure` | POST发布；POST `{version,enabled,auto}` |
| `/assets/skills/:id/history`，`/export?version=n` | GET发布历史；GET发布文件清单（无version为草稿） |
| `/assets/templates`，`/assets/templates/:id` | GET可选样板目录/文件，不自动导入 |
| `/assets/skills/from-text` | POST `{id,title,textId,textVersion}`，显式创建转换草稿 |
| `/assets/guides`，`/assets/guide` | GET指南目录；POST GuideRef只读原文/结构 |
| `/assets/sessions/:sid/tasks`，`/tasks/:tid` | GET本会话任务列表/详情 |
| `/assets/sessions/:sid/tasks/:tid/feedback` | POST人工反馈，运行中拒绝 |
| `/assets/sessions/:sid/runs/:rid`，`/stop` | GET状态；POST取消关联根请求 |
| `/roles/:id/invoke` | POST `{sessionId,version,task,evidenceIds,confirmed:true}`，NDJSON |
| `/assets/authoring` | POST隔离 AI 修订讨论，只返回候选 |

新增流帧：

- asset：`phase=use|read|result`、taskId、阶段对应的严格 asset 结构。
- delegate：`start|done` 携 run；`delta|replace` 携 runId/text；`tool` 携 runId/name/state。replace 是子代理失败尝试的文本回滚，不作用主回复。
- 生产前端 parser 验证新字段；独立 AssetLiveState 处理子增量和资源事件，原 applyStreamFrame 明确忽略它们，不混入主回答。原 start/delta/retry/evidence/done/停止语义保留。任务面板可查询/取消实际运行。

## 9. 任务、反馈和 AI 修订闭环

- 相同会话范围/dataAccess 默认续任务；newTask、关闭或范围改变后新建。任务有 objective/scope、Skills固定版本、候选、读取原文分段、结果、实际证据、主/子模型与用量、后续反馈，不是大型任务平台。
- feedback 接受 helpful/correction/accepted/rejected/outcome/close，保留 note/action/outcome/confounders/citedRefs；人工采纳不自动等于正确或有用，unknown/待观察/混杂因素不补造。
- 用户在会话任务面板选≤5个任务，进入卡片或文件编辑器的 AI 修订面板；Skill 明确勾选参与上下文的文件。仅这些草稿内容、工作候选、选定任务摘要/反馈和临时讨论被发送，不继承主会话或业务工具。
- authoring 输入 target=card|skill、selection、confirmed、context≤48000、messages≤12交替、taskIds/sessionId；任务摘要≤16000、总请求≤80000，不静默截断。隔离 maxSteps=1 /60秒，没有额外重试。候选总量≤32000。
- 返回 `{reply,candidate:null|{kind:'card',card}|{kind:'skill',files,remove}}`；文件候选提供被修改文件的完整文本与显式删除列表。后续补丁合并进当前候选，null 不丢前次候选；不总从初始草稿重生成。
- 前后对照展示实际完整草稿；生成后编辑器改动会阻止直接应用。身份改变/取消丢弃迟到回复。人工确认应用只更新当前编辑器，保存草稿、发布和启用仍是后续独立操作，无自动学习/正式写入。

## 10. 验证边界

新增资产测试、真实 SessionStore→Pi封装→假业务/假模型→多Skill/子代理→任务与前端生产parser接缝、定向既有回归、生产构建和测试类型检查的实际结果见 PROGRESS。不得用类型/SSR或假模型断言代替真实选择目录、点击交互、模型遵循和经营结论质量。没有新私有资产导入、本地服务重载或服务器发布授权。
