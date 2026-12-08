# Emrank 404 修复与完整采集探针

## 当前结论（2026-11-09 21:06 +08）

**本机已配套启用**：API5080 PID21132，Agent5091 PID14244，Vite5174 PID23520与隧道保持；入口 `http://127.0.0.1:5174/login`。新版包含前轮Agent有限重试、库龄/广告UI与本轮Emrank单渠道、完整探针。Agent原模型配置与2会话逐文件字节保持，临时私有比较基线已删除。后台任务及运行目录只见[本机回执](../tmp/emrank-probe-20261109/11-local-running.json)。

**本文件记录2026-11-09实现与本机启用；2026-11-10已按新授权发布云端，准确运行/验收与回退见[云端发布记录](./release/server-workbench/FEEDBACK-RELEASE-20261110.md)。** 原实现阶段服务器只做授权元数据核对、Emrank单字段更新与0034视图迁移；后续程序发布不重放这些变更、不重采/改排程。视觉/交互与固定新模型推理质量仍未验。

## 1. JEV 404 原因与修复

- 原配置：两条官方TypeSafe在优先级1/2，Emrank在3；原判断从所选条目开始跨渠道尝试，并非固定Emrank。
- 本次单词合成判断最多2次预算实际用完，无自动重试、不写判断缓存，费用unknown：
  1. Emrank `/v1/decisions`，Python默认User-Agent → HTTP403，Cloudflare格式；不能据此断言应用请求同样失败。
  2. 相同地址/Key/模型/Choice问题，仅明确User-Agent `YFN-Workbench/1.0` → **HTTP404，`error.code=model_not_found`，模型 `typesafe/jev-latest` 不存在或未启用**。这是上游模型不可用，不是网页路由或结果保存失败。不得把所有404归因为该问题。
- 只读`GET https://emrank.tech/v1/models` HTTP200，32项目录中JEV为`typesafe/jev-1.13.0[slow]`、`typesafe/jev[slow]`，没有`typesafe/jev-latest`。
- 用户随后明确批准固定版本：通过服务器与本机各自**现有模型设置API**仅更新既有Emrank条目的`model`为`typesafe/jev-1.13.0[slow]`，内存比较完整配置仅此字段变化，Key/地址/顺序/启停/其他设置保持。没有修改私有备份或将本机配置覆盖服务器。
- 代码：`JevEndpoints.IsJudgementEligible`限定准确Emrank HTTPS基址＋`/decisions`；options只提供启用的Emrank、默认首条；显式官方ID拒绝且不调用，缺Emrank明确不可用，不改Key主机、不自动切回官方。官方设置管理保留。
- `JevChoiceClient`固定User-Agent；非成功响应仅保留短机器错误码，不暴露上游正文/秘密；错误正文流最多8KiB。HTTP404＋model_not_found给准确原因，未返回代码的404不猜原因。
- 新建前端Emrank预设同步固定版本；JEV文案明确只走Emrank。本机实际`GET options`返回唯一Emrank、固定版本、默认选中，未发送judge。
- **限制：** 两次推理预算用尽后没有再次调用新版本，因此“模型目录存在＋配置正确”不等于已验证真实判断成功或质量。用户可自行在本机显式判断，仍可能计费。

证据：`tmp/emrank-probe-20261109/02-emrank-once.json`、`03-emrank-second.json`、`04-models.json`、`05-model-updated.json`、`05b-local-model.json`，无Key。服务器分步TXT见`docs/release/collection-probe/`，没有隐藏的第三次请求。

## 2. 完整采集探针实现

`GET /api/collection/health`保留原根字段/接口行，新增`scheduler`：实际任务数、时区、每个任务的精确ID/命令/类别/排程/停用状态/最新实例/退出码，以及**任务state**与**数据dataState**两套独立结果。

