# Agent 数据目录契约

`agent/catalog.mjs` 负责只读目录与合计，`agent/catalog-batch2a.mjs`、`agent/catalog-batch2b.mjs` 和 `agent/catalog-queries.mjs` 负责新增数据集。旧 11 项仍走 `agent/queries.mjs`。经营台「数据来源」通过功能包接口显示 27 个目录版本及可选字段。功能包按经校验的声明取数，「内部数据查询」按登记的表单能力取数，两条路径共用服务端 `readDataset()` 和现有业务后端。详见[功能包契约](Agent功能包-contract.md)和[经营台契约](Agent经营台-contract.md#内部数据查询)。

内部查询表单首批开放 `sales@2`、`inventory_aging@1`、`order_time@1`。销售按选定报表、上海业务日、站点等条件查询，行上显示来源账号及原币。库存库龄按账号和区域查现状快照。出单时间按国家或地区与 4、8、12 周查询，按站点当地小时展示并单列小时未知记录。独立积加能力和组合查询沿用各自范围，积加能力由经营台单独管理。

## 接口
- `listDatasets()`：返回全部数据集说明。每项含 `id`、`version`、`title`、`description`、`inputSchema`、`grain`、`time`、`paging`、`freshness`、`fields`、`notAdditive`、`gaps`，不含接口地址、Cookie 和密钥。
- `readDataset({ id, version, params }, { cookie, localKey, signal, fetchImpl })`：返回 `{ dataset, params, fetchedAt, data }`。`data` 为旧条目的 `callTool` 结果或新版目录查询的投影，均含 `truncated`、`missingEvidence`。
- `combine({ result, field, operation, where })`：返回 `{ value, unit, currency, missing }`。`result` 必须是一次完整的 `readDataset` 结果，`operation` 只有 `sum`，`where` 只能按 `currency`、`unit` 精确筛选。

## 数据集（共 27 项）
- **版本 1（旧 11 项，行为不变）**：`shops`、`overview`、`sales`、`diagnostics`、`asin_diagnostics`、`ads`、`domestic_inventory`、`fba_current`、`inventory_evidence`、`inventory_reconciliation`、`fba_transit`。参数、31 天限制、每页条数和返回字段与原查询一致。
- **第 2A 批新增（13 项，复用现有页面后端接口）**：
  - 销售与出单：`sales` v2（366 天、`salesAnalysis`/`productAnalyzeMultiIndex`、每页 1–200）、`order_time` v1（4/8/12 周或按月/年，合并与分站分布）。
  - 广告：`ads_campaigns` v1（活动列表，366 天、每页 1–200）、`ads_campaign_detail` v1（单活动概览与趋势，或 `products`/`keywords` 1–200、`adGroups`/`targets`/`searchTerms`/`placements` 25/50/100 子集；主路由拒绝分页参数）。
  - 库存与时效：`fba_transit` v2（每页 25/50/100）、`domestic_inventory_skus` v1（国内按 SKU 分组，每页 25/50/100/200）、`fba_daily_ledger` v1 与 `fba_movements` v1（366 天且截至上海昨日，每页 25/50/100/200）、`inventory_aging` v1（库龄）。
  - 促销与售后：`promotion_calendar` v1（按月或默认昨日至未来 28 天，每页 25/50/100）、`after_sales_returns` v1、`after_sales_reviews` v1（可选日期窗最多 366 天，每页 25/50/100）、`after_sales_buyer_voice` v1（当前快照，拒绝日期范围）。
- 安全与截断：新增条目沿用登录 Cookie / 本地密钥校验、2 MB 上游字节上限与密钥/链接/控制字符脱敏；单次输出上限放宽至 512 KB；`total`/`totalGroups > rows.length`、翻页或字段/列表被裁剪均置 `truncated: true`。

- **第 2B 批新增（3 项）**。国内库存 `domestic_inventory_daily`、FBA 库龄 `fba_inventory_age_daily`、买家之声 `buyer_voice_daily` 均为 v1。先按账号查范围，再按单个范围查最多 31 个上海日。详见[历史接口与覆盖](每日留存-contract.md)。保留日期、账号与范围，区分成功空批次、未留存、无法归类和商品未命中。

## 同条件核对页面数字

| 板块 | 统计口径 |
|---|---|
| 销售 | 选定 `salesAnalysis`（ASIN 维度）或 `productAnalyzeMultiIndex`（来源维度）。同账号、市场、商品、负责人和币种比较。按币种的总计覆盖筛选全量，缺失不能按 0 处理 |
| 出单时间 | 按站点本地时间，取消单和虚假订单排除。订单数和件数分别核对。小时缺失的订单计入总数和 `missingHour`，不进小时或星期分布 |
| 广告 | 活动列表的 `rows[].sourceAccount` 标明每行来源。活动详情主请求的 `aggregationScope` 返回 `marketId`、`campaignId` 和 `allMatchingSourceAccounts=true`，汇总所有匹配账号。详情不代表列表所选账号的单独数据，期内无事实时概览可为空 |
| 库存 | 国内现状按账号和 SKU 分组。FBA 每日台账按台账日，变动按事件核对。当前库龄用可用加预留作在售量分母。每日留存按发布时间，不能替代台账或事件 |
| FBA 运输 | 以签收日期选货件，确认发货至接收按自然日计算。30 天和 60 天样本会重叠。明细含被排除的货件，均值只用有效货件，每票等权 |
| 促销 | `totalGroups` 是账号、市场、ASIN 分组数，`activityCount` 是去重活动数。缺日期的活动可能仍展示，不能据此认定活动落在所选月 |
| 售后 | 退货按退货日，评论按评论日。买家之声现状不收日期，历史快照日与来源更新日分开，来源订单统计窗口未证实 |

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
- 广告活动行仅标识来源，仍禁止跨行求和。详情主请求按市场和活动编号汇总，未按来源账号拆分。
- `order_time` 仅能排除现有 2025–2026 欧洲大促日。`promotion_calendar` 的 046/047 尚无可靠的名称、日期和折扣映射。目录保留原有日期上限，部分页面允许更长的日期范围。
- 0055 的 3 个历史入口只做了离线测试。发布核验另按[留存契约](每日留存-contract.md)进行。

## 第 2A 批只读抽样

使用[登记命令](DEVELOPMENT.md)在本机直接执行页面后端处理函数。按同一组参数调用 `readDataset`，核对它准备发送的请求，再将页面后端原始结果交给它，逐项比对关键字段。这样可排除两次查询之间的数据变化。检查范围包括参数和返回值转换，未覆盖浏览器、HTTP 登录和来源数据本身的准确性。

- 销售、广告、FBA 台账、变动和退货固定查 2026-12-23 至 12-24。评论查 11-27 至 12-24 这 28 天。能分页的取第 1 页、每页 25 行，销售选 `salesAnalysis`，金额用原币。广告详情从活动列表选一条，只查概览。
- 出单时间用最近 4 周，运输时效以 12-24 为结束日查 30 天，促销查 12 月，国内库存、库龄和买家之声查当前快照。
- `MATCH` 仅代表有样本且指定检查一致，`pageLimited` 表示当次只核到一页。`EMPTY` 没有可核对的样本，缺少证据或被截断时不能据此推断全量一致。

### 2026-12-26 真实只读核对

下表按数据集列出最终一次抽样。分页项只比对返回的这一页和后端给出的总数。“字段值”是脚本成功逐一比对的非空值个数，包含标识、指标和元数据，不等于样本行数。

| 数据集 | 样本 | 仅第一页 | 字段值 | 结果 |
|---|---:|:---:|---:|---|
| 销售 | 25 行 | 是 | 1425 | 一致 |
| 出单时间 | 4947 单 | 否 | 4199 | 一致 |
| 广告活动 | 25 行 | 是 | 1625 | 一致 |
| 活动详情 | 1 个活动 | 否 | 71 | 一致 |
| 运输时效 | 8 票 | 否 | 132 | 一致 |
| 国内库存 | 25 组 | 是 | 1875 | 数值一致，2 组缺单位 |
| FBA 台账 | 25 行 | 是 | 806 | 一致 |
| FBA 变动 | 25 行 | 是 | 615 | 一致 |
| 当前库龄 | 1004 条来源行 | 否 | 148 | 一致 |
| 促销日历 | 5 组 | 否 | 257 | 一致 |
| 退货 | 14 行 | 否 | 377 | 一致 |
| 评论 | 25 条 | 是 | 657 | 指标一致，裁剪 2 处文本 |
| 买家之声 | 25 行 | 是 | 833 | 指标一致，裁剪 1 处文本 |

首次两天内没有评论样本，扩大到 28 天后取得样本。买家之声和评论的描述文字按目录上限截到 200 字符，数字和标识一致。脚本将这类结果单列为 `METRICS_MATCH_TEXT_CLIPPED`，退出码为 1，不能按全文一致处理。

国内库存共 25 组、26 条仓库明细，核对了 286 个已报数量值。2 组缺单位，0 组混用单位。253 个单位一致的合计用十进制逐项复算一致，另 22 个合计在页面后端和目录中均为空。脚本将此标记为 `SOURCE_UNIT_GAP`，退出码为 1。不得为缺失的单位指定默认值。

国内库存的旧 `groupKey` 含有控制字符，传入目录时被安全过滤清空。改为根据来源账号和 SKU 生成稳定的不透明编号，保留 `sku:` 前缀。客户端只按完整编号匹配，同一批读取使用同一格式。

## 检查
在 `agent/` 运行 `npm test`。数据集说明缺项，或测试样例里出现未登记的数字字段，检查会失败。后端离线检查组为 `daily-snapshot-history` 和 `domestic-inventory`。实数核对脚本的 `--self-test` 使用模拟响应，不能替代真实查库。
