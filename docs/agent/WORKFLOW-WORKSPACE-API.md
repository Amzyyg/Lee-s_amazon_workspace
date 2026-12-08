# 工作流库与任务工作区 V1：本轮实施契约

本次为新增模块及Alexa两Skill迭代，本地源码交付；非云端发布/真实模型/浏览器授权。原普通对话、Skills/知识/角色/设置及其他工作台功能保持。用户最初选定模式06；因Codex子代理配置硬性禁止后端，用户随后明确授权主代理完成后端、Opus继续前端。仅这一职责调整，接口与范围不变。适用项目要求与标准；禁止浏览器、Git、依赖变更、真实private读取、业务调用、采集/付费/服务器操作、无关优化和过度测试。共享文件单一写者。

## 1. 目标与边界

工作流库→创建任务→文件分角色上传→选择已配置模型→固定步骤执行→真实进度→完整Markdown/HTML预览下载→围绕任务成果对话。模板是流程定义，Skill是方法，工作流任务是一次调查；同任务中的AI阶段各有准确运行身份，不能强行把原Agent Task的主Skill从1换2。复用现有模型配置、Pi runner、任务/运行记录与鉴权；不重写供应商客户端，不改变普通会话默认工具。

第一版内置`alexa-research`模板，版本1。支持顺序阶段、可选输入、跳过选题、等待用户、单步重跑、停止、历史成果与归档。无拖拽DAG、外部采集器、模型生成任意代码或自动模板学习。模板及脚本由开发侧维护；不新增管理员体系或模板发布前端。

Alexa流程：
1. `select`：questions输入→脚本prepare→Skill1语义归类→脚本aggregate→双语Top5/来源/题集草稿；编辑/确认题集后等待采集。
2. `answers`：用户上传market必需、own可选；保留空/错误/重复，检查角色和覆盖。此阶段不占运行进程。
3. `report`：问答prepare→Skill2完整语义分析/分块精确引文检查→同轮固定校验/有界局部修正→同一analysis严格生成report.md/report.html及审计JSON/TSV。只有market也完成，own缺失明确说明。已有问答可跳过select；补own或更换文件后新运行产新报告，旧版不覆盖。修正回路的当前启用边界见PROGRESS。

模型读取保留必要原文与来源、按段/批次处理，不以摘要或前一页冒充完整。资料ID不能伪装经营evidenceId。任务输入和结构化输出使用任务文件引用；skills只读业务不等于禁止宿主执行固定分析脚本。上轮文本-only包需迭代适配工作流，不删除已修正的统计与原十三维报告。

## 2. 所有权与命名

- 后端由主代理按用户后续明确授权接手：`agent/`实现/测试/配置说明、`参考/Alexa调研/`必要脚本及两业务源包；可追加本文件实施说明。必要既有API代理关联文件只有证明接线需要时才改并列明。原Codex子代理未改任何文件，不再派发实现。
- Opus仅写`frontend/`工作流页面/组件/API/types/定向测试及必要Agent导航/路由关联，保持原设计语言与原普通对话；不写agent或后端契约。
- 主代理同时维护本契约、Agent进度及必要地图/未结交接，并集中核对前端交付；Opus不改全局状态或地图。
- 代码/API使用workflow命名，避免与`WorkspaceStore`全局开关及workspace数据权限混淆。

## 3. HTTP公共契约（前后端均遵守）

全部沿用既有`/api/agent`鉴权。基址`/api/agent/workflows`。错误沿用实际Agent服务的`{title:code,detail:message}`，不回显路径/凭据/原始异常。此前草案误写嵌套error现已核对纠正；前端不另增兼容分支。不自动重试POST。

