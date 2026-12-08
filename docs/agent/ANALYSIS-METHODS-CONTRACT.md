# Agent 内置只读分析方法与分析图契约

适用范围：`agent/` 子工程。本文只描述接口与内置方法内容；进度、启用与验收状态以 [PROGRESS](./PROGRESS.md) 为唯一来源。前端展示（选择器、图渲染）由前端实现负责，不属于本文。

## 后续资产运行增量（本地源码）

新增指南引用遵循 [资产运行契约](./ASSET-RUNTIME-CONTRACT.md)：现有结构化方法 ID/版本或已发布 Skill 内 MMD 资源 ID/版本。方法管理页的指南入口可查看/导出原文、取得精确引用，并跳转所属 Skill 草稿编辑；不建立第二份 MMD 数据库，不改既有方法 CRUD、画布或历史图，不把334节点原稿塞进64节点接口，也不做任意 Mermaid 双向转换。

指南可随 Skill/显式升级角色挂载；useGuides=false 不读指南，单 Skill 仍独立可用。MMD 只是调查参考，允许说明理由的图外调查，未调查/缺数不标完成。旧消息显式 analysisMethodId 的快照/结果图语义保留。本文原8步/120秒等早期描述已由 RUN-LIMITS-CONTRACT 的用户配置及新契约的主子共享绝对截止取代，不另建一套额度。真实启用与待验项仅见 PROGRESS。

## 定位与权限

- 内置四个方法（`agent/src/analysis.mjs`）是不可改写的 v1 基线；用户显式确认保存后的版本存放在 `analysis-methods/` 下的独立 JSON（应用运行时仅 `private/agent/`，测试用临时目录）。读取目录、详情或历史都不发起业务 HTTP、不调用模型、不创建会话、不写文件，也不授予任何数据或执行权限。
- 选择方法不改变宿主权限：普通会话（无经营工具）仍无工具，ASIN 会话仍是原四工具，工作台会话仍是 `workbench_catalog`/`workbench_query`；不扩大每轮 12 次读取、广告分页或 8 步/120 秒限制。
- 方法内容永久只读：不执行广告（否词/竞价/预算/放量）、价格、促销、库存、Listing 写入，不触发采集或付费 MCP，也不调用翻译/JEV 推理。用户随后表示“确认执行”也只在文字里给建议与人工核查步骤。
- 不新增依赖、不改 Pi SDK 版本、不自动建立记忆/技能库，也不自动选入其他范围资料。

## 会话文件夹（扁平分组，不是文件系统）

- 记录形状：`{id, name, createdAt, updatedAt}`，名称 trim 后 1..60 字符，ID 由宿主生成；允许重名，无层级、无删除。
- `GET /api/agent/folders` → `{folders: []}`（空存储不创建文件）；`POST /api/agent/folders` body `{name}` → `201 {folder}`；`PUT /api/agent/folders/:id` body `{name}` → `200 {folder}`。ID 存在但缺失 → `404 folderNotFound`；写入名称/ID 格式非法 → `400 invalidInput`。
- 会话列表/详情/完成事件新增 `folderId: string | null`；旧记录读取为 `null`，不改写旧文件。`POST /api/agent/sessions` 接受可选 `folderId`，非 null 必须先存在。
- `PATCH /api/agent/sessions/:id/metadata` body `{title?, folderId?}` → 与 `GET` 相同的完整会话视图；至少一个字段，标题 trim 后 1..120；未提及字段保留；运行/读取资料中沿用 `409 sessionBusy`。重命名/移动只改元数据，不改模型、范围、数据权限、消息或内容，也不需要解析模型或调用业务范围接口；手工标题不会被首条消息自动标题覆盖。

## GET /api/agent/analysis/methods

正常鉴权（回环地址＋内部凭据＋Origin 校验）的只读接口，返回当前生效版本与自定义方法：

