# 工作流库与最新叠词生成器：云端发布回执

## 结果

2026-11-20 **11:12:13 +08**，`workflow-20261120T030943Z`已切换为`/opt/yfn-workbench/current`，仅重启Agent。用户先授权上传云端，再明确选择“当前前端含叠词一起发布”；打包后检测到四个叠词文件更新，用户再次确认“刚更新了一下，可以一起发布”，故重新构建并发布最新版本（含取消5词限制）。

- 工作流库：`http://42.194.143.38:18080/agent/workflows`
- 叠词生成器：`http://42.194.143.38:18080/tools/word-repeater`
- 保留未保存输入，再Ctrl+F5；需要时正常登录。账号密码、私有配置和模型选择未改。

## 实际范围与保全

| 项目 | 实际结果 |
|---|---|
| 公共上传 | 前端159文件＋Agent/工作流27文件，另有manifest；1,564,804字节 |
| Agent变更 | 六个新/接线模块；固定Python/CSS六文件；两个方法package共15文件 |
| 原公共文件 | 服务器本地保留77文件，包含原API、其他Agent代码及辅助资源；候选精确文件集合核对通过 |
| Linux依赖 | 锁文件一致，服务器本地cp -a复用15,372条文件/内部链接记录，并核对大小、模式、mtime和链接；未安装/升级依赖，未上传Windows依赖，也未对全部依赖重复字节哈希 |
| Agent | PID559382→1802311，active，cwd为新版本agent目录；后续只读确认未再重启 |
| 业务API | PID986139及启动时间保持，cwd仍为`asin-fix-20261119T102015Z/backend`，不为对齐current而重启 |
| Web与数据容器 | Web PID559403、PostgreSQL/青龙/Redis身份和启动时间保持 |
| 私有数据 | 预检时13个空闲会话、模型revision9/2渠道及31个Agent私有文件；发布后私有/保护配置基线一致，上传private为0 |
| Python | 服务器已有3.12.3；服务账号可调用，固定脚本内存编译与Node模块导入通过，运行模板返回available=true；无安装或配置覆盖 |

两个Alexa方法的package文件随工作流宿主部署，实际执行不依赖参考目录或本机路径；不是调用Skill管理API保存/发布正式资产。云端既存Skill库、草稿及启用状态不改；本地review仍draft、trials为空。普通会话无新增任意Shell/文件或业务写权限。

## 实际检查

- 严格已存SSH主机密钥、machine与部署owner一致；读取实际current及服务身份，未凭历史PID操作。
- 上传前包白名单、独立tar列表/解包、实际成员完整性、双侧内存秘密排除通过；只上传新incoming目录。
- 候选安装阶段进行六个Node模块语法、服务账号模块导入、五个Python文件内存编译及运行器版本能力检查；未创建工作流任务或调用模型。
- 激活前再次核对空闲、配置/私有/服务/容器，切换current并仅启动Agent。新模板与Python运行器可用，活动请求0。
- 正式Host网关的4个关键文件（入口HTML、主JS、工作流JS、叠词JS）与本批manifest一致。另从本机匿名GET两个公网页面均200，且均匹配本批入口HTML。这证明当前静态入口可达，不是登录后全功能或视觉验收。
- 最新前端重新执行一次`npm.cmd run build`（含生产类型检查），exit0；736个既有生产输入构建前后元数据一致。未重跑前端/后端业务测试；此前专项结果见[Agent进度](../../../agent/PROGRESS.md)和[小工具记录](../../../tools-word-repeater.md)。

## 分步证据与旧批次

1. [原始只读预检](../workflow-20261120T025845Z/01-preflight.txt)已执行一次，后续新包沿用准确回执；每个变更阶段仍重新校验基线。新批次的01命令未执行，复用事实见`tmp/workflow-20261120T030943Z/preflight-reuse.json`。
2. [上传暂存](02-upload.txt) → [02回执](../../../../artifacts/2026-12/workflow-20261120T030943Z/02-upload.json)。
3. [安装候选](03-install.txt) → [03回执](../../../../artifacts/2026-12/workflow-20261120T030943Z/03-install.json)。
4. [切换并仅重启Agent](04-activate.txt) → [04回执](../../../../artifacts/2026-12/workflow-20261120T030943Z/04-activate.json)。
5. [只读供应确认](05-verify.txt) → [05回执](../../../../artifacts/2026-12/workflow-20261120T030943Z/05-verify.json)。
6. [两个公网入口确认](06-public-entry.txt) → [06回执](../../../../artifacts/2026-12/workflow-20261120T030943Z/06-public-entry.json)。

首批`workflow-20261120T025845Z`在本地上传门禁发现并发源变更，**未进入SSH上传**，线上未变；旧包保留并标superseded，不重试旧批次。新包manifest和计划在`tmp/workflow-20261120T030943Z/`，重新构建日志在session scratch的`workflow-cloud-latest-build.log`。部署控制器复用原严格SSH传输，逐步TXT与源校验固定，无秘密命令行。

## 回退与未验

前一current目录`/opt/yfn-workbench/releases/asin-fix-20261119T102015Z`保留，API仍使用它；原Agent application目录也保留，不清理。激活脚本具备失败时仅回退代码指针并重启Agent的分支，本次未触发或演练。未来回退须先核对实时状态和当次授权，绝不恢复旧private覆盖用户数据。

本轮模型/Embedding/采集/业务查询与写入/迁移/正式Skill库导入均0；未浏览器或密码登录，未在云端执行真实调研任务。受限可信内置Python不是通用恶意代码OS沙箱。源码/发布/入口和能力确认完成，模型语义质量、真实文件处理/下载及视觉交互仍待独立验收；公网HTTP无TLS保持。本机服务未随本次云端操作重启。无剩余发布阻塞。