| 方法/路径 | 输入 | 成功响应 |
|---|---|---|
| GET `/templates` | 无 | `{items:WorkflowTemplate[],runtime:RuntimeCapability}` |
| GET `/tasks` | 无 | `{items:WorkflowTaskSummary[]}` |
| POST `/tasks` | `{templateId,templateVersion,title}` | 201 `{task:WorkflowTask}` |
| GET `/tasks/:id` | 无 | `{task:WorkflowTask}` |
| PATCH `/tasks/:id` | `{revision,title?,archived?,questionSetArtifactId?:null}`；明确传null仅解除题集绑定，不支持任意替换 | `{task:WorkflowTask}` |
| POST `/tasks/:id/files` | `{revision,role:'questions'|'market'|'own',name,content}`，content为UTF-8文件文本，不是本机路径 | 201 `{task:WorkflowTask,artifact:WorkflowArtifact}` |
| PUT `/tasks/:id/inputs` | `{revision,bindings:{questions?:artifactId|null,market?:artifactId|null,own?:artifactId|null}}` | `{task:WorkflowTask}` |
| PUT `/tasks/:id/question-set` | `{revision,content:object,frozen:boolean}` | `{task:WorkflowTask,artifact:WorkflowArtifact}` |
| POST `/tasks/:id/runs` | `{revision,requestKey,stepId:'select'|'report',selection:ModelSelection,instruction?:string,confirmed:true}` | 202 `{task:WorkflowTask,run:WorkflowStepRun}` |
| GET `/tasks/:id/events?after=N` | 非负整数序号，默认0 | `{events:WorkflowEvent[],next:number,hasMore:boolean}` |
| POST `/tasks/:id/runs/:runId/cancel` | `{confirmed:true}` | `{task:WorkflowTask,run:WorkflowStepRun}` |
| POST `/tasks/:id/chat` | `{revision,requestKey,message,selection:ModelSelection,artifactId?:string,confirmed:true}` | 202 `{task:WorkflowTask,run:WorkflowStepRun}` |
| GET `/tasks/:id/files/:artifactId` | 无 | `{artifact:WorkflowArtifact,content:string,truncated:boolean,totalChars:number}`，预览最多maxPreviewChars字符，截断明确；下载完整原文 |
| GET `/tasks/:id/files/:artifactId/download` | 无 | 鉴权附件，准确Content-Type/Disposition |

`revision`是任务配置/输入编辑修订，后台进度更新不导致频繁编辑冲突。开始运行校验revision并冻结输入；同requestKey/同请求返回原运行，不新增执行；相同key不同内容409。忙时配置/输入变更拒绝409，解释和重跑不混用同一运行。任务同一时间至多一个运行；普通Agent会话互不抢占。

文件V1只接受JSON文本输入：单文件UTF-8最多8MiB，请求体12MiB仅用于新增上传路由，不扩大旧路由限制；空数组合法，损坏JSON给明确400。文件名仅展示，服务器使用生成ID存储，禁止客户端路径决定落盘。保留原件不覆盖，重新上传创建新artifact并自动绑定对应角色。全部附件按各自createdAt保留72小时（含归档/invalid/中间文件/题集/报告），到期删除实际正文，只留元数据和文字对话；重传/新生成是独立版本，下载或归档不续期。总任务配额仅计尚未删除的文件。

### 公共DTO

ModelSelection沿用现有`{channelId:string,modelId:string,thinkingLevel:string}`，前端复用现有settings接口的可用模型，不建第二套配置。模型不可用明确失败，不替换。

RuntimeCapability：`{available:boolean,reason:string|null,executionMode:string,limits:{maxInputBytes:number,maxTaskBytes:number,maxPreviewChars:number}}`。检查不调用模型、不执行用户输入。Python不可用时UI能展示原因，不能把脚本阶段标成功。

WorkflowTemplate：`{id:string,version:number,title:string,description:string,inputRoles:Array<{role:'questions'|'market'|'own',label:string,requiredFor:'select'|'report',optional:boolean}>,steps:Array<{id:'select'|'answers'|'report',title:string,kind:'analysis'|'upload',description:string}>,outputRoles:string[]}`。

WorkflowTaskSummary：`{id,templateId,templateVersion,title,revision,status:'active'|'waiting'|'completed'|'archived',phase:'select'|'answers'|'report',createdAt,updatedAt,activeRunId:string|null}`。

