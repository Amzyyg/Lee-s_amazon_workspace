# 网站提速方案（Neon · 前端加载主视角 + 全链路覆盖）

## 需求理解
面向约 10 位国内运营/管理者，在 4 核 7.6 GB 单机（Nginx `:18080` → .NET 10 `:5080` → PG 17）上解决三大慢点：首次打开慢（首屏 1330.6 KB 预加载且 `/assets/*` 被 `expires -1` 禁缓）、切页体感慢（chunk 与鉴权/接口串行）、各页首次查询慢（广告 10–23 s、异常 10.6 s、单 ASIN 诊断 13.1 s、FBA 选项 5.4 s）。严格遵守：绝不先展旧数再刷、不改业务口径与接口契约、先度量后优化、DDL 与服务器变更单独报批。

## 方案要点（按 “前端加载 / 传输与服务器 / API 与数据库” 三层，每条写预计收益和怎么测）

### 一、前端加载（重点）
1. **i18n 按业务域懒加载（`src/i18n/index.ts:3-96`）**：当前 21 个中文表打包进首屏占 421.9 KB（`flash-perf-answer.md:3,6`）；拆分为壳层/登录基础词表（~35 KB）+ 路由 `beforeEnter` 动态挂载对应域词表。预计收益：首屏 JS 原始减 ~380 KB（gzip 减 ~100 KB），Parse+Eval 降 120–200 ms。怎么测：`vite build` 对比 `modulepreload` 总字节 + DevTools Performance 脚本解析耗时。
2. **延迟 `ElMessageBox` 与重型 EP 组件 + 细粒度 `manualChunks`（`src/plugins/elementPlus.ts:11-82`、`vite.config.ts:12-59`）**：`ElMessageBox`（92.7 KB）与 `ElTreeSelect`/`ElCollapse`/`ElImage` 等全站首屏注册，且无 `build.rollupOptions.output.manualChunks`；改 `ElMessageBox` 为触发时 `import()`，低频组件迁至局部导入，拆出 `vue-core` / `el-core` / `el-table-picker` / 业务域 chunk 并精简 `modulePreload`。预计收益：首屏预加载总原始体积从 1330.6 KB 压至 ≤600 KB，发版后 vendor 缓存不失效。怎么测：对比 `dist/assets` 体积清单 + DevTools Network 首屏 Transfer 与发版后二次访问缓存命中率。
3. **破除首跳瀑布 + 导航悬停预取静态 chunk + 定高骨架屏（`src/router/index.ts`、`src/auth/guard.ts:24`、`CollectionStatusPill.vue:9`）**：首跳时 `GET /api/auth/session` 与目标路由 `import()` 并发执行；导航 hover/focus ≥120 ms 时仅预取目标页 JS chunk（不预取业务数据）；`CollectionStatusPill` 轮询延后至首屏主接口发出后启动；切页/改筛选直入等高零位移骨架屏并确认各区块独立并行请求。预计收益：首开减少 1 轮串行 RTT（省 80–250 ms），切页 JS 加载趋近 0 ms，消除白屏与 CLS 抖动。怎么测：DevTools Waterfall 测 FCP→首业务请求间隔、5 次切页 JS 等待耗时与 CLS（目标 0）。
4. **前端轻量耗时埋点（仅内存/控制台）**：在 `useRequest` 与路由守卫记录路由 chunk 加载、接口 TTFB/总耗时与主线程长任务，给每轮提速提供统一基线。预计收益：避免盲改（如先定位瓶颈在选项还是主表）。怎么测：固定 5 个核心页冷/热各测 3 次取中位数记录对比表。

### 二、传输与服务器
5. **`[需单独授权 · 服务器变更]` Nginx 静态强缓存 + 预压缩 + Keepalive（`deploy/server-workbench/nginx-full.conf:17-18,126-151`）**：现 `location / { expires -1; }` 使带 hash 的 `/assets/*` 每次重验；拆出 `location ^~ /assets/ { expires 1y; add_header Cache-Control "public, immutable"; }`（仅 `index.html` 保持 `no-cache`）；构建同时产物 `.gz` 并开 `gzip_static on; gzip_vary on; gzip_proxied any;`；为 `127.0.0.1:5080` 建 `upstream` 并配 `keepalive 32` 消除每次 API + `/_auth_verify` 重复建连。预计收益：二次打开静态资源 0 字节直出（省 300–800 ms），大 JSON 响应（如销售 229 KB）压降 75–85%。怎么测：`curl -I` 验 `Cache-Control: immutable` 与 `Content-Encoding: gzip`，DevTools 对比普通刷新与大列表 Download 耗时。
6. **API 侧压缩兜底与 `Server-Timing`（`backend/Program.cs:85-92`）**：为内部直连及排查补 `AddResponseCompression`（仅非流式 JSON，避开 Agent NDJSON），并可选透出只读 `Server-Timing: db;dur=...` 区分传输与查询耗时。预计收益：精准拆解网络与 SQL 耗时，防代理配置回退时退化为未压缩 JSON。怎么测：对比响应头 `Server-Timing` 与浏览器 TTFB。

