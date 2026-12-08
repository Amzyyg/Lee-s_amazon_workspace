# Claude v1.1／v1.2 完整落地记录

本文件记录本轮实际运行与证据，不以旧设计阶段的WAITING或子代理报告代替运行状态。目标为完整批准方案，不新增ERP交易功能、AI或生产认证。浏览器仍未获授权，视觉／键盘／响应式实机验收未执行。

## 当前实施对应表

| 批准范围 | 实际路径／实现 | 当前证据及边界 |
|---|---|---|
| 五模块骨架、导航、响应式、表格、抽屉、空值与缺失状态 | `frontend/src/components`、`views`、`styles`，保持Claude批准结构 | 已有v1.1＋v1.2源码；本轮Vite构建通过，未浏览器验收 |
| 数据目录、schema、预览、完整单元格、保护状态 | `backend/Modules/DataQueries.cs`、`frontend/src/api/dataExplorer.ts` | 当前新库实际适配器检查通过，非任意SQL |
| 广告列表、分类、详情六子表、趋势、合计、证据 | `AdvertisingQueries.cs`、`AdvertisingDetailQueries.cs` | 当前运行新构建，新库真实适配器检查通过 |
| F-ADV-51 ASIN选项和同市场关联活动 | `AdvertisingTermQueries.cs`、`useAsinBinding.ts`、批准选择器／RelatedScopePanel | 真实ASIN/关联请求通过；6项离线绑定检查通过；草稿与应用范围独立 |
| F-ADV-52 搜索词7／14／30日窗口与分开／合并身份 | `AdvertisingTermQueries.cs`、`TermTable`／`WindowLens`／`WindowTotalsTable` | 当前构建两种身份的真实窗口请求均通过；窗口不增加主周期人群，缺失不补0 |
| F-ADV-53 预算使用率 | `BudgetUsageQueries.cs`、`BudgetUsagePanel` | 新库当前／上周期真实请求通过；预算0和缺失独立，不回填预算 |
| F-ADV-54 无targetId搜索词及四类只读模拟 | `SimulationRules.cs`、Terms选择与SimulationDrawer | 无targetId单条／批量移除、queryCompare、批量target移除真实请求通过；无ERP写入 |
| 两种销售来源与字段覆盖 | `SalesQueries.cs`、`SalesView` | 两来源真实适配器检查通过，来源不混并 |
| 店铺、Listing、分组、费用／尺寸／重量 | `ShopListingQueries.cs`、`base_project.py`、`mart.shops`／`mart.listings_enriched` | 009／028新快照已真实投影：20店铺、4096 Listing及属性，旧发布指针原子替换、重复0 |
| F-COL-01—11 三固定窗口、状态、历史、防重叠 | `CollectionScheduler.cs`、`CollectionQueries.cs`、`fixed_window.py`、原CollectionView | 113／114／115已部署为禁用@once并接通按钮；115实例289完整18范围成功，三能力恢复可用；另外两窗口未重复实际抓取 |

## 已完成运行核对

- 当前新构建已激活到本机5080，前端5174保持运行，新数据库连接不变。
- 基础五模块29项真实适配器检查：29通过，证据`private/51-adapter-results.json`。
- v1.2广告补充11项真实适配器检查：11通过，证据`private/new-server/112-parity-results.json`。
- 前端Vite构建通过：`tmp/112-frontend-build.log`；存在大于500KB的构建分块警告，未做需求外优化。
- .NET新构建通过：`tmp/112-backend-final.log`。
- 固定窗口规划6项离线检查：`tmp/112-fixed-runner-check.log`。
- DeepSeek API的6组定向伪传输检查通过；父核对后修正日志路径、缺失错误数组不得判成功、重叠任务状态等具体契约问题。没有审计代理或全项目测试。

## 最终运行结果

1. 固定窗口115／实例289已exit0，最终回执18 expected／18 raw published／18 core projected，errors为空。API历史为succeeded，窗口2026-10-23—24、progress=1。
2. 青龙PUT run的成功回复只有code200、没有data字段：已按真实协议修正并部署；仍通过实例差集关联，不从提交响应猜实例ID。原验证运行中的历史警告作为真实提交过程记录保留，不人工抹除。
3. 009店铺任务2／实例303、028 Listing任务13／实例302均exit0，107自动投影到core。raw批次38357／38358与core当前指针一致，Listing属性4096条，重复身份0。
4. 最终4项受影响适配器检查通过；前端5174代理健康／采集状态／Listing查询均HTTP200。证据`private/new-server/112-final-integration.json`、`98-base-projection-verify.log`、`112-delivery.json`。
5. 代码与运行配置已落地，所有批准模块不再等待缺失后端；但未把未运行的浏览器验收、另两按钮真实大范围采集、全部历史覆盖或08:39首轮时效算作已通过。

## 不在批准交付范围或尚未获准的验证

- AI、ERP增删改、任意SQL／shell、生产认证仍属于原方案明确排除项，不借完整落地擅自增加。
- 不调用浏览器；不能宣称视觉、键盘焦点和所有屏幕尺寸已实机验收。
- 历史补采仍按用户要求后置；功能完整不等于历史数据全部补齐，也不等于Amazon当日数据已最终结算。
