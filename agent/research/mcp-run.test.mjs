import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createResearchHandler } from './handler.mjs';
import { loadSnapshot } from './snapshot.mjs';
import { createSessions } from './sessions.mjs';

const snapshot = await loadSnapshot();
const providerId = 'sellersprite';
const product = { market: 'UK', object: '伸缩水管' };
const category = { market: 'US', object: 'test item', node: { id: '12_34', path: 'test' } };
const overview = { dataRange: 'LAST_30_DAYS', currency: 'USD', totalSales: 7, totalRevenue: 49 };
const tools = ['category_search', 'category_report_detail', 'category_trend', 'category_demand_report',
  'asin_list', 'asin_detail', 'asin_review_list', 'keyword_batch_info', 'keyword_trend'];

function consent({ revision, plan }) {
  return { revision, useExistingOnly: false, consent: { planId: plan.planId,
    services: plan.services.map(({ providerId, plannedCalls }) => ({ providerId, plannedCalls })) } };
}

async function fixture(t, entry, patch, policy, fetchData, failFirstTurn = false) {
  const directory = mkdtempSync(join(tmpdir(), 'research-live-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const service = { providerId, revision: 1, tools, enabled: true, keyState: 'active', agents: [entry],
    maxBillableCalls: 2, ...policy };
  const calls = [];
  const manifests = [];
  const turns = [];
  const mcp = policy === null ? undefined : {
    status: async () => [service],
    async begin(body) { manifests.push(body); return { runId: body.runId }; },
    async call(body, signal) {
      calls.push(body);
      return { status: 'ok', data: await fetchData(body, signal), receipt: {}, used: calls.length, reused: false };
    },
  };
  const handle = createResearchHandler({
    directory, mcp, getSnapshot: async () => snapshot, resolveRun: () => null,
    async turn(options) {
      turns.push(JSON.parse(options.input));
      if (failFirstTurn && turns.length === 1) throw new Error('test model failure');
      return { text: '{"report":{"observedAt":null,"evidence":{"invented":987654321}}}' };
    },
  });
  let url = '/api/agent/v2/research/' + entry + '/sessions';
  let slots = 0;
  const login = { status: 204, checks: 0 };
  const verifyLogin = async () => { login.checks++; return login.status; };
  async function request(action, body, verifyQueued = verifyLogin) {
    const req = { url: url + action, method: body === undefined ? 'GET' : 'POST' };
    const res = { writeHead(status) { this.status = status; }, end(text) { this.json = JSON.parse(text); } };
    await handle({ req, res, body, redact: value => value, watch: () => undefined, verifyQueued,
      reserve() { slots++; return () => slots--; } });
    return res;
  }
  async function wait(state) {
    for (let i = 0; i < 50; i++) {
      const { json } = await request('');
      if (json.state === state && !slots) return json;
      await setImmediate();
    }
    assert.fail('Expected ' + state + ', received ' + JSON.stringify((await request('')).json.error));
  }
  async function waitForRead() {
    for (let i = 0; i < 50; i++) {
      const { json } = await request('');
      if (json.waiting) return json;
      await setImmediate();
    }
    assert.fail('Expected a failed read to pause');
  }
  const { id, revision } = (await request('', {})).json;
  url += '/' + id;
  const draft = (await request('/edit', { revision, patch })).json;
  const file = join(directory, entry, 'session-' + id + '.json');
  const read = () => JSON.parse(readFileSync(file, 'utf8'));
  function interruptContinuation(change = () => {}) {
    createSessions(directory).confirm(entry, id, draft.revision, true);
    const saved = read();
    saved.run.owner = 'previous-process';
    change(saved);
    writeFileSync(file, JSON.stringify(saved));
  }
  return { request, wait, waitForRead, draft, calls, manifests, turns, service, read, login, interruptContinuation,
    slots: () => slots };
}

test('absent, disabled, zero-budget and existing-only runs keep snapshot coverage', async t => {
  const baseline = await fixture(t, 'product', product, null);
  for (const policy of [{ enabled: false }, { maxBillableCalls: 0 }, { tools: [] }]) {
    const f = await fixture(t, 'product', product, policy);
    assert.deepEqual(f.draft.gaps, baseline.draft.gaps);
    assert.deepEqual(f.draft.estimate, baseline.draft.estimate);
    assert.equal(f.draft.plan, undefined);
  }
  const f = await fixture(t, 'product', product, {});
  const revision = f.draft.revision;
  assert.equal((await f.request('/confirm', { revision, useExistingOnly: false })).status, 422);
  assert.equal((await f.request('/confirm', { revision, useExistingOnly: true })).status, 202);
  const saved = await f.wait('reported');
  assert.deepEqual(saved.gaps, baseline.draft.gaps);
  assert.equal(f.calls.length, 0);
  assert.equal(f.manifests.length, 0);
});

test('edited counts, changed policy and stale revision reject consent before begin', async t => {
  const f = await fixture(t, 'product', product, {});
  const invalid = consent(f.draft);
  invalid.consent.services[0].plannedCalls++;
  assert.equal((await f.request('/confirm', invalid)).status, 409);
  f.service.revision++;
  assert.equal((await f.request('/confirm', consent(f.draft))).json.error.code, 'planChanged');
  await f.request('/edit', { revision: f.draft.revision, patch: { depth: 'standard' } });
  assert.equal((await f.request('/confirm', consent(f.draft))).json.error.code, 'staleRevision');
  assert.equal(f.manifests.length, 0);
  assert.equal(f.calls.length, 0);
});

test('duplicate confirmation, unknown outcome, wording retry and follow-up never replay a page', async t => {
  const f = await fixture(t, 'product', product, {}, async () => {
    throw Object.assign(new Error('lost'), { code: 'outcomeUnknown' });
  });
  const results = await Promise.all([f.request('/confirm', consent(f.draft)), f.request('/confirm', consent(f.draft))]);
  assert.deepEqual(results.map(item => item.status).sort(), [200, 202]);
  assert.equal(results[0].json.runId, results[1].json.runId);
  const { runId, waiting } = await f.waitForRead();
  const action = { runId, stepId: waiting.stepId };
  assert.equal(waiting.canRetry, false);
  assert.equal((await f.request('/step', { ...action, action: 'retry' })).json.error.code, 'retryUnavailable');
  assert.equal((await f.request('/step', { ...action, action: 'skip' })).status, 202);
  const saved = await f.wait('reported');
  assert.ok(saved.gaps.some(gap => gap.evidenceSet === 'supplement' && gap.reason.includes('不确定')));
  assert.equal(f.turns.length, 2);
  assert.doesNotMatch(JSON.stringify(saved.report), /987654321/);
  await f.request('/send', { content: '解释这份报告' });
  assert.equal(f.calls.length, 1);
  assert.equal(f.manifests.length, 1);
});

test('stop aborts pending dispatch and consumed consent cannot start another run', async t => {
  const started = Promise.withResolvers();
  const f = await fixture(t, 'product', product, {}, (_, signal) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    started.resolve();
  }));
  await f.request('/confirm', consent(f.draft));
  await started.promise;
  await f.request('/stop', {});
  assert.equal((await f.wait('stopped')).report, null);
  assert.equal((await f.request('/confirm', consent(f.draft))).status, 409);
  assert.equal(f.calls.length, 1);
  assert.equal(f.turns.length, 0);
});

