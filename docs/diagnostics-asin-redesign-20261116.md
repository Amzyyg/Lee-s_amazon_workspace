# ASIN 诊断独立页改版：实施与验收

## 结果与启用边界

- 用户确认净利润为扣除全部费用（含广告、退款）后的最终利润；同意合并讨论与两份附件，本地实施并自主设计。
- Sonnet 负责前端。Codex 后端代理因上级“仅前端、不得改后端/API”指令无读写即退出；用户随后明确例外授权主代理仅本次完成后端和定向测试。没有静默替换模型或抢写。
- 实施阶段完成源码、构建、定向检查、C#序列化→生产TypeScript parser与合成浏览器验收，随后14:25本机配套启用。**用户再明确授权精简云端发布，已于2026-11-16 14:34上线、14:35公网4项通过**，无重新构建/测试套件/经营查询；准确包、配置保全与运行结果唯一见[云端发布](./release/server-workbench/DIAGNOSTICS-RELEASE-20261116.md)。实盘归因未追加验收。
- 实施阶段无Git/私有配置读写/数据库连接/迁移/采集/模型/业务写。启用阶段仅由现有运行程序读取当前配置、校验摘要及更新本机PID/时间登记，不覆盖业务私有配置。视觉仅生产Vue＋隔离合成API，不等于DE实盘根因或用户审美终验。

## 实际功能变化与保全

| 需求 | 实现 |
| --- | --- |
| 独立单页／页签，不再 ASIN 右抽屉 | `AsinDiagnosticsView.vue`＋`asinRoute.ts`；`/overview/diagnostics/asin/:asin?acct=&mkt=&end=&cur=`；旧 `?asin=` 在驾驶舱挂载前跳转；页签 identity 包含账户、站点、ASIN |
| 四张合并 KPI | `BdAsinKpis.vue`＋`asinDiagnosis.ts`：最终利润（净利率）、销量（GMV）、可售（可售天数）及可售/在途/预留、广告花费（占 GMV，不是 ACoS） |
| 精简诊断主线 | `BdLossDiagnosis`→已知事实/优先排查/待验证→利润/广告/库存聚焦证据；亏损与负单件利润不重复当两种原因；规则边界/正常业务服务器原文移除 |
| 最终利润口径 | `BusinessDiagnosticsAnalysis.cs`：只加回同 ASIN 072 广告费；`profitDiagnosis` 近7日与前7日；净利润<0且加回≤0/加回>0两分支，保留零/缺数/部分证据；不二次扣广告/退款，不预测停广告收益 |
| 利润变化桥 | ASIN 改为 recent7 对 previous7；`userConfirmed`、包含广告 true；旧相反口径金额 null；残差不是已测费用分项。驾驶舱日对日保留 |
| 库存与五段库龄 | 同账户/区域/ASIN按batch/page/ordinal物理行去重；可售/在途/预留、0–30/31–60/61–90/91–180/>180数量与占比；分母可售+预留，不含在途；逐源行不平衡/缺数/混合快照时间保留 |
| 紧凑库存呈现 | 快照 yyyy-mm-dd 与“库存与售罄”同行；加权公式悬停/聚焦问号；移除区域ID清单、3/7/14日均转储、快照长说明及原文 |
| 广告证据与既有功能 | 默认7日、优先异常对象与直接活动组入口；精确活动→组→投放→搜索词、分页、证据表、币种与共享不分摊保留；更多周期/30日趋势/利润桥/规则按需展开；刷新/重试/取消迟到保护及Agent精确候选交接保留 |

契约唯一见 [business-diagnostics.md](./business-diagnostics.md) 第8/9节；结构唯一见两张项目地图。没有改变销售/广告事实粒度、FX、区域需求公式或Agent权限。

## 检查与实际证据

| 层级 | 实际结果 |
| --- | --- |
| 后端 Release | `backend.tests/Yfn.Workbench.Checks.csproj -c Release --no-restore`，0警告0错误 |
| 后端诊断组 | 158项通过，`networkCalls=0/databaseConnections=0`；覆盖最终利润加回分支、同ASIN、完整/部分/未发布/空/零分母、源库存去重与跨范围/缺数/不平衡/时间、SQL真实字段与DTO接线 |
| 前端最终诊断组 | 57/57（含真实Workspace setup/mount、一次详情GET无dashboard、币种变更清除旧结果、首选证据与刷新不覆盖人工选择） |
| 前端受影响组 | Agent candidate17/17、Daily Review36/36（共享库存面板） |
| 类型／生产构建 | `typecheck:tests`通过，最终 `npm.cmd run build`含生产vue-tsc通过；仅既有>500kB chunk提示，PowerShell将警告写成NativeCommandError不等于build失败 |
| 导航组 | 首轮35/36；失败为未改`src/styles/base.css`的bare-table-selector断言。页签相关断言通过；未改全局CSS、未删断言或重复全量跑 |
| C#→TS接缝 | 后端真实代码生成完整`BdAsinResponse`合成JSON，经生产`parseDiagnosticsAsin`通过：最终-100、广告150、加回50、分流adSpendExceedsContribution，库存inbound10/reserved5、库龄分母35与五桶、userConfirmed |

