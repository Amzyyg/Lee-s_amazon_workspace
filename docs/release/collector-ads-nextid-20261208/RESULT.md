# 广告采集 `nextId` 首屏修复与有效批次回退视图（2026-12-08）

## 1. 交付范围与现状边界

- **源码完成（本地）**：
  - `collectors/raw_plan.py`（`page_request`）：`cursor` 分页在首屏（`cursor` 为 `None` 或 `0`）不发送 `nextId` 字段、保留 `count`，正整数续页发送 `nextId`，拒绝布尔值与负数游标；18 个广告/促销游标接口生效，77 个非广告接口不受影响。
  - `collectors/collect.py`（`page_request`）：旧版 `sp_*` 请求保持一致的首屏省略 `nextId` 与游标校验规则。
  - `collectors/check_raw_contracts.py`：新增 `raw_plan.page_request` 与 AST 隔离 `collect.page_request` 的首屏无 `nextId`、续页 64 位正整数 `nextId` 及非法游标拒绝断言。
  - `database/migrations/0036_reporting_ad_effective_batch.sql`：新增 `raw.collection_batch` 已发布范围部分索引 `collection_batch_published_scope`，并以 `CREATE OR REPLACE VIEW mart.reporting_ad_daily` 保持原列顺序/类型/权限兼容 `mart.reporting_ad_details`；14 个广告报表接口在 `raw.current_batch` 当前批次已投影且 `row_count > 0` 时直接短路命中，当前批次未投影或 `row_count = 0` 时自动回退到同 `(dataset, source_account, scope_key)` 最近一个已发布且 `row_count > 0` 的投影批次，历史从未有过非空数据时仍返回 0 行（不伪造 0 值）。
- **构建与离线校验（已通过）**：本地 Python 3.11.17 执行 `check_raw_contracts.py`、`check_raw_coordination.py`、`check_daily_range.py`、`check_reporting_projection.py`、`check_reporting_continuation.py` 全部 `exit 0`（0 网络、0 数据库连接）。注：未在白名单内的既有 `check_raw_restart.py` 存在历史遗留缺 `warehouse_scope_name` 导入，按范围纪律未顺手改动。
- **只读代码终审（已通过）**：由 Carbon 对 4 个改动文件及关联列序/索引做 1 次只读终审，结论为 `No High/Medium/Low issues found`。
- **尚未执行（待用户分步明确授权）**：本地服务重启、云端数据库 `0036` 迁移执行、云端青龙脚本更新、云端历史广告数据补采（2026-11-20 至今）、真实数据核对及前端视觉交互验收均未执行。

## 2. 云端发布与历史补采分步计划（一步一授权）

1. **第 1 步（只读预检）**：见同目录 `01-preflight.txt`，核对服务器脚本 SHA256、视图定义与 11-20..12-03 可直接恢复批次分布。
2. **第 2 步（执行 `0036` 视图迁移）**：第 1 步回执确认后提供 `02-migrate-view.txt`，执行后库内已有的 11-20..12-03 历史投影数据立即恢复可见，且消除每晚滚动采集待投影期间的空窗闪烁。
3. **第 3 步（备份并上传 `raw_plan.py` + 容器内离线计划校验）**：提供 `03-upload-plan.txt`，不改 `daily_runtime.json` 范围配置，容器内纯计算验证首屏请求不含 `nextId`。
4. **第 4 步（单接口 `040` SP 广告活动实跑验证）**：提供 `04-verify-040.txt`，只跑 `040` 验证真实返回非空并完成投影。
5. **第 5 步（补采 2026-11-20 至今全部游标广告接口并追平投影）**：提供 `05-backfill-ads.txt`，补齐 11-20..12-08 期间缺失及已被删原始页的范围，核对每日行数。
