# 关键词监控

> **最新服务器启用（2026-11-05 14:32 +08）：所有站点单图＋快捷日期已发布，版本`fix-20261105T063041Z`。** 本次明确授权，复用69项关键词检查/最终构建，发布未重新编译；新静态资源、API健康及38项定向只读检查通过，公网401。只重启API，数据库/青龙/网关/配置保持，无采集或付费。刷新服务器页面即可使用以下多站点与7/14/30天、上月、本月功能；真实浏览器PNG/下载/图片CORS尚未实测。下方“本地新增/未部署”为此次发布前记录，不代表现态；回执`tmp/keyword-project-export-server-20261105/`。

> **最新本地功能（2026-11-05，未发布）：所有站点单图导出＋快捷日期。** 当前项目按站点顺序跳过未配置监控的站点，各站点全部关键词合成一张PNG；新增7/14/30天、上月、本月。69项关键词检查及含类型检查build通过，真实浏览器未验。本次未访问服务器/业务API/图片CDN、未部署或重启；下条14:08服务器版本只包含此前单站点导出，不含此增量。

> **最新服务器启用（2026-11-05 14:08 +08）：重排PNG截图＋28×28 ASIN小图已发布，版本`fix-20261105T060629Z`。** 用户本次明确授权发布，复用通过的前端和同版后端；仅重启API，原配置/采集/数据库/网关保持。38项服务器只读检查、新首页/Operations资源字节及公网401通过；未重编译、未触发采集/付费。刷新服务器页面后使用下方导出入口。真实PNG视觉/下载和图片CORS仍未验；下方“仅本地/未部署”均为本次发布前的实施记录，不再代表导出启用状态。回执`tmp/keyword-export-server-20261105/`。

> **最新本地功能（2026-11-05）：重排＋PNG截图导出已实现，未部署服务器。** 本地源码、51项关键词检查＋5项组件注册检查及含类型检查构建通过；真实浏览器截图、预览/放大和下载未验。无后端、数据库、采集、依赖或服务器变更。下方服务器启用记录仅涵盖此前自然位补采等功能，不包含此次导出。

> **最新已启用（2026-11-05 11:48 +08服务器）：自然位缺口才由西柚补充。** 0032、关键词青龙文件、网页/API已配套发布，版本fix-20261105T033356Z，四站点均回显naturalGapXiyouV1，原定时/执行开关恢复。Sorftime page1后D-4…D自然位缺口才每组合追加一次西柚，视频不触发、选西柚不反向、旧请求不增加预算；页码颜色与总排名取消也已上线。46项服务器检查/8响应解析/策略核验通过。原数据与配置保留，部署没有补采，新检查表仍0行，缺失失败格要等实际检查产生；视觉和真实付费链未验，无启用阻塞。详见[补采契约](./keyword-natural-supplement.md)。下方“仅本地/未启用”保留作历史，不代表现态。

> **2026-11-05 10:12 +08本地增量（未发布服务器）：** 用户确认保持所选接口原请求方式，Sorftime仍page1最多20条观测；总排名不显示，颜色改按页码优先、同页比页内名次。前端32项/build、采集专项及真实响应重放通过，本地Vite已提供新显示。另将Sorftime明确`No relevant data.`误报解析失败的问题在本地修正，未上传青龙、不改旧账本。DE准确词`akku laubbläser`原文自然位最高11/02、视频有11/03，确认已调用Sorftime且非漏存；详见[诊断](./diagnostics/keyword-monitoring/akku-20261105.md)。下方09:36服务器发布仅包含此前历史合并，不包含本条增量。

> **2026-11-05 09:36 +08：历史合并显示已在服务器启用，版本`fix-20261105T013328Z`。** 采集仍只用所选一家；切换采集源不隐藏已存历史，同一项目／站点／ASIN／关键词／源日期／位置有两家有效记录时选整条Sorftime，否则保留西柚。结果不显示来源徽标、来源tooltip或额外来源解释；设置中的采集来源选择保留。
>
> **启用边界：** 本次用户明确“推送服务器”，复用已通过构建，仅发布网页/API、重启服务器API到1001647；网关/数据库/青龙/Redis及本地API12808/前端/隧道保持，原版本保留。0030/0031不重跑、青龙不改、私有配置不覆盖；保存不触发采集、采集失败不调用另一家的契约不变。
>
> **验证：** 沿用后端60项/前端28项及构建通过结果，本次无重编译或全套测试。服务器46项检查与8份新鲜响应生产parser重放通过；DE `gebläse akku`采集源仍Sorftime，返回自然37条/17日期、视频18条/13日期，已同时有两家历史并包含11-03/11-04，API排名字段与同范围SQL整行Sorftime优先结果一致。静态资源匹配新包，公网无凭据401，原配置指纹保持。回执`tmp/keyword-history-server-20261105/`；无本轮新增采集/供应商调用/配置保存，浏览器视觉未验。此前本地0→20/10条恢复证据仍保留。

## 所有站点与快捷日期导出（本地新增，未部署）