WorkflowTask扩展summary：`{sessionId:string|null,selection:ModelSelection|null,inputRefs:{questions:string|null,market:string|null,own:string|null},questionSetArtifactId:string|null,steps:WorkflowStep[],artifacts:WorkflowArtifact[],runs:WorkflowStepRun[],messages:WorkflowMessage[]}`。

WorkflowStep：`{id:'select'|'answers'|'report',title,kind:'analysis'|'upload',status:'pending'|'ready'|'running'|'waiting'|'completed'|'skipped'|'failed'|'cancelled'|'interrupted'|'stale',latestRunId:string|null,note:string|null}`。

WorkflowArtifact：`{id,role:string,name,mediaType,bytes:number,version:number,createdAt,expiresAt:string,expiredAt:string|null,producerRunId:string|null,parentIds:string[],status:'ready'|'invalid'|'expired',frozen:boolean}`。expiresAt固定createdAt+72小时，expiredAt记录实际清除时间；旧记录由后端补齐。约定role：输入questions/market/own；中间prepared_questions/decisions/question_set/prepared_answers/analysis/coverage；成品top5_original/top5_zh/report_md/report_html；其他审计文件可用描述性role。下载路由由taskId/artifactId组成，不返回主机绝对路径。只登记实际生成并检查的文件；校验失败的模型中间结果保留invalid，但不伪装正式报告。到期后预览/下载/绑定/执行输入返回410 workflowArtifactExpired；旧绑定保留ID供界面明确标过期，不静默替换文件。

WorkflowStepRun：`{id,stepId:'select'|'report'|'chat',attempt:number,status:'accepted'|'running'|'completed'|'failed'|'cancelled'|'interrupted',phase:string,inputArtifactIds:string[],outputArtifactIds:string[],selection:ModelSelection,agentTaskId:string|null,agentRunId:string|null,startedAt,endedAt:string|null,error:{code,message}|null,progress:{message:string,completed:number|null,total:number|null}}`。script内阶段不调用模型；selected model固定于本次run。可重用已完成准备结果须输入和方法版本未变；不维护无需求的全局缓存。

可选 `modelReceipt`（schemaVersion=1）：模型返回后在成功/失败抛出前保存安全计数；历史缺失不补造。字段为 `protocol,configuredMaxTokens,thinkingLevel,modelSteps,assistantResponses,omittedResponses,responses`；responses最多32条，超过时保留首8＋尾24，并带从1起的`responseIndex`（旧版尾32无此字段）。每条只含白名单`stopReason/rawStopReason`、非负安全整数或null的`usage:{input,output,reasoning,cacheRead,cacheWrite,totalTokens}`、`textChars,thinkingChars,toolCalls,toolArgumentBytes`。不包含正文、内部思考、工具参数、凭据、费用或供应商原始错误。独立reasoning用量0不能推断没有思考，字符数不能当精确token数。report的outputLimit明确表示单次回复截断、未完成报告，只有实际接收内容才保留，不自动重跑。

WorkflowEvent：`{sequence:number,runId:string|null,stepId:string,kind:'status'|'progress'|'output'|'error'|'message'|'input',phase:string,message:string,completed:number|null,total:number|null,createdAt:string,messageId?:string,artifactIds?:string[]}`。非运行上传/绑定/题集事件runId=null；messageId引用task.messages中的唯一消息，artifactIds引用实际任务文件，不复制正文。sequence从1开始，after为排他游标，每页最多100；next为最后返回sequence或原after。事件是真实阶段/计数，不编LLM百分比。初次进入（含已结束任务）及成功修改后按游标读取历史，运行时约500ms轮询；离开只停止观察，不取消执行；历史分页不能只截取最近300条冒充全流程。

