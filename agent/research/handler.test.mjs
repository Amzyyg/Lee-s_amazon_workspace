import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { createAgentHandler } from '../server.mjs';
import { createResearchHandler } from './handler.mjs';
import { loadSnapshot } from './snapshot.mjs';

const origin = 'https://work.example';
const cookie = 'yfn_admin_session=' + 'a'.repeat(64);
const config = {
  localKey: 'local-secret', port: 9000, origin,
  channels: [{ id: 'relay', api: 'openai-responses', baseUrl: 'https://relay.example',
    apiKey: 'channel-secret', models: [{ id: 'unready' }, { id: 'ready' }] }],
};
const base = entry => '/research/' + entry + '/sessions';
const categoryPatch = { market: 'UK', node: { id: '4224943031', path: 'Garden Hoses' }, object: '园艺水管' };
const productPatch = { market: 'UK', object: '伸缩水管' };
const snapshot = await loadSnapshot();
const fenced = value => '```json\n' + JSON.stringify(value) + '\n```';

function modelReport(input, extra = []) {
  const { entry, observedAt } = input;
  const evidenceId = entry === 'category' ? 'category.market.latest-12.units' : 'product.sample.representative-units';
  return { report: {
    observedAt, limitations: [], cards: [], evidence: {}, sections: [{
      id: 'summary', title: '样本观察', intro: [{ text: '先看可比样本的规模。' }, { evidenceId }, ...extra], table: null,
    }],
  }, issues: [] };
}

function fixture(t, { data = snapshot, enabled = true, resolveRun } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'research-api-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const state = { turns: [], queue: [], reservations: 0, auth: 204, directory };
  const dependencies = {
    listModels: () => [{ channel: 'relay', model: 'unready', ready: false }, { channel: 'relay', model: 'ready', ready: true }],
    async fetchImpl(url) {
      assert.equal(url, 'http://127.0.0.1:5080/api/auth/verify');
      return { status: state.auth };
    },
    getResearchSnapshot: async () => data,
    async runTurn(options) {
      const input = JSON.parse(options.messages[0].content);
      state.turns.push({ input, options });
      assert.equal(options.model, 'ready');
      assert.deepEqual(options.tools, []);
      options.onDelta('raw-model-json channel-secret');
      const reply = state.queue.shift();
      const output = reply ? await reply(input, options) : modelReport(input);
      return { text: typeof output === 'string' ? output : JSON.stringify(output) };
    },
  };
  const configured = enabled ? { ...config, researchDirectory: directory } : config;
  state.restart = () => {
    if (!resolveRun) {
      state.handle = createAgentHandler(configured, dependencies);
      return;
    }
    const handle = createResearchHandler({
      directory, getSnapshot: dependencies.getResearchSnapshot, resolveRun,
      async turn(options) {
        const input = JSON.parse(options.input);
        state.turns.push({ input, options });
        const reply = state.queue.shift();
        const output = reply ? await reply(input) : modelReport(input);
        return { text: typeof output === 'string' ? output : JSON.stringify(output) };
      },
    });
    state.handle = (req, res, body) => handle({
      req, res, body, redact: value => value, watch: () => undefined,
      reserve() {
        state.reservations++;
        return () => {};
      },
    });
  };
  state.restart();
  state.request = async (path, body, headers = {}) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.url = '/api/agent/v2' + path;
    req.method = body === undefined ? 'GET' : 'POST';
    req.headers = { cookie, origin, 'content-type': 'application/json', ...headers };
    const res = Object.assign(new EventEmitter(), {
      text: '', headers: {}, writableLength: 0,
      setHeader(key, value) { this.headers[key] = value; },
      writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); },
      flushHeaders() { this.headersSent = true; },
      write(text) { this.text += text; },
      end(value = '') { this.write(value); this.writableEnded = true; this.emit('close'); },
    });
    await state.handle(req, res, body);
    res.status ??= res.statusCode;
    if (res.headers['Content-Type']?.startsWith('application/json')) res.json = JSON.parse(res.text);
    assert.doesNotMatch(res.text, /raw-model-json|local-secret|channel-secret/);
    return res;
  };
  state.create = async entry => {
    const response = await state.request(base(entry), {});
    assert.equal(response.status, 201);
    return { path: base(entry) + '/' + response.json.id, ...response.json };
  };
  state.edit = async (session, patch) => {
    const response = await state.request(session.path + '/edit', { revision: session.revision, patch });
    assert.equal(response.status, 200);
    return { path: session.path, ...response.json };
  };
  state.wait = async (session, target) => {
    for (let i = 0; i < 80; i++) {
      const latest = (await state.request(session.path)).json;
      if (latest?.state === target) return latest;
      await setImmediate();
    }
    assert.fail('Session did not reach ' + target);
  };
  return state;
}

test('UK category and product run through send, report, saved follow-up, and edit', async t => {
  const f = fixture(t);
  for (const [entry, patch] of [['category', categoryPatch], ['product', productPatch]]) {
    const session = await f.create(entry);
    assert.equal(session.question.kind, 'market');
    f.queue.push(() => ({ action: 'patch', patch }));
    const draft = (await f.request(session.path + '/send', { content: '调研英国站' + patch.object + ' channel-secret' })).json;
    assert.equal(draft.state, 'draft');
    assert.match(draft.messages[0].segments[0].text, /…/);
    assert.equal(draft.estimate.authorizedCap, 0);
    assert.equal(f.turns.at(-1).options.maxTokens, 4096);
    const confirm = await f.request(session.path + '/confirm', { revision: draft.revision, useExistingOnly: true });
    assert.equal(confirm.status, 202);
    const report = await f.wait(session, 'reported');
    assert.equal(report.runId, confirm.json.runId);
    assert.equal(report.report.title, entry === 'category' ? 'UK · Garden Hoses（园艺水管） · 类目调研' : 'UK · 伸缩水管 · 指定产品调研');
    assert.equal(f.turns.at(-1).options.maxTokens, 16000);
    const id = Object.keys(report.report.evidence)[0];
    const item = report.report.evidence[id];
    assert.match(item.display, /件$/);
    assert.equal(item.sourceCount, entry === 'category' ? 12 : 94);
    assert.equal(Object.hasOwn(item, 'sourceRefs'), false);
    assert.equal(item.window.start, entry === 'category' ? '2025-12-01' : null);
    assert.equal(item.window.end, entry === 'category' ? '2026-11-30' : null);
    assert.match(item.window.observedAt, /^\d{4}-\d{2}-\d{2}T/);
    const record = JSON.parse(readFileSync(join(f.directory, entry, 'session-' + session.id + '.json'), 'utf8'));
    assert.equal(item.sourceCount, record.report.evidence[id].sourceRefs
      .reduce((count, reference) => count + reference.sourceRows.length, 0));
    f.queue.push(() => ({ action: 'followup', segments: [{ evidenceId: id }] }));
    const followup = (await f.request(session.path + '/send', { content: '样本规模如何？' })).json;
    assert.equal(followup.revision, draft.revision);
    assert.equal(f.turns.at(-1).options.maxTokens, 8000);
    assert.equal(followup.messages.at(-1).segments[0].evidenceId, id);
    assert.deepEqual(followup.messages.at(-1).evidence[id], item);
    f.queue.push(() => ({ action: 'patch', patch: { depth: 'standard' } }));
    const changed = (await f.request(session.path + '/send', { content: '改用标准版' })).json;
    assert.equal(changed.state, 'draft');
    assert.equal(changed.report, null);
    assert.equal(changed.confirmedRevision, null);
  }
});