- 青龙读取：当前项目实际118任务；100个`yfn_raw.py --interface`，其中99启用/058停用。使用锚定的真实命令形状识别ERP、四MCP模块、手动任务、固定窗口、翻译及投影；历史一次性脚本列出但不猜业务接口。每任务一次实例GET，8并发，取最新实例；显式刷新读新快照，不做常驻轮询、派发、日志修复或旧Reconcile写状态。
- 任务state：最新实例有结束时间和整数exitCode，0为进程成功，非0失败；在途运行、无实例的停用任务暂停，缺证据未知。停用手动任务旧失败不覆盖启用定时任务的数据状态；任务表仍保留其自身结果。
- ERP：0034 `mart.collection_health_interface`暴露最新准确dataset/account/scope的所有状态（失败、运行、captured、published）、发布指针和投影元数据；包含从未运行的目录项。无scope JSON/原始响应/凭据/错误正文，只暴露error_code。准确已发布指针的完整空结果可成功；captured不当发布；非投影源不要求虚构projection。接口数据判定绑定最新任务实例时间，历史失败不永久拖红当前成功任务；没有新批次可能已发布/跳过，明确未知而非失败。
- MCP：准确project/site/module最新尝试＋实际发布证据；关键词/竞品读取当前启用组合/ASIN预期**计数及更新时间**（不读密钥），completed完整集合可成功、空集合按真实空处理、采集中更改配置为部分；新配置未运行范围显式未知，不被其他成功范围掩盖。失败/停止/进行中保持；移除/停用不会新增虚构待采范围。
- 前端：`CollectionSchedulerTable`列出118任务的运行结果和数据状态，可只看失败/部分；`CollectionHealthPanel`保留接口证据。成功绿、运行蓝、失败红、部分橙、暂停/未知灰；退出码0不自动显示数据绿。任务数不可读为null，不拿接口数替代。没有启动/重跑/自动修复按钮。
- `unmappedInterfaces`实际表示没有独立数据判定行的任务数（含翻译/投影/固定窗口等），并非任务异常数量。认证001和依赖详情097无可证业务批次可未知，任务结果仍可独立成功。

## 3. 数据库迁移实际执行

- 本次授权后第6步预检：当前yfn_data/yfn_admin、PostgreSQL17.11、schemaVersion3，源对象齐全、视图不存在、reader原来不可读raw。
- 第7步0034单次提交，reader实际读取76494行范围/139接口，最新失败20、运行3、captured66、published76368、从未运行目录行37；这些是全历史最新scope元数据基线，**不是本次任务状态汇总**。
- 唯一新授权reader SELECT该视图，无raw/core新权限；reader新视图写权限false，raw表SELECT仍false，owner yfn_admin、schemaVersion仍3；无业务DML或服务重启。
- 当前源码迁移文件较应用时仅多两行注释与`SET LOCAL statement_timeout='30s'`；视图定义与授权完全一致。应用脚本当时已用PGOPTIONS45000ms，不重放已提交迁移。应用字节和权限证据以[07回执](../tmp/emrank-probe-20261109/07-db-applied.json)为准。

## 4. 真实验证与当前结果

- 新Health处理链先隔离调用（不启动应用），再本机API启用后真实GET200：**118任务、104接口状态行，成功92、部分6、失败3、未知2、暂停1**。114个任务有最近实例，4个无实例暂停；任务结果为110进程成功、4失败、4暂停。这两组统计不可混为一组。
- 当前接口失败：066、070（UPSTREAM_ERROR）、关键词模块（IT范围MCP_TOOL_ERROR）；任务表还显示固定销售窗口115最近实例exit1。部分项包含072投影警告、074/075/177/180 captured未发布，以及竞品配置在本次采集后改变。**只展示、不修源、不重跑。**
- 新旧Health真实回执见`08-live-health.json`、`10-live-http-health.json`；最终启用回执`10-local-postcheck.json`确认Emrank单渠道、Agent/网页健康、2会话保留，额外推理/采集0。
- 真实HTTP回执经前端生产parser离线重放通过：118任务、100raw命令、关键词失败、任务成功但数据部分均保留。
- 后端最终构建0警告0错误，反馈100/100、JEV78/78；前端探针6/6、模型预设16/16、相关反馈32/32、测试类型和最终含类型检查build通过，仅既有chunk-size提示。没有全量测试或新审查代理。
- 必要日志：`logs/emrank-probe-20261109/`；实现清单与细节见`tmp/emrank-probe-20261109/backend-final-report.md`（代理不执行远端，故其“未应用/未实库”只描述代理自身，不覆盖本文件协调者实际证据）。

## 尚待用户验证

1. 本机页面的视觉、任务表交互与实际感觉（无浏览器授权，未调用浏览器）。
2. 固定版本JEV的真实成功/质量；本次不再有推理额度。源采集失败原因和修复不属于本轮探针需求。
3. 新版网页/API/Agent已于2026-11-10发布云端，配置/3会话保留，本机服务保持；实际证据统一见[云端发布记录](./release/server-workbench/FEEDBACK-RELEASE-20261110.md)。不要重复迁移/配置更新/切换。
