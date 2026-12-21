# Opus 落地方案：广告有效批次表（触发器维护）

## 需求理解
- 广告读慢的根因是 0036 视图对 30,240 个指针逐个执行 LATERAL 回退（单 ASIN 33.6 s 中占 31.5 s）。改成"有效批次表 + 简单 join"后，目标是 30 天、单站点的广告列表 / 概览 / 异常 / 单 ASIN 都 ≤2 s。
- 写入全部来自青龙，.NET 只读；不能出现旧数。所以映射必须和青龙写入在**同一事务**里更新，并且青龙脚本**一行不改**。
- 只读实测（`opus-checks.sql/.out`）：广告指针 30,240 个，其中当前已投影 12,127 个；6 张相关表的属主都是 yfn_admin；三表现在都没有触发器；yfn_collector 对三表有 I/S/U 权限、没有 DELETE；`raw.current_batch` 有 batch_id 唯一索引；依赖该视图的只有 `mart.reporting_ad_details`。近 7 天广告发布集中在上海时间 08–19 点和 00–01 点，**20–23 点、02–07 点为 0**。

## 方案要点
1. **写入方全清单**（rg 全仓）：`collectors/raw_collect.py:101-127`（发布：先 FOR UPDATE 锁指针，再 UPDATE collection_batch 为 published，再 upsert current_batch）；`collectors/reporting_project.py:223,248`（投影：先 FOR SHARE 锁指针，再 INSERT reporting_batch）；`collectors/base_project.py:119`（基础接口的 reporting_batch，不是广告，函数会提前返回）；`collectors/collect.py:211`、`raw_range.py:93/97`（只改 collection_batch 状态，不写指针，不写广告投影）；人工：`docs/release/collector-warehouse-147/05-retire.txt:13`（DELETE current_batch）；迁移：0002 写 interface_catalog；其余 check_*.py 是 mock 测试；没有任何代码删除或改写 core.reporting_ad_daily / reporting_batch。
2. **触发器覆盖**：三表各挂 AFTER ROW 触发器，都调用同一个函数 `core.reporting_ad_effective_refresh(dataset, account, scope)`。函数用 0036 同一规则只重算这一个 scope，结果 upsert 或删除一行。
   - `raw.current_batch`：INSERT / UPDATE / DELETE，新旧两个 key 都重算。
   - `core.reporting_batch`：INSERT / UPDATE OF row_count / DELETE，经 collection_batch 主键反查 scope。
   - `raw.collection_batch`：UPDATE / DELETE，`WHEN (OLD.status='published')`。青龙正常流程永不触发，只兜住人工改状态的情况，热表零成本。
   - 三表再各挂语句级 TRUNCATE 触发器，调用 `core.reporting_ad_effective_rebuild()` 全量重建。
   - 函数第一步查 interface_catalog，不是 14 个广告接口就直接返回。
3. **表**：`core.reporting_ad_effective_batch(dataset, source_account, scope_key PK, batch_id UNIQUE, published_at)`，约 12.5k 行。新视图 `mart.reporting_ad_daily_v2` = `e.source_account, e.scope_key, e.published_at, f.*`，join `core.reporting_ad_daily f` on batch_id，列名、顺序、类型与原视图完全一致。
4. **权限**：两个函数属主 yfn_admin，`SECURITY DEFINER`、`SET search_path = pg_catalog, pg_temp`，全部用全限定名，并 `REVOKE ALL ... FROM PUBLIC`。 yfn_collector **不授予**新表任何权限，所以采集账号没法直接改映射。 yfn_reader / yfn_data_viewer / hermes_reader 继续只拿视图 SELECT（视图以属主身份读新表，不必单独授权）。
5. **失败隔离**：函数只做"一次查找 + 一次 upsert/delete"，不主动 RAISE；**不加 EXCEPTION 吞错**，吞错等于映射静默过期，违反不显旧数。 万一报错，青龙那笔事务整体回滚：投影下一轮自动重试（幂等，PROJECTION_SCHEDULE.txt:46-50）；发布会被标 failed，下一轮重采。
   - 怎么发现：青龙日志搜 `reporting_ad_effective`；`raw.collection_batch` 的 failed 数突增。 另建只读漂移视图 `mart.reporting_ad_effective_drift`，用 sol2 已证明等价的集合式回退逻辑对比新表，返回差异行数，应恒为 0。