test('leader follow-up uses scoped evidence and preserves a fallback answer after output limit', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('product'), { ...productPatch, lengths: ['50 ft', '100 ft'] });
  await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  const report = await f.wait(session, 'reported');
  const question = '去掉第一品牌后，50 英尺还有多少空间？';
  const prefix = 'product.length.50-ft.brand.without-leader.';
  const before = f.turns.length;
  f.queue.push(() => ({ action: 'followup', segments: [
    { text: '去掉第一品牌后，可以对照前三品牌的占比。' }, { evidenceId: prefix + 'cr3' },
  ] }));
  const answered = await f.request(session.path + '/send', { content: question });
  assert.equal(answered.status, 200);
  assert.equal(f.turns.length, before + 1);
  assert.equal(answered.json.messages.at(-1).segments[0].text, '去掉第一品牌后，可以对照前三品牌的占比。');
  assert.equal(f.turns.at(-1).options.maxTokens, 8000);
  const { options, input } = f.turns.at(-1);
  const bytes = Buffer.byteLength(options.systemPrompt) + Buffer.byteLength(options.messages[0].content);
  t.diagnostic('50 ft leader follow-up prompt and input: ' + bytes + ' bytes');
  assert.ok(bytes < 20000);
  assert.ok(input.evidence[prefix + 'remaining-units']);
  assert.ok(input.evidence[prefix + 'remaining-share']);
  assert.ok(input.evidence['product.sample.representative-units']);
  assert.equal(input.evidence['product.length.100-ft.brand.without-leader.remaining-units'], undefined);
  assert.equal(input.evidence['product.reviews.low-star.rows'], undefined);
  assert.ok(answered.json.messages.at(-1).evidence[prefix + 'cr3']);

  const partialStart = f.turns.length;
  f.queue.push(() => ({ action: 'followup', segments: [
    { text: '其余品牌仍有销量。销量为876543件。' }, { evidenceId: prefix + 'cr3' },
    { text: '可以核对其余品牌的实际销量。' }, { evidenceId: prefix + 'remaining-units' },
  ] }));
  const partial = await f.request(session.path + '/send', { content: question });
  assert.equal(partial.status, 200);
  assert.equal(f.turns.length, partialStart + 1);
  assert.doesNotMatch(partial.text, /876543/);
  assert.deepEqual(partial.json.messages.at(-1).segments, [
    { text: '其余品牌仍有销量。' }, { text: '可以核对其余品牌的实际销量。' }, { evidenceId: prefix + 'remaining-units' },
  ]);
  assert.equal(partial.json.messages.at(-1).evidence[prefix + 'cr3'], undefined);

  f.queue.push(() => ({ action: 'followup', segments: [{ text: '销量有五十件。' }] }),
    () => { throw Object.assign(new Error('Turn failed'), { code: 'outputLimit' }); });
  const fallback = await f.request(session.path + '/send', { content: question });
  assert.equal(fallback.status, 200);
  assert.equal(fallback.json.revision, report.revision);
  assert.equal(fallback.json.messages.at(-2).segments[0].text, question);
  const answer = fallback.json.messages.at(-1);
  assert.deepEqual(answer.segments[0], { text: '暂未生成文字解读，可先核对下列相关证据。' });
  assert.ok(answer.segments.length >= 7 && answer.segments.length <= 13);
  for (let index = 1; index < answer.segments.length; index += 2) {
    assert.match(answer.segments[index].text, /：$/);
    assert.ok(answer.segments[index + 1].evidenceId);
  }
  assert.ok(answer.evidence[prefix + 'remaining-units']);
  assert.ok(answer.evidence[prefix + 'remaining-share']);
  assert.ok(answer.evidence[prefix + 'remaining-parents']);

  f.queue.push(() => { throw Object.assign(new Error('Turn failed'), { code: 'streamFailed' }); });
  const failed = await f.request(session.path + '/send', { content: question });
  assert.equal(failed.status, 503);
  const persisted = (await f.request(session.path)).json;
  assert.equal(persisted.messages.at(-1).segments[0].text, question);
  assert.equal(persisted.state, 'reported');
});

test('a missing market is the only question before choosing among snapshot nodes', async t => {
  const data = structuredClone(snapshot);
  data.category.demand.sources.push('fixture/category_demand_report-UK-11052671_999999999-days365.json');
  const f = fixture(t, { data });
  const session = await f.create('category');
  f.queue.push(() => ({ action: 'patch', patch: { object: '园艺水管' } }));
  const missing = (await f.request(session.path + '/send', { content: '想调研园艺水管' })).json;
  assert.equal(missing.question.kind, 'market');
  f.queue.push(() => ({ action: 'patch', patch: categoryPatch }));
  const multiple = (await f.request(session.path + '/send', { content: '英国站' })).json;
  assert.equal(multiple.question.kind, 'node');
  assert.equal(multiple.draft.node, null);
  assert.deepEqual(multiple.question.options.map(item => item.value), ['4224943031', '999999999']);
  const chosen = await f.edit({ path: session.path, ...multiple }, { node: categoryPatch.node });
  assert.equal(chosen.state, 'draft');
});

