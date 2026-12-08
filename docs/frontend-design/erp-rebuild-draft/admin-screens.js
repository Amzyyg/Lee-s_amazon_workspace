(function () {
  // Static mock screens. Every value below is fictional; nothing here reads, writes or calls anything.
  const screens = (window.erpDraftScreens ||= {});

  const makeTable = (el, headers, rows) => {
    const tbl = el('table', 'erp-table');
    const thead = el('thead'), trH = el('tr');
    headers.forEach((h) => trH.append(el('th', '', h)));
    thead.append(trH);
    const tbody = el('tbody');
    rows.forEach((r) => {
      const tr = el('tr');
      r.forEach((c) => {
        const isObj = typeof c === 'object';
        const td = el('td', isObj && c.cls && c.cls !== 'tag' ? c.cls : '');
        if (isObj && c.cls === 'tag') td.append(el('span', 'tag', c.text));
        else td.textContent = isObj ? c.text : c;
        tr.append(td);
      });
      tbody.append(tr);
    });
    tbl.append(thead, tbody);
    return tbl;
  };

  const makeBanner = (el, text) => el('div', 'demo-notice', text);

  const makeKpis = (el, items) => {
    const kit = window.erpDraftKit, icons = ['sales', 'units', 'ads', 'traffic'], tones = ['blue', 'violet', 'amber', 'teal'];
    const kpis = el('section', 'ov-kpis ov-kpis-' + Math.min(items.length, 4));
    items.forEach(([k, v, f], i) => kpis.append(kit.kpiCard({ icon: icons[i % 4], tone: tones[i % 4], label: k, value: v, foot: [f] })));
    return kpis;
  };

  screens['#target-performance'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('目标与绩效管理 (CNY 口径)', ['示例数据 · 未接入真实业务', 'CNY 本位币 · 区分 0 与 NULL']),
      makeBanner(el, '静态示例：目标、实绩与调岗记录均为虚构，本页不执行任何写入、锁定或绩效计提。')
    );
    const kpis = makeKpis(el, [
      ['Q2 团队销售额目标 (CNY)', '¥ 4,850,000.00', '示例值'],
      ['Q2 累计实绩 (CNY)', '¥ 3,120,400.00', '完成率 64.34%（示例值相除）'],
      ['毛利额目标 (CNY)', '¥ 960,000.00', '示例值 · 成本口径不在本稿定义'],
      ['未设定月份槽位', 'NULL (2 项)', 'NULL 表示未设定目标，区别于显式 ¥0.00']
    ]);
    const g2 = el('div', 'grid-2'), c1 = el('div', 'card'), c2 = el('div', 'card'), chain = el('div', 'stage-chain');
    c1.append(
      el('div', 'card-head', '人员 × 月度目标与实绩 (单位: CNY · 示例)'),
      makeTable(el, ['负责人', '归属站点/组织', '月份', '销售目标(CNY)', '实际达成(CNY)', '毛利目标(CNY)', '状态/空值语义'], [
        ['示例人员 A', '北美一组 (US)', '2026-03', { text: '¥ 1,200,000', cls: 'num' }, { text: '¥ 1,245,800', cls: 'num' }, { text: '¥ 260,000', cls: 'num' }, '达成 103.8%'],
        ['示例人员 B', '欧洲组 (DE)', '2026-03', { text: '¥ 0.00', cls: 'num' }, { text: '¥ 0.00', cls: 'num' }, { text: '¥ 0.00', cls: 'num' }, '显式零值 (目标为 0)'],
        ['示例人员 B', '北美二组 (调岗后)', '2026-04', { text: 'NULL (未设定)', cls: 'tag' }, { text: '¥ 182,000', cls: 'num' }, { text: 'NULL (未设定)', cls: 'tag' }, '目标未设定 (NULL ≠ 0)']
      ])
    );
    [
      ['示例 · 目标下发', '展示某季度责任目标的录入形态 (CNY)，数值为虚构。'],
      ['示例 · 调岗', '示例人员 B 由 DE 组转入 US 二组；归属与分摊口径以实际产品规则为准，本稿不演示。'],
      ['示例 · 空值', '4 月目标未填写时保留 NULL，不显示为 ¥0.00。']
    ].forEach(([code, desc]) => {
      const sb = el('div', 'stage-box');
      sb.append(el('div', 'tag', code), el('div', '', desc));
      chain.append(sb);
    });
    c2.append(el('div', 'card-head', '调岗与修订记录示例 (只读)'), chain);
    g2.append(c1, c2);
    mainEl.append(kpis, g2);
  };

  screens['#set-data-browser'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('数据浏览 (示例)', ['示例数据 · 未接入真实业务', '虚构表名与字段 · 只读']),
      makeBanner(el, '静态示例：以下数据集名称、字段与行数均为虚构，仅用于展示"数据浏览"页面的布局，不连接任何数据库。')
    );
    const chain = el('div', 'stage-chain'), c = el('div', 'card');
    [
      ['原始数据类 (示例)', '保留各站点原币字段，不跨币种汇总。'],
      ['主数据类 (示例)', '展示 SKU / ASIN / 站点等主键字段的对照形态。'],
      ['汇总类 (示例)', '汇总列与原币列并列展示的形态；具体口径以实际产品为准。']
    ].forEach(([t, d]) => {
      const b = el('div', 'stage-box');
      b.append(el('div', 'card-head', t), el('div', '', d));
      chain.append(b);
    });
    c.append(
      el('div', 'card-head', '示例数据集与字段预览'),
      makeTable(el, ['数据集名 (虚构)', '示例分类', '主键字段', '示例字段', '示例行数', '备注'], [
        ['sample_settlement', '原始数据类', 'settlement_id + posted_date', 'amount_original, currency_code, transaction_type', { text: '142,890', cls: 'num' }, '虚构数据'],
        ['sample_inventory', '主数据类', 'date + msku', 'ending_qty, in_transit_qty, damaged_qty', { text: '28,400', cls: 'num' }, '虚构数据'],
        ['sample_monthly_summary', '汇总类', 'year_month + parent_asin', 'rev_cny, cogs_cny, fx_rate_applied', { text: '3,120', cls: 'num' }, '虚构数据']
      ])
    );
    mainEl.append(chain, c);
  };

  screens['#set-mcp-catalog'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('MCP接口目录 (示例)', ['示例数据 · 未接入真实业务', '用量按供应商原生单位计']),
      makeBanner(el, '静态示例：供应商名称、能力与额度均为虚构占位，不代表任何真实供应商的接口或限额；本页不发起网络请求。')
    );
    const c = el('div', 'card');
    c.append(
      el('div', 'card-head', '供应商 / MCP 服务条目示例'),
      makeTable(el, ['服务条目 (虚构)', '能力说明 (示例)', '原生计量单位', '额度 / 限流', '状态'], [
        ['示例供应商 A · 数据服务', '订单、库存类数据读取', 'calls (调用次数)', '以供应商文档为准 (本稿未填)', '未连接 (静态示例)'],
        ['示例供应商 B · 搜索与榜单', '关键词与榜单类数据读取', 'credits (积分)', '以供应商文档为准 (本稿未填)', '未连接 (静态示例)'],
        ['示例供应商 C · 模型服务', '文本生成与翻译', 'tokens', '以供应商文档为准 (本稿未填)', '未连接 (静态示例)']
      ])
    );
    mainEl.append(c);
  };

  screens['#set-collection-logs'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('采集记录 (示例)', ['示例数据 · 未接入真实业务', '只读 · 无触发按钮']),
      makeBanner(el, '以下为虚构的运行记录，仅展示记录表的布局。本页没有"立即采集"之类的操作。')
    );
    const c = el('div', 'card');
    c.append(
      el('div', 'card-head', '运行记录示例 (虚构)'),
      makeTable(el, ['记录 ID', '数据源 (示例)', '时间窗口', '获取行数', '备注', '状态'], [
        ['RUN-SAMPLE-001', '结算类数据', '2026-03-15 ~ 2026-03-31', { text: '18,420', cls: 'num' }, '示例：正常完成', '成功 (示例)'],
        ['RUN-SAMPLE-002', '广告日报类数据', '2026-03-30 ~ 2026-03-31', { text: '4,105', cls: 'num' }, '示例：正常完成', '成功 (示例)'],
        ['RUN-SAMPLE-003', '库存类数据', '2026-04-01', { text: '未知', cls: 'num' }, '示例：远端限流，未取得数据 (未知 ≠ 0)', '未完成 (示例)']
      ])
    );
    mainEl.append(c);
  };

  screens['#set-service-keys'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('服务密钥 (示例)', ['示例数据 · 未接入真实业务', '仅掩码占位 · 无保存/删除']),
      makeBanner(el, '请勿在此原型中输入任何真实密钥：页面没有可提交的表单，下列均为虚构掩码占位。')
    );
    const c = el('div', 'card');
    c.append(
      el('div', 'card-head', '密钥槽位状态示例 (掩码)'),
      makeTable(el, ['槽位 (虚构)', '用途 (示例)', '掩码显示', '状态', '操作'], [
        ['示例槽位 A', '平台数据服务', '••••••••••••••••', '已配置 (示例)', '仅示意 · 无操作'],
        ['示例槽位 B', '广告数据服务', '••••••••••••••••', '已配置 (示例)', '仅示意 · 无操作'],
        ['示例槽位 C', '模型服务', '(未配置)', '未配置 (示例)', '仅示意 · 无操作']
      ])
    );
    mainEl.append(c);
  };

  screens['#set-runtime-usage'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('运行与用量 (示例)', ['示例数据 · 未接入真实业务', '按供应商原生单位分列']),
      makeBanner(el, '用量按各供应商的原生单位分列 (calls / credits / tokens)，不同单位不相加。数值均为虚构。')
    );
    const kpis = makeKpis(el, [
      ['数据服务调用 (示例供应商 A)', '12,480 calls', '原生单位: calls'],
      ['搜索与榜单 (示例供应商 B)', '3,410 credits', '原生单位: credits'],
      ['模型服务 (示例供应商 C)', '1,840,200 tokens', '原生单位: tokens'],
      ['未采集用量', '未知', '未取得的用量显示为未知，不记为 0']
    ]);
    const c = el('div', 'card');
    c.append(
      el('div', 'card-head', '分供应商用量明细示例 (不跨单位求和)'),
      makeTable(el, ['用量项 (示例)', '供应商 (示例)', '周期', '数值', '原生单位', '汇总说明'], [
        ['数据读取', '示例供应商 A', '2026-03', { text: '8,120', cls: 'num' }, 'calls', '仅同单位相加'],
        ['榜单与关键词查询', '示例供应商 B', '2026-03', { text: '2,260', cls: 'num' }, 'credits', '仅同单位相加'],
        ['文本翻译', '示例供应商 C', '2026-03', { text: '920,500', cls: 'num' }, 'tokens', '仅同单位相加']
      ])
    );
    mainEl.append(kpis, c);
  };

  screens['#set-model-translation'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('模型与翻译设置 (示例)', ['示例数据 · 未接入真实业务', '翻译 / JEV 两种用途分列']),
      makeBanner(el, '静态示例：仅展示"翻译"与"JEV"两种用途各自的配置项布局。渠道、地址、模型与密钥均为占位，本页不调用任何模型。')
    );
    const g2 = el('div', 'grid-2'), c1 = el('div', 'card'), c2 = el('div', 'card');
    c1.append(
      el('div', 'card-head', '用途配置示例 (只读)'),
      makeTable(el, ['用途', '渠道 (占位)', '接口地址 (占位)', '模型 (占位)', '密钥', '启用', '优先级'], [
        ['翻译', '示例渠道 A', '(未填写)', '示例模型 A', '(掩码占位)', '否 (示例)', '1'],
        ['JEV', '示例渠道 B', '(未填写)', '示例模型 B', '(掩码占位)', '否 (示例)', '1']
      ])
    );
    c2.append(
      el('div', 'card-head', '翻译自动化状态示例'),
      makeTable(el, ['项目', '示例状态', '说明'], [
        ['自动翻译', '未启用 (示例)', '静态示例，不触发任何翻译'],
        ['JEV 判断', '未启用 (示例)', '静态示例，不触发任何判断'],
        ['最近运行', '未知', '无运行记录，显示为未知而非 0']
      ])
    );
    g2.append(c1, c2);
    mainEl.append(g2);
  };

  screens['#ops-agent-chat'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('智能体对话 · 独立界面示例', ['示例数据 · 未接入真实业务', '未连接模型 · 发送不可用']),
      makeBanner(el, '这是一个独立静态原型中的界面示例：不连接任何模型或网络，下方对话与证据均为占位文字，不是分析结论。')
    );
    const layout = el('div', 'agent-layout'), rail = el('div', 'card agent-rail'), center = el('div', 'card'), evidence = el('div', 'card agent-evidence');
    rail.append(el('div', 'card-head', '会话列表 (示例)'));
    [
      ['示例会话 1 [当前]', '界面示例：会话标题', '示例副标题'],
      ['示例会话 2', '界面示例：会话标题', '示例副标题'],
      ['示例会话 3', '界面示例：会话标题', '示例副标题']
    ].forEach(([id, title, sub], idx) => {
      const item = el('div', 'agent-item' + (idx === 0 ? ' is-current' : ''));
      item.append(el('div', 'tag', id), el('div', '', title), el('div', 'kpi-foot', sub));
      rail.append(item);
    });
    const headRow = el('div', 'agent-head');
    headRow.append(el('span', '', '对话排版示例'), el('span', 'tag', '无模型 · 无网络'));
    center.append(headRow);
    [
      ['用户 (占位)', '这里显示用户提出的问题。(示例文字)', ''],
      ['智能体 (占位)', '这里显示智能体回复的排版样式。本原型未连接模型，不会生成内容，也不包含任何分析结论。', ' is-agent']
    ].forEach(([role, msg, extra]) => {
      const bubble = el('div', 'agent-bubble' + extra);
      bubble.append(el('div', 'card-head', role), el('div', '', msg));
      center.append(bubble);
    });
    const composer = el('div', 'agent-composer'), input = el('input'), btn = el('button', '', '发送 (不可用)');
    input.type = 'text'; input.disabled = true; input.value = '输入已禁用：静态原型不连接模型';
    input.setAttribute('aria-label', '消息输入框 (已禁用)');
    btn.type = 'button'; btn.disabled = true;
    composer.append(input, btn);
    center.append(composer);
    evidence.append(el('div', 'card-head', '证据面板 (占位)'));
    [
      ['证据 1 · 占位', '此处展示被引用的数据切片。\n(示例文字，无真实数据)'],
      ['证据 2 · 占位', '此处展示另一个数据切片。\n(示例文字，无真实数据)'],
      ['边界提示', '本页不读取业务数据，也不产生建议。']
    ].forEach(([t, body]) => {
      const box = el('div', 'stage-box');
      box.append(el('div', 'tag', t), el('div', '', body));
      evidence.append(box);
    });
    layout.append(rail, center, evidence);
    mainEl.append(layout);
  };
})();
