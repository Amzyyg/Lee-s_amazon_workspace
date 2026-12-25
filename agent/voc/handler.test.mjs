import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createVocHandler } from './handler.mjs';
import { createAgentRuntime } from '../runtime.mjs';

const request = { input: 'CASE', market: 'UK' };
const scope = {
  asin: 'B000000001', sku: 'CASE', title: '工具箱', market: 'UK', otherMarkets: ['DE'],
  from: '2025-12-24', to: '2026-12-23', asOf: '2026-12-24',
};
const tags = [
  { id: 'p', kind: 'part', name: '手柄' }, { id: 'i', kind: 'issue', name: '断裂' },
  { id: 't', kind: 'theme', name: '部件断裂' },
].map(tag => ({ ...tag, definition: tag.name, synonyms: [], status: 'active' }));
const mention = {
  polarity: 'negative', partId: 'p', issueId: 'i', themeId: 't', praiseId: null,
  severity: 'severe', quote: 'broken grip', needsReview: false,
};
const storedAnalysis = {
  translationZh: '译文仅供测试', sentiment: 'negative', stage: 'firstUse', scenes: [], reasonMismatch: null, mentions: [mention],
};
const advice = { owner: '品质', action: '检查手柄', recheck: '复查承重' };
const base = '/api/agent/v2/voc/sessions';

function fixture(t, count) {
  const directory = mkdtempSync(join(tmpdir(), 'voc-sessions-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const items = Array.from({ length: count }, (_, n) => ({
    itemRef: { source: 'review', sourceKey: 'key-' + n, textHash: 'hash-' + n },
    market: 'DE', date: scope.to, star: 1, reasonCode: null, productTitle: scope.title,
    text: 'masked text ' + n + ' broken grip', status: 'new', analysis: null,
  }));
  const f = { directory, items, calls: [], inputs: [], resolves: [], selections: [], reservations: 0, releases: 0 };
  f.selection = { channel: 'fixture-channel', model: 'fixture', thinking: 'low' };
  f.resolve = () => f.selection;
  const handlers = {
    preview({ input }) {
      if (input === 'many') return {
        scope: null, variants: [scope, { ...scope, sku: 'OTHER' }], coverage: null, textStatus: null,
      };
      const fresh = items.filter(item => item.status === 'new').length;
      return { variants: [], scope, coverage: { markets: [] }, textStatus: { new: fresh, complete: count - fresh } };
    },
    texts({ cursor = 0 }) {
      return { items: items.slice(cursor, cursor + 5), nextCursor: cursor + 5 < count ? cursor + 5 : null };
    },
    tags() { return { tags }; },
    analyses(body) {
      for (const { itemRef, analysis } of body.items) {
        const item = items.find(row => row.itemRef.sourceKey === itemRef.sourceKey);
        item.status = 'complete';
        item.analysis = { ...analysis, mentions: [mention, { ...mention, needsReview: true, quote: 'unchecked' }] };
      }
      return { stored: body.items.map(row => row.itemRef), alreadyComplete: [] };
    },
    report() {
      const pairs = [{ partId: 'p', issueId: 'i', textCount: count }];
      const completed = items.filter(item => item.analysis);
      const fixFirst = completed.length ? [{
        themeId: 't', pairs, reviewCount: completed.length, commentCount: 0, maxSeverity: 'severe',
        byMarket: [{ market: 'DE', reviewCount: completed.length, commentCount: 0 }],
        itemRefs: completed.map(item => item.itemRef),
      }] : [];
      const block = {
        textCount: count, percentAllowed: false, partReputation: [], praise: [], scenes: [],
        returns: { byMarket: [], mismatches: [] }, timing: { stages: [], months: [] }, hiddenInGoodReviews: [],
      };
      return {
        scope, items, tags, coverage: { markets: [], europe: null }, amazonHealth: null,
        selected: { ...block, textCount: 0, fixFirst: [] }, europe: { ...block, fixFirst },
      };
    },
  };
  f.handlers = handlers;
  f.advise = themes => JSON.stringify({ results: themes.map(({ ref }) => ({ ref, ...advice })) });
  f.label = ({ items }) => JSON.stringify({
    results: items.map(({ ref }) => ({
      ref, analysis: {
        translationZh: '译文仅供测试', sentiment: 'negative', stage: 'firstUse', scenes: [], reasonMismatch: null,
        mentions: [{
          polarity: 'negative', part: { id: 'p' }, issue: { id: 'i' }, theme: { id: 't' },
          praise: null, severity: 'severe', quote: mention.quote, needsReview: false,
        }],
      },
    })),
  });
  const dependencies = {
    directory,
    resolveRun(agentId, override) {
      f.resolves.push({ agentId, override });
      return f.resolve(agentId, override);
    },
    async api(path, body, options) {
      f.calls.push({ path, body, options });
      return handlers[path](body);
    },
    async complete({ prompt, selection, signal }) {
      const input = JSON.parse(prompt);
      f.inputs.push(input);
      f.selections.push(selection);
      if (input.themes) return f.advise(input.themes, signal);
      return f.label(input, signal);
    },
  };
  f.restart = () => { f.handle = createVocHandler(dependencies); };
  f.restart();
  f.request = async (path, body) => {
    const req = { url: base + path, method: body === undefined ? 'GET' : 'POST', headers: {} };
    const res = Object.assign(new EventEmitter(), {
      text: '', writableLength: 0, headers: {},
      setHeader(name, value) { this.headers[name] = value; },
      writeHead(status, headers) { this.status = status; this.headers = headers; },
      flushHeaders() { this.headersSent = true; },
      write(text) { this.text += text; },
      end(text = '') { this.write(text); this.writableEnded = true; this.emit('close'); },
    });
    await f.handle({
      req, res, body, cookie: 'fixture-cookie', redact: value => value,
      watch: f.watch ?? (() => () => { res.unwatched = true; }),
      enqueue: f.pool?.enqueue, verifyQueued: async () => 204,
      reserve: () => {
        const release = f.pool ? f.pool.reserve() : () => {};
        if (!release) return null;
        f.reservations++;
        return () => { f.releases++; release(); };
      },
    });
    res.status ??= res.statusCode;
    if (res.headers['Content-Type'].startsWith('application/json')) res.json = JSON.parse(res.text);
    return res;
  };
  f.create = async (body = request) => {
    const response = await f.request('', body);
    assert.equal(response.status, 201);
    f.path = '/' + response.json.id;
    return response.json;
  };
  f.confirm = (revision = 1) => f.request(f.path + '/confirm', { revision });
  f.wait = async state => {
    for (let i = 0; i < 50; i++) {
      const { json } = await f.request(f.path);
      if (json.state === state) return json;
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.fail('Expected state ' + state);
  };
  return f;
}