WorkflowMessage：`{id,role:'user'|'assistant',content:string,createdAt,runId:string|null,artifactId:string|null,status?:'streaming'|'completed'|'failed'|'cancelled'|'interrupted'}`。缺省status为历史已完成消息。执行指令和手工聊天均写user消息；模型各请求的公开正文逐段追加到assistant消息，后台合并高频delta后持久保存并发message事件，前端以messageId展示同一条递增正文、不重复叠加。model/tool边界封口前段，最终结果校准当前段；失败/停止/重启保留部分正文并准确标记，内部thinking和原始工具文件正文不进入时间线。右侧合并消息与输入/进度/成果事件，按sequence顺序展示；message事件只作为消息更新引用，不重复显示其提示。聊天仍仅解释本任务资料，不暗改输入/模板或重跑。

错误code至少区分：workflowNotFound(404)、workflowConflict(409)、workflowBusy(409)、workflowInputRequired(400)、workflowInvalidInput(400)、workflowRunnerUnavailable(503)、workflowOutputInvalid(422)、workflowExecutionFailed(500)、workflowCancelled；可沿用明确的模型错误。不将普通失败兜底成空成功。

## 4. 执行边界

宿主只运行固定、版本化且本轮审阅的内置脚本入口，参数由宿主构造、无shell拼接、无上传代码、无动态pip/npm。任务级工作目录；输入只读副本、输出独立；环境不传模型Key或生产配置。执行设置超时、输出大小限制和取消；不得提供任意主机文件读写或网络工具。

本轮在既有Node/Python标准库与已安装工具范围实现。受限内置脚本模式需如实标`executionMode`，不得称通用OS沙箱；采用实际可执行的路径/写入/子进程/网络限制，不能只有cwd就宣称隔离。对恶意任意代码的强沙箱、未知Linux设施或Windows设施未核实的部分明确报告，不安装新环境或访问服务器。原Skill脚本资源对模型仍不可执行，普通会话不扩权。

生产模型执行复用现有SettingsStore/Pi runner；离线注入假传输，验证任务文件→实际Python→实际产物。阶段模型只可读取本轮白名单文件、写本轮唯一分析文件并调用固定脚本；原业务JSON由Python校验，不在工具schema中重新定义业务行或安排章节顺序。长答案保留原question/answer字符串，超过完整输入容量明确停止。

普通根run既有断线行为保留。新流程同样启动后与观察连接解耦；重启将未完成运行标interrupted，不自动付费重放。重试是用户新的执行动作；历史输入和产物不覆盖。HTML从同一analysis由固定渲染器产生，预览iframe sandbox不允许脚本/外网/任意HTML主页面执行，鉴权下载和类型保护保持。

## 5. 直接验收点

B1/F1：原Agent导航新增工作流库，旧对话/设置/模块入口保持；库可创建Alexa任务，字段和错误按此契约。
B2/F2：上传questions→select真实脚本prepare→假模型的语义映射→真实aggregate，至少两ASIN同义/重复样本覆盖并集正确；题单可读可下载，题集可编辑保存并冻结成新版本。
B3/F3：仅market也可report；有题但无答案不编结论；own可选，后补own或换模型新运行生成新报告，旧报告仍可下载。已有问答可跳过select。
B4/F4：同一结构化analysis驱动实际完整MD与定制HTML，原十三维和引用/矩阵保留；校验失败显示明确错误且不产伪成功报告。只做必要HTML结构/转义/接线检查，不调用浏览器。
B5/F5：正常任务内文件可读写；跨任务/路径逃逸、未登记脚本/不允许执行入口拒绝；取消/超时能结束当前执行；服务恢复标中断而非假继续。仅测试这些直接相关边界，不扩成泛安全审计。
B6/F6：相同requestKey不重复启动；真实阶段进度/等待状态；离开UI停止轮询不重放，错误可见。
B7/F7：任务/成果对话能选择模型并解释指定资料；不修改模板或触发重跑。普通会话工具和业务写权限保持。

实现者各自完成定向离线测试。前端仅所需类型检查与必要构建；不浏览器/截图、不真实服务/模型/业务，不重跑全站或未受影响套件。主代理集中核对一次；最多两轮原代理定点修复，同失败两次内部修正仍未解则报告停止。完成后分别报告源码、离线证据、视觉未验、真实模型未验、云端未部署。