```json
{ "methods": [ { "id": "daily-overview", "version": 1, "title": "…", "description": "…",
  "nodes": [ { "id": "daily.root", "parentId": null, "title": "…", "question": "…" } ],
  "edges": [ { "from": "daily.sales-total", "to": "daily.scope", "label": "口径依赖" } ] } ] }
```

- 四个内置方法顺序与 ID 固定（`daily-overview`、`asin-diagnosis`、`asin-ads`、`asin-growth`），未保存过时版本为 `1`；保存后返回用户当前版本，自定义方法随后按 ID 排序追加。
- 每个方法只有一个根节点（`parentId: null`）；其余节点通过 `parentId` 形成树；`edges` 只放显式跨链边（不重复父子边），两端必须是本方法节点。
- 节点数：昨日总览 9、下降诊断 12、广告分析 16、增长分析 9（基线内容）。广告方法是分层调查树：`ads.root` → `ads.scope` → `ads.completeness` → `ads.windows` → `ads.structure`；`ads.structure` 下有 `ads.search-terms`（其下 `ads.relevance`）、`ads.placement`、`ads.budget`（其下 `ads.allocation`）、`ads.cpc-bid`（其下 `ads.sample`）、`ads.product`；`ads.alternatives`/`ads.recommendations`/`ads.unknowns` 挂在根部。节点 `id` 是稳定身份，前端不得硬编码层级或节点集合。
- 非根节点可选带 `layoutSide: 'left' | 'right'`：只表示该分支在前端画布上画在根节点的左侧还是右侧，是显示元数据，不改变 `parentId`、边、顺序或权限；缺失表示沿用默认均衡布局。目录、详情、历史与保存响应原样返回该字段，宿主不补写、不迁移、不改写旧记录。
- 目录不返回方法提示词/宿主指令（`instructions` 只在详情、历史与写入响应中出现），避免把模型提示当接口字段。

## 方法详情、历史与显式保存

- `Candidate = {title, description, instructions, nodes, edges}`：`title` 1..100；`description` 0..1000；`instructions` 0..12000；`nodes` 1..64（`id` ≤100、`title` ≤140、`question` ≤2000，ID 唯一，恰好一个根，父节点必须存在、无环且全部连到根；节点可选 `layoutSide`，只允许 `'left'` 或 `'right'`，仅表示显示分支左右，缺失则保持缺失，其他值含 `null`/空串/大小写变体一律 `400 invalidInput`）；`edges` 0..128（两端必须是本方法节点、不能自指、同一有向 `from → to` 不能重复、不能重复父子关系；`a → b` 与 `b → a` 是两条不同的有向边，允许用于反馈/互相引用，`label` ≤200，可为空）。整个 Candidate 序列化后 ≤128 KiB，任一项不合法 → `400 invalidInput`，不写入。
- `MethodDefinition = Candidate + {id, version ≥ 1, origin: 'builtin' | 'custom', updatedAt: string | null}`；内置基线 `version=1`、`updatedAt=null`。
- `GET /api/agent/analysis/methods/:id` → `{method: MethodDefinition}`；`GET .../:id/history` → `{versions: MethodDefinition[]}`（新→旧，含内置 v1 基线）；方法不存在 → `404 analysisMethodNotFound`。
- `POST /api/agent/analysis/methods` body `{confirmed: true, candidate}` → `201 {method}`（宿主生成稳定 ID，`version=1`、`origin='custom'`）；`PUT /api/agent/analysis/methods/:id` body `{confirmed: true, baseVersion, candidate}` → `200 {method}`。每次保存必须显式 `confirmed: true` 且 `baseVersion` 等于当前版本，否则 `409 staleRevision` 且不写入；内置方法沿用同一 ID，首个用户保存为 `v2`、`origin='builtin'`，基线 v1 保留。版本只递增一次，历史不可修改；当前版本与历史在同一个原子 JSON 写入中落盘。手工编辑与 AI 候选使用同一校验与写入接口，没有自动发布、删除或回滚功能。

## POST /api/agent/sessions/:id/messages

可选字段 `analysisMethodId: string | null`：

