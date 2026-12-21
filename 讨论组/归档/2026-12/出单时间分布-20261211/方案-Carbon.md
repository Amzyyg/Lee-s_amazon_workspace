# 出单时间分布板块方案（Carbon）

## 需求理解
- 目标：把单品（ASIN/SKU）、品类与站点合成同一张“星期一至周日 × 24 小时”出单分布看板，为广告分时调价/预算测试及秒杀、优惠券开始时间提供真实买方作息依据。
- 已定前提：采用方案 1 布局（7×24 热力图 + 上方 24 小时小柱 + 右侧星期小柱）；仅选完整周（默认 12 周）；单站点按当地 IANA 时区壁钟时间展示，三视角共用同一总分母；有效订单口径在所选范围内一单只计一次。
- 数据现状：当前 10 店均为欧洲站（约 9 千单/月），`mart.sale_orders.purchase_date` 已证实为站点当地壁钟时间；020 订单总量约为 072 日报的 0.65，但逐日趋势高度一致（相关 0.962）。

## 方案要点
1. **数据路径与索引（实时查视图、零迁移）**：每次请求在可重复读事务内实时查询 `mart.sale_orders` 与 `mart.sale_order_items`，不建小时聚合视图或物化表。原因：多明细订单在任意品类树或多 ASIN 组合下的去重单数不可加总，预聚合格子会导致跨品重复计单；而 `mart.sale_orders` 直读已投影表 `core.sale_order_processed`（无原始 JSON 解析），12 周仅约 2.7 万单，现有主键 `(source_account, scope_base, entity_key)` 与索引 `ix_sale_order_processed_market_day` 足以支撑毫秒级响应。可复用 `SalesSnapshotResultCache` 快照校验缓存思路；仅当总单量超 30 万或 P95 超 300ms 时再补 `purchase_day` 前导索引。
2. **下单当日品类归属与“未分类”**：将 `mart.sale_order_items` 与 `mart.reporting_sales_daily`（限定 `salesAnalysis` 的 `asin` 维度）按 `source_account`、`market_id`、`asin` 及 `business_date` 对应 `purchase_day` 关联；绝不用 `mart.listings.category_name` 当前快照兜底。关联前先按账号+市场+ASIN+日期去重并按中英文逗号拆散多品类标签，结合 `mart.sales_category_descendants` 展开子孙品类，用存在性匹配而非一对多连接，杜绝多 SKU 或多标签放大件数。当日无 072 记录或 `category` 为空的明细归入“未分类”（下拉提供该筛选项，全量视图不丢弃）；同日多品类按集合命中，选任一品类均计入、同选多类仍只计一次且不归入“未分类”。
3. **计数、剔除与全站点合并规则**：直接从 `mart.sale_orders.purchase_day` 取 ISO 星期（周一至周日），从 `mart.sale_orders.purchase_date` 第 12 至 13 字符取当地小时（0 至 23）。默认剔除 `mart.sale_orders.order_status` 为 4 的取消单及 `mart.sale_orders.bogus_flag` 为真的推广单（避免国内人工操作时段污染真实买家作息）；命中明细须满足 `mart.sale_order_items.quantity_ordered` 大于 0（剔除部分取消的零件行），但不额外剔除 `buyer_requested_cancel`（未实际取消的订单仍代表真实下单时刻与有效成交）。未筛品类/ASIN 时直接按有效订单头去重计数；有筛选时对存在命中明细的有效订单头按主键一单计一次；切“件数”时汇总命中明细的 `quantity_ordered`。站点由 `mart.shops.country_code`（经 `source_account` 与 `market_id`）映射；选“全部站点”时每单先落入各自当地星期与小时格再合并汇总算占比，不做跨时区换算。
4. **API 契约（单次返回双口径全矩阵）**：新增 `GET /api/sales/order-time/options`（返回按单量排序的站点列表及默认单站点 `defaultSite`、对应 `time_zone`、复用 `SalesQueries.OptionsFactSql` 树形品类加“未分类”、以及 `mart.sale_order_publications.published_at` 截止时间）与 `POST /api/sales/order-time/query`。查询入参为 `site`（单国代码或 `ALL`）、`weeks`（1 至 52，默认 12）、`categoryIds`、`termField`（`asin` 或 `sku`）、`asinSkuTerms`。后端按目标站点 IANA 时区取“早于当地今日的最近一个完整周日”向前推 N 个完整周一至周日。单次响应同时返回：`queryEcho`、`meta`（`site`、`timeZoneLabel`、`weeks`、`startDate`、`endDate`、`totalOrders`、`totalUnits`、`activeDays`、`expectedDays`、`smallSample`、`asOf`）、后端补齐零值的 168 格 `cells`、24 项 `byHour` 与 7 项 `byWeekday`（每项均含 `orders`、`units`、`orderShare`、`unitShare`，统一除以全周总单数或总件数），使前端切“订单/件数”与“占比/数量”均零请求秒切。
5. **前端入口、筛选栏、布局与小样本提示**：挂在“运营仓 → 销售”子组下独立路由 `/sales/order-time`（与 `/sales` 销售表现并列，不耦合双来源币种对比大表）。顶部单行筛选栏（经 `useQueryState` 同步 URL）：站点单选（默认首屏加载单量最高单站点，可选“全部站点”）+ 树形品类多选（含“未分类”，复用 `SalesCategorySelect`）+ ASIN/SKU 输入与多行粘贴弹窗（同填取交集，一栏覆盖四维组合）+ 最近完整周（4 / 8 / 12 默认 / 24 周，旁显起止日期）+ 右侧即时切换器（有效订单数/件数、占比%/数量）。主体用 2×2 CSS Grid 严格对齐：左上 24 列小时纵向小柱、右上总计与峰值角标、左下 7×24 单色渐变热力图（格内显全周占比或数量，悬停浮层附单数、全周占比及行内占比参考）、右下 7 行星期横向小柱（直显百分比）；角标固定写明“按 XX 当地时间 · 完整 N 周（起~止） · 共 N 单”。当 `totalOrders` 大于 0 且小于 50 时置顶醒目黄条提示“样本不足 50 单，单格波动大，不建议据此调广告或排秒杀”并压低热力图最高色阶饱和度，避免 1 至 2 单噪点伪装成爆单峰；0 单走 `DataState` 空态。
6. **0.65 覆盖率差异的落地处理**：第一，严格隔离分母——分子与总分母全部只取 `mart.sale_orders`（020），`mart.reporting_sales_daily`（072）仅作当日品类维表，严禁混用 072 总单数做分母或按比例放大补数；第二，界面默认展示“占比 %”（利用 0.962 日相关下的作息形态稳定性），并在信息栏常驻口径说明“数据源为已同步订单明细（api_020），因采集覆盖差异总单数低于销售表现（072 日报），请以时段占比为准”；第三，利用 `meta` 中的 `activeDays` 与 `expectedDays` 校验所选完整周内是否存在 020 断采日期，若存在缺日则提示可能影响星期均衡，同时将 020 与 072 按市场逐日缺口根因排查作为独立数据核查项并行推进、不阻塞首版上线。

