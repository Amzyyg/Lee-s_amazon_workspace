# 方案-Opus：2025-01-01 起历史补采 + 020/023 加工入库

## 需求理解

- 把 `072`/`027`/`020`/`023` 四个接口补采 `2025-01-01..2026-08-23`（600 天），接上库里已经完整的 `2026-08-24` 至今的数据。
- `072`、`027` 已有加工链路（`reporting_project.py`、`product_reviews_project.py`），只要补 raw，现有投影会自动追上。
- `020` 订单、`023` 退款单目前只有 raw，本轮要新建 `core` 加工表和 `mart` 只读视图，后续前端和后端都从 `mart` 取数。本轮不碰 `frontend/`、`backend/`。
- 硬约束：
  1. 白天 `072` 每 15 分钟一次的今昨刷新，以及凌晨 `00:46/00:48/00:52/01:46` 的排班，都不能被补采抢锁。锁是非阻塞的，被占就立即报 `INTERFACE_OR_PARENT_BUSY`。
  2. 不改 `daily_runtime.json`，也不打开 `raw_runtime.json`。
  3. `core.schema_version` 最大值保持 3。
  4. 服务器每次只做一步，先给本地 txt 命令文件，经用户授权再执行。
  5. 买家 PII 不能进入 `core`/`mart`。
- 我从代码里核实的、方案依赖的几条事实：
  - `raw_collect.publish` 在 entity 模式下，只有当新批次的 `business_date >= 旧批次` 时才推进 `raw.entity_head`（raw_collect.py `EEal-kpSP`）。所以按更新日倒着补旧日期，不会把近期数据覆盖回旧版本。补采和日常采集在实体层面天然不冲突。
  - `capture()` 在 runtime 带 `phase_id` 时，会跳过“当前已发布、且 phase 相同”的 scope（`hoht-bcPt`）。所以补采中断后原样重跑，已完成的天只做一次 SQL 判断，不再请求 ERP，天然可续跑。
  - `run()` 在整个日期循环期间一直持有接口文件锁。所以补采必须切成短段，每段结束就释放锁。
  - `date_slice`（`023`）发布新批次时，会在同一事务里删掉同一 scope 的旧页（`UMnc-CaDr`）。投影器读取时必须对 `raw.current_batch` 加 `FOR SHARE`，否则读到一半页面会被删掉。
  - `fixed_window.project()` 拿投影共享锁 `yfn-reporting-project` 时只等 30 秒（`PROJECTION_LOCK_TIMEOUT`）。只要每分钟那一轮投影被拖长，白天刷新的回执就会失败。

## 方案要点

### 决定点 1：020 表结构和更新原子性

**表拆成两张，不用单表：**
- 主单表 `core.sale_order`
  - 主键：`(source_account, scope_base, entity_key)`。`entity_key` 就是 raw 层的 `[marketId,id]` JSON，和 `product_return_order_processed` 同一个口径，避免另造一套主键。
  - 另记录 `batch_id`、`page_no`、`raw_path`、`batch_business_date`（头所在批次的日期，用来排查问题）。
- 商品行子表 `core.sale_order_item`
  - 主键：`(source_account, scope_base, entity_key, item_ordinal)`，`item_ordinal` 是行在 `itemVos` 里的序号。源 `itemVos[].id` 存为普通列加索引，不当主键，因为它是否稳定还没验证。
  - 子表冗余 `market_id`、`order_id`、`purchase_day`、`order_status`，后续按天、按站点统计时不用 join 主表。
- 同一事务里的原子替换：投影一个 020 批次时依次做——
  1. 用 `SELECT … FROM raw.entity_head WHERE dataset='api_020' AND batch_id=B … FOR SHARE` 锁住仍指向 B 的头。
  2. 只读这些头指向的记录。
  3. upsert 主单。
  4. 按这些实体整组删除 `sale_order_item` 的旧行，再插入新行。
  5. 写台账和发布元数据。

  这样做的结果：
  - 订单的商品行变少或变化时，不会残留旧行。
  - 读取方看不到“新主单 + 旧子行”的中间状态。
  - 加 `FOR SHARE` 是为了防止投影期间采集器把头挪到新批次；采集器最多短暂等待，不会形成锁环。
  - 已经移到新批次的实体只由新批次投影，旧批次补采晚到也不会回退。
