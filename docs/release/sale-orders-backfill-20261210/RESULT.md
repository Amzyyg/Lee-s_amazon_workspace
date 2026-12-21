# 逐笔订单入库与 2025-01-01 起四路业务数据补采交付结果（2026-12-10 ～ 2026-12-12）

## 1. 交付范围与架构边界
- **覆盖接口与时间跨度**：将 `2025-01-01` 至 `2026-08-23`（600 个自然日）历史业务数据补齐并与既有 `2026-08-24` 至今数据无缝衔接（截至收尾核验覆盖 `2025-01-01..2026-12-11` 全量 **710 个自然日**，0 缺日）：
  1. `072` **销售表现**（`salesAnalysis`，8 个 `dimension`：`asin` / `variation_asin` / `seller_sku` / `sku` / `spu` / `market` / `country` / `date`）→ `mart.reporting_sales_daily`
  2. `020` **查询订单列表**（含 `itemVos` 订单商品明细）→ `mart.sale_orders`、`mart.sale_order_items`
  3. `023` **查询退款订单列表**（`dateType=0` 结算时间日切片，含零退款周日空片账本）→ `mart.sale_refund_orders`、`mart.sale_order_publications`
  4. `027` **查询退货订单列表** → `mart.product_return_orders`
- **零侵入与安全边界**：
  - 未修改任何既有采集/投影脚本及 `daily_runtime.json` / `raw_runtime.json` / `raw_contracts.json`；`max(core.schema_version)` 保持为 `3`。
  - `0040_sale_orders_processed.sql` 严格剔除买家姓名、邮箱、电话、地址、留言等 PII 字段（`pii_columns = 0`），未改动 `hermes_reader` 既有 30 视图白名单（`hermes_mart_count = 30`），已授权 `yfn_data_viewer` 只读访问新增 `mart.sale_*` 视图。

## 2. 分步执行与回执清单
- **Step 01**（[01-migrate-and-project-existing-108d.txt](./01-migrate-and-project-existing-108d.txt)）：应用 `0040` 迁移、上传独立脚本、投影既有 108 天 `raw` 订单与退款（0 次 ERP 请求）→ 回执 `tmp/业务数据补采与订单入库-20261210/01-migrate-and-project.stdout.txt`
- **Step 02**（[02-dual-boundary-5d-probe.txt](./02-dual-boundary-5d-probe.txt)）：双端 5 天探路（`2025-01-01..03` + `2026-08-22..23`）及幂等与磁盘校验 → 回执 `tmp/业务数据补采与订单入库-20261210/02-dual-boundary-5d-probe.stdout.txt`
- **Step 03**（[03-backfill-fast-trio-595d.txt](./03-backfill-fast-trio-595d.txt)）：白天三路并发补完 `020/023/027` 剩余 595 天并排空投影 → 回执 `tmp/业务数据补采与订单入库-20261210/03-backfill-fast-trio-595d.stdout.txt`
- **Step 04 / 04b / 04c**（[04-backfill-072-nightly-windows.txt](./04-backfill-072-nightly-windows.txt)、[04b-test-072-pagesize500.txt](./04b-test-072-pagesize500.txt)、[04c-daytime-continuous-072-backfill.txt](./04c-daytime-continuous-072-backfill.txt)）：清零 5 个零退款周日空片账本、启用常驻订单投影定时（青龙 ID `126`）、实测启用 `072` 补采 `pagesize=500` 并连续跑穿 `4,800 / 4,800` 个单元（自动恢复白天实时刷新 ID `115`）→ 回执 `tmp/业务数据补采与订单入库-20261210/04*.stdout.txt`
- **Step 05**（[05-reconcile-072-and-close-backfill.txt](./05-reconcile-072-and-close-backfill.txt)）：全量 8 维度 × 710 天零缺漏对账、停用临时补采任务（青龙 ID `127`、`128`）、关闭 `backfill_enabled = false`（`0600`，已验证 `BACKFILL_NOT_ENABLED` 门禁生效）、5 张核心表 `ANALYZE` → 回执 `tmp/业务数据补采与订单入库-20261210/05-reconcile-072-and-close.stdout.txt`

## 3. 收尾时 `mart` 库实盘核验基线（截至 `2026-12-11` 业务日）
- `mart.reporting_sales_daily`（`interface_code = '072'`）：**866,228 行**，8 个维度均完整覆盖 `2025-01-01..2026-12-11`（每维度 **710 / 710 天**，0 缺日）
- `mart.sale_orders`：**309,264 笔**
- `mart.sale_order_items`：**310,734 行**
- `mart.sale_refund_orders`：**129,757 行**（`mart.sale_order_publications` `api_023` 共 **710 片**，含 5 个零退款周日空片）
- `mart.product_return_orders`：**17,047 行**
- 青龙排班状态：日常今昨销售刷新 **ID `115`** 启用（`isDisabled=0`），常驻订单与退款投影 **ID `126`** 启用（`isDisabled=0`，`7,22,37,52 * * * *`），临时补采 **ID `127` / `128`** 已禁用（`isDisabled=1`）。
