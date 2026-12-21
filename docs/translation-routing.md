# 后台翻译：四主渠道均分与有限兜底

## 当前状态（2026-11-04 12:44 +08；硅基已恢复原千问，四主渠道保持）

青龙任务 **125** 的 `*/10 * * * *` 调度已恢复。硅基仅模型名恢复为 `Qwen/Qwen3.5-4B`，Key配置 `rev_6` 已同步；未修改worker源码、runtime、Key、基址、渠道顺序、启停、JEV或数据库结构，未重启API/Vite。

- **四家第一梯队（均参与初始分摊，顺序只用于兜底优先级，不是每词都从第一条开始）**：硅基流动 `Qwen/Qwen3.5-4B` → 讯飞 `spark-x2.6` → 老魔翻译 `翻译` → 腾讯 `hy-mt2-lite`。
- 硅基保留 `https://api.siliconflow.cn/v1` 与原Key。四家互为兜底；`routing.fallback=[]` 仅表示没有额外的“只作备用”配置，**并非取消失败接手**。将curl接口示例里的DeepSeek模型名当成更换要求属于误解，已按用户要求改回千问；原DeepSeek测试成功不证明千问超时已解决。
- 其他已保存翻译配置没有删除或停用，也没有被纳入这次后台主渠道/兜底清单。网页手工翻译仍沿用其既有候选遍历逻辑；本次仅调整翻译配置顺序，不宣称手工路径也改成均分。
- 12:44核对计数：26182有效词、25883已缓存、299待译且有历史失败记录、3461排除。最近账本仍是恢复前12:40的运行，不能用其DeepSeek成功计数证明恢复后的千问可用；历史译文和失败记录均保留。
- 恢复回执：[qwen-restored.json](../artifacts/2026-12/translation-routing/qwen-restored.json)；本地完整设置仅目标model字段变化、远端快照model及revision一致、四主路由/source/runtime哈希不变。12:44:11恢复任务125，rev_6 synced、schedule.enabled=true。此次无模型探测、无手工派发，**千问原先超时问题仍未验证是否消除**。

本说明取代旧文档中“后台每批仅一个渠道、失败绝不换渠道、所有启用配置均参与”的现行结论；旧模式仅在未配置 `runtime.routing` 时保留，用于受控回退。

## 1. 分配与兜底契约

1. 仍扫描现有来源、精确 trim 去重、排除空/ASIN-only/超长、先查缓存，并遵守已有词条冷却。没有修改原文身份或覆盖缓存。
2. 当前可用的四个主渠道按**词数近似均分**，例如1000词各250；余数及只有一两个词的小队列按十分钟时段轮换，不固定落到第一条配置。每个词在初始分配中只属于一家。
3. 各主渠道批次交错入队，最多4个worker；每个所选配置同一时刻最多1个请求，仍通过既有全局/host/共享Key并发许可。暂时不可用的主渠道不参与初始分配，份额分给其余可用主渠道；全部不可用则等待，不擅自加入其他模型。
4. 自己的批次成功则结束，不调用其他渠道。失败后先持久化安全诊断，再按“硅基→讯飞→老魔→腾讯”的顺序尝试其余未试过的主渠道；每批每配置至多一次、最多4家。不会把所有初始词先串行送到硅基。
5. 单条配置出现供应商失败后，本轮立即跳过后续该配置请求，并把暂停到期时间写入运行账本；同一配置版本下后续轮次会跳过该配置 **3600 秒**。空跑复制的暂停信息不会延长暂停时间；配置版本变更后旧暂停记录不沿用。
6. 全轮正常预算：50 词/批、最多 120 个初始批次、最多 **120 次渠道尝试（包括兜底）**、480 秒请求调度预算；每次请求最多 45 秒。数据库收尾及线程 join 仍需完成，不能把 480 秒描述为进程必定退出的硬上限。
7. 每次兜底前仍在同一精确词 advisory lock 下重查缓存、重读同步版本和当前 Key。Key 删除/停用/修改或版本变化立即停发；写库结果不确定、失败记录无法落库、worker 异常，不得当作供应商失败继续付费兜底。
8. 本轮兜底链结束仍未译出的已尝试词，才增加一次失败次数和 `attempts×1h`（最长24h）冷却，不是每失败一家就增加一次。已被其他主渠道补上的词不记本轮最终失败；历史失败行不删除，由缓存精确交集排除。
9. **计费边界**：超时不代表上游未处理，格式错误也可能已计费。跨渠道补译是在用户本次授权下的有界额外尝试，不承诺零重复计费、零费用或一定成功。

