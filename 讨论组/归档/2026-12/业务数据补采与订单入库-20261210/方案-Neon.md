# 方案-Neon：2025-01-01 起销售与订单历史补采 + 逐笔订单/退款单加工入库

## 需求理解

本轮目标是在**不影响现有青龙日常排班、不破坏 `2026-08-24` 至今完整数据、不改动前后端应用、不升级 `core.schema_version`（保持最大值为 `3`）**的前提下，完成两件相互衔接的数据底座工作：

1. **四路历史补采（`2025-01-01` 至 `2026-08-23`，共 600 个日历日）**：
   - `072` 销售表现（`policy='D'`，5s/次，每日 8 个 `groupByType` 变体，复用已有 `reporting_project.py` 与 `core/mart.reporting_sales_daily`）；
   - `027` 退货订单列表（`policy='E'`, `entity`, 0.2s/次，复用已有 `product_reviews_project.py` 与 `core.product_return_order_processed` → `mart.product_return_orders`）；
   - `020` 查询订单列表（`policy='E'`, `entity`, `entity_key=['id']`, `lastUpdateStartDate..EndDate`, 0.2s/次）；
   - `023` 查询退款订单列表（`policy='E'`, `date_slice`, `entity_key=[]`, `dateType=0`, `startDate..endDate`, 0.2s/次）。
2. **`020` / `023` 加工层与只读 `mart` 暴露**：
   - 将库内已有的近 108 天 `raw.api_020_order_page`、`raw.api_023_refundorder_page` 以及后续补采的 600 天原始批次，幂等投影为类型化 `core` 表，并通过 `mart` 视图对只读角色暴露，严格过滤 PII，且 `mart` 视图不直读任何 `raw.*` 表。

核心约束与现状痛点（基于源码核实）：
- **锁与端口冲突**：`raw_collect.py` 在整个 `run()` 期间持续持有单接口非阻塞文件锁 `raw-endpoint-<key>.lock`、PG 咨询锁 `yfn-raw-endpoint:<key>` 与隧道端口 `16000 + interface_id`；白天 `08:00-18:45` 每 15 分钟跑 `yfn_fixed_window.py --capability salesYesterdayToday`（占 `072` 锁），凌晨 `00:46/00:48/00:52/01:46` 跑四路日常任务。若直接长跑 600 天，`072`（预估 7.5~15 小时）必然撞锁失败或阻塞白天今昨刷新。
- **投影锁超时风险**：`yfn_project.py` 每分钟执行并持有 `yfn-reporting-project` 咨询锁；`fixed_window.py` 投影时等同一把锁且 `lock_timeout='30s'`。若把大批量 `020/023` 投影塞进同一把锁，补采期极易诱发白天今昨刷新的 `PROJECTION_LOCK_TIMEOUT`。
- **历史回填防回退**：`raw_collect.py` 的 `raw.entity_head` 已内置 `old.business_date <= excluded.business_date` 防回退条件，因此补采 `2025-01-01..2026-08-23` 不会覆盖 `2026-08-24` 之后的较新订单头，但投影层也必须严格按 `raw.entity_head` 原子同步父子表，防止旧 `itemVos` 残留。

---

## 方案要点

### 决定点 1：`020` 的 `core`/`mart` 表结构、子表原子更新、PII 白名单与授权

