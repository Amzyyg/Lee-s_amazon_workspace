# 统一管理员登录契约与启用说明

单个管理员登录整个工作台（ERP 页面与 Agent 界面）。本文件是**接口契约与部署前提的权威位置**；实现只存在一份：源码已实现，本机启用与服务器发布与否分别标注在本轮交接，不因本文件存在而视为已启用。

## 1. 范围与边界

- 一个账号（默认用户名 `admin`，初始化时可改），无注册、无匿名初始化、无默认密码、无多用户/角色、无“记住我”。会话固定 12 小时，不滑动。
- 账号存储：`private/admin-login.json`，只有 PBKDF2 盐值与派生哈希，没有明文密码，也不依赖数据库。
- 未初始化（文件缺失、不可读或不合法）= 失败关闭：`/api/auth/session` 报 `configured:false`，登录一律 503，任何会话都无法建立。
- 传输密钥（`X-Yfn-Local-Key`）与 Agent 内部密钥不是用户登录，见第 4 节。

## 2. 浏览器公开契约（同源 `/api/auth`）

所有响应 `Cache-Control: no-store`，不返回任何密钥或哈希，不重定向（API 永远返回 JSON）。

| 方法与路径 | 结果 |
| --- | --- |
| `GET /api/auth/session` | `200 {configured:boolean, authenticated:boolean, username:string|null, expiresAt:string|null}` |
| `POST /api/auth/login` | JSON `{username,password}`；成功 `200` 同 session 形状 + `Set-Cookie`；失败 `401 {code:"invalidCredentials",message:"账号或密码错误"}`（不区分用户名或密码错误）；未初始化 `503 {code:"adminNotConfigured",message:"管理员账号尚未初始化，请在本机初始化。"}`；限流 `429 {code:"tooManyAttempts",...}` 并带 `Retry-After` 秒数 |
| `POST /api/auth/logout` | `200 {ok:true}`，服务端吊销会话并下发过期 Cookie；未登录调用同样 `200`（幂等） |
| `GET /api/auth/verify` | 网关专用：Cookie 有效 `204`，否则 `401`；不暴露管理员是否已初始化 |

Cookie：`yfn_admin_session=<64位十六进制不透明令牌>`；`Path=/; HttpOnly; SameSite=Strict; Max-Age=43200`，请求本身是 HTTPS 时加 `Secure`。本机纯 HTTP 预览是不加 `Secure` 的唯一例外（公网明文 HTTP 不可接受，见第 7 节）。`expiresAt` 是登录时刻 +12 小时的 ISO 8601 字符串。

登录请求体上限 4096 字节，必须是 `application/json`；用户名 1–64 字符、密码 1–256 字符，含控制字符或超长直接 400，不做任何派生。失败登录不记录提交的密码、不写入日志。

其他 API 在未登录时返回 `401 {"code":"loginRequired","message":"请先登录"}`（JSON，不是登录页 HTML，也不是 302）。

## 3. 登录/登出的同源规则（`AdminRequestGuard`）

`POST /api/auth/login` 与 `POST /api/auth/logout`：

1. 存在 `Sec-Fetch-Site` 时必须是 `same-origin` 或 `none`；`cross-site`、`same-site` 一律 403 `{code:"originRejected"}`。
2. 存在 `Origin` 时必须与“本请求自身的 scheme + Host 头”完全一致（大小写不敏感）：不同主机、端口、协议、`null` 或不合法值一律 403。
3. 仅在 `Origin` 缺失、且 fetch metadata 缺失或为 `same-origin`/`none` 时才接受（浏览器跨站 POST 一定会带 Origin；这条是给本机检查与网关探测用的）。

协议取请求自身（只信任来自回环代理的 `X-Forwarded-Proto`，见第 7 节），因此纯 HTTP 预览无法冒充 HTTPS 来源，反之亦然。网关在转发前会删除浏览器自带的 `X-Yfn-*`、`X-Forwarded-*`、`X-Real-IP`、`Forwarded`，所以浏览器无法用伪造头获得受信身份。

