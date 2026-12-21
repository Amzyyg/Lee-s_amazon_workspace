# MCP 接口字段目录（西柚 / 卖家精灵 / Sorftime）

Reviewed: 2026-12-21. Catalog: `frontend/public/mcp/catalog.json`.

## 汇总页签使用与限制（2026-10-27，本地实现）

- 进入 MCP浏览，选择首项“汇总”；初始仍默认西柚。分类与关键词联合筛选全目录，清空两项即显示129条，原供应商页签顺序不变。搜索不区分大小写，覆盖接口身份/用途、分类名称及字段路径/说明（仍含关联 REST 搜索）；不存在智能匹配、隐藏短名单或最低价排名。
- 每个匹配接口一行，保留提供方、原始名称/标识、中文标题、用途、MCP请求与响应字段、调用消耗及官方计费来源。字段名称直接可见，长列表可纵向滚动，窄屏横向滚动整表；滚动区域可键盘聚焦。重复/嵌套字段不合并，类型与必填未知仍为“未说明”，示例推导明确标识。空字段表示官方资料未提供，不代表无输入/输出；关联REST不填补MCP字段。
- 行内“缺口与来源”和“字段来源 / 补充”可展开证据、枚举/示例/默认值；不新增跳转按钮。供应商原详情保持不变，切换页签保留筛选，选中项不在结果内时选择首项，无匹配时显示空态。
- 原样展示每条 creditRule、costNote、billingSourceIds：西柚为变量Credit规则；卖家精灵为 V2 计次规则（业务工具每次 1 次、翻页每页 1 次、评论每 20 条 1 次、错误与空结果不扣次、额度与外部目录免费）；Sorftime保留“调用消耗”及条件差异，依据用户确认官方摘录，未在线复核。单位和返回数据集不同，不换算、不排序比较价格；缺失计费视为未知，不是免费。
- 目录一致性：`frontend/tests/mcp-catalog.test.ts`（`npm test -- --only mcp-catalog`）核对目录与本文档的 129 条（西柚 56 / 卖家精灵 32 / Sorftime 41）、32 个卖家精灵工具名、唯一 ID、来源链接、采集器字段集与无现役 V1 端点。按 `filterCatalogTools` 规则统计：无筛选 129；中文“关键词”70（31/16/23），英文 keyword 67（27/18/22）；keywords-traffic 42（22/9/11），叠加 keyword 42（22/9/11）。未浏览器视觉/键盘/点击验收，未实时调用、部署或重启服务。


## 范围与边界

仅采用官方来源。西柚 MCP schema 未取得；REST 独立展示。卖家精灵取自官方 MCP 接口说明（V2）的请求参数与返回字段表。Sorftime 为用户提供的官方摘录，未独立在线复核、摘录日期未知、本轮审阅；示例推导不是完整 schema。未调用 tools/list 或 tools/call。

- 129 tools: Xiyou 56, SellerSprite 32 (products 4, keywords 9, categories 8, sales 4, reviews 2, ads 1, meta 4), Sorftime 41 (products 18, keywords 11, sellers 2, categories 10).
- SellerSprite coverage is the 32 V2 tools from the official MCP interface reference only; third-party and skill contract evidence is excluded, including request assertions for 17 Xiyou tools.
- Sorftime is a separate current service. Stable `sorftime-legacy` IDs are retained only for compatibility. Coverage follows the four user-confirmed official excerpts, not the complete live vendor tool set.
- Sorftime provenance: user-provided official excerpt; not independently revalidated online; extraction date unknown; reviewed in this task. Original files in `softime/` remain unchanged. Console metadata returned HTTP 401 in the parent investigation; no retry or bypass.
- Xiyou uses Credits and variable rules exactly from the official billing table, including examples; billing occurs approximately 5–15 minutes later according to final billing details. SellerSprite V2 charges 1 unit per successful business-tool call (within documented caps), 1 per extra page, and 1 unit per started 20 returned rows for review tools; invalid-argument rejections and empty results cost 0; quota_remaining, external_search and external_detail are free; external.call is billed by target capability. Sorftime preserves the source unit “call consumption”.
- No tools/list, tools/call, credentials, business API calls, browser interaction or deployment. Mutation tools are documentation only. Monitoring notes are not implemented schedules.
- required=null means unspecified or conditionally required (stated in the field description and gaps), not optional. Example-derived fields are not full schemas. Sorftime response types remain unspecified; raw examples preserve source formatting and inconsistencies (some are not valid JSON).

## 数据来源

| sourceId | kind | review/retrieval date | URL | notes |
|---|---|---|---|---|
| sellersprite-mcp-interface | official-docs | 2026-12-21 | https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description | Official SellerSprite MCP V2 interface reference (page dated 2026-12-20, '当前代码注册的 32 个工具'). Documents endpoint https://mcp.sellersprite.com/v2/mcp, Streamable HTTP transport, header secret-key: <key>, JSON-RPC 2.0 tools/call with flat params.arguments, billing rules and receipt, 19 marketplace codes, data-time conventions, sampling, paging, range filters, includeFields trimming, per-item resultStatus, error codes, and per-tool purpose, params, return fields, examples and usage notes. Retrieved through a text capture on 2026-12-21; the live page is a client-side SPA. |
| sellersprite-mcp-migration | official-docs | 2026-12-21 | https://www.sellersprite.com/cn/v3/knowledge/feature/MCP-V1-V2-Migration-Guide | Official migration guide dated 2026-11-25. States V1 stops service on 2026-12-08, V2 uses the same secret-key and remaining quota, and V2 merged 43 old tools into 28 dot-named tools with adjusted params and fields (the local V1 catalog had 45 entries); also says asking the AI to confirm the current tool list does not consume calls. |
| sellersprite-mcp-changelog | official-docs | 2026-12-21 | https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-changelog-202611 | Official changelog (latest entry dated 2026-12-09). Entries: 2026-11-28 renamed tool names from dots to underscores (asin.list -> asin_list; functionality unchanged); 2026-10-27 V1 upgraded to V2; 2026-12-09 added social and realtime capture capabilities through external tools, adjusted some review fields, added monthly sales to asin_detail, and made keyword_related_list topAsins/trend on-demand. |
| xydc-mcp-access | official-docs | 2026-10-26 | https://platform.xydc.com/docs/mcp-access | Official access page. Documents endpoint https://mcp.xydc.com/mcp with header "Authorization: Bearer <MCP Token>", plus the URL form https://mcp.xydc.com/mcp?mcp_token=<token>. Contains no tool list. |
| xydc-mcp-billing | official-docs | 2026-10-27 | https://platform.xydc.com/docs/billing | Official billing page. Lists all 56 currently advertised MCP tool names with a one-line data summary and a Credit rule per tool. It documents tool identity and cost, not per-field request/response schemas. |
| xydc-changelog | official-docs | 2026-10-26 | https://platform.xydc.com/docs/changelog | Official changelog. Confirms batches of MCP tools (7 parent-ASIN advertising tools on 2026-10-22, 5 selection/keyword tools + expanded get_asin_info on 2026-10-20, 16 category-insight tools on 2026-09-08) and states MCP tools publish outputSchema since 2026-09-20. |
| xydc-openapi-doc | official-docs | 2026-10-26 | https://openapi-doc.xydc.com/ | Official API documentation site (Apifox-hosted, server https://openapi.xydc.com). llms.txt indexes the pages; each endpoint page embeds the full OpenAPI 3.0.1 request/response schema and examples. Used as the field-level source for MCP tools that share the same data. |
| sorftime-public | official-docs | 2026-10-27 | https://sorftime.com/zh-cn/mcp | Public service and endpoint confirmation only; authenticated console schema not read. |
| sorftime-official-products | user-provided-official-excerpt | 2026-10-27 | https://open.sorftime.com/mcp | 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。 本地原文：softime/产品.txt；链接为官方登录控制台，不代表已在线核对。 |
| sorftime-official-keywords | user-provided-official-excerpt | 2026-10-27 | https://open.sorftime.com/mcp | 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。 本地原文：softime/关键词.txt；链接为官方登录控制台，不代表已在线核对。 |
| sorftime-official-sellers | user-provided-official-excerpt | 2026-10-27 | https://open.sorftime.com/mcp | 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。 本地原文：softime/卖家.txt；链接为官方登录控制台，不代表已在线核对。 |
| sorftime-official-categories | user-provided-official-excerpt | 2026-10-27 | https://open.sorftime.com/mcp | 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。 本地原文：softime/类目市场.txt；链接为官方登录控制台，不代表已在线核对。 |

## Provider 概览

### 西柚 (xydc)

官方计费页确认 56 个工具及计费规则；MCP 请求与响应 schema 未取得，字段留空。官方 REST 字段只在 relatedRest 中独立展示。

Official Xiyou MCP; no live tool schema or business call verified.

Endpoint (placeholder only): `https://mcp.xydc.com/mcp`

HTTP header "Authorization: Bearer <MCP Token>" from the xydc console. URL form: https://mcp.xydc.com/mcp?mcp_token=<token>. API keys (REST API v2) are a separate credential.

### 卖家精灵 (sellersprite)

字段来源：卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20，当前代码注册 32 个工具）的请求参数表与返回字段表。这些表是官方文档，不是 MCP tools/list 的 JSON Schema；参数名、类型与必填标记按该文档原文保留，条件必填在字段说明中标注、required 记为“未说明”。

Official hosted MCP (V2). The official interface reference lists 32 current tools with parameters, return fields, examples and usage notes. The official 2026-11-25 migration guide says V1 stops on 2026-12-08, V2 reuses the same key and remaining quota, and 43 V1 tools were integrated into 28 dot-named tools (the local V1 catalog had 45 entries); the 2026-11-28 changelog renamed dot names to underscores, and the 2026-12-09 changelog added external social/realtime capabilities. Field tables are documentation, not a machine-readable tools/list schema; no live tools/list or tools/call was run.

Endpoint (placeholder only): `https://mcp.sellersprite.com/v2/mcp`

鉴权（占位符，不写入真实密钥）：请求头 `secret-key: <你的密钥>`；密钥只在卖家精灵账号后台获取，不放在 URL、日志或目录文件中。

MCP 请求：JSON-RPC 2.0 `tools/call`，`params.name` 为工具名，`params.arguments` 为扁平的业务参数（没有 V1 的 `request` 包装）；响应业务数据在 `result.structuredContent`，缺省时解析 `content[0].text` 的 JSON 文本。官方接口说明只展示 `tools/call` 报文，未说明 `initialize` 与 `Mcp-Session-Id` 握手；第三方实测笔记（未官方确认）称需先 `initialize`、把返回的 `Mcp-Session-Id` 放进请求头并发送 `notifications/initialized` 后才能 `tools/list` 或 `tools/call`。

计费：多数业务工具成功调用扣 1 次（与上限内的商品数、关键词数无关）；每翻一页单独扣 1 次；评论工具按返回条数计费，每 20 条扣 1 次，不足 20 条按 20 条算（100 条 = 5 次）；参数错误被拒绝、空结果不扣次；`includeFields` 字段裁剪不影响扣次；`quota_remaining`、`external_search`、`external_detail` 免费，`external.call` 按目标能力计费。返回 `billing.chargedUnits / remainingUnits / requestId` 用于核对。`tools/list` 是否计费官方计费规则未明确说明（迁移教程称让 AI 确认当前工具列表不消耗调用次数，属未核实）。

通用约定：站点 `marketplace` 支持 19 个代码（AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US），`external.call` 的 `live.asin.detail` 入参只接受 12 个站点（无 IN、NL、PL、SA、SE、SG、TR）。区间条件写成 `{min,max}` 对象；比例类数值为小数（0.15 = 15%）。列表工具多用 `page: {cursor, size}`（多数每页上限 100，请求约束 `page.cursor + page.size <= maxTotalDepth`，如 3000；返回 `page.hasMore`、`page.nextCursor`（仅 hasMore=true）和每次返回的 `page.truncated`），`category_demand_trend` 使用顶层 `page`、`size`，评论工具使用 `offset`、`limit`（`offset` 最大 5000，标准版 `limit` 最大 100，扩展版最大 500）。批量查询逐条返回 `resultStatus`（success / PARTIAL / no_data）。参数错误返回 `INVALID_ARGUMENT`（不扣次），服务暂不可用返回 `CONTROL_PLANE_UNAVAILABLE`（retryable），另有 HTTP 429 请求过于频繁。返回字段表中的“字段值缺失时返回 null。”为官方通用脚注。

### Sorftime (sorftime-legacy)

用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。覆盖仅限四份摘录的 41 个接口，不代表厂商完整在线工具集。示例推导不是完整 schema。

Sorftime is a current, separate MCP service, not an obsolete name for Xiyou. The provider ID sorftime-legacy is retained solely for stable IDs. 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。

Endpoint (placeholder only): `https://mcp.sorftime.com?key=<API_KEY>`

官方公开页列出的 key 查询参数；此处仅为占位符，未连接服务。

## 分类

- 商品与 Listing / products & listings (products-listings): 29
- 关键词与流量 / keywords & traffic (keywords-traffic): 42
- 类目与市场 / categories & market (categories-market): 30
- 销量·排名·趋势 / sales, rank & trends (sales-rank-trends): 11
- 评论与竞争 / reviews & competition (reviews-competition): 3
- 广告投放 / advertising (ads): 10
- 商标查询 / trademarks (trademarks): 0
- 工具与会话元信息 / tool & session metadata (meta-tools): 4

## 工具清单

### 西柚

##### `get_parent_asin_ad_overview` — 父体广告概览

- id: `xydc:get_parent_asin_ad_overview`
- 说明: 最新近 7 天的广告规模、自然与广告流量得分分布、主要变体、活动与关键词层级。
- 单次调用计费: 每次调用消耗 5 Credits；top_n 不影响计费
- 计费核对: 消耗示例：查询 1 个父体的广告概览，消耗 5 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Parent-level ad scale for the latest 7 days; daily if parent-ASIN ad performance is monitored.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_parent_asin_traffic_trends` — 父体流量日趋势

- id: `xydc:get_parent_asin_traffic_trends`
- 说明: 每日自然与广告流量得分，按需拆分变体、活动和关键词层级贡献。
- 单次调用计费: 实际查询天数每 10 天消耗 5 Credits，不足 10 天向上取整
- 计费核对: 消耗示例：实际查询 30 天，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Daily parent natural/ad traffic split; daily or weekly depending on the day window billed.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_parent_asin_ad_campaigns` — 父体广告活动列表

- id: `xydc:get_parent_asin_ad_campaigns`
- 说明: SP、SB、SBV 活动清单、流量、父体内占比、平均展示时长与变体贡献，支持筛选和分页。
- 单次调用计费: 本页每返回 20 个活动消耗 5 Credits，不足 20 个向上取整；空列表不计费
- 计费核对: 消耗示例：本页返回 21 个活动，消耗 10 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Campaign list per parent; weekly, billing scales with returned campaigns.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_parent_asin_ad_campaign_detail` — 父体广告活动详情

- id: `xydc:get_parent_asin_ad_campaign_detail`
- 说明: 指定活动的周期流量、独立关键词数、投放变体数，以及展示位、变体和词层分布。
- 单次调用计费: 每个有汇总记录的活动消耗 5 Credits；合法空详情不计费
- 计费核对: 消耗示例：查询 1 个有数据的活动详情，消耗 5 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Campaign detail drill-down; on demand after a campaign shows a notable change.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_parent_asin_ad_campaign_trends` — 父体广告活动日趋势

- id: `xydc:get_parent_asin_ad_campaign_trends`
- 说明: 批量查询活动每日流量、展示位、词层和变体贡献，定位变化日期与来源。
- 单次调用计费: 每个去重后的活动，每 10 天消耗 5 Credits，不足 10 天向上取整
- 计费核对: 消耗示例：查询 2 个活动的 30 天趋势，消耗 30 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Daily campaign trends; weekly and limited to the campaigns that matter (billing is per campaign x days).

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_parent_asin_ad_keywords` — 父体广告关键词列表

- id: `xydc:get_parent_asin_ad_keywords`
- 说明: 父体或指定活动的广告词、流量与占比、广告获得率、活动归属、变体贡献和市场指标。
- 单次调用计费: 本页每返回 20 个关键词消耗 5 Credits，不足 20 个向上取整；空列表不计费，活动筛选同价
- 计费核对: 消耗示例：本页返回 45 个关键词，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Parent/campaign ad keywords; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_parent_asin_keyword_traffic_trends` — 父体关键词流量日趋势

- id: `xydc:get_parent_asin_keyword_traffic_trends`
- 说明: 批量查询重点词的每日自然与广告流量，拆分展示位、变体和活动；支持查看单活动对词的贡献。
- 单次调用计费: 每个精确去重后的关键词，每 5 天消耗 5 Credits，不足 5 天向上取整
- 计费核对: 消耗示例：查询 3 个关键词的 7 天趋势，消耗 30 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Daily keyword-level traffic with ad split; weekly, keywords are billed per 5 days.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_asin_traffic` — ASIN 近 7 天流量得分

- id: `xydc:get_asin_traffic`
- 说明: 自然、广告及总流量得分，关键词数量、得分占比、增长率和前 7 天得分。
- 单次调用计费: 每查询 1 个 ASIN 消耗 1 Credit
- 计费核对: 消耗示例：查询 3 个 ASIN，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Latest-7-day natural/ad/total traffic score per ASIN; the natural daily monitor call (1 Credit per ASIN).

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/traffic`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（3）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `entities` | array<object> | 是 true | 每次请求最多100个ASIN |  | schema |
| `entities[].country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `entities[].asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |

**relatedRest 响应字段（16）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `entities` | array<object> | 是 true |  |  | schema |
| `entities[].country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `entities[].asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `entities[].organicTrafficScore` | integer | 是 true | 近7天自然流量得分 |  | schema |
| `entities[].advertisingTrafficScore` | integer | 是 true | 近7天广告流量得分 |  | schema |
| `entities[].totalTrafficScore` | integer | 是 true | 近7天总流量得分 |  | schema |
| `entities[].organicSearchTermCount` | integer | 是 true | 近7天自然关键词数量 |  | schema |
| `entities[].advertisingSearchTermCount` | integer | 是 true | 近7天广告关键词数量 |  | schema |
| `entities[].previous7DaysOrganicTrafficScore` | integer | 是 true | 前一个7天自然流量得分 |  | schema |
| `entities[].previous7DaysAdvertisingTrafficScore` | integer | 是 true | 前一个7天广告流量得分 |  | schema |
| `entities[].previous7DaysTotalTrafficScore` | integer | 是 true | 前一个7天总流量得分 |  | schema |
| `entities[].organicTrafficScoreRatio` | number | 是 true | 近7天自然流量得分占比 |  | schema |
| `entities[].advertisingTrafficScoreRatio` | number | 是 true | 近7天广告流量得分占比 |  | schema |
| `entities[].organicTrafficScoreGrowthRate` | number | 是 true | 近7天自然流量得分增长率（环比） |  | schema |
| `entities[].advertisingTrafficScoreGrowthRate` | number | 是 true | 近7天广告流量得分增长率（环比） |  | schema |
| `entities[].totalTrafficScoreGrowthRate` | number | 是 true | 近7天总流量得分增长率（环比） |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "entities": [
    {
      "country": "US",
      "asin": "B09PCSR9SX"
    },
    {
      "country": "US",
      "asin": "B006HFJA12"
    }
  ]
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "entities": [
    {
      "country": "US",
      "asin": "B09PCSR9SX",
      "organicTrafficScore": 29730,
      "advertisingTrafficScore": 19421,
      "totalTrafficScore": 49151,
      "scoreGt": 0.9999,
      "organicSearchTermCount": 3001,
      "advertisingSearchTermCount": 11938,
      "lastWeeklyOrganicTraffic": 31730,
      "lastWeeklyAdvertisingTraffic": 20236,
      "lastWeeklyTotalTraffic": 51966,
      "scoreRatio": 491.51,
      "organicTrafficRatio": 0.6049358657989936,
      "advertisingTrafficRatio": 0.3950641342010064,
      "organicTrafficGrowthRate": -0.063032,
      "advertisingTrafficGrowthRate": -0.040275,
      "totalTrafficGrowthRate": -0.05417
    },
    {
      "country": "US",
      "asin": "B006HFJA12",
      "organicTrafficScore": 3822,
      "advertisingTrafficScore": 1491,
      "totalTrafficScore": 5313,
      "scoreGt": 0.9917183689150608,
      "organicSearchTermCount": 629,
      "advertisingSearchTermCount": 545,
      "lastWeeklyOrganicTraffic": 4552,
      "lastWeeklyAdvertisingTraffic": 780,
      "lastWeeklyTotalTraffic": 5332,
      "scoreRatio": 53.13,
      "organicTrafficRatio": 0.7211301515366095,
      "advertisingTrafficRatio": 0.27886984846339047,
      "organicTrafficGrowthRate": -0.160369,
      "advertisingTrafficGrowthRate": 0.911538,
      "totalTrafficGrowthRate": -0.003563
    }
  ]
}
```

</details>

##### `get_asin_info` — ASIN 商品基础信息

- id: `xydc:get_asin_info`
- 说明: 标题、图片、价格、币种、评分、评分数、商品链接，以及品牌、上架日期、新品标记、BSR 排名、类目路径、配送方式、FBA 费、佣金比例、尺寸、重量和五点描述。
- 单次调用计费: 每查询 1 个 ASIN 消耗 1 Credit
- 计费核对: 消耗示例：查询 3 个 ASIN，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: ASIN master data (extended since 2026-10-20: brand, launch date, BSR, category path, fulfilment, fees, size, weight, bullets). Daily per monitor ASIN.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/info`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（3）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `entities` | array<object> | 是 true |  |  | schema |
| `entities[].country` | string | 否 false | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `entities[].asin` | string | 否 false | ASIN | 例: B06XZTZ7GB | schema |

**relatedRest 响应字段（11）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `entities` | array<object> | 是 true |  |  | schema |
| `entities[].country` | string | 否 false | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `entities[].asin` | string | 否 false | ASIN | 例: B06XZTZ7GB | schema |
| `entities[].amazonUrl` | string | 否 false | ASIN的listing链接 |  | schema |
| `entities[].smallPicUrl` | string | 否 false | ASIN主图url（小尺寸_128px） |  | schema |
| `entities[].bigPicUrl` | string | 否 false | ASIN主图url（大尺寸_512px） |  | schema |
| `entities[].currency` | string | 否 false | 货币 |  | schema |
| `entities[].price` | string | 否 false | ASIN价格 |  | schema |
| `entities[].ratings` | integer | 否 false | Ratings数量 |  | schema |
| `entities[].stars` | string | 否 false | Ratings评分 |  | schema |
| `entities[].title` | string | 否 false | ASIN标题 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "entities": [
    {
      "country": "US",
      "asin": "B091ZFL4X5"
    },
    {
      "country": "DE",
      "asin": "B0CHXFCYCR"
    },
    {
      "country": "UK",
      "asin": "0000000000"
    }
  ]
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "entities": [
    {
      "country": "US",
      "asin": "B091ZFL4X5",
      "amazonUrl": "https://www.amazon.com/dp/B091ZFL4X5",
      "smallPicUrl": "https://m.media-amazon.com/images/I/71Mq0xq6M4L._AC_UY128_.jpg",
      "bigPicUrl": "https://m.media-amazon.com/images/I/71Mq0xq6M4L._AC_UY512_.jpg",
      "title": "Nacome Solar Garden Outdoor Statues Turtle with Succulent and 7 LED Lights - Lawn Decor Tortoise Statue for Patio, Balcony, Yard Ornament - Unique Housewarming Gifts",
      "currency": "USD",
      "price": "26.84",
      "stars": "4.4",
      "ratings": 16277
    },
    {
      "country": "DE",
      "asin": "B0CHXFCYCR",
      "amazonUrl": "https://www.amazon.de/dp/B0CHXFCYCR",
      "smallPicUrl": "https://m.media-amazon.com/images/I/61eEYLATF9L._AC_UY128_.jpg",
      "bigPicUrl": "https://m.media-amazon.com/images/I/61eEYLATF9L._AC_UY512_.jpg",
      "title": "Apple iPhone 15 (128 GB) - Schwarz",
      "currency": "EUR",
      "price": "687",
      "stars": "4.5",
      "ratings": 5606
    },
    {
      "country": "UK",
      "asin": "0000000000",
      "amazonUrl": "https://www.amazon.co.uk/dp/0000000000",
      "smallPicUrl": "https://m.media-amazon.com/images/I/91jGCu49ESL._AC_UY128_.jpg",
      "bigPicUrl": "https://m.media-amazon.com/images/I/91jGCu49ESL._AC_UY512_.jpg",
      "title": "Milo the magnificent",
      "currency": "GBP",
      "price": null,
      "stars": null,
      "ratings": null
    }
  ]
}
```

</details>

##### `get_asin_keywords` — ASIN 近 7 天反查关键词

- id: `xydc:get_asin_keywords`
- 说明: 关键词、关键词类型数量、排名、自然及广告流量、流量获得率和增长率。
- 单次调用计费: 每返回 20 个关键词消耗 1 Credit，不足 20 个按 1 个计
- 计费核对: 消耗示例：返回 45 个关键词，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: ASIN reverse keyword list for the last 7 days; daily or weekly, billed per 20 keywords returned.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/research/list/period`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（8）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `page` | integer | 是 true | 页码 |  | schema |
| `pageSize` | integer | 是 true | 每页条数 |  | schema |
| `period` | string | 是 true | 最近周期 | 枚举: last7days | schema |
| `sort` | object | 否 false |  |  | schema |
| `sort.field` | string | 是 true | 排序字段 | 枚举: traffic / organicTraffic / advertisingTraffic / trafficAcquisitionRate / organicTrafficAcquisitionRate / advertisingTrafficAcquisitionRate / orRank / spRank | schema |
| `sort.order` | string | 是 true | 排序方向 | 枚举: asc / desc | schema |

**relatedRest 响应字段（25）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `list` | array<object> | 是 true | 数据列表 |  | schema |
| `list[].country` | string | 是 true | 国家 |  | schema |
| `list[].searchTerm` | string | 是 true | 关键词 |  | schema |
| `list[].ranks` | array<object> | 是 true | 展示位数据 |  | schema |
| `list[].ranks[].position` | string | 是 true |  | 枚举: or / sp / ac / sb / sbv / oor / sor | schema |
| `list[].ranks[].totalRank` | integer | 否 false | 总排名 |  | schema |
| `list[].ranks[].page` | integer | 是 true | 页码 |  | schema |
| `list[].ranks[].pageRank` | integer | 否 false | 页内排名 |  | schema |
| `list[].ranks[].rankTime` | string | 是 true | 排名时间（ISO 8601标准） |  | schema |
| `list[].trafficSummary` | object | 是 true | 流量数据 |  | schema |
| `list[].trafficSummary.traffic` | object | 是 true | 流量 |  | schema |
| `list[].trafficSummary.traffic.total` | integer | 是 true | 总流量 |  | schema |
| `list[].trafficSummary.traffic.organic` | integer | 是 true | 自然流量 |  | schema |
| `list[].trafficSummary.traffic.advertising` | integer | 是 true | 广告流量 |  | schema |
| `list[].trafficSummary.traffic.totalGrowthRate` | string | 否 false | 总流量增长率（环比） |  | schema |
| `list[].trafficSummary.traffic.organicGrowthRate` | string | 否 false | 自然流量增长率（环比） |  | schema |
| `list[].trafficSummary.traffic.advertisingGrowthRate` | string | 否 false | 广告流量增长率（环比） |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate` | object | 是 true | 流量获得率数据 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.total` | string | 是 true | 总流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.organic` | string | 是 true | 自然流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.advertising` | string | 是 true | 广告流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.totalGrowthRate` | string | 否 false | 总流量获得率增长率（环比） |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.organicGrowthRate` | string | 否 false | 自然流量获得率增长率（环比） |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.advertisingGrowthRate` | string | 否 false | 广告流量获得率增长率（环比） |  | schema |
| `total` | integer | 是 true | 总条数（1个关键词为1条） |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "asin": "B09XS7JWHH",
  "country": "US",
  "page": 1,
  "pageSize": 100,
  "period": "last7days",
  "sort": {
    "field": "advertisingTraffic",
    "order": "desc"
  }
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "list": [
    {
      "country": "US",
      "searchTerm": "sony headphones",
      "ranks": [
        {
          "position": "sp",
          "totalRank": 2,
          "page": 1,
          "pageRank": 2,
          "rankTime": "2025-07-12T08:01:01-07:00"
        },
        {
          "position": "sor",
          "page": 3,
          "rankTime": "2025-08-07T05:02:52-07:00"
        },
        {
          "position": "or",
          "totalRank": 8,
          "page": 1,
          "pageRank": 8,
          "rankTime": "2025-08-09T12:00:43-07:00"
        }
      ],
      "trafficSummary": {
        "traffic": {
          "total": 36523,
          "organic": 32448,
          "advertising": 4075,
          "totalGrowthRate": "-0.042823",
          "organicGrowthRate": "-0.148749",
          "advertisingGrowthRate": "103.487179"
        },
        "trafficAcquisitionRate": {
          "total": "0.490356",
          "organic": "0.436517",
          "advertising": "0.053839",
          "totalGrowthRate": "-0.103496",
          "organicGrowthRate": "-0.201146",
          "advertisingGrowthRate": "99.500002"
        }
      }
    },
    {
      "country": "US",
      "searchTerm": "airpods pro 2",
      "ranks": [
        {
          "position": "sor",
          "page": 1,
          "rankTime": "2025-08-03T11:01:42-07:00"
        },
        {
          "position": "or",
          "totalRank": 43,
          "page": 3,
          "pageRank": 11,
          "rankTime": "2025-07-14T05:02:53-07:00"
        },
        {
          "position": "sp",
          "totalRank": 5,
          "page": 1,
          "pageRank": 5,
          "rankTime": "2025-07-11T19:00:46-07:00"
        }
      ],
      "trafficSummary": {
        "traffic": {
          "total": 1323,
          "organic": 0,
          "advertising": 1323,
          "totalGrowthRate": "Infinity",
          "organicGrowthRate": "0.000000",
          "advertisingGrowthRate": "Infinity"
        },
        "trafficAcquisitionRate": {
          "total": "0.005357",
          "organic": "0.000000",
          "advertising": "0.005357",
          "totalGrowthRate": "Infinity",
          "organicGrowthRate": "0.000000",
          "advertisingGrowthRate": "Infinity"
        }
      }
    },
    {
      "country": "US",
      "searchTerm": "sony wh-1000xm5",
      "ranks": [
        {
          "position": "sp",
          "totalRank": 1,
          "page": 1,
          "pageRank": 1,
          "rankTime": "2025-08-03T09:07:51-07:00"
        },
        {
          "position": "sor",
          "page": 1,
          "rankTime": "2025-08-10T21:08:32-07:00"
        }
      ],
      "trafficSummary": {
        "traffic": {
          "total": 475,
          "organic": 0,
          "advertising": 475,
          "totalGrowthRate": "7.333333",
          "organicGrowthRate": "0.000000",
          "advertisingGrowthRate": "7.333333"
        },
        "trafficAcquisitionRate": {
          "total": "0.045313",
          "organic": "0.
…（完整内容见 JSON）
```

</details>

##### `get_asin_info_trends` — ASIN 商品信息日趋势

- id: `xydc:get_asin_info_trends`
- 说明: 每日评分、评分数、展示价、促销价、划线价、Prime 价及优惠信息。
- 单次调用计费: 每查询 10 天消耗 1 Credit，不足 10 天按 1 个计
- 计费核对: 消耗示例：查询 21 天，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Daily price/rating/ratings/coupon series; daily when price and review velocity are tracked.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/info/trends/daily`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `country` | string | 是 true |  |  | schema |
| `asin` | string | 是 true |  |  | schema |
| `startDate` | string | 是 true |  |  | schema |
| `endDate` | string | 是 true |  |  | schema |

**relatedRest 响应字段（15）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `trends` | array<object> | 是 true |  |  | schema |
| `trends[].date` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `trends[].ratings` | integer | 是 true | Ratings数量 |  | schema |
| `trends[].stars` | string | 是 true | Ratings评分 |  | schema |
| `trends[].priceDistribution` | object | 是 true | 价格及促销数据 |  | schema |
| `trends[].priceDistribution.display` | string | 是 true | 展示价格（非划线价） |  | schema |
| `trends[].priceDistribution.deal` | string | 是 true | Deal价格 |  | schema |
| `trends[].priceDistribution.strikethrough` | string | 是 true | 划线价 |  | schema |
| `trends[].priceDistribution.prime` | string | 是 true | Prime价格 |  | schema |
| `trends[].priceDistribution.promotion` | array<string> | 是 true | Promotion列表 |  | schema |
| `trends[].priceDistribution.coupon` | array<string> | 是 true | Coupon列表 |  | schema |
| `trends[].priceDistribution.subscribe` | array<string> | 是 true | Subscription列表 |  | schema |
| `trends[].priceDistribution.other` | array<string> | 是 true | 其它促销列表 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "country": "US",
  "asin": "B0DLFCN4J5",
  "startDate": "2025-05-01",
  "endDate": "2025-08-01"
}
```

</details>

##### `get_asin_info_change_trends` — ASIN 基础信息变动趋势

- id: `xydc:get_asin_info_change_trends`
- 说明: 商品标题、主图等基础信息的每日变更前后记录。
- 单次调用计费: 每查询 10 天消耗 1 Credit，不足 10 天按 1 个计
- 计费核对: 消耗示例：查询 21 天，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Daily title/main-image change log; weekly is usually enough.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/infoChange/trends/daily`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `startDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `endDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |

**relatedRest 响应字段（12）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `country` | string | 是 true | 国家 |  | schema |
| `asin` | string | 是 true | ASIN |  | schema |
| `trends` | array<object> | 是 true | 趋势 |  | schema |
| `trends[].date` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `trends[].previous` | object | 是 true |  |  | schema |
| `trends[].previous.title` | string | 是 true | 标题 |  | schema |
| `trends[].previous.image` | object | 是 true | 主图信息 |  | schema |
| `trends[].previous.image.url` | string | 是 true | 主图url |  | schema |
| `trends[].current` | object | 是 true |  |  | schema |
| `trends[].current.title` | string | 是 true | 标题 |  | schema |
| `trends[].current.image` | object | 是 true | 主图信息 |  | schema |
| `trends[].current.image.url` | string | 是 true | 主图url |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "country": "US",
  "asin": "B0DR3BRJZL",
  "startDate": "2025-07-09",
  "endDate": "2025-07-10"
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "country": "US",
  "asin": "B0DR3BRJZL",
  "trends": [
    {
      "date": "2025-07-09",
      "current": {
        "title": "Grelife 2025 AI Portable Silent Mini Bladeless Electric Waist Fan Rechargeable with LED Display & 40H Runtime, 5 Speed 10000RPM Cooling Personal Clip Fan, 33ft/s Wind Speed for Outdoor Work, Camping, Farm, Jobsite (Black)",
        "image": {
          "url": ""
        }
      },
      "previous": {
        "title": "Grelife 2025 AI Portable Waist Fan Rechargeable with LED Display & 40H Runtime,5 Speed 10000RPM Cooling Personal Clip Fan,33ft/s Wind Speed Neck fan for Outdoor Work,Camping,Farm,Jobsite(Black)",
        "image": {
          "url": ""
        }
      }
    },
    {
      "date": "2025-07-10",
      "current": {
        "title": "Grelife 2025 AI Portable Waist Fan Rechargeable with LED Display & 40H Runtime,5 Speed 10000RPM Cooling Personal Clip Fan,33ft/s Wind Speed Neck fan for Outdoor Work,Camping,Farm,Jobsite(Black)",
        "image": {
          "url": ""
        }
      },
      "previous": {
        "title": "Grelife 2025 AI Portable Silent Mini Bladeless Electric Waist Fan Rechargeable with LED Display & 40H Runtime, 5 Speed 10000RPM Cooling Personal Clip Fan, 33ft/s Wind Speed for Outdoor Work, Camping, Farm, Jobsite (Black)",
        "image": {
          "url": ""
        }
      }
    }
  ]
}
```

</details>

##### `get_asin_traffic_trends` — ASIN 日流量趋势

- id: `xydc:get_asin_traffic_trends`
- 说明: 每日自然、广告流量得分及 OR、SP、SB、SBV、OOR、SOR 分位置得分。
- 单次调用计费: 每查询 10 天消耗 1 Credit，不足 10 天按 1 个计
- 计费核对: 消耗示例：查询 21 天，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Daily traffic score trend with position split (OR/SP/SB/SBV/OOR/SOR); daily or 10-day windows.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/trafficScore/trend/daily`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `startDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `endDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |

**relatedRest 响应字段（14）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `trends` | array<object> | 是 true | 流量得分趋势 |  | schema |
| `trends[].date` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `trends[].summaryTrafficScore` | object | 是 true |  |  | schema |
| `trends[].summaryTrafficScore.organic` | integer | 是 true | 自然 |  | schema |
| `trends[].summaryTrafficScore.advertising` | integer | 是 true | 广告 |  | schema |
| `trends[].positionTrafficScore` | object | 是 true |  |  | schema |
| `trends[].positionTrafficScore.or` | integer | 是 true | 自然排名 |  | schema |
| `trends[].positionTrafficScore.sp` | integer | 是 true | SP广告 |  | schema |
| `trends[].positionTrafficScore.sb` | integer | 是 true | SB广告 |  | schema |
| `trends[].positionTrafficScore.sbv` | integer | 是 true | SBV广告 |  | schema |
| `trends[].positionTrafficScore.oor` | integer | 是 true | 其他自然推荐位 |  | schema |
| `trends[].positionTrafficScore.sor` | integer | 是 true | 其他广告推荐位 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "asin": "B09XS7JWHH",
  "country": "US",
  "startDate": "2025-06-01",
  "endDate": "2025-06-06"
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "asin": "B09XS7JWHH",
  "country": "US",
  "trends": [
    {
      "date": "2025-06-01",
      "summaryTrafficScore": {
        "organic": 1151,
        "advertising": 419
      },
      "positionTrafficScore": {
        "or": 1118,
        "sp": 0,
        "sb": 419,
        "sbv": 0,
        "oor": 33,
        "sor": 0
      }
    },
    {
      "date": "2025-06-02",
      "summaryTrafficScore": {
        "organic": 1197,
        "advertising": 180
      },
      "positionTrafficScore": {
        "or": 1162,
        "sp": 0,
        "sb": 180,
        "sbv": 0,
        "oor": 35,
        "sor": 0
      }
    },
    {
      "date": "2025-06-03",
      "summaryTrafficScore": {
        "organic": 1238,
        "advertising": 207
      },
      "positionTrafficScore": {
        "or": 1203,
        "sp": 0,
        "sb": 207,
        "sbv": 0,
        "oor": 35,
        "sor": 0
      }
    },
    {
      "date": "2025-06-04",
      "summaryTrafficScore": {
        "organic": 1243,
        "advertising": 393
      },
      "positionTrafficScore": {
        "or": 1210,
        "sp": 0,
        "sb": 393,
        "sbv": 0,
        "oor": 33,
        "sor": 0
      }
    },
    {
      "date": "2025-06-05",
      "summaryTrafficScore": {
        "organic": 886,
        "advertising": 388
      },
      "positionTrafficScore": {
        "or": 856,
        "sp": 0,
        "sb": 388,
        "sbv": 0,
        "oor": 30,
        "sor": 0
      }
    },
    {
      "date": "2025-06-06",
      "summaryTrafficScore": {
        "organic": 884,
        "advertising": 453
      },
      "positionTrafficScore": {
        "or": 854,
        "sp": 0,
        "sb": 453,
        "sbv": 0,
        "oor": 30,
        "sor": 0
      }
    }
  ]
}
```

</details>

##### `get_asin_traffic_trends_weekly` — ASIN 周流量得分趋势

- id: `xydc:get_asin_traffic_trends_weekly`
- 说明: 每周自然、广告流量得分及 OR、SP、SB、SBV、OOR、SOR 分位置得分。
- 单次调用计费: 每查询 4 周消耗 1 Credit，不足 4 周按 1 个计
- 计费核对: 消耗示例：查询 18 周，消耗 5 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Weekly traffic trend; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/trafficScore/trend/weekly`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（8）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `startWeek` | object | 是 true | 以7天为一个周期 |  | schema |
| `startWeek.startDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `startWeek.endDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `endWeek` | object | 是 true | 以7天为一个周期 |  | schema |
| `endWeek.startDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `endWeek.endDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |

**relatedRest 响应字段（16）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `trends` | array<object> | 是 true |  |  | schema |
| `trends[].week` | object | 是 true | 以7天为一个周期 |  | schema |
| `trends[].week.startDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `trends[].week.endDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `trends[].summaryTrafficScore` | object | 是 true |  |  | schema |
| `trends[].summaryTrafficScore.organic` | integer | 是 true | 自然 |  | schema |
| `trends[].summaryTrafficScore.advertising` | integer | 是 true | 广告 |  | schema |
| `trends[].positionTrafficScore` | object | 是 true |  |  | schema |
| `trends[].positionTrafficScore.or` | integer | 是 true | 自然排名 |  | schema |
| `trends[].positionTrafficScore.sp` | integer | 是 true | SP广告 |  | schema |
| `trends[].positionTrafficScore.sb` | integer | 是 true | SB广告 |  | schema |
| `trends[].positionTrafficScore.sbv` | integer | 是 true | SBV广告 |  | schema |
| `trends[].positionTrafficScore.oor` | integer | 是 true | 其他自然推荐位 |  | schema |
| `trends[].positionTrafficScore.sor` | integer | 是 true | 其他广告推荐位 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "asin": "B09XS7JWHH",
  "country": "US",
  "startWeek": {
    "startDate": "2025-05-26",
    "endDate": "2025-06-01"
  },
  "endWeek": {
    "startDate": "2025-06-30",
    "endDate": "2025-07-06"
  }
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "asin": "B09XS7JWHH",
  "country": "US",
  "trends": [
    {
      "week": {
        "startDate": "2025-05-26",
        "endDate": "2025-06-01"
      },
      "summaryTrafficScore": {
        "organic": 7902,
        "advertising": 3557
      },
      "positionTrafficScore": {
        "or": 7663,
        "sp": 408,
        "ac": 0,
        "er": 0,
        "sb": 2567,
        "sbv": 0,
        "hr": 0,
        "trb": 0,
        "cpf": 0,
        "oor": 234,
        "sor": 578
      }
    },
    {
      "dateRange": {
        "startDate": "2025-06-02",
        "endDate": "2025-06-08"
      },
      "summaryTrafficScore": {
        "organic": 7288,
        "advertising": 2574
      },
      "positionTrafficScore": {
        "or": 7063,
        "sp": 0,
        "ac": 0,
        "er": 0,
        "sb": 2571,
        "sbv": 0,
        "hr": 0,
        "trb": 0,
        "cpf": 0,
        "oor": 219,
        "sor": 0
      }
    },
    {
      "dateRange": {
        "startDate": "2025-06-09",
        "endDate": "2025-06-15"
      },
      "summaryTrafficScore": {
        "organic": 5768,
        "advertising": 2748
      },
      "positionTrafficScore": {
        "or": 5555,
        "sp": 0,
        "ac": 0,
        "er": 0,
        "sb": 2745,
        "sbv": 0,
        "hr": 0,
        "trb": 0,
        "cpf": 0,
        "oor": 207,
        "sor": 0
      }
    },
    {
      "dateRange": {
        "startDate": "2025-06-16",
        "endDate": "2025-06-22"
      },
      "summaryTrafficScore": {
        "organic": 6265,
        "advertising": 1761
      },
      "positionTrafficScore": {
        "or": 6054,
        "sp": 204,
        "ac": 0,
        "er": 0,
        "sb": 1427,
        "sbv": 0,
        "hr": 0,
        "trb": 0,
        "cpf": 0,
        "oor": 203,
        "sor": 127
      }
    },
    {
      "dateRange": {
        "startDate": "2025-06-23",
        "endDate": "2025-06-29"
      },
      "summaryTrafficScore": {
        "organic": 5731,
        "advertising": 1177
      },
      "positionTrafficScore": {
        "or": 5508,
        "sp": 0,
        "ac": 0,
        "er": 0,
        "sb": 1175,
        "sbv": 0,
        "hr": 0,
        "trb": 0,
        "cpf": 0,
        "oor": 216,
        "sor": 0
      }
    },
    {
      "dateRange": {
        "startDate": "2025-06-30",
        "endDate": "2025-07-06"
      },
      "summaryTrafficScore": {
        "organic": 4853,
        "advertising": 5380
      },
      "positionTrafficScore": {
        "or": 4618,
        "sp": 553,
        "ac": 0,
        "er": 0,
        "sb": 4612,
        "sbv": 0,
        "hr": 0,
        "trb": 0,
        "cpf": 0,
        "oor": 229,
        "sor": 210
      }
    }
  ]
}
```

</details>

##### `get_asin_traffic_trends_monthly` — ASIN 月流量得分趋势

- id: `xydc:get_asin_traffic_trends_monthly`
- 说明: 每月自然、广告流量得分及 OR、SP、SB、SBV、OOR、SOR 分位置得分。
- 单次调用计费: 每查询 1 个月消耗 1 Credit
- 计费核对: 消耗示例：查询 6 个月，消耗 6 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Monthly traffic trend; monthly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/trafficScore/trend/monthly`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true |  |  | schema |
| `country` | string | 是 true |  |  | schema |
| `startMonth` | string | 是 true | 月份日期 YYYY-MM | 例: 2025-06 | schema |
| `endMonth` | string | 是 true | 月份日期 YYYY-MM | 例: 2025-06 | schema |

**relatedRest 响应字段（14）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `trends` | array<object> | 是 true |  |  | schema |
| `trends[].date` | string | 是 true | 月份日期 YYYY-MM | 例: 2025-06 | schema |
| `trends[].summaryTrafficScore` | object | 是 true |  |  | schema |
| `trends[].summaryTrafficScore.organic` | integer | 是 true | 自然 |  | schema |
| `trends[].summaryTrafficScore.advertising` | integer | 是 true | 广告 |  | schema |
| `trends[].positionTrafficScore` | object | 是 true |  |  | schema |
| `trends[].positionTrafficScore.or` | integer | 是 true | 自然排名 |  | schema |
| `trends[].positionTrafficScore.sp` | integer | 是 true | SP广告 |  | schema |
| `trends[].positionTrafficScore.sb` | integer | 是 true | SB广告 |  | schema |
| `trends[].positionTrafficScore.sbv` | integer | 是 true | SBV广告 |  | schema |
| `trends[].positionTrafficScore.oor` | integer | 是 true | 其他自然推荐位 |  | schema |
| `trends[].positionTrafficScore.sor` | integer | 是 true | 其他广告推荐位 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "asin": "B09XS7JWHH",
  "country": "US",
  "startMonth": "2025-05",
  "endMonth": "2025-06"
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "asin": "B09XS7JWHH",
  "country": "US",
  "trends": [
    {
      "date": "2025-05",
      "summaryTrafficScore": {
        "organic": 19718,
        "advertising": 12728
      },
      "positionTrafficScore": {
        "or": 18739,
        "sp": 606,
        "ac": 0,
        "er": 0,
        "sb": 11324,
        "sbv": 0,
        "hr": 0,
        "trb": 0,
        "cpf": 0,
        "oor": 948,
        "sor": 777
      }
    },
    {
      "date": "2025-06",
      "summaryTrafficScore": {
        "organic": 26837,
        "advertising": 8840
      },
      "positionTrafficScore": {
        "or": 25899,
        "sp": 212,
        "ac": 0,
        "er": 0,
        "sb": 8482,
        "sbv": 0,
        "hr": 0,
        "trb": 0,
        "cpf": 0,
        "oor": 907,
        "sor": 131
      }
    }
  ]
}
```

</details>

##### `get_asin_ad_change_trends` — ASIN 广告变化趋势

- id: `xydc:get_asin_ad_change_trends`
- 说明: 每日新观测到的广告活动 ID、名称和广告类型。
- 单次调用计费: 每查询 10 天消耗 1 Credit，不足 10 天按 1 个计
- 计费核对: 消耗示例：查询 21 天，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Daily ad campaign add/remove events; daily, cheap signal of competitor ad activity.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/advertisingChange/trends/daily`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `startDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `endDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |

**relatedRest 响应字段（12）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `trends` | array<object> | 是 true | 趋势 |  | schema |
| `trends[].date` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `trends[].added` | array<object> | 是 true | 新增广告活动 |  | schema |
| `trends[].added[].campaignId` | string | 是 true | 广告活动id |  | schema |
| `trends[].added[].campaignName` | string | 是 true | 广告活动名 |  | schema |
| `trends[].added[].campaignType` | string | 是 true | 广告类型 | 枚举: sp / sb / sbv | schema |
| `trends[].removed` | array<object> | 是 true | 停止广告活动 |  | schema |
| `trends[].removed[].campaignId` | string | 是 true | 广告活动id |  | schema |
| `trends[].removed[].campaignName` | string | 是 true | 广告活动名 |  | schema |
| `trends[].removed[].campaignType` | string | 是 true | 广告类型 | 枚举: sp / sb / sbv | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "country": "US",
  "asin": "B0DR3BRJZL",
  "startDate": "2025-04-27",
  "endDate": "2025-04-29"
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "asin": "B0DR3BRJZL",
  "country": "US",
  "trends": [
    {
      "date": "2025-04-27",
      "added": [
        {
          "campaignId": "A08974722PNZN1JDAA5SI",
          "campaignName": "SP活动-A5SI",
          "campaignType": "sp"
        }
      ],
      "removed": []
    },
    {
      "date": "2025-04-28",
      "added": [
        {
          "campaignId": "A030319038WZLIGKCLQ55",
          "campaignName": "SP活动-LQ55",
          "campaignType": "sp"
        }
      ],
      "removed": []
    },
    {
      "date": "2025-04-29",
      "added": [
        {
          "campaignId": "A02517703FL8FY3FX414A",
          "campaignName": "SP活动-414A",
          "campaignType": "sp"
        },
        {
          "campaignId": "A095667514IL702KQFE1Z",
          "campaignName": "SP活动-FE1Z",
          "campaignType": "sp"
        },
        {
          "campaignId": "A0082125KRACTKBHRCRD",
          "campaignName": "SP活动-RCRD",
          "campaignType": "sp"
        }
      ],
      "removed": []
    }
  ]
}
```

</details>

##### `get_asin_bsr_trends` — ASIN BSR 类目排名趋势

- id: `xydc:get_asin_bsr_trends`
- 说明: 类目层级、类目名称及每日 BSR 排名变化。
- 单次调用计费: 每查询 10 天消耗 1 Credit，不足 10 天按 1 个计
- 计费核对: 消耗示例：查询 21 天，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Daily BSR trend; daily for monitor ASINs.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/bsrInfo/trends/daily`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `country` | string | 是 true |  | 枚举: US / CA / MX / BR / UK / DE / FR / ES / IT / JP | schema |
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `startDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `endDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |

**relatedRest 响应字段（11）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `categoryTree` | array<object> | 是 true |  |  | schema |
| `categoryTree[].categoryId` | string | 是 true |  |  | schema |
| `categoryTree[].name` | string | 是 true |  |  | schema |
| `categoryTree[].root` | boolean | 是 true | true：类目为大类，false：类目为小类 |  | schema |
| `trends` | array<object> | 是 true |  |  | schema |
| `trends[].date` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `trends[].values` | array<object> | 是 true |  |  | schema |
| `trends[].values[].categoryId` | string | 是 true |  |  | schema |
| `trends[].values[].rank` | integer | 是 true |  |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "country": "US",
  "asin": "B0DR3BRJZL",
  "startDate": "2025-04-27",
  "endDate": "2025-04-29"
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "country": "US",
  "asin": "B0DR3BRJZL",
  "categoryTree": [
    {
      "categoryId": "3737621",
      "name": "Pedestal Fans",
      "root": false
    },
    {
      "categoryId": "2206275011",
      "name": "Home & Kitchen",
      "root": true
    },
    {
      "categoryId": "3303867011",
      "name": "Personal Fans",
      "root": false
    },
    {
      "categoryId": "1055398",
      "name": "Home & Kitchen",
      "root": true
    },
    {
      "categoryId": "3737601",
      "name": "Household Fans",
      "root": false
    }
  ],
  "trends": [
    {
      "date": "2025-04-27",
      "values": [
        {
          "categoryId": "1055398",
          "rank": 7827
        },
        {
          "categoryId": "3303867011",
          "rank": 64
        }
      ]
    },
    {
      "date": "2025-04-28",
      "values": [
        {
          "categoryId": "1055398",
          "rank": 6719
        },
        {
          "categoryId": "3303867011",
          "rank": 58
        }
      ]
    },
    {
      "date": "2025-04-29",
      "values": [
        {
          "categoryId": "1055398",
          "rank": 5092
        },
        {
          "categoryId": "3303867011",
          "rank": 51
        }
      ]
    }
  ]
}
```

</details>

##### `get_asin_orders_last_30_days` — ASIN 近 30 天订单量

- id: `xydc:get_asin_orders_last_30_days`
- 说明: 批量返回当前近 30 天订单量。
- 单次调用计费: 每查询 5 个 ASIN 消耗 1 Credit，不足 5 个按 1 个计
- 计费核对: 消耗示例：查询 12 个 ASIN，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: 30-day order estimate; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/orders`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（3）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asins` | array<string> | 是 true | ASIN数组 |  | schema |
| `asins[]` | string | 未说明 null | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |

**relatedRest 响应字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `entities` | array<object> | 是 true |  |  | schema |
| `entities[].asin` | string | 否 false | ASIN | 例: B06XZTZ7GB | schema |
| `entities[].orders` | integer | 否 false | 订单量 |  | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "asins": [
    "B0DR3BRJZL",
    "B0DR393GJ6"
  ],
  "country": "US"
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "entities": [
    {
      "asin": "B0DR3BRJZL",
      "orders": 1000
    }
  ],
  "country": "US"
}
```

</details>

##### `get_asin_order_trends` — ASIN 月订单量趋势

- id: `xydc:get_asin_order_trends`
- 说明: 指定月份范围内的月订单量变化。
- 单次调用计费: 每查询 6 个月消耗 1 Credit，不足 6 个月按 1 个计
- 计费核对: 消耗示例：查询 7 个月，消耗 2 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Monthly order trend; monthly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/orders/trends`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `startMonth` | string | 是 true | 月份日期 YYYY-MM | 例: 2025-06 | schema |
| `endMonth` | string | 是 true | 月份日期 YYYY-MM | 例: 2025-06 | schema |

**relatedRest 响应字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `trends` | array<object> | 是 true | 趋势 |  | schema |
| `trends[].date` | string | 是 true | 月份日期 YYYY-MM | 例: 2025-06 | schema |
| `trends[].orders` | integer | 是 true | 订单量 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "asin": "B09XS7JWHH",
  "country": "US",
  "startMonth": "2025-05",
  "endMonth": "2025-06"
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "asin": "B09XS7JWHH",
  "country": "US",
  "trends": [
    {
      "date": "2025-05",
      "orders": 1000
    },
    {
      "date": "2025-06",
      "orders": 2000
    }
  ]
}
```

</details>

##### `get_asin_variations` — ASIN 变体关系

- id: `xydc:get_asin_variations`
- 说明: 父 ASIN、子 ASIN 列表、变体维度、各子体的变体属性及更新时间。
- 单次调用计费: 每次查询固定消耗 5 Credits
- 计费核对: 消耗示例：查询 1 次，消耗 5 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Parent/child variation map; weekly, needed to attribute child-level data.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/variations`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（2）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |

**relatedRest 响应字段（6）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `parentAsin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `childAsins` | array<string> | 是 true |  |  | schema |
| `childAsins[]` | string | 未说明 null | ASIN | 例: B06XZTZ7GB | schema |
| `lastUpdatedTime` | string | 是 true |  |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "asin": "B0B2RM68G2",
  "country": "AU"
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "asin": "B0BRKPVZB4",
  "country": "US",
  "parentAsin": "B0DPKTP76X",
  "childAsins": [
    "B0BRKPVZB4",
    "B0BRKQDS3S",
    "B0BRKPK85W",
    "B0BX5DKMBJ",
    "B0BX5BBM9M"
  ],
  "lastUpdatedTime": "2025-10-28 19:54:08"
}
```

</details>

##### `get_asin_keywords_monthly` — ASIN 月度反查关键词

- id: `xydc:get_asin_keywords_monthly`
- 说明: 按月返回关键词、关键词类型数量、排名、自然及广告流量与流量获得率。
- 单次调用计费: 每返回 20 个关键词消耗 1 Credit，不足 20 个按 1 个计
- 计费核对: 消耗示例：返回 45 个关键词，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Monthly reverse keywords; monthly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asins/research/list/monthly`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（9）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `page` | integer | 是 true | 页码 |  | schema |
| `pageSize` | integer | 是 true | 每页条数 |  | schema |
| `startMonth` | string | 是 true | 月份日期 YYYY-MM | 例: 2025-06 | schema |
| `endMonth` | string | 是 true | 月份日期 YYYY-MM | 例: 2025-06 | schema |
| `sort` | object | 否 false |  |  | schema |
| `sort.field` | string | 是 true | 排序字段 | 枚举: traffic / organicTraffic / advertisingTraffic / trafficAcquisitionRate / organicTrafficAcquisitionRate / advertisingTrafficAcquisitionRate / orRank / spRank | schema |
| `sort.order` | string | 是 true | 排序方向 | 枚举: asc / desc | schema |

**relatedRest 响应字段（19）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `list` | array<object> | 是 true | 数据列表 |  | schema |
| `list[].country` | string | 是 true | 国家 |  | schema |
| `list[].searchTerm` | string | 是 true | 关键词 |  | schema |
| `list[].ranks` | array<object> | 是 true | 展示位数据 |  | schema |
| `list[].ranks[].position` | string | 是 true |  | 枚举: or / sp / ac / sb / sbv / oor / sor | schema |
| `list[].ranks[].totalRank` | integer | 否 false | 总排名 |  | schema |
| `list[].ranks[].page` | integer | 是 true | 页码 |  | schema |
| `list[].ranks[].pageRank` | integer | 否 false | 页内排名 |  | schema |
| `list[].ranks[].rankTime` | string | 是 true | 排名时间（ISO 8601标准） |  | schema |
| `list[].trafficSummary` | object | 是 true | 流量数据 |  | schema |
| `list[].trafficSummary.traffic` | object | 是 true | 流量 |  | schema |
| `list[].trafficSummary.traffic.total` | integer | 是 true | 总流量 |  | schema |
| `list[].trafficSummary.traffic.organic` | integer | 是 true | 自然流量 |  | schema |
| `list[].trafficSummary.traffic.advertising` | integer | 是 true | 广告流量 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate` | object | 是 true | 流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.total` | string | 是 true | 总流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.organic` | string | 是 true | 自然流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.advertising` | string | 是 true | 广告流量获得率 |  | schema |
| `total` | integer | 是 true | 总条数（1个关键词为1条） |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "asin": "B0DR3BRJZL",
  "country": "US",
  "page": 1,
  "pageSize": 10,
  "startMonth": "2025-06",
  "endMonth": "2025-06",
  "sort": {
    "field": "traffic",
    "order": "desc"
  }
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "list": [
    {
      "country": "US",
      "searchTerm": "personal fan",
      "ranks": [
        {
          "position": "or",
          "totalRank": 75,
          "page": 2,
          "pageRank": 27,
          "rankTime": "2025-06-30T23:02:13-07:00"
        },
        {
          "position": "sp",
          "totalRank": 5,
          "page": 1,
          "pageRank": 5,
          "rankTime": "2025-06-20T11:01:11-07:00"
        },
        {
          "position": "sor",
          "page": 1,
          "rankTime": "2025-06-20T11:01:11-07:00"
        }
      ],
      "trafficSummary": {
        "traffic": {
          "total": 86251,
          "organic": 83510,
          "advertising": 2741
        },
        "trafficAcquisitionRate": {
          "total": "0.407961",
          "organic": "0.392899",
          "advertising": "0.015062"
        }
      }
    },
    {
      "country": "US",
      "searchTerm": "portable fan",
      "ranks": [
        {
          "position": "or",
          "totalRank": 133,
          "page": 3,
          "pageRank": 41,
          "rankTime": "2025-06-30T21:02:17-07:00"
        },
        {
          "position": "sp",
          "totalRank": 22,
          "page": 3,
          "pageRank": 1,
          "rankTime": "2025-06-25T09:00:27-07:00"
        },
        {
          "position": "sor",
          "page": 2,
          "rankTime": "2025-06-20T11:05:33-07:00"
        },
        {
          "position": "sbv",
          "page": 1,
          "rankTime": "2025-06-27T19:03:14-07:00"
        }
      ],
      "trafficSummary": {
        "traffic": {
          "total": 58164,
          "organic": 53189,
          "advertising": 4975
        },
        "trafficAcquisitionRate": {
          "total": "0.061961",
          "organic": "0.057086",
          "advertising": "0.004874"
        }
      }
    },
    {
      "country": "US",
      "searchTerm": "waist fan",
      "ranks": [
        {
          "position": "or",
          "totalRank": 25,
          "page": 1,
          "pageRank": 25,
          "rankTime": "2025-06-30T23:03:56-07:00"
        },
        {
          "position": "sp",
          "totalRank": 15,
          "page": 3,
          "pageRank": 3,
          "rankTime": "2025-06-28T06:02:00-07:00"
        },
        {
          "position": "sor",
          "page": 1,
          "rankTime": "2025-06-20T01:02:06-07:00"
        }
      ],
      "trafficSummary": {
        "traffic": {
          "total": 47792,
          "organic": 46028,
          "advertising": 1764
        },
        "trafficAcquisitionRate": {
          "total": "0.600718",
          "organic": "0.571345",
          "advertising": "0.029373"
        }
      }
    },
    {
      "country": "US",
      "searchTerm": "belt fan",
      "ranks": [
        {
          "position": "or",
          "totalRank": 21,
          "page": 1,
          "pageRank": 21,
          "rankTime": "2025-06-30T23:03:40-07:00"
        },
        {
          "position": "sp",
  
…（完整内容见 JSON）
```

</details>

##### `get_asin_keywords_daily` — ASIN 日级反查关键词

- id: `xydc:get_asin_keywords_daily`
- 说明: 指定日期范围内的关键词、关键词类型数量、排名、自然及广告流量和流量获得率。
- 单次调用计费: 每返回 20 个关键词消耗 1 Credit，不足 20 个按 1 个计；无返回结果不消耗
- 计费核对: 消耗示例：返回 41 个关键词，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Daily-level reverse keywords; daily where the day granularity is required.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_parent_asin_keywords` — 父体近 7 天反查关键词

- id: `xydc:get_parent_asin_keywords`
- 说明: 父体下全部子体的关键词覆盖与类型数量、相关性得分、排名、流量及流量获得率。
- 单次调用计费: 每返回 20 个关键词消耗 5 Credits，不足 20 个按 1 批计；无返回结果不消耗
- 计费核对: 消耗示例：返回 41 个关键词，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Parent-level 7-day reverse keywords; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_parent_asin_keywords_monthly` — 父体月度反查关键词

- id: `xydc:get_parent_asin_keywords_monthly`
- 说明: 按月返回父体下全部子体的关键词覆盖与类型数量、相关性得分、排名、流量及流量获得率。
- 单次调用计费: 每返回 20 个关键词消耗 5 Credits，不足 20 个按 1 批计；无返回结果不消耗
- 计费核对: 消耗示例：返回 41 个关键词，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Parent-level monthly reverse keywords; monthly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_multi_asin_keyword_comparison` — 多 ASIN 近 7 天关键词对比

- id: `xydc:get_multi_asin_keyword_comparison`
- 说明: 最多 20 个 ASIN 的关键词覆盖与类型数量、相关性得分、排名、流量及流量获得率对比。
- 单次调用计费: 每返回 20 个关键词消耗 5 Credits，不足 20 个按 1 批计；无返回结果不消耗
- 计费核对: 消耗示例：返回 41 个关键词，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: 7-day keyword comparison across several ASINs; weekly, good for a fixed competitor set.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_multi_asin_keyword_comparison_monthly` — 多 ASIN 月度关键词对比

- id: `xydc:get_multi_asin_keyword_comparison_monthly`
- 说明: 最多 20 个 ASIN 在指定月份范围内的关键词覆盖与类型数量、相关性得分、排名、流量及流量获得率对比。
- 单次调用计费: 每返回 20 个关键词消耗 5 Credits，不足 20 个按 1 批计；无返回结果不消耗
- 计费核对: 消耗示例：返回 41 个关键词，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Monthly multi-ASIN keyword comparison; monthly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_asin_keyword_count_trends` — ASIN 关键词数量日趋势

- id: `xydc:get_asin_keyword_count_trends`
- 说明: 每日自然及广告关键词数量、排名区间、头部与中长尾词数量和自然流量获得率分布。
- 单次调用计费: 每 10 个实际返回的 ASIN 日期点消耗 1 Credit，不足 10 个按 1 个计
- 计费核对: 消耗示例：2 个 ASIN 实际返回 11 天，共 22 个日期点，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Daily count of ranking keywords per ASIN; daily, small and trend-friendly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_keyword_info` — 关键词基础市场指标

- id: `xydc:get_keyword_info`
- 说明: 周搜索量、ABA 报告排名、竞争难度、点击转化率、自然位滚动率、CPC 及头部 ASIN 份额。
- 单次调用计费: 每查询 10 个关键词消耗 1 Credit，不足 10 个按 1 个计
- 计费核对: 消耗示例：查询 12 个关键词，消耗 2 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Keyword base market metrics (search volume, difficulty, suggested bid); weekly per tracked keyword set.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/searchTerms/info`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（6）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `searchTerms` | array<string> | 是 true | 关键词列表 |  | schema |
| `searchTerms[]` | string | 未说明 null | 关键词 | 例: usb c cable | schema |
| `sort` | object | 是 true |  |  | schema |
| `sort.field` | string | 是 true |  | 枚举: clickConversionRate / searchTermCompetitiveDifficulty / organicRotation / searchFrequencyRank / weeklySearchVolume | schema |
| `sort.order` | string | 是 true |  | 枚举: asc / desc | schema |

**relatedRest 响应字段（19）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `list` | array<object> | 是 true | 数据列表 |  | schema |
| `list[].searchTerm` | string | 是 true | 关键词 | 例: usb c cable | schema |
| `list[].clickConversionRate` | string | 是 true | 点击转化率(均值) |  | schema |
| `list[].competitiveDifficulty` | integer | 是 true | 竞争难度 |  | schema |
| `list[].abaReport` | object | 是 true | ABA报告 |  | schema |
| `list[].abaReport.reportFromDate` | string | 是 true | 周报告开始日-周日（YYYY-MM-DD格式） |  | schema |
| `list[].abaReport.reportToDate` | string | 是 true | 周报告结束日-周六（YYYY-MM-DD格式） |  | schema |
| `list[].abaReport.searchFrequencyRank` | integer | 是 true | 关键词排名 |  | schema |
| `list[].abaReport.weeklySearchVolume` | integer | 是 true | 周搜索量 |  | schema |
| `list[].abaReport.topAsins` | array<object> | 是 true | Top3Asins |  | schema |
| `list[].abaReport.topAsins[].asin` | string | 是 true | ASIN |  | schema |
| `list[].abaReport.topAsins[].clickShare` | string | 是 true | 点击份额 |  | schema |
| `list[].abaReport.topAsins[].conversionShare` | string | 是 true | 转化份额 |  | schema |
| `list[].organicRotation` | string | 是 true | 自然滚动率 |  | schema |
| `list[].costPerClick` | object | 是 true | 建议竞价 |  | schema |
| `list[].costPerClick.value` | string | 是 true | 建议竞价 |  | schema |
| `list[].costPerClick.minSuggestedBid` | string | 是 true | 最小建议竞价 |  | schema |
| `list[].costPerClick.maxSuggestedBid` | string | 是 true | 最大建议竞价 |  | schema |
| `total` | integer | 是 true | 总条数（1个关键词为1条） |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "country": "US",
  "searchTerms": [
    "usb c cable",
    "usb"
  ],
  "sort": {
    "field": "weeklySearchVolume",
    "order": "desc"
  }
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "list": [
    {
      "searchTerm": "usb c cable",
      "clickConversionRate": "0.494941",
      "competitiveDifficulty": 76,
      "organicRotation": "2.200000",
      "abaReport": {
        "reportFromDate": "2026-05-10",
        "reportToDate": "2026-05-16",
        "searchFrequencyRank": 655,
        "weeklySearchVolume": 125591,
        "topAsins": [
          {
            "asin": "B088NMR44C",
            "clickShare": "0.120",
            "conversionShare": "0.074"
          },
          {
            "asin": "B0CG1LGWR6",
            "clickShare": "0.102",
            "conversionShare": "0.074"
          },
          {
            "asin": "B0CFQ5T5F6",
            "clickShare": "0.057",
            "conversionShare": "0.041"
          }
        ]
      },
      "costPerClick": {
        "value": "1.97",
        "minSuggestedBid": "1.51",
        "maxSuggestedBid": "2.43"
      }
    },
    {
      "searchTerm": "usb",
      "clickConversionRate": "0.361822",
      "competitiveDifficulty": 89,
      "organicRotation": "2.200000",
      "abaReport": {
        "reportFromDate": "2026-05-10",
        "reportToDate": "2026-05-16",
        "searchFrequencyRank": 12249,
        "weeklySearchVolume": 12594,
        "topAsins": [
          {
            "asin": "B07GN6CGDF",
            "clickShare": "0.152",
            "conversionShare": "0.167"
          },
          {
            "asin": "B015CH1PJU",
            "clickShare": "0.135",
            "conversionShare": "0.118"
          },
          {
            "asin": "B0B6148YKN",
            "clickShare": "0.102",
            "conversionShare": "0.062"
          }
        ]
      },
      "costPerClick": {
        "value": "5.23",
        "minSuggestedBid": "3.81",
        "maxSuggestedBid": "6.42"
      }
    }
  ],
  "total": 2
}
```

</details>

##### `get_keyword_asin_analysis` — 关键词近 7 天的 ASIN 列表

- id: `xydc:get_keyword_asin_analysis`
- 说明: 竞争 ASIN、商品信息、排名、自然及广告流量、增长率、流量获得率和流量占比。
- 单次调用计费: 每返回 20 个 ASIN 消耗 1 Credit，不足 20 个按 1 个计
- 计费核对: 消耗示例：返回 45 个 ASIN，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: ASINs ranking on one keyword for the last 7 days; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/searchTerms/analysis/list/period`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（8）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `searchTerm` | string | 是 true | 关键词 | 例: usb c cable | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `page` | integer | 是 true | 页码 |  | schema |
| `pageSize` | integer | 是 true | 每页条数 |  | schema |
| `period` | string | 是 true | 最近周期 | 枚举: last7days | schema |
| `sort` | object | 是 true |  |  | schema |
| `sort.field` | string | 是 true | 排序字段 | 枚举: traffic / organicTraffic / advertisingTraffic / trafficAcquisitionRate / organicTrafficAcquisitionRate / advertisingTrafficAcquisitionRate / orRank / spRank / trafficRatio | schema |
| `sort.order` | string | 是 true | 排序方向 | 枚举: asc / desc | schema |

**relatedRest 响应字段（39）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `list` | array<object> | 是 true | 数据列表 |  | schema |
| `list[].country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `list[].asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `list[].ranks` | array<object> | 是 true | 排名数据 |  | schema |
| `list[].ranks[].position` | string | 是 true |  | 枚举: or / sp / ac / sb / sbv / oor / sor | schema |
| `list[].ranks[].totalRank` | integer | 否 false | 总排名 |  | schema |
| `list[].ranks[].page` | integer | 是 true | 页码 |  | schema |
| `list[].ranks[].pageRank` | integer | 否 false | 页内排名 |  | schema |
| `list[].ranks[].rankTime` | string | 是 true | 排名时间（ISO 8601标准） |  | schema |
| `list[].trafficSummary` | object | 是 true | 流量数据 |  | schema |
| `list[].trafficSummary.traffic` | object | 是 true | 流量 |  | schema |
| `list[].trafficSummary.traffic.total` | integer | 是 true | 总流量 |  | schema |
| `list[].trafficSummary.traffic.organic` | integer | 是 true | 自然流量 |  | schema |
| `list[].trafficSummary.traffic.advertising` | integer | 是 true | 广告流量 |  | schema |
| `list[].trafficSummary.traffic.totalGrowthRate` | string | 否 false | 总流量增长率 |  | schema |
| `list[].trafficSummary.traffic.organicGrowthRate` | string | 否 false | 自然流量增长率 |  | schema |
| `list[].trafficSummary.traffic.advertisingGrowthRate` | string | 否 false | 广告流量增长率 |  | schema |
| `list[].trafficSummary.trafficRatio` | object | 是 true | 占词总流量比例 |  | schema |
| `list[].trafficSummary.trafficRatio.total` | string | 是 true | 总流量的比例值 |  | schema |
| `list[].trafficSummary.trafficRatio.organic` | string | 是 true | 自然流量的比例值 |  | schema |
| `list[].trafficSummary.trafficRatio.advertising` | string | 是 true | 广告流量的比例值 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate` | object | 是 true | 流量获取率相关数据 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.total` | string | 是 true | 总流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.organic` | string | 是 true | 自然流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.advertising` | string | 是 true | 广告流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.totalGrowthRate` | string | 否 false | 总流量获得率增长率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.organicGrowthRate` | string | 否 false | 自然流量获得率增长率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.advertisingGrowthRate` | string | 否 false | 广告流量获得率增长率 |  | schema |
| `list[].asinInfo` | object | 是 true | ASIN信息 |  | schema |
| `list[].asinInfo.country` | string | 是 true | 商品所在国家 |  | schema |
| `list[].asinInfo.asin` | string | 是 true | 商品ASIN |  | schema |
| `list[].asinInfo.amazonUrl` | string | 是 true | 商品在亚马逊上的URL |  | schema |
| `list[].asinInfo.picUrl` | string | 是 true | 商品图片的URL |  | schema |
| `list[].asinInfo.currency` | string | 是 true | 价格货币单位 |  | schema |
| `list[].asinInfo.price` | number | 是 true | 商品价格 |  | schema |
| `list[].asinInfo.ratings` | integer | 是 true | 用户评价数量 |  | schema |
| `list[].asinInfo.stars` | number | 是 true | 商品星级评分 |  | schema |
| `list[].asinInfo.title` | string | 是 true | 商品标题 |  | schema |
| `total` | integer | 是 true | 总数 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

##### `get_keyword_analysis_monthly` — 关键词月度竞争格局

- id: `xydc:get_keyword_analysis_monthly`
- 说明: 按月返回竞争 ASIN、商品信息、排名、自然及广告流量、流量获得率和流量占比。
- 单次调用计费: 每返回 20 个 ASIN 消耗 1 Credit，不足 20 个按 1 个计
- 计费核对: 消耗示例：返回 45 个 ASIN，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Monthly keyword competition layout; monthly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/searchTerms/analysis/list/monthly`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（9）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `page` | integer | 是 true | 页码 |  | schema |
| `sort` | object | 是 true |  |  | schema |
| `sort.field` | string | 是 true | 排序字段 | 枚举: traffic / organicTraffic / advertisingTraffic / trafficAcquisitionRate / organicTrafficAcquisitionRate / advertisingTrafficAcquisitionRate / orRank / spRank / trafficRatio | schema |
| `sort.order` | string | 是 true | 排序方向 | 枚举: asc / desc | schema |
| `pageSize` | integer | 是 true | 每页条数 |  | schema |
| `searchTerm` | string | 是 true | 关键词 | 例: usb c cable | schema |
| `startMonth` | string | 是 true | 月份日期 YYYY-MM | 例: 2025-06 | schema |
| `endMonth` | string | 是 true | 月份日期 YYYY-MM | 例: 2025-06 | schema |

**relatedRest 响应字段（39）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `list` | array<object> | 是 true | 数据列表 |  | schema |
| `list[].country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `list[].asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `list[].ranks` | array<object> | 是 true | 排名数据 |  | schema |
| `list[].ranks[].position` | string | 是 true |  | 枚举: or / sp / ac / sb / sbv / oor / sor | schema |
| `list[].ranks[].totalRank` | integer | 否 false | 总排名 |  | schema |
| `list[].ranks[].page` | integer | 是 true | 页码 |  | schema |
| `list[].ranks[].pageRank` | integer | 否 false | 页内排名 |  | schema |
| `list[].ranks[].rankTime` | string | 是 true | 排名时间（ISO 8601标准） |  | schema |
| `list[].trafficSummary` | object | 是 true | 流量数据 |  | schema |
| `list[].trafficSummary.traffic` | object | 是 true | 流量 |  | schema |
| `list[].trafficSummary.traffic.total` | integer | 是 true | 总流量 |  | schema |
| `list[].trafficSummary.traffic.organic` | integer | 是 true | 自然流量 |  | schema |
| `list[].trafficSummary.traffic.advertising` | integer | 是 true | 广告流量 |  | schema |
| `list[].trafficSummary.traffic.totalGrowthRate` | string | 否 false | 总流量增长率 |  | schema |
| `list[].trafficSummary.traffic.organicGrowthRate` | string | 否 false | 自然流量增长率 |  | schema |
| `list[].trafficSummary.traffic.advertisingGrowthRate` | string | 否 false | 广告流量增长率 |  | schema |
| `list[].trafficSummary.trafficRatio` | object | 是 true | 占词总流量比例 |  | schema |
| `list[].trafficSummary.trafficRatio.total` | string | 是 true | 总流量的比例值 |  | schema |
| `list[].trafficSummary.trafficRatio.organic` | string | 是 true | 自然流量的比例值 |  | schema |
| `list[].trafficSummary.trafficRatio.advertising` | string | 是 true | 广告流量的比例值 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate` | object | 是 true | 流量获取率相关数据 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.total` | string | 是 true | 总流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.organic` | string | 是 true | 自然流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.advertising` | string | 是 true | 广告流量获得率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.totalGrowthRate` | string | 否 false | 总流量获得率增长率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.organicGrowthRate` | string | 否 false | 自然流量获得率增长率 |  | schema |
| `list[].trafficSummary.trafficAcquisitionRate.advertisingGrowthRate` | string | 否 false | 广告流量获得率增长率 |  | schema |
| `list[].asinInfo` | object | 是 true | ASIN信息 |  | schema |
| `list[].asinInfo.country` | string | 是 true | 商品所在国家 |  | schema |
| `list[].asinInfo.asin` | string | 是 true | 商品ASIN |  | schema |
| `list[].asinInfo.amazonUrl` | string | 是 true | 商品在亚马逊上的URL |  | schema |
| `list[].asinInfo.picUrl` | string | 是 true | 商品图片的URL |  | schema |
| `list[].asinInfo.currency` | string | 是 true | 价格货币单位 |  | schema |
| `list[].asinInfo.price` | number | 是 true | 商品价格 |  | schema |
| `list[].asinInfo.ratings` | integer | 是 true | 用户评价数量 |  | schema |
| `list[].asinInfo.stars` | number | 是 true | 商品星级评分 |  | schema |
| `list[].asinInfo.title` | string | 是 true | 商品标题 |  | schema |
| `total` | integer | 是 true | 总数 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

##### `get_keyword_aba_trends` — 关键词 ABA 周趋势

- id: `xydc:get_keyword_aba_trends`
- 说明: 报告周期、ABA 报告排名、周搜索量及头部 ASIN 点击和转化份额。
- 单次调用计费: 关键词数量 × 周数，每 20 组数据消耗 1 Credit
- 计费核对: 消耗示例：5 个关键词查询 12 周，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Weekly ABA search-volume trend (up to 52 weeks); weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/searchTerms/abaReport/trends/weekly`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（9）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `searchTerms` | array<string> | 是 true | 关键词列表 |  | schema |
| `searchTerms[]` | string | 未说明 null | 关键词 | 例: usb c cable | schema |
| `startWeek` | object | 是 true | 以7天为一个周期 |  | schema |
| `startWeek.startDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `startWeek.endDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `endWeek` | object | 是 true | 以7天为一个周期 |  | schema |
| `endWeek.startDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `endWeek.endDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |

**relatedRest 响应字段（19）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `entities` | array<object> | 是 true |  |  | schema |
| `entities[].country` | object | 是 true | 国家 |  | schema |
| `entities[].searchTerm` | string | 是 true | 关键词 | 例: usb c cable | schema |
| `entities[].trends` | array<object> | 是 true | ABA数据趋势 |  | schema |
| `entities[].trends[].reportFromDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `entities[].trends[].reportToDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `entities[].trends[].searchFrequencyRank` | integer | 是 true | 关键词排名 |  | schema |
| `entities[].trends[].weeklySearchVolume` | integer | 是 true | 周搜索量 |  | schema |
| `entities[].trends[].searchTermCompetitiveDifficulty` | integer | 是 true | 竞争难度 |  | schema |
| `entities[].trends[].organicRotationRate` | string | 是 true | 自然滚动率 |  | schema |
| `entities[].trends[].adjustedClickConversionRate` | string | 是 true | 点击转化率(均值) |  | schema |
| `entities[].trends[].topAsins` | array<object> | 是 true | Top3Asins |  | schema |
| `entities[].trends[].topAsins[].asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `entities[].trends[].topAsins[].clickShare` | string | 是 true | 点击份额 |  | schema |
| `entities[].trends[].topAsins[].conversionShare` | string | 是 true | 转化份额 |  | schema |
| `entities[].trends[].cpc` | object | 是 true | CPC（每次点击成本） |  | schema |
| `entities[].trends[].cpc.value` | string | 是 true | CPC 值；无数据时为 null。 |  | schema |
| `entities[].trends[].cpc.min` | string | 是 true | 最低建议出价；无数据时为 null。 |  | schema |
| `entities[].trends[].cpc.max` | string | 是 true | 最高建议出价；无数据时为 null。 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "country": "US",
  "searchTerms": [
    "sony"
  ],
  "startWeek": {
    "startDate": "2025-07-06",
    "endDate": "2025-07-12"
  },
  "endWeek": {
    "startDate": "2025-07-13",
    "endDate": "2025-07-19"
  }
}
```

</details>

##### `find_related_keywords` — 以词找词

- id: `xydc:find_related_keywords`
- 说明: 相关词与长尾词、匹配类型、搜索与竞争指标、Top3 ASIN 份额；传入参考 ASIN 时提供相关性得分和分层。
- 单次调用计费: 每返回 20 个关键词消耗 1 Credit；传入参考 ASIN 时每 20 个消耗 5 Credits，均向上取整；无结果不消耗
- 计费核对: 消耗示例：返回 21 个词，基础查询消耗 2 Credits；带参考 ASIN 消耗 10 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Seed-word expansion; on demand.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_keyword_organic_replay` — 关键词自然放映机

- id: `xydc:get_keyword_organic_replay`
- 说明: US、UK、DE 站点指定关键词在一天内最多 24 小时的自然排名、AC、OOR 位置、页码、页内排名和 ASIN。
- 单次调用计费: 每查询 1 个关键词的 1 天自然位消耗 15 Credits；整日无数据不消耗
- 计费核对: 消耗示例：查询 1 个关键词的 1 天自然位，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Hourly organic rank replay for US/UK/DE; on demand or daily for a small keyword set.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `find_keyword_opportunities` — 发现关键词机会

- id: `xydc:find_keyword_opportunities`
- 说明: 按类目与指标筛选关键词，返回所选周的搜索、竞争、Top3 份额指标及全部可用 ABA 历史趋势。
- 单次调用计费: 每实际返回 1 个关键词消耗 10 Credits，附带趋势不另收费；无结果不消耗
- 计费核对: 消耗示例：返回 50 个关键词，消耗 500 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Keyword opportunity screening by category/volume/ABA/CPC; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_keyword_advertising_replay` — 关键词广告放映机

- id: `xydc:get_keyword_advertising_replay`
- 说明: US、UK、DE 站点指定关键词在一天内最多 24 小时的广告位、页码、页内排名、ASIN 和广告信息。
- 单次调用计费: 每查询 1 个关键词的 1 天广告位固定消耗 15 Credits
- 计费核对: 消耗示例：查询 1 个关键词的 1 天广告位，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Hourly ad-position replay; on demand while debugging a campaign window.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_asin_keyword_traffic_trends` — ASIN + 关键词日流量趋势

- id: `xydc:get_asin_keyword_traffic_trends`
- 说明: 每日自然、广告流量及 OR、SP、SB、SBV、OOR、SOR 分位置流量和获得率。
- 单次调用计费: 每查询 5 天消耗 1 Credit，不足 5 天按 1 个计
- 计费核对: 消耗示例：查询 12 天，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Daily ASIN x keyword traffic trend; weekly per keyword set.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asinSearchTerms/traffic/trend/daily`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `searchTerm` | string | 是 true | 关键词 | 例: usb c cable | schema |
| `startDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `endDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |

**relatedRest 响应字段（22）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `searchTerm` | string | 是 true | 关键词 | 例: usb c cable | schema |
| `trends` | array<object> | 是 true | 词流量趋势 |  | schema |
| `trends[].date` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `trends[].summaryTraffic` | object | 是 true |  |  | schema |
| `trends[].summaryTraffic.organic` | integer | 是 true | 自然 |  | schema |
| `trends[].summaryTraffic.advertising` | integer | 是 true | 广告 |  | schema |
| `trends[].positionTraffic` | object | 是 true |  |  | schema |
| `trends[].positionTraffic.or` | integer | 是 true | 自然排名 |  | schema |
| `trends[].positionTraffic.sp` | integer | 是 true | SP广告 |  | schema |
| `trends[].positionTraffic.sb` | integer | 是 true | SB广告 |  | schema |
| `trends[].positionTraffic.sbv` | integer | 是 true | SBV广告 |  | schema |
| `trends[].positionTraffic.oor` | integer | 是 true | 其他自然推荐位 |  | schema |
| `trends[].positionTraffic.sor` | integer | 是 true | 其他广告推荐位 |  | schema |
| `trends[].positionTrafficAcquisitionRate` | object | 是 true |  |  | schema |
| `trends[].positionTrafficAcquisitionRate.or` | number | 是 true | 自然排名 |  | schema |
| `trends[].positionTrafficAcquisitionRate.sp` | number | 是 true | SP广告 |  | schema |
| `trends[].positionTrafficAcquisitionRate.sb` | number | 是 true | SB广告 |  | schema |
| `trends[].positionTrafficAcquisitionRate.sbv` | number | 是 true | SBV广告 |  | schema |
| `trends[].positionTrafficAcquisitionRate.oor` | number | 是 true | 其他自然推荐位 |  | schema |
| `trends[].positionTrafficAcquisitionRate.sor` | number | 是 true | 其他广告推荐位 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "asin": "B09XS7JWHH",
  "country": "US",
  "searchTerm": "sony headphones",
  "startDate": "2025-06-01",
  "endDate": "2025-06-06"
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "country": "US",
  "asin": "B09XS7JWHH",
  "searchTerm": "sony headphones",
  "trends": [
    {
      "date": {
        "startDate": "2025-06-01",
        "endDate": "2025-06-01"
      },
      "summaryTraffic": {
        "organic": 0,
        "advertising": 232
      },
      "positionTraffic": {
        "or": 0,
        "sp": 0,
        "sb": 232,
        "sbv": 0,
        "oor": 0,
        "sor": 0
      },
      "positionTrafficAcquisitionRate": {
        "or": 0,
        "sp": 0,
        "sb": 0.029166667,
        "sbv": 0,
        "oor": 0,
        "sor": 0
      }
    },
    {
      "date": {
        "startDate": "2025-06-02",
        "endDate": "2025-06-02"
      },
      "summaryTraffic": {
        "organic": 0,
        "advertising": 166
      },
      "positionTraffic": {
        "or": 0,
        "sp": 0,
        "sb": 166,
        "sbv": 0,
        "oor": 0,
        "sor": 0
      },
      "positionTrafficAcquisitionRate": {
        "or": 0,
        "sp": 0,
        "sb": 0.020833334,
        "sbv": 0,
        "oor": 0,
        "sor": 0
      }
    },
    {
      "date": {
        "startDate": "2025-06-03",
        "endDate": "2025-06-03"
      },
      "summaryTraffic": {
        "organic": 0,
        "advertising": 9
      },
      "positionTraffic": {
        "or": 0,
        "sp": 0,
        "sb": 9,
        "sbv": 0,
        "oor": 0,
        "sor": 0
      },
      "positionTrafficAcquisitionRate": {
        "or": 0,
        "sp": 0,
        "sb": 0.0010416667,
        "sbv": 0,
        "oor": 0,
        "sor": 0
      }
    },
    {
      "date": {
        "startDate": "2025-06-04",
        "endDate": "2025-06-04"
      },
      "summaryTraffic": {
        "organic": 0,
        "advertising": 58
      },
      "positionTraffic": {
        "or": 0,
        "sp": 0,
        "sb": 58,
        "sbv": 0,
        "oor": 0,
        "sor": 0
      },
      "positionTrafficAcquisitionRate": {
        "or": 0,
        "sp": 0,
        "sb": 0.0072916667,
        "sbv": 0,
        "oor": 0,
        "sor": 0
      }
    },
    {
      "date": {
        "startDate": "2025-06-05",
        "endDate": "2025-06-05"
      },
      "summaryTraffic": {
        "organic": 0,
        "advertising": 38
      },
      "positionTraffic": {
        "or": 0,
        "sp": 0,
        "sb": 38,
        "sbv": 0,
        "oor": 0,
        "sor": 0
      },
      "positionTrafficAcquisitionRate": {
        "or": 0,
        "sp": 0,
        "sb": 0.0052083335,
        "sbv": 0,
        "oor": 0,
        "sor": 0
      }
    },
    {
      "date": {
        "startDate": "2025-06-06",
        "endDate": "2025-06-06"
      },
      "summaryTraffic": {
        "organic": 0,
        "advertising": 0
      },
      "positionTraffic": {
        "or": 0,
        "sp": 0,
        "sb": 0,
        "sbv": 0,
        "oor": 0,
        "sor": 0
      },
      "positionTrafficAcquisitionRate": {
        "or": 0,
        "sp": 0,
        "sb": 0,
        "sbv": 0,
     
…（完整内容见 JSON）
```

</details>

##### `get_asin_keyword_rank_trends` — ASIN + 关键词日排名趋势

- id: `xydc:get_asin_keyword_rank_trends`
- 说明: 指定 ASIN 在关键词下的自然位、广告位或推荐位日排名。
- 单次调用计费: 每查询 5 天消耗 1 Credit，不足 5 天按 1 个计
- 计费核对: 消耗示例：查询 12 天，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 契约更新（2026-10-29）：经授权 tools/list 已取得本工具完整 MCP schema，见 [官方工具定义](./mcp/xydc-keyword-rank-tool.json) 和 [监控接入说明](./keyword-monitoring.md)。下方空 MCP 字段表保留旧目录快照，不再代表本工具契约未知；REST 仍为独立契约。未调用收费业务工具。
- 监控建议: Daily ASIN x keyword rank trend; daily for a small keyword set.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asinSearchTerms/rank/trends/daily`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `searchTerm` | string | 是 true | 关键词 | 例: usb c cable | schema |
| `startDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `endDate` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |

**relatedRest 响应字段（10）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `searchTerm` | string | 是 true | 关键词 | 例: usb c cable | schema |
| `trends` | array<object> | 是 true | 排名趋势数据 |  | schema |
| `trends[].date` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |
| `trends[].displayPositions` | array<object> | 是 true | 各个位置排名数据 |  | schema |
| `trends[].displayPositions[].displayPosition` | string | 是 true |  | 例: or；枚举: or / sp / sb / sbv / oor / sor | schema |
| `trends[].displayPositions[].page` | integer | 是 true | 页码 |  | schema |
| `trends[].displayPositions[].pageRank` | integer | 否 false | 页内排名 |  | schema |
| `trends[].displayPositions[].totalRank` | integer | 否 false | 总排名 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "asin": "B0DR3BRJZL",
  "country": "US",
  "searchTerm": "belt fan",
  "startDate": "2025-07-26",
  "endDate": "2025-07-27"
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "asin": "B0DR3BRJZL",
  "country": "US",
  "searchTerm": "belt fan",
  "trends": [
    {
      "date": "2025-07-26",
      "displayPositions": [
        {
          "displayPosition": "or",
          "page": 1,
          "pageRank": 14,
          "totalRank": 14
        },
        {
          "displayPosition": "sp",
          "page": 1,
          "pageRank": 14,
          "totalRank": 14
        },
        {
          "displayPosition": "sb",
          "page": 10
        },
        {
          "displayPosition": "sbv",
          "page": 10
        },
        {
          "displayPosition": "oor",
          "page": 10
        },
        {
          "displayPosition": "sor",
          "page": 10
        }
      ]
    },
    {
      "date": "2025-07-27",
      "displayPositions": [
        {
          "displayPosition": "or",
          "page": 1,
          "pageRank": 14,
          "totalRank": 14
        },
        {
          "displayPosition": "sp",
          "page": 1,
          "pageRank": 14,
          "totalRank": 14
        },
        {
          "displayPosition": "sb",
          "page": 10
        },
        {
          "displayPosition": "sbv",
          "page": 10
        },
        {
          "displayPosition": "oor",
          "page": 10
        },
        {
          "displayPosition": "sor",
          "page": 10
        }
      ]
    }
  ]
}
```

</details>

##### `get_asin_keyword_rank_hourly` — ASIN + 关键词小时级排名

- id: `xydc:get_asin_keyword_rank_hourly`
- 说明: 指定日期内每小时的展示位置、页码、页内排名和总排名。
- 单次调用计费: 每查询 1 天固定消耗 3 Credits
- 计费核对: 消耗示例：查询 1 天（24 小时），消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing、xydc-openapi-doc
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 相关官方 REST 字段单独展示，不构成 MCP 契约。
- 监控建议: Hourly rank for US/UK/DE; only for short ad/rank investigations, it is not a daily monitoring call.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**relatedRest —— 该工具在官方 REST v2 文档中的字段（不是 MCP tools/list 的结构）**

- REST 端点: `POST /v1/asinSearchTerms/rank/trends/hourly`
- 来源: `xydc-openapi-doc`
- 说明: 官方 REST v2 字段、schema 与示例，仅作独立参考；不是 MCP tools/list 契约，不反推 MCP 参数或响应。

**relatedRest 请求字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `searchTerm` | string | 是 true | 关键词 | 例: usb c cable | schema |
| `date` | string | 是 true | 日期 YYYY-MM-DD格式 | 例: 2025-06-06 | schema |

**relatedRest 响应字段（10）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | string | 是 true | ASIN | 例: B06XZTZ7GB | schema |
| `country` | string | 是 true | 国家 | 例: US；枚举: US / CA / MX / BR / UK / DE / ES / IT / FR / JP / AU / SA / AE | schema |
| `searchTerm` | string | 是 true | 关键词 | 例: usb c cable | schema |
| `trends` | array<object> | 是 true | 排名趋势数据 |  | schema |
| `trends[].date` | string | 是 true | 小时日期 yyyy-MM-dd'T'HH:mm:ssxxx |  | schema |
| `trends[].displayPositions` | array<object> | 是 true | 各个位置排名数据 |  | schema |
| `trends[].displayPositions[].displayPosition` | string | 是 true |  | 例: or；枚举: or / sp / sb / sbv / oor / sor | schema |
| `trends[].displayPositions[].page` | integer | 否 false | 页码 |  | schema |
| `trends[].displayPositions[].pageRank` | integer | 否 false | 页内排名 |  | schema |
| `trends[].displayPositions[].totalRank` | integer | 否 false | 总排名 |  | schema |

原始 `requestSchema` / `responseSchema` 与示例保存在 JSON 的 `relatedRest` 中（已去掉 Apifox 私有键与内联示例）。

<details><summary>relatedRest 请求示例（原文）</summary>

```json
{
  "asin": "B06XZTZ7GB",
  "country": "US",
  "searchTerm": "usb c cable",
  "date": "2025-06-06"
}
```

</details>

<details><summary>relatedRest 响应示例（原文，节选以 3000 字符为限）</summary>

```json
{
  "asin": "B0DR3BRJZL",
  "country": "US",
  "searchTerm": "belt fan",
  "trends": [
    {
      "date": "2025-07-10T00:00:00.000-07:00",
      "displayPositions": [
        {
          "displayPosition": "or",
          "page": 1,
          "pageRank": 14,
          "totalRank": 14
        },
        {
          "displayPosition": "sp",
          "page": 1,
          "pageRank": 14,
          "totalRank": 14
        },
        {
          "displayPosition": "sb",
          "page": 10
        },
        {
          "displayPosition": "sbv",
          "page": 10
        },
        {
          "displayPosition": "oor",
          "page": 10
        },
        {
          "displayPosition": "sor",
          "page": 10
        }
      ]
    },
    {
      "date": "2025-07-10T01:00:00.000-07:00",
      "displayPositions": [
        {
          "displayPosition": "or",
          "page": 1,
          "pageRank": 13,
          "totalRank": 13
        },
        {
          "displayPosition": "sp",
          "page": 1,
          "pageRank": 12,
          "totalRank": 12
        },
        {
          "displayPosition": "sb",
          "page": 10
        },
        {
          "displayPosition": "sbv",
          "page": 10
        },
        {
          "displayPosition": "oor",
          "page": 10
        },
        {
          "displayPosition": "sor",
          "page": 10
        }
      ]
    },
    {
      "date": "2025-07-10T02:00:00.000-07:00",
      "displayPositions": [
        {
          "displayPosition": "or",
          "page": 1,
          "pageRank": 15,
          "totalRank": 15
        },
        {
          "displayPosition": "sp",
          "page": 1,
          "pageRank": 15,
          "totalRank": 15
        },
        {
          "displayPosition": "sb",
          "page": 10
        },
        {
          "displayPosition": "sbv",
          "page": 10
        },
        {
          "displayPosition": "oor",
          "page": 10
        },
        {
          "displayPosition": "sor",
          "page": 10
        }
      ]
    },
    {
      "date": "2025-07-10T03:00:00.000-07:00",
      "displayPositions": [
        {
          "displayPosition": "or",
          "page": 1,
          "pageRank": 14,
          "totalRank": 14
        },
        {
          "displayPosition": "sp",
          "page": 1,
          "pageRank": 13,
          "totalRank": 13
        },
        {
          "displayPosition": "sb",
          "page": 10
        },
        {
          "displayPosition": "sbv",
          "page": 10
        },
        {
          "displayPosition": "oor",
          "page": 10
        },
        {
          "displayPosition": "sor",
          "page": 10
        }
      ]
    }
  ]
}
```

</details>


##### `search_products` — 按条件筛选商品

- id: `xydc:search_products`
- 说明: 按类目、价格、销量、评分、上架天数和流量结构筛选代表商品，返回商品指标及可用历史趋势。
- 单次调用计费: 每实际返回 1 个代表 ASIN 消耗 1 Credit；无结果不消耗
- 计费核对: 消耗示例：返回 20 个代表 ASIN，消耗 20 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Condition-based product filter (price, sales, rating, launch age, traffic mix); weekly discovery.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `discover_breakout_products` — 发现潜力爆款

- id: `xydc:discover_breakout_products`
- 说明: 按站点和可选一级类目发现潜力爆款，每批最多 10 个代表 ASIN，附近 30 天销量、类目增长对比、历史趋势和周次数余额。
- 单次调用计费: 每实际返回 1 个代表 ASIN 消耗 10 Credits；每次成功调用计 1 次周次数，空结果不消耗 Credits 但仍计次数；上限与刷新时间以 quota 为准
- 计费核对: 消耗示例：返回 10 个代表 ASIN，消耗 100 Credits，并计 1 次周次数。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Breakout candidate batches (max 10 per batch); weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `search_market_insight_categories` — 搜索类目

- id: `xydc:search_market_insight_categories`
- 说明: 提供匹配类目的名称、完整路径、代表 ASIN 数量与可用状态，帮助确定目标市场。
- 单次调用计费: 不计费
- 计费核对: 消耗示例：搜索 1 次类目，消耗 0 Credit。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Category search for the category-insight tools; reference data.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `generate_category_insight_resource` — 生成类目洞察资源

- id: `xydc:generate_category_insight_resource`
- 说明: 生成选定站点和类目的洞察资源，供商品榜单、关键词、市场趋势与竞争分析使用。
- 单次调用计费: 每次独立成功调用消耗 500 Credits，命中已有资源也计费
- 计费核对: 消耗示例：成功调用 1 次，消耗 500 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Builds a category-insight resource id; run before category drill-downs.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_sales_ranking` — 类目销量榜

- id: `xydc:get_category_sales_ranking`
- 说明: 提供月度、年度及滚动周期的代表 ASIN 销量榜，结合销量、销售额、价格与评分筛选畅销商品和对标竞品。
- 单次调用计费: 每返回 5 个代表 ASIN 消耗 5 Credits，不足 5 个向上取整
- 计费核对: 消耗示例：返回 12 个代表 ASIN，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Category sales ranking (month/year/30-day/12-month); weekly or monthly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_new_release_ranking` — 类目新品榜

- id: `xydc:get_category_new_release_ranking`
- 说明: 按上架天数筛选商品，查看其销量、销售额、价格与评分表现，寻找值得关注的新品。
- 单次调用计费: 每返回 5 个代表 ASIN 消耗 5 Credits，不足 5 个向上取整
- 计费核对: 消耗示例：返回 12 个代表 ASIN，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Category new-release ranking; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_surging_ranking` — 类目飙升榜

- id: `xydc:get_category_surging_ranking`
- 说明: 提供代表 ASIN 飙升榜，结合销量增长、价格与评分表现，发现增长较快的商品和潜力竞品。
- 单次调用计费: 每返回 5 个代表 ASIN 消耗 5 Credits，不足 5 个向上取整
- 计费核对: 消耗示例：返回 12 个代表 ASIN，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Category surging ranking; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_keyword_analysis` — 类目关键词分析

- id: `xydc:get_category_keyword_analysis`
- 说明: 提供所选月份和相关度的关键词分析汇总、指标分布与历史趋势，评估类目搜索需求和关键词竞争情况。
- 单次调用计费: 每次调用消耗 5 Credits，附带趋势不额外计费
- 计费核对: 消耗示例：查询 1 次关键词分析，消耗 5 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Category keyword analysis; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_keywords` — 类目关键词列表

- id: `xydc:get_category_keywords`
- 说明: 提供类目关键词及搜索量、ABA 排名、CPC、转化率、竞争难度等指标与历史趋势，为 Listing 布局和广告选词提供依据。
- 单次调用计费: 每返回 20 个关键词消耗 1 Credit，不足 20 个向上取整
- 计费核对: 消耗示例：返回 45 个关键词，消耗 3 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Category keyword list; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_market_size_trends` — 类目市场规模趋势

- id: `xydc:get_category_market_size_trends`
- 说明: 提供类目完整历史月度销售趋势及近 30 天汇总，观察市场规模、需求变化与增长空间。
- 单次调用计费: 每 6 个月历史趋势消耗 5 Credits，不足 6 个月向上取整；近 30 天不额外计费
- 计费核对: 消耗示例：返回 24 个月历史趋势及近 30 天汇总，消耗 20 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Category market-size trend; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_seasonality` — 类目季节性分析

- id: `xydc:get_category_seasonality`
- 说明: 提供类目旺淡季划分、销售对比与需求预测，为上新、备货和推广节奏提供参考。
- 单次调用计费: 每次成功调用消耗 5 Credits
- 计费核对: 消耗示例：成功查询 1 次，消耗 5 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Category seasonality; monthly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_new_release_opportunity_trends` — 类目新品机会分析

- id: `xydc:get_category_new_release_opportunity_trends`
- 说明: 提供新品机会分析汇总、商品列表与历史趋势，观察新品市场表现，评估进入机会。
- 单次调用计费: 每 6 个月趋势消耗 5 Credits，不足 6 个月向上取整；附带列表和周期不额外计费
- 计费核对: 消耗示例：返回 24 个月趋势，消耗 20 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: New-release opportunity trend; monthly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_price_segment_trends` — 类目价格带分析

- id: `xydc:get_category_price_segment_trends`
- 说明: 提供低、中、高价格带的价格范围、品牌、代表 ASIN、评分与历史趋势，对比各价格带的市场表现和竞争情况。
- 单次调用计费: 三个价格带合计每 6 个不同月份消耗 5 Credits，不足 6 个月向上取整
- 计费核对: 消耗示例：三个价格带覆盖 24 个不同月份，合计消耗 20 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Price-segment trend; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_primary_asin_children` — 代表 ASIN 子体列表

- id: `xydc:get_primary_asin_children`
- 说明: 提供单个代表 ASIN 下的子 ASIN 列表与完整销售趋势，支持按周期和价格带查看，分析各子体的市场表现。
- 单次调用计费: 每返回 20 个子 ASIN 消耗 5 Credits，不足 20 个向上取整
- 计费核对: 消耗示例：返回 45 个子 ASIN，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Children of a representative ASIN; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_primary_asins` — 类目代表 ASIN 列表

- id: `xydc:get_category_primary_asins`
- 说明: 提供类目或指定价格带的代表 ASIN 列表与完整销售趋势，筛选目标商品并跟踪竞品表现。
- 单次调用计费: 每返回 5 个代表 ASIN 消耗 5 Credits，不足 5 个向上取整
- 计费核对: 消耗示例：返回 12 个代表 ASIN，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Representative ASIN list per category; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_brand_market_size` — 类目品牌市场规模

- id: `xydc:get_category_brand_market_size`
- 说明: 提供月度或近 30 天的品牌市场规模列表与历史趋势，比较各价格带的品牌表现和竞争格局。
- 单次调用计费: 每返回 5 个品牌消耗 5 Credits，不足 5 个向上取整
- 计费核对: 消耗示例：返回 12 个品牌，消耗 15 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Brand market size in a category; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_brand_sales_trends` — 类目品牌销售趋势

- id: `xydc:get_category_brand_sales_trends`
- 说明: 提供指定品牌的完整历史月度销售趋势及近 30 天汇总，对比品牌增长变化与竞争态势。
- 单次调用计费: （最大历史月份数 + 1）÷ 6 向上取整 × 请求品牌数 × 2 Credits；近 30 天折算 1 个月
- 计费核对: 消耗示例：最大历史 24 个月，请求 2 个品牌，消耗 20 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Brand sales trend in a category; monthly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


##### `get_category_review_analysis` — 类目评分与评价数量分析

- id: `xydc:get_category_review_analysis`
- 说明: 提供星级和评价数量分布及各自的历史趋势，分析类目的口碑结构与评价积累门槛。
- 单次调用计费: 每次成功调用合计消耗 5 Credits
- 计费核对: 消耗示例：成功查询 1 次合并分析，消耗 5 Credits。调用后约 5–15 分钟计费，以最终账单明细为准。官方公开计费页，本轮核对（2026-10-27）；未执行调用。
- 计费来源: [xydc-mcp-billing](https://platform.xydc.com/docs/billing)
- 来源: xydc-mcp-billing
- 缺口: 官方 MCP 字段 schema 尚未取得；未调用 tools/list，请求与响应字段留空，不表示无参数或无响应。 没有对应的公开 REST 字段参考。
- 监控建议: Category rating/review-count analysis; weekly.

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


### 卖家精灵

##### `asin_detail` — 商品详情

- id: `sellersprite:asin_detail`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `asin_detail`）
- 说明: 按 ASIN 批量查询商品的基础资料，一次最多 20 个。
- 单次调用计费: 每次调用扣 1 次，与查询的 ASIN 个数无关（1–20 个都是 1 次）。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 查多个商品时请一次传入，最多 20 个，只扣 1 次。
  - 若希望裁剪后的结果仍包含 ASIN，请在 includeFields 中选 asin。
  - reviewCount 是评分人数（页面上的 X ratings），totalReview 是带文字的评论数，口径不同。
  - 逐条看 resultStatus：某个 ASIN 没有数据时返回一条 no_data 占位，不影响其他 ASIN。
  - 缺省字段包含 variationList（子体清单）。显式裁剪字段时，按需选回该字段。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `asins` | string[] | true | 待查询的 ASIN 列表，1～20 个；最少 1 项，最多 20 项 | documentation | sellersprite-mcp-interface |
| `marketplace` | string | true | 站点代码；可选值：DE、AE、IN、JP、IT、MX、FR、ES、SA、BR、SE、AU、SG、UK、PL、US、CA、TR、NL | documentation | sellersprite-mcp-interface |
| `includeFields` | string[] | false | 同成本输出字段裁剪。不传或为空时返回默认字段集。 可选值为 asin、marketplace、title、highlight、brand、categoryId、categoryPath、price、currency、rating、reviewCount、totalReview、bsr、seller、fulfillment、parentAsin、dimensions、weight、availableDate、recordUpdatedAt、variationList、imageUrl、zoomImageUrl、bullets、overviews、badges、lqs、coupon、subcategories、asinUrl、brandUrl、bsrId、bsrLabel、firstRatingDate、primePrice、deliveryPrice、questions、variantRatings、variantReviews、sellers、skuList、createdTime。 最多 42 项。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（52）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `items` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].bsr` | integer / null | 未说明 | BSR | documentation | sellersprite-mcp-interface |
| `items[].seller` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].seller.name` | string / null | 未说明 | 卖家名称 | documentation | sellersprite-mcp-interface |
| `items[].seller.type` | string | 未说明 | 卖家类型：AMZ、FBA、FBM、NA；可选值：AMZ、FBA、FBM、NA | documentation | sellersprite-mcp-interface |
| `items[].seller.id` | string / null | 未说明 | Buy Box 卖家 ID | documentation | sellersprite-mcp-interface |
| `items[].parentAsin` | string / null | 未说明 | 父 ASIN；无父体或未采集时为 null | documentation | sellersprite-mcp-interface |
| `items[].marketplace` | string / null | 未说明 | 站点 | documentation | sellersprite-mcp-interface |
| `items[].categoryPath` | string[] / null | 未说明 | 类目路径 | documentation | sellersprite-mcp-interface |
| `items[].rating` | number / null | 未说明 | 评分 | documentation | sellersprite-mcp-interface |
| `items[].weight` | string / null | 未说明 | 商品重量原文（数据源采集文本，含单位）；未采集时为 null | documentation | sellersprite-mcp-interface |
| `items[].availableDate` | string / null | 未说明 | 上架日期，格式 yyyy-MM-dd；未采集时为 null | documentation | sellersprite-mcp-interface |
| `items[].title` | string / null | 未说明 | 标题 | documentation | sellersprite-mcp-interface |
| `items[].resultStatus` | string | 未说明 | 逐条结果状态：success=命中并返回数据；no_data=未命中占位行；可选值：success、no_data | documentation | sellersprite-mcp-interface |
| `items[].reviewCount` | integer / null | 未说明 | 评分人数（ratings，页面 X ratings）；非文字评论数 | documentation | sellersprite-mcp-interface |
| `items[].price` | number / null | 未说明 | 当前价格 | documentation | sellersprite-mcp-interface |
| `items[].asin` | string / null | 未说明 | ASIN | documentation | sellersprite-mcp-interface |
| `items[].currency` | string / null | 未说明 | 币种 | documentation | sellersprite-mcp-interface |
| `items[].fulfillment` | string | 未说明 | 履约方式：FBA 或 FBM；可选值：FBA、FBM | documentation | sellersprite-mcp-interface |
| `items[].brand` | string / null | 未说明 | 品牌 | documentation | sellersprite-mcp-interface |
| `items[].variationList` | object[] / null | 未说明 | 子体变体清单（asin + attribute）；非多变体、未采集或子体清单缺失时为 null 或空数组 | documentation | sellersprite-mcp-interface |
| `items[].variationList[].attribute` | string / null | 未说明 | 规格，如 Color: Red | documentation | sellersprite-mcp-interface |
| `items[].variationList[].asin` | string / null | 未说明 | 子体 ASIN | documentation | sellersprite-mcp-interface |
| `items[].categoryId` | string / null | 未说明 | 类目节点 | documentation | sellersprite-mcp-interface |
| `items[].totalReview` | integer / null | 未说明 | 带文字的评论总数（页面 with reviews）；页面显示 10K+ 时入库为上限 10000，超过 1 万仅表示 >=10000 | documentation | sellersprite-mcp-interface |
| `items[].dimensions` | string / null | 未说明 | 商品尺寸原文（数据源采集文本，含单位）；未采集时为 null | documentation | sellersprite-mcp-interface |
| `items[].variantReviews` | integer / null | 未说明 | 变体评论数份额（子体 reviews）。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].skuList` | string[] / null | 未说明 | SKU 列表。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].questions` | integer / null | 未说明 | 问答数量。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].recordUpdatedAt` | string / null | 未说明 | 详情记录最后更新时间，格式 yyyy-MM-dd HH:mm:ss。时区为服务端本地时区。 | documentation | sellersprite-mcp-interface |
| `items[].lqs` | integer / null | 未说明 | Listing 质量分（LQS）。 | documentation | sellersprite-mcp-interface |
| `items[].highlight` | string / null | 未说明 | listing 副标题（title 下方亮点文案）。无数据时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].brandUrl` | string / null | 未说明 | 品牌页 URL。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].imageUrl` | string / null | 未说明 | 主图 URL。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].variantRatings` | integer / null | 未说明 | 变体评分人数份额（子体 ratings）。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].createdTime` | string / null | 未说明 | 详情记录创建时间，格式 yyyy-MM-dd HH:mm:ss。时区为服务端本地时区。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].overviews` | object / null | 未说明 | 详情页结构化属性，键为属性名（如 Brand、材质、型号），值为属性文本。只有采集到结构化对象时才有值。 | documentation | sellersprite-mcp-interface |
| `items[].bullets` | string[] / null | 未说明 | 五点描述，原样返回站点语言。 | documentation | sellersprite-mcp-interface |
| `items[].coupon` | string / null | 未说明 | 优惠券信息，例如直降或折扣。无数据时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].bsrId` | string / null | 未说明 | BSR 类目节点 ID。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].deliveryPrice` | number / null | 未说明 | 配送价格。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].zoomImageUrl` | string / null | 未说明 | 主图放大图 URL。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].asinUrl` | string / null | 未说明 | ASIN 详情页 URL。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].firstRatingDate` | string / null | 未说明 | 首次评论日期，格式 yyyy-MM-dd。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].badges` | string[] / null | 未说明 | 运营标识，可为 BEST_SELLER、AMAZONS_CHOICE、NEW_RELEASE、EBC 或 VIDEO。EBC 表示商品有 A+ 内容。 | documentation | sellersprite-mcp-interface |
| `items[].bsrLabel` | string / null | 未说明 | BSR 类目名称。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].primePrice` | number / null | 未说明 | Prime 专享价。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].subcategories` | object[] / null | 未说明 | 子类目排名。无数据时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].subcategories[].label` | string / null | 未说明 | 子类目名称 | documentation | sellersprite-mcp-interface |
| `items[].subcategories[].code` | string / null | 未说明 | 子类目节点 | documentation | sellersprite-mcp-interface |
| `items[].subcategories[].rank` | integer / null | 未说明 | 子类目排名 | documentation | sellersprite-mcp-interface |
| `items[].sellers` | integer / null | 未说明 | 卖家数。未采集时为 null。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "asin_detail",
  "arguments": {
    "marketplace": "US",
    "asins": [
      "B07N7KFHVH",
      "B00HEZ888K",
      "B098WNQ44M"
    ],
    "includeFields": [
      "asin",
      "title",
      "price",
      "currency",
      "parentAsin",
      "variationList"
    ]
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "items": [
    {
      "asin": "B07N7KFHVH",
      "currency": "USD",
      "parentAsin": "B0GZR4P9N4",
      "price": 11.99,
      "resultStatus": "success",
      "title": "Zulay Kitchen Metal Garlic Press Garlic Mincer Tool Stainless Steel, Silver",
      "variationList": [
        {
          "asin": "B0CWPT8YGL",
          "attribute": "Color: Black | Number of Items: 1"
        },
        {
          "asin": "B0D2JM3NKS",
          "attribute": "Color: 08 - Copper | Number of Items: 1"
        }
      ]
    },
    {
      "asin": "B00HEZ888K",
      "currency": "USD",
      "parentAsin": "B00HEZ888K",
      "price": 20,
      "resultStatus": "success",
      "title": "OXO Good Grips Garlic Press, Easy to squeeze & Self Cleaning Tool, Black"
    }
  ]
}
```

##### `asin_list` — 商品列表

- id: `sellersprite:asin_list`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `asin_list`）
- 说明: 按关键词、类目、品牌、ASIN 集合等查找商品，并按价格、销量、评分、上架时间、卖家所在地、配送方式等几十种条件筛选。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - keyword、asins、categoryId、brandInclude 可作为查询锚点。省略锚点时，至少提供一项价格、销量、BSR、评分人数区间或上架时间强约束。
  - 结果按规格（子体）逐行返回；monthlySales 使用代表变体的月度表口径。查看 monthlySalesScope，同一父体下的规格数据请勿相加。
  - 需要按销量排行时传 orderField（如 total_units）和 desc；默认按销售额降序。
  - 区间类条件统一写成 {"min": …, "max": …}，可以只写一端。
  - 不传 dataMonth 时使用近 30 天数据；传入历史月份（yyyyMM）时使用该月归档数据。
  - 分页起点 cursor 最大 2000；返回里 hasMore 为 true 表示还有下一页。

**MCP 请求字段（63）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `keyword` | string | false | 商品标题关键词 | documentation | sellersprite-mcp-interface |
| `asins` | string[] | false | 按 ASIN 集合过滤；最多 40 个；最多 40 项 | documentation | sellersprite-mcp-interface |
| `categoryId` | string | false | 类目节点 ID | documentation | sellersprite-mcp-interface |
| `categoryIdExact` | boolean | false | true 表示只查当前类目；缺省包含子类目 | documentation | sellersprite-mcp-interface |
| `dataMonth` | string | false | 数据归档月份，格式 yyyyMM。不传时使用近 30 天数据；显式传入时必须是可用历史月份，不可用或晚于最新归档月会直接报错，不会回退近 30 天。响应中的 dataMode / dataMonth 表示实际数据口径；格式 ^\d{6}$ | documentation | sellersprite-mcp-interface |
| `brandInclude` | string[] | false | 按品牌包含过滤；最多 20 项 | documentation | sellersprite-mcp-interface |
| `brandExclude` | string[] | false | 按品牌排除过滤；最多 20 项 | documentation | sellersprite-mcp-interface |
| `sellerInclude` | string[] | false | 按卖家包含过滤；最多 20 项 | documentation | sellersprite-mcp-interface |
| `sellerExclude` | string[] | false | 按卖家排除过滤；最多 20 项 | documentation | sellersprite-mcp-interface |
| `excludeKeywords` | string[] | false | 排除标题关键词过滤。 最多 100 项。 | documentation | sellersprite-mcp-interface |
| `excludeAsins` | string[] | false | 排除 ASIN 过滤；最多 20 项 | documentation | sellersprite-mcp-interface |
| `searchType` | string | false | 关键词匹配字段，缺省 TITLE；可选值：ASIN、TITLE、BRAND、SELLER | documentation | sellersprite-mcp-interface |
| `price` | 区间 | false | 价格区间 | documentation | sellersprite-mcp-interface |
| `sales` | 区间 | false | 月销量区间（父体/月度表口径，非 Amazon 公布子体销量） | documentation | sellersprite-mcp-interface |
| `revenue` | 区间 | false | 月销售额区间 | documentation | sellersprite-mcp-interface |
| `rating` | 区间 | false | 评分区间 | documentation | sellersprite-mcp-interface |
| `reviewCount` | object | false | 评分人数区间。min 和 max 为整数，可以只传一侧。有两侧时 min 不得大于 max。 | documentation | sellersprite-mcp-interface |
| `bsr` | 区间 | false | BSR 排名区间 | documentation | sellersprite-mcp-interface |
| `sellers` | 区间 | false | 跟卖卖家数区间 | documentation | sellersprite-mcp-interface |
| `reviewGrowth` | 区间 | false | 评论增长量区间 | documentation | sellersprite-mcp-interface |
| `amazonSales` | object | false | Amazon 公布的子体近 30 天销量区间。用于筛选，对应返回字段 items[].amzUnit。 | documentation | sellersprite-mcp-interface |
| `ratingShare` | 区间 | false | 评分商品占比区间 | documentation | sellersprite-mcp-interface |
| `rankingChange` | 区间 | false | BSR 变动区间 | documentation | sellersprite-mcp-interface |
| `conversionRate` | 区间 | false | 转化率区间 | documentation | sellersprite-mcp-interface |
| `crt` | 区间 | false | 点击转化率区间 | documentation | sellersprite-mcp-interface |
| `revenueGrowth` | 区间 | false | 销售额环比增长区间 | documentation | sellersprite-mcp-interface |
| `salesGrowth` | 区间 | false | 销量环比增长区间 | documentation | sellersprite-mcp-interface |
| `salesGrowthYoy` | 区间 | false | 销量同比增长区间 | documentation | sellersprite-mcp-interface |
| `salesGrowthYoy3` | 区间 | false | 销量同比连续 3 月增长区间 | documentation | sellersprite-mcp-interface |
| `salesGrowthYoy6` | 区间 | false | 销量同比连续 6 月增长区间 | documentation | sellersprite-mcp-interface |
| `questions` | 区间 | false | Question 数量区间 | documentation | sellersprite-mcp-interface |
| `weight` | 区间 | false | 重量区间 | documentation | sellersprite-mcp-interface |
| `fbaFee` | 区间 | false | FBA 费用区间 | documentation | sellersprite-mcp-interface |
| `variations` | 区间 | false | 变体数区间 | documentation | sellersprite-mcp-interface |
| `profit` | 区间 | false | 预估利润区间 | documentation | sellersprite-mcp-interface |
| `lqs` | 区间 | false | Listing 质量分区间 | documentation | sellersprite-mcp-interface |
| `deliveryPrice` | 区间 | false | 配送费区间 | documentation | sellersprite-mcp-interface |
| `launchDateFrom` | string | false | 上架开始日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `launchDateTo` | string | false | 上架结束日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `firstReviewDateFrom` | string | false | 首评开始日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `firstReviewDateTo` | string | false | 首评结束日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `productTags` | string[] | false | 按商品标签筛选。NewRelease 仅美国站生效。结果标识见 badges。 可选值为 BestSeller、AmazonChoice、NewRelease、A+、NonA+。 最多 5 项。 | documentation | sellersprite-mcp-interface |
| `mainImage` | boolean | false | 是否有主图视频/主图标记过滤 | documentation | sellersprite-mcp-interface |
| `fulfillment` | string[] | false | 履约方式过滤；可选值：FBA、FBM | documentation | sellersprite-mcp-interface |
| `sellerNation` | string[] | false | 按卖家所属地筛选，使用国家或地区编码。 可选值为 CN、HK、US、JP、GB、DE、FR、IT、ES、CA、IN、TR、TW、MX、AU、AE、BR。 最多 17 项。 | documentation | sellersprite-mcp-interface |
| `sellerType` | string[] | false | 卖家类型过滤；可选值：AMAZON、THIRD_PARTY | documentation | sellersprite-mcp-interface |
| `page` | object | false | 分页窗口 | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | false | offset 起点，默认 0。最大 2000；超过表示结果被截断，不代表名单已经取完；最小 0，最大 2000 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | false | 每页条数，默认 100；最小 1，最大 100 | documentation | sellersprite-mcp-interface |
| `orderField` | string | false | 排序字段。支持: total_amount(销售额), total_units(销量), impression(曝光), conversion_rate(转化率)。默认 total_amount 降序；可选值：total_amount、total_units、impression、conversion_rate | documentation | sellersprite-mcp-interface |
| `desc` | boolean | false | 是否降序。默认 true | documentation | sellersprite-mcp-interface |
| `includeFields` | string[] | false | 指定需要返回的字段。 可选值为 asin、title、highlight、imageUrl、brand、price、currency、bsr、rating、reviewCount、childReviewCount、totalReview、monthlySales、salesGrowth、monthlySalesScope、monthlyRevenue、fulfillment、sellerName、sellerId、sellerNation、badges、amzUnit、variations、lqs、profit、fba、questions、coupon、parent、bestSellingVariant、availableDate、pkgDimensions、pkgDimensionType、pkgWeight、pkgVolumeWeights、dimensions、weight、brandUrl、nodeIdPath、nodeLabelPath、bsrId、bsrCv、bsrCr、amzUnitDate、amzSales、averagePrice、primePrice、ratingsCv、ratingDelta、ratingsRate、sellers、sku、dimensionsType、deliveryPrice、subcategories。 最多 55 项。 | documentation | sellersprite-mcp-interface |
| `matchType` | string | false | 仅在 searchType=TITLE 时生效。PHRASE 要求标题包含全部搜索词，也是默认值。FUZZY 匹配任意一个搜索词。EXACT 匹配连续短语。 可选值为 PHRASE、FUZZY、EXACT。 | documentation | sellersprite-mcp-interface |
| `dimensionType` | string[] | false | 商品尺寸等级，传下游 dimension_type 原值。美国常见 SS 小号标准、LS 大号标准、SB 小号大件、LB 大号大件，超大尺寸为 ELO/EL5O/EL7O/EL15O。不同站点编码不同。 最多 20 项。 | documentation | sellersprite-mcp-interface |
| `pkgDimensionType` | string[] | false | 包装尺寸等级筛选，传结果里 pkgDimensionType 的原值，例如 STANDARD。 最多 20 项。 | documentation | sellersprite-mcp-interface |
| `filterSub` | boolean | false | true 时按 categoryId 的末级节点做子类目编码过滤，对应旧版 filterSub=Y。必须同时传 categoryId。 | documentation | sellersprite-mcp-interface |
| `subBsr` | object | false | 子类目 BSR 排名区间，仅用于过滤。排名数字越小越靠前。 | documentation | sellersprite-mcp-interface |
| `subBsr.min` | integer | false | 最小值。 | documentation | sellersprite-mcp-interface |
| `subBsr.max` | integer | false | 最大值。 | documentation | sellersprite-mcp-interface |
| `weightUnit` | string | false | 重量筛选单位，默认 g。可选 g、kg、ounces、pounds。 可选值为 g、kg、ounces、pounds。 | documentation | sellersprite-mcp-interface |
| `availableMonth` | integer | false | 上架距今不超过的月数，例如 3 表示近 3 个月上架。仅用于过滤，对应旧版 availableMonth。与 launchDateFrom/launchDateTo 可同时使用。 最小值为 1。 | documentation | sellersprite-mcp-interface |
| `bestSellingVariant` | boolean | false | true 只查畅销代表变体，false 排除代表变体。省略时不应用筛选。传入非空 asins 时忽略本筛选。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（67）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `dataMode` | string | 未说明 | 实际数据口径：NEAR_30_DAYS 或 MONTHLY；可选值：NEAR_30_DAYS、MONTHLY | documentation | sellersprite-mcp-interface |
| `dataMonth` | string / null | 未说明 | 实际命中的归档月份，格式 yyyyMM；近 30 天口径时为 null | documentation | sellersprite-mcp-interface |
| `items` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].asin` | string / null | 未说明 | ASIN | documentation | sellersprite-mcp-interface |
| `items[].title` | string / null | 未说明 | 标题 | documentation | sellersprite-mcp-interface |
| `items[].brand` | string / null | 未说明 | 品牌 | documentation | sellersprite-mcp-interface |
| `items[].price` | number / null | 未说明 | 当前价格 | documentation | sellersprite-mcp-interface |
| `items[].currency` | string / null | 未说明 | 币种 | documentation | sellersprite-mcp-interface |
| `items[].bsr` | integer / null | 未说明 | BSR | documentation | sellersprite-mcp-interface |
| `items[].rating` | number / null | 未说明 | 评分 | documentation | sellersprite-mcp-interface |
| `items[].reviewCount` | integer / null | 未说明 | 评分人数（ratings 口径）；非文字评论数 | documentation | sellersprite-mcp-interface |
| `items[].monthlySales` | integer / null | 未说明 | 月销量估算，使用月度表的代表变体口径。通过 monthlySalesScope 查看。 | documentation | sellersprite-mcp-interface |
| `items[].monthlyRevenue` | number / null | 未说明 | 月销售额估算 | documentation | sellersprite-mcp-interface |
| `items[].fulfillment` | string | 未说明 | 履约方式：FBA 或 FBM；可选值：FBA、FBM | documentation | sellersprite-mcp-interface |
| `items[].sellerName` | string / null | 未说明 | 卖家名称 | documentation | sellersprite-mcp-interface |
| `items[].sellerNation` | string / null | 未说明 | 卖家所属地 | documentation | sellersprite-mcp-interface |
| `items[].badges` | string[] / null | 未说明 | 标签 | documentation | sellersprite-mcp-interface |
| `items[].amzUnit` | integer / null | 未说明 | Amazon 公布的子体近 30 天销量。通过 includeFields 显式选择。 | documentation | sellersprite-mcp-interface |
| `items[].variations` | integer / null | 未说明 | 变体数 | documentation | sellersprite-mcp-interface |
| `items[].lqs` | integer / null | 未说明 | Listing 质量分（LQS） | documentation | sellersprite-mcp-interface |
| `items[].profit` | number / null | 未说明 | 利润估算 | documentation | sellersprite-mcp-interface |
| `items[].fba` | number / null | 未说明 | FBA 费用估算 | documentation | sellersprite-mcp-interface |
| `items[].questions` | integer / null | 未说明 | 问答数 | documentation | sellersprite-mcp-interface |
| `items[].coupon` | string / null | 未说明 | 优惠券信息（直降/折扣，如 [直降:5]） | documentation | sellersprite-mcp-interface |
| `items[].highlight` | string | 未说明 | 商品副标题，有值时返回。 | documentation | sellersprite-mcp-interface |
| `items[].imageUrl` | string / null | 未说明 | 主图 URL。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].childReviewCount` | integer / null | 未说明 | 子体详情评分人数（ratings 口径）。仅在 includeFields 显式选择 childReviewCount 时返回。不能作为筛选条件，下游月表没有独立的子体评分数区间。 | documentation | sellersprite-mcp-interface |
| `items[].totalReview` | integer / null | 未说明 | 文字评论数（页面 with reviews）。页面显示 10K+ 时为 10000。仅在 includeFields 显式选择 totalReview 时返回，不能作为筛选条件。 | documentation | sellersprite-mcp-interface |
| `items[].salesGrowth` | number / null | 未说明 | 月销量环比。无值时为 null。只表示增长率。 | documentation | sellersprite-mcp-interface |
| `items[].monthlySalesScope` | string / null | 未说明 | monthlySales 的口径。 | documentation | sellersprite-mcp-interface |
| `items[].sellerId` | string / null | 未说明 | Buy Box 卖家 ID。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].parent` | string / null | 未说明 | 父体 ASIN。无变体商品等于自身 ASIN。 | documentation | sellersprite-mcp-interface |
| `items[].bestSellingVariant` | boolean / null | 未说明 | 是否为父体下的畅销代表变体。 | documentation | sellersprite-mcp-interface |
| `items[].availableDate` | string / null | 未说明 | 上架日期，格式 yyyy-MM-dd。缺失时用 firstReviewDate 填充。 | documentation | sellersprite-mcp-interface |
| `items[].pkgDimensions` | string / null | 未说明 | 打包尺寸原文（数据源采集文本，含单位）。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].pkgDimensionType` | string / null | 未说明 | 打包尺寸类型。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].pkgWeight` | string / null | 未说明 | 打包重量原文（数据源采集文本，含单位）。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].pkgVolumeWeights` | number / null | 未说明 | 打包体积重量。未采集或无法计算时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].dimensions` | string / null | 未说明 | 商品净尺寸原文，保留数据源文本及单位。未采集时为 null。仅 includeFields 显式选择时返回。 | documentation | sellersprite-mcp-interface |
| `items[].weight` | string / null | 未说明 | 商品净重量原文，保留数据源文本及单位。未采集时为 null。仅 includeFields 显式选择时返回。 | documentation | sellersprite-mcp-interface |
| `items[].brandUrl` | string / null | 未说明 | 品牌 URL。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].nodeIdPath` | string / null | 未说明 | 类目 id 路径，冒号分隔。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].nodeLabelPath` | string / null | 未说明 | 类目名称路径。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].bsrId` | string / null | 未说明 | 具体类目 id。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].bsrCv` | integer / null | 未说明 | BSR 排名变化量。无值时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].bsrCr` | number / null | 未说明 | BSR 排名变化率，保留 4 位小数。无值时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].amzUnitDate` | string / null | 未说明 | 子体销量统计日期，格式 yyyy-MM-dd。无值时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].amzSales` | number / null | 未说明 | 子体近 30 天销售额，由 price * amzUnit 计算并保留 2 位。价格或销量缺失，或 amzUnit 不大于 0 时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].averagePrice` | number / null | 未说明 | 月度均价。无值时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].primePrice` | number / null | 未说明 | Prime 专享价。无值时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].ratingsCv` | integer / null | 未说明 | 评分人数月度增长数。无值时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].ratingDelta` | integer / null | 未说明 | 近 30 天新增评论数。无值时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].ratingsRate` | number / null | 未说明 | 留评率，保留 4 位小数。无值时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].sellers` | integer / null | 未说明 | 卖家数。无值时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].sku` | string / null | 未说明 | SKU。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].dimensionsType` | string / null | 未说明 | 商品尺寸等级原值，例如美国站 SS/LS。不是包装尺寸类型 pkgDimensionType。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].deliveryPrice` | number / null | 未说明 | 买家自费运费。无值时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].subcategories` | object[] / null | 未说明 | 子类目排名。无数据时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].subcategories[].rank` | integer / null | 未说明 | 子类目排名 | documentation | sellersprite-mcp-interface |
| `items[].subcategories[].code` | string / null | 未说明 | 子类目节点 | documentation | sellersprite-mcp-interface |
| `items[].subcategories[].label` | string / null | 未说明 | 子类目名称 | documentation | sellersprite-mcp-interface |
| `page` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | 未说明 | 当前窗口起点 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | 未说明 | 当前窗口大小 | documentation | sellersprite-mcp-interface |
| `page.hasMore` | boolean | 未说明 | 当前深度窗口内是否还存在合法的下一页；到达 maxTotalDepth 深度上限时为 false | documentation | sellersprite-mcp-interface |
| `page.nextCursor` | integer | 未说明 | 下一页起点；仅在 hasMore=true 时返回，hasMore=false 时省略 | documentation | sellersprite-mcp-interface |
| `page.truncated` | boolean | 未说明 | 每次都会返回。为 true 表示结果因 maxTotalDepth 截断，不代表数据自然取完；为 false 表示未因深度上限截断 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "asin_list",
  "arguments": {
    "marketplace": "US",
    "keyword": "slow feeder dog bowl non spill weighted",
    "searchType": "TITLE",
    "includeFields": [
      "asin",
      "title",
      "brand",
      "price",
      "currency",
      "rating",
      "reviewCount",
      "monthlySales",
      "monthlyRevenue",
      "fulfillment",
      "variations"
    ],
    "page": {
      "cursor": 0,
      "size": 50
    }
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "dataMode": "NEAR_30_DAYS",
  "dataMonth": null,
  "items": [
    {
      "asin": "B0DZ7MLZ9P",
      "brand": "Yomp",
      "currency": "USD",
      "fulfillment": "FBA",
      "monthlyRevenue": 649.74,
      "monthlySales": 26,
      "price": 24.99,
      "rating": 4.3,
      "reviewCount": 15,
      "title": "Yomp BetterFeeder Puzzle Slow Feeder Dog Bowl – Interactive, Weighted Silicone Dog Bowl, BPA &amp; Phthalate Free, Spill-Proof, Non-Slip, Pet-Safe, Non-Toxic, Textured, Dishwasher Safe",
      "variations": 1,
      "monthlySalesScope": "representative_variant"
    }
  ],
  "page": {
    "cursor": 0,
    "hasMore": false,
    "size": 50,
    "truncated": false
  }
}
```

##### `asin_content_list` — 商品内容

- id: `sellersprite:asin_content_list`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `asin_content_list`）
- 说明: 查询商品的五点描述原文和商品图片链接。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 五点按原文返回，不做翻译或改写。

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `asin` | string | true | ASIN；格式 ^B[0-9A-Z]{9}$ | documentation | sellersprite-mcp-interface |

**MCP 响应字段（9）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `bullets` | string[] | 未说明 | 五点描述，原样返回站点语言，可为空数组 | documentation | sellersprite-mcp-interface |
| `asin` | string | 未说明 | ASIN | documentation | sellersprite-mcp-interface |
| `images` | object[] | 未说明 | 商品图片集，可为空数组；source=keepa 时为整套图集（首张为主图），source=asin_profile 时仅档案单主图。不做下载与转存 | documentation | sellersprite-mcp-interface |
| `images[].source` | string | 未说明 | 图片来源：keepa=整套图集（Keepa imagesCSV 口径，非详情页实时顺序，不含 A+ 模块图）；asin_profile=档案单主图（仅首图）；可选值：keepa、asin_profile | documentation | sellersprite-mcp-interface |
| `images[].url` | string / null | 未说明 | 图片 URL | documentation | sellersprite-mcp-interface |
| `images[].capturedTime` | string / null | 未说明 | Keepa 采集时间（ISO-8601 UTC）；asin_profile 来源为 null | documentation | sellersprite-mcp-interface |
| `images[].zoomUrl` | string / null | 未说明 | 放大图 URL | documentation | sellersprite-mcp-interface |
| `highlight` | string / null | 未说明 | listing 副标题（title 下方亮点文案）。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `title` | string / null | 未说明 | 商品标题，与五点、图片同一次返回。档案无标题时省略。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "asin_content_list",
  "arguments": {
    "marketplace": "US",
    "asin": "B0DP1D9BNW"
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "asin": "B0DP1D9BNW",
  "bullets": [
    "Medium slow feeder dog bowl – helps slow down eating up to 10X; this SLOW level feeder is designed for small to medium dog breeds who need to slow their pace a little",
    "Holds 2 cups of dry or wet dog food – this shallow bowl has a simple puzzle feeder maze design and can fit a full meal for medium sized dogs",
    "Mindful mealtime – encourages slower eating and longer engagement, helping pups enjoy every bite while making mealtime more fun and interactive",
    "Multiple sizes, maze patterns, and 3 SLOW levels to choose from – Slow, Slower, or Slowest – to slow your dog down as much as needed; pick the perfect size and design for your unique pet",
    "Non-slip, food-safe, and easy to clean – our puzzle feeders are top-rack dishwasher-safe and made without BPAs, PVCs, lead, or phthalates"
  ],
  "images": [
    {
      "capturedTime": "2026-10-25T01:47:58Z",
      "source": "keepa",
      "url": "https://images-na.ssl-images-amazon.com/images/I/81xPXugJDgL._AC_US200_.jpg",
      "zoomUrl": "https://images-na.ssl-images-amazon.com/images/I/81xPXugJDgL._AC_US600_.jpg"
    },
    {
      "capturedTime": "2026-10-25T01:47:58Z",
      "source": "keepa",
      "url": "https://images-na.ssl-images-amazon.com/images/I/71yNv-i-6uL._AC_US200_.jpg",
      "zoomUrl": "https://images-na.ssl-images-amazon.com/images/I/71yNv-i-6uL._AC_US600_.jpg"
    }
  ]
}
```

##### `asin_related_list` — 关联商品

- id: `sellersprite:asin_related_list`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `asin_related_list`）
- 说明: 查询商品在亚马逊站内的关联流量：经常一起购买、看了又看、相似商品对比、关联广告位等。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 结果来自亚马逊的购买和浏览行为，不代表商品相似。“经常一起购买”（FBT）里出现跨类目的配件、搭配商品属于正常情况。
  - relations 不传时返回全部关联类型；可传入一个或多个类型只看指定关联。
  - 销量与价格

**MCP 请求字段（9）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `asin` | string | true | 目标 ASIN，v1 仅单个；格式 ^B[0-9A-Z]{9}$ | documentation | sellersprite-mcp-interface |
| `relations` | string[] | false | 关联类型白名单；不传或为空时查全部支持的关联类型。FBT 表示 Frequently Bought Together（组合购买），基于共同购买行为，经常包含跨类目、与目标商品看似无关的商品（配件、赠品、场景性搭配等），这是该数据类型的正常特征，不代表数据质量问题，也不代表语义相似；可选值：MIB、FBT、CSI、COB、MIE、BAB、VAV、AVP、BAV、ASF、CPF、BCA、FSA、SP；最多 14 项 | documentation | sellersprite-mcp-interface |
| `page` | object | false | 分页窗口 | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | false | offset 起点，默认 0；最小 0，最大 3000 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | false | 每页条数，默认 100；累计翻页深度（cursor+size）上限 3000；最小 1，最大 100 | documentation | sellersprite-mcp-interface |
| `orderField` | string | false | 排序字段：createdTime=引流时间（默认），relationCount=关联 ASIN 数；可选值：createdTime、relationCount | documentation | sellersprite-mcp-interface |
| `desc` | boolean | false | 是否降序，默认 true | documentation | sellersprite-mcp-interface |
| `includeFields` | string[] | false | 同成本输出字段裁剪。不传或为空时返回默认字段集。 可选值为 asin、title、highlight、brand、price、currency、rating、reviewCount、monthlySales、relations、pkgDimensions、pkgDimensionType、pkgWeight、pkgVolumeWeights。 最多 14 项。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（23）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `dataMode` | string | 未说明 | 实际数据口径：NEAR 表示当前关联数据，MONTHLY 表示指定归档月；可选值：NEAR、MONTHLY | documentation | sellersprite-mcp-interface |
| `dataMonth` | string / null | 未说明 | 实际命中的归档月份，格式 yyyyMM；当前关联数据口径为 null | documentation | sellersprite-mcp-interface |
| `items` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].asin` | string / null | 未说明 | ASIN | documentation | sellersprite-mcp-interface |
| `items[].title` | string / null | 未说明 | 标题 | documentation | sellersprite-mcp-interface |
| `items[].brand` | string / null | 未说明 | 品牌 | documentation | sellersprite-mcp-interface |
| `items[].price` | number / null | 未说明 | 当前价格 | documentation | sellersprite-mcp-interface |
| `items[].currency` | string / null | 未说明 | 币种 | documentation | sellersprite-mcp-interface |
| `items[].rating` | number / null | 未说明 | 评分 | documentation | sellersprite-mcp-interface |
| `items[].reviewCount` | integer / null | 未说明 | 评分人数（ratings 口径）；非文字评论数 | documentation | sellersprite-mcp-interface |
| `items[].monthlySales` | integer / null | 未说明 | 月销量估算（父体/月度表口径，非 Amazon 公布子体销量） | documentation | sellersprite-mcp-interface |
| `items[].relations` | string[] / null | 未说明 | 命中的关联类型；FBT=组合购买，基于共同购买行为，经常包含跨类目、与目标商品看似无关的商品（配件、赠品、场景性搭配等），这是该数据类型的正常特征，不代表数据质量问题，也不代表语义相似 | documentation | sellersprite-mcp-interface |
| `items[].highlight` | string | 未说明 | 商品副标题，有值时返回。 | documentation | sellersprite-mcp-interface |
| `items[].pkgDimensions` | string / null | 未说明 | 打包尺寸原文（数据源采集文本，含单位）。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].pkgDimensionType` | string / null | 未说明 | 打包尺寸类型。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].pkgWeight` | string / null | 未说明 | 打包重量原文（数据源采集文本，含单位）。未采集时为 null。 | documentation | sellersprite-mcp-interface |
| `items[].pkgVolumeWeights` | number / null | 未说明 | 打包体积重量。未采集或无法计算时为 null。 | documentation | sellersprite-mcp-interface |
| `page` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | 未说明 | 当前窗口起点 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | 未说明 | 当前窗口大小 | documentation | sellersprite-mcp-interface |
| `page.truncated` | boolean | 未说明 | 每次都会返回。为 true 表示结果因 maxTotalDepth 截断，不代表数据自然取完；为 false 表示未因深度上限截断 | documentation | sellersprite-mcp-interface |
| `page.hasMore` | boolean | 未说明 | 当前深度窗口内是否还存在合法的下一页；到达 maxTotalDepth 深度上限时为 false | documentation | sellersprite-mcp-interface |
| `page.nextCursor` | integer | 未说明 | 下一页起点；仅在 hasMore=true 时返回，hasMore=false 时省略 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "asin_related_list",
  "arguments": {
    "asin": "B0725GYNG6",
    "marketplace": "US",
    "relations": [
      "FBT"
    ],
    "orderField": "relationCount",
    "desc": true,
    "page": {
      "cursor": 0,
      "size": 10
    },
    "includeFields": [
      "asin",
      "title",
      "brand",
      "price",
      "currency",
      "rating",
      "reviewCount",
      "monthlySales",
      "relations"
    ]
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "dataMode": "NEAR",
  "dataMonth": null,
  "items": [
    {
      "asin": "B00004OCKR",
      "brand": "OXO",
      "currency": "USD",
      "monthlySales": 24532,
      "price": 32.92,
      "rating": 4.7,
      "relations": [
        "FBT"
      ],
      "reviewCount": 55652,
      "title": "OXO Good Grips 6.22 Qt Salad Spinner, Vegetable Washer with Bowl &amp; Strainer"
    },
    {
      "asin": "B07H7TW2Y6",
      "brand": "Ziruma",
      "currency": "USD",
      "monthlySales": 2105,
      "price": 39.95,
      "rating": 4.4,
      "relations": [
        "FBT"
      ],
      "reviewCount": 1404,
      "title": "Non-Toxic Acacia Wood Cutting Board, Mineral Oil &amp; Plastic Free, 16x11 in"
    }
  ],
  "page": {
    "cursor": 0,
    "hasMore": true,
    "nextCursor": 10,
    "size": 10,
    "truncated": false
  }
}
```

##### `asin_sales_trend` — 月度销量趋势

- id: `sellersprite:asin_sales_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `asin_sales_trend`）
- 说明: 查询商品按月的销量、销售额、价格、BSR、评分、评论数走势，同时提供整款（父体）和单个规格（子体）两种销量口径。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - parentSales 为整款月销量；childSales 为该规格的月销量，来自亚马逊搜索页“X+ bought in past month”的月度快照，页面没有显示时为空。
  - price、bsr、rating、reviews 为该月最后一个有效日的数值（期末值），不是月平均。月均价请用 keepa_trend 的逐日价格计算。
  - 传入什么 ASIN 就查什么，服务端不做父子体转换。查整款销量建议直接传父体 ASIN（可用 asin_detail 的 parentAsin 获得）。
  - 返回中的 parentChangeHis 记录了这个商品所属父体的变更历史，变更前后的整款销量可能属于不同的父体。
  - recentDailySales 是以查询日为终点的近 30 天逐日估算，跨自然月，不能当作某个自然月的合计。
  - monthRange 不传时，默认返回最新可用月份往前 12 个月，最长 60 个月。

**MCP 请求字段（6）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `asin` | string | true | ASIN 或父体 ASIN；传入什么就查什么，服务端不做子/父转换；格式 ^B[0-9A-Z]{9}$ | documentation | sellersprite-mcp-interface |
| `metrics` | string[] | true | 月度趋势指标，至少一个，不允许重复。口径：parentSales=父体月销量（该父体下所有跟卖销量之和）；childSales=子体月销量（亚马逊搜索页 'X+ bought in past month' 月度快照，搜索页显示 '-' 即无该数据）；parentSalesAmount/childSalesAmount 为对应月销售额；price/bsr/rating/reviews 为该月最后一个有效日数据点的快照值（期末值，非月均/非月合计）；月均价请用 keepa_trend metrics=[price] 取整月日数据等权平均，并注明覆盖天数；可选值：parentSales、childSales、parentSalesAmount、childSalesAmount、price、bsr、rating、reviews；最少 1 项，最多 8 项 | documentation | sellersprite-mcp-interface |
| `monthRange` | object | false | 月度窗口；月份落在 [startDate, endDate] 闭区间内才返回 | documentation | sellersprite-mcp-interface |
| `monthRange.endDate` | string | false | 结束月，格式 yyyy-MM。晚于最新可用月份时截断到最新可用月份。窗口上限 60 个月 | documentation | sellersprite-mcp-interface |
| `monthRange.startDate` | string | false | 起始月，格式 yyyy-MM。与 endDate 同时缺省时为最新可用月份往前 12 个自然月 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（52）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `asin` | string | 未说明 | ASIN（与请求一致，未做父子转换） | documentation | sellersprite-mcp-interface |
| `metrics` | string[] | 未说明 | 本次返回的指标 | documentation | sellersprite-mcp-interface |
| `series` | object | 未说明 | 按指标键组织的月度序列；只包含本次选择的指标。parentSales=父体月销量（所有跟卖之和）；childSales=子体月销量（亚马逊搜索页 'X+ bought in past month' 月度快照）；price/bsr/rating/reviews 为该月最后一个有效日数据点的快照值（期末值，非月均价） | documentation | sellersprite-mcp-interface |
| `series.parentSales` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.parentSales[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.parentSales[].date` | string | 未说明 | 月份，格式 yyyy-MM（月表/搜索页快照键原样，不转每月 1 日） | documentation | sellersprite-mcp-interface |
| `series.childSales` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.childSales[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.childSales[].date` | string | 未说明 | 月份，格式 yyyy-MM（月表/搜索页快照键原样，不转每月 1 日） | documentation | sellersprite-mcp-interface |
| `series.parentSalesAmount` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.parentSalesAmount[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.parentSalesAmount[].date` | string | 未说明 | 月份，格式 yyyy-MM（月表/搜索页快照键原样，不转每月 1 日） | documentation | sellersprite-mcp-interface |
| `series.childSalesAmount` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.childSalesAmount[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.childSalesAmount[].date` | string | 未说明 | 月份，格式 yyyy-MM（月表/搜索页快照键原样，不转每月 1 日） | documentation | sellersprite-mcp-interface |
| `series.price` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.price[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.price[].date` | string | 未说明 | 月份，格式 yyyy-MM（月表/搜索页快照键原样，不转每月 1 日） | documentation | sellersprite-mcp-interface |
| `series.bsr` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.bsr[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.bsr[].date` | string | 未说明 | 月份，格式 yyyy-MM（月表/搜索页快照键原样，不转每月 1 日） | documentation | sellersprite-mcp-interface |
| `series.rating` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.rating[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.rating[].date` | string | 未说明 | 月份，格式 yyyy-MM（月表/搜索页快照键原样，不转每月 1 日） | documentation | sellersprite-mcp-interface |
| `series.reviews` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.reviews[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.reviews[].date` | string | 未说明 | 月份，格式 yyyy-MM（月表/搜索页快照键原样，不转每月 1 日） | documentation | sellersprite-mcp-interface |
| `recentDailySales` | object[] / null | 未说明 | 近 30 天逐日估算销量（以查询日为终点的滚动 30 天窗口，预测口径，含 5 日均线，日期跨自然月，勿当自然月合计使用）；仅部分 ASIN 有，无时为 null | documentation | sellersprite-mcp-interface |
| `recentDailySales[].date` | string | 未说明 | 日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `recentDailySales[].dailySales` | number | 未说明 | 当日销量估算 | documentation | sellersprite-mcp-interface |
| `recentDailySales[].dailySales5MA` | number | 未说明 | 当日销量 5 日移动平均 | documentation | sellersprite-mcp-interface |
| `recentDailySales[].bsr` | integer | 未说明 | 当日 BSR | documentation | sellersprite-mcp-interface |
| `recentDailySales[].price` | number | 未说明 | UTC 每日末点价格 | documentation | sellersprite-mcp-interface |
| `recentDailySales[].rating` | number | 未说明 | 当日评分 | documentation | sellersprite-mcp-interface |
| `recentDailySales[].reviews` | integer | 未说明 | 当日评论数 | documentation | sellersprite-mcp-interface |
| `parentChangeHis` | object[] / null | 未说明 | 父体构成变化历史（变更日期 + 变更后的父体 ASIN）；无变化或无数据时为 null 或空数组。用于解读 parentSales 断崖式变化是否由父体构成变化导致 | documentation | sellersprite-mcp-interface |
| `parentChangeHis[].parentAsin` | string | 未说明 | 变更后的父体 ASIN | documentation | sellersprite-mcp-interface |
| `parentChangeHis[].date` | string | 未说明 | 父体变更日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `snapshot` | object / null | 未说明 | 商品快照，与月序列同次返回。下游没有档案时为 null。 | documentation | sellersprite-mcp-interface |
| `snapshot.asin` | string / null | 未说明 | ASIN | documentation | sellersprite-mcp-interface |
| `snapshot.title` | string / null | 未说明 | 标题 | documentation | sellersprite-mcp-interface |
| `snapshot.brand` | string / null | 未说明 | 品牌 | documentation | sellersprite-mcp-interface |
| `snapshot.imageUrl` | string / null | 未说明 | 主图 URL | documentation | sellersprite-mcp-interface |
| `snapshot.zoomImageUrl` | string / null | 未说明 | 主图放大图 URL | documentation | sellersprite-mcp-interface |
| `snapshot.price` | number / null | 未说明 | 价格 | documentation | sellersprite-mcp-interface |
| `snapshot.rating` | number / null | 未说明 | 评分 | documentation | sellersprite-mcp-interface |
| `snapshot.ratings` | integer / null | 未说明 | 评分人数 | documentation | sellersprite-mcp-interface |
| `snapshot.nodeLabelPath` | string / null | 未说明 | 类目路径 | documentation | sellersprite-mcp-interface |
| `snapshot.availableDate` | string / null | 未说明 | 上架日期，yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `snapshot.sellerId` | string / null | 未说明 | 卖家 ID | documentation | sellersprite-mcp-interface |
| `snapshot.sellerName` | string / null | 未说明 | 卖家名称 | documentation | sellersprite-mcp-interface |
| `snapshot.fulfillment` | string / null | 未说明 | 履约方式 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "asin_sales_trend",
  "arguments": {
    "asin": "B07N7KFHVH",
    "marketplace": "US",
    "metrics": [
      "parentSales",
      "childSales",
      "parentSalesAmount",
      "childSalesAmount",
      "price"
    ],
    "monthRange": {
      "startDate": "2026-03",
      "endDate": "2026-08"
    }
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "asin": "B07N7KFHVH",
  "metrics": [
    "parentSales",
    "childSales",
    "parentSalesAmount",
    "childSalesAmount",
    "price"
  ],
  "parentChangeHis": [
    {
      "date": "2024-10-16",
      "parentAsin": "B0D58N8WRB"
    },
    {
      "date": "2024-10-16",
      "parentAsin": "B0DK3RTNRK"
    }
  ],
  "recentDailySales": [
    {
      "bsr": 569,
      "dailySales": 293,
      "dailySales5MA": 293,
      "date": "2026-09-27"
    },
    {
      "bsr": 528,
      "dailySales": 317,
      "dailySales5MA": 305,
      "date": "2026-09-28"
    }
  ],
  "series": {
    "parentSales": [
      {
        "date": "2026-03",
        "value": 14797
      },
      {
        "date": "2026-04",
        "value": 14342
      }
    ],
    "childSales": [
      {
        "date": "2026-03",
        "value": 7000
      },
      {
        "date": "2026-04",
        "value": 7000
      }
    ],
    "parentSalesAmount": [
      {
        "date": "2026-03",
        "value": 186886.11
      },
      {
        "date": "2026-04",
        "value": 165936.94
      }
    ],
    "childSalesAmount": [
      {
        "date": "2026-03",
        "value": 88410
      },
      {
        "date": "2026-04",
        "value": 80990
      }
    ],
    "price": [
      {
        "date": "2026-03",
        "value": 8.49
      },
      {
        "date": "2026-04",
        "value": 8.49
      }
    ]
  }
}
```

##### `asin_prediction_sales` — 近期逐日销量估算

- id: `sellersprite:asin_prediction_sales`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `asin_prediction_sales`）
- 说明: 查询商品最近 N 天（1～365 天）每天的估算销量和 BSR，并给出区间合计和日均。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 返回的是含当天在内的历史估算值，不是对未来的预测；字段名中的 predicted 指“估算”。
  - 估算值根据 BSR 推算，不是真实订单数。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `asin` | string | true | ASIN；格式 ^B[0-9A-Z]{9}$ | documentation | sellersprite-mcp-interface |
| `days` | integer | false | 最近自然日窗口，包含当天，缺省 60 天，支持 1～365 天。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（36）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `asin` | string | 未说明 | ASIN | documentation | sellersprite-mcp-interface |
| `days` | integer | 未说明 | 实际返回的估算天数 | documentation | sellersprite-mcp-interface |
| `dateRange` | object / null | 未说明 | 实际返回的估算日期窗口；无估算点时为 null | documentation | sellersprite-mcp-interface |
| `dateRange.endDate` | string | 未说明 | 返回窗口结束日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `dateRange.startDate` | string | 未说明 | 返回窗口开始日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `daily` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `daily[].date` | string | 未说明 | 估算日期，格式 yyyy-MM-dd。截止当天 | documentation | sellersprite-mcp-interface |
| `daily[].predictedSales` | number / null | 未说明 | 该日历史估算销量（截至查询日，非未来预测；按请求 ASIN 口径，不自动聚合父体全部变体） | documentation | sellersprite-mcp-interface |
| `daily[].bsr` | integer / null | 未说明 | 该日历史估算 BSR（截至查询日） | documentation | sellersprite-mcp-interface |
| `daily[].price` | number / null | 未说明 | 该日估算价格。无估算时为 null。 | documentation | sellersprite-mcp-interface |
| `daily[].amount` | number / null | 未说明 | 该日估算销售额。无估算时为 null。 | documentation | sellersprite-mcp-interface |
| `summary` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `summary.avgDailySales` | number / null | 未说明 | 日均历史销量估算（截至查询日，非未来预测；按请求 ASIN 口径） | documentation | sellersprite-mcp-interface |
| `summary.totalPredictedSales` | number / null | 未说明 | 本次返回窗口内逐日估算销量求和（截至查询日的历史窗口，非未来预测；按请求 ASIN 口径） | documentation | sellersprite-mcp-interface |
| `monthly` | object[] | 未说明 | 自然月估算序列，按月份升序，日期 yyyy-MM。不按 days 截断。缺少有效估算时为 null。不含销量趋势。 | documentation | sellersprite-mcp-interface |
| `monthly[].date` | string | 未说明 | 自然月，格式 yyyy-MM。 | documentation | sellersprite-mcp-interface |
| `monthly[].sales` | number / null | 未说明 | 该月估算销量。缺少有效估算时为 null。 | documentation | sellersprite-mcp-interface |
| `monthly[].amount` | number / null | 未说明 | 该月估算销售额。缺少有效估算时为 null。换算口径与日销售额相同。 | documentation | sellersprite-mcp-interface |
| `monthly[].price` | number / null | 未说明 | 该月估算均价。缺少有效估算时为 null。 | documentation | sellersprite-mcp-interface |
| `snapshot` | object | 未说明 | 商品快照。标题、品牌、主图、评分、评分数、上架日期和类目路径来自 AsinService。categoryId 与 categoryLabel 来自预测类目。不含销量趋势。 | documentation | sellersprite-mcp-interface |
| `snapshot.asin` | string | 未说明 | ASIN | documentation | sellersprite-mcp-interface |
| `snapshot.title` | string / null | 未说明 | 标题 | documentation | sellersprite-mcp-interface |
| `snapshot.brand` | string / null | 未说明 | 品牌 | documentation | sellersprite-mcp-interface |
| `snapshot.imageUrl` | string / null | 未说明 | 主图 URL | documentation | sellersprite-mcp-interface |
| `snapshot.rating` | number / null | 未说明 | 评分 | documentation | sellersprite-mcp-interface |
| `snapshot.ratings` | integer / null | 未说明 | 评分数，来源为 reviews。 | documentation | sellersprite-mcp-interface |
| `snapshot.availableDate` | string / null | 未说明 | 上架日期，格式 yyyy-MM-dd。 | documentation | sellersprite-mcp-interface |
| `snapshot.category` | string / null | 未说明 | nodeLabelPath 的第一段。 | documentation | sellersprite-mcp-interface |
| `snapshot.categoryId` | string / null | 未说明 | 预测类目节点 id，来自下游 cid。 | documentation | sellersprite-mcp-interface |
| `snapshot.categoryLabel` | string / null | 未说明 | 预测类目名称，来自下游 cid。 | documentation | sellersprite-mcp-interface |
| `snapshot.nodeIdPath` | string / null | 未说明 | 类目节点路径 | documentation | sellersprite-mcp-interface |
| `snapshot.nodeLabelPath` | string / null | 未说明 | 类目名称路径 | documentation | sellersprite-mcp-interface |
| `snapshot.subcategories` | object[] / null | 未说明 | 子类目排名。无数据时为 null。 | documentation | sellersprite-mcp-interface |
| `snapshot.subcategories[].rank` | integer / null | 未说明 | 子类目排名 | documentation | sellersprite-mcp-interface |
| `snapshot.subcategories[].code` | string / null | 未说明 | 子类目节点 | documentation | sellersprite-mcp-interface |
| `snapshot.subcategories[].label` | string / null | 未说明 | 子类目名称 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "asin_prediction_sales",
  "arguments": {
    "asin": "B0725GYNG6",
    "marketplace": "US",
    "days": 2
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "asin": "B0725GYNG6",
  "daily": [
    {
      "bsr": 377,
      "date": "2026-10-25",
      "predictedSales": 382,
      "price": null,
      "amount": null
    },
    {
      "bsr": 318,
      "date": "2026-10-26",
      "predictedSales": 425,
      "price": null,
      "amount": null
    }
  ],
  "dateRange": {
    "startDate": "2026-10-25",
    "endDate": "2026-10-26"
  },
  "days": 2,
  "summary": {
    "avgDailySales": 403.5,
    "totalPredictedSales": 807
  },
  "monthly": [],
  "snapshot": {
    "asin": "B0725GYNG6"
  }
}
```

##### `bsr_prediction_sales` — 按排名估销量

- id: `sellersprite:bsr_prediction_sales`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `bsr_prediction_sales`）
- 说明: 根据一级类目和大类 BSR 排名，估算这个排名对应的日销量和月销量。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - categoryId 需为一级类目节点。
  - estMonSales 为日销量 × 30 的估算，不是逐日累加。
  - 排名区间明细（rankSales、curveSales、linerParams）需要在 includeFields 中显式指定。

**MCP 请求字段（4）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `categoryId` | string | true | 一级类目节点 id，查产品类目返回 | documentation | sellersprite-mcp-interface |
| `bsr` | integer | true | 大类 BSR 排名，1 到 10000000；最小 1，最大 10000000 | documentation | sellersprite-mcp-interface |
| `includeFields` | string[] | false | 指定需要返回的字段。 可选值为 marketplace、categoryId、categoryLabel、bsr、estDailySales、estMonSales、rankSales、rankItems、curveSales、linerParams。 最多 10 项。 缺省返回 marketplace、categoryId、categoryLabel、bsr、estDailySales、estMonSales 和 rankItems。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（13）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | 未说明 | 站点代码 | documentation | sellersprite-mcp-interface |
| `categoryId` | string | 未说明 | 一级类目节点 id | documentation | sellersprite-mcp-interface |
| `bsr` | integer | 未说明 | 查询的大类 BSR 排名 | documentation | sellersprite-mcp-interface |
| `estDailySales` | number / null | 未说明 | 预测日销量（估算口径） | documentation | sellersprite-mcp-interface |
| `estMonSales` | number / null | 未说明 | 预测近 30 天销量 | documentation | sellersprite-mcp-interface |
| `rankSales` | object / null | 未说明 | xgboost 排序销量曲线；BSR 范围 [bsr-1000, bsr+1000]，最小 1。 key 为 BSR（字符串），value 为该 BSR 的预测日销量；未选择该字段或无数据时为 null | documentation | sellersprite-mcp-interface |
| `curveSales` | object / null | 未说明 | curve 排序销量曲线；范围同 rankSales。 key 为 BSR（字符串），value 为该 BSR 的预测日销量；未选择该字段或无数据时为 null | documentation | sellersprite-mcp-interface |
| `linerParams` | number[] / null | 未说明 | 一次函数参考线参数 [w, b]，daily_sales = w * daily_bsr + b | documentation | sellersprite-mcp-interface |
| `categoryLabel` | string / null | 未说明 | 类目名称。下游没有时为 null。 | documentation | sellersprite-mcp-interface |
| `rankItems` | object[] / null | 未说明 | 附近 BSR 的日销和月销，按 BSR 升序。无数据时为 null。 | documentation | sellersprite-mcp-interface |
| `rankItems[].estDailySales` | number / null | 未说明 | 该 BSR 的预测日销。 | documentation | sellersprite-mcp-interface |
| `rankItems[].estMonthSales` | number / null | 未说明 | 该 BSR 的预测月销，口径为日销 × 30。 | documentation | sellersprite-mcp-interface |
| `rankItems[].bsr` | integer | 未说明 | 附近 BSR。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "bsr_prediction_sales",
  "arguments": {
    "marketplace": "US",
    "categoryId": "1055398",
    "bsr": 1000,
    "includeFields": [
      "marketplace",
      "categoryId",
      "bsr",
      "estDailySales",
      "estMonSales"
    ]
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "bsr": 1000,
  "categoryId": "1055398",
  "curveSales": null,
  "estDailySales": 469.16,
  "estMonSales": 14074.8,
  "linerParams": null,
  "marketplace": "US",
  "rankSales": null
}
```

##### `keepa_trend` — 价格与排名历史

- id: `sellersprite:keepa_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `keepa_trend`）
- 说明: 查询商品的逐日历史：价格、促销价、购物车价格与卖家、BSR（大类和小类）、评分、评论数、卖家数、优惠券等 16 项指标。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 所有指标共用一条时间轴：ts 为按 UTC 自然日去重后的时间点（秒级时间戳、升序，每天保留当天最后一个数据点）；series 中每个指标的数组与 ts 等长，null 表示该指标当天无数据。
  - metrics 不传时默认返回 price、bsr、rating、reviews、sellers 5 项；其余指标需显式传入，一次最多 16 项。
  - 日期窗口默认近 3 个月，最长 36 个月。
  - monthlySoldHistory 是单个规格的“近一个月购买人数”快照，不是整款月销量；整款月销量请用 asin_sales_trend 的 parentSales。
  - 类目市场

**MCP 请求字段（6）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `asin` | string | true | ASIN 或父体 ASIN；格式 ^B[0-9A-Z]{9}$ | documentation | sellersprite-mcp-interface |
| `metrics` | string[] | false | 缺省返回 price、bsr、rating、reviews、sellers。 可选值为 price、dealPrice、buybox、priceList、priceFBA、priceFBM、pricePrime、buyBoxSellerIdHistory、bsr、subSalesRank、reviews、rating、sellers、monthlySoldHistory、couponHistory、oneTimeCouponHistory。 最多 16 项。 | documentation | sellersprite-mcp-interface |
| `dateRange` | object | false | 查询日期窗口。缺省近 3 个月，上限 36 个月。 | documentation | sellersprite-mcp-interface |
| `dateRange.endDate` | string | false | 结束日期，格式 yyyy-MM-dd。缺省取 UTC 当天。查询窗口最长 36 个月。 | documentation | sellersprite-mcp-interface |
| `dateRange.startDate` | string | false | 开始日期，格式 yyyy-MM-dd。缺省时以本次生效的 endDate 往前 3 个月。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（47）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `asin` | string | 未说明 | 实际返回数据的 ASIN（关联命中时可能与请求不同） | documentation | sellersprite-mcp-interface |
| `dataAsin` | string | 未说明 | Keepa 数据实际归属的 ASIN | documentation | sellersprite-mcp-interface |
| `parentAsin` | string | 未说明 | 父体 ASIN；无父体时为 null | documentation | sellersprite-mcp-interface |
| `title` | string | 未说明 | 商品标题 | documentation | sellersprite-mcp-interface |
| `brand` | string | 未说明 | 品牌 | documentation | sellersprite-mcp-interface |
| `rootCategory` | string | 未说明 | 根类目 id | documentation | sellersprite-mcp-interface |
| `rootCategoryLabel` | string | 未说明 | 根类目名称 | documentation | sellersprite-mcp-interface |
| `nodeIdPath` | string | 未说明 | 类目节点路径 id | documentation | sellersprite-mcp-interface |
| `nodeLabelPath` | string | 未说明 | 类目节点路径名称 | documentation | sellersprite-mcp-interface |
| `metrics` | string[] | 未说明 | 本次返回的指标 | documentation | sellersprite-mcp-interface |
| `ts` | integer[] | 未说明 | 共享时间轴（秒级时间戳，升序，按 UTC 自然日去重，每日保留当日最后一个数据点） | documentation | sellersprite-mcp-interface |
| `series` | object | 未说明 | 按指标名组织的值数组；与顶层 ts 共享时间轴（UTC 自然日粒度，每日保留当日最后一个数据点），数组长度与 ts 等长 | documentation | sellersprite-mcp-interface |
| `series.price` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.dealPrice` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.buybox` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.priceList` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.priceFBA` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.priceFBM` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.pricePrime` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.buyBoxSellerIdHistory` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.bsr` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.subSalesRank` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.reviews` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.rating` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.sellers` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.monthlySoldHistory` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.couponHistory` | number[] | 未说明 | 与 ts 等长的值数组；null 表示该指标在该日期无数据；浮点保留 2 位小数 | documentation | sellersprite-mcp-interface |
| `series.oneTimeCouponHistory` | (number / string / null)[] | 未说明 | 与 ts 等长的值数组。null 表示该指标在该日期无数据。浮点保留 2 位小数。 | documentation | sellersprite-mcp-interface |
| `fbaFees` | number | 未说明 | 同一次 Keepa 查询附带的精准 FBA 总费用，站点货币金额。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `fbaItems` | object | 未说明 | FBA 费用拆项，键为费用项目，值为金额。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `variationAsins` | string[] | 未说明 | 变体 ASIN 列表。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `imageUrl` | string | 未说明 | 主图 URL。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `zoomImageUrl` | string | 未说明 | 主图放大图 URL。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `imageUrls` | string[] | 未说明 | 图片 URL 列表。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `productStatus` | string | 未说明 | 商品状态，可为 STANDARD、DOWNLOADABLE、EBOOK、INACCESSIBLE、INVALID、VARIATION_PARENT 或 UNKNOWN。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `availabilityAmazon` | string | 未说明 | 亚马逊跟卖状态。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `asinUrl` | string | 未说明 | ASIN 链接。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `brandUrl` | string | 未说明 | 品牌链接。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `salesRankUrl` | string | 未说明 | 销售排名链接。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `dimensions` | string | 未说明 | 净尺寸原文。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `dimensionsSize` | integer[] | 未说明 | 净尺寸长宽高，单位厘米。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `weight` | string | 未说明 | 净重量原文。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `weightGram` | integer | 未说明 | 净重量，单位克。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `pkgDimensions` | string | 未说明 | 包装尺寸原文。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `pkgDimensionsSize` | integer[] | 未说明 | 包装尺寸长宽高，单位厘米。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `pkgWeight` | string | 未说明 | 包装重量原文。无数据时省略。 | documentation | sellersprite-mcp-interface |
| `pkgWeightGram` | integer | 未说明 | 包装重量，单位克。无数据时省略。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "keepa_trend",
  "arguments": {
    "asin": "B0725GYNG6",
    "marketplace": "US",
    "dateRange": {
      "startDate": "2026-08-01",
      "endDate": "2026-08-31"
    },
    "metrics": [
      "price",
      "bsr"
    ]
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "asin": "B0725GYNG6",
  "brand": "Amazon Basics",
  "dataAsin": "B0725GYNG6",
  "metrics": [
    "price",
    "bsr"
  ],
  "nodeIdPath": "1055398:284507:289668:289719:3736921",
  "nodeLabelPath": "Home & Kitchen:Kitchen & Dining:Bakeware:Baking Tools & Accessories:Baking Mats",
  "parentAsin": "B0HLL4Y52C",
  "rootCategory": "1055398",
  "rootCategoryLabel": "Home & Kitchen",
  "series": {
    "price": [
      13.59,
      13.59,
      13.59,
      13.59,
      13.59,
      13.59
    ],
    "bsr": [
      568,
      558,
      528,
      515,
      521,
      485
    ]
  },
  "title": "Amazon Basics Silicone Rectangular Baking Mat, Non-Stick, Reusable, Dishwasher Safe, Food Safe, Heat Resistant, 16.5\" x 11.6\", Beige/Gray, 2-Pack",
  "ts": [
    1785618480,
    1785711000,
    1785797040,
    1785881160,
    1785963540,
    1786055400
  ]
}
```

##### `category_search` — 类目搜索

- id: `sellersprite:category_search`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `category_search`）
- 说明: 按类目名或产品词查找类目，返回类目的完整节点路径；也可以列出某个类目的子类目。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 其他类目工具的 categoryId 都需要完整节点路径（如 1055398:284507:289668:289719:3736921），请先用本工具获取。
  - 按类目名匹配。非英语站点请使用当地语言的类目名（如德国站用 Näpfe）；搜不到时可先搜上一级类目，再逐级查看子类目。

**MCP 请求字段（7）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `keyword` | string | false | 类目名或产品词，缺省不做关键词过滤。按类目名检索是获取完整节点路径的推荐方式（返回的 categoryId 即完整路径） | documentation | sellersprite-mcp-interface |
| `categoryId` | string | false | 类目节点 ID 完整路径，传入时返回其子类目。深层节点的短节点 ID 无法解析；其他类目工具传短节点 ID 会查不到数据 | documentation | sellersprite-mcp-interface |
| `includeSubcategories` | boolean | false | 保留参数。当前查询范围由 keyword 和 categoryId 决定。 | documentation | sellersprite-mcp-interface |
| `page` | object | false | 分页窗口 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | false | 每页条数，默认 100；最小 1，最大 100 | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | false | offset 起点，默认 0；最小 0，最大 3000 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（11）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `items` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].categoryId` | string / null | 未说明 | 类目节点 ID 完整路径（可直接用作其他类目工具的 categoryId） | documentation | sellersprite-mcp-interface |
| `items[].name` | string / null | 未说明 | 类目名称 | documentation | sellersprite-mcp-interface |
| `items[].nodePath` | string[] / null | 未说明 | 类目路径 | documentation | sellersprite-mcp-interface |
| `items[].productCount` | integer / null | 未说明 | 类目搜索节点的商品数量（来自 bsr_sales_nearly 表，反映近30天快照的在售商品数，与类目报告/需求报告的商品数口径不同） | documentation | sellersprite-mcp-interface |
| `page` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | 未说明 |  | documentation | sellersprite-mcp-interface |
| `page.size` | integer | 未说明 |  | documentation | sellersprite-mcp-interface |
| `page.truncated` | boolean | 未说明 | 每次都会返回。为 true 表示结果因 maxTotalDepth 截断，不代表数据自然取完；为 false 表示未因深度上限截断 | documentation | sellersprite-mcp-interface |
| `page.hasMore` | boolean | 未说明 | 当前深度窗口内是否还存在合法的下一页；到达 maxTotalDepth 深度上限时为 false | documentation | sellersprite-mcp-interface |
| `page.nextCursor` | integer | 未说明 | 下一页起点；仅在 hasMore=true 时返回，hasMore=false 时省略 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "category_search",
  "arguments": {
    "marketplace": "US",
    "keyword": "Scrubbers",
    "includeSubcategories": true,
    "page": {
      "cursor": 0,
      "size": 100
    }
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "items": [
    {
      "categoryId": "16310091:317971011:3310260011:3310269011",
      "name": "Industrial & Scientific:Janitorial & Sanitation Supplies:Cleaning Tools:Scouring Pads & Scrubbers",
      "nodePath": [
        "Industrial & Scientific:Janitorial & Sanitation Supplies:Cleaning Tools:Scouring Pads & Scrubbers"
      ],
      "productCount": 268
    }
  ],
  "page": {
    "cursor": 0,
    "hasMore": false,
    "size": 100,
    "truncated": false
  }
}
```

##### `category_stats_list` — 类目筛选与对比

- id: `sellersprite:category_stats_list`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `category_stats_list`）
- 说明: 按市场规模、价格、竞争、新品、卖家结构等几十项指标批量筛选类目，或者对比多个类目。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - dataRange 可选 LAST_30_DAYS（默认）或 LAST_24_MONTHS；部分筛选条件只支持其中一种，说明见参数表。
  - 统计基于类目头部样本（sampleCount 默认 100，可选 100–500），与亚马逊选品指南针的全量数据口径不同。
  - 比例类条件用小数表示，如 0.15 表示 15%。

**MCP 请求字段（51）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `categoryId` | string | true | 类目节点 ID 完整路径（冒号分隔，如 1055398:284507:289668:289719:3736921）；深层节点的短节点 ID 会查不到数据，请先用 category_search(keyword=类目名) 获取完整路径 | documentation | sellersprite-mcp-interface |
| `dataRange` | string | false | 查询数据范围：LAST_30_DAYS=近30天（默认）；LAST_24_MONTHS=近24个月；可选值：LAST_30_DAYS、LAST_24_MONTHS | documentation | sellersprite-mcp-interface |
| `departmentKeyword` | string | false | 类目名关键词 | documentation | sellersprite-mcp-interface |
| `language` | string | false | 类目名称语言。EN=英文原始名称，CN=中文翻译（默认）；可选值：EN、CN | documentation | sellersprite-mcp-interface |
| `sampleCount` | integer | false | 统计样本档位 100/200/300/400/500，默认 100；该档位决定各月 TopN 样本切分与汇总去重范围。LAST_30_DAYS 与 LAST_24_MONTHS 均支持；最小 100，最大 500 | documentation | sellersprite-mcp-interface |
| `sellerNation` | string | false | 卖家所属地过滤 | documentation | sellersprite-mcp-interface |
| `orderField` | string | false | 排序字段，缺省 total_sales。LAST_30_DAYS 支持 total_products/brands/sellers/total_sales/total_revenue/avg_sales/avg_revenue/avg_price/avg_reviews/avg_rating/avg_bsr/avg_volume/avg_weight/avg_profit/yoy_growth_rate/ranking/top_products/top3_avg_/top5_avg_/top10_avg_*/l1\|l3\|l6\|l12_new_avg_rating；LAST_24_MONTHS 支持 total_products/brands/sellers/total_sales/total_revenue/avg_sales/annual_growth_rate/yoy_growth_rate/avg_revenue/avg_price/weighted_avg_price/avg_bsr/avg_ratings/avg_rating/avg_volume/avg_weight/avg_profit/avg_sellers/ebc_ratio/amz_ratio/fba_ratio/fbm_ratio；可选值：total_products、brands、sellers、total_sales、total_revenue、avg_sales、avg_revenue、avg_price、avg_reviews、avg_rating、avg_bsr、avg_volume、avg_weight、avg_profit、yoy_growth_rate、ranking、top_products、top3_avg_bsr、top3_avg_sales、top3_avg_revenue、top5_avg_bsr、top5_avg_sales、top5_avg_revenue、top10_avg_bsr、top10_avg_sales、top10_avg_revenue、l1_new_avg_rating、l3_new_avg_rating、l6_new_avg_rating、l12_new_avg_rating、annual_growth_rate、weighted_avg_price、avg_ratings、avg_sellers、ebc_ratio、amz_ratio、fba_ratio、fbm_ratio | documentation | sellersprite-mcp-interface |
| `desc` | boolean | false | 是否降序，默认 true | documentation | sellersprite-mcp-interface |
| `page` | object | false | 分页窗口 | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | false | offset 起点，默认 0；最小 0，最大 3000 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | false | 每页条数，默认 100；最小 1，最大 100 | documentation | sellersprite-mcp-interface |
| `totalProducts` | 区间 | false | 商品总数区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `avgSales` | 区间 | false | 平均销量区间过滤。仅 LAST_30_DAYS 支持 | documentation | sellersprite-mcp-interface |
| `avgRevenue` | 区间 | false | 平均销售额区间过滤。仅 LAST_30_DAYS 支持 | documentation | sellersprite-mcp-interface |
| `avgPrice` | 区间 | false | 平均价格区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `avgRating` | 区间 | false | 平均星级区间过滤。仅 LAST_30_DAYS 支持 | documentation | sellersprite-mcp-interface |
| `avgBsr` | 区间 | false | 平均 BSR 区间过滤。仅 LAST_30_DAYS 支持 | documentation | sellersprite-mcp-interface |
| `avgWeight` | 区间 | false | 平均重量区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `avgProfit` | 区间 | false | 平均利润区间过滤。仅 LAST_30_DAYS 支持 | documentation | sellersprite-mcp-interface |
| `brands` | 区间 | false | 品牌数区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `sellers` | 区间 | false | 卖家数区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `avgSellers` | 区间 | false | 平均卖家数区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `sellerRatio` | 区间 | false | 国别卖家占比区间过滤（sellerNation 对应国家的卖家占比）。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `amzRatio` | 区间 | false | 自营占比区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `ebcRatio` | 区间 | false | A+ 页面占比区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `fbaProportion` | 区间 | false | FBA 占比区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `fbmRatio` | 区间 | false | FBM 占比区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `newProportion` | 区间 | false | 新品占比区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `brandConcentration` | 区间 | false | 头部品牌集中度区间过滤（头部 3 品牌销量份额；部分归档表为 top5 口径）。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `productConcentration` | 区间 | false | 头部商品集中度区间过滤（头部 3 商品口径；部分归档表为 top5）。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `sellerConcentration` | 区间 | false | 头部卖家集中度区间过滤（头部 3 卖家口径；部分归档表为 top5）。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `headListingAvgSales` | 区间 | false | 头部商品平均销量区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `headListingAvgRevenue` | 区间 | false | 头部商品平均销售额区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `headListingAvgBsr` | 区间 | false | 头部商品平均 BSR 区间过滤。仅 LAST_30_DAYS 支持 | documentation | sellersprite-mcp-interface |
| `newAvgSales` | 区间 | false | 新品销量区间过滤。LAST_30_DAYS 为新品平均销量；LAST_24_MONTHS 实际过滤新品总销量，注意口径差异 | documentation | sellersprite-mcp-interface |
| `newAvgRevenue` | 区间 | false | 新品销售额区间过滤。LAST_30_DAYS 为新品平均销售额；LAST_24_MONTHS 实际过滤新品总销售额，注意口径差异 | documentation | sellersprite-mcp-interface |
| `newAvgPrice` | 区间 | false | 新品价格区间过滤。LAST_30_DAYS 为新品平均价；LAST_24_MONTHS 为新品加权均价 | documentation | sellersprite-mcp-interface |
| `newAvgRating` | 区间 | false | 新品平均星级区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `newAvgReviews` | 区间 | false | 新品平均评论数区间过滤。仅 LAST_30_DAYS 支持 | documentation | sellersprite-mcp-interface |
| `newSalesRatio` | 区间 | false | 新品销量占比区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `returnRatio` | 区间 | false | 退货率区间过滤。仅 LAST_24_MONTHS 支持 | documentation | sellersprite-mcp-interface |
| `totalSales` | 区间 | false | 类目总销量区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `totalRevenue` | 区间 | false | 类目总销售额区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `yoyGrowthRate` | 区间 | false | 同比增长率区间过滤（小数，0.15 表示 15%）。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `annualGrowthRate` | 区间 | false | 年增长率区间过滤。仅 LAST_24_MONTHS 支持 | documentation | sellersprite-mcp-interface |
| `avgVolume` | 区间 | false | 平均体积区间过滤。两种口径均支持 | documentation | sellersprite-mcp-interface |
| `avgReviews` | 区间 | false | 全商品平均评论数区间过滤。仅 LAST_30_DAYS 支持 | documentation | sellersprite-mcp-interface |
| `newCount` | 区间 | false | 新品数量区间过滤。仅 LAST_30_DAYS 支持 | documentation | sellersprite-mcp-interface |
| `sellerNations` | string[] | false | 卖家归属地多值过滤，如 ["CN","US"] | documentation | sellersprite-mcp-interface |
| `tags` | string[] | false | 类目标签过滤。仅 LAST_24_MONTHS 支持 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（104）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `dataRange` | string | 未说明 | 数据范围：LAST_30_DAYS / LAST_24_MONTHS | documentation | sellersprite-mcp-interface |
| `items` | object[] | 未说明 | 类目统计行；字段为两种口径的并集，未命中口径的字段为 null | documentation | sellersprite-mcp-interface |
| `items[].marketId` | integer | 未说明 | 站点市场 ID | documentation | sellersprite-mcp-interface |
| `items[].currency` | string | 未说明 | 货币代码 | documentation | sellersprite-mcp-interface |
| `items[].nodeIdPath` | string | 未说明 | 类目节点 ID 路径 | documentation | sellersprite-mcp-interface |
| `items[].nodeLabelPathLocale` | string | 未说明 | 类目名称路径（本地化） | documentation | sellersprite-mcp-interface |
| `items[].ranking` | integer | 未说明 | 排名 | documentation | sellersprite-mcp-interface |
| `items[].currentMonth` | integer / null | 未说明 | 统计月份 yyyyMM。近 30 天口径为 null，210001 不是月份 | documentation | sellersprite-mcp-interface |
| `items[].sampleCount` | integer | 未说明 | 各月 Top{档位} 样本按 ASIN 去重后的商品总数（跨月汇总值，非档位值、非单月样本数；单月样本数见 monthlyList[].products，仅 category_report_detail 提供） | documentation | sellersprite-mcp-interface |
| `items[].totalProducts` | integer | 未说明 | 商品总数 | documentation | sellersprite-mcp-interface |
| `items[].brands` | integer | 未说明 | 品牌数 | documentation | sellersprite-mcp-interface |
| `items[].sellers` | integer | 未说明 | 卖家数 | documentation | sellersprite-mcp-interface |
| `items[].totalSales` | integer | 未说明 | 月总销量（类目聚合口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `items[].totalRevenue` | number | 未说明 | 月总销售额 | documentation | sellersprite-mcp-interface |
| `items[].avgSales` | integer | 未说明 | 月均销量（类目聚合口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `items[].avgRevenue` | number | 未说明 | 月均销售额 | documentation | sellersprite-mcp-interface |
| `items[].avgPrice` | number | 未说明 | 平均价格 | documentation | sellersprite-mcp-interface |
| `items[].weightedAvgPrice` | number | 未说明 | 加权平均价格（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].avgBsr` | integer | 未说明 | 平均 BSR | documentation | sellersprite-mcp-interface |
| `items[].avgRatings` | integer | 未说明 | 平均评分数（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].avgRating` | number | 未说明 | 平均星级 | documentation | sellersprite-mcp-interface |
| `items[].avgProfit` | number | 未说明 | 平均利润率 | documentation | sellersprite-mcp-interface |
| `items[].avgSellers` | number | 未说明 | 平均卖家数（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].ebcRatio` | number | 未说明 | A+ 商品占比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].amzRatio` | number | 未说明 | Amazon 自营占比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].fbaRatio` | number | 未说明 | FBA 占比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].fbmRatio` | number | 未说明 | FBM 占比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].sellerNation` | string | 未说明 | 头部样本卖家归属地 code（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].sellerNationLabel` | string | 未说明 | 头部样本卖家归属地（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].sellerRatio` | number | 未说明 | 头部样本卖家归属地占比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].returnRatio` | number | 未说明 | 退货率（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].avgReturnRatio` | number | 未说明 | 同类目平均退货率（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].searchToPurchaseRatio` | number | 未说明 | 搜索购买比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].avgSearchToPurchaseRatio` | number | 未说明 | 同类目搜索购买比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].glanceViews` | integer | 未说明 | 浏览量（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `items[].avgReviews` | integer | 未说明 | 全商品平均评论数。仅近30天口径 | documentation | sellersprite-mcp-interface |
| `items[].yoyGrowthRate` | number | 未说明 | 同比增长率（小数）。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].annualGrowthRate` | number | 未说明 | 年增长率（小数）。仅近24个月口径 | documentation | sellersprite-mcp-interface |
| `items[].avgVolume` | number | 未说明 | 平均体积。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].avgWeight` | number | 未说明 | 平均重量。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].topProducts` | integer | 未说明 | TopN 样本商品数。仅近30天口径 | documentation | sellersprite-mcp-interface |
| `items[].collectFlag` | integer | 未说明 | 采集标记。仅近30天口径 | documentation | sellersprite-mcp-interface |
| `items[].top3AvgBsr` | integer | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top3AvgSales` | integer | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top3AvgRevenue` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5AvgBsr` | integer | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5AvgSales` | integer | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5AvgRevenue` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10AvgBsr` | integer | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10AvgSales` | integer | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10AvgRevenue` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20AvgBsr` | integer | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20AvgSales` | integer | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20AvgRevenue` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top3ProductSales` | integer | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top3BrandSales` | integer | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top3SellerSales` | integer | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top3ProductRevenue` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top3BrandRevenue` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top3SellerRevenue` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top3ProductCrn` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top3BrandCrn` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top3SellerCrn` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5ProductSales` | integer | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5BrandSales` | integer | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5SellerSales` | integer | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5ProductRevenue` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5BrandRevenue` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5SellerRevenue` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5ProductCrn` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5BrandCrn` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top5SellerCrn` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10ProductSales` | integer | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10BrandSales` | integer | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10SellerSales` | integer | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10ProductRevenue` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10BrandRevenue` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10SellerRevenue` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10ProductCrn` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10BrandCrn` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top10SellerCrn` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20ProductSales` | integer | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20BrandSales` | integer | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20SellerSales` | integer | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20ProductRevenue` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20BrandRevenue` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20SellerRevenue` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20ProductCrn` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20BrandCrn` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].top20SellerCrn` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `items[].newCount` | integer | 未说明 | 新品数量（近 3 个月口径） | documentation | sellersprite-mcp-interface |
| `items[].newRatio` | number | 未说明 | 新品占比（新品数 / 样本数，0-1 小数） | documentation | sellersprite-mcp-interface |
| `items[].newAvgSales` | integer | 未说明 | 新品平均销量 | documentation | sellersprite-mcp-interface |
| `items[].newSalesRatio` | number | 未说明 | 新品销量占比（新品总销量 / 类目总销量，0-1 小数） | documentation | sellersprite-mcp-interface |
| `items[].nodeLabelPath` | string | 未说明 | 类目名称路径（原始英文/数据源名称，未机器翻译）。 | documentation | sellersprite-mcp-interface |
| `page` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | 未说明 | 当前 offset | documentation | sellersprite-mcp-interface |
| `page.size` | integer | 未说明 | 每页条数 | documentation | sellersprite-mcp-interface |
| `page.hasMore` | boolean | 未说明 | 当前深度窗口内是否还存在合法的下一页；到达 maxTotalDepth 深度上限时为 false | documentation | sellersprite-mcp-interface |
| `page.nextCursor` | integer | 未说明 | 下一页 offset；仅在 hasMore=true 时返回，hasMore=false 时省略 | documentation | sellersprite-mcp-interface |
| `page.truncated` | boolean | 未说明 | 每次都会返回。为 true 表示结果因 maxTotalDepth 截断，不是已经取完；为 false 表示未因深度上限截断 | documentation | sellersprite-mcp-interface |
| `periodStart` | string | 未说明 | 数据实际覆盖的日期区间起点，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `periodEnd` | string | 未说明 | 数据实际覆盖的日期区间终点，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `sampleCount` | integer / null | 未说明 | 本次请求的样本档位（如 100/200/300/400/500） | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "category_stats_list",
  "arguments": {
    "categoryId": "2619533011",
    "marketplace": "US",
    "dataRange": "LAST_30_DAYS",
    "sampleCount": 100,
    "avgPrice": {
      "min": 18,
      "max": 45
    },
    "avgReviews": {
      "max": 800
    },
    "productConcentration": {
      "max": 0.35
    },
    "brandConcentration": {
      "max": 0.35
    },
    "orderField": "avg_sales",
    "desc": true,
    "page": {
      "cursor": 0,
      "size": 20
    },
    "language": "CN"
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "dataRange": "LAST_30_DAYS",
  "items": [
    {
      "avgBsr": 47011,
      "avgPrice": 19.32,
      "avgProfit": 59.8,
      "avgRating": 4.6,
      "avgRevenue": 3395,
      "avgReviews": 340,
      "avgSales": 199,
      "avgVolume": 157.62,
      "avgWeight": 0.6712,
      "brands": 91,
      "collectFlag": 0,
      "currency": "USD",
      "marketId": 1,
      "newAvgSales": 177,
      "newCount": 5,
      "newRatio": 0.05,
      "newSalesRatio": 0.0446,
      "nodeIdPath": "2619533011:2975241011:2975302011",
      "nodeLabelPathLocale": "宠物用品:猫:纪念物",
      "ranking": 1,
      "sellers": 93,
      "top10AvgBsr": 15634,
      "top10AvgRevenue": 8482.8,
      "top10AvgSales": 612,
      "top10BrandCrn": 0.3447,
      "top10BrandRevenue": 100037.92,
      "top10BrandSales": 6877,
      "top10ProductCrn": 0.3072,
      "top10ProductRevenue": 84828.01,
      "top10ProductSales": 6128,
      "top10SellerCrn": 0.3398,
      "top10SellerRevenue": 98589.1,
      "top10SellerSales": 6779,
      "top20AvgBsr": 19379,
      "top20AvgRevenue": 6594.31,
      "top20AvgSales": 463,
      "top20BrandCrn": 0.5139,
      "top20BrandRevenue": 152762.97,
      "top20BrandSales": 10253,
      "top20ProductCrn": 0.4645,
      "top20ProductRevenue": 131886.24,
      "top20ProductSales": 9267,
      "top20SellerCrn": 0.5051,
      "top20SellerRevenue": 149932.74,
      "top20SellerSales": 10076,
      "top3AvgBsr": 10998,
      "top3AvgRevenue": 10012.36,
      "top3AvgSales": 897,
      "top3BrandCrn": 0.157,
      "top3BrandRevenue": 39158.28,
      "top3BrandSales": 3132,
      "top3ProductCrn": 0.1349,
      "top3ProductRevenue": 30037.08,
      "top3ProductSales": 2692,
      "top3SellerCrn": 0.157,
      "top3SellerRevenue": 39158.28,
      "top3SellerSales": 3132,
      "top5AvgBsr": 13172,
      "top5AvgRevenue": 9229.96,
      "top5AvgSales": 771,
      "top5BrandCrn": 0.219,
      "top5BrandRevenue": 63134.31,
      "top5BrandSales": 4369,
      "top5ProductCrn": 0.1934,
      "top5ProductRevenue": 46149.81,
      "top5ProductSales": 3859,
      "top5SellerCrn": 0.219,
      "top5SellerRevenue": 63134.31,
      "top5SellerSales": 4369,
      "topProducts": 100,
      "totalProducts": 1347,
      "totalRevenue": 339455.71,
      "totalSales": 19950
    }
  ],
  "page": {
    "cursor": 0,
    "size": 20,
    "hasMore": false,
    "truncated": false
  },
  "periodEnd": "2026-10-26",
  "periodStart": "2026-09-27",
  "sampleCount": 100
}
```

##### `category_report_detail` — 类目报告

- id: `sellersprite:category_report_detail`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `category_report_detail`）
- 说明: 查询单个类目的市场报告：规模、价格、评分、品牌和卖家集中度、新品表现、卖家所在地等；可看近 30 天快照，也可看近 24 个月逐月明细。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - dataRange 为 LAST_30_DAYS（默认）时返回近 30 天快照，返回中带实际起止日期；为 LAST_24_MONTHS 时返回汇总和 24 个月逐月明细（monthlyList）。
  - 统计基于类目头部样本（sampleCount 默认 100），topN 决定集中度按头部几名计算（3/5/10/20）。
  - includeFields 只用于近 30 天口径，可选值见参数表；不在可选值中的字段名会被拒绝并列出允许值。
  - 查询指定历史月份请传 currentMonth（yyyyMM）。

**MCP 请求字段（11）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `categoryId` | string | true | 类目节点 ID 完整路径（冒号分隔，如 1055398:284507:289668:289719:3736921）；深层节点的短节点 ID 会查不到数据，请先用 category_search(keyword=类目名) 获取完整路径 | documentation | sellersprite-mcp-interface |
| `dataRange` | string | false | 查询数据范围：LAST_30_DAYS=近30天（默认）；LAST_24_MONTHS=近24个月完整报告；可选值：LAST_30_DAYS、LAST_24_MONTHS | documentation | sellersprite-mcp-interface |
| `sampleCount` | integer | false | 统计样本档位 100/200/300/400/500，默认 100；该档位决定各月 TopN 样本切分与汇总去重范围；最小 100，最大 500 | documentation | sellersprite-mcp-interface |
| `topN` | integer | false | 头部 TopN 档位：3/5/10/20，默认 10；决定 competition / brandConcentration / sellerConcentration 等头部口径。仅 LAST_30_DAYS 支持；可选值：3、5、10、20 | documentation | sellersprite-mcp-interface |
| `newReleaseNum` | integer | false | 新品定义月数，默认 3。仅 LAST_30_DAYS 支持；最小 1，最大 12 | documentation | sellersprite-mcp-interface |
| `currentMonth` | integer | false | 数据归档月份 yyyyMM。只有用户明确要求指定历史月份时才传；不要根据当前日期主动推断。不传时使用近 30 天默认口径；仅 LAST_30_DAYS 支持 | documentation | sellersprite-mcp-interface |
| `asins` | string[] | false | 可选 ASIN 集合，聚合该组 ASIN 的报告；仅 LAST_30_DAYS 支持；最多 100 项 | documentation | sellersprite-mcp-interface |
| `language` | string | false | 类目名称语言。EN=英文原始名称，CN=中文翻译（默认）；可选值：EN、CN | documentation | sellersprite-mcp-interface |
| `familyMerge` | boolean | false | 变体合并口径；仅 LAST_30_DAYS 支持 | documentation | sellersprite-mcp-interface |
| `includeFields` | string[] | false | 仅用于 LAST_30_DAYS 口径的基础盘字段裁剪。不传或为空时返回全部支持字段。传入时仅返回命中的支持字段。LAST_24_MONTHS 口径不支持该参数。 可选值为 categoryId、name、nodePath、productCount、totalRevenue、avgRevenue、competition、newProductFeasibility、avgPrice、avgRating、currency、sampleProducts、brands、sellers、avgBsr、avgSales、avgProfit、avgSellers、avgVolume、avgWeight、avgReviews、avgReviewsIncr、sellerNationRatios、shelfDateProducts、firstShelfDate、lastShelfDate、headProducts、headAvgBsr、headAvgSales、headAvgRevenue、headAvgPrice、headAvgReviews、headAvgReviewsIncr、headAvgRating、brandConcentration、sellerConcentration、peerAvgProductConcentration、peerAvgBrandConcentration、peerAvgSellerConcentration、peerMarkets、newCount、newAvgPrice、newAvgReviews、minNewReviews、maxNewReviews、newAvgRating、newAvgSales、newAvgBsr、newAvgRevenue、newSalesRatio、totalSales、availableMonths、latestMonth、collectFlag。 最多 54 项。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（231）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `periodStart` | string | 未说明 | 数据实际覆盖的日期区间起点，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `periodEnd` | string | 未说明 | 数据实际覆盖的日期区间终点，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `dataMonth` | string / null | 未说明 | 实际使用的归档月份，格式 yyyyMM；近 30 天默认口径为 null，近 24 个月口径用 startMonth/endMonth 表示 | documentation | sellersprite-mcp-interface |
| `dataRange` | string | 未说明 | 数据范围：LAST_30_DAYS / LAST_24_MONTHS | documentation | sellersprite-mcp-interface |
| `categoryId` | string | 未说明 | 类目节点 ID 路径 | documentation | sellersprite-mcp-interface |
| `name` | string | 未说明 | 类目名称（末级节点） | documentation | sellersprite-mcp-interface |
| `nodePath` | string[] | 未说明 | 类目名称路径列表 | documentation | sellersprite-mcp-interface |
| `productCount` | integer | 未说明 | 商品总数；来自 MarketStatsMonthly 归档表，反映指定样本量下的去重 ASIN 数，与类目搜索/需求报告口径不同。近30天口径返回 | documentation | sellersprite-mcp-interface |
| `competition` | number | 未说明 | 竞争度（头部商品集中度，口径随 topN 档位，默认 Top10）；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `newProductFeasibility` | number | 未说明 | 新品可行性（新品占比）；近30天口径返回 | documentation | sellersprite-mcp-interface |
| `avgPrice` | number | 未说明 | 平均价格；近30天口径返回 | documentation | sellersprite-mcp-interface |
| `avgRating` | number | 未说明 | 平均星级；近30天口径返回 | documentation | sellersprite-mcp-interface |
| `currency` | string / null | 未说明 | 币种；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `sampleProducts` | integer / null | 未说明 | 样本商品数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `brands` | integer / null | 未说明 | 品牌数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `sellers` | integer / null | 未说明 | 卖家数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `avgBsr` | integer / null | 未说明 | 平均 BSR；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `avgSales` | integer / null | 未说明 | 月均销量；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `avgProfit` | number / null | 未说明 | 平均利润率；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `avgSellers` | number / null | 未说明 | 平均卖家数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `avgVolume` | number / null | 未说明 | 平均体积；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `avgWeight` | number / null | 未说明 | 平均重量；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `avgReviews` | integer / null | 未说明 | 平均评论数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `avgReviewsIncr` | integer / null | 未说明 | 月评论平均增长数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `sellerNationRatios` | object[] | 未说明 | 卖家归属地占比列表；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `sellerNationRatios[].ratio` | number / null | 未说明 | 占比 | documentation | sellersprite-mcp-interface |
| `sellerNationRatios[].nation` | string / null | 未说明 | 国家名称 | documentation | sellersprite-mcp-interface |
| `sellerNationRatios[].code` | string / null | 未说明 | 国家代码 | documentation | sellersprite-mcp-interface |
| `shelfDateProducts` | integer / null | 未说明 | 上架时间趋势中的商品数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `firstShelfDate` | string / null | 未说明 | 商品首次上架日期；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `lastShelfDate` | string / null | 未说明 | 商品最新上架日期；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `headProducts` | integer / null | 未说明 | 头部 Listing 前 N 名商品样本数（N 由 topN 决定）；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `headAvgBsr` | integer / null | 未说明 | 头部 Listing 前 N 名平均 BSR；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `headAvgSales` | integer / null | 未说明 | 头部 Listing 前 N 名月均销量；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `headAvgRevenue` | number / null | 未说明 | 头部 Listing 前 N 名月均销售额；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `headAvgPrice` | number / null | 未说明 | 头部 Listing 前 N 名平均价格；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `headAvgReviews` | integer / null | 未说明 | 头部 Listing 前 N 名平均评论数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `headAvgReviewsIncr` | integer / null | 未说明 | 头部 Listing 前 N 名月评论平均增长数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `headAvgRating` | number / null | 未说明 | 头部 Listing 前 N 名平均星级；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `brandConcentration` | number / null | 未说明 | 头部品牌集中度（口径随 topN 档位，默认 Top10 品牌销量占比）；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `sellerConcentration` | number / null | 未说明 | 头部卖家集中度（口径随 topN 档位）；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `peerAvgProductConcentration` | number / null | 未说明 | 同级类目平均头部商品集中度（对比基准）；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `peerAvgBrandConcentration` | number / null | 未说明 | 同级类目平均头部品牌集中度（对比基准）；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `peerAvgSellerConcentration` | number / null | 未说明 | 同级类目平均头部卖家集中度（对比基准）；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `peerMarkets` | integer / null | 未说明 | 同级细分市场数量（peerAvg* 基准的样本范围）；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `newCount` | integer / null | 未说明 | 新品数量（newReleaseNum 定义）；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `newAvgPrice` | number / null | 未说明 | 新品平均价格；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `newAvgReviews` | integer / null | 未说明 | 新品平均评论数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `minNewReviews` | integer / null | 未说明 | 最低新品评论数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `maxNewReviews` | integer / null | 未说明 | 最高新品评论数；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `newAvgRating` | number / null | 未说明 | 新品平均星级；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `newAvgSales` | integer / null | 未说明 | 新品月均销量；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `newAvgBsr` | integer / null | 未说明 | 新品平均 BSR；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `newAvgRevenue` | number / null | 未说明 | 新品月均销售额；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `newSalesRatio` | number / null | 未说明 | 新品销量占比（新品总销量 / 类目总销量，0-1 小数）；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `totalSales` | integer / null | 未说明 | 类目总销量；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `availableMonths` | integer[] | 未说明 | 可用的归档月份列表（yyyyMM）；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `latestMonth` | integer / null | 未说明 | 最新归档月份 yyyyMM；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `collectFlag` | integer / null | 未说明 | 采集状态标记；仅 LAST_30_DAYS 口径按 includeFields 返回 | documentation | sellersprite-mcp-interface |
| `startMonth` | integer | 未说明 | 统计起始月份 yyyyMM；近24个月口径返回 | documentation | sellersprite-mcp-interface |
| `endMonth` | integer | 未说明 | 统计截至月份 yyyyMM；近24个月口径返回 | documentation | sellersprite-mcp-interface |
| `period` | integer | 未说明 | 统计月份数；近24个月口径返回 | documentation | sellersprite-mcp-interface |
| `summary` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `summary.marketId` | integer | 未说明 | 站点市场 ID | documentation | sellersprite-mcp-interface |
| `summary.currency` | string | 未说明 | 货币代码 | documentation | sellersprite-mcp-interface |
| `summary.nodeIdPath` | string | 未说明 | 类目节点 ID 路径 | documentation | sellersprite-mcp-interface |
| `summary.nodeLabelPathLocale` | string | 未说明 | 类目名称路径（本地化） | documentation | sellersprite-mcp-interface |
| `summary.ranking` | integer | 未说明 | 排名 | documentation | sellersprite-mcp-interface |
| `summary.currentMonth` | integer / null | 未说明 | 统计月份 yyyyMM。近 30 天口径为 null，210001 不是月份 | documentation | sellersprite-mcp-interface |
| `summary.sampleCount` | integer | 未说明 | 各月 Top{档位} 样本按 ASIN 去重后的商品总数（跨月汇总值，非档位值、非单月样本数；单月样本数见 monthlyList[].products，仅 category_report_detail 提供） | documentation | sellersprite-mcp-interface |
| `summary.totalProducts` | integer | 未说明 | 商品总数 | documentation | sellersprite-mcp-interface |
| `summary.brands` | integer | 未说明 | 品牌数 | documentation | sellersprite-mcp-interface |
| `summary.sellers` | integer | 未说明 | 卖家数 | documentation | sellersprite-mcp-interface |
| `summary.totalSales` | integer | 未说明 | 月总销量（类目聚合口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `summary.totalRevenue` | number | 未说明 | 月总销售额 | documentation | sellersprite-mcp-interface |
| `summary.avgSales` | integer | 未说明 | 月均销量（类目聚合口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `summary.avgRevenue` | number | 未说明 | 月均销售额 | documentation | sellersprite-mcp-interface |
| `summary.avgPrice` | number | 未说明 | 平均价格 | documentation | sellersprite-mcp-interface |
| `summary.weightedAvgPrice` | number | 未说明 | 加权平均价格（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.avgBsr` | integer | 未说明 | 平均 BSR | documentation | sellersprite-mcp-interface |
| `summary.avgRatings` | integer | 未说明 | 平均评分数（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.avgRating` | number | 未说明 | 平均星级 | documentation | sellersprite-mcp-interface |
| `summary.avgProfit` | number | 未说明 | 平均利润率 | documentation | sellersprite-mcp-interface |
| `summary.avgSellers` | number | 未说明 | 平均卖家数（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.ebcRatio` | number | 未说明 | A+ 商品占比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.amzRatio` | number | 未说明 | Amazon 自营占比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.fbaRatio` | number | 未说明 | FBA 占比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.fbmRatio` | number | 未说明 | FBM 占比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.sellerNation` | string | 未说明 | 头部样本卖家归属地 code（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.sellerNationLabel` | string | 未说明 | 头部样本卖家归属地（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.sellerRatio` | number | 未说明 | 头部样本卖家归属地占比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.returnRatio` | number | 未说明 | 退货率（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.avgReturnRatio` | number | 未说明 | 同类目平均退货率（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.searchToPurchaseRatio` | number | 未说明 | 搜索购买比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.avgSearchToPurchaseRatio` | number | 未说明 | 同类目搜索购买比（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.glanceViews` | integer | 未说明 | 浏览量（仅近24个月口径） | documentation | sellersprite-mcp-interface |
| `summary.avgReviews` | integer | 未说明 | 全商品平均评论数。仅近30天口径 | documentation | sellersprite-mcp-interface |
| `summary.yoyGrowthRate` | number | 未说明 | 同比增长率（小数）。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.annualGrowthRate` | number | 未说明 | 年增长率（小数）。仅近24个月口径 | documentation | sellersprite-mcp-interface |
| `summary.avgVolume` | number | 未说明 | 平均体积。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.avgWeight` | number | 未说明 | 平均重量。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.topProducts` | integer | 未说明 | TopN 样本商品数。仅近30天口径 | documentation | sellersprite-mcp-interface |
| `summary.collectFlag` | integer | 未说明 | 采集标记。仅近30天口径 | documentation | sellersprite-mcp-interface |
| `summary.top3AvgBsr` | integer | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top3AvgSales` | integer | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top3AvgRevenue` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5AvgBsr` | integer | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5AvgSales` | integer | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5AvgRevenue` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10AvgBsr` | integer | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10AvgSales` | integer | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10AvgRevenue` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20AvgBsr` | integer | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20AvgSales` | integer | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20AvgRevenue` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top3ProductSales` | integer | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top3BrandSales` | integer | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top3SellerSales` | integer | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top3ProductRevenue` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top3BrandRevenue` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top3SellerRevenue` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top3ProductCrn` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top3BrandCrn` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top3SellerCrn` | number | 未说明 | 头部 3 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5ProductSales` | integer | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5BrandSales` | integer | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5SellerSales` | integer | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5ProductRevenue` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5BrandRevenue` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5SellerRevenue` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5ProductCrn` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5BrandCrn` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top5SellerCrn` | number | 未说明 | 头部 5 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10ProductSales` | integer | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10BrandSales` | integer | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10SellerSales` | integer | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10ProductRevenue` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10BrandRevenue` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10SellerRevenue` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10ProductCrn` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10BrandCrn` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top10SellerCrn` | number | 未说明 | 头部 10 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20ProductSales` | integer | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20BrandSales` | integer | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20SellerSales` | integer | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20ProductRevenue` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20BrandRevenue` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20SellerRevenue` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20ProductCrn` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20BrandCrn` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.top20SellerCrn` | number | 未说明 | 头部 20 口径指标。两种口径 | documentation | sellersprite-mcp-interface |
| `summary.newCount` | integer | 未说明 | 新品数量（近 3 个月口径） | documentation | sellersprite-mcp-interface |
| `summary.newRatio` | number | 未说明 | 新品占比（新品数 / 样本数，0-1 小数） | documentation | sellersprite-mcp-interface |
| `summary.newAvgSales` | integer | 未说明 | 新品平均销量 | documentation | sellersprite-mcp-interface |
| `summary.newSalesRatio` | number | 未说明 | 新品销量占比（新品总销量 / 类目总销量，0-1 小数） | documentation | sellersprite-mcp-interface |
| `summary.nodeLabelPath` | string | 未说明 | 类目名称路径（原始英文/数据源名称，未机器翻译）。 | documentation | sellersprite-mcp-interface |
| `monthlyList` | object[] | 未说明 | 逐月明细（近24个月口径返回） | documentation | sellersprite-mcp-interface |
| `monthlyList[].statMonth` | integer | 未说明 | 统计月份 yyyyMM | documentation | sellersprite-mcp-interface |
| `monthlyList[].hasDetail` | boolean | 未说明 | 当月是否存在明细数据 | documentation | sellersprite-mcp-interface |
| `monthlyList[].totalSales` | integer | 未说明 | 月总销量（类目聚合口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `monthlyList[].totalRevenue` | number | 未说明 | 月总销售额 | documentation | sellersprite-mcp-interface |
| `monthlyList[].avgPrice` | number | 未说明 | 平均价格 | documentation | sellersprite-mcp-interface |
| `monthlyList[].weightedAvgPrice` | number | 未说明 | 加权平均价格 | documentation | sellersprite-mcp-interface |
| `monthlyList[].avgBsr` | integer | 未说明 | 平均 BSR | documentation | sellersprite-mcp-interface |
| `monthlyList[].products` | integer | 未说明 | 该月样本商品数（= 所选样本档位 TopN） | documentation | sellersprite-mcp-interface |
| `monthlyList[].brands` | integer | 未说明 | 品牌数 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellers` | integer | 未说明 | 卖家数 | documentation | sellersprite-mcp-interface |
| `monthlyList[].avgRatings` | integer | 未说明 | 平均评分数 | documentation | sellersprite-mcp-interface |
| `monthlyList[].highRatingRatio` | number | 未说明 | 高评分产品占比 | documentation | sellersprite-mcp-interface |
| `monthlyList[].top3ProductCrn` | number | 未说明 | TOP3 商品集中度 | documentation | sellersprite-mcp-interface |
| `monthlyList[].top10ProductCrn` | number | 未说明 | TOP10 商品集中度 | documentation | sellersprite-mcp-interface |
| `monthlyList[].top20ProductCrn` | number | 未说明 | TOP20 商品集中度 | documentation | sellersprite-mcp-interface |
| `monthlyList[].top3BrandCrn` | number | 未说明 | TOP3 品牌集中度 | documentation | sellersprite-mcp-interface |
| `monthlyList[].top10BrandCrn` | number | 未说明 | TOP10 品牌集中度 | documentation | sellersprite-mcp-interface |
| `monthlyList[].top20BrandCrn` | number | 未说明 | TOP20 品牌集中度 | documentation | sellersprite-mcp-interface |
| `monthlyList[].top3SellerCrn` | number | 未说明 | TOP3 卖家集中度 | documentation | sellersprite-mcp-interface |
| `monthlyList[].top10SellerCrn` | number | 未说明 | TOP10 卖家集中度 | documentation | sellersprite-mcp-interface |
| `monthlyList[].top20SellerCrn` | number | 未说明 | TOP20 卖家集中度 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerTypeTrends` | object[] | 未说明 | 卖家类型趋势（FBA/FBM/AMZ） | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerTypeTrends[].dimension` | string | 未说明 | 维度标识 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerTypeTrends[].asins` | integer | 未说明 | ASIN 数量 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerTypeTrends[].sales` | integer | 未说明 | 月销量（类目聚合维度口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerTypeTrends[].asinRatio` | number | 未说明 | ASIN 数量占比 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerTypeTrends[].coverageRate` | number | 未说明 | 覆盖率 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerTypeTrends[].salesRatio` | number | 未说明 | 销量占比（类目聚合维度口径） | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerTypeTrends[].efficiencyDiff` | number | 未说明 | 效率差（销量占比-覆盖率） | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerTypeTrends[].avgRatings` | integer | 未说明 | 平均评分数 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerTypeTrends[].avgRating` | number | 未说明 | 平均星级 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ebcVideoTrends` | object[] | 未说明 | A+ 视频趋势 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ebcVideoTrends[].dimension` | string | 未说明 | 维度标识 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ebcVideoTrends[].asins` | integer | 未说明 | ASIN 数量 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ebcVideoTrends[].sales` | integer | 未说明 | 月销量（类目聚合维度口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `monthlyList[].ebcVideoTrends[].asinRatio` | number | 未说明 | ASIN 数量占比 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ebcVideoTrends[].coverageRate` | number | 未说明 | 覆盖率 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ebcVideoTrends[].salesRatio` | number | 未说明 | 销量占比（类目聚合维度口径） | documentation | sellersprite-mcp-interface |
| `monthlyList[].ebcVideoTrends[].efficiencyDiff` | number | 未说明 | 效率差（销量占比-覆盖率） | documentation | sellersprite-mcp-interface |
| `monthlyList[].ebcVideoTrends[].avgRatings` | integer | 未说明 | 平均评分数 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ebcVideoTrends[].avgRating` | number | 未说明 | 平均星级 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerNationTrends` | object[] | 未说明 | 卖家归属地趋势 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerNationTrends[].dimension` | string | 未说明 | 维度标识 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerNationTrends[].asins` | integer | 未说明 | ASIN 数量 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerNationTrends[].sales` | integer | 未说明 | 月销量（类目聚合维度口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerNationTrends[].asinRatio` | number | 未说明 | ASIN 数量占比 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerNationTrends[].coverageRate` | number | 未说明 | 覆盖率 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerNationTrends[].salesRatio` | number | 未说明 | 销量占比（类目聚合维度口径） | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerNationTrends[].efficiencyDiff` | number | 未说明 | 效率差（销量占比-覆盖率） | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerNationTrends[].avgRatings` | integer | 未说明 | 平均评分数 | documentation | sellersprite-mcp-interface |
| `monthlyList[].sellerNationTrends[].avgRating` | number | 未说明 | 平均星级 | documentation | sellersprite-mcp-interface |
| `monthlyList[].publishDateTrends` | object[] | 未说明 | 上架时长趋势 | documentation | sellersprite-mcp-interface |
| `monthlyList[].publishDateTrends[].dimension` | string | 未说明 | 维度标识 | documentation | sellersprite-mcp-interface |
| `monthlyList[].publishDateTrends[].asins` | integer | 未说明 | ASIN 数量 | documentation | sellersprite-mcp-interface |
| `monthlyList[].publishDateTrends[].sales` | integer | 未说明 | 月销量（类目聚合维度口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `monthlyList[].publishDateTrends[].asinRatio` | number | 未说明 | ASIN 数量占比 | documentation | sellersprite-mcp-interface |
| `monthlyList[].publishDateTrends[].coverageRate` | number | 未说明 | 覆盖率 | documentation | sellersprite-mcp-interface |
| `monthlyList[].publishDateTrends[].salesRatio` | number | 未说明 | 销量占比（类目聚合维度口径） | documentation | sellersprite-mcp-interface |
| `monthlyList[].publishDateTrends[].efficiencyDiff` | number | 未说明 | 效率差（销量占比-覆盖率） | documentation | sellersprite-mcp-interface |
| `monthlyList[].publishDateTrends[].avgRatings` | integer | 未说明 | 平均评分数 | documentation | sellersprite-mcp-interface |
| `monthlyList[].publishDateTrends[].avgRating` | number | 未说明 | 平均星级 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ratingTrends` | object[] | 未说明 | 评分值分布趋势 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ratingTrends[].dimension` | string | 未说明 | 维度标识 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ratingTrends[].asins` | integer | 未说明 | ASIN 数量 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ratingTrends[].sales` | integer | 未说明 | 月销量（类目聚合维度口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `monthlyList[].ratingTrends[].asinRatio` | number | 未说明 | ASIN 数量占比 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ratingTrends[].coverageRate` | number | 未说明 | 覆盖率 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ratingTrends[].salesRatio` | number | 未说明 | 销量占比（类目聚合维度口径） | documentation | sellersprite-mcp-interface |
| `monthlyList[].ratingTrends[].efficiencyDiff` | number | 未说明 | 效率差（销量占比-覆盖率） | documentation | sellersprite-mcp-interface |
| `monthlyList[].ratingTrends[].avgRatings` | integer | 未说明 | 平均评分数 | documentation | sellersprite-mcp-interface |
| `monthlyList[].ratingTrends[].avgRating` | number | 未说明 | 平均星级 | documentation | sellersprite-mcp-interface |
| `totalRevenue` | number | 未说明 | 月总销售额。仅 LAST_30_DAYS 口径按 includeFields 返回。 | documentation | sellersprite-mcp-interface |
| `avgRevenue` | number | 未说明 | 月均销售额。仅 LAST_30_DAYS 口径按 includeFields 返回。 | documentation | sellersprite-mcp-interface |
| `sampleStatus` | string | 未说明 | 样本充足性。OK=样本满足 min(sampleCount, productCount)。INSUFFICIENT_SAMPLE=实际样本低于该期望，集中度/销量等聚合值不宜当全类目结论。UNKNOWN=productCount/sampleProducts 缺失，无法判断。仅 LAST_30_DAYS 口径判断。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "category_report_detail",
  "arguments": {
    "marketplace": "US",
    "categoryId": "1055398:284507:289668:289719:3736921",
    "dataRange": "LAST_30_DAYS",
    "includeFields": [
      "name",
      "productCount",
      "totalSales",
      "avgPrice",
      "currency"
    ]
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "avgPrice": 12.89,
  "currency": "USD",
  "dataMonth": null,
  "dataRange": "LAST_30_DAYS",
  "name": "烘焙垫",
  "periodEnd": "2026-10-26",
  "periodStart": "2026-09-27",
  "productCount": 1580,
  "totalSales": 162405
}
```

##### `category_trend` — 类目分布

- id: `sellersprite:category_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `category_trend`）
- 说明: 查询类目内部的分布结构：行业销量趋势、上架时间分布、评分数和评分值分布、价格带、卖家类型、卖家所在地、A+ 与视频配置。可一次组合多项。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - metrics 至少传一项，可多选：industrySales、shelfTime、shelfTrend、ratingsCount、ratingValue、price、sellerType、sellerNation、apVideo。
  - 统计基于类目头部样本（topN 默认 100），不代表类目全量。
  - industrySales 只返回最新可用窗口（默认最近 12 个月），不能按 dataMonth 回溯；历史月份的类目销量请用 category_report_detail。
  - 返回中的 dataMonth 为实际使用的数据月份。

**MCP 请求字段（6）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `categoryId` | string | true | 类目节点 ID 完整路径（nodeIdPath，冒号分隔，如 1055398:284507:289668:289719:3736921）；一级部门节点为单段。深层节点的短节点 ID 会查不到数据，请先用 category_search(keyword=类目名) 获取完整路径 | documentation | sellersprite-mcp-interface |
| `metrics` | string[] | true | 分布 / 分桶趋势指标，至少一个，不允许重复；只能使用 items.enum 中的值。评分相关请用 ratingsCount（评分数分布）或 ratingValue（评分值分布），不支持 rating；可选值：industrySales、shelfTime、shelfTrend、ratingsCount、ratingValue、price、sellerType、sellerNation、apVideo；最少 1 项，最多 9 项 | documentation | sellersprite-mcp-interface |
| `dataMonth` | string | false | 数据归档月份，格式 yyyyMM。只有用户明确要求指定历史月份时才传；不要根据当前日期主动推断。不传时使用最新可用月份；显式传入必须是可用历史月份，晚于最新或未归档会直接报错。响应中的 dataMonth 是实际使用的月份。注意：industrySales（行业销量/销售额）仅覆盖数据源最新可用窗口，不支持按 dataMonth 回溯历史；历史月份的类目销量/销售额请改用 category_report_detail（monthlyList 覆盖近 24 个月）；格式 ^\d{6}$ | documentation | sellersprite-mcp-interface |
| `topN` | integer | false | 分桶统计的样本头部数量，缺省 100；最小 1 | documentation | sellersprite-mcp-interface |
| `months` | integer | false | 行业销售趋势回溯月数，缺省 5；最小 1 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（17）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `dataMonth` | string | 未说明 | 实际使用的归档月份，格式 yyyyMM | documentation | sellersprite-mcp-interface |
| `metrics` | object[] | 未说明 | 按请求指标顺序返回 | documentation | sellersprite-mcp-interface |
| `metrics[].metric` | string | 未说明 | 指标名 | documentation | sellersprite-mcp-interface |
| `metrics[].buckets` | object[] | 未说明 | 分桶列表 | documentation | sellersprite-mcp-interface |
| `metrics[].buckets[].key` | string | 未说明 | 分桶键 | documentation | sellersprite-mcp-interface |
| `metrics[].buckets[].label` | string | 未说明 | 分桶标签 | documentation | sellersprite-mcp-interface |
| `metrics[].buckets[].products` | integer | 未说明 | 商品数 | documentation | sellersprite-mcp-interface |
| `metrics[].buckets[].sales` | integer | 未说明 | 分桶销量（类目聚合口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `metrics[].buckets[].revenue` | number | 未说明 | 销售额 | documentation | sellersprite-mcp-interface |
| `metrics[].buckets[].productShare` | number | 未说明 | 商品数占该指标分桶样本总数的比例 | documentation | sellersprite-mcp-interface |
| `metrics[].buckets[].rating` | number | 未说明 | 评分 | documentation | sellersprite-mcp-interface |
| `metrics[].buckets[].asinShare` | number | 未说明 | ASIN 占比 | documentation | sellersprite-mcp-interface |
| `metrics[].buckets[].salesShare` | number | 未说明 | 分桶销量占该指标样本总销量的比例（类目聚合口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `metrics[].buckets[].revenueShare` | number | 未说明 | 销售额占该指标分桶样本总销售额的比例 | documentation | sellersprite-mcp-interface |
| `metrics[].months` | string[] | 未说明 | 行业销售趋势时间轴；仅该指标返回 | documentation | sellersprite-mcp-interface |
| `periodStart` | string | 未说明 | 分布/分桶指标实际覆盖的日期区间起点，格式 yyyy-MM-dd。industrySales 的实际月份见 metrics[].months。 | documentation | sellersprite-mcp-interface |
| `periodEnd` | string | 未说明 | 分布/分桶指标实际覆盖的日期区间终点，格式 yyyy-MM-dd。industrySales 的实际月份见 metrics[].months。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "category_trend",
  "arguments": {
    "marketplace": "US",
    "categoryId": "1055398:284507:289668:289719:3736921",
    "metrics": [
      "price"
    ],
    "topN": 100
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "dataMonth": "202609",
  "metrics": [
    {
      "buckets": [
        {
          "key": "0-5",
          "label": "0-5",
          "productShare": 0.03,
          "products": 3,
          "revenue": 9387.91,
          "revenueShare": 0.0063,
          "sales": 1925,
          "salesShare": 0.0155
        },
        {
          "key": "5-10",
          "label": "5-10",
          "productShare": 0.48,
          "products": 48,
          "revenue": 671918.15,
          "revenueShare": 0.448,
          "sales": 74390,
          "salesShare": 0.5987
        }
      ],
      "metric": "price"
    }
  ],
  "periodStart": "2026-09-01",
  "periodEnd": "2026-09-30"
}
```

##### `category_top_list` — 类目头部榜单

- id: `sellersprite:category_top_list`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `category_top_list`）
- 说明: 查询类目的头部商品、头部品牌或头部卖家排名，以及各自的销量、销售额和份额。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - dimension 选择榜单维度：product（商品）、brand（品牌）、seller（卖家）。
  - topN 默认 10，最多 100。
  - 份额为占类目样本销量的比例。

**MCP 请求字段（6）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `categoryId` | string | true | 类目节点 ID 完整路径（冒号分隔，如 1055398:284507:289668:289719:3736921）；一级部门节点为单段。深层节点的短节点 ID 会查不到数据，请先用 category_search(keyword=类目名) 获取完整路径 | documentation | sellersprite-mcp-interface |
| `dimension` | string | true | 排名维度；可选值：product、brand、seller | documentation | sellersprite-mcp-interface |
| `dataMonth` | string | false | 数据归档月份，格式 yyyyMM。只有用户明确要求指定历史月份时才传；不要根据当前日期主动推断。不传或传入未归档月份时，服务端返回最新可用数据。响应中的 dataMonth 是实际使用的月份；格式 ^\d{6}$ | documentation | sellersprite-mcp-interface |
| `topN` | integer | false | TopN 数量，缺省 10；最小 1，最大 100 | documentation | sellersprite-mcp-interface |
| `newProductMonths` | integer | false | 新品判定阈值（月）；不传不区分新品 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（23）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `dataMonth` | string | 未说明 | 实际使用的归档月份，格式 yyyyMM | documentation | sellersprite-mcp-interface |
| `dimension` | string | 未说明 | 排名维度 | documentation | sellersprite-mcp-interface |
| `items` | object[] | 未说明 | TopN 排名列表 | documentation | sellersprite-mcp-interface |
| `items[].asin` | string | 未说明 | ASIN，仅商品维度 | documentation | sellersprite-mcp-interface |
| `items[].title` | string | 未说明 | 标题，仅商品维度 | documentation | sellersprite-mcp-interface |
| `items[].imageUrl` | string | 未说明 | 主图链接，仅商品维度 | documentation | sellersprite-mcp-interface |
| `items[].ranking` | integer | 未说明 | 排名 | documentation | sellersprite-mcp-interface |
| `items[].products` | integer | 未说明 | 商品数 | documentation | sellersprite-mcp-interface |
| `items[].newProducts` | integer | 未说明 | 新品数 | documentation | sellersprite-mcp-interface |
| `items[].newSales` | integer | 未说明 | 周期内新品销量（类目聚合口径） | documentation | sellersprite-mcp-interface |
| `items[].newSalesRatio` | number | 未说明 | 周期内新品销量占比（类目聚合口径） | documentation | sellersprite-mcp-interface |
| `items[].avgPrice` | number | 未说明 | 均价 | documentation | sellersprite-mcp-interface |
| `items[].rating` | number | 未说明 | 评分 | documentation | sellersprite-mcp-interface |
| `items[].reviews` | integer | 未说明 | 评分人数（ratings 口径）；多源回退（详情采集值优先，其次月度统计列），null 表示两源均无数据，0 表示两源确认无评论；非文字评论数（with reviews 另见 totalReview 能力规划） | documentation | sellersprite-mcp-interface |
| `items[].sales` | integer | 未说明 | 月销量；商品维度为父体/Listing 口径，品牌/卖家维度为聚合口径 | documentation | sellersprite-mcp-interface |
| `items[].revenue` | number | 未说明 | 月销售额；商品维度为父体/Listing 口径，品牌/卖家维度为聚合口径 | documentation | sellersprite-mcp-interface |
| `items[].salesShare` | number | 未说明 | 销量占比（父体/Listing 或品牌/卖家聚合口径，视 dimension 而定） | documentation | sellersprite-mcp-interface |
| `items[].revenueShare` | number | 未说明 | 销售额占比 | documentation | sellersprite-mcp-interface |
| `items[].brand` | string | 未说明 | 品牌名。仅品牌维度返回。 | documentation | sellersprite-mcp-interface |
| `items[].sellerName` | string | 未说明 | 卖家名。仅卖家维度返回。 | documentation | sellersprite-mcp-interface |
| `items[].highlight` | string | 未说明 | 商品副标题，仅商品维度有值时返回。 | documentation | sellersprite-mcp-interface |
| `periodStart` | string | 未说明 | 排名数据实际覆盖的日期区间起点，格式 yyyy-MM-dd。 | documentation | sellersprite-mcp-interface |
| `periodEnd` | string | 未说明 | 排名数据实际覆盖的日期区间终点，格式 yyyy-MM-dd。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "category_top_list",
  "arguments": {
    "marketplace": "US",
    "categoryId": "1055398:284507:289668:289719:3736921",
    "dimension": "brand",
    "topN": 5
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "dataMonth": "202609",
  "dimension": "brand",
  "items": [
    {
      "avgPrice": 10.32,
      "brand": "Folksy Super Kitchen,Hight Quality life",
      "newProducts": 0,
      "newSales": 0,
      "newSalesRatio": 0,
      "products": 3,
      "ranking": 1,
      "rating": 4.7,
      "revenue": 178460.23,
      "revenueShare": 0.119,
      "reviews": 2215,
      "sales": 17755,
      "salesShare": 0.1429
    },
    {
      "avgPrice": 9.25,
      "brand": "Koolstuffs,Koolstuffs Store",
      "newProducts": 0,
      "newSales": 0,
      "newSalesRatio": 0,
      "products": 5,
      "ranking": 2,
      "rating": 4.7,
      "revenue": 132592.74,
      "revenueShare": 0.0884,
      "reviews": 0,
      "sales": 12604,
      "salesShare": 0.1014
    }
  ],
  "periodStart": "2026-09-01",
  "periodEnd": "2026-09-30"
}
```

##### `category_demand_trend` — 类目需求词趋势

- id: `sellersprite:category_demand_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `category_demand_trend`）
- 说明: 查询类目的需求关键词池（最多 2000 个），以及前 10 个关键词近 24 个月的搜索量走势。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 关键词池来自类目头部商品的流量词扩展，可能包含跨类目或品牌词，使用时请按相关性过滤。
  - 24 个月走势（trendList）只在第 1 页返回；翻页时只返回关键词列表。

**MCP 请求字段（7）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `categoryId` | string | true | 类目节点 ID 完整路径（冒号分隔，如 1055398:284507:289668:289719:3736921）；深层节点的短节点 ID 会查不到数据，请先用 category_search(keyword=类目名) 获取完整路径 | documentation | sellersprite-mcp-interface |
| `sampleCount` | integer | false | 样本档位 100/200/300/400/500，默认 100；最小 100，最大 500 | documentation | sellersprite-mcp-interface |
| `page` | integer | false | 关键词列表页码，默认 1；page>1 时返回纯关键词列表（trendList 为空数组）。 page*size <= 3000；最小 1，最大 3000 | documentation | sellersprite-mcp-interface |
| `size` | integer | false | 每页条数，默认 100；最小 1，最大 100 | documentation | sellersprite-mcp-interface |
| `marketPeriod` | string | false | 市场周期编码：N/I/D/S1..S12，可选，用于筛选关键词 | documentation | sellersprite-mcp-interface |
| `includeKeywords` | string | false | 包含关键词，多个用英文逗号分隔，按 OR 模糊匹配，可选 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（23）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `keywordPage` | object | 未说明 | 左侧关键词分页（默认第一页） | documentation | sellersprite-mcp-interface |
| `keywordPage.page` | integer | 未说明 | 当前页码 | documentation | sellersprite-mcp-interface |
| `keywordPage.size` | integer | 未说明 | 每页条数 | documentation | sellersprite-mcp-interface |
| `keywordPage.total` | integer | 未说明 | 关键词总数（最多 2000） | documentation | sellersprite-mcp-interface |
| `keywordPage.hasNextPage` | boolean | 未说明 | 是否还有下一页 | documentation | sellersprite-mcp-interface |
| `keywordPage.items` | object[] | 未说明 | 关键词列表 | documentation | sellersprite-mcp-interface |
| `keywordPage.items[].keyword` | string | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `keywordPage.items[].keywordCn` | string | 未说明 | 关键词中文 | documentation | sellersprite-mcp-interface |
| `keywordPage.items[].keywordJp` | string | 未说明 | 关键词日文 | documentation | sellersprite-mcp-interface |
| `keywordPage.items[].searches` | integer | 未说明 | 最近30天月搜索量，用于默认排序 | documentation | sellersprite-mcp-interface |
| `keywordPage.items[].marketPeriod` | string | 未说明 | 市场周期编码：N/I/D/S1..S12 | documentation | sellersprite-mcp-interface |
| `keywordPage.items[].trendList` | object[] | 未说明 | 近24个月历史搜索量趋势；仅第 1 页（或缺省 page）返回，page>1 的翻页页为空数组 | documentation | sellersprite-mcp-interface |
| `keywordPage.items[].trendList[].month` | integer | 未说明 | 月份 yyyyMM | documentation | sellersprite-mcp-interface |
| `keywordPage.items[].trendList[].searches` | integer | 未说明 | 搜索量 | documentation | sellersprite-mcp-interface |
| `trendList` | object[] | 未说明 | 右侧默认展示的 Top10 关键词及近24个月历史搜索量趋势 | documentation | sellersprite-mcp-interface |
| `trendList[].keyword` | string | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `trendList[].keywordCn` | string | 未说明 | 关键词中文 | documentation | sellersprite-mcp-interface |
| `trendList[].keywordJp` | string | 未说明 | 关键词日文 | documentation | sellersprite-mcp-interface |
| `trendList[].searches` | integer | 未说明 | 最近30天月搜索量，用于默认排序 | documentation | sellersprite-mcp-interface |
| `trendList[].marketPeriod` | string | 未说明 | 市场周期编码：N/I/D/S1..S12 | documentation | sellersprite-mcp-interface |
| `trendList[].trendList` | object[] | 未说明 | 近24个月历史搜索量趋势；仅第 1 页（或缺省 page）返回，page>1 的翻页页为空数组 | documentation | sellersprite-mcp-interface |
| `trendList[].trendList[].month` | integer | 未说明 | 月份 yyyyMM | documentation | sellersprite-mcp-interface |
| `trendList[].trendList[].searches` | integer | 未说明 | 搜索量 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "category_demand_trend",
  "arguments": {
    "marketplace": "UK",
    "categoryId": "11052681:3313444031",
    "sampleCount": 100,
    "page": 1,
    "size": 30
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "keywordPage": {
    "hasNextPage": true,
    "items": [
      {
        "keyword": "shelves",
        "keywordCn": "货架",
        "keywordJp": "棚",
        "marketPeriod": "N",
        "searches": 63746,
        "trendList": []
      },
      {
        "keyword": "book shelf",
        "keywordCn": "书架",
        "keywordJp": "ブックシェルフ",
        "marketPeriod": "N",
        "searches": 48377,
        "trendList": []
      }
    ],
    "page": 1,
    "size": 30,
    "total": 805
  },
  "trendList": [
    {
      "keyword": "shelves",
      "keywordCn": "货架",
      "keywordJp": "棚",
      "marketPeriod": "N",
      "searches": 63746,
      "trendList": [
        {
          "month": 201712,
          "searches": 53000
        },
        {
          "month": 201801,
          "searches": 181583
        }
      ]
    },
    {
      "keyword": "book shelf",
      "keywordCn": "书架",
      "keywordJp": "ブックシェルフ",
      "marketPeriod": "N",
      "searches": 48377,
      "trendList": [
        {
          "month": 201712,
          "searches": 22651
        },
        {
          "month": 201801,
          "searches": 63042
        }
      ]
    }
  ]
}
```

##### `category_demand_report` — 选品指南针报告

- id: `sellersprite:category_demand_report`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `category_demand_report`）
- 说明: 查询亚马逊后台选品指南针口径的类目数据：官方商品总数、搜索量和点击趋势、热门关键词、浏览量和销量趋势、退货率和搜索购买比。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 数据来自亚马逊官方选品指南针，商品总数为全类目口径，与卖家精灵样本统计的数值不同，请勿混合计算。
  - days 可选 7 / 30 / 90 / 365，默认 365。
  - 官方数据更新可能有延迟，返回中的 lastUpdatedTime 为数据更新时间。
  - 请使用细分类目；部分一级大类暂无该口径数据。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `categoryId` | string | true | 类目节点 ID 完整路径（冒号分隔，如 1055398:284507:289668:289719:3736921）；深层节点的短节点 ID 会查不到数据，请先用 category_search(keyword=类目名) 获取完整路径 | documentation | sellersprite-mcp-interface |
| `days` | integer | false | 统计维度：7/30/90/365，默认 365；可选值：7、30、90、365 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（25）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `label` | string / null | 未说明 | 类目名称 | documentation | sellersprite-mcp-interface |
| `market` | string / null | 未说明 | 站点市场 | documentation | sellersprite-mcp-interface |
| `nodePath` | string / null | 未说明 | 类目名称路径 | documentation | sellersprite-mcp-interface |
| `days` | integer / null | 未说明 | 统计维度天数 | documentation | sellersprite-mcp-interface |
| `asinCount` | integer / null | 未说明 | 该细分类目的 ASIN 总数（来自 Amazon 官方选品指南针数据源，含全部在售/下架 ASIN，与类目搜索/类目报告的商品数口径不同）。没有数据时为 null | documentation | sellersprite-mcp-interface |
| `lastUpdatedTime` | string / null | 未说明 | 数据更新时间；没有数据时为 null | documentation | sellersprite-mcp-interface |
| `searchPerformanceItems` | object[] | 未说明 | 搜索绩效：搜索量与客户点击次数变化趋势 | documentation | sellersprite-mcp-interface |
| `searchPerformanceItems[].date` | string | 未说明 | 日期 | documentation | sellersprite-mcp-interface |
| `searchPerformanceItems[].searchVolume` | integer / null | 未说明 | 搜索量。某一天没有数据时为 null，不补 0 | documentation | sellersprite-mcp-interface |
| `searchPerformanceItems[].clickCount` | integer / null | 未说明 | 客户点击次数。某一天没有数据时为 null，不补 0 | documentation | sellersprite-mcp-interface |
| `popularKeywordItems` | object[] | 未说明 | 最热门的关键词及搜索量 | documentation | sellersprite-mcp-interface |
| `popularKeywordItems[].keyword` | string | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `popularKeywordItems[].searchVolume` | integer / null | 未说明 | 搜索量。没有数据时为 null，不补 0 | documentation | sellersprite-mcp-interface |
| `goodsTrendItems` | object[] | 未说明 | 浏览量与卖出件数趋势 | documentation | sellersprite-mcp-interface |
| `goodsTrendItems[].date` | string | 未说明 | 日期 | documentation | sellersprite-mcp-interface |
| `goodsTrendItems[].glanceViews` | integer / null | 未说明 | 浏览量。某一天没有数据时为 null，不补 0 | documentation | sellersprite-mcp-interface |
| `goodsTrendItems[].unitSold` | integer / null | 未说明 | 卖出件数（类目聚合口径，不区分单个父体/子体）。某一天没有数据时为 null，不补 0 | documentation | sellersprite-mcp-interface |
| `ratioComparison` | object / null | 未说明 | 退货率 / 搜索购买比及同类目均值 | documentation | sellersprite-mcp-interface |
| `ratioComparison.returnRatio` | number / null | 未说明 | 退货率。没有数据时为 null，不补 0 | documentation | sellersprite-mcp-interface |
| `ratioComparison.avgReturnRatio` | number / null | 未说明 | 同类目平均退货率。没有数据时为 null，不补 0 | documentation | sellersprite-mcp-interface |
| `ratioComparison.searchToPurchaseRatio` | number / null | 未说明 | 搜索购买比。没有数据时为 null，不补 0 | documentation | sellersprite-mcp-interface |
| `ratioComparison.avgSearchToPurchaseRatio` | number / null | 未说明 | 同类目搜索购买比。没有数据时为 null，不补 0 | documentation | sellersprite-mcp-interface |
| `glanceViewMaxLabel` | integer / null | 未说明 | 浏览量趋势图纵轴最大刻度标签（前端绘图用）。没有数据时为 null | documentation | sellersprite-mcp-interface |
| `glanceViewMinLabel` | integer / null | 未说明 | 浏览量趋势图纵轴最小刻度标签（前端绘图用）。没有数据时为 null | documentation | sellersprite-mcp-interface |
| `dataStatus` | string | 未说明 | OK=命中类目并返回选品指南针数据。NO_DATA=未命中类目或无选品指南针数据。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "category_demand_report",
  "arguments": {
    "marketplace": "US",
    "categoryId": "1055398:284507:289668:289719:3736921",
    "days": 90
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "asinCount": 65383,
  "days": 90,
  "glanceViewMaxLabel": 407969,
  "glanceViewMinLabel": 173002,
  "goodsTrendItems": [
    {
      "date": "2026-06-22",
      "glanceViews": 193057,
      "unitSold": 31010
    },
    {
      "date": "2026-06-29",
      "glanceViews": 332069,
      "unitSold": 45786
    }
  ],
  "label": "Baking Mats",
  "lastUpdatedTime": "2026-09-18T16:00:00Z",
  "market": "US",
  "nodePath": "Kitchen:BAKING_MAT:3736921",
  "popularKeywordItems": [
    {
      "keyword": "silicone baking mat",
      "searchVolume": 789131
    },
    {
      "keyword": "oven liners for bottom of oven",
      "searchVolume": 286189
    }
  ],
  "ratioComparison": {
    "avgReturnRatio": 3.44,
    "avgSearchToPurchaseRatio": 15.23,
    "returnRatio": 3.44,
    "searchToPurchaseRatio": 15.23
  },
  "searchPerformanceItems": [
    {
      "clickCount": 26776,
      "date": "2026-06-22",
      "searchVolume": 217965
    },
    {
      "clickCount": 44326,
      "date": "2026-06-29",
      "searchVolume": 317097
    }
  ],
  "dataStatus": "OK"
}
```

##### `category_ai_feature_list` — 类目 AI 画像

- id: `sellersprite:category_ai_feature_list`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `category_ai_feature_list`）
- 说明: 查询卖家精灵对类目商品的 AI 归纳：主要人群、使用场景、产品特点等标签，以及每个标签的商品覆盖率、销量和销量占比。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 标签由商品信息归纳得出，反映的是类目商品的定位，不是消费者调研。
  - 固定使用近 30 天数据。
  - 关键词

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `categoryId` | string | true | 类目节点路径 nodeIdPath，格式如 123:456:789 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（17）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `sampleCount` | integer | 未说明 | 实际命中的样本档位 | documentation | sellersprite-mcp-interface |
| `dataMonth` | string | 未说明 | 统计月份；当前固定为 210001（表示近 30 天） | documentation | sellersprite-mcp-interface |
| `categoryId` | string | 未说明 | 类目节点路径 | documentation | sellersprite-mcp-interface |
| `aiTagStatus` | string | 未说明 | AI 属性挖掘任务状态 | documentation | sellersprite-mcp-interface |
| `marketplace` | string | 未说明 | 站点 | documentation | sellersprite-mcp-interface |
| `features` | object[] | 未说明 | AI 属性分组列表 | documentation | sellersprite-mcp-interface |
| `features[].items` | object[] | 未说明 | 属性项列表 | documentation | sellersprite-mcp-interface |
| `features[].items[].dimension` | string | 未说明 | 维度标识 | documentation | sellersprite-mcp-interface |
| `features[].items[].salesRatio` | number | 未说明 | 月销量占比（类目聚合口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `features[].items[].asins` | integer | 未说明 | ASIN 数量 | documentation | sellersprite-mcp-interface |
| `features[].items[].asinRatio` | number | 未说明 | ASIN 数量占比 | documentation | sellersprite-mcp-interface |
| `features[].items[].sales` | integer | 未说明 | 月销量（类目聚合口径，不区分单个父体/子体） | documentation | sellersprite-mcp-interface |
| `features[].items[].avgRating` | number | 未说明 | 平均评分值 | documentation | sellersprite-mcp-interface |
| `features[].items[].avgRatings` | integer | 未说明 | 平均评分数 | documentation | sellersprite-mcp-interface |
| `features[].items[].efficiencyDiff` | number | 未说明 | 效率差：销量占比 - 覆盖率 | documentation | sellersprite-mcp-interface |
| `features[].items[].coverageRate` | number | 未说明 | 覆盖率 | documentation | sellersprite-mcp-interface |
| `features[].name` | string | 未说明 | 属性分组名：audience / scenario / custom | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "category_ai_feature_list",
  "arguments": {
    "marketplace": "US",
    "categoryId": "1055398:284507:510136:8841480011:12900081"
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "aiTagStatus": "SUCCESS",
  "categoryId": "1055398:284507:510136:8841480011:12900081",
  "dataMonth": "210001",
  "features": [
    {
      "items": [
        {
          "asins": 314,
          "coverageRate": 0.628,
          "dimension": "旅行者",
          "efficiencyDiff": 0.0173,
          "sales": 204572,
          "salesRatio": 0.6453
        },
        {
          "asins": 266,
          "coverageRate": 0.532,
          "dimension": "上班族",
          "efficiencyDiff": 0.0358,
          "sales": 179995,
          "salesRatio": 0.5678
        }
      ],
      "name": "audience"
    },
    {
      "items": [
        {
          "asins": 359,
          "coverageRate": 0.718,
          "dimension": "旅行",
          "efficiencyDiff": 0.0444,
          "sales": 241694,
          "salesRatio": 0.7624
        },
        {
          "asins": 247,
          "coverageRate": 0.494,
          "dimension": "日常通勤",
          "efficiencyDiff": 0.1273,
          "sales": 196955,
          "salesRatio": 0.6213
        }
      ],
      "name": "scenario"
    }
  ],
  "marketplace": "US",
  "sampleCount": 500
}
```

##### `keyword_batch_info` — 关键词快照

- id: `sellersprite:keyword_batch_info`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `keyword_batch_info`）
- 说明: 批量查询关键词当前的搜索量、购买量、购买率、竞争商品数、PPC 竞价等指标，一次最多 20 个词。
- 单次调用计费: 每次调用扣 1 次，与查询的关键词个数无关（1–20 个都是 1 次）。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 未收录的词返回 resultStatus=no_data 占位行，只有部分指标的返回 PARTIAL。
  - purchaseRate 为小数，0.0059 表示 0.59%。
  - 返回中的 month 为实际数据月份。

**MCP 请求字段（5）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `keywords` | string[] | true | 关键词列表，1 到 20 个；最少 1 项，最多 20 项 | documentation | sellersprite-mcp-interface |
| `month` | string | false | 数据归档月份，格式 yyyyMM。仅当用户明确要求指定历史月份时才传；不要根据当前日期主动推断。不传时使用服务端默认当前链路。传入未归档月份时，服务端会归一化到最新可用历史月份，响应中的 month 是实际使用的月份；格式 ^\d{6}$ | documentation | sellersprite-mcp-interface |
| `orderField` | string | false | 排序字段，缺省 searches；可选值：searches、purchases、purchase_rate、products、supply_demand_ratio、latest1daysAds、bid、titleDensityExact、cprExact、avg_price、monopoly_click_rate、avg_rating、avg_reviews、relevancy、adProducts7、rank、clicks、impressions、goods_value、cvsShareRate、searches_growth、yearly_growth_rate | documentation | sellersprite-mcp-interface |
| `desc` | boolean | false | 是否降序，默认 true | documentation | sellersprite-mcp-interface |

**MCP 响应字段（30）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `month` | string / null | 未说明 | 实际使用的关键词归档月份，格式 yyyyMM；未传 month 时为 null，表示服务端默认当前链路 | documentation | sellersprite-mcp-interface |
| `items` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].keyword` | string / null | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `items[].resultStatus` | string | 未说明 | 逐条结果状态：success=命中并返回数据；no_data=未命中占位行；可选值：success、no_data | documentation | sellersprite-mcp-interface |
| `items[].searchVolume` | integer / null | 未说明 | 搜索量 | documentation | sellersprite-mcp-interface |
| `items[].purchaseVolume` | integer / null | 未说明 | 购买量 | documentation | sellersprite-mcp-interface |
| `items[].purchaseRate` | number / null | 未说明 | 购买率（小数，0.0059 表示 0.59%） | documentation | sellersprite-mcp-interface |
| `items[].weeklySearchRank` | integer / null | 未说明 | 周搜索排名 | documentation | sellersprite-mcp-interface |
| `items[].products` | integer / null | 未说明 | 商品数 | documentation | sellersprite-mcp-interface |
| `items[].supplyDemandRatio` | number / null | 未说明 | 供需比 | documentation | sellersprite-mcp-interface |
| `items[].bid` | number / null | 未说明 | PPC 竞价（自然口径当前值） | documentation | sellersprite-mcp-interface |
| `items[].monopolyClickRate` | number / null | 未说明 | 点击集中度 | documentation | sellersprite-mcp-interface |
| `items[].clicks` | integer / null | 未说明 | 点击量 | documentation | sellersprite-mcp-interface |
| `items[].impressions` | integer / null | 未说明 | 曝光量 | documentation | sellersprite-mcp-interface |
| `items[].avgPrice` | number / null | 未说明 | 平均价格 | documentation | sellersprite-mcp-interface |
| `items[].avgReviews` | integer / null | 未说明 | 平均评论数 | documentation | sellersprite-mcp-interface |
| `items[].avgRating` | number / null | 未说明 | 平均星级 | documentation | sellersprite-mcp-interface |
| `items[].wordCount` | integer / null | 未说明 | 词单词数 | documentation | sellersprite-mcp-interface |
| `items[].cvsShareRate` | number / null | 未说明 | 转化份额 | documentation | sellersprite-mcp-interface |
| `items[].bidMin` | number / null | 未说明 | PPC 竞价下限 | documentation | sellersprite-mcp-interface |
| `items[].bidMax` | number / null | 未说明 | PPC 竞价上限 | documentation | sellersprite-mcp-interface |
| `items[].phrasePpc` | number / null | 未说明 | 词组匹配 PPC 当前值 | documentation | sellersprite-mcp-interface |
| `items[].minPhrasePpc` | number / null | 未说明 | 词组匹配 PPC 下限 | documentation | sellersprite-mcp-interface |
| `items[].maxPhrasePpc` | number / null | 未说明 | 词组匹配 PPC 上限 | documentation | sellersprite-mcp-interface |
| `items[].broadPpc` | number / null | 未说明 | 广泛匹配 PPC 当前值 | documentation | sellersprite-mcp-interface |
| `items[].minBroadPpc` | number / null | 未说明 | 广泛匹配 PPC 下限 | documentation | sellersprite-mcp-interface |
| `items[].maxBroadPpc` | number / null | 未说明 | 广泛匹配 PPC 上限 | documentation | sellersprite-mcp-interface |
| `items[].exactPpc` | number / null | 未说明 | 精准匹配 PPC 当前值 | documentation | sellersprite-mcp-interface |
| `items[].minExactPpc` | number / null | 未说明 | 精准匹配 PPC 下限 | documentation | sellersprite-mcp-interface |
| `items[].maxExactPpc` | number / null | 未说明 | 精准匹配 PPC 上限 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "keyword_batch_info",
  "arguments": {
    "keywords": [
      "silicone baking mat"
    ],
    "marketplace": "US"
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "items": [
    {
      "avgPrice": 8.9,
      "avgRating": 4.5,
      "avgReviews": 123765,
      "bid": 0.81,
      "bidMax": 1,
      "bidMin": 0.64,
      "broadPpc": 0.81,
      "clicks": 30217,
      "cvsShareRate": 0.2217,
      "exactPpc": 0.77,
      "impressions": 2186024,
      "keyword": "silicone baking mat",
      "maxBroadPpc": 1,
      "maxExactPpc": 0.88,
      "maxPhrasePpc": 1,
      "minBroadPpc": 0.64,
      "minExactPpc": 0.54,
      "minPhrasePpc": 0.64,
      "monopolyClickRate": 0.293,
      "phrasePpc": 0.81,
      "products": 5259,
      "purchaseRate": 0.0595,
      "purchaseVolume": 4638,
      "resultStatus": "success",
      "searchVolume": 77947,
      "supplyDemandRatio": 14.82,
      "weeklySearchRank": 14469,
      "wordCount": 3
    }
  ],
  "month": "202609"
}
```

##### `keyword_trend` — 关键词趋势

- id: `sellersprite:keyword_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `keyword_trend`）
- 说明: 查询单个关键词按月的搜索量、购买量、购买率，以及同比、环比、近 3 个月增长率。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 默认返回最新可用月份往前 36 个月。
  - 关键词被收录之前的月份值为 null；中间出现的 0 为真实值。
  - 词库未收录的关键词会直接返回错误提示。
  - purchaseRate 为小数，0.0059 表示 0.59%。

**MCP 请求字段（7）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `keyword` | string | true | 关键词 | documentation | sellersprite-mcp-interface |
| `metrics` | string[] | true | 趋势指标，至少一个，不允许重复。searchVolume 序列开头到首个非 0 值之前的月份值为 null，中段 0 为真实值；词库未收录的词直接报错，不返回全 0 序列；可选值：searchVolume、purchaseVolume、purchaseRate、yearlyGrowth、chainGrowth、threeMonthGrowth；最少 1 项，最多 6 项 | documentation | sellersprite-mcp-interface |
| `dateRange` | object | false | 查询日期窗口；月度粒度按自然月取整。两者同时缺省时基于数据源最新可用月份返回最近 36 个自然月；响应中的 dateRange 是实际使用的窗口 | documentation | sellersprite-mcp-interface |
| `dateRange.endDate` | string | false | 结束日期，格式 yyyy-MM-dd。只有用户明确要求指定历史窗口时才传；不要根据当前日期主动推断；不传或晚于数据源最新可用月份时截断到最新可用月份 | documentation | sellersprite-mcp-interface |
| `dateRange.startDate` | string | false | 开始日期，格式 yyyy-MM-dd。只有用户明确要求指定历史窗口时才传；不要根据当前日期主动推断；不传时为数据源最新可用月份往前 36 个自然月 | documentation | sellersprite-mcp-interface |
| `granularity` | string | false | 粒度，缺省 MONTH；可选值：MONTH | documentation | sellersprite-mcp-interface |

**MCP 响应字段（28）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `series` | object | 未说明 | 按指标键组织的趋势序列；只包含本次选择的指标 | documentation | sellersprite-mcp-interface |
| `series.searchVolume` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.searchVolume[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.searchVolume[].date` | string | 未说明 | 月份，格式 yyyy-MM | documentation | sellersprite-mcp-interface |
| `series.purchaseVolume` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.purchaseVolume[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.purchaseVolume[].date` | string | 未说明 | 月份，格式 yyyy-MM | documentation | sellersprite-mcp-interface |
| `series.purchaseRate` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.purchaseRate[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.purchaseRate[].date` | string | 未说明 | 月份，格式 yyyy-MM | documentation | sellersprite-mcp-interface |
| `series.yearlyGrowth` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.yearlyGrowth[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.yearlyGrowth[].date` | string | 未说明 | 月份，格式 yyyy-MM | documentation | sellersprite-mcp-interface |
| `series.chainGrowth` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.chainGrowth[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.chainGrowth[].date` | string | 未说明 | 月份，格式 yyyy-MM | documentation | sellersprite-mcp-interface |
| `series.threeMonthGrowth` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.threeMonthGrowth[].value` | number / null | 未说明 | 趋势点数值 | documentation | sellersprite-mcp-interface |
| `series.threeMonthGrowth[].date` | string | 未说明 | 月份，格式 yyyy-MM | documentation | sellersprite-mcp-interface |
| `dateRange` | object | 未说明 | 实际使用的月度窗口；传入未来/未归档日期时会截断到数据源最新可用数据点 | documentation | sellersprite-mcp-interface |
| `dateRange.endDate` | string | 未说明 | 实际使用的结束月份，格式 yyyy-MM | documentation | sellersprite-mcp-interface |
| `dateRange.startDate` | string | 未说明 | 实际使用的开始月份，格式 yyyy-MM | documentation | sellersprite-mcp-interface |
| `granularity` | string | 未说明 | 粒度；可选值：MONTH | documentation | sellersprite-mcp-interface |
| `keyword` | string | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `metrics` | string[] | 未说明 | 本次返回的指标 | documentation | sellersprite-mcp-interface |
| `marketplace` | string | 未说明 | 站点 | documentation | sellersprite-mcp-interface |
| `keywordJp` | string / null | 未说明 | 关键词日文翻译。下游没有时为 null。 | documentation | sellersprite-mcp-interface |
| `keywordCn` | string / null | 未说明 | 关键词中文翻译。下游没有时为 null。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "keyword_trend",
  "arguments": {
    "keyword": "lunch bag",
    "marketplace": "US",
    "dateRange": {
      "startDate": "2026-03-01",
      "endDate": "2026-08-31"
    },
    "granularity": "MONTH",
    "metrics": [
      "searchVolume"
    ]
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "dateRange": {
    "startDate": "2026-03",
    "endDate": "2026-08"
  },
  "granularity": "MONTH",
  "keyword": "lunch bag",
  "marketplace": "US",
  "metrics": [
    "searchVolume"
  ],
  "series": {
    "searchVolume": [
      {
        "date": "2026-03",
        "value": 307257
      },
      {
        "date": "2026-04",
        "value": 299387
      }
    ]
  }
}
```

##### `keyword_related_list` — 相关词扩展

- id: `sellersprite:keyword_related_list`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `keyword_related_list`）
- 说明: 根据种子词扩展相关关键词，返回每个词的搜索量、购买量、购买率、竞争度、PPC 竞价、相关度等指标，并支持按这些指标筛选和排序。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 默认按搜索量降序；想优先看和种子词最相关的词，请传 orderField=relevancy。
  - includeKeywords 可限定结果必须包含某个词，适合找精准长尾词。
  - 返回中的 total 为符合条件的总数，dataMonth 为数据月份。

**MCP 请求字段（34）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `seedKeyword` | string | true | 种子词 | documentation | sellersprite-mcp-interface |
| `searchVolume` | 区间 | false | 搜索量区间 | documentation | sellersprite-mcp-interface |
| `purchaseVolume` | 区间 | false | 购买量区间 | documentation | sellersprite-mcp-interface |
| `purchaseRate` | 区间 | false | 购买率区间 | documentation | sellersprite-mcp-interface |
| `wordCount` | 区间 | false | 词长区间（单词个数） | documentation | sellersprite-mcp-interface |
| `competition` | 区间 | false | 竞争度区间（商品数口径） | documentation | sellersprite-mcp-interface |
| `ppcBid` | 区间 | false | PPC 竞价区间 | documentation | sellersprite-mcp-interface |
| `relevancy` | 区间 | false | 相关度区间 | documentation | sellersprite-mcp-interface |
| `spr` | 区间 | false | SPR 区间 | documentation | sellersprite-mcp-interface |
| `titleDensity` | 区间 | false | 标题密度区间 | documentation | sellersprite-mcp-interface |
| `supplyDemandRatio` | 区间 | false | 供需比区间 | documentation | sellersprite-mcp-interface |
| `adProducts` | 区间 | false | 广告商品数区间 | documentation | sellersprite-mcp-interface |
| `searchRank` | 区间 | false | 搜索排名区间 | documentation | sellersprite-mcp-interface |
| `avgPrice` | 区间 | false | 命中商品均价区间 | documentation | sellersprite-mcp-interface |
| `avgRating` | 区间 | false | 命中商品平均评分区间 | documentation | sellersprite-mcp-interface |
| `avgReviewCount` | 区间 | false | 命中商品平均评论数区间 | documentation | sellersprite-mcp-interface |
| `clicks` | 区间 | false | 点击量区间 | documentation | sellersprite-mcp-interface |
| `impressions` | 区间 | false | 曝光量区间 | documentation | sellersprite-mcp-interface |
| `monopolyClickRate` | 区间 | false | 点击集中度区间 | documentation | sellersprite-mcp-interface |
| `searchesGrowth` | 区间 | false | 搜索量增长率区间 | documentation | sellersprite-mcp-interface |
| `yearlyGrowthRate` | 区间 | false | 年度增长率区间 | documentation | sellersprite-mcp-interface |
| `includeKeywords` | string[] | false | 包含关键词过滤；最多 20 项 | documentation | sellersprite-mcp-interface |
| `excludeKeywords` | string[] | false | 排除关键词过滤；最多 20 项 | documentation | sellersprite-mcp-interface |
| `keywordBidMatchType` | string | false | 竞价匹配类型过滤 | documentation | sellersprite-mcp-interface |
| `departments` | string[] | false | 类目节点路径过滤；最多 20 项 | documentation | sellersprite-mcp-interface |
| `amazonChoice` | boolean | false | 是否 Amazon's Choice 过滤 | documentation | sellersprite-mcp-interface |
| `extensiveMatch` | boolean | false | 是否广泛匹配 | documentation | sellersprite-mcp-interface |
| `page` | object | false | 分页窗口 | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | false | offset 起点，默认 0；最小 0，最大 3000 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | false | 每页条数，默认 100；最小 1，最大 100 | documentation | sellersprite-mcp-interface |
| `orderField` | string | false | 排序字段，缺省 searches；可选值：searches、purchases、purchase_rate、products、supply_demand_ratio、latest1daysAds、bid、titleDensityExact、cprExact、avg_price、monopoly_click_rate、avg_rating、avg_reviews、relevancy、adProducts7、rank、clicks、impressions、goods_value、cvsShareRate、searches_growth、yearly_growth_rate | documentation | sellersprite-mcp-interface |
| `desc` | boolean | false | 是否降序，默认 true | documentation | sellersprite-mcp-interface |
| `includeFields` | string[] | false | 仅控制输出字段，不能传过滤字段。不传或为空时返回默认字段集，可用值以 items.enum 为准。 可选值为 keyword、keywordCn、keywordJp、month、amazonChoice、searchVolume、purchaseVolume、purchaseRate、competition、ppcBid、wordCount、spr、relevancy、titleDensity、supplyDemandRatio、avgPrice、avgRating、adProducts、monopolyClickRate、clicks、impressions、avgReviewCount、searchRank、searchWeeklyRank、searchesGrowth、yearlyGrowthRate、cvsShareRate、bidMin、bidMax、phrasePpc、minPhrasePpc、maxPhrasePpc、broadPpc、minBroadPpc、maxBroadPpc、exactPpc、minExactPpc、maxExactPpc、departments、trends、topAsins。 最多 41 项。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（62）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `items` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].keyword` | string / null | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `items[].resultStatus` | string / null | 未说明 | 逐条结果状态：success=命中；PARTIAL=命中但缺关键指标（如搜索量和购买率均为空） | documentation | sellersprite-mcp-interface |
| `items[].searchVolume` | integer / null | 未说明 | 搜索量 | documentation | sellersprite-mcp-interface |
| `items[].purchaseVolume` | integer / null | 未说明 | 购买量 | documentation | sellersprite-mcp-interface |
| `items[].purchaseRate` | number / null | 未说明 | 购买率（小数，0.0059 表示 0.59%） | documentation | sellersprite-mcp-interface |
| `items[].competition` | integer / null | 未说明 | 竞争度（商品数口径） | documentation | sellersprite-mcp-interface |
| `items[].ppcBid` | number / null | 未说明 | PPC 竞价 | documentation | sellersprite-mcp-interface |
| `items[].wordCount` | integer / null | 未说明 | 词长 | documentation | sellersprite-mcp-interface |
| `items[].spr` | integer / null | 未说明 | SPR | documentation | sellersprite-mcp-interface |
| `items[].relevancy` | number / null | 未说明 | 相关度评分；分值含义以数据源口径为准，缺失时为 null | documentation | sellersprite-mcp-interface |
| `items[].keywordCn` | string / null | 未说明 | 关键词中文。 | documentation | sellersprite-mcp-interface |
| `items[].keywordJp` | string / null | 未说明 | 关键词日文。 | documentation | sellersprite-mcp-interface |
| `items[].month` | string / null | 未说明 | 搜索月份，格式以数据源为准。 | documentation | sellersprite-mcp-interface |
| `items[].amazonChoice` | boolean / null | 未说明 | 是否亚马逊推荐词。 | documentation | sellersprite-mcp-interface |
| `items[].titleDensity` | integer / null | 未说明 | 标题密度。 | documentation | sellersprite-mcp-interface |
| `items[].supplyDemandRatio` | number / null | 未说明 | 供需比。 | documentation | sellersprite-mcp-interface |
| `items[].avgPrice` | number / null | 未说明 | 相关商品均价。 | documentation | sellersprite-mcp-interface |
| `items[].avgRating` | number / null | 未说明 | 相关商品平均评分。 | documentation | sellersprite-mcp-interface |
| `items[].adProducts` | integer / null | 未说明 | 广告竞品数。 | documentation | sellersprite-mcp-interface |
| `items[].monopolyClickRate` | number / null | 未说明 | 点击集中度（小数）。 | documentation | sellersprite-mcp-interface |
| `items[].clicks` | integer / null | 未说明 | 点击量。 | documentation | sellersprite-mcp-interface |
| `items[].impressions` | integer / null | 未说明 | 曝光量。 | documentation | sellersprite-mcp-interface |
| `items[].avgReviewCount` | integer / null | 未说明 | 相关商品平均评论数。 | documentation | sellersprite-mcp-interface |
| `items[].searchRank` | integer / null | 未说明 | 搜索排名。 | documentation | sellersprite-mcp-interface |
| `items[].searchWeeklyRank` | integer / null | 未说明 | 周搜索排名。 | documentation | sellersprite-mcp-interface |
| `items[].searchesGrowth` | number / null | 未说明 | 搜索量增长率（小数）。 | documentation | sellersprite-mcp-interface |
| `items[].yearlyGrowthRate` | number / null | 未说明 | 年度增长率（小数）。 | documentation | sellersprite-mcp-interface |
| `items[].cvsShareRate` | number / null | 未说明 | 转化份额（小数）。 | documentation | sellersprite-mcp-interface |
| `items[].bidMin` | number / null | 未说明 | PPC 竞价下限。 | documentation | sellersprite-mcp-interface |
| `items[].bidMax` | number / null | 未说明 | PPC 竞价上限。 | documentation | sellersprite-mcp-interface |
| `items[].phrasePpc` | number / null | 未说明 | 词组匹配 PPC 当前值。 | documentation | sellersprite-mcp-interface |
| `items[].minPhrasePpc` | number / null | 未说明 | 词组匹配 PPC 下限。 | documentation | sellersprite-mcp-interface |
| `items[].maxPhrasePpc` | number / null | 未说明 | 词组匹配 PPC 上限。 | documentation | sellersprite-mcp-interface |
| `items[].broadPpc` | number / null | 未说明 | 广泛匹配 PPC 当前值。 | documentation | sellersprite-mcp-interface |
| `items[].minBroadPpc` | number / null | 未说明 | 广泛匹配 PPC 下限。 | documentation | sellersprite-mcp-interface |
| `items[].maxBroadPpc` | number / null | 未说明 | 广泛匹配 PPC 上限。 | documentation | sellersprite-mcp-interface |
| `items[].exactPpc` | number / null | 未说明 | 精准匹配 PPC 当前值。 | documentation | sellersprite-mcp-interface |
| `items[].minExactPpc` | number / null | 未说明 | 精准匹配 PPC 下限。 | documentation | sellersprite-mcp-interface |
| `items[].maxExactPpc` | number / null | 未说明 | 精准匹配 PPC 上限。 | documentation | sellersprite-mcp-interface |
| `items[].departments` | object[] / null | 未说明 | 关键词所属类目。 | documentation | sellersprite-mcp-interface |
| `items[].departments[].code` | string / null | 未说明 | 类目代码。 | documentation | sellersprite-mcp-interface |
| `items[].departments[].label` | string / null | 未说明 | 类目名称。 | documentation | sellersprite-mcp-interface |
| `items[].trends` | object[] / null | 未说明 | 月度搜索趋势。 | documentation | sellersprite-mcp-interface |
| `items[].trends[].month` | string / null | 未说明 | 趋势月份。 | documentation | sellersprite-mcp-interface |
| `items[].trends[].search` | integer / null | 未说明 | 该月搜索量。 | documentation | sellersprite-mcp-interface |
| `items[].trends[].searchRank` | integer / null | 未说明 | 该月搜索排名。 | documentation | sellersprite-mcp-interface |
| `items[].topAsins` | object[] / null | 未说明 | 关键词下的头部 ASIN，来源为下游 gkDatas。 | documentation | sellersprite-mcp-interface |
| `items[].topAsins[].asin` | string / null | 未说明 | ASIN。 | documentation | sellersprite-mcp-interface |
| `items[].topAsins[].imageUrl` | string / null | 未说明 | 商品图片。 | documentation | sellersprite-mcp-interface |
| `items[].topAsins[].price` | number / null | 未说明 | 价格。 | documentation | sellersprite-mcp-interface |
| `items[].topAsins[].ratings` | integer / null | 未说明 | 评分数。 | documentation | sellersprite-mcp-interface |
| `items[].topAsins[].rating` | number / null | 未说明 | 评分。 | documentation | sellersprite-mcp-interface |
| `items[].topAsins[].title` | string / null | 未说明 | 商品标题。 | documentation | sellersprite-mcp-interface |
| `page` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | 未说明 | 当前窗口起点 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | 未说明 | 当前窗口大小 | documentation | sellersprite-mcp-interface |
| `page.truncated` | boolean | 未说明 | 每次都会返回。为 true 表示结果因 maxTotalDepth 截断，不代表数据自然取完；为 false 表示未因深度上限截断 | documentation | sellersprite-mcp-interface |
| `page.hasMore` | boolean | 未说明 | 当前深度窗口内是否还存在合法的下一页；到达 maxTotalDepth 深度上限时为 false | documentation | sellersprite-mcp-interface |
| `page.nextCursor` | integer | 未说明 | 下一页起点；仅在 hasMore=true 时返回，hasMore=false 时省略 | documentation | sellersprite-mcp-interface |
| `total` | integer / null | 未说明 | 扩词结果总条数 | documentation | sellersprite-mcp-interface |
| `dataMonth` | string / null | 未说明 | 数据统计月份 yyyyMM | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "keyword_related_list",
  "arguments": {
    "marketplace": "US",
    "seedKeyword": "renter friendly storage",
    "includeFields": [
      "keyword",
      "searchVolume",
      "purchaseVolume",
      "purchaseRate",
      "competition",
      "ppcBid",
      "wordCount",
      "spr",
      "relevancy"
    ],
    "orderField": "relevancy",
    "desc": true,
    "page": {
      "cursor": 0,
      "size": 100
    }
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "dataMonth": "202609",
  "items": [
    {
      "competition": 71,
      "keyword": "renter friendly - 360 degree rotating shoe storage rack",
      "resultStatus": "PARTIAL",
      "spr": 1,
      "wordCount": 9
    },
    {
      "keyword": "shower storage renter friendly",
      "ppcBid": 0.98,
      "resultStatus": "PARTIAL",
      "spr": 1,
      "wordCount": 4
    }
  ],
  "page": {
    "cursor": 0,
    "hasMore": false,
    "size": 100,
    "truncated": false
  },
  "total": 2
}
```

##### `keyword_asin_list` — 竞品流量词

- id: `sellersprite:keyword_asin_list`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `keyword_asin_list`）
- 说明: 根据 1–10 个 ASIN 查询它们获得流量的关键词，返回每个词的搜索量、流量占比、自然和广告排名、流量类型，以及每个词分别命中了哪几个 ASIN。
- 单次调用计费: 每次调用扣 1 次，与查询的 ASIN 个数无关（1–10 个都是 1 次）；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-11-23 当前线上版本实测结果；数组只展示前几项）
  - 未指定 orderField 时默认按组级 items[].trafficShare 降序（orderDesc 默认为 true）；显式指定 orderField=searches 时按月度搜索量估算排序。
  - 顶层 items[].trafficShare 为整组已分析 ASIN 的共同分母口径；如需计算累计流量覆盖，可对同一 ASIN 组、同一窗口内返回的关键词按 trafficShare 降序累加。若返回 page.truncated=true，累加结果只覆盖当前深度窗口，不代表完整词集。
  - items[].clicks、items[].impressions、items[].purchases 为多 ASIN 命中时的最大值，不是跨 ASIN 求和（例如两个 ASIN 的 matchedAsins[].clicks 均为 14049 时，顶层 clicks 为 14049 而非 28098）；原始单 ASIN 计数看 matchedAsins[]。
  - matchedAsins 列出每个词命中的 ASIN 及该 ASIN 在这个词下的排名和单体流量份额；多个 ASIN 合查时，同一关键词只出现一行。summary.keywordCount 为去重关键词数，不是各 ASIN 命中词数简单相加。
  - dataRange 默认 LAST_30_DAYS（滚动近 30 天，dataMonth=null）；仅当需要按月查历史归档数据时传 dataRange=MONTH，此时省略 month 才使用最新归档月。
  - trafficWordType 可只看某类流量词，如自然词 ORGANIC、广告词 ADS；过滤只影响返回的 items，不影响 summary.typeStats 与 trafficShare 分母。

**MCP 请求字段（11）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `asins` | string[] | true | ASIN 集合，1～20 个。服务端去重。只统计传入的当前 ASIN，不会自动展开父体下的其他子体。 最少 1 项。 最多 20 项。 | documentation | sellersprite-mcp-interface |
| `dataRange` | string | false | 数据时间范围，支持 LAST_30_DAYS（滚动近 30 天）和 MONTH（按月归档）。未指定时默认 LAST_30_DAYS，对应返回 dataMonth=null | documentation | sellersprite-mcp-interface |
| `month` | string | false | 归档月份，格式 yyyyMM（正则 ^\d{6}$），仅在 dataRange=MONTH 时生效。dataRange=MONTH 且省略 month 时使用最新归档月；默认 dataRange=LAST_30_DAYS 时无需传 month | documentation | sellersprite-mcp-interface |
| `trafficWordType` | string[] | false | 流量词类型过滤，OR 语义；不传表示不过滤。只影响 items，不影响 summary.typeStats；可选值：ORGANIC、ADS、AMAZON_CHOICE、EDITORIAL_RECOMMENDATION、FOUR_STAR、HIGHLY_RATED、SPONSOR_BRAND、SPONSOR_VIDEO、PRIMARY、PRECISE、PRECISE_LONG_TAIL、EFFECTIVE、CONVERSION_EXCELLENT、CONVERSION_STABLE、CONVERSION_LOST、INVALID；最少 1 项，最多 16 项 | documentation | sellersprite-mcp-interface |
| `orderField` | string | false | searches 按估算月搜索量排序。trafficShare 按组级流量份额排序，缺省时按该字段降序。 可选值为 searches、trafficShare。 | documentation | sellersprite-mcp-interface |
| `orderDesc` | boolean | false | 是否降序，默认 true（参数名为 orderDesc） | documentation | sellersprite-mcp-interface |
| `page` | object | false | 分页窗口 | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | false | offset 起点，默认 0；最小 0，最大 3000 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | false | 每页条数，默认 100；最小 1，最大 100 | documentation | sellersprite-mcp-interface |
| `includeFields` | string[] | false | 同成本输出字段裁剪；不传或为空时返回默认字段集。只影响 items；可选值：keyword、searchVolume、searchesRank、trafficShare、trafficWordTypes、purchases、purchaseRate、clicks、impressions、products、supplyDemandRatio、bid、ppc、avgPrice、avgRating、avgReviews、titleDensity、spr、monopolyClickRate、adProducts、updatedTime、bestRank、bestAdRank、matchedAsins、clickShareRate、conversionShareRate；最少 1 项，最多 26 项 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（97）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `dataRange` | string | 未说明 | 实际生效的数据时间范围：LAST_30_DAYS 或 MONTH | documentation | sellersprite-mcp-interface |
| `dataMonth` | string / null | 未说明 | 实际命中的归档月份（yyyyMM）；dataRange=LAST_30_DAYS 时为 null | documentation | sellersprite-mcp-interface |
| `periodStart` | string / null | 未说明 | 数据窗口起始时间（ISO-8601 格式，带服务器时区偏移）。LAST_30_DAYS 为当前时间减 30 天；MONTH 为归档月首日 | documentation | sellersprite-mcp-interface |
| `periodEnd` | string / null | 未说明 | 数据窗口结束时间（ISO-8601 格式，带服务器时区偏移）。LAST_30_DAYS 为当前时间；MONTH 为归档月最后一秒 | documentation | sellersprite-mcp-interface |
| `snapshotTime` | string / null | 未说明 | 本次响应生成时间（ISO-8601 格式，带服务器时区偏移）。MONTH 口径下仍为本次响应生成时间，不是归档数据生成时间 | documentation | sellersprite-mcp-interface |
| `items` | object[] | 未说明 | 关键词具体数据列表 | documentation | sellersprite-mcp-interface |
| `items[].keyword` | string | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `items[].searchVolume` | integer | 未说明 | 搜索量 | documentation | sellersprite-mcp-interface |
| `items[].searchesRank` | integer | 未说明 | 关键词搜索排名 | documentation | sellersprite-mcp-interface |
| `items[].trafficShare` | number | 未说明 | 组级流量份额（0-1 小数）。分子：该关键词在整组已分析 ASIN 集合上的流量合计；分母：同一 ASIN 集合、同一数据窗口下全部命中关键词的流量合计。分母不受 trafficWordType 过滤影响（过滤只影响返回的关键词集合）。顶层 trafficShare 不等于 matchedAsins[].trafficShare 的最大值，也不等于它们的求和 | documentation | sellersprite-mcp-interface |
| `items[].trafficWordTypes` | string[] | 未说明 | 命中的 16 类流量词类型 | documentation | sellersprite-mcp-interface |
| `items[].purchases` | integer | 未说明 | 多 ASIN 命中时的最大购买量（不是跨 ASIN 求和）。字段缺失表示该计数不可用；为 0 表示数据源存在明确零值 | documentation | sellersprite-mcp-interface |
| `items[].purchaseRate` | number | 未说明 | 购买率 | documentation | sellersprite-mcp-interface |
| `items[].clicks` | integer | 未说明 | 多 ASIN 命中时的最大点击量（不是跨 ASIN 求和；例如两个 ASIN 均为 14049 时，顶层为 14049 而非 28098）。字段缺失表示不可用；为 0 表示数据源存在明确零值 | documentation | sellersprite-mcp-interface |
| `items[].impressions` | integer | 未说明 | 多 ASIN 命中时的最大曝光量（不是跨 ASIN 求和）。字段缺失表示不可用；为 0 表示数据源存在明确零值 | documentation | sellersprite-mcp-interface |
| `items[].products` | integer | 未说明 | 商品 / 竞品数 | documentation | sellersprite-mcp-interface |
| `items[].supplyDemandRatio` | number | 未说明 | 供需比 | documentation | sellersprite-mcp-interface |
| `items[].bid` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].bid.value` | number | 未说明 | 建议竞价 | documentation | sellersprite-mcp-interface |
| `items[].bid.min` | number | 未说明 | 最低竞价 | documentation | sellersprite-mcp-interface |
| `items[].bid.max` | number | 未说明 | 最高竞价 | documentation | sellersprite-mcp-interface |
| `items[].ppc` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].ppc.phrase` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].ppc.phrase.max` | number | 未说明 | PPC 上限 | documentation | sellersprite-mcp-interface |
| `items[].ppc.phrase.value` | number | 未说明 | PPC 值 | documentation | sellersprite-mcp-interface |
| `items[].ppc.phrase.min` | number | 未说明 | PPC 下限 | documentation | sellersprite-mcp-interface |
| `items[].ppc.exact` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].ppc.exact.max` | number | 未说明 | PPC 上限 | documentation | sellersprite-mcp-interface |
| `items[].ppc.exact.value` | number | 未说明 | PPC 值 | documentation | sellersprite-mcp-interface |
| `items[].ppc.exact.min` | number | 未说明 | PPC 下限 | documentation | sellersprite-mcp-interface |
| `items[].ppc.broad` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].ppc.broad.max` | number | 未说明 | PPC 上限 | documentation | sellersprite-mcp-interface |
| `items[].ppc.broad.value` | number | 未说明 | PPC 值 | documentation | sellersprite-mcp-interface |
| `items[].ppc.broad.min` | number | 未说明 | PPC 下限 | documentation | sellersprite-mcp-interface |
| `items[].avgPrice` | number | 未说明 | 平均商品价 | documentation | sellersprite-mcp-interface |
| `items[].avgRating` | number | 未说明 | 平均评分 | documentation | sellersprite-mcp-interface |
| `items[].avgReviews` | integer | 未说明 | 平均评分数 | documentation | sellersprite-mcp-interface |
| `items[].titleDensity` | number | 未说明 | 标题密度 | documentation | sellersprite-mcp-interface |
| `items[].spr` | integer | 未说明 | SPR | documentation | sellersprite-mcp-interface |
| `items[].monopolyClickRate` | number | 未说明 | 点击垄断度 | documentation | sellersprite-mcp-interface |
| `items[].adProducts` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].adProducts.last1d` | integer | 未说明 | 近 1 天广告竞品数 | documentation | sellersprite-mcp-interface |
| `items[].adProducts.last7d` | integer | 未说明 | 近 7 天广告竞品数 | documentation | sellersprite-mcp-interface |
| `items[].adProducts.last30d` | integer | 未说明 | 近 30 天广告竞品数 | documentation | sellersprite-mcp-interface |
| `items[].updatedTime` | string | 未说明 | 数据更新时间 | documentation | sellersprite-mcp-interface |
| `items[].bestRank` | integer | 未说明 | 多 ASIN 下最优自然排名 | documentation | sellersprite-mcp-interface |
| `items[].bestAdRank` | integer | 未说明 | 多 ASIN 下最优广告排名；无广告排名时不输出 | documentation | sellersprite-mcp-interface |
| `items[].clickShareRate` | number | 未说明 | 点击份额（小数） | documentation | sellersprite-mcp-interface |
| `items[].conversionShareRate` | number | 未说明 | 转化份额（小数） | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins` | object[] | 未说明 | 该关键词命中的输入 ASIN 明细 | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].asin` | string | 未说明 | 命中的输入 ASIN | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].rank` | integer | 未说明 | 该 ASIN 在该 keyword 下的自然排名 | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].adRank` | integer / null | 未说明 | 该 ASIN 在该 keyword 下的广告排名；无广告排名时为 null | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].adRankTime` | string / null | 未说明 | 广告排名更新时间 | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].trafficShare` | number | 未说明 | 该 ASIN 在该关键词下的单体流量份额，不同 ASIN 的分母可能不同 | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].searchVolume` | integer | 未说明 | keyword 级搜索量 | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].clicks` | integer | 未说明 | 该 ASIN 的原始点击量。字段缺失表示对应计数在该命中明细中不可用；为 0 表示数据源中存在明确零值 | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].impressions` | integer | 未说明 | 该 ASIN 的原始曝光量。字段缺失表示对应计数在该命中明细中不可用；为 0 表示数据源中存在明确零值 | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].purchases` | integer | 未说明 | 该 ASIN 的原始购买量。字段缺失表示对应计数在该命中明细中不可用；为 0 表示数据源中存在明确零值 | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].purchaseRate` | number | 未说明 | 该 ASIN 的购买率 | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].top3ClickingRate` | number | 未说明 | 该 ASIN 的 Top3 点击率 | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].top3ConversionRate` | number | 未说明 | 该 ASIN 的 Top3 转化率 | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].naturalRatio` | number / null | 未说明 | 该 ASIN 在该 keyword 下的自然流量占比（0-1 小数；按该词在该 ASIN 下的流量分布计算，缺失时为 null） | documentation | sellersprite-mcp-interface |
| `items[].matchedAsins[].adRatio` | number / null | 未说明 | 该 ASIN 在该 keyword 下的广告流量占比（0-1 小数；按该词在该 ASIN 下的流量分布计算，缺失时为 null） | documentation | sellersprite-mcp-interface |
| `page` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | 未说明 | 当前 offset 起点 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | 未说明 | 每页条数 | documentation | sellersprite-mcp-interface |
| `page.truncated` | boolean | 未说明 | 每次都会返回。为 true 表示结果因 maxTotalDepth 截断，不代表数据自然取完；为 false 表示未因深度上限截断 | documentation | sellersprite-mcp-interface |
| `page.hasMore` | boolean | 未说明 | 当前深度窗口内是否还存在合法的下一页；到达 maxTotalDepth 深度上限时为 false | documentation | sellersprite-mcp-interface |
| `page.nextCursor` | integer | 未说明 | 下一页起点；仅在 hasMore=true 时返回，hasMore=false 时省略 | documentation | sellersprite-mcp-interface |
| `summary` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `summary.asins` | object[] | 未说明 | 每个输入 ASIN 的分析状态 | documentation | sellersprite-mcp-interface |
| `summary.asins[].analyzed` | boolean | 未说明 | 当前月份是否已有可用分析快照 | documentation | sellersprite-mcp-interface |
| `summary.asins[].asin` | string | 未说明 | 输入 ASIN | documentation | sellersprite-mcp-interface |
| `summary.allAnalyzed` | boolean | 未说明 | 是否全部 ASIN 已分析 | documentation | sellersprite-mcp-interface |
| `summary.analyzedAsinCount` | integer | 未说明 | 已分析 ASIN 数量 | documentation | sellersprite-mcp-interface |
| `summary.keywordCount` | integer | 未说明 | 当前数据窗口内、已分析 ASIN 集合命中的去重关键词数量。不是各 ASIN 命中词数的简单相加，多个 ASIN 命中同一关键词只计一次；如后台检测到明细缺失并触发修复，服务会先修复再计算 summary，避免 summary.keywordCount 落后于 items | documentation | sellersprite-mcp-interface |
| `summary.typeStats` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `summary.typeStats.month` | string / null | 未说明 | 统计月份（yyyyMM）；仅按月归档（MONTH）口径返回，LAST_30_DAYS 口径下不返回 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.natural` | integer | 未说明 | 自然搜索词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.ac` | integer | 未说明 | Amazon Choice 词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.er` | integer | 未说明 | Editorial Recommendation 词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.fourStar` | integer | 未说明 | Four Star 词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.hr` | integer | 未说明 | Highly Rated 词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.sponsorBrand` | integer | 未说明 | Sponsor Brand 词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.sponsorVideo` | integer | 未说明 | Sponsor Video 词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.sp` | integer | 未说明 | SP 广告词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.primary` | integer | 未说明 | 主要流量词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.precise` | integer | 未说明 | 精准流量词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.preciseLongTail` | integer | 未说明 | 精准长尾词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.effectiveConversion` | integer | 未说明 | 有效转化词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.conversionGood` | integer | 未说明 | 转化优质词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.conversionStable` | integer | 未说明 | 转化平稳词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.conversionLost` | integer | 未说明 | 转化流失词数量 | documentation | sellersprite-mcp-interface |
| `summary.typeStats.invalid` | integer | 未说明 | 无效曝光词数量 | documentation | sellersprite-mcp-interface |
| `summary.organicShare` | number | 未说明 | 自然词占比 | documentation | sellersprite-mcp-interface |
| `summary.adShare` | number | 未说明 | 广告词占比 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "keyword_asin_list",
  "arguments": {
    "asins": [
      "B0725GYNG6"
    ],
    "marketplace": "US",
    "includeFields": [
      "keyword",
      "searchVolume",
      "trafficShare"
    ],
    "page": {
      "cursor": 0,
      "size": 20
    }
  }
}
```

**返回示例（2026-11-23 当前线上版本实测结果；数组只展示前几项）**

```json
{
  "dataRange": "LAST_30_DAYS",
  "dataMonth": null,
  "periodStart": "2026-10-24T16:55:00.731+08:00",
  "periodEnd": "2026-11-23T16:55:00.731+08:00",
  "snapshotTime": "2026-11-23T16:55:00.731+08:00",
  "items": [
    {
      "keyword": "mat",
      "searchVolume": 192178,
      "trafficShare": 0.1754
    },
    {
      "keyword": "silicone baking mat",
      "searchVolume": 102995,
      "trafficShare": 0.1012
    }
  ],
  "page": {
    "cursor": 0,
    "size": 20,
    "hasMore": true,
    "nextCursor": 20,
    "truncated": false
  },
  "summary": {
    "adShare": 0.0563,
    "allAnalyzed": true,
    "analyzedAsinCount": 1,
    "asins": [
      {
        "analyzed": true,
        "asin": "B0725GYNG6"
      }
    ],
    "keywordCount": 1155,
    "organicShare": 0.942,
    "typeStats": {
      "ac": 184,
      "conversionGood": 5,
      "conversionLost": 5,
      "conversionStable": 6,
      "effectiveConversion": 11,
      "er": 0,
      "fourStar": 0,
      "hr": 0,
      "invalid": 8,
      "natural": 1088,
      "precise": 5,
      "preciseLongTail": 11,
      "primary": 2,
      "sp": 65,
      "sponsorBrand": 0,
      "sponsorVideo": 0
    }
  }
}
```

##### `asin_coreKeyword_trend` — 核心词趋势

- id: `sellersprite:asin_coreKeyword_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `asin_coreKeyword_trend`）
- 说明: 查询商品流量占比最高的几个核心词（默认 5 个，最多 10 个），以及它们每个月的搜索量走势。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 词库未收录的商品返回空结果，不代表商品没有流量。

**MCP 请求字段（6）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `asin` | string | true | ASIN；格式 ^B[0-9A-Z]{9}$ | documentation | sellersprite-mcp-interface |
| `topN` | integer | false | 核心词数量，缺省 5；1 到 10；最小 1，最大 10 | documentation | sellersprite-mcp-interface |
| `dateRange` | object | false | 查询日期窗口。只有用户明确要求指定历史窗口时才传；不传时使用默认窗口 | documentation | sellersprite-mcp-interface |
| `dateRange.endDate` | string | false | 结束日期，格式 yyyy-MM-dd。只有用户明确要求指定历史窗口时才传；不要根据当前日期主动推断，也不要传未来日期 | documentation | sellersprite-mcp-interface |
| `dateRange.startDate` | string | false | 开始日期，格式 yyyy-MM-dd。只有用户明确要求指定历史窗口时才传；不要根据当前日期主动推断；最长 5 年且不早于 2022-01 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（6）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `keywords` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `keywords[].keyword` | string | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `keywords[].trafficPercentage` | number / null | 未说明 | 流量占比 | documentation | sellersprite-mcp-interface |
| `keywords[].trend` | object[] | 未说明 | 月度搜索量序列，只含 searchVolume 口径 | documentation | sellersprite-mcp-interface |
| `keywords[].trend[].month` | string | 未说明 | 月份，格式 yyyy-MM | documentation | sellersprite-mcp-interface |
| `keywords[].trend[].searchVolume` | integer / null | 未说明 | 月搜索量（估算口径） | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "asin_coreKeyword_trend",
  "arguments": {
    "asin": "B0DJV9G6FG",
    "marketplace": "US",
    "topN": 5
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "keywords": [
    {
      "keyword": "silicone baking mat",
      "trafficPercentage": 0.1332,
      "trend": [
        {
          "month": "2025-10",
          "searchVolume": 112926
        },
        {
          "month": "2025-11",
          "searchVolume": 145227
        }
      ]
    },
    {
      "keyword": "baking",
      "trafficPercentage": 0.1279,
      "trend": [
        {
          "month": "2025-10",
          "searchVolume": 95153
        },
        {
          "month": "2025-11",
          "searchVolume": 128669
        }
      ]
    }
  ]
}
```

##### `keyword_aba_list` — ABA 搜索词

- id: `sellersprite:keyword_aba_list`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `keyword_aba_list`）
- 说明: 查询亚马逊品牌分析（ABA）搜索词数据：按关键词查排名、搜索量、点击和购买份额、点击前三的商品；也可以按 ASIN 反查它出现在哪些 ABA 搜索词里。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - ※「keyword /includeKeywords/asins」三者至少填一个。查询方式二选一：按关键词查，填 keyword 或 includeKeywords；按 ASIN 反查，填 asins。三者都为空时，接口报错时不返回数据；该错误不扣次数。 
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 正向查询用 keyword 或 includeKeywords（多个词为“或”关系）；反向查询用 asins（最多 20 个）。两者不能同时使用，且至少提供一个锚点。
  - dateType 为 MONTH（默认，date 填 yyyyMM）或 WEEK（date 填当周周六 yyyyMMdd）。
  - searchModel 可按榜单筛选：1 热门、2 异动、3 持续增长、4 快速飙升、5 潜力、6 长尾。

**MCP 请求字段（26）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | false | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `keyword` | string | 未说明 | 条件必填：正向锚点：关键词筛选 | documentation | sellersprite-mcp-interface |
| `asins` | string[] | 未说明 | 条件必填：对指定的 ASIN 批量反查。统计范围为传入的 ASIN。 最多 20 项。 | documentation | sellersprite-mcp-interface |
| `searchModel` | integer | false | 可选的榜单过滤：1 热门 / 2 异动 / 3 持续增长 / 4 快速飙升 / 5 潜力 / 6 长尾；不传则不过滤，返回全部匹配关键词（按搜索频率排名升序稳定分页）；可选值：1、2、3、4、5、6。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `departments` | string[] | false | 正向类目过滤 | documentation | sellersprite-mcp-interface |
| `dateType` | string | false | 周期类型：WEEK / MONTH；缺省 MONTH。MONTH 支持自定义 yyyyMM 历史月份；可选值：WEEK、MONTH | documentation | sellersprite-mcp-interface |
| `date` | string | false | dateType=WEEK 时为当周周六 yyyyMMdd；dateType=MONTH 时为 yyyyMM。不传时使用最新可用周期；不要根据当前日期主动推断未来周期。MONTH 显式传入尚未归档的月份时，服务端回退默认月表查询，结果可能为空；格式 ^(\d{6}\|\d{8})$ | documentation | sellersprite-mcp-interface |
| `searches` | 区间 | false | 搜索量区间。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `searchRank` | 区间 | false | 搜索排名区间。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `rankGrowthRate` | 区间 | false | 排名增长率区间。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `monopolyClickRate` | 区间 | false | 点击集中度区间。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `clicks` | 区间 | false | 点击量区间。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `impressions` | 区间 | false | 曝光量区间。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `conversionRate` | 区间 | false | 转化率区间。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `wordCount` | 区间 | false | 词长区间（单词个数）。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `spr` | 区间 | false | SPR 区间。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `titleDensity` | 区间 | false | 标题密度区间。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `excludeKeywords` | string[] | false | 排除关键词过滤；最多 20 项。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `keywordBidMatchType` | string | false | 竞价匹配类型过滤。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `exactFlag` | boolean | false | 是否精确匹配。仅用于 keyword 或 includeKeywords 正向查询。 | documentation | sellersprite-mcp-interface |
| `movementMarket` | boolean | false | 是否异动市场 | documentation | sellersprite-mcp-interface |
| `includeKeywords` | string[] | 未说明 | 条件必填：正向锚点或包含关键词过滤；多值 OR，命中任一；非空时覆盖 keyword；不能与 asins 同时使用；最多 20 项；最少 1 项，最多 20 项 | documentation | sellersprite-mcp-interface |
| `rankGrowthValue` | integer | false | 搜索增长量过滤 | documentation | sellersprite-mcp-interface |
| `page` | object | false | 分页窗口 | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | false | offset 起点，默认 0；最小 0，最大 3000 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | false | 每页条数，默认 100；最小 1，最大 100 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（35）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `dateType` | string | 未说明 | 实际命中的周期类型；可选值：WEEK、MONTH | documentation | sellersprite-mcp-interface |
| `date` | string | 未说明 | 实际命中的周期；WEEK 为 yyyyMMdd，MONTH 为 yyyyMM | documentation | sellersprite-mcp-interface |
| `items` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `items[].keyword` | string / null | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `items[].searches` | integer / null | 未说明 | 搜索量 | documentation | sellersprite-mcp-interface |
| `items[].purchases` | integer / null | 未说明 | 购买量 | documentation | sellersprite-mcp-interface |
| `items[].purchaseRate` | number / null | 未说明 | 购买率 | documentation | sellersprite-mcp-interface |
| `items[].searchRank` | integer / null | 未说明 | 搜索排名 | documentation | sellersprite-mcp-interface |
| `items[].clicks` | integer / null | 未说明 | 点击量 | documentation | sellersprite-mcp-interface |
| `items[].impressions` | integer / null | 未说明 | 展示量 | documentation | sellersprite-mcp-interface |
| `items[].monopolyClickRate` | number / null | 未说明 | 点击集中度 | documentation | sellersprite-mcp-interface |
| `items[].top3Asins` | object[] | 未说明 | ABA 点击前三 ASIN 明细（周/月表 n1-n3 口径）：各 ASIN 的点击份额与转化份额，逐个相加应与 top3 聚合值/点击集中度对齐；不足三个时为实际条数 | documentation | sellersprite-mcp-interface |
| `items[].top3Asins[].asin` | string / null | 未说明 | ABA 点击前三 ASIN | documentation | sellersprite-mcp-interface |
| `items[].top3Asins[].title` | string / null | 未说明 | 商品标题；部分历史月份可能为 null | documentation | sellersprite-mcp-interface |
| `items[].top3Asins[].imageUrl` | string / null | 未说明 | 商品图片；部分历史月份可能为 null | documentation | sellersprite-mcp-interface |
| `items[].top3Asins[].clickShare` | number / null | 未说明 | 该 ASIN 的 ABA 点击份额 | documentation | sellersprite-mcp-interface |
| `items[].top3Asins[].conversionShare` | number / null | 未说明 | 该 ASIN 的 ABA 转化份额 | documentation | sellersprite-mcp-interface |
| `items[].clickShareRate` | number / null | 未说明 | 点击分享率；仅 ASIN 反查锚点返回 | documentation | sellersprite-mcp-interface |
| `items[].conversionShareRate` | number / null | 未说明 | 转化分享率；仅 ASIN 反查锚点返回 | documentation | sellersprite-mcp-interface |
| `items[].conversionType` | string / null | 未说明 | 反查结果上的转化类型标签，不是查询条件。数据源分页后才计算，不能用来保证本页已按类型滤全 | documentation | sellersprite-mcp-interface |
| `items[].keywordCn` | string / null | 未说明 | 关键词中文。 | documentation | sellersprite-mcp-interface |
| `items[].keywordJp` | string / null | 未说明 | 关键词日文。 | documentation | sellersprite-mcp-interface |
| `items[].departments` | string[] / null | 未说明 | 关键词所属部门。 | documentation | sellersprite-mcp-interface |
| `items[].searchRankGrowthValue` | integer / null | 未说明 | 搜索排名增长量，排名提升为正，下降为负。 | documentation | sellersprite-mcp-interface |
| `items[].searchRankGrowthRate` | number / null | 未说明 | 相对于上一期排名的增长率。提升为正，如 0.25 表示提升 25%。下降为负，大幅下降时可能低于 -1。 | documentation | sellersprite-mcp-interface |
| `items[].cvsShareRate` | number / null | 未说明 | 转化份额（小数）。 | documentation | sellersprite-mcp-interface |
| `items[].titleDensityExact` | integer / null | 未说明 | 标题密度精确值。 | documentation | sellersprite-mcp-interface |
| `items[].cprExact` | integer / null | 未说明 | CPR 精确值。 | documentation | sellersprite-mcp-interface |
| `items[].avgPrice` | number / null | 未说明 | 平均价格（站点货币）。 | documentation | sellersprite-mcp-interface |
| `page` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | 未说明 | 当前窗口起点 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | 未说明 | 当前窗口大小 | documentation | sellersprite-mcp-interface |
| `page.truncated` | boolean | 未说明 | 每次都会返回。为 true 表示结果因 maxTotalDepth 截断，不代表数据自然取完；为 false 表示未因深度上限截断 | documentation | sellersprite-mcp-interface |
| `page.hasMore` | boolean | 未说明 | 当前深度窗口内是否还存在合法的下一页；到达 maxTotalDepth 深度上限时为 false | documentation | sellersprite-mcp-interface |
| `page.nextCursor` | integer | 未说明 | 下一页起点；仅在 hasMore=true 时返回，hasMore=false 时省略 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "keyword_aba_list",
  "arguments": {
    "keyword": "silicone baking mat",
    "marketplace": "US",
    "dateType": "MONTH",
    "date": "202608",
    "page": {
      "cursor": 0,
      "size": 100
    }
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "date": "202608",
  "dateType": "MONTH",
  "items": [
    {
      "clicks": 30128,
      "impressions": 2131225,
      "keyword": "silicone baking mat",
      "monopolyClickRate": 0.276,
      "purchaseRate": 0.0592,
      "purchases": 4238,
      "searchRank": 16584,
      "searches": 71603,
      "top3Asins": [
        {
          "asin": "B0725GYNG6",
          "clickShare": 0.1009,
          "conversionShare": 0.0714,
          "imageUrl": "https://m.media-amazon.com/images/I/51imXcMRg0L._AC_US200_.jpg",
          "title": "Amazon Basics Silicone Rectangular Baking Mat, Non-Stick, Reusable, Dishwasher Safe, Food Safe, Heat Resistant, 16.5\" x 11.6\", Beige/Gray, 2-Pack"
        },
        {
          "asin": "B0CFTP6JR4",
          "clickShare": 0.0989,
          "conversionShare": 0.1077,
          "imageUrl": "https://m.media-amazon.com/images/I/41evrh-aFvL._AC_US200_.jpg",
          "title": "Koolstuffs Silicone Baking Mat, Nonstick and Reusable, 3 Pack"
        }
      ]
    },
    {
      "clicks": 4459,
      "impressions": 261207,
      "keyword": "silicone mats for baking",
      "monopolyClickRate": 0.2414,
      "purchaseRate": 0.0549,
      "purchases": 522,
      "searchRank": 169493,
      "searches": 9501,
      "top3Asins": [
        {
          "asin": "B077XR38W3",
          "clickShare": 0.084,
          "conversionShare": 0.0612,
          "imageUrl": "https://m.media-amazon.com/images/I/51WmrQ2L8IL._AC_US200_.jpg",
          "title": "Amazon Basics Silicone Baking Mat for Macarons, Non-Stick, Food Safe, Reusable, Oven-Safe, 16.5\" x 11.6\", Beige/Gray, 2-Pack"
        },
        {
          "asin": "B0725GYNG6",
          "clickShare": 0.0799,
          "conversionShare": 0.0816,
          "imageUrl": "https://m.media-amazon.com/images/I/51imXcMRg0L._AC_US200_.jpg",
          "title": "Amazon Basics Silicone Rectangular Baking Mat, Non-Stick, Reusable, Dishwasher Safe, Food Safe, Heat Resistant, 16.5\" x 11.6\", Beige/Gray, 2-Pack"
        }
      ]
    }
  ],
  "page": {
    "cursor": 0,
    "hasMore": false,
    "size": 100,
    "truncated": false
  }
}
```

##### `keyword_aba_trend` — ABA 趋势

- id: `sellersprite:keyword_aba_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `keyword_aba_trend`）
- 说明: 查询关键词在 ABA 中的排名、搜索量、点击前三份额、转化前三份额的历史走势，可按周或按月。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 默认返回最近 1 年。
  - 历史数据主要覆盖头部排名的词，长尾词可能没有历史。
  - 按月时，每个点的日期为当月 1 日。

**MCP 请求字段（7）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `keyword` | string | true | 关键词 | documentation | sellersprite-mcp-interface |
| `metrics` | string[] | false | 指标白名单；缺省全量返回；可选值：abaRank、abaSearchVolume、top3ClickShare、top3ConversionShare | documentation | sellersprite-mcp-interface |
| `granularity` | string | false | 粒度：WEEK / MONTH；缺省 MONTH。WEEK 趋势点为 yyyy-MM-dd，MONTH 趋势点为当月 1 日 yyyy-MM-dd；可选值：WEEK、MONTH | documentation | sellersprite-mcp-interface |
| `dateRange` | object | false | 日期窗口。只有用户明确要求指定历史窗口时才传；不传时基于数据源最新可用数据点返回最近 1 年；响应中的 dateRange 是实际使用的窗口 | documentation | sellersprite-mcp-interface |
| `dateRange.startDate` | string | false | 开始日期，格式 yyyy-MM-dd。只有用户明确要求指定历史窗口时才传；不要根据当前日期主动推断；不传时为数据源最新可用数据点往前 1 年 | documentation | sellersprite-mcp-interface |
| `dateRange.endDate` | string | false | 结束日期，格式 yyyy-MM-dd。只有用户明确要求指定历史窗口时才传；不要根据当前日期主动推断；不传或晚于数据源最新可用数据点时截断到最新可用数据点 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（20）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `keyword` | string | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `marketplace` | string | 未说明 | 站点 | documentation | sellersprite-mcp-interface |
| `granularity` | string | 未说明 | 粒度；WEEK 趋势点为 yyyy-MM-dd，MONTH 趋势点为当月 1 日 yyyy-MM-dd；可选值：WEEK、MONTH | documentation | sellersprite-mcp-interface |
| `dateRange` | object | 未说明 | 实际使用的日期窗口；传入未来/未归档日期时会截断到数据源最新可用数据点 | documentation | sellersprite-mcp-interface |
| `dateRange.endDate` | string | 未说明 | 实际使用的结束日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `dateRange.startDate` | string | 未说明 | 实际使用的开始日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `metrics` | string[] | 未说明 | 本次返回的指标 | documentation | sellersprite-mcp-interface |
| `series` | object | 未说明 | 按指标键组织的 ABA 趋势序列；只包含本次选择的指标 | documentation | sellersprite-mcp-interface |
| `series.abaRank` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.abaRank[].value` | number / null | 未说明 | 趋势点数值；缺失点为 null | documentation | sellersprite-mcp-interface |
| `series.abaRank[].date` | string | 未说明 | 日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `series.abaSearchVolume` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.abaSearchVolume[].value` | number / null | 未说明 | 趋势点数值；缺失点为 null | documentation | sellersprite-mcp-interface |
| `series.abaSearchVolume[].date` | string | 未说明 | 日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `series.top3ClickShare` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.top3ClickShare[].value` | number / null | 未说明 | 趋势点数值；缺失点为 null | documentation | sellersprite-mcp-interface |
| `series.top3ClickShare[].date` | string | 未说明 | 日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `series.top3ConversionShare` | object[] | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.top3ConversionShare[].value` | number / null | 未说明 | 趋势点数值；缺失点为 null | documentation | sellersprite-mcp-interface |
| `series.top3ConversionShare[].date` | string | 未说明 | 日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "keyword_aba_trend",
  "arguments": {
    "keyword": "baking mat",
    "marketplace": "US",
    "granularity": "WEEK",
    "dateRange": {
      "startDate": "2026-08-01",
      "endDate": "2026-10-17"
    },
    "metrics": [
      "abaRank"
    ]
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "dateRange": {
    "startDate": "2026-08-01",
    "endDate": "2026-10-17"
  },
  "granularity": "WEEK",
  "keyword": "baking mat",
  "marketplace": "US",
  "metrics": [
    "abaRank"
  ],
  "series": {
    "abaRank": [
      {
        "date": "2026-08-01",
        "value": 54134
      },
      {
        "date": "2026-08-08",
        "value": 53513
      }
    ]
  }
}
```

##### `keyword_conversion_analysis` — 广告转化分析

- id: `sellersprite:keyword_conversion_analysis`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `keyword_conversion_analysis`）
- 说明: 分析关键词的广告指标：点击、转化、购买、点击率、转化率、CPA、ACOS、建议竞价和预算，可按词组或广泛匹配查询相关词。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - timeType 为 WEEK（近一周）或 90D（近 90 天）。
  - searches 为所选时间窗的估算值，与 keyword_trend 的月度搜索量口径不同；本工具更适合看转化率、CPA、竞价类指标。
  - customAvgProductPrice 可传入你的售价，用于计算 ACOS 等指标。
  - 按 ppc、cpa、acos、budget 排序时需同时指定 bidMatchType。

**MCP 请求字段（27）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `keyword` | string | true | 关键词 | documentation | sellersprite-mcp-interface |
| `timeType` | string | true | 分析周期口径；可选值：WEEK、90D | documentation | sellersprite-mcp-interface |
| `matchType` | string | false | 关键词匹配方式，缺省 PHRASE；可选值：PHRASE、BROAD | documentation | sellersprite-mcp-interface |
| `bidMatchType` | string | false | 竞价匹配类型过滤 | documentation | sellersprite-mcp-interface |
| `customAvgProductPrice` | number | false | 自定义商品均价 | documentation | sellersprite-mcp-interface |
| `nicheMarkets` | string[] | false | 细分市场过滤；最多 20 项 | documentation | sellersprite-mcp-interface |
| `includeKeywords` | string[] | false | 包含词过滤；最多 20 项 | documentation | sellersprite-mcp-interface |
| `excludeKeywords` | string[] | false | 排除词过滤；最多 20 项 | documentation | sellersprite-mcp-interface |
| `searches` | 区间 | false | 搜索量区间 | documentation | sellersprite-mcp-interface |
| `clicks` | 区间 | false | 点击量区间 | documentation | sellersprite-mcp-interface |
| `purchases` | 区间 | false | 购买量区间 | documentation | sellersprite-mcp-interface |
| `searchConvRate` | 区间 | false | 搜索转化率区间 | documentation | sellersprite-mcp-interface |
| `clickConvRate` | 区间 | false | 点击转化率区间 | documentation | sellersprite-mcp-interface |
| `ppc` | 区间 | false | PPC 竞价区间 | documentation | sellersprite-mcp-interface |
| `cpa` | 区间 | false | CPA 区间 | documentation | sellersprite-mcp-interface |
| `productPrice` | 区间 | false | 商品价格区间 | documentation | sellersprite-mcp-interface |
| `acos` | 区间 | false | ACOS 区间 | documentation | sellersprite-mcp-interface |
| `clickingRate` | 区间 | false | 点击率区间 | documentation | sellersprite-mcp-interface |
| `conversionRate` | 区间 | false | 转化率区间 | documentation | sellersprite-mcp-interface |
| `phraseCount` | 区间 | false | 词组数区间 | documentation | sellersprite-mcp-interface |
| `budget` | 区间 | false | 建议预算区间 | documentation | sellersprite-mcp-interface |
| `orderField` | string | false | 排序字段：searches/clicks/purchases/searchConvRate/clickConvRate/clickingRate/avgProductPrice；ppc/cpa/acos/budget 需同时指定 bidMatchType，否则数据源回退 searches；可选值：searches、clicks、purchases、searchConvRate、clickConvRate、clickingRate、avgProductPrice、ppc、cpa、acos、budget | documentation | sellersprite-mcp-interface |
| `desc` | boolean | false | 是否降序，默认 true | documentation | sellersprite-mcp-interface |
| `page` | object | false | 分页窗口 | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | false | offset 起点，默认 0；最小 0，最大 3000 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | false | 每页条数，默认 100；最小 1，最大 100 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（32）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `items` | object[] | 未说明 | 关键词转化分析行 | documentation | sellersprite-mcp-interface |
| `items[].keyword` | string | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `items[].searches` | integer | 未说明 | 搜索量 | documentation | sellersprite-mcp-interface |
| `items[].clicks` | integer | 未说明 | 点击量 | documentation | sellersprite-mcp-interface |
| `items[].purchases` | integer | 未说明 | 购买量 | documentation | sellersprite-mcp-interface |
| `items[].searchConvRate` | number | 未说明 | 搜索转化率 | documentation | sellersprite-mcp-interface |
| `items[].clickConvRate` | number | 未说明 | 点击转化率 | documentation | sellersprite-mcp-interface |
| `items[].clickingRate` | number | 未说明 | 点击率 | documentation | sellersprite-mcp-interface |
| `items[].conversionRate` | number | 未说明 | 转化率 | documentation | sellersprite-mcp-interface |
| `items[].phrasePpc` | number | 未说明 | 词组匹配 PPC | documentation | sellersprite-mcp-interface |
| `items[].exactPpc` | number | 未说明 | 精准匹配 PPC | documentation | sellersprite-mcp-interface |
| `items[].broadPpc` | number | 未说明 | 广泛匹配 PPC | documentation | sellersprite-mcp-interface |
| `items[].phraseCpa` | number | 未说明 | 词组匹配 CPA | documentation | sellersprite-mcp-interface |
| `items[].exactCpa` | number | 未说明 | 精准匹配 CPA | documentation | sellersprite-mcp-interface |
| `items[].broadCpa` | number | 未说明 | 广泛匹配 CPA | documentation | sellersprite-mcp-interface |
| `items[].phraseAcos` | number | 未说明 | 词组匹配 ACOS | documentation | sellersprite-mcp-interface |
| `items[].exactAcos` | number | 未说明 | 精准匹配 ACOS | documentation | sellersprite-mcp-interface |
| `items[].broadAcos` | number | 未说明 | 广泛匹配 ACOS | documentation | sellersprite-mcp-interface |
| `items[].avgProductPrice` | number | 未说明 | 商品均价 | documentation | sellersprite-mcp-interface |
| `items[].phraseBudget` | number | 未说明 | 词组匹配建议预算 | documentation | sellersprite-mcp-interface |
| `items[].exactBudget` | number | 未说明 | 精准匹配建议预算 | documentation | sellersprite-mcp-interface |
| `items[].broadBudget` | number | 未说明 | 广泛匹配建议预算 | documentation | sellersprite-mcp-interface |
| `items[].phraseCount` | integer | 未说明 | 词组数量 | documentation | sellersprite-mcp-interface |
| `items[].dateCycle` | string | 未说明 | 数据周期 | documentation | sellersprite-mcp-interface |
| `page` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | 未说明 | 当前 offset 起点 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | 未说明 | 每页条数 | documentation | sellersprite-mcp-interface |
| `page.truncated` | boolean | 未说明 | 每次都会返回。为 true 表示结果因 maxTotalDepth 截断，不代表数据自然取完；为 false 表示未因深度上限截断 | documentation | sellersprite-mcp-interface |
| `page.hasMore` | boolean | 未说明 | 当前深度窗口内是否还存在合法的下一页；到达 maxTotalDepth 深度上限时为 false | documentation | sellersprite-mcp-interface |
| `page.nextCursor` | integer | 未说明 | 下一页起点；仅在 hasMore=true 时返回，hasMore=false 时省略 | documentation | sellersprite-mcp-interface |
| `resultStatus` | string / null | 未说明 | 整体查询状态：success=有数据；no_data=无匹配结果；可选值：success、no_data、None | documentation | sellersprite-mcp-interface |
| `message` | string / null | 未说明 | 无数据时的说明 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "keyword_conversion_analysis",
  "arguments": {
    "marketplace": "US",
    "keyword": "pot lid organizer",
    "matchType": "PHRASE",
    "timeType": "90D",
    "orderField": "searches",
    "desc": true,
    "page": {
      "cursor": 0,
      "size": 20
    }
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "items": [
    {
      "avgProductPrice": 16.99,
      "broadAcos": 0.5006,
      "broadBudget": 13.32,
      "broadCpa": 8.51,
      "broadPpc": 1.11,
      "clickConvRate": 0.1305,
      "clickingRate": 0.2713,
      "clicks": 36520,
      "conversionRate": 0.18,
      "exactAcos": 0.5548,
      "exactBudget": 14.76,
      "exactCpa": 9.43,
      "exactPpc": 1.23,
      "keyword": "pot lid organizer",
      "phraseAcos": 0.4194,
      "phraseBudget": 11.16,
      "phraseCount": 0,
      "phraseCpa": 7.13,
      "phrasePpc": 0.93,
      "purchases": 4767,
      "searchConvRate": 0.055,
      "searches": 86658
    },
    {
      "avgProductPrice": 18.99,
      "clickConvRate": 0.0758,
      "clickingRate": 0.3534,
      "clicks": 12118,
      "conversionRate": 0.0822,
      "keyword": "stainless steel utensil holder & pot lid organizer",
      "phraseCount": 8,
      "purchases": 919,
      "searchConvRate": 0.0274,
      "searches": 33581
    }
  ],
  "message": null,
  "page": {
    "cursor": 0,
    "hasMore": false,
    "size": 20,
    "truncated": false
  },
  "resultStatus": "success"
}
```

##### `keyword_google_trend` — Google 搜索趋势

- id: `sellersprite:keyword_google_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `keyword_google_trend`）
- 说明: 查询关键词在 Google 上的搜索热度走势，可选网页搜索（WEB）或购物搜索（SHOPPING）。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 热度为 Google 归一化指数（0–100），不是搜索次数，不能和亚马逊搜索量直接比较，WEB 和 SHOPPING 两个指数也不能相加。
  - 搜索量较低的词，Google 可能不提供数据，查看 dataStatus 和 nullPointCount。
  - 日期窗口默认近 5 年。
  - 评论

**MCP 请求字段（6）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `keyword` | string | true | 关键词 | documentation | sellersprite-mcp-interface |
| `gprop` | string | false | Google 搜索来源，缺省 WEB；可选值：WEB、SHOPPING | documentation | sellersprite-mcp-interface |
| `dateRange` | object | false | 查询日期窗口；跨度最长 5 年 | documentation | sellersprite-mcp-interface |
| `dateRange.endDate` | string | false | 结束日期，格式 yyyy-MM-dd；缺省为当前日期 | documentation | sellersprite-mcp-interface |
| `dateRange.startDate` | string | false | 开始日期，格式 yyyy-MM-dd；缺省为当前日期 - 5 年 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（16）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | 未说明 | 站点 | documentation | sellersprite-mcp-interface |
| `gprop` | string | 未说明 | 搜索来源 | documentation | sellersprite-mcp-interface |
| `keyword` | string | 未说明 | 关键词 | documentation | sellersprite-mcp-interface |
| `series` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `series.interest` | object[] | 未说明 | Google Trends 热度序列 | documentation | sellersprite-mcp-interface |
| `series.interest[].value` | integer / null | 未说明 | 热度指数。返回序列展示有效采样点，缺数通过 dataStatus 和 nullPointCount 说明。 | documentation | sellersprite-mcp-interface |
| `series.interest[].date` | string | 未说明 | 日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `link` | string / null | 未说明 | Google 趋势页面链接。下游没有时为 null。 | documentation | sellersprite-mcp-interface |
| `requestedStartDate` | string | 未说明 | 请求窗口起点，格式 yyyy-MM-dd。 | documentation | sellersprite-mcp-interface |
| `requestedEndDate` | string | 未说明 | 请求窗口终点，格式 yyyy-MM-dd。 | documentation | sellersprite-mcp-interface |
| `coverageStartDate` | string / null | 未说明 | 有效非空数据的实际覆盖起点。无有效数据时为 null。 | documentation | sellersprite-mcp-interface |
| `coverageEndDate` | string / null | 未说明 | 有效非空数据的实际覆盖终点。无有效数据时为 null。 | documentation | sellersprite-mcp-interface |
| `dataStatus` | string | 未说明 | OK=采样点都有值，且最后一点距请求终点不超过 14 天。PARTIAL=窗口内有明确缺数的采样点。TRUNCATED=最后有效点早于请求终点超过 14 天。NO_DATA=无有效数据。周频缺日不算缺失。 | documentation | sellersprite-mcp-interface |
| `nonNullPointCount` | integer | 未说明 | 有效数据点数量。 | documentation | sellersprite-mcp-interface |
| `nullPointCount` | integer | 未说明 | 窗口内下游明确返回但没有热度的采样点数量，不包括未采样的日历天。 | documentation | sellersprite-mcp-interface |
| `coverageRate` | number / null | 未说明 | 有效采样点 / 窗口内实际采样点，0-1 小数。不按日历天数计算。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "keyword_google_trend",
  "arguments": {
    "keyword": "camping lantern",
    "marketplace": "US",
    "gprop": "WEB",
    "dateRange": {
      "startDate": "2026-10-01",
      "endDate": "2026-10-15"
    }
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "gprop": "WEB",
  "keyword": "camping lantern",
  "marketplace": "US",
  "series": {
    "interest": [
      {
        "date": "2026-10-04",
        "value": 21
      },
      {
        "date": "2026-10-11",
        "value": 16
      }
    ]
  },
  "requestedStartDate": "2026-10-01",
  "requestedEndDate": "2026-10-15",
  "coverageStartDate": "2026-10-04",
  "coverageEndDate": "2026-10-11",
  "dataStatus": "OK",
  "nonNullPointCount": 2,
  "nullPointCount": 0,
  "coverageRate": 1
}
```

##### `asin_review_list` — 商品评论（标准版）

- id: `sellersprite:asin_review_list`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `asin_review_list`）
- 说明: 查询商品评论，一次最多 100 条，可按星级、是否带图或视频筛选，并按日期、星级或有用数排序。
- 单次调用计费: 按返回条数计费：每 20 条扣 1 次，不足 20 条按 20 条算（例如返回 100 条扣 5 次，返回 13 条扣 1 次）。没有返回评论时不扣次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 按父体返回评论：传入任意一个规格（子体）的 ASIN，返回的都是这款商品所有规格的评论。每条评论的 skus 字段标明它属于哪个规格；只分析某个规格时，请按 skus 筛选。
  - 评论内容取自亚马逊前台商品页。返回中会标明采集时间（collectedAt）、本次结果的日期范围（coverageStartDate～coverageEndDate）、库中已存评论总数（totalStoredReviewCount）和采集状态（collectionStatus）。
  - 采集状态 collectionStatus 的各个取值含义见返回字段表。
  - star 可多选，如 [1, 2, 3]；hasMedia 为 true 只看带图或视频的评论。
  - 需要服务端按规格筛选时，传 sku 匹配 skus。分页使用 offset 和 limit。

**MCP 请求字段（12）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `asin` | string | true | 父体或子体 ASIN；服务端归一到父体 | documentation | sellersprite-mcp-interface |
| `star` | integer[] | false | 精确星级过滤，可多选；不传不过滤；可选值：1、2、3、4、5；最少 1 项，最多 5 项 | documentation | sellersprite-mcp-interface |
| `hasMedia` | boolean | false | true=有图片或视频；false=无图片且无视频；不传不过滤 | documentation | sellersprite-mcp-interface |
| `sort` | string | false | 排序方式，默认 DATE_DESC；可选值：DATE_DESC、DATE_ASC、STAR_DESC、STAR_ASC、HELPFUL_DESC、HELPFUL_ASC | documentation | sellersprite-mcp-interface |
| `limit` | integer | false | 返回条数，默认 100，最大 100；常用于批量获取 TopN 评论；最小 1，最大 100 | documentation | sellersprite-mcp-interface |
| `purchased` | boolean | false | VP/实际购买过滤。true=只要已购买，false=只要未购买。不传不过滤。 | documentation | sellersprite-mcp-interface |
| `vine` | boolean | false | Vine 评论过滤。true=只要 Vine，false=排除 Vine。不传不过滤。 | documentation | sellersprite-mcp-interface |
| `dateFrom` | string | false | 评论日期下界，格式 yyyy-MM-dd，含当天。不传不过滤。 | documentation | sellersprite-mcp-interface |
| `dateTo` | string | false | 评论日期上界，格式 yyyy-MM-dd，含当天。不传不过滤。 | documentation | sellersprite-mcp-interface |
| `offset` | integer | false | 翻页起点，默认 0。与 limit 一起使用，下一页 offset 加上本次 limit。最大 5000。 | documentation | sellersprite-mcp-interface |
| `sku` | string | false | 最多 100 字符。对评论的 skus 做大小写不敏感的子串匹配，例如 Silver。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（24）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `coverageStartDate` | string / null | 未说明 | 本次返回评论中最早的评论日期 | documentation | sellersprite-mcp-interface |
| `returnedReviewCount` | integer | 未说明 | 本次实际返回评论数 | documentation | sellersprite-mcp-interface |
| `asin` | string | 未说明 | 输入 ASIN | documentation | sellersprite-mcp-interface |
| `collectionStatus` | string | 未说明 | 父体评论采集状态。NOT_COLLECTED=未采集；PARTIAL=部分采集；COMPLETE=采集完成；FETCHING=采集中；STALE=采集完成但覆盖日期落后超过30天；NO_REVIEWS=已采集但无评论；可选值：NOT_COLLECTED、PARTIAL、COMPLETE、FETCHING、STALE、NO_REVIEWS | documentation | sellersprite-mcp-interface |
| `reviews` | object[] | 未说明 | 评论列表，最多 100 条；最多 100 项 | documentation | sellersprite-mcp-interface |
| `reviews[].reviewId` | string | 未说明 | 评论唯一 ID；主题分类、引用和去重都必须保留该 ID | documentation | sellersprite-mcp-interface |
| `reviews[].date` | string | 未说明 | 评论日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `reviews[].star` | integer / null | 未说明 | 星级，1～5；解析失败或缺失时为 null | documentation | sellersprite-mcp-interface |
| `reviews[].title` | string | 未说明 | 评论标题 | documentation | sellersprite-mcp-interface |
| `reviews[].content` | string | 未说明 | 评论内容 | documentation | sellersprite-mcp-interface |
| `reviews[].author` | string | 未说明 | 评论人 | documentation | sellersprite-mcp-interface |
| `reviews[].purchased` | boolean | 未说明 | 是否已购买 | documentation | sellersprite-mcp-interface |
| `reviews[].vine` | boolean | 未说明 | 是否 Vine 评论 | documentation | sellersprite-mcp-interface |
| `reviews[].helpful` | integer | 未说明 | helpful 数 | documentation | sellersprite-mcp-interface |
| `reviews[].images` | string[] / null | 未说明 | 评论图片链接列表；无图片评论时为 null | documentation | sellersprite-mcp-interface |
| `reviews[].videos` | string[] / null | 未说明 | 评论视频链接列表；无视频评论时为 null | documentation | sellersprite-mcp-interface |
| `reviews[].skus` | string[] / null | 未说明 | 购买规格，如 Size: 8 Rolls；无规格时为 null | documentation | sellersprite-mcp-interface |
| `collectedAt` | string / null | 未说明 | 最近一次成功采集评论的时间；从未采集时为 null | documentation | sellersprite-mcp-interface |
| `retrievedAt` | string | 未说明 | 本次 MCP 检索时间；不是抓取完成时间 | documentation | sellersprite-mcp-interface |
| `marketplace` | string | 未说明 | 站点 | documentation | sellersprite-mcp-interface |
| `coverageEndDate` | string / null | 未说明 | 本次返回评论中最晚的评论日期 | documentation | sellersprite-mcp-interface |
| `totalStoredReviewCount` | integer / null | 未说明 | 库中当前已存的父体评论总数 | documentation | sellersprite-mcp-interface |
| `parentAsin` | string / null | 未说明 | 归一化后的父体 ASIN。父体无法解析时为 null。 | documentation | sellersprite-mcp-interface |
| `returnedSkuMatchedReviewCount` | integer / null | 未说明 | 指定 sku 时，本页返回的匹配评论数。未指定 sku 时为 null。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "asin_review_list",
  "arguments": {
    "marketplace": "US",
    "asin": "B0G3PP6SML",
    "star": [
      1,
      2
    ],
    "sort": "HELPFUL_DESC",
    "limit": 100
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "asin": "B0G3PP6SML",
  "collectedAt": "2026-10-22 16:09:12",
  "collectionStatus": "COMPLETE",
  "coverageEndDate": "2026-10-13",
  "coverageStartDate": "2026-01-18",
  "marketplace": "US",
  "retrievedAt": "2026-10-26 21:23:47",
  "returnedReviewCount": 9,
  "reviews": [
    {
      "author": "Kelli VB",
      "content": "Broken top after two uses",
      "date": "2026-05-05",
      "purchased": true,
      "reviewId": "USR1O6V8DNH4SLGP",
      "skus": [
        "Color: Dark Knight & Cotton Candy",
        "Size: 18 oz (Pack of 2)"
      ],
      "star": 1,
      "title": "Poor quality",
      "vine": false
    },
    {
      "author": "Frances T Daly",
      "content": "At first these water bottles kept water cold but for some unknown reason they fail to keep water cold for even 2 hours.  I put water with ice before physical therapy and within 2 hours ice is melted a…",
      "date": "2026-07-25",
      "purchased": true,
      "reviewId": "USR2AMQHVC49AIF3",
      "skus": [
        "Color: Dark Knight & Cotton Candy",
        "Size: 18 oz (Pack of 2)"
      ],
      "star": 1,
      "title": "Does not keep water cold.",
      "vine": false
    }
  ],
  "totalStoredReviewCount": 43,
  "parentAsin": null
}
```

##### `asin_review_list_extended` — 商品评论（扩展版）

- id: `sellersprite:asin_review_list_extended`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `asin_review_list_extended`）
- 说明: 查询更多评论，一次最多 500 条；筛选和排序方式与标准版相同。
- 单次调用计费: 按返回条数计费：每 20 条扣 1 次，不足 20 条按 20 条算（例如返回 452 条扣 23 次）。没有返回评论时不扣次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 按父体返回评论，说明同标准版：传入任意规格 ASIN，返回这款商品所有规格的评论，用 skus 区分规格。
  - 单次可能需要约 2 分钟。
  - 返回字段与标准版相同。
  - 需要服务端按规格筛选时，传 sku 匹配 skus。分页使用 offset 和 limit。
  - 广告

**MCP 请求字段（12）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `asin` | string | true | 父体或子体 ASIN；服务端归一到父体 | documentation | sellersprite-mcp-interface |
| `star` | integer[] | false | 精确星级过滤，可多选；不传不过滤；可选值：1、2、3、4、5；最少 1 项，最多 5 项 | documentation | sellersprite-mcp-interface |
| `hasMedia` | boolean | false | true=有图片或视频；false=无图片且无视频；不传不过滤 | documentation | sellersprite-mcp-interface |
| `sort` | string | false | 排序方式，默认 DATE_DESC；可选值：DATE_DESC、DATE_ASC、STAR_DESC、STAR_ASC、HELPFUL_DESC、HELPFUL_ASC | documentation | sellersprite-mcp-interface |
| `limit` | integer | false | 返回条数，默认 500，最大 500；常用于批量获取 TopN 评论；最小 1，最大 500 | documentation | sellersprite-mcp-interface |
| `purchased` | boolean | false | VP/实际购买过滤。true=只要已购买，false=只要未购买。不传不过滤。 | documentation | sellersprite-mcp-interface |
| `vine` | boolean | false | Vine 评论过滤。true=只要 Vine，false=排除 Vine。不传不过滤。 | documentation | sellersprite-mcp-interface |
| `dateFrom` | string | false | 评论日期下界，格式 yyyy-MM-dd，含当天。不传不过滤。 | documentation | sellersprite-mcp-interface |
| `dateTo` | string | false | 评论日期上界，格式 yyyy-MM-dd，含当天。不传不过滤。 | documentation | sellersprite-mcp-interface |
| `offset` | integer | false | 翻页起点，默认 0。与 limit 一起使用，下一页 offset 加上本次 limit。最大 5000。 | documentation | sellersprite-mcp-interface |
| `sku` | string | false | 最多 100 字符。对评论的 skus 做大小写不敏感的子串匹配，例如 Silver。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（24）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `coverageStartDate` | string / null | 未说明 | 本次返回评论中最早的评论日期 | documentation | sellersprite-mcp-interface |
| `returnedReviewCount` | integer | 未说明 | 本次实际返回评论数 | documentation | sellersprite-mcp-interface |
| `asin` | string | 未说明 | 输入 ASIN | documentation | sellersprite-mcp-interface |
| `collectionStatus` | string | 未说明 | 父体评论采集状态。NOT_COLLECTED=未采集；PARTIAL=部分采集；COMPLETE=采集完成；FETCHING=采集中；STALE=采集完成但覆盖日期落后超过30天；NO_REVIEWS=已采集但无评论；可选值：NOT_COLLECTED、PARTIAL、COMPLETE、FETCHING、STALE、NO_REVIEWS | documentation | sellersprite-mcp-interface |
| `reviews` | object[] | 未说明 | 评论列表，最多 500 条；最多 500 项 | documentation | sellersprite-mcp-interface |
| `reviews[].reviewId` | string | 未说明 | 评论唯一 ID；主题分类、引用和去重都必须保留该 ID | documentation | sellersprite-mcp-interface |
| `reviews[].date` | string | 未说明 | 评论日期，格式 yyyy-MM-dd | documentation | sellersprite-mcp-interface |
| `reviews[].star` | integer / null | 未说明 | 星级，1～5；解析失败或缺失时为 null | documentation | sellersprite-mcp-interface |
| `reviews[].title` | string | 未说明 | 评论标题 | documentation | sellersprite-mcp-interface |
| `reviews[].content` | string | 未说明 | 评论内容 | documentation | sellersprite-mcp-interface |
| `reviews[].author` | string | 未说明 | 评论人 | documentation | sellersprite-mcp-interface |
| `reviews[].purchased` | boolean | 未说明 | 是否已购买 | documentation | sellersprite-mcp-interface |
| `reviews[].vine` | boolean | 未说明 | 是否 Vine 评论 | documentation | sellersprite-mcp-interface |
| `reviews[].helpful` | integer | 未说明 | helpful 数 | documentation | sellersprite-mcp-interface |
| `reviews[].images` | string[] / null | 未说明 | 评论图片链接列表；无图片评论时为 null | documentation | sellersprite-mcp-interface |
| `reviews[].videos` | string[] / null | 未说明 | 评论视频链接列表；无视频评论时为 null | documentation | sellersprite-mcp-interface |
| `reviews[].skus` | string[] / null | 未说明 | 购买规格，如 Size: 8 Rolls；无规格时为 null | documentation | sellersprite-mcp-interface |
| `collectedAt` | string / null | 未说明 | 最近一次成功采集评论的时间；从未采集时为 null | documentation | sellersprite-mcp-interface |
| `retrievedAt` | string | 未说明 | 本次 MCP 检索时间；不是抓取完成时间 | documentation | sellersprite-mcp-interface |
| `marketplace` | string | 未说明 | 站点 | documentation | sellersprite-mcp-interface |
| `coverageEndDate` | string / null | 未说明 | 本次返回评论中最晚的评论日期 | documentation | sellersprite-mcp-interface |
| `totalStoredReviewCount` | integer / null | 未说明 | 库中当前已存的父体评论总数 | documentation | sellersprite-mcp-interface |
| `parentAsin` | string / null | 未说明 | 归一化后的父体 ASIN。父体无法解析时为 null。 | documentation | sellersprite-mcp-interface |
| `returnedSkuMatchedReviewCount` | integer / null | 未说明 | 指定 sku 时，本页返回的匹配评论数。未指定 sku 时为 null。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "asin_review_list_extended",
  "arguments": {
    "asin": "B07N7KFHVH",
    "marketplace": "US",
    "limit": 500,
    "sort": "DATE_DESC",
    "star": [
      4
    ]
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "asin": "B07N7KFHVH",
  "collectedAt": "2026-09-22 17:22:00",
  "collectionStatus": "STALE",
  "coverageEndDate": "2026-07-26",
  "coverageStartDate": "2020-12-24",
  "marketplace": "US",
  "retrievedAt": "2026-10-26 21:05:26",
  "returnedReviewCount": 62,
  "reviews": [
    {
      "author": "Ligia Roman",
      "content": "Es practico y bueno. Si cuesta un poco o debes hacer mucha fuerza para partir el ajo, pero cumple su funcion",
      "date": "2026-07-26",
      "purchased": true,
      "reviewId": "USRLDGYC6S97IBG",
      "skus": [
        "Color: Black"
      ],
      "star": 4,
      "title": "Bueno",
      "vine": false
    },
    {
      "author": "Barbara Bates",
      "content": "The garlic peeler works great. It’s so easy, just insert garlic into tube, press lightly and roll.  The dried skins come right off.  The garlic press is a bit disappointing to me, as it smashes the ga…",
      "date": "2026-07-21",
      "helpful": 1,
      "purchased": true,
      "reviewId": "USR3F98V3Q2KMZSX",
      "skus": [
        "Color: Black"
      ],
      "star": 4,
      "title": "Makes cooking with fresh garlic  much easier.",
      "vine": false
    }
  ],
  "totalStoredReviewCount": 452,
  "parentAsin": null
}
```

##### `ads_insights_lookup` — 竞品广告洞察

- id: `sellersprite:ads_insights_lookup`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `ads_insights_lookup`）
- 说明: 查询商品的商品推广（SP）广告活动和广告组，以及每个广告组在各周或各月是否出现、热度如何。
- 单次调用计费: 每次调用扣 1 次；翻页时每页单独计 1 次。 参数错误被拒绝时不扣次。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（2026-10-26 实测结果；数组只展示前几项，长文本已截断）
  - 传入父体或任一子体 ASIN，服务端会展开整款所有变体的广告；可用 variation 只看某个变体。
  - 时间窗口：传 months（1–12，默认 3）表示从当前往前回溯的月数；interval 可选 MONTH（默认）或 WEEK。
  - 返回的是可观测到的广告活动和广告组，不包含竞品的真实花费和后台完整结构。
  - 广告组较多时请翻页（每页最多 100 条），summary 中有广告组和广告活动总数。

**MCP 请求字段（15）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `marketplace` | string | true | 站点代码；可选值：AE、AU、BR、CA、DE、ES、FR、IN、IT、JP、MX、NL、PL、SA、SE、SG、TR、UK、US | documentation | sellersprite-mcp-interface |
| `asin` | string | true | 单个 ASIN；可传父体或任一子体，服务端会展开变体 | documentation | sellersprite-mcp-interface |
| `interval` | string | false | 统计粒度，缺省 MONTH；数据源当前暂不支持 DAY；可选值：WEEK、MONTH | documentation | sellersprite-mcp-interface |
| `months` | integer | false | 回溯月数，缺省 3；仅在未传 startDate/endDate 时生效；最小 1，最大 12 | documentation | sellersprite-mcp-interface |
| `campaignId` | string | false | 广告活动过滤 | documentation | sellersprite-mcp-interface |
| `adId` | string | false | 广告组过滤 | documentation | sellersprite-mcp-interface |
| `type` | string | false | 广告类型过滤 | documentation | sellersprite-mcp-interface |
| `variation` | string | false | 变体过滤 | documentation | sellersprite-mcp-interface |
| `startDate` | string | false | 自定义日期窗口起点（yyyy-MM-dd）；与 endDate 同时传入时日期优先生效，months 被忽略，实际窗口在响应无法回显时以本参数为准 | documentation | sellersprite-mcp-interface |
| `endDate` | string | false | 自定义日期窗口终点（yyyy-MM-dd） | documentation | sellersprite-mcp-interface |
| `combination` | boolean | false | 是否合并展示同一广告活动（按 campaignId 聚合），默认 false | documentation | sellersprite-mcp-interface |
| `desc` | boolean | false | 广告组排序开关，缺省 false | documentation | sellersprite-mcp-interface |
| `page` | object | false | 广告组分页窗口 | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | false | offset 起点，默认 0；最小 0，最大 3000 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | false | 每页条数，默认 100；最小 1，最大 100 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（30）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `asin` | string | 未说明 | 输入的单个 ASIN | documentation | sellersprite-mcp-interface |
| `summary` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `summary.adCount` | integer | 未说明 | 广告组总数 | documentation | sellersprite-mcp-interface |
| `summary.campaignCount` | integer | 未说明 | 广告活动总数 | documentation | sellersprite-mcp-interface |
| `campaigns` | object[] | 未说明 | 广告活动列表 | documentation | sellersprite-mcp-interface |
| `campaigns[].campaignId` | string | 未说明 | 广告活动 ID | documentation | sellersprite-mcp-interface |
| `campaigns[].type` | string | 未说明 | 广告类型 | documentation | sellersprite-mcp-interface |
| `page` | object | 未说明 |  | documentation | sellersprite-mcp-interface |
| `page.cursor` | integer | 未说明 | 当前 offset 起点 | documentation | sellersprite-mcp-interface |
| `page.size` | integer | 未说明 | 每页条数 | documentation | sellersprite-mcp-interface |
| `page.truncated` | boolean | 未说明 | 每次都会返回。为 true 表示结果因 maxTotalDepth 截断，不代表数据自然取完；为 false 表示未因深度上限截断 | documentation | sellersprite-mcp-interface |
| `page.hasMore` | boolean | 未说明 | 当前深度窗口内是否还存在合法的下一页；到达 maxTotalDepth 深度上限时为 false | documentation | sellersprite-mcp-interface |
| `page.nextCursor` | integer | 未说明 | 下一页起点；仅在 hasMore=true 时返回，hasMore=false 时省略 | documentation | sellersprite-mcp-interface |
| `marketplace` | string | 未说明 | 站点 | documentation | sellersprite-mcp-interface |
| `groups` | object[] | 未说明 | 当前页广告组列表 | documentation | sellersprite-mcp-interface |
| `groups[].adId` | string | 未说明 | 广告组 ID | documentation | sellersprite-mcp-interface |
| `groups[].campaignId` | string | 未说明 | 广告活动 ID | documentation | sellersprite-mcp-interface |
| `groups[].asin` | string | 未说明 | 关联 ASIN | documentation | sellersprite-mcp-interface |
| `groups[].asinImage` | string | 未说明 | ASIN 主图 | documentation | sellersprite-mcp-interface |
| `groups[].type` | string | 未说明 | 广告类型 | documentation | sellersprite-mcp-interface |
| `groups[].totalCount` | integer | 未说明 | 累计关键词数量 | documentation | sellersprite-mcp-interface |
| `groups[].startDate` | string | 未说明 | 最早抓取日期 | documentation | sellersprite-mcp-interface |
| `groups[].lastEffectiveDate` | string | 未说明 | 最近有效日期 | documentation | sellersprite-mcp-interface |
| `groups[].firstEffectiveDate` | string | 未说明 | 最早有效日期 | documentation | sellersprite-mcp-interface |
| `groups[].history` | object[] | 未说明 | 历史周期数据 | documentation | sellersprite-mcp-interface |
| `groups[].history[].endDate` | string | 未说明 | 周期结束日期 | documentation | sellersprite-mcp-interface |
| `groups[].history[].beginDate` | string | 未说明 | 周期开始日期 | documentation | sellersprite-mcp-interface |
| `groups[].history[].dateLabel` | string | 未说明 | 数据源日期标签 | documentation | sellersprite-mcp-interface |
| `groups[].history[].keywordsCount` | integer | 未说明 | 投放关键词数量 | documentation | sellersprite-mcp-interface |
| `interval` | string | 未说明 | 统计粒度 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "ads_insights_lookup",
  "arguments": {
    "marketplace": "US",
    "asin": "B00HEZ888K",
    "interval": "MONTH",
    "months": 3,
    "combination": true,
    "desc": true,
    "page": {
      "cursor": 0,
      "size": 50
    }
  }
}
```

**返回示例（2026-10-26 实测结果；数组只展示前几项，长文本已截断）**

```json
{
  "asin": "B00HEZ888K",
  "campaigns": [
    {
      "campaignId": "A047467130MBOQT6VPORI",
      "type": "SP"
    },
    {
      "campaignId": "A017693533LCZWY47B7ER",
      "type": "SP"
    }
  ],
  "groups": [
    {
      "adId": "A07039481TBP9TULOB35L",
      "asin": "B00HEZ888K",
      "asinImage": "https://m.media-amazon.com/images/I/21y6NxlnayL._AC_US200_.jpg",
      "campaignId": "A04847913PO3DDUAQY2UM",
      "firstEffectiveDate": "2025-12-31",
      "history": [
        {
          "beginDate": "2025-10-31",
          "endDate": "2025-11-30",
          "keywordsCount": 0
        },
        {
          "beginDate": "2025-11-30",
          "endDate": "2025-12-31",
          "keywordsCount": 16
        }
      ],
      "lastEffectiveDate": "2026-02-28",
      "startDate": "2025-12-31",
      "totalCount": 21,
      "type": "SP"
    },
    {
      "adId": "A0828394HMW4W4MG9XEE",
      "asin": "B00HEZ888K",
      "asinImage": "https://m.media-amazon.com/images/I/21y6NxlnayL._AC_US200_.jpg",
      "campaignId": "A089066434RDPH5WS5EDG",
      "firstEffectiveDate": "2025-12-31",
      "history": [
        {
          "beginDate": "2025-10-31",
          "endDate": "2025-11-30",
          "keywordsCount": 0
        },
        {
          "beginDate": "2025-11-30",
          "endDate": "2025-12-31",
          "keywordsCount": 4
        }
      ],
      "lastEffectiveDate": "2026-02-28",
      "startDate": "2025-12-31",
      "totalCount": 5,
      "type": "SP"
    }
  ],
  "interval": "MONTH",
  "marketplace": "US",
  "page": {
    "cursor": 0,
    "hasMore": false,
    "size": 50,
    "truncated": false
  },
  "summary": {
    "adCount": 9,
    "campaignCount": 9
  }
}
```

##### `quota_remaining` — 查询剩余额度

- id: `sellersprite:quota_remaining`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `quota_remaining`）
- 说明: 查询当前密钥可用的调用次数。子密钥的可用次数取主账号余额和子密钥可用限额中的较小值。
- 单次调用计费: 查询免费。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 无需业务参数。arguments 传空对象 {}。
  - 返回（结构示意）

**MCP 请求字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|

**MCP 响应字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `remainingUnits` | integer | 未说明 | 当前密钥还可使用的次数。 | documentation | sellersprite-mcp-interface |
| `limitedByMainBalance` | boolean | 未说明 | 子密钥受主账号余额限制时为 true。 | documentation | sellersprite-mcp-interface |
| `note` | string | 未说明 | 可展示给用户的额度说明。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "quota_remaining",
  "arguments": {}
}
```

**返回示例（结构示意）**

```json
{
  "remainingUnits": 120,
  "limitedByMainBalance": false,
  "note": "当前密钥还有 120 次可用。"
}
```

##### `external_search` — 查找外部数据能力

- id: `sellersprite:external_search`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `external_search`）
- 说明: 从当前可用目录搜索实时 Amazon 数据和社媒能力。传入 results[].id 可继续查定义和调用。
- 单次调用计费: 目录查询免费。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（结构示意）

**MCP 请求字段（4）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `query` | string | false | 支持空格分隔多词，按 AND 匹配。省略时无需关键词。 | documentation | sellersprite-mcp-interface |
| `channel` | string | false | 按渠道过滤，例如 pangolin。 | documentation | sellersprite-mcp-interface |
| `category` | string | false | 按分类过滤，例如 amazon-realtime。 | documentation | sellersprite-mcp-interface |
| `limit` | integer | false | 返回条数，默认 8，范围 1～20。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（12）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `results` | object[] | 未说明 | 按能力 ID 排序的搜索结果。 | documentation | sellersprite-mcp-interface |
| `results[].id` | string / null | 未说明 | 能力 ID。 | documentation | sellersprite-mcp-interface |
| `results[].channel` | string / null | 未说明 | 渠道。 | documentation | sellersprite-mcp-interface |
| `results[].category` | string / null | 未说明 | 分类。 | documentation | sellersprite-mcp-interface |
| `results[].title` | string / null | 未说明 | 标题。 | documentation | sellersprite-mcp-interface |
| `results[].summary` | string / null | 未说明 | 能力摘要。 | documentation | sellersprite-mcp-interface |
| `results[].requiredParams` | string[] | 未说明 | 必填参数名。 | documentation | sellersprite-mcp-interface |
| `totalMatched` | integer / null | 未说明 | 匹配总数。 | documentation | sellersprite-mcp-interface |
| `truncated` | boolean / null | 未说明 | 结果是否因 limit 截断。 | documentation | sellersprite-mcp-interface |
| `channels` | string[] | 未说明 | 当前目录渠道集合。 | documentation | sellersprite-mcp-interface |
| `categories` | string[] | 未说明 | 当前目录分类集合。 | documentation | sellersprite-mcp-interface |
| `hint` | string / null | 未说明 | 后续操作提示。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "external_search",
  "arguments": {
    "query": "live.asin.detail",
    "category": "amazon-realtime",
    "limit": 1
  }
}
```

**返回示例（结构示意）**

```json
{
  "results": [
    {
      "id": "live.asin.detail",
      "channel": "pangolin",
      "category": "amazon-realtime",
      "title": "Live ASIN Detail",
      "summary": "实时商品详情。",
      "requiredParams": [
        "marketplace",
        "asin"
      ]
    }
  ],
  "totalMatched": 1,
  "truncated": false,
  "channels": [
    "pangolin"
  ],
  "categories": [
    "amazon-realtime"
  ],
  "hint": "用 id 查看能力定义。"
}
```

##### `external_detail` — 查看外部能力定义

- id: `sellersprite:external_detail`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `external_detail`）
- 说明: 使用 external_search 返回的能力 ID，读取该能力当前的入参和出参 Schema。
- 单次调用计费: 定义查询免费。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 返回（结构示意）

**MCP 请求字段（1）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `id` | string | true | 搜索结果中的能力 ID，原样传入。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（7）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `id` | string / null | 未说明 | 能力 ID。 | documentation | sellersprite-mcp-interface |
| `channel` | string / null | 未说明 | 渠道。 | documentation | sellersprite-mcp-interface |
| `category` | string / null | 未说明 | 分类。 | documentation | sellersprite-mcp-interface |
| `title` | string / null | 未说明 | 标题。 | documentation | sellersprite-mcp-interface |
| `description` | string / null | 未说明 | 能力说明。 | documentation | sellersprite-mcp-interface |
| `inputSchema` | object / null | 未说明 | 能力入参 JSON Schema。 | documentation | sellersprite-mcp-interface |
| `outputSchema` | object / null | 未说明 | 能力出参 JSON Schema。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "external_detail",
  "arguments": {
    "id": "live.asin.detail"
  }
}
```

**返回示例（结构示意）**

```json
{
  "id": "live.asin.detail",
  "channel": "pangolin",
  "category": "amazon-realtime",
  "title": "Live ASIN Detail",
  "description": "实时抓取 Amazon 商品详情页（页面此刻展示的价格/评分/库存/卖家等），响应约 5~30 秒。适合核对当前页面实时状态；历史价格趋势与批量库表详情请用 asin_detail / keepa_trend。",
  "outputSchema": {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "type": "object",
    "required": [
      "detail",
      "meta"
    ],
    "properties": {
      "detail": {
        "description": "详情页实时数据；目标不存在或未解析到时为 null",
        "additionalProperties": false,
        "type": [
          "object",
          "null"
        ],
        "properties": {
          "asin": {
            "description": "ASIN",
            "type": [
              "string",
              "null"
            ]
          },
          "parentAsin": {
            "description": "父 ASIN",
            "type": [
              "string",
              "null"
            ]
          },
          "title": {
            "description": "标题原文",
            "type": [
              "string",
              "null"
            ]
          },
          "itemName": {
            "description": "商品名称",
            "type": [
              "string",
              "null"
            ]
          },
          "itemHighlights": {
            "description": "副标题/亮点",
            "type": [
              "string",
              "null"
            ]
          },
          "image": {
            "description": "主图链接",
            "type": [
              "string",
              "null"
            ]
          },
          "price": {
            "description": "当前价格原文",
            "type": [
              "string",
              "null"
            ]
          },
          "strikethroughPrice": {
            "description": "划线价",
            "type": [
              "string",
              "null"
            ]
          },
          "star": {
            "description": "评分原文",
            "type": [
              "string",
              "null"
            ]
          },
          "rating": {
            "description": "评分数原文",
            "type": [
              "string",
              "null"
            ]
          },
          "badge": {
            "description": "徽章",
            "type": [
              "string",
              "null"
            ]
          },
          "acBadge": {
            "description": "是否 AC 标识",
            "type": [
              "boolean",
              "null"
            ]
          },
          "brand": {
            "description": "品牌",
            "type": [
              "string",
              "null"
            ]
          },
          "sellerName": {
            "description": "卖家名称",
            "type": [
              "string",
              "null"
            ]
          },
          "availability": {
            "description": "库存/可售状态",
            "type": [
              "string",
              "null"
            ]
          },
          "categoryName": {
            "description": "类目名称",
            "type": [
              "string",
              "null"
            ]
          },
          "bulletPoints": {
            "description": "五点描述原文",
            "type": [
              "string",
              "null"
            ]
          },
          "productDimensions": {
            "description": "商品尺寸原文",
            "type": [
              "string",
              "null"
            ]
          },
          "dateFirstAvailable": {
            "description": "上架日期",
            "type": [
              "string",
              "null"
            ]
          }
        }
      },
      "meta": {
        "description": "数据来源标识：dataSource=供应商，dataType=realtime 表示实时抓取页面数据（区别于周期库表数据），fetchedAt 为抓取完成时间。",
        "additionalProperties": false,
        "type": "object",
        "properties": {
          "dataSource": {
            "description": "数据供应商：pangolin / tikhub",
            "type": [
              "string",
              "null"
            ]
          },
          "fetchedAt": {
            "description": "抓取完成时间，UTC ISO-8601",
            "type": [
              "string",
              "null"
            ]
          },
          "site": {
            "description": "Amazon 站点（如 amz_us）；社媒数据为 null",
            "type": [
              "string",
              "null"
            ]
          },
          "dataType": {
            "description": "realtime=实时抓取",
            "type": [
              "string",
              "null"
            ]
          }
        }
      }
    },
    "additionalProperties": false
  },
  "inputSchema": {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "type": "object",
    "description": "实时抓取 Amazon 商品详情页（页面此刻展示的价格/评分/库存/卖家等），响应约 5~30 秒。适合核对当前页面实时状态；历史价格趋势与批量库表详情请用 asin_detail / keepa_trend。 按单个 ASIN 获取详情页实时数据 optional 字段未指定时省略，由服务端承担默认值。",
    "required": [
      "marketplace",
      "asin"
    ],
    "additionalProperties": false,
    "properties": {
      "marketplace": {
        "type": "string",
        "description": "站点代码。",
        "enum": [
          "AE",
          "AU",
          "BR",
          "CA",
          "DE",
          "ES",
          "FR",
          "IT",
          "JP",
          "MX",
          "UK",
          "US"
        ]
      },
      "asin": {
        "type": "string",
        "description": "商品 ASIN。",
        "pattern": "^B[0-9A-Z]{9}$"
      }
    }
  }
}
```

##### `external.call` — 调用外部数据能力

- id: `sellersprite:external.call`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://mcp.sellersprite.com/v2/mcp`（MCP `tools/call`，`params.name` = `external.call`）
- 说明: 先查目标能力的定义，再用该能力 ID 和对应的参数发起调用。例如调用实时商品详情时，使用 live.asin.detail。
- 单次调用计费: 按目标能力计费。
- 计费核对: V2 计费：多数业务工具成功调用扣 1 次（上限内条数与次数无关）；翻页每页单独计 1 次；评论工具按返回条数每 20 条扣 1 次，不足 20 条按 20 条算；参数错误被拒绝、空结果不扣次；includeFields 裁剪不影响扣次；quota_remaining、external_search、external_detail 免费，external.call 按目标能力计费。返回 billing.chargedUnits / remainingUnits / requestId 供核对。依据官方接口说明（页面标注 2026-12-20），未执行调用。
- 计费来源: [sellersprite-mcp-interface](https://www.sellersprite.com/cn/v3/knowledge/feature/mcp-interface-description)
- 来源: `sellersprite-mcp-interface`
- 监控建议: 仅文档参考；未配置调用或排程。
- 缺口/不确定性:
  - 字段取自卖家精灵官方 MCP 接口说明（V2，页面标注 2026-12-20）的请求参数表与返回字段表，不是 MCP tools/list 的机器可读 JSON Schema；未调用 tools/list 或 tools/call 核对。
  - 业务返回随目标能力而定。下表为实时商品详情示例，完整字段以 external_detail 返回的 outputSchema 为准。
  - 返回（结构示意）

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `id` | string | true | 搜索结果中的能力 ID，原样传入。 | documentation | sellersprite-mcp-interface |
| `arguments` | object | true | 按 external_detail 返回的 inputSchema 填写。无需参数时传空对象。 | documentation | sellersprite-mcp-interface |

**MCP 响应字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| `detail` | object / null | 未说明 | 实时商品详情示例的业务字段。 | documentation | sellersprite-mcp-interface |
| `meta` | object | 未说明 | 实时商品详情示例的数据源元信息。 | documentation | sellersprite-mcp-interface |

**MCP 请求示例（tools/call params）**

```json
{
  "name": "external.call",
  "arguments": {
    "id": "live.asin.detail",
    "arguments": {
      "marketplace": "US",
      "asin": "B0725GYNG6"
    }
  }
}
```

**返回示例（结构示意）**

```json
{
  "detail": {
    "asin": "B0725GYNG6",
    "title": "示例商品",
    "price": "$13.59"
  },
  "meta": {
    "dataSource": "pangolin",
    "dataType": "realtime",
    "fetchedAt": "2026-10-15T08:00:00Z",
    "site": "amz_us"
  }
}
```

### Sorftime

##### `similar_product_feature` — 相似产品特征

- id: `sorftime-legacy:similar_product_feature`
- 说明: 查询亚马逊平台上类目产品的特点，分析同类热销产品的共有特征。
- 单次调用计费: 每次调用消耗：5（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| product_name | String | true | 要查询的子类目名称（如 power bank、air fryer）。 | documentation | sorftime-official-products |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |

**MCP 响应字段（10）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| sample_stats | 未说明 | 未说明 | 描述统计样本的文本（如 "top 11 products by sales"）。 | documentation | sorftime-official-products |
| analysis_results | 未说明 | 未说明 | 商品特征分析结果数组。 | documentation | sorftime-official-products |
| analysis_results.product_feature | 未说明 | 未说明 | 商品特征名称。 | documentation | sorftime-official-products |
| analysis_results.product_count_share | 未说明 | 未说明 | 具备该特征商品的数量占比。 | documentation | sorftime-official-products |
| analysis_results.monthly_sales_share | 未说明 | 未说明 | 具备该特征商品的月销量占比。 | documentation | sorftime-official-products |
| analysis_results.feature_description | 未说明 | 未说明 | 特征描述文本。 | documentation | sorftime-official-products |
| analysis_results[].product_feature | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| analysis_results[].product_count_share | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| analysis_results[].monthly_sales_share | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| analysis_results[].feature_description | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "sample_stats": "Statistics sample: top 11 products by sales.",
  "analysis_results": [
    {
      "product_feature": "High-capacity battery (10000mAh and above)",
      "product_count_share": "Accounted for 100%",
      "monthly_sales_share": "Accounted for 78.45%",
      "feature_description": "Provides high-capacity power storage to charge multiple devices multiple times, ensuring long-lasting backup for daily use and travel."
    }
  ]
}
```

##### `product_detail` — 产品详情

- id: `sorftime-legacy:product_detail`
- 说明: 查询亚马逊产品（ASIN）的基础画像字段，包含产品标识、标题、副标题、品牌、价格、评分、销量、卖家、类目、上架时间等核心信息。不含趋势数据，不含主图/描述等素材字段。一次调用返回适量数据，适合 AI agent 判断产品基本情况。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | String | true | 产品 ASIN。示例：B0CVM8TXHP | documentation | sorftime-official-products |
| amz_site | String | false | 亚马逊商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |

**MCP 响应字段（38）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | 未说明 | 未说明 | 产品 ASIN。 | documentation | sorftime-official-products |
| parent_asin | 未说明 | 未说明 | 父 ASIN；若无变体父体则为 null。 | documentation | sorftime-official-products |
| title | 未说明 | 未说明 | 产品标题。 | documentation | sorftime-official-products |
| sub_title | 未说明 | 未说明 | 产品副标题；不存在时为 null。 | documentation | sorftime-official-products |
| brand | 未说明 | 未说明 | 品牌名称。 | documentation | sorftime-official-products |
| store_name | 未说明 | 未说明 | 品牌店铺名称。 | documentation | sorftime-official-products |
| seller_name | 未说明 | 未说明 | Buybox 卖家名称，非品牌店铺名称。 | documentation | sorftime-official-products |
| seller_id | 未说明 | 未说明 | Buybox 卖家 ID，可用于 shop_request 查询店铺详情。 | documentation | sorftime-official-products |
| category | 未说明 | 未说明 | 一级类目对象 {name, node_id}。 | documentation | sorftime-official-products |
| sub_category | 未说明 | 未说明 | 子类目对象 {name, node_id, rank}。 | documentation | sorftime-official-products |
| online_date | 未说明 | 未说明 | 产品上架日期，格式 yyyy-MM-dd。 | documentation | sorftime-official-products |
| listing_date | 未说明 | 未说明 | 亚马逊 listing 日期，与 Sorftime 采集日期不同，格式 yyyy-MM-dd。 | documentation | sorftime-official-products |
| days_on_shelf | 未说明 | 未说明 | 产品上架天数。 | documentation | sorftime-official-products |
| price | 未说明 | 未说明 | 扣除优惠券后的当前售价。 | documentation | sorftime-official-products |
| list_price | 未说明 | 未说明 | 原始标价（划线价）。 | documentation | sorftime-official-products |
| coupon | 未说明 | 未说明 | 优惠券折扣金额。正值 = 金额（当地货币），负值 = 百分比折扣。 | documentation | sorftime-official-products |
| star_rating | 未说明 | 未说明 | 产品星级，范围 0~5。 | documentation | sorftime-official-products |
| review_count | 未说明 | 未说明 | 总评论数。 | documentation | sorftime-official-products |
| a_plus | 未说明 | 未说明 | 产品是否有 A+ 内容。 | documentation | sorftime-official-products |
| has_video | 未说明 | 未说明 | 产品是否有主图视频。 | documentation | sorftime-official-products |
| has_brand_store | 未说明 | 未说明 | 品牌是否有品牌店铺。 | documentation | sorftime-official-products |
| monthly_sales_volume | 未说明 | 未说明 | 预估月销量。 | documentation | sorftime-official-products |
| monthly_sales_amount | 未说明 | 未说明 | 预估月销售额。 | documentation | sorftime-official-products |
| yearly_sales_volume | 未说明 | 未说明 | 预估年销量。 | documentation | sorftime-official-products |
| is_fba | 未说明 | 未说明 | Buybox 卖家是否使用 FBA。 | documentation | sorftime-official-products |
| fba_fee | 未说明 | 未说明 | FBA 履约费。 | documentation | sorftime-official-products |
| ship_cost | 未说明 | 未说明 | FBM 配送成本。 | documentation | sorftime-official-products |
| ships_from | 未说明 | 未说明 | 发货方名称。 | documentation | sorftime-official-products |
| platform_fee | 未说明 | 未说明 | 亚马逊平台佣金。 | documentation | sorftime-official-products |
| profit | 未说明 | 未说明 | 预估产品毛利润。 | documentation | sorftime-official-products |
| profit_rate | 未说明 | 未说明 | 毛利率（%）。 | documentation | sorftime-official-products |
| seller_country | 未说明 | 未说明 | Buybox 卖家国家/地区二字码，如 CN/US；亚马逊自营为 null。 | documentation | sorftime-official-products |
| seller_count | 未说明 | 未说明 | 该 listing 的总卖家数。 | documentation | sorftime-official-products |
| variation_count | 未说明 | 未说明 | 子变体数量。 | documentation | sorftime-official-products |
| extra_savings | 未说明 | 未说明 | 相关促销信息数组；无促销时为空数组。 | documentation | sorftime-official-products |
| peak_season | 未说明 | 未说明 | 旺季月份，如 "11月"；无明显旺季时为 null。 | documentation | sorftime-official-products |
| package_size_cm | 未说明 | 未说明 | 包装尺寸 长*宽*高（cm）。 | documentation | sorftime-official-products |
| weight_g | 未说明 | 未说明 | 重量（g）。 | documentation | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "asin": "B0F8HXYD46",
  "parent_asin": "B0HCZTQM1D",
  "title": "Anker Nano Magnetic Power Bank, 5,000mAh Qi2-Certified 15W Portable Charger ",
  "sub_title": "Ultra-Slim Travel Essentials: 0.34 in, Qi2 15W MagSafe-Compatible Battery Pack for iPhone 18 Pro Max/17 /16 Series and More",
  "brand": "Anker",
  "store_name": "Anker",
  "seller_name": "AnkerDirect",
  "seller_id": "A294P4X9EWVXLJ",
  "category": ["Cell Phones & Accessories", "wireless"],
  "sub_category": [["Portable Power Banks", "7073960011", "8", "20261011"]],
  "online_date": "2025-07-25",
  "listing_date": "2025-05-13",
  "days_on_shelf": 443,
  "price": 54.99,
  "list_price": 59.99,
  "coupon": 0.0,
  "star_rating": 4.2,
  "review_count": 4414,
  "a_plus": true,
  "has_video": true,
  "has_brand_store": true,
  "monthly_sales_volume": 15865,
  "monthly_sales_amount": 872416.35,
  "yearly_sales_volume": 220995,
  "is_fba": true,
  "fba_fee": 3.54,
  "ship_cost": 0.0,
  "ships_from": "Amazon",
  "platform_fee": 8.25,
  "profit": 43.2,
  "profit_rate": 78.56,
  "seller_country": "US",
  "seller_count": 4,
  "variation_count": 6,
  "extra_savings": [],
  "peak_season": "均衡",

  "package_size_cm": "14.50*10.31*2.31",
  "weight_g": 236.0

}
```

##### `product_variations` — 产品变体查询

- id: `sorftime-legacy:product_variations`
- 说明: 查询亚马逊电商平台产品的子体明细。
- 单次调用计费: 每次调用消耗：2（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | String | true | 商品 ASIN，仅支持单 ASIN 查询。 | documentation | sorftime-official-products |
| page | String | true | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-products |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |

**MCP 响应字段（11）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | 未说明 | 未说明 | 子变体 ASIN。 | documentation | sorftime-official-products |
| property | 未说明 | 未说明 | 变体属性字符串，以英文逗号分隔的多组 key:value 对（例如 "Color:All the Berries,Size:16 Ounces"）；含子变体的颜色、尺寸、规格等属性。 | documentation | sorftime-official-products |
| sales_amount | 未说明 | 未说明 | 子体销量。取该子体在亚马逊前台近15天内最近一次被抓取到的页面公布销量；若超过15天未抓取到更新，则返回-1，不表示此期间无销量。 | documentation | sorftime-official-products |
| item_index | 未说明 | 未说明 | 子变体的位置序号（数字，从 1 开始），用于参考；该序号并非绝对排序，仅可作为大致的相对顺序参考。 | documentation | sorftime-official-products |
| item_total | 未说明 | 未说明 | ASIN 下的子变体总数（数字），用于了解该父 ASIN 一共有多少个子变体。 | documentation | sorftime-official-products |
| [].asin | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].aproperty | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].sales_amount | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].item_index | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].item_total | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].property | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
[
  {
    "asin": "B0CB1FW5FC",
    "aproperty": "Color:All the Berries,Size:16 Ounces",
    "sales_amount": -1,
    "item_index": 1,
    "item_total": 100
  },
  {
    "asin": "B0FW34MF6F",
    "property": "Color:Black,Size:8 Ounces",
    "sales_amount": 1280,
    "item_index": 2,
    "item_total": 100
  }
]
```

##### `product_trend` — 产品历史趋势

- id: `sorftime-legacy:product_trend`
- 说明: 查询亚马逊产品（ASIN）历史趋势数据，通过 type 选择趋势维度：销量、销售额、价格、原价、大类排名、小类 BSR 排名、评论数、星级、ASIN 级月销量。返回扁平键值数组。供 AI agent 分析产品销量曲线、价格波动、排名变化与评论积累节奏。（查小类 BSR 排名趋势，调用消耗 10，其余趋势类型消耗 5）
- 单次调用计费: 每次调用消耗：小类 BSR 排名趋势（BsrRank）10，其余趋势类型 5（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | String | true | 产品 ASIN。示例：B0CVM8TXHP | documentation | sorftime-official-products |
| amz_site | String | false | 亚马逊商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |
| type | String | false | 趋势维度，默认 SalesVolume。枚举：SalesVolume=月销量趋势；SalesAmount=月销售额趋势；Price=价格趋势；ListPrice=原价趋势；Rank=大类月排名趋势；BsrRank=小类 BSR 日排名趋势；ReviewCount=评论数趋势；Star=星级趋势；AsinSalesVolume=ASIN 级月销量（仅当前 ASIN 自身，区分独立子体）；DailySalesVolume=日销量趋势。 | documentation | sorftime-official-products |

**MCP 响应字段（5）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | 未说明 | 未说明 | 产品 ASIN。 | documentation | sorftime-official-products |
| type | 未说明 | 未说明 | 实际查询的趋势维度，用于追溯。 | documentation | sorftime-official-products |
| data | 未说明 | 未说明 | 趋势数据数组。月度维度为扁平键值数组，偶数下标 = 月份 yyyyMM，奇数下标 = 数值。BsrRank 维度为按子类目分组的结构化对象数组，每个对象包含 node_id、name、rank 数组 [{date,value}]。Price / ListPrice / SalesAmount 的数值单位为 USD（主货币单位，非美分）。值 -1 表示该周期无数据/无排名。 | documentation | sorftime-official-products |
| data[].NodeId | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| data[].Rank | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
[
  "{\r\n  \"asin\": \"B0F8HXYD46\",\r\n  \"type\": \"SalesVolume\",\r\n  \"data\": [20260925, 16067, 20260926, 16005, 20260927, 15908, 20260928, 15782, 20260929, 15659, 20260930, 15505, 20261001, 15346, 20261002, 15240, 20261003, 14963, 20261004, 15115, 20261005, 15022, 20261006, 14934, 20261007, 14821, 20261008, 15002, 20261009, 15701]\r\n}",
  "{\r\n\"asin\": \"B0F8HXYD46\",\r\n\"type\": \"BsrRank\",\r\n\"data\": [\r\n{\r\n\"NodeId\": \"7073960011\",\r\n\"Rank\": [20260925, 14.0, 20260926, 16.0, 20260927, 16.0, \"...\", \"...\"]\r\n}\r\n]\r\n}"
]
```

##### `product_reviews` — 产品评论

- id: `sorftime-legacy:product_reviews`
- 说明: 查询亚马逊平台产品近一年收录的用户评论，最多返回 100 条。 温馨提示：由于平台访问限制，收录的评论数可能与实时页面略有差异，实际评论数量请以产品页面实时展示为准。如需获取更多评论数据，可通过 Sorftime-API/CLI 的实时采集评论功能获取。
- 单次调用计费: 每次调用消耗：5（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | String | true | 商品 ASIN。 | documentation | sorftime-official-products |
| review_type | String | false | 评论情感类型。允许值：Both、Positive、Negative；默认 Both。 | documentation | sorftime-official-products |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |

**MCP 响应字段（5）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| variant_attribute | 未说明 | 未说明 | 被评论子 ASIN 的变体属性（如 Color=Red）。 | documentation | sorftime-official-products |
| review_date | 未说明 | 未说明 | 评论日期，格式 yyyyMMdd。 | documentation | sorftime-official-products |
| star_rating | 未说明 | 未说明 | 星级（1.0 ~ 5.0）。 | documentation | sorftime-official-products |
| title | 未说明 | 未说明 | 评论标题。 | documentation | sorftime-official-products |
| content | 未说明 | 未说明 | 评论内容。 | documentation | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "variant_attribute": "Color=Black",
  "review_date": "20260711",
  "star_rating": 5.0,
  "title": "Perfect!!",
  "content": "Very nice material and doesn\'t heat up. I\'ve used it with androids, iPhones and even a laptop!"
}
```

##### `potential_product` — 潜力产品搜索

- id: `sorftime-legacy:potential_product`
- 说明: 搜索亚马逊电商平台上的潜力产品。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（8）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| search_name | String | false | 可选：按此名称搜索相关产品。 | documentation | sorftime-official-products |
| price_min | Number | false | 可选：筛选售价大于等于该值的产品。 | documentation | sorftime-official-products |
| price_max | Number | false | 可选：筛选售价小于等于该值的产品。 | documentation | sorftime-official-products |
| month_sales_volume_min | Number | false | 可选：筛选月销量大于等于该值的产品。 | documentation | sorftime-official-products |
| month_sales_volume_max | Number | false | 可选：筛选月销量小于等于该值的产品。 | documentation | sorftime-official-products |
| delivery_type | String | false | 可选：按履约方式筛选产品。允许值：Both、FBM、FBA；默认 Both。 | documentation | sorftime-official-products |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-products |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE。 | documentation | sorftime-official-products |

**MCP 响应字段（21）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | 未说明 | 未说明 | 商品 ASIN。 | documentation | sorftime-official-products |
| main_image | 未说明 | 未说明 | 主图 URL。 | documentation | sorftime-official-products |
| title | 未说明 | 未说明 | 商品标题。 | documentation | sorftime-official-products |
| brand | 未说明 | 未说明 | 品牌。 | documentation | sorftime-official-products |
| price | 未说明 | 未说明 | 历史时点的售价（USD）；无值时为 0.0。 | documentation | sorftime-official-products |
| monthly_sales_amount | 未说明 | 未说明 | 月销售额（USD）。 | documentation | sorftime-official-products |
| monthly_sales_volume | 未说明 | 未说明 | 月销量（件）。 | documentation | sorftime-official-products |
| star_rating | 未说明 | 未说明 | 星级（满分 5）。 | documentation | sorftime-official-products |
| review_count | 未说明 | 未说明 | 评论数。 | documentation | sorftime-official-products |
| delivery_type | 未说明 | 未说明 | 履约方式（FBA/FBM）。 | documentation | sorftime-official-products |
| online_date | 未说明 | 未说明 | 上架日期（yyyy-MM-dd）。 | documentation | sorftime-official-products |
| package_size | 未说明 | 未说明 | 包装尺寸等级编号。 | documentation | sorftime-official-products |
| weight | 未说明 | 未说明 | 重量（lb）。 | documentation | sorftime-official-products |
| fba_fee | 未说明 | 未说明 | FBA 费用（USD）。 | documentation | sorftime-official-products |
| fbm_delivery_fee | 未说明 | 未说明 | FBM 配送费（USD）。 | documentation | sorftime-official-products |
| top_category | 未说明 | 未说明 | 一级类目及其排名。 | documentation | sorftime-official-products |
| subcategory | 未说明 | 未说明 | 子类目及其销量排名。 | documentation | sorftime-official-products |
| potential_index | 未说明 | 未说明 | Sorftime 定义的潜力指数（越高表示潜力越大；返回浮点数，例如 13.12）。 | documentation | sorftime-official-products |
| seller_country | 未说明 | 未说明 | 卖家所在国家/地区（如 "中国"）。 | documentation | sorftime-official-products |
| a_plus | 未说明 | 未说明 | 是否包含 A+ 内容。 | documentation | sorftime-official-products |
| parent_asin | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "asin": "B0GD84LCGF",
  "parent_asin": "B0H1X5S5MC",
  "main_image": "https://m.media-amazon.com/images/I/418siWjFHgL.jpg",
  "title": "0.29' Ultra Slim 5000mAh for Magsafe Power Bank Mini 22.5W USB C Fast Charging Magnetic Battery Pack...",
  "brand": "Coolezx",
  "price": 23.96,
  "monthly_sales_amount": 9368.36,
  "monthly_sales_volume": 391,
  "star_rating": 4.0,
  "review_count": 64,
  "delivery_type": "FBA",
  "potential_index": 13.12,
  "online_date": "2026-05-20",
  "package_size": 1,
  "weight": 0.33,
  "fba_fee": 3.45,
  "top_category": "Cell Phones & Accessories (Rank: 4196)",
  "subcategory": "Portable Power Banks (Rank: 296)
",
  "seller_country": "中国",
  "a_plus": false
}
```

##### `product_search` — 选产品（实时）

- id: `sorftime-legacy:product_search`
- 说明: 亚马逊产品多维度筛选。支持按同类产品（ASIN）、类目、品牌、卖家、ABA 关键词、属性词、旺季月份、发货方式、价格区间、月销量区间、上架时间区间、星级、评论数、小类排名、变体数、大类排名等条件组合筛选。每页 20 条，返回 26 字段产品对象，适用于精准选品、竞品对标与批量产品分析。
- 单次调用计费: 每次调用消耗：2（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（27）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| amz_site | String | false | 亚马逊商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |
| asin | String | false | 基于 ASIN 查询相似产品（注意：并非只查该 ASIN，若需精确获取该商品请调用 product_detail）。示例：B0CVM8TXHP | documentation | sorftime-official-products |
| attribute_name | String | false | 搜索产品标题或属性中包含指定词的产品（匹配标题或产品属性中含目标词的商品）。示例：10000mAh | documentation | sorftime-official-products |
| brand | String | false | 按品牌搜索热销产品。示例：Anker | documentation | sorftime-official-products |
| category_rank_range_max | Integer | false | 大类排名最大值筛选（实际排名，排名 #100 = 值 100）。示例：100 | documentation | sorftime-official-products |
| category_rank_range_min | Integer | false | 大类排名最小值筛选（实际排名，排名 #1 = 值 1）。示例：1 | documentation | sorftime-official-products |
| comment_count_range_max | Integer | false | 评论数最大值筛选。示例：500 | documentation | sorftime-official-products |
| comment_count_range_min | Integer | false | 评论数最小值筛选。示例：50 | documentation | sorftime-official-products |
| keyword | String | false | 按 ABA 关键词搜索热销产品（目前仅支持 ABA 关键词）。示例：Power Bank | documentation | sorftime-official-products |
| month_sale_volume_range_max | Integer | false | 月销量最大值筛选（val <= 设定值）。示例：1000 | documentation | sorftime-official-products |
| month_sale_volume_range_min | Integer | false | 月销量最小值筛选（val >= 设定值）。示例：500 | documentation | sorftime-official-products |
| node_id | String | false | 基于类目查询（不限于子类目）。示例：3743561 | documentation | sorftime-official-products |
| online_date_range_max | String | false | 产品上架日期上限。日期格式：yyyy-MM-dd。示例：2026-01-01 | documentation | sorftime-official-products |
| online_date_range_min | String | false | 产品上架日期下限。日期格式：yyyy-MM-dd。示例：2025-01-01 | documentation | sorftime-official-products |
| page | Integer | false | 分页查询，每页 20 条，默认值 1（分页从 1 开始，非 0）。 | documentation | sorftime-official-products |
| peak_selling_season | String | false | 筛选季节性产品，仅返回旺季包含指定月份的产品。多个月份用逗号分隔。示例：2,3,4 | documentation | sorftime-official-products |
| price_range_max | Number | false | 售价最大值筛选（val <= 设定值）。示例：50.00 | documentation | sorftime-official-products |
| price_range_min | Number | false | 售价最小值筛选（val >= 设定值）。示例：20.00 | documentation | sorftime-official-products |
| seller_id | String | false | 按卖家 SellerId 搜索热销产品。示例：A294P4X9EWVXLJ | documentation | sorftime-official-products |
| seller_name | String | false | 按卖家名称搜索热销产品。示例：AnkerDirect | documentation | sorftime-official-products |
| shipping_type | String | false | 按履约方式筛选产品。示例：FBA | documentation | sorftime-official-products |
| star_range_max | Number | false | 星级最大值筛选。示例：4.8 | documentation | sorftime-official-products |
| star_range_min | Number | false | 星级最小值筛选。示例：4.0 | documentation | sorftime-official-products |
| sub_category_rank_range_max | Integer | false | 子类目排名最大值筛选（实际排名，排名 #100 = 值 100）。示例：100 | documentation | sorftime-official-products |
| sub_category_rank_range_min | Integer | false | 子类目排名最小值筛选（实际排名，排名 #1 = 值 1）。示例：1 | documentation | sorftime-official-products |
| variation_count_range_max | Integer | false | 变体数最大值筛选。示例：10 | documentation | sorftime-official-products |
| variation_count_range_min | Integer | false | 变体数最小值筛选。示例：1 | documentation | sorftime-official-products |

**MCP 响应字段（27）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| page | 未说明 | 未说明 | 当前页码。 | documentation | sorftime-official-products |
| page_count | 未说明 | 未说明 | 总页数。 | documentation | sorftime-official-products |
| asin | 未说明 | 未说明 | 产品 ASIN。 | documentation | sorftime-official-products |
| parent_asin | 未说明 | 未说明 | 父 ASIN；无变体时为 null。 | documentation | sorftime-official-products |
| title | 未说明 | 未说明 | 产品标题。 | documentation | sorftime-official-products |
| sub_title | 未说明 | 未说明 | 产品副标题；无副标题时为 null。 | documentation | sorftime-official-products |
| brand | 未说明 | 未说明 | 品牌名称。 | documentation | sorftime-official-products |
| main_image | 未说明 | 未说明 | 主图 URL 数组。 | documentation | sorftime-official-products |
| price | 未说明 | 未说明 | 实际售价。 | documentation | sorftime-official-products |
| list_price | 未说明 | 未说明 | 原始划线价。 | documentation | sorftime-official-products |
| coupon | 未说明 | 未说明 | 优惠券折扣。正值 = 立减金额（当地货币）；负值 = 折扣百分比。 | documentation | sorftime-official-products |
| monthly_sales_volume | 未说明 | 未说明 | 预估月销量。 | documentation | sorftime-official-products |
| monthly_sales_amount | 未说明 | 未说明 | 预估月销售额。 | documentation | sorftime-official-products |
| yearly_sales_volume | 未说明 | 未说明 | 预估年销量。 | documentation | sorftime-official-products |
| ratings | 未说明 | 未说明 | 星级（满分 5）。 | documentation | sorftime-official-products |
| rating_count | 未说明 | 未说明 | 总评论数。 | documentation | sorftime-official-products |
| a_plus | 未说明 | 未说明 | 是否存在 A+ 内容页面。 | documentation | sorftime-official-products |
| has_video | 未说明 | 未说明 | 是否存在主图视频。 | documentation | sorftime-official-products |
| has_brand_store | 未说明 | 未说明 | 是否存在品牌旗舰店。 | documentation | sorftime-official-products |
| variation_count | 未说明 | 未说明 | 产品变体数量。 | documentation | sorftime-official-products |
| seller_count | 未说明 | 未说明 | 卖家数量。 | documentation | sorftime-official-products |
| buybox_seller | 未说明 | 未说明 | Buy Box 拥有者名称。 | documentation | sorftime-official-products |
| online_date | 未说明 | 未说明 | 上架日期，格式 yyyy-MM-dd。 | documentation | sorftime-official-products |
| category | 未说明 | 未说明 | 一级类目，结构 {name, node_id}（数组：[类目名, node_id]）。 | documentation | sorftime-official-products |
| sub_category | 未说明 | 未说明 | 子类目，结构 {name, node_id, rank}。 | documentation | sorftime-official-products |
| subcategory_rank | 未说明 | 未说明 | 产品在子类目内的销量排名。 | documentation | sorftime-official-products |
| peak_season | 未说明 | 未说明 | 旺季月份，格式 "January, February, March"；无明显旺季时为 null。 | documentation | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "asin": "B0CB1FW5FC",
  "parent_asin": "B0GV576W9R",
  "title": "INIU 10000mAh 45W Fast Charging Portable Charger, Smaller Travel Power Bank ",
  "sub_title": "Flight-Safe, Detachable USB C Cable, Travel Essential, External Battery Phone Pack for iPhone 18 17 Samsung iPad etc",
  "brand": "INIU",
  "main_image": null,
  "price": 26.99,
  "list_price": 24.99,
  "coupon": 0,
  "monthly_sales_volume": 70944,
  "monthly_sales_amount": 1914778.56,
  "yearly_sales_volume": 802750,
  "ratings": 4.4,
  "rating_count": 87749,
  "a_plus": true,
  "has_video": true,
  "has_brand_store": true,
  "variation_count": 5,
  "seller_count": 19,
  "buybox_seller": "Amazon",
  "online_date": "2024-06-14",
  "category": ["Cell Phones & Accessories", "wireless"],
  "sub_category": ["Cell Phones & Accessories", "wireless"],
  "subcategory_rank": 9,
  "peak_season": null
}
```

##### `product_traffic_terms` — 产品流量词反查

- id: `sorftime-legacy:product_traffic_terms`
- 说明: 亚马逊电商平台产品反查关键词，返回近期产品在哪些关键词前 3 页中曝光，按最后曝光时间倒序排列。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | String | true | 商品 ASIN。 | documentation | sorftime-official-products |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-products |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |

**MCP 响应字段（9）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | 未说明 | 未说明 | 反查得到的关键词。 | documentation | sorftime-official-products |
| monthly_search_volume | 未说明 | 未说明 | 该关键词的月搜索量。 | documentation | sorftime-official-products |
| recommended_bid | 未说明 | 未说明 | 该关键词的推荐 CPC 出价（字符串，USD）。 | documentation | sorftime-official-products |
| recommended_bid_range | 未说明 | 未说明 | 该关键词的推荐 CPC 出价区间，如 "0.38-0.63"。 | documentation | sorftime-official-products |
| exposure_position | 未说明 | 未说明 | 商品的曝光位置类型（自然位 / 广告位 / 两者皆有，逗号分隔）。 | documentation | sorftime-official-products |
| latest_organic_position | 未说明 | 未说明 | 最新自然位曝光位置文本（如 "Page X, Pos Y/Z"）；无曝光时为空。 | documentation | sorftime-official-products |
| latest_organic_exposure_time | 未说明 | 未说明 | 最新自然位曝光时间（yyyy-MM-dd HH:mm）；无曝光时为空。 | documentation | sorftime-official-products |
| latest_ad_position | 未说明 | 未说明 | 最新广告位曝光位置文本（如 "Page X, Pos Y/Z"）；无曝光时为空。 | documentation | sorftime-official-products |
| latest_ad_exposure_time | 未说明 | 未说明 | 最新广告位曝光时间（yyyy-MM-dd HH:mm）；无曝光时为空。 | documentation | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "keyword": "portable charger",
  "monthly_search_volume": 2141226,
  "recommended_bid": "0.91",
  "recommended_bid_range": "0.68-1.23",
  "exposure_position": "Ad,Organic",
  "latest_organic_position": "Page 1, Pos 1/18",
  "latest_organic_exposure_time": "2026-07-16 00:01",
  "latest_ad_position": "Page 3, Pos 17/27",
  "latest_ad_exposure_time": "2026-07-15 08:28"
}
```

##### `competitor_product_keywords` — 竞品关键词分析

- id: `sorftime-legacy:competitor_product_keywords`
- 说明: 获取亚马逊电商平台产品的竞品在各核心关键词下的曝光位置（仅自然曝光，排除广告），分析产品获取流量的能力。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | String | true | 商品 ASIN。 | documentation | sorftime-official-products |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-products |
| keyword_support_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |

**MCP 响应字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | 未说明 | 未说明 | 该商品有自然曝光的关键词。 | documentation | sorftime-official-products |
| exposure_position | 未说明 | 未说明 | 自然位曝光位置文本（如 "Page X, Pos Y/Z"）。 | documentation | sorftime-official-products |
| monthly_search_volume | 未说明 | 未说明 | 该关键词的月搜索量。 | documentation | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "keyword": "portable charger",
  "exposure_position": "Page 1, Pos 1/23",
  "monthly_search_volume": 2141226
}
```

##### `product_ranking_trend_by_keyword` — 产品关键词排名趋势

- id: `sorftime-legacy:product_ranking_trend_by_keyword`
- 说明: 查询亚马逊电商平台产品在指定关键词下曝光的排名趋势，按曝光时间倒序排列。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（4）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | String | true | 商品 ASIN。 | documentation | sorftime-official-products |
| keyword | String | true | 关键词。 | documentation | sorftime-official-products |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-products |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |

**MCP 响应字段（5）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| page | 未说明 | 未说明 | 曝光发生的页码（如 "Page 1"、"Page 3"）。 | documentation | sorftime-official-products |
| position | 未说明 | 未说明 | 曝光位置文本（如 "Pos X/Y"，X 为本页内的排名，Y 为该页的总曝光位数）。 | documentation | sorftime-official-products |
| position_type | 未说明 | 未说明 | 曝光位置类型。取值：自然曝光 / 广告曝光。 | documentation | sorftime-official-products |
| position_name | 未说明 | 未说明 | 曝光位置名称。取值：自然位 / sp广告 / 品牌广告 / 视频广告。 | documentation | sorftime-official-products |
| time | 未说明 | 未说明 | 曝光时间，格式 yyyy-MM-dd HH:mm。 | documentation | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "page": "Page 1",
  "position": "Pos 4/33",
	"position_type": "Organic",
	"position_name": "Organic",
  "time": "2026-07-16 16:09"
}
```

##### `product_report` — 产品分析报告

- id: `sorftime-legacy:product_report`
- 说明: 这是一个产品综合分析的工作流引导工具。传入 ASIN 后，它会引导 AI 依次调用 product_detail、category_report、product_reviews（好评/差评）、product_traffic_terms、keyword_extends 等工具，完成多维度产品分析。本工具本身不返回数据。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | String | true | 商品 ASIN。 | documentation | sorftime-official-products |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |

**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**官方摘录返回示例（原文，不是完整 schema）**

```text
要分析单个产品，请调用以下工具以组合它们的数据：
	1.查询产品详情。
		-获取产品的月销量、价格、品牌等核心指标。
		-从标题和描述中提取产品特征。
	2.使用实时Top-100子类目报告，分析该产品所在市场的竞争格局。
	3.拉取正面和负面评论，分析产品的优劣势。
	4.使用子类目产品特征工具，研究同类产品的常见特征，并与目标产品进行对比。
	5.对产品进行关键词反向查询，分析其如何通过关键词获取平台流量。
	6.从核心关键词中挖掘扩展关键词，为关键词竞价建议提供依据。
	7.汇总研究发现，并提供Listing文案优化建议、广告关键词推荐以及产品上架指导。
```

##### `product_search_from_history` — 选产品（历史）

- id: `sorftime-legacy:product_search_from_history`
- 说明: 查询亚马逊产品历史月份快照（自 2024 年 1 月起最长支持近 2 年回看）。支持 product_search 的全部筛选条件，锁定到指定历史月份。返回 26 字段产品对象，每页 20 条。
- 单次调用计费: 每次调用消耗：2（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（28）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| search_time | String | false | 历史月份快照查询，格式 yyyy-MM。自 2024-01 起最长回看 2 年。示例：2026-08 | documentation | sorftime-official-products |
| amz_site | String | false | 亚马逊商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |
| asin | String | false | 基于 ASIN 查询相似产品（注意：并非只查该 ASIN，若需精确获取该商品请调用 product_detail）。示例：B0CVM8TXHP | documentation | sorftime-official-products |
| attribute_name | String | false | 搜索产品标题或属性中包含指定词的产品。示例：10000mAh | documentation | sorftime-official-products |
| brand | String | false | 按品牌搜索热销产品。示例：Anker | documentation | sorftime-official-products |
| category_rank_range_max | Integer | false | 大类排名最大值筛选（实际排名）。示例：100 | documentation | sorftime-official-products |
| category_rank_range_min | Integer | false | 大类排名最小值筛选（实际排名）。示例：1 | documentation | sorftime-official-products |
| comment_count_range_max | Integer | false | 评论数最大值筛选。示例：500 | documentation | sorftime-official-products |
| comment_count_range_min | Integer | false | 评论数最小值筛选。示例：50 | documentation | sorftime-official-products |
| keyword | String | false | 按 ABA 关键词搜索热销产品（目前仅支持 ABA 关键词）。示例：Power Bank | documentation | sorftime-official-products |
| month_sale_volume_range_max | Integer | false | 月销量最大值筛选（val <= 设定值）。示例：1000 | documentation | sorftime-official-products |
| month_sale_volume_range_min | Integer | false | 月销量最小值筛选（val >= 设定值）。示例：500 | documentation | sorftime-official-products |
| node_id | String | false | 基于类目查询（不限于子类目）。示例：3743561 | documentation | sorftime-official-products |
| online_date_range_max | String | false | 产品上架日期上限。日期格式 yyyy-MM-dd。示例：2026-01-01 | documentation | sorftime-official-products |
| online_date_range_min | String | false | 产品上架日期下限。日期格式 yyyy-MM-dd。示例：2025-01-01 | documentation | sorftime-official-products |
| page | Integer | false | 分页查询，每页 20 条，默认值 1（分页从 1 开始，非 0）。 | documentation | sorftime-official-products |
| peak_selling_season | String | false | 筛选季节性产品，多个月份用逗号分隔。示例：2,3,4 | documentation | sorftime-official-products |
| price_range_max | Number | false | 售价最大值筛选（val <= 设定值）。示例：50.00 | documentation | sorftime-official-products |
| price_range_min | Number | false | 售价最小值筛选（val >= 设定值）。示例：20.00 | documentation | sorftime-official-products |
| seller_id | String | false | 按卖家 SellerId 搜索热销产品。示例：A294P4X9EWVXLJ | documentation | sorftime-official-products |
| seller_name | String | false | 按卖家名称搜索热销产品。示例：AnkerDirect | documentation | sorftime-official-products |
| shipping_type | String | false | 按履约方式筛选产品。示例：FBA | documentation | sorftime-official-products |
| star_range_max | Number | false | 星级最大值筛选。示例：4.8 | documentation | sorftime-official-products |
| star_range_min | Number | false | 星级最小值筛选。示例：4.0 | documentation | sorftime-official-products |
| sub_category_rank_range_max | Integer | false | 子类目排名最大值筛选（实际排名）。示例：100 | documentation | sorftime-official-products |
| sub_category_rank_range_min | Integer | false | 子类目排名最小值筛选（实际排名）。示例：1 | documentation | sorftime-official-products |
| variation_count_range_max | Integer | false | 变体数最大值筛选。示例：10 | documentation | sorftime-official-products |
| variation_count_range_min | Integer | false | 变体数最小值筛选。示例：1 | documentation | sorftime-official-products |

**MCP 响应字段（27）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| page | 未说明 | 未说明 | 当前页码。 | documentation | sorftime-official-products |
| page_count | 未说明 | 未说明 | 总页数。 | documentation | sorftime-official-products |
| asin | 未说明 | 未说明 | 产品 ASIN。 | documentation | sorftime-official-products |
| parent_asin | 未说明 | 未说明 | 父 ASIN；无变体时为 null。 | documentation | sorftime-official-products |
| title | 未说明 | 未说明 | 产品标题。 | documentation | sorftime-official-products |
| sub_title | 未说明 | 未说明 | 产品副标题；无副标题时为 null。 | documentation | sorftime-official-products |
| brand | 未说明 | 未说明 | 品牌名称。 | documentation | sorftime-official-products |
| main_image | 未说明 | 未说明 | 主图 URL 数组。 | documentation | sorftime-official-products |
| price | 未说明 | 未说明 | 实际售价。 | documentation | sorftime-official-products |
| list_price | 未说明 | 未说明 | 原始划线价。 | documentation | sorftime-official-products |
| coupon | 未说明 | 未说明 | 优惠券折扣。正值 = 立减金额；负值 = 折扣百分比。 | documentation | sorftime-official-products |
| monthly_sales_volume | 未说明 | 未说明 | 预估月销量。 | documentation | sorftime-official-products |
| monthly_sales_amount | 未说明 | 未说明 | 预估月销售额。 | documentation | sorftime-official-products |
| yearly_sales_volume | 未说明 | 未说明 | 预估年销量。 | documentation | sorftime-official-products |
| ratings | 未说明 | 未说明 | 星级（满分 5）。 | documentation | sorftime-official-products |
| rating_count | 未说明 | 未说明 | 总评论数。 | documentation | sorftime-official-products |
| a_plus | 未说明 | 未说明 | 是否存在 A+ 内容页面。 | documentation | sorftime-official-products |
| has_video | 未说明 | 未说明 | 是否存在主图视频。 | documentation | sorftime-official-products |
| has_brand_store | 未说明 | 未说明 | 是否存在品牌旗舰店。 | documentation | sorftime-official-products |
| variation_count | 未说明 | 未说明 | 产品变体数量。 | documentation | sorftime-official-products |
| seller_count | 未说明 | 未说明 | 卖家数量。 | documentation | sorftime-official-products |
| buybox_seller | 未说明 | 未说明 | Buy Box 拥有者名称。 | documentation | sorftime-official-products |
| online_date | 未说明 | 未说明 | 上架日期，格式 yyyy-MM-dd。 | documentation | sorftime-official-products |
| category | 未说明 | 未说明 | 一级类目，结构 {name, node_id}。 | documentation | sorftime-official-products |
| sub_category | 未说明 | 未说明 | 子类目，结构 {name, node_id, rank}。 | documentation | sorftime-official-products |
| subcategory_rank | 未说明 | 未说明 | 产品在子类目内的销量排名。 | documentation | sorftime-official-products |
| peak_season | 未说明 | 未说明 | 旺季月份，格式 "January, February, March"；无明显旺季时为 null。 | documentation | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "asin": "B0CB1DTFT6",
  "parent_asin": "B0GY181CRF",
  "title": "INIU Laptop Power Bank, Smallest 20000mAh 65W Fast Charging Battery Pack",
  "sub_title": "USB C Cable, Flight-Safe, Travel Essentials, Portable Charger for MacBook Pro, Steam Deck, iPhone, iPad etc",
  "brand": "INIU",
  "main_image": null,
  "price": 0,
  "list_price": 0,
  "coupon": 0,
  "monthly_sales_volume": 112175,
  "monthly_sales_amount": 4743880.75,
  "yearly_sales_volume": 0,
  "ratings": 4.3,
  "rating_count": 4876,
  "a_plus": true,
  "has_video": true,
  "has_brand_store": true,
  "variation_count": 5,
  "seller_count": 8,
  "buybox_seller": "Amazon",
  "online_date": "2023-10-20",
  "category": ["Cell Phones & Accessories", "wireless"],
  "sub_category": ["Cell Phones & Accessories", "wireless"],
  "subcategory_rank": 466,
  "peak_season": null
}
```

##### `product_customers_say` — 亚马逊总结产品评论

- id: `sorftime-legacy:product_customers_say`
- 说明: 查询亚马逊基于产品用户评论总结的Customers Say 内容
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | String | true | 要查询的商品 ASIN。 | documentation | sorftime-official-products |
| site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU。 | documentation | sorftime-official-products |

**MCP 响应字段（14）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| customer_say | 未说明 | 未说明 | AI 提炼的客户声音综述。 | documentation | sorftime-official-products |
| details | 未说明 | 未说明 | 按主题拆解的客户声音明细。 | documentation | sorftime-official-products |
| details.keyword | 未说明 | 未说明 | 主题关键词（如 charging speed / quality / durability）。 | documentation | sorftime-official-products |
| details.content | 未说明 | 未说明 | 该主题的客户声音描述。 | documentation | sorftime-official-products |
| details.mention | 未说明 | 未说明 | 该主题的提及总数。 | documentation | sorftime-official-products |
| details.positive | 未说明 | 未说明 | 该主题的正面提及数。 | documentation | sorftime-official-products |
| details.negative | 未说明 | 未说明 | 该主题的负面提及数。 | documentation | sorftime-official-products |
| details.update_time | 未说明 | 未说明 | 该主题的更新时间，格式 yyyy-MM-dd。 | documentation | sorftime-official-products |
| details[].Keyword | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| details[].Content | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| details[].Mention | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| details[].Positive | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| details[].Negative | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| details[].UpdateTime | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "customer_say": "Customers find the power bank charges phones quickly and appreciate its compact size...",
  "details": [
    {
      "Keyword": "charging speed",
      "Content": "Customers praise the power bank\'s charging speed...",
      "Mention": 2298,
      "Positive": 1782,
      "Negative": 516,
      "UpdateTime": "2026-07-16"
    }
  ]
}
```

##### `product_search_from_name` — 按名称搜产品

- id: `sorftime-legacy:product_search_from_name`
- 说明: 按名称搜索亚马逊平台产品，每次调用最多返回 20 条产品。
- 单次调用计费: 每次调用消耗：2（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（4）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| name | String | true | 要搜索的产品名称。 | documentation | sorftime-official-products |
| amz_site | String | false | 亚马逊商城站点。 | documentation | sorftime-official-products |
| page | Integer | false | 查询结果的页码。默认第 1 页。 | documentation | sorftime-official-products |
| query_type | Integer | false | 查询类型，默认值 1。1=按名称搜索产品；2=按包含词搜索产品（所有关键词均须匹配）；3=按品牌搜索产品；4=按卖家搜索产品 | documentation | sorftime-official-products |

**MCP 响应字段（22）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | 未说明 | 未说明 | 产品 ASIN。 | documentation | sorftime-official-products |
| parent_asin | 未说明 | 未说明 | 父 ASIN。 | documentation | sorftime-official-products |
| main_image | 未说明 | 未说明 | 主图 URL（单个 URL 字符串）。 | documentation | sorftime-official-products |
| title | 未说明 | 未说明 | 产品标题。 | documentation | sorftime-official-products |
| sub_title | 未说明 | 未说明 | 产品副标题。显示在亚马逊产品详情页产品标题下方；未采集时返回 null。 | documentation | sorftime-official-products |
| brand | 未说明 | 未说明 | 品牌。 | documentation | sorftime-official-products |
| price | 未说明 | 未说明 | 历史时点的售价。无值时为 0.0。 | documentation | sorftime-official-products |
| monthly_sales_amount | 未说明 | 未说明 | 月销售额。 | documentation | sorftime-official-products |
| monthly_sale_volume | 未说明 | 未说明 | 月销量（件）。 | documentation | sorftime-official-products |
| star_rating | 未说明 | 未说明 | 星级（满分 5）。 | documentation | sorftime-official-products |
| review_count | 未说明 | 未说明 | 评论数。 | documentation | sorftime-official-products |
| delivery_type | 未说明 | 未说明 | 履约方式，取值为 FBA（卖家通过 Amazon FBA 发货）、AmzFBA（第三方卖家如 1688 通过 Amazon FBA 发货）、FBM（卖家自发货）之一。 | documentation | sorftime-official-products |
| potential_index | 未说明 | 未说明 | Sorftime 定义的潜力指数。-99 表示未评估。 | documentation | sorftime-official-products |
| online_date | 未说明 | 未说明 | 上架日期（yyyy-MM-dd）。 | documentation | sorftime-official-products |
| package_size | 未说明 | 未说明 | 包装尺寸等级编号。 | documentation | sorftime-official-products |
| weight | 未说明 | 未说明 | 重量（lb）。 | documentation | sorftime-official-products |
| fba_fee | 未说明 | 未说明 | FBA 费用。 | documentation | sorftime-official-products |
| top_category | 未说明 | 未说明 | 一级类目及其排名。 | documentation | sorftime-official-products |
| subcategory | 未说明 | 未说明 | 子类目及其销量排名。 | documentation | sorftime-official-products |
| seller_country | 未说明 | 未说明 | 卖家所在国家/地区。 | documentation | sorftime-official-products |
| a_plus | 未说明 | 未说明 | 是否包含 A+ 内容。 | documentation | sorftime-official-products |
| coupon | 未说明 | 未说明 | 优惠券折扣金额（以美元计）。正值表示立减金额；负值表示折扣百分比。 | documentation | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "asin": "B0F8HXYD46",
  "parent_asin": "B0HCZTQM1D",
  "main_image": "https://images-na.ssl-images-amazon.com/images/I/61qzh2AHxML._AC_UL600_SR600,400_.jpg",
  "title": "Anker Nano Magnetic Power Bank, 5,000mAh Qi2-Certified 15W Portable Charger ",
  "sub_title": "Ultra-Slim Travel Essentials: 0.34 in, Qi2 15W MagSafe-Compatible Battery Pack for iPhone 18 Pro Max/17 /16 Series and More",
  "brand": "Anker",
  "price": 54.99,
  "monthly_sales_amount": 863397.99,
  "monthly_sale_volume": 15701,
  "star_rating": 4.2,
  "review_count": 4401,
  "delivery_type": "AmzFBA",
  "potential_index": -99.0,
  "online_date": "2025-07-25",
  "package_size": ["15.70,10.90,1.70"],
  "weight": 181.0,
  "fba_fee": 3.54,
  "top_category": ["Cell Phones & Accessories", "wireless"],
  "subcategory": [["Cell Phone Portable Power Banks", "7073960011", 8, "20261010"]],
  "seller_country": "US",
  "a_plus": true,
  "coupon": 0.0
}
```

##### `product_content` — 产品详情

- id: `sorftime-legacy:product_content`
- 说明: 查询亚马逊产品（ASIN）素材字段，包含主图、五点描述、属性表、买家关注点评分、A+ 图片、产品信息块。专为 AI agent 改写 Listing、提炼卖点、分析 A+ 内容设计。不含标题/价格/评分/销量等基础画像字段。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | String | true | 产品 ASIN。示例：B0CVM8TXHP | documentation | sorftime-official-products |
| amz_site | String | false | 亚马逊商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-products |

**MCP 响应字段（7）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | 未说明 | 未说明 | 产品 ASIN，用于数据关联。 | documentation | sorftime-official-products |
| main_image | 未说明 | 未说明 | 产品主图 URL 数组；仅本工具返回，product_detail 中不返回。 | documentation | sorftime-official-products |
| description | 未说明 | 未说明 | 五点描述原文，可能包含 HTML 标签。 | documentation | sorftime-official-products |
| property | 未说明 | 未说明 | 产品属性表字符串数组，key:value 格式。 | documentation | sorftime-official-products |
| feature | 未说明 | 未说明 | 买家关注点评分数组，每项格式："FeatureName:Score"。 | documentation | sorftime-official-products |
| product_info | 未说明 | 未说明 | 产品信息块数组，key:value 格式，来自 listing 中部区域。 | documentation | sorftime-official-products |
| a_plus_images | 未说明 | 未说明 | A+ 内容图片 URL 数组。 | documentation | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "asin": "B0CB1FW5FC",
  "main_image": [
    "https://m.media-amazon.com/images/I/71gH0eRJcFL.jpg",
    "https://m.media-amazon.com/images/I/61tpusz1vyL.jpg",
    "..."
  ],
  "description": "40% Smaller & Lighter Portable Charger: Powered by the industry’s first TinyCell high-density battery technology...（五点描述原文，含 
 标签，已截断）",
  "property": "["Connector Type","Output: USB-C*2+USB-A*1","Brand","INIU","Battery Capacity","10000 milliamp_hours","Color","Black","Special Feature","Fast Charging, Flashlight, Lightweight, Over Charging Protection, Slim"]",
  "feature": {},
  "product_info": "["Connector Type","Output: USB-C*2+USB-A*1","Battery Capacity","10000 milliamp_hours","...":"..."]",
  "a_plus_images": [
    "https://m.media-amazon.com/images/S/aplus-media-library-service-media/14b40e96-90a5-45df-9ae0-4f528f558505.__CR0,0,1464,600_PT0_SX1464_V1___.jpg",
    "..."
  ]
}
```

##### `patent_search_from_image` — 图搜专利

- id: `sorftime-legacy:patent_search_from_image`
- 说明: 图搜外观专利，支持智能联想与搜索此图两种检索模式，可按专利所属国、LOC 分类号、法律状态、商品关键词、申请(专利权)人筛选，帮助卖家在上架前排查外观侵权风险。最多查询 100 条相关专利。
- 单次调用计费: 每次调用消耗：450（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（7）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| image | String | true | 待检索产品图片，支持 URL 与 Base64 编码两种形式。建议图片中产品占比大于 80%，背景尽量干净；支持 jpg、png 格式，图片小于 4M。系统按前缀判定输入形式：1. 以 http:// 或 https:// 开头视为图片地址，直接下载图片进行检索；2. 以 data:image/ 开头视为带 data URI 前缀的 Base64 编码，截取 ;base64, 之后的部分解码；3. 其余情况视为纯 Base64 编码直接解码。例：https://xxx/product.jpg | documentation | sorftime-official-products |
| query_mode | Integer | true | 检索模式。1：智能联想（推荐），智能分析图片并提取各种特征要素进行检索，帮助获取更精准全面的外观检索结果，适用于图片噪音多（背景复杂、颜色杂乱）、更关注物体轮廓、期望通过实物图检索线条图的场景；2：搜索此图，基于图片本身的图案、形状、色彩进行外观专利检索，适用于更关注图片整体信息（图案、形状、颜色）的场景。例：1 | documentation | sorftime-official-products |
| country | String Array | false | 专利受理国家或组织代码，多选，不填表示不限。受理局是接收和处理专利申请的官方机构，负责对专利申请进行分类、审查、做出授权或拒绝授权的决定，并在专利授权后进行维护，受理局通常具有地域性，例如欧洲的受理局是欧洲专利局（EPO）。常用代码：WO 世界知识产权组织(WIPO)；EP 欧洲专利局(EPO)；CN 中国；EM 欧盟知识产权局(EUIPO)；JP 日本；KR 韩国；US 美国。例：["CN","US"] | documentation | sorftime-official-products |
| loc_class_no | String Array | false | LOC 分类号，外观设计专利的国际通用分类系统，由世界知识产权组织（WIPO）管理和维护，用于对设计进行分类和归类。例：["07-01","10-01"] | documentation | sorftime-official-products |
| legal_status | Integer Array | false | 法律状态，多选，不填表示不限。1：失效；2：有效；3：审中；4：PCT 指定期满；5：PCT 指定期内；6：未确认。例：[2,3] | documentation | sorftime-official-products |
| product_keyword | String | false | 商品关键词，多个以英文逗号隔开。例：cup,bottle | documentation | sorftime-official-products |
| applicant | String | false | 申请(专利权)人，指提交专利申请的个人或组织，也就是专利的持有者或所有者。例：浙江飞洋杯业有限公司 | documentation | sorftime-official-products |

**MCP 响应字段（14）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| photo | 未说明 | 未说明 | String — 专利附图首图，URL 格式 | documentation | sorftime-official-products |
| title | 未说明 | 未说明 | String — 专利标题 | documentation | sorftime-official-products |
| publication_no | 未说明 | 未说明 | String — 专利公开(公告)号 | documentation | sorftime-official-products |
| applicant | 未说明 | 未说明 | String — 申请(专利权)人，提交专利申请的个人或组织，专利的持有者或所有者 | documentation | sorftime-official-products |
| application_date | 未说明 | 未说明 | String — 申请日期，格式 yyyy-MM-dd | documentation | sorftime-official-products |
| publication_date | 未说明 | 未说明 | String — 公开(公告)日，格式 yyyy-MM-dd | documentation | sorftime-official-products |
| similarity | 未说明 | 未说明 | Number — 图片相似度，如 90 表示 90%。仅本工具返回，patent_search_from_keyword 不返回该字段 | documentation | sorftime-official-products |
| [].photo | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].title | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].publication_no | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].applicant | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].application_date | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].publication_date | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].similarity | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
[
  {
    "photo": "https://sorftimesaveplus.oss-cn-shenzhen.aliyuncs.com/Patent/20240826/f0af1e9b670d41139a65231fd96a2f52.png",
    "title": "吸管杯（FY-Q1200-2）",
    "publication_no": "CN308154695S",
    "applicant": "浙江飞洋杯业有限公司",
    "application_date": "2023-03-25",
    "publication_date": "2023-08-04",
    "similarity": 90
  }
]
```

##### `patent_search_from_keyword` — 关键词搜专利

- id: `sorftime-legacy:patent_search_from_keyword`
- 说明: 关键词查专利，支持按关键词、公司名、人名、公开(申请)号检索，可按专利类型、法律状态、专利所属国、申请(专利权)人、公开(公告)号、申请号、专利分类号筛选，帮助卖家排查竞品专利布局与侵权风险。最多查询 30 条相关专利。
- 单次调用计费: 每次调用消耗：60（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（10）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | String | true | 专利相关关键词、公司名、人名、专利公开(申请)号等查询内容。例：Bento box | documentation | sorftime-official-products |
| patent_type | Integer Array | false | 专利类型，多选，不填表示不限。1：发明专利-发明申请；2：发明专利-授权发明；3：实用新型；4：外观设计。例：[1,2,3,4] | documentation | sorftime-official-products |
| legal_status | Integer Array | false | 法律状态，多选，不填表示不限。1：失效；2：有效；3：审中；4：PCT 指定期满；5：PCT 指定期内；6：未确认。例：[2,3] | documentation | sorftime-official-products |
| country | String Array | false | 专利受理国家或组织代码，多选，不填表示不限。受理局是接收和处理专利申请的官方机构，负责对专利申请进行分类、审查、做出授权或拒绝授权的决定，并在专利授权后进行维护，受理局通常具有地域性，例如欧洲的受理局是欧洲专利局（EPO）。常用代码：WO 世界知识产权组织(WIPO)；EP 欧洲专利局(EPO)；CN 中国；EM 欧盟知识产权局(EUIPO)；JP 日本；KR 韩国；US 美国。例：["CN","US"] | documentation | sorftime-official-products |
| applicant | String | false | 申请(专利权)人，指提交专利申请的个人或组织，也就是专利的持有者或所有者。例：浙江飞洋杯业有限公司 | documentation | sorftime-official-products |
| publication_no | String | false | 专利公开(公告)号，在专利申请被公开或授权后使用。例：USD990417S1 | documentation | sorftime-official-products |
| application_no | String | false | 专利申请号，专利局分配给每项专利申请的唯一标识符，用于唯一地识别和追踪每项专利申请的状态和历史，在申请阶段使用。例：29/639271 | documentation | sorftime-official-products |
| class_type | Integer | false | 专利分类号类型，与 class_no 配套使用，不填表示不限。1：LOC 洛迦诺分类，外观设计专利的国际通用分类系统，由世界知识产权组织（WIPO）管理和维护，用于对设计进行分类和归类；2：IPC 国际专利分类，全球性的标准分类系统，由世界知识产权组织（WIPO）管理，将专利技术分为八个部分，每个部分进一步细分为类别、小类和大类；3：CPC 合作专利分类，由欧洲专利局（EPO）和美国专利商标局（USPTO）共同开发，提供了更细致的分类，与 IPC 兼容，但具有更多的细分和更新的分类；4：GBC 国民经济行业分类，根据《国际专利分类与国民经济行业分类参照关系表(2018)》建立的专利与国民经济行业的映射关系，用于将专利分类直接对应到特定的国民经济行业。例：1 | documentation | sorftime-official-products |
| class_no | String Array | false | 专利分类号，与 class_type 配套使用。例：["07-01","10-01"] | documentation | sorftime-official-products |
| page_index | Integer | false | 查询第几页数据，默认为第 1 页。每页固定返回 30 条。例：1 | documentation | sorftime-official-products |

**MCP 响应字段（12）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| photo | 未说明 | 未说明 | String — 专利附图首图，URL 格式 | documentation | sorftime-official-products |
| title | 未说明 | 未说明 | String — 专利标题 | documentation | sorftime-official-products |
| publication_no | 未说明 | 未说明 | String — 专利公开(公告)号 | documentation | sorftime-official-products |
| applicant | 未说明 | 未说明 | String — 申请(专利权)人，提交专利申请的个人或组织，专利的持有者或所有者 | documentation | sorftime-official-products |
| application_date | 未说明 | 未说明 | String — 申请日期，格式 yyyy-MM-dd | documentation | sorftime-official-products |
| publication_date | 未说明 | 未说明 | String — 公开(公告)日，格式 yyyy-MM-dd | documentation | sorftime-official-products |
| [].photo | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].title | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].publication_no | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].applicant | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].application_date | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |
| [].publication_date | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
[
  {
    "photo": "https://xxx/patent/USD878876S1.png",
    "title": "Bento box food container",
    "publication_no": "USD878876S1",
    "applicant": "SUN COAST MERCHANDISE CORPORATION",
    "application_date": "2018-05-24",
    "publication_date": "2020-03-24"
  }
]
```

##### `patent_request` — 专利详情

- id: `sorftime-legacy:patent_request`
- 说明: 按专利公开(公告)号查询专利详情，返回专利类型、受理局、发明人、申请人、LOC/IPC/CPC/GBC 分类号、法律状态、申请日、公开日、预估到期日、专利附图与专利 PDF 下载地址。
- 单次调用计费: 每次调用消耗：150（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-products](https://open.sorftime.com/mcp)
- 来源: sorftime-official-products、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（1）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| publication_no | String | true | 专利公开(公告)号，从 patent_search_from_image 或 patent_search_from_keyword 的返回结果中获取。例：CN308683395S | documentation | sorftime-official-products |

**MCP 响应字段（16）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| title | 未说明 | 未说明 | String — 专利标题 | documentation | sorftime-official-products |
| publication_no | 未说明 | 未说明 | String — 专利公开(公告)号 | documentation | sorftime-official-products |
| patent_type | 未说明 | 未说明 | Integer — 专利类型。1：发明专利-发明申请；2：发明专利-授权发明；3：实用新型；4：外观设计 | documentation | sorftime-official-products |
| country | 未说明 | 未说明 | String — 国家(受理局)代码，即接收和处理该专利申请的官方机构所属的国家或组织 | documentation | sorftime-official-products |
| inventor | 未说明 | 未说明 | String — 专利发明人 | documentation | sorftime-official-products |
| applicant | 未说明 | 未说明 | String — 专利申请人，提交专利申请的个人或组织，专利的持有者或所有者 | documentation | sorftime-official-products |
| loc_class_no | 未说明 | 未说明 | String Array — LOC 洛迦诺分类号，外观设计专利的国际通用分类系统，由世界知识产权组织（WIPO）管理和维护 | documentation | sorftime-official-products |
| ipc_class_no | 未说明 | 未说明 | String Array — IPC 国际专利分类号，全球性的标准分类系统，由世界知识产权组织（WIPO）管理，将专利技术分为八个部分，每个部分进一步细分为类别、小类和大类 | documentation | sorftime-official-products |
| cpc_class_no | 未说明 | 未说明 | String Array — CPC 合作专利分类号，由欧洲专利局（EPO）和美国专利商标局（USPTO）共同开发，与 IPC 兼容，具有更多的细分和更新的分类 | documentation | sorftime-official-products |
| gbc_class_no | 未说明 | 未说明 | String Array — GBC 国民经济行业分类号，根据《国际专利分类与国民经济行业分类参照关系表(2018)》建立，将专利分类对应到特定的国民经济行业 | documentation | sorftime-official-products |
| legal_status | 未说明 | 未说明 | Integer — 法律状态。1：失效；2：有效；3：审中；4：PCT 指定期满；5：PCT 指定期内；6：未确认 | documentation | sorftime-official-products |
| application_date | 未说明 | 未说明 | String — 申请日，格式 yyyy-MM-dd | documentation | sorftime-official-products |
| publication_date | 未说明 | 未说明 | String — 公开(公告)日，格式 yyyy-MM-dd | documentation | sorftime-official-products |
| estimated_expiry_date | 未说明 | 未说明 | String — 预估到期日，格式 yyyy-MM-dd | documentation | sorftime-official-products |
| photos | 未说明 | 未说明 | String Array — 专利附图，URL 格式 | documentation | sorftime-official-products |
| pdf_url | 未说明 | 未说明 | String — 专利 PDF 下载地址 | documentation | sorftime-official-products |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "title": "保温杯（TCM-3032H）",
  "publication_no": "CN308683395S",
  "patent_type": 4,
  "country": "CN",
  "inventor": "陈醒宇",
  "applicant": "武义泰祺硕杯业有限公司",
  "loc_class_no": ["07-01"],
  "ipc_class_no": [],
  "cpc_class_no": [],
  "gbc_class_no": [],
  "legal_status": 2,
  "application_date": "2023-12-08",
  "publication_date": "2024-06-14",
  "estimated_expiry_date": "2038-12-08",
  "photos": [
    "https://sorftimesaveplus.oss-cn-shenzhen.aliyuncs.com/Patent/20240826/f0af1e9b670d41139a65231fd96a2f52.png",
    "https://sorftimesaveplus.oss-cn-shenzhen.aliyuncs.com/Patent/20240826/9e146e11a5c04b20819e306002925432.png"
  ],
  "pdf_url": "https://xxx/patent/CN308683395S.pdf"
}
```

##### `keyword_detail` — 关键词详情

- id: `sorftime-legacy:keyword_detail`
- 说明: 查询亚马逊关键词详情，包含搜索量、CPC、90 天转化数据、Top3 品牌/类目/卖家与结构化首页报告。不含趋势字段（搜索量/CPC/排名趋势）。供 AI agent 判断关键词竞争度、点击转化率与首页坑位竞争情况。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-keywords](https://open.sorftime.com/mcp)
- 来源: sorftime-official-keywords、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | String | true | 关键词，仅支持 ABA 关键词。示例：wireless earbuds | documentation | sorftime-official-keywords |
| keyword_support_site | String | false | 亚马逊商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-keywords |

**MCP 响应字段（43）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | 未说明 | 未说明 | 目标 ABA 关键词。 | documentation | sorftime-official-keywords |
| keyword_cn_name | 未说明 | 未说明 | 关键词中文名；无翻译时为 null。 | documentation | sorftime-official-keywords |
| images | 未说明 | 未说明 | 搜索结果 Top10 产品的图片 URL，用于快速识别关键词。 | documentation | sorftime-official-keywords |
| weekly_search_rank | 未说明 | 未说明 | 关键词的周搜索排名。 | documentation | sorftime-official-keywords |
| rank_change_of_weekly | 未说明 | 未说明 | 与上周相比的排名变化，可正可负。 | documentation | sorftime-official-keywords |
| update | 未说明 | 未说明 | ABA 排名最新更新日期（yyyy-MM-dd）。（返回格式为 yyyyMMdd） | documentation | sorftime-official-keywords |
| monthly_search_volume | 未说明 | 未说明 | 近 30 天搜索量。 | documentation | sorftime-official-keywords |
| search_conversion_rate | 未说明 | 未说明 | 360 天搜索转化率（%）。 | documentation | sorftime-official-keywords |
| search_conversion_rate_90d | 未说明 | 未说明 | 90 天搜索转化率（%），仅 US 站。 | documentation | sorftime-official-keywords |
| click_conversion_rate_90d | 未说明 | 未说明 | 90 天点击转化率（%），仅 US 站。 | documentation | sorftime-official-keywords |
| click_90d | 未说明 | 未说明 | 90 天总点击量，仅 US 站。 | documentation | sorftime-official-keywords |
| sales_volume_90d | 未说明 | 未说明 | 90 天购买量，仅 US 站。 | documentation | sorftime-official-keywords |
| word_count | 未说明 | 未说明 | 关键词词数。 | documentation | sorftime-official-keywords |
| cpc | 未说明 | 未说明 | 精准匹配竞价 CPC。 | documentation | sorftime-official-keywords |
| cpc_range | 未说明 | 未说明 | CPC 区间，格式 min-max。 | documentation | sorftime-official-keywords |
| share_click_rate | 未说明 | 未说明 | Top3 产品的点击占比。 | documentation | sorftime-official-keywords |
| share_conversion_rate | 未说明 | 未说明 | Top3 产品的转化占比。 | documentation | sorftime-official-keywords |
| top3_asin | 未说明 | 未说明 | 点击占比最高的 Top3 ASIN，逗号分隔字符串。 | documentation | sorftime-official-keywords |
| top3_brand | 未说明 | 未说明 | 点击量最高的 Top3 品牌列表。 | documentation | sorftime-official-keywords |
| top3_category | 未说明 | 未说明 | 点击量最高的 Top3 类目名称列表。 | documentation | sorftime-official-keywords |
| peak_season | 未说明 | 未说明 | 旺季月份，无明显旺季时为 null。 | documentation | sorftime-official-keywords |
| search_result_first_page_stats | 未说明 | 未说明 | 结构化首页报告对象，包含产品数、自然/广告位、评价占比、星级与 Coupon/跟卖统计。 | documentation | sorftime-official-keywords |
| search_result_first_page_stats.product_count | 未说明 | 未说明 | 首页产品数量 | documentation | sorftime-official-keywords |
| search_result_first_page_stats.organic_count | 未说明 | 未说明 | 自然位产品数量 | documentation | sorftime-official-keywords |
| search_result_first_page_stats.ad_count | 未说明 | 未说明 | 广告位产品数量 | documentation | sorftime-official-keywords |
| search_result_first_page_stats.organic_non_top100_ratio | 未说明 | 未说明 | 自然位非 Top100 占比（%） | documentation | sorftime-official-keywords |
| search_result_first_page_stats.organic_low_review_ratio | 未说明 | 未说明 | 自然位低评价产品占比，格式 "20.00\|20.00\|25.00" | documentation | sorftime-official-keywords |
| search_result_first_page_stats.ad_low_review_ratio | 未说明 | 未说明 | 广告位低评价产品占比，格式同上 | documentation | sorftime-official-keywords |
| search_result_first_page_stats.no_rating_count | 未说明 | 未说明 | 无星级产品数量 | documentation | sorftime-official-keywords |
| search_result_first_page_stats.avg_rating | 未说明 | 未说明 | 平均星级 | documentation | sorftime-official-keywords |
| search_result_first_page_stats.avg_review_count | 未说明 | 未说明 | 平均评价数 | documentation | sorftime-official-keywords |
| search_result_first_page_stats.coupon_product_ratio | 未说明 | 未说明 | Coupon 产品数量/占比，格式 "4/4.00" | documentation | sorftime-official-keywords |
| search_result_first_page_stats.hijacked_product_ratio | 未说明 | 未说明 | 被跟卖产品数量/占比，格式 "9/9.00" | documentation | sorftime-official-keywords |
| search_result_first_page_stats.min_price_product_ratio | 未说明 | 未说明 | 最低价产品数量/占比，格式 "0/0" | documentation | sorftime-official-keywords |
| search_result_of_fp_trend | 未说明 | 未说明 | 首页历史趋势扁平数组：月份、平均星级、平均评价数、平均价格、无星级产品数。 | documentation | sorftime-official-keywords |
| associated_with_category | 未说明 | 未说明 | 关联子类目 node id 数组。 | documentation | sorftime-official-keywords |
| associated_with_category_detail | 未说明 | 未说明 | 关联类目结构化对象数组，含类目名与 node_id。（二维数组，每个元素 18 列：第 1 列 node_id、第 2 列类目名，其余 16 列为数值，返回未标注各列语义） | documentation | sorftime-official-keywords |
| search_volume_yearly | 未说明 | 未说明 | 年度搜索量扁平数组（近 3 年）。 | documentation | sorftime-official-keywords |
| page_estimate_daily_sales | 未说明 | 未说明 | 扁平数组：进入第 1/2/3 页所需的预估日销量。（含第 1/2/3 页三组） | documentation | sorftime-official-keywords |
| page_estimate_ad_budget | 未说明 | 未说明 | 扁平数组：预估每日广告预算，第 1/2/3 页三组。数值单位为 USD（主货币单位，非美分）。 | documentation | sorftime-official-keywords |
| cpo | 未说明 | 未说明 | 每单成本（Cost Per Order）。 | documentation | sorftime-official-keywords |
| cpo_range | 未说明 | 未说明 | CPO 区间 min-max。 | documentation | sorftime-official-keywords |
| pit_competition_of_fp | 未说明 | 未说明 | 首页坑位竞争数组，每项格式：类型,ASIN数量,坑位数量,比值。（元素格式 `总坑位/自然位/广告位,ASIN数量,坑位数量,比值`） | documentation | sorftime-official-keywords |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "keyword": "power bank",
  "keyword_cn_name": "电力银行",
  "images": ["https://m.media-amazon.com/images/I/71gH0eRJcFL._AC_UY218_.jpg", "..."],
  "weekly_search_rank": 249,
  "rank_change_of_weekly": -63,
  "update": "20261007",
  "monthly_search_volume": 1279934,
  "search_conversion_rate": 1.08,
  "search_conversion_rate_90d": 7.78,
  "click_conversion_rate_90d": 0.0,
  "click_90d": 0,
  "sales_volume_90d": 46911,
  "word_count": 2,
  "cpc": 1.51,
  "cpc_range": "1-1.75",
  "share_click_rate": 17.83,
  "share_conversion_rate": 15.48,
  "top3_asin": ["B0CB1FW5FC,10.46%,8.39%", "B0GQH1QHDH,4.19%,3.90%", "B0GHQR4ZKG,3.18%,3.19%"],
  "top3_brand": ["INIU", "Anker", "Miady"],
  "top3_category": ["Wireless", "Lawn and Garden", "Electronics"],
  "peak_season": "11月",
  "search_result_first_page_stats": {
    "product_count": 100,
    "organic_count": 20,
    "ad_count": 5,
    "organic_non_top100_ratio": 44.44,
    "organic_low_review_ratio": "20.00|20.00|25.00",
    "ad_low_review_ratio": "100.00|100.00|100.00",
    "no_rating_count": 0,
    "avg_rating": 4.46,
    "avg_review_count": 0,
    "coupon_product_ratio": "4/4.00",
    "hijacked_product_ratio": "9/9.00",
    "min_price_product_ratio": "0/0"
  },
  "search_result_of_fp_trend": null,
  "associated_with_category": ["3398681", "2407762011", "..."],
  "associated_with_category_detail": [["3398681", "Battery Chargers", 8243, 195.11, 264.26, 64.0, 23.78, 4.44, 11.0, 0.67, 53, 63.92, 0, 71.99, 9.0, 1.5, 29.03, 62.0], ["..."]],
  "search_volume_yearly": ["2024", "10556373", "2025", "11932674", "2026", "8895497"],
  "page_estimate_daily_sales": ["第1页", "287", "第2页", "109", "第3页", "47"],
  "page_estimate_ad_budget": ["第1页", "557031", "第2页", "211555", "第3页", "91221"],
  "cpo": -1.0,
  "cpo_range": "0-0",
  "pit_competition_of_fp": ["总坑位,1373,190,7.23", "自然位,589,133,4.43", "广告位,984,111,8.86"]
}
```

##### `keyword_search_results` — 关键词搜索结果

- id: `sorftime-legacy:keyword_search_results`
- 说明: 查询亚马逊电商平台上热搜关键词搜索结果自然位产品清单。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-keywords](https://open.sorftime.com/mcp)
- 来源: sorftime-official-keywords、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（4）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | String | true | 要查询的关键词。 | documentation | sorftime-official-keywords |
| keyword_support_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-keywords |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-keywords |
| position_type | Number | false | 曝光位置类型。0：全部，1：仅自然位（默认），2：仅广告位。 | documentation | sorftime-official-keywords |

**MCP 响应字段（9）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | 未说明 | 未说明 | 商品 ASIN。 | documentation | sorftime-official-keywords |
| price | 未说明 | 未说明 | 商品价格，以整数表示（如 1537 即 USD 15.37，即以美分为单位）。 | documentation | sorftime-official-keywords |
| title | 未说明 | 未说明 | 商品标题。 | documentation | sorftime-official-keywords |
| monthly_sales_volume | 未说明 | 未说明 | 该商品的月销量。 | documentation | sorftime-official-keywords |
| monthly_sales_volume_share_in_top100 | 未说明 | 未说明 | 该商品的月销量占该关键词搜索结果 Top-100 中的份额。 | documentation | sorftime-official-keywords |
| brand | 未说明 | 未说明 | 商品品牌。 | documentation | sorftime-official-keywords |
| seller | 未说明 | 未说明 | 商品卖家。 | documentation | sorftime-official-keywords |
| rating | 未说明 | 未说明 | 产品星级。 | documentation | sorftime-official-keywords |
| rating_count | 未说明 | 未说明 | 产品评价数量。 | documentation | sorftime-official-keywords |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "asin": "B079VP6DH5",
  "price": 45.80,
  "title": "Bounty Paper Towels Quick Size, White, 16 Family Rolls = 40 Regular Rolls",
  "monthly_sales_volume": 406927,
  "monthly_sales_volume_share_in_top100": "13.45%",
  "brand": "Bounty",
  "seller": "Amazon",
  "rating": 4.6,
  "rating_count":1896
}
```

##### `keyword_trend` — 关键词历史趋势

- id: `sorftime-legacy:keyword_trend`
- 说明: 查询亚马逊热词历史趋势，支持搜索量、搜索排名与 CPC 竞价趋势。按周趋势返回数据，调用消耗10；按月趋势返回数据，调用消耗5。
- 单次调用计费: 每次调用消耗：按周（type=1）10；按月（type=2，默认）5（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-keywords](https://open.sorftime.com/mcp)
- 来源: sorftime-official-keywords、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | String | true | 要查询的关键词。 | documentation | sorftime-official-keywords |
| keyword_support_site | String | false | 亚马逊商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-keywords |
| type | Integer | false | 粒度：1=按周（消耗 10，无 CPC 趋势）；2=按月（消耗 5，默认）。注意：MCP 的 type 与 API 相反（API：1=月，2=周），MCP 会自动映射。 | documentation | sorftime-official-keywords |

**MCP 响应字段（4）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | 未说明 | 未说明 | ABA 关键词。 | documentation | sorftime-official-keywords |
| search_volume_trend | 未说明 | 未说明 | 扁平数组 [周期,数值,周期,数值...]。按月：yyyyMM；按周：yyyyMMdd（周起始日期）。数值为该关键词搜索量。（元素均为字符串；按月扁平键值数组，偶数位为月份 yyyyMM、奇数位为该月搜索量） | documentation | sorftime-official-keywords |
| rank_trend | 未说明 | 未说明 | ABA 搜索排名趋势，扁平数组，格式同 search_volume_trend。数值越小排名越靠前。（元素均为字符串；数值越小排名越靠前） | documentation | sorftime-official-keywords |
| cpc_trend | 未说明 | 未说明 | CPC 趋势四元组数组：[yyyyMM, cpc, minCpc, maxCpc...]。仅当 type=2（按月）时返回。 | documentation | sorftime-official-keywords |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "keyword": "pens",
  "search_volume_trend": ["202103", "616760", "202104", "637531", "202105", "631610", "202106", "585085", "202107", "669237", "..."],
  "rank_trend": ["202103", "346", "202104", "281", "202105", "294", "202106", "331", "202107", "209", "..."],
  "cpc_trend": ["202203", "1.37", "202204", "1.22", "202205", "2.04", "202206", "1.35", "202207", "9.03", "..."]
}
```

##### `keyword_extends` — 查延伸关键词

- id: `sorftime-legacy:keyword_extends`
- 说明: 查询亚马逊电商平台上热搜关键词的延伸词关键词，可用于卖家查询相关关键词、发现长尾词或挖掘个性化需求。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-keywords](https://open.sorftime.com/mcp)
- 来源: sorftime-official-keywords、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | String | true | 要查询的关键词。 | documentation | sorftime-official-keywords |
| keyword_support_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-keywords |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-keywords |

**MCP 响应字段（6）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | 未说明 | 未说明 | 拓展关键词文本。 | documentation | sorftime-official-keywords |
| weekly_search_volume | 未说明 | 未说明 | 周搜索量。 | documentation | sorftime-official-keywords |
| weekly_search_rank | 未说明 | 未说明 | 周搜索量排名。 | documentation | sorftime-official-keywords |
| monthly_search_volume | 未说明 | 未说明 | 月搜索量。 | documentation | sorftime-official-keywords |
| recommended_cpc_bid | 未说明 | 未说明 | 推荐 CPC 出价（字符串，USD）。 | documentation | sorftime-official-keywords |
| seasonality | 未说明 | 未说明 | 季节性描述文本，包含搜索量的旺季月份。 | documentation | sorftime-official-keywords |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "keyword": "paper towel",
  "weekly_search_volume": 66620,
  "weekly_search_rank": 2148,
  "monthly_search_volume": 260133,
  "recommended_cpc_bid": "1.04",
  "seasonality": "Peak season of search volume: December"
}
```

##### `favorite_keyword` — 收藏关键词

- id: `sorftime-legacy:favorite_keyword`
- 说明: 在我的亚马逊平台关键词词库中添加关键词收藏。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-keywords](https://open.sorftime.com/mcp)
- 来源: sorftime-official-keywords、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。 写入／变更接口：修改关键词收藏，仅文档展示，未执行、未集成。
- 监控建议: 写入／变更接口，不用于只读监控；仅文档记录。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | String | true | 要加入收藏的关键词。 | documentation | sorftime-official-keywords |
| dict | String | false | 收藏夹文件夹名称。可选；若指定则加入该文件夹；否则加入默认文件夹。 | documentation | sorftime-official-keywords |
| keyword_support_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-keywords |

**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**官方摘录返回示例（原文，不是完整 schema）**

```text
Favorite succeeded.
```

##### `change_favorite_keyword` — 移动收藏关键词

- id: `sorftime-legacy:change_favorite_keyword`
- 说明: 移动我的亚马逊平台关键词词库中收藏的关键词到指定收藏夹，如果收藏夹不存在会新建。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-keywords](https://open.sorftime.com/mcp)
- 来源: sorftime-official-keywords、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。 写入／变更接口：修改关键词收藏，仅文档展示，未执行、未集成。
- 监控建议: 写入／变更接口，不用于只读监控；仅文档记录。

**MCP 请求字段（4）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | String | true | 要移动的关键词。 | documentation | sorftime-official-keywords |
| to_dict | String | true | 目标文件夹名称；若不存在将自动创建。 | documentation | sorftime-official-keywords |
| from_dict | String | false | 源文件夹名称。可选；若指定则从该源文件夹中移动。 | documentation | sorftime-official-keywords |
| keyword_support_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-keywords |

**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**官方摘录返回示例（原文，不是完整 schema）**

```text
Operation succeeded.
```

##### `del_favorite_keyword` — 删除收藏关键词

- id: `sorftime-legacy:del_favorite_keyword`
- 说明: 删除我的亚马逊平台关键词词库中收藏的指定关键词。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-keywords](https://open.sorftime.com/mcp)
- 来源: sorftime-official-keywords、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。 写入／变更接口：修改关键词收藏，仅文档展示，未执行、未集成。
- 监控建议: 写入／变更接口，不用于只读监控；仅文档记录。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | String | true | 要删除的关键词。 | documentation | sorftime-official-keywords |
| dict | String | false | 收藏夹文件夹名称。可选；若指定则删除该文件夹下的关键词；否则从默认文件夹中删除。 | documentation | sorftime-official-keywords |
| keyword_support_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-keywords |

**MCP 响应字段（0）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|


**官方摘录返回示例（原文，不是完整 schema）**

```text
Operation succeeded.
```

##### `get_favorite_keyword_dict` — 查询收藏夹列表

- id: `sorftime-legacy:get_favorite_keyword_dict`
- 说明: 查询我的亚马逊平台关键词词库的收藏夹列表。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-keywords](https://open.sorftime.com/mcp)
- 来源: sorftime-official-keywords、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword_support_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-keywords |
| page | Number | false | 查询结果的页码。默认 1，每页返回 100 条记录。 | documentation | sorftime-official-keywords |

**MCP 响应字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| data | 未说明 | 未说明 | 文件夹名字符串数组，即当前账号下所有关键词收藏夹文件夹名称的列表。 | documentation | sorftime-official-keywords |
| code | 未说明 | 未说明 | API 状态码；0 表示成功。 | documentation | sorftime-official-keywords |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "data": ["Test", "test_dict"],
  "code": 0
}
```

##### `get_favorite_keyword` — 查询收藏关键词

- id: `sorftime-legacy:get_favorite_keyword`
- 说明: 查询我的亚马逊平台关键词词库的词。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-keywords](https://open.sorftime.com/mcp)
- 来源: sorftime-official-keywords、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| dict | String | false | 收藏夹文件夹名称。可选；若指定则查询该文件夹下的关键词；传 `all` 表示查询所有关键词。 | documentation | sorftime-official-keywords |
| keyword_support_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-keywords |
| page | Number | false | 查询结果的页码。默认 1，每页返回 50 条记录。 | documentation | sorftime-official-keywords |

**MCP 响应字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| data | 未说明 | 未说明 | 关键词字符串数组，即当前文件夹（或所有文件夹）下被收藏的关键词列表。 | documentation | sorftime-official-keywords |
| code | 未说明 | 未说明 | API 状态码；0 表示成功。 | documentation | sorftime-official-keywords |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "data": ["Test", "power bank"],
  "code": 0
}
```

##### `keyword_list` — 实时热搜关键词榜

- id: `sorftime-legacy:keyword_list`
- 说明: 查询亚马逊电商平台上实时热搜关键词榜，按周搜索量排序。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-keywords](https://open.sorftime.com/mcp)
- 来源: sorftime-official-keywords、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（6）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword_support_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-keywords |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-keywords |
| rank_min | Number | false | 可选：筛选周搜索量排名大于等于该值的关键词。 | documentation | sorftime-official-keywords |
| rank_max | Number | false | 可选：筛选周搜索量排名小于等于该值的关键词。 | documentation | sorftime-official-keywords |
| search_volume_min | Number | false | 可选：筛选月搜索量大于等于该值的关键词。 | documentation | sorftime-official-keywords |
| search_volume_max | Number | false | 可选：筛选月搜索量小于等于该值的关键词。 | documentation | sorftime-official-keywords |

**MCP 响应字段（14）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | 未说明 | 未说明 | 热门关键词文本。 | documentation | sorftime-official-keywords |
| keyword_cn | 未说明 | 未说明 | 关键词的中文翻译。 | documentation | sorftime-official-keywords |
| data_update_time | 未说明 | 未说明 | 该关键词的数据更新时间，格式 yyyyMMdd。 | documentation | sorftime-official-keywords |
| weekly_search_rank | 未说明 | 未说明 | 周搜索量排名。 | documentation | sorftime-official-keywords |
| search_volume_30d | 未说明 | 未说明 | 近 30 天搜索量。 | documentation | sorftime-official-keywords |
| purchase_volume_after_search_90d | 未说明 | 未说明 | 近 90 天搜索后购买量；-1 表示无数据。 | documentation | sorftime-official-keywords |
| click_volume_90d | 未说明 | 未说明 | 近 90 天点击量；目前仅支持 US 站点，无值时显示 -1。 | documentation | sorftime-official-keywords |
| search_conversion_rate_90d | 未说明 | 未说明 | 近 90 天搜索转化率；目前仅支持 US 站点，无值时显示 -1。 | documentation | sorftime-official-keywords |
| click_conversion_rate_90d | 未说明 | 未说明 | 近 90 天点击转化率；目前仅支持 US 站点，无值时显示 -1。 | documentation | sorftime-official-keywords |
| cpc_exact_bid | 未说明 | 未说明 | 参考 CPC 精确匹配出价。 | documentation | sorftime-official-keywords |
| cpc_exact_bid_range | 未说明 | 未说明 | CPC 精确匹配出价区间数组，[min, max]。 | documentation | sorftime-official-keywords |
| top3_product_click_share | 未说明 | 未说明 | 搜索结果中 Top-3 商品的点击占比（百分比）。 | documentation | sorftime-official-keywords |
| top3_product_conversion_share | 未说明 | 未说明 | 搜索结果中 Top-3 商品的转化占比（百分比）。 | documentation | sorftime-official-keywords |
| peak_season | 未说明 | 未说明 | 搜索量的旺季月份；"均衡" 表示全年无明显旺季。 | documentation | sorftime-official-keywords |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "keyword": "needoh",
  "keyword_cn": "尼多",
  "data_update_time": "20260713",
  "weekly_search_rank": 5,
  "search_volume_30d": 2918188,
  "purchase_volume_after_search_90d": -1,
  "click_volume_90d": 0,
  "search_conversion_rate_90d": -1.0,
  "click_conversion_rate_90d": -1.0,
  "cpc_exact_bid": 36,
  "cpc_exact_bid_range": [32, 49],
  "top3_product_click_share": 18.68,
  "top3_product_conversion_share": 5.04,
  "peak_season": "Balanced"
}
```

##### `keyword_list_from_history` — 历史热搜关键词榜

- id: `sorftime-legacy:keyword_list_from_history`
- 说明: 查询亚马逊电商平台上历史日期的热搜关键词榜，按周搜索量排序。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-keywords](https://open.sorftime.com/mcp)
- 来源: sorftime-official-keywords、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（7）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| date | String | true | 要查询的日期，格式 yyyy-MM-dd；最早支持 2025-03-04。 | documentation | sorftime-official-keywords |
| keyword_support_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-keywords |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-keywords |
| rank_min | Number | false | 可选：筛选周搜索量排名大于等于该值的关键词。 | documentation | sorftime-official-keywords |
| rank_max | Number | false | 可选：筛选周搜索量排名小于等于该值的关键词。 | documentation | sorftime-official-keywords |
| search_volume_min | Number | false | 可选：筛选月搜索量大于等于该值的关键词。 | documentation | sorftime-official-keywords |
| search_volume_max | Number | false | 可选：筛选月搜索量小于等于该值的关键词。 | documentation | sorftime-official-keywords |

**MCP 响应字段（14）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | 未说明 | 未说明 | 热门关键词文本。 | documentation | sorftime-official-keywords |
| keyword_cn | 未说明 | 未说明 | 关键词的中文翻译。 | documentation | sorftime-official-keywords |
| data_update_time | 未说明 | 未说明 | 该关键词的数据更新时间，格式 yyyyMMdd。 | documentation | sorftime-official-keywords |
| weekly_search_rank | 未说明 | 未说明 | 周搜索量排名。 | documentation | sorftime-official-keywords |
| search_volume_30d | 未说明 | 未说明 | 近 30 天搜索量。 | documentation | sorftime-official-keywords |
| purchase_volume_after_search_90d | 未说明 | 未说明 | 近 90 天搜索后购买量；-1 表示无数据。 | documentation | sorftime-official-keywords |
| click_volume_90d | 未说明 | 未说明 | 近 90 天点击量；目前仅支持 US 站点，无值时显示 -1。 | documentation | sorftime-official-keywords |
| search_conversion_rate_90d | 未说明 | 未说明 | 近 90 天搜索转化率；目前仅支持 US 站点，无值时显示 -1。 | documentation | sorftime-official-keywords |
| click_conversion_rate_90d | 未说明 | 未说明 | 近 90 天点击转化率；目前仅支持 US 站点，无值时显示 -1。 | documentation | sorftime-official-keywords |
| cpc_exact_bid | 未说明 | 未说明 | 参考 CPC 精确匹配出价。 | documentation | sorftime-official-keywords |
| cpc_exact_bid_range | 未说明 | 未说明 | CPC 精确匹配出价区间数组，[min, max]。 | documentation | sorftime-official-keywords |
| top3_product_click_share | 未说明 | 未说明 | 搜索结果中 Top-3 商品的点击占比（百分比）。 | documentation | sorftime-official-keywords |
| top3_product_conversion_share | 未说明 | 未说明 | 搜索结果中 Top-3 商品的转化占比（百分比）。 | documentation | sorftime-official-keywords |
| peak_season | 未说明 | 未说明 | 搜索量的旺季月份；"均衡" 表示全年无明显旺季。 | documentation | sorftime-official-keywords |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "keyword": "tinnitus relief for ringing ears",
  "keyword_cn": "耳鸣缓解耳鸣",
  "data_update_time": "20250722",
  "weekly_search_rank": 2,
  "search_volume_30d": 3408470,
  "purchase_volume_after_search_90d": -1,
  "click_volume_90d": 0,
  "search_conversion_rate_90d": -1.0,
  "click_conversion_rate_90d": -1.0,
  "cpc_exact_bid": 201,
  "cpc_exact_bid_range": [103, 252],
  "top3_product_click_share": 26.76,
  "top3_product_conversion_share": 3.03,
  "peak_season": "December, January"
}
```

##### `seller_search` — 搜索卖家

- id: `sorftime-legacy:seller_search`
- 说明: 多维度筛选搜索亚马逊卖家，支持按类目、产品数、品牌数、销量、价格、履约方式、上线时间等条件组合筛选。
- 单次调用计费: 每次调用消耗：2（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-sellers](https://open.sorftime.com/mcp)
- 来源: sorftime-official-sellers、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（46）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| node_id | String | false | 可选：基于类目查询卖家（不限为细分类目）。示例：3743561。 | documentation | sorftime-official-sellers |
| is_chinese_seller | Integer | false | 可选：限定卖家为中国卖家（值为1）或非中国卖家（值为2），默认0。 | documentation | sorftime-official-sellers |
| total_product_count_min | Integer | false | 可选：筛选总产品数大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| total_product_count_max | Integer | false | 可选：筛选总产品数小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| total_brand_count_min | Integer | false | 可选：筛选总品牌数量大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| total_brand_count_max | Integer | false | 可选：筛选总品牌数量小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| product_count_min | Integer | false | 可选：筛选卖进细分类目 Top100（Best Seller）的产品数量大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| product_count_max | Integer | false | 可选：筛选卖进细分类目 Top100（Best Seller）的产品数量小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| brand_count_min | Integer | false | 可选：筛选卖进细分类目 Top100 产品的品牌数量大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| brand_count_max | Integer | false | 可选：筛选卖进细分类目 Top100 产品的品牌数量小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| product_count_ratio_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选卖进细分类目 Top100 产品数占比大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| product_count_ratio_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选卖进细分类目 Top100 产品数占比小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| monthly_sale_count_min | Integer | false | 可选：筛选预计月总销量大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| monthly_sale_count_max | Integer | false | 可选：筛选预计月总销量小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| listing_monthly_sale_amount_min | Integer | false | 可选：筛选 Listing 月销额大于等于该值的卖家，单位为当地货币最小单位（如美国站为美分）。 | documentation | sorftime-official-sellers |
| listing_monthly_sale_amount_max | Integer | false | 可选：筛选 Listing 月销额小于等于该值的卖家，单位为当地货币最小单位（如美国站为美分）。 | documentation | sorftime-official-sellers |
| category_count_min | Integer | false | 可选：筛选运营品类数大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| category_count_max | Integer | false | 可选：筛选运营品类数小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| sub_category_count_min | Integer | false | 可选：筛选运营细分品类数大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| sub_category_count_max | Integer | false | 可选：筛选运营细分品类数小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| fbm_product_count_min | Integer | false | 可选：筛选 FBM 产品数大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| fbm_product_count_max | Integer | false | 可选：筛选 FBM 产品数小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| a_plus_product_count_min | Integer | false | 可选：筛选有 A+ 产品数大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| a_plus_product_count_max | Integer | false | 可选：筛选有 A+ 产品数小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| no_brand_product_count_min | Integer | false | 可选：筛选无品牌产品数大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| no_brand_product_count_max | Integer | false | 可选：筛选无品牌产品数小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| no_brand_product_count_ratio_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选无品牌产品数占比大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| no_brand_product_count_ratio_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选无品牌产品数占比小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| no_brand_product_monthly_sales_min | Integer | false | 可选：筛选无品牌产品 Listing 月销量大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| no_brand_product_monthly_sales_max | Integer | false | 可选：筛选无品牌产品 Listing 月销量小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| no_brand_product_sales_ratio_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选无品牌产品销量占比大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| no_brand_product_sales_ratio_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选无品牌产品销量占比小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| average_price_min | Integer | false | 可选：筛选产品平均价格大于等于该值的卖家，单位为当地货币最小单位（如美国站为美分）。 | documentation | sorftime-official-sellers |
| average_price_max | Integer | false | 可选：筛选产品平均价格小于等于该值的卖家，单位为当地货币最小单位（如美国站为美分）。 | documentation | sorftime-official-sellers |
| average_ratings_count_min | Integer | false | 可选：筛选产品平均评价数大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| average_ratings_count_max | Integer | false | 可选：筛选产品平均评价数小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| total_variation_count_min | Integer | false | 可选：筛选总变体数量大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| total_variation_count_max | Integer | false | 可选：筛选总变体数量小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| average_variation_count_min | Integer | false | 可选：筛选平均变体数量大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| average_variation_count_max | Integer | false | 可选：筛选平均变体数量小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| seller_online_date_start | String | false | 可选：筛选卖家上线时间不早于该时间的卖家，格式：yyyy-MM-dd。示例：2017-01-01。 | documentation | sorftime-official-sellers |
| seller_online_date_end | String | false | 可选：筛选卖家上线时间不晚于该时间的卖家，格式：yyyy-MM-dd。示例：2020-12-31。 | documentation | sorftime-official-sellers |
| feedback_count_min | Integer | false | 可选：筛选 Feedback 数量大于等于该值的卖家。 | documentation | sorftime-official-sellers |
| feedback_count_max | Integer | false | 可选：筛选 Feedback 数量小于等于该值的卖家。 | documentation | sorftime-official-sellers |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-sellers |
| amz_seller_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX。 | documentation | sorftime-official-sellers |

**MCP 响应字段（26）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| seller_id | 未说明 | 未说明 | 卖家 ID。 | documentation | sorftime-official-sellers |
| seller_name | 未说明 | 未说明 | 卖家名称。 | documentation | sorftime-official-sellers |
| photo | 未说明 | 未说明 | 卖家头像/主图链接。 | documentation | sorftime-official-sellers |
| seller_online_date | 未说明 | 未说明 | 卖家上线时间，格式：yyyy-MM-dd。 | documentation | sorftime-official-sellers |
| seller_nationality | 未说明 | 未说明 | 卖家国籍/地区；未知时返回空字符串。 | documentation | sorftime-official-sellers |
| total_product_count | 未说明 | 未说明 | 卖家总产品数。 | documentation | sorftime-official-sellers |
| total_brand_count | 未说明 | 未说明 | 卖家总品牌数量。 | documentation | sorftime-official-sellers |
| product_count | 未说明 | 未说明 | 卖家卖进细分类目 Top100（Best Seller）的产品数量。 | documentation | sorftime-official-sellers |
| brand_count | 未说明 | 未说明 | 卖家卖进细分类目 Top100 产品的品牌数量。 | documentation | sorftime-official-sellers |
| product_count_ratio | 未说明 | 未说明 | 卖家卖进细分类目 Top100 产品数占比，单位：%。 | documentation | sorftime-official-sellers |
| monthly_sale_count | 未说明 | 未说明 | 卖家预计月总销量（卖进 Top100 产品口径）。 | documentation | sorftime-official-sellers |
| listing_monthly_sale_amount | 未说明 | 未说明 | 卖家 Listing 月销额，单位为当地货币最小单位（如美国站为美分）。 | documentation | sorftime-official-sellers |
| category_count | 未说明 | 未说明 | 卖家运营品类数。 | documentation | sorftime-official-sellers |
| sub_category_count | 未说明 | 未说明 | 卖家运营细分品类数。 | documentation | sorftime-official-sellers |
| fbm_product_count | 未说明 | 未说明 | 卖家 FBM 产品数。 | documentation | sorftime-official-sellers |
| a_plus_product_count | 未说明 | 未说明 | 卖家有 A+ 产品数。 | documentation | sorftime-official-sellers |
| no_brand_product_count | 未说明 | 未说明 | 卖家无品牌产品数。 | documentation | sorftime-official-sellers |
| no_brand_product_count_ratio | 未说明 | 未说明 | 卖家无品牌产品数占比，单位：%。 | documentation | sorftime-official-sellers |
| no_brand_product_monthly_sales | 未说明 | 未说明 | 卖家无品牌产品 Listing 月销量。 | documentation | sorftime-official-sellers |
| no_brand_product_sales_ratio | 未说明 | 未说明 | 卖家无品牌产品销量占比，单位：%。 | documentation | sorftime-official-sellers |
| average_price | 未说明 | 未说明 | 卖家产品平均价格，单位为当地货币最小单位（如美国站为美分）。 | documentation | sorftime-official-sellers |
| average_ratings_count | 未说明 | 未说明 | 卖家产品平均评价数。 | documentation | sorftime-official-sellers |
| total_variation_count | 未说明 | 未说明 | 卖家总变体数量。 | documentation | sorftime-official-sellers |
| average_variation_count | 未说明 | 未说明 | 卖家平均变体数量。 | documentation | sorftime-official-sellers |
| top3_product_sales_ratio | 未说明 | 未说明 | 卖家头部产品销量占比（销量前 3 个产品），单位：%。 | documentation | sorftime-official-sellers |
| feedback_count | 未说明 | 未说明 | 卖家 Feedback 数量。 | documentation | sorftime-official-sellers |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "seller_id": "A3F4X5G6H7I8J9",
  "seller_name": "AnkerDirect",
  "photo": "https://...",
  "seller_online_date": "2017-10-12",
  "seller_nationality": "德国",
  "total_product_count": 334624,
  "total_brand_count": 435,
  "product_count": 900,
  "brand_count": 435,
  "product_count_ratio": 0.27,
  "monthly_sale_count": 9349,
  "listing_monthly_sale_amount": 55894668,
  "category_count": 25,
  "sub_category_count": 467,
  "fbm_product_count": 145,
  "a_plus_product_count": 72,
  "no_brand_product_count": 2,
  "no_brand_product_count_ratio": 0.22,
  "no_brand_product_monthly_sales": 10,
  "no_brand_product_sales_ratio": 0.11,
  "average_price": 5750,
  "average_ratings_count": 646,
  "total_variation_count": 735,
  "average_variation_count": 1,
  "top3_product_sales_ratio": 23.05,
  "feedback_count": 43012
}
```

##### `seller_search_from_name` — 按名称搜索卖家

- id: `sorftime-legacy:seller_search_from_name`
- 说明: 查询亚马逊卖家，支持按卖家名称（默认）、ASIN、品牌名称三种方式查询，均为单值查询。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-sellers](https://open.sorftime.com/mcp)
- 来源: sorftime-official-sellers、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（4）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| query_type | Integer | true | 查询方式：1=按卖家名称查卖家（默认），2=按 ASIN 查卖家，3=按品牌名称查卖家。<br>示例：1 | documentation | sorftime-official-sellers |
| name | String | true | 查询关键词（单值），填写内容随 query_type 变化：query_type=1 时填卖家全称，不区分大小写，示例：AnkerDirect；query_type=2 时填产品 ASIN，查询该产品的卖家，示例：B08N5WRWNW；query_type=3 时填品牌名称，查询经营该品牌的卖家，示例：Anker。<br>示例：AnkerDirect | documentation | sorftime-official-sellers |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。<br>示例：1 | documentation | sorftime-official-sellers |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、CA、JP、ES、IT、MX。<br>示例：US | documentation | sorftime-official-sellers |

**MCP 响应字段（26）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| seller_id | 未说明 | 未说明 | 卖家 ID。 | documentation | sorftime-official-sellers |
| seller_name | 未说明 | 未说明 | 卖家名称。 | documentation | sorftime-official-sellers |
| photo | 未说明 | 未说明 | 卖家头像/主图链接。 | documentation | sorftime-official-sellers |
| seller_online_date | 未说明 | 未说明 | 卖家上线时间，格式：yyyy-MM-dd。 | documentation | sorftime-official-sellers |
| seller_nationality | 未说明 | 未说明 | 卖家国籍/地区；未知时返回空字符串。 | documentation | sorftime-official-sellers |
| total_product_count | 未说明 | 未说明 | 卖家总产品数。 | documentation | sorftime-official-sellers |
| total_brand_count | 未说明 | 未说明 | 卖家总品牌数量。 | documentation | sorftime-official-sellers |
| product_count | 未说明 | 未说明 | 卖家卖进细分类目 Top100（Best Seller）的产品数量。 | documentation | sorftime-official-sellers |
| brand_count | 未说明 | 未说明 | 卖家卖进细分类目 Top100 产品的品牌数量。 | documentation | sorftime-official-sellers |
| product_count_ratio | 未说明 | 未说明 | 卖家卖进细分类目 Top100 产品数占比，单位：%。 | documentation | sorftime-official-sellers |
| monthly_sale_count | 未说明 | 未说明 | 卖家预计月总销量（卖进 Top100 产品口径）。 | documentation | sorftime-official-sellers |
| listing_monthly_sale_amount | 未说明 | 未说明 | 卖家 Listing 月销额，单位为当地货币。 | documentation | sorftime-official-sellers |
| category_count | 未说明 | 未说明 | 卖家运营品类数。 | documentation | sorftime-official-sellers |
| sub_category_count | 未说明 | 未说明 | 卖家运营细分品类数。 | documentation | sorftime-official-sellers |
| fbm_product_count | 未说明 | 未说明 | 卖家 FBM 产品数。 | documentation | sorftime-official-sellers |
| a_plus_product_count | 未说明 | 未说明 | 卖家有 A+ 产品数。 | documentation | sorftime-official-sellers |
| no_brand_product_count | 未说明 | 未说明 | 卖家无品牌产品数。 | documentation | sorftime-official-sellers |
| no_brand_product_count_ratio | 未说明 | 未说明 | 卖家无品牌产品数占比，单位：%。 | documentation | sorftime-official-sellers |
| no_brand_product_monthly_sales | 未说明 | 未说明 | 卖家无品牌产品 Listing 月销量。 | documentation | sorftime-official-sellers |
| no_brand_product_sales_ratio | 未说明 | 未说明 | 卖家无品牌产品销量占比，单位：%。 | documentation | sorftime-official-sellers |
| average_price | 未说明 | 未说明 | 卖家产品平均价格，单位为当地货币。 | documentation | sorftime-official-sellers |
| average_ratings_count | 未说明 | 未说明 | 卖家产品平均评价数。 | documentation | sorftime-official-sellers |
| total_variation_count | 未说明 | 未说明 | 卖家总变体数量。 | documentation | sorftime-official-sellers |
| average_variation_count | 未说明 | 未说明 | 卖家平均变体数量。 | documentation | sorftime-official-sellers |
| top3_product_sales_ratio | 未说明 | 未说明 | 卖家头部产品销量占比（销量前 3 个产品），单位：%。 | documentation | sorftime-official-sellers |
| feedback_count | 未说明 | 未说明 | 卖家 Feedback 数量。 | documentation | sorftime-official-sellers |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "seller_id": "A3F4X5G6H7I8J9",
  "seller_name": "AnkerDirect",
  "photo": "https://...",
  "seller_online_date": "2017-10-12",
  "seller_nationality": "德国",
  "total_product_count": 334624,
  "total_brand_count": 435,
  "product_count": 900,
  "brand_count": 435,
  "product_count_ratio": 0.27,
  "monthly_sale_count": 9349,
  "listing_monthly_sale_amount": 55894668,
  "category_count": 25,
  "sub_category_count": 467,
  "fbm_product_count": 145,
  "a_plus_product_count": 72,
  "no_brand_product_count": 2,
  "no_brand_product_count_ratio": 0.22,
  "no_brand_product_monthly_sales": 10,
  "no_brand_product_sales_ratio": 0.11,
  "average_price": 5750,
  "average_ratings_count": 646,
  "total_variation_count": 735,
  "average_variation_count": 1,
  "top3_product_sales_ratio": 23.05,
  "feedback_count": 43012
}
```

##### `category_trend` — 类目市场趋势

- id: `sorftime-legacy:category_trend`
- 说明: 查询亚马逊电商平台细分类目市场趋势数据，基于类目 Top100 产品统计。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-categories](https://open.sorftime.com/mcp)
- 来源: sorftime-official-categories、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| node_id | String | true | 要查询的子类目 node_id；数据类型：string。 | documentation | sorftime-official-categories |
| trend_index | String | false | 趋势类型。允许值：SalesCount、BrandProductCount、SellerProductCount、AvgPrice、AvgRatingCount、AvgScore、NewProductSalesAmountShare、AmazonSalesAmountShare、Top3ProductSalesAmountShare、Top3BrandSalesAmountShare、Top3SellerSalesAmountShare；默认 SalesCount。 | documentation | sorftime-official-categories |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-categories |

**MCP 响应字段（1）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| category_monthly_sales_volume_trend | 未说明 | 未说明 | 子类目月度趋势点数组；每个元素为 "yyyy-MM=N" 格式的文本。 | documentation | sorftime-official-categories |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "category_monthly_sales_volume_trend": [
    "2024-07=1119452",
    "2024-08=868779",
    "2024-09=849722",
    "2025-06=1270071",
    "2026-07=413337"
  ]
}
```

##### `category_name_search` — 类目名称搜索

- id: `sorftime-legacy:category_name_search`
- 说明: 基于名称查询亚马逊电商平台细分类目市场，返回相关细分类目的nodeid和name。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-categories](https://open.sorftime.com/mcp)
- 来源: sorftime-official-categories、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| category_name | String | true | 要查询的类目市场名称。 | documentation | sorftime-official-categories |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-categories |

**MCP 响应字段（4）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| node_id | 未说明 | 未说明 | 子类目节点 ID（NodeID），用于后续类目范围内的查询入参。 | documentation | sorftime-official-categories |
| category_name | 未说明 | 未说明 | 子类目名称。 | documentation | sorftime-official-categories |
| [].node_id | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-categories |
| [].category_name | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-categories |

**官方摘录返回示例（原文，不是完整 schema）**

```text
[
  {
    "node_id": "7073960011",
    "category_name": "Portable Power Banks"
  }
]
```

##### `category_report` — 类目实时市场报告

- id: `sorftime-legacy:category_report`
- 说明: 查询亚马逊类目市场统计报告，返回该类目 19 个统计维度字段，包括 Top100 销量与销售额规模、Top3 产品/品牌/卖家垄断占比、品牌清单、卖家清单、价格统计、星级/评价分层、退货率、转化率、平均上架天数等。供 AI agent 判断类目市场是否值得进入、是否过度垄断、是否高退货风险。仅返回统计报告字段，不含产品榜单。数据基于该类目 Top100 产品按月聚合统计。
- 单次调用计费: 每次调用消耗：2（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-categories](https://open.sorftime.com/mcp)
- 来源: sorftime-official-categories、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（4）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| node_id | String | true | 类目 NodeId。示例：7073960011 | documentation | sorftime-official-categories |
| amz_site | String | false | 亚马逊商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-categories |
| query_start | String | false | 查询起始日期，格式 yyyy-MM-dd。可选。结合历史 Top100 产品，最长可用近 2 年。有效跨度：3-40 天。示例：2026-08-01 | documentation | sorftime-official-categories |
| query_date | String | false | 查询结束日期，格式 yyyy-MM-dd。可选。结合历史 Top100 产品，最新可用至当前日期前 2 天。有效跨度：3-40 天。示例：2026-08-10 | documentation | sorftime-official-categories |

**MCP 响应字段（19）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| node_id | 未说明 | 未说明 | 类目 NodeId。 | documentation | sorftime-official-categories |
| top100_monthly_sales_volume | 未说明 | 未说明 | 该类目 Top100 产品的预估月销量合计。 | documentation | sorftime-official-categories |
| top100_monthly_sales_amount | 未说明 | 未说明 | 该类目 Top100 产品的预估月销售额合计（金额为当地货币）。 | documentation | sorftime-official-categories |
| top3_product_sales_volume_share | 未说明 | 未说明 | Top3 产品的月销量占比（%）。 | documentation | sorftime-official-categories |
| brands_list | 未说明 | 未说明 | 品牌清单，二维数组。每项依次为：品牌名、品牌产品数、1 个月新品数、2 个月新品数、3 个月新品数、6 个月新品数、品牌月销量、品牌月销量占比(%)、1 个月新品销量占比(%)、2 个月新品销量占比(%)、3 个月新品销量占比(%)、6 个月新品销量占比(%)。无数据时为空数组。 | documentation | sorftime-official-categories |
| top3_brand_sales_volume_share | 未说明 | 未说明 | Top3 品牌的月销量占比（%）。 | documentation | sorftime-official-categories |
| sellers_list | 未说明 | 未说明 | 卖家清单，二维数组。每项依次为：卖家名、卖家产品数、1 个月新品数、2 个月新品数、3 个月新品数、6 个月新品数、卖家月销量、卖家月销量占比(%)、1 个月新品销量占比(%)、2 个月新品销量占比(%)、3 个月新品销量占比(%)、6 个月新品销量占比(%)。无数据时为空数组。 | documentation | sorftime-official-categories |
| top3_seller_sales_volume_share | 未说明 | 未说明 | Top3 卖家的月销量占比（%）。 | documentation | sorftime-official-categories |
| amazon_owned_sales_volume_share | 未说明 | 未说明 | 亚马逊自营产品的月销量占比（%）。 | documentation | sorftime-official-categories |
| category_products_price | 未说明 | 未说明 | 类目产品价格统计数组：平均售价、最低售价、最高售价、平均利润、单 listing 最高利润、单 listing 最低利润。所有值单位为 USD（主货币单位，非美分）。无数据时为空数组。 | documentation | sorftime-official-categories |
| stars_list | 未说明 | 未说明 | 按星级分组的产品统计，二维数组。每项依次为：星级区间、产品数、月销量占比(%)。无数据时为空数组。 | documentation | sorftime-official-categories |
| ratings_list | 未说明 | 未说明 | 按评论数分组的产品统计，二维数组。每项依次为：评论数区间、产品数、月销量占比(%)。无数据时为空数组。 | documentation | sorftime-official-categories |
| return_rate | 未说明 | 未说明 | 类目平均退货率（%）。不可用时为 null。 | documentation | sorftime-official-categories |
| category_product_number | 未说明 | 未说明 | 该类目下的产品总数。不可用时为 null。 | documentation | sorftime-official-categories |
| order_rate | 未说明 | 未说明 | 各价格区间产品的平均订单转化率。按 3 个值分组：价格起点、价格终点、转化率(%)。不可用时为 null。 | documentation | sorftime-official-categories |
| product_age_avg_days | 未说明 | 未说明 | 类目产品的平均上架天数。不可用时为 null。 | documentation | sorftime-official-categories |
| available_product_count | 未说明 | 未说明 | 类目下有货在售的产品数量。不可用时为 null。 | documentation | sorftime-official-categories |
| conversion_rate | 未说明 | 未说明 | 类目订单转化率（%）。不可用时为 null。 | documentation | sorftime-official-categories |
| avg_listing_days | 未说明 | 未说明 | Top100 产品的平均上架天数。不可用时为 null。 | documentation | sorftime-official-categories |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "node_id": "7073960011",
  "top100_monthly_sales_volume": 887079,
  "top100_monthly_sales_amount": 31602400.43,
  "top3_product_sales_volume_share": 44.16,
  "brands_list": [["INIU", 6, 0, 0, 0, 1, 141233, 15.92, 0.0, 0.0, 0.0, 17.73], ["podoru", 4, 0, 0, 0, 1, 65036, 7.33, 0.0, 0.0, 0.0, 9.69], "..."],
  "top3_brand_sales_volume_share": 0.0,
  "sellers_list": [["Amazon", 8, 0, 0, 0, 0, 122495, 13.81, 0.0, 0.0, 0.0, 0.0], ["Yilupower", 1, 0, 0, 0, 0, 44171, 4.98, 0.0, 0.0, 0.0, 0.0], "..."],
  "top3_seller_sales_volume_share": 41.35,
  "amazon_owned_sales_volume_share": 13.81,
  "category_products_price": [3648, 1019, 22999, 2653, 19819, 495],
  "stars_list": [["0-0.5", 0, 0.0], ["3.51-4", 5, 5.14], ["4.01-4.5", 83, 84.14], ["4.51-5", 12, 10.73], "..."],
  "ratings_list": [["0-50", 1, 0.16], ["51-100", 1, 0.28], ["1001+", 83, 92.47], "..."],
  "return_rate": 0.0,
  "category_product_number": 26100,
  "order_rate": null,
  "product_age_avg_days": 664,
  "available_product_count": 10907,
  "conversion_rate": 4.0,
  "avg_listing_days": 664
}
```

##### `category_keywords` — 类目核心关键词

- id: `sorftime-legacy:category_keywords`
- 说明: 查询亚马逊电商平台细分类目市场的核心关键词。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-categories](https://open.sorftime.com/mcp)
- 来源: sorftime-official-categories、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（3）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| node_id | String | true | 按 nodeid 查询指定子类目市场；数据类型：string。 | documentation | sorftime-official-categories |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-categories |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-categories |

**MCP 响应字段（21）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| keyword | 未说明 | 未说明 | 核心关键词文本。 | documentation | sorftime-official-categories |
| weekly_search_rank | 未说明 | 未说明 | 周搜索量排名（字符串）。 | documentation | sorftime-official-categories |
| weekly_search_volume | 未说明 | 未说明 | 周搜索量（字符串）。 | documentation | sorftime-official-categories |
| weekly_search_rank_change | 未说明 | 未说明 | 周排名变化（字符串）。 | documentation | sorftime-official-categories |
| monthly_search_volume | 未说明 | 未说明 | 月搜索量（字符串）。 | documentation | sorftime-official-categories |
| cpc_exact_bid | 未说明 | 未说明 | CPC 精确匹配出价（字符串，本地货币）。 | documentation | sorftime-official-categories |
| search_volume_peak_season | 未说明 | 未说明 | 搜索量的旺季月份。 | documentation | sorftime-official-categories |
| search_result_first_page_organic_avg_monthly_sales | 未说明 | 未说明 | 搜索结果首页自然商品的月平均销量（字符串）。 | documentation | sorftime-official-categories |
| search_result_second_page_organic_avg_monthly_sales | 未说明 | 未说明 | 搜索结果第二页自然商品的月平均销量（字符串）。 | documentation | sorftime-official-categories |
| search_result_third_page_organic_avg_monthly_sales | 未说明 | 未说明 | 搜索结果第三页自然商品的月平均销量（字符串）。 | documentation | sorftime-official-categories |
| search_result_count | 未说明 | 未说明 | 搜索结果总数（字符串）。 | documentation | sorftime-official-categories |
| search_result_top3_pages_top100_total_monthly_sales | 未说明 | 未说明 | 前 3 页 Top-100 商品月销量合计（字符串）。 | documentation | sorftime-official-categories |
| search_result_top3_pages_organic_avg_monthly_sales | 未说明 | 未说明 | 前 3 页自然商品的月平均销量（字符串）。 | documentation | sorftime-official-categories |
| search_result_top3_pages_avg_price | 未说明 | 未说明 | 前 3 页商品的平均售价（字符串）。 | documentation | sorftime-official-categories |
| search_result_top3_pages_new_product_3m_count_share | 未说明 | 未说明 | 前 3 页中上架 3 个月内新品的数量占比。 | documentation | sorftime-official-categories |
| search_result_top3_pages_new_product_3m_sales_share | 未说明 | 未说明 | 前 3 页中上架 3 个月内新品的销量占比。 | documentation | sorftime-official-categories |
| search_result_top3_pages_amazon_owned_count_share | 未说明 | 未说明 | 前 3 页中 Amazon 自营商品的数量占比。 | documentation | sorftime-official-categories |
| search_result_top3_pages_amazon_owned_sales_share | 未说明 | 未说明 | 前 3 页中 Amazon 自营商品的销量占比。 | documentation | sorftime-official-categories |
| search_result_top3_pages_top3_product_sales_share | 未说明 | 未说明 | 前 3 页中 Top-3 商品的销量占比。 | documentation | sorftime-official-categories |
| search_result_top3_pages_top3_brand_sales_share | 未说明 | 未说明 | 前 3 页中 Top-3 品牌的销量占比。 | documentation | sorftime-official-categories |
| search_result_top3_pages_top3_seller_sales_share | 未说明 | 未说明 | 前 3 页中 Top-3 卖家的销量占比。 | documentation | sorftime-official-categories |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "keyword": "portable charger",
  "weekly_search_rank": "57",
  "weekly_search_volume": "497146",
  "weekly_search_rank_change": "11",
  "monthly_search_volume": "2141226",
  "cpc_exact_bid": "0.91",
  "search_volume_peak_season": "5月",
  "search_result_first_page_organic_avg_monthly_sales": "16580",
  "search_result_second_page_organic_avg_monthly_sales": "18178",
  "search_result_third_page_organic_avg_monthly_sales": "12713",
  "search_result_count": "92383",
  "search_result_top3_pages_top100_total_monthly_sales": "1534059",
  "search_result_top3_pages_organic_avg_monthly_sales": "18834.17",
  "search_result_top3_pages_avg_price": "33.320000",
  "search_result_top3_pages_new_product_3m_count_share": "5.00",
  "search_result_top3_pages_new_product_3m_sales_share": "1.79",
  "search_result_top3_pages_amazon_owned_count_share": "7.00",
  "search_result_top3_pages_amazon_owned_sales_share": "9.22",
  "search_result_top3_pages_top3_product_sales_share": "14.54",
  "search_result_top3_pages_top3_brand_sales_share": "43.11",
  "search_result_top3_pages_top3_seller_sales_share": "7.51"
}
```

##### `category_search_from_product_name` — 按产品名称搜类目

- id: `sorftime-legacy:category_search_from_product_name`
- 说明: 查询与指定商品品类名称（如空气炸锅、手机充电宝）相关的亚马逊子类目市场，结果按销量降序排列。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-categories](https://open.sorftime.com/mcp)
- 来源: sorftime-official-categories、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（20）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| product_name | String | true | 要搜索的产品类目名称（如 air fryer、phone power bank）。 | documentation | sorftime-official-categories |
| month_sales_volume_min | Number | false | 可选：筛选月销量大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| month_sales_volume_max | Number | false | 可选：筛选月销量小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_min | Number | false | 可选：筛选星级大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_max | Number | false | 可选：筛选星级小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_count_min | Number | false | 可选：筛选评论数大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_count_max | Number | false | 可选：筛选评论数小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| price_min | Number | false | 可选：筛选平均售价（本地货币）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| price_max | Number | false | 可选：筛选平均售价（本地货币）小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| seasonal_popular_product | String | false | 可选：筛选旺季为指定月份的子类目。允许值：Both、January、February、March、April、May、June、July、August、September、October、November、December；默认 Both。 | documentation | sorftime-official-categories |
| top3_product_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Top-3 商品销量占比（销量集中度）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| top3_product_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Top-3 商品销量占比小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| amazon_owned_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Amazon 自营销量占比（卖家集中度）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| amazon_owned_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Amazon 自营销量占比小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| top100_top400_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品销量占 Top-400 的比例（值越低代表长尾越深）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| top100_top400_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品销量占 Top-400 的比例小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| newproduct_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中上架 3 个月内新品销量占比大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| newproduct_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中上架 3 个月内新品销量占比小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-categories |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-categories |

**MCP 响应字段（14）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| node_id | 未说明 | 未说明 | 子类目节点 ID（NodeID）。 | documentation | sorftime-official-categories |
| category_name | 未说明 | 未说明 | 子类目名称。 | documentation | sorftime-official-categories |
| top100_monthly_sales_volume | 未说明 | 未说明 | Top-100 商品的月销量合计（字符串）。 | documentation | sorftime-official-categories |
| top100_monthly_sales_amount | 未说明 | 未说明 | Top-100 商品的月销售额合计（字符串，本地货币）。 | documentation | sorftime-official-categories |
| average_star_rating | 未说明 | 未说明 | Top-100 商品的平均星级。 | documentation | sorftime-official-categories |
| average_review_count | 未说明 | 未说明 | Top-100 商品的平均评论数。 | documentation | sorftime-official-categories |
| average_price | 未说明 | 未说明 | Top-100 商品的平均售价（字符串，本地货币）。 | documentation | sorftime-official-categories |
| peak_season | 未说明 | 未说明 | 子类目的旺季月份；"均衡" 表示全年无明显旺季。 | documentation | sorftime-official-categories |
| top3_product_sales_share | 未说明 | 未说明 | Top-3 商品在 Top-100 中的月销量占比。 | documentation | sorftime-official-categories |
| top3_brand_sales_share | 未说明 | 未说明 | Top-3 品牌在 Top-100 中的月销量占比。 | documentation | sorftime-official-categories |
| top3_seller_sales_share | 未说明 | 未说明 | Top-3 卖家在 Top-100 中的月销量占比。 | documentation | sorftime-official-categories |
| new_product_3m_sales_share | 未说明 | 未说明 | Top-100 中上架 3 个月内的新品月销量占比。 | documentation | sorftime-official-categories |
| china_seller_share | 未说明 | 未说明 | Top-100 中中国卖家的月销量占比。 | documentation | sorftime-official-categories |
| amazon_owned_sales_share | 未说明 | 未说明 | Top-100 中 Amazon 自营的月销量占比。 | documentation | sorftime-official-categories |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "node_id": "7073960011",
  "category_name": "Portable Power Banks",
  "top100_monthly_sales_volume": "1366844",
  "top100_monthly_sales_amount": "45615543.55",
  "average_star_rating": 4.42,
  "average_review_count": 5615.58,
  "average_price": "33.320000",
  "peak_season": "均衡",
  "top3_product_sales_share": "16.32%",
  "top3_brand_sales_share": "39.33%",
  "top3_seller_sales_share": "43.54%",
  "new_product_3m_sales_share": "2.66%",
  "china_seller_share": "87.272727%",
  "amazon_owned_sales_share": "15.97%"
}
```

##### `category_search_from_top_node` — 查大类下的细分类目市场

- id: `sorftime-legacy:category_search_from_top_node`
- 说明: 查询指定一级类目（如汽车用品、家居厨房）下的亚马逊子类目市场，结果按销量降序排列。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-categories](https://open.sorftime.com/mcp)
- 来源: sorftime-official-categories、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（20）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| top_node | String | true | 要搜索的顶级类目（如 automotive、home & kitchen）；需先通过 category_tree 获取顶级 node id 或名称。 | documentation | sorftime-official-categories |
| month_sales_volume_min | Number | false | 可选：筛选月销量大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| month_sales_volume_max | Number | false | 可选：筛选月销量小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_min | Number | false | 可选：筛选星级大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_max | Number | false | 可选：筛选星级小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_count_min | Number | false | 可选：筛选评论数大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_count_max | Number | false | 可选：筛选评论数小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| price_min | Number | false | 可选：筛选平均售价（本地货币，如 US 站为 USD、FR 站为 EUR）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| price_max | Number | false | 可选：筛选平均售价（本地货币）小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| seasonal_popular_product | String | false | 可选：筛选旺季为指定月份的子类目。允许值：Both、January、February、March、April、May、June、July、August、September、October、November、December；默认 Both。 | documentation | sorftime-official-categories |
| top3_product_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Top-3 商品销量占比（销量集中度）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| top3_product_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Top-3 商品销量占比小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| amazon_owned_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Amazon 自营销量占比（卖家集中度）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| amazon_owned_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Amazon 自营销量占比小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| top100_top400_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品销量占 Top-400 的比例（值越低代表长尾越深）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| top100_top400_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品销量占 Top-400 的比例小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| newproduct_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中上架 3 个月内新品销量占比大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| newproduct_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中上架 3 个月内新品销量占比小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-categories |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-categories |

**MCP 响应字段（14）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| node_id | 未说明 | 未说明 | 子类目节点 ID（NodeID）。 | documentation | sorftime-official-categories |
| category_name | 未说明 | 未说明 | 子类目名称。 | documentation | sorftime-official-categories |
| top100_monthly_sales_volume | 未说明 | 未说明 | Top-100 商品的月销量合计（字符串）。 | documentation | sorftime-official-categories |
| top100_monthly_sales_amount | 未说明 | 未说明 | Top-100 商品的月销售额合计（字符串，本地货币）。 | documentation | sorftime-official-categories |
| average_star_rating | 未说明 | 未说明 | Top-100 商品的平均星级。 | documentation | sorftime-official-categories |
| average_review_count | 未说明 | 未说明 | Top-100 商品的平均评论数。 | documentation | sorftime-official-categories |
| average_price | 未说明 | 未说明 | Top-100 商品的平均售价（字符串，本地货币）。 | documentation | sorftime-official-categories |
| peak_season | 未说明 | 未说明 | 子类目的旺季月份；"均衡" 表示全年无明显旺季。 | documentation | sorftime-official-categories |
| top3_product_sales_share | 未说明 | 未说明 | Top-3 商品在 Top-100 中的月销量占比。 | documentation | sorftime-official-categories |
| top3_brand_sales_share | 未说明 | 未说明 | Top-3 品牌在 Top-100 中的月销量占比。 | documentation | sorftime-official-categories |
| top3_seller_sales_share | 未说明 | 未说明 | Top-3 卖家在 Top-100 中的月销量占比。 | documentation | sorftime-official-categories |
| new_product_3m_sales_share | 未说明 | 未说明 | Top-100 中上架 3 个月内的新品月销量占比。 | documentation | sorftime-official-categories |
| china_seller_share | 未说明 | 未说明 | Top-100 中中国卖家的月销量占比。 | documentation | sorftime-official-categories |
| amazon_owned_sales_share | 未说明 | 未说明 | Top-100 中 Amazon 自营的月销量占比。 | documentation | sorftime-official-categories |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "node_id": "16318341",
  "category_name": "Energy Drinks",
  "top100_monthly_sales_volume": "3706108",
  "top100_monthly_sales_amount": "76478680.14",
  "average_star_rating": 4.59,
  "average_review_count": 3798.75,
  "average_price": "23.330000",
  "peak_season": "均衡",
  "top3_product_sales_share": "24.01%",
  "top3_brand_sales_share": "44.54%",
  "top3_seller_sales_share": "94.73%",
  "new_product_3m_sales_share": "0.54%",
  "china_seller_share": "0.000000%",
  "amazon_owned_sales_share": "92.58%"
}
```

##### `category_tree` — 类目树查询

- id: `sorftime-legacy:category_tree`
- 说明: 查询亚马逊电商平台产品类目结构
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-categories](https://open.sorftime.com/mcp)
- 来源: sorftime-official-categories、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-categories |
| node_id | String | false | 可选：若指定，则返回该 node_id 的子级类目；若不指定，则返回顶级与二级类目。数据类型：string。 | documentation | sorftime-official-categories |

**MCP 响应字段（7）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| category_name | 未说明 | 未说明 | 类目名称。 | documentation | sorftime-official-categories |
| node_id | 未说明 | 未说明 | 类目节点 ID（NodeID），用于后续类目范围内的产品/报告/趋势/关键词查询的入参。 | documentation | sorftime-official-categories |
| children | 未说明 | 未说明 | 子级类目数组；每个元素包含 category_name 与 node_id。 | documentation | sorftime-official-categories |
| children.category_name | 未说明 | 未说明 | 子级类目的名称。 | documentation | sorftime-official-categories |
| children.node_id | 未说明 | 未说明 | 子级类目的节点 ID（NodeID）。 | documentation | sorftime-official-categories |
| children[].category_name | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-categories |
| children[].node_id | 未说明 | 未说明 | 仅从官方摘录返回示例提取；不是完整 schema，类型与必填未声明。 | example | sorftime-official-categories |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "category_name": "Amazon Devices & Accessories",
  "node_id": "amazon-devices",
  "children": [
    {
      "category_name": "Amazon Device Accessories",
      "node_id": "370783011"
    }
  ]
}
```

##### `search_categories_broadly` — 细分类目（品类）市场

- id: `sorftime-legacy:search_categories_broadly`
- 说明: 多维度筛选符合约束的子类目市场，用于多维度选品。
- 单次调用计费: 每次调用消耗：1（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-categories](https://open.sorftime.com/mcp)
- 来源: sorftime-official-categories、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（19）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| month_sales_volume_min | Number | false | 可选：筛选月销量大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| month_sales_volume_max | Number | false | 可选：筛选月销量小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_min | Number | false | 可选：筛选星级大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_max | Number | false | 可选：筛选星级小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_count_min | Number | false | 可选：筛选评论数大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| ratings_count_max | Number | false | 可选：筛选评论数小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| price_min | Number | false | 可选：筛选平均售价（本地货币）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| price_max | Number | false | 可选：筛选平均售价（本地货币）小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| seasonal_popular_product | String | false | 可选：筛选旺季为指定月份的子类目。允许值：Both、January、February、March、April、May、June、July、August、September、October、November、December；默认 Both。 | documentation | sorftime-official-categories |
| top3_product_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Top-3 商品销量占比（销量集中度）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| top3_product_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Top-3 商品销量占比小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| amazon_owned_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Amazon 自营销量占比（卖家集中度）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| amazon_owned_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中 Amazon 自营销量占比小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| top100_top400_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品销量占 Top-400 的比例（值越低代表长尾越深）大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| top100_top400_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品销量占 Top-400 的比例小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| newproduct_sales_share_min | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中上架 3 个月内新品销量占比大于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| newproduct_sales_share_max | Number | false | 可选：用 0~100 表示百分比（如 40 表示 40%）。筛选 Top-100 商品中上架 3 个月内新品销量占比小于等于该值的子类目市场。 | documentation | sorftime-official-categories |
| page | Number | false | 查询结果的页码。默认 1，每页返回 20 条记录。 | documentation | sorftime-official-categories |
| amz_site | String | false | Amazon 商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-categories |

**MCP 响应字段（14）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| node_id | 未说明 | 未说明 | 子类目节点 ID（NodeID）。 | documentation | sorftime-official-categories |
| category_name | 未说明 | 未说明 | 子类目名称。 | documentation | sorftime-official-categories |
| top100_monthly_sales_volume | 未说明 | 未说明 | Top-100 商品的月销量合计（字符串）。 | documentation | sorftime-official-categories |
| top100_monthly_sales_amount | 未说明 | 未说明 | Top-100 商品的月销售额合计（字符串，本地货币）。 | documentation | sorftime-official-categories |
| average_star_rating | 未说明 | 未说明 | Top-100 商品的平均星级。 | documentation | sorftime-official-categories |
| average_review_count | 未说明 | 未说明 | Top-100 商品的平均评论数。 | documentation | sorftime-official-categories |
| average_price | 未说明 | 未说明 | Top-100 商品的平均售价（字符串，本地货币）。 | documentation | sorftime-official-categories |
| peak_season | 未说明 | 未说明 | 子类目的旺季月份；"均衡" 表示全年无明显旺季。 | documentation | sorftime-official-categories |
| top3_product_sales_share | 未说明 | 未说明 | Top-3 商品在 Top-100 中的月销量占比。 | documentation | sorftime-official-categories |
| top3_brand_sales_share | 未说明 | 未说明 | Top-3 品牌在 Top-100 中的月销量占比。 | documentation | sorftime-official-categories |
| top3_seller_sales_share | 未说明 | 未说明 | Top-3 卖家在 Top-100 中的月销量占比。 | documentation | sorftime-official-categories |
| new_product_3m_sales_share | 未说明 | 未说明 | Top-100 中上架 3 个月内的新品月销量占比。 | documentation | sorftime-official-categories |
| china_seller_share | 未说明 | 未说明 | Top-100 中中国卖家的月销量占比。 | documentation | sorftime-official-categories |
| amazon_owned_sales_share | 未说明 | 未说明 | Top-100 中 Amazon 自营的月销量占比。 | documentation | sorftime-official-categories |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "node_id": "16318341",
  "category_name": "Energy Drinks",
  "top100_monthly_sales_volume": "3706108",
  "top100_monthly_sales_amount": "76478680.14",
  "average_star_rating": 4.59,
  "average_review_count": 3798.75,
  "average_price": "23.330000",
  "peak_season": "均衡",
  "top3_product_sales_share": "24.01%",
  "top3_brand_sales_share": "44.54%",
  "top3_seller_sales_share": "94.73%",
  "new_product_3m_sales_share": "0.54%",
  "china_seller_share": "0.000000%",
  "amazon_owned_sales_share": "92.58%"
}
```

##### `category_products` — 类目产品信息

- id: `sorftime-legacy:category_products`
- 说明: 查询亚马逊类目 BestSeller Top100 产品榜单，一次返回该类目全部 Top100 产品，不分页。每个产品含 asin、标题、品牌、价格、销量、评分、类目、卖家等 26 个字段。供 AI agent 分析类目头部产品格局、价格带分布与新品上架节奏。
- 单次调用计费: 每次调用消耗：10（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-categories](https://open.sorftime.com/mcp)
- 来源: sorftime-official-categories、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（2）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| node_id | String | true | 类目 NodeId。示例：7073960011 | documentation | sorftime-official-categories |
| amz_site | String | false | 亚马逊商城站点。允许值：US、GB、DE、FR、IN、CA、JP、ES、IT、MX、AE、AU、BR、SA。 | documentation | sorftime-official-categories |

**MCP 响应字段（28）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| asin | 未说明 | 未说明 | 产品 ASIN。 | documentation | sorftime-official-categories |
| parent_asin | 未说明 | 未说明 | 父 ASIN；若无变体父体则为 null。 | documentation | sorftime-official-categories |
| title | 未说明 | 未说明 | 产品标题。 | documentation | sorftime-official-categories |
| sub_title | 未说明 | 未说明 | 产品副标题；不存在时为 null。 | documentation | sorftime-official-categories |
| brand | 未说明 | 未说明 | 品牌名称。 | documentation | sorftime-official-categories |
| main_image | 未说明 | 未说明 | 主图 URL 数组。 | documentation | sorftime-official-categories |
| price | 未说明 | 未说明 | 扣除优惠券后的当前售价。 | documentation | sorftime-official-categories |
| list_price | 未说明 | 未说明 | 原始标价（划线价）。 | documentation | sorftime-official-categories |
| coupon | 未说明 | 未说明 | 优惠券折扣金额。正值 = 金额（当地货币），负值 = 百分比折扣。 | documentation | sorftime-official-categories |
| monthly_sales_volume | 未说明 | 未说明 | 预估月销量。 | documentation | sorftime-official-categories |
| monthly_sales_amount | 未说明 | 未说明 | 预估月销售额。 | documentation | sorftime-official-categories |
| yearly_sales_volume | 未说明 | 未说明 | 预估年销量。 | documentation | sorftime-official-categories |
| delivery_type | 未说明 | 未说明 | 履约方式，取值为 FBA（卖家通过 Amazon FBA 发货）、AmzFBA（第三方卖家如 1688 通过 Amazon FBA 发货）、FBM（卖家自发货）之一。 | documentation | sorftime-official-categories |
| fba_fee | 未说明 | 未说明 | FBA 费用（USD）。非 FBA 履约时返回 0。 | documentation | sorftime-official-categories |
| fbm_delivery_fee | 未说明 | 未说明 | FBM 配送费（USD）。非 FBM 履约时返回 0。 | documentation | sorftime-official-categories |
| ratings | 未说明 | 未说明 | 产品星级，范围 0~5。 | documentation | sorftime-official-categories |
| rating_count | 未说明 | 未说明 | 总评论数。 | documentation | sorftime-official-categories |
| a_plus | 未说明 | 未说明 | 产品是否有 A+ 内容。 | documentation | sorftime-official-categories |
| has_video | 未说明 | 未说明 | 产品是否有主图视频。 | documentation | sorftime-official-categories |
| has_brand_store | 未说明 | 未说明 | 品牌是否有品牌店铺。 | documentation | sorftime-official-categories |
| variation_count | 未说明 | 未说明 | 子变体数量。 | documentation | sorftime-official-categories |
| seller_count | 未说明 | 未说明 | 该 listing 的总卖家数。 | documentation | sorftime-official-categories |
| buybox_seller | 未说明 | 未说明 | Buybox 卖家名称。 | documentation | sorftime-official-categories |
| online_date | 未说明 | 未说明 | 产品上架日期，格式 yyyy-MM-dd。 | documentation | sorftime-official-categories |
| category | 未说明 | 未说明 | 一级类目对象 {name, node_id}。 | documentation | sorftime-official-categories |
| sub_category | 未说明 | 未说明 | 子类目对象 {name, node_id, rank}。 | documentation | sorftime-official-categories |
| subcategory_rank | 未说明 | 未说明 | 子类目内销量排名。 | documentation | sorftime-official-categories |
| peak_season | 未说明 | 未说明 | 旺季月份，如 "11月"；无明显旺季时为 null。 | documentation | sorftime-official-categories |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "asin": "B0CB1FW5FC",
  "parent_asin": "B0GV576W9R",
  "title": "INIU 10000mAh 45W Fast Charging Portable Charger, Smaller Travel Power Bank ",
  "sub_title": "Flight-Safe, Detachable USB C Cable, Travel Essential, External Battery Phone Pack for iPhone 18 17 Samsung iPad etc",
  "brand": "INIU",
  "main_image": null,
  "price": 21.99,
  "list_price": 23.99,
  "coupon": 0,
  "monthly_sales_volume": 70626,
  "monthly_sales_amount": 1694317.74,
  "yearly_sales_volume": 802750,

 "delivery_type": "FBA",
   "fba_fee": "4.81",
  "fbm_delivery_fee": "0",

  "ratings": 4.4,
  "rating_count": 87750,
  "a_plus": true,
  "has_video": true,
  "has_brand_store": true,
  "variation_count": 5,
  "seller_count": 19,
  "buybox_seller": "Amazon",
  "online_date": "2024-06-14",
  "category": ["Cell Phones & Accessories", "wireless"],
  "sub_category": [["Portable Power Banks", "7073960011", 1]],
  "subcategory_rank": 9,
  "peak_season": "--"
}
```

##### `category_low_price_search` — 类目低价搜索

- id: `sorftime-legacy:category_low_price_search`
- 说明: 查询亚马逊低价市场的类目统计数据，单次最多返回 20 条类目记录。
- 单次调用计费: 每次调用消耗：2（原文单位：调用消耗，未声明为积分）。
- 计费核对: 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。
- 计费来源: [sorftime-official-categories](https://open.sorftime.com/mcp)
- 来源: sorftime-official-categories、sorftime-public
- 缺口: 摘录未提供完整机器可读 schema；响应必填与类型未声明，示例字段不代表完整响应契约。
- 监控建议: 仅文档参考，未实施调用或排程。

**MCP 请求字段（33）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| amz_site | String | false | Amazon 商城站点。允许值：Unknow、US。默认 Unknow。 | documentation | sorftime-official-categories |
| page | Integer | false | 查询结果的页码。默认第 1 页（从 1 开始），每页返回 20 条记录。 | documentation | sorftime-official-categories |
| node_id | String | false | 类目 NodeID，可将查询范围限定到指定类目及其子类目。 | documentation | sorftime-official-categories |
| low_price_category_product_count_min | Integer | false | 可选：筛选低价款类目商品数大于等于该值的类目。 | documentation | sorftime-official-categories |
| low_price_category_product_count_max | Integer | false | 可选：筛选低价款类目商品数小于等于该值的类目。 | documentation | sorftime-official-categories |
| low_price_category_monthly_sale_count_min | Integer | false | 可选：筛选低价款类目月销量大于等于该值的类目。 | documentation | sorftime-official-categories |
| low_price_category_monthly_sale_count_max | Integer | false | 可选：筛选低价款类目月销量小于等于该值的类目。 | documentation | sorftime-official-categories |
| low_price_category_monthly_sale_amount_min | Number | false | 可选：筛选低价款类目月销售额大于等于该值的类目，单位为本地货币最小单位。 | documentation | sorftime-official-categories |
| low_price_category_monthly_sale_amount_max | Number | false | 可选：筛选低价款类目月销售额小于等于该值的类目，单位为本地货币最小单位。 | documentation | sorftime-official-categories |
| category_monthly_sale_count_min | Integer | false | 可选：筛选整个类目月销量大于等于该值的类目。 | documentation | sorftime-official-categories |
| category_monthly_sale_count_max | Integer | false | 可选：筛选整个类目月销量小于等于该值的类目。 | documentation | sorftime-official-categories |
| category_monthly_sale_amount_min | Number | false | 可选：筛选整个类目月销售额大于等于该值的类目，单位为本地货币最小单位。 | documentation | sorftime-official-categories |
| category_monthly_sale_amount_max | Number | false | 可选：筛选整个类目月销售额小于等于该值的类目，单位为本地货币最小单位。 | documentation | sorftime-official-categories |
| average_ratings_count_min | Integer | false | 可选：筛选平均评论数大于等于该值的类目。 | documentation | sorftime-official-categories |
| average_ratings_count_max | Integer | false | 可选：筛选平均评论数小于等于该值的类目。 | documentation | sorftime-official-categories |
| average_star_min | Integer | false | 可选：筛选平均星级大于等于该值的类目；单位 0.1 星，如 46 表示 4.6 星。 | documentation | sorftime-official-categories |
| average_star_max | Integer | false | 可选：筛选平均星级小于等于该值的类目；单位 0.1 星，如 46 表示 4.6 星。 | documentation | sorftime-official-categories |
| average_price_min | Number | false | 可选：筛选平均售价大于等于该值的类目，单位为本地货币最小单位。 | documentation | sorftime-official-categories |
| average_price_max | Number | false | 可选：筛选平均售价小于等于该值的类目，单位为本地货币最小单位。 | documentation | sorftime-official-categories |
| average_weight_min | Integer | false | 可选：筛选平均重量大于等于该值的类目；单位 0.01 磅，如 44 表示 0.44 磅。 | documentation | sorftime-official-categories |
| average_weight_max | Integer | false | 可选：筛选平均重量小于等于该值的类目；单位 0.01 磅，如 44 表示 0.44 磅。 | documentation | sorftime-official-categories |
| average_volume_min | Integer | false | 可选：筛选平均体积大于等于该值的类目；单位 0.01 立方英寸，如 3339 表示 33.39。 | documentation | sorftime-official-categories |
| average_volume_max | Integer | false | 可选：筛选平均体积小于等于该值的类目；单位 0.01 立方英寸，如 3339 表示 33.39。 | documentation | sorftime-official-categories |
| average_online_days_min | Integer | false | 可选：筛选平均在线天数大于等于该值的类目。 | documentation | sorftime-official-categories |
| average_online_days_max | Integer | false | 可选：筛选平均在线天数小于等于该值的类目。 | documentation | sorftime-official-categories |
| amazon_owned_product_ratio_min | Integer | false | 可选：用 0~100 的整数表示百分比（如 40 表示 40%），不支持小数。筛选 Amazon 自营商品数占比大于等于该值的低价款类目。 | documentation | sorftime-official-categories |
| amazon_owned_product_ratio_max | Integer | false | 可选：用 0~100 的整数表示百分比（如 40 表示 40%），不支持小数。筛选 Amazon 自营商品数占比小于等于该值的低价款类目。 | documentation | sorftime-official-categories |
| third_party_seller_product_ratio_min | Integer | false | 可选：用 0~100 的整数表示百分比（如 40 表示 40%），不支持小数。筛选第三方卖家商品数占比大于等于该值的低价款类目。 | documentation | sorftime-official-categories |
| third_party_seller_product_ratio_max | Integer | false | 可选：用 0~100 的整数表示百分比（如 40 表示 40%），不支持小数。筛选第三方卖家商品数占比小于等于该值的低价款类目。 | documentation | sorftime-official-categories |
| three_month_new_product_ratio_min | Integer | false | 可选：用 0~100 的整数表示百分比（如 40 表示 40%），不支持小数。筛选 3 个月内新品商品数占比大于等于该值的低价款类目。 | documentation | sorftime-official-categories |
| three_month_new_product_ratio_max | Integer | false | 可选：用 0~100 的整数表示百分比（如 40 表示 40%），不支持小数。筛选 3 个月内新品商品数占比小于等于该值的低价款类目。 | documentation | sorftime-official-categories |
| three_month_new_product_sale_ratio_min | Integer | false | 可选：用 0~100 的整数表示百分比（如 40 表示 40%），不支持小数。筛选 3 个月内新品销量占比大于等于该值的低价款类目。 | documentation | sorftime-official-categories |
| three_month_new_product_sale_ratio_max | Integer | false | 可选：用 0~100 的整数表示百分比（如 40 表示 40%），不支持小数。筛选 3 个月内新品销量占比小于等于该值的低价款类目。 | documentation | sorftime-official-categories |

**MCP 响应字段（16）**

| path | type | required | description | evidence | source |
|---|---|---|---|---|---|
| category_name | 未说明 | 未说明 | 类目名称。 | documentation | sorftime-official-categories |
| low_price_category_product_count | 未说明 | 未说明 | 低价款类目下的商品数。 | documentation | sorftime-official-categories |
| low_price_category_monthly_sale_count | 未说明 | 未说明 | 低价款类目的月销量；-1 表示该周期无数据。 | documentation | sorftime-official-categories |
| low_price_category_monthly_sale_amount | 未说明 | 未说明 | 低价款类目的月销售额（USD）；-1 表示该周期无数据。 | documentation | sorftime-official-categories |
| category_monthly_sale_count | 未说明 | 未说明 | 整个类目的月销量；-1 表示该周期无数据。 | documentation | sorftime-official-categories |
| category_monthly_sale_amount | 未说明 | 未说明 | 整个类目的月销售额（USD）；-1 表示该周期无数据。 | documentation | sorftime-official-categories |
| average_ratings_count | 未说明 | 未说明 | 平均评论数。 | documentation | sorftime-official-categories |
| average_star | 未说明 | 未说明 | 平均星级（0~5，实际星级）。 | documentation | sorftime-official-categories |
| average_price | 未说明 | 未说明 | 平均售价（USD）；-1 表示该周期无数据。 | documentation | sorftime-official-categories |
| average_weight | 未说明 | 未说明 | 平均重量（磅）。 | documentation | sorftime-official-categories |
| average_volume | 未说明 | 未说明 | 平均体积（立方英寸）。 | documentation | sorftime-official-categories |
| average_online_days | 未说明 | 未说明 | 平均在线天数。 | documentation | sorftime-official-categories |
| amazon_owned_product_ratio | 未说明 | 未说明 | Amazon 自营商品数占比（%）。 | documentation | sorftime-official-categories |
| third_party_seller_product_ratio | 未说明 | 未说明 | 第三方卖家商品数占比（%）。 | documentation | sorftime-official-categories |
| three_month_new_product_ratio | 未说明 | 未说明 | 3 个月内新品商品数占比（%）。 | documentation | sorftime-official-categories |
| three_month_new_product_sale_ratio | 未说明 | 未说明 | 3 个月内新品销量占比（%）。 | documentation | sorftime-official-categories |

**官方摘录返回示例（原文，不是完整 schema）**

```text
{
  "category_name": "Rings",
  "low_price_category_product_count": 42,
  "low_price_category_monthly_sale_count": 18913,
  "low_price_category_monthly_sale_amount": 45600.67,
  "category_monthly_sale_count": 70901,
  "category_monthly_sale_amount": 7446716.08,
  "average_ratings_count": 10,
  "average_star": 4.13,
  "average_price": 5.09,
  "average_weight": 0.09,
  "average_volume": 13.26,
  "average_online_days": 340,
  "amazon_owned_product_ratio": 0.0,
  "third_party_seller_product_ratio": 97.22,
  "three_month_new_product_ratio": 7.5,
  "three_month_new_product_sale_ratio": 1.07
}
```

