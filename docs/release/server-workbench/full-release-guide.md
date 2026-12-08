整套工作台 + Agent + 应用配置发布：操作指南（源码模板，尚未在本机或服务器执行）

## 1. 目标与边界

- 目标主机：广州既有服务器 `42.194.143.38:22`，系统用户 `ubuntu`，应用根 `/opt/yfn-workbench`。
- 发布内容：工作台 API、前端静态文件、Agent 进程/依赖/应用配置、管理员登录哈希、Nginx 公网 18080 与回环内部通道 5174。
- 停止旧应用服务：`yfn-workbench-api.service`、`yfn-workbench-web.service` 由激活步骤受控停止并用新配置启动；公网入口仍是同一个 18080，不另起第二个公网 Web 服务。
- 保留：Postgres/青龙/Redis 容器、既有 `shared/private/api/backend.local.json`、`ai-models.json`、`translation-sync.json`、既有 `shared/private/web/api-key.conf`、旧 release 目录、旧 Nginx/unit 备份。
- 不做：数据库迁移、采集、模型调用、真实业务写入、TLS、证书、域名变更、公网用户口令登录测试。
- 当前公网仍是明文 `http://42.194.143.38:18080`。**不得**把本发布描述为安全的互联网部署；浏览器 `localStorage` 中的前端本地数据不会迁移。

## 2. 前置条件

- 本地项目根已配置 `private/new-server/ssh.local.json`、`private/new-server/known_hosts`（严格主机身份，沿用 `run.cjs`）。
- 本地存在且由用户维护：
  - `private/admin-login.json`（只有 PBKDF2 盐/哈希，无明文密码）
  - `private/agent/runtime.json`、`private/agent/models.json` 及可选的 `knowledge.json`、`memories.json`、`skills.json`、`roles.json`、`mcp-connections.json`、`settings.json`、`sessions/<uuid>.json`
- 服务器已有 `/opt/yfn-node/current/bin/node`、`/opt/yfn-workbench/runtime/dotnet`、Nginx 与 `ngx_http_auth_request_module`。
- API 发布目录（parent 提供）必须含 `Yfn.Workbench.Api.dll`、`.deps.json`、`.runtimeconfig.json`；前端发布目录必须含 `index.html`。
- Agent 依赖在服务器安装：`npm ci --omit=dev --ignore-scripts --no-audit --no-fund`，只使用 release 内已锁定的 `package-lock.json`，不复制 Windows `node_modules`。

## 3. 阶段与回执

所有回执在 `tmp/full-release-20261109/`，脚本不覆盖未知回执；上传可对同摘要重试，配置/激活/验证失败可在状态未变时重试。

| 阶段 | 本地命令（项目根） | 回执 |
| --- | --- | --- |
| 01 预检 | `node .\deploy\server-workbench\full-release.cjs preflight` | `01-preflight.json` |
| 02 准备 | `node .\deploy\server-workbench\full-release.cjs prepare "<API发布目录>" ".\frontend\dist"` | `02-prepared.json`、`source-baseline.json` |
| 03 上传 | `node .\deploy\server-workbench\full-release.cjs upload` | `03-upload-public.json`、`04-upload-private.json` |
| 04 配置 | `node .\deploy\server-workbench\full-release.cjs configure` | `05-configured.json` |
| 05 激活 | `node .\deploy\server-workbench\full-release.cjs activate` | `06-activated.json` |
| 06 验证 | `node .\deploy\server-workbench\full-release.cjs verify` | `07-verified.json` |
| 07 公网检查 | `node .\deploy\server-workbench\full-release.cjs public` | `08-public.json` |

每次只执行一个阶段；先核对上一阶段 `ok:true` 再继续。上传、配置、激活、验证均由 `run.cjs` 的严格 SSH 传输执行，秘密只走 stdin/远端私有文件，不出现在命令行、回执或日志。

## 4. 配置携带白名单

公开包：`backend/`、`frontend/`、`agent/src/**/*.mjs`、`agent/package.json`、`agent/package-lock.json`、`agent/.npmrc`、`deploy/nginx-full.conf`、`deploy/yfn-workbench-agent.service`。不含 `private/`、测试、旧依赖、PDB/EXE、源码工程文件。

私有配置包（单独 `0600`，只经 stdin 上传到 `incoming/*-private.tar.gz`）：

