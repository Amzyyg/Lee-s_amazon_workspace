# 数据源地图：分析步骤 → 入口 → 字段 → 数据表

## 0. 使用方式与证据等级

本地图按2026-11-26本地源码核对，供本Skill选择**已授权的固定只读操作**。它不是SQL执行授权、连接配置或当前数据库已有数据的证明。实际部署版本/字段有差异时以真实目录与响应为准，报告差异，不猜字段、不换到后台。

运行访问链：`workbench_catalog`查看当前操作schema → `workbench_query(operation, parametersJson)` → 当前工作台业务API → 宿主已配置的PostgreSQL报表数据。宿主负责连接；包中不保存地址、库名、口令或连接串，不直接连接数据库。下面的core/raw只解释血缘，不能据此调用采集器或读取任意原始页面。

本文的返回路径从工具证据的 `data` 根开始，例如 `rows[].metrics.units.value`；不要把原始HTTP结构与Agent筛选后的结构混为一谈。JSON数字常为十进制字符串，按十进制解释；null、缺字段和0分别保留。`Metric`结构为`{value,state}`，state通常是present/zero/missing；诊断DTO的多数指标则直接是字符串/null，不额外套`.value`。CTR/CVR是比率小数，展示百分比乘100，不能把0.1直接显示为0.1%。

证据状态分三类：

1. **目录已暴露**：可通过本文入口请求；是否有数仍要看实际覆盖。
2. **后端/库中存在，但Agent当前未暴露**：写明具体缺口，不编参数/返回字段绕过。
3. **本链没有字段或未确认存在**：保留未知，不把“没核实”写成“数据库肯定没有”。

业务边界仍由[数据契约](data-contract.md)与[主方法](../sops/method.md)决定：只看现有报表和已存数据，不查后台内容或操作。

## 1. 分析步骤与首选入口

