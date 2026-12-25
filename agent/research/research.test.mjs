import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildEvidence, formatEvidenceDisplay, reviewIssueLabels } from './metrics.mjs';
import { buildModelInput, normalizeEvidenceWindow, parseModelJson, resolveNarrative, validateReport, validateSegments } from './narrative.mjs';
import { createSessions } from './sessions.mjs';
import { loadSnapshot } from './snapshot.mjs';

const snapshot = await loadSnapshot();
const category = new Map(buildEvidence(snapshot, 'category').map(item => [item.id, item]));
const product = new Map(buildEvidence(snapshot, 'product').map(item => [item.id, item]));

// CW/PW are the frozen category/product workbook references on W02.
const figures = [
  ['category.market.latest-12.units', 1255285, 'CW 月度大盘!D18:D29'],
  ['category.market.latest-12.revenue', 32493669.77, 'CW 月度大盘!E18:E29'],
  ['category.market.month.2025-11.units', 29349, 'CW 月度大盘!D17'],
  ['category.market.month.2026-11.units', 27154, 'CW 月度大盘!D29'],
  ['category.market.apr-jul.2026.units', 810350, 'CW 月度大盘!D22:D25'],
  ['category.types.apr-jul.2025.伸缩水管.units', 563734, 'CW 类型对比!D20'],
  ['category.types.apr-jul.2026.伸缩水管.units', 622216, 'CW 类型对比!H20'],
  ['category.variants.roster-parents', 153, 'CW 具体变体!B2', 189],
  ['category.variants.declared-children', 1788, 'CW 具体变体!B3'],
  ['product.cleanup.representative-parents', 47, 'PW 父体分组!B6:B52'],
  ['product.sample.representative-units', 11250, 'PW 父体分组!G6:G52'],
  ['product.length.50-ft.price.median', 16.99, 'PW 父体分组!F6:F52,H6:H52'],
  ['product.length.100-ft.price.median', 21.99, 'PW 父体分组!F6:F52,H6:H52'],
  ['product.length.50-ft.brand.cr3', 81.64, 'PW 父体分组!D6:H52'],
  ['product.length.100-ft.brand.cr3', 39.08, 'PW 父体分组!D6:H52'],
  ['product.child-orders.observed-rows', 196, 'PW 数据校验!C10'],
  ['product.child-orders.total', 4950, 'PW 数据校验!C12'],
  ['product.child-orders.positive', 44, 'PW 数据校验!C13'],
  ['product.child-orders.explicit-zero', 152, 'PW 数据校验!C14'],
];

for (const [id, expected, source, denominator] of figures) {
  test(`${id} (${source})`, t => {
    const item = (id.startsWith('category.') ? category : product).get(id);
    assert.ok(item, `Missing ${id}`);
    const precision = Number.isInteger(expected) ? 0 : 2;
    const actual = precision && typeof item.value === 'number' ? Number(item.value.toFixed(precision)) : item.value;
    t.diagnostic(`${actual}/${expected}`);
    assert.equal(actual, expected, JSON.stringify({
      id, source, rawActual: item.value, window: item.window, denominator: item.denominator,
      sourceRefs: item.sourceRefs.map(({ sourceFile, sourceRows }) => ({ sourceFile, rows: sourceRows.length })),
    }));
    if (denominator !== undefined) assert.equal(item.denominator, denominator);
  });
}

test('frozen UK listing-age table uses listing dates and calendar boundaries', () => {
  const top = category.get('category.rank.1-100.age');
  const age = category.get('category.rank.1-200.age');
  const labels = ['under-3', '3-to-6', '6-to-12', '12-to-16', '16-plus'];
  const values = (item, key) => labels.map(label => item.value[label][key]);
  const shares = item => values(item, 'share').map(value => value.toFixed(2));
  assert.equal(top.denominator, 95);
  assert.equal(age.denominator, 189);
  assert.deepEqual(values(top, 'parents'), [2, 10, 19, 4, 60]);
  assert.deepEqual(values(top, 'estimatedUnits'), [279, 2414, 3449, 709, 12445]);
  assert.deepEqual(shares(top), ['1.45', '12.51', '17.87', '3.67', '64.50']);
  assert.deepEqual(values(top, 'medianRatingCount'), [44, 93.5, 90, 352.5, 833.5]);
  assert.deepEqual(values(top, 'under100RatingCount'), [2, 5, 12, 0, 5]);
  assert.deepEqual(values(age, 'parents'), [3, 13, 56, 11, 106]);
  assert.deepEqual(shares(age), ['1.36', '10.97', '21.46', '4.54', '61.66']);
  assert.equal(age.value.unknown.parents, 0);
  assert.equal(category.get('category.rank.1-200.age.detail-date.missing').value, 24);
  assert.equal(category.get('category.rank.1-200.age.under-3.detail-date.missing').value, 2);
  assert.equal(category.get('category.rank.1-200.age.under-3.detail-date.conflicting').value, 1);
});

test('missing listing dates remain unknown with a known detail date', () => {
  const fixture = structuredClone(snapshot.category);
  fixture.rankedRows.rows.find(row => row.period === 'near30' && row.rank === 1).listedOn = null;
  const age = buildEvidence({ category: fixture }, 'category').find(item => item.id === 'category.rank.1-100.age');
  assert.equal(age.value.unknown.parents, 1);
  assert.equal(age.missingCount, 1);
});