- 列和类型规则：
  - 源时间字符串原样保存为 text：`purchase_date`、`last_update_date`、`update_date`、`earliest_ship`/`last_ship`/`earliest_delivery`/`last_delivery`、`time_zone`。
  - 另派生 `purchase_day`、`last_update_day` 两个 `date` 列，取源字符串前 10 位，按 ISO 解析，解析失败留 NULL，不做时区换算。复用 `product_reviews_project.source_day`。
  - 金额保持原币 `numeric`，不换算。
  - 嵌套金额对象只拆出 `currencyAmount → *_amount numeric` 和 `currencyCode → *_currency text`，丢弃 `amountWithSymbol`/`currencySymbol` 这两个展示字段。例如 `orderTotalAmount → order_total_amount/order_total_amount_currency`，并保留源 `orderTotal` 和 `currencyCode`。
  - 成本类字段（`productCost`/`productShippingCost`/`productArriveCost`/`productVat`）同时存数值和对应 `*Amount.currencyCode`，因为成本币种可能和售价币种不同。
  - 布尔字段存 `boolean`，状态码存 `integer`，各类 id 存 `text`。
  - `saleOrderPromotionVOS` 只保留三个文档字段，存成 `jsonb`。
- PII 只走白名单：投影器用显式字段映射表（写法同 `RETURN_FIELDS`），名单外的字段一律不落库，不把整条 JSON 存入 core。
  - 简报列出的 `buyerEmail`/`buyerName`/`buyerId`/`addressName`/`addressPhone`/`addressLine1..3` 不在白名单里。
  - **我的不同意见**：`giftMessageText` 是买家手写的自由文本，可能含姓名；`addressPostalcode` 和城市组合后接近能定位到人。我建议这两个也不进 core。这和简报的字段清单有出入，单列请用户拍板（见风险第 6 条）。
- 授权：迁移文件里
  - 授予 `yfn_collector` 新 core 表的 `SELECT, INSERT, UPDATE, DELETE`；
  - 授予 `yfn_reader` 新 mart 视图的 `SELECT`；
  - `yfn_data_viewer`/`hermes_reader` 先用 `DO` 块查 `pg_roles`，角色存在才授予 mart 视图的 `SELECT`，不存在就跳过，不建角色；
  - core 表不授权给任何只读角色。
- 视图：`mart.sale_orders` 和 `mart.sale_order_items` 只读加工表，不回读 raw。

### 决定点 2：023 表结构和切片替换

- 新表 `core.sale_refund_line`
  - 源数据没有稳定的行 id，所以主键用位置标识 `(batch_id, page_no, ordinal)`，写法同 `product_voice_of_customer_processed`。不去拼凑组合键。
  - 另存 `source_account`、`scope_key`、`slice_day`（取自批次的 `business_date`）、`raw_path`。
- 列：
  - `order_id`、`market_id`、`msku`、`type_detail` 存 text；`price` 存 numeric，`currency` 存 text。
  - `baseAmount → base_amount/base_currency`，`marketAmount → market_amount/market_currency`。
  - 三个源时间原样保存为 text，再派生 `purchase_day`、`settlement_day`、`settlement_market_day`。
  - 金额符号保持源值，不取反。
