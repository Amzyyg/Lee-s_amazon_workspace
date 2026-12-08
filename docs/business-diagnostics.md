# 业务诊断驾驶舱（V1）后端契约

> **当前（2026-11-16）**：独立ASIN页、最终利润全费用口径、同周期亏损分流、库存分项与五段库龄已于14:25本机启用、14:34云端配套上线。准确包/保全与最小健康核对见[云端发布](./release/server-workbench/DIAGNOSTICS-RELEASE-20261116.md)，源码/合成Vue证据见[交付](./diagnostics-asin-redesign-20261116.md)；云端实盘归因与视觉未追加验收。四个GET/AI预留边界不变，后端新增`BusinessDiagnosticsAnalysis.cs`。第12/13节仅为V1历史证据。

## 1. 范围与数据源

只读 `mart`：`mart.reporting_sales_daily`（072 / `source_key=salesAnalysis` / `dimension=asin`）、`mart.reporting_ad_daily`（`report_kind` = campaign / product / keyword / target / search_keyword / search_target）、`mart.shops`、`mart.listings`、`mart.fba_inventory_current` + `mart.fba_publications`（`dataset=api_107`）、`mart.reporting_coverage`、`mart.exchange_rates`（012 月度汇率，按来源账户）。

- 每个请求都是**精确单一店铺**：`sourceAccount + marketId`。两店相加被禁止（`selectionPolicy.mixedScopeSum=false`）。
- 广告两个总额**永不混用**：店铺 KPI 用 campaign 报表口径；ASIN 利润上下文用 072 该 ASIN 行自带广告列。响应里分别用 `adContext.campaignGrain` 与 `adContext.asinGrain` / `advertising.asinGrain` 表达并注明 provenance。
- 退款/退货只是支持性观察，不作为费用二次扣减。

## 2. 通用约定

| 项 | 约定 |
| --- | --- |
| 时区 | `Asia/Shanghai`；`businessDate` = 当前上海日期，`lastCompleteDay` / `defaultEndDate` = `businessDate - 1` |
| endDate | 缺省为昨天；`endDate <= businessDate-1`，否则 400；不自动后移 2 天 |
| 金额/数量 | **字符串十进制**，未知为 `null`，真实 0 为 `"0"` |
| 比率 | **JSON 数字（decimal 小数，非百分数）**：`0.05` 表示 5%；分母为 0 或未知时 `null` |
| 相对变化 | `relativeChange` 仅在基线为**正数**时有值；基线 0/负数/缺失时保留 `delta`，`relativeChange=null` |
| 覆盖 | 缺日期/缺值保持 `null`/`partial`；不同 ASIN、不同账户、不同接口的行都不证明本行“为零”；`state=complete` 需要窗口内**每一天**都有本对象行且该日发布已验证，且没有缺失值/未验证/截断类原因码 |
| `generatedAt` | 响应生成时间（UTC，`yyyy-MM-ddTHH:mm:ssZ`） |
| `publication` | 各粒度的来源发布时间（`salesAsOf` / `adsAsOf` / `stockAsOf`），不等于 `endDate` |
| `conversion` | 复用现有 `Currency.Block` 结构：`requested/applied/rateAsOf/rateSource/unavailableReason/rates[]` |
| `ai` | V1 恒为 `{"status":"pending","nextVersion":true,"available":false,"reason":"...","reservedCapabilities":[...]}`；无模型设置 CRUD，无网络调用 |

错误语义（业务范围与读取失败分开，不用空成功掩盖）：

| HTTP | `code` | 含义 |
| --- | --- | --- |
| 400 | `invalidQuery` | 参数缺失/越界/未知枚举/endDate 越界；`{title,code,detail}` |
| 404 | `notFound` | 精确账户+站点不存在，或 ASIN / 广告父标识在该 scope 无已发布证据 |
| 409 | `unavailable` | scope 存在但无可评估发布（如该站点无广告接口覆盖）；`{title,code,detail,reasonCodes[]}` |
| 504 | `readTimeout` | ASIN 主接口数据库读取超时；`{title:"readTimeout",code,detail}`，无业务结果、无自动重试，不回显数据库异常；调用方主动取消不改成超时 |

ASIN 每次查询／刷新／重试先清除旧结果，等待时显示可见“正在读取 ASIN 诊断…”；失败不回填旧数字。发布完整性仍按账户＋批次＋日期全范围核对真实行数，不按 ASIN／市场过滤；`actual_rows` 与 `publications` 各物化一次，避免关联时重复扫描。修复与当前启用边界见[ASIN 读取故障记录](./diagnostics/ASIN-500-20261119.md)。

## 3. 窗口

单一 `endDate`（= 昨天或历史所选日）结束全部窗口：

| 键 | 含义 |
| --- | --- |
| `yesterday` | `endDate..endDate` |
| `previousDay` | `endDate-1` |
| `previousWeekSameDay` | `endDate-7` |
| `d7` / `d14` / `d30` | `endDate-6..endDate` / `-13..` / `-29..` |
| `recent7` | 同 `d7` |
| `previous7` | `endDate-13..endDate-7` |
| `earlier16` | `endDate-29..endDate-14` |
| `trend30` | 同 `d30`（30 个按日条目） |
| `adAttributionNote` | 广告归因成熟说明；最近 7 天广告结论按临时证据处理 |

`recent7 + previous7 + earlier16 = 30` 天，**互不重叠**，因此是三个独立证据；嵌套的 7/14/30 不当作三份独立证据。

## 4. GET /api/business-diagnostics/options

参数：无。

