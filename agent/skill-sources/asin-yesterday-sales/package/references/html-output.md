# 固定运营报告 HTML v2

## 目标与同源规则

使用下方唯一完整模板输出完整Markdown之后的一个闭合html代码块。模板版本`asin-yesterday-sales-report-v2`固定，报告以经营判断、已拆对象和处理优先级为主；不再把事实/解释/不能证明列为每个问题的三栏。生成HTML之前[M08](../sops/08-priorities.md)必须已经取得必要调查结果，不能为填模板再发起第二轮分析。

固定七区块：①经营判断executive；②趋势与指标trend；③活动增减contributors；④问题拆解problems；⑤优化机会opportunities；⑥优先处理actions；⑦补充信息appendix。章节顺序和表头固定，重复单元按实际对象条数扩展。核心问题具体词/目标表在正文，不折叠、不只给TopN。无实际问题/机会时如实写无，不凑三条。

文字和HTML的范围、日期、单位、数字、对象清单、判断、建议及关键缺口一致。重要未知放`important_note`或对应问题的短句；精确ID、查询过程、证据号和完整指标放补充，不主导版面。所有技术限制仍遵守数据契约，不删除重要信息来美化结论。

## 字段与重复单元

- 所有`{{field}}`仅填纯文本，先转义`& < > " '`。不将业务文本作为HTML/CSS/属性/URL执行，不添加script、事件、外网、图片、表单或假下载按钮。固定锚点保留target=_self。
- 全局：shop/site/asin/date、scope_text（账号/窗口/业务日历/币种简述）、report_notice（正式只读报告或明确合成/占位标签）、headline、executive_summary、first_action、important_note（无关键缺口可空）。
- 四个摘要卡：units_value/units_change、orders_value/orders_change、ad_orders_value/ad_orders_change、spend_value/spend_change。数字必须有单位，与补充指标相同；未知写未提供，不补0。
- `TREND_ROWS`：trend_date/units/orders/ad_orders/spend/comment。只填真实可用日序列，缺列不虚构。无日序列保留一行说明；不能把比较窗口均值伪装日数据。
- `CAMPAIGN_ROWS`：campaign_name/baseline/clicks/orders/spend/finding；数值槽位展示明确“基准→昨日（差额）”。保留增加、减少和共享提示。
- `PROBLEM_ITEMS`：problem_title/judgment/mechanism/direction/material_note；一项已查完的经营问题，实际数据明细在同区的DETAIL_ROWS。material_note仅填会改变行动的必要提示，没有可空。
- `DETAIL_ROWS`：detail_problem/object/impressions/clicks/orders/spend/rates/finding。对象必须含真实活动/组/词或目标/匹配来源，旧新数和已查机制具体可读；不同层级用文字标明，不混合求和。
- `OPPORTUNITY_ROWS`：opportunity_object/reason/direction/watch。必须对应已查对象，表明值得恢复/保留/有限探索的理由；不编可恢复订单数。
- `ACTION_ROWS`：action_priority/object/direction/why/recheck。优先级为先处理/其次/保持等业务描述，不自造评分；方向是经营决策建议，不是让用户继续查数据，也不执行操作。
- `METRIC_ROWS`：metric_name/unit/d/previous/b7/b14/note，固定顺序保留13项：销售件数、总订单、实际商品销售额、成交件单价、每单件数、广告曝光、广告点击、广告订单、广告售出件数、实际广告花费、CTR、CVR、CPC。此表在补充区，未知行保留原因；率历史合计相除、量期间日均、百分比/百分点分清。
- `TRACE_ROWS`：trace_object/source/identity/note；技术来源与内部查阅记录，不自动等于分析正确。
- appendix_note写必要范围说明；无需暴露长操作日志，不把整份内部待办当主报告。

每个BEGIN/END之间的原生HTML单元只按对应已完成结果重复。正式成品无残留槽位；缺数填未提供＋具体原因。模板无宿主文件写入功能，没有附件回执就只交代码块，不造下载链接。200000字符预览上限保持；截断或超限不得删重要对象冒充完整，保留文字报告并说明HTML未完整交付，不自动续跑。

