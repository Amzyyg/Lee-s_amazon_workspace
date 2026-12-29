# Agent 经营台契约

经营台 `/agent/console` 左侧分为「选品」「运营」「内部数据」。选品含类目市场调研 `category` 和指定产品调研 `product`，运营含 VOC 分析 `voc` 和已启用功能包。功能包管理、数据来源、历史、设置仍可单独打开。模型设置与报告导出适用于三个专用智能体。经营台共用管理员登录与运行名额。详见[选品契约](选品Agent-contract.md)、[VOC 契约](运营VOC-contract.md)及[功能包契约](Agent功能包-contract.md)。

## 内部数据查询

| 模式 | 用法 |
|---|---|
| 内部库 | 选择销售报表、FBA 库存库龄或出单时间分布，填写该数据集的参数后查询。服务端通过现有业务接口读取目录中对应版本。积加未配置时也可使用。 |
| 积加 MCP | 独立选择积加已获准的能力，填写该能力的参数并查询。 |
| 组合查询 | 分别填写两侧参数。「一起查询」并行提交两条单源请求。当前页面已有相同内部能力、版本和参数的可用结果时，也可显式复用内部结果、只查积加，或选择重查两边。每侧单独显示结果和错误。 |

结果按来源并排显示范围、读取时间、数据截至、列和缺口。金额保留返回币种，空单元格表示未知或缺失，零值照常显示。比较前需核对账号、站点、日期、币种和单位。页面直接展示结果，两侧各自查询，无跨源自动拼接、换算、汇总或模型调用。内部库的返回内容、登录 Cookie 和本地密钥不会送往积加。目录与查询入口详见[数据目录契约](Agent数据目录-contract.md)。

- 销售明细可按站点筛选。发布时间和日期覆盖只按报表来源整体统计，各站点及来源账号的覆盖尚未确认。查询未返回销售记录时仍显示覆盖未确认。
- FBA 库存库龄按区间展示库龄数量和货值。来源在售量按可用加预留单独统计。分桶余额不一致时提示受影响的记录数，来源提供在售量时也显示该值。未发布、证据缺失和不完整的空快照显示为 `incomplete`。

### 积加账号与开通

1. 管理员在「设置 → MCP 数据服务 → 积加 ERP」填写 `X-App-Id` 和 `X-App-Key`，点「保存并连接」。凭证存于 `settingsDirectory/jijia-settings/store.json`，Linux 上目录须为 0700、文件 0600。接口和页面都不回显凭证。页面保存的账号优先于启动配置 `config.jijia`，清除后回到启动配置，没有则为未配置。保存、核对和清除即时生效，无需重启。
2. 保存先落盘再核对，核对失败也保留账号。核对最长 45 秒，只做握手和 `tools/list`，不查业务数据。两项预置能力按候选模块依次查找，找到且通过检查即开通，并固定模块与工具指纹：

| 能力 | 积加工具 | 候选模块 | 内容 |
|---|---|---|---|
| 销售表现 | `post_operation_sts_salesAnalysis_page` | `stats`、`data` | 起止日期必填，按 ASIN、MSKU、SKU 或站点分组。金额为积加折算的人民币 |
| 产品库存与库龄 | `post_purchase_store_inventory_page` | `store`、`inventory`、`data` | 当前快照，含 FBA 及其他仓库，按仓库类型区分。181 天及以上由三个分桶相加，任一缺失则为空 |

