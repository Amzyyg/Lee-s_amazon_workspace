# 开发与对接指南

历史与整理前全文：[archive/2026-12-DEVELOPMENT.md](archive/2026-12-DEVELOPMENT.md)（日常不读）。

唯一主目录为 `D:/AI项目/YFN数据工作台/YFN数据工作台-新项目`。开发命令的相对路径从[已登记的需求副本](./多主会话并行.md)解析，执行前核对实际工作根和任务分支，工具 cwd 可能是父目录。

## 1. 构建与检查命令

- 工具：Node24.20.0 / npm11.19.0，前端依赖锁`frontend/package-lock.json`。.NET SDK10.0.402：`private/tools/dotnet/dotnet.exe`，锁`backend/global.json`；EF Core10.0.4、Npgsql provider10.0.3。Python用`C:/Users/Administrator/AppData/Roaming/uv/python/cpython-3.11.17-windows-x86_64-none/python.exe`（PATH里的是占位程序，不为此重装）。
- 前端：`npm run typecheck`、`npm run typecheck:tests`、`npm test`、`npm run build`。没有运行不报新结果。
- 后端：项目SDK `build backend/Yfn.Workbench.Api.csproj --no-restore`；API运行时输出到另一个`tmp/`目录，不覆盖在用DLL。离线逻辑检查项目`backend.tests/Yfn.Workbench.Checks.csproj`（含`Top100Checks.cs`，全项目共218项）。单跑一组加 `-- --only <组名>`，如 `voc-report`（VOC 报告与样本对账，13 项）。
- 采集离线：`collectors/check_raw_contracts.py`（105契约/160合成请求）、`check_raw_coordination.py`、`check_daily_snapshot_retention.py`（每日留存）、`check_reporting_projection.py`、`check_top100.py`（383项断言/25组）；阶段模拟`node tmp/58-check-phase-controller.cjs`。均无ERP请求；离线通过不证明GET参数编码正确（058/061仍blocked）。
- 本地只读查库（评论与退货覆盖）：`python tools/voc/voc_coverage.py --market DE [--sku <SKU>] [--days 365] [--mature-days 60] [--samples <tmp下文件>]`。脚本自读连接，只用 `yfn_reader` 并强制只读，临时 SSH 通道跑完即关；SKU 带不带 `sku` 前缀都可。标准输出只有汇总，原文样本打码后写本机文件。在副本里跑加 `--root <主目录>`。加 `--api-sql --sku <SKU> [--from --to]` 直接跑后端 `VocSourceQueries.cs` 里的同一份查询，只出汇总数，用来核对 VOC 报告口径。解释器要带 psycopg：`C:/Users/Administrator/AppData/Local/Programs/Python/Python312/python.exe`。
- 数据目录 2A 实数核对（Windows）。先装好 agent 锁定依赖，用项目 SDK 构建 `tools/catalog-check/CatalogCheck.csproj`（Debug），在项目根用上面的 Python 3.12 运行 `tools/catalog-check/reconcile.py --root "<主目录>" --self-test` 离线自检。已授权查库时把 `--self-test` 换为 `--case all` 或单项数据集 ID。只走临时隧道与只读 yfn_reader，进程内核对 13 个页面查询与目录字段，仅输出汇总。评论查 2026-11-27 至 12-24，销售、广告、台账、变动和退货查 12-23 至 12-24，其他窗口和结果解释见[契约](Agent数据目录-contract.md)。不查 0055。
- 真实接口校验：`tmp/51-adapter-integration.mjs`读取主前端适配器，私有代理密钥留本机；仅获准必要验证时运行，通过只代表选定日期和响应约定。

- [功能包](Agent功能包-contract.md)隔离预览用 `node tools/agent/preview-packages.mjs`。需 agent 和 frontend 的锁定依赖。仅接本机 5187、临时目录、模拟登录和示例数据，不连真实后端。

## 2. 服务器与本机预览

网页/API已独立部署到现有数据库服务器：HTTP18080＋网关密码，API本机5080；配置持久目录与程序版本分离。访问/秘密位置、分步命令、验收和限制见[服务器部署](./server-workbench-deployment.md)。服务器设置是配置真值，不把本地旧Key文件随更新覆盖；共享数据库写入会影响服务器，新写功能/迁移先在隔离测试库验证。

| 本机入口 | 用途 |
| --- | --- |
| http://127.0.0.1:5174/ | 中文前端（`/advertising/campaigns`、`/advertising/terms`、`/sales`、`/shops`、`/listings`、`/data` 等） |
| 127.0.0.1:5080 | .NET API，需Node代理附加私有预览密钥 |
| 127.0.0.1:15433 | 本机→新服务器127.0.0.1:5432的SSH隧道；固定新机known_hosts |
| 5173 / 8000 / 5081 | 旧入口与临时测试API，已停止 |