test('confirmation is revision-bound and concurrent calls start one run', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('category'), categoryPatch);
  const pending = Promise.withResolvers();
  f.queue.push(async input => { await pending.promise; return modelReport(input); });
  t.after(() => pending.resolve());
  const body = { revision: session.revision, useExistingOnly: true };
  const responses = await Promise.all([f.request(session.path + '/confirm', body), f.request(session.path + '/confirm', body)]);
  assert.deepEqual(responses.map(item => item.status).sort(), [200, 202]);
  assert.equal(responses[0].json.runId, responses[1].json.runId);
  assert.equal(f.turns.length, 1);
  assert.equal((await f.request(session.path + '/edit', { revision: session.revision, patch: { months: 12 } })).status, 409);
  pending.resolve();
  await f.wait(session, 'reported');
  const edited = await f.edit(session, { months: 12 });
  assert.equal(edited.confirmedRevision, null);
  assert.equal((await f.request(session.path + '/confirm', body)).json.error.code, 'staleRevision');
  const replay = await f.request(session.path + '/events?cursor=1');
  assert.match(replay.text, /event: delta\ndata: \{"text":"正在分析已有数据。"\}/);
  assert.match(replay.text, /event: state/);
  assert.match(replay.text, /event: end/);
  assert.match((await f.request(session.path + '/events?cursor=9999')).text, /event: reset/);
});

test('snapshot gaps require consent and entirely unsupported scopes cannot run', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('product'), { ...productPatch, depth: 'advanced' });
  assert.ok(session.gaps.length);
  assert.equal(session.estimate.total, 67);
  assert.equal(session.estimate.total - session.estimate.reusable, session.estimate.estimatedNewCalls);
  const denied = await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: false });
  assert.equal(denied.status, 422);
  assert.deepEqual(denied.json.error.gaps, session.gaps);
  assert.equal(f.turns.length, 0);
  for (const [entry, patch] of [['category', { ...categoryPatch, market: 'US' }],
    ['category', { ...categoryPatch, node: { id: '12345', path: 'Other' } }],
    ['product', { ...productPatch, object: '登山鞋' }]]) {
    const unknown = await f.edit(await f.create(entry), patch);
    assert.equal(unknown.state, 'blocked');
    assert.equal(unknown.estimate.reusable, 0);
    assert.equal((await f.request(unknown.path + '/confirm', {
      revision: unknown.revision, useExistingOnly: true,
    })).json.error.code, 'snapshotGap');
  }
  assert.equal(f.turns.length, 0);
  assert.equal((await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true })).status, 202);
  await f.wait(session, 'reported');
});

test('all rejected report pieces get one correction then computed tables, with a private audit', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('product'), productPatch);
  const invalid = (input, text) => {
    const output = modelReport(input);
    output.report.sections[0].intro = [{ text }];
    return output;
  };
  f.queue.push(input => invalid(input, '估算销量为 1234567 件'), input => invalid(input, '估算销量为十万件'));
  await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  const saved = await f.wait(session, 'reported');
  assert.equal(f.turns.length, 2);
  assert.ok(f.turns[1].input.correctionReasons.length);
  assert.deepEqual(saved.report.limitations, [{ text: '书面分析未能通过核验，已提供计算表。' },
    { text: '部分文字未通过数字核验，已略去。' }]);
  assert.ok(saved.report.sections.some(section => section.table.rows.length));
  assert.deepEqual(saved.messages, []);
  assert.equal(Object.hasOwn(saved, 'validation'), false);
  const record = JSON.parse(readFileSync(join(f.directory, 'product', 'session-' + session.id + '.json'), 'utf8'));
  assert.deepEqual(record.validation.map(item => item.attempt), [1, 2]);
  assert.ok(record.validation.every(item => item.operation === 'report' && item.reasons.length));
  assert.ok(record.validation[0].removed.some(item => item.text.includes('1234567') && item.reasons.length));
  assert.ok(record.validation[1].removed.some(item => item.text.includes('十万件') && item.reasons.length));
  assert.doesNotMatch(JSON.stringify(saved.report), /1234567|十万件/);
});

test('live-shaped product report keeps its cards and good sentences without exposing rejected text', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('product'), { ...productPatch, lengths: ['50 ft', '100 ft'] });
  const orphan = 'product.length.50-ft.brand.cr5';
  f.queue.push(input => ({ report: {
    title: '2026 的模型标题 987654', observedAt: input.observedAt, limitations: [], evidence: {},
    cards: [
      { name: '主规格对照', support: '已确认规格内有可比样本。', extra: '内部草稿字段' },
      { name: '价位对照', support: '可以比较同类产品的市场标价。', improvement: '先核对附件配置。' },
    ],
    sections: [{ id: 'notes', title: '比较结论', intro: [
      { text: '可以先比较代表规格。声称销量估算为765432件。' }, { evidenceId: orphan },
      { text: '建议对标 ASIN B012345678。仍可比较已确认规格。' }, { text: '因此，。' },
    ], table: null }],
  } }));
  await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  const ready = await f.wait(session, 'reported');
  assert.equal(f.turns.length, 1);
  assert.equal(ready.report.title, 'UK · 伸缩水管 · 指定产品调研');
  assert.equal(ready.report.cards.length, 2);
  assert.deepEqual(ready.report.cards[0].mainSpec, [{ text: '50 ft' }]);
  assert.deepEqual(ready.report.cards[0].backupSpec, [{ text: '100 ft' }]);
  assert.equal(ready.report.cards[0].priceEvidenceId, 'product.length.50-ft.price.median');
  assert.deepEqual(ready.report.sections[0].intro, [{ text: '可以先比较代表规格。' }, { text: '仍可比较已确认规格。' }]);
  assert.deepEqual(ready.report.limitations, [{ text: '部分文字未通过数字核验，已略去。' }]);
  assert.equal(ready.report.evidence[orphan], undefined);
  const response = await f.request(session.path);
  assert.doesNotMatch(response.text, /987654|765432|B012345678|内部草稿字段|依附的文字已略去/);
  const record = JSON.parse(readFileSync(join(f.directory, 'product', 'session-' + session.id + '.json'), 'utf8'));
  assert.equal(record.validation.length, 1);
  assert.ok(record.validation[0].removed.some(item => item.text === orphan));
  assert.ok(record.validation[0].removed.some(item => item.text.includes('765432')));
  assert.ok(record.validation[0].removed.some(item => item.text.includes('B012345678')));
});