```json
{
  "businessDate": "2026-06-11",
  "timeZone": "Asia/Shanghai",
  "defaultEndDate": "2026-06-10",
  "lastCompleteDay": "2026-06-10",
  "endDateRule": "endDate defaults to the last complete Asia/Shanghai business day ...",
  "selectionPolicy": {"mode":"singleShop","multiSelect":false,"mixedScopeSum":false,"note":"..."},
  "ai": {"status":"pending","nextVersion":true,"available":false,"reason":"...","reservedCapabilities":["evidence.explain","evidence.nextAction","evidence.drillSuggestion"]},
  "currencies": {"state":"available","modes":["original","CNY","EUR","GBP","USD"],"default":"original","rateAsOf":"2026-05","rateSource":"...","unavailableReason":null},
  "shops": [{
    "sourceAccount":"acct-a","marketId":"m1","label":"Shop A","shopName":"Shop A","marketName":"Amazon.co.uk",
    "siteCode":"GB","countryName":"United Kingdom","region":"UK","regionState":"resolved",
    "currency":null,"currencyReason":"No market currency is proven: mart.shops carries no currency code and the FBA warehouse region is an inventory grouping, not the marketplace's native currency. Amounts are converted from each published row's own currency."
  }],
  "shopCount": 1,
  "generatedAt": "2026-06-11T01:02:03Z",
  "source": {"sales":"...","ads":"...","stock":"...","coverage":"...","shops":"...","exchangeRates":"..."},
  "warnings": []
}
```

- `shops[]` 来自 `mart.shops` 的精确 `sourceAccount+marketId`；`region` 来自该店 `warehouse_id` 对应的**当前库存区域**（`UK` / `EU`），无法唯一确定时 `region=null` 且 `regionState=unmapped|ambiguous`（不按国家猜）。
- `currency` **不按库存区域推断**：`mart.shops` 没有币种列，`UK`/`EU` 只是库存/物流区域（EU 仓库下的 PL/SE/TR 各自使用本币），因此当前一律 `currency=null` 并给出 `currencyReason`，直到有精确的店铺/来源币种证据为止。**金额换算仍按来源行币种+账户月度汇率**（`conversion.applied`），此字段只作展示提示。
- 前端默认选中**一个** shop。

## 5. GET /api/business-diagnostics/dashboard

参数：`sourceAccount`（必填）、`marketId`（必填）、`endDate`（可选）、`displayCurrency`（可选，默认 `original`）。页面及 ASIN 工作台默认原币种，保留主动切换币种；URL 显式 `cur` 仍被尊重。下列 CNY 响应示例表示显式选择 CNY，不再表示默认值。

```json
{
  "queryEcho": {
    "route":"dashboard","sourceAccount":"acct-a","marketId":"m1","shop":{ "...同 options.shops 元素..." },
    "asin":null,"endDate":"2026-06-10","businessDate":"2026-06-11","displayCurrency":"CNY",
    "level":null,"adType":null,"campaignId":null,"adGroupId":null,"targetFamily":null,"targetId":null,"page":null,"pageSize":null
  },
  "generatedAt":"2026-06-11T01:02:03Z",
  "businessDate":"2026-06-11",
  "endDate":"2026-06-10",
  "source": {"sales":"...","ads":"...","stock":"...","coverage":"...","shops":"...","exchangeRates":"..."},
  "publication": {"salesAsOf":"2026-06-11T00:40:00Z","adsAsOf":"...","stockAsOf":"...","note":"..."},
  "windows": { "yesterday":{...}, "previousDay":{...}, "previousWeekSameDay":{...}, "d7":{...}, "d14":{...}, "d30":{...},
               "recent7":{...}, "previous7":{...}, "earlier16":{...}, "trend30":{...}, "adAttributionNote":"..." },
  "yesterday": { "window":{"start":"2026-06-10","end":"2026-06-10","days":1}, "metrics":{...} },
  "comparisons": {
    "previousDay": {"baseline":{...}, "changes": {"units":{...},"sales":{...},"actualSales":{...},"netProfit":{...},
      "adSpend":{...},"adSales":{...},"clicks":{...},"impressions":{...},"adOrders":{...},"refunds":{...},
      "refundAmount":{...},"returns":{...},"orders":{...}}},
    "previousWeekSameDay": {"baseline":{...}, "changes":{...}}
  }
  // dashboard 的 comparisons 广告字段（adSpend/adSales/clicks/impressions/adOrders）**两侧**都取 campaign 报表口径；
  // baseline.metrics.provenance 同时写明两个口径（072 销售身份 + report_kind=campaign 广告字段）。
  // yesterday 块本身仍是 072 ASIN 行口径（provenance 未变），与 adContext.campaignGrain 永不混加。
  "trend30": [{"date":"2026-05-12","segment":"earlier16","units":"3","sales":"59.9","actualSales":null,
    "netProfit":"-2.1","adSpend":"8","campaignAdSpend":"7.5",
    "campaignAdSpendProvenance":"mart.reporting_ad_daily report_kind=campaign","adSales":null,"clicks":"20",
    "adOrders":"0","refundAmount":null,"state":"present","reasonCodes":[]}],
  "adContext": {
    "campaignGrain": {"window":{...},"metrics":{...}},
    "asinGrain": {"window":{...},"metrics":{...}},
    "note":"The store KPI advertising total comes from the campaign report grain; the second block is the 072 ASIN ad context. ..."
  },
  "profitBridge": { "...见 §8..." },
  "summary": {"issueGroups":[{"code":"netLoss","group":"profit","severity":"critical","title":"...","asinCount":3,
    "evidenceState":"confirmedContribution","caveat":"..."}],"assessedAsins":12,"unassessableAsins":4,
    "spendCaveat":"...","reasonCodes":["..."]},
  "risks": {"top":[{"asin":"B0...","title":"...","imageUrl":null,"severity":"critical","score":9,
    "findingCodes":["netLoss","clicksNoOrders"],"assessed":true,"evidenceState":"confirmedContribution",
    "netProfit7":"-120.5","netMargin7":-0.31,"units7":"0","sales7":"388.7","available":"900",
    "sellableDays":"120.5","sellableDaysState":"finite","clicks7":"45","adSpend7":"30",
    "reasonCodes":["missingFx"],"drill":{"endpoint":"/api/business-diagnostics/asin","level":"asin","parameters":{"asin":"B0..."}}}],
    "totalAssessed":12,"totalUnassessable":4,"truncated":false,"rankingNote":"Top 12 ranked by ..."},
  "coverage": {"state":"partial","expectedDays":30,"presentDays":29,"missingDates":["2026-05-20"],"reasonCodes":["coverageIncomplete"]},
  "completeness":"partial",
  "conversion": {"requested":"CNY","applied":"CNY","rateAsOf":"2026-05","rateSource":"...","unavailableReason":null,"rates":[...]},
  "warnings": ["..."],
  "ai": {"status":"pending","nextVersion":true,"available":false,"reason":"...","reservedCapabilities":[...]}
}
```

