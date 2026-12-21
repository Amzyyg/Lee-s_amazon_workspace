## 需求理解

本轮任务是在保持线上日常采集与每分钟投影稳定运行的前提下，完成两件事并严格止步于 `mart` 只读层暴露：
1. **600 天四路历史补采（`2025-01-01` 至 `2026-08-23`）**：将 `072`（销售表现，5s/次，每日 8 个 `groupByType` 变体）、`027`（退货订单列表，0.2s/次，`entity`）、`020`（订单列表，0.2s/次，`entity`）、`023`（退款订单列表，0.2s/次，`date_slice`）补齐，与库内已连续无断档的 `2026-08-24` 至今数据无缝衔接。其中 `072` 与 `027` 复用既有投影链路入库。
2. **`020` 与 `023` 加工层建设与存量+增量追平**：参照 `0013`（`product_reviews_project.py`）的“持久化类型表 + 模块独立账本/发布表 + `mart` 视图纯读 `core` 表（查询期零 `raw` 访问）”架构，为 `020` 与 `023` 建立 `core` 表与 `mart` 视图，将库内已有的近期 108 天存量及本轮 600 天补采批次完整投影入库。

源码核查确认了四条关键工程红线：
- **版本号硬锁**：`raw_collect.py` 与 `fixed_window.py` 硬校验 `max(core.schema_version) == 3`，新迁移绝对不能递增 `core.schema_version`。
- **双锁与端口时限**：`raw_collect.py` 与 `fixed_window.py` 对单接口均取非阻塞独占文件锁（遇占锁即报 `INTERFACE_OR_PARENT_BUSY` 失败）；`fixed_window.py`（白天每 15 分钟跑 `salesYesterdayToday`）在写库投影时等待 `yfn-reporting-project` 咨询锁的超时上限仅为 **`30s`**；每分钟 `yfn_project.py` 独占本地隧道端口 `16990`。因此补采不能霸占 `072` 端点锁，新投影也不能拖长 `yfn-reporting-project` 持锁时间。
- **配置与回执隔离**：不得开启仓库默认关闭的 `raw_runtime.json`，不得修改 `daily_runtime.json`，也不得覆盖 `collector-state/raw-*.initial-complete` 或 `.daily-complete` 回执文件。
- **隐私与操作合规**：严禁买家姓名/邮箱/电话/详细街道等 PII 进入 `core`/`mart`；服务器严格执行“每次一步、先给本地 `txt` 命令文件经用户授权再跑”。

## 方案要点

### 1. `020` 订单表的 `core`/`mart` 结构、子行原子清理与角色授权

- **表拆分粒度（主单表 + 商品明细子表，拒绝单表扁平化）**：
  - `orderTotal`、`shipNumber`、`orderStatus`、`b2b`、`refund`、`returns` 等均为订单头粒度指标；一笔订单可含 `0..N` 条 `itemVos`。若拍平为单表，多商品订单会造成单头金额与订单数重复累加，且 `itemVos` 为空的异常/待定单会丢失或产生伪空行，违背 `0001` 确立的 `no mixed-grain or mixed-currency sums` 原则。
  - **主单表 `core.sale_order_processed` → 视图 `mart.sale_orders`**：
    - 主键：`PRIMARY KEY (source_account, scope_base, entity_key)`，与 `raw.entity_head`（`entity_key` 为 `raw_collect` 生成的 `[marketId, id]` JSON 数组文本）严格 1:1，一行即一个已发布最新订单头。
    - 索引：`(source_account, purchase_day, market_id)`、`(source_account, last_update_day)`、`(source_account, order_id)`（供关联 `023`/`027`）。
  - **商品明细子表 `core.sale_order_item_processed` → 视图 `mart.sale_order_items`**：
    - 主键：`PRIMARY KEY (source_account, scope_base, entity_key, item_ordinal)`（`item_ordinal integer CHECK (item_ordinal > 0)` 为该单 `itemVos[]` 内 `1..N` 序号，彻底规避上游异常单 `itemId` 为空或拆行同 `itemId` 引发整批唯一约束崩溃；同时完整保留 `source_item_id` 即 `itemVos[].id`、`fid`、`item_id` 字段），并建立外键 `FOREIGN KEY (source_account, scope_base, entity_key) REFERENCES core.sale_order_processed (source_account, scope_base, entity_key) ON DELETE CASCADE`。
    - 冗余查询键与索引：子表冗余携带父单 `order_id`、`market_id`、`currency_code`、`order_status`、`purchase_date`、`purchase_day`、`last_update_day`，建立 `(source_account, purchase_day, market_id, asin)`、`(source_account, seller_sku)`、`(source_account, sku)`、`(source_account, order_id)` 索引，使按日/站点/ASIN/SKU 的明细查询无需回连主单表。
