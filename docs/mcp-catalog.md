# MCP 接口字段目录（西柚 / 卖家精灵 / Sorftime）

Reviewed: 2026-10-27. Catalog: `frontend/public/mcp/catalog.json`.

## 汇总页签使用与限制（2026-10-27，本地实现）

- 进入 MCP浏览，选择首项“汇总”；初始仍默认西柚。分类与关键词联合筛选全目录，清空两项即显示142条，原供应商页签顺序不变。搜索不区分大小写，覆盖接口身份/用途、分类名称及字段路径/说明（仍含关联 REST 搜索）；不存在智能匹配、隐藏短名单或最低价排名。
- 每个匹配接口一行，保留提供方、原始名称/标识、中文标题、用途、MCP请求与响应字段、调用消耗及官方计费来源。字段名称直接可见，长列表可纵向滚动，窄屏横向滚动整表；滚动区域可键盘聚焦。重复/嵌套字段不合并，类型与必填未知仍为“未说明”，示例推导明确标识。空字段表示官方资料未提供，不代表无输入/输出；关联REST不填补MCP字段。
- 行内“缺口与来源”和“字段来源 / 补充”可展开证据、枚举/示例/默认值；不新增跳转按钮。供应商原详情保持不变，切换页签保留筛选，选中项不在结果内时选择首项，无匹配时显示空态。
- 原样展示每条 creditRule、costNote、billingSourceIds：西柚为变量Credit规则；卖家精灵每HTTP请求1次配额而非点价；Sorftime保留“调用消耗”及条件差异，依据用户确认官方摘录，未在线复核。单位和返回数据集不同，不换算、不排序比较价格；缺失计费视为未知，不是免费。
- 实际验证：一次生产 filterCatalogTools 函数对真实目录检查通过，无筛选142；中文“关键词”70（西柚31/卖家精灵16/Sorftime23），英文keyword 68（27/19/22）；keywords-traffic及叠加keyword均48（22/15/11），供应商限制56/45/41，无匹配0。源码检查确认请求/响应原数组完整渲染、重复字段以索引保留、原始计费与来源参数直接传入。一次前端构建通过（vue-tsc + Vite，2621模块；大包与插件耗时提示）；日志为 tmp/mcp-summary/check.log、frontend-build.log。未浏览器视觉/键盘/点击验收，未实时调用、部署或重启服务；目录与证据文件未修改。


## 范围与边界

仅采用官方来源。西柚 MCP schema 未取得；REST 独立展示。卖家精灵保留官方 MCP Code 文档字段。Sorftime 为用户提供的官方摘录，未独立在线复核、摘录日期未知、本轮审阅；示例推导不是完整 schema。未调用 tools/list 或 tools/call。

- 142 tools: Xiyou 56, SellerSprite 45, Sorftime 41 (products 18, keywords 11, sellers 2, categories 10).
- Removed 5 unofficial SellerSprite wrappers and all third-party/skill contract evidence, including request assertions for 17 Xiyou tools.
- Sorftime is a separate current service. Stable `sorftime-legacy` IDs are retained only for compatibility. Coverage follows the four user-confirmed official excerpts, not the complete live vendor tool set.
- Sorftime provenance: user-provided official excerpt; not independently revalidated online; extraction date unknown; reviewed in this task. Original files in `softime/` remain unchanged. Console metadata returned HTTP 401 in the parent investigation; no retry or bypass.
- Xiyou uses Credits and variable rules exactly from the official billing table, including examples; billing occurs approximately 5–15 minutes later according to final billing details. SellerSprite counts HTTP requests, not points, returned rows or conversations. Sorftime preserves the source unit “call consumption”.
- No tools/list, tools/call, credentials, business API calls, browser interaction or deployment. Mutation tools are documentation only. Monitoring notes are not implemented schedules.
- required=null means unspecified, not optional. Example-derived fields are not full schemas. Sorftime response types remain unspecified; raw examples preserve source formatting and inconsistencies (some are not valid JSON).

## 数据来源

| sourceId | kind | review/retrieval date | URL | notes |
|---|---|---|---|---|
| sellersprite-mcp-access | official-docs | 2026-10-26 | https://open.sellersprite.com/mcp/16 | Official SellerSprite MCP access page. Documents endpoint https://mcp.sellersprite.com/mcp, streamableHttp transport, fixed header name "secret-key", and the URL form https://mcp.sellersprite.com/mcp?secret-key=<key>. Contains no tool list. |
| sellersprite-api-reference | official-docs | 2026-10-26 | https://open.sellersprite.com/api | Live official interface index. The static page shell lists all 45 interface entries (each tagged MCP) plus an appendix, and documents the gateway https://api.sellersprite.com, the secret-key request header, the common response envelope and the TOP2K-per-query limit. Per-interface field tables are loaded by the page at runtime and are reproduced for this catalog from the repository snapshot below. |
| sellersprite-api-doc-snapshot | repo-doc-snapshot | 2026-10-26 | https://raw.githubusercontent.com/opensellersprite/sellersprite-cli/master/docs/mcp-api-source.md | Snapshot of the SellerSprite open-platform interface reference (source link in the file: https://open.sellersprite.com/api), mirrored in the official CLI repo. Every section carries an "MCP Code", an HTTP method and a REST URL, plus request-parameter and response-field tables. It is a repository snapshot, not a live platform page. |
| sellersprite-cli-repo | official-repo | 2026-10-26 | https://github.com/opensellersprite/sellersprite-cli | States the hosted MCP unlocks 45 Amazon data tools and points at https://open.sellersprite.com/api for the field reference. The CLI is a thin client over the same 45 tools, so it is not listed as a separate tool set. |
| xydc-mcp-access | official-docs | 2026-10-26 | https://platform.xydc.com/docs/mcp-access | Official access page. Documents endpoint https://mcp.xydc.com/mcp with header "Authorization: Bearer <MCP Token>", plus the URL form https://mcp.xydc.com/mcp?mcp_token=<token>. Contains no tool list. |
| xydc-mcp-billing | official-docs | 2026-10-27 | https://platform.xydc.com/docs/billing | Official billing page. Lists all 56 currently advertised MCP tool names with a one-line data summary and a Credit rule per tool. It documents tool identity and cost, not per-field request/response schemas. |
| xydc-changelog | official-docs | 2026-10-26 | https://platform.xydc.com/docs/changelog | Official changelog. Confirms batches of MCP tools (7 parent-ASIN advertising tools on 2026-10-22, 5 selection/keyword tools + expanded get_asin_info on 2026-10-20, 16 category-insight tools on 2026-09-08) and states MCP tools publish outputSchema since 2026-09-20. |
| xydc-openapi-doc | official-docs | 2026-10-26 | https://openapi-doc.xydc.com/ | Official API documentation site (Apifox-hosted, server https://openapi.xydc.com). llms.txt indexes the pages; each endpoint page embeds the full OpenAPI 3.0.1 request/response schema and examples. Used as the field-level source for MCP tools that share the same data. |
| sellersprite-counting | official-docs | 2026-10-27 | https://open.sellersprite.com/help/6 | Each HTTP request counts once, regardless of rows or empty results; MCP uses the same rule. One model question may generate multiple calls. Not a point price. |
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

字段来源：卖家精灵官方接口文档（每个接口标注 MCP Code、REST 网关与参数/响应字段表）。这些表是官方文档，不是 MCP tools/list 的 JSON Schema；参数名、类型与必填标记按该文档原文保留。

Official hosted MCP. The live platform interface index lists the same 45 interface pages (each tagged MCP); each page documents an MCP Code, an HTTP method and a REST URL with request/response field tables, reproduced here field by field from an official-docs snapshot because the per-interface tables are rendered client-side. Field tables are documentation, not a machine-readable tools/list schema.

Endpoint (placeholder only): `https://mcp.sellersprite.com/mcp`

HTTP header with the fixed name "secret-key" and your platform key as the value (streamableHttp). URL form: https://mcp.sellersprite.com/mcp?secret-key=<key>. The key display name is never sent; the header name is never customized.

### Sorftime (sorftime-legacy)

用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。覆盖仅限四份摘录的 41 个接口，不代表厂商完整在线工具集。示例推导不是完整 schema。

Sorftime is a current, separate MCP service, not an obsolete name for Xiyou. The provider ID sorftime-legacy is retained solely for stable IDs. 用户提供的官方摘录；未独立在线复核；摘录日期未知；本轮审阅（2026-10-27）。

Endpoint (placeholder only): `https://mcp.sorftime.com?key=<API_KEY>`

官方公开页列出的 key 查询参数；此处仅为占位符，未连接服务。

## 分类

- 商品与 Listing / products & listings (products-listings): 30
- 关键词与流量 / keywords & traffic (keywords-traffic): 48
- 类目与市场 / categories & market (categories-market): 37
- 销量·排名·趋势 / sales, rank & trends (sales-rank-trends): 11
- 评论与竞争 / reviews & competition (reviews-competition): 3
- 广告投放 / advertising (ads): 9
- 商标查询 / trademarks (trademarks): 4
- 工具与会话元信息 / tool & session metadata (meta-tools): 0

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

##### `competitor_lookup` — 查竞品

- id: `sellersprite:competitor_lookup`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/product/competitor-lookup`
- 说明: 查竞品 — SellerSprite MCP code competitor_lookup (POST https://api.sellersprite.com/v1/product/competitor-lookup).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Keyword/brand/node driven competitor filtering; use for discovery batches rather than a daily per-ASIN pull.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（15）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 查询月份，格式：yyyyMM，示例：202507，见表 1.1 |  | documentation |
| `brand` | String | 否 false | 品牌，WWDOLL |  | documentation |
| `sellerName` | String | 否 false | 卖家，Apple |  | documentation |
| `asins` | List | 否 false | asin 的 list 字符串，最多支持40个ASIN |  | documentation |
| `nodeIdPath` | String | 否 false | 类目节点字符串，见查产品类目 |  | documentation |
| `nodeIdPathEqual` | boolean | 否 false | 类目节点查询方式，true: 为类目精确查询, false: 为查询当前及子类目; 默认：false |  | documentation |
| `keyword` | String | 否 false | 关键字 |  | documentation |
| `matchType` | Integer | 否 false | 关键词匹配方式，1：词组匹配，2：模糊匹配，3：精准匹配；默认：2 |  | documentation |
| `variation` | String | 否 false | 是否查询变体ASIN，N: 含变体, Y: 不含变体 |  | documentation |
| `page` | Integer | 否 false | 页码，Default: 1 |  | documentation |
| `size` | Integer | 否 false | 每页条数，Default：50，Max: 100 |  | documentation |
| `order` | Object | 否 false | 排序对象 |  | documentation |
| `order.field` | String | 否 false | 排序字段，默认：total_units，见表1.6 |  | documentation |
| `order.desc` | boolean | 否 false | 排序方式，true：desc，false：asc；Default：true |  | documentation |

**响应字段（56）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | String | 未说明 null | asin | 例: B078J8VPVW | documentation |
| `brand` | String | 未说明 null | 品牌 | 例: Pampers | documentation |
| `brandUrl` | String | 未说明 null | 品牌 URL | 例: https://www.amazon.com/s?k=HP | documentation |
| `imageUrl` | String | 未说明 null | 图片 URL | 例: https://images-na.ssl-images-amazon.com/images/I/51axlzme6aL .AC_US200.jpg | documentation |
| `title` | String | 未说明 null | 商品标题 | 例: Diapers Size …… | documentation |
| `parent` | String | 未说明 null | 父体 | 例: B081RGNL17 | documentation |
| `nodeId` | Long | 未说明 null | 节点 id | 例: 3741281 | documentation |
| `nodeIdPath` | String | 未说明 null | 节点 id 路径字符串 | 例: 2619525011:3741271:3741281 | documentation |
| `nodeLabelPath` | String | 未说明 null | 类目 | 例: Baby Products:Diapering:Disposable Diapers | documentation |
| `symbol` | String | 未说明 null | 是否畅销 | 例: Y | documentation |
| `bsrId` | String | 未说明 null | BSRid | 例: office-products | documentation |
| `bsr` | Integer | 未说明 null | BSR 排名 | 例: 1 | documentation |
| `bsrCr` | Float | 未说明 null | BSR 增长率 | 例: 926.67 | documentation |
| `bsrCv` | Integer | 未说明 null | BSR 增长数 | 例: 10 | documentation |
| `units` | Integer | 未说明 null | 月销量(父体) | 例: 26289 | documentation |
| `unitsGr` | Float | 未说明 null | 月销量增长率(父体) | 例: -46.3 | documentation |
| `amzUnit` | Integer | 未说明 null | 子体近30日销量 | 例: 4000 | documentation |
| `amzSales` | Float | 未说明 null | 销售额(子体) | 例: 235000 | documentation |
| `amzUnitDate` | Date | 未说明 null | 子体销量更新日期 | 例: 1702476590000 | documentation |
| `revenue` | Float | 未说明 null | 月销售额(父体) | 例: 1693537.4 | documentation |
| `price` | Float | 未说明 null | 价格 | 例: 64.42 | documentation |
| `primePrice` | Float | 未说明 null | prime价格，-1表示没有；源表重复出现该路径，第 1/2 条（同层级存在未标注父字段的并列子块） | 例: 56.6 | documentation |
| `profit` | Float | 未说明 null | 利润率 | 例: 63.92 | documentation |
| `fba` | Float | 未说明 null | fba 运费 | 例: 13.58 | documentation |
| `ratings` | Integer | 未说明 null | 评分数 | 例: 32004 | documentation |
| `ratingsRate` | Float | 未说明 null | 留评率 | 例: 40.57 | documentation |
| `rating` | Float | 未说明 null | 评分 | 例: 4.8 | documentation |
| `ratingsCv` | Integer | 未说明 null | 月度增长数 | 例: 10666 | documentation |
| `ratingDelta` | Integer | 未说明 null | 留评数：近 30 天新增评论数 | 例: 0 | documentation |
| `lqs` | Float | 未说明 null | listing质量得分 |  | documentation |
| `availableDate` | Long | 未说明 null | 上架时间 | 例: 1454083200000 | documentation |
| `fulfillment` | String | 未说明 null | 配送方式 | 例: AMZ or FBA or FBM | documentation |
| `variations` | Integer | 未说明 null | 变体数 | 例: 7 | documentation |
| `sellers` | Integer | 未说明 null | 卖家数 | 例: 7 | documentation |
| `sellerId` | String | 未说明 null | BuyBox 卖家 id | 例: A1Y8BVAASXO4R7 | documentation |
| `sellerName` | String | 未说明 null | BuyBox 卖家 | 例: Amazon | documentation |
| `sellerNation` | String | 未说明 null | BuyBox 卖家国籍 | 例: 见表 1.5 | documentation |
| `badge` | Badge | 未说明 null | 标识 | 例: 包括了下面 5 个标识 | documentation |
| `badge.bestSeller` | String | 未说明 null | Best Seller 标识 | 例: Y / N | documentation |
| `badge.amazonChoice` | String | 未说明 null | amazon choice 标识 | 例: Y / N | documentation |
| `badge.newRelease` | String | 未说明 null | release 标识 | 例: Y / N | documentation |
| `badge.ebc` | String | 未说明 null | A+页面 | 例: Y / N | documentation |
| `badge.video` | String | 未说明 null | 视频介绍 | 例: Y / N | documentation |
| `weight` | String | 未说明 null | 重量 | 例: 8.88 pounds | documentation |
| `dimension` | String | 未说明 null | 尺寸 | 例: 13.3 x 15.8 x 10.6 inches | documentation |
| `dimensionsType` | String | 未说明 null | 尺寸类型 | 例: ST,0V | documentation |
| `pkgDimensions` | String | 未说明 null | 包装尺寸 | 例: 14.3 x 16.8 x 12.6 inches | documentation |
| `pkgDimensionType` | String | 未说明 null | 包装尺寸类型 |  | documentation |
| `pkgWeight` | String | 未说明 null | 包装重量 | 例: 18.88 pounds | documentation |
| `sku` | String | 未说明 null | sku | 例: ["Color: Beige","Size: 47 inches"] | documentation |
| `subcategories` | List | 未说明 null | 子类目 |  | documentation |
| `subcategories.code` | String | 未说明 null | 类目code | 例: 1063242 | documentation |
| `subcategories.rank` | Integer | 未说明 null | 排名 | 例: 1 | documentation |
| `subcategories.label` | String | 未说明 null | 名称 | 例: Bath Rugs | documentation |
| `deliveryPrice` | Float | 未说明 null | 卖家运费,-1表示没有 | 例: 4 | documentation |
| `primePrice` | Float | 未说明 null | prime价格，-1表示没有；源表重复出现该路径，第 2/2 条（同层级存在未标注父字段的并列子块） | 例: 42 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/product/competitor-lookup' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace":"US","month":"202507","brand":"apple","variation":"N","page":1,"size":1}'
```

</details>

##### `product_research` — 选产品

- id: `sellersprite:product_research`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/product/research`
- 说明: 选产品 — SellerSprite MCP code product_research (POST https://api.sellersprite.com/v1/product/research).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Broad product screen with many filters; run on a weekly cadence or on demand for new niches.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（64）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 查询月份，格式：yyyyMM，示例：202507，见表 1.1 |  | documentation |
| `keyword` | String | 否 false | 关键字，N95 |  | documentation |
| `includeSellers` | String | 否 false | 包含卖家 |  | documentation |
| `excludeSellers` | String | 否 false | 排除卖家 |  | documentation |
| `matchType` | Integer | 否 false | 匹配方式，1词组匹配 2模糊匹配 3精准匹配；默认2，2 |  | documentation |
| `excludeKeywords` | String | 否 false | 排除的关键字，portable |  | documentation |
| `minPrice` | Float | 否 false | 最低价格，10 |  | documentation |
| `maxPrice` | Float | 否 false | 最高价格，30 |  | documentation |
| `minRating` | Float | 否 false | 最低评分值，1 |  | documentation |
| `maxRating` | Float | 否 false | 最高评分值，5 |  | documentation |
| `minRatings` | Integer | 否 false | 最低评分数，1 |  | documentation |
| `maxRatings` | Integer | 否 false | 最高评分数，90 |  | documentation |
| `minRatingsCv` | Integer | 否 false | 最低月新增评分数，1 |  | documentation |
| `maxRatingsCv` | Integer | 否 false | 最高月新增评分数，5 |  | documentation |
| `minSellers` | Integer | 否 false | 最小卖家数量，3 |  | documentation |
| `maxSellers` | Integer | 否 false | 最大卖家数量，10 |  | documentation |
| `minProfit` | Float | 否 false | 最小毛利率，10 |  | documentation |
| `maxProfit` | Float | 否 false | 最大毛利率，20 |  | documentation |
| `minBsr` | Integer | 否 false | 大类 BSR 最高排名，1 |  | documentation |
| `maxBsr` | Integer | 否 false | 大类 BSR 最低排名，100 |  | documentation |
| `minBsrCv` | Integer | 否 false | BSR 最低增长数，3 |  | documentation |
| `maxBsrCv` | Integer | 否 false | BSR 最高增长数，5 |  | documentation |
| `minBsrCr` | Float | 否 false | BSR 最低增长率，30 |  | documentation |
| `maxBsrCr` | Float | 否 false | BSR 最高增长率，60 |  | documentation |
| `minUnits` | Integer | 否 false | 最低月销量，20 |  | documentation |
| `maxUnits` | Integer | 否 false | 最高月销量，50 |  | documentation |
| `minAmzUnit` | Integer | 否 false | 最低月子体销量，20 |  | documentation |
| `maxAmzUnit` | Integer | 否 false | 最高月子体销量，50 |  | documentation |
| `minRevenue` | Float | 否 false | 最低月销售额，60 |  | documentation |
| `maxRevenue` | Float | 否 false | 最高月销售额，200 |  | documentation |
| `minRevenueCr` | Float | 否 false | 月销售额最低增长率，20 |  | documentation |
| `maxRevenueCr` | Float | 否 false | 月销售额最高增长率，30 |  | documentation |
| `minUnitsCr` | Float | 否 false | 月销量最低增长率，20 |  | documentation |
| `maxUnitsCr` | Float | 否 false | 月销量最高增长率，30 |  | documentation |
| `weightUnit` | String | 否 false | 重量单位，默认：g，见表2.7 |  | documentation |
| `minWeights` | Float | 否 false | 最小重量，20 |  | documentation |
| `maxWeights` | Float | 否 false | 最大重量，30 |  | documentation |
| `minVariations` | Integer | 否 false | 最低变体数，1 |  | documentation |
| `maxVariations` | Integer | 否 false | 最高变体数，3 |  | documentation |
| `filterSub` | String | 否 false | 是否筛选子类目，Y：是，只有在指定类目时才会生效 |  | documentation |
| `minSubBsrRank` | Integer | 否 false | 最小子类排名，只有参数 filterSub=Y 时才生效 |  | documentation |
| `maxSubBsrRank` | Integer | 否 false | 最大子类排名，只有参数 filterSub=Y 时才生效 |  | documentation |
| `includeBrands` | String | 否 false | 包含品牌，Apple |  | documentation |
| `excludeBrands` | String | 否 false | 排除品牌，Apple |  | documentation |
| `nodeIdPaths` | List | 否 false | 类目节点字符串列表，见查产品类目接口 |  | documentation |
| `nodeIdPathEqual` | boolean | 否 false | true为类目精确查询 false为查询当前及子类目，默认false |  | documentation |
| `availableMonth` | Integer | 否 false | 上架月份，见表 1.3，默认不限制 |  | documentation |
| `dimensionType` | String | 否 false | 尺寸类型集合,逗号分隔，默认不限制，见表 1.4 |  | documentation |
| `minFba` | Float | 否 false | FBA 最低运费，10 |  | documentation |
| `maxFba` | Float | 否 false | FBA 最高运费，20 |  | documentation |
| `minLqs` | Float | 否 false | 最低 Listing 页面质量分，0 |  | documentation |
| `maxLqs` | Float | 否 false | 最高 Listing 页面质量分，10 |  | documentation |
| `sellerNation` | String | 否 false | 卖家所属地，默认不限制，多条件查询用逗号隔开，见表 1.5 |  | documentation |
| `badgeBS` | String | 否 false | 是否有热销标识 Best Seller，Y:是 |  | documentation |
| `badgeAC` | String | 否 false | 是否有热销标识 Amazon's Choice，Y:是 |  | documentation |
| `badgeNR` | String | 否 false | 是否有新品标识 New Release，Y:是 |  | documentation |
| `fulfillment` | String | 否 false | 配送方式，多条件查询用逗号隔开，AMZ or FBA or FBM |  | documentation |
| `variation` | String | 否 false | 是否查询变体 asin，N: 含变体, Y: 不含变体 |  | documentation |
| `page` | Integer | 否 false | 页码，从 1 开始，默认：1，总条数限制2000条，可以细分条件拉取整个类目数据 |  | documentation |
| `size` | Integer | 否 false | 每页条数，默认：50，最大：100 |  | documentation |
| `order` | Object | 否 false | 排序 |  | documentation |
| `order.field` | String | 否 false | 排序字段，默认：total_units，见表1.6 |  | documentation |
| `order.desc` | boolean | 否 false | 排序方式，true：desc，false：asc；Default：true |  | documentation |

**响应字段（56）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | String | 未说明 null | asin | 例: B078J8VPVW | documentation |
| `brand` | String | 未说明 null | 品牌 | 例: Pampers | documentation |
| `brandUrl` | String | 未说明 null | 品牌 URL | 例: https://www.amazon.com/s?k=HP | documentation |
| `imageUrl` | String | 未说明 null | 图片 URL | 例: https://images-na.ssl-images-amazon.com/images/I/51axlzme6aL .AC_US200.jpg | documentation |
| `title` | String | 未说明 null | 商品标题 | 例: Diapers Size 2, 186 Count - Pampers Swaddlers Disposable Baby Diapers, ONE MONTH SUPPLY | documentation |
| `parent` | String | 未说明 null | 父体 | 例: B081RGNL17 | documentation |
| `nodeId` | Long | 未说明 null | 节点 id | 例: 3741281 | documentation |
| `nodeIdPath` | String | 未说明 null | 节点 id 路径字符串 | 例: 2619525011:3741271:3741281 | documentation |
| `nodeLabelPath` | String | 未说明 null | 类目 | 例: Baby Products:Diapering:Disposable Diapers | documentation |
| `symbol` | String | 未说明 null | 是否畅销 | 例: Y | documentation |
| `bsrId` | String | 未说明 null | BSRid | 例: office-products | documentation |
| `bsr` | Integer | 未说明 null | BSR 排名 | 例: 1 | documentation |
| `bsrCr` | Float | 未说明 null | BSR 增长率 | 例: 926.67 | documentation |
| `bsrCv` | Integer | 未说明 null | BSR 增长数 | 例: 10 | documentation |
| `units` | Integer | 未说明 null | 月销量(父) | 例: 26289 | documentation |
| `unitsGr` | Float | 未说明 null | 月销量增长率 | 例: -46.3 | documentation |
| `amzUnit` | Integer | 未说明 null | 子体近30日销量(仅近30日查询支持) | 例: 4000 | documentation |
| `amzUnitDate` | Date | 未说明 null | 子体销量更新日期 | 例: 1.70248E+12 | documentation |
| `revenue` | Float | 未说明 null | 月销售额(父体) | 例: 1693537.4 | documentation |
| `price` | Float | 未说明 null | 价格 | 例: 64.42 | documentation |
| `primePrice` | Float | 未说明 null | prime价格，-1表示没有；源表重复出现该路径，第 1/2 条（同层级存在未标注父字段的并列子块） | 例: 56.6 | documentation |
| `profit` | Float | 未说明 null | 利润率 | 例: 63.92 | documentation |
| `fba` | Float | 未说明 null | fba 运费 | 例: 13.58 | documentation |
| `ratings` | Integer | 未说明 null | 评分数 | 例: 32004 | documentation |
| `ratingsRate` | Float | 未说明 null | 留评率 | 例: 40.57 | documentation |
| `rating` | Float | 未说明 null | 评分 | 例: 4.8 | documentation |
| `ratingsCv` | Integer | 未说明 null | 月度增长数 | 例: 10666 | documentation |
| `ratingDelta` | Integer | 未说明 null | 留评数：近 30 天新增评论数 | 例: 0 | documentation |
| `lqs` | Float | 未说明 null | listing质量得分 |  | documentation |
| `availableDate` | Long | 未说明 null | 上架时间，时间戳格式 | 例: 1.45408E+12 | documentation |
| `fulfillment` | String | 未说明 null | 配送方式 | 例: AMZ or FBA or FBM | documentation |
| `variations` | Integer | 未说明 null | 变体数 | 例: 7 | documentation |
| `sellers` | Integer | 未说明 null | 卖家数 | 例: 7 | documentation |
| `sellerId` | String | 未说明 null | BuyBox 卖家 id | 例: A1Y8BVAASXO4R7 | documentation |
| `sellerName` | String | 未说明 null | BuyBox 卖家 | 例: Amazon | documentation |
| `sellerNation` | String | 未说明 null | BuyBox 卖家国籍 | 例: 见表 1.5 | documentation |
| `badge` | Badge | 未说明 null | 标识 | 例: 包括了下面 5 个标识 | documentation |
| `badge.bestSeller` | String | 未说明 null | Best Seller 标识 | 例: Y 或者 N | documentation |
| `badge.amazonChoice` | String | 未说明 null | amazon choice 标识 | 例: Y 或者 N | documentation |
| `badge.newRelease` | String | 未说明 null | release 标识 | 例: Y 或者 N | documentation |
| `badge.ebc` | String | 未说明 null | A+页面 | 例: Y 或者 N | documentation |
| `badge.video` | String | 未说明 null | 视频介绍 | 例: Y 或者 N | documentation |
| `weight` | String | 未说明 null | 重量 | 例: 8.88 pounds | documentation |
| `dimension` | String | 未说明 null | 尺寸 | 例: 13.3 x 15.8 x 10.6 inches | documentation |
| `dimensionsType` | String | 未说明 null | 尺寸类型 | 例: ST,0V | documentation |
| `pkgDimensions` | String | 未说明 null | 包装尺寸 | 例: 14.3 x 16.8 x 12.6 inches | documentation |
| `pkgDimensionType` | String | 未说明 null | 包装尺寸类型 |  | documentation |
| `pkgWeight` | String | 未说明 null | 包装重量 | 例: 18.88 pounds | documentation |
| `subcategories` | List | 未说明 null | 子类目 |  | documentation |
| `subcategories.code` | String | 未说明 null | 类目code | 例: 1063242 | documentation |
| `subcategories.rank` | Integer | 未说明 null | 排名 | 例: 1 | documentation |
| `subcategories.label` | String | 未说明 null | 名称 | 例: Bath Rugs | documentation |
| `sku` | String | 未说明 null | sku | 例: ["Color: Beige","Size: 47 inches"] | documentation |
| `deliveryPrice` | Float | 未说明 null | 卖家运费,-1表示没有 | 例: 4 | documentation |
| `primePrice` | Float | 未说明 null | prime价格，-1表示没有；源表重复出现该路径，第 2/2 条（同层级存在未标注父字段的并列子块） | 例: 42 | documentation |
| `primePrice.amazonChoice` | String | 未说明 null | amazon choice 标识 | 例: Y 或者 N | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/product/research' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace":"US","month":"202507","minPrice":100,"maxPrice":101,"variation":"N","page":1,"size":1}'
```