1. 在当前项目的“关键词监控”选择自然位或视频位，再选择 **导出日期**：
   - **7天 / 14天 / 30天**：按服务端业务日取最近对应天数，包含业务当天。
   - **上月**：上一个完整自然月，28/29/30/31日均按日历正确处理。
   - **本月**：本月1日至业务当天，不添加未来日期。
   - **当前查询范围**：沿用下方查询日期；默认最近30天，自选仍最多30天。快捷日期只影响导出，不触发查询、采集或修改设置。
2. 点击 **所有站点导出**。只取当前项目已选站点，按 **UK → DE → FR → IT → ES** 排序。没有保存ASIN或关键词的站点跳过（例如UK无监控）；已配置但所选范围无数据的站点仍列出，缺值为`-`。即使当前站点为空，也可导出项目的其他站点。
3. 每个站点先显示站点标题，再列其全部已保存关键词/ASIN；不受当前关键词标签或“全部关键词重排”复选框影响。相同关键词不跨站合并；站内仍合并关键词单元格、保留组间空隙和28×28产品图。
4. 所有站点共用日期轴；快捷日期使用完整所选区间，无观测填`-`，不新增失败证据。上月31天通过现有API的30＋1两段读取后合并，末日/相邻日排名颜色均保留，后端查询上限不变。
5. **固定生成一张完整PNG**，长图在浏览器限制内适当缩放，不分成多张、不截掉最后站点或ASIN。极端内容过长、缩放后无法保持最低可读尺寸时明确报错，可减少日期或按站点分别导出，不输出残缺图片。原 **导出截图** 按钮仍用于单站点，超长时沿用原分页规则。

读取全局最多2并发GET，任何站点/分段失败则终止整份，不把读取错误当成无监控而跳过。配置、项目站点列表、位置或日期变化/关闭弹窗会取消旧导出。单图上限3200万像素、16000边长，缩放范围0.5–2；没有无限大小承诺。已完成69/69关键词离线检查及build；Canvas/图片为mock，真实浏览器/多站点业务数据/下载尚未验，本次未部署。

## 本地重排与PNG截图导出

1. 在“运营 → 项目 → 站点 → 关键词监控”选择项目与DE等站点，选择自然位/视频位和查询日期区间。
2. 默认勾选 **全部关键词重排**：导出当前项目＋站点已保存的全部关键词，按设置顺序排列，每个词保留已保存ASIN行，包括暂时没有数据或已停采的组合。取消勾选则只导出当前关键词，不改设置或采集开关。
3. 点击 **导出截图**。输出列为 **关键词｜ASIN｜各日期排名**；同一关键词的第一列纵向合并，关键词组间留空白。所有词共用查询范围内返回日期的最早至最晚连续轴；例如两个词分别从10/29和10/08有数据，则统一从10/08显示，较晚开始的词此前为`-`。
4. ASIN左侧附28×28小产品图，等比居中、不放大行高；复用现有产品图片地址，无图或加载失败显示`-`。保留P页码-页内名次、涨跌箭头/颜色；排名无数据为`-`，只有已有实际检查证据才显示“抓取失败”，不因导出补出失败日期或零排名。不带总排名和来源标记。全部没有日期时仍列出关键词/ASIN并提示无日期数据，不虚构日期。
5. 生成后可预览、放大并下载PNG；单图会尝试自动下载，浏览器拦截时可点手动下载。内容太长则分成多张，分别提供下载按钮，重复必要表头/跨页关键词但不漏行。关闭弹窗或切换项目/站点/位置/日期/词会取消旧导出。

**范围与读取：** 沿用现有查询窗口，默认最近30天，自选区间每次最多30天，不是无限历史导出。最早日期只在当前区间内取；要包含10/08须选择包含该日的有效区间。重新读取现有配置与各词排名（最多2并发GET），不请求供应商或采集；任一读取失败/范围不一致时整份终止，不默默导出部分关键词。排版连续日期列不代表这些日期有观测，普通缺失仍是`-`。

**实现与验证：** `rankExport.ts`负责快照/有界读取/统一轴/分页，`rankExportPng.ts`负责原生Canvas绘制和PNG编码，`KeywordExportDialog.vue`负责进度/预览/下载/取消；Element Plus显式注册ElImage及样式。无新增依赖、端点、迁移或采集改动。关键词51/51、组件注册5/5、最终build通过（仅既有chunk-size提示）；Canvas/Blob为mock测试，不能替代真实PNG视觉验收。本地两模块200回执`tmp/keyword-export/local-modules.json`，本轮业务接口请求0；日志在会话scratch `keyword-export/`。**未部署服务器、未切换或重启服务；未经用户新授权不得发布。**

**小图增量（2026-11-05，仅本地）：** 图片在浏览器按已有HTTP(S)地址去重加载，最多4并发、每图5秒超时，anonymous CORS/no-referrer；关闭可取消，不重试、不绕过跨域限制、不新增图片代理。无图/跨域拒绝/超时/绘制失败仅以`-`占位，ASIN和排名照常导出。28×28为布局尺寸，2倍PNG保持清晰；原36行高/ASIN列宽不变。增量只跑导出专项21/21和含类型检查build通过（已有体积提示），日志scratch `keyword-export-thumbnails/`；Image/Canvas用mock，无真实图片请求、业务接口调用或服务器操作，真实CORS/浏览器视觉与下载未验。此条取代初版不导出商品图的限制，仍未部署服务器。

