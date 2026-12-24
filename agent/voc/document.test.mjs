import assert from 'node:assert/strict';
import test from 'node:test';
import { buildVocDocument } from './document.mjs';

function fixture() {
  const itemRef = { source: 'review', sourceKey: 'example', textHash: 'review-text' };
  const otherRef = { source: 'return_comment', sourceKey: 'example', textHash: 'comment-text' };
  const mention = { polarity: 'negative', partId: 'part', issueId: 'issue', themeId: 'theme', quote: '测试句甲', severity: 'moderate', needsReview: false };
  const item = {
    itemRef, market: 'DE', date: '2026-12-01', star: 5, reasonCode: null, text: '测试句甲；测试句乙',
    analysis: {
      translationZh: '测试译文', sentiment: 'positive', stage: 'firstUse', scenes: ['模拟场景'],
      reasonMismatch: null,
      mentions: [mention, { ...mention, issueId: 'uncertain', quote: '测试句乙', severity: 'severe', needsReview: true }],
    },
  };
  const otherItem = {
    ...item, itemRef: otherRef, market: 'FR', star: null, reasonCode: 'DEFECTIVE', text: '模拟留言',
    analysis: { ...item.analysis, mentions: [], reasonMismatch: { actualReason: '模拟原因' } },
  };
  const market = {
    market: 'DE', reviewTexts: 1, returnComments: 0, reviewFrom: '2026-12-01', reviewTo: '2026-12-01',
    commentFrom: null, commentTo: null, starCounts: { 5: 1, 4: 0 }, orderedUnits: 200, returnedUnits: 16,
    matchedUnits: 16, matchRate: 1, cohort: { matureDays: 60, orderedUnits: 120, returnedUnits: 6, returnRate: 0.05, suppressed: null },
  };
  const otherMarket = {
    ...market, market: 'FR', reviewTexts: 0, returnComments: 1, commentFrom: '2026-12-02',
    orderedUnits: null, matchRate: null, cohort: { ...market.cohort, returnRate: 0.99, suppressed: 'matchRate' },
  };
  const returns = {
    market: 'DE', returnedUnits: 16, reasons: [{ code: 'DEFECTIVE', units: 16 }],
    dispositions: [{ code: 'SELLABLE', units: 4 }],
  };
  const theme = {
    themeId: 'theme', reviewCount: 1, commentCount: 0, maxSeverity: 'moderate',
    byMarket: [{ market: 'DE', reviewCount: 1, commentCount: 0 }],
    pairs: [{ partId: 'part', issueId: 'issue', textCount: 1 }], itemRefs: [itemRef],
  };
  const selected = {
    textCount: 1, percentAllowed: false, fixFirst: [theme],
    partReputation: [{ partId: 'part', praiseTexts: 0, issueTexts: 1 }],
    returns: { byMarket: [returns], mismatches: [] },
    timing: { stages: [{ stage: 'firstUse', severeTexts: 0 }], months: [{ month: '2026-12', highStarReviews: 1, lowStarReviews: 0, returnComments: 0 }] },
    praise: [{ partId: 'part', praiseId: 'praise', textCount: 1, itemRefs: [itemRef] }],
    scenes: [{ scene: '模拟场景', textCount: 1, itemRefs: [itemRef] }],
    hiddenInGoodReviews: [{ itemRef, star: 5, mentionIndexes: [0] }],
  };
  return {
    report: {
      scope: { title: '模拟产品', asin: 'EXAMPLE', sku: 'SKU-EXAMPLE', market: 'DE', otherMarkets: ['FR'], from: '2026-12-01', to: '2026-12-23', asOf: '2026-12-24' },
      coverage: {
        markets: [market, otherMarket],
        europe: { ...otherMarket, market: 'EU', reviewTexts: 1, cohort: { ...otherMarket.cohort, suppressed: 'orderedUnits' } },
      },
      selected,
      europe: {
        ...selected, textCount: 2,
        returns: {
          byMarket: [returns, { ...returns, market: 'FR' }],
          mismatches: [{ itemRef: otherRef, code: 'DEFECTIVE', actualReason: '模拟原因' }],
        },
      },
      items: [item, otherItem],
      tags: [
        { id: 'part', name: '模拟外壳' }, { id: 'theme', name: '已改名主题' }, { id: 'issue', name: '模拟裂纹' },
        { id: 'praise', name: '模拟好评' }, { id: 'uncertain', name: '模拟待核问题' },
      ],
      amazonHealth: { health: 'GOOD', ncxRate: 1.24, ncxCount: null, orderCount: 70, asOf: '2026-12-22' },
    },
    advice: { theme: { owner: '模拟归口', action: '模拟动作', recheck: '模拟复查' } },
    exportedAt: '2026-12-23T18:15:00Z',
  };
}

