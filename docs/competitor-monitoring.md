# 竞品监控

> 历史状态（2026-10-29，授权步骤 1–7 已完成；手动采集当时尚未部署，现已被本条之后的 2026-10-30 部署状态取代）：**每日快照已部署启用，但未验证真实供应商业务响应**。迁移 0023 已在 yfn_data 提交（ops/raw/core/mart 四层对象 + `ux_competitor_monitor_daily_run`），0024 同时加入关键词 `enabled_pairs`；采集端 `competitor_monitoring.py`、`yfn_competitor_monitoring.py`、`competitor_monitoring_runtime.json`（600，`execution_enabled=true`、`scope_confirmed=true`、Asia/Shanghai、`/ql/data/yfn-new-private/collector.json`）已发布，青龙任务 **id 122** `yfn_new/yfn_competitor_monitoring.py` `10 9 * * *` 单实例已启用（关键词任务 121 `0 9 * * *` 与其余 113 任务未变）；API 5080 已切至含本模块的构建（PID 24868），Vite 5174 未重启、直接服务当前源码。只读 HTTP 已核验配置/当日与历史日期 products/未知范围与非法站点与非法日期拒绝；真实供应商调用、09:10 自动触发、浏览器视觉仍未验证，两套名单当前为空（业务数据 0）。证据 `tmp/monitoring-activation/01–07-*`。

> 历史（2026-10-30 早间，已被同日部署取代）：**“立即采集”手动采集当时仍未部署**。部署依赖第 1–4 项（采集端两文件、禁用的一次性手动任务、含 `refresh`/`runs` 路由的 API 构建、用户点击验证）当时均未执行；仅本地源码、本地后端构建与分步部署脚本/命令文本已准备。
>
> 当前状态（2026-10-30 +08，父代理逐步执行、回执核对）：**手动“立即采集”已部署，未做真实点击/供应商验证**。采集端只发布 `competitor_monitoring.py`（31355B，含 `--manual`）与 `yfn_competitor_monitoring.py`（1913B，`--manual` 转发），替换前备份到 `/ql/data/yfn-new-private/backup-competitor-manual-20261030T045744Z/`（目录 700、文件 600），`competitor_monitoring_runtime.json`、`collector.json`、`tunnel.json` 与其他脚本逐项未变；部署机 venv 内离线检查 3 段 `PASS`（exit 0，零供应商调用）。青龙新建 **id 124** = `yfn_new/yfn_competitor_monitoring.py --manual`、`@once`、创建后禁用、单实例、0 实例；任务合计 116 → 117，121/122/123 元数据与创建前逐项一致。API 5080 已切到含 `refresh`/`runs` 路由的构建（阶段目录 `tmp/competitor-manual-release/deploy-20261030-125928/api`，12 个白名单文件），当前 **PID 1660**、health 200；`private/local-runtime.json` 只更新 `local-api=1660` 与 `apiUpdatedAt`，Vite 10396 与隧道 2876 未重启。只读核对：竞品 config/products 与关键词 config 均 200，未知运行 404 `runNotFound`，空 `refresh` 400 `invalidBody`（未建请求行、未派发），Vite 代理 200；竞品配置摘要与请求/raw/core/用量计数从基线到收尾完全一致，**无业务派发、无供应商调用**。API 是长驻后台宿主（函数 Bash 后台任务 `9af516af-5853-452e-b38e-9cc33766f76d`）的前台子进程，**必须保持该宿主运行**；它不是 Windows 服务、无开机自启，宿主结束 API 即停（步骤 04 的 PID 4916 即如此退出，后由 04b/04c 以 1660 重建，`04-switch-api.json` 现记录 1660 并保留 4916 为 `newPidTransient`，原回执 `04-switch-api.history-20261030-131002.json` 仍在）。证据（scratch，生命周期有限）：`competitor-deploy/{01-preflight.json,02-publish.json,03-manual-task.json,04b-start-owned-api.json,04c-bind-runtime.json,04-switch-api.json,05-postcheck.json}`。
>
> **一处未全通过（有界限制，勿改写为全通过）**：`05-postcheck.json` 的 `failures=["a task other than the new manual one changed"]` 来自顺序敏感的全任务摘要比对，其余检查全部通过。父代理另读 121/122/123 元数据逐项未变、手动 124 实例为 0；排序后哈希与单元素重排复算都**无法证明**该差异只是排序产物，差异成因未定。因此不得声称“最终所有任务未变”，也不得声称差异纯属排序假象；部署脚本未编辑任何其他任务，本轮不追查、不改动任务。
>
> **仍未验证**：用户在页面点击“立即采集”的真实端到端链路、真实供应商业务/计费响应、每日 09:10 自动触发、浏览器视觉验收。第 4 步（用户自行点击）尚未发生。