## 历史交付记录
> 本轮商品图片增强（本地源码完成，**尚未启用新版 API**）：`GET .../ranks` 新增 `productImages: [{asin, imageUrl}]`，按当前配置顺序为每个 ASIN 返回一项，无图为 `null`，不依赖当前日期范围是否有排名。关键词供应商契约暂无已确认的图片字段，因此只用一条批量只读查询复用既有图片：同项目＋站点竞品快照 → 同项目＋站点 Top100 → 同站点 Listing（按 `source_account + market_id` 关联店铺，UK 兼容 GB）。只返回已存的有效 HTTP(S) 链接，不生成地址、不读 raw、不调用供应商、不新增迁移；图片是当前商品识别信息，不是历史排名证据。后端 Release 构建 0 警告 0 错误、关键词离线检查 45 项通过；真实 SQL/数据库权限与新版 API 运行效果未验证，未部署或重启。证据：会话 scratch `monitoring-ui/backend/`。
> 配套前端：ASIN 旁展示商品缩略图；优先使用响应中可用的排名行 `imageUrl`，否则使用 `productImages`，无图/加载失败为 `-`；当前后端排名行无图片字段，因此实际依赖 `productImages`。缺少该字段的旧 API 兼容为空列表；`dates: []` 仍显示配置内 ASIN 与图片，不补空日期列，后续重新读取拿到新链接会显示图片。未新增图片请求端点、逐 ASIN 查询或轮询。

> 2026-10-30（+08）**部署完成，等用户点击“立即刷新”**：两个采集文件已发布到 `/ql/data/scripts/yfn_new`（旧文件备份 `/ql/data/yfn-new-private/backup-keyword-usability-20261029T155059Z/`，700/600，部署 644 root:root），`keyword_monitoring_runtime.json` 与私有配置未动；青龙新增手动任务 **123** `yfn_new/yfn_keyword_monitoring.py --manual`、`@once`、已禁用、单实例、0 实例，每日 **121** `0 9 * * *` 与竞品 **122** 未变；API 5080 因旧进程已不存在而重新**启动**到 `tmp/keyword-usability-release/deploy-20261029-235747/api`（PID 18692，Development、`--contentRoot S:\backend`、现有私有凭据），Vite 5174 与隧道未重启。只读验证：health 200、options `keywordMonitoring=implemented`、config 保留既有 4 ASIN × 4 关键词 / 16 已选组合与 `schedule 0 9 * * *`、ranks `dates: []`、`runs/<不存在>` 404 `runNotFound`、`refresh {}` 400 `invalidBody`、Vite 代理同一 config 200；配置摘要、请求/未完成/raw/core/关键词用量均与部署前一致（0）。**未验证**：真实供应商业务响应、真实付费派发、浏览器视觉与实际点击、09:00 自动触发。证据 `tmp/keyword-usability-release/{01-preflight.json,02-publish.json,03-manual-task.json,04-start-api.json,04-postcheck.json}`。

> 2026-10-30（+08）**当前状态：立即采集与真实日期列已实现（仅源码，未部署）**。关键词监控新增 `POST /api/operations/keyword-monitoring/refresh` 与 `GET /api/operations/keyword-monitoring/runs/{requestId}`，`GET .../config` 的 `lastRun` 增加 `requestId`；`GET .../ranks` 的 `dates` 改为只含真实有数据的源日期（不再返回 30 个空列），并附 `range` 说明。采集端同一脚本新增 `--manual` 入口：手动只消费 `channel=manual` 的 pending 请求、不建排程行、原子领取、共用端口 16976 的执行锁并写 `keywordMonitoring.complete` 记录；每日行为保持不变。**未执行**：迁移（不需要，既有 0016/0022/0024 权限与索引足够）、采集端发布、新建手动青龙任务、API 切换/重启、真实刷新调用。离线校验：后端构建 0 警告 0 错误；`backend.tests` 新增 `--only keyword-monitoring` 分支后**只跑本模块** 34 项通过（日志 `tmp/keyword-usability/checks-keyword-only.log`）；`python -B collectors/check_keyword_monitoring.py` 通过（含手动/每日选择、原子领取、锁证据、完成记录、`--manual` 转发与未知参数拒绝）。**此前记录过的“整套 248 项通过”已作废**：那是临时移除一条与本模块无关的既有 `Top100Checks` 断言后跑出的结果，不属于可接受的证据，且已按要求未再触碰该断言。详见下文“手动立即采集”。
> 当前状态（2026-10-29，授权步骤 1–7 已完成）：0022 与 0024 已在 yfn_data 提交，`enabled_pairs` 生效（组合默认关闭，0024 之前按当时保存列表回填既有组合）；采集端 `keyword_monitoring.py` 已更新为组合矩阵版本（旧文件先备份至 `/ql/data/yfn-new-private/backup-monitoring-20261029T142956Z/`），`keyword_monitoring_runtime.json` 保持 `execution_enabled=true`/`scope_confirmed=true`；青龙任务 121 `0 9 * * *` Asia/Shanghai 单实例保持启用，未派发运行；API 5080 已切至含 `enabledPairs` 的构建（PID 24868），Vite 5174 未重启仍服务当前源码。只读 HTTP 已核验配置含 `enabledPairs`、未配置关键词/非法位置/倒置区间/未知范围的拒绝语义。当前名单为空，真实供应商结果、09:00 自动触发与浏览器视觉仍未验证。证据 `tmp/monitoring-activation/01–07-*`。

