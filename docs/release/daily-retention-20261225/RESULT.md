# 每日留存发布记录

2026-12-26 07:55:25（北京时间），每日留存已在服务器完成建表与采集脚本切换，来源提交为本地 `main` 的 `a0b03e15`（与 `63c6984b` 中的 0055、`raw_collect.py`、`daily_snapshot_retention.py` 摘要一致）。

## 发布范围

- 数据库：执行 `database/migrations/0055_daily_snapshot_retention.sql`，新建 4 张空表（`core.daily_snapshot_publication`、`core.domestic_inventory_daily`、`core.fba_inventory_age_daily`、`core.buyer_voice_daily`）与 4 个同名 `mart` 只读视图，授予 `yfn_collector` 读写删 `core`、授予 `yfn_reader` 只读 `mart`。
- 采集脚本：私密备份原 `/opt/yfn-qinglong/data/scripts/yfn_new/raw_collect.py`（SHA-256 `cf10b6ab58163d952e09d0d8db246c199323d1053f1f0e12ed56c3a13a4263db`），安装 `daily_snapshot_retention.py`（`0b6d1318f95f4e62f0995c69d1b2d99bbad6182f6766fcd09c5781c7956a9823`），原子替换 `raw_collect.py`（`5763025bee29ccc5c7bb661afeb130c902b023590df11e1841596b2e7ee66cb3`）。
- 青龙定时任务（37 号买家之声 01:32、60 号库存 01:50）未修改、未手动触发。

## 执行记录

| 步骤 | 时间（北京时间） | 结果 |
|---|---|---|
| [01 预检](01-preflight.txt) | 2026-12-25 20:22:08 | 通过：基线摘要一致，8 个对象未占名，任务 37/60 启用且空闲，磁盘剩余约 145 GB |
| [02 上传](02-upload.txt) | 2026-12-26 07:55:00 | 通过：3 个文件写入私密暂存目录，摘要一致，两个脚本在青龙解释器中编译通过 |
| [03 建表](03-migrate.txt) | 2026-12-26 07:55:14 | 通过：单事务安装 0055，对象类型、列、约束、索引、空表及两角色精确权限全过 |
| [04 换脚本](04-collector.txt) | 2026-12-26 07:55:25 | 通过：备份、安装、原子替换、摘要与青龙环境离线导入校验全过 |
| [05 次日核对](05-verify.txt) | 待执行 | 留待 2026-12-27 凌晨 01:32 / 01:50 定时采集后只读核验（连续 3 天有数据、重跑不重复算验收） |

## 恢复与未验

- [回退脚本](06-revert.txt) 未执行，须另行授权。回退恢复原 `raw_collect.py` 并删除 `daily_snapshot_retention.py`，保留历史表。
- 01～04 勿重放。回执存放在副本 `session/retention-release` 的 `tmp/retention-release/receipts/`。
- 未验：真实定时采集首次运行时的补存（预计一并保留 2026-12-26 现存批次与 2026-12-27 新批次）、连续 3 天留存、400 天清理、实际表与索引体积。
