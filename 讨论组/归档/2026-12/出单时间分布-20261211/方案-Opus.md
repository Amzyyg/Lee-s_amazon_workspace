# 方案-Opus：出单时间分布板块

## 需求理解
- 一个页面回答"选中范围（站点 × 品类/ASIN）的订单，落在 星期×小时 的哪些格子"，用于找广告分时调价/预算节奏的测试时段，次用于定秒杀/优惠券开始时间。
- 已定不重开：周一到周日；方案 1 布局（7×24 热力图 + 上 24 小时小柱 + 右星期小柱带 %）；站点当地时间；默认有效订单数、可切件数、无金额；下单当日品类、无品类归"未分类"；只选完整周、默认 12 周；三视角同一分母；全部站点先按各自当地钟点归格再合并；<50 单提示；广告分小时对照放二期。
- 数据事实：`purchase_date` 就是站点当地壁钟，`substr(purchase_date,12,2)` 即小时、`purchase_day` 的 ISO 星期即星期，无需时区换算。量很小（约 9k 单/月，12 周约 2.7 万单）。

## 方案要点
1. 数据路径：每次请求实时查 `mart.sale_orders` + `mart.sale_order_items`，一条 SQL 出 7×24 结果；首版不建物化表、不加迁移。理由：12 周全站约 2.7 万表头，已有 `ix_sale_order_processed_market_day (source_account, market_id, purchase_day)` 正好覆盖站点+日期过滤；表头→明细走主键前缀 `(source_account, scope_base, entity_key)`。验收时实测全站 26 周 >1 秒或接入 US 后再考虑 hour×weekday×asin×day 的物化表。
2. 品类归属：只在"按品类"时才连 072。先在 MATERIALIZED CTE 里取窗口内 `mart.reporting_sales_daily`（`source_key='salesAnalysis' AND dimension='asin'`，同站点、同日期范围）的 DISTINCT `(source_account, market_id, asin, business_date, category)`，再与明细按 `source_account + market_id + asin + business_date = purchase_day` 左连接（哈希连接，不加索引）。命中判断照抄 `SalesQueries.MonthlyWhere`：category 按 `[，,]` 拆成员，任一成员等于所选品类或属于 `mart.sales_category_descendants` 的后代即算。同一 ASIN 当天多条 072 行、多个品类：只要有一个命中就算该品类（不平分）。当天无 072 行或 category 为空 → "未分类"，作为品类下拉里一个特殊选项 `__uncategorized__`，不丢弃；meta 返回本窗口"未分类"单数供页面角标。首版不做"取最近一天品类"的回补，先看实测未分类比例（>5% 再议）。
3. 计数口径：
   - 表头过滤：所选站点 `market_id`、`purchase_day` 在窗口内、`order_status <> 4`、`bogus_flag IS NOT TRUE`、`purchase_date` 符合 19 位格式（不符的计入 meta.unparsed，不进格子）。
   - `bogus_flag`（推广订单标识）默认剔除——它会把测评/推广下单时间混进真实买家作息；属于口径决定，单列请用户确认（见风险）。
   - `buyer_requested_cancel` 不剔除：取消以 `order_status=4` 为准，请求取消但未取消的单仍是真实下单时刻；meta 只报数量。
   - 订单数：一单只要有一行明细在范围内就算 1（按 ASIN/品类时），全范围时按表头计；件数：范围内明细 `quantity_ordered` 之和。两者同一次查询都返回，切换不再请求。
   - 全部站点：每单用自己的 `purchase_date` 钟点与 `purchase_day` 星期归格后直接相加，分母为合计；meta 列出各站点时区及单数。若某站点窗口内出现多个 `time_zone`，meta 给警告。
4. API（新建 `backend/Modules/OrderTimingQueries.cs`，在 `Program.cs` 注册 `MapOrderTimingQueries`）：
   - 选项复用现有 `GET /api/sales/options`（站点=market_id、品类树），不新建选项接口；前端在品类列表末尾追加"未分类"。
   - `POST /api/order-timing/query`，参数：`siteIds[]`（空=全部站点）、`scope`=`all|category|asin`、`categoryIds[]`、`asins[]`（精确 ASIN，≤50）、`weeks`∈{4,8,12,26}、`endDate`（可选，必须是周日）。
   - 窗口：未给 `endDate` 时取"不晚于北京今天−2 天的最近周日"（欧洲周日要到北京周一下午才结束，且留采集余量），开始=结束−7×weeks+1（周一）。
   - 返回：`orders[7][24]`、`units[7][24]`（行=周一..周日，列=0..23）、`meta{startDate,endDate,weeks,totalOrders,totalUnits,timeZones[{siteId,country,timeZone,orders}],timezoneLabel,excluded{cancelled,bogus,unparsed},uncategorizedOrders,dataThrough}`。边际和百分比由前端算（同一分母=合计）。`dataThrough`=所选站点最大 `purchase_day`，早于 `endDate` 时前端提示"最后一周数据可能不全"。
