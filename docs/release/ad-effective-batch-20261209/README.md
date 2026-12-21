# 广告有效批次发布手册

执行人是协调者。项目根 PowerShell 7 中一次打开一个同名 `.txt`，取得该步授权后执行。每次仅生成该步回执。发布包不含数据库、Cookie、密码或 SSH 配置。线上 SQL 由既有固定主机校验的 `deploy/server-workbench/run.cjs` 传输。线上工作区、数据库、青龙和浏览器均未在本次制包中操作。

## 开始与基线

1. `node docs/release/ad-effective-batch-20261209/run.cjs CHECK` 离线核对清单。`pwsh -File docs/release/ad-effective-batch-20261209/prepare-candidate.ps1 -VerifyOnly` 离线核对 PDB 和 SQL 修改位置。不得为通过检查就地刷新清单。
2. 协调者设置 `$env:AD_RELEASE_RUN='ad-effective-20261210-b'`，全程沿用。证据目录为 `tmp/ad-effective-batch-release/<运行号>/`。`AD_LIVE_ORIGIN` 填本次核实的生产正常登录入口，必须为受信 HTTPS 或已核实通往生产正常登录网关的本地回环隧道。每份回执保留原始时间和运行号。Windows 客户端和服务器应已校时。
3. S0 全天可独立执行，无需等待晚间。核对 PG17、`yfn_data`、schema 3、0036 公共视图指纹、范围索引、明细视图、四个读取角色，以及 0037 的四个关系、五个函数、三个来源表上的触发器和 0038 真名 `core.reporting_ad_fact_market_index` 的占用。回执同时记录当前写锁、近七天广告发布时间分布、启用的每分钟投影排班、事实表磁盘和近一天真实写入。S0 在青龙同一只读快照内按近 48 小时 `finished_at` 降序、并列时按实例 ID 降序选五次已结束执行，再逐一核对退出码及各自的 `log_path`。采集须有结束标记，投影须有 `projection_complete` 且 `failed=0`。少于五次、非零或缺退出码、日志异常或缺证明都会阻断，失败回执保留该批样本。在途实例数和写进程数分别留档。写入步骤重新检查空闲状态。S1、S3、S5 仅在 **Asia/Shanghai 20:30 至 23:30 左闭右开** 且实时空闲时进入，青龙继续原排班。
4. 本地 `backend/Program.cs` 与发布 PDB 有差异；四接口所在的业务与基础设施源码共 117 份与发布 PDB 一致。此次交付只用指定 SQL，不部署本地 API 或前端。清单固定 0036–0039、回滚、场景脚本、查询快照、来源构建和发布工具。额外的 0037 以后迁移、同一脚本字节变化或线上运行 DLL 与取样 DLL 不同均须核对重叠改动。
5. 协调者提供的上海时间 00:09 目录读数为 PG 17.11、0036 指纹相同、schema 3、候选对象/函数/索引均为 0、相关角色有 SELECT、空余 142.2 GiB。这是部分生产预检证据。执行 S0 时另取当时的排班、日志、空间、真实数据和四条业务基线。

青龙采集使用最后一个非空行作结束证明。已核实的部署格式示例为 `## Completed ✅... 2026-12-10 00:32:24  took 24 seconds`。S0、写窗口两次检查、S2 的 24 小时观察和 S6 日检共用末行规则。S2/S6 同时要求区间内至少一条有结束证明的采集日志、成功退出记录和非空的发布及投影数据。离线回归可运行 `python -B docs/release/ad-effective-batch-20261209/test-release.py -v`。

## 四条请求与比较口径

| 业务 | 完整 HTTP | SQL 与内容证据 |
|---|---|---|
| 广告活动列表 | `POST /api/ads/campaigns/query` | 站点 49，2026-11-09 至 12-08，CNY、无对比、第 1 页、50 行、cost 降序；核对查询回显及非空明细。 |
| 广告概览 | `POST /api/ads/overview/query` | 同一站点、区间与筛选；返回至少一种币种且每组有 30 个趋势点。 |
| 异常列表 | `GET /api/overview/anomalies?section=advertising&region=all&rule=all&page=1&pageSize=50` | 生产接口取上海昨天截止的 14 天、全部地区；核对响应的日期、范围和评估证据。额外以发布版 `CampaignSql` 加 `market_id='49'` 条件，对固定 30 天实际分组取数、计时。 |
| 单 ASIN | `GET /api/business-diagnostics/asin?sourceAccount=jijia-main&marketId=49&asin=B0FJRML9W6&endDate=2026-12-08&displayCurrency=original` | 校验账户、站点、ASIN、结束日和 30 个趋势点。用 `ProductEvidenceSql` 筛该 ASIN 后取得非空活动 ID，再将 ID 传入实际 `CampaignGrainSql`；完整响应的活动 ID 集合须相同。 |