包外`HTML-TEMPLATE.html`只能从本模板派生；没有真实运行时允许生成明确标注的合成示例，但绝不将它称为模型或经营实盘报告。

## 唯一固定模板

```html
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; connect-src 'none'; img-src 'none'; font-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>{{asin}} · {{date}} · 销量经营分析</title>
<style>
:root{color-scheme:light;--ink:#203344;--muted:#637484;--line:#dce5ec;--accent:#236b65;--paper:#fff;--bg:#f3f6f8}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.7 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}.report{width:min(1200px,100%);margin:auto;padding:30px 24px 48px}.masthead{border-bottom:2px solid var(--ink);padding-bottom:20px;display:flex;justify-content:space-between;gap:20px}.eyebrow{font-size:12px;letter-spacing:.12em;color:var(--accent);font-weight:700;margin:0 0 8px}h1{font-size:30px;line-height:1.3;margin:0}h2{font-size:20px;margin:0}h3{font-size:17px;margin:0 0 8px}p{margin:8px 0}.muted,.meta{font-size:13px;color:var(--muted)}.meta{text-align:right}.notice{padding:12px 16px;background:#eaf3f0;border:1px solid #c9ddd6;margin:18px 0;font-size:13px}.important{padding:10px 14px;border-left:3px solid #c0954c;background:#fcf7ed;font-size:13px}.important:empty,.material:empty{display:none}.nav{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0}.nav a{color:var(--muted);font-size:12px;text-decoration:none;border:1px solid var(--line);padding:5px 9px;border-radius:4px;background:white}a:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:3px}.section{margin-top:20px;padding:24px;border:1px solid var(--line);border-radius:9px;background:white;min-width:0}.heading{display:flex;align-items:baseline;gap:12px;margin-bottom:16px}.number{font:700 12px ui-monospace,monospace;color:var(--accent)}.fill{white-space:pre-wrap}.lead{font-size:23px;line-height:1.5;font-weight:650;margin:10px 0}.decision{margin-top:16px;padding:14px 16px;background:#eef5f3;border-radius:5px}.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:18px}.kpi{padding:16px;border:1px solid var(--line);border-radius:6px}.kpi-label{font-size:12px;color:var(--muted)}.kpi-value{font-size:28px;font-weight:700;line-height:1.3;margin:7px 0;font-variant-numeric:tabular-nums}.kpi-note{font-size:12px;color:var(--muted);white-space:pre-wrap}.table-wrap{max-width:100%;overflow-x:auto;border:1px solid var(--line);border-radius:6px}table{width:100%;min-width:750px;border-collapse:collapse;font-size:13px}caption{text-align:left;background:#f7f9fa;padding:10px 12px;font-size:12px;color:var(--muted)}th,td{text-align:left;vertical-align:top;padding:11px 12px;border-bottom:1px solid var(--line);white-space:pre-wrap;overflow-wrap:anywhere}thead th{background:#eef3f6;font-size:12px;font-weight:650}tbody tr:last-child td,tbody tr:last-child th{border-bottom:0}td{font-variant-numeric:tabular-nums}.details-table{min-width:1120px}.details-table td:nth-child(2){min-width:190px}.details-table td:last-child{min-width:220px}.problem{margin:14px 0;padding:18px;border:1px solid var(--line);border-left:3px solid var(--accent);border-radius:5px;break-inside:avoid}.problem .judgment{font-weight:600}.material{font-size:12px;color:#80612c;margin-top:10px}.problem-direction{margin-top:12px;color:var(--accent)}details{margin-top:14px}summary{cursor:pointer;font-weight:600;color:var(--muted);padding:6px 0}.appendix-body{margin-top:12px}.footer{margin-top:24px;font-size:12px;color:var(--muted)}.scope{margin-top:10px;font-size:12px;color:var(--muted)}
@media(max-width:760px){.report{padding:18px 12px 30px}.masthead{display:block}.meta{text-align:left;margin-top:12px}h1{font-size:25px}.section{padding:18px 14px}.lead{font-size:20px}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.kpi-value{font-size:23px}}
@media(max-width:390px){.kpis{grid-template-columns:1fr}}
@media print{body{background:white;font-size:10pt}.report{width:100%;padding:0}.nav{display:none}.section{border-radius:0;padding:12px}.table-wrap{overflow:visible}table,.details-table{min-width:0;table-layout:fixed;font-size:8pt}th,td{padding:5px}.details-table td:nth-child(2),.details-table td:last-child{min-width:0}.kpis{grid-template-columns:repeat(4,minmax(0,1fr))}.kpi-value{font-size:18pt}.problem{break-inside:auto}.notice,.important{print-color-adjust:exact}}
</style>
</head>
<body>
<main class="report" data-template="asin-yesterday-sales-report-v2">
<header class="masthead"><div><p class="eyebrow">YFN · OPERATING REVIEW</p><h1>单 ASIN 昨日销量分析</h1><p class="muted">{{shop}} · {{site}} · {{asin}}</p></div><div class="meta"><strong>{{date}}</strong><p>经营问题 · 优化方向 · 处理优先级</p></div></header>
<p class="notice fill">{{report_notice}}</p><p class="scope fill">{{scope_text}}</p>
<nav class="nav" aria-label="报告目录"><a href="#executive" target="_self">01 判断</a><a href="#trend" target="_self">02 趋势</a><a href="#contributors" target="_self">03 来源</a><a href="#problems" target="_self">04 拆解</a><a href="#opportunities" target="_self">05 机会</a><a href="#actions" target="_self">06 优先事项</a><a href="#appendix" target="_self">07 补充</a></nav>
<section class="section" id="executive"><div class="heading"><span class="number">01</span><h2>整体经营判断</h2></div><p class="lead fill">{{headline}}</p><p class="fill">{{executive_summary}}</p><div class="decision"><strong>先抓什么</strong><p class="fill">{{first_action}}</p></div><p class="important fill">{{important_note}}</p></section>
<section class="section" id="trend"><div class="heading"><span class="number">02</span><h2>销量走势与关键指标</h2></div><div class="kpis"><div class="kpi"><div class="kpi-label">销售件数</div><div class="kpi-value">{{units_value}}</div><div class="kpi-note">{{units_change}}</div></div><div class="kpi"><div class="kpi-label">总订单</div><div class="kpi-value">{{orders_value}}</div><div class="kpi-note">{{orders_change}}</div></div><div class="kpi"><div class="kpi-label">广告订单</div><div class="kpi-value">{{ad_orders_value}}</div><div class="kpi-note">{{ad_orders_change}}</div></div><div class="kpi"><div class="kpi-label">广告花费</div><div class="kpi-value">{{spend_value}}</div><div class="kpi-note">{{spend_change}}</div></div></div><div class="table-wrap"><table><caption>按实际日期观察变化起点；没有日序列时说明，不用均值冒充每日。</caption><thead><tr><th>日期</th><th>销售件数</th><th>总订单</th><th>广告订单</th><th>广告花费</th><th>变化观察</th></tr></thead><tbody>
<!-- BEGIN:TREND_ROWS -->
<tr><td>{{trend_date}}</td><td>{{trend_units}}</td><td>{{trend_orders}}</td><td>{{trend_ad_orders}}</td><td>{{trend_spend}}</td><td>{{trend_comment}}</td></tr>
<!-- END:TREND_ROWS -->
</tbody></table></div></section>
<section class="section" id="contributors"><div class="heading"><span class="number">03</span><h2>主要增减来源</h2></div><div class="table-wrap"><table><caption>正负项同时保留；活动、词与广告位不重复累计。</caption><thead><tr><th>活动 / 对象</th><th>比较基准</th><th>点击</th><th>订单</th><th>花费</th><th>经营判断</th></tr></thead><tbody>
<!-- BEGIN:CAMPAIGN_ROWS -->
<tr><td>{{campaign_name}}</td><td>{{campaign_baseline}}</td><td>{{campaign_clicks}}</td><td>{{campaign_orders}}</td><td>{{campaign_spend}}</td><td>{{campaign_finding}}</td></tr>
<!-- END:CAMPAIGN_ROWS -->
</tbody></table></div></section>
<section class="section" id="problems"><div class="heading"><span class="number">04</span><h2>主要问题与已完成拆解</h2></div>
<!-- BEGIN:PROBLEM_ITEMS -->
<article class="problem"><h3>{{problem_title}}</h3><p class="judgment fill">{{problem_judgment}}</p><p class="fill">{{problem_mechanism}}</p><p class="problem-direction fill">{{problem_direction}}</p><p class="material fill">{{problem_material_note}}</p></article>
<!-- END:PROBLEM_ITEMS -->
<div class="table-wrap"><table class="details-table"><caption>具体词 / 投放 / 适用位置的拆解结果在这里，不把调查作业留给读者。</caption><thead><tr><th>对应问题</th><th>具体对象与来源</th><th>曝光</th><th>点击</th><th>订单</th><th>花费</th><th>相关比率</th><th>已查明变化 / 处理方向</th></tr></thead><tbody>
<!-- BEGIN:DETAIL_ROWS -->
<tr><td>{{detail_problem}}</td><td>{{detail_object}}</td><td>{{detail_impressions}}</td><td>{{detail_clicks}}</td><td>{{detail_orders}}</td><td>{{detail_spend}}</td><td>{{detail_rates}}</td><td>{{detail_finding}}</td></tr>
<!-- END:DETAIL_ROWS -->
</tbody></table></div></section>
<section class="section" id="opportunities"><div class="heading"><span class="number">05</span><h2>值得保留和优化的机会</h2></div><div class="table-wrap"><table><thead><tr><th>具体对象</th><th>为什么值得关注</th><th>优化方向</th><th>观察什么结果</th></tr></thead><tbody>
<!-- BEGIN:OPPORTUNITY_ROWS -->
<tr><td>{{opportunity_object}}</td><td>{{opportunity_reason}}</td><td>{{opportunity_direction}}</td><td>{{opportunity_watch}}</td></tr>
<!-- END:OPPORTUNITY_ROWS -->
</tbody></table></div></section>
<section class="section" id="actions"><div class="heading"><span class="number">06</span><h2>优先处理事项</h2></div><div class="table-wrap"><table><caption>这里是经营建议，不是尚未完成的查询任务；不会自动执行业务操作。</caption><thead><tr><th>优先级</th><th>具体对象</th><th>建议方向</th><th>为什么先做</th><th>复查 / 重新判断条件</th></tr></thead><tbody>
<!-- BEGIN:ACTION_ROWS -->
<tr><td>{{action_priority}}</td><td>{{action_object}}</td><td>{{action_direction}}</td><td>{{action_why}}</td><td>{{action_recheck}}</td></tr>
<!-- END:ACTION_ROWS -->
</tbody></table></div></section>
<section class="section" id="appendix"><div class="heading"><span class="number">07</span><h2>补充数据与来源</h2></div><p class="muted fill">{{appendix_note}}</p><details><summary>完整四窗口指标</summary><div class="appendix-body table-wrap"><table class="metrics"><thead><tr><th>指标</th><th>单位</th><th>D</th><th>D-1</th><th>此前7日</th><th>此前14日</th><th>口径备注</th></tr></thead><tbody>
<!-- BEGIN:METRIC_ROWS -->
<tr><td>{{metric_name}}</td><td>{{metric_unit}}</td><td>{{metric_d}}</td><td>{{metric_previous}}</td><td>{{metric_b7}}</td><td>{{metric_b14}}</td><td>{{metric_note}}</td></tr>
<!-- END:METRIC_ROWS -->
</tbody></table></div></details><details><summary>查询来源与对象追溯</summary><div class="appendix-body table-wrap"><table><thead><tr><th>对象</th><th>来源 / 证据</th><th>精确身份</th><th>说明</th></tr></thead><tbody>
<!-- BEGIN:TRACE_ROWS -->
<tr><td>{{trace_object}}</td><td>{{trace_source}}</td><td>{{trace_identity}}</td><td>{{trace_note}}</td></tr>
<!-- END:TRACE_ROWS -->
</tbody></table></div></details></section>
<footer class="footer">仅使用现有报表和已存数据 · 不涉及后台操作 · 文字与HTML同源 · Template asin-yesterday-sales-report-v2</footer>
</main>
</body>
</html>
```
