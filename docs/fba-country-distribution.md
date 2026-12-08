# FBA 亚马逊库存分布

## 当前阶段

2026-11-05 17:07本地启用后，用户明确“推送到服务器部署”；17:28服务器版本`fix-20261105T092301Z`已启用，旧版保留。新接口、生产前端parser及公网匿名401通过；浏览器未验。业绩目标导航已恢复，现有 `/goals/performance` 页面与业务逻辑未改。

实施分工为主代理总体方案/后端、Claude Opus全部前端；服务器发布由主代理执行。不改原FBA三个TAB/目标业务，不新增采集、迁移或付费调用，不做浏览器验证。

## 已确认口径

- 用户选择“最新日账确认库存（推荐）”：主数值只取最新有记录的日账期末余额；较新的流水单列，不累计推算到主库存。
- 2026-11-05实际样本：177日账最新有余额日2026-11-03，180事件到2026-11-04；两接口11-04已发布不等于177已有11-04库存。必须区分报表日期与发布时间，不把晚一天空切片补成全零。
- 国家是库存报表的库存所在国，不是销售站点专属额度；已存国家CZ/DE/ES/FR/GB/IT/PL/SK。EU仓库不按市场映射复制库存。
- “可售状态库存”来自disposition=`SELLABLE`的ending_balance；不是107的available，不保证等于扣预留后的实时可立即销售数。不以当前107补值，不从零开始累加180事件。
- 一个查询固定一个来源账户＋一个库存仓库池；仓库各自独立取最新日账有记录日，搜索/翻页不能改变该日期。不同日、不同账户、不同仓库不混成一个合计。
- 商品按来源账户/仓库/SKU/MSKU/ASIN/FNSKU/sourceMsku完整身份聚合；国家、状态保留为明细。仅相同原始位置(batch_id,page_no,ordinal)去重，不能按商品名或ASIN删真实记录。
- 可售/其他状态/总量使用报表真实数；其他含非SELLABLE及未标状态，不能把未知状态称作明确不可售。无该状态记录为null，有真实0保留0。字段缺失时相关合计为null，不能用已知小计冒充完整合计。国家占比以本商品已报告SELLABLE合计为分母；没有正且完整分母时不显示百分比。
- 仓间在途独立展示，不再加进期末余额；数量沿用报表单位，不擅自把一个销售单位换算成多个实物件。

## 数据源及只读发现

已安装0011中的 `mart.fba_daily_ledger`（177）、`mart.fba_movement_event`（180）、`mart.fba_publications`。无需迁移或改采集。

本轮通过本地5174代理各读取raw预览第1页5行，并定位非空业务项；原始样本有country/disposition/reportDate/startingWarehouseBalance/endingWarehouseBalance、quantity/fulfillmentCenter/eventType/referenceId。另读取原FBA近30天各25行按reportDate降序，查到日账14337条/事件7537条、上述最新业务日期；这是有界发现，不是全量核账。目标options GET200证明原功能仍在。

发现回执在本会话scratch `fba-country-discovery/`。PowerShell首次POST被本地认证拒绝401；改用Node fetch加同源Origin的网页式JSON请求后200，未读/改凭据。

## 新增API契约（全部GET）

DTO在 `backend/Modules/FbaDistributionContracts.cs`，JSON按camelCase序列化；数量字符串或null，比率小数number或null，日期YYYY-MM-DD。

1. `/api/inventory/fba/distribution/options` → `FbdOptions`：scopes为真实来源账户＋库存仓库组合，默认前端选一个，不提供跨仓总和。options的snapshotVersion为`options-only`，不得用于详情；详情必须使用列表返回的版本。
2. `/api/inventory/fba/distribution/query?sourceAccount&warehouseId&text&page&pageSize` → `FbdList`。page默认1，pageSize默认50，可25/50/100/200；text搜索SKU/MSKU/ASIN/FNSKU/品名，最多200字符。默认可售降序，未知置后，再按稳定身份排序；本版不新增自定义排序。
3. `/api/inventory/fba/distribution/detail?sourceAccount&warehouseId&key&snapshotVersion` → `FbdDetail`。key原样使用列表返回的完整身份键，不自行解析或重新拼；snapshotVersion原样来自列表scope。快照变化409，需刷新列表，不能拼旧库存与新细节。