S0 在旧视图跑生产查询 SQL 并记录执行时间、返回行数及缓冲区。协调者可在正式正常登录页运行 `business-http.js` 选择 S0，把下载的 `S0-http.json` 放入运行目录。缺登录记为 `blocked`，超时/失败保留实际结果。历史本地列表/概览约 10.1/12.2 秒，单 ASIN/异常历史样本约 13.1/10.6 秒。当前四条固定契约尚无本轮完整生产 HTTP 基线，旧记录的 `count(*)`、页面帧耗时和登录前健康检查均不能填入 HTTP 栏。

S0 的旧视图 ASIN 活动查询与各执行计划均逐条限时 60 秒。仅 PostgreSQL 明确因 `statement_timeout` 取消该查询时记录 `censored=true`、`timeout_ms=60000` 和 `lower_bound_ms=60000`。依赖未取得活动 ID 的查询记为未测，其余独立项继续。权限、连接和其他 SQL 错误仍阻断。S4 候选 SQL 和 S4/S5 完整 HTTP 验收均要求有结果并在 2 秒内完成。

## S1 至 S4

| 步骤 | 动作与通过条件 |
|---|---|
| S1 | 窗口内执行原 0037。维护锁 `NOWAIT`，失败整体回滚。检查四个关系、五个授权收紧的函数、七个已启用触发器、公共视图仍为 0036，真实映射非空、漂移 0。 |
| S2 | S1 完成时间为 T。用 `S2-sample.txt` 在 T+6h 和 T+18h 各取一次。两个取样区间分别是 `[1h,12h)`、`[12h,24h)`。T+24h 后用 `S2.txt` 核对整个区间的真实发布、非空投影行数、发布耗时 P95、任务退出码、日志及漂移。 |
| S3 | 原 0038 并发建索引，记录建前/后空间、大小、开始/结束时间。复跑校验精确定义和 ready/valid/live。仅同定义 invalid 可单独授权运行 `S3-repair.txt` 再回 S3；同名异物交协调者处理。 |
| S4 | 公共视图保持 0036。在同一只读快照比较完整有效指针，以及站点 49 固定 30 天的全列多重集。`EXCEPT ALL` 两个方向逐日计数均须为 0，保留零行日期并报告实际有数据的天数。还检查 12-08 单日及漂移。候选 SQL 的实际行数须为正，计时须各 ≤2000 ms。四个完整业务请求逐个成功、返回合约正确且各 ≤2000 ms，才生成 S4 成功回执。 |

### 默认 S4 路径：本机候选 API 与现有只读隧道

从项目根目录执行以下 PowerShell 命令，将项目内的 SDK 加入当前终端的 PATH。进入 `backend` 后，`dotnet --version` 应输出 `10.0.402`（由 `backend/global.json` 锁定）。随后在同一终端执行候选构建。

```powershell
$env:PATH = (Join-Path $PWD 'private/tools/dotnet') + [IO.Path]::PathSeparator + $env:PATH
Push-Location backend
try { dotnet --version } finally { Pop-Location }
```

- 需要可调用的锁定版 .NET 10 SDK、正常运行的本机开发网关 `127.0.0.1:5174`、该网关已有的普通浏览器会话，以及核实指向目标 `yfn_data` 的现有 `127.0.0.1:15433` 只读隧道。协调者只提供 `yfn_reader` 的读取凭据。候选宿主逐请求向原网关的正常 `/api/auth/session` 校验浏览器 Cookie，不创建新会话。四个业务路由使用发布源码中的原处理函数，只在发送读 SQL 时精确替换 `mart.reporting_ad_daily` 为 `mart.reporting_ad_daily_v2`。候选停止后现有工作台照常工作。
- S3 完成后执行 `pwsh -File docs/release/ad-effective-batch-20261209/prepare-candidate.ps1`。它核对发布 DLL/PDB 和 117 个源文件，在本次运行目录的 `candidate/` 生成副本，锁定依赖，生成 `candidate-build.json`。实际构建失败时停在这里。仅在授权的本机控制台设置读者密码并启动，退出后清除环境变量：

```powershell
$env:AD_READER_PASSWORD = Read-Host '已授权 yfn_reader 隧道密码' -MaskInput
try { dotnet "tmp/ad-effective-batch-release/$env:AD_RELEASE_RUN/candidate/bin/Release/net10.0/Yfn.Workbench.Api.dll" }
finally { Remove-Item Env:AD_READER_PASSWORD -ErrorAction SilentlyContinue }
```

