## 协作规则已换新：交接/状态文件超标清理待用户同意（2026-12-09）

- 新规则：比稿、头脑风暴房间、Sol 审查、难度与限时、统一派活脚本，见 [多Agent协作规则](../多Agent协作规则.md)、[派活说明](../派活说明.md)；讨论与原版备份在 `tmp/协作讨论-20261209/`。
- 下一步：本文件与 PROJECT_STATUS 远超 80 / 100 行上限，需先列出要挪到 `docs/archive/` 的清单，经用户同意后再挪。

## 03-ASIN分析 Skill v3.0.0：本地完整重做，真实数据跑通，待用户确认报告（2026-12-09）

- 成品：`SKILL创建专属/03-ASIN分析/amz-asin-analysis/`（v3.0.0，本地包，未发布云端）。重做前的备份在 `tmp/ASIN分析完整迭代-20261208/backup-amz-asin-analysis-before-v3/`。
- 规则来源：`讨论组/ASIN分析方案查漏-20261208.md`（含 12-08/12-09 主会话默认补充，用户可推翻）和 `讨论组/ASIN最小因子联动下钻-20261207.md`。
- 开发与修复：任务卡在 `tmp/ASIN分析完整迭代-20261208/`，依次为 `DEV-SPEC.md`、`FIX-CARD-R1.md`、`AUDIT-BRIEF-money.md`（Carbon 审计 6 处缺陷已修）、`FIX-CARD-R2.md`（快照时间卡口导致店铺/库存等表为空）。
- 证据：
  - 自检 39 项通过；
  - Flash 真实验收：抓数 482 秒、14 块报告、关键数核对，见 `verify-run-20261209-r2.md`；
  - 真实报告在 `real-run/B0FJRML9W6/report.html`，Kettu 产物 `art_01M9C597N9EDGQB13YWJBP5NVC`；
  - 包内无密钥、无本机路径、无真实数据。
- 已知限制：
  - 国内库存、去年同期本次 0 行；
  - 在途没有到货日；
  - 库存和商品页只有当前快照，回放历史日期时标"仅作参考"；
  - `judgment.json` 需运行 Skill 的 LLM 每次写。
- 规则：真实抓数、验收由 Flash / Luna 跑，主会话不亲自跑（项目记忆 m-e1cb5d85）。

## 站外调研 Skill v2.0.0：本地编译与离线检查完成，真实联网验收待授权（2026-12-08）

- 成品：`SKILL创建专属/skill-factory/generated-skills/amz-offsite-demand-research/`（本地运行型，不是云端经营 Agent 包）；蓝图同目录 `blueprints/amz-offsite-demand-research/`；台账 `skill-index.md` 已登记。
- 证据：自检（断网）、工厂审计 Tier 3 静态与带自检均 PASS、密钥与隐私扫描无命中。讨论与决定记录：`tmp/站外调研Skill-20261208/汇总-v1.md`。
- 下一步：用户授权后联网跑 3 个验收案例（德国吹叶机 / 英国割草机 / 意大利或西班牙小众园艺），按汇总里的验收标准判定，再校准 `assets/thresholds.json`。运行需 Python（已装 3.12，用户级）与环境变量 `YOUTUBE_API_KEY`。
- 派活注意：已改为统一用 `tools/agent/dispatch.sh`（自动关输入、不读入口文件、限时、记时），见 [派活说明](../派活说明.md)。

## 广告采集 `nextId` 修复与云端历史补采已完成：仅剩浏览器视觉用户确认（2026-12-08）

- 本地源码、5 项离线检查、Carbon 只读终审，以及云端 `0036` 视图迁移、`yfn-qinglong` `raw_plan.py` 原子更新、18 个游标广告/促销接口补采与 `2026-12-08` 当日刷新、投影追平（待投影积压 `0`）均已完成；实库核对 `mart.reporting_ad_daily` 在 `2026-11-19..2026-12-08` 每日 7 类 `report_kind` 全部有数。唯一详况、回执与回滚备份路径见 [本次交付](../release/collector-ads-nextid-20261208/RESULT.md)。
- 未涉及/待确认边界：未重启 API/Web/Agent/数据容器，浏览器页面视觉未自动查验（用户直接刷新页面即可核看）；领星 11-16 新增的 2 个未接入接口（`9249` SD 商品投放、`9250` SB 商品投放搜索词）未在本轮修复范围内扩围接入。

## 本轮重做源码已交付，业绩管理已本地启用：云端与真实验收独立待授权（2026-12-04）

- 33个渲染入口与必要六个后端读取的源实现/定向检查/最终构建已完成，所有agy/pwsh作业已终态收回，不继续旧实现或重复覆盖源副本。准确功能、产物路径、检查与回退源码入口只见[交付记录](../frontend-design/amazon-redesign/PROGRESS.md)。
- 业绩管理当前后端已发布到`tmp/goal-management-local-20261204-203411/api`（清理无关`api/tmp`元数据后清单25个运行时文件、0个`tmp/`文件、0私有凭据），只把本地`127.0.0.1:5080`从缺5个新增季度端点（`/context`、`/overview`、`/operator-listings`、`/quarter-sheet`、`PUT /quarter-sheet/{year}/{quarter}`；`/audit`旧包已有）的旧`PID 27980`切到`PID 22756`，旧包原样保留回退，Vite`5174`/Agent`5091`/SSH未重启：`performance-goals`140/140、`5080/api/health`200、`5080`与`5174`的`/api/performance-goals/context`均401认证门禁。401只证认证有效，不证某路由存在；因API重启，既有浏览器登录会话可能需重新登录。契约与准确边界见[业绩管理](../performance-goals.md)，证据见`tmp/goal-management-local-20261204-203411/switch-receipt.txt`。
- 认证后的真实数据库读写与并发冲突流程、浏览器视觉交互、云端发布均未核验，不把本地启用当云端上线或业务验收。若用户下一步明确要求本地进一步启用或云端更新，先核实真实服务方式/当前配置及发布范围；不自动重放采集、模型、迁移或真实写入。

## 数据库查询账号：双库权限已验收，工具输出凭据暴露未轮换

- `yfn_data_viewer`补齐`amz_monitor`只读，双库原密码认证、12项越权拒绝及写权限0已通过，不需重放授权。详见[账号记录](../release/database-readonly-account/RESULT.md)。本次私有文档搜索及编辑工具上下文暴露过原密码；已说明，按用户保留原密码要求未轮换。后续如需处理，须明确授权单独轮换，不能擅自改密码或服务配置；勿回显私有文件、含密连接串或工具差异上下文。

## 前端和两项业务配套均已云端启用，视觉待验

- 17:33完整前端/附件删除后，17:43已完成0035及API配套，真实国内PO/采购样例200/200、三类异常ruleMatchCounts及生产解析器通过，见[最新发布](../release/server-workbench/purchase-api-20261120T094202Z/RESULT.md)。这些步骤已完成，不重放迁移或发布；只剩浏览器视觉/真实交互未验，无本两项配套阻塞。

## 工作流：逐主题修复已启用，最后Luna#12到期失败，合格交付目标未达

- 云端`workflow-20261123T083436Z`的01–05已完成，仅workflow-model差量并重启Agent；其他服务/private/配置保全，不重放发布。#11已完成技术生成但多主题漏标/导语证据不足，不能记为合格；修复与证据只见[Agent进度](../agent/PROGRESS.md)。
- #12 `7ab07dc2-31a8-465d-874a-737b08f7e556`已于08:53:06.836Z因原输入满72小时失败（702.676秒/36请求/0全检，非模型timeout），仅两准备文件，无正式报告；B24真实语义/视觉尚未验。新增预算2/2用完、当前无活跃根，禁止第三根/重复Start/重放发布；原输入未续期、重传或恢复。自有临时正文、两定时器与观察器已清除、fetch已恢复。安全终态及后续有效资料/新授权边界见[Agent进度](../agent/PROGRESS.md)，不能宣称目标完成。

## ASIN修复已云端启用，剩余真实使用验收（2026-11-19）

- 已按用户“上传云端”启用`asin-fix-20261119T102015Z`，仅业务API重启，Agent／Web／三数据容器、配置和private保全；文件／实际进程／监听核对通过。准确版本、回退与回执只见[本轮发布](../release/server-workbench/ASIN-FIX-RELEASE-20261119.md)，不重复上传或重放已执行批次。本机API未切换。
- 本轮未追加HTTP／业务／浏览器测试；原失败准确范围仍未重放，真实诊断表现待用户使用。既有后端169／前端59项与只读单样本证据见[修复记录](../diagnostics/ASIN-500-20261119.md)，完整处理函数约11.65秒仍是本地样本，不称首次1秒达标。保持全账户发布门禁、缺数语义，以及查询／刷新／失败不回显旧结果。

## 性能改造已云端启用，首次1秒目标仍未达（2026-11-19）

- `fresh-read-20261119T072619Z`已按本轮明确授权启用，只有API重启，Agent／Web／三数据容器和私有配置保持。准确产物、进程、命令与回退只维护在[本轮云端发布](../release/server-workbench/FRESH-READ-RELEASE-20261119.md)。用户先保留未保存内容，再Ctrl+F5并重新登录；没有追加HTTP或业务／性能测试，不自动补测。
- 首次重算仍慢，全站首次1秒内不能验收；本地单范围样本不能当云端成绩。后续需基于真实计划继续评估合适物理索引／当前发布读模型；未执行DDL、删除旧批次或改采集链，已测得更慢的逐批次SQL不恢复。源码、定向检查和证据见[性能交付](../performance/FRESH-READS-20261119.md)。
- 本机API仍未替换；云端API已加载新代码，Agent保留原实际cwd目录，不为对齐current而重启或清理旧目录。新查询等待／失败不显示旧数，销售仅在本次请求确认数据库快照后复用；无后台旧值先显示。

## 此前整包应用已同步，不自动追加测试

- 2026-11-19前端、业务API与Agent已配套推送，API/Agent/Web已重启；当前版本、进程、配置新增与保全、回退和逐步TXT唯一见[本次发布](../release/server-workbench/APPLICATION-RELEASE-20261119.md)。旧版本保留，不重复发布或拿历史PID操作。
- 用户明确禁止冒烟及边界测试；本轮未跑任何测试/HTTP探测/健康接口/业务或数据库查询，只记录传输文件、配置与进程状态。发布与重启已完成，不把这些状态称为功能、视觉或数据库连通性验收；不要自动补测。
- 先保留未保存内容，再Ctrl+F5刷新`http://42.194.143.38:18080/`并正常重新登录；账号密码未改。促销日历新版、监控看板最新轮与当日累计变化、Agent自动接回均已包含。
- 监控看板的真实多轮数据/浏览器交互、目标管理与采集电脑自然运行仍待实际使用，不补采、不改目标或排程。源码边界见[看板记录](../amz-monitor/DISPLAY-BACKEND.md)。
- Agent自动接回只观察保存事件，关闭客户端不停止在线服务的已受理根run；宿主关闭/重启仍会中断、不自动重放。真实模型断线恢复仍未验，见[Agent进度](../agent/PROGRESS.md)。
- 销售分类/图片、诊断实盘归因、SQL/库存全账、真实数据视觉/全部分页仍未终验。源码及历史合成证据见[诊断交付](../diagnostics-asin-redesign-20261116.md)；全费用后最终利润口径保持，不二次扣广告、不分摊共享花费、不把未知补0。

## Agent：真实质量与人工操作仍独立待验

- 真实模型/Embedding/一店≤3ASIN经营质量、真实管理写入/鉴权报告下载、完整像素/全状态/用户审美、真实private资料转换迁移未终验；自动接回不是服务重启续跑。业务写入固定禁止，人工采纳不解锁，不自动补发消息或付费测试。
- 正确视觉基线仍为`讨论组/agent界面/agent-web-console.html`，对话/输入铺满中栏，不恢复820px上限。MCP仍配置预留；文档/Embedding须用户配置并确认费用；authoring契约文档缺口见下方独立项。
- 云端Agent私有资料及模型设置保留，本机Skills/配置未迁移。公网仍HTTP无TLS，本机`http://127.0.0.1:5174/agent`保持；源码、历史检查与准确范围见[Agent进度](../agent/PROGRESS.md)。

## 性能与数据质量：首批修复已云端启用，非全站/源端全部闭环

- 唯一实现/方案取舍、回归、五组实库等价、实际SQL计划/HTTP与本机加载见[收尾记录](../performance-quality-closeout-20261116.md)。Astra/Opus/Sonnet/DeepSeek实际参与；Fable因运行器不支持模型启动失败，未替换模型。后端DeepSeek、前端Sonnet，主代理核对/实测/启用。
- 性能修复已配套发布并随最新应用保留，原样本与历史发布只见[性能记录](../release/server-workbench/PERFORMANCE-RELEASE-20261116.md)；当前版本/重启事实以上方本次发布为准。本机本轮未操作，不重复发布或恢复旧配置。
- 仍未结：云端诊断ASIN样本仍约7秒（此前本机约13秒属不同环境）、异常与全量广告/totals-only路径未继续优化；广告coverage来源细分/库存多快照时间提示未纳入；本轮无浏览器，视觉/真实交互未验。不能把固定单活动和日趋势样本推广为全站秒开。
- 新鲜源问题：11-09以来Top10039完成/1次DE11-13完整性拒绝；关键词全范围24完成/8失败，其中8次失败均为同项目IT。最新补源响应有MCP错误及配额词线索。准确窗口与元数据见唯一记录；不能推断全部源已修复或余额/Key确定异常。不重采、不补历史、不放宽昨日完整快照规则、不改排程/供应商。
- 启用后跨时间hash变化回执保留为失败，新鲜旧/新概览完整字节一致/差异0已独立核对，未复写旧回执或归因未知变化。匿名Vite health401是现有登录门禁，不计成功health；直连API健康200，匿名业务401。无需因此重启已成功加载的API。

下方其他独立未结项保留；旧Agent发布/本机/性能状态描述只作历史，不覆盖顶部当前结论。



## 当前：表格展示打磨已云端发布，视觉待用户确认

- 范围：按本轮附件由Sonnet修改当前`frontend/`表格展示；本地表格字体与数字排版、搜索词／投放词原文旁图标复制及译文另行、表格标识图标复制、共享JEV单行“结论(百分比)”与同名投放显示`—`时灰色。复制完整原文，JEV多拼写不编造共同置信度，未修改业务/API及判断规则。
- 检查：代理报告前端`typecheck`、`typecheck:tests`通过；JEV 24/24、展示51/51；主代理在补齐模板后运行广告展示`node tests/run.mjs --only ads-global-fixes`，5/5通过。检查为离线类型／源码与合成渲染，不是浏览器验收。
- 当前已随Agent/广告合并发布，生产包及相关资源供应已核对；具体发布事实见[发布记录](../release/server-workbench/AGENT-ADS-RELEASE-20261110.md)。极窄列换行、字体观感、复制交互和JEV详情视觉仍未验，浏览器继续禁止；不要将静态/离线检查当视觉验收，也不重复发布。


## 云端实际试用：不要自动追加付费或生产操作

- 当前版本与云端Skill身份见上方唯一发布记录；20项服务器与5项公网匿名检查已经通过。旧`agent-ads-20261110T053749Z`保留为回退目录，不再作为当前版本；云端private独立权威，不上传本机配置/会话覆盖。
- JEV仅Emrank；现行云端配置及凭证误过滤修复见[JEV发布](../release/server-workbench/jev-emrank-20261126/RESULT.md)，旧固定typesafe模型不再代表当前保存值。原范围options与前端生产解析已通过，未调用推理；当前模型真实连通性/判断质量与浏览器交互仍待用户显式使用。不重放发布、不重复添加Key，不自动换模型或追加付费测试。
- 完整探针云端真实118任务/104接口已读取，源采集失败/部分/未知原样展示；不自动修源、重采、补历史或改排程。如用户要求修源，再按具体接口/任务和新鲜证据限定范围。
- 浏览器仍禁止，本次未做视觉/交互与实际密码登录；用户可刷新云端试用。公网仍HTTP无TLS，本轮未改域名/证书/防火墙；不能将发布与GET通过称为视觉/模型质量全面验收。

## 广州云合并更新已完成：仅剩真实使用与独立诊断

- 2026-11-09的部署证据/44项服务器＋6项公网及青龙Accept修正仍见[历史合并发布](../release/server-workbench/COMBINED-RELEASE-20261109.md)，不是当前版本记录。不要重复上传、切换或已通过检查；云端配置独立权威，不上传本机models/runtime/会话覆盖。
- 用户刷新云端页面→Agent模型设置→执行限制，可自定义或各自“不限”，保存从下一条消息生效。配置GET与静态字节已验，未代用户真实保存或发模型消息；视觉/交互、真实多轮和供应商采集待用户试用，不自动发付费调用或补采。
- 原“无法连接智能体服务”的断流位置仍未查明；本次额度修复不等于网络故障根因验收。证据截断与分页保持。
- Top100 11-08缺失同身份完整快照、关键词实际失败分布/上游错误仍需另行有界原始证据诊断；不借11-06旧错误归因、不改昨日算法、不伪造补历史。
- 总览新SQL已在云端site111昨日单样本执行通过，四部分与覆盖/库存契约可读取；所有范围等价/计时未验。公网HTTP无TLS、实际管理员密码登录/浏览器未验；本次未改证书/域名/防火墙。本机服务保持，历史PID不作新鲜身份。


## 分析方法工作台：已本机启用，待用户试用

- 用户授权本地重启后，Vite5174 PID10224、Agent5091 PID27692、业务API5080 PID17080；页面及五个关键源码模块200、Agent新焦点字段的安全拒绝和健康检查通过。设置revision2/渠道1/模型1、会话2和方法4保持；仅本地进程PID登记更新。API重启后需重新登录，未做浏览器、真实模型、真实保存或服务器发布。详细结果见[Agent进度](../agent/PROGRESS.md)。
- 原≤1100px方法画布偏差指向已删除的旧`agentMethodWorkbench.css`，不再作为当前布局结论。新单一样式已修复绝对定位检查器覆盖画布节点，部分20布局/16无提交检查通过；完整方法状态视觉仍未终验，详见Agent进度与视觉映射，不恢复旧CSS或改图坐标来迁就过时断言。
- 文档阻塞：`docs/agent/ANALYSIS-METHODS-CONTRACT.md`部分已更新，但`POST /api/agent/analysis/authoring`章节仍是旧契约；本轮对该文件连续三次编辑失败，最后`EDIT_RANGE_INVALID`（同一插入间隙重复），按规则停止该文件编辑。后续应先读取该文件，再补充焦点、未应用候选、指引注入与授权画布/单独保存边界；不能以其旧文字替代当前源码。
- 先前`feedback-frontend`广告详情断言失败记录仍保留；本轮未扩围修改或重跑。

## Agent工作台只读与Authoring：已本机启用，剩余验收及接口缺口

- 已完成范围、验收和最终运行状态见[唯一进度](../agent/PROGRESS.md)，操作覆盖／权限／证据见[工作台契约](../agent/WORKBENCH-DATA-CONTRACT.md)。用户原配置和会话保持；旧普通会话需界面明确确认才扩权，无需绑定ASIN。
- 未结：实时采集状态、运营关键词发现GET包含对账写状态，不在只读白名单；若要完全自动发现该数据，需另行明确必要.NET只读接口扩围，不绕过到SQL/原始预览。其他日期/组合未穷举。
- 3次真实模型预算已用完。关键销量/排名/库存数字已核对；模型“有销量行数”、库存跨身份汇总、发布时间表述已补提示并离线确认进入Pi，但未再真实复测，不自动追加付费请求。
- Authoring后端已随本轮加载；角色/AI整理/MCP配置的真实CRUD、下载、模型整理质量仍待试用。MCP始终预留无执行；浏览器继续受限，视觉/交互未验。不要重复有效检查，不动并行ERP或发布服务器。


## ERP细节与性能：本地启用，剩余有界项（2026-11-07）

- 已完成真实主要页面/典型下钻核查、七类前端细节/等待修复；FBA与广告SQL等价后本地5080切至PID24700，列表与概览HTTP完整响应相同。四个临时预览已关，5174/5091/隧道保持。唯一证据与覆盖清单见[细节与性能](../frontend-design/DETAIL_POLISH.md)。
- 未结：广告虽约38%改善仍10–12秒；异常约10.6秒、首次活动头5–6秒等未优化；所有深层组合、写入/付费/完整像素视觉未穷举。不得把一次等价样本或构建当全站验收。
- 当前授权仅有界只读SQL与验证后本地API切换，不含服务器发布、schema/index/业务写。后续按明确缺陷与计划证据定向推进，不重复有效检查、不扩围Agent。恢复备份需保留并行成果；不重启或关闭必要5080后台。

## 当前决定：放弃 erp-next 新前端，旧 frontend 保持权威（2026-11-07，仅文档更新）

- 用户明确否定 `erp-next/` 的视觉结果（“太丑，放弃新版，用旧版”）。当前决定：该工程不用于实际使用；迁移推进停止，没有新的明确指示不再继续；不切换入口、不替换旧 `frontend/`、不发布服务器。现有 `frontend/` 继续是权威的当前 UI。
- 父代理已停止仅新前端的本机预览（端口 5175、PID 16240；停止前核对实际进程命令为 `node server.mjs`），确认只剩旧前端 Vite（端口 5174、PID 23520），浏览器已成功打开 `http://127.0.0.1:5174/overview`。
- 本轮无业务代码、数据、旧前端或服务器改动，无 Git、无远端操作、未做测试；`erp-next/` 新文件保留未删除。下方各节实现过程与离线测试记录**按历史保留**，不表示源码已回滚/删除，也不表示旧应用已通过测试或视觉验收。
- 本决定取代此前各节中“迁移进行中/下一步续接/切换门槛未达”的当前状态表述（原文保留为历史）。重新推进需用户新的明确方向。

## 独立新前端共享路由纠偏（2026-11-07，源码＋离线检查；未启动/未切换）

- 本轮仅动共享路径：`erp-next/router.js`、`erp-next/integration.test.mjs`、`app.js` 的提示接线与本组文档；`modules/**` 未改（masterdata 修复预算已用尽）。
- 缺陷 1：旧 `transition()` 在 `canLeave()` 抛错时 `catch { allowed = true }`，确认失败被当作获准离开，随后 `stop()` 丢掉页面与草稿。现改为 fail closed：保留页面、草稿与“上次接受的 URL”，恢复地址，并通过新注入的 `onLeaveBlocked(previous, target, error)` 上报；`app.js` 在 `#main` 用复用同一横幅的受限提示显示，不再只打 console。
- 缺陷 2：旧实现先按进入时 URL 解析 `next`，await 守卫后再用 `readUrl()` 赋 `activeUrl`，等待期间二次导航会让页面与 URL 错位。现在守卫结算后只读一次当前地址作为目标：等待期间地址再变只进入最终目标一次（先请求的中间目标不会被误进入），地址回到已接受页时不 stop、不重复 enter/请求，拒绝离开恢复到最终接受锚点并丢弃排队目标。
- 聚焦用例（只加这 4 项）：抛错守卫 fail-closed＋提示恰好一次、二次导航只提交最终目标且 `active/accepted/activeUrl` 一致、回到已接受页不重启、二次导航后拒绝恢复当前页锚点。`npm.cmd --prefix .\erp-next run check` 通过；`node .\erp-next\integration.test.mjs` 30/30 通过（只跑这一次；未跑各组套件、未做其他复跑）。
- 各组修复已落定（按组自报，未复跑）：analytics 钻取深链、Top100 对比、分组关键词多页导出＋配对控件（40 项合成断言通过）；admin MCP 实际发布目录与知识维护/引用（契约＋DOM 通过）；masterdata `canLeave` 与三处人员页数组控件挂载缺陷（fake File 预览、无真实 fetch 用例通过）。
- **已知未解决（已被紧随其后的 2026-11-07 后续窄修复取代，保留过程记录）**：`modules/masterdata/goals.js` 约第 650 行仍把日期输入的子元素数组作为 `el()` 的文本参数传入，日期控件不挂载、自定义区间 UI 不完整；该文件修复预算已用尽，本轮未改，不能声称可用。
- **后续窄修复（2026-11-07，本地源码＋离线检查；未启动/未切换/未发布）：** 用户新授权只针对 goals 自定义区间缺陷，取代上条“已知未解决”与本节首条“`modules/**` 未改”的现状表述（历史原文保留）。`erp-next/modules/masterdata/goals.js` 约第 650 行原为 `field('自定义区间', el('div','md-inline',[textInput(from),textInput(to)]))`，而 `el()` 第三参数是文本，两个输入被字符串化；现改为先建 `md-inline` 容器、`append` 两个 `type=date` 输入后再 `field()`，处理器、日期、校验、查询与样式不变，核心 `el()` 与无关代码未动。`masterdata.test.mjs` 新增：容器与两个日期控件挂载及初值、仅改日期不发请求、有效区间应用后请求带 from/to、反向区间本地报错且不发请求。命令：`node --check goals.js`、`node --check masterdata.test.mjs`（均 exit 0），`node .\erp-next\modules\masterdata\masterdata.test.mjs` 一次通过（`masterdata synthetic checks passed`）；同一检查在 scratch 回退该 callsite 后失败（`custom-range row mounted`），确认能捕获原缺陷。未做浏览器或真实接口/服务验证，未跑集成或全套。
- 口径：22 个页面入口“已接入并由共享路由解析”，不等于 22 个已验收等价页面；真实运行/写入/导出/付费/流式/视觉/功能等价/切换仍未完成。无服务启动、真实 API、浏览器、Git、子代理、私有配置读取或服务器操作。详见[迁移清单](../frontend-design/erp-next-migration.md)。

## 独立新前端：22 入口共享外壳与统一代理整合（2026-11-07，源码＋离线检查；未启动/未切换）

- 用户要求共享层整合由 DeepSeek 完成、父代理只读，仅改共享路径，模块目录归各组修复者。新增 `erp-next/routes.js`（24 个导航入口与路由解析唯一来源：22 组路由＋总览＋广告）和 `erp-next/router.js`（DOM-free：先 `stop()` 旧页再 `enter()`；可选 `async canLeave()` 在 `stop()` 前 await，拒绝时恢复“上次接受的 URL”且不发请求；`anchorHistory()` 让页面自写 `pushState/replaceState` 成为新锚点；`popstate`＋`hashchange` 同位置只启动一次；同路由查询串变化先中止再进入；空 hash 与 `#overview` 等价；未知 hash 进 not-found）。
- `app.js` 改为用四个真实工厂创建 22 个页面对象（masterdata 省略第三个 `transport`，走同源 fetch），总览改为 `overviewEnter/overviewStop` 页面对象（查询变化才丢弃旧结果，离开时 abort），`read()` 失败保留 `status/code/detail/context` 供业务模块维持语义（不展示整段可能含秘密的响应体）。`index.html` 引入 analytics/admin 样式（inventory/masterdata 自注入不重复链接），页脚改为诚实表述。`package.json` check 覆盖新增文件并新增 `test` 脚本。
- 代理：`server.mjs`＋新 `proxy-policy.mjs`。原有广告精确清单（含两个锚定详情/分类正则、JEV 360s、翻译 110s）逐条保留；四份 `endpoints.json` 四种形状（analytics reads/mutations、inventory endpoints/pathPattern、masterdata endpoints 且部分 path 是锚定正则、admin pathRegex/upstream）统一为“精确路径或两端锚定正则”，仅真实方法、跳过 NONE、无通配；`/api/...` 5080 保持完整路径（不采纳 inventory 清单“去掉 /api”的说明），仅 `/api/agent/*` 5091，后端只带 `X-Yfn-Local-Key`／Agent 只带 `X-Yfn-Agent-Key`（首个 Agent 请求才读 runtime），不互传不记录；请求体按字节缓冲并保留 `Content-Type`（multipart 边界），上限 JSON 1 MiB／multipart 24 MiB／Agent 消息流 32 MiB；响应管道转发保留状态码/`Content-Type`/`Content-Disposition`/可用 `Content-Length`，二进制不转文本，NDJSON 不缓冲且客户端断开 abort 上游，流式无 30s 上限、其余按端点有界（测试 150s、上传导出 300s、写 90s、读 30s），无自动重试；静态只放行 `erp-next` 内 html/css/js 与 `modules/admin/mcp/catalog.json`（application/json），阻断穿越/反斜杠、`.mjs`/测试/`endpoints.json`/`package.json`/`private`。
- 验证：`npm.cmd --prefix .\erp-next run check` 退出 0；`node .\erp-next\integration.test.mjs` 26/26 通过（真实四工厂恰好 22 id、24 入口解析、首次进入/切换/同路由重启/重复事件去重、canLeave 先于 stop 且拒绝恢复 URL、页面 replaceState 锚定、not-found；代理逐条放行/拒绝、后端 vs Agent 头隔离、multipart 字节一致与 content-disposition、NDJSON 首块先到＋断开 abort、502 无重试、缺凭据 503 不打上游、静态白名单拒绝清单）。测试注入 fetch 与伪 req/res，不启动服务、不联网、不读 private。
- 边界：本轮未运行各组完整套件（analytics 40 合成断言、inventory 6 路由流程、masterdata 挂载/离开门禁、admin 契约＋DOM 报告由各组提供，未复跑、不代称通过）；真实运行/写入/上传导出/付费/流式/视觉/功能等价/切换均未验收。各组进行中的修正（analytics 钻取深链与比较/导出、masterdata 3 处数组控件、personnel 导入）不因外壳接线而完成。无服务启动、真实 API、浏览器、Git、私有配置读取或服务器操作。详见[迁移清单](../frontend-design/erp-next-migration.md)与[工程说明](../../erp-next/README.md)。

## 当前：Agent M6目标/约束首版（2026-11-07，本地启用）

- 用户指定主代理后端、Claude前端，MCP/M7暂缓、不发布服务器。主代理新增knowledge.mjs与6项专项、接sessions/server/pi-runtime；Sonnet 3c69ebbf-f420-43c1-89ef-80ad81f89404完成Agent局部面板/composable/helper/历史快照/API/types/双语及18项专项，原布局/研究附件/图片/Markdown/四工具保持，未改erp-next。契约docs/agent/M6-KNOWLEDGE.md。
- 知识按会话宿主的账户/市场/ASIN/币种精确隔离，private/agent/knowledge.json首次显式写时创建；草稿/确认/修改回草稿/失效追加版本，按调查截止日匹配有效期，同类型同标题重叠冲突拒绝。每消息显式选最多5条最新确认版本，发送前再验，用户消息存完整快照，Pi只收到本轮选入项；旧知识仍可在历史/摘要，提示不得自动当当前规则，真实模型效果未验。不做模型写库/自动学习/语义检索/全局规则/决策复盘。
- 验证：主代理Agent语法52/52离线通过；Sonnet前端Agent199/199、生产/测试类型及一次build通过，仅既有chunk警告。首次新增成功未清表单的问题已修复后复验。主代理读取主要接口/lifecycle接线，未重复前端测试。无浏览器、Git、模型/业务真实请求或私有会话内容读取；用户中途消息仅打断等待，代理继续完成。
- 本地启用：新鲜核对5091 PID16836、空闲与配置计数。首次身份检查因Format输出缺小数秒而拒绝，未停进程；读取2026-11-06T23:33:53.1848800+08:00后精确核对通过，仅停止该进程并启动同入口，后台任务abdf3e6c-5d9f-4752-b7c2-4c3d0e5b974f、PID1184。health200/operatingKnowledge=true，revision2/渠道1/模型1/会话1/running0保持；Vite面板/快照/composable/ChatView四模块200。没有真实知识写入、模型发送、服务器发布或重启.NET/Vite。
- 下一步：刷新/agent，已绑定范围→经营目标与约束→显式加载→保存草稿→确认→勾选发送。M6仅首版目标/约束，完整类别/决策复盘尚未做；模型质量、真实交互/视觉待验。唯一进度PROGRESS.md已更新，地图/说明同步。前轮Sorftime采集修复仍未发布，未重采，不受本轮本地Agent启用影响。

## 独立新前端：广告剩余入口源码落地（未启用/未切换）

- 主代理新增advertising-terms/models/global：词分组/ASIN/关联活动、分开或合并词身份、窗口/排序分页/原始证据检查器、四种只读模拟与前后指标表、翻译缓存优先和显式收费确认、JEV真实选项/原词缓存/显式判断、全局搜索词/投放词/精确关键词/关键词选择/窗口证据。当前页JSON下载接线，未真实下载。
- 详情六子表、预算/词分析页签、ID/来源族、排序/分页URL恢复。核对AdvertisingDetailQueries→Workflow.Report分派，兼容平铺report回显与专属字段，未篡改后端。固定代理白名单接相应GET/POST，模型端点只由用户显式确认触发；本轮无真实模型/HTTP/业务写。
- 最终11生产JS语法及advertising.test.mjs、advertising-workflow.test.mjs通过，含现行report、原词/合并身份门禁、模拟选行、缓存、JEV模型/词集合、取消收费不派发、全局报告入口与详情URL。无浏览器/子代理/Git/服务器/private读取/服务启动；旧frontend不改。
- 仍非全站完成：其他22入口未迁移，完整业务/视觉/真实API/文件/付费验收未执行，不具切换条件。广告源码入口已扩展不等于原页全部字段与全流程等价。详见迁移清单最新节，旧待办以最新实际结果为准。

## 当前：Agent M5缺数根因与Sorftime双Accept本地修复（2026-11-07，未发布）

- 用户授权继续修复，另明确授权单个失败运行最多4条已存响应的服务器只读诊断。先经本地config/终态runs确认暴风机DE的11-06定时运行failed/HTTP_ERROR，再提供TXT，通过严格SSH＋只读事务读取response16–19；无数据库/服务器写入、供应商调用或重采。
- 两ASIN主源卖家精灵HTTP200但内层ERROR_SERVER_INTERNAL/data=null，备用Sorftime均406，明确要求Accept同时含application/json与text/event-stream。M5 noData不是已证实的Agent解析缺陷；主源raw.error_code=null是传输阶段记录，不能当业务成功。
- 仅修collectors/market_traffic.py共享send的一行Accept（原仅卖家精灵双Accept，现Sorftime也双Accept）；已有JSON/SSE解析保持，不改切源/重试/排程/凭据。现有check_market_traffic_transport补竞品Client→Sorftime传输JSON/SSE/406保留/单次调用断言。Agent/前端/.NET/数据库代码未改，erp-next并行工作保留。
- 最终传输专项与竞品专项均exit0（1＋3段PASS）。初次python为WindowsApps占位9009；用项目Python3.11.17后缺tzdata导致原账本用例失败，最终仅临时PYTHONTZPATH使用Git自带标准zoneinfo后通过并恢复环境；未安装依赖或改生产时区/删断言。无浏览器/子代理/Git/无关套件/批量哈希。
- 尚未上传/部署青龙、重采、真实供应商/模型验证，11-06缺失快照未恢复；不能将今天采集伪装为历史。后续发布和付费验证需分别明确授权，M5有数资料/会话附加/模型质量仍待。详见[结果与证据](../diagnostics/agent-m5-competitor-20261107/RESULT.md)，唯一进度docs/agent/PROGRESS.md已更新。下方“未诊断缺数原因”是此前阶段，由本节取代。

## 当前独立新前端：广告URL/分类汇总/预算日证据续接

- 本次用户要求继续未完成项；主代理补advertising-query.js，ads.*隔离已应用筛选/多选/分页/分类/活动书签；进入恢复，详情关闭清理身份，总览应用不覆盖广告参数。详情子表URL态仍未迁入。
- advertising.js增加六分类独立汇总与scope复用/重试/取消；详情预算按需读本/前期配对天数、日花费/预算/来源日期、缺数/零预算/无效日期、最后已知预算和期间比较。advertising-contract.js校验对应回显/身份/币种/时区/指标，代理只新增categories/query POST和budget-usage GET。
- 5个受影响脚本语法通过；广告合成契约/DOM-host URL多选隔离、活动书签恢复、分类和预算入口通过。测试分支一次插错位置已按Read修正，未修改生产逻辑迎合测试；最后URL宿主检查通过。无浏览器/真实API/服务启动/private读取/Git/子代理/服务器/付费。旧frontend不改。
- 下一步：相关词/检查器、模拟、翻译/JEV和详情子表URL态；全模块、真实API/视觉/等价验收和切换均未完成。详见[迁移清单](../frontend-design/erp-next-migration.md)；下方URL/分类/预算仍待为历史结论。

## 当前独立新前端续接：总览图形及广告只读首批

- 用户再次明确授权继续，主代理亲自实现，无浏览器/子代理/Git/服务器/真实API/付费/服务启动；旧frontend未改。
- 新charts.js实现库存余额/分类条形图、广告花费/销售与ACOS双轴趋势，app.js接线保留原表与每日明细。新advertising-contract.js按当前广告types/API/endpoints/common定义响应回显/分页/币种/详情身份和六子表字段校验；advertising.js实现筛选/15指标宽表/全范围totals/比较/状态来源/预算配对摘要/分类列表/排序分页、原生dialog右抽屉及六子表按需查询。关闭或离开取消旧请求。
- server.mjs只加固定只读广告options/list、六分类列表、活动详情/六子表GET，并保留URL search。没有开放词分析/模拟/翻译/JEV或写入。check扩为7生产JS。
- 检查：5个变动/新增JS语法、原21合成契约断言通过；新增advertising.test.mjs契约/缺日数据/DOM-host进入列表→详情→广告组→离开通过。最后币种/覆盖提示修正后，仅重跑app/advertising语法及广告专项通过。中途一次行号误放在成功Edit回执中发现并按Read当前内容修复，最终检查覆盖修复后源码。DOM-host不代表浏览器几何/视觉/真实请求。
- 下一步仍需广告URL态/详情深链接、分类汇总、预算日证据、相关词/检查器、模拟/翻译/JEV及原功能流程逐项迁移。当前广告部分源码，其余22入口未迁移，总览/广告完整等价与真实视觉未验，不能切换。见[迁移清单](../frontend-design/erp-next-migration.md)。下方总览图形待做/广告完全未迁移为此前历史，已被本条取代。

## 独立新前端本批续接：总览部分补齐，未运行/未切换

- 遵守本次附件：主代理亲自实施，旧frontend不改，无浏览器/子代理/Git/服务器/真实API/付费调用。
- 核对当前总览Vue及类型/日期/币种契约后，erp-next新增overview-query.js；app.js接多站点、URL已应用查询/历史恢复、草稿重置/Ctrl+Enter、五币种能力限制、库存各八余额与分类、广告币种和三指标趋势、来源/换汇/queryEcho详情与独立重试。图表增加单点/缺日/原值标题和每日明细；contract.js校验新增库存分类；CSS仅配套新控件/滚动/数字卡。
- 月份首日语义以旧dates.ts为准（firstOfMonth(end)），未改变业务规则；未知币种null与未选择undefined分开，不再无法选中未知币种行。
- 必要离线：4脚本语法及21合成断言通过；最后app.js修正后仅复查语法通过。未做DOM、浏览器、真实请求生命周期或接口验收；未启动5175/重启旧服务。现有静态服务可按.js扩展名提供新增模块，无需改代理白名单。
- 本批未完成全任务：总览库存图形/广告组合图/参考布局仍待，广告列表/详情仍未迁移，其他23入口仍占位。下一步先补完总览源码差距，再按当前广告源字段/筛选/分页/详情身份逐项迁移，不重复要求同一实施授权，不提前切换。动态清单：[erp-next-migration](../frontend-design/erp-next-migration.md)。下方首批单站点/13断言为改前历史。

# 交接记录

## 当前：Agent M5单样本真实只读核验（2026-11-07北京时间，无模型调用）

- **本轮范围：** 用户选择仅做M5已存资料真实读取，指定暴风机/德国DE/2026-11-06。不调用模型、新采集、浏览器、子代理或服务器；未改业务代码、运行测试、重启服务或操作Git，未创建/修改会话或保存附件。
- **实际核验：** 5091监听PID16836，health200/storedResearch=true；Agent research/options200返回2项目。复用现有ResearchClient.snapshot，按原逻辑GET operations/options及competitor-monitoring/products各一次，均200，无重试。精确projectId=`prj_4d133d71d84547eabc85e62d3f25aa97`/DE/2026-11-06；内存资料封装1655字节、2项、available0/noData2/state=empty。B0GGX3TBMQ与B0FJF9462P均enabled=true、EUR，价格/来源日/采集时间null，缺数未当零。
- **日界与限制：** 首次选项businessDate=2026-11-06，读取时间2026-11-06T16:18:22.996Z即北京时间11-07 00:18，快照响应businessDate=2026-11-07；请求date仍为用户选择的11-06，未换日或补邻日。证实单样本真实读取、范围校验与缺数表达；没有可用快照，不能验证有数价格/排名字段、会话附加实操或模型研究质量，未诊断缺数原因。需用户另选确有资料的样本，不自动采集或扫描。唯一进度PROGRESS.md已更新；下节“未读真实快照”为此前实现轮历史，由本节补充。

## 当前：Agent M5已存竞品资料与限流后前端接手（2026-11-06，本地启用）

- **分工与授权：** 用户要求继续Agent，本轮限定已存竞品资料，不接外部MCP或新采集。Sonnet `874601bb-0edc-44c0-938f-0165396c0615`写types/API/agentResearch后429，续接`ade3c877-6c84-47cf-ba57-0df42635b070`再次429且无新增改动。用户明确选择主代理接手并再次要求“你来落地前端”，主代理保留已有成果，完成面板/composable/ChatView接线、文案和测试；后端全由主代理实现。未改并行ERP静态稿或erp-next。
- **后端与边界：** `research.mjs`固定GET本地Vite的operations/options与competitor-monitoring/products，核对精确项目/站点/单日回显；25秒/2MiB/100行/60KB限制，保留原价字符串、零/null、disabled/noData和来源/采集日期，不取图片、不补邻日。新增Agent资料options/attach/detail，按会话私有research/researchData保存，列表不带原文；导入中锁同会话修改/发送，取消/失败不落盘，同内容复用。每消息最多2个当前会话researchIds进入SDK用户消息资料，计入压缩输入估算；原显示文本、四工具和M4内部证据范围不变。未选不自动发送，已发资料可留在历史/摘要，取消勾选不抹除历史。
- **前端：** 主代理新增`AgentResearchPanel.vue`/`useAgentResearch.ts`，显式加载选项、项目/站点不预选、日期单选，Attach才读取保存。新草稿Attach建立空会话并保留模型/经营范围；已存JSON按需展开、最多2份勾选，接受start后清空、发送前失败保留、切会话abort/epoch丢迟到响应。历史消息显示资料标签。修正同日多个旧版本无法确定复用对象时不得选最后一份：只自动选择新ref或唯一匹配，否则用户手选。
- **检查：** Agent语法＋46/46离线通过（7项新增含真实Pi离线选中资料注入/未选隔离/A-B隔离、固定GET、缺数/日期/限额、取消不写、HTTP鉴权）。前端生产/测试类型通过；新测试字典默认导入TS1192已改具名导入，Agent子集181/181通过。最终选择歧义修正后只复查资料6/6及最终`npm run build`退出0；既有Vite体积警告被PowerShell包装为NativeCommandError文字，不是构建失败。日志scratch `m5-frontend-build-final.log`。Vite面板/composable/ChatView三模块200；无全站套件或浏览器。
- **本地启用：** 新鲜核对PID22660/创建时间/命令、running0和rev2/渠道1/模型1/会话1后，仅停止该Agent进程；后台任务`81a93df4-479f-445a-bcb9-7f78f5440660`启动PID16836。health=ok/stage=M2/storedResearch=true/advertisingAdvice=true、配置会话数量保持，旧会话research0/rawResearchExposed=false；回执scratch `m5-activation-before.json`/`m5-activation-after.json`。Vite/.NET/服务器/私有配置未改；无真实竞品选项/快照读取、模型调用、Git或采集。真实资料/模型质量/新面板视觉待验，M5.1外部MCP未接，M3/M4质量不因本轮通过。契约`docs/agent/M5-SAVED-RESEARCH.md`，唯一进度PROGRESS.md。

## 当前：独立 ERP 新前端首批源码（2026-11-06，未运行启用）

- 用户确认“独立新前端、逐模块迁移、核对后替代”，本轮不调用子代理/浏览器、不操作Git/服务器/服务。新增`erp-next/`独立 Node/HTML/CSS/JS，无旧`frontend/src`或静态演示稿的源码导入；保留旧前端及全部现有功能。设计沿用深蓝侧栏/浅色业务台，真实数据不得套用静态稿虚构的商品表或成本图。
- 首批只读范围：`GET /api/sales/options`、`POST /api/overview/query`、`POST /api/ads/overview/query`。Node5175本机代理仅放行这三条并在服务端读取现有private本机预览Key（本轮未读取真实文件或启动代理），不发Key到网页；总览保留来源与请求回显、币种转换说明、数值状态和部分覆盖、销售与广告各自请求/取消、库存两个当前快照不随销售日期变化。仅站点单选，原多选待迁移。
- 定向验证：`npm.cmd run check`的3个JS语法通过、`contract.test.mjs`最终13项合成契约断言通过（含合法空状态与畸形列表拒绝）；核对无旧前端/静态稿导入与无采集/保存/模型入口。未启动新服务、未向真实业务API请求、未做浏览器或原页字段/表格/编辑等价核对。其余23个导航入口明确未迁移，广告活动列表与详情也未迁移；不能把新工程称为替代版或切换默认入口。下一步按[独立工程说明](../../erp-next/README.md)逐模块确认接口和列、状态/错误/读写门禁，再按用户授权核对切换。

## 当前：ERP静态稿基本方向获肯定后的细节打磨（2026-11-06）

- 用户反馈“基本差不多，很多细节没到位，再打磨”；不视为生产替代授权。本轮先续接Claude再用新会话收窄CSS任务，两次均无工具动作/文件变化，分别停止；主代理随后仅编辑静态稿三份CSS，不改HTML/JS/原应用。
- 保留深蓝图标导航、白色圆角卡、趋势/环图、宽表和固定详情；改KPI按五/四/三/二卡与断点排布、标签和涨跌两行对齐/迷你图让位，长导航文本不再截断、品牌badge不被通用span覆盖、32–34px控件、金额不逐字拆开/数字右对齐、商品列最小宽度、图例金额对齐、抽屉双列指标及安全区页脚。
- 用已安装PostCSS解析三份CSS通过；scratch `check-erp-detail-polish.cjs`与`erp-detail-polish-before/`比较确认只改三CSS，HTML及七JS不变。没有哈希扫描、JS/DOM重跑、生产构建、浏览器/Git/服务或服务器操作；记录与README随后更新。仍不宣称真实像素/响应式视觉通过，待用户审阅。

## 当前：ERP静态稿按两份HTML参考重做（2026-11-06，视觉待用户确认）

- 用户明确否定上一版与参考不像，继续授权Gemini和Claude修改独立静态稿。重新读取本次saas_erp与DeepSeek HTML，纠正此前擅自禁止深色侧栏/图表的方向；原项目生产代码不动。
- Gemini先重写图标导航/店铺区/顶栏HTML；长任务后续停滞，停止后保留成果，另一次小任务完成`reference-shell.css`。Claude续接完成`reference-overview.js/.css`五KPI/组合图/环图、6商品图文宽表/搜索筛选排序、底部三卡和固定覆盖式抽屉，并接入28路由、移动菜单/范围标签、广告SP/SB和复盘队列、销售运营趋势及库龄分布。父代理只修外壳子菜单误用胶囊与40vh旧规则冲突。
- Claude报告7个JS语法通过，真实脚本在scratch `render-check.js`简化DOM中62项通过（包含28视图与本地筛选/抽屉关闭/返回/队列/菜单）；父代理读取实际脚本和断言范围，未重复运行，独立核对10个CSS/JS引用存在、28唯一入口及脚本顺序。固定SVG常量使用`innerHTML`，没有用户输入拼入；新稿不能沿用旧“无任何innerHTML”的结论。无浏览器、截图或真实业务验收，不把模拟DOM当像素、键盘或视觉一致性证明。
- 修改范围仅静态稿与交付记录，无Git/新依赖/业务接口/生产构建/服务/服务器操作。改前样稿副本在scratch `erp-reference-revision-before/`，旧素白稿视觉结论被本节取代；[新稿说明](../frontend-design/erp-rebuild-draft/README.md)列明参考对应结构。用户认可前不实施生产替代。

## 当前：Agent M4只读证据绑定建议（2026-11-06，本地启用）

- **范围与分工：** 用户要求继续Agent后续；主代理限定M4证据绑定建议，本次不复验已做的页面，不触发真实模型/经营查询/广告写/浏览器/Git/服务器。Sonnet沿现有前端分工续接`401252d6-ef0f-490e-a1e7-e22fcd60c8b7`，仅Agent前端，英文契约`docs/agent/M4-CONTRACT.md`；并行ERP静态设计原文件和记录保留。其报告提到的Git误用是上一界面轮历史，本轮未再运行。
- **后端：** 新`agent/src/advice.mjs`定义六类建议方法与单个agent-advice围栏解析（最多8条/块32768字符）；仅成功完成且绑定经营范围的最终回复可出卡，主证据必须为本会话同scope的business_advertising，objectKey精确唯一匹配children，按kind限制层级，复制完整identity/labels，关联最多3个同scope上下文证据。shared/unknown关联、partial/分页、归因、缺源币/匹配类型/保护词/竞价预算/盈亏目标等警示不伪造业务规则。整批拒绝非法/外来/重复对象引用，原文和adviceIssue保留；失败/停止/输出上限不出卡。sessions按Message保存可选advice，SDK原回复保留；普通对话原累计文本语义保持，无新HTTP/流帧/第五工具。健康新增advertisingAdvice标识、stage仍M2，不冒充M4业务质量验收。
- **前端：** Sonnet新增`agentAdvice.ts`/`AgentAdviceCards.vue`，types/API解析旧字段缺失为[]/null，完成消息附只读待复核清单及展开精确身份；主/上下文证据沿现有toggleEvidence读已存副本，不重查广告。流式只隐藏保留标记元数据，不在浏览器解析为卡；最终无效原文仍显示。Markdown/图片/范围候选/模型/停止/压缩保留，无执行/保存审核按钮或新依赖。
- **检查：** Agent首次语法/38项通过；主代理收窄普通聊天保存条件并新增原显示语义断言后，`node --test agent/tests/m1.test.mjs agent/tests/m3.test.mjs agent/tests/m4.test.mjs`20/20（M4共8）通过，两个变更服务文件语法通过。实际Pi离线5模型步骤完成活动→组→投放→搜索词→建议，严格四工具、跨会话隔离/保留null与警示/同名不同身份验证；无真实供应商。Sonnet前端`--only agent`175/175、生产/测试类型及一次build通过，仅既有chunk提示，未跑其他套件。主代理只读核对字段/保存证据动作及Vite三模块200。
- **启用：** 新鲜只读预检rev2/渠道1/模型1/会话1/running0，核对5091当前PID15860、创建时间与精确node入口后只停该进程；同源码入口后台任务`9ffb0ccb-300f-472a-a005-cef3146b2e4e`启动PID22660。health=ok/stage=M2/advertisingAdvice=true，原配置和会话计数保持。Vite/.NET/服务器/私有设置未改；回执scratch `m4-activation-before.json`与`m4-activation-after.json`。
- **剩余：** 真实模型是否能生成正确结构化引用、有用建议/避免误伤、所有站点/日期/层级及建议卡浏览器视觉未验；证据绑定只证明来源对象存在，不证明判断正确。M3真实调查也未借本轮勾选通过。用户可在绑定ASIN后提问广告分析并检查待复核卡；不执行真实广告操作，服务器仍未发布。
## 当前：独立 ERP 静态设计初稿，等待用户确认（2026-11-06）

- **范围与分工：** 用户禁止在原框架修改，指定Gemini重做完整静态初稿、Claude随后打磨；不是本轮替代现有系统。Gemini先纠正早期通用制造业ERP误稿，再按互不冲突的新文件分批实现跨境运营五组导航和28个静态视图；Claude只在新目录补独立样式、窄屏与本地行检视/复盘切换，并删改无依据的业务推断。主代理只修首页ACOS/TACOS与原币“业绩目标”两处误导文案。所有文件在`docs/frontend-design/erp-rebuild-draft/`，原`frontend/`/后端/采集/服务/服务器不动。
- **验证与边界：** 主代理最终检查6个JS均`node --check`成功，28个唯一导航入口=4个主脚本视图+24个注册视图，无缺页/重复；7个本地CSS/JS引用全存在，脚本未发现`fetch`/XHR/本地存储/`innerHTML`赋值。全部数据虚构，导出/保存/采集/模型均不执行；只演示导航、广告行检视和复盘队列。无浏览器（用户禁止）、截图、生产构建或真实业务验收，视觉效果与未来完整替代仍待用户确认及另行授权。详见[初稿使用说明](../frontend-design/erp-rebuild-draft/README.md)。


## 当前：Open WebUI式Agent本地改版与浏览器局部验收（2026-11-06）

- **授权和分工：** 用户明确允许改版后用浏览器检查本地`/agent`的宽窄屏、Markdown及HTML预览，参照Open WebUI或AffectUI；本轮复用现有Vue/Element Plus，无引入整套新库。Claude Sonnet前端续接`5636ce30-04c5-4ed2-954b-adfff9d1240d`仅改`AgentChatView.vue`、`AgentTopBar.vue`、`agentWorkspace.css`、`agentMarkdown.css`和Agent展示测试；父代理负责浏览器和文档。不改Agent服务、API/类型、ERP业务页或私有配置，无模型发送、业务写/采集、服务器操作。
- **实现与检查：** 顶栏显示当前模型名/渠道/思考状态，点开同一模型选择弹层；侧栏日期分组与突出新会话、主阅读列780px、用户气泡/助手Markdown及固定输入区；移动端抽屉/顶部按钮。保留原范围候选、手动范围、图片/证据/压缩、流式停止和显式HTML隔离预览。Sonnet报告Agent专项138/138、生产及测试类型检查与一次build通过，未跑全套；Sonnet收尾误执行一次只读`git diff --stat`，无写入，违背本轮无Git约束且使其最终命令链退出129，不能隐瞒。父代理没有操作Git或重复套件。
- **实际浏览器：** 本地`/agent`加载旧会话，真实3条助手回复按Markdown显示。1024桌面侧栏272px/阅读区无外层溢出；1440同源iframe侧栏272px/阅读列780px/输入区对齐无溢出；390同源iframe顶部模型/菜单/发送可见，抽屉开合、模型弹层宽374px位于视口内、页面无横溢。内存演示不写用户会话：Markdown标题/列表/表格/HTML代码块实际挂载，正文16px/28px；预览前0 iframe，显式点击后sandbox为空的iframe创建、宽窄屏在边界内，关闭后0 iframe且源码恢复，父页contentDocument=null。浏览器控制台仅Vite连接信息。演示与测试iframe均移除，浏览器停在正常`/agent`；未点击发送、设置保存、范围加载或真实模型。
- **限制：** 浏览器截图两次各30秒超时；可访问树只显示预览iframe本身，也不展开一个普通对照iframe，因此未独立看到HTML画布内部像素文本，不能称预览画面或CSP/沙箱完整行为已通过。上述1440/390为同源iframe CSS视口，不是真机。用户尚未反馈新版观感，M3真实经营调查/追问未验；服务器未发布。此节取代下方“本轮未做浏览器”的旧Agent界面状态，不覆盖旧业务发布事实。

## 当前：Agent对话可读性与Markdown/HTML隔离预览（2026-11-06，仅本地）

- **用户纠正与分工：** 上版Agent界面被明确评价为过丑、不可读，缺Markdown和HTML预览；本轮以ChatGPT/Gemini/Claude/DeepSeek的对话模式为功能参考，不复制品牌素材。前端由Claude Sonnet续接`ef63d0c4-7e3e-4e69-86ca-4b89377c5a4a`实现；主代理仅核对源码/本地供应并同步文档。无浏览器、Git、服务器、付费模型、业务API写入/采集或私有配置操作；Agent5091及.NET不改不重启。
- **实现：** `AgentChatView.vue`与Agent局部CSS更新会话日期分组/新建入口、居中约820px助手回复、16px/1.75正文、头像/复制、输入区与窄屏停止键。历史与流式助手消息接`AgentMarkdownView.ts`→`agentMarkdown.ts`安全树与Vue文本节点，常用标题/列表/引用/表格/行内与围栏代码、可复制代码、仅http(s)/mailto链接；用户消息/思考/证据保留纯文本，Markdown图片不自动下载，原会话/范围候选/模型选择/停止/证据/压缩/图片接线保留。`AgentCodeBlock.vue`的HTML/HTM仅在完整且非流式/限额内显式点击后装载`AgentHtmlPreview.vue`；源码/预览、宽度/刷新/关闭，`agentPreview.ts`双层srcdoc隔离sandbox+限制资源的CSP、脚本默认关且可显式开启，无v-html/innerHTML。无新包或后端改动；设置页仅共享顶栏配色。
- **验证与限制：** Sonnet执行`npm.cmd run typecheck`、`typecheck:tests`、`node tests/run.mjs --only agent`135/135（含新会话/Markdown/XSS/HTML预览专项）、`--only erp-presentation`41/41、`--only shell-navigation`31/31、`--only diagnostics`25/25、`--only anomalies`108/108、`npm.cmd run build`均成功，仅原有chunk体积提示；未跑整套。主代理只读核对历史/流式Markdown及预览不进父页面的接线，Vite对应四个源码模块HTTP200。**未做浏览器视觉、iframe沙箱/CSP实际执行或用户接受测试**；预览双层框架对导航的限制仅有源码意图与离线断言，显式脚本可能占用浏览器CPU。Markdown为常用语法子集，非完整CommonMark，不支持脚注/公式/图表/引用式链接/代码语法高亮；外部资源预览不加载。此前纯文本和旧布局已由此轮源码取代，M3真实模型经营推理与浏览器验收继续待办，服务器未发布。

## 当前：经营诊断ASIN→Agent待确认范围候选（2026-11-06，仅本地）

- **范围/分工：** 用户要求继续Agent后续，前端仍交Claude Sonnet，续接`4dd54a56-d9cd-4226-8b19-fd094a0f314a`；主代理只核对必要契约/源码与状态。只做M3.1诊断页到独立Agent的候选跳转，不涉及其他业务页面、Agent服务/业务SQL/采集或真实模型调用。未用浏览器/Git/服务器/私有配置，未重启服务。
- **实现：** `BdAsinWorkspace.vue`仅在单ASIN响应已加载且identity/queryEcho/请求的账户、市场、ASIN、日期、币种一致时显示“用 Agent 调查”；使用响应实际截止日和已应用币种生成五字段候选。`agentCandidate.ts`严格解析URL单值、ASIN/日期/币种/身份格式；Agent页只显示未验证提议，用户显式点击才读真实店铺选项，以精确账户+市场/截止日/币种核对，再显式确认到**新草稿**。URL不能直接授予工具权限；首次发送时5091仍按已发布店铺选项核对；已有消息/旧会话不被修改。非法/跨店/超日/币种不支持显示拒绝原因，迟到响应按token忽略；没有预填并自动发送调查问题。
- **验收边界：** Sonnet报告`--only agent`81/81、`--only diagnostics`25/25、`--only erp-presentation`41/41、`--only anomalies`108/108、生产/测试类型检查及build通过，`frontend/dist`由其构建更新；未跑全站套件。主代理读实际链接生成/显式确认/不改旧会话源码，只读Vite三个新模块HTTP200且含标识；未检查真实浏览器、店铺选项或后端建会话，也未进行真实模型M3调查和追问。Agent5091、原配置/会话和.NET未动；没有服务器发布。M3.1离线接线已完成，M3.2/3.3真实质量与M3.4用户试用继续待验；唯一动态进度`docs/agent/PROGRESS.md`。

## 当前：Agent独立对话工作区与M3调查方法（2026-11-06，仅本地）

- **范围和分工：** 用户要求先读项目要求，按Agent进度续建，并把“智能体对话”收为一个入口，跳到不同于ERP风格的独立界面；前端指定Claude Sonnet。主代理仅Agent方法/文档与本地切换，Sonnet `4a6ae984-f2e5-4cdc-9fca-fa6868ff8fc7`仅Agent前端/必要路由导航及专项。无Git、浏览器、服务器、采集、业务写或真实付费模型调用；保留并行页头/Top100文件变更。
- **方法：** `agent/src/pi-runtime.mjs`只对绑定真实单店/ASIN/日期/币种的会话注入销量下降方法：先核对recent7与previous7不重叠基准/覆盖，不把基准0/负/未知算百分比；按问题再选利润/当前库存或精确广告父级证据，支持保利润/清库存目标，事实/解释/反证或缺口/建议及证据ID/诊断核查入口分开输出。普通聊天与probe不带方法；四固定只读工具、会话/证据存储、错误语义及原.NET未改。这是方法指令，不是新业务规则或真实模型可靠结论。新增`agent/tests/m3.test.mjs`用真实Pi SDK+离线响应验证三入口隔离；新增单项1/1、Agent全部31/31含语法通过。
- **界面：** Sonnet将`/agent`和`/agent/settings`以route meta从AppShell分离，运营仓只留Agent一项，设置页从Agent顶栏进入，左上角返回工作台；会话历史/窄屏抽屉、紧凑模型/范围面板、输入图片、流式进度/停止、可展开保存证据及压缩状态保留。`api/agent.ts`与`types/agent.ts`未改。新增独立局部CSS、顶栏/返回路由辅助与专项；没有品牌素材或新依赖。Sonnet报告Agent64/64、ERP展示41/41、导航31/31、复盘36/36、业绩94/94、异常108/108，以及typecheck/typecheck:tests/build通过；其新字典键修复了上条并行页头任务构建缺键阻断，旧失败记录保留为当时事实。主代理只读核对两路由仅Agent绕过外壳、关键控件与Vite三个源码模块200；未打开浏览器，真实响应式/视觉未验。
- **本地启用与后续：** 切换前经本地Vite代理只读核对rev2/渠道1/模型1/会话1/running0，核对5091真实进程命令/PID26732后只停该进程，启动相同源码入口为PID15860（后台任务`69554c12-14de-474f-aedd-93df22cf7962`）；health200、M2/压缩true及配置/会话数量保持。Vite/.NET及其他服务未重启，私有配置未读取或重写。下一步由用户刷新`/agent`，显式绑定范围后用真实模型试有数/缺数/歧义/中断/追问；业务诊断页自动携带可信范围仍未实现，M3未整体验收。服务器发布仍需另次授权；详细待办见`docs/agent/PROGRESS.md`。

## 当前：全站页头压行、运营范围去左栏与Top100父体榜单（2026-11-06，仅本地源码）

- **范围：** 用户否定“左项目/站点、右业务内容”和标题/子标题/页签、ASIN/品牌/变化强制拆多行。清点业务入口：项目/站点`#master`只在OperationsView，AgentChatView的`#master`是会话历史而非业务项目导航；其他页的`#aside`是分析证据。共享PageFrame默认inlineTabs，标题、范围说明、context与模块页签同头，空间不足才折行；OperationsView项目和站点改页头紧凑下拉，保留选择路由与项目创建/编辑，顶栏及市场范围条/Top100范围文字去重，业务查询/写入动作不变。
- **Top100：** rankMovers不再按每个子ASIN占一个Top10席位：有效父ASIN为榜单身份、同日选最靠前的真实小类名次，两日按父体比较；无父体按子ASIN，未知排名不按缺席/101伪造。原明细表及逐子体变化、完整快照比较和缺数告警保留。T100Movers缩略图/父ASIN/品牌/新进或跌出＋前后名次/方向名次单行显示，移除数据条，窄宽在榜单内部横向滚动；两语说明同步。
- **验证：** `--only operations-top100` 63/63（含5子体同父只占一席及组件渲染）、`--only erp-presentation` 41/41、`--only shell-navigation` 31/31、`--only tabs-sticky-presentation` 35/35；`npm.cmd run typecheck:tests`通过，`node node_modules/vite/bin/vite.js build`退出0，只有既有chunk提示。`npm.cmd run build`的生产vue-tsc失败：未修改的AgentChatView/AgentTopBar引用`agent.shell.*`缺字典键共10条TS2345，未擅自修Agent或称完整构建通过。没有浏览器/服务操作/真实点击/远端发布、Git/子代理、后端/数据库/采集/依赖修改；源码/构建与页面真实几何分开，需用户另行授权浏览器才可视觉验收。此节取代下方原左栏、ASIN榜单和默认多行结论，不覆盖旧版本发布事实。

## 最新：Agent自动压缩、会话隔离与M2核心只读工具（2026-11-06，本地启用）

- **范围：** 用户询问自动压缩/会话独立并要求继续推进；本轮限定补压缩和M2核心工具及必要前端。主代理实现后端；沿既有授权续接Sonnet前端c258cfab-83ff-404f-984c-2bc0f7a82a0f，英文契约`docs/agent/M2-CONTRACT.md`。无浏览器/Git/服务器部署/远端命令/付费模型/MCP/采集/业务写/大批哈希或额外审计。
- **压缩：** 新`compaction.mjs`按模型contextWindow和输出预留计算触发点（通常50–80%）/近期保留量；Pi内置自动阈值/溢出处理，另在长新输入或模型切换前检查并调用原生compact。使用当前模型、摘要输出最多min4096/maxTokens，计入120秒/8步骤；stop同时abortCompaction和普通运行。存SDK压缩entries与metadata，完整聊天/图片/证据不删；无损/无限记忆不保证，图片细节可能需重新附图。失败后不继续发旧超限上下文、不把上一轮答案当新答案。原生溢出允许一次压缩续接，普通供应商错误仍不自动重试或换源。
- **会话：** SessionManager使用当前会话ID与entries副本；消息/模型选择/businessScope/摘要/evidence均独立。渠道列表共享但默认只影响新会话，不是多租户认证。旧记录缺新增字段按null/0/[]读取，不重写历史。创建/选择变异异步核对范围，scope已有消息后409锁定，模型只允许改自身选择，不能用参数改经营范围。
- **工具与证据：** 新`business.mjs`固定调用本地Vite5174 `/api/business-diagnostics/options|asin|advertising`，沿既有代理到.NET，无读取DB或后端Key、无SQL复制。真实店铺/默认日期/币种选项校验；单ASIN绑定后注册business_asin_overview、business_sales_windows、business_inventory、business_advertising，普通聊天空工具、probe仍独立。每轮12读取、页最多50、响应2MiB、模型单证据120KB，超限明确失败；同轮ASIN证据复用，不把分页相加当总计。广告父级由已读drill证据允许，不任意campaign/group；数字字符串/null/覆盖/共享ASIN/当前区域库存语义保持。成功证据按UUID与scope/query/time/source存当前会话，GET会话/evidence只读已存副本，不跨会话、不再次查询。
- **真实接口修正：** 有界样本首先发现广告无顶层windows，随后发现campaign/adGroup的targetFamily等echo为空；Read实际DTO/Echo后按层分别校验，不放宽账户/市场/ASIN/日期/币种和适用父级。夹具相应修正；初次失败原记录保留，不把错误当缺数。最终仅复查广告两层，活动count2/total10 complete且分页truncated，组count2/total4 partial且truncated，金额/覆盖仍后端权威。销售/库存已先读取通过，未重做已成功样本；选项20店，样本jijia-main/49/B0DHN79DMW/2026-11-05/original。没有真实模型推理。
- **前端：** Sonnet只改Agent types/API/helpers/ChatView、双语字典与专项测试；显式加载范围、空会话绑定、已有消息只读范围、普通/经营两种提示、自动整理状态/次数、证据列表/安全本地诊断链接/展开保存证据。原模型/图片保留，无代理/路由/导航/依赖/全局样式更改。报告前端54/54（新增22）、typecheck/typecheck:tests和一次build通过，仅既有chunk警告；无浏览器和全站套件。本地scope/evidence迟到请求按会话上下文隔离，选项错误不阻断普通聊天。
- **检查与启用：** 首次Agent本模块29/29及语法通过，随后实际契约与错误分支修复后M2最终8/8（摘要压缩/后续恢复、失败/停止不伪摘要、A/B历史隔离、范围/父级校验、SDK真实工具循环+离线供应商）。读取当前配置摘要revision2/渠道1/模型1和会话1/running0，核对5091实际命令后只重启18044→26732，后台任务b5a2941b-adcc-4a71-9b25-16c63208c0b6；原前端/.NET/服务器不动。新健康M2/businessToolsConnected/autoCompaction=true、真实options20店/2026-11-05/Asia/Shanghai可读，原配置/会话数量保持，旧会话scope=null/compaction0/evidence0。health说明适配器存在，不代表每次业务查询完整。
- **交付限制：** M2本地实现/有限真实只读核验完成，不宣称模型经营分析或全范围验收。真实长会话压缩质量、实际模型工具选择、浏览器视觉与M3完整调查方法待用户试用；MCP/知识/巡查与服务器发布未展开。回执`tmp/agent-m2/verification.json`，scratch `agent-m2-check.log`/`agent-m2-final.log`/`agent-m2-ad-live.json`/`agent-m2-local.json`；进度PROGRESS单源，README说明额外摘要调用和数据发给当前模型的边界。

## 最新：Agent模型目录/参数建议/图片输入（2026-11-06，本地已启用）

- **范围与回执：** 用户要求渠道可获取/选择模型、图片输入、DeepSeek/Claude/Codex参数建议，并反馈普通对话已自行测试正常；该反馈只代表其实际聊天，不扩成所有协议/工具/思考/图片验收。延续本模块Sonnet前端分工，resume上一代理后本轮ID133850e2-3e11-427a-aade-6a1fa6b9653d；英文契约`docs/agent/M1-MODELS-IMAGES.md`。无浏览器/Git/服务器/业务库/模型推理/MCP/大量哈希或审计代理。
- **后端：** 新增`model-catalog.mjs`的显式POST models/discover与本地GET models/recommendation。目录OpenAI Bearer /models、Anthropic x-api-key /v1/models，最多5页/500项/15秒、每页2MiB，截断明确，失败不重试/切源；草稿Key不落盘，旧Key只可用于相同渠道ID/规范化地址/协议，地址变化需新Key。固定Pi1.5.0三家API目录精确匹配（不使用Codex OAuth订阅目录），来源标签与npm版本链接、目录容量/输出上限与本应用16K建议区分；未知不猜，推荐不改真实模型ID或思考设置。官方只读资料获取不能完整证明最新限额（OpenAI403），因此明确为版本化目录参考，不冒称官方实时推荐。
- **图片：** 新增images校验模块；模型supportsImages旧值缺失默认false，保存时省略保留已有true，显式开关可改。PNG/JPEG/WebP纯base64、文件签名、4张/单5MiB/总10MiB；消息HTTP15MiB。`session.prompt(...,{images})`/model.input真正启用图片，关闭SDK自动缩图以保持已限额输入；图片随private会话及SDK历史保存，不发外部OCR/不抓远程URL/不支持SVG/PDF。图片或历史含图时必须图像模型，纯图可发送，跨协议历史仍保留；不静默丢图。
- **前端：** Sonnet只改既有Agent types/API/views/helpers及双语字典/专项测试，无路由/导航/依赖/全局CSS/代理更改。显式获取、可筛选多选加入草稿、去重且最多50模型、修改地址/协议/Key取消旧请求；手填和推荐来源保留。推荐显式应用只改上下文/输出/图片能力，仍需保存。聊天上传/粘贴/预览移除/纯图/历史，预发送失败保留、start后清草稿，切会话隔离FileReader迟到结果。
- **验证：** `npm --prefix agent run check`22/22及语法通过；新增7项目录/推荐/格式/保存/本机HTTP，既有三协议SDK用例加入真实图片请求断言、跨协议图片历史保留。供应商皆假fetch离线夹具，仅临时loopback HTTP；无付费请求。Sonnet报告Agent前端32/32（新增17）、typecheck/typecheck:tests和一次生产build通过，仅既有chunk提示；未跑全站测试或浏览器。主代理有界核对字段/调用及Vite新Vue模块200，非视觉验收。
- **启用与保全：** 通过本地只读摘要确认用户revision1/渠道1/模型1/会话1、running0；核对当前5091进程命令后只重启25208→18044，后台任务0ce41af5-de3a-4280-825f-288e5492dee4，原前端/.NET/服务器不动。重启后3个本地推荐200，配置版本/数量/会话数量保持；未保存覆盖用户渠道、密钥、默认值或历史。没有真实调用discover/send，仅目录本地推荐和配置/会话摘要GET。
- **边界与下一步：** 本轮源码/本地启用无阻塞；用户刷新`/agent/settings`获取模型/显式应用建议并保存，支持图片模型可在`/agent`上传或粘贴试用。真实列表接口和图片理解未验；旧目录元数据可能与渠道不同、未知ID手填；M2业务工具/自动压缩/服务器发布未展开。进度单源PROGRESS.md已更新，回执`tmp/agent-models-images/verification.json`，检查日志scratch `agent-models-images-check.log`。本条取代下方M1渠道0/纯文本历史现状描述，不抹掉原检查边界。

## 最新：Agent M1本地模型设置与会话（2026-11-06，真实API/浏览器未验）

- **授权：** 用户明确开始M1，指定Claude Sonnet前端设计实现；禁止浏览器、无关优化/测试、大批哈希和过度审查。主代理实现独立Agent，Sonnet代理303420ad-bd9c-41a9-96a8-5c993869da9c仅前端，英文契约/沟通；无审计代理。无Git/服务器/数据库/采集/MCP/真实模型调用，不复用翻译/JEV密钥。npm官方元数据/包下载仅依赖准备。
- **依赖与后端：** 独立固定Pi coding-agent/pi-ai1.5.0，Node24.20.0；新增src/errors/storage/settings/pi-runtime/sessions/server/main与prepare/check脚本。配置原子保存+revision409、Key固定掩码/空值保留、三协议基址规范化；默认只影响新会话，旧选择失效不切源。SDK显式空ResourceLoader/工具白名单、内存凭据与禁网络目录刷新；普通对话工具为空，显式test仅安全probe。private/agent保存会话和SDK entries；运行中切换409，停止/断流取消，重启中断不重放，NDJSON最终done替换临时展示。
- **范围与限制：** 无金额预算/自动重试/备用渠道；120秒8步、probe60秒4步；auto不发额外思考字段，effort/DeepSeek/Anthropic budget/adaptive映射见README，不称自动识别能力。自动压缩关闭，长对话上下文超限显式失败；没有M2经营数据、Skills、MCP、知识库或巡查。SDK价格占位不展示为真实零费用。
- **前端与接线：** Sonnet新增types/agent.ts、api/agent.ts、views/agent三Vue与agentModel.ts、两语言字典及专项测试，只改必要router/navigation/i18n。设置`/agent/settings`，基础会话`/agent`，无原翻译/JEV页面和依赖改动。主代理改Vite专用`/api/agent`代理5091并Node侧附加独立Key，原/api到5080保持；此代理仅本地，正式服务器仍需单独网关方案。并行前端导航更新保留，其他会话测试/浏览器不充当本轮Agent证据。
- **检查：** Agent本模块语法/15项通过（4骨架+11M1）；最后地址一致性/思考参数补充后M1子集11/11。真实SDK+离线HTTP夹具验证三协议流和实际思考字段、probe后续轮、跨协议历史、取消及脱敏；临时本机HTTP验证鉴权、保存不调用模型。首轮5项失败因错误赋值agent.streamFn未进入正式传输，改provider注册streamSimple修复；假域请求仅连接错误，没有真实供应商/Key。Anthropic端点断言改核对pathname，保留SDK查询参数。Sonnet报告前端15/15、typecheck/typecheck:tests和一次生产build通过，仅既有chunk警告；本轮未跑全站套件/浏览器。其观察到的旧导航断言问题后由另一会话处理，本轮不重复测试或认领结果。
- **本地启用：** prepare只创建独立内部Key，模型0条；核对本轮旧Agent命令后仅重启19268→25208，后台任务91630093-3723-4ff6-a86a-62fe2dc211bd，监听127.0.0.1:5091，非Windows自启服务。原.NET未重启；Vite已提供代理与页面。健康/空配置/空会话200、直接匿名401、两HTML和Vue模块200，重启后空配置再次200。没有真实Key保存/供应商调用或视觉点击验收。
- **交付：** 本地源码/服务和定向检查无已知阻塞；M1.1–M1.4完成，M1.5真实渠道/M1.6浏览器待验。用户可在页面填写并显式测试；M2与服务器发布不自动开展。唯一进度`docs/agent/PROGRESS.md`，接口`M1-CONTRACT.md`，使用`agent/README.md`，回执`tmp/agent-m1/verification.json`，scratch有agent-m1-check/final日志。本轮无保护哈希扫描，不沿用M0的969字节证明作为本轮证据。

## 最新：Sonnet按原版基准修正前端（2026-11-06，本地）

用户否定上一轮配色/字体/表格底色/导航重组与过度分行，明确要求Sonnet实施。代理787cf2fa-3dc3-4d8b-a36b-52e8aab19463完成生产打磨，续接fb76f60a-eff5-489d-a4bf-1007c69a9d30仅同步并行Agent新增路由测试。恢复原五组及顶部同级快捷导航、原色彩字体、安静白底表格、紧凑筛选与广告inlineTabs；主代理浏览器发现日期仍350px，修实际EP wrapper后220px。1440页头一行/筛选两行、1024正常页、390无外溢，未截屏审阅或全站逐页重验。最终921测试/190套件全通过、测试类型与生产build通过；Vue脚本仅TopBar/NavRail/PageFrame变化，业务保护0违规。并行Agent router/i18n变化保留，不能回滚。561文件新基线及日志scratch `sonnet-erp-polish/`；旧559不可覆盖。无本轮服务器/后端/数据库/业务写/采集/付费；详情[Sonnet打磨记录](../frontend-design/saas-erp/SONNET_POLISH.md)，取代下方七域视觉结论但不覆盖其他会话事实。

## 最新：Top100 上游错误诊断与授权今日重采（2026-11-06 15:16 +08）

- 先经用户授权只读查38条近期运行，确认11-05五站完整成功，11-06 09:00–09:02五站HTTP200但业务 `ERROR_SERVER_INTERNAL/服务器内部错误/data=null`；参数/类目/接口与昨日日首页相同，凭据记录ID相同（未验证秘密字节），当前两个脚本哈希与此前发布一致。无商品可离线恢复；笼统契约错误来自采集端业务错误映射。
- 用户随后明确要求重采今天。预检无开放请求/今日快照；服务器loopback `POST /api/operations/top100/refresh`沿既有青龙119链，先DE成功再ES/FR/IT/UK，每站一次、无重试。五个run均completed/无错误，2026-11-06完整快照分别208/179/207/186/181条，实际core明细数相等；12页供应商请求全部成功，账本12 request/estimated。
- 15:16:50只读快照列表API五份ID/日期/数量核对通过，无未结束Top100请求；今日手动5、早上失败5、昨日快照5。DE数据库instance_id为空，未宣称实例绑定已验；使用精确run/request的raw证据、采集器终态及发布快照证明业务成功。
- 命令每步提前提供本地TXT并核对回执；本地intent与DB当日手动/快照守卫避免重复，未部署、改业务源码/凭据/配置/排程、重启、Git、浏览器或子代理。今后稳定性未验证，错误提示改进未实施。命令及完整结论[RESULT](../diagnostics/top100-20261106/RESULT.md)，脱敏回执`tmp/top100-diagnosis-20261106/`。

## 最新：经营Agent独立子工程与里程碑（2026-11-06，仅本地M0）

- **授权与范围：** 用户同意在当前唯一开发根新增独立Agent子工程，并要求里程碑/待办可查且不影响原工作台。本轮仅M0骨架和文档，不继承上一轮Node服务器授权，不安装Pi、不调用模型/MCP、不读取业务库或私有配置、不启动HTTP/后台服务、不操作Git/浏览器/子代理。后续路线不是自动实施或发布授权。
- **实际文件：** `agent/`共8个文件：private的`package.json`、离线生成`package-lock.json`、局部`.npmrc`/`.gitignore`、`AGENTS.md`/`README.md`、`scripts/status.mjs`、`tests/scaffold.test.mjs`。没有根级package/workspace改造或第三方依赖；`src/`/`skills/`/`private/agent/`按需创建，目前不存在。未来前端面板/后端范围与业务接口仍归原工程，Agent不复制业务SQL/规则。
- **进度入口：** `docs/agent/PROGRESS.md`为唯一动态状态源，`npm.cmd --prefix .\agent run status`直接读取它；定义M0–M7、逐项待办、完成条件和R1–R4阶段发布边界，不计算虚假完成百分比。`ARCHITECTURE.md`只记职责/目标边界；开发默认先看本模块入口和当前阶段，按契约定位关联文件，不通读全站历史或private。下一步M1需要明确API地址/模型名/协议、私有配置方式和真实调用预算。
- **检查证据：** 本机Node24.20.0/npm11.19.0；`npm.cmd --prefix .\agent install --package-lock-only --ignore-scripts --offline --no-audit --no-fund`只生成零依赖锁，cache放会话scratch。`npm.cmd --prefix .\agent run check`两个脚本语法通过，四项测试4/4：private包和锁一致、从agent目录与项目根分别读取同一进度、缺进度文档显式失败而非伪造ready。测试临时目录仅scratch且自清理，无网络调用。
- **原业务保护与并行改动：** 改前/改后对frontend/backend/backend.tests/collectors/deploy/database及根关键配置共969文件核对SHA256（排除依赖、构建与缓存），变化0。两张地图首次Edit因另一轮ERP记录更新出现stale tag，重新Read最新版后仅插入Agent摘要，保留其全站前端记录；未覆盖或撤回其他会话改动。
- **记录与交付：** 项目状态/两张地图只添加摘要和链接；最终M0结果见 `docs/agent/PROGRESS.md`，脱敏验证摘要见 `tmp/agent-scaffold/verification.json`。详细检查日志和保护基线在本会话scratch `agent-scaffold-*`。M0无实现阻塞；真实Agent对话、模型兼容性、经营工具、视觉及服务器运行均未验且未实施。此前服务器Node24.22.2已准备是独立事实，本轮没有对齐本机补丁版本或发布任何Agent文件。

## 最新：现代 SaaS ERP 全站前端落地（2026-11-06，本地，未发布服务器）

- **范围与方向：** 用户明确限定ERP的信息架构、导航组织、页面布局和组件体系。不是Folio/Desk、杂志、案卷或横向画布；旧原型已撤回，“仅每日复盘样板/待推广”是历史阶段。本轮覆盖24业务路由＋404、79盘点视图/区域、123功能ID、10契约；没有把设计假设造成功能。
- **实际实现：** 七域业务导航、48px顶栏/224与56px单侧栏、真实面包屑、五类PageFrame；查询/页签/scope/汇总/主从/详情标准化，全站真实Vue模板及深层表单重排，数据台账/固定列/原值/状态/文件流程保持。无新依赖、业务统计、请求能力、缓存或持久化。
- **保护：** 本会话scratch `saas-erp-implementation/baseline*`的559文件基线不可覆盖。最终456不变/103改动＝85生产＋18基线测试，违规0、模板错误0；Vue脚本差异仅PageFrame/QueryBar/TopBar/NavRail/OpProjectTabs。新增erp-presentation测试和基线未覆盖tsconfig.tests另记。API/types/stores/composables/utils/包文件、其它业务脚本及精确身份/生命周期保持。
- **最终检查：** `npm.cmd run typecheck:tests`、`npm.cmd test`、`npm.cmd run build`均退出0；899tests/185suites/899pass/0fail/0skip，ERP专项36项。修正旧导航/codec/显式币种夹具与测试声明，没有删业务断言；parent-integration仅类型检查未执行。保留既有>500kB构建提示。
- **真实只读：** 25入口三档CSS视口采样＋代表深层：真实广告组/投放/搜索词、FBA四模式/国内两视角、售后四来源、目标计划/设置/审计、运营模块、数据字段/记录、促销详情、人员编辑/空导入、导航聚焦/切路由关闭与真实Escape。178条脱敏记录保留加载/修复前/动画起点，不称全通过。四类实际CSS缺陷已定位修复复验：分页/页签/EP日期wrapper/运输表内无障碍绝对定位逃逸。
- **一次审查：** Opus代理d872ff1d-99fd-4f55-9cea-beb0fa3fe282只读脱敏源码，结论CONFORMANT、无必须修复项；5项低优先级可选意见未扩范围。其快照后仅补运输定位CSS和回归断言，主代理已最终全套复验，不再发起广泛审查。
- **未验与工具限制：** 普通截图在iframe和正常页面均30秒超时，raw CDP base64未查看，因此截图/全像素/对比度验收未完成。记录3次ResizeObserver循环通知，保留ECharts既有警告；不声称浏览器零错误。没有真实保存/删除/导入提交/文件下载/凭据编辑/采集/翻译JEV付费/全账核准。
- **运行与交付：** 仅恢复已断开的Vite，后台任务ea11c97f-fbbe-4713-90c8-e01767befb07；已有5080API未改。临时同源iframe已移除，浏览器回正常广告列表；一次性本机证据接收器已完成并关闭。未操作Git、后端、数据库、采集器、私有文件或服务器。本轮ERP前端未发布；下方Node升级/旧业务版本事实不能替代发布授权。
- **文件：** [实施验收](../frontend-design/saas-erp/IMPLEMENTATION_ACCEPTANCE.md)、[123功能/79视图映射](../frontend-design/saas-erp/COVERAGE.md)、[最终检查与105文件摘要](../frontend-design/saas-erp/VERIFICATION.json)、[浏览器证据](../frontend-design/saas-erp/BROWSER_EVIDENCE.json)、[审查原报告](../frontend-design/saas-erp/CONFORMITY_REVIEW.md)。实现无已知必须修复阻塞；截图工具限制与真实写入/发布未验明确保留。

## 最新：服务器独立 Node 24 LTS 就绪（2026-11-06 14:12 +08，仅运行环境）

- **授权边界：** 用户在Pi/DSH与经营Agent讨论后，明确授权升级当前服务器Node；同时询问后续开发流程，不等于授权开发/安装Pi或发布AI应用。无Git、浏览器、子代理、模型调用、MCP调用、数据库查询/迁移或采集；服务器每步先提供本地无秘密TXT，沿用 `deploy/server-workbench/run.cjs` 的固定目标、SSH主机密钥与既有machine-id摘要校验，密码只由已有askpass内存使用。
- **容量与依赖预检：** 实测4逻辑CPU、7.505GiB总内存，容量3秒采样CPU忙8.03%/IO等待1.17%、可用6.001GiB，根卷177.053GiB/可用156.757GiB；这是单次观察，不是峰值容量验收。Ubuntu24.04.4/x86_64/glibc2.39。系统 `/usr/bin/node` 为18.19.1，sudo PATH无npm/npx，预检未发现comm=node进程；两应用服务及三数据容器均运行。
- **升级方式：** 选择并存的AI专用运行环境，未替换系统包或修改全局PATH。官方24.x LTS校验清单解析到 `v24.22.2`；32,039,312字节linux-x64归档SHA256 `48cc0e21e048790e54c0cf5749c2725005313d652651c40b7a21feb9697aaf75`。安装目录 `/opt/yfn-node/node-v24.22.2-linux-x64`，相对符号链接 `/opt/yfn-node/current`；Node24.22.2、npm/npx11.19.1。后续服务应以 `/opt/yfn-node/current/bin/node` 启动，并给进程PATH前置 `/opt/yfn-node/current/bin`，否则npm/npx的env node仍可能解析到旧版。未创建AI系统服务或修改shell启动文件。
- **失败恢复：** `02-install-isolated` 在DOWNLOAD阶段失败，未产生完成回执。`04-readonly-download-diagnosis` 独立确认任务目录为空、无current入口、旧Node保持；一次官方HEAD为200，故不能认定官方源长期不可达，也未独立确定原下载失败根因。随后本机从官方HTTPS下载并核对SHA256，`05-transfer-install-official` 以SSH stdin传入，远端再次核对字节/摘要、归档路径边界，临时目录内解压和版本验证后发布固定入口，临时归档清理；没有重复执行已成功写入。
- **验收：** `03-verify-runtime` 的ESM、fetch、AbortController、ReadableStream与npm/npx版本检查通过；API1671018、网页网关288499的启动单调时间保持，数据库/青龙/Redis容器PID及StartedAt保持，均active/running；`protectedServiceIdentityUnchanged`、`protectedContainerIdentityUnchanged`、`legacyNodeUnchanged`、`newRuntimeHealthy`均true。没有重启/重载服务、改变私有配置或业务数据；未执行应用HTTP业务回归或Pi/模型/MCP调用。
- **记录与边界：** 分步TXT在 `docs/release/node-runtime/`，本次实际顺序01→02失败→04只读核查→05传入安装→03只读验收；成功回执在 `tmp/node-runtime-upgrade/{01-readonly-preflight,04-readonly-download-diagnosis,05-transfer-install-official,03-verify-runtime}.json`。本地传输驱动与官方归档位于本会话scratch，不进入发布包。Node环境准备无剩余阻塞；系统默认node仍18.19.1是明确保留策略，不是全局升级。后续Pi SDK固定版本、模型兼容性、经营工具、页面会话、MCP/知识库/巡查和AI服务部署均未实施，需按新任务范围推进。

## 最新：每日经营复盘高密度UI样板（2026-11-06，本地源码/离线完成，未发布）

- **授权与分工：** 用户确认“克制、高信息密度业务工作台”，并要求继续配合实施。Opus设计策划/监督/检查，主代理全部代码实现；仅每日复盘样板，不扩展全站。子代理只读英文scratch副本，不含私有配置；无Git/浏览器/服务器/数据库/真实API/采集/业务JEV或付费判断，不启动/重启服务。
- **实际布局：** 原上树下详情改为完整缩进大纲＋旁侧节点证据/建议，窄空间上下排；顶部服务端说明默认展开、吸顶分区索引、全部九指标及原销量/利润/库存/规划/广告/JEV/额外表保留。工作区根元素ResizeObserver按760/1180分档，卸载断开；单Tab入口与原方向遍历、仅树内揭示所选节点、URL恢复不抢焦点，证据/分区聚焦与原inline fallback保持。
- **改动与保护：** 10个生产文件：8个dailyReview局部视图/样式＋2份语言字典，新键仅hintOutline；另新增`frontend/tests/daily-review-ui.test.ts`。改前512文件快照不覆盖；507前端保护项最终497字节不变/10项允许修改/违规0，Vue脚本差异仅Workspace/PathMap/PathBranch/NodeDetail。API/types、请求生命周期、图/树/格式化算法、共享组件、外壳/导航/token/依赖、广告与其他证据组件、后端不改；无存储/缓存。筛查继续v-show、默认50和原分页选项，未知/0及精确广告/JEV作用域不变。
- **测试过程：** `node tests/run.mjs --only daily-review`原25项全部通过，新增首轮8/11；3项失败由模拟DOM被Vue代理造成身份不等，以及筛查变量名/分页常量位置断言错误引起。仅测试中markRaw宿主节点并按源码修正断言，未删断言或改产品行为。`--only daily-review-ui`11/11通过；真实Vue组件搭配合成响应、模拟焦点/几何/observer，8分区/9指标/全节点/额外证据/0-null、方向键/URL事件/anchor fallback、宽度边界/清理/实例保留/无额外fetch均有界检查，不是浏览器验收。
- **一次Opus检查及闭环：** 代理`f115363c-431d-47c3-950b-a86ab416aa8b`只读核对实际英文副本，确认结构/功能保护符合方案，指出2项必要CSS修正：检查区标题补scroll-margin-top，横滚分区索引height改min-height避免传统滚动条挤压。主代理已定点修复并加源码回归断言，UI最终仍11/11；未重新发起广泛审查。其余可选建议未扩范围；真实sticky/溢出/对比度保留浏览器待验。
- **构建：** 首版`npm.cmd run build`（vue-tsc --noEmit＋Vite）exit0；检查后仅CSS生产改动，复用已通过类型检查，`node node_modules/vite/bin/vite.js build`最终exit0，仅既有chunk>500kB警告。PowerShell把该stderr提示包装为NativeCommandError，但实际退出码0；未为体积提示改架构。
- **证据：** 本会话scratch `daily-review-redesign/`有`baseline/`、`baseline-manifest.json`、`preservation.json`、`build.log`、`tests-first.log`、`tests-ui-final.log`、`tests-ui-reviewed.log`、`build-css-final.log`、`design-input/`与`review-input/`；review-input是检查时快照，最终CSS另含上条2处修正。项目状态、复盘第10节和两张地图已同步；旧分工/旧布局明确标历史，不覆盖本轮。
- **交付边界与下一步：** 本地源码与相关离线验证完成，无实现阻塞。没有验证运行中Vite实际供应新版、浏览器视觉或真实JEV判断；没有服务器上传/切换。获浏览器授权后验证真实滚动/吸顶、键盘焦点、Windows横滚条、侧栏开合及窄中宽内容布局，再由用户确认样板是否推广；发布另行授权。下方11/05联合发布仅为改版前版本事实。

## 最新：两会话联合发布与授权凭据轮换（2026-11-05 23:00–23:26 +08）

- **本次授权：** 用户再次明确“授权继续，并推送到服务端，另一个会话修改也一起推送”，并已对联合发布＋数据库/Redis/青龙/服务端内部Key轮换的具体范围回答“按上述范围执行”。保留网站登录、现有业务数据、私有模型配置；青龙若缺管理能力则停止该项。没有沿用旧授权、浏览器/Git/子代理或业务写/采集/付费。
- **合并与产物：** 读取共享状态/交接，确认本次包含销售人员分配及另一会话的完整复盘父子树/14天字段/近期优先/一键广告链、无显式身份按参与月精确历史owner匹配的业绩修正。由实际MSBuild文件清单定位另一会话`review-goals-backend/bin`；DLL11:19Z、dist11:00Z晚于90后端/510前端源及配置文件，含ClosedXML与三个页面资源，复用最后通过的构建，未重复编译/专项或全套。业务源码未改。
- **只读发现：** 严格已有SSH主机密钥/目标/机器指纹，旧current=`fix-20261105T092301Z`、服务健康；0033五对象已存在，绝不重放。首个只读预检因Redis逐文件挂载而非目录挂载、连接串分号后空格而停止，安全码无秘密；逐项定位后修正，全部无远端写入。Redis实际`/opt/yfn-redis/users.acl`仅现有default用户；已知服务端API配置为受影响载体，青龙采集器私有JSON目录未匹配这些口令。
- **轮换实际结果：** 新增`joint-credentials.cjs/.py`只读发现、`rotate-joint.cjs/.py`有阶段记录的执行器。新值CSPRNG生成，任务暂存目录移除继承并只授权当前用户/SYSTEM/Administrators；秘密不进命令参数/普通回执。23:12对`yfn_reader`/`yfn_ops_app`以SCRAM verifier事务更新口令，Redis只替换原ACL密码token并原inode写入/ACL LOAD，服务端backend与网关api-key片段仅替换受影响值；角色属性/ACL其余token、网站htpasswd/模型/同步/单位配置保持。撤销这两角色连接、调用Redis USER会话撤销（返回0）；仅重启API并重载网关，数据库/Redis/青龙容器未重启。两数据库新认证接受/旧拒绝、Redis新PING/旧拒绝、内部Key新200/旧401均通过。初次网关检查漏Host被已有规则444拒绝，原失败回执保留；补正确Host只复验一请求200，未重放轮换或重启。服务端阶段记录保留verification-failed原事实，以本地`credentials-reconciled.json`对应单项补验作为最终结论。
- **青龙阻塞（未完成）：** 已安装公开TS源码明确`PUT /apps/:id/reset-secret`会生成secret并清空tokens，但本地仅有client_id/client_secret，传统`/ql/data/config/auth.json`不存在，没有已确认可用的管理登录/令牌。按用户已确认边界停止此项，没有猜权限、改SQLite、重建应用或动别的用户。**旧青龙应用凭据未撤销，整体安全事件仍部分未解决。** 后续需受授权的有效管理能力；不要从旧备份恢复任何已轮换值。
- **本地同步/运行：** 只替换`private/backend.local.json`、`redis.local.json`、`postgres.local.json`及`server-workbench/backend.local.json`受影响值，其他字节保持，已轮换本地LocalPreview.Key不变。按实际PID/创建时间/命令核对停止旧API20420，20公开runtime文件候选`tmp/ads-global-fix-activation/api-20261105-231455`启用联合DLL；PI持久任务`c035348d-f4e1-4137-8cd1-e67ce60be9be`承载API21348。Vite20900及15433/15701/15434隧道身份保持，runtime PID登记更新；health200及settings/daily-review-options两数据库GET200。临时`private/joint-release-20261105/rotation.json`已删除，不删除用户历史备份。API非系统自启；本地运行回执scratch`joint-release-local/`。
- **发布：** 轮换后单独新建发布保护基线，新增`joint-release`验收profile与`verify-joint.py`，沿用既有update上传/安装/原子切换机制；仅此profile以源码size/mtime/ctime快照检测并发变化，避免批量哈希源码，保留归档/API/index摘要与保护配置校验。新包`fix-20261105T152135Z`，151公开文件/后端19/private0，8,133,652字节；实际白名单、双侧秘密扫描通过，同机同步脚本保留、shared/private仍原链接。23:22安装、23:23:10切换，API1671018健康，无回退，旧版保留。网关288499及三容器保持，发布过程未覆盖轮换后的配置。
- **验收：** 23:23服务器45/45检查、22个有界HTTP（匿名401其余200）通过；首页/三个深层路由/三个JS与当前包字节相同。销售人员settings/months/2026-09 rows及一次只读multipart预览：现有0行、2377总行/492保留/1885过滤/15列，无错误，预览前后设置一致，未提交导入。复盘jijia-main/49/2026-11-04筛查77 ASIN，B0DHN79DMW详情72节点含9涨价组合及完整parents；活动172183445844132→50投放行→返回的准确组/keyword目标搜索词3表，14天列与身份通过。业绩Q4返回1人，actualScope10-01…11-04，35/35发布覆盖、6事实/3映射，actualScope仍partial/CNY，未将此称完整业务核账。13份JSON通过当前生产parser离线回放（网络0），23:24公网唯一匿名GET401、未发密码。
- **证据与限制：** `tmp/joint-release-20261105/credentials-*`、`01…08-*.json`、`stage/release-manifest.json`；每个服务端步骤前已提供`docs/release/server-workbench/joint-*.txt`。应用发布无剩余阻塞；青龙轮换未完成。未做真实人员CRUD/导出下载、浏览器/Excel视觉或全站点/全人员核账；另一会话既有业绩前端93/94导航断言失败未删除、未重复跑。既有公网HTTP无TLS边界不变。状态、部署说明、相关契约及两张地图同步，下面未启用/未轮换记录保留为历史而非当前结论。

## 最新：仅轮换本地预览密钥（2026-11-05 20:13–20:15 +08）

- 用户“授权执行、不允许服务器”后，经逐项确认明确选择“仅轮换本地预览密钥”。范围仅本机私有预览认证及本地网页/API重启；没有连接或修改服务器、数据库、Redis、青龙，没有业务接口/采集/付费、浏览器、子代理或Git操作，上一轮远端迁移许可未沿用。
- 先读取项目要求、当前交接、Program.cs及vite.config.ts，确认两端均在启动时读取同一本地LocalPreview.Key。捕获实际API24480/Vite19828的PID/创建时间/完整命令/可执行文件，三个隧道15433/15701/15434记录身份。**本次不检查新源码是否比构建更新、不重新构建或切换产物**：它是密钥轮换而非功能升级，沿用实际正在运行的 `tmp/ads-global-fix-activation/api-20261105-184857/Yfn.Workbench.Api.dll`，不擅自启用并行每日复盘/业绩源码改动。
- 临时执行脚本仅存本会话scratch `local-preview-key-rotation/{key.cjs,runtime.ps1}`。明确UTF-8、所有错误只给安全码；Node使用32随机字节生成新值，定位唯一LocalPreview.Key JSON字符串token，仅替换该token，验证其他配置JSON与原文字节均不变，并保持原文件ACL。新旧值未出现在命令参数、普通回执或日志；旧值仅临时写入项目private/local-preview-key-rotation.json，验证后已删除此任务文件，未清理或覆盖用户既有备份。
- 分步核对后只停止上述本地API/Vite，两个PI持久后台任务原样启动：API `4e05e271-70ab-4711-bc59-ab27aed7b710` → PID20420，Vite `a5a9dd1b-0ea1-4ccd-80cc-755caa7f8814` → PID20900。原API目录、内容根/Development、127.0.0.1:5080与5174不变，三个隧道身份保持；只登记local-runtime的local-api/local-web PID及对应更新时间。两服务非系统自启，依赖PI后台宿主。
- 20:15唯一验证批5请求，均仅loopback：直接API静态 `/api/modules` 使用旧密钥401、匿名401、新密钥200；经Vite代理同静态接口200；本地首页200。该端点不解析数据库/采集依赖；没有调用销售人员或其他业务接口。新旧密钥未回显，临时旧密钥文件已删除，无额外构建/测试套件/服务器命令。
- 脱敏回执已保留到 `tmp/local-preview-key-rotation-20261105-2015/{rotated,verified,recorded}.json`，仅记录字段变化、HTTP状态、进程及边界，无密钥值；完整非秘密进程捕获与运行日志在scratch同任务目录。入口仍 `http://127.0.0.1:5174/`，销售人员路径不变，用户无需在网页手动填密钥。
- **结论与剩余风险：** 本地预览密钥轮换完成，旧值在本地API被拒，新值与代理正常，无本轮功能阻塞。数据库/Redis/青龙凭据及服务器端预览密钥均未轮换或核查，整体回显风险仍部分未解决；不得以本地401推断服务器旧值也失效，不得从旧备份恢复已轮换本地密钥。业务读写及浏览器视觉未在本轮验证，其他并行任务的源码/发布状态保持。

## 最新：每日复盘完整分支与业绩实际值本地修正（未启用／未发布）

- **授权与分工：** 先读项目要求与本次附件；主代理亲自实现全部后端，Claude Sonnet前端。代理`49cb2f6c-7996-4d9b-90ab-dbcb73bc92f3`，同一会话续接`5e3542d4-854f-4436-b30b-bc4d023691f0`补齐真正父子树，全部英文通信，无另开审查代理。没有Git、浏览器、无关重构、迁移、私有配置修改、服务器发布或本会话服务重启；其他任务同时新增的启用记录保留。
- **前端：** 筛查28px图与紧凑行列；208px队列（大屏224px）可收成40px。新增`drTree.ts`/`DrPathBranch.vue`按服务端parents组织完整树，树在上/详情在下，多父关系用标题引用，不重复或隐藏节点。普通卡片/表行/面包屑去长技术ID，内部精确身份保持；覆盖/归属/匹配/规划状态中文化，矩阵不再空项目名。显式“加载广告链路”连续读活动→选中/首个有效活动投放→选中/首个有效投放搜索词；换活动清旧下游，取消或丢弃迟到响应，相同请求不重复，不预取所有组合。JEV仍是独立显式付费动作，评论/评分只读数据库。
- **后端：** `DailyReviewEvaluation`提供全量正常/不足、价量转化、盈利/亏损/平衡、9涨价组合、加回结果及广告占位分支；真实活动/投放节点挂对应规则。复盘广告与评论限定D-14…D，共用读取函数只增加可选窗口，旧诊断默认30天不变。广告增加中文缺数原因、14天点击/订单/CVR/覆盖列，按昨日→7天→14天有记录优先，历史行不删、真实0不丢、差额行最后。
- **授权真实广告诊断：** 用户后续明确允许本机API有界只读。6请求5成功、一次PowerShell只读POST401；同查询Node fetch200，鉴权未改，401准确传输原因未独立确定。市场49/AZ01EU:DE/ASIN`B0DHN79DMW`/活动`172183445844132`的15天1594点击/51单/EUR1169.25；49投放+1差额中昨日有点击字段9条、7天14条。点名组`121264798118761`来源状态`AD_GROUP_PAUSED`，18投放排在旧表前部；点名词`116291690804842`（gebläse mit akku）昨日/7天noRecord，14天7点击0单且partial。旧表未展示已返回14天字段，是本次已证实的展示缺陷，不得把无记录改0。回执`tmp/daily-review-repair/ad-readonly-receipt.json`；原响应scratch `review-ad-readonly/`。样本来自**旧运行API**，不构成本轮新版本启用验收。
- **业绩：** `PerformanceGoalQueries`无显式身份时直接查询精确同名销售历史owner，`PerformanceGoalActuals.ResolveClaims`按参与月份取得真实账户身份，再用原sales/net_profit、账户月CNY汇率和覆盖聚合。已有任何显式身份含已结束声明不自动回退；同名冲突即使另一人被筛掉也不重复计入。Q4在11月统计10月整月及11月至昨日，不造12月；仅11月开始参与不纳入10月。只读动态计算，不写身份/目标或建定时采集；前端指导与已知小计同步，不冒充完整完成率，W精度/目标历史/转移/审计保持。
- **检查：** 最后`private/tools/dotnet/dotnet.exe build backend.tests/Yfn.Workbench.Checks.csproj -c Release --no-restore --nologo -o "$env:PI_SCRATCH_DIR/review-goals-backend/bin"`0警告0错误，`--only daily-review`44项；业绩最后相关修改后的`--only performance-goals`95项通过，后续仅复盘修改未重复业绩。专项均networkCalls=0/databaseConnections=0；日志scratch `review-goals-backend/{build-delivery,daily-review-delivery,performance-goals}.log`。前端最终复盘25/25及含vue-tsc的build通过，日志`final-tree-daily-review.log`/`final-tree-build.log`，仅既有chunk>500kB提示。业绩93/94，`frontend/tests/performanceGoals.test.ts:545`仍期望旧9顶层组、现为5组，本轮未改导航或断言，未称全绿。初版vue-tsc赋值顺序错误已修正；主代理未重复前端构建或跑全套。
- **交付边界：** 本轮源码与构建完成，未切换本轮后端、未发布服务器。浏览器布局/点击、新API真实读取、真实业绩账目及全范围广告核账未验；无剩余本轮编译阻塞，保留上述无关断言失败。只读授权不延伸为部署、采集或付费许可。相关契约与两张地图已同步。

## 最新：销售人员本地启用与独立数据库迁移（2026-11-05 18:46–18:53 +08）

- 用户先要求“授权，不需要推送服务器，只需要本地”。核对现有API经15433 SSH隧道使用服务器数据库后，单独询问远端迁移边界；用户明确选择“允许仅数据库迁移，应用只在本地”。本轮没有服务器应用上传/切换/重启、青龙操作、采集、付费、业务导入提交、浏览器、Git或子代理。
- **安全事件（未解决）：** 最初本地预检用Windows PowerShell `Get-Content -Raw | ConvertFrom-Json` 读取UTF-8私有配置，默认编码损坏中文路径并导致解析失败；PowerShell错误输出包含配置正文，回显了OperationsConfig/Workbench数据库口令、LocalPreview Key、青龙应用凭据及Redis口令。已立即告知用户且未重复具体值；后续明确UTF-8并捕获异常仅输出固定安全码。原配置未被修改，**没有轮换或撤销这些凭据**，需单独授权协调轮换，不能将功能验证通过当作安全事件已处理。不得从旧备份覆盖当前凭据。
- 本地预检：候选 `scratch/sales-personnel-backend/bin/Yfn.Workbench.Api.dll` 晚于89个后端源码/项目文件，无过期源；原API19688、Vite19828、SSH2876。复用既有构建，不重新编译、不跑既有套件。新增本任务 `deploy/local/sales-personnel/database.cjs` 仅借用已有strict SSH/psql helper的sql方法，错误脱敏；5份分步TXT在 `docs/release/sales-personnel/`，每次执行前先提供相应文件。
- 18:46数据库预检：`yfn_data/yfn_admin`，7个模块对象均不存在，必要角色齐全，相关默认权限空。0033原文一次执行并返回 `MIGRATION_0033_COMMITTED`；仅新增4表/1视图/索引/序列/授权及1条默认配置，不改现有业务数据。随后只读验证列数6/9/16/16/7、writer/reader/collector权限与审计序列USAGE；SET LOCAL ROLE实际读取应用配置/raw/mart与reader视图通过。设置1行、其他业务表0，默认旭球三组/revision1/名单空，schema_version仍3、数据库启动时间保持，无模拟写探针。
- 18:48–18:51逐步执行既有 `runtime.ps1 prepare/stop/start/verify`，参数 `ReceiptName=sales-personnel-local`、`BuildName=sales-personnel-backend/bin`。新运行目录 `tmp/ads-global-fix-activation/api-20261105-184857` 共20个deps白名单公开文件，含新增Excel依赖，无private/测试/PDB。只停当前身份核对通过的API19688，新API24480由PI后台任务 `caf878de-8bbf-41b9-871a-362ea747bc09`持续承载；仍127.0.0.1:5080、原backend内容根/原配置，不是系统自启服务。Vite19828、15433/15701/15434隧道身份保持，仅local-runtime的API PID/更新时间登记更新。
- 18:53执行 `verify-local.cjs`：7次5174代理请求（settings、months、2026-09 rows、一次POST imports/preview、再次settings、页面HTML、Vue源模块）全部200；5份JSON由实际前端parser解析。空列表为尚未导入；参考预览2377行、492目标/1885过滤、15列、B序号/C SKU、37新增运营、2026-09 existingRows0。预览前后settings完全一致，未调用/imports提交/保存名单/修改/删除/导出接口。
- 回执：`tmp/sales-personnel-activation/{01-preflight,02-migrated,03-verified,04-http-responses,05-http-verified}.json`；本地prepare/stop/verify及API日志在本会话scratch `sales-personnel-local/`。入口 `http://127.0.0.1:5174/sales-personnel`，基础资料→销售人员。
- **完成范围与限制：** 数据库配套与本地网页/API启用完成，无已知本地功能启用阻塞；服务器应用仍旧版、不含本功能。真实入库/名单保存/调配/删除/导出下载、浏览器与Excel视觉未验，原参考表未改。安全回显事件尚待轮换。下方“仅源码/0033未执行/新API未启用”保留为历史；本轮没有借启用修改业务源码或扩大测试。

## 最新：销售人员运营数据管理本地源码交付（未迁移/启用）

- 用户授权主代理后端、Claude Sonnet前端；禁止浏览器、无关代码优化、无谓/兜底测试与额外审查。先读根项目要求、两份需求、当前交接及参考XLSX；未操作Git、旧项目、服务器或真实业务库。参考表真实A日期/B序号/C SKU/I ASIN/J父ASIN/K店铺/L站点/M运营/N运营组，共15列、2377条数据，与原文“C序号”不符，按真实表头实现。
- 用户逐项明确采用：非目标组仅本次业务导入过滤、历史不删；新人确认后选择；重复月份明确覆盖/追加/取消；上月按同组＋上一自然月＋SKU/ASIN/店铺/站点精确匹配，仅展示，不覆盖本月，无匹配/冲突明示。
- 后端新增 `SalesPersonnel{Contracts,Workbook,Workbook.Export,Store,Store.Writes,Queries}.cs`、13个端点和注册；独立迁移0033（raw原文件/metadata、core全部列明细、mart投影、ops名单/全局版本/追加日志），仅文件未执行。复用OperationsConfig，不扩ERP写权限、不建采集链。配置/导入/修改/删除统一锁与版本409、事务审计；未知写入结果503不重试。新增ClosedXML0.105.0及锁定的传递依赖，原依赖版本未调整。
- Sonnet初始任务 `4fda48be-fcee-4609-8474-671c2f2e976d`，续接 `aaa2b7d8-7990-49c9-a501-044fad84b7fd`；全部英文通信，无新审查代理。新增前端api/types/i18n与 `views/salesPersonnel/`、基础资料导航/路由；http仅增加FormData与blob能力。覆盖预览/映射/重复策略、持久名单及新姓名确认、按月查询/分组/异常/精确选择、原列编辑新增删除、月份删除和多月导出。父代理核对契约后仅修正三处：高亮使用后端flags包括空运营；行编辑绑定detail.revision而非全局最新；databaseUnavailable写结果未知阻止后续写直至刷新。
- 后端导出初版ClosedXML反复删行命令240秒超时（编译已通过），参考9507公式；减公式/关闭计算链后119秒且样式断言失败。最终改原OOXML包重排行，使用既有parser一次调整本表行引用，保留未改值/缓存/外部公式/样式与列宽，约1.4秒。回读1201尾行已定位为原M1201批注，批注及VML按准确行映射移动/删除后493行（含头）正确。过程中出现的公式接口编译错误与Edit语法错误均已纠正；没有删除断言、缩小真实样本或把失败算通过。
- 最终后端命令：项目根 `private/tools/dotnet/dotnet.exe build backend.tests/Yfn.Workbench.Checks.csproj -c Release --no-restore --nologo -o "$env:PI_SCRATCH_DIR/sales-personnel-backend/bin"`，执行该目录Checks.dll `--only sales-personnel`，0警告0错误/19项通过/网络0数据库0。真实参考15列、2026-09、492目标行/1885过滤、37运营名；包含改运营/删一行/加一行的导出，全部单元格值、表头、代表性样式列宽、公式和再导入通过。原文件未改，临时xlsx仅scratch。
- 前端最终 `node tests/run.mjs --only sales-personnel`24/24、`npm.cmd run build`含vue-tsc成功；初次导航31/31，续接未重跑导航。日志scratch `sales-personnel-backend/{build-final,checks-final}.log`、`reference-roundtrip-check.xlsx`，前端 `{test-sp-2,build-2}.log`。未跑全套或浏览器，无真实HTTP、数据库权限/事务、导入保存/导出点击或Excel视觉验证。
- **当前边界：** 源码与构建完成，新迁移/后端均未启用、未部署服务器、未更改本地或远端运行服务及私有配置。XLSX限定20MiB/256列/50000行；数组/数据表公式明确拒绝导出，多源保持各模板并ZIP，不宣称任意复杂未来模板的图表图片/视觉全保真。实际入库须另获授权执行0033并启用新版API，不能让旧API/线上页面冒充完成。契约、状态与两张地图已同步。

## 最新：FBA分布、目标入口与每日复盘服务器部署（2026-11-05 17:19–17:28 +08）

- 用户明确“推送到服务器部署”，仅应用发布，无数据库/青龙修改、采集、付费、业务写、Git、浏览器或子代理。核对本次构建包含此前本地已验的每日复盘及FBA/目标导航；保留其他已实现功能。每步先提供`docs/release/server-workbench/fba-review-01…06-*.txt`，逐条执行并检查回执。
- 复用现有`update.cjs/.py`严格SSH/主机指纹/保护配置/原子切换机制，仅新增`fba-review`有界验收分支及生产parser重放；不重放首次配置/迁移。17:19新预检确认旧current=`fix-20261105T063041Z`、API1242331/网关288499健康，记录配置及三容器启动基线。
- 初次本地语法检查的Windows应用别名python返回9009，流程在打包前停止，`02-prepared`不存在。改用`uv python find --offline --no-python-downloads`找到已安装解释器，ast语法检查通过，无下载/安装。复用晚于源码的后端与frontend/dist，不重新构建或跑套件。新包`fix-20261105T092301Z`共141公开文件/后端11/private0，包SHA256=`dbb8ec6f01d3cf891167aca59f3da67c7de4f3765f62da3459654a194e13369c`；实际文件在本地/服务器秘密扫描均0匹配，源文件打包至上传前一致。
- 17:25上传/安装通过，原同步脚本保留，private仍链接同一shared/private/api。17:26:41原子切换后只重启API为1382961，健康通过、无需回退；旧版保留。网关288499及PostgreSQL/青龙/Redis启动身份、私有/认证/服务配置指纹保持；本机API/Vite/隧道未操作。
- 17:27服务器45/45检查通过：认证保护、health、新index/三个JS资源字节与三深层路由、目标options/原FBA options、新分布options/list/detail、stale409/跨仓key400、每日复盘options/DE筛查/ASIN/活动。8份成功JSON经生产前端parser离线重放、2份预期错误经HTTP适配器确认，网络请求0，不重复服务器GET。
- FBA仍为11-03确认/11-04事件，AZ01EU103商品、可售7626/其他410/总8036；B0FJRML9W6可售1410、IT506/DE340/FR292/ES142/PL128/CZ2，9余额/35事件（8afterSnapshot），9matched及1仅事件insufficient保留。国家和/详情余额/同日差额验证通过；每日复盘DE市场27/2026-11-04筛查13个ASIN，样本B0993D25VL详情17节点/4表、活动1表，均按请求身份解析。
- 17:28:40公网不带凭据GET401，可达且仍需原登录。无发布阻塞；原HTTP不加密边界不变，浏览器视觉/真实点击、JEV付费、全站点/全商品核账未验，不把一条样本当全业务验收。
- 回执`tmp/fba-review-server-20261105/{01-preflight,02-prepared,02-local-scan,03-installed,04-activated,05-verified,05-responses,06-public,07-parser-verified}.json`；实际清单`stage/release-manifest.json`。线上入口HTTP18080的`/inventory/fba/distribution`、`/goals/performance`、`/operations/daily-review`。状态、部署说明、两模块契约与两张地图已同步；下方仅本地/未发布状态保留为历史。

## 最新：目标入口恢复＋FBA亚马逊库存分布本地启用（2026-11-05 17:07 +08）

- 用户反馈目标管理消失，核实原页面/路由/API仍在，仅导航省略；主代理总体规划/后端，原Claude Opus代理`905c66ef-d6a3-4c48-9ea4-6962cf751217`完成全部前端，英文通信，无另开审查代理。目标分组恢复在运营仓后/基础资料前，沿用原业绩目标路由与文案，不改目标业务。新TAB `/inventory/fba/distribution`复用既有mode路由，原三个TAB/API/库存库龄等保持。
- 先由本地代理读取两类raw非空样本各5行和近30天各25行，确认0011现有mart可用，无迁移。用户选择“最新日账确认库存”，主数仅采用单账户+仓库最新有记录业务日177期末；较新空发布不当零，180后续流水不推算入主库存。国家是实际库存所在国，非销售站点份额；SELLABLE非承诺即时可售，其他含未分类，仓间在途不再相加。
- 后端新增`FbaDistribution{Contracts,Calculator,Queries}.cs`、专项`FbaDistributionChecks.cs`及注册；完整商品身份含sourceMsku、null精确匹配、只去重batch/page/ordinal。参数化SQL与RepeatableRead；余额/事件独立聚合再按国家状态对齐；覆盖须精确账户仓库，空warehouse数组不证明全仓覆盖。超20000必要行503，不返部分库存总数；事件显示最多200，核对使用全量；版本变化409。
- Opus新增api/types、inventory/distribution面板/详情/URL模型/局部样式、中英文案；单仓搜索及后端全命中总量、国家数量/占比条、原始余额/流水/同日核对/缺日证据；新页不调用旧三mode接口，URL为b.命名空间。新版本分页要求刷新，详情409清楚提示；不在前端重复计算库存或对账。
- 最终后端Release0警告0错误、27项离线（networkCalls0/databaseConnections0）；前端新组16/16、导航31/31、vue-tsc+build通过。当前直接涉及导航断言，补齐已存在的库存库龄项并恢复目标组/折叠数，取代此前导航30/31状态。只做相关检查，未跑全套或目标业务/旧FBA专项，未重复成功前端构建。
- 源码完成后再询问启用，用户明确“现在本地启用（推荐）”。核对DLL晚于全部83个后端源文件及当前监听身份；逐步执行现有runtime helper，ReceiptName=`fba-distribution-local`、BuildName=`fba-distribution-backend/bin`。12公开文件候选`tmp/ads-global-fix-activation/api-20261105-170347`，不含private/测试/PDB；只停止当前API21136，17:04 API19688代理health200。Vite19828及隧道2876/19572保持，沿用现有私有配置，仅运行记录PID/时间更新；PI后台任务`c6268f12-de92-4af8-a6be-2f8af1fe7eba`承载，非自启服务。没有服务器上传/重启、数据库或青龙修改。
- 有界实库验收：options4仓、确认日2026-11-03/事件至11-04；AZ01EU（jijia-main/38）103商品身份，第一页25，全匹配可售7626/其他410/总8036、7国。样本B0FJRML9W6可售1410：IT506/DE340/FR292/ES142/PL128/CZ2，其他4；详情9余额/35事件（8afterSnapshot）/覆盖2天，9余额对应组matched，SK损坏状态仅事件无余额为insufficient。国家和/详情余额和/同日事件净额及差额通过，未把之后事件加主数。新三接口均200并经过生产前端parser；stale409、跨仓key400通过；原目标与每日复盘options和新页面/Vue/导航模块200。
- 回执在本会话scratch：`fba-distribution-backend/{build,checks}.log`，前端`fbd.log`/`nav.log`/`build.log`；`fba-distribution-local/`包含prepare/stop/verify、真实响应、parser、`verify-live.mjs`和`live-verified.json`。options先1次GET，验收再9次GET，parser临时构建仅弃用提示。入口5174的`/inventory/fba/distribution?b.acct=jijia-main&b.wh=38`与`/goals/performance`。
- **边界：** 无当前实现/本地启用阻塞；没有浏览器视觉/点击、全仓全商品核账、采集/模型/业务写、Git或服务器发布。新TAB及恢复导航只在本地，线上版本未包含；详情算术核对不替代亚马逊确认。口径与实际结果见`docs/fba-country-distribution.md`，状态及两张地图同步。下方Daily Review旧PID记录为历史，新版本已保留且options200。

## 最新：每日经营复盘本地启用（2026-11-05 15:53–15:57 +08）

- 用户只授权本地部署查看效果；未调用浏览器/子代理/Git，未上传或修改服务器、数据库、青龙，也未采集/付费。先读项目规则和现有runtime脚本，确认当前根及5080/5174/15433/15701/15434监听身份；最终后端DLL晚于全部当前后端源码，复用已通过产物，无重复编译/套件。
- 分步执行 `deploy/local/ads-global-fix/runtime.ps1 -Step prepare|stop|start|verify -ReceiptName daily-review-local -BuildName daily-review-backend/bin`，逐步核对回执。仅复制deps白名单12文件至 `tmp/ads-global-fix-activation/api-20261105-155302`，不含private/测试/PDB；按PID+创建时间+命令核实后停止旧API12808。新版API21136以原backend contentRoot/原私有配置启动，PI后台任务 `53b2a099-5f5d-445a-b134-93f7a04b998d` 持续托管，非开机自启服务。
- 15:54代理health200/ok、候选进程身份通过；Vite19828及DB/青龙隧道2876、Redis隧道19572身份保持。仅更新 `private/local-runtime.json` 的local-api PID与apiUpdatedAt，无秘密输出。页面 `/operations/daily-review`、真实Vue模块和options均200，options20个店铺、默认分析日2026-11-04。
- 15:57有界真实读取：jijia-main/DE市场27/原币/2026-11-04，screening13个ASIN；B0FWR3LSTR详情17节点/15逐日/9矩阵，reviews/ratings均0；campaign3活动；一活动targets6行（含差额）/四日证据20行/广告位2行/活动整体词3条；一个投放search-terms1/cross-campaign1/term-sources2。5个GET全部200，使用前端生产 `parseDrResponse`、`campaignQuery`、`drillQuery`、`drAdParams`逐层精确身份解析通过。只在scratch编译parser供读取回执验证，未重建应用；工具仅有inlineDynamicImports弃用提示，无业务错误。
- 回执在本会话scratch `daily-review-local/{prepared,stopped,verified,live-verified}.json`，请求原文、parser和 `verify-live.mjs`同目录；真实请求5、模型0、业务写0。入口 `http://127.0.0.1:5174/operations/daily-review`，代表样本可加 `?acct=jijia-main&mkt=27&end=2026-11-04&asin=B0FWR3LSTR`。
- **当前边界：** 新模块本地API/页面已供应，无启用阻塞；未做浏览器视觉/点击、真实JEV或其他站点日期全量验收，评论/评分空不补采。服务器仍原发布版本，不包含本模块。本条取代下面实现轮“未本地启用”的现状结论，不改变原业务口径与导航旧断言记录。

## 最新：每日经营复盘源码交付（本轮本地，未启用/部署）

- 用户要求完整串联每日单站点/单ASIN销量、利润、广告工作流，不遗漏附件示例；授权主代理总体规划与后端、Claude Opus全部前端，代理英文通信。先读项目规则，原项目保留，不操作Git/浏览器/服务器/数据库/模型或服务；本轮无新迁移、采集器、依赖、配置保存和付费调用。
- 逐项确认：7/14基准排除分析日；销量/CVR直接比较；点击曝光向上取整；提高竞价需CVR不降且CPC≤七天加权值；搜索词仅自动/广泛/词组且正CVR加1个百分点；七天预算用总花费/总预算；连续无效为真实4天点击且0单并达到2单期望点击；净利润已扣退款/广告（用户业务确认）；规划广告单与真实归因分开、1.2→1/1.5→2；加回份额按退款与广告之和。原附件近似点击数、3–4天和因果断言以这些确认及证据边界为准，完整记录见 `docs/daily-review.md`。
- 后端新增 `DailyReview{Contracts,Evaluation,Queries,Advertising,SearchTerms}.cs` 和专项 `DailyReviewChecks.cs`；旧 `BusinessDiagnosticsQueries` 只改partial以复用私有读取，`Program.cs`注册四个GET `/api/daily-review/{options,screening,asin,advertising}`，检查入口仅加新组。独立summary/节点/证据表/动作；销量均价/区域库存/评论评分、利润矩阵及退款广告加回、活动预算/同活动投放份额/差额、四日逐日证据、跨活动同词/来源和广告位。缺失不补0、共享广告不分摊；未知广告/利润分别为insufficient。
- Opus新增 `views/dailyReview/`、api/types及中英文案，运营仓原经营诊断前新增 `/operations/daily-review`（置于泛型operations路由前）；可选列表列组、桌面队列+ASIN工作台/窄屏切换、SVG三路径/节点证据、动作去重与按需广告下钻。既有诊断前端parser仅export供复用，旧模块业务保持。URL与请求回显保留精确账户/市场/ASIN/日期/币种/活动/组/family/投放ID，前端不另判业务规则。
- 最后小范围收敛：target层新增 `campaign-search-terms`/`C4campaign`，活动JEV以完整已返回词集且group/family/target=null，投放JEV保持精确ID；所有已知点击为分母、未判断占比和缺点击行单列，JEV日期独立，缓存/付费均显式点击。`campaign-remainder`高亮且不可下钻，不拆给投放；移除前端猜测矩阵当前行，保持后端状态；`term-sources`明细可见。超限表空并说明，不冒充完整统计。
- 后端首次编译因5处接口类型目标推断new()失败，已改显式Dictionary；最终在活动整体词表和两处未知状态修正后重编译Release为0警告0错误，`--only daily-review`34通过，networkCalls=0/databaseConnections=0。命令：项目根 `private/tools/dotnet/dotnet.exe build backend.tests/Yfn.Workbench.Checks.csproj -c Release --no-restore --nologo -o "$env:PI_SCRATCH_DIR/daily-review-backend/bin"`，再执行产物检查DLL的 `--only daily-review`。最终日志scratch `daily-review-backend/build-delivery.log`、`checks-delivery.log`，产物同目录bin。
- 前端初版15项通过；最终契约接线后 `node tests/run.mjs --only daily-review`18/18，`npm.cmd run build`含vue-tsc成功，仅既有>500kB提示；日志scratch `dr-test-final.log`、`build-final.log`。初版相关导航组30/31：本次入口/顺序通过，旧 `shell-navigation.test.ts:103`库存子菜单漏列已经存在的库龄项，未擅改、未冒称全绿；日志 `shell-nav-test.log`。最终接线未重跑导航或全套，主代理未重复前端构建。前端最终实施任务 `e90776b4-0fad-4e58-bf93-c798737c6c08` 已结束。
- **状态与后续边界：** 本模块源码与构建完成，无已知实现阻塞；本轮未启动/切换/重启本地或服务器服务，未做真实SQL/HTTP/模型/浏览器/全业务验收，不能将构建当启用。市场下降/新竞对、预算竞争及评分影响仅候选，无独立因果证明；评论/已存评分缺失不补采。下一步如需运行验收或服务器发布须获本次明确授权；历史发布记录不包含本模块。模块契约、状态和两张地图已同步。

## 最新：所有站点单图＋快捷日期已部署服务器（2026-11-05 14:30–14:32 +08）

- 用户本次明确“部署服务器”；独立批次`keyword-project-export-server-20261105`，复用现有update.cjs/.py的inventory-keyword流程，不扩增发布机制。每步先提供`docs/release/server-workbench/keyword-project-export-01…06-*.txt`，核对回执后推进；无Git/浏览器/子代理。
- 14:30严格SSH/机器指纹及只读预检确认原current=`fix-20261105T060629Z`，API1222419/网关288499健康；新基线记录三容器启动身份、保护配置与关键词配置指纹，四站点仍Sorftime。没有重复DDL/青龙发布/采集派发。
- 复用前端69项/含类型检查构建和scratch `keyword-natural-supplement/backend`同版产物；核对源码新鲜度与打包至上传前摘要。134公开文件/后端11/private0；包SHA256 `49d4b534b5930fddbadd59f52738fc5896602e9ab8ca9000f6674d9d0219131a`，API仍`3f1671c3bd70e9db78d7847c6bf2f18ab8bd820639f2e68e7173ccc4cb9ee9e6`。本地扫描同时验证previousRelease与上轮回执一致，秘密0匹配；服务器实际归档/文件/秘密扫描通过，同步脚本与shared/private保持。
- 14:31安装并原子切`fix-20261105T063041Z`；14:31:29只重启API1242331，健康成功，无回退。网关288499及PostgreSQL/青龙/Redis启动身份、私有与关键词配置摘要保持。原`fix-20261105T060629Z`保留；本地服务未操作。
- 14:31:57定向38/38检查通过：首页/Operations与库存资源字节匹配，API健康，DE/ES/FR/IT配置及自然/视频两家历史、旧来源409正常；FBA977行/3269850.2050元/75行来源差异保持partial。14:32:29公网不带凭据GET401。仅检查现有配置和一个词的自然/视频读取，不声称已实际执行所有关键词/31天的在线导出。
- 回执`tmp/keyword-project-export-server-20261105/{01-preflight,02-prepared,02-local-scan,03-installed,04-activated,05-verified,05-responses,06-public}.json`，实际清单stage/release-manifest.json。未重编译/重新跑套件、未配置保存/模型调用/付费/采集/迁移/青龙修改；无发布阻塞。真实浏览器单图/快捷日期点击/下载和图片CORS未验，已有HTTP未加密限制不变；下方仅本地状态被本条取代。

## 最新：所有站点单图导出与快捷日期（2026-11-05，本地完成，未部署）

- 用户要求当前项目有关键词监控的站点依序导出到一张完整图片，增加7天/14天/30天/上月/本月快捷日期。本次没有新的服务器授权，上一轮14:08发布不延续；无Git/浏览器/子代理/服务器/真实业务API或图片CDN访问，不触发采集/付费或设置保存。
- `OperationsView`把当前项目已有站点传给面板；新增独立“所有站点导出”按钮，当前UK无监控仍可点。导出只查询该列表，按共享SITE_CODES的UK/DE/FR/IT/ES排序；逐站读取新鲜配置，只有ASIN或关键词列表为空才跳过，读取错误/错项目/错站点/跨业务日全部终止，不伪装为空站。停采但名单存在仍导出；所有站点始终全部词，不受当前TAB/单站点复选框影响。
- `rankExport.ts`每站点保留独立snapshot/provider/ASIN/keyword；展平关键词读取队列后全局最多2并发GET，无重试，任何失败/取消停止其余工作。同词同ASIN不跨站合并，颜色不跨站比较。各站点连续轴再对齐成公共日期轴，空格`-`，已有真实失败/小图保持；各组附siteCode，标题和文件名列实际导出的站点。
- 导出专用日期按钮不触发普通表格查询，保留原自选查询最多30天。7/14/30以新鲜config.businessDate为末日且含当天；本月为月初至当天，上月为完整自然月。月度31天按不重叠的30＋1调用现有rank GET，逐段验证范围后合并，再计算30→31日颜色/失败和图片，不丢末日、不修改后端限制。快捷范围显示完整所选日期列，只有排版填`-`，不造观测或抓取失败；“当前查询范围”保留原实有日期最早至最晚口径。
- `planSingleExportPage`为所有站点添加30px站点标题，按组顺序保留全部行；在3200万像素/16000边长内从2倍自适应缩放，低于0.5倍则明确失败，不拆图/截断。单站点仍保留原超长分页。`rankExportPng`一次编码所有站点，缩放不改变布局行高/小图逻辑，释放测量/编码Canvas。面板、弹窗、中英文说明同步；无新组件/依赖/端点。
- 新`keyword-monitoring-project-export.test.ts`12条覆盖空UK/站点顺序/全词、跨站身份/图片/日期/颜色隔离、跨年闰月/31天末日/边界颜色/真实失败、配置及分段错误不半导出、全局取消、单页缩放不丢行/只编码一次/最后ASIN和31日、Vue源码接线（非浏览器）。`node tests/run.mjs --only keyword-monitoring`69/69，`npm.cmd run build`含vue-tsc通过exit0，仅已有chunk-size提示；一次测试/一次构建，无全套或重复运行。日志本会话scratch `keyword-project-export/{keyword-check,frontend-build}.log`。
- **状态：** 本地源码和构建完成，当前dist为未发布多站点增量。服务器仍`fix-20261105T060629Z`单站点导出版本；本轮未切换任何服务。Image/Canvas/网络均离线mock，只有源码接线校验，真实多站点业务读取/PNG视觉/下载/跨域图片未验。无本地实现阻塞，需新明确授权才部署服务器。

## 最新：关键词重排PNG＋ASIN小图发布服务器（2026-11-05 14:05–14:08 +08）

- 用户本次明确“部署到服务器，要快速”。不延续旧授权；采用现有稳定整包切换，不新增前端专用发布机制，复用已验收产物、不重编译/重复套件。每步先给`docs/release/server-workbench/keyword-export-01…06-*.txt`再执行，独立批次`keyword-export-server-20261105`，profile=`inventory-keyword`。
- 14:05只读预检严格SSH/机器指纹、current=`fix-20261105T033356Z`、API1104379/网关288499健康；三数据容器身份及私有/关键词配置指纹建立新基线。关键词4站点仍Sorftime；不迁移、不操作采集。
- 本地复用scratch `keyword-natural-supplement/backend`及最终`frontend/dist`，源码新鲜度/打包至上传前指纹检查通过；134公开文件、后端11、private0，包SHA256 `2302bb17089a672b37c1fda9d3e7e62d2953fb68d3ee69f1b11d94575637e923`。API SHA256 `3f1671c3bd70e9db78d7847c6bf2f18ab8bd820639f2e68e7173ccc4cb9ee9e6`与上个服务器版本相同；本地实际文件秘密扫描0匹配，服务器秘密扫描通过，同步脚本/shared private保持。
- 14:06安装新候选，14:07:18切`fix-20261105T060629Z`并仅重启API到1222419，健康成功，无回退；网关288499和PostgreSQL/青龙/Redis启动时间保持，保护配置摘要相同。旧版本`fix-20261105T033356Z`保留；未操作本地运行服务。
- 14:07:52现有定向验收38/38通过：current/二进制/私有/数据服务/网关/已装契约与关键词配置保持；首页和Operations/库存资源字节相符；DE/ES/FR/IT配置、自然/视频两家历史及旧来源409正常。DE实际读词`laubbläser akku`自然6条/4日期、视频20条/14日期，不与别的词样本混用；FBA977行/3269850.2050元/75行来源差异partial保留。14:08:16公网不带凭据GET401。
- 回执`tmp/keyword-export-server-20261105/{01-preflight,02-prepared,02-local-scan,03-installed,04-activated,05-verified,05-responses,06-public}.json`，白名单stage/release-manifest.json。没有配置保存/迁移/青龙修改/模型或供应商调用/采集派发/Git/子代理/浏览器；只读HTTP和静态字节验收不是实际PNG生成、下载或图片CORS/视觉验收。无发布阻塞，原HTTP未加密限制保持；下方仅本地状态已被本条取代。

## 最新：导出ASIN小尺寸产品图（2026-11-05，仅本地）

- 用户补充“ASIN这里加入产品图片，小一点”；只调整重排PNG的ASIN单元格，原页面、关键词/日期/采集逻辑不动，未授权服务器发布。
- `rankExport.ts`保留matrixRows提供的imageUrl（行图片优先、否则同ASIN productImages，包括无排名行）。`rankExportPng.ts`增加28×28布局像素缩略图，2倍PNG下对应56×56，等比contain居中，ASIN文字在右侧；原36行高/146列宽/日期位置/合并分组均保持。
- 仅使用已有HTTP(S)图片地址，按URL去重、最多4并发，设置anonymous CORS/no-referrer后赋src，每图5秒超时，不重试/不降级非CORS/不增加代理；超时、缺图、损坏、跨域拒绝或drawImage错误仅显示`-`，不删除ASIN/排名。关闭取消所有在途图与后续队列、清理事件/定时器。中英文预览提示补充此边界，无依赖/后端改动。
- 只运行`node tests/run.mjs --only keyword-monitoring-export`：21/21通过（原15＋新增6，图片对应/空排名行、CORS前置/去重/4并发、超时、取消、横竖图等比/布局和绘制失败；原PNG编码用例增加小图集成）。`npm.cmd run build`含vue-tsc成功，exit0，只有原chunk-size提示。日志：本会话scratch `keyword-export-thumbnails/export-check.log`与`frontend-build.log`。未重跑全套/组件注册或后台套件。
- Image/Canvas均mock，**未请求真实图片/CDN、业务API或服务器，真实CORS可用性/浏览器下载/视觉仍未验**。没有服务重启/数据库/采集/付费/配置写入/Git/子代理/浏览器/服务器部署；当前dist仅本地。下方初版“无商品图/无外部图片”仅为历史，本条取代该显示限制。

## 最新：关键词监控重排＋PNG截图导出（2026-11-05，仅本地完成，未部署服务器）

- 用户要求当前项目/DE等所选站点的全部监控词纵向分组，统一日期轴，“关键词｜ASIN｜日期排名”，关键词跨ASIN合并、组间空隙；明确未经允许不能部署服务器。此前服务器发布许可不延续。本轮没有服务器/供应商/业务接口请求、配置写入、采集、迁移、重启、Git、浏览器或子代理。
- `keywordMonitoring/rankExport.ts`重新GET当前配置后按保存顺序读全部关键词（未勾选则只当前词），同一项目/站点/位置/来源回显/ASIN顺序/日期窗固定；最多2并发，任何失败中止其余读取，不重试或导出半份。沿用最多30天查询窗，默认按新鲜businessDate前推29天；全部词返回日期的最早至最晚连续排版，10/29与10/08示例从10/08开始，普通缺口为`-`，不制造观测或失败证据。保留已保存但空数据/停用组合的ASIN行，不新增采集。
- `rankExportPng.ts`原生Canvas输出2倍PNG，无新依赖、外部图片/字体服务；关键词合并、日期对齐、页码/页内颜色与已检查失败文字保留，无总排名、来源或商品图。组间18px空隙，长词/Unicode换行；每页最多3200万像素/16000边长，优先保持整组，过大组跨页继续，不丢ASIN。编码完成释放Canvas，下载Blob URL独立于预览且延迟撤销。
- `KeywordExportDialog.vue`显示进度、预览/放大、单图自动下载尝试＋手动下载、多图逐页下载与取消；关闭/切换范围或模式/日期/词时取消旧工作并清理URL。面板默认勾选“全部关键词重排”＋“导出截图”，`OperationsView`传项目名称，中英文各24条文案。因项目使用Element Plus显式子集，补齐`ElImage`注册及image/image-viewer样式，未改依赖版本。
- 验证：`frontend`下`node tests/run.mjs --only keyword-monitoring`为51/51（含15条新导出用例，10/29与10/08/并发/取消/校验/分页/绘制/编码/URL）；修正ElImage注册后只跑对应注册组5/5，再运行最终`npm.cmd run build`（含vue-tsc）成功，仅既有chunk-size提示。未跑全套或无改动重复构建；后端/collector未改未测。日志在本会话scratch `keyword-export/{frontend-check,registration-check,frontend-build-final}.log`。
- 本地Vite只GET面板/弹窗源码模块，两项200/当前导出代码，回执`tmp/keyword-export/local-modules.json`明确businessApiRequests=0、browserVerified=false、serverDeployment=false；不是实际图片验收。Canvas/Blob离线测试使用mock，真实PNG外观、浏览器放大/下载、真实数据多词联读未验，无本地实现阻塞。
- **运行与交付边界：** `frontend/dist`现在是未发布的导出构建；服务器保留`fix-20261105T033356Z`自然位补采版本，不含导出。未切本机旧API12808，其历史读取兼容，新付费采集因缺策略能力仍被前端禁用。没有无限历史导出，每次最多30天；只有新的明确服务器授权才能发布。使用说明见[关键词监控](../keyword-monitoring.md#本地重排与png截图导出)。

下方服务器记录保留原发布事实，不代表本次导出已上线。

## 最新：0032＋关键词青龙＋服务器网页/API整体启用（2026-11-05 11:36–11:48 +08）

- 用户明确“授权，然后一起推送到服务器”，范围为此前自然位补采、页码颜色及No relevant data.修正的配套数据库/青龙/应用。不派发付费验收，不沿用旧发布批次，不操作Git/浏览器/子代理；本机API/Vite/隧道保持不动。
- 本轮`docs/release/keyword-natural/01…12-*.txt`每步先给文件后执行；新数据执行器`deploy/server-workbench/keyword-supplement.cjs/.py`复用已读取严格SSH/机器指纹，青龙只读认证使用服务器当前private配置而非覆盖本地配置。初始0032不存在，14关键词请求/开放0/246raw/1444core/246usage，任务121/123及进程均无在途；名单/启用/来源/组合、旧两mart定义和私有配置指纹保存基线。
- 先仅冻结关键词runtime执行开关，原字节备份到青龙`/ql/data/yfn-new-private/keyword-natural-20261105/`（700目录/600文件），不改cron或其它采集。11:36:05收到0032提交回执；新增check表10列、主外键/四个check共6约束，collector INSERT且无SELECT/UPDATE/DELETE、ops_app SELECT、reader仅视图SELECT均实际核对；SET ROLE后的新表/视图各0行，无模拟检查或历史回填，数据库启动时间不变。
- 11:37:13只原子发布`keyword_monitoring.py`，SHA256 `7dd257d92ae76c390d19ab301f9c7b970047a32f0833dae402031c6147c2d0d4`，root:root0644保持，旧文件同私有目录备份；venv python -B导入policy及函数通过，未执行run。wrapper/凭据/其它脚本不动。
- 应用复用本会话`keyword-natural-supplement/backend`（71项/Release0警告0错误）＋最终frontend/dist（36项/含类型检查构建通过），未额外重编译或跑套件。134公开文件、后端11/private0，533源文件打包至上传前一致，本地/服务器秘密扫描通过；包SHA `e793d9af…bdc07`、DLL `3f1671c3…ee9e6`。现有同步脚本/共享private链接保留，旧版`fix-20261105T013328Z`保留。11:40:31原子切`fix-20261105T033356Z`，只重启API为1104379，网关288499和三个数据容器不动。
- 11:44服务器46项只读检查通过，历史排名与SQL择优一致，4站点配置不变、相关静态资源为新包。11:45八份真实响应经生产前端parser离线重放通过，新增`verify-natural-policy.cjs`确认DE/ES/FR/IT均回显naturalGapXiyouV1，naturalFailures字段存在且为空（检查表0）；生产matrix对真实gebläse akku样本自然37行得到25个颜色（15个总排名null），视频18行得到7个颜色（均null）。这是模型/资源验证，不是浏览器视觉。FBA当前977行、3269850.2050元、75行来源差异partial仍在。
- 11:47:15重新核对无在途及全部关键词基线不变后，runtime原字节恢复、execution_enabled=true；121仍`0 9 * * *`启用/单实例，123仍@once禁用/单实例，不重跑今天09:00或任何旧请求。11:48公网无凭据GET401，不发公网密码。收尾本地API12808、Vite19828、三隧道PID/创建时间与发布前一致；本机API未切新版本，因此新补采入口使用服务器。
- 回执`tmp/keyword-natural-server-20261105/`：data-preflight/freeze/migrate/publish/verify/restore，migration-started，01-preflight/02-prepared/02-local-scan/03-installed/04-activated/05-verified/05-responses/06-public/07-parser-verified/08-policy-verified；实际白名单stage/release-manifest.json。所有步骤一次成功；末尾本地PowerShell包装数组曾将源码条数显示为1，已直接解析JSON长度纠正为533，不涉及发布或数据变化。
- **状态与限制：** 0032/collector/服务器API和前端配套已启用，无发布阻塞。历史保留、自然位触发而非视频触发、最多一次西柚补充、新费用确认及页码颜色已加载。新检查表仍0行：部署没有新采集，日期失败格要等下一次实际新策略检查生成，不能把未检查日期或早上旧任务回填成失败。真实手动保存/补采/扣费/自动自然运行/浏览器视觉未验；未演练回退，旧HTTP未加密边界保持。

## 最新：自然位缺口条件补采（2026-11-05，本地源码/检查完成，未启用）

- 用户明确允许Sorftime不足时用西柚补齐，在触发范围确认中选“以自然位为准”。这是新策略，取代之前“只用所选一家、绝不备用”；选西柚仍不反向调用Sorftime。不沿用此前服务器发布授权，本轮无服务器/DB/供应商调用，无配置写入或采集派发。
- `collect_pair`拆分单次`collect_provider`：Sorftime先page1，检查精确项目/站点/ASIN/词的D-4…D已有有效自然位（两家历史都算）；缺口才调用西柚一次完整五天窗口，视频缺口不触发，不按缺失天数追加多次。每次保留独立raw/core/usage/attempt及真实参数，原usage两条notes语义不扩增；追加调用前后复核原主来源/组合，停用/切源停止，已有响应不丢。成功空结果不造传输错误或零排名。
- 新`0032_keyword_natural_supplement.sql`只保存文件：`ops.keyword_natural_check`按request/ASIN/词记录实际检查窗口/缺日期/是否补充/主补错误，约束五天且缺日必须在窗内；`mart.keyword_natural_status`按范围/组合/日期选择最新检查，三类noData/requestFailed/notSent，无历史回填。collector只有INSERT、ops_app SELECT、reader SELECT视图；原raw/core/旧mart不动，主来源字段注释同步。没有真实SQL或权限验收。
- 为避免旧受理请求静默增加费用，复用request.notes记录`naturalGapXiyouV1`：OperationsStore仅增加可选InitialNotes，其他调用者仍默认空；新API受理/排程插入时同时写标记，manual按受理notes决定，旧notes为空仍单来源且不生成新检查。新worker缺检查表时在付费前停止，原锁/领取/每日去重/入口不变。新手动POST须带collectionPolicy，否则409 collectionPolicyChanged；config GET检查0032可读后回显能力。
- API在RepeatableRead快照内读取两家排名及实际缺口，真实排名优先覆盖旧缺失；自然位返回naturalFailures与并集日期轴，视频不继承自然位失败格。前端只在有requestId的已检查缺失格显示“抓取失败”，无数字/箭头，tooltip区分缺数据/请求失败/未发送；旧API无能力字段时保留历史读取、禁用立即采集，不冒充补采已启用。费用确认明确最多1主＋1西柚；run completed不等于五天齐全。
- 验证全为离线：既有采集专项和新`check_keyword_natural_supplement.py`通过（含有自然无视频不补、补到11/03但04/05缺、历史复用/精确范围、无反向、旧预算、独立账本、主失败可补、补失败不重试、缺Key不发、切源停止、跨月）；后端71项、Release0警告0错误；前端36项及vue-tsc/build通过，只既有chunk-size提示。收尾修正两条旧“无数据仍为空”提示后仅复核前端构建通过。未改无关断言，未跑全套或真实收费测试。
- 改动：迁移0032、collector＋两专项、KeywordMonitoringQueries/OperationsStore及后端专项、前端API/model/panel/中英文/专项。日志与新后端产物在本会话scratch `keyword-natural-supplement/`。完整契约[自然位补采](../keyword-natural-supplement.md)，旧准确词只读诊断证据保留，未回写早上failed记录。
- **待启用/限制：** 0032未执行、青龙未发布、新API未切换；运行服务仍旧策略，没有自动西柚补采。前端已兼容旧读取并显示未启用门禁。下一步须获得本次服务器数据库＋青龙＋配套API/网页授权，按TXT分步核对无在途后整体启用；不能只发布应用而遗漏0032/采集器。新失败格仅来自未来实际检查，不能为填格重放旧付费请求。SQL实库、真实补采/扣费、视觉未验。

## 最新：页码颜色＋DE准确词日期核查（2026-11-05 10:00–10:12 +08，本地完成未发布）

- 用户再次确认：只按项目/站点所选接口采集，Sorftime若按一次调用取最近20条则保持page1，不实施此前讨论的首次四天回补/此后仅当天。真实总排名不需要显示，颜色改用页码＋页内名次。没有本轮服务器发布授权，不延续09:36发布授权。
- 先给`docs/diagnostics/keyword-monitoring/akku-20261105-01-readonly.txt`，复用已读取严格SSH/机器指纹，仅执行一次REPEATABLE READ READ ONLY事务，限定DE准确词`akku laubbläser`、当前5ASIN、每来源每ASIN最新raw及usage/core/mart；另GET本地config/or/sbv。配置Sorftime、5组合均启用；11/05 09:00运行`km_7c67bcce134945129a458791eefc2b33`确实仅调用Sorftime/page1，最新西柚仍11/04旧运行。
- 原文证明：raw174 B0DHN79DMW自然最新11/02、视频11/03；raw202 B0FGMZ9XXP自然10/31（当前保留西柚到11/02）、SP11/03；raw188 B0FJRML9W6仅SP10/07＋视频10/20；raw195 B0FJRLJ7GB仅SP10/20；raw181 B0FJRMP9DY文本`No relevant data.`。不能用SP/视频日期冒充自然位，也不能用另一个词gebläse akku成功替代本词证据。4份正常原文生产parser重放与mart自然/视频日期位置逐项一致；接口自然19行最新11/02、视频14行最新11/03。现有响应不能证明供应商为何没有新自然位，未新请求供应商或补采。
- `rankMatrix.compareRanks`改为同ASIN/连续自然日比较：页码不同直接定前后，同页才比页内名次；缺必要值不比较，不读取totalRank。面板只保留P页码-位置及箭头，去掉总排名数字/空占位，中英文图例同步；历史合并/Sorftime优先/无来源标注保持。API/数据库历史totalRank不删，后端未改、不编译不重启，本地Vite直接提供新组件/模型。
- `keyword_monitoring.py`仅本地补Sorftime无MCP错误且无有效structuredContent时的单条精确`No relevant data.`识别为空点集；其它文本/错误仍失败，不自动备用/重试，原始证据与用量语义保持。早上raw181旧账本仍failed/unknown，未篡改历史；4条成功Sorftime账本各估算1，不能称实际扣点已确认。青龙尚未发布这6行增量，未来启用需另行授权，勿把本地重放当已修复服务器运行。
- 验证：前端关键词32/32＋vue-tsc/build通过，只有既有chunk-size提示；采集专项离线通过。5份真实Sorftime重放为4份共26core点＋1份空0点，正常数据数量不变。当前真实矩阵经生产parser/model重放自然up5/down3/same1、视频up1/down2，8个totalRank=null单元格着色，例如P3-21→P2-22上升。初次Vite检查错误假设CSS内嵌于组件JS，确认单独style import后只修检查、复用已存响应；不是业务回归，无重查DB/供应商。源码与Vite模块可达不等于浏览器视觉。
- 回执`tmp/keyword-position-date/{summary,parser-replay,parser-replay-fixed,colors-verified}.json`；完整原文/HTTP/脚本/日志仅在本会话scratch `keyword-position-date/`。详见[诊断报告](../diagnostics/keyword-monitoring/akku-20261105.md)。无服务器写入/迁移/青龙发布/服务重启/配置保存/付费调用/Git/子代理/浏览器或全套测试。
- **交付边界：** 本地前端已生效，无本地实现阻塞；服务器网页仍09:36版本，青龙仍旧空文本识别，需新授权才能同步。缺失的新自然位不能制造，若要进一步问供应商需另行有界调用授权；本次不自动追查或付费。

## 最新：关键词历史合并推送服务器（2026-11-05 09:34–09:36 +08）

- 本次用户明确“推送服务器”，仅授权已完成的网页/API历史合并修正。先读项目要求及现态，每个远端步骤先提供`docs/release/server-workbench/keyword-history-01…06-*.txt`；新批次`keyword-history-server-20261105`，未重放旧批次。无Git/子代理/浏览器/迁移/青龙变更/业务配置保存/采集派发/模型或供应商调用。
- 预检固定42.194.143.38:22严格SSH/机器指纹，服务器原版本`fix-20261104T144632Z`、API474988/网关288499健康；0030/0031已安装，4站点采集源均Sorftime。保护当前服务器private/Key/访问密码/nginx/unit及关键词配置指纹，不上传本地私有设置。
- 复用上一轮后端60项/前端28项及构建通过的产物：`tmp/ads-global-fix-activation/api-20261104-230528`＋`frontend/dist`，不重编译。134公开文件、后端11、private0，533源文件打包至上传前保持一致；本地/服务器私有值扫描均通过。包SHA256 `994a9177…8cce9b`，DLL `c02f2d5b…a51675`；服务器原同步脚本复用、private链接保持。安装后原子切current到`fix-20261105T013328Z`，09:34:40只重启API到1001647，网关/三个数据服务未重启；旧版本保留，未发生回退。
- 发布器仅扩展`keyword-history`验收profile：复用既有上传/激活链，新增同范围只读SQL的`DISTINCT ON (asin,source_date)`＋Sorftime优先，比较API整行排名字段及真实日期，避免空表也通过。执行前仅本地语法/SQL生成检查，未重新运行业务套件。
- 09:35服务器46/46通过，09:36本地重放8份真实JSON经生产fetchMonitor/fetchRanks/fetchInventoryAging通过、网络0。当前DE `gebläse akku`自然37行/17日期（10-15…11-04，按实有日期），视频18行/13日期（10-18…11-04），均有Sorftime与西柚行、当前采集设置仍Sorftime，含11-03/11-04；每格唯一、日期轴真实、排名字段与SQL择优结果一致。4范围配置及旧来源409保持；当前前端首页/Operations及库存JS字节与新包相同，来源标注删除来自已验收构建，未冒充浏览器视觉。
- FBA兼容检查通过：当前快照`2026-11-04T17:50:24.9947290Z`（11-05 01:50 +08）已较昨日更新，977行、库存3269850.2050元、75行库龄差异，partial提示仍在；不同快照不强行比较昨日3302566.0541元。此次只读发布不产生该业务数据更新，也未为验收补采。
- 09:36公网无凭据GET401可达，未发公网密码，访问地址与密码不变。收尾核对本地API12808、Vite19828、三隧道PID/创建时间均与发布前相同。回执`tmp/keyword-history-server-20261105/{01-preflight,02-prepared,02-local-scan,03-installed,04-activated,05-verified,05-responses,06-public,07-parser-verified}.json`；实际清单在该目录stage/release-manifest.json。
- **结论：** 历史合并、Sorftime优先及无来源标注已在服务器启用，无发布阻塞；仅采集时使用所选一家、无自动备用的规则不变。真实保存/付费派发/浏览器视觉和回退恢复未验，HTTP未加密既有边界保留。此前“仅本地/服务器仍过滤历史”状态已被本次发布取代，不能把本次授权延伸到未来发布。

## 最新：关键词跨来源历史合并与无来源标注（2026-11-04 23:06 +08，本地启用，未推服务器）

- 用户纠正：已有西柚历史在切到Sorftime后不能隐藏；同一单元格两家都有值时显示Sorftime，不需在结果标注来源。采集仍维持上轮明确的“只用所选一家、无自动备用”，本轮未扩大服务器授权。
- 后端`KeywordMonitoringQueries`仍读0031按源mart，只移除当前采集源过滤；SQL固定项目/站点/关键词/位置/ASIN/日期范围，`MergeRankHistory`在每个ASIN＋日期组里选整条有效Sorftime行，否则保留西柚。无值行不盖住有效历史，Sorftime的null总排名不借西柚填充，日期不补零；按源mart/旧mart/原始数据均不改，无新迁移，青龙不改。
- 前端`keywordMonitoring.ts`保留根providerId作为当前采集配置的回显及过期配置校验，但不再要求行来源等于它，仍拒绝未知来源。面板移除单元格Sorftime字样、tooltip来源、摘要来源和结果区来源说明；设置/付费确认中仍可选择和确认采集来源，中英文提示改为仅影响后续采集。
- 必要检查：后端60项专项（含两家重叠优先/整行不拼接/西柚独有/空行/ASIN隔离/输入顺序/缺日）＋Release0警告0错误；前端28项＋vue-tsc/build通过，仅既有chunk-size提示。采集源码未动，不重复采集测试。发布验收器`deploy/server-workbench/update.py`仅本地修正一条旧“行来源等于配置”断言为两家允许值/单元格唯一；未执行发布器或连接服务器。
- 本地先读取DE配置/自然排名基线，`gebläse akku`在Sorftime配置下0行；确认新构建晚于全部后端源码，再以runtime.ps1实时核对并停API23796。12公开文件候选`tmp/ads-global-fix-activation/api-20261104-230528`，PI后台`a70d4d39-0871-45ce-b20b-486016a56d7f`，新API12808/127.0.0.1:5080，23:06health200；Vite19828/5174与15433/15701/15434隧道保持。private仅登记API PID/时间。
- 真实只读验收：同一DE关键词与日期范围，配置完全未改且仍Sorftime；自然20条、视频10条，均为已存西柚历史；8个实际日期2026-10-26…11-02，单元格无重复、日期轴与行一致、生产fetchMonitor/fetchRanks解析通过。页面源码及Vite模块确认无逐条来源标注；未打开浏览器。重叠Sorftime优先本轮仅合成离线验证，真实数据库尚未用此轮新增Sorftime数据做碰撞测试，不为此采集或写入。
- 证据：`tmp/keyword-history-merge/local-verified.json`；本会话scratch `keyword-history-merge/`含构建/检查日志、before/after响应与只读验证脚本，`keyword-history-merge-activation/`含prepare/stop/verify及API日志。未修改业务配置、调用供应商、迁移、修改青龙、上传或重启服务器；无Git/子代理/全套测试。
- **交付边界：** 本地5174刷新可看到合并历史，无本地阻塞；服务器仍是22:48的选源过滤展示版本，本次没有推送，需另次明确服务器发布授权。真实配置保存、供应商新采集和浏览器视觉未验。历史记录中“所有行必须匹配所选源”“选Sorftime空表属最终展示”已不再是现行显示规则。

## 最新：本地优化推送服务器（2026-11-04 22:48 +08）

- 本次用户明确要求“刚才本地优化了版本，帮我推送到服务器去部署”，仅应用更新；没有沿用历史授权，无Git/Gitee/子代理/浏览器。每个远端步骤先给本地无秘密TXT，固定42.194.143.38严格主机密钥/机器指纹，既有update工具新增独立YFN_DEPLOY_BATCH及inventory-keyword验收profile，不覆盖上次回执。
- 预检服务器仍`fix-20261104T122928Z`，API362720/网关288499健康；0030七列、0031来源列/按源mart均存在，4范围Sorftime配置已就绪。本轮不执行迁移、不更新青龙脚本/排程。私有配置/模型Key/认证文件/nginx/unit合并指纹及关键词配置指纹作为保留基线。
- 复用已通过的本机运行构建`tmp/ads-global-fix-activation/api-20261104-221656`（DLL13:19:05Z）与`frontend/dist`（13:30:25Z），均晚于当前源码/相关配置；无重新编译、无全套测试。533源码指纹上传前一致，134个公开文件、后端11、private0；包SHA256 `65c2f5de…15e0b`，DLL `999a7a88…73b32a`。本地和服务器凭据内存扫描、实际文件白名单与关键哈希通过，服务器同步脚本原样复制，private链接同一持久目录。
- 新版本`fix-20261104T144632Z`安装后原子切current，22:47:58仅重启API（474988）。上一版`fix-20261104T122928Z`完整保留，未触发回退。网关288499及数据库/青龙/Redis启动时间不变，保护指纹保持；本地API/Vite/隧道未操作。
- 22:48服务器定向39项通过：认证/健康、新首页/库龄深层路由/库龄+FBA+运营三JS字节一致；FBA五段选项存在，库龄CNY五段同本机快照977行、库存3302566.0541元、79行ageBalanceMismatch仍partial。4范围配置来源一致，DE自然or/视频sbv回显所选Sorftime且0行/0日期，旧来源请求409/configurationChanged；不混用西柚历史、不触发采集补数据。
- 8份新鲜真实JSON已保存，并仅在本地用当前生产fetchInventoryAging/fetchMonitor/fetchRanks适配器重放通过（4范围+2模式+409+库龄），无追加网络请求，不等于浏览器渲染。22:49公网无凭据GET401通过；密码和访问地址不变。
- 分步TXT `docs/release/server-workbench/inventory-keyword-01…06-*.txt`；回执与样本 `tmp/inventory-keyword-server-20261104/{01-preflight,02-prepared,02-local-scan,03-installed,04-activated,05-verified,05-responses,06-public,07-parser-verified}.json`。更新器为显式批次路径，历史首次部署和上批命令不可盲重放。
- 无本轮发布阻塞；既有Sorftime未入库、来源库龄差异及视觉/真实配置保存/采集/付费调用未验限制保留。未改业务源码，业务模型/Key/数据未写入；数据库结构及青龙先前已授权启用，本次只是应用跟进。当前新发布取代下方“服务器网页/API未上传”的历史现状，不改变未来默认本地规则。

## 最新：关键词选源已启用本机API，服务器仅数据库＋青龙（2026-11-04）

- 用户先强调“授权，但是本地的服务”，经范围确认明确“网页/API仅在本地；授权服务器数据库迁移和青龙脚本发布”。本轮只按此边界实施；服务器网页/API未上传、切换或重启。不新增采集、不调用供应商，不执行配置PUT/刷新POST，不使用Git/子代理/浏览器。
- 分步命令`docs/release/keyword-provider/01…07-*.txt`在每个服务器步骤前提供；执行器`deploy/local/keyword-provider/activation.cjs`复用当前项目严格SSH，固定目标42.194.143.38:22，数据库yfn_data/yfn_admin。预检0031不存在、4个启用站点DE/ES/FR/IT、关键词在途进程/实例/开放请求均0；原10运行/171raw/706core/171用量，core全为西柚。先仅冻结关键词runtime执行开关，原字节存私有700目录/600文件。
- 0031一次成功取得`MIGRATION_0031_COMMITTED`；4个既有范围默认`sorftime-legacy`，名单/组合/启用状态/时间戳不变，raw日期可空，新增按源mart与reader SELECT；旧mart定义、raw/core历史/运行/用量计数不变。真实reader可读新视图444条日值，仍全为西柚；此前临时Sorftime试验未入库。
- 唯一发布文件`collectors/keyword_monitoring.py`→青龙同名文件，SHA256 `112344b59bf1fc26fe791bcaa576cf6bf3364696339d9fe10283c2482c52739b`；原子替换、root:root 0644不变、原文件私有备份。`python -B`导入通过，未执行run。wrapper不动，任务121仍`0 9 * * *`启用/单实例；123仍`@once`禁用/单实例。收尾原字节恢复runtime，`execution_enabled=true`，无手动派发。
- 本机复用`keyword-provider-change/backend`已通过构建，时间晚于当前全部backend源码，含FBA库龄及关键词。runtime.ps1实时验证API9924身份后只停止该进程，12公开文件候选`tmp/ads-global-fix-activation/api-20261104-221656`由PI后台`5cdefb95-73a9-4061-bd8d-863062e94dfb`承载，**API23796/127.0.0.1:5080**，22:17代理health200。Vite19828/5174与15433/15701/15434隧道身份不变；仅更新private运行PID/时间，无私有配置覆盖。服务器API362720/网页288499及数据库启动时间始终不变。
- 22:21只读验收通过：4范围GET配置来源及原名单/组合逐项一致；DE `laubbläser akku` 的or/sbv均回显Sorftime、rows/dates为空，真实前端fetchMonitor/fetchRanks解析通过；请求旧来源xydc得到409、wire code=`configurationChanged`。未为了填充新来源数据触发采集。FBA GET全范围仍977行、快照`2026-11-03T17:50:27.1840670Z`、库存3302566.0541元及79行库龄差异提示保留；首页/Vite面板模块200仅证明源码可达，不是视觉验收。
- 验收脚本首次把模块wire `code`误当通用前端异常的`code`，断言失败但接口实际409正确；修正测试断言，原7份响应离线重放，不重发请求，继续库龄/页面检查后通过。另有本地PowerShell内联引号失败和验收编辑行号偏移，均在本地纠正，不影响业务源码/服务器；没有重跑全套测试或重新编译API。
- 回执`tmp/keyword-provider-activation/{preflight,freeze,migrate,publish,verify,local-verified,local-responses,restore}.json`；迁移启动标记`migration-started.json`防止未知结果重复DDL。本机进程回执/日志位于本会话scratch `keyword-provider-activation/`。私有备份在青龙`/ql/data/yfn-new-private/keyword-provider-20261104/`，不回写旧凭据。
- **状态与限制：** 本机入口`http://127.0.0.1:5174/`可使用新选源功能，无启用阻塞。默认来源当前没有入库排名，旧西柚历史保留；真实保存/新来源付费采集/定时自然运行与浏览器点击未验。服务器仍为旧网页/API，未获得本轮应用发布；不要用它判断新选源功能，或把本轮数据库/青龙授权扩大成服务器应用部署。

## 最新：FBA 库龄数据库＋本机API已启用（2026-11-04 21:54 +08）

- 用户在库龄待启用说明后明确“授权执行”；本轮范围为0030服务器数据库迁移＋本机API切换，不包含服务器网页/API发布、0031关键词变更、采集或浏览器。保留另一会话关键词源码与其未启用状态，复用本会话13:19Z已通过的库龄API构建，不重新编译混入更新功能。
- 每个远端步骤先保存`docs/release/inventory-aging/01…05-*.txt`；连接仅复用已读取的严格SSH transport，固定42.194.143.38/22及保存主机密钥，yfn-postgres/yfn_data/yfn_admin。01只读证实0030未安装、原FBA977行36列。02首次命令失败：JS字符串replace把`DO $$`变成`DO $`；本地复现后03只读核查ageView=null/新增列0/977行，确认无残留；改用replace回调保留分隔符，保留旧尝试回执，04获得`MIGRATION_0030_COMMITTED`。0030源文件未改，不写原始业务数据。
- 05只读验证原36列＋7列、旧字段差异0，源行唯一977/977，yfn_reader可查询；数据库启动时间仍2026-10-24T03:27:34.599208Z。全范围及AZ01/UK两组SQL汇总保存于`tmp/inventory-aging-activation/03-db-verified.json`。库龄大于180按非重叠来源合计，无跨站点乘倍。
- 06–09仅本机：复用已读取的`deploy/local/ads-global-fix/runtime.ps1`，ReceiptName=inventory-aging-local、BuildName=inventory-aging-api；重新核对旧API23140身份后停止，12公开文件候选`tmp/ads-global-fix-activation/api-20261104-215025`由后台任务`8df88289-2cd2-4c89-a5ca-5f044452233d`承载。最终API9924/127.0.0.1:5080，5174前端19828与15433/15701/15434隧道均未变；代理health200，private/local-runtime.json只更新API PID/时间。旧构建保留，无私有配置复制/覆盖，未重启服务器服务。
- 10真实只读核验通过：GET aging全范围及AZ01/UK，与SQL的3金额、3数量、2SKU计数、五段数量逐项一致；两响应通过生产前端parser/model，W格式与百分比一致。FBA options五列及排序选项存在，current/query25行91–180天降序正确，总977。Vite实际提供InventoryAgingView模块200，非浏览器视觉/点击验收。
- 当前快照2026-11-03T17:50:27.184067Z（11-04 01:50:27+08）：全部库存3302566.0541元=330.26W、在售2457625.8303元=245.76W、在途767188.7333元=76.72W；在售15473件，>90天2464件/15.9%/37SKU，>180天487件/3.1%/13SKU。五段4126/2985/5388/1977/487件。**79行库龄合计与在售数量不一致，API为partial且仅ageBalanceMismatch警告；这是来源差异，未修改/凑平。** AZ01/UK296行，库存78.57W、在售66.03W、在途11.64W；19行差异。
- 回执：`tmp/inventory-aging-activation/01-db-preflight.json`、`02-db-apply-started.json`、`03-db-state.json`、`04-db-apply-corrected-started.json`、`02-db-applied.json`、`03-db-verified.json`、`10-local-verified.json`。本机运行回执/日志位于本会话scratch的`inventory-aging-local/`，真实响应`aging-live-responses.json`。本轮无额外构建/全套测试/浏览器/子代理/Git/供应商调用/采集/业务库存写入。
- **剩余边界**：本机模块已可用，无启用阻塞；服务器网页/API未发布，浏览器视觉点击及全范围交互未验；库龄趋势仍未定义。禁止把此次0030授权延伸到0031、青龙或服务器应用部署。

## 历史：关键词监控可选来源＋自然／视频位源码交付（2026-11-04；未启用结论已被上方取代）

- 用户要求改用 Sorftime，同时可选择西柚；经单题确认明确“只用所选数据源”，失败不自动换源。仅本地实施，没有服务器发布／迁移授权；不调用子代理、浏览器或Git，不改其他模块与私有配置。
- `0031_keyword_monitor_provider.sql` 新增配置 `provider_id`（默认Sorftime，迁移执行时既有配置也取该默认）、raw窗口允许null、新视图 `mart.keyword_rank_daily_by_provider`＋reader SELECT。原raw/core历史与旧优先源视图不动；**未执行迁移**，没有真实配置切换。
- 后端 `KeywordMonitoringQueries` 读写来源（省略保留当前，首次Sorftime，非法400）、只允许自然or/视频sbv；手动受理按所选来源检查Key并写provider/interface，ranks按所选来源读取新mart并回显，客户端旧来源请求409。未新增采集链。
- 采集 `keyword_monitoring.py` 改为单来源一次请求、无备用；运行固定受理来源，调用前重读来源／组合，变更则跳过或停止，已在途证据保留。Sorftime仅page1且请求日期范围null，解析实测doc/data与Video Ad，显式User-Agent和Accept；西柚5日窗口保持。原手动／每日入口、锁、单实例／每日去重与账本语义保留。
- 前端监控设置加入Sorftime／西柚选择；自然位默认＋视频位两按钮，SP/SB入口移除。查询绑定来源且拒绝异来源／混源行；提示真实日期、无总排名、用量和保存不采集。旧API无providerId时仍可读旧表，但提示未启用并禁用保存／立即采集，避免旧API忽略新选择。
- 验证：本机已安装uv Python3.11执行关键词专项通过（合成存储/网络，含前次实测格式片段重放）；`backend.tests --only keyword-monitoring` 51项、Release构建0警告0错误；前端 `--only keyword-monitoring` 26/26、`npm.cmd run build`（vue-tsc）退出0，已有chunk-size提示被PowerShell记为NativeCommandError文字但不影响真实退出码。未跑全套／无关测试，未新增付费请求。日志与后端构建在会话scratch `55293ebc-803b-4e8b-ac51-b1eb92462fb7/keyword-provider-change/`。
- 本轮编辑采集文件首次因EDIT_LINES_UNSEEN被拒，工具完整揭示4行后同payload重试成功；无失败版本写入。状态／地图更新前重读，保留同时新增的FBA库龄记录。
- **未启用／下一步边界：** 数据库及青龙在服务器，需本次明确授权后才能应用0031、更新采集脚本并启用配套本机API。当前服务和服务器均未重启、未发布，亦未做真实SQL／配置保存／调度／浏览器验证。源代码通过不代表线上已改用Sorftime；不能只启用API而遗漏采集端。既有真实Sorftime单样本诊断是此前单独授权结果，不是本轮新增采集。

## 历史：FBA 库龄本地源码交付（未启用结论已由下述本轮启用记录取代）

- 授权：仅本地修改；用户允许Sonnet做前端，未授权服务器修改/上传/部署、浏览器、Git或额外审查代理。主代理负责字段核对/后端/中文与集成，Sonnet会话`3778889d-5565-4e65-be3d-9e991ab68faf`仅前端，全部通信英文。
- 数据证据：经现有本机5174只读数据浏览，107与176各一个preview请求（pageSize10），各解析首个非空业务响应；不代表全量或最新历史覆盖。107实际包含月份库龄数量及purchaseCost/arrivedCost；176的91–180同样不可拆分。另一次mart.shops预览pageSize25返回20站点，确认jijia-main的AZ01卖家A1JWOUE79MEWHZ、AZ12卖家AH9EW5IVXV3GY，分别共享37/38、21/22仓。最初整页输出过大，后续仅从scratch回执提取字段和首条，没有重复采集。
- 本地参考SQLite文档99/181只有请求参数；其它入库请求中的币种不能证明107成本含义。用户最终明确确认：purchaseCost是人民币单件采购价，arrivedCost是人民币单件头程费且不含采购，直接相加；这属于用户业务确认，不是供应商文档证明。用户同意五段0–30、31–60、61–90、91–180、180天以上；不估算91–120/121–180，也不造单件或平均库龄。趋势无已定口径，本次不做。
- 数据/API：新`0030_fba_inventory_aging.sql`按batch/page/ordinal追加成本与五段数量到现有mart，不改旧迁移、不改采集链；>180只加6–9月、9–12月、12月以上，不加重叠汇总。`InventoryAgingQueries.cs` GET `/api/inventory/aging?shop=all&region=all`只读mart，EXISTS关联共享仓避免乘站点；`InventoryAgingCalculator.cs`按指定六类总量/在售/在途分别计价，以可售+预留为占比分母，SKU按来源账户+SKU去重。缺失保持null，零分母不算0%，库龄不平衡提示但不凑数/截断。原FBA当前列表/详情追加库龄数量与服务端排序，未迁移时字段为null且不提供新排序；日账/流水不变。
- 前端：库存管理下新增`/inventory/aging`，店铺/区域筛选与显式刷新、七KPI、五段明细和三个环形图，RMB元文本精确换算W；不完整分布不画成100%完整环，已知小计明确标注。增量注册现有ECharts的pie模块，无新依赖；未改其它业务页面。主代理补中文，收窄503提示到确切0030错误，修复新增筛选组件两处事件参数TS7006。
- 必要检查：项目自带SDK `private/tools/dotnet/dotnet.exe` Release编译0警告0错误（最初PATH中的dotnet不存在，实际未执行编译）；scratch纯公式10/10；Sonnet `node tests/run.mjs --only inventory-aging`14/14；最终`npm.cmd run build`（vue-tsc+Vite）exit0，仅既有chunk-size提示。后端Calculate真实生成的合成DTO经生产前端parser/model解析，七卡、W换算、中文、五段及明确迁移错误条件检查通过；这是离线合成数据，不是真实业务验收。检查与构建日志在本会话scratch的`inventory-aging-*.log`、`aging-check/`、`aging-response.json`、`aging-integration.mjs`，后端构建在`inventory-aging-api/`。
- **启用边界/剩余阻塞**：0030仅本地文件，未在服务器数据库执行；API未重启或切换，前端dist已构建但不代表API已支持新路由。没有服务器操作/数据写入/供应商调用/浏览器/全套测试，不声称SQL实库、实际金额与视觉交互验收。当前服务器禁改意味着真实数据仍不能启用；需用户明确授权数据库变更后，另行提供本地txt分步执行0030与API启用。不可自行上传，也不可运行历史部署模板。

## 最新：默认本地运行规则与本机恢复（2026-11-04 20:44 +08）

- 用户纠正：“以后未经允许不可以直接部署服务器，现在本地跑，我让你上传再上传”。已在根`项目要求.md`授权范围明确：默认本地，只有明确指向服务器的本次上传/发布指令才授权服务器操作；笼统“部署”与历史授权不足，不主动上传/切换/重启/回退服务器。本轮未再连接服务器管理通道或操作服务器，原已发布状态保持，不擅自撤销。
- 本地复用`deploy/local/ads-global-fix/runtime.ps1`、`ReceiptName=overview-sales-local`、`BuildName=overview-sales-fix/api`。fresh prepare发现5080/5174均无监听，15433/15701/15434既有隧道保留；stop步骤仅确认端口空闲，无进程被停止。12文件候选`tmp/ads-global-fix-activation/api-20261104-204140`；无重新编译、无业务代码变更。
- 本机API由PI后台任务`b4caf3f4-dc8a-4ec7-aa59-1ce5ddefa902`前台子进程承载，PID23140、Development、127.0.0.1:5080；Vite由后台任务`b97f5d2e-8fc3-418e-bc8b-1fcacb19098c`承载，PID19828、127.0.0.1:5174/strictPort。入口`http://127.0.0.1:5174/`，两应用未配置系统自启。
- 必要确认仅本地首页200且含Vite标识、5174代理health200/ok，三隧道身份保持；`private/local-runtime.json`仅更新local-api/local-web PID及更新时间，无凭据修改/回显。第一次前端登记命令误用PowerShell只读变量`$HOME`被拒，API已核验不重跑，只修命令变量名后前端通过，未重复启动服务。
- 回执/日志在本会话scratch `overview-sales-local/{prepared,stopped,verified,web-verified}.json`及`api.log/web.log`。本轮无浏览器/子代理/Git/业务查询/服务器动作，未追加测试套件；视觉/点击不声称验收。复用经验文件patch被工具三次以`read-before-write`拒绝，已停止修改该文件；项目规则与本地运行记录已成功保存。

## 最新启用：总览/广告日趋势/销售ASIN联动服务器更新（2026-11-04 20:31 +08）

- 用户明确“授权部署”，主代理直接执行，无新增子代理/浏览器/Git/数据库迁移/采集/模型调用。按`docs/release/server-workbench/update-01…06-*.txt`逐步先文件后执行；新增更新入口`deploy/server-workbench/update.cjs`与`update.py`，复用严格SSH通道，回执独立在`tmp/overview-sales-deployment/`。本地API/Vite/隧道未动。
- 预检旧版本`dev-20261104T103546Z`、API288474/网关288499 active；复用上轮最终构建，无重复编译/离线套件。首次本地白名单漏已有静态`mcp/catalog.json`，上传前停止，仅允许该确切路径后成功。新版本`fix-20261104T122928Z`，132个上传文件（后端运行11、private0，另有manifest），包校验/实际白名单/服务器当前秘密内存扫描通过。现有同步脚本从服务器旧版本复制；新private链接既有shared/private/api，未上传本地配置/模型Key。
- 20:31:05 +08原子切current，仅重启API到PID362720，health为server-preview/ok。网关PID288499与三数据容器启动时间保持；应用/模型/同步配置、网关密码/内部密钥、Nginx和unit内容保全核对一致。旧版本完整保留作应用回退点，本次未触发/演练回退，不重放首次安装。
- 20:32定向验收21/21：匿名401，认证首页及销售/总览/诊断三JS资源200且与新版本一致；健康/销售options/广告overview/销售查询200。仅站点49、10-05…11-03、CNY样本：广告30点、30天花费已知，日合计90954.375=总额90954.375；销售pageSize1真实身份含sourceAccount+marketId+ASIN。POST均为既有只读查询，没有追加其他样本或全历史测试。
- 20:33开发机一次无密码公网GET返回401，证实入口可达且要求认证，取代首次部署超时结论。入口仍`http://42.194.143.38:18080/`，账号/密码不变；未向公网发送密码，未改防火墙，HTTP不加密的既有边界保留。
- 证据：`tmp/overview-sales-deployment/{01-preflight,02-prepared,03-installed,04-activated,05-verified,05-responses,06-public}.json`。**部署及本样本通过，无当前阻塞；未做浏览器视觉/点击、其他站点/日期、真实模型或重启恢复验收。** 用户刷新页面加载新版；脚本/回执是本批次有状态步骤，不盲目重放下一批发布。交接编辑曾因同一插入位置重叠被工具拒绝，纠正后写入，未影响服务器。

## 历史源码阶段：总览、异常文案、销售高亮与ASIN诊断联动（2026-11-04；启用状态已被上方取代）

- 本轮明确分工：主代理后端及验收，Sonnet前端实施；先读根目录要求与附件。无浏览器/Git/服务器/数据库/采集/付费调用/服务重启；可选独立ASIN新模块不做，复用现有诊断工作台。
- 总览：移除顶部ProvenanceBar技术元数据及品类/站点贡献区和定位项；保留币种、换汇限制及折叠源警告。净毛利实际映射072的`net_profit`，现总览称“净利润（ERP）”，不另减广告费用、不宣称广告费用包含口径已证实。覆盖30/30仅表示日期已有发布，站点完整性仍可能无法核实；新提示分开说明，不再列空的“缺少：未列出”。
- 广告根因（源码证据）：`AdvertisingQueries.DailySql`按日/币种汇总时丢了`source_account`，`Currency.Factor`按账户月汇率查询因此可把金额变成null；连接按月份拆行的`cohort`又会在跨月区间倍增日事实。现SQL保留账户并连接唯一的`scoped_meta`，总览/前期日曲线及`AdvertisingDetailQueries`使用`MergeBy(...,"business_date")`，先按各账户月汇率换算再按日/目标币种合并；外部返回形状、筛选与总额口径不变。现有`AdvertisingPerformanceChecks`只修正受影响SQL期待及去重参考查询，未跑该整套或实库parity。
- 前端广告全未知时明确提示，不绘空坐标轴、不补0、不隐藏请求错误。父验收发现新覆盖提示读了外层空coverage，已resume原Sonnet仅改为`item.coverage`优先，并将日期文案改为来源中性的“已发布的记录”；共享DataState未改。
- 异常：`noSales4d`文案为“连续4天及以上无销量”；实际连续零销量列仍保留真实天数，14天观察上限显示14+。滞销库存与无销量规则分开说明；原库存门槛及后端评估不变。
- 销售：店铺站点`AZ01EU:DE→01:DE`、`01UK:UK→01:UK`，未知命名原样保留、单行、不改ID。高亮默认关闭、只标数据单元格：净利润/净利率<0；CVR<3%严重、3%<CVR<5%警告（等于3%/5%不标）；ACOAS>15%；退款率>8%。用原始精确小数比较，缺失不标，不改异常模块阈值。ASIN链接携带真实`sourceAccount/marketId/asin`；销售API行身份新增`sourceAccount=r.S("source_account")`，前端parser接入。旧API缺账户时不猜店铺、不生成链接，部署需前后端配套。
- 验证：最终API Release `--no-restore`构建0警告0错误；前端`npm.cmd run build`含vue-tsc通过，仅既有>500kB分块提示。scratch小检查调用实际`AdCurrency.MergeBy`等：7/7（账户/月份换汇、原币隔离、数量不换汇、零/缺失、缺汇率及SQL形状）；前端实际parser/helpers四组通过（单行简写、严格阈值、解析→准确诊断链接及旧响应不猜账户、30/30部分覆盖及真实缺日）。没有新增项目测试文件、没有全套/兜底测试；这不是PostgreSQL真实查询、视觉或点击验收。
- 产物与日志在本会话scratch `overview-sales-fix/`：`api/`、`backend-build-final.log`、`backend-checks.log`、`frontend-build-final.log`、`frontend-checks.log`；检查脚本也仅在scratch。后端仅三份业务源码；前端变更在overview/sales/anomalies及相关parser/type/字典，删除不再使用的`OvContributionChart.vue`，新增`salesFormat.ts`。
- **剩余边界**：本轮源码/离线验收完成，无实施阻塞；未发布服务器或切换本机API，未核实Vite当前加载状态，用户线上广告图表恢复与ASIN点击需启用后另行验证。原缺日、缺汇率、站点覆盖未知仍保留，不保证全部日期均有值。不处理多账户同market的既有options标签歧义，跳转身份不依赖标签。

## 最新：网页/API 首次服务器部署（2026-11-04；服务已启用，公网待用户放行）

- 用户授权当前数据库所在广州腾讯云服务器部署已有内容，应用不用Docker、不用HTTPS、用户自行开端口；明确允许已有Key/应用配置迁移至自有服务器。Gitee及服务器自动构建后置，本轮无Git/子代理/浏览器。
- 只读核对保存目标42.194.143.38:22（严格已有ED25519 known_hosts）、机器指纹、Ubuntu24.04.4/x86_64、yfn_data及既有3容器；不依赖旧项目、不新建采集链。每步先提供docs/release/server-workbench/TXT，再执行并核对回执。
- 本地：Program.cs仅增加显式ServerPreview环境与health模式，保留回环和内部密钥验证；新增deploy/server-workbench首次部署/验证工具。后端Release构建0警告0错误，前端含类型检查build通过（chunk-size提示）；132文件白名单、11个后端运行文件、包SHA256/凭据扫描通过。版本dev-20261104T103546Z。微软官方运行时10.0.13大文件低速下载超时，改官方Blob源续传完成，SHA512一致；没有使用第三方运行时。
- 服务器：Ubuntu源nginx/nodejs/libicu74，安装期间policy-rc.d防自动服务启动，结束移除；默认nginx禁用未启动。新目录/opt/yfn-workbench；独立yfn-workbench-api/web systemd服务active+enabled，API专用nologin账号+127.0.0.1:5080，Nginx HTTP18080全站Basic Auth+同源检查。云安全组/主机防火墙未改，未重启服务器。
- 配置：仅4个应用文件经SSH内存迁移到shared/private/api（0700/0600），14条模型配置原字节一致；只替换同机连接端口、Linux路径和固定同步传输。数据库内目标/人员/监控/MCP配置复用原库，无SQL迁移。访问密码随机生成，只存本地private/server-workbench/access.json；服务器仅密码哈希。管理员SSH凭据不交给API；固定无参数sudo wrapper仅调用既有青龙同步helper，不给通用sudo/Docker组。
- 验收：tmp/server-workbench/08-verified.json 49/49，匿名/错误密码401、跨站403、私有路径404，正确认证首页/11资源/深层路由和关键只读API200，模型字段与Key文件一致，Redis认证PING，3容器StartedAt保持。同步helper源码哈希一致，服务账号同revision/同内容ack通过，worker快照前后不变；无新revision/模型调用/采集派发。
- 公网：09-public-access.json于19:03 +08一次无凭据GET超时，公网未验通；待用户开放/检查TCP18080，不能单凭超时认定哪个防火墙层。未做浏览器、真实Key CRUD、新版本同步、付费模型、采集或整机重启/回退演练；网关账号不是应用人员权限，原actor=local-preview不变。
- 凭据事件：初始PowerShell默认编码解析backend.local.json失败，异常意外输出部分连接凭据/内部预览密钥，已当场说明；后来全部改显式UTF-8与固定异常码，不重复值、不写普通材料。受影响凭据尚未轮换，需另行受控处理；不能声称历史输出已清除。模型文件当时尚未读取，不扩大事件范围。
- 后续：以服务器配置为准，避免本地旧配置覆盖；首次部署脚本带拒绝覆盖门禁，不能当作后续更新命令。Gitee/自动构建另行实施。详见[服务器部署](../server-workbench-deployment.md)；回执tmp/server-workbench/01…09，原本地预览未停止。

## 最新：前后端重启并启用本轮修复（2026-11-04 16:53 +08）

- 用户明确要求“重启前后端”。先复用`deploy/local/ads-global-fix/runtime.ps1`准备、停止、启动、校验API，再按现有Vite参数重启前端；每步执行前提供本地无秘密TXT，命令为`docs/release/ads-global-fix/10-restart-prepare.txt`至`16-restart-web-verify.txt`，未引入新启用框架。
- 采用上轮已编译通过的scratch `global-diagnostics-fix/api`，核对改动源码时间及12个实际发布文件；新API运行目录`tmp/ads-global-fix-activation/api-20261104-164631`，20912→26836，持久后台`eec386d3-7f5b-49c3-ba08-c7ce5c36c28f`。Vite保持原Node及`--host 127.0.0.1 --port 5174 --strictPort`，17388→26792，持久后台`18f93c73-648c-46f2-ad33-798e8800d283`。所有停止操作均先比对本次捕获的PID/创建时间/可执行文件/命令行，而非历史PID。
- 恢复验证：API经原代理health200/ok；前端重启后首页200且为Vite、诊断options经新代理200并读回`currencies.default=original`；新API身份不变，15433/15701/15434三个隧道PID/创建时间/命令行均不变。仅更新`private/local-runtime.json`中local-api/local-web PID与更新时间，未回显私有配置。
- 本会话scratch `global-diagnostics-restart/`保存prepared/stopped/verified/web-stopped/web-verified及API/Vite日志。未追加编译、测试套件、业务样本、浏览器、模型调用、采集或数据库修改；本轮是服务恢复与新构建启用，不是全局真实数值/视觉验收。以下源码阶段的“未启用”描述已被本条取代；下钻原错误根因仍未被证实。

## 历史：全局范围与诊断显示纠正（2026-11-04源码阶段；启用状态已被上方取代）

- 用户指出搜索词全局、投放词全局的当前/全局数值相同。根因在共用 `AdvertisingWorkflowQueries.Global`：非合并 `SearchKeyOf` 使用含 campaign/group/target 的 `TermIdentityKey`，查询虽取了关联活动，取桶时却排除其他活动同词。现普通模式用规范化完整搜索词，合并模式仍用同词多重集合；分页过滤改用同一组匹配键，不再用当前词序预过滤。缺失词继续保留来源身份，明细活动/广告组/投放对象信息、当前活动或当前关键词过滤、所选ASIN关联活动范围不变。真实只有当前范围有记录时两列仍可能相同，不人为制造差额。
- 诊断币种：新增本模块 `DefaultCurrency=original`，不修改其他模块共享默认；同步 options、缺省请求、前端初始及无cur的URL分支。显式cur继续尊重，工作台头部按钮使用父页面的币种选项/汇率能力并回传选择。新增活动根字段 `impressions7/ctr7/cvr7`，接入现有同一7日活动汇总；DTO→parser→type→卡片完整接线，下钻KPI显示曝光/点击率/转化率。用户已确认“报告”指曝光。旧后端缺少新增字段时只显示“—”，不伪造0；保留共享活动及粒度不可相加提示。
- 必要验证：系统PATH无dotnet，改用项目自带 `private/tools/dotnet/dotnet.exe`；最终 API Release build 0警告0错误、`npm.cmd run typecheck`通过。scratch `global-diagnostics-fix/checks` 仅5项无网络离线断言：同词当前5/全局12、合并纳入倒序词后23且排除额外词、空词隔离、默认original、显式CNY。未跑原专项整组或全量测试，未改依赖。
- 下钻：用户提供页面 `http://127.0.0.1:5174/overview/diagnostics?acct=jijia-main&mkt=49&asin=B0FJRML9W6`，表示活动卡片直接下钻报错。只读GET现运行版本的活动列表200/13条，沿首项活动 `172183445844132` 请求广告组200/4条，截止2026-11-03、CNY。日志只有启动信息，无异常根因；用户随后说“似乎现在正常了”，立即停止追加请求/复现。没有修改下钻SQL或掩盖错误，不能称原错误已查明并修复。回执在本会话scratch `global-diagnostics-fix/drill-before.json`、`drill-adgroup-before.json`。
- 本轮无浏览器/子代理/Git/付费模型/采集/数据库变更/服务重启。此前译文、泛组精及JEV顺序切换保持。新后端构建在scratch `global-diagnostics-fix/api`，**运行API仍是此前启用版本，本轮全局修正及卡片新增字段尚未在线启用或业务验收**；启用需本轮明确授权，复用现有分步脚本、先给无秘密TXT，不能重放历史PID。状态与诊断契约已更新，模块结构未变不改地图。

## 最新：JEV顺序切换纠正并启用（2026-11-04 15:34 +08）

- 用户明确要求失败自动向下尝试渠道直到成功，并指出检查/防御流程过重。主代理承认原“失败即停”不符合要求，停止额外选样、测试和付费实测。
- `JevJudgementQueries`从选中配置起按保存顺序遍历启用且受支持的配置，每项每个缺失列一次；先读全链成功缓存，成功列立即保存并带入下一配置，实际模型/渠道留在结果；暂时失败记warnings，最终成功不再带失败状态。前端等待时间按候选配置数扩展，文案同步。配置/Key/模型/顺序均未改。
- 纠正前唯一授权实测：默认TypeSafe `mc_a0094104765c/jev-latest`、词`b0dnk1tn9n`，本地200但partial、上游HTTP451，1次供应商请求，数据列未发、无缓存写入，费用unknown；不是Key无效证明。06旧有界诊断仅适用于旧单配置版，禁止重放新链。
- 纠正后仅API Release编译（0警告0错误）及前端typecheck；无新增/重跑测试或模型调用。复用[09分步命令](../release/ads-global-fix/09-enable-fallback.txt)，17160→20912，12文件运行目录`tmp/ads-global-fix-activation/api-20261104-153247`，持久后台`9377561a-8e1a-4c9c-9f29-25358594e451`；health200、前端与隧道不变，仅运行记录PID/时间更新。此前26576退出检查抢先，经只读确认退出后启用17160，未重复停止。
- 证据在本会话scratch：`ads-fix-activation/`（初轮与451）、`jev-fallback-activation/verified.json`（最终启用）、`jev-fallback-build.log`、`jev-fallback-typecheck.log`。广告核验先遇空广泛分类，改同站点手动活动后遇多ASIN，用户纠正即停止，**无非空样本验收成功**。新JEV切换链未付费实测，不把编译/health当业务成功；无浏览器/子代理/Git/采集/数据库变更。

## 历史：广告全局与 JEV 初轮源码修复（被上方启用和纠正取代）

- 范围：用户点名投放词全局指标缺失、当前投放词触发搜索词无译文、各入口同名标签简写、JEV全失败。先读根目录要求；主代理直接实施，无子代理/浏览器/Git，不沿用历史部署或付费授权。
- 指标根因：`backend/Modules/AdvertisingWorkflowQueries.cs` 的 `KeywordRecords` 月度/窗口/最终SELECT只带cost，导致同名关键词表及下钻其他指标无源值。补齐impressions/clicks/ad_sales/ad_orders三段投影，monthly JSON同时带cost/ad_sales，显式report_kind=keyword以保留关键词身份/匹配/投放状态；不改变过滤、关联活动或最新竞价来源。移除空期cost补0；直接依赖`AdvertisingQueries.AdCurrency.ScaleParts`增加一行null保持，避免新金额字段换算后缺失变0。
- 前端：`GlobalPanel.vue`已有缓存查询但译文v-if只允许globalTerms，现取消该TAB限制；所有同名投放词计数共用此组件，改短字典泛/组/精，无额外空格，未记录/未确认启用仍为—。普通匹配类型列保留全名；没有新增自动翻译或付费请求。
- JEV：现有按钮→POST→AskAsync调用链存在，历史官方httpStatus与中转成功记录只能说明当时结果。匿名GET `https://docs.typesafe.ai/api/system-one.md`确认state允许string/object/array，现有对象请求不构成已知协议错误，未猜改。传输新增内部UpstreamStatusCode，非2xx原因显示HTTP码（不回显上游body/Key）；前端批失败直接显示去重原因。后端未执行列由failed改missing、origin保持notAttempted；单元格区分“未执行”，兼容旧后端failed+notAttempted，不把部分未返回写法算全失败。无自动重试/渠道兜底/配置排序变更。
- 必要验证：`node tests/run.mjs --only ads-global-fixes` 3/3（SQL投影源码契约、译文条件、真实MatchChip SSR简写）；`--only jev-judgements` 23/23；`npm.cmd run build`退出0（vue-tsc通过，既有chunk-size提示）。`dotnet build backend.tests/Yfn.Workbench.Checks.csproj -c Release --no-restore -o <scratch>/ads-fix-checks/backend` 0警告0错误；`--only jev-judgements` 78项通过，fake provider/store，networkCalls=0、databaseConnections=0。未执行SQL，不能把源码断言称为真实数据验收。
- 证据：本会话scratch `829882cc-a896-4cd0-8386-b6ca4e54bf70/ads-fix-checks/`下ads-global-fixes.log、jev-judgements.log、frontend-build.log、backend-build.log、backend-jev.log；官方文档`jev-system-one.md`。无全套检查/哈希清单/预防性框架。
- 启用边界：未重启/切换API或发布前端、未检查当前服务/私有配置、未连数据库/服务器、未调用模型。前三项为源码完成，JEV真实供应商失败仍未解决；下一步需要单独授权本机API启用，再针对用户选定配置和一条真实词进行明确预算的付费诊断（不重试、不改Key/模型），先拿到准确HTTP状态，不能承诺现有渠道已通。结构/模块关系不变，地图不改。

## 最新：四组导航重排与逐级折叠（本地源码与构建完成）

- 用户明确要求主代理直接实施，不调用其他agent或浏览器；先读根目录《项目要求.md》。本轮仅导航范围，历史分工与部署授权不沿用。
- 总览→总览、异常；运营仓→运营大盘、销售表现、广告活动、库存管理（国内库存、FBA库存、FBA货件运输时效）、经营诊断、异常、促销日历、售后表现；基础资料→Listing信息、店铺信息；设置→数据接口（保留数据库浏览/MCP浏览/数据采集）、MCP服务（密钥/运行与用量）、API Key管理。售后入口复用原产品评论页，双异常共用原异常页；目标管理不在本次菜单清单内，原`/goals/performance`及其实现保留。
- 实现：`config/navigation.ts`重排；`NavRail.vue`按钮、箭头、`aria-expanded/aria-controls`与逐级`v-show`；`stores/shell.ts`保存会话内展开状态与当前组，`navGroups.ts`/`TopBar.vue`保持共享异常入口上下文；当前路由祖先自动展开，项目列表可独立折叠，移动抽屉点击分组不关闭。仅同步路由sectionKey与中英文导航文案，路径/参数/业务逻辑不变。
- 最终检查：`node tests/run.mjs --only shell-navigation` **31/31**；包含四组顺序、嵌套库存/设置、共享异常唯一高亮、无DOM客户端实际按钮处理器与路由切换检查。`npm.cmd run build`（vue-tsc+Vite）exit0，既有chunk-size提示保留。初轮29/31，两处SSR断言精确匹配完整class导致失败，按类名匹配并保留数量/高亮断言后通过；随后补当前组跟随路由同步并最终复验通过。
- 证据：会话scratch `eb85b5c9-2834-47e1-854e-73c5477cd722` 下 `navigation-tests.log`、`navigation-tests-final.log`、`navigation-build.log`、`navigation-build-final.log`。未运行全套测试/浏览器/真实业务请求，未改依赖、私有配置、后端、数据库或采集，未重启/部署服务；不把本地构建当作运行激活或视觉验收。

## 硅基误换模型已恢复千问（2026-11-04 12:44 +08）

- 用户明确要求恢复原 `Qwen/Qwen3.5-4B`。此前将curl示例的 `deepseek-ai/DeepSeek-V4-Flash` 当作换模型要求是父代理误解；历史V4三词HTTP200/1.438s仅证明DeepSeek，不是千问修复。
- 新增窄范围操作 `deploy/local/translation-routing/restore-qwen.cjs` 与先行本地TXT `12-restore-qwen.txt`，Node语法检查通过。按02暂停任务125、active0；经现有API PUT仅更新mc_f9a7ad052ee6的model、Secret=null保留原Key，其余公开设置与JEV完整读回相等。随后只读远端确认Qwen/rev_6，四primary身份不变、routing源码hash45eef…fcb75a/runtime04116…be7c11不变。未发布源码、未改DB、未调模型、未派发任务。
- 12:44:11按11-four-resume恢复原 */10，isDisabled0/active0、schedule.enabled=true、reason null、rev_6 synced。计数26182有效/25883缓存/299待译且失败/3461排除；latestRun仍为恢复前12:40账本，不能把其DeepSeek译文冒充千问结果。已有缓存/失败记录不删改；原千问超时仍待另行验证，不宣称连通性修复。
- 回执 `tmp/translation-routing/qwen-restored.json`、带时间后缀qwen-restored及four-primary-resume回执；现行模型以Qwen/rev_6为准。初版configure和four-primary order/install脚本是历史一次性发布步骤，禁止重放以免再次换回DeepSeek；此后变更须先读取当前配置并尊重明确模型名。

## 翻译渠道纠正：硅基/讯飞/老魔/腾讯全部第一梯队（2026-11-04 11:36 +08，取代初版三主一备）

- 用户纠正后直接窄修：primary为硅基V4-Flash、讯飞spark-x2.6、老魔“翻译”、腾讯hy-mt2-lite，fallback=[]仅移除专用备用角色，四主之间仍逐级有限兜底；1000词各250。原三主一备是父代理误解，不能继续当现行契约。
- 代码仅 `translation_routing.py` 主渠道/worker上限3→4，检查补8项（原113＋路由69通过，零真实网络/DB/provider）；发布脚本新增 `four-primary.cjs`，保留旧pack不重放。先暂停125且active0，再按09/10/11 TXT分别排序、发布、恢复；Key/模型/启停/JEV与原预算、缓存、词冷却不变，rev_5 synced。
- 实际发布routing源码SHA `45eef837…fcb75a`、runtime `04116c5a…be7c11`；仅这两文件改动，备份远端private `backups/translation-routing/four-primary-glakv5in`；哈希/导入/四primary角色及服务器内1000合成词250×4纯分配通过，providerCalls0。11:36:52任务125恢复 */10、isDisabled0/active0；未额外手动派发或模型探测。
- 11:36 API计数26167有效/25752缓存/415待译，其中410为历史失败，新增5个词；不把纯分配检查当真实翻译验收，后续自然tick和全量完成待查。回执 `tmp/translation-routing/four-primary-{order,install,resume}-latest.json`、`four-primary-installed.json`，历史初版promoted/published保留但不再代表当前路由。现行契约见[四主渠道路由](../translation-routing.md)。

## 业绩目标：姓名搜索下拉与万元（W）输入已交付

- 分工与范围：Sonnet 仅修改业绩目标前端与对应说明；父代理只核对、执行既有检查及记录验收。未改后端/数据库/迁移/依赖，未重启服务，未执行真实目标写入；其他工作记录原样保留。
- 姓名：新增 `PgNameSelect.vue`，新建/改名支持下拉建议、完整或部分姓名查找和手动名称；销售身份使用账户＋负责人精确键，按姓名/账户片段筛选，不用搜索文本替代提交身份。全名“邱晓美”或“邱”“晓”“美”均能匹配，同名不同账户不合并。
- 金额：目标录入 W=10,000 人民币元，精确小数点移位，输入 `100` 提交 `1000000.00`；`1.5`→`15000.00`，`0.000001`→`0.01`。支持六位有意义的 W 小数以保持分精度，空白/null 与 0 区分，最大值换算后校验；历史金额不改，打开旧值不产生草稿，失焦不重复缩放，未修改的同月另一字段保持原元值。草稿为 W 文本、并发比较基线和 API 数据仍为元；目标、相关比较金额及历史展示标明 W，精确元值保留在带单位提示中。
- 验证：Sonnet 模块 94/94 与前端构建通过；父代理执行 scratch `w-replay.mjs`，打包当前生产 model/decimal/API 适配器并用本地 fetch 捕获载荷，21 项通过、退出 0（无网络或业务写入）；覆盖精度/上限/旧值回显、销售/利润及未改字段载荷、姓名中间字/同名账户/无结果。另只读获取现有 Vite 5174 提供的 `PgNameSelect.vue`、`pgModel.ts`、`PgPlanPanel.vue` 三模块成功，核对搜索控件属性与万元转换代码已提供。
- 限制：浏览器中的真实下拉、输入法、点击和持久保存流程未实测；不把辅助函数/载荷检查或源码 HTTP 可达称为视觉验收。前端说明见 [performance-goals-frontend.md](../performance-goals-frontend.md)。

## 最新：翻译三主渠道均分与有限兜底已启用（2026-11-04 11:21 +08；真实失败补译尚未验收）

- 用户授权：按给定硅基 `/v1/chat/completions` 与 `deepseek-ai/DeepSeek-V4-Flash` 修复并测试；后台讯飞spark→老魔→腾讯hy-mt2-lite分摊，不是所有词先走第一家，失败留记录再逐级兜底。父代理直接实施，未另调用子代理/浏览器/Git；不改JEV、前端或数据库结构。
- 前置实时诊断（10:47 +08）：任务125按10分钟执行；26162有效/25752缓存/410待译且失败，全部冷却，407 TRANSPORT/3 MALFORMED，词累计失败最多13次。近24h硅基Qwen0译/335失败词次，讯飞spark-x2.6 348译/1082失败词次，腾讯lite78译/0失败，老魔0译/3失败；词次不是独立词/HTTP请求数。旧后台无跨渠道兜底、每轮从首lane分配；本地与远端旧hash `de408340…d013d` 一致。诊断最初401是未带本机访问头，QL400是旧诊断credential来源不匹配，SQL读取失败是多行JSON解析问题；已改用5174代理/当前Collection.Target/完整JSON解析获得真实证据，不是翻译服务故障。
- 硅基：只用选定原Key在远端内存换模型/基址，1次3词有界请求、45s上限、无重试/无入缓存，11:01:50实测HTTP200、1.438s，便携风扇/花园水管/咖啡杯映射完整；回执 `tmp/translation-routing/siliconflow-v4-probe.json`，费用unknown。随后经现有API保存模型、保留Key并排序三主一备，`rev_4` synced；其他保存项不删除/停用、未纳入后台显式路由，JEV字段读回未变。
- 实现：`collectors/translation_routing.py` 近似按词数均分、十分钟时段轮换余数/小队列、同配置串行且最多3 worker；剩余主渠道→硅基备用，每批至多4配置、全轮120次尝试（含兜底）、问题配置暂停1h。每次尝试重查缓存/版本/Key并持精确词锁；失败checkpoint先落库再兜底；存储不确定或版本变化立即停发。保留旧词冷却，一条耗尽链只递增一次词失败次数。`translation_automation.py` 记录phase/HTTP status/异常类型/格式reason，不保存秘密/URL/原文/响应；收尾改clock_timestamp。账本channels增加assigned/requests/fallbackTranslated/exhausted/failures/circuitUntil/workerErrors，root failed=最终耗尽词数，channel failed=供应商失败词次，不能混加；API仍只回原字段，未新增UI。
- 验证：最终独立临时目录离线检查原113+新61通过、零网络/DB/provider（`offline-passed.json`）；Node相关脚本语法检查通过。源码SHA worker `fe9260e8…8e51f7`、routing `e9134c5e…17fb74`，线上逐文件一致、导入和runtime回读通过。步骤TXT `docs/release/translation-routing/01..08` 每次执行前已提供，先暂停125且active0；只发布两源码+实际runtime增量，备份在远端private `backups/translation-routing/release-mltygye3`。
- 有界实例18065，11:19:43→11:19:47、exit0，run `tranrun_110fd55cff4f488daed4e95f75e6bbbe`，三主一备/rev_4正确；**410词仍冷却，0请求/0译/0失败，partial**。不把空跑当三渠道连通或真实失败兜底通过。11:21:33恢复原50/120/480预算，11:21:54恢复任务125 */10，isDisabled0/active0、schedule.enabled=true、reason null。没有再次派发，没有清除历史冷却；完整回填尚未完成。
- 证据与后续：`tmp/translation-routing/{offline-passed,siliconflow-v4-probe,published,promoted,configure-latest,canary-submitted,status-latest,resume-latest}.json`；另保留带时间后缀回执。继续查进度只用 `node .\deploy\local\translation-routing\control.cjs status`（先提供06-status.txt），不要重跑canary制造重复请求。尚待实际正常tick的补译与失败接手、费用/长期稳定性；无剩余源码/部署阻塞。详见[路由契约](../translation-routing.md)。

## 最新补充：前端空团队状态域修复（2026-11-04，仅前端；运行响应解析复核通过）

- 现象/根因：空名册时 `/goals/performance` 报 `$.team.goal.salesTargetState` 非法。后端 `SumKnown` 零人员有意返回团队 `empty`；前端把个人合计域错用于团队字段。初次 HTTP 验收只看 200，没有跑过生产前端解析器。
- 修复：`frontend/src/api/performanceGoals.ts` 新增 `TEAM_TOTAL_STATES = complete|incomplete|empty`，仅用于 `plan.team` 与 `dashboard.team.goal` 的 sales/profit 目标状态；个人域与 `team.goal.state` 不变。空态 UI：总览提示条、团队目标显示"暂无目标（还没有参与人员）"、月度目标页空态按钮，均可跳转"目标设置"。后端/迁移未改；API PID 26576 与迁移 0029 保持有效，未重启。
- 证据：两份真实空返回的离线回归（`frontend/tests/performanceGoals.test.ts` 73 项通过、`npm run build` 通过）。父代理随后经现有 Vite 5174 重新获取运行中的 dashboard 与 plan/2026 JSON，使用 Sonnet 提供的 scratch 重放工具打包并调用当前生产 `parseDashboard` / `parsePlan`，两份均 `RESULT: PASS`（exit 0）；团队 `empty`、目标/实际/完成率 `null` 原样保留。再次读取 Vite 实际提供的 adapter，确认 `TEAM_TOTAL_STATES` 含 `empty` 且四处团队字段使用该状态域。抓取响应与重放工具仅在会话 scratch；未改后端、未重启、未做浏览器验收或真实写入。

## 最新：绩效/营收目标在本机预览实际激活（2026-11-04；迁移 0029 已执行一次、API 已切换；未做真实 CRUD/并发/浏览器验收）

- 授权与范围：用户授权本机预览激活，按既有 `docs/release/performance-goals/00-order.txt` + 01..09 逐步执行（每步本地命令 TXT、读回执后再继续）。父代理执行服务/DB 步骤；DeepSeek 只修复两处脚本缺陷与 04 校验器，未改实现、迁移、前端或私有配置；无新增依赖、无采集/青龙/模型/翻译/JEV 调用、无业务数据写入。
- 数据库（`yfn_data`，`yfn_admin`，PostgreSQL 17.11）：02 预检最终 `ok=true`（迁移 absent、6 表 absent、`schemaVersion=3`、0 warnings）；03 只执行**一次** `0029`（SHA-256 `f912ecf1cb492db8c4ffb3716edddfbcc7b8070d961d76eab8d6870011c1fa79`、12548 字节），回执 `MIGRATION_0029_COMMITTED`，6 表 complete 且行数全 0，`core.schema_version` 前后均为 3，其余 ops 表与角色未变。
- 04 最终校验 `ok=true`、`failures=[]`、`warnings=[]`：`roleProbe.ok=true`（`yfn_ops_app` 回滚内读回 2 人/1 身份/2 计划/1 转移/3 审计，`personUpdated=1`，残留 0）；4 个追加式探针（audit/transfer 的 UPDATE+DELETE）全部 denied；`readerProbe.ok=true`（`yfn_reader` 只读重放 6 事实行、35 覆盖日、90 汇率单元格；6 张目标表 SELECT 与写权限均 false，按系统目录 OID 解析：audit 231009 / person 230913 / plan 230949 / source_identity 230928 / target 230968 / transfer 230991）；实时 CHECK 定义：`performance_goal_target_sales_target_check` = `CHECK (((sales_target IS NULL) OR (sales_target >= (0)::numeric)))`、`performance_goal_target_profit_target_check` = `CHECK (((profit_target IS NULL) OR (profit_target >= (0)::numeric)))`；探针残留与表行数全 0。审计序列可能因回滚探针前进，无任何持久探针行。
- 修复的两处脚本失败（均保留失败回执，未改 DB 权限/schema/迁移）：① 02 首次 `ok=false`、`code=NEW_SERVER_IDENTITY_UNREADABLE`，在建立任何连接前因 `remote.cjs` 的根路径 `'../..'` 解析到工作区 `deploy` 而不是仓库根；改为 `'../../..'` 后**只重跑 02**（`02-preflight-failed-root.json`）。② 04 首次 `ok=false`：两个约束文本片段不匹配（`CONSTRAINT_FRAGMENT:target:sales_target >= 0`、`CONSTRAINT_FRAGMENT:target:profit_target >= 0`）加 `READER_PROBE_FAILED`（detail `PERMISSION_DENIED:ops`），而回滚角色探针、4 项拒绝与残留 0 已然通过；校验器改为容忍 PostgreSQL 对 `>= numeric 0` 的精确渲染（保留约束语义断言），并把 reader 权限断言从文本 `ops` regclass 改为解析系统目录 OID；**只重跑 04，未重跑 03**（`04-verify-failed-validator.json`）。
- 服务（本机，先停后起，每次一步）：01 准备中新 Release 构建 0 警告 0 错误（父代理执行），暂存**恰好 12 个运行时文件** `tmp/performance-goals-activation/api-20261104-101957`，`Yfn.Workbench.Api.dll` SHA-256 `ff6582fa08bc44bd3548d52bea43d2183f40c707abccba87de5825f7d6500cb5`，5 个模块标记全中，DLL 不旧于任何 backend 源文件。05 只停身份核对过的旧 API **13704**（旧 DLL `tmp/business-diagnostics-activation/api-20261101-203516`），`processGone=true`、5080 释放，Vite 17388 与 db/ql/redis 隧道保持（`keptServicesUnchanged=true`），未连数据库。06 以 `--urls http://127.0.0.1:5080 --contentRoot backend` 前台启动候选，作为 PI 持久后台任务 `4f0e686a-e068-48df-9ee4-b7c1b8a3764d` 的子进程承载 → **PID 26576**；不是 Windows 服务、无开机自启。旧 DLL 保留，仅作受控回退，本次未使用。
- 07 只读核验 `ok=true`、`failures=[]`：直连 5080 与经 5174 代理 health 均 200（`status=ok`、`mode=local-preview`）；options、roster/2026、plan/2026、dashboard、dashboard?year=2026&quarter=4、audit?limit=5&offset=0 全部 200 且无失败；`businessDate=2026-11-04`、`lastElapsedDay=2026-11-03`、currency=CNY、actor=`local-preview`；plan 含 `transferredMonths`；名册/计划/仪表盘/审计人数与行数均为 0（有效未配置状态，未伪造）。`observedOwnerIdentities` available、8 行、未截断——这是**来源数据的负责人身份，不是 8 名已配置员工**。未发起任何持久化 POST/PUT/PATCH，未调用模型/翻译/JEV/采集/供应商。
- Vite 5174 对 `/goals/performance`、`/src/router/index.ts`、`/src/api/performanceGoals.ts`、`/src/views/goals/PerformanceGoalsView.vue` 均 200 且含预期标记——仅**源码/HTTP 可达**，不是浏览器渲染、点击或视觉验收。
- 08 只读复核 `ok=true`：6 表行数全 0、探针残留全 0、rowCounts 与 04 相同、`schemaVersion=3`、无关 ops 表与角色未增删。09 收尾：仅 `private/local-runtime.json` 的 `processes.local-api.pid`（26576，previous 13704）与 `apiUpdatedAt` 更新，其他运行时条目与凭据未变；未改采集、定时任务、Redis、Vite，未调用任何供应商/模型。
- 持久回执：DB 侧 `tmp/performance-goals-activation/{02-preflight,03-apply,04-verify,08-postcheck}.json`，失败回执 `02-preflight-failed-root.json`、`04-verify-failed-validator.json` 一并保留；本机侧已脱敏回执复制到 `tmp/performance-goals-activation/local/{01-prepared,05-stopped,07-verified,09-finalized}.json`。原始 HTTP 载荷与 API 日志仍在会话 scratch `performance-goals-activation/`（只读响应目录 `http/20261104-103608/`）；未复制 `private/`、appsettings、凭据或原始日志到仓库。
- 未验证/限制：真实目标 CRUD、转移、400/409 冲突、并发冲突演练、浏览器渲染/点击/视觉、非本机预览认证与真实登录均未执行；名册仍为空，需用户在页面配置人员与历史身份；`actor` 仍为 `local-preview`。离线检查 89（后端）/64（前端）为上一轮结果，本次激活**未重跑**。
- 契约见 [performance-goals.md](../performance-goals.md)，前端说明见 [performance-goals-frontend.md](../performance-goals-frontend.md)。

## 历史（已被上方 2026-11-04 实际激活取代，保留源码轮记录）：绩效/营收目标后端修复轮 2 + 前端源码已存在（2026-11-01，当时仅本地源码；迁移未执行、API 未启动、未启用）

- 范围：仅绩效/营收目标。未实现产品图片/COS、项目/任务目标、新认证、日拆分、预测或定时任务；未改前端、依赖、采集、Git、私有配置或运行中的服务。
- 后端新增：`backend/Modules/PerformanceGoalContracts.cs`（纯规则：范围/截止/合计/费率/版本/转移判定/转移版本门/历史投影/身份文本/金额与 JSON）、`PerformanceGoalActuals.cs`（精确身份 + 按账户×业务月份 CNY 换算 + 覆盖判定 + 不补零）、`PerformanceGoalStore.cs`（`ops.performance_goal_*` 读写、事务内 before/after 审计、revision、转移）、`PerformanceGoalQueries.cs`（12 个 `/api/performance-goals/*` 端点）；`Program.cs` 增加一次 store 注册与一次 `MapPerformanceGoalQueries()`。实际值走既有 reader（`mart.reporting_sales_daily` 的 `sales`/`net_profit`，`salesAnalysis`+`asin`；`mart.exchange_rates`；`mart.reporting_coverage`），目标/人员/名单/转移/审计走既有 `ConnectionStrings:OperationsConfig`；两者角色不互相扩权。
- 语义要点：月度 CNY 目标是唯一存储真值（`null`=未填，`0`=明确零，非负两位小数），季度/年度派生且缺月即为 `null`+缺失月份；不做月中折算。人员 `personId` 稳定，显示名可改不重新归属；历史身份 = 精确 `(source_account, owner)` + 包含式月份窗口（`sourceAccount`/`ownerName` 按原样保存与匹配，**不 trim**，仅拒全空白与原始长度 > 200），不做模糊匹配、不用当前 Listing 负责人，重叠声明拒绝/读取按 unknown。年度名单逐月，历史年份不删不改；有金额月份不能直接取消参与（409 `monthHasTargets`）。转移仅同一自然年度尚未开始月份，必须带两侧当年计划 `fromRevision`/`toRevision`（缺失/非正数 400 `revisionRequired`；两侧计划行锁定后先比较，任一侧过期 409 `staleRevision` 且不写入任何目标/名单/转移/审计，不静默读最新版本），源目标行保留 `state=transferred` 证据并移出源名单，`GET/PUT /plan/{year}` 的 `people[].transferredMonths` 恒存在、只读、按月份升序、最多 12 条、不计入任何合计；参与月份被全部转出的人员仍在 `people` 中可见，但不计入 `team.peopleCount`/团队目标。实际截止亚洲/上海最后已结束业务日；未来期间 `notStarted`；非完整自然月区间只返回区间实际、无可比完成率；缺汇率/冲突/缺覆盖/事实字段不全 → unknown，已覆盖月无行 = 真实 0；负净利润与 >100% 原样保留。所有写入需原因、同事务审计、`actor=local-preview`（本机预览无登录，不冒充真人），版本过期 409 `staleRevision`，缺表/缺连接 503。
- 数据库：新增迁移 `database/migrations/0029_performance_goals.sql`（6 张 ops 表；`yfn_ops_app` 最小权限，transfer/audit 仅 SELECT+INSERT，reader 不扩权，`core.schema_version` 不变）。**未在任何数据库执行**；API 启动不建表，缺表 503。修复轮 2 未改动 schema。
- 前端：源码已在 `frontend/`，路由 `/goals/performance`（name `performance-goals`，懒加载 `views/goals/PerformanceGoalsView.vue`）。**前端构建/测试与最新集成修复结果一律以 [performance-goals-frontend.md](../performance-goals-frontend.md) 为准**（初始结果：构建成功、43 项模块测试通过，Sonnet 随后做窄范围集成修复）。本文件与本仓库地图不复制其结论，也不声称已启用。
- 验证（离线，仅本模块，修复轮 2）：`dotnet build backend/Yfn.Workbench.Api.csproj --no-restore` 0 警告 0 错误；`backend.tests` 构建 0 警告 0 错误；`--only performance-goals`，**89 项通过**（exit 0，`networkCalls=0`、`databaseConnections=0`）。原有 77 项全部保留通过（区间/截止、派生合计与缺失月份、0 vs null、零目标/未知实际/负利润/>100%、金额与 JSON 契约、精确身份与多身份、按账户月份汇率、缺汇率/冲突/覆盖不足/真实零、子月区间、转移守恒与拒绝顺序、版本语义、`personIds` 空值/空白/显式选择、按来源账户逐日覆盖、团队已知小计 null/0、全 CNY 空汇率表、身份锁键与重叠规则）；修复轮 2 新增 12 项（转移两侧版本缺失/过期/匹配/先于变更、`transferredMonths` 投影与历史可见性/只读/不计入合计、身份文本原样与空白拒绝）。语义与并发边界见[绩效目标](../performance-goals.md) 4.3/4.4/4.5/第 8 节。
- 未运行：0029 迁移、真实 SQL/角色探针、真实并发冲突演练、API 启动、真实 HTTP、浏览器、前端构建/测试、部署。不得据此声称数据库、并发或运行时集成已验证。
- 交付契约（路由/字段/枚举/错误/503/部署前置/前端建议）：[performance-goals.md](../performance-goals.md)。前端交付说明在 `docs/performance-goals-frontend.md`（由前端任务维护）。

## 最新：经营诊断 V1 本机启用与浏览器验收（2026-11-01，AI不接入）

- 用户授权实现独立可视化诊断板块，并单独允许本机API切换和只读浏览器；附件指定fresh DeepSeek后端、fresh Opus前端、父代理不写实现。无Git/新依赖/服务器部署/数据库迁移/采集/模型调用/业务写入；父代理仅记录、验收和执行子代理编写的本地脚本。
- 后端新增BusinessDiagnosticsContracts/Evaluation/Queries及检查，四个GET：options/dashboard/asin/advertising。源码评审定向修复ASIN归属与adType/覆盖/同粒度比较/截断/FX元数据；真实响应再修区域首行null、D30分母、日均标签、Decimal桥对平和仓区币种误推。最终128项离线检查、Release0警告0错误。最初默认全套有既有Top100状态断言失败（未动）；后续只跑本模块。
- Opus前端新增 `/overview/diagnostics` 导航、四卡/趋势/规则分布/重点ASIN，宽版利润/库存/多周期工作台与广告逐层下钻；AI下一版本占位，无配置CRUD。中断后原代理ID不在当前TaskList，确认无并行写者后fresh Opus保留既有文件完成检查。末次标签窄修“平均单件净利润为负”与关键词匹配2→广泛。最终诊断25/25、导航26/26（前轮未改后不重跑）、build通过；旧chunk警告保留。
- 本地启用逐步TXT：`docs/release/business-diagnostics/01…05`，脚本 `deploy/local/business-diagnostics/`。首候选16988→18644；中断时最终prepare已完成、未stop，续接先核验实际命令/创建时间，再18644→**13704**。最终12文件白名单 `tmp/business-diagnostics-activation/api-20261101-203516`，持久后台 **eec4ca7f-ae06-4e7a-aee5-3708bb034db7**；Vite17388、隧道2876/Redis19572不变，只更新runtime API PID/时间。不是Windows服务、无自启。
- 最终真实样本：`jijia-main/49/B0FJRML9W6`、2026-10-31、CNY。库存1377，区域7/14/30销量68/138/226，加权日销9.414285714…、可售146.267071320…，按返回操作数核算一致；店铺利润桥1693.156250−242.356250=1450.800且reconciled=true。真实四层广告GET已通过。
- 实际前端parser11/11：final options/dashboard/asin与earlier四层广告响应（报告逐份标来源），含异scope拒绝与三段childDrillQuery。浏览器另实时点击完整链：ASIN→电池广泛活动→gebläse akku组→同名投放词→53搜索词，证据表按需展开50行；7/14/30花费203.85/568.50/588.60。完整/部分/共享/归因提示均保留，未测试全部53条分页。
- 浏览器受限CDP不允许Emulation.setDeviceMetricsOverride，改同源iframe1440/768/390：首页document等于视口，ASIN抽屉body无横溢出，数值抽查无裁剪、ASIN保持；不是移动真机。临时iframe已清除。一次隐藏导航抽屉被查询为空后改查 `.bd-drawer.open`，并非业务页空白。控制台曾有ECharts containLabel兼容提示，图表实际渲染，不声称零告警。
- 验收中PowerShell默认编码读中文JSON失败，改显式UTF8读取同一文件成功；无因此重采/额外业务请求。一次契约文档Edit遇EDIT_LINES_UNSEEN，按工具完整揭示锚点修正，无覆盖旧文件。
- 证据在本会话scratch `diagnostics-backend-fix2/{checks,build}.log`、`diagnostics-activation-final/{01-prepared,02-stopped,04-verified,05-finalized}.json`与`http/20261101-204526/`、`diagnostics-frontend-resume/`、`diagnostics-frontend-fix1/`；早期广告链JSON在`diagnostics-activation/http/20261101-202250,202332,202351,202414/`。最终交付详见[契约第13节](../business-diagnostics.md)。
- 当前无V1启用阻塞；**不声称完整根因引擎**：mart尚缺COGS/平台费类型、净利润广告包含口径未证实，残差仅算术；AI待下一版本。未全店铺/全日期/全部广告类型/业务写/真实模型/真机验收；默认优先UK店铺的完整数据表现也未穷举。用户查看入口 `http://127.0.0.1:5174/overview/diagnostics?acct=jijia-main&mkt=49`。

## 最新：JEV 真实调用有界实测（官方首条失败、Emrank 中转两列成功；2026-11-01 18:17–18:18 +08；非完整验收）

- 授权边界（用户明确）：仅官方 `mc_a0094104765c` 与中转 `mc_59cdf6da3f8b`、同一 1 条真实搜索词、合计最多 4 次付费列请求、不重试；第二官方 `mc_d9ea1f45653c` **未测试**。父代理未写业务代码/脚本或测试；只读有界回执。
- 配置现状（`preflight.json`，settings/options/lookup 三个 GET 均 200）：3 条已启用 JEV 配置——`mc_a0094104765c`（TypeSafe，`https://api.typesafe.ai/v1`，`jev-latest`，优先级 1，默认选中）、`mc_d9ea1f45653c`（TypeSafe，`jev-latest`，优先级 2）、`mc_59cdf6da3f8b`（Emrank，`https://emrank.tech/v1`，`typesafe/jev-latest`，优先级 3）；因此“JEV 凭证 0 条/缺真实 Key”只是 14:41 激活时的历史状态，已被本条取代（旧回执保留不改）。
- 样本与证据口径：DE / 来源 `jijia-main` / SP / ASIN `B0FWR3LSTR`（显式解析）/ 广告组 `402452333283425` / 词 `b0dnk1tn9n`（ASIN 形态的观测搜索词，不是自然语言质量基准）；selected 2026-11-01 有 1 展示 / 1 点击 / EUR 0.52 / 0 订单；d7（10-24…10-30）、d30（10-01…10-30）、d60（09-01…10-30）覆盖均 complete 且 `missingDates=[]`，但该词 `noRecord`——是“已覆盖当天无记录”，不是缺失报表日，也不补零。
- 官方首条（`official-response.json`、`official-settled.json`）：`POST /api/ads/jev/judge` 本地 HTTP 200、`partial=true`、2323ms；词义 `failedCodes=[{kind:semantic, code:httpStatus}]`（传输层未捕获上游真实非 2xx 状态码），数据 `notAttempted`；`proven=false`、`persisted=notNeeded`、无 resultId。即 1 次上游请求、无成功结果、无缓存写入；不能据此诊断为 Key 无效、配额耗尽或未知模型，未重试、未换别名/配置。
- 中转（`relay-response.json`、`relay-settled.json`）：同一请求本地 HTTP 200、`partial=false`、`persisted=saved`、3860ms，`providerProof` 两列均 `fresh`（非缓存复用）；请求与返回均为 `typesafe/jev-latest`（具体版本仍是未解析别名）；词义 `irrelevant` confidence 0.02（probabilities relevant 0.33 / uncertain 0.32 / irrelevant 0.35 → 2% 不构成可靠结论），数据 `insufficientEvidence` confidence 0.99；resultId `jev_759e46717fad45638549dccd477f4e88` / `jev_c6c3ee9647624a56b1091b6e1017c655`；用量 input 621+1664=2285、output 47+66=113、total 2398；**费用 unknown，不记 0**。
- 预算与副作用：共 3 次供应商请求（官方 1 + 中转 2），在 4 次授权预算内；仅中转产生 2 条正常 JEV 缓存结果行；无广告/ERP/业务运营写、无真实 Key 或配置改动、无别名变更、无重启/部署、无其他测试/浏览器操作。
- 收尾只读（`postcheck.json`）：两次 `GET lookup` 均 200；中转当前 `cached` 且 resultId 与保存值一致（`statusMatch=true`、`resultIdsMatch=true`）；官方当前状态为 `missing` 而保存状态为 `failed`，故 `statusMatch=false` 是“失败不缓存”的预期行为，**不是成功**；`ok=true` 只证明缓存一致性，**不证明官方供应商通过**，也不得把官方因本地 HTTP 200 改判为已验证。
- 剩余/下一步：官方首条失败的确切上游状态码与错误体需另行有界授权诊断（现有回执只有 `code=httpStatus`）；第二官方 Key 未测；中转仅本次样本可用且严格 Choice 解析兼容，不等于模型准确或覆盖未来输入；无浏览器验收。因优先级 1 仍可能失败，用户当前应在 JEV 面板**显式选择 Emrank**（不是自动回退/自动降级）；不自动改存储顺序或默认值。
- 证据：`tmp/jev-live-trial/{preflight,official-response,official-settled,relay-response,relay-settled,postcheck}.json`；口径与限制见 [JEV 搜索词判断](../jev-search-term-judgements.md)（第 0 节）。

## 历史：JEV 搜索词判断实际激活（本地预览，2026-11-01 14:41 +08；已被上方 18:17 真实调用实测条目取代，回执保留）

- 授权与执行方式：用户明确授权上线；父代理未写任何脚本/业务代码，按 [docs/release/jev-activation/00-order.txt](../release/jev-activation/00-order.txt) 的本地命令 TXT 逐步执行（每步先给本地 TXT 链接），每步读回执再继续；DeepSeek 只准备脚本与 TXT。
- 数据库（服务器 `42.194.143.38` / `yfn_data`，角色 `yfn_admin`）：0028 只执行**一次**，迁移 SHA-256 `a8d26094e2c48c21f5fce3be1c30f4bab24ad61682b3c580007b55d8b1f64623`（4393 字节），回执含 `MIGRATION_0028_COMMITTED`（`tmp/jev-activation/03-apply.json`）；新增 `ops.jev_search_term_judgement` 16 列 + 主键 + 12 个 CHECK 约束 + 指纹索引，`core.schema_version` 前后均为 3；`yfn_ops_app` SELECT/INSERT 允许、UPDATE/DELETE 拒绝，`yfn_reader` 未扩权；`yfn_ops_app` 真实角色 UNNEST 插入/回读两条合成行后回滚，残留 0 行；`yfn_reader` 证据 SQL 在真实样本上成功（`04-verify.json`）。无业务数据写入。
- API 切换（本地）：12 文件白名单产物 `tmp/jev-activation/api-20261101-143854`；先单独停旧 API **19828**（Vite 17388、DB 隧道 2876、青龙隧道 2876、Redis 19572 未动，`05-stopped.json`），再以 `dotnet Yfn.Workbench.Api.dll --urls http://127.0.0.1:5080 --contentRoot backend` 前台启动候选 **16988**（`06-api-runtime.log`），由 PI 持久后台任务 `58c01175-0dc4-47d9-bfe7-7393a8d0313a` 作为前台子进程承载，非 Windows 服务、无自启；`private/local-runtime.json` 仅由脚本更新 `processes.local-api.pid` 与 `apiUpdatedAt`。
- 07 核验结果：`07-verified.json` **ok=false，唯一失败 `JEV_MODEL_NOT_CONFIGURED`**（JEV 凭证 0 条）。健康：直连 5080 与经 5174 代理均 HTTP 200；model-settings 缩减为计数/状态（`jevStatus=implemented`、`jevCount=0`、`jevEnabledCount=0`、`translationCount=11`，无 secretHint）；options `available=false` 且回显正确来源（jijia-main/SP）、ASIN 与窗口日期（上海今天 2026-11-01，selected 11-01、d7 10-24…10-30、d30 10-01…10-30、d60 09-01…10-30）；五个 Vite 源模块 200 且 marker 命中。**这些只说明 API/UI 源码已供应，不是浏览器视觉验收，也不证明供应商连通性。**
- 未做（保持未知）：未发送 `POST /api/ads/jev/judge`，未调用任何供应商，未新建/修改/同步任何 Key，未做浏览器视觉点击；官方 TypeSafe 与 Emrank 中转的真实连通性、响应兼容性、判断质量与费用均未验证；翻译自动化未改动、未重启、未触发。
- 08 只读复核：`08-postcheck.json` ok=true，判断表行数前后 0/0、探针残留 0、`schemaVersion=3`、权限与结构未变。
- 唯一剩余前置条件：用户自行在设置页填入对应签发方（TypeSafe 官方或 Emrank 中转）的真实 Key，之后**另行授权**发起一次有界真实推理；因此 07 仍为不完整、不声称已完整验收；这属于配置缺失，不是需回滚的基础设施故障。
- 证据：`tmp/jev-activation/{01-prepared,02-preflight,03-apply,04-verify,05-stopped,07-verified,08-postcheck}.json` 与 `06-api-runtime.log`；口径与限制见 [JEV 搜索词判断](../jev-search-term-judgements.md)。离线 77/22 与构建为上一源码轮结果，本次激活未重跑。

## 最新（修正轮）：JEV 首版缺陷修复（2026-11-02；未部署/未迁移/无真实调用）

- 背景：首版源码通过离线检查但存在已确认缺陷（来源越界、币种缺失、覆盖来源、分列持久化停止、前端身份/生命周期、聚合列诚实性、设置状态分支），本轮全部修复；不是重新设计。
- 后端（`Modules/JevJudgementContracts.cs`、`Modules/JevJudgementQueries.cs`）：商品行保留真实 source/market/ad_type，按唯一（来源、市场、广告类型）过滤后才推导 ASIN 选项/关联活动/广告组归属，空白或冲突身份拒绝；options 与 lookup/judge 共用 `ResolveScopeAsync` 与同一截止日；空白 group_id 不再是关联键；`Aggregate` 增加 `CurrencyUnknown`（缺失/空白币种时金额与金额类比率未知，计数保留）；`Coverage`/`ProjectionWarnings` 只看相关接口码+日期；`SearchRows` 按请求精确写法与“当前区间 ∪ 近60天”取 ASIN 关联全部活动证据（不再套用当前下钻）；四个周期统一分类、部分指标保留；响应/提示词/指纹补商品标题来源/站点国家/排除与关联身份/投影警告，PromptVersion v2；`RunAsync` 每列成功后先保存再开始下一列，失败/未知列后不再发起付费请求并标 `notAttempted`。
- 前端：`api/jevJudgement.ts` 判断请求 120 秒有限超时、响应范围/ASIN/凭证/精确写法集合校验、kinds/成功率校验；`composables/useJevJudgements.ts` 显式 `selectAsin/selectCredential`（中止+失效+清空）、页面 ASIN/活动切换清空选择、`onScopeDispose` 中止、选项失败清空、运行快照；`JevJudgementBar.vue` 使用 setter 与严格 canJudge 并显示 ASIN/标题来源/站点；`JevJudgementCell.vue` + 新纯助手 `detail/jevCell.ts` 按全部请求写法判定、部分/失败显式展示、周期名+日期与指标标签化、部分指标仍显示；`ModelSettingsView.vue` 按实际 `jevStatus` 分支 pending/implemented，新增 `models.jevStatusPending/jevNotePending` 中英文案。
- 检查（修正轮 2 只重跑相关项）：后端 Release 构建 0 警告 0 错误；`--only jev-judgements` 77 项通过（exit 0，含证据 SQL 词过滤器与 trim 字符集断言）、`--only model-translation` 102 项为上一轮结果（本轮未重跑）；前端本轮 `--only jev` 22 项通过（exit 0）、`npm.cmd run build`（含类型检查）通过（exit 0），`--only model-translation` 16 项为上一轮结果（本轮未重跑）。日志在会话 scratch `jev-judgements-fix1/`（上一轮）与本轮 `jev-judgements-fix2/`。
- 修正轮 2（仅两处，其余结论不变）：`frontend/src/views/advertising/detail/jevCell.ts` 的列状态改为按返回决策推导——只读缓存未命中（`status=missing`、无 label）是“未判断”（pending），只有返回结果全为真实 `failed` 才是失败，失败与未判断混合为部分并单独列出失败写法；`common` 仍要求所有请求写法都有成功/缓存/规则 label 且一致（新增 `failed` 列表；`JevJudgementCell.vue` 多一行失败写法说明与中英文案）。后端 `Modules/JevJudgementQueries.cs` 的 `SearchRows` 搜索词过滤改为 `btrim(search_term,@termtrim)=ANY(@terms)`，`@termtrim` 绑定 `JevJudgement.TermTrimChars`（`string.Trim()` 的字符集，含制表符），群体校验/`SameTerm`/SQL 共用同一 trim 集合，不做小写化或词序归一；语句与参数提取为 `SearchRowsSql`/`SearchRowsArguments` 供离线检查断言真实过滤器。未改 collector、未改 PromptVersion。
- 限制：未应用 0028、未重启本机 API、未部署、未发起真实 JEV/中转调用、未做数据库/浏览器/网络验证；本轮未写入真实 Key，也未检查私有存储内容；真实费用 unknown；`jevStatus=implemented` 仍不代表已就绪。详见[JEV 搜索词判断](../jev-search-term-judgements.md)。

## 最新：JEV 搜索词判断源码实现（2026-11-02；未部署/未迁移/无真实调用）

- 改动（后端）：新增 `backend/Modules/JevJudgementContracts.cs`（纯口径：精确写法身份、D-2 滚动 7/30/60 窗口、按广告类型覆盖码、原始币种合并、规则门、指纹）、`backend/Infrastructure/JevProviderTransport.cs`（官方/中转精确基址→路径、严格 Choice 请求/响应解析、有界读取、无重试/无回退）、`backend/Infrastructure/JevJudgementStore.cs`（`ops.jev_search_term_judgement` 追加式缓存，`OperationsStore` 读/写，24h 新鲜度）、`backend/Modules/JevJudgementQueries.cs`（options/lookup/judge 三端点与可离线测试的 `RunAsync` 编排）；`Program.cs` 注册；`ModelSettingsQueries.JevStatus` 改为 `implemented`。
- 改动（数据库）：新增 `database/migrations/0028_jev_search_term_judgement.sql`，仅文件，**未执行**；`yfn_reader` 不加权，不改已执行迁移。
- 改动（前端）：`types/jevJudgement.ts`、`api/jevJudgement.ts`（严格解析）、`composables/useJevJudgements.ts`（显式动作、分批、停止、迟到响应忽略、范围变更清空）、`detail/JevJudgementBar.vue`、`detail/JevJudgementCell.vue`（两列+证据展开）、`SearchTermsPanel.vue`/`GlobalPanel.vue` 两列表与按钮（仅全局搜索词，不含目标/关键词 TAB）、`CampaignDetailView.vue` 传范围；`i18n/{en,zh-CN}.jev.ts` 与新 `models.jevStatus/jevNote/jevEndpoint` 文案；`api/modelSettings.ts` 接受 `implemented`/`pending`。
- 行为：唯一付费动作是显式“JEV 判断本页→开始判断”，每批 ≤10 个精确写法顺序执行并在失败/部分失败时停止；lookup 只读缓存；页面/日期/下钻/ASIN/模型/刷新/翻页变化会中止并清空；报表过期禁用。词义只发标题/站点，数据只发四窗证据+归属；两列独立，置信度/概率为模型实际返回，规则门 confidence=null。多 ASIN 组 MIXED 整组计入一次，排除行显示数量；多币种金额未知，不累加重叠窗口，`noRecord` 不是 0。
- 检查：后端 Release 构建 0 警告 0 错误；`--only jev-judgements` 48 项、`--only model-translation` 102 项通过；前端 `npm.cmd run typecheck` 通过、`--only jev` 15 项、`--only model-translation` 16 项、`--only termParity` 25 项、`--only tabs-sticky` 35 项、`--only advertising.test` 21 项、`--only asinBinding` 6 项通过，`npm.cmd run build` 通过。日志在会话 scratch `jev-judgements/`。
- 限制：未应用 0028、未重启本机 API、未部署、未配置真实 Key、无真实 JEV/中转调用、无数据库/浏览器/网络验证；中转响应契约未核验；真实费用 unknown；`jevStatus=implemented` 不代表可用或已就绪。详见[JEV 搜索词判断](../jev-search-term-judgements.md)。

## 最新：JEV 新增官方 TypeSafe 配置预设（2026-11-01；推理仍未接入）

- 改动：`frontend/src/views/modelSettings/credentialForm.ts` 增加 `JEV_OFFICIAL_PRESET`（TypeSafe）、`JEV_PRESETS` 与 `JevPreset`，`beginCredentialEdit` 新增仅用于新增条目的 `preset` 参数（默认 `relay`，保持旧调用行为）；`ModelSettingsView.vue` 的 JEV 分组改为“添加 TypeSafe 官方配置”与“添加 Emrank 中转配置”两个按钮，基址不再用中转 URL 作 placeholder，Key 提示区分签发方；`en.models.ts`/`zh-CN.models.ts` 更新 jevNote/jevEndpoint/channelHintJev/baseHintJev/modelHintJev/keyNote，新增 addOfficial/addRelay/keyNoteJev，并移除“未配置官方供应商”旧说法；`model-translation.test.ts` 扩到 16 项。
- 行为：官方新增预填 `TypeSafe` / `https://api.typesafe.ai/v1` / `jev-1.14.0`（固定版本，无 `typesafe/` 前缀）；中转新增仍 `Emrank` / `https://emrank.tech/v1` / `typesafe/jev-1.13.0`；两者 Key 均空；编辑/“添加另一个 Key”即使传入预设也保留原 channel/baseUrl/model/enabled；翻译新增仍空白；基址只填 `/v1`，提示区分将来 `POST https://api.typesafe.ai/v1/systemone` 与 `POST https://emrank.tech/v1/decisions`，JEV 表单不显示 `/chat/completions`。
- 状态：仅两个配置预设，无 JEV 推理/路由/客户端/检查连接按钮，`jevStatus` 仍 `pending`，未调用任何模型/中转；Key 须按预设使用对应签发方（TypeSafe 账户 Key / Emrank 中转 Key），不可互换；本次任务未保存真实 Key，也未检查私有存储内容，用户之后在现有设置表单自行填写。
- 官方依据（本轮主代理仅匿名 GET 文档，无 API 请求）：`https://docs.typesafe.ai/introduction/quickstart.md`、`https://docs.typesafe.ai/api/system-one.md`、`https://docs.typesafe.ai/models.md`；选用固定 `jev-1.14.0` 而非会变的 `jev-latest` 别名。
- 检查：`node tests/run.mjs --only model-translation` 16 项通过（exit 0）；`npm.cmd run typecheck` 通过（exit 0）。日志在会话 scratch `jev-official-implementation/logs/`。无浏览器/部署/真实 API/数据库/供应商推理调用；未验证真实 Key、响应契约、可用性或模型质量。

## 先前状态（已被上条取代）：JEV 仅配置 Emrank 中转预设（2026-11-01 11:30 +08；未接入推理）

- 改动：新增 `frontend/src/views/modelSettings/credentialForm.ts` 作为表单初始化助手；`ModelSettingsView.vue` 增加 JEV 表单预填、专属提示与状态文案；`en.models.ts`/`zh-CN.models.ts` 增补对应键；`model-translation.test.ts` 增加 5 项测试。
- 行为：新 JEV 表单渠道 `Emrank`、基址 `https://emrank.tech/v1`、模型 `typesafe/jev-1.13.0`、Key 空；编辑/“添加另一个 Key”保留该条 channel/baseUrl/model/enabled 且 Key 空；翻译新表单仍空白；JEV 提示不显示 `/chat/completions` 追加文案，并说明将来请求 `POST https://emrank.tech/v1/decisions`（model/state/questions，Bearer），但当前代码不追加路径也不发请求。
- 状态：仅配置预设，无 JEV 推理服务/路由/调用，`jevStatus` 仍 `pending`，官方供应商未配置；用户尚未保存真实 Key，未测试连通性。
- 检查：`node tests/run.mjs --only model-translation` 14 项通过（exit 0）；`npm.cmd run typecheck` 通过（exit 0）。日志在会话 scratch `jev-preset/logs/`。未用浏览器、未发 HTTP/DB/provider 请求、未改后端/依赖/部署。
- 限制：未验证真实 Emrank Key、无响应契约、无实际 JEV 调用；不宣称可用。

## 最新：翻译自动化第二轮结束（2026-11-01 00:29 +08；全量回填未完成）

- 本条取代下一节“全量回填进行中”的现场数字与 worker 哈希（46 缓存/111 检查/`3f4fc0dc…e59b2`）。
- 实测：API 19828 的 `GET /api/translations/automation` HTTP 200（5174 同源代理），计数 25040 有效/2946 缓存/22094 待译/3310 失败/排除 3292，失败是待译子集。Key `rev_2` 已应用 11 条；任务 125 cron `*/10 * * * *` 启用、reason null；除这些外无配置/Key/cron 改动。
- 账本：首次全量 11912 finished；第二次 11927（SCHEDULED）2026-10-31T16:20:00Z→16:28:01Z、exit 0、1700 译/1500 失败、partial。实际缓存分布：老魔翻译/翻译 1050、腾讯 hy-mt2-lite 596、hy-mt2-plus 700、hy 3150、讯飞 spark-x2.6 450；11 条均有调度资格，不保证各自成功。全量回填仍未完成，供应商 45s 超时与 MALFORMED 响应未解决。
- worker：修复批次按 lane 分组的 FIFO 队列缺陷，改为轮转交错（不再首个 lane 独占）；113 项离线检查（含新增 2 项断言）通过；最终 SHA-256 `de4083400ab0bdefb395e7c52de8a235bddc5ef320cfdd3a641f9e2a2a1d013d` 于 2026-10-31T16:28:46Z 发布，只替换 1 个文件、已备份、root 644（`11-parallel-publish.json`）。13 暂停测试让第二轮跑完而未 kill（`13-pause.json`）；16:28:59Z 恢复，isDisabled 0、active 0（`13-resume.json`），下一个 00:30 tick 才消费最终队列，**未实测**。
- 已知账本口径：started/finished 用事务内 `now()`，可能取到事务开始时间而低估真实耗时；时长以青龙实例为准，不宣称亚秒级。**本轮不改代码，只在此记录一次。**
- 证据：`tmp/translation-automation/` 下 `02-offline-check.json`、`11-parallel-publish.json`、`13-pause.json`、`13-resume.json`、`09-read-result.json`（16:28:28 快照，早于最新发布与恢复；最新 HTTP 另行独立确认）。未用浏览器，Key 真实删除/CRUD 未实测，12 全局/4 host/2 同 Key 仅源码+离线证据。

## 最新：搜索词翻译自动化已启用（2026-11-01 00:11 +08；全量回填进行中，实际完成未证明）

- 本条取代上一节“仅源码交付”。0027 已实际执行并通过真实角色回滚探针（`tmp/translation-automation/03-migrate.json`，`core.schema_version` 仍 3）；worker 修正版发布成功，最终 SHA-256 `3f4fc0dc…e59b2`，只替换远端 `translation_automation.py`，旧文件已备份（`11-parallel-publish.json`）；发布前离线检查 111 项通过（`02-offline-check.json`）。
- 任务 125 已启用：cron `*/10 * * * *`、allowMultiple 0、runtime 50 词/批、120 批、480 秒，手工派发已提交、最新账本 running；计数 25040 有效/46 缓存/24994 待译/10 失败/排除 3292（`10-enable.json`）。**没有全量完成证据**；`09-read-result.json` 是源码交付前的有界运行快照（partial：腾讯 hy-mt2-lite 5 译，讯飞/硅基流动各 5 次 TRANSPORT 失败），不是最终结果。
- Key 配置 `rev_2` 已同步：11 条、逐条精确匹配、远端 0600（`07-sync.json`、`09-read-result.json`）；未来网页 CRUD 自动同步只有代码与离线证据，**真实删除未实测**。编码修复经实际同步成功验证，但原始精确根因未证明。
- 供应商实测（`12-provider-diagnose.json`，各 1 次单请求）：讯飞 `spark-x2.6` HTTP 200/8.577s 成功；硅基流动 `Qwen/Qwen3.5-4B` 在 response_headers 阶段 45.069s `TimeoutError`，**不是 Key 无效**（无 401/403），其接口文档 502 未修复。失败 lane 暂停本轮、词条冷却 24h，精确缓存防重复计费；12 全局/4 单 host/2 同 Key 上限仅离线证据。已启用配置均有调度资格，不保证各供应商成功。
- API 19828 健康（`06-verified.json`），PI 持久任务 `de703cf4-06ad-4487-91c5-145643cb795d`；Vite 17388/隧道 2876 未动。同步后定时运行不需要本地 PC，网页 UI 仍需本地 API。手工翻译页保留，不宣称已改为并行。Python 111 项（`02-offline-check.json`）、后端 51+102、前端 8+9+build 为既有报告证据，本轮未重跑。

## 最新：搜索词翻译自动化源码（2026-11-01；迁移/部署/调度/真实调用均未发生）

- 用户批准：数据库全部广告搜索词+关键词文本译为 zh-CN，青龙每 10 分钟处理新增/后续投影词，不依赖本地 PCs；多渠道并行处理
  **不同**批次（不重复计费），保留人工翻译与缓存；网页 Key 增删改/启停/排序自动同步**仅翻译**配置到青龙，JEV 不同步。
- 后端（DeepSeek 会话）：`TranslationAutomationQueries.cs`、`Infrastructure/TranslationAutomationStore.cs`（版本闸门读写）、
  `TranslationAutomationService.cs`（先 bump→保存→推送→ack 的串行事务）、`TranslationSyncTransport.cs`（固定 node 子进程，
  仅 stdin 传快照，只读 stdout ack）、`TranslationCandidateReader.cs`（reader 连接只读 mart 来源）、`TranslationTermLocks.cs`
  （精确词 advisory lock）、`Modules/ModelSettingsQueries.cs`（新增 `POST /api/model-settings/sync`，翻译组变更过闸门，JEV 不变）、
  `Modules/CollectionScheduler.TranslationAutomation.cs` + `CollectionScheduler.cs`（可选 capability，实时校验命令与 `*/10 * * * *`）。
  worker：`collectors/yfn_translation.py`、`collectors/translation_automation.py`、运行时示例、离线检查；链路：
  `deploy/translation-sync.cjs` → `deploy/qinglong/translation_sync.py` → `/ql/data/yfn-new-private/translation-keys.json`(0600)。
- 新增 `database/migrations/0027_translation_automation.sql`（**仅文件，未执行**）：`ops.translation_automation` 单行闸门 +
  版本序列 + run 账本 + attempt 冷却；`yfn_ops_app` 闸门 SELECT/UPDATE、run/attempt 只 SELECT；`yfn_collector` 闸门 SELECT、
  缓存 SELECT/INSERT、attempt/run SELECT/INSERT/UPDATE；`yfn_reader` 不新增权限；`core.schema_version` 仍 3；不改既有迁移。
- 实测（离线，无网络/DB/SSH/模型）：`--only translation-automation` **43 项通过**，`--only model-translation` **102 项通过**
  （既有 lookup/translate 契约未回归），后端与 tests 构建 0 警告 0 错误，`node --check deploy/translation-sync.cjs` 通过。
  Python 检查脚本本机**未运行**：本机无可用 Python（WindowsApps 存根、无 WSL），且不允许安装/远程执行。
- 未做：执行迁移、role 回滚验证、发布/部署、创建同步连接文件、创建或启用青龙任务与 cron、任何真实 provider 调用（费用
  unknown，不记 0）、前端页面。真实 SSH/helper 写盘/跨进程并发上限仅有代码级与离线证据。
- 发布步骤文件（只含非密命令与占位符，未执行）：`tmp/translation-automation/02-migration.txt` + `02-verify-0027.sql` +
  `02-rollback-check.sql`、`03-publish-whitelist.txt`、`04-sync-activation.txt`、`05-first-bounded-run.txt`、`06-schedule-enable.txt`。
- 已知限制：关闭本地 `TranslationAutomation:Enabled` 只停止本机同步，不会停止远端 worker（库内仍 synced）；真正停止需停用青龙任务。
  详见 [翻译自动化](../translation-automation.md)。

## 最新：全站公共性能优化启用（2026-10-31 19:56 +08；完整目标部分达成）

- 用户要求全站优化，授权只读浏览器及临时API验证后启用。Sonnet仅前端、DeepSeek后端及最终窄修；父代理仅取证/验证脚本/运行步骤/文档。用户反馈耗时过长，后续实现交DeepSeek，停止新增优化点。
- 公共依赖精简主JS1,148,336→728,440B、CSS392,089→204,891B；复制弹窗首屏200→0，图表首屏6→2/滚动全部6，数据口径与功能保持。前端21/16/44/35检查及构建通过，后端最终84检查/0警告0错误。
- 首版SQL5响应完全一致却默认性能约持平；有界READ ONLY EXPLAIN定位keyword索引扫描323次/3.68s，DeepSeek增加物化历史源。最终候选5响应一致，默认总览4467ms/分类4286ms、跨月列表3194ms/总览2114ms；列表首次6423ms及启用总览6468ms仍慢，未证明全站整页等待稳定改善。库存选项约3.7s，保持明确剩余项。
- TXT01…12、12文件白名单。最终PID26156，`tmp/site-performance/fix-20261031-195357/api`，PI后台f523dcb7-9900-47c9-b927-158860e1cdfd，非服务/无自启。首版24052停后瞬时端口检查STILL_LISTENING；独立确认退出/端口空闲后仅start一次成功。临时5091已关闭，Vite17388/隧道2876保持；runtime仅PID/时间更新，无DB/采集/凭据/依赖/Git改动。
- 渠道切换旧任务ID丢失，以磁盘日志/源码/检查时间恢复，无重复业务实现。日期弹层自动点击未打开不算通过；销售真实表头吸顶通过；首次smooth-scroll图表读取过早，instant滚动600ms后6图全部通过。无业务写点击。
- 完整改动、前后数据、首次失败/边界与证据见[性能交付](../site-performance.md)，运行`tmp/site-performance/activated-fix1.json`。只称公共优化已启用，不能称全站所有瓶颈解决。

## 最新：七岗全新证据完整报告已投递（2026-10-31 19:22 +08；自动协作/定时未启用）

- 用户要求继续并把完整报告发到已核实私聊；本轮只有第24步取数+七岗生成、第24a步证据审计、第25步一次投递。每步先给本地TXT（`docs/release/hermes-team/24-full-run.txt`、`24a-check-full-evidence.txt`、`25-send-full-report.txt`），仅Hermes 152.53.21.58固定SSH指纹/hostname/容器守卫；未登录ERP管理员，无Git/浏览器/新依赖/私有配置改动/业务写/重采/服务重启/定时任务。
- 24：`2026-10-31T11:11:41.598Z` COMPLETE。沿用原reader/verify-full/CA只读42.194.143.38:25432，有界读取11:05:52–11:08:57Z（19:05:52–19:08:57+08）；业务日2026-10-30，最近7天10-24…10-30、前7天10-17…10-23、近14天10-17…10-30、近93天07-30…10-30；10家优先五站店铺、来源jijia-main；27项证据/2444行。全新独占目录`private/full-runs/20261031-full01`（仅在服务器），未复用旧运行ID或旧报告。原生六专业岗＋总管各1次请求（gpt-6-luna/custom）共7次HTTP 200；受信采集器用已安装`m.query_rows`/`aggregate_rows`，各岗只消费本岗新鲜证据包且工具禁用，不是模型自主取数、不是周期性运行。模型输入93221/输出4960/缓存0/合计98181token，**费用unknown，不记0**。提示包按上限截断并如实标注，完整raw保留，未改全局/常驻模型配置或路由权限。
- 24a：`2026-10-31T11:19:34.557Z` 实际审计52项断言PASS，含关键总额DE净利EUR-1181.15、FR-1133.25、UK 48销售GBP10753.52 vs 15572.02；ASIN B0G64YZMFL DE -557.18/FR -458.15；DEFECTIVE23、QUALITY_UNACCEPTABLE19、RECALL1；七岗保护标记全true、erp工具哈希未变、专用fullrun/模型/MCP进程0。**审计不认证每句模型文本**：体验稿把89个聚合组当89个单位，实际98个（DE31/UK29/IT18/FR14/ES6）；投递文案显式加更正，未再调用付费模型。RECALL只是源退货原因码，未确认为真实召回；UK最近周值未出现在模型摘要不等于源缺失。总管关键数字已核对，其他整篇报告质量不整体判真。
- 25：`2026-10-31T11:22:44.509Z`（=19:22+08）实际SENT，api_code 0、message_id `om_x100b6168b6f0bca0c3c955c14ca69c1`、1562字符、content_sha256 `4a79e8a9…2914`；目标为同一已核实私聊（chat sha12 f4980353352a/user sha12 4914b18099c5），无完整ID或秘密。固定去重目录`full01/delivery`与新UUID，父代理仅在证据审计后才执行发送，本批次仅一条消息。
- 缺口与边界：E16 FBA ASIN current 500行受分页上限（has_more）；区域/仓库池20组未受分页上限；语义完整性未证明；全历史覆盖仍未知，自动定时与自主质量门禁未启用。**用户尚未确认新报告视觉接收，当前只算API受理与回执校验**（此前旧测试消息曾确认收到，不是本条）；无截图、无用户回执确认。证据：服务器`private/full-runs/20261031-full01/{evidence.json,bundle.json,director.json,roles/*,delivery/*}`，本地脱敏回执在会话scratch/hermes-team；状态见PROJECT_STATUS最新条与manifest对应字段。

## 最新：异常规则直接点击与局部响应优化（2026-10-31，前端源码已由现有Vite提供）

- 用户要求所有异常规则可独立点击，不要下拉框，同时改善打开和展示卡顿。按附件分工fresh Sonnet仅改前端，父代理负责范围、只读验证及记录；未启动后端代理，无Git/浏览器/新依赖/私有配置/数据库/青龙/业务写入/服务重启。
- 三组11条规则与各组“全部”来自既有ANOMALY_RULES；原生button＋aria-pressed、焦点样式、窄宽换行。按钮直接沿用rule/page=1查询；已选按钮不请求。ASIN仍Enter/搜索显式提交；原URL/区域/分页与阈值、金额、缺失语义不变。
- 新`views/anomalies/anomalyCache.ts`只复用已校验成功响应，完整section/region/asin/rule/page/pageSize＋上海日为键；从请求开始计绝对60秒、不续期、最多24项、旧写入先淘汰、无轮询/预取/持久化。partial及警告原样保留；失败/取消/迟到/unavailable不缓存。新查询先清旧视图，刷新/同查询Search/Retry清缓存并请求；刷新失败沿用同查询旧列表＋失败提示，不以缓存掩盖错误。刷新提示和帮助双语注明最多60秒复用。
- `AnomalyEvidence.vue`完整证据体及新增`AnomalyAsinRest.vue`超过前2个ASIN仅原生details展开时创建，关闭释放；始终显示命中证据/关键质量提示。额外ASIN用惰性Map匹配product，不改图片来源。其他页和共享useRequest/useQueryState不变。
- 变更：上述两新增实现、AnomaliesView/FilterBar/Evidence/CampaignTable、局部CSS、两语言包；新增anomalies-cache.test.ts及修改anomalies-page.test.ts。代理运行`node tests/run.mjs --only anomalies`最终108/108、`npm.cmd run build`含vue-tsc成功，源码时间早于检查日志；仅既有>500kB chunk警告。首轮6项新测试预期不符，修正后通过，未删原业务断言；未跑全套/mutation/typecheck:tests。
- 工具异常如实保留：Task终态failed，报告`Stopped after 3 failed Edit attempts on frontend/src/views/anomalies/AnomaliesView.vue`、最后`INVALID_ARGUMENT`。父代理停止编辑该路径，以实际文件/接线/最终日志及时间顺序核验，已实现内容无未完成项；不重新委派绕过限制。父验证脚本另一次Edit因空ops报EDIT_PARSE_FAILED，改为明确行操作后成功，未执行失败版本。
- 父一次实际集成：scratch/verify-live.mjs用已安装Vite把实际cache＋adapter构建到scratch，真实只读5174接口。`advertising/clicksNoOrders/all/page1/size50`21条，全部campaign、clicks>30且adOrders=0，queryEcho及parser通过；首次2976.81ms、完全相同调用0.06ms且fetch计数仍1、清缓存后2221.66ms且fetch计数2。5个相关源码入口HTTP200/新标记通过。此前单次基线turnover2193ms、advertising2227ms（各50行/partial）；不是同查询前后性能基准，不计算提速比例。
- 证据位于会话scratch `bbe1c726-f048-4c4d-bff5-dd9f64688f85/anomaly-click-speed/`：`frontend/originals/`、`frontend/logs/{anomalies-run1,anomalies-run2,build}.log`、`frontend/report.md`、`baseline-http.json`、`verify-live.mjs`、`parent/verified.json`。临时文件未放工作区；dist为正常构建产物。
- 交付边界：现有5174已提供新源码，刷新页面可加载；API未改未重启。**未做浏览器视觉/真实键盘/details事件/端到端渲染耗时验收，首次接口仍约2–3秒；本轮改善的是异常重复查询与隐藏组件开销，不声称全站或冷启动已全面提速。** 缓存命中仍经过useRequest短暂loading微任务，未为此改共享状态机。原partial与大包警告保留；当前实现无阻塞。


## 最新：异常广告门槛/观察档/紧凑表格/图片已启用（18:20 +08）

- 用户确认新观察档10<点击<20且0订单；低转化点击>20且CVR<2%。边界10/20均不属于两条，>30零单、CPA>20原币、TACOS>15%保持。fresh DeepSeek后端、Sonnet前端并行，仅异常范围；用户另确认一并启用，无Git/新依赖/数据库迁移/采集。
- 后端广告规则新增zeroOrderWatch与proof，campaign.products[{asin,imageUrl,title}]与窗口asins同序一一对应；已有ListingRows按精确source_account+market_id+ASIN匹配，不额外SQL或跨范围回退。前端旧products缺失兼容，零单观察info级；30px缩略图/坏图占位，活动两ASIN直接显示、更多折叠可展开。区域商品图保留，全部四表colgroup固定角色列宽、3px×5px单元格、数值不裁剪、证据同proof合并。已修EU门槛/颜色/紧凑顶部不变。
- 后端checks-project Release0警告0错误、209项通过；前端build含vue-tsc与77项通过，未重跑全套。前端代理误把临时日志/副本放项目scratch/anomaly-ads-density/frontend，父代理移至会话scratch同路径，未覆盖项目文件。
- 真实验证：lowCvr77条/78产品图，zeroOrderWatch33条/31产品图，全部条件、总数唯一键和products/asins关联通过；两份真实响应经实际frontend parser。浏览器观察33行31图全加载、30px、行高约59px；周转54px/净利71px/TACOS54px抽样，四表固定头、数值无溢出；390/1440同源iframe无页面溢出，临时iframe移除。其他懒加载图片未穷举，不声称全图加载。
- 用户授权后按ads-density-01…05 TXT：12文件白名单，核对旧PID16116后前台停止、独立PI后台启动，均一次成功；新**PID21400**，构建`tmp/anomaly-ads-density/deploy-20261031-181609/api`，后台**b1c4e28a-9f6e-4ab1-8912-f3e0660ebd98**（非系统服务/无自启），Vite17388/SSH2876命令创建时间不变。只改runtime API PID/时间并回读。未改凭据/数据库/青龙。
- 证据：scratch/anomaly-ads-density/{backend,frontend,live,integration,browser-check.json}；tmp/anomaly-ads-density/{prepared,verified,frontend-verified,activated}.json。API和页面已生效，剩余原partial数据/未穷举图片限制，不再扩展诊断。

## 最新：异常精简与EU修正已启用（2026-10-31 17:51 +08）

- 用户要求顶部合并、隐藏ID/账户、店铺站点名称、周期简写、销量颜色、四日无销量不受旧缺日干扰、修复EU全不可用。明确授权修复后切API，另授权一次新服务器精确原始批次只读取证。按原分工fresh Sonnet前端、DeepSeek后端，父代理定契约/验收/运行步骤；英文通信，无Git/新依赖/业务写入。
- 前端源码与75项检查/含类型检查build通过，tabs-sticky35项通过；颜色首版把“第一天”理解成“首个非零”后fresh窄修，0,0,5现在红红绿；原3/7/14权重不变。技术字段内部保留、展示删除；campaign增加shopName/siteCode/siteName/marketName，行增加ruleCoverage。B0FQBLVFFN真实1,1,0,0,0,0,0，stock36、5零日；noSales4d proof complete，14日不足只影响库存天数，旧日期放折叠。完整英文说明也折叠。
- EU诊断：普通销售API已有280 EU条目；最近14天072/asin都已发布，却因Listing所有站点笛卡尔要求将全部EU日置未知。reader深分页HTTP500与精确preview SQLSTATE57014超时，未重采；用户单独授权后走新服务器READ ONLY30s按当前batch460872精确8页，749原始/333选店铺/333mart，market+ASIN+SKU+MSKU+units EXCEPT ALL差异0；原始请求无市场/ASIN过滤，证明不是加工丢行。证据scratch/anomaly-refinement/direct-proof.json。
- 修正仅mart路径：唯一account/day、072/asin/YUAN精确未筛选scope、projected_at、计数一致及已知warnings才启用区域真实行汇总，不强制每个刊登市场都有行；至少一个真实区域ASIN行才算该日，整天缺失仍未知。库存先独立聚合不乘站点，FX及账户隔离保持。后端最终176项离线/Release0警告0错误，原162项被替代。
- 逐步TXT `docs/release/overview-anomalies/refine-01…07`：读诊断/精确取证/12文件白名单候选/切API/只读验证/运行登记。首轮后台任务c37ce908停止旧25004后未创建新dotnet且无日志，独立确认无进程/宿主后以start-only恢复，根因未证明。有效持久后台 **8f432ce1-6fad-4754-8edf-df53499e0633**，**PID16116**，`tmp/anomaly-refinement-activation/deploy-20261031-174633/api`；同配置/Development/5080/backend内容根，Vite17388/SSH2876保持。仅runtime local-api.pid/apiUpdatedAt改写且回读；非服务/无自启。
- 真实检查：EU动销48（554评估/451未完全判定）、利润138（1104/896）、广告270（1946/1235），均200/partial；UK点名ASIN proof通过。4份真实响应经actual parser，EU样本B0F3D8Z6ZB库存156，3/7/14销量1/2/3，综合日销0.292857…/可售532.682926…与既有销售API独立聚合一致。不是全量原始重算或历史完整性证明。
- 浏览器：广告真实显示AZ01EU·德国(DE)，数字ID/jijia-main不可见，窗口仅7/14天；详情默认折叠。390/1440点名ASIN页面无溢出、五零日红色、前两日中性，noSales证据完整且旧缺日仅折叠。当前正常页面EU广告；无采集/保存/删除点击。
- 证据：scratch/anomaly-refinement/{frontend,frontend-fix1,backend,eu-proof,eu-fix,integration,live,direct-proof.json}；运行回执tmp/anomaly-refinement-activation/{prepared,verified,integration-verified,activated}.json。旧诊断失败/切换失败如实保留。用户反馈耗时过长：本轮多次长代理诊断和深分页造成拖延，后续先执行最短有界取证、避免反复委派大诊断。到此停止扩展检查，剩余真实缺日保持partial。

## 最新：Hermes利润岗受控模型试跑（3请求/3工具成功，第4请求超时；2026-10-31 17:46 +08）

- 用户在上一轮获知模型API可能计费后说“下一步”；本轮先单岗，单岗通过才继续其余岗位/总管，仍不飞书/定时/业务写/重启。每个远端步骤先TXT，仅Hermes独立SSH/固定指纹/容器守卫；未登录ERP管理员。
- 13/13a仅取当前Hermes原生源码和配置结构：模型gpt-6-luna/custom，URL/key存在、api_mode未显式指定，实际初始化chat_completions；未回显密钥/完整配置/URL。源码取scratch/hermes-team/source，未改Hermes程序。
- 新增deploy/hermes-team/model_trial.py，经stdin运行原生AIAgent；保留profile SOUL，显式将profile配置的5技能注入临时提示（不冒称所有入口autoload完整验证）。enabled/disabled工具按原生cli配置，实agent及线上请求工具白名单仅5 MCP。临时设6轮/同步HTTP≤7/输出≤2000token/工具调用上界12，总budget270s、容器timeout300s；应用尝试1、SDK retry0、无fallback/压缩/记忆/background review。HTTP同步守卫限制既有HTTPS源/模型/工具/输出，不宣称OS沙箱或覆盖未来所有异步传输。
- 14 09:41:30.447Z原生预检PASS，run20261031T094122Z-amazon-profit-8a3f11，prompt9922字符、SOUL/5技能/5工具，模型http_attempts空；1项非试跑HTTP阻止。保护hash保持。
- 15 09:44:17.900Z：run20261031T094246Z-amazon-profit-bd6dc0，3 HTTP200＋第4 ReadTimeout（本次read60s）。三工具business_reference/query/schema已执行；未执行aggregate/覆盖查询或完成经营分析，50字符失败文本不算报告，status=MODEL_RUN_NOT_ACCEPTED。没有自动重试，也没有推进其他岗位。
- 15a 09:45:14.691Z只读收尾：live_trial_processes=[]、profit_mcp_processes=[]、query.lock空闲，无需杀进程；初始工具摘要未解析Hermes包装。15b09:46:27.071Z仅解析既有evidence：经营规则内容存在、shops返回10/has_more=false/data_complete=false、sales字段28，3工具均无错误；没有追加模型/DB请求。
- 本次4 HTTP可能计费；失败result的token/成本字段null，保存messages不含usage，不能称0费用或提供估算。未另发请求补usage。远端日志/receipt/evidence存/opt/data/yfn-readonly-team/private/model-trials（700/600），本地脱敏回执scratch/hermes-team；原生日志可能含模型上下文，不能直接回显。
- 原global/七岗配置/SOUL/技能保护hash不变，工具代码/技能1.1.1未改；业务写/采集/消息/任务/重启0。详细记录10-模型试跑结果.md，manifest仅把API部分成功与完整报告未验分开。下一步建议受控提高单次read时限/缩小上下文后仅重试利润岗，需明确新调用边界，不能假称七岗自动协作已成。

## 最新：Hermes真实只读查询验收＋两处确证修复（2026-10-31 17:27 +08）

- 用户“那你来”授权前一答复限定的第1步：真实只读查询验收，不调用模型/飞书/定时。每步先提供无秘密TXT，仅Hermes独立SSH/指纹/hostname/容器守卫，原reader/verify-full/CA到ERP；未登录ERP管理员、不改业务数据/采集/权限。
- 09 08:52Z：真实stdio catalog/schema30对象、日期/更新字段与隐藏字段检查通过。10最终09:05Z基础10、10c09:09Z库存8、10d09:13Z体验/市场/促销12对象，query5行＋分页1行、aggregate100组，与独立参数化SQL逐项对照；全部通过，data_complete始终false。8项非法输入/空结果、金额分币种/Decimal/null/present/has_more验证通过。
- 首次10外层150秒超时没有完整结果；10a现场查专用core标记stdin进程仍运行占锁，10b重查当前命令/PPID/starttime后仅SIGTERM2个本次验收/MCP进程，remaining0/锁空闲。随后容器内timeout480s+kill-after5s、宿主510s，SQL仍15s；没有按历史PID或停止主助手。12首次错误码预期错误（空字符串实际invalid_iso_date），只修测试预期后通过，未删断言。中间本地错位编辑执行前修正；本机python不可用，未安装依赖或冒称本机语法检查通过。
- 11 09:17Z：补日账starting/ending_balance跨日必须report_date分组或单日限制；71离线通过，改MCP/测试＋7份新增查询技能9文件，有旧哈希/备份/原子替换。10e09:22Z新stdio日账分组/拒绝复验；五站各识别2店、本次各取1店，10-30销售072/asin与SP040/campaign 10组SQL对照通过。UK GBP，其余EUR；关键指标样本缺失0。真实072/date全空利润分组保持null。
- 发现fba_publications含非FBA接口，107快照business_date=null被原日期窗口漏查；11a09:24Z只允许该视图精确dataset107无日期查询，其余日期规则不变，技能1.1.1，77禁网络离线通过。12最终09:26:59.801Z PASS：107覆盖query/aggregate与SQL一致（1条发布、row_count977），177缺日期及跨日日账拒绝，7技能哈希、原保护哈希、8输入拒绝/空结果通过。
- 072覆盖10-30有8维度，market_id均null；此前五站店铺覆盖0条是批次范围不匹配，不是未采集。日账事实最大10-29/177发布10-30，流水10-30、评论10-26、排名10-29、周市场period_from10-18；最大业务日不等于采集截止。全历史/全店铺/全指标完整性未证，保持partial。
- 最终工具sha e1e2a3b73ba544aa44e4dd6f55b98a60e877dca7fdcc9d785a2a2e844789c951；测试fd2cbbf7ce36654a8df6b10a699a942b914c1e264a09ec0b9424894a37eb76d1；查询技能c8d57034e8ebd4f9a7b7c60302ad59d91c463bef7e56b096efe04ac68376d2b8。远端business-fix-receipt/ business-coverage-fix-receipt及两个business-fix-before目录保留。原global/七岗config/SOUL/.env/原技能refs不改；旧常驻MCP不热更新，后续用新会话，不重启原助手。
- 本地新增verify_business.py/verify_readiness.py/verify_coverage.py与apply_business_fix.py（现为11a守卫版本，早期命令不可盲重跑）。详细验收docs/hermes-amazon-readonly-team/09-真实查询验收.md，回执当前scratch/hermes-team。下一步需授权模型API/费用再试跑岗位与总管，飞书/定时另行配置；模型调用/业务写/消息/任务/服务重启0。

## 最新：Hermes端到端TLS与最小读取通过（2026-10-31 16:42 +08）

- 用户先要求重试，16:35:58仍超时；随后确认此前在43.173.160.127上放行。主代理只在本地比较私有配置，确认ERP SSH及数据库实际目的均为42.194.143.38，Hermes源为152.53.21.58；未登录/修改43.173.160.127，不认定该机用途。用户纠正服务器后再次授权复测。
- 每次先提供docs/release/hermes-team/08-recheck-db.txt，仅使用Hermes独立SSH/指纹与hostname/容器守卫；容器通过已部署erp_readonly.connection()、verify-full＋CA、原hermes_reader访问ERP，不更换凭据、不修改网络/服务。
- 08:40:58.289Z首次已真实连接及读取成功，但脚本把inet_client_addr()::text返回的152.53.21.58/32与裸IP比较导致status=FAIL。仅把查询表达式改成host(inet_client_addr())，保留来源精确相等及所有安全断言，未放宽白名单。
- 08:42:03.136Z最终exit0、completed=true、status=PASS：hermes_reader/yfn_data、只读事务on、TLSv1.3/TLS_AES_256_GCM_SHA384、客户端152.53.21.58、mart SELECT对象30、业务写权限对象0、shops_has_data=true。真实回执留当前scratch/hermes-team/08-recheck-db-*.{log,json}，首次格式误判也保留。本轮SQL仅读身份/权限计数/EXISTS，不回传业务明细。
- 结论取代下节“网络仍阻塞”：端到端连接与最小读取已验证；云控制台完整规则/绑定/优先级未独立审计，不能把连通当全网策略验收。本轮未再查ERP入口计数，16:32的0计数是历史快照。
- 未完成项：真实MCP schema/query/aggregate的业务语义及数据完整性、模型API/报告质量、总管协作、定时/飞书、重启恢复；不自动扩大到这些步骤。模型调用/业务写/任务/消息0，无服务重启/凭据变更。私有交付ZIP及连接文件的旧状态字段是制作时快照，本轮不重打包或修改秘密文件；当前验收以本节和08结果/manifest为准。

## 最新：Hermes云放行报告后复测仍超时（2026-10-31 16:32 +08）

- 用户报告“我已放行，你看看”；仅延续只读连接复测，不改云安全组/防火墙/配置，不重启、不调用模型、不建任务或发消息。每步先提供本地无秘密TXT；两台主机使用各自独立SSH配置和固定指纹。
- Hermes执行docs/release/hermes-team/08-recheck-db.txt：2026-10-31T08:30:29.219Z回执，已部署erp_readonly.connection()返回ConnectionTimeout，SQLSTATE=null；未完成TLS/认证/业务读取。不能当成密码或证书错误。
- 新增08a-check-endpoint.txt，08:31:49.995Z通过：本地remoteEndpoint/serverHost与ERP专用SSH目标一致；远端实际database.json的host匹配、port25432、hermes_reader/yfn_data、CA及工具代码哈希六项均true。地址仅内部比较；未回显完整配置或密码，未将ERP SSH凭据传给Hermes。
- ERP独立执行docs/release/hermes-reader/09b-hermes-path-diagnosis.txt，08:32:08.630Z：专用service active，来源限定DNAT、HERMES-PG ACCEPT/DROP计数仍均0；PG仍运行，StartedAt=2026-10-24T03:27:33.661873845Z，本机127.0.0.1:5432不变。
- 证据位于当前scratch/hermes-team/08-recheck-db-*.{log,json}、08a-check-endpoint-*.{log,json}及scratch/hermes-db/09b-hermes-path-diagnosis.{log,json}；旧09b回执已按history留存。此批次没有修改服务器配置或依赖。
- 阻塞：ERP TCP路径仍未通，真实schema/query/aggregate与本轮远端权限验收未执行。计数0仅证明未匹配专用入口规则，不能认定安全组是唯一原因或所有包都未到主机。已请求用户提供ERP实例的入站TCP25432、来源152.53.21.58/32、允许规则及绑定实例/优先级脱敏截图；不开放全网/5432，不关闭TLS，不盲重试。

## 最新：Hermes七岗独立配置＋只读MCP（配置验证通过，数据网络阻塞；2026-10-31 15:01 +08）

- 授权：用户同意直接配置刚才限定的第1/2步（七岗配置、只读数据来源、从Hermes连接ERP验证），不创建定时、不发飞书、不重启原助手。目标Hermes152.53.21.58/root，指纹NcKpVx…oklhE、hostname v2202504269446335614、容器1Panel-hermes-agent-F8W7/30ffb74023b7，既有密码只在private/hermes-host经askpass读取，未回显。
- 01/02源码核实当前Hermes0.20.5 build fcbd1076…b78101：Profile config加载DEFAULT_CONFIG＋本profile，不继承global model；MCP原生命名mcp__server__tool，disabled_toolsets最后扣除。主model有literal default/base_url/api_key；managed overlay不存在。源码只取回scratch/hermes-team/source，不取实际配置秘密。
- 03/03b网络：容器到ERP TLS握手前TCP超时；宿主TCP也超时；容器无代理HTTPS出口实测152.53.21.58。另以ERP专用独立SSH runner执行只读09b确认网络service active、原容器/本机口不变、来源限定DNAT与HERMES-PG计数均0。未改云安全组/防火墙；不能断言唯一根因就是云安全组。
- 04/05/05b/05c：/opt/data/yfn-readonly-team/deps隔离安装psycopg[binary]3.2.13和MCP服务端1.26.0（官方PyPI wheel），不改Hermes venv、不重启。工具代码erp_readonly.py限定30对象、参数化过滤/字段、日期≤93天/每页≤100/offset≤10000、金额分币种与非空计数、只读事务15s/2s、verify-full/CA、全岗共享非阻塞文件锁、响应有界、敏感身份字段拒绝、无任意SQL。5工具catalog/schema/query/aggregate/business_reference；只读参考文件名白名单。67项离线最终PASS，socket.connect审计禁止网络。首次参数切片测试错误改正但未删断言；原环境缺FastMCP通过隔离SDK解决，失败日志保留。
- 06实际配置：七个/opt/data/profiles/amazon-*/config.yaml原本不存在，仅新建；model只复制global default/provider/base_url/api_key/api_mode/context_length（服务器内，不回传），5skills.auto_load（3共用＋专业＋新增yfn-readonly-queries），59内置工具集禁用，各平台仅yfn_readonly；禁用已发现插件，关闭自动记忆/后台review/外部技能与inline shell。只读密码/CA/query.lock存/opt/data/yfn-readonly-team/private（700/600），不在profile或模型上下文。global config/.env/auth/active_profile及各岗SOUL/.env/原技能/refs哈希保持；install receipt存专用目录。没有复制ERP管理员/SSH凭据。
- 07/07a/07b/07c：首次原生发现断言因验证脚本预期单下划线名不符；07b实证五工具名称为双下划线，07c只改验证脚本并保留断言。最终每岗native load_config/discover_mcp_tools/get_tool_definitions在cli/feishu/cron/desktop/api_server均仅五只读工具；原生进程审计禁网络，MCP仅stdio启动/关闭。官方隔离客户端实测握手/列表/catalog30/经营规则/非法数据集拒绝通过；真实schema只读连接尝试返回readonly_source_unavailable，无SQLSTATE（网络未到认证）。result=PASS_CONFIG_AND_TOOL_ISOLATION，非数据接通PASS。保护文件/配置哈希均一致；模型调用0、业务写0、任务0、消息0。
- 本地源码deploy/hermes-team/{erp_readonly.py,check_readonly.py,install_profiles.py,verify_runtime.py,QUERY_SKILL.md,requirements.txt,README.md}；每步TXT在docs/release/hermes-team，ERP只读入口诊断docs/release/hermes-reader/09b-hermes-path-diagnosis.txt；真实回执scratch/hermes-team。远端安装/验证日志/receipt在/opt/data/yfn-readonly-team，含配置哈希但无回显密码。初版内容包1.1.0不重写，新增08配置结果与manifest状态同步，配置示例不是实际含模型配置。
- 剩余：核实ERP云安全组/上游链路允许152.53.21.58/32→TCP25432，网络通后验TLS/身份/有界实库query/aggregate；本轮SQL构造与MCP验证不能替代实库业务语义。模型API/完整prompt效果、总管自动协作、09/17定时及飞书路由均未验未启用。操作系统root隔离不在本次实现，当前是工具白名单＋数据库ACL；不得给七岗重新添加任意终端/文件或其他MCP。主model为快照复制，未来密钥变化需受控同步。

## 最新：顶部TAB统一与表格固定表头（纯前端，浏览器授权验收）

- 用户授权浏览器，要求优化所有顶部TAB、修复下滚表头消失。沿用附件分工，全新Sonnet仅前端实施、父代理只读浏览器取证/验收及文档；无后端/数据契约/依赖/私有配置/服务重启或采集变更。
- 真实改前问题：异常选中TAB计算样式深蓝底+深蓝字；24行表1792px无高度限制、thead static，shell下滚1200后表头526→-674。FBA当前50行表1586px、body1533px无max-height；运营项目/站点/模块三种样式不一致。
- TAB：tokens新增tab颜色/尺寸，base.css统一horizontal el-tabs及PageFrame radio/显式yfn-seg，TopBar用同语言；浅灰轨道、白底蓝字选中、细边与清晰焦点。通过Element Plus变量及精确选择器解决checked覆盖；普通筛选radio不套导航样式。OpProject/Module/Site、广告详情及促销模式协调；不改变选项/事件/角色/路由。总览页内jump和关键词排名类型视为内容控件，原样保留。
- 表格：新增共享`--yfn-table-max-h:clamp(280px,64vh,760px)`；an/od/MCP原生容器内部双向滚动，整组thead sticky避免多行高度偏移，固定列交叉层级保持；促销pc-axis吸顶。17文件的Element Plus业务表加原生max-height，保留data/row-key/事件；原已限高ads/sl/km、预算/关联表保持，短固定行数摘要/模拟表未强制滚动。没有复制表头、全局监听或Observer框架。
- **检查**：最终npm build（vue-tsc+Vite）exit0，仅既有chunk-size警告；tabs-sticky-presentation35/35、shell-navigation26/26、design-tokens3/3。导航初次断言仍期待overflow-x，按新overflow:auto+max-height更新后通过；未跑全套/typecheck:tests/mutation。父代理对27个改动Vue解析script/scriptSetup与改前比较全相同（第一次副本路径猜错未运行，按实际扁平文件名改正后通过）。代理报告误执行一次git status只读失败exit128，未修改Git；不得声称完全没调用Git。
- **浏览器实际结果**：异常24行双行表头下滚500/横滚600，thead top297.333保持、两行297.333/322不重叠、商品头/体固定left16.667；FBA50行下滚500/横滚400，header top298.167保持，body631/scroll1533、右固定列51单元仍在。Top100长表（scroll5762）下滚400表头253.667保持；促销轴下滚400 top189.5保持；销售50行下滚350表头212.833保持；店铺20行下滚350 top244.5保持；MCP汇总实际切换142行下滚400 top284.667保持。
- 响应式：临时同源iframe390/768/1440×900，异常TAB无溢出、页面宽度一致、表格均内部滚动；这是iframe布局核验非真机。运营项目/站点/模块选中均白底，26/24/26px。异常净利润TAB真实点击，URL/checked同步，50行，focus-visible 2px实测。结束移除所有临时iframe并停留正常`/overview/anomalies?tab=profit`。改前首次截图超时，后续前后截图均成功。
- **边界**：浏览器仅导航、只读TAB及滚动，不点新增/保存/删除/采集/立即更新。广告活动页抽查等待后未出现表格，不计通过；未穷举所有明细/短空表/图片/设备。现有Vite热更新已实际加载，不需要API重启。EU数据partial既有业务限制不变。
- 证据：本会话scratch/tabs-sticky/{orig,changed-files.txt,build.log,test-tabs-sticky.log,test-shell-navigation.log,test-design-tokens.log,parent-script-preservation.json,parent-browser-verification.json}；截图browser-screenshot-1793427376121.jpg（改前）、1793428588719.jpg（改后）。

## 最新：总览异常API已启用（2026-10-31 14:06 +08）

- 用户明确「授权你切换」。主代理仅执行本机运行切换/必要只读验证和记录，无业务源码修改、无子代理/浏览器/Git/新依赖/数据库迁移/青龙操作/采集/供应商调用。
- 按`docs/release/overview-anomalies/01–05*.txt`每步先文件后执行。预检5080无监听且无dotnet，前端5174=17388、隧道15433/15701=2876；旧27632只是运行登记历史，未停止该PID。复用已验证的scratch/anomaly-fix1/build，DLL晚于所有后端源码；按API deps提取12文件、逐文件SHA256及实际目录清单核对，无测试程序/子目录/秘密。旧促销构建保留，私有配置不回退。
- 持久后台任务 **be85b270-8407-40d1-8e3e-6f7cbb96befc** 启动本项目dotnet＋`tmp/overview-anomalies-activation/deploy-20261031-140154/api/Yfn.Workbench.Api.dll`，Development、127.0.0.1:5080及backend内容根保持，**新PID25004**（创建06:02:37Z）。不是Windows服务、无自启，勿结束持久宿主。前端和隧道命令/创建时间/PID均保持。
- 真实只读GET：health直连/代理通过；turnover/profit/advertising各200，首次约5359/3674/3741ms。截止2026-10-30，业务日10-31，库存asOf2026-10-30T17:50:20Z。分别24/67/288行；全部翻页1/2/6页，379行总数与唯一键一致；UK/EU分布24/0、67/0、35/253。规则命中次数（同一行可多规则，不能相加当条数）：slowStock11/noSales4d2/lowStock11；netLoss60/lowNetMargin42/marginDrop9；clicksNoOrders21/lowCvr213/highCpa93/highTacos16。全部已返回规则阈值证据与地域币种检查通过，EU动销筛选及一个真实ASIN过滤后的库存/综合日销/可售天数不变。
- 前端真实解析：复用上轮实际adapter构建（确认源码未更新），本次11份真实响应逐份parse成功，行数/metrics字符串不变，无新网络/无浏览器。包括EU空结果；这不是视觉/点击或独立重算全部源事实。
- **数据限制重要**：三板块均partial。评估总数/未能完整判定：动销988/938、利润1966/1866、广告2950/2258；EU动销554/554，全未能完整判定，原因missingSalesDays/missingStock/unverifiedMarketCoverage。广告另有missingAdDays。EU动销/利润当前0条不能解释成无风险；没有据此补0、重采或扩大历史审计。历史完整性/图片加载/浏览器未验收。
- 最后复核PID25004完整身份及health后，仅更新`private/local-runtime.json`中local-api.pid/apiUpdatedAt，规范化比对其余字段不变、写前并发守卫/写后回读通过。全程步骤一次成功，无启动重试或回滚。
- 回执在`tmp/overview-anomalies-activation/{prepared.json,live-check.json,results-verified.json,frontend-verified.json,activated.json,api-runtime.log}`；完整真实响应在本会话scratch/anomaly-activation-live。用户刷新5174后进入总览→异常即可，不需要桌面包或数据库迁移。下节“未启用/404/SQL未验”已由本节取代，离线测试与既有测试工程类型失败记录不变。

## 最新：紧凑导航与总览异常（源码完成，新API尚未启用）

- 用户要求先收紧左侧icon＋导航，再增加异常；确认「总览下独立异常页面」，允许本会话可用`custom/deepseek-v4.1-flash:1017`。按附件分工：主代理定接口/派发/验收，DeepSeek仅后端，Sonnet仅前端；实现和一次后端定向修复均fresh英文通信，主代理未写业务实现代码。
- 取证：raw107先5页后97页末页，共977条FBA、两UK/两EU仓；mart.shops20条证实warehouse_id共享映射（TR也关联EU仓，不能猜国家列表）；raw072前5页见salesNetProfit与salesGrossProfit独立。后续raw072页大小200请求500未提供证据，未重采/修旧浏览接口。这些样本不证明历史完整性。
- 前端：AppShell单栏200px/折叠56px代替72+232，保留顺序、动态项目、设置MCP、264px移动抽屉；TopBar桌面折叠开关。新增`/overview/anomalies`、`api/anomalies.ts`、`types/anomalies.ts`、`views/anomalies/`及双语字典；原OverviewView/请求不变。动销、净利润、广告三标签＋UK/EU/ASIN/规则/分页。动销逐日7日销量、广告六指标、净利润/净利率；缺失/无限/零及未启用API明确呈现，切范围取消旧请求，无轮询/业务写入。
- 后端：`OverviewAnomalyContracts/Queries/Evaluator.cs`，Program仅加Map；只读现有mart，无迁移/采集改动。上海昨天截止，3/7/14日均30/60/10；按account+region+ASIN，库存先按源位置去重聚合、不连店铺乘倍。净利取salesNetProfit，不再减广告费；区域GBP/EUR按账户月汇率换算，活动CPA原币。规则及固定GET见[契约](../overview-anomalies.md)。
- 一次关键核对交fresh DeepSeek修复：其他ASIN事实误作缺日零值、广告覆盖缺account、换汇前混币/空币误认/抹掉数量、businessDate误作昨天、未映射计数忽略过滤/周期、未知币种CPA/负销量/四日缺口/0÷0、跨区域图片回退、部分可判定错误标不可用。最终缺席日仅精确account+interface+market+day且真正发布空投影（072限定asin）才补0，其余未知；币种分组逐月先换汇，缺币不影响数量。
- **验证**：最终后端checks-project Release `--no-restore`构建0警告0错误；`--only overview-anomalies`148项通过，networkCalls/databaseConnections=0（初次106已替代）。前端最终build含vue-tsc exit0、异常51/51、导航26/26、令牌3/3，只有既有chunk-size提示。父代理Vite SSR构建真实adapter，读取后端生产序列化合成样本动销1行/活动2行，解析和金额逐项一致、日期正确；非实库业务验证。
- 额外检查如实保留：前端代理自行运行mutation check后已恢复文件；额外typecheck:tests exit2，既有Assert缺match/doesNotMatch、TopBar测试工程RouteMeta及其他旧报错，本轮导航新断言亦沿用缺声明的方法；未扩展修复测试基础设施，不声称整套类型检查通过。主应用typecheck/build已过。
- **服务核对**：既有5174的AppShell及AnomaliesView源码均200、新版标记存在；新GET404。没有重启5080/5174，不能把前端可达当异常查询启用。下一步需用户授权切换新API，然后只读实库验证；服务步骤仍每次先TXT。不需要迁移/重采。未浏览器视觉/点击、真实SQL/性能/图片加载。
- 证据：本会话scratch `af9093b9-90cb-4a3a-b2e5-3c4af082f793` 下前端`orig/`、`changed-files.txt`、`logs/{build-final,test-anomalies-final,test-shell-navigation-final,typecheck-tests}.log`；后端`anomaly-fix1/{originals,build.log,checks.log,report.md,overview-anomalies-sample*.json}`；父验收`anomaly-integration/result.json`、`anomaly-serving-check.json`。文档首轮锚点失败后重新读取，保留其他任务新增记录。无Git/浏览器/外部写入/依赖升级/凭据修改/青龙操作。

## 最新：Hermes来源限定TLS入口（服务器侧完成，端到端待用户验证；2026-10-31 12:37 +08）

- 用户提供Hermes公网出口152.53.21.58（宿主查询）；未登录/修改Hermes服务器。按06/06b预检确认PG原本机映射、eth0/10.1.0.7、容器172.19.0.2，25432空闲；iptables-nft/systemd/openssl已存在，无新依赖。
- TLS：远端本地RSA3072私有CA及server证书（SAN为private连接文件serverHost IP），CA10年，server到期2027-12-02 04:29:41 UTC；CA私钥留/opt/yfn-data/private/hermes-reader/tls，server.key在PGDATA/hermes-tls，600/999:999。postgresql.conf追加include tls.conf，ssl=on、最低TLSv1.2；未改auto.conf/启动参数或重启。07首次HBA_ERROR触发回滚，07a读证实原hash/TLSoff，07b复用证书先TLS重载再hostssl重载成功；既有max_connections未应用记录保留，未修无关项。
- HBA v2共8条专用规则：保留本机reader SCRAM；hostssl yfn_data/hermes_reader/152.53.21.58/32允许，紧随host all/all该源reject（其他用户、库及明文）；reader其他来源/库仍拒绝。旧通用HBA尾部逐字保留。原postmaster启动时间2026-10-24 03:27:34.599208+00不变。
- 网络：部署deploy/postgres/hermes-access.py→/opt/yfn-data/hermes-access.py（root700）和hermes-pg-access.service→/etc/systemd/system（644），语法及systemd-analyze verify通过，enable/start。PREROUTING只eth0/10.1.0.7:25432＋152.53.21.58/32 DNAT到inspect确认PG容器5432；DOCKER-USER跳转仅该入口/PG目标/原地址与25432，HERMES-PG只该来源accept其余drop；INPUT拒绝未转发25432，无IPv6。09a将初版端口匹配收窄避免影响其他容器外连同名端口，仅停启网络规则服务，DB未动；最终脚本sha256 f635da4760040f6be618551858671493c7e8af641eb2ed6f6ce339d7399b2b49，service 6a50276c6cb1ee18b8f928e4851a08850e441a91fac5ca7fc58a86110e39ab4f。
- 09最终PASS（09a后复验）：12项检查均true；用host=证书IP、hostaddr=127.0.0.1、verify-full＋CA真实reader登录，pg_stat_ssl=TLSv1.3/TLS_AES_256_GCM_SHA384；错误身份拒绝、非授权网桥reader拒绝、本机25432无法接入，精确HBA/网络、服务enabled/active、30SELECT/无业务写及原启动时间保持。没假冒HermesIP，没做业务DML。
- 交付：private/hermes-reader/connection.private.json更新remoteEndpoint端口25432、sslmode verify-full、remoteAccessEnabled/tlsConfigured=true（仅服务器侧），hermesEndToEndVerified/cloudSecurityGroupVerified=false；密码未变。新增hermes-db-ca.crt＋无密码connection.env.example，CA SHA256 22d5d01ce808413be3c1273bf944686b997b32912353aa2ba653c00cc829bd12，NTFS受限目录。公开07接入交接含Docker挂载/测试/排障，不含实际密码或数据库IP。
- 限制：云安全组没有控制台凭据，未修改/核实；Hermes容器真实出口和公网连接待用户测。systemd开机/随Docker重启配置已写，未为验证重启服务器；单独重建PG容器导致IP变化或规则被外部清空需管理员重启本专用服务并核验。现有本机5432/服务/采集未改；无Git/浏览器/子代理/付费调用/Hermes配置。
- 命令与证据：docs/release/hermes-reader/06、06b、07、07a、07b、08、09、09a TXT；scratch/hermes-db对应脱敏log/json（失败和首次09保留），deploy脚本；状态/地图/接入说明已同步。下节“缺IP/TLSoff/远程未开”为历史，已由本节替代，但“未端到端”仍有效。

## 最新：Hermes独立只读数据库账号（账号已验，远程入口未开；2026-10-31）

- 用户明确不提供管理员，只允许Hermes使用只读账号，运行在另一台Docker服务器，由用户配置客户端。主代理只处理新数据库侧，未登录Hermes服务器。
- 01预检：PG17.11/yfn_data，Docker只映射127.0.0.1:5432、ssl=off，角色不存在，无PUBLIC业务表授权；自定义2个mart浏览函数仅admin/reader可执行。
- 02：HBA前置hermes_reader专用6规则（本机socket/IPv4/IPv6仅yfn_data SCRAM，其他库/来源reject），原尾部逐字保留、属主权限不变、reload无restart。备份 `/opt/yfn-data/private/hermes-reader/pg_hba.before-20261031T040759Z.conf`，旧sha25645b68cd4…b6be82、新31291557…4e903f。未开放端口。
- 03：`database/access/hermes_reader.sql`一次提交，LOGIN但无super/createDB/createRole/replication/bypassRLS/成员关系，连接3；yfn_data CONNECT、mart USAGE、30指定对象SELECT，无default privileges或浏览函数。默认只读、20s查询、2s锁等待、15s事务空闲、120s会话空闲、4MB work_mem、并行0。部分默认可由会话改写，禁业务写依靠ACL；未做五站行级隔离。
- 04：真实新账号TCP SCRAM登录；30对象均可读且至少1行；11拒绝检查通过：INSERT/UPDATE/DELETE仅EXPLAIN（先关闭默认只读，仍42501）、raw/core/ops读、dataset_preview、SET ROLE admin、postgres/template1连接、错误密码。目录审计业务写/CREATE/TEMP/序列/自定义函数/特权继承均0或false，无业务DML。
- 安全收尾05：发现首版03/04将base64秘密载荷嵌入sh -c程序，短暂出现在远端进程参数；未回显，但按潜在暴露处理。runner改为无秘密脚本第一行base64＋秘密JSON独立stdin，Python-c只含无秘密代码。仅轮换本次新账号，新密码登录通过、旧密码拒绝、角色属性/对象ACL指纹不变，未涉及其他凭据。私有connection.private.json已同步验证后新值；rotation-staged.private.json为受限同值暂存记录，不删除历史。03/04 TXT现为修正版，历史回执保留。
- 私有资料：private/hermes-reader/connection.private.json＋README.txt（NTFS目录禁继承，仅操作者/SYSTEM/Administrators），不输出秘密；remoteEndpoint=null、remoteAccessEnabled=false、tlsConfigured=false。公开说明docs/hermes-database-access.md与团队包07-数据库接入交接.md，原1.1.0技能内容不变；用户报告profile已安装，未独立核验。
- 命令docs/release/hermes-reader/01–05*.txt；运行器/脱敏回执在当前scratch/hermes-db。两次本地问题（重复redact声明、allowlist正则漏数字）均在03建号前拦住并修正，未远端重试创建。无Git/浏览器/子代理/新依赖/采集/供应商/API重启。
- **阻塞**：用户需给Hermes公网出口IP或受控可路由来源，才能配置限定来源的TLS远程入口；Docker端口/云安全组未改，TLS和远端登录/定时/飞书均未验。下一步不能把本机成功当远端接通，也不能为方便开放全网明文5432。

## 最新：日历非正常状态颜色区分（纯前端）

- 按用户要求仅调整日历状态表达：calendar.ts新增statusTone；PromotionTimeline.vue按状态覆盖原类型色，ACTIVE_WITH_SUPPRESSIONS橙、SUPPRESSED红、DRAFT灰虚线、未确认紫虚线；正常Running/ACTIVE/APPROVED不覆盖。异常条形加粗左边、固定!/?标记、前置中文状态，顶部显示当前页实际异常状态图例，原title和详情点击保留。
- 仅2个前端实现文件＋1个模块测试及记录；不改API/筛选/统计/日期/图片，不迁移、不重启、不调用业务接口/浏览器/子代理/Git。`--only promotion-calendar`8/8、`npm.cmd run build`含类型检查exit0（仅既有chunk-size警告），日志scratch/promotion-calendar-colors/。视觉与真实点击未验收，现有Vite直接使用源码。
- 前台源码服务已核对：组件脚本与独立style请求均200，statusTone/图例及红橙状态样式命中。首次把CSS标记在脚本响应中断言导致未通过；按Vite实际拆分后分别核对成功，不是业务或构建失败，无重启。

## 最新：促销日历状态/图片/滚动日期改版已启用（2026-10-31 11:50 +08）

- 用户四项需求：状态中文、默认活跃/等待/需要注意，排除结束/取消/过去活动，ASIN商品小图，默认昨天起30天且可按月。另明确确认“一并启用，直接完成”。主代理执行，无浏览器/子代理/Git/新依赖/供应商调用/采集/数据库迁移。
- 只读既有API10/11月逐页确定真实状态集合：Running、Expired、ENDED、APPROVED、CANCELLED、DRAFT、ACTIVE、ACTIVE_WITH_SUPPRESSIONS、SUPPRESSED。状态中文统一`calendar.ts/statusLabel`用于列表、详情及日历提示，原英文留title/响应证据。多选default=active,waiting,attention；草稿及未确认可选；closed不提供选项且后端总是拒显。
- `PromotionCalendarQueries`新增DateWindow/StatusGroup/Visible：省略或空month→上海today-1…today+28共30天，指定month→完整自然月。任何视图均排除ENDED/Expired/CANCELLED/CANCELED及源endDate早于today，即使源状态未更新也隐藏；仍进行中的跨日活动保留。日期粒度为源日历日，不猜时区或做小时精度过滤。状态/日期在分组、分页、统计前过滤，避免当前页过滤导致假总数；符合状态但日期缺失的仍只在列表提示，无造日期。
- 图片无需迁移：本页分组通过jsonb_to_recordset批量LEFT JOIN LATERAL mart.listings，精确source_account+market_id+asin，最新published_at/listing_id且HTTP(S)图片；空图不跨范围回退。DTO group/event附imageUrl，新增PromotionImage.vue在日历/列表/详情显示36px图（lazy、无referrer，缺图/坏图占位）。API新增queryEcho.statuses、businessDate、event.statusGroup；前端按startDay/endDay生成跨月/年日期格，表头月/日及当天高亮，月选择支持前后与恢复滚动。
- 本地检查一次通过：前端`node tests/run.mjs --only promotion-calendar`7/7、`npm.cmd run build`含vue-tsc exit0（只有既有chunk-size警告，PowerShell Continue捕获stderr不当失败）；后端Release `--no-restore`0警告0错误，模块25项离线检查。未跑全套或无关导航回归。
- 用户授权后逐步TXT：`docs/release/promotion-calendar/refine-01-prepare.txt`→12运行文件白名单与逐文件字节一致，DLL不早于源码，记录真实服务身份；`refine-02-enable.txt`→复核PID/创建时间/可执行路径/完整命令，仅停止API8288，持久后台任务 **b9d2c5dd-7686-4f03-b7d6-37f57abb668e** 启动新API **27632**（`tmp/promotion-calendar-refinement/deploy-20261031-114852/api`、同配置/Development/5080/backend内容根）；Vite17388、SSH2876不变。`refine-03-verify.txt`→只读业务核对后，仅更新private/local-runtime.json中local-api PID/apiUpdatedAt，未改凭据。
- 真实验证：默认2026-10-30…11-28，194活动/239店铺ASIN组，全部默认活动逐页检查无closed/过去结束日期，去重组/活动与total一致；活跃30活动/56组，等待160/225，注意4/16，草稿单选92/101；显式2026-10日期列10-01…10-31，32活动/58组。默认237组有图片地址、2无图、未排期0；图片SQL已真实执行，未加载图片网络资源。页面与三个组件HTTP200；最终监听5080=27632、5174=17388、两隧道=2876。
- 已保存真实响应经生产parsePromotionCalendar、calendarDays、statusLabel、calendarEvents/eventSpan离线验证通过：多个查询共569组行/563图地址/628条形（查询重叠，**不是唯一业务总数**），身份/图片一致及中文状态通过；零新网络调用，无浏览器视觉/点击。证据scratch `promotion-calendar-refine/{frontend-checks.log,frontend-build.log,backend-build.log,backend-checks.log,frontend-real-result.json,live/}`；启用回执 `tmp/promotion-calendar-refinement/{prepared.json,verified.json,api-runtime.log}`。
- 本轮无失败构建/检查或部署步骤。源码只改促销相关API/页面/字典/模块检查和文档；无数据库结构/数据变动，无青龙修改。**本条取代此前默认月度和409活动展示**，旧活动未删除；046/047非空字段映射依然无源证据、当前空业务不变。API依赖持久PI宿主，非服务/无自启。用户刷新前台即可查看本轮改版。

## 最新启用：促销日历0026迁移＋API切换完成（2026-10-31 11:34 +08）

- 用户明确要求“落地未完成的、前台看到真实的东西，授权迁移和启用”。主代理按 `docs/release/promotion-calendar/01–06*.txt` 每步先给本地命令文件、执行并核对；不调用浏览器/子代理/Git，不重采、不改青龙或私有凭据。
- 01新库只读预检（新服务器42.194.143.38、yfn-postgres/yfn_data）：三个0026目标视图均不存在；raw.entity_head为044=32、045=664、046/047=0。046/047各3160个历史响应页，nonemptyPages=0、sum(source_row_count)=0，样本NULL。比上一轮current_batch预览证据更完整；这证明当前新库无这两类活动，但不能证明ERP永远无活动。未编造响应映射，**046/047非空日期/ASIN/折扣映射仍未完成**。
- 02迁移0026一次提交成功，业务行写入0；新增core一个视图、mart两个视图及reader SELECT，不改既有表、schema_version或采集。03以SET LOCAL ROLE yfn_reader在只读事务实查：优惠券32活动/118商品行/71店铺ASIN组；秒杀664/1191/337；店铺或ASIN缺失0；两个mart SELECT=true、event INSERT=false、raw SELECT=false。四来源各20店铺均有最新发布。
- 当月口径：2026-10有日期优惠券19、秒杀366；另24个秒杀活动start/end均NULL。API按既有契约保留它们并标未排期，因此总览409活动/330组、秒杀390/310、优惠券19/36、prime/promotion均0；24条不受月份限制，只在列表展示、不造时间轴。
- 04复用上一轮已通过构建/8项检查的scratch/promotion-calendar/backend-build，核对DLL晚于源码；按deps生成12文件实际白名单并逐文件字节一致，不含检查程序/秘密，部署 `tmp/promotion-calendar-activation/deploy-20261031-113040/api`。
- 05实际PID/完整命令/创建时间/可执行文件与端口复核后只停止API26244，持久后台任务 **16b4c02a-8ac6-4284-aef0-d9153653cb27** 启动新API **8288**；同dotnet、Development、5080、backend内容根及现有配置。Vite17388、SSH2876及5174/15433/15701保持。private/local-runtime.json仅local-api PID/apiUpdatedAt更新。API依赖PI持久宿主，非Windows服务、无自启，勿结束后台宿主。
- 06直连/代理health通过，五TAB真实GET数量与DB核对一致；`AZ01EU:BE / B08SHD9VJF`精确筛选1组/2活动。前台路径及PromotionCalendarView/PromotionTimeline/api适配器均200。最终独立监听复核仍为5080=8288、5174=17388、两隧道=2876。
- 前端真实响应校验（无浏览器、无新网络）：将本次6个响应送入实际parsePromotionCalendar、calendarEvents、eventSpan，账户/店铺/ASIN一致、同活动去重与条形跨度通过；首屏总览46条形、优惠券35条形、精确筛选2条形。不是视觉/点击验收。既有前后端成功构建及离线套件不重复跑，业务源码本轮未变。
- 过程错误如实记录：预检读取器只取JSON首行导致两次Unexpected end，修正多行解析后通过，远端均只读；03权限探测用raw限定名触发schema拒绝，改pg_class OID后通过、未扩权（一次本地相邻行替换错位在执行前纠正）；06首版断言遗漏无日期24活动，新增只读06a证实源NULL后修正期望，不改业务行为；临时Node验证器Windows绝对路径导入被ESM拒绝，改pathToFileURL后通过。没有迁移失败或重放。
- 回执：`tmp/promotion-calendar-activation/{01-preflight.json,02-applied.json,02-apply-output.txt,03-verified.json,04-prepared.json,06-date-evidence.json,06-verified.json,api-runtime.log}`；前端解析证据在会话scratch `promotion-calendar-live/frontend-real-verified.json`。全部操作无ERP请求、无业务数据写入（DDL授权除外）、无模型/供应商调用。
- 用户入口：`http://127.0.0.1:5174/operations/promotion-calendar`，刷新前台即可。此前“未迁移/未启用/真实SQL未验收”已被本条取代；仍未浏览器验收，046/047非空业务字段受当前无记录/无响应契约阻塞，不能声称已完整接通四类。

## 最新：促销日历本地实现（未启用；046/047活动字段未完成）

- 用户要求运营新增促销日历，四类TAB及按店铺/ASIN汇总。主代理直接实现，无子代理、浏览器、Git、服务器操作或业务采集；未修改无关模块逻辑。开发授权不扩展为迁移/服务重启。
- 先读取项目要求及当前状态。初次只读前200个数据浏览响应页，044/045找到真实活动及商品样本；046/047未找到。曾错误转向询问旧归档文档（用户一度同意只读四份，但路径不存在、未读到旧文件）；用户纠正必须使用新项目后立即回到当前数据浏览。继续读到两来源第7页末页160条：各1360个已发布响应页，source_row_count均0。该预览仅raw.current_batch，并非raw全历史或entity_head直接查询，不能声称ERP无活动或全部历史为空。
- 新项目 `private/references/GerpGo-MCP-master/db/enterprise_kb.db` 用Node内置SQLite readOnly读取文档55–58，只含请求参数/示例，无响应定义；未执行参考包、未读取凭据。044/045已据真实样本映射；046/047没有猜造数组、日期、折扣，只保留来源与未确认实体路径，**这两类业务映射仍未完成**。
- 数据库：新增 `0026_promotion_calendar.sql`（未执行），`core.promotion_calendar_entity`按entity_head精确页/路径读取已发布记录；`mart.promotion_calendar_event`同账户店铺关联、商品列表展开；`mart.promotion_calendar_source`来源发布时间。纯视图，无行改写/回填，新reader权限仅两mart SELECT；原采集脚本/排程不改。
- 后端：新增 `PromotionCalendarQueries.cs`，Program增加一次Map。GET `/api/operations/promotion-calendar`，month/type/account+market/asin/page/pageSize，RepeatableRead、店铺/ASIN分组分页、全筛选活动去重统计。源日历时间不移区，缺失/倒置/未确认日期只在列表显示；缺视图503；无ERP调用、采集派发或写入。
- 前端：`api/promotionCalendar.ts`，`views/operations/promotionCalendar/{PromotionCalendarView.vue,PromotionTimeline.vue,calendar.ts}`、`i18n/{en,zh-CN}.promotions.ts`；小幅接入router/navigation/i18n。总览默认日历、四分类默认列表，可切换；按来源账户＋店铺＋ASIN分组，跨月裁剪，重叠活动分行，同活动多MSKU只画一条但列表保留；月切换/店铺/ASIN筛选、详情、缺字段提示。刷新只读数据库，切范围取消旧请求和清空旧结果；重试更新店铺选项，未知值不补零、不计算叠加折扣或累计销售合计。
- 检查：前端最终 `npm.cmd run build` exit0（含vue-tsc；现有chunk-size警告）；`node tests/run.mjs --only promotion-calendar` 5/5、`--only shell-navigation` 18/18。后端 `private/tools/dotnet/dotnet.exe build backend.tests/Yfn.Workbench.Checks.csproj -c Release --no-restore -o <scratch>/promotion-calendar/backend-build` 0警告0错误，`Yfn.Workbench.Checks.dll --only promotion-calendar` 8项通过（0网络/DB）。未跑全套/额外兜底测试。首个前端构建已实际built，但PowerShell Stop将Vite stderr警告标为NativeCommandError；读取日志确认，最终修正页面后用Continue及真实exitcode验证成功。
- 本地编辑中一次0026行号落错相邻列、一次告警插在Vue条件链之间，均由工具回显及时发现并修正，未触数据库；最终源码为正确列与连续empty/calendar/list条件链。未删除断言或跳过报错。
- 日志位于本会话scratch `promotion-calendar/{frontend-build.log,frontend-build-final.log,frontend-checks.log,navigation-checks.log,backend-build.log}`；后端8项结果见工具回执。契约和地图已同步 [promotion-calendar.md](../promotion-calendar.md)、框架地图、模块地图。
- **尚未执行/验证**：0026迁移、真实SQL/权限、新GET实库、API切换/重启、浏览器视觉/点击。现有Vite源码会出现新入口，但运行旧API不会自动加载新路由；需用户授权按逐步TXT规则启用。046/047非空响应字段仍是实现缺口，不可把已建TAB称为四类完整接通。无凭据/私有配置变化，无ERP请求或采集费用。

## 最新启用：0025翻译缓存迁移＋前后端重启完成（2026-10-31 10:52 +08）

- 授权：用户要求重启前后端，并单独确认“一并执行迁移并启用新功能”。本轮主代理执行运维步骤，未修改业务代码、未调用子代理/浏览器/Git、未新增依赖。
- 按步骤先提供 `docs/release/model-translations/01–06*.txt`，逐步执行并核对回执。预检新服务器42.194.143.38、`yfn_data/yfn_admin`、表不存在、相关角色存在、运营未结束请求0。通过既有受限SSH运行0025一次，提交成功；不改既有业务数据和schema_version。新表6列精确匹配；`yfn_ops_app`按实际unnest插入SQL写一条合成记录并读取，回滚后0行。权限：app SELECT/INSERT=true、UPDATE/DELETE=false、reader INSERT=false。
- 后端构建复用已验证且晚于源码的 `scratch/model-translation-fix1/build-release`；按deps.json提取运行库，仅复制12文件到 `tmp/model-translation-activation/deploy-20261031-105045/api`，逐文件复制一致、无额外文件/目录、无测试程序或私有配置。未重跑已经通过的构建/离线套件。
- 重启前按实际端口、PID、可执行路径、完整命令、启动时间与当前运行回执校验；停止时再核对一次，不按历史PID盲杀。API5080由**1660→26244**（创建02:51:44Z），同dotnet/Development/`--contentRoot backend`/私有配置，新DLL上述运行目录；Vite5174由**10396→17388**（创建02:52:21Z），当前frontend/node_modules/vite，显式回环/strictPort。数据库/青龙隧道**2876**及15433/15701未变，未动青龙或采集脚本。`private/local-runtime.json`只更新两个进程PID及apiUpdatedAt/webUpdatedAt，其他值保留，现有凭据配置未修改。
- 持久宿主：API后台任务 `a94405a2-0c73-4cbb-abd0-80294df5fabc`，Vite后台任务 `3fd7c279-570a-4cb2-8a76-0e65da60a45a`，均为PowerShell宿主的前台子进程；不要终止宿主。不是Windows服务，无开机自启。最终独立查监听/命令和日志确认仍运行、runtime匹配。
- 实际核验：5080直连与5174代理health均ok；`GET /api/model-settings`均200（翻译0、JEV0、jevStatus=pending，无secret字段）；`POST /api/translations/lookup`只读真实新表，合成查询返回missing，零写入/模型调用。前端`/settings/api-keys`、`/operations`以及ModelSettingsView、Top100Panel、CompetitorDayComparison、SearchTermsPanel、GlobalPanel的源码模块均HTTP200。HTTP可达不代表浏览器视觉或交互验收。
- 证据：`tmp/model-translation-activation/{01-preflight.json,02-apply.json,02-apply-output.txt,03-verify.json,04-prepared.json,api-verified.json,web-verified.json,api-runtime.log,web-runtime.log}`。准备/执行脚本同目录；命令TXT在 `docs/release/model-translations/`。无失败步骤，无真实模型或供应商调用，无采集派发。`private/ai-models.json`当前仍不存在（GET不会创建）。
- 本条取代下方开发交付中的“未迁移/未重启/未核实Vite”结论。现在用户刷新5174即可看到新版，去设置API Key管理录入真实兼容API基址/模型/Key后才能翻译。**仍未验证**：真实Key CRUD、供应商协议连通性、真实翻译质量、浏览器视觉与点击；未点击translate，不宣称讯飞/硅基/Mistral已接通，JEV推理仍待定。运行启用无剩余阻塞。

## 最新：Top100 精简、竞品两日对比、API Key 管理与搜索词翻译（本地开发完成，未启用新API）

- 本轮授权：用户复述确认后要求实施；日期口径明确为“所选日与前一天”。用户另行允许使用可用 `custom/deepseek-v4.1-flash:1017`（Ollama）标识，并明确批准交互式翻译由API即时调用模型/入库，不改ERP/运营青龙链。主代理前端，DeepSeek后端；实现与一次定向修复均新建会话、英文通信。没有沿用旧部署、浏览器或Git授权。
- Top100：`Top100Panel.vue` 取消左侧设置/快照大块，范围/编辑/暂停或恢复/立即更新/状态/右侧日期同行；`OperationsView` 不再重复范围行。只按所选日读取最新已存快照，删除顶部快照日期、数据源、类目、采集/发布时间、商品数和币种摘要；“已启用”“已完成”保留简洁状态，页面常驻定时说明移除。删除配置移到编辑弹窗、成功后关闭；停止与确认、失败原因、配置读取重试、迟到响应隔离均保留。`top100Compare.ts`/`T100Movers.vue` 给涨跌项附真实品牌，当前值优先、缺失回前日、再无值显示 `-`；原排名完整性与前一自然日规则不变。历史快照仍在数据库，不做删除。
- 竞品：`CompetitorMonitoringPanel.vue` 日期改 `< 日期 >`，左右一天、今天禁止再前进未来；每次同scope并行读取所选日和前一天，分别报错，取消旧请求；`CompetitorDayComparison.vue` 显示两天价格（保留真实币种/标价或折后价口径）与小类排名，今天/昨天只用于当日，历史显示真实日期；缺失不补零，无新后端/采集端接口。
- 模型管理：新 `views/modelSettings/ModelSettingsView.vue`、`api/modelSettings.ts`、`i18n/{en,zh-CN}.models.ts`；设置导航 `model-settings` / `/settings/api-keys`。翻译/JEV分组独立，每条渠道+URL+模型+Key，可编辑、另加Key、启停、删除、上下排序。密钥只提交、不回显完整值、不进浏览器存储；编辑空Key保留，提交或关闭清空表单。原MCP功能不动。
- 翻译入口：真实活动详情 `SearchTermsPanel.vue`、`GlobalPanel.vue`（仅搜索词全局）接 `TranslationTools.vue`/`useTermTranslations.ts`/`api/translations.ts`；未改未使用的 `TermAnalysisView.vue` 或旧 `TermTable.vue`。原文不替换，中文在下方；合并行 displayQuery 已核对来自真实原词，不用排序词键。打开只lookup，按钮只translate本页未缓存词；50条/单词500/总10000分批，过长提示，失败批次不盲发剩余；迟到响应丢弃，过期报表禁用，结果未知先读缓存不自动重发。
- 后端新增 `Infrastructure/{ModelCredentialStore,AiEndpointRules,SearchTermTranslationService,SearchTermTranslationCache}.cs`、`Modules/{ModelSettingsQueries,SearchTermTranslationQueries}.cs`、`backend.tests/ModelTranslationChecks.cs`、迁移0025；既有代码只增加 `backend/Program.cs` 注册与 `backend.tests/Program.cs` 定向套件入口。新密钥只在未来用户保存时写 `private/ai-models.json`；本轮该文件实际不存在。迁移创建辅助 `ops.search_term_translation`，精确trim原文+zh-CN键，`yfn_ops_app` SELECT/INSERT，reader不扩权；无业务raw/core/mart修改、无自动迁移。GET设置/CRUD/顺序及lookup/translate契约见 [模型翻译](../model-translations.md)。
- 后端调用：通用可编辑OpenAI兼容baseUrl+`/chat/completions`，不把用户控制台URL当API；只已启用翻译组按顺序单次尝试，配额/HTTP/传输/无效映射失败切下一条，取消停止，20s候选/90s候选链预算，先缓存再调用，落库后报告；只读 `message.content`，不展示推理内容，失败不缓存。JEV仅管理配置、无推理路由。
- 父代理一次关键核对发现并交新DeepSeek修复：渠道ASCII限制与中文UI冲突→trim保留Unicode/大小写100字符、模型200；取消保存后内存残留→copy-on-write成功rename才提交；翻译读取模型配置错误→明确503；DNS检查/真实连接脱节→ConnectCallback实际连接已校验公网IP、禁系统代理/重定向；响应先全缓冲→HeadersRead下限量读取；损坏凭据静默丢行→整份拒绝，不修写用户文件。未重新开启广泛评审。
- **验证**（均本地、合成数据、零网络/数据库调用）：前端 `npm.cmd run build` 最终exit0（含vue-tsc；仅既有chunk-size提示）；`node tests/run.mjs --only operations-top100` 初次60/60，后新增2个日期交互检查只跑 `--only operations-top100-runtime` 最终16/16（旧14＋新增2，其他未受影响）；竞品17/17，模型翻译/竞品两日展示9/9，导航18/18。日期运行时测试的两次失败均因DOM-free宿主缺原生input所需方法及Document/ShadowRoot类型，补桩并finally恢复后通过，Vue错误断言未删除。后端最终 `dotnet build backend.tests/Yfn.Workbench.Checks.csproj -c Release --no-restore -o <scratch>/model-translation-fix1/build-release` 0警告0错误；`--only model-translation` 102项通过（初版82项已被替代）。父代理已读取真实日志、核对注册差异及修复关键实现，未重复后端成功检查。
- 证据：会话scratch `implementation/before/`（目标前端改前副本）、`implementation/logs/`（初次四组检查、最终构建及runtime-final-1/2/3对应实际命名为runtime-final、runtime-final-2、runtime-final-3日志）；后端 `original-backend/`、`model-translation-report.md`、`model-translation-{build,run}.log`，修复 `model-translation-fix1/{originals,report.md,build.log,run.log,build-release}`。未操作Git、无依赖升级、无全局环境修改、未读取现有私有秘密；测试临时状态仅scratch。
- **未启用/未验证**：0025未执行、API未重启、未改变任何运行进程或服务器/青龙任务；本轮未核对Vite运行服务，构建完成不等于线上启用。未浏览器视觉/真实点击、未真实密钥CRUD、SQL/角色实库验证、真实模型/DNS/TLS及翻译质量验证。讯飞、硅基流动、Mistral尚不能称已接通；JEV调用待定。下一步需用户授权逐步迁移/切API（每步先本地无秘密txt），然后填写实际API基址/模型/Key；真实模型验证可能收费，另需许可。开发无剩余阻塞，运行启用条件尚待完成。

## 最新：UI 方案 B 已落地真实前端；主代理接续完成顶栏利用、浏览器窄修与验收（本地 Vite 已提供新版，未部署服务器）

- 依据：用户已选定方案 B 并授权全量实施及顶栏设计，随后授权主代理接手及只读浏览器核验。范围仅前端展示/定向测试和4份项目文档；后端/采集/数据库/部署/私有配置未改，无 Git、依赖变更或服务重启。浏览器仅触发原页面读取请求，无采集派发或业务写入。静态预览 `docs/frontend-design/ui-redesign-preview/` 未改，未复制其演示数据或动作。
- 外壳：`components/shell/AppShell.vue` 改为三区网格（72px 深色模块坞 | 232px 分组面板 | 工作区）。新增 `ModuleDock.vue`（按 NAVIGATION 原顺序列出全部分组；「总览」为直接链接，其余为按钮，`aria-current` 表示当前路由分组，`aria-pressed` 表示面板正在浏览的分组；底部为原折叠开关）与 `navGroups.ts`（纯查找函数）。`NavRail.vue` 增加可选 `groupKey`，桌面面板只显示一个分组并以该分组名作为 nav 名称；折叠时点模块坞分组会通过原 `shell.toggleRail` 展开面板；浏览分组为纯 UI 状态，换路由即复位。md 以下仍是原完整树抽屉（项目子列表、设置 → MCP服务 子组不变）。`config/navigation.ts`、`router/index.ts` 字节不变。
- 顶栏（`TopBar.vue`）：完整品牌「YFN 数据工作台」仍链接 `adv-campaigns`；右侧为唯一的 `CollectionStatusPill` 实例。中间上下文：当前分组名 → 多页分组显示同组页面标签（即使面板折叠也可一键切换，当前页 `aria-current="page"`）；单页分组/总览只显示一次页面名（消除「总览 / 总览」重复）；详情路由显示父页链接 + 详情标题；运营大盘仅当路径中的项目/站点与已加载的项目列表匹配时显示项目/站点标签（不发新请求、不显示无效原始参数）。移动端保留打开导航按钮（`aria-expanded` 跟随抽屉）。未加入通知、搜索、时间、虚构指标或设置。
- 页面框架（`PageFrame.vue`，props/slots 不变、顺序不变）：标题区（标题行 + 标签行）→ 控制区（query，非 dense 仍吸顶；scope 作为已应用范围/出处条）→ notices → 画布（洞察区 summary + trend，与工作区 body 分隔）。FBA库存、国内库存、产品评论、销售表现原有模式单选组从 `#actions` 移到 `#tabs`（仍是原 `el-radio-group` 与 v-model，样式为下划线标签）。dense 时 h1/副标题的 `:title` 已移除（文字改为可换行）。PageFrame 不设尺寸容器（画布内仍有未传送到 body 的对话框）。
- 控制区：`styles/base.css` 新增标签在上、控件在下的筛选字段布局（fb-/ft-/rv-/广告 afb/销售 sfb 字段与 CurrencySelect），`QueryBar.vue` 去掉对 `yfn-qf-inline` 的使用（QueryField 回到默认上下布局，字段/更多筛选/操作按控件底边对齐）；总览字段与 Top100 筛选同样上下排列；进入 query 槽的筛选条去掉自身卡片外框；`--yfn-surface-toolbar` 改为控制区底色。所有字段、校验、草稿/放弃/重置/应用与 Ctrl+Enter 不变。
- 按可用内容宽度（容器查询）而非视口：Top100 `.t100p` ≥1040px 时运行/历史栏与分析并排（320–360 + 24 + ≥656 = 1000 ≤ 1040），涨跌榜在商品表之上；广告详情含检查器分栏的 `.ads-sheet` ≥960px 并排（600 + 340 = 940）；MCP浏览 `.frame__body` ≥880px 列表/详情并排（280 + 16 + 560 = 856）；总览 `.ov-bands` ≥1120px KPI（两列）与趋势 1fr:2fr 并排；MCP密钥卡片按 420px 自动列。竞品 680/1000、数据库浏览 TwoPane、el-table `bp.atLeast('sm')` 规则不变。重排只改 CSS，不卸载对话框/检查器/选择。
- 表格：el-table 表头不再省略号截断（可换行，`(0,3,1)` 高于各族 `.x-table .cell`）；FBA/评论表头排序按钮可换行；评论退货原因汇总表数字列提高选择器优先级右对齐；无检查器可看全文的长文本改为换行：FBA货件运输失效（货件名/多个配送码/排除原因）、销售店铺/负责人、Top100 品牌、关键词组合矩阵表头与 ASIN、活动详情上下文条的广告组合名；竞品卡片改为图片在上（160px）且标题不再两行截断。原生吸顶表头（广告 26px、销售 24/26px）保持单行与原偏移。无 `@layer`、无裸 table 元素全局选择器，颜色字面量仍只在 tokens.css。
- 覆盖：总览、运营大盘（市场流量、Top100、关键词监控、竞品监控、自有ASIN 未开放提示）、销售表现、广告活动与活动详情全部标签/模拟/检查器、国内库存（SKU/仓库）、FBA库存（当前/每日/流水）、FBA货件运输失效（图表+汇总+明细）、产品评论（概览/评论/退货/VOC）、Listing、店铺、数据库浏览、MCP浏览、数据采集、MCP密钥、运行与用量、404。均为原生产组件，未替换为占位。
- 改动清单：Opus 初始27改＋3新，见 scratch `b-implementation/changed-files.txt`；主代理在相同范围补充 `components/value/ConversionNote.vue`、`views/operations/operations.css`、总览/顶栏和广告/销售局部样式，最终清单由基线脚本更新。新增源文件仍仅 `ModuleDock.vue`、`navGroups.ts`，新增测试为 `shell-navigation.test.ts`；未删除源码。
- 脚本改动以展示层为界：AppShell（`browsedGroup`/`activeGroup`/`shownGroup`/`onSelectGroup`/`PANEL_ID` 与 ModuleDock 接线）、NavRail（`groupKey`、`groups`、`navLabel`）、TopBar（上下文计算）；主代理接手后 OverviewView 仅增加 `useBreakpoint`、挂载就绪状态与 Teleport，把同一份原 `OvJumpNav` 在 ≥1024px 移入顶栏 `#topbar-page-tools`，窄屏回原页内，原定位函数、请求与数据计算不变。api/types/composables/stores/utils/i18n/router/navigation 哈希与基线一致，无源码删除。
- 检查（日志在会话 scratch `b-implementation/`）：新测试 `node tests/run.mjs --only shell-navigation` 16/16（导航辅助函数、TopBar/ModuleDock/NavRail/PageFrame 服务端渲染契约、容器阈值与全局样式约束）；定向 `--only` design-tokens 3、operations 85、keyword-monitoring 23、competitor-monitoring 17、advertising 21、listingsShops 8、domesticSku 6、sales 22、collection 12、dataExplorer 14、termSelection 34、budgetParity 3、termParity 25、asinBinding 6、conversion 4、utils 23、validate 22、useRequest 7、http 11，全部通过；全量一次仍因既有 `campaignScopeChips` 未导出（tests/codecs.test.ts）构建失败，未修改；`npm.cmd run build`（vue-tsc + vite build）通过。基线哈希对比与脚本差异清单：`compare-result.txt`、`changed-files.txt`、`script-diff.txt`。
- **主代理接续**：用户告知 Opus 额度耗尽后，先确认子代理停止写入，再接手；没有重做 B 或引入另一套风格。除上述顶栏利用，修复实际浏览器发现的窄屏问题：总览 KPI 内部数字与 ConversionNote 长说明允许换行；sales `.sl-scroll`、operations/MCP `.od-table-wrap`、ads `.ads-scroll` 增加定位上下文，使表内绝对定位的读屏辅助内容不再撑宽页面，原宽表仍可横向滚动；广告详情日期区限制在容器宽度内。
- **最终验证**：主代理 `shell-navigation` 18/18、design-tokens 3/3、conversion 4/4；`npm.cmd run build`（含 vue-tsc）exit 0，最终 CSS 窄修后只重建 Vite 并复跑受影响 shell/design-token 检查，均通过。原 Opus 19 组定向测试共 346 项通过的记录已核对，未无谓重复。仍有既有 chunk-size 提示；全套测试仍被既有 `campaignScopeChips` 缺导出阻断，未改无关逻辑。日志在会话 scratch `b-implementation/parent-*.log`，最终功能契约对照 `compare-result.txt`。
- **已授权的浏览器只读核验**：本地 `127.0.0.1:5174` 确实加载 B。检查总览、运营四模块、广告活动/真实详情、销售、国内库存两模式、FBA三模式、运输、售后四模式、Listing、店铺、数据/MCP浏览、采集、运行记录的页面框架；其中 FBA current 等待查询完成后实际显示50行。1440/768/390 宽度用临时同源 iframe 检查（工具不允许 Emulation 视口命令；不改项目文件）。总览页内定位单实例随宽度迁移、移动抽屉打开/导航后关闭、Top100 127→129 行父子展开、搜索词详情宽屏676/400分栏及窄屏同节点保留均实测；修复后的代表性窄屏页面无页面级横向溢出。摘要 `parent-browser-verification.json`。总览原生窗口截图已显示；iframe 截图工具超时，DOM/布局检查实际执行，不能表述为所有页面截图视觉批准。
- 最后截图窄修：823px 真实窗口中总览长金额原会拆成两行，现 KPI 卡片使用容器单位自适应字号（18px 至原指标字号）并保留极长值换行兜底；浏览器实测 `3,479,046.42` 完整单行、无主区域横向溢出。最后 design-tokens 3/3 与 Vite 构建再次通过，日志 `parent-kpi-tokens.log`、`parent-kpi-build.log`。正常浏览器已回到 `/overview`，临时 iframe 已移除。
- **边界**：未打开密钥页、未点击保存/删除/采集、无业务写入或供应商采集调用；未遍历每个表格操作、所有图片及所有数据子状态，FBA daily/movements 和部分目录详情仅验证框架加载而非完整数据内容。未发布/重启服务器或 API，未改依赖/Git/私有配置。现有 Vite 提供当前源码，用户刷新即可查看；静态预览仍只作设计参考。

## UI 方案 B 静态视觉预览（仅预览；2026-10-30，已由上节生产实现接续）

- 位置：`docs/frontend-design/ui-redesign-preview/`：`index.html`（对比首页：A/B 切换、场景选择、390/768/1280/1440/1920/自动 视口的单 iframe 舞台）、`a-current.html`（按现有源码静态复原的当前样式参考，非截图、非第二方案）、`b-ledger-console.html`（唯一新方案 B · Ledger Console）。三者自包含（内联 CSS/经典 JS/内联 SVG），file:// 双击离线打开，无网络/字体/外部图片/接口路径。
- 内容：两份页面使用同一套确定性虚构样本（`B0DEMO…` ASIN、示例项目 Alpha），20 个场景：核心完整场景为总览、运营大盘（市场流量 / Top100 含父子展开与涨跌榜 / 关键词矩阵 / 竞品卡片）、广告活动、活动详情（搜索词 + 检查器）、国内库存 SKU 树、数据库浏览；简版代表场景为销售、FBA库存、产品评论、Listing、店铺、数据采集、MCP浏览、MCP密钥、运行与用量；「自有ASIN」为产品现有的未开放提示；「FBA货件运输失效」明确标注“未包含在静态预览中”。保存/删除/采集/刷新等业务按钮只弹出“仅演示，未执行/未保存”。
- 生成器、检查脚本与日志在会话 scratch `ui-redesign-preview/`（`gen/`、`build.log`、`check.log`、`protected-after-compare.txt`）。离线检查通过：内联脚本 Node 语法、无外部资源/网络/存储 API、相对链接与锚点、重复 id、data-* 引用、@vue/compiler-dom 结构解析、A/B 各场景表格单元格内容一致、最小假 DOM 运行冒烟；366 个受保护前端文件哈希与记录一致。**未验证**：浏览器实际渲染、键盘/焦点/对话框行为、各视口观感。用户随后选定 B，生产实现见上节。
- 评审窄修：对比首页场景选择与覆盖表改为唯一说明标签（运营大盘 · 市场流量 / Top100 / 关键词监控 / 竞品监控 / 自有ASIN（未开放），广告活动详情 · 虚构活动名），锚点不变；两份预览把数字列右对齐改为 `.tbl td.num,.tbl th.num`（高于并后于 `.tbl th,.tbl td`），A 的原生常规表 `td.wrap` 恢复可见换行。定向检查 `fixcheck.log` 通过（688 个数字单元格全部右对齐；用旧构建做反向对照时失败，说明该检查能发现问题），静态检查 `check-fix.log` 通过。

## 最新：全站 UI/UX 纯展示刷新（本地源码，未部署、未做浏览器视觉验收；2026-10-30）

- 范围：仅样式与少量 `title` 属性；未改路由/导航顺序/i18n/接口/数据/列/数值与精度/空值语义/排序筛选分页/选择与展开/抽屉对话框/手动采集保护/迟到响应作废。无新依赖、无 Git、无浏览器、无服务器操作。
- 设计：`styles/tokens.css` 冷灰中性色＋新增 `--yfn-table-*`（表头/边框/悬停/选中/分组/展开/合计/固定列阴影）、`--yfn-radius-panel`、分层阴影、`--yfn-transition-colors`/`--yfn-dur-slow`、星级与排名趋势色；`base.css` 统一 Element Plus 表格（表头层级、等宽数字、固定列/展开/当前行/合计、空态）、分页、按钮按压/焦点、Tabs、弹层、深色提示换行（overflow tooltip 可读全文）、细滚动条，减少动效下时长归零。
- 表格家族：el-table 全部（Listing、店铺、采集历史、数据浏览、广告词/活动/证据/预算日、FBA/国内库存、在途、评论）；原生 `od-table`（Top100/快照/市场周表/MCP 运行与用量，行背景移到 `tr`，固定列 `background: inherit` 随悬停/选中）、`ads-table`（悬停中性、选中/范围保持色并加边线，二级表头 26px 偏移保留）、`sl-table`（24/26px 表头高度保留）、`ft-sum`、`rv-rs__table`（仅列表头吸顶）、关键词矩阵（颜色字面量改令牌、固定 ASIN 列随行背景）、竞品卡片（三/二/一列断点不变）、MCP 比较/字段表、what-if/对比/模拟表。
- 修复的细节缺陷：`T100Table` 引用未定义 `--yfn-text`/`--yfn-primary-500`（父体展开按钮悬停/焦点无效）、`McpProviderCard` 未定义 `--yfn-duration-slow`（0.4s 不受减少动效控制）、关键词/竞品/T100 颜色字面量；补全文访问 `title`：Listing 标题、广告词广告组名（原只显示 ID）、聚合行单广告组、国内 SKU 仓库。
- 改动清单与原字节：会话 scratch `ui-ux-refresh/changed-files.txt`、`ui-ux-refresh/before/`；日志同目录。验证：`npm run build`（含 vue-tsc）exit 0；`--only` operations-top100 59/59、keyword-monitoring 23/23、competitor-monitoring 17/17、listingsShops 8/8、domesticSku 6/6、advertising 21/21、新增 design-tokens 3/3；全套仍被**既有** `codecs.test.ts` 的 `campaignScopeChips` 缺导出阻断（未改相关文件）。**未验证**：浏览器视觉、真实点击、真实数据下的表格观感与固定列/吸顶表现。
- 父代理验收：与本轮 scratch 改前基线比对 334 个前端源码文件，205 个 Vue 的 script/scriptSetup、119 个 TypeScript 文件全部未变，无源码新增/删除；模板只在 3 个组件补充全文 `title`（广告组、国内仓库、Listing 标题）。已核对上述 7 组测试日志共 137 项通过，以及 build 与最终 CSS 修正后的 Vite 构建日志（仍有既有大 chunk 提示）；未重复运行子代理已通过的同版本检查。基线核对脚本/结果为 scratch `ui-ux-refresh/parent-preservation-check.cjs` 与 `parent-preservation-result.json`。该证据证明业务脚本与绑定未改，不等同于浏览器功能等价或视觉验收。

## 最新：市场流量多项目同站点定时编号撞号修复已发布（2026-10-30 23:04 +08）

- 用户授权发布后，父代理逐步执行 TXT 命令；DeepSeek 仅准备本轮脚本与窄修。线上只替换 `/ql/data/scripts/yfn_new/market_traffic.py`：新请求编号为 `mts_ + uuid.uuid4().hex`，已有 pending/processing 请求仍复用；项目＋站点绑定、查询/插入 SQL、窗口、串行采集、计费和历史编号不变。无需迁移、API/前端更新或重启，下次任务加载新脚本。
- **实际验证通过**：青龙既有 Python 3.11.15 在私有临时目录运行当前完整 `check_market_traffic.py`，15 个检查函数全部通过（含冻结时钟的 A/DE、A/FR、B/DE 不撞号及 pending/processing 原编号复用），两份 Python 内存编译通过；审计钩子未发生网络连接，未导入 psycopg/tunnel，未连接业务数据库，临时目录已清理。这是离线回归，不是实际多项目业务采集。
- 发布旧基线：43512B、sha256 `02924669165f821a8c8cc47195a92651476c92d7367fc59bd3c521b33827dd5f`（相对本地修复前基线只少末尾换行）。新文件：43696B、sha256 `a9ef8de600992ae7c90ef0885e894cd116f9c6046dcb5ac854360e264c4cf088`；远端确定性变换校验通过，仅 UUID 导入/编号表达式及注释＋一次末尾换行。同目录原子替换一次、未回滚、暂存已清理，属主 `1000:1001` 与权限 `0644` 保留。
- 备份：`/ql/data/yfn-new-private/backup-market-traffic-id-20261030T150437Z-2e917de8/market_traffic.py`，目录0700／文件0600，哈希与旧文件一致。第4步独立回读再次确认新哈希、语法、旧编号表达式0次、新表达式/uuid导入各1次，备份可读且权限正确。
- 任务 **118** 精确命令与每周一09:00（`0 9 * * 1`、Asia/Shanghai）保持，启用、单实例；发布前后历史实例 **6→6**、未结束 **0→0**。8个保护文件（市场流量入口/runtime、关键词/竞品/Top100/tunnel脚本、collector/tunnel私有配置）哈希前后一致。无任务派发、供应商调用、业务数据库写入、API重启、Git或浏览器操作。
- 过程失败如实保留：首次只读预检的 `sh -s` 输入被 stdin 探测截断，Python语法失败；分帧修正时遗漏常量导致本地 ReferenceError（未启动SSH）；真实实例表外键 `cron_id` 未识别后用01b补查；01b运行器/发布载荷读取器误把 `task.rows[0]` 当平层字段，修正后通过。均发生在发布前，03实际替换一次成功，04独立回读通过；未以模拟回执冒充真实验证。
- 命令文件：[01预检](../release/market-traffic-id-fix/01-preflight.txt)、[01b空闲](../release/market-traffic-id-fix/01b-idle.txt)、[02离线](../release/market-traffic-id-fix/02-offline.txt)、[03发布](../release/market-traffic-id-fix/03-publish.txt)、[04回读](../release/market-traffic-id-fix/04-postcheck.txt)。真实回执在会话 scratch `market-traffic-id-release/{01-preflight,01b-idle,02-offline,03-publish,04-postcheck}.json`，失败历史 `*-attempt1.*` 保留。**未验证**：下一次周一定时实际触发、多项目真实供应商采集；本次未为验证而收费重跑。前一轮关键词图片新版 API 仍未启用，本次发布不包含它。

## 本轮：监控可视化、产品图片与图标导航（本地源码完成，未部署/重启）

- 分工：Sonnet 前端、Ollama DeepSeek 后端，父代理确定契约、核对关键改动/日志并维护记录；前端链接规则一次新对话窄修。未操作 Git、浏览器、服务器、数据库、供应商、采集任务或私有配置；未安装依赖。
- Top100 排名变化：双栏涨跌横条图，各 Top10，共用线性比例；每项真实商品图＋ASIN＋旧→新名次＋涨跌值，新进/跌出单独标记。图片当前快照优先，缺失回退前日；空/坏图为 `-`。排名比较、完整性/日期/迟到响应守卫未改变，101 仅算术使用。
- 关键词监控：ASIN 旁 36px 商品图；已有排名行图片优先，否则 `ranks.productImages`，缺图/坏图为 `-`。`dates: []` 仍展示 ASIN 身份，不造日期列；后续新 URL 可显示，旧 API 缺字段兼容。后端增加一条批量只读 mart 查询：同项目＋站点竞品 → 同项目＋站点 Top100 → 同站点 Listing；每个配置 ASIN 一项，找不到为 null，无新表/权限/采集。前端与后端均接受有效 HTTP(S) 已存地址（修正了首版前端仅 HTTPS 的不一致），不生成或升级图片地址。
- 竞品：按可用面板宽度 ≥1000px 三列、≥680px 两列、更窄一列；图片 80px、增加卡片留白，数据与动作未变。
- 导航：使用已安装 Element Plus SVG 图标，完全替换字母缩写；总览单入口，运营含大盘/销售、评论独立售后，数据接口分组，设置 → MCP服务 → MCP密钥/运行与用量；国内库存排 FBA 前。完整顺序见模块地图，货件文案按用户原文「FBA货件运输失效」。路径/路由名不变，动态项目仍直属大盘，折叠和移动端共用图标链接。
- 实际检查：`node tests/run.mjs --only top100` **59/59**，`--only keyword` 最终 **23/23**，`--only competitor` **17/17**；`npm.cmd run build`（vue-tsc＋Vite）最终 exit 0（2748 模块，既有 chunk-size 警告）。Top100 首次运行只有本轮新增测试断言误匹配解释文案，修正断言后通过。后端与 checks Release `--no-restore` 构建均 0 警告 0 错误；`backend.tests --only keyword-monitoring` **45 项通过，网络/数据库连接 0**。未跑全套及已知有无关错误的 `typecheck:tests`；导航源码/文案/路由接线已核对，无独立导航自动测试或浏览器验收。
- 证据：会话 scratch `monitoring-ui/frontend/{before,logs}`、`monitoring-ui/frontend-fix1/{keyword.log,build.log}`、`monitoring-ui/backend/{*.before,build-backend.log,build-checks.log,checks-keyword-monitoring.log}`。父代理核对图片 SQL 实际视图列、重点前后差异及日志；未重复运行已通过检查。
- **待启用/未验证**：新版图片 SQL 未在真实数据库执行、未做真实图片加载/浏览器视觉与点击。未发布或重启 API，因此关键词数据库补图不能视作运行服务已生效；需下一步授权启用新版 API 后做只读接口核验。前端源码与构建产物已更新，但本轮未核实运行中的 Vite 是否提供新源码。功能/目录说明已同步 [模块地图](../板块模块地图.md)、[框架地图](../项目框架骨架地图.md) 与 [关键词接口](../keyword-monitoring.md)。下方历史部署状态不代表本轮增量已部署。

> 2026-10-30（+08）**竞品监控“立即采集”已部署完成，等用户点击；一处全任务核对差异未定**（父代理按批准逐步执行，DeepSeek 仅做窄修与文档；未做真实点击/供应商验证）。采集端只发布 `competitor_monitoring.py`（31355B，含 `--manual`）与 `yfn_competitor_monitoring.py`（1913B），备份 `/ql/data/yfn-new-private/backup-competitor-manual-20261030T045744Z/`（目录 700／文件 600）；运行配置、`collector.json`、`tunnel.json` 与其他脚本未变；部署机 venv 内离线检查 3 段 `PASS`（零供应商调用）。青龙 **124** = `yfn_new/yfn_competitor_monitoring.py --manual`、`@once`、已禁用、单实例、0 实例；任务合计 116 → 117，121/122/123 元数据逐项未变。API 5080 切到 `tmp/competitor-manual-release/deploy-20261030-125928/api`（12 个白名单文件）、**PID 1660**、health 200；`private/local-runtime.json` 只更新 `local-api`/`apiUpdatedAt`，Vite 10396 与隧道 2876 未重启。该 API 是长驻后台宿主（函数 Bash 后台任务 `9af516af-5853-452e-b38e-9cc33766f76d`）的前台子进程，**必须保持宿主运行**；不是 Windows 服务、无开机自启，宿主结束 API 即停（步骤 04 的 PID 4916 因此退出，04b/04c 以 1660 重建，`04-switch-api.json` 现记录 1660 并把 4916 标为 `newPidTransient`，原回执 `04-switch-api.history-20261030-131002.json` 保留）。只读核对：竞品 config/products、关键词 config 均 200，未知运行 404 `runNotFound`，空 `refresh` 400 `invalidBody`（未建请求行、未派发），Vite 代理 200；竞品配置摘要与请求/raw/core/用量计数基线到收尾一致，无派发、无供应商调用。**唯一未通过项**：`05-postcheck.json` `failures=["a task other than the new manual one changed"]`（顺序敏感的全任务摘要）；121/122/123 元数据与 124 零实例已另读确认，但差异成因（排序产物或真实变化）**无法证明、未定**——不得声称“最终所有任务未变”，也不得声称纯属排序假象；未追查、未改动任何任务。仍未验证：真实点击“立即采集”、真实供应商计费响应、09:10 自动触发、浏览器验收。契约与状态见 [竞品监控](../competitor-monitoring.md)，证据 scratch `competitor-deploy/01–05-*`。

> 2026-10-30（+08）**Top100 排名变化：真实数据只读校验 PASS，前端源码由 Vite 5174 直接提供**（父代理执行 scratch `top100-fix/livecheck.mjs` → `livecheck-result.txt`；未点击页面、未改后端/DB/采集端）。当日 `ts_9442e0447dea7ba670048abcb555c54a`（2026-10-30、complete、201 行）对比前一业务日 `ts_0ef09a3064564b7ee5336f10d2d78c5a`（2026-10-29、complete、201 行）：201 行全部可比较，上升 33／下降 40／不变 122／新增 6／未知 0，上升榜与跌落榜各 10 条；示例 `B0GGX3TBMQ` 78→54（⬆️24）、`B0DXKT39M4` 85→未在榜单（⬇️16）。全部只读 GET（options、当日列表/详情、前一日列表/详情），4 个 Top100 源文件经 Vite 5174 均 200；离线 `--only operations-top100` 56/56、`npm run build`（含 typecheck）exit 0，日志在 scratch `top100-fix/`。规则：昨日在 1..100 之外（含 >100）而今日进入 1..100 显示「新增」；涨跌按 `101 - 当前名` 计算，101 从不作为真实排名展示；范围/快照切换作废迟到响应等守卫保持。限制：浏览器视觉/真实点击未验收；`typecheck:tests` 既有报错在 Top100 之外，本轮未处理。摘要见 [监控交付摘要](../monitoring-top100-delivery.md)。

> 2026-10-30（+08）**Top100 排名变化（本地前端）已实现，未部署**（DeepSeek 子代理实施、父代理评审；仅前端源码，未改后端/数据库/采集端，未重启服务、未调用供应商、未用浏览器、无新依赖、无 Git 操作）。对比契约：以所选快照**自身业务日（Asia/Shanghai）的前一自然日**、同一 scope+类目节点+数据源+接口+rankKind 的**完整**快照为基准，publishedAt 最新者优先、并列按 snapshotId；仅用既有 `GET /api/operations/top100/snapshots`（忽略 UI 的列表筛选与页码，逐页翻完该日）与 `GET .../snapshots/{id}`，无新端点。判定：两个快照都必须 `completeness=complete` 且明细行数等于自身 `productCount`；只比较真实 `minorCategoryRank`（1..100 在榜，>100 视为榜外，null/非正整数为未知，绝不当作 101，也不用数组位置或大类排名），按 ASIN 唯一匹配；榜外/缺席只在算术上按 101，显示为「未进 / 未在榜单」。表格新增「变化」列（⬆️N / ⬇️N / 不变「-」/ 新增 / 待对比 / 未知，均带解释性提示，避免把「未比较」看成「不变」），父体折叠表头 colspan 与展开子体行保持，折叠代表行与子体行各自显示自身 ASIN 的变化；新增「上升排名（Top10）」「跌落榜（Top10）」两段（ASIN + 旧 → 新 + 增减，并显示两日日期与基准发布时间；按增幅/跌幅降序，并列按当前/旧排名与 ASIN 定序，各至多 10 条）。前一日整日缺失或读取失败显示「暂无昨日完整榜单/无法比较」（读取错误与“确实没有”区分）；当前快照不完整则不做比较；切换范围/快照立即清空并作废迟到响应，无定时轮询、无自动派发。改动：`frontend/src/views/operations/top100/{top100Compare.ts（新）,T100Movers.vue（新）,Top100Panel.vue,T100Table.vue}`、`src/i18n/{zh-CN,en}.operations.ts`、`tests/operations-top100-compare.test.ts`（新）、`tests/operations-top100-runtime.test.ts`；未改 `src/api/top100.ts` 与 `src/types/operations.ts`（既有契约够用）。验证：`node tests/run.mjs --only operations-top100` 56/56、`npm run typecheck`、`npm run build` 通过；`typecheck:tests` 仍为既有无关报错（competitor/keyword/listings/parent-integration/termParity），本模块两个测试文件 0 报错。日志见本次会话 scratch `top100-verify/`（项目外临时目录）。**未验证**：浏览器视觉与实际点击、真实数据下的对比结果（未调用 API）；竞品部署在父会话线程中仍待完成。

> 2026-10-30（+08）**竞品监控手动采集：本地端到端实现完成，未部署；同一轮完成关键词“无排名”只读取证**（本轮由 DeepSeek 子代理实施、父代理逐步评审；未远程执行、未调用供应商、未做 Git 操作）。代码：通用手动引擎 `backend/Modules/CollectionScheduler.MonitoringManual.cs` ＋ 竞品常量/薄封装 `CollectionScheduler.CompetitorMonitoring.cs` ＋ 共享有界收尾 `MonitoringManualRuns.cs`；关键词调度文件改为常量＋封装（公开方法名、命令/事件字面量、`NoInstanceIsAuthoritative` 与全部提示文案保持）。API：`POST /api/operations/competitor-monitoring/refresh`、`GET /api/operations/competitor-monitoring/runs/{requestId}`、config `lastRun` 增 `requestId/requestedAt`、通用 `/operations/runs` 对竞品返回 `useCompetitorEndpoint`。采集端：`competitor_monitoring.py --manual`（只领本项目+站点的待办、原子领取、不建定时工作、有界等锁、零启用目标零调用、写 `competitorMonitoring.complete`）、`yfn_competitor_monitoring.py` 转发 `--manual`；修复 `INTERRUPTED_RUN` 误伤 pending 手动请求。前端：`competitorMonitoring.ts` + 竞品面板“立即采集”＋中英文案。校验：后端 Release 0 警告 0 错误；`backend.tests --only competitor-monitoring` 20 项、`--only keyword-monitoring` 34 项；前端 `--only competitor-monitoring` 17/17、`--only keyword-monitoring` 16/16、`--only operations.test` 12/12、`vue-tsc --noEmit` 通过；本机无 Python，`check_competitor_monitoring.py` 新增离线断言**未执行**。关键词诊断（本地只读 GET，经 Vite 5174）：每日 09:00 运行成功（`km_5fcf42e57d0b4b9b9a449611feb56155`，completed，09:00:02–09:00:05 +08，窗口 10-26…10-30）；`laubbläser akku`/`akku laubbläser` 只有 sp/sbv 行（自然位 0），而 `gebläse akku`/`akku gebläse` 自然位各 6 行，源日期仅 10-26/27/28，故默认自然排名视图为空；原始响应是否本来缺自然位需只读取证（命令见 `tmp/keyword-competitor-manual-20261030/readonly-next-steps.txt`，未执行）。另确认共享用量读路径重复计数缺陷（`OperationsStore.UsageAsync` 的 `unnest(notes)` 与 `count(*)/sum()` 同层）；只报告未修改。**未执行**：采集脚本发布、手动青龙任务创建、API 切换/重启、真实派发/供应商调用、浏览器验收。契约与部署依赖见 [竞品监控](../competitor-monitoring.md)。
> 2026-10-30（+08）**当前状态：关键词监控“立即采集 + 真实日期列”已部署完成，等用户在页面点击刷新**（父代理逐步审批）。采集端只发布 `keyword_monitoring.py`（30453B，sha256 `ec93427a…97692bf`）与 `yfn_keyword_monitoring.py`（1897B，`034583ab…7ed9445`），替换前把旧文件备份到 `/ql/data/yfn-new-private/backup-keyword-usability-20261029T155059Z/`（目录 700、文件 600 root:root），部署后 644 root:root；`keyword_monitoring_runtime.json`、`collector.json`、`tunnel.json`、竞品与市场流量脚本均未动；venv 里只做导入检查与 `--help`（打印 `--manual` 后退出），没有执行采集。青龙只新增 **id 123** = `yfn_new/yfn_keyword_monitoring.py --manual`、`@once`、创建后立即禁用、单实例，实例数 0；每日任务 **121**（`0 9 * * *`、启用、单实例）与竞品 **122**（`10 9 * * *`）元数据前后逐项一致，其余 113 个任务未变（合计 116）。API 5080 当时无监听、无 dotnet 进程（`private/local-runtime.json` 里的 24868 只是历史记录，未当作运行中、也未杀），因此**重新启动**到 `tmp/keyword-usability-release/deploy-20261029-235747/api`（12 个白名单文件，`S:\private\tools\dotnet\dotnet.exe` + `--urls http://127.0.0.1:5080` + `--contentRoot S:\backend` + Development + 现有私有凭据），**新 PID 18692**，runtime 只更新 `local-api` PID 与 `apiUpdatedAt`。只读校验：health 200、options 里 `keywordMonitoring=implemented`、config 返回既有选择（启用、4 ASIN × 4 关键词、16 个已选组合、`schedule 0 9 * * *`）、ranks `dates: []`（当前无数据行）、`runs/<不存在>` → 404 `runNotFound`、`refresh {}` → 400 `invalidBody`、Vite 5174 代理同一 config 200（Vite 10396 未重启）。前后一致：关键词配置摘要不变、请求 0、未完成 0、raw 0、core 0、关键词用量 0（`ops.usage_ledger` 共 8 行属其他模块）。**未验证**：真实供应商业务响应、真实付费派发、浏览器视觉与实际点击、09:00 自动触发。功能已就绪，等用户自己在页面点击；本次未点击、未派发。证据 `tmp/keyword-usability-release/{01-preflight.json,02-publish.json,03-manual-task.json,04-start-api.json,04-postcheck.json}`。

> 2026-10-29（+08）**当前状态：竞品监控与关键词组合矩阵已部署启用（授权步骤 1–7，父代理逐步审批）**：0023/0024 已提交并核验（竞品四层对象+每日唯一运行索引；关键词 `enabled_pairs` jsonb、组合默认关闭、按既有列表回填；配置/采集/读取角色权限逐项实测，配置写入探针与 collector/raw/core/reader 探针均在回滚事务内，无残留行）。采集端发布三个竞品文件并在替换 `keyword_monitoring.py` 前备份（`/ql/data/yfn-new-private/backup-monitoring-20261029T142956Z/`），venv 内一次导入检查通过。青龙新增 **id 122** = `yfn_new/yfn_competitor_monitoring.py`、`10 9 * * *`、单实例、已启用；关键词任务 **121** `0 9 * * *` 与其余 113 任务未变，未派发任何运行。5080 由 **PID 21784 → 24868**（`tmp/monitoring-activation/deploy-20261029-223247/api`，同一 dotnet/`--contentRoot backend`/Development/现有私有凭据），Vite 5174（PID 10396）未重启仍服务当前源码。只读 HTTP 校验覆盖两模块 options、竞品 config/products（当日与历史日期、非法日期、未知范围、非法站点）、关键词 config（`enabledPairs`）与 ranks（未配置关键词/非法位置/倒置区间/未知范围），全部为预期状态码；Vite 返回 `/operations` 页面与两个面板/两个 API 客户端源文件。**未验证**：真实供应商业务响应、09:00/09:10 自动触发、浏览器视觉与点击。两套名单当前为空，业务数据与供应商调用 0。证据 `tmp/monitoring-activation/01–07-*`。

## 最新S1进展 · 2026-10-24 · 源88份完成标记取回，待受控导入

> 2026-10-29 20:03（+08）关键词监控已按用户“继续完整落地”授权部署启用：0022 在新库 yfn_data 提交成功，raw/core/mart 与配置权限就位；两份采集脚本与启用运行配置已发布，青龙任务 121（`yfn_new/yfn_keyword_monitoring.py`、`0 9 * * *`、Asia/Shanghai、单实例）启用，其他任务不变。空名单手动触发该任务一次，实例 8406 exit_code=0；这不等于已验证 09:00 自动触发或真实供应商结果。API 5080 已切 `tmp/keyword-monitoring/deploy-20261029-195737/api` PID21784，Vite5174与隧道未重启。经真实角色回滚验证配置/raw/core/账本写与mart读；HTTP 验证设置新增/去重/修改/清空、空矩阵读、共享运行/用量与前端组件200，测试列表已清空停用，未留测试排名。当前真实目标0、raw/core/运行/用量均0；用户在页面填写真实名单并启用后才开始采集。无供应商调用、浏览器、子代理或Git操作。过程与边界见 [keyword-monitoring.md](../keyword-monitoring.md)，证据 `tmp/keyword-monitoring/{migration-result.txt,publish-result.json,schedule-result.json,api-switch-result.json,storage-verification.txt,api-verification.json,empty-run-result.json}`。

> 2026-10-29（+08）**当前状态：Top100 表格前端细化已在 Vite 5174 源码中提供，父代理真实数据【非浏览器】验收通过**（证据 `tmp/top100-table-refinement/{06-parent-integration.result.json,06-parent-integration.first-result.json,05-http-verification.result.txt}`，只读、零供应商调用、未用浏览器）：用生产前端解析器/助手读取固定快照 `ts_0ef09a30…`——201 商品、124 组/35 可折叠、折叠 124 行、展开 201 商品行+35 表头行、ASIN 不丢不重、输入数组未被改动、子体销量已知 95/未知 106、200 个非空售价均为两位小数、198 个非空星级均为有效五星填充、父体日均估算格式正确；配置解析与名称规则通过；Vite 对 `/`、T100Table/T100SettingDialog/Top100Panel 均 200，确认服务的是当前源码。首次父验收仅因测试误引用 `config.projectName`（前端解析器有意不保留该字段）失败，已改为比对原始 API 的 `config.projectName` 后只重跑剩余的配置/Vite 检查（`previousChecksReused=true`，没有编造完整第二次全量通过）。**浏览器视觉/真实点击仍未验证，需用户授权；当前用户选择不使用浏览器。**测试范围：`--only top100` 36/36、`typecheck`、`build` 通过；`typecheck:tests` 仍有既有无关报错（`tests/parent-integration.ts`、`tests/termParity.test.ts`），未声称整套测试通过。以下旧条目为按时间顺序的历史，其中"后端完成、前端待做/仅源码"的表述已被本条取代。
> 2026-10-29（+08）Top100 表格前端细化已实现（**仅源码+离线测试；未做浏览器/视觉验收，未重启任何服务，未调用供应商**）：`T100Table.vue` 重写为紧凑表——按小类排名升序（空排名在后，并列按 position、ASIN；不改动接口数组），小类/大类排名拆为两列；同一有效 `parentAsin` 且同一非空 `minorCategoryRank` 的变体折叠为一行真实子体（带“N 个变体”按钮，`aria-expanded`，展开后为父体表头行+每个子体各一行，换商品列表即复位，不发请求）；仅排名相同而父体不同、或缺父体/缺排名的行不折叠。销量列：折叠/单体行=父体月销量（不跨子体累加；同族数值不一致或缺失显示“?”并给提示），展开的子体行=`childSales30d`（缺失为“-”，不回退父体）；日均(估)=对应销量÷30，保留1位小数、BigInt 精确，表头/单元格提示为估算而非实测。售价统一两位小数（十进制文本半入，0 显示 0.00，null 为“-”）；星级为 5 颗按实际值部分填充的金色星（无依赖）+数值。设置弹窗去掉名称输入，保存时 `label` 发送当前项目名 `projectName`；设置摘要/暂停/恢复/删除确认显示当前项目名；历史快照类目标签不动。`parseTop100Product` 解析三个新字段（缺省为 null，非法非空值抛错）。改动：`frontend/src/views/operations/top100/{T100Table.vue,T100SettingDialog.vue,Top100Panel.vue,top100Format.ts}`、`src/api/top100.ts`、`src/types/operations.ts`、`src/i18n/{zh-CN,en}.operations.ts`、`tests/operations-top100-table.test.ts`（新）、`tests/operations-top100-runtime.test.ts`；改前副本 `tmp/top100-table-refinement/frontend/`。验证：`node tests/run.mjs --only top100` 36/36 通过、`npm run typecheck` 与 `npm run build` 通过；`typecheck:tests` 的既有无关报错（parent-integration/termParity）未动。浏览器视觉/真实点击（窄屏横向滚动、星级/展开布局）尚未验证，需用户授权。
> 2026-10-29（+08）Top100 表格细化（**后端段完成并启用；前端细化仍待做，视觉未验收**）：迁移 `database/migrations/0021_top100_parent_sales.sql` 已在 yfn_data 应用（sha256 `ad518b36…c519b`）：`mart.top100_product` 保留原 21 列并追加 `parent_asin`/`parent_monthly_sales`/`child_sales_30d`（text），值取自已存原始证据 `raw.top100_category_product.product` 的 `parent`/`units`/`amzUnit`，仅 sellersprite:product_research 且 response_id+序号+ASIN 精确匹配；其他数据源/缺失/负数/非整数为 NULL；不写行、不回填、不改权限与 `core.schema_version`。API 每产品新增 `parentAsin`/`parentMonthlySales`（父体月销量）/`childSales30d`（子体近 30 日销量），均为整数文本或 null；配置 `label` 改为当前项目名（客户端 label 仍兼容但被忽略）。本地 5080 已切到 `tmp/top100-table-refinement/deploy-2026-10-29T033134917Z/api`（PID 18700，DLL sha256 `b2902627…53c3`），Vite/隧道/数据库/前端未动。实测：201 行快照 parentAsin 201、月销量 201、子体销量 95；`(parentAsin, minorCategoryRank)` 124 组/35 可折叠/29 个多父体排名；旧字段哈希未变；HTTP 11/11 只读检查通过。下一步（前端实施者）：Top100 表格按 parentAsin 折叠、展示销量列（按 30 天折算为估算值并标注）、名称列显示当前项目名，并做真实数据视觉验收；不得改后端/采集端。证据见 `tmp/top100-table-refinement/{03-db-apply-0021.result.txt,04-api-switch-receipt.json,04-old-field-baseline.json,05-http-verification.result.txt}`与 `tmp/top100-table-refinement/backend/`。
> 2026-10-29（+08）Top100 采集失败 `RAW_EVIDENCE_NOT_STORED` 已修复并上线，失败运行的**页1原始行已补齐**（子代理实施、父代理逐步验收；**未做真实重采、零供应商调用、零快照**）。
原因（已证明）：`collectors/top100.py` 的 `record_raw_products` 使用**带目标**的 `ON CONFLICT (response_id, ordinal) DO NOTHING`；推断仲裁索引需要目标列的 SELECT，而 `yfn_collector` 在 `raw.top100_category_product` 上**只有 INSERT**，于是响应先落库、该语句随后以 `SQLSTATE 42501` 失败，运行以 0 条原始行、0 快照、账本 `RAW_EVIDENCE_NOT_STORED`（quantity NULL／charge_state unknown）结束。
修复（单一改动）：改为**无目标** `ON CONFLICT DO NOTHING`（去重落到表自身主键 `(response_id, ordinal)`，幂等语义不变，**未扩大任何授权**），并补注释说明；`record_raw` 的无 RETURNING 行为未动。`collectors/check_top100.py` 新增 `check_raw_product_conflict_clause()` 回归（断言不带冲突目标、每 response 每页内序号一行、0020 主键为仲裁者），离线 `587 项`通过；把**部署版基线**换入同一套检查会精确失败于 `the raw product insert stays idempotent for a repeated (response_id, ordinal)`，证明回归有效。
上线（一次成功）：青龙按**精确命令**解析的两个 Top100 任务均为已结算实例（手动 119 exit_code=1 即本次失败、每日 120 exit_code=0）、无 running/queued、无待处理 Top100 运行；`SET LOCAL ROLE yfn_collector` 回滚证明（旧目标子句 `ERROR:  42501`、新子句 `INSERT 0 1`＋重复 `INSERT 0 0`、回滚后 0 行）；先备份 `top100-fix-backup/top100.py.44f9dce9…f8a9.bak`（600 root:root）再原子替换，`/ql/data/scripts/yfn_new/top100.py` 现为 `9d7ccb7e…5b5b`（87643B，`0:0` 644），`yfn_top100.py`（2f9dbd4c…bc6bc）／`top100_runtime.json`／`tunnel.py` 前后哈希一致，任务与排程未动，无需重启（Python 每次运行重新导入）。
恢复边界（重要）：该运行只采到**第 1 页 / 共 3 页**（items 100、total 201、pages 3），生产校验 `has_more=true` 拒绝生成完整快照——**未放宽任何完整性校验、未造快照**；经父代理决定只补“页1原始行”：用被复核的保留 SQL（338314B，sha256 `616e2358…45c0`，内含行锁与逐行 `(ordinal, asin, product::jsonb)` 保真校验、零 core 写入）向 `raw.top100_category_product` 写入 100 行并提交，校验 100 行／序号 0..99／100 个不同 ASIN／`core.top100_snapshot`=0／`core.top100_product`=0／响应、请求与账本整行指纹前后一致／请求仍 `failed`。过程如实记录两次尝试：第一次在预留阶段因步骤脚本缺 `-i` 中止（未触库），第二次为 `COMMIT_UNKNOWN`；只读核验判定 `NOT_APPLIED`（0 行、无遗留事务），随后以修正版 06b 执行并 `VERIFIED`。源响应 163447B/md5 `a3dfb2c0…4c97`、历史与账本未改，未创建请求、未入队、未调用供应商。
仍未验证／限制：该品类当日**没有完整 Top100**（缺页 2–3；完整结果需重新多页采集，未执行）；未来每日/手动运行能否端到端成功未验证（仅证明本权限缺陷已修）；此前那次调用的费用仍为 unknown；保留材料（`/ql/data/yfn-new-private/top100-fix-staging/run-06`、同目录 staging 与 `top100-fix-backup`）未清理。证据：`tmp/top100-raw-evidence-fix/`（03 离线检查、04 只读预检、05 发布、06/06b 原始行恢复、07 只读核验、本地回执 `.run-06*.jsonl`、基线与 diff 工具）。

> 2026-10-29（+08）Top100 部署已完成并启用（子代理实施、父代理逐步验收；**未做真实采集、未做浏览器视觉验收、未验证 09:00 实际触发**）。
数据库：`0020` 一次应用成功，8 个对象齐备，`core.schema_version` 仍为 3，`ops.refresh_request.business_date` 与含 `stopped` 的状态约束就位；逐项实测 `yfn_ops_app`（配置/运行 SELECT+INSERT+UPDATE、`refresh_request` 列级 UPDATE、不可读 `ops.service_credential.secret`）、`yfn_collector`（raw 仅 INSERT、core 快照与产品 SELECT+INSERT 无 UPDATE/DELETE、两序列 USAGE、无 mart 读权）、`yfn_reader`（仅 mart 两视图 SELECT、无 raw/core/secret 权限）全部符合预期；未写入任何业务行。
采集端：仅发布 `top100.py`（sha256 44f9dce9…f8a9，87120B）与 `yfn_top100.py`（2f9dbd4c…c35bc6bc，2206B）及相邻 `top100_runtime.json`（644/644/600，root:root）；`tunnel.py`、`collector.json`、`tunnel.json` 与目录内其他模块未改动。运行时开关在“零启用范围、零排队请求、零历史运行”校验通过后才由 false 改为 `execution_enabled=true` / `scope_confirmed=true`（为 false 期间即使被误触发也会在 `read_runtime()` 处拒绝，不触达数据库与供应商）。
青龙：只新建两个任务，均未运行——119 `yfn_new/yfn_top100.py --capability top100`（`@once`，禁用，单实例）、120 `yfn_new/yfn_top100.py --capability top100 --scheduled`（`0 9 * * *`，启用，单实例），两者实例列表均为 0，其余 111 个任务命令/排程/禁用状态未变。创建时名称因控制台编码损坏为 `YFN ????-Top100 ????`，已用 `\uXXXX` 逐码点核对并更正为“YFN 运营看板-Top100 手动刷新”与“YFN 运营看板-Top100 每日排行”。
本机配置：`Collection.Target.Capabilities.top100` 仅绑定手动任务 119 与精确命令（`SourceTasks: []`），其余四个能力与所有凭据相对 R1 轮换后的基线逐字节保留（本步未改动任何凭据；6130B，sha256 e28f8e9f…f91811）；本机 API 切换到净构建 `tmp/top100-activation/deploy-2026-10-28T160238186Z/api`（显式白名单 13 个文件，API DLL sha256 9108b6a4…9560），保留 Development、`http://127.0.0.1:5080`、`--contentRoot backend`，旧 PID 22256 → 新 PID 23924，`/api/health` 200；Vite 5174 与三条 SSH 隧道（15433/15701/15434）未换端口。
只读 HTTP 核验（经 Vite 代理，全部通过）：`/api/health`、`/api/modules`（仅鉴权/静态路由）、`/api/operations/options`（top100 `implemented`、`Asia/Shanghai`、项目 DE 存在）、Top100 config 200 且 `config=null`、快照默认窗口 `queryEcho.date == businessDate` 且为空、2 天窗口 echo 正确且为空、未知快照 404 `snapshotNotFound`、共享运行 `moduleKey=top100`（含 `state=stopped`）200 且为空、共享服务 options 三家供应商/6 条凭据且响应无 secret 字段、直连 5080 无请求头 401、Vite 的 `/`、`/shops`、`/src/main.ts`、`Top100Panel.vue` 均 200。
本机 API（`127.0.0.1:5080`）与 Vite（`127.0.0.1:5174`）都是既有的回环 local-preview 服务，不是对外生产托管，本次未开放任何公网访问。
未验证项（不得据此宣称成功）：真实采集与真实快照内容、浏览器视觉验收、每日 09:00 实际触发、Top100 配置的保存/暂停/恢复/删除、立即刷新与停止（当前无授权类目，未造数据、未消耗配额）。另：本轮曾把本机 `private/backend.local.json` 前若干行回显到会话（含 `yfn_ops_app`、`yfn_reader` 口令与 `LocalPreview.Key`）；经用户决定已轮换这三项（旧口令以 SCRAM 校验确认更换、旧预览键直连 5080 实测 401、新键经代理 200），未改动的凭据为 `yfn_admin` 与 `yfn_collector` 的数据库口令、Redis ACL 口令、青龙应用 `client_id`/`client_secret`、SSH 私钥与 known_hosts、已保存的供应商密钥与 ERP 账户；恢复材料与日志保留在 `private/top100-activation/recovery-2026-10-28T154054461Z`（受限 ACL），未删除。回执与命令文件见 `tmp/top100-activation/`。

> 2026-10-28 品类 Top100 第二轮定向纠正（**仍仅本地源码，未启用，未执行迁移，零供应商调用**）。本批改动（在上一批基础上）：`backend/Modules/Top100Reads.cs` 删去 `DISTINCT ON`，`QueryAsync` 改为返回**每一次运行的不可变快照**并按 `business_date DESC, published_at DESC, snapshot_id DESC` 排序（`LIMIT @take OFFSET @skip`，limit+1 判 `hasMore`），新增 `RunCategoryAsync` 读 `ops.top100_run` 的不可变类目，`ProductRow` 增 `SourceResponseId`、`SnapshotRow` 增 `RunCategoryNodeId`／`RunCategoryPath`；`Top100Queries.cs` 的 GET 配置新增只读 `schedule` 门禁并透出 `taskCommand`，快照详情保留稳定字段（`configId`／`categoryLabelAtCollection`／`categoryNodeId`／`categoryPath`／`products`）与 `rawResponseIds`，并**移除**了冗余且与 PascalCase 撞名的 `runCategoryNodeId`／`RunCategoryNodeId`、`runCategoryPath`／`RunCategoryPath`、`provenanceIntact` 和 `RunCategoryAsync` 查询，`StopRun` 只写协作式停止标记（**已移除**此前那版并非真正发布屏障的 `CheckPublishBarrierAsync`）；`CollectionScheduler.Top100.cs` 新增常量 `Top100ScheduledCommand`、`Top100ScheduleReadiness` 与 `ReadTop100ScheduleReadinessAsync`；`CollectionScheduler.cs` 的 `CronTask` 增 `Name`／`Schedule`／`TimeZone` 并填充。采集端 `collectors/top100.py`：`FetchedPage` 逐行携带 `(source_response_id, 页内 raw_product_index)` 贯穿抓取→合并→落库；`record_raw` 独立提交后 `currval` 取 id（无 RETURNING）；`record_attempt` 统一为 `succeeded/empty/failed/unknown/notSent` 五类，账本写失败置 `conn.usage_failure` 使回执记 `usageNotRecorded` 并如实失败；`validate_page` 接受 `page`／`accumulated`／`seen_asins` 上下文；`validate_snapshot` 上界改 `MAX_PRODUCTS`（不再要求字面 100）；`read_pending(conn, channel)` 按渠道过滤；`run_mode` 只在 `--scheduled` 为真时进定时模式；新增错误码 `RAW_EVIDENCE_NOT_STORED`／`CONFIGURATION_CHANGED`／`RUN_CATEGORY_MISMATCH`／`USAGE_NOT_RECORDED` 与 `config_mismatch` 调用前/发布前双重校验。`collectors/yfn_top100.py` 新增 `--scheduled`（`store_true`，默认关）。`collectors/check_top100.py` 重写到 366 项断言/25 组（0 网络 0 数据库）。`backend.tests/Top100Checks.cs` 增至 195 项。
> **两个本地任务定义（唯一区别是一个开关）**：手动派发 `yfn_new/yfn_top100.py --capability top100`（只消费 `channel='manual'` 待办，绝不创建定时工作）；每日 09:00 Asia/Shanghai 专用任务 `yfn_new/yfn_top100.py --capability top100 --scheduled`（先为**全部启用配置**建当日工作再处理所有渠道待办，`ON CONFLICT DO NOTHING` 幂等）。API 手动派发的映射命令不变。详见 `docs/DEVELOPMENT.md`。
> 启用前必须完成（本批均未做）：应用 0020（`yfn_admin`）、把 `top100.py`／`yfn_top100.py`／`check_top100.py` 发布到 `/ql/data/scripts/yfn_new`、创建上述**两个**青龙任务（均 `allow_multiple_instances=0`，不启动）并把 **API 映射 `Collection:Target:Capabilities:top100` 绑定到手动任务**（绝不绑到每日 `--scheduled` 命令；每日任务只按命令精确匹配被只读核对）、重启 API 到 `tmp/top100-backend-final/build`。校验：后端 Release 构建 0 警告 0 错误；`backend.tests` 离线 218 项通过；冒烟可执行 `tmp/top100-backend-final/smoke` 通过（exit 0）；`collectors/check_top100.py` 383 项通过；前端 `--only top100` 25/25、`--only operations` 51/51（全套被既有 `campaignScopeChips` 缺导出阻断，属前端并行范围）。仍未做：迁移、发布、重启、供应商调用、浏览器验收；**卖家精灵适配器仍无真实网络验证**；`RunCategoryAsync` 走默认读连接，未在真实 `yfn_ops_app` 权限下实测。交付说明与已知风险见 `tmp/top100-backend/delivery.md`。

> 2026-10-28 运营大盘局部展示调整（用户授权主代理直接修改）：关键词多选移至图表标题旁，取消右侧关键词列表；默认 ABA 周搜索量，新增 ABA 排名切换，图表及周度表同步使用既有 rank 字段，排名越小越热、纵轴反向，缺失值不补零。仅改前端及受影响说明，无后端/数据库/青龙改动或供应商请求。一次 vue-tsc --noEmit 通过；一次实际图表函数定点检查通过（默认搜索量、排名映射、缺失排名、有排名无搜索量、反向轴与提示值）。未浏览器视觉/点击验收、未跑全套测试、未发布或重启服务；现有 Vite 使用源码刷新即可，无需桌面包更新。
> 2026-10-28 12:47 (+08) 已按用户授权完成“完成但无图表”修复及恢复：父代理直接执行，无子代理。青龙market_traffic.py已发布卖家精灵毫秒日期/周六结束日解析修正；以raw id3重加工暴风机/DE最近5个完整周，在原collector权限单事务写入core/mart，原请求mtr_326b91fc3558475cb7a158b88fdd93e8源周纠正为2026-09-13至2026-10-17，notes由noUpstreamWeekPublished改为sourceWeeksPersisted，原开始/结束时间及完整用量账本不变。验收发现页面查询date>=text的真实500，已将backend/Modules/MarketTrafficReads.cs的oldest参数改DateOnly（仅一行）；构建0警告0错误，API5080已从credential-management构建切至tmp/operations-dashboard/failure-20261028/build-api-date，PID22704，保留当前配置/凭据。最终5174代理→5080→mart查询通过：1条关键词曲线、5周、complete，搜索量11058/12294/16303/21795/18207，最近周10/11–10/17。用户只需F5/重新进入页面，不需立即刷新。零新增供应商请求、零业务实例、零新用量；原始响应保留、其他项目站点不动。无浏览器视觉验收。证据tmp/operations-dashboard/failure-20261028/76–80及78-api-recovery-result.json。

> 2026-10-28 11:38“完成但无数据”已定位（父代理直接处理）：请求 `mtr_326b91fc3558475cb7a158b88fdd93e8`、raw id3、HTTP200、业务code=OK，实际data共246行；core/mart均0。根因是卖家精灵date为毫秒时间戳、label为yyyyMMdd周六报告结束日，旧代码仅接受ISO字符串并静默跳过全部行，误标noUpstreamWeekPublished。已本地修复：按真实毫秒值/日期标签一致性解析，并把周六结束日转周日开始日；格式错误明确报错，不再假成功空结果。单批只读实测已存raw解析246行、选出5个完整周，通过；周结束09-19/09-26/10-03/10-10/10-17，搜索量11058/12294/16303/21795/18207。证据73-completed-empty-evidence、74-source-weeks、75-date-check；零供应商调用、零数据库写入、生产文件未改。可用现存raw补入本范围数据，无需重新抓取/扣额度，但该修正发布与数据重加工尚待用户授权；不改其他项目/站点或历史用量。

> 2026-10-28 11:14 卖家精灵响应错误（父代理直接处理，子代理已按用户要求停止）：请求 `mtr_7f43b021d25d422abb0e1a8a4dc97d8f`、暴风机/DE。只读证据：raw.response_id=2、HTTP 400、payload=NULL、AMBIGUOUS_RESPONSE；用量1条、quantity=NULL/charge_state=unknown，不能断言未扣费。上次数据库写入修复已生效，本次供应商拒绝正文被旧send()的HTTPError分支丢弃，具体400原因与周数据均无法从已有记录恢复。对照仓库已存官方SellerSprite客户端，确认本地发送仅Accept:application/json且不解SSE，与官方application/json,text/event-stream不一致；这属于已证协议缺口，不能证明是400唯一原因。本地已修改collectors/market_traffic.py：卖家精灵Accept与JSON/SSE解码；HTTP错误体脱敏后保存；MCP/业务错误不再当作成功空数据，已发送后的解析错误记failed/unknown而非notSent。新增check_market_traffic_transport.py，单批离线测试通过（容器Python内存执行，网络审计钩子禁止连接，无数据库/供应商调用/业务实例/远程文件）。本次传输修正已在用户“更新”授权后由父代理直接发布：只原子替换新服务器青龙market_traffic.py，目标基线严格匹配旧修复＋已启用0019值匹配变动，文件内容/语法/属主权限核对通过，任务定义未变；无供应商调用、无实例启动、无迁移或API重启。证据72-transport-publish.*。未改失败历史，真实HTTP400是否完全解决仍待用户下一次操作验证，不声称采集成功。另一个密钥管理0019批次已在本轮读取的最新交接中标为启用，本轮保留其源码。证据tmp/operations-dashboard/failure-20261028/70-response-evidence.*及71-transport-check.*。

> 2026-10-28 密钥管理批次已获用户授权并启用：0019 迁移提交成功，6 条既有凭证保留（active 4、disabled 2、removed 0），API secret 列 SELECT 仍为 false。仅原子替换青龙 market_traffic.py，候选严格等于刚上线采集修复＋本次三处密钥值匹配变动，语法通过、属主权限与任务 118 配置不变。仅切换本机 API 5080：PID 14692→24876，运行 S:\tmp\credential-management\build-api，沿用 S:\backend 内容根与现有配置；健康、共享服务 options、运营 options、Vite 5174 代理均 200，前后端所读凭证均 6 条且不含 secret 字段。OPTIONS 只读核对 PATCH/DELETE 与 POST /disable 路由已注册（405 的 Allow），Vite 实际服务 OperationsView 已无 OpSetupChecklist。未操作任何真实密钥、未启动任务或调用供应商、未浏览器验证，修改/删除真实写入效果尚未实操。证据：tmp/operations-dashboard/credential-management/70–74（命令说明、迁移与发布日志、73-switch.log、74-confirm.json）。

> 2026-10-28 首次真人采集失败（手动刷新 10:38:10 +08，暴风机 / DE，sellersprite）：已定位为**采集端源码缺陷**，**已修复并部署**（本轮授权；用户自行重试验证待完成）。事实：请求 `mtr_967031a62aae4e97afd287e3c676db29`（manual，sellersprite:aba_research_trend，10:38:10 提交、10:38:11 结束、`marketTrafficNotVerified`、`instance_id` 为空、无法解析源周）；青龙任务 118 实例 **6159** 于 02:38:10Z 启动、02:38:11Z 结束、**退出码 1**；该实例日志仅 4 行：`## Starting...`、`run builtin code error: No module named 'requests'`（青龙自带引导代码告警，与本脚本无关，脚本用 urllib 且自带 venv）、`{"status": "failed", "error": "InFailedSqlTransaction"}`、`## Failed ❌(exit code 1)`。根因（已用回滚事务实证）：`record_raw` 用 `INSERT … RETURNING response_id` 写 `raw.market_traffic_response`，而 `yfn_collector` 对该表只有 INSERT、没有 SELECT，PostgreSQL 对 RETURNING 列要求 SELECT，故报 **42501 insufficient_privilege**（P1=error:42501）；随后异常处理又在**已中止的事务**上写用量行，抛 psycopg `InFailedSqlTransaction` 掩盖真实错误，整批回滚 → 无 raw、无 ledger、无完成回执。`instance_id` 为空是因为提交时该任务历史实例为 0、且新实例当时尚未出现在列表中，核对因此走到“定时实例回退”分支，才会显示“最近定时实例无本请求完成记录”的通用文案（真实原因 exit code 1 被替换，属次要报告缺陷）。**用量判断**：供应商 HTTP 请求确已发出（`send()` 在 `record_raw` 之前执行，实例仅存活 1 秒且非超时），卖家精灵按“每 HTTP 请求 1 次配额（含空结果）”计费，故**很可能已消耗 1 次配额**；但因事务回滚无 raw/ledger 记录，**是否计费无法本地证明**，不能以“无 ledger 行”断言未计费。本地修复（`collectors/market_traffic.py`）：`record_raw` 去掉 RETURNING，改用 `SELECT currval(pg_get_serial_sequence('raw.market_traffic_response','response_id'))`（只需已有序列 USAGE，**无新授权、无迁移**）；`sanitized_code` 追加 SQLSTATE（`类名:42501`）以便诊断；异常分支先 `conn.rollback()` 再写失败用量行，避免再次被掩盖。新增一个窄回归检查 `check_record_raw_without_select`（离线 mock，无网络/无数据库），已在青龙 venv 的临时目录内单独运行并通过（当时部署目录尚未改动）。**已部署（用户重试仍待完成）**：只替换了 `/ql/data/scripts/yfn_new/market_traffic.py` 一个文件——发布候选为“已部署版本＋三项修复”，`sha256 e3dda12ffe24ae404cf4897faced4bb5ea8c616c961e603f99894b4f1785410d`、40299 字节，属主/权限保留 `1000:1001 644`，同目录暂存文件一次性 `mv -f` 原子替换（目录条目 41→41、无残留暂存文件），`compile(source, path, exec)` 通过、三处修复代码点各命中 1 次、可执行 SQL 中已无 `RETURNING response_id`、未含未启用的 0019 签名；入口 `yfn_market_traffic.py`（`737ca990…`）与 `market_traffic_runtime.json` 未改，任务 118 行仍为 `yfn_new/yfn_market_traffic.py --capability marketTraffic | 0 9 * * 1 | 单实例=0 | status=1`，实例仍只有 6159（已结束），发布期间任务保持空闲、未启动任何实例、无供应商调用；未重启 API、无迁移、无权限变更、未改密钥、未改动 0019 批次（仍为“本地实现，尚未启用”）。修复与已部署 schema 0018 兼容（不引用 `service_credential.removed_at`）。下一步由用户自行点「立即刷新」做端到端验证（会再消耗 1 次配额）；本轮**未**取得任何采集成功证据，失败历史行 `mtr_967031a…` 保持原样不重写。证据：`tmp/operations-dashboard/failure-20261028/`（61–65 各步含 secret-free `.txt` 与脱敏 `.log/.json`）。

> 本次密钥管理与市场大盘精简（本地实现，尚未启用新版 API）：用户授权主代理直接修改，仅此两项。服务密钥增加修改与删除，旧值不回显；删除清空 secret、隐藏该行，保留历史身份，停用仍独立保留。新增迁移 0019（removed_at、允许删除后 NULL secret、只授予 removed_at 的 SELECT），采集失效回写比较实际尝试值，避免替换后的新值被旧请求标失效。市场大盘已移除重复的“此范围尚未就绪”与四项清单，顶部范围设置及刷新门禁不变。验证：前端类型检查通过，后端编译 0 警告 0 错误，该模块离线测试 9/9；日志 tmp/credential-management/。未执行迁移、未切换 API、未发布采集端、未接供应商/触发任务、未浏览器或真实数据库验证。需授权后同批启用迁移/API/采集端；现有 Vite 会读取新前端，但修改/删除不能视为已在旧 API 可用。

> 2026-10-27 修复“共享服务密钥保存必然失败”并已上线：原因是保存前用 `SELECT … WHERE provider_id AND secret` 预检重复，而 API 角色对 `secret` 列没有 SELECT（WHERE 引用列同样要权限）；改为数据库唯一约束 `ux_service_credential_provider_secret (provider_id, secret)`（迁移 `0018`，0017 未改）+ 一次原子插入按约束名映射 409（`duplicateSecret` 对 disabled/invalid 同值同样生效；`priorityConflict` 仍由 `ux_ops_service_credential_priority` 单独判定），未加任何权限、未用采集/管理员凭据、未加指纹列。验证：同一事务＋保存点＋强制回滚、以 `yfn_ops_app` 权限执行六项检查全部符合（首次插入成功／同源同值被重复约束拒绝／另一数据源独立／同优先级不同值被优先级约束拒绝／停用后重插仍被拒／直接读 secret 仍被拒），回滚后表与映射表均 0 行、无合成残留；后端编译 0 警告 0 错误、仅重启本机 API（PID 14692，`shared-services/build-api-2`，健康 200），切换后 `/api/shared-services/options` 与 `/api/operations/options` 均 200、密钥环仍为空、响应无 `secret`。未接供应商、未跑任务 118、未采集；凭据与 Vite 未动。证据 `tmp/operations-dashboard/activation/45*–48*`。限制：保存为 SQL 级验证（真实密钥仍由用户录入后自行验证），西柚 MCP 契约与 Google 数据源阻塞不变。

> 2026-10-27 共享 MCP 服务与中心区已启用，等待用户录入密钥并做首次真实采集：全局密钥（`ops.service_credential`，每数据源一条有序环，新增/停用不需要项目或站点；`yfn_ops_app` 只能写密钥、不能读；同源仅在确认失效时切换并把该密钥标记 `invalid` 对全部使用方生效）与项目/站点业务隔离（关键词、主数据源、周数据、刷新、运行、用量仍严格按 `projectId + siteCode`）现在同时成立；运行与用量在中心区（`/api/shared-services/runs|usage`，按数据源/接口/来源模块/项目/站点/状态/渠道过滤，事实粒度、原生单位分列、未知数量不入合计、已删除项目/停用站点历史可读），运营大盘只保留当前刷新的进度/错误与跳转。启用事实：迁移 `0017` 已应用（回填 0 行因原本无按范围密钥，旧表保留并对 API 角色只读，`core.schema_version` 仍 3）；采集端两文件已发布（属主/权限保留、目录仍 41 文件、入口未变、通过字节编译、未启动任何实例）；仅重启本机 API 5080 到 `tmp/operations-dashboard/shared-services/build-api`（PID 25184，health 200），Vite 5174 未重启；只读核对 `/api/shared-services/options`、范围读取（`credentials: null`、`activeCredentials: 0`、`dispatchBlock: noKeywords`）、`runs`（0 条）、`usage`（0 行，区间 2026-10-15…2026-10-28 已跨日）均 200，旧四路由 404/405，Vite 四个路由与代理均 200；本次启用**未**调用任何数据源、未运行青龙任务、未做业务采集。用户入口：`/operations`、`/mcp-services/credentials`（服务密钥）、`/mcp-services/activity`（运行与用量），均在 `http://127.0.0.1:5174`。已知阻塞不变：西柚 MCP 契约未取得、Google 无合规数据源；卖家精灵/Sorftime 解析与新增 SQL 过滤路径待首次真实采集与首个真实密钥验证。证据：`tmp/operations-dashboard/activation/40–44*`。契约与启用记录见 [operations-shared-services.md](../operations-shared-services.md)。

> 2026-10-27 运营大盘纠偏前端交付与边界：本地源码，未部署、未做视觉验收。新路由 `mcp-credentials`（`/mcp-services/credentials`）与 `mcp-activity`（`/mcp-services/activity/:tab?`），导航「MCP 服务」组位于「运营」之后；前端只调用 `/api/shared-services/*` 与保留的 `/api/operations/*`，不再调用已移除的两个密钥接口、`GET /api/operations/runs` 与 `GET /api/operations/usage`，因此必须与 0017 迁移、新 API、采集脚本在同一次交接中启用（顺序：迁移 → API → 采集 → 前端构建发布）；在此之前若只发布前端，新页面会显示接口不可用原因。运营大盘在有进行中的运行时每 15 秒仅在页面可见时重读范围接口。密钥只在表单提交时出现在请求体中。阻塞不变：西柚 MCP 契约未确认、Google 无合规数据源。证据：`tmp/operations-dashboard/shared-services/10-frontend-build.log`、`tmp/operations-dashboard/shared-services/11-frontend-binding-check.log` 与 [SHARED_SERVICES_DESIGN.md](../frontend-design/operations-dashboard/SHARED_SERVICES_DESIGN.md) §13。
> 2026-10-27 运营大盘纠偏实现完成，**等待与前端同批启用**：①全局 MCP 服务密钥：新表 `ops.service_credential`＋映射表 `ops.service_credential_legacy_link`，迁移 `0017`（确定性回填、同值合并保留身份、状态冲突即中止不改、旧表只读、撤销 API 角色写入、`core.schema_version` 与 `yfn_reader` 不动）；②中心区：`/api/shared-services/{options,credentials,runs,usage}`，运行与用量按 provider/interface/module/project/site/state/channel 过滤，`hasMore` 由多取一行得出，用量保持事实粒度（周期+项目+站点+模块+数据源+接口+单位+计费状态），null 数量表示未知、不合计异单位；③运营看板：删除两个按范围密钥路由与两个按项目限定的运行/用量读，范围 DTO 改为 `credentials` 计数与 `readiness.activeCredentials`，范围读取自行核对未结束运行；④采集端：读全局密钥环，确认凭证失效时标记 `invalid` 并只在同数据源内切换到下一个密钥。验证：后端编译 0 警告 0 错误（`tmp/operations-dashboard/shared-services/01-build.log`）；离线检查用青龙 venv 跑一次通过 13 项（步骤 `tmp/operations-dashboard/activation/30-check-upload`、`31-offline-check`）。**启用顺序**（尚未执行）：应用 0017 → 发布后端并只重启本机 API → 与前端同批发布 `collectors/market_traffic.py`（运行中的采集端仍读旧表）→ 验证 `/api/shared-services/options`、范围 `credentials`、`runs|usage` 200；全程不调用数据源、不做业务采集。契约见 [operations-shared-services.md](../operations-shared-services.md)。

> 2026-10-27 运营看板已启用（本机＋新服务器；功能已可访问，等待用户自行配置与首次测试）：数据库 `0016` 迁移已应用（`ops` 6 张表＋raw/core/mart 四个对象＋只读视图，`core.schema_version`=3 未变），`yfn_ops_app` 已授予 LOGIN 与 `CONNECT`（本部署从 PUBLIC 收回 CONNECT，故显式授权；迁移文件已同步），密钥列仍然只写不可读，`yfn_reader` 未提权；`ConnectionStrings:OperationsConfig` 仅新增该键，其余连接/缓存/预览/采集配置逐字节保留。采集端四个文件已发布到 `/ql/data/scripts/yfn_new`（`market_traffic.py`、`yfn_market_traffic.py`、`check_market_traffic.py`、`market_traffic_runtime.json`；SHA-256 本地与远端一致），离线合成检查在青龙 venv 中执行一次并通过，未连库未连供应商；青龙任务 id 118（`yfn_new/yfn_market_traffic.py --capability marketTraffic`，`0 9 * * 1`，单实例，未运行），既有 113/114/115 未变，映射已绑定。本机 5080 切换到最终构建（health 200、`/api/operations/options` 200、`/api/collection/status` 200），Vite 5174 未重启且 `/operations` 路由与本机代理读取均 200。仍未做：项目/关键词/供应商密钥由用户创建、首次真实采集未执行、未调用任何供应商接口、无视觉验收；西柚 MCP 契约与 Google 数据源仍阻塞，卖家精灵/Sorftime 适配器待首次真实采集核对。每步本地记录与脱敏日志：`tmp/operations-dashboard/activation/`；契约见 [operations-dashboard.md](../operations-dashboard.md) 第 10 节。
> 2026-10-27 运营大盘前端交付与边界：本地源码，未部署、未做视觉验收。入口为导航「运营 / 运营大盘」（路由 `operations`），导航项目子列表与顶部项目标签共用 `stores/operationsProjects.ts`；页面只读本地 `/api/operations`，唯一派发为确认后的「立即刷新」（仅当前项目+站点+市场流量）。进行中运行每 15 秒仅在页面可见时重读运行记录；超时/网络错误显示「结果未知」并重读，不自动重发。密钥只在表单提交时出现在请求体中，页面只显示掩码。依赖后端启用（0016 迁移、`yfn_ops_app` 连接、青龙任务）；在此之前所有接口 503，页面显示原因。阻塞仍为 B1–B4。证据：`tmp/operations-dashboard/03-frontend-build.log`、`04-frontend-binding-check.log` 与 [frontend-design/operations-dashboard/DESIGN.md](../frontend-design/operations-dashboard/DESIGN.md) 第 15 节。
> 2026-10-27 运营大盘（Operations Dashboard）本轮交付与边界：范围＝本地源码（数据库迁移、后端模块、青龙入口），未启用、未部署。后端 `/api/operations` 提供 options／项目 CRUD／scope 读取／关键词增删／主数据源／只写密钥／市场流量查询／运行记录／手工刷新派发／用量汇总；读写连接分离（`ConnectionStrings:OperationsConfig` 属 `yfn_ops_app`，密钥列无 SELECT；`yfn_reader` 未提权），配置或连接缺失时全部接口 503 带原因。运行状态唯一来源 `ops.refresh_request`（每范围每模块部分唯一索引），完成态只由调度器实例终态＋唯一匹配 `marketTraffic.complete` 记录证明，未结束行在读接口核对，无常驻定时器。采集侧一个关键词一次请求，仅在确认凭证失效时切换同一数据源的下一个密钥，超时/网络/5xx 不切换；完整响应先写 raw 再转 core，缺失周保留为空、真实 0 保留为 0，历史周不删除。启用前置：应用 0016 迁移、为 `yfn_ops_app` 配置 LOGIN＋密码、写入 `ConnectionStrings:OperationsConfig`、创建命令为 `yfn_new/yfn_market_traffic.py --capability marketTraffic` 的青龙任务（单实例、`0 9 * * 1`、运行时区 Asia/Shanghai）、在私有配置补 `Collection:Target:Capabilities:marketTraffic`，最后在 `collectors/` 执行一次 `python check_market_traffic.py`（本机无 Python，未执行）。仍阻塞：西柚 MCP 输入/输出契约（B1，选择即 `adapterUnconfirmed` 且无计费调用）、Google 合规数据源（B2）、API 配置角色（B3）、文档化适配器未经实网验证（B4）。证据：`tmp/operations-dashboard/01-backend-build.log` 与 [operations-dashboard.md](../operations-dashboard.md)。

> 2026-10-27 MCP浏览新增首项“汇总”（本地实现；父代理已核对源码接线及现有验证日志，必要验收通过，未重复运行测试）：默认仍为西柚，汇总跨三家应用分类与文本筛选，完整逐接口比较用途、请求/响应字段及原始计费规则和来源；字段列表保留重复路径、未说明值及示例证据，缺口/来源可在行内展开，REST 不补作 MCP。无筛选142条；“关键词”70条（31/16/23），“keyword”68条（27/19/22）；keywords-traffic 分类及其 keyword 组合均48条（22/15/11）。一次实际生产筛选函数定点检查通过，一次 npm.cmd run build 通过（2621模块；大包及插件耗时提示），日志 tmp/mcp-summary/{check.log,frontend-build.log}。未浏览器视觉/键盘/点击验收、未联网调用、未部署/重启、未操作Git；目录JSON、原始证据及后端均未改。


> 2026-10-27 MCP浏览供应商页签与官方计费资料已完成本地修改：按本轮最新授权由继承主会话 GPT 的 fresh 子代理实施，父代理只做需求、调度和验收。页签为西柚/卖家精灵/Sorftime，共142条（56/45/41），每条介绍显示调用消耗和官方来源；西柚保留变量 Credit 规则，卖家精灵每 HTTP 请求计1次配额，Sorftime 采用用户确认的 softime 官方摘录并注明未独立在线复核。第三方包装/无官方依据字段移出当前目录，REST 与 MCP 保持分离。子代理一次目录定点检查 PASS（计费142/142），一次前端构建通过（2618模块）；父代理核对源码、目录样本和既有日志，未重复运行测试。证据：tmp/mcp-provider-docs/{catalog-check.log,frontend-build.log}，范围详见 docs/mcp-catalog.md。仅本地源码/构建产物，未浏览器视觉或点击验收，未调用 tools/list、tools/call 或收费业务接口，未部署/重启服务/提交推送；后端、采集、数据库与原始 softime 文件未改。

> **当前状态（唯一权威，2026-10-27）**：四类潜在暴露凭据已全部撤销——本地预览密钥、Redis ACL 口令、PostgreSQL `yfn_reader` 口令、青龙应用凭据（应用 id=2 就地重置，id/client_id/8 项 scopes 与任务排程均未变，仅 client_secret 更换且 tokens 清空；旧 pair 对 `/open/auth/token` 实测 code400、重置前签发的应用 token 对 `/open/crons` 实测 401、新 pair code200 且新 token 200）。管理员侧为该实例既有面板会话复用（只读打开 `/ql/data/db/keyv.sqlite` 的 `keyv:authInfo`，仅在容器内经回环使用），未创建或伪造管理员 token；应用 token 仅为验证需要真实铸造。当前 5080=**PID 2456**（同一 dotnet + `tmp/mcp-redis-218/build/Yfn.Workbench.Api.dll` + `--urls http://127.0.0.1:5080` + `--contentRoot backend`），`/api/health`=200、`GET /api/collection/status`=200（capabilities 3 项，仅 activeRun 业务闸，无认证/连通性阻断）；Redis 读缓存仍为已启用状态（隧道 15434=19572 未变）。**旧整文件回滚已被永久封禁**：`private/credential-rotation-state.json` 的 rotationStarted=true 使 `222-activation.cjs rollback` 抛 ROLLBACK_BLOCKED_CREDENTIAL_ROTATION，禁止执行；恢复只能基于当前凭据重建，历史私有备份仅作隔离保留、不得用于恢复。阶段证据：tmp/redis-credential-remediation/{312-stage-receipt.json,336-pg-stage-receipt.json,342-pg-auth-reconcile.json,348-qinglong-app-reset-receipt.json} 与 tmp/mcp-redis-218/{330,337,338,341,347,348}-*。已知限制：Redis 本地 SSH 隧道不由服务托管，机器或进程重启后需手动 `node tmp/mcp-redis-218/218-redis-tunnel.cjs start`（隧道缺失时缓存自动回退数据库，无自动启动）。
> 【历史·已被取代】2026-10-27 凭据轮换第二阶段完成（4类中3类已撤销，仅青龙应用凭据待办）：本条取代下方第一阶段记录中的 ⑤ PostgreSQL 待办项。按 305 arm(postgresReaderPassword) → 336 apply(staged-reconciled) 执行一次成功，全部步骤 ok。① 服务器账户：`ALTER ROLE yfn_reader WITH PASSWORD`（管理客户端 yfn_admin，语句走管道、会话级抑制 log_statement/log_min_error_statement/log_min_duration_statement/log_duration），返回 state=password_changed、alter_applied=true、new_auth_current_user_is_role=true、new_auth_mart_select=ok、role_flags_unchanged=true、privileges_unchanged=true（mart.reporting_sales_daily SELECT=t 与 raw.api_072_salesanalysis_page INSERT=f 前后一致）；未建角色、未改授权、admin/collector 未动、容器未重启。② 两份载体同步：private/backend.local.json（仅 ConnectionStrings.Workbench 的 password 段）与 private/postgres.local.json（reader_password），内存复核 bothEqual=true，且 LocalPreview.Key 与 Cache.Redis.Connection 逐字节保留。③ 服务：先按创建时间复核并停止原 5080 进程 26396，只关闭 usename=yfn_reader 且 datname=yfn_data 的会话（before=0、attempted=0、true=0、false=0、after=0），再以同一 dotnet + tmp/mcp-redis-218/build/Yfn.Workbench.Api.dll + --urls http://127.0.0.1:5080 + --contentRoot backend 启动一次，新 PID=20348；`GET /api/health`=200，`GET /api/shops`=200（9148 字节，mart.shops 真实读取，非总览缓存）。④ 旧口令已实测拒绝：338 以退役值做一次 TCP 登录得 28P01（exit0/result=ok/[done]），时间为 2026-10-27T07:34Z 附近；该值此前在 07:28:43Z 仍可登录、暂存新值在 07:31:02Z 被拒绝，三次测量均为当时观测，不是历史推断。⑤ 暂存值已在上游全部验证通过后释放（private/rotate-330-pg.secret 不存在），旋转标记仍为 rotationStarted=true（families 含 postgresReaderPassword），旧整文件回滚继续被禁止，私有历史备份未动。⑥ 未改动：Vite 5174=7724、隧道 15433/15701、PostgreSQL/Redis/青龙容器、采集与排程、admin/collector。证据 tmp/redis-credential-remediation/{336-pg-stage-receipt.json,342-pg-auth-reconcile.json,339-postgres-carrier-acl.json,341-stdin-framing-check.cjs} 与 tmp/mcp-redis-218/{330,337,338,341}-*（含 attempt1 保留件）。
> 【历史·已被取代】2026-10-27 凭据轮换第一阶段完成（4类中2类已撤销，2类待办）：用户批准后按 305 arm → 225 → 312 → 226 → 227 → 314 顺序一次执行完毕，全部步骤 result=ok。① `LocalPreview.Key` 已更换并重启验证：旧密钥401、新密钥200、经Vite代理200；② Redis ACL 口令已换：225 在同 inode 内写入第二个口令（inode/mode/owner 不变、ACL LOAD=ok、新口令 PONG、容器 healthy），226 只保留新口令（acl_password_count_after=1、旧口令显式 WRONGPASS 拒绝、acl_load=ok、healthy），227 CLIENT KILL 后 old_client_ids_remaining=0（当时无其它既有连接，client_kill=0、keys_cleared=false），314 用 OverviewResultCache.KeyFor 的规范键确认 API 已重连缓存：请求前该键不存在、一次真实请求后键存在、内容与响应体逐字节一致、PTTL 59975ms。③ 本地两份载体同步：private/backend.local.json（LocalPreview.Key、Cache.Redis.Connection）与 private/redis.local.json（connection 段），内存复核一致。现 ownership：5080=26396（dotnet，tmp/mcp-redis-218/build，contentRoot backend）、5174=7724（node，frontend/node_modules/vite/bin/vite.js）；隧道 15434=19572、15433/15701=2876 未动；PostgreSQL/青龙容器、采集与排程未动。④ 回滚已被禁止：private/credential-rotation-state.json（rotationStarted=true，families=localPreviewKey/redisAclPassword）使 222-activation.cjs rollback 抛 ROLLBACK_BLOCKED_CREDENTIAL_ROTATION；旧备份只作隔离历史保留，不得用于恢复；恢复必须基于当前凭据重建。新凭据只在进程内生成/写入（服务器 openssl rand、本机 crypto），未出现在命令参数、日志或对话中；未删除任何历史、备份或日志。⑤ 仍待办（仍属潜在暴露、需各自单独确认）：PostgreSQL yfn_reader 口令、青龙应用凭据。证据 tmp/redis-credential-remediation/{305 status,311-combined-stage.txt,312-stage-receipt.json,314-cache-after-kill.json} 与 tmp/mcp-redis-218/{223,225,226,227}-*。
> 2026-10-27 总览读缓存已在本机运行API启用（live enabled）：第1次激活尝试在 `NEW_API_NOT_OWNED` 处失败（PowerShell 重定向输出按控制台代码页编码，中文路径比对失真），既有回滚完整恢复旧构建；把 `psJson` 强制为 UTF-8 后同协议重试一次成功。现在 5080 = PID 23364（启动 2026-10-27T09:58:20，绝对路径 `tmp/mcp-redis-218/build/Yfn.Workbench.Api.dll`，contentRoot `backend`），`GET /api/health`=200；`private/backend.local.json` 增加受限 `Cache.Redis { Enabled=true, Connection=127.0.0.1:15434 }`（5527字节，ConnectionStrings/LocalPreview/Collection 全部保留，ACL 仅 SYSTEM/Administrators/当前用户）；本会话常驻隧道 PID 19572（ssh，精确 `-L 127.0.0.1:15434:127.0.0.1:6379`，启动 09:57:58，`private/redis-tunnel.json` 600）。在线证据：同一已完成单日+站点请求两次，两次均 HTTP200、payload 逐字节一致(68871字节)、partial 元数据保持不变(completeness=partial,sales=partial,FBA/国内仓=available,warnings=1)、`GET` 值等于响应体、PTTL 59952→58323 递减（不续期）。Vite5174(23588)、PG/青龙隧道15433/15701(2876) 与服务器服务未动。限制：隧道无服务托管，机器或进程重启后需 `node tmp/mcp-redis-218/218-redis-tunnel.cjs start`；隧道不在时缓存自动回退数据库。回滚（**现已阻断**：rotationStarted=true，执行会抛 ROLLBACK_BLOCKED_CREDENTIAL_ROTATION，见上方当前状态条目）：`node tmp/mcp-redis-218/222-activation.cjs rollback`（收据 `tmp/mcp-redis-218/222-activation-receipt.json`，第1次尝试证据 `222-activation-*-attempt1.json`、`api-live-attempt1.*.log`，配置备份 `private/backend.local.json.bak-*`）。

> 2026-10-27 总览读缓存准入放宽并完成命中/过期实测（运行API仍未启用）：经用户授权的最小改动把 `OverviewQueries.cs` 的 `Cacheable` 从“必须 complete”改为“complete 或 partial 且 sales/FBA/国内仓块状态为 available/empty/partial”，`unavailable` 块、非法请求与异常仍不缓存；响应体、partial 标记、warnings、币种/空值语义与时间戳原样保存，键仍含站点原始顺序，绝对60秒TTL、命中不续期。一次 Release 构建0警告0错误；临时API5093+隧道15434一次运行19/19断言通过（tmp/mcp-redis-218/check-admission-result.json、api-admission.*.log、220-build.log）：真实 partial 响应写入且值与响应体逐字节一致(68871字节)，命中返回同一 payload 且 PTTL 59939→58352 递减，不同参数键值互不共享，非法请求400不留键，真实61.4秒后条目消失并在下次请求重新写入；finally 停止临时进程/隧道，5093与15434回收，无 FLUSH/DEL/预置键，旧 check-result.json 保留，Redis不可用回退沿用2026-10-26证据。运行中的5080仍是旧构建 tmp/overview-217/backend-build（不含缓存代码），Vite5174与PG隧道15433未动；正式启用（私有配置 Cache:Redis:* + 常驻隧道15434 + 替换运行构建）与回滚步骤见 tmp/mcp-redis-218/221-activation-proposal.txt，尚未执行。

> 2026-10-27 Redis缓存命中/过期定位到数据侧阻断（仍未验证）：一次有界只读查询（`tmp/mcp-redis-218/219-coverage-scope.{txt,sh,log,json}`，经既有固定指纹SSH执行，BEGIN READ ONLY后回滚）显示 `mart.reporting_coverage` 中 `interface_code=072`/`dimension=asin` 最近15天每天仅一行、`market_id` 全为 NULL 且 `projected_at` 均已投影。按 `OverviewQueries.cs` 判定，覆盖行不带站点标识时 `marketCoverageUnverified=true`，`completeness` 恒为 `partial`，`Cacheable` 恒为 false，因此现有真实数据下总览接口不会写入任何缓存条目——命中与60秒绝对过期仍无法端到端验证；未改判定规则、未造数据、未预置键、未改后端或运行服务。`项目要求.md` 已改为稳定模型规则（全部编码含前端只由 `ollama/deepseek-v4.1-flash:1017` 实施、thinking=max，父代理只做需求/接口/派发/验收）。下一步二选一需单独授权：覆盖改为按站点发布后重做单日+单站点检查，或只做明确标注的缓存组件级验证。

> 2026-10-26 Redis读缓存已落地（实例已装，运行API未启用）：仅 `POST /api/overview/query` 使用60秒绝对TTL读缓存（`backend/Infrastructure/OverviewResultCache.cs`，键为规范JSON的SHA-256并带固定 `local-preview` 作用域；只缓存完整且无partial/unavailable块的成功响应；Redis/传输异常回退数据库且不掩盖数据库错误；默认关闭，配置 `Cache:Redis:*` 只放私有配置）。新服务器已装隔离实例 `yfn-redis`：Redis 7.4.11，镜像经既有中转解析并固定 digest，仅 `127.0.0.1:6379`，ACL口令认证（服务器本地生成、600、只读挂载），`maxmemory 128mb`/`allkeys-lru`、容器256m、无RDB/AOF；PostgreSQL与青龙容器未动，未改防火墙。后端一次构建0警告0错误；临时实例5093/5094验证：私有配置无缓存冲突、端口预检、口令读取、参数键分离、Redis不可用仍200、临时进程与隧道回收均通过；但总览当前覆盖为 `partial`（全市场与单市场两种范围），按 `Cacheable` 设计不缓存partial，故命中与过期在现有数据下未验证，未放宽缓存条件。证据 tmp/mcp-redis-218/{218-redis-inspect,218-redis-pull-mirror,218-redis-install,218-redis-credential,check-result}.{log,json} 与 deploy/redis/。未改数据库/采集/排程/前端，未提交。

> 总览已获用户授权重启启用：5080切至 `tmp/overview-217/backend-build`（API PID26388），5174前端PID23588，原隧道PID2876保持。健康直连/代理、总览页面和2026-10-25单日总览/广告请求均200；销售partial，FBA/国内仓available，广告complete。仅证明本次请求可运行，不证明所有日期/金额精度或视觉交互。已更新实际运行回执，无DB/青龙/业务代码改动、无浏览器、无提交推送。此前前后端构建和单项覆盖分类检查通过，详见 [总览交付](frontend-design/overview/DELIVERY.md) 与 `tmp/overview-217/restart-verification.json`。

> FBA货件时效表格＋图表改版已合入：指定Sonnet b2280112全权设计实施，7份候选前端文件＋6中文键，新增TransitSummaryChart.vue/transitChart.ts，分组横向条形图与汇总表并排、窄屏堆叠，保留明细/筛选/分页。父代理机械合入；前端2580模块构建通过（大包提示未扩展处理），真实API汇总到双系列映射、null/真实0值和中文占位符定点检查通过。无浏览器视觉验收；本轮无API重启、数据库/青龙/其他模块改动，现有本地Vite刷新加载，无桌面包更新。证据tmp/fba-transit-216/frontend-build.log、chart-check.txt。

> FBA货件时效已启用：Sonnet负责前端/类型修正，指定Ollama DeepSeek负责加工/API及定点修正；父代理只核对与机械集成。0015四张core/mart表已在新服务器yfn_data创建，青龙107主脚本保留远端差异，仅新增本模块调用，原每分钟排程不变。加工实际102货件/99发货单/57有效，近60天45收货/40有效/5排除；截至2026-10-25。规则检查通过，真实接口30/60天按全部明细重算一致、UK海运筛选与前端解析通过；前端2577模块、后端0警告0错误。5080已切tmp/fba-transit-215/build-api PID24392，健康/新接口/5174代理与原广告两全局模式均200，5092临时进程已停。青龙原加工/评论/新模块最新failed均0、ERP请求0。处理过跨账户关联、真实实体键[marketId,id]、Npgsql regclass读取缺陷，均由原实施者修正；首次加工失败已回滚，无错误数据发布。真实历史覆盖未证明，现有欧洲样本仅DE，不代表所有欧洲国家；无浏览器视觉验收、无全套测试、无桌面包更新。执行步骤01—09、构建/规则日志、api-response.json及activation.json在tmp/fba-transit-215。

> 广告局部修复已启用：Sonnet 93240f63实施自动投放/匹配标签中文、活动单行及序号列36px，指定ollama/deepseek-v4.1-flash:1017 97460164修复两段全局查询SQL。父代理核对并机械集成，前端构建2565模块成功、后端0警告0错误。用户授权后已将5080从tmp/transit-api PID20796切为tmp/ads-fix-214/build-api PID1860；实际源码无晚于候选构建的变更。核实共用Workbench连接为127.0.0.1:15433/yfn_data，经原SSH PID2876连接private/new-server/ssh.local.json指定新服务器42.194.143.38，前端5174代理保留。运行版同活动同日期搜索词全局200/5条、投放词全局200/4条，健康与5174代理200；旧构建同请求500。无浏览器/全套测试、无数据库写入/远端部署/青龙变更，无桌面安装包更新。步骤与证据tmp/ads-fix-214/{activate-api.txt,activation.json,frontend-build.log,backend-build.log,api-verification.json}。

> 数据浏览字段中文显示已由DeepSeek 83a60048实现：新增frontend/src/utils/dataFieldLabels.ts并接入字段表、预览表头和字段查看器，共108种字段、按本地目录定义核对285个字段位置无缺标签；DeepSeek执行一次vue-tsc --noEmit通过，父代理仅核对映射与接线，未重复测试。中文名称下仍保留原字段键，数据/查询/后端/采集未改。原始JSON内部键、数据库说明文本及core/mart数据集名称未翻译；未来新增字段仍需补标签。仅本地源码，Vite刷新加载，未浏览器验证或发布生产构建。

> 2026-10-25 退货原因占比重做已启用：Sonnet16893e5e设计、DeepSeek93141345/54d3ffb8候选，父代理集成13前端源变更＋42中文文案。全宽布局、可收起商品列表，主要展示原因占比排名/按时段占比变化/分母柱，评论与VoC辅助；旧三轨计数图删除。父代理修正窄屏坐标轴超出画布、原因null键冲突和取消曲线后重选。后端新增reasonTrend仅mart聚合，无DB/采集/排程变更。.NET0警告0错误，中文前端2542模块通过；1530退货、4月52原因时段组合核对分母和占比总和100%，前端实际解析/queryEcho通过。5080切209-reason-api PID19760，5174代理/页面HTTP200。无浏览器，视觉/实际点击未验收；证据tmp/209—213，private/210-reason-fixture.json与213-share-activation.json。

> 2026-10-25 补齐退货原因中文（用户纠正漏项）：实际mart统计19种退货原因+7种VoC原因，统一returnReasonLabel用于退货列表/筛选/摘要/详情、VoC主要原因/原因详情和综合图表；26中文键，查询值/复制原值/原始数据不变。前端构建2541模块通过（tmp/208-reason-zh-build.log），Vite直接使用新源；后端/青龙/数据库未改，无浏览器和子代理。

> 2026-10-25 产品评论综合可视化与三层加工已启用（本条取代下方0012运行方式）：Sonnet正式设计9626610c，DeepSeek候选父代理集成32源文件+100中文。默认overview商品概览、单实例联动三轨时间图、退货分析、评分、VoC快照；productKeys精确账户/站点/ASIN贯穿明细。用户明确批准201-overview-enable.txt后部署0013持久化core和mart视图，青龙原107加工任务接入新product_reviews_project.py，未改排程/采集/raw。父代理修复实体键误判（实际JSON[marketId,id]）、图表搜索缺CTE、VoC原因数量字符串口径及联动图tooltip。首次加工失败期间评论/退货视图暂空，修正后89批完成，评论1225/退货1530/VoC1811，退货件数1530；mart四视图依赖仅core加工表。候选.NET0警告0错误、Vue2541模块通过；真实全量/精确键/明细/搜索核对，9响应前端解析及queryEcho通过。5080已切tmp/201-reviews-api PID18440，5174代理新接口200；旧195构建保留。证据tmp/201—207、private/204-overview-fixtures.json、207-overview-activation.json。未浏览器视觉/点击验收、未跑全套测试；历史覆盖仍partial。

> 2026-10-25 产品评论已在本地工作台启用：指定Sonnet主导统一SKU/ASIN搜索、三来源页签、明细表与全文抽屉，DeepSeek实施，父代理集成158中文键。经用户明确批准后，0012只读视图已部署新库；059/027实体1225/1530条与源head一致，057快照1811条与源一致。父代理修正候选错误原始表名、JSON吞错及实际搜索超时（按搜索词一次物化匹配Listing集合，保留同账户同站点EXISTS粒度）。三类列表/SKU搜索/ASIN搜索/单条详情成功，实际响应经前端解析器与queryEcho通过。最终.NET0警告0错误，前端2522模块构建通过；5080切tmp/195-reviews-api，PID19520，原191构建保留，5174入口与API代理200。未浏览器视觉/交互验收、未跑全套测试、未改采集排程或raw。历史完整性不作保证；证据tmp/195—199及private/199-reviews-activation.json。



> 2026-10-25 手动更新按用户改为今昨：recentTwoDayAdsSales历史键保留但实际广告14接口仅昨天+今天，剔除070/072；salesYesterdayToday仍今昨销售2接口。广告入口仅显示主广告任务，销售页复用ReportingRefresh capability=salesYesterdayToday，文案更新。青龙fixed_window.py已单文件发布并回读一致，未改排程；本地广告SourceTasks16→14。API5080已切tmp/191-window-api，前后端构建通过；远端现有Python只读验证今昨计划/14+2接口及today warning通过（本机python命令不可用，未运行全套check）。计时脚本tmp/192-update-timing.cjs按销售→广告各执行一次，private/192-update-timing.json保留结果；销售crun_ee02a409789b426fa380f83f0910402d于06:43:46Z提交，尚在运行，不能报完成或耗时。未浏览器/扩展历史/增加采集任务。

> 2026-10-25 FBA紧凑布局修订已合入：用户反馈库存页丑且不紧凑；Sonnet对照SalesView/SalesFilterBar/SalesInfoBar与CampaignsView/ads.css设计，DeepSeek实施（workflow362915e4）。标题页签同行、去常驻副标题；本地FbaFilterBar/FbaField行内筛选，FbaInfoBar合并条数/时间/状态/工具，静态说明及详细scope/provenance放范围与来源弹层，实际DataState警告/版本冲突保留。表格24px缩略图、单行商品/品牌、图标复制、较紧列宽；详情同步收紧。新增inventory/fba.css与3局部组件，不修改共享组件/全站样式/数据API/codec。父代理基线核对11个英文文件后合入、补1中文键，并修正两处实施误改的provisionalChips相等判断为原来的不相等，最终集成npm build2488模块2.13s通过。后端/采集/运行API未改或重启，无浏览器视觉验收、无测试套件。证据tmp/189-integrate-density.cjs、189-density-integrated-build.log；隔离区tmp/delegated-wave-93/fba-density-188。

> 2026-10-25 FBA库存已在本地工作台启用：新增库存导航及current/daily/movements三页签，Sonnet确认设计（57113d8a），DeepSeek后端/前端及排序补齐（855d38ee/5e4dabeb/629a4c0f）。当前唯一107；0011只读core/mart视图已部署，源与视图计数975/31303/18315一致，日账/事件62日2026-08-24—10-24；工具父类582，父+子582；完整零记录日正确complete。父代理纠正分类标签闭包与分类码桥接、排序白名单暴露及负责人sort映射，中文135键已接。5080 API为tmp/186-fba-final/Yfn.Workbench.Api.dll PID26236，旧tmp/177-category-api保留；Vite与隧道未重启。运行API可售降序及精确非空事件下钻1条通过；真实前端options/list/detail解析和queryEcho通过，默认30天日账14467/事件7745条。最终.NET0警告0错误，中文集成npm build成功2484模块，已有大包提示不扩展优化。无浏览器/视觉验收/全套测试/业务重采，不改原始库存记录。成本无币种不展示，历史分类不猜映射。证据tmp/180—187、private/184-fba-results.json、186-fba-activation.json；临时Sonnet只读例外已撤回。

> 2026-10-25 销售大小品类修复已启用：用户明确解除087旧排除；青龙117每天00:35独立查询，实例1462 exit0，批次73534完整发布118分类/2页。真实parentCategory证实4工具→L电动工具→小类，2园艺→C水管。0010分类只读视图已上线，SalesQueries改为来源账户内父子闭包＋EXISTS匹配，选项补齐大类，不改金额/销售事实/ASIN粒度/前端布局。一次.NET构建0警告0错误；2026-10-24工具旧1→新248，父+子仍248且含比较的合计相同，园艺66；多分类源行实际属于variation_asin，不能当ASIN接口应返回数据，初次检查断言已纠正。本地5080现运行tmp/177-category-api/Yfn.Workbench.Api.dll PID22704；首次激活检查因PowerShell中文编码失败已自动恢复，改为明确字符后再次激活并核实248。Vite/隧道未动，未浏览器/全套测试/业务重采。证据tmp/173—178及private/177-category-results.json、178-category-activation.json；分类层级是当前087快照，不是历史分类变更快照。

> 最新筛选同行调整已合入本地源码：指定Sonnet设计、DeepSeek实施7个Vue文件，销售/广告取消固定两行；共用QueryField标签同行、QueryBar展开筛选并入同一容器，广告词分析日期及详情筛选同步。保留窄屏布局、“更多筛选”开关、中文、绑定和业务逻辑。隔离副本仅一次npm run build成功（2463模块，2.17s，有大包提示）；父代理修正方案中的Vue scoped选择器写法并核对生成CSS、7文件差异、主源码基线与复制回读。workflow a9e227b7-ef84-40f1-adae-7c4fc95d07cf；方案/实施报告在对应subagent-artifacts/outputs/reports，隔离副本及构建日志在tmp/delegated-wave-93/filter-row-172。未重复主构建、未做测试套件/浏览器/业务接口验收、未部署远端或重启服务；实际中文布局换行未视觉验收。

> 2026-10-25 本轮API已切换，视觉未验收：新青龙072任务48实例1306 exit0，2026-10-11—24的112/112范围发布、当前指针和投影完成；仅072增加一次整范围TOTAL_CHANGED重试。0008/0009数据库迁移及汇率视图账户列已上线，reporting_project源品类映射已上线。青龙临时分类回填任务116已完成并核实isDisabled=1；当前072事实75305条，剩余1675空分类全部因原始category缺失/null，可填0。销售候选5091曾通过原币/CNY/EUR算术和已填品类/ASIN-SKU定点查询。5080现运行`tmp/169-final/Yfn.Workbench.Api.dll`（PID19812），原API DLL备份`private/171-api-before.dll`，15433/15701隧道PID2876和5174 Vite PID17328未变；销售、广告、Listing实际CNY业务请求分别返回338、823、4096条及applied=CNY，空global声明无金额。此前候选CNY500与Listing无汇率窗口问题已修复。指定Sonnet前端已完成中文紧凑界面及金额表格币种接线，未做浏览器视觉/逐项交互验收；用户明确模拟器保持原币、原始数据预览保留源值。浏览器未授权，未做视觉验收。证据步骤tmp/116—171，私有回执private/new-server/121、122、149、157、159、166及private/171-api-only.json；完整状态以PROJECT_STATUS为准，下面旧条目勿覆盖本条。
> 最新销售界面重排已合入：指定Sonnet完成10份前端改动＋2条中文，移除店铺/站点ID展示列，改用已有选项名称；ASIN/SKU复制仅小图标，紧凑行内筛选、信息行、分组表头、按币种表内合计替代重复KPI/合计。独立CSS选择器和多币种合计重叠问题已由原Sonnet修正，最终npm run build通过（workflow 434ddea7-cce4-402f-b771-5f65176c2550）。已按sales-layout-baseline无冲突合入，5174/sales及新模块/中文HTTP200；未重复主构建、未改后端或采集、未重启服务。无浏览器视觉/交互验收，无业务接口回归；细节见frontend-design/SALES_LAYOUT_DELIVERY.md。
> 最新广告界面打磨已合入：指定claudezhongz Sonnet完成行内筛选、紧凑详情资料/日期、页签/工具栏/全局区域调整，趋势默认折叠；12份修改＋1新增AdsFilterBar.vue＋1移除旧CampaignQueryFields.vue，保留中文/接口/状态/业务及其他模块默认样式。补回3处不可用原因提示后，最终npm run build通过（workflow c6e25598-6a56-4050-b4db-47448c08ea07）；此前交付证据缺失拒收已同协议恢复。已用tmp/114-integrate-advertising-density.cjs按无冲突基线合入，5174路由及新组件源码HTTP200，未重复主构建、未重启后端。无浏览器渲染、业务接口回归或采集，实际布局/换行仍未实机验收；记录见frontend-design/ADVERTISING_RESTORE_DELIVERY.md的界面密度小节。
> 最新广告恢复（2026-10-24，已合入本机）：Sonnet主导活动中心前端，DeepSeek实施后端；51份前端/7份后端、322条中文已集成。末次续作的活动元数据范围、同集合前期比较、全局页签/关键词选择器刷新也已合入；缺少当期表现的活动不再漏列，指标保持缺失。父代理补正状态排序白名单和全范围计数贡献分母，相关5项真实核对通过，最终主构建通过。两类模拟先前格式问题已修复并6项复核通过，global三模式真实解析通过。授权0007只读视图已执行，不增raw直读权限、不改事实数据。当前5174前端→5080 API（PID26460）→新库，Vite17328/隧道2876保留，临时5081已停；API替换占用已等待退出后解决。未用浏览器、未触发采集或生产前端发布，未声称逐项端到端一致性。细节/证据/边界见frontend-design/ADVERTISING_RESTORE_DELIVERY.md；旧v1.2记录为历史。
> 最新交付（2026-10-24）：Claude v1.1/v1.2批准功能已整合到当前运行版本，DeepSeek Flash实施，父细化/核对/部署。后端新构建5080→新库，前端5174；五模块29项＋广告补充11项真实适配器检查通过。三固定更新任务113/114/115已接真实青龙，严格服务端窗口/并发互斥/实例状态/历史，115实例289已成功：10月23—24日18/18范围raw发布且core加工，API历史succeeded。009/028持续加工已接107每分钟：批次38357/38358，店铺20、Listing4096及属性4096，重复0。修复run成功无data协议，不重复提交。日常98任务及8并发不变、历史后补；浏览器未授权，未做视觉/键盘/响应式实机验收，另外两固定窗口未为测试重复采集。完整边界和证据见frontend-design/DELIVERY_V1_2.md、private/new-server/112-delivery.json。下方为历史记录，不覆盖本条。

> 最新状态（2026-10-24 18:07北京时间）：用户授权后端切新库，已将本机15433隧道切到新服务器并重启原API，前端Vite保持不动。5080健康/店铺查询、5174代理店铺查询均HTTP200；新机pg_stat_activity确认YfnLocalPreview/yfn_reader连接，旧隧道已停。回执private/new-server/110-backend-switch.json；启动器/askpass/停止器固定使用private/new-server，后续不会重连旧机。未重建业务代码、未删旧库、未改青龙。每日仍98任务、北京时间00:10起、8并发、历史暂停后补；074/075范围14日、177/180范围7日、107每分钟加工。首轮08:39时效和全页面验收尚未完成。下方旧快照不代表当前连接状态。

S1 child dd7aaf9e-6d90-4b5b-ba57-94c8e7e22f82（workflow f013c997-5c41-4b49-804e-a594721aad76）仍为唯一ops实施者。Mode A经父代理审批创建原B任务201（yfn_new/93_marker_export.py），@once/disabled，原200任务配置无改动；6个旧@once空闲安装辅助任务45—50保留原样，不纳入业务停采。Mode B经修正真实finished_at/exit_code判断后单次run，唯一实例3514，exit0，导出88标记的加密capsule；原ERP/DB未调用，未重新执行任何业务采集。

本地解密完整性通过：88/88名称与字节校验匹配、JSON对象、phase initial-60d-2026-10-23/start2026-08-24/end2026-10-22/completed_on符合。57份latest_complete_day=2026-10-22，31份无该字段；初次强制要求该字段导致语义阻断。父代理查真实raw_collect.py明确get(latest_complete_day,end)兼容，已批准A接受全部88原字节，禁止补字段/改标记。原blocked回执保留，子代理追加决策证据并准备导入TXT后再申请。

未导入新机，未启业务续采，10失败仍blocked。033/034/063/071/099均无终局标记，但这不代表无已发布scope，必须查新库已完成范围再续跑，不能因缺标记重采成功数据。下一待办是审批93导入方案，而不是重跑源export或新建任务201。

证据：S:/private/new-server/93-marker-export-create.json、93-marker-export-run.json、93-marker-decrypt.json、93-markers-validated.json；步骤S:/tmp/93-export-markers.txt、93-marker-decrypt.txt。敏感capsule/private日志不读入模型或交接，钥匙仅进程读取。

---

## 最新授权 · 2026-10-24 · 新机继续首采／补采，DeepSeek接手续采

用户明确“现在可以继续补采，在新服务器”。仍按冻结60日2026-08-24—2026-10-22→完整审计→2026-04-23—2026-08-23→双审计＋调度时区才定时。原A/B旧采集不恢复，已完成范围/20站点/4095Listing保留。

第一批workflow bf5529df-d2f4-4fa5-8028-b3ff6ac5a409已完成：C1输出collection/parent-records-handoff.md，候选在Q:/collection，有限keyset＋JSONB子文档读取；离线9项自报通过但使用模块stand-in，593行检查偏重，父代理尚未批准集成/实际SQL验收。不能称019/021/022或137已修复。D1 Sonnet输出advertising/parity-spec.md（608行），明确ASIN/期间比较/预算展示须Opus决策，无targetId逻辑及固定采集能力属功能层；未实施/未批准新布局。报告都在第一批output artifact目录。

优先启动S1 workflow `f013c997-5c41-4b49-804e-a594721aad76`，同mission87665e73-b6ca-4b77-8dfe-bdcaf880ff8e，唯一子任务new-server-initial-continuation，deepseek/deepseek-flash，Q:/ops。任务书Q:/ops/TASK.md，工作流Q:/wave94.js，S:为主项目别名；不得直接读凭据到模型，受信旧HTTPS/新SSH运输代码只在进程中使用秘密。父代理不编写或执行部署实现。

S1先恢复源B真实raw-NNN.initial-complete（前72导出只glob json遗漏），不得伪造；每次远端修改先写S:/tmp/93-*.txt并contact_supervisor请求审核，父代理提供用户步骤后再批准。恢复后仅从迁移人为停止的033/034/063/071/099核对安全未完项，首批最多两项，所有cron禁用、只允许选定接口、一次提交确认新实例；若启动不明只读查状态，不重复run。原10失败继续阻断，不部署C1、不启动旧58、不切半年、不启定时。

当前已委派准备，尚无业务续跑回执，不宣称采集中。后续接收S1审批请求时先看TXT/实现/身份与窗口证据，再明确放行；报告实际任务/实例与停采开关状态。

---

## 最新委派 · 2026-10-24 12:02 Asia/Shanghai · 第一批DeepSeek实施／Sonnet规格

用户授权继续10失败、旧项目停采与60日/半年准备、五模块前后端、raw持续加工、Sonnet广告补齐规格和058/061官方编码确认；明确**父代理不实施业务，DeepSeek执行，父代理检查**。浏览器/Git/无关测试/旧项目恢复仍禁止，全部子代理资料和通信英文。新模型注册表有deepseek/deepseek-flash与claudezhongz/claude-sonnet-5-5，启动不等于接口调用已成功。

第一批workflow `bf5529df-d2f4-4fa5-8028-b3ff6ac5a409`，mission `87665e73-b6ca-4b77-8dfe-bdcaf880ff8e`：C1 `cfc59914-7fd3-4a24-8974-6e66843b315a`（DeepSeek，Q:/collection，parent_records读放大源码候选＋一个定点检查，不部署）；D1 `71754f13-d6ab-4763-ba71-9b375d9b0c9d`（指定Sonnet，Q:/ad-design，仅五项广告功能/交互/API规格，无新布局权）。工作流Q:/wave93.js，任务书各TASK.md，C1 context.md，分工Q:/LANE_BOARD.md；Q映射主项目tmp/delegated-wave-93，使用隔离无秘密英文源码/批准文档，不是主工程分支，不允许Git。R旧未完Opus工件未改。结果由subagent output字段绑定artifact，完成通知后消费，不重复launch。

新发现迁移衔接阻塞：collector入口读取collector-state/raw-*.initial-complete，72导出只glob *.json，因此这些真实完成标记未随包迁入。恢复业务前须从原B取回并校验，不能伪造、把DB已发布等同全部阶段完成或重采父任务。当前不启采。

父代理只读复核新青龙API成功、109任务、活动0（79最新12:02），没有业务运行/远端写入。本机前后端仍原库配置。058/061无官方可靠数组请求示例继续阻断，禁止试探；原10失败和5暂停详见历史清单。第一批仅C1/D1已派，其他接口、控制器/状态迁入、持续投影、API/UI/集成尚未派，必须按依赖分批，不声称已完成或所有任务已在跑。

若子代理启动/模型/工具失败：停止受阻lane，报告精确run与错误，检查隔离基线差异；不改模型/渠道、不转CLI/前台。检查后修复仍交DeepSeek。Sonnet规格涉及布局变更时先交指定Opus恢复审批，父代理不得代设计。

---

## 最新实测 · 2026-10-24 11:48 Asia/Shanghai · 001任务一次通过，已还原停采

用户授权测试一个青龙任务。按tmp/92-auth-task-test.txt，仅临时放行runtime.execution_enabled=true＋allowed_interfaces=[001]，collector.enabled仍false，109定时保持禁用；只手动运行新任务1（001认证）一次，新实例1已完成exit0且日志token_ready/secret_logged=false。随后原runtime原文回写并回读一致、全部109仍禁用、活动0、SSH隧道关闭。

92-auth-state前后显示缓存有效且mtime同为1792812865.586866；结合相同部署源码的认证缓存分支，此次复用认证缓存，没有实际ERP认证请求，也未连接或写数据库、重采店铺/Listing。数据库已由87完成160表/168基线比较，89由collector只读连新库通过；本次任务测试不增加业务写入/E2E证据。

证据private/new-server/92-auth-task-result.json、92-auth-instance.private.log、92-runtime-before.json、92-auth-state-before.log与92-auth-state.log。不可重放92（回执已存在），下一次实际业务采集仍需明确范围与受控放行；原失败和未完历史不变。

---

## 最新迁移结果 · 2026-10-24 11:40 Asia/Shanghai · 新库＋新青龙已迁入，仍停采

- 用户确认上传后83核对包233943040字节、4成员正确；84解包到新机`/opt/yfn-migration-20261024/restore`，不覆盖面板初始化/依赖。上传包已收紧600，所有源包/原数据保留。
- 85经轩辕拉取源PostgreSQL17.11相同digest，Compose `/opt/yfn-data/compose.yaml`，PGDATA `/opt/yfn-data/postgresql`，仅127.0.0.1:5432；未装1Panel/未改数据库资源参数。86恢复3角色、owner/ACL及整个yfn_data，exit0，未用--clean或重放migration。原bootstrap CREATE yfn_admin只跳过一条，ALTER密码/角色属性完整恢复；初始化secret不是恢复后角色密码。
- 87比较168条基线全部一致，其中160表精确行数，另含schema对象/函数/序列记录；角色权限/结构版本1,2,3及plpgsql核对。库物理大小1254MB不等于源1286MB，但dump恢复后的物理压缩/空闲布局差异不能当丢行，基线一致。**这不是105接口全历史采齐证明。**
- 88恢复18项目文件与必要私有配置/state；目标collector.enabled=false、runtime.execution_enabled=false，冻结窗口/phase/allowlist不变；未改管理员/API/依赖或业务源码。新私钥在青龙本机生成，从未导出；known_hosts来自同一已确认新主机公钥。
- 新青龙→Docker网桥网关172.18.0.1:22→同主机yfn_tunnel，仅准转发127.0.0.1:5432，无shell/密码/TTY/反向监听；不再使用原A。89初次失败查明/etc/ssh/authorized_keys目录受umask变700，sshd明确Permission denied；只改公钥目录755，私钥仍600/公钥文件644，复核成功。collector只读连接160表/版本3/170011，postmaster启动时间与新容器一致（2026-10-24 03:27:34.599208+00）。
- 90将106接口＋3加工/审计迁入，先@once创建、disable确认、再存原cron。109任务全部禁用、活动0、依赖两项installed。**新ID唯一权威映射**`private/new-server/90-qinglong-tasks.json`，完成回执90-qinglong-tasks-result.json；不要运行原29/58用旧ID覆盖新面板，不重跑90。旧44、排除34、总任务和临时任务不迁为新可运行任务。
- 91重新核对原B限定190业务/加工/审计任务全禁用、活动0、runtime=false、41/58管理器0。旧任务/日志/实例历史仍在原B，未导入新青龙历史面板；源A数据库继续保留。原10失败和5人为停止必须按原证据续接，不算成功、不清状态。
- **尚未切换**：本机前端/API及15433隧道还是原A配置，控制器/旧ql-request仍原B配置；前后端暂不搬，不能称整套系统已切换。新业务采集将使用新青龙/新库，但当前未放开执行。恢复采集前须以新连接、新ID映射、原成功批次/失败证据受控续接，不直接重启58；194持续加工、197阶段审计、失败修复、半年补采及定时尚未做。
- 验证仅迁移包成员/尺寸、restore退出、逐表基线、角色/结构、collector只读新库连接、任务禁用回读/旧端停采；未调用ERP、加工/审计、浏览器、Git、子代理或无关测试。管理员/API/依赖保留，DB无公网，青龙15700安全组是否已由用户关闭仍未确认。
- 证据：`tmp/83—90`各步txt/sh/cjs；`private/new-server/83—90`日志/回执及`91-source-pause-check.json`；远端restore目录86/87/88结果。不要重放已经完成的bootstrap/restore，不删除旧库或迁移包。

---

## 最新核对 · 2026-10-24 11:12 Asia/Shanghai · 青龙依赖管理已补齐

按用户要求通过SSH内OpenAPI添加Python3依赖：psycopg[binary]==3.2.13（记录1）、simplejson==3.20.2（记录2），均已status1 installed。依据B导出的requirements及import核对，仅这两项第三方Python包，SSH镜像已有，无额外Node/Linux依赖。82创建/ql/data/yfn-new-private/venv，以Python3.11.15成功导入固定版本，psycopg.pq.__impl__=binary；包来自青龙持久化dep_cache，沿用镜像PYTHONPATH，不重复安装、不改业务源码。

步骤tmp/80-dependency-inspect.txt、81-qinglong-dependencies.txt、82-qinglong-venv.txt；证据private/new-server/81-qinglong-dependencies-wait.json（两项installed）、82-qinglong-venv.json/.log（实际导入/路径）。不要重复执行install或覆盖venv；后续解包只恢复包内指定文件，不能覆盖用户初始化和已装依赖。未运行采集/ERP/DB/测试套件，临时SSH隧道已关闭。数据库恢复继续等待用户确认迁移包上传。

---

## 最新核对 · 2026-10-24 11:01 Asia/Shanghai · SSH内青龙API已通

用户已完成初始化并填写private/new-server/qinglong.local.json。按tmp/79-qinglong-ssh-check.txt执行临时127.0.0.1:15700→新机127.0.0.1:15700 SSH转发（固定公钥、ExitOnForwardFailure），只读检查/api/system、认证与/open/crons通过：2.21.0、isInitialized=true、任务0/活动0。回执private/new-server/79-qinglong-ssh-check.json，密钥/token未回显，隧道检查后已关闭；以后需按需重建，不宣称常驻。未创建/运行任务、未修改青龙账号或云安全组。

已告知用户可关闭**青龙TCP15700公网入站规则**，但不能解绑公网IP或关闭SSH端口，否则远程管理/迁移也断开。容器仍0.0.0.0映射；关闭安全组由用户处理，尚未收到关闭完成回执，也未验证关闭后访问。数据库恢复仍等待迁移包上传完成确认，不因API通就恢复采集。

---

## 最新交接 · 2026-10-24 10:52 Asia/Shanghai · 青龙15700已搭，等用户设置密码/API

- 用户在结构化确认中选择15700和公网开放，要求本人创建管理员密码/API。先提供tmp/78-qinglong-deploy.txt，随后78完成，exit0；没有操作浏览器。
- 新机通过轩辕39dxfztkct6mte.xuanyuan.run拉取青龙固定digest e72f77d855a86cfabf774de76b030731c38540b251a0c888038810fbcf256c48（2.21.0）；无login/官方回退/全局镜像源。
- compose=/opt/yfn-qinglong/compose.yaml，容器yfn-qinglong，持久化=/opt/yfn-qinglong/data，0.0.0.0:15700→5700，restart unless-stopped，TZ Asia/Shanghai。不要重放78（已存在目录/容器），不要覆盖data中的用户初始化资料。
- 服务器HTTP检查正常，系统返回isInitialized=false；外部http://42.194.143.38:15700/api/system检查超时，已告知用户云安全组放行入站TCP15700并尽快初始化。未擅自改云安全组/设置账号/创建API。HTTP无TLS，不宣称公网已可达。
- 新API配置模板private/new-server/qinglong.local.json已创建，client_id/client_secret由用户填写；base_url=http://127.0.0.1:15700表示后续自动化走SSH隧道，隧道尚未启动。旧tmp/ql-request.cjs仍仅支持原B HTTPS，**不可直接改指向新公网HTTP或发送明文凭证**；待密钥提供后单独接通新机本地SSH隧道客户端，保留旧B连接。
- 新青龙未导入任何业务任务/私有配置、未装业务venv、未启采。数据库容器未创建/镜像尚未拉取；继续等用户确认233943040字节迁移包上传。管理员/API就绪后再按先txt、仅必要验证完成后续迁移。

---

## 最新交接 · 2026-10-24 10:41 Asia/Shanghai · 等用户SFTP上传迁移包

**最新决定：数据库＋青龙迁新机，前后端暂不搬；用户手动下载/上传包，镜像走指定轩辕域。采集/管理器继续停用，禁止重放历史命令。**

1. 用户已独立确认新机指纹；`private/new-server/known_hosts`固定，66已严格SSH成功。新机Ubuntu24.04.4、4核/7685MiB、165GiB可用、sudo免密。68安装Docker29.1.3/Compose2.40.3，未装1Panel/启动业务容器。
2. 原A67核对PostgreSQL17.11、库1286MB、raw144/core16表，仅plpgsql，yfn_admin/collector/reader角色，查询时无其他连接。版本记录1/2/3，不重放0001—0006。
3. 74原A导出完整yfn_data.dump、roles.sql、counts.jsonl、镜像文件后在chmod通配符退出1。76只读确认文件/备份目录/连接；77只修权限并打包，没有重做导出。源迁移目录`/opt/yfn-migration-20261024`原文件保留。
4. **给用户的源下载路径**：`/home/ubuntu/yfn-migration-download/yfn-migration-20261024.tar`，**233943040字节**，owner ubuntu/mode600/目录700。**新机上传位置**：`/home/ubuntu/yfn-migration-upload/yfn-migration-20261024.tar`，目录已建700。等待用户上传后先查文件/成员，再恢复，不能把本机71半成品作为备份。
5. 包含4个成员：yfn_data.dump（233864748）、roles.sql（1223）、counts.jsonl（12411）、qinglong-bundle.tar.gz（53501）。青龙包有18实际业务文件、collector.json及raw-token.json、109全禁用任务定义、58/64/29回执。README在青龙包内。包含秘密，勿公开/发给子代理。没有SSH私钥/SSH密码/旧库/镜像包。
6. B200一次性加密迁移导出，实例3513 exit0且任务disabled；仅读取项目配置/state，无ERP/DB操作。18业务源码从B回读，runtime=false；collector.json保留源原样enabled=true，**不能直接运行**，恢复前需受控改目标配置/建立新隧道密钥。旧34排除/44旧项目/总任务/一次安装不创建到新机可运行清单。任务ID须重新映射，不能把源ID用在新机。
7. 镜像迁移调整：69新机访问官方registry超时；70在A拉到青龙2.21.0，digest e72f77d855a86cfabf774de76b030731c38540b251a0c888038810fbcf256c48。71经本机下载镜像/DB太慢，已停止精确SSH子进程，回执failed、部分文件仍在private/new-server，不可恢复。73新机生成临时迁移key，但74在追加前退出，76核实A公钥记录0。未建立直传权限/未启动服务器间传输。
8. 用户提供轩辕域并要求先读https://xuanyuan.cloud/agents.md，已HTTP读取；75-xuanyuan-images.sh/txt已写但**尚未执行**。Docker Hub使用39dxfztkct6mte.xuanyuan.run显式域＋既有digest，不login、不registry-mirrors、不自动回退官方；GHCR专属域当前不用。只拉公开镜像，不让数据经镜像站。
9. 证据：tmp/66—77相关txt/sh/cjs；private/67-migration-source.private.log、70-official-image-relay.private.log、76-export-inspect.private.log、77-manual-package.private.log；private/new-server/各66/68/71/72/73/77回执和原B脚本/私有包。77生成器只打包明确白名单。
10. 下一步：等用户报已上传；确认最终包而非partial，准备本地txt后部署兼容DB与青龙（仅回环监听）、恢复角色/库（跳过已存在bootstrap角色CREATE，不改权限语义）、核对160表/对象/序列，建立新青龙依赖/私有隧道配置和109禁用任务。保留源A/B，原任务不得再启用；窗口/阶段门禁照旧，不把迁移当全历史已采齐。

本轮未做新机restore、全量数据比对、业务试采、浏览器、Git、子代理、测试套件或公网发布。此处覆盖下方“SSH未确认/尚未导出”的旧记录。

---

## 最新交接 · 2026-10-24 10:01 Asia/Shanghai · 已停采，等待迁移新机

**用户最后指令覆盖下方继续开发计划：先不落地功能，先停原有采集，再用用户将提供的SSH配置新服务器，完整迁移新项目现存数据，后续采集写新库。** 失败修复、raw持续加工、前端Opus补齐全部暂缓，不恢复旧44、不重采店铺/Listing，不启动41/58。

### 本次实际操作与结果
- 已读用户指定五份文档并只读核对本机进程、58状态、B任务/实例和实际runtime。停前为88 done、10 failed、5 running；101已退出，不能沿用09:23的87/10/6。done仍仅表示任务退出成功。
- 先提供tmp/64-migration-pause.txt。58管理器PID5760匹配项目完整路径及创建时间2026-10-23T18:59:34.2665820Z后停止，41/58剩余进程0；保留原状态/回执。
- B将51/52停用（不运行），当前限定采集/加工/审计190任务全部disabled，含旧44＋新146；140个独立历史记录含排除项仍保留禁用。安装/诊断45—50未改，不涉及其他项目。
- 读取B真实raw_runtime保存私有副本，仅execution_enabled改false并回读一致，冻结日期/phase/allowlist未变。不能把collectors/raw_runtime.json模板重新覆盖上去。
- 停止任务72/73/100/108/126（033/034/063/071/099）；实例3418/3419/3453/3455/3461均已有结束时间，前4 exit143，最后status2/exit_code=null。属于用户迁移暂停，不记为成功，不与原10个源失败混同。停止后任务活动数0，相关实例活动数0。
- 194/3427、196/3429仍已结束；197无实例。没有调用ERP、重跑已有批次、加工、审计、半年补采或启用定时。未停止A数据库/B青龙服务/本机预览；未删数据，未改业务源码。

### 文件与恢复边界
- 命令：tmp/64-migration-pause.txt、64-stop-phase-controller.ps1、64-pause-qinglong.cjs。只读/停止证据：private/64-migration-pause-before.json、64-controller-stop.json、64-migration-pause-result.json。B变更前后：private/64-runtime-before-pause.json、64-runtime-paused.json。
- 原58 state未被改写，里面running不能继续当实时状态；64回执和实时实例优先。不得重放64停止脚本、清空58回执或仅重启管理器来恢复采集。
- 新服务器SSH已提供于private/new-server/ssh.local.json，65步骤仅获取公钥指纹（SHA256:DusvWaW/9XAlm7h5qLsxjXFa0u+RnFqMPaUDe3scnUQ），待用户云控制台独立核对后固定信任；未发送密码或执行远端命令，原A配置未改。未导出/迁移/恢复/切换连接，未核对源库当前大小/遗留写连接/表覆盖或新机配置。正式导出前核对这些必要条件；不把青龙停止当作数据库已无写会话的证据。
- 下一步：用户已确认数据库和青龙一起迁，新机配置数据库及青龙并迁入采集脚本、必要私有配置和任务，原B任务保持停用、前后端暂不搬。接收新机SSH后，只读核对新机后提供逐步txt，配置兼容PostgreSQL与持久化/权限，迁移全库现存raw/core/mart/元数据并核对，保留源库，最后受控切换。迁移成功不代表历史105接口已采齐；两阶段窗口和定时门禁继续保留。
- 用户末尾允许本轮按需使用deepseek/deepseek-flash；本次主代理直接完成停采，未调用子代理。前端设计要求未放宽，本轮不探测/恢复Opus。未用浏览器、Git、构建/测试或公网发布。四份交接文档已同步当前停采边界。

---

## 交接快照 · 2026-10-24 09:21—09:23 Asia/Shanghai · 暂停实施

**用户最新明确要求优先于任何历史文档和授权：本轮暂停开发，只读核对并同步CONVENTIONS、PROJECT_STATUS、DEVELOPMENT、HANDOFF。** 本节为接手入口，下面各“最新续接”均是历史过程，不能据此重放命令、恢复旧任务或宣称功能全部完成。

本轮没有改源码/配置、启动或重试采集、启用cron、停止后台、运行测试、调用子代理/浏览器或操作Git。只读检查了状态回执、青龙任务/实例/脱敏日志、进程和已存验证证据。**已有后台未停止**：6个业务实例及58管理器当时仍在运行；这是实际遗留状态，不是本轮新授权。

### 1. 任务、spec与链接

- 目标：新PostgreSQL三层数据中心＋Vue/.NET五模块（数据、广告、销售表现、店铺、Listing），保留旧功能，不导入旧实现或旧业务库，不建设ERP写操作。
- 采集目标：旧44停止；105业务查询＋001认证各自独立青龙任务；先近60完整日，再补半年，全部核对通过后恢复定时。当前首采复用009/028，实际103业务任务。34闲置原始表/任务记录保持排除；28操作接口一律不采，64项用户排除不恢复。
- 冻结窗口：首采`2026-08-24—2026-10-22`，补段`2026-04-23—2026-08-23`；不能因今天已10月24日改动在途窗口。基础快照不造历史。
- 稳定要求：[项目要求](../../项目要求.md)、[源码约定](../CONVENTIONS.md)、[三层模型](../../database/models/三层数据模型.md)、[只读筛查CSV](../只读采集接口筛查.csv)、[用户64项原文](../用户排除接口原文.txt)、[阶段说明](../采集阶段执行.md)。动态进度以本节与[状态](../PROJECT_STATUS.md)为准，较早CSV的“0实例/空表”是历史。
- 前端已集成spec：[PRD-lite](../frontend-design/PRD_LITE.md)、[内容schema](../frontend-design/CONTENT_SCHEMA.md)、[三设计概念](../frontend-design/DESIGN_CONCEPTS.md)、[Opus批准v1.1](../frontend-design/DESIGN_APPROVAL.md)、[API契约](../frontend-design/API_CONTRACT.md)、[功能表](../frontend-design/FEATURE_CHECKLIST.md)。不能把其中BUILT/TESTED当全旧功能或真实全量验收。
- 旧广告补齐spec：[英文补充清单](../../tmp/claude-workspace/LEGACY_PARITY_ADDENDUM.md)。原资料官网https://open.gerpgo.com/document?id=596；此前普通抓取loading，没有浏览器核验。
- 本机入口http://127.0.0.1:5174/；仅本机预览，无公网/桌面发布。

### 2. 新核对的运行状态：不要沿用上次30项完成的旧数字

核对时控制器最新`checkedAt=2026-10-24T01:20:20.754Z`（北京时间09:20:20）；状态是`initial-60d-2026-10-23`，计数逐项重新统计一致：**87 done、6 running、10 failed、0 pending，共103**。`success=false`，`audits={}`；尚未执行阶段审计、半年或定时恢复。done仅是实例退出码0。

- 旧44任务：全禁用、无在途。
- 新106范围内任务：cron启用数0；禁用任务仍可有手动实例。
- 当前6在途：033关键词表现/任务72、034搜索词表现/73、063财务利润分析V2/100、071销售利润分析/108、099站点库存分布/126、101出入库明细V2/128。
- 58管理器PID5760存在且命令匹配；权威`private/58-phase-controller.json`，进程`58-phase-process.json`，日志`58-phase-controller.log`/`.error.log`。41管理进程已停，41状态只是兼容副本。最后6项结束后，已有失败会使控制器置`terminal=true, success=false, blocked=INTERFACE_FAILURES`并退出；简单重启不会解除终态。
- B194报表加工：实例3427已结束exit0，**9610批成功、0失败、ERP0**。这是一次启动时固定集合的pass，**之后新增raw不会自动同步到mart**；不能继续描述“194仍在跑”。
- B196 Listing属性：实例3429已结束exit0，**4095条、ERP0**，未重采Listing。
- B197阶段审计：任务存在且禁用，**实例数0**。离线门禁测试不等于真实库审计通过。
- 时区验证文件`private/58-scheduler-timezone-verification.json`仍不存在。先前只证实B系统Asia/Shanghai、+0800，Node TZ为空；未证实调度库实际时区。门禁不得伪造。
- 本机PID核对：15433隧道16892、5080 API14708、5174 Vite17328均存在且命令匹配；仅此时点证据。当前不据此声称重新HTTP/视觉验收。

#### 失败10项及恢复线索（只读日志所得，本次未修复）

| 接口 / 名称 | 青龙任务 / 实例 | 最新错误 | 此实例完整发布scope数 | 下一次要核对 |
| --- | --- | --- | --- | --- |
| 019 查询订单详情 | 59 / 3450 | exit137，Killed | 0 | B资源/终止原因、父实体读取放大、详情依赖路径 |
| 021 查询订单发货信息 | 61 / 3451 | exit137，Killed | 0 | 同上，不认定一定OOM |
| 022 查询订单费用明细详情 | 62 / 3452 | exit137，Killed | 0 | 同上，不盲目提高并发或重启 |
| 058 Feedback | 95 / 3448 | UPSTREAM_ERROR | 0 | 官方GET数组编码示例 |
| 061 财务利润分析-分摊记录 | 98 / 3449 | UPSTREAM_ERROR | 0 | 同上 |
| 066 采购/到库成本分析 | 103 / 3447 | PAGINATION_INCOMPLETE | 52 | 源total/空页/游标与请求范围；保留已完整scope |
| 093 查询产品详情 | 121 / 3459 | OperationalError | 1290 | B→A隧道/DB连接/超时；当前未定位具体底层错误 |
| 147 物流-查看费用 | 158 / 3480 | RESPONSE_ARRAY_REQUIRED | 3 | 原始响应类型及合法空值，不能一律改成[] |
| 148 发货单-查看分摊费用 | 159 / 3481 | RESPONSE_OBJECT_REQUIRED | 85 | 同上，确认源是否允许null/数组及参数差异 |
| 168 查询销售回款分析 | 178 / 3497 | UPSTREAM_ERROR | 0 | 只读取已存上游code/messages再判断 |

058/061已知三轮：query JSON字符串和重复参数均40004“marketIds类型错误”；GET JSON body则40007“page/pagesize为空”（batch21681/21682）。已恢复query并显式`GET_ARRAY_ENCODING_UNVERIFIED`阻断，不继续试探传法。063过去超时后提高单接口timeout到180秒，当前在运行，不能宣称修复完毕。119POST JSON已由旧成功实例和契约证实，不再是未决编码问题。

### 3. 已经改过的文件与落地位置

以下是新工程源码/工件核对清单，不是假称Git diff；新根没有.git。本次新写/重写仅四份docs，以下实现变更发生在此前获准工作中。

| 文件/目录 | 已实现内容及部署边界 |
| --- | --- |
| `backend/Program.cs`、`Modules/ModuleCatalog.cs` | 注册五模块查询，Development/回环/私有代理密钥；没有生产认证 |
| `backend/Infrastructure/ReadQueries.cs`、`WorkbenchDbContext.cs` | 参数化只读SQL、decimal/null封装、EF/Npgsql映射 |
| `backend/Modules/ShopListingQueries.cs` | 店铺/Listing筛选分页、选项/单条/父组、AFN/MFN库存、enriched属性 |
| `backend/Modules/AdvertisingQueries.cs`、`AdvertisingDetailQueries.cs` | 活动分类/概览趋势/比较、各明细、来源覆盖；完整旧功能仍缺 |
| `backend/Modules/AdvertisingTermQueries.cs`、`SimulationRules.cs`、`ReportingContracts.cs` | 全局词/只读模拟、规范化整词联合移除、单ASIN关联限制和指标契约 |
| `backend/Modules/SalesQueries.cs` | salesAnalysis / productAnalyzeMultiIndex两个独立来源，不混补字段 |
| `backend/Modules/DataQueries.cs`、`CollectionQueries.cs` | 114数据集受控浏览；阶段状态；固定窗口start仍硬性拒绝 |
| `backend/Modules/BasicDataEndpoints.cs` | 旧新项目预览实现仍在磁盘，但Program已不注册；别误改这里以为影响运行接口 |
| `backend.tests/Program.cs`、`Yfn.Workbench.Checks.csproj` | 15项离线计算/边界检查 |
| `frontend/src/` | Opus批准v1.1完整树：views33文件、components40、api10、types7、composables5、stores4、styles2及config/router/utils；不是原BasicDataView空壳 |
| `frontend/src/i18n/en.ts`、`zh-CN.ts`、`index.ts`，`src/main.ts`、`utils/format.ts`、`index.html` | 604中文键、保留插值/结构，Element Plus中文与格式入口；不回传中文到子代理 |
| `frontend/package.json`、`tsconfig*.json`、`tests/` | Sonnet测试与构建；原Vite私有代理保留，无新增商业依赖；`tests/parent-integration.ts`仅父代理真实只读联调 |
| `docs/frontend-design/` | 已集成批准版9份英文文档；不能用R未完文档覆盖其版本含义 |
| `collectors/raw_contracts.json`、`raw_scope_decisions.json`、`raw_plan.py` | 105只读白名单、排除/限流来源、分页/日期/依赖/输入校验；058/061显式阻断 |
| `collectors/raw_collect.py`、`raw_coordination.py`、`yfn_raw.py`、`tunnel.py` | 独立接口锁/端口、认证短锁、完整raw/实体头/阶段续采、allowlist、Linux父进程死亡清理；已上传B |
| `collectors/raw_runtime.json` | 本地授权阶段模板，**不是B当前实际scope的可靠副本**，不能重新整包覆盖 |
| `collectors/collect.py`、`contracts.py`、`yfn_collect.py` | 原10族实现保留；collect.py本地schema3兼容不代表B51/52已重新上传/运行，当前不跑它们 |
| `collectors/reporting_project.py`、`yfn_project.py` | B194：既有raw→规范报表，页级executemany、市场范围校验/警告、currency来源 |
| `collectors/listing_attributes_project.py`、`yfn_listing_attributes.py` | B196：从原batch/raw_path补费用/尺寸重量，保留单位与未知；4095完成 |
| `collectors/phase_audit.py`、`yfn_phase_audit.py` | B197已上传但未真实运行；阶段范围/分页元数据/完成标记检查 |
| `collectors/check_raw_contracts.py`、`check_raw_coordination.py`、`check_reporting_projection.py` | 离线请求/锁/认证缓存/编码/金额映射检查 |
| `database/migrations/0001...0006` | 均历史已执行：三层基础、139raw、报表事实/视图、最小mart权限、数据浏览函数、Listing属性。schema_version仍3，004—006未递增，禁止重放 |
| `deploy/local/start.cjs`、`stop.ps1`、`frontend/vite.config.ts` | 本机预览/隧道/私有代理与归属校验；不当作A/B重启命令 |
| `tmp/25-build-raw-contracts.cjs`、`31-readonly-scope-audit.cjs` | 文档→契约/筛查生成，保留用户决定；25不重置runtime |
| `tmp/58-phase-controller.cjs`、`58-phase-setup.cjs`、`58-check-phase-controller.cjs` | 本机阶段管理器/部署/离线门禁；41已被替代，不再并行运行 |
| `tmp/51-adapter-integration.mjs`、`53-build-zh.cjs`、`53-zh-translations.json` | 只读真实适配器校验、中文键生成；不新增布局 |
| `tmp/33...63`各txt/cjs、`tmp/ssh-inspect/*` | 历史分步执行证据，不能按编号一键重放；如未列脚本状态不清先读txt/私有receipt |
| `private/` | 凭证/进程/青龙任务映射/runtime/日志/回执，不能上传；恢复时只输出计数和安全错误 |

### 4. 前端设计链与故障保存

- 已完成workflow `16334935-9116-497b-9725-1d05e338071f`；规划run `fddd738b-125e-49c6-b527-2e4d0b617074`；Opus设计 `059099dd-537d-419f-b69d-f8c3dcc9401f`；Sonnet实现 `582b7f15-c721-4165-9cba-a0206971298b`；Opus复核 `8261e7e3-ac00-4772-8192-c563672202d9`。
- 旧功能补齐两次429，最新workflow `f4b25a20-2b93-499e-8f37-a0b3006a2ad6` / Opus run `d311387e-df2d-423e-b12d-718f9b34da51`。本轮未探测或续接。mission `3836ebd8-9f02-47ff-9f0a-3806ea72e569`。
- 英文隔离区`tmp/claude-workspace`映射R；168工件清单`private/opus-parity-429-manifest.json`，重试差异`opus-parity-retry-429.json`。部分补齐改动尚未完成，不进入主前端。没有Git/worktree分支可供自动回滚；原前端备份`tmp/frontend-before-opus`保留。
- 旧广告缺口：关联商品ASIN多值选择、selected＋7/14/30日期对比（同一主期身份集合）、预算利用率、搜索词无targetId的选择/模拟UI。后端已部分修语义，但前端旧版仍可能拒绝这些可模拟项，不能以29项契约通过掩盖业务错配。
- 所有设计变更继续由指定Opus决定；规划/实现代理只英文沟通。新一轮暂停优先，未经继续授权不得恢复子代理，也不得改用其他渠道/模型。

### 5. 哪些测试通过，哪些没跑

**本轮是文档交接，没有重新跑任何测试。以下是已存在的证据，按验证层次区分。**

| 检查 | 已有结果 | 证据 / 局限 |
| --- | --- | --- |
| 主前端typecheck、typecheck:tests | 通过 | `tmp/integrated-typecheck.log`、`integrated-typecheck-tests.log` |
| 主前端离线测试 | 153/153，fail0 | `tmp/integrated-test.log`；synthetic非浏览器 |
| 主前端Vite build | 通过 | `tmp/integrated-build.log`；构建非视觉验收 |
| .NET build | 通过，0警告/错误 | `tmp/backend-final-check.log`及63更新命令结果 |
| 后端逻辑 | 15项通过 | `tmp/backend-offline-checks.log`、backend.tests；无DB/ERP |
| 前端实际parser接真实API | 29/29通过 | `private/51-adapter-results.json`，日期2026-08-24；不覆盖半年/全部状态/全旧功能 |
| raw契约与请求规划 | 105契约/160合成请求通过 | `tmp/31-readonly-offline-check.log`及后续62/阻断修订测试工具记录；编码真实失败仍保留，不用离线通过作证明 |
| 接口锁/认证短锁/GET结构 | 模拟检查通过 | `collectors/check_raw_coordination.py`；没有Linux真实并发负载证明 |
| 阶段控制器 | 离线门禁/失败阻断/12并发/91补采计划检查通过 | `tmp/58-check-phase-controller.cjs`；197真实审计0次，半年切换/enable未端到端跑 |
| raw→报表 | 9610批真实加工exit0，0失败 | B194/3427，本轮GET读取日志汇总；仅该有限集合 |
| 既有Listing属性 | 4095条加工成功，ERP0 | B196/3429；属性不等于源数据本身全有值 |

明确没跑/没完成：浏览器和响应式视觉、全旧功能E2E、完整105接口语义验收、60日阶段审计、半年补采、自动恢复定时、调度器时区证明、负载/峰值内存/大量数据查询、正式认证/权限、安全生产验收、全库备份restore演练、公网部署和桌面包。本轮不为文档补证而运行这些。

### 6. 尚未说完整的重要发现与隐患（事实、推测分开）

1. **订单详情可能存在严重内存放大，尚不是已证明根因。** `raw_collect.parent_records()`对entity_head每实体联回整页`payload::text`，同一大页可能重复返回多次；普通`conn.execute`不是命名服务端游标，还会在详情循环维护所有请求的`seen`集合。019/021/022同时遍历大订单集合，均exit137/Killed且0scope。应先查B资源/终止来源，再考虑按页流式读或只取目标实体；不能仅凭137断言OOM或一味调大并发。phase_audit也复用这个父读取路径，未来审计有同类风险。
2. **阶段“成功”检查有边界。** 审计检查预计scope/完整页编号/HTTP200/业务200/标记；009/028只检查已发布批次存在，未重新证明20站点覆盖；无逐行源总量/财务口径终审、未必能发现上游只保留部分历史或合法空数据。未运行197前，不能称自动60日→半年→定时已验证可靠。
3. **续采跳过scope只认phase，不认契约版本。** 修改筛选、数组编码、分页或字段策略后，同phase已发布scope会被跳过。故不能认为上传修复后全阶段自动纠正；必须评估哪些成功scope需要新修复批次，而不是全部重采。
4. **完成标记“最新连续日”仍需核实。** 上层首次入库后补旧半年的`latest_complete_day`设计防回滚，但启动于旧代码的进程写标记时可能没有新字段。月交界复用、详情复用和长时间中断后的缺口补齐仅离线验证，恢复前要检查实际标记版本。
5. **raw增长与清理未闭环。** entity更新旧页可能仍承载有效实体；同日同scope最新页能替换，不代表可删所有旧raw。失败批次/重复entity历史增长，未评估半年容量/磁盘；没有删除授权。
6. **后台控制器在Windows本机，不是青龙内的常驻编排。** 本机关机/进程退出会停止后续提交与审计，但青龙在途可能继续；无原生会话唤醒保证。当前暂停交接没有终止它，文档必须明确；将来恢复先读取回执/实例，不能启动两份管理器。
7. **进程加载与磁盘代码可不同。** 58源码在启动后有过修订，内存不会自动热更新；B各任务也加载各自启动时源码/runtime。最新契约已明确blocked的058/061不会再请求，但其他新增门禁需恢复时核对在跑管理器是否加载。只看文件存在不能证明运行行为。
8. **原始层准备不等于完整规范层。** 139raw表里105当前选中，规范报表仅部分广告/销售/基础；其他供应链raw暂只有数据浏览。194现在成功结束，后续raw不自动投影，前端会比原始采集滞后；恢复cron本身也没有自动恢复常规加工任务。
9. **状态/标识/覆盖有待语义复核。** `source_id`从通用id映射可能不是真正adId；部分状态时间用published_at而不是源观察时间；详情覆盖将SP/SB/SD某些族共同计算，SP详情可能被无关SB/SD缺数标partial；某些自动/手动枚举尚须真实源值对照。29项parser通过不会发现这些语义问题。
10. **页面仍不是旧功能全量替代。** 多ASIN选择、预算利用率、搜索词历史比较仍受Opus阻塞；固定窗口采集按钮的服务器能力始终false/Conflict，即使补采结束也不会自行变成可用。必须继续实现后才算旧功能全部搬完。
11. **规模与安全边界不能省略。** 广告/销售/词分析有全结果入C#内存再分页，大半年可能慢/高内存；数据浏览的source敏感业务字段可在本机授权环境显示，但正式角色/遮罩策略未实现。当前Development私有代理密钥不是用户登录权限，不能公网部署。
12. **迁移编号和版本号不同。** 0004—0006已执行但schema_version仍3；不能用version3判断这些对象不存在，也不能全量重放0001—0006。后续要核对实际对象/执行日志，另起迁移处理。
13. **旧模块目录路由仍可能过时。** 本次只读核对Vue真实路由为`/advertising/campaigns`与`/advertising/terms`，而后端ModuleCatalog里仍有`/ads/campaigns`旧提示。首页重定向走真实Vue路由；本轮仅修正文档，不改模块目录代码。恢复时检查该API是否被调用，不能用SPA任意路径返回200证明路由存在。

这些是恢复时待解决的事实/风险清单，本轮没有顺手改实现；失败来源没有足够证据时只写假设。

### 7. 下一步（待用户允许继续，按依赖推进）

1. 重新读取最新PROJECT_STATUS、58状态/进程、青龙实际实例；确认这次用户是恢复开发还是也要停止/恢复后台。不要因老授权直接run/enable。
2. 优先调查订单三详情137和父集合内存放大，分别拿058/061官方GET例子、066分页尾页、147/148合法空响应、093连接和168业务消息证据；修复只针对已确认问题，上传回读后仅续跑受影响范围。
3. 控制器若已terminal，明确核验失败历史/修复版本/baseline/phase后受控恢复，不删除state。不把87退出成功当阶段审计通过。
4. 真实197审计通过后再补半年；先解决其父读取/标记局限；再次审计后，调度时区仍需实证。缺证据保持禁用，不伪造verified。当前本轮不运行审计。
5. 对194完成后新增raw设计最小可用加工衔接，保持所有加工在B，不让API扫源入库；核对表行/币种/来源/日期后补实际E2E。
6. 指定Opus渠道恢复且获继续授权后，从最新失败run同协议恢复英文补齐设计；批准后再由Sonnet填业务/测试并由Opus复核，保留主前端中文与既有代理配置，不整树盲覆。
7. 完整旧功能核对后再做用户允许的浏览器/响应式/性能/部署验收；未完成项保持明确，不以占位/禁用按钮冒充功能。

### 8. 快速定位与禁止误操作

- 当前105列表：`collectors/raw_contracts.json`；排除依据`raw_scope_decisions.json`和`docs/用户排除接口原文.txt`。禁止恢复34项或操作接口。
- 当前首采/实例基线：`private/58-phase-controller.json`；本机进程`58-phase-process.json`；实际B配置查看已部署回执，不直接上传本地`raw_runtime.json`。
- 已成功任务/失败/原始批次分开看；后台可变化，本节是2026-10-24 09:21—09:23快照，不反复轮询刷文档。
- 新本机预览`deploy/local/start.cjs`/`stop.ps1`，使用前必须获继续授权并核对归属；不要重启A/B，主前端源不从未完R复制。
- 秘密和完整日志仅private，别把回执或业务样本发给子代理/公开文件。复用已有凭证，不需要再让用户发账号密码。

**本轮完成的是交接文档，不是87接口全量语义验收、半年数据、定时恢复或完整前端交付。**

---

## 以下为历史过程记录（以本节及用户最新要求为准）

## 最新续接 · v1.1已本机集成，阶段队列在途，Opus补齐受429阻塞

### 先看这些，不要按下方历史记录重放
- 当前前端http://127.0.0.1:5174/，API5080，本机隧道15433；private/local-runtime.json为进程回执，任何停进程先验证命令。63步骤仅更新API（PID14708为历史），旧5081已停止。没有浏览器/视觉/公网/桌面发布验收。
- 主前端集成的是Claude Opus已批准v1.1，Sonnet实现、Opus复核3个LCR后父代理仅中文化604键/接API/时区逻辑。原frontend备份tmp/frontend-before-opus。主frontend不是R当前未完补齐版本，**不能直接把R最新src覆盖过去**。
- v1.1实际证据：typecheck、typecheck:tests、153测试、Vite build通过；backend build0警告，backend.tests15逻辑检查通过；tmp/51-adapter-integration.mjs以主frontend适配器对5080跑29项真实数据查询均通过（日期2026-08-24）。完整半年/所有功能/性能不据此宣称。
- 老广告复查发现4项遗漏：ASIN关联活动选择（多ASIN需明确选）、搜索词selected+7/14/30历史比较、每日/期间预算利用率、搜索词按组+规范化整词联合移除（不要求targetId，target移除仍按family+ID）。英文R:/LEGACY_PARITY_ADDENDUM.md已交Opus；后端已修正联合移除/空集合0、单ASIN关联约束，多ASIN暂422不猜选。前端相应增补仍未完成。
- 指定渠道claudezhongz/claude-opus-5-5连续429，先workflow815b99eb-2187-413b-9eae-e0e352e58b09/run8253c4b9-6908-407c-a96a-27d183a70969，恢复后最新workflow f4b25a20-2b93-499e-8f37-a0b3006a2ad6/run d311387e-df2d-423e-b12d-718f9b34da51仍429并终止。停止重试，不换渠道/模型/前台CLI，不让Sonnet/主代理代设计。部分168文件清单private/opus-parity-429-manifest.json，重试仅parity-workflow.js有变（private/opus-parity-retry-429.json）；R无Git。渠道恢复再从最新run续接，同协议单workflow/英文。

### 采集与阶段管理
- 旧44任务全禁用无在途。当前105只读业务+认证，34排除/所有28操作接口不恢复；009/028已发布20/4095复用。本轮首采103项，阶段initial-60d-2026-10-23，2026-08-24—2026-10-22；半年段2026-04-23—2026-08-23尚未开始，所有独立cron仍禁用。
- **58管理器取代41**：tmp/58-phase-controller.cjs --watch，权威private/58-phase-controller.json、日志同名.log；回执private/58-phase-process.json（最近PID5760仅历史）。41进程已停，41状态仅UI兼容副本，不能另启动41。管理器只管OpenAPI，所有采集/加工/审计在B；每180秒核对、最多12业务并发、真父依赖完成后启动、超时unknown先对账、不盲重跑。
- 58全103成功后才运行B197 phase_audit，逐一检查105范围/完整分页/发布/完成标记（009/028复用）。成功才切半年91个需补任务，复用最新资料/纯快照详情/交界完整月；再审计完整才可恢复106cron。恢复另需private/58-scheduler-timezone-verification.json；**此文件未创建，调度器时区尚未证明，绝不能伪造verified**。B198/199只读检查：系统Asia/Shanghai+0800、Node TZ空；调度源码只发现类型而非实际时区。门禁保持。
- raw_collect支持phase_id跳过完整scope、reuse_phases、latest_complete_day防止半年旧段覆盖后续缺口；entity_head较旧业务日不覆盖新指针。未来日常删除旧scope仍仅新接口页表，无旧库清理。生成器25不覆盖runtime。实际服务器runtime来自private/41-runtime-deployed.json/后续58回执，源码runtime仍首波模板，不直接上传覆盖当前allowlist。
- 058 Feedback和061分摊记录最新失败已明确阻断GET_ARRAY_ENCODING_UNVERIFIED：query JSON数组/重复参数均40004 marketIds类型错误；GET JSON body则40007 page/pagesize缺失（batch21681/21682）。不再试探重跑，transport_overrides改回query并blocked，已上传回读。需要官方GET数组示例。058实例3438/3443/3448、061 3442/3449历史证据留raw；不能把最后一轮已配置称成功。
- 063财务利润分析先成功2scope/137行后TimeoutError，单接口timeout调180秒，phase已发布scope自动跳过；已重排待空位，实际结果看58状态。不要重跑其他成功接口。

### 数据库与加工
- 0001—0006均已执行，core.schema_version仍3（4权限、5受控浏览、6属性增量不再升版本）；新建139raw保留（105当前范围+34闲置），旧20/4095未改。005目录105raw+4core+5mart，共114允许数据集；reader只限定函数执行，无直接raw权限。
- B194 yfn_project.py从已发布raw投影广告/销售，源码reporting_project.py，当前实例3427使用批量executemany、销售范围外行只留raw/core跳过带warning；该有限pass仍在跑，结束后新增raw需再投影，尚无自动常规定时加工。首次InsufficientPrivilege已补0004；停止3414后OSError，195检查端口已空且matchedOrphans0，不能断言孤儿根因；tunnel.py新增Linux PDEATHSIG，16990加工端口独立。
- B196 Listing属性加工成功4095行/ERP0；0006+mart.listings_enriched补费用/包装尺寸重量，单位3497条inches/pounds、598缺失，AFN/MFN修正库存映射。未重跑Listing，未复制历史快照。
- 后端现模块：ShopListingQueries、AdvertisingQueries/DetailQueries/TermQueries、SalesQueries、DataQueries、CollectionQueries、SimulationRules、ReadQueries。固定窗口采集动作在首采/补采期间拒绝，不伪造成功；定时恢复后该动作仍需补实现，不能称全功能已完成。
- 剩余后端核对：大范围查询性能/SQL分页、来源键与产品adId映射、状态时间/预算日来源、所有广告旧功能/币种和缺数边界。当前29测试是响应契约非全面语义验收。

证据见tmp/33—63各步骤txt、private回执、docs/frontend-design和最新PROJECT_STATUS。未提交Git，未新增商业依赖，未对旧项目写代码，未调用ERP操作接口。

---

## 后续确认 · 两GET接口停止试探，Opus同渠道恢复仍429

- 058/061 GET JSON body真实验证也失败，batch21681/21682返回HTTP400/code40007分页必填为空；前两种query数组返回40004 marketIds类型错误。已改回query并将GET_ARRAY_ENCODING_UNVERIFIED加入两契约blocked，三层失败证据保留，不再试探重跑。raw_scope_decisions与raw_contracts已上传回读，160请求/协调/阶段门禁离线测试通过。063timeout180秒已上传，待空位恢复；同phase跳过已成功scope。
- 最新管理器仍为58，回执private/58-phase-process.json（最近PID5760仅历史），2026-10-23T19:27Z快照：30 done、11 running、1 launch_requested、59 pending、2 failed；全部旧44禁用、新业务cron未启用。phase仍initial60d，半年未开始。197审计不因exit0自动忽略058/061；调度时区verified回执未生成。
- Opus同协议恢复workflow f4b25a20-2b93-499e-8f37-a0b3006a2ad6/run d311387e-df2d-423e-b12d-718f9b34da51仍429，已明确停止重试，不换渠道/模型。清单核对只parity-workflow.js因父代理恢复准备变更，未产生新设计源码；详见private/opus-parity-retry-429.json。R未完补齐版本不可覆盖已集成v1.1。
- 63本机API-only更新后29真实适配器检查再次通过；源码修正含AFN/MFN库存/既存Listing属性、搜索词全组规范化移除、单ASIN关联约束及缺少多ASIN选择时明确422。15后端逻辑检查通过；未浏览器/视觉/性能验收。
- 当前有后台首采和194既有raw加工；离开交互不代表整项完成。恢复时先检查58进程/状态及实例，不能重复启动41/58或重采009/028。

---

## 最新执行 · 旧已停，新60日首采进行中，Opus骨架已完成

- 最新用户授权：停旧44采集；新按单接口手动近60完整日→补半年→确认完整后定时。阶段initial-60d-2026-10-23，2026-08-24—2026-10-22；下一段2026-04-23—2026-08-23尚未启动。旧44全disabled且无在途；39旧投放在停用前自然exit0。
- 105只读查询范围不变，009/028已完成不重跑，故本轮103业务。001认证成功，012汇率完成2718记录，094产品列表成功；SP7+070/072与其他接口由本机tmp/41-manual-dispatch.cjs --watch最多12并发提交，业务仅B执行，cron全部禁用。PID回执private/41-dispatch-process.json（4424仅历史），状态private/41-dispatch-state.json；不盲重跑failed/unknown。
- 040首实例3396因短页77/count100无extObj误判游标失败，已修复raw_plan短页结束/满页数字字符串游标，3398重启发布；失败批次仍留raw。119旧契约JSON+旧24实例3279/15请求成功证据，已改encoding=json解除blocked。
- runtime已开启且按allowlist控制，实际服务器配置private/41-runtime-deployed.json，含20站点关联4仓库；代码模板collectors/raw_runtime.json只列首波，勿直接上传覆盖在途范围。生成器25不再重置runtime。phase写raw scope，重启跳过完整已发布scope；较旧补采不能覆盖较新entity_head，未来阶段需要重新核对月份交界/详情集合/完成标记，不自动开启定时。
- A已执行0003：core.reporting_batch/reporting_ad_daily/reporting_sales_daily和mart对应+coverage视图；schema3。0004只补collector USAGE mart/SELECT mart.shops，未升版本。raw_collect已兼容2/3，旧collect本地兼容3但未重新上传（原51/52不跑）。
- B新增194手动raw加工（无ERP），首次InsufficientPrivilege已修复，实例3414在跑；070因超范围市场行失败，已本地改为raw完整保留/core跳过超范围行并记warning，但该修订尚未上传到194在途进程，待结束再上传重跑失败部分。005数据浏览函数迁移已写未执行。
- 前端严格claudezhongz英文：R:映射新根tmp/claude-workspace，隔离英文输入FEATURE_EVIDENCE.md；只有Sonnet/Opus且禁继承中文上下文。Sonnet PRD-litev/content schema/checklist完成122验收ID/119功能行。Opus设计三概念选C1，DESIGN_APPROVAL.md绑定tokens/map/responsive/skeleton，已完成（run059099dd-537d-419f-b69d-f8c3dcc9401f），Sonnet实现正在运行；主前端尚未合并。
- 当前工作流16334935-9116-497b-9725-1d05e338071f，mission3836ebd8-9f02-47ff-9f0a-3806ea72e569。先前规划两次因文档门禁commands-run失败，修正none后通过；Opus默认30m超时，保留84文件清单并resume同模型2h后完成。不得换渠道/主代理设计。所有子代理指令/反馈/资料/返回全英文，不能发送中文路径。
- 主代理后端本地正在编写ReadQueries、ShopListingQueries、ReportingContracts、AdvertisingQueries、DataQueries；Program已切新ShopListingQueries并注册广告。dotnet build输出到tmp/api-build成功，不能覆盖在跑DLL21004；尚未重启/HTTP验收。广告比较/过滤/大范围性能需继续核对；DataQueries未注册，0005未执行。不能把编译过说五模块完成。
- 命令证据33—44各txt/私有回执；新阶段完整/半年/定时/完整前端均未完成。

---

## 最新续接 · 操作类一律排除＋64点名筛查，105查询/106任务

- 用户明确所有操作类不需要，另列64接口排除。已完整保存docs/用户排除接口原文.txt，189参考接口逐项匹配64项（37查询/27操作），另外013修改汇率设置也排除；共28操作接口全部不进入采集。原105保留查询路径与源文档对齐，19详情父依赖均完整。
- 当前105查询＋001认证=106独立任务；从前136查询再移除31，累计原139中34闲置。青龙34对应任务标排除、@once并禁用；其余106原ID/排程/禁用状态不动。全部140历史独立记录实例0、runtime=false、53废弃禁用。数据库139物理表保留，未连接A/无迁移/无清理，不重跑店铺/Listing。
- 修改raw_scope_decisions（query_only＋65排除编号）、raw_contracts（105接口read_only标记）、raw_plan（运行加载拒绝操作路径、排除ID、缺失父依赖）；三文件上传回读一致。001认证仍仅支持用途，本轮未执行。082属性发现不再追查；仅119PostParam参数位置未解决。
- 离线生成器首次因新增正则转义语法错误失败，已修复后全套通过：105契约/160组合请求、操作/排除/缺父拒绝、独立锁与token缓存模拟。证据tmp/31-readonly-offline-check.log；tmp/31-readonly-scope-audit.cjs生成完整189筛查CSV。没有运行采集器或请求ERP。
- 部署tmp/32-readonly-scope-deploy.cjs，先tmp同名txt；最终读取180任务instances时超时，按回执安全重入核对成功，无重复创建/运行。最终private/32-readonly-scope-deploy.json。其他任务配置未变。
- 当前交付：docs/只读采集接口筛查.csv（189逐项性质/取舍）、逐接口青龙排程.csv（106）、接口确认与排除.md。旧30/29/26部署步骤仅历史，不可重放恢复已排除项或总串行任务。

---

## 新授权覆盖说明

本节以下为历史：用户随后授权停旧采集、新手动60日→半年→完成后定时，以及claudezhongz Opus独占前端设计。当前最新运行记录见本文件最上方；历史“禁止运行”不再阻止已授权阶段，但排除接口/不重跑已完成基础资料/不提前启用定时仍有效。

## 最新续接 · 四项限流确认、三项排除，当前137独立任务仍禁用

- 用户补充012 POST每秒2次容量2；082 POST每秒3次容量3；119、156 POST每秒1次容量1。明确不需要096/140/141。已保存collectors/raw_scope_decisions.json，生成raw_contracts.json当前136接口，保留桶类型/容量/来源，按平滑间隔限制，不实现突发。
- 已上传上述两JSON并回读一致；任务123/152/153保持禁用，改名用户排除、排程@once。其余137范围内任务命令/排程/禁用状态未改；全部140历史独立记录实例0，runtime仍false。无ERP/认证/隧道/数据库操作；不删除三张空表，不改schema2。回执private/30-scope-rates-update.json；说明tmp/30-scope-rates-update.txt。
- 本机136契约/210组合请求及接口协调离线检查通过，tmp/30-scope-rate-check.log；原请求编码事实未被POST标题覆盖：082全量attributeName来源、119旧PostParam具体位置仍待确认，只有这两项blocked。012/156限流blocked解除，但全局不运行。
- docs/接口确认与排除.md记录明细，逐接口排程CSV现在137条；原始表策略CSV包含当前范围字段（139物理表里3项已排除）。历史全部接口189项清单不代表当前选中范围，不回改旧参考原文。
- 29/26部署脚本为历史步骤，不得重放恢复排除任务或总任务。以后变更以30回执与raw_scope_decisions为准。

---

## 最新续接 · 按用户纠正拆为140独立接口任务，全部禁用

- 用户明确每接口单独任务/限流，不接受总串行主任务。B现有独立任务ID54—193（139业务＋001认证），全部isDisabled=1、instances总和0、raw_runtime.execution_enabled=false。原53改名已废弃且改@once，仍禁用；all入口移除。原52任务配置未改，本轮不连A库、不改结构/数据，不请求ERP/认证，不跑51/52或任何新任务。
- 代码：raw_coordination.py按账号+endpoint锁、同接口互斥、不同接口可并行；DB advisory锁同粒度。raw_collect.token短锁仅缓存刷新，有效token复用；业务不全局排队。B隧道端口16000+接口编号，各自日志，tunnel.py默认15432保持旧入口兼容。限流恢复各接口真实间隔，取消最少1秒的统一压速。
- 140独立排程见docs/逐接口青龙排程.csv：认证00:00，117无父依赖业务00:10起逐分钟错峰，22详情预排父3小时后（递推，最晚07:11）；不是必须等待其他接口结束。详情检查当日父完成记录并共享锁父数据，父任务在途/未就绪安全退出，不自动启动/等待父任务。首次长任务可能需要后续授权补跑详情。实际青龙时区、机器并发资源和真实上游仍未运行验收。
- 部署tmp/29-independent-tasks.cjs --deploy，先txt；首次context-mode60秒超时，读回执核对部署进程已退出/未建任务后重入；后遇OpenAPI超时，已建001 ID54禁用@once，未运行。修复本地ql-request.cjs短期内存复用OpenAPI token减少重复鉴权，按回执重入完成140任务；不盲重复POST/不run/enable。private/29-independent-tasks.json为最终回执，上传白名单六文件全部回读一致。
- 验证：213合成请求原检查通过；新增139独立锁/端口、同接口互斥、兄弟详情共享、token缓存刷新一次、all移除和语法检查通过(tmp/29-coordination-check.log)。无实际采集执行。
- 7未核实接口准确名称：012查询汇率设置（限流），082查询变体属性（全量属性名称来源），096查询团队信息（限流），119查询采购计划明细（PostParam编码），140报关资料详情（限流＋PostParam），141报关资料列表（限流），156查询STA货件装箱清单（限流）。缺口未解决，任务仍建好但全部禁用，不能当不可用接口或遗漏接口。
- 以下53总任务的历史交接仅保留过程，现已被本节覆盖，禁止恢复总串行设计或重放26部署脚本。

---

## 最新续接 · 139原始空表已建，青龙53已上传排程但禁止运行

- 用户最新授权：认可分类，推进数据库/表、脚本、上传和排程；**不允许运行**。此前对提前迁快照的纠正仍有效；本轮删去未执行草稿的复制SQL，没有迁入旧响应。
- A只读前置检查healthy/schema1/20店铺/4095Listing；随后0002单事务COMMIT，139原始实体表＋interface_catalog/current_batch/entity_head，总raw144、core12、mart12不变、schema2。新表在最终只读检查中逐张count总和0，raw发布/实体索引0。命令：tmp/ssh-inspect/24-schema-preflight.txt、23-per-interface-raw.txt、27-raw-final-verify.txt；证据private同名日志。
- 权限：collector只在新接口页表增加DELETE，旧表不增加DELETE、无DDL；raw目录只读，业务reader不读raw。没有执行任何业务DELETE。
- 新增collectors/raw_plan.py、raw_collect.py、raw_contracts.json、raw_runtime.json、yfn_raw.py、RAW_README.md、check_raw_contracts.py。139显式契约及共享引擎，另001认证私有缓存；多平台/27写命令不接入；156所属物流纳入。collect.py仅schema1/2兼容与token/sign/signature脱敏扩展。
- 本机uv已有Python3.11.17可用（先前仅PATH判断无Python的历史结论已更正），未安装新依赖；213合成请求、单日窗口、分页、事务发布失败回滚、补缺口日期、源码AST校验通过，tmp/25-offline-check.log。没有运行采集入口、没有ERP请求、没有数据库模拟数据写入。
- B上传白名单6文件回读一致；部署tmp/26-qinglong-prepare.cjs使用@once创建后disable，再保存每日10 0 * * *；任务53，isDisabled=1，instances=0，raw_runtime execution_enabled=false。原52任务的命令/排程/禁用状态未变，无run/enable；回执private/26-raw-deployment.json，命令说明tmp/26-qinglong-prepare.txt。
- 最终raw_plan月度断档补齐小改动按tmp/28-plan-final-upload.txt上传并回读，纯离线检查再次通过；GET确认53仍禁用、runtime仍false、实例仍0。没有执行入口或采集任务。
- 任务53内部串行按依赖取全部接口；00:10期望Asia/Shanghai，青龙实际时区启用前核对；禁用不代表容量/运行时长已测。初次固定2026-09-23至2026-10-22，完成后逐日滚动；主流14天，某些按旧长窗口，非更新时间单据需要回扫。
- **未完成/不能宣称全部可运行：**012/096/140/141/156限流缺依据；082全量属性名发现不明；119/140 PostParam编码未确认，合计7接口显式阻断。scope_confirmed=false、仓库范围未填。139真实返回/GET参数签名/源id唯一性/日期口径尚未实测。扩展raw未接core/mart/页面，实体旧页清理未实现。详见RAW_README。
- 用户无新运行授权前保持双重关闭；不重复建库/重放迁移、不运行53/51/52、不为了验收启动配置/认证任务。未浏览器/子代理/Git/前端发布。

---

## 最新续接 · 逐接口更新分类，建表尚未执行

- 用户已明确3基础接口及12业务分类的全量数据准备、一接口一raw表、日报逐日请求并回补、资料最新快照；排除多平台。本轮按末尾要求先核对旧逻辑并列分类，未连业务数据库、未执行DDL/采集/清理。
- 新文件`docs/原始层接口更新策略.md`和`.csv`；生成/断言脚本`tmp/22-refresh-classification.cjs`，exit0。169项=39单日历史＋41单据事件＋30最新快照＋7月度＋21依赖详情＋3跨平台冲突＋27写操作＋1认证；138表仅是候选，未创建。STA156未在12类名称中，另列物流归属问题。
- 旧上传目录完整窗口/请求/采集/仓库/runner逻辑与分页主逻辑已核对：旧18产品表现实际为salesAnalysis ASIN逐日；旧窗口主要14天；多数旧广告仍range。新需求不照抄range、按返回键删写残留或token进业务库。所有参考只读，不导入旧模块。
- 官网id596普通抓取只有loading；无浏览器授权，未实时核对网页。接口日期参数来自已有完整原文。月度查询V2某一天实际返回整月，月结算反而支持day；库龄可取历史，当前库存不能回补。
- 下一步处理少量范围冲突后完成新raw表版本迁移；清理/源对象键/单日发布范围须明确。现有店铺20/Listing4095不重跑、旧raw引用不删除。首批固定30天尚不自动扩大为全历史。

---

## 最新续接 · 恢复本地预览、数据选择表与页面布局

本节覆盖下方2026-10-23历史交接中的“当前暂停”“隧道未恢复”状态；历史事件和已确认决策仍保留。

- 用户本轮要求：先读项目要求/状态/交接，恢复本机数据库隧道，不重跑已完成店铺和Listing；给出数据表让用户选择，并同步改善前端布局。
- 已核对原隧道PID14860不存在、日志0字节；前后端实际命令归属正确后使用现有stop/start恢复。首次在Node中读取PowerShell输出时中文编码造成归属比较假阴性；未据此停止进程，改为PowerShell内部比较后两进程归属均为true。另一只读检查曾因JS路径转义失败，修正为正斜杠后通过；未修改业务或放宽身份检查。
- 恢复命令说明：`tmp/20-local-preview-recovery.txt`。启动回执`private/local-runtime.json`；本次启动返回隧道4920、API21004、Vite22948，仅供历史核对，下一次操作必须重查归属。没有执行远端命令或重启A/B。
- 实际HTTP：恢复后以及前端改动后，`/api/shops?page=1&pageSize=1`均200/total20，`/api/listings?page=1&pageSize=1`均200/total4095。不输出业务行或秘密；原隧道退出原因仍未知，没有加守护/自动重连。
- 新增`docs/首批数据选择清单.md`：10类数据/标准表/字段/用途及已采和未采状态，另列页面字段组与缺口。3—10全采或先3/4是待用户选择的排期建议，**未启动日报、未查询/更改青龙任务、未重跑51/52**。不重新确认既定20站点与2026-09-23至2026-10-22窗口。
- 前端改动：`src/App.vue`统一五模块侧导航/页头/窄屏布局；`src/modules/BasicDataView.vue`改善筛选、记录数/发布时间、固定首列/分页/错误及加载样式；`src/modules/ModuleEntry.vue`明确待接入；`index.html`更新本地预览标题。无新增依赖，未改API、数据契约、采集、数据库结构或查询逻辑。
- 验证：`npm run build`（vue-tsc＋Vite）exit0，证据`tmp/frontend-layout-build.log`；Vite提供三个更新组件及/shops均HTTP200且包含更新标记。未做浏览器视觉/E2E验收（无授权），不能把源码HTTP核对当渲染验收。
- 同步受影响状态/开发说明/源码约定/两份地图。没有Git操作、服务器前后端部署、桌面包或AI扩展。
- 最新后续指令：用户未选择“3—10或3/4”，而是要求**先列全部接口与限流，由用户选择需要的接口**。只读合并旧归档189份完整原文、新根SQLite中167篇接口文档和SDK20项静态注册，生成`docs/全部接口与限流清单.md`与`.csv`：160查询/28写操作/1认证；167项知识库限流，4项仅SDK间隔，18项未注明；4项请求方式差异明确标注。脚本`tmp/21-interface-inventory.cjs`带完整性断言，执行成功；没有安装/运行参考工程或调用ERP业务接口。环境无Python可执行程序，使用现有Node内置SQLite只读解析，未安装依赖。
- 下一步仅等用户接口选择，不继续擅自排队采集/开发；选择确定后再核对相关旧任务冲突，按真实来源补结构/映射。新增Listing展示字段先查已存raw，不能默认重采。

---

## 2026-10-23 · 新窗口接手摘要

**用户最新要求：停下实施，完成交接并同步CONVENTIONS/PROJECT_STATUS/DEVELOPMENT/HANDOFF四份文件，之后在新窗口开始。** 本轮只改这四份文档并核对已有文件/证据，不重启服务、不修隧道、不启动采集、不跑新测试。用户最新明确要求优先于历史文档。

唯一开发根：**`D:/AI项目/YFN数据工作台/YFN数据工作台-新项目`**。请新窗口直接打开此目录；旧会话工具默认cwd一直可能是`.../YFN数据工作台`，后续不要写错根。

### 接手先知道的五件事

1. **A是数据库服务器，B是青龙服务器，两台未合并。** 本地开发机又是第三处环境。
2. **Listing任务52已完成，不是在等待。** `yfn_new/yfn_collect.py --dataset listings`，实例状态1，20站点对应batch5–24全部published，4095条；用户也确认跑完。店铺51已发布20站点。
3. **30天产品表现和七SP日报没有开始**，不要把基础资料完成说成整个采集完成；其他三个页面/正式登录/AI均未完成。
4. **旧5173/8000已按用户要求停止。** 新5174/5080上次仍活着，但本机SSH15433隧道进程14860已退出，原因未查明，未重连。历史数据接口通过不代表此刻仍可查询。
5. 当前是**本机只读预览**，不是公网部署或桌面新版本。用户希望长采集后台执行、主代理同步推进独立开发，不频繁轮询/等待，也不据此调用子代理。

## 1. 我们在做什么：任务、spec与授权

独立重建第三方ERP数据中心/报表平台，旧功能保留、代码/表/脚本全新实现。五模块为数据板块、广告活动、销售表现、店铺信息、Listing信息；顺序是三层数据库→新青龙脚本→入库→完善系统→**AI最后**。所有业务采集/转换/入库（含手动）由青龙执行，.NET不另跑后台采集。

- 规则与决策：[项目要求](../../项目要求.md)、[当前状态](../PROJECT_STATUS.md)。
- 必须维护的双地图：[项目框架骨架地图](../项目框架骨架地图.md)、[板块模块地图](../板块模块地图.md)。
- 数据spec：[三层数据模型](../../database/models/三层数据模型.md)、[0001迁移](../../database/migrations/0001_three_layers.sql)。
- 工程与部署：[源码约定](../CONVENTIONS.md)、[开发与对接](../DEVELOPMENT.md)、[数据库部署迁移](../../deploy/postgres/README.md)、[采集说明](../../collectors/README.md)。
- 外部参考：https://github.com/gulixinxi/gulierp-next 。早期一位Claude Opus 5.5顾问已用全英文隔离材料讨论；不是整仓复制，也不是持续子代理授权。

已确认首批：原01/12两组20启用站点，`Asia/Shanghai`，**2026-09-23—2026-10-22**，不含今天；基础资料取当前。该窗口固定，不随新窗口日期自动滚动。日常定时/补历史细节尚未定。

用户允许直接分步骤推进已确认建设，每步先留本地txt，不反复索同一授权；浏览器/子代理/Git及破坏性操作仍需相应授权。旧资产备份后来被取消，不继续做，也不删除早先已生成的同级本地备份。旧代码/库/任务未清理，仅明确停了旧本地5173和8000。新根无.git，未暂存/提交/推送；原master推送可能触发旧生产部署。

## 2. 实际环境与数据状态

| 位置 | 已完成 | 当前限制 |
| --- | --- | --- |
| A：1Panel主机 | Ubuntu22.04.4、2核约2GiB；1Panel2.0.15、Docker27.0.3。PostgreSQL17.11容器yfn-postgres，Compose工程yfn-data | SSH创建Compose，未登记1Panel应用商店安装记录/未验证UI；未开放公网5432 |
| A：新库 | yfn_data；raw2表、core12表、mart12视图，schema_version=1 | 仅基础资料有真实数据；账号/权限应用表和日报尚未完成 |
| B：青龙 | 新目录yfn_new；Python3.11.15＋私有venv；task-scoped受限SSH隧道到A | 原44任务未修改；没有新日常采集排程；配置任务和首批任务均@once |
| 本机 | SDK10.0.402、Node24.20.0/npm11.19.0；.NET/Vue本地预览 | 新5174/5080上次活跃，15433已断；禁止公网发布 |

A持久化`/opt/yfn-data/postgresql`，编排`/opt/1panel/docker/compose/yfn-data/compose.yaml`，仅A `127.0.0.1:5432`。官方镜像固定摘要在deploy/postgres/compose.yaml。reader只读mart；collector查询/插入/更新raw/core、无DDL/DELETE/版本表写权限；admin仅部署维护。

B私有目录`/ql/data/yfn-new-private/`含collector.json、tunnel.json、known_hosts、专用私钥和venv。B专用私钥在B生成，未导出；A账号yfn_tunnel只准local forwarding至127.0.0.1:5432，无shell/TTY/密码/反向转发。B本地15432供任务使用，结束即关闭；本机15433是另一条SSH链路，使用现有A SSH认证，不要混淆。

### 已跑任务与事件

- 45环境检查、46生成B专用密钥、47首次隧道失败、48修复后协议握手成功、49隔离venv/collector账号登录成功、50安全配置ERP和范围。
- 隧道首次失败原因：A的root公钥授权文件600，目标账号不可读；精确改为644、保持root写权限后成功。不是私钥权限放宽，也没取消主机校验。
- 51店铺：batch3原始数据已取得，但按外层行数误判分页，失败未发布；修正shops计数后只重跑一次，batch4一页20站点成功。原始响应40处认证字段脱敏；失败raw保留。
- 52 Listing：20批次5–24全部成功，4095条，无需重跑；后端分页总数与最终结果一致。日报尚未创建执行任务。
- 旧41在16:30曾跑广告历史补采，未停/改；启动新SP前须查当时实例/排程，不沿用这个观察为实时状态。

## 3. 已新增/修改文件

以下相对新根；这是本窗口实际文件清单的分组摘要，不是Git diff。新文件夹最初为空，未复制旧代码/依赖/.env/.git/业务库。

| 范围 | 文件 | 已实现职责 |
| --- | --- | --- |
| 基础 | AGENTS.md、项目要求.md、README.md、.gitignore | 新根规则、授权边界、双地图入口、私有数据排除 |
| 文档 | docs/CONVENTIONS.md、PROJECT_STATUS.md、DEVELOPMENT.md、HANDOFF.md及双地图 | 本次交接仅重写前四份；双地图此前已随实现更新 |
| 数据库 | database/models/三层数据模型.md；database/migrations/0001_three_layers.sql | 10数据族契约、完整raw、规范源行、原子发布指针、mart视图；0001已执行 |
| 采集 | collectors/collect.py、contracts.py | 全业务响应/Decimal、凭证脱敏、分页/固定单日、标准映射和事务发布 |
| 采集运行 | collectors/tunnel.py、yfn_collect.py、requirements.txt、config.example.json、README.md | B任务隧道、隔离venv入口、固定依赖、无秘密默认禁用样例 |
| 必要离线核对 | collectors/check_contracts.py | 原始字段/精度/脱敏、嵌套路径、空ID、日期及店铺分页计数 |
| A部署 | deploy/postgres/compose.yaml、README.md | 固定镜像、持久化、资源参数、角色/迁移边界 |
| 本地启动 | deploy/local/start.cjs、start.txt、stop.ps1、ssh-askpass.sh、ssh-password.cjs | 本地进程与SSH链路，严格主机校验，密码仅私有管道，停止前核对PID归属 |
| 后端基础 | backend/Yfn.Workbench.Api.csproj、global.json、packages.lock.json、appsettings.json、Properties/launchSettings.json、dev.ps1、README.md | .NET10工程/锁定版本/本地运行 |
| 后端查询 | backend/Program.cs、Infrastructure/WorkbenchDbContext.cs、Modules/BasicDataEndpoints.cs、Modules/ModuleCatalog.cs | Development回环/私有代理密钥；EF keyless只读mart；shops/listings分页搜索及模块状态 |
| 前端基础 | frontend/package.json、package-lock.json、index.html、tsconfig.json、vite.config.ts、README.md、src/main.ts、src/App.vue、src/router/index.ts | Vue/Pinia/Router、五入口、仅本地代理、5174不占旧5173 |
| 前端页面 | frontend/src/modules/catalog.ts、ModuleEntry.vue、BasicDataView.vue | 店铺/Listing真实基础表格，查询/分页/刷新，其他三个模块明确未实现 |

私有文件只记路径不记值：`private/ssh.local.json`、qinglong.local.json、postgres.local.json、erp.local.json、backend.local.json、known_hosts、collection-scope.candidate.json、local-runtime.json及日志。候选范围文件名仍为candidate，**用户已确认范围，B配置已正式应用**，不要因文件名再次要求相同确认。

两个用户ZIP已解压到private/references/，共87文件，包含参考SQLite；未执行参考脚本/Skill/MCP，不是业务库。项目内SDK/NuGet在private/tools，前端node_modules/bin/obj/dist为生成产物，不是交付源码。

部署辅助脚本和txt位于tmp/，有已成功、失败和后来未执行的替代方案。特别是18-collection-config.cjs的临时变量create/remove方案**未执行**，最终用B任务50仅读原配置并选择性迁值；新运行不依赖旧目录。不要把tmp按编号全跑或当正式迁移系统。

## 4. 验证结果与证据

| 验证 | 结果 | 证据/范围 |
| --- | --- | --- |
| SSH身份与A环境 | 用户独立核对公钥；严格校验成功登录 | private/known_hosts；tmp/ssh-inspect/01–03相关txt/日志 |
| A数据库部署/结构/权限 | 容器healthy；0001成功，2/12/12，collector无DDL、reader无raw | tmp/ssh-inspect/05-postgres-create.txt、06-postgres-schema.txt；private/同名日志 |
| 批次发布SQL | 合成行发布/比率/空批替换三项t，ROLLBACK无记录残留 | tmp/ssh-inspect/07-publication-check.*；序列推进不代表业务记录残留 |
| 采集离线契约 | 完整业务字段、精度/脱敏、嵌套、缺失ID/日期；shops分页修复后通过 | collectors/check_contracts.py；无全量测试矩阵 |
| B→A链路 | B专用密钥握手及yfn_collector登录/schema1通过 | 48/49实例；private/yfn_new_tunnel_verify.py.result.json、yfn_new_bootstrap.py.result.json |
| 真实店铺/Listing | 51成功20站点；52成功20批次4095条 | tmp/19-shops.receipt.json、19-listings.receipt.json；private/19-shops.private.log、19-listings.private.log |
| 后端构建 | 0警告/0错误，最后模块状态修改后增量构建也通过 | tmp/backend-readonly-build.log |
| 前端构建 | vue-tsc＋Vite打包通过 | tmp/frontend-readonly-build.log |
| 本地HTTP真实数据 | shops20；listings4095；分页不重叠、站点搜索过滤正确；ID/金额保持字符串 | 本会话已核对，未将业务行打印/保存公开报告；API查询日志仅private/local-api.runtime.log |
| 本机访问边界 | 无密钥直连API401，跨站代理403，非法page400 | 本会话HTTP核对；不是正式多用户权限审计 |
| 停旧服务 | 确认旧根11712/8548进程树后停5173/8000，端口释放 | 用户明确授权；新5174/5080上次仍活跃 |

**未做/未通过到完成态：**浏览器视觉/E2E、正式用户登录权限、公网或服务器前后端部署、桌面打包更新、压力/性能测试、备份恢复演练、30天产品表现与七SP真实采集/指标验收、新定时更新。API启动/建表核对不等于完整业务可用。

已处理的环境问题：本机keyscan KEX不兼容，改用已有Git OpenSSH并保持指纹校验；askpass最初依赖dirname不可用改为shell路径展开；npm工具曾超时但实际安装成功，查锁文件/日志后未重复安装。SDK只做一次官方SHA512下载校验，不是源码反复哈希。

仍未解决：本地数据查询曾一次10秒探测超时，随后200约4–5秒；再之后发现15433隧道进程退出。未证明两者同因，也未证明与停旧服务有关。**暂停交接本轮没有再连服务器/查任务/跑测试，以上为此前证据。**

## 5. 接手下一步

1. 先恢复本机只读链路：核对回执、实际端口/命令和私有日志。当前start.cjs有回执就拒绝启动、无自动重连；需要恢复时按DEVELOPMENT的停止/启动流程，只处理本项目本机进程，不重启A/B或放宽主机校验。
2. 用户希望先看现有数据并逐步完善：保持/shops和/listings真实数据可查，再按反馈完善列与交互；无浏览器授权就报告未做视觉验收，不擅自开浏览器/子代理。
3. 继续确认过的30天窗口，不重新索已有凭证/站点。核对旧同接口任务后由B启动小范围产品表现/SP真实采集，依据实际返回修正契约再扩大；后台执行期间做独立开发，非高频轮询。
4. 正式登录/权限、数据板块受控raw浏览、广告/销售页面、固定青龙触发/进度接口、新定时排程均按阶段完善。AI最后，暂不搭Agent、Redis、微服务。
5. 迁移/保留策略到相应步骤再落实，不清理旧资产/历史raw或私钥，不推送旧master。每次契约改动同步模型、采集、查询与双地图。

## 6. 重要发现与未确认事项（不是额外实施清单）

- **启动成功不保证常驻健康。** start.cjs只在启动阶段看端口，无常驻监督/重连；当前15433已死但前后端还活着，health仍可能200。先定位生命周期/网络原因，不凭印象加重试守护或降低SSH校验。
- **数据不丢失与字段已规范化是两回事。** raw保留完整业务字段，但core/表格只映射部分列；负责人、库存/费用、尺寸等完整旧功能尚未全部恢复。数据板块也未实现，reader没有raw权限，不能为省事改成admin。
- **店铺页有层级计数陷阱。** total20对应内层20站点、外层只有2组；失败batch3不是缺业务数据，而是完整性校验粒度错，已经精确修复，模型同步。别将这一规则套用到所有接口。
- **尚未跑的日报不能当契约已验收。** 产品表现源ID/ASIN/日期可空，金额对象/币种/时间仍需实测；SP不同报表粒度分表，hash是源字段不是本地哈希仪式。响应createDate与请求报表日期关系要核对，缺币种不猜填。
- 产品表现接口无marketId请求过滤：目前设计raw保留完整账号返回、core只发布批准站点。若实际账号可见范围超过已确认业务范围，应先核对授权/可用过滤，不能悄悄扩大采集或裁剪raw掩盖；该接口还没运行。
- 原始/标准历史批次目前保留，只有published_batch决定当前展示，没有自动清理。日常重采会增长占用；2GiB服务器的持续容量未经验证，不能现在承诺无限版本。
- **性能假设尚未验证：**采集publish当前逐行INSERT，经跨机隧道可能增加往返耗时；这是从代码看出的潜在因素，不是已测根因。数据查询也有计数/coverage多次SQL往返。用户反对额外优化，先有证据再做受影响的最小改动。
- 新采集文件锁/数据库锁只协调新工程，不覆盖旧MySQL采集。旧41状态需重查；旧44任务没有停用，新日报不应与它们盲目并发抢同接口限流。
- 从文档/代码识别出的限制需交给下一步：空字段或未核实结构会阻止发布而保留raw；错误消息有意只报安全代码，不要为调试打印全配置、上游认证响应或SQL参数。
- 本地Node代理密钥只保护可信本机预览；不是账号系统。当前允许读取业务数据的端点不得直接改绑0.0.0.0发布，正式用户/数据权限和部署入口还未做。
- 开发说明/状态反映最新停旧/断隧道事实；某些临时脚本txt或历史日志仍记录“旧5173保留运行”，那是当时操作，不覆盖用户后来停旧的要求。地图/页面是能力说明，不是实时进程状态。
- 更完整接口原文仍在旧归档，未全部迁入新根；模型已整理核心契约，但后续新增字段需要原文时应只读核对，不恢复缺失文件或依赖旧运行工程。

新窗口无需重做基础建设。先读[状态](../PROJECT_STATUS.md)和[开发与对接](../DEVELOPMENT.md)，等用户的新指令，再处理本机隧道及后续功能。

## 2026-12-18 整理前全文

# 交接（只放未结工作）

> 已完成的事项和历史过程见 [归档](./archive/2026-12-HANDOFF.md)（2026-12-09 前全文原样）。2026-11-09 以前的条目多为本地版，或已被后续发布覆盖的"视觉 / 真实使用待验"，未逐条复核，统一留在归档，需要时按模块查。做完一项就删一行，不追加流水。

## 等用户确认或试用
| 事项 | 还剩什么 | 证据 |
|---|---|---|
| 工作台细节修改 10 条（12-17，已云端） | 重新登录[正式站](http://42.194.143.38:18080/overview)看：分布卡运营选择框与绿色、销售表现一行布局、售后综合可视化、各页「!」、旧 Agent 菜单入口。回退见发布记录 | [发布](release/workbench-details-20261217/RESULT.md) |
| Hozelock 采购订单生成器（12-16 第四版「流程图」标签已上线） | 重新登录后看第 4 个标签「流程图」：两种视图、筛选、打印是否正常。试改一个 SKU 的授权费，看「手动」标记、总价和「恢复比例」，再做一单核对 Excel。用真实密码登录（重装后需重新登录），看生成器缩略图与 5 列、价格表行内改价和配件格图片，试做一单并用 Excel/WPS 打开核对。停用：服务器 `sudo systemctl disable --now hozelock-po` | [安装回执](../tmp/hozelock-po-20261215/server/04-install.json) · [外网验收](../tmp/hozelock-po-20261215/server/05-verify.json) · [工具说明](../tools/hozelock-po/README.md) |
| 经营 Agent、登录和库存 | [正式站](http://42.194.143.38:18080/) 需重新登录。浏览器视觉、设备操作、真实模型与断线续聊待验。HTTP 传输未加密 | [云端回执](release/inventory-stages-20261216/RESULT.md) · [本机验收](agent/经营库存合并验收-20261215.md) |
| 库存分段与采购历史 | 下次日采核对 121 是否取到 129 额外提供的 11 张订单详情。查清 12-15 样本 72 款的同期单号、收货时间、渠道权限、状态、创建日及 116 非空分页。核查国内整页对账约 6 秒耗时，验收正式页面桌面和窄屏。保留全站测试待查项。5 次列表和 12 次详情（含旧单）已用完，半年补数未执行，原范围 2026-06-15 至 12-15 | [发布](release/inventory-stages-20261216/RESULT.md) · [分段验收](agent/库存分段本地验收-20261215.md) · [缺单](../讨论组/库存采购在途-20261215/缺单与库存分段核验.md) · [补数条件](agent/经营库存合并验收-20261215.md) |
| 全站首查提速 | FBA 当前选项已上线，继续测浏览器首查，再处理出单时间与广告。采集健康区独立优化。总览 Redis 继续观察实际复用和首次出数 | [三方结论](../讨论组/全站提速与Redis-20261215/总结.md) · [35 个视图](../讨论组/全站页面提速-20261215/提速方案.md) |
| 蓝色工作台 | [云端](http://42.194.143.38:18080/) 待真实账号复核总览到销售、汇率与详情。利润率只筛当前页 | [回执](release/blue-order-20261212/RESULT.md) |
| 出单时间分布 | [云端 v2](http://42.194.143.38:18080/sales/order-time) 待登录后复核排版、提示及抽屉。促销参考日期覆盖 2025–26 年，后续需补 | [发布核验](release/blue-order-20261212/RESULT.md) · [回滚](release/blue-order-20261212/09-rollback.txt) |
| 经营分析看板（12-14 已上线） | 用真实账号登录看 [云端页面](http://{{R_IP_65l6jiwupaatijdhri4nzrvvde}}:18080/overview/business-analysis)（手机 + 桌面）；12-15 06:45 后确认青龙任务 129 首次定时运行成功 | [发布结果](release/combined-ba-20261214/RESULT.md) · [回滚顺序](release/combined-ba-20261214/00-order.txt) |
| 业绩管理改版 + 每季本组名单 + 首页双列速览卡（12-10，已云端） | 云端已切换至 `performance-roster-20261210T1002Z`（回环接口与公网 15 静态块核验通过）；待登录后试用页面视觉、名单增删与保存目标 | `docs/release/workbench-performance-20261210/00-order.txt`、`tmp/workbench-performance-release-20261210/06-public.json` |
| 03-ASIN分析 Skill v3.0.0（12-09，本地包） | 看真实报告确认格式；已知限制：国内库存 / 去年同期 0 行、在途无到货日、历史回放仅作参考 | `tmp/ASIN分析完整迭代-20261208/verify-run-20261209-r2.md` |
| 广告采集 `nextId` 修复（12-08，已云端） | 刷新页面看视觉；领星 11-16 新增的 9249 / 9250 两个接口未接入 | `docs/release/collector-ads-nextid-20261208/RESULT.md` |
| 国内仓 147 加入采集（12-03，已云端） | 视觉未验 | `docs/release/collector-warehouse-147/RESULT.md` |
| JEV Emrank 修复（11-26，已云端） | 真实生成质量与浏览器交互 | `docs/release/server-workbench/jev-emrank-20261126/RESULT.md` |
| 采购 API 与异常规则计数（11-20，已云端） | 浏览器视觉与真实交互 | `docs/release/server-workbench/purchase-api-20261120T094202Z/RESULT.md` |
| ASIN 修复、整包应用（11-19，已云端） | 真实使用：诊断表现、监控看板多轮数据、目标管理、采集电脑自然运行 | `docs/release/server-workbench/ASIN-FIX-RELEASE-20261119.md`、`APPLICATION-RELEASE-20261119.md` |
| 表格展示打磨（11-10，已云端） | 视觉确认：极窄列换行、字体、复制交互 | `docs/release/server-workbench/AGENT-ADS-RELEASE-20261110.md` |
| 广州云合并更新（11-09，已云端） | 真实使用 | `docs/release/server-workbench/COMBINED-RELEASE-20261109.md` |

## 等用户授权
| 事项 | 需要授权什么 | 证据 |
|---|---|---|
| 前端 Amazon 风格改版 + 业绩管理（已上线） | 登录后真实读写 / 并发、浏览器视觉待验 | `docs/frontend-design/amazon-redesign/PROGRESS.md`、`docs/performance-goals.md`、`tmp/workbench-release-20261209/08-public.log` |
| 站外调研 Skill v2.2.2（12-10，本地） | 用户联网真跑德国锂电吹叶机，看对话里能否看到进度、限流、422、并发后总用时；若仍远超 10 分钟，再定是否把候选 400→200、读评论帖 40→20 | `讨论组/站外调研格式迁移-20261209/卡7-并发.md` |
| SKILL 工厂 v2.0.0（12-09，本地） | 用它实际做 1 个 Skill 试跑；有可复用经验按 `references/pending-lessons.md` 登记 | `SKILL创建专属/skill-factory/`、`讨论组/SKILL工厂迭代-20261209/合成.md` |
| 凭据轮换（安全遗留） | 只读账号凭据曾在工具输出暴露（按用户要求暂不轮换）；11-05 联合发布时旧青龙应用凭据未撤销 | `docs/release/database-readonly-account/RESULT.md`、`tmp/joint-release-20261105/` |

## 还没做完
| 事项 | 卡在哪 | 证据 |
|---|---|---|
| 管理层看板讨论（12-17，3 轮，只讨论未落地） | 新会话按板块逐个讨论，建议从 A 结论行开始；4 个待定问题见总结第七节 | `讨论组/管理看板-20261217/总结.md` |
| 报表提速 R5（12-14，已全部上线） | 第 11 步：登录后 4 个完整页面计时。回滚命令见发布目录（需单独授权） | `docs/release/reporting-current-20261214/`、`docs/release/combined-ba-20261214/RESULT.md` |
| Carbon C 前端改版与广告查询提速（12-10） | Carbon C 已发布并完成公网静态核验，正式登录后的业务页面待抽验，已登录报表待提速。广告发布运行号 `ad-effective-20261210-b` 已到 S0。先查广告接口失败和首次填表读取超过 60 秒的原因，晚间再按手册评估 S1。用户已授权既定数据库方案，禁止本机定时任务 | [新会话交接清单](../exports/工作台改版交接-20261210/交接清单.md)、[发布手册](release/ad-effective-batch-20261209/README.md) |
| 性能与数据质量（11-16） | 诊断 ASIN 样本约 7 秒、广告 totals-only 未优化；Top100 / 关键词新鲜源失败待补 | `docs/performance-quality-closeout-20261116.md` |
| ERP 细节性能（11-07） | 广告约 10–12 秒、异常约 10.6 秒 | `docs/frontend-design/DETAIL_POLISH.md` |
| 翻译自动化 | 全量回填完成与四路失败接手待自然运行核实 | `docs/translation-routing.md` |
| 经营诊断 V1 | mart 缺 COGS / 平台费类型，净利润的广告口径未证实 | `docs/business-diagnostics.md` |
| 仓库清理后续 | 另行安排前端发布，核验菜单进入经营 Agent。保留 `workbench-20261209T101500Z`，当前版和回滚版仍引用其依赖。新青龙 ID53 为 094 产品列表，勿按旧表删除。待定项有 `AdminAuthPipeline.cs:34-59` 旧内部服务放行、旧 Agent 文档（保留 yfn-skill-creator）和 Git 入库范围。Skill 云端交付继续暂停 | [退役回执](./release/agent-retire-20261216/RESULT.md) · `tmp/清理备份-20261216/` |
| 058 / 061 采集 | GET 数组编码未证实，需官方示例，不再试探重跑 | `collectors/raw_contracts.json` |

## 仍有效的提醒
- 不自动追加付费或生产操作；不重放发布、不重复添加 Key、不自动换模型（11-26）。
- `frontend/` 是唯一权威 UI（`erp-next/` 已于 12-16 删除）。
- 采集接口：28 个操作类与用户点名的 64 项一律排除，不得恢复（`docs/用户排除接口原文.txt`）。

## 2026-12-24 移入：经营分析看板（用户已定删除，不再试用）

| 经营分析看板（12-14 已上线） | 用真实账号登录看 [云端页面](http://{{R_IP_65l6jiwupaatijdhri4nzrvvde}}:18080/overview/business-analysis)（手机 + 桌面）；12-15 06:45 后确认青龙任务 129 首次定时运行成功 | [发布结果](release/combined-ba-20261214/RESULT.md) · [回滚顺序](release/combined-ba-20261214/00-order.txt) |

## 2026-12-25 移入：11 月云端发布待验明细

| 11 月云端发布：JEV Emrank（11-26）、采购 API 与异常规则计数（11-20）、ASIN 修复与整包应用（11-19）、表格展示打磨（11-10）、广州云合并更新（11-09） | JEV 真实生成质量与浏览器交互；采购视觉与真实交互；ASIN：诊断表现、监控看板多轮数据、目标管理、采集电脑自然运行；表格：极窄列换行、字体、复制交互；合并更新真实使用 | `docs/release/server-workbench/` 下 `jev-emrank-20261126/RESULT.md`、`purchase-api-20261120T094202Z/RESULT.md`、`ASIN-FIX-RELEASE-20261119.md`、`APPLICATION-RELEASE-20261119.md`、`AGENT-ADS-RELEASE-20261110.md`、`COMBINED-RELEASE-20261109.md` |