| 步骤/所需数据 | 首选操作与内部API路径 | 参数与返回位置 | 底层入口/粒度 | 覆盖检查与停止位置 |
|---|---|---|---|---|
| 解析单店铺/账号、站点 | `diagnostic_options` → GET `/api/business-diagnostics/options`；销售/广告筛选ID辅以`sales_options`、`ads_options` | 无业务范围参数；`shops[].sourceAccount/marketId/shopName/marketName`；销售选项为sites/shops集合 | `mart.shops`；诊断选项还读取已存库存映射做region元信息，不是后台访问 | 名称多义必须澄清；相同站点多个账号不能合并；选项列表投影截断则不能声称没有目标 |
| Q/O/R及四个比较窗口 | `sales_salesAnalysis` → POST `/api/sales/salesAnalysis/query` | `startDate/endDate`、单`shopIds/siteIds`、`termField=asin`、`asinSkuTerms`、`displayCurrency=original`、分页；读`rows[].identity`和`rows[].metrics.*.value/state` | `mart.reporting_sales_daily`，固定`source_key=salesAnalysis`、`dimension=asin`，来源072 | **模糊匹配**可能命中父/子ASIN；按精确identity复核。未知/缺页不相加；筛选合计不一定等于单品 |
| 精确ASIN日序列与交叉核对 | `diagnostic_asin` → GET `/api/business-diagnostics/asin` | `sourceAccount/marketId/asin/endDate/displayCurrency`；读`identity`、`trend30[]`、`performance.d7/d14/d30.metrics`和各window/coverage | 同一072销售视图；查询显式账号/市场，返回指定ASIN | `d7/d14`包含endDate；本包历史基准若用该接口，endDate须为D-1。`trend30`无总orders及impressions字段，不能从日序列凭空取出 |
| 广告活动发现和表现盘点 | `ads_campaigns`（必要时`ads_overview`）→ POST `/api/ads/campaigns/query`（`/api/ads/overview/query`） | 日期、单shopIds/siteIds、`asinText`、`adType/campaignState/targetingMode=all`、原币、分页；活动`rows[].identity`、`metrics.*.value/state`；汇总`totals[]` | `mart.reporting_ad_daily`的`report_kind=campaign`；元信息锚定活动，表现按选定日期取数 | `asinText`是广告商品包含匹配，用于发现相关活动，不将活动全量自动归给ASIN。跨期需分别读取集合，不能只靠当前集合的comparison找退出对象 |
| 精确归属、层级定位与广告历史 | `diagnostic_advertising` → GET `/api/business-diagnostics/advertising` | `sourceAccount/marketId/asin/endDate/level`；下钻从已有identity/drill复制`adType/campaignId/adGroupId/targetFamily/targetId`；`children[].identity/association/metrics/trend/coverage` | `mart.reporting_ad_daily`＋product来源的ASIN关联；账号/市场/广告类型/父级绑定 | `children[].metrics.d7/d14/d30`是窗口对象，不能当昨日单日；检查association和totals.additive，禁止分摊共享。当前按天指标必要时由显式日期的已授权明细接口补充 |
| 商品与ASIN对应、广告组表现 | `ads_products`、`ads_adGroups` → GET `/api/ads/campaigns/{marketId}/{campaignId}/products`、`/adGroups` | `marketId/campaignId/startDate/endDate/page/pageSize`；产品保留其identity，组读`rows[].adGroupId/name/metrics` | `mart.reporting_ad_daily`，`report_kind=product`；广告组由商品事实聚合 | 组表现不是该ASIN独占证据；需要看产品构成。`adGroups`忽略组/目标筛选，不伪称精确目标查询 |
| 投放关键词/商品目标表现 | `ads_targets`（关键词旧子表可用`ads_keywords`）→ GET同活动`/targets`（`/keywords`） | 日期、可选adGroupId；`rows[].rowId/targetFamily/targetId/text/matchType/adGroupId/metrics` | targets实际读`mart.reporting_ad_details`，原始指标来自`mart.reporting_ad_daily`的keyword＋target；keywords旧子表仅keyword | `keyword_id`与`target_id`不同命名空间；targets只按组限制，不支持用传入targetId取得单目标过滤保证。逐行身份核对；忽略bid/delivery设置快照 |
| 某投放匹配出的实际搜索词 | `ads_searchTerms` → GET同活动`/searchTerms` | 日期、adGroupId；指定目标时`targetFamily=keyword或productTarget`与targetId成对，并提供adGroupId；`aggregate=false`；`rows[].searchTerm/sourceFamily/targetId/adGroupId/stKey/metrics` | `mart.reporting_ad_daily`，search_keyword＋search_target，两来源不可互相替代 | 词级曝光缺失时CTR未知；父身份/来源必须精确。内置periodComparison不是自动适配D的历史全量集合，见第5节 |
| 广告位表现 | `ads_placements` → GET同活动`/placements` | 仅活动与日期；`rows[].rowId/placement/metrics.*` | `mart.reporting_ad_details`，`report_kind=placement`；补充字段来自精确已发布原页 | 广告位只在活动范围，不按ASIN/广告组/目标拆分；源支持SP/SB，不能造SD位置。bidAdjustment即使返回也不用于后台解释 |
| 跨活动同词来源 | `ads_term_items` → POST `/api/ads/terms/items/query`；分组发现可用`ads_term_groups` → `/groups/query` | marketId、campaignId、selectedAsin、kind=searchTerms、identityMode=separate、aggregate=false、显式日期、windows=[]；items读`rows[].text/itemKey/metrics/sourceDetail/relationToCurrent` | `mart.reporting_ad_daily`搜索词事实，经product归属圈定关联活动；groups只返回groupKey和itemCount等元信息 | selectedAsin圈定关联活动，不是共享词流量分摊；需要独立归属证据。groups无指标，也无真正服务端分页，截断不可假造翻页。relatedScope当前被Agent投影丢弃，见第6节 |
| 日完整性、发布与缺数 | 上述各操作自带coverage/sourceCoverage/publication/completeness及工具projection | 核`missingDates`、present/covered/expectedDays、`source`、`queryEcho`、时间戳、`truncatedPaths/partial/returnedRows/totalRows` | `mart.reporting_coverage`与各查询的来源日期规则；不存在通用coverage独立工具 | 不调用采集状态或后台对账补洞；同一接口覆盖与当前身份完整性分开核对，未返回不直接当0 |

请求不支持的字段不能硬加：销售入口无`sourceAccount`过滤参数；一般广告明细入口也无独立`sourceAccount/adType/asin`参数。用可见的精确身份和来源核对；若同market/campaign存在多来源而响应不足以分开，就标受阻，不添加未列schema的参数或把ID解码当新的业务权限。