test('unknown AMZ flags, written-review counts and nozzle inclusion remain missing', () => {
  const amz = category.get('category.rank.1-100.amz.links');
  const share = category.get('category.rank.1-100.amz.share');
  assert.equal(amz.value, null);
  assert.equal(share.value, null);
  assert.equal(amz.missingCount, 100);
  assert.equal(category.get('category.rank.101-200.amz.links').value, 6);
  const subset = category.get('category.rank.101-200.amz.share');
  assert.deepEqual([subset.value, subset.denominator, subset.scope], [6, 100, 'category · 排名 101–200']);
  for (const prefix of ['category.rank.1-200', 'category.rank.month.2026-07.1-100', 'category.rank.month.2026-07.1-200']) {
    for (const metric of ['amz.links', 'amz.share', 'seller.cr10']) {
      const item = category.get(prefix + '.' + metric);
      assert.equal(item.value, null, item.id);
      assert.ok(item.reason, item.id);
    }
  }
  assert.equal(category.get('category.rank.1-200.amz.links').missingCount, 100);
  const writtenCounts = [category.get('category.reviews.written-count'), product.get('product.reviews.written-count')];
  for (const item of [...writtenCounts, product.get('product.attributes.nozzle-inclusion')]) {
    assert.equal(item.value, null);
    assert.equal(item.missingCount, item.denominator);
  }
});

test('supplier fractions convert once and raw supply ratios and relevance keep their scale', () => {
  const july = category.get('category.demand.trend.garden%20hose.2026-07.purchaseRate');
  assert.equal(july.display, '2.51%');
  const productJuly = snapshot.product.keywords.rows.find(row => row.term === 'garden hose' && row.period === '2026-07');
  assert.equal(productJuly.purchaseRate.toFixed(2), '2.51');
  assert.equal(productJuly.supplyDemandRatio, 11.58);
  assert.equal(snapshot.product.keywords.rows.find(row => row.relevance != null).relevance, 89);
  for (const [entry, expected] of [['category', ['27.57', '56.69', '53.34']], ['product', ['32.17', '64.72', '60.22']]]) {
    const julyMarket = snapshot[entry].marketTotals.rows.find(row => row.period === '2026-07');
    assert.deepEqual([julyMarket.productCr10, julyMarket.brandCr10, julyMarket.sellerCr10].map(value => value.toFixed(2)), expected);
  }
});

test('partial seasons, latest twelve months, and same-month comparisons name missing months', () => {
  const fixture = structuredClone(snapshot.category);
  for (const key of ['marketTotals', 'rankedRows']) {
    fixture[key].rows = fixture[key].rows.filter(row => !['2026-06', '2025-11'].includes(row.period));
  }
  const items = new Map(buildEvidence({ category: fixture }, 'category').map(item => [item.id, item]));
  for (const [suffix, month] of [
    ['market.apr-jul.2026.units', '2026-06'], ['market.latest-12.units', '2026-06'],
    ['market.latest-12.revenue', '2026-06'], ['types.apr-jul.2026.伸缩水管.units', '2026-06'],
    ['types.apr-jul.2026.伸缩水管.share-change', '2026-06'],
    ['market.month.2026-11.yoy', '2025-11'], ['market.month.2026-06.yoy', '2026-06'],
    ['types.2026-11.paired', '2025-11'],
  ]) {
    const item = items.get('category.' + suffix);
    assert.equal(item.value, null, item.id);
    assert.ok(item.reason.includes(month), item.reason);
  }
});

test('draft and label numbers are accepted only in their confirmed context', () => {
  const review = (entry, draft, text) => validateSegments(entry, [{ text }], {
    draft, evidence: [...(entry === 'category' ? category : product).values()],
  }).ok;
  assert.equal(review('product', { lengths: [50] }, '销量为50件'), false);
  assert.equal(review('product', { lengths: ['50 ft'] }, '销量为50件'), false);
  assert.equal(review('product', { lengths: ['50 ft'] }, '主推50英尺。'), true);
  assert.equal(review('product', { lengths: ['50 ft'] }, '主推50米。'), false);
  assert.equal(review('product', { lengths: [50] }, '主推50英尺。'), false);
  const label = category.get('category.rank.1-100.ratings.below35').label;
  assert.equal(review('category', {}, label), true);
  assert.equal(review('category', {}, '星级为3.5星'), false);
  assert.equal(review('category', { topN: 200 }, '调研 Top 200 样本'), true);
  assert.equal(review('category', { topN: 200 }, '销量是200件'), false);
});

test('follow-up wording permits metric ordinals and quoted quantities without authorizing findings', () => {
  const context = { draft: { lengths: ['50 ft'] }, evidence: [...product.values()], purpose: 'followup',
    content: '去掉第一品牌后，五十英尺还有多少空间？' };
  const validate = text => validateSegments('product', [{ text }], context).ok;
  assert.equal(validate('剔除第一品牌后，五十英尺组的前三品牌占比可与第一款对照。'), true);
  assert.equal(validate('销量为五十件。'), false);
  assert.equal(validate('新增十个品牌。'), false);
});