`metrics` 块（所有窗口/明细通用）：

```json
{"units":"12","orders":null,"sales":"240","actualSales":null,"netProfit":"18","adSpend":"30","adSales":null,
 "clicks":"120","impressions":null,"adOrders":"6","refunds":null,"refundAmount":null,"returns":null,
 "ratios":{"netMargin":0.075,"acos":null,"adCostOfSales":0.125,"ctr":null,"cvr":0.05,"cpc":0.25,"cpa":5,
   "realizedSalesPerUnit":20,"netProfitPerUnit":1.5,"adSpendPerUnit":2.5,"refundRate":null,"returnRate":null},
 "coverage":{"state":"complete","expectedDays":1,"presentDays":1,"missingDates":[],"reasonCodes":[]},
 "provenance":"mart.reporting_sales_daily (072 salesAnalysis dimension=asin); ..."}
```

`changes` 元素：`{"current":"18","previous":"-4","delta":"22","relativeChange":null,"baselineState":"negative","deltaState":"present"}`，`baselineState ∈ missing|zero|negative|positive`。

`risks.top` 最多 **12** 条；`totalAssessed` / `totalUnassessable` 是**本次真实评估范围**的计数：`totalAssessed` 只含实际被评估的候选（受 `MaxCohort=2000` 限制），超出上限未处理的 ASIN 计入 `totalUnassessable`（不编造评估）；`truncated=true` 表示窗口内 ASIN 数超过上限（附 `cohortTruncated` 原因码与 warning）。不可评估的 ASIN 只计数、不排名。

## 6. GET /api/business-diagnostics/asin

参数：`sourceAccount`、`marketId`、`asin`（均必填）、`endDate`、`displayCurrency`。

```json
{
  "queryEcho": {"route":"asin","asin":"B0...","endDate":"2026-06-10","businessDate":"2026-06-11","displayCurrency":"CNY","...":"其余同 dashboard"},
  "generatedAt":"...", "businessDate":"...", "endDate":"...",
  "source":{...}, "publication":{...},
  "identity": {"sourceAccount":"acct-a","marketId":"m1","asin":"B0...","title":"...","imageUrl":"https://...",
    "imageState":"present","region":"UK","regionState":"resolved","shop":{...}},
  "windows": {...},
  "trend30": [...],
  "performance": {
    "d7":{"window":{...},"metrics":{...}}, "d14":{...}, "d30":{...},
    "segments": {"recent7":{...},"previous7":{...},"earlier16":{...}},
    "comparisons": {"previousDay":{...},"previousWeekSameDay":{...}}
  },
  "findings": [{
    "code":"netLoss","group":"profit","severity":"critical","evidenceState":"confirmedContribution",
    "title":"Net profit is negative in the recent 7 days","detail":"...",
    "window":{"start":"2026-06-04","end":"2026-06-10","days":7},
    "operands":[{"name":"netProfit7","label":"Net profit 7d","value":"-120.5","unit":"money"},
                {"name":"netMargin7","label":"Net margin 7d","value":"-0.31","unit":"ratio"}],
    "threshold":"netProfit < 0","caveat":"...","action":{"code":"reviewProfitInputs","label":"..."},
    "drill":{"endpoint":"/api/business-diagnostics/asin","level":"asin","parameters":{"asin":"B0..."}},
    "reasonCodes":[]
  }],
  "profitBridge": {"...见 §8..."},
  "stock": {
    "region":"UK","regionState":"resolved","available":"900","availableState":"present",
    "asOf":"2026-06-11T00:10:00Z","asOfKind":"currentSnapshot",
    "dailyUnits3":"10","dailyUnits7":"10","dailyUnits14":"10","weightedDailyUnits":"10",
    "sellableDays":"90","sellableDaysState":"finite",
    "units7":"70","units14":"140","units30":"300",
    "lowStock":false,"slowStock":false,"noSalesWithStock":false,
    "denominatorMarkets":["m1","m2"],"denominatorState":"complete",
    "definition":"(last3/3)*0.30 + (last7/7)*0.60 + (last14/14)*0.10 daily units ...",
    "caveat":"...","reasonCodes":[],
    "linkedAnomaly":{"endpoint":"/api/overview/anomalies","section":"turnover",
      "parameters":{"section":"turnover","region":"UK","asin":"B0..."},"reason":"..."}
  },
  "advertising": {
    "asinGrain": {"window":{...},"metrics":{...}},
    "segments": {"recent7":{...},"previous7":{...},"earlier16":{...}},
    "trend": {"classification":"persistentPoor","evidenceState":"confirmedContribution","segments":[...],
      "ratioChanges":{"acos":{...},"cvr":{...},"ctr":{...},"cpc":{...},"cpa":{...}},
      "reasonCodes":[],"caveat":"..."},
    "campaignRoots":[{"campaignId":"c1","adType":"SP","campaignName":"...","currency":"GBP",
      "association":{"status":"mixed","asinCount":2,"asins":["B0...","B0..."],"caveat":"..."},
      "groups":3,"spend7":"30","clicks7":"45","adOrders7":"0","impressions7":"900","ctr7":0.05,"cvr7":0,
      "coverage":{...},"caveat":"...",
      "drill":{"endpoint":"/api/business-diagnostics/advertising","level":"adGroup",
        "parameters":{"asin":"B0...","level":"adGroup","adType":"SP","campaignId":"c1","adGroupId":null,"targetFamily":null,"targetId":null}}}],
    "provenance":"...","caveat":"..."
  },
  "coverage":{...},"completeness":"partial","conversion":{...},"warnings":[],"ai":{...}
}
```

活动卡片指标均来自活动粒度近 7 日：花费、点击、广告订单、曝光 `impressions7`、点击率 `ctr7`、转化率 `cvr7`（用户已确认“报告”指曝光）。比率为窗口汇总点击/曝光及广告订单/点击，不平均每日比率；分母为 0 或缺失仍为 null。前端对尚未切换的旧 API 缺少新增字段显示“—”；下钻 KPI 同样展示所选周期的曝光、点击率与转化率。

### findings 规则（阈值与证据状态）

