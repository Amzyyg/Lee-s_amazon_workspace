# 搜索词翻译自动化（已启用：四主渠道均分与有限兜底）

> **当前（2026-11-04 12:44 +08）：硅基已恢复原千问 Qwen/Qwen3.5-4B，和讯飞spark-x2.6、老魔翻译、腾讯hy-mt2-lite共同作为第一梯队。** 四家均分/相互兜底保持；此次仅恢复误换的model，Key及其他设置不变，远端Qwen/rev_6同步和路由哈希验证通过，任务125已恢复 */10。无额外模型调用，原千问超时是否消除未验证，不能沿用DeepSeek历史测试当成功证据。现行契约见[四主渠道路由](./translation-routing.md)。
>
> 下方2026-11-01现场与未配置runtime.routing的单lane、不回退逻辑均为历史记录，已被上方现行路由取代；旧源码交付“未迁移/未启用”限制不再代表当前状态。

> **历史现场（2026-11-01 00:29 +08）：第二轮已结束，全量回填仍未完成，实际完成未证明。** 本条曾取代下方 46 缓存/111 检查/
> `3f4fc0dc…e59b2` 的现场数字。实测 API 19828 `GET /api/translations/automation` HTTP 200（5174 同源代理）：25040 有效/
> 2946 缓存/22094 待译/3310 失败/排除 3292，失败是待译子集。Key `rev_2` 应用 11 条，任务 125 `*/10 * * * *` 启用（reason null）。
> 首次全量账本 11912 finished；第二次 11927（SCHEDULED）2026-10-31T16:20:00Z→16:28:01Z、exit 0、1700 译/1500 失败、partial；
> 实际缓存按供应商/模型：老魔翻译/翻译 1050、腾讯 hy-mt2-lite 596、hy-mt2-plus 700、hy 3150、讯飞 spark-x2.6 450。
> 队列缺陷（批次按 lane 的 FIFO 分组）已改为轮转交错、不再首个 lane 独占；113 项离线检查（含新增 2 项断言）通过，最终
> SHA-256 `de408340…d013d` 于 16:28:46Z 发布（1 个文件/已备份/root 644）；13 暂停测试未 kill、让第二轮自然跑完，16:28:59Z 恢复
> （isDisabled 0、active 0），**00:30 tick 才消费最终队列，尚未实测**。仍未解决：全量回填未完成、供应商 45s 超时与
> MALFORMED 响应；未用浏览器、Key 真实删除/CRUD 未实测；12 全局/4 host/2 同 Key 仅源码+离线证据。账本 started/finished 为
> 事务内 `now()`，可能低估耗时，不宣称亚秒级。证据 `tmp/translation-automation/`，其中 `09-read-result.json` 取于 16:28:28，
> 早于最新发布与恢复。
>
> 状态：**已启用，全量回填进行中（2026-11-01 00:11 +08）。** 0027 迁移已实际执行并通过真实角色回滚探针
> （`tmp/translation-automation/03-migrate.json`，`core.schema_version` 仍 3）；worker 修正版已发布，源码与远端 SHA-256 均为
> `3f4fc0dcb95abb09f6dcd3a61211bbbbf93ccb4647a22748e04e577f4f8e59b2`（`11-parallel-publish.json`，改前备份保留），发布前离线检查
> 111 项通过（`02-offline-check.json`）。青龙任务 125 已启用、cron `*/10 * * * *`、单实例，runtime 50 词/批、120 批、480 秒，
> 手工派发已提交、最新账本 running（`10-enable.json`）。Key 快照 `rev_2` 已同步 11 条、逐条精确匹配、远端 0600
> （`07-sync.json`、`09-read-result.json`），计数 25040 有效/46 缓存/24994 待译/10 失败/排除 3292。
>
> **实际全量完成未证明**：最新账本仍 running；`09-read-result.json` 是源码交付前有界运行的只读快照（partial，5 译/10 失败），
> 不是最终验收。供应商实测（`12-provider-diagnose.json`，各 1 次单请求）：讯飞 `spark-x2.6` HTTP 200/8.577s 成功；硅基流动
> `Qwen/Qwen3.5-4B` 在 response_headers 阶段 45.069s `TimeoutError`，**不是 Key 无效**（无 401/403），其接口文档 502 未修复。
> 失败 lane 只暂停本轮、词条冷却 24h，精确缓存防重复计费；12 全局/4 单 host/2 同 Key 上限仍只有代码与离线证据。已启用配置
> 均获调度资格，不保证各供应商成功；同步后定时运行不需要本地 PC，网页 UI 仍需本地 API。
>
> 说明：§8/§9 及 §5 中“未执行/未发布/未启用”等表述是源码交付当时的历史快照，状态已由本节取代，保留作证据记录。