test('product ASIN mentions distinguish benchmark eligibility from review provenance', () => {
  const { product: source } = snapshot;
  const child = 'B0H66RVPT2';
  const sampled = 'B0HBPNMJTF';
  const scoped = {
    ...source,
    families: { ...source.families, rows: source.families.rows.filter(row => row.repLength === 25 && row.repLengthUnit === 'ft') },
    variants: { ...source.variants, rows: source.variants.rows.filter(row => row.length === 25 && row.lengthUnit === 'ft') },
    reviews: { ...source.reviews, rows: source.reviews.rows.filter(row => row.childAsin === child) },
  };
  const evidence = buildEvidence({ product: scoped }, 'product');
  const context = { draft: { lengths: ['25 ft'] }, evidence };
  const check = value => validateSegments('product', [{ text: value }], context).ok;
  assert.equal(check('对标 ASIN ' + child + '。'), true);
  assert.equal(check('对标 ASIN ' + sampled + '。'), false);
  assert.equal(check('对标 ASIN ABCDEFGHIJ。'), false);
  assert.equal(check('评论采样自 ASIN ' + sampled + '。'), true);
  assert.equal(check('评论采样自 ASIN ' + sampled + '。建议作为对标。'), false);
  assert.equal(check('评论采样自 ASIN B000000000。'), false);
  const excluded = {
    ...scoped, variants: { ...scoped.variants, rows: scoped.variants.rows.filter(row => row.childAsin !== child) },
  };
  assert.equal(validateSegments('product', [{ text: '对标 ASIN ' + child + '。' }], {
    ...context, evidence: buildEvidence({ product: excluded }, 'product'),
  }).ok, false);
});

test('category reports still allow known review ASINs in ordinary mentions', () => {
  const evidence = [...category.values()];
  const context = { draft: { topN: 100 }, gaps: [], evidence };
  const asin = category.get('category.reviews.low-star.rows').value[0].sampledAsin;
  const { observedAt } = JSON.parse(buildModelInput('category', context).input);
  const report = { title: '类目调研', observedAt, limitations: [], cards: [], sections: [
    { id: 'notes', title: '评论观察', intro: [{ text: '核对 ASIN ' + asin + '。' }], table: null },
  ], evidence: {} };
  assert.equal(validateReport('category', report, context).ok, true);
  report.sections[0].intro[0].text = '核对 ASIN B000000000。';
  assert.equal(validateReport('category', report, context).ok, false);
});

test('short model reports use server-built tables and enforce the narrative bounds', () => {
  const context = { draft: { topN: 200 }, gaps: [], evidence: [...category.values()] };
  const input = buildModelInput('category', context);
  assert.match(input.systemPrompt, /最多 3 张卡片、4 个文字章节、零行模型表格/);
  const { observedAt } = JSON.parse(input.input);
  const narrative = { id: 'market', title: '样本观察', intro: [{ text: '观察同口径的市场变化。' }], table: null };
  const report = { title: '类目调研', observedAt, limitations: [], cards: [], sections: [narrative], evidence: {} };
  const accepted = validateReport('category', report, context);
  assert.equal(accepted.ok, true);
  assert.deepEqual(accepted.report.sections[0].intro, narrative.intro);
  assert.ok(accepted.report.sections[0].table.rows.some(row => row.c1.evidenceId === 'category.market.month.2026-11.units'));
  const generated = { ...report, sections: [{ ...narrative, table: { columns: [], rows: [] } }] };
  assert.equal(validateReport('category', generated, context).ok, false);
  const longReport = { ...report, sections: Array.from({ length: 5 }, (_, i) => ({ ...narrative, id: 'notes' + i })) };
  assert.equal(validateReport('category', longReport, context).ok, false);
  assert.equal(validateReport('category', { ...report, cards: [{}, {}, {}, {}] }, context).ok, false);
});

test('evidence labels are unique within each entry and identify the metric and window', () => {
  for (const byId of [category, product]) {
    const labels = new Map();
    for (const { id, label } of byId.values()) {
      assert.ok(label, id);
      assert.ok(!labels.has(label), label + ' is shared by ' + labels.get(label) + ' and ' + id);
      labels.set(label, id);
    }
  }
  assert.equal(category.get('category.types.apr-jul.2026.伸缩水管.yoy').label, '伸缩水管 · 2026 年 4–7 月销量同比');
  assert.match(category.get('category.market.month.2026-11.units').label, /2026 年 11 月/);
  assert.match(product.get('product.length.50-ft.brand.cr3').label, /50 ft.*近 30 天.*前 3 品牌/);
});

test('category cards require a written reason and show both sides of paired seasonal changes', () => {
  const context = { draft: { topN: 200 }, gaps: [], evidence: [...category.values()] };
  const { observedAt } = JSON.parse(buildModelInput('category', context).input);
  const prefix = 'category.types.apr-jul.2026.伸缩水管';
  const share = prefix + '.share-change';
  const yoy = prefix + '.yoy';
  const card = { type: '伸缩水管', rating: 'priority', window: '2026（模型填写的时间）',
    support: [{ evidenceId: yoy }, { evidenceId: share }],
    counter: [], changeCondition: [] };
  const report = { title: '类目调研', observedAt, limitations: [], cards: [card], sections: [], evidence: {} };
  const unreasoned = validateReport('category', report, context);
  assert.ok(unreasoned.reasons.some(reason => reason.includes('文字说明判断依据')));
  card.support.push({ text: '一些产品有增长迹象。' });
  assert.ok(validateReport('category', report, context).reasons.some(reason => reason.includes('份额下降')));
  card.counter.push({ text: '份额可能下滑，需要继续核对。' });
  assert.ok(validateReport('category', report, context).reasons.some(reason => reason.includes('份额下降')));
  card.counter.pop();
  card.counter.push({ text: '份额下滑仍需关注，但估算销量增长支持进一步核对。' });
  const result = validateReport('category', report, context);
  assert.equal(result.ok, true, JSON.stringify(result.reasons));
  const [accepted] = result.report.cards;
  assert.equal(accepted.window, '2025 与 2026 年 4–7 月');
  assert.equal(accepted.support.filter(segment => segment.evidenceId === yoy).length, 1);
  assert.ok(accepted.support.some(segment => segment.evidenceId === prefix + '.units'));
  assert.ok(accepted.support.some(segment => segment.evidenceId === 'category.types.apr-jul.2025.伸缩水管.units'));
  assert.equal(accepted.counter.filter(segment => segment.evidenceId === share).length, 1);
  assert.ok(!accepted.support.some(segment => segment.evidenceId === share));
  for (const text of ['部分指标一致，可以进一步核对。', '一些系列的需求有增长迹象。']) {
    assert.equal(validateSegments('category', [{ text }], context).ok, true);
  }
  assert.equal(validateSegments('category', [{ text: '有两项增长证据。' }], context).ok, false);
});

