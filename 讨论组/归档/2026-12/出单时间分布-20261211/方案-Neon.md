# 方案-Neon：出单时间分布板块

## 需求理解
- 核心用途：按“星期×24小时”定位值得测试广告分时调价/预算节奏的高峰时段及秒杀/优惠券上线窗口，仅用于找测试时段，不据此直接降价。
- 已定边界：四维度（ASIN / ASIN×站点 / 品类 / 品类×站点）合一页与单筛选栏；默认单站点可选全部站点；仅选完整周（周一至周日，默认近 12 周）；站点当地时间（含夏令时，不按北京时间汇总）；默认有效订单数（范围内去重）可切件数；方案 1 布局（7×24 热力图 + 上方 24 小时小柱 + 右侧星期小柱带百分比，三视角同一分母）；样本 <50 单提示；首版不做金额与广告分时对照。

## 方案要点
- **1. 数据链路与索引（直查 `mart.*`，不建物化表）**：
  - 当前 10 欧站近 12 周约 2.7 万单，且筛选范围内订单去重不可跨 ASIN/子品类累加，预聚合表无法精确合并；请求在 `RepeatableRead` 事务内直查 `mart.sale_orders`、`mart.sale_order_items` 与 `mart.shops`。
  - 因 `purchase_date` 已实证为市场当地壁钟时间，直接以 `purchase_day` 取 ISO 星期（1=周一..7=周日）并截 `purchase_date` 小时（0..23），无需时区换算表；畸形或缺失时间记录剔除并在 `meta` 计数。
  - 新增只加索引的迁移 `database/migrations/0041_sale_orders_time_indexes.sql`，在 `core.sale_order_processed(purchase_day, market_id)` 与 `core.sale_order_item_processed(purchase_day, market_id, asin)` 建 B-tree 索引（不改 `core.schema_version`），保障量级放大 10 倍仍亚百毫秒响应。
- **2. 品类归属与“未分类”**：
  - 复用 `SalesQueries.cs` 的 `mart.sales_category_descendants` 下钻逻辑；仅在按品类筛选时，将 `mart.sale_order_items` 按 `(source_account, market_id, purchase_day = business_date, asin)` 左连同日期窗口 `mart.reporting_sales_daily`（`source_key='salesAnalysis'`、`dimension='asin'`），拆解 `category`（按中英文逗号切分并去空白）取并集匹配。
  - 当日无 072 行或 `category` 为空的明细统一归入显式选项 `未分类`（`__uncategorized__`），绝不静默丢弃；单 ASIN 当日多品类时任一命中即纳入，按订单主键去重避免重复计单。未选品类时跳过 072 关联，保留全部未分类单并降低扫描开销。
- **3. 统计口径与全部站点汇总**：
  - 站点维度按 `mart.shops.country_code`（经 `source_account + market_id` 关联）聚合，天然兼容同国多店铺。
  - 订单数按 `core.sale_order_processed` 主键 `(source_account, scope_base, entity_key)` 在筛选范围内去重计数；件数仅汇总匹配筛选范围的 `mart.sale_order_items.quantity_ordered`。
  - 剔除 `order_status = 4`（已取消）及 `bogus_flag IS TRUE`（推广/测评单，防失真；响应 `meta` 分别返回剔除数便于核对）；保留未取消的 `buyer_requested_cancel = true`（代表真实下单时段意图，实际取消已由 `order_status = 4` 剔除）。
  - 全部站点汇总：每单先按各自 `purchase_date` 当地钟点落入 7×24 桶后再相加求占比，不折算北京时间；角标明确区分单站“按 DE 当地时间 (Europe/Berlin)”与全站“按各站点当地时间汇总（欧洲 N 站）”。
- **4. 接口设计（2 接口，单次返回双口径）**：
  - `GET /api/sales/order-time/options`：返回可用站点（`country_code`、国家名、`time_zone` 及默认主站点）、品类树（复用 `SalesQueries.OptionsFactSql` 与 `SalesPresentation.CategoryOptions`，末尾追加 `未分类`）、`latestCompleteWeekEnd` 及 `asOf`（`mart.sale_order_publications`）。
  - `POST /api/sales/order-time/query`：入参 `siteCode`（单国代码或 `ALL`）、`categoryIds` / `asins`、`weeks`（4/8/12/16/24，默认 12）、可选 `endWeekSunday`（后端校验严格周一至周日）。单次响应同时返回 `orders` 与 `units` 两套口径的 `cells`（168 格）、`hourly`（24 项）、`weekdays`（7 项）和 `totals`（约 5KB），前端切换“订单数/件数”与“占比%/绝对数”零延迟无额外请求；`meta` 含 `startDate`、`endDate`、`weeks`、`timezoneLabel`、`smallSample`（`orders < 50`）、`excludedCancelled`、`excludedBogus`、`uncategorizedOrders`、`coverageNote`、`asOf` 及 `queryEcho`。