test('discovery pauses for a category choice and requires a distinct second confirmation', async t => {
  const f = await fixture(t, 'category', { market: 'US', object: 'test' }, { maxBillableCalls: 1 },
    ({ stepId }) => stepId === 'node' ? { items: [
      { categoryId: '12:34', name: 'first' }, { categoryId: '12:56', name: 'second' },
    ] } : overview);
  assert.equal(f.draft.plan.services[0].plannedCalls, 1);
  await f.request('/confirm', consent(f.draft));
  const found = await f.wait('clarifying');
  assert.equal(found.question.options.length, 2);
  assert.equal(f.calls.length, 1);
  assert.equal(f.turns.length, 0);
  const choice = found.question.options[1];
  const next = (await f.request('/edit', { revision: found.revision,
    patch: { node: { id: choice.value, path: choice.path } } })).json;
  assert.notEqual(next.plan.planId, f.draft.plan.planId);
  assert.equal((await f.request('/confirm', consent(f.draft))).status, 409);
  assert.equal(f.calls.length, 1);
  await f.request('/confirm', consent(next));
  await f.wait('reported');
  assert.deepEqual(f.calls.map(call => call.stepId), ['node', 'overview']);
  assert.equal(f.calls[1].arguments.categoryId, '12:56');
});

test('one top-level match returns the next plan without automatically spending it', async t => {
  const f = await fixture(t, 'category', { market: 'US', object: 'test' }, { maxBillableCalls: 1 },
    ({ stepId }) => stepId === 'node' ? { items: [{ categoryId: '12', name: 'root' }] } : overview);
  await f.request('/confirm', consent(f.draft));
  const next = await f.wait('draft');
  assert.equal(f.calls.length, 1);
  assert.equal(next.plan.services[0].steps[0].tool, 'category_report_detail');
  await f.request('/confirm', consent(next));
  await f.wait('reported');
  assert.equal(f.calls[1].arguments.categoryId, '12');
});

