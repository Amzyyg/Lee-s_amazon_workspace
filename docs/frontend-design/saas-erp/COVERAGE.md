# 现代 SaaS ERP：生产功能与源码覆盖映射

日期：2026-11-06。本文件只复用旧盘点中的功能ID，不复用已撤回的视觉方案。当前交付是生产Vue应用，不是原型。

## 统计与证据边界

- 25个真实路由组件（24业务＋404），79个盘点视图/区域，123个功能ID，10项通用契约。
- 79项不是79个独立路由，也不代表新增79项业务；历史盘点中超出实际接口的描述已在各节纠正。
- 下表列出功能所在入口/组件和关联回归文件；“关联回归”不等于该功能每个路径均已做真实端到端验证。
- 所有入口迁入PageFrame五类ERP布局；原成熟表格/编辑流程保留并统一呈现，未为造型重写业务。
- 真实保存、导入提交、采集、翻译/JEV付费、凭据编辑、全账核准和服务器发布均不在本轮验收范围。
- 运行与最终计数见[实施与验收](./IMPLEMENTATION_ACCEPTANCE.md)。

## overview · /overview

生产入口：[OverviewView.vue](../../../frontend/src/views/overview/OverviewView.vue)。

盘点视图/区域（4）：经营表现、站点贡献、品类贡献、库存快照。

