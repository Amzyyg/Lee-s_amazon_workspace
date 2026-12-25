# Agent 底座方案（Neon）

## 需求理解
核心诉求不是现在做某个具体分析功能，而是把 Agent 经营台从“每加一个功能都要改前后端代码、重新编译、停站发版”改造成“底座稳固后，新分析功能像插件一样在本地写好、上传即可用”。底座需守住现有自写模型循环、现有三个智能体（类目调研、指定产品调研、运营 VOC）和 12-25 上线的 MCP 代查服务，统一收口内部只读业务数据与三家外部 MCP（卖家精灵、西柚、Sorftime）。

需先指出简报中三处易误导点：
1. **“只读数据库表”不能等于功能包直连查表**：汇率按月按账户换算、缺值传染（`KnownSum`）与缺失日覆盖校验全在 `.NET` 后端（`backend/Modules/SalesQueries.cs:132-156, 292-316`、`ReportingContracts.cs:92`），直连表必然导致口径漂移。
2. **“谁可上传”受限于现状认证**：当前 `GET /api/auth/verify` 只返回 `204/401`，不返回用户身份和角色（`docs/Agent经营台-contract.md:8`、`agent/runtime.mjs:39-57`），无法直接按个人设权。
3. **售后并非整块都是快照**：评论与退货单已有日期，仅“亚马逊买家之声（`mart.product_voice_of_customer`）”是当前快照（`讨论组/Agent底座-20261225/事实底稿.md:28`、`docs/运营VOC-contract.md:36`）。

## 方案要点

### 1. 共享数据层
- **归属与分工**：采用“**.NET 权威取数 + Agent 服务统一目录封装**”两层架构。`.NET` 继续做唯一数据库只读入口并承担口径计算；Agent 服务新增 `agent/data/catalog.mjs`，把业务接口封装为标准数据集（Dataset），延续 `agent/business/data.mjs:156-394` 的字段白名单、密钥脱敏、体积裁剪（32KB 上限）与 `missingEvidence` 标记。
- **取数方式**：功能包按 `datasetId + params` 向底座申领数据，底座校验参数后携带 `Cookie` 与 `X-Yfn-Local-Key` 调本地 `.NET`（沿用 `agent/business/data.mjs:405`），功能包不碰 SQL 也不拼 URL。
- **元数据与口径护栏**：每个数据集注册时必填并在返回头 `_meta` 及模型上下文强制附带四项声明：`meaning`（粒度与业务定义）、`freshness`（`asOf` / `missingDates` / 标注“当前快照”或“区间汇总”）、`units`（实际生效币种 `conversion.applied` 或分单位 `byUnit`）、`doNotAdd`（结构化禁加清单，固化 `事实底稿.md:30-38` 的全部陷阱：销售双源禁加、广告报表类型禁加、库存余额与预留禁加、跨单位禁加、缺值不作 0）。同时目录层统一要求显式传 `displayCurrency`（默认原币 `original`），消除旧工具默认原币（`data.mjs:16`）与广告页默认人民币（`ReportingContracts.cs:27`）的冲突。
- **接口复用与 11 个旧查询挽救**：先把 `agent/business/data.mjs:23-88` 的 11 个查询迁入 `catalog.mjs` 保全能力（删旧聊天时不再丢失）；解除旧 `sales` 写死的 31 天与 10 行限制（`data.mjs:38, 123`），直接复用 `POST /api/sales/{source}/query` 已有的 366 天、每页 200 行与双源对比能力（`SalesQueries.cs:43, 226`）；新增复用出单时间、广告明细（`AdvertisingDetailQueries.cs:21`）、库龄、促销日历、评论与退货接口（现有接口是否覆盖所有日度趋势粒度**未核实**，缺口只在 `.NET` 补薄接口）。