1. **表拆分粒度：主单表 + 商品明细子表（1:N 拆分，不做单表拍平）**
   - **`core.sale_order_processed`**（订单头，1 笔订单 1 行）：
     - 主键：`PRIMARY KEY (source_account, scope_base, entity_key)`，与 `raw.entity_head` 及 `0013` 的 `product_review_processed` / `product_return_order_processed` 完全对齐。
     - 血缘列：`batch_id`（外键 `raw.collection_batch`）、`page_no`、`raw_path text[]`、`batch_business_date date`（记录来源批次 `business_date`）。
     - 统计核对列：`item_count integer NOT NULL DEFAULT 0 CHECK (item_count >= 0)`，记录该单本次落库的子行数，便于 `SUM(item_count) = COUNT(mart.sale_order_items)` 一键对账。
   - **`core.sale_order_item_processed`**（商品明细行，对应 `itemVos[]`，1 行明细 1 行）：
     - 主键：`PRIMARY KEY (source_account, scope_base, entity_key, item_ordinal)`（`item_ordinal` 为 `itemVos[]` 内 1-based 序号，不依赖上游 `itemVos.id` 在异常场景下一定非空唯一）。
     - 外键：`FOREIGN KEY (source_account, scope_base, entity_key) REFERENCES core.sale_order_processed(source_account, scope_base, entity_key) ON DELETE CASCADE`。
     - 冗余父键锚点：`order_id`、`market_id`、`purchase_day`、`order_currency_code`（同事务由主单同步写入，避免下游按 ASIN/SKU/日期查明细时每次强行 JOIN 主单）。
   - **拆分理由**：一笔多 SKU 订单若拍平为单表，会导致 `order_total`、`ship_price`、订单数被重复累加，违反项目“严禁混粒度汇总”底线；同时可兼容 `itemVos` 为空数组的异常订单。

2. **同一订单 `entity_head` 推进到新批次时的原子子行清理**
   - 单个 `batch_id` 的全部解析与落库在**同一个 PostgreSQL 事务**中完成：
     1. 校验 `raw.collection_batch` 为 `published` 且 `batch_id` 未入 `core.sale_order_projected_batch`；
     2. 读取该批次名下的 `raw.entity_head` 并加 `FOR SHARE` 锁（阻止采集中途并发移动这些头指针）；
     3. 先完整读取并校验该批次所有目标页与 `entity_key == [marketId, id]` 一致性，确认无缺页/畸形结构；
     4. 对本页/本批命中的 `(source_account, scope_base, entity_key)` 集合：
        - **先 UPSERT `core.sale_order_processed`**，且带单调防回退条件（仅当已有行的 `COALESCE(batch_business_date, '0001-01-01') <= EXCLUDED.batch_business_date` 时更新），返回实际写入/更新的 `entity_key` 集合；
        - **仅针对实际更新成功的 `entity_key` 集合执行 `DELETE FROM core.sale_order_item_processed WHERE source_account = %s AND scope_base = %s AND entity_key = ANY(%s)`**，彻底清除该单旧批次已删减或变更的旧 `itemVos` 子行；
        - **再批量 `INSERT` 本次新批次的完整 `itemVos[]` 子行**；
     5. 同事务更新 `core.sale_order_publication` 并写入 `core.sale_order_projected_batch`。
   - 借助 PG MVCC，只读查询永远不会看到“主单已新、子行仍旧”或“子行被删空”的中间态。

3. **派生日期列、原始时间戳与多币种金额保存规则**
   - **原始时间戳原样保留 `text`**（不改时区、不丢精度）：主单保留 `purchase_date`、`last_update_date`、`update_date`、`time_zone`、`earliest_ship`、`last_ship`、`earliest_delivery`、`last_delivery`。
   - **派生日期列一次算好存 `date`**（复用 `source_day()` 取前 10 位合法 ISO 日期，非法留 `NULL`）：主单存 `purchase_day`、`last_update_day`；明细子表同步存 `purchase_day`。
   - **金额与币种严格分列、绝不混币**：
     - 主单保留 `currency_code`、`order_total numeric`、`order_total_amount numeric`（拆自 `orderTotalAmount.currencyAmount`）、`order_total_currency text`（拆自 `orderTotalAmount.currencyCode`）、`ship_price numeric`、`ship_currency text`；
     - 子表保留原币金额（`selling_price`、`item_price`、`item_tax`、`shipping_price`、`shipping_tax`、`shipping_discount`、`promotion_discount`、`gift_wrap_price`、`gift_wrap_tax`、`refund_fee`，全用 `numeric`），并对 4 组成本字段（`productCost` / `productShippingCost` / `productArriveCost` / `productVat`）统一存标量 `numeric` + 拆解自对应 `*Amount` 对象的 `*_amount numeric` 与 `*_currency text`；
     - `saleOrderPromotionVOS` 按白名单（仅保留 `itemId`、`promotionId`、`promotionType`）存为 `promotions jsonb`，上游为 `null` 时保留 SQL `NULL`。
   - **常用索引**：
     - 主单：`(source_account, purchase_day)`、`(source_account, last_update_day)`、`(source_account, market_id, order_id)`、`(source_account, order_id)`；
     - 明细：`(source_account, purchase_day)`、`(source_account, market_id, asin)`、`(source_account, sku)`、`(source_account, seller_sku)`、`(source_account, order_id)`。