恢复/重启本机预览（需用户授权）：
1. 按`private/local-runtime.json`及实际命令核对PID、项目路径、端口归属和脱敏日志，不凭历史PID操作，不删PID回执绕过拒绝。
2. `deploy/local/stop.ps1`校验归属后整体停本机API/Vite/隧道，不停青龙任务。若仅改API，先核验后只停API。
3. `deploy/local/start.cjs`重建15433/5080/5174，不自动构建；构建须在恢复前完成。仅重启后端/隧道：先校验停止这两进程，回执保留local-web，再`node deploy/local/start.cjs backend`（不重启Vite）。默认连新机，不用`private/ssh.local.json`或旧known_hosts。

```powershell
Set-Location -LiteralPath 'D:\AI项目\YFN数据工作台\YFN数据工作台-新项目'
.\deploy\local\stop.ps1
# 按需要先构建；不因隧道断开反复安装依赖。
node .\deploy\local\start.cjs
```

`prepare`首次私有reader配置已执行，不重建密码。`npm run preview`没有开发API私有代理，不能替代真实数据预览。本机API强制Development/回环访问，禁止公网部署。

## 3. API与数据契约

`backend/Program.cs`注册的部分模块（不是原BasicDataEndpoints实现）：

| 模块文件 | 行为 |
| --- | --- |
| `ShopListingQueries.cs` | 店铺/Listing列表、选项、单条、父子分组；pageSize1—200、搜索≤200 |
| `AdvertisingQueries.cs`、`AdvertisingDetailQueries.cs` | 活动/分类/概览、同范围汇总与对比；活动详情、使用依据、商品/组/关键词/目标/搜索词/广告位 |
| `AdvertisingTermQueries.cs`、`SimulationRules.cs` | 全局关键词/搜索词和只读模拟；多ASIN未选时明确拒绝，不猜首项 |
| `SalesQueries.cs` | `salesAnalysis`与`productAnalyzeMultiIndex`两个独立来源 |
| `DataQueries.cs` | 114白名单数据集的目录、元数据、字段和完整值预览 |
| `CollectionQueries.cs` | 读阶段回执；固定窗口采集start硬性拒绝 |
| `ProductReviewQueries.cs`（前端`views/reviews/`） | 产品评论；SKU/ASIN按同账户同站点Listing匹配，每请求一次物化匹配集合，避免重复展开视图 |
| `ReadQueries.cs` | 固定SQL＋参数、金额/缺失/响应封装 |

- 接口行为以源码与`docs/frontend-design/API_CONTRACT.md`比对。`/api/health`不访问数据库，200只表明进程存活。Vite代理密钥存`private/backend.local.json`，不能暴露给浏览器或放VITE_变量；不支持CORS通配。`complete`按所查来源/日期覆盖判断，不代表首采全接口完成。
- 广告：设计、API、验证和限制见`frontend-design/ADVERTISING_RESTORE_DELIVERY.md`，其他模块参照`DELIVERY_V1_2.md`。只读`mart.reporting_ad_details`补原始广告位竞价调整/投放表达式。
- 关键词监控（已部署启用）：接口、三层对象、MCP定义与启用顺序见[keyword-monitoring.md](./keyword-monitoring.md)。西柚`get_asin_keyword_rank_trends`参数已确认（keyword/start_date/end_date），不能沿用REST参数名，也不代表其他西柚工具已确认。青龙121每天`0 9 * * *` Asia/Shanghai单实例；用户保存并启用监控名单后，下一次每日任务才采集。

## 4. Top100 两个任务（同一文件，靠一个开关）

两入口都不收范围参数，范围只来自`ops.top100_configuration`；都设`allow_multiple_instances=0`。

| 用途 | 青龙任务命令 | cron（Asia/Shanghai） | 行为 |
| --- | --- | --- | --- |
| 手动（API `POST /api/operations/top100/refresh` 拉起） | `yfn_new/yfn_top100.py --capability top100` | 无 | 只处理`ops.refresh_request.channel='manual'`的待办；绝不创建定时工作 |
| 每日定时 | `yfn_new/yfn_top100.py --capability top100 --scheduled` | `0 9 * * *` | 先为全部启用配置创建当日定时工作（`ON CONFLICT DO NOTHING`），再处理所有渠道待办 |

