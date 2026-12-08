# 只读 Agent 基座增量契约

本文件冻结 `READONLY-FOUNDATION-DEVELOPMENT.md` 本次本地源码实施协议；实际完成与检查只见 [PROGRESS.md](./PROGRESS.md)。沿用 Skill 中心、工作台白名单、M4、限额及原鉴权，不提供任何业务执行工具。模型只能读数据和提交结果候选；以下管理写入均由宿主或用户界面负责。

## 1. 任务与结果

- Task 新增 `lifecycle:open|closed`、`revision`（人工变更版本）、`latestRunId`、`latestResultRevision`、`unresolvedQuestions`、`resultSnapshots`。旧 status 保留；缺字段时仅在返回值适配：closed→closed，其余→open，revision=0、版本/运行未知为null、问题/快照为空。不回填历史。
- 显式 start/update/close 继续 expectedTaskId；更换产品或 Skill 仍关闭旧任务并新建。运行终态不关闭任务。
- 每个实际结束检查点由宿主追加一份不可变结果，同 runId 不重复追加。`revision` 是任务内结果版本，独立于人工任务 revision。成功为complete，失败/取消为incomplete；verified恒false。原文始终保留。
- `GET /api/agent/assets/sessions/:sid/tasks/:tid/results/:rev` 返回已存快照，查无则 resultNotFound。旧任务无快照不从 latestResult 伪造。
- skill_result 保留原字段，可选 findings（最多30项）引用精确已存来源；旧字符串输出保持。事实、假设、反证、缺口分别保留，引用定位状态不等于语义正确。
- 无结构化新缺口时保留任务已有未解决问题，不因普通追问正常结束自动清除；并不声称模型自动认证问题已解决。结果含可用的原查询、源发布时间、读取时间、覆盖与投影，未知保持null。

## 2. 根运行与协议兼容

- 原 POST messages 仍是NDJSON与断线取消，可选 requestKey 提供R1幂等。
- 新 `POST /api/agent/sessions/:sid/runs` 是显式R2协议，JSON接受并返回run；连接关闭不停止。requestKey必填，运行不跨服务重启自动恢复。
- 相同会话/认证主体（当前单管理员）同键同请求先于忙检查返回同run；异请求409 runRequestConflict；新键遇忙仍拒绝，无队列。接受持久化在首个模型/业务请求之前；重跑使用新键。
- 根run沿用ExecutionRecorder的runId，不产生第二根ID。有效模型、角色/明确Skill/任务版本、权限和额度冻结在接受记录；工具仍复核当前启停门禁。
- 单run原子JSON记录是状态/事件权威源，单进程同步串行写；无外部存储依赖。每事件单调sequence，写成功后才传给观察者。允许start/model/delta/retry/tool/evidence/knowledge/asset/delegate/retrieval/compaction/terminal，按各事件白名单字段投影并限容量；model记录真实请求序号与producer，非供应商计费回执。不保存thinking正文、供应商原始错误、凭据或整份业务响应。业务/资源使用ID、版本和段位置。
- `GET /api/agent/sessions/:sid/runs/:rid`：状态及快照；`GET .../events?after=n`：最多100事件/512KiB分页，返回next/hasMore。after需0..lastSequence连续游标；旧run无记录返回runNotFound，不造日志。
- 每run日志最多8MiB/10000事件，单事件最多256KiB（终态正文检查点最多1MiB）。超限明确eventHistoryLimit，不静默截断。到限仍保留终态错误；无自动日志清理。
- `POST .../stop`：幂等停止此根run及其共享预算子运行，终态不回退；读状态/重放不发模型、Embedding或业务请求。
- 文本delta和retry rollback按序重放；最终checkpoint保存持久正文（不存私有推理）。新前端使用显式run接口，有界轮询接回，不自动重发新模型意图。中止观察/切会话只停止展示轮询，显式Stop才取消R2运行。
- 服务启动对已有accepted/running记录标interrupted，不重放。会话消息为日志最终投影；启动按持久checkpoint恢复实际文本/终态，旧无日志消息沿用原interrupted展示。

## 3. 引用

Finding字段：id/kind/text/citations/limitations。sourceKind严格区分business/document/card/memory/knowledge。只允许当前任务/运行实际提供的来源及精确版本；hint不是正文引用。业务引用locator只接受宿主已保存tableId、精确rowKey、field；不执行路径表达式。文档引用匹配已检索chunkIndex或实际读取段；旧缺原文保留notRecorded，不换当前版。校验记录valid/invalid/notRecorded及原因，原候选不丢，不追加模型修复请求。引用命中不认证因果、币种加总或全量结论。
固定业务结构为rows/children/totals/summary/identity/queryEcho/performance及第6节复盘表；定位与分项口径checks分开。文档检索chunk与document-body段分别核对。第6节已增加显式身份/窗口/币种/全量/归属/快照声明与固定差值核查；自由文本语义、因果和任意算法仍不自动认证，定位valid不能显示成已验证结论。

