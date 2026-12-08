# 独立 Mermaid 云端画布 · 部署回执

## 当前结果

- 已部署并启动：**http://42.194.143.38:47831/**。
- 2026-11-11T05:14:28Z，公网 17 项访问与权限检查通过；当前 6 张画布，验证期间讨论正文及 revision 未改变。
- 网页需要独立账号登录，只读查看；AI 使用独立 Bearer key 读取、新建目录／画布及按 revision 更新内容。
- 无部署阻塞。按用户选择暂用 HTTP，密码、Cookie、API key 传输未加密，是已说明且保留的安全限制。

## 隔离与位置

| 项目 | 实际值 |
| --- | --- |
| 服务器 | 广州云 `42.194.143.38` |
| 独立根 | `/opt/mermaid-canvas` |
| 当前版本 | `canvas-20261111T034857Z-entryfix` |
| 运行账号／服务 | `mermaid-canvas` / `mermaid-canvas.service` |
| 监听 | `0.0.0.0:47831` |
| 数据 | `/opt/mermaid-canvas/data/**/*.mmd` |
| 哈希配置 | `/opt/mermaid-canvas/private/cloud.json`，root:mermaid-canvas，0640 |
| Node | 只读复用 `/opt/yfn-node/node-v24.22.2-linux-x64/bin/node`，没有升级或更改原运行时 |
| 系统限制 | 专用非登录账号，ProtectSystem=strict，写权限限 data，MemoryMax=256MiB |

没有修改、重启或接入 OA、原工作台、Agent、数据库、Nginx。启动后的既有服务身份与本次安装前基线一致：API PID 2901892、Web PID 1766735、Agent PID 2901948（仅是当时回执，未来操作须重新检查，不凭历史 PID）。

本地 `127.0.0.1:47831` 的原独立工具保留；本轮没有重启它。后续云端讨论以 API 读取的最新内容为准，不能用本地旧稿覆盖云端。

## 凭据和 API

本机项目 `private/mermaid-canvas/cloud-access.json` 保存 `url`、`viewerUsername`、`viewerPassword`、`apiKey`，只允许本机当前用户与 SYSTEM 访问。没有在聊天、公开文件、画布或网页返回明文凭据。

服务器仅持密码 scrypt 盐／哈希和随机 API key 的 SHA-256。网页会话不会获得写 key。Cookie 为 HttpOnly、SameSite=Strict、8 小时，登录失败限流；HTTP 下没有 Secure Cookie。

接口和调用约定见 [API.md](../API.md)。API 仅限画布文件，不提供删除、系统命令、业务查询或跨站浏览器 CORS。

## 实际验证

### 本地

- 原有 6 组服务端回归与新增 4 组云端权限检查一次通过。
- 定点修复后新增 1 项 current 目录软链接启动测试通过。
- 临时云端模式实例使用独立缓存目录和测试账号，浏览器实际登录后：无新建／编辑入口，`readOnly:true`、无 token，伪造 Cookie 写请求为 403；图形正常显示，已截图查看。
- 临时实例已核对命令行后关闭；未关闭本地正式工具。

### 服务器及公网

- 内部 health 返回 `cloud-readonly`，服务 active/running、无重启循环。
- 公网检查通过：health 200；匿名首页 302→login；登录页 200；匿名读 401；坏 key 401；账号登录／会话／读取 200；Cookie 新建与保存 403；API key 读与原样 PUT 200；旧 revision PUT 409；读取确认正文不变；退出 200、退出后读 401。
- 公网只执行了**相同内容 PUT**以验证写路径，没有新增测试画布或改动方法内容；真实增改内容行为已在隔离本地测试验证。
- 生产登录页已在内置浏览器打开。生产账号的登录后像素画面未重复检查；同一前端的只读登录后截图来自本地云端模式实例，不混称生产截图。

## 分步命令及已解决问题

每个服务器阶段先提供本地 TXT，执行后核对回执：

1. [01-inspect.txt](./01-inspect.txt)：只读检查主机、Node、端口、基线。
2. [02-upload.txt](./02-upload.txt)：上传公开包，SHA-256 验证。
3. [03-install.txt](./03-install.txt)：白名单逐文件校验，创建独立根／专用账号，初始复制 6 张画布，不启动。
4. [04-configure.txt](./04-configure.txt)：SSH stdin 传输哈希配置；不上传明文密码和 API key。
5. [05-start.txt](./05-start.txt)：首次启用服务；软链接入口判断导致程序正常退出，未持续运行。
6. [05a-check-start.txt](./05a-check-start.txt)：只读核对，确认配置／运行时权限正常，定位入口问题。
7. [06-entry-fix.txt](./06-entry-fix.txt)：新建修复版本，只换 `server.mjs` 并更新版本清单；旧版本、数据与配置保持。
8. [07-start-fixed.txt](./07-start-fixed.txt)：只启动修复后的 Mermaid 服务，健康正常，既有服务 PID 保持。
9. [08-public-check.txt](./08-public-check.txt)：首次公网超时，尚未发送凭据；[09-network-check.txt](./09-network-check.txt) 与 [09b-firewall-chain.txt](./09b-firewall-chain.txt) 确认本机未拦截新端口。用户在腾讯云控制台放行 TCP 47831 后，重跑该公网检查通过，无重新部署。

另外：Windows tar 列表输出为本地中文编码，打包校验改为严格匹配 UTF-8 / GB18030 解码后的完整白名单，不跳过中文名。Windows ACL 收紧时文件未获得显式读取权限，配置阶段在本机读取失败、SSH 尚未执行；补齐两个私有文件的用户／SYSTEM 显式权限后成功，没有重置凭据。

公开基础包：302 文件、8,287,264 字节，SHA-256 `d13a08ee5d76dc200227e17addab4d3adbf0c45ebdd5a4954927f6aada91e460`。排除了私有目录、测试、源码映射和非必需依赖，只打包程序、Mermaid 浏览器资源及初始图稿。

入口修复后 `server.mjs` SHA-256：`2d69728e7b8075cd2946d2f04ba4d9db0040ab7a709cdb28ce38abf437701202`。旧版保留在 `releases/canvas-20261111T034857Z`，它有已知启动缺陷，不作为可运行回退版本。

## 后续维护边界

- 内容修改走 API，先读 revision，冲突则重新读取并合并，不盲写。
- 云端 `data/` 与 `private/` 独立于 release；后续程序更新不得重复初始化或覆盖它们。
- 更换登录密码或 API key 需明确轮换配置，不在发布时自动生成替代值。
- 若需停用，只操作 `mermaid-canvas.service`，保留数据；后续服务操作仍按项目规则先提供 TXT，不执行本文的历史阶段作为重装脚本。