async function seedInterrupted(f) {
  const draft = await f.create();
  const file = join(f.directory, 'session-' + draft.id + '.json');
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...saved, state: 'interrupted', confirmedRevision: draft.revision }), 'utf8');
  f.items[0].status = 'complete';
  f.items[0].analysis = storedAnalysis;
  return draft;
}

test('multiple variants require editing, and an edit invalidates confirmation', async t => {
  const f = fixture(t, 1);
  const initial = await f.create({ ...request, input: 'many' });
  assert.equal(initial.state, 'clarifying');
  assert.equal(initial.variants.length, 2);
  assert.equal((await f.confirm()).status, 400);
  const draft = (await f.request(f.path + '/edit', { revision: 1, ...request })).json;
  assert.equal(draft.state, 'draft');
  assert.equal(draft.revision, 2);
  assert.equal(draft.run, null);
  await f.confirm(2);
  const report = await f.wait('reported');
  const edit = (await f.request(f.path + '/edit', { revision: 2, ...request, from: scope.from })).json;
  assert.equal(edit.confirmedRevision, null);
  assert.equal(edit.runId, null);
  assert.equal(edit.run, null);
  assert.equal(edit.report, null);
  assert.deepEqual(edit.advice, {});
  assert.ok(edit.cursor > report.cursor);
  assert.equal((await f.confirm(2)).json.error.code, 'staleRevision');
  assert.equal((await f.request('')).json.sessions[0].state, 'draft');
});

