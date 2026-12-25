import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createResearchHandler } from './handler.mjs';
import { loadSnapshot } from './snapshot.mjs';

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

async function fixture(t, entry, patch, policy, fetchData) {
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
      return { text: '{"report":{"observedAt":null,"evidence":{"invented":987654321}}}' };
    },
  });
  let url = '/api/agent/v2/research/' + entry + '/sessions';
  let slots = 0;
  async function request(action, body) {
    const req = { url: url + action, method: body === undefined ? 'GET' : 'POST' };
    const res = { writeHead(status) { this.status = status; }, end(text) { this.json = JSON.parse(text); } };
    await handle({ req, res, body, redact: value => value, watch: () => undefined,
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
  const { id, revision } = (await request('', {})).json;
  url += '/' + id;
  const draft = (await request('/edit', { revision, patch })).json;
  const read = () => JSON.parse(readFileSync(join(directory, entry, 'session-' + id + '.json'), 'utf8'));
  return { request, wait, draft, calls, manifests, turns, service, read };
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
  const done = await f.wait('reported');
  assert.deepEqual(f.calls.map(call => call.stepId), ['overview', 'marketTotals', 'priceBands']);
  assert.ok(done.gaps.some(gap => gap.evidenceSet === 'marketTotals' && gap.reason.includes('失败')));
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
  assert.equal(f.turns.length, 0);
  assert.equal(f.calls.length, 1);
});
