(() => {
  'use strict';

  const mainEl = document.querySelector('main.main');
  if (!mainEl) return;

  const kit = window.erpDraftKit;
  const shell = document.getElementById('appShell');
  const sidebar = document.getElementById('sidebar');
  const navBackdrop = document.getElementById('sidebarBackdrop');
  const navToggle = document.getElementById('navToggleBtn');
  const titleEl = document.getElementById('topbarRouteTitle');
  const subEl = document.getElementById('topbarRouteSub');
  const scopeEl = document.getElementById('topbarScope');
  const navLinks = Array.from(document.querySelectorAll('.nav-link[href^="#"]'));

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  // Light page heading. The demo/static identity lives once in the topbar badge, so generic notices are dropped here.
  const NOISE = /^(演示|示例)数据/;
  const makeMasthead = (titleText, pills) => {
    const header = el('header', 'masthead page-head');
    header.appendChild(el('h2', 'page-head-title', titleText));
    const shown = (pills || []).filter((p) => !NOISE.test(p));
    if (shown.length) {
      const ctrls = el('div', 'controls');
      shown.forEach((p) => ctrls.appendChild(el('span', 'pill num', p)));
      header.appendChild(ctrls);
    }
    return header;
  };

  /* ---------- per-route topbar metadata: [subtitle, scope chips] (scope stays honest per dataset) ---------- */
  const ROUTE_META = {
    '#overview-main': ['站点经营总览 · 近7天对比上周', ['DE 德国站 · EUR €', '2026-04-08 ~ 04-14']],
    '#overview-alerts': ['异常预警清单', ['EU 站点 · 原币 EUR']],
    '#ops-dashboard': ['市场流量与周关键词', ['DE · EUR', '2026-W14']],
    '#ops-daily-review': ['ASIN 队列与分支复盘', ['DE · EUR', '昨日 04-14 vs D7']],
    '#ops-diagnosis': ['单 ASIN 指标与广告证据链', ['DE · EUR', 'B0DEMO304D']],
    '#ops-sales': ['销售台账与周期趋势', ['DE · EUR', '2026-04-01 ~ 04-07']],
    '#ops-top100': ['榜单双日快照', ['DE · EUR', '03-28 / 03-29']],
    '#ops-keywords': ['自然位与视频位矩阵', ['DE', '03-27 ~ 03-29']],
    '#ops-competitors': ['竞品价格与排名并列', ['DE · EUR', '双日对比']],
    '#ops-ads': ['广告活动列表与详情', ['DE · EUR', '2026-04-08 ~ 04-14']],
    '#ops-ads-detail': ['活动 / 广告组 / 投放词 / 展位', ['DE · EUR', '近7日']],
    '#ops-cn-warehouse': ['国内仓可用与占用', ['国内仓 · 件数 (PCS)']],
    '#ops-fba-stock': ['单账号仓储国快照', ['DE-Main-01 · 件数 (PCS)', '快照 04-17 06:00 UTC']],
    '#ops-stock-age': ['库龄分段与冗余风险', ['件数 + CNY 采购原值']],
    '#ops-fba-transit': ['货件离港到接收对账', ['多渠道 · 件数 (PCS)']],
    '#ops-promo-calendar': ['促销周排期', ['DE / FR · EUR', '2026-W15']],
    '#ops-reviews-returns': ['评分 / 退货 / VOC', ['多站点 · 比率与件数']],
    '#ops-agent-chat': ['独立界面示例', ['无模型 · 无网络']],
    '#target-performance': ['目标与实绩', ['CNY 本位币', '2026 Q2']],
    '#base-products': ['Listing / ASIN / SKU 层级', ['US / DE · 档案']],
    '#base-stores': ['账号映射与站点范围', ['多区域 · 档案']],
    '#base-assignees': ['月度人员归属', ['2026-03 · 台账']],
    '#set-data-browser': ['数据集与字段预览', ['系统设置']],
    '#set-mcp-catalog': ['供应商 / MCP 服务条目', ['系统设置']],
    '#set-collection-logs': ['运行记录', ['系统设置']],
    '#set-service-keys': ['密钥槽位 (掩码)', ['系统设置']],
    '#set-runtime-usage': ['按供应商原生单位计量', ['系统设置', 'calls / credits / tokens']],
    '#set-model-translation': ['翻译 / JEV 用途配置', ['系统设置']]
  };

  const routeLabel = (a) => {
    const l = a.querySelector('.nav-label');
    return (l || a).textContent.replace(/\s+/g, ' ').trim();
  };

  const paintTopbar = (hash, label) => {
    const meta = ROUTE_META[hash];
    if (titleEl) titleEl.textContent = label || '未识别页面';
    if (subEl) subEl.textContent = meta ? meta[0] : '该地址没有对应的静态页面';
    if (scopeEl) {
      scopeEl.replaceChildren();
      ((meta && meta[1]) || []).forEach((t, i) => {
        const chip = el('span', 'scope-chip' + (i === 0 ? ' active' : ' num'));
        if (i === 0) chip.appendChild(el('span', 'scope-dot'));
        chip.appendChild(document.createTextNode(t));
        scopeEl.appendChild(chip);
      });
    }
  };

  /* ---------- mobile navigation ---------- */
  const mobileMq = window.matchMedia('(max-width: 900px)');
  const setNav = (open, restoreFocus) => {
    if (!shell || !navToggle) return;
    shell.classList.toggle('nav-open', open);
    if (navBackdrop) navBackdrop.hidden = !open;
    navToggle.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('nav-locked', open);
    if (open) {
      const target = sidebar && (sidebar.querySelector('.nav-link.active') || sidebar.querySelector('.nav-link'));
      if (target) target.focus();
    } else if (restoreFocus) navToggle.focus();
  };
  if (navToggle) navToggle.addEventListener('click', () => setNav(!shell.classList.contains('nav-open'), false));
  if (navBackdrop) navBackdrop.addEventListener('click', () => setNav(false, true));
  if (sidebar) sidebar.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('a.nav-link') && mobileMq.matches) setNav(false, false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && shell && shell.classList.contains('nav-open') && !(kit && kit.isDrawerOpen())) {
      e.preventDefault();
      setNav(false, true);
    }
  });
  const onMq = () => { if (!mobileMq.matches) setNav(false, false); };
  if (mobileMq.addEventListener) mobileMq.addEventListener('change', onMq); else if (mobileMq.addListener) mobileMq.addListener(onMq);

  /* ---------- ads (fictional DE / EUR sample) ---------- */
  const ADS_ROWS = [
    { id: 'CMP-DE-9041****', name: 'SP-Auto-Thermostat-DE-Main', kind: 'SP', type: 'SP 自动', group: 'AG-DE-Auto-01 (3 SKU)', scope: '父体 B0DEMO881A · 恒温龙头', budget: 120, spend: 812.4, sales: 8290, status: '投放中 (示例)', tone: 'green', bid: '动态竞价 - 仅降低', place: '搜索结果顶部 +35% · 其余 0%', neg: '已设否定词 18 个 (示例)', note: '示例备注：并列展示词根转化占比与 ACOS，供人工对照；不含自动结论。', dSpend: [108.2, 115.6, 112.4, 118, 121.5, 117.3, 119.4], dSales: [1090, 1180, 1150, 1210, 1260, 1200, 1200] },
    { id: 'CMP-DE-8832****', name: 'SP-Exact-KitchenFaucet-DE', kind: 'SP', type: 'SP 手动精准', group: 'AG-DE-Exact-04 (2 SKU)', scope: '父体 B0DEMO772B · 抽拉花洒', budget: 95, spend: 645.2, sales: 4330, status: '预算状态 (示例)', tone: 'amber', bid: '固定竞价 (只读视图)', place: '搜索结果顶部 +50% · 商品页 +15%', neg: '已设否定词 9 个 (示例)', note: '示例备注：同屏列出预算与 FBA 可售天数两类字段，二者关系由人工判断。', dSpend: [88, 92.5, 91, 95.2, 97.3, 90.7, 90.5], dSales: [590, 640, 610, 650, 690, 570, 580] },
    { id: 'CMP-DE-7719****', name: 'SB-Video-DrainKit-Broad-DE', kind: 'SB', type: 'SB 视频广告', group: 'AG-DE-SBV-15 (1 SKU)', scope: '父体 B0DEMO304D · 地漏套件', budget: 60, spend: 410, sales: 2091.8, status: '待人工复核 (示例)', tone: 'amber', bid: '自定义竞价 · 品牌视频流', place: '搜索结果中腰部视频位', neg: '待核对泛词 6 个 (仅展示)', note: '示例备注：展示某搜索词的点击与订单数据；是否否词由人工决定，本稿不写入。', dSpend: [55, 60, 57, 61, 63, 58, 56], dSales: [280, 300, 285, 310, 325, 290, 301.8] }
  ];
  let adsKind = 'ALL';

  const acosTone = (a) => (a > 20 ? 'red' : a > 12 ? 'amber' : 'green');

  const campaignDrawerBody = (r) => {
    const acos = (r.spend / r.sales) * 100, used = (r.spend / (r.budget * 7)) * 100;
    const body = el('div', 'dr-stack');
    const grid = el('div', 'dr-metrics');
    [['7日花费', kit.eur(r.spend, 2), ''], ['广告销售额', kit.eur(r.sales, 2), 'blue'], ['ACOS', kit.pct(acos, 2), acosTone(acos)], ['预算使用', kit.pct(used, 0), '']].forEach(([k, v, tone]) => {
      const c = el('div', 'dr-metric');
      c.append(el('div', 'dr-metric-k', k), el('div', 'dr-metric-v num' + (tone ? ' t-' + tone : ''), v));
      grid.appendChild(c);
    });
    body.appendChild(grid);
    const trend = el('section', 'dr-section');
    trend.appendChild(el('h4', '', '近7日花费与销售额'));
    trend.appendChild(kit.legend([['bar', '#f59e0b', '花费 (EUR)'], ['line', '#2563eb', '广告销售额 (EUR, 右轴)']]));
    trend.appendChild(kit.comboChart({
      w: 520, h: 210, ml: 46, labels: kit.DAYS, aria: r.name + ' 近7日花费与销售额',
      bars: [{ name: '花费', color: '#f59e0b', values: r.dSpend, fmt: (v) => kit.eur(v, 2) }],
      lines: [{ name: '广告销售额', color: '#2563eb', values: r.dSales, axis: 'right', fmt: (v) => kit.eur(v, 2) }],
      yFmt: (v) => '€' + kit.nf(v), rFmt: kit.kfmt
    }));
    body.appendChild(trend);
    const info = el('section', 'dr-section');
    info.appendChild(el('h4', '', '配置与备注（只读）'));
    info.append(
      kit.kvRow('归属广告组', r.group), kit.kvRow('投放商品范围', r.scope), kit.kvRow('日预算', kit.eur(r.budget) + ' / 日'),
      kit.kvRow('竞价策略', r.bid), kit.kvRow('广告位溢价', r.place), kit.kvRow('否定词状态', r.neg), kit.kvRow('示例备注', r.note)
    );
    body.appendChild(info);
    return body;
  };

  const renderAds = () => {
    mainEl.replaceChildren(makeMasthead('广告活动 · 欧洲站单币种投放视图', ['账号：示例账号 (ACC-DE-801****)', '广告类型：SP + SB', '币种：EUR (€ · 单站点不混币)']));
    const strip = el('section', 'ov-kpis ov-kpis-4');
    strip.setAttribute('aria-label', '广告核心指标');
    const card = el('section', 'card ov-card');
    const tbody = el('tbody');
    const countBd = kit.badge('', 'blue');

    const seg = kit.segment([['ALL', '全部'], ['SP', 'SP'], ['SB', 'SB']], adsKind, (k) => { adsKind = k; paint(); }, '广告类型筛选');
    const titleWrap = el('div', 'ov-head-t');
    const h2 = el('h2', '', '广告活动列表');
    h2.appendChild(countBd);
    titleWrap.append(h2, el('p', '', '点击「详情」在右侧打开只读面板 · 脱敏 ID · 日预算按 ×7 计'));
    const head = el('div', 'ov-head');
    head.append(titleWrap, seg);

    const wrapT = el('div', 'table-wrap');
    const table = el('table', 'ptable');
    const thead = el('thead'), hr = el('tr');
    [['活动 / 脱敏 ID', ''], ['类型 / 广告组与范围', ''], ['日预算', 'r'], ['7日花费', 'r'], ['广告销售额', 'r'], ['ACOS', 'r'], ['状态', ''], ['', 'c']].forEach(([t, a]) => {
      const th = el('th', a ? 'al-' + a : '', t);
      th.scope = 'col';
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.append(thead, tbody);
    wrapT.appendChild(table);
    card.append(head, wrapT);

    function paint() {
      const rows = ADS_ROWS.filter((r) => adsKind === 'ALL' || r.kind === adsKind);
      const spend = kit.sum(rows.map((r) => r.spend)), sales = kit.sum(rows.map((r) => r.sales)), budget = kit.sum(rows.map((r) => r.budget));
      const acos = sales ? (spend / sales) * 100 : null;
      const dSp = [0, 1, 2, 3, 4, 5, 6].map((i) => kit.sum(rows.map((r) => r.dSpend[i])));
      const dSa = [0, 1, 2, 3, 4, 5, 6].map((i) => kit.sum(rows.map((r) => r.dSales[i])));
      countBd.textContent = '共 ' + rows.length + ' 条';
      strip.replaceChildren();
      if (!rows.length) {
        strip.appendChild(el('p', 'empty-row', '当前类型下没有示例活动。'));
      } else {
        strip.append(
          kit.kpiCard({ icon: 'ads', tone: 'amber', label: '7日广告花费', value: kit.eur(spend, 2), foot: [rows.length + ' 条活动'], spark: { values: dSp, color: '#f59e0b' } }),
          kit.kpiCard({ icon: 'sales', tone: 'blue', label: '广告销售额', value: kit.eur(sales, 2), foot: ['同口径 7 日'], spark: { values: dSa, color: '#2563eb' } }),
          kit.kpiCard({ icon: 'traffic', tone: 'teal', label: 'ACOS', value: kit.pct(acos, 2), foot: ['花费 ÷ 广告销售额'], delta: acos > 20 ? '偏高' : acos > 12 ? '关注' : '良好', deltaTone: acos > 20 ? 'down' : acos > 12 ? 'flat' : 'up' }),
          kit.kpiCard({ icon: 'stock', tone: 'violet', label: '预算使用率', value: kit.pct((spend / (budget * 7)) * 100, 1), foot: ['日预算合计 ' + kit.eur(budget) + ' × 7'] })
        );
      }
      tbody.replaceChildren();
      rows.forEach((r) => {
        const a = (r.spend / r.sales) * 100;
        const tr = el('tr');
        const c1 = el('td');
        const nm = el('div', 'camp-name');
        const txt = el('div', 'prod-txt');
        txt.append(el('div', 'prod-title', r.name), el('div', 'prod-sub num', r.id));
        nm.append(el('i', 'camp-type ' + r.kind.toLowerCase(), r.kind), txt);
        c1.appendChild(nm);
        const c2 = el('td');
        c2.append(el('div', '', r.type + ' · ' + r.group), el('div', 'sub num', r.scope));
        const c6 = el('td', 'al-r');
        c6.append(kit.badge(kit.pct(a, 2), acosTone(a)));
        const mb = el('div', 'mini-bar tone-' + acosTone(a));
        const mi = el('i');
        mi.style.width = Math.min(100, (a / 30) * 100).toFixed(1) + '%';
        mb.appendChild(mi);
        c6.appendChild(mb);
        const c7 = el('td');
        c7.appendChild(kit.badge(r.status, r.tone));
        const c8 = el('td', 'al-c');
        const btn = el('button', 'btn-detail', '详情');
        btn.type = 'button';
        btn.setAttribute('aria-label', '查看活动 ' + r.name + ' 详情');
        btn.setAttribute('aria-haspopup', 'dialog');
        btn.addEventListener('click', () => kit.openDrawer({ title: r.name, thumbKind: '', trigger: btn, chips: ['DE', r.kind, r.id], body: campaignDrawerBody(r) }));
        c8.appendChild(btn);
        tr.append(c1, c2, el('td', 'al-r num', kit.eur(r.budget) + ' / 日'), el('td', 'al-r num', kit.eur(r.spend, 2)), el('td', 'al-r num', kit.eur(r.sales, 2)), c6, c7, c8);
        tbody.appendChild(tr);
      });
    }
    paint();
    mainEl.append(strip, card);
  };

  /* ---------- daily review ---------- */
  const REVIEW_QUEUE = [
    {
      asin: 'B0DEMO772B', kind: 'sprayer', sku: 'KV-DE-04 · 厨房抽拉花洒', tag: '示例 · 转化波动', ySales: '€ 3,120.00 (78 单)', d7Sales: '€ 24,150.00 (604 单)', yAcos: '16.40%', d7Acos: '14.90%',
      evidence: '示例证据：昨日 FBA 可售 680 件，前台预计送达较前日延后 2 天（示例值）。本稿并列展示这些字段，不推断它们与转化变化的因果关系。',
      unknownNote: '未知 ≠ 0：站外引流相关字段 [未知 / 未采集]，不按 0 单计入。',
      tree: [
        ['1. 流量分支 (Sessions: 昨日 876 vs D7日均 910)', 'SP 精准词曝光 -1.8%；自然搜索排位 #11 → #12（示例值）。', false],
        ['2. 转化率分支 (Unit Session %: 昨日 8.9% vs D7均值 11.2%) [已选中证据]', 'BuyBox 赢得率 99.2%；前台预计送达较前日延后 48h（示例值，原因未核实）。', true],
        ['3. 客单与退货分支 (ASP €40.00 / 退货申请 [未知])', '退货原因 [未知 / 未回传]，显示为未知而非 0。', false]
      ]
    },
    {
      asin: 'B0DEMO304D', kind: 'drain', sku: 'KV-DE-15 · 不锈钢地漏套件', tag: '示例 · ACOS 偏高', ySales: '€ 1,480.00 (52 单)', d7Sales: '€ 11,420.00 (401 单)', yAcos: '21.10%', d7Acos: '19.60%',
      evidence: '示例证据：SB 视频广告某大词昨日 46 次点击、2 单转化（示例值）。',
      unknownNote: '未知 ≠ 0：竞品库存消耗 [未知 / 未采集]，不默认竞品 0 增量。',
      tree: [
        ['1. 流量与广告点击分支 (CPC +20.3%) [已选中证据]', '大词 "dusche ablaufrinne" 昨日花费 €65.32，该词 ACOS 45.8%（示例值）。', true],
        ['2. 转化率分支 (CVR 昨日 7.6% vs D7均值 7.9%)', '星级 4.4★（示例值）。', false],
        ['3. 供应链与尾程分支 (FBA 在库 3,450 件)', '货件签收时效 [未知 ≠ 0，未回传]。', false]
      ]
    },
    {
      asin: 'B0DEMO881A', kind: 'faucet', sku: 'KV-DE-01 · 恒温厨房龙头', tag: '示例 · 基准对照', ySales: '€ 4,890.00 (112 单)', d7Sales: '€ 32,480.00 (745 单)', yAcos: '9.40%', d7Acos: '9.80%',
      evidence: '示例证据：核心大词 BSR #14，自然单占比 71.4%（示例值）。',
      unknownNote: '未知 ≠ 0：跨设备相关字段 [未知]，不记为 0 贡献。',
      tree: [
        ['1. 自然排名与品牌词分支 [已选中证据]', '品牌词曝光份额 84.5%（示例值）。', true],
        ['2. 转化率分支 (CVR 昨日 14.1% vs D7均值 13.8%)', '转化率小幅上升（示例值），本稿不归因。', false],
        ['3. 赔付分支 (库内破损索赔 [未知])', '未出账金额标记为 [未知 ≠ 0]，不计为 €0.00。', false]
      ]
    }
  ];
  let selectedReviewIdx = 0;

  const renderDailyReview = (refocus) => {
    mainEl.replaceChildren(makeMasthead('每日经营复盘 · ASIN 队列与分支树（示例）', [
      '复盘站点：示例店铺-DE (EUR €)', '对比基准：昨日 (2026-04-14) vs 近7日均值 (D7)', '口径原则：未知数据显式标注 (Unknown ≠ 0)'
    ]));
    const layout = el('section', 'stage-queue-layout');
    const qCard = el('div', 'card'), qHead = el('div', 'card-head'), qList = el('div', 'queue-list');
    qHead.append(el('span', '', '待复盘 ASIN 队列 (选择查看)'), el('span', 'tag indigo', '3 款示例商品'));

    REVIEW_QUEUE.forEach((item, idx) => {
      const btn = el('button', 'queue-btn' + (idx === selectedReviewIdx ? ' is-selected' : ''));
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(idx === selectedReviewIdx));
      const top = el('span', 'queue-btn-top');
      const lead = el('span', 'queue-lead');
      lead.append(kit.thumb(item.kind, 32), el('strong', 'num', item.asin));
      top.append(lead, el('span', idx === 2 ? 'tag indigo' : 'tag warn', item.tag));
      btn.append(top, el('span', '', item.sku), el('span', 'num', '昨日: ' + item.ySales + ' | D7: ' + item.d7Sales));
      btn.addEventListener('click', () => { selectedReviewIdx = idx; renderDailyReview(true); });
      qList.appendChild(btn);
    });
    qCard.append(qHead, qList);

    const cur = REVIEW_QUEUE[selectedReviewIdx];
    const detailCard = el('div', 'card'), dHead = el('div', 'card-head'), treeWrap = el('div', 'stage-tree'), metricsBar = el('div', 'stage-box');
    dHead.append(el('span', '', '分支复盘树 · ' + cur.asin + ' (' + cur.sku + ')'), el('span', 'tag warn', 'Unknown ≠ 0'));
    metricsBar.append(
      el('div', 'num', '昨日销售: ' + cur.ySales + ' · 昨日 ACOS: ' + cur.yAcos + '  |  D7 累计销售: ' + cur.d7Sales + ' · D7 ACOS: ' + cur.d7Acos),
      el('div', '', cur.evidence), el('div', 'num', cur.unknownNote)
    );
    treeWrap.appendChild(metricsBar);
    cur.tree.forEach(([name, detail, ev]) => {
      const br = el('div', 'stage-branch' + (ev ? ' is-ev' : ''));
      br.append(el('strong', '', name), el('div', '', detail));
      treeWrap.appendChild(br);
    });
    detailCard.append(dHead, treeWrap);
    layout.append(qCard, detailCard);
    mainEl.appendChild(layout);
    if (refocus) {
      const sel = mainEl.querySelector('.queue-btn.is-selected');
      if (sel) sel.focus();
    }
  };

  /* ---------- diagnosis ---------- */
  const renderDiagnosis = () => {
    mainEl.replaceChildren(makeMasthead('经营诊断 · 单 ASIN 指标与广告证据链（示例 · 只读）', [
      '诊断对象：B0DEMO304D (KV-DE-15 · 不锈钢地漏套件)', '站点币种：DE 站 · EUR (€)', '模式：只读下钻 (不执行修改/保存)'
    ]));
    const kpis = el('section', 'kpis');
    [
      ['7日销售额 (DE)', '€ 11,420.00', '销量 401 件 · 客单 €28.48'],
      ['利润字段（示例值）', '€ 2,535.24 / 22.2%', '成本口径不在本稿定义，仅演示布局'],
      ['广告花费 / TACOS', '€ 1,010.00 / 8.8%', '目标 TACOS ≤ 14.0% (示例阈值)'],
      ['FBA 可售 / 在途库存', '3,450 / 0 件', '可售周转 60.2 天 (示例值)'],
      ['待采集字段状态', 'Unknown ≠ 0', '未采集字段显示为未知，不记为 0']
    ].forEach(([t, v, f]) => {
      const card = el('div', 'kpi'), top = el('div', 'kpi-top');
      top.append(el('span', '', t), el('span', 'tag', '示例'));
      card.append(top, el('div', 'kpi-val num', v), el('div', 'kpi-foot num', f));
      kpis.appendChild(card);
    });
    mainEl.appendChild(kpis);

    const chainCard = el('section', 'card'), cHead = el('div', 'card-head'), chain = el('div', 'stage-chain');
    cHead.append(el('span', '', '只读广告证据链：Campaign → Ad Group → Target / Search Term'), el('span', 'tag indigo', '脱敏示例'));
    [
      ['1. Campaign (广告活动层)', 'ID: CMP-DE-7719****', '名称: SB-Video-DrainKit-Broad-DE', '7日花费: € 410.00 | 销售额: € 2,091.80', 'ACOS: 19.60% · 预算消耗率 97%'],
      ['2. Ad Group (广告组层)', 'ID: AG-DE-SBV-15****', '投放 SKU: KV-DE-15 (单变体)', '点击率 CTR: 0.78% | 转化率 CVR: 6.45%', '匹配类型: 广泛 (示例)'],
      ['3. Target / Search Term (投放词与搜索词)', '投放词 (Broad): "abflussrinne dusche"', '买家搜索词: "badezimmer abfluss"', '数据: 46 次点击 · 花费 € 65.32 · 2 单', '备注: 点击多、订单少 (示例值)；是否处理由人工判断']
    ].forEach(([title, l1, l2, l3, l4]) => {
      const box = el('div', 'stage-box');
      box.append(el('strong', '', title), el('div', 'num', l1), el('div', 'num', l2), el('div', 'num', l3), el('div', '', l4));
      chain.appendChild(box);
    });
    chainCard.append(cHead, chain);
    mainEl.appendChild(chainCard);
  };

  const renderPlaceholder = (hash) => {
    mainEl.replaceChildren(makeMasthead('未识别的页面', ['路由标识：' + hash]));
    const card = el('section', 'card'), head = el('div', 'card-head'), body = el('div', 'bars');
    head.append(el('span', '', '该地址没有对应的静态页面'), el('span', 'tag warn', '请使用左侧导航'));
    body.append(el('div', '', '本原型的 28 个页面均可从左侧导航进入；当前地址 ' + hash + ' 未登记。'));
    card.append(head, body);
    mainEl.appendChild(card);
  };

  window.erpDraftUi = { mainEl, el, makeMasthead, kit };

  const syncRoute = (fromNav) => {
    const rawHash = window.location.hash || '#overview-main';
    const hash = rawHash === '#' ? '#overview-main' : rawHash;
    if (kit) kit.closeDrawer({ restoreFocus: false });
    let activeLabel = '';
    navLinks.forEach((a) => {
      const on = a.getAttribute('href') === hash;
      a.classList.toggle('active', on);
      if (on) { a.setAttribute('aria-current', 'page'); activeLabel = routeLabel(a); } else a.removeAttribute('aria-current');
    });
    paintTopbar(hash, activeLabel);
    document.title = (activeLabel || '未识别页面') + ' · 跨境运营工作台 静态设计原型';
    if (hash === '#overview-main' && typeof window.renderReferenceOverview === 'function') window.renderReferenceOverview(window.erpDraftUi);
    else if (hash === '#ops-ads') renderAds();
    else if (hash === '#ops-daily-review') renderDailyReview(false);
    else if (hash === '#ops-diagnosis') renderDiagnosis();
    else if (typeof window.erpDraftScreens?.[hash] === 'function') window.erpDraftScreens[hash](window.erpDraftUi);
    else renderPlaceholder(hash);
    if (fromNav === true) window.scrollTo(0, 0);
  };

  window.addEventListener('hashchange', () => syncRoute(true));
  syncRoute(false);
})();
