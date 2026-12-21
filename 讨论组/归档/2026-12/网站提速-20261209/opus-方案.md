# Opus 方案：网站提速（先量后改）

## 需求理解
- 三种慢：首开（下载+解析 1.33 MB 预载，flash-perf-answer.md:3）、切页（懒加载 chunk + 新页首个请求）、每页首查（后端 2–28 s，DETAIL_POLISH.md:41-46，closeout:86-88）。前两种是传输问题，第三种是数据库问题，收益差一个数量级，后者才是用户体感的主因。
- 硬约束：不先显示旧结果；任何缓存必须先证明新鲜再给；口径/接口不变；.NET 只读；DDL 与服务器改动单独授权。

## 方案要点
### 第 0 步 先量（所有后续以此排序，零授权）
- M1 后端加 `Server-Timing`（total / db / serialize）+ 每端点耗时日志（p50/p95，按日滚动）。收益：真实 10 人使用的慢端点排行，代替单次样本。怎么测：DevTools Timing 页签直接看；日志汇总前 10。
- M2 只读：`SHOW shared_buffers, work_mem, effective_cache_size`、pg_stat_database 命中率、前 5 慢端点 `EXPLAIN (ANALYZE, BUFFERS)`（派 Flash 走只读脚本）。已有证据：cohort 写临时块 3367、日趋势 1442（closeout:80-81）→ 疑 work_mem 偏小在落盘。
- M3 查服务器带宽上限（腾讯云控制台）+ 国内客户端一次 HAR（首开/切页/首查）。带宽若 ≤5 Mbps，前端体积才值得大动。
### 前端加载
- F1 i18n 按模块拆：核心表（nav/shell/common）留首包，模块表由各 view chunk 静态导入并注册，`t()` 签名不变（i18n/index.ts:83-107 现为全量合并）。收益：首包减约 400 KB 原始（gzip 后约 100 KB）。测：dist/index.html modulepreload 合计前后对比。
- F2 `ElMessageBox`、导出 helper（67.5 KB）改为用到时动态 import（elementPlus.ts:79 全局 app.use 拉入 93 KB）。收益：首包再减约 160 KB。测同 F1。
- F3 首屏空闲后预取所有路由 chunk（`requestIdleCallback` 逐个 import），导航悬停优先。只预取代码不预取数据，不触碰"旧结果"规则。收益：切页省一次 chunk 往返（100–400 ms）。测：切页时 Network 无 chunk 请求。
- F4 `build.rollupOptions.output.manualChunks` 拆出 vue/router/pinia/element-plus 稳定 vendor chunk，配合 T1 发版后只下业务 chunk。
### 传输与服务器
- T1【需服务器授权】`location /assets/ { expires 1y; Cache-Control "public, immutable" }`，index.html 保持 no-cache（现全部 `expires -1`，nginx-full.conf:149）。哈希文件名本身就证明新鲜，不违规。收益：复访 0 次静态请求，首开省 0.5–2 s。测：二次打开 Network 显示 (disk cache)。
- T2【需服务器授权】构建期预压缩 .gz（level 9）+ `gzip_static on; gzip_vary on; gzip_comp_level 5`（现默认 level 1，nginx-full.conf:17-18）。注意：API JSON 已被 nginx 压缩（gzip_types 含 application/json），**不要**再加 ASP.NET ResponseCompression（Flash 第 5 条的"无压缩"在网关层不成立）。测：响应头 Content-Encoding 与传输字节。
### API 与数据库
- D1【需服务器/DB 授权】按 M2 结果：`ALTER ROLE yfn_reader SET work_mem='64MB'`（只读角色，限连接池）；shared_buffers 若为默认 128 MB 而销售一次扫约 7.78 万块≈600 MB（FRESH-READS:28），改 1.5–2 GB + effective_cache_size 4 GB（需重启 PG）。收益：落盘/IO 型查询预计 20–50%。测：EXPLAIN 中 temp read/written=0、命中率 >99%。
- D2【需 DDL 授权】mart.reporting_ad_daily 是按 batch_id 连 core 表的视图（0036:9-25），而 core 表现有索引都不以 batch_id 开头（0003:55-58，仅主键 batch_id,page_no,row_no）。若 M2 显示历史元数据层（AdvertisingQueries.cs:350-353，无起始日下界）走大范围扫描，加 `(batch_id, report_kind, market_id, campaign_id, business_date)` 覆盖索引，`CREATE INDEX CONCURRENTLY`。收益：广告列表/概览/活动头 10–20 s 段，预计减半以上，以 EXPLAIN 为准。
- D3 数据版本戳替代 `pg_current_snapshot()`：销售缓存现以整库快照为键（SalesSnapshotResultCache.cs:11,35），青龙任意数据集写入、本系统 ops 写入都会使它失效，白天命中率可能很低（用 M1 日志先证实）。mart 视图的输出由 `raw.current_batch` + `core.reporting_batch` 的生效批次决定（0036:11-25），以"生效批次集合 + 维表版本"的哈希作键，每次请求先查版本（毫秒级）一致才给结果，否则重算。前提须先核实：批次发布后不可变；shops/listings/汇率等维表也走批次；有原地回填的表（FRESH-READS:19 提到品类/汇率/图片）纳入版本或该端点继续用快照法。收益：10 人重复同条件查询从 10–20 s 降到 <300 ms。测：命中率 + 与重算结果逐字节对比。
- D4 预热（以 D3 为前提）：.NET 后台每 2 分钟只读检查版本，变化后以并发 1 预算广告列表/概览/异常/销售的默认条件；给出前仍走 D3 版本校验。收益：当天各页"默认首查"变成命中。测：早上首次打开的端点耗时。
- D5 ReadyToRun 发布，削减 API 重启后首请求 JIT（FRESH-READS:29 的 4521 ms 含冷启动）。收益仅限发版后首次，低优先。