- `admin-login.json`：仅写入 `shared/private/api/admin-login.json`；远端已存在且字节不同则中止，不覆盖。
- `agent/runtime.json`：只改写 `allowedOrigins` 为 `["http://42.194.143.38:18080"]`；`port` 必须仍为 5091，`internalKey`、模型/设置/来源 URL/版本/历史原样保留。
- `agent/models.json`（必需）、`knowledge.json`、`memories.json`、`skills.json`、`roles.json`、`mcp-connections.json`、可选 `settings.json`。
- `agent/sessions/<uuid>.json`：当前图片按代码内联在会话 JSON 中，没有独立图片目录。

私有配置的落盘位置（**不在 `tmp/` 内**）：

- 暂存树：`private/deployment/full-release-20261109/stage/`，目录 `0700`、文件 `0600`，只在 `prepare` 期间存在。
- 传输用私有包：`private/deployment/full-release-20261109/private-config.tar.gz`，`0600`，保留到 parent 确认发布后再自行清理。
- `tmp/full-release-20261109/` 只含公开产物、公开回执与私有文件的**名称/数量/哈希**，不含任何私有值。
- `prepare` 失败时暂存树由 `finally` 删除；已生成的私有包保留以便排查/重传，需 parent 手动清理。
服务器既有 `backend.local.json`、`ai-models.json`、`translation-sync.json` 不写入；其内容摘要作为发布前后保全指纹。远端若出现非预期的 Agent 配置（文件列表不同或内容不同），配置阶段中止而不是覆盖。

旧版本 `deploy/translation-sync-local.cjs` 在服务器从旧 release 复制到新 release，不上传本地替代品。

## 5. Nginx 与内部通道

- 公网 `0.0.0.0:18080`：cookie 会话门禁；`/login` 与静态壳公开；`/api/auth/` 免 `auth_request`；其他 `/api/` 走 `/_auth_verify`；`/api/agent/` 指向 `127.0.0.1:5091`，无缓冲流式、16m 请求体上限，并清空浏览器自带的 `X-Yfn-*` 后由私有 include 注入 Agent key。
- 回环内部通道 `127.0.0.1:5174`：只允许带精确 `X-Yfn-Service-Key` 的 GET/POST；`/api/auth/` 与 `/api/agent/` 一律 404；清空 Cookie、Origin、`X-Forwarded-*`、Authorization 和调用方密钥，注入 `X-Yfn-Internal-Service: agent` 与既有 API 传输密钥。公网 18080 从不启用该内部旁路。
- 私有的 `shared/private/agent/internal-gate.conf`（nginx map，含 Agent runtime internalKey）与 `agent-key.conf` 由服务器端配置阶段生成，`0600 root`，不在公开包或公开模板中。
- 候选配置先写 `/opt/yfn-workbench/nginx-full-candidate.conf` 并执行 `nginx -t`；激活时才替换 `/opt/yfn-workbench/nginx.conf`。

### 5a. 候选渲染适配：`map_hash_bucket_size`

首次真实 `configure` 在 `nginx -t` 阶段失败：`could not build map_hash, you should increase map_hash_bucket_size:64`。原因是私有 `internal-gate.conf` 的 map 键为 64 位十六进制 internalKey 加长变量名，超过 nginx 默认 bucket 上限 64。

处理方式（只改渲染出的候选取文本，**不修改已打包的公开模板**）：

- `full-release.py` 的 `render_candidate_nginx()` 在 http 块内注入 `map_hash_bucket_size 256;`，注入点由唯一精确标记 `\nhttp {\n    include /etc/nginx/mime.types;\n` 保护；标记数量不为 1 直接中止（`NGINX_HTTP_BLOCK_MARKER_UNEXPECTED`）。
- 若模板本身已含恰好一条正确的 `map_hash_bucket_size 256;`，则原样使用（`mode=existing`），不重复注入；含其它值则中止。
- 注入前后都按 release 的 `release-manifest.json` 复核 `deploy/nginx-full.conf` 的字节数与 SHA256，确认公开产物未被改写（`NGINX_TEMPLATE_MODIFIED` / `NGINX_TEMPLATE_MODIFIED_AFTER_RENDER`）。打包归档、私有包与上传内容均未重新生成。
- `05-configured.json` 记录 `nginxRendered`（`mode`/`directive`/`templateSha256`/`candidateSha256`/`packagedTemplateUnchanged`）；`/opt/yfn-workbench/configured-full.json` 同时记录 `nginxCandidateSha256`。
- `activate` 复核候选文件摘要等于 `nginxCandidateSha256` 且确实含 `map_hash_bucket_size 256;`（`NGINX_CANDIDATE_CHANGED` / `NGINX_MAP_BUCKET_MISSING`），保证被安装的就是通过 `nginx -t` 的那份文本。

