# Agent 会话 Token／上下文／缓存遥测契约

适用范围：`agent/` 子工程。实现唯一位置为 `agent/src/usage.mjs`（新），窄接入 `agent/src/sessions.mjs` 与 `agent/src/pi-runtime.mjs`；离线专项测试 `agent/tests/usage.test.mjs`。进度、启用与验收状态以 [唯一进度](./PROGRESS.md) 为准，本文只定义字段语义。

## 1. 接口位置

`GET /api/agent/sessions/:id`、`GET /api/agent/sessions`（列表）以及发送消息结束时已有的 `done` 帧 `session` 对象新增**可选**字段 `usage`；不新增接口、不新增流帧、不新增依赖。

```json
{
  "usage": {
    "version": 1,
    "cumulative": { "input": 200, "output": 30, "cacheRead": 80, "cacheWrite": null, "total": 230,
      "cacheHitRate": null, "recordedCalls": 2, "unavailableCalls": 1, "coverage": "recorded" },
    "lastTurn":   { "input": 100, "output": 10, "cacheRead": 50, "cacheWrite": null, "total": 110,
      "cacheHitRate": 0.5, "recordedCalls": 1, "unavailableCalls": 0, "coverage": "recorded" },
    "context": { "used": 1234, "limit": 32768, "remaining": 31534, "reserve": 6553, "available": 24981,
      "basis": "sdk-estimate", "modelId": "deepseek-chat", "channelId": "…", "measuredAt": "2026-11-08T04:00:00.000Z" }
  }
}
```

- `cumulative` 恒为对象；新会话/无记录时各 token 字段为 `null` 且计数为 0，**不伪造供应商 0**。
- `lastTurn` 可为 `null`：本轮未产生助手记录、或旧会话没有安全的本轮边界。
- `context` 可为 `null`：未测量、不可信或已失效。前端据此隐藏体积，不得回退到旧值。
- 字段名与类型是固定前后端契约，不要新增必填字段或改语义。

## 2. `Totals` 字段语义

| 字段 | 含义 |
|---|---|
| `input` | 全部 prompt tokens，**包含** `cacheRead`/`cacheWrite`。这是与 Pi 的关键差异：Pi `Usage.input` 已扣减缓存（`@earendil-works/pi-ai` `openai-completions` 的 `parseChunkUsage` 用 `prompt_tokens - cached_tokens - cache_write_tokens`），本处加回已知缓存量。 |
| `output` | 供应商返回的 output tokens（含思考 tokens，Pi 已含）。 |
| `cacheRead` | 仅累加**已知**缓存读 tokens（正数观测）。某次调用缓存读未知时不计入，因此该值可能是下界；完全无已知观测时为 `null`。 |
| `cacheWrite` | 同上，仅累加已知缓存写 tokens；当前三种协议通常报告 0（未知），故多为 `null`。 |
| `total` | `input + output`，缓存量已在 `input` 内，**不重复相加**。`input` 或 `output` 未知时为 `null`。 |
| `cacheHitRate` | `cacheRead / input` 的归一化分数（0..1）。仅当不存在 `unavailableCalls`、所有 `recordedCalls` 都报告了缓存读、分母 `input > 0`、结果在 0..1 内才给值，否则 `null`。任一助手调用缺 usage 或缓存读未知即视为覆盖不完整，不给偏差百分比。 |
| `recordedCalls` | 可用且非全零的合法 usage 助手记录数。 |
| `unavailableCalls` | 助手记录中 usage 缺失、全零或非法（负数/非数字）的数量。与 `recordedCalls` 互斥。 |
| `coverage` | 固定 `"recorded"`：表示"已记录调用的聚合"，不是供应商账单全量。 |

聚合口径：

- 只统计 `type: "message"` 且 `message.role === "assistant"` 的条目，按条目 `id` 去重（同一条目重复出现只算一次）。
- 每次调用先归一化：非法 usage 视为不可用；`input`/`output` 缺失即不可用；四个字段全 0 视为不可用（SDK 默认 0，不能当作"确实用了 0 token"）。
- 累计值只对已知量求和；某字段无任何已知观测为 `null`，不补 0。
- 出现错误或重试但 usage 含真实非零 token 的助手记录**计入**统计；但只要任意助手调用不可用，缓存读覆盖即不完整，`cacheHitRate` 为 `null`（token 求和仍按已知量保留）。

## 3. 缓存零值的不确定性（明确保留）

Pi SDK 在字段缺失时默认填 0，因此 `cacheRead: 0` / `cacheWrite: 0` 既可能是真实零命中/零写入，也可能是渠道未返回该字段。本项目**不做**原始 HTTP 响应截取，也不解析渠道私有字段来源，所以：

- 只有**正数**缓存字段被当作已知量；`0`、缺失一律记为未知。
- 代价：真实零命中也会显示为未知，`cacheRead`/`cacheWrite` 可能为 `null`；`cacheHitRate` 在缓存覆盖不完整时保持 `null`，宁缺不给出偏差百分比。
- 这是有意的保守口径，不是缺陷；后续若能在不改协议的前提下确认字段来源，需同时更新本文与测试。

