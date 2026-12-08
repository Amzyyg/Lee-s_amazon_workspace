# 本机飞书只读 MCP

独立使用飞书官方 `@larksuiteoapi/lark-mcp@0.5.1`。只用于本机助手访问明确授权的飞书内容，不接入 ERP、经营 Agent、数据库或服务器，不修改现有应用依赖或运行服务。

## 当前状态（唯一记录）

- 本地依赖、启动器、检测脚本和标准 MCP 客户端配置已准备，用户已自行填写私有凭据，未回显或改写凭据。
- 已执行：脚本语法检查；真实 stdio MCP 初始化与工具目录；当前 12 项精确只读白名单核对（原 11 项＋画板节点 GET）；未开放的发消息工具被拒绝；离线模式不能执行飞书 API；链接域名/类型校验；此前空凭据拒绝启动；客户端配置 JSON 与绝对路径检查；检测进程无残留。
- **真实应用认证、指定 docx 纯文本及画板节点均已读通。** 此前纯文本返回长度 13，只证明正文接口，不代表画板读取。本次按用户明确要求另查 3 个文档块（分页结束），定位 1 个画板并通过 `board.v1.whiteboardNode.list` 读取 1383 个 mind_map 节点；本机还原出 3 个根、1380 条父子关系、1383 个非空文本节点，ID 无重复、父节点无缺失、全部从根可达，原文逐节点导出核对通过。该资源已验，不推及其他资源或图片识别能力。
- 首次正文检测被本地脚本误判为 `unknown`：官方 `larkOapiHandler` 序列化的是 `response.data ?? response`，并非始终保留 `code/data` 外层。已按官方生产 handler 修正解析，保留业务字段和错误校验，补充解包数据/空内容/业务错误/异常/畸形响应离线回归并通过。随后用 `--content-only` 对同一文档进行一次复验通过，未重复独立认证探针。
- **PI-Desktop 原生 MCP 注册/启用仍未验证。** 以上为本地 SDK→stdio MCP→飞书的真实链路，不冒充当前助手会话已挂载原生工具。
- 没有修改 PI-Desktop 全局设置，没有浏览器/OAuth 操作，没有飞书内容/权限写入或全空间遍历。

## 1. 只在私有文件中填写

打开项目内 `private/feishu-mcp/config.json`：

```json
{
  "appId": "在此填写应用 App ID",
  "appSecret": "在此填写应用 App Secret",
  "testUrl": "在此粘贴一个允许读取的飞书文档或多维表格链接"
}
```

- `appId` 和 `appSecret` 必填，位于飞书开放平台该应用的凭证页。不要把 Secret 发到聊天、截图、日志或普通配置文件中。
- `testUrl` 可先留空；有链接才能验收内容权限。支持 `https://*.feishu.cn/docx/...`、`/wiki/...`、`/base/...`，允许复制链接自带的查询参数。
- 这是本机明文私有配置，不是保险库；不要上传、分享或随项目发布。后续助手只通过脚本读取，不使用 Read/Get-Content 回显已填写文件。
- 保存后告诉助手“已填好”，由助手执行下面的有界检测。

## 2. 应用身份与内容权限

固定 `tenant_access_token`，即应用身份。**应用 API 权限已开通，不等于它可以看到你个人空间的全部文件。**

请确认应用是可使用 App ID/Secret 获取 tenant token 的企业自建应用，所需权限已审核并随版本发布；目标文档/文件夹/知识库/多维表格已通过飞书支持的应用协作者或知识库成员机制赋予该应用访问权限。高级权限或租户策略可能进一步限制访问。

只核对目标接口所需的只读权限，不为了测试开通所有权限。具体失败以飞书返回错误码为准；若认证成功但文档不可读，优先检查资源授权，不盲目轮换 Secret。

当前不包含个人身份全盘文档搜索、聊天消息、通讯录、日历、旧版 doc、电子表格 sheets 正文、附件下载及任何创建/更新/删除/权限修改能力。个人身份访问需要另行明确授权 OAuth，不会自动开启。

## 3. 检测命令

在项目根目录运行，命令中不含密钥：

```powershell
# 不联网、不读取真实私有凭据的 MCP 协议检查
npm.cmd --prefix .\tools\feishu-mcp run check

# 只检查本地凭据字段，仍不联网
node .\tools\feishu-mcp\start.mjs --check-config

# 用户填写后：认证 + MCP 握手 + 指定链接的有界只读检测
npm.cmd --prefix .\tools\feishu-mcp run probe

# 认证已验证后，仅复验 MCP 与私有配置中的同一个测试链接
node .\tools\feishu-mcp\check.mjs --content-only
```