### 2. 功能包的取数自由度
- **推荐：参数化数据集目录 + 底座内置确定性轻加工**（排序、过滤、TopN、字段映射、比值计算均由程序执行，模型不编数字，延续 `agent/research/narrative.mjs:64-69`）。
- **三种路线对比与不可为边界**：
  - *固定查询*：最稳但每次改筛选或组合都要发版，无法满足免编译目标。
  - *受限 SQL 视图*：自由度高，但绕开 `.NET` 汇率与覆盖率计算，易写慢查询且放大口径出错风险，**不采用**。
  - *参数化目录（推荐）*：做不到跨未关联表的任意即席 `JOIN`（例如直接按未建关系的字段把 FBA 货件拼进单 ASIN 利润）或百万行原始明细窗口扫描；遇真正新维度需在 `.NET` 增补一个数据集。代价是牺牲极限即席分析，换取口径 100% 对齐工作台且零 SQL 风险。

### 3. 功能包机制（纯声明式）
- **形态：纯声明式，禁止包含可执行代码**。上传任意 `.mjs` 到生产 Node 进程等同开放远程代码执行，且单包异常会拖挂全服务。纯声明式包即可覆盖绝大多数“取数 → 确定性汇总 → 模型写作 → 出报告”的分析场景。
- **包内容（单 `.zip`，上限 512KB，仅允许 `.json` 与 `.md`）**：
  - `manifest.json`：`id`、名称、版本、`minCoreVersion`、入口方式（表单或自然语言提取）、输入表单定义（`inputs`）、数据与 MCP 执行步骤（`steps`，含参数模板和付费标记）、输出映射（绑定到 `ReportDocument`）。
  - `prompts/*.md`：分析框架与写作规则（类比 `agent/research/narrative.mjs:6-15`）。
- **上传、校验、启停与回滚**：落盘至独立持久目录 `packagesDirectory/<id>/<version>/`（不可变），由 `registry.json` 原子改名记录各包当前启用版本与状态（`draft`/`enabled`/`disabled`），沿用 `settingsDirectory` 写法（`docs/Agent经营台-contract.md:20`）。上传时服务端强校验 Schema、所有 `datasetId`/MCP 工具是否在白名单内、无路径穿越与循环依赖。启用或回滚只需切换 `registry.json` 指针，秒级生效、无需重启或重编前端。
- **运行中任务版本锁定**：会话创建/确认执行时将 `packageVersion` 固化进会话文件（类比 `runSettings` 锁定，`docs/Agent经营台-contract.md:11`）；中途升级、停用或回滚包，在途任务和历史报告仍按锁定版本走完。
- **上传权限（需用户拍板）**：因现状登录态无身份区分，**推荐**沿用管理员登录 + 服务端开关 `allowPackageUpload` + 独立上传口令（改动小、防误传）；若要按个人角色控制，须先改 `.NET` 认证体系（代价较高，不建议放第一期）。
- **仍需完整发版的场景**：新增 `.NET` 数据库查询/新表/新采集；新增超出通用控件集的前端复杂交互；需回写业务库的专用流程（如 VOC 逐条打标入库）；底座引擎与安全策略升级。

### 4. 通用前端页面与报告组件（零前端重编）
- **动态注册**：`GET /api/agent/v2/console` 的 `agents[]` 扩展返回 `{ id, name, description, kind: 'builtin'|'package', version?, available, inputSchema?, hasMcp? }`（改造 `agent/server.mjs:133-146`）。`AgentConsoleView.vue` 保留现有 3 个内置智能体的 `ResearchPane`/`VocPane` 不动（确保零回归，`AgentConsoleView.vue:579-651`），对所有 `kind === 'package'` 统一渲染一个 `<GenericPackagePane>`，路由参数放开动态 `id`。
- **通用工作区 `<GenericPackagePane>`**：
  - *输入区*：按 `inputs` 自动渲染标准控件（店铺/站点下拉、日期区间与预设、ASIN/SKU 输入、单/多选、币种），并支持“先写一句话，由模型提取参数填回确认卡”的对话引导模式。
  - *执行确认卡*：运行前明确列出内部数据集范围、外部 MCP 预计付费次数与缓存可复用次数，支持改参和本次模型/思考档覆盖，点确认才扣名额启动。
  - *进度与报告*：复用 `task-events.mjs` 的 SSE 断线重连与停止控制（参考 `agent/voc/handler.mjs:81-91`）；报告直连现有 `ConsoleReportPanel` 与 `ReportDocument`（`agent/report-document.mjs:49-147`），天然具备一页纸安全沙箱 HTML 预览、完整报告及 MD/HTML 下载；仅在 `Block` 中按需增补 `callout`（提示条）和 `kv`（键值卡）两种通用块。
  - *管理入口*：在经营台设置区新增“功能包管理”页，集中做上传校验、查看依赖的数据集/MCP、草稿试跑、启停与一键回滚。