test('confirmed product specifications constrain evidence and disclose uncovered lengths', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('product'), {
    ...productPatch, lengths: ['50 ft', '999 ft'], supplementScope: 'none', depth: 'advanced',
  });
  assert.equal(session.estimate.total, 61);
  const gap = session.gaps.find(item => item.evidenceSet === 'lengths');
  assert.deepEqual([gap.requested, gap.available], [2, 1]);
  assert.equal(session.gaps.find(item => item.evidenceSet === 'currentRanks').available, 100);
  assert.equal(session.gaps.find(item => item.evidenceSet === 'historicalRanks').available, 1);
  await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  const report = await f.wait(session, 'reported');
  const { evidence, reviewColumns } = f.turns[0].input;
  assert.ok(evidence['product.length.50-ft.price.median']);
  assert.ok(!evidence['product.length.100-ft.price.median']);
  assert.deepEqual(Object.keys(evidence).filter(id => id.endsWith('.benchmarks')), ['product.length.50-ft.benchmarks']);
  const reviews = evidence['product.reviews.low-star.rows'];
  assert.equal(reviews.length, session.gaps.find(item => item.evidenceSet === 'reviews').available);
  assert.ok(reviews.every(row => [null, '50 ft'].includes(row[reviewColumns.indexOf('length')])));
  const selected = snapshot.product.variants.rows.filter(row => row.length === 50 && row.lengthUnit === 'ft');
  const knownAsins = new Set([...selected.map(row => row.childAsin), ...snapshot.product.families.rows
    .filter(row => row.repLength === 50 && row.repLengthUnit === 'ft').map(row => row.repAsin)]);
  assert.equal(session.gaps.find(item => item.evidenceSet === 'details').available,
    snapshot.product.details.rows.filter(row => knownAsins.has(row.asin)).length);
  assert.equal(session.gaps.find(item => item.evidenceSet === 'variants').available,
    selected.filter(row => row.childAsin && (row.purchaseSignalUnits != null || row.signalObservedOn != null)).length);
  assert.equal(report.report.evidence['product.sample.representative-units'].denominator, 10);
});

test('UK basic product coverage reuses fetched pages while keeping matching evidence filtered', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('product'), {
    ...productPatch, depth: 'basic', lengths: ['50 ft', '100 ft'],
  });
  assert.deepEqual(session.estimate, { total: 12, reusable: 10, estimatedNewCalls: 2, authorizedCap: 0 });
  assert.deepEqual(session.gaps.map(({ evidenceSet, available, requested }) => [evidenceSet, available, requested]),
    [['supplement', 0, 2]]);
  const sampleId = 'product.cleanup.current-rows';
  f.queue.push(input => modelReport(input, [{ evidenceId: sampleId }]));
  await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  const report = await f.wait(session, 'reported');
  assert.equal(report.report.evidence[sampleId].value, 43);

  const narrow = await f.edit({ path: session.path, ...report }, { lengths: ['25 ft'] });
  const reviewGap = narrow.gaps.find(item => item.evidenceSet === 'reviews');
  assert.equal(reviewGap.requested, 40);
  assert.ok(reviewGap.available < reviewGap.requested);
  assert.ok(!narrow.gaps.some(item => item.evidenceSet === 'currentRanks'));

  const empty = await f.edit(narrow, { lengths: ['999 ft'] });
  assert.equal(empty.state, 'blocked');
});

test('product card benchmarks follow the confirmed size even when reviews were sampled through another ASIN', async t => {
  const f = fixture(t);
  const child = 'B0H66RVPT2';
  const sampled = 'B0HBPNMJTF';
  const benchmarkReport = (input, benchmark, support) => {
    const result = modelReport(input);
    result.report.cards = [{
      name: [{ text: '可比商品' }], mainSpec: [{ text: '已确认规格' }], backupSpec: [],
      priceEvidenceId: null, benchmarkAsins: [benchmark], improvement: [],
      support: [{ text: support }], counter: [], validation: [],
    }];
    return result;
  };
  const session = await f.edit(await f.create('product'), { ...productPatch, lengths: ['25 ft'] });
  f.queue.push(input => benchmarkReport(input, sampled, '建议对标 ASIN ' + sampled + '。'),
    input => benchmarkReport(input, child, '评论采样自 ASIN ' + sampled + '。'));
  await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  const first = await f.wait(session, 'reported');
  assert.deepEqual(first.report.cards[0].benchmarkAsins, [child]);
  assert.ok(f.turns[1].input.correctionReasons.some(reason => reason.includes('benchmarkAsins')));
  const record = JSON.parse(readFileSync(join(f.directory, 'product', 'session-' + session.id + '.json'), 'utf8'));
  const rows = record.report.evidence['product.reviews.low-star.rows'].value;
  assert.equal(rows.find(row => row.childAsin === child).sampledAsin, sampled);

  const edited = await f.edit({ path: session.path, ...first }, { lengths: ['100 ft'] });
  f.queue.push(input => benchmarkReport(input, sampled, '建议对标 ASIN ' + sampled + '。'));
  await f.request(session.path + '/confirm', { revision: edited.revision, useExistingOnly: true });
  const second = await f.wait(session, 'reported');
  assert.deepEqual(second.report.cards[0].benchmarkAsins, [sampled]);
  assert.equal(f.turns.length, 3);
});