- 切片替换完全照 `project_snapshot` 的写法，在一个事务里依次做：
  1. 对 `raw.current_batch` 加 `FOR SHARE`，确认 B 仍是该 `(source_account, scope_key)` 的当前批次。
  2. 校验已存页覆盖 `1..page_count`，否则报 `SLICE_PAGES_INCOMPLETE`，保留上一版。
  3. 如果发布表里已有更新的 `batch_id`，跳过。
  4. 先把全部行读入并校验，再 `DELETE` 该 scope 的旧行，`INSERT` 新行。
  5. 写发布元数据和台账。

  效果：同一天只会有一份；源返回空切片会清空当天；读坏的页面不会清空上一版好数据；读取方在 MVCC 下看不到写了一半的状态。
- 视图：`mart.sale_refunds` 只读加工表。

### 决定点 3：投影器组织与调度

- 新建 `collectors/sale_orders_project.py`，写法对齐 `product_reviews_project.py`：
  - 候选：`api_020` 中有头指向的已发布批次，并上 `api_023` 当前指针指向的已发布批次。
  - 台账表 `core.sale_order_projected_batch`（`batch_id` 主键，`dataset IN ('api_020','api_023')`，`row_count`、`item_count`、`warnings`）。
  - 游标文件 `sale_orders_progress.json`。
  - 发布元数据表 `core.sale_order_publication(dataset, source_account, scope_key, batch_id, published_at, processed_at, page_count, row_count, warnings)`，对外暴露为 `mart.sale_order_publications`。
  - 一轮的驱动逻辑直接 import `reporting_project` 的 `run_pass/pass_window/load_cursor/save_cursor/next_cursor`，不复制代码。
- **不挂进每分钟一次的 `reporting_project.py` 共享锁，单独做一个入口。** 理由：
  - 补采会一次性带来约 600 个 020 大批次。挂在共享锁下会把每分钟那一轮拉长。
  - 而 `fixed_window` 白天只等这把锁 30 秒，一旦超时 072 回执就会失败。
  - 020/023 的加工表和报表表完全不相交，不需要共用一把锁。
- 新入口的具体做法：
  - 用自己的 advisory lock `yfn-sale-orders-project`，非阻塞，被占就退出。
  - 用自己的本地隧道端口，选一个未占用的，例如 `16992`，上线前核对现有端口。
  - 授权沿用 `reporting_runtime.json` 的 `projection_enabled/config_path/batch_cap`。
  - venv 和入口包装照 `yfn_project.py` 的写法。
  - 青龙新增一个任务，每 5 分钟跑一次。日常 020/023 只在凌晨采集，5 分钟的延迟足够；补采期间它会自己追平。
- 上线顺序：先只上迁移和投影器，把库里已有的 108 天 020/023 加工出来并对账，等于在真实数据上先验收结构；之后再开始补采。

### 决定点 4：600 天补采的分段执行与避让

- 驱动方式：新增 `collectors/yfn_backfill.py`，不改 `daily_runtime.json`、不碰 `raw_runtime.json`、也不改 `yfn_raw.py`。
  - 门禁：读服务器上单独的 `backfill_runtime.json`，要求 `execution_enabled`、`allowed_interfaces`（只允许 `020/023/027/072`）、`phase_id`（例如 `hist-2025`）、`scope_confirmed`、`timezone`、`config_path`、`warehouse_ids`。`config_path` 必须和日常任务是同一份，保证 `scope_base` 一致。
  - 参数：`--interface --start --end --segment-days N`。
  - 分段：在内存里按段生成 runtime（`first_start/first_end` 取段的起止）逐段调用 `raw_collect.run(interface, 'initial', runtime)`。每段结束就释放文件锁和隧道。
  - 段与段之间检查时钟：当前时刻离该接口的下一个禁跑窗口不足 `--guard-minutes`（默认 45）就正常退出，并打印下一段的起始日。
  - 禁跑窗口写成模块常量：
    - `072`：`07:40–19:05`（避开白天刷新）和 `01:35–02:40`（避开 01:46 日常回看）；
    - `020/023/027`：`00:35–01:20`。
  - 因为同一个 `phase_id` 会自动跳过已发布的天，中断后原命令重跑即可续上，驱动本身不需要游标。
