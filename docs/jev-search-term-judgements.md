# JEV 搜索词判断（词义判断 / 数据综合推理）

> **现行（2026-11-26，云端已启用）：判断仅走 Emrank。** 供应商由精确基址 `https://emrank.tech/v1` 决定，Choice请求发往 `/decisions`；支持 `typesafe/jev-*` 与 `commandcode/jev-*` 命名，按保存模型名原样发送。只提供已启用且合格的 Emrank，默认第一条；不调用官方，不把官方Key发中转，成功列缓存仍复用。
>
> 当前云端既有模型为 `commandcode/jev-1.14.0`，Key/基址/启用/优先级未改；旧代码误以为 Emrank 只能使用 `typesafe/` 前缀，已修复识别与错误分类，不再对已有配置一律提示新增。同一失败范围的真实options已返回唯一Emrank/default/available=true，且通过前端生产解析器。源码、部署、回执与未验证边界只见[本次发布](./release/server-workbench/jev-emrank-20261126/RESULT.md)。
>
> 本轮目录元数据读取200/9条但未列JEV，**未调用任何推理**，不据目录推断专用Choice模型可用或不可用；该模型真实生成兼容性/质量与浏览器视觉仍未验。11-10的固定`typesafe/jev-1.13.0[slow]`及旧alias404仅为[历史发布](./release/server-workbench/FEEDBACK-RELEASE-20261110.md)，不是当前保存值；历史调用预算不自动续用。固定User-Agent、安全错误码及最多8KiB错误流保持。

## 0. 历史有界调用实测（2026-11-01 18:17–18:18 +08；官方首条失败、Emrank 中转两列成功）

| 项 | 结果 | 证据 |
|---|---|---|
| 授权范围 | 仅官方 `mc_a0094104765c` + 中转 `mc_59cdf6da3f8b`；同一 1 条真实搜索词；合计 ≤4 次付费列请求；不重试；第二官方 `mc_d9ea1f45653c` **未测试** | 本次用户授权 |
| 已启用配置 | 3 条：2 官方 `jev-latest`（`mc_a0094104765c` 优先级 1 且默认选中、`mc_d9ea1f45653c` 优先级 2）+ 1 Emrank `typesafe/jev-latest`（`mc_59cdf6da3f8b` 优先级 3）；“凭证 0 条/缺真实 Key”已属第 0.1 节历史 | `preflight.json` |
| 只读预检 | settings / options / lookup 三个 GET 均 HTTP 200；身份 DE / `jijia-main` / SP；ASIN `B0FWR3LSTR`（显式解析）；词 `b0dnk1tn9n` | `preflight.json` |
| 报表证据口径 | selected 2026-11-01：1 展示 / 1 点击 / EUR 0.52 / 0 订单；d7/d30/d60 覆盖均 complete 且 `missingDates=[]`，但该词 `noRecord`——已覆盖当天无记录，不是缺失报表日，也不补零 | `preflight.json`、`official-settled.json` |
| 官方首条 | 本地 HTTP 200、`partial=true`、2323ms；词义 `failedCodes=[{kind:semantic, code:httpStatus}]`（上游真实非 2xx 状态码未被传输层捕获）、数据 `notAttempted`；1 次上游请求、无成功结果、无缓存写入 | `official-response.json`、`official-settled.json` |
| 中转 | 本地 HTTP 200、`partial=false`、`persisted=saved`、3860ms；两列 `fresh`（非缓存复用）；词义 `irrelevant` 0.02（relevant 0.33 / uncertain 0.32 / irrelevant 0.35）、数据 `insufficientEvidence` 0.99；input 621+1664=2285 / output 47+66=113 / total 2398；**费用 unknown，不记 0** | `relay-response.json`、`relay-settled.json` |
| 预算与副作用 | 共 3 次供应商请求（官方 1 + 中转 2），在 4 次授权预算内；仅中转新增 2 条正常 JEV 缓存结果行；无广告/ERP/业务运营写、无真实 Key 或配置改动、无重启/部署、无其他测试 | 上述回执 |
| 收尾只读 | 两次 lookup 均 200；中转当前 `cached` 且 resultId 与保存值一致（`jev_759e…4e88`、`jev_c6c3…c655`）；官方当前 `missing` 而保存为 `failed` → `statusMatch=false` 是“失败不缓存”的预期行为，**不是成功**；`ok=true` 只证明缓存一致性 | `postcheck.json` |
| 浏览器视觉 | 未验收 | — |

