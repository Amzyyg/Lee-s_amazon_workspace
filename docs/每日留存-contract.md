# 每日留存契约

国内库存、FBA 库龄、买家之声每天各留一份，保留 400 天，供同期对比。用户 12-25 确定。2026-12-26 已上线建表与采集脚本（[发布记录](release/daily-retention-20261225/RESULT.md)），待次日凌晨定时采集后首验。

## 数据
| 表（`core`，`mart` 有同名只读视图） | 来源 | 一行是什么 |
|---|---|---|
| `daily_snapshot_publication` | 107、057 | 某数据集、账号、范围在某个上海日的留存记录 |
| `domestic_inventory_daily` | 107 `domestic_transit` | 国内库存一条来源行，含计划、采购数量 |
| `fba_inventory_age_daily` | 107 FBA | FBA 库存一条来源行，含 5 段库龄和各阶段数量 |
| `buyer_voice_daily` | 057 | 买家之声一条来源行，含指标和退货原因分类，不含评论和留言原文 |

- 日期是批次发布时间的上海日。同一天多次采集只留最后一次成功的完整批次，重跑不重复。
- 没有留存记录 = 当天没有成功留存；`row_count = 0` = 成功取到、数量为空。两者不能混用，缺失值保持 null。
- 库存余额不能跨天相加。
- 建表与授权：`database/migrations/0055_daily_snapshot_retention.sql`。`yfn_collector` 可读、写、删，`yfn_reader` 只读 `mart` 视图。

## 查询历史（第 2B 批，12-26 随[经营台](release/agent-packages-20261226/RESULT.md)上线，实数待验）

`backend/Modules/DailySnapshotHistoryQueries.cs` 通过现有登录与本地密钥校验，用同一个数据库读取快照查范围、覆盖、筛选总数和当前页。三个 POST 入口只读取 `mart`，对应[数据目录](Agent数据目录-contract.md)的同名 v1 数据集。

| 数据集 | 入口 | 专用筛选 |
|---|---|---|
| `domestic_inventory_daily` | `/api/inventory/domestic/history` | `warehouseId`、`productId` |
| `fba_inventory_age_daily` | `/api/inventory/fba/age-history` | `warehouseId`、`productId` |
| `buyer_voice_daily` | `/api/product-reviews/voc/history` | `marketId` |

1. 传 `mode="scopes"` 和精确的 `sourceAccount`，从 `rows` 选择范围。每项含 `scopeId`、分类、未归类标志及适用的仓库或市场编号。范围编号绑定数据集和账号。该模式只接受账号和分页，不接受日期或商品筛选。
2. 传 `mode="rows"`、原账号、选中的 `scopeId`、`startDate` 和 `endDate`。按上海发布日期，含首尾，单次最多 31 天，可查到今天。可按 `sku`、`msku`、`asin`、`fnsku` 和表内专用字段精确筛选。两种模式的 `page` 从 1 起，最大 100000，`pageSize` 支持 25、50、100，默认 50。非法输入、未知账号或不匹配的范围返回 400。
3. 按日期倒序，再按批次、源页、行号排序。每行是一条来源记录，数量和比率为十进制字符串或 null。买家之声仅返回主要原因分类与指标等字段，`lastUpdateDay` 是来源更新日。FBA 超过 180 天由三段相加，任一缺失就为空。全部快照指标不允许合计。

| `coverage[]` 每天的状态 | 如何理解 |
|---|---|
| `published` | 已确认留存，`rowCount` 为原范围行数，0 表示成功取空。筛选后 `total=0` 可能只是商品未命中 |
| `absent` | 已知范围当天没有留存，数量和时间为空 |
| `unclassified` | 库存类别证据不足或冲突，数量和时间为空，不能据此认定该类库存为 0 |

107 同时服务国内和 FBA，0055 没有单独保存库存类别。非空记录按批次核对所属明细表，空批次需要对应批次的发布指针作证。旧空批次在指针更新后可能无法归类。未归类的批次不进明细。`asOf` 取所选时间范围内最近一次已归类的发布时间，`completeness` 为 complete、partial 或 unavailable。筛选和翻页不改变每日覆盖。

离线检查用 `backend.tests` 的 `--only daily-snapshot-history` 和 `agent/catalog-batch2b.test.mjs`。上线记录仅涉及采集与建表。

## 写入
- 不新增定时任务。107、057 每次发布成功后由 `collectors/raw_collect.py` 启动 `daily_snapshot_retention.py`，每次采集前先补上次没留成的。
- 留存用单独进程和单独数据库连接：连接 10 秒、锁 5 秒、单条语句 60 秒、整次 120 秒。失败只打印 `DAILY_SNAPSHOT_RETENTION_FAILED`，不影响发布、回执和退出状态。
- 107、057 的旧原始页改由留存程序删除：对应日期留存成功后才删，当前批次不删。其他接口的删除规则不变。
- 当天留存成功后，才清理同一数据集、账号、范围内早于上海今天减 399 天的记录，不清理别的表。

## 上线（2026-12-26 已完成 01～04 步）
1. 已执行 0055 建表与权限核对，并备份后切换 `raw_collect.py`、安装 `daily_snapshot_retention.py`（[发布记录](release/daily-retention-20261225/RESULT.md)）。
2. 青龙任务 37（057，01:32）和 60（107，01:50）保持启用、未手动触发。
3. 待执行：用 `05-verify.txt` 只读核对三张表行数、体积和权限；连续 3 天有数据、重跑不重复才算验收。
4. 回退：先用 `06-revert.txt` 换回旧采集脚本，再考虑回滚脚本。回滚会删掉已积累的历史，执行前先决定是否导出。

## 未核实
真实定时采集首次运行后的行数、并发锁、每日实际表与索引体积和连续 3 天留存。历史无法从 107、057 补回；176、177、178、180 能否回补未试调。

## 检查（离线）
`collectors/check_daily_snapshot_retention.py`、`check_raw_contracts.py`、`check_raw_restart.py`、`check_raw_coordination.py`、`check_daily_range.py`。
