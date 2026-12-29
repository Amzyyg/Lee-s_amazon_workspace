# 经营 Agent：进度、里程碑与待办

> 本文件是 Agent 模块的唯一进度源；`agent/` 的 `npm run status` 直接显示本文。
> 路线图不是实施或发布授权。勾选任务必须有对应证据，不能把计划、源码、真实调用和上线混称完成。

## 现在到哪里了

### 2026-12-29 积加账号页面配置与全部店铺查询

- 管理员在经营台填写积加账号，保存后自动核对并开通「销售表现」和「产品库存与库龄」，范围为账号已授权的全部店铺。规则见[经营台契约](../Agent经营台-contract.md#积加账号与开通)。
- Astra 独审指出 5 个阻断问题（换账号返回旧数据、失败或部分结果显示为完整、外币标成人民币、异常只读标记、损坏的开通记录），Sol 集中修复，主会话定点核验。
- 离线检查：Agent 全套 278 项通过，前端构建通过。前端全套 1297 项中 1295 项通过，另 2 项（`asinBinding`、`analysis-visual-redesign`）受 CRLF 换行影响，换成 LF 后通过。
- FBA 库存 V2（106）和 FBA 库龄（176）的返回字段在仓库内没有依据，未接入，改用已有字段映射的查询产品库存（107）。
- 2026-12-29 19:14 已[上线](../release/jijia-live-20261229/RESULT.md)。真实账号、线上联调和 ERP 实际共用配额待用户在线上验收。

### 2026-12-26 经营台内部数据与积加 MCP（本地）

- 本地源码已接三板块导航。内部库提供销售、FBA 库存库龄和出单时间三种只读查询。积加可独立查询，组合模式并排显示两侧结果，支持在页面复用相同参数的已查内部结果。共用管理员登录，积加凭证与逐工具批准由服务端管理。详见[经营台契约](../Agent经营台-contract.md#内部数据查询)。
- 已有后端离线检查共 14 项通过，覆盖模拟积加发现、JSON/SSE、范围与版本拒绝、限流、鉴权断连、单源及组合请求和既有功能包回归。登记的 7 个 JavaScript 文件语法检查通过。前端专项用例位于 [agent-internal-data.test.ts](../../frontend/tests/agent-internal-data.test.ts)，可用[隔离预览](../../tools/agent/preview-packages.mjs)点验。这里的回执仅覆盖已确认的源码和后端离线检查。
- 集中修复后，`node --test agent/internal-data.test.mjs` 4 项通过。新增回归覆盖站点 A 发布而站点 B 无销售记录、库龄分桶 90 与在售量 100 的不一致、以及未发布或证据不全的空库存快照。
- 真实积加工具、企业自有范围、ERP 共用配额、真实登录与联合验收仍待核实。本轮增量未发布。

### 2026-12-26 第 3 批功能包

[功能包](../Agent功能包-contract.md)沿用工作台登录，服务端校验单个 JSON、保存版本、按目录读取数据并生成报告。示例为库存库龄和出单时间分布。上线与验收状态见[项目状态](../PROJECT_STATUS.md)。

### 2026-12-26 数据目录第 2B 批（本地）

[数据目录](../Agent数据目录-contract.md)共 27 项。新增国内库存、FBA 库龄和买家之声[历史查询](../每日留存-contract.md)，广告补来源账号和详情汇总范围。仅建表和采集切换已发布，历史查询还需在采集后核实。

### 单ASIN昨日销量 Skill v0.2：八模块调查与运营报告已本地迭代，仍未运行

- 按用户“把画板整理成可执行调查SOP、建立多模块”的明确要求迭代`asin-yesterday-sales`，保留单店铺/站点/ASIN及已存数据、不涉后台边界。未覆盖既有正式诊断包，未导入正式库、发布、启用或调用经营数据。入口见[Skill](../../agent/skill-sources/asin-yesterday-sales/package/SKILL.md)，[总调度](../../agent/skill-sources/asin-yesterday-sales/package/sops/method.md)与[创作说明](../../agent/skill-sources/asin-yesterday-sales/BRIEF.md)。
- 新增M01总览、M02流量、M03转化、M04反向/持平抵消、M05活动内投放/词/适用位置、M06跨活动迁移、M07价格件单量、M08优化优先级。九种点击/CVR组合有路由；重点活动必经M05，必要查询未做须回模块继续，不能把“进一步拆词”交给用户。下降/持平已补成调查草案，不冒充原画板已有或真实模型已验。
- 输出改为经营判断、具体问题及已拆对象、优化机会、人工处理优先级；追溯退附录。固定HTML v2仍七区块，13项完整指标在补充区，重点词表正文可见；[本地HTML合成样稿](../../agent/skill-sources/asin-yesterday-sales/HTML-TEMPLATE.html)演示活动B/A-B-C词拆解，明确非真实业务报告。原八份树/1136节点来源、数据契约/地图与权限字段保持，既有入口frontmatter保留；旧稿完整保存在pre-modular-01。
- 最终23文件格式/引用/临时宿主往返通过；八模块五段合同、九组合路由、109引用、原树/数据/权限/前置信息保全、合成示例算术与HTML/CSS/安全/生产Markdown预览协议通过。见[本轮检查](../../agent/skill-sources/asin-yesterday-sales/MODULAR-CHECKS.json)和[总回执](../../agent/skill-sources/asin-yesterday-sales/VALIDATION.json)，filesHash=`b7b5f4f7327b0972c2034b38457453c8d8b5858386bcd77e7a67140b1cefcd32`。结构检查不是模型自主调查质量验收。
- **Skill/模型/经营/数据库/飞书/云端调用均0，无正式发布启用。** `review=draft`、空trials，22个cases仅定义未执行。新模块真实遵循、经营质量和HTML视觉/交互未验；既有relatedScope/windowTotals未透传、独立广告件数未提供等接口限制保持，未顺带修改宿主/后端/采集。

### 单ASIN：正式v2已启用，完整真实MD/HTML已交付（监督续办，非单根自主；2026-11-23）

- **当前明确授权与执行**：用户要求最终完整真实结果，已授权必要单包正式交付及Luna完整只读诊断。本轮不再停本地样稿。云端最新草稿已checkout，逐字等于旧发布基线、无未发布修改；当前v0.9包按准确cloudBase保存/发布并回读，新正式发布v2已启用，filesHash仍`c5f5986cba7146a4c82bb63512d85e303d3b6f474360e1133760b322b40c9945`，[正式交付回执](../../private/agent/skill-delivery/asin-yesterday-internal/complete-03/receipt.json)。未重启服务、改API、改全局模型设置或经营配置。
- **完整方法已实际修改**：唯一主稿`tools/mermaid-canvas/data/ASIN昨日数据/00-讨论草图.mmd`更新v0.9，运行副本`sops/yesterday.mmd`逐字节同步，SHA256 `fec7a514a60a9acbd1248a919b4c004c4f0202029f1f3c24ad24a9dc695c54eb`。保留完整销量/购买结构、利润、退款及商品条件主线，补全整体→全部活动分组排名→逐个关键活动投放/搜索词/起点/广告位→共同成交条件→完成核验。运行入口、描述、HTML规范、创作说明和案例均同步；不是只改口头回复或样式。
- **执行与交付合同**：日报直接按当前报表分析，移除广告成熟度与等待回填关卡；正文活动名→组名→词/对象＋匹配，ID仅查询/折叠追溯。每个已触发必需问题以完成/未触发/未执行/受阻登记实际证据与下一读取；必要活动未查就首屏部分完成，原因未明不能代替流程缺项。利润改善也须数量/单位经济桥；单活动位置只解释该活动。完整流程不是无条件查遍工具，也不是新增宿主强制调度器。
- **本次最终真实结果**：会话`17a20419-6ac8-4aee-b04c-16a38affd14b`、任务`e2f49595-94c5-41be-a732-1fe7d7bcb2c2`，同一`gpt-6-luna/auto`、Skill正式v2、德国同ASIN及2026-11-22。完整调查覆盖10活动盘点、7可比活动投放/逐日/各自位置、两广泛词基线35/77及D10/13聚合组、日账64/移动141行、促销/评分/评论/5条旧退货、四桥及利润费用桥。[最终原始Markdown](../../private/agent/skill-trials/asin-yesterday-formal-B0FJRML9W6-20261122/complete-03/final/REPORT.md)与[同源原生HTML](../../private/agent/skill-trials/asin-yesterday-formal-B0FJRML9W6-20261122/complete-03/final/REPORT.html)均从已存正式消息原样导出，不是旧样稿或开发助手代写。
- **实质与技术验收**：一轮有界内容核对及具体错误修正后，原数/四桥/七活动位置计算、逐日与商品条件、词分页唯一性、真实完成状态通过；最终MD/HTML与保存消息及公开事件重放一致，HTML含12业务表，HTML/CSS、无脚本外网/业务控件、生产Markdown闭合块和默认安全预览协议通过。[验收记录](../../private/agent/skill-trials/asin-yesterday-formal-B0FJRML9W6-20261122/complete-03/final/CHECKS.md)、[来源/全部根与调用](../../private/agent/skill-trials/asin-yesterday-formal-B0FJRML9W6-20261122/complete-03/final/PROVENANCE.json)。结束只读核实全局设置、runtime/models指纹、发布2文件哈希均未变，当前会话idle；浏览器视觉/实际折叠交互未验。
- **不能混称单根自主成功**：首根提前收尾，本次同一会话/任务监督分阶段继续，提供确定性算术检查和具体错数/读反/ID拼写反馈；共12根、54模型请求、32业务工具尝试、26成功证据。一次HTML触及9999事件失败，残稿/完整失败事件保留；紧凑同源HTML根正常完成7837事件，未提高上限。早期不完整输出及错误回执保留不回填成功。完整最终调查已完成，但单根自主稳定性仍未通过；具体转化根因、历史标价/实得优惠/全天前台可买/评论正文及完整成本仍有真实未知，不编原因，不再把已查项目写未执行。

### 单ASIN昨日诊断：指南开关已修正，正式Luna原始经营报告已交付（2026-11-23）

- **本轮授权与结果**：用户另行明确授权修正启动参数后正式运行。formal-02仅把useGuides开启，沿用同一Skill发布版、Luna模型、目标和分析日，以干净新会话执行本次唯一1根运行，已经取得并原样交付经营报告；未做人工改写或追加模型润色。首轮formal-01失败保留，不与本次混计；与下方Alexa任务的授权、运行完全独立。
- **v1当次源与版本保持**：formal-02运行时使用的包和唯一MMD原稿未改；后续本地HTML输出草稿见上节，不回填本次版本。方法v0.8、云端正式发布v1，当次全部3个运行文件准确回读，filesHash为`0206a9f730df69f1f4634db74ad815cad6ecda477973c29984fbd13b1d405a33`；MMD SHA256为`707fcf01f5d97f49569521af91c3460395e1381a3982ce7a7ae8756627886e69`。当次没有重新发布包或应用、修改门禁/容量/全局设置。[原交付回执](../../private/agent/skill-delivery/asin-yesterday-internal/formal-01/receipt.json)保持。
- **本次真实运行**：`gpt-6-luna/auto`，会话`188625c2-4679-49bf-9ccb-aa86974d762a`，根`e29a8484-3bfa-4f25-bb60-6f328f87c787`，09:51:26.267Z→09:53:30.942Z，124.675秒/10模型请求/3业务查询/3证据/0工具错误/0子角色。已存事件证明14062字符方法全文分两段读完；目标账户/德国店铺/子ASIN和2026-11-22日期核对一致。原3个Skill、14个既有会话元数据、runtime/models文件和公开模型设置均保持；无采集、经营更改、服务重启或本次第二根运行。
- **原文与核对**：[正式原始经营报告](../../private/agent/skill-trials/asin-yesterday-formal-B0FJRML9W6-20261122/formal-02/ORIGINAL-REPORT.md)4380字符、9519字节，SHA256`5d9e5465012b8714c7c9818302cb0d3c52debbdf14689999e5c53276d2f4296d`；逐字匹配已存assistant和完整事件重放。[独立检查](../../private/agent/skill-trials/asin-yesterday-formal-B0FJRML9W6-20261122/formal-02/CHECKS.md)、[本地核对](../../private/agent/skill-trials/asin-yesterday-formal-B0FJRML9W6-20261122/formal-02/LOCAL-VERIFICATION.json)、[真实回执](../../private/agent/skill-trials/asin-yesterday-formal-B0FJRML9W6-20261122/formal-02/RESULT.json)另存。真实性/范围核对不代表全部方法遵循或因果质量已验收。
- **保留限制**：本次独占活动投放响应可读，但活动搜索词表projection.partial=true、只保留前50行，原报告未显式标明此裁切，已在独立检查提示；不是全量词级归因或其他活动容量问题已修复。归因成熟度、完整利润成本范围与增长因果仍未证明。此前误设指南关闭的[首轮失败](../../private/agent/skill-trials/asin-yesterday-formal-B0FJRML9W6-20261122/formal-01/CHECKS.md)不回填成功。当前“查看真实原始报告”请求已完成，后续方法修改或额外真实试验等待新意图。

### 当前云端：已恢复原Skill＋原脚本执行并发布，未追加真实报告运行（2026-11-26）

- **用户纠正与实际改动**：以原Skill和原Python为准，不另造质量审批。已删除workflow-review及其调用，撤掉重复来源索引/QA映射复核表、contentReview前置状态和quality-review必需产物；恢复原脚本校验后直接生成九份文件。原方法正文、业务规则、原生JSON/显式upsert、原文引用校验与既有运行权限保持；旧任务/附件/复核历史不迁移、不改写。
- **离线证据**：新增3回归修前3/3失败，回退后工作流/原生写入/用量回执/方法包四文件共48/48通过，含双协议54来源、原九文件/四TSV、同稿渲染错误修正及无额外复核预算。源码语法、发布纯内存探针、两份runtime一致性通过，原insight.py/matrices.py逐字节等于参考版。删除的旧复核专属测试由新原流程回归替代，原业务错误/取消/到期断言保留。见[本地回执](../diagnostics/WORKFLOW-ORIGINAL-METHOD-20261125-RESULT.json)。
- **云端已更新**：用户本轮明确要求更新云端，已完成`workflow-20261126T021323Z`的01–05；4文件差量20936B，并仅在新版本移除已知hash旧workflow-review模块。原115807及API实际使用的旧目录保留，不重放c896失败运行。[本批发布记录](../release/server-workbench/workflow-20261126T021323Z/RESULT.md)。
- **发布核验**：仅Agent重启，PID401804/cwd新版本；API/Web/三个数据容器身份保持。当前185个私有文件/配置、260其他公开文件及15372项依赖布局保全；精确文件集合/删除、Linux语法/导入/固定Python、4个正式Host资源及匿名401通过。发布工具单项删除的5个本地夹具检查通过；原48项业务检查字节未变，不重复跑。本次模型/业务/采集调用0，没有新报告或视觉验收；云端更新完成无阻塞。

### 此前云端：额外复核版本的一次实跑失败（2026-11-24，历史）

- **本轮明确授权**：用户要求上传云端并实际跑一次。已发布`workflow-20261124T115807Z`，仅11个Agent/方法资源增量，包43496B/SHA `1e5f688d7e6d278eb3424b8c4b23d51b10a128eeb5dfc23016a8125ff7fe439e`；前端、私有配置、依赖上传0，不导入本地失败稿，不恢复或续期输入。
- **发布已验**：01–05通过；180个私有文件、revision9/2渠道/16普通会话保持，254个其他公共文件及15372项Linux依赖布局保留。仅Agent重启并载入新目录，API/Web/容器身份不变；4个正式Host资源、匿名401、原生upsert/覆盖保护/复核模块纯内存能力核验通过。模型调用与成品质量不计入发布验证。[本批证据](../release/server-workbench/workflow-20261124T115807Z/RESULT.md)。
- **唯一真实根已结束**：task `4bd626bf-7dce-4849-8615-ca87f00b1657`、run `c896500f-dd57-4f2f-9aef-10191ed13d53`，12:04:40.114Z→12:24:40.692Z，1200.578秒；failed/`workflowReviewUnavailable`：完整性复核重复提交同一无效回执，未生成正式报告。requestKey `05c5d50a-1ed8-4f03-92ab-633d11945331`仅一根；原15＋本次1＝16根，activeRunId=null。沿云端原Pro_gpt渠道Luna/auto、16384/272000、三限null、方法hash `8b5f6527311c7fd9e8a7d4e82964933823100bc30f25b25f68485a09b7e80681`；不是本机失败渠道对照实验，未开第二根。
- **本次实际进展与缺口**：33模型请求＝26作者＋7复核，两轮复核5/2请求；35assistant回执含error/aborted终态记录，不混算请求。首轮复核模型在全54来源中把46条标为incomplete，仅8条未标；这是模型意见，未独立逐条确认，也不代表作者后续修稿仍有相同问题。第二轮无效回执重复终止，具体无效字段未落盘，不能猜是哪条引文或schema错误。0重试事件/0length回执，最大记录输出9620，不据此归因Token额度或鉴权。最终invalid稿98955B/SHA `23ca1b6c95947c38c3a10775f980ef04caf2a4eac71d59120e4799adaaa2faac`，13章46行、14QA/17问题点、三审核各54唯一来源、68发现覆盖54；最终内容质量未核实。
- **终态已留证但成品仍未完成**：当前仅prepared/review/失败草稿，无正式MD/HTML/四TSV/quality-review，未进行无产物的成品算术/全54独立语义/视觉验收。[真实回执](../release/server-workbench/workflow-20261124T115807Z/REAL-RUN-RESULT.json)及[17项终态核对](../release/server-workbench/workflow-20261124T115807Z/TERMINAL-CHECKS.json)保存；三原输入字节/hash/11月26日09:19:04.783Z期限保持，结束再核保护配置hash、API/Web/Agent和三个容器身份不变。取证误用普通runs目录的只读失败已修正到workflow-identities/runs，未重跑报告。没有降低关卡、再次发布、恢复输入或续期；完整成品目标仍受内容复核未完成和回执无效阻断。

### 此前本地：Alexa局部修稿丢失来源已修复，真实完整报告受模型请求失败阻断（2026-11-24）

- **明确纠正目标**：用户要求完整报告，未做完不能通过；旧运行completed但44条发现为空是不合格事实，不能作为交付。此次不再只修报错，新增workflow-review独立只读内容复核并接在report-finish前，原Python规则/原文不改，不恢复章节/来源调度或语义默认值。
- **源码完成关卡**：check仅结构通过、contentReview=pending；finish以同选定模型/渠道/绑定方法快照及共享预算/截止/取消，对照全部来源与当前稿件。唯一review_submit回执覆盖所有来源/现有finding下标/QA映射/原文依据，区分covered、确实无发现、缺项；缺项回原作者同根修正，复核无效或不可用关闭成功出口，改稿使旧通过失效。通过后才执行原正式渲染，增加绑定输入/稿件SHA256的quality-review.json；无写库/采集/任意Shell权限，也不保证独立产品事实。
- **实际离线证据**：54行complete但后44条空发现的旧实现红测已复现；新实现拒绝且正式生成0，同根补齐后才生成1。受影响两套首轮44项43通过，旧方法绑定计数因新增2次复核而失配；修正为4作者＋2复核并验证方法版本固定，连同新增改稿重验/共享额度两项定向3/3通过，46个唯一测试都有证据，非一份46/46日志。双协议真实SDK复核、合法空答、未知参数、缺来源/错误证据、失败关闭、取消/到期均覆盖。方法包6/6及模块语法通过；日志workflow-completion-{red,green,suite,targeted,packages}.log。
- **真实小样已通过新关卡**：3个合成来源、实际同渠道Luna/auto两次模型请求，准确拒绝M01空发现漏掉的续航/噪声，S01空答no_findings合法，M02直接答充电时长未知的QA状态未被错误拒绝。小样不是正式全54报告，原配置hash保持。
- **首轮新关卡真实失败**：按[状态步骤](../diagnostics/WORKFLOW-COMPLETION-GATE-20261124-01.txt)/[下载步骤](../diagnostics/WORKFLOW-COMPLETION-GATE-20261124-02.txt)，仅只读取得原三件145280B/hash一致，原截止11月26日09:19:04.783Z不续期。task `38177e2a-8dad-4181-b6ba-31fdfeeecf04` / run `f4242843-c872-4c75-9cff-66ef4ad3c861`，09:29:46.014Z→09:48:12.434Z，1106.420秒、56请求（51作者/5复核）、0timeout。结构check18次、正式finish0；63438B稿13章/13QA/9关注点，但54条findings全空。复核3次无效后停止，未误报completed；历史坏参数未留，不猜当时具体字段。
- **已做定位与后续修复**：对同一失败稿仅1次只读真实定位，回执覆盖54源但M38的第1段59码点answer短摘非精确；实际输出7240、非length。生产补具体path/reason/sourceId/sourcePointer，完整候选可在只读上下文中仅替换错误来源行，整份仍重新校验、无语义默认值；失败/取消先保存已有脱敏用量回执。新增2诊断＋1局部回执红测已复现，完成关卡14/14通过；更新双协议SDK局部修正后定向3/3通过（与14重叠），源码语法通过。原Python/原文不变。
- **第一次明确恢复仍失败**：task `832c05a6-f613-4472-900e-76d81df5386b` / run `84dc1f1e-a6eb-40ba-a713-5c51309353d4`，10:01:13.666Z→10:05:45.805Z、272.139秒/2复核请求/0作者请求；同一report_defects[0]的reportIdentity无效状态重复后停止，正式finish0。原稿9字段逐字装载、恢复provider0/宿主语义0，失败用量回执已保留。历史非法字段值未存，不能断言就是conclusions。检查另证实原合同没有结论缺陷合法位置，已红测并补13章＋conclusions枚举、实际analysis.conclusions定位及SDK安全字段反馈；最新完成关卡15/15通过，方法包6/6通过。
- **第二次恢复已失败**：task `9729a26f-5d56-4d7a-814f-0d1e1c1fad1a` / run `57c499f2-f980-4b5b-a75e-b2f53f6d022d`，10:11:05.155Z→10:19:59.859Z、534.704秒/20请求（14作者＋6复核）。复核成功受理全54来源并退68缺陷，随后write把54条issue_reviews覆盖成1条，最终仅补到11条19发现；未改稿重复finish停止，正式生成0。原稿恢复字节一致、provider0、配置未变，不把新关卡有效拒绝说成完整交付。
- **局部修稿接缝已修复**：report新增显式upsert，按source_id/id替换模型明确提交的完整条目，其他条目/顺序保持；set/edit丢失已有三类来源审核或章节身份时原子拒绝。无默认标签、嵌套finding合并或来源调度。新增4项回归中3项实际红测后4/4通过；受影响集成首轮29项27过，两个旧破坏性夹具调整后2/2通过（保留原Python缺覆盖断言，非单份29/29日志）；双协议SDK实际误覆盖拒绝→单行upsert→54保全→原Python finish已通过，方法包6/6。日志workflow-identity-repair-*。
- **修复后唯一真实验证已终止**：task `42d0fb00-3593-4c57-80a7-e06f9ab58ae4` / run `bd9a252f-012c-4613-8296-5b327e469d8a`，10:33:08.632Z→10:48:17.447Z、908.815秒，方法hash `8b5f6527311c7fd9e8a7d4e82964933823100bc30f25b25f68485a09b7e80681`。最新失败稿SHA `a6f8a204ee5598df92948e7816c12bae9319d8a5ad4922906ac9b15607685e43`9字段逐字恢复、保留11来源19发现，恢复provider0/宿主语义0。实际仅2作者请求：第1次正常读工具，第2次stopReason=error/providerFailed，含24408B未执行工具参数片段、无有效usage；新写入0/复核0/正式生成0/重试0。具体供应商状态或传输原因未留存，不能归因为Token、额度、超时或密钥错误，未盲重试/换渠道。
- **终态与真实剩余项**：本轮完整报告仍未完成，不能用代码修复和离线通过代替交付。35项终态完整性检查通过，原3输入/期限、加载源码hash、配置hash、原insight/matrices字节和草稿保持；10:50:05Z新鲜核自有试验/接收器进程0。当前无活跃根，未清理所需正文/失败稿，未执行无产物的父报告或视觉验收；未启用常驻源码、改全局配置、发布云端或重启。失败状态/证据见[本轮回执](../diagnostics/WORKFLOW-COMPLETION-GATE-20261124-RESULT.json)。

### 此前：执行接口修复与恢复报告的语义失败（历史，非本次完成关卡成绩）

- **本轮授权及修复**：用户再次明确“那你修复好啊”。针对上一轮嵌套JSON字符串转义失败，write改为原生data对象的set/数组append，edit改为单数组index/deleteCount；新增workflow-json.mjs统一明确字段schema与严格类型检查、原子容量门禁，由JSON.stringify编码。模型不再拼文件字符串；没有恢复章节/来源调度、引文编号或语义默认值。Python业务规则、原文、普通会话权限、历史和保留期保持。两包说明/API/地图已同步，源review仍draft，未发布云端。
- **离线实证**：新增原生对象回归先在旧入口实际红测；宿主编码后引号/反斜杠/CRLF/emoji逐值保全。受影响两suite首轮32项中29通过，双协议夹具的structuredClone共享引用导致3失败；改为独立JSON克隆后仅复测双协议及timeout4/4通过（含原先已过timeout），因此全部32项具有效证据，不伪称一份32/32日志。真实SDK Completions/Responses＋原Python完整54合成源、13章、108发现及四TSV保全，单数组局部改与超时不重放已写条目通过；包6/6、源码语法通过。日志workflow-native-json-{red,first,wire-final,packages}.log。核心insight.py/matrices.py本轮再核与参考版hash一致。
- **真实小样已通过编码/产物核对**：隔离run `6d7f46b2-645e-48bc-8774-2eb29db5042f`，207.573秒、20请求/0timeout，11次原生写/改、0字符串提交；列数及审核内容在同根修正，原Python report-check7次、finish1次，实际生成9正式文件＋prepared。3合成来源原文、指定引号/CRLF精确短摘、13章/三审核、4QA/4关注点、64比例及配置不变核对通过。仅编码小样，不冒称用户54条内容验收。父代理曾将“参数未知标substantive”误判为语义错误，随后回读原matrices.md第21行确认明确允许直接回答未知、且小样保留未知说明，已向用户纠正；未偷改原方法口径。
- **54条原生首轮已失败，不是仍运行**：task `f62d0862-8922-4b68-b9d6-2f891a4dfbab` / run `1167e909-d8f2-40d8-8e4b-a99c63a068b8`，07:41:40.453Z→07:50:52.111Z，551.658秒、13请求/0timeout，3次原生提交进入写入器；report-check2/finish0。71624字节合法JSON稿缺issue_reviews，78处引用中13处不精确；两次校验只有generic analysis路径，未修改便重复失败操作后停止，无正式报告。两次SDK前置拒绝具体原因未保存，不猜测。Luna只读完54来源，未审到正式报告，semanticAccepted=null。输入三文件145280字节/hash及原截止11月26日09:19:04.783Z保持，draft题集未改。
- **容量及启用**：两次均沿本机现有Luna/auto/原渠道，仅内存输出16384，仍未证明供应商最大输出；上下文1050000不当输出上限。小样40步/600秒为验证边界，54条沿既有不限额授权但保留无进展/取消/实际期限/容量保护。全局设置写入0、无常驻服务重启/发布/云端新根，云端仍083436旧版。前一轮失败事实见下节，不覆盖历史。
- **本次后续修复已离线证明**：host从原验证器当次对象身份定位证据/表格行，给已知sourceId及sourcePointer；SDK拒收只做纯形状诊断、不应用候选，回安全字段位置；workflow_read增有界JSON pointer回查，保留分页/总读额度、不冒充全文阅读。新增3测试先红后绿；受影响接缝14/14、包6/6通过。真实失败稿原样回放准确定位`analysis.conclusions[1].evidence[0]`、M12、`/records/11`，原hash不变、provider0，insight.py/matrices.py仍逐字节等于参考版。这是首轮终止后的修复，不回填真实成功。
- **修复后完整新根仍失败**：task `6fc67ada-04de-4b4e-930d-bfa9be288ef6` / run `c02cd9a5-2f21-46e0-91e1-a8ca13956e95`，08:13:31.442Z→08:24:00.741Z，629.299秒、37请求/0timeout、14次原生提交、report-check11/finish0。引文修正有效，但最终qa_catalog[8]/[15]重复noise；61434字节稿13章30行/19QA/6关注点/三审核54，54条findings全部为空。没有正式报告，语义也未完成，不能以数组覆盖合格。方法hash `29a9d13b94fb07e128c029da09878f3a52afb3717422ad41ca27aab0ebe99ce0`，原模型/渠道/输入期限/设置保持。三阶段事实见[安全回执](../diagnostics/WORKFLOW-NATIVE-JSON-20261124-RESULT.json)。
- **明确失败稿恢复验证已结束**：catalog与关键词位置补丁先红后绿，两项原Python定向测试通过；实际稿原样回放准确`analysis.qa_catalog[15]`、provider0/hash不变。独立恢复run `7be3d010-e78e-4151-962a-3e219410c139` / task `1d996838-0cd9-477c-8d54-c70a9242b00d`，08:30:30.462Z→08:36:19.947Z，349.485秒、34请求/0timeout、14次模型原生改稿、check8/finish1，真实生成9正式文件。harness原样装载前稿9字段，SHA `a5bf59273041e11dea0446998a0ac00bca92eb6311f11971081fb31397239b2a`逐字一致，恢复阶段provider0/语义修改0。不是旧根恢复、生产自动续跑功能或从零自主成功。
- **技术通过、内容不通过**：主控实际2770项通过，核54来源/108原字段与坐标/题集原draft、13章30行、241比例及四TSV完整字节；最终17QA/6关注点，却只有13个findings，M11–M40及S01–S14共44条仍为空。唯一Luna正式内容复核读全54源并判不合格；主控再读M28/M32/S11原文，确认续航/噪声/湿叶不确定性/喷嘴/开关等明确提及未入issue矩阵。未采纳对M28的QA substantive状态异议：原问题问续航、直接答未知也按原规则允许，不能新造更严口径。正式脚本completed不等于完整语义目标达成，未做恢复报告视觉验收，不交付或发布为合格结果。
- **本轮终态与收尾**：完整目标仍未完成，未再追加真实模型根。当前host SHA `40b5b4e73c58e22700deca912b7bff7748959684b126462a830ccce9fbe87dd2`，原insight/matrices未改；所有改动仅本地、常驻未重载/云端未发布。08:45:56Z新鲜核自有模型/接收器进程0，删除6个试验/回放目录135文件5650456字节及ready/小样截图，仅保安全ID/计数/hash回执；临时小样浏览器正文已清空。私有配置hash保持，云端有效原件/历史/服务未动，原截止不续期。安全事实见[本轮回执](../diagnostics/WORKFLOW-NATIVE-JSON-20261124-RESULT.json)。

### 此前：字符串文件适配的真实失败与定位（历史，不是当前原生对象接口）

- **本次明确授权**：用户确认按本地成功方式完整修改并实测一次。仅本地源码/隔离试跑，不含云端发布或全局模型设置修改；此前不限费用/调用授权保持，但不以此新开云端整轮。实测集中于原来失败的40市场＋14自身问答报告阶段，沿用有效题集，不重做选题。
- **已实现**：workflow-model由旧章节/逐字段接收器改为四个受控文件工具read/write/edit/run，模型自行完整分析并写decisions.json/analysis.json；宿主不派章节/来源工作单、不注册quote_id、不默认合成语义标签。write/append允许暂未闭合JSON；原固定脚本check/finish校验并实际生成，失败精确修改同一文件，服务不在模型结束后重复渲染。基础Top5允许原clusters/exclusions，不强迫额外核心题判断。原insight.py/matrices.py逐字节保全，host只补安全真实错误位置且组级错误不冒指最后来源；鉴权/输入只读/预算/取消/72h/不可变历史/普通聊天权限保持。新接口见[契约§8](WORKFLOW-WORKSPACE-API.md)。
- **源码检查证据**：薄适配最初两受影响suite统一31/31、零失败/取消/跳过，含真实HTTP/原Python、40＋14合成来源的Completions/Responses双协议、精确修正、仅生成一次、typed-timeout不重复写入及取消/到期清理；日志workflow-file-runtime-migrated.log。实际试跑之后补JSON定位，先红测确认位置字段缺失，再定向文件式11/11及方法包6/6通过、JS语法通过，日志workflow-json-location-{red,final,packages}.log；不声称修复后全suite32已重跑，也不沿用旧53成绩。首次误跑未迁移旧suite的180秒超时及Luna部分迁移仍是历史，非有效通过。
- **本次唯一真实根已失败**：task `583b7505-d153-4d79-95eb-9a6e61dc0bb8` / report `2c382f52-5fa3-4bca-b1dd-36580bd5923f`，06:19:21.586Z→06:25:56.883Z，395.297秒、24请求/0timeout恢复、9写/6读/4次未写入精确修改。原54记录prepare成功；两次check与一次finish尝试均未通过JSON解析，Python report-check/finish实际均0。仅prepared148000B、review137966B及invalid稿43759B，无正式MD/HTML/矩阵/TSV。终态因自然结束后文件无变化停止，activeRunId=null；没有重开第二根或云端#15。见[完整安全回执](../diagnostics/WORKFLOW-FILE-RUNTIME-20261124-RESULT.json)。
- **已定位与补齐**：真实稿首错为offset326/第5行第225列，原文ASCII双引号在分析JSON字符串中未正确转义；原文不能改。试跑版仅回笼统jsonInvalid，确有反馈缺口。现源码只提取解析器数值位置（UTF-16 offset与read一致），不泄露夹带正文，补JSON转义说明、不改Python口径。真实失败稿原样离线回放准确定位、hash不变、provider0/业务脚本0；这不证明模型收到新反馈能修复，更不是正式报告成功。该小修在真实根结束之后完成，未再付费复跑。
- **容量纠正与权限**：本次本机Chatgpt/Luna/auto，内存输出4096→16384，实际出站16384；已配置上下文1050000。单响应最大报告输出4162，全部22 toolUse/2 stop，无length；不能将本次失败归因于16384输出耗尽。用户要求按最大能力配置后，只读供应商models返回200但无容量字段，真实最大输出尚未证实，1M/256K/512K上下文不冒充输出。原models哈希e4760f…07f1d4前后保持，无设置写入、渠道切换、重启或发布；云端仍083436旧版本。
- **独立核对与未完成**：父代理实际261项确认54/108原字段及ASIN/序号/行坐标、三输入hash/原期限、唯一根及终态保持；不冒称矩阵或语义验收。授权同一Luna完整读取54源并输出独立来源审计，父代理核其hash/54身份/结构；未审出一份正式报告、未代写正文。真实完整报告仍未生成，四TSV算术与HTML视觉无可验产物；修复后完整模型能力、最大输出及云端加载均未证明。专用scratch业务副本与接收器收尾以安全回执cleanup为准，云端有效原件/历史保留，原截止11月26日09:19:04.783Z不变。

### 此前：本机Luna精确修复重放与诊断（历史，非当前文件式运行成绩）
 

- **当前授权**：本任务不限额/不限调用及完整有效副本恢复授权继续有效，旧2/2不是阻塞；用户进一步明确要求使用本机Luna子代理直接执行并定位云端反复失败原因。已启动唯一Luna子代理，先原样重放#14失败稿、再按完整原始资料直接执行本地候选；不再盲开新的云端根。不限调用不等于放宽原文/质量/无进展/72小时保护，也不包含新的软件云端发布、全局设置修改或跨模型自动fallback。整体仍未验收通过。
- **已证实宿主缺口**：#8七字段混合引用在SDK schema允许但receiver拒绝，已修为互斥引用与可复用citation；#9已越过该点，377.766秒/19请求后在conclusions因data/content同时存在而无进展失败，13章60正文行保留，0全检/0正式报告。最后参数仅1626字节，排除64000字符超限；不保存原始参数值。见[Luna#8](../diagnostics/WORKFLOW-REPORT-20261123-LUNA-a32e6c37.json)、[Luna#9](../diagnostics/WORKFLOW-REPORT-20261123-LUNA-54175e77.json)。不能把两次都归因于模型供应商。
- **最新云端启用**：`workflow-20261123T083436Z`只更新workflow-model一个生产模块，差量20618字节；01–05通过，16:38:27 CST仅Agent重启，138私有文件/262其他公共文件/15372依赖布局、revision9/2渠道/13普通会话及前端/API/Web/容器保全。08:38:47Z验证1模块/4正式Host资源、匿名工作流401及报告/Python，发布模型/业务/采集调用0；此前075430由本批替代。见[最新发布](../release/server-workbench/workflow-20261123T083436Z/RESULT.md)。
- **历史#10终态**：run`58f04e57-52f2-416e-b335-82f03e92620a`，06:43:42.543Z→06:59:59.706Z，977.163秒。实际UI一次Start202/一次Stop确认，coding agent为避免重复空审核继续计费而停止，状态cancelled，不是provider失败或成功。159模型请求/155assistant（省略123条安全回执）/60续办/4次timeout恢复/0全检，79个已接收record_reviews块仍未推进。当时#9/#10旧预算2/2用完，不代表当前新预算；Settings PUT0，自用Pro_gpt/Luna/auto与global null保持。
- **历史#10产物**：完整60384字节invalid稿13章40行/95精确引文，原始108字段相同；但conclusions是1个空对象、record_reviews是10个空对象，来源覆盖0/54，缺QA/issue与正式MDHTML/四矩阵。宿主把空对象登记为有版本进展，确证结构性漏洞；空对象的真实上游来源未知，不补造SDK/模型因果。安全证据见[#10](../diagnostics/WORKFLOW-REPORT-20261123-LUNA-58f04e57.json)。当时完整产物验收函数仅准备、未执行；不能拿后续#11技术检查回填#10。
- **此前接缝修复（已保留）**：空对象/必填行早拒、来源身份/丢失保护、命名data结构绑定、SDK前置拒收回接安全工作单和无进展停止；旧section/content仅内部receiver兼容。普通聊天/选择阶段、严格Python和方法包/hash保持，原始SDK错误/参数不保存。
- **此前B22/B23离线证据**：三组62项已通过（59＋修正合成原文空格预期后3项，含当时重跑retry13），两生产模块语法通过、真实供应商请求0；这是075430前本地历史验证，不等于后续真实语义合格。过程见[根因§9](../diagnostics/WORKFLOW-REPORT-20261123-ROOT-CAUSE.md)。
- **#11真实验收**：run`29c8cdab-c2ad-49bb-a224-7ae83f66f7a6`，08:00:44.843Z→08:16:33.603Z，948.760秒、52请求/5全检/1timeout恢复。13章44行、54源三审核、108原字段、218引文出现、独立矩阵/四TSV共1787技术检查通过；但54条各仅1个finding，S11/M32多主题漏标及导语证据不足已确认，整体不合格。两次HTML截图超时，视觉未验。见[#11安全证据](../diagnostics/WORKFLOW-REPORT-20261123-LUNA-29c8cdab.json)。
- **B24明确修复**：原生issue_reviews必须逐目录填写topic_checks（mentioned/note_zh）且与findings一致，来源工作单给全文/目录，按source_id upsert保全其余审核；数字列表标记/ca.不再误切为导语。finish再检查当前目录，原文不改、不靠宿主合成标签。受影响两组52项已通过（首轮48＋补齐旧原生夹具新必填项后定点4），workflow-model语法通过；pi-runtime未改/未重复retry.test.mjs，本轮B18仍覆盖同一步恢复。合成标签不代表真实语义已解决。
- **最后复验终态**：#12 run`7ab07dc2-31a8-465d-874a-737b08f7e556`，08:41:24.160Z→08:53:06.836Z，702.676秒、36请求/0timeout恢复/0完整全检。原题集08:53:06.809Z满72小时，既有expiryTimer触发`workflowArtifactExpired`，不是模型timeout或人工Stop；activeRunId=null、任务waiting。Luna/auto16384/272000、Settings PUT0、原方法/资料期限不变。见[#12安全终态](../diagnostics/WORKFLOW-REPORT-20261123-LUNA-7ab07dc2.json)。
- **本次实际验收范围**：只有prepared.json 148000字节和review.md 137966字节，无保存分析稿/正式MDHTML/四TSV；17次分析登记不等于54来源审核覆盖。到期前54来源/108原字段及ASIN、字节一致的预检已执行；完整产物检查函数未执行，B24真实语义/视觉未验。没有用#11的1787项结果回填本次，不能称稳定交付或目标完成。
- **历史#12收尾**：08:54:36.133Z已清除当时两到期定时器、自有临时正文/事件/函数与观察器并恢复fetch；当时原资料到期、旧额度用完的状态已结案。随后本次明确授权才恢复新输入，未篡改旧失败或到期记录。
- **本次恢复已完成**：09:19:04.783Z仅为当前任务新建并绑定三份输入：市场`08064eac-b491-4866-b409-9bb00866de9b`、自身`842483b2-a582-4fd8-b80f-6c90116536ca`、题集`093a274c-c320-4ef7-8675-e69e0e5c6f87`，均到11月26日09:19:04.783Z；54条/108原字段+ASIN/序号逐值相同，两问答字节数及SHA256与原输入记录一致，10题题集逐值保持，未改为探索题集或伪造冻结。只当前task.json/三新UUID文件变化，其他private/配置/服务/容器保持，重启/发布/恢复阶段模型调用0。见[预检TXT](../diagnostics/WORKFLOW-REPORT-20261123-UNCAPPED-RESTORE-01.txt)、[恢复TXT](../diagnostics/WORKFLOW-REPORT-20261123-UNCAPPED-RESTORE-02.txt)及[tmp恢复回执](../../tmp/workflow-uncapped-20261123/restore.json)。
- **#13实际失败与修正**：run`f2019388-3a40-4131-9f52-4bff8fea16d2`，09:21:35.141Z→09:25:22.444Z，227.303秒/11请求/12assistant/0全检/0timeout；S13带禁用表情的直接引用在同状态相同提交中重复，被无进展保护停止，不是额度。53588字节保存稿仅6章29行/66有效引文，无正式报告。引用工具本就拒绝表情，不能假称工具登记了坏编号；合成检查确认坏引用不登记、成功编号保持精确原文。本轮补充说明改为所有证据必须先workflow_quote成功、只复用返回citation.quote_id，拒绝项重选连续原文，不改原文/源码/规则。见[#13安全终态](../diagnostics/WORKFLOW-REPORT-20261123-LUNA-f2019388.json)。
- **#14真实终态**：run`e7eb0802-214c-44e5-ba75-e3ec94d54e7b`，09:30:39.128Z→10:21:52.424Z，3073.296秒，failed；236模型请求/13完整全检/0timeout恢复/87次结构登记/37修正事件，activeRunId=null。反复全检提示冲突标签至少需两段不同本条原文，最后M01的topic_checks与findings不一致被拒，随后未改内容再全检触发无进展停止；不是额度/调用限制。281921字节invalid稿有13章57行、54条三审核、9关注点/270发现/486逐主题判断，但无正式MDHTML/四TSV；完整产物验收器未执行，不能借旧轮结果。见[#14安全终态](../diagnostics/WORKFLOW-REPORT-20261123-LUNA-e7eb0802.json)。
- **本机Luna实际重放**：用户建议已落实；五有效输入10:31:05.206Z共575201字节进入隔离scratch，五文件字节/哈希核对通过，一次性127.0.0.1接收器已退出。Luna原样执行生产`report-check`，exit0但valid=false，精确定位S05 / information_clarity / conflict仅一段600码点引文；原Python要求同条答案两段不同短摘，故不是云端机器特有问题。最终Python只给总路径，原nextWork缺sourceId时回退M01，确有修正定位缺口。见[本机诊断/修复证据](../diagnostics/WORKFLOW-REPORT-20261123-LOCAL-LUNA-RESULT.json)。
- **B25本地修复已验、未发布**：只改workflow-model，在quote_id展开后、接受/version变更前执行原Python同条answer/短摘去重/conflict至少两段规则；坏块返回精确来源和finding证据路径，不补引文/标签、不改原文/Python/方法/hash/pi-runtime。新红测已复现旧代码误接受；新增B25转绿，受影响两组最终53/53通过。真实#14原稿按逐来源重放，前44条接收、第45条S05在Python前被拒，nextWork直指S05及`analysis.issue_reviews[44].findings[5].evidence`，原稿哈希不变、供应商0调用。源码hash73cb4f67255a6512a927cc1e6c27af50585de7d64284440c037c071a8384aff7；云端仍083436旧版，未发布/重启。
- **本机精确修复重放已完成**：同一Luna续接`73e636f0-0909-4be1-bec2-dc33d4776e8d`在独立副本仅修S05的信息清晰度finding，将不同出处的顾客噪声评价/厂家分贝说法记为待核实conditional，而非已证实客观冲突，并选择两段直接、不同的同条精确原文；不改输入或生产Python。真实`report-check` exit0/valid=true/0错误，`report-finish` exit0，生成MD49370字节、HTML72072字节及四TSV；out的10文件含validation，正式生成9文件，prepared在输入中，未混称十份正式新产物。主控实际2322项定点核对通过：只改`issue_reviews[44].findings[5]`的stance/note/evidence，五输入hash保持、54源/108原字段/13章57行/270发现、467引文/92比例/四TSV完整字节均核对。候选SHA774a27a23e4220858129464eed5e9cc17ec2011420a0a0190b7df94eb08981c6；这是失败稿的局部修复对照，不是fresh生成或同供应商对照，也不证明整体合格。见[本机诊断证据](../diagnostics/WORKFLOW-REPORT-20261123-LOCAL-LUNA-RESULT.json)。
- **内容仍未通过，不能再以文件齐全验收**：修复对照仍保留general唯一QA，将M06易用/M07除雪/M08续航/M09噪声等不同问题混为一题，故矩阵语义不合格。另Luna先前新写M01–M05的5源/30发现/53引文已由主控实际读原文及核hash；其自报字面通过不成立，M05一段证据含禁用符号，另有配件正向与档位负向合为正标签、M04引文未点明所称马达主题等明确缺陷，首五批未接收。剩余49源fresh报告、全54语义与视觉均未验；本轮诊断已完成，不继续用整轮云端重跑掩盖内容问题。
- **本轮诊断已收尾，不代表完整修复**：主控回执与源码hash一致性通过；已先clear三个自建sourceTimers、恢复原fetch、删除自有probe，再删除专用scratch临时目录37文件/2708320字节（含输入副本、失败稿副本、新写首五批和修复渲染候选），保留不含原文的安全诊断/核对回执。云端有效用户输入、失败历史、私有配置和服务未动；未开#15、未新发布、未改设置。后续若继续整体修复，优先修真实QA目录/语义映射和证据质量，再本机验收，不能以此次2322技术检查替代全54内容合格。
- **本机配置差异已只读核对**：本机revision5现有gpt-6-luna为Chatgpt另一渠道、输出4096/上下文1050000；云端为自用Pro、输出16384/上下文272000。文件哈希保持、Settings写入0，不显示端点原文/密钥。直接子代理及当前本机渠道均不能冒充云端同配置对照，尚未证明同供应商公平对照，也不据此推定云端故障原因。后续不得自动换渠道/改全局或新发布。

### 既有云端前端：附件手动删除＋完整前端联合发布（2026-11-20 17:33）

- 上传/生成附件可在全部文件、选题/报告成果中确认删除：实际删正文、释放配额、保留deletedAt历史标记，解除当前绑定，不连带删除其他文件；忙/跨任务/冲突/未确认拒绝，预览清空。后台B13临时鉴权HTTP/实际文件删除通过，前端工作流25项及生产/测试类型通过，最终生产构建通过。
- 17:33已发布完整前端，包含另一窗口国内库存/FBA/异常/总览和多行叠词。仅Agent重启，91私有文件/配置、API/Web/容器保持；线上临时合成附件删除与8公网静态文件哈希核验通过，实际用户删除0、模型调用0。准确发布/前置条件见[本批回执](../release/server-workbench/workflow-20261120T093042Z/RESULT.md)。业务API与0035迁移未发布，不称采购列/异常规则计数已启用。以下自动报告真实复验缺口仍保留。

### 前版云端：两 Skill 可编辑、跟随折叠及空正文补丁已上线（2026-11-20 17:21）；后续复验见上方

- 16:43批次已部署可编辑两Skill、完整资料与同会话续办、跟随/折叠前端；已获用户明确授权各跑一次真实模型：第一步33条推荐题成功生成双语Top5及10题题集，第二步40+14问答失败，准确原因是sections为空且54条finding全空。真实运行/文件哈希/原模型选择见[真实验收记录](../release/server-workbench/workflow-20261120T083813Z/RESULT.md)，不以离线测试替代该失败事实。
- 17:21后续补丁已部署：原生data、逐章workflow_section、空/重复章拒绝及缺章回执、相同内容不重复耗全量校验、全零finding必须复核。8项定向测试通过；仅Agent重启，91私有文件/配置及其他服务保持。准确版本与回执见[补丁发布](../release/server-workbench/workflow-20261120T091647Z/RESULT.md)。该发布批次没有再启动付费模型；后续真实复验见上方，自动第二步仍缺新版真实成功证据。
- 同一54条原始资料的较完整旧稿已另行复核恢复，原固定脚本通过，得到13章/32正文行、54条审核、19QA/10关注点/195发现、69精确引文及MD/HTML/4TSV。文件在private/agent/workflow-deliveries/4bd626bf-7dce-4849-8615-ca87f00b1657/recovered；恢复稿明确标记，不将云端failed篡改成功。详见补丁回执。用户不必重传，额外付费复验须另行确认。

### 上线前本地证据：两个工作流方法在 Skills 可编辑、完整数据随请求、报告提前结束可续交

- 选题/报告各自固定一个具名 Skill，工作区原「Skills → Skill 包」可查看、打开和编辑这两个完整包。不在单独的模板编辑器维护第二份。默认视图只读不写库；保存只改草稿，显式发布并启用后新执行固定实际版本和内容哈希。已存在的同ID草稿/发布不被覆盖，进行中的任务及旧结果不被重绑。使用步骤见[操作说明](ALEXA-SKILLS-DELIVERY.md)，受理/供给/回执见[契约§9](WORKFLOW-WORKSPACE-API.md)。
- 针对15:37「结论被拒、七项未收、模型文字收尾」：两个步骤在容量内直接把完整本轮资料交给所选Skill，不重复翻页；按来源/字段/原文段号或Unicode范围取引用，批量提交按部分独立验收。原Pi会话正常收尾但尚未交齐时在既有额度内续办，已交齐则由宿主做严格收尾校验；不创建第二个根运行，不把资金/模型失败或长度限制当可无限重试。右侧解释得到本任务已有终态/原因/文件回执。原Python业务算法和精确引文要求未改。
- **针对性证据**：工作流首次24项22过（既有20项全过）；最终B11五项5/5，含真实编辑HTTP的并发固定/启停/同ID保全、实际Pi SDK接本地模拟传输的40市场+14自身问答，先拒错引文并返回七缺项、模型主动结束后同会话补齐：1根运行、5个模拟请求、1次完整Python预检+严格渲染，收到13维MD/HTML及4TSV；长度与步数耗尽不重放、无进展有界终止、跨任务不读日志，错误替换不丢已接收草稿。初测揭示SDK抛错但落盘为length被误报连接错误、及整段引用含装饰表情会触发保留的正文规则；现按实际终止原因和精确句/短摘处理。包/Skills/原运行限额专项27/27，最终洞察包受影响2项另过。没有重复跑全站。
- **编辑器与真实原文**：原生产Vue `AgentSkillPackages` 在无浏览器的渲染器中通过9次临时鉴权HTTP实际加载两卡、打开、在正文追加标记、保存、确认发布、启用；两项改动均被工作流解析，非手写列表。验证脚本等待当前编辑ID及正文切换后才操作。生产解析器另接实际列表/详情通过。以前保存的真实问答54条、108个原文字段分为722段后逐字拼回，题集一致、原件哈希保持；没有修订或恢复历史报告。证据位于当前会话scratch的`two-skill-{workflow-tests,assets-and-limits,pi-recheck,b11-final}.log`、`two-skill-{real-source-parity,ui-receipt}.json`。
- **此节原本地边界**：上述为部署前证据；随后实际发布/真实模型及报告恢复以顶部和发布回执为准。上轮前端跟随/折叠现已随16:43版启用，多行叠词未混入。

### 当前云端：报告精确引文与同轮有界校验修正（2026-11-20 15:28 Agent-only已启用）

- 用户再次提供14:06:40失败提示，已实施而非仅诊断：`workflow-model`在报告分块接收前检查全部evidence精确原文、来源/字段和Unicode长度，返回最多50个安全JSON位置及总错误数；拒绝块不污染已接收部分。新增本轮隔离的`workflow_quote`批量1–20条、去重/不可变登记最多512条，复用quote_id并由宿主展开，禁止跨运行借用；保留直接精确引用及附加字段交原校验，不归一化标点/模糊匹配/删除坏引用过关。
- report提交新增显式`mode=replace`只替换相应部分，默认append兼容；`workflow_finish`在模型仍运行时调用固定`report-check`及原`insight.validate`，失败返回安全位置/原因与剩余次数，模型在同一runner/run/RunBudget内修正。仅`passed-host-check`后结束，正式MD/HTML/矩阵仍由严格`report-finish`产生；select/chat不增加修正工具，普通权限和业务算法未改。细节唯一见[契约§8](./WORKFLOW-WORKSPACE-API.md)。
- 全轮8次无效提交、3次完整校验，原步骤/总时限不重置；校验期间锁定提交，超限是failed而非用户cancelled，保留有界最新拒绝候选或未完成已接收稿为invalid。输入过期不重新保存内存正文；仍实际清理临时文件，模型/引文返回共用原读取额度，展开后的分析受2MiB门禁。未改上轮前端跟随/折叠或多行叠词源码，未新增API/DTO/依赖。
- **离线证据：** 工作流首次20项19过，唯一失败是测试夹具`secret`键先触发原敏感信息门禁，改用非敏感marker后定点1/1过；收尾核对空字段、Python Unicode strip一致性及附加字段保留后，最终B10六项**6/6**，原14项保留首轮通过证据，不伪称最终20项再次全跑。涵盖同一假runner先拒绝坏引用→真实Python全量映射失败→replace修正→真实13维MD/HTML及4TSV，次数上限、失败草稿、原budget保留、真实check子进程取消/到期、敏感原始异常不回显、编号隔离/不可变、读量/展开容量和非report工具边界。两源包因共享runtime说明同步，包检查**6/6**；三个Node运行模块及测试语法、host.py内存编译通过。
- **真实旧稿回归：** 最终生产`WorkflowEvidence`读取之前保全的11:36旧run prepared/analysis，54条中已知34处错误全部在接收前识别，首处`analysis.conclusions[1].evidence[1]`；前后两原件SHA256与原导出一致。仅机制验收，不是替旧稿修改引用或证明它的后续业务语义合格。14:06新失败只有用户文字，未新取云端产物，不将旧稿34处精确归因到新run。
- **本地日志：** 本会话scratch：`report-repair-workflows-first.log`、`report-repair-structural-feedback.log`、`report-repair-b10-final.log`、`report-repair-packages.log`、`report-repair-real-draft-receipt.json`及`verify-report-repair-real-draft.mjs`。一次小编辑行号错位已回读按方法边界更正，最终语法/六项回归为更正后证据；源码检查与下面实际发布分开。
- **随后云端启用：** 用户明确要求“发布到云端”，15:28已仅发布8个报告修复文件，Agent重启加载，原前端/业务API/Web/容器、65个私有文件及保护配置保持；仅Agent模式经本地保全夹具验证，逐步TXT/版本/准确回执/回退唯一见[本次发布](../release/server-workbench/workflow-20261120T072542Z/RESULT.md)。正式Host4关键资源、匿名401、新模块纯内存能力与运行状态通过；未付费模型重跑、未恢复历史报告、未做浏览器/真实模型语义验收。本机服务未重启，下节前端增量未混入。

### 仍待发布的前端：任务对话跟随滚动与可折叠执行过程（源码/离线完成）

- 用户反馈列表不自动下滑、进度刷屏并询问公开回复。Opus实现`WorkflowChat`→新增`useFollowScroll`仅控制自身列表：初始/同ID正文增长/终态自动跟随，上翻暂停，回到最新恢复；v-show重开在DOM刷新后处理，暂停者保留位置，输入草稿不丢。`groupTimeline`将同run连续状态/进度归为默认折叠的“执行过程”，实时摘要/真实计数更新，展开选择跨快照保留；公开消息、上传/成果链接、错误与终态仍在原时序可见，全量事件不丢。
- 公开正文原`text_delta→message`链路保持；未输出新正文时仅显示诚实等待提示，不伪造Agent发言、不展示thinking或百分比、不增加模型调用。主代理只读核对后端路径，本轮没有改后端、方法或之前待实施的报告引用纠错。
- **证据：** 工作流专项 **24/24**，新增2项覆盖纯分组顺序/稳定键及真实Vue＋假滚动尺寸的初始跟随、同ID增长、暂停/恢复、展开保留、显式失败、隐藏重开、任务切换和清理；主代理核对实际源码/断言/日志。日志为本会话scratch的`follow-batch-agent-workflow.log`与`follow-batch-receipt.txt`。同轮叠词的排序复制修正没有再改工作流，未重跑此24项；联合类型/构建与叠词证据见[小工具交付](../tools-word-repeater.md)。
- **边界：** 此增量仅本地前端源码及已执行离线/静态检查完成，浏览器视觉与真实滚动/流式交互未验收；80px为近底阈值。后续报告修复采用Agent-only发布，云端前端仍原样保留13:41版本，不包含本节新增自动跟随与进度折叠；本节前端工作未触发私有配置/模型/业务/服务器操作或本机服务重启。

### 前版：工作流全流程展示与72小时附件清理（源码/离线完成，2026-11-20云端已启用）

- 用户四项要求均已实现：共性选题“本阶段成果”默认折叠、题集当前Top5一键复制、右侧全流程与公开流式正文、全部工作流附件满3天实际清除。契约唯一见[工作流契约§7](./WORKFLOW-WORKSPACE-API.md)。主代理后端，Opus前端；前两次显式high通道403均无工具/源码改动，用户指定CPA后用子代理登记默认配置成功完成实施及一轮集中修正；不把默认配置名称当作底层供应商身份核验。
- **前端实现：** 仅select成果初始折叠；复制origin=top5当前collection_question，一行一题，含未保存编辑、不保存/冻结，复用现有HTTP-safe剪贴板函数且未改叠词生成器。全量游标历史、500ms运行观察、消息ID去重与正文增量替换、上传/指令/脚本进度/成果链接合并显示，终态读完后停止，仍保留未知请求完整body与离页不取消。文件到期禁用所有使用入口、清除已载预览/题集正文，历史元数据保留。集中修正剪贴板迟到成功不能覆盖新编辑，以及过期题集可显式解除绑定后再确认报告；不静默忽略、不自动模型调用或伪称严格共同题可比。
- **后端实现：** 上传/绑定/题集事件、执行方法指令、公开回复分段持久化/合并刷新，失败/取消/重启保留部分正文与准确状态；不保存thinking/工具原始文件正文进事件。附件按原createdAt+72小时，含归档/invalid/中间稿/题集/报告，删除实际文件释放配额；启动补清、每分钟清理及使用时410门禁，输入运行中到期停止并清临时副本，孤立文件/遗留job覆盖；共享当前任务对象避免被流式写回复活。新增PATCH显式null解除题集绑定，revision/忙/归档门禁和历史保持。普通模块数据不动。
- **实际后端证据：** 三个改动Node模块语法及工作流专项13/13保留有效；最后只补跑新增解除绑定回归1/1和store语法，非伪称最终14全量重跑。临时存储/假模型/真实Python及鉴权回环HTTP，涵盖完成前磁盘流式、部分回复、精确72h删除、定时实际删除、运行中副本清理、旧引用410、解除绑定后显式报告与无模型副作用。
- **实际前端/集成证据：** 初版20/20；主代理核对源码与输出，集中修正后专项22/22，已安装vue-tsc.cmd生产/测试类型检查exit0。初版报告的类型日志因Tee空输出未创建，不能用旧同名失败日志证明；最终`cpa-r1-receipt.txt`记录精确绝对日志及exit0，空日志文件实际存在。主代理实际后端回执→生产parser（34附件/4运行/98事件/8消息、实际过期响应）通过；最终前端API→临时鉴权Agent PATCH→解析器4请求通过，409保绑定、显式null/元数据保持、模型0。最终Vite build exit0，仅既有>500KB warning；未跑全站/无关套件。
- 证据在本会话scratch `acde72e4-40d2-41e4-ad72-581d0db99b99`：`workflow-stream-retention-first.log`、`workflow-expired-unbind.log`、`cpa-r1-{receipt.txt,test-workflow.log,typecheck-prod.log,typecheck-tests.log}`、`workflow-retention-parser-seam.log`、`workflow-unlink-http-seam.log`、`workflow-stream-retention-vite.log`。临时数据已清理，未访问真实private/模型/业务或服务器。
- **云端启用：** 用户随后明确授权上传及调查失败，2026-11-20 13:41已配套发布；范围、仅Agent重启、12附件到期字段补齐、47其他私有文件保全、正式Host供应及既有任务DTO/公网确认唯一见[本次发布](../release/server-workbench/workflow-20261120T053234Z/RESULT.md)。源码/原离线检查不重复；本机Agent未重启。视觉/真实流式交互及模型语义质量未验收，云端到期清理规则已加载，本次尚无已到期附件而实际删除0。
- **当时报告失败已定位、未恢复：** 用户报告的11:36:46那次run已取回6个关联文件，用同版本脚本原样离线复现：300处引用中34处不是对应原文子串，23个不同组合，含引号差异和实质文字差异；完整证据、耗时归因与后续建议唯一见[诊断](../diagnostics/WORKFLOW-REPORT-20261120.md)。该发布批次未实施纠错；后续本地修复见顶部，不将发布成功或本地机制通过视为历史失败报告恢复。

### 前版：工作流库、任务工作区与 Alexa 两 Skill 迭代（源码/离线完成，本机及云端已加载）

- 新增`/agent/workflows/:taskId?`，原普通对话/知识/Skills/角色/模型设置及其他工作台模块保持。主代理按用户明确授权接手后端，Opus负责前端；受限Codex未改文件，不再调用。固定API、任务/产物版本、模型/脚本边界唯一见[工作流契约](./WORKFLOW-WORKSPACE-API.md)，操作与资产见[Alexa交付](./ALEXA-SKILLS-DELIVERY.md)。
- 已实现：模板与任务分开；JSON分角色上传/原件保留/绑定；模型选择、独立阶段Task/Run身份、真实持久进度、同键同请求幂等、停止、重启中断不重放；固定prepare→模型结构化提交→真实计数/校验/同源完整MD-HTML及JSON-TSV；可编辑/冻结题集、市场-only/跳过选题、无答案状态、历史文件和鉴权下载；任务成果对话只解释不重跑。前端保留未知提交的完整请求体，截断用真实flag，HTML预览空sandbox禁脚本/网络。
- 两源包增加structured-output，更新SKILL/runtime/报告与创作说明；保留ASIN并集、原题/采集题分离、逐主题状态、质量纠正、十三维和共同题/探索分层。固定程序已在`agent/resources/workflows/alexa-v1`，运行不依赖参考目录/scratch。普通包scripts仍空、access=none、requiresExecution=false，不扩大普通会话或业务权限。review仍draft、checks false、trials空；未bundle/导入/发布正式库。
- **后端证据：** 新增`workflows.test.mjs`共7项均有有效通过证据：首次6项5过，HTTP链夹具两处错误（未引用标签却断言转义、快结束假模型等待活动表）定点修正；最后受影响4/4通过，其余3项未变化保留初次通过。覆盖真实Python/临时鉴权HTTP双阶段、原文保护、market-only与无答案、完整报告和4TSV、旧报告保留、任务解释、固定Skill身份、健康活动数、幂等/忙门禁、取消/中断、跨任务与直接路径/网络/子进程/输出限制、未完成分析invalid。未连接真实业务/模型，6个新增或接线Node模块语法通过。
- **Skill证据：** 更新后的两包`alexa-skill-packages.test.mjs`6/6，真实临时save/publish/export/reimport、相对资源、普通asset-tools无扩权/分段读取、共享说明一致与draft禁止bundle。此前参考Python选题18/18、洞察68/68保留历史证据，本轮未重复未变全套，不冒充新宿主测试。
- **前端及接缝：** Opus首次专项12/12、关联agent-workspace19/19；修复轮专项12/12及生产/测试类型检查通过。主代理核对源码/日志，并以实际临时后端回执送入生产解析器：34文件、4运行、82事件、完整预览/下载URL通过。最终只重建Vite以纳入修复，exit0，仅既有>500KB提示；未重复类型检查或全站测试。关联erp-presentation51/53中已有路由数和fbaTransit正则两项失败保持，不作为本模块失败或擅自修复。
- 证据在session scratch `acde72e4-40d2-41e4-ad72-581d0db99b99`：`workflows-first.log`、`workflows-affected-final.log`、`workflow-skills-final.log`、`workflow-http-receipt.json`、`workflow-parser-seam-final.log`、`r1-test-workflow.log`、`r1-typecheck{,-tests}.log`、`workflow-vite-final.log`；首次接缝脚本误假定esbuild可导入，改用已安装Vite完成，无依赖变更。临时数据清理，未读真实private。
- **本机加载：** 用户随后明确授权“重启本地服务，我先查看”。核对实际进程与Agent空闲后，5091由PID21352→17888、5174由PID12480→2052；5080业务API保持PID17732。两个后台任务分别`17d222fb-c325-4ab2-b54a-93551688663c`、`8a86c09c-8ea7-4f3c-8af8-2acf60114e58`。仅在新Agent进程通过YFN_WORKFLOW_PYTHON指定已有Python3.11，未修改私有配置；必要鉴权凭据仅内存使用、不回显。只读确认activeRequests=0、alexa-research v1模板和Python available=true、前端页面/真实Vue模块200；未创建任务或调用模型/业务。入口`http://127.0.0.1:5174/agent/workflows`；步骤见`tmp/agent-local-workflow-restart.txt`，回执为本会话scratch的`local-workflow-restart-receipt.log`。后续不凭本条旧PID操作。
- **云端加载（2026-11-20）：** 用户明确授权上传并确认同时包含最新叠词生成器修改；前端和工作流宿主/内置方法已发布，正式Skill库未自动导入或改写。新版本、唯一Agent重启、Python3.12.3能力确认、私有/模型/会话及API保全、两公网入口和回退位置统一见[本次发布](../release/server-workbench/workflow-20261120T030943Z/RESULT.md)。前端并发修改被上传前门禁拦下，经用户确认重新构建新批次，未把旧包当最新发布；本机服务未随此次云端操作变更。
- **未验：** 未浏览器/截图，源码及已执行静态/合成组件检查完成，视觉/真实交互待用户查看；真实模型语义/容量、原业务样本、云端实际调研和下载未验。受限可信内置Python有应用级限制，不是通用恶意代码OS沙箱。两方法源包review仍draft，不把运行资源部署/端点可用当作正式Skill资产审批或模型质量认证。当前无已知发布阻塞。

### 当前本地：目录型 Skill 创建器（2026-11-19；无云端动作）

- 用户明确要求以 Zach 的思路制作自己的创建器，并补充“已有经验与没有完整方案时都应提出方案、不同点和见解，不完全迎合”。已落地开发助手[yfn-skill-creator](./skills/yfn-skill-creator/SKILL.md)：19个文件，含精简入口、6份按需参考、5份模板、3个合成教学案例、8个创作验收案例定义、来源说明及2个离线检查脚本。六维按需提取，不机械问卷；有据挑战、替代方案、用户选择和待验状态分开，不强造异议或偷改原稿。
- PI本地注册`yfn-skill-creator`成功、lint为空；注册文件只发现并读取项目目录原稿。原`yfn-skill-authoring-delivery`项目原稿及注册入口已衔接新创建器，交付命令/版本保护继续复用既有CLI；项目AGENTS/Agent README及两张地图同步。原`参考/SKILL创建/skill-authoring-assistant`和五份上游下载保持不动，不复用其DSH工具/字段，不创建第二套业务包格式。
- 实际验证：`node docs/agent/skills/yfn-skill-creator/scripts/check.mjs`结构/相对引用/资源可达/案例与模板检查通过；`node --test docs/agent/skills/yfn-skill-creator/scripts/check.test.mjs` **8/8通过**，含缺资源/断链/越界/孤立资源、错误元数据、伪造批准或试用结果、案例非法字段、真实宿主七段模板、合成SOP逐字往返及draft拒绝bundle。临时源与store仅在session scratch，测试后清理；无网络/真实private访问。证据日志在session scratch `acde72e4-40d2-41e4-ad72-581d0db99b99` 的`skill-creator-structure.log`、`skill-creator-tests.log`，永久测试在创建器scripts内。
- **验收边界：** 8项离线测试不等于8个创作案例真实模型通过；教学对话与案例只是定义，模型是否持续提出有用见解、真实业务质量与用户试用仍未验。本轮未额外调用模型/浏览器/子代理，未运行下载脚本、生成正式业务Skill或候选、读取私有配置、发布/启用云端或启停服务；不重跑未受影响的Agent/工作台全量测试。本地创建与注册完成，无已知实现阻塞。

### 历史云端：本地完成应用配套推送与重启（2026-11-19；Agent已由上方工作流版替代）

- 用户明确授权服务器推送/重启并禁止冒烟、边界测试。前端（含自动接回）、业务API和Agent已配套发布；准确版本/进程、配置补齐、数据保全及逐步TXT唯一见[应用发布](../release/server-workbench/APPLICATION-RELEASE-20261119.md)。本机服务未操作，本机private/Skills未迁移。
- 本轮没有任何测试套件、HTTP/健康/业务接口/数据库连通性探测、模型/Embedding/采集调用，仅记录包完整性、配置保全及进程状态。部署与重启完成，不等于功能、真实模型/断线恢复或视觉验收；用户刷新云端并正常重新登录后使用，不自动追加测试。
- 下方11月16日发布的版本、PID、会话/文件数量均是历史回执，不再作为当前运行身份。已有源码验收记录继续有效，不复跑。

### 自动接回：本机实现记录（2026-11-18；后续云端事实见上方）

- 用户要求关页面/切标签不停止任务，确认自动接回只本地，后续授权主代理接手完成余项。根运行`POST runs`原本已与HTTP连接解耦；本次仅Codex/astra前阶段修改`AgentChatView.vue`：首次/手动打开running会话→GET根run列表→最新accepted/running→GET保存事件及终态会话，不重发消息或调用模型。无可接回run/列表错误保留原提示，切会话/卸载作废迟到响应；显式Stop使用接回run id，退出登录行为保持。
- 证据：新增`agent-root-reattach.test.ts`8/8（真实Vue＋合成fetch，含实时正文、完成替换、无POST、切换/卸载/迟到、无run/错误、明确Stop）；生产/测试类型和生产build通过。本轮主代理核对实际代码、断言和日志，不重复未变测试；Vite真实AgentChatView模块200并含接回实现。日志本会话scratch `amz-switch-logs`，模块核验[回执](../../artifacts/2026-12/amz-monitor/switches-ui-before.json)。
- 本机Agent5091/PID21352保持，未重启/修改Agent服务或私有会话；自动接回前端已由Vite5174提供。本轮仅其他模块API重启，需正常重新登录。无浏览器或真实模型断线/恢复验收，不将源码/合成检查冒充视觉或真实推理质量。
- **运行位置边界：** 浏览器切标签/关闭只停止观察；已受理根run由在线服务继续执行。使用本机Agent时本机断电/关机仍中断，服务重启仍interrupted且不自动重放。使用持续在线的云端Agent时关闭客户端电脑不等于关闭服务；本增量后续已随上方应用发布，真实断线/恢复质量未追加验收。

### 当前本地：对话制作 Skill 与云端单包交付工具（2026-11-16；无本轮云端动作）

- 用户授权落地后续仅需在开发对话讨论的协作机制；已注册开发助手 `yfn-skill-authoring-delivery`（skill_manage lint为空），项目原稿/流程/CLI见[交付说明](./SKILL-AUTHORING-DELIVERY.md)。`agent/skill-sources/`保留未来业务包源，未生成具体业务Skill或迁移旧包；开发助手Skill不是经营Agent业务包，不上传正式运行库。
- `agent/scripts/skill-workflow.mjs`开发侧CLI：init固定骨架、复用宿主临时store验证、审阅候选与文件哈希、checkout云端基线、inspect差异、单包save/publish/new-only enable/verify、unknown只GET核对；云端命令强制先有一致TXT，保护并发/未发布编辑/删除、原启用状态和旧release。复用现有接口，无新依赖/前端/业务权限/运行宿主修改，不写角色或任务pin，不复制private。
- 实际验证：初版新增16/16；补真实临时回环HTTP后直接关联31/31（17新+14现有）；Agent语法及完整离线245/245通过。随后Astra唯一只读审查发现回执ID、相对路径、首尾空白三项具体缺陷，主代理修复并补回归，最终受影响专项20/20及语法通过；没有再全跑，不混称最终248全量已验。真实CLI init/validate冒烟仅session scratch通过，真实模型/经营客户端调用0。
- 日志位于本轮session scratch `25c85bc5-3ce9-430e-a31c-7f5204afbf70` 的 `skill-workflow-{first,related,agent-check,final}.log`；永久回归为 `agent/tests/skill-workflow.test.mjs`。HTTP样例是临时端口/临时数据，不是现有本机服务或云端管理写入验收。
- 本地工作流交付完成，无已知实现阻塞；未读真实private/建隧道/调用云端/启停服务/模型付费/浏览器/应用发布。未来具体业务包正式交付必须核对本次授权、实际受保护连接和云端最新状态；本地完成、云端可用条件与真实质量分别报告。云端运行事实保持下方原记录。

### 历史云端增量：HTTP发送卡“等待模型响应”修复（2026-11-16 15:00）

- 用户授权两端只读诊断及仅云端前端修复；生产仅AgentChatView.vue变化。HTTP缺少crypto.randomUUID且调用在try外，设置运行中后抛错、无请求/无finally；改为try内getRandomValues安全随机键，异常保草稿/清状态。真实Vue模拟原缺陷3项准确失败，修后最终11/11、测试类型/生产build通过；无真实模型/浏览器验收。
- 当次静态/current=`agent-http-chat-20261116T065842Z`，151资源字节和公网7/7通过，当次所有服务/容器零重启；12会话/25私有文件、模型revision9/2渠道保持。API/Agent当时仍使用各旧版本，现已由上方发布替换、旧目录保留。完整历史诊断/包/回执及边界唯一见[结果](../diagnostics/agent-waiting-20261116/RESULT.md)。
- 用户先复制未保存问题，再Ctrl+F5刷新云端Agent并发送一次；不自动重发、不改限额/模型、不追加付费测试。源码/静态启用完成，无发布阻塞，实际模型回复仍待试用。下方以前发布事实保留为历史。

### 历史云端：Skill中心与只读基座配套发布（2026-11-16）

- 用户明确授权最新Agent云端同步；版本`agent-ui-20261116T020333Z`于10:07 +08启用，前端146/Agent53公共文件；710项构建输入前后及打包上传前一致，归档白名单/独立解包/双侧秘密排除通过。实际步骤和回退唯一见[本次发布](../release/server-workbench/AGENT-FOUNDATION-RELEASE-20261116.md)。
- 10:07Agent发布时12会话/25文件/模型revision3/1渠道为历史基线。11:13性能/14:34诊断发布仅重启API，15:00聊天修复只切静态，当时API/Agent仍保留各旧运行目录。11月16日后续模型revision9/2渠道与数据保全见[历史聊天修复](../diagnostics/agent-waiting-20261116/RESULT.md)；当前运行与保全只以上方最新应用发布为准，不用旧摘要恢复云端。
- 18项服务器布尔检查＋1个旧会话新接口样本、146个实际供应文件字节、公网匿名10/10通过。task-context/runs从404变200；健康/鉴权正确。真实模型/Embedding/MCP/经营查询/资产写入/采集/迁移0，私有上传0。非生产视觉、真实CRUD/下载或经营质量验收，HTTP无TLS保持。
- 下方125本机与590/590检查仍为有效源码/合成验收证据；本次不重复未受影响的功能测试。性能修复已本机及云端配套加载，源码/SQL等价/本机证据只见[收尾](../performance-quality-closeout-20261116.md)，真实云端样本/供应字节与发布边界见上述最新发布，不能把业务样本等价当Agent模型质量验收。

### 前一阶段：只读基座本机加载、关键浏览器验收与旧前端回归清理（2026-11-14；后续云端事实见上方）

- 用户“125执行”授权本机配套加载、浏览器验收和旧Agent前端失败处理。源码范围仍按两份规格及[只读基座接口](./READONLY-FOUNDATION-API.md)，原[Skill中心接口](./SKILL-CENTRIC-API.md)继续有效；本轮无Git/子代理、真实模型/Embedding/MCP/经营查询、私有迁移或服务器操作。私有资料只作本机加载所需的有限鉴权与直接相关保全，不回显秘密或会话正文。
- **任务与结果：** 原TaskStore增加独立lifecycle、人工revision、最新根run/结果版本及未解决问题；每根run结束追加不可变结果，旧latestResult保留兼容，旧记录读取适配不迁移。不因运行结束关闭任务，不将verified改为true；未再次记录缺口时不自动清掉旧问题。task-context开始/更新/关闭、旧pin和受信产品规则保持。
- **运行：** 新显式POST runs与原NDJSON messages分开；requestKey同键同请求在忙中/终态复用，异请求409，新键遇忙拒绝不排队。接受记录先于模型/业务，沿用ExecutionRecorder根ID；单run原子JSON日志、有界分页/游标、真实模型请求/工具/资源/正文delta/retry rollback及终态检查点。新协议断线只停止观察，明确Stop才取消，重启标interrupted不自动重放；服务启动仅修复新run缺失投影，历史无日志不伪造。日志不保存thinking正文或原始供应商错误。UI可核对未知提交、接回已存过程。
- **权限与Skill/知识：** 子角色inherit不能越过evidence-only父权限，直接调用也使用已存父上下文；单层/共享额度保持。Skill目录提示增加真实hint，已激活/已读/结果仍分开；文档正文扩展与检索片段位置分开，防止将片段offset当整篇已读。目录/Knowledge/旧文字/角色/发布语义沿用，不新建执行工具。
- **引用与人工闭环（续接已补齐）：** skill_result的Finding支持精确固定结构定位、显式claim及独立checks（身份/业务窗口/实际币种/全量分页/ASIN归属/快照）。固定decimalDifference只从已存同口径、不重叠等长完整窗口的数量/金额计算精确差值，拒绝跨筛选/币种/裁切/缺数；不是自由文本、比例、汇率或因果认证。实际引用业务ID纳入不可变结果。M4历史消息保持pendingReview；人工审阅、自报处理和复查基线/观察窗独立版本保存，重叠已存基线窗口时明确拒绝，所有状态均不执行。工作台只适配diagnostic_advertising精确children及review_advertising的budget/targets/search-terms三表，不强转ads_*或跨活动汇总，不伪造会话businessScope。
- **固定成果与界面：** 原任务面板增加AgentFinding分开展示定位、声明、口径checks和固定差值，不用绿色定位代表结论正确；建议卡显示工作台原operation/table/scope，复查保留原对象及证据、用户明确发送才运行。报告保留核查结果与建议sourceRef，固定结果+模板+格式幂等、转义HTML与鉴权下载保持，无新增模型/数据刷新。沿用原外壳和样式，无新依赖、业务API、SQL、采集或权限；CSV/Office/全局文件平台仍不建设。

| 本次有效检查 | 实际结果与边界 |
|---|---|
| Agent完整检查 | 续接最终`npm.cmd run check`语法及228/228通过。之后只收紧totals裁切的差值门禁并加直接断言，受影响`foundation-evidence.test.mjs`最终6/6通过；未再机械全跑。 |
| 后端直接关联 | 25/25涵盖新证据/工作台建议、原M4、根运行与报告；新增6项含真实Pi SDK→workbench_query→skill_result→建议→不可变结果、三张复盘表精确适配、反例/缺数/共享/币种/分页/大数差值、报告来源和复查重叠拒绝。与完整检查重叠不累加。 |
| 前端新增与生产接缝 | `--only agent-readonly-foundation`9/9通过，生产parser解析实际临时后端会话/结果/建议/差值，真实Vue展示分项checks/原来源、保存原复查基线、409草稿与旧版本、报告/GET接回/legacy行为。响应夹具仅tests内，生产不导入。 |
| Agent前端全组 | 本轮新鲜基线579项511过/68失败；按实际组件迁移旧CSS/控件/入口及messages假传输，保留权限、安全、精确证据、未知、草稿/冲突和会话隔离断言。最终`--only agent`590/590通过、107组，无跳过；基线67/68及中途589/590均不再代表最终结果。新增原生宿主生命周期错误捕获，不吞渲染错误。 |
| 类型/构建 | 最终`typecheck:tests`通过。浏览器发现独立设置动态外壳传空class引发fragment继承warning，仅改为嵌入态传class；受影响执行限制36/36、工作区19/19、证据联动14/14复测通过。最终生产build（含vue-tsc）exit0，`built in 4.83s`，仅既有>500KB warning；未改依赖。590项全组在该一行展示修正前，修正后只复测受影响组，不冒充重新全跑。 |
| 失败处理 | 旧标签/选择器、旧Element输入与上浮面板断言按原稿当前卡片/原生控件/弹窗迁移；聊天夹具改为POST runs＋GET events＋GET session，保留拒绝/重试/方法消耗/重跑不耗草稿。记忆冲突断言改为保护本地编辑与原版本，而非要求丢弃。中途缺翻译导入、测试hook返回值及未用变量均已定点修复并通过类型/最终检查。 |
| 本机加载 | 空闲核实后仅Agent5091由PID9060→21352，API5080 PID22276、Vite5174 PID21564保持；新版6会话runs路由可读、匿名health401。模型revision5/2渠道、6会话和10个直接相关私有文件前后完全保持，unchanged/sameSessions/sameSettings均true。后台任务`6d362484-8b07-4f1e-8a84-8bd7beb34f42`；后续操作仍须重新核对PID。 |
| 浏览器关键状态 | 真实生产Vue＋全部API合成拦截；1440×760、390×620、768×844 iframe CSS视口横溢出0（非真机）。已看截图与交互：导航开关、输入/发送可达、高级面板内部滚动、短屏任务弹窗、根run/保存事件/结果分项checks与固定差值、模拟报告状态、审阅409草稿保留/禁存、卡片关闭重开保草稿、Skill编辑/预览/历史、独立设置、空状态/可见读取错误/中断标记。未知API404不落真实服务。不是全页/像素/用户审美批准，真实存储写入/下载与模型经营质量未验。 |

本轮续接证据在同一会话scratch `2f184959-4a34-425a-9bcd-4596962330bb`：`foundation-evidence-agent-final.log`、`foundation-evidence-related.log`、`foundation-evidence-backend-last.log`、`foundation-evidence-frontend-first.log`（最终9/9）、`foundation-evidence-advice-frontend{,-final}.log`、`foundation-evidence-types-{first,second}.log`、`foundation-evidence-test-types.log`、`foundation-evidence-build-final.log`及真实临时`foundation-evidence-receipt.json`。永久回归副本为`frontend/tests/fixtures/agent-foundation-evidence-receipt.json`，旧基座证据与夹具继续保留。

本轮125证据同一scratch：`agent125-runtime-{before,after}.json`（有限保全/启用）、`agent125-baseline.log`与`agent125-failures.json`（基线）、`agent125-full-final.log`（590/590）、`agent125-types-final.log`、`agent125-*-settings-final.log`、`agent125-build-final.log`；关键浏览器回执`agent125-browser-receipt.json`，截图`browser-screenshot-1794659138981.jpg`（桌面）及`browser-screenshot-1794659223797.jpg`（短窄屏）。夹具仅tests内，无生产导入；报告POST只内存模拟，审阅PUT只模拟409，未点下载、未真实登录或经营/付费调用。

**完成/未完成核对：**

| 项目 | 当前结论 |
|---|---|
| F0只读门禁、F1 Skill/知识接缝 | 源码及离线证据完成；不新建业务写工具、脚本执行或MCP运行。 |
| F2任务/结果、F3幂等记录、F4接回与结构化引用 | 核心源码/离线完成，含本轮口径与固定差值；新协议断线可接回，同进程运行，不是重启自动续跑。 |
| F5建议/反馈/人工复查 | 原ASIN M4＋两种精确工作台来源源码/离线完成；其余来源拒绝，不增加通用推断器；人工复查只填入请求并由用户明确发送。 |
| F6固定Markdown/HTML成果 | 源码/离线完成，含来源/核查与鉴权下载；真实下载及一店≤3ASIN试用未验。CSV为可选后置，不属于未完成必做项。 |
| 本机配套加载与关键视觉/交互 | 已完成上述本机加载及有界合成浏览器关键状态验收；不等于全状态视觉终验、真实CRUD/下载、模型/Embedding/一店≤3ASIN业务质量。后者仍未做，需独立真实范围/预算。 |
| 真实私有资料迁移与云端发布 | 本阶段未做；2026-11-16已获独立授权并完成公共代码云端发布，见顶部。真实private资料迁移仍未做。 |
| 旧全量前端失败 | 本轮最终590/590已通过；一行设置展示修正后受影响三组复测通过。旧67/68失败数量只作历史，不再作为当前待办。 |

本轮125范围已完成，无已知阻塞；不自动追加自由文本/因果认证、任意计算、更多建议来源或真实经营试用。本机运行加载、合成视觉/交互、离线回归与真实经营质量分别记录；后续云端发布已完成，准确事实见顶部，不从本阶段历史文字推断云端仍旧版。

### 前一增量：Skill 中心源码、离线验收及本机启用（2026-11-13；未云端部署）

- **用户批准的本地开发已落地，无本轮已知源码阻塞。** Opus 完成前端主体，主代理完成后端、接口、实际临时响应接缝与最终集成修正；规格见[开发文档](./SKILL-CENTRIC-DEVELOPMENT.md)，增量接口以[Skill 中心接口](./SKILL-CENTRIC-API.md)为权威。本节与以下当前发布事实分开，不能把源码当成运行版本。
- **统一目录包和文件编辑：** schema2 固定四目录（含空目录）、七段入口诊断、60000字符上限；卡片进入固定树/MD编辑/预览，切文件保留修改，离开提供保存/放弃/取消，409保留草稿。保存/发布/启用分开，草稿配置不影响当前发布配置，`publishedConfig`决定可用性，非运行草稿不能阻止停用；发布不替换任务/角色/历史精确版本。旧文字和独立方法保留兼容入口；显式转换原文入`sops/legacy.md`，pending期间旧能力保持，新包发布启用并复核旧版本后complete，不删除历史、不自动迁移private。
- **任务与渐进知识：** 未关闭任务跨轮延续；任务栏显式开始/更新/结束、精确Skill pin、expectedTaskId及迟到保护。最多五个受信产品经原业务范围与精确ASIN响应核对，只用于知识匹配，不改变none/asin/workspace。卡片显式摘要/有效期/复核日、独立多产品匹配；小提示→有界正文，文档扩展仅限本轮检索命中版本。真实hint/read、检索返回片段与业务证据分开；缺失旧记录保持未知，不造引用或质量分。
- **主动创作与长期约定：** 手动、开发导入、网页AI汇入同种包；选定对话/任务→候选→一次确认仅保存草稿，并可“打开草稿”进入Skill/卡片/记忆管理。记忆区分稳定偏好/带期限目标，同ID版本更新，明确keepActive才维持active，日期过滤和历史查看保持。工作区目标按上海今日，精确范围按调查截止日；停用不擦历史。不自动学习/发布、扫描全库或开放模型写库/脚本执行。
- **前端结构与原行为保留：** 日常Skills统一包，知识为卡片/文档/长期约定/检索管理，Embedding完整编辑集中模型设置；批准原稿风格、全宽对话/输入、一键数据权限保持。主代理最终补齐旧任务pin可选、冲突重载不丢记忆正文/期限/旧revision、已发布配置门禁、当前任务产品绑定与草稿打开导航；真实浏览器视觉/交互本轮未验。

| 已执行检查 | 最终有效证据与限制 |
|---|---|
| 后端完整基线 | `agent/npm.cmd run check`语法及211/211通过；末次发布配置增量后只复测受影响专项，不冒充最终代码再做全量。 |
| 后端受影响复测 | 相关组40/40、资源组34/34；最新`skill-centric.test.mjs`14/14含publishedConfig/停用/重新启用、任务/产品门禁、文档扩展/来源/有效期、仅草稿保存和真实Pi SDK假SSE。各组重叠不累加。 |
| 前端增量 | `--only agent-skill-centric`22/22：16个helper/parser/request与6个真实Vue无浏览器挂载用例，含文件编辑/离开保护/发布、冲突、任务旧pin、卡片绑定、记忆目标/保活、沉淀仅草稿及打开。 |
| 原行为保护 | 最终`--only agent-data-permission`8/8、`--only agent-original-style`8/8；前者真实组件假HTTP，不是真实权限写入；后者源码CSS对照，不是视觉验收。 |
| 类型与最终构建 | 最终`typecheck:tests`通过；主代理最后生产`build`的vue-tsc与Vite均完成，日志`built in 4.29s`及dist产物齐全。外层Windows PowerShell因既有大包warning抛NativeCommandError，不能声称外层命令exit0；构建本身已完成，无重复构建。 |
| 真实后端响应接缝 | 最终重新生成临时Settings/Session/卡片/记忆/目录包/Task数据，经生产前端parser解析会话、10流帧、5资源记录、任务产品、schema2四目录、卡片预览和未发布草稿；无手工拼预期响应或真实服务连接。 |
| 全量前端已知失败 | Opus前端Agent全组564项497过/67失败；改前548项481过/67失败，96条唯一失败行集合相同。一个既有方法导航失败位置随兼容入口变化，不能称所有失败无害或完整回归通过；保留失败，未删断言制造全绿。最终小修只跑受影响组，未重跑全组。 |
| 范围核对 | 197份公开源码/测试/依赖基线中36份变化均在Agent实现/接线范围，缺失0；已纳入基线的package/lock/.npmrc哈希不变。该基线不覆盖全ERP或全部原稿，不凭未基线文件推断“本轮新增”；源码样式对照另见上行。无Git/安装依赖/读取真实private。 |

证据位于本次会话scratch（`c471f72d-f643-4755-b9a7-9d9b46635fe8`）：`skill-centric-agent-check-final.log`、`skill-centric-backend-final-2.log`、`skill-centric-final-resource-check.log`、`skill-centric-published-config-test.log`、`skill-centric-mounted-final.log`、`skill-centric-parent-test-types-2.log`、`skill-centric-final-current-build.log`、`skill-centric-final-{permission,style,seam}.log`、`skill-centric-backend-receipt.json`、`skill-centric-final-source-boundary.json`、`fe-{baseline,final}-agent-tests.log`及从原始日志同口径提取的`skill-centric-failure-comparison.json`。上述是离线假传输/临时库，既有完整检查包含会自行关闭的临时回环HTTP夹具，不是真实应用服务。交付文档检查覆盖53个本地链接、16个主章节与18项确认方向，链接目标和结构均有效；不扩扫历史交接全部链接。

- **源码阶段边界：** 前述实施/离线阶段没有读取或迁移真实private、启停服务、浏览器、真实模型/Embedding/MCP/业务查询或采集、服务器发布。随后用户明确授权本机重启，实际启用事实见下条；不把前端热更新等同于新Node接口加载。浏览器全状态视觉/交互、真实模型/检索/经营质量、真实资料显式转换和云端发布仍未验或未授权；脚本只存不跑，MMD非执行器，商店/复杂统计/后台耐久任务/自动学习不在范围。

- **本机重启已完成（2026-11-13 23:14 +08）：** 用户明确要求重启前后端，先校验空闲/实际PID/命令/创建时间和私有指纹，再停止三个本机进程。Vite5174由24260→21564，Agent5091由22444→9060，API5080由10312→22276；新进程均只监听127.0.0.1并由PI持久后台任务承载，非开机自启。API复用原运行DLL及当前contentRoot/config，未重新编译；Agent运行本项目最新源码，未prepare/install/迁移。重启前临时校验脚本行号修改错误触发保护，未停任何服务；修正后继续。首轮前端后台启动未形成监听，仅补启动前端成功，API/Agent未重复重启。
- **启用核验：** 15项回环检查通过，含API/Agent健康、认证状态、设置/会话、workspace、新task-context GET、登录/Agent入口、三个当前Vue模块及两项匿名401；不发送模型消息、经营查询或真实资产写入。当前6会话、模型revision5/2渠道保持，14个Agent及后端/管理员配置资料文件指纹/集合完全一致，新增0；原隧道身份保持，无服务器操作。后端登录会话为内存存储，API重启后用户需正常重新登录。入口`http://127.0.0.1:5174/agent`；这证明服务/接口与源码供应，不是浏览器视觉、真实CRUD/下载或模型质量验收。
- **本机重启证据：** 同一会话scratch的`local-restart-{before,guard,after}-receipt.json`、`local-restart-{before,stopped}.json`、`local-restart-processes-{before,after}.json`和`local-restart-frontend-runtime.log`。当前后台任务：API `dd91c7af-94fb-4a39-8886-e32bd1b0b758`、Agent `69b2c3f4-90af-4a70-b386-b4252794d358`、前端 `a35764be-61fe-4213-8e14-2878e9c174dd`；后续操作必须重新核对进程，不直接采用这里的历史PID。

### 历史发布事实（2026-11-13；当前云端由顶部2026-11-16发布取代）

- **顶部“数据权限”一键启用已云端发布（2026-11-13 16:27 +08），静态版本`agent-data-permission-20261113T082602Z`。** 对话顶部点击本身就是此会话的工作台只读授权，不再更多菜单/侧栏勾选或二次确认；成功显示“已启用”，请求中防重复，失败直接提示。新草稿意向随会话创建保存，切换会话不串权限；已绑定ASIN、角色限制及知识库独立开关保持。此次只上传146个前端文件，服务器14项＋公网匿名9项通过，所有资源字节匹配；API/Agent/Web及三数据容器零重启、原PID/cwd保持，10会话、21个私有文件、模型revision3/1渠道及配置逐字节保留，不拿上次7/11覆盖。683项生产输入打包/上传/收尾未变，复用已验证构建；本地交互8/8、授权契约5/5、样式8/8、类型/构建和三档CSS尺寸证据未重复。截图未取得、生产浏览器/真实授权写入/销量模型实践未做；无private上传、经营查询/模型/采集/迁移调用。本次实际步骤与回退唯一见[数据权限发布记录](../release/server-workbench/DATA-PERMISSION-RELEASE-20261113.md)，交互契约见[工作台契约](./WORKBENCH-DATA-CONTRACT.md)。
- **最新展示：按用户指定的`讨论组/agent界面/agent-web-console.html`原稿纠正主风格，并按后续明确要求让对话/输入区铺满中栏；已随下条云端发布启用。** 单一`.ap`作用域保留紫色渐变、白色导航、淡紫灰画布、消息/输入框、卡片/控件、原生弹窗和贴边抽屉；未增加主题补丁层或改变业务状态/请求。原稿专项8/8、测试类型和生产构建通过；真实Vue组件的有限CSS尺寸、已加载卡片/弹窗/抽屉及导航样本已核对，请求全拦截且仅GET。779公共基线保护核对通过，四份原始HTML不变。此前docs二次原型的443条CSS相同结论已停用，不能证明符合用户原稿。**全状态/像素/实际生产交互终验仍未完成，历史全套Agent回归未通过且失败未全部分类。** 候选/历史/错误冲突/方法及独立设置等剩余边界见[视觉映射](./UI-PROTOTYPE-FIDELITY.md)。
- **上一轮云端（2026-11-13 15:22:45 +08，历史）：前端＋必要Agent公共运行代码`agent-ui-20261113T071912Z`。** 该次解决Workspace/Knowledge404，仅重启Agent，API/Web/三容器保持；当时146前端文件、15项服务器/9项公网，以及7会话/11私有文件保留属于历史基线，不再作为当前数据量。该目录仍是运行中Agent的cwd，不能清理。准确旧发布事实见[上次记录](../release/server-workbench/AGENT-UI-RELEASE-20261113.md)。本次只更新前端，继承该Agent运行代码且不重启；完整视觉/业务/付费验收和HTTP无TLS限制仍保留。
- **上一轮本机功能接入仅重启 Agent5091：PID15504→22444；Vite5174 PID24260、API5080 PID10312及其创建时间保持。** 5会话、2渠道/2模型、10个私有文件逐字节保持，读取新增私有文件0；后台任务`6b239d5e-5d2f-4221-84f3-35345a3e3c58`，仅回环监听，不是开机自启。本轮展示纠正未重复启动、迁移、读取private或改写历史。
- **使用边界：** Skills默认持久开启；知识库默认关闭，本机文档库为空、Embedding未配置。模型可在正常请求中选择已启用资源，不是额外路由模型或前端关键词模拟；真实模型遵循/Embedding质量仍未验。MCP仍是配置预留。无真实模型/Embedding/MCP/经营查询、采集或业务写入。
- **本机与云端分别记录。** 本次服务器发布未重启本机服务、复制本机private或变更云端模型；下方旧发布/本地启用事实仅作历史，不再作为当前云端版本。

- **上一版云端（2026-11-12 12:53 +08，现由本次替代）：前端＋API＋Agent＋单ASIN完整Skill配套启用。** 旧版本`agent-skill-20261112T044837Z`仍被API进程使用并保留为回退目录，不能清理。云端Skill为`单ASIN诊断｜完整SOP`、active v2、方法v0.3、43626字符，本次通过原私有文件保全，不再导入。当时20项与公网匿名5项是历史证据，准确身份见[上次发布记录](../release/server-workbench/AGENT-SKILL-RELEASE-20261112.md)。
- **使用及验收边界：** 云端Agent→Skills→加载列表→本轮显式选用，不自动选择、不授予新工具；本机昨日销量Skill未复制到云端。模型遵循/经营质量、完整视觉/交互和既有authoring契约文档缺口仍待；实际当前发布结果以本次记录为准。

- **此前本地阶段：单ASIN诊断完整SOP已无损导入并启用（2026-11-12；当时未发布）。** 用户明确授权文字Skills正文扩容至60000字符；记忆/角色仍8000、消息正文32000、AI草稿整理原限制及宿主权限不变。方法v0.3原稿43294字符、88986字节，334节点／423连接／25分区及95项原图映射；正文加执行边界共43626字符，MMD块逐字符一致、快照逐字节一致，未删缩进、空行或任何规则。见[完整资料包](../../agent/resources/single-asin-sop/README.md)。
- **导入与保全证据：** 2026-11-12T03:29:50.860Z通过认证回环管理API创建草稿再启用`单ASIN诊断｜完整SOP`，ID `cffce0cd-db3b-4250-8939-124dfd8858e1`、active v2、workspace范围；方法版本v0.3与资料库版本v2分开。全文和哈希正式读回一致，旧Skill的2条历史版本与最新内容保持，7个既有配置/会话JSON指纹保持；备份仅留private。原“昨日销量与利润｜完整SOP”未覆盖。实际结果见[导入回执](../../agent/resources/single-asin-sop/import-receipt.json)，哈希与原文边界见[manifest](../../agent/resources/single-asin-sop/manifest.json)。
- **本机配套启用：** 确认5会话空闲及实际命令后，仅重载Agent5091 PID7556→8952（后台任务`ab73c18d-0bce-43fc-9a5a-f7773ea636cb`）；前端5174 PID4064、业务API5080 PID1476未变，不创建隧道、不做云端操作。Vite的Skills类型与编辑器资源200并含新容量校验，非视觉验收；模型与运行配置不变，不初始化或替换用户配置。
- **定向检查：** 后端library/原完整SOP/新单ASIN SOP共16/16，前端library 38/38，测试类型与生产build通过，仅既有大包提示；新6项后端检查包含60000/60001边界、记忆角色8000不变、官方HTTP、原技能保留及真实SessionStore→Pi请求全文精确传输和未选会话隔离。模型HTTP为假响应截获，无真实推理。源MMD和旧资料包均未改，已通过检查未重复执行。
- **本地阶段使用及边界：** 刷新本机Agent→Skills→加载列表→本轮显式选择`单ASIN诊断｜完整SOP`；启用不等于自动选用。仍需原ASIN范围或明确工作台只读授权，不新增执行工具。长文占用更多模型上下文；AI草稿整理仍8000/24000限制，不自动截断。该本地阶段模型调用/经营查询/服务器操作均0；后续云端发布见上方当前结论，实际字段契约、经营案例质量和浏览器视觉/交互仍未验。

- **此前本机资料更新：完整昨日销量与利润 SOP 已导入文字 Skills 库（2026-11-11；后续获准启动，未发布）。** 用户确认目标为本机。原稿8310字符、93节点／112连线／10阶段；仅去行首缩进与空行后7611字符，加执行边界提示共7827字符，符合当时8000字符上限，190条非空原文逐条一致，未为分析方法图64节点限制删分支。原始`.mmd`逐字节副本、完整`SKILL.md`和哈希清单见[资料包](../../agent/resources/daily-sales-profit/README.md)。
- **导入与证据：** 通过现有`LibraryStore`写入本机`private/agent/skills.json`，新条目`昨日销量与利润｜完整SOP`，ID `30a02b59-e6c1-47bd-83cb-baf05e289cff`、active v2（v1草稿保留），原库此前无记录。导入读回／提示拼接一致，保留既有版本；[回执](../../agent/resources/daily-sales-profit/import-receipt.json)。新增定向4/4离线测试通过：原始副本与所有原文保真、超限拒绝不裁剪、官方存储／选择、实际SessionStore→Pi请求完整正文与新会话未选隔离。模型HTTP由假响应截获，不是真实模型请求。
- **本机启动已核验（2026-11-11T10:11:14Z）：** 用户授权启动前后端并停用本机Mermaid。已按实际命令核对后停止Mermaid，47831无监听；前端5174 PID4064、API5080 PID1476、Agent5091 PID7556均回环运行。API由当前项目源码编译，0警告0错误；API健康、Agent健康、Skills读取及前端Agent／登录页5项HTTP均200。正式Agent读回上述active v2 Skill，7827字符且正文哈希一致。后台任务启动，无真实模型／经营查询；UI及模型实际效果未验。

- **此前启动的保全边界：** 本地backend配置、管理员配置、Agent运行／模型设置及Skill文件指纹前后相同；已有15433/15701隧道PID2876和15434隧道PID19572保持，没有新建远程隧道或任何云端操作。仍需显式选Skill和授权工作台只读查询；完整输入不等于真实业务效果保证。启动检查一度用PowerShell默认编码解析私有配置失败并在工具错误中回显了私有字段；随后改为UTF-8私下解析、输出不含秘密的检查结果，配置字节未改。未擅自轮换凭据，建议另行处理已曝光凭据。

- **此前本地界面（双侧栏展示已由本轮Opus重做替代）：** 当时对话页分离60px系统导航轨与236px会话栏，方法/角色/渠道模型/思考强度集中输入区；设置嵌入工作台，保留独立设置路由。最近消息的方法标签从会话已有用户消息派生，不是永久绑定。回复中的真实证据引用可联动同会话已存副本，错误和缺数不伪造。
- **方法画布：** 保留框架/流程/思维导图，同一草稿支持空白处上下左右拖动，节点编辑区加高；PiAgent讨论仍只在内存中，授权候选仅更新草稿，另行确认保存版本。
- **离线验证：** 前端方法54/54、分析73/73、对话58/58、工作区10/10、执行限制36/36、证据联动14/14、authoring 13/13、用量56/56；生产/测试类型通过，会话方法字段parser合成接缝5/5，Agent会话摘要定向1/1。`feedback-frontend` 31/32：唯一失败为先前记录的广告详情旧断言；Agent相关通过。
- **此前界面源码未结：** 新源码现已配套云端启用，但没有补做界面视觉/交互、真实模型或管理写入验收。`agentMethodWorkbench.css`在≤1100px时右栏移到底部、≤720px进一步堆叠，旧任务修复预算已用完；[方法契约](./ANALYSIS-METHODS-CONTRACT.md)authoring章节的既有文档缺口仍保留。

- **历史发布：会话文件夹、上下文余量环形、分析方法管理及顶部调整曾于2026-11-10 13:39 +08云端启用。** 当时随两会话广告修复发布为`agent-ads-20261110T053749Z`，现已由上方新版替代、旧目录保留；前端Sonnet、后端DeepSeek，一轮源码集中退回已闭合。字段与授权边界见[方法/文件夹契约](./ANALYSIS-METHODS-CONTRACT.md)，当次发布事实见[历史记录](../release/server-workbench/AGENT-ADS-RELEASE-20261110.md)。
- **实际证据：** 后端功能专项41/41、直接关联回归48/48；有向边修复后仅定向1/1。前端最终方法40/40、用量56/56、分析73/73及生产/测试类型检查通过；其他直接关联专项由Sonnet执行，不重复累加。主代理核对关键源码、真实断言及日志，后端四方法/46节点→前端生产解析器、v2图谱/历史及AI完成帧两组通过；有向边衔接初次失败，修复后仅该组复验通过，网络/应用写入均0。必要日志保留于`logs/agent-workspace-editing/`。
- **启用验证：** API/Agent仅云端重启，37项服务器＋5项公网匿名检查通过；新folders/方法详情/历史、实际Agent静态chunk及4会话、配置/6个私有数据文件保持已核对，读取无新文件。发布预检曾取错网关include目录，已在上传前修正并补独立正确数据基线；原预检回执保留。云端原模型revision2/渠道1/模型1与60/32/600额度保持，本机服务未操作。
- **边界：** 当时只构建一次生产前端，既有类型/功能专项未重复；无浏览器、真实模型、会话/文件夹/方法写入、迁移或采集。视觉/交互、真实CRUD及模型生成质量未验。先前`feedback-frontend`广告详情1/32失败已在本次复现并保留；不因此扩围修业务页。旧`feedback-20261110T013454Z`保留为回退版，其此前证据见[历史记录](../release/server-workbench/FEEDBACK-RELEASE-20261110.md)。

- **最新：运行额度可配置已广州云启用（2026-11-09 16:46 +08）。** Sonnet前端＋DeepSeek后端完成`/agent/settings`“执行限制”，随`combined-20261109T084433Z`合并更新生效；接口GET实际60/32/600，新设置chunk字节/三字段核对通过，模型revision/渠道/模型数与3会话保持，未保存用户设置或发送模型消息。自定义或分别“不限”，保存从下一条普通消息生效，已有会话可用；运行中快照、停止与只读边界保持。精确字段与上游边界见[契约](./RUN-LIMITS-CONTRACT.md)，部署44项/外网6项及回退见[合并发布](../release/server-workbench/COMBINED-RELEASE-20261109.md)。视觉/真实模型未验，断流根因未证实；证据截断不变，本机Agent未重启。
- **源码阶段验证（发布前历史）：** 后端最终运行额度＋M1专项18/18；受影响M1/workbench/M2共30/30及authoring/usage/images共22/22（重叠不累加）；前端新增36/36、直接关联54/48/10/35项及生产/测试类型检查通过。主代理核对实际接线/断言/日志，补查4模块语法，真实SettingsStore→生产前端parser/draft/write往返默认＋有限/混合null/全null、模型/Key保留，零网络。首次2条测试revision预期/广告分页夹具更正后通过；[日志](../../logs/agent-run-limits-20261109/)。本条为此前本地源码证据，不代表云端未启用；此次发布未重复这些检查。

- **首次云端部署（历史，2026-11-09 14:11）：** `full-20261109T060450Z`曾迁移管理员/Agent模型配置和2会话，建立回环Agent5091及内部Nginx5174；来源适配公网入口。现已由上方合并版本替代，服务器配置仍独立权威，不以本机覆盖。[首次记录](../release/server-workbench/FULL-RELEASE-20261109.md)保留历史；HTTP无TLS边界未改变。

- **当前会话用量展示：** `AgentUsage`移到输入区，以`remaining / limit`显示上下文剩余比例（已用400/总量1000→剩余60%）；未知中性显示，不用累计Token或扣预留后的available冒充。详情当前上下文整行排版，数值与模型/渠道/时间分开。后端原usage口径不变，仍是SDK估算/上轮测量而非实时账单；缓存未知与部分覆盖保留。新展示已随合并发布供应，视觉未验；见[用量契约](./USAGE-CONTRACT.md)。
- **旧数据边界：** 旧会话只能恢复已记录Token，无上下文测量不造百分比；不为补统计调用模型。模型/窗口变更仍使旧上下文快照失效，压缩/探测/Authoring消耗不计入该会话账单。

- **分析方法管理：** 当前云端已加载三栏画布与临时讨论源码；授权AI候选仅更新当前草稿，另行确认才保存版本，历史版本只读且旧结果图不重算。旧云端“授权应用即保存新版本”的流程已被配套更新替代；真实模型/管理交互仍未验。
- **会话组织与入口：** 文件夹支持新建/改名、折叠/筛选、在文件夹中新建与继续会话；会话改名/移动只改元数据。范围状态保留在标题栏，角色和本轮方法在输入区选择，原明确授权面板保留。
- **使用条件：** 当前可在云端入口登录后试用，运行及资源供应已核对。模型消息可能计费，授权候选只更新草稿、须另存版本；布局偏差、文档缺口和视觉/交互/真实模型验证仍未完成。

- **当前：工作台只读查询与Authoring V1已本机启用。** 新增宿主none/asin/workspace模式，普通旧会话明确确认后可读工作台，不要求ASIN；62个固定操作覆盖销售、广告、库存、经营分析、商品、已存市场、目标人员。精确覆盖与缺口唯一记录见[工作台契约](./WORKBENCH-DATA-CONTRACT.md)。Library和原ASIN四工具保留；MCP仍仅配置预留。
- **验证：** 后端受影响29/29、最终新增11/11及口径提示真实Pi离线1/1；前端Agent255/255、测试类型/build通过；17份已存真实响应经生产工具→生产前端解析通过。共23次真实只读业务HTTP、3个真实模型问题，无重试/换渠道；昨日2026-11-07全店230件、店铺48总63件、FBA25/980关键数字核对一致。
- **未完成／边界：** 实时采集状态与运营范围/关键词发现GET会对账写状态，未纳入；市场周数据需已知keywordIds。模型样本对“有销量行数”、跨库存身份汇总和asOf表述不严谨，已补提示并离线验，3次付费预算用完未复测。其他日期/组合未穷举，浏览器视觉/交互未验；不称全数据库或模型质量全面验收。自动学习/M7/服务器发布未做。
- **运行状态（2026-11-09 12:07 +08）：** 用户初始化管理员后联合加载登录门禁与usage，API5080 PID27752（后台任务3b2fefcc-7e25-4132-a71f-2364764f49c2），Agent5091 PID28040（后台任务5fd37ee1-4595-481d-a249-982013b709e4），Vite23520保持。认证configured=true/匿名false，ERP与Agent匿名401，静态内部模块读取通过、usage字段存在；6个配置/会话文件字节保持，会话2/running0。未调用模型/业务查询/浏览器，未使用用户密码登录，真实交互仍待用户试用；服务器未动。
- **下一步使用：** 刷新`/agent`→顶部“工作台只读数据”→勾选允许→旧普通会话点“确认并启用”，再问昨日销量。既有ASIN会话跨范围须新建；角色/知识/Skills不是查询前提。Authoring真实管理/AI整理质量仍待试用，不自动发起生成。
- **环境与配置：** Node24.20.0、Pi SDK/pi-ai1.5.0保持；原模型有已选会话但无全局默认，真实验收复用公开selection，不修改默认或回显密钥。无Git、浏览器、服务器、采集或业务写。

## 历史：上一轮结构纠正（后被否定为混合样式，不代表当前移植完成）

- 用户否定的是“只换主框架、旧管理模板继续使用”。本轮以原型源码为只读基线，替换实际Vue模板；原型数据/模拟运行不进入生产。具体组件与真实契约适配见[逐页映射](./UI-PROTOTYPE-FIDELITY.md)，不把未实现角色/知识库业务功能混入展示修正。
- 实现代理及一次续接均因429限流结束且未落盘；确认无活跃写入者后主代理接续前端。后端DeepSeek实现未接管、未改动；没有新增审查代理或重复重启。
- 关联Agent回归539项538通过、1条改前已证实的analysis字段末尾正则仍失败。最终受控开关/结构专项10/10、设置额度36/36，测试类型与生产build退出0，仅既有大包提示；保留失败日志，不重复未受影响的后端197项。
- 实际组件与批准副本同尺寸检查：6主页面×4档CSS视口，共24样本；另有真实方法画布3模式×3宽度9样本，41项隔离交互通过。修正未加载编辑器、模型名称被长标签挤压、方法页满高分配，以及原生开关遭409/拒绝后勾选未回退；最后一项只回填DOM显示，不更改业务状态、吞错或重试。
- 772公共文件基线：11个生产展示组件、3个既有测试及父级夹具/README有变化；新增4个展示组件/样式/辅助模块和3个测试/对照文件。受保护API/类型/composable/后端/依赖/原型实现变化0，生产夹具导入0；其他项目文档按实际映射更新。真实资料、配置及经营写入0。
- 现有5174对角色、文件包、设置、主视图、展示CSS、开关辅助模块6项源码GET均200且含最新标识；没有启停服务。正常入口仍为`http://127.0.0.1:5174/agent`，认证不变。
- **剩余视觉阻塞：** 内置截图反复30秒超时，一次底层抓图为空白且未采纳。以上是实际DOM/样式与交互证据，不是有效截图、像素还原或用户再次认可。完整视觉终验须保留未完成；真实模型/向量质量/真实管理写入仍未验，不自动付费实践。
- 证据：会话scratch中`agent-fidelity-browser-receipt.json`、`agent-fidelity-source-boundary.json`、`agent-fidelity-served.json`；回归`agent-fidelity-agent-tests-2.log`，最终定向`agent-fidelity-agent-prototype-fidelity-final-3.log`/`agent-fidelity-agent-run-limits-final-3.log`，类型/构建`agent-fidelity-types-final-3.log`/`agent-fidelity-build-final-3.log`。详细检查边界与原型对应唯一归于上述映射记录。

## Workspace Next 本地功能接入记录（2026-11-12；此前阶段，不代表视觉还原已验）

### 实现与保全

- 以已确认的独立原型（agent-next-prototype，已于 2026-12-16 删除）为主布局基线：`Lee's Agent v1.0`、可收起导航、对话中心、状态/证据栏；一级对话/Skills/知识库/角色/MCP，模型设置在底部。产品卡、长期记忆和经营知识在知识库内分开存储；方法/指南保留为Skills二级入口。原有文件包、方法画布、角色和模型编辑能力保留，不嵌入原型HTML或模拟业务状态。
- `WorkspaceStore` 是持久开关和统计权威源，版本冲突需重新确认；准备、发送、实际资源读取均有宿主门禁。关闭不抹去历史上下文。启用发布的文件包与文字Skill由实际模型通过受控目录/分段读取发现，无额外路由模型、关键词选择、自动转换或历史改写。自动新问题不强制沿用上轮主Skill。
- 实际run/tool身份、时间、状态、用到的Skill和文档引用入库；旧回复缺测量显示“未记录”。月统计按已记录Skill激活去重，不冒充会话数或答案正确率。上下文四类为独立宿主字符估算，SDK总量与供应商账单不混用。
- 文档支持后端声明的UTF-8 `.md/.txt/.csv/.json/.mmd`，明确拒绝PDF/Office/二进制；保留文本版本。Embedding为独立写入凭据和真实兼容接口实现，不复用聊天Key、不做量化或关键词替代；完整兼容的就绪索引才能检索。重建/人工检索需费用确认，失败不发布半份索引，停用库即时排除。
- 重跑使用同会话已存问题并追加回合，反馈需保存且有并发保护；移出列表需确认，后端以原字节归档。`/agent`与独立`/agent/settings`、认证/API_BASE、none/asin/workspace许可、图片/停止/额度、文件夹、历史版本、候选人工确认、默认委派关闭及子文本隔离保持。

### 实际检查（按最终有效证据分列，不累加重复运行）

| 检查 | 结果与范围 |
|---|---|
| 后端最终检查 | `agent/npm.cmd run check`：语法及197/197通过，含真实SDK离线链、资源启停门禁、知识索引/取消/失效、范围版本、归档字节保全。最后后端代码之后未再改动，无重复全跑。 |
| 前后端接缝 | 真实临时Settings/Session/Knowledge存储→生产Vue解析器，workspace、带执行的会话、5条流帧、语义来源及unconfigured/needs-rebuild/indexing/ready状态通过；传输为注入假响应。生产parser在该检查后未改变。 |
| 前端新增专项 | 最终`--only agent-next-workspace`24/24通过，包括持久开关、真实组件会话动作及新增知识库冲突/刷新失败保留两项。 |
| 直接关联回归 | 原实现者`--only agent`531项：530通过、1个改前已存在的analysis请求末尾正则失败；主代理用不可变源码基线独立证实同一正则改前也不匹配。混合`feedback-frontend`29/32，3项失败与改前相同（2条旧Agent布局、1条广告详情）；未删除断言或改业务契约制造全绿。 |
| 类型与构建 | 最小修正后`typecheck:tests`与`npm.cmd run build`退出0（含生产vue-tsc），仅既有大包提示；未加/换依赖。 |
| 实际浏览器布局 | 生产Vue App与严格解析器＋全拦截假API；12视图×1440/1080/768/390的CSS iframe视口，共48组无页面横溢出。不是设备模拟或真实登录。批准三栏主界面截图已查看；最终截图重试超时，不把未取得截图算作证据。 |
| 实际浏览器交互 | 持久开关/历史保留/导航/证据15项；反馈/重跑/归档11项；Embedding费用确认/配置失效7项通过。覆盖populated、empty、unconfigured、error、legacy、interrupted、conflict、actions；所有写操作仅为内存模拟。 |
| 两项定向修正 | 发现退出按钮被裁切，以及知识库409提示被成功刷新清掉。原Opus会话因上下文上限无法继续，主代理仅修CSS/冲突逻辑并加2项回归；账户区6种展开/图标栏/抽屉尺寸均可达，冲突提示可见、草稿保留且只发1次模拟PUT。真实刷新错误不被冲突文案覆盖。 |
| 边界核对 | 769份不可变公共文件基线：28份既有源码/测试变化均在Agent范围；27份新增源码/测试均为本功能。依赖、ERP实现、批准原型HTML/CSS/JS变化0；生产源码引用测试夹具/原型模拟数据0。末次控制台25条均为Vite调试消息。 |

检查日志和浏览器回执位于本次会话scratch：`agent-next-final-check.log`、`final-agent-tests.log`、`baseline-agent-tests.log`、`baseline-feedback.log`、`agent-next-correction-{tests,types,build}.log`、`agent-next-browser-acceptance.json`、`agent-next-source-boundary.json`。后续仅更新本文状态，不复制运行事实到多份报告。

### 本机启用与实际当前状态

- 21:39建立私有指纹基线；21:41停止前再次认证匹配本项目设置/会话，核对新鲜PID/命令/创建时间及0个活动连接，只停旧Agent15504。启动当前`agent/src/main.mjs`后新PID22444、创建时间2026-11-12T13:41:22.446966Z；前端/API保持原PID和创建时间。
- 21:42认证回环health/settings/sessions/workspace/knowledge-base核对通过：新能力已加载、activeRequests=0、5会话、2渠道/2模型；10私有文件全部指纹一致且新增0。默认偏好revision0、Skills=true、Knowledge=false；文档库0/文档0、Embedding未配置、历史Skill统计0（不补造旧记录）。
- 匿名经5174访问新workspace为401；实际供应的Agent主组件、CSS、Workspace API及Embedding组件4模块均200且含新实现标记。当前PI持久后台任务见上方；没运行`prepare:local`、安装依赖、替换凭据或重启无变化服务。回执为scratch的`agent-next-local-{before,guard,after}.json`和`agent-next-activation.json`，仅存无秘密摘要；私有指纹不回显内容。
- 正常入口 `http://127.0.0.1:5174/agent`；刷新即可加载，未登录则正常登录，不读取密码或绕过门禁。本机现有文字Skills可由模型选择；需文档检索时，由用户另行配置独立Embedding、上传文本并确认重建，再开启知识库。

### 剩余边界

- 实现与本机启用无阻塞。真实模型遵循/答案质量、真实Embedding供应商兼容与检索质量、真实资产CRUD及业务案例未验，不自动发起付费实践；有限浏览器样本不等于全部设备/无障碍验收。
- 4条改前已有的前端断言失败如上保留。MCP仍仅配置预留；脚本/SQL执行和自动学习均未开放。云端仍`agent-skill-20261112T044837Z`，没有上传、服务器重启或配置同步。

## 历史：Opus 前端重做验收（2026-11-12，仅本地；后由批准原型接入替代）

用户否定前版展示，明确指定Claude Opus推翻重做。范围是整个 `/agent`，不含ERP经营页；参考用户给出的PI-Desktop、TransWork、Agents-Anywhere、HappyClaw、MyAgents，以及现代Agent工作区的布局原则，不复制品牌或整套第三方源码。实现/覆盖说明见[Opus设计交付](../frontend-design/agent-opus-redesign.md)。

### 实际展示变化与保全

- 原系统轨＋会话双栏改为264px/240px统一分组侧栏，可收为56px图标轨；窄屏为抽屉。聊天为居中阅读列、单卡片输入区，证据/范围/分析检查栏默认关闭、明确操作才打开。
- 卡片区区分阅读/编辑/预览/历史及未保存状态；文件包区提供真实层级树、改动标识、文件编辑/预览、不可变发布与草稿版本分离。角色模型/挂载/子角色和任务事实/假设/反证/缺口/反馈/子运行均结构化展示；原始JSON仅在二级核查入口。
- AI修订为讨论→字段或文件候选对比→明确应用草稿；旧文字Skills、记忆、知识改为详情/草稿分区，切换保留输入，不再把无关空表单堆在详情下。设置增加默认模型/执行限制/渠道分区导航；MCP只标明预留，独立AI整理显示候选及后续步骤。
- 方法图的原三栏/画布/拖拽和设置渠道抽屉内部控件保留，不换渲染器或业务实现；只统一展示并修复方法快捷操作裁切。`useBoundedPop.ts`测量标题与输入区锚点之间的实际空间，任务/Skill浮层共享，关闭/卸载清理监听与观察器，不发请求或更改数据。
- 103文件改前基线最终29个既有文件变化，另新增展示辅助器；API/types文件哈希变化0，既有composables/解析器/后端/依赖/权限/私有配置未改。草稿、精确范围、版本快照、取消/过期响应、子流隔离及默认委派关闭保持。两份浏览器夹具仅在tests内显式打开，生产源码引用0、生产构建没有该HTML入口，不是认证绕过。

### 实际执行的检查

| 检查 | 准确结果 |
|---|---|
| 直接关联前端组 | 分组通过记录：workspace19、assets9、conversation58、authoring13、methods54、usage56、evidence-link14、library38、knowledge20、run-limits36；未受后续改动影响的workbench5及agent54沿用首版通过证据。不是一次全组运行，未累加重复复测。 |
| 既有分析组 | 72通过/1失败；同一“roleRef之后请求字段顺序”源码正则在改前基线与修改后均失败，未改动真实发送契约来迁就断言，不属于本轮新缺陷。 |
| 最终生产/测试类型 | `npm.cmd run build`最终通过，日志`short-sheet-build.log`实际Vite built in4.03s；含生产vue-tsc，仅既有>500KB包提示。`typecheck:tests`最终通过；主代理读取日志，没有重复执行已通过构建。实现者中途曾额外跑一次vue-tsc。 |
| 浏览器布局 | 真实Vue App＋生产解析器＋浏览器内假数据；11视图×1440/1024/768/390 iframe CSS宽度共44组，无文档级横溢出。方法快捷按钮四档均在容器内；最终新增浮层辅助器后只复测受影响浮层，未重扫无关页面。 |
| 浏览器交互 | 显式加载、卡片编辑及跨页草稿保留、Skill文件树、旧资料详情/草稿切换/未保存、设置3分区、默认检查栏关闭/侧栏真实文案、窄屏导航开合已核对；503显示且仍可重试、空会话及新草稿未保存态已查看。角色有效模型可见、确认默认不选且未确认不能调用，委派默认关闭。 |
| AI候选（纯模拟） | 专用candidates场景通过生产解析器返回假候选：卡片生成需确认，人工修改后禁止应用；明确应用只使编辑器变脏。两轮局部文件候选连续保留，应用后6→7文件；仅3次内存模拟POST，无模型调用/资产保存/发布。 |
| 短屏浮层 | 初验390×720暴露顶部-155px裁切；Claude仅修共享定位。任务与Skill面板在390×720、1440×720、390×960共6组均处于标题下（标题底52px、浮层顶约60.67px），内部滚动，Esc关闭；重开保留任务且新增请求0，发送按钮可达。 |

首轮布局断言、补齐时模板/类型错误和最后一次CSS规则错误均曾失败并定向修复，不宣称全程无失败。短屏CSS首个失败日志被实现者覆盖，仅最终通过日志保留；源码文本断言曾在CSS损坏时仍通过，故以最终构建＋实际浏览器复测共同收敛。实现日志为scratch中的`base-/r1-/r2-/correction-/short-sheet-*.log`；主代理记录为`agent-opus-initial-browser-review.json`、`agent-opus-candidate-browser-check.json`、`agent-opus-final-browser-check.json`。末次控制台20条均为Vite调试消息。

### 启用与剩余边界

- 当前源码由已运行的5174 Vite加载；本轮未重启前端/API/Agent、未改隧道或服务器。正常入口仍为 `http://127.0.0.1:5174/agent`，未登录须由用户正常登录；不读取密码、不绕过服务端认证。下方资产体系源码验收是重做前历史证据，不代替本轮界面检查。
- 浏览器使用明确标记的假数据和iframe CSS宽度，不是物理设备、真实登录、真实资产CRUD/目录导入/下载发布、真实模型质量或经营案例验收；未知GET404、写入403，只有专用候选模拟与只读指南假响应被显式放行。无真实模型/经营数据/MCP/采集调用或资产写入。
- 用户最终视觉确认仍待；方法原图结构、渠道抽屉内部布局有意保留。极端横屏上方可用空间不足96px时辅助器仍有96px最小值，未做物理设备或该极端场景验收。云端旧版本不含新资产体系或本轮前端；没有新的服务器发布授权，不自动上传。

## 资产体系源码验收（2026-11-12，非运行发布）

批准依据为 `.pi/plan/agent-知识卡片-文件夹-skill-多-skill-联动及角色子代理实施计划-20261112-1455.md`；主代理直接完成，无开发子代理实现或复查。完整职责与接口以 [ASSET-RUNTIME-CONTRACT](./ASSET-RUNTIME-CONTRACT.md) 为权威，不另建一套业务规则。

### 六阶段实际落地

- [x] 卡片/人工适用绑定、文件包草稿/不可变发布、可选角色配置及任务版本存储；旧文字库/角色/记忆/会话兼容，读取不初始化。
- [x] 产品卡片和文件包真实管理视图：搜索/筛选/来源条件/历史、文件树及编辑增删改名、目录/文件清单导入导出、发布/启停/自动、旧文字Skill显式转换；AI候选前后比较、连续修订和明确应用草稿，不自动保存。
- [x] 宿主管理小目录、受控资源ID/分段读取、主＋一层协作、固定版本追问续接、实际候选/读取/结果/证据记录；无单独路由模型调用、不开放脚本。
- [x] 原结构化方法/历史图/64节点界限保留，新增方法或已发布MMD版本引用；指南查看/导出及回到所属Skill编辑接线。三个可选包 `asin-analysis/advertising-analysis/inventory-check` 已提供。完整原MMD逐字节副本及preamble＋25阶段拼接对照通过，旧SOP/资源未覆盖，无伪造产品事实。
- [x] 角色绑定现有模型＋唯一system正文＋Skills/指南/子角色配置，旧角色不静默升级；共享执行服务支持直接确认调用及默认关闭的白名单工具调用。子Pi上下文不复制主历史或未选证据，主子共用请求/读取/截止、取消传播、分开状态/模型/实际用量，子增量不混入主回复。
- [x] 会话轻量任务/资源/未验证结果/人工反馈/实际动作及未知结果；选≤5任务供卡片/文件修订候选，继续讨论保留工作候选，人工另行保存/发布。前端严格生产解析器与双语文案完成。

### 执行过的检查（通过项不无故重复）

| 检查 | 实际结果与过程 |
|---|---|
| 后端变更模块语法 | 初次16个新增/接线模块及样板生成器 `node --check` 通过；随后变化的6模块再定向通过，最后仅sessions修复后再次语法通过。未运行遍历全Agent的check脚本。 |
| 可选样板构建 | `build-asset-skills.mjs` 仅执行一次，产出3包、25连续阶段及完整原文；发布验证后在临时库对三包发布成功，未导入真实private。 |
| 新增后端资产用例 | 当前8个用例都有通过证据，分组完成而非一次全组8/8：首轮7项6通过，端到端暴露子资源头泄漏父目标，修复后仅该项通过；后续5项受影响组5/5（包发布、资源/指南、Pi端到端、共享取消、AI无写入）；新增配置角色真实绑定/快照/无备用模型/委派拒绝项最后1/1。卡片和无监听鉴权处理器初轮已通过，未无故重跑。 |
| 既有后端直接回归 | library/methods/run-limits/usage/retry/authoring 共52项首轮50通过。旧文本角色过期门禁修正后该项1/1；额度断言更新为共享绝对截止与businessReadLimit后该项1/1。其余已通过项未重复。 |
| 前端新增资产组 | `node tests/run.mjs --only agent-assets` 9/9，环境变量明确指向scratch假数据回执，实际执行SessionStore→Pi请求封装→假模型/假业务→多Skill/子代理→任务→生产parser接缝，没有跳过该接缝。另含配置保留、候选连续合并/取消/旧编辑保护、实际组件SSR无自动请求。 |
| 前端既有直接组 | library最终38/38（首次37/38，唯一源码正则未接受新增runtime，更新断言后复测）；authoring13/13、methods54/54、conversation58/58、usage56/56。含新增组共228个当前用例有通过证据，不包含无关全站/广告旧失败组。 |
| 前端生产构建 | 首次在vue-tsc因新增联合类型未收窄而终止，未打包；按run字段收窄后 `npm run build` 完整通过，Vite生产打包实际完成一次，仅原有>500KB包提示。未另跑生产typecheck。 |
| 测试类型 | 首次指出新测试环境变量/skip缺少本项目测试声明；只修正新测试局部声明/可选接缝入口后，`npm run typecheck:tests` 通过。源码构建通过后未再改生产逻辑。 |

修复还包含发布前相对引用校验、子代理真实证据ID/产生者、子工具只见已选证据、任务最终保存失败仍释放运行锁，以及手工Skill挂载预检。测试和构建临时日志位于本会话scratch，不复制到真实private或构造生产验收回执。

### 验证偏差与剩余边界

- 旧回归本拟排除监听端口的HTTP用例，但使用负向 `--test-name-pattern` 匹配了文件层级，导致4个旧夹具使用 `.listen(0,'127.0.0.1')` 临时监听随机端口；它们均通过并执行自带关闭清理，测试进程结束。已如实向用户说明，后续仅用正向精确名称复测失败项，没有再次启动这些夹具。**这超出原不启动服务的离线验证边界，不能宣称全轮零监听。既有项目服务和服务器未被操作。** 新增HTTP测试本身使用request监听器的假req/res直接调用，无listen。
- 未做浏览器目录选择/点击/视觉验收、真实模型遵循/成本/经营结论质量、真实管理数据CRUD或付费实践。构建、SSR和假模型不是这些验收的替代品。
- 该资产源码阶段结束时既有本地进程未重载；后续已按授权本机重启，并在本轮加载Opus前端，准确事实见上方当前状态。云端仍未发布新资产增量；不把当时离线源码证据当作运行启用或界面验收。
- 原ERP/广告旧断言、方法画布布局及旧authoring章节缺口未扩围修复。

## 里程碑总表

| 编号 | 目标 | 当前状态 | 验收后你能得到什么 |
|---|---|---|---|
| M0 | 独立子工程、边界和进度入口 | 已完成（本地） | 不影响原工作台的骨架，以及清楚可查的待办 |
| M1 | Pi SDK 与自有模型接通 | 本地实现完成；普通聊天用户确认，增量待真实验收 | 三协议配置、模型目录/建议、会话/思考、图片输入 |
| M2 | 只读经营工具 | 本地实现/启用完成，有限真实只读样本通过 | 固定会话范围的销售/利润/库存/广告证据 |
| M3 | ASIN 调查与独立 Agent 工作区 | 调查方法/范围候选及对话阅读改版已本地实现；代表性浏览器布局/预览控件已核对，真实模型调查与完整视觉待验 | 提问→实际下钻→带证据结论→继续追问 |
| M4 | 广告专项诊断 | 证据绑定建议方法/保存/前端本地实现与启用，真实案例及模型质量待验 | 精确对象的活动调整、否词、观察和放量候选；不自动改广告 |
| M5 | MCP 与市场/竞对研究 | 已存竞品资料附件本地实现与启用；外部MCP/真实研究质量未验 | 显式选入已存资料，结合问题分析；不重复采集计费 |
| M6 | 经营知识与决策记忆 | Library V1与Authoring V1已本机启用，决策复盘未做 | 版本可追溯的管理、显式会话选用与历史快照 |
| M7 | 自动经营巡查 | 未开始，用户要求暂缓 | 定时发现问题、去重提醒，点击后继续同一调查 |

各阶段工作量不同，不以“完成几个编号”伪造整体完成百分比。M3 所需的基础经营目标和方法先随场景提供；M6 是完整知识治理，不阻塞首版试用。

## M0：独立骨架（已完成）

- [x] **M0.1** 独立 `agent/` 包配置、局部 npm 规则和开发约定，不改根级包体系或原业务依赖。
- [x] **M0.2** 进度单一来源、架构边界与可执行的进度查看命令。
- [x] **M0.3** 已生成独立锁文件；`npm.cmd --prefix .\agent run check`通过两个脚本语法检查和四项离线测试（4/4）。
- [x] **M0.4** 两张项目地图与状态/交接已添加入口；受保护969个原业务文件SHA256对比变化0，其他会话的前端记录保留。

**完成条件：** 命令可从不同工作目录读取同一进度；文档缺失时明确失败；包配置为 private 且锁文件一致；不连接模型/数据库/服务器，不启动服务。

## M1：Pi SDK 与自有模型

- [x] **M1.1** 固定安装官方已发布 `@earendil-works/pi-coding-agent@1.5.0` 和 `pi-ai@1.5.0`，独立锁文件；没有克隆上游或启用默认编码工具。
- [x] **M1.2** 多渠道/多模型设置、三协议、Key掩码/留空保留、修订冲突、启停删除和全局默认；Sonnet设计实现设置页面，原翻译/JEV不变。
- [x] **M1.3** Pi会话持久化、模型/思考切换、NDJSON流、停止、120秒/8步限制、错误脱敏；不做金额预算、不自动重试或换渠道；基础对话页面已接线。
- [x] **M1.4** Agent15项（含4项旧骨架）离线/本机测试通过，最终M1子集11/11；三协议请求与思考参数、工具后续轮、跨协议历史、停止和鉴权已验证。Sonnet前端专项15/15、类型检查/测试类型/生产build通过；本地健康/空配置/空会话200，直连匿名401，两页面及源码模块200。
- [ ] **M1.5** 用户已反馈普通对话测试通过（本轮用户回执）；具体渠道/模型、所有协议、工具调用和各思考档位未逐项核验，不把普通对话成功称全覆盖验收。
- [ ] **M1.6** 经用户授权后做浏览器视觉与操作验收；本轮禁止浏览器，未执行。具体入口和映射见[使用说明](../../agent/README.md)、[契约](./M1-CONTRACT.md)。
- [x] **M1.7** 模型目录/带版本来源参数建议/图片输入本地实现并启用；Agent22/22、Sonnet前端32/32及类型/构建通过。5091新版PID18044，三类本地推荐200，旧revision1/渠道1/模型1/会话1保持；真实渠道目录与图片理解未测。详见[增量契约](./M1-MODELS-IMAGES.md)。
- [x] **M1.8** 自动上下文压缩已启用，模型容量/输出预留决定阈值；原始记录保留、摘要随会话保存。实际Pi离线验证摘要续接、失败/停止保留、会话A不进入B；真实长会话摘要质量未验，摘要调用可能增加token消耗。

**完成条件：** 本地实现不等于所有真实API/浏览器已验；普通聊天用户确认，图片/全部渠道仍待实测。本轮M2已接经营工具，仅新会话显式绑定范围后可用；旧普通聊天不自动升级。自动压缩不等于无损或无限记忆。

## M2：只读经营工具

- [x] **M2.1** 已核对既有business-diagnostics options/asin/advertising的真实DTO和身份/币种/覆盖口径，不改SQL或后端业务规则。
- [x] **M2.2** 四个核心只读工具和会话范围已实现；每轮12次读取、广告页最多50行、响应及模型证据有界，过大明确拒绝。
- [x] **M2.3** 证据按会话存档，保留来源/时间/缺数/分页和金额字符串；范围由宿主注入、广告父级来自已读证据，离线隔离/错误语义检查通过。
- [x] **M2.4** 既有本地接口有界读取：20店铺选项、单ASIN销售/库存、广告活动2/10和广告组2/4；按实际DTO修正广告无顶层windows及层级null回显。Agent首次29/29，最终M2子集8/8；Sonnet前端54/54及类型/构建通过；本地新版启用与旧会话兼容读取通过。真实模型经营推理、所有站点/日期/广告层级及浏览器未验。

**完成条件：** 查询范围可核对、汇总不以当前页冒充全量、截断明确、缺数据不造零。模型不能决定或扩大自己的数据权限。

## M3：首个可用版本——ASIN 调查

- [x] **M3.1** 独立Agent工作区与工作台单入口保留；从已加载、响应身份与请求一致的经营诊断ASIN工作区跳到Agent，携精确账户/市场/ASIN/响应截止日/实际币种作为**未验证候选**。Agent只在显式点击后加载真实店铺选项核对，用户再确认绑定到新草稿；打开URL不建会话、不读选项、不发模型/业务请求、不改旧会话，建会话时后端仍核对范围。Sonnet专项81/81、诊断25/25、ERP展示41/41、异常108/108及类型/构建通过；主代理只读核对Vite三模块200。浏览器点击与实时选项/后端建会话未验。
- [ ] **M3.2** 绑定经营范围的Pi系统指令已接入销量下降调查法：核对不重叠recent7/previous7基准与覆盖→按需下钻→比较解释；允许用户补充保利润/清库存目标，不机械查全部表。离线真实Pi请求证明指令到达且普通聊天/连接测试不携带；真实模型执行方法未验。
- [ ] **M3.3** 同一方法要求事实/可能解释/反证或缺口/建议/证据ID与现有诊断页核查入口，不把相关性写成已证实因果；已存证据面板可展开。真实模型输出质量与关键引用正确性未验。
- [ ] **M3.4** 已获本轮授权在本地浏览器核对1024/1440/390px布局、旧会话Markdown和合成HTML预览开关；但有数据/缺数据/身份歧义/中断及继续追问的真实模型用户试用未进行，截图/iframe内像素内容未能由工具核验。不能把局部浏览器核对称完整M3验收。

**完成条件：** 用户只提问题，Agent实际完成授权内的查询；可以针对已有证据追问，且原工作台功能保持。浏览器视觉/点击验收需另获授权。

## M4：广告专项

- [x] **M4.1** 已保存广告证据children的原始identity.key绑定，复制完整账户/市场/adType/活动/组/family/keywordId/targetId/搜索词/源币身份；同名跨活动/类型/命名空间不混合。共享/未知ASIN、覆盖、归因未成熟/分页和缺字段以宿主警示保留；实际Pi SDK离线四层读取→引用→存会话通过，非真实模型验收。
- [ ] **M4.2** 本地方法与六类只读建议已实现（否词、竞价/预算方向、观察、独立验证、放量），绑定范围的成功完成回复才接收卡片；提示销售/利润/库存上下文、匹配方式与保护词等约束，缺当前竞价/预算/盈亏目标不能编造调整金额或阈值。方法/结构通过不代表真实模型会正确执行，质量待验。
- [ ] **M4.3** 每条卡片有精确对象、主/上下文已存证据、理由、风险、复查指标和宿主注意事项，恒为pendingReview且无执行/保存审核按钮；无效批次整批拒绝，原文与问题提示保留，失败/截断不生成卡。真实案例的误伤/过度推断检查未做。

**完成条件：** 可审核的具体建议，而非泛泛教程；不执行真实否词、调预算、竞价或价格。业务执行另行设计/授权，不属于这份首轮路线。

## M5：MCP 与市场研究

- [ ] **M5.1** 核实已配置且真实可用的MCP工具、认证方式、读取/写入/计费属性；接口目录不等于在线连接。
- [x] **M5.2（首个有界增量）** 已存竞品单日快照可显式读取并按会话保存、每消息选入最多2份；固定GET现有operations/options与competitor-monitoring/products，不开放任意URL或第五工具。25秒/2MiB/100行/单资料60KB/每会话20份限额，空/部分/停用/无数据与原价字符串保留，不补邻日。Agent46/46、前端181/181及最终资料6/6、类型/构建通过，本地能力标识已核对；未读真实快照。
- [ ] **M5.3** 资料保存采集业务日、dataDate/sourceUpdatedAt、collectedAt与来源/币种/价格口径，模型系统说明限定为不可信证据；实际Pi离线验证只选中的附件进入请求、未选资料/跨会话隔离与历史保留，M4内部证据不与研究附件混用。真实跨证据研究质量未验，外部收费调用仍未接入。

**完成条件：** 能把内部经营变化与可比外部证据结合，说明覆盖不足；不重复计费、不把外部估计当自有真实销量。

## M6：经营知识与决策记忆

- [x] **M6.1首版扩展（源码）** goal/constraint/definition/method/case五类知识按原精确身份、币种和有效期管理；独立知识管理视图复用原库，不另建重复知识源。未改变现有目标/约束历史。
- [x] **M6.2首版扩展（源码）** 记忆与Skills草稿/确认或启用/修改回草稿/失效或停用及准确版本引用已接；记忆工作区或精确经营范围、Skills工作区文字流程。服务端发送前复核、消息完整快照与选中项Pi输入；无自动学习、脚本执行或工具扩权。新增运行启用、真实质量及视觉待验。
- [ ] **M6.3** 保存采纳/否决原因、实际动作及后续观察；采纳不等于正确，后续变化不直接当动作的因果收益。

**完成条件：** 能引用正确范围和时间的知识，不串商品/站点；可解释“这条约束从哪来、何时确认”。聊天/知识自身写入与外部经营业务写权限分开。

## M7：自动巡查

- [ ] **M7.1** 复用现有异常规则筛查，选择高优先级对象并去重；任务状态、重启恢复和失败结果显式保存。
- [ ] **M7.2** 低并发队列、时间/轮数限制、前台对话优先、暂停/取消；不做金额预算功能，不让模型自由扫描全库或无限续跑。
- [ ] **M7.3** 生成今日摘要与可继续追问的调查入口，按已确认时间/时区触发；通知渠道另行确认，不默认接飞书等外部系统。

**完成条件：** 定时可核查、重复提醒受控、缺数据/失败可见；重跑不会重复业务动作或失控计费。先本地模拟，真实调度与服务器启用单独确认。

## 阶段性发布（全部未授权、未执行）

| 发布节点 | 前置条件 | 服务器状态 |
|---|---|---|
| R1 首个调查助手 | M1–M3通过、本地用户试用、明确服务器发布授权 | 未发布 |
| R2 广告增强 | M4通过及相应发布授权 | 未发布 |
| R3 市场/知识增量 | M5、M6可分别验收，按实际就绪范围发布 | 未发布 |
| R4 自动巡查 | M7通过、排程/调用范围/通知已确认 | 未发布 |

每次发布只包含已验收范围：准确Node/Pi版本、必要文件白名单、私有配置保留、低权限独立服务、认证与HTTPS、资源/并发限制、线上小范围检查和可回退版本。数据库变更如有，另行设计迁移兼容与回退，不假设重启即能回退数据。

## 本轮证据与下一次入口

- 2026-11-06：M0完成；两个脚本语法检查、4/4离线测试通过，受保护969个业务文件变化0。核验摘要见[本轮回执](../../tmp/agent-scaffold/verification.json)。未进行真实模型、MCP、数据库或服务器操作。
- 2026-11-06 M1：本地源码/专项检查与服务接线完成；主代理Agent/代理接线，Sonnet前端。真实渠道和浏览器验收未完成；下一次从M1.5配置与明确测试开始，M2不自动展开。
- 用户后续反馈“现在可以正常对话了，测试过了”；本轮增加模型发现、参数建议、图片输入，实际供应商和浏览器验收仍由明确使用或授权完成。
- 本轮边界与职责见[架构](./ARCHITECTURE.md)，命令入口见[子工程说明](../../agent/README.md)。
- 2026-11-06 M2：自动压缩＋会话隔离＋四个核心只读工具本地启用；无付费模型/浏览器/服务器操作，有限真实只读样本不代表完整业务或模型验收。见[M2契约](./M2-CONTRACT.md)和[回执](../../tmp/agent-m2/verification.json)。
- 2026-11-06 M3增量：主代理仅改Pi绑定范围的调查方法并新增1条离线三入口隔离用例；Agent语法＋本模块31/31通过。Claude Sonnet实现独立Agent对话/设置工作区、单工作台入口及局部导航/字典/专项；报告Agent64/64、ERP展示41/41、导航31/31、复盘36/36、业绩94/94、异常108/108、类型/测试类型/构建通过。主代理仅核对源码接线与Vite三个模块200，未调用浏览器。空闲核对后仅本地Agent26732→15860，revision2/渠道1/模型1/会话1保持；Vite/.NET/服务器未切换。M3方法不等于真实模型调查验收；业务页可信范围入口未做。
- 2026-11-06 M3.1续接：Sonnet `4dd54a56-d9cd-4226-8b19-fd094a0f314a`只改前端的诊断ASIN工作区→Agent候选交接/双语/专项测试；严格五字段URL、响应与请求身份一致、显式加载选项并核对精确店铺/日期/币种、显式新草稿绑定，非法/跨店/超日提示且无默认替代。Agent原API/5091进程/.NET均未改；Sonnet报告Agent81/81、diagnostics25/25、ERP41/41、anomalies108/108、生产/测试类型和build通过。主代理仅读源码、Vite三个模块GET200；无浏览器/真实模型/业务API读取或服务器操作，M3.2/3.3真实模型与M3.4用户试用仍待。
- 2026-11-06 对话可读性纠正：用户否定前版外观和纯文本消息。Sonnet `ef63d0c4-7e3e-4e69-86ca-4b89377c5a4a`仅改Agent前端：会话按日期分组、居中16px/1.75助手正文、醒目输入/停止、历史与流式回复安全Markdown树渲染、代码复制、仅已完成html/htm代码经点击打开双层sandbox+限制网络的srcdoc预览；脚本默认关闭/显式开启仍可能占CPU。无新依赖，不改agent服务/API/业务页面。Sonnet报告Agent135/135、ERP展示41/41、导航31/31、诊断25/25、异常108/108、生产/测试类型和build通过；主代理只读核对源码与Vite四模块200。未用浏览器、未跑真实模型/业务查询、未发布服务器；Markdown是常用子集，iframe实际CSP/沙箱与视觉未验，不把离线测试当完整阅读验收。
- 2026-11-06 Open WebUI式局部改版：Sonnet `5636ce30-04c5-4ed2-954b-adfff9d1240d`只改Agent对话/顶栏/局部Markdown配色及展示断言，顶部展示当前模型并共用同一选择弹层、冷色中性会话侧栏/780px阅读列/底部输入区；无新依赖，Agent定向138/138、生产/测试类型与build通过。其收尾误执行一次只读`git diff --stat`，未写入Git；命令链退出129由此造成，已报告。父代理按用户明确授权使用本地浏览器：真实旧会话3段Markdown渲染；1024、1440、390px页面无横向溢出，窄屏抽屉和模型弹层可开合；临时内存演示Markdown标题/列表/表格/HTML围栏实际生成，点击后sandbox=''的iframe创建，关闭后销毁并恢复源码，父页无法读框内文档；临时演示/iframe均已清除。截图两次超时；浏览器可访问树对普通对照iframe也不展开子文档，故HTML预览内像素内容与CSP实际执行不能声称已验。无发送/真实模型/业务查询或服务器改动，用户视觉接受仍待确认。
- 2026-11-06 M4：主代理新增`advice.mjs`方法/有界元数据解析，接Pi与会话完成保存；Sonnet `401252d6-ef0f-490e-a1e7-e22fcd60c8b7`接可选Message字段、已保存证据清单和流式元数据隐藏。无第五工具/新业务接口/.NET或采集改动。Agent首次38/38，收窄普通聊天保存语义后最终M1/M3/M4子集20/20（M4共8）；Sonnet前端175/175、生产/测试类型及build通过。Vite三模块200；空闲身份核对后仅5091进程15860→22660，健康advertisingAdvice=true且revision2/渠道1/模型1/会话1保持。无本轮浏览器/Git/真实模型/经营查询/服务器操作；真实建议质量与M3/M4全验收待用户试用，契约见[M4](./M4-CONTRACT.md)。
- 2026-11-06 M5已存资料：Sonnet先写types/API/agentResearch辅助，`874601bb-0edc-44c0-938f-0165396c0615`和续接`ade3c877-6c84-47cf-ba57-0df42635b070`均因429限流中断；用户明确允许主代理接手后，主代理完成useAgentResearch、面板/发送/取消/文案/6项专项，保留原对话布局。后端research读取/私有存档/选入SDK上下文与HTTP接线全由主代理完成，46/46离线；前端181/181、生产/测试类型通过，修正同日多版本不能猜测复用对象后的资料6/6与最终build成功（仅既有chunk提示）。本地Vite三模块200，空闲核对后Agent22660→16836，storedResearch=true，配置/会话数量保持。无本轮浏览器/Git/真实模型或竞品快照读取/采集/服务器操作；不把M5资料附件称完整MCP研究，契约见[M5](./M5-SAVED-RESEARCH.md)。
- 2026-11-07（北京时间）：本轮用户选择仅做M5已存资料真实读取，不调用模型，并指定暴风机/DE/2026-11-06。新鲜核对5091监听PID16836、health200/storedResearch=true；Agent research/options200返回2项目。复用现有ResearchClient.snapshot，仅GET options及products各一次，精确projectId=`prj_4d133d71d84547eabc85e62d3f25aa97`/DE/2026-11-06，均HTTP200；结果2项/available0/noData2/state=empty/1655字节，ASIN B0GGX3TBMQ与B0FJF9462P均enabled=true、EUR，价格/来源日/采集时间null。读取时间2026-11-06T16:18:22.996Z（北京时间11-07 00:18），响应businessDate=2026-11-07，所选date仍11-06；未改日期、补邻日或重试。仅内存生成资料封装，未创建/修改会话、附加保存、调用模型/MCP/采集、操作浏览器/Git/子代理/服务器或重启服务；未改业务代码或运行测试。证实单样本真实读取与缺数表达，不代表有数快照字段或研究质量已验收。
- 2026-11-07续接：用户明确授权单个失败运行最多4条原始响应的服务器只读诊断，执行前提供TXT，经严格SSH在只读事务查response16–19。两ASIN主源HTTP200内层ERROR_SERVER_INTERNAL/data=null，备用均HTTP406明确要求双Accept；M5缺数不是已证实的Agent解析错误。仅改collectors/market_traffic.py:send的Accept一行及原传输专项，保留现有SSE解析/主备策略/凭据/排程。使用项目已装Python与Git标准zoneinfo（临时PYTHONTZPATH）后传输与竞品两专项exit0，先前WindowsApps9009和缺tzdata失败如实保留。未发布/重采/模型/浏览器/Git/子代理/服务重启；服务器只读授权不等于部署授权。证据和详细边界见[诊断修复结果](../diagnostics/agent-m5-competitor-20261107/RESULT.md)。
- 2026-11-07 M6：用户指定主代理后端、Claude前端，MCP/M7暂缓且不发布。Sonnet 3c69ebbf-f420-43c1-89ef-80ad81f89404实现知识面板/composable/helper/快照展示、API/types与双语18项专项；首次表单未清空缺陷已修，最终Agent199/199、生产/测试类型及一次build通过。主代理knowledge.mjs、会话/API/Pi接线和6项专项，Agent语法52/52通过。消息保留当次版本，普通/probe不注入知识，原四工具保持。用户询问中断仅打断等待，代理未停止。新鲜核对空闲/进程后仅5091切换16836→1184；首次因创建时间省略小数秒身份核对拒绝且未停止，读取完整时间后通过。operatingKnowledge=true、原配置/会话计数保持，Vite四模块200；未浏览器/Git/真实模型/业务查询/真实知识写入/服务器/采集。契约[M6](./M6-KNOWLEDGE.md)，完整知识类别与M6.3待后续。

## 当前 Library V1 验证回执（源码，未启用）

- 分工：Codex工具侧拒绝后端且未读写；用户明确授权主会话接后端，Sonnet前端。主会话新增library.mjs及专项，接knowledge/sessions/server/pi-runtime；前端新增管理器、选择器、快照与composable，保留聊天挂载和草稿。主会话集中核对后退回一轮：业务记忆草稿切换会话必须重新选范围（文字保留）、知识五类文案、sessionBusy提示。
- 后端变更语法及library/M1/M2/M6合计31/31离线通过，涵盖实际Pi离线请求、临时鉴权HTTP管理→发送→快照、准确范围与失效版本拒绝。主会话额外用真实后端合成记录交给生产前端parser，列表/草稿/启用/历史快照接缝通过。日志为本会话scratch/backend-library/{checks.log,seam.log}。
- Sonnet首次实际运行整个Agent子集235/235（宽于要求，未再重复）；定向修正最终library35/35、knowledge20/20、测试类型及含生产类型build通过，仅既有chunk提示。日志本会话scratch/frontend-library/r2-*.log；其报告的独立.exit文件未实际存在，主会话核对了日志而未重复构建。界面配色浅灰/白/蓝，普通聊天与已绑范围明确区分；管理视图不是模型自动长期记忆或SDK可执行技能。
- 本轮未用浏览器、Git、真实模型/业务数据、服务器或服务重启；没有新依赖。源码及已执行的静态/离线检查完成，视觉/交互未验收。不要用此前浏览器记录或health历史值为本版背书。

- 本机启用回执：本会话scratch/agent-activation-before.json（仅文件指纹和计数，不含原文）、agent-activation-after.json、agent-activation-processes.json。保留原配置及会话，无恢复旧备份或初始化；知识/记忆/Skills真实保存、模型选用质量及视觉仍待用户试用。上方源码阶段“未启用”为此前阶段证据。

## Authoring V1 后端阶段（前端阻塞，未启用）

- `library.mjs`扩展roles与历史/恢复草稿；`sessions.mjs`精确roleRef复核、用户roleProfile快照、助手basis记录本轮实际工具/新证据/资料引用和完整状态；`pi-runtime.mjs`角色只进受限用户资料，AI整理隔离工具/历史/资源。
- 新`authoring.mjs`：显式confirmed请求、最多12条有界对话、单在途、60秒/1步、不重试；严格候选解析与AI未验证来源标识，取消/无效不保存、不发布。新`mcp-reservation.mjs`：真实配置CRUD/版本、私有Token及变地址不可沿用旧凭据、人工工具/角色授权声明，runtimeEnabled=false，无连接/发现/执行路径。
- 修改模块语法与`node --test agent/tests/{authoring,library,m1,m2,m6}.test.mjs`37/37通过；真实Pi SDK离线工具循环与角色/authoring隔离、临时HTTP注册/鉴权、角色恢复、依据证据、Token不回显已覆盖。日志本会话scratch/backend-authoring/checks.log。前端未实现，因此未做新前后端接缝或构建，不代表整项交付。
- 无浏览器、真实模型/MCP/经营请求、私有配置读取、Git、新依赖、服务重启或服务器操作；上一次启用的Library V1运行不变，历史PID不作本轮新鲜核验。Sonnet限流恢复后按已固定契约继续，不重复有效后端检查。

## Authoring V1 前端接手完成（源码，未启用）

- 用户明确授权主会话替代限流Sonnet实施前端。本轮新增useAgentRoles/AgentRoleManager、useAgentAuthoring/AgentAuthoringPanel、AgentAnalysisBasis、AgentMcpManager及Agent双语字典；扩展types/API与聊天入口、roleRef发送/roleProfile历史、basis展示。原知识/记忆/Skills状态与经营接口保持，无新依赖。
- AI整理仅显式确认后调用，保留澄清与完整候选供追问；目标/来源锁定至重置，会话或目标表单变化取消/丢迟到响应。填入新草稿须已加载且非已有编辑，覆盖需确认，知识类别/日期和记忆范围保留，填入不保存/发布。角色历史按同ID递增版本解析，恢复为草稿；MCP页始终未连接，Token不公开，表单跨视图保留。
- 检查：新增authoring11/11（实际组件初始化/SSR、API/composable与隔离）、library35/35、knowledge20/20、conversation58/58、测试类型和最终生产build通过（既有chunk警告）。初次library一条“skillRefs为最后参数”的旧源码断言失败，仅按新增roleRef更新；源码核对发现立即watch读取未声明boundScope，改为已存在的会话/草稿范围，真实聊天初始化检查通过。日志scratch/frontend-authoring/*。
- 接口验证：实际后端临时生成角色/历史、用户roleProfile及助手basis、AI候选、无Token的MCP公开配置，由前端生产parser读取全部通过（scratch/frontend-authoring/seam.log）。此前后端37项有效，本轮未重复。未调用浏览器、真实模型/MCP/经营API、私有配置、Git或子代理；未重启任何服务、未发布服务器。源码及静态/离线检查完成，视觉/交互与运行启用未验。

## DeepSeek建议后的展示层落地（源码，视觉未验）

- 用户授权按上一轮DeepSeek只读方案实施，由主会话完成；本轮不再调用子代理。改动仅AgentChatView、agentLibrary.css、Role/Authoring/Mcp/Basis四个展示组件、Agent双语文案及相关展示检查。共享agentWorkspace.css、设置页、API/types/composable/后端不改，保留并行ERP成果。
- 管理模式隐藏历史，原模块导航转顶部并提供返回对话；聊天仍v-show挂载。角色只读详情→按需编辑，等宽Markdown/预览/字数/未保存状态，历史比较独立宽版；AI请求与候选/对话分区，显式付费确认与填入草稿门禁保持；MCP选中高亮、url/password/number统一样式、工具逐条折叠、Token不公开、始终未连接。范围与角色合并上下文栏，资料选择改数量标签、隐私说明提高可读性。
- 最终authoring13/13、conversation58/58、library35/35、knowledge20/20，测试类型与最终含类型检查build通过，只有既有chunk提示。新增2项针对真实角色SSR详情与局部布局/样式，日志scratch/agent-polish/。首次会话检查指出窄屏40px触控尺寸被改小，已恢复原40px而未弱化断言；收尾修角色返回列表后重开不丢草稿、工具名称输入不自动收起，复验受影响authoring与构建通过。
- 没有浏览器/真实视觉、下载/真实CRUD、模型/MCP/经营API、Git、新依赖、服务重启或服务器操作；不把SSR/构建当作视觉认可。Authoring后端仍需本机启用，本轮未核实Vite实际供应。