### 三、API 与数据库
7. **推广 `pg_current_snapshot()` 严格新鲜复用（`FRESH-READS-20261119.md:16,37`、`AdvertisingQueries.cs`、`OverviewAnomalyQueries.cs`、`FbaInventoryQueries.cs`、`BusinessDiagnosticsQueries.cs`）**：将销售已验证的“先在 `RepeatableRead` 核对主库完整快照再复用不可变 JSON、变更即重算”机制扩至广告列表/概览、FBA 选项、异常 50 行与诊断 dashboard。预计收益：青龙未新落库时 10 人团队重复查看从 5–20 s 降至 <300 ms（参考销售 4521→202 ms），且 0 陈旧数据风险。怎么测：同快照只读连测两次，校验完整响应字节一致与耗时。
8. **`[需单独授权 · DB DDL]` 首次冷查的定向索引与当前发布读模型（`AdvertisingQueries.cs:332-415`、`BusinessDiagnosticsQueries.cs:121-127`）**：针对广告（10–12 s）、异常（10.6 s）、单 ASIN 诊断（13.1 s）及销售主扫描（7.78 万 blocks），先只读 `EXPLAIN (ANALYZE, BUFFERS)` 锁定最大全表扫源，再申请定向复合索引或由青龙批次末刷新只读物化表（.NET 仍纯只读）。预计收益：首次冷查从 10–13 s 压至 1–3 s 内。怎么测：同快照前后 `EXPLAIN (ANALYZE, BUFFERS)` 对比 blocks/ms，加双向 `EXCEPT ALL` 校验 0 差异。

## 改动范围（文件或表）
- **前端**：`frontend/vite.config.ts`、`frontend/src/i18n/index.ts`、`frontend/src/plugins/elementPlus.ts`、`frontend/src/plugins/elementPlusStyles.ts`、`frontend/src/router/index.ts`、`frontend/src/auth/guard.ts`、`frontend/src/components/shell/CollectionStatusPill.vue`、公共骨架组件及 `tests/shared-performance.test.ts`。
- **服务器与传输**：`deploy/server-workbench/nginx-full.conf`（及对应 `nginx.conf`，`[需单独授权 · 服务器变更]`）、`backend/Program.cs`。
- **API 与数据库**：`backend/Modules/{AdvertisingQueries,OverviewAnomalyQueries,BusinessDiagnosticsQueries,FbaInventoryQueries}.cs` 及新增快照复用器；目标 mart 慢表定向索引/只读物化表（`[需单独授权 · DB DDL]`，待实测计划后定确切表名）。

## 风险与代价
- i18n 懒加载需保证路由切入前完成词表挂载（否则首帧闪 key）且 `MessageKey` 类型校验不退化；`ElMessageBox` 异步化需同步更新 `tests/shared-performance.test.ts` 的注册守卫。
- Nginx `/assets/` 强缓存必须严格排除 `index.html`（否则发版后客户端卡旧入口）；`gzip_proxied any` 不可作用于 `/api/agent/` 的 NDJSON 流式响应（该 location 已有 `proxy_buffering off`，需显式 `gzip off` 防缓冲）。
- `pg_current_snapshot()` 复用只提速同快照重复查，青龙采集提交期间会正常穿透重算；内存上限须有界（如每模块 32 项）以防 7.6 GB 单机内存挤占 PG 缓存。

## 明确不做
- 绝不做 SWR / “先显示上次旧结果再后台刷新” / 基于 TTL 的无校验业务结果缓存。
- 绝不预请求用户未点击页面的业务数据接口（仅预取静态 JS chunk），避免给 4 核 PG 增加无效查询压力。
- 不修改现有接口契约、统计口径与青龙采集调度；不趁机更换前端框架、引入 CDN/外部字体或开启未授权 HTTPS 改造。

## 优先级排序（前 5 项，按 收益÷成本）
1. **Nginx `/assets/` 强缓存 + `gzip_static` / `gzip_proxied any` + `upstream keepalive`** `[需单独授权 · 服务器变更]`：改约 20 行配置，二次打开静态归零、大 JSON 减 80%，性价比最高。
2. **前端拆包（`vite.config.ts` `manualChunks` + i18n 按域懒加载 + `ElMessageBox` 异步化）**：纯前端可控，首屏预加载从 1330 KB 砍半以上，根治首次打开卡顿。
3. **前端首跳并发 + 导航悬停预取静态 chunk + 等高骨架屏**：低风险纯前端改动，直接消除切页与首跳串行等待，体感提升最明显。
4. **推广 `pg_current_snapshot()` 严格新鲜复用至广告/FBA选项/异常/诊断**：复用销售成熟模式，零 DDL 即可让 10 人团队高频重复查询降到 300 ms 级。
5. **只读 `EXPLAIN` 摸底后申报广告/异常/单 ASIN 诊断定向索引或只读物化表** `[需单独授权 · DB DDL]`：成本最高但唯一能把 10–13 s 首次冷查打入 1–3 s 的根本手段。