6. **锁与时延**：每次发布或投影多一次单行 upsert，约 1 ms。按现在约 1 万次发布/小时算，可以忽略。 同一 scope 本来就靠指针行锁串行（发布用 FOR UPDATE、投影用 FOR SHARE），两边都是"先指针、后有效批次行"，加锁顺序一致，不会死锁；不同 scope 锁的是不同行，互不影响。
7. **青龙零改动**；`core.schema_version` 保持 3，否则 reporting_project.py:263 会拒跑。因为脚本不改，也就不存在"迁移和脚本谁先上"的顺序问题。
8. **索引**：`(market_id, report_kind, business_date, batch_id)`，CONCURRENTLY 建。它的另一个用处是：广告列表 layer CTE 一旦带了单站点条件，就能走索引，不用再全表扫 945 万行，不改 SQL、不加日期下界也能修掉 11.4 s。所以 layer 是否单独改，等建好索引测完再定。

## 改动范围
- `database/migrations/0037_reporting_ad_effective_batch_table.sql`（单事务：建表、两个函数、全部触发器、全量重建、v2 视图、漂移视图）。
- `database/migrations/0038_reporting_ad_fact_market_index.sql`（只含一句 CREATE INDEX CONCURRENTLY IF NOT EXISTS，不加 BEGIN）。
- `database/migrations/0039_reporting_ad_daily_switch.sql`（CREATE OR REPLACE VIEW mart.reporting_ad_daily 换成 v2 的定义，保留 COMMENT 和 GRANT）。
- 回滚文件 `database/rollbacks/`：`0039_down_setwise.sql`：sol2 集合式定义，已证等价且快 1.4–1.7×，作为首选回滚； `0039_down_0036.sql`：0036 原定义； `0037_down.sql`：删触发器、函数、视图、表。
- 场景检查 `database/checks/reporting_ad_effective_scenarios.sql`：在本地一次性 PG17 上跑——新发布未投影走回退、投影后切当前、0 行投影走回退、删指针、人工改状态、TRUNCATE，每次和 0036 视图做双向 EXCEPT ALL。
- 不改 backend/、collectors/、frontend/。

## 风险与代价
- 触发器逻辑一旦错，就会给出错的批次，直接违反不显旧数。对策：本地场景检查全过； 上线后先观察 24 h 真实写入、漂移一直为 0，才切视图； 切换后每天跑一次漂移检查，非 0 立即走应急开关。
- 应急开关：一个事务里先把视图换成 setwise（或 0036），再 `ALTER TABLE ... DISABLE TRIGGER`，不丢数据，因为新表是派生的，事实表一行不动。恢复时一个事务里做三件事：启用触发器、rebuild、换视图。
- 索引预计 350–450 MB，在 3.67 GB 表上建 5–15 分钟、IO 重；之后每插一行事实多维护一棵 btree，青龙投影预计慢约 10%，用前后 projection_complete 的耗时对比。
- 0037 里 CREATE TRIGGER 会短暂（重建约数秒）挡住三表的写入；有 lock_timeout 10s 兜底，拿不到锁就失败重来，不会卡住青龙。

## 明确不做
- 不用物化视图，不吞错，不改青龙脚本和 schema_version，不改 API 或 SQL。
- 本轮不碰 PG 内存参数和 layer CTE 的 SQL（建好索引并实测后再议），不改 reporting_sales_daily。

## 上线步骤（每步一个 txt 命令文件，每步单独授权；在上海时间 20:30–23:30 执行）
- S0 只读预检：磁盘剩余 ≥3 GB； 视图定义的 SHA 与 0036 一致； 待建对象都不存在； `pg_locks` 里没有 `yfn-reporting-project` 咨询锁。
- S1 执行 0037。验收：漂移 0；有效批次行数等于 0036 指针解析结果（sol2 测得 12,560）； 下一轮青龙投影和发布 exit 0。
- S2 观察 24 h：青龙日志无 `reporting_ad_effective` 报错，漂移仍为 0。
- S3 执行 0038。验收：`pg_index.indisvalid = true`；失败就 DROP INDEX CONCURRENTLY 后重来。
- S4 只读验收（同一个 REPEATABLE READ 快照内）：指针级 EXCEPT ALL 0/0； 1 天全行 EXCEPT ALL 0/0； 30 天逐日行数和 md5 全部相等；
  - 4 个端点的 SQL 把视图名换成 v2，各跑 EXPLAIN ANALYZE（站点 49，11-09..12-08），每个都 ≤2,000 ms 才进 S5；广告列表不达标就单列交用户定 layer 方案。
- S5 执行 0039。验收：`reporting_ad_details` 可读，四个角色 SELECT 正常； 4 个 HTTP 端点实测； API 不重启。
- S6 观察 7 天：每天跑一次漂移检查；任何一步失败都按"风险与代价"里的应急开关回滚。