## 1. 范围与目标

用户已批准：把现有数据库里全部广告搜索词/关键词文本翻译为 zh-CN，并由青龙每 10 分钟自动处理新增或后续投影出的词，
不依赖本地 PCs 开机；多渠道路径并行处理**不同的**批次（不重复计费），保留人工翻译与既有缓存。Key 的增删改、
启停、排序仍在网页完成，并把**仅翻译**的配置自动同步到青龙，JEV 永不参与同步。

边界（必须保持）：

- 只读 `mart.reporting_ad_daily` 的全部日期/全部范围；不写任何指标或来源表，不解析、不翻译表达式 JSON。
- 词条身份＝精确 trim 后的原文：保留大小写、词序、标点；不折叠、不做广告同词合并键。
- 已缓存词永不重新翻译、永不改写（`ops.search_term_translation` 仅 INSERT，`ON CONFLICT DO NOTHING`）。
- 手工「翻译本页」接口与 lookup 语义保持兼容（`/api/translations/lookup`、`/api/translations/translate`）。
- `core.schema_version` 保持 3；不修改任何既有迁移。

既有基线（父代理只读预检 `tmp/translation-automation/01-preflight.cjs` 实测）：25040 个有效去重词、41 个已缓存、
24999 个缺失；3292 个 B0 ASIN-only 被排除；69 天（2026-08-24…2026-10-31）、13 个市场、1 个账户；无超过 500 字符的
有效词。**这些数字是本次设计的基线，未在本轮重新采集。**

## 2. 数据模型（新迁移 `database/migrations/0027_translation_automation.sql`，未执行）

| 对象 | 用途 |
|---|---|
| `ops.translation_automation`（单行） | 非密版本闸门：`enabled`、`desired_revision`、`applied_revision`、`sync_state`、`key_count`、`last_synced_at`、`error_code` |
| `ops.translation_automation_revision_seq` | 单调版本号来源（`rev_<n>`） |
| `ops.translation_automation_run` | 每次 worker 运行一行：状态、翻译/失败计数、按渠道计数（JSON），不含原文、响应或凭据 |
| `ops.translation_automation_attempt` | 失败词的持久有界重试记录（`attempts`、`failed_at`、`error_code`） |

权限：`yfn_ops_app` 对闸门 `SELECT, UPDATE`，对 run/attempt 只 `SELECT`，并拿到版本序列 USAGE；`yfn_collector` 对闸门
只 `SELECT`，对缓存 `SELECT, INSERT`，对 attempt/run `SELECT, INSERT, UPDATE`；`yfn_reader` 不新增任何读/写。
缓存表任何角色都没有 UPDATE/DELETE。

## 3. 就绪语义（唯一的放行条件）

```
enabled AND sync_state='synced' AND desired_revision IS NOT NULL AND applied_revision = desired_revision
```

顺序是设计的关键：**先**把 `desired_revision` 提升为 `pending`（本机私有设置文件尚未改变），**再**保存私有文件，
**最后**用固定传输推送精确快照，只有收到 revision+count 完全一致的 ack 才 `applied = desired`。任一步失败都停在
`pending`/`failed`，远端 worker 因版本不一致而暂停，绝不会用旧 Key 继续计费。

## 4. 网页端契约（后端已实现；前端契约冻结由前端代理负责）

| 方法与路径 | 行为 |
|---|---|
| `GET /api/translations/automation` | `{enabled, intervalMinutes:10, sync:{state,desiredRevision,appliedRevision,lastSyncedAt,errorCode}, counts:{total,cached,pending,failed,excluded}, lastRun, schedule:{configured,enabled,cron,reason}}`。只读：不调用模型、不同步、不派发。schema/连接缺失或来源不可读时 503，绝不编造 0。 |
| `POST /api/model-settings/sync`（body `{}`） | 提升新版本并推送当前已保存配置；成功 200 `{synced:true, sync}`；失败非 2xx 安全原因（`{code,reason,synced:false}`），本地保存不变，GET 为权威状态。未启用时 503 `translationAutomationNotConfigured`。 |
| `POST /api/translations/automation/run`（body `{}`） | 派发**既有**固定映射任务；`{accepted,alreadyRunning,requestId}`。同一固定任务已有未结束实例时 `accepted:false, alreadyRunning:true`。未启用 409；派发结果不明 503 且不重试。 |
| 既有 Key CRUD/排序 | 响应字段不变。`TranslationAutomation:Enabled=false`（默认）时完全本地保存、状态 `notConfigured`；为 true 时翻译组变更先过闸门再保存再同步，JEV 变更永不同步、永不动闸门。 |

