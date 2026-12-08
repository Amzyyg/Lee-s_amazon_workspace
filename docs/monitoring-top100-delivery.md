# 监控交付摘要（2026-10-30）

> 本页是一次性的交付记录，只汇总结论与可复核的证据位置；完整契约仍以 [竞品监控](./competitor-monitoring.md)、[关键词监控](./keyword-monitoring.md) 与 [交接记录](./HANDOFF.md) 为准。证据文件都在会话 scratch 目录（生命周期有限），未把私有配置、完整回执或日志复制进项目。

## 1. Top100 排名变化（前端）

- **交付形态**：仅前端源码改动（`Top100Panel.vue`、`T100Table.vue`、新增 `top100Compare.ts`、`T100Movers.vue`、中英文案、两个测试文件）。由 Vite 5174 直接提供当前源码，无独立产物部署；**未改 Top100 后端 / 数据库 / 采集端**。
- **判定规则**：基准是所选快照业务日（Asia/Shanghai）前一自然日、同一范围＋类目节点＋数据源＋接口＋rankKind 的**完整**快照（publishedAt 最新，并列按 snapshotId）；两个快照都必须 `complete` 且明细行数等于自身 `productCount`；只比真实 `minorCategoryRank`（1..100 在榜，>100 榜外，null/非正整数未知），按 ASIN 唯一匹配。昨日在 1..100 之外（含 >100）、今日进入 1..100 的显示「新增」；榜外/缺席只在算术上按 101，涨跌按 `101 - 当前名` 计算，101 从不作为真实排名展示；范围/快照切换立即清空并作废迟到响应。
- **真实数据只读校验（PASS）**：`livecheck-result.txt`（scratch `top100-fix/`）。当日 `ts_9442e0447dea7ba670048abcb555c54a`（2026-10-30，complete，201 行）对前一业务日 `ts_0ef09a3064564b7ee5336f10d2d78c5a`（2026-10-29，complete，201 行）：201 行全部可比较，上升 33 / 下降 40 / 不变 122 / 新增 6 / 未知 0，上升榜与跌落榜各 10 条。示例：`B0GGX3TBMQ` 78→54（⬆️24）、`B0DXKT39M4` 85→未在榜单（⬇️16）。全部只读 GET（options、当日列表/详情、前一日列表/详情），另有断言确认「新增行昨日无 1..100 名」「⬆️ 行不来自榜外」「⬇️ 行必有真实旧名」「101 从不展示」以及只访问 `/api/operations` 只读端点。
- **前端服务与离线校验**：4 个 Top100 源文件经 Vite 5174 均 `GET 200`；离线 `--only operations-top100` 56/56；`npm run build`（含 typecheck）exit 0。日志同在 scratch `top100-fix/`。
- **未验证 / 限制**：浏览器视觉与真实点击未验收；`typecheck:tests` 的既有报错在本模块之外，本轮未处理；本轮未调用供应商、未改数据。

## 2. 竞品监控“立即采集”（部署）

- **采集端**：只发布 `competitor_monitoring.py`（含 `--manual`）与 `yfn_competitor_monitoring.py`（`--manual` 转发）；替换前备份到 `/ql/data/yfn-new-private/backup-competitor-manual-20261030T045744Z/`（目录 700、文件 600）。`competitor_monitoring_runtime.json`、`collector.json`、`tunnel.json` 与其他脚本逐项未变；部署机 venv 内离线检查 3 段 `PASS`（exit 0，零供应商调用）。
- **青龙**：新建 **id 124** = `yfn_new/yfn_competitor_monitoring.py --manual`、`@once`、创建后禁用、单实例、**0 实例**；任务合计 116 → 117，121/122/123 元数据与创建前逐项一致。
- **API**：5080 切到含 `refresh`/`runs` 路由的构建（阶段目录 `tmp/competitor-manual-release/deploy-20261030-125928/api`，12 个白名单文件），**PID 1660**、health 200；`private/local-runtime.json` 只更新 `local-api` 与 `apiUpdatedAt`，Vite 10396 与隧道 2876 未重启。步骤 04 第一次调用因默认 PowerShell 编码问题在停止旧进程之前失败（旧 API 未受影响），改用 UTF-8 重跑后才完成 18692→4916 的切换。
- **运行边界**：该 API 是长驻后台宿主（函数 Bash 后台任务 `9af516af-5853-452e-b38e-9cc33766f76d`）的**前台子进程**，宿主必须保持运行；**不是 Windows 服务、无开机自启**，宿主结束 API 即停。步骤 04 的 PID 4916 就因此退出；04c 首次执行因缺少 PID 赋值、只写入时间戳而失败，经窄修脚本后由父代理重跑成功，以 1660 绑定；`04-switch-api.json` 现记录 1660 并保留 4916 为 `newPidTransient`，原回执 `04-switch-api.history-20261030-131002.json` 仍在。
- **只读核对（除下条外全部通过）**：竞品 config/products、关键词 config 均 200；未知运行 404 `runNotFound`；空 `refresh` 400 `invalidBody`（未建请求行、未派发）；Vite 代理 200。竞品配置摘要与请求/raw/core/用量计数从基线到收尾完全一致，**无业务派发、无供应商调用**。
- **一处未定（勿写成全通过）**：`05-postcheck.json` 的 `failures=["a task other than the new manual one changed"]` 来自顺序敏感的全任务摘要比对。父代理另读 121/122/123 元数据逐项未变、手动 124 实例为 0；排序后哈希与单元素重排复算都**无法证明**该差异只是排序产物。结论：不声称“最终所有任务未变”，也不声称差异纯属排序假象；部署脚本未编辑任何其他任务，本轮未追查、未改动任务。
- **未验证**：用户点击“立即采集”的真实端到端链路、真实供应商业务/计费响应、每日 09:10 自动触发、浏览器视觉验收。

## 证据位置（scratch，生命周期有限）

- 竞品部署：`scratch/competitor-deploy/{01-preflight.json,02-publish.json,03-manual-task.json,04b-start-owned-api.json,04c-bind-runtime.json,04-switch-api.json,05-postcheck.json}`
- Top100：`scratch/top100-fix/{livecheck-result.txt,build.log,tests-operations-top100.log}`
- 部署与契约细节：[competitor-monitoring.md](./competitor-monitoring.md)