## 已确认范围

- 运营 → 项目 → 站点 → 竞品监控（`competitorMonitoring`）。每个 `projectId + siteCode` 一份**独立**关注名单，与关键词监控完全独立：两套开关、两条青龙任务，互不影响。
- 名单项为 `{asin, enabled}`：ASIN 转大写、必须 10 位字母数字、重复项直接拒绝（不静默合并）；保存整份列表即新增/启用/停用/移除。**列表中没有的 ASIN 只移除当前关注配置**，不删除 raw/core 历史；重新加入同一 ASIN 仍可读取此前保存的历史日期。
- 每日 **09:10 Asia/Shanghai**（cron `10 9 * * *`）采集当日快照；关键词监控仍为 09:00，两条任务不合并。
- 主数据源卖家精灵 `asin_detail_with_coupon_trend`，参数只有 `{asin, marketplace}`、不带 `returnFields`（整份业务响应返回）。该工具的 `price` 是**标价**，记 `priceBasis='listed'`；券金额单独保存，不按历史券二次减价。
- 备用 Sorftime `product_detail`，参数 `{asin, amz_site}`（UK→GB，其余同站点码）。其 `price` **已是扣券价**，记 `priceBasis='afterCoupon'`，不做任何重算。该接口不含图片，`imageUrl` 允许为 `null`，不为补图额外付费调用。
- Sorftime `coupon` 的符号即官方语义，core 里存**可读展示文本**：负值＝百分比折扣（`-20` → `20%`，`-15.5` → `15.5%`），正值＝当地货币立减（`5` → `EUR 5` / `GBP 5`），`0` → `''`（明确没有券），缺失/无法解析 → `null`（未知）。只加单位标记，绝不把小数重新解释成百分比；带符号原值与扣券价原样保存在 raw 证据（`raw.competitor_snapshot_response.payload`）中。
- 凭证按各供应商文档的形式发送：卖家精灵放 `secret-key` **请求头**，明文绝不进 URL；Sorftime 只作为 URL 编码后的 `key` 查询参数。传输仍复用 `market_traffic.send`，`market_traffic.py` 本身未改。
- 范围校验同时覆盖 ASIN 与 marketplace：卖家精灵详情回显的 `marketplace` 必须等于本站点请求的 marketplace（UK 对 sorftime 为 GB），不一致即 `MARKETPLACE_MISMATCH` 且不写 core；回显缺失时按“未提供”处理，不臆造通过或失败。
- `code='OK'` 且 `data` 为 `null`、`asin` 为 `null`、详情为空对象，都算**成功空结果**（不写 core、不切备用源）；真正的业务错误（`code` 非 OK）仍是失败，允许一次备用尝试。解析代码只把 `ProviderFailure` 当供应商失败；采集端自身的程序异常会记一条 `COLLECTOR_ERROR` 尝试后向上抛出，**不会**变成第二次付费调用。
- 仅当**供应商 HTTP/网络/协议/业务失败**或**凭证缺失/被拒**时才使用备用源；成功但空结果、缺券、缺图、缺某一个子类目排名都**不**触发备用。数据库失败向上抛出，绝不因此再发一次付费请求。每个 ASIN 每次运行最多一次主尝试 + 一次备用尝试，不盲目重试。
- 关注名单在**每一次供应商业务调用之前**重读（主尝试和备用尝试都重读）：主请求在途时目标被停用/删除，不会再发出备用请求；被跳过的目标不写 core、不计入进度，范围运行标为 `stopped` 且 `notes` 含 `skippedDisabledTargets`，**其余启用 ASIN 继续采集**。早期实现只在范围循环外层检查一次，此说法已作废。
- 快照日期＝**采集业务日**（Asia/Shanghai）；另存源更新时间 `sourceUpdatedAt`。`dataDate` 为源自身更新日期（没有更新时间的接口取采集日），因此昨天（或更早）的价格/排名不会显示成今天的数据。
- 前端只读任意**单个已保存日期**，默认今天（业务日）；GET 配置/改设置/切日期都不调用供应商。当前前端源码的竞品面板已提供“立即采集”按钮，**仅在 API 切到含 `refresh`/`runs` 路由的构建后才可用**（该构建已于 2026-10-30 部署，API 5080 PID 1660；见本页顶部状态）；通用派发入口 `POST /api/operations/runs` 对该模块明确返回 `400 useCompetitorEndpoint`。
- 当前停用的条目仍出现在列表里，但**今天这一列不展示任何日度指标**：即使今天早些时候采集到过快照，停用后今天返回 `status='disabled'` 且各指标为 `null`；更早的已保存日期照旧可读（那天确实在监控中采过）。读取过去日期时若该日有快照则 `status='available'`。