## 2. 失败记录与计数

不新增表；复用 `ops.translation_automation_run.channels` JSONB。路由状态按明确配置 ID 记录，包含：

| 字段 | 含义 |
|---|---|
| `credentialId` / `revision` / `channel` / `model` / `role` | 实际配置身份、版本、渠道、模型、主/备用角色 |
| `assigned` | 本轮初始分配的词数，不含接手别人的词 |
| `requests` | 渠道尝试次数，含在 HTTP 发出前即失败的尝试；不是账单计费次数 |
| `translated` | 已持久化并回读确认的成功词数 |
| `failed` | 该渠道失败词次；同一词在多个渠道失败可累计多次 |
| `fallbackTranslated` | 接手其他渠道或作为备用完成的词数 |
| `exhausted` | 该条作为最后失败渠道时记账的最终未完成词数 |
| `errorCode` / `failures[]` | 安全错误码与失败时间、词数、耗时、是否兜底 |
| `circuitUntil` | 该配置暂时退出分配的到期时间 |
| `workerErrors` | 存储/执行或版本停止错误（存在时），不能误判为上游错误 |

供应商诊断细分：`phase`（resolve/request/response_headers/response_body/mapping）、实际 `httpStatus`、异常类型（不含异常消息）、格式 `reason`（如 `CONTENT_JSON`、`ID_MISSING`、`ID_MISMATCH`、`TRANSLATION_INVALID`）。不存 Key、URL、原始词或完整供应商响应。

根级 `run.failed` 是 `exhausted` 合计，**不再等于渠道 `failed` 词次之和**。根级 `run.translated` 是实际成功词数。所有词已缓存且没有 worker/版本停止错误时，可 `completed`，早先已被兜底恢复的供应商失败仍留在 `channels.failures`，不抹去证据。

既有 API 的 `lastRun.channels` 仍返回原先字段，新增细分信息暂存账本，可使用下面只读命令查看；本次没有新增前端展示。总体 `counts.failed` 仍为“待译且有失败记录”的子集，不是渠道失败词次。

收尾时间改用 PostgreSQL `clock_timestamp()`，避免事务开始时间造成 45 秒请求看似亚秒结束。

## 3. 实际验证与边界

### 历史误换模型后的DeepSeek单次测试（不是千问可用性证明）

2026-11-04 11:01:50 +08，部署环境通过原 transport、原 Key，仅在内存替换新模型和用户指定基址，**1 次请求、3 个合成英文词、无重试、无写缓存**：

- HTTP **200**，**1.438 秒**，完整映射通过。
- `portable fan` → 便携风扇；`garden hose` → 花园水管；`coffee cup` → 咖啡杯。
- 费用 unknown。证明该次新模型翻译成功，不证明长期稳定性，也不证明旧 Qwen 超时根因已经定位。
- 回执：[siliconflow-v4-probe.json](../artifacts/2026-12/translation-routing/siliconflow-v4-probe.json)。

### 离线检查

在青龙现有 Python 的独立临时目录执行，未加载真实配置、未连接数据库或供应商：

- 原 `check_translation_automation.py`：**113 项通过**。
- 新 `check_translation_routing.py`：**69项通过**（初版61项＋四主渠道8项），覆盖均分/余数轮换、四家首轮参与、每家250词、兜底顺序、同Key去重、缓存重查、渠道暂停跨轮次保持、并发预算、版本/Key变化、失败先落库、写库不确定停发及安全错误细分。
- 最终回执：[offline-passed.json](../artifacts/2026-12/translation-routing/offline-passed.json)。无 .NET/前端改动，未重跑无关构建。

