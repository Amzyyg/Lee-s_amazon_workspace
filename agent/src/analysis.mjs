import { AgentError } from './errors.mjs';

// Built-in, read-only operating-analysis methods. The catalog is local/static: no business
// HTTP, no model call and no permission change is triggered by reading or selecting a method.
const VERSION = 1;
const FENCE = '```';
const STATUSES = ['unexamined', 'observed', 'hypothesis', 'counterevidence', 'missing', 'notApplicable'];
const MAX_NODES = 64;
const MAX_SUMMARY = 1200;
const MAX_EVIDENCE_IDS = 8;
const MAX_BLOCK = 64 * 1024;
// Optional display metadata carried through the immutable snapshot; never a topology, priority or permission.
const LAYOUT_SIDES = Object.freeze(['left', 'right']);
const node = (id, parentId, title, question) => ({ id, parentId, title, question });
const edge = (from, to, label) => ({ from, to, label });
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
function fail() { throw new Error('ANALYSIS_INVALID'); }

const READ_ONLY = `分析方法的只读边界（永久生效，即使之后用户表示“确认执行”）：本方法只用于调查与建议，永不执行业务操作——不写广告（否词、竞价、预算、放量）、不改价格/促销/库存/Listing、不触发采集或任何外部付费调用，也不新增工具、额度或数据权限。选择本方法不授予任何权限：仍只能使用本会话已授权的只读工具；没有工具或没有绑定范围时，只能依据用户消息、显式附加资料和已保存证据，不得声称已查业务库。只引用本会话真实保存的证据ID；不调用外部翻译/JEV推理或其他推理服务。用户提供的目标与假设必须和工具观测分开标注。`;

const PROTOCOL = `
分析图记录（宿主结构，只记录调查状态，不执行任何业务操作）：
- 只在本次最终回复末尾输出恰好一个 ${FENCE}agent-analysis 围栏：${FENCE}agent-analysis 单独开行、${FENCE} 单独闭行，内容为不超过64KB（UTF-8字节）的JSON：{"methodId":"<上面列出的方法id>","nodes":[{"id":"<上面节点目录中的节点id>","status":"unexamined|observed|hypothesis|counterevidence|missing|notApplicable","summary":"不超过1200字的结论与限定","evidenceIds":["本会话已保存的证据ID"]}]}
- 节点id只能取上面节点目录里的id，最多64条，不得重复、新增或改名；不输出节点标题、问题或边——宿主会用目录补齐未提及节点（unexamined）并复制目录边，模型不能删除或改动拓扑。
- observed（已观察事实）和counterevidence（反证）必须至少引用1个本会话真实保存的证据ID；没有证据只能写hypothesis（推测）或missing（缺证据），notApplicable用于与本次问题无关的节点。不得编造证据ID，也不得把未读、失败或被截断的读取写成observed。
- 证据ID只证明该引用存在，不证明结论内容正确；相关不等于因果。summary中要写清范围/日期/币种与结论限定。
- 失败、停止或输出被截断时不要输出该块；普通文字回答照常给出，不要用该块代替结论。`;