test('salvage downgrades a priority card when its written reason is removed', () => {
  const context = { draft: { market: 'UK', object: '园艺水管', topN: 200 }, gaps: [], evidence: [...category.values()] };
  const { observedAt } = JSON.parse(buildModelInput('category', context).input);
  const report = { observedAt, limitations: [], evidence: {},
    cards: [{ type: '伸缩水管', rating: 'priority', support: '估算销量达到了十五万件。' }],
    sections: [{ id: 'notes', title: '结论', intro: ['增长与份额需要分别看。'], table: null }] };
  const result = resolveNarrative('category', context, [{ report }]);
  assert.equal(result.status, 'accepted');
  const [retained] = result.report.cards;
  assert.equal(retained.rating, 'insufficient');
  assert.ok(retained.counter.some(segment => segment.text?.includes('证据不足')));
  assert.ok(retained.counter.some(segment => segment.evidenceId === 'category.types.apr-jul.2026.伸缩水管.share-change'));
  assert.deepEqual(result.report.limitations, [{ text: '部分文字未通过数字核验，已略去。' }]);
  assert.doesNotMatch(JSON.stringify(result.report.cards), /十五万件/);
  assert.ok(result.audits[0].removed.some(item => item.path === 'cards[0].rating' && item.text === 'priority'));
});

test('the correction keeps valid sentences when some of its intros and title still contain unsupported numbers', () => {
  const context = { draft: { market: 'UK', object: '伸缩水管', lengths: ['50 ft', '100 ft'] },
    gaps: [], evidence: [...product.values()] };
  const { observedAt } = JSON.parse(buildModelInput('product', context).input);
  const first = { report: { observedAt, limitations: [], evidence: {},
    cards: [{ name: '主规格', support: '估算销量有十万件。' }],
    sections: [{ id: 'notes', title: '结论', intro: '应在同类样本中对照。', table: null }] } };
  assert.equal(resolveNarrative('product', context, [first]).status, 'correct');
  const second = { report: { title: '9999 份型号观察', observedAt, limitations: [], evidence: {},
    cards: [{ name: '主规格', support: '可比较同类价位。' }],
    sections: [
      { id: 'notes', title: '结论', intro: '可以比较代表规格。有八万件销量。', table: null },
      { id: 'price-notes', title: '标价', intro: '参考已观察的标价。比市场价低三分之一。', table: null },
      { id: 'reviews', title: '评论', intro: '可对照低星样本。有三十万条评论。', table: null },
    ] } };
  const result = resolveNarrative('product', context, [first, second]);
  assert.equal(result.status, 'accepted');
  assert.equal(result.report.title, 'UK · 伸缩水管 · 指定产品调研');
  assert.equal(result.report.cards.length, 1);
  assert.deepEqual(result.report.sections.slice(0, 3).map(section => section.intro[0].text),
    ['可以比较代表规格。', '参考已观察的标价。', '可对照低星样本。']);
  assert.doesNotMatch(JSON.stringify(result.report.sections), /八万件|三分之一|三十万条/);
  assert.equal(result.audits.length, 2);
  assert.ok(result.audits[1].removed.some(item => item.path === 'title' && item.text.includes('9999')));
  assert.equal(result.audits[1].removed.filter(item => item.unsafe && item.path.includes('.intro')).length, 3);
});

test('product cards add main-length metrics without repeating cited price or concentration', () => {
  const context = { draft: { lengths: ['50 ft', '100 ft'] }, gaps: [], evidence: [...product.values()] };
  const { observedAt } = JSON.parse(buildModelInput('product', context).input);
  const prefix = 'product.length.50-ft';
  const price = prefix + '.price.median';
  const brand = prefix + '.brand.cr3';
  const card = { name: [{ text: '短款对照' }], mainSpec: [{ text: '主规格为 50 ft。' }], backupSpec: [],
    priceEvidenceId: price, benchmarkAsins: [], improvement: [],
    support: [{ text: '短款适合较小的使用空间。' }, { evidenceId: brand }], counter: [], validation: [] };
  const result = validateReport('product', { title: '指定产品调研', observedAt, limitations: [], cards: [card],
    sections: [], evidence: {} }, context);
  assert.equal(result.ok, true, JSON.stringify(result.reasons));
  const [accepted] = result.report.cards;
  assert.equal(accepted.priceEvidenceId, price);
  assert.deepEqual(accepted.support.flatMap(segment => segment.evidenceId ?? []),
    [brand, prefix + '.matrix.parents', prefix + '.brand.without-leader.cr3']);
});

