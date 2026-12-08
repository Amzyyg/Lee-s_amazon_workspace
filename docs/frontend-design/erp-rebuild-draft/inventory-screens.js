(() => {
  const s = (window.erpDraftScreens ||= {});
  const DEMO = ['演示数据 · 未接入真实业务'];

  const KPI_ICONS = ['units', 'stock', 'sales', 'traffic'];
  const KPI_TONES = ['blue', 'rose', 'amber', 'teal'];
  const mkKpis = (el, items) => {
    const kit = window.erpDraftKit;
    const wrap = el('section', 'ov-kpis ov-kpis-' + Math.min(items.length, 4));
    items.forEach(([label, val, note], i) => {
      wrap.append(kit.kpiCard({ icon: KPI_ICONS[i % 4], tone: KPI_TONES[i % 4], label: label, value: val, foot: [note] }));
    });
    return wrap;
  };

  const mkCard = (el, title, tagText, tagCls, headers, rows, evidenceText) => {
    const card = el('section', 'card');
    const head = el('div', 'card-head');
    head.append(el('h3', '', title), el('span', `tag ${tagCls || ''}`.trim(), tagText));
    const table = el('table', 'data-table');
    const thead = el('thead', '');
    const trH = el('tr', '');
    headers.forEach((h, i) => trH.append(el('th', i > 1 ? 'num' : '', h)));
    thead.append(trH);
    const tbody = el('tbody', '');
    rows.forEach((r) => {
      const tr = el('tr', '');
      r.forEach((c, i) => {
        const td = el('td', i > 1 && typeof c === 'string' && /^[0-9¥+-]/.test(c) ? 'num' : '');
        if (c && typeof c === 'object' && c.tag) td.append(el('span', `tag ${c.cls || ''}`.trim(), c.tag));
        else td.textContent = c;
        tr.append(td);
      });
      tbody.append(tr);
    });
    table.append(thead, tbody);
    card.append(head, table, el('div', 'stage-box muted', evidenceText));
    return card;
  };

  s['#ops-cn-warehouse'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('国内仓 · 可用与占用台账', DEMO),
      mkKpis(el, [
        ['实物在库总计 (PCS)', '14,820', '仅计已验收上架批次，不含待检暂存'],
        ['调拨/发运占用 (PCS)', '3,450', '已锁单待出库 · 禁止二次分配'],
        ['可自由分配 (PCS)', '11,370', '仅统计物理件数 · 无跨币种折算假设'],
      ]),
      mkCard(el, '国内分仓 SKU 可用/预留物理台账', '仅件数口径 · 无币种折算', 'ok',
        ['仓位 / MSKU', '品名与批次', '实物在库 (PCS)', '锁定占用 (PCS)', '可用余量 (PCS)', '台账状态'],
        [
          ['东莞一仓 · HM-kettle-08', '温控手冲壶 0.8L · 批次 2603A', '6,200', '1,800 (锁 FBA1902)', '4,400', { tag: '账实核对一致', cls: 'ok' }],
          ['义乌中转仓 · PT-groom-02', '宠物低噪理毛器 · 批次 2603C', '5,420', '1,650 (锁 FBA1905)', '3,770', { tag: '含备货占用', cls: 'warn' }],
          ['东莞一仓 · LT-camp-11', '折叠露营灯 Pro · 批次 2602B', '3,200', '0', '3,200', { tag: '待质检复核 120件未入可用', cls: 'warn' }],
        ],
        '证据约束：本页仅反映国内实体仓 WMS 物理件数（PCS）快照与出库单锁定关系；不绑定目的国站点币种，不执行任何假定汇率折算。'
      )
    );
  };

  s['#ops-fba-stock'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('FBA库存 · 单账号仓储国快照与后发事件', DEMO),
      mkKpis(el, [
        ['当前限定账号 / 区域', 'DE-Main-01 (EU)', '单账号视图 · 严禁跨账号混算'],
        ['已确认库存快照 (PCS)', '8,940', '基准快照：2026-04-17 06:00 UTC'],
        ['快照后未并账事件 (PCS)', '-142 / +600', '盘点调整与预约待签收严格分列'],
      ]),
      mkCard(el, '仓储国(Storage Country)快照 vs 快照后增量事件隔离表', '快照与后发事件分离', 'warn',
        ['仓储国 / FNSKU', '单账号归属 & 运营中心', '已确认快照可售 (PCS)', '快照预留/中转 (PCS)', '快照后待确认事件', '口径状态'],
        [
          ['DE (德国仓储) · X0019A8B21', 'DE-Main-01 · FRA3/LEJ1', '4,120', '380 (FC转运)', '06:00后出库 -85 · 接收中 +600', { tag: '后发事件未并入快照', cls: 'warn' }],
          ['PL (波兰中欧计划) · X0019A8B21', 'DE-Main-01 · WRO2 (PAN-EU)', '2,650', '190 (待移仓)', '06:00后盘点差异 -12 (待核)', { tag: '跨国存储 · 独立核算', cls: 'ok' }],
          ['CZ (捷克仓储) · X0024C1D09', 'DE-Main-01 · PRG2', '1,600', '0', '06:00后客退待检 +45 (不可售)', { tag: '快照与增量分列', cls: 'ok' }],
        ],
        '示例说明：按单账号与仓储国拆分展示；快照数值与快照后事件分栏列示，不合并为单一实时合计。以上数据均为虚构。'
      )
    );
  };

  s['#ops-stock-age'] = ({ mainEl, el, makeMasthead, kit }) => {
    const buckets = ['0-90天', '91-180天', '181-270天', '271-365天+'];
    const colors = ['#22c55e', '#a3c93a', '#f59e0b', '#ef4444'];
    const skus = [
      { kind: 'kettle', name: 'HM-kettle-08 · DE仓储', v: [3200, 610, 420, 90] },
      { kind: 'camp', name: 'LT-camp-11 · UK仓储', v: [450, 380, 680, 300] },
      { kind: 'groom', name: 'PT-groom-02 · DE仓储', v: [2890, 410, 0, 0] }
    ];
    const totals = buckets.map((_, i) => kit.sum(skus.map((k) => k.v[i])));
    const distCard = el('section', 'card ov-card');
    distCard.append(
      kit.sectionHead('库龄分段分布', '3 个 MSKU 合计 · 单位 PCS · 示例数据', null),
      kit.comboChart({
        w: 520, h: 250, labels: buckets, aria: '库龄分段件数分布',
        bars: [{ name: '件数', color: colors[0], colors: colors, values: totals, fmt: (v) => kit.nf(v) + ' 件' }],
        yFmt: (v) => kit.nf(v)
      })
    );
    const skuCard = el('section', 'card ov-card');
    skuCard.append(kit.sectionHead('按 MSKU 的库龄构成', '横向条宽 = 该 MSKU 内各分段占比', null), kit.legend(buckets.map((b, i) => ['bar', colors[i], b])));
    const list = el('div', 'age-list');
    skus.forEach((k) => {
      const tot = kit.sum(k.v);
      const row = el('div', 'age-row');
      const stack = el('div', 'age-stack');
      stack.setAttribute('role', 'img');
      stack.setAttribute('aria-label', k.name + ' 库龄构成：' + k.v.map((v, i) => buckets[i] + ' ' + kit.nf(v) + ' 件').join('，'));
      k.v.forEach((v, i) => {
        if (!v) return;
        const seg = el('i');
        seg.style.width = ((v / tot) * 100).toFixed(2) + '%';
        seg.style.background = colors[i];
        seg.title = buckets[i] + '：' + kit.nf(v) + ' 件';
        stack.appendChild(seg);
      });
      const info = el('div', 'age-info');
      info.append(el('strong', '', k.name), el('span', 'num', '合计 ' + kit.nf(tot) + ' 件 · 181天以上 ' + kit.nf(k.v[2] + k.v[3]) + ' 件'));
      row.append(kit.thumb(k.kind, 36), el('div', 'age-main'));
      row.lastChild.append(info, stack);
      list.appendChild(row);
    });
    skuCard.appendChild(list);
    const grid = el('div', 'grid-2');
    grid.append(distCard, skuCard);
    mainEl.replaceChildren(
      makeMasthead('库龄与冗余风险 · 分段预警', DEMO),
      mkKpis(el, [
        ['181-365天库龄件数 (PCS)', '1,490', '触发超龄附加费预警区间'],
        ['271天以上件数 (PCS)', '390', '其中 365天以上 210 件 · 建议优先评估清理或移仓路径'],
        ['超180天批次入库成本 (CNY口径)', '¥84,150.00', '仅按国内采购入库人民币原值归集'],
      ]),
      grid,
      mkCard(el, '库龄分段结构与 CNY 采购成本风险敞口', '金额严格限定 CNY 原值口径', 'danger',
        ['MSKU / 仓储站点', '0-90天 / 91-180天 (PCS)', '181-270天 (PCS)', '271-365天+ (PCS)', '超龄段采购原值 (仅CNY)', '风险判定'],
        [
          ['HM-kettle-08 · DE仓储', '3,200 / 610', '420', '90 (含365+ 20件)', '¥33,150.00 (CNY入库价)', { tag: '中度积压 · 关注附加费', cls: 'warn' }],
          ['LT-camp-11 · UK仓储', '450 / 380', '680', '300 (含365+ 190件)', '¥51,000.00 (CNY入库价)', { tag: '高危超龄 · 需人工处置', cls: 'danger' }],
          ['PT-groom-02 · DE仓储', '2,890 / 410', '0', '0', '¥0.00 (CNY入库价)', { tag: '周转健康', cls: 'ok' }],
        ],
        '证据约束：所有涉及金额字段均显式限定在「CNY 国内采购与头程入账原值」标签下；外币仓储附加费因站点账单周期未闭环，本表不作跨币种估算或混加。'
      )
    );
  };

  s['#ops-fba-transit'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('FBA在途 · 货件离港与签收时间轴', DEMO),
      mkKpis(el, [
        ['追踪中货件批次', '3 票', '涵盖海运整柜、铁路拼箱与空派'],
        ['已申报发货总件数 (PCS)', '6,400', '按国内仓出库装箱单锁定'],
        ['接收状态含「部分/未知」', '2 票', '严格区分「0接收」与「回传未知/部分」'],
      ]),
      mkCard(el, '货件离港 / 到港 / 运营中心接收对账表', '部分接收与未知状态独立于 0', 'warn',
        ['货件单号 / 渠道', '离港与轨迹节点', '发货申报 (PCS)', '亚马逊已确认接收 (PCS)', '未决差额 / 状态明细', '对账结论'],
        [
          ['FBA1902X8 · 盐田海运至 DE-FRA3', '03-12 离港 → 04-14 抵仓预约', '2,400', '1,820 (部分上架)', '580 件待拆托 (非丢失/非0)', { tag: '部分接收 · 持续上架中', cls: 'warn' }],
          ['FBA1905Y1 · 中欧班列至 PL-WRO2', '03-28 发车 → 04-16 预计到仓 (示例)', '2,200', '未知 (尚未回传)', '干线运输中 · 接收回传未知', { tag: '轨迹在途 · 状态未知≠0', cls: 'warn' }],
          ['FBA1899A4 · 空派专线至 UK-BHX4', '04-02 离港 → 04-09 签收闭环', '1,800', '1,800 (全量确认)', '0 差异 · 0 索赔待办', { tag: '全量签收闭环', cls: 'ok' }],
        ],
        '证据约束：当亚马逊端尚未回传扫描或处于分批拆托阶段时，状态显式标记为「未知」或「部分接收（含差额明细）」，绝不将未回传数据静默归零或等同于全损。'
      )
    );
  };
})();