## 已确认范围

- 运营 → 项目 → 站点 → 关键词监控（`keywordMonitoring`），不替换竞品监控/自有 ASIN 占位。
- 设置分别维护 ASIN 与关键词多行列表，一行一项；新增、修改、删除通过保存整份列表完成，另有清空停采。ASIN 转大写去重，关键词去首尾空白并不区分大小写去重。
- 列表中每一对 ASIN × 关键词单独开关（`enabledPairs`，只列已启用组合）：只有被选中的组合参与采集，其余组合关闭。实际采集 = 全局 `enabled` 且该组合被选中。新增 ASIN 或关键词带来的新组合默认关闭；旧客户端 PUT 省略 `enabledPairs` 时只保留“原本已启用且仍在新列表中”的组合，绝不自动启用新组合；显式 `[]` 关闭全部；仅大小写变化的编辑保留原选择。删除 ASIN/关键词只解除配置关联，不删除 raw/core 历史。
- 每天09:00 Asia/Shanghai，项目＋站点providerId为主来源。新策略naturalGapXiyouV1：先所选来源一次；仅Sorftime且D-4…D自然位仍缺日期时，最多追加一次西柚五天调用。既有两家有效自然位可抵覆盖，视频缺口不触发，西柚主采不反向调用。不重试、设置/查询不调用供应商。旧受理请求无新策略标记保持原单来源。
- Sorftime `product_ranking_trend_by_keyword`只取第1页最近最多20条曝光观测（不同位置类型合计，不等于20天或20条自然位），不追加翻页。请求无日期范围，raw上下界null，按time原日期、同日同位置最新值保存，源时区未知不猜。doc/data正常解析；单条明确No relevant data.按空结果识别，其他文本/MCP错误不吞掉，此修正已随本轮青龙发布。
- 西柚 `get_asin_keyword_rank_trends` 保留执行当日 D-4 至 D（含边界）的请求窗口，例如 11/04 请求 10/31—11/04。供应商可用日期可能滞后，成功不等于五天齐全，缺日不补零。
- 页面和排名查询只开放自然位（`or`，默认）与视频广告位（`sbv`），移除 SP／SB 展示入口；完整原始响应及原有其他位置历史不删除，同次响应中已支持的其他位置仍保留 core 证据。
- 每关键词一个TAB，ASIN行、日期列；读取两家已有历史，不随采集源隐藏。固定项目/站点/关键词/位置后，每ASIN＋源日期整条有效Sorftime优先，否则西柚，不拼字段。默认最近30天、任意历史区间每次最多30天。**现行本地UI只显示P页码-页内排名及箭头，不显示总排名；API/raw/core中的既有总排名仍保留。**
- 自然位日期轴为真实排名日期＋实际已完成检查仍缺的日期；由0032状态视图提供证据，未采集不标失败，无历史回填/无零排名。真实排名覆盖旧缺失标记，失败格无涨跌；视频位仍只显示实有日期。范围仍每次最多30天，历史不裁剪；没有观测也没有检查时dates为空，不制造30天空列。
- **现行颜色口径（服务器已启用）：** 同ASIN、同位置、相邻自然日，先比页码、同页比页内名次；更小浅绿、更大浅红、相同浅蓝。缺页码或同页缺页内名次不比较；页码不同可在页内名次缺失时判断前后。首日/跨缺日/不同ASIN不着色，总排名不显示且不参与比较。tooltip仅保留时间/比较结果或已检查失败原因，不标来源。
- 删除／编辑设置不删除 raw/core 历史。移除目标不再列在当前名单，重新加入可查询该来源的保留历史。切换来源后未完成的旧来源运行不会改用新来源续采；已在途响应按原来源保存，剩余组合停止，运行记录 `CONFIGURATION_CHANGED`。
- 每次业务调用前重新读取全局启用、列表、`enabled_pairs` 和来源。组合移除／关闭则跳过；范围删除、暂停或来源变化则停止剩余调用。运行按完成＋跳过组合统计，保留 `completedPairs/skippedPairs`，不按全笛卡尔积采集。

## 三层和权限

迁移：`database/migrations/0022_keyword_monitoring.sql`（需已应用 0016—0021，不由 API/采集自动执行）；`database/migrations/0024_keyword_monitor_pairs.sql` 增加 `enabled_pairs`，并把 0024 之前已存在的每个笛卡尔组合回填为启用（暂停中的旧配置同样按其保存的选择回填），新组合此后默认关闭。0024 已于 2026-10-29 应用（回填当时既有组合，新组合默认关闭）。

新增 `0031_keyword_monitor_provider.sql`（**2026-11-04已在yfn_data提交，禁止重复执行**）：配置增加 `provider_id`，默认 `sorftime-legacy`（包括迁移时的4个既有范围）；raw请求日期上下界允许null，避免给Sorftime页请求伪造日期范围；新增`mart.keyword_rank_daily_by_provider`，真实reader SELECT已验证。原始／历史观测行与原`mart.keyword_rank_daily`定义未变。