## 4. `lastTurn` 边界

- 由 `agent/src/sessions.mjs` 在每轮结束时记录"本轮新增的助手条目 id"（`record.tokenUsage.lastTurnEntryIds`），覆盖本轮**全部**工具轮（一次工具循环里多个助手消息都算），按 id 去重，不会因为重复读取同一批 entries 而重复计数。
- 跟随旧条目重放（`entries` 传入下一轮）不改变已记录的边界：旧条目不计入新一轮 `lastTurn`。
- 旧会话没有该边界：`lastTurn` 恒为 `null`，除非存在安全已知边界；不猜测历史某轮。
- 失败轮次若已写入助手条目（如供应商报错但返回 usage）同样按新增 id 计入 `lastTurn`；若本轮没有任何新增助手条目，`lastTurn` 为 `null`。

## 5. `context` 语义

| 字段 | 含义 |
|---|---|
| `used` | 该轮结束后 `session.getContextUsage()` 的 SDK 估算值（在 `session.dispose()` 前读取）。 |
| `limit` | 测量时的上下文窗口（SDK 返回的 `contextWindow`，来源为配置的 `model.contextWindow`）。 |
| `reserve` | `compactionPolicy(model).reserveTokens`（既有压缩策略，非新阈值）。 |
| `remaining` | `max(0, limit - used)`。 |
| `available` | `max(0, limit - reserve - used)`。 |
| `basis` | 固定 `"sdk-estimate"`：SDK 估算，不是供应商账单或厂商 tokenizer 结果。 |
| `modelId` / `channelId` | 产生该测量时的渠道与模型。 |
| `measuredAt` | 测量时间（ISO 字符串）。 |

返回 `null` 的情形：

- 从未测量（新会话、旧会话）。
- SDK 因最近一次压缩后尚无助手响应而返回 `tokens: null` —— 此时不显示压缩前的旧体积。
- 会话选择切换了渠道或模型：`select()` 会清除快照；且读取时还会校验快照的 `channelId`/`modelId`。
- 配置的上下文窗口或压缩预留已变化：读取时用当前设置重算并校验 `limit`/`reserve`，不信任旧快照。

累计 usage 与 `context.used` 是不同概念：不要把累计 tokens 当作当前上下文占用，也不要反推。

## 6. 时序与刷新

- 每轮**完成或失败**后写入快照与 `lastTurn` 边界；`done` 帧携带的 `session` 即包含最新 `usage`。
- 流式过程中会话仍显示上一轮已记录的统计（不显示半轮/伪造增量）。
- 重新加载、列表、详情都从已保存的助手条目重算累计值，因此**不会因重载而膨胀**，也不发额外模型或业务请求。
- 列表接口可携带 `usage`，不额外读取证据或调用模型。

## 7. 持久化与旧会话

- `record.entries` 是累计值唯一来源；`record.tokenUsage` 只是内部快照（`lastTurnEntryIds`、`context`），不出现在会话视图里。
- 旧会话无需迁移：无 `tokenUsage` 时按加法口径解码已有条目，`lastTurn`/`context` 为 `null`；不请求网络、不改写历史。
- 旧条目缺 usage 时计入 `unavailableCalls`，不补 0。

## 8. 明确不包含

- 不统计压缩摘要、AI 起草（authoring）、连接测试（probe）等未作为助手条目持久化的调用；本遥测**不等于**供应商账单总额。
- 不显示金额：Pi 价格字段仍为占位 0，不据 0 声称免费或成本。
- 不发明 tokenizer、不推算账户配额或剩余额度。
- 缓存配置不变（`cacheRetention: 'none'`、`cacheWarming` 关闭）；本文只统计供应商已返回的缓存字段。

## 9. 离线验收样例（真实 Pi 语义：`input` 已扣减缓存）

| 场景 | 归一化结果 |
|---|---|
| `{input:70, output:20, cacheRead:30, cacheWrite:0}` | `input 100 / output 20 / total 120 / cacheRead 30 / cacheWrite null / hitRate 0.3` |
| 上一条 + `{input:50, output:10, cacheRead:50}` | `input 200 / output 30 / total 230 / cacheRead 80 / hitRate 0.4` |
| 叠加一次 missing/all-zero usage | 计数变为 `recordedCalls 2 / unavailableCalls 1`，`input 200 / output 30 / total 230 / cacheRead 80` 不变，但 `hitRate` 变 `null`（覆盖不完整） |
| 合法调用但 `cacheRead:0` | `input 10 / total 15 / cacheRead null / cacheWrite null / hitRate null` |
| 新会话 | `cumulative` 各 token 字段 `null`、计数 0；`lastTurn null`；`context null` |
| 同一批 entries 重读 | 累计值不变（按条目 id 去重） |
| 两个工具轮的同一轮 | `lastTurn.recordedCalls = 2` |
| 选择切换模型 | `context null` |
| 压缩后 SDK `tokens: null` | `context null`（不是旧体积） |

对应离线测试：`agent/tests/usage.test.mjs`（含真实 `runPi` 自定义 `fetch` 的 OpenAI 兼容离线响应，工具列表不变；会话假运行器保存与重载）。
