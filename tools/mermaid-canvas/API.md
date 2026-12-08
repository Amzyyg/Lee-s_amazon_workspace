# 云端画布 API

独立服务；网页登录只读，AI 使用单独的 Bearer API 密钥读写。不得把写密钥写入前端、网址参数、画布内容或聊天记录。默认不提供跨站 CORS，API 面向 AI 工具或服务端 HTTP 客户端。

## 地址与凭据

已启用入口：`http://42.194.143.38:47831`；实际部署和公网 17 项验证见 [部署回执](./deploy/RESULT.md)。

本机凭据保存在项目 `private/mermaid-canvas/cloud-access.json`：`url`、`viewerUsername`、`viewerPassword`、`apiKey`。服务器配置仅保存密码 scrypt 盐/哈希及高熵 API key 的 SHA-256，不存明文 key。

**HTTP 不加密**：密码、Cookie、API 密钥在传输时可能被截获。密钥仅供可信调用端；不建议在不可信网络上传输或存放敏感图稿。没有域名不代表必须 HTTP，但本次按用户选择暂不部署 TLS。

## 所有 AI 请求

```http
Authorization: Bearer <apiKey>
Content-Type: application/json
```

密钥具有整个画布目录的读、新建与更新权限；不是经营系统权限，不支持删除、任意路径、远程命令或 OA / Agent 接口。

## 读取目录

`GET /api/tree`

返回 `{ "entries": [...] }`，节点含 `name`、`path`、`type`（`folder` / `canvas`）；目录另含 `children`。路径以 `data/` 为根，使用 `/`。

## 读取画布

`GET /api/canvas?path=<URL编码后的相对路径>`

返回：

```json
{"path":"方法/示例.mmd","content":"flowchart TD\n A --> B\n","revision":"内容SHA256"}
```

## 新建目录

`POST /api/folders`

```json
{"parent":"","name":"新方法"}
```

`parent` 指已有目录，空字符串是根目录。成功 201，同名不覆盖，返回 409。

## 新建画布

`POST /api/canvas`

```json
{"parent":"新方法","name":"流程","content":"flowchart TD\n A[开始] --> B[下一步]\n"}
```

自动补 `.mmd` 扩展名；成功 201，返回 `path/content/revision`。不自动覆盖已有同名文件。

## 更新画布

先 GET 读取并理解原内容，然后 `PUT /api/canvas`：

```json
{"path":"新方法/流程.mmd","revision":"刚才GET得到的revision","content":"flowchart TD\n A[开始] --> B[确认后更新]\n"}
```

成功 200。版本冲突为 409：重新读取并合并用户变化，不得跳过确认或反复盲写。没有 revision 为 400。文件最大 256 KB，渲染预览限制 100,000 字符 / 500 条边。

## 网页权限

- `POST /api/login` 使用独立账号与密码，获得 8 小时 HttpOnly、SameSite=Strict Cookie。HTTP 下不启用 Secure Cookie。
- `POST /api/logout` 注销当前会话。
- `GET /api/session` 返回 `readOnly:true`，不返回任何写令牌或 API key。
- Cookie 可以读目录和画布，但 POST / PUT 写接口始终返回 403；需要合法 API key 才能修改。
- 未登录且无 API key 的内容请求返回 401；错误密钥返回 401；跨站请求返回 403；登录短时间连续失败会限流。

## 后续协作

用户最新决定是只维护本地 `data/昨日销量与利润/00-方法总览.mmd`，不再自动更新云端。本API说明保留作参考，不代表继续执行云端修改的授权。未来如用户重新明确授权云端更新，必须先读API最新内容与revision，再合并提交，不从本地旧稿强制覆盖云端修改。