### 展示字段

- scope：账户/仓库/仓名、reportDate（确认库存日）、latestMovementDate、两类latestPublicationDate与publishedAt、snapshotVersion。选项中的版本仅供参考，以列表为准。
- list：queryEcho、rows、totalRows、totals、state=`complete|partial|empty|unavailable`、warnings、generatedAt。totals是本次搜索命中商品的全量汇总，不是当前页小计。每个product带identity、名称、sellable/other/total、countries[]；国家的sellableShare与缺字段标记由后端计算。
- detail.ledger：确认日原始余额行，保留country/disposition、期初/期末/netChange、flows（receipts/customerShipments/customerReturns/vendorReturns/warehouseTransfers/found/lost/damaged/disposed/otherEvents/unknownEvents）、inTransitBetweenWarehouses。
- detail.movements：从确认日到该仓最新事件日的当前商品真实事件，period=`snapshotDay|afterSnapshot`；按日期降序。后者必须标为“日账之后，未计入确认库存”。每行保留国家/状态/事件/正负数量/履约中心/参考编号/原因/已对账及未对账字段。最多展示200行，totalMovementRows与movementsTruncated说明未展示部分；不可据截断行重新计算后端对账。
- detail.reconciliation：同确认日、同国家/状态的期末-期初，与当日事件数量合计并列，difference=日账净变动-事件净变动；state=`matched|difference|insufficient`。只是算术核对，不代替亚马逊确认。事件覆盖不完整时不补无事件0；新流水不进入这笔日账核对。
- movementCoverage：从确认日到最新事件/发布日范围的缺日证据。新事件缺失或缺金额不推算库存。
- 超过20000个必要源行时明确503 readLimit，不以截断数据给库存合计或国家占比。

## 前端范围

FBA第四个“亚马逊库存分布”TAB已实现于 `/inventory/fba/distribution`，复用已有mode路由；前三个TAB与原API契约保持。单仓选择、商品搜索、最新库存日/流水日期、紧凑全命中合计、商品表→国家数量及占比条→余额与变动联动抽屉。新页调用独立接口，URL使用`b.`前缀；分页遇版本变化要求从第1页刷新，详情409提供刷新入口。前端不计算库存、份额或对账状态。

恢复既有“目标管理”分组及业绩目标页面入口（优先沿用已有文案/路由，放运营仓之后、基础资料之前），不移动或重写目标业务页。前端验证只针对本模块/必要导航与FBA受影响部分，最后一次构建；不运行目标业务全套测试。

## 实施及验证结果

- 后端新增 `FbaDistributionContracts.cs`、`FbaDistributionCalculator.cs`、`FbaDistributionQueries.cs`及 `backend.tests/FbaDistributionChecks.cs`；Program仅追加模块/专项注册。参数化SQL、RepeatableRead、精确nullable身份比较；余额与事件分别聚合，不一对多连接求库存。版本含确认日及有关日账、事件、发布批次ID，未使用哈希。
- Opus新增 `frontend/src/{api,types}/fbaDistribution.ts`、`views/inventory/distribution/`、中英文案；FbaInventoryView第四TAB独立于旧三mode选项请求。恢复导航“目标管理 → 业绩目标”，位置在运营仓与基础资料之间，无目标业务页改动。
- 后端Release构建0警告0错误，`--only fba-distribution` **27/27**（networkCalls=0、databaseConnections=0）：完整身份、源位置去重、国家份额、0/null、搜索/分页、覆盖空事件、后续流水隔离、201条事件全量核对而只展示200等。
- 前端 `fba-distribution` **16/16**、`shell-navigation` **31/31**，最终 `npm.cmd run build`含vue-tsc通过；仅既有>500kB chunk提示。原导航断言中漏列库存库龄项在本轮直接涉及的导航断言内补齐。未跑全套、目标业务或旧三mode专项，未重复成功构建。
- 本机启用前核对构建晚于全部83个当前后端源文件。现有helper分步prepare/stop/start/verify，12个公开运行文件复制至 `tmp/ads-global-fix-activation/api-20261105-170347`，无私有/测试/PDB；API21136→**19688**，5080代理health200，Vite19828/5174与隧道2876、19572不变。PI后台任务 `c6268f12-de92-4af8-a6be-2f8af1fe7eba`承载，非开机自启服务。仅更新私有运行记录PID/时间，不覆盖凭据。