- **`entity_head` 推进到新批次时的子行原子清理机制**：
  - 同一订单被修改或部分取消后，新批次的 `itemVos` 条数可能减少甚至变为空数组 `[]`；仅做 `UPSERT` 会导致旧批次多余序号的子行残留。
  - 在 `project_entity_020` 的**单个数据库事务（`with conn.transaction():`）**内，使用服务端游标（`itersize=1`，内存封顶 1 页 100 单）逐页处理当前批次被 `raw.entity_head` 指向的目标订单：
    1. 先在内存完成该页全部目标订单的身份核验（`json.loads(entity_key) == [marketId, id]`）及主单行、`itemVos` 子行构造（`itemVos` 为 `None` 或 `[]` 时保留主单、子行列表为空；非 `list` 非 `None` 抛 `PlanError` 回滚整批）；
    2. `INSERT INTO core.sale_order_processed ... ON CONFLICT (source_account, scope_base, entity_key) DO UPDATE SET ...` 更新这批主单；
    3. 按这批订单主键一次性精准清空旧子行：`DELETE FROM core.sale_order_item_processed f USING unnest(%s::text[], %s::text[]) AS t(scope_base, entity_key) WHERE f.source_account = %s AND f.scope_base = t.scope_base AND f.entity_key = t.entity_key`；
    4. `executemany` 批量插入新批次的全部子行；
    5. 全部页流式处理完毕并核对无缺页（`HEAD_PAGE_MISSING` 校验）后，在同一事务内更新 `core.sale_order_publication` 并记入 `core.sale_order_projected_batch`。
  - 依托 PostgreSQL MVCC，读侧要么看到上一版完整主子行，要么看到新版完整主子行，绝无“半批空子行”或“新头配旧尾”。
- **字段类型、派生日期与原币/`*Amount` 保存规则**：
  - **标识符对齐**：`id`、`order_id`、`seller_order_id`、`market_id`、`shipment_warehouse_id`、`server_id`、`selling_manager_id`、`source_item_id`、`fid`、`item_id` 统一经 `contracts.text()` 存为 `text`，与既有 `mart.shops`、`mart.listings`、`mart.product_return_orders` 关联时零隐式类型转换；布尔列（`bogus_flag`、`evaluation`、`vat_permission`、`buyer_requested_cancel`）存 `boolean`，状态/计数标记（`order_status`、`b2b`、`tbyb_order`、`rating`、`refund`、`returns`、`vat`）存 `integer`。
  - **时间戳与派生日历日**：`purchase_date`、`last_update_date`、`update_date`、`time_zone`、`earliest_ship`、`last_ship`、`earliest_delivery`、`last_delivery` 原样存 `text`（不臆测源时区强转 `timestamptz`）；投影时用 `source_day(val[:10])` 一次性派生 `purchase_day date` 与 `last_update_day date`。
  - **原币与嵌套 `*Amount` 无损拆平**：不混币、不相互覆盖。主单同时保留 `currency_code text` + `order_total numeric` 与 `order_total_currency_amount numeric` + `order_total_currency_code text`（拆自 `orderTotalAmount`），以及 `ship_number numeric`、`ship_price numeric`、`ship_currency text`；明细行保留订单币种下的各销售/税费/折扣列（`quantity_ordered`、`quantity_shipped`、`selling_price`、`item_price`、`item_tax`、`shipping_price`、`shipping_tax`、`shipping_discount`、`promotion_discount`、`gift_wrap_price`、`gift_wrap_tax`、`refund_fee` 均为 `numeric`），对 4 个成本/VAT 字段（`productCost`/`productShippingCost`/`productArriveCost`/`productVat`）分别拆存顶层原值（如 `product_cost numeric`）与 `*Amount` 对应的 `*_amount numeric` + `*_currency text`；`saleOrderPromotionVOS` 按白名单键 `('itemId', 'promotionId', 'promotionType')` 清洗后存入 `sale_order_promotions jsonb`（源为 `null` 时存 `NULL`）。