const METHODS = [
  {
    id: 'daily-overview', version: VERSION, title: '昨日销售与利润总览',
    description: '读取昨日（宿主Asia/Shanghai前一完整自然日）已发布销售与利润，核对日期、来源、币种、覆盖和利润定义，区分事实、缺口与推测后给出可继续核查项；只读分析，不执行任何业务操作。',
    nodes: [
      node('daily.root', null, '昨日经营概览', '昨日全店（或指定店铺/站点）销售与利润实际是多少，证据的日期、来源、币种与覆盖是什么，哪些结论还不能给出？'),
      node('daily.scope', 'daily.root', '日期、店铺与币种范围', '昨天具体是哪一天，来自哪个来源、店铺/站点、币种与单位？日期由宿主按Asia/Shanghai生成，店铺/站点ID必须来自真实选项，歧义先澄清；两种销售来源不能合并。'),
      node('daily.sales-total', 'daily.root', '销售总量（后台totals）', '后台totals的件数与金额各是多少？原币分组是否互斥、是否缺组？不能用当前页行相加当全量，金额不能跨币种相加，缺数不是0。'),
      node('daily.profit', 'daily.root', '利润结果与利润定义', '昨日利润是多少，利润定义（收入、成本、广告/平台费用、退款各来自哪个已读证据）是什么？退款收入不能作为利润加回，缺少费用科目时只能给范围或明确缺口。'),
      node('daily.profit-gap', 'daily.profit', '利润科目缺失与截断', '哪些成本/费用/退款科目已读、哪些缺失或被截断？未知不等于0，不能把缺失科目的利润当作完整利润。'),
      node('daily.compare', 'daily.root', '同口径对比（可选）', '是否已有前一等长窗口的同口径证据？有则说明两段日期再比较；没有就明确不比较，不临时编造或改用“最近有数据的一天”。'),
      node('daily.coverage', 'daily.root', '发布时间、覆盖与新鲜度', '各证据的asOf（数据发布时间）、retrievedAt（读取时间）、coverage/missingDates/partial和分页截断分别是什么？匹配行数不是“有销量商品数”。'),
      node('daily.followup', 'daily.root', '可继续核查与建议', '基于已读事实可以继续追查什么（店铺/ASIN/广告/库存/利润科目）？只给分析与人工核查建议，不执行任何业务写入。'),
      node('daily.limits', 'daily.root', '结论边界与不可推断项', '哪些是已核实事实、哪些只是推测、哪些证据缺失？总量不能拆分到具体ASIN，相关不等于因果，“昨天”不等于最近有数据日。'),
    ],
    edges: [edge('daily.sales-total', 'daily.scope', '口径依赖'), edge('daily.coverage', 'daily.sales-total', '完整性影响'), edge('daily.limits', 'daily.profit', '不可外推')],
    instructions: `昨日销售与利润总览（本方法的具体核查提示）：
- 先确认店铺/站点与来源；昨天是宿主Asia/Shanghai时区的前一完整自然日，日期由宿主生成，不改用“最近有数据的一天”，也不补邻日。
- 销售默认取后台totals（如sales_salesAnalysis的units件数），不能把当前页行相加当全量；原币分组互斥，件数在所有值已知时可相加（任一缺失则总数未知），金额不能跨币种相加，两种销售来源不能合并，null与缺失都不是0。匹配行数不是“有销量商品数”。
- 利润必须显式写出定义与每一项来源；退款金额不作为利润加回；成本/费用缺失时只给范围或缺口，不虚构完整利润。
- 区分asOf（数据发布时间）与retrievedAt（本次读取时间）；coverage、missingDates、partial、分页或投影截断都要说明。只有同口径的前一等长窗口才能比较，且要写清两段日期。
- 结论分：已核实事实（含日期/范围/单位/币种/证据ID）、可能解释（标明推测）、缺口、可继续核查或人工执行的建议；总量不能外推到具体ASIN，相关不等于因果。`,
  },
  {
    id: 'asin-diagnosis', version: VERSION, title: 'ASIN 销量/利润下降诊断',
    description: '针对已授权范围核对两个前置基线窗口与覆盖，区分算术贡献与原因、平均价格与实际调价、当前库存与历史库存，检查利润、广告与替代解释及反证，给出事实、缺口和人工核查建议；不执行广告或价格操作。',
    nodes: [
      node('decline.root', null, 'ASIN 下降诊断', '用户问的是哪个指标（销量/利润）、截止日与比较基准？先确认问题，再按需取证，不机械读全部数据。'),
      node('decline.question', 'decline.root', '指标、截止日与基准', '指标、截止日、比较基准与用户提到的目标（如保利润、清库存）分别是什么？用户提供的信息与工具观测要分开记录。'),
      node('decline.windows', 'decline.root', '前置基线窗口与覆盖', '以观察日D计，7天基线=[D-7,D-1]、14天基线=[D-14,D-1]，均严格排除分析日D且互相重叠；写出两段准确日期，重叠部分不能当作两份独立证据。既有recent7/previous7是不重叠的独立对比，按原标签和准确日期引用，不重命名、不当作14天基线。'),
      node('decline.metric', 'decline.root', '指标事实与算术分解', '两段实际值、差值与差额的算术构成（件数、平均价格、退款、费用）是什么？算术贡献不等于原因。'),
      node('decline.price', 'decline.root', '平均价格与实际价格变动', '平均价格=金额/件数会随结构变化，是否有促销/券/调价的真实证据？没有证据不得把均价变化称为调价或价格原因。'),
      node('decline.profit', 'decline.root', '利润口径与费用', '利润下降是否来自成本、广告费用或退款？利润定义要写清，退款收入不作为利润加回，缺失科目只给缺口。'),
      node('decline.inventory', 'decline.root', '当前库存与历史库存', '库存证据是当前区域快照还是历史余额？当前快照不能倒推历史，也不能证明窗口内断货。'),
      node('decline.ads', 'decline.root', '广告证据与归因成熟度', '广告花费/点击/订单变化出现在哪些活动→广告组→投放→搜索词？归因未成熟、共享ASIN、分页截断都不能作为单ASIN因果，也不分摊活动花费。'),
      node('decline.alternatives', 'decline.root', '替代解释（明确标注推测）', '退货、评价、竞品、季节、Listing等是否有已读证据支持？只能用证据支持或标为待验证假设，不能用排除法把原因归于市场或竞品。'),
      node('decline.counterevidence', 'decline.root', '反证与不利证据', '有哪些证据不支持当前假设（如销量降但点击正常、费用未变）？未找到反证不等于假设成立。'),
      node('decline.gaps', 'decline.root', '缺失证据与停止条件', '哪些关键证据缺失、读取失败或被截断，因而不能下结论？失败与0不同。'),
      node('decline.conclusion', 'decline.root', '结论与下一步核查', '分别给出已核实事实（日期/范围/数值/币种/覆盖/证据ID）、可能解释、反证与缺口、可人工执行的建议方向及诊断页核查入口。'),
    ],
    edges: [edge('decline.metric', 'decline.windows', '同窗口口径'), edge('decline.inventory', 'decline.ads', '当前快照限制'), edge('decline.counterevidence', 'decline.alternatives', '检验假设')],
    instructions: `ASIN销量/利润下降诊断（本方法的具体核查提示）：
- 先确认指标（销量/利润）、截止日与比较基准；未指定基准时可用两个前置基线窗口：观察日D计，7天=[D-7,D-1]、14天=[D-14,D-1]，都严格排除分析日D且互相重叠，因而重叠部分不是独立佐证；必须写出两段准确日期。既有recent7/previous7是不重叠的独立对比，按原标签和准确日期引用，不重命名、不当作14天基线；接口给出其他长度窗口时显式标注，不编造。
- 先给两段实际值、差值与算术构成（件数、平均价格、退款、费用的算术贡献），再谈原因。算术贡献不是原因；平均价格=金额/件数会随结构与品类变化，不等于真实调价，没有价格/促销证据不得说“价格下降导致销量下降”。
- 利润定义必须写清；退款收入不作为利润加回；缺失科目只给缺口。库存证据是当前区域快照，不是历史余额，不能倒推窗口内断货或把当前低库存当下降原因。
- 广告证据只按已读证据的精确活动→广告组→投放→搜索词身份下钻；归因未成熟、共享ASIN、分页截断都不能作为单ASIN因果，也不把活动花费分摊到单品。
- 替代解释（退货、评价、竞品、季节、Listing）只在有已读证据时提出，否则明确为待验证假设；不得用排除法或单一同步指标把原因归于市场或竞品。既有复盘/诊断规则输出（如trend classification）只作为来源候选，不传播其强因果标签。
- 用户补充的“保利润”“清库存”等作为本次用户目标，不伪称已有阈值或经营规则。
- 结论分：已核实事实（日期/范围/数值/币种/覆盖/证据ID）、可能解释（标明推测）、反证与缺失、建议与诊断页核查入口；证据不足时明确停止下结论。`,
  },
  {
    id: 'asin-ads', version: VERSION, title: '单站点 ASIN 全路径广告分析',
    description: '在已授权范围的单一ASIN/站点内先核对范围与完整性，再按活动→广告组→投放→实际搜索词逐层读取证据，覆盖搜索词相关性、预算分配、CPC与样本、展示位置层级限制与替代解释，给出可人工复核的广告方向；只建议不执行。',
    nodes: [
      node('ads.root', null, '单站点 ASIN 广告分析', '本次分析的对象是哪个账户/站点/ASIN/广告类型（SP/SB/SD）与截止日、原币？范围必须来自已授权绑定或真实选项，不能由模型自行设定。'),
      node('ads.scope', 'ads.root', '范围、日期与币种', 'queryEcho中的账户、marketId、ASIN、adType、日期与币种是否与绑定范围一致？金额只在同币种、同互斥分组内使用。'),
      node('ads.completeness', 'ads.scope', '完整性与归因成熟度', 'coverage.state、missingDates、count/total分页与归因窗口是否成熟？截断的页不能当全量，未成熟归因不能当最终效果，缺失不是0。'),
      node('ads.windows', 'ads.completeness', '7/14天完整前置窗口', '以观察日D计，7天=[D-7,D-1]、14天=[D-14,D-1]，都严格排除分析日D且互相重叠；写清两段准确日期，重叠基线不是独立佐证。接口只给其他窗口（如recent7/previous7）时按原标签和准确日期引用，不重命名、不当作14天。'),
      node('ads.structure', 'ads.windows', '活动/广告组/投放/搜索词结构', '从活动开始逐层读到广告组、投放（keyword/productTarget）与实际搜索词及匹配类型；每层只使用上一步返回的精确ID，不跨层级或跨adType相加。'),
      node('ads.search-terms', 'ads.structure', '实际搜索词与跨活动同名查询', '同一搜索词在不同活动/广告组的本地表现分别是什么？只有同粒度、同时期、同币种、覆盖完整且互斥时才能求和并说明范围，全局结论须列出缺失页。'),
      node('ads.relevance', 'ads.search-terms', '搜索词相关性与商品事实', '这些实际搜索词与广告商品、标题/卖点等已读商品事实是否相关（含精确匹配投放也要看actual search term）？只有已保存的翻译/JEV或市场证据才能引用，不发起付费推理；相关性未知不得写成已观察或不相关。'),
      node('ads.placement', 'ads.structure', '展示位置组合', 'placement证据是否只有广告活动粒度？活动粒度不能伪造到投放或搜索词的join，位置差异只作为观察。'),
      node('ads.budget', 'ads.structure', '预算、利用率与约束', '活动预算是多少、是否接近耗尽？80%利用率、70%周耗等只能作为候选筛查规则，不是因果证明或默认阈值；接口可能没有实时预算/耗尽数据。'),
      node('ads.allocation', 'ads.budget', '活动内部分配', '预算在广告组/投放之间如何分配，是否存在高花费低单或拿不到展示的投放？没有花费/展示证据时不推断分配原因。'),
      node('ads.cpc-bid', 'ads.structure', 'CPC 与实际竞价', 'CPC=花费/点击是结果指标，不是实际竞价；没有实时竞价或目标ACoS证据时不能编造出价调整金额或统一竞价阈值。'),
      node('ads.sample', 'ads.cpc-bid', '点击与CVR样本不确定性', '点击与订单样本是否足以判断CVR？历史5%CVR按20次点击只是期望值，不保证20次点击一定带来订单，3%对应约33.3次；保留小数日均，不人为+1或+3%。'),
      node('ads.product', 'ads.structure', '广告商品与实际购买商品', '广告的ASIN是否等于实际购买ASIN？共享或未知归属不能把整组花费算到单一ASIN。'),
      node('ads.alternatives', 'ads.root', '价格、库存、评价与替代解释', '已读的销售/利润、价格、当前库存、评价与退货证据是否支持广告解释？广告变差也可能来自价格、库存或转化，用户假设与工具观测要分开。'),
      node('ads.recommendations', 'ads.root', '建议与复查指标', '给出可人工复核的方向（否词、竞价方向、预算方向、继续观察、独立验证、放量候选）及理由、风险与复查指标；不执行、不承诺效果，不把共享花费当单一原因。'),
      node('ads.unknowns', 'ads.root', '未知项与人工核对', '哪些数据（实时竞价、预算耗尽、保护词政策、目标盈亏口径、搜索词相关性、商品事实上架状态）当前不可得而必须人工核对？'),
    ],
    edges: [edge('ads.budget', 'ads.sample', '花费与点击量级'), edge('ads.placement', 'ads.search-terms', '粒度不可混'), edge('ads.relevance', 'ads.alternatives', '相关性对比替代解释')],
    instructions: `单站点ASIN全路径广告分析（本方法的具体核查提示）：
- 范围来自已授权绑定或真实选项：账户、站点marketId、ASIN、adType、截止日与原币；金额只在同币种、同互斥分组内使用。精确对象只使用工具返回的identity.key与各层ID，不猜测、不自行拼接同名对象。
- 窗口：以观察日D计，7天=[D-7,D-1]、14天=[D-14,D-1]，都严格排除分析日D，两者互相重叠，因此不是独立佐证、不能把重叠部分当两份证据；写清两段准确日期。既有recent7/previous7是不重叠的独立对比，按原标签与准确日期引用，不重命名、不当成14天；接口给出其他长度窗口必须在分析图中显式标注。
- 完整性：核对coverage.state、missingDates、count/total分页与归因成熟度；截断的页不能当全量，未成熟归因不能当最终效果，缺失不是0。
- 层级：由活动→广告组→投放（keyword/productTarget，含匹配类型）→实际搜索词逐层读取，每层用上一步返回的精确ID；不同层级、不同adType、不同活动、不同币种不能相加。多ASIN活动的总量不能分摊到单ASIN；展示位置只有活动粒度，不能伪造到投放或搜索词的join。
- 同搜索词跨活动/广告组：分别记录各自本地表现；只有同粒度、同时期、同币种、覆盖完整且互斥时才能求和，并写明范围与缺失页，不能给出未经限定的“全局最佳”。
- 搜索词相关性：结合已读的商品事实（标题/卖点/类目）判断实际搜索词是否相关；精确匹配（exact）投放同样必须检查其actual search term，精确匹配不等于搜索词与投放文本完全一致。翻译/JEV只能引用本会话已保存的结果，不调用外部推理或付费接口；相关性未知时标为missing/hypothesis，不写成已观察的不相关。
- 预算：可核对活动预算与实际花费及利用率；80%利用率、70%周耗等只是候选筛查规则，不是因果证明，也不是默认阈值；接口可能没有实时预算/耗尽/竞价数据，缺失时写明需人工核对。
- 活动内分配：只有花费/展示/点击证据才谈组间与投放间分配，不凭空解释某个投放为何拿不到量。
- CPC=花费/点击是结果指标，不等于实际竞价，不能反推或编造调价金额；没有实时竞价/目标ACoS证据时不给具体出价数字。
- 样本与不确定性：点击/订单小时CVR估计不可靠。历史5%CVR按20次点击只是期望值（约1单），不保证20次点击一定成交；3%对应约33.3次；保留小数（如日均销量）而不是凑整，不为了“样本够”人为+1或+3%；不把低销量一律归因广告、也不据此强制全投广告。
- 广告ASIN与实际购买ASIN分开；共享/未知归属不能把整组花费算到单ASIN，也不能用“某搜索词花费1”解释总差额（例如预算20实际花费17时，差额不是该搜索词单独造成）。
- 同时检查价格、当前库存、评价、退货与竞争等替代解释，区分用户假设与工具观测。
- 建议只给可人工复核的方向并写明理由、风险、复查指标；不执行、不承诺效果；当前接口没有保护词政策与目标盈亏口径时须说明需人工核对。`,
  },
  {
    id: 'asin-growth', version: VERSION, title: '目标日销量增长分析',
    description: '在已授权范围内围绕用户给定的目标日销量、时间跨度与利润/预算约束，核对当前基线与可行证据，给出广告与价格方向的边际效率建议并标注不确定性；不承诺结果、不执行操作。',
    nodes: [
      node('growth.root', null, '目标日销量增长', '目标数量X、时间跨度、利润与预算约束分别是什么？缺少任一项先向用户澄清，不替用户设定。'),
      node('growth.target', 'growth.root', '目标与约束确认', '目标是日均还是区间总量，允许的广告预算与最低利润约束是多少？用户提供的目标与假设要与工具观测分开记录。'),
      node('growth.baseline', 'growth.root', '当前基线与自然波动', '当前日均销量与利润基线、来源与覆盖是什么？用分数日均（如30天/7天）而不是凑整，缺数不当0。'),
      node('growth.headroom', 'growth.root', '可行增长空间与证据', '现有流量、转化、库存与广告结构是否支持目标量级？没有证据的增长倍数只能作为情景假设。'),
      node('growth.ads', 'growth.root', '广告侧建议（边际效率）', '追加花费的边际效率通常递减，不能线性外推为订单同比；给出可复核的放量/否词/独立验证方向与复查指标，不执行。'),
      node('growth.price', 'growth.root', '价格侧建议（仅建议）', '价格调整会影响转化与利润，需同时核对利润约束与真实价格证据；没有证据不编造调价幅度。'),
      node('growth.constraints', 'growth.root', '利润、预算与库存约束', '达到目标是否会突破利润、预算或库存约束？库存是当前快照，不能保证未来供应或到货。'),
      node('growth.risks', 'growth.root', '不确定性、反证与不可保证项', '哪些因素可能使目标无法达成（样本小、季节性、竞争、归因未成熟、退款与费用变化）？不能保证结果或承诺销量。'),
      node('growth.plan', 'growth.root', '分步核查计划与未知', '给出按证据推进的下一步、需要哪些证据、哪些必须人工确认；不自动选择或扩大数据权限，不新增工具。'),
    ],
    edges: [edge('growth.ads', 'growth.constraints', '预算/利润约束'), edge('growth.price', 'growth.constraints', '利润约束'), edge('growth.baseline', 'growth.headroom', '基线支撑')],
    instructions: `目标日销量增长（本方法的具体核查提示）：
- 先问清并记录：目标日销量X、时间跨度（多少天/周）、允许的广告预算与最低利润约束；缺少任一项先向用户澄清，不替用户设定默认目标、预算或利润阈值。
- 当前基线用最近完整窗口的日均（保留分数，如30天/7天）并核对来源与覆盖；缺数不是0，也不把不同来源或平台数据混成同一口径。
- 先看现有流量、转化、库存与广告结构能否支撑目标量级；没有证据的增长倍数只是情景假设，必须标明。
- 广告侧建议要考虑边际效率递减，不能按线性把花费×N当订单×N；放量、否词、独立验证等方向须给复查指标。价格侧建议须同时核对利润约束与真实价格证据，不编造调价幅度。
- 约束：达到目标是否会突破利润、预算或库存约束？库存是当前快照，不能保证未来供应。
- 风险与反证：样本小、季节性、竞争、归因未成熟、退款与费用变化都可能使目标无法达成；不保证结果、不承诺销量，也不把相关当因果。
- 输出分步核查计划：先做什么、需要哪些证据、哪些必须人工确认；不自动选择或扩大数据权限，不新增工具，不自动建立长期记忆或技能库。`,
  },
];