## 三层与权限

迁移：`database/migrations/0023_competitor_monitoring.sql`（需已应用 0016—0022，不由 API/采集自动执行；`ops.refresh_request.module_key` 与 `business_date` 已由 0016/0020/0022 提供，本迁移不改既有约束）。

| 层 | 对象 | 粒度与用途 |
|---|---|---|
| ops 配置 | `ops.competitor_monitor_configuration` | 项目＋站点＋ASIN 的一行当前关注项：`enabled`、显示顺序 `position`、时间戳；删除该行只影响当前名单 |
| raw | `raw.competitor_snapshot_response` | 每次主/备用尝试的完整业务 JSON、请求参数、provider/interface、scope、attempt、HTTP 状态与时间；写入即提交，先落库再解析 |
| core | `core.competitor_snapshot` | 响应＋ASIN 一条规范化快照：`business_date`（采集日）、`data_date`（源更新日）、`price`（`numeric`）、`price_basis`、`currency`、`coupon` 文本、`image_url`、`title`、`subcategory_ranks` jsonb、`source_updated_at`、`collected_at`；只追加，不清理 |
| mart | `mart.competitor_snapshot_daily` | 项目＋站点＋ASIN＋采集日一条：同日两源都有数据时卖家精灵优先，再按采集时间/响应 id 取最新 |
| 共享运行/用量 | `ops.refresh_request` / `ops.usage_ledger` | 每范围每日一次运行（`ux_competitor_monitor_daily_run` 唯一索引）＋专用 advisory lock（16977, 23）防重复付费；每次尝试一条用量 |

- API 用既有 `ConnectionStrings:OperationsConfig`（`yfn_ops_app`）只写关注名单，用 `Workbench`（`yfn_reader`）只读 `mart.competitor_snapshot_daily`；两者都没有 raw/core 权限。
- 青龙用 `yfn_collector` 读名单、建当日 `ops.refresh_request`、写 raw/core 与用量账本、收尾自己创建的那条运行。
- 凭证复用 `ops.service_credential` 的同一 provider 环中第一条 `active` 记录；只有 HTTP 明确 401/403 才把该凭证标记 `invalid`（对全部消费方生效），超时/网络错误不作废密钥，也不改其他模块适配器行为。
- 用量按供应商原生单位分账：卖家精灵 `request`、Sorftime `callConsumption`；成功按 1 记 `estimated`，失败或无法确定费用记 `unknown`（数量 NULL，绝不当 0），未发送记 `0`/`notCharged`，两种单位不合并。
- 配置删除没有级联：`core`/`raw` 表不引用关注名单，历史永不因停用/移除而消失。

## MCP 契约证据

