# YFN ERP 独立新前端 · 共享外壳 + 22 个业务入口（源码）

这是用户确认“独立新前端、逐模块迁移、核对后替代”之后新建的子工程，**不是现有系统的替代版**。完全独立于 `frontend/` 和静态设计稿，不导入其源码，不复制演示数据。旧 `frontend/`、现有总览/广告页面保持原样。
> **当前决定（用户明确否定视觉结果，2026-11-07）：本工程不用于实际使用，已放弃。** 用户判定新版观感不可接受（“太丑，放弃新版，用旧版”）；`erp-next/` 的迁移推进自此停止，**没有新的明确指示不再继续**，不切换入口、不替换旧 `frontend/`、不发布服务器。现有 `frontend/` 仍是权威的当前 UI。本轮仅停止新前端本机预览（5175，进程 PID 16240，停止前核对实际命令 `node server.mjs`），确认只保留旧前端 Vite（5174，PID 23520），并打开 `http://127.0.0.1:5174/overview`。下文各节为实现历史与离线测试记录，**不表示源码已被回滚或删除，也不表示旧应用经过本轮测试**。详见[迁移清单](../docs/frontend-design/erp-next-migration.md)。

## 当前范围

- 一个外壳（`index.html`＋`styles.css`＋`app.js`）承载 24 个导航入口：总览、广告活动，以及四组迁移页共 22 个（analytics 5、inventory 6、masterdata 4、admin 7）。
- 页面由各组入口工厂提供，外壳只负责路由、生命周期与 URL：`createAnalyticsPages/createInventoryPages/createMasterdataPages/createAdminPages(main, read)` 各返回 `{ id: { enter(), stop() } }`；masterdata 的第三个 `transport` 参数省略时使用同源 `fetch`（本组写/上传/下载端点）。
- `routes.js` 是导航与路由解析的唯一来源；`router.js` 是 DOM-free 的路由规则（见下）。
- 样式：`styles.css` 为外壳；`modules/analytics/analytics.css` 与 `modules/admin/admin.css` 由 `index.html` 直接引入；`modules/inventory/inventory.css` 与 `modules/masterdata/masterdata.css` 由各自模块自注入，不重复链接。

## 路由规则（`router.js`）

- 同一时刻只有一个页面活动：进入新页面前先 `stop()` 旧页面（取消请求、关闭对话框、清理计时器）；外壳在 `stop()` 之后清空 `#main`。
- 可选 `async canLeave()`（当前仅 goals/personnel 提供）在 `stop()` **之前** await；返回 `false` 时取消离开：不改页面、不发新请求、保留草稿，并把地址恢复为“上次接受的 URL”。
- `canLeave()` 抛错/拒绝按“未获准离开”处理（fail closed）：页面、草稿与“上次接受的 URL”全部保留，并由外壳注入的 `onLeaveBlocked` 在 `#main` 显示一条受限提示（复用同一横幅，不叠加、不只打 console）。
- 位置只在 `canLeave()` 结算**之后**才提交：等待期间地址再次变化时只进入最终目标一次，页面与 `activeUrl/accepted` 不会错位；地址回到已接受页时既不 `stop()` 也不重复 `enter()`/发请求；拒绝离开同样恢复到最终已接受锚点。
- “上次接受的 URL”包括页面自己写入的历史：`anchorHistory()` 包住 `history.pushState/replaceState`，页面写 URL 后立即成为锚点（不会恢复到过期快照）。
- 同一位置触发的 `popstate`＋`hashchange` 只启动一次；同路由但查询串变化时先中止再重新进入（保留各模块 URL 命名空间，外壳不改写查询串）。
- 空 hash 与 `#overview` 视为同一页；未知 hash 进入“页面未找到”。

## 本机预览代理（`server.mjs`＋`proxy-policy.mjs`）