## 6. 实现备注（后端所有者填写）

- 源码：`workflows.mjs`服务/路由，`workflow-store.mjs`任务/原件/版本与事件，`workflow-model.mjs`四个文件式工具及完整读取/同轮修正，`workflow-executor.mjs`固定Python执行。现有server鉴权、main停止取消及健康活动计数保持；独立workflow-identities复用TaskStore/RunStore，不混普通聊天。运行受理固定相应Skill版本和哈希，普通权限不扩展。
- 部署必需公共资源：`agent/resources/workflows/alexa-v1/`五个原分析文件加host.py，以及`agent/skill-sources/{alexa-question-top5,alexa-insight-report}/package/`。运行不依赖参考目录/scratch，不自动导入或发布正式Skill库。内置comparison.py的唯一流程适配为：冻结文字但缺严格双角色/范围条件时返回不可比原因，保留原题集，不把市场探索阻塞或伪称可比。
- `executionMode=restricted-trusted-python`。Python3.10+，可通过宿主runtime.workflowPython或YFN_WORKFLOW_PYTHON指定；默认Windows python、Linux python3。检测仅启动解释器查版本，不安装/下载；无Python时available=false。进程`-I -B`、无shell、无模型Key/业务环境；审计钩子限制输入/固定程序/标准库读取、仅out写入，禁止网络/子进程/链接；写入累计32MiB、日志64KiB、脚本60秒和显式取消。它是可信内置程序的应用级限制，不是恶意任意代码OS沙箱；Linux实际设施/运行未验。
- 默认任务文件配额128MiB，原JSON8MiB，上传请求12MiB；预览200000字符、下载完整。必需资料全文最多300000字符，受所选模型上下文减输出/方法预留的保守门禁限制；可选review按需读取。一页16000字符、累计读取1000000字符，分析文件单次写入/精确替换64000字符、总2MiB UTF8；题集200000字节。写入前检查容量，不截断、不改输入。
- 模型复用已选Settings/Pi与原RunBudget；select/report提供workflow_read/write/edit/run（§8），chat保留只读artifactId工具。原insight/matrices仍负责完整业务结构、出处和算术，原固定脚本产生MD/HTML/矩阵。未完成时保存宿主序列化的合法JSON为invalid（可能缺业务字段），不能声称正式报告。指定成果解释必读该文件，只解释且不重跑。
- 冻结采集文字只确认版本，不替代严格比较资格；用户可先市场-only或跳过select。模型不能冻结题集、修改原题或模板、调用外部采集。输入变更/选题完成影响报告时标stale，历史文件不覆盖。无浏览器、真实模型、正式运行配置或云端部署证据；本轮实际检查唯一见PROGRESS。

## 7. 体验与保留期增量（源码/离线完成；云端启用与诊断事实见PROGRESS）