### 5b. 失败后重跑 `configure`

- 公开包安装幂等：release 目录已存在时只按 `release-manifest.json` 的归档清单（数量 + 每个归档文件大小/SHA256）复核，不扫描目录内容，因此后续产生的 `agent/node_modules`、`private` 软链、`deploy/translation-sync-local.cjs` 不会造成误报。
- 私有配置幂等：`admin-login.json` 与 `agent/` 若已存在且内容完全一致，判定为 `existing-identical` 并只复核权限/属主，不重写、不合并。
- 备份幂等：`backup_config()` 改为“首次即备份”，重跑不会用已安装的候选配置覆盖发布前备份。
- 重跑 `configure` 会重新生成候选取文本与候选 unit、重新 `nginx -t`、再做一次有界 `npm ci`（上次未走到该步骤）。

## 6. 激活与回滚

激活顺序：停止旧 web → 停止旧 api → 原子切换 `current` → 安装新 Nginx 配置与 Agent unit → `daemon-reload` → 启用 Agent unit → 启动 API（健康检查）→ 启动 Agent（127.0.0.1:5091 健康检查）→ 启动 web（18080 `/api/auth/session` 返回 configured=true）。

失败时：停止新 web/Agent/api，恢复 `current`、`nginx.conf` 与三个 unit 的备份，`daemon-reload`，重启旧 API/web，回执 `ok:false` 并标记回滚结果。备份目录：`/opt/yfn-workbench/shared/backups/<releaseId>/`。旧 release 和旧配置不删除；数据容器不重启。

Agent 回滚细节：`preflight` 记录激活前 `systemctl is-enabled yfn-workbench-agent.service` 状态（`01-preflight.json` 的 `agentEnabled`）。激活前该 unit 必须未启用；回滚时若它原本不存在，先 `systemctl disable`（此时新 unit 文件仍在，能移除 wants 链接）再删除 unit 文件，最后复核 `is-enabled` 属于 `disabled/not-found/masked`，避免留下指向已删除 unit 的悬空开机链接。回执额外字段 `rollbackAgentDisabled`。

## 6a. 构建新鲜度判定

`prepare` 以构建产物时间为基线，逐个比较源码文件，但有一处**显式单点豁免**：`frontend/vite.config.ts` 只挂载本机 Vite dev/preview 的 auth-gate 插件，不参与 `vite build` 产物，因此不参与“产物早于源码”判定；它仍记录在 `source-baseline.json` 中用于篡改检测。其他所有构建输入（`frontend/src`、`frontend/public`、`package.json`、`package-lock.json`、`index.html`、`tsconfig.json`、全部后端源码）照常判定。豁免原因写入 `02-prepared.json` 的 `buildFreshness` 字段；这不是整体放宽，也没有触发任何重新构建。

## 7. 验证范围与未验证项

已验证目标（`verify` 阶段，有界、无付费）：

- current/旧 release、既有私有配置摘要、数据容器 `StartedAt` 未变；API/Agent/web 服务与进程路径正确。
- 公网匿名：首页与 `/login` 为当前 `index.html`，入口资源哈希一致；`/api/auth/session` 返回 200 且 `configured:true/authenticated:false`；ERP/Agent API 匿名 401；`/private`、`/backend`、`/deploy` 404；带 Agent/服务密钥的绕过尝试仍 401。
- 回环内部通道：正确 key 访问 `/api/health`、`/api/modules` 200；错误 key 401；`/api/auth/`、`/api/agent/` 404。
- Agent：直接 key 健康 200；4 个只读分析方法目录；会话 `usage` 可读（有携带会话时）；错误 Origin 403；缺 key 401。
- 服务监听：5080/5091/5174 仅回环，18080 公网；私钥 include 与 Agent 配置/管理员文件权限正确。

未验证、不得声称：TLS/HTTPS、公网真实用户口令登录、真实模型调用、真实业务查询、浏览器视觉/交互、浏览器 `localStorage` 迁移、所有 SPA 路由的浏览器端到端。

## 8. 已知限制

- 当前 `allowedOrigins` 只允许现有 HTTP 入口 `http://42.194.143.38:18080`。以后启用 HTTPS 时必须同时修改 runtime `allowedOrigins`、Nginx `$yfn_request_scheme`/监听与源模板，不能仅靠请求头。
- 公网明文 HTTP 下的会话 Cookie 不带 `Secure`，密码与会话在链路上不加密；在启用 TLS 前不构成安全的互联网部署。
- 远端 Agent 若已存在任何非本发布预期的配置/会话文件，配置阶段会中止，需要人工核对后再决定。