- **PII 严格白名单过滤**：
  - 投影器采用显式字段白名单映射，不存任何整行 `jsonb`。严禁入库并物理丢弃 `buyerEmail`、`buyerName`、`buyerId`、`addressName`、`addressPhone`、`addressLine1`、`addressLine2`、`addressLine3` 及所有未声明字段；同时排除买家自由文本列 `giftMessageText`（赠言极易夹带收礼人/买家的真实姓名与电话，不入 `core`/`mart`）。地址仅保留行政与邮编列：`address_country_code`、`address_state_or_region`、`address_city`、`address_county`、`address_postal_code`。
- **数据库角色兼容授权**：
  - 必选角色：`GRANT SELECT, INSERT, UPDATE, DELETE ON core.<5张新表> TO yfn_collector;`；`GRANT SELECT ON mart.<4个新视图> TO yfn_reader, yfn_collector;`。
  - 可选只读角色兼容：通过 `DO $$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['yfn_data_viewer', 'hermes_reader'] LOOP IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('GRANT USAGE ON SCHEMA mart TO %I', r); EXECUTE format('GRANT SELECT ON mart.sale_orders, mart.sale_order_items, mart.sale_refund_orders, mart.sale_order_publications TO %I', r); END IF; END LOOP; END $$;` 动态检测授权，保证无该角色的本地/测试环境与有该角色的生产环境均幂等通过。

### 2. `023` 退款单表的 `core`/`mart` 结构与 `date_slice` 切片原子替换

- **表结构与物理位置主键**：
  - 新建 `core.sale_refund_order_processed` → 视图 `mart.sale_refund_orders`。因上游无稳定单行 ID（同一 `(orderId, msku, typeDetail, settlementTime)` 在同一秒内可能存在两笔合法同额部分退款/费用调整），严格遵循契约不臆造业务复合主键，定义主键为 `PRIMARY KEY (source_account, scope_key, page_no, ordinal)`（`ordinal` 为页内 `1..N` 序号），从数据库约束层面杜绝同一 `(source_account, scope_key)` 切片残留两批重复数据。
  - 字段定义：保存 `batch_id`、`scope_base`、`slice_date date NOT NULL`（取自 `raw.collection_batch.business_date`）、`order_id text`、`market_id text`、`msku text`、`type_detail text`、`raw_path text[] NOT NULL`。
  - **三组金额与时间戳处理**：顶层 `(price numeric, currency text)`、`baseAmount` 拆为 `(base_amount numeric, base_currency text)`、`marketAmount` 拆为 `(market_amount numeric, market_currency text)`，全部显式保留 `currencyAmount`（`numeric`）与 `currencyCode`（`text`），舍弃纯展示用的 `amountWithSymbol`/`currencySymbol`（源嵌套对象为 `null` 时两列置 `NULL`，非 `dict` 抛 `PlanError`）。保留原始时间字符串 `purchase_date`、`settlement_time`、`settlement_time_market`（`text`），一次性派生 `purchase_day`、`settlement_day`、`settlement_market_day`（`date`）。建索引：`(source_account, slice_date, market_id)`、`(source_account, settlement_day, market_id)`、`(source_account, order_id)`、`(source_account, msku)`。
