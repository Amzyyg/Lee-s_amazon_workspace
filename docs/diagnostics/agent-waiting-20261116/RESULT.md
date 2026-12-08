# Agent“运行中、等待模型响应”修复与前端云端启用

## 结论（2026-11-16）

15:00 +08 已启用纯前端修复，15:00:45 公网匿名核对通过。当前静态/current 为 `agent-http-chat-20261116T065842Z`。仅改聊天发送入口；API/Agent/Web 服务、数据容器、模型配置、会话和其他业务源码保持。

用户先授权云端与本地只读诊断，随后明确授权“仅发布云端前端修复”。没有浏览器、子代理、Git、真实模型/Embedding/MCP、经营查询、采集、迁移或业务配置写入；不自动补发消息。

## 故障证据与最小修复

- 14:44 云端 Agent/API/Web 均正常，`activeRequests=0`、12 会话均空闲、没有新 runs 记录；最近会话更新时间仍为 11-14。不能据此断言模型供应商超时或密钥异常。
- 本地同口径健康且空闲；最近既有 run 为 completed，14:27:05.836→14:27:10.380，1 次模型事件、113 个正文 delta、604 字符、完整 terminal。它是用户此前的既有记录，不是本轮发起的实测。
- 两边 `pi-runtime.mjs`、`runs.mjs`、`sessions.mjs`、`run-budget.mjs` SHA256 一致。云端总时限不限、本地 600 秒为用户原有配置，本轮不改；没有证据支持用改超时来修复此次故障。
- 前端 `runTurn` 先设 `sending=true` 和临时用户消息，再在 `try/finally` **之外**调用 `crypto.randomUUID()`。公网普通 HTTP 非安全上下文缺少此 API 时，调用抛错发生在建会话/POST runs 之前，且无法走 finally，故页面残留“运行中/等待模型响应”。localhost 是安全上下文，不受同样限制。
- 真实 Vue 离线挂载模拟仅保留 `crypto.getRandomValues`：修前新增 3 项均准确失败于 `crypto.randomUUID is not a function`，原 8 项通过。该复现与云端无请求/本地完成的元数据吻合；没有读取用户浏览器控制台，不能称已直接捕获那次浏览器异常。
- 修复仅 `frontend/src/views/agent/AgentChatView.vue`：在 try 内以 `getRandomValues(new Uint8Array(16))` 生成 128 位安全随机的 32 位十六进制 requestKey，符合原 16–160 位协议；不使用 Math.random、不更换后端协议、不增加重试。随机源失败也进入既有草稿恢复/finally 清理。

## 已执行本地检查

- `node tests/run.mjs --only agent-data-permission`：最终 **11/11**，包含新/已有会话缺少 randomUUID 时各提交恰好一次且完成退出等待，随机源失败时请求 0/草稿保留/恢复空闲。
- `npm.cmd run typecheck:tests`：最终 exit0。
- `npm.cmd run build`（生产 vue-tsc + Vite）：exit0，built in 4.93s；只有既有 >500KB chunk 提示。PowerShell 将 warning 包装为 NativeCommandError 文本，不代表实际退出失败。
- 初次修后 10/11 是测试把原生 textarea 值错读为 props.modelValue，已改为 element.value；随后测试自带 Assert 类型未声明 doesNotReject，改为直接 await（拒绝仍令测试失败）。最终检查覆盖实际最终源码，不删除断言。
- 无真实浏览器/视觉/真实消息发送验收，无全站/后端套件。源码修复完成；云端启用与实际模型质量分开。

## 云端发布与保全

| 项目 | 实际结果 |
| --- | --- |
| 旧静态版本 | `diagnostics-20261116T063252Z`，保留回退 |
| 新静态版本 | `agent-http-chat-20261116T065842Z` |
| 公开上传 | 前端151文件＋manifest；1,397,504字节；private0 |
| 归档SHA256 | `b5a9ad87ef5b7148820eae4a1b5f215039d3830138371786acbc1ce29c580c38` |
| 源码范围 | 668个前端生产输入与刚上线诊断版逐项比对，唯一变化为 AgentChatView.vue；无其他生产修改、新依赖或API上传 |
| 归档核对 | 独立tar列表/解包逐文件hash、本机/服务器秘密值内存排除通过 |
| 非前端保全 | 15,451文件/内部依赖链接条目服务器内原样复制且摘要一致 |
| 服务 | API1508856 / Agent1292725 / Web1766735，PID/启动时间/cwd全保持；重启/重载0 |
| 运行目录 | API仍用`diagnostics-20261116T063252Z/backend`；Agent仍用`agent-ui-20261116T020333Z/agent`；这两个目录不得清理 |
| 私有数据 | 25个Agent私有文件完全保持，摘要`778c0f3ab479122ff561404fbc45f5b6c59147687816ee68bde11dd4215d5161`；12会话、模型revision9/2渠道保持 |
| 配置/容器 | 保护配置摘要保持，Postgres/青龙/Redis容器身份及启动时间保持 |
| 服务器验收 | 14项布尔检查通过，151个前端资源通过正式Host逐个HTTP字节核对；API/Agent健康、所需GET200、匿名Agent401/private404 |
| 公网验收 | 7/7：Agent/登录shell、AgentChatView JS、主JS/CSS的实际字节和匿名Agent401/private404；没有发送密码/Cookie |

每次远端执行前已先提供本地无秘密TXT，按回执逐步推进：

1. [故障只读诊断](./01-cloud-readonly.txt)
2. [发布预检](./release-01-preflight.txt)
3. [公开包暂存](./release-02-upload.txt)
4. [独立候选安装](./release-03-install.txt)
5. [静态启用及服务器核验](./release-04-activate.txt)
6. [公网匿名核验](./release-05-public.txt)

诊断脱敏回执见 `tmp/agent-waiting-20261116/`；发布包/manifest/来源快照和01…05脱敏回执见 `tmp/agent-http-chat-cloud-20261116/`。本次执行器副本只作追溯，不重放旧批次。首次本地打包门禁因PowerShell构建日志UTF-16误读停止，确认BOM后修正解码；当时未上传，随后成功打包，没有重复构建或远端重放。

## 用户下一步与限制

先复制尚未保存的问题，再在云端 `/agent` **Ctrl+F5 强制刷新**，按正常界面发送一次。此次未重启API，不因本轮要求重新登录；登录若原已过期则正常登录即可。卡住的旧页面不会自动热更新，也不会由本轮代为补发模型请求。

当前修复与发布无剩余阻塞。真实用户浏览器发送/供应商推理仍待试用，不能将离线挂载或静态字节核验称为真实模型验收。公网仍HTTP无TLS，本轮未处理证书。代码回退仅配置、未触发；不恢复任何private数据。