4. **PII 严格白名单过滤**
   - 投影器只按显式字段白名单映射主单与明细列（绝不整包存原始 JSONB 到 `core`）。
   - 主单仅允许保留粗粒度地址（`addressCountrycode`、`addressStateorregion`、`addressCity`、`addressCounty`、`addressPostalcode`）及简报所列业务字段；`buyerEmail`、`buyerName`、`buyerId`、`addressName`、`addressPhone`、`addressLine1..3` 等全部敏感/PII 字段（及未来上游新增的未白名单字段）结构上不可进入 `core`/`mart`。
   - *注：`itemVos.giftMessageText` 属于买家自由输入文本，虽列入简报明细清单，若用户希望更严格防隐私文本，可在落地前确认是否一并剔除（默认按简报先列为待确认微调项或直接排除）。*

5. **数据库角色授权与版本约束**
   - **不修改 `core.schema_version`**，最大值严格保持 `3`。
   - `yfn_collector`：授予新建 5 张 `core.*` 表的 `SELECT, INSERT, UPDATE, DELETE` 及新建 4 个 `mart.*` 视图的 `SELECT`。
   - `yfn_reader`：仅授予新建 4 个 `mart.*` 视图的 `SELECT`（不授予 `core.*`/`raw.*`）。
   - 可选只读角色兼容：迁移末尾用 `DO $$ ... IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('GRANT USAGE ON SCHEMA mart TO %I; GRANT SELECT ON ... TO %I', ...)` 兼容 `yfn_data_viewer` 与 `hermes_reader`，角色不存在时不报错。

---

### 决定点 2：`023` 的 `core`/`mart` 表结构与单日切片原子替换

1. **表结构（`core.sale_refund_order_processed`）**
   - 因 `023` 无稳定源行主键（`entity_key=[]`, `update_mode='date_slice'`），严禁编造复合业务主键；沿用 `0013` 中 `api_057` 模式，以批次内位置为键：`PRIMARY KEY (batch_id, page_no, ordinal)`（`ordinal` 为页内 1-based 序号）。
   - 核心切片列：`source_account text NOT NULL`、`scope_key text NOT NULL`（形如 `YYYY-MM-DD:{"dateType":0,"marketIds":[...]}`）、`slice_date date NOT NULL`（取自 `raw.collection_batch.business_date`，即请求查询日）、`raw_path text[] NOT NULL`。
   - 业务与金额列（拆解嵌套 `*Amount` 对象，不保留带符号展示串）：
     - `order_id text`、`market_id text`、`msku text`、`type_detail text`；
     - `price numeric`、`currency text`；
     - `base_amount numeric`、`base_currency text`（拆自 `baseAmount.currencyAmount` / `currencyCode`）；
     - `market_amount numeric`、`market_currency text`（拆自 `marketAmount.currencyAmount` / `currencyCode`）；
     - 原始时间戳 `text`：`purchase_date`、`settlement_time`、`settlement_time_market`；
     - 派生日期 `date`：`purchase_day`、`settlement_day`、`settlement_market_day`。
   - 索引：`(source_account, scope_key)`（支撑按切片高效删除）、`(source_account, slice_date)`、`(source_account, market_id, msku)`、`(source_account, order_id)`、`(source_account, purchase_day)`。