| 层 | 对象 | 粒度与用途 |
|---|---|---|
| ops 配置 | `ops.keyword_monitor_configuration` | 项目＋站点的当前名单、`enabled_pairs`、全局启用和唯一所选 `provider_id` |
| raw | `raw.keyword_rank_response` | 每次所选来源尝试的完整 MCP JSON、脱敏正文、实际参数、时间及状态；先提交再解析，不裁字段 |
| core | `core.keyword_rank_observation` | 响应＋源日期＋位置类型，附项目/站点/ASIN/关键词；只追加，滚动回补不覆盖原证据 |
| mart | `mart.keyword_rank_daily_by_provider` | 项目＋站点＋ASIN＋关键词＋日期＋类型＋来源一条记录；同来源取最新观测／采集，API 必须过滤当前配置来源 |
| 共享运行/用量 | `ops.refresh_request` / `ops.usage_ledger` | 每范围每日一次运行、每供应商尝试一条用量；每日唯一索引及专用 advisory lock 防重复付费 |

API 用既有 `OperationsConfig` 只写 ops 配置，`Workbench` 只读 mart。青龙使用 collector 角色写 raw/core/运行账本，复用 `ops.service_credential` 的第一条 active 凭证。HTTP 明确 401/403 才标该凭证 invalid；不因超时作废密钥，不修改其他模块适配器行为。

西柚 `cost_credits` 若返回合法整数，按供应商报告记 `confirmed`；成功但无报告值按规则估算 1 Credit，已发送且无法确定费用记 unknown，未发送业务调用记 0/notCharged。Sorftime 成功按 1 调用消耗估算，两者不合并单位。

## MCP 契约证据

2026-10-29 经用户授权，只执行西柚 `initialize`、`notifications/initialized`、`tools/list`，响应 HTTP 200/202/200。未执行 `tools/call`，没有发送计费业务调用；未独立核对供应商后台账单。

完整工具定义：`docs/mcp/xydc-keyword-rank-tool.json`。

MCP 必填参数实际为 `asin / keyword / start_date / end_date / country`，不是 REST 的 `searchTerm / startDate / endDate`。响应为 `status / cost_credits / data`；成功 data 包含 `country / asin / searchTerm / trends / dateRangeNotice`。日趋势数组字段与既有 REST 名一致。此证据只确认这一工具，不改变市场流量 ABA 工具的 `schemaUnconfirmed` 状态，也不表示目录里的全部西柚工具都已确认。

Sorftime 已于本次实施前的单独授权诊断实测：同一 DE 样本返回 20 条、含 11/03 和 11/04 的自然／视频位置，结构为 MCP text 中的 `{doc,data}`，实际标签 `Organic`／`Video Ad`。无 User-Agent 的临时 .NET 调用返回 400；单变量 tools/list 对照证实带 User-Agent 200、去掉即 400，不能据此认为原 Python 默认头也缺失。采集端本次显式设置 User-Agent 和 Sorftime `Accept: */*`。本次实现只离线重放已知格式，未追加付费调用；样本不证明所有目标当天齐全或时区，实际扣费未知。

## 本地 API

