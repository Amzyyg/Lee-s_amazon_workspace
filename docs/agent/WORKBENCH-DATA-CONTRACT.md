# Agent 工作台只读数据契约

批准依据：`.pi/plan/agent-全业务只读查询-续接实施与本机启用-20261108-1052.md`。实现范围仅本项目 Agent 和既有 frontend；不改 .NET、SQL、依赖或采集。动态进度以 [PROGRESS](./PROGRESS.md) 为准。

## 访问与执行

- 会话宿主字段 `dataAccess: none | asin | workspace`。旧字段缺失按有无 businessScope 恢复原权限，不自动扩权；workspace 不持有伪造 ASIN。
- 新会话显式选择 workspace；旧普通会话 PATCH `{dataAccess:'workspace',confirmWorkspaceAccess:true}`，保留历史。已有 ASIN 会话不转全工作台，须新建。运行期间拒绝修改。
- workspace 只注册 `workbench_catalog`（本地操作目录）和 `workbench_query`（固定只读操作）。ASIN 会话保持原四工具，普通会话无工具。角色／知识／记忆／Skills 不授予权限，也不自动选入其他范围资料。
- 权威机器目录：`agent/src/workbench-catalog.mjs`。路径、方法、参数schema、返回顶层字段、默认值和超时在同一处；模型不能传 URL／SQL／请求头。`parametersJson` 必须通过每操作schema，未知字段拒绝。
- 固定经回环 Vite5174访问原业务API；重定向拒绝、无自动重试。每轮业务HTTP次数、模型步数和整体运行时限取自发送时的运行限额快照（默认60次／32步／600秒，各字段可设null关闭该应用级限制；见[运行限额契约](./RUN-LIMITS-CONTRACT.md)），选项／分页计入业务HTTP；单次请求30秒，广告／诊断45秒。
- 请求列表默认50行且不超过50，遵守源25／50固定分页约束。响应最多2MiB，模型数据120KB、完整证据130KB。业务数组最多50项；决策分支、缺失日期、汇总及口径元数据最多400项，仍受字节上限；任何裁剪列出准确路径。无分页源不伪造下一页。
- 不纳入写入、导入、外部MCP、采集、翻译／JEV推理、配置、原始数据预览、任意文件或服务器操作。

## 销售默认口径

“昨天销量”使用 Asia/Shanghai 前一完整自然日，宿主生成日期（不是最新有数日）；默认 `sales_salesAnalysis`、`units`件数、ASIN粒度、原币。另一来源单独操作，不能合并。

查询回显逐字段核对，要求来源／粒度／后台totals／覆盖存在。全量取后台totals，不以当前页求和。原币分组互斥，件数可在所有值已知时相加，金额不跨币种加；缺失不补0。匹配行数不等于“有销量ASIN数”，查询不自动排除0。asOf为发布时间，retrievedAt为读取时间。

## 唯一覆盖表

下表为操作组，精确名称／参数以机器目录为准。所有操作返回独立 `kind:workbench` 证据；“真实读取”仅代表列明样本，不代表所有日期／组合或全账验收。

| 域／操作 | 实际处理器 | 源码覆盖 | 真实读取与缺口 |
|---|---|---|---|
| 销售：sales_options、sales_salesAnalysis、sales_productAnalyzeMultiIndex | SalesQueries | 选项、汇总、排序分页、日期／店铺／站点／人员／类目／ASIN或SKU | 已验昨日全店、店铺48排名；第二销售来源未真实验 |
| 广告：ads_options、overview/campaigns/categories/category_campaigns/sections | AdvertisingQueries、AdvertisingWorkflowQueries | 概览、活动、分类、分区 | 已验昨日活动；其余组合未穷举 |
| 广告：ads_detail、adGroups/products/keywords/targets/searchTerms/placements、windows/budget/usage、term_groups/term_items | AdvertisingDetailQueries、AdvertisingWorkflowQueries、AdvertisingTermQueries、BudgetUsageQueries | 详情、六子表、窗口、预算、原词／分组证据 | 已验真实活动预算；其余下钻离线／源码，保留精确父级参数与共享归属提示 |
| FBA：fba_options/current/daily/movements | FbaInventoryQueries | 当前库存、日账、流水 | 当前库存真实25/980；历史流水未真实验，不将当前余额当历史 |
| 国家分布：fba_distribution_options/distribution/detail | FbaDistributionQueries、FbaDistributionContracts | 精确账户＋仓库池＋快照版本、国家库存及账本下钻 | 已验选项及单仓17行；明细未真实验 |
| 库龄／国内仓／在途：inventory_aging、domestic_options/query/skus、fba_transit | InventoryAgingQueries、DomesticInventoryQueries、FbaTransitQueries | 原已发布口径 | 国内仓25/8634已验；其他仅源码／离线 |
| 经营：overview、anomalies、diagnostic_options/dashboard/asin/advertising、review_dashboard/asin/advertising | OverviewQueries、OverviewAnomalyQueries、BusinessDiagnosticsQueries、DailyReviewQueries／Advertising | 现有规则、分支和证据，不复制规则 | 总览和单ASIN复盘已读；其他组合未穷举 |
| 商品：shops、listing_options/listings、reviews_options、products_reviews/returns/voc | ShopListingQueries、ProductReviewQueries | 店铺、刊登、三独立反馈来源 | 店铺20条、昨日退货4条（partial）已验；其他未真实验 |
| 市场：operations_options、market_traffic、top100_snapshots/snapshot、keyword_ranks、competitor_products、promotions | OperationsQueries、Top100Queries、KeywordMonitoringQueries、CompetitorMonitoringQueries、PromotionCalendarQueries | 既存项目选项、周数据、榜单、排名、竞品、促销 | 项目选项、单日Top100和竞品查询已验；周数据须提供已知keywordIds，安全发现入口缺失，见下文 |
| 目标／人员：goal_options/roster/plan/dashboard、personnel_months/rows | PerformanceGoalQueries、SalesPersonnelQueries／Store | CNY目标实际、历史归属、月度人员明细 | 目标看板、月份已验；其他仅源码／离线 |
| 新鲜度／采集状态 | 各业务响应发布时间、coverage、missingDates、freshness | 保留已发布数据新鲜度 | **实时采集状态未接**：collection/status 与 collection/runs 会调用调度对账；不得冒充纯只读 |