2. **单日切片原子替换与防半批/防重复机制**
   - 候选批次只从 `raw.current_batch`（`dataset='api_023'`, `status='published'`）且未入 `core.sale_order_projected_batch` 的记录中选取（已被新切片覆盖并删页的历史旧批自动跳过）。
   - 单批次事务流程（参照 `product_reviews_project.py` 的 `project_snapshot` 增强版）：
     1. 锁 `raw.current_batch` 当前行 `FOR SHARE`（防止采集端并发覆盖指针并删除 `raw.api_023_refundorder_page` 旧页）；
     2. 校验 `raw.collection_batch` 的 `status='published'`、`business_date IS NOT NULL` 及 `page_count >= 1`；
     3. 锁 `core.sale_order_publication` 对应 `(dataset='api_023', source_account, scope_key)` 行 `FOR UPDATE`，若已发布 `batch_id >= 当前 batch_id` 则跳过（防止旧批覆盖新批）；
     4. **先完整读取并校验 `1..page_count` 全部页面与行对象到内存**；若页号集合不等于 `{1..page_count}` 或结构异常，直接抛 `PlanError('SLICE_PAGES_INCOMPLETE')` 回滚，绝不触碰已有好切片；
     5. 全部校验通过后，同事务执行 `DELETE FROM core.sale_refund_order_processed WHERE source_account = %s AND scope_key = %s` → 批量 `INSERT` 新切片行（合法 0 行日会清空旧行并记录 `row_count=0`）→ UPSERT `core.sale_order_publication` → 写 `core.sale_order_projected_batch`。
   - **视图防半批双保险**：`mart.sale_refund_orders` 定义为 `core.sale_refund_order_processed f JOIN core.sale_order_publication p ON p.dataset = 'api_023' AND p.source_account = f.source_account AND p.scope_key = f.scope_key AND p.batch_id = f.batch_id`，既附带 `published_at`/`processed_at` 新鲜度元信息，又从结构上保证只暴露当前已发布完整切片。

---

### 决定点 3：投影器组织（`sale_orders_project.py`）与调度接入

1. **采用独立投影模块 + 独立锁/端口/调度，不挂入每分钟 `reporting_project.py` 共享锁**
   - **核心理由**：
     - `reporting_project.py` 每分钟执行并持有 `yfn-reporting-project` 咨询锁，而白天每 15 分钟的 `fixed_window.py`（`salesYesterdayToday`）会争抢同一把锁且 `lock_timeout='30s'`。
     - `020` 含大量嵌套 `itemVos` 拆解与主子表 DELETE+INSERT，补采期间（约 708 个 `020` 批次 + 708 个 `023` 批次）若挂在同一把锁下，极易拖慢每分钟广告/销售投影并触发 `fixed_window.py` 的 `PROJECTION_LOCK_TIMEOUT`。
     - 日常阶段 `020`、`023` 仅在凌晨 `00:46`/`00:48` 各采集一次，完全无需每分钟轮询 1440 次。
   - **独立资产与复用边界**：
     - 独立幂等账本：`core.sale_order_projected_batch`（字段：`batch_id PK`, `dataset IN ('api_020','api_023')`, `projected_at`, `row_count`, `item_row_count`, `warnings`）。
     - 独立发布元数据表：`core.sale_order_publication`（主键 `(dataset, source_account, scope_key)`，含 `business_date`, `batch_id`, `published_at`, `processed_at`, `page_count`, `row_count`, `item_row_count`, `warnings`），视图暴露为 `mart.sale_order_publications`。
     - 独立游标文件：`collectors/sale_orders_progress.json`（格式同 `reporting_progress.json`，复用 `reporting_project.py` 的 `resolve_authorization`/`load_cursor`/`save_cursor`/`pass_window`/`next_cursor`/`run_pass` 公共函数）。
     - 独立 PG 咨询锁：`yfn-sale-orders-project`（与 `yfn-reporting-project` 零互斥）。
     - 独立本地隧道端口：`16991`（与 `reporting_project.py` 的 `16990`、`fixed_window.py` 的 `16970..16972`、`raw_collect.py` 的 `16000+id` 完全隔离）。
   - **授权与运行参数**：
     - 复用 `reporting_runtime.json` 的 `projection_enabled` 和 `config_path`（无需改现有配置）；默认单轮 `batch_cap=20`，支持命令行 `--batch-cap N` 与 `--max-passes M`（用于补采追平时手动快速排空，日常定时任务无需高上限）。
   - **青龙调度接入**：
     - 新增 1 个轻量青龙定时任务（例如每 15 分钟 `7,22,37,52 * * * *`，错开 `fixed_window` 的整刻钟点，或 `01:00-02:30` 每 5 分钟 + 其余时段每小时一次）；无待投影批次时仅执行 2 条索引查询即退出（<1s），有新批次时稳定增量入库，彻底不影响广告销售每分钟投影。