| code | group | severity | evidenceState | 规则（精确窗口） |
| --- | --- | --- | --- | --- |
| `netLoss` | profit | critical | confirmedContribution（否则 suspected） | recent7 `netProfit < 0`；**整个 recent7 七天的行齐全且每天发布已验证**才 confirmed，否则保留已知值并附缺失日原因码、降为 suspected |
| `lowNetMargin` | profit | high | confirmedContribution（否则 suspected） | recent7 `sales > 0` 且 `netProfit/sales < 0.05`（负利润时只报 `netLoss`）；同样要求整段完整已验证 |
| `marginDeterioration` | profit | high | confirmedContribution（两端都完整时；否则 suspected） | recent7 vs previous7 两端 `sales>0` 且 `previousMargin - recentMargin >= 0.05`；`caveat` 明确实际是否两端完整 |
| `negativeUnitEconomics` | profit | high | confirmedContribution（否则 suspected） | recent7 `units > 0` 且 `netProfit/units < 0`；这是窗口平均值的观测，不是“每个售出单位都亏损”的因果证明 |
| `unitEconomicsDeterioration` | profit | medium | suspected | 两端单位利润已知且 recent < previous，同时 `unitsRecent >= unitsPrevious`（成本未分类，只作疑似） |
| `slowStock` | turnover | high | confirmedContribution | 现有定义：`sellableDays > 90`（infinite 且库存 >0 也算） |
| `lowStock` | turnover | medium | confirmedContribution | `sellableDays < 15` |
| `noSalesWithPositiveStock` | turnover | high（区域零） / medium（仅本店零） | confirmedContribution（区域七天零且区域分母 complete） / suspected（仅本店零） | 区域口径：`stock.units7 == 0`（同区域全部实际映射站点最近 7 天全部已知零）且当前区域库存 > 0；若只有所选店铺为零而区域有销量，则同一 code 以 medium+suspected 的“仅本店”证据给出，`caveat` 明示不是区域无销 |
| `stockUnassessable` | turnover | info | insufficient | 库存或区域分母不可构造（附 reasonCodes，不编造天数） |
| `clicksNoOrders` | advertising | high | suspected（归因可能未成熟） | recent7 `clicks > 30` 且 `adOrders == 0` |
| `lowCvr` | advertising | medium | suspected（归因可能未成熟，附 `provisionalAttribution`） | recent7 `clicks > 20` 且 `adOrders/clicks < 0.02` |
| `highAcosNotAssessed` | advertising | info | insufficient | 有广告花费但无已证实目标/盈亏平衡 ACoS：只给比率，附 `noGroundedBreakevenAcos`；**不使用 30% 默认阈值** |
| `refundObservation` | profit | info | confirmedContribution | 退款/退货为支持性观察，不二次扣费 |
| `sharedCampaignContext` | advertising | info | suspected | 关联广告组含多个 ASIN：共享上下文，不分配花费 |
| `netProfitUnassessable` / `adEvidenceUnassessable` / `coverageIncomplete` | profit/advertising | info | insufficient | 关键操作数为空或覆盖不全，明确不可评估 |

`operands[].unit ∈ money|count|ratio|days|percentPoint`；`threshold` 是固定规则边界；`reasonCodes` 是稳定原因码（见 §11）。

周期结论的证据门槛：段级/全周期结论（`netLoss`、`lowNetMargin`、`marginDeterioration`、`negativeUnitEconomics`、区域型 `noSalesWithPositiveStock`）只有在该窗口**七天行齐全且每天发布已验证**时才 `confirmedContribution`；否则已知指标仍然可见，`evidenceState=suspected`，并附 `coverageIncomplete`/缺失日原因码。广告类结论（`clicksNoOrders`、`lowCvr`、广告 trend）因归因可能未成熟保持 suspected + `provisionalAttribution`。所有 ASIN 级广告 action 的 `drill` 指向 `level=campaign` 根层（含 `campaignId=null`），不会生成缺少父标识而被 400 拒绝的下钻。

## 7. GET /api/business-diagnostics/advertising（懒加载逐层下钻）

参数：`sourceAccount`、`marketId`、`asin`、`level`（`campaign|adGroup|target|searchTerm`）必填；`campaignId`（`adGroup` 及更深必填）、`adGroupId`（`target`/`searchTerm` 必填）、`targetFamily`（`all|keyword|productTarget`，`targetId` 必须显式 family）、`targetId`、`adType`（`all|SP|SB|SD`）、`endDate`、`displayCurrency`、`page`（1..100000，默认 1）、`pageSize`（1..200，默认 50）。

```json
{
  "queryEcho": {"route":"advertising","level":"target","adType":"SP","campaignId":"c1","adGroupId":"g1",
    "targetFamily":"keyword","targetId":"k1","page":1,"pageSize":50,"...":"其余同 dashboard"},
  "generatedAt":"...","businessDate":"...","endDate":"...","source":{...},"publication":{...},
  "parent": {
    "level":"adGroup",
    "identity":{"level":"adGroup","key":"<opaque base64>","sourceAccount":"acct-a","marketId":"m1","adType":"SP",
      "campaignId":"c1","adGroupId":"g1","targetFamily":null,"targetId":null,"keywordId":null,"searchTerm":null,
      "normalizedSearchTerm":null,"reportKind":"product","currency":"GBP"},
    "labels":{"campaignName":"...","adGroupName":"...","targetText":null,"matchType":null,"targetingType":null,
      "origin":null,"searchTerm":null},
    "association":{...},"coverage":{...},"note":"..."
  },
  "children": [{
    "identity":{"level":"target","key":"<opaque base64>","sourceAccount":"acct-a","marketId":"m1","adType":"SP",
      "campaignId":"c1","adGroupId":"g1","targetFamily":"keyword","targetId":null,"keywordId":"k1",
      "searchTerm":null,"normalizedSearchTerm":null,"reportKind":"keyword","currency":"GBP"},
    "labels":{"campaignName":"...","adGroupName":"...","targetText":"blue ring","matchType":"exact",
      "targetingType":null,"origin":"manual","searchTerm":null},
    "metrics":{"d7":{"window":{...},"metrics":{...}},"d14":{...},"d30":{...},
      "segments":{"recent7":{...},"previous7":{...},"earlier16":{...}}},
    "trend":{"classification":"recentDeterioration","evidenceState":"confirmedContribution","segments":[{
      "code":"recent7","window":{...},"metrics":{...},"comparable":true,"poorState":"poor","reasonCodes":[]}],
      "ratioChanges":{...},"reasonCodes":[],"caveat":"..."},
    "association":{"status":"mixed","asinCount":2,"asins":["B0...","B0..."],"caveat":"..."},
    "coverage":{...},
    "drill":{"endpoint":"/api/business-diagnostics/advertising","level":"searchTerm",
      "parameters":{"asin":"B0...","level":"searchTerm","adType":"SP","campaignId":"c1","adGroupId":"g1",
        "targetFamily":"keyword","targetId":"k1"}}
  }],
  "page":1,"pageSize":50,"total":17,"count":17,
  "totals":{"d7":{...},"d14":{...},"d30":{...},"additive":false,
    "note":"These totals sum the children of this single report level only; ... not additive across levels ..."},
  "coverage":{...},"completeness":"complete","conversion":{...},"warnings":[],"ai":{...}
}
```