test('no text blocks confirmation', async t => {
  const f = fixture(t, 0);
  assert.equal((await f.create()).state, 'blocked');
  assert.equal((await f.confirm()).status, 422);
  assert.equal(f.inputs.length, 0);
});

test('repeat confirmation shares a run, advice uses reviewed European quotes, reads refresh the report', async t => {
  const f = fixture(t, 1);
  const pending = Promise.withResolvers();
  const label = f.label;
  f.label = async input => { await pending.promise; return label(input); };
  await f.create();
  const [first, repeated] = await Promise.all([f.confirm(), f.confirm()]);
  assert.equal(first.status, 202);
  assert.equal(repeated.status, 200);
  assert.equal(first.json.runId, repeated.json.runId);
  assert.equal(f.resolves.length, 1);
  const stream = await f.request(f.path + '/events?cursor=0');
  assert.match(stream.text, /event: reset/);
  pending.resolve();
  const session = await f.wait('reported');
  assert.match(stream.text, /event: state/);
  assert.match(stream.text, /event: end/);
  assert.ok(stream.writableEnded);
  const cursors = Array.from(stream.text.matchAll(/^id: (\d+)/gm), match => Number(match[1]));
  assert.ok(cursors.every((n, i) => !i || n > cursors[i - 1]));
  assert.equal(cursors.at(-1), session.cursor);
  assert.equal(f.releases, 1);
  assert.equal(f.inputs.length, 2);
  assert.deepEqual(f.inputs[1].themes, [{
    ref: 1, name: '部件断裂', pairs: [{ part: '手柄', issue: '断裂' }], quotes: ['broken grip'],
  }]);
  assert.deepEqual(session.advice, { t: advice });
  const confirmed = await f.confirm();
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.json.runId, session.runId);
  assert.deepEqual(confirmed.json.report, session.report);
  assert.equal(f.inputs.length, 2);
  const report = f.handlers.report;
  f.handlers.report = () => ({ ...report(), tags: [{ ...tags[0], name: '新名称' }] });
  f.restart();
  const refreshed = (await f.request(f.path)).json;
  assert.equal(refreshed.report.tags[0].name, '新名称');
  assert.deepEqual(refreshed.advice, session.advice);
  assert.equal(refreshed.cursor, session.cursor);
  assert.ok(f.calls.every(call => call.options.cookie === 'fixture-cookie'));
  const files = readdirSync(f.directory);
  assert.equal(files.length, 1);
  assert.doesNotMatch(readFileSync(join(f.directory, files[0]), 'utf8'),
    /masked text|broken grip|译文仅供测试|unchecked|sourceKey|fixture-cookie/);
});

test('advice failure keeps the report and reconfirmation retries advice without relabelling', async t => {
  const f = fixture(t, 1);
  const advise = f.advise;
  f.advise = () => { throw new Error('advice failure'); };
  await f.create();
  await f.confirm();
  const first = await f.wait('reported');
  assert.equal(first.report.items[0].status, 'complete');
  assert.deepEqual(first.advice, {});
  assert.deepEqual(first.error, { code: 'adviceFailed', message: '改进建议没有生成，可重新生成。' });
  f.advise = advise;
  const retry = await f.confirm();
  assert.equal(retry.status, 202);
  assert.notEqual(retry.json.runId, first.runId);
  const result = await f.wait('reported');
  assert.equal(result.error, null);
  assert.deepEqual(result.advice, { t: advice });
  assert.equal(f.inputs.filter(input => input.items).length, 1);
  assert.equal(f.inputs.filter(input => input.themes).length, 2);
  assert.equal(f.calls.filter(call => call.path === 'analyses').length, 1);
});