- 卖家精灵：证据来自 `docs/mcp-catalog.md` 的 `sellersprite:asin_detail_with_coupon_trend` 字段表（`data.asin.*`、`couponTrends.*`）与既有 MCP 传输（`market_traffic.send`：`secret-key` 头、JSON/SSE 回应、脱敏）。宿主 MCP 的 `tools/list` JSON Schema 未公开，参数必填/类型按平台接口参考页，未做在线业务实测。
- Sorftime：证据来自用户提供的官方摘录 `softime/产品.txt` 的 `product_detail` 章节（`price` 为扣券价、`coupon` 正负语义、`sub_category` 位置数组与对象两种写法）。该摘录未做在线契约或业务响应实测。
- 若真实结构不符：运行报错（`INVALID_*` / `SELLERSPRITE_BUSINESS_ERROR` 等）并保留 raw，绝不伪造空成功。
- 图片/标题身份：本期只取**同一行快照**内的 `imageUrl`/`title`（卖家精灵优先 `imageUrl`、为空再用 `zoomImageUrl`），Sorftime 行 `imageUrl` 为 `null`。这样身份与展示日期不会错配；如后续需要“沿用最近一次已保存身份”，必须同时提供其来源日期字段后再启用。

## 本地 API

- `GET /api/operations/competitor-monitoring/config/{projectId}/{siteCode}`
  → `{config:{projectId:string,siteCode:string,items:[{asin:string,enabled:boolean}],updatedAt:string|null},businessDate:"YYYY-MM-DD",schedule:"10 9 * * *",timeZone:"Asia/Shanghai",lastRun:null|{requestId:string,state:string,errorCode:string|null,finishedAt:string|null,requestedAt:string|null}}`
- `PUT` 同路径，请求体 `{items:[{asin:string,enabled:boolean}]}` → `{config:{...}}`。列表即当前名单：缺席的 ASIN 移除关注配置；省略 `enabled` 按 `false` 处理（新增项不会在未明确同意时开始付费采集）。
- `GET /api/operations/competitor-monitoring/products?projectId=&siteCode=&date=YYYY-MM-DD`
  → `{projectId,siteCode,date,businessDate,items:[{asin,enabled,status:"available"|"disabled"|"noData",dataDate:string|null,imageUrl:string|null,title:string|null,price:string|null,priceBasis:"listed"|"afterCoupon"|null,currency:"GBP"|"EUR",coupon:string|null,subcategoryRanks:[{name:string,code:string|null,rank:number|null}],providerId:string|null,sourceUpdatedAt:string|null,collectedAt:string|null}]}`
  - `date` 为被读取的单日（默认业务日今天），`businessDate` 为今天的业务日。
  - `status`：`available` 仅当“所选日有快照 **且**（当前启用 **或** 所选日不是今天）”；否则当前停用 → `disabled`，当前启用 → `noData`。后两者所有日度指标都是 `null`（不是 0），也不会回填昨天的数据。规则在 `CompetitorMonitoringQueries.CardStatus` 里是一个纯函数。
  - `coupon`：`null`＝供应商未报告；`''`＝报告了但没有券，两者可区分。
  - `price` 为十进制字符串；`priceBasis` 明确是标价还是扣券价，前端不得再次减券。
- 参数错误 400（`invalidProject`/`invalidSite`/`invalidDate`/`invalidConfiguration`/`invalidBody`），范围不存在 404（`scopeNotFound`），迁移或权限缺失 503（`competitorMonitoringUnavailable`）。
- 每次读写都先解析真实范围（站点是 UK/DE/FR/IT/ES、项目存在、站点属于该项目且未被移除）。

## 启用步骤（2026-10-29 已执行，留作参考）

1. 先应用 `database/migrations/0023_competitor_monitoring.sql`，确认对象与 `yfn_ops_app`/`yfn_collector`/`yfn_reader` 权限。
2. 发布 `collectors/competitor_monitoring.py`、`collectors/yfn_competitor_monitoring.py`、`collectors/competitor_monitoring_runtime.example.json`；依赖既有 `market_traffic.py`（协议解包/脱敏/发送）、`tunnel.py`，不覆盖其他模块脚本。
3. 以 example 为模板在青龙同目录建 `competitor_monitoring_runtime.json`；`execution_enabled`、`scope_confirmed` 只有在正式部署确认后才改 `true`，本地模板保持 `false`。
4. 新建**单实例**青龙任务 `yfn_new/yfn_competitor_monitoring.py`，cron `10 9 * * *`、时区 Asia/Shanghai。专用本地隧道端口 **16977**（不与 16973/16974/16975/16976 冲突）；advisory lock 键 `(16977, 23)`。
5. 切换后端到含新路由的构建，前端加载新源码/产物；在设置里填 ASIN、逐项启用并保存后，下一次 09:10 才采集。
6. 若进程异常退出，下一次持有本模块独占锁的任务会把遗留 `pending/processing` 标 `failed`（`INTERRUPTED_RUN`），不自动补跑同日付费请求；已保存 raw 不删除。

