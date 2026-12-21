# DEVELOPMENT 原文存档（2026-12-18 整理前全文）
日常不读，仅供追溯。现行版本见 [../DEVELOPMENT.md](../DEVELOPMENT.md)。

# 开发与对接指南

## 当前开发与服务器发布边界（2026-11-04）

网页/API已独立部署到现有数据库服务器，HTTP18080+网关密码、API本机5080；配置持久目录与程序版本分离。访问/秘密位置、分步命令、验收和限制见[服务器部署](./server-workbench-deployment.md)。本地仍可开发，但服务器设置成为配置真值，不把本地旧Key文件随更新覆盖；共享数据库写入会影响服务器，新写功能/迁移应先在隔离测试库验证。当前首次部署工具拒绝覆盖既有状态，后续版本更新及Gitee自动构建尚未实现。公网待用户放行，不能把内部HTTP通过当公网验收。

## 关键词监控接入（已部署启用）

接口、三层对象、MCP 定义与逐步启用顺序见 [keyword-monitoring.md](./keyword-monitoring.md)。只读获取的西柚 `get_asin_keyword_rank_trends` 参数已经确认（keyword/start_date/end_date），不能沿用 REST 参数名，也不代表其他西柚工具已确认。0022 已应用，两份脚本与相邻运行配置已发布，青龙121每天 `0 9 * * *` Asia/Shanghai 单实例启用；本机 API5080 PID21784已切新版。迁移禁止重复执行；当前真实监控名单为空，用户保存并启用后下一次每日任务才采集。

> 总览已获用户授权重启启用：5080切至 `tmp/overview-217/backend-build`（API PID26388），5174前端PID23588，原隧道PID2876保持。健康直连/代理、总览页面和2026-10-25单日总览/广告请求均200；销售partial，FBA/国内仓available，广告complete。仅证明本次请求可运行，不证明所有日期/金额精度或视觉交互。已更新实际运行回执，无DB/青龙/业务代码改动、无浏览器、无提交推送。此前前后端构建和单项覆盖分类检查通过，详见 [总览交付](frontend-design/overview/DELIVERY.md) 与 `tmp/overview-217/restart-verification.json`。

> 产品评论实现见`views/reviews/`及`ProductReviewQueries.cs`。0012只读视图已获授权部署，禁止重放旧迁移；SKU/ASIN通过同账户同站点Listing匹配，按请求一次物化匹配集合避免重复展开视图。158中文键及前后端构建、三来源实际列表/搜索/详情、前端解析器已通过；浏览器视觉与交互未验收。步骤及证据tmp/195—199。

> 最新规则/部署：广告已切换Sonnet设计＋DeepSeek实施的活动中心工作流，本机5174→5080→新库，新增只读mart.reporting_ad_details补原始广告位竞价调整/投放表达式，用户已明确授权并执行0007。当前API已更新，前端与新机隧道保留；不变更日常98任务/8并发/历史后补，不触发采集。广告最新设计、API、实际验证和限制见frontend-design/ADVERTISING_RESTORE_DELIVERY.md；其他模块仍参照DELIVERY_V1_2.md。浏览器未授权，HTTP可达不代表视觉验收。

## 历史快照：新机033／034首采续跑（已被顶部每日优先状态取代）

完成标记兼容性已核对：raw_collect.py读取`old_receipt.get("latest_complete_day", old_receipt["end"])`，所以历史标记缺latest_complete_day可合法沿用end，不能为迁移补造该字段。88份源标记字节/阶段/起止日核对通过，31份缺该可选字段、57份为2026-10-22；按原字节迁移。没有完成标记不代表没有已发布scope，续采必须查询raw.current_batch并跳过成功范围。

