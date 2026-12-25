# 选品 Agent 契约（①类目市场调研、②指定产品调研）

「Agent 经营台」内的 `/agent/console/category`、`/agent/console/product` 分别承接旧地址 `/agent/category-research`、`/agent/product-research`。两者的条件、历史、报告独立。默认只用英国站已有数据，启用 MCP 数据服务并经用户确认后可实时取数。

## 组成
| 部分 | 文件 | 说明 |
|---|---|---|
| 接口与流程 | `agent/research/handler.mjs` | 由 `agent/server.mjs` 接入，登录、来源检查、同时运行上限和脱敏在 `agent/runtime.mjs`，停止和断线重连在 `agent/task-events.mjs` |
| 指标 | `agent/research/metrics.mjs` | 全部数字由代码计算，每项有标识、中文名、单位、窗口、分母、缺失数和来源 |
| 方法 | `agent/research/skills/*/SKILL.md` | 每个入口只加载自己的一份，经营 Agent 不加载 |
| 文字分析 | `agent/research/narrative.mjs` | 模型只写文字、引用数字标识；没有出处的数字、百分比、ASIN 不显示 |
| 记录 | `agent/research/sessions.mjs` | 按入口和会话存文件，重启后保留。进度编号也存在文件里 |
| 数据 | `agent/research/uk-snapshot.json` | 只由 `build-snapshot.mjs` 从缓存生成，不手改 |
| 页面 | `frontend/src/views/agent/console/ResearchPane.vue` | 复用 `research/` 的会话逻辑和完整报告，可展开一页纸 |

## 配置
经营 Agent 服务配置加 `researchDirectory`（持久目录，服务账号可写）。没有该项时选品接口返回 503 `researchUnavailable`，经营 Agent 不受影响。模型选择、`send` 和 `confirm` 的可选 `run`、报告下载见[经营台契约](Agent经营台-contract.md)。

## 接口
前缀 `/api/agent/v2/research/{category|product}/sessions`：`GET|POST /`、`GET /:id`、`POST /:id/send {content}`、`/edit {revision,patch}`、`/confirm {revision,useExistingOnly,consent?}`、`/stop`、`GET /:id/events?cursor=n`。

- 状态：`clarifying` 待补充、`draft` 待确认、`running`、`reported`、`blocked` 无可用数据、`stopped`、`interrupted` 重启中断、`failed`。
- 改条件会升 `revision` 并作废之前的确认。同一版重复确认返回同一次运行；停止、中断或失败后再确认会新开一次。
- `estimate` 含 `total`、`reusable`、`estimatedNewCalls`、`authorizedCap`。`authorizedCap` 由服务端决定，没有取数计划时为 0。有缺口且不取数时须 `useExistingOnly: true`，否则 422 `snapshotGap`。
- 可以取数时会话带 `plan {planId, revision, services[]}`，每项列出工具、次数和上限。付费确认带 `useExistingOnly: false` 和 `consent {planId, services: [{providerId, plannedCalls}]}`，与当前计划不一致返回 409 `planChanged`，用空改动 `/edit` 重新计算后再确认。
- 类目不明时先确认一次类目搜索。找到多个类目时 `question.kind` 为 `node`，选中后用 `/edit` 提交 `node {id, path}`，之后的计划另行确认。
- 某项取数失败时运行暂停，仍占名额，会话带 `waiting {stepId, message, canRetry}`。`POST /:id/step {runId, stepId, action: 'retry'|'skip'}` 处理，步骤已变返回 409 `stepChanged`，不能重试返回 409 `retryUnavailable`。10 分钟没人处理自动跳过，列入 `gaps`。
- 只有密钥缺失被拒、且没超过已确认次数时可重试一次。结果不明或已计次的失败不能重试，不重发。等待之后每次付费调用前都重新核对登录。
- `canContinueWithReadData` 为真时，停止、中断或失败后可用 `/confirm {useExistingOnly: true}` 只用已读数据出报告，不调用 MCP。已读数据和默认快照都覆盖不了所选范围时返回 422 `snapshotGap`。
- 页面上的“重新开始”只重算计划，要再次确认才会取数，可能再次查询相同内容。
- 事件：`reset`、`state`、`delta {text}`、`end`。错误统一为 `{error:{code,message,gaps?}}`。
- 数字用 `evidenceId` 引用，页面显示服务端给的 `display`；空值显示「未知」，不显示 0。追问的回答自带证据，之后改条件不会变。

## 口径
依据[指标复核](../讨论组/选品与运营Agent-20261222/板块①类目准入与指标复核.md)和[清单与预算](../讨论组/选品与运营Agent-20261222/板块②指定产品调研-清单与预算.md)。
- 上架时长按列表日期，分 3、6、12、16 个月；详情日期缺失或冲突另列。
- 卖家字段不全的榜段，自营占比和卖家集中度为未知。月报、榜单、子体订单不相加。
- 同季比较要求 4–7 月齐全，否则为空并写明缺哪些月。
- 差评按关键词归类，不是人工复核。100 ft 管身问题 36/65（人工核实 41），50 ft 16/53（人工核实 19）。
- 已知未知项：文字评论总数、逐款是否带喷枪、部分关键词搜索量。

## 现有数据覆盖
| 档位 | ① | ② |
|---|---|---|
| 基础 | 齐全 | 缺 2 页跨类目搜索 |
| 标准 | 缺部分子体、评论 | 缺跨类目搜索、旺季榜单、部分子体、关键词趋势 |
| 加强 | 还缺历史榜单、关键词 | 缺得更多 |

## 检查
在 `agent/`：`npm ci --ignore-scripts` 后 `npm test`（全套 190 项，含 19 个对账数字和整张上架时长表）。重建数据：`node research/build-snapshot.mjs --source <主目录> --check`，缓存在主目录 `tmp/` 两个 2026-12 水管目录。