## 已做验证与边界（本波）

- `python -B collectors/check_competitor_monitoring.py`：两段 `PASS`（exit 0），日志 `tmp/monitoring-implementation/competitor-python-check.log`。覆盖：请求参数/站点映射、卖家精灵标价＋券文本＋空图回退、源更新日期、Sorftime 扣券价与 `coupon` 展示文本矩阵（`-20`→`20%`、`-15.5`→`15.5%`、`5`→`EUR 5`/`GBP 5`、`0`→`''`、缺失→`null`，且扣券价不变）、位置数组与对象两种子类目写法、marketplace 一致/缺省/不匹配、`data:null`/`asin:null`/空详情/空对象都算空结果、“主成功与主空成功都不切源、业务失败/凭证被拒/网络失败/MCP 错误才用一次备用源”6 个场景、**每次供应商调用前重读关注名单**（主请求成功后目标被停用 → 不再调用备用源；目标在首次调用前已停用 → 零调用）、采集端程序异常 → 记录 `COLLECTOR_ERROR` 并抛出（不切备用源）、凭证投递（卖家精灵 `secret-key` 头且 URL 凭证为 `None`；Sorftime URL 编码密钥）。
- 后端 `dotnet build backend/Yfn.Workbench.Api.csproj --no-restore`：0 警告 / 0 错误，产物在 `tmp/monitoring-implementation/competitor-build`；日志 `tmp/monitoring-implementation/competitor-backend-build.log`。
- 共享目录：`OperationsCatalog` 中 `competitorMonitoring` 已由 `notImplemented` 改为 `implemented`，并新增两条消费关系 `sellersprite:asin_detail_with_coupon_trend`、`sorftime-legacy:product_detail`（不是 ABA/关键词排名接口）；`Top100ProviderCatalogSmoke.Check()` 的断言同步更新为“竞品消费者必须存在、且不得是 ABA/关键词接口或 xydc”。
- **未验证**：真实供应商业务响应与错误码、Sorftime 实际解析、09:10 定时触发、三层实际角色的写/读事务、青龙发布、浏览器交互与视觉验收、`Top100ProviderCatalogSmoke` 的实际运行（离线检查控制台本波未整体运行，只做了编译）。
- **未执行的可执行校验**：`CompetitorMonitoringQueries.CardStatus` 是纯函数但本波没有可用的 C# 离线运行入口（运行 `backend.tests` 等于跑整套离线检查控制台，本轮被排除），因此“停用当天的卡片规则”只有代码与文档，没有可执行断言；“跳过停用目标后继续采集其余 ASIN”的**范围级循环**同样只能代码审查（`run()` 需要 psycopg 与隧道），本轮只离线锁定到“单个目标不再发生付费调用”这一层。
- 本模块最初一轮（仅源码阶段）未部署、未执行迁移、未调用供应商；2026-10-29 的授权部署步骤见本页顶部状态与 [交接记录](./HANDOFF.md)。未使用浏览器、未 Git 暂存提交、未调用供应商。

## 立即采集（手动派发，2026-10-30 本地实现并同日部署；真实点击仍待用户）

同一采集文件的第二个不可变定义，只差一个开关：每日 `yfn_new/yfn_competitor_monitoring.py`（`10 9 * * *`）为全部启用名单建当日快照工作并采集；手动 `yfn_new/yfn_competitor_monitoring.py --manual` 只消费本项目＋站点已受理的 `channel=manual` 待办，绝不建定时工作、不读其他范围。两者共用同一执行锁 `(16977, 23)` 与同一隧道端口；手动入口在有界时间内等待锁（`MANUAL_LOCK_WAIT_SECONDS=180`，步长 3 秒），等不到则以 exit 1 报 `ALREADY_RUNNING`，已受理请求保持 `pending`，不会丢。

