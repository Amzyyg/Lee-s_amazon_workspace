import test from 'node:test';
import assert from 'node:assert/strict';
import { adviseThemes, labelBatch } from './label.mjs';

const review = {
  itemRef: { source: 'review', sourceKey: 'secret-key', textHash: 'secret-hash' },
  text: 'Grip feels good. Latch broke.', star: 4, reasonCode: null,
  date: '2026-10-12', market: 'UK', productTitle: 'Tool case', status: 'new',
};
const comment = {
  itemRef: { source: 'return_comment', sourceKey: 'secret-return', textHash: 'secret-text' },
  text: 'Latch broke after 2 days.', star: null, reasonCode: 'WRONG_SIZE',
  date: '2026-10-15', market: 'UK', productTitle: 'Tool case', status: 'new',
};
const tags = [
  { id: 'p', kind: 'part', name: '手柄', definition: '握持部位', synonyms: ['把手'] },
  { id: 'g', kind: 'praise', name: '握感舒适', definition: '握持舒服', synonyms: [] },
  { id: 't', kind: 'theme', name: '断裂', definition: '部件断裂', synonyms: [] },
].map(tag => ({ ...tag, status: 'active', issueCategory: null }));
const positive = {
  polarity: 'positive', part: { id: 'p' }, praise: { id: 'g' }, issue: null,
  theme: null, severity: null, quote: 'Grip feels good.', needsReview: false,
};
const negative = {
  polarity: 'negative', part: { proposal: { kind: 'part', name: '锁扣', definition: '箱盖固定扣' } },
  issue: { proposal: { kind: 'issue', name: '断裂', definition: '使用时断开', issueCategory: 'durability' } },
  praise: null, theme: { id: 't' }, severity: 'severe', quote: 'Latch broke', needsReview: false,
};
const mixed = {
  translationZh: '握感好。锁扣断了。', sentiment: 'neutral', stage: 'inUse',
  scenes: [], reasonMismatch: null, mentions: [positive, negative],
};
const returned = {
  translationZh: '两天后锁扣断了。', sentiment: 'negative', stage: 'earlyUse',
  scenes: [], reasonMismatch: { actualReason: '锁扣断裂' }, mentions: [negative],
};

test('only numbered masked texts, relevant metadata and active tag fields reach the prompt', async () => {
  const extra = {
    orderId: 'secret-order', buyer: 'secret-buyer', staff: 'secret-staff',
    sales: 11, profit: 12, count: 13, rate: 14,
  };
  const signal = new AbortController().signal;
  const result = await labelBatch({
    items: [{ ...review, ...extra }, comment], signal,
    tags: [{ ...tags[0], ...extra }, tags[1], tags[2], { ...tags[0], id: 'secret-old', status: 'merged' }],
    complete: async request => {
      assert.equal(request.signal, signal);
      assert.doesNotMatch(request.system + request.prompt, /secret-|itemRef|sourceKey|textHash/);
      assert.deepEqual(JSON.parse(request.prompt), {
        items: [
          { ref: 1, text: review.text, star: 4, date: review.date, market: 'UK', productTitle: 'Tool case' },
          { ref: 2, text: comment.text, reasonCode: 'WRONG_SIZE', date: comment.date, market: 'UK', productTitle: 'Tool case' },
        ],
        tags: tags.map(({ status, ...tag }) => tag),
      });
      const results = [{ ref: 2, analysis: returned }, { ref: 1, analysis: mixed }];
      return '```json\n' + JSON.stringify({ results }) + '\n```';
    },
  });
  assert.deepEqual(result, {
    results: [{ itemRef: review.itemRef, analysis: mixed }, { itemRef: comment.itemRef, analysis: returned }],
    failed: [],
  });
});

test('a quote invented for this item is cleared even if another item contains it', async () => {
  const bad = { ...negative, quote: comment.text };
  const result = await labelBatch({
    items: [review, comment], tags,
    complete: async () => JSON.stringify({ results: [
      { ref: 1, analysis: { ...mixed, mentions: [positive, bad] } },
      { ref: 2, analysis: returned },
    ] }),
  });
  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.results[0].analysis.mentions, [positive, { ...negative, quote: '', needsReview: true }]);
  assert.deepEqual(result.results[1].analysis, returned);
});

test('unknown tag and missing item both fail without retry', async () => {
  let calls = 0;
  const result = await labelBatch({
    items: [review, comment], tags,
    complete: async () => {
      calls++;
      const mentions = [{ ...positive, praise: { id: 'unknown' } }];
      return JSON.stringify({ results: [{ ref: 1, analysis: { ...mixed, mentions } }] });
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { results: [], failed: [review.itemRef, comment.itemRef] });
});

test('positive and negative mentions reject fields from the other polarity', async () => {
  const result = await labelBatch({
    items: [review, comment], tags,
    complete: async () => JSON.stringify({ results: [
      { ref: 1, analysis: { ...mixed, mentions: [{ ...positive, severity: 'minor' }] } },
      { ref: 2, analysis: { ...returned, mentions: [{ ...negative, praise: positive.praise }] } },
    ] }),
  });
  assert.deepEqual(result, { results: [], failed: [review.itemRef, comment.itemRef] });
});

test('a digit must come from the same theme’s quotes or the entire advice is cleared', async () => {
  const themes = [
    { themeId: 'a', name: '断裂', pairs: [{ part: '锁扣', issue: '断裂' }], quotes: [comment.text] },
    { themeId: 'b', name: '松动', pairs: [{ part: '手柄', issue: '松动' }], quotes: ['Loose grip.'] },
  ];
  const advice = { owner: '品质', action: '检查锁扣强度', recheck: '复查使用2天后的锁扣状态' };
  const result = await adviseThemes({
    themes,
    complete: async () => JSON.stringify({ results: [
      { ref: 1, ...advice },
      { ref: 2, owner: '工厂', action: '检查手柄装配', recheck: '复查使用2天后的手柄状态' },
    ] }),
  });
  assert.deepEqual(result, { a: advice, b: { owner: '', action: '', recheck: '' } });
});