test('stop aborts the active model and ignores its late report', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('category'), categoryPatch);
  const deferred = Promise.withResolvers();
  f.queue.push(input => deferred.promise.then(() => modelReport(input)));
  t.after(() => deferred.resolve());
  const started = await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  const stopped = await f.request(session.path + '/stop', {});
  assert.equal(stopped.json.state, 'stopped');
  assert.equal(f.turns[0].options.signal.aborted, true);
  deferred.resolve();
  await setImmediate();
  const read = await f.request(session.path);
  assert.equal(read.json.state, 'stopped');
  assert.equal(read.json.report, null);
  const retry = await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  assert.equal(retry.status, 202);
  assert.notEqual(retry.json.runId, started.json.runId);
  await f.wait(session, 'reported');
});

test('restart exposes an interrupted run and entry routes isolate sessions', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('category'), categoryPatch);
  const deferred = Promise.withResolvers();
  f.queue.push(input => deferred.promise.then(() => modelReport(input)));
  t.after(() => deferred.resolve());
  const start = await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  await f.request(session.path + '/stop', {});
  deferred.resolve();
  await setImmediate();
  const file = join(f.directory, 'category', 'session-' + session.id + '.json');
  const persisted = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...persisted, state: 'running',
    run: { ...persisted.run, owner: 'process-before-restart', status: 'running' } }));
  f.restart();
  const reopened = await f.request(session.path);
  assert.equal(reopened.json.state, 'interrupted');
  assert.equal(reopened.json.runId, start.json.runId);
  assert.equal((await f.request(base('product') + '/' + session.id)).status, 404);
  assert.deepEqual((await f.request(base('product'))).json.sessions, []);
  const retry = await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  assert.equal(retry.status, 202);
  assert.notEqual(retry.json.runId, reopened.json.runId);
  await f.wait(session, 'reported');
});

test('research reconnects during a run and resets from the saved cursor after eviction or restart', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t);
  const session = await f.edit(await f.create('category'), categoryPatch);
  const pending = Promise.withResolvers();
  t.after(() => pending.resolve());
  f.queue.push(input => pending.promise.then(() => modelReport(input)));
  const start = await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  assert.equal(start.status, 202);
  assert.equal(start.json.activePhase, 'model');

  const path = session.path + '/events';
  const frames = response => Array.from(response.text.matchAll(/^id: (\d+)\nevent: (\w+)\ndata: (.+)$/gm),
    ([, id, event, payload]) => ({ id: Number(id), event, payload: JSON.parse(payload) }));
  const first = await f.request(path);
  const cursor = start.json.cursor;
  assert.deepEqual(frames(first).map(({ id, event }) => [id, event]), [[cursor, 'reset']]);
  first.destroyed = true;
  first.emit('close');

  t.mock.timers.tick(5 * 60 * 1000);
  const live = await f.request(path + '?cursor=999999', undefined, { 'last-event-id': String(cursor - 1) });
  t.after(() => { if (!live.writableEnded) live.end(); });
  assert.deepEqual(frames(live).map(({ id, event }) => [id, event]), [[cursor, 'delta']]);
  pending.resolve();
  const reported = await f.wait(session, 'reported');
  const terminal = await f.request(path + '?cursor=' + cursor);
  assert.deepEqual(frames(terminal).map(({ id, event }) => [id, event]), [
    [cursor + 1, 'state'], [cursor + 2, 'state'], [cursor + 3, 'state'], [cursor + 4, 'state'], [cursor + 5, 'end'],
  ]);
  assert.deepEqual(reported.steps.map(({ id, state }) => [id, state]), [['model', 'done'], ['evidence', 'done']]);
  assert.equal(reported.activePhase, null);
  assert.deepEqual(frames(live).slice(1), frames(terminal));
  assert.ok(live.writableEnded);

  t.mock.timers.tick(5 * 60 * 1000);
  const reset = [{ id: reported.cursor, event: 'reset', payload: reported }];
  assert.deepEqual(frames(await f.request(path + '?cursor=' + reported.cursor)), reset);
  f.restart();
  assert.deepEqual(frames(await f.request(path + '?cursor=' + reported.cursor)), reset);

  const evidenceId = Object.keys(reported.report.evidence)[0];
  f.queue.push(() => ({ action: 'followup', segments: [{ evidenceId }] }));
  const followup = await f.request(session.path + '/send', { content: '样本规模如何？' });
  assert.equal(followup.status, 200);
  const after = frames(await f.request(path + '?cursor=' + reported.cursor));
  assert.deepEqual(after.map(({ id, event }) => [id, event]), [
    [reported.cursor + 1, 'delta'], [reported.cursor + 2, 'state'], [reported.cursor + 3, 'end'],
  ]);
  assert.deepEqual(after.at(-1).payload, followup.json);
});

test('research uses shared auth, origin checks, and optional configuration', async t => {
  const f = fixture(t);
  const path = base('category');
  assert.equal((await f.request(path, undefined, { cookie: '' })).json.error.code, 'loginRequired');
  assert.equal((await f.request(path, {}, { origin: 'https://other.example' })).json.error.code, 'originRejected');
  assert.equal((await f.request(path, {}, { 'sec-fetch-site': 'cross-site' })).json.error.code, 'originRejected');
  assert.equal((await f.request(path, {}, { 'content-length': '18000' })).status, 413);
  assert.equal((await f.request(path, { extra: 'unexpected' })).json.error.code, 'invalidRequest');
  assert.equal(f.turns.length, 0);
  const disabled = fixture(t, { enabled: false });
  assert.equal((await disabled.request(path)).json.error.code, 'researchUnavailable');
  assert.equal((await disabled.request('/models')).status, 200);
});

test('probes and research share the two-turn pool', async t => {
  const f = fixture(t);
  const first = await f.edit(await f.create('category'), categoryPatch);
  const second = await f.edit(await f.create('product'), productPatch);
  const pending = Promise.withResolvers();
  f.queue.push(input => pending.promise.then(() => modelReport(input)),
    input => pending.promise.then(() => modelReport(input)));
  t.after(() => pending.resolve());
  for (const session of [first, second]) {
    assert.equal((await f.request(session.path + '/confirm', {
      revision: session.revision, useExistingOnly: true,
    })).status, 202);
  }
  const busy = await f.request('/probe', {
    channel: 'relay', model: 'ready', kind: 'stream',
  });
  assert.equal(busy.status, 429);
  assert.equal(busy.json.code, 'turnLimit');
  assert.equal(f.turns.length, 2);
  pending.resolve();
  await Promise.all([f.wait(first, 'reported'), f.wait(second, 'reported')]);
});

