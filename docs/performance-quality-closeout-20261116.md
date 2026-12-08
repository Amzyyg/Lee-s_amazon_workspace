# 性能与数据质量：有界收尾（2026-11-16）

## 当前结论

- **已落地并本机启用本轮选定修复**；不是全站秒开，也不代表源采集/历史覆盖全部修复。源码/离线、真实只读SQL、实际本机HTTP及本机加载分别见下方。
- 当前本机API PID9092，运行 `tmp/performance-quality-20261116/api-20261116/`；Vite5174 PID21564、Agent5091 PID21352与原三隧道保持。API仅回环5080，由PI后台任务`51f35b61-f570-46ca-80b1-810c258be226`承载，非自启服务；今后操作须重新核对PID。
- **本批性能/质量修复后续已获独立授权并发布云端（2026-11-16 11:13 +08）。** 静态/API`performance-20261116T030911Z`；仅API重启，Agent/Web/三容器保持，当前模型revision9/2渠道及12会话/25私有文件保全。17项服务器＋12项公网及真实响应parser、准确包/回退唯一见[云端发布](./release/server-workbench/PERFORMANCE-RELEASE-20261116.md)。下方未发布描述只属于此前本机阶段，不覆盖此实际启用事实。
- 不改schema/index/业务规则/排程，不补历史、不采集或调用付费模型；零业务写入、零供应商请求。真实数据读取限本轮点名的mart/失败元数据。

## 协作与取舍

用户要求Astra、Opus、Sonnet、Fable、DeepSeek一起调查，按独立议题并行、无代理互辩或递归委派：

| 成员 | 实际参与及主要结论 |
|---|---|
| Astra | 广告SQL源码与历史计划：小范围请求仍物化无关市场/活动历史；日趋势的物化producer仍读取不消费的关键词/投放历史。提出3项，采纳前两项；totals-only loader后置。 |
| Opus | 数据口径：ConversionTracker仅按币种/月去重，会覆盖不同账户实际使用的不同汇率证据。另提出广告coverage来源细分与库存多快照时间提示，未纳入本批，不能把这两项称已落地。 |
| Sonnet | 前端重复请求：广告详情页签返回重复读取、复盘深链接恢复的独立目标/搜索词读取串行。两项已实现；诊断面包屑缓存未做，避免扩展缓存范围。 |
| Fable | 启动失败：Claude运行器2.1.280不支持该模型，要求2.1.290或更新。未读取/分析/修改文件，不称五方全部参与成功；未升级工具或擅自换模型。 |
| DeepSeek | 诊断重复product证据、覆盖gate全账户扫描、区域映射跨账户宽扫描；独立完成本批全部后端实现及专项。最终按具体缺陷追加汇率decimal scale规范化，不由主代理接管。 |

主代理核对源码/接线、负责Agent发布、SQL/HTTP实测、最终本机加载与记录。没有把成员建议当所有人一致通过或真实运行证据。

## 实际实现

### 广告SQL

- `AdvertisingQueries.LayerCte(kinds)`只将shops/sites/campaigns/市场限定keys四类安全身份条件提前到MATERIALIZED layer；下游原过滤保留。没有把adType/币种/state/targeting/portfolio/name/owner/ASIN/SKU过滤塞入历史证据，没有增加起始日下界。
- `CampaignMetaCte`使用固定campaign-only kind供`DailySql`；其余latest/scoped_meta/事实投影不变，仍保留account、业务日和原币种至FX阶段；不连接月分区cohort造成日事实倍增。
- 分类列表仍使用原完整证据链，cohort消费者和投影未替换。提供确切SQL/参数提取接缝，实际对照从程序集静态属性提取，不启动服务或连接数据库。

### 诊断与每日复盘

- ASIN详情的product报表证据在同一RepeatableRead中读取一次，供活动根与关联证据复用。
- SalesPublicationSql实际行计数与coverage读取均限定已有`@account`，原发布完整性gate不改。
- Shops的FBA区域证据子查询可限定账户；options仍不限定，单店诊断及共用每日复盘调用传确切来源账户。共享UK/EU、区域歧义、label规则不改。
- SalesEmptyScopeSql跨账户空范围判定未改，不将调查建议擅自变为数据政策调整。

### 汇率说明质量