### 有界实库样本（不是全量核账）

- 新options/list/detail均200且通过生产前端parser；4个仓库池有记录，确认日2026-11-03、最新流水日2026-11-04。AZ01EU（jijia-main/38）列表103个完整商品身份、当前25行，搜索全量可售7626/其他410/总8036，7个库存国家；state=complete表示已报告字段和日账范围，不表示实时即时可售。
- 样本ASIN `B0FJRML9W6` / SKU `sku4G6424Y_2-EU`：可售1410、其他4、总1414。可售国家分布IT506（35.8865%）、DE340（24.1135%）、FR292（20.7092%）、ES142（10.0709%）、PL128（9.0780%）、CZ2（0.1418%）。这些是库存所在国，不是站点可售配额。
- 样本9条余额/35条事件（8条afterSnapshot）未截断，事件覆盖2/2日；9组有余额国家/状态同日算术核对matched，SK/CUSTOMER_DAMAGED仅有事件、无余额，保留insufficient。已核对国家可售和等于商品可售、详情期末和等于列表、日期标记及同日事件净额/差额，没有把之后流水计入主库存。
- 故意过期版本返回409 `staleSnapshot`；不匹配仓库key返回400 `invalidIdentity`。原业绩目标和每日复盘options均200；页面、实际Vue模块、导航模块200只证明资源供应，不代替浏览器视觉/点击。
- 入口：`http://127.0.0.1:5174/inventory/fba/distribution`；样本仓可加`?b.acct=jijia-main&b.wh=38`；目标管理 `http://127.0.0.1:5174/goals/performance`。
- 回执：本会话scratch `fba-distribution-backend/{build,checks}.log`、`fbd.log`、`nav.log`、`build.log`；`fba-distribution-local/{prepared,stopped,verified,live-verified}.json`、真实响应与 `verify-live.mjs`。先options1次，再验收9次GET（含409/400与页面资源），无付费、采集、业务写或远端修改。仅parser临时打包出现inlineDynamicImports弃用提示，不影响检查。

无当前实现、本地或服务器启用阻塞；浏览器视觉/点击、其他仓库与全商品核账未执行。原始数据缺失不通过补采或改库存“修平”。

## 服务器发布（2026-11-05 17:28 +08）

- 新版`fix-20261105T092301Z`，原`fix-20261105T063041Z`保留；复用已通过构建，141公开文件/后端11/私有0。仅重启API1382961，网关/三数据服务/私有配置不变，本机预览不动；无迁移/青龙操作/业务写/采集/模型调用。
- 服务器45项只读验收通过，包含FBA三接口与新静态资源、目标入口/选项、同包每日复盘；8成功响应生产parser重放及2预期错误通过，公网匿名401。上述1410库存样本及国家分布、9余额/35流水、afterSnapshot8与仅事件insufficient在服务器复验保持。
- 线上入口：`http://42.194.143.38:18080/inventory/fba/distribution`；使用原账号密码。国家仍是库存所在国，不是站点库存配额；HTTP未加密边界不变。
- 本轮命令`docs/release/server-workbench/fba-review-01…06-*.txt`，回执`tmp/fba-review-server-20261105/`。仅验证代表性样本与资源供应，不代表全量核账或浏览器视觉验收。