- **按 `(source_account, scope_key)` 原子替换协议（防重复、防旧盖新、防半批暴露）**：
  - `023` 每日请求对应独立 `scope_key = 'YYYY-MM-DD:{"dateType":0,"marketIds":[...]}'`，在 `raw.current_batch` 中每天各占一行指针。投影单批次时在**同一事务**内执行：
    1. **锁当前指针防删页**：`SELECT c.scope_key, c.published_at, b.business_date, b.page_count, b.scope->>'scope_base' FROM raw.current_batch c JOIN raw.collection_batch b ON b.batch_id = c.batch_id AND b.dataset = c.dataset WHERE c.batch_id = %s AND c.dataset = 'api_023' AND c.source_account = %s AND b.status = 'published' FOR SHARE OF c`。若该批次已被更新批次替换（无返回）则立即跳过；持有 `FOR SHARE` 期间，`raw_collect.publish()` 的 `FOR UPDATE` 被互斥阻塞，不会在投影读页中途删除原始页。
    2. **单调递增守卫**：`SELECT batch_id FROM core.sale_order_publication WHERE dataset = 'api_023' AND source_account = %s AND scope_key = %s FOR UPDATE`；若已有 `batch_id >= 当前 batch` 则跳过，杜绝回绕旧批次覆盖新切片。
    3. **同事务先删后流式写入 + 整批页数硬校验**：执行 `DELETE FROM core.sale_refund_order_processed WHERE source_account = %s AND scope_key = %s`；用 `itersize=1` 游标按 `page_no` 顺序流式解析插入每页记录；结束后硬校验 `page_count >= 1` 且实读页号集合严格等于 `set(range(1, page_count + 1))`。若上游当天确为 0 条退款（`page_count=1, rows=[]`），旧切片被合法清空并记录 `row_count=0`；若缺页或字段异常，抛 `PlanError` 触发整事务回滚，原先已发布的切片数据与发布时间毫发无损。
    4. **同步登记元数据**：同事务 `UPSERT` `core.sale_order_publication` 并插入 `core.sale_order_projected_batch`。

### 3. 投影器组织（`sale_orders_project.py`）与无阻塞调度接入

- **独立元数据三件套（绝不混入 `core.reporting_batch`）**：
  1. **幂等账本表 `core.sale_order_projected_batch`**：`(batch_id bigint PK REFERENCES raw.collection_batch, dataset text CHECK IN ('api_020','api_023'), projected_at timestamptz, row_count bigint, item_count bigint, warnings text[])`。
  2. **独立进度游标 `collectors/sale_orders_progress.json`**：复用 `reporting_project` 的 `load_cursor / pass_window / next_cursor / save_cursor` 前进+回绕算法。候选批次 SQL 由 `raw.entity_head`（`api_020`，确保非最新批次上仍存活的历史订单头一个不漏）与 `raw.current_batch`（`api_023`，覆盖全部日期切片）`UNION` 后过滤 `sale_order_projected_batch.batch_id IS NULL`。
  3. **发布状态表 `core.sale_order_publication` 与视图 `mart.sale_order_publications`**：主键 `(dataset, source_account, scope_key)`（`api_020` 填 `scope_base`，`api_023` 填按日 `scope_key` 并附 `business_date`），记录 `batch_id`、`published_at`、`processed_at`、`page_count`、`row_count`、`item_count`、`warnings`。表未就绪时 `schema_ready()` 返回 `sale_orders_skipped`，不阻断其他模块。