层级与报表口径（只读各自粒度，**跨层不可相加**）。`level+targetFamily+adType` 精确决定期望接口码（`collectors/raw_contracts.json` 的已建立契约）：campaign `SP=040 / SB=035 / SD=038`；adGroup `SP=042 / SD=039`（无 SB 商品报表）；target keyword `SP=051 / SB=048`、productTarget `SP=043 / SB=037`；searchTerm keyword `SP=052 / SB=050`、productTarget `SP=053`。某层+family+adType 没有已发布接口时直接 409 `noPublishedScope`，不猜、不借用别层接口。

| level | `report_kind` | 子项身份 |
| --- | --- | --- |
| `campaign` | `campaign` | `campaignId`（+`adType`） |
| `adGroup` | `product` | `campaignId`+`adGroupId` |
| `target` | `keyword` / `target` | `campaignId`+`adGroupId`+`targetFamily`+`targetId`（keyword 用 `keyword_id`，productTarget 用 `target_id`，**两个命名空间**） |
| `searchTerm` | `search_keyword` / `search_target` | `campaignId`+`adGroupId`+`targetFamily`+`targetId`+规范化搜索词 |

- `identity.key` 是 base64(JSON 身份数组) 的**稳定不透明键**；同名不同身份（同一搜索词来自 keyword 与 target 报表、同名不同 target_id）永不合并。
- 层覆盖（`coverage`）的期望接口是上表按 `level+family+adType` 精确选出的那一组：SP 请求不会被缺失的 SB 接口拖成未覆盖；整窗从未发布的**期望**接口不会被静默丢弃，而是让该窗口保持未验证（`publicationNotVerified`）。`completeFor(window)` 要求每个期望接口在窗口**每一天**都有完整发布。该站点在该层没有任何已发布覆盖时直接 409，不返回空列表。campaign 为下钻根层：有覆盖但无活动行时返回空 `children` + `total=0`；更深层父标识无任何子行时 404。
- 缺失父标识 → 400（不猜第一行）；父标识无任何已发布子项 → 404；该层无已发布覆盖接口 → 409 `noPublishedScope`。
- ASIN 作用域：先由 `report_kind=product` 的**精确账户+站点+实际 ad_type+活动+非空广告组**证据得出“该 ASIN 的关联活动集合”和“关联广告组集合”，再读取事实（SQL 与内存各校验一次），**然后**才做行数上限、分组、合计与分页。campaign 层只保留关联活动；adGroup 及更深层只保留关联的**精确广告组**（活动关联不等于组关联）；空/未知广告组永不作连接键。关联活动/组完全为空 → 404；传入的 `campaignId`/`adGroupId` 不属于该 ASIN → 404（不会用空列表掩盖错误父标识）。`mixed`（同组多 ASIN）仍是共享上下文，其花费/合计不分配给单个 ASIN，也不会作为该 ASIN 的分配损失。
- `association.status ∈ exclusive|mixed|unrelated|unknown`：由 `report_kind=product` 的精确账户+站点+**实际** `ad_type`+活动+广告组 ASIN 成员决定；campaign 层按活动（其各组 ASIN 并集），adGroup 及更深层只按**该组**成员（不再并集整个活动）。`mixed`（多 ASIN）只是**共享上下文**，组/词花费不分配给单个 ASIN。
- `identity.key` 的身份数组包含**实际** `ad_type`（不是请求里的 `all`），因此同一 `campaign_id`/`group_id` 在 SP、SB、SD 下是不同身份；`adType` 缺失的行不入身份、不默认成 `SP`。`drill.parameters` 追加 `adType`（实际值），下钻保持在同一声明口径内。源币种不混标：某身份/活动跨多个来源币种时 `identity.currency`/`campaignRoots[].currency` 为 `null`，换算金额只由 `conversion.applied` 说明。
- `trend.classification ∈ persistentPoor|recentDeterioration|recovering|stable|insufficient`，由 recent7 vs previous7 两个不相交段+覆盖+样本决定（广告 poor：`点击>30 且 0 单`，或 `点击>20 且 CVR<2%`；样本 `点击<20` 或段内覆盖不全 → insufficient）。销售口径的 `evidenceState` 可为 `confirmedContribution`；**广告口径的 trend 一律 `suspected` + `provisionalAttribution`**（最新归因日可能未成熟）。
- `total` 是**分页前**的子项总数（已按 ASIN 作用域过滤）；`count` 是本页条数。广告事实读取上限为 `AdRowLimit=20000` 行：`ASIN 作用域过滤之后`仍超过上限时，整次请求返回 **409 `unavailable` + `reasonCodes=["adRowCap"]`**，绝不截断后当作完整窗口/合计/分页返回。

## 8. 利润变化桥（profitBridge，dashboard 与 asin 共用）

