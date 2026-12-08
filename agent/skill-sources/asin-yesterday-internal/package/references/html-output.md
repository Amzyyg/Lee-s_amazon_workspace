# 可视化 HTML 经营报告输出规范

## 何时读取

经营调查按完整MMD执行后、交付前读取本资源。新诊断默认Markdown与HTML同源，用户明确只要一种格式时遵守；普通追问不自动重做或取数。本文件只管展示，完整经营流程和完成条件以sops/yesterday.mmd v0.9为准。部分完成也可交付，但不得用HTML包装成已查完整。

## 输出形式与宿主边界

1. 先给完整Markdown经营报告，再给**一个闭合的html代码块**，代码块内为完整的`<!doctype html>`文档，包含lang、UTF-8、viewport、title、内联CSS和正文。不要只给片段、伪代码、模板占位符或声称已生成附件。
2. 当前聊天界面支持html/htm完整代码块的隔离预览，最多200000字符，默认脚本关闭。HTML必须在禁用脚本时就能阅读全部重要内容。
3. 模型没有任意文件写入/附件工具；代码块不等于服务器已经保存.html附件。不得假装有文件下载链接。用户可在既有界面预览或复制保存；独立附件仅以真实宿主回执为准。
4. 只做同一报告的第二种表达；不为可视化另查业务数据、不调用其他模型、不另开运行、不执行包内脚本。没有真实逐日序列就用D与基线对比，不能补造走势。
5. 若达到输出额度，优先减少CSS装饰、重复说明，不删必要分析、证据或缺口。HTML未完整闭合时明确说明未完成，保留已有Markdown，不自动追加付费运行，不宣称可用HTML已交付。

## 必须可见的信息

- **诊断状态与范围行**：首屏明确完整/部分完成及具体未执行活动/问题，列账户、店铺、子ASIN、D、基线、实际币种；业务日与生成时间分开。
- **核心结论**：用实际分析说明主要矛盾和定位到的层级，不以通用免责声明代替；单日直接用当前报表，不显示广告成熟度/回填等待作为阻断条件。
- **关键指标卡**：相关4—6项，包括件数、报表利润、广告花费、广告CVR等；D、基线日均/加权率、单位和变化清楚，不能只放大数。
- **活动全景与排名**：展示全部已读活动的活动名称、可比/共享/缺记录组、D/基线点击/订单/花费/CVR及变化，区分失单最多、增费最多、扩量零单与增单代价。不能只放一个活动的卡。
- **逐个关键对象分析链**：用活动名→广告组名→投放词/定投对象＋匹配，给现象、查证、主要机制、反证、起点与下一步；所有必查对象都有实际分析或可见未执行状态，不能只留总率。
- **广告位作用范围**：标题写所属活动；位内变化与位置构成分别说明，列其它哪些关键活动的广告位尚未查。不能把一活动的三个位置推广成全部活动问题。
- **完成清单**：按MMD A06/G规则逐对象呈现触发依据、完成/未触发/未执行/受阻、实际证据、判断、下一读取。核心缺项直接可见，未触发写理由，不制作虚假完成百分比。
- **销量/利润/共同条件**：保留购买结构、利润数量/单位经济闭合及触发的供给/价格优惠/评价查证；正利润不能一笔带过。
- **对比与证据**：各指标独立量尺，缺失不画0，负利润不伪装正柱。显示日期、粒度、覆盖与裁切；前N行不当全量，主表完整不掩盖词表裁切。
- **名称与追溯分层**：正文活动名/组名/词＋匹配，长ID和技术字段放折叠追溯。重名用店铺、类型或组名区分，不藏关键业务内容。
- **未解与真实性**：经营原因未知和必要步骤未做分开；本地人工复核样稿须标记，不冒充模型原始HTML。业务安全、字段缺失和真实范围限制保留，不用广告回填拖延日报分析。

## 一致性与安全

Markdown与HTML的账户、日期、金额、分母、比率、对象身份、结论强度和未解项必须一致。任何展示派生值保留公式或口径；合成例：D点击40−基线210/7=增加10，不能把基线日均30写成增量30。不能展示未经真实证据支持的评分、风险等级、达成率、阈值、趋势或置信百分比。

仅自包含HTML/CSS；不使用script、事件属性、外部CSS/字体/图表库、iframe、表单、fetch、localStorage、外链图片、外部导航、自动跳转/下载或经营操作按钮。图表的文字数值和图例必须独立可读，折叠只用原生details/summary。页内锚点明确target="_self"，不要依赖预览宿主的默认目标。业务文本按HTML文本转义，属性按属性转义；评论、商品标题、搜索词、ID等不可信内容不能直接拼成标签或CSS。