`counts` 计算：来源为 reader 连接上 `mart.reporting_ad_daily` 的 `search_term`（`search_keyword`、`search_target`）与
`keyword_text`（`keyword`、`search_keyword`）并集，按 PostgreSQL `btrim`（ASCII 空白 + VT + NBSP/EN/EM/全角空格）后去重；
排除空串、`^B0[0-9A-Za-z]{8}$` ASIN-only 与长度 > 500（PostgreSQL 字符数）。cached 为与缓存表的精确交集，failed 为
“仍未缓存且有失败记录”的子集，pending = total − cached（含 failed），excluded 为被排除数。
`lastRun` 直接读 worker 账本；`schedule` 来自**实时**青龙任务映射（命令、cron 与运行时时区 `Asia/Shanghai` 都必须核对）。
`schedule.enabled` 只反映 cron 的 `isDisabled` 标志：任务正在运行/排队（status 0/3）时仍为 `true`，只在 `reason` 中说明忙碌；
时区不符、cron 不符或任务缺失时 `enabled=false`。

## 5. 同步传输（固定链路，密钥只走 stdin）

```
.NET NodeTranslationSyncTransport
  → node deploy/translation-sync.cjs          (stdin: {revision,targetLanguage,configPath,keys})
    → <sshExecutable> -F /dev/null -o StrictHostKeyChecking=yes -o HostKeyAlgorithms=ssh-ed25519
            -o UserKnownHostsFile=<known_hosts> -o GlobalKnownHostsFile=/dev/null …（可选 askpass / -i）
      → sudo -n docker exec -i yfn-qinglong
          /ql/data/yfn-new-private/venv/bin/python /ql/data/scripts/yfn_new/translation_sync.py
        → /ql/data/yfn-new-private/translation-keys.json（0600，原子替换并回读校验）
```

- 快照含全部**翻译组**条目（含停用、按保存顺序）与密钥；JEV 条目从不进入快照。删除最后一个 Key 会同步**空列表**，
  让远端立即无 Key 可用，而不是留着旧 Key。
- 只用 `docker exec -i` + stdin 传递 JSON，远端命令是固定 argv 字符串；任何密钥都不出现在 argv、环境变量、日志、回执或
  stdout。helper 的 stdout 只有 `{"revision":"rev_N","count":N}`；`deploy/translation-sync.cjs` 校验 revision 与 count
  完全一致才回给 .NET。
- `sshExecutable`（非密）显式指定 ssh：win32 默认 `C:/Program Files/Git/usr/bin/ssh.exe`（实测主机使用的是 Git 的 ssh，
  Windows 系统 ssh 无法执行现有 askpass `.sh`），其他平台默认 `ssh`；不再依赖 PATH。Git/MSYS ssh 下 `knownHostsFile`、
  `askpass`、`identityFile` 的 Windows 路径统一转换为 `/c/...` 形式（选项与 `SSH_ASKPASS` 环境变量一致）。
- 取消与超时：自己的超时映射为固定 `syncTimeout`；**调用方取消**也会先杀掉整个进程树并排空 stdout/stderr，再把取消向上传播，
  因此旧的 ssh/helper 不可能在新快照之后继续写固定文件。只有全部清理完成后才返回固定错误码。
- helper 端用 `flock` 串行化同一固定文件的写入；数值 revision 更小的一律拒绝（`REVISION_STALE`），同一 revision 必须与已装
  快照逐字段完全一致（`REVISION_CONFLICT`），写入后按**完整快照**回读校验（不只是 id/count）；文件仍为 0600 原子替换。
- 无重定向、无降级、无重试：ssh/helper 任何异常都变成固定错误码，落库为 `failed`，worker 保持暂停。
- 非密连接文件（激活时由运维填写，路径可通过 `TranslationAutomation:SyncConfigPath` 覆盖）：
  `{host, port, user, sshExecutable?, knownHostsFile, askpass?, identityFile?, container, python, helper, timeoutSeconds}`。
  **本轮未创建该文件、未读取任何既有密钥、未执行任何 SSH。**

## 6. 后台 worker（`collectors/yfn_translation.py` → `collectors/translation_automation.py`）

固定命令 `yfn_new/yfn_translation.py`，固定 cron `*/10 * * * *`；手工端点派发的是同一条命令，因此二者都是
“全量缺失一次扫描”，靠 worker 自己的运行锁避免重复。

一次运行的顺序：