---

### 决定点 4：600 天四路并行补采的分步执行与避让机制

1. **新增独立手动补采入口 `collectors/yfn_backfill.py`（不动 `daily_runtime.json`，不开 `raw_runtime.json`）**
   - **配置只读复用**：只读读取 `daily_runtime.json` 中的 `config_path`、`timezone`、`warehouse_ids`、`allowed_interfaces`，校验 `execution_enabled == true`、`scope_confirmed == true` 且目标接口在白名单 `{'020','023','027','072'}` 内；绝不修改 `daily_runtime.json`，也绝不开启 `raw_runtime.json`。
   - **严格日期边界与断点续跑**：强制显式传参 `--interface`、`--start YYYY-MM-DD`、`--end YYYY-MM-DD`、`--phase-id backfill_20250101_20260823`，硬校验 `start <= end <= 2026-08-23` 且 `< today`；按**日期正序（`2025-01-01` → `2026-08-23`）**推进（契合 `020`/`027` 的 `entity_head` 按 `business_date` 单调推进语义），复用 `raw_collect.capture()` 的 `phase_id` 跳过逻辑实现精确断点续跑。
   - **绝不污染日常回执**：不写 `.initial-complete` 与 `.daily-complete` 文件，避免影响日常 14 天回看游标或子接口依赖校验。
   - **端口与锁精细化避让**：
     - 使用独立隧道端口 `16800 + int(interface_id)`（即 `16820`、`16823`、`16827`、`16872`），与 `raw_collect.py`（`16020`/`16023`/`16027`/`16072`）及投影端口彻底隔离；
     - **短持锁、逐单元释放**：打破 `raw_collect.run()` 全程持锁 600 天的行为——对 `020/023/027` 按**单日**、对 `072` 按**单个 `(day, variant)` scope** 循环：`检查避让窗口 → 获取 endpoint 文件锁与 PG 咨询锁 → 调用 capture() 采完 1 个单元 → 立即释放双锁`；若遇 `INTERFACE_OR_PARENT_BUSY` 或 `SAME_INTERFACE_RUNNING`，短暂退避（如 15s）后重试有限次或干净退出；
     - **内置上海时区黑窗自动停机（`Asia/Shanghai`）**：
       - `072`：在进入白天窗口前（`07:50`–`18:55`）及凌晨日常回看窗口（`01:35`–`02:30`）前自动优雅退出（exit 0，输出 `paused_for_blackout` 与已完成最后日期），仅在 **`19:00`–`01:35`（6.5h）** 和 **`02:30`–`07:50`（5.3h）** 两段黄金无冲突窗口运行；
       - `020`、`023`、`027`：在凌晨日常窗口（`00:40`–`01:15`）自动暂停，其余时段均可四路并行（互不共享端点锁、限速时间戳与隧道端口，`RawApi.token()` 已有 `wait=True` 令牌缓存锁协调）。