### 一次集中前端修复

首轮源码独立核对发现 immediate scope watcher 在 `selected/more` 初始化前访问；浏览器复现 `ReferenceError`。退回原 Sonnet 一轮修复：状态声明顺序、真实组件挂载回归、残留利润桥原文移除、快照标题同列、五个新原因码双语、首选证据与人工选择保留、恢复契约字符串严格解析。修复后以上最终检查通过，不启动额外评审代理或第二轮大改。

### 浏览器覆盖（仅合成）

- 独立本机 Vite：`configFile:false/envFile:false`、无生产代理；所有 `/api/`只回合成值，未知接口404，写请求403。正常业务端口与private保持。
- 真生产App/router/parser/组件：旧抽屉基线与新独立页同源iframe CSS视口1440×900；新增390×720、768×720，无页面横向溢出；390利润表内部横滚、更多证据入口可达。CDP设备模拟不支持，**不是实体设备测试**。
- 旧链接跳独立路由；四卡示例 -375.25(-9.9%)、76(3789.55)、284(14.3天)及可售284/在途60/预留16、广告610(16.1%)。有效ASIN三操作纵向排列、Agent href精确候选。不同店铺同ASIN保留两个页签；驾驶舱风险卡为真实A链接且点击入独立页。
- 库存五桶100/65/55/50/30，比例33.3/21.7/18.3/16.7/10%；标题同行日期；问号实际聚焦/悬停可见公式。广告直接进入活动组→投放→搜索词、证据表一行；14/30周期切换和更多周期/桥/去重规则可打开。
- 场景：加回仍亏、旧API缺字段、部分覆盖、库龄缺数、不平衡（116.7%数值不截断，图形有限幅且提示）、503服务不可用和404无记录；均无页面横溢，未知保持—，正常业务区无服务器原文。
- 验收脚本曾有Vite8旧esbuild函数/模块目录解析、样本对象共享、原币声明、dashboard asin、keyword targetId身份问题，均在scratch修正，未放宽生产parser；错误态脚本只查alert漏status已纠正。**浏览器数值是界面样本，不是财务核算验收；桥/广告合计等部分样本为形状数据，业务算术以C#离线用例为证据。**
- 请求回执最终检查98条，全部GET且synthetic=true；未知collection/operations请求404，无上游转发。没有真实登录/采集/模型/业务写。

## 证据位置与后续

持续证据：`tmp/diagnostics-asin-redesign-20261116/`（后端/前端最终日志、合成序列化响应、隔离请求回执及4张已查看截图）。会话scratch还保留基线和临时脚本，不是生产功能。临时预览端口按会话进程身份关闭，不保留fake页面为正常入口。

真实SQL执行/全范围财务及库存核账、真实数据下视觉、所有分页/站点/设备未验。COGS/平台等费用分项仍未类型化，不能把账面分流说成完整成本根因或保证调整收益。

## 本机启用（2026-11-16 14:25，未发布服务器）

- 用户明确要求“重启和启动本地服务”。先核对5080实际API26172、5174空闲、Agent21352及三个隧道身份。复用已验收后端构建，不重编译/重跑测试；按deps白名单仅20公开文件准备`tmp/business-diagnostics-activation/api-20261116-141955`，private复制0。
- 身份守卫通过后只停旧API，候选API为24156；前端首次PID19464随stdin关闭退出，校对Vite原生行为后仅前端进程设`CI=true`重启为26892，未再次停成功API，不改项目/全局环境。API后台任务`4ac23de0-2dd9-4723-9e91-43710e1d5b20`、前端`c226a19f-192e-4cf2-8f3a-64ab53971462`。
- 6项实际GET通过：5080健康ok、5174登录session200且未登录、独立ASIN路径200、AsinDiagnosticsView/BdAsinWorkspace/BdStockPanel生产源码资源200。核对API命令指向新目录且DLL/依赖与已验收产物一致，Agent/隧道身份及业务private摘要保持，仅运行登记local-api/local-web PID和更新时间变化。
- 本轮无浏览器、实盘经营接口/数据库请求、服务器/SSH/迁移/采集/模型调用，HTTP与进程加载不代替真实业务核账。准确回执见[local-enabled.json](../tmp/diagnostics-asin-local-20261116/local-enabled.json)，分步本地命令见[启用TXT](./release/business-diagnostics/asin-redesign-local-20261116.txt)。刷新本机页面并正常登录后使用。
