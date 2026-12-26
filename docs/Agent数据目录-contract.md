# Agent 数据目录契约

源码：`agent/catalog.mjs`、`agent/catalog-batch2a.mjs`、`agent/catalog-queries.mjs`，旧 11 项查询执行仍在 `agent/queries.mjs`。只读，只在智能体服务内部使用，目前没有接口路由和页面调用。

## 接口
- `listDatasets()`：返回全部数据集说明。每项含 `id`、`version`、`title`、`description`、`inputSchema`、`grain`、`time`、`paging`、`freshness`、`fields`、`notAdditive`、`gaps`，不含接口地址、Cookie 和密钥。
- `readDataset({ id, version, params }, { cookie, localKey, signal, fetchImpl })`：返回 `{ dataset, params, fetchedAt, data }`。`data` 就是 `callTool` 的原结果，含 `truncated`、`missingEvidence`。
- `combine({ result, field, operation, where })`：返回 `{ value, unit, currency, missing }`。`result` 必须是一次完整的 `readDataset` 结果，`operation` 只有 `sum`，`where` 只能按 `currency`、`unit` 精确筛选。

## 数据集（共 24 项）
- **版本 1（旧 11 项，行为不变）**：`shops`、`overview`、`sales`、`diagnostics`、`asin_diagnostics`、`ads`、`domestic_inventory`、`fba_current`、`inventory_evidence`、`inventory_reconciliation`、`fba_transit`。参数、31 天限制、每页条数和返回字段与原查询一致。
- **第 2A 批新增（13 项，复用现有页面后端接口）**：
  - 销售与出单：`sales` v2（366 天、`salesAnalysis`/`productAnalyzeMultiIndex`、每页 1–200）、`order_time` v1（4/8/12 周或按月/年，合并与分站分布）。
  - 广告：`ads_campaigns` v1（活动列表，366 天、每页 1–200）、`ads_campaign_detail` v1（单活动概览与趋势，或 `products`/`keywords` 1–200、`adGroups`/`targets`/`searchTerms`/`placements` 25/50/100 子集；主路由拒绝分页参数）。
  - 库存与时效：`fba_transit` v2（每页 25/50/100）、`domestic_inventory_skus` v1（国内按 SKU 分组，每页 25/50/100/200）、`fba_daily_ledger` v1 与 `fba_movements` v1（366 天且截至上海昨日，每页 25/50/100/200）、`inventory_aging` v1（库龄）。
  - 促销与售后：`promotion_calendar` v1（按月或默认昨日至未来 28 天，每页 25/50/100）、`after_sales_returns` v1、`after_sales_reviews` v1（可选日期窗最多 366 天，每页 25/50/100）、`after_sales_buyer_voice` v1（当前快照，拒绝日期范围）。
- 安全与截断：新增条目沿用登录 Cookie / 本地密钥校验、2 MB 上游字节上限与密钥/链接/控制字符脱敏；单次输出上限放宽至 512 KB；`total`/`totalGroups > rows.length`、翻页或字段/列表被裁剪均置 `truncated: true`。

## 字段编号
相对 `data` 的路径，`.` 进入对象，`[]` 表示集合中的一行，如 `rows[].metrics.sales.value`。每个数字字段写明含义、单位（`count`、`money`、`ratio`、`days`、`rating`、`by-row unit`）和 `summable`。

## 合计规则（程序强制）
- 可相加：`overview`、`sales` v1/v2、`ads` 的数量与金额；`order_time` 互斥列表（`byHour`、`byWeekday`、分站 `total`/`missingHour`）；`ads_campaigns` 与 `ads_campaign_detail` 的币种汇总 `totals[]` 数量与金额。
- 拒绝相加：比率、均价、日预算、评分、库龄与库存余额、预留、计划/采购/对账数量、重叠时间窗、以及缺少 `sourceAccount`/单位/互斥证明的明细行（含 `ads_campaigns` 活动行、`fba_daily_ledger`、`fba_movements`、`promotion_calendar`、`after_sales_*`）。
- 不同币种、单位或来源账号不能混加；缺币种/单位/来源账号（`sales` v2 报 `MISSING_SOURCE`）、没有选中行、结果被截断都拒绝。
- 选中行里有缺失值时，`value` 为 null，`missing` 给出个数，不当 0。
- 小数按十进制精确相加。不支持跨页、跨查询合计，大范围汇总由后端做。
- `combine` 不看日期覆盖是否完整，调用方要同时检查 `data.missingEvidence` 和 `data.coverage`。

错误码：`UNKNOWN_DATASET`、`UNKNOWN_VERSION`、`INVALID_PARAMS`、`INVALID_RESULT`、`TRUNCATED_RESULT`、`UNKNOWN_OPERATION`、`UNKNOWN_FIELD`、`NON_SUMMABLE_FIELD`、`INVALID_WHERE`、`NO_SELECTED_ROWS`、`MISSING_CURRENCY`、`MISSING_UNIT`、`MISSING_SOURCE`、`MIXED_CURRENCIES`、`MIXED_UNITS`、`MIXED_SOURCES`、`INVALID_DECIMAL`。前三个在发出请求前就会报。

## 未核实与已知缺口
- `shops` 的发布时间来源；`overview` 缺站点标识时的站点覆盖；`diagnostics` `risks[]` 与 `fba_transit` `transitDays` 暂禁加。
- `ads_campaigns` 响应行缺少 `sourceAccount`，活动行暂禁加。
- `order_time` 排除大促沿用写死的 2025–2026 欧洲日期；`promotion_calendar` 046/047 因库里无非空样本未映射名称/日期/折扣；0055 每日留存三张视图暂无后端接口（留第 2B 批）。
- 第 2A 批 13 个新条目均已通过离线契约测试，尚未用真实数据库/运行中后端做在线对账。

## 检查
在 `agent/` 运行 `npm test`。数据集说明缺项，或测试样例里出现未登记的数字字段，检查会失败。