- 共性选题的“本阶段成果”可展开/收起且初始收起；题集提供“复制Top5问题”，只复制origin=top5的当前collection_question（按界面顺序、一行一题，不含core/additional、来源和条件）。未保存编辑复制当前值，明确不是冻结；为空禁用，HTTP剪贴板失败给可操作提示，不谎报成功。
- 上传只保存并记录事件，不发模型请求。显式执行后展示本阶段内置流程说明、选定输入及补充指令→真实prepare→模型公开正文/文件读取/提交进度→validate→实际成果，手工解释沿同一时间线。
- 右侧显示层将同run连续status/progress折叠为执行过程，默认收起且保留全部事件；摘要显示最新真实消息/计数，展开状态按run和首sequence保持。输入/产物链接、公开回复、错误和终态不折叠，时序不变。列表默认跟随内容增长；上翻暂停，显式回到最新恢复，隐藏再打开保留跟随/暂停位置；只滚动自身列表，不滚整页。无新API/模型调用或虚构正文；这部分后续本地增量的部署边界见PROGRESS。
- 宿主启动清理到期附件及遗留脚本临时目录，在线每分钟清理；读取/使用时即时检查72小时门禁。运行使用的输入达到期限则停止该运行并清理临时副本，不延长附件期限或自动付费重放。停止服务期间无法定时执行，下一次启动补清。仅扫描工作流自己的workflows和workflow-jobs，普通聊天附件/正式Skill/其他模块不动；公开正文保留，不把上传或工具返回正文另存进事件。
- 已绑定题集到期后可由用户显式PATCH `questionSetArtifactId:null`解除绑定（非忙/非归档、校验revision）。历史元数据/事件/成果保留，下游报告标stale，记录解除事件；不读过期正文、不自动启动模型。报告页提供明确按钮和范围提示；随后仍需用户确认执行，仅按已有问答分析，不能因为解除题集而声称严格共同题可比。缺省不变，非null替换拒绝。
- 源码验收限定临时存储、假模型/可控时间、实际临时文件删除与真实Python链、前端定向组件/类型和临时鉴权HTTP接缝；后续用户另行授权的云端配套发布及已存失败产物诊断，事实只见PROGRESS与其发布/诊断链接。未做浏览器或新付费调用。跨端契约由主代理维护，前端仅Opus写；新DTO须前后端配套加载，源码、部署、真实模型质量分别验收。

## 8. 文件式执行适配（本地实现；实际验证与启用见PROGRESS）

沿用本地已验证方法：固定prepare → 模型按Skill完整分析、写decisions.json/analysis.json → 原固定统计/校验/渲染。取消旧的分章/分来源工作单、逐字段接收状态、引文编号注册及宿主合成语义证明；它们不是第二套兼容执行引擎。原业务方法、13章/全量审核/精确原文/矩阵口径不降低，普通聊天不扩权。

| 工具 | 接口与边界 |
|---|---|
| workflow_read | `{path,pointer?,offset?,count?}`；只读本轮目录别名和本轮分析文件。默认offset=0/count=16000，返回content/nextOffset/more/totalChars；可选RFC6901 pointer定位JSON节点（≤512字符/32层、0起始数组下标、禁原型路径），分页以该节点JSON文本为准，仍计总读额度但不计整文件覆盖。无绝对路径、跨任务或私有配置访问。 |
| workflow_write | `{path,data,mode?:'set'|'append'|'upsert'}`；data为有明确字段定义的原生对象，宿主序列化成唯一decisions.json/analysis.json。set替换给出的整个顶层字段；append追加完整条目。report显式upsert按source_id更新三类来源审核，按id更新sections/qa_catalog/issue_catalog：仅替换明确提交的完整条目，新身份追加，其他条目/顺序保持，重复身份拒绝；不合并嵌套语义，select不支持upsert。单次data紧凑编码≤64000字符，整稿≤2MiB。 |
| workflow_edit | `{path,data,index,deleteCount}`；data恰好一个数组字段，按0起始下标删除指定数量并插入原生条目；0表示插入。其他条目/字段保持，超范围/超容量原子拒绝。report的set/edit丢失已有三类来源审核或章节身份时，整次以workflowFileCoverageLoss拒绝并提示upsert；不清空后重建、不隐式合并或自动补语义。 |
| workflow_run | `{action:'check'|'finish'}`；check调用原固定脚本校验，不完成任务；finish经原校验通过后直接调用原固定生成脚本，实际返回非空成果清单才完成。不另调用复核模型或要求独立复核回执，不接受模型代码、命令或路径。 |

