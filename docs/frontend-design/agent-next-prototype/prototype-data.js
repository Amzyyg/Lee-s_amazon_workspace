'use strict';
/* Lee's Agent v1.0 prototype — seed fixtures and deterministic demo content.
   Everything here is fictional sample data. No network, no real systems. */

const SCHEMA = 1;
const LEVEL_LABEL = { off: '关闭', low: '低', medium: '中', high: '高' };
const ALL_LEVELS = ['off', 'low', 'medium', 'high'];

function pad2(n) { return String(n).padStart(2, '0'); }
function dayStr(offset) {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

/* ---------- evidence fixtures (fictional) ---------- */
function evidenceFixtures() {
  const y = dayStr(-1), y2 = dayStr(-2);
  return {
    E1: { id: 'E1', short: '订单', title: '订单明细示例导出', kind: '示例数据源 · 虚构 ERP 导出（未连接）', kb: false,
      query: "SELECT site, sku, SUM(qty) AS qty, SUM(net_amount) AS net\nFROM demo_orders\nWHERE order_date IN ('" + y2 + "', '" + y + "')\nGROUP BY site, sku;",
      date: y2 + ' ~ ' + y + '（站点本地日）', currency: 'GBP；DE 按示例汇率 1 EUR = 0.86 GBP 折算', coverage: 'UK、DE 两站 · 18 个 SKU · FR 当日无导出（缺口）', rows: '236 行（示例）' },
    E2: { id: 'E2', short: '广告', title: '广告搜索词报表示例', kind: '示例数据源 · 虚构广告报表（未连接）', kb: false,
      query: "report = search_terms\ndate = " + y + "\nmarketplace = UK\nfilter: spend > 20", date: y + '（UK 本地日）', currency: 'GBP', coverage: 'UK 站 · 2 个广告活动 · 47 个搜索词', rows: '47 行（示例）' },
    E3: { id: 'E3', short: '库存', title: '库存快照示例', kind: '示例数据源 · 虚构库存快照（未连接）', kb: false,
      query: "SELECT sku, on_hand, inbound, avg_daily_7d\nFROM demo_inventory_snapshot\nWHERE snapshot_date = '" + y + "';", date: y + ' 23:59 快照', currency: '不涉及金额', coverage: 'FBA UK 仓 · 4 个 SKU', rows: '4 行（示例）' },
    E4: { id: 'E4', short: '口径', title: '销售口径说明.md', kind: '知识库文档（示例 · 关键词命中，非向量）', kb: true,
      query: '关键词：净销售额、退款、环比', date: '文档更新于 ' + dayStr(-20), currency: '定义：金额统一 GBP', coverage: '库「运营口径」· 第 2 节', rows: '1 个片段' },
    E5: { id: 'E5', short: '产品', title: '产品卡片：BTL-500-BLK', kind: '知识库 · 产品卡片（示例）', kb: true,
      query: 'SKU = BTL-500-BLK', date: '卡片更新于 ' + dayStr(-6), currency: 'GBP', coverage: '1 张产品卡片', rows: '—' },
    E6: { id: 'E6', short: '规则', title: '广告否词规则.md', kind: '知识库文档（示例 · 关键词命中，非向量）', kb: true,
      query: '关键词：否词、点击、零转化', date: '文档更新于 ' + dayStr(-12), currency: '—', coverage: '库「运营口径」· 第 1 节', rows: '1 个片段' }
  };
}

/* ---------- skills ---------- */
const SKILL_SEED = [
  { id: 'sk-sales', slug: 'daily-sales-review', name: '昨日销量复盘', cat: '销售', route: 'sales', enabled: true, version: '1.2.0',
    desc: '按站点汇总昨日订单、销量与净销售额，与前一日对比并定位主要贡献 SKU。', triggers: ['销量', '销售', '销售额', '订单', '昨天', '昨日'], perms: { scripts: true, dbWrite: false, paid: false } },
  { id: 'sk-ads', slug: 'ad-search-term-review', name: '广告搜索词诊断', cat: '广告', route: 'ads', enabled: true, version: '2.0.1',
    desc: '读取广告搜索词报表，标记高花费低转化的搜索词，给出否词与降价建议。', triggers: ['广告', 'acos', 'cpc', '搜索词', '投放', '否词'], perms: { scripts: false, dbWrite: false, paid: true } },
  { id: 'sk-inv', slug: 'inventory-restock-alert', name: '库存补货预警', cat: '库存', route: 'inventory', enabled: true, version: '1.0.3',
    desc: '按近 7 天日均销量计算可售天数，输出补货优先级与待验证项。', triggers: ['库存', '补货', '断货', '可售天数', '备货'], perms: { scripts: true, dbWrite: false, paid: false } },
  { id: 'sk-profit', slug: 'profit-sensitivity', name: '利润四维敏感性', cat: '利润', enabled: true, version: '2.1.0',
    desc: '固定其余参数，只推演售价 / CPC / 转化率 / 自然订单占比四个维度。', triggers: ['利润', '毛利', '敏感性', '盈亏'], perms: { scripts: true, dbWrite: false, paid: false } },
  { id: 'sk-voc', slug: 'review-voc-mining', name: '评论 VOC 挖掘', cat: '选品', enabled: true, version: '1.3.0',
    desc: '聚合竞品差评主题，提炼可迁移的产品改进点。', triggers: ['评论', '差评', 'voc', '舆情'], perms: { scripts: false, dbWrite: false, paid: false } },
  { id: 'sk-weekly', slug: 'weekly-report-builder', name: '经营周报生成', cat: '报告', enabled: true, version: '1.0.0',
    desc: '把一周的销售、广告与库存要点汇总成固定结构的周报草稿。', triggers: ['周报', '月报', '汇报'], perms: { scripts: false, dbWrite: false, paid: false } },
  { id: 'sk-listing', slug: 'listing-bullet-rewrite', name: 'Listing 五点改写', cat: '内容', enabled: false, version: '1.1.0',
    desc: '基于差评主题与竞品卖点，生成差异化的 Listing 五点描述。', triggers: ['listing', '五点', '文案', '标题', '卖点'], perms: { scripts: false, dbWrite: false, paid: false } },
  { id: 'sk-price', slug: 'competitor-price-watch', name: '竞品价格监控', cat: '选品', enabled: false, version: '0.9.0',
    desc: '对比竞品价格与优惠券变化，提示跟价风险。', triggers: ['竞品', '跟价', '降价'], perms: { scripts: false, dbWrite: false, paid: true } },
  { id: 'sk-return', slug: 'return-reason-tagging', name: '退货原因归类', cat: '售后', enabled: false, version: '0.4.0',
    desc: '把退货备注归类为质量、描述不符、物流等原因并统计占比。', triggers: ['退货', '退款', '退货率'], perms: { scripts: false, dbWrite: false, paid: false } },
  { id: 'sk-fba', slug: 'fba-fee-check', name: 'FBA 费用核对', cat: '利润', enabled: false, version: null, draftOnly: true,
    desc: '核对 FBA 配送费与仓储费是否与尺寸分段一致（草稿，尚未发布）。', triggers: ['fba', '配送费', '仓储费'], perms: { scripts: true, dbWrite: false, paid: false } }
];

const SKILL_CATS = ['销售', '广告', '库存', '利润', '选品', '内容', '报告', '售后'];

function skillFilesFor(s) {
  const scriptName = { sales: 'calc_day_over_day', ads: 'flag_search_terms', inventory: 'days_of_cover' }[s.route] || 'helper';
  const perm = s.perms || {};
  const md = '---\nname: ' + s.slug + '\ndisplay_name: ' + s.name + '\ncategory: ' + s.cat +
    '\ntriggers: [' + s.triggers.join(', ') + ']\npermissions_requested:\n  scripts: ' + (perm.scripts ? 'true' : 'false') +
    '\n  db_write: ' + (perm.dbWrite ? 'true' : 'false') + '\n  paid_calls: ' + (perm.paid ? 'true' : 'false') + '\n---\n\n# ' + s.name + '\n\n' + s.desc +
    '\n\n## 何时使用\n- 问题中出现：' + s.triggers.join('、') + '\n- 已启用时由 Agent 自动匹配，无需每次手动选择\n\n## 执行步骤\n1. 确认日期口径与站点范围（默认：昨日 / 全部站点）\n2. 读取 `references/` 中的口径说明\n3. 按 `guides/flow.mmd` 的流程组织分析\n4. 输出：结论 → 核心指标表 → 计算口径 → 待验证项\n\n## 输出约束\n- 金额标注币种；跨站点汇总须说明汇率口径\n- 未验证的判断标注「待验证」\n- 不得写入业务数据库；付费接口调用前必须征得用户确认\n';
  const readme = '# ' + s.name + '\n\n面向维护者的说明文档。\n\n## 包结构\n- `SKILL.md`：提示词与元数据（触发词、权限声明）\n- `guides/`：方法流程（Mermaid 源码）\n- `scripts/`：脚本文件（原型只展示，不执行）\n- `references/`：口径与术语\n\n## 维护流程\n1. 在工作区编辑并「保存草稿」\n2. 「发布版本」生成新的版本快照\n3. 发布不会改变启用状态；启用不会授予脚本、写入或付费权限\n';
  const flow = 'flowchart TD\n  A[接收问题] --> B{日期与站点明确?}\n  B -- 否 --> C[采用默认口径: 昨日 / 全部站点]\n  B -- 是 --> D[读取数据]\n  C --> D\n  D --> E[计算指标与对比]\n  E --> F[输出结论与核心指标表]\n  F --> G[列出待验证项]\n';
  const py = {
    sales: '"""Shipped with the Skill package. The prototype displays this file only; it never executes it."""\n\n\ndef net_sales(rows):\n    gross = sum(r["unit_price"] * r["qty"] for r in rows)\n    refunds = sum(r.get("refund", 0) for r in rows)\n    return gross - refunds\n\n\ndef day_over_day(curr: float, prev: float) -> float:\n    if prev == 0:\n        return float("nan")\n    return (curr - prev) / prev\n',
    ads: '"""Displayed only. Not executed by the prototype."""\n\n\ndef acos(spend: float, ad_sales: float) -> float:\n    return spend / ad_sales if ad_sales else float("inf")\n\n\ndef should_negate(clicks: int, orders: int) -> bool:\n    return clicks > 12 and orders == 0\n',
    inventory: '"""Displayed only. Not executed by the prototype."""\n\n\ndef days_of_cover(on_hand: int, inbound: int, avg_daily_7d: float) -> float:\n    if avg_daily_7d <= 0:\n        return float("inf")\n    return (on_hand + inbound) / avg_daily_7d\n'
  }[s.route] || '"""Placeholder helper. Displayed only; never executed."""\n\n\ndef run(payload: dict) -> dict:\n    return {"status": "not-executed-in-prototype"}\n';
  const gloss = '# 术语与口径\n\n- **净销售额**：Σ(单价 × 数量) − 退款，单位以报表币种为准\n- **环比**：(本期 − 上期) ÷ 上期\n- **站点本地日**：按各站点时区切分的自然日\n- **汇率**：跨站汇总使用示例汇率，正式口径以财务确认为准\n';
  return [
    { path: 'SKILL.md', content: md },
    { path: 'README.md', content: readme },
    { path: 'guides/flow.mmd', content: flow },
    { path: 'scripts/' + scriptName + '.py', content: py },
    { path: 'references/glossary.md', content: gloss }
  ];
}

/* ---------- run plan + deterministic reply content ---------- */
const DATA_STEP = {
  sales: { name: 'fixture.orders_query', label: '读取示例订单导出（虚构 ERP，未连接）', result: '返回 236 行示例订单（UK / DE；FR 缺失）' },
  ads: { name: 'fixture.search_terms', label: '读取示例广告搜索词报表（未连接）', result: '返回 47 个示例搜索词' },
  inventory: { name: 'fixture.inventory_snapshot', label: '读取示例库存快照（未连接）', result: '返回 4 个 SKU 的示例库存' }
};
const CALC_STEP = {
  sales: { label: '计算净销售额、环比与 SKU 贡献', result: '合计环比 −6.7%，UK 贡献主要下滑' },
  ads: { label: '计算 ACOS 并按规则标记搜索词', result: '标记 2 个否定、1 个降价' },
  inventory: { label: '计算可售天数并排序', result: '2 个 SKU 低于 14 天' }
};

function planSteps(route, kbOn, skill) {
  const steps = [];
  steps.push({ key: 'match', name: 'skill.match', label: '解析问题并匹配已启用 Skills', ms: 350,
    result: skill ? '匹配：' + skill.name + ' v' + skill.version : '无可用的匹配 Skill' });
  if (skill) steps.push({ key: 'load', name: 'skill.load', label: '加载 Skill 已发布版本（SKILL.md、references/）', ms: 450, result: '已加载 v' + skill.version + '（脚本未执行）' });
  if (kbOn) steps.push({ key: 'kb', name: 'kb.search', label: '检索已启用知识库（关键词演示，非向量）', ms: 550,
    result: route === 'sales' ? '命中口径说明 1 段、产品卡片 1 张' : route === 'ads' ? '命中否词规则 1 段' : route === 'inventory' ? '命中产品卡片 1 张' : '无相关命中' });
  if (DATA_STEP[route]) {
    steps.push({ key: 'data', name: DATA_STEP[route].name, label: DATA_STEP[route].label, ms: 900, critical: true, result: DATA_STEP[route].result });
    steps.push({ key: 'calc', name: 'calc.compare', label: CALC_STEP[route].label, ms: 450, result: CALC_STEP[route].result });
  }
  steps.push({ key: 'compose', name: 'answer.compose', label: '组织回复（示例文本）', ms: 250, result: '生成示例回复', critical: !DATA_STEP[route] });
  return steps;
}

function cell(v, cls, tag) { return { v: v, cls: cls || '', tag: tag || '' }; }

function buildContent(route, ctx) {
  const kbOn = ctx.kbOn;
  let c;
  if (route === 'sales') {
    c = {
      intro: '结论先给：昨日（示例日期 ' + dayStr(-1) + '）两站合计净销售额 £7,254，较前日 £7,776 下降 6.7%。下滑主要来自 UK 站，DE 站小幅增长；FR 站当日无导出，未纳入合计。',
      table: { caption: '核心指标 · 昨日 vs 前日', note: '示例数据', cols: [['站点'], ['订单', 'r'], ['销量', 'r'], ['净销售额', 'r'], ['前日', 'r'], ['环比', 'r'], ['判断']],
        rows: [
          [cell('UK'), cell('142', 'num r'), cell('168', 'num r'), cell('£5,236', 'num r'), cell('£5,902', 'num r'), cell('−11.3%', 'num r t-bad'), cell('下滑', '', 'bad')],
          [cell('DE'), cell('61', 'num r'), cell('70', 'num r'), cell('£2,018', 'num r'), cell('£1,874', 'num r'), cell('+7.7%', 'num r t-good'), cell('增长', '', 'ok')],
          [cell('FR'), cell('—', 'num r t-mute'), cell('—', 'num r t-mute'), cell('无导出', 'r t-mute'), cell('—', 'num r t-mute'), cell('—', 'num r t-mute'), cell('缺数据', '', '')],
          { total: true, cells: [cell('合计'), cell('203', 'num r'), cell('238', 'num r'), cell('£7,254', 'num r'), cell('£7,776', 'num r'), cell('−6.7%', 'num r t-bad'), cell('')] }
        ] },
      codeTitle: '计算口径',
      code: 'net_sales  = Σ(unit_price × qty) − refunds\ndod_change = (net_sales[d-1] − net_sales[d-2]) ÷ net_sales[d-2]\n\nUK     (5,236 − 5,902) ÷ 5,902 = −11.3%\nDE     (2,018 − 1,874) ÷ 1,874 = +7.7%\nTotal  (7,254 − 7,776) ÷ 7,776 = −6.7%',
      bullets: ['UK「BTL-500-BLK 保温杯」销量 −19 件，约占 UK 下滑的 58%（示例）', 'DE 增长集中在「BTL-750-GRN」，与周末促销时段重合（待验证）', 'FR 站昨日无导出数据，属于覆盖缺口，建议补数后再看合计'],
      note: '以上为虚构示例数据，仅用于演示交互与表格样式，不代表真实经营结果。',
      citations: ['E1', 'E4', 'E5']
    };
  } else if (route === 'ads') {
    c = {
      intro: '昨日（示例）UK 广告花费 £412.60，ACOS 31.8%，较前日上升 4.2pp。上升主要来自 2 个高花费零转化的搜索词。',
      table: { caption: '高花费搜索词 · 昨日', note: '示例数据', cols: [['搜索词'], ['花费', 'r'], ['点击', 'r'], ['订单', 'r'], ['ACOS', 'r'], ['建议']],
        rows: [
          [cell('insulated bottle 1l'), cell('£58.20', 'num r'), cell('64', 'num r'), cell('0', 'num r'), cell('—', 'num r t-mute'), cell('否定精准', '', 'bad')],
          [cell('water bottle kids'), cell('£41.70', 'num r'), cell('52', 'num r'), cell('1', 'num r'), cell('62.4%', 'num r t-bad'), cell('降价 20%', '', 'warn')],
          [cell('steel tumbler'), cell('£36.90', 'num r'), cell('39', 'num r'), cell('0', 'num r'), cell('—', 'num r t-mute'), cell('否定精准', '', 'bad')],
          [cell('brand x bottle'), cell('£22.10', 'num r'), cell('18', 'num r'), cell('3', 'num r'), cell('14.9%', 'num r t-good'), cell('保留', '', 'ok')]
        ] },
      codeTitle: '计算口径',
      code: 'ACOS = ad_spend ÷ ad_sales\nnegate_if = clicks > 12 AND orders = 0\n\nwater bottle kids   41.70 ÷ 66.80  = 62.4%\nbrand x bottle      22.10 ÷ 148.30 = 14.9%',
      bullets: ['两个零转化词合计花费 £95.10，按规则建议否定精准', '「water bottle kids」有转化但 ACOS 过高，建议先降价 20% 观察 3 天', '品牌词表现正常，保持现状'],
      note: '示例数据；广告报表与否词规则均为虚构 fixture，未连接广告后台。',
      citations: ['E2', 'E6']
    };
  } else if (route === 'inventory') {
    c = {
      intro: '按近 7 天日均销量（示例）测算，2 个 SKU 可售天数低于 14 天：BTL-500-BLK 仅 8.7 天，建议优先补货。',
      table: { caption: '可售天数 · 昨日快照', note: '示例数据', cols: [['SKU'], ['在库', 'r'], ['在途', 'r'], ['日均(7d)', 'r'], ['可售天数', 'r'], ['建议']],
        rows: [
          [cell('BTL-500-BLK'), cell('186', 'num r'), cell('0', 'num r'), cell('21.4', 'num r'), cell('8.7', 'num r t-bad'), cell('立即补货', '', 'bad')],
          [cell('LID-SPARE'), cell('95', 'num r'), cell('0', 'num r'), cell('7.1', 'num r'), cell('13.4', 'num r t-bad'), cell('计划补货', '', 'warn')],
          [cell('BTL-750-GRN'), cell('240', 'num r'), cell('120', 'num r'), cell('17.0', 'num r'), cell('21.2', 'num r'), cell('观察', '', '')],
          [cell('CUP-350-WHT'), cell('410', 'num r'), cell('0', 'num r'), cell('9.6', 'num r'), cell('42.7', 'num r t-good'), cell('充足', '', 'ok')]
        ] },
      codeTitle: '计算口径',
      code: 'days_of_cover = (on_hand + inbound) ÷ avg_daily_7d\n\nBTL-500-BLK  (186 + 0)   ÷ 21.4 = 8.7 天\nBTL-750-GRN  (240 + 120) ÷ 17.0 = 21.2 天',
      bullets: ['BTL-500-BLK 按示例头程 21 天计算已无法覆盖，需评估空运（待验证）', 'LID-SPARE 为配件，可与下一批主品合并发货'],
      note: '示例数据；库存快照为虚构 fixture，未连接仓储系统。',
      citations: ['E3', 'E5']
    };
  } else {
    const reason = ctx.reason || '';
    c = {
      intro: reason + '以下是原型的通用示例回复：在真实系统中，这里会由所选模型直接回答；本原型不调用任何模型，因此不包含数据分析或表格。',
      table: null, code: null, codeTitle: '',
      bullets: ['可以在「Skills」中启用相关 Skill 后重新运行此问题', '或换用起始提示中的「昨日销量 / 广告 / 库存」示例问题'],
      note: '原型通用回复（非模型生成）。', citations: []
    };
  }
  if (!kbOn) {
    const ev = evidenceFixtures();
    const dropped = c.citations.filter(function (id) { return ev[id] && ev[id].kb; });
    c.citations = c.citations.filter(function (id) { return !(ev[id] && ev[id].kb); });
    if (dropped.length) c.note += ' 知识库开关已关闭：未检索口径说明 / 产品卡片，结论缺少口径校验。';
  }
  return c;
}

/* ---------- seed state ---------- */
function makeDoneVersion(route, skill, opts) {
  const steps = planSteps(route, opts.kbOn, skill);
  let t = opts.startedAt;
  const scale = opts.durationMs / steps.reduce(function (a, s) { return a + s.ms; }, 0);
  steps.forEach(function (s) {
    s.status = 'done'; s.startAt = t; s.durMs = Math.round(s.ms * scale); t += s.durMs; s.endAt = t;
  });
  return {
    vid: 'v-' + opts.id, status: 'done', startedAt: opts.startedAt, endedAt: opts.startedAt + opts.durationMs, durationMs: opts.durationMs,
    demoRecord: true, route: route, kbOn: opts.kbOn, skill: skill ? { id: skill.id, name: skill.name, version: skill.version } : null,
    matchNote: skill ? 'auto' : 'none', modelId: opts.modelId, level: opts.level, steps: steps,
    content: buildContent(route, { kbOn: opts.kbOn }), revealed: 99, introLen: 9999, subtasks: opts.subtasks || [], runRecordId: opts.runRecordId || null
  };
}

function seedState() {
  const now = Date.now();
  const skills = SKILL_SEED.map(function (s) {
    const files = skillFilesFor(s);
    const published = s.draftOnly ? null : { version: s.version, at: now - 86400000 * 9, files: JSON.parse(JSON.stringify(files)), meta: { name: s.name, desc: s.desc, cat: s.cat, triggers: s.triggers.slice() } };
    return {
      id: s.id, slug: s.slug, name: s.name, cat: s.cat, route: s.route || null, desc: s.desc, triggers: s.triggers.slice(), perms: s.perms,
      enabled: s.draftOnly ? false : s.enabled, files: files, published: published,
      versions: published ? [{ version: s.version, at: published.at, note: '初始发布（示例）', files: JSON.parse(JSON.stringify(files)) }] : [],
      updatedAt: now - 86400000 * 3
    };
  });
  // demo execution records for this month
  const mStart = new Date(); mStart.setDate(1); mStart.setHours(8, 0, 0, 0);
  const span = Math.max(now - mStart.getTime() - 3600000, 3600000);
  const plan = [['sk-sales', 'completed', 16], ['sk-sales', 'failed', 1], ['sk-sales', 'cancelled', 1], ['sk-ads', 'completed', 10], ['sk-ads', 'timeout', 2],
    ['sk-inv', 'completed', 6], ['sk-inv', 'failed', 1], ['sk-profit', 'completed', 4], ['sk-voc', 'completed', 3], ['sk-voc', 'failed', 1],
    ['sk-weekly', 'completed', 2], ['sk-listing', 'completed', 2]];
  const skillRuns = []; let k = 0; const totalRuns = plan.reduce(function (a, p) { return a + p[2]; }, 0);
  plan.forEach(function (p) {
    for (let i = 0; i < p[2]; i++) {
      skillRuns.push({ id: 'sr-seed-' + k, skillId: p[0], status: p[1], at: mStart.getTime() + Math.round(span * (k + 0.5) / (totalRuns + 2)), attempts: (k % 7 === 3) ? 2 : 1, source: 'seed' });
      k++;
    }
  });
  const sk = function (id) { const s = skills.find(function (x) { return x.id === id; }); return s ? { id: s.id, name: s.name, version: s.published.version } : null; };
  const t1 = now - 26 * 60000, t2 = now - 26 * 3600000;
  skillRuns.push({ id: 'sr-demo-1', skillId: 'sk-sales', status: 'completed', at: t1 + 4000, attempts: 1, source: 'demo-conversation' });
  skillRuns.push({ id: 'sr-demo-2', skillId: 'sk-ads', status: 'completed', at: t2 + 3000, attempts: 1, source: 'demo-conversation' });

  const salesV = makeDoneVersion('sales', sk('sk-sales'), { id: 'seed-sales', kbOn: true, startedAt: t1 + 3000, durationMs: 6800, modelId: 'm-pro', level: 'medium', runRecordId: 'sr-demo-1',
    subtasks: [{ id: 'st-1', role: '库存分析员', modelId: 'm-fast', status: 'completed', durationMs: 2100, task: '核查 UK 下滑 SKU 是否因断货', result: 'BTL-500-BLK 昨日在库 186，未断货；下滑更可能来自广告位变化（待验证）', evidence: ['E3'] }] });
  const adsV = makeDoneVersion('ads', sk('sk-ads'), { id: 'seed-ads', kbOn: true, startedAt: t2 + 2500, durationMs: 5200, modelId: 'm-pro', level: 'low', runRecordId: 'sr-demo-2' });

  return {
    schema: SCHEMA,
    ui: { view: 'chat', navCollapsed: false, wsCollapsed: false, sideOpen: true, sideTab: 'status', activeConvId: 'c-sales', kbTab: 'docs', modelTab: 'chat', skillId: null, skillFile: null },
    prefs: { scenario: 'success', kbOn: true, skillsOn: true, channelId: 'ch-a', modelId: 'm-pro', level: 'medium' },
    channels: [
      { id: 'ch-a', name: '示例渠道 A', kind: 'chat', protocol: 'OpenAI 兼容（示例）', baseUrl: 'https://example.invalid/v1', note: '演示用占位地址，原型不发起连接' },
      { id: 'ch-b', name: '示例渠道 B', kind: 'chat', protocol: '本地推理（示例）', baseUrl: '', note: '未填写地址' },
      { id: 'ch-emb', name: '示例向量渠道', kind: 'embedding', protocol: 'Embedding API（示例）', baseUrl: 'https://example.invalid/embed', note: '演示用占位地址' }
    ],
    chatModels: [
      { id: 'm-pro', channelId: 'ch-a', name: 'demo-chat-pro', ctx: 128000, levels: ['off', 'low', 'medium', 'high'], note: '示例对话模型' },
      { id: 'm-fast', channelId: 'ch-a', name: 'demo-chat-fast', ctx: 64000, levels: ['off', 'low'], note: '示例轻量模型' },
      { id: 'm-local', channelId: 'ch-b', name: 'local-chat-demo', ctx: 32000, levels: [], note: '示例：不支持思考等级' }
    ],
    embedModels: [
      { id: 'e-1024', channelId: 'ch-emb', name: 'demo-embed-1024', dim: 1024 },
      { id: 'e-768', channelId: 'ch-emb', name: 'demo-embed-768', dim: 768 },
      { id: 'e-1536', channelId: 'ch-emb', name: 'demo-embed-1536', dim: 1536 }
    ],
    defaultChatId: 'm-pro',
    skills: skills,
    skillRuns: skillRuns,
    kb: {
      libraries: [
        { id: 'lib-ops', name: '运营口径', desc: '销售、广告、汇率等口径说明', enabled: true },
        { id: 'lib-product', name: '产品资料', desc: '规格、包装与卖点资料', enabled: true },
        { id: 'lib-market', name: '市场调研', desc: '类目报告与竞品资料', enabled: false },
        { id: 'lib-cs', name: '客服话术', desc: '售后与退换货话术', enabled: true }
      ],
      docs: [
        { id: 'd1', libId: 'lib-ops', name: '销售口径说明.md', type: 'MD', size: 18432, status: 'ready', addedAt: now - 86400000 * 20, source: 'seed', excerpt: '净销售额 = 单价 × 数量 − 退款；环比 = (本期 − 上期) ÷ 上期；跨站汇总统一折算为 GBP。' },
        { id: 'd2', libId: 'lib-ops', name: '汇率与币种口径.md', type: 'MD', size: 6120, status: 'ready', addedAt: now - 86400000 * 18, source: 'seed', excerpt: '示例汇率：1 EUR = 0.86 GBP，仅用于演示；正式口径以财务每月确认值为准。' },
        { id: 'd3', libId: 'lib-ops', name: '广告否词规则.md', type: 'MD', size: 9310, status: 'ready', addedAt: now - 86400000 * 12, source: 'seed', excerpt: '近 30 天点击 > 12 且零转化的搜索词，建议否定精准；有转化但 ACOS 过高的先降价观察。' },
        { id: 'd4', libId: 'lib-product', name: '产品规格表-2026.xlsx', type: 'XLSX', size: 245760, status: 'ready', addedAt: now - 86400000 * 7, source: 'seed', excerpt: 'BTL-500-BLK 不锈钢保温杯 500ml，重量 320g，包装尺寸 8×8×24cm。' },
        { id: 'd5', libId: 'lib-product', name: '包装尺寸说明.pdf', type: 'PDF', size: 1310720, status: 'pending', addedAt: now - 86400000 * 1, source: 'seed', excerpt: '' },
        { id: 'd6', libId: 'lib-market', name: 'UK 水杯类目报告.pdf', type: 'PDF', size: 8808038, status: 'ready', addedAt: now - 86400000 * 30, source: 'seed', excerpt: '£20–30 价格带竞争集中，保温时长与防漏是差评主要来源。' },
        { id: 'd7', libId: 'lib-market', name: '竞品评论导出.csv', type: 'CSV', size: 3565158, status: 'failed', addedAt: now - 86400000 * 2, source: 'seed', excerpt: '', error: '示例失败：文件编码无法识别（模拟状态）' },
        { id: 'd8', libId: 'lib-cs', name: '退换货话术.md', type: 'MD', size: 7340, status: 'ready', addedAt: now - 86400000 * 15, source: 'seed', excerpt: '退货原因为「保温不足」时，先确认使用方式，再提供换货选项。' }
      ],
      products: [
        { id: 'p1', sku: 'BTL-500-BLK', name: '不锈钢保温杯 500ml · 黑', market: 'UK', price: '24.99', currency: 'GBP', notes: '主推款；卖点：12 小时保温、防漏杯盖' },
        { id: 'p2', sku: 'BTL-750-GRN', name: '不锈钢保温杯 750ml · 绿', market: 'DE', price: '29.99', currency: 'EUR', notes: '周末促销款（示例）' },
        { id: 'p3', sku: 'CUP-350-WHT', name: '陶瓷咖啡杯 350ml · 白', market: 'UK', price: '12.99', currency: 'GBP', notes: '低频补货' }
      ],
      memories: [
        { id: 'mem1', text: '销量分析默认按站点本地日，汇总时统一折算为 GBP。', scope: '全局', source: '用户手动添加（示例）', status: 'confirmed', createdAt: now - 86400000 * 14, confirmedAt: now - 86400000 * 14 },
        { id: 'mem2', text: 'DE 站促销日（如 Prime Day）需单独标注，不与日常数据直接对比。', scope: '站点 · DE', source: '用户手动添加（示例）', status: 'confirmed', createdAt: now - 86400000 * 9, confirmedAt: now - 86400000 * 9 },
        { id: 'mem3', text: '回复时先给结论，再给核心指标表。', scope: '全局', source: '用户手动添加（示例）', status: 'pending', createdAt: now - 86400000 * 1, confirmedAt: null }
      ],
      embedding: { channelId: 'ch-emb', modelId: 'e-1024', indexed: { modelId: 'e-1024', dim: 1024, at: now - 86400000 * 2 }, state: 'ready', progress: 100, lastError: '' }
    },
    roles: [
      { id: 'r-sales', name: '销售分析员', instructions: '负责销售与利润类问题。先给结论，金额标注币种，未验证判断标注「待验证」。', modelId: 'm-pro', skillIds: ['sk-sales', 'sk-profit'], canDelegate: false },
      { id: 'r-inv', name: '库存分析员', instructions: '负责库存、补货与断货风险判断，输出可售天数与补货优先级。', modelId: 'm-fast', skillIds: ['sk-inv'], canDelegate: false },
      { id: 'r-ads', name: '广告优化师', instructions: '负责广告搜索词与投放结构诊断。涉及付费数据源时先说明并等待确认。', modelId: 'm-pro', skillIds: ['sk-ads'], canDelegate: false }
    ],
    mcp: [
      { id: 'mcp-erp', name: 'ERP 只读（示例）', transport: 'stdio', endpoint: 'erp-readonly-demo', configured: true, tools: [{ name: 'orders.query', desc: '按日期与站点查询订单汇总（示例声明）' }, { name: 'inventory.snapshot', desc: '读取指定日期的库存快照（示例声明）' }] },
      { id: 'mcp-ads', name: '广告报表（示例）', transport: 'http', endpoint: 'https://example.invalid/mcp/ads', configured: true, tools: [{ name: 'search_terms.report', desc: '获取搜索词报表（示例声明，付费敏感）' }, { name: 'campaigns.list', desc: '列出广告活动（示例声明）' }] },
      { id: 'mcp-fs', name: '本地文件（示例）', transport: 'stdio', endpoint: 'fs-readonly-demo', configured: false, tools: [{ name: 'files.list', desc: '列出工作目录文件（示例声明）' }, { name: 'files.read', desc: '读取文本文件（示例声明）' }] }
    ],
    convs: [
      { id: 'c-sales', title: '昨日销量复盘（演示）', demo: true, createdAt: t1, updatedAt: t1 + 9800, draft: '', pendingAttach: [],
        messages: [
          { id: 'u-seed-1', role: 'user', text: '分析一下昨天的销量，和前天比有什么变化？', createdAt: t1, attachments: [] },
          { id: 'a-seed-1', role: 'assistant', replyTo: 'u-seed-1', createdAt: t1 + 3000, versions: [salesV], cur: 0 }
        ] },
      { id: 'c-ads', title: '广告花费检查（演示）', demo: true, createdAt: t2, updatedAt: t2 + 7700, draft: '', pendingAttach: [],
        messages: [
          { id: 'u-seed-2', role: 'user', text: '昨天广告花费和 ACOS 有没有异常？', createdAt: t2, attachments: [] },
          { id: 'a-seed-2', role: 'assistant', replyTo: 'u-seed-2', createdAt: t2 + 2500, versions: [adsV], cur: 0 }
        ] }
    ],
    feedback: {}
  };
}