### 初版部署与线上有界运行（三主一备历史，已被下方四主更正取代）

- 源码白名单两文件：`translation_automation.py` SHA-256 `fe9260e8…8e51f7`，`translation_routing.py` `e9134c5e…17fb74`；另仅增量更新实际 `translation_automation_runtime.json`，原私有连接字段保持。
- 旧文件备份于远端 `/ql/data/yfn-new-private/backups/translation-routing/release-mltygye3`，不把私有文件复制到仓库。
- 先暂停任务并确认 active=0；保存模型/排序后 `rev_4` synced；发布后语法、导入、源码哈希和 runtime 回读通过。
- 有界实例 **18065**，2026-11-04 11:19:43→11:19:47 +08，exit 0。账本 `tranrun_110fd55cff4f488daed4e95f75e6bbbe` 正确加载三主一备和 rev_4；**所有待译词仍在冷却，assigned/requests/translated/failed 均 0，partial**。仅证明新路由的真实加载/账本路径，不是实际失败批次兜底验收。
- 11:21:33 恢复 50/120/480 正常预算与全轮 120 次请求上限；11:21:54 恢复任务 125 cron，`isDisabled=0`、`schedule.enabled=true`、reason null、rev_4 synced。
- **尚未证明**：恢复后的下一次正常调度成功补译、真实失败批次被备用恢复、剩余 410 词全量完成。没有清除旧冷却，没有额外全量派发，没有浏览器/供应商费用或长时间稳定性验收。

### 四主渠道更正（11:36 +08）

- 用户明确硅基、讯飞、老魔、腾讯必须同属第一梯队。只将主渠道/worker上限由3调到4、补8项定向检查；每批4次、全轮120次、50词/120批/480秒及冷却规则不变。
- 按02暂停后，依次09排序、10发布、11恢复；`rev_5` synced，Key/模型/启停及JEV不变。仅更新 `translation_routing.py` 与实际runtime中的primary/fallback，未重放初版发布或canary。
- 当前routing源码SHA-256 `45eef837…fcb75a`，runtime `04116c5a…be7c11`；服务器读回、导入及纯分配实测四家各250词通过，**没有调用供应商**。旧两文件备份在远端private `backups/translation-routing/four-primary-glakv5in`。
- 11:36:52恢复任务125，isDisabled0、active0、rev_5 synced；当前计数见顶部。本次不额外派发，四家实际付费调用与失败接手仍待自然定时运行，不将纯分配检查称为真实翻译验收。
- 新回执：`four-primary-{order,install,resume}-latest.json`、`four-primary-installed.json`；初版回执保留历史，不再作为当前角色配置。

## 4. 文件与运维入口

- 核心：`collectors/translation_automation.py` → `collectors/translation_routing.py`（显式 runtime.routing 才启用）；检查 `collectors/check_translation_routing.py`。
- 分步发布脚本：`deploy/local/translation-routing/four-primary.cjs` 为本次更正；原 `{offline,common,control,publish}.cjs` 保留初版步骤/公共能力，不能盲目重放configure/publish覆盖现行角色。步骤见[发布顺序](./release/translation-routing/00-order.txt)。
- 回执目录：`tmp/translation-routing/`；现行四主配置以 `four-primary-installed.json`、`four-primary-resume-latest.json` 为准；原published/promoted/configure/canary/resume回执为初版历史。带时间后缀回执保留，不覆盖历史失败证据。

只读复核（执行前提供对应本地 TXT，禁止把 status 换成 canary 重发）：

```powershell
node .\deploy\local\translation-routing\control.cjs status
```

后续若要改变参与渠道，请同时明确后台 routing 的配置 ID 清单；仅在设置页新增一个 Key 不代表它自动加入这套主/备用路由。停用或删除现有选中 Key 会被当前快照校验立即尊重。
