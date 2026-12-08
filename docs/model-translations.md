# 模型 API Key 管理与搜索词翻译

## 本轮范围与授权

- 用户确认：主代理实现前端；后端由新建 DeepSeek 会话实施，可用模型标识 `custom/deepseek-v4.1-flash:1017`（Ollama）。
- 用户明确允许交互式翻译作为例外：点击按钮后由 API 即时调用模型并保存译文。ERP、运营采集/加工仍走现有青龙，未改链路。
- 可能使用讯飞、硅基流动、Mistral。用户提供的是控制台入口，不是 API 地址；本轮没有核验供应商协议或调用真实模型。当前实现可配置的 OpenAI 兼容 `chat/completions`，不是三家供应商已经验收的专用适配器。
- JEV 的配置管理（官方 TypeSafe 与 Emrank 中转预设）仍然有效；JEV 搜索词判断协议与调用已在源码实现（显式动作、仅所选 JEV 凭证），并已在**本地预览激活**（0028 已执行、本机 API 已重启，2026-11-01 14:41 +08），但**真实 Key 仍未配置、未做任何真实调用、未做浏览器视觉验收**，不假称可用或已就绪（见下文与[JEV 搜索词判断](./jev-search-term-judgements.md)）。

## 用户入口与交互

- 设置 → API Key 管理：`/settings/api-keys`，路由 `model-settings`。
- 翻译、JEV 独立分组；每条配置是渠道名称、API Base URL、模型 ID、一个 Key、启停状态与顺序。同一渠道/模型可添加多条 Key，用上移/下移调整调用优先级。
- 翻译仅启用条目参与，按保存顺序逐个尝试；配额/HTTP/传输/响应格式失败切下一条，不重复尝试同一条。不宣称自动查询余额。
- 密钥仅在表单提交体出现，保存后不回显完整值；编辑留空保留原值，关闭/提交后清空表单 Key。配置文件位于项目 `private/ai-models.json`，首次用户保存才创建，不放浏览器存储或翻译数据库；原 MCP 密钥管理不变。
- 广告活动详情搜索词 `SearchTermsPanel.vue` 与搜索词全局 `GlobalPanel.vue` 增加“翻译本页”。保留原文，在同一单元格下方展示中文；合并行翻译当前显示的真实原词，不用排序词键。
- 页面打开只读已存译文；显式点击才发送当前页未缓存词。每批最多50词、单词500字符、总10000字符；超长词提示跳过。已缓存词不重复调用。分页/范围变更取消旧请求并丢弃迟到响应；过期报表禁用翻译。
- 超时/网络/无效响应不自动重发，先读取缓存再由用户决定。失败批次不继续盲发后续批次。

## JEV 官方 TypeSafe 与 Emrank 中转配置预设（配置预设仍然有效；推理判断已在源码实现并在本地预览激活，仍缺真实 Key/无真实调用；2026-11-01 激活后更新）

- **当前状态（取代下方“仅 Emrank 中转、官方供应商未配置”与“推理未接入”的旧结论；中转预设值仍有效）**：JEV 凭据仍由两个显式预设按钮创建：“添加 TypeSafe 官方配置”（渠道 `TypeSafe`、基址 `https://api.typesafe.ai/v1`、模型固定版本 `jev-1.14.0`）与“添加 Emrank 中转配置”（`Emrank`、`https://emrank.tech/v1`、`typesafe/jev-1.13.0`）。两个预设 Key 始终留空；编辑或“添加另一个 Key”保留该条原有 channel/baseUrl/model/enabled；翻译新增表单仍空白；打开表单不读取、不回填、不写入已存 Key。
- **推理判断已实现（源码，不是已就绪）**：搜索词页新增显式“JEV 判断本页”，仅由后端 `POST /api/ads/jev/judge` 调用所选 JEV 凭证：官方 `POST https://api.typesafe.ai/v1/systemone`、中转 `POST https://emrank.tech/v1/decisions`，Bearer Key + JSON（`model`、`state`、`questions`）。只读的 `GET /api/ads/jev/options`、`GET /api/ads/jev/lookup` 不调用模型；保存/启用 Key 不会自动调用。所选凭证为准，不自动回退其他凭证/供应商，也不把官方 Key 发往中转。官方 Choice 请求/响应契约来自本地公开文档副本；**中转响应契约未核验**，按同一严格解析失败即报错。
- Key 归属不变：官方预设用 TypeSafe 账户 Key，中转预设用 Emrank 中转 Key，不共享、不可互换；本次未保存真实 Key、未检查私有存储内容、未发起任何真实 JEV 调用。
- `jevStatus` 由 `pending` 改为 `implemented`（前端同时接受旧 `pending`），设置页文案区分“已实现”与“Key/存储/运行未验证”；`ops.jev_search_term_judgement` 迁移 `0028` **已于 2026-11-01 在新服务器执行一次**，本机 API 已重启到含该路由的新产物（激活回执 `tmp/jev-activation/`），当前 JEV 凭证 0 条、`options.available=false`、07 核验唯一失败 `JEV_MODEL_NOT_CONFIGURED`；仍未部署到公网、未配置真实 Key、未发起真实调用、未做浏览器视觉验收。口径、口径限制、响应形状与实际检查见[JEV 搜索词判断](./jev-search-term-judgements.md)。