- 缺省或 `null`：完全保持原有行为，用户消息不带方法快照，也不解析分析图。
- 非字符串、空串、超过 100 字符或未知 ID：`400 invalidInput`（未调用模型、未写会话）。
- 合法 ID：宿主在**请求准备时**解析出完整的不可变方法快照（`MethodDefinition`），本轮提示词与图表收集都只使用该快照；即使方法在运行中被保存，本轮节点、标题、版本也不变。用户消息只保存公开引用 `analysisMethod: {id, version, title}`；助手 `analysisGraph` 保留完整快照。旧历史不按当前目录重新生成。
- 可选 `analysisMethodVersion: number`（正整数）：前端发送实际选中的版本；若与方法当前版本不一致，在保存用户消息与调用模型前返回 `409 staleRevision`。省略按当前版本选择。
- 不接受客户端传入任意方法正文、节点或提示词；方法选择不写入 `basis`、不改 `dataAccess`/`businessScope`，也不影响工具注册；旧会话缺少该字段时按普通消息读取，不改写旧记录。

## 传给模型的时机

- 方法提示只在**选中的这条消息**追加到该轮用户提示词末尾（`agent/src/pi-runtime.mjs` 使用准备阶段解析的快照，宿主生成）；不写入常驻系统提示，不自动带到后续消息。
- 连接测试（probe）与两类 AI 草稿（资料 authoring、方法 authoring）路径不追加方法提示。
- 提示内容包括：只读边界、该方法的分支核查提示、所选方法的 `id`/`version`/标题、完整节点目录（每行 `id | 父节点 | 标题 | 问题`，节点带 `layoutSide` 时追加 `| 布局=left|right` 并说明它只是显示元数据）、显式跨链边，以及分析图记录协议。模型因此能只使用真实存在的节点 ID 汇报状态。

## POST /api/agent/analysis/authoring

- 显式、可能计费的模型生成，与保存分离；打开管理视图、查看历史或手工编辑都不调用模型。`application/x-ndjson` 响应，沿用同一鉴权与 Origin 策略。请求 body（JSON）：

```json
{ "confirmed": true, "selection": { "channelId": "…", "modelId": "…", "thinkingLevel": "…" },
  "methodId": null, "baseVersion": null, "draft": { "title": "…", "description": "…", "instructions": "…", "nodes": [], "edges": [] },
  "messages": [ { "role": "user", "content": "…" } ] }
```

- 对话沿用既有 authoring 边界：用户开始并结束、交替、最多 12 条、每条 ≤6000、合计 ≤24000；`draft` 用上面的 Candidate 校验（含 128 KiB）。`methodId` 非 null 时必须同时提交正整数 `baseVersion`，且与当前版本一致，否则在调用模型前返回 `409 staleRevision`；新方法两者都为 null。方法不存在 → `404 analysisMethodNotFound`；确认缺失、字段或长度非法 → `400 invalidInput`，均为普通 JSON 错误（未开始流、未调用模型、未写入）。
- 复用 `runPi` 的 authoring 隔离路径（`methodAuthoring`）：无工具、不加载任何会话历史、不注入记忆/Skills/角色/资料范围、不压缩、不重试，`maxSteps=1`、`timeoutMs=60000`，断开连接经 `AbortController` 停止；使用内部专用的方法草稿编辑系统提示，不接受客户端系统提示或工具参数。模型只看到本次提交的草稿与对话。
- 流帧：`{type:'start'}`，零或多个 `{type:'delta', text}`（生成中的原始文字立即转发，界面标注为未保存草稿），终止帧 `{type:'done', reply, candidate: Candidate | null, methodId, baseVersion}` 或 `{type:'error', code, message}`。模型输出必须是单个 `{reply ≤4000, candidate: Candidate | null}`，完成前校验；非法、截断、失败或取消的流不产生可用候选，也没有 `done`。生成过程**永不**写入方法或普通会话；没有自动重放或重试。
- 前端在比较后用独立的“作者确认并应用”提交 `confirmed: true` 与原始 `baseVersion`；被拒或冲突保留草稿并报错，不静默改基准，取消、切换方法或卸载会使延迟结果失效。

