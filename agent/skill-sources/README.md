# 业务 Skill 的本地制作源

这里保存开发协作对话定稿后的业务 Skill 源包；本地开发、云端正式运行。不自动扫描/导入本目录，不与云端 private 整库同步。

操作与参数的唯一说明：[对话制作与云端单包交付](../../docs/agent/SKILL-AUTHORING-DELIVERY.md)。当前工具及验证状态只见 [Agent进度](../../docs/agent/PROGRESS.md)。

每个 `<id>/` 包含 `BRIEF.md`、`authoring.json`、`review.json` 与 `package/`。只交付 `package/` 内容；固定四目录和七段入口由 `skill-workflow.mjs init` 生成。创作、人工审阅、实际模型试用分别记录；未跑不填通过。源内不放秘密或原始业务实数，敏感资料留本项目 private。

不要直接复制 `agent/resources/skills/` 旧样板当作 schema2 包。已有云端包先取回最新草稿到独立副本，再与本地和旧交付基线比较，不覆盖用户改动。开发助手工作流 Skill 位于 `docs/agent/skills/`，不是这里的业务包。

## Alexa 配套包（本地草稿，未发布）

- [共性问题与采集题集](alexa-question-top5/package/SKILL.md)：推荐问题→原题Top5→可选采集题集。
- [回答洞察与自身优化](alexa-insight-report/package/SKILL.md)：外部采集后的问答→完整分析及共同题/探索分层。
- 两包无需业务权限、脚本执行或互相协作调用；中间采集由用户外部完成。创作记录/用例在各包外层，内容批准与真实模型试用尚未完成。完整边界与后续云端步骤见[交付说明](../../docs/agent/ALEXA-SKILLS-DELIVERY.md)。

## 单站点单ASIN昨日销量（独立本地草稿）

- [Skill入口](asin-yesterday-sales/package/SKILL.md)：v0.2以[八模块SOP](asin-yesterday-sales/package/sops/method.md)调查涨跌与持平，先完成重点投放/搜索词等下钻再交经营报告；只读已存数据、不涉后台。原树保留，新增方法与[HTML合成样稿](asin-yesterday-sales/HTML-TEMPLATE.html)未经过真实模型或经营试用。
- [创作说明](asin-yesterday-sales/BRIEF.md)与[本地校验回执](asin-yesterday-sales/VALIDATION.json)；没有运行、正式导入、发布或启用，不替换既有`asin-yesterday-internal`。动态状态只见[Agent进度](../../docs/agent/PROGRESS.md)。