## 2. 指标字段字典（和固定HTML的13行对齐）

| 指标/模板前缀 | 首选返回字段 | 数据库列/原始已存字段 | 计算与不可替代项 |
|---|---|---|---|
| 销售件数Q / units | sales `rows[].metrics.units.value`；diagnostic `trend30[].units`或window.metrics.units | `mart.reporting_sales_daily.units` ← 原072行`unitsOrdered` | 件，不是订单；按已确认互斥身份汇总，null传播 |
| 总订单O / orders | sales `rows[].metrics.orders.value`；diagnostic window.metrics.orders | 同视图`orders` ← 原072行`orders` | 单；diagnostic trend30没有总orders，只看总件数无法推每单件数 |
| 实际商品销售额R / revenue | sales `rows[].metrics.actualSales.value`；diagnostic `.actualSales` | `actual_sales` ← `discountCostSalesAmount.currencyAmount`优先，否则`discountCostSales` | 本包R固定为当前实现的actualSales；原币沿来源。源码命名/已存契约为折扣后金额，不再次减折扣、广告或费用；税运费/结算业务含义不能超出已有字段定义 |
| 对照销售额（非R） | sales `rows[].metrics.sales.value`；diagnostic `.sales` | `sales` ← `orderProductSalesAmount.currencyAmount`优先，否则`orderProductSales` | 单独保留；actualSales缺失时不拿sales无声替代。两字段不相加 |
| 成交件单价P / unit_price | 派生 `R/Q`，期间用sum(R)/sum(Q) | 无独立保证的成交单价列 | Q>0且R/Q同身份日期币种才算；不能以sales/units冒充已确认实际成交价，不是后台挂牌价 |
| 每单件数U / units_per_order | 派生 `Q/O` | 无订单分布明细在本链保证 | O>0才算；均值上升不等于大单已确认。缺总订单不借广告订单 |
| 广告曝光I / impressions | ads `rows[].metrics.impressions.value`；sales overview是另一来源的`metrics.impressions.value` | 广告`impressions`←`impressions`；销售072`impressions`←`adsImpressions` | 选一条明确来源链，不把两来源曝光相加或互补分子分母 |
| 广告点击C / clicks | ads `rows[].metrics.clicks.value`；销售072概况另列 | 广告`clicks`←`clicks`；销售072`clicks`←`adsClicks` | 词/位置/活动属于同流量不同切面，不相加；同词按互斥来源合计 |
| 广告订单A / ad_orders | ads `rows[].metrics.adOrders.value`；销售072概况另列 | 两类事实均为`ad_orders`←`adsOrders` | 不是广告售出件数，不能与总订单无条件相减造自然订单 |
| 广告售出件数AQ / ad_units | **当前已核对的投影/目录没有独立字段** | core.reporting_ad_daily及本销售投影仅有ad_orders/ad_sales，没有AQ列 | 模板保留本行并写“现有查询未提供”；不拿adOrders或总units冒充；不猜原始接口一定不存在该值 |
| 实际广告花费S / spend | ads `rows[].metrics.cost.value`；销售072另为`metrics.adSpend.value` | 广告`cost`←`cost`；销售`ad_spend`←`adsSpendAmount.currencyAmount`或`adsSpend` | 广告链保留cost返回值；销售Values对ad_spend取绝对值后返回adSpend。不可跨来源混用或再擅自取绝对值；与预算无关 |
| CTR / ctr | ads `metrics.ctr.value`或按同口径C/I | 派生，无需读后台；比率小数 | I=0/缺失则未知；历史合计相除，不平均每天的率 |
| CVR / cvr | ads `metrics.cvr.value`或A/C | 派生；diagnostic window.metrics.ratios中相应值 | C=0/缺失则未知；不拿总销售订单做广告转化分子 |
| CPC / cpc | ads `metrics.cpc.value`或S/C | 派生 | C=0/缺失则未知；CPC变化不是出价修改事实 |

金额投影保留原始`currencyAmount/currencyCode`，无金额对象时才使用扁平字段与行currency；混币行会在投影报错而不是自动合并。金额缺失不回退成另一口径。接口返回中的`organicOrders`虽由后端orders-adOrders算出，本Skill仍不直接把它当已证实自然流量或增长原因。