- 官方首条边界：通用 `code=httpStatus` 不能区分 Key 无效 / 配额 / 未知模型；未重试、未换别名或配置、未改优先级。**不得**因本地 HTTP 200 或 `postcheck.ok=true` 把官方改判为已验证。
- 中转边界：请求与返回都标 `typesafe/jev-latest`，但具体模型版本仍是未解析别名；词义 2% confidence 不构成可靠结论；本次只证明该样本下严格 Choice 解析兼容，不证明模型准确性或覆盖未来输入。
- 用户当前用法：优先级 1 的官方仍可能失败，需在 JEV 面板**显式选择 Emrank**（不是自动回退）；不自动改存储顺序或默认值。
- 剩余：官方失败的确切上游状态码/错误体需另行有界授权诊断；第二官方 Key 未测；费用 unknown；无浏览器验收。
- 回执：`tmp/jev-live-trial/{preflight,official-response,official-settled,relay-response,relay-settled,postcheck}.json`（仅公开配置与业务证据，不含密钥）；逐项执行边界见[交接记录](./HANDOFF.md)最新条。

### 0.1 历史（2026-11-01 14:41 激活时）：本地预览已激活，仍缺真实 Key（已被第 0 节取代，回执保留）

| 层 | 状态 | 证据 |
|---|---|---|
| 源码 | 已实现（第 1–6 节的接口与口径）；离线 77 后端 / 22 前端 + 构建为上一源码轮结果，本次激活未重跑 | 上一轮报告 |
| 迁移 0028 | **已执行一次**：新服务器 `42.194.143.38` / `yfn_data` / `yfn_admin`，迁移 SHA-256 `a8d26094…f64623`（4393 字节），`core.schema_version` 仍 3 | `tmp/jev-activation/03-apply.json` |
| 表结构 | `ops.jev_search_term_judgement` 16 列 + 主键 + 12 个 CHECK 约束 + `(fingerprint, created_at DESC)` 索引 | `tmp/jev-activation/04-verify.json` |
| 权限 | `yfn_ops_app` SELECT/INSERT 允许、UPDATE/DELETE 拒绝；`yfn_reader` 未扩权；真实角色 UNNEST 插入/回读两条合成行已回滚、零残留；reader 证据 SQL 在真实样本上成功 | `04-verify.json`、`08-postcheck.json` |
| 本机 API | 旧 19828 已停；候选 **16988** 在 `127.0.0.1:5080` 前台运行，12 文件白名单产物 `tmp/jev-activation/api-20261101-143854`，`--contentRoot backend`、原私有配置；PI 持久后台任务 `58c01175…0313a` 承载，非 Windows 服务/无自启；Vite 17388、隧道 2876、Redis 19572 未动 | `05-stopped.json`、`06-api-runtime.log`、`07-verified.json` |
| HTTP / 选项 | health 直连 5080 与经 5174 均 200；`jevStatus=implemented`、`jevCount=0`、`jevEnabledCount=0`、`translationCount=11`；options `available=false`，来源/ASIN/窗口日期正确（今天 2026-11-01；d7 10-24…10-30、d30 10-01…10-30、d60 09-01…10-30） | `07-verified.json` |
| 真实模型 | **未配置 Key、未调用任何供应商**；07 唯一失败 `JEV_MODEL_NOT_CONFIGURED` | `07-verified.json` |
| 浏览器视觉 | 未验收：只有 5 个 Vite 源模块 200 + marker 命中，属源码供应证据 | `07-verified.json` |
| 数据副作用 | 判断表行数 0 → 0，探针残留 0，结构与权限未变 | `08-postcheck.json` |

- 逐步命令与每步回执约定见[JEV 激活步骤](./release/jev-activation/00-order.txt)；实际执行方式、进程承载与边界见[交接记录](./HANDOFF.md)最新条。
- **激活时“激活不等于可用”（历史）**：当时 `available=false` 与 `JEV_MODEL_NOT_CONFIGURED` 同义，指当时没有任何已启用的 JEV 凭证，因此 `GET /api/ads/jev/lookup` 与 `POST /api/ads/jev/judge` 当时均未真实执行过；该状态已被第 0 节的真实调用取代，此条仅作历史保留。
- **激活时的唯一剩余前置条件（历史）**：用户在设置页填入对应签发方（官方 TypeSafe 或 Emrank 中转）的真实 Key，之后另行授权发起一次有界真实推理。该前置条件已由用户满足（现有 3 条已启用配置），随后的一次有界真实调用结果见第 0 节；官方首条仍失败、完整连通性/判断质量/费用（unknown）仍未验证。