## JEV 中转配置预设（历史记录；已被上条取代，中转预设值仍有效）

- 用户确认本轮只配置 Emrank 中转预设。新增 JEV 凭据表单预填渠道 `Emrank`、API Base URL `https://emrank.tech/v1`、模型 `typesafe/jev-1.13.0`，Key 始终留空；编辑或“添加另一个 Key”保留该条原有渠道/基址/模型/启停状态，不会重置为 Emrank；翻译新增表单仍为空白。打开表单不读取、不回填、不写入已存 Key。
- 这是已知中转配置预设，不是已验证的供应商接入。仓库没有 JEV 推理服务、路由或客户端；保存/启用 JEV 配置不会发起调用，`jevStatus` 仍为 `pending`，界面文案明确“仅保存配置 · 未接入推理”，官方供应商未配置。
- 用户提供的 curl 仅作为将来请求形状参考（无响应契约、无真实 Key）：`POST https://emrank.tech/v1/decisions`，`Authorization: Bearer <Key>`，JSON 含 `model`、`state`、`questions`。当前代码不会追加 `/decisions`，也不会发出该请求；本页只保存配置。
- 运行 Key 缺失：需用户之后在设置页自行填写并保存，本轮未保存、未验证、未测试连通性，也未调用任何模型/中转。
- 本轮离线检查：前端 `node tests/run.mjs --only model-translation` 14 项通过、`npm.cmd run typecheck` 通过；无浏览器/网络/后端/部署验证。

## API 契约

| 方法与路径 | 请求 | 返回 |
|---|---|---|
| GET `/api/model-settings` | 无 | `{translation: Credential[], jev: Credential[], jevStatus:"implemented"}`（当前 JEV 凭证 0 条；`jevCount/jevEnabledCount/translationCount` 为缩减计数） |
| POST `/api/model-settings/credentials` | `{purpose,channel,baseUrl,model,secret,enabled}` | `{credential}` |
| PUT `/api/model-settings/credentials/{id}` | `{channel,baseUrl,model,secret?,enabled}` | `{credential}`；purpose不可变；空/缺secret保留旧值 |
| DELETE `/api/model-settings/credentials/{id}` | 无 | `{removed:true}`；不删译文 |
| PUT `/api/model-settings/order` | `{purpose,ids}` | 与GET同形；ids须为该组全量排列，含停用配置 |
| POST `/api/translations/lookup` | `{texts:string[]}` | `TranslationResponse`，只读数据库 |
| POST `/api/translations/translate` | `{texts:string[]}` | 缓存优先，仅未命中调用模型，落库后返回 |

`Credential = {id,purpose,channel,baseUrl,model,secretHint,enabled,priority}`，不含secret。

`TranslationResponse = {targetLanguage:"zh-CN",items:[{text,translation,status,errorCode}]}`。status 为 `cached / translated / missing / failed`；translation 为字符串或null。无模型 `noModelsConfigured`，全部失败 `modelsExhausted`；不能将失败缓存为译文。配置/缓存不可用返回503，输入不合法400，错误形状 `{code,reason}`。

## 数据与运行边界