## 4. 人工反馈与建议

- 原feedback字段兼容；新增expectedRevision/resultRevision/adviceId。新界面提交expectedRevision；冲突409 taskFeedbackConflict。引用需当前task内真实结果/建议/证据；不可接受任意citedRefs。
- M4消息advice与pendingReview保持不可变。审阅单独在所属任务存储，`GET/PUT /api/agent/assets/sessions/:sid/tasks/:tid/advice/:aid/review`。
- PUT要求expectedRevision、disposition、note、reportedHandling、followUp；actor由宿主固定为singleAdministrator。并发409 adviceReviewConflict，用户自报处理不是业务回执。accepted/rejected/observing/closed均不触发业务调用。
- 复查由用户明确发起，固定原对象、证据与观察窗；支持原ASIN M4及第6节精确工作台适配，不放宽其他来源。选定基线保存有完整业务窗口时，观察窗重叠返回400 followUpWindowOverlap，保留输入；未知基线不猜日期。无定时巡查或业务执行。

## 5. 固定成果

- `POST /api/agent/assets/sessions/:sid/tasks/:tid/artifacts`：confirmed=true、resultRevision、templateVersion=1、format=markdown|html。
- 固定结果+模板+格式同组合返回同artifact；输入不可变，不调模型/刷新业务。Markdown/HTML由宿主模板生成，HTML全文转义且CSP禁止脚本/联网；不接受任意路径或远端模板。CSV不在首批。
- 一个原子JSON成果含manifest与已完成content；不存在半文件成功卡。contentHash仅用于此必要成果身份，不做全仓哈希。
- GET同task的`artifacts/:aid`读取，`/download`鉴权后附件下载；不能公开分享。部分结果明确标明运行/证据完整度未知，不认证业务问题解决。

## 6. 续接增量：工作台建议与结论核查

- 工作台建议仍用agent-advice v1候选块及原kind，不开放执行或建议管理模型工具。仅允许当前任务内`diagnostic_advertising`的children精确key，及`review_advertising`的`budget`（campaign）、`targets`（target）、`search-terms`（searchTerm）三张固定表精确row.key；候选新增可选tableId用于复盘表。普通ads_*、campaign-search-terms/cross-campaign/term-sources等汇总表与未适配来源拒绝。原ASIN M4校验独立保持，不改写reference.scope或session.businessScope。
- 宿主核对reference.operation/endpoint/query与data.queryEcho的账户、站点、ASIN、截止日、显示币种、层级和父身份；适配后建议新增sourceRef（operation、tableId、原key、精确scope），身份/标签只从保存证据提取。上下文证据仅允许同精确scope的diagnostic/review ASIN概况及广告，不自动沿用其他任务证据。
- Finding新增可选claim：identity（明确业务身份字段）、period:{start,end}、currency、extent:row|all、attribution:exclusiveAsin|shared、measure:period|currentSnapshot。不从结论文本猜声明。每份业务引用新增checks（identity/period/currency/extent/attribution/measure），状态valid/invalid/notRecorded；无声明或来源缺字段显示未核查。完整性仅按保存的覆盖、hasMore及投影核对；后台totals可以与分页行分开，不能将分页当全量。
- locator增加固定section:metrics|values|identity、window（后端实际窗口名）、currency（totals精确币种）；tableId允许固定顶层表或`tables:<宿主允许的复盘表ID>`。不执行点路径、表达式或代码，行key与币种必须唯一命中。固定指标窗口从响应原值读取，不自己推导汇率或库存历史。
- Finding可选derivation:{ruleId:'decimalDifference',inputs:[currentCitationIndex,baselineCitationIndex],output:string|null}；仅验证现有“本期减基期”规则，两个输入须为精确已存同来源/筛选/身份/指标/单位、同币种（金额）、等长不重叠业务窗口并覆盖完整；行或totals自身被裁切都拒绝，后台完整totals不因展示行分页被错拒。输入限40位整数/18位小数，以BigInt缩放精确计算，不执行任意公式或复制汇率/比例/全量求和规则。返回computed与核查状态，缺数/口径冲突不计算，算术通过仍verified=false。
- UI/固定报告展示claim、分项checks与derivation核对；旧记录缺新增字段继续显示原定位结果。自由文本语义和因果不属于自动认证。