- 在同一浏览器配置中打开 `http://127.0.0.1:5187/`，运行 `business-http.js` 并选 `S4-local`。先取得已认证的候选二进制指纹和只读数据库身份证明，再按顺序对四条请求从发出到完整响应体接收计时。保存 `S4-local-http.json` 到运行目录。S4 核对运行号、编译指纹、生产 DLL、只读角色、DB OID、PG 启动时刻、30 天行数及每请求实际执行过的候选查询数；普通登录、读取权限、候选数据或完整 HTTP 回执欠缺时保持阻塞。取证后 Ctrl+C 停止本地候选。
- 已有代表性隔离副本也可使用。设置 `AD_CANDIDATE_MODE=clone` 和 `AD_SHADOW_ORIGIN`；由协调者先确认同一发布 DLL 的 API 实际绑定该副本，副本 PG 小版本与生产一致，且副本公共视图已切至 0039。在副本宿主用**副本专用** `PGSERVICE` 执行 `python shadow-proof.py --run <运行号> --origin <影子入口> --snapshot-id <快照编号> --api-dll <该进程实际DLL>` 并将输出保存为 `shadow-proof.json`。在此入口的正常会话选择 `S4-shadow`，保存对应 HTTP 回执。S4 核对副本身份、视图、映射、规模和采样时序。默认路径无需复制生产数据库。

## S5、日检与夜间 Routine

S5 由在线协调者执行，事先备好恢复授权和已登录的生产入口。执行前落盘 `S5-intent.json`。0039 提交后核对公共视图指纹、读取角色、非空映射、漂移和 API 健康。此时仍须立即在生产正常会话选 `S5-live`，保存 `S5-live-http.json` 后执行 `S5-verify.txt`。从提交后开始采样。出现提交后健康失败、缺登录、超时或任一业务超标，转入回退。在生产入口核实其数据源确为已切换数据库，不得复用本地候选回执。

以 S5 成功回执的 `anchor` 为 T。从第 1 至第 7 天，分别在 T+(N−1)×24h+12h 用 `S6-sample.txt` 检查漂移，在 T+N×24h 后用 `S6.txt` 检查当天。日检窗口截至下一个整天前；取数从上一日核对终点接续。第 7 份日检最早为 T+168h。记录实际数据库时间、发布/投影/非空行数、失败批次、青龙发布与投影成功运行、平均耗时和错误日志。将 S2 与各日写入耗时同 S0 对照。写入错误、数据漂移或用户业务异常立即提交协调者判断回退。缺采样或错过窗口需记录缺口，不能补写历史通过。

夜间 Routine 只提示或运行已单独授权的只读步骤，每次从回执读 T、上个终点和下一次到期时刻。S2 中间两次相隔约 12 小时；S6 中检与正式日检相隔约 12 小时，每个正式日检相隔约 24 小时。跨午夜按 epoch 算满小时，再换算上海时间展示。未到期等待下一次触发；遇到写操作、失败、失联或回退交协调者处理。本包没有创建 Routine。

## 运行中恢复

| 状态 | 操作 |
|---|---|
| S5 未收到 SSH 答复、健康/登录失败、回执不完整 | 冻结后续步骤，保留 intent 和 blocked 回执。先 `RB-inspect.txt`。若远端阶段锁忙或切换会话存在，等其结束再查。客户端被强杀且 `in-progress` 遗留时，协调者先确认原本地调用已退出，将该锁改名留证，再只读核对。禁止重发 S5。 |
| 公共视图为 0039，或结果未知后需要封闭此次发布 | 独立授权 `RB-setwise.txt`；必要时用 `RB-0036.txt`。远端切换与回退共用跨进程锁；恢复动作先写该运行号的关闭标记，阻止迟到的 S5。核对公共视图精确指纹和四个读取角色。若已为 0036 且没有活动切换，可用 `RB-0036` 确认并封闭该运行号。未知指纹停止并交协调者。 |
| 公共视图已脱离映射 | 单独授权 `RB-remove.txt` 原子拆 0037。冲突快速退出，保留当前可读公共视图。若需回收索引空间，另行运行 `RB-index.txt`，只接受精确定义。记录每步前后状态。复核正常登录四个实际路由的返回，并持续观察下一次真实发布与投影；恢复性能可与 S0 的旧视图基线对照。 |

S1/S3/S5 等修改发生后若回执缺失，按数据库实际状态处理。任何 SSH 超时均须核对提交状态。离线测试和演练实例保全位置见 `offline-receipt.json`。发布包本身和已有 00:09 目录读数均不能替代 S2 的 24 小时或 S6 的七天生产观察。