四窗口的数量指标先取期间合计，再除以完整天数；比率用相同完整期间的合计分子/分母。缺日时不能把已覆盖6日叫完整7日。对价格按每日R/Q比较，不能用整个期间平均价猜某一天改价。

## 3. 表/视图、发布门禁与上游血缘

### 销售链

`raw.api_072_salesanalysis_page`（data.rows原页，batch_id/page_no）→ 已有采集加工模块的`sales_row('072',...)` → `core.reporting_sales_daily` → `mart.reporting_sales_daily` → SalesQueries / BusinessDiagnosticsQueries → 只读工具。

这是描述既有加工链，不运行该Python、不请求上游。来源070 `productAnalyzeMultiIndex`和其他dimension也在同一core表中，本Skill固定072/salesAnalysis/asin，不能全表混加。

core事实主键为`(batch_id,page_no,row_no)`，另存`raw_path`；mart视图把事实与`raw.current_batch`、`core.reporting_batch`按batch_id关联，引入`source_account/scope_key/published_at`。只使用当前已发布并已投影的数据，不把历史批次重复相加。诊断publication还比对实际行数与发布行数，不可绕过其完整性结果。

### 广告链

已有raw页→`core.reporting_ad_daily`→同样的current_batch＋reporting_batch发布门禁→`mart.reporting_ad_daily`。按广告类型/来源码/报告粒度区分：

| report_kind | SP来源码 | SB来源码 | SD来源码 | 该粒度的业务键（除发布批次外） |
|---|---|---|---|---|
| campaign | 040 | 035 | 038 | source_account＋market_id＋ad_type＋campaign_id＋business_date＋currency |
| product | 042 | 本投影未声明 | 039 | 上述身份＋group_id＋asin/msku/source_id等原事实身份 |
| keyword | 051 | 048 | 未声明 | 活动/组＋keyword_id＋match_type等 |
| target | 043 | 037 | 未声明 | 活动/组＋target_id＋expression等，与keyword命名空间分开 |
| search_keyword | 052 | 050 | 未声明 | 活动/组＋keyword_id＋search_term及来源/匹配 |
| search_target | 053 | 未声明 | 未声明 | 活动/组＋target_id＋search_term及来源/匹配 |
| placement | 041 | 049 | 未声明 | 活动＋placement；不是广告组或ASIN位置表 |

“未声明”只表示本链当前没有该投影，不是推断供应商永远不支持。原始各广告页的确切表名由`collectors/raw_contracts.json`按上述interface_code给出；运行模型不直接查raw表。

`mart.reporting_ad_details`以`mart.reporting_ad_daily f`为基础，按精确batch_id/page_no/raw_path关联以下**已存**原页：041 `raw.api_041_adsspplacement_page`、049 `raw.api_049_sbplacementpage_query`、043 `raw.api_043_adsspproducttargeting_query`、037 `raw.api_037_adssbtargeting_query`。这用于补target expression和placement明细，不是实时后台请求。原视图还含bid_adjustment等设置快照，本Skill明确不分析这些字段，也不因此访问设置历史。

### 覆盖和身份

- `mart.reporting_coverage`来自`raw.current_batch`、`raw.collection_batch`、`raw.interface_catalog`、`core.reporting_batch`；字段包括interface_code、source_account、scope_key、business_date、market_id、dimension、batch_id、row_count、projected_rows、projected_at、published_at、warnings。它不是采集调度状态。
- `mart.shops`提供账号/市场映射；源schema与显示名称分开。`source_account`不是marketId，市场ID不是国家简称。销售选项目前shopId与siteId都使用market_id，不能拿国家名代入或认为两者自然区分账号。
- 本包使用原币。`mart.exchange_rates`虽在转换实现中存在，本包不自行跨币种求和/查汇率估算；若现有响应进行了转换，核对conversion.applied与缺率，不把请求币种当实际币种。
- 只读表可访问不等于任意字段已被Agent工具暴露；以下限制必须先核对。

## 4. 精确身份与筛选：不能用筛选命中代替归属

### 销售ASIN入口的实际行为

