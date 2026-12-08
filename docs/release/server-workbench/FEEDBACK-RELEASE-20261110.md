# 2026-11-10 用户反馈增量云端发布

## 当前结果

- **2026-11-10 09:37 +08 已启用 `feedback-20261110T013454Z`**，入口 `http://42.194.143.38:18080/login`；上一版本`combined-20261109T084433Z`保留，未触发回退。
- 发布内容：Agent模型步骤超时最多两次重试及对话UI；库存库龄横排KPI/统一说明；广告预算/使用率环形、详情/广告位/全局词布局与重复请求修正；三家MCP月汇总；完整采集探针；JEV仅Emrank及安全错误归因。源码、业务规则与既有检查见[反馈交付](../../feedback-20261109.md)、[Emrank与探针](../../emrank-probe-20261109.md)。
- 只重启API和Agent，分别PID2707203、2707227，均active/healthy。web PID1766735及启动时间保持，PostgreSQL/青龙/Redis容器身份与启动时间保持；本机服务和隧道未操作。
- 云端私有配置保护摘要保持；Agent私有JSON集合字节摘要保持，原设置revision2/渠道1/模型1、运行额度60/32/600、3会话/running0保持。没有复制本机private、模型设置或会话覆盖云端。

## 包与安装

- 公开产物194文件：API19、前端149、Agent26；归档8,535,821字节，另加1个manifest，实际tar成员195个核对一致。
- API复用本机已通过且不早于当前源码的运行产物，仅取deps.json运行白名单；前端复用已通过最终类型/build的dist；Agent依赖锁与线上一致，只复制既有Linux node_modules并离线import server模块通过，不启动main、不联网安装。
- 本地打包和服务器安装各自进行秘密值排除；无private、tests、PDB、EXE、map、Windows node_modules或采集脚本，私有文件上传0。
- 新不可变目录`/opt/yfn-workbench/releases/feedback-20261110T013454Z`，复用原translation同步工具，private仍链接`/opt/yfn-workbench/shared/private/api`。
- 本次应用发布**不执行采集脚本更新、不重放0034或任何迁移、不修改模型配置**。预检只核对上轮已应用的视图只读权限和既有Emrank固定模型。激活只检查既有关键词/市场流量脚本摘要保持，无替换。

## 验收

- **云端28项只读检查全部通过**，见[06回执](../../../tmp/feedback-cloud-20261109/06-verified.json)：API/Agent健康、Agent设置/会话/私有文件保全、4分析方法；实际首页和6个相关页面静态chunk字节与包一致；真实完整探针、月汇总和JEV options HTTP200；视图权限、云端配置、web与数据容器保持。
- 云端探针实际118任务/104接口行，检查时90成功、1运行、6部分、4失败、2未知、1暂停。此为2026-11-10当前运行证据，任务会自然变化，不要求与前一天本机92/0/6/3/2/1一致；不把采集失败当发布失败，也不改状态或自动重跑。
- JEV options仅1条Emrank、`typesafe/jev-1.13.0[slow]`、默认选中；月汇总为三家提供方、上海本月1日至业务日2026-11-10；Agent重试代码实际随服务启动加载。
- **公网匿名5项通过**，见[07回执](../../../tmp/feedback-cloud-20261109/07-public.json)：首页/login/auth-session200，匿名采集健康和Agent健康401。未发送密码/Cookie/内部密钥到公网。
- 已捕获云端真实健康/月汇总响应经前端生产parser离线解析通过：118任务/100raw任务/104接口行、任务成功与数据部分分离、失败退出码保留、三家月汇总及null用量语义保持。日志[production-parser](../../../logs/feedback-cloud-20261110/production-parser.log)。没有重复仍有效业务专项或构建。
- **本次模型/供应商调用0、采集派发0、迁移重放0、配置写入0、采集脚本发布0；无浏览器/子代理/Git操作。**

## 分步证据与回退

- TXT：本目录`feedback-01-preflight.txt`至`feedback-07-public.txt`，服务器每步执行后先核对回执再继续。
- 回执与公开包清单：`tmp/feedback-cloud-20261109/01-preflight.json`至`07-public.json`；原始有界只读响应另存`06-responses.json`，不含秘密。发布执行入口与适配代码保存在同目录`feedback-cloud.cjs/feedback-cloud.py`，复用`deploy/server-workbench/combined-update.py`既有安装/激活，不重放旧发布批次。
- 当前链接`/opt/yfn-workbench/current`；回退目标`/opt/yfn-workbench/releases/combined-20261109T084433Z`。切换失败保护会先停止新Agent，再恢复旧链接/API/Agent，本次未触发。后续人工回退需另行授权并核对实际当前版本与空闲状态，不使用历史PID、不覆盖云端private。
- 打包期间记录源码大小/mtime/ctime并在上传前核对稳定；业务源码未因发布修改。服务器目标主机与部署owner按既有严格主机身份校验，未重做首次安装。

## 未验证与剩余边界

- 用户已反馈本机暂未发现问题；本次未浏览器视觉/交互或实际密码登录，不把静态字节/HTTP200称为视觉验收。
- Emrank固定版本真实推理成功/质量仍未验；此前两次授权请求预算已用尽，本次发布不追加调用。目录存在与options正确不是真实判断成功。
- 采集器自身的上游失败、captured/投影告警等原样展示；不因发布扩大到修源、补采或改排程。
- 公网仍HTTP无TLS，本次没有修改域名/证书/防火墙。更新正常启用不等于链路已加密。
