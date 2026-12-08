# Top100 2026-11-06 只读诊断

## 结论

卖家精灵 `sellersprite:product_research` 在 2026-11-06 09:00–09:02（Asia/Shanghai）对暴风机 DE/ES/FR/IT/UK 五个范围全部返回业务错误：

```json
{"code":"ERROR_SERVER_INTERNAL","message":"服务器内部错误","data":null}
```

外层 HTTP 200、JSON-RPC `result.isError=false` 不代表业务成功。当前 `collectors/top100.py` 的 `extract_payload` 能解析这段 JSON，随后 `page_meta` → `_error_envelope` 将非成功业务 code 映射为 `RESPONSE_CONTRACT_UNEXPECTED`。本次是上游内部错误被归为笼统契约错误，未发现需要变更商品字段适配的证据。

## 新鲜证据

- 查询观察时间：2026-11-06 15:01:13、15:02:20 +08。
- 两次数据库事务均明确 `BEGIN READ ONLY`，回执 `transaction_read_only=on`；15 秒 statement_timeout、3 秒 lock_timeout，结束 ROLLBACK。
- 第一步：查询业务日 >=2026-10-29、上限100条，实际38条运行；本项目五个当前配置均启用，自创建后 updated_at 未变。
- 昨天 2026-11-05 五站 `completed` 且完整快照仍存在：DE 200、ES 185、FR 215、IT 188、UK 170 条商品。Top100 采用小类排名窗口并保留子体，商品条数不要求恰好100。
- 今天五个定时运行 09:00:02 建立，各只有一次第一页调用；响应ID依次79(DE)、80(ES)、81(FR)、82(IT)、83(UK)。耗时30.282297–30.624763秒，HTTP均200，数据库payload文本均188字节，上述错误内容一致。
- 五条失败原始响应已存，逐商品raw行均0，快照均无；无法靠重新解析这些错误响应恢复今日榜单。
- 对比昨日同配置第一页：requested_arguments、provider/interface、类目节点/路径均相同；用量账本关联的凭据记录相同（只比较ID相等，不读取或证明凭据字节未变）。
- 五次原调用账本均 outcome=failed、quantity=NULL、charge_state=unknown。不能声称原调用没有计费。
- 远端当前脚本与本地逐字节SHA256一致，也与10月29日已发布记录一致：
  - top100.py `9d7ccb7ef31dad07cbf28300f0a617e4698a59959a51778186cb8a21f56d5b5b`
  - yfn_top100.py `2f9dbd4ca79a5c99fd41d45c9749ce1b5768264bf0eea71b24d4e8d6c35bc6bc`
- 本地使用Node assert交叉核对两份回执：5站昨日成功/今日失败、上游错误码/data null、参数相等、raw=0、账本unknown、两个脚本哈希全部通过。

## 文件

- `01-readonly-history.txt`：第一步远端只读命令，执行exit0。
- `02-readonly-response.txt`：五条失败响应与昨日首页对照、脚本哈希，执行exit0。仅输出脱敏错误和成功结构摘要，不导出商品正文或凭据。
- `tmp/top100-diagnosis-20261106/01-history.json`：运行历史回执。
- `tmp/top100-diagnosis-20261106/02-response.json`：脱敏响应与对照回执。

## 边界及建议

本轮用户仅授权只读诊断。未发布、改代码、改数据库行、改排程、重启、调用浏览器或子代理；未新调用供应商，未触发采集。本地仅新增诊断命令、回执和本说明。

已确定失败原因，不等于采集恢复。未验证上游现在是否恢复，也不能仅凭约30秒耗时断定上游内部一定发生超时。可先查看2026-11-05历史快照。若需今日数据，应在用户明确批准可能计费的采集后，通过原青龙链做有界重试；不要直接补造快照或把昨日标成今日。可另行授权本地窄修错误分类/提示，让此已知上游错误显示“卖家精灵服务内部错误”，保留失败、不发布、不换Key/供应商、不自动重试及费用unknown语义；此改动尚未实施。

## 后续：用户授权今日单次重采，五站成功（15:16 +08）

用户明确要求“重新采集一次，采集今天的”。沿用服务器loopback API `POST /api/operations/top100/refresh` → 青龙手动任务119，逐站提交DE→ES→FR→IT→UK；每站恰一次POST，没有直接调用供应商、换Key、改配置或自动重试。先DE成功再继续其他站点；本地intent文件拒绝同回执重复执行，数据库守卫检查当日手动请求/快照及所有Top100开放请求，提交结果未知时只允许核对、不盲重试。

|站点|完整商品数|页数/调用数|北京时间发布时间|
|---|---:|---:|---|
|DE|208|3|2026-11-06 15:11:42|
|ES|179|2|2026-11-06 15:14:13|
|FR|207|3|2026-11-06 15:14:37|
|IT|186|2|2026-11-06 15:15:03|
|UK|181|2|2026-11-06 15:15:43|

五个新运行均completed、error_code=NULL、completeness=complete，core实际明细数等于product_count，12页原始行和账本均成功。DE直接核对三页business code均OK；其他站点按运行终态、原始行数、快照与账本验收。五次运行合计12次供应商调用，quantity合计12 request、charge_state全部estimated，并非供应商最终账单。

最终15:16:50 +08只读快照API返回五份2026-11-06快照，ID和商品数与本次回执逐一匹配；数据库开放Top100请求0、今日手动运行5、早上失败定时运行仍5、昨日快照仍5。早上上游错误在本次五站采集中均未复现；不保证未来无复发。

新增命令03–07逐步提供并执行，所有执行exit0。脱敏回执 `tmp/top100-diagnosis-20261106/03-recollect-preflight.json`、`04-recollect-DE.json`、`05-verify-DE.json`、`06-recollect-ES.json`、`07-recollect-FR.json`、`08-recollect-IT.json`、`09-recollect-UK.json`、`10-final-verification.json`。DE API受理DTO筛选的taskId/instanceId为null，数据库task_id=119、instance_id=null；未据此声称调度实例绑定验收，成功依据为精确run/request原始响应、采集器终态与完整快照。

本次只触发授权的业务采集及只读核验，没有部署、重启、修改业务源码/凭据/任务排程；未用浏览器。上文“未验证恢复、未采集”仅为前一只读诊断阶段的历史边界，当前已被本节真实重采结果取代。错误分类提示尚未修改。
