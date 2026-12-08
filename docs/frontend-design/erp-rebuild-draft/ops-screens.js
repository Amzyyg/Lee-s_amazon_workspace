(function () {
  const s = (window.erpDraftScreens ||= {});
  const DEMO = ['演示数据 · 未接入真实业务', '站点货币: EUR · 静态草稿'];

  function mkTable(el, cols, rows) {
    const tbl = el('table', 'compact-table');
    const thead = el('thead'), hr = el('tr'), tbody = el('tbody');
    cols.forEach(([label, right]) => hr.append(el('th', right ? 'num cell-r' : '', label)));
    thead.append(hr);
    rows.forEach((r) => {
      const tr = el('tr');
      r.forEach((cell, i) => {
        const td = el('td', cols[i][1] ? 'num cell-r' : '');
        td.append(typeof cell === 'string' ? document.createTextNode(cell) : cell);
        tr.append(td);
      });
      tbody.append(tr);
    });
    tbl.append(thead, tbody);
    return tbl;
  }

  const mkKpi = (el, label, val, foot) => {
    const box = el('div', 'kpi');
    box.append(el('div', 'kpi-label', label), el('div', 'kpi-val num', val), el('div', 'kpi-foot', foot));
    return box;
  };

  s['#overview-alerts'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(makeMasthead('异常预警中心 (Amazon EU)', DEMO));
    const filterCard = el('section', 'card'), head = el('div', 'card-head'), bar = el('div', 'bars');
    head.append(el('strong', '', '规则与状态筛选 (静态演示 · 不可操作)'), el('span', 'tag', '示例筛选'));
    ['规则: BuyBox丢失', '规则: 广告ACOS突增', '状态: 待处理 (3)', '状态: 已归档 (0)'].forEach((t) => bar.append(el('span', 'tag', t)));
    filterCard.append(head, bar);

    const listCard = el('section', 'card');
    listCard.append(
      el('div', 'card-head', '异常证据清单 (严格区分实测 0 与 未知)'),
      mkTable(el, [['规则 / 级别', 0], ['站点 · ASIN', 0], ['影响估算', 1], ['当日转化单量', 1], ['证据摘要 / 状态', 0]], [
        ['BuyBox 跌落 · P1', 'DE · B0DEMO101A', 'EUR 1,240.00', '0', el('span', 'tag', '购物车占比 0% (实测零值) · 待核查跟卖')],
        ['CPC 竞价异常 · P2', 'DE · B0DEMO208K', '未知 (归因延迟)', '14', el('span', 'tag', '曝光 8,420 · 晚间账单未知 · 待同步')],
        ['FBA 可售断层 · P1', 'FR · B0DEMO309M', 'EUR 0.00', '0', el('span', 'tag', '在途 240 件 · 预留计数未知')]
      ])
    );
    mainEl.append(filterCard, listCard);
  };

  s['#ops-dashboard'] = ({ mainEl, el, makeMasthead, kit }) => {
    mainEl.replaceChildren(makeMasthead('运营大盘 · 市场流量与周关键词', DEMO));
    const kpis = el('section', 'kpis'), grid = el('div', 'grid-2'), kwCard = el('section', 'card'), stage = el('section', 'card'), sb = el('div', 'stage-box');
    kpis.append(
      mkKpi(el, '项目 / 站点范围', '家居灯具 · DE', '周度窗口: 2026-W14'),
      mkKpi(el, '自然会话总数', '42,680', '环比 +6.4% · 零异常站点: 0'),
      mkKpi(el, '广告引导销售额', 'EUR 18,920.50', '自然归因差额: 未知 (待周结)'),
      mkKpi(el, '核心词首页占比', '62.5%', '监控词数: 16 · 零展现词: 2')
    );
    const trendCard = el('section', 'card ov-card');
    trendCard.append(
      kit.sectionHead('周度流量趋势', '近 8 周 · 自然会话 vs 广告点击 · 示例数据', null),
      kit.legend([['line', '#2563eb', '自然会话'], ['line', '#f59e0b', '广告点击']]),
      kit.comboChart({
        w: 720, h: 250, labels: ['W07', 'W08', 'W09', 'W10', 'W11', 'W12', 'W13', 'W14'], aria: '近8周自然会话与广告点击',
        lines: [
          { name: '自然会话', color: '#2563eb', values: [36200, 37450, 38900, 39800, 40950, 41300, 40120, 42680], fmt: (v) => kit.nf(v) },
          { name: '广告点击', color: '#f59e0b', values: [8100, 8300, 8900, 9200, 9650, 9400, 8950, 9880], fmt: (v) => kit.nf(v) }
        ],
        yFmt: (v) => kit.nf(v)
      })
    );
    kwCard.append(
      el('div', 'card-head', '周度核心关键词流量 (2026-W14 · DE)'),
      mkTable(el, [['关键词', 0], ['周搜索量', 1], ['自然排名', 1], ['CPC 均价', 1], ['周广告花费', 1]], [
        ['schreibtischlampe led', '19,400', '#4', 'EUR 1.15', 'EUR 640.20'],
        ['leselampe klemme dimmbar', '6,850', '#11', 'EUR 0.88', 'EUR 0.00'],
        ['nachtlicht kinder usb', '12,100', '未知 (未抓全)', '未知', 'EUR 215.40']
      ])
    );
    sb.append(el('div', 'card-head', '流量分层口径'), el('p', '', 'EUR 0.00 表示本周停投实测零花费；“未知”表示 ABA 排名或扣费尚未回传，禁止按 0 折算。'));
    stage.append(sb);
    grid.append(kwCard, stage);
    mainEl.append(kpis, trendCard, grid);
  };

  s['#ops-sales'] = ({ mainEl, el, makeMasthead, kit }) => {
    mainEl.replaceChildren(makeMasthead('销售台账 · DE 站点周期明细', ['统计周期：2026-04-01 ~ 04-07（原币 EUR）']));
    const days = ['04-01', '04-02', '04-03', '04-04', '04-05', '04-06', '04-07'];
    const sales = [1720.3, 1894.1, 1860.55, 2010.2, 2105.65, 1968.3, 1919.3];
    const spend = [170.2, 182.4, 176, 195.6, 206.8, 192.5, 191.9];
    const tSales = kit.sum(sales), tSpend = kit.sum(spend);
    const kpis = el('section', 'ov-kpis ov-kpis-4');
    kpis.append(
      kit.kpiCard({ icon: 'sales', tone: 'blue', label: '含税销售额', value: kit.eur(tSales, 2), foot: ['近7日 · 3 款 ASIN'], spark: { values: sales, color: '#2563eb' } }),
      kit.kpiCard({ icon: 'units', tone: 'violet', label: '已发销量', value: '416', unit: '件', foot: ['取消 4 单'] }),
      kit.kpiCard({ icon: 'ads', tone: 'amber', label: '广告花费', value: kit.eur(tSpend, 2), foot: ['占销售额 ' + kit.pct((tSpend / tSales) * 100, 2)], spark: { values: spend, color: '#f59e0b' } }),
      kit.kpiCard({ icon: 'stock', tone: 'rose', label: '毛利（示例值）', value: kit.eur(3505.1, 2), foot: ['已录入 2 款', '1 款成本未录入，未计入'] })
    );
    const trend = el('section', 'card ov-card');
    trend.append(
      kit.sectionHead('日销售额与广告花费', '近7日 · 单位 EUR · 示例数据', null),
      kit.legend([['bar', '#2563eb', '含税销售额'], ['line', '#f59e0b', '广告花费 (右轴)']]),
      kit.comboChart({
        w: 720, h: 260, labels: days, aria: '近7日销售额与广告花费',
        bars: [{ name: '含税销售额', color: '#2563eb', values: sales, fmt: (v) => kit.eur(v, 2) }],
        lines: [{ name: '广告花费', color: '#f59e0b', values: spend, axis: 'right', fmt: (v) => kit.eur(v, 2) }],
        yFmt: kit.kfmt, rFmt: (v) => '€' + kit.nf(v)
      })
    );
    const ledger = el('section', 'card ov-card');
    ledger.append(
      kit.sectionHead('ASIN 销售与结算台账', 'DE · 示例数据 · 未回传项显示为未知', null),
      mkTable(el, [['商品 / ASIN / SKU', 0], ['已发销量', 1], ['取消单量', 1], ['含税销售额', 1], ['广告花费', 1], ['毛利 (示例值)', 1]], [
        [kit.productCell('lamp', '桌面护眼台灯', 'B0DEMO101A · LP-DE-01', 36), '312', '0', 'EUR 9,328.80', 'EUR 1,120.40', 'EUR 2,490.10'],
        [kit.productCell('clip', '夹式阅读灯', 'B0DEMO208K · LP-DE-02', 36), '85', '4', 'EUR 3,391.50', 'EUR 0.00', 'EUR 1,015.00'],
        [kit.productCell('night', '儿童 USB 夜灯', 'B0DEMO512X · LP-DE-NEW', 36), '19', '0', 'EUR 758.10', 'EUR 195.00', '未知 (头程成本未录入)']
      ])
    );
    mainEl.append(kpis, trend, ledger);
  };

  s['#ops-promo-calendar'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(makeMasthead('促销排期日历 · 周视图', DEMO));
    const weekCard = el('section', 'card'), slots = el('div', 'grid-2'), monWed = el('div', 'stage-box'), thuSun = el('div', 'stage-box'), list = el('section', 'card');
    monWed.append(el('strong', '', '周一至周三 (04-06 ~ 04-08)'), el('p', '', 'DE · B0DEMO101A · 7-Day Deal 示例排期 · 活动费用 EUR 70.00 (示例值)'));
    thuSun.append(el('strong', '', '周四至周日 (04-09 ~ 04-12)'), el('p', '', 'FR · B0DEMO309M · 站内 Coupon 9折 · 活动费用 EUR 0.00 (示例值)'));
    slots.append(monWed, thuSun);
    weekCard.append(el('div', 'card-head', '2026-W15 周排期槽位 (静态演示)'), slots);
    list.append(
      el('div', 'card-head', '周促销活动清单'),
      mkTable(el, [['活动时段', 0], ['站点 · ASIN', 0], ['类型', 0], ['折后价', 1], ['活动费用 (示例)', 1], ['增量净利 (示例值)', 1]], [
        ['04-06 00:00 ~ 04-12 23:59', 'DE · B0DEMO101A', '7-Day Deal', 'EUR 25.40', 'EUR 70.00', 'EUR 860.00'],
        ['04-09 08:00 ~ 04-12 20:00', 'FR · B0DEMO309M', 'Coupon 9折', 'EUR 31.50', 'EUR 0.00', '未知 (赎回率未定)'],
        ['04-11 10:00 ~ 04-11 22:00', 'DE · B0DEMO208K', 'Lightning Deal', 'EUR 33.90', '未知 (待确认)', '未知']
      ])
    );
    mainEl.append(weekCard, list);
  };
})();