## 4. 三个凭据互不替代

| 凭据 | 证明什么 | 谁持有 | 是否等于用户登录 |
| --- | --- | --- | --- |
| `X-Yfn-Local-Key` | 调用方是本机网关进程 | Node 网关（Vite/nginx）与 .NET 进程 | 否 |
| `yfn_admin_session` Cookie | 某个自然人已登录 | 浏览器（HttpOnly，脚本不可读） | 是 |
| `X-Yfn-Service-Key` | 调用方是 Agent 内部服务 | 只存在 `private/agent/runtime.json`（Node 侧） | 否 |

.NET 侧：回环 + 传输密钥是每请求的前置条件；在此之上，`/api/*`（`/api/auth/*` 与 `/api/health` 除外）还要求活会话 Cookie，未登录即 401 JSON。

**内部服务通道**：网关在同时满足 (a) 对端是回环、(b) 无浏览器专有信号、(c) `X-Yfn-Service-Key` 与 `private/agent/runtime.json` 的 `internalKey` 完全一致 时，才把请求标成 `X-Yfn-Internal-Service: agent` 转发给 .NET，由 .NET 放行无 Cookie 的业务读取。

**(b) 的准确口径**：浏览器专有信号指 `Origin`、`Sec-Fetch-Site`、`Sec-Fetch-Dest`、`Sec-Fetch-User`，任一存在即拒绝。`Sec-Fetch-Mode` **不算**，因为 Node 原生 fetch（undici）在服务器到服务器请求上会自动加 `Sec-Fetch-Mode: cors`；本项目实测原生请求只带这一个 `sec-fetch-*` 头（`{origin:null, fetchSite:null, fetchMode:'cors'}`）。因此网关只容忍“缺失或恰为 `cors`”的 mode，其余 mode（如 `navigate`）仍拒绝，且不能靠 Agent 侧删除该头解决——undici 会在删除后重新加上。浏览器发起 fetch 一定带 `Sec-Fetch-Site`/`Sec-Fetch-Dest`，跨站还会带 `Origin`，因此这条容忍不构成浏览器旁路。

- 由网关注入，浏览器自带的同名头在注入前被删除，所以浏览器伪造该头只会得到 401；
- 只对工作台业务读取路径生效，`/api/agent/*` 与 `/api/auth/*` 明确拒绝内部旁路；
- 下游 .NET 只收到自己的传输密钥，Agent 的 `internalKey` 不会出现在转发请求、响应或日志里；
- Agent 侧由 `agent/src/internal-service-fetch.mjs` 实现：只对精确的 `http://127.0.0.1:5174` 加该头，方法只允许 GET/POST，去掉 Cookie，其他源（Agent 自身 5091、`localhost`、HTTPS、模型提供方 URL）一律抛错且不发请求。模型/探针/模型目录走各自 fetch，不包装该密钥。

## 5. 网关义务

### 本机开发（`frontend/vite.config.ts` + `frontend/server/auth-gate.ts`）

- 中间件在 Vite 代理之前运行，作用于**全部** `/api`（含 `/api/agent` 与 `/api/health`），只有 `/api/auth/session|login|logout|verify` 例外。
- 先做 Host/Origin/`Sec-Fetch-Site` 校验，再删除不可信的传输头，然后：
  - 无 Cookie 或令牌格式不合法：直接 `401 loginRequired`，不注入密钥、不转发；
  - 有 Cookie：带传输密钥调用 `GET /api/auth/verify`，只有 204 才注入 `X-Yfn-Local-Key` 并转发；超时、异常、非 204 一律按未登录处理；
  - 带 `X-Yfn-Service-Key` 的 Agent 内部调用按第 4 节判定。
- 因此“先注入密钥再判断身份”的旧行为已不存在；浏览器无法用伪造密钥头穿过网关。

### 服务器（`deploy/server-workbench/nginx.conf` 源码模板，未部署）

