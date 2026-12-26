# Agent 经营台契约（公共设置与报告导出）

经营台保留类目市场调研 `category`、指定产品调研 `product` 和 VOC 分析 `voc` 三个专用入口。见[选品契约](选品Agent-contract.md)和[VOC 契约](运营VOC-contract.md)。新增的[功能包与数据来源](Agent功能包-contract.md)使用单独的参数表单、步骤、报告和历史记录，共用管理员登录与运行名额。下文的模型设置与导出规则适用于三个专用入口。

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
- 取数由代码完成，模型不直接调用 MCP。只有选品的两个智能体可在用户确认后经 MCP 取数，见下方“MCP 数据服务”。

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

## MCP 数据服务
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
