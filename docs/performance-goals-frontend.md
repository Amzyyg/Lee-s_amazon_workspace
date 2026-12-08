# 业绩管理（Performance Management）— 前端说明

「观己 · 无界」工作台 **目标管理 › 业绩管理**（原「业绩目标」）：`/goals/performance`，路由名 `performance-goals`。`frontend/src/views/goals/PerformanceGoalsView.vue` 使用单个 `<PageFrame dense layout="data">`，含「业绩看板」「季度目标录入」两页签和「修改记录」按钮；旧五页签已退役。请求与类型分别在 `frontend/src/api/performanceGoals.ts` 和 `frontend/src/types/performanceGoals.ts`，见 [API 契约](./performance-goals.md)。

## 两页签与抽屉

- **业绩看板**（`PgDashboardPanel.vue`）：本月 / 本季度 / 全年、期间步进和销售额 / 净毛利切换。时间进度条不折算目标；三张 KPI 卡的金额以「万」显示，可查看原始 `¥` 金额。季度、年度提供 ECharts 逐月图和紧凑表；负责人榜可排序，单列「团队合计」，「未分配负责人链接」用虚线行区分。`PgOperatorListingsDrawer.vue` 使用宽版 `InspectorDrawer` 下钻到链接。
- **季度目标录入**（`PgQuarterSheetPanel.vue`）：三个月的销售额 / 净毛利矩阵，同列展示只读「上季实绩参考」与「在售链接数」，即时计算净毛利率、人员小计及团队合计。支持 Excel TSV 多格粘贴、行内「+ 新增人员」、可选备注，以及输入达到 `100000 万` 时的疑似误填元提示。一次原子保存；收到 409 时提示版本过期或同名目标冲突，不自动重试或覆盖，可手动加载最新记录。
- **修改记录**（`PgAuditDrawer.vue`）：按年、负责人筛选，按日期分组展示修改时间线，金额变更用「万」。

已移除旧组件 `PgMonthlyPanel`、`PgPlanPanel`、`PgPeopleSection`、`PgRosterSection`、`PgTransferDialog`、`PgTransferredCell`、`PgAuditPanel`、`PgNameSelect`、`PgCompletionBar`，以及 `pgPeriod.ts` 和 `performance-goals-monthly.test.ts`。

## 金额单位与首页同步

- 录入 `120` 即 `120 万 = 1,200,000.00 元`；API 仍收元的十进制字符串，空白不等于零。`pgDecimal.ts` 保留原 15 个跨模块导出，新增 `formatWanFixed`、`formatWanSmart`、`formatMoneyExact`、`divideDecimals`、`yuanTargetToWanInput`、`parseWanTargetInput`，确保换算、录入和小计不经浮点金额运算。
- 首页 `frontend/src/views/overview/operations/OpsMonthlyProgress.vue` 将月度金额统一显示为万元，用 `:title` 提示原始 `¥` 金额，隐藏 `pgp_` / `op:` / 未分配内部 ID。`opsModel.ts` 保留 `money`、`overallTargetText`、`operatorTargetText` 等既有导出，保持包括 `OpsCoreMetrics.vue` 在内的旧调用方兼容，不统一改动其它 KPI 的展示单位。

## 验证边界

离线通过：`typecheck`、`typecheck:tests`、`design-tokens`、`erp-presentation`、`shell-navigation`、`fba-distribution`、`operations-overview`、`performanceGoals`、`vite build`。本地启用（2026-12-04）：本地 `127.0.0.1:5080` 已从缺 5 个新增季度端点（打开页面即 `GET /context` 返回 404）的旧包切到当前版（`PID 22756`，`tmp/goal-management-local-20261204-203411/api`，清理后发布清单 25 个运行时文件、无私有凭据，旧包保留回退，Vite `5174` 未重启），后端 `performance-goals` 140/140 通过、`5080/api/health` 返回 200；因 API 重启，既有浏览器登录会话可能需要重新登录。未做认证后真实 HTTP 数据、PostgreSQL 读写与并发冲突验收，也未验收真实浏览器视觉及交互；未部署云端。准确边界见 [API 契约的验证边界](./performance-goals.md#验证边界)。