- 移除原 HTTP Basic（`auth_basic`/htpasswd），`/login` 与静态资源可匿名加载；数据与路由仍由 SPA 自身会话门禁控制，JS 不作为秘密保护。
- `/api/auth/` 不做 `auth_request`，Cookie/`Set-Cookie` 原样透传，附回环传输密钥。
- 其余 `/api/` 通过 `auth_request /_auth_verify` 校验会话；失败由 `@loginRequired` 返回 401 JSON（不重定向、不下发 SPA 壳）。
- `/api/agent/`（`deploy/server-workbench/nginx-agent.conf`，需单独 include）同样要求会话，流式转发到 5091，Agent 密钥来自新的私有 include。
- 浏览器可注入的 `X-Yfn-*` 头在该模板内被显式清空；只信任回环代理的 `X-Forwarded-Proto`（.NET 侧 `ForwardedHeadersOptions` 只登记 `IPAddress.Loopback`/`IPv6Loopback`，且只启用 scheme，**不**信任 `X-Forwarded-For`，因此登录限流不会被伪造 IP 绕过）。
- 转发的 `Host` 使用 `$http_host`（保留浏览器实际发送、且已被 `$host` 校验过的权威，包含非默认端口 `:18080`）。登录同源校验把 `Origin` 与 `<scheme>://<Host>` 精确比较，若用 `$host` 丢掉端口，现网 `http://42.194.143.38:18080` 的登录会被误判为跨站。
- 协议不是 `$scheme`：nginx 到 API 是明文 HTTP，即使上游已终止 TLS，`$scheme` 仍是 `http`。模板在 `http` 块声明本地常量 `map "" $yfn_request_scheme { default http; }`，以 `X-Forwarded-Proto $yfn_request_scheme` 传递；TLS 终止在上游（或本块 `listen 443 ssl`）时把该常量改为 `https`。**不接受、不转发任何客户端提供的 `X-Forwarded-Proto`**；.NET 自身也只信任回环代理的该头。公网明文 HTTP 不满足本契约。

## 6. 初始化与重置

脚本：`deploy/local/admin-login/set-admin.ps1`（仅 PowerShell，无新依赖，不自动运行、不被应用调用）。

```
powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\local\admin-login\set-admin.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\local\admin-login\set-admin.ps1 -Reset
```

- 只接受交互式控制台（重定向/自动化直接报错），两次掩码输入，不一致或不合规（12–256 字符、无控制字符、首尾无空格）即失败且不写文件。
- 派生 PBKDF2-HMAC-SHA256，600000 次迭代、16 字节随机盐、32 字节输出，Base64 存入 `private/admin-login.json`（`version/algorithm/iterations/username/salt/hash/createdAt`）；密码不出现在命令行、回显、日志或文件中。
- 已存在文件时**拒绝覆盖**，必须显式 `-Reset` 才会替换。早期存在性检查只是友好提示；真正的守卫是最后的非覆盖移动 `[IO.File]::Move`（目标已存在即失败），所以即便脚本运行期间有别的进程写出凭据，也不会被静默覆盖，临时文件在失败路径被删除。`-Reset` 是唯一允许替换的路径。
- 哈希只在 API 启动时读取一次：初始化或重置后必须重启本机 .NET API 才生效；重启会让全部现有浏览器会话失效（会话只在进程内存）。会话也可以在 `POST /api/auth/logout` 后立即失效。
- 本文件不由任何自动化创建；本轮没有创建、读写或回显任何实际凭据文件。

## 7. 会话语义与已知限制