## 改动范围
- 数据库：零迁移（直接只读 `mart.sale_orders`、`mart.sale_order_items`、`mart.sale_order_publications`、`mart.reporting_sales_daily`、`mart.sales_category_descendants`、`mart.shops`）。
- 后端：新增 `backend/Modules/OrderTimeDistributionQueries.cs`（映射 `MapOrderTimeDistributionQueries`），修改 `backend/Program.cs` 注册路由；复用 `SalesQueries` 现有品类树构建辅助。
- 前端：新增 `frontend/src/types/orderTime.ts`、`frontend/src/api/orderTime.ts`、`frontend/src/views/sales/orderTimeCodec.ts`、`frontend/src/views/sales/OrderTimeView.vue`、`frontend/src/views/sales/OrderTimeFilterBar.vue`、`frontend/src/views/sales/OrderTimeHeatmap.vue`、`frontend/src/views/sales/orderTime.css`；修改 `frontend/src/api/endpoints.ts`、路由与侧栏导航配置、`frontend/src/i18n` 文案表。

## 风险与代价
- **020 缺口若偏斜特定店铺或日期的偏差**：全站日相关虽达 0.962，但若个别小站点存在整周未采，选“全部站点”时权重会向大站倾斜；单站点默认视图与 `activeDays` 缺日提示可控制误判风险。
- **跨夏令时切换周的 1 小时平滑**：欧洲 3 月末与 10 月末切换夏令时，12 周跨切换点时均按买家下单当时的当地壁钟钟点归桶，符合真实作息，仅切换日当天 02 时少或重 1 小时（占 12 周不足 0.05%）。
- **当日无 072 记录导致“未分类”占比偏高**：长尾或刚出单 ASIN 若在 072 `asin` 维度缺行会落入“未分类”，已在筛选器显式暴露“未分类”并在 `meta` 统计其单量供核对，不静默丢单。
- **全部站点合并的时区语义边界**：欧洲内部仅差 1 小时合并参考性强，未来接入美/日站点后“全部站点”仅反映跨区当地作息概貌，广告分时实操仍须切回单站点（界面在 `ALL` 模式下明确提示）。

## 明确不做
- 不做销售额、客单价或跨币种换算（首版仅有效订单数与件数）。
- 不做广告分小时花费/点击/ACOS 同屏叠加（当前广告报表均为日粒度，`054` 仅为调价模板，留待二期）。
- 不做自动广告分时调价建议或直接写库/改广告，也不按北京时间或 UTC 强行对齐多站点钟点。
- 不新建预聚合宽表或回填改写 `core.sale_order_processed` 历史数据，不对 0.65 覆盖差做任何估算补数。