SalesQueries的筛选使用`concat_ws(' ',asin,parent_asin) ILIKE '%' || term || '%'`；它不是精确等于，并且SalesQuery没有sourceAccount参数。

因此先指定单market对应的shopIds/siteIds，再逐行核对：`identity.sourceAccount`、`identity.marketId`、规范化后的`identity.asin`精确等于目标、currency一致。父ASIN命中子体、子串命中、其他账号的行不能计入单品。必须取得所有相关分页且确认这些行互斥，才能从精确身份行构造单ASIN合计；不能因返回totals是服务端全量就直接采用——它是**筛选范围全量，不一定是精确ASIN全量**。

如果接口返回范围难以裁清，优先使用已暴露的`diagnostic_asin`精确账号/市场/ASIN结果做可用窗口与字段核对；缺少精确单日总订单等字段时保留受阻，不改用任意SQL。不能要求把sourceAccount字段强塞进sales参数，schema会拒绝。

### 广告归属

- 活动统计来自campaign报表；ASIN关联来自product报表。专属或有精确ASIN事实才能计入单品，共享活动仅作背景。空窗口不能用当前商品快照反推历史专属。
- ads_targets支持组过滤；ads_searchTerms目标过滤需adGroupId＋targetFamily＋targetId三者。`targetFamily=all`虽在部分宿主schema里可见，具体Report处理器仅接受keyword/productTarget；不传all来伪装目标过滤。
- ads_adGroups/ads_placements会忽略组/目标参数；不要把传了参数等同过滤生效。
- `ads_term_items`的selectedAsin只选择关联活动集合，不是对搜索词事实做逐ASIN归属。跨活动合计仍需精确账号/站点/广告类型/币种和独立共享提示；无证明就不称“全ASIN该词净增”。
- `identityMode=merged`仍保留campaign/group等来源，且aggregate可能把词序变成词多重集聚合；它们不是“全ASIN同词已去重”的保证。默认separate＋aggregate=false，明细核对后才在已证实互斥集合内汇总。

## 5. 日期窗口、分页和工具投影

本Skill固定D、D-1、[D-7,D-1]、[D-14,D-1]。四窗口分别显式请求或从同口径完整日序列重组，不混用不同窗口的数量和比率。

| 实现 | 真实窗口行为 | 本Skill如何使用 |
|---|---|---|
| sales_salesAnalysis | 显式startDate/endDate；comparisonEnabled会比较紧邻前一等长窗口；省略日期默认上海昨日 | 四窗口用明确日期且comparisonEnabled=false，不把自动前期当7/14日基准 |
| diagnostic_asin/advertising | BdPeriods.d7=[endDate-6,endDate]，d14=[endDate-13,endDate] | 取本Skill历史基准时endDate=D-1；单日不要直接用d7指标，trend30实际无总orders/impressions |
| ads_searchTerms/ads_windows内置periodComparison | CompleteDayWindow(BusinessToday(),n)，结束日为当前上海日-2；只覆盖当前selected词集合 | 仅日期回显恰好匹配时可作同集合对照，不能据此发现历史退出词。重放旧D时重新显式请求历史窗口 |
| ads_term_items.windowMetrics | 同样以ShanghaiToday()-2为结束，windows只为searchTerms items服务 | 默认windows=[]，用显式起止日期分别取四窗口；不把内置名称当通用历史日范围 |
| ads_term_groups | 不支持非空windows；后端一次返回组列表，不按传入page真正分页 | 仅作组发现。Agent将业务数组截断为50时标明不全；不能递增page假装取得后续组 |

跨期集合应取双方实际返回身份的并集；新出现/消失要有完整覆盖，不把内置window的noRecord直接当0或后台动作。不同来源发布日可能不同，不能混合拼成“共同完整”。

Agent投影还会限制：业务数组最多50，nodes/missingDates/totals/windows等元数据数组最多400，长字符串12000字符，模型数据120KB；`projection.truncatedPaths/partial`需保留。即便原业务接口支持100行，当前Agent常规页只允许至50，部分广告子表只允许25/50。不得为取全量擅自扩大pageSize。

## 6. 已确认不可见/未提供的数据及停止规则