2. **分步执行顺序（服务器每次一步，先出本地 txt 命令文件经用户授权再跑）**
   - **第 1 步（建表 + 现有 108 天实数冷启验收，0 次 ERP 请求）**：
     - 部署数据库迁移与 `sale_orders_project.py`；手动运行 `sale_orders_project.py --batch-cap 50 --max-passes 10`，将库内已有的近 108 天 `020`/`023` 全部投影入 `core`/`mart`，提前验证字段解析、PII 隔离、主子表一致性与单批投影耗时。
   - **第 2 步（双边界 6 天探路，验证 2025 留存与衔接无缝）**：
     - 用 `yfn_backfill.py` 对四路接口分别探路 **最远端 `2025-01-01..2025-01-03`** 与 **衔接端 `2026-08-21..2026-08-23`**（`072` 探路放在非黑窗时段执行）；核验上游是否保留 2025-01 数据、实测单日页数与耗时、确认 `2026-08-21..23` 不回退 `2026-08-24+` 的 `entity_head`，并跑一次投影确认探路数据入 `mart`。
   - **第 3 步（快三路 `020`/`023`/`027` 并行补采 + 投影追平）**：
     - 避开 `00:40`–`01:15`，三路并行补采 `2025-01-04..2026-08-20`（预计总耗时约 15~35 分钟；若探路发现 `020` 页数偏大，可拆为每 150~200 天一段稳步推进）；
     - 完成后运行 `sale_orders_project.py --batch-cap 50 --max-passes 30` 排空 `020`/`023` 全部积压，同时确认每分钟 `yfn_project.py` 自动排空 `027`（~600 批约 6~10 分钟）。
   - **第 4 步（慢路 `072` 夜间分段补采 + 随采随投）**：
     - 利用夜间无冲突窗口（`19:00`–`01:35` 及 `02:30`–`07:50`，每日约 11.8 小时）分 1~2 晚跑完 `072` 剩余日期（约 4,800 个 scope，单批 5s 限速使入库速率约 8~12 批/分钟，现有每分钟 `yfn_project.py` 可实时消化，不堆积积压）。
   - **第 5 步（青龙定时上线 + 只读全量对账）**：
     - 为 `sale_orders_project.py` 启用独立青龙定时任务；
     - 派只读查询脚本执行全量对账：
       1. 日期连续性：`2025-01-01` 至昨日，`072`（每日 8 变体）、`023`、`020`、`027` 在 `raw.current_batch` 无断档；
       2. `raw` 与 `mart` 行数一致性：`020`（`raw.entity_head` 行数 == `mart.sale_orders` 行数，且 `SUM(item_count) == COUNT(mart.sale_order_items)`）、`023`（`raw.current_batch` 对应 `row_count` 之和 == `mart.sale_refund_orders` 行数）、`027`（`raw.entity_head` == `mart.product_return_orders`）、`072`（`mart.reporting_coverage` 无未投影批次）；
       3. 合规复核：`information_schema.columns` 核验 `core/mart` 订单相关表视图不含任何 PII 列名、`core.schema_version` 最大值仍为 `3`；
       4. 排班复核：观察次日凌晨日常任务与白天 `08:00` 起的 `salesYesterdayToday` 均无锁冲突、无超时。

---

## 改动范围

- **数据库迁移（1 个新增 SQL 文件）**：
  - `database/migrations/<下一序号>_sale_orders_processed.sql`（不改 `core.schema_version`，保持 3）：
    - 新建 `core.sale_order_projected_batch`、`core.sale_order_processed`、`core.sale_order_item_processed`、`core.sale_refund_order_processed`、`core.sale_order_publication` 及查询索引；
    - 新建 `mart.sale_orders`、`mart.sale_order_items`、`mart.sale_refund_orders`、`mart.sale_order_publications`；
    - 授权 `yfn_collector`、`yfn_reader`，条件兼容授权 `yfn_data_viewer`、`hermes_reader`。
- **采集与投影脚本（2 个新增 Python 文件，尽量零改动现有核心脚本）**：
  - `collectors/sale_orders_project.py`：`020`（entity 主子表原子投影）+ `023`（date_slice 切片原子替换）独立投影器及 CLI 入口（独立锁 `yfn-sale-orders-project`、独立端口 `16991`、独立游标 `sale_orders_progress.json`）。
  - `collectors/yfn_backfill.py`：历史区间补采手动 CLI（只读引用 `daily_runtime.json`、强制日期边界与 `phase_id`、独立端口 `16800+id`、逐日/逐 scope 释放锁、内置上海时区黑窗自动暂停、不写日常回执）。
- **自动化测试（按项目现有测试目录补充离线单测）**：
  - `020` PII 白名单过滤、主子表 `entity_head` 推进时旧子行清理、乱序批不回退、`*Amount` 拆解与 `saleOrderPromotionVOS` 解析单测；
  - `023` 完整切片替换、0 行切片清空、缺页中止保留旧切片、旧批不覆盖新批单测；
  - `yfn_backfill.py` 日期边界校验、黑窗暂停判定、端口隔离与逐单元锁释放单测。