5. 前端（Neon 出稿 → Carbon 审 → 用户点头再写）：
   - 导航：运营仓"销售表现"之后，路由 `/sales/order-timing`，name `order-timing`，`sectionKey: nav.group.performance`。
   - 文件：`frontend/src/api/orderTiming.ts`、`frontend/src/views/orderTiming/OrderTimingView.vue`、`OrderTimingFilterBar.vue`、`OrderTimingHeatmap.vue`，路由与导航文案键。
   - 筛选栏一行（照 `SalesFilterBar.vue` 的紧凑流式行）：站点单选下拉 + "全部站点"项（默认选项列表第一个站点）／范围切换 全部·品类·ASIN（品类复用 `SalesCategorySelect.vue`，ASIN 为输入框）／最近 4·8·12·26 周（默认 12）／订单数·件数／占比·单数。
   - 主体：CSS grid 画热力图（不引图表库），颜色按"格值/最大格"深浅；上方 24 根小柱、右侧 7 根小柱带 %；悬停显示"周六 20:00–20:59 · 37 单 · 占 1.8%"。
   - 角标一行："按 Europe/London 当地时间 · 完整 12 周（10-06~12-28）· 共 N 单"；全部站点写"按各站点当地时间"。合计 <50 单显示黄色提示条"样本少于 50 单，分布仅供参考"。
   - 一行文字摘要"出单最集中的 3 个时段"，便于直接拿去设分时调价测试。
6. 0.65 覆盖差：不阻塞开发，阻塞"交给用户用"。
   - 开发同时派 Flash 用 072 `dimension='market'` 和按 `source_account` 对比 020 与 072 同窗口单数，先查最可能的原因：072 是否含 020 没采的店铺/账户、072 `orders` 是否含取消/未付款或按 ASIN 行重复计。
   - 结论若是"020 少了整店/整站"→ 那几个站点在页面上直接不出现（站点下拉只列有 020 数据的站点），并在交接里记为采集问题；若是口径不同（072 多计）→ 页面不改，只在角标问号里写"来源为订单明细，单数与销售表现不必相等"。
   - 页面始终不与 072 总数对账、不显示覆盖率数字，因为本板块只看形状不看总量。

## 改动范围
- 后端：新增 `backend/Modules/OrderTimingQueries.cs`；`backend/Program.cs` 加一行注册。无迁移、无新表/视图/索引；需确认后端连库角色对 `mart.sale_orders`、`mart.sale_order_items` 有 SELECT（0040 只授给 `yfn_reader`/`yfn_data_viewer`）。
- 前端：新增 `api/orderTiming.ts` 与 `views/orderTiming/` 下 3 个组件；改 `router/index.ts`、导航配置与文案键。复用 `SalesCategorySelect.vue`、`/api/sales/options`。
- 文档：`docs/板块模块地图.md` 加一条，状态/交接按收尾规则。
- 分工：后端读得懂现有逻辑即可，主模型写施工图 → Flash 施工（中难度）；前端 Neon。验收派 Flash 只读核对：12 周 UK 格子之和 = 表头直接计数；品类合计 + 未分类 = 全部。

## 风险与代价
- 【需用户拍板】`bogus_flag` 默认剔除：若用户认为推广单也该算"出单"，改为默认计入并给开关。
- 覆盖差原因未明：若 020 只覆盖部分店铺/订单类型，热力图代表的是"已采集订单的分布"，需在原因查清前不交付使用。
- 品类按 072 当天归属：072 缺行的 ASIN 会进"未分类"，比例未知；比例高会让"按品类"看起来偏少。
- `sales_channel`/`order_type` 可能含非亚马逊渠道（多渠道配送）订单，会混入非买家下单时刻；施工前派 Flash 看一眼 DISTINCT 值，若有就在表头过滤里加一条。
- 夏令时切换日当地 02 时缺失/重复一小时，12 周内影响 ≤1 天，不处理。
- 实时查询：未来接入 US/JP、数据量翻几倍后，按品类查询的 072 CTE 可能变慢，届时再上物化表。

## 明确不做
- 金额、客单价、广告分小时对照（二期）。
- 北京时间视图、跨时区换算表、站点→时区配置表（直接用 `purchase_date` 壁钟和 `time_zone` 展示名）。
- 物化表、新索引、数据库迁移。
- 每行单独归一 100%、任意起止日期、非整周窗口。
- 与 072/销售表现的总数对账或覆盖率展示；"未分类"按最近日期回补。
- 自动给出调价建议或写入广告分时设置。
