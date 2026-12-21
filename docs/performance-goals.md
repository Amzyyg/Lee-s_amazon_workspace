# 业绩管理（Performance Management）— 数据与 API 契约

「观己 · 无界」工作台的 **目标管理 › 业绩管理**（原「业绩目标」）沿用 `/goals/performance`（路由名 `performance-goals`）。现行源码提供业绩看板、季度目标录入和修改记录；界面见[前端说明](./performance-goals-frontend.md)。

## 数据口径

- **目标**仍按「人员 × 年 × 月」存储销售额与净毛利，季度、年度按参与月份汇总，不按时间进度折算目标。存储和接口金额单位为 CNY 元；目标为非负、最多两位小数的十进制值，`null` 表示未填，`0.00` 表示明确零。部分目标不是完整目标，冲突时不展示金额；实际缺数不补零，已知小计不冒充完整实绩。
- **实绩**由 `backend/Modules/PerformanceCurrentListingRead.cs` 统一按当前 Listing 主负责人归属，不沿用销售事实中的历史 owner。以 `regexp_split_to_table(…) WITH ORDINALITY` 取 `mart.listings.sales_manager` 第一个非空姓名，按 `(source_account, market_id, listing_id)` 去重。已发布 `072/asin`、`YUAN` 覆盖内的销售事实依次匹配 `sku_owners`、`asin_owners`，否则归入 `__unassigned__`（未分配负责人链接）；每条事实只归属一次，不因关联展开而重复累计。
- 按业务日核对投影覆盖，用 `Currency.Load/Factor` 按指标换算 CNY。实际截至上海时区最后一个已结束业务日；缺覆盖、字段或汇率时保留未知，未开始期间不造实际值。时间进度与目标完成率分列。
- **本组名单（12-10，本地未上线）**：按季度保存（`0041_performance_quarter_rosters.sql`），没存过的季度沿用最近一个已存季度，最早的名单在迁移时从当时页面上的人员冻结。不在本季名单里的人（已移出 / 候选）名下实绩一律计入 `__unassigned__`，团队总实绩不随名单变；其目标保留但不计入合计，恢复即找回。新出现的链接负责人只进候选，不自动入组。名单与目标同一次 PUT 保存，冲突返回 `staleRosterRevision`。看板「仅看落后」= 销售完成率落后时间进度超过 1.5 个百分点。完整契约见 [接口.md](../讨论组/归档/2026-12/业绩管理改版-20261210/接口.md)。

## 端点与存储

由 `backend/Modules/PerformanceGoalQueries.cs` 注册，以下路径相对 `/api/performance-goals`：

| 方法 | 路径 | 契约 |
| --- | --- | --- |
| GET | `/context` | CNY、业务日期、当前年月季及可选年份。 |
| GET | `/overview` | `mode=month` / `quarter` / `year` 与相应年月季，返回团队、逐月与负责人指标及覆盖提示。 |
| GET | `/operator-listings` | 同一期间下按 `operator` 下钻，支持 `limit` / `offset`；可查未分配。 |
| GET | `/quarter-sheet` | 按 `year`、`quarter` 返回三个月目标、年度计划版本、在售链接数及上季实绩参考。 |
| PUT | `/quarter-sheet/{year}/{quarter}` | 提交 `rows[]`（`operator`、非负整数字符串 `planRevision`、`months[]` 中的 `month`、`salesTarget`、`profitTarget`），目标以元字符串或 `null` 提交；`note` 可选，返回保存计数、版本和提示。 |
| GET | `/audit` | 保留既有审计分页与筛选契约，增加可选 `operator` 筛选。 |

- `PerformanceQuarterContracts.cs` 定义 DTO 与纯规则 `PerformanceQuarterRules`：`TryPeriod`、`TryTarget`、`TryOperator`（只裁剪两端 ASCII 空格，与 SQL `btrim` 一致）、`TryNote`（空备注默认「录入 {year} Q{quarter} 业绩目标」）、`TargetSum`、`Metric`、`Totals`。
- `PerformanceGoalStore.cs` 在单一事务中按负责人名称的 ordinal 顺序取 PostgreSQL 事务级 advisory lock，并锁定年度计划写入。写入前整批检查 `staleRevision` / `duplicateTargetIdentity`（409）；有效保存自动加入全年 12 个月，目标变更与审计同事务提交。无变化不抬版本、不写审计，不为不存在的空单元格补写目标行。
- 无 DDL 变更，不重放已部署的 `0029_performance_goals.sql`。新流程复用 `ops.performance_goal_{person,plan,target,audit}`，审计 `actor = "local-preview"`。`/options`、`/roster`、`/plan`、`/persons`、`/transfers`、`/dashboard`、`/audit` 的既有契约继续兼容；旧界面已退役，审计端点由新版修改记录抽屉复用。

## 首页月度总览

`OperationsMonthlyOverview.cs` 的 `GET /api/operations/overview/monthly` 共用当前 Listing 负责人归属，首页店铺范围为 `AZ01EU` / `AZ01UK` / `AZ12EU` / `AZ12UK`；仅有 Listing 归属而无人员档案时 ID 加 `op:` 前缀。可比的 `all/all` 按当月已配置、有效且参与的目标汇总；单人缺目标或存在未分配销售，不抹掉已配置团队目标。沿用 `OpsTargetsStatus`：`not_applicable` / `not_configured` / `partial` / `configured`，局部或不匹配范围不造完成率。

## 验证边界

离线：Release `dotnet build` 0 警告、0 错误；`performance-goals` 140 项、`operations-monthly` 28 项、`reference-migration` 23 项通过。[前端离线检查](./performance-goals-frontend.md#验证边界)另列。

本地启用（2026-12-04）：此前本地 `5080`（`PID 27980`，`tmp/amazon-redesign-runtime-20261204/api`）缺 5 个新增季度端点（`/context`、`/overview`、`/operator-listings`、`/quarter-sheet`、`PUT /quarter-sheet/{year}/{quarter}`），打开页面的 `GET /context` 因此返回 404；`/audit` 在旧包中已存在，新包 6 个端点齐备。现把当前 `backend/` 发布到 `tmp/goal-management-local-20261204-203411/api`（清理无关 `api/tmp` 构建元数据后，发布清单 25 个运行时文件、0 个 `tmp/` 文件、无私有凭据），只把 `127.0.0.1:5080` 从 `PID 27980` 切到 `PID 22756`；旧包原样保留用于回退，Vite `5174`、Agent `5091` 与 SSH 进程未重启。已验证 `5080/api/health` 返回 200，`5080` 与 `5174` 的 `/api/performance-goals/context` 仍返回 401 认证门禁（401 只证认证有效，不证某路由存在）。因本地 API 进程重启，既有浏览器登录会话可能需要重新登录。未做认证后的真实数据库读写、并发冲突流程、真实浏览器视觉/交互验收；未部署云端。完整证据见 `tmp/goal-management-local-20261204-203411/switch-receipt.txt`。