## 助手消息的可选字段

```json
{ "analysisGraph": { "methodId": "asin-ads", "methodVersion": 1, "title": "…",
  "nodes": [ { "id": "ads.root", "parentId": null, "title": "…", "question": "…",
    "status": "observed", "summary": "…", "evidenceIds": ["…"] },
    { "id": "ads.scope", "parentId": "ads.root", "title": "…", "question": "…", "layoutSide": "left",
    "status": "unexamined", "summary": "", "evidenceIds": [] } ],
  "edges": [ { "from": "ads.budget", "to": "ads.allocation", "label": "预算约束" } ] },
  "analysisIssue": { "code": "analysisInvalid", "message": "…" } }
```

- `status` 枚举固定：`unexamined | observed | hypothesis | counterevidence | missing | notApplicable`。
- 节点身份、父子关系、标题、问题、边全部由宿主从目录复制，可选 `layoutSide` 也按快照原样复制（缺失就不出现，宿主不推断左右）；模型只能改 `status`、`summary`、`evidenceIds`，不能增删或改变拓扑。
- 未在模型输出中出现的节点由宿主补为 `unexamined`（`summary` 为空、`evidenceIds` 为空），因此成功生成图时节点数等于目录节点数；省略不等于成功结论。
- `analysisIssue.code` 目前有：`analysisMissing`（选方法但无有效块）、`analysisInvalid`（整图被拒）、`analysisIncomplete`（本轮失败/停止/截断，未生成图）。

## 保留块与校验

模型被要求在**最终回复末尾**输出恰好一个围栏（三个反引号 + `agent-analysis` 单独开行）的 JSON：

```text
{"methodId":"<方法id>","nodes":[{"id":"<目录节点id>","status":"observed","summary":"…","evidenceIds":["<本会话已保存证据ID>"]}]}
```

宿主校验（`collectAnalysisGraph`，全部本地、无网络）：

- 只识别顶层保留围栏；写在其他代码围栏内的示例保持普通文本。多个保留块、未闭合块视为不合法。
- 块内容不超过 64KB，按 **UTF-8 字节**（`Buffer.byteLength`）计算，不是 JavaScript 字符数；顶层键只允许 `methodId`、`nodes`；`methodId` 必须等于本轮方法快照的 ID（版本与节点目录也来自该快照，不重新读取目录），节点 1–64 条。
- 节点键只允许 `id`、`status`、`summary`、`evidenceIds`；`id` 必须是本方法目录节点且不重复；`status` 必须在枚举内；`summary` 为字符串且 ≤1200 字；`evidenceIds` 最多 8 个、每个 ≤160 字符且必须存在于**本会话已保存证据**（`record.evidence`），去重后保存。
- `observed` 与 `counterevidence` 至少引用 1 个已保存证据 ID；无证据只能写 `hypothesis`/`missing`/`notApplicable`。
- 任一项不合法：整张图拒绝，不保存部分节点，`analysisIssue.code = analysisInvalid`，原回复文字（含该块）保留。
- 有效块：从展示文字中剥离该块，`analysisGraph` 保存完整快照；SDK 历史条目不做改写，仍保留原始块（前端负责隐藏半段/未完成块）。
- 引用的证据 ID 只证明“该引用存在且属于本会话”，不证明 summary 内容正确；宿主机不做语义判定，结论正确性由模型/人工负责（标注为未验证）。
- 用户口头提供的信息、目标与假设必须由模型在 `summary` 中区分于工具观测；宿主机不推断。

## 成功、失败与未选择

- 只有本轮成功完成（无 error、非停止、非输出截断）才解析块。
- 选方法且成功但没有块：不生成图，`analysisIssue.code = analysisMissing`，文字回答保留。
- 本轮失败/停止/截断：不生成图；若文字中出现该保留块记 `analysisIncomplete`，原始文字与错误语义保留，不自动重试、不另调模型。
- 未选择方法：完全不解析该块（不生成图、不产生 issue、不改展示文字），避免把普通文本误当激活。

