(function () {
  const s = (window.erpDraftScreens ||= {});
  const badges = ['站点: DE (EUR)', '只读静态示例'];
  function addAll(node, items) {
    items.forEach((child) => child && node.appendChild(child));
    return node;
  }
  function makeCard(el, title, sub, bodyNodes) {
    const card = el('section', 'panel-card');
    const head = el('header', 'panel-card-head');
    head.appendChild(el('h3', 'panel-card-title', title));
    if (sub) head.appendChild(el('span', 'panel-card-sub', sub));
    card.appendChild(head);
    return addAll(card, bodyNodes);
  }
  function makeTable(el, cols, rows) {
    const wrap = el('div', 'table-wrap');
    const tbl = el('table', 'data-table');
    const thead = el('thead', '');
    const trH = el('tr', '');
    cols.forEach((c) => trH.appendChild(el('th', '', c)));
    thead.appendChild(trH);
    const tbody = el('tbody', '');
    rows.forEach((r) => {
      const tr = el('tr', '');
      r.forEach((cell) => {
        const td = el('td', '');
        if (typeof cell === 'string') td.textContent = cell; else td.appendChild(cell);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    wrap.appendChild(addAll(tbl, [thead, tbody]));
    return wrap;
  }
  function makeKpis(el, items) {
    const kit = window.erpDraftKit;
    const row = el('section', 'ov-kpis ov-kpis-' + Math.min(items.length, 4));
    const icons = ['units', 'traffic', 'sales', 'stock'], tones = ['blue', 'teal', 'violet', 'amber'];
    items.forEach(([label, val, note], i) => row.appendChild(kit.kpiCard({ icon: icons[i % 4], tone: tones[i % 4], label: label, value: val, foot: [note] })));
    return row;
  }
  function renderScreen(mainEl, el, makeMasthead, title, kpis, tableTitle, tableSub, cols, rows, sideTitle, sideItems) {
    const layout = el('div', 'screen-grid');
    const mainCol = makeCard(el, tableTitle, tableSub, [makeTable(el, cols, rows)]);
    const sideList = el('ul', 'evidence-list');
    sideItems.forEach(([k, v]) => {
      const li = el('li', 'evidence-item');
      addAll(li, [el('strong', 'evidence-key', k + ': '), el('span', 'evidence-val', v)]);
      sideList.appendChild(li);
    });
    const sideCol = makeCard(el, sideTitle, '说明 (示例)', [sideList]);
    addAll(layout, [mainCol, sideCol]);
    mainEl.replaceChildren(makeMasthead(title, badges), makeKpis(el, kpis), layout);
  }
  s['#ops-top100'] = ({ mainEl, el, makeMasthead }) =>
    renderScreen(
      mainEl, el, makeMasthead,
      'Top100 榜单快照与异动 (DE)',
      [['快照批次', '2026-03-28 vs 03-29', '示例'], ['展示行数', '3 行 (示例)', '非完整 Top100'], ['显著异动', '2 组父ASIN', '示例阈值 Δ≥5 名']],
      '类目双日父ASIN排名对比 (Küche & Haushalt)', 'DE 站点 · 货币 EUR',
      ['父ASIN', '品牌/型号', '03-28 排名', '03-29 排名', '升降异动', '标价 (EUR)', '快照状态'],
      [
        ['B09X11DE01', window.erpDraftKit.productCell('coffee', 'AromaPro 咖啡机', '', 32), '#14', '#8', '↑ +6 (升)', '€129.90', '示例快照'],
        ['B08Y22DE02', window.erpDraftKit.productCell('grinder', 'KlangWerk 研磨器', '', 32), '#19', '#27', '↓ -8 (降)', '€49.50', '示例快照'],
        ['B07Z33DE03', window.erpDraftKit.productCell('frother', 'HeimFrost 奶泡机', '', 32), '#31', '#30', '↑ +1 (持平)', '€24.99', '示例快照']
      ],
      '说明 (示例)',
      [['采集窗口', '03-28 / 03-29 (示例)'], ['父体展示', '按父 ASIN 展示 (示例)'], ['空缺处理', '未检出排名记为 NULL，不写 0']]
    );
  s['#ops-keywords'] = ({ mainEl, el, makeMasthead }) =>
    renderScreen(
      mainEl, el, makeMasthead,
      '关键词自然位与视频位日期矩阵 (DE)',
      [['追踪词数', '3 核心词', 'DE 搜索前台'], ['空值约定', 'NULL / 未进前100', '绝不折算为 0'], ['视频槽位', '独立统计', '与自然位解耦']],
      '多日搜索词自然/视频排名矩阵 (绑定 ASIN: B09X11DE01)', '未命中显示 NULL (Unknown/Out of range)',
      ['搜索词 (DE)', '预估月搜', '03-27 自然/视频', '03-28 自然/视频', '03-29 自然/视频', '首页CPC参考 (EUR)'],
      [
        ['kaffeemaschine mit mahlwerk', '45,200', '自然#18 / 视频#4', '自然#12 / 视频#3', '自然#9 / 视频#2', '€1.85'],
        ['espressomaschine edelstahl', '18,900', '自然#42 / 视频 NULL', '自然#36 / 视频 NULL', '自然#29 / 视频#11', '€1.42'],
        ['kaffeevollautomat leise', '9,400', '自然 NULL / 视频 NULL', '自然#88 / 视频 NULL', '自然 NULL / 视频 NULL', '€1.60']
      ],
      '排名矩阵判读说明 (示例)',
      [['NULL 语义', '表示当日未检出或采样缺失，不按 0 计算均值'], ['视频位', '与自然位分列展示'], ['站点', 'amazon.de 示例视图']]
    );
  s['#ops-competitors'] = ({ mainEl, el, makeMasthead }) =>
    renderScreen(
      mainEl, el, makeMasthead,
      '竞品 SKU 排名与价格异动监控 (DE)',
      [['监控竞品 SKU', '3 核心对手', 'DE 同类目直竞'], ['价格变动', '2 降价 / 1 持平', '全部 EUR 含税'], ['BuyBox 状态', '100% 在售', '无断货退场']],
      '竞品子SKU双日价格与BSR并列表', 'DE 站点 · 示例价格 (EUR)',
      ['竞品子SKU', '对手归属', '大类BSR变化', '小类排名变化', '前日价 (EUR)', '今日价 (EUR)', '观察备注 (示例)'],
      [
        ['B0AA11COMP', '竞品 A', '#1,420 → #980', '#11 → #6', '€149.00', '€134.10 (-10%)', '页面显示 10% Coupon 标识；价格下降且排名上升 (并列展示)'],
        ['B0BB22COMP', '竞品 B', '#2,150 → #2,890', '#16 → #23', '€54.99', '€59.99 (+€5.00)', '价格上调且排名下降 (并列展示)'],
        ['B0CC33COMP', '竞品 C', '#3,010 → #2,995', '#25 → #24', '€89.00', '€89.00 (持平)', '价格持平，排名小幅变化']
      ],
      '竞品对标说明 (示例)',
      [['价格口径', '价格列为示例值，不展开券后价的计算方式'], ['观察备注', '价格与排名并列展示，不作因果判断'], ['只读限制', '仅展示静态示例，不触发任何调价']]
    );
  s['#ops-ads-detail'] = ({ mainEl, el, makeMasthead }) =>
    renderScreen(
      mainEl, el, makeMasthead,
      'SP 广告结构与广告位证据明细 (DE)',
      [['本期花费 (EUR)', '€412.60', '近7日示例'], ['广告销售额', '€1,695.00', 'ACOS 24.34% (示例值相除)'], ['JEV', '本页不判断', '仅呈现投放字段']],
      'SP 广告活动 / 广告组 / 投放词 / 搜索词与展位明细', 'DE 站点 · 金额单位 EUR · 不做付费 JEV 裁定',
      ['广告活动 / 广告组', '匹配与投放目标', '买家搜索词', '展示位置 (Placement)', '花费 (EUR)', '销售额 (EUR)', '曝光 / 点击 / 订单'],
      [
        ['SP-DE-Core-Exact / 组A-主推', '[Exact] kaffeemaschine', 'kaffeemaschine mit mahlwerk', '搜索结果顶部 (首页)', '€248.40', '€1,120.00', '14,200 / 138 / 9'],
        ['SP-DE-Core-Exact / 组A-主推', '[Exact] kaffeemaschine', 'kaffeemaschine edelstahl', '其余搜索位置', '€96.20', '€385.00', '19,800 / 68 / 3'],
        ['SP-DE-Pat-ASIN / 组B-防御', '[PAT] asin="B0AA11COMP"', 'b0aa11comp', '商品页面 (Product Pages)', '€68.00', '€190.00', '11,500 / 50 / 2']
      ],
      '广告归因与合规边界说明',
      [['JEV 说明', '本页仅展示 SP 投放结构与展位报表字段 (示例数据)，不作 JEV 判断'], ['展位划分', '按 Top of Search / Rest of Search / Product Pages 拆分展示'], ['币种', '金额示例以 EUR 展示']]
    );
})();