1. `pg_try_advisory_lock(16978, 27)` 单实例运行锁；取不到打印 `ALREADY_RUNNING` 并以 0 退出（不排队、不重试）。拿到锁后先把
   之前崩溃/被杀而遗留的 `running` 账本行按锁证据标为 `failed`（`finished_at=now()`），不让它永远停在进行中。
2. 读闸门：不 ready 就打印 `paused` 退出，**不发送任何请求**；再读快照文件，revision 必须等于 desired，否则 `SNAPSHOT_NOT_CURRENT` 暂停。
3. 扫描全部来源词 → 精确 trim 去重 → 排除空/ASIN-only（`^B0[0-9A-Za-z]{8}$`，大小写不敏感）/超长 → 去掉已缓存 →
   应用持久冷却（`attempts*1h`，上限 24h）。
4. 运行时受控的有界预算（部署时写在 `translation_automation_runtime.json`，不改源码）：`batch_size` 1–50（默认 50）、
   `max_batch_chars` 100–10000（默认 10000）、`max_batches_per_run` 1–120（默认 120）、`max_run_seconds` 30–480（默认 480）；
   缺省用默认值，越界直接 `INVALID_RUNTIME_LIMIT` 拒绝。首次验证用 `batch_size=5` + `max_batches_per_run=3`：3 批 × 5 词，
   三个 host 各拿一批（共 15 词）。批次按**执行通道（lane）**分配：每个唯一「端点 host + 模型 + secret 凭据」组合是一条 lane，
   按保存优先级排序但**跨供应商交错**（每个 host 的第一条 lane 先占第一个批次窗口），完全相同的三元组合并为一条 lane
   （同一凭据不为同一批重复计费）；所有已启用配置在每一轮都参与，不按 host 数量截断。进程内信号量限定并发：全局至多
   **12** 个在途请求、单个 host 至多 **4** 个、同一 host 内同一 secret 至多 **2** 个（同一 Key 复用于多模型共享该限速，
   不假设独立额度）；批次轮转分配，**每个词只进入一个批次**。
5. 每批：与手工路径相同的 `hashtextextended('ops.search_term_translation:'||term)` 非阻塞词级锁 → 锁下**一次**取回该批
   已缓存词并过滤 → 仅对仍缺失且自己持锁的词发一次请求 → 严格校验 id→译文映射 → 落库并回读确认 → 释放锁。
6. **每一次 provider 尝试之前**（先取得并发许可、等待之后仍然）立即重新读闸门与快照文件，并按 id 取**当前**快照条目；
   Key 被删除、停用或字段变化就停止全部发送。一条 lane 只有一个凭据，某个 lane 失败只暂停该 lane，不影响其它 lane；
   闸门或 revision 变化则整体停止。
7. 终止判定基于**实测**：收尾重新读实际缓存（同一来源词集合），`remaining` = 全部仍未缓存的有效词（含冷却、失败、抢锁跳过）；
   `completed` 仅在 `remaining==0` 且无渠道错误/停止标志时成立；`failed` 仅在本次 0 翻译但有失败尝试时成立；其余为 `partial`。
   不写假的 0。
8. 收尾写 `ops.translation_automation_run`：状态、translated、failed，以及按**实际渠道/模型**合并的计数与错误码；同一渠道的
   多个模型各占一条，不再把混用的模型写成 `model=null` 的猜测值。账本与回执不含密钥、URL 或原文。

失败处理：某条 lane 失败只暂停该 lane 的本次运行，其它 lane 继续；对应词写入 attempt 冷却，不再逐批重烧。
`HTTP_STATUS`/`MALFORMED` 等上游明确拒绝**不会**换 Key 重发同一批（不做跨 lane 轮转/回退）；传输/超时等未知结果**不重发**，
直接写入冷却并结束该 lane 的工作。

有界性与线程真相：每次 provider 调用有整体墙钟截止（上限 45 秒，DNS 解析也受同一预算约束，socket 连接/读写共用该截止）；
worker 线程数 = min(本轮有任务的 lane 数, **12**)，每个线程一个受限数据库连接（`connect_timeout=15s`、`statement_timeout=30s`），
线程从同一个任务队列取 (lane, batch)，因此不存在“先等第一条 lane 跑完”的串行等待。所有 worker 线程都是非守护线程，
收尾**全部 join 完成后**才关闭隧道并写最终账本，因此不存在“隧道已关、线程仍在跑、账本永远 running”的孤儿。
唯一保留的守护线程是一次有界的 DNS 解析辅助线程，它不接触数据库、账本或隧道。