```json
{
  "current":{"start":"2026-06-10","end":"2026-06-10","days":1},
  "baseline":{"start":"2026-06-09","end":"2026-06-09","days":1},
  "convention":{"state":"userConfirmed","netProfitIncludesAdSpend":true,
    "basis":"用户已确认净利润为扣除全部费用后的最终利润，包括广告费与退款。",
    "caveat":"加回广告费仅为账面观察，不是停止广告后的销量或利润预测；不能重复扣费。"},
  "lines":[
    {"code":"salesDelta","label":"Sales / GMV change","amount":"20","kind":"confirmedObservation",
      "evidenceState":"confirmedContribution","change":{...},"caveat":"..."},
    {"code":"adSpendDelta","label":"Ad spend change (072 absolute convention)","amount":"3", "...":"..."},
    {"code":"netProfitDelta","label":"Net profit change","amount":"-4", "...":"..."},
    {"code":"unitsDelta","label":"Units change","amount":"2", "...":"..."},
    {"code":"volumeEffect","label":"Volume effect on net profit","amount":"6","kind":"arithmeticScenario",
      "evidenceState":"confirmedContribution","change":{...},"caveat":"..."},
    {"code":"unitEconomicsEffect","label":"Unit-economics effect on net profit","amount":"-10","kind":"arithmeticScenario",
      "evidenceState":"confirmedContribution","change":{...},"caveat":"..."}
  ],
  "unitEconomics":{
    "units":{...},"realizedSalesPerUnit":{...},"netProfitPerUnit":{...},"adSpendPerUnit":{...},
    "volumeEffect":"6","unitEconomicsEffect":"-10","reconciled":true,
    "interpretation":"...","caveat":"..."},
  "scenario":{"code":"adExpenseArithmeticScenario","adSpendDelta":"3",
    "profitChangeBeforeAdMovement":"-1","profitChangeAfterAdMovement":null,
    "assumption":"最终利润已含广告；加回广告变化为 netProfitDelta + adSpendDelta，旧的相反扣费假设字段保留 null。",
    "caveat":"..."},
  "unallocatedResidual":{
    "label":"Unallocated reconciliation residual",
    "formula":"salesDelta - adSpendDelta - netProfitDelta","amount":"21",
    "alternativeFormula":"notApplicable","alternativeAmount":null,
    "evidenceState":"suspected","deductionClaimed":false,
    "reason":"其余未分类费用净变动，不是已经实测的采购/平台费/税费分项。",
    "caveat":"按用户确认的最终利润口径作账面核对，不二次扣费用、不声称因果归因。",
    "reasonCodes":["cogsNotTyped"]
  }
}
```

计算：

- `volumeEffect = (unitsCurrent - unitsBaseline) × netProfitPerUnitBaseline`；`unitEconomicsEffect = netProfitDelta - volumeEffect`（代数上等于 `unitsCurrent × (netProfitPerUnitCurrent - netProfitPerUnitBaseline)`，但直接用已观测的 `netProfitDelta` 推导，避免 Decimal 除法截断重复小数导致对账差 1e-24 级别）；两者之和**精确等于** `netProfitDelta`（`reconciled=true`）。这是观测均值的算术分解（标注 `arithmeticScenario`），不是成本模型；`units` 缺失或 ≤0 时两个效应均为 `null`、`reconciled=false`，不编造分解。
- **用户确认（本轮实施）**：`net_profit` 为扣除广告、退款及其他全部费用后的最终利润。`convention.state=userConfirmed`、`netProfitIncludesAdSpend=true`；不再发出 `netProfitInclusionUnconfirmed`，不二次扣减。加回广告变化 = `netProfitDelta + adSpendDelta`，不是停广告收益预测；旧 `profitChangeAfterAdMovement` 与 `alternativeAmount` 固定 null，保留形状但不延续相反口径。
- `unallocatedResidual = salesDelta - adSpendDelta - netProfitDelta` 表示其余未分类净变动，不能把它当已测采购/平台/税费。`deductionClaimed=false` 表示没有额外扣费。**ASIN 桥统一 recent7 对 previous7；驾驶舱保留所选日对前一日。**
- `realizedSalesPerUnit = sales/units`、`netProfitPerUnit = netProfit/units`（units≤0 时 `null`），用于区分**销量效应 vs 单位经济性效应**，不把 `actual_sales` 当作最终收入。

## 9. 库存与售罄（stock 块）

- 库存是**当前区域快照**（`mart.fba_inventory_current`），`stock.asOf` 与 ASIN `publication.stockAsOf` 来自当前账户＋区域＋ASIN 的实际物理库存行，不再拿其他商品的全局最新时间充当本商品快照。多行时间不同时发出 `mixedStockSnapshotTimes`；缺时间保持 null。与历史销售 `endDate` 分开，不称历史库存。
- 沿用现有 Overview 定义：`weightedDailyUnits = (last3/3)*0.30 + (last7/7)*0.60 + (last14/14)*0.10`（`last3/7/14` 是窗口**合计** units，加权公式自己再除以 3/7/14）；`sellableDays = available / weightedDailyUnits`；`state ∈ finite|infinite|missing`；`slowStock > 90`，`lowStock < 15`（两个独立规则）。DTO 中 `dailyUnits3/7/14` 是命名日均为**日均值**（窗口合计 ÷ 3/7/14），`units7/14/30` 才是窗口合计。
- 库存按**精确发布位置**（batch/page/ordinal）去重后按 `sourceAccount+region+asin` 汇总一次（共享仓库不会被多站点重复计入）；`BdInventoryAnalysis` 同时汇总可售、在途、预留与库龄，不改变既有异常模块行为。
- 区域分母 = 同一来源账户在**同一库存区域**（UK 独立、EU 共享）全部实际映射站点的需求，而不是所选店铺的需求。读取窗口与销售一致，**限定为 D30**（端点承诺 7/14/30；14 天加权分母只取其中 14 天，缺 D30 的可选日不会使已完整支持的 14 天分母失效）。某一天按 ASIN 汇总时：同一账户/维度/站点集合已由 SQL 限定，每天第一条真实行的 units 初始化该日（不再从 `null` 开始），同日其他站点的真实行相加；缺失的 units 分片让整日保持未知，负数日销量不会进入有效合计。门控与既有异常口径一致：账户该日存在已验证的 072 全市场完整发布时可直接汇总本区域**真实行**，但仍要求该 ASIN 当天**至少一条真实区域行**（别的 ASIN 有行或“全局完整”都不证明本 ASIN 当天为 0，整天缺失保持未知）；无该门控时，每个映射站点都必须有自己的真实行或精确空发布 scope。区域分母无法安全构造 → `sellableDaysState=\"missing\"`、`denominatorState=\"unavailable|partial\"`、`stockUnassessable` finding，并给出 `linkedAnomaly`（`/api/overview/anomalies?section=turnover&region=...&asin=...`），**不编造天数**。EU 库存快照仍按精确发布位置只汇总一次，不因多站点重复计入。