test('stop aborts the current batch, preserving stored work for a new confirmation', async t => {
  const f = fixture(t, 9);
  const waiting = Promise.withResolvers();
  const label = f.label;
  f.label = (input, signal) => {
    if (input.items.length === 8) return label(input);
    waiting.resolve(signal);
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  };
  await f.create();
  const run = await f.confirm();
  const signal = await waiting.promise;
  const stopped = (await f.request(f.path + '/stop', {})).json;
  assert.equal(stopped.state, 'stopped');
  assert.equal(stopped.progress.done, 8);
  assert.equal(stopped.activePhase, null);
  assert.deepEqual(stopped.steps.map(({ state }) => state), ['done', 'stopped', 'skipped', 'skipped']);
  assert.equal(stopped.canReportPartial, true);
  assert.ok(signal.aborted);

  const calls = f.calls.length;
  const inputs = f.inputs.length;
  const partial = await f.request(f.path + '/confirm', { revision: stopped.revision, useExistingOnly: true });
  assert.equal(partial.status, 202);
  assert.equal(partial.json.canReportPartial, false);
  assert.equal(partial.json.partial, null);
  assert.notEqual(partial.json.runId, run.json.runId);
  const reported = await f.wait('reported');
  assert.deepEqual(reported.partial, { analyzed: 8, remaining: 1, adviceAnalyzed: 8 });
  assert.deepEqual(reported.steps.map(({ id, state }) => [id, state]), [
    ['label', 'skipped'], ['report', 'done'], ['advice', 'done'],
  ]);
  assert.match(reported.steps[0].rule, /已保存的分析结果/);
  assert.deepEqual(f.inputs.slice(inputs).map(input => Boolean(input.themes)), [true]);
  assert.ok(f.calls.slice(calls).every(call => call.path === 'report'));
  assert.equal(f.reservations, f.releases);
  const notice = '部分报告：已分析 8 条，未分析 1 条，结论可能不全。';
  for (const [format, metrics] of [['md', '## 指标'], ['html', '<h2>指标</h2>']]) {
    const exported = await f.request(f.path + '/export/' + format);
    assert.ok(exported.text.includes(notice));
    assert.ok(exported.text.indexOf(notice) < exported.text.indexOf(metrics));
  }

  f.restart();
  assert.deepEqual((await f.request(f.path)).json.partial, { analyzed: 8, remaining: 1, adviceAnalyzed: 8 });
  f.label = label;
  const resumed = await f.confirm();
  assert.notEqual(resumed.json.runId, reported.runId);
  assert.equal(resumed.json.partial, null);
  const session = await f.wait('reported');
  assert.equal(session.partial, null);
  assert.deepEqual(session.progress, { total: 1, done: 1, failed: 0 });
  assert.deepEqual(f.calls.filter(call => call.path === 'analyses').map(call => call.body.items.length), [8, 1]);
  assert.doesNotMatch((await f.request(f.path + '/export/md')).text, /部分报告：/);
});

test('reload interrupts a running session and advances the cursor', async t => {
  const f = fixture(t, 1);
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  f.label = () => { started.resolve(); return pending.promise; };
  await f.create();
  const run = await f.confirm();
  await started.promise;
  f.restart();
  const restored = (await f.request(f.path)).json;
  assert.equal(restored.state, 'interrupted');
  assert.equal(restored.activePhase, null);
  assert.deepEqual(restored.steps.map(({ state }) => state), ['done', 'stopped', 'skipped', 'skipped']);
  assert.ok(restored.cursor > run.json.cursor);
  pending.reject(new Error('interrupted'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await f.request(f.path)).json.state, 'interrupted');
});

test('partial reports refuse unverifiable counts and revisions without a confirmed run', async t => {
  const f = fixture(t, 3);
  const draft = await seedInterrupted(f);
  const body = { revision: draft.revision, useExistingOnly: true };
  assert.equal((await f.request(f.path)).json.canReportPartial, true);
  const report = f.handlers.report;
  f.handlers.report = () => ({ ...report(), items: undefined });
  assert.equal((await f.request(f.path)).json.canReportPartial, false);
  const refusal = await f.request(f.path + '/confirm', body);
  assert.equal(refusal.status, 409);
  assert.equal(refusal.json.error.code, 'partialUnavailable');
  assert.equal(f.reservations, 0);
  assert.equal(f.inputs.length, 0);
  f.handlers.report = report;
  const changed = await f.request(f.path + '/edit', { ...request, revision: draft.revision });
  assert.equal(changed.json.canReportPartial, false);
  assert.equal((await f.request(f.path + '/confirm', { ...body, revision: changed.json.revision })).json.error.code,
    'partialUnavailable');
});