- **挂入 `reporting_project.py` 但“先解锁后执行 + 独立咨询锁 + 双限流” + 独立端口追平入口**：
  - **为什么不能直接共用 `yfn-reporting-project` 锁跑大 `batch_cap=100`**：① 白天每 15 分钟的 `fixed_window.py` 等 `yfn-reporting-project` 锁超过 `30s` 即报 `PROJECTION_LOCK_TIMEOUT`；② `yfn_project.py` 占用本地端口 `16990`，若单轮总耗时超 `60s`，下一分钟定时任务建隧道会撞端口失败。
  - **模块独立咨询锁 `yfn-sale-orders-project`**：`sale_orders_project` 写入的 `core.sale_*` 表与 `reporting`、`product_reviews`、`fba_transit` 物理完全无交集，使用专属 `pg_try_advisory_lock(hashtextextended('yfn-sale-orders-project', 0))`。
  - **日常零新增青龙任务接入**：在 `reporting_project.py` 跑完既有三模块后，**先显式 `pg_advisory_unlock('yfn-reporting-project')` 释放主报表锁**，再在原 `conn` 上调用 `sale_orders_project.run()`，并对单轮施加**双重上限**：单轮最多处理 `min(cap, runtime.get('sale_orders_batch_cap', 20))` 个批次，且批间检查软时限 `15s`（到点即保存游标优雅收尾）。日常凌晨 `020`+`023` 共 28 批，2 分钟内静默消化，且对 `fixed_window.py` 零锁阻塞、对 `16990` 端口零超时风险。
  - **独立 CLI 追平通道（本地隧道端口 `16992`）**：`sale_orders_project.py` 支持独立命令行运行（支持 `--config` 与 `--batch-cap`），使用专属隧道端口 `16992`（避开 `16990` 及 `16970..16972`、`16001..16969`）并取 `yfn-sale-orders-project` 锁。首轮消化 108 天存量或 600 天补采高峰时，可单独授权跑一次大 `batch-cap` 快速排空；期间每分钟 `yfn_project.py` 见 `yfn-sale-orders-project` 已占锁即记 `skipped_busy` 并以退出码 `0` 秒退，互不干扰。

### 4. 600 天四路并行补采的分步执行与避让机制

- **不改日常配置的专用补采入口 `collectors/raw_backfill.py`**：
  - 仅通过显式参数 `--runtime /ql/data/yfn-new-private/backfill_runtime.json --interface {020,023,027,072} --start YYYY-MM-DD --end YYYY-MM-DD` 启动。入口先硬校验 `backfill_enabled is True`、`scope_confirmed is True`、接口属于 `['020','023','027','072']` 且 `2025-01-01 <= start <= end <= 2026-08-23`。**全程不碰 `raw_runtime.json`（保持 `false`）、不碰 `daily_runtime.json`、不读写 `collector-state/raw-*.initial-complete` 或 `.daily-complete`**。
  - 底层直接复用 `raw_collect.RawApi`、`raw_collect.capture` 与 `raw_plan.base_requests`，不复制分页/脱敏/入库代码。
  - **倒序日期推进（`end` → `start`，即从 `2026-08-23` 往 `2025-01-01` 倒推）**：① 优先打通与 `2026-08-24` 相邻的近期历史；② 对 `020`/`027` 实体模式，同一订单在 600 天内若有多次更新，倒序会最先写入最新一次快照，`raw.entity_head` 的 `business_date <= excluded` 条件会自动挡住更早日期的旧状态，大幅减少无效 `core` 覆写。
  - **按 `(dataset, source_account, scope_key)` 幂等跳过**：开抓单日某变体前先查 `raw.current_batch` 是否已存在 `published` 批次，已存在则打印 `already_existing_published` 并以 `0` ERP 请求跳过，任何中断重跑均天然断点续传。
- **分段释放锁与精确时段避让机制**：
  - 四路接口端点不同，各自拥有独立文件锁与独立隧道端口（`16020`/`16023`/`16027`/`16072`），共享 `raw-token.lock` 阻塞等待刷新即可，天然支持四路并发而不互锁。
  - **关键机制——按日/按时间片退出 `ExitStack` 彻底释放锁**：不同于 `raw_collect.run()` 一次锁死跑完全部日期，`raw_backfill.py` 在每抓完一个自然日后检查上海时间（`Asia/Shanghai`），一旦临近排班窗口即退出 `ExitStack`（同步释放端点文件锁、PG 咨询锁并关闭 SSH 隧道）：
    1. **凌晨全接口静默窗（`00:40–02:15`）**：四路统一在 `00:40` 前释放全部锁与隧道暂停（或本段结束退出），完整让出 `00:46`(`020`)、`00:48`(`023`)、`00:52`(`027`) 与 `01:46`(`072` 14 天回看，耗时约 12–15 分钟)。
    2. **`020`/`023`/`027` 快路调度**：0.2s/次，600 天单路仅需约 **10–15 分钟**，且白天无任何排班任务，安排在白天（如 `09:30–23:30`）分两段即可无冲突跑完。
    3. **`072` 慢路调度与白天 15 分钟刻度礼让**：5s/次 × 8 变体，单日约 40–65 秒，600 天共需约 **8.5–10 小时**。主执行窗口放在 **`19:00–00:40`（5h40m）与 `02:15–07:50`（5h35m）夜间无排班连续长窗**（1–2 晚即可全速跑完）；同时在 `raw_backfill.py` 内置**白天刻度硬守卫**：若在 `07:55–18:55` 期间运行 `072`，仅允许在每刻钟的 **`:05:00` 至 `:12:59`** 之间持锁启动新一天（预留 `≥120s` 缓冲保证单日 ~50s 抓取在 `:14:30` 前释放锁），`:13:00` 至 `:04:59` 期间完全放空端点锁，避开 `:00/:15/:30/:45` 准点抢锁启动（持锁约 3.5–4 分钟）的 `salesYesterdayToday`；重入拿锁若遇 `INTERFACE_OR_PARENT_BUSY` 自动退避 `30s` 重试。