- `raw_collect.py` 只改一处：`run()` 写完成回执时，如果 runtime 带 `backfill: true`，后缀用 `.backfill-complete`。这样补采不会覆盖现有的 `raw-<id>.initial-complete` 回执；其余逻辑不动。
- 段的大小，以探路实测为准：
  - `072` 每天 8 个变体，每次请求 5 秒，每天至少约 40 秒，600 天至少 6.7 小时，加上分页可能 10–15 小时，暂定每段 7 天。
  - `020/023/027` 每次请求 0.2 秒，暂定每段 31 天。
  - 一段如果被中途杀掉，未完成的批次停在 `running`/`failed`，不会发布，重跑时重新抓取，安全。
- 四路并行：不同接口的锁和请求节拍互相独立（`raw_collect` 的 `ROEq` 注释）。四个进程分别用 `16000+id` 的端口，与同接口的日常任务通过文件锁互斥。
- 青龙接入：
  - 新增 4 个临时任务。`072` 每晚 `19:10` 和 `02:45` 各启动一次；`020/023/027` 每天 `09:00` 启动。跑到守卫时刻自行退出，次日原命令续跑。
  - 全部补完后禁用并删除这 4 个任务，把 `backfill_runtime.json` 的 `execution_enabled` 改为 `false`。
- 投影追平：
  - `072` 的 4800 个批次由现有每分钟投影处理（`batch_cap=100`），会在夜间补采同时消化，白天不积压。
  - `027` 由 `product_reviews` 投影同轮处理。
  - `020/023` 由新投影器处理。
- 服务器执行步骤，每一步都先给 txt 命令文件、等授权：
  1. 执行迁移。
  2. 部署代码，启用投影任务，加工已有的 108 天并由 Flash 对账。
  3. 探路：四路并行补 `2025-01-01..2025-01-07`。实测每天的页数和耗时、上游有没有限流或历史查询区间限制、磁盘增量。
  4. 按实测调整段长，建 4 个临时任务开始全量补采。
  5. 全部追平后，由 Flash 做一次只读对账。
  6. 禁用临时任务，关闭补采开关。
- 只读对账清单（Flash 用只读查询脚本，限定日期范围和行数）：
  1. 覆盖：区间内每个接口每天都有已发布的当前批次（`072` 每天 8 个 scope）。
  2. 区间内 `failed`/`running` 批次清单。
  3. `072` 批次都在 `core.reporting_batch` 里。
  4. `020`：头的数量等于 `core.sale_order` 行数；抽 5 天，比较子行数和 `itemVos` 总长度。
  5. `023`：每个 scope 的 `sum(source_row_count)` 等于加工行数。
  6. 新表的 `information_schema.columns` 里没有 PII 列名。
  7. 参考项：020 按 `purchase_day` 和站点统计的单量，与 072 `groupByType=market` 的单量比对，列出差异百分比，只报告不判失败。

## 改动范围

- 新增 `database/migrations/<下一个空号>_sale_orders_processed.sql`
  - 前置检查：`raw.entity_head`、`raw.api_020_order_page`、`raw.api_023_refundorder_page` 都存在，且 `schema_version` 等于 3；不插入新版本号。
  - 新建 5 张 core 表：`sale_order`、`sale_order_item`、`sale_refund_line`、`sale_order_projected_batch`、`sale_order_publication`，加上它们的索引。
  - 新建 4 个 mart 视图：`sale_orders`、`sale_order_items`、`sale_refunds`、`sale_order_publications`。
  - 授权语句，含可选只读角色的条件授权。