### ASIN 利润分流与库存新增字段（本轮本地源码）

ASIN 响应新增 `profitDiagnosis`：`window=recent7`、`baselineWindow=previous7`；`netProfit/adSpend/profitBeforeAds` 为字符串十进制或 null，`profitBeforeAds=netProfit+abs(同ASIN的072广告费)`；`adSpendShare=adSpend/GMV`（GMV≤0为空，不是 ACoS），`netProfitPerUnit/profitBeforeAdsPerUnit` 仅正销量有数。`classification`：最终利润<0且加回≤0为 `beforeAdsNonPositive`；最终利润<0且加回>0为 `adSpendExceedsContribution`；正利润 `profitable`、真实零 `breakEven`、核心操作数缺失 `insufficient`。全窗口逐日行及发布证据齐全才 `confirmedContribution`，部分已知结果 `suspected`，不可判断 `insufficient`；无记录不造零。`changes` 固定 `netProfit/profitBeforeAds/adSpend/realizedSalesPerUnit/refundAmount`，均用现有 BdChange 结构，基线不为正不算百分比；前期不完整带 `segmentNotComparable`。缺失曝光/订单等不否定已知利润操作数。

`stock` 新增 `inbound/reserved` 字符串或 null，及 `aging={state,denominator,bucketTotal,balanceDifference,buckets,reasonCodes}`；五桶固定 `age0To30/age31To60/age61To90/age91To180/ageOver180`，`buckets` 各含 `key/minDays/maxDays/quantity/ratio`。`denominator=available+reserved`（不含在途）；`bucketTotal` 只在五桶均已知时有值；`balanceDifference=bucketTotal-denominator`。分母≤0或缺失则占比 null，源行任一未知使对应汇总未知，真实零保留。逐源行检查不平衡，即便正负抵消也保留 `ageBalanceMismatch`；不归一化至100%、不截断真实比率。`state=complete|partial|unavailable`；缺数 `missingAgeValues`，非正分母 `nonPositiveAgeDenominator`。加权需求与可售天数沿用原公式，库龄不能作为当前亏损已证实原因。

## 10. 覆盖、完整性与合计口径

- 金额按**来源币种分组**，逐条按该账户对应业务月份的 012 汇率换算后再求和；多币种不混加。`original` 模式下出现多币种或未知币种 → 金额 `null` + `mixedCurrencyOriginal`/`missingFx`，数量仍可用。
- 真实 0 不需要汇率；缺失/冲突汇率使金额未知。
- `coverage.state ∈ complete|partial|unavailable|noRecord`：`complete` 需要窗口内**每一天**都有本对象行、**每一天**该接口发布已验证、且原因码里没有缺值/缺日/未验证/截断类码（`missingSalesValues`、`missingAdValues`、`missingFx`、`missingSalesDays`、`missingAdDays`、`mixedCurrencyOriginal`、`publicationNotVerified`、`noPublishedScope`、`coverageIncomplete`、`adRowCap`、`cohortTruncated`）；`noRecord` 表示发布已完整验证但本对象整窗没有任何行——这是“无该对象记录”，既不是缺失报告日，也不是 0。`expectedDays/presentDays/missingDates/reasonCodes` 均为真实值。
- 店铺级按日合计只在**该账户该日存在已验证的 072 全市场完整发布**时，把“整站点缺失”视为真实 0；其余缺失保持 `null`。ASIN 级缺失永不自动补 0（除精确的 072 空发布 scope）；另一对象有行也不证明本对象当天有行。
- `completeness ∈ complete|partial|unavailable`，与 `coverage` 一致（`noRecord` 归入 `partial`）；广告/销售/库存的发布时间分别给出。
- `conversion` 块在**计算完成后**构建：`rates[]`/`rateAsOf` 是本次真正用到的月度汇率，`unavailableReason` 在部分金额缺汇率时说明缺失项（不会把部分换算说成完整换算）。

## 11. 稳定原因码（reasonCodes）

`invalidQuery` `notFound` `unavailable` · `missingSalesDays` `missingSalesValues` `missingFx` `mixedCurrencyOriginal` `missingAdDays` `missingAdValues` · `missingStock` `unmappedRegion` `ambiguousRegion` `publicationNotVerified` `noPublishedScope` · `noGroundedBreakevenAcos` `netProfitInclusionUnconfirmed` `cogsNotTyped` · `mixedAsinGroup` `sharedGroupSpendNotAllocated` `reportsNotAdditive` · `insufficientSample` `segmentNotComparable` `coverageIncomplete` `provisionalAttribution` · `cohortTruncated` `adRowCap` `asinNotInScope`。`adRowCap` 表示广告事实读取超过 `AdRowLimit=20000` 上限而整次拒绝（409 `unavailable`），不会给出截断后的合计。

## 12. 源码阶段记录（历史；已被第13节实际启用取代）

已做（fix round 1）：Release 构建 `--no-restore`（输出到 scratch `.../diagnostics-backend-fix1/bin`）+ 离线检查 `--only business-diagnostics`（114 项）全通过；序列化 DTO 样例输出到 scratch（`.../diagnostics-backend-fix1/business-diagnostics-samples.json`，标注 synthetic，含 ASIN 作用域键、精确接口码、campaign 口径对比与计算后 conversion 块样例）。

已做（fix round 2，真实响应缺陷修复）：①区域日需求累加器首个真实行用实际 units 初始化、同日其他站点相加、缺失/null 保持未知、负数日销量拒绝；②区域需求读取窗口改为 D30，按 ASIN 真实行门控（全市场完整发布仍需本 ASIN 当天至少一条真实区域行，真实 0 保留）；③`dailyUnits3/7/14` 改为窗口日均值（`units7/14/30` 仍是合计）；④利润桥单位经济效应改为 `netProfitDelta - volumeEffect`，重复小数下 Decimal 对账精确闭合；⑤`options.shops[].currency` 不再按 UK/EU 仓库区域推断，一律 `null` + `currencyReason`（金额仍按来源行币种换算）。Release 构建 + `--only business-diagnostics`（128 项）全通过，样例输出到 scratch `.../diagnostics-backend-fix2/business-diagnostics-samples.json`；未连接真实数据库、未调用真实路由。