## 1. 入口与动作

- 入口只在广告活动详情页的搜索词表：搜索词 TAB（`CampaignDetailView.vue → detail/SearchTermsPanel.vue`）与全局搜索词 TAB（`detail/GlobalPanel.vue`，仅 `campaignTerms` 模式）。
- 目标/关键词 TAB 不出现 JEV 列与按钮；打开页面、切 TAB、翻页、排序、复制、翻译、读取选项都不会调用模型。
- 唯一付费动作是用户显式点击“JEV 判断本页（N）”，再点“开始判断”；“读取缓存结果”只读缓存，永不调用模型。
- 判断按小批次顺序执行（每批最多 10 个精确写法），显示批次进度；某批出现失败/部分失败/不确定即停止后续批次，不会静默截断；可手动停止，停止后保留已返回结果。
- 页面范围、日期、下钻、ASIN、模型、刷新、翻页或写法变化都会中止在途请求、忽略迟到响应并清空不匹配结果；报表过期（stale）时按钮禁用。ASIN/模型选择通过显式 setter 修改：先中止+失效当前运行并清空结果，不会自动发起判断，也不会触发选项刷新循环；页面 ASIN/活动切换会清空内部选择。组件卸载/作用域销毁会中止在途请求。
- 一次判断运行的所有批次都使用运行开始时快照的范围/ASIN/凭证；响应必须与请求的范围、ASIN、凭证和**精确写法集合**一致（不许多、不许少、不许重复），否则整条响应判为无效，不并入结果。判断请求使用约 120 秒的有限客户端超时（覆盖后端两列各 45 秒预算 + 数据库），不是默认短超时；没有自动重试。

## 2. 两列标签（筛选结论，不是盈亏）

| 列 | 机器标签 | 中文 |
|---|---|---|
| 词义判断 | `relevant` / `irrelevant` / `uncertain` | 相关 / 不相关 / 不确定 |
| 数据综合推理 | `conversionSupported` / `wasteRisk` / `mixed` / `insufficientEvidence` | 有转化支持 / 浪费风险 / 表现分化 / 证据不足 |

- 每列各自保存模型**实际返回**的 confidence 与 probabilities（不是准确率，也不能互相替代），并注明来源（model / cache / 规则）和失败原因。
- 两列互相独立：词义只发送搜索词、站点与商品标题（不含任何表现数字）；数据只发送同一精确搜索词 + 四个窗口证据 + 归属质量。
- 规则结论：缺商品标题 → 词义“不确定”，confidence 为 null，标注为规则而非模型；四个窗口都没有可用数据（或全部行被归属排除）→ 数据“证据不足”，confidence 为 null。
- 以上只是 JEV 筛选判断：不是已确认盈亏、不是调价建议、不是否定关键词、不是上新决策；词义“不相关”不等于“浪费”。没有任何自造阈值、目标 ACOS 或利润率。

## 3. 数据口径

- 事实来源：`mart.reporting_ad_daily`（当前已发布批次），搜索词行本身没有 ASIN/标题。
- 窗口：
  - `selected` = 当前页面已应用的 startDate ~ endDate。
  - `d7` / `d30` / `d60` = 以**亚洲/上海今天前推两天**为结束日的闭区间完整日窗口（既定报表口径），与既有 `selected/d7/d14/d30` 对比行为无关；`d60` 仅为 JEV 新增。
  - 所选区间与滚动窗口可能重叠也可能不相交；查询取两者并集，不假设 selectedEnd 是上界。