- 令牌为 32 字节随机数的十六进制，服务端只保存其 SHA-256；比较使用固定时间比较；内存中最多 16 个会话，超出淘汰最早过期者。
- 固定 12 小时、不滑动、无“记住我”，无刷新令牌；进程重启即全部失效（部署重启 = 强制重新登录）。
- 失败限流：同一（用户名, 客户端地址）5 分钟内 5 次失败即锁定到窗口结束，成功清零；仅进程内计数、键表上限 64，不引分布式存储。客户端地址取 socket 实际地址，不接受转发头。
- 失败限流：按**客户端地址**计桶，5 分钟内 5 次失败即锁定到窗口结束，成功清零；用户名不参与分桶（单账号系统，按用户名计桶会被换名绕过），仅进程内计数、键表上限 64，不引分布式存储。客户端地址取 socket 实际地址，不读任何转发头；经回环网关的浏览器请求因此共用一个网关地址桶，这是已记录的单一共享桶。
- 无 DB、无外部服务、无邮件/找回密码、无多用户/角色/审计；不发放跨站 Cookie，不做 CORS。
- 服务器部署前提：`ngx_http_auth_request_module`；`/opt/yfn-workbench/shared/private/web/api-key.conf`（既有）与 Agent 场景下新增 `/opt/yfn-workbench/shared/private/agent/agent-key.conf`；协议由 `http` 块的本地常量 `$yfn_request_scheme` 决定并随 `X-Forwarded-Proto` 传给 API——TLS 终止在上游时必须把该常量改为 `https`（`$scheme` 不会因上游终止 TLS 变成 https），不得改为读取客户端头；不这样配置时 Cookie 不带 `Secure`、登录同源校验按 http 判定，**公网明文 HTTP 不满足本契约**。nginx 模板未在本机 `nginx -t` 校验，也未发布或改动服务器上的实际配置。

## 8. 验证状态

- 真实 HTTP（本机回环临时端口，隔离进程，无 appsettings/私有文件/数据库/模型）：`backend.tests --only admin-http` 59 项，挂载生产 `MapAdminAuthQueries` 与生产守卫 `AdminAuthPipeline`（Program.cs 用同一实现），假探针 `/api/test/probe`。覆盖：未初始化 session 安全与登录 503、缺传输密钥 401、错误口令 401 通用错误、正确登录 200 与 Cookie 属性（HttpOnly/SameSite=Strict/Path=//Max-Age=43200/无 Secure）、verify 204、带 Cookie 的受保护探针 200、无 Cookie/伪造令牌 401 loginRequired、非同源 403、跨站 403、登出后旧令牌 verify 401、内部服务标记缺传输密钥 401 且持钥可用、换名 5 次后第 6 次 429 且带 Retry-After。
- 接缝（真实本机回环 socket，生产 `createInternalServiceFetch` + 生产 `createAuthGate`，仅测试内做 URL 重映射以指向临时端口，原生 fetch 头原样送出）：`frontend` 的 `tests/auth-gate-seam.test.ts` 4 项——有效密钥经真实原生头命中业务路径 200、上游收到 `X-Yfn-Service-Key` 且下游只剩 `X-Yfn-Internal-Service: agent` 与本机传输密钥、假密钥 401 且未触达下游、`Origin`/`Sec-Fetch-Site`/`Sec-Fetch-Dest`/`Sec-Fetch-User`/非 `cors` 的 mode 全部拒绝、`/api/agent/*` 与 `/api/auth/session` 拒绝内部旁路。实测原生请求头为 `{origin:null, fetchSite:null, fetchMode:'cors'}`。
- 离线检查：`backend.tests --only admin-auth` 97 项；`frontend` 认证门禁共 27 项（含上述接缝 4 项）与 `typecheck:tests`；`agent` 的 `internal-service.test.mjs` 4 项（`npm run check` 98 项为上轮结果，本轮未复跑）。均为合成输入，无真实数据库、真实业务读取、模型调用或浏览器。
- 未验证：整个 SPA 的真实 HTTP 端到端（登录→Cookie→ERP/Agent 页面，前端由 Opus 负责）、真实浏览器 UI、nginx 模板语法与线上行为（未 `nginx -t`）、TLS 部署与 `$yfn_request_scheme=https` 的实际效果、Agent 进程在网关后的真实读取链路、生产启用。设置脚本本身未执行（需要交互式控制台且会写出真实凭据）；只验证了 PowerShell 解析与 `[IO.File]::Move` 在目标存在时拒绝覆盖。
