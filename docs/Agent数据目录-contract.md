# Agent 数据目录契约

源码：`agent/catalog.mjs`，查询执行在 `agent/queries.mjs`。只读，只在智能体服务内部使用，目前没有接口路由和页面调用。

## 接口
- `listDatasets()`：返回全部数据集说明。每项含 `id`、`version`、`title`、`description`、`inputSchema`、`grain`、`time`、`paging`、`freshness`、`fields`、`notAdditive`、`gaps`，不含接口地址、Cookie 和密钥。
- `readDataset({ id, version, params }, { cookie, localKey, signal, fetchImpl })`：返回 `{ dataset, params, fetchedAt, data }`。`data` 就是 `callTool` 的原结果，含 `truncated`、`missingEvidence`。
- `combine({ result, field, operation, where })`：返回 `{ value, unit, currency, missing }`。`result` 必须是一次完整的 `readDataset` 结果，`operation` 只有 `sum`，`where` 只能按 `currency`、`unit` 精确筛选。

## 数据集（均为版本 1）
`shops`、`overview`、`sales`、`diagnostics`、`asin_diagnostics`、`ads`、`domestic_inventory`、`fba_current`、`inventory_evidence`、`inventory_reconciliation`、`fba_transit`。参数、31 天限制、每页条数和返回字段与原查询一致。以后放宽范围要另立版本或条目，不改版本 1。

## 字段编号
相对 `data` 的路径，`.` 进入对象，`[]` 表示集合中的一行，如 `rows[].metrics.sales.value`。每个数字字段写明含义、单位（`count`、`money`、`ratio`、`days`、`by-row unit`）和 `summable`。

## 合计规则（程序强制）
- 目前只有 `overview`、`sales`、`ads` 的数量和金额可以相加。比率、均价、日预算、库存余额与预留、计划 / 采购数量、对账数量和重叠时间窗都拒绝。
- 不同币种、单位或来源账号不能混加；缺币种、没有选中行、结果被截断都拒绝。
- 选中行里有缺失值时，`value` 为 null，`missing` 给出个数，不当 0。
- 小数按十进制精确相加。不支持跨页、跨查询合计，大范围汇总由后端做。
- `combine` 不看日期覆盖是否完整，调用方要同时检查 `data.missingEvidence` 和 `data.coverage`。

错误码：`UNKNOWN_DATASET`、`UNKNOWN_VERSION`、`INVALID_PARAMS`、`INVALID_RESULT`、`TRUNCATED_RESULT`、`UNKNOWN_OPERATION`、`UNKNOWN_FIELD`、`NON_SUMMABLE_FIELD`、`INVALID_WHERE`、`NO_SELECTED_ROWS`、`MISSING_CURRENCY`、`MISSING_UNIT`、`MIXED_CURRENCIES`、`MIXED_UNITS`、`MIXED_SOURCES`、`INVALID_DECIMAL`。前三个在发出请求前就会报。

## 未核实
- `shops` 的发布时间来源。
- `overview` 在覆盖记录缺站点标识时的站点覆盖。
- `diagnostics` 中 `risks[]` 的 7 天指标能否相加，暂不允许。
- `fba_transit` 收货日期的时区，以及 `transitDays` 能否相加，暂不允许。

## 检查
在 `agent/` 运行 `npm test`。数据集说明缺项，或测试样例里出现未登记的数字字段，检查会失败。