test('preserves independent counts, eligible rates and missing values', () => {
  const doc = buildVocDocument(fixture());
  assert.deepEqual(doc.metrics.map(({ value }) => value), ['1', '2']);
  const coverage = doc.sections[0].blocks;
  assert.deepEqual(coverage[0].rows.map((row) => row.slice(0, 4)), [
    ['仅所选站点 DE', '1', '0', '未知'],
    ['泛欧 2 站合计（含 DE）', '1', '0', '未知'],
  ]);
  assert.equal(coverage[0].rows[0].at(-1), '满 60 天 · 5.0%');
  assert.equal(coverage[0].rows[1].at(-1), '满 60 天 · 下单不足 100 件');
  assert.match(coverage[1].text, /100\.0%/);
  assert.match(coverage[2].text, /平台独立口径.*表现 良好.*1\.2%（未知\/70）/);
  assert.doesNotMatch(JSON.stringify(doc.sections), /99\.0%/);
  assert.match(JSON.stringify(doc.sections[3]), /匹配率未知/);
  assert.equal(doc.limits.filter((line) => line.includes('只报条数')).length, 2);
});

test('keeps nine blocks, cites counted evidence and preserves masked item details', () => {
  const doc = buildVocDocument(fixture());
  assert.deepEqual(doc.sections.map(({ title }) => title.slice(0, 2)), ['1.', '2.', '3.', '4.', '5.', '6.', '7.', '8.', '9.']);
  assert.deepEqual(doc.sections.filter(({ onePage }) => onePage).map(({ title }) => title), ['1. 这份数据能信几分？']);
  assert.equal(doc.conclusion, null);
  assert.deepEqual(doc.findings[0], {
    name: '仅所选站点 DE · 已改名主题', badge: '中等',
    supporting: ['评论 1 条 · 退货留言 0 条'], opposing: [], condition: '后续复查：模拟复查',
  });
  const detail = doc.sections[7].blocks[0];
  assert.match(detail.rows[0][9], /模拟待核问题 · 待核/);
  assert.equal(detail.rows[0][10], '中等');
  const evidence = doc.sections[1].blocks.find(({ columns }) => columns?.at(-1) === '证据句');
  assert.equal(evidence.rows[0].at(-1), '测试句甲');
  assert.match(JSON.stringify(doc.sections[1]), /模拟归口.*模拟动作.*模拟复查/);
  assert.match(JSON.stringify(doc.sections[3]), /商品有缺陷.*模拟原因.*模拟留言/);
  assert.doesNotMatch(JSON.stringify(doc.sections[8]), /模拟待核问题/);
});

test('keeps coverage dates, Beijing export time and older missing advice', () => {
  const { report, exportedAt } = fixture();
  const doc = buildVocDocument({ report: { ...report, europe: null, amazonHealth: null }, exportedAt });
  assert.deepEqual(doc.times, [
    { label: '导出时间', value: '2026-12-24 02:15:00（北京时间）' },
    { label: '数据截止', value: '2026-12-24（北京时间）' },
    { label: '仅所选站点 DE评论期', value: '2026-12-01 ~ 2026-12-01' },
  ]);
  assert.equal(doc.findings.length, 1);
  assert.equal(doc.findings[0].condition, null);
  assert.ok(doc.limits.includes('标签改名或合并后，再次导出的内容会变。'));
});

test('limits findings to three per scope while retaining the complete priority section', () => {
  const input = fixture();
  const { report } = input;
  for (const [prefix, block] of [['所选', report.selected], ['泛欧', report.europe]]) {
    const [theme] = block.fixFirst;
    block.fixFirst = Array.from({ length: 4 }, (_, index) => {
      const themeId = prefix + (index + 1);
      report.tags.push({ id: themeId, name: themeId });
      return { ...theme, themeId, itemRefs: [] };
    });
  }
  const doc = buildVocDocument(input);
  assert.deepEqual(doc.findings.map(({ name }) => name.split(' · ').at(-1)), [
    '所选1', '所选2', '所选3', '泛欧1', '泛欧2', '泛欧3',
  ]);
  assert.ok(doc.limits.includes('一页纸每个口径只列前 3 个问题，全部见完整报告。'));
  const priority = JSON.stringify(doc.sections[1]);
  assert.match(priority, /所选4/);
  assert.match(priority, /泛欧4/);
});