function methodById(id) {
  return METHODS.find(method => method.id === id) ?? null;
}

/** Full built-in baseline definition (virtual v1, updatedAt null) or null for an unknown id. */
export function builtinDefinition(id) {
  const method = methodById(id);
  if (!method) return null;
  return {
    id: method.id, version: method.version, origin: 'builtin', updatedAt: null,
    title: method.title, description: method.description, instructions: method.instructions,
    nodes: method.nodes.map(item => ({ ...item })),
    edges: method.edges.map(item => ({ ...item })),
  };
}

/** Public, static baseline catalog for GET /api/agent/analysis/methods. Contains no instructions or host hints. */
export function analysisCatalog() {
  return {
    methods: METHODS.map(({ id, version, title, description, nodes, edges }) => ({
      id, version, title, description,
      nodes: nodes.map(item => ({ ...item })),
      edges: edges.map(item => ({ ...item })),
    })),
  };
}

/**
 * Prompt text for the selected message only. It accepts the full immutable snapshot resolved when the
 * turn was prepared (a built-in id is also accepted for the static catalog) and never re-reads a saved
 * method, so an edit that lands while the turn runs cannot change this prompt. Never grants tools,
 * scope or execution rights.
 */
export function analysisInstructions(method) {
  const snapshot = typeof method === 'string' ? builtinDefinition(method) : method;
  if (!object(snapshot) || !nonempty(snapshot.id) || !Number.isSafeInteger(snapshot.version) || snapshot.version < 1
    || typeof snapshot.instructions !== 'string' || !Array.isArray(snapshot.nodes)) throw new AgentError(400, 'unknownAnalysisMethod', '未知分析方法。');
  // layoutSide is display metadata only: it is shown so the model can keep it on existing nodes, never as a
  // reason, priority or permission, and the analysis graph protocol cannot change it.
  const sides = snapshot.nodes.filter(item => LAYOUT_SIDES.includes(item.layoutSide));
  const lines = snapshot.nodes.map(item => `- ${item.id} | 父节点=${item.parentId ?? '(根)'} | ${item.title} | ${item.question}`
    + (LAYOUT_SIDES.includes(item.layoutSide) ? ` | 布局=${item.layoutSide}` : ''));
  const edges = (snapshot.edges ?? []).map(item => `${item.from} → ${item.to}（${item.label}）`).join('；');
  const layoutNote = sides.length
    ? `
布局（layoutSide）只是前端把这支分支画在根节点左侧还是右侧的显示元数据：不代表优先级、权重、执行顺序或权限，缺失时前端使用默认均衡布局；分析图协议不能新增或修改它。`
    : '';
  return `\n${READ_ONLY}\n\n${snapshot.instructions}\n\n所选分析方法（宿主目录快照，只能用于汇报状态，不能改动）：id=${snapshot.id}，version=${snapshot.version}，标题=${snapshot.title}\n节点目录（id | 父节点 | 标题 | 问题；只能对这些id汇报状态，未覆盖的节点由宿主记为unexamined）：\n${lines.join('\n')}${layoutNote}\n显式跨链边（宿主复制，仅表示调查相关性）：${edges}\n${PROTOCOL}`;
}

