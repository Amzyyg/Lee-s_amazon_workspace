# YFN 包适配：复用现有格式与工具

## 权威入口

- 格式：[Skill 中心接口](../../../SKILL-CENTRIC-API.md)。
- 源包、命令、人工审阅与云端状态：[制作交付契约](../../../SKILL-AUTHORING-DELIVERY.md)。
- 实际实现：[skill-workflow.mjs](../../../../../agent/scripts/skill-workflow.mjs)。

这里说明如何映射，不定义另一套 schema。若文档与当前工具不一致，先定位差异，不猜字段、不擅自修改宿主来迁就模板。

## 创建器与业务产物分开

本创建器是开发侧目录 Skill，可以包含 templates、examples、evals 和本地检查脚本；它不作为业务包上传。生成的业务源仍为：

```text
agent/skill-sources/<id>/
├─ BRIEF.md
├─ authoring.json
├─ review.json
└─ package/
   ├─ SKILL.md
   ├─ skill.json
   ├─ references/
   ├─ sops/
   ├─ diagrams/
   └─ scripts/
```

四个固定目录保留，包括空目录。创作模板、争议记录、评测输入和成绩不自动进入运行包；运行所需的适用条件与风险必须写在运行包中，不能只藏在包外审阅记录。

## 本地命令与写入

从实际项目根运行 Windows PowerShell，先确认目标目录不存在或是用户选定的既有源：

```powershell
node .\agent\scripts\skill-workflow.mjs init --source .\agent\skill-sources\my-skill --id my-skill --title '我的 Skill'
node .\agent\scripts\skill-workflow.mjs validate --source .\agent\skill-sources\my-skill
```

中间由助手用 Edit/Write 填内容，不使用 shell 拼接用户文本执行命令。init 生成的配置是起点，不是成熟业务方法。validate 复用临时宿主 save→publish→export→reimport；只在临时存储中发布，不是正式发布，也不验证经营质量。

- `BRIEF.md`：按[需求确认单](../templates/需求确认单.md)整理六维、关键分歧、已采纳选择与验收。简单任务不额外建第二份需求记录。
- `authoring.json`：保留 CLI 字段，明确唯一 methodAuthority；未完成方法确认时不要填虚假权威。
- `package/SKILL.md`：使用[七段模板](../templates/业务入口.md)，填真实方法，不添加机器 frontmatter。
- `package/skill.json`：沿用 CLI 字段。description/triggers 描述用途和匹配，access 描述所需权限但不能授予权限；collaborators/guides 无已核实依赖就留空；requiresExecution 不得用于掩盖真实执行需求。
- `review.json`：参考[草稿模板](../templates/review.json)，六项 checks 必须真实审阅后填写，cases 是定义，trials 是真实执行记录。未验保持空，不伪造评分或来源哈希。

当前 CLI 不接受参考 DSH 稿里的 `reviewedSourceHash`，也没有 `skill_authoring_studio` 面板契约；不要复制这些字段或虚构工具。审阅时在 BRIEF 记录所查看文件与本次 validate 返回的 filesHash（它只覆盖运行文件），内容变化后重新核对受影响审阅项。检查器不会代替人工确认或自动证明审批。

## 权限与数据

本创建器能在本次授权下写本地开发文件，不表示经营 Agent 能写文件系统、运行包内脚本、执行任意 SQL、采集或更改业务。业务执行目标无法在只读宿主完成时，提供调查与人工建议替代，不设计“用户确认就解锁写入”的路径。

参考包和源包不放秘密或原始业务实数；只用合成/脱敏案例。需要私有证据时限用户指定范围，保留在项目 private，不扫描、搬迁或附进公共交付包。

## 何时生成候选

内容已完成、必要人工审阅明确针对当前内容、已知限制如实记录时，才使用原流程的 bundle。没有审阅时可以交付本地草稿，不把制作授权代填为 approved。云端交付按[交付衔接](交付衔接.md)，不在这里另写远程命令链。