**未做/限制**（真实运行前必须注意）：

1. 未连接真实数据库执行任何 SQL；路由、参数化查询、`text[]` 参数与分页边界只在编译与离线层验证。
2. **本轮已由用户明确确认**净利润扣除全部费用（含广告/退款）；历史 V1 源字段未说明的限制不再用于新响应。成本费用分项仍未类型化，不能制造分项根因。
3. `mart.reporting_sales_daily` 没有 COGS/平台费类型，因此不存在已确认的成本分解。
4. 广告关联证据限定在加载的 30 天窗口内（`report_kind=product`），更早的活动/组需扩大窗口才可见。
5. dashboard 风险排名受 `MaxCohort=2000` 限制（超出会 warning + `cohortTruncated`，`totalAssessed` 只计实际评估的候选，未处理 ASIN 计入 `totalUnassessable`）；广告读取上限 20000 行，超限整次 409 `adRowCap`。
6. 072 覆盖行通常不带 `market_id`，因此“精确空发布=真实 0”在实践中很少触发，缺失日大多保持 `null`。
7. 无 AI 模型调用、无模型设置 CRUD、无采集与迁移。

本地启用（需人工执行，本次未执行）：重启本地 API（加载新源码与 `app.MapBusinessDiagnosticsQueries()`），前端通过现有 Vite `127.0.0.1:5174` 代理访问 `/api/business-diagnostics/*`（仍走本地预览 key 与回环限制），先调 `options` 取 `defaultEndDate` 与单一 shop，再按 `queryEcho` 回填 dashboard/asin/advertising。

## 13. V1 本机交付与实际验收（2026-11-01）

### 入口、能力与分工

- 「总览 → 经营诊断」独立页面 `/overview/diagnostics`。推荐真实样本 `http://127.0.0.1:5174/overview/diagnostics?acct=jijia-main&mkt=49`；原总览/异常/默认首页保留。
- 昨日四卡与两组比较、30日趋势、规则分布与重点ASIN；点击进入宽版诊断工作台，含利润算术桥、当前区域库存、7/14/30及不重叠时间段、活动→广告组→投放对象→搜索词懒加载溯源。底层证据表按需展开，不以共享广告组花费冒充单ASIN损失。
- 后端、测试、启用脚本为fresh DeepSeek实施；前端与测试为fresh Opus实施，中断后保留文件续接；父代理仅契约/调度/验收/执行既有脚本及文档，不写实现代码。
- AI为下一版本占位，`ai.status=pending/available=false`；本版无诊断模型设置CRUD、连接测试、推理或自动广告操作。既有JEV/翻译设置不变。

### 实际运行

用户明确授权本机切换与只读浏览器。最终12文件白名单 `tmp/business-diagnostics-activation/api-20261101-203516`，5080 API **PID13704**，PI后台宿主 `eec4ca7f-ae06-4e7a-aee5-3708bb034db7`，非系统服务/无自启。Vite5174/PID17388、DB/青龙隧道2876、Redis19572不变；只登记 `private/local-runtime.json` 的API PID/时间，不改凭据。首个候选PID18644的真实回执暴露区域首行累加为null与利润桥Decimal舍入误判，已修复并单独切最终版，旧产物/中间回执保留。无服务器部署、数据库迁移或采集。

### 实际验证

- 后端最终128项定向检查、Release构建0警告0错误；前端诊断25/25、导航26/26（导航在末次文案窄修前，未改后不重跑）、含类型检查build通过。保留既有chunk大包警告。首轮曾额外运行默认后端套件，遇既有Top100状态断言失败，未改该断言；不称全套通过。
- options/dashboard/asin与四层广告下钻真实HTTP成功。最终版重新验证受影响项：`jijia-main/49/B0FJRML9W6`，截止2026-10-31，CNY；区域库存1377，7/14/30日销量68/138/226，加权日销9.414285714…，可售146.267071320…，按返回日均和库存独立核算通过。店铺利润桥1693.156250 + (-242.356250) = 1450.800，reconciled=true。
- 实际生产parser11/11：options/dashboard/asin用最终保存响应，广告四层用前轮兼容响应；拒绝异范围响应、childDrillQuery三段还原通过，不把前轮快照称为最终新请求。最终浏览器另外实时走通完整广告链。
- 浏览器点击ASIN →「电池广泛」活动 → `gebläse akku`广告组 → 同名关键词 → 实际搜索词，53条结果，展开证据表50行；7/14/30切换同范围花费203.85/568.50/588.60 CNY。保留样本不足、共享与归因未成熟提示，不把无订单直接称无效流量。
- 同源iframe1440/768/390：首页document.scrollWidth等于视口、四卡存在；ASIN抽屉body.scrollWidth等于clientWidth，抽查数值不裁剪、选中ASIN保持。CDP视口模拟被工具拒绝，故仅为iframe布局检查，非移动真机；临时iframe已移除。无业务写点击。
- 末次文案窄修将“每卖一件都在亏”改为“平均单件净利润为负”；关键词匹配码2按既有广告映射显示“广泛”，未知值不猜。中途PowerShell默认编码读取中文JSON失败，显式UTF-8重读同一回执成功，未因此重采。
- 本会话scratch证据：`diagnostics-backend-fix2/`、`diagnostics-activation/`、`diagnostics-activation-final/`、`diagnostics-frontend-resume/`、`diagnostics-frontend-fix1/`。执行工具和命令说明：`deploy/local/business-diagnostics/`、`docs/release/business-diagnostics/`。

### 限制与未验证范围

V1 为规则证据诊断，不是完整 AI 根因引擎。历史上线时净利润广告口径未证实；**本轮用户已确认最终利润含全部费用，新源码按本节及第8节口径计算**。mart 仍缺 COGS/平台费分项，不能称每项成本根因已确认。30日广告关联、2000候选/20000广告行上限、缺日/归因与共享组限制保留。历史仅验代表性DE样本、一条完整搜索词链和三种iframe宽度；不等于本轮运行启用、全范围或模型验收。