- **服务器交付操作（待授权、每次一步先给本地 txt 命令文件）**：
  - 执行数据库迁移 → 上传新脚本 → 现有 108 天投影验收 → 6 天探路 → 快三路并行补采与追平 → `072` 夜间补采 → 配置 `sale_orders_project.py` 青龙定时任务 → 只读对账。

---

## 风险与代价

1. **上游 2025 年初历史数据留存或字段漂移风险**：
   - 积加 ERP 对 2025 年初订单/退款/销售接口可能存在历史截断、旧数据部分字段为空或结构微异（如 `itemVos` 为 `null`、`*Amount` 缺失）。
   - **缓解**：第 2 步优先探路 `2025-01-01..2025-01-03`，第一时间暴露留存上限与旧记录结构；`sale_orders_project.py` 对 `*Amount` 与可空数值做宽松安全拆解，但对核心结构缺失保持 fail-closed 报错而非静默写脏数据。
2. **`020` 按 `lastUpdateDate` 采集的口径边界**：
   - `020` 过滤条件是 `lastUpdateStartDate..lastUpdateEndDate` 而非 `purchaseDate`：一方面可能带入少量 2024 年底下单但在 2025 年初有状态更新的订单（属正常现象，下游按 `purchase_day` 过滤即可）；另一方面若某笔 2025 年订单在 `2026-08-24` 后再次更新，其最新版本已在近 108 天库中，通过 `raw.entity_head` 的 `business_date <=` 与投影单调校验不会回退。
3. **`023` 无稳定源主键且 `dateType=0` 依赖切片重放**：
   - 若未来上游对超过 14 天前的历史退款单发生延迟记账，日常 14 天回看不会覆盖更早切片；如需纠偏，只能用 `yfn_backfill.py` 重放对应历史日期切片（投影层已支持原子替换）。
4. **`072` 补采耗时与网络抖动/分页总条数变化**：
   - 600 天 × 8 变体在 5s/次限速下需 7.5~15 小时，期间可能遇到偶发网络超时或 `TOTAL_CHANGED`（契约已配 `total_change_restarts: 1`）。
   - **缓解**：分 1~2 个夜间无冲突窗口运行，依托 `phase_id` 断点续跑，单日/单变体失败后重跑自动跳过已完成项，不重采已成功数据。
5. **存储与索引增长代价**：
   - 600 天 `020` 原始 JSON 页（含 `itemVos`）+ `core` 主子表与索引会带来可观的磁盘与 WAL 增量，执行全量补采前应在探路阶段同步估算 600 天磁盘占用并在服务器上先核对 PG 剩余空间。
6. **新增 1 个青龙定时任务与 2 个脚本的运维面**：
   - 相比塞进 `reporting_project.py`，独立投影器多 1 个青龙定时任务和 1 个游标文件，但换来了与每分钟广告/销售投影及白天 15 分钟 `fixed_window` 刷新的完全锁隔离，稳定性收益远大于运维成本。

---

## 明确不做

- **不修改 `frontend/` 与 `backend/` 任何代码与接口**（本轮止于 `mart` 层只读暴露，前端页面与后端业务查询留待下一阶段）。
- **不升级 `core.schema_version`**（严格维持最大值为 `3`，不破坏 `fixed_window.py` 与 `raw_collect.py` 的版本硬校验）。
- **不修改 `daily_runtime.json`，不开启 `raw_runtime.json` 的执行开关**，不改写现有日常采集回执文件。
- **不解封已排除的 `019`、`021`、`022` 接口**，**不补采 `070`（60s/次）的 2025 历史数据**，**不重采已覆盖 `2019-09`～`2026-12` 的汇率数据**。
- **不在 `core`/`mart` 中保存任何买家隐私/PII 字段**（`buyerEmail`、`buyerName`、`buyerId`、`addressName`、`addressPhone`、`addressLine1..3` 等），也不在 `mart` 视图中直读任何 `raw.*` 表。
- **不在 `020`/`023` 投影层做汇率换算、跨币种汇总或业务指标聚合**（保持源币种与原始粒度，汇总与换算由后续分析层按需结合 `mart.exchange_rates` 处理）。
- **不擅自操作 Git、不未经授权执行任何服务器变更命令**。