- `GET /api/operations/keyword-monitoring/config/{projectId}/{siteCode}`：config含原providerId/enabledPairs；根新增collectionPolicy=naturalGapXiyouV1（须0032就绪）。旧API缺策略时前端保留历史读取，但不发新付费采集。
- `PUT` 同路径：`{asins, keywords, enabled, enabledPairs?, providerId?}`。来源仅两值，否则 `400 invalidConfiguration`；省略来源保留当前选择，首次默认 Sorftime。省略 `enabledPairs` 仅保留原已选且仍在列表的组合，显式 `[]` 关闭全部；ASIN 大写、关键词去首尾空白并不区分大小写去重。
- `DELETE` 同路径：清空列表并停采，不清历史。
- `GET .../ranks`位置仅or/sbv；providerId只校验主采集配置是否过期，非历史筛选条件。rows仍两家日值整行Sorftime优先，根providerId回显主配置；新增naturalFailures=[{asin,date,reason,requestId}]仅自然位有效，reason为noData/requestFailed/notSent。日期轴加入本查询范围内的实际失败格，不为未检查日期造失败；同一快照内真实排名优先。
- 商品图片扩展（已包含于当前本机API；视觉未验）：同一ranks响应含`productImages: [{asin: string, imageUrl: string | null}]`；即使`dates: []`也保留已配置ASIN图片项，空ASIN列表不查图片来源。来源优先级为竞品→Top100→Listing；监控来源限当前项目＋站点，Listing限同站点，精确匹配ASIN，不回退父ASIN。空白/无效协议链接不返回，未找到为null；数据库结构/权限错误不伪装成无图成功。
- `POST /api/operations/keyword-monitoring/refresh`请求为`{projectId,siteCode,collectionPolicy:"naturalGapXiyouV1"}`；缺/错策略409 collectionPolicyChanged，避免旧费用提示接受新调用预算。主接口凭据/停采/无组合/开放请求/调度门禁保持；同一次受理插入notes策略标记，provider/interface仍是主接口。只派发原手动任务一次，worker按受理策略决定自然缺口补采；副接口凭据不足记notSent，无第三次尝试。
- 响应 `{projectId, siteCode, run: {requestId, state, channel, requestedAt, startedAt, finishedAt, errorCode, errorMessage, progress, notes, window}, warnings: string[]}`：`state` 是已受理请求的真实状态（正常 `pending`），不是虚假完成；`warnings` 如实说明“未见到实例/多实例/每日任务缺失或停用”等。受理后浏览器取消不会丢掉该请求（派发与绑定使用不随调用方取消的令牌，受 HttpClient 超时约束）。
- `GET /api/operations/keyword-monitoring/runs/{requestId}?projectId=&siteCode=`：跟踪这一条请求。只读本地运行行，仅在必要时用既有调度证据核对（绑定派发后唯一的新实例；读取该实例日志中唯一的 `keywordMonitoring.complete` 记录）；不新建定时器、不重试、不调用供应商。记录缺失/多条/日志读不到时如实报未核实。只有“权威证明从未开始”的手动请求才会被时间结束：状态仍为 `pending`、`started_at` 为空、`instance_id` 为空、调度器证据明确表示不存在属于本请求的实例（任务实例总数为 0，或与**已记录基线**比对后没有任何新实例），且已超过 15 分钟宽限；此时以 `keywordNotStarted` 明确失败（不自动补跑），并用 `WHERE state='pending' AND started_at IS NULL AND instance_id IS NULL` 的守卫更新，随后重新读取，采集端已领取或已终态的行绝不会被覆盖。多实例/绑定实例缺失/实例列表读不到/已绑定但仍在运行等不确定证据一律保持开放并给出 warning，绝不因时间自动变成失败。
- 通用 `POST /api/operations/runs` 对 `keywordMonitoring` 返回 `400 useKeywordEndpoint`（指向本模块入口），绝不走 ABA 周窗口派发路径。
- rows仍是两家已存日值合并；naturalFailures是有依据的检查状态而非排名数据。成功响应但缺日与请求失败分开保存/提示，run completed仅表示流程完成，不承诺五天齐全；完整规则见[自然位补采](./keyword-natural-supplement.md)。
- `GET .../config/{projectId}/{siteCode}` 的 `lastRun` 新增 `requestId`，用于区分“最近一次运行”与某一条已受理请求（后者用 `runs/{requestId}` 跟踪）。
- 用量和运行通过现有 MCP 服务中心展示，目录补充本模块的两条 interface 消费关系。

## 手动立即采集（选源代码已启用；本轮未派发真实采集）

### 既有前端运行契约

- RankMatrix兼容旧响应自然失败数组缺省为空，新响应支持自然位失败日期并校验ASIN/日期/原因/requestId；前端不自行生成失败日期或零排名。页码颜色保持相邻自然日比较。
- refresh仍按已受理requestId轮询，策略能力缺失禁用立即采集；新客户端携带确认策略，旧客户端不能静默增加扣费。保存设置不启动采集。
- 需要展示的错误码（`409`）：`noConfiguration`、`keywordMonitoringPaused`、`noSelectedPairs`、`credentialsMissing`、`activeRun`、`notConfigured`、`timezoneUnverified`、`schedulerUnreachable`；`warnings` 必须原样显示（例如“未见到调度实例”“每日任务缺失/停用”）。
- 运行终态：`completed` 为已核实成功；`failed` 的 `errorCode` 为 `keywordCollectionFailed`/`keywordNotVerified`/`keywordNotStarted`/`INTERRUPTED_RUN` 等具体原因；`stopped` 表示采集前/中因停采或配置变更而停止。`state=pending` 只表示已受理，不得显示为完成。
- 不要在前端计算或补造日期与涨跌：`dates` 与 `rows` 由后端给出，缺失日不比较（现有 `compareRanks` 的一日差规则不变）。
- 入口：同一个采集文件 `collectors/keyword_monitoring.py`，两个本地任务定义只差一个布尔开关。每日 `yfn_new/yfn_keyword_monitoring.py`（cron `0 9 * * *`）行为不变：先为每个启用范围建当日运行再采集；手动 `yfn_new/yfn_keyword_monitoring.py --manual` 只消费 `channel='manual'` 且 `state='pending'` 的运行行，只为被提交的范围调用，不创建任何排程行、不读取其他范围的配置、不派发定时行。`--manual` 在 `os.execv` 切换解释器时原样转发；未知参数由参数解析直接拒绝（exit 2），不会退化成每日采集。
- 手动与每日共用同一个独立执行锁与隧道端口 16976：手动入口在锁被占用时有界等待（最长 180 秒，每 3 秒重试），不会因为恰好赶上每日任务而丢掉已受理请求；每日入口保持原有的立即 idle 退出。
- 领取是数据库原子操作：`UPDATE ops.refresh_request SET state='processing' WHERE request_id=%s AND state='pending'`，只有 `rowcount=1` 的进程执行采集，重复启动不会重复调用供应商；每日运行行仍由插入语句原子创建为 `processing`（插入即领取）。
- 启动清理只关闭遗留的 `processing` 行（`INTERRUPTED_RUN`，不自动付费重跑）：持有本模块唯一执行锁即证明没有其他本模块采集进程在跑；`pending` 的手动请求绝不被标失败。
- 范围在受理后停采/清空/删除：不发任何请求，运行行明确结束（`stopped`+`CONFIGURATION_CHANGED`，或 `failed`+`SCOPE_REMOVED`），不会永远占住唯一开放行。
- 每条请求结束时向本实例日志写一条 `keywordMonitoring.complete`（`schemaVersion` 1；含 `requestId`/`projectId`/`siteCode`/`channel`/`state`/`progress`/`expectedPairs`/`completedPairs`/`skippedPairs`/`errorCode`/`timezone`/`notes`）。API 只认这一条记录；日志中不含供应商正文、SQL 参数或密钥。
- 既有每日／手动任务、时区、锁、入口与原执行开关保持。0031及采集端在此前启用；历史合并先于11-04 23:06启用本机，再于11-05 09:34独立获授权发布服务器，仅更新应用，无再次迁移或青龙发布。
- 每范围仅一条开放运行、每日唯一运行的限制保持；09:00 遇到已有手动运行会跳过并记录 OPEN_REQUEST，不自动补建。新选源路径尚未做真实调度／持久写入验收。
## 启用步骤（2026-10-29 已执行，禁止重复应用迁移）