test('UK tier coverage uses deduplicated details and dated null variant observations', async t => {
  const f = fixture(t);
  const tiers = [
    ['category', 'basic', 25, 25, null],
    ['category', 'standard', 62, 56, [400, 305]],
    ['category', 'advanced', 120, 56, [800, 305]],
    ['product', 'basic', 12, 10, null],
    ['product', 'standard', 30, 17, [200, 148]],
    ['product', 'advanced', 67, 19, [400, 148]],
  ];
  for (const [entry, depth, total, reusable, variants] of tiers) {
    const draft = await f.edit(await f.create(entry), { ...(entry === 'category' ? categoryPatch : productPatch), depth });
    assert.deepEqual(draft.estimate, { total, reusable, estimatedNewCalls: total - reusable, authorizedCap: 0 },
      entry + ' ' + depth);
    const gap = draft.gaps.find(item => item.evidenceSet === 'variants');
    assert.deepEqual(gap ? [gap.requested, gap.available] : null, variants);
    if (gap) assert.match(gap.reason, /无法区分其余子体未查询/);
    if (entry === 'category') assert.ok(!draft.gaps.some(item => item.evidenceSet === 'details'));
    if (entry === 'category' && depth === 'basic') {
      assert.deepEqual(draft.gaps, []);
      assert.equal((await f.request(draft.path + '/confirm', { revision: draft.revision, useExistingOnly: false })).status, 202);
      await f.wait(draft, 'reported');
    }
  }
});

test('send accepts fenced JSON, corrects once, and asks for rephrasing without editing the draft', async t => {
  const f = fixture(t);
  const session = await f.create('category');
  f.queue.push(() => fenced({ action: 'patch', patch: categoryPatch }));
  const first = await f.request(session.path + '/send', { content: '调研英国的园艺水管' });
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.draft.node, categoryPatch.node);
  assert.equal(f.turns.length, 1);
  f.queue.push(() => '前言\n' + fenced({ action: 'patch', patch: { depth: 'standard' } }),
    () => fenced({ action: 'patch', patch: { depth: 'standard' } }));
  const repaired = await f.request(session.path + '/send', { content: '改为标准版' });
  assert.equal(repaired.status, 200);
  assert.equal(repaired.json.draft.depth, 'standard');
  assert.equal(repaired.json.revision, first.json.revision + 1);
  assert.ok(f.turns[2].input.correctionReasons.length);
  f.queue.push(() => '{} {}', () => ({ action: 'patch', patch: { estimatedNewCalls: 1 } }));
  const before = repaired.json;
  const fallback = await f.request(session.path + '/send', { content: '继续修改' });
  assert.equal(fallback.status, 200);
  assert.deepEqual(fallback.json.draft, before.draft);
  assert.equal(fallback.json.revision, before.revision);
  assert.equal(fallback.json.state, before.state);
  assert.match(fallback.json.messages.at(-1).segments[0].text, /请换一种说法/);
  assert.ok(!fallback.text.includes('回复必须是单个 JSON 值'));
  const stored = JSON.parse(readFileSync(join(f.directory, 'category', 'session-' + session.id + '.json'), 'utf8'));
  assert.deepEqual(stored.validation.map(item => [item.operation, item.attempt]), [['send', 1], ['send', 1], ['send', 2]]);
  assert.equal((await f.request(session.path + '/send', { content: '' })).status, 400);
  assert.equal(f.turns.length, 5);
});

test('successful fenced report correction stores diagnostics without adding a user-facing message', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('product'), productPatch);
  f.queue.push(() => '这里是报告：{}', input => fenced(modelReport(input)));
  await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  const saved = await f.wait(session, 'reported');
  assert.equal(saved.report.title, 'UK · 伸缩水管 · 指定产品调研');
  assert.equal(saved.messages.length, 0);
  assert.equal(saved.report.limitations.length, 0);
  const record = JSON.parse(readFileSync(join(f.directory, 'product', 'session-' + session.id + '.json'), 'utf8'));
  assert.deepEqual(record.validation.map(item => [item.operation, item.attempt]), [['report', 1], ['report', 2]]);
  assert.ok(record.validation[0].removed.some(item => item.text === '这里是报告：{}'));
  assert.deepEqual(record.validation[1].removed, []);
});

test('one model selection is persisted and reused across confirmation and correction', async t => {
  const first = { channel: 'relay', model: 'ready', thinking: 'low' };
  const next = { ...first, thinking: 'medium' };
  let settings = first;
  const resolutions = [];
  const f = fixture(t, { resolveRun(entry, override) {
    resolutions.push({ entry, override });
    return settings;
  } });
  const session = await f.edit(await f.create('product'), productPatch);
  const path = join(f.directory, 'product', 'session-' + session.id + '.json');
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  t.after(() => release.resolve());
  f.queue.push(async () => {
    entered.resolve();
    await release.promise;
    return '这里是报告：{}';
  }, input => fenced(modelReport(input)));
  const run = { thinking: 'low' };
  const request = { revision: session.revision, useExistingOnly: true, run };
  const confirmed = await f.request(session.path + '/confirm', request);
  assert.equal(confirmed.status, 202);
  await entered.promise;
  assert.deepEqual(confirmed.json.run, first);
  const starting = JSON.parse(readFileSync(path, 'utf8'));
  assert.deepEqual(starting.runSettings, first);
  assert.equal(starting.run.status, 'running');
  assert.equal(starting.reportGeneratedAt, undefined);
  settings = next;
  const duplicate = await f.request(session.path + '/confirm', request);
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.json.runId, confirmed.json.runId);
  assert.equal(f.reservations, 1);
  release.resolve();
  await f.wait(session, 'reported');
  assert.deepEqual(resolutions, [{ entry: 'product', override: run }]);
  assert.equal(f.turns.length, 2);
  for (const turn of f.turns) assert.strictEqual(turn.options.selection, first);
  const generated = JSON.parse(readFileSync(path, 'utf8')).reportGeneratedAt;
  assert.match(generated, /^\d{4}-\d{2}-\d{2}T/);
  f.queue.push(() => {
    const state = JSON.parse(readFileSync(path, 'utf8'));
    assert.deepEqual(state.runSettings, next);
    assert.equal(state.messages.at(-1).role, 'user');
    return '{';
  }, () => ({ action: 'patch', patch: {} }));
  const followup = await f.request(session.path + '/send', { content: '再看一次', run: { thinking: 'medium' } });
  assert.equal(followup.status, 200);
  assert.deepEqual(followup.json.run, next);
  assert.equal(f.turns.length, 4);
  for (const turn of f.turns.slice(2)) assert.strictEqual(turn.options.selection, next);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).reportGeneratedAt, generated);
});