- **输入与写入隔离**：必需prepared及人类绑定题集一次全文供给，原question/answer字符串保持，不编号改写。review.md是同一资料阅读副本，可按需回查。只有一份分析文本可变，宿主不读取模型提供的磁盘路径；固定executor仍使用独立只读输入/输出目录、净化环境和取消清理。
- **文件修正**：`workflow-json.mjs`以同一明确字段schema供SDK声明和宿主严格类型检查；不传泛化空object、不默认填标签或吞未知字段。模型自行组织完整分析，宿主只做set/append/显式身份upsert/数组splice与JSON.stringify，并在落盘前保护已有来源及章节身份不丢失。每次落稿JSON可解析，字符串中的引号/反斜杠/换行逐值保全；同值写入不算进展。原Python负责结构、出处、矩阵与渲染，分析及内容检查按用户原Skill执行，宿主不派下一章/来源或另设质量审批标准。
- **可操作安全诊断**：原Python实际失败引用以验证器当前对象身份定位JSON路径，返回已知sourceId及prepared的sourcePointer供定点回查；列数错误定位具体行，组级覆盖不误指最后来源。SDK拒收的write/edit通过纯形状检查回给安全字段路径，绝不应用候选内容或回显原始参数；无安全位置时保持通用提示，不猜测错误。
- **按原方法完成**：模型依据绑定Skill完整分析并自行检查内容，原Python校验后直接生成九份正式文件：analysis/evidence/coverage、同源MD/HTML及四TSV。没有额外独立复核上下文、重复的来源索引/QA映射复核表或quality-review必需产物；原脚本失败仍返回具体错误，在同一分析文件修正。
- **历史保持**：先前运行已存的复核状态、用量和quality-review附件不迁移、不改写、不自动重跑；新运行不创建这些附加状态。脚本完成代表原方法执行并实际生成文件，不宣称独立产品实测或百分之百语义正确。
- **选题等价**：原decisions的clusters/exclusions即可完成基本Top5；未提供collection_questions/core_review时仅从实际Top5原题生成待人工确认草稿，不伪造核心方向判断或自动冻结。主动提供扩展采集题时仍验证原交接字段完整性。
- **运行保护**：脚本执行中/成功生成后禁止修改。相同文件状态重复相同失败检查在再次执行脚本前停止；实际修改后可继续，无固定8/3/2次数。自然结束但无成果时只提醒继续本文件任务，无文件进展则停止；length/鉴权/取消/期限耗尽不重开根。report保留既有2s/5s同一步typed-timeout恢复，不重放已完成写入；select/chat不新增恢复。
- **安全与持久化**：SDK原生参数校验失败在下一请求前转成固定原生对象接口提示，不保存/转发Received arguments原异常；相同坏参数与文件状态无进展时停止。失败稿是可能缺业务字段的合法JSON，不再保存模型手工拼接的破损JSON；既有历史原稿不改。草稿与产物沿用鉴权、配额、不可变版本、72h期限与过期不复活保护。已经生成成果后的最后文字回复失败不抹除真实文件，但取消/到期仍阻止发布。
- **验收分层**：结构/脚本/双协议接缝、一次真实模型内容质量、HTML视觉与云端加载分别记证据。旧B10–B25属于旧执行器历史，不作为新接口通过成绩或新云端已启用证明；当前结果只见PROGRESS。

## 9. 工作区Skill与运行版本

- 两步仍由用户分别明确执行，中间外部采集保持用户控制；已有问答可直接report，上传不调用模型。
- Skills原鉴权列表/编辑/保存/发布/启停/历史API保持。公共默认包可编辑但GET不写私有库；已有同ID包及未发布修改不覆盖。草稿不影响当前运行，显式发布/启用后才用于后续受理；已发布停用不自动回退。
- 受理时固定skillRef的id/version/source/hash及全部方法文本，正文/SOP/说明来自同一快照，排除scripts。并发编辑不得混入在途或幂等重试。方法仍access=none，无经营访问、协作者、指南或任意执行扩权。
- 两份方法包的runtime及文件格式说明须与四个工具一致，不保留互相矛盾的旧工具示例。默认源更新不自动覆盖私有发布版；未来云端交付需共同核对宿主与实际方法快照，不只上传一个代码模块。
- 解释对话仅附本任务最近两个非聊天阶段的安全状态/错误/最近修正说明及真实文件状态；明确老产物可附所属阶段。没有其他任务日志、原始工具参数、思考或执行权限。
