# 国内仓采集范围增加 147（工厂直发仓CNCAN-ZF82）

日期：2026-12-03（Asia/Shanghai）
目标主机：`42.194.143.38`（Ubuntu，青龙容器 `yfn-qinglong`，持久化 `/opt/yfn-qinglong/data` → 容器 `/ql/data`）
变更类型：**只改采集作用域配置 + 一次 107 采集 + 退场一条陈旧指针**。无代码、无迁移、无 API/前端发布、无其他接口改动。

## 1. 改动

| 项 | 位置 | 前 | 后 |
| --- | --- | --- | --- |
| 国内仓作用域 | `/ql/data/scripts/yfn_new/daily_runtime.json` | `["42","82","130","235"]` | `["42","82","130","235","147"]` |
| 同上（phase 配置，当前不执行） | `/ql/data/scripts/yfn_new/raw_runtime.json` | 同上 | 同上 |
| FBA 作用域 | 两文件 `warehouse_ids` | `["21","22","37","38"]` | **未改** |

- `daily_runtime.json` sha256：`ecc1a232…0d32` → `e967a659…c4f3`；`raw_runtime.json`：`9f8bd3e4…78d8` → `27699e9f…0e4d`，均 0644。
- 改前字节备份：`/opt/yfn-qinglong/data/yfn-new-private/backups/warehouse-147-20261203T075524Z/`（0600）。
- 改法为最小文本拼接（沿用原分隔符风格），改前改后各解析一次并断言唯一变化键为 `domestic_transit_warehouse_ids`，未重新序列化整个 JSON（`next_phase` 等原有格式保留）。

## 2. 必须一并处理的指针问题（本轮已处理）

`raw.current_batch` 主键是 `(dataset, source_account, scope_key)`，而 107 的 `scope_key` 含 `warehouseIds`：

- 旧：`current:{"filterQuantity":false,"warehouseIds":[42,82,130,235]}`
- 新：`current:{"filterQuantity":false,"warehouseIds":[42,82,130,235,147]}`

加仓**不会**被 `ON CONFLICT` 覆盖，旧指针会残留。实测未退场时 `mart.domestic_inventory_current` 为 **17330 行**（8638 + 8692，两批叠加），退场后 8692 行 = 该批次 `row_count`。

退场动作：单事务删除 `raw.current_batch` 中 `scope_key` 为旧值且 `batch_id=2513404` 的那一条指针，并在同一事务内用 DO 块断言（domestic 指针 1 条、fba 指针 1 条、行数等于批次 row_count、仓库数 5、publications 1 行且 `warehouse_ids={42,82,130,235,147}`、FBA 行数不变）。事务输出 `DELETE 1` + `DO`，任一声明失败整体回滚。
**未删除任何原始页、未删除 `raw.collection_batch` 批次行**（旧批次 87 页仍在 raw，仅指针退场，可回滚重插）。

## 3. 验收证据（全部实测）

| 检查 | 结果 |
| --- | --- |
| 离线计划（容器内 `raw_plan`，不发 ERP 请求） | 两作用域：`fba[21,22,37,38]`、`domestic_transit[42,82,130,235,147]`，`validate_request` 通过 |
| 107 采集一次（`--interface 107 --mode daily --profile daily`） | 251.4s，exit 0；批次 FBA `2563278`（10 页/986 行）、国内仓 `2563279`（87 页/8692 行） |
| domestic 指针 | 退场后恰好 1 条，`requested=[42,82,130,235,147]`，published_at `2026-12-03 08:03:22Z` |
| fba 指针 | 恰好 1 条，`requested=[21,22,37,38]`，`mart.fba_inventory_current` 986 行（与退场前一致） |
| `mart.domestic_inventory_publications` | 1 行，`warehouse_ids=["42","82","130","235","147"]` |
| 147 数据 | `warehouse_id=147`，`warehouse_name=工厂直发仓CNCAN-ZF82`，`warehouse_type=SELF`，**40 行**，`available_quantity` 无空值 |
| 各仓行数（新批次） | 42→5987、82→2538、130→113、235→14、147→40，合计 8692 |
| 旧批次原始页 | 87 页保留在 `raw.api_107_inventory_page` |

## 4. 边界与后续

- 本次采集是**手工直跑容器入口**（`docker exec`），不经青龙面板 API，因此面板「日志」里不会出现这一次；数据库指针与本文回执才是证据。下一次 01:50 的每日任务会正常覆盖同名 `scope_key` 指针，不会再生出多余指针。
- 未验证：国内库存页面的浏览器视觉与交互（需刷新页面；数据来自同库 mart 视图，`mart.domestic_inventory_publications.warehouse_ids` 已含 147，页面仓库对照会自动出现 147）。
- 仓库内 `collectors/daily_runtime.json`、`collectors/raw_runtime.json`、`private/41-runtime-deployed.json` **仍是旧模板/旧快照**（空列表或 4 仓），故意不改：它们是防误上传的失败关闭模板，服务器为权威。**不要把本地模板上传覆盖服务器 runtime。**
- 口径提醒：「国内仓」当前=107 的 `domestic_transit` 声明作用域，语义是「自有境内仓」。源里同为 SELF 的 69/70/72/76 是 US/UK/DE 换标仓，加入会让口径变成「自有仓」，需单独决定。

## 5. 命令文件与回执
- 命令文件：`docs/release/collector-warehouse-147/01-preflight.txt` … `05-retire.txt`
- 回执：`tmp/collector-warehouse-147/` — `01-preflight.json`、`02-apply.json`，以及 `03-plan/04-run/05-retire/06-verify` 的原始输出 `*.stdout.txt`（均不含凭据）。
- 回滚：`02` 的 `.bak` 覆盖回 runtime；`05` 的旧指针按 txt 中 `INSERT … SELECT` 重插。