test('partial plan records omitted calls, keeps failed data as a gap and computes local currency', async t => {
  const f = await fixture(t, 'category', category, { maxBillableCalls: 3 }, ({ stepId }) => {
    if (stepId === 'overview') return overview;
    if (stepId === 'marketTotals') throw Object.assign(new Error('failed'), { code: 'toolFailed' });
    return { metrics: [{ metric: 'price', buckets: [{ key: '10-20', products: 5 }] }] };
  });
  assert.equal(f.draft.plan.services[0].plannedCalls, 3);
  assert.ok(f.draft.gaps.some(gap => gap.evidenceSet === 'currentRanks' && gap.requested === 2));
  await f.request('/confirm', consent(f.draft));
  const { runId, waiting } = await f.waitForRead();
  assert.equal(waiting.canRetry, false);
  assert.equal((await f.request('/step', { runId, stepId: waiting.stepId, action: 'skip' })).status, 202);
  const done = await f.wait('reported');
  assert.deepEqual(f.calls.map(call => call.stepId), ['overview', 'marketTotals', 'priceBands']);
  assert.ok(done.gaps.some(gap => gap.evidenceSet === 'marketTotals' && gap.reason.includes('失败')));
  const failed = done.steps.find(step => step.id === 'marketTotals');
  assert.equal(failed.state, 'failed');
  assert.equal(failed.error.message, done.gaps.find(gap => gap.evidenceSet === failed.id).reason);
  const saved = f.read();
  assert.equal(saved.fetched.snapshot.market, 'US');
  const revenue = saved.evidence.find(item => item.id === 'category.market.last-30-days.revenue');
  assert.equal(revenue.display, 'USD 49');
  assert.equal(revenue.value, 49);
  assert.equal(revenue.window.observedAt, saved.fetched.snapshot.category.marketTotals.rows[0].observedAt);
  assert.equal(snapshot.market, 'UK');
  assert.doesNotMatch(JSON.stringify(done.report), /987654321|£/);
});

test('unknown currency leaves revenue unknown while retaining measured sales', async t => {
  const f = await fixture(t, 'category', category, { maxBillableCalls: 1 }, () => ({ ...overview, currency: null }));
  await f.request('/confirm', consent(f.draft));
  await f.wait('reported');
  const { evidence } = f.read();
  assert.equal(evidence.find(item => item.id === 'category.market.last-30-days.revenue').display, null);
  assert.equal(evidence.find(item => item.id === 'category.market.last-30-days.units').value, 7);
});

test('no usable response fails without generating a report or calling the writer', async t => {
  const f = await fixture(t, 'category', category, { maxBillableCalls: 1 }, () => []);
  await f.request('/confirm', consent(f.draft));
  const result = await f.wait('failed');
  assert.equal(result.error.code, 'noUsableData');
  assert.equal(result.report, null);
  assert.equal(result.canContinueWithReadData, false);
  const step = result.steps.find(item => item.id === 'overview');
  assert.equal(step.state, 'failed');
  const gap = result.gaps.find(item => item.evidenceSet === step.id);
  assert.equal(gap.available, 0);
  assert.equal(step.error.message, gap.reason);
  assert.equal(f.turns.length, 0);
  assert.equal(f.calls.length, 1);
});

test('a placeholder monthly row fails its step while usable overview data still makes a report', async t => {
  const f = await fixture(t, 'category', category, { maxBillableCalls: 2 }, ({ stepId }) => stepId === 'overview'
    ? overview : { dataRange: 'LAST_24_MONTHS', monthlyList: [{ statMonth: '202601' }] });
  await f.request('/confirm', consent(f.draft));
  const reported = await f.wait('reported');
  const failed = reported.steps.find(step => step.id === 'marketTotals');
  assert.equal(failed.state, 'failed');
  assert.equal(reported.gaps.find(gap => gap.evidenceSet === failed.id).reason, failed.error.message);
});

