# 促销日历

## 需求与入口

运营 → 促销日历，独立路径 `/operations/promotion-calendar`。
同页五个 TAB：全部总览、秒杀、优惠券、会员折扣、促销列表。
全部总览默认“昨天起共30天”时间轴，分类默认列表，两种展示可切换；可选择按月查看（例如10月完整显示10月日期列）、前后月及恢复滚动30天。支持店铺/ASIN/状态多选，活动详情和商品36px缩略图。

### 排期与异常工作区
周期导航立即应用；店铺、ASIN、常规状态是待查询的草稿，提交才生效。顶部「只看异常」使用既有只读接口的 `statuses=attention`（受限、部分受限），在全筛选结果上统计，再按店铺＋ASIN分页。开关切换回到第一页，保留已应用类型、周期、店铺、ASIN和每页条数；关闭恢复先前已应用状态，不提交或丢弃草稿。草稿、未知状态和日期问题本身不等于受限。无日期的活动不画时间条，可从未排期入口或明细核对源记录。

**本机验收（新版）**：Opus重做周期操作条、筛选栏、日期轨道和活动核查栏；窄屏筛选与来源可折叠，详情使用抽屉。促销专项21/21、相关表头/分页呈现检查39/39，最终生产构建通过。独立浏览器样本从第2页开异常，完整范围33组变为3组，2条排期＋1个未排期标记；开关各一次GET，关闭恢复原条件，未提交ASIN保留。390×760 CSS视口首行约y=428，无页面横向溢出。样本非真实业务读数；后续云端启用见[2026-11-19应用发布](./release/server-workbench/APPLICATION-RELEASE-20261119.md)，本轮未追加测试。全局旧路由数量断言和非本模块design-tokens检查仍有失败，不属于此次促销功能验收。

## 当前实现边界

2026-10-31 11:50 +08，用户授权后本次精简改版已启用：API5080从8288切至27632（`tmp/promotion-calendar-refinement/deploy-20261031-114852/api`）。本次无迁移，0026仍为此前已部署视图；Vite5174、隧道未重启，浏览器未使用。

- 044优惠券、045秒杀：已依据新项目数据库中的真实响应完成活动/商品字段映射。
- 046管理促销、047会员折扣：来源、发布状态、TAB及查询框架已启用，**非空活动日期/商品/折扣映射尚未完成**。本轮新库直接只读核查：两类entity_head均0实体，各原始表3160个历史响应页、非空页0、source_row_count合计0；当前确实没有可显示的活动。此前各1360个current_batch预览为空的证据已被此次全表/实体头证据补充。不能因此推断ERP永远无活动。
- 新项目本地参考知识库文档55–58仅有请求参数，没有响应字段。未猜造046/047的数组键或活动属性；未来出现实体会作为字段未确认、无日期记录显示，不假装完整接通。补齐需要这两类非空响应或可靠响应文档。
- 未创建/修改/删除ERP活动，无外部供应商调用，无新采集任务或排程变更。

## 数据链与粒度

现有新青龙044–047采集 → 既有 `raw.api_044_coupon_query` / `raw.api_045_deal_query` / `raw.api_046_openmanagepromotion_query` / `raw.api_047_openprimediscount_query`。

新增迁移 `database/migrations/0026_promotion_calendar.sql`：

1. `core.promotion_calendar_entity`：按 `raw.entity_head` 的 batch_id/page_no/record_path 精确定位当前实体，只接已发布批次，避免遍历历史响应造成活动重复。
2. `mart.promotion_calendar_event`：按来源账户＋marketId匹配 `mart.shops`，展开已确认商品数组。无商品保留活动行，ASIN未知不补造。
3. `mart.promotion_calendar_source`：各账户/店铺/类型最新已发布时间，代表采集新鲜度，不证明活动历史覆盖。

均为只读视图，无数据重采、业务行改写、回填、DDL自启动；reader仅新增两个mart视图SELECT。

图片只为分页后的分组批量读取 `mart.listings`，精确同source_account＋market_id＋asin，按published_at/listing_id取最新有HTTP(S)图片的记录；不跨店铺/账户取图。组与活动附`imageUrl`，列表、日历和详情复用`PromotionImage.vue`，缺图/坏图显示占位。