</details>

##### `asin_detail` — ASIN 详情

- id: `sellersprite:asin_detail`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `GET https://api.sellersprite.com/v1/asin/{marketplace}/{asin}`
- 说明: ASIN 详情 — SellerSprite MCP code asin_detail (GET https://api.sellersprite.com/v1/asin/{marketplace}/{asin}).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Daily ASIN snapshot source: price, rating/ratings, BSR, seller, coupon, LQS. Cheapest identity anchor; run before any trend tool so joins have a current row.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。
  - Response table contains a nested "└amazonChoice" row directly after "coupon"; the parent object is ambiguous in the source and is kept at the coupon level.

**请求字段（2）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `asin` | String | 是 true | B08GHW4TBS |  | documentation |

**响应字段（53）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | String | 未说明 null | asin | 例: B08GHW4TBS | documentation |
| `asinUrl` | String | 未说明 null | asin url | 例: https://www.amazon.com/dp/B08GHW4TBS | documentation |
| `availableDate` | Long | 未说明 null | 上架日期 | 例: 1609059137000 | documentation |
| `badge` | Badge | 未说明 null | 标识 | 例: 包括了下面 5 个标识 | documentation |
| `badge.bestSeller` | String | 未说明 null | Best Seller 标识 | 例: Y 或者 N | documentation |
| `badge.amazonChoice` | String | 未说明 null | amazon choice 标识 | 例: Y 或者 N | documentation |
| `badge.newRelease` | String | 未说明 null | release 标识 | 例: Y 或者 N | documentation |
| `badge.ebc` | String | 未说明 null | A+页面 | 例: Y 或者 N | documentation |
| `badge.video` | String | 未说明 null | 视频介绍 | 例: Y 或者 N | documentation |
| `brand` | String | 未说明 null | 品牌 | 例: mermaker | documentation |
| `brandUrl` | String | 未说明 null | 品牌 URL | 例: /stores/Mermaker/page/984A6448-1C68-4CCA-AD5A-D574EA2D65D5?ref_=ast_bln | documentation |
| `bsrId` | String | 未说明 null | bsr id | 例: home-garden | documentation |
| `bsrLabel` | String | 未说明 null | bsr 标签 | 例: Home & Kitchen | documentation |
| `bsrRank` | Integer | 未说明 null | bsr 排名 | 例: 1006 | documentation |
| `createdTime` | Long | 未说明 null | 创建时间 | 例: 1606467137000 | documentation |
| `dimensions` | String | 未说明 null | 尺寸 | 例: 7 x 6 x 0.6 inches | documentation |
| `firstRatingDate` | Long | 未说明 null | 第一次评论时间 | 例: 1609059137000 | documentation |
| `imageUrl` | String | 未说明 null | 图片链接 | 例: https://images-na.ssl-images-amazon.com/images/I/412616zl5YL .AC_US200.jpg | documentation |
| `lqs` | Integer | 未说明 null | Listing 页面质量得分 | 例: 97 | documentation |
| `nodeId` | String | 未说明 null | 节点 id | 例: 1063280 | documentation |
| `nodeIdPath` | String | 未说明 null | 节点 id 串 | 例: 1055398:1063252:1063280 | documentation |
| `nodeLabelPath` | String | 未说明 null | 类目名称串 | 例: Home & Kitchen:Bedding:Blankets & Throws | documentation |
| `nodeLabelPathLocale` | String | 未说明 null | 类目名称串中文 | 例: 家居厨房用品:床上用品:毯子、盖毯 | documentation |
| `parent` | String | 未说明 null | 父 asin | 例: B07V5GB9B5 | documentation |
| `price` | Float | 未说明 null | 价格 | 例: 21.99 | documentation |
| `questions` | Integer | 未说明 null | 问题数量 | 例: 5 | documentation |
| `rating` | Float | 未说明 null | 评分 | 例: 4.8 | documentation |
| `ratings` | Integer | 未说明 null | 评分数 | 例: 29229 | documentation |
| `reviews` | Integer | 未说明 null | 评论数 | 例: 9229 | documentation |
| `variantRatings` | Integer | 未说明 null | 子体评分数 | 例: 12454 | documentation |
| `variantReviews` | Integer | 未说明 null | 子体评论数 | 例: 3211 | documentation |
| `sellerId` | String | 未说明 null | 卖家 id | 例: A13AJ1GXFINAZ | documentation |
| `sellerName` | String | 未说明 null | 卖家名称 | 例: Mermaker | documentation |
| `fulfillment` | String | 未说明 null | 配送方式 | 例: FBA | documentation |
| `sellers` | Integer | 未说明 null | 卖家数 | 例: 1 | documentation |
| `skuList` | List | 未说明 null | sku | 例: ["Color: Beige","Size: 47 inches"] | documentation |
| `marketplace` | String | 未说明 null | String | 例: 见表 1.2 | documentation |
| `title` | String | 未说明 null | 标题 | 例: mermaker Burritos Tortilla Blanket 2.0 Double Sided 47 inches for Adult and Kids,Giant Funny Realistic Food Throw Blanket,285 GSM Novelty Soft Flannel Taco Blanket (Yellow Blanket-Double Sided) | documentation |
| `features` | List | 未说明 null | 五点描述 |  | documentation |
| `overviews` | String | 未说明 null | 详情，json格式字符串 |  | documentation |
| `updatedTime` | Long | 未说明 null | 更新时间 | 例: 1609059137000 | documentation |
| `variationList` | List | 未说明 null | 变体 | 例: [{"asin":"B07V5GB9B5","attribute":"Beige"},{"asin":"B08H86SSSF","attribute":"Cookie"}] | documentation |
| `variations` | Integer | 未说明 null | 变体数量 | 例: 14 | documentation |
| `weight` | String | 未说明 null | 重量 | 例: 15.2 ounces | documentation |
| `zoomImageUrl` | String | 未说明 null | 大图 URL | 例: https://images-na.ssl-images-amazon.com/images/I/412616zl5YL .AC_US600.jpg | documentation |
| `subcategories` | Object | 未说明 null | 子类目信息 |  | documentation |
| `subcategories.rank` | Integer | 未说明 null | 子类目排名 | 例: 1 | documentation |
| `subcategories.code` | String | 未说明 null | 子类目code | 例: 17874234011 | documentation |
| `subcategories.label` | String | 未说明 null | 子类目标签 | 例: Kids' Throw Blankets | documentation |
| `deliveryPrice` | Float | 未说明 null | 卖家运费,-1表示没有 | 例: 4 | documentation |
| `primePrice` | Float | 未说明 null | prime价格，-1表示没有 | 例: 42 | documentation |
| `coupon` | String | 未说明 null | 优惠卷 | 例: [save $20] | documentation |
| `coupon.amazonChoice` | String | 未说明 null | amazon choice 标识 | 例: Y 或者 N | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/asin/{marketplace}/{asin}' \
  -H 'secret-key: Your Secret' \
  -G -d 'marketplace=US&asin=B08GHW4TBS'
```

</details>

##### `keyword_miner` — 关键词挖掘

- id: `sellersprite:keyword_miner`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/keyword/miner`
- 说明: 关键词挖掘 — SellerSprite MCP code keyword_miner (POST https://api.sellersprite.com/v1/keyword/miner).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Keyword expansion from a seed; weekly or on demand.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（46）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `historyDate` | String | 否 false | 历史日期，yyyyMM格式，最近30天不传或传空字符串，202201 |  | documentation |
| `keyword` | String | 是 true | 关键词 |  | documentation |
| `keywordList` | List | 否 false | 批量查询关键词，["phone stand"] |  | documentation |
| `minSearch` | Integer | 否 false | 最小搜索量，543 |  | documentation |
| `maxSearch` | Integer | 否 false | 最大搜索量，23453 |  | documentation |
| `minPurchases` | Integer | 否 false | 最小购买量，6 |  | documentation |
| `maxPurchases` | Integer | 否 false | 最大购买量，34 |  | documentation |
| `minPurchasesRate` | Float | 否 false | 最小购买率，3 |  | documentation |
| `maxPurchasesRate` | Float | 否 false | 最大购买率，43 |  | documentation |
| `minSPR` | Integer | 否 false | 最小SPR，2 |  | documentation |
| `maxSPR` | Integer | 否 false | 最大SPR，16 |  | documentation |
| `minTitleDensity` | Integer | 否 false | 最小标题密度，2 |  | documentation |
| `maxTitleDensity` | Integer | 否 false | 最大标题密度，23 |  | documentation |
| `minRelevancy` | Float | 否 false | 最小相关度，23，最小0 |  | documentation |
| `maxRelevancy` | Float | 否 false | 最大相关度，90，最大100 |  | documentation |
| `minSearchRank` | Integer | 否 false | 最小搜索排名，33 |  | documentation |
| `maxSearchRank` | Integer | 否 false | 最大搜索排名，3223 |  | documentation |
| `minProducts` | Integer | 否 false | 最小商品数，54 |  | documentation |
| `maxProducts` | Integer | 否 false | 最大商品数，324 |  | documentation |
| `minSupplyDemandRatio` | Float | 否 false | 最小供需比，11.2 |  | documentation |
| `maxSupplyDemandRatio` | Float | 否 false | 最大供需比，45.2 |  | documentation |
| `minAdProducts` | Integer | 否 false | 最小广告竞品数，123 |  | documentation |
| `maxAdProducts` | Integer | 否 false | 最大广告竞品数，345 |  | documentation |
| `minWordCount` | Integer | 否 false | 最小单词个数，2 |  | documentation |
| `maxWordCount` | Integer | 否 false | 最大单词个数，4 |  | documentation |
| `minMonopolyClickRate` | Float | 否 false | 最小点击集中度，23.4 |  | documentation |
| `maxMonopolyClickRate` | Float | 否 false | 最大点击集中度，53.1 |  | documentation |
| `minBid` | Float | 否 false | 最小ppc竞价，10.2 |  | documentation |
| `maxBid` | Float | 否 false | 最大ppc竞价，23.1 |  | documentation |
| `minPrice` | Float | 否 false | 最小均价，43.3 |  | documentation |
| `maxPrice` | Float | 否 false | 最大均价，234.2 |  | documentation |
| `minRatings` | Integer | 否 false | 最小评分数，100 |  | documentation |
| `maxRatings` | Integer | 否 false | 最大评分数，399 |  | documentation |
| `minRating` | Float | 否 false | 最小评分值，3 |  | documentation |
| `maxRating` | Float | 否 false | 最大评分值，4.9 |  | documentation |
| `amazonChoice` | Boolean | 否 false | 亚马逊推荐词，true |  | documentation |
| `filterRootWord` | Integer | 否 false | 过滤词根 0包含所有 1只包含词根，0 |  | documentation |
| `matchType` | Integer | 否 false | 2: 广泛匹配, 3: 词组匹配，2 |  | documentation |
| `includeKeywords` | List | 否 false | 包含的词，["phone stand"] |  | documentation |
| `excludeKeywords` | List | 否 false | 排除的词，["phone stand"] |  | documentation |
| `page` | Integer | 否 false | 页码，从 1 开始，默认：1 |  | documentation |
| `size` | Integer | 否 false | 每页条数，默认：50，最大：100 |  | documentation |
| `order` | Object | 否 false | 排序 |  | documentation |
| `order.field` | String | 否 false | 排序字段，加入筛序条件之后，不能以相关度排序，见表2.4 |  | documentation |
| `order.desc` | boolean | 否 false | true为降序 false为升序，默认降序 |  | documentation |

**响应字段（33）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场，见表 1.2 | 例: US | documentation |
| `keyword` | String | 未说明 null | 关键词 | 例: phone stand for recording | documentation |
| `keywordCn` | String | 未说明 null | 关键词中文翻译 | 例: 用于录音的电话支架 | documentation |
| `keywordJp` | String | 未说明 null | 关键词英文翻译 | 例: 録音用電話スタンド | documentation |
| `departments` | List | 未说明 null | 类目 |  | documentation |
| `departments.code` | String | 未说明 null | 类目代码 | 例: electronics | documentation |
| `departments.label` | String | 未说明 null | 类目名称 | 例: Electronics | documentation |
| `month` | String | 未说明 null | 搜索月份 | 例: 2022.01 | documentation |
| `supplement` | String | 未说明 null | 是否属于补充关键词（无当前月搜索量） | 例: N | documentation |
| `searches` | Integer | 未说明 null | 搜索量 | 例: 21582 | documentation |
| `purchases` | Integer | 未说明 null | 月购买量 | 例: 1996 | documentation |
| `purchaseRate` | Float | 未说明 null | 月购买率 | 例: 0.0925 | documentation |
| `monopolyClickRate` | Float | 未说明 null | 点击垄断率 | 例: 0.3 | documentation |
| `products` | Integer | 未说明 null | 商品数 | 例: 1645 | documentation |
| `adProducts` | Integer | 未说明 null | 广告竞品数 | 例: 34 | documentation |
| `supplyDemandRatio` | Float | 未说明 null | 供需比 | 例: 13.12 | documentation |
| `avgPrice` | Float | 未说明 null | 平均价格 | 例: 36.14 | documentation |
| `avgRatings` | Integer | 未说明 null | 平均评分数 | 例: 12223 | documentation |
| `avgRating` | Float | 未说明 null | 平均评分值 | 例: 4.5 | documentation |
| `bidMin` | Float | 未说明 null | 最小PPC价格 | 例: 1.34 | documentation |
| `bidMax` | Float | 未说明 null | 最大PPC价格 | 例: 3.21 | documentation |
| `bid` | Float | 未说明 null | PPC价格 | 例: 1.6 | documentation |
| `cvsShareRate` | Float | 未说明 null | 转化共享率 | 例: 0.3084 | documentation |
| `wordCount` | Integer | 未说明 null | 单词个数 | 例: 4 | documentation |
| `titleDensity` | Integer | 未说明 null | 标题密度 | 例: 42.9 | documentation |
| `spr` | Integer | 未说明 null | SPR | 例: 6 | documentation |
| `relevancy` | Double | 未说明 null | 相关度 | 例: 28.6 | documentation |
| `amazonChoice` | Boolean | 未说明 null | 亚马逊推荐词 true是的 false不是 | 例: false | documentation |
| `searchRank` | Integer | 未说明 null | 搜索排名 | 例: 17910 | documentation |
| `searchRank.code` | String | 未说明 null | 类目代码 | 例: electronics | documentation |
| `searchRank.label` | String | 未说明 null | 类目名称 | 例: Electronics | documentation |
| `clicks` | Integer | 未说明 null | 点击量 | 例: 10 | documentation |
| `impressions` | Long | 未说明 null | 展示量 | 例: 20 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/keyword/miner' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "keyword": "test"}'
```

</details>

##### `product_node` — 查产品类目

- id: `sellersprite:product_node`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `GET https://api.sellersprite.com/v1/product/node`
- 说明: 查产品类目 — SellerSprite MCP code product_node (GET https://api.sellersprite.com/v1/product/node).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Category id/label lookup; refresh rarely, it is reference data.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `nodeIdPath` | String | 否 false | 类目节点 id 字符串，2619525011:3741271:3741281 |  | documentation |
| `keyword` | String | 否 false | 搜索关键字，nodeId或类目名称，Books 或者 4053 |  | documentation |
| `month` | String | 否 false | 查询历史月份类目，格式yyyyMM，202502 |  | documentation |

**响应字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `nodeIdPath` | String | 未说明 null | 类目 id 字符串，即 nodeIdPath | 例: 2619525011:3741271 | documentation |
| `nodeLabelPath` | String | 未说明 null | 类目名称 | 例: Appliances:Dishwashers | documentation |
| `products` | Integer | 未说明 null | 类目下产品数 | 例: 42 | documentation |
| `nodeLabelLocale` | String | 未说明 null | 类目节点名称中文 | 例: 洗碗机 | documentation |
| `nodeLabelPathLocale` | String | 未说明 null | 类目所属所有节点名称中文 | 例: 大家电:洗碗机 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/product/node' \
  -H 'secret-key: Your Secret' \
  -G -d 'marketplace=US'
```

</details>

##### `asin_coupon_trend` — ASIN优惠趋势

- id: `sellersprite:asin_coupon_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `GET https://api.sellersprite.com/v1/asin/{marketplace}/{asin}/coupon-trend`
- 说明: ASIN优惠趋势 — SellerSprite MCP code asin_coupon_trend (GET https://api.sellersprite.com/v1/asin/{marketplace}/{asin}/coupon-trend).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Coupon history; weekly is usually enough unless promo response is being monitored.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（2）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `asin` | String | 是 true | B08GHW4TBS |  | documentation |

**响应字段（7）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | marketplace |  | documentation |
| `asin` | String | 未说明 null | asin |  | documentation |
| `date` | String | 未说明 null | 日期 |  | documentation |
| `type` | String | 未说明 null | 优惠类型 | 例: M: 减免金额, P: 百分比折扣 | documentation |
| `asinPrice` | Float | 未说明 null | ASIN价格 |  | documentation |
| `couponPrice` | Float | 未说明 null | 优惠金额 |  | documentation |
| `finalPrice` | Float | 未说明 null | 实际价格 |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/asin/{marketplace}/{asin}/coupon-trend' \
  -H 'secret-key: Your Secret' \
  -G -d 'marketplace=US&asin=B08GHW4TBS'
```

</details>

##### `asin_detail_with_coupon_trend` — ASIN详情及优惠趋势

- id: `sellersprite:asin_detail_with_coupon_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `GET https://api.sellersprite.com/v1/asin/{marketplace}/{asin}/with-coupon-trend`
- 说明: ASIN详情及优惠趋势 — SellerSprite MCP code asin_detail_with_coupon_trend (GET https://api.sellersprite.com/v1/asin/{marketplace}/{asin}/with-coupon-trend).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Detail plus coupon trend in one call; prefer this over two calls when both are needed.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（2）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `asin` | String | 是 true | B08GHW4TBS |  | documentation |

**响应字段（61）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | Object | 未说明 null | Asin Object |  | documentation |
| `asin.asin` | String | 未说明 null | asin | 例: B08GHW4TBS | documentation |
| `asin.asinUrl` | String | 未说明 null | asin url | 例: https://www.amazon.com/dp/B08GHW4TBS | documentation |
| `asin.availableDate` | Long | 未说明 null | 上架日期 | 例: 1609059137000 | documentation |
| `asin.badge` | Badge | 未说明 null | 标识 | 例: 包括了下面 5 个标识 | documentation |
| `asin.badge.bestSeller` | String | 未说明 null | Best Seller 标识 | 例: Y 或者 N | documentation |
| `asin.badge.amazonChoice` | String | 未说明 null | amazon choice 标识 | 例: Y 或者 N | documentation |
| `asin.badge.newRelease` | String | 未说明 null | release 标识 | 例: Y 或者 N | documentation |
| `asin.badge.ebc` | String | 未说明 null | A+页面 | 例: Y 或者 N | documentation |
| `asin.badge.video` | String | 未说明 null | 视频介绍 | 例: Y 或者 N | documentation |
| `asin.brand` | String | 未说明 null | 品牌 | 例: mermaker | documentation |
| `asin.brandUrl` | String | 未说明 null | 品牌 URL | 例: /stores/Mermaker/page/984A6448-1C68-4CCA-AD5A-D574EA2D65D5?ref_=ast_bln | documentation |
| `asin.bsrId` | String | 未说明 null | bsr id | 例: home-garden | documentation |
| `asin.bsrLabel` | String | 未说明 null | bsr 标签 | 例: Home & Kitchen | documentation |
| `asin.bsrRank` | Integer | 未说明 null | bsr 排名 | 例: 1006 | documentation |
| `asin.createdTime` | Long | 未说明 null | 创建时间 | 例: 1606467137000 | documentation |
| `asin.dimensions` | String | 未说明 null | 尺寸 | 例: 7 x 6 x 0.6 inches | documentation |
| `asin.firstRatingDate` | Long | 未说明 null | 第一次评论时间 | 例: 1609059137000 | documentation |
| `asin.imageUrl` | String | 未说明 null | 图片链接 | 例: https://images-na.ssl-images-amazon.com/images/I/412616zl5YL .AC_US200.jpg | documentation |
| `asin.lqs` | Integer | 未说明 null | Listing 页面质量得分 | 例: 97 | documentation |
| `asin.nodeId` | String | 未说明 null | 节点 id | 例: 1063280 | documentation |
| `asin.nodeIdPath` | String | 未说明 null | 节点 id 串 | 例: 1055398:1063252:1063280 | documentation |
| `asin.nodeLabelPath` | String | 未说明 null | 类目名称串 | 例: Home & Kitchen:Bedding:Blankets & Throws | documentation |
| `asin.nodeLabelPathLocale` | String | 未说明 null | 类目名称串中文 | 例: 家居厨房用品:床上用品:毯子、盖毯 | documentation |
| `asin.parent` | String | 未说明 null | 父 asin | 例: B07V5GB9B5 | documentation |
| `asin.price` | Float | 未说明 null | 价格 | 例: 21.99 | documentation |
| `asin.questions` | Integer | 未说明 null | 问题数量 | 例: 5 | documentation |
| `asin.rating` | Float | 未说明 null | 评分 | 例: 4.8 | documentation |
| `asin.ratings` | Integer | 未说明 null | 评分数 | 例: 29229 | documentation |
| `asin.reviews` | Integer | 未说明 null | 评论数 | 例: 9229 | documentation |
| `asin.variantRatings` | Integer | 未说明 null | 子体评分数 | 例: 12454 | documentation |
| `asin.variantReviews` | Integer | 未说明 null | 子体评论数 | 例: 3211 | documentation |
| `asin.sellerId` | String | 未说明 null | 卖家 id | 例: A13AJ1GXFINAZ | documentation |
| `asin.sellerName` | String | 未说明 null | 卖家名称 | 例: Mermaker | documentation |
| `asin.fulfillment` | String | 未说明 null | 配送方式 | 例: FBA | documentation |
| `asin.sellers` | Integer | 未说明 null | 卖家数 | 例: 1 | documentation |
| `asin.skuList` | List | 未说明 null | sku | 例: ["Color: Beige","Size: 47 inches"] | documentation |
| `asin.marketplace` | String | 未说明 null | String | 例: 见表 1.2 | documentation |
| `asin.title` | String | 未说明 null | 标题 | 例: mermaker Burritos Tortilla Blanket 2.0 Double Sided 47 inches for Adult and Kids,Giant Funny Realistic Food Throw Blanket,285 GSM Novelty Soft Flannel Taco Blanket (Yellow Blanket-Double Sided) | documentation |
| `asin.features` | List | 未说明 null | 五点描述 |  | documentation |
| `asin.overviews` | String | 未说明 null | 详情，json格式字符串 |  | documentation |
| `asin.updatedTime` | Long | 未说明 null | 更新时间 | 例: 1609059137000 | documentation |
| `asin.variationList` | List | 未说明 null | 变体 | 例: [{"asin":"B07V5GB9B5","attribute":"Beige"},{"asin":"B08H86SSSF","attribute":"Cookie"}] | documentation |
| `asin.variations` | Integer | 未说明 null | 变体数量 | 例: 14 | documentation |
| `asin.weight` | String | 未说明 null | 重量 | 例: 15.2 ounces | documentation |
| `asin.zoomImageUrl` | String | 未说明 null | 大图 URL | 例: https://images-na.ssl-images-amazon.com/images/I/412616zl5YL .AC_US600.jpg | documentation |
| `asin.subcategories` | Object | 未说明 null | 子类目信息 |  | documentation |
| `asin.subcategories.rank` | Integer | 未说明 null | 子类目排名 | 例: 1 | documentation |
| `asin.subcategories.code` | String | 未说明 null | 子类目code | 例: 17874234011 | documentation |
| `asin.subcategories.label` | String | 未说明 null | 子类目标签 | 例: Kids' Throw Blankets | documentation |
| `asin.deliveryPrice` | Float | 未说明 null | 卖家运费,-1表示没有 | 例: 4 | documentation |
| `asin.primePrice` | Float | 未说明 null | prime价格，-1表示没有 | 例: 42 | documentation |
| `asin.coupon` | String | 未说明 null | 优惠卷 | 例: [save $20] | documentation |
| `couponTrends` | List | 未说明 null | Coupon Trends |  | documentation |
| `couponTrends.marketplace` | String | 未说明 null | marketplace | 例: 见表 1.2 | documentation |
| `couponTrends.asin` | String | 未说明 null | asin | 例: B08GHW4TBS | documentation |
| `couponTrends.date` | String | 未说明 null | 日期 |  | documentation |
| `couponTrends.type` | String | 未说明 null | 优惠类型 | 例: M: 减免金额, P: 百分比折扣 | documentation |
| `couponTrends.asinPrice` | Float | 未说明 null | ASIN价格 |  | documentation |
| `couponTrends.couponPrice` | Float | 未说明 null | 优惠金额 |  | documentation |
| `couponTrends.finalPrice` | Float | 未说明 null | 实际价格 |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/asin/{marketplace}/{asin}/with-coupon-trend' \
  -H 'secret-key: Your Secret' \
  -G -d 'marketplace=US&asin=B08GHW4TBS'
```

</details>


##### `asin_prediction` — ASIN 销量预测

- id: `sellersprite:asin_prediction`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `GET https://api.sellersprite.com/v1/sales/prediction/asin`
- 说明: ASIN 销量预测 — SellerSprite MCP code asin_prediction (GET https://api.sellersprite.com/v1/sales/prediction/asin).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Monthly sales prediction per ASIN; refresh monthly, not daily.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（2）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场,见表1.2，US |  | documentation |
| `asin` | String | 是 true | B07Z82895W |  | documentation |

**响应字段（21）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asinDetail` | Object | 未说明 null | asin明细 |  | documentation |
| `asinDetail.asin` | String | 未说明 null | asin | 例: B00CFM8DI2 | documentation |
| `asinDetail.title` | String | 未说明 null | 标题 | 例: Boot Bananas Original Shoe Deodorizer | documentation |
| `asinDetail.brand` | String | 未说明 null | 平台 | 例: Boot Bananas | documentation |
| `asinDetail.availableDate` | Long | 未说明 null | 上架时间 | 例: 1397001600000 | documentation |
| `asinDetail.category` | String | 未说明 null | 类目名称 | 例: Clothing, Shoes & Jewelry | documentation |
| `asinDetail.categoryId` | String | 未说明 null | 类目id | 例: 7141123011 | documentation |
| `asinDetail.imageUrl` | String | 未说明 null | 图片URL | 例: https://images-na.ssl-images-amazon.com/images/I/41AGxmiW-vL._AC_US600_.jpg | documentation |
| `asinDetail.ratings` | Integer | 未说明 null | 评分数 | 例: 32004 | documentation |
| `asinDetail.rating` | Float | 未说明 null | 评分值 | 例: 4.6 | documentation |
| `dailyItemList` | List | 未说明 null | 日销量预测明细 |  | documentation |
| `dailyItemList.date` | String | 未说明 null | 日期 | 例: 2026-01-01 | documentation |
| `dailyItemList.bsr` | Integer | 未说明 null | bsr | 例: 48614 | documentation |
| `dailyItemList.sales` | Integer | 未说明 null | 销量 | 例: 14 | documentation |
| `dailyItemList.amount` | Float | 未说明 null | 销售额 | 例: 200 | documentation |
| `dailyItemList.price` | Float | 未说明 null | 单价 | 例: 20 | documentation |
| `monthItemList` | List | 未说明 null | 月销量预测明细 |  | documentation |
| `monthItemList.date` | String | 未说明 null | 日期 | 例: 2026-01 | documentation |
| `monthItemList.sales` | Integer | 未说明 null | 销量 | 例: 14 | documentation |
| `monthItemList.amount` | Float | 未说明 null | 销售额 | 例: 200 | documentation |
| `monthItemList.price` | Float | 未说明 null | 单价 | 例: 20 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/sales/prediction/asin' \
  -H 'secret-key: Your Secret' \
  -G -d 'marketplace=US&asin=B08GHW4TBS'
```

</details>

##### `bsr_prediction` — BSR销量预测

- id: `sellersprite:bsr_prediction`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `GET https://api.sellersprite.com/v1/sales/prediction/bsr`
- 说明: BSR销量预测 — SellerSprite MCP code bsr_prediction (GET https://api.sellersprite.com/v1/sales/prediction/bsr).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: BSR-driven sales forecast; monthly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（3）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场,见表1.2，US |  | documentation |
| `bsr` | Integer | 是 true | 大类排名，1024 |  | documentation |
| `categoryId` | String | 是 true | 一级类目节点，查产品类目返回，11260432011 |  | documentation |

**响应字段（9）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场 | 例: US | documentation |
| `bsr` | Integer | 未说明 null | 1 | 例: B07Z82895W | documentation |
| `categoryLabel` | String | 未说明 null | 类目名称 | 例: 2685 | documentation |
| `estDailySales` | Integer | 未说明 null | 预测日销量 | 例: 99 | documentation |
| `estMonthSales` | Integer | 未说明 null | 预测30天销量 | 例: 2965 | documentation |
| `itemList` | List | 未说明 null | 明细 |  | documentation |
| `itemList.bsr` | Integer | 未说明 null | bsr | 例: 1 | documentation |
| `itemList.estDailySales` | Integer | 未说明 null | 预测日销量 | 例: 99 | documentation |
| `itemList.estMonthSales` | Integer | 未说明 null | 预测30天销量 | 例: 2965 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/sales/prediction/bsr' \
  -H 'secret-key: Your Secret' \
  -G -d 'marketplace=US&bsr=2&categoryId='
```

</details>

##### `traffic_keyword` — 关键词反查(流量词列表)

- id: `sellersprite:traffic_keyword`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/traffic/keyword`
- 说明: 关键词反查(流量词列表) — SellerSprite MCP code traffic_keyword (POST https://api.sellersprite.com/v1/traffic/keyword).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Core traffic-keyword list per ASIN (traffic share, rank, ad share). Daily is feasible and is the main traffic-gap signal.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（12）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场,见表1.2，US |  | documentation |
| `asin` | String | 是 true | B07Z82895W |  | documentation |
| `keyword` | String | 否 false | 关键词，phone stand |  | documentation |
| `month` | String | 否 false | 历史月份，不传默认最近30天，202308 |  | documentation |
| `badges` | List | 否 false | 流量词类型，见表1.10 |  | documentation |
| `trafficKeywordTypes` | List | 否 false | 流量占比类型，见表2.0 |  | documentation |
| `conversionKeywordTypes` | List | 否 false | 流量转化类型，见表2.1 |  | documentation |
| `page` | Integer | 否 false | 当前页，默认1 |  | documentation |
| `size` | Integer | 否 false | 每页显示多少条，默认50，最大100，最多查询2000条数据 |  | documentation |
| `order` | Object | 否 false | 排序 |  | documentation |
| `order.field` | String | 否 false | 排序字段，默认：rankPosition见表2.3 |  | documentation |
| `order.desc` | Boolean | 否 false | 是否倒序，false |  | documentation |

**响应字段（54）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场编码 | 例: 见表 1.2 | documentation |
| `asin` | String | 未说明 null | asin | 例: B07Z82895W | documentation |
| `total` | Integer | 未说明 null | 总条数 | 例: 2685 | documentation |
| `items` | List | 未说明 null | 词条 | 例: 1848 | documentation |
| `items.keyword` | String | 未说明 null | 关键词 | 例: 该ASIN近30天或某个自然月进入过亚马逊搜索结果前3页的词 | documentation |
| `items.keywordCn` | String | 未说明 null | 关键词中文翻译 | 例: 手机支架 | documentation |
| `items.searches` | Integer | 未说明 null | 月搜索量 | 例: 指的是一个自然月的月搜索量，比如2025年8月，该关键词在亚马逊站内的搜索总次数 | documentation |
| `items.products` | Integer | 未说明 null | 商品数 | 例: 指搜索该关键词后出现了多少个相关的产品 | documentation |
| `items.purchases` | Integer | 未说明 null | 月购买量 | 例: 在亚马逊站内搜索该关键词后产生购买的次数，比如：某用户搜索iphone charger，然后1次购买了1个iphone充电器，2条数据线(关联推荐的商品)，则购买量=1 | documentation |
| `items.purchaseRate` | Float | 未说明 null | 购买率 | 例: 指买家输入该搜索词并点击此细分市场中的任意商品后，买家的购买次数占买家输入该搜索词总次数的比例 | documentation |
| `items.bid` | Float | 未说明 null | PPC竞价 | 例: 亚马逊站内广告Bid价格，系统提供【词组匹配】的Bid建议价格以及范围 | documentation |
| `items.bidMax` | Float | 未说明 null | PPC竞价范围 |  | documentation |
| `items.bidMin` | Float | 未说明 null | PPC竞价范围 |  | documentation |
| `items.badges` | List | 未说明 null | 曝光位置 | 例: ASIN在对应关键词的搜索结果下曝光的具体位置， 见表1.10 | documentation |
| `items.rankPosition` | RankPosition | 未说明 null | 自然排名 |  | documentation |
| `items.rankPosition.page` | Integer | 未说明 null | 第几页 | 例: 3 | documentation |
| `items.rankPosition.pageSize` | Integer | 未说明 null | 每页多少条数据 | 例: 60 | documentation |
| `items.rankPosition.index` | Integer | 未说明 null | 当前页排第几 | 例: 10 | documentation |
| `items.rankPosition.position` | Integer | 未说明 null | 总结果中排第几 | 例: 106 | documentation |
| `items.rankPosition.updatedTime` | long | 未说明 null | 排名时间 |  | documentation |
| `items.adPosition` | AdPosition | 未说明 null | 广告排名 |  | documentation |
| `items.adPosition.page` | Integer | 未说明 null | 第几页 | 例: 2 | documentation |
| `items.adPosition.pageSize` | Integer | 未说明 null | 每页多少条数据 | 例: 63 | documentation |
| `items.adPosition.index` | Integer | 未说明 null | 当前页排第几 | 例: 37 | documentation |
| `items.adPosition.position` | Integer | 未说明 null | 总结果中排第几 | 例: 85 | documentation |
| `items.adPosition.updatedTime` | long | 未说明 null | 排名时间 |  | documentation |
| `items.searchesRank` | Integer | 未说明 null | 周搜索量排名 | 例: 数据来源于亚马逊ABA数据的关键词搜索频率排名（Search Frequency Rank），数字越小表示排名越靠前，搜索量越高 | documentation |
| `items.searchesRankTimeFrom` | Long | 未说明 null | 周搜索量排名时间范围 |  | documentation |
| `items.searchesRankTimeTo` | Long | 未说明 null | searchesRankTimeTo |  | documentation |
| `items.latest1daysAds` | Integer | 未说明 null | 最近1天广告竞品数 | 例: 表示近1天内进入过该关键词搜索结果前3页的广告产品总数，包括SP广告、HR广告、品牌广告和视频广告 | documentation |
| `items.latest7daysAds` | Integer | 未说明 null | 最近7天广告竞品数 | 例: 表示近7天内进入过该关键词搜索结果前3页的广告产品总数，包括SP广告、HR广告、品牌广告和视频广告 | documentation |
| `items.latest30daysAds` | Integer | 未说明 null | 最近30天广告竞品数 | 例: 表示近30天内进入过该关键词搜索结果前3页的广告产品总数，包括SP广告、HR广告、品牌广告和视频广告 | documentation |
| `items.supplyDemandRatio` | Float | 未说明 null | 供需比 | 例: 搜索量(需求) / 商品数(供应)，在同类市场中，需供比值越高，则代表该市场需求越强劲 | documentation |
| `items.trafficPercentage` | Float | 未说明 null | 流量占比 | 例: 指的是产品通过不同流量词获得的曝光量占比 | documentation |
| `items.trafficKeywordType` | String | 未说明 null | 流量占比类型 | 例: 见表2.0 | documentation |
| `items.conversionKeywordType` | String | 未说明 null | 转换效果类型 | 例: 见表2.1 | documentation |
| `items.calculatedWeeklySearches` | Float | 未说明 null | 预估周曝光量 | 例: 指的是该关键词本周内给产品带来的预估曝光量，非该词在亚马逊的总搜索量 | documentation |
| `items.impressions` | Long | 未说明 null | 展示量 | 例: 指一个自然月，比如2024年3月，在某个关键词搜索结果页中所有ASIN的总展示次数，非单个ASIN在关键词下的曝光量 | documentation |
| `items.updatedTime` | Long | 未说明 null | 更新时间 |  | documentation |
| `items.clicks` | Integer | 未说明 null | 点击量 | 例: 指一个自然月，比如2024年3月，在某个关键词搜索结果页中被点击的总次数，非单个ASIN在关键词下的点击量 | documentation |
| `items.naturalRatio` | Float | 未说明 null | 流量分布-自然占比 | 例: 0.9312 | documentation |
| `items.adRatio` | Float | 未说明 null | 流量分布-广告占比 | 例: 0.0688 | documentation |
| `stats` | List | 未说明 null | 高频词 |  | documentation |
| `stats.keywords` | String | 未说明 null | 词 | 例: phone | documentation |
| `stats.total` | Integer | 未说明 null | 总条数 | 例: 90 | documentation |
| `stats.total.page` | Integer | 未说明 null | 第几页；源表重复出现该路径，第 1/2 条（同层级存在未标注父字段的并列子块） | 例: 3 | documentation |
| `stats.total.pageSize` | Integer | 未说明 null | 每页多少条数据；源表重复出现该路径，第 1/2 条（同层级存在未标注父字段的并列子块） | 例: 60 | documentation |
| `stats.total.index` | Integer | 未说明 null | 当前页排第几；源表重复出现该路径，第 1/2 条（同层级存在未标注父字段的并列子块） | 例: 10 | documentation |
| `stats.total.position` | Integer | 未说明 null | 总结果中排第几；源表重复出现该路径，第 1/2 条（同层级存在未标注父字段的并列子块） | 例: 106 | documentation |
| `stats.total.updatedTime` | long | 未说明 null | 排名时间 |  | documentation |
| `stats.total.page` | Integer | 未说明 null | 第几页；源表重复出现该路径，第 2/2 条（同层级存在未标注父字段的并列子块） | 例: 2 | documentation |
| `stats.total.pageSize` | Integer | 未说明 null | 每页多少条数据；源表重复出现该路径，第 2/2 条（同层级存在未标注父字段的并列子块） | 例: 63 | documentation |
| `stats.total.index` | Integer | 未说明 null | 当前页排第几；源表重复出现该路径，第 2/2 条（同层级存在未标注父字段的并列子块） | 例: 37 | documentation |
| `stats.total.position` | Integer | 未说明 null | 总结果中排第几；源表重复出现该路径，第 2/2 条（同层级存在未标注父字段的并列子块） | 例: 85 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/traffic/keyword' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace":"US","month":"202507","asin":"B07Z82895W","page":1,"size":1}'
```

</details>

##### `keepa_info` — 商品趋势详情(keepa)

- id: `sellersprite:keepa_info`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `GET https://api.sellersprite.com/v1/keepa/{marketplace}/{asin}`
- 说明: 商品趋势详情(keepa) — SellerSprite MCP code keepa_info (GET https://api.sellersprite.com/v1/keepa/{marketplace}/{asin}).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Keepa-backed price/rank history; heavier payload, weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `asin` | String | 是 true | B08GHW4TBS |  | documentation |
| `startTimestamp` | Long | 否 false | Trend Data Start Timestamp |  | documentation |
| `endTimestamp` | Long | 否 false | Trend Data End Timestamp |  | documentation |
| `dailyLatest` | Boolean | 否 false | Only Get Daily Latest Data |  | documentation |

**响应字段（42）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场 | 例: 见表 1.2 | documentation |
| `asin` | String | 未说明 null | asin | 例: B07V34QQ3C | documentation |
| `dataAsin` | String | 未说明 null | 实际返回Keepa数据的ASIN | 例: B07V34QQ3C | documentation |
| `parentAsin` | String | 未说明 null | 父体ASIN | 例: B0CWW9N7QW | documentation |
| `variationAsins` | List | 未说明 null | 变体ASIN列表 | 例: ["B0CN2PBVNS","B0BT4PMNY4","B0C6FYKC3D","B0CSLMG2TF","B0CGGPC6G3","B0BXG8L46Y","B0CRSZGN9L","B07V34QQ3C"] | documentation |
| `rootCategory` | String | 未说明 null | BSR大类节点ID | 例: 172282 | documentation |
| `rootCategoryLabel` | String | 未说明 null | 跟类目 | 例: Electronics | documentation |
| `salesRankReference` | String | 未说明 null | 排名节点ID | 例: 541966 | documentation |
| `salesRankReferenceHistory` | List | 未说明 null | 排名节点变动历史 | 例: PairStrDto 趋势字符串数据结构 | documentation |
| `nodeIdPath` | String | 未说明 null | 上架类目全路径 | 例: 172282:541966:13896617011:565098:13896597011 | documentation |
| `nodeLabelPath` | String | 未说明 null | 上架类目名称全路径 | 例: Electronics:Computers & Accessories:Computers & Tablets:Desktops:Towers | documentation |
| `productStatus` | String | 未说明 null | 商品状态 | 例: STANDARD:everything accessibleDOWNLOADABLE:no marketplace/3rd party price dataEBOOK:no price data and sales rank accessibleINACCESSIBLE:no data accessibleINVALID:invalid or deprecated asinVARIATION_PARENT:product is a parent ASINUNKNOWN:null of status | documentation |
| `availabilityAmazon` | String | 未说明 null | 亚马逊跟卖转态 | 例: -1 | documentation |
| `title` | String | 未说明 null | 标题 | 例: iBUYPOWER Gaming PC Computer Desktop Element 9260 (Intel Core i7-9700F 3.0Ghz, NVIDIA GeForce GTX 1660 Ti 6GB, 16GB DDR4, 240GB SSD, 1TB HDD, Wi-Fi & Windows 10 Home) Black | documentation |
| `brand` | String | 未说明 null | 品牌 | 例: iBUYPOWER | documentation |
| `asinUrl` | String | 未说明 null | ASIN链接 | 例: https://www.amazon.com/dp/B07V34QQ3C | documentation |
| `brandUrl` | String | 未说明 null | 品牌链接 | 例: https://www.amazon.com/s?k=iBUYPOWER | documentation |
| `salesRankUrl` | String | 未说明 null | 销售排名链接 | 例: https://www.amazon.com/b/?node=541966 | documentation |
| `imageUrl` | String | 未说明 null | 商品缩略图200*200 | 例: https://images-na.ssl-images-amazon.com/images/I/711nEj5l5SL._AC_US200_.jpg | documentation |
| `zoomImageUrl` | String | 未说明 null | 商品大图600*600 | 例: https://images-na.ssl-images-amazon.com/images/I/711nEj5l5SL._AC_US600_.jpg | documentation |
| `imageUrls` | List | 未说明 null | 商品图片列表 | 例: ["https://images-na.ssl-images-amazon.com/images/I/711nEj5l5SL._AC_US200_.jpg","https://images-na.ssl-images-amazon.com/images/I/61bpfnvHjqL._AC_US200_.jpg",......] | documentation |
| `dimensions` | String | 未说明 null | 净尺寸 | 例: 97 | documentation |
| `weight` | String | 未说明 null | 净重量 | 例: 1063280 | documentation |
| `weightGram` | Integer | 未说明 null | 净重数值 单位统一为：克(g) | 例: 1055398:1063252:1063280 | documentation |
| `pkgDimensions` | String | 未说明 null | 打包尺寸 | 例: 22 x 19.9 x 12.4 inches | documentation |
| `pkgDimensionsSize` | List | 未说明 null | 打包尺寸 长/宽/高 单位统一为：厘米(cm) | 例: [558,506,316] | documentation |
| `pkgWeight` | String | 未说明 null | 打包重量 | 例: 0.11 pounds | documentation |
| `pkgWeightGram` | Integer | 未说明 null | 打包重量数值 单位统一为：克(g) | 例: 13660 | documentation |
| `fbaFees` | Float | 未说明 null | FBA总费用 | 例: 26.11 | documentation |
| `fbaItems` | String | 未说明 null | FBA费用项明细JSON串，包含：仓储费，仓储费税，运送打包费，运送打包费税 | 例: "{\"pickAndPackFeeTax\":0,\"storageFee\":0,\"storageFeeTax\":0,\"pickAndPackFee\":26.11}" | documentation |
| `numberOfPages` | Integer | 未说明 null | 在第几页 | 例: -1 | documentation |
| `numberOfItems` | Integer | 未说明 null | 在第几个 | 例: 1 | documentation |
| `price` | List | 未说明 null | 价格趋势 | 例: 见 PairNumberDto 趋势数字数据结构 | documentation |
| `dealPrice` | List | 未说明 null | 成交价趋势 | 例: 见 PairNumberDto 趋势数字数据结构 | documentation |
| `buyBox` | List | 未说明 null | 黄金购物车价格趋势 | 例: 见 PairNumberDto 趋势数字数据结构 | documentation |
| `priceList` | List | 未说明 null | 划线价格 | 例: 见 PairNumberDto 趋势数字数据结构 | documentation |
| `buyBoxSellerIdHistory` | List | 未说明 null | 黄金购物车卖家Id历史趋势 | 例: PairStrDto 趋势字符串数据结构 | documentation |
| `bsr` | List | 未说明 null | 大类BSR排名历史趋势 | 例: 见 PairNumberDto 趋势数字数据结构 | documentation |
| `subSalesRank` | List | 未说明 null | 小类排名趋势数据 | 例: 见 SubRankTrendDto 小类排名趋势 | documentation |
| `reviews` | List | 未说明 null | 评分数趋势数据 | 例: 见 PairNumberDto 趋势数字数据结构 | documentation |
| `rating` | List | 未说明 null | 评分值趋势数据 | 例: 见 PairNumberDto 趋势数字数据结构 | documentation |
| `sellers` | List | 未说明 null | 卖家数趋势数据 | 例: 见 PairNumberDto 趋势数字数据结构 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/keepa/{marketplace}/{asin}' \
  -H 'secret-key: Your Secret' \
  -G -d 'marketplace=US&asin=B08GHW4TBS'
```

</details>

##### `keyword_research` — 关键词选品

- id: `sellersprite:keyword_research`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/keyword-research`
- 说明: 关键词选品 — SellerSprite MCP code keyword_research (POST https://api.sellersprite.com/v1/keyword-research).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Keyword-level demand screen; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（46）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,yyyyMM格式，支持近24个月的，202203 |  | documentation |
| `departments` | List | 否 false | 查询类目，见关键词选品类目接口，传递code，["automotive","baby-products"] |  | documentation |
| `keywords` | String | 否 false | 关键词，N95 |  | documentation |
| `excludeKeywords` | String | 否 false | 排除的关键字，portable |  | documentation |
| `minSearches` | Integer | 否 false | 最小月搜索量，100 |  | documentation |
| `maxSearches` | Integer | 否 false | 最大月搜索量，300 |  | documentation |
| `minSearchesCr` | Float | 否 false | 最小月搜索量增长率，10 |  | documentation |
| `maxSearchesCr` | Float | 否 false | 最大月搜索量增长率，50.8 |  | documentation |
| `minProducts` | Integer | 否 false | 最小商品数，10 |  | documentation |
| `maxProducts` | Integer | 否 false | 最大商品数，90 |  | documentation |
| `minPurchases` | Integer | 否 false | 最小购买量，100 |  | documentation |
| `maxPurchases` | Integer | 否 false | 最大购买量，500 |  | documentation |
| `minPurchaseRate` | Float | 否 false | 最小购买率，3.2 |  | documentation |
| `maxPurchaseRate` | Float | 否 false | 最大购买率，10.5 |  | documentation |
| `withYearlyGrowth` | Boolean | 否 false | 新细分市场，false |  | documentation |
| `minSearchMonthCv` | Integer | 否 false | 最小月搜索量同比增长值，1000 |  | documentation |
| `maxSearchMonthCv` | Integer | 否 false | 最大月搜索量同比增长值，3000 |  | documentation |
| `minSearchMonthCr` | Float | 否 false | 最小月搜索量同比增长率，5.3 |  | documentation |
| `maxSearchMonthCr` | Float | 否 false | 最大月搜索量同比增长率，30.1 |  | documentation |
| `minSearchNearlyCv` | Integer | 否 false | 最小月搜索量近3个月增长值，6000 |  | documentation |
| `maxSearchNearlyCv` | Integer | 否 false | 最大月搜索量近3个月增长值，20000 |  | documentation |
| `minSearchNearlyCr` | Float | 否 false | 最小月搜索量近3个月增长率，10.3 |  | documentation |
| `maxSearchNearlyCr` | Float | 否 false | 最大月搜索量近3个月增长率，20.4 |  | documentation |
| `marketPeriod` | String | 否 false | 市场周期，见表1.7 |  | documentation |
| `minAvgPrice` | Float | 否 false | 最小均价，20 |  | documentation |
| `maxAvgPrice` | Float | 否 false | 最大均价，30.3 |  | documentation |
| `minRatings` | Integer | 否 false | 最小评分数，2000 |  | documentation |
| `maxRatings` | Integer | 否 false | 最大评分数，3000 |  | documentation |
| `minRating` | Float | 否 false | 最小评分值，3.2 |  | documentation |
| `maxRating` | Float | 否 false | 最大评分值，4.1 |  | documentation |
| `minBid` | Float | 否 false | 最小PPC竞价，6.2 |  | documentation |
| `maxBid` | Float | 否 false | 最大PPC竞价，10.6 |  | documentation |
| `minAraClickRate` | Float | 否 false | 最小点击集中度，20.1 |  | documentation |
| `maxAraClickRate` | Float | 否 false | 最大点击集中度，56.4 |  | documentation |
| `minGoodsValue` | Float | 否 false | 最小货流值，10.1 |  | documentation |
| `maxGoodsValue` | Float | 否 false | 最大货流值，41.1 |  | documentation |
| `minSupplyDemandRatio` | Float | 否 false | 最小供需比，5.6 |  | documentation |
| `maxSupplyDemandRatio` | Float | 否 false | 最大供需比，10.4 |  | documentation |
| `minWordCount` | Integer | 否 false | 最小单词个数，1 |  | documentation |
| `maxWordCount` | Integer | 否 false | 最大单词个数，3 |  | documentation |
| `page` | Integer | 否 false | 页码，从 1 开始，默认：1 |  | documentation |
| `size` | Integer | 否 false | 每页条数，默认15，最大：15 |  | documentation |
| `order` | Object | 否 false | 排序 |  | documentation |
| `order.field` | String | 否 false | 排序字段，见表1.8 |  | documentation |
| `order.desc` | boolean | 否 false | true为降序 false为升序，默认降序 |  | documentation |

**响应字段（48）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场 | 例: US | documentation |
| `keywords` | String | 未说明 null | 关键词 | 例: polaroid cameras | documentation |
| `searches` | Integer | 未说明 null | 搜索量 | 例: 141356 | documentation |
| `clicks` | Integer | 未说明 null | 点击量 | 例: 在某个关键词搜索结果页中被点击的总次数非单个ASIN在关键词下的点击量 | documentation |
| `impressions` | Long | 未说明 null | 展示量 | 例: 在某个关键词搜索结果页中所有ASIN的总展示次数非单个ASIN在关键词下的曝光量 | documentation |
| `purchases` | Integer | 未说明 null | 月购买量 | 例: 4029 | documentation |
| `growth` | Float | 未说明 null | 增长率 | 例: -25.482092 | documentation |
| `purchaseRate` | Float | 未说明 null | 月购买率 | 例: 0.0285 | documentation |
| `products` | Integer | 未说明 null | 产品数 | 例: 173 | documentation |
| `supplyDemandRatio` | Float | 未说明 null | 供需比 | 例: 817.09 | documentation |
| `searchDepartments` | List | 未说明 null | 类目 |  | documentation |
| `searchDepartments.code` | String | 未说明 null | 类目代码 | 例: electronics | documentation |
| `searchDepartments.label` | String | 未说明 null | 类目名称 | 例: Electronics | documentation |
| `searchDepartments.total` | Integer | 未说明 null | 类目总计 | 例: 141356 | documentation |
| `searchDepartments.ratio` | Float | 未说明 null | 类目占比 | 例: 1 | documentation |
| `month` | String | 未说明 null | 查询月份 | 例: 2022.01 | documentation |
| `supplement` | String | 未说明 null | 是否属于补充关键词 | 例: N | documentation |
| `searchMonthlyCv` | Integer | 未说明 null | 关键词同比增长 | 例: 139749 | documentation |
| `searchMonthlyCr` | Float | 未说明 null | 关键词同比增长率 | 例: 8696.27 | documentation |
| `searchNearlyCv` | Integer | 未说明 null | 关键词近3个月增长值 | 例: -48338 | documentation |
| `searchNearlyCr` | Float | 未说明 null | 关键词近3个月增长率 | 例: -25.48 | documentation |
| `currency` | String | 未说明 null | 货币 | 例: $ | documentation |
| `avgPrice` | Float | 未说明 null | 平均价格 | 例: 116.24 | documentation |
| `avgRatings` | Integer | 未说明 null | 平均评分数 | 例: 2584 | documentation |
| `avgRating` | Float | 未说明 null | 平均评论数 | 例: 4.5 | documentation |
| `relationAsinList` | List | 未说明 null | 关键词关联asin | 例: 4.8 | documentation |
| `relationAsinList.price` | Float | 未说明 null | 价格 | 例: 59.95 | documentation |
| `relationAsinList.ratings` | Integer | 未说明 null | 评分数 | 例: 20115 | documentation |
| `relationAsinList.rating` | Float | 未说明 null | 评分 | 例: 4.7 | documentation |
| `bidMin` | Float | 未说明 null | bid最小价格 | 例: 0.987 | documentation |
| `bidMax` | Float | 未说明 null | bid最大价格 | 例: 2.54 | documentation |
| `bid` | Float | 未说明 null | bid价格 | 例: 1.26 | documentation |
| `araClickRate` | Float | 未说明 null | 点击垄断率 | 例: 0.2633 | documentation |
| `araShareRate` | Float | 未说明 null | 共享转化率 | 例: 0.2633 | documentation |
| `araAsinList` | List | 未说明 null | 点击前三ASIN |  | documentation |
| `araAsinList.asin` | String | 未说明 null | asin | 例: B099VDRGG1 | documentation |
| `araAsinList.title` | String | 未说明 null | title | 例: Fujifilm Instax Mini 9 | documentation |
| `araAsinList.imageUrl` | String | 未说明 null | 图片 | 例: https://m.media-amazon.com/images/I/51aZiZaicYL._AC_US200_.jpg | documentation |
| `araAsinList.clickRate` | Double | 未说明 null | 点击率 | 例: 0.116 | documentation |
| `araAsinList.conversionShareRate` | Double | 未说明 null | 转化率 | 例: 0.1217 | documentation |
| `goodsValue` | Float | 未说明 null | 货流值 | 例: 0.0108 | documentation |
| `brands` | List | 未说明 null | TOP3 品牌 | 例: ["LEGO","Jorumo","Nifeliz"] | documentation |
| `categories` | List | 未说明 null | TOP3 类目 | 例: ["Toys","Home","Mobile_Apps"] | documentation |
| `titleDensityExact` | String | 未说明 null | 标题密度首页商品包含该关键词的数量（不含广告位） | 例: 21 | documentation |
| `marketPeriod` | String | 未说明 null | 市场周期 | 例: S11,S12 | documentation |
| `brand` | String | 未说明 null | 品牌 | 例: Fujifilm | documentation |
| `hasBrandWord` | Boolean | 未说明 null | 是否存在品牌词 | 例: false | documentation |
| `keywordCn` | String | 未说明 null | 中文翻译 | 例: 宝丽来相机 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/keyword-research' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace":"US","month":"202507","keywords":"child","page":1,"size":1}'
```

</details>

##### `keyword_research_trends` — 关键词选品-趋势数据

- id: `sellersprite:keyword_research_trends`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/keyword-research/trends`
- 说明: 关键词选品-趋势数据 — SellerSprite MCP code keyword_research_trends (POST https://api.sellersprite.com/v1/keyword-research/trends).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Trend series for screened keywords; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（2）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `keyword` | String | 是 true |  |  | documentation |

**响应字段（10）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `time` | String | 未说明 null | 时间 |  | documentation |
| `keywrod` | String | 未说明 null | 关键词 |  | documentation |
| `keywrodCn` | String | 未说明 null | 关键词-中文 |  | documentation |
| `keywrodJp` | String | 未说明 null | 关键词-日文 |  | documentation |
| `search` | Integer | 未说明 null | 搜索量 |  | documentation |
| `purchase` | BigDecimal | 未说明 null | 购买量 |  | documentation |
| `purchaseRate` | BigDecimal | 未说明 null | 购买率 |  | documentation |
| `yearlyGrowth` | BigDecimal | 未说明 null | 同比增长率 |  | documentation |
| `chainGrowth` | BigDecimal | 未说明 null | 环比增长率 |  | documentation |
| `threeMonthGrowth` | BigDecimal | 未说明 null | 三个月增长率 |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/keyword-research/trends' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "keyword": "test"}'
```

</details>

##### `traffic_keyword_stat` — 流量词统计

- id: `sellersprite:traffic_keyword_stat`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `GET https://api.sellersprite.com/v1/traffic/keyword/stat/{marketplace}/{asin}`
- 说明: 流量词统计 — SellerSprite MCP code traffic_keyword_stat (GET https://api.sellersprite.com/v1/traffic/keyword/stat/{marketplace}/{asin}).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Aggregated traffic statistics per ASIN; daily alongside traffic_keyword.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（3）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场,见表1.2，US |  | documentation |
| `asin` | String | 是 true | B07Z82895W |  | documentation |
| `month` | String | 否 false | 查询月份，202605 |  | documentation |

**响应字段（15）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场 | 例: US | documentation |
| `asin` | String | 未说明 null | asin | 例: B07Z82895W | documentation |
| `keywords` | Integer | 未说明 null | 全部流量词条数 | 例: 2685 | documentation |
| `ranks` | Integer | 未说明 null | 自然流量词条数 | 例: 1848 | documentation |
| `ads` | Integer | 未说明 null | 广告流量词条数 | 例: 1414 | documentation |
| `calcTime` | Long | 未说明 null | 最近计算时间 |  | documentation |
| `badgeCount` | Object | 未说明 null | 流量词类型统计 |  | documentation |
| `badgeCount.ns` | Integer | 未说明 null | 自然搜索词数量 | 例: 1070 | documentation |
| `badgeCount.ac` | Integer | 未说明 null | AC推荐词数量 | 例: 0 | documentation |
| `badgeCount.er` | Integer | 未说明 null | ER推荐词数量 | 例: 42 | documentation |
| `badgeCount.fs` | Integer | 未说明 null | 4星推荐词数量 | 例: 0 | documentation |
| `badgeCount.hr` | Integer | 未说明 null | HR广告词数量 | 例: 117 | documentation |
| `badgeCount.sb` | Integer | 未说明 null | 品牌广告词数量 | 例: 334 | documentation |
| `badgeCount.sv` | Integer | 未说明 null | 视频广告词数量 | 例: 208 | documentation |
| `badgeCount.ad` | Integer | 未说明 null | SP广告词数量 | 例: 764 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/traffic/keyword/stat/{marketplace}/{asin}' \
  -H 'secret-key: Your Secret' \
  -G -d 'marketplace=US&asin=B08GHW4TBS'
```

</details>

##### `traffic_listing_stat` — 关联流量统计

- id: `sellersprite:traffic_listing_stat`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `GET https://api.sellersprite.com/v1/traffic/listing/stat/{marketplace}/{asin}`
- 说明: 关联流量统计 — SellerSprite MCP code traffic_listing_stat (GET https://api.sellersprite.com/v1/traffic/listing/stat/{marketplace}/{asin}).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Related-listing traffic statistics; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（2）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场,见表1.2，US |  | documentation |
| `asinList` | List | 否 false | asin列表，["B07Z82895W"] |  | documentation |

**响应字段（9）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场 | 例: US | documentation |
| `asin` | String | 未说明 null | asin | 例: B07Z82895W | documentation |
| `relations` | Integer | 未说明 null | 全部流量 | 例: 1848 | documentation |
| `freeRelations` | Integer | 未说明 null | 免费流量 | 例: 1414 | documentation |
| `paidRelations` | Integer | 未说明 null | 付费流量 | 例: 286 | documentation |
| `calcTime` | Long | 未说明 null | 最近计算时间 |  | documentation |
| `items` | List | 未说明 null | 统计概要 |  | documentation |
| `items.relation` | String | 未说明 null | 关联类型，见表2.2,忽略大小写 | 例: vav | documentation |
| `items.count` | Integer | 未说明 null | 数量 | 例: 3 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/traffic/listing/stat/{marketplace}/{asin}' \
  -H 'secret-key: Your Secret' \
  -G -d 'marketplace=US'
```

</details>

##### `traffic_listing` — 关联流量列表

- id: `sellersprite:traffic_listing`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/traffic/listing/page`
- 说明: 关联流量列表 — SellerSprite MCP code traffic_listing (POST https://api.sellersprite.com/v1/traffic/listing/page).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Related-listing traffic list; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（9）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场,见表1.2，US |  | documentation |
| `asinList` | List | 是 true | asin列表，["B07Z82895W"] |  | documentation |
| `relations` | List | 是 true | 关联类型，见表2.2，["vav"] |  | documentation |
| `variations` | Boolean | 否 false | 是否查询变体，false |  | documentation |
| `page` | Integer | 否 false | 页码，从 1 开始，默认：1 |  | documentation |
| `size` | Integer | 否 false | 每页条数，默认：50 |  | documentation |
| `order` | Object | 否 false | 排序 |  | documentation |
| `order.field` | String | 否 false | 排序字段，见表2.2 |  | documentation |
| `order.desc` | boolean | 否 false | true为降序 false为升序，默认降序 |  | documentation |

**响应字段（40）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | String | 未说明 null | asin | 例: B078J8VPVW | documentation |
| `brand` | String | 未说明 null | 品牌 | 例: Pampers | documentation |
| `brandUrl` | String | 未说明 null | 品牌 URL | 例: https://www.amazon.com/s?k=HP | documentation |
| `imageUrl` | String | 未说明 null | 图片 URL | 例: https://images-na.ssl-images-amazon.com/images/I/51axlzme6aL .AC_US200.jpg | documentation |
| `title` | String | 未说明 null | 商品标题 | 例: Diapers Size 2, 186 Count - Pampers Swaddlers Disposable Baby Diapers, ONE MONTH SUPPLY | documentation |
| `parent` | String | 未说明 null | 父体 | 例: B081RGNL17 | documentation |
| `nodeId` | Long | 未说明 null | 节点 id | 例: 3741281 | documentation |
| `nodeIdPath` | String | 未说明 null | 节点 id 路径字符串 | 例: 2619525011:3741271:3741281 | documentation |
| `nodeLabelPath` | String | 未说明 null | 类目 | 例: Baby Products:Diapering:Disposable Diapers | documentation |
| `bsrId` | String | 未说明 null | BSRid | 例: office-products | documentation |
| `bsr` | Integer | 未说明 null | BSR 排名 | 例: 1 | documentation |
| `units` | Integer | 未说明 null | 月销量 | 例: 26289 | documentation |
| `unitsCr` | Float | 未说明 null | 月销量增长率 | 例: -46.3 | documentation |
| `revenue` | Float | 未说明 null | 月销售额 | 例: 1693537.4 | documentation |
| `price` | Float | 未说明 null | 价格 | 例: 64.42 | documentation |
| `profit` | Float | 未说明 null | 利润率 | 例: 63.92 | documentation |
| `fba` | Float | 未说明 null | fba 运费 | 例: 13.58 | documentation |
| `ratings` | Integer | 未说明 null | 评分数 | 例: 32004 | documentation |
| `ratingsRate` | Float | 未说明 null | 留评率 | 例: 40.57 | documentation |
| `rating` | Float | 未说明 null | 评分 | 例: 4.8 | documentation |
| `ratingsCv` | Integer | 未说明 null | 月度增长数 | 例: 10666 | documentation |
| `ratingDelta` | Integer | 未说明 null | 留评数：近 30 天新增评论数 | 例: 0 | documentation |
| `availableDate` | Long | 未说明 null | 上架时间，时间戳格式 | 例: 1454083200000 | documentation |
| `fulfillment` | String | 未说明 null | 配送方式 | 例: AMZ or FBA or FBM | documentation |
| `variations` | Integer | 未说明 null | 变体数 | 例: 7 | documentation |
| `sellers` | Integer | 未说明 null | 卖家数 | 例: 7 | documentation |
| `sellerId` | String | 未说明 null | BuyBox 卖家 id | 例: A1Y8BVAASXO4R7 | documentation |
| `sellerName` | String | 未说明 null | BuyBox 卖家 | 例: Amazon | documentation |
| `sellerNation` | String | 未说明 null | BuyBox 卖家国籍 | 例: 见表 1.5 | documentation |
| `badge` | Badge | 未说明 null | 标识 | 例: 包括了下面 5 个标识 | documentation |
| `badge.bestSeller` | String | 未说明 null | Best Seller 标识 | 例: Y 或者 N | documentation |
| `badge.amazonChoice` | String | 未说明 null | amazon choice 标识 | 例: Y 或者 N | documentation |
| `badge.newRelease` | String | 未说明 null | release 标识 | 例: Y 或者 N | documentation |
| `badge.ebc` | String | 未说明 null | A+页面 | 例: Y 或者 N | documentation |
| `badge.video` | String | 未说明 null | 视频介绍 | 例: Y 或者 N | documentation |
| `weight` | String | 未说明 null | 重量 | 例: 8.88 pounds | documentation |
| `dimension` | String | 未说明 null | 尺寸 | 例: 13.3 x 15.8 x 10.6 inches | documentation |
| `dimensionType` | String | 未说明 null | 尺寸类型 | 例: ST,0V | documentation |
| `sku` | String | 未说明 null | sku | 例: ["Color: Beige","Size: 47 inches"] | documentation |
| `sku.amazonChoice` | String | 未说明 null | amazon choice 标识 | 例: Y 或者 N | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/traffic/listing/page' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace":"US","asinList":["B07Z82895W"],"relations":["also_viewed"],"variations":false,"page":1,"size":50}'
```

</details>

##### `traffic_source` — 查流量来源(关键词流向)

- id: `sellersprite:traffic_source`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/traffic/source`
- 说明: 查流量来源(关键词流向) — SellerSprite MCP code traffic_source (POST https://api.sellersprite.com/v1/traffic/source).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Where traffic flows between keywords/listings; weekly, large payload.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（8）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场,见表1.2，US |  | documentation |
| `q` | String | 是 true | asin 或者 关键词，B07Z82895W |  | documentation |
| `month` | String | 是 true | 筛选日期,yyyyMM格式，202203 |  | documentation |
| `page` | Integer | 否 false | 页码，从 1 开始，默认：1 |  | documentation |
| `size` | Integer | 否 false | 每页条数，默认：50最大： 100 |  | documentation |
| `order` | Object | 否 false | 排序 |  | documentation |
| `order.field` | String | 否 false | 排序字段，见表2.4 |  | documentation |
| `order.desc` | boolean | 否 false | true为降序 false为升序，默认降序 |  | documentation |

**响应字段（25）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `keywords` | Integer | 未说明 null | 全部流量词 | 例: 1 | documentation |
| `searchKeywords` | Integer | 未说明 null | 自然搜索词 | 例: 12 | documentation |
| `acKeywords` | String | 未说明 null | AC推荐词 | 例: 13 | documentation |
| `editorialKeywords` | Integer | 未说明 null | ER推荐词 | 例: 13 | documentation |
| `fourStarsKeywords` | Integer | 未说明 null | 4星推荐词 | 例: 14 | documentation |
| `hrKeywords` | Integer | 未说明 null | HR推荐词 | 例: 1 | documentation |
| `adKeywords` | Integer | 未说明 null | SP广告词 | 例: 3 | documentation |
| `videoKeywords` | Integer | 未说明 null | 视频广告词 | 例: 4 | documentation |
| `brandKeywords` | Integer | 未说明 null | 品牌广告词 | 例: 5 | documentation |
| `badgeLabels` | List | 未说明 null | 流量来源概览 | 例: [“SEARCH”, “OFFICIAL”, “AD”] | documentation |
| `badgeDetails` | Map | 未说明 null | 流量来源明细 | 例: {“SEARCH”: [“NATURAL_SEARCHING”],”OFFICIAL”: [“AMAZON_CHOICE”],”AD”: [“SPONSOR_BRAND”,”SPONSOR_VIDEO”,”HIGHLY_RATED”,”ADS”]} | documentation |
| `asinInfo` | Object | 未说明 null | Asin相关信息 |  | documentation |
| `asinInfo.asin` | String | 未说明 null | asin | 例: B078J8VPVW | documentation |
| `asinInfo.asinUrl` | String | 未说明 null | 该asin对应亚马逊地址 | 例: https://www.amazon.com/dp/B08GHW4TBS | documentation |
| `asinInfo.currency` | String | 未说明 null | 货币code | 例: $ | documentation |
| `asinInfo.price` | Float | 未说明 null | 价格 | 例: 23 | documentation |
| `asinInfo.rating` | Float | 未说明 null | 评分 | 例: 234 | documentation |
| `asinInfo.reviews` | Integer | 未说明 null | 评分数 | 例: 23 | documentation |
| `asinInfo.title` | String | 未说明 null | 标题 | 例: Diapers Size 2, 186 Count - Pampers Swaddlers Disposable Baby Diapers, ONE MONTH SUPPLY | documentation |
| `asinInfo.sku` | String | 未说明 null | sku | 例: ["Color: Beige","Size: 47 inches"] | documentation |
| `asinInfo.variations` | Integer | 未说明 null | 变体数 | 例: 2 | documentation |
| `asinInfo.nodeId` | Long | 未说明 null | 类目ID | 例: 12097479011 | documentation |
| `asinInfo.nodeIdPath` | String | 未说明 null | 类目ID路径 | 例: 172282:24046923011:172541:12097479011 | documentation |
| `asinInfo.nodeLabelPath` | String | 未说明 null | 类目路径 | 例: Electronics:Headphones, Earbuds & Accessories:Headphones & Earbuds:Over-Ear Headphones | documentation |
| `asinInfo.bsrRank` | Long | 未说明 null | 大类排名(BSR) | 例: 175204 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/traffic/source' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace":"US","q":"B07Z82895W","month":"202604","page":1,"size":50}'
```

</details>

##### `aba_research_weekly` — ABA 数据选品-按周

- id: `sellersprite:aba_research_weekly`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/aba/research/weekly`
- 说明: ABA 数据选品-按周 — SellerSprite MCP code aba_research_weekly (POST https://api.sellersprite.com/v1/aba/research/weekly).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: ABA weekly top-keyword selection; weekly, aligned to Amazon ABA weeks.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（34）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `date` | String | 否 false | 为空时，查最新周，20230610，限定为周六的日期） |  | documentation |
| `departments` | List | 否 false | 类目列表，["automotive","baby-products"] |  | documentation |
| `excludeKeywords` | String | 否 false | 排除关键词，portable |  | documentation |
| `includeKeywords` | String | 否 false | 包含关键词 |  | documentation |
| `exactFlag` | Boolean | 否 false | 是否精确匹配 |  | documentation |
| `rankGrowthValue` | Integer | 否 false | 搜索增长量 |  | documentation |
| `rankGrowthRate` | Double | 否 false | 搜索增长率 |  | documentation |
| `minRankGrowthRate` | Double | 否 false | 最小排名增长率 |  | documentation |
| `maxRankGrowthRate` | Double | 否 false | 最大排名增长率 |  | documentation |
| `minSearchRank` | Integer | 否 false | 最小排名 |  | documentation |
| `maxSearchRank` | Integer | 否 false | 最大排名 |  | documentation |
| `minSearches` | Integer | 否 false | 最小搜索量 |  | documentation |
| `maxSearches` | Integer | 否 false | 最大搜索量 |  | documentation |
| `minMonopolyClickRate` | Double | 否 false | 最小点击集中度 |  | documentation |
| `maxMonopolyClickRate` | Double | 否 false | 最大点击集中度 |  | documentation |
| `minConversionRate` | Double | 否 false | 最小转化占比 |  | documentation |
| `maxConversionRate` | Double | 否 false | 最大转化占比 |  | documentation |
| `minWordCount` | Integer | 否 false | 最小单词数 |  | documentation |
| `maxWordCount` | Integer | 否 false | 最大单词数 |  | documentation |
| `minSPR` | Integer | 否 false | 最小SPR |  | documentation |
| `maxSPR` | Integer | 否 false | 最大SPR |  | documentation |
| `minTitleDensity` | Integer | 否 false | 最小标题密度 |  | documentation |
| `maxTitleDensity` | Integer | 否 false | 最大标题密度 |  | documentation |
| `minClicks` | Integer | 否 false | 最小点击量，1 |  | documentation |
| `maxClicks` | Integer | 否 false | 最大点击量，10000 |  | documentation |
| `minImpressions` | Integer | 否 false | 最小展示量，10000 |  | documentation |
| `maxImpressions` | Integer | 否 false | 最大展示量，20000 |  | documentation |
| `searchModel` | Integer | 否 false | 搜索模式：1：热门市场2：异动市场3：持续增长市场4：快速飙升市场5：潜力市场6：长尾市场，1 |  | documentation |
| `page` | Integer | 否 false | 页码，从 1 开始，默认：1 |  | documentation |
| `size` | Integer | 否 false | 每页条数，最大40，默认：40 |  | documentation |
| `order` | Object | 否 false | 排序 |  | documentation |
| `order.field` | String | 否 false | 排序字段，见表2.4 |  | documentation |
| `order.desc` | boolean | 否 false | true为降序 false为升序，默认降序 |  | documentation |

**响应字段（36）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场 | 例: US | documentation |
| `date` | String | 未说明 null | 查询日期 | 例: 20230610，限定为周六的日期 | documentation |
| `keyword` | String | 未说明 null | 关键词 | 例: portable charger | documentation |
| `keywordCn` | Integer | 未说明 null | 关键词中文 | 例: 便携式充电器 | documentation |
| `keywordJp` | String | 未说明 null | 关键词日文 |  | documentation |
| `departments` | List | 未说明 null | 类目 | 例: ["Cell Phones & Accessories"] | documentation |
| `searchRank` | Integer | 未说明 null | 搜索排名 | 例: 62 | documentation |
| `searchRankCv` | Integer | 未说明 null | 排名增长量 | 例: 19 | documentation |
| `searchRankCr` | Double | 未说明 null | 排名增长率 | 例: 0.2346 | documentation |
| `searches` | Integer | 未说明 null | 搜索量 | 例: 46147979 | documentation |
| `purchases` | Integer | 未说明 null | 购买量 | 例: 2492 | documentation |
| `purchaseRate` | Double | 未说明 null | 购买率 | 例: 0.0054 | documentation |
| `clicks` | Integer | 未说明 null | 点击量 | 例: 1380 | documentation |
| `impressions` | BigInteger | 未说明 null | 展示量 | 例: 73560 | documentation |
| `titleDensityExact` | Integer | 未说明 null | 首页商品标题中包含该关键词的商品数(精确匹配) |  | documentation |
| `cprExact` | Integer | 未说明 null | 精确 CPR（8天内确保关键词上首页的销量数） |  | documentation |
| `w1SearchRank` | Integer | 未说明 null | 上周的排名 |  | documentation |
| `w1RankGrowthValue` | Integer | 未说明 null | 上周的排名变化值 |  | documentation |
| `w1RankGrowthRate` | Double | 未说明 null | 上周的排名变化率 |  | documentation |
| `w4SearchRank` | Integer | 未说明 null | 4周前的排名 |  | documentation |
| `w4RankGrowthValue` | Integer | 未说明 null | 4周前的排名变化值 |  | documentation |
| `w4RankGrowthRate` | Double | 未说明 null | 4周前的排名变化率 |  | documentation |
| `w12SearchRank` | Integer | 未说明 null | 12周前的排名 |  | documentation |
| `w12RankGrowthValue` | Integer | 未说明 null | 12周前的排名变化值 |  | documentation |
| `w12RankGrowthRate` | Double | 未说明 null | 12周前的排名变化率 |  | documentation |
| `top3Brands` | List | 未说明 null | 点击前三品牌 |  | documentation |
| `bid` | Float | 未说明 null | ppc竞价 |  | documentation |
| `bidMax` | Float | 未说明 null | 最大ppc竞价 |  | documentation |
| `bidMin` | Float | 未说明 null | 最小ppc竞价 |  | documentation |
| `top3AsinDtoList` | List | 未说明 null | 前三点击asin |  | documentation |
| `top3AsinDtoList.asin` | String | 未说明 null | asin |  | documentation |
| `top3AsinDtoList.imageUrl` | String | 未说明 null | 图片URL |  | documentation |
| `top3AsinDtoList.clickRate` | Double | 未说明 null | 点击集中度 |  | documentation |
| `top3AsinDtoList.conversionRate` | Double | 未说明 null | 转化率 |  | documentation |
| `clickShareRate` | Double | 未说明 null | 前三点击比 | 例: 54.2 | documentation |
| `cvsShareRate` | Double | 未说明 null | 前三转化总比 | 例: 43.5 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/aba/research/weekly' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace":"US","page":1,"size":40}'
```

</details>

##### `aba_research_monthly` — ABA 数据选品-按月

- id: `sellersprite:aba_research_monthly`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/aba/research/monthly`
- 说明: ABA 数据选品-按月 — SellerSprite MCP code aba_research_monthly (POST https://api.sellersprite.com/v1/aba/research/monthly).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: ABA monthly selection; monthly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（32）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `date` | String | 否 false | 为空时，查最近30天，202506 |  | documentation |
| `departments` | List | 否 false | 类目列表，["automotive","baby-products"] |  | documentation |
| `excludeKeywords` | String | 否 false | 排除关键词，portable |  | documentation |
| `includeKeywords` | String | 否 false | 包含关键词 |  | documentation |
| `exactFlag` | Boolean | 否 false | 是否精确匹配 |  | documentation |
| `minRankGrowthRate` | Double | 否 false | 最小排名增长率 |  | documentation |
| `maxRankGrowthRate` | Double | 否 false | 最大排名增长率 |  | documentation |
| `minSearchRank` | Integer | 否 false | 最小排名 |  | documentation |
| `maxSearchRank` | Integer | 否 false | 最大排名 |  | documentation |
| `minSearches` | Integer | 否 false | 最小搜索量 |  | documentation |
| `maxSearches` | Integer | 否 false | 最大搜索量 |  | documentation |
| `minMonopolyClickRate` | Double | 否 false | 最小点击集中度 |  | documentation |
| `maxMonopolyClickRate` | Double | 否 false | 最大点击集中度 |  | documentation |
| `minConversionRate` | Double | 否 false | 最小转化占比 |  | documentation |
| `maxConversionRate` | Double | 否 false | 最大转化占比 |  | documentation |
| `minWordCount` | Integer | 否 false | 最小单词数 |  | documentation |
| `maxWordCount` | Integer | 否 false | 最大单词数 |  | documentation |
| `minSPR` | Integer | 否 false | 最小SPR |  | documentation |
| `maxSPR` | Integer | 否 false | 最大SPR |  | documentation |
| `minTitleDensity` | Integer | 否 false | 最小标题密度 |  | documentation |
| `maxTitleDensity` | Integer | 否 false | 最大标题密度 |  | documentation |
| `minClicks` | Integer | 否 false | 最小点击量，1 |  | documentation |
| `maxClicks` | Integer | 否 false | 最大点击量，10000 |  | documentation |
| `minImpressions` | Integer | 否 false | 最小展示量，10000 |  | documentation |
| `maxImpressions` | Integer | 否 false | 最大展示量，20000 |  | documentation |
| `searchModel` | Integer | 否 false | 搜索模式：1：热门市场2：异动市场3：持续增长市场4：快速飙升市场5：潜力市场6：长尾市场，1 |  | documentation |
| `page` | Integer | 否 false | 页码，从 1 开始，默认：1 |  | documentation |
| `size` | Integer | 否 false | 每页条数，最大15，默认：15 |  | documentation |
| `order` | Object | 否 false | 排序 |  | documentation |
| `order.field` | String | 否 false | 排序字段，见表2.4 |  | documentation |
| `order.desc` | boolean | 否 false | true为降序 false为升序，默认降序 |  | documentation |

**响应字段（36）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场 | 例: US | documentation |
| `date` | String | 未说明 null | 查询日期 | 例: 202306 | documentation |
| `keyword` | String | 未说明 null | 关键词 | 例: portable charger | documentation |
| `keywordCn` | Integer | 未说明 null | 关键词中文 | 例: 便携式充电器 | documentation |
| `keywordJp` | String | 未说明 null | 关键词日文 |  | documentation |
| `departments` | List | 未说明 null | 类目 | 例: ["Cell Phones & Accessories"] | documentation |
| `searchRank` | Integer | 未说明 null | 搜索排名 | 例: 62 | documentation |
| `searchRankCv` | Integer | 未说明 null | 排名增长量 | 例: 19 | documentation |
| `searchRankCr` | Double | 未说明 null | 排名增长率 | 例: 0.2346 | documentation |
| `searches` | Integer | 未说明 null | 搜索量 | 例: 46147979 | documentation |
| `purchases` | Integer | 未说明 null | 购买量 | 例: 2492 | documentation |
| `purchaseRate` | Double | 未说明 null | 购买率 | 例: 0.0054 | documentation |
| `clicks` | Integer | 未说明 null | 点击量 | 例: 1380 | documentation |
| `impressions` | BigInteger | 未说明 null | 展示量 | 例: 73560 | documentation |
| `titleDensityExact` | Integer | 未说明 null | 首页商品标题中包含该关键词的商品数(精确匹配) |  | documentation |
| `cprExact` | Integer | 未说明 null | 精确 CPR（8天内确保关键词上首页的销量数） |  | documentation |
| `w1SearchRank` | Integer | 未说明 null | 上月的排名 |  | documentation |
| `w1RankGrowthValue` | Integer | 未说明 null | 上月的排名变化值 |  | documentation |
| `w1RankGrowthRate` | Double | 未说明 null | 上月的排名变化率 |  | documentation |
| `w4SearchRank` | Integer | 未说明 null | 4月前的排名 |  | documentation |
| `w4RankGrowthValue` | Integer | 未说明 null | 4月前的排名变化值 |  | documentation |
| `w4RankGrowthRate` | Double | 未说明 null | 4月前的排名变化率 |  | documentation |
| `w12SearchRank` | Integer | 未说明 null | 12月前的排名 |  | documentation |
| `w12RankGrowthValue` | Integer | 未说明 null | 12月前的排名变化值 |  | documentation |
| `w12RankGrowthRate` | Double | 未说明 null | 12月前的排名变化率 |  | documentation |
| `top3Brands` | List | 未说明 null | 点击前三品牌 |  | documentation |
| `bid` | Float | 未说明 null | ppc竞价 |  | documentation |
| `bidMax` | Float | 未说明 null | 最大ppc竞价 |  | documentation |
| `bidMin` | Float | 未说明 null | 最小ppc竞价 |  | documentation |
| `top3AsinDtoList` | List | 未说明 null | 前三点击asin |  | documentation |
| `top3AsinDtoList.asin` | String | 未说明 null | asin |  | documentation |
| `top3AsinDtoList.imageUrl` | String | 未说明 null | 图片URL |  | documentation |
| `top3AsinDtoList.clickRate` | Double | 未说明 null | 点击集中度 |  | documentation |
| `top3AsinDtoList.conversionRate` | Double | 未说明 null | 转化率 |  | documentation |
| `clickShareRate` | Double | 未说明 null | 前三点击比 | 例: 54.2 | documentation |
| `cvsShareRate` | Double | 未说明 null | 前三转化总比 | 例: 43.5 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/aba/research/monthly' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace":"US","page":1,"size":15}'
```

</details>

##### `keyword_order` — 出单词反查

- id: `sellersprite:keyword_order`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/keyword-order`
- 说明: 出单词反查 — SellerSprite MCP code keyword_order (POST https://api.sellersprite.com/v1/keyword-order).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Reverse lookup of the search terms a product converts on; weekly per monitor ASIN.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（11）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场,见表1.2，US |  | documentation |
| `asins` | List | 是 true | asin列表，最大20，B07Z82895W |  | documentation |
| `reverseType` | String | 是 true | 反查模式 W-周 M-月，W |  | documentation |
| `date` | String | 否 false | 查询日期，按周查，格式为yyyMMdd该周最后一天，按月查询yyyyMM，周：20241109月：202411 |  | documentation |
| `conversionType` | List | 否 false | 转化类型：E：转化优质词，S：转化平稳词，L：转化流失词，I：无效曝光词，E |  | documentation |
| `variation` | List | 否 false | 是否查询变体asin：Y:否 N:是，Y |  | documentation |
| `page` | Integer | 否 false | 当前页，默认1 |  | documentation |
| `size` | Integer | 否 false | 每页显示多少条，固定50 |  | documentation |
| `order` | Object | 否 false | 排序 |  | documentation |
| `order.field` | String | 否 false | 排序字段，见表2.6 |  | documentation |
| `order.desc` | Boolean | 否 false | 是否倒序，false |  | documentation |

**响应字段（14）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场，见表 1.2 | 例: US | documentation |
| `keyword` | String | 未说明 null | 关键词 | 例: phone stand for recording | documentation |
| `keywordCn` | String | 未说明 null | 关键词中文翻译 | 例: 用于录音的电话支架 | documentation |
| `keywordJp` | String | 未说明 null | 关键词英文翻译 | 例: 録音用電話スタンド | documentation |
| `asin` | String | 未说明 null | 所属asin | 例: B0D1FZW65X | documentation |
| `searches` | Integer | 未说明 null | 搜索量 | 例: 21582 | documentation |
| `monopolyClickRate` | Float | 未说明 null | 点击垄断率 | 例: 0.3 | documentation |
| `cvsShareRate` | Float | 未说明 null | 转化共享率 | 例: 0.3084 | documentation |
| `searchRank` | Integer | 未说明 null | 搜索排名 | 例: 17910 | documentation |
| `searchRankGv` | Integer | 未说明 null | 月变化量 | 例: 5343 | documentation |
| `searchRankGr` | Double | 未说明 null | 月变化率 | 例: 0.3 | documentation |
| `top3ClickingRate` | Float | 未说明 null | 前三点击 | 例: 0.0813 | documentation |
| `top3ConversionRate` | Float | 未说明 null | 前三转化 | 例: 0.2011 | documentation |
| `conversionType` | String | 未说明 null | 转化类型：E：转化优质词，S：转化平稳词，L：转化流失词，I：无效曝光词 | 例: E | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/keyword-order' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace":"US","asins":["B07Z82895W"],"reverseType":"M","date":"202412","page":1,"size":50}'
```

</details>

##### `review` — 查评论

- id: `sellersprite:review`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/review`
- 说明: 查评论 — SellerSprite MCP code review (POST https://api.sellersprite.com/v1/review).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Review rows per ASIN; weekly per monitor ASIN, paginate carefully.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（6）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `asin` | String | 是 true | ASIN |  | documentation |
| `starList` | List | 否 false | 评论星级，1: 一星, 2: 二星, 3: 三星, 4: 四星, 5: 五星 |  | documentation |
| `typeList` | List | 否 false | 评论类型，1：图片评论, 2：视频评论, 3：VP评论, 4：vine评论 |  | documentation |
| `page` | Integer | 否 false | 页码，从 1 开始，默认：1 |  | documentation |
| `size` | Integer | 否 false | 每页条数，最大10，默认：5 |  | documentation |

**响应字段（16）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `author` | String | 未说明 null | 用户 |  | documentation |
| `title` | String | 未说明 null | 标题 |  | documentation |
| `content` | String | 未说明 null | 评论内容 |  | documentation |
| `date` | Long | 未说明 null | 日期（时间戳） | 例: 1772380800000 | documentation |
| `star` | Integer | 未说明 null | 星级 |  | documentation |
| `authorLabels` | List | 未说明 null | 评论人标签 |  | documentation |
| `skus` | List | 未说明 null | sku信息 |  | documentation |
| `images` | List | 未说明 null | 图片链接 |  | documentation |
| `videos` | List | 未说明 null | 视频链接 |  | documentation |
| `likes` | Integer | 未说明 null | 点赞数 |  | documentation |
| `image` | Boolean | 未说明 null | 是否图片评论 |  | documentation |
| `video` | Boolean | 未说明 null | 是否视频评论 |  | documentation |
| `verified` | Boolean | 未说明 null | 是否实际购买评论 |  | documentation |
| `vine` | Boolean | 未说明 null | 是否特邀评论 |  | documentation |
| `free` | Boolean | 未说明 null | 是否免费评论 |  | documentation |
| `experience` | Boolean | 未说明 null | 是否抢先体验评论 |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/review' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "asin": "B08GHW4TBS"}'
```

</details>

##### `market_research` — 选市场列表

- id: `sellersprite:market_research`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/research`
- 说明: 选市场列表 — SellerSprite MCP code market_research (POST https://api.sellersprite.com/v1/market/research).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Market/category screen; weekly or monthly, it is a category planning tool.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（72）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topNum` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，default: 3 |  | documentation |
| `nodeIdPath` | String | 否 false | 类目，172282:281407 |  | documentation |
| `departmentKeyword` | String | 否 false | 类目关键字，Electronics:Accessories & Supplies |  | documentation |
| `minAvgUnits` | Integer | 否 false | 最低月均销量，100 |  | documentation |
| `maxAvgUnits` | Integer | 否 false | 最高均月销量，10000 |  | documentation |
| `minAvgRevenue` | Float | 否 false | 最低月均销售额，100 |  | documentation |
| `maxAvgRevenue` | Float | 否 false | 最高月均销售额，900 |  | documentation |
| `minAvgRatings` | Integer | 否 false | 最低平均评分数，100 |  | documentation |
| `maxAvgRatings` | Integer | 否 false | 最高平均评分数，500 |  | documentation |
| `minAvgRating` | Float | 否 false | 最低平均评分值，2.5 |  | documentation |
| `maxAvgRating` | Float | 否 false | 最高平均评分值，3 |  | documentation |
| `minAvgBsr` | Integer | 否 false | 最低平均BSR排名，50 |  | documentation |
| `maxAvgBsr` | Integer | 否 false | 最高平均BSR排名，100 |  | documentation |
| `minAvgPrice` | Float | 否 false | 最低平均价格，30 |  | documentation |
| `maxAvgPrice` | Float | 否 false | 最高平均价格，50 |  | documentation |
| `minWeight` | Float | 否 false | 最低重量，30 |  | documentation |
| `maxWeight` | Float | 否 false | 最高重量，60 |  | documentation |
| `minVolume` | Float | 否 false | 最低体积，20 |  | documentation |
| `maxVolume` | Float | 否 false | 最高体积，50 |  | documentation |
| `minAvgProfit` | Float | 否 false | 最低平均毛利率，20 |  | documentation |
| `maxAvgProfit` | Float | 否 false | 最高平均毛利率，70 |  | documentation |
| `minTopAvgUnits` | Integer | 否 false | 最低头部月均销量，200 |  | documentation |
| `maxTopAvgUnits` | Integer | 否 false | 最高头部均月销量，300 |  | documentation |
| `minTopAvgRevenue` | Float | 否 false | 最低头部月均销售额，2000 |  | documentation |
| `maxTopAvgRevenue` | Float | 否 false | 最高头部月均销售额，3000 |  | documentation |
| `minTopAvgBsr` | Integer | 否 false | 最低头部平均BSR，68 |  | documentation |
| `maxTopAvgBsr` | Integer | 否 false | 最高头部平均BSR，998 |  | documentation |
| `minGoodsCount` | Integer | 否 false | 最低商品数量，40 |  | documentation |
| `maxGoodsCount` | Integer | 否 false | 最高商品数量，90 |  | documentation |
| `minBrands` | Integer | 否 false | 最小品牌数量，10 |  | documentation |
| `maxBrands` | Integer | 否 false | 最大品牌数量，20 |  | documentation |
| `minSellers` | Integer | 否 false | 最小卖家数量，6 |  | documentation |
| `maxSellers` | Integer | 否 false | 最大卖家数量，10 |  | documentation |
| `minAvgSellers` | Float | 否 false | 最小平均卖家数量，4.4 |  | documentation |
| `maxAvgSellers` | Float | 否 false | 最大平均卖家数量，10.4 |  | documentation |
| `minGoodsCrn` | Float | 否 false | 最小商品集中度，45 |  | documentation |
| `maxGoodsCrn` | Float | 否 false | 最大商品集中度，55 |  | documentation |
| `minBrandCrn` | Float | 否 false | 最小品牌集中度，45 |  | documentation |
| `maxBrandCrn` | Float | 否 false | 最大品牌集中度，55 |  | documentation |
| `maxSellerCrn` | Float | 否 false | 最小卖家集中度，45 |  | documentation |
| `minSellerCrn` | Float | 否 false | 最大卖家集中度，55 |  | documentation |
| `minEbcProportion` | Float | 否 false | 最小A+数量占比，34 |  | documentation |
| `maxEbcProportion` | Float | 否 false | 最大A+数量占比，54 |  | documentation |
| `minFbaProportion` | Float | 否 false | 最小FBA占比，34 |  | documentation |
| `maxFbaProportion` | Float | 否 false | 最大FBA占比，54 |  | documentation |
| `minFbmProportion` | Float | 否 false | 最小FBM占比，34 |  | documentation |
| `maxFbmProportion` | Float | 否 false | 最大FBM占比，54 |  | documentation |
| `minAmazonSelfProportion` | Float | 否 false | 最小Amazon自营占比，34 |  | documentation |
| `maxAmazonSelfProportion` | Float | 否 false | 最大Amazon自营占比，56 |  | documentation |
| `sellerLocation` | String | 否 false | 卖家所属地，见表1.3，US,GB |  | documentation |
| `minNewProportion` | Float | 否 false | 最小新品数量占比，34 |  | documentation |
| `maxNewProportion` | Float | 否 false | 最大新品数量占比，56 |  | documentation |
| `minNewCount` | Integer | 否 false | 最小新品数量，4 |  | documentation |
| `maxNewCount` | Integer | 否 false | 最大新品数量，20 |  | documentation |
| `minNewAvgRatings` | Integer | 否 false | 最小新品平均评分数，23 |  | documentation |
| `maxNewAvgRatings` | Integer | 否 false | 最大新品平均评分数，554 |  | documentation |
| `minNewAvgPrice` | Float | 否 false | 最小新品平均价格，34 |  | documentation |
| `maxNewAvgPrice` | Float | 否 false | 最大新品平均价格，45 |  | documentation |
| `minNewAvgRating` | Float | 否 false | 最小新品平均星级，4 |  | documentation |
| `maxNewAvgRating` | Float | 否 false | 最大新品平均星级，4.5 |  | documentation |
| `minNewAvgUnits` | Float | 否 false | 最低新品月均销量，400 |  | documentation |
| `maxNewAvgUnits` | Float | 否 false | 最高新品月均销量，800 |  | documentation |
| `minNewAvgRevenue` | Float | 否 false | 最低新品月均销售额，900 |  | documentation |
| `maxNewAvgRevenue` | Float | 否 false | 最高新品月均销售额，2000 |  | documentation |
| `page` | Integer | 否 false | 页码，从 1 开始，默认：1 |  | documentation |
| `size` | Integer | 否 false | 每页条数，默认：50，最大：200 |  | documentation |
| `order` | Object | 否 false | 排序 |  | documentation |
| `order.field` | String | 否 false | 排序字段，见表1.6 |  | documentation |
| `order.desc` | boolean | 否 false | true为降序 false为升序，默认降序 |  | documentation |

**响应字段（104）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场标志 | 例: US | documentation |
| `currency` | String | 未说明 null | 该市场的货币类型 | 例: USD | documentation |
| `nodeId` | String | 未说明 null | 节点ID | 例: 3732981 | documentation |
| `nodeLabelName` | String | 未说明 null | 节点名称 | 例: Mattresses | documentation |
| `nodeIdPath` | String | 未说明 null | 节点ID路径 | 例: 1055398:1063306:1063308:3732961:3732981 | documentation |
| `nodeLabelPath` | String | 未说明 null | 节点名称路径 | 例: Home & Kitchen:Furniture:Bedroom Furniture:Mattresses & Box Springs:Mattresses | documentation |
| `nodeLabelLocale` | String | 未说明 null | 节点名称翻译 | 例: 床垫 | documentation |
| `nodeLabelPathLocale` | String | 未说明 null | 节点名称路径翻译 | 例: 家居用品 厨房:家具:家具卧室:床垫:床垫 | documentation |
| `totalProducts` | Integer | 未说明 null | 商品总数 | 例: 1000 | documentation |
| `ranking` | Integer | 未说明 null | 排名 | 例: 1 | documentation |
| `topProducts` | Integer | 未说明 null | 样本数量 | 例: 100 | documentation |
| `brands` | Integer | 未说明 null | 品牌数量 | 例: 34 | documentation |
| `sellers` | Integer | 未说明 null | 卖家数量 | 例: 60 | documentation |
| `totalUnits` | Integer | 未说明 null | 月总销量 | 例: 539009 | documentation |
| `totalRevenue` | Float | 未说明 null | 月总销售额 | 例: 179950610.4 | documentation |
| `avgUnits` | Integer | 未说明 null | 月均销量 | 例: 5390 | documentation |
| `avgRevenue` | Float | 未说明 null | 月均销售额 | 例: 1799506 | documentation |
| `avgPrice` | Float | 未说明 null | 平均价格 | 例: 296.11 | documentation |
| `avgRatings` | Integer | 未说明 null | 平均评分数 | 例: 14591 | documentation |
| `avgRating` | Float | 未说明 null | 平均评分值 | 例: 4.5 | documentation |
| `avgBsr` | Integer | 未说明 null | 平均BSR | 例: 198077 | documentation |
| `baseAvgVolume` | Float | 未说明 null | 平均体积(cm³) | 例: 529430.46 | documentation |
| `avgVolume` | Float | 未说明 null | 平均体积(in³) | 例: 32307.87 | documentation |
| `baseAvgWeight` | Float | 未说明 null | 平均重量(g) | 例: 35301.19 | documentation |
| `avgWeight` | Float | 未说明 null | 平均重量(pound) | 例: 77.8259 | documentation |
| `avgProfit` | Float | 未说明 null | 平均利润率 | 例: 68.76 | documentation |
| `avgSellers` | Float | 未说明 null | 平均卖家数 | 例: 3.3 | documentation |
| `ebcProportion` | Float | 未说明 null | A+商品占比,百分比 | 例: 80 | documentation |
| `amazonSelfProportion` | Float | 未说明 null | Amazon自营占比,百分比 | 例: 55 | documentation |
| `fbaProportion` | Float | 未说明 null | FBA占比,百分比 | 例: 22 | documentation |
| `fbmProportion` | Float | 未说明 null | FBM占比,百分比 | 例: 14 | documentation |
| `sellerNation` | String | 未说明 null | 最多卖家归属地 code，见表1.3 | 例: US | documentation |
| `sellerNationLabel` | String | 未说明 null | 最多卖家归属地 label | 例: 美国 | documentation |
| `sellerProportion` | Float | 未说明 null | 最多卖家归属地 占比 | 例: 59.3 | documentation |
| `top10Images` | List | 未说明 null | 前10商品的图片 |  | documentation |
| `top10Images.asin` | String | 未说明 null | asin | 例: B01IU6RJYA | documentation |
| `top10Images.image` | String | 未说明 null | asin图片链接 | 例: https://images-na.ssl-images-amazon.com/images/I/51+5VVLcXSL._AC_US200_.jpg | documentation |
| `returnRatio` | Float | 未说明 null | 退货率 | 例: 3.51 | documentation |
| `avgReturnRatio` | Float | 未说明 null | 退货率类目平均值 | 例: 5.54 | documentation |
| `searchToPurchaseRatio` | Float | 未说明 null | 搜索购买比,千分比 | 例: 0.94926 | documentation |
| `top3ProductSales` | Integer | 未说明 null | 头部Listing前3名产品总销量 |  | documentation |
| `top3BrandSales` | Integer | 未说明 null | 头部Listing前3名品牌总销量 |  | documentation |
| `top3SellerSales` | Integer | 未说明 null | 头部Listing前3名卖家总销量 |  | documentation |
| `top3ProductRevenue` | Double | 未说明 null | 头部Listing前3名产品总销售额 |  | documentation |
| `top3BrandRevenue` | Double | 未说明 null | 头部Listing前3名品牌总销售额 |  | documentation |
| `top3SellerRevenue` | Double | 未说明 null | 头部Listing前3名卖家总销售额 |  | documentation |
| `top3ProductCrn` | Double | 未说明 null | 头部Listing前3名商品集中度 |  | documentation |
| `top3BrandCrn` | Double | 未说明 null | 头部Listing前3名品牌集中度 |  | documentation |
| `top3SellerCrn` | Double | 未说明 null | 头部Listing前3名卖家集中度 |  | documentation |
| `top5ProductSales` | Integer | 未说明 null | 头部Listing前5名产品总销量 |  | documentation |
| `top5BrandSales` | Integer | 未说明 null | 头部Listing前5名品牌总销量 |  | documentation |
| `top5SellerSales` | Integer | 未说明 null | 头部Listing前5名卖家总销量 |  | documentation |
| `top5ProductRevenue` | Double | 未说明 null | 头部Listing前5名产品总销售额 |  | documentation |
| `top5BrandRevenue` | Double | 未说明 null | 头部Listing前5名品牌总销售额 |  | documentation |
| `top5SellerRevenue` | Double | 未说明 null | 头部Listing前5名卖家总销售额 |  | documentation |
| `top5ProductCrn` | Double | 未说明 null | 头部Listing前5名商品集中度 |  | documentation |
| `top5BrandCrn` | Double | 未说明 null | 头部Listing前5名品牌集中度 |  | documentation |
| `top5SellerCrn` | Double | 未说明 null | 头部Listing前5名卖家集中度 |  | documentation |
| `top10ProductSales` | Integer | 未说明 null | 头部Listing前10名产品总销量 |  | documentation |
| `top10BrandSales` | Integer | 未说明 null | 头部Listing前10名品牌总销量 |  | documentation |
| `top10SellerSales` | Integer | 未说明 null | 头部Listing前10名卖家总销量 |  | documentation |
| `top10ProductRevenue` | Double | 未说明 null | 头部Listing前10名产品总销售额 |  | documentation |
| `top10BrandRevenue` | Double | 未说明 null | 头部Listing前10名品牌总销售额 |  | documentation |
| `top10SellerRevenue` | Double | 未说明 null | 头部Listing前10名卖家总销售额 |  | documentation |
| `top10ProductCrn` | Double | 未说明 null | 头部Listing前10名商品集中度 |  | documentation |
| `top10BrandCrn` | Double | 未说明 null | 头部Listing前10名品牌集中度 |  | documentation |
| `top10SellerCrn` | Double | 未说明 null | 头部Listing前10名卖家集中度 |  | documentation |
| `top20ProductSales` | Integer | 未说明 null | 头部Listing前20名产品总销量 |  | documentation |
| `top20BrandSales` | Integer | 未说明 null | 头部Listing前20名品牌总销量 |  | documentation |
| `top20SellerSales` | Integer | 未说明 null | 头部Listing前20名卖家总销量 |  | documentation |
| `top20ProductRevenue` | Double | 未说明 null | 头部Listing前20名产品总销售额 |  | documentation |
| `top20BrandRevenue` | Double | 未说明 null | 头部Listing前20名品牌总销售额 |  | documentation |
| `top20SellerRevenue` | Double | 未说明 null | 头部Listing前20名卖家总销售额 |  | documentation |
| `top20ProductCrn` | Double | 未说明 null | 头部Listing前20名商品集中度 |  | documentation |
| `top20BrandCrn` | Double | 未说明 null | 头部Listing前20名品牌集中度 |  | documentation |
| `top20SellerCrn` | Double | 未说明 null | 头部Listing前20名卖家集中度 |  | documentation |
| `l1NewRatio` | Double | 未说明 null | 最近1个月新品数量占比 |  | documentation |
| `l1NewCount` | Integer | 未说明 null | 最近1个月新品数量 |  | documentation |
| `l1NewAvgPrice` | Double | 未说明 null | 最近1个月新品平均价格 |  | documentation |
| `l1NewAvgReviews` | Integer | 未说明 null | 最近1个月新品平均评论数 |  | documentation |
| `l1NewAvgRating` | Double | 未说明 null | 最近1个月新品平均星级 |  | documentation |
| `l1NewAvgSales` | Integer | 未说明 null | 最近1个月新品月均销量 |  | documentation |
| `l1NewAvgRevenue` | Double | 未说明 null | 最近1个月新品月均销售额 |  | documentation |
| `l3NewRatio` | Double | 未说明 null | 最近3个月新品数量占比 |  | documentation |
| `l3NewCount` | Integer | 未说明 null | 最近3个月新品数量 |  | documentation |
| `l3NewAvgPrice` | Double | 未说明 null | 最近3个月新品平均价格 |  | documentation |
| `l3NewAvgReviews` | Integer | 未说明 null | 最近3个月新品平均评论数 |  | documentation |
| `l3NewAvgRating` | Double | 未说明 null | 最近3个月新品平均星级 |  | documentation |
| `l3NewAvgSales` | Integer | 未说明 null | 最近3个月新品月均销量 |  | documentation |
| `l3NewAvgRevenue` | Double | 未说明 null | 最近3个月新品月均销售额 |  | documentation |
| `l6NewRatio` | Double | 未说明 null | 最近6个月新品数量占比 |  | documentation |
| `l6NewCount` | Integer | 未说明 null | 最近6个月新品数量 |  | documentation |
| `l6NewAvgPrice` | Double | 未说明 null | 最近6个月新品平均价格 |  | documentation |
| `l6NewAvgReviews` | Integer | 未说明 null | 最近6个月新品平均评论数 |  | documentation |
| `l6NewAvgRating` | Double | 未说明 null | 最近6个月新品平均星级 |  | documentation |
| `l6NewAvgSales` | Integer | 未说明 null | 最近6个月新品月均销量 |  | documentation |
| `l6NewAvgRevenue` | Double | 未说明 null | 最近6个月新品月均销售额 |  | documentation |
| `l12NewRatio` | Double | 未说明 null | 最近12个月新品数量占比 |  | documentation |
| `l12NewCount` | Integer | 未说明 null | 最近12个月新品数量 |  | documentation |
| `l12NewAvgPrice` | Double | 未说明 null | 最近12个月新品平均价格 |  | documentation |
| `l12NewAvgReviews` | Integer | 未说明 null | 最近12个月新品平均评论数 |  | documentation |
| `l12NewAvgRating` | Double | 未说明 null | 最近12个月新品平均星级 |  | documentation |
| `l12NewAvgSales` | Integer | 未说明 null | 最近12个月新品月均销量 |  | documentation |
| `l12NewAvgRevenue` | Double | 未说明 null | 最近12个月新品月均销售额 |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/research' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace":"US","nodeIdPath":"2619525011","page":1,"size":1}'
```

</details>

##### `market_research_statistics` — 选市场-统计

- id: `sellersprite:market_research_statistics`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/statistics`
- 说明: 选市场-统计 — SellerSprite MCP code market_research_statistics (POST https://api.sellersprite.com/v1/market/statistics).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Category aggregate statistics; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（42）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场标志 | 例: US | documentation |
| `currency` | String | 未说明 null | 该市场的货币类型 | 例: USD | documentation |
| `nodeIdPath` | String | 未说明 null | 节点ID路径 | 例: 1064954:1069242:1069784:1069820:1069838:1069828 | documentation |
| `nodeLabelPath` | String | 未说明 null | 节点名称路径 | 例: Office Products:Office & School Supplies:Writing & Correction Supplies:Pens & Refills:Rollerball Pens:Gel Ink Rollerball Pens | documentation |
| `nodeLabelLocale` | String | 未说明 null | 节点名称翻译 | 例: 办公产品:办公室:写作:钢笔:滚珠笔:中性笔 | documentation |
| `countryCode` | String | 未说明 null | 国家二简码 | 例: US | documentation |
| `totalProducts` | Integer | 未说明 null | 商品总数 | 例: 5127 | documentation |
| `products` | Integer | 未说明 null | 样品商品数 | 例: 100 | documentation |
| `brands` | Integer | 未说明 null | 品牌数 | 例: 4 | documentation |
| `sellers` | Integer | 未说明 null | 卖家数 | 例: 58 | documentation |
| `avgBsr` | Integer | 未说明 null | 平均BSR | 例: 41970 | documentation |
| `baseAvgVolume` | Float | 未说明 null | 平均体积(cm³) | 例: 819942.68 | documentation |
| `avgVolume` | Float | 未说明 null | 平均体积(in³) | 例: 50035.97 | documentation |
| `baseAvgWeight` | Float | 未说明 null | 平均重量(g) | 例: 2460.95 | documentation |
| `avgWeight` | Float | 未说明 null | 平均重量(pound) | 例: 5.4255 | documentation |
| `avgProfit` | Float | 未说明 null | 平均利润率 | 例: 66.03 | documentation |
| `avgUnits` | Integer | 未说明 null | 月均销量 | 例: 26255 | documentation |
| `avgRevenue` | Float | 未说明 null | 月均销售额 | 例: 344369 | documentation |
| `avgPrice` | Float | 未说明 null | 平均价格 | 例: 13.91 | documentation |
| `avgRatingsCv` | Integer | 未说明 null | 月评论平均增长数 | 例: 0 | documentation |
| `avgRatings` | Integer | 未说明 null | 平均评分数 | 例: 19071 | documentation |
| `avgRating` | Float | 未说明 null | 平均星级 | 例: 4.7 | documentation |
| `avgSellers` | Float | 未说明 null | 平均卖家数 | 例: 5.2 | documentation |
| `hlProducts` | Integer | 未说明 null | 头部Listing前N名商品样本数 | 例: 5 | documentation |
| `hlAvgBsr` | Integer | 未说明 null | 头部Listing前N名商品平均BSR | 例: 13126 | documentation |
| `hlAvgUnits` | Integer | 未说明 null | 头部Listing前N名商品月均销量 | 例: 1123 | documentation |
| `hlAvgRevenue` | Float | 未说明 null | 头部Listing前N名商品月均销售额 | 例: 12342.85 | documentation |
| `hlAvgPrice` | Float | 未说明 null | 头部Listing前N名商品平均价格 | 例: 11.77 | documentation |
| `hlAvgRatingsCv` | Integer | 未说明 null | 头部Listing前N名商品月评论平均增长数 | 例: 0 | documentation |
| `hlAvgRatings` | Integer | 未说明 null | 头部Listing前N名商品平均评论数 | 例: 2794 | documentation |
| `hlAvgRating` | Float | 未说明 null | 头部Listing前N名商品平均星级 | 例: 4.7 | documentation |
| `newProducts` | Integer | 未说明 null | 新品数量 | 例: 67 | documentation |
| `newProductProportion` | Float | 未说明 null | 新品数量占比 | 例: 67 | documentation |
| `newAvgPrice` | Float | 未说明 null | 新品平均价格 | 例: 14.14 | documentation |
| `newAvgRatings` | Integer | 未说明 null | 新品平均评分数 | 例: 24295 | documentation |
| `minNewRatings` | Integer | 未说明 null | 最低新品评分数 | 例: 24 | documentation |
| `maxNewRatings` | Integer | 未说明 null | 最高新品评分数 | 例: 6432 | documentation |
| `newAvgRating` | Float | 未说明 null | 新品平均星级 | 例: 4.7 | documentation |
| `newAvgUnits` | Integer | 未说明 null | 新品月均销量 | 例: 26425 | documentation |
| `newAvgRevenue` | Float | 未说明 null | 新品月均销售额 | 例: 350209.91 | documentation |
| `firstShelfDate` | String | 未说明 null | 商品首次上架日期 | 例: 2014-10-30 | documentation |
| `lastShelfDate` | String | 未说明 null | 商品最新上架日期 | 例: 2021-04-28 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/statistics' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>

##### `market_product_concentration` — 选市场-商品集中度

- id: `sellersprite:market_product_concentration`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/goods`
- 说明: 选市场-商品集中度 — SellerSprite MCP code market_product_concentration (POST https://api.sellersprite.com/v1/market/goods).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Product concentration; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（6）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `asins` | List | 否 false | 过滤asin，["B00P19MFYE"] |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（18）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `title` | String | 未说明 null | 标题 | 例: Pilot G2, Dr. Grip Gel/Ltd, ExecuGel G6, Q7 Rollerball Gel Ink Pen Refills, 0.7mm, Fine Point, Black Ink, 3 Packs of 2 | documentation |
| `asin` | String | 未说明 null | asin | 例: B00P19MFYE | documentation |
| `asinUrl` | String | 未说明 null | asin链接 | 例: https://www.amazon.com/dp/B00P19MFYE | documentation |
| `imageUrl` | String | 未说明 null | 图片链接 | 例: https://images-na.ssl-images-amazon.com/images/I/51hxvoxGnjL._AC_US200_.jpg | documentation |
| `ranking` | Integer | 未说明 null | 排名 | 例: 1 | documentation |
| `brand` | String | 未说明 null | 品牌 | 例: PILOT | documentation |
| `sellerName` | String | 未说明 null | 卖家名称 | 例: JA Wholesale LLC | documentation |
| `sellerType` | String | 未说明 null | 卖家类型 | 例: FBA | documentation |
| `price` | Float | 未说明 null | 价格 | 例: 6.19 | documentation |
| `shelfDate` | String | 未说明 null | 上架时间 | 例: 2014-10-30 | documentation |
| `ratings` | Integer | 未说明 null | 评分数 | 例: 5695 | documentation |
| `reviews` | Integer | 未说明 null | 评论数 | 例: 133 | documentation |
| `rating` | Float | 未说明 null | 评论值 | 例: 4.8 | documentation |
| `newFlag` | Integer | 未说明 null | 是否新品 1新品，0非新品 | 例: 0 | documentation |
| `totalUnits` | Integer | 未说明 null | 总销量 | 例: 2515 | documentation |
| `totalRevenue` | Float | 未说明 null | 总销额 | 例: 18837.35 | documentation |
| `totalUnitsRatio` | Float | 未说明 null | 总销量占比 | 例: 0.4478 | documentation |
| `totalRevenueRatio` | Float | 未说明 null | 总销额占比 | 例: 0.3052 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/goods' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>

##### `market_brand_concentration` — 选市场-品牌集中度

- id: `sellersprite:market_brand_concentration`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/brand`
- 说明: 选市场-品牌集中度 — SellerSprite MCP code market_brand_concentration (POST https://api.sellersprite.com/v1/market/brand).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Brand concentration; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（17）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `brand` | String | 未说明 null | 品牌名称 | 例: PILOT | documentation |
| `ranking` | Integer | 未说明 null | 排名 | 例: 1 | documentation |
| `asins` | List | 未说明 null | 包含的商品ASIN集合 | 例: ["B00P19MFYE"] | documentation |
| `products` | Integer | 未说明 null | 商品数量，包含新品 | 例: 4 | documentation |
| `newProducts` | Integer | 未说明 null | 新品数量 | 例: 1 | documentation |
| `newUnits` | Integer | 未说明 null | 新品销量 | 例: 45 | documentation |
| `newRevenue` | Float | 未说明 null | 新品销售额 | 例: 2342 | documentation |
| `newUnitsRatio` | Float | 未说明 null | 新品销量占比 | 例: 4.3 | documentation |
| `newRevenueRatio` | Float | 未说明 null | 新品销售额占比 | 例: 4 | documentation |
| `avgPrice` | Float | 未说明 null | 平均价格 | 例: 6.19 | documentation |
| `ratings` | Integer | 未说明 null | 评分数 | 例: 5695 | documentation |
| `rating` | Float | 未说明 null | 评分值 | 例: 4.8 | documentation |
| `reviews` | Integer | 未说明 null | 评论数 | 例: 234 | documentation |
| `totalUnits` | Integer | 未说明 null | 总销量 | 例: 32342 | documentation |
| `totalRevenue` | Float | 未说明 null | 总销额 | 例: 18837.35 | documentation |
| `totalUnitsRatio` | Float | 未说明 null | 总销量占比 | 例: 0.4478 | documentation |
| `totalRevenueRatio` | Float | 未说明 null | 总销额占比 | 例: 0.3052 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/brand' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>

##### `market_seller_concentration` — 选市场-卖家集中度

- id: `sellersprite:market_seller_concentration`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/seller`
- 说明: 选市场-卖家集中度 — SellerSprite MCP code market_seller_concentration (POST https://api.sellersprite.com/v1/market/seller).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Seller concentration; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（17）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `name` | String | 未说明 null | 卖家名称 | 例: JA Wholesale LLC | documentation |
| `ranking` | Integer | 未说明 null | 排名 | 例: 1 | documentation |
| `asinSet` | List | 未说明 null | 包含的商品ASIN集合 | 例: ["B00P19MFYE"] | documentation |
| `products` | Integer | 未说明 null | 商品数量，包含新品 | 例: 4 | documentation |
| `newProducts` | Integer | 未说明 null | 新品数量 | 例: 1 | documentation |
| `newUnits` | Integer | 未说明 null | 新品销量 | 例: 45 | documentation |
| `newRevenue` | Float | 未说明 null | 新品销售额 | 例: 2342 | documentation |
| `newUnitsRatio` | Float | 未说明 null | 新品销量占比 | 例: 4.3 | documentation |
| `newRevenueRatio` | Float | 未说明 null | 新品销售额占比 | 例: 4 | documentation |
| `avgPrice` | Float | 未说明 null | 平均价格 | 例: 6.19 | documentation |
| `ratings` | Integer | 未说明 null | 评分数 | 例: 5695 | documentation |
| `rating` | Float | 未说明 null | 评分值 | 例: 4.8 | documentation |
| `reviews` | Integer | 未说明 null | 评论数 | 例: 234 | documentation |
| `totalUnits` | Integer | 未说明 null | 总销量 | 例: 32342 | documentation |
| `totalRevenue` | Float | 未说明 null | 总销额 | 例: 18837.35 | documentation |
| `totalUnitsRatio` | Float | 未说明 null | 总销量占比 | 例: 0.4478 | documentation |
| `totalRevenueRatio` | Float | 未说明 null | 总销额占比 | 例: 0.3052 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/seller' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>

##### `market_seller_type_concentration` — 选市场-卖家类型分布

- id: `sellersprite:market_seller_type_concentration`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/seller/type`
- 说明: 选市场-卖家类型分布 — SellerSprite MCP code market_seller_type_concentration (POST https://api.sellersprite.com/v1/market/seller/type).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Seller-type concentration (AMZ/FBA/FBM); weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（8）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `label` | String | 未说明 null | 类型说明 | 例: Amazon自营 | documentation |
| `asinNum` | Integer | 未说明 null | ASIN数量 | 例: 4 | documentation |
| `asinRatio` | Float | 未说明 null | ASIN数量占比 | 例: 0.03 | documentation |
| `units` | Integer | 未说明 null | 月销量 | 例: 79875 | documentation |
| `unitsRatio` | Float | 未说明 null | 月销量占比 | 例: 0.0345 | documentation |
| `ratings` | Integer | 未说明 null | 评分数 | 例: 6607 | documentation |
| `rating` | Float | 未说明 null | 评分值 | 例: 4.7 | documentation |
| `productNum` | Integer | 未说明 null | 商品总数 | 例: 3 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/seller/type' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>

##### `market_seller_country_distribution` — 选市场-卖家所属地分布

- id: `sellersprite:market_seller_country_distribution`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/seller/location`
- 说明: 选市场-卖家所属地分布 — SellerSprite MCP code market_seller_country_distribution (POST https://api.sellersprite.com/v1/market/seller/location).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Seller-country distribution; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（8）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `label` | String | 未说明 null | 类型说明 | 例: 美国 | documentation |
| `country` | String | 未说明 null | 国家 | 例: 美国 | documentation |
| `asins` | List | 未说明 null | 包含的asin列表 | 例: ["B00P19MFYE"] | documentation |
| `products` | Integer | 未说明 null | 产品数 | 例: 3 | documentation |
| `revenue` | Float | 未说明 null | 销售额 | 例: 47492.83 | documentation |
| `units` | Integer | 未说明 null | 销量 | 例: 4107 | documentation |
| `unitsRatio` | Float | 未说明 null | 销量占比 | 例: 0.7313 | documentation |
| `revenueRatio` | Float | 未说明 null | 销售额占比 | 例: 0.7794 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/seller/location' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>

##### `market_product_demand_trend` — 选市场-商品需求趋势

- id: `sellersprite:market_product_demand_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/performance`
- 说明: 选市场-商品需求趋势 — SellerSprite MCP code market_product_demand_trend (POST https://api.sellersprite.com/v1/market/performance).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Demand trend for a category; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场 id，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，最早查询时间为2021年7月份，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（8）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asinCount` | String | 未说明 null | asin数量 | 例: 22187 | documentation |
| `returnRatio` | String | 未说明 null | 退货率，百分比 | 例: 1.38 | documentation |
| `searchToPurchaseRatio` | List | 未说明 null | 搜索购买比，千分比 | 例: 3.17875 | documentation |
| `avgReturnRatio` | Integer | 未说明 null | 类目平均退货率，百分比 | 例: 2.72 | documentation |
| `avgSearchToPurchaseRatio` | Float | 未说明 null | 类目平均搜索购买比，千分比 | 例: 2.6 | documentation |
| `items` | List | 未说明 null | 月浏览趋势 |  | documentation |
| `items.date` | String | 未说明 null | 时间，yyyy-MM-dd格式 | 例: 2022-09-10 | documentation |
| `items.glanceViews` | Integer | 未说明 null | 浏览量 | 例: 2 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/performance' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>

##### `market_listing_date_distribution` — 选市场-上架时间分布

- id: `sellersprite:market_listing_date_distribution`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/shelf/time`
- 说明: 选市场-上架时间分布 — SellerSprite MCP code market_listing_date_distribution (POST https://api.sellersprite.com/v1/market/shelf/time).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Listing-age distribution; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（7）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `label` | String | 未说明 null | 类型说明 | 例: 3年以上 | documentation |
| `shelfTime` | String | 未说明 null | 上架时间 | 例: 3年以上 | documentation |
| `asins` | List | 未说明 null | 包含的asin列表 | 例: ["B00P19MFYE"] | documentation |
| `products` | Integer | 未说明 null | 产品数 | 例: B07Z82895W | documentation |
| `revenue` | Float | 未说明 null | 销售额 | 例: 40846.76 | documentation |
| `units` | Integer | 未说明 null | 销量 | 例: 4684 | documentation |
| `unitsRatio` | Float | 未说明 null | 销量占比 | 例: 0.834 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/shelf/time' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>

##### `market_listing_trend_distribution` — 选市场-上架趋势分布

- id: `sellersprite:market_listing_trend_distribution`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/shelf/trend`
- 说明: 选市场-上架趋势分布 — SellerSprite MCP code market_listing_trend_distribution (POST https://api.sellersprite.com/v1/market/shelf/trend).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Listing trend distribution; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 否 false | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 否 false | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（7）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `label` | String | 未说明 null | 类型说明 | 例: 2014 | documentation |
| `year` | String | 未说明 null | 年份，yyyy格式 | 例: 2014 | documentation |
| `asins` | List | 未说明 null | 包含的asin列表 | 例: ["B00P19MFYE"] | documentation |
| `products` | Integer | 未说明 null | 产品数 | 例: 1 | documentation |
| `revenue` | Float | 未说明 null | 销售额 | 例: 2515 | documentation |
| `units` | Integer | 未说明 null | 销量 | 例: 18837.35 | documentation |
| `unitsRatio` | Float | 未说明 null | 销量占比 | 例: 0.4478 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/shelf/trend' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
```

</details>

##### `market_ratings_count_distribution` — 选市场-评分数分布

- id: `sellersprite:market_ratings_count_distribution`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/ratings`
- 说明: 选市场-评分数分布 — SellerSprite MCP code market_ratings_count_distribution (POST https://api.sellersprite.com/v1/market/ratings).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Ratings-count distribution; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（6）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `label` | String | 未说明 null | 类型说明 | 例: 500以上 | documentation |
| `asins` | List | 未说明 null | 包含的asin列表 | 例: 5 | documentation |
| `products` | Integer | 未说明 null | 产品数 | 例: ["B00P19MFYE"] | documentation |
| `revenue` | Float | 未说明 null | 销售额 | 例: 61714.24 | documentation |
| `units` | Integer | 未说明 null | 销量 | 例: 5616 | documentation |
| `unitsRatio` | Float | 未说明 null | 销量占比 | 例: 0.9743 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/ratings' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>

##### `market_rating_distribution` — 选市场-评分值分布

- id: `sellersprite:market_rating_distribution`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/rating`
- 说明: 选市场-评分值分布 — SellerSprite MCP code market_rating_distribution (POST https://api.sellersprite.com/v1/market/rating).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Rating distribution; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（6）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `label` | String | 未说明 null | 类型说明 | 例: 4.5以上 | documentation |
| `asins` | List | 未说明 null | 包含的asin列表 | 例: ["B00P19MFYE"] | documentation |
| `products` | Integer | 未说明 null | 产品数 | 例: 5 | documentation |
| `revenue` | Float | 未说明 null | 销售额 | 例: 59934.22 | documentation |
| `units` | Integer | 未说明 null | 销量 | 例: 5418 | documentation |
| `unitsRatio` | Float | 未说明 null | 销量占比 | 例: 0.9647 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/rating' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>

##### `market_price_distribution` — 选市场-价格分布

- id: `sellersprite:market_price_distribution`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/price`
- 说明: 选市场-价格分布 — SellerSprite MCP code market_price_distribution (POST https://api.sellersprite.com/v1/market/price).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Price-band distribution for a category; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（6）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `label` | String | 未说明 null | 类型说明 | 例: 5-10 | documentation |
| `asins` | List | 未说明 null | 包含的asin列表 | 例: ["B00P19MFYE"] | documentation |
| `products` | Integer | 未说明 null | 产品数 | 例: 3 | documentation |
| `revenue` | Float | 未说明 null | 销售额 | 例: 33058.76 | documentation |
| `units` | Integer | 未说明 null | 销量 | 例: 4024 | documentation |
| `unitsRatio` | Float | 未说明 null | 销量占比 | 例: 0.7165 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/price' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>

##### `market_ebc_distribution` — 选市场-A+视频分布

- id: `sellersprite:market_ebc_distribution`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/market/ebc`
- 说明: 选市场-A+视频分布 — SellerSprite MCP code market_ebc_distribution (POST https://api.sellersprite.com/v1/market/ebc).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: A+/video coverage distribution; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点编码，见表 1.2 |  | documentation |
| `month` | String | 否 false | 筛选日期,默认最近30天，见表 1.1 |  | documentation |
| `topN` | Integer | 否 false | 头部Listing数量，10 |  | documentation |
| `newProduct` | Integer | 否 false | 新品定义，6 |  | documentation |
| `nodeIdPath` | String | 是 true | 节点 id 路径字符串，1064954:1069242:1069784:1069820:1069838:1069828 |  | documentation |

**响应字段（5）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `label` | String | 未说明 null | 类型说明 | 例: 有A+有视频 | documentation |
| `products` | Integer | 未说明 null | 产品数 | 例: 1 | documentation |
| `productsRatio` | Float | 未说明 null | 类目名称产品占比 | 例: 20 | documentation |
| `units` | Integer | 未说明 null | 销量 | 例: 1311 | documentation |
| `unitsRatio` | Float | 未说明 null | 销量占比 | 例: 23.34 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/market/ebc' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "nodeIdPath": "2619525011"}'
```

</details>


##### `traffic_extend` — 拓展流量词

- id: `sellersprite:traffic_extend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/traffic/extend`
- 说明: 拓展流量词 — SellerSprite MCP code traffic_extend (POST https://api.sellersprite.com/v1/traffic/extend).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Traffic-keyword extension; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（44）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场,见表1.2，US |  | documentation |
| `historyDate` | String | 否 false | 历史日期，yyyyMM格式，最近30天不传或传空字符串，202201 |  | documentation |
| `asinList` | List | 是 true | asin列表(最多20)，["B07Z82895W"] |  | documentation |
| `queryType` | Integer | 否 false | 查询方式 0 所有变体 1畅销变体 2当前变体，默认2，2 |  | documentation |
| `minSearches` | Integer | 否 false | 最小月搜索量，100 |  | documentation |
| `maxSearches` | Integer | 否 false | 最大月搜索量，300 |  | documentation |
| `minSearchRank` | Integer | 否 false | 最小搜索排名，33 |  | documentation |
| `maxSearchRank` | Integer | 否 false | 最大搜索排名，3223 |  | documentation |
| `minPurchases` | Integer | 否 false | 最小购买量，6 |  | documentation |
| `maxPurchases` | Integer | 否 false | 最大购买量，34 |  | documentation |
| `minPurchaseRate` | Float | 否 false | 最小购买率，3 |  | documentation |
| `maxPurchaseRate` | Float | 否 false | 最大购买率，43 |  | documentation |
| `minProducts` | Integer | 否 false | 最小商品数，10 |  | documentation |
| `maxProducts` | Integer | 否 false | 最大商品数，90 |  | documentation |
| `minSupplyDemandRatio` | Float | 否 false | 最小供需比，11.2 |  | documentation |
| `maxSupplyDemandRatio` | Float | 否 false | 最大供需比，45.2 |  | documentation |
| `minBid` | Float | 否 false | 最小ppc竞价，10.2 |  | documentation |
| `maxBid` | Float | 否 false | 最大ppc竞价，23.1 |  | documentation |
| `minAdProducts` | Integer | 否 false | 最小广告竞品数，123 |  | documentation |
| `maxAdProducts` | Integer | 否 false | 最大广告竞品数，345 |  | documentation |
| `minAvgPrice` | Float | 否 false | 最小均价，20 |  | documentation |
| `maxAvgPrice` | Float | 否 false | 最大均价，30.3 |  | documentation |
| `minWordCount` | Integer | 否 false | 最小单词个数，2 |  | documentation |
| `maxWordCount` | Integer | 否 false | 最大单词个数，4 |  | documentation |
| `includeKeywords` | List | 否 false | 包含的词，["phone stand"] |  | documentation |
| `excludeKeywords` | List | 否 false | 排除的词，["phone stand"] |  | documentation |
| `minSPR` | Integer | 否 false | 最小SPR，2 |  | documentation |
| `maxSPR` | Integer | 否 false | 最大SPR，16 |  | documentation |
| `minTitleDensity` | Integer | 否 false | 最小标题密度，2 |  | documentation |
| `maxTitleDensity` | Integer | 否 false | 最大标题密度，23 |  | documentation |
| `minMonopolyClickRate` | Float | 否 false | 最小点击集中度，23.4 |  | documentation |
| `maxMonopolyClickRate` | Float | 否 false | 最大点击集中度，53.1 |  | documentation |
| `minTrafficPercentage` | Float | 否 false | 最小流量占比，45 |  | documentation |
| `maxTrafficPercentage` | Float | 否 false | 最大流量占比，23 |  | documentation |
| `minConversionRate` | Float | 否 false | 最小转化率，0.23 |  | documentation |
| `maxConversionRate` | Float | 否 false | 最大转化率，1.4 |  | documentation |
| `minCompetitors` | Integer | 否 false | 最小asin数，4 |  | documentation |
| `maxCompetitors` | Integer | 否 false | 最大asin数，23 |  | documentation |
| `amazonChoice` | Boolean | 否 false | 亚马逊推荐词，TRUE |  | documentation |
| `page` | Integer | 否 false | 页码，从 1 开始，默认：1 |  | documentation |
| `size` | Integer | 否 false | 每页条数，最大50，默认：50 |  | documentation |
| `order` | Object | 否 false | 排序 |  | documentation |
| `order.field` | String | 否 false | 排序字段，见表2.5 |  | documentation |
| `order.desc` | boolean | 否 false | true为降序 false为升序，默认降序 |  | documentation |

**响应字段（37）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `keyword` | String | 未说明 null | 关键字 | 例: N95 | documentation |
| `keywordCn` | String | 未说明 null | 关键词中文翻译 | 例: 用于录音的电话支架 | documentation |
| `searches` | Integer | 未说明 null | 搜索量 | 例: 21582 | documentation |
| `purchases` | Integer | 未说明 null | 月购买量 | 例: 1996 | documentation |
| `purchaseRate` | Float | 未说明 null | 月购买率 | 例: 0.0925 | documentation |
| `products` | Integer | 未说明 null | 商品数 | 例: 1645 | documentation |
| `bidMin` | Float | 未说明 null | 最小PPC价格 | 例: 1.34 | documentation |
| `bidMax` | Float | 未说明 null | 最大PPC价格 | 例: 3.21 | documentation |
| `bid` | Float | 未说明 null | PPC价格 | 例: 1.6 | documentation |
| `badges` | List | 未说明 null | 流量词类型 | 例: 见表1.10 | documentation |
| `updatedTime` | long | 未说明 null | 更新时间 |  | documentation |
| `searchesRank` | Integer | 未说明 null | 周搜索量排名 | 例: 25 | documentation |
| `searchesRankTimeFrom` | Long | 未说明 null | 周搜索量排名时间范围 |  | documentation |
| `searchesRankTimeTo` | Long | 未说明 null | searchesRankTimeTo |  | documentation |
| `latest1daysAds` | Integer | 未说明 null | 最近1天广告竞品数 | 例: 70 | documentation |
| `latest7daysAds` | Integer | 未说明 null | 最近7天广告竞品数 | 例: 100 | documentation |
| `latest30daysAds` | Integer | 未说明 null | 最近30天广告竞品数 | 例: 280 | documentation |
| `supplyDemandRatio` | Float | 未说明 null | 供需比 | 例: 3.8 | documentation |
| `trafficPercentage` | Float | 未说明 null | 流量占比 | 例: 0.015 | documentation |
| `calculatedWeeklySearches` | Float | 未说明 null | 预估周搜索量 | 例: 40 | documentation |
| `avgPrice` | Float | 未说明 null | 平均价格 | 例: 36.14 | documentation |
| `avgRatings` | Integer | 未说明 null | 平均评分数 | 例: 12223 | documentation |
| `avgRating` | Float | 未说明 null | 平均评分值 | 例: 4.5 | documentation |
| `titleDensity` | Integer | 未说明 null | 标题密度 | 例: 42.9 | documentation |
| `spr` | Integer | 未说明 null | SPR | 例: 6 | documentation |
| `monopolyClickRate` | Float | 未说明 null | 点击垄断率 | 例: 0.3 | documentation |
| `top3ClickingRate` | Float | 未说明 null | 前三点击 | 例: 0.0813 | documentation |
| `top3ConversionRate` | Float | 未说明 null | 前三转化 | 例: 0.2011 | documentation |
| `relationVariationsItems` | List | 未说明 null | 来自于哪些变体 |  | documentation |
| `relationVariationsItems.marketplace` | String | 未说明 null | 站点 | 例: 3 | documentation |
| `relationVariationsItems.asin` | String | 未说明 null | asin | 例: B08P6SC34B | documentation |
| `relationVariationsItems.imageUrl` | String | 未说明 null | 图片链接 | 例: 10 | documentation |
| `relationVariationsItems.trafficPercentage` | Float | 未说明 null | 流量占比 | 例: 54.6 | documentation |
| `relationVariationsItems.title` | String | 未说明 null | 标题 |  | documentation |
| `relationVariationsItems.price` | Float | 未说明 null | 价格 | 例: 60 | documentation |
| `relationVariationsItems.reviews` | Float | 未说明 null | 评论数 | 例: 10 | documentation |
| `relationVariationsItems.rating` | Float | 未说明 null | 评分 | 例: 4.5 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/traffic/extend' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace":"US","asinList":["B07Z82895W"],"page":1,"size":50}'
```

</details>

##### `aba_research_trend` — ABA 数据选品-关键词趋势

- id: `sellersprite:aba_research_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/aba/research/trends`
- 说明: ABA 数据选品-关键词趋势 — SellerSprite MCP code aba_research_trend (POST https://api.sellersprite.com/v1/aba/research/trends).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: ABA keyword trend; weekly.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（3）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `keyword` | String | 是 true | 关键词 |  | documentation |
| `timeGranularity` | String | 否 false | 时间粒度，W：周，M：月 |  | documentation |

**响应字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `date` | Date | 未说明 null | 日期 |  | documentation |
| `rank` | String | 未说明 null | ABA排名 |  | documentation |
| `searches` | String | 未说明 null | 搜索量 |  | documentation |
| `label` | Integer | 未说明 null | 日期标签 |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/aba/research/trends' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "keyword": "test", "timeGranularity":"M"}'
```

</details>

##### `google_trend` — 谷歌趋势

- id: `sellersprite:google_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `GET https://api.sellersprite.com/v1/google/trends`
- 说明: 谷歌趋势 — SellerSprite MCP code google_trend (GET https://api.sellersprite.com/v1/google/trends).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Google Trends for a term; weekly, low cost.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `keyword` | String | 否 false | 关键字，iphone stand |  | documentation |
| `googleProp` | String | 否 false | 类别，web:google网页搜索shoppingCart:google购物搜索 |  | documentation |
| `monthly` | boolean | 否 false | 按照月份，false（默认值） |  | documentation |

**响应字段（6）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 未说明 null | 市场，见表 1.2 | 例: US | documentation |
| `keyword` | String | 未说明 null | 关键字 | 例: phone stand | documentation |
| `link` | String | 未说明 null | google trend链接 |  | documentation |
| `items` | List | 未说明 null | 明细 |  | documentation |
| `items.time` | Long | 未说明 null | 时间戳 | 例: 1555804800000 | documentation |
| `items.value` | Integer | 未说明 null | 值 | 例: 2 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/google/trends' \
  -H 'secret-key: Your Secret' \
  -G -d 'marketplace=US'
```

</details>

##### `asin_sales_trend` — ASIN 销量趋势

- id: `sellersprite:asin_sales_trend`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: ``GET` https://api.sellersprite.com/v1/asin/{marketplace}/{asin}/sales-trend`
- 说明: ASIN 销量趋势 — SellerSprite MCP code asin_sales_trend (`GET` https://api.sellersprite.com/v1/asin/{marketplace}/{asin}/sales-trend).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Historical sales series per ASIN; monthly pull covers the daily monitoring gap.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（2）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `asin` | String | 是 true | asin，B08GHW4TBS |  | documentation |

**响应字段（61）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | Object | 未说明 null | Asin Object |  | documentation |
| `asin.asin` | String | 未说明 null | asin，B08GHW4TBS |  | documentation |
| `asin.asinUrl` | String | 未说明 null | asin url，https://www.amazon.com/dp/B08GHW4TBS |  | documentation |
| `asin.availableDate` | Long | 未说明 null | 上架日期，1.60906E+12 |  | documentation |
| `asin.badge` | Badge | 未说明 null | 标识，包括了下面 5 个标识 |  | documentation |
| `asin.badge.bestSeller` | String | 未说明 null | Best Seller 标识，Y 或者 N |  | documentation |
| `asin.badge.amazonChoice` | String | 未说明 null | amazon choice 标识，Y 或者 N |  | documentation |
| `asin.badge.newRelease` | String | 未说明 null | release 标识，Y 或者 N |  | documentation |
| `asin.badge.ebc` | String | 未说明 null | A+页面，Y 或者 N |  | documentation |
| `asin.badge.video` | String | 未说明 null | 视频介绍，Y 或者 N |  | documentation |
| `asin.brand` | String | 未说明 null | 品牌，mermaker |  | documentation |
| `asin.brandUrl` | String | 未说明 null | 品牌 URL，/stores/Mermaker/page/984A6448-1C68-4CCA-AD5A-D574EA2D65D5?ref_=ast_bln |  | documentation |
| `asin.bsrId` | String | 未说明 null | bsr id，home-garden |  | documentation |
| `asin.bsrLabel` | String | 未说明 null | bsr 标签，Home & Kitchen |  | documentation |
| `asin.bsrRank` | Integer | 未说明 null | bsr 排名，1006 |  | documentation |
| `asin.createdTime` | Long | 未说明 null | 创建时间，1.60647E+12 |  | documentation |
| `asin.dimensions` | String | 未说明 null | 尺寸，7 x 6 x 0.6 inches |  | documentation |
| `asin.firstRatingDate` | Long | 未说明 null | 第一次评论时间，1.60906E+12 |  | documentation |
| `asin.imageUrl` | String | 未说明 null | 图片链接，https://images-na.ssl-images-amazon.com/images/I/412616zl5YL .AC_US200.jpg |  | documentation |
| `asin.lqs` | Integer | 未说明 null | Listing 页面质量得分，97 |  | documentation |
| `asin.nodeId` | String | 未说明 null | 节点 id，1063280 |  | documentation |
| `asin.nodeIdPath` | String | 未说明 null | 节点 id 串，1055398:1063252:1063280 |  | documentation |
| `asin.nodeLabelPath` | String | 未说明 null | 类目名称串，Home & Kitchen:Bedding:Blankets & Throws |  | documentation |
| `asin.nodeLabelPathLocale` | String | 未说明 null | 类目名称串中文，家居厨房用品:床上用品:毯子、盖毯 |  | documentation |
| `asin.parent` | String | 未说明 null | 父 asin，B07V5GB9B5 |  | documentation |
| `asin.price` | Float | 未说明 null | 价格，21.99 |  | documentation |
| `asin.questions` | Integer | 未说明 null | 问题数量，5 |  | documentation |
| `asin.rating` | Float | 未说明 null | 评分，4.8 |  | documentation |
| `asin.ratings` | Integer | 未说明 null | 评分数，29229 |  | documentation |
| `asin.reviews` | Integer | 未说明 null | 评论数，9229 |  | documentation |
| `asin.variantRatings` | Integer | 未说明 null | 子体评分数，12454 |  | documentation |
| `asin.variantReviews` | Integer | 未说明 null | 子体评论数，3211 |  | documentation |
| `asin.sellerId` | String | 未说明 null | 卖家 id，A13AJ1GXFINAZ |  | documentation |
| `asin.sellerName` | String | 未说明 null | 卖家名称，Mermaker |  | documentation |
| `asin.fulfillment` | String | 未说明 null | 配送方式，FBA |  | documentation |
| `asin.sellers` | Integer | 未说明 null | 卖家数，1 |  | documentation |
| `asin.skuList` | List | 未说明 null | sku，["Color: Beige","Size: 47 inches"] |  | documentation |
| `asin.marketplace` | String | 未说明 null | String，见表 1.2 |  | documentation |
| `asin.title` | String | 未说明 null | 标题，mermaker Burritos Tortilla Blanket 2.0 Double Sided 47 inches for Adult and Kids,Giant Funny Realistic Food Throw Blanket,285 GSM Novelty Soft Flannel Taco Blanket (Yellow Blanket-Double Sided) |  | documentation |
| `asin.features` | List | 未说明 null | 五点描述 |  | documentation |
| `asin.overviews` | String | 未说明 null | 详情，json格式字符串 |  | documentation |
| `asin.updatedTime` | Long | 未说明 null | 更新时间，1.60906E+12 |  | documentation |
| `asin.variationList` | List | 未说明 null | 变体，[{"asin":"B07V5GB9B5","attribute":"Beige"},{"asin":"B08H86SSSF","attribute":"Cookie"}] |  | documentation |
| `asin.variations` | Integer | 未说明 null | 变体数量，14 |  | documentation |
| `asin.weight` | String | 未说明 null | 重量，15.2 ounces |  | documentation |
| `asin.zoomImageUrl` | String | 未说明 null | 大图 URL，https://images-na.ssl-images-amazon.com/images/I/412616zl5YL .AC_US600.jpg |  | documentation |
| `asin.subcategories` | Object | 未说明 null | 子类目信息 |  | documentation |
| `asin.subcategories.rank` | Integer | 未说明 null | 子类目排名，1 |  | documentation |
| `asin.subcategories.code` | String | 未说明 null | 子类目code，17874234011 |  | documentation |
| `asin.subcategories.label` | String | 未说明 null | 子类目标签，Kids' Throw Blankets |  | documentation |
| `asin.deliveryPrice` | Float | 未说明 null | 卖家运费,-1表示没有，4 |  | documentation |
| `asin.primePrice` | Float | 未说明 null | prime价格，-1表示没有，42 |  | documentation |
| `asin.coupon` | String | 未说明 null | 优惠卷，[save $20] |  | documentation |
| `salesTrendPoints` | List | 未说明 null | ASIN sales Trend |  | documentation |
| `salesTrendPoints.month` | String | 未说明 null | 月份 |  | documentation |
| `salesTrendPoints.price` | Float | 未说明 null | 价格 |  | documentation |
| `salesTrendPoints.averagePrice` | Float | 未说明 null | 平均价格 |  | documentation |
| `salesTrendPoints.parentUnitSales` | Integer | 未说明 null | 父体 销量 |  | documentation |
| `salesTrendPoints.childUnitSales` | Integer | 未说明 null | 子体销量 |  | documentation |
| `salesTrendPoints.parentSalesRevenue` | Float | 未说明 null | 父体销售额 |  | documentation |
| `salesTrendPoints.childSalesRevenue` | Float | 未说明 null | 子体销售额度 |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/asin/US/B0DXTMS9NF/sales-trend' \
  -H 'secret-key: Your Secret'
```

</details>


##### `trademark_country_list` — 商标国家列表

- id: `sellersprite:trademark_country_list`
- interfaceKind: `official-mcp`；availability: `partial`
- 请求端点: ``GET` https://api.sellersprite.com/v1/global/brand/range`
- 说明: 商标国家列表 — SellerSprite MCP code trademark_country_list (`GET` https://api.sellersprite.com/v1/global/brand/range).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Reference data (countries/IP offices); refresh rarely.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。
  - No request-parameter table exists for this interface in the snapshot; treat the request side as undocumented.

**请求字段（0）**

_（无公开字段文档 / no public field documentation）_

**响应字段（2）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `office` | String | 未说明 null | 简码，AD |  | documentation |
| `officeLabel` | String | 未说明 null | 中文名称，安道尔 |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/global/brand/range' \
  -H 'secret-key: Your Secret'
```

</details>

##### `trademark_detail` — 商标详情

- id: `sellersprite:trademark_detail`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: ``GET` https://api.sellersprite.com/v1/global/brand/detail`
- 说明: 商标详情 — SellerSprite MCP code trademark_detail (`GET` https://api.sellersprite.com/v1/global/brand/detail).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Trademark detail lookup; on demand during brand checks.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（2）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `office` | String | 是 true | 数据范围，见上一个接口，US |  | documentation |
| `brandId` | String | 是 true | id,见列表接口，US502022097612203 |  | documentation |

**响应字段（102）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `id` | String | 未说明 null | id，US502022097612203 |  | documentation |
| `applicant` | List | 未说明 null | 申请人，ANKER INC |  | documentation |
| `applicantCountryCode` | Integer | 未说明 null | 申请人国家，US |  | documentation |
| `applicants` | List | 未说明 null | 申请人详情，格式同office,结构见下表 |  | documentation |
| `applicationDate` | String | 未说明 null | 申请日期，2022-09-29 |  | documentation |
| `applicationLanguageCode` | String | 未说明 null | 申请语言，en |  | documentation |
| `applicationNumber` | String | 未说明 null | 申请编号，97612203 |  | documentation |
| `registrationNumber` | String | 未说明 null | 注册号，4590785 |  | documentation |
| `applicationRefNumber` | List | 未说明 null | 申请参考号 |  | documentation |
| `brandName` | List | 未说明 null | 品牌名，[ "1ST AID"] |  | documentation |
| `collection` | String | 未说明 null | 数据集，ustm |  | documentation |
| `designatedCountries` | List | 未说明 null | 指定国家，["US"] |  | documentation |
| `designation` | List | 未说明 null | 指定国家，["US"] |  | documentation |
| `filingPlace` | String | 未说明 null | 申请地点 |  | documentation |
| `kind` | List | 未说明 null | 商标类别，["Individual"] |  | documentation |
| `logos` | List | 未说明 null | logo |  | documentation |
| `logos.logo` | String | 未说明 null | logo |  | documentation |
| `logos.logoUrl` | String | 未说明 null | logo url |  | documentation |
| `markFeature` | String | 未说明 null | 商标种类，Combined |  | documentation |
| `niceClass` | List | 未说明 null | 尼斯分类，[5] |  | documentation |
| `office` | String | 未说明 null | 知识产权局，US |  | documentation |
| `status` | String | 未说明 null | 状态，Pending |  | documentation |
| `statusDate` | String | 未说明 null | 状态更新日期，2023-05-02 |  | documentation |
| `type` | String | 未说明 null | 类型，TRADEMARK |  | documentation |
| `appeals` | List | 未说明 null | 上诉信息 |  | documentation |
| `appeals.date` | String | 未说明 null | 日期 |  | documentation |
| `appeals.kind` | String | 未说明 null | 分类 |  | documentation |
| `correspondence` | AddressDto | 未说明 null | 通信地址 |  | documentation |
| `events` | List | 未说明 null | 事件 |  | documentation |
| `events.date` | String | 未说明 null | 日期 |  | documentation |
| `events.officeKind` | String | 未说明 null | 产权局分类 |  | documentation |
| `events.gbdKind` | String | 未说明 null | 品牌分析 |  | documentation |
| `events.doc` | String | 未说明 null | 文档 |  | documentation |
| `events.country` | String | 未说明 null | 国家 |  | documentation |
| `expiryDate` | String | 未说明 null | 过期时间 |  | documentation |
| `extra` | String | 未说明 null | 扩展信息 |  | documentation |
| `gbdStatus` | String | 未说明 null | 品牌状态 |  | documentation |
| `goodsServicesClassification` | Object | 未说明 null | 商品分类信息 |  | documentation |
| `goodsServicesClassification.kind` | String | 未说明 null | 类型 |  | documentation |
| `goodsServicesClassification.version` | String | 未说明 null | 版本 |  | documentation |
| `goodsServicesClassification.classification` | String | 未说明 null | 详情 |  | documentation |
| `goodsServicesClassification.classification.code` | String | 未说明 null | code码 |  | documentation |
| `goodsServicesClassification.classification.terms` | Map | 未说明 null | 说明 |  | documentation |
| `goodsServicesUnclassified` | Map | 未说明 null | 商品未分类信息 |  | documentation |
| `markDescriptionDetails` | List | 未说明 null | 商标描述细节 |  | documentation |
| `markDescriptionDetails.text` | String | 未说明 null | 描述，ANKER INC |  | documentation |
| `markDescriptionDetails.languageCode` | String | 未说明 null | 语言，en |  | documentation |
| `markDisclaimerDetails` | List | 未说明 null | 商标免责声明 |  | documentation |
| `markDisclaimerDetails.text` | String | 未说明 null | 描述，ANKER INC |  | documentation |
| `markDisclaimerDetails.languageCode` | String | 未说明 null | 语言，en |  | documentation |
| `markImageDetails` | JSONArray | 未说明 null | 商标图形分类 |  | documentation |
| `nationalGoodsServicesClassification` | Object | 未说明 null | 国际商品分类信息 |  | documentation |
| `nationalGoodsServicesClassification.kind` | String | 未说明 null | 类型 |  | documentation |
| `nationalGoodsServicesClassification.version` | String | 未说明 null | 版本 |  | documentation |
| `nationalGoodsServicesClassification.classification` | String | 未说明 null | 详情 |  | documentation |
| `nationalGoodsServicesClassification.classification.code` | String | 未说明 null | code码 |  | documentation |
| `nationalGoodsServicesClassification.classification.terms` | Map | 未说明 null | 说明 |  | documentation |
| `officeStatus` | String | 未说明 null | 办公状态 |  | documentation |
| `priorities` | List | 未说明 null | 优先事项 |  | documentation |
| `priorities.severity` | String | 未说明 null | 级别 |  | documentation |
| `priorities.code` | String | 未说明 null | code码 |  | documentation |
| `priorities.field` | String | 未说明 null | 字段 |  | documentation |
| `priorities.type` | String | 未说明 null | 类型 |  | documentation |
| `priorities.message` | String | 未说明 null | 说明 |  | documentation |
| `publicationDate` | String | 未说明 null | 发表日期 |  | documentation |
| `publications` | List | 未说明 null | 发表详情 |  | documentation |
| `publications.date` | String | 未说明 null | 日期 |  | documentation |
| `publications.identifier` | String | 未说明 null | 标志 |  | documentation |
| `publications.section` | String | 未说明 null | 内容 |  | documentation |
| `qc` | List | 未说明 null | 审核意见 |  | documentation |
| `qc.severity` | String | 未说明 null | 级别 |  | documentation |
| `qc.code` | String | 未说明 null | code码 |  | documentation |
| `qc.field` | String | 未说明 null | 字段 |  | documentation |
| `qc.type` | String | 未说明 null | 类型 |  | documentation |
| `qc.message` | String | 未说明 null | 说明 |  | documentation |
| `reference` | Object | 未说明 null | 参考信息 |  | documentation |
| `reference.office` | String | 未说明 null | 机构code |  | documentation |
| `reference.application` | Object | 未说明 null | 申请信息 |  | documentation |
| `reference.application.date` | String | 未说明 null | 日期 |  | documentation |
| `reference.application.number` | String | 未说明 null | 编号 |  | documentation |
| `reference.registration` | Object | 未说明 null | 注册信息 |  | documentation |
| `reference.registration.date` | String | 未说明 null | 日期 |  | documentation |
| `reference.registration.number` | String | 未说明 null | 编号 |  | documentation |
| `refOffice` | String | 未说明 null | 参考办公室 |  | documentation |
| `registrationDate` | String | 未说明 null | 注册日期 |  | documentation |
| `registrationOfficeCode` | String | 未说明 null | 注册国家 |  | documentation |
| `registrationRefNumber` | List | 未说明 null | 注册参考号 |  | documentation |
| `representatives` | List | 未说明 null | 代表信息 |  | documentation |
| `secondLanguageCode` | String | 未说明 null | 第二语言 |  | documentation |
| `st13` | String | 未说明 null | id |  | documentation |
| `terminationDate` | String | 未说明 null | 终止日期 |  | documentation |
| `wordMarkSpecification` | Object | 未说明 null | 文字商标说明 |  | documentation |
| `wordMarkSpecification.markTransliteration` | String | 未说明 null | markTransliteration |  | documentation |
| `wordMarkSpecification.markTranslation` | Object | 未说明 null | 商标翻译 |  | documentation |
| `wordMarkSpecification.markTranslation.text` | String | 未说明 null | 内容 |  | documentation |
| `wordMarkSpecification.markTranslation.languageCode` | String | 未说明 null | 语言类型 |  | documentation |
| `wordMarkSpecification.markVerbalElement` | Object | 未说明 null | markVerbalElement |  | documentation |
| `wordMarkSpecification.markVerbalElement.text` | String | 未说明 null | 内容 |  | documentation |
| `wordMarkSpecification.markVerbalElement.languageCode` | String | 未说明 null | 语言类型 |  | documentation |
| `wordMarkSpecification.markSignificantVerbalElement` | Object | 未说明 null | markSignificantVerbalElement |  | documentation |
| `wordMarkSpecification.markSignificantVerbalElement.text` | String | 未说明 null | 内容，SONICARE |  | documentation |
| `wordMarkSpecification.markSignificantVerbalElement.languageCode` | String | 未说明 null | 语言类型，en |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/global/brand/detail' \
  -H 'secret-key: Your Secret'
```

</details>

##### `trademark_list` — 商标列表

- id: `sellersprite:trademark_list`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: ``POST` https://api.sellersprite.com/v1/global/brand/list`
- 说明: 商标列表 — SellerSprite MCP code trademark_list (`POST` https://api.sellersprite.com/v1/global/brand/list).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Trademark list search; on demand.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（14）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `office` | List | 否 false | 数据范围，见上一个接口，["US"] |  | documentation |
| `text` | String | 是 true | 查询文本，CHINESE |  | documentation |
| `imageBase64` | String | 否 false | base64字符串 |  | documentation |
| `imageFile` | File | 否 false | 上传的文件，C:\fakepath\人像.jpeg |  | documentation |
| `brandName` | List | 否 false | 品牌名，字段参数见统计接口，["ADVENTURE CLUB"] |  | documentation |
| `status` | List | 否 false | 状态，字段参数见统计接口，["Registered"] |  | documentation |
| `applicant` | List | 否 false | 申请人，字段参数见统计接口，["ANKER INC"] |  | documentation |
| `niceClass` | List | 否 false | 尼斯分类，字段参数见统计接口，[5] |  | documentation |
| `applicationYear` | List | 否 false | 申请年份，字段参数见统计接口，["1985"] |  | documentation |
| `expiryYear` | List | 否 false | 过期年份，字段参数见统计接口，["2026"] |  | documentation |
| `order.field` | String | 否 false | 排序字段，默认相关度，applicationDate申请日期 |  | documentation |
| `order.desc` | Boolean | 否 false | true降序，false升序，默认true |  | documentation |
| `page` | Integer | 否 false | 页码，1 |  | documentation |
| `size` | Integer | 否 false | 每页条数，最大100，20 |  | documentation |

**响应字段（35）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `id` | String | 未说明 null | id，US502022097612203 |  | documentation |
| `applicant` | List | 未说明 null | 申请人，ANKER INC |  | documentation |
| `applicantCountryCode` | Integer | 未说明 null | 申请人国家，US |  | documentation |
| `applicants` | List | 未说明 null | 申请人详情，格式同office |  | documentation |
| `applicants.kind` | String | 未说明 null | 类型，Legal Entity |  | documentation |
| `applicants.identifier` | String | 未说明 null | 标识，33744042 |  | documentation |
| `applicants.countryCode` | String | 未说明 null | 国家编码，US |  | documentation |
| `applicants.contact` | JSONObject | 未说明 null | 联系方式 |  | documentation |
| `applicants.fullAddress` | List | 未说明 null | 完整地址 |  | documentation |
| `applicants.fullAddress.text` | String | 未说明 null | 描述 |  | documentation |
| `applicants.fullAddress.languageCode` | String | 未说明 null | 语言，en |  | documentation |
| `applicants.fullAddress.imageUrl` | String | 未说明 null | 图片URL，https://o.sellersprite.com/w/brands/ustm/US502022097612203/ee45f.jpg |  | documentation |
| `applicants.fullName` | List | 未说明 null | 完整名称 |  | documentation |
| `applicants.fullName.text` | String | 未说明 null | 描述，ANKER INC |  | documentation |
| `applicants.fullName.languageCode` | String | 未说明 null | 语言，en |  | documentation |
| `applicationDate` | String | 未说明 null | 申请日期，2022-09-29 |  | documentation |
| `applicationLanguageCode` | String | 未说明 null | 申请语言，en |  | documentation |
| `applicationNumber` | String | 未说明 null | 申请编号，97612203 |  | documentation |
| `registrationNumber` | String | 未说明 null | 注册号，4590785 |  | documentation |
| `applicationRefNumber` | List | 未说明 null | 申请参考号 |  | documentation |
| `brandName` | List | 未说明 null | 品牌名，[ "1ST AID"] |  | documentation |
| `collection` | String | 未说明 null | 数据集，ustm |  | documentation |
| `designatedCountries` | List | 未说明 null | 指定国家，["US"] |  | documentation |
| `designation` | List | 未说明 null | 指定国家，["US"] |  | documentation |
| `filingPlace` | String | 未说明 null | 申请地点 |  | documentation |
| `kind` | List | 未说明 null | 商标类别，["Individual"] |  | documentation |
| `logos` | List | 未说明 null | logo |  | documentation |
| `logos.logo` | String | 未说明 null | logo |  | documentation |
| `logos.logoUrl` | String | 未说明 null | logo url |  | documentation |
| `markFeature` | String | 未说明 null | 商标种类，Combined |  | documentation |
| `niceClass` | List | 未说明 null | 尼斯分类，[5] |  | documentation |
| `office` | String | 未说明 null | 知识产权局，US |  | documentation |
| `status` | String | 未说明 null | 状态，Pending |  | documentation |
| `statusDate` | String | 未说明 null | 状态更新日期，2023-05-02 |  | documentation |
| `type` | String | 未说明 null | 类型，TRADEMARK |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/global/brand/list' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{}'
```

</details>

##### `trademark_stats` — 商标统计

- id: `sellersprite:trademark_stats`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: ``POST` https://api.sellersprite.com/v1/global/brand/stats`
- 说明: 商标统计 — SellerSprite MCP code trademark_stats (`POST` https://api.sellersprite.com/v1/global/brand/stats).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Trademark statistics; on demand.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（4）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `office` | List | 是 true | 数据范围，见上一个接口，["US"] |  | documentation |
| `text` | String | 是 true | 查询文本，CHINESE |  | documentation |
| `imageBase64` | String | 否 false | base64字符串 |  | documentation |
| `imageFile` | File | 否 false | 上传的文件，C:\fakepath\人像.jpeg |  | documentation |

**响应字段（22）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `office` | List | 未说明 null | 知识产权局，[{"key":"US","count":2}] |  | documentation |
| `office.key` | String | 未说明 null | 值，US |  | documentation |
| `office.count` | Integer | 未说明 null | 数量，2 |  | documentation |
| `brandName` | List | 未说明 null | 品牌名，格式同office |  | documentation |
| `brandName.key` | String | 未说明 null | 值，ADVENTURE CLUB |  | documentation |
| `brandName.count` | Integer | 未说明 null | 数量，4 |  | documentation |
| `status` | List | 未说明 null | 状态，格式同office |  | documentation |
| `status.key` | String | 未说明 null | 值，Registered |  | documentation |
| `status.count` | Integer | 未说明 null | 数量，12 |  | documentation |
| `applicant` | List | 未说明 null | 申请人，格式同office |  | documentation |
| `applicant.key` | String | 未说明 null | 值，ANKER INC |  | documentation |
| `applicant.count` | Integer | 未说明 null | 数量，4 |  | documentation |
| `niceClass` | List | 未说明 null | 尼斯分类，格式同office |  | documentation |
| `niceClass.key` | String | 未说明 null | 值，5 |  | documentation |
| `niceClass.count` | Integer | 未说明 null | 数量，2 |  | documentation |
| `niceClass.label` | String | 未说明 null | 分类名称，医药用品 |  | documentation |
| `applicationYear` | List | 未说明 null | 申请年份，格式同office |  | documentation |
| `applicationYear.key` | String | 未说明 null | 值，1985 |  | documentation |
| `applicationYear.count` | Integer | 未说明 null | 数量，5 |  | documentation |
| `expiryYear` | List | 未说明 null | 过期年份，格式同office |  | documentation |
| `expiryYear.key` | String | 未说明 null | 值，2026 |  | documentation |
| `expiryYear.count` | Integer | 未说明 null | 数量，2 |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/global/brand/stats' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{}'
```

</details>



##### `asin_competitor` — 查询 ASIN 竞品数据

- id: `sellersprite:asin_competitor`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `GET https://api.sellersprite.com/v1/asin/competitor/{marketplace}/{asin}`
- 说明: 查询 ASIN 竞品数据 — SellerSprite MCP code asin_competitor (GET https://api.sellersprite.com/v1/asin/competitor/{marketplace}/{asin}).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Competitor set around one ASIN; use to refresh competitor watchlists, not per-product daily.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（3）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 市场，见表 1.2 |  | documentation |
| `asin` | String | 是 true | B08GHW4TBS |  | documentation |
| `size` | Integer | 否 false | 20 |  | documentation |

**响应字段（56）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `asin` | String | 未说明 null | asin | 例: B078J8VPVW | documentation |
| `brand` | String | 未说明 null | 品牌 | 例: Pampers | documentation |
| `brandUrl` | String | 未说明 null | 品牌 URL | 例: https://www.amazon.com/s?k=HP | documentation |
| `imageUrl` | String | 未说明 null | 图片 URL | 例: https://images-na.ssl-images-amazon.com/images/I/51axlzme6aL .AC_US200.jpg | documentation |
| `title` | String | 未说明 null | 商品标题 | 例: Diapers Size …… | documentation |
| `parent` | String | 未说明 null | 父体 | 例: B081RGNL17 | documentation |
| `nodeId` | Long | 未说明 null | 节点 id | 例: 3741281 | documentation |
| `nodeIdPath` | String | 未说明 null | 节点 id 路径字符串 | 例: 2619525011:3741271:3741281 | documentation |
| `nodeLabelPath` | String | 未说明 null | 类目 | 例: Baby Products:Diapering:Disposable Diapers | documentation |
| `symbol` | String | 未说明 null | 是否畅销 | 例: Y | documentation |
| `bsrId` | String | 未说明 null | BSRid | 例: office-products | documentation |
| `bsr` | Integer | 未说明 null | BSR 排名 | 例: 1 | documentation |
| `bsrCr` | Float | 未说明 null | BSR 增长率 | 例: 926.67 | documentation |
| `bsrCv` | Integer | 未说明 null | BSR 增长数 | 例: 10 | documentation |
| `units` | Integer | 未说明 null | 月销量(父体) | 例: 26289 | documentation |
| `unitsGr` | Float | 未说明 null | 月销量增长率(父体) | 例: -46.3 | documentation |
| `amzUnit` | Integer | 未说明 null | 子体近30日销量 | 例: 4000 | documentation |
| `amzSales` | Float | 未说明 null | 销售额(子体) | 例: 235000 | documentation |
| `amzUnitDate` | Date | 未说明 null | 子体销量更新日期 | 例: 1.70248E+12 | documentation |
| `revenue` | Float | 未说明 null | 月销售额(父体) | 例: 1693537.4 | documentation |
| `price` | Float | 未说明 null | 价格 | 例: 64.42 | documentation |
| `primePrice` | Float | 未说明 null | prime价格，-1表示没有；源表重复出现该路径，第 1/2 条（同层级存在未标注父字段的并列子块） | 例: 56.6 | documentation |
| `profit` | Float | 未说明 null | 利润率 | 例: 63.92 | documentation |
| `fba` | Float | 未说明 null | fba 运费 | 例: 13.58 | documentation |
| `ratings` | Integer | 未说明 null | 评分数 | 例: 32004 | documentation |
| `ratingsRate` | Float | 未说明 null | 留评率 | 例: 40.57 | documentation |
| `rating` | Float | 未说明 null | 评分 | 例: 4.8 | documentation |
| `ratingsCv` | Integer | 未说明 null | 月度增长数 | 例: 10666 | documentation |
| `ratingDelta` | Integer | 未说明 null | 留评数：近 30 天新增评论数 | 例: 0 | documentation |
| `lqs` | Float | 未说明 null | listing质量得分 |  | documentation |
| `availableDate` | Long | 未说明 null | 上架时间 | 例: 1.45408E+12 | documentation |
| `fulfillment` | String | 未说明 null | 配送方式 | 例: AMZ or FBA or FBM | documentation |
| `variations` | Integer | 未说明 null | 变体数 | 例: 7 | documentation |
| `sellers` | Integer | 未说明 null | 卖家数 | 例: 7 | documentation |
| `sellerId` | String | 未说明 null | BuyBox 卖家 id | 例: A1Y8BVAASXO4R7 | documentation |
| `sellerName` | String | 未说明 null | BuyBox 卖家 | 例: Amazon | documentation |
| `sellerNation` | String | 未说明 null | BuyBox 卖家国籍 | 例: 见表 1.5 | documentation |
| `badge` | Badge | 未说明 null | 标识 | 例: 包括了下面 5 个标识 | documentation |
| `badge.bestSeller` | String | 未说明 null | Best Seller 标识 | 例: Y / N | documentation |
| `badge.amazonChoice` | String | 未说明 null | amazon choice 标识 | 例: Y / N | documentation |
| `badge.newRelease` | String | 未说明 null | release 标识 | 例: Y / N | documentation |
| `badge.ebc` | String | 未说明 null | A+页面 | 例: Y / N | documentation |
| `badge.video` | String | 未说明 null | 视频介绍 | 例: Y / N | documentation |
| `weight` | String | 未说明 null | 重量 | 例: 8.88 pounds | documentation |
| `dimension` | String | 未说明 null | 尺寸 | 例: 13.3 x 15.8 x 10.6 inches | documentation |
| `dimensionsType` | String | 未说明 null | 尺寸类型 | 例: ST,0V | documentation |
| `pkgDimensions` | String | 未说明 null | 包装尺寸 | 例: 14.3 x 16.8 x 12.6 inches | documentation |
| `pkgDimensionType` | String | 未说明 null | 包装尺寸类型 |  | documentation |
| `pkgWeight` | String | 未说明 null | 包装重量 | 例: 18.88 pounds | documentation |
| `sku` | String | 未说明 null | sku | 例: ["Color: Beige","Size: 47 inches"] | documentation |
| `subcategories` | List | 未说明 null | 子类目 |  | documentation |
| `subcategories.code` | String | 未说明 null | 类目code | 例: 1063242 | documentation |
| `subcategories.rank` | Integer | 未说明 null | 排名 | 例: 1 | documentation |
| `subcategories.label` | String | 未说明 null | 名称 | 例: Bath Rugs | documentation |
| `deliveryPrice` | Float | 未说明 null | 卖家运费,-1表示没有 | 例: 4 | documentation |
| `primePrice` | Float | 未说明 null | prime价格，-1表示没有；源表重复出现该路径，第 2/2 条（同层级存在未标注父字段的并列子块） | 例: 42 | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X GET 'https://api.sellersprite.com/v1/asin/competitor/US/B07Z82895W' \
  -H 'secret-key: Your Secret'
```

</details>


##### `keyword_conversion` — 关键字转化率

- id: `sellersprite:keyword_conversion`
- interfaceKind: `official-mcp`；availability: `documented`
- 请求端点: `POST https://api.sellersprite.com/v1/keyword/conversion`
- 说明: 关键字转化率 — SellerSprite MCP code keyword_conversion (POST https://api.sellersprite.com/v1/keyword/conversion).
- 单次调用计费: 每个 HTTP 请求计 1 次配额调用（不是积分价格）；与返回行数或空结果无关。
- 计费核对: MCP 沿用相同计次规则；一次模型提问可能触发多次调用。官方计次页已于 2026-10-27 核对；价格页需登录，未确认货币或积分价格。
- 计费来源: [sellersprite-counting](https://open.sellersprite.com/help/6)
- 来源: `sellersprite-api-doc-snapshot`、`sellersprite-api-reference`、`sellersprite-mcp-access`
- 监控建议: Keyword conversion rate; monthly is usually sufficient.
- 缺口/不确定性:
  - Field tables come from the platform interface reference snapshot (MCP Code + REST URL + tables); the hosted MCP tools/list JSON schema is not public, so required flags and types are only as reliable as that page.
  - 字段来源说明：本条目字段取自官方接口文档中的 MCP Code 表格（REST 网关 + 参数表，含 └ 嵌套标记），不是 MCP tools/list 的 JSON Schema；required 与类型按该表原文，未做 tools/list 核对。

**请求字段（33）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `marketplace` | String | 是 true | 站点，见表 1.2 |  | documentation |
| `keyword` | String | 是 true | 关键词 |  | documentation |
| `timeType` | String | 否 false | 时间类型，WEEK: 按周；90D：近90天 |  | documentation |
| `minSearches` | Integer | 否 false | 最小搜索量 |  | documentation |
| `maxSearches` | Integer | 否 false | 最大搜索量 |  | documentation |
| `minClicks` | Integer | 否 false | 最小点击量 |  | documentation |
| `maxClicks` | Integer | 否 false | 最大点击量 |  | documentation |
| `minPurchases` | Integer | 否 false | 最小购买量 |  | documentation |
| `maxPurchases` | Integer | 否 false | 最大购买量 |  | documentation |
| `minSearchConvRate` | Float | 否 false | 最小搜索转化率 |  | documentation |
| `maxSearchConvRate` | Float | 否 false | 最大搜索转化率 |  | documentation |
| `minClickConvRate` | Float | 否 false | 最小点击转化率 |  | documentation |
| `maxClickConvRate` | Float | 否 false | 最大点击转化率 |  | documentation |
| `minPpc` | Float | 否 false | 最小PPC竞价 |  | documentation |
| `maxPpc` | Float | 否 false | 最大PPC竞价 |  | documentation |
| `minCpa` | Float | 否 false | 最小CPA |  | documentation |
| `maxCpa` | Float | 否 false | 最大CPA |  | documentation |
| `minProductPrice` | Float | 否 false | 最小产品均价 |  | documentation |
| `maxProductPrice` | Float | 否 false | 最大产品均价 |  | documentation |
| `minAcos` | Float | 否 false | 最小ACOS |  | documentation |
| `maxAcos` | Float | 否 false | 最大ACOS |  | documentation |
| `minClickingRate` | Float | 否 false | 最小前三点击率 |  | documentation |
| `maxClickingRate` | Float | 否 false | 最大前三点击率 |  | documentation |
| `minConversionRate` | Float | 否 false | 最小前三转化率 |  | documentation |
| `maxConversionRate` | Float | 否 false | 最大前三转化率 |  | documentation |
| `minPhraseCount` | Integer | 否 false | 最小词组数 |  | documentation |
| `maxPhraseCount` | Integer | 否 false | 最大词组数 |  | documentation |
| `minBudget` | Float | 否 false | 最小广告预算 |  | documentation |
| `maxBudget` | Float | 否 false | 最大广告预算 |  | documentation |
| `matchType` | Integer | 否 false | 包含词匹配方式 |  | documentation |
| `includeKeywords` | List | 否 false | 包含词 |  | documentation |
| `excludeKeywords` | List | 否 false | 排除词 |  | documentation |
| `customAvgProductPrice` | Double | 否 false | 自定义均价 |  | documentation |

**响应字段（68）**

| 字段路径 path | 类型 type | 必填 required | 说明 description | 示例/枚举 example/enum | 证据 evidence |
|---|---|---|---|---|---|
| `keyword` | String | 未说明 null | 关键词 |  | documentation |
| `keywordCn` | String | 未说明 null | 中文关键词 |  | documentation |
| `keywordJp` | String | 未说明 null | 日文关键词 |  | documentation |
| `searches` | Integer | 未说明 null | 搜索量 |  | documentation |
| `clicks` | Integer | 未说明 null | 点击量 |  | documentation |
| `purchases` | Integer | 未说明 null | 购买量 |  | documentation |
| `searchConvRate` | Double | 未说明 null | 搜索转化率 |  | documentation |
| `clickConvRate` | Double | 未说明 null | 点击转化率 |  | documentation |
| `searchesTrend` | String | 未说明 null | 搜索量趋势 |  | documentation |
| `clickTrend` | String | 未说明 null | 点击量趋势 |  | documentation |
| `purchaseTrend` | String | 未说明 null | 购买量趋势 |  | documentation |
| `clickingRate` | Double | 未说明 null | 前三点击率 |  | documentation |
| `conversionRate` | Double | 未说明 null | 前三转化率 |  | documentation |
| `phraseCount` | int | 未说明 null | 词组数量 |  | documentation |
| `phrasePpc` | ValueItem | 未说明 null | 词组PPC竞价 |  | documentation |
| `phrasePpc.min` | Double | 未说明 null | 最小 |  | documentation |
| `phrasePpc.max` | Double | 未说明 null | 最大 |  | documentation |
| `phrasePpc.value` | Double | 未说明 null | 中位数 |  | documentation |
| `exactPpc` | ValueItem | 未说明 null | 精确PPC竞价 |  | documentation |
| `exactPpc.min` | Double | 未说明 null | 最小 |  | documentation |
| `exactPpc.max` | Double | 未说明 null | 最大 |  | documentation |
| `exactPpc.value` | Double | 未说明 null | 中位数 |  | documentation |
| `broadPpc` | ValueItem | 未说明 null | 广泛PPC竞价 |  | documentation |
| `broadPpc.min` | Double | 未说明 null | 最小 |  | documentation |
| `broadPpc.max` | Double | 未说明 null | 最大 |  | documentation |
| `broadPpc.value` | Double | 未说明 null | 中位数 |  | documentation |
| `phraseCpa` | ValueItem | 未说明 null | 词组CPA |  | documentation |
| `phraseCpa.min` | Double | 未说明 null | 最小 |  | documentation |
| `phraseCpa.max` | Double | 未说明 null | 最大 |  | documentation |
| `phraseCpa.value` | Double | 未说明 null | 中位数 |  | documentation |
| `exactCpa` | ValueItem | 未说明 null | 精确CPA |  | documentation |
| `exactCpa.min` | Double | 未说明 null | 最小 |  | documentation |
| `exactCpa.max` | Double | 未说明 null | 最大 |  | documentation |
| `exactCpa.value` | Double | 未说明 null | 中位数 |  | documentation |
| `broadCpa` | ValueItem | 未说明 null | 广泛CPA |  | documentation |
| `broadCpa.min` | Double | 未说明 null | 最小 |  | documentation |
| `broadCpa.max` | Double | 未说明 null | 最大 |  | documentation |
| `broadCpa.value` | Double | 未说明 null | 中位数 |  | documentation |
| `phraseBudget` | ValueItem | 未说明 null | 词组广告预算 |  | documentation |
| `phraseBudget.min` | Double | 未说明 null | 最小 |  | documentation |
| `phraseBudget.max` | Double | 未说明 null | 最大 |  | documentation |
| `phraseBudget.value` | Double | 未说明 null | 中位数 |  | documentation |
| `exactBudget` | ValueItem | 未说明 null | 精确广告预算 |  | documentation |
| `exactBudget.min` | Double | 未说明 null | 最小 |  | documentation |
| `exactBudget.max` | Double | 未说明 null | 最大 |  | documentation |
| `exactBudget.value` | Double | 未说明 null | 中位数 |  | documentation |
| `broadBudget` | ValueItem | 未说明 null | 广泛广告预算 |  | documentation |
| `broadBudget.min` | Double | 未说明 null | 最小 |  | documentation |
| `broadBudget.max` | Double | 未说明 null | 最大 |  | documentation |
| `broadBudget.value` | Double | 未说明 null | 中位数 |  | documentation |
| `phraseAcos` | ValueItem | 未说明 null | 词组ACOS |  | documentation |
| `phraseAcos.min` | Double | 未说明 null | 最小 |  | documentation |
| `phraseAcos.max` | Double | 未说明 null | 最大 |  | documentation |
| `phraseAcos.value` | Double | 未说明 null | 中位数 |  | documentation |
| `exactAcos` | ValueItem | 未说明 null | 精确ACOS |  | documentation |
| `exactAcos.min` | Double | 未说明 null | 最小 |  | documentation |
| `exactAcos.max` | Double | 未说明 null | 最大 |  | documentation |
| `exactAcos.value` | Double | 未说明 null | 中位数 |  | documentation |
| `broadAcos` | ValueItem | 未说明 null | 广泛ACOS |  | documentation |
| `broadAcos.min` | Double | 未说明 null | 最小 |  | documentation |
| `broadAcos.max` | Double | 未说明 null | 最大 |  | documentation |
| `broadAcos.value` | Double | 未说明 null | 中位数 |  | documentation |
| `avgProductPrice` | ValueItem | 未说明 null | 产品均价 |  | documentation |
| `avgProductPrice.min` | Double | 未说明 null | 最小 |  | documentation |
| `avgProductPrice.max` | Double | 未说明 null | 最大 |  | documentation |
| `avgProductPrice.value` | Double | 未说明 null | 中位数 |  | documentation |
| `top3Asins` | List | 未说明 null | 前三ASIN列表 |  | documentation |
| `top10Asins` | List | 未说明 null | 前10ASIN列表 |  | documentation |

<details><summary>请求示例（原文）</summary>

```bash
curl -X POST 'https://api.sellersprite.com/v1/keyword/conversion' \
  -H 'secret-key: Your Secret' \
  -H 'Content-Type: application/json' \
  -d '{"marketplace": "US", "keyword": "test"}'
```

</details>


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