## 改动范围（文件或表）
- 前端：`frontend/src/i18n/*`、`frontend/src/plugins/elementPlus.ts` 及 MessageBox/导出调用处、`frontend/src/router/index.ts`（预取）、`frontend/vite.config.ts`（manualChunks、预压缩）。
- 网关：`deploy/server-workbench/nginx-full.conf`、`nginx.conf`（T1/T2）。
- 后端：`backend/Program.cs`（Server-Timing 中间件、预热 HostedService 注册）、新增版本戳读取 + 由 `SalesSnapshotResultCache.cs` 泛化出的结果缓存、白名单端点接入。
- 数据库：reader 角色参数、postgresql.conf（shared_buffers）、`core.reporting_ad_daily` / `core.reporting_sales_daily` 索引（均单独授权）。

## 风险与代价
- D3 最大风险是"版本没覆盖到的写入"导致给出旧数→违反硬规则。缓解：仅白名单端点、上线前同版本缓存与重算逐字节对比、任何未纳入版本的表一律不缓存。
- F1 拆分可能漏注册导致界面显示 key：加构建期扫描测试（同 shared-performance.test.ts 思路）。
- work_mem 按"连接×排序节点"放大内存；shared_buffers 需重启 PG（短暂停机，避开青龙写入时段）；建索引占磁盘并有少量写入开销。
- 预热占 CPU（4 核同机还有 PG/Agent/容器），限并发 1，失败即放弃不重试。

## 明确不做
- 先显示旧结果再刷新、TTL 缓存、页面 KeepAlive、Service Worker 离线缓存。
- HTTP/2（浏览器只在 HTTPS 下支持 h2，现为明文 18080）、brotli（需额外模块，gzip_static 已够）、CDN（需域名备案）。
- .NET 侧响应压缩（nginx 已压）；改青龙采集逻辑；改业务口径或接口结构。

## 优先级排序（前 5，收益÷成本）
1. T1 静态资源长缓存——一段 nginx 配置，复访首开立竿见影（需服务器授权）。
2. M1+M2 先量——Server-Timing + EXPLAIN/参数核查，零授权，决定 D1/D2 是否值得做。
3. D1 work_mem / shared_buffers——两条参数，命中落盘型慢查询（需授权，以 M2 证据为准）。
4. F1+F2 首包瘦身——纯前端，首开减约 560 KB 原始体积（带宽低时收益最大）。
5. D3+D4 版本戳缓存 + 预热——成本最高但唯一能把 10–20 s 首查变成亚秒，且合规；须先核实批次不可变前提。