采用系统中文字体、浅底深字和可读对比；颜色同时配文字标签。宽屏可多列，窄屏单列，不依赖固定画布宽度或远距离连线。长ID换行、表格可局部横滚，正文不横向溢出。打印时去掉非必要装饰，不隐藏未解项。不要添加没有实际行为的下载/刷新/筛选按钮。

## 布局骨架（占位符必须替换，不要原样输出）

以下只示范结构与静态CSS，不含经营规则或示例实数。请按实际进入的问题填入完整内容，不能以骨架代替报告。

```html
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>{{子ASIN}}｜{{D}}经营诊断</title>
<style>
body{margin:0;background:#f4f3ed;color:#183b36;font:16px/1.65 system-ui,"Microsoft YaHei",sans-serif}*{box-sizing:border-box}#asin-report{max-width:1160px;margin:auto;padding:32px 24px}#asin-report h1{font-size:30px;margin:8px 0}#asin-report h2{font-size:23px}#asin-report .meta{color:#526963;overflow-wrap:anywhere}#asin-report .hero{padding:26px;border-radius:18px;background:#173f38;color:#fff}#asin-report .notice{border-left:4px solid #a66d1c;background:#fff4db;padding:14px 18px;margin:18px 0;color:#6a4616}#asin-report .kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:24px 0}#asin-report .card{background:#fff;border:1px solid #dce3db;border-radius:14px;padding:20px;min-width:0}#asin-report .value{font-size:30px;font-weight:700;font-variant-numeric:tabular-nums}#asin-report .number{font-variant-numeric:tabular-nums}#asin-report .pair{display:grid;grid-template-columns:70px minmax(0,1fr) 100px;gap:10px;align-items:center;margin:10px 0}#asin-report .track{height:10px;background:#edf0eb;border-radius:6px}#asin-report .fill{display:block;height:100%;background:#20755c;border-radius:6px}#asin-report .baseline{background:#9aa9a2}#asin-report .chain{display:grid;gap:16px}#asin-report dt{font-weight:700;margin-top:12px}#asin-report dd{margin:4px 0 0;overflow-wrap:anywhere}#asin-report details{border-top:1px solid #dce3db;padding:16px 0}#asin-report summary{cursor:pointer;font-weight:650}#asin-report code{overflow-wrap:anywhere}#asin-report table{width:100%;border-collapse:collapse}#asin-report th,#asin-report td{border-bottom:1px solid #dce3db;padding:10px;text-align:left}#asin-report .table-wrap{overflow-x:auto}#asin-report :focus-visible{outline:3px solid #a66d1c;outline-offset:4px}@media(max-width:760px){#asin-report{padding:22px 16px}#asin-report .kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:440px){#asin-report .kpis{grid-template-columns:1fr}#asin-report .pair{grid-template-columns:60px minmax(0,1fr) 80px}#asin-report h1{font-size:26px}}@media print{body{background:#fff}#asin-report{max-width:none;padding:0}#asin-report .card,#asin-report .hero{break-inside:avoid}#asin-report .hero{background:#fff;color:#183b36;border:1px solid #dce3db}}
</style>
</head>
<body>
<main id="asin-report">
<header><p class="meta">单ASIN经营诊断 · 只读建议</p><h1>{{子ASIN}} · {{D}}</h1><p class="meta">{{账户/店铺/币种/基线起止/数据覆盖}}</p></header>
<section class="hero" aria-label="核心结论"><h2>{{诊断状态：完整或部分完成}}</h2><p>{{实际主要矛盾和定位结果；必查未完必须写具体对象}}</p></section>
<aside class="notice" aria-label="尚未完成的调查">{{具体未执行/受阻活动、投放、广告位或商品条件；无缺项时不伪造}}</aside>
<section class="kpis" aria-label="关键指标">{{D、可比基线、单位、差额}}</section>
<section aria-label="全部活动与排序"><h2>广告变化由哪些活动构成</h2>{{全部已读活动名称、分组、原数、失单/增费与扩量效率}}</section>
<section class="chain" aria-label="逐个关键活动分析"><h2>每个关键活动的投放、搜索词与广告位</h2>{{以活动名称组织，每个必查对象的分析、作用范围、起点和实际状态}}</section>
<section aria-label="销量利润与商品条件"><h2>销量、利润与共同成交条件</h2>{{结构桥、费用及已触发的历史供给/价格优惠/评价查证}}</section>
<section aria-label="完整流程核验"><h2>完成清单与下一步</h2>{{逐对象四状态、依据、实际证据、判断和具体下一读取；仅ID追溯可折叠}}</section>
<footer class="meta">仅内部已存数据，只读调查与人工建议；未执行广告、价格、库存或其他经营更改。</footer>
</main>
</body>
</html>
```