test('unavailable model and malformed override leave the session and slots untouched', async t => {
  const f = fixture(t, { resolveRun(_entry, override) {
    const error = override === null ? { status: 400, code: 'invalidRequest' } : { status: 422, code: 'modelUnavailable' };
    throw Object.assign(new Error(error.code), error);
  } });
  const session = await f.edit(await f.create('product'), productPatch);
  const path = join(f.directory, 'product', 'session-' + session.id + '.json');
  const before = readFileSync(path, 'utf8');
  for (const [action, body] of [
    ['confirm', { revision: session.revision, useExistingOnly: true }],
    ['send', { content: '调研产品' }],
  ]) {
    const absent = await f.request(session.path + '/' + action, body);
    assert.equal(absent.status, 422);
    assert.equal(absent.json.error.code, 'modelUnavailable');
    const malformed = await f.request(session.path + '/' + action, { ...body, run: null });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.json.error.code, 'invalidRequest');
  }
  assert.equal(f.reservations, 0);
  assert.equal(f.turns.length, 0);
  assert.equal(readFileSync(path, 'utf8'), before);
});

test('exports read stored reports in both formats and retain outdated scope', async t => {
  const f = fixture(t, { resolveRun: () => ({ channel: 'relay', model: 'ready', thinking: null }) });
  const session = await f.edit(await f.create('product'), productPatch);
  assert.equal((await f.request(base('product') + '/missing/export/md')).status, 404);
  const absent = await f.request(session.path + '/export/html');
  assert.equal(absent.status, 409);
  assert.equal(absent.json.error.code, 'reportNotReady');
  assert.equal((await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true })).status, 202);
  const reported = await f.wait(session, 'reported');
  const md = await f.request(session.path + '/export/md');
  assert.equal(md.status, 200);
  assert.match(md.headers['Content-Type'], /^text\/markdown/);
  assert.match(md.headers['Content-Disposition'], /^attachment;.*filename\*=UTF-8''/);
  assert.equal(md.headers['X-Content-Type-Options'], 'nosniff');
  assert.match(md.text, /调研对象：伸缩水管/);
  assert.doesNotMatch(md.text, /报告生成后又改过条件/);
  const path = join(f.directory, 'product', 'session-' + session.id + '.json');
  const old = JSON.parse(readFileSync(path, 'utf8'));
  delete old.runSettings;
  delete old.reportGeneratedAt;
  writeFileSync(path, JSON.stringify(old));
  assert.equal((await f.request(session.path)).json.run, null);
  const changed = await f.edit({ path: session.path, ...reported }, { object: '新调研对象' });
  assert.equal(changed.report, null);
  const html = await f.request(session.path + '/export/html');
  assert.equal(html.status, 200);
  assert.match(html.headers['Content-Type'], /^text\/html/);
  assert.match(html.headers['Content-Security-Policy'], /^sandbox;/);
  assert.match(html.text, /报告生成后又改过条件，本报告对应修改前的条件。/);
  assert.match(html.text, /报告生成时间[\s\S]*?未知/);
  assert.match(html.text, /调研对象：伸缩水管/);
  assert.doesNotMatch(html.text, /新调研对象/);
});

test('stop aborts a pending send and keeps the previous draft and revision', async t => {
  const f = fixture(t);
  const before = await f.edit(await f.create('category'), categoryPatch);
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  f.queue.push((_input, options) => {
    started.resolve(options.signal);
    return pending.promise;
  });
  t.after(() => pending.resolve({ action: 'patch', patch: { depth: 'advanced' } }));
  const send = f.request(before.path + '/send', { content: '改为加强版' });
  const signal = await started.promise;
  const stopped = await f.request(before.path + '/stop', {});
  assert.equal(stopped.status, 200);
  assert.equal(signal.aborted, true);
  pending.resolve({ action: 'patch', patch: { depth: 'advanced' } });
  const response = await send;
  assert.equal(response.status, 200);
  assert.deepEqual(response.json.draft, before.draft);
  assert.equal(response.json.revision, before.revision);
});

test('a failed report can be retried on the same revision', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('category'), categoryPatch);
  const body = { revision: session.revision, useExistingOnly: false };
  f.queue.push(() => { throw Object.assign(new Error('Turn failed'), { code: 'streamFailed' }); });
  const first = await f.request(session.path + '/confirm', body);
  const failed = await f.wait(session, 'failed');
  assert.equal(failed.error.message, '模型服务调用失败，请重试。');
  assert.equal(f.turns.length, 1);
  const retry = await f.request(session.path + '/confirm', body);
  assert.equal(retry.status, 202);
  assert.notEqual(retry.json.runId, first.json.runId);
  const reported = await f.wait(session, 'reported');
  assert.equal(reported.confirmedRevision, session.revision);
  assert.equal((await f.request(session.path + '/confirm', body)).json.runId, retry.json.runId);
});

test('output limits and incomplete report turns use one shorter correction before falling back', async t => {
  const f = fixture(t);
  const failTurn = code => () => { throw Object.assign(new Error('Turn failed'), { code }); };
  for (const [first, second] of [['outputLimit', null], ['incomplete', null], ['outputLimit', 'outputLimit']]) {
    const session = await f.edit(await f.create('category'), categoryPatch);
    const start = f.turns.length;
    f.queue.push(failTurn(first), second ? failTurn(second) : input => modelReport(input));
    await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: false });
    const result = await f.wait(session, 'reported');
    assert.equal(f.turns.length, start + 2);
    assert.ok(f.turns[start + 1].input.correctionReasons.length);
    assert.match(f.turns[start + 1].options.systemPrompt, /请缩短报告/);
    assert.equal(result.error, null);
    assert.ok(result.report.sections.some(section => section.table?.rows.length));
    if (second) assert.match(result.report.limitations[0].text, /已提供计算表/);
    else assert.equal(result.report.title, 'UK · Garden Hoses（园艺水管） · 类目调研');
  }
});