provider 调用只用标准库（`http.client` + `ssl`）：仅 https、无 userinfo/query/fragment、DNS 结果必须全部为公网地址、
连接到已校验的 IP 但 TLS SNI/证书仍按原 host 校验、无代理、不跟随重定向、响应 ≤1MB；请求体只含 `model`/`messages`/
`stream=false`，只消费 `choices[0].message.content`。

## 7. 人工与后台的并发协调

两条路径对同一个精确词使用同一命名空间的 PostgreSQL 会话级 advisory lock，非阻塞、按序获取（不可能死锁）。
人工路径拿不到某个词的锁时，该项返回 `status:"failed", errorCode:"translationInProgress"`，不会伪装成 missing 或
success；拿到锁后**在锁内重读缓存**，只有真正缺失词才调用模型，并在持锁期间落库后再返回。没有配置连接的环境仍保留
原有进程内行为（锁为可选依赖）。

## 8. 本轮实际检查（离线）

```powershell
private\tools\dotnet\dotnet.exe build backend.tests\Yfn.Workbench.Checks.csproj -c Release --no-restore -o <scratch>\build-release
private\tools\dotnet\dotnet.exe <scratch>\build-release\Yfn.Workbench.Checks.dll --only translation-automation
private\tools\dotnet\dotnet.exe <scratch>\build-release\Yfn.Workbench.Checks.dll --only model-translation
node --check deploy\translation-sync.cjs
```

结果（本轮修复后）：`dotnet build` Release `--no-restore` 0 警告 0 错误；`translation-automation` **49 项**通过（原 43，新增
revision 单行更新回归与“运行中仍 enabled / 时区不符拒绝”）；`model-translation` **102 项**通过（既有契约未回归）；
`node --check deploy\translation-sync.cjs` 退出 0。
Python 检查脚本 `collectors/check_translation_automation.py` **本机未运行**：本机没有可用 Python 解释器（只有 WindowsApps
存根），且本任务不允许安装或远程执行。脚本现已覆盖 lane 规划（按 host+模型+secret 唯一、跨供应商交错、重复三元组合并、
停用排除）、12/4/2 在途上限、等待许可后才读闸门、失败 lane 不影响其它 lane、未知结果不重发、每批只取一次缓存，
以及 temp 目录下的 helper 原子写/旧 revision/同 revision 冲突/完整快照校验检查；由
`node .\tmp\translation-automation\02-offline-check.cjs` 在青龙容器临时目录里以 `-B` 离线执行（不连库、不调用 provider）。

## 9. 未完成 / 未验证（不得声称）

- 0027 迁移未执行；role 回滚验证脚本已备（`tmp/translation-automation/02-*.sql`），需父代理在允许时执行。
- 0027 仍只授权 `yfn_ops_app` 对闸门 `SELECT, UPDATE`；API 提升版本只 `UPDATE ... WHERE singleton`（影响行数必须为 1，否则
  报“闸门行缺失”），不再依赖任何 INSERT 授权；role 回滚形状验证仍未执行。
- 首次验证参数（`batch_size=5`、`max_batches_per_run=3`，即 15 词/3 host）已写在远端 runtime，并据此发起过一次有界运行
  （青龙实例 11875）；其结果只能以 08/09 回执为准，本文不声称已完成。
- worker/helper/transport 已通过 04/07 步骤发布并同步到 `rev_2`（11 个配置、3 个端点 host）。**本轮并行修正的源码尚未发布**：
  远端仍是“按 host 分组、每 host 至多 1 个在途请求、最多 4 个 host”的旧实现；发布脚本为
  `tmp/translation-automation/11-parallel-publish.cjs`，必须在 `02-offline-check.json` 成功且其源码哈希与新文件一致、
  青龙任务仍停用且无运行中实例、旧有界运行已结束后才执行，且只更新远端 `translation_automation.py` 一个文件。
- 本轮 12 / 4 / 2 的并发上限（全局 / 单 host / 单 host 内同一 secret）只在假 provider 的离线检查中断言，未在服务器实测，
  真实供应商的限速与费用仍未知（unknown，不记 0），翻译质量未验收。
- 前端页面已实现；本轮只修正运行回执渠道列表的 `v-for` key 冲突（同一渠道多个模型）与并发说明文案，未做整站构建。
- 真实 SSH 链路、helper 写盘、跨进程锁与并发上限只经过离线/代码级检查，未在服务器验证。
- 关闭本地 `TranslationAutomation:Enabled` 不会停止远端 worker（闸门仍在库中保持 synced）；要真正停止需停用青龙任务。
  该限制在激活前必须告知使用者。
