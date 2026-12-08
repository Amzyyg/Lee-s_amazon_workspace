# Alexa 两阶段 Skill 与工作流交付

## 当前范围

按用户授权新增工作流库、任务工作区，并迭代原有两个Alexa Skill；不是替换普通对话、Skills、知识、角色或设置。工作流此前已加载云端；当前文件式薄适配改动仅为本地源码与隔离试跑，不包含新的发布。准确运行、检查与未验项只见[Agent进度](PROGRESS.md)，完整API、容量与执行限制见[工作流契约](WORKFLOW-WORKSPACE-API.md)。历史真实运行不能作为当前新执行器的成绩。

## 使用链与实际资产

1. 从Agent新增“工作流库”入口创建`alexa-research v1`任务，上传questions JSON，选择已配置模型并确认执行。
2. 宿主固定prepare → [选题Skill](../../agent/skill-sources/alexa-question-top5/package/SKILL.md)完整读取与结构化归类 → 固定aggregate。生成全量selection.json、原语言/中文两份TXT、question-set.json草稿。用户编辑实际采集题并冻结新版本；原题及来源不改。
3. 用户使用外部工具采集，回到同一任务上传market回答，own可选。上传/等待不占运行进程，不自动采集。已有回答可跳过选题。
4. 固定prepare → [洞察Skill](../../agent/skill-sources/alexa-insight-report/package/SKILL.md)完整语义分析 → 固定校验/矩阵/渲染。同一analysis生成完整report.md、report.html、evidence.json、analysis.json、coverage.json与四TSV；市场-only、空数据和无可用答案保留诚实分支。
5. 页面显示实际阶段和结果，可停止、换输入或模型后显式重跑。原件/报告版本不覆盖；询问失败时，助手可解释本任务已存运行记录，不隐式改题集、重跑或启动采集。

**查看或修改 Skill（新版本）**：进入工作区「Skills → Skill 包」，加载列表，搜索 `Alexa`。打开“Alexa 共性问题与采集题集”或“Alexa 回答洞察与自身优化”，修改 `SKILL.md`、`sops/` 或 `references/`，点「保存草稿 → 检查并发布」；首次发布后打开「启用」。以后新执行使用你发布的版本。仅查看/存草稿不改变正在运行的任务。当前是否已上线，以[Agent进度](PROGRESS.md)为准。

| 源码资产 | 位置 / 责任 |
|---|---|
| 两个可维护方法包 | `agent/skill-sources/{alexa-question-top5,alexa-insight-report}/package/`；SKILL/SOP与structured-output为语义方法权威 |
| 固定内置程序 | `agent/resources/workflows/alexa-v1/`；question_stats.py、insight.py、matrices.py、comparison.py、report.css、host.py |
| 宿主编排与存储 | `agent/src/workflows.mjs`、`workflow-store.mjs`、`workflow-model.mjs`、`workflow-executor.mjs` |
| 前端 | `frontend/src/views/agent/AgentWorkflowView.vue`及`workflow/`；原导航只增入口 |
| 保留参考工具 | `参考/Alexa调研/`；仍可按原本地说明独立使用，工作流运行不依赖此目录 |

原计数、ASIN并集/分母、第五位并列、原文引用、复合问答逐主题状态、带理由质量纠正、十三维、全量审计和共同题/探索分层均保留。内置comparison的流程适配仅区分“已冻结采集文字”与“严格比较资格”：缺双角色样本/范围等则保留原题集并明确不可比，仍交探索报告，不改成假草稿或伪成功对照。

## 权限与部署边界

- 模型方法仍access=none、requiresExecution=false、包内scripts为空：不需要经营权限或执行包内代码。工作流的固定执行由宿主编排，普通对话不因此获得任意文件、Shell、SQL、网络或业务写权限；没有工作流工具时不能假称运行。
- 当前select/report源码仅提供workflow_read/write/edit/run四个文件工具：输入只读，模型提交具名原生data对象/数组，由宿主序列化唯一分析JSON；支持set、数组append和按index/deleteCount局部修改，不再手工拼接JSON字符串，也不要求章节/来源工作单或引文编号登记。M01/S01不是经营evidenceId。未完成或校验失败的文件保留invalid（JSON合法但业务可能不完整），不以写入/check成功冒充报告。只读解释对话不获得写入/运行权限。
- 受限可信内置Python不是恶意任意代码OS沙箱。实际净化环境、路径读写、网络/子进程、输出与时间限制，以及Python配置和模型资料容量，唯一见工作流契约第6节。单文件8MiB上传不代表任意大小都能进入任意模型。
- 部署需要配套前端、Agent源码、固定程序目录、两个方法包的package目录及Python3.10+；只发布两个文本包不能使旧宿主自动拥有工作流。私有配置不随公共资源上传。已有部署回执仅证明其当时版本；当前薄适配的源码、离线、真实内容、视觉与云端启用分别记录于进度，不混称完成。
- 开发源包review仍draft、checks未代填、trials为空。新宿主将两个默认方法直接显示在原Skill包列表，查看不写入；人类发布并启用后工作流固定使用该库版本，不静默覆盖现有版本。普通对话不自动获得执行工具。两包共享handoff/runtime；不互相协作调用模拟外部采集。

## 必要离线复核

项目根Windows PowerShell；只使用已有解释器，不安装依赖、不加载真实private：

```powershell
$env:YFN_WORKFLOW_PYTHON = (uv python find --no-python-downloads).Trim()
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:TEMP = $env:PI_SCRATCH_DIR
$env:TMP = $env:PI_SCRATCH_DIR
node --test .\agent\tests\workflows.test.mjs
node --test .\agent\tests\alexa-skill-packages.test.mjs
```

`workflows.test.mjs`用临时存储/假模型、真实Python与临时鉴权HTTP检查题单、原文保护、完整报告、市场-only/无答案、历史版本、解释对话、幂等、取消/恢复、容量和直接执行边界。另一个专项复用真实SkillPackageStore往返和普通asset-tools，检查方法包资源可读、共享说明一致、普通会话无扩权、draft不能bundle。按受影响项定向运行，不重复未变化的旧Python全套；这些不是模型语义或视觉验收。

## 后续正式使用

若用户授权部署，先核对当时服务器/运行版本、Python能力和实际公共文件白名单，按项目每步TXT规则发布，不重放旧发布步骤或覆盖private。若要同时发布两个正式Skill条目，再按[单包交付流程](SKILL-AUTHORING-DELIVERY.md)核对云端同ID草稿及版本。用户内容审阅、真实模型输出质量、视觉交互和正式运行分别验收，不能由离线通过或HTTP成功替代。