- `ConversionTracker.Use`按币种/月/精确汇率值/字段去重，保留多个账户实际使用的不同rate/field；不暴露账户，不改变Factor金额换算。
- rate key使用invariant `G29`，使7.8与7.80等数值相同但scale不同的记录正确去重；不同值、字段和月份仍分开。显示金额/汇率字符串格式不改。

### 前端

- `useReportLoader`只在同一挂载详情页、同一完整请求与revision、原handle仍success/loading时复用；idle/error、Apply/刷新、日期/币种/身份/分页/排序/下钻改变仍读取。头部活动存在性验证不动。
- `restoreAdDrill`在完整URL身份已知时按campaign→targets→terms调用次序启动独立读取，再等待targets/terms；前一调用的同步reset先发生。普通依赖响应挑选下一项的点击链保持串行；scope/迟到/失败仍由原composable处理。
- 新身份reset清gate后首次返回页签可能安全地多读一次，未为消除这一小项扩展状态机。

## 已执行检查

### 离线与构建

- 后端API及checks在本会话scratch隔离构建，最终0警告0错误，不覆盖运行中DLL，不安装依赖。
- DeepSeek定向结果：advertising-performance107、business-diagnostics134、sales-currency最终101；直接关联回归overview37、overview-anomalies209、daily-review44、performance-goals95、advertising-cumulative11均通过。套件无DB/网络；可选advertising-parity因未配置连接明确skipped，**该跳过不是实库通过**。
- 最后仅Currency key的G29小改重新构建、复测sales-currency101；最终DLL四段SQL与已实测候选逐字节一致，未机械重跑无关套件或SQL。
- Sonnet前端：新增report-load-reuse17、daily-review36、detail-polish11、ads-12、asinBinding6、useRequest7及生产/测试类型通过。真实watcher＋useRequest、真实detail composable＋deferred fetch验证重返、在途、失败、刷新、scope替换及并发恢复。主代理核对实际接线。
- 主代理最终`npm.cmd run build`含vue-tsc通过，外层exit0；既有>500kB warning保持。未做浏览器，不称视觉/真实交互验收。

### 同快照真实只读SQL

SQL提取来源：旧保留API DLL `tmp/ui-performance/candidate-ads-20261107-225204/Yfn.Workbench.Api.dll`，SHA `f63aa5652884d9c74fffc4266dc4dac53614539dc7f197e607cd16af412fea8a`；新/最终DLL与SQL指纹见回执及本机清单。旧SQL物化历史结构已断言，与本轮针对的旧路径一致；本机HTTP另与实际切换前进程对照。

固定范围：账户`jijia-main`、市场49、活动106880036415071；当前窗11-09…11-15，跨月窗10-27…11-02；默认日趋势不限定市场/活动。每次独立TXT、严格SSH主机身份、repeatable-read read-only、reader角色、statement/lock timeout及ROLLBACK；不改数据库配置、索引、结构、数据或缓存。

| 比较 | 旧/新行数 | EXCEPT ALL双向差异 |
|---|---:|---:|
| 单活动cohort | 1 / 1 | 0 / 0 |
| 跨月单活动cohort | 1 / 1 | 0 / 0 |
| 默认日趋势 | 28 / 28 | 0 / 0 |
| 指定账户诊断发布gate | 30 / 30 | 0 / 0 |
| 指定账户店铺区域 | 20 / 20 | 0 / 0 |

一次旧/新计划采样（未预热、未交替多轮或压测，不能称稳态）：

| 查询 | 旧执行 | 新执行 | 旧/新临时读写blocks |
|---|---:|---:|---|
| 单活动cohort | 8330.733ms | 245.260ms | read6734→0，write3367→0 |
| 默认日趋势 | 8139.616ms | 1829.192ms | read752→722，write4119→1442 |

### 本机HTTP与正式加载

旧正式5080与临时候选5081，各端点每侧一次；私有Key仅内存，响应正文不落盘，只存hash/状态/时间。候选包含自身首请求JIT，数据库缓存等也影响样本：

| 端点 | 旧 | 新候选 | 完整响应核对 |
|---|---:|---:|---|
| 限单活动campaign list | 11102.58ms | 4387.06ms | 字节一致 |
| 同范围overview | 15520.66ms | 2210.98ms | 字节一致 |
| 单ASIN诊断 | 14265.86ms | 13103.69ms | 仅排除generatedAt后结构/全部字段/数组顺序一致；改善较小，仍慢 |