字段证据：044/045活动日期 `startDate/endDate`、状态 `status`、名称 `internalDescription`、更新时间 `latestSyncTime`；商品数组分别 `adsOpenCouponGoodsVOList` / `adsOpenDealGoodsVOList`，商品 `asin/msku/title`；044折扣 `discount/discountType/discountAmount.currencyCode`。百分比按 `percent` 显示百分号，不将discountAmount包装里的货币符号误用于百分比。

身份：活动＝账户＋店铺＋类型＋scope_base＋entity_key；商品行追加原数组序号。展示分组＝账户＋店铺＋ASIN；同活动同ASIN多MSKU在日历只占一条，列表保留所有源商品行。不同账户、店铺、类型不混合。

## 查询契约

`GET /api/operations/promotion-calendar`

参数：`month=YYYY-MM`（省略或空＝上海业务日昨天至今天+28，共30个日历日；提供则为完整自然月）、`statuses=active,waiting,attention`（默认；可选draft、unknown，不允许closed）、`kind=all|deal|coupon|prime|promotion`、`sourceAccount`＋`marketId`（同时提供或同时为空）、`asin`（大小写不敏感包含）、`page`、`pageSize=25|50|100`。返回queryEcho含month/statuses，顶层startDay/endDay/businessDate。

- 只读mart，无采集派发、ERP访问、数据库写入或新配置。
- 同一RepeatableRead事务读取来源、店铺、活动和本页图片；状态/日期过滤在分组分页和全筛选统计前完成。
- 日期为来源日历值，不擅自解释成UTC/北京时间。显示原始完整时间；条形覆盖起止日期的日历格，不声称小时级精度。
- 所有视图均排除ENDED/Expired/CANCELLED/CANCELED及源结束日期早于上海业务日今天的活动；开始在过去但尚未结束的保留。默认选择活跃、等待、需要注意，草稿/状态未确认不默认显示。符合所选状态但缺失/未确认/倒置日期的记录不造条形，列表保留并明确不受日期窗口限制。
- 按完整店铺＋ASIN分组分页，摘要活动数去重于完整筛选结果，不用当前页冒充总数。
- `completeness=observedOnly`；不存在视图返回503，不把未部署当空数据。
- 页面切换筛选取消旧请求并清空旧数据；刷新只读已有数据。未知数值不补零，不计算叠加折扣，不汇总累计销售金额。
- 状态中文：Running/ACTIVE→活跃，APPROVED→等待开始（已批准），ACTIVE_WITH_SUPPRESSIONS→活跃（部分受限），SUPPRESSED→受限（需要注意），DRAFT→草稿，未识别值→状态未确认；原状态仅保留title提示/响应证据。attention筛选包含两种受限状态。
- 日历状态配色优先于促销类型色：部分受限橙色、受限红色、草稿灰色虚线、未确认紫色虚线；异常活动条增加左侧粗边、!/?标记及前置中文状态，本页实际出现的非正常状态显示图例。Running/ACTIVE/APPROVED保持原类型色。仅展示，不改筛选/日期/请求。

## 验证与启用

本轮检查：前端含类型检查build通过、模块7/7；后端Release构建0警告0错误、模块25项通过。启用后默认结果逐页核对总数/状态/未过期条件及图片，单项状态和按月查询通过；保存的真实响应经前端parsePromotionCalendar、statusLabel、calendarDays/eventSpan检查通过。浏览器视觉/点击及外部图片实际加载未验收，没有重采或供应商调用。
日历状态颜色增量：前端模块8/8、含类型检查build通过；未浏览器视觉验收，无后端/数据库改动或服务重启。

入口 `http://127.0.0.1:5174/operations/promotion-calendar`，刷新即可。2026-10-31实测默认2026-10-30—11-28：194活动/239店铺ASIN组（活跃30、等待160、需要注意4），237组有已存图片地址、2组占位，无未排期；草稿单选92活动，显式10月32活动/58组。**旧默认409活动/月度展示已被本轮取代**，历史记录未删除。发布回执 `tmp/promotion-calendar-refinement/`，命令 `docs/release/promotion-calendar/refine-*.txt`，API为PI持久宿主子进程，非系统服务/无自启。