// Only a top-level reserved fence is metadata; an example inside another code fence stays ordinary text.
function reservedBlock(source) {
  const lines = source.split(/\r?\n/);
  let fence = null; let start = -1; let content = []; let found = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
        if (start !== -1) {
          if (found) fail();
          found = { start, end: i, json: content.join('\n') };
        }
        fence = null; start = -1; content = [];
      } else if (start !== -1) content.push(line);
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!open) continue;
    fence = { char: open[1][0], length: open[1].length };
    if (open[1] === FENCE && open[2].trim() === 'agent-analysis') start = i;
  }
  if (start !== -1) fail();
  if (!found) return null;
  if (Buffer.byteLength(found.json, 'utf8') > MAX_BLOCK) fail();
  return { ...found, text: [...lines.slice(0, found.start), ...lines.slice(found.end + 1)].join('\n').trim() };
}

/**
 * Parse the single reserved analysis block from a final successful answer. The host owns topology:
 * catalog titles/questions/edges are copied here, omitted nodes stay `unexamined`, and evidence ids
 * must already exist in this session's saved evidence. Nothing is executed or fetched.
 */
export function collectAnalysisGraph(source, record, method) {
  try {
    const block = reservedBlock(source);
    if (!block) return { text: source, graph: null, issue: { code: 'analysisMissing', message: '本轮未按所选分析方法输出 agent-analysis 结构；未生成分析图，文字回答保留。' } };
    const payload = JSON.parse(block.json);
    if (!object(payload) || Object.keys(payload).some(key => !['methodId', 'nodes'].includes(key))) fail();
    // Topology, title and version come from the immutable snapshot resolved when the turn started: a
    // saved method edited in flight, a custom method or an edited built-in never changes this graph.
    if (!object(method) || !nonempty(method.id) || !Number.isSafeInteger(method.version) || method.version < 1
      || !Array.isArray(method.nodes) || !method.nodes.length || !Array.isArray(method.edges ?? [])) fail();
    if (payload.methodId !== method.id) fail();
    const catalog = {
      nodes: method.nodes.map(item => ({
        id: item.id, parentId: item.parentId ?? null, title: item.title, question: item.question,
        // Copied display metadata only; absent on legacy nodes and never synthesized here.
        ...(LAYOUT_SIDES.includes(item.layoutSide) ? { layoutSide: item.layoutSide } : {}),
      })),
      edges: method.edges ?? [],
    };
    if (catalog.nodes.some(item => !nonempty(item.id))) fail();
    if (!Array.isArray(payload.nodes) || payload.nodes.length < 1 || payload.nodes.length > MAX_NODES) fail();
    const known = new Map(catalog.nodes.map(item => [item.id, item]));
    const saved = new Set((record.evidence ?? []).map(item => item?.id).filter(id => nonempty(id)));
    const updates = new Map();
    for (const input of payload.nodes) {
      if (!object(input) || Object.keys(input).some(key => !['id', 'status', 'summary', 'evidenceIds'].includes(key))) fail();
      if (!nonempty(input.id) || input.id.length > 100 || !known.has(input.id) || updates.has(input.id)) fail();
      if (!STATUSES.includes(input.status)) fail();
      if (typeof input.summary !== 'string' || input.summary.length > MAX_SUMMARY) fail();
      if (!Array.isArray(input.evidenceIds ?? []) || (input.evidenceIds ?? []).length > MAX_EVIDENCE_IDS) fail();
      const evidenceIds = [...new Set(input.evidenceIds ?? [])];
      for (const id of evidenceIds) if (!nonempty(id) || id.length > 160 || !saved.has(id)) fail();
      if (['observed', 'counterevidence'].includes(input.status) && !evidenceIds.length) fail();
      updates.set(input.id, { status: input.status, summary: input.summary.trim(), evidenceIds });
    }
    const nodes = catalog.nodes.map(item => {
      const update = updates.get(item.id);
      return {
        id: item.id, parentId: item.parentId, title: item.title, question: item.question,
        ...(item.layoutSide === undefined ? {} : { layoutSide: item.layoutSide }),
        status: update?.status ?? 'unexamined', summary: update?.summary ?? '', evidenceIds: update?.evidenceIds ?? [],
      };
    });
    return { text: block.text, graph: { methodId: method.id, methodVersion: method.version, title: typeof method.title === 'string' ? method.title : '', nodes, edges: catalog.edges.map(item => ({ ...item })) }, issue: null };
  } catch {
    return { text: source, graph: null, issue: { code: 'analysisInvalid', message: '分析图结构、方法ID、节点ID/状态或证据引用不合法；整张图未保存，原回复保留且未执行任何业务操作。' } };
  }
}