- ASIN 归属：先由所选搜索词行解析出**唯一**（来源账户、市场、广告类型）身份；空白身份或冲突一律拒绝，绝不取第一行，也绝不把其他来源的商品行重新标记成本活动来源。商品行保留真实来源字段，并在此身份过滤后才推导 ASIN 选项、关联活动与广告组成员关系；options 与 lookup/judge 共用同一解析与同一证据截止日（最宽窗口结束日）。同一广告组投放多个 ASIN 时按 **MIXED** 整组计入一次并显著警告；绝不把搜索词合计拆分/复制到多个 ASIN。仅投放其他 ASIN 或归属未知的广告组行被排除并显示数量；缺少/空白 `group_id` 的商品行不是关联键，对应搜索词组计为归属未知。跨来源账户/市场/广告类型或币种不合并。
- 搜索词证据按（精确来源、市场、广告类型、该 ASIN 关联的全部活动/广告组）抓取**请求的精确写法**，日期只取“当前所选区间 ∪ 近60天区间”，不用当前页下钻的广告组/投放对象去截断其他关联活动；下钻只决定本页哪些写法可以判断。这就是“ASIN 关联广告组证据”，不是当前表格行的投放对象表现。
- 金额使用原始币种；同一窗口出现多币种时金额与金额类比率标为未知，计数保留；任一行币种缺失/空白时，即使其余行是同一已知币种，金额与金额类比率同样未知（独立标记 `currencyUnknown`，与 `currencyMixed` 区分）。比率由合计操作数计算，不平均比率、不累加重叠窗口。
- 覆盖：按本活动广告类型取接口码（SP `052/053`，SB `050`；SD 无搜索词接口），并加上**精确来源账户**过滤；`mart.reporting_coverage` 的 `warnings` 等投影元数据按相关接口码+日期展示、写入提示词与指纹。状态 `complete/partial/unavailable`，单元格另有 `present/noRecord/uncovered`：`noRecord` 是“已覆盖但当天无该词记录”，不是 0；`uncovered` 是未知。四个周期（含 `selected`）统一按同一规则分类：覆盖不完整即 `uncovered`，但该周期已发布的真实（部分）指标仍然展示，并与覆盖/缺失天数分开显示。
- 商品/站点证据：响应与提示词都包含所选 ASIN、标题及其来源与日期、`mart.shops` 中同来源+市场的站点名/国家码；缺失国家显式为 null/未知，不按市场 ID 猜测语言或国家。

## 4. 接口（local preview，需 `X-Yfn-Local-Key`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/ads/jev/options` | 只读：范围回显、ASIN 选项、已启用且受支持的 JEV 模型（按保存顺序）、不受支持的条目与原因 |
| GET | `/api/ads/jev/lookup` | 只读：当前证据 + 已缓存判断；**不调用模型** |
| POST | `/api/ads/jev/judge` | 显式判断：先证明缓存可用，再按列各一次有界调用 |

请求字段（options 用 query，judge 用 JSON body；GET lookup 的 `terms` 可重复）：

```json
{
  "marketId": "SYN-M1",
  "campaignId": "SYN-C1",
  "startDate": "2026-03-05",
  "endDate": "2026-03-10",
  "adGroupId": null,
  "targetFamily": null,
  "targetId": null,
  "asin": "SYN-ASIN-1",
  "credentialId": "mc_SYNTHETIC_JEV",
  "terms": ["Blue  Ring", "blue ring"]
}
```

- `terms` 为**精确原始写法**（仅去首尾空白，保留大小写/内部空格/词序），最多 10 个，后端会对照当前已发布搜索词群体校验并拒绝范围外的写法。首尾空白按同一字符集合处理：群体校验、`SameTerm` 与证据 SQL 的 `btrim(search_term,@termtrim)` 使用同一个显式字符集合（即 .NET `string.Trim()` 的字符集，含制表符/换行），因此像 `" Blue Ring "` 这样被收录的已发布写法不会在证据查询里被悄悄漏掉；SQL 不做小写化、不拆词/排序，大小写、内部空格与词序仍是身份的一部分。
- 客户端绝不发送指标、标题、提示词、端点或 Key；后端也不信任客户端指标。
- 响应含 `scope/model/asin/product/coverageWarnings/attribution/windows/terms/partial/persisted/fee/warnings/failedCodes`；`product` 为 ASIN + 标题来源/日期 + 站点（市场、站点名、国家码、`countryKnown`），每个窗口含 `state/coverage/currency/currencyMixed/currencyUnknown/rowCount/metrics`。每个 term 的两列各自带 `status/label/confidence/probabilities/origin/requestedModel/returnedModel/reason/resultId/judgedAt/usage/fromCache`。`fee.state` 恒为 `unknown`（真实费用以供应商账单为准）。
- 存储不可用时 judge 返回 503 `jevStorageUnavailable` 且**未调用模型**；模型已调用但写入失败返回 503 `jevResultNotPersisted`，`paidOutcome/charged = unknown`，不自动重试。

## 5. 供应商与出网