- 最终仅API本机22276→9092，20个deps白名单公共运行文件落于项目tmp，配置、管理员、Agent模型/runtime指纹保持；Vite/Agent/隧道保持。原产物留作回退，没有改本机或云端业务数据。
- 最终G29修正后的DLL再次提取四段SQL，均与实测SQL逐字节一致。后台运行路径不依赖临时build DLL。
- 启用后单样本与十多分钟前的hash不同（`07-enabled-sample.json`保持ok=false，HTTP200），不能改判成功。新鲜启动旧API到临时5081进行一次对照（`08-fresh-http-compare.json`）：旧18683.52ms/新2940.07ms、完整字节一致、差异路径0。证明当前新旧输出一致；跨时点变化根因未确定，不据此归因业务变化或代码缺陷。
- 临时5081两次预览均按实际命令/PID关闭，最终无监听。直连新API健康200；匿名业务401。匿名Vite健康401来自现有登录门禁，不是预期200：该探测不计成功健康检查，没有放宽认证；API重启后需重新登录。
- 两个本地脚本问题已定点解决：中文进程路径输出明确UTF-8后精确身份门禁通过；runtime登记实际为按name数组，只更新local-api PID/时间。没有因此重启已成功启动的API。秘密未回显。

## 新鲜数据质量核查与仍未解决项

只读窗口按11月9日至执行时近期任务；自然位单元格统计另限11-09…11-15，不混淆两者：

- Top10039次completed、1次`RESPONSE_INCOMPLETE`；单次失败为同项目DE、11-13。已存response161/162各100商品，163为0；本次未读完整正文/分页total，**不能确诊是完整性门禁缺陷或重试可修复**，也不能把200条发布为完整快照。
- 关键词24次completed、8次`MCP_TOOL_ERROR`，失败均同项目IT、Sorftime主源。最新失败的response1532是西柚补源，HTTP200但`result.isError=true`，已存文本包含quota/credit词。只能说“有上游错误/配额相关线索”，不能据简单词匹配断言余额耗尽、凭据无效或已查明全部失败根因。
- 已执行自然位检查单元格：342有数据，125 noData，23 requestFailed；这是检查证据，不是全部监控词历史覆盖率，也不直接代表最终矩阵缺失数（真实排名可覆盖缺失标记）。未检查不当失败。
- 不重采、不改provider/Key/排程、不补历史或清失败账本；后续若继续，应基于上述精确失败身份，有界读取已存响应的业务错误/分页元数据，再决定必要修复或另行授权供应商调用。
- 广告coverage分来源诊断、库存多快照最旧时间提示、剩余异常/诊断慢查询、totals-only广告路径仍未纳入本批，不能宣称全站性能/全部数据质量已结束。

## 证据与下一步

- 脱敏回执：`tmp/performance-quality-20261116/{01-inspect,01a-inspect,02-parity,03-plans,04-diagnostic-parity,05-local-http,06-source-evidence,07-enabled-sample,08-fresh-http-compare,local-runtime,local-stopped,local-enabled}.json`。完整计划在03-plans，摘要不是另一份事实源。
- 分步TXT：[摸底](./release/server-workbench/performance-quality-20261116-01-inspect.txt)、[回执恢复](./release/server-workbench/performance-quality-20261116-01a-inspect.txt)、[广告等价](./release/server-workbench/performance-quality-20261116-02-parity.txt)、[计划](./release/server-workbench/performance-quality-20261116-03-plans.txt)、[诊断等价](./release/server-workbench/performance-quality-20261116-04-diagnostic-parity.txt)、[失败元数据](./release/server-workbench/performance-quality-20261116-06-source-evidence.txt)。
- 第一次摸底JSON聚合输出为多行，解析失败回执保留；改为JSONB单行后恢复成功，未扩大查询、未重放写入。后续计划改用JSONDecoder逐对象解码并保留完整有界计划。
- **本批源码/本机及后续独立云端发布均完成，无发布阻塞；全站/视觉及源端问题未闭环。** 用户刷新并正常重新登录使用。后续未结项不自动扩围，不重放本轮批次或覆盖cloud private；当前云端事实唯一见上述发布。