test('a queued partial report checks the actual stored counts when it starts', async t => {
  const f = fixture(t, 3);
  const draft = await seedInterrupted(f);
  f.pool = createAgentRuntime({}, {});
  const free = f.pool.reserve();
  const other = f.pool.reserve();
  const confirmed = await f.request(f.path + '/confirm', { revision: draft.revision, useExistingOnly: true });
  assert.equal(confirmed.status, 202);
  assert.equal(confirmed.json.state, 'queued');
  assert.equal(confirmed.json.queuePosition, 1);
  assert.equal(confirmed.json.partial, null);
  assert.deepEqual(f.pool.running, { active: 2, limit: 2, queued: 1 });
  assert.equal(f.inputs.length, 0);

  f.items[1].status = 'complete';
  f.items[1].analysis = storedAnalysis;
  free();
  const reported = await f.wait('reported');
  assert.deepEqual(reported.partial, { analyzed: 2, remaining: 1, adviceAnalyzed: 2 });
  assert.equal(reported.steps[0].total, 1);
  assert.equal(reported.queuePosition, null);
  assert.deepEqual(f.inputs.map(input => Boolean(input.themes)), [true]);
  assert.ok(f.calls.every(call => ['preview', 'report'].includes(call.path)));
  other();
  assert.deepEqual(f.pool.running, { active: 0, limit: 2, queued: 0 });
});

test('revocation aborts partial advice and releases its slot', async t => {
  const f = fixture(t, 2);
  const draft = await seedInterrupted(f);
  const started = Promise.withResolvers();
  let revoke;
  f.watch = cancel => { revoke = cancel; return () => {}; };
  f.advise = (_themes, signal) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    started.resolve();
  });
  const confirmation = await f.request(f.path + '/confirm', { revision: draft.revision, useExistingOnly: true });
  assert.equal(confirmation.status, 202);
  await started.promise;
  revoke('revoked');
  const failed = await f.wait('failed');
  assert.equal(failed.error.code, 'loginRequired');
  assert.equal(failed.partial, null);
  assert.equal(f.releases, 1);
  assert.equal(f.inputs.length, 1);
});

test('partial views, replay and exports count the refreshed rows while preserving the original advice basis', async t => {
  const f = fixture(t, 3);
  const draft = await seedInterrupted(f);
  await f.request(f.path + '/confirm', { revision: draft.revision, useExistingOnly: true });
  const reported = await f.wait('reported');
  for (const item of f.items.slice(1)) {
    item.status = 'complete';
    item.analysis = storedAnalysis;
  }
  const counts = { analyzed: 3, remaining: 0, adviceAnalyzed: 1 };
  const fresh = (await f.request(f.path)).json;
  assert.deepEqual(fresh.partial, counts);
  assert.equal(fresh.report.items.filter(item => item.analysis).length, 3);
  const replay = await f.request(f.path + '/events?cursor=' + (reported.cursor - 1));
  const end = JSON.parse(/^data: (.+)$/m.exec(replay.text)[1]);
  assert.deepEqual(end.partial, counts);
  assert.equal(end.report.items.filter(item => item.analysis).length, 3);
  for (const format of ['md', 'html']) {
    const { text } = await f.request(f.path + '/export/' + format);
    assert.match(text, /部分报告：已分析 3 条，未分析 0 条，结论可能不全。/);
    assert.match(text, /改进建议基于生成时的 1 条，尚未更新。/);
  }
  const file = join(f.directory, 'session-' + draft.id + '.json');
  const stored = JSON.parse(readFileSync(file, 'utf8'));
  stored.partial = { analyzed: 1, remaining: 2 };
  writeFileSync(file, JSON.stringify(stored), 'utf8');
  f.restart();
  const reset = await f.request(f.path + '/events');
  assert.deepEqual(JSON.parse(/^data: (.+)$/m.exec(reset.text)[1]).partial, counts);
});