- 新迁移 `database/migrations/0025_search_term_translation.sql`：`ops.search_term_translation`，键为精确 trim 原文＋目标语言。保留大小写、词序、标点，不使用广告同词合并键；两个页面共享缓存。
- 使用 `OperationsConfig` 连接及 `yfn_ops_app` 的 SELECT/INSERT，reader不扩权，既有raw/core/mart业务表不改。
- API启动不执行迁移。模型读取无供应商调用；JEV 路由已随本地预览 API 激活（`GET options/lookup` 只读、`POST judge` 仅用户显式触发），但未配置 Key，故从未真实调用。翻译有界超时，取消停止切换；同进程并发请求排队后重读缓存，避免已保存词重复收费。
- **2026-10-31已获授权启用**：0025已在新库执行并通过真实角色回滚读写验证；API5080与Vite5174均已重启到新版，直连/代理模型设置与缓存lookup通过，页面/组件HTTP200。启用证据见最新HANDOFF及 `tmp/model-translation-activation/`。
- **（本条“尚无真实模型配置”已于 2026-11-01 被取代：Key 配置已保存并同步 `rev_2` 11 条；见文末“最新状态”。其余验收缺口仍有效。）** 当前尚无真实模型配置，`private/ai-models.json`未创建。用户需填写兼容API基址、准确模型ID及Key；真实Key保存、供应商调用/翻译质量和浏览器验收未做。真实渠道验证可能消耗额度，需要明确许可；不能用HTTP200替代真实翻译质量验收。

实际检查与本轮交付状态见 [HANDOFF](./HANDOFF.md) 最新记录。

## 后台翻译自动化（源码已加入；迁移/部署/调度/真实调用均未发生）

- 用户批准把数据库中全部广告搜索词与关键词文本译为 zh-CN，并由青龙每 10 分钟处理新词，不依赖本地 PCs；多渠道并行处理
  **不同**批次，保留人工翻译与缓存。实现见 `backend/Modules/TranslationAutomationQueries.cs`、
  `backend/Infrastructure/TranslationAutomation{Store,Service}.cs`、`TranslationSyncTransport.cs`、`TranslationCandidateReader.cs`、
  `CollectionScheduler.TranslationAutomation.cs`，worker 为 `collectors/yfn_translation.py` + `collectors/translation_automation.py`，
  固定同步链路为 `deploy/translation-sync.cjs` → `deploy/qinglong/translation_sync.py`。
- 新增 `POST /api/model-settings/sync`、`GET /api/translations/automation`、`POST /api/translations/automation/run`；既有 lookup/translate
  与 Key CRUD 契约保持不变，JEV 永不同步。`TranslationAutomation:Enabled` 本地默认 false：不启用时 Key 变更仍完全本地保存、
  同步状态为 `notConfigured`。人工与后台对同一精确词使用同一 PostgreSQL advisory lock，冲突时人工项返回
  `errorCode=translationInProgress`，不会重复计费，也不谎报 missing/success。
- 新增 `database/migrations/0027_translation_automation.sql`（仅文件，**未执行**）：非密版本闸门、worker 运行账本、失败冷却表，
  `yfn_reader` 不扩权，`core.schema_version` 仍为 3。
- 本轮离线检查：后端 `--only translation-automation` 43 项、`--only model-translation` 102 项全部通过，`node --check` 通过；
  Python 检查脚本因本机无解释器**未运行**。未执行迁移、未发布、未创建青龙任务/cron、未配置同步连接文件、未调用真实模型
  （费用 unknown）；真实 SSH/helper/并发上限未在服务器验证。详见 [翻译自动化](./translation-automation.md)。


## 最新状态（2026-11-01 00:11 +08；取代上文第 38–42 行“尚无真实配置”结论）

- 搜索词翻译后台自动化已启用：青龙任务 125、cron `*/10 * * * *`、单实例，全量回填进行中，**实际全量完成未证明**
  （最新账本 running）。证据：`tmp/translation-automation/{02-offline-check,03-migrate,07-sync,09-read-result,10-enable,11-parallel-publish}.json`；
  当前运行状态见 [翻译自动化](./translation-automation.md)。
- Key 快照 `rev_2` 已同步到远端 11 条、逐条精确匹配、文件 0600；网页增删改/启停/排序的自动同步目前只有代码与离线证据，
  **真实删除未实测**。编码修复经实际同步成功验证，但原始精确根因未证明。
- 供应商限制：讯飞 `spark-x2.6` 实测 HTTP 200/8.577s 成功；硅基流动 `Qwen/Qwen3.5-4B` 在 response_headers 阶段 45.069s
  `TimeoutError`，**不是 Key 无效**（无 401/403），其接口文档 502 未修复（`12-provider-diagnose.json`）。所有已启用配置均获调度
  资格，但不保证各供应商成功；失败 lane 只暂停本轮、词条冷却 24h，精确缓存防重复计费。
- 网页 UI 仍需本地 API（当前 API 19828 健康，`06-verified.json`）；同步完成后的定时回填不依赖本地 PC。