### 5. MCP 扩展（Sorftime、限额、付费确认与缓存复用）
- **扩展现有代查服务**：在 `collectors/agent_mcp_store.py:9-14` 与 `agent/mcp.mjs:4` 新增 `sorftime`，并在 `collectors/agent_mcp.py:116-127` 增加其地址与鉴权头适配（Sorftime MCP 的地址、鉴权与工具清单及西柚返回字段均**未核实**，接入前需单次探活核对）。同时把 `agent_mcp_store.py:109, 116` 写死的 `{'category','product','voc'}` 白名单改为支持动态功能包 ID，按功能包粒度授权。
- **限额与确认**：延续“默认停用、单次上限 0、用户确认后 `/begin` 锁定执行清单、结果不明算已用且不重试”（`docs/Agent经营台-contract.md:64-66`）。另在代查服务补一个**月度总调用硬上限**（当前仅统计 `monthCalls` 未拦截，`agent_mcp_store.py:81-84`），防止功能包增多后超支。
- **跨会话缓存复用**：当前 SQLite 仅按 `run_id` 做单次运行内防重（`agent_mcp_store.py:171-179`）。扩展为按 `(provider, tool, canonical_args_hash)` 查跨会话 `outcome='ok'` 缓存，按工具设默认 TTL（如商品/类目 7 天、评论 14 天）；新增零计费 `/preview-cache` 接口，在确认卡提前告知“可复用几条、新拉几条”，并允许用户勾选强制刷新。

### 6. 仅存当前快照数据的每日留存
- **结论：本阶段就做，尽早上线“轻量日落盘”，暂不做前端趋势页**。历史快照错过就无法补采，而每天一次幂等定时写入成本低且不阻塞底座主线。
- **具体保留项**（每表带北京 `snapshot_date` + `captured_at`，当日重跑幂等覆盖）：
  1. `mart.domestic_inventory_daily_snapshot`：按店铺×仓库×SKU 留国内库存余额与单位（不合并预留）。
  2. `mart.fba_aging_daily_snapshot`：按店铺×仓库×SKU/ASIN 留 FBA 可售/在途/预留及 5 段库龄（不限于现有页面仅算的 AZ01/AZ12，`事实底稿.md:25`）。
  3. `mart.voc_cx_health_daily_snapshot`：留亚马逊买家之声（`product_voice_of_customer`）等级、NCX 率与订单数。
  4. `mart.promotion_calendar_daily_snapshot`：046/047 字段**未核实**（`事实底稿.md:27`），建议前三张先上，核实字段后紧跟补上促销快照。
  - *用户拍板点*：若希望首期尽量少动库，也可先只保留国内库存与 FBA 库龄两张表；代价是买家之声和促销的历史基线推迟积累。

### 7. 本地编写与真实数据试跑（不给数据库密码）
- **离线校验 CLI**：仓库提供 `tools/agent-pack/validate.mjs`，本地秒级检查包结构、数据集 ID、参数与模板合法性。
- **网页草稿试跑（推荐主链路）**：本地打包后上传为 `draft` 状态（不进左侧正式栏，不影响日常使用），直接在经营台用当前登录态跑真实只读数据看报告；试跑时默认支持 `mcpMode: 'cacheOnly'`（只复用缓存、不触发新付费），满意后一键发布启用。全程零数据库密码、零生产 MCP 密钥外泄，且业务人员也能直接试。
- **可选研发补充**：高频调试时本机可起无库 Agent 服务，仅靠临时登录 Cookie 代理调测试/线上只读接口（当前后端无独立只读开发令牌，**未核实**是否需要单加）。