test('VOC replay hydrates the report and idle-cap eviction leaves another stream active', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t, 1);
  await f.create();
  const finishedPath = f.path + '/events';
  assert.equal((await f.confirm()).status, 202);
  const finished = await f.wait('reported');

  const frames = response => Array.from(response.text.matchAll(/^id: (\d+)\nevent: (\w+)\ndata: (.+)$/gm),
    ([, id, event, payload]) => ({ id: Number(id), event, payload: JSON.parse(payload) }));
  const report = f.handlers.report;
  f.handlers.report = () => ({ ...report(), tags: tags.map(tag => ({ ...tag, name: tag.name + '（更新）' })) });
  const recent = frames(await f.request(finishedPath + '?cursor=' + (finished.cursor - 1)));
  assert.deepEqual(recent, [{
    id: finished.cursor, event: 'end', payload: { ...finished, report: f.handlers.report() },
  }]);

  const pending = Promise.withResolvers();
  t.after(() => pending.resolve());
  const texts = f.handlers.texts;
  f.handlers.texts = async body => { await pending.promise; return texts(body); };
  await f.create();
  const running = (await f.confirm()).json;
  const activePath = f.path + '/events';
  const live = await f.request(activePath);
  t.after(() => { if (!live.writableEnded) live.end(); });
  assert.deepEqual(frames(live).map(({ id, event }) => [id, event]), [[running.cursor, 'reset']]);

  for (let i = 0; i < 128; i++) assert.equal((await f.request('', request)).status, 201);
  const reset = frames(await f.request(finishedPath + '?cursor=' + finished.cursor));
  assert.deepEqual(reset, [{
    id: finished.cursor, event: 'reset', payload: { ...finished, report: f.handlers.report() },
  }]);
  assert.equal(live.writableEnded, undefined);
  const activeReplay = await f.request(activePath + '?cursor=' + (running.cursor - 1));
  t.after(() => { if (!activeReplay.writableEnded) activeReplay.end(); });
  assert.deepEqual(frames(activeReplay).map(({ id, event }) => [id, event]), [[running.cursor, 'state']]);

  pending.resolve();
  const reported = await f.wait('reported');
  assert.deepEqual(frames(live).map(({ event, payload }) => [event, payload.activePhase]), [
    ['reset', 'texts'], ['state', 'label'], ['state', 'label'], ['state', 'advice'],
    ['state', null], ['end', null],
  ]);
  assert.deepEqual(frames(live).slice(1), frames(activeReplay).slice(1));
  assert.deepEqual(frames(live).at(-1).payload, reported);
  assert.ok(live.writableEnded);
  assert.ok(activeReplay.writableEnded);
  assert.equal(f.releases, 2);
});

test('VOC reconnect replays the running state when a retry advances the cursor during report reconstruction', async t => {
  const f = fixture(t, 1);
  const advise = f.advise;
  f.advise = () => { throw new Error('advice failure'); };
  await f.create();
  assert.equal((await f.confirm()).status, 202);
  const previous = await f.wait('reported');
  assert.equal(previous.error.code, 'adviceFailed');
  f.advise = advise;

  const reportStarted = Promise.withResolvers();
  const releaseReport = Promise.withResolvers();
  const releaseRetry = Promise.withResolvers();
  t.after(() => {
    releaseReport.resolve();
    releaseRetry.resolve();
  });
  const report = f.handlers.report;
  f.handlers.report = async body => {
    reportStarted.resolve();
    await releaseReport.promise;
    return report(body);
  };
  const texts = f.handlers.texts;
  f.handlers.texts = async body => {
    await releaseRetry.promise;
    return texts(body);
  };
  const priorReports = f.calls.filter(call => call.path === 'report').length;
  const reconnect = f.request(f.path + '/events?cursor=' + previous.cursor);
  await reportStarted.promise;
  const retry = await f.confirm();
  releaseReport.resolve();
  const stream = await reconnect;
  t.after(() => { if (!stream.writableEnded) stream.end(); });
  const beforeRetryFinished = stream.text;
  const reconnectReports = f.calls.filter(call => call.path === 'report').length - priorReports;
  releaseRetry.resolve();
  const finished = await f.wait('reported');

  const frames = text => Array.from(text.matchAll(/^id: (\d+)\nevent: (\w+)\ndata: (.+)$/gm),
    ([, id, event, payload]) => ({ id: Number(id), event, payload: JSON.parse(payload) }));
  assert.equal(retry.status, 202);
  assert.equal(retry.json.state, 'running');
  assert.notEqual(retry.json.runId, previous.runId);
  assert.equal(reconnectReports, 1);
  assert.deepEqual(frames(beforeRetryFinished), [{ id: previous.cursor + 1, event: 'state', payload: retry.json }]);
  const events = frames(stream.text);
  assert.deepEqual(events.map(({ event, payload }) => [event, payload.activePhase]), [
    ['state', 'texts'], ['state', 'label'], ['state', 'label'], ['state', 'advice'], ['state', null], ['end', null],
  ]);
  assert.deepEqual(events.at(-1).payload, finished);
  assert.ok(stream.writableEnded);
});