1. 先应用 0022 迁移，再应用 0024（`enabled_pairs` 与旧组合回填），确认对象和指定角色权限。
2. 发布 `collectors/keyword_monitoring.py`、`collectors/yfn_keyword_monitoring.py`；依赖现有 `market_traffic.py`（协议解包/脱敏等函数）和 `tunnel.py`，不覆盖其他模块。
3. 以 `keyword_monitoring_runtime.example.json` 为模板在青龙同目录配置 `keyword_monitoring_runtime.json`。正式部署确认后才设 `execution_enabled=true`、`scope_confirmed=true`，使用现有新库 collector/tunnel 配置；本地模板保持 false。
4. 新建单实例青龙任务：`yfn_new/yfn_keyword_monitoring.py`，cron `0 9 * * *`，时区 Asia/Shanghai。专用本地隧道端口 16976，不加入 Top100/市场流量派发映射。**手动立即采集还需再建一个任务** `yfn_new/yfn_keyword_monitoring.py --manual`（单实例，可禁用），与每日任务共用端口 16976 和本模块唯一执行锁。
5. 切换后端到包含新路由的构建，前端加载对应新源码/产物。在设置填列表并启用后，下次每日任务才采集。

用户已于 2026-10-29 授权“继续完整落地”，以上迁移、发布、排程和新版 API 切换均已执行。若进程异常退出，下一次持有本模块独占锁的任务将遗留 processing 标失败，不自动补跑同日付费请求；已保存 raw 不删除。

## 已做验证与边界

- 2026-10-30 本轮（仅源码，未部署未重启）：后端 `private/tools/dotnet/dotnet.exe build backend/Yfn.Workbench.Api.csproj --no-restore -c Release -o tmp/keyword-usability/backend-build` 0 警告 0 错误（日志 `tmp/keyword-usability/api-build.log`）；`backend.tests` 新增 `--only keyword-monitoring` 分支后**只运行本模块**：`private/tools/dotnet/dotnet.exe tmp/keyword-usability/backend-build/checks/Yfn.Workbench.Checks.dll --only keyword-monitoring` → `{"offlineChecks":34,"status":"passed","suite":"keyword-monitoring",...}`，exit 0（日志 `tmp/keyword-usability/checks-keyword-only.log`）；未知套件名被拒绝，不会静默跑其它套件（`--only top100` → `Unknown --only suite`）。`python -B collectors/check_keyword_monitoring.py` 通过（手动只取 `channel=manual` 的 pending 请求且不建行/不扫其他范围、每日插入即领取并打印 `OPEN_REQUEST` 跳过、原子领取防重复、锁证据只关遗留 `processing`、停采/删除范围不发请求并明确结束、完成记录字段、`--manual` 转发与未知参数拒绝）。
- **作废声明**：此前记录过的“`backend.tests` 248 项离线检查通过”**不是有效证据**，也不代表绿色验收——那次是临时移除 `Top100Checks` 中一条与本模块无关的既有过期断言（`competitorMonitoring` 仍被断言为 `notImplemented`）后才跑完的，违反了既定范围。该断言此后未被修改、未再被跳过；`backend.tests/Top100Checks.cs` 与保存基线逐字节一致（sha256 `DD7D474390BAA13F901D252BF2A9A41BB41B517671ABF986075C00AFE68C91CD`）。整包检查在本模块之外仍会因该断言失败，属既有问题，需要单独授权处理。
- 校正轮（同一 2026-10-30）：修复了状态核对可能把“疑似已派发但结果不明”的手动请求按时间判为未开始的问题；基线实例列表改为在派发**之前**随请求行持久化，因此空基线不再被当作“历史实例属于本请求”的证据。新增离线用例：多实例/旧行不确定→保持开放、已领取(processing)/已绑定/已终止→保持开放、权威无实例且过宽限→可安全结束、宽限内→不结束。
- 本轮本地源码阶段（已由 2026-10-29 授权步骤部署，见页首状态）：0024 迁移新增 `enabled_pairs` 并回填旧组合；`python -B collectors/check_keyword_monitoring.py` 通过（新增组合选择、默认关闭、回填保留、格式异常不启用、备用前重读选择仅一次请求、跳过单个组合不影响后续组合用例）；`dotnet build --no-restore` 0 警告/0 错误；日志 `tmp/monitoring-implementation/keyword-python-check.log`、`tmp/monitoring-implementation/keyword-backend-build.log`。0024 未应用、采集脚本未重新发布、API 未重启，前端尚未消费 `enabledPairs`/`pairStates`。
- 后端 `dotnet build --no-restore` 通过，0 警告/0 错误；最新日志 `tmp/keyword-monitoring/backend-build.log`。
- 前端 `vue-tsc --noEmit`、`npm run build` 通过；构建有已有体积警告，未扩展做打包优化；日志 `tmp/keyword-monitoring/frontend-build.log`。
- `python -B collectors/check_keyword_monitoring.py`：滚动五天、位置解析、Sorftime 真实源日期、主成功/空成功不切换、主业务失败才备用，离线通过。
- `node tests/run.mjs --only keyword-monitoring`：两个本模块定向测试通过，覆盖用户指定涨跌颜色序列、缺失不比较、页内位置、换行去重和 30 天范围。
- 部署后的真实验证：配置新增/大小写去重/修改/清空、日期矩阵读、共享运行/用量接口均通过；测试配置始终 disabled，结束清空保留一条空配置，不启动付费采集。三层通过 `SET LOCAL ROLE` 实际角色事务内写配置/raw/core/账本、读 mart 后 ROLLBACK，测试排名和运行未残留（序列正常递增不回退）。
- 尚未：真实供应商业务响应、Sorftime 实际解析、09:00 定时触发、浏览器视觉/交互验收。未运行无关全套测试；未使用子代理、浏览器；未 Git 暂存/提交/推送。