### 8. 分批实施顺序与验收（每批可独立发布验证）
1. **第 1 批（首推）：共享业务数据目录（含挽救 11 个旧查询）+ 每日快照留存**
   - 验收：原有 3 个智能体与旧聊天零回归；`agent/` 单测通过；用只读查询脚本抽检目录返回与工作台页面口径一致；次日核对快照表落库且重跑幂等。
2. **第 2 批：MCP 代查服务扩展（Sorftime、跨会话缓存、按包授权、月上限）**
   - 验收：代查服务单测覆盖缓存命中/过期/月上限/越权拦截；经授权后对三家 MCP 各做 1 次探活核对字段与记账。
3. **第 3 批：声明式功能包后端引擎 + 离线校验 CLI**
   - 验收：用 1 个真实小样例包（如“店铺近30天销售+库龄体检”）走通上传→拒错→草稿试跑→启用→升级→回滚，验证在途任务版本锁定。
4. **第 4 批：通用前端 `<GenericPackagePane>` 与功能包管理页（打通免编译闭环）**
   - 验收：前端构建通过、旧 3 个智能体无回归；在不重新编译前端的前提下，线上/本地直接上传第 3 批样例包并跑出完整报告与导出。
5. **第 5 批：清理旧经营聊天**（待用户确认验收新经营台后执行，11 个查询已在第 1 批保全）。

## 改动范围
- **后端（.NET / 数据库）**：新增 3~4 张每日快照表迁移与定时写入任务；核查并按需补齐 7 大板块少量缺失的只读汇总/日度接口。
- **MCP 代查服务（`collectors/agent_mcp.py`、`agent_mcp_store.py`）**：接入 `sorftime`、动态功能包授权、月度上限、跨会话缓存与 `/preview-cache`。
- **Agent 服务（`agent/`）**：新增 `agent/data/catalog.mjs`（迁入 `business/data.mjs` 的 11 个查询并扩充）、声明式功能包引擎与管理路由；扩展 `server.mjs` 动态注册、`mcp.mjs` 路由与 `report-document.mjs` 通用块；新增 `tools/agent-pack/validate.mjs`。
- **前端（`frontend/src/views/agent/console/`）**：`AgentConsoleView.vue` 支持动态列表；新增 `<GenericPackagePane>`、通用输入/确认卡组件与设置区“功能包管理”页；不改 `ResearchPane`/`VocPane` 现有行为。

## 风险与代价
1. **口径未核实项多**：正式库实际行数、日期覆盖、填充率（`事实底稿.md:3`）、Sorftime MCP 协议、西柚字段、促销 046/047 字段均**未核实**，未查清前不能盲目开放全量包调用。
2. **权限模型偏弱**：在登录态未区分个人之前，依赖管理员登录 + 上传口令防误操作，审计不到具体操作人。
3. **声明式表达天花板**：遇到强定制算法或需写库的功能（类似 VOC 标签入库）仍需正常发版，需提前对齐预期，避免把底座做成复杂低代码平台。
4. **并发名额压力**：当前全服务运行名额上限仅 `limit = 2`（`agent/runtime.mjs:2`），功能包增多后易排队，后续需按服务器负载评估是否调大。

## 明确不做
- 本阶段不做任何具体业务分析功能（不做 ASIN 综合分析页，仅第 3~4 批用极小样例包做底座验通）。
- 不允许功能包携带可执行 JS/Python 代码，不建代码沙箱执行器。
- 不开放功能包直连 PostgreSQL 或自写 SQL；不向任何本地环境分发数据库或 MCP 密钥。
- 不重建第二套 MCP 代理，不替换现有自写模型循环，不重构现有 3 个智能体的专用页面与接口。
- 本阶段不做快照表的历史趋势前端页面，不做复杂用户角色权限体系，不做定时自动推报告的调度系统。