3. 预置能力查询该账号已授权的全部店铺，不做单店校验。同一令牌对应同一权限，部分积加工具不控制数据权限，所有已登录管理员看到的范围相同，因此须在积加后台只给该账号授权必要的只读工具。利润、成本、货值、采购价和买家信息不在返回列中。
4. 工具声明可写或有破坏性、参数对不上时不开通，并显示原因。查询前重新核对指纹，变化时返回 409 并标为「工具定义已变更」，点「重新检查」后才重新固定。
5. 「查看积加模块工具」可浏览 `ads`、`basic-data`、`sale`、`stats`、`store`、`srm`、`ship`、`report`、`order`、`inventory` 的工具名和参数，不执行查询。`data` 含全部工具，只作预置能力的兜底，不可浏览。地址固定为 `https://mcpgateway.apist.gerpgo.com/mcp/gerp-{模块}/streamable`，认证方式见[积加官方指引](https://help.jijiaerp.com/docs/iw1fjgdi)。
6. 启动配置里的 `jijia.tools` 白名单仍可用，用于固定店铺范围的工具。它要求 `review: "owned-free-read-only"`、确认依据、`schemaRevision`、`fixedArgs` 和 `scope`，返回中出现越范围行时拒绝整次查询。结构见[预览配置示例](../tools/agent/preview-packages.mjs)。

设置接口为 `/api/agent/v2/jijia/settings`，沿用管理员登录和同源校验：

| 方法 | 请求和返回 |
|---|---|
| `GET` | 返回 `{revision, writable, hasCredentials, source, state, lastCheck, tools}`。`source` 为 `page`、`server`、`none`，`lastCheck` 为空或 `{at, status, code, message}`，每个工具含 `{id, label, status, module, detail}` |
| `POST` | `{op:'save', revision, appId, appKey}`、`{op:'check', revision}`、`{op:'clear', revision}` 三选一，成功返回同一视图。版本冲突 409，凭证格式无效 422，运行名额已满 429，存储不可用 503。核对时遇积加限流仍返回 200，由 `lastCheck.code` 为 `rateLimited` 说明 |

返回结果按以下规则处理：任一层的业务状态、`success` 或错误字段表示失败时返回 502，不显示为空结果。有后续页标记或总数大于返回行数时标为部分结果。金额带币种且不是人民币时，该行金额和币种留空并提示，未带币种时按请求的人民币口径标注并提示。查询期间账号或设置有变化时返回 409，不返回旧结果。

`appKey` 在所有输出中遮蔽。`appId` 不少于 12 位时按子串遮蔽，更短时只遮蔽完全相同的字符串，避免误伤正常数字。

### 查询接口与限制

接口前缀为 `/api/agent/v2/internal-data`。所有请求沿用现有管理员登录，POST 校验同源，操作期间检查会话并处理断连。

| 方法 | 请求和返回 |
|---|---|
| `GET /options` | 返回 `{internal, jijia: {state, capabilities, modules, preview?}}`。能力含 `id, label, revision, inputs, description?`，内部编号为 `dataset@version`，模块含 `id, label`。状态为 `unconfigured`、`pendingApproval`、`ready`、`unavailable`。状态描述本地配置与批准情况。打开页或刷新目录不会查询业务数据或积加。 |
| `POST /discover` | 提交 `{module}`，返回 `{tools, truncated}`，每项含 `name, description, approved, revision?, inputs?`。 |
| `POST /query` | 提交 `{source: 'internal'|'jijia', capabilityId, revision, params}`。返回该源的 `{source, state, scope, fetchedAt, asOf, columns, rows, truncated, gaps}`。状态为 `ok`、`empty`、`incomplete`，`asOf` 未知为 `null`，列含 `id, label`，行值为字符串、数字、布尔值或 `null`。 |

表单字段含 `id, label, type, required, options?, default?, help?`，支持 `string`、`integer`、`number`、`date`、`boolean`、`enum`、`string[]`、`integer[]`，枚举保留字符串或数值类型。

- 发现和查询占用经营台共享运行名额，满时返回 429 `turnLimit`。积加 ERP 自有接口共 60 次/分钟。Agent 在单进程内对所有模块统一限频，更换账号也不重置计数，握手、发现翻页和工具调用均计入。上游 429 会暂缓该进程的积加请求并尽可能返回 `Retry-After`。同一 ERP 的其他客户端用量需统一核对。
- 单次积加操作 20 秒，查询响应最多 1 MiB，工具目录响应最多 8 MiB，发现最多读取 5 页、展示 100 个工具，查询最多展示 200 行。超限或覆盖不明会报错或显示缺口及裁剪状态。超时和 429 均不自动重放。内部目录查询上限 30 秒。
- 错误统一为 `{error:{code,message}}`。400 参数无效，401 登录失效，403 来源、凭据、范围或请求来源受拒，409 批准版本或设置变化，422 凭证格式无效，429 忙或限流，502 上游失败，503 来源或鉴权暂不可用。
- 隔离预览返回 `preview: true`。源码和已有离线检查见[进度](agent/PROGRESS.md)。真实账号的工具参数、返回格式、权限范围及 ERP 实际共用配额，待管理员在线上填写账号后验收。

## 设置

### 规则
- 全员共用一套设置。登录验证不返回是谁，会话记录现在也是共用的。
- 生效顺序：本次运行所选 > 智能体单独设置 > 全局默认 > 内置默认（第一个可用渠道的第一个模型，思考档 `low`，与现状一致）。
- 渠道和模型成对保存，避免选出不存在的组合。思考档单独保存。
- 运行开始时定下 `{channel, model, thinking}` 并写进会话文件的 `runSettings`，中途改设置不影响这次运行，纠错重试也用同一份。追问按追问开始时的设置。会话文件原有的 `run`（运行进度）不动。
- 选中的模型不可用时报错，不自动换别的模型。
- 渠道在页面管理。密钥只填不回显，接口只返回 `hasKey`；改地址必须重填密钥。
- 思考档为低、中、高、超高（`low`、`medium`、`high`、`xhigh`），按模型勾选。旧配置导入时没写档位的，`reasoning` 为真的模型只有 `low`，其余没有。
- 超高档必须真实发送，协议做不到就报错，不降档。
- `medium`、`high`、`xhigh` 在原有回答长度之外另加 8192、16384、32768 的思考长度，避免挤掉回答导致报告截断。`low` 与现状完全一致。
- 取数由代码完成。选品按已确认调研计划使用既有 MCP，内部数据按用户提交的表单使用已批准的积加能力。模型没有直接调用这些接口的权限。

### 存放
服务配置加 `settingsDirectory`（持久目录，服务账号可写），一个 JSON 文件，原子改名写入。没有该项时可以读内置默认，保存返回 503 `settingsUnavailable`。渠道和密钥也存在这个目录，Linux 上目录须为 0700、文件 0600。首次读取时导入旧 `settings.json` 和服务配置里的渠道，旧文件不改动，便于回退。

### 接口
前缀 `/api/agent/v2`。`/console`、`/settings` 和三个智能体的接口，错误统一为 `{error:{code,message}}`。

`GET /console` 返回：
```ts
{
  agents: { id: 'category' | 'product' | 'voc', available: boolean }[],
  running: { active: number, limit: 2, queued: number },
  models: { channel: string, model: string, ready: boolean, thinking: Thinking[] }[],
  mcps: McpService[],
  settings: Settings,
  effective: Record<AgentId, { channel: string, model: string, thinking: Thinking | null, ready: boolean } | null>
}
type Thinking = 'low' | 'medium' | 'high' | 'xhigh'
type ModelChoice = { channel: string, model: string }
type Settings = {
  revision: number,
  writable: boolean,
  global: { model: ModelChoice | null, thinking: Thinking | null },
  agents: Record<AgentId, { model: ModelChoice | null, thinking: Thinking | null }>
}
```
- `running.active` 是全服务的占用数，连通测试也算在内。`running.queued` 是排队数。`agents[].available` 表示服务端已配置该智能体。`ready` 只表示配置齐全，不代表连得通。
- `null` 表示跟随上一层。`models[].thinking` 为空数组表示该模型不支持思考档，此时 `effective.thinking` 为 `null`。
- 选中的模型不支持已选的思考档时，用该模型支持的最低档。

`POST /settings {revision, global, agents}` 整份保存，成功返回与 `GET /console` 相同的内容。`revision` 过期返回 409 `settingsConflict`，模型或思考档不在列表里返回 422 `invalidSettings`。

开始运行的接口（选品 `/confirm`、`/send`，VOC `/confirm`）可多带一个 `run: { model?: ModelChoice, thinking?: Thinking }`，只管这一次。模型不可用返回 422 `modelUnavailable`，不占名额，不改会话状态。

会话详情多一个 `run: { channel, model, thinking } | null`，取自 `runSettings`。旧会话没有记录，返回 `null`。

`POST /probe {channel, model, kind: 'stream'|'tool'|'thinking'}` 连通测试，请求、返回和错误格式 `{code}` 与原来相同，现在属于公共层。`kind` 为 `thinking` 时可带 `thinking` 指定档位。由用户点按钮触发，会产生一次很小的模型调用，结果只在当前页面显示。

## 运行与步骤
选品和 VOC 的会话详情、`state` 与 `reset` 事件都带以下字段，旧会话缺省为空。
- `steps[]`：`{id, title, state, paid, startedAt, elapsedMs, condition, rule, truncated, done, total, error}`。`state` 为 `pending`、`running`、`done`、`failed`、`skipped`、`stopped`。`truncated` 为空表示未知。没取到可用数据的步骤是 `failed`，不算完成。
- `activePhase`：选品 `collect`、`model`；VOC `texts`、`label`、`advice`；其余为空。
- 排队：名额满时 `/confirm` 返回 202，状态 `queued`，`queuePosition` 从 1 开始，先进先出，选品与 VOC 共用。排队不占名额、不产生调用，轮到时重新核对登录和付费计划。`/stop` 取消排队，重启后变为 `interrupted`。其他操作名额满仍返回 429 `turnLimit`。
- 页面只接受 `revision` 和 `cursor` 不倒退的更新。切换会话期间，付费确认、重试、跳过、停止和继续都不可用。
- 会话由同一管理员账号的各设备共用，不区分是谁确认的。

## 模型渠道
- `GET /channels` 返回 `{revision, writable, channels}`。渠道为 `{id, name, protocol, baseUrl, hasKey, enabled, models}`，模型为 `{id, enabled, thinking, contextWindow, maxTokens}`，后两项为空表示按服务商默认。
- `POST /channels {revision, op, ...}`：`createChannel`、`updateChannel`、`deleteChannel`、`createModel`、`createModels`、`updateModel`、`deleteModel`。与 `/settings` 共用一个 `revision`。请求上限 256 KB，其余接口 16 KB。
- 正在被设置使用的渠道、模型或思考档不能删除或停用，返回 409 `channelInUse` 和 `usedBy`。改地址没带密钥返回 422 `keyRequired`。
- `POST /channels/models {protocol, baseUrl, key?, channelId?}` 向上游获取模型列表，不保存。不带 `key` 时用已存密钥，仅限地址未变。参数建议取自 `pi-ai` 自带目录，型号完全一致才填。

## 选品 MCP 数据服务
- 密钥只在“MCP 密钥”页维护。代查服务 `collectors/agent_mcp.py` 读取密钥并记账（SQLite），智能体服务经本机套接字访问，配置项 `mcpSocketPath`，没有该项时服务显示离线，已有数据的调研照常。
- `McpService` 为 `{providerId, revision, enabled, agents, tools, availableTools, maxBillableCalls, keyState, lastProbe, usage: {monthCalls, monthUncertain}}`，`providerId` 为 `sellersprite` 或 `xydc`。默认停用，单次调研上限 0，最多 100。
- `POST /mcps/:providerId/settings {revision, enabled, agents, tools, maxBillableCalls}` 保存。`POST /mcps/:providerId/probe {confirmPossibleCharge: true}` 测试连接，可能计费，不计入本月次数。
- 开关、工具和上限由代查服务强制执行。结果不明算已用，不自动重试。西柚的返回字段未确认，暂不参与调研取数。

## 报告导出

### 规则
- 数字由代码写入，模型只写文字。空值写“未知”，不写 0。
- 一份结构化内容生成两种文件：MD 是完整报告，HTML 是一页纸。
- HTML 不含脚本和外部资源，所有文字转义。页面用禁脚本的沙箱框显示，不直接插进页面。
- 选品报告是存下来的结果，写明报告生成时间（会话文件新增 `reportGeneratedAt`，旧报告写“未知”）、数据截止时间和观察时间。VOC 报告每次按当前标签重新生成，写明导出时间和“标签改名后内容会变”。

### 接口
`GET /research/{category|product}/sessions/:id/export/{md|html}`、`GET /voc/sessions/:id/export/{md|html}`。

- 200 返回 `text/markdown` 或 `text/html`，`Content-Disposition: attachment` 带中文文件名，`X-Content-Type-Options: nosniff`，HTML 另加 `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'`。
- 没有报告返回 409 `reportNotReady`。会话不存在返回 404。

### 结构
```ts
type ReportDocument = {
  title: string, scope: string, times: { label: string, value: string }[], conclusion: string | null,
  metrics: { label: string, value: string, note: string }[],
  findings: { name: string, badge: string | null, supporting: string[], opposing: string[], condition: string | null }[],
  sections: { title: string, onePage: boolean, blocks: Block[] }[],
  limits: string[]
}
type Block = { type: 'text', text: string } | { type: 'list', items: string[] }
  | { type: 'table', columns: string[], rows: string[][] }
```
一页纸取标题、范围、时间、结论、指标、判断、`onePage` 为真的小节和限制。报告里没有的内容不补：`null` 和空数组整块不显示。VOC 没有反证和总结论，指定产品没有评级。

## 检查
`agent/` 下 `npm test`。