| 项目 | 当前源码事实 | 本Skill处理 |
|---|---|---|
| relatedScope | AdvertisingTermQueries.Groups/Items返回`relatedScope`，但workbench-catalog给terms的顶层字段是asinScope等，没有relatedScope；projectResponse只保留白名单字段 | 不再要求读取不存在的asinScope或假称已核关联范围。用diagnostic_advertising.children[].association等可见归属交叉核对；无法确认则只列相关活动观察，不量化单ASIN贡献 |
| windowTotals | 后端items返回该顶层块，当前terms操作白名单没有windowTotals | 不引用看不到的全量窗口汇总；只用明确可见且完整同口径的窗口/明细；需要时显式重新取目标日期 |
| 总订单逐日序列 | 诊断`trend30`有units/sales/actualSales/adOrders等，没有总orders和impressions | 单日订单走sales_salesAnalysis显式日期并精确裁清身份；不能用adOrders顶替 |
| 广告售出件数 | 本core广告事实与公开MetricMap没有独立ad_units/AQ | HTML保留行并写“现有查询未提供”，不补0或借总销量/广告订单 |
| 订单级明细、大单分布 | 本次核对的固定操作没有订单级交易明细入口 | 可算平均Q/O但不确认少数大单；不声称全库不存在订单数据 |
| 真实调价/预算/否词/加价/操作原因 | 当前用户明确排除，返回的bid、dailyBudget、delivery、bidAdjustment等也不是本方法证据 | 忽略设置类字段，不追查任何后台，不根据表现倒推操作 |

本轮仅补映射和使用边界，不修Agent字段白名单、业务API、投影、数据库schema或采集。上述接口缺口是真实限制，文件校验不能消除；未来若需扩展必须单独明确授权。

## 7. 请求配方（占位示例，创建时绝不执行）

以下JSON是配方，不是工具回执。`parameters`须在真实获准运行时替换占位身份/日期，再JSON序列化为`workbench_query.parametersJson`；operation通过`workbench_catalog`复核。日期2000-01-15仅演示D、D-1和排除D的7/14日边界，不是分析真实历史。下方请求只做本地prepareOperation参数校验，不发HTTP。

```json
[
  {"name":"身份目录","operation":"diagnostic_options","parameters":{}},
  {"name":"销售筛选目录","operation":"sales_options","parameters":{}},
  {"name":"昨日销售","operation":"sales_salesAnalysis","parameters":{"startDate":"2000-01-15","endDate":"2000-01-15","shopIds":["__market__"],"siteIds":["__market__"],"termField":"asin","asinSkuTerms":["__asin__"],"displayCurrency":"original","includeToday":false,"comparisonEnabled":false,"page":1,"pageSize":50}},
  {"name":"前日销售","operation":"sales_salesAnalysis","parameters":{"startDate":"2000-01-14","endDate":"2000-01-14","shopIds":["__market__"],"siteIds":["__market__"],"termField":"asin","asinSkuTerms":["__asin__"],"displayCurrency":"original","includeToday":false,"comparisonEnabled":false,"page":1,"pageSize":50}},
  {"name":"历史7日销售","operation":"sales_salesAnalysis","parameters":{"startDate":"2000-01-08","endDate":"2000-01-14","shopIds":["__market__"],"siteIds":["__market__"],"termField":"asin","asinSkuTerms":["__asin__"],"displayCurrency":"original","includeToday":false,"comparisonEnabled":false,"page":1,"pageSize":50}},
  {"name":"历史14日销售","operation":"sales_salesAnalysis","parameters":{"startDate":"2000-01-01","endDate":"2000-01-14","shopIds":["__market__"],"siteIds":["__market__"],"termField":"asin","asinSkuTerms":["__asin__"],"displayCurrency":"original","includeToday":false,"comparisonEnabled":false,"page":1,"pageSize":50}},
  {"name":"精确ASIN历史基准","operation":"diagnostic_asin","parameters":{"sourceAccount":"__account__","marketId":"__market__","asin":"__asin__","endDate":"2000-01-14","displayCurrency":"original"}},
  {"name":"昨日相关活动发现","operation":"ads_campaigns","parameters":{"startDate":"2000-01-15","endDate":"2000-01-15","shopIds":["__market__"],"siteIds":["__market__"],"asinText":"__asin__","adType":"all","campaignState":"all","targetingMode":"all","displayCurrency":"original","comparisonEnabled":false,"page":1,"pageSize":50}},
  {"name":"精确ASIN广告归属","operation":"diagnostic_advertising","parameters":{"sourceAccount":"__account__","marketId":"__market__","asin":"__asin__","endDate":"2000-01-15","level":"campaign","adType":"all","displayCurrency":"original","page":1,"pageSize":50}},
  {"name":"活动商品证据","operation":"ads_products","parameters":{"marketId":"__market__","campaignId":"__campaign__","startDate":"2000-01-15","endDate":"2000-01-15","displayCurrency":"original","page":1,"pageSize":50}},
  {"name":"指定组投放表现","operation":"ads_targets","parameters":{"marketId":"__market__","campaignId":"__campaign__","adGroupId":"__group__","startDate":"2000-01-15","endDate":"2000-01-15","displayCurrency":"original","aggregate":false,"page":1,"pageSize":50}},
  {"name":"指定关键词实际搜索词","operation":"ads_searchTerms","parameters":{"marketId":"__market__","campaignId":"__campaign__","adGroupId":"__group__","targetFamily":"keyword","targetId":"__keyword__","startDate":"2000-01-15","endDate":"2000-01-15","displayCurrency":"original","aggregate":false,"page":1,"pageSize":50}},
  {"name":"活动位置表现","operation":"ads_placements","parameters":{"marketId":"__market__","campaignId":"__campaign__","startDate":"2000-01-15","endDate":"2000-01-15","displayCurrency":"original","page":1,"pageSize":50}},
  {"name":"跨来源同词明细","operation":"ads_term_items","parameters":{"marketId":"__market__","campaignId":"__campaign__","selectedAsin":"__asin__","shopIds":["__market__"],"siteIds":["__market__"],"kind":"searchTerms","keywordText":"__search_term__","identityMode":"separate","aggregate":false,"windows":[],"startDate":"2000-01-15","endDate":"2000-01-15","displayCurrency":"original","page":1,"pageSize":50}}
]
```

