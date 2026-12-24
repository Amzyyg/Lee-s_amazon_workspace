import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildResearchDocument } from './document.mjs';
import { buildEvidence } from './metrics.mjs';
import { resolveNarrative } from './narrative.mjs';
import { loadSnapshot } from './snapshot.mjs';

const snapshot = await loadSnapshot();

function storedReport(entry, draft) {
  const evidence = buildEvidence(snapshot, entry);
  return resolveNarrative(entry, { draft, evidence }, [null, null]).report;
}

test('category export keeps stored figures, report tables and evidence context', () => {
  const draft = { market: 'UK', object: '园艺水管', node: { path: '园艺 / 水管' },
    months: 24, depth: 'standard', topN: 200 };
  const report = storedReport('category', draft);
  const id = 'category.market.latest-12.revenue';
  report.sections.unshift({ id: 'summary', title: '判断', intro: [
    { text: '估算销售额为' }, { evidenceId: id }, { text: '。' },
  ], table: null });
  report.cards.push({
    type: '伸缩水管', rating: 'watch', window: '已确认调研时段',
    support: [{ text: '估算销售额为' }, { evidenceId: id }], counter: [],
    changeCondition: [{ text: '继续观察需求变化。' }],
  });
  report.observedAt = '2026-12-14T22:30:00Z';
  const doc = buildResearchDocument('category', {
    draft: { ...draft, market: 'DE' }, run: { draft }, report, reportGeneratedAt: '2026-12-15T18:35:00Z',
  });
  assert.equal(doc.scope, '站点：UK · 调研对象：园艺水管 · 调研深度：标准 · 目标类目：园艺 / 水管 · 时间范围（月）：24 · 榜单范围（名）：200');
  assert.equal(doc.conclusion, '估算销售额为' + report.evidence[id].display + '。');
  assert.equal(doc.metrics.find(metric => metric.label === report.evidence[id].label).value, report.evidence[id].display);
  assert.deepEqual(doc.times, [
    { label: '报告生成时间', value: '2026-12-16 02:35' },
    { label: '数据截止', value: '2026-12-14' },
    { label: '观察时间', value: '2026-12-15 06:30' },
  ]);
  assert.deepEqual(doc.findings[0], {
    name: '伸缩水管 · 已确认调研时段', badge: '暂时观望',
    supporting: ['估算销售额为' + report.evidence[id].display], opposing: [], condition: '判断变化条件：继续观察需求变化。',
  });
  assert.deepEqual(doc.sections.filter(section => section.onePage).map(section => section.title), ['判断']);
  for (const section of report.sections.filter(section => section.table)) {
    const table = doc.sections.find(item => item.title === section.title).blocks[0];
    assert.deepEqual(table.columns, section.table.columns.map(column => column.label));
    assert.equal(table.rows.length, section.table.rows.length);
  }
  const [detail] = doc.sections.find(section => section.title === '数据口径详情').blocks;
  const item = report.evidence[id];
  const row = detail.rows.find(row => row[0] === item.label);
  assert.equal(row[1], item.display);
  assert.ok(row[2].includes(item.window.end));
  assert.deepEqual(row.slice(3, 5), [String(item.denominator), String(item.missingCount)]);
  assert.equal(doc.limits[0], report.limitations.map(segment => segment.text).join(''));
});

test('product export maps a legacy report with empty evidence and no rating', () => {
  const draft = { market: 'UK', object: '伸缩水管', depth: 'basic', keywords: ['garden hose'],
    asins: ['B000000001'], lengths: ['50 ft'], exclusions: ['配件'], supplementScope: '仅现有样本' };
  const report = storedReport('product', draft);
  const id = 'product.sample.representative-units';
  const price = Object.keys(report.evidence).find(id => /^product\.length\..+\.price\.median$/.test(id));
  report.evidence[id].value = '';
  report.cards.push({
    name: [{ text: '便捷收纳' }], priceEvidenceId: price, mainSpec: [{ text: '50 ft' }],
    backupSpec: [], benchmarkAsins: draft.asins, improvement: [{ text: '便于收纳' }],
    support: [{ evidenceId: id }], counter: [], validation: [{ text: '验证收纳需求。' }],
  });
  const doc = buildResearchDocument('product', { draft, report, updatedAt: '2026-12-02T18:35:00Z' });
  assert.deepEqual(doc.times[0], { label: '报告生成时间', value: '未知' });
  assert.equal(doc.conclusion, null);
  assert.equal(doc.metrics[1].value, '未知');
  assert.equal(doc.metrics[2].value, report.evidence[price].display);
  assert.deepEqual(doc.findings[0], {
    name: '便捷收纳', badge: null, supporting: [report.evidence[id].label + '：未知'],
    opposing: [], condition: '落地前验证：验证收纳需求。',
  });
  assert.deepEqual(doc.sections.find(section => section.onePage).blocks[0].items,
    ['主推规格：50 ft', '备选规格：未知', '对标 ASIN：B000000001', '重点改进：便于收纳']);
  assert.deepEqual(doc.sections.slice(0, report.sections.length).map(section => section.title),
    report.sections.map(section => section.title));
});