第一批工作流Q:/wave93.js（实际tmp/delegated-wave-93），英文隔离区Q:/collection和Q:/ad-design，不覆盖R或主frontend。C1仅父实体读取修复；D1仅广告五项业务/API规格。主代理不实施补丁，后续DeepSeek独立集成。**迁移衔接缺口**：72只导出了collector-state/*.json，遗漏*.initial-complete，依赖任务/阶段审计需要这些真实标记；必须从源B恢复并核对，不得伪造或重采绕过。

用户最新要求：由DeepSeek子代理继续实现采集修复/迁移衔接、raw持续加工、五模块及广告补齐，父代理负责详细英文任务和验收。第一批隔离源码任务已启动，主工程/远端尚未修改；旧项目停采不变，首采/半年/定时门禁必须依次满足，不能直接重启旧58。

用户已追加新机续采授权，S1工作流Q:/wave94.js（f013c997-5c41-4b49-804e-a594721aad76）正在执行准备；先迁回.initial-complete并核对033/034/063/071/099，最多两项经父代理审核后手动续跑，cron保持disabled。原10失败不混入，058/061未证实仍blocked。S:为主项目别名，仅用英文路径操作；S1新文件仅tmp/93-*，不修改业务源码或部署C1候选。

用户随后授权一个任务实测；92仅执行新青龙001认证（任务1/实例1），exit0并token_ready，复用有效缓存未请求ERP。原runtime已还原，collector.enabled=false、109任务仍禁用、活动0；不将单次认证缓存测试当业务采集/DB写入通过，不扩展启采授权。

新服务器SSH已验证并连接：Ubuntu24.04.4 LTS、4核/7685MiB、165GiB可用，Docker29.1.3/Compose2.40.3已安装，未安装1Panel。78已创建yfn-qinglong（2.21.0），数据持久化/opt/yfn-qinglong/data，0.0.0.0:15700→5700。79通过临时SSH转发核对isInitialized=true、API认证/任务列表读取通过、任务0/活动0，结束后隧道已关闭；private/new-server/qinglong.local.json已填，base_url=http://127.0.0.1:15700供以后按需SSH转发使用。用户可关闭15700公网入站规则，保留公网IP与SSH端口；代理未改安全组/绑定，未验证关闭后的连通性。旧B配置不覆盖。

新机依赖管理已完成：Python3记录1=psycopg[binary]==3.2.13、记录2=simplejson==3.20.2，均status1 installed。82建立/ql/data/yfn-new-private/venv，Python3.11.15实际导入两包成功且psycopg binary实现；实际包来自/ql/data/dep_cache/python3/lib/python3.11/site-packages，依赖青龙自带PYTHONPATH，未改业务入口。SSH已内置，无额外Node/Linux包。证据private/new-server/81-qinglong-dependencies-wait.json及82-qinglong-venv.json/.log；仅导入检查，未连接ERP/DB或启采。

83—90已完成迁入：PostgreSQL17.11，/opt/yfn-data/compose.yaml，持久化/opt/yfn-data/postgresql，仅127.0.0.1:5432；目标库1254MB（源物理1286MB，dump恢复后物理大小不同正常）。160表精确行数及对象/序列等168条基线完全一致，角色/ACL保留，不重放SQL迁移。青龙18文件、必要私有配置及109任务已迁入且全部禁用，新ID映射private/new-server/90-qinglong-tasks.json。collector.enabled和runtime.execution_enabled均false。青龙生成新专用密钥，经Docker网桥网关SSH到同主机yfn_tunnel受限账号，仅本机5432转发；89已用collector只读连通并与目标postmaster启动时间一致。未覆盖用户管理员/API/依赖。

源迁移包和新机/opt/yfn-migration-20261024/restore、原A/B保留；91核对原190业务任务全禁用/活动0、原runtime=false、41/58管理器0。原B实例历史未导入新面板，留原B与迁移证据。原10失败与5人为暂停不算成功；业务加工/阶段审计未执行，冻结窗口不变。本机前后端未迁移、API/15433仍为原A配置，后台控制器仍是原B配置，不能直接启动。后续仅通过新机配置和新ID映射受控恢复。数据库迁入不等于全部历史或整套功能验收。

## 1. 工作区与spec入口

唯一开发根：`D:/AI项目/YFN数据工作台/YFN数据工作台-新项目`。所有本文相对路径均从该根解析，工具cwd仍可能是父目录。

- [项目要求](../项目要求.md)、[源码约定](./CONVENTIONS.md)、[框架地图](./项目框架骨架地图.md)、[模块地图](./板块模块地图.md)。
- [原始层策略](./原始层接口更新策略.md)、[只读筛查CSV](./只读采集接口筛查.csv)、[用户排除原文](./用户排除接口原文.txt)、[阶段说明](./采集阶段执行.md)。部分早期策略/排程文档保留历史部署状态，最新运行以PROJECT_STATUS和HANDOFF为准。
- [设计概念](./frontend-design/DESIGN_CONCEPTS.md)、[批准设计](./frontend-design/DESIGN_APPROVAL.md)、[PRD-lite](./frontend-design/PRD_LITE.md)、[内容schema](./frontend-design/CONTENT_SCHEMA.md)、[API契约](./frontend-design/API_CONTRACT.md)、[功能检查表](./frontend-design/FEATURE_CHECKLIST.md)。功能表的BUILT状态不等于真实业务全验收。
- 参考站点：https://open.gerpgo.com/document?id=596 （此前普通抓取仅loading，未浏览器核验）；https://github.com/gulixinxi/gulierp-next 仅选择性参考。
- 本地原文在旧根`旧项目归档/积加接口原文/`；脚本/窗口证据在`旧项目归档/青龙上传目录/`。两份第三方参考包在新根`private/references/`，只读、不执行其Skill/MCP或安装它们。

## 2. 本机预览与工具

| 入口 | 用途 |
| --- | --- |
| http://127.0.0.1:5174/ | 已集成Opus v1.1中文前端 |
| `/advertising/campaigns`、`/advertising/terms` | 活动与关键词/搜索词分析；完整旧功能仍有缺口 |
| `/sales`、`/shops`、`/listings`、`/data` | 两个销售源、基础资料、白名单数据浏览 |
| 127.0.0.1:5080 | .NET API，需Node代理附加私有预览密钥 |
| 127.0.0.1:15433 | 本机→新服务器127.0.0.1:5432的SSH隧道；固定新机known_hosts |
| 5173 / 8000 / 5081 | 旧本机入口与临时测试API已停止，不是当前服务 |

2026-10-24 18:07切换已核对：隧道23020、API26580、Vite17328；以后按private/local-runtime.json及实际命令重新核对，不凭历史PID操作。API及前端代理DB查询200，新服务器确认只读API连接；未更新业务二进制。

### 获准继续后才可恢复预览

1. 核对PID实际命令/项目路径、端口归属和脱敏日志。不要先重启A数据库或B青龙，不删PID回执绕过拒绝。
2. `deploy/local/stop.ps1`会校验归属，整体停本项目本机API/Vite/本机隧道；它不停止B任务。若仅改API，按已有63步骤先核验后只停API，避免无关重启。
3. `deploy/local/start.cjs`重建15433/5080/5174；它不会自动重建代码。构建须在恢复之前完成，不能覆盖正在使用的DLL。
   仅重启后端/隧道时，先校验并停止对应两进程，回执保留local-web，然后`node deploy/local/start.cjs backend`；不会重启Vite。当前默认连接新机，不使用private/ssh.local.json或旧known_hosts。

```powershell
# 仅在用户重新授权且确需恢复时执行；不要在交接暂停期间运行。
Set-Location -LiteralPath 'D:\AI项目\YFN数据工作台\YFN数据工作台-新项目'
.\deploy\local\stop.ps1
# 按需要先构建；不因隧道断开反复安装依赖。
node .\deploy\local\start.cjs
```

`prepare`首次私有reader配置已执行，不重建密码。`npm run preview`没有当前开发API私有代理，不能当真实数据预览替代。当前API强制Development/回环访问，正式登录和角色权限未完成，禁止公网部署。

### 本地工具与必要验证（本轮未执行）

- Node24.20.0 / npm11.19.0，前端依赖锁在`frontend/package-lock.json`。
- .NET SDK10.0.402：`private/tools/dotnet/dotnet.exe`，锁文件`backend/global.json`；EF Core10.0.4、Npgsql provider10.0.3，依赖锁/缓存保留。
- 可用的本机Python并非PATH里的占位程序：`C:/Users/Administrator/AppData/Roaming/uv/python/cpython-3.11.17-windows-x86_64-none/python.exe`。历史“没有Python”的判断已被更正；不为此重新安装。
- 前端：`npm run typecheck`、`npm run typecheck:tests`、`npm test`、`npm run build`。原153测试通过，不能未经运行改报新结果。
- 后端：项目SDK `build backend/Yfn.Workbench.Api.csproj --no-restore`；在API运行时输出到另一个`tmp/`目录，不覆盖在用DLL。离线逻辑检查项目为`backend.tests/Yfn.Workbench.Checks.csproj`（15项，另含`Top100Checks.cs`，全项目共218项；含快照详情 DTO 真实序列化（每个 JSON 对象内属性名唯一）、运行状态过滤接受 `stopped`、每日任务就绪常量）。
- 采集离线：`collectors/check_raw_contracts.py`（105契约/160合成请求）、`check_raw_coordination.py`、`check_reporting_projection.py`、`check_top100.py`（383项断言/25组Top100检查：两种官方形状/空值与真实0保留/逐行`source_response_id`＋页内`raw_product_index`证据对（含两页逆序排名）/原始证据先独立提交再解析/畸形体·账本失败·归一化失败·原始写失败四类边界的证据留存与诚实计费/带请求页号与累计数的分页拒绝规则/手动与定时隔离且各用独立隧道端口（16974/16975，DB 参数与隧道端口一致）/传输异常只有显式 `request_sent is False` 才算 notCharged、其余未知且数量 NULL/类目与数据源改动在调用前后双重拦截/0020 SQL不变式）；阶段模拟`node tmp/58-check-phase-controller.cjs`，无ERP请求。

### Top100 两个本地任务定义（唯一区别是一个开关）

采集端同一个文件、同一个能力，靠一个布尔开关分成两个入口；两者都不接收范围参数，范围只来自 `ops.top100_configuration`。

| 用途 | 青龙任务命令 | cron（Asia/Shanghai） | 行为 |
| --- | --- | --- | --- |
| 手动派发（API `POST /api/operations/top100/refresh` 拉起） | `yfn_new/yfn_top100.py --capability top100` | 无（手动触发） | 只读取 `ops.refresh_request.channel='manual'` 的待办并处理；**绝不创建**定时工作 |
| 每日定时 | `yfn_new/yfn_top100.py --capability top100 --scheduled` | `0 9 * * *` | 先为**全部启用配置**创建当日定时工作（`ON CONFLICT DO NOTHING`，幂等），再处理所有渠道的待办 |

- 两个任务都设 `allow_multiple_instances=0`。**绑定规则**：`Collection:Target:Capabilities:top100` 是**API 手动派发**的映射，必须绑定**手动任务**（`--capability top100`），其 `ExpectedCommand` 与手动入口逐字一致；每日任务（`--scheduled`）**不**进该映射，它靠命令精确匹配被只读核对。**绝不能**把 API 映射绑到每日命令上，却期望它还能执行手动派发（命令不一致会被门禁拒绝）。
- 每日就绪只读判定（`ReadTop100ScheduleReadinessAsync`）：在青龙任务清单中按命令**精确匹配** `yfn_new/yfn_top100.py --capability top100 --scheduled`，要求**恰好一条**、未停用（`isDisabled` 不为真）、`schedule` 逐字 `0 9 * * *`、任务时区或运行时区确认为 `Asia/Shanghai`；缺失/多条/命令漂移/停用/cron 不符 → `notConfigured`，时区不符 → `timezoneUnverified`，均带具体原因。该结果同时填入既有 `dispatchBlock`（前端读的就是它），不会在每日任务不可用时仍显示“每天 09:00 更新”。只读，不创建、不修改、不启动任何任务。
- 两个入口**各用固定本地隧道端口**：手动 `16974`、定时 `16975`（`TUNNEL_PORTS`／`tunnel_port(mode)`，同一端口同时用于 `postgres_tunnel` 与 psycopg 连接参数）。青龙两任务可能重叠，`postgres_tunnel` 独占本地端口，共用一个端口会让其中一个（可能是每日任务）直接失败。
- `--scheduled` 缺省为 `false`，且只有严格等于 `True` 才进入定时模式（运行时校验：非布尔值以 `INVALID_ENTRY_FLAG` 拒绝），因此误用默认入口不会创建定时工作。
- 一个手动待办存在时，09:00 的定时运行不会因此跳过其它启用范围的当日工作；这条隔离由离线检查覆盖。
- 运行期门禁：GET 配置返回只读 `schedule`（`notConfigured`／`timezoneUnverified`／`schedulerUnreachable`＋任务名/cron/时区/`taskCommand`），调度器不可达或时区未确认时不会被当作“就绪”。
- 停止是**协作式**：API 只写入 `stop_requested_at`；采集端在每次外部调用之间及发布前读取该标记，读到即不发布并以 `stopped` 结束，同时把配置置为暂停。它**不会**中止已在途的调用，也**不会**撤销已完成的工作；已发布的快照不可变、不受影响。没有“发布屏障”类跨连接加锁机制。
- 真实接口校验：`tmp/51-adapter-integration.mjs`读取主前端适配器，私有代理密钥留本机；仅在获准必要验证时运行。历史29项通过只验证选定日期和响应约定，未遍历全部功能/日期。

## 3. API与数据契约入口

`backend/Program.cs`目前注册下列模块（不是原BasicDataEndpoints实现）：

| 模块文件 | 行为 |
| --- | --- |
| `ShopListingQueries.cs` | 店铺/Listing列表、选项、单条、父子分组；Listing enriched读取已有属性；pageSize1—200、搜索≤200 |
| `AdvertisingQueries.cs` | 活动/分类/概览、同范围汇总与对比 |
| `AdvertisingDetailQueries.cs` | 活动详情、使用依据、商品/组/关键词/目标/搜索词/广告位 |
| `AdvertisingTermQueries.cs`、`SimulationRules.cs` | 全局关键词/搜索词和只读模拟；多ASIN选择未完成时明确拒绝，不猜首项 |
| `SalesQueries.cs` | `salesAnalysis`与`productAnalyzeMultiIndex`两个独立来源 |
| `DataQueries.cs` | 114白名单数据集的目录、元数据、字段和完整值预览 |
| `CollectionQueries.cs` | 读阶段回执；固定窗口采集start仍硬性拒绝，历史为空表示没有接受此类能力请求，不是青龙没有历史 |
| `ReadQueries.cs` | 固定SQL＋参数、金额/缺失/响应封装 |

接口行为以源码与`docs/frontend-design/API_CONTRACT.md`比对。`/api/health`不访问数据库；200只表明进程存活。Vite代理密钥存`private/backend.local.json`，不能暴露给浏览器或放VITE_变量；不支持CORS通配。

当前一些报表在SQL聚合后由C#内存排序/分页，较大半年范围尚未性能验证。`complete`按所查来源/日期覆盖判断，不代表首采全接口完成。后端FixedAction未实现、Opus补齐未合入等缺口不可藏在“接口通了”中。

## 4. A数据库与迁移

- PostgreSQL17.11，容器`yfn-postgres`；Compose工程`yfn-data`，文件`/opt/1panel/docker/compose/yfn-data/compose.yaml`；数据持久化`/opt/yfn-data/postgresql`；只监听A本机5432。
- 服务器历史环境：Ubuntu22.04、约2核2GiB、1Panel2.0.15、Docker27.0.3。部署前磁盘余量不是当前容量，本轮没有再测资源。
- SSH配置`private/ssh.local.json`、已确认指纹`private/known_hosts`。不重复索凭证，不放宽主机密钥校验。
- `yfn_admin`维护结构；`yfn_collector`业务写入无DDL，仅新原始页表有限DELETE；`yfn_reader`读mart及限定数据浏览函数，无直接raw表访问/写入。
- 已执行SQL：0001三层骨架；0002逐接口raw；0003报表规范层；0004最小mart读取权限；0005数据浏览函数；0006Listing属性。**schema_version=3不是仅执行三份SQL**，004—006未再登记版本。不能按文件序号推断可重放。
- B连接专用账号`yfn_tunnel`，只允许本地转发A127.0.0.1:5432，无普通会话/密码/TTY；公钥root:root644，不可将同样权限套到私钥。
- 迁移恢复要包含库/角色权限、持久化配置、B私有凭证与主机公钥。全库恢复演练未做；本轮没有重跑SQL或采集。

## 5. B青龙、任务与后台管理器

B只有OpenAPI，没有宿主SSH；配置在`private/qinglong.local.json`。业务脚本在`yfn_new/`，专用venv/私有数据在`/ql/data/yfn-new-private/`，目录700、配置/私钥600。B Python3.11.15、psycopg3.2.13、simplejson3.20.2，不改旧系统依赖。

### 任务/端口

| 对象 | 当前作用 |
| --- | --- |
| 旧项目44任务 | 全部停用，不恢复旧定时 |
| 新51/52 | 已完成店铺/Listing；当前不重跑 |
| 原 B 的 53 | 原总串行已废弃。新青龙 53 每日 00:20 采集 094 产品列表，122 每日 09:10 做竞品快照。见[退役回执](./release/agent-retire-20261216/RESULT.md) |
| 54—193历史独立记录 | 按`private/29-independent-tasks.json`映射接口；当前106在范围，34用户排除，不能按连续ID批量启用 |
| 194 / `yfn_project.py` | 从已存raw加工广告/销售，最近9610批成功；一次有限pass，无自动持续加工 |
| 196 / `yfn_listing_attributes.py` | 已有4095Listing属性加工完成，ERP0 |
| 197 / `yfn_phase_audit.py` | 已建禁用，真实运行次数0；只读核对阶段范围/页/标记 |
| 195、198、199 | 一次性端口/时区诊断，历史步骤，不重放 |
| B旧入口15432 | 原10族采集隧道默认端口 |
| B16000＋接口编号 | 各接口独立隧道，避免共享端口冲突 |
| B16990 / 16991 / 16992 | 报表加工 / Listing属性 / 阶段审计端口 |

**迁移暂停覆盖说明（2026-10-24）：当前B实际`execution_enabled=false`，下段true为此前手动阶段历史状态。58管理器已停止，其原state未重写，不能继续把其中running当实时状态；暂停以64回执和实时青龙实例为准。恢复前先完成迁移/连接切换并核对新实例归属。**

`runtime.execution_enabled=true`只表示获准手动阶段；新106的cron仍禁用。手动run不等于enable；总开关、allowlist、scope_confirmed、任务禁用、实际实例状态必须分别核对。

本地`collectors/raw_runtime.json`仍可能是首波模板；B当前实际配置和回执`private/41-runtime-deployed.json`/后续`58-runtime-deployed.json`才代表当次部署。生成器25只产契约，不再重置runtime。禁止整包上传模板覆盖当前运行窗口/allowlist。

### 58管理器恢复边界（待继续授权）

- 权威：`private/58-phase-controller.json`；进程回执`private/58-phase-process.json`；日志`58-phase-controller.log`和`.error.log`。41管理进程已停，`41-dispatch-state.json`只是兼容副本。
- 每180秒核对；业务最多12并发，103首采任务（009/028复用）。同接口互斥、父依赖完整才详情；青龙业务执行不在本机。
- 先103退出成功 → B197对105范围审计 → 半年91任务 → 再审计 → 调度器时区凭证 → 明确106任务恢复cron。任一失败则不切换；本轮审计0实例、半年未启动。
- 核对时管理器尚活着，有6业务在跑且10失败。最后在途结束后会将状态置`terminal=true`及`INTERFACE_FAILURES`；再启动脚本会立即报告终态，**不得删除回执强行恢复**。
- 修复后需要验证新脚本/B回读、最新实例/失败原因、恢复范围、baselineInstance和completion marker；仅重排受影响任务，保留已完成scope与其他失败，不覆盖原失败证据。
- 暂停管理进程只停止新的提交/观察，不会终止青龙在途业务。若用户要停止后台，须分别确认需要停止管理器还是青龙实例，并核对归属；本次没有这样操作。
- `58-scheduler-timezone-verification.json`不存在。系统Asia/Shanghai+0800不等于已证明调度库时区；不得伪造verified使门禁通过。
- 即使后台能继续，当前用户暂停要求禁止主代理主动提交/修复/重启/启用。历史26/29/30/32/33—63脚本不是运行清单，只供证据追溯。

## 6. 前端协作区与安全续接

`R:`是`tmp/claude-workspace`的Windows SUBST映射，可能重启后消失；核对目标后才重建。子代理看到英文路径和已翻译业务资料，不得接触主工程中文文档/私有配置。R的node_modules junction只是现有依赖，不上传。

已集成设计批准副本：`docs/frontend-design/`；原frontend备份`tmp/frontend-before-opus`；当前R含未完成旧广告补齐，不能覆盖主frontend。

最新失败run `d311387e-df2d-423e-b12d-718f9b34da51`，workflow `f4b25a20-2b93-499e-8f37-a0b3006a2ad6`，mission `3836ebd8-9f02-47ff-9f0a-3806ea72e569`。仅用户允许继续且指定渠道恢复后，按原协议检查/续接该Opus会话；本轮不探测或重试，不切其他渠道/CLI。

## 7. 交付与测试证据

- 前端合入日志：`tmp/integrated-typecheck.log`、`integrated-typecheck-tests.log`、`integrated-test.log`（153/153）、`integrated-build.log`。
- 后端：`tmp/backend-offline-checks.log`（15项）、`backend-final-check.log`；后续63更新已有0警告0错误工具证据。
- 真实29项：`private/51-adapter-results.json`；只输出计数/通过状态，不能公开业务行或密钥。
- 采集105/160离线证据：`tmp/31-readonly-offline-check.log`；GET参数后续试验已失败并显式blocked，旧离线通过不证明编码正确。
- 阶段门禁：`tmp/58-check-phase-controller.cjs`模拟通过；B197尚未真正运行。
- 未做：浏览器/响应式视觉、完整旧功能E2E、负载/半年规模、生产身份权限、故障恢复/数据库restore、桌面包或公网发布。本轮只写文档，不重跑上述测试。

private包含凭证/私钥/业务日志/参考数据库/工具缓存，禁止进入普通上传；只以明确文件白名单部署源码。桌面/服务器前端未发布，本机预览不是正式生产交付。