- **分步执行、探路、投影追平与只读对账步骤（每步先提供本地 `txt` 命令经授权执行）**：
  1. **步骤 1（迁移与 108 天存量零请求探路）**：服务器应用迁移 SQL（当场校验 `max(core.schema_version) = 3`）；对库内现存 108 天 `020`/`023` 执行 `sale_orders_project.py --batch-cap 5` 小批探路，核实字段解析、`*Amount` 拆解、PII 零入库及 `023` `dateType=0` 对应的真实日期轴；确认无误后排空 108 天存量至 `pending = 0`。
  2. **步骤 2（3 天衔接探路：`2026-08-21..2026-08-23`）**：写入 `/ql/data/yfn-new-private/backfill_runtime.json`，四路各跑 `2026-08-21..2026-08-23` 3 天；随即原样重跑一次确认全部命中 `already_existing_published`（`0` ERP 请求）、核验 `.initial-complete`/`.daily-complete` 时间戳未变、每分钟 `yfn_project.py` 自动投影入 `mart` 且 `salesYesterdayToday` 正常全绿。
  3. **步骤 3（600 天分段补采与投影追平：`2026-08-20` → `2025-01-01`）**：`020`/`023`/`027` 按半年分 3 段在白天跑完；`072` 按季度分 6–7 段（每段约 90 天 ≈ 1.3–1.5 小时）在晚间窗口推进。投影由每分钟 `yfn_project.py` 自动消化，必要时在 `16992` 端口跑一次 `sale_orders_project.py` 加速清零；全部完成后将私有 `backfill_runtime.json` 的 `backfill_enabled` 置回 `false`。
  4. **步骤 4（只读对账验收）**：通过本地只读脚本分日历段核验四项指标：
     - **连续性**：`2025-01-01` 至昨日无缺日——`mart.reporting_coverage` 中 `072` 每日 8 个 `dimension` 齐全且 `projected_rows IS NOT NULL`；`mart.sale_order_publications` 中 `api_023` 每日切片齐全；`raw.current_batch` 中 `api_020`/`api_027` 每日批次齐全；所有投影器 `pending_before = 0`。
     - **完整性不变量**：`mart.sale_orders` 总行数严格等于 `raw.entity_head (dataset='api_020')` 总行数；`mart.sale_order_items` 与 `mart.sale_orders` 之间 `0` 孤儿行且父子 `batch_id` 100% 一致；`mart.sale_refund_orders` 总行数严格等于 `mart.sale_order_publications (dataset='api_023')` 的 `SUM(row_count)`。
     - **PII 零泄漏**：查询 `information_schema.columns` 确认新 `core`/`mart` 对象不含 `buyer*`、`address_name`、`address_phone`、`address_line*`、`gift_message*` 及整行原始 JSON 列。
     - **跨接口业务抽检**：按月抽检 `mart.sale_orders` / `mart.sale_order_items` 订单数与销量同 `mart.reporting_sales_daily (dimension='date')`、`mart.sale_refund_orders` 同 `mart.product_return_orders` 的量级一致性（仅核验无断崖漏采，不强行抹平接口固有口径差异）。

## 改动范围