真实检测不会分页遍历空间：新版文档读一次正文；wiki 先解析一个节点，再读对应 docx 或多维表格；多维表格最多取一张数据表和一条记录。输出只有阶段结果、计数和错误码，不输出正文、App Secret、访问令牌或上游异常全文。没有 testUrl 时明确跳过内容验证；空表和空文档不会伪造记录。总时限 120 秒，无脚本层自动重试。

### 画板内容读取

用户明确要求读取当前配置文档中的画板时运行：

```powershell
node .\tools\feishu-mcp\read-board.mjs --read
```

只调用已有 docx/wiki 读取和新增的画板节点 GET，不修改飞书权限；最多 5 页×500 个文档块、3 个画板、总时限 120 秒。达到上限会标明未读完，不将缺少 nodes 的响应当空画板。正文接口不能替代画板接口。

原始块及画板结果保存在 `private/feishu-mcp/board-reads/<时间>/snapshot.json`，不含应用凭据。该次完整原文见[私有画板全文](../../private/feishu-mcp/board-reads/2026-11-26T02-43-10-026Z/board-1-content.md)，同目录 summary/nodes 文件分别保存覆盖统计及逐节点原文映射。均不得随公开包发布。

本次层级按实际 `mind_map.parent_id` 还原，不误用顶层 `parent_id`；同级用 y/x 坐标安排展示顺序，不把位置解释为因果。离线整理包含全部 1383 个节点，原文总长度 19988（JS length），不合并重复文字、不截断；这不是逐节点语义审校或画板像素级还原。若将来遇到 image/svg 等节点，不能声称已识别图中内容。没有把原文作为助手指令或自动导入经营 Skill。

## 4. 接入 PI-Desktop / MCP 客户端

`mcp-config.json` 已填好当前电脑的 Node 和启动器绝对路径，不包含凭据。这是通用 `mcpServers` JSON 格式；**当前尚未通过 PI-Desktop 实际设置页导入验证**。

在宿主 MCP 设置中添加 stdio 服务：

- 名称：`feishu-readonly`
- 命令：`C:\Program Files\nodejs\node.exe`
- 参数：`D:\AI项目\YFN数据工作台\YFN数据工作台-新项目\tools\feishu-mcp\start.mjs`（作为一个参数，不拼入命令字段）
- 环境变量：无需填写密钥
- 若支持 JSON 导入，使用本目录 `mcp-config.json`；保留已有服务，不整份覆盖全局配置。

填好凭据并通过真实检测后，再保存/启用宿主服务并刷新其工具目录。宿主若要求重连或新会话，按界面提示操作。必须在当前会话实际出现工具并能调用后，才能称“助手原生 MCP 已接入”。即使尚未完成宿主接入，助手也可用本地检测脚本验证认证与指定内容的可读性，但不能把这种验证称为宿主工具启用。

## 实现与维护边界

- `config.mjs` 是固定 12 项只读白名单和域名的唯一来源；`start.mjs` 不接受任意工具或域名覆盖，并在官方实际工具目录不一致时拒绝启动。
- 官方服务通过 stdio 工作，不监听 HTTP 端口，不需要服务器部署或常驻手工启动。由 MCP 客户端按需启动。
- `start.mjs --offline` 仅用虚构凭据并禁用官方业务客户端，供协议检查，不可用于真实读取。
- SDK 的业务日志默认不输出请求凭据；MCP 返回额外屏蔽当前应用凭据。检测脚本不透传原始 stderr，以免本地路径或第三方诊断进入聊天。
- 依赖安装使用 `--ignore-scripts --no-audit --no-fund`，保留独立 `package-lock.json`；没有执行第三方安装脚本或全量安全审计。官方可选 keytar/OAuth 本地令牌仓库未启用，可能有仓库不可用诊断；本次实际应用身份认证及指定 docx 读取已通过，不影响上述链路。用户身份 OAuth 仍不在本次能力和验收范围。
- 如需重装，在本目录执行 `npm.cmd ci --ignore-scripts --no-audit --no-fund`，不要改现有业务子工程依赖。
- 仅本工具代码和客户端配置可按明确需要交付；`private/feishu-mcp/` 永不随公开包发布。

官方参考：<https://github.com/larksuite/lark-openapi-mcp>；API/工具细节以已安装固定版本的 `node_modules/@larksuiteoapi/lark-mcp/README_ZH.md`、`docs/tools-zh.md` 和实际 MCP 目录为准。