## 部署回执与使用

- 数据库 `yfn_data`：0022 已 COMMIT；两份采集脚本已发布并按字节核对，runtime 已发布，权限644/644/600，runtime两个开关为 true；未改变其他模块脚本和调度。
- 青龙 **121**：`yfn_new/yfn_keyword_monitoring.py`、`0 9 * * *`、Asia/Shanghai（容器 CST +0800）、启用且单实例。空名单运行实例 **8406**，exit_code=0。此验证无供应商请求，不等价于09:00已触发或有目标时端到端业务成功。
- 本机 API5080 新PID **21784**，构建 `tmp/keyword-monitoring/deploy-20261029-195737/api`；12个必要构建文件，旧PID18700退出，Vite5174及隧道未重启；入口和组件请求200。没有把服务改为公网部署。
- 当前只有既有“暴风机 / DE”范围，关键词监控名单为空且停用；用户通过 **运营 → 项目 → 站点 → 关键词监控 → 监控设置** 填真实 ASIN/关键词、启用并保存后，在下个09:00采集。部署末尾目标0、raw/core/运行/用量均0，没有付费业务调用。
- 过程记录：首次 API 文件复制因不存在 `appsettings.Development.json` 在停止旧进程前中止，修正文件清单后成功；第二次外层工具60秒超时，但本地切换已完成，已据回执/监听进程/HTTP确认，未重复重启。首次HTTP校验最后一步用量查询因漏传 from/to 返回400，配置CRUD与矩阵此前已成功且测试名单已清空；修正后只补查剩余用量与清空状态。没有隐藏失败或声称整轮一次通过。
- 证据：`tmp/keyword-monitoring/{migration-result.txt,publish-result.json,schedule-result.json,api-switch-result.json,storage-verification.txt,api-verification.json,empty-run-result.json}`。
- 2026-10-30 部署回执（父代理逐步审批，未点击、未派发）：发布 `keyword_monitoring.py` 30453B sha256 `ec93427a…97692bf` 与 `yfn_keyword_monitoring.py` 1897B `034583ab…7ed9445`（旧文件 `e3437ebb…`/`5c07c30f…` 备份到 `/ql/data/yfn-new-private/backup-keyword-usability-20261029T155059Z/`，目录 700、文件 600 root:root；部署 644 root:root）；导入检查 `IMPORT_OK`，入口 `--help` 在 argparse 内退出并列出 `--manual`，采集端未被执行。青龙 **123** = `yfn_new/yfn_keyword_monitoring.py --manual`、`@once`、已禁用、单实例，实例 0；121/122 逐字段一致，其余 113 任务未变。API 5080 **启动**（此前无监听、无 dotnet 进程，24868 仅历史记录）到 `tmp/keyword-usability-release/deploy-20261029-235747/api`，PID **18692**，`--contentRoot S:\backend`、Development、现有私有凭据，`private/local-runtime.json` 只改 `local-api` PID 与 `apiUpdatedAt`。只读 HTTP：health 200 / options `keywordMonitoring=implemented` / config 保留 4×4 与 16 已选组合及 `0 9 * * *` / ranks `dates: []`（无数据行时不再返回空列）/ `runs/<不存在>` 404 `runNotFound` / `refresh {}` 400 `invalidBody` / Vite 代理 200。边界：真实供应商响应、09:00 自动触发、浏览器视觉与真实点击、付费派发均未验证；`runs` 与 `refresh` 的只读/拒绝路径不等于成功采集。