- 新增 `collectors/sale_orders_project.py`，包含字段白名单、行构建、两种投影、一轮驱动、`main`。
- 新增入口 `collectors/yfn_sale_orders_project.py`，写法参照 `yfn_project.py`。
- 新增 `collectors/yfn_backfill.py`，以及仓库里默认关闭的模板 `collectors/backfill_runtime.example.json`；真实文件只放在服务器上。
- 修改 `collectors/raw_collect.py`：`run()` 中完成回执后缀的一行判断。
- 测试：按现有测试写法，补纯函数测试（白名单行构建、PII 不入列、`source_day`、禁跑窗口判断）。
- 服务器侧：每一步一个 txt 命令文件，放在 `tmp/<主题>-<日期>/`；新增 1 个常驻青龙任务和 4 个临时青龙任务。
- 不改：`reporting_project.py`、`product_reviews_project.py`、`fixed_window.py`、`raw_plan.py`、`raw_coordination.py`、`yfn_raw.py`、`raw_contracts.json`、`daily_runtime.json`、`raw_runtime.json`、`frontend/`、`backend/`。

## 风险与代价

1. **上游历史区间可能受限**：ERP 可能对 `lastUpdate`/`startDate` 的可查历史有限制，超出范围就返回空。探路第一天就拿 020 的单量和 072 的单量比对；如果是 0 或明显偏少就停下汇报，不继续补。
2. **`023` 的 `dateType=0` 含义未确认**：如果它按下单日切片，旧切片之后还会长出新的退款，而日常 14 天回看补不到。探路时核对返回行的 `settlementTime`/`purchaseDate` 和切片日是否一致；如果是按下单日，单列交用户决定是否加一条“定期重扫近 N 月”的规则，本轮不做。
3. **`072` 补采耗时长**：至少需要两三个夜间窗口。四路并行可能触发账户级限流，所以探路阶段先四路一起跑一周看错误码。
4. **投影追平期间夜间负载上升**：每分钟那一轮可能偶尔超过 1 分钟，下一轮会报 `PROJECTION_ALREADY_RUNNING` 后退出。这只是日志噪音，不影响数据，白天前会追平。
5. **数据量增长**：raw 层 `072` 和 `020` 的页面体积较大，`020` 含商品标题和链接。探路后按实测推算磁盘，空间不足就先停。被杀掉的 `running` 批次会留下少量孤儿页，本轮不清理。
6. **PII 口径和简报有出入**：我建议 `giftMessageText` 和 `addressPostalcode` 不入库；`memo`/`createUserName` 是内部人员信息，保留。**需要用户拍板。**
7. **`scope_base` 敏感**：如果以后改了 `config` 里的 `market_ids`，会生成新的 `scope_base`，同一订单会在两个 scope 下各出现一次。现在不做跨 scope 去重，到时需要专门处理一次。
8. **币种混合**：订单售价、成本、`023` 的 base/market 金额币种不一。mart 只提供原币和币种列，下游汇总时必须按币种分组或连 `mart.exchange_rates` 换算，否则数字会错。
9. **补采数据进入现有页面**：`mart.reporting_sales_daily` 多出约 20 个月的历史后，现有前后端里不带日期上限的查询可能变慢，范围也会变大。本轮不改代码，但上线后需要留意。
10. **代价**：新增约 4 个代码文件和 1 个迁移，改动 1 行既有代码，约 6 个服务器步骤，青龙新增 1 个常驻任务和 4 个临时任务。

## 明确不做

- 不改 `frontend/`、`backend/`，不新增 API，也不在 mart 层做指标汇总、币种换算或口径计算（例如净销售额、退款率）。
- 不解封 `019/021/022`，不补 `070` 的 2025 年历史，不补汇率。
- 不改 `daily_runtime.json`，不开启 `raw_runtime.json`，不改 `raw_contracts.json`，不升级 `core.schema_version`。
- 不把 020/023 挂进 `reporting_project.py` 的共享锁，不改 `fixed_window.py`、`product_reviews_project.py`、`raw_plan.py`。
- 不给 `023` 拼凑行主键，不对 020 做跨 `scope_base` 去重，不用源 `itemVos[].id` 当主键。
- 不加卡外的重试、兜底或防御逻辑，不清理补采中断留下的 raw 孤儿页。
- 本地完成不等于发布：迁移、部署、青龙任务和补采开关，每一步都要用户单独授权。