test('a failed batch continues, with fresh tags after each successful save', async t => {
  const f = fixture(t, 18);
  f.items[0].status = 'complete';
  const label = f.label;
  f.label = input => {
    if (f.inputs.length === 1) throw new Error('label failure');
    return label(input);
  };
  await f.create();
  await f.confirm();
  const result = await f.wait('reported');
  assert.deepEqual(result.progress, { total: 17, done: 9, failed: 8 });
  assert.deepEqual(result.steps.map(({ state }) => state), ['done', 'failed', 'done', 'done']);
  assert.equal(result.steps[1].error.code, 'analysisFailed');
  assert.deepEqual(f.inputs.filter(input => input.items).map(input => input.items.length), [8, 8, 1]);
  assert.deepEqual(f.calls.filter(call => ['tags', 'analyses'].includes(call.path)).map(call => call.path),
    ['tags', 'tags', 'analyses', 'tags', 'analyses']);
  assert.equal(f.calls.find(call => call.path === 'analyses').body.model, 'fixture');
  const retry = await f.confirm();
  assert.equal(retry.status, 202);
  assert.notEqual(retry.json.runId, result.runId);
  const recovered = await f.wait('reported');
  assert.deepEqual(recovered.progress, { total: 8, done: 8, failed: 0 });
  const labels = f.inputs.filter(input => input.items);
  assert.equal(labels.length, 4);
  assert.deepEqual(labels[3].items, labels[0].items);
  assert.equal(f.inputs.filter(input => input.themes).length, 2);
  assert.equal((await f.confirm()).json.runId, recovered.runId);
});

test('all labels failed without any completed text', async t => {
  const f = fixture(t, 1);
  f.label = () => { throw new Error('label failure'); };
  await f.create();
  await f.confirm();
  const result = await f.wait('failed');
  assert.equal(result.progress.failed, 1);
  assert.equal(f.inputs.length, 1);
});

test('an uncertain analyses submission stops before the next batch without retry', async t => {
  const f = fixture(t, 17);
  f.handlers.analyses = () => { throw new Error('unknown outcome'); };
  const eligibilityRead = Promise.withResolvers();
  const resumeRead = Promise.withResolvers();
  t.after(() => resumeRead.resolve());
  const report = f.handlers.report;
  f.handlers.report = async () => {
    eligibilityRead.resolve();
    await resumeRead.promise;
    return report();
  };
  await f.create();
  await f.confirm();
  await eligibilityRead.promise;
  assert.equal(f.releases, 1);
  resumeRead.resolve();
  const session = await f.wait('failed');
  assert.equal(session.error.code, 'storageFailed');
  assert.equal(f.inputs.length, 1);
  assert.equal(f.calls.filter(call => call.path === 'analyses').length, 1);
  assert.ok(!f.inputs.some(input => input.themes));
});