- **5. 前端入口、筛选栏与方案 1 交互布局**：
  - 导航入口：新增独立路由 `/sales/order-time` 挂在运营仓→销售下，复用 `PageFrame`、`DataState`、`useQueryState`、`SalesCategorySelect` 及 `SalesFilterBar` 多 ASIN 弹窗，不塞进 `SalesView.vue` 以免混淆 072/070 数据源。
  - 单行紧凑筛选栏（贴合 `carbon-C`）：站点（默认主单站）+ 对象切换（全部 / 品类 / ASIN）+ 完整周数（默认近 12 周，旁注准确周一~周日日期）+ 右侧前端即时切换（订单数|件数、占比%|绝对数）。
  - 核心画布：原生单一 CSS Grid（左星期列 + 24 小时列 + 右星期柱列，零新图表库）实现上方 24 小时小柱、中部 7×24 单色阶热力图、右侧 7 天横向小柱（带百分比与绝对数）与右下角 `100%` 总计格像素级对齐。悬停触发十字准星三区联动高亮，支持点击锁定格/列/行与方向键遍历；Tooltip 展示全周占比、绝对数、周均数与件数并注明“分母为全周总计”；窄屏矩阵局部横滚且锁定星期列。
  - 状态与引导：顶栏固定角标“按 XX 当地时间 · 完整 N 周 · 共 N 单”；`orders < 50` 展示琥珀色小样本警示条（提示波动大、建议拉长周数或扩大范围）；画布上方附一行自动提取的高峰/低谷时段摘要与“仅供测试时段参考”温和提示。
- **6. 0.65 覆盖缺口处理**：
  - 开发与查因解耦、上线前设门禁：源码与本地验证可先行，但正式启用须待 020 vs 072 缺口查因落地——若属漏采先补采或限定有效起始周；若属口径差异则固化口径文档。
  - 界面诚实披露：默认展示“占比 %”聚焦时间分布形状而非总销量核账；响应 `meta.coverageNote` 与页面信息条明示“数据来自接口 020 订单明细，总单量与销售日报 072 存在覆盖差异，仅用于观察分时结构，不作总销量对账”。

## 改动范围
- **数据库**：新增 `database/migrations/0041_sale_orders_time_indexes.sql`（仅两处索引）。
- **后端**：新增 `backend/Modules/OrderTimeQueries.cs`（`MapOrderTimeQueries`、`OrderTimeQuery`），在后端路由入口注册两接口，复用 `ReadQueries.Rows`、`SalesQueries.OptionsFactSql`、`SalesPresentation.CategoryOptions`。
- **前端**：新增 `frontend/src/types/orderTime.ts`、`frontend/src/api/orderTime.ts`（`fetchOrderTimeOptions`、`fetchOrderTimeDistribution`）、`frontend/src/views/sales/order-time/`（`OrderTimeView.vue`、`OrderTimeFilterBar.vue`、`OrderTimeHeatmap.vue`、`orderTimeCodec.ts`、`orderTime.css`）；修改 `frontend/src/api/endpoints.ts`、路由/导航配置与 `frontend/src/i18n/` 文案。
- **文档**：完成后更新 `docs/板块模块地图.md`、`docs/PROJECT_STATUS.md`。

## 风险与代价
- **0.65 缺口若含时段偏置**：若 020 缺失集中在特定小时或跨日翻页边界，分时占比会产生系统误差，必须待查因确认无时段偏置后再正式启用。
- **072 当日品类缺行**：部分 ASIN 当日若无 072 行会落入 `未分类`，按品类筛查时可能少算，需靠 `meta.uncategorizedOrders` 与显式 `未分类` 选项保证可见。
- **新增非欧站时区假设**：未来接入 US/JP 时须先抽检真实 `purchase_date` 是否为市场当地壁钟（尤其 US `America/Los_Angeles`），不可直接沿用欧站结论。
- **长窗口品类联查开销**：24 周全站按品类查询关联 `mart.reporting_sales_daily` 时数据量放大，需在 CTE 中先按日期、`dimension='asin'` 与站点收缩后再与订单明细关联。

## 明确不做
- 不建物化表/预聚合表，不新增青龙定时加工任务，不读取 `raw` schema。
- 首版不做金额口径、不做周期对比、不支持非完整周自定义日期、不做北京时间跨站折算。
- 不接入广告分小时对比（留待二期），不提供自动调价或写回操作。
- 不引入新第三方图表库，不改动 `SalesView.vue` 与既有 072/070 销售查询口径。
