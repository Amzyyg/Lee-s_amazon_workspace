# Agent 经营台契约（公共设置与报告导出）

一个页面放三个智能体：类目市场调研 `category`、指定产品调研 `product`、VOC 分析 `voc`。各智能体自己的会话接口、口径和报告内容不变，见[选品契约](选品Agent-contract.md)和[VOC 契约](运营VOC-contract.md)。本页只写三者共用的部分。

## 设置

### 规则
- 全员共用一套设置。登录验证不返回是谁，会话记录现在也是共用的。
- 生效顺序：本次运行所选 > 智能体单独设置 > 全局默认 > 内置默认（第一个可用渠道的第一个模型，思考档 `low`，与现状一致）。
- 渠道和模型成对保存，避免选出不存在的组合。思考档单独保存。
- 运行开始时定下 `{channel, model, thinking}` 并写进会话文件的 `runSettings`，中途改设置不影响这次运行，纠错重试也用同一份。追问按追问开始时的设置。会话文件原有的 `run`（运行进度）不动。
- 选中的模型不可用时报错，不自动换别的模型。
- 渠道地址和密钥只在服务端配置，接口不返回、不接收。
- 思考档按模型登记：服务配置 `models[].thinking`（如 `["low","medium","high"]`）只写实测可用的档。没写时，`reasoning` 为真的模型只有 `low`，其余没有思考档。
- `medium`、`high` 在原有回答长度之外另加 8192、16384 的思考长度，避免挤掉回答导致报告截断。`low` 与现状完全一致。经营聊天固定 `low`。
- 三个智能体的取数都由代码完成，目前不调用 MCP。`mcps` 固定返回空数组，页面照实显示“未接入”，不做假开关。

### 存放
服务配置加 `settingsDirectory`（持久目录，服务账号可写），一个 JSON 文件，原子改名写入。没有该项时可以读内置默认，保存返回 503 `settingsUnavailable`。

### 接口
前缀 `/api/agent/v2`。`/console`、`/settings` 和三个智能体的接口，错误统一为 `{error:{code,message}}`。

`GET /console` 返回：
```ts
{
  agents: { id: 'category' | 'product' | 'voc', available: boolean }[],
  running: { active: number, limit: 2 },
  models: { channel: string, model: string, ready: boolean, thinking: Thinking[] }[],
  mcps: [],
  settings: Settings,
  effective: Record<AgentId, { channel: string, model: string, thinking: Thinking | null, ready: boolean } | null>
}
type Thinking = 'low' | 'medium' | 'high'
type ModelChoice = { channel: string, model: string }
type Settings = {
  revision: number,
  writable: boolean,
  global: { model: ModelChoice | null, thinking: Thinking | null },
  agents: Record<AgentId, { model: ModelChoice | null, thinking: Thinking | null }>
}
```
- `running.active` 是全服务的占用数，经营聊天和连通测试也算在内。`agents[].available` 表示服务端已配置该智能体。`ready` 只表示配置齐全，不代表连得通。
- `null` 表示跟随上一层。`models[].thinking` 为空数组表示该模型不支持思考档，此时 `effective.thinking` 为 `null`。
- 选中的模型不支持已选的思考档时，用该模型支持的最低档。

`POST /settings {revision, global, agents}` 整份保存，成功返回与 `GET /console` 相同的内容。`revision` 过期返回 409 `settingsConflict`，模型或思考档不在列表里返回 422 `invalidSettings`。

开始运行的接口（选品 `/confirm`、`/send`，VOC `/confirm`）可多带一个 `run: { model?: ModelChoice, thinking?: Thinking }`，只管这一次。模型不可用返回 422 `modelUnavailable`，不占名额，不改会话状态。

会话详情多一个 `run: { channel, model, thinking } | null`，取自 `runSettings`。旧会话没有记录，返回 `null`。

`POST /probe {channel, model, kind: 'stream'|'tool'|'thinking'}` 连通测试，请求、返回和错误格式 `{code}` 与原来相同，只是从经营聊天挪到公共层。新页面只用 `stream`，由用户点按钮触发，会产生一次很小的模型调用。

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
