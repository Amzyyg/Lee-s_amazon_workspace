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
