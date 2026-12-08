# 2026-11-09 广州云合并增量更新

## 当前结果

- 2026-11-09 16:46:58 +08 已切换至 `combined-20261109T084433Z`，入口 `http://42.194.143.38:18080/login`；旧版本 `full-20261109T060450Z` 保留。
- 合并内容：Agent每条消息运行额度设置；另一会话的店铺/站点联动、运营站点去重复、FBA国家分列、关键词缺数/失败展示与PNG、总览单物化事实查询优化。青龙仅发布 `keyword_monitoring.py` 和 `market_traffic.py` 的精确双Accept修正，未改变Top100昨日比较算法。
- 仅重启API与Agent：API PID1892859、Agent PID1892890，均active/healthy；web PID1766735/启动时间保持。数据库、青龙、Redis容器身份/启动时间保持，无容器重启。
- 私有文件上传0个，服务器配置权威；管理员、模型、runtime、现有凭据及网关/unit保全摘要保持。Agent设置revision2/渠道1/模型1、会话3/running0保持；未保存设置或发送消息。

## 包与依赖

- 公有包194文件：API19、frontend149、Agent26；归档8,373,626字节，另有manifest。实际tar白名单检查无private/node_modules/tests/PDB/EXE/map。
- API复用另一会话已通过且不早于当前源码的构建，只取deps.json运行白名单；前端本次含类型检查生产构建通过，仅既存chunk大小提示。日志 `logs/combined-release-20261109/frontend-build.log`。
- Agent lock与线上相同，复用当前Linux依赖并离线import通过；未npm安装/升级，未覆盖本机或云端私有配置。
- 未重复有效业务测试；本次部署脚本首次准备时发现的runtime元数据、Host、密钥区分、旧设置缺省和精确Accept等接线问题均在远端写入前修正。实际预检取得market旧字面量后，用户另行允许一次极小适配；随后每个服务器步骤各执行一次成功，未重放旧首次部署。

## 青龙脚本

- `keyword_monitoring.py`：Sorftime `*/*` 改为 `application/json, text/event-stream`（保留西柚相同头），含已核对的3条说明注释。
- `market_traffic.py`：仅卖家精灵双Accept的条件式改为统一双Accept。
- 仅这两个文件原子替换，保留原属主/0644，语法内存编译与新字节回读通过；入口/runtime保持。
- 旧文件备份在容器 `/ql/data/yfn-new-private/backup-combined-accept-20261109T084433Z-2ebfa8e0`，目录0700/文件0600。
- 任务118/121/123定义、排程及实例数17/12/4未变，未结束0；采集派发0、供应商调用0，不重采或补历史。

## 实际验证

- 服务器44项全部通过，外网匿名6项全部通过。
- 在线首页、登录页、新静态chunk和AgentSettingsView chunk字节与包一致；设置页包含三项额度标识。
- Agent独立传输密钥健康/设置GET通过，runLimits实际返回60次业务读取/32次模型调用/600秒，4分析方法保留；未通过真实PUT修改用户设置。
- 公网首页/login/auth-session200，匿名health/ERP/Agent401；无密码或Cookie经公网HTTP发送测试。
- 有界真实业务读取仅sales/options及site111、2026-11-08单日overview查询；新SQL路径实际返回200、四聚合部分/coverage/inventory/查询回显正确。样本totals/trend/category/marketplace各1，coveredDays1/expectedDays1，completeness和salesState仍partial，不改成complete。
- 模型调用0、采集派发0、业务写入0、数据库迁移0；总览正常读可能更新既有60秒Redis响应缓存。

## 证据与回退

- 分步TXT：本目录 `combined-01-preflight.txt` 至 `combined-08-public.txt`。
- 回执：`tmp/combined-release-20261109/01-preflight.json`、`02-prepared.json`、`03-uploaded.json`、`04-installed.json`、`05-collector.json`、`06-activated.json`、`07-verified.json`、`08-public.json`。有界业务响应单独保存在 `07-responses.json`，未含密钥。
- 当前链接 `/opt/yfn-workbench/current`；上一版本 `/opt/yfn-workbench/releases/full-20261109T060450Z`。激活具备失败恢复旧链接/API/Agent的保护，本次未触发；青龙Accept修正独立保留，不随应用回退自动撤销。
- 后续手动回退需另行授权并核对当前身份/会话空闲，不按历史PID操作；不得复制本机models/runtime或会话覆盖云端。

## 尚未验证与边界

- 浏览器视觉/交互、真实管理员密码登录、真实模型多轮质量、真实供应商采集均未验；不能用静态chunk/GET200替代。
- 总览单样本执行通过，不代表所有范围结果等价或性能已全面验收；未做历史Top100/关键词原始采集记录诊断。
- 原“无法连接智能体服务”的具体断流位置仍未证实；本次解决额度可配置，不宣称网络故障已修复。证据截断/分页与大小上限保持。
- 公网仍为HTTP，无TLS/HTTPS，密码与Cookie链路未加密；本次未修改证书、域名或防火墙。