test('an interrupted existing-only continuation reuses the same saved data again', async t => {
  const f = await fixture(t, 'category', category, { maxBillableCalls: 1 }, () => overview, true);
  await f.request('/confirm', consent(f.draft));
  await f.wait('failed');
  f.interruptContinuation();
  const interrupted = (await f.request('')).json;
  assert.equal(interrupted.state, 'interrupted');
  assert.equal(interrupted.canContinueWithReadData, true);
  assert.equal((await f.request('/confirm', { revision: f.draft.revision, useExistingOnly: true })).status, 202);
  await f.wait('reported');
  assert.equal(f.read().evidence.find(item => item.id === 'category.market.last-30-days.units').value, 7);
  assert.equal(f.calls.length, 1);
  assert.equal(f.manifests.length, 1);
});

test('an interrupted continuation with no usable data never falls back to another market', async t => {
  const f = await fixture(t, 'category', category, { maxBillableCalls: 1 }, () => overview, true);
  await f.request('/confirm', consent(f.draft));
  await f.wait('failed');
  f.interruptContinuation(saved => { delete saved.fetched; });
  const result = await f.request('/confirm', { revision: f.draft.revision, useExistingOnly: true });
  assert.equal(result.status, 422);
  assert.equal(result.json.error.code, 'snapshotGap');
  assert.equal(f.turns.length, 1);
  assert.equal(f.calls.length, 1);
});

test('a matching snapshot leaf cannot cover a category with a different ancestor', async t => {
  const f = await fixture(t, 'category', { market: 'UK', node: { id: '12_4224943031', path: 'elsewhere' } }, null);
  const result = await f.request('/confirm', { revision: f.draft.revision, useExistingOnly: true });
  assert.equal(result.status, 422);
  assert.equal(result.json.error.code, 'snapshotGap');
  assert.equal(f.turns.length, 0);
});

test('continuing stopped research reuses usable partial data without another collection call', async t => {
  const started = Promise.withResolvers();
  const f = await fixture(t, 'category', category, { maxBillableCalls: 2 }, ({ stepId }, signal) => {
    if (stepId === 'overview') return overview;
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      started.resolve();
    });
  });
  await f.request('/confirm', consent(f.draft));
  await started.promise;
  const running = (await f.request('')).json;
  assert.equal(running.activePhase, 'collect');
  assert.equal(running.canContinueWithReadData, false);
  await f.request('/stop', {});
  const stopped = await f.wait('stopped');
  assert.equal(stopped.activePhase, null);
  assert.equal(stopped.canContinueWithReadData, true);
  assert.deepEqual(stopped.steps.map(({ id, state }) => [id, state]), [['overview', 'done'], ['marketTotals', 'stopped']]);
  assert.equal((await f.request('/confirm', { revision: stopped.revision, useExistingOnly: true })).status, 202);
  const reported = await f.wait('reported');
  assert.equal(reported.canContinueWithReadData, false);
  assert.ok(reported.gaps.some(gap => gap.evidenceSet === 'marketTotals' && gap.reason.includes('未知')));
  assert.ok(f.turns.length > 0);
  assert.equal(f.calls.length, 2);
  assert.equal(f.manifests.length, 1);
});

test('continuing after a model failure uses saved data from the same revision', async t => {
  const f = await fixture(t, 'category', category, { maxBillableCalls: 1 }, () => overview, true);
  await f.request('/confirm', consent(f.draft));
  const failed = await f.wait('failed');
  assert.equal(failed.activePhase, null);
  assert.equal(failed.canContinueWithReadData, true);
  assert.equal(failed.steps.find(step => step.id === 'model').state, 'failed');
  assert.equal((await f.request('/confirm', { revision: failed.revision, useExistingOnly: true })).status, 202);
  const reported = await f.wait('reported');
  assert.deepEqual(reported.gaps, failed.gaps);
  assert.equal(f.calls.length, 1);
  assert.equal(f.manifests.length, 1);
});