## 与广告建议收集器的关系

- 两者都从同一条最终回复解析，各自只剥离自己的保留块：有 `businessScope` 时先解析 `agent-advice`，再在其结果上解析 `agent-analysis`；用户正文与另一收集器的结果不被覆盖或清空。
- 建议卡与 `analysisGraph` 可同时存在；任一结构非法只影响自身字段，另一方及原文保留。
- 旧会话没有 `analysisGraph`/`analysisIssue` 时读取行为不变。

## 内置方法内容

1. `daily-overview` 昨日销售与利润总览：日期（宿主 Asia/Shanghai 前一完整自然日）、店铺/站点/来源/币种、后台 totals（不按当前页相加、金额不跨币种、件数全知才相加、两种来源不合并、缺数不是 0）、利润定义与退款不作为利润加回、asOf 与 retrievedAt、同口径对比、结论边界。
2. `asin-diagnosis` ASIN 销量/利润下降：指标与基准；两个前置基线窗口以观察日 D 计为 7 天=`[D-7,D-1]`、14 天=`[D-14,D-1]`，都严格排除 D 且互相重叠，重叠部分不能当作独立佐证；既有 recent7/previous7 是不重叠的独立对比，必须按原标签和准确日期引用，不重命名、不当作 14 天基线；算术贡献与原因分离、平均价格与实际调价、利润科目、当前库存快照 vs 历史、广告层级与归因成熟度、替代解释（不得用排除法归因市场/竞品）、反证、缺口与结论。
3. `asin-ads` 单站点 ASIN 全路径广告：范围/账户/站点/ASIN/日期/币种、同样语义的 7/14 天重叠基线窗口（严格排除观察日；其他既有窗口按原名引用）与完整性/归因、活动→广告组→投放（匹配类型）→实际搜索词精确身份、搜索词相关性分支（结合已读商品事实；**精确匹配投放也必须检查其 actual search term**，精确匹配不等于搜索词与投放文本一致；翻译/JEV 只引用本会话已保存结果，不发起付费推理，相关性未知不得写成已观察）、跨活动同搜索词（仅同粒度/同时期/同币种/互斥且覆盖完整才求和并报告缺失页）、预算利用率与约束（80% 利用率、70% 周耗只是候选筛查规则，非因果证明或默认阈值）、活动内分配、CPC 与实际竞价区分、点击/CVR 样本不确定性（历史 5% CVR 按 20 次点击只是期望值，**不保证 20 次点击一定成交**；3% 对应约 33.3 次；保留分数日均，不人为 +1/+3%）、展示位置为活动粒度不可伪造 join、广告 ASIN 与实际购买 ASIN、价格/当前库存/评价/退货替代解释、建议与未知。
4. `asin-growth` 目标日销量增长：目标 X/时间跨度/利润与预算约束（缺则澄清，不替用户设定）、当前分数日均基线与覆盖、可行增长证据、广告边际效率递减（不线性外推）、价格建议需利润约束与真实价格证据、库存当前快照限制、风险与反证、不承诺结果、分步核查计划。
多 ASIN 活动总量不得分摊到单 ASIN；精确 ID 只能来自工具返回；既有复盘/诊断规则输出只作为来源候选，不传播强因果标签。方法内容不是业务计算规则，也不保证真实模型会按提示完成调查。普通聊天（未选方法）的系统提示另有一条常驻约束：无论用户如何要求或口头确认都不执行业务写入（广告/价格/促销/库存/Listing），只给建议并需人工在业务系统执行，也不触发采集或付费调用；该条不限制当前模型推理、已附加资料或既有功能。

## 明确未包含

- 未新增任何执行、写库、采集或 MCP 工具；未改变 12 次读取/8 步/120 秒限制；未改变权限模型。
- 前端选择器与图渲染不在本契约；真实模型输出质量、语义正确性和浏览器视觉/交互未由宿主机验证。
- 本文不记录里程碑状态。