test('product positioning shows the market median and puts the leading product share next to its claim', () => {
  const context = { draft: { lengths: ['50 ft'] }, gaps: [], evidence: [...product.values()] };
  const { observedAt } = JSON.parse(buildModelInput('product', context).input);
  const prefix = 'product.length.50-ft';
  const share = prefix + '.series.cr1';
  const card = { name: [{ text: '短款对照' }], mainSpec: [{ text: '主规格为 50 ft。' }], backupSpec: [],
    priceEvidenceId: null, benchmarkAsins: [], improvement: [],
    support: [{ text: '需求已被头部单品验证。' }],
    counter: [{ evidenceId: share }], validation: [] };
  const result = validateReport('product', { title: '指定产品调研', observedAt, limitations: [], cards: [card],
    sections: [], evidence: {} }, context);
  assert.equal(result.ok, true, JSON.stringify(result.reasons));
  const [accepted] = result.report.cards;
  assert.equal(accepted.priceEvidenceId, prefix + '.price.median');
  assert.equal(result.report.evidence[accepted.priceEvidenceId].display, '£16.99');
  assert.deepEqual(accepted.support.slice(0, 2), [{ text: '需求已被头部单品验证。' }, { evidenceId: share }]);
  assert.ok(!accepted.counter.some(segment => segment.evidenceId === share));
  assert.equal(result.report.evidence[share].display, '48.33%');
});

test('unavailable paired facts appear in limitations instead of card evidence', () => {
  const scoped = structuredClone(snapshot.category);
  scoped.rankedRows.rows = scoped.rankedRows.rows.filter(row => row.period !== '2026-06');
  const context = { draft: { topN: 200 }, gaps: [], evidence: buildEvidence({ category: scoped }, 'category') };
  const { observedAt } = JSON.parse(buildModelInput('category', context).input);
  const card = { type: '伸缩水管', rating: 'insufficient', support: [{ text: '历史榜单缺少可比月份。' }],
    counter: [], changeCondition: [] };
  const result = validateReport('category', { title: '类目调研', observedAt, limitations: [],
    cards: [card], sections: [], evidence: {} }, context);
  assert.equal(result.ok, true, JSON.stringify(result.reasons));
  const current = 'category.types.apr-jul.2026.伸缩水管.';
  assert.deepEqual(result.report.limitations.map(item => item.evidenceId), [current + 'units', current + 'yoy', current + 'share-change']);
  const [accepted] = result.report.cards;
  assert.ok([...accepted.support, ...accepted.counter].every(item => !item.evidenceId?.startsWith(current)));
});

test('comparison tables group rows by period, type or role and preserve the source evidence', t => {
  for (const [entry, byId, ids] of [
    ['category', category, ['types', 'market', 'price', 'age', 'rank', 'variants', 'demand', 'reviews']],
    ['product', product, ['length', 'attributes', 'benchmarks', 'reviews']],
  ]) {
    const context = { draft: {}, gaps: [], evidence: [...byId.values()] };
    const { observedAt } = JSON.parse(buildModelInput(entry, context).input);
    const result = validateReport(entry, { title: '调研报告', observedAt, limitations: [], cards: [], sections: [], evidence: {} }, context);
    assert.equal(result.ok, true);
    const tables = result.report.sections;
    assert.deepEqual(tables.map(table => table.id), ids);
    assert.equal(Object.keys(result.report.evidence).length, byId.size);
    assert.ok(tables.every(({ table }) => table.rows.length <= 24));
    for (const { table } of tables) for (const row of table.rows) {
      assert.equal(Object.keys(row).length, table.columns.length);
      assert.ok(Object.values(row).every(segment => Object.keys(segment).length === 1));
    }
    if (entry === 'category') {
      const { table } = tables.find(section => section.id === 'market');
      assert.equal(table.rows[0].c0.text, '2026-11');
      assert.equal(table.rows[0].c3.evidenceId, 'category.market.month.2025-11.units');
    }
    t.diagnostic(entry + ' tables (rows x columns): ' + tables.map(({ id, table }) =>
      id + '=' + table.rows.length + 'x' + table.columns.length).join(', '));
  }
});

test('null child-order rows and explicit zeros have distinct evidence', () => {
  assert.equal(product.get('product.child-orders.total').missingCount, 25);
  const emptyProduct = structuredClone(snapshot.product);
  for (const row of emptyProduct.childOrders.rows) {
    row.reportedOrders = null;
    row.observationStatus = 'unobserved';
  }
  const evidence = buildEvidence({ product: emptyProduct }, 'product');
  assert.equal(evidence.find(item => item.id === 'product.child-orders.total').value, null);
  assert.equal(evidence.find(item => item.id === 'product.child-orders.explicit-zero').value, null);
});

test('category and product use their own snapshots and keep distinct sales denominators', () => {
  assert.deepEqual(buildEvidence({ product: snapshot.product }, 'product'), [...product.values()]);
  assert.deepEqual(buildEvidence({ category: snapshot.category }, 'category'), [...category.values()]);
  assert.equal(category.get('category.market.latest-12.units').denominator, 12);
  assert.equal(product.get('product.sample.representative-units').denominator, 47);
  assert.equal(product.get('product.child-orders.total').denominator, 196);
});