- `database/migrations/001x_sale_orders_processed.sql`（新建，序号顺延库内最新迁移，**不写 `core.schema_version`**）：创建 `core.sale_order_processed`、`core.sale_order_item_processed`、`core.sale_refund_order_processed`、`core.sale_order_publication`、`core.sale_order_projected_batch` 五张表与索引，创建 `mart.sale_orders`、`mart.sale_order_items`、`mart.sale_refund_orders`、`mart.sale_order_publications` 四个只读视图及角色兼容授权。
- `collectors/sale_orders_project.py`（新建）：实现 `020` 主子表原子投影、`023` 按日切片原子替换、独立游标与账本维护，以及使用 `16992` 隧道端口和 `yfn-sale-orders-project` 咨询锁的独立 CLI 入口。
- `collectors/reporting_project.py`（小幅修改）：在释放 `yfn-reporting-project` 咨询锁之后，调用带小批上限（默认 `20`）与 `15s` 软时限的 `sale_orders_project.run()`。
- `collectors/raw_backfill.py`（新建）：读取私有 `backfill_runtime.json`，实现 `2025-01-01..2026-08-23` 指定区间倒序补采、已发布批次幂等跳过、凌晨与白天 `072` 15 分钟刻度自动放锁避让，且不改写既有完成回执。
- `tests/` 下新增对应离线单元测试文件（覆盖 `020` 子行删减清理、PII 白名单、`023` 切片替换与坏页回滚、`raw_backfill` 日期边界/幂等跳过/时段避让），以及服务器执行前配套生成的本地分步 `txt` 命令文件。

## 风险与代价

- **`072` 严格限流下的长耗时**：600 天 × 8 变体在 `5s/次` 限流下至少 4,800 次请求（多页日期会更高），纯抓取耗时约 8.5–10 小时；必须分段利用 1–2 个晚间窗口推进，不能压缩 `interval_seconds` 冒险触发 ERP 封禁。
- **按更新时间补采与按日切片的边界语义**：`020` 与 `027` 均按更新时间（`lastUpdateDate`/`updateTime`）过滤 `2025-01-01..2026-08-23`，因此 2024 年下单且 2025 年后从未变更过的历史静止单不在补采范围内，而 2024 年底下单但在 2025 年初有物流/完结更新的订单会被收入（下游按 `purchase_day >= '2025-01-01'` 统计即可自然对齐）；`023` 为 `date_slice` 且日常仅回看 14 天，步骤 1 需通过存量 108 天实测确认 `dateType=0` 对应结算日还是购买日——若对应购买日，超过 14 天的长尾延迟退款后续不会由日常任务自动回刷旧购买日切片，需在文档中向消费方写明。
- **存储增长与 `entity` 原始页保留代价**：`raw_collect.py` 对 `entity` 模式（`020`/`027`）按设计不删除旧批次原始页（因旧页上可能仍有未变更的存活实体），600 天补采及 `core` 主子表落库会带来显著页表与索引增长；分段补采前需先核查数据库磁盘剩余空间，避免高峰期撑满磁盘。
- **多币种原样暴露的使用约束**：`mart.sale_orders`、`mart.sale_order_items`、`mart.sale_refund_orders` 严格保留站点原币与 `*Amount` 币种列，不做预折算；后续业务加工必须按币种聚合或关联 `mart.exchange_rates`，直接跨站点 `SUM` 会导致混币错误。

## 明确不做

- 不修改 `frontend/` 与 `backend/` 任何代码，不开发面向页面的统计接口、业务聚合指标或汇率折算视图。
- 不开启仓库内的 `collectors/raw_runtime.json`，不修改线上 `daily_runtime.json`、`fixed_window_runtime.json`，不改动或新增青龙面板现有的 107 个定时排班任务。
- 不递增或修改 `core.schema_version`（保持最大值 `3`），不改动既有 `072`（`core.reporting_sales_daily`）与 `027`（`core.product_return_order_processed`）的表结构和投影逻辑。
- 不解封已排除的 `019`/`021`/`022` 接口，不补采 `070`（60s/次）的 2025 历史数据，不重采已覆盖的 `mart.exchange_rates`，绝不将任何买家/收货人 PII 字段写入 `core` 或 `mart`。
