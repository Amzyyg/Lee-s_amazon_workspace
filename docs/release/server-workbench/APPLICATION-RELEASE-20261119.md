# 本地已完成应用：服务器推送与重启（2026-11-19）

## 结果与授权

用户明确要求“不要做任何冒烟测试，边界测试，把本地已完成的服务推送到服务器里面并重启”。本轮仅发布现有应用与必要监控连接配置，不进行功能验收。

- 2026-11-19 **09:33:54 +08**，版本 `application-20261119T013244Z` 已切换并重启 API、Agent、Web。
- 入口保持 `http://42.194.143.38:18080/`。用户先保留未保存内容，再 Ctrl+F5 刷新并正常重新登录；账号密码未改。
- 三个 systemd 服务记录为 `active`；API/Agent 的进程 cwd 均为本次版本。没有发送任何 HTTP 请求，不能据此声称页面、健康接口、数据库查询或功能已经验收。
- 没有重启本机应用、PostgreSQL、青龙或 Redis；没有整机重启、数据库迁移、采集派发、模型/Embedding/供应商调用或业务数据写入。

## 产物范围

| 项目 | 本次实际内容 |
|---|---|
| 前端 | `frontend/dist/`，153 个文件；包含促销排期工作区、监控看板最新轮/当日累计变化、Agent 自动接回及此前完成的前端增量 |
| API | `tmp/ads-global-fix-activation/api-20261118-180039/`，按 deps.json 提取 19 个运行文件；包含已本机启用的监控查询及目标配置管理 |
| Agent | `agent/src/`、package.json/package-lock.json，53 个公共文件 |
| 公共文件总数 | 225，另加 release-manifest.json |
| 上传包 | 8,928,194 字节；SHA256 `d06fc9271dfea0fbc78754efd2bdb2ae02db36dbf3963c0a8fe8202a977a5abc` |
| 构建及测试 | 复用现有产物；未重新编译、未安装依赖、未跑任何测试套件 |
| Linux 依赖 | 服务器本地复制并核对 15,372 个现有依赖条目，锁文件一致；没有上传 Windows node_modules |

本机 `backend/bin/Release/net10.0` 是较旧产物，本次未误用；实际 API 产物晚于相关生产源码。生产输入与发布文件在打包至上传前一致。包成员白名单、实际 tar 清单、双侧秘密排除、服务器解包文件摘要均核对通过；这些是传输/配置保全，不是应用功能测试。未上传 private、凭据、会话、测试文件、PDB、Windows 启动文件或源码映射。

## 必需配置补齐

只读盘点发现云端缺少 `ConnectionStrings:AmazonMonitor` 与 `ConnectionStrings:AmazonMonitorConfig`。仅在服务器新增这两项：

- 使用服务器既存 `shared/private/amz-monitor/credentials.json` 内的 `amz_web`、`amz_config`，不传输本机密码或配置。
- 连接既有本机 `127.0.0.1:5432/amz_monitor`，保留 Require TLS；只读连接另带只读事务默认选项。只检查现有容器端口元数据，没有建立数据库连接或测试权限。
- 原 `backend.local.json` 私有备份位于服务器 `shared/private/amz-monitor/application-20261119-backend.before.json`。只插入两条缺失键，其他配置语义、所有者与模式保持。
- 后续发布以配置补齐后的新摘要为准；原预检回执保留，不重放、不用本机或旧基线覆盖云端配置。

## 进程与保全

| 服务 | 新 PID | 运行目录 |
|---|---:|---|
| yfn-workbench-api.service | 559379 | `application-20261119T013244Z/backend` |
| yfn-workbench-agent.service | 559382 | `application-20261119T013244Z/agent` |
| yfn-workbench-web.service | 559403 | `/`；静态资源经 current 指向新版本 |

- 发布前 13 个会话均为磁盘 idle，Agent 5091 没有已建立连接；没有调用会话或健康 API。
- 31 个 Agent 私有文件摘要保持 `482ac372f45863391ed3abdcbd2740dee1fd811c482c5250509e1640fb07e1ea`，模型配置 revision9/2 渠道保留；本机 Skills/会话/模型设置未迁移。
- 配置补齐后的保护摘要 `5ffd8467eb8855aea1ab50cac5fa3dde6a182a9df6e231c967ca16a3cacd9e6d` 在安装及重启后保持。
- 三个数据容器的 ID 与启动时间保持；原服务器公共辅助文件及共享 private 链接保持。
- 原 current `agent-http-chat-20261116T065842Z` 以及此前各运行目录均保留；未清理历史版本。代码回退分支已配置、本次未触发也未测试，不恢复共享私有数据。

## 分步命令与回执

每次远端操作前均已提供本地无秘密 TXT，并核对前一步回执后推进：

1. [只读盘点](./application-20261119-01-preflight.txt)
2. [服务器本地补齐监控连接](./application-20261119-01a-configure-monitor.txt)
3. [仅上传暂存](./application-20261119-02-upload.txt)
4. [安装独立版本](./application-20261119-03-install.txt)
5. [切换与应用重启](./application-20261119-04-activate.txt)

脱敏回执和 manifest 位于 `tmp/application-cloud-20261119/`；重启事实见 [04-activate.json](../../../tmp/application-cloud-20261119/04-activate.json)。

## 未执行项与阻塞

本轮冒烟测试、边界测试、其他测试套件、健康接口、页面/静态资源 HTTP 探测、匿名鉴权探测、浏览器、真实经营查询、数据库连通性及权限探测全部 **0**。本轮未做功能、真实模型质量、监控实盘或视觉验收，不将 systemd active 等同这些验收。

推送与重启无剩余阻塞。公网 HTTP 无 TLS 的既有状态未改变；业务实际使用由用户刷新后查看，不自动追加测试或付费调用。