test('a credential rejection pauses with its slot and accepts only one retry', async t => {
  const result = Promise.withResolvers();
  t.after(() => result.resolve(overview));
  let attempts = 0;
  const f = await fixture(t, 'category', category, { maxBillableCalls: 1 }, () => {
    if (++attempts === 1) throw Object.assign(new Error('credential rejected'), { code: 'credentialsMissing' });
    return result.promise;
  });
  await f.request('/confirm', consent(f.draft));
  const paused = await f.waitForRead();
  assert.equal(paused.state, 'running');
  assert.equal(paused.waiting.canRetry, true);
  assert.equal(f.slots(), 1);
  const action = { runId: paused.runId, stepId: paused.waiting.stepId, action: 'retry' };
  assert.equal((await f.request('/step', { ...action, stepId: 'other' })).json.error.code, 'stepChanged');
  const answers = await Promise.all([f.request('/step', action), f.request('/step', action)]);
  assert.deepEqual(answers.map(answer => answer.status), [202, 409]);
  assert.equal(answers[1].json.error.code, 'stepChanged');
  result.resolve(overview);
  await f.wait('reported');
  assert.equal((await f.request('/step', action)).json.error.code, 'stepChanged');
  assert.equal(attempts, 2);
  assert.equal(f.manifests.length, 1);
  assert.equal(f.slots(), 0);
});

test('an unanswered failed read is skipped after ten minutes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = await fixture(t, 'category', category, { maxBillableCalls: 2 }, ({ stepId }) => {
    if (stepId === 'overview') return overview;
    throw Object.assign(new Error('tool error'), { code: 'toolFailed' });
  });
  await f.request('/confirm', consent(f.draft));
  const paused = await f.waitForRead();
  t.mock.timers.tick(10 * 60 * 1000 - 1);
  assert.deepEqual((await f.request('')).json.waiting, paused.waiting);
  t.mock.timers.tick(1);
  const saved = await f.wait('reported');
  assert.equal(saved.waiting, null);
  assert.equal(saved.steps.find(step => step.id === paused.waiting.stepId).state, 'failed');
  assert.equal(f.calls.length, 2);
});

test('stopping a paused read releases its slot and rejects a late answer', async t => {
  const f = await fixture(t, 'category', category, { maxBillableCalls: 1 }, () => {
    throw Object.assign(new Error('credential rejected'), { code: 'credentialsMissing' });
  });
  await f.request('/confirm', consent(f.draft));
  const paused = await f.waitForRead();
  assert.equal(f.slots(), 1);
  const stopped = await f.request('/stop', {});
  assert.equal(stopped.json.waiting, null);
  assert.equal(stopped.json.steps[0].state, 'stopped');
  await f.wait('stopped');
  const late = await f.request('/step', { runId: paused.runId, stepId: paused.waiting.stepId, action: 'retry' });
  assert.equal(late.json.error.code, 'stepChanged');
  assert.equal(f.calls.length, 1);
  assert.equal(f.slots(), 0);
});

for (const [action, status, code] of [['retry', 401, 'loginRequired'], ['skip', 503, 'authUnavailable'],
  ['auto-skip', 401, 'loginRequired']]) {
  test(`a ${action} rechecks the confirming login before the next paid dispatch`, async t => {
    if (action === 'auto-skip') t.mock.timers.enable({ apis: ['setTimeout'] });
    let attempts = 0;
    const f = await fixture(t, 'category', category, { maxBillableCalls: 2 }, ({ stepId }) => {
      if (++attempts === 1) throw Object.assign(new Error('initial failure'), {
        code: action === 'retry' ? 'credentialsMissing' : 'toolFailed',
      });
      return stepId === 'overview' ? overview : { dataRange: 'LAST_24_MONTHS', monthlyList: [{ statMonth: '202601', totalSales: 3 }] };
    });
    await f.request('/confirm', consent(f.draft));
    const paused = await f.waitForRead();
    f.login.status = status;
    if (action === 'auto-skip') t.mock.timers.tick(10 * 60 * 1000);
    else {
      const answer = { runId: paused.runId, stepId: paused.waiting.stepId, action };
      assert.equal((await f.request('/step', answer, async () => 204)).status, 202);
    }
    const failed = await f.wait('failed');
    assert.equal(failed.error.code, code);
    assert.equal(f.login.checks, 1);
    assert.equal(f.calls.length, 1);
    assert.equal(f.turns.length, 0);
  });
}