- 允许清单＝**原有广告精确清单（逐条保留）**＋ `modules/{analytics,inventory,masterdata,admin}/endpoints.json` 规范化结果。四种清单形状（reads/mutations、endpoints/pathPattern、endpoints 且 path 有时是锚定正则、pathRegex/upstream）统一成“精确路径或两端锚定的正则”，方法只接受 GET/POST/PUT/PATCH/DELETE，`NONE` 备注项跳过；无通配、无任意 URL。
- 后端上游固定 `http://127.0.0.1:5080`，路径保持完整 `/api/...`（inventory 清单里“去掉 /api”的说明是错的，未采纳）。仅 `/api/agent/*` 走 `http://127.0.0.1:5091`；后端请求只带 `X-Yfn-Local-Key`，Agent 请求只带 `X-Yfn-Agent-Key`，两者不互传、不回显、不记录。Agent 密钥在首个 Agent 请求时才读 `private/agent/runtime.json`。
- 请求体按字节缓冲（`Buffer`，从不 `text()`）并保留原始 `Content-Type`（multipart 边界不变）；上限按端点：普通 JSON 1 MiB、multipart/导入 24 MiB（20 MiB 文件＋开销）、Agent 消息流 32 MiB（4×5 MiB 图片 base64）。
- 响应按字节管道转发：保留上游状态码、`Content-Type`、`Content-Disposition`、可用时的 `Content-Length`；XLSX/ZIP 不做文本转换。NDJSON（`/api/agent/sessions/{id}/messages`）逐块下发、不缓冲，客户端断开即 abort 上游；流式端点不设 30 秒上限，其余按端点有界超时（如 JEV 判断 360 s、翻译 110 s、Agent 测试 150 s、上传/导出 300 s、普通读写 30/90 s）。无自动重试。
- 读取失败时前端 `read()` 保留 `status/code/detail/context`（不展示整段可能含秘密的响应体），业务模块得以维持原有语义。
- 静态：仅 `erp-next` 内的 `.html/.css/.js` 与唯一公开 JSON 资产 `modules/admin/mcp/catalog.json`（`application/json`）；禁止穿越、反斜杠、`.mjs`/测试文件、`endpoints.json`、`package.json` 与 `private/`。

## 本机运行（本轮未启动）

`http://127.0.0.1:5175/`，启动命令 `npm.cmd --prefix .\erp-next run dev`。启动时读取 `private/backend.local.json` 的 `LocalPreview.Key`，只注入到 5080 的白名单请求；不向网页暴露。本仓库本轮未启动服务、未发真实请求、未读私有配置。

## 本轮检查（离线）

- `npm.cmd --prefix .\erp-next run check`：全部共享 JS（含新增 `router.js`、`routes.js`、`proxy-policy.mjs`）语法通过。
- `node .\erp-next\integration.test.mjs`：30 项离线集成检查通过（真实四个工厂 22 个路由 id、24 入口解析、路由生命周期与 canLeave/拒绝离开/URL 锚定/重复事件去重、canLeave 抛错的 fail-closed 与外壳提示、canLeave 等待期间二次导航只进入最终目标且页面与 URL 一致、取消回到已接受页不重复 stop/enter、代理放行与拒绝、后端/Agent 头隔离、multipart 二进制与 content-disposition、NDJSON 流式与断开 abort、无重试、静态资产白名单）。用注入的 fetch 与伪请求/响应流，不启动服务、不发网络请求、不读私有配置。
- 各组自身的检查由各组在其任务中运行并报告（analytics 40 项合成断言；inventory 6 路由流程；masterdata 合成挂载与离开门禁，含 canLeave 与三处数组控件挂载缺陷修正；admin 契约＋DOM，含 MCP 实际发布目录与知识维护/引用），本轮不重复运行，也不把它们当作父代理已验收。

## 未完成 / 切换门槛

源码接线完成不等于可用：24 个导航入口（总览、广告＋22 组页）源码已接线，但真实接口读写、错误路径、写入/上传/导出/付费与流式运行、视觉与功能等价验收均未由本轮执行。**已修复（取代上文“已知未解决：`modules/masterdata/goals.js` 约第 650 行把日期输入的子元素数组当 `el()` 文本参数、日期控件不挂载”的记录；本地源码＋离线检查，未做浏览器或真实接口验证）**：目标看板的自定义区间改为先建 `md-inline` 容器、`append` 两个 `type=date` 输入后再 `field()`；`modules/masterdata/masterdata.test.mjs` 增加该行挂载（两个日期控件及初值）、仅改日期不发请求、有效区间请求带 from/to、反向区间本地报错的检查。analytics 钻取深链、Top100 对比、分组关键词多页导出＋配对控件，admin 的 MCP 实际发布目录与知识维护/引用，masterdata 的 canLeave 与三处数组控件挂载缺陷，按各组自报已修复并以各自合成套件通过，但均为组级离线检查，不是父代理验收。22 个页面入口是“已接入共享外壳”，不是“已验收的功能等价页面”。**不切换入口、不替换旧 frontend、不发布服务器。** 详见[迁移清单](../docs/frontend-design/erp-next-migration.md)。
