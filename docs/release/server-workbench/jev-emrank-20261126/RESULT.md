# JEV Emrank 模型识别修复与云端增量发布（2026-11-26）

## 结果

- 用户明确授权修复并上传更新云端；**18:37:53 +08 启用 `jev-emrank-20261126T103616Z`，18:38 只读核验通过**。
- 原范围 market `52` / campaign `183292351245876` / ASIN `B0DHN79DMW` / `2026-11-12…2026-11-25`：JEV options 从 `available=false / models=[]` 变为 `available=true / models=1 / unsupported=[]`。
- 唯一默认候选仍是云端既有 `mc_59cdf6da3f8b` / `Emrank` / `commandcode/jev-1.14.0` / `https://emrank.tech/v1/decisions`。Key、配置文件字节、基址、模型名、启用和顺序不变；没有新建配置或恢复官方配置。
- 只重启业务 API（2122811→807262）；Web 559403、Agent 401804 的 PID/启动时间以及 PostgreSQL/青龙/Redis三容器身份/启动时间保持。本机服务未操作。

## 原因与修复

- 云端确有一条启用的 Emrank 配置；原 `JevEndpoints.Resolve` 写死 `typesafe/jev-` 前缀，误过滤 `commandcode/jev-1.14.0`。options 又把所有启用但不合格的配置统一标成 `notEmrankRelay`，前端再提示添加凭证。
- 精确 Emrank HTTPS 主机/路径、官方判断禁用、原凭证签发方隔离保持；增加 `commandcode/jev-*` 命名支持，模型名原样发送，不自动改名或换源。
- options 分别保留 `disabled`、`unsupportedJevModel`、`unsupportedJevEndpoint`，不再把 Emrank 的模型不匹配说成“非 Emrank”。无可用候选时区分空配置与已有但不可用，提示检查现有项，避免重复添加。
- 本地中英提示同步；当前云端仅包含中文，线上只精确替换两条中文文案。其他界面保留当前云端实现，不引入本地未发布界面。

## 已执行验证

| 层 | 结果 |
|---|---|
| 后端源码基线 | 与上一云端 purchase-api 的113项源码基线比较，只有两个授权 JEV 生产文件变化，没有其他后端功能混入 |
| Release 构建 | 隔离 .NET 10 构建，0警告0错误；测试程序未入发布包 |
| 后端专项 | JEV 79项；feedback 105项，均离线通过；含 commandcode 选中、保留原名、真实生产 Choice 传输搭配假供应商、官方/其他主机拒绝 |
| 前端专项 | JEV 25/25，`typecheck`、`typecheck:tests` 退出0 |
| 前端线上定点更新 | 159个基线文件逐一核对；中文2个字面量精确替换；67个模块仅改资源引用、反向还原校验通过；68个生成JS语法检查通过，旧资源URL保留；未整包重建或上传其他本地UI |
| 包 | API19 + 前端69，另manifest共89成员；8481783字节，SHA256 `bd2e68d60bff4a0c57539302a52eec12d48333acbf47cd37f6b2ee40f807dcbf`；tar成员清单/独立解包摘要/本地与服务端秘密值扫描通过，private与测试上传0 |
| 安装/启用 | 独立candidate共333个公开文件精确核对；API无活动连接后切换并仅重启API；新PID与实际cwd核对，启动健康通过，未触发回退 |
| 云端真实只读 | 原范围options正确；设置元数据/模型文件及保护配置摘要保持；正式Host首页/新入口JS/新语言JS字节一致；匿名网关与直连设置401 |
| 真实响应前端接缝 | 同一份06回执经生产 `fetchJevOptions` 离线解析通过：唯一原model/默认选中/unsupported0，额外网络0 |

**本轮 JEV 推理请求0、采集派发0、模型配置写入0、数据库写入/迁移0。** Emrank模型目录是元数据读取：`GET /v1/models`返回200/9条，未列出JEV；不能据此断言专用Choice模型存在或不可用，更不能把本轮当作真实生成验证。

## 过程纠正（保留失败证据，不重放成功写入）

- `01-preflight.json` 为失败：临时 Python 过滤正则在 String.raw 中重复转义，未匹配模型；修正后独立 `01b` 读取目录与真实options，没有推理。两次均仅目录元数据请求，不是两次模型判断。
- `feedback` 首次从会话scratch运行，无法向上找到项目 migrations，0034断言失败；原构建复制到项目内独立检查目录再执行，105项通过，没有改迁移或放宽断言。前端新增用例首次请求参数形状错误，按生产接口修正后25项通过。
- `02-snapshot.json` 在任何上传前因 Agent 私有资料摘要变化而拒绝。原预检119文件，02b时118文件；原因未诊断，不归因部署。因本次不更新Agent，保护收敛为模型/认证/服务/容器严格校验，不冻结或恢复其业务资料。02b与06的Agent资料均118文件且摘要相同；Agent私有资料写入0。
- 本地首次打包在字面量校验处停止：当前云端使用模板字面量且仅中文，不是预期双引号/中英同包。按实际快照精确处理后打包成功；失败时尚未上传，没有覆盖原语言模块。

## 发布/回退与证据

- 当前：`/opt/yfn-workbench/releases/jev-emrank-20261126T103616Z`；此前 `/opt/yfn-workbench/releases/workflow-20261126T021323Z` 保留。Agent继续运行其原目录，不为对齐current重启Agent。
- private继续指向 `/opt/yfn-workbench/shared/private/api`，没有上传或恢复本机private。
- 后续若需回退，应先核对新鲜服务/当前版本及空闲API，只回退代码并重启API；不重放本批次、不恢复旧私有数据。
- 分步TXT：本目录01、01b、02、02b、03…06；每次远端执行前已提供TXT且核对上步回执。
- 脱敏回执：[01b基线](../../../../artifacts/2026-12/jev-emrank-20261126/01b-preflight.json)、[02b公开快照](../../../../artifacts/2026-12/jev-emrank-20261126/02b-snapshot.json)、[上传](../../../../artifacts/2026-12/jev-emrank-20261126/03-upload.json)、[安装](../../../../artifacts/2026-12/jev-emrank-20261126/04-install.json)、[启用](../../../../artifacts/2026-12/jev-emrank-20261126/05-activate.json)、[实际只读核验](../../../../artifacts/2026-12/jev-emrank-20261126/06-verify.json)、[前端生产解析](../../../../artifacts/2026-12/jev-emrank-20261126/07-parser.json)、[实际包清单](../../../../artifacts/2026-12/jev-emrank-20261126/manifest.json)。

## 剩余边界

- **凭证误筛选故障已在云端修复，无发布阻塞。** 用户保留未保存内容后Ctrl+F5，打开广告搜索词JEV面板；不用重填Key或新建配置。
- 没有发付费判断，`commandcode/jev-1.14.0` 的真实推理连通性、输出兼容性与判断质量未验收；目录不提供JEV条目不能替代真实Choice回执。若用户自行开始判断出现新上游错误，应按实际错误另行有界诊断，不自动换模型。
- 浏览器仍未获授权，视觉/交互未验收；只执行源码、离线解析及正式Host资源校验。本轮未做外网公网探测；原HTTP无TLS边界不变。