取得每份证据后依序核：①queryEcho和实际身份；②日期及来源；③指标state/value或诊断直接值；④coverage与工具projection；⑤完整性够用再计算；⑥文字/HTML填入同一结果。任一步不满足就停止依赖该项的结论，不扩大到后台。

## 8. 开发侧源码依据（不是运行时文件工具）

以下路径用于本项目维护人员追溯；业务Agent不据此访问本地文件或源码。关键文件版本摘要和离线结果记录在包外`DATA-SOURCE-CHECKS.json`。

- `agent/src/workbench-catalog.mjs`：固定操作、schema、路径、允许返回字段、prepareOperation。
- `agent/src/workbench-client.mjs`：projectResponse白名单、数组/字节限制、销售queryEcho核对。
- `backend/Modules/SalesQueries.cs`：Fields/Values/MonthlySql/MonthlyWhere/Query、模糊父子ASIN筛选及coverage。
- `backend/Modules/BusinessDiagnosticsQueries.cs`和`BusinessDiagnosticsContracts.cs`：精确范围、publication、windows、performance/trend/association及DTO。
- `backend/Modules/AdvertisingQueries.cs`：活动行identity/metrics、原币与比较集合。
- `backend/Modules/AdvertisingDetailQueries.cs`：Facts、Kinds、来源视图、原事实身份。
- `backend/Modules/AdvertisingWorkflowQueries.cs`：Report、各RowJson、日期窗口和明细结构。
- `backend/Modules/AdvertisingTermQueries.cs`：Groups/Items/ScopeRows/RelatedScopeBlock/CompleteDayWindow。
- `backend/Modules/ReportingContracts.cs`、`backend/Infrastructure/ReadQueries.cs`：比率及Metric.value/state。
- `collectors/reporting_project.py`与`collectors/raw_contracts.json`：072数据路径、字段投影、广告来源码。仅阅读，不执行采集/投影脚本。
- `database/migrations/0003_reporting_projections.sql`、`0007_advertising_source_details.sql`、`0008_sales_category.sql`：core表、mart视图、发布门禁与raw已存页关联。仅阅读，不执行迁移。

没有因为“映射已完善”就完成真实数据或模型验收。只要不运行，真实有数、部署一致性、字段覆盖和经营质量仍明确未验证。