- `POST /api/operations/competitor-monitoring/refresh`，请求体 `{projectId,siteCode}`。
  - 固定拒绝顺序（全部在任何计费调用之前）：`noConfiguration`（名单为空）→ `noEnabledTargets`（无启用 ASIN）→ `credentialsMissing`（卖家精灵与 Sorftime 在共享密钥环中都没有 active 密钥）→ `activeRun`（该范围已有 pending/processing 运行，手动或每日；同时由 `ux_ops_refresh_request_open` 与派发时的唯一冲突兜底）。
  - 调度门禁：`notConfigured`/`timezoneUnverified`/`schedulerUnreachable`（按精确命令 `yfn_new/yfn_competitor_monitoring.py --manual` 发现**唯一**手动任务，并确认手动/每日两条命令都没有活动或未知实例；每日任务停用只记为警告，不阻止手动）。
  - 派发前把该手动任务的实例基线 id 写入请求行，然后**只派发一次**（`RunTaskAsync`）。派发后恰好出现一个新实例才绑定；0 个或多个都不自动重试，请求保持 `pending`。
  - 成功受理返回 `{projectId,siteCode,run:{...},warnings:[...]}`；请求 id 前缀 `cmq_`，`channel=manual`，`provider_id=sellersprite`，`interface_id` 取自 `OperationsCatalog.CompetitorProviders`。
- `GET /api/operations/competitor-monitoring/runs/{requestId}?projectId=&siteCode=`
  - 只读本地请求行并用既有调度证据窄核对：读绑定实例的日志中唯一的 `competitorMonitoring.complete`（`schemaVersion=1`、`capabilityKey`、`requestId`、`projectId`、`siteCode`、`timezone=Asia/Shanghai`、`state`、`progress`、`notes`）后，`completed` 记完成、其他状态按实际 `errorCode` 记失败。
  - 退出码非 0 → `competitorCollectionFailed`；日志无匹配记录/多条/时区不符 → `competitorNotVerified`（不宣称成功）。实例未结束或不可读 → 保持开放并发警告，不重试。
  - 只有“权威证明从未开始”（pending、无 started_at、无 instance_id、任务无实例或与已记录基线比对后无新实例）且超过 15 分钟，才按 `competitorNotStarted` 明确失败；该有界策略与关键词监控共用 `MonitoringManualRuns`。
- 采集端手动模式：先按 `request_id + channel='manual' + state='pending'` 原子领取（行数判定，不用 RETURNING），并把领取时的业务日与窗口写回请求行；再重读该范围已启用名单，空则不发任何付费调用并以 `NO_ENABLED_TARGETS` 结束。每个 ASIN 每次供应商调用前重读名单（已停用/移除则跳过并使运行记 `stopped`/`CONFIGURATION_CHANGED`）。**修复**：崩溃残留只按 `state='processing'` 记 `INTERRUPTED_RUN`，不再把待领取的 manual 请求一起失败。
- 前端竞品面板新增“立即采集”（确认弹层显示已启用 ASIN 数）。按钮在未加载/提交中/结果未知/有开放运行/名单为空/无启用 ASIN 时禁用并显示原因；启动无明确答复（超时、断网、无法解析的 2xx）只标记“结果未知”并重读状态，**不重发**。跟踪中的请求每 15 秒（仅页面可见时）只读一次状态，结束后重读卡片。

部署结果（2026-10-30，父代理按 1–4 分步执行；每步回执核对后才进入下一步）：

1. 已发布 `collectors/competitor_monitoring.py`（含 `--manual`）与 `collectors/yfn_competitor_monitoring.py`（`--manual` 转发），备份先于替换；只有这两个文件变化。
2. 已建**单实例**、创建后禁用的青龙手动任务 **124**，命令精确 `yfn_new/yfn_competitor_monitoring.py --manual`、`@once`；每日任务 122 命令/排程未变。
3. API 5080 已切到含 `refresh`/`runs` 路由的构建并重启（PID 1660），前端源码由 Vite 5174 直接提供（未重启）；该 API 依赖长驻后台宿主，不是服务、无自启。
4. 第 4 步的真实端到端验证（用户点击“立即采集”，会产生供应商计费调用）**仍待用户执行**；本轮只做只读核对，未派发任何运行。