### 明确排除与发现缺口

- `CollectionScheduler.GetHistoryAsync` 调用 `ReconcileAsync`，状态也检查调度器；读取可触及远端并更新账本。两入口均未纳入。
- `OperationsQueries.ReadScope` 调用 `ReconcileOpenAsync`；运营范围／关键词选项入口未纳入。`market_traffic` 仍可用已知关键词ID读取，不能声称自然语言自动发现已全部打通。
- Top100配置／监控运行查询中的同类对账入口均未纳入；只读已存快照，不刷新。
- 只读目录不是所有数据库字段／所有页面操作。列表或选项超过50项会显式裁剪，未提供通用全库扫描或任意分页兜底。

## 证据与前端

`EvidenceRef` 为 ASIN／Workbench 联合类型。工作台引用含 id、operation、domain、endpoint、结构化query、retrievedAt、generatedAt、completeness、projection（行数／分页／截断路径）、source；scope/link为null。原响应经选定字段与敏感字段剔除后保存，复杂来源对象留在data。无业务API重新读取的已保存证据入口保持。

助手basis保存本轮dataAccess、实际启动工具和新增证据ID；旧basis无新字段时不改写历史。对话顶部直接提供“数据权限”按钮，用户点击本身即明确允许此会话读取工作台业务数据，不再要求侧栏勾选或二次确认。已有普通会话仅发送一次带confirmWorkspaceAccess的PATCH，读回成功才显示已启用；失败直接显示在对话中，不自动重试。新草稿点击只保存本次授权意向，并随首条消息或显式资料操作创建会话时传dataAccess=workspace，不立即创建会话或发模型请求；切换会话清未提交授权、拒绝迟到结果。已绑定ASIN的范围不自动扩大、运行中不修改，角色限制和独立知识库开关保持。页面不自动查询经营接口。

## 验收记录（2026-11-08）

- 后端受影响M2／Authoring／Library＋初版工作台29/29；最终新增工作台11/11，含真实Pi SDK离线调用、权限升级／隔离、12次上限、昨日边界、投影与取消／错误。
- 前端Agent范围255/255、测试类型及最终build通过；既有大包提示。构建不代表视觉／浏览器交互验收，浏览器未使用。
- 17份已存真实响应经过生产后端workbench工具→生产前端证据解析器全部通过；接缝无新增HTTP／模型调用。
- 真实业务HTTP累计23次（18次定向读取＋3次模型问题共5次读取），预算30；真实模型3个问题，预算已用完，无自动重试／换渠道。模型临时验收会话保存在scratch，与原用户会话隔离。
- 真实模型：昨日2026-11-07全店230件（EUR154／GBP69／SEK6／PLN1）；店铺48总63件、前五排名；FBA当前25/980，关键数字与保存证据一致。
- 模型样本出现不严谨表述：将匹配行称“有销量”、笼统否定不同库存身份汇总、混淆asOf与读取时间。已增加明确口径提示；**修改后未再次真实模型验收**，不声称质量全面通过。
- 首次模型验收因未设全局默认而在发送前失败，之后复用现有会话公开selection；临时账本BOM在读取前失败后修正。二者未发生模型调用／业务读取，已在临时回执记录，不改用户默认设置。
- 本机启用与原配置／会话字节保留已验，Authoring后端一并加载；无业务写入、采集、浏览器、Git或服务器操作。当前进程与最终加载结果见PROGRESS。

临时详细回执位于本会话scratch的 `workbench/`：`live-ledger.json`、`live-first.log`、`live-second.log`、`model-1..3.json`、`backend-final.log`、`frontend-agent.log`、`types-final.log`、`build.log`、`seam.log`、`activation-before/after.json`。不把含真实经营数据的临时响应复制进公开交付目录。
