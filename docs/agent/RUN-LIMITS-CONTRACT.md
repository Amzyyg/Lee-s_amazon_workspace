# 运行限额契约（Agent 普通会话）

权威实现：`agent/src/settings.mjs`（存取与校验）、`agent/src/sessions.mjs`（发送时快照）、`agent/src/pi-runtime.mjs`（步数与整体时限）、`agent/src/workbench-tools.mjs` 与 `agent/src/business.mjs`（业务读取次数）；前端为`AgentRunLimits/useAgentRunLimits`及既有设置页/API解析。本文只描述接口与语义；源码/检查/启用边界统一见[Agent进度](./PROGRESS.md)。

## 接口

`GET/PUT /api/agent/settings` 在原有 `revision`／`channels`／`defaultSelection` 之外增加：

```json
"runLimits": { "maxBusinessReads": 60, "maxModelSteps": 32, "timeoutSeconds": 600 }
```

- 字段类型为整数或 `null`；`null` 表示**关闭该项应用级限制**。
- 范围：`maxBusinessReads` 1..10000、`maxModelSteps` 1..1000、`timeoutSeconds` 1..86400。
- 旧 `models.json` 没有 `runLimits` 时，读取按上述默认值生效；`GET` 始终返回完整规范化对象；**读取不写文件、不做迁移**。
- `PUT` 省略 `runLimits` 时保留当前生效值（不重置）；显式给出对象时三项必须齐全且合法，部分字段、`null` 对象、0／负数／小数／NaN／字符串／布尔／未知字段一律按既有 `invalidInput` 拒绝。
- 与渠道、默认模型共用同一 `revision`：过期 `revision` 仍返回 `settingsConflict`；Key 掩码、`hasKey`、空白保留、默认模型解析语义不变。保存成功后 `runLimits` 与渠道配置写入同一文件。

## 生效范围

- 普通会话每次发送在 `sessions.prepare()` 取一次快照，随该次 `send()` 传给工具和 `runPi`；运行中的改动不影响本轮，已存在会话在下一次发送时取新值。
- ASIN 会话的四个工具与工作台会话的 `workbench_catalog`/`workbench_query` 使用同一个 `maxBusinessReads` 快照。
- `workbench_catalog` 返回的 `maxReads` 是当前快照（`null` 表示不限）；`workbench_query` 返回的 `readsUsed` 递增，`readsRemaining` 在关闭限制时为 `null`，否则为非负整数。
- 连接测试固定 4 步／60 秒，AI 草稿生成固定 1 步／60 秒；两者都不读取普通会话限额。

## 计数与错误

- 业务读取：参数校验收紧在前（含 `parametersJson` 解析与每操作 schema），校验失败不消耗；通过校验后即使 HTTP 失败也消耗一次；`workbench_catalog` 与 ASIN 工具自身的参数错误不消耗。达到上限后在下一次实际请求前拒绝，错误码保持 `workbenchReadLimit` / `businessReadLimit`，消息给出当次有效次数。
- 模型步数：每次真实 provider 请求（包括超时重试、自动压缩与工具后续轮）均在发送前受上限约束；不把工具执行本身算作模型请求。达到上限返回 `stepLimit`，不会为重试绕过该限制。
- 整体时限：`timeoutSeconds * 1000` 在运行时换算为毫秒，作为整个消息运行的绝对截止时间，重试不延长；整体超时返回 `requestTimeout`。`null` 时不创建应用级整体或单次尝试计时器，也不把null/0传给SDK超时参数（SDK为2147483647ms）；供应商/Node自身的明确超时仍可能触发有限重试。
- 停止按钮和Pi自身取消信号同时传给模型尝试及退避等待，不重放已完成工具。原NDJSON messages连接断开仍取消；新增显式R2 runs断线只停止观察、明确Stop才取消，绝对截止从接受时持续、不因接回重置。准确新协议与启动中断核对见[只读基座接口](./READONLY-FOUNDATION-API.md)。

## 普通会话的模型超时重试

- 同一模型步骤：首次请求＋最多两次重试，等待2000/5000ms；渠道、模型和上下文不变。只启用一层重试，SDK其他重试仍关闭。
- 仅识别应用单次尝试计时器、传输层的`TimeoutError/APIConnectionTimeoutError/ConnectTimeoutError`、`ETIMEDOUT/ESOCKETTIMEDOUT/UND_ERR_CONNECT_TIMEOUT/UND_ERR_HEADERS_TIMEOUT/UND_ERR_BODY_TIMEOUT`及准确标识。只返回自由文本且没有可识别超时证据的供应商错误不自动重试。业务HTTP、401/403/404、用户取消、额度耗尽、总期限不重试。
- 有限总时限下，普通模型每次尝试为`max(1000, min(totalMs, floor((totalMs - 7000 - 3*250)/3)))`毫秒；如总时限不足仍以整体截止为准，可能没有机会重试。连接测试、Authoring及压缩不启用此重试，保留原单次请求时限，不被三等分。
- 新增NDJSON事件`{type:'retry',attempt:1|2,maxRetries:2,delayMs,reason:'requestTimeout',message,rollbackTextChars,rollbackThinkingChars}`，回退长度为失败尝试已输出的JS字符串code unit数。Sessions和前端只移除该次片段，不移除此前完成的模型步骤/工具证据；界面保留独立折叠片段并显示重试进度。终态以服务端真实错误/完成会话为准，取消或stepLimit不改写为“重试耗尽”。
- 不自动换源、不保证超时的上游没有计费；未返回usage不记作0费用，现有会话Token仍不是供应商完整账单。
- 行为离线检查：`agent/tests/retry.test.mjs`。当前检查与启用状态见[Agent进度](./PROGRESS.md)，配套前端与只读证据接口见[本轮交付](../feedback-20261109.md)。

## 仍然存在的上游边界

- `timeoutSeconds: null` 只关闭本应用的整体计时器与单次请求的 120 秒旧默认；Node 内置 fetch/undici 的连接与响应空闲超时、供应商服务端超时、单次业务请求 25／30／45 秒超时、2MiB 响应与 120KB／130KB 证据上限、62 项固定只读白名单都不受影响。
- 模型步数或业务读取次数为 `null` 不等于无限资源：仍受上述单次超时、证据上限与只读白名单约束。
- 本契约不新增工具、不改变经营范围锁定、不接入 MCP、不执行任何业务写入。

## 已实现测试（离线）

`agent/tests/run-limits.test.mjs`：旧配置默认值与只读不迁移、PUT 往返／掩码／冲突／省略保留／非法值拒绝、工作台与 ASIN 限额在请求 N+1 前拒绝且坏参数不计数、HTTP 失败计数、`null` 时超过 12 次成功并返回 `readsRemaining: null`、按次快照（运行中改配置不影响本轮）、真实 Pi 离线适配器下 10 次 provider 调用（含工具轮）、有限步数拒绝、有效超时、停止取消、probe/authoring 独立上限、GET/PUT 限额往返。仅离线合成数据与本机临时目录，未用真实模型或业务接口。
