import { projectEvidenceItem } from './narrative.mjs';

const unknown = '未知';
const beijingTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit',
});
const depthLabels = { basic: '基础', standard: '标准', advanced: '加强' };
const ratingLabels = { priority: '优先关注', watch: '暂时观望', insufficient: '证据不足' };
const separator = /^[,，、;；·•|/\\\s-]*$/u;

function time(value) {
  if (!value) return unknown;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : beijingTime.format(new Date(value));
}

function windowText({ start, end, observedAt }) {
  const period = start && end ? time(start) + ' 至 ' + time(end)
    : start ? time(start) + ' 起' : end ? '截至 ' + time(end) : null;
  return [period, observedAt && '数据观察于 ' + time(observedAt)].filter(Boolean).join(' · ') || unknown;
}

function scopeText(entry, draft) {
  const fields = [['站点', draft.market], ['调研对象', draft.object], ['调研深度', depthLabels[draft.depth]]];
  if (entry === 'category') {
    fields.push(['目标类目', draft.node?.path], ['时间范围（月）', draft.months], ['榜单范围（名）', draft.topN]);
  } else {
    fields.push(['关键词', draft.keywords.join('、')], ['参考 ASIN', draft.asins.join('、')],
      ['对比规格', draft.lengths.join('、')], ['排除项', draft.exclusions.join('、')], ['补充范围', draft.supplementScope]);
  }
  return fields.filter(([, value]) => value).map(([label, value]) => label + '：' + value).join(' · ');
}

export function buildResearchDocument(entry, session) {
  const { report } = session;
  const { evidence } = report;
  const referenced = new Set();
  const isCategory = entry === 'category';
  const draft = session.run?.draft ?? session.draft;

  function display(id) {
    const item = evidence[id];
    if (item) referenced.add(id);
    if (item?.value == null || (typeof item.value === 'string' && !item.value.trim()) ||
        !item.display?.trim()) return unknown;
    return item.display;
  }

  function render(segments) {
    return segments.map(segment => segment.text ?? display(segment.evidenceId)).join('').trim();
  }

  function renderCard(segments) {
    const free = segment => !segment || segment.evidenceId || separator.test(segment.text);
    return segments.map((segment, index) => {
      if (!segment.evidenceId) return segment.text;
      const { evidenceId } = segment;
      const item = evidence[evidenceId];
      const value = display(evidenceId);
      if (!item || !free(segments[index - 1]) || !free(segments[index + 1])) return value;
      return item.label + '：' + value;
    }).join('').trim();
  }

  const summary = report.sections.find(section => section.id === 'summary');
  const conclusion = summary ? render(summary.intro) || null : null;
  const sections = report.sections.map(section => {
    const blocks = [];
    if (section !== summary && section.intro.length) blocks.push({ type: 'text', text: render(section.intro) });
    if (section.table) {
      const { columns, rows } = section.table;
      blocks.push({
        type: 'table', columns: columns.map(column => column.label),
        rows: rows.map(row => columns.map(({ key }) => row[key] ? render([row[key]]) || unknown : unknown)),
      });
    }
    return { title: section.title, onePage: section === summary, blocks };
  });

  const metricIds = isCategory
    ? ['category.market.latest-12.units', 'category.market.latest-12.revenue',
      'category.market.last-30-days.units', 'category.market.last-30-days.revenue']
    : ['product.cleanup.representative-parents', 'product.sample.representative-units'];
  const metrics = metricIds.filter(id => evidence[id]).map(id => ({
    label: evidence[id].label, value: display(id), note: windowText(evidence[id].window),
  }));
  const findings = report.cards.map(card => {
    const name = isCategory ? [card.type, card.window].filter(Boolean).join(' · ') : renderCard(card.name) || unknown;
    const conditionText = renderCard(isCategory ? card.changeCondition : card.validation);
    const condition = conditionText
      ? (isCategory ? '判断变化条件：' : '落地前验证：') + conditionText : null;
    if (!isCategory) {
      metrics.push({
        label: name + ' · 市场标价中位数', value: display(card.priceEvidenceId),
        note: evidence[card.priceEvidenceId] ? windowText(evidence[card.priceEvidenceId].window) : '',
      });
      const specs = [
        ['主推规格', renderCard(card.mainSpec)], ['备选规格', renderCard(card.backupSpec)],
        ['对标 ASIN', card.benchmarkAsins.join('、')], ['重点改进', renderCard(card.improvement)],
      ];
      sections.push({
        title: '产品定位建议 · ' + name, onePage: true,
        blocks: [{ type: 'list', items: specs.map(([label, value]) => label + '：' + (value || unknown)) }],
      });
    }
    const support = renderCard(card.support);
    const counter = renderCard(card.counter);
    return {
      name, badge: isCategory ? ratingLabels[card.rating] ?? unknown : null,
      supporting: support ? [support] : [], opposing: counter ? [counter] : [], condition,
    };
  });

  const limitation = render(report.limitations);
  if (referenced.size) {
    sections.push({
      title: '数据口径详情', onePage: false,
      blocks: [{
        type: 'table',
        columns: ['数据', '显示值', '统计窗口', '样本口径 / 分母', '缺失数', '统计范围', '来源记录数'],
        rows: [...referenced].map(id => {
          const item = projectEvidenceItem(evidence[id]);
          return [item.label, display(id), windowText(item.window), String(item.denominator ?? unknown),
            String(item.missingCount ?? unknown), item.scope, item.sourceCount + ' 条'];
        }),
      }],
    });
  }

  const cutoff = Object.values(evidence).map(item => item.window.end).filter(Boolean).sort().at(-1);
  const times = [{ label: '报告生成时间', value: time(session.reportGeneratedAt) }];
  if (cutoff) times.push({ label: '数据截止', value: time(cutoff) });
  times.push({ label: '观察时间', value: time(report.observedAt) });
  return {
    title: report.title, scope: scopeText(entry, draft), times, conclusion, metrics, findings, sections,
    limits: limitation ? [limitation] : [],
  };
}