- 绑定：`Collection:Target:Capabilities:top100`是API手动派发映射，只绑手动任务，`ExpectedCommand`与手动入口逐字一致；每日任务不进该映射，靠命令精确匹配被只读核对。绑到每日命令会被门禁拒绝。
- 每日就绪只读判定`ReadTop100ScheduleReadinessAsync`：命令精确匹配恰好一条、未停用（`isDisabled`不为真）、`schedule`逐字`0 9 * * *`、任务或运行时区为`Asia/Shanghai`；否则`notConfigured`，时区不符`timezoneUnverified`，均带原因，同时填入`dispatchBlock`。GET配置返回只读`schedule`（另有`schedulerUnreachable`）。只读，不建/改/启任务。
- 固定本地隧道端口：手动`16974`、定时`16975`（`TUNNEL_PORTS`／`tunnel_port(mode)`，`postgres_tunnel`与psycopg参数同一端口），两任务重叠也不抢端口。
- `--scheduled`缺省`false`，只有严格等于`True`才进定时模式，非布尔以`INVALID_ENTRY_FLAG`拒绝。手动待办存在时，09:00定时仍处理其它启用范围。
- 停止是协作式：API只写`stop_requested_at`；采集端在外部调用之间及发布前读到即不发布，以`stopped`结束并把配置置为暂停。不中止在途调用、不撤销已完成工作，已发布快照不可变；没有跨连接发布屏障锁。

## 5. 数据库与青龙（新服务器）

- PostgreSQL17.11：`/opt/yfn-data/compose.yaml`，持久化`/opt/yfn-data/postgresql`，仅127.0.0.1:5432。原A/B环境与迁移过程见归档。
- `yfn_admin`维护结构；`yfn_collector`业务写入无DDL，仅新原始页表有限DELETE；`yfn_reader`读mart及限定数据浏览函数，无直接raw表访问/写入。
- 迁移只执行一次，禁止重放（如0007、0012、0022）；schema_version不等于已执行SQL数，不能按文件序号推断可重放。
- 迁移恢复要包含库/角色权限、持久化配置、私有凭证与主机公钥；全库恢复演练未做。不重复索凭证，不放宽主机密钥校验。
- 青龙容器`yfn-qinglong`（2.21.0），数据`/opt/yfn-qinglong/data`，0.0.0.0:15700→5700；`private/new-server/qinglong.local.json`的base_url=http://127.0.0.1:15700，按需SSH转发使用。任务新ID映射`private/new-server/90-qinglong-tasks.json`。
- 业务脚本在`yfn_new/`；专用venv/私有数据在`/ql/data/yfn-new-private/`（目录700、配置/私钥600），venv为Python3.11.15＋`psycopg[binary]==3.2.13`、`simplejson==3.20.2`，包来自青龙dep_cache，依赖青龙自带PYTHONPATH。
- 青龙经Docker网桥网关SSH到同主机`yfn_tunnel`受限账号，仅转发本机5432。脚本隧道端口：旧入口15432；16000＋接口编号为各接口独立隧道；16990 / 16991 / 16992为报表加工 / Listing属性 / 阶段审计。
- 任务：旧项目44任务全部停用，不恢复旧定时。原B的53总串行已废弃；新青龙53每日00:20采集094产品列表，122每日09:10做竞品快照，见[退役回执](./release/agent-retire-20261216/RESULT.md)。接口映射`private/29-independent-tasks.json`（106在范围，34用户排除），不能按连续ID批量启用。
- 运行门禁：`runtime.execution_enabled=true`只表示获准手动阶段，手动run不等于enable；总开关、allowlist、scope_confirmed、任务禁用、实际实例状态分别核对。本地`collectors/raw_runtime.json`可能是模板，当次部署以服务器实际配置和回执为准；禁止整包上传模板覆盖当前运行窗口/allowlist。
- 首采/半年补采阶段管理器（`private/58-phase-controller.json`）与阶段审计未端到端验证；不得删除回执强行恢复，不得伪造调度时区verified。

## 6. 规格入口与安全

- [项目要求](../项目要求.md)、[源码约定](./CONVENTIONS.md)、[框架地图](./项目框架骨架地图.md)、[模块地图](./板块模块地图.md)、[原始层策略](./原始层接口更新策略.md)、[只读筛查CSV](./只读采集接口筛查.csv)、[用户排除原文](./用户排除接口原文.txt)、[阶段说明](./采集阶段执行.md)。早期策略/排程文档含历史部署状态，最新运行以[项目状态](./PROJECT_STATUS.md)和[交接](./HANDOFF.md)为准。
- 前端设计：[设计概念](./frontend-design/DESIGN_CONCEPTS.md)、[批准设计](./frontend-design/DESIGN_APPROVAL.md)、[PRD-lite](./frontend-design/PRD_LITE.md)、[内容schema](./frontend-design/CONTENT_SCHEMA.md)、[API契约](./frontend-design/API_CONTRACT.md)、[功能检查表](./frontend-design/FEATURE_CHECKLIST.md)（BUILT不等于真实业务全验收）。
- 参考：https://open.gerpgo.com/document?id=596 （未浏览器核验）；https://github.com/gulixinxi/gulierp-next 仅选择性参考。接口原文在旧根`旧项目归档/积加接口原文/`，脚本/窗口证据在`旧项目归档/青龙上传目录/`；第三方参考包在`private/references/`，只读，不执行或安装其Skill/MCP。
- private含凭证/私钥/业务日志/参考数据库/工具缓存，禁止进入普通上传；只以明确文件白名单部署源码。