test('confirmation captures one selection for all label batches, storage and advice', async t => {
  const f = fixture(t, 9);
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  t.after(() => pending.resolve());
  const label = f.label;
  f.label = async (input, signal) => {
    started.resolve();
    await pending.promise;
    return label(input, signal);
  };
  const draft = await f.create();
  const selection = f.selection;
  const run = { model: { channel: selection.channel, model: selection.model }, thinking: selection.thinking };
  const confirmed = await f.request(f.path + '/confirm', { revision: draft.revision, run });
  assert.equal(confirmed.status, 202);
  assert.deepEqual(confirmed.json.run, selection);
  assert.deepEqual(JSON.parse(readFileSync(join(f.directory, 'session-' + draft.id + '.json'), 'utf8')).runSettings, selection);
  await started.promise;
  f.selection = { channel: 'changed-channel', model: 'changed-model', thinking: 'high' };
  const repeated = await f.confirm();
  assert.equal(repeated.json.runId, confirmed.json.runId);
  pending.resolve();
  const reported = await f.wait('reported');
  assert.deepEqual(reported.run, selection);
  assert.deepEqual(f.resolves, [{ agentId: 'voc', override: run }]);
  assert.equal(f.selections.length, 3);
  assert.ok(f.selections.every(current => current === selection));
  assert.deepEqual(f.calls.filter(call => call.path === 'analyses').map(call => call.body.model), ['fixture', 'fixture']);
});

test('selection errors leave the session file and slots untouched', async t => {
  const f = fixture(t, 1);
  const draft = await f.create();
  const file = join(f.directory, 'session-' + draft.id + '.json');
  const before = readFileSync(file, 'utf8');
  f.resolve = (_agentId, override) => {
    if (override === null) throw Object.assign(new Error(), { status: 400, code: 'invalidRequest' });
    throw Object.assign(new Error(), { status: 422, code: 'modelUnavailable' });
  };
  const unavailable = await f.confirm();
  assert.equal(unavailable.status, 422);
  assert.equal(unavailable.json.error.code, 'modelUnavailable');
  const invalid = await f.request(f.path + '/confirm', { revision: draft.revision, run: null });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json.error.code, 'invalidRequest');
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.equal(f.reservations, 0);
  assert.equal(f.inputs.length, 0);
});

test('an older session without saved settings exposes a null run', async t => {
  const f = fixture(t, 1);
  const draft = await f.create();
  const file = join(f.directory, 'session-' + draft.id + '.json');
  const legacy = JSON.parse(readFileSync(file, 'utf8'));
  delete legacy.runSettings;
  writeFileSync(file, JSON.stringify(legacy), 'utf8');
  f.restart();
  assert.equal((await f.request(f.path)).json.run, null);
});

test('exports both formats from current report data and saved advice', async t => {
  const f = fixture(t, 1);
  await f.create();
  assert.equal((await f.request('/missing/export/md')).status, 404);
  const unready = await f.request(f.path + '/export/html');
  assert.equal(unready.status, 409);
  assert.equal(unready.json.error.code, 'reportNotReady');
  await f.confirm();
  await f.wait('reported');

  const initialReport = f.handlers.report;
  f.handlers.report = () => ({
    ...initialReport(), tags: tags.map(tag => tag.id === 't' ? { ...tag, name: '更新后的问题' } : tag),
  });
  const markdown = await f.request(f.path + '/export/md');
  const html = await f.request(f.path + '/export/html');
  assert.equal(markdown.status, 200);
  assert.equal(html.status, 200);
  assert.match(markdown.headers['Content-Type'], /^text\/markdown/);
  assert.match(html.headers['Content-Type'], /^text\/html/);
  for (const exported of [markdown, html]) {
    assert.match(exported.headers['Content-Disposition'], /^attachment/);
    assert.equal(exported.headers['X-Content-Type-Options'], 'nosniff');
    assert.match(exported.text, /更新后的问题/);
    assert.match(exported.text, /后续复查：复查承重/);
    assert.match(exported.text, /导出时间/);
  }
  assert.match(html.headers['Content-Security-Policy'], /sandbox/);
  assert.match(markdown.text, /逐条明细/);
  assert.doesNotMatch(html.text, /逐条明细/);
  f.handlers.report = () => {
    throw Object.assign(new Error(), { status: 401, code: 'loginRequired', reason: '请登录后继续。' });
  };
  const detail = await f.request(f.path);
  const exportError = await f.request(f.path + '/export/md');
  assert.equal(exportError.status, detail.status);
  assert.deepEqual(exportError.json, detail.json);
});