关联回归：[shared-performance.test.ts](../../../frontend/tests/shared-performance.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

“站点贡献/品类贡献”是历史盘点标签，不是已存在的贡献表。保留实际站点/品类筛选、趋势、指标和独立库存快照，未制造贡献统计。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| OV01 | 查询范围 | 日期、站点、展示币种独立应用；库存不跟随销售日期。 | [OvFilterBar.vue](../../../frontend/src/views/overview/OvFilterBar.vue) |
| OV02 | 经营指标与比较 | 销量、GMV、净利润、净利率、广告表现和比较；保留缺值和币种。 | [OvKpiStrip.vue](../../../frontend/src/views/overview/OvKpiStrip.vue) |
| OV03 | 趋势与贡献 | 现有范围筛选、趋势与覆盖；不新增站点/品类贡献表。 | [OvTrendChart.vue](../../../frontend/src/views/overview/OvTrendChart.vue) |
| OV04 | 库存快照 | FBA与国内库存各自时间、单位；不混加重叠余额。 | [OvStockPanel.vue](../../../frontend/src/views/overview/OvStockPanel.vue) |
| OV05 | 业务下钻 | 沿现有精确范围进入销售、广告与库存。 | [OvJumpNav.vue](../../../frontend/src/views/overview/OvJumpNav.vue) |

## anomalies · /overview/anomalies

生产入口：[AnomaliesView.vue](../../../frontend/src/views/anomalies/AnomaliesView.vue)。

盘点视图/区域（3）：周转与库存、广告表现、利润变化。

关联回归：[anomalies.test.ts](../../../frontend/tests/anomalies.test.ts)、[anomalies-page.test.ts](../../../frontend/tests/anomalies-page.test.ts)、[anomalies-cache.test.ts](../../../frontend/tests/anomalies-cache.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| AN01 | 规则筛选 | 直接选择规则、区域与日期；保留原缓存、刷新和取消语义。 | [AnomalyFilterBar.vue](../../../frontend/src/views/anomalies/AnomalyFilterBar.vue) |
| AN02 | 日证据 | 逐日销量、变化、缺日、真实零、库存时间和可售天数。 | [AnomalyEvidence.vue](../../../frontend/src/views/anomalies/AnomalyEvidence.vue) |
| AN03 | 异常与覆盖 | 多规则同命中；partial和不可评估不能当健康。 | [AnomalyQuality.vue](../../../frontend/src/views/anomalies/AnomalyQuality.vue) |
| AN04 | 详情定位 | 保持ASIN、站点与规则上下文进入证据。 | [AnomalyCampaignAsin.vue](../../../frontend/src/views/anomalies/AnomalyCampaignAsin.vue) |

## diagnostics · /overview/diagnostics

生产入口：[DiagnosticsView.vue](../../../frontend/src/views/diagnostics/DiagnosticsView.vue)。

盘点视图/区域（4）：对象筛查、多窗口证据、利润与库存、广告下钻。

关联回归：[business-diagnostics.test.ts](../../../frontend/tests/business-diagnostics.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| DG01 | 诊断范围 | 来源账户/市场/ASIN/日期/币种精确选择、URL恢复。 | [DiagnosticsView.vue](../../../frontend/src/views/diagnostics/DiagnosticsView.vue) |
| DG02 | 多窗口分析 | 概览指标、趋势、规则分布与重点ASIN。 | [BdPeriods.vue](../../../frontend/src/views/diagnostics/BdPeriods.vue) |
| DG03 | 对象证据 | 销量、利润、库存、评论评分及来源覆盖；不伪造成本因果。 | [BdAsinWorkspace.vue](../../../frontend/src/views/diagnostics/BdAsinWorkspace.vue) |
| DG04 | 精确广告链 | 活动→广告组/投放→搜索词/广告位，逐层稳定身份。 | [BdAdExplorer.vue](../../../frontend/src/views/diagnostics/BdAdExplorer.vue) |
| DG05 | 能力状态 | 未开放AI、缺数据与不适用原原因保留。 | [BdAiCard.vue](../../../frontend/src/views/diagnostics/BdAiCard.vue) |

## daily · /operations/daily-review

生产入口：[DailyReviewView.vue](../../../frontend/src/views/dailyReview/DailyReviewView.vue)。

盘点视图/区域（5）：对象清单、销量、利润、广告、全部证据。

关联回归：[daily-review.test.ts](../../../frontend/tests/daily-review.test.ts)、[daily-review-ui.test.ts](../../../frontend/tests/daily-review-ui.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

九指标呈现昨日/D7和原规则结论，不虚构D14指标列；原D14规则/证据窗与完整分支仍保留。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| DR01 | 昨日筛查 | 单账户/市场/分析日/币种，最多2000候选及截断，默认50和原筛选排序。 | [DrScreenTable.vue](../../../frontend/src/views/dailyReview/DrScreenTable.vue) |
| DR02 | 对象切换 | ASIN队列、返回列表、筛选保留、URL精确恢复与经营诊断链接。 | [DrQueueRail.vue](../../../frontend/src/views/dailyReview/DrQueueRail.vue) |
| DR03 | 九项指标 | 九项已有昨日/D7指标及原规则结论；D14只用于原规则/证据，不新增缺失指标。 | [DrYesterdayStrip.vue](../../../frontend/src/views/dailyReview/DrYesterdayStrip.vue) |
| DR04 | 完整规则图 | 所有销量/利润/广告分支、六种状态、主父/额外父、节点来源与遍历。 | [DrPathMap.vue](../../../frontend/src/views/dailyReview/DrPathMap.vue) |
| DR05 | 节点依据 | 服务端标题/详情、全部操作数/单位、父子关系、缺表和内联fallback。 | [DrNodeDetail.vue](../../../frontend/src/views/dailyReview/DrNodeDetail.vue) |
| DR06 | 建议与来源 | 建议按key去重，所有来源节点可回到证据；不执行广告变更。 | [DrActionTray.vue](../../../frontend/src/views/dailyReview/DrActionTray.vue) |
| DR07 | 销售证据 | 逐日数据、9种涨价矩阵、评论/评分及额外返回表不遗漏。 | [DrSalesEvidence.vue](../../../frontend/src/views/dailyReview/DrSalesEvidence.vue) |
| DR08 | 利润库存规划 | 退款/广告加回、区域库存独立时间、规划广告单区别真实归因。 | [DrLossPanel.vue](../../../frontend/src/views/dailyReview/DrLossPanel.vue) |
| DR09 | 广告连续链 | 显式读取当前/首个有效活动→目标→词；取消、去重、不扇出。 | [DrAdChain.vue](../../../frontend/src/views/dailyReview/DrAdChain.vue) |
| DR10 | 两种JEV范围 | 活动整体与精确目标分开；缓存/付费按钮独立，全词分母与未判断份额。 | [DrJevTermsPanel.vue](../../../frontend/src/views/dailyReview/DrJevTermsPanel.vue) |
| DR11 | 证据完整性 | 说明、空/错/加载/不适用/未加载保持；完整有界表不擅自切片。 | [DrEvidenceTable.vue](../../../frontend/src/views/dailyReview/DrEvidenceTable.vue) |

## operations · /operations/:projectId?/:siteCode?/:moduleKey?

生产入口：[OperationsView.vue](../../../frontend/src/views/operations/OperationsView.vue)。

盘点视图/区域（5）：市场流量、Top100、关键词监控、竞品监控、自有ASIN。

关联回归：[operations.test.ts](../../../frontend/tests/operations.test.ts)、[operations-top100.test.ts](../../../frontend/tests/operations-top100.test.ts)、[operations-top100-runtime.test.ts](../../../frontend/tests/operations-top100-runtime.test.ts)、[keyword-monitoring.test.ts](../../../frontend/tests/keyword-monitoring.test.ts)、[keyword-monitoring-export.test.ts](../../../frontend/tests/keyword-monitoring-export.test.ts)、[keyword-monitoring-project-export.test.ts](../../../frontend/tests/keyword-monitoring-project-export.test.ts)、[competitor-monitoring.test.ts](../../../frontend/tests/competitor-monitoring.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

五个模块保持原URL；自有ASIN仍显示未开放原因，未宣称实现其业务。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| OP01 | 项目管理 | 新建/重命名/删除、站点启停；projectId+siteCode严格隔离。 | [OpProjectDialog.vue](../../../frontend/src/views/operations/OpProjectDialog.vue) |
| OP02 | 范围配置 | 关键词增删、主来源与已保存配置；切换取消旧请求。 | [OpSetupDrawer.vue](../../../frontend/src/views/operations/OpSetupDrawer.vue) |
| OP03 | 周市场流量 | 每词ABA周量/排名、指标选择、周表、缺周；Google未接入保留原因。 | [MtPanel.vue](../../../frontend/src/views/operations/market/MtPanel.vue) |
| OP04 | Top100快照 | 类目/来源配置、同日多快照、前一自然日排名比较、父子展开/过滤/排序。 | [Top100Panel.vue](../../../frontend/src/views/operations/top100/Top100Panel.vue) |
| OP05 | Top100运行 | 显式付费刷新/停止，活动中和未配置等门禁保留。 | [Top100Panel.vue](../../../frontend/src/views/operations/top100/Top100Panel.vue) |
| OP06 | 关键词配置 | 词/ASIN组合、监控启停与来源选择，清空配置确认。 | [KeywordMonitoringPanel.vue](../../../frontend/src/views/operations/keywordMonitoring/KeywordMonitoringPanel.vue) |
| OP07 | 关键词历史 | 自然/视频位、日期范围、页码/页内比较、已检查缺日失败和未知区分。 | [KeywordMonitoringPanel.vue](../../../frontend/src/views/operations/keywordMonitoring/KeywordMonitoringPanel.vue) |
| OP08 | 关键词导出 | 单词/全部重排、单站/全站、快捷日期、小图、预览/PNG下载/取消。 | [KeywordExportDialog.vue](../../../frontend/src/views/operations/keywordMonitoring/KeywordExportDialog.vue) |
| OP09 | 竞品观察 | 名单启停、配置、日期快照、商品详情与按日对比。 | [CompetitorMonitoringPanel.vue](../../../frontend/src/views/operations/competitorMonitoring/CompetitorMonitoringPanel.vue) |
| OP10 | 显式采集 | 监控刷新独立付费确认与范围门禁；查看/导出不派发采集。 | [OpRefreshDialog.vue](../../../frontend/src/views/operations/OpRefreshDialog.vue) |
| OP11 | 未开放能力 | 自有ASIN notImplemented、缺配置/来源契约/运行错误真实保留。 | [OpModulePlaceholder.vue](../../../frontend/src/views/operations/OpModulePlaceholder.vue) |
| OP12 | 运行溯源 | 进入对应项目/站点运行记录，不复制密钥管理到项目。 | [OperationsView.vue](../../../frontend/src/views/operations/OperationsView.vue) |

## promotions · /operations/promotion-calendar

生产入口：[PromotionCalendarView.vue](../../../frontend/src/views/operations/promotionCalendar/PromotionCalendarView.vue)。

盘点视图/区域（2）：时间线、活动清单。

关联回归：[promotion-calendar.test.ts](../../../frontend/tests/promotion-calendar.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

现有时间线是促销业务内容，不是全站横向画布；清单与只读详情继续可达。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| PR01 | 促销筛选 | 日期/店铺/商品/类型/状态的已存在筛选。 | [PromotionCalendarView.vue](../../../frontend/src/views/operations/promotionCalendar/PromotionCalendarView.vue) |
| PR02 | 时间定位 | 日历/清单、里程碑、商品图与范围提示。 | [PromotionTimeline.vue](../../../frontend/src/views/operations/promotionCalendar/PromotionTimeline.vue) |
| PR03 | 活动详情 | 准确活动及商品证据；无新增活动/排期编辑。 | [PromotionCalendarView.vue](../../../frontend/src/views/operations/promotionCalendar/PromotionCalendarView.vue) |

## campaigns · /advertising/campaigns

生产入口：[CampaignsView.vue](../../../frontend/src/views/advertising/CampaignsView.vue)。

盘点视图/区域（3）：平铺集合、分类集合、趋势分析。

关联回归：[advertising.test.ts](../../../frontend/tests/advertising.test.ts)、[budgetParity.test.ts](../../../frontend/tests/budgetParity.test.ts)、[ads-global-fixes.test.ts](../../../frontend/tests/ads-global-fixes.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| AD01 | 活动范围 | 广告类型/状态/店铺/站点/品类/ASIN/SKU/日期/币种及不可用选项。 | [AdsFilterBar.vue](../../../frontend/src/views/advertising/components/AdsFilterBar.vue) |
| AD02 | 两种集合 | 平铺/分类，分类独立页码；历史实体无当期表现仍保留。 | [ClassifiedView.vue](../../../frontend/src/views/advertising/campaigns/ClassifiedView.vue) |
| AD03 | 结果与合计 | 服务端全范围排序分页/合计、固定集合的前期比较及列选择。 | [CampaignLedger.vue](../../../frontend/src/views/advertising/campaigns/CampaignLedger.vue) |
| AD04 | 预算与趋势 | 配对日预算使用率/状态证据、11指标趋势与独立尺度、按币种查看。 | [AdsTrendPanel.vue](../../../frontend/src/views/advertising/components/AdsTrendPanel.vue) |
| AD05 | 活动进入 | marketId+campaignId精确下钻，不按名称绑定。 | [CampaignTable.vue](../../../frontend/src/views/advertising/components/CampaignTable.vue) |
| AD06 | 复制与更新 | 复制标识；重新读取与确认后青龙采集严格分开。 | [ReportingRefresh.vue](../../../frontend/src/views/advertising/components/ReportingRefresh.vue) |

## ad-detail · /advertising/campaigns/:marketId/:campaignId

生产入口：[CampaignDetailView.vue](../../../frontend/src/views/advertising/CampaignDetailView.vue)。

盘点视图/区域（6）：广告组、投放、搜索词、全局搜索词、全局投放、广告位。

关联回归：[advertising.test.ts](../../../frontend/tests/advertising.test.ts)、[termParity.test.ts](../../../frontend/tests/termParity.test.ts)、[termSelection.test.ts](../../../frontend/tests/termSelection.test.ts)、[conversion.test.ts](../../../frontend/tests/conversion.test.ts)、[jev-judgements.test.ts](../../../frontend/tests/jev-judgements.test.ts)、[model-translation.test.ts](../../../frontend/tests/model-translation.test.ts)、[ads-global-fixes.test.ts](../../../frontend/tests/ads-global-fixes.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

广告位仍是已有内容区，不强加新tab；五类报表、真实窗口、精确market/campaign/group/family/target身份保留。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| AC01 | 活动身份与范围 | 名称/状态证据/预算/商品及实际币种，日期与URL保留。 | [ContextBand.vue](../../../frontend/src/views/advertising/detail/ContextBand.vue) |
| AC02 | 广告组 | 活动完整组集合，组选择只影响相应投放/词，状态依据可查。 | [ReportTable.vue](../../../frontend/src/views/advertising/detail/ReportTable.vue) |
| AC03 | 目标投放 | keyword/auto/product、family+ID、原表达式、最近竞价、各窗口指标。 | [ReportTable.vue](../../../frontend/src/views/advertising/detail/ReportTable.vue) |
| AC04 | 搜索词窗口 | 按组/投放先限定后聚合，selected/7/14/30和原始词序/重复次数。 | [SearchTermsPanel.vue](../../../frontend/src/views/advertising/detail/SearchTermsPanel.vue) |
| AC05 | 两种全局 | 全局词/全局投放不同范围；关键词选择、同名状态明细与同ASIN活动比较。 | [GlobalPanel.vue](../../../frontend/src/views/advertising/detail/GlobalPanel.vue) |
| AC06 | 广告位 | 位置真实来源、原竞价调整与各窗口；不与其他粒度重复相加。 | [PlacementSection.vue](../../../frontend/src/views/advertising/detail/PlacementSection.vue) |
| AC07 | 跨页选择与复制 | 跨组原子选择、隐藏选择提示、准确身份去重、原词复制。 | [SelectionTray.vue](../../../frontend/src/views/advertising/detail/SelectionTray.vue) |
| AC08 | 只读模拟 | 单词/批量词/批量目标移除和查询比较，完整基准、分组/合并结果、能力门禁。 | [SimulationDock.vue](../../../frontend/src/views/advertising/detail/SimulationDock.vue) |
| AC09 | 缓存优先翻译 | 缓存命中/未知/失败明确；显式翻译才调用供应商，纯ASIN不翻译。 | [TranslationTools.vue](../../../frontend/src/views/advertising/components/TranslationTools.vue) |
| AC10 | JEV核对 | 只读缓存与显式付费判断分开，窗口/身份/未判断/已判断份额。 | [JevJudgementBar.vue](../../../frontend/src/views/advertising/detail/JevJudgementBar.vue) |
| AC11 | 刷新和取消 | 普通重读、显式采集、revision后刷新当前报表；切范围取消旧下游。 | [CampaignDetailView.vue](../../../frontend/src/views/advertising/CampaignDetailView.vue) |

## sales · /sales

生产入口：[SalesView.vue](../../../frontend/src/views/sales/SalesView.vue)。

盘点视图/区域（3）：销售报表、产品表现、同期比较。

关联回归：[sales.test.ts](../../../frontend/tests/sales.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

两个独立数据来源及原有视图选择保留，“同期比较”为原报表能力，不是第三个新来源。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| SA01 | 双来源 | salesAnalysis与productAnalyzeMultiIndex各自数据，不拼接补值。 | [SalesView.vue](../../../frontend/src/views/sales/SalesView.vue) |
| SA02 | 范围与筛选 | 日期/店铺/站点/负责人/品类/ASIN/SKU，当前分类闭包不放大事实。 | [SalesFilterBar.vue](../../../frontend/src/views/sales/SalesFilterBar.vue) |
| SA03 | 指标明细 | 销量/金额/退款/广告/自然等原字段、分组列、排序分页、标识复制。 | [SalesTable.vue](../../../frontend/src/views/sales/SalesTable.vue) |
| SA04 | 全范围比较 | 按币种完整合计、前期比较、FX与覆盖，不能当前页相加充全量。 | [SalesInfoBar.vue](../../../frontend/src/views/sales/SalesInfoBar.vue) |
| SA05 | 手动更新 | 重读和昨日/今日等采集能力确认分离，保留运行状态。 | [SalesView.vue](../../../frontend/src/views/sales/SalesView.vue) |

## goals · /goals/performance

生产入口：[PerformanceGoalsView.vue](../../../frontend/src/views/goals/PerformanceGoalsView.vue)。

盘点视图/区域（4）：目标达成、月度计划、人员设置、审计记录。

关联回归：[performanceGoals.test.ts](../../../frontend/tests/performanceGoals.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| PG01 | 目标总览 | 年/季/月与范围、参与人、销售额/净利润目标、实际与完成率状态；金额CNY。 | [PgDashboardPanel.vue](../../../frontend/src/views/goals/PgDashboardPanel.vue) |
| PG02 | 月度编辑 | 人员×月份销售/利润目标、空/部分/完整、精确小数、校验、未保存保护。 | [PgPlanPanel.vue](../../../frontend/src/views/goals/PgPlanPanel.vue) |
| PG03 | 参与名单 | 年度参与名单，历史人员/停用关系不丢；团队汇总不混未参与。 | [PgRosterSection.vue](../../../frontend/src/views/goals/PgRosterSection.vue) |
| PG04 | 人员身份 | 新增/改名/启停，源账户+历史owner有效期、观察到但未绑定身份。 | [PgPeopleSection.vue](../../../frontend/src/views/goals/PgPeopleSection.vue) |
| PG05 | 目标转移 | 明确月份/目标人/金额/原因，版本核对，历史转出/转入不双计。 | [PgTransferDialog.vue](../../../frontend/src/views/goals/PgTransferDialog.vue) |
| PG06 | 实际值证据 | 截至昨日、按参与月精确历史归属、月汇率、partial/unknown/未开始分开。 | [PgDashboardPanel.vue](../../../frontend/src/views/goals/PgDashboardPanel.vue) |
| PG07 | 审计与冲突 | 人/范围/动作/原因/版本记录、stale冲突不重放写入。 | [PgAuditPanel.vue](../../../frontend/src/views/goals/PgAuditPanel.vue) |

## aging · /inventory/aging

生产入口：[InventoryAgingView.vue](../../../frontend/src/views/inventoryAging/InventoryAgingView.vue)。

盘点视图/区域（2）：库龄分布、资金明细。

关联回归：[inventory-aging.test.ts](../../../frontend/tests/inventory-aging.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

库龄结构图与桶明细按analysis布局重排；没有新增成本/汇率或库存估值算法。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| IA01 | 库存范围 | 最新库存日、仓库/区域/负责人/商品筛选与实际覆盖。 | [AgingFilterBar.vue](../../../frontend/src/views/inventoryAging/AgingFilterBar.vue) |
| IA02 | 库龄结构 | 库龄桶、数量/估值/占比、缺成本与FX；不虚构零。 | [AgingBucketTable.vue](../../../frontend/src/views/inventoryAging/AgingBucketTable.vue) |
| IA03 | 证据明细 | 完整合计/排序分页、准确SKU库存与成本依据。 | [InventoryAgingView.vue](../../../frontend/src/views/inventoryAging/InventoryAgingView.vue) |

## fba · /inventory/fba/:mode?

生产入口：[FbaInventoryView.vue](../../../frontend/src/views/inventory/FbaInventoryView.vue)。

盘点视图/区域（4）：当前库存、库存日账、变动流水、国家分布。

关联回归：[fba-distribution.test.ts](../../../frontend/tests/fba-distribution.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

四个真实模式；distribution只使用最新确认库存，之后事件独立展示，不推算实时余额。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| FB01 | 当前快照 | 账户/仓库/SKU/MSKU/ASIN/FNSKU，完整来源快照/区域/分类/负责人。 | [CurrentStockPanel.vue](../../../frontend/src/views/inventory/CurrentStockPanel.vue) |
| FB02 | 查阅控制 | 筛选/列组/服务端排序分页/详情、真实单位与缺值、未核对筛选。 | [StockRowInspector.vue](../../../frontend/src/views/inventory/StockRowInspector.vue) |
| FB03 | 库存日账 | 期初/收入/支出/期末、实际发布日范围；余额不得跨日相加。 | [DailyLedgerPanel.vue](../../../frontend/src/views/inventory/DailyLedgerPanel.vue) |
| FB04 | 变动流水 | 事件身份/日期/前后余额及类型，事件不合并。 | [MovementsPanel.vue](../../../frontend/src/views/inventory/MovementsPanel.vue) |
| FB05 | 最新国家分布 | 单仓确认库存按存储国家分摊；EU不复制为销售站点库存。 | [FbaDistributionPanel.vue](../../../frontend/src/views/inventory/distribution/FbaDistributionPanel.vue) |
| FB06 | 精确核对 | 余额/同日事件/之后流水/缺日与未匹配分别呈现，stale409要求重读。 | [FbdDetailDrawer.vue](../../../frontend/src/views/inventory/distribution/FbdDetailDrawer.vue) |

## transit · /fba-transit

生产入口：[FbaTransitView.vue](../../../frontend/src/views/fbaTransit/FbaTransitView.vue)。

盘点视图/区域（2）：运输比较、货件明细。

关联回归：[utils.test.ts](../../../frontend/tests/utils.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| TR01 | 窗口范围 | UK/EU、卡航/铁路/海运、30/60天、北京时间昨日截止。 | [TransitFilterBar.vue](../../../frontend/src/views/fbaTransit/TransitFilterBar.vue) |
| TR02 | 时效与样本 | 一票一货件自然日均值、样本量；不按件加权、不混未收货。 | [TransitSummaryTable.vue](../../../frontend/src/views/fbaTransit/TransitSummaryTable.vue) |
| TR03 | 原票据 | 独立明细分页、发货/收货里程碑、取消/缺日期/负时效/关联冲突原因。 | [TransitDetailTable.vue](../../../frontend/src/views/fbaTransit/TransitDetailTable.vue) |

## domestic · /inventory/domestic/:view?

生产入口：[DomesticInventoryView.vue](../../../frontend/src/views/inventory/DomesticInventoryView.vue)。

盘点视图/区域（2）：SKU集合、仓库明细。

关联回归：[domesticSku.test.ts](../../../frontend/tests/domesticSku.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| DO01 | 库存视角 | SKU/仓库两视角和原筛选URL。 | [DomesticInventoryView.vue](../../../frontend/src/views/inventory/DomesticInventoryView.vue) |
| DO02 | 库存字段 | 身份/分类/数量/成本/单位/币种、真实快照和缺数提示。 | [DomesticSkuTable.vue](../../../frontend/src/views/inventory/DomesticSkuTable.vue) |
| DO03 | 精确明细 | 筛选排序分页、原SKU聚合与下钻，不扩增库存。 | [DomesticRowInspector.vue](../../../frontend/src/views/inventory/DomesticRowInspector.vue) |

## reviews · /product-reviews/:source?

生产入口：[ProductReviewsView.vue](../../../frontend/src/views/reviews/ProductReviewsView.vue)。

盘点视图/区域（4）：原因分析、商品评论、退货订单、买家之声。

关联回归：无独立专题套件（见证据边界）；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

四来源视图保留全部原表格和详情；本轮无专属新增售后计算测试，使用入口回归、脚本保全与只读布局检查，不能据此声称逐字段端到端核账。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| RV01 | 范围与产品 | 日期/站点/SKU/ASIN及精确productKeys，选择不扩大范围。 | [ProductReviewsFilterBar.vue](../../../frontend/src/views/reviews/ProductReviewsFilterBar.vue) |
| RV02 | 退货原因 | 原因数量/份额/百分点变化、日周月曲线、同期全部退货分母。 | [OverviewReasonShare.vue](../../../frontend/src/views/reviews/OverviewReasonShare.vue) |
| RV03 | 来源明细 | 评论标题正文星级、退货原因状态处置留言、VoC健康度及四类证据。 | [RecordInspector.vue](../../../frontend/src/views/reviews/RecordInspector.vue) |
| RV04 | 交互与状态 | 商品选择/筛选/排序分页/详情、中文枚举保留原值、无记录与真实0分开。 | [ReviewsTable.vue](../../../frontend/src/views/reviews/ReviewsTable.vue) |

## listings · /listings

生产入口：[ListingsView.vue](../../../frontend/src/views/listings/ListingsView.vue)。

盘点视图/区域（2）：商品集合、父子关系。

关联回归：[listingsShops.test.ts](../../../frontend/tests/listingsShops.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| LI01 | 查找商品 | ASIN/父ASIN/SKU/MSKU/FNSKU、店铺/品类/负责人/状态筛选。 | [ListingsView.vue](../../../frontend/src/views/listings/ListingsView.vue) |
| LI02 | 完整档案 | 图/品牌/价格币种/销售窗口/库存费用/尺寸重量单位/来源。 | [ListingInspector.vue](../../../frontend/src/views/listings/ListingInspector.vue) |
| LI03 | 关联与复制 | 父子组/详情/排序分页/完整标识复制，不新增ERP编辑。 | [ListingsView.vue](../../../frontend/src/views/listings/ListingsView.vue) |

## shops · /shops

生产入口：[ShopsView.vue](../../../frontend/src/views/shops/ShopsView.vue)。

盘点视图/区域（2）：店铺集合、站点关系。

关联回归：[listingsShops.test.ts](../../../frontend/tests/listingsShops.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| SH01 | 店铺范围 | 店铺/站点/国家/仓库/卖家标识与查询筛选。 | [ShopsView.vue](../../../frontend/src/views/shops/ShopsView.vue) |
| SH02 | 查阅与复制 | 排序分页与完整ID复制；只读、不新增店铺创建编辑。 | [ShopsView.vue](../../../frontend/src/views/shops/ShopsView.vue) |

## personnel · /sales-personnel

生产入口：[SalesPersonnelView.vue](../../../frontend/src/views/salesPersonnel/SalesPersonnelView.vue)。

盘点视图/区域（4）：月度分配、原始行、导入与导出、人员名单。

关联回归：[sales-personnel.test.ts](../../../frontend/tests/sales-personnel.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

导入/映射/预览/提交/原包导出仍走原流程。此次浏览器不执行提交、保存或文件下载；文件保全主要由原源码和离线回归保障。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| SP01 | 人员与组 | 目标组、已知/勾选/待确认人员，新增人员确认/全选/清除。 | [SpSettingsDialog.vue](../../../frontend/src/views/salesPersonnel/SpSettingsDialog.vue) |
| SP02 | 月度数据 | 月份切换/重读、SKU或ASIN分组/过滤/异常、服务端原始冲突标记。 | [SalesPersonnelView.vue](../../../frontend/src/views/salesPersonnel/SalesPersonnelView.vue) |
| SP03 | 批量调配 | 行/站点/整组/筛选集合选择、隐藏选择提示与明确新运营。 | [SpSelectionBar.vue](../../../frontend/src/views/salesPersonnel/SpSelectionBar.vue) |
| SP04 | 上月核对 | 同组/SKU/ASIN/店铺/站点精确匹配，matched/missing/conflict不混。 | [SpTable.vue](../../../frontend/src/views/salesPersonnel/SpTable.vue) |
| SP05 | 原列编辑 | 加载准确revision快照后新增/编辑/删除行，保留全部columns/cells顺序。 | [SpRowDialog.vue](../../../frontend/src/views/salesPersonnel/SpRowDialog.vue) |
| SP06 | 月份删除 | 精确月份和revision确认，未知提交结果不重放。 | [SpConfirmDialog.vue](../../../frontend/src/views/salesPersonnel/SpConfirmDialog.vue) |
| SP07 | XLSX预览 | 20MB/扩展名/空文件、sheet/header、必填/重复字段映射、错误与样例。 | [SpImportDialog.vue](../../../frontend/src/views/salesPersonnel/SpImportDialog.vue) |
| SP08 | 导入决策 | 重复月拒绝/覆盖/追加、保留与过滤行、新人员、版本检查后明确提交。 | [SpImportDialog.vue](../../../frontend/src/views/salesPersonnel/SpImportDialog.vue) |
| SP09 | 原格式导出 | 月份选择、原包公式缓存/样式/批注、多个来源ZIP、取消/错误/文件名。 | [SpExportDialog.vue](../../../frontend/src/views/salesPersonnel/SpExportDialog.vue) |
| SP10 | 冲突保护 | stale409禁写直到刷新；写操作绑定详情版本不是最新页面版本。 | [SalesPersonnelView.vue](../../../frontend/src/views/salesPersonnel/SalesPersonnelView.vue) |

## data · /data/:datasetId?

生产入口：[DataExplorerView.vue](../../../frontend/src/views/data/DataExplorerView.vue)。

盘点视图/区域（3）：数据集目录、字段契约、记录浏览。

关联回归：[dataExplorer.test.ts](../../../frontend/tests/dataExplorer.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| DT01 | 目录查找 | 授权数据集目录/搜索/描述及范围/状态。 | [DatasetCatalog.vue](../../../frontend/src/views/data/DatasetCatalog.vue) |
| DT02 | 字段契约 | 列名/类型/含义/来源，嵌套结构与缺失说明。 | [DataExplorerView.vue](../../../frontend/src/views/data/DataExplorerView.vue) |
| DT03 | 记录取证 | 有界分页记录、完整单元格查看/复制与重读；不开放SQL或秘密。 | [RecordPreviewGrid.vue](../../../frontend/src/views/data/RecordPreviewGrid.vue) |

## mcp · /mcp

生产入口：[McpBrowserView.vue](../../../frontend/src/views/mcp/McpBrowserView.vue)。

盘点视图/区域（4）：所有接口、西柚、卖家精灵、Sorftime。

关联回归：[operations-shared-services.test.ts](../../../frontend/tests/operations-shared-services.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| MC01 | 接口目录 | 本地catalog，提供方/分类/文本与字段搜索，全部匹配条目。 | [McpBrowserView.vue](../../../frontend/src/views/mcp/McpBrowserView.vue) |
| MC02 | 输入输出 | 嵌套路径、required未知、Schema/REST关联、来源/摘录与缺口。 | [McpFieldTable.vue](../../../frontend/src/views/mcp/McpFieldTable.vue) |
| MC03 | 费用说明 | credits/request/调用消耗原单位/估计条件，目录可见不等于可调用。 | [McpSummaryTable.vue](../../../frontend/src/views/mcp/McpSummaryTable.vue) |

## collection · /collection

生产入口：[CollectionView.vue](../../../frontend/src/views/collection/CollectionView.vue)。

盘点视图/区域（3）：可用能力、当前状态、历史运行。

关联回归：[collection.test.ts](../../../frontend/tests/collection.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| CL01 | 能力与状态 | 单一服务端门禁、运行状态/时效/不可用原因。 | [CollectionTaskRow.vue](../../../frontend/src/views/collection/CollectionTaskRow.vue) |
| CL02 | 显式触发 | 固定能力、范围、代价与确认，activeRun拒绝，查看不启动。 | [CollectionTaskRow.vue](../../../frontend/src/views/collection/CollectionTaskRow.vue) |
| CL03 | 运行记录 | 历史分页/明细、时间窗/阶段/错误与重读；不盲重试。 | [RunLifecycle.vue](../../../frontend/src/views/collection/RunLifecycle.vue) |

## credentials · /mcp-services/credentials

生产入口：[McpCredentialsView.vue](../../../frontend/src/views/mcpServices/McpCredentialsView.vue)。

盘点视图/区域（2）：提供方密钥、配置记录。

关联回归：[operations-shared-services.test.ts](../../../frontend/tests/operations-shared-services.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

只验脱敏列表布局，不进入凭据编辑或读取私有文件。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| CR01 | 全局密钥环 | 按提供方、优先顺序/启用状态/掩码；不绑定项目站点。 | [McpCredentialList.vue](../../../frontend/src/views/mcpServices/McpCredentialList.vue) |
| CR02 | 安全修改 | 新增/修改/停用/删除，空输入规则、错误与确认；不回显明文。 | [McpCredentialForm.vue](../../../frontend/src/views/mcpServices/McpCredentialForm.vue) |
| CR03 | 职责边界 | 保存不自动探测供应商、不因浏览而付费。 | [McpProviderCard.vue](../../../frontend/src/views/mcpServices/McpProviderCard.vue) |

## activity · /mcp-services/activity/:tab?

生产入口：[McpActivityView.vue](../../../frontend/src/views/mcpServices/McpActivityView.vue)。

盘点视图/区域（2）：运行记录、调用用量。

关联回归：[operations-shared-services.test.ts](../../../frontend/tests/operations-shared-services.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| RU01 | 范围筛选 | 提供方/接口/模块/项目/站点/日期/状态，含已删除/停用范围。 | [McpActivityFilters.vue](../../../frontend/src/views/mcpServices/McpActivityFilters.vue) |
| RU02 | 运行证据 | 记录详情/分页/渠道/时间窗/状态/错误，不新增任务管理。 | [McpRunsTable.vue](../../../frontend/src/views/mcpServices/McpRunsTable.vue) |
| RU03 | 原生用量 | 按单位分组，estimated/confirmed/unknown/notCharged分开，不能跨单位求和。 | [McpUsageGroups.vue](../../../frontend/src/views/mcpServices/McpUsageGroups.vue) |

## models · /settings/api-keys

生产入口：[ModelSettingsView.vue](../../../frontend/src/views/modelSettings/ModelSettingsView.vue)。

盘点视图/区域（3）：翻译模型、JEV模型、翻译自动化。

关联回归：[model-translation.test.ts](../../../frontend/tests/model-translation.test.ts)、[translation-automation.test.ts](../../../frontend/tests/translation-automation.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

只验脱敏列表，不打开秘密编辑；自动化状态读取不等于实际模型执行验收。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| MD01 | 用途与凭据 | translation/JEV分开，渠道/baseURL/model/掩码/启用/优先级。 | [ModelSettingsView.vue](../../../frontend/src/views/modelSettings/ModelSettingsView.vue) |
| MD02 | 配置操作 | 新增/复制配置/编辑/上下排序/启停/删除、URL校验/明确保存。 | [ModelSettingsView.vue](../../../frontend/src/views/modelSettings/ModelSettingsView.vue) |
| MD03 | 自动化状态 | 同步状态、处理账本/各渠道/冷却/错误；implemented不等于已就绪。 | [TranslationAutomationPanel.vue](../../../frontend/src/views/modelSettings/TranslationAutomationPanel.vue) |
| MD04 | 同步与执行 | 同步重试不重复保存；立即运行独立确认可能产生模型费用，查看不调用。 | [TranslationAutomationPanel.vue](../../../frontend/src/views/modelSettings/TranslationAutomationPanel.vue) |

## not-found · /:pathMatch(.*)*

生产入口：[NotFoundView.vue](../../../frontend/src/views/NotFoundView.vue)。

盘点视图/区域（1）：恢复入口。

关联回归：[shell-navigation.test.ts](../../../frontend/tests/shell-navigation.test.ts)；共同入口与展示契约：[erp-presentation.test.ts](../../../frontend/tests/erp-presentation.test.ts)。

保留现有查询、结果、状态和深层流程，布局和组件呈现按现代ERP统一。

| ID | 功能 | 保全口径 | 具体源码入口 |
|---|---|---|---|
| NF01 | 恢复访问 | 保留错误说明、返回/导航入口；无静默伪造成功页面。 | [NotFoundView.vue](../../../frontend/src/views/NotFoundView.vue) |

## 十项通用契约

| ID | 契约 | 本轮证据/边界 |
|---|---|---|
| G01 | 数据与身份：账户/市场/对象/项目/站点/目标family完整身份；名称不是关联键。 | 业务API/types与Vue业务脚本保全；广告、termSelection、daily-review、sales-personnel回归。 |
| G02 | 日期与币种：每模块实际时间窗、业务日、币种/FX、分母与粒度不变。 | utils/sales/advertising/performanceGoals/fba-distribution既有测试；未修改格式、计算、日期codec或FX请求。 |
| G03 | 原字段全保留：设计代表列不是删列许可；原types/列配置/服务端动态表列与全部cells均迁移。 | 列配置、types、动态证据表脚本保持；DrEvidenceTable、XLSX原列流程未删。保护检查不替代逐列真实核账。 |
| G04 | 请求生命周期：取消/去重/重读/缓存/分页排序语义保持；导航开合不隐式预取或采集。 | useRequest、shared-performance、anomalies-cache、keyword-monitoring及迟到响应回归；无新存储/预取/缓存。 |
| G05 | URL兼容：原路由与查询键兼容；首页及历史重定向保持，不隐式全局套用范围。 | shell-navigation、codecs、advertising持久地址回归；router只改meta说明。 |
| G06 | 完整状态：加载/空/错误/partial/未知/不适用/未开放/版本冲突/未保存/完成均有新去向。 | 保留DataState/StateNotice及原unknown、partial、stale、disabled原因；ERP空态不补0。 |
| G07 | 动作边界：读取、配置写、业务写、采集、缓存读取、付费判断各自明确确认。 | 原确认/门禁/handler不改；浏览器只读，未执行真实业务写或付费。 |
| G08 | 导入导出：只重设计流程，不改XLSX/PNG文件内容、顺序、来源与格式保全。 | sales-personnel、keyword-monitoring-export/project-export离线回归；真实文件下载/Excel视觉未验。 |
| G09 | 无新业务：不新增任务、AI总结、收藏报表、审批流或计算指标；仅已有能力。 | 559基线保护；设计假设与真实能力冲突时以真实能力为准，未新增业务接口、统计或依赖。 |
| G10 | 无障碍与响应：完整中文、原值可达、键盘焦点、错误定位、长表局部滚动，不用截断代替证据。 | shell-navigation、daily-review-ui、tabs-sticky-presentation、erp-presentation；同源iframe三档测量，不等同真实移动设备或完整无障碍认证。 |