- 仅支持两个精确基址（由基址 host/path 推断，不认可编辑渠道名）：
  - 官方 TypeSafe：`https://api.typesafe.ai/v1` → `POST /v1/systemone`（Choice 契约：`{model,state,questions}`；响应 `{model,answers:{...{type:"choice",choice,confidence,probabilities}},usage}`）。
  - Emrank 中转：`https://emrank.tech/v1` → `POST /v1/decisions`（用户只提供过请求形状；**响应契约未核验**，按同一严格 Choice 解析，格式不符直接失败，不伪造映射）。
- 只使用所选 JEV 凭证的 Key；不会自动切换到其他凭证、其他供应商或 chat/completions 传输；不把官方 Key 发给中转。
- 出网校验复用 `AiEndpointRules`（HTTPS、禁止本机/私网、DNS 绑定连接、无重定向/代理），响应有界读取，单次调用约 45 秒预算，无自动 HTTP 重试；不记录上游正文/头/Key。
- 激活时（2026-11-01）没有发起任何真实模型请求；此后 18:17–18:18 +08 的一次有界实测结果见第 0 节（官方首条 `code=httpStatus` 失败、Emrank 中转两列成功）。费用仍 unknown；官方上游的准确错误、第二官方 Key、完整响应契约兼容性与模型质量仍未验证。用户已批准交互式判断出网（类比手工翻译）。

## 6. 结果缓存与迁移

- 新增 `ops.jev_search_term_judgement`（迁移文件 `database/migrations/0028_jev_search_term_judgement.sql`，**已于 2026-11-01 在新服务器执行一次**，见第 0 节与 `tmp/jev-activation/03-apply.json`）：追加式记录，按 `(fingerprint, created_at DESC)` 读最新 24 小时内结果；fingerprint（PromptVersion `jev-search-term-judgement-v2`）覆盖来源范围/站点元数据、精确写法、ASIN、标题证据、四窗日期/覆盖/native 币种指标与币种未知标记、逐写法排除计数、关联广告组身份、归属计数与采集投影警告；语义列指纹只覆盖其提示词实际使用的标题/站点/写法（不含表现数字）。不含任何密钥。
- 写入按列进行：第一列成功后立刻保存，再开始第二列；第二列取消/失败不会丢失第一列已付费结果。任一列出现超时/传输/格式/非成功状态等失败或未知结果时，本批**不再发起剩余付费请求**，剩余列显式标记 `notAttempted`（不推理、不静默丢弃）；保存失败同样立即停止并返回不确定结果。不自动重试、不回退其他供应商/Key。
- 通过 `OperationsStore`（`yfn_ops_app`）读写，读角色 `yfn_reader` 不加权；不自动建表，不改已执行迁移。
- 相同证据在 24 小时内复用缓存，避免重复付费；`fromCache` 与 `judgedAt` 可见。过期结果追加新行，不需要 UPDATE 权限。

## 7. 激活前记录（历史，已被第 0 节取代）/ 不得声称

- 激活前状态（2026-11-01 14:41 +08 之前，历史保留）：未应用 0028、未重启本机 API、未部署、未配置真实 Key、未发起真实 JEV 调用、未做数据库/浏览器/网络验证。其中“迁移、重启本机 API”已由第 0.1 节回执取代，“真实调用”已由第 0 节的 18:17–18:18 实测部分取代；**官方供应商验证、浏览器视觉与完整验收仍未做**。
- 激活时未验证 Emrank 中转响应兼容性（本次 2026-11-01 18:18 的一次样本证明严格 Choice 解析在该响应上可用，见第 0 节）；官方 Choice 契约来自本地公开文档副本。
- 离线检查（源码级，2026-11-02 修正轮 2）：后端 Release 构建 0 警告 0 错误；`--only jev-judgements` 77 项通过（含证据 SQL 词过滤器与 trim 字符集断言）、`--only model-translation` 102 项通过（上一轮结果，本轮未重跑）；前端本轮 `--only jev` 22 项通过、`npm.cmd run build`（含 `vue-tsc --noEmit`）通过，`--only model-translation` 16 项为上一轮结果（本轮未重跑）。本轮只修两处：缓存未命中（`status=missing`、无 label）不再显示为“判断失败”，只有真实 `failed` 才失败、失败与未判断混合显示为部分并列出失败写法；证据 SQL 的搜索词过滤与生产 trim 身份对齐。通过只证明离线逻辑，不代表可用或已就绪；该轮之后 0028 已应用、本机 API 已重启（见第 0.1 节），该轮当时仍无真实调用（后续真实调用见第 0 节），未部署、无浏览器验收。