test('matched category requests use the node label and internal product names are rejected', async t => {
  const f = fixture(t);
  const category = await f.create('category');
  f.queue.push(() => ({ action: 'patch', patch: { ...categoryPatch, object: 'category' } }));
  const question = '帮我看看英国站 Garden Hoses，哪类产品在增长？';
  const parsed = (await f.request(category.path + '/send', { content: question })).json;
  assert.equal(parsed.draft.object, 'Garden Hoses（园艺水管）');
  await f.request(category.path + '/confirm', { revision: parsed.revision, useExistingOnly: false });
  await f.wait(category, 'reported');
  assert.equal(f.turns.at(-1).input.draft.object, 'Garden Hoses（园艺水管）');
  assert.equal(f.turns.at(-1).input.content, question);

  const product = await f.create('product');
  f.queue.push(() => ({ action: 'patch', patch: { ...productPatch, object: 'product' } }),
    () => ({ action: 'patch', patch: productPatch }));
  const corrected = (await f.request(product.path + '/send', { content: '想看看英国站伸缩水管' })).json;
  assert.equal(corrected.draft.object, '伸缩水管');
  assert.ok(f.turns.at(-1).input.correctionReasons.length);
  const invalid = await f.request(product.path + '/edit', { revision: corrected.revision, patch: { object: 'Research' } });
  assert.equal(invalid.status, 400);
});

test('exclusion synonyms remove standalone products and leave included attachments', async t => {
  const data = structuredClone(snapshot);
  const candidates = data.product.families.rows.slice(0, 3).map(family => data.product.rankedRows.rows
    .find(row => row.period === 'near30' && row.asin === family.repAsin));
  candidates[0].title = 'Expandable Garden Hose with 10 Function Spray Gun';
  candidates[1].title = 'Garden Hose Spray Gun, replacement nozzle for garden hose';
  candidates[2].title = 'Wall Mounted Hose Reel';
  const f = fixture(t, { data });
  const session = await f.edit(await f.create('product'), {
    ...productPatch, exclusions: ['卷盘', '单独配件', '喷头 喷枪', '保修条款不全'],
  });
  const gap = session.gaps.find(item => item.evidenceSet === 'exclusions');
  assert.deepEqual([gap.requested, gap.available], [4, 3]);
  assert.match(gap.reason, /保修条款不全/);
  await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  const reported = await f.wait(session, 'reported');
  assert.equal(reported.report.evidence['product.sample.representative-units'].denominator, 45);
});

test('unitless model lengths stay strings and ask for confirmation before filtering', async t => {
  const f = fixture(t);
  const session = await f.create('product');
  f.queue.push(() => ({ action: 'patch', patch: { ...productPatch, lengths: [50] } }));
  const unresolved = (await f.request(session.path + '/send', { content: '英国站伸缩水管，研究50长的' })).json;
  assert.deepEqual(unresolved.draft.lengths, ['50']);
  assert.equal(unresolved.state, 'clarifying');
  assert.equal(unresolved.question.kind, 'object');
  assert.match(unresolved.question.text, /长度及其单位/);
  assert.equal((await f.request(session.path + '/edit', { revision: unresolved.revision, patch: { lengths: [50] } })).status, 400);
  const resolved = await f.edit({ path: session.path, ...unresolved }, { lengths: ['50英尺'] });
  assert.deepEqual(resolved.draft.lengths, ['50 ft']);
  assert.equal(resolved.state, 'draft');
});

test('follow-up evidence survives edits and a new report with the same evidence id', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('product'), { ...productPatch, lengths: ['50 ft'] });
  await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  const first = await f.wait(session, 'reported');
  const evidenceId = 'product.sample.representative-units';
  f.queue.push(() => ({ action: 'followup', segments: [{ evidenceId }] }));
  const followed = (await f.request(session.path + '/send', { content: '前面这一组的销量是多少？' })).json;
  const oldMessage = followed.messages.at(-1);
  const frozen = first.report.evidence[evidenceId];
  assert.deepEqual(oldMessage.evidence[evidenceId], frozen);
  assert.ok(oldMessage.evidence[evidenceId].sourceCount > 0);
  assert.equal(Object.hasOwn(oldMessage.evidence[evidenceId], 'sourceRefs'), false);
  const edited = await f.edit({ path: session.path, ...followed }, { lengths: ['100 ft'] });
  assert.equal(edited.report, null);
  assert.deepEqual(edited.messages.find(message => message.id === oldMessage.id), oldMessage);
  await f.request(session.path + '/confirm', { revision: edited.revision, useExistingOnly: true });
  const latest = await f.wait(session, 'reported');
  assert.notEqual(latest.report.evidence[evidenceId].value, frozen.value);
  assert.deepEqual(latest.messages.find(message => message.id === oldMessage.id), oldMessage);
});

test('short category scopes expose unavailable full seasons and latest twelve months', async t => {
  const f = fixture(t);
  const session = await f.edit(await f.create('category'), { ...categoryPatch, months: 2 });
  f.queue.push(input => {
    const output = modelReport(input);
    output.report.sections[0].intro = [{ text: '先看可比月份。' }, { evidenceId: 'category.market.month.2026-11.units' }];
    output.report.limitations = [{ evidenceId: 'category.market.latest-12.units' },
      { evidenceId: 'category.market.apr-jul.2026.units' }];
    return output;
  });
  await f.request(session.path + '/confirm', { revision: session.revision, useExistingOnly: true });
  const ready = await f.wait(session, 'reported');
  const { evidence } = ready.report;
  assert.equal(evidence['category.market.latest-12.units'].value, null);
  assert.match(evidence['category.market.latest-12.units'].reason, /2025-12/);
  assert.equal(evidence['category.market.apr-jul.2026.units'].value, null);
  assert.match(evidence['category.market.apr-jul.2026.units'].reason, /2026-04、2026-05、2026-06、2026-07/);
});
