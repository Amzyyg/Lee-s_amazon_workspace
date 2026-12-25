# 运营 VOC 分析契约（自家单 ASIN）

给一个自家 ASIN 或 SKU 加站点，逐条分析库里的评论和退货留言，告诉运营先改什么。方案见[第一版方案](../讨论组/归档/2026-12/运营Agent-VOC分析-20261223/第一版方案.md)，报告样式以同目录样本报告为准。

## 组成
| 部分 | 文件 | 说明 |
|---|---|---|
| 两张表 | `database/migrations/0054_voc_analysis.sql` | `ops.voc_tag` 标签库（全产品共用）、`ops.voc_text_analysis` 逐条结果。只授权 `yfn_ops_app` |
| 取数与口径 | `backend/Modules/VocSourceQueries.cs` | 查产品、读正文并打码、按站点统计、退货率 |
| 标签与结果 | `backend/Infrastructure/VocAnalysisStore.cs` | 加锁查重入库，结果按编号存标签 |
| 报告 | `backend/Modules/VocReport.cs` | 九块内容的全部条数和排序，纯计算 |
| 接口 | `backend/Modules/VocEndpoints.cs`、`VocContracts.cs` | `POST /api/operations/voc/{preview,texts,tags,analyses,report}` |
| 打标与建议 | `agent/voc/label.mjs` | 发给模型的字段、输出校验、原句核对 |
| 会话 | `agent/voc/handler.mjs`、`sessions.mjs` | 由 `agent/server.mjs` 接入，与选品共用登录、来源检查、同时运行上限和断线重连 |
| 页面 | `frontend/src/views/agent/console/VocPane.vue` | `/agent/voc-analysis` 跳转到 `/agent/console/voc`，复用 `voc/` 会话与完整报告 |

## 启用条件（正式环境 2026-12-24 已满足，见[上线记录](release/voc-agent-20261224/RESULT.md)）
1. 执行一次 0054 迁移（正式库 2026-12-24 已执行，不要重放）。没有这两张表时，后端返回 503 `vocStorageUnavailable`。
2. 经营 Agent 服务配置加 `vocDirectory`（持久目录，服务账号可写）。没有该项时返回 503 `vocUnavailable`，其他 Agent 不受影响。
3. 至少一个可用模型。模型选择、`confirm` 的可选 `run` 和报告下载见[经营台契约](Agent经营台-contract.md)。

## Agent 接口
前缀 `/api/agent/v2/voc/sessions`：`GET|POST /`、`GET /:id`、`POST /:id/edit {revision,input,market,from?,to?}`、`/confirm {revision,useExistingOnly?}`、`/stop`、`GET /:id/events?cursor=n`。

- 状态：`clarifying` 需选变体或没找到、`draft` 待确认、`running`、`reported`、`blocked` 没有可用文字、`stopped`、`interrupted` 重启中断、`failed`。
- 改条件升 `revision` 并作废之前的确认。停止、中断或失败后再确认，只跑还没分析的留言。已出报告但有留言没分析成，或建议没生成时，同一版再确认也会接着跑。
- 部分报告：`canReportPartial` 为真时，`/confirm` 带 `useExistingOnly: true` 只用已分析的留言出报告，不再打标，只调用一次模型写建议。数不清条数时返回 409 `partialUnavailable`。
- `partial {analyzed, remaining, adviceAnalyzed}`：前两项随报告数据更新，`adviceAnalyzed` 是写建议时的条数，两者不同会注明。页面和导出开头都写“部分报告：已分析 X 条，未分析 Y 条，结论可能不全。”再次确认不带该参数，会接着分析剩余留言。
- 会话文件保存范围、状态、本次模型选择和改进建议，不存留言正文，建议里可能引用打码后的原话。报告每次打开或导出都重新生成，标签改名、合并后历史报告跟着变。

## 口径
- 正文先解码再打码：邮箱、网址、订单号、电话。买家写在正文里的姓名认不出来。
- 发给模型：打码正文、星级或原因码、日期、站点、产品标题、标签库。不发订单号、买家与公司人员、销量、利润和任何统计数字。
- 所选站点和泛欧（同 ASIN 同 SKU 的欧洲各站，含所选站点）各算一套，不混。变体不合并。
- 条数按留言去重。标"待核"的提及不计数，但在逐条明细里能看到。
- 先修什么的排序：评论和退货留言都出现的在前，再按退货留言数、评论数。
- 退货率 = 已满 60 天的订单在 60 天内的退货件数 ÷ 同批未取消订单的下单件数。匹配率低于 98% 或下单不足 100 件时不显示。文字不足 30 条不报百分比。
- 亚马逊买家体验是亚马逊自己的快照，不和我们的条数混算。

## 标签规则
- 四类：部位、问题、卖点、问题主题，同一个库，同一套查重。问题带 8 个固定大类之一。
- 先按名称和同义说法查，有就用。没有的在加锁后再比一次，模型认为同义的并进旧标签，确实没有才新建。
- "部位 + 问题"第一次归到哪个主题，以后固定沿用。
- 编号不对或类别不对，整批不写。

## 检查
- `agent/`：`npm test`
- 样本对账：检查项目加 `--only voc-report`，期望值取自样本报告，不含留言原文。
- 真实数据只读核对：`tools/voc/voc_coverage.py` 加 `--api-sql`，直接跑后端里的同一份查询。
