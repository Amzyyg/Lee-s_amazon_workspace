# 广告采集 `nextId` 首屏修复、有效批次回退视图及云端补采交付（2026-12-08）

## 1. 交付范围与分项验收状态

- **源码完成（本地）**：
  - `collectors/raw_plan.py`（`page_request`）：`cursor` 分页首屏（`cursor` 为 `None` 或 `0`）省略 `nextId`、保留 `count`，正整数续页传 `nextId`，拒绝负数与布尔游标。
  - `collectors/collect.py`（`page_request`）：旧版 `sp_*` 分页保持相同游标校验规则（云端 `yfn_raw.py` 不调用其分页函数，且远端 `collect.py` 保持未上传的历史 `schema_version` 边界不动）。
  - `collectors/check_raw_contracts.py`：新增 `raw_plan.page_request` 与 AST 隔离 `collect.page_request` 的首屏省略 `nextId`、续页 64 位正整数 `nextId`、非法游标拒绝断言。
  - `database/migrations/0036_reporting_ad_effective_batch.sql`：新增 `raw.collection_batch` 部分索引 `collection_batch_published_scope`，原地 `CREATE OR REPLACE VIEW mart.reporting_ad_daily`（列序/类型/权限完全兼容 `0003` 与 `0007` `mart.reporting_ad_details`）；当前指针已投影且 `row_count > 0` 时直接短路命中，未投影或 `row_count = 0` 时自动回退到同 `(dataset, source_account, scope_key)` 最近一个已发布非空投影批次。
- **离线校验与代码终审（已通过）**：本地 Python 3.11.17 执行 `check_raw_contracts.py`、`check_raw_coordination.py`、`check_daily_range.py`、`check_reporting_projection.py`、`check_reporting_continuation.py` 全部 `exit 0`；Carbon 只读代码终审 `No High/Medium/Low issues found`。
- **云端部署启用（已完成，一步一回执）**：
  - `01-preflight.txt`：核实 `yfn-qinglong` 健康、远端 `raw_plan.py` 原 SHA256 `3fd7de66672e1bdc9a8f073e3b58d61e1ff91c1a09488b957f15dc4ea0917cca`，以及 `11-20..12-03` 每日 75～108 个历史非空投影批次可恢复。
  - `02-migrate-view.txt`：`yfn-postgres` (`yfn_data`) 执行 `0036`（SHA256 `623b5bcbdacfaeb51ab3a1763537c3d5ad4e007d54750b036af5f69aac95a027`），`11-20..12-03` 历史数据立即恢复可见，`yfn_reader` 与 `yfn_data_viewer` 只读权限核验通过。
  - `03-upload-plan.txt`：确认远端 `raw_plan.py` 除 `page_request` 外与本地逐字节一致后，备份至 `/opt/yfn-qinglong/data/yfn-new-private/backups/ads-nextid-20261208/raw_plan.py.bak`，原子替换为新 SHA256 `9904b6fec98fc7ebc7b331d0678ed7cdad9e5c8adac858316793a27d6dacd516`，容器内 18 个游标接口离线校验通过。
- **真实数据补采与数据库验收（已通过）**：
  - `04-verify-040.txt`：先单跑 `040`（SP 广告活动）280 批次（136 非空批次、3,045 条记录）并投影，验证 `11-20..12-07` 的 `impressions`/`cost` 全部非空。
  - `05-backfill-ads.txt`：补采其余 17 个游标广告与促销接口（`035/037/038/039/041/042/043/044/045/046/047/048/049/050/051/052/053` 全部 `280/280` 成功，累计抓回超 4.45 万条记录），并执行 `recentTwoDayAdsSales` 刷新今日（`2026-12-08`），追平 `yfn_project.py` 待投影积压至 `0`（累计处理 7,515 批）后执行 `ANALYZE`。
  - 最终 `mart.reporting_ad_daily` 实库核对：`2026-11-19..2026-12-08` 连续 20 天每天均完整包含全部 7 类 `report_kind`（其中 `12-03` 恢复至 2,094 行、`12-04` 1,866 行、`12-05` 1,860 行、`12-06` 1,905 行、`12-07` 1,820 行、`12-08` 当日实时已有 884 行且每 20 分钟定时继续更新）。
- **未执行项**：未重启业务 `.NET` API / 前端 / 青龙容器（视图与青龙脚本均直接生效，无需重启服务），未调用浏览器做页面视觉交互验收。

## 2. 证据与回滚路径

- 分步无秘密命令文件：`docs/release/collector-ads-nextid-20261208/01-preflight.txt` ～ `05-backfill-ads.txt`。
- 执行回执：`tmp/collector-ads-nextid-20261208/01-preflight.stdout.txt` ～ `05-backfill-ads.stdout.txt`。
- 远端脚本回滚备份：`/opt/yfn-qinglong/data/yfn-new-private/backups/ads-nextid-20261208/raw_plan.py.bak`。