function temporaryStore(t) {
  const directory = mkdtempSync(join(tmpdir(), 'research-sessions-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { directory, sessions: createSessions(directory) };
}

test('session edits void confirmations and concurrent confirms share a run', async t => {
  const { directory, sessions } = temporaryStore(t);
  const other = createSessions(directory);
  const initial = sessions.create('category', 'example', { depth: 'basic' });
  const [first, second] = await Promise.all([sessions, other].map(store =>
    Promise.resolve().then(() => store.confirm('category', 'example', initial.revision))));
  assert.equal(first.id, second.id);
  assert.equal(first.status, 'running');
  const updated = sessions.edit('category', 'example', initial.revision, { depth: 'standard' });
  assert.equal(updated.revision, initial.revision + 1);
  assert.equal(updated.confirmation, null);
  assert.throws(() => sessions.confirm('category', 'example', initial.revision), /Stale research revision/);
  assert.throws(() => sessions.edit('category', 'example', initial.revision, {}), /Stale research revision/);
  const next = sessions.confirm('category', 'example', updated.revision);
  assert.notEqual(next.id, first.id);
  assert.throws(() => sessions.finishRun('category', 'example', first.id, {}), /Research run is inactive/);
  sessions.finishRun('category', 'example', next.id, { status: 'completed', evidence: [1], report: { pages: 2 } });
  sessions.appendMessage('category', 'example', { role: 'user', text: 'Change depth' });
  const saved = other.get('category', 'example');
  assert.deepEqual(saved.draft, { depth: 'standard' });
  assert.deepEqual(saved.evidence, [1]);
  assert.deepEqual(saved.report, { pages: 2 });
  assert.deepEqual(saved.messages, [{ role: 'user', text: 'Change depth' }]);
  assert.equal(saved.run.status, 'completed');
  assert.equal(sessions.confirm('category', 'example', updated.revision).id, next.id);
  sessions.create('product', 'example', { length: 100 });
  assert.deepEqual(other.get('product', 'example').draft, { length: 100 });
  assert.throws(() => sessions.get('category', '../example'), /Invalid research session id/);
  assert.throws(() => sessions.get('category', 'parent\\example'), /Invalid research session id/);
  assert.throws(() => sessions.get('../category', 'example'), /Invalid research entry/);
});

test('a later process reads a running session as interrupted', t => {
  const { directory, sessions } = temporaryStore(t);
  const moduleUrl = new URL('./sessions.mjs', import.meta.url).href;
  const program = `import { createSessions } from ${JSON.stringify(moduleUrl)};
const store = createSessions(process.argv[1]);
const { revision } = store.create('product', 'restart', {});
const run = store.confirm('product', 'restart', revision, true, null, null, null, [
  { id: 'model', state: 'pending', startedAt: null, elapsedMs: null, error: null },
]);
store.updateStep('product', 'restart', run.id, 'model', { state: 'running' }, 'model');
const queued = store.create('product', 'queued', {});
store.confirm('product', 'queued', queued.revision, true, null, null, null, [], 1);
console.log(JSON.stringify(run));`;
  const run = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', program, directory], { encoding: 'utf8' }));
  const reopened = sessions.get('product', 'restart');
  assert.equal(reopened.run.id, run.id);
  assert.equal(reopened.run.status, 'interrupted');
  assert.equal(reopened.state, 'interrupted');
  assert.equal(reopened.steps[0].state, 'stopped');
  assert.equal(reopened.activePhase, null);
  const queued = sessions.get('product', 'queued');
  assert.equal(queued.state, 'interrupted');
  assert.equal(queued.queuePosition, null);
  const retry = sessions.confirm('product', 'restart', reopened.revision);
  assert.notEqual(retry.id, run.id);
  assert.equal(retry.status, 'running');
});

test('model JSON accepts a single fence and rejects prose or an extra value', () => {
  const fence = '```';
  const value = { text: '已核对' };
  assert.deepEqual(parseModelJson(JSON.stringify(value)), value);
  assert.deepEqual(parseModelJson('  ' + fence + 'json\n' + JSON.stringify(value) + '\n' + fence + '  '), value);
  assert.deepEqual(parseModelJson(fence + '\n' + JSON.stringify(value) + '\n' + fence), value);
  for (const bad of [
    '解释\n' + fence + 'json\n{}\n' + fence,
    fence + 'json\n{}\n' + fence + '\n解释',
    '{} {}', fence + 'json\n{}\n' + fence + '\n' + fence + 'json\n{}\n' + fence,
  ]) assert.throws(() => parseModelJson(bad), SyntaxError);
});

test('evidence windows have ISO bounds or null without guessing rolling dates', () => {
  assert.deepEqual(normalizeEvidenceWindow({ start: '2024-02', end: '2024-02', observedAt: '2024-03-01T08:30:00+08:00' }), {
    start: '2024-02-01', end: '2024-02-29', observedAt: '2024-03-01T00:30:00.000Z',
  });
  assert.deepEqual(normalizeEvidenceWindow({ start: 'near30', end: 'LAST_30_DAYS', observedAt: null }), {
    start: null, end: null, observedAt: null,
  });
});

test('scalar evidence covers category report tables and formats money', () => {
  const type = 'category.types.near30.伸缩水管';
  const ids = [
    `${type}.parents`, `${type}.units`, `${type}.share`, `${type}.price.median`, `${type}.brand.cr3`,
    `${type}.rank.1-100.parents`, `${type}.rank.101-200.parents`, `${type}.rating.mean`,
    ...['under-3', '3-to-6', '6-to-12', '12-to-16', '16-plus', 'unknown'].map(age => `${type}.age.${age}.parents`),
    'category.types.apr-jul.2026.伸缩水管.yoy', 'category.price.bands.0.linkCount',
    'category.variants.lengths.50-ft.parents', 'category.demand.trend.garden%20hose.2026-11.searches',
  ];
  for (const id of ids) {
    const item = category.get(id);
    assert.ok(item, id);
    assert.equal(typeof item.value, 'number', id);
    assert.match(item.label, /\p{Script=Han}/u);
  }
  for (const item of [...category.values(), ...product.values()]) {
    assert.match(item.label, /\p{Script=Han}/u, item.id);
    if (item.value === null) assert.ok(item.reason, item.id);
    if (item.id.includes('.amz.')) assert.match(item.scope, /Top (100|200)|排名 101–200/, item.id);
  }
  assert.equal(product.get('product.length.100-ft.price.median').display, '£21.99');
  assert.equal(category.get('category.market.latest-12.revenue').display, '£32,493,669.77');
});

test('scalar displays include localized units and unavailable stays null', () => {
  for (const [unit, value, display] of [
    ['GBP', 21.990000000000002, '£21.99'], ['units', 1255285, '1,255,285 件'],
    ['percent', 81.6358, '81.64%'], ['percentage-points', -2.482, '-2.48 个百分点'],
    ['parents', 47, '47 款'], ['children', 196, '196 个'], ['links', 18, '18 条'],
    ['orders', 4950, '4,950 单'], ['reviews', 46, '46 条'], ['ratings', 52, '52 个'],
    ['searches', 150, '150 次'], ['purchases', 11, '11 单'], ['offers', 32, '32 个'],
    ['stars', 3.5, '3.5 星'], ['ratio', 2.45, '2.45 倍'], ['boolean', false, '否'],
    ['reviews', null, null],
  ]) assert.equal(formatEvidenceDisplay(value, unit), display, unit);
  for (const item of [...category.values(), ...product.values()]) {
    assert.ok(Number.isInteger(item.missingCount), item.id);
    if (item.value === null) assert.equal(item.display, null, item.id);
  }
});

test('both report inputs fit the byte target while retaining review rows and scoped validation', t => {
  for (const [entry, byId] of [['category', category], ['product', product]]) {
    const context = { draft: { market: 'UK' }, gaps: [], evidence: [...byId.values()] };
    const model = buildModelInput(entry, context);
    const bytes = Buffer.byteLength(model.systemPrompt) + Buffer.byteLength(model.input);
    const payload = JSON.parse(model.input);
    t.diagnostic(entry + ' prompt and input: ' + bytes + ' bytes');
    assert.ok(bytes <= 60_000, entry + ' model input exceeds 60 KB');
    assert.ok(!model.input.includes('"sourceRefs"'));
    assert.ok(!payload.reviewColumns.includes('reviewId'));
    assert.equal(payload.evidence[entry + '.reviews.low-star.rows'].length,
      byId.get(entry + '.reviews.low-star.rows').value.length);
    if (entry === 'category') {
      const omitted = byId.get('category.rank.1-100.ratings.below35');
      assert.ok(omitted);
      assert.ok(!Object.hasOwn(payload.evidence, omitted.id));
      const report = { title: '类目调研', observedAt: payload.observedAt, limitations: [], cards: [], sections: [
        { id: 'demand', title: '需求', intro: [{ evidenceId: omitted.id }], table: null },
      ], evidence: {} };
      assert.equal(validateReport(entry, report, context).ok, true);
    }
  }
});

test('report normalization accepts bare reports and string limitations while retaining content checks', () => {
  const entry = 'product';
  const context = { draft: { market: 'UK' }, gaps: [], evidence: [...product.values()] };
  const { observedAt } = JSON.parse(buildModelInput(entry, context).input);
  const evidenceId = 'product.reviews.keyword.length.50-ft.body.count';
  const report = { title: '指定产品调研', observedAt, limitations: ['仅分析已有评论摘录。'], cards: [], evidence: {}, sections: [
    { id: 'reviews', title: '评论观察', intro: [{ evidenceId }], table: null },
  ] };
  const accepted = validateReport(entry, report, context);
  assert.equal(accepted.ok, true, JSON.stringify(accepted));
  assert.deepEqual(accepted.report.limitations, [{ text: '仅分析已有评论摘录。' }]);
  assert.equal(accepted.report.evidence[evidenceId].value, 16);
  assert.equal(validateReport(entry, { report: { ...report, limitations: '仅分析已有评论摘录。' } }, context).ok, true);
  assert.equal(validateReport(entry, { report: { ...report, limitations: ['发现五十条问题。'] } }, context).ok, false);
  assert.equal(validateReport(entry, { report, issues: [{ issue: '管身', reviewIds: ['one-example'] }] }, context).ok, false);
});

test('fixed review rules compare the full length and sampled-product groups with the V2 aggregates', t => {
  const rows = product.get('product.reviews.low-star.rows').value;
  assert.equal(rows.length, 139);
  assert.equal(new Set(rows.map(row => row.reviewId)).size, rows.length);
  for (const [length, denominator, verified, expected] of [
    ['50 ft', 53, [19, 7, 8], [16, 6, 5, 0, 28, 6]],
    ['100 ft', 65, [41, 5, 4], [36, 5, 4, 0, 24, 5]],
  ]) {
    const key = length.replace(' ', '-');
    const scoped = rows.filter(row => row.length === length);
    assert.equal(scoped.length, denominator);
    assert.deepEqual(Object.keys(reviewIssueLabels).map((issue, index) => {
      const item = product.get('product.reviews.keyword.length.' + key + '.' + issue + '.count');
      const matching = scoped.filter(row => row.issues.includes(issue));
      assert.equal(item.denominator, denominator);
      assert.equal(item.value, matching.length);
      if (index < verified.length && item.value !== verified[index]) {
        t.diagnostic(length + ' ' + issue + ' · keyword ' + item.value + ' / V2 ' + verified[index]
          + ' · matched review IDs ' + matching.map(row => row.reviewId.slice(0, 12)).join(', '));
      }
      return item.value;
    }), expected);
    for (const [asin, sampled] of Map.groupBy(scoped, row => row.sampledAsin)) {
      const item = product.get('product.reviews.keyword.sample.' + asin + '.length.' + key + '.body.count');
      assert.equal(item.denominator, sampled.length);
      assert.equal(item.value, sampled.filter(row => row.issues.includes('body')).length);
    }
  }
});

test('review classification counts multilingual issue mentions once and leaves unmatched text unclassified', () => {
  const original = snapshot.product.reviews.rows[0];
  const texts = ['The hose split and burst. The tap connector leaked. It shrinks while using it. It kinks.',
    '管身开裂，接头脱落，喷水时回缩，水管打结。', 'Leaked after a month.', 'El producto no me convenció.', 'No holes, no leaks. It never kinks.'];
  const sample = { ...snapshot.product, reviews: { ...snapshot.product.reviews, rows: texts.map((evidenceExcerpt, sourceRow) =>
    ({ ...original, evidenceExcerpt, sourceRow })) } };
  const rows = buildEvidence({ product: sample }, 'product').find(item => item.id === 'product.reviews.low-star.rows').value;
  assert.deepEqual(rows.map(row => row.issues), [
    ['body', 'connector', 'extension', 'kink'], ['body', 'connector', 'extension', 'kink'], ['other'],
    ['unclassified'], ['unclassified'],
  ]);
});

test('all evidence uses defined display units, with the market median labeled literally', () => {
  for (const item of [...category.values(), ...product.values()]) {
    assert.equal(typeof item.label, 'string', item.id);
    assert.doesNotMatch(item.label, /undefined|null|NaN/, item.id);
    if (item.display !== null) assert.doesNotMatch(item.display, /undefined|null|NaN/, item.id);
  }
  assert.match(product.get('product.length.50-ft.matrix.brands').display, / 个$/);
  assert.match(product.get('product.length.50-ft.price.median').label, /市场标价中位数/);
  assert.throws(() => formatEvidenceDisplay(9, 'unknown-unit'), /Unknown evidence unit/);
});

test('list isolates entries and stop wins over a late finish', t => {
  const { sessions } = temporaryStore(t);
  const { revision } = sessions.create('category', 'stoppable', { market: 'UK' });
  sessions.create('product', 'stoppable', { market: 'UK' });
  assert.equal(sessions.list('category').length, 1);
  assert.equal(sessions.list('product').length, 1);
  assert.throws(() => sessions.list('../category'), /Invalid research entry/);
  const question = { kind: 'object', text: '调研什么？', options: [] };
  assert.equal(sessions.setPreparation('category', 'stoppable', revision, { state: 'clarifying', question }).state, 'clarifying');
  const gaps = [{ evidenceSet: 'reviews', label: '评论', requested: 10, available: 2, reason: '已有样本有限' }];
  const draft = sessions.setPreparation('category', 'stoppable', revision, {
    state: 'draft', title: '园艺水管', gaps, estimate: { authorizedCap: 9 },
  });
  assert.equal(draft.question, null);
  assert.equal(draft.estimate.authorizedCap, 0);
  assert.throws(() => sessions.confirm('category', 'stoppable', revision), { code: 'snapshotGap' });
  const run = sessions.confirm('category', 'stoppable', revision, true);
  assert.equal(sessions.get('category', 'stoppable').confirmation.useExistingOnly, true);
  assert.equal(sessions.confirm('category', 'stoppable', revision, false).id, run.id);
  assert.equal(sessions.stop('category', 'stoppable').state, 'stopped');
  const saved = sessions.finishRun('category', 'stoppable', run.id, { status: 'reported', evidence: [], report: {} });
  assert.equal(saved.report, null);
  assert.equal(saved.state, 'stopped');
  assert.deepEqual(sessions.list('category'), [{ id: 'stoppable', title: '园艺水管', state: 'stopped', updatedAt: saved.updatedAt }]);
  assert.equal(sessions.list('product')[0].state, 'draft');
});

test('W02 saved sessions retain their results and can be edited', t => {
  const { directory, sessions } = temporaryStore(t);
  const path = join(directory, 'product');
  mkdirSync(path);
  writeFileSync(join(path, 'session-saved.json'), JSON.stringify({
    entry: 'product', sessionId: 'saved', draft: { market: 'UK' }, revision: 1,
    confirmation: { revision: 1, runId: 'previous' }, run: { id: 'previous', revision: 1, status: 'completed' },
    evidence: [42], report: { title: '已存报告' }, messages: [],
  }));
  const saved = sessions.get('product', 'saved');
  assert.equal(saved.state, 'reported');
  assert.equal(saved.id, 'saved');
  assert.equal(saved.confirmedRevision, 1);
  assert.deepEqual(saved.evidence, [42]);
  assert.equal(sessions.list('product')[0].id, 'saved');
  const edit = sessions.edit('product', 'saved', saved.revision, { depth: 'basic' });
  assert.deepEqual(edit.draft, { market: 'UK', depth: 'basic' });
  assert.equal(sessions.confirm('product', 'saved', edit.revision).status, 'running');
});
