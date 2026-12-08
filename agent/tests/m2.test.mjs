import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { compactionInfo, compactionPolicy } from '../src/compaction.mjs';
import { runPi } from '../src/pi-runtime.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { BusinessClient, businessTools } from '../src/business.mjs';

const scope = { sourceAccount: 'acct-test', marketId: '49', asin: 'B012345678', endDate: '2026-11-05', displayCurrency: 'original' };
function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-m2-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function config(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'fake-only', enabled: true, models: [model] };
  const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
  const settings = new SettingsStore(dir); settings.save({ revision: 0, channels: [channel], defaultSelection: selection });
  return { model, channel, selection, settings };
}
const usage = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
function assistant(text, provider, model, timestamp) { return { role: 'assistant', content: [{ type: 'text', text }], api: 'openai-completions', provider, model, usage, stopReason: 'stop', timestamp }; }
function completion(text, tool) {
  const delta = tool ? { role: 'assistant', tool_calls: [{ index: 0, id: 'call_test', type: 'function', function: { name: tool, arguments: '{}' } }] } : { role: 'assistant', content: text };
  const data = [{ id: 'chat_test', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta, finish_reason: null }] }, { id: 'chat_test', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 5, total_tokens: 105 } }];
  return new Response(data.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}
function longHistory(dir, f) {
  const manager = SessionManager.inMemory(dir);
  for (let i = 0; i < 12; i++) {
    manager.appendMessage({ role: 'user', content: `A_PRIVATE_${i} ${'evidence '.repeat(500)}`, timestamp: 1000 + i * 2 });
    manager.appendMessage(assistant(`Fact ${i}: partial data`, `yfn-${f.channel.id}`, f.model.id, 1001 + i * 2));
  }
  return manager.getEntries();
}
function options() { return { businessDate: '2026-11-06', defaultEndDate: '2026-11-05', timeZone: 'Asia/Shanghai', currencies: { state: 'available', modes: ['original', 'CNY'] }, shops: [{ sourceAccount: scope.sourceAccount, marketId: scope.marketId, label: 'Test DE', siteCode: 'DE' }] }; }
function metrics(query, route = 'asin') {
  const p = { ...query };
  return { queryEcho: { route, ...p }, generatedAt: '2026-11-06T01:00:00Z', businessDate: '2026-11-06', endDate: scope.endDate, source: { sales: 'fixture published sales', stock: 'current regional snapshot' }, publication: { salesAsOf: '2026-11-06T00:00:00Z' }, windows: { d7: { days: 7 }, d14: { days: 14 }, d30: { days: 30 } }, coverage: { state: 'partial', missingDates: ['2026-11-02'] }, completeness: 'partial', conversion: { requested: 'original', applied: 'original' }, warnings: ['coverageIncomplete'], identity: { sourceAccount: scope.sourceAccount, marketId: scope.marketId, asin: scope.asin }, performance: { d7: { metrics: { sales: '123.456', units: null } }, segments: { recent7: {}, previous7: {} } }, trend30: [], findings: [], profitBridge: {}, stock: { available: '0', asOfKind: 'currentSnapshot', denominatorMarkets: ['49', '50'] }, advertising: { campaignRoots: [{ campaignId: 'c1', adType: 'SP', association: { status: 'mixed' }, drill: { endpoint: '/api/business-diagnostics/advertising', level: 'adGroup', parameters: { asin: scope.asin, level: 'adGroup', adType: 'SP', campaignId: 'c1', adGroupId: null, targetFamily: null, targetId: null } } }] } };
}
function businessFixture(calls) {
  return new BusinessClient(async (url, init) => {
    calls.push({ url: String(url), method: init.method });
    if (url.pathname.endsWith('/options')) return Response.json(options());
    const query = Object.fromEntries(url.searchParams);
    if (url.pathname.endsWith('/asin')) return Response.json(metrics(query));
    query.page = Number(query.page); query.pageSize = Number(query.pageSize);
    const data = { ...metrics(query, 'advertising'), parent: {}, children: [], count: 0, total: 2, page: query.page, pageSize: query.pageSize, totals: { additive: false } };
    delete data.windows;
    if (query.level === 'campaign') data.queryEcho.campaignId = null;
    if (['campaign', 'adGroup'].includes(query.level)) Object.assign(data.queryEcho, { adGroupId: null, targetFamily: null, targetId: null });
    return Response.json(data);
  });
}

test('native Pi compaction reduces future context, retains raw history, and emits persisted metadata', async t => {
  const dir = temp(t); const f = config(dir); f.model.contextWindow = 4096; f.model.maxTokens = 512;
  const entries = longHistory(dir, f); const frames = []; const payloads = [];
  const result = await runPi({ ...f, entries, text: 'Continue', cwd: dir, sessionId: randomUUID(), onEvent: e => frames.push(e), fetch: async (_url, init) => {
    const body = JSON.parse(init.body); payloads.push(body);
    return completion(payloads.length === 1 ? 'SUMMARY: acct-test / 49, evidence incomplete, keep goal.' : 'Continued');
  } });
  assert.equal(result.error, null);
  assert.equal(result.text, 'Continued');
  assert.equal(result.compaction.count, 1);
  assert.ok(result.entries.length > entries.length);
  assert.ok(result.entries.some(e => e.message?.content?.includes?.('A_PRIVATE_0')));
  assert.ok(frames.some(e => e.type === 'compaction' && e.phase === 'start'));
  assert.ok(frames.some(e => e.type === 'compaction' && e.phase === 'end'));
  assert.ok(JSON.stringify(payloads.at(-1)).includes('SUMMARY:'));
  assert.ok(JSON.stringify(payloads.at(-1)).length < JSON.stringify(payloads[0]).length);
  assert.equal(compactionInfo(result.entries).count, 1);
  let resumedPayload;
  const resumed = await runPi({ ...f, entries: result.entries, text: 'Follow-up', cwd: dir, fetch: async (_url, init) => { resumedPayload = JSON.parse(init.body); return completion('Resumed'); } });
  assert.equal(resumed.error, null);
  assert.equal(resumed.compaction.count, 1);
  assert.ok(JSON.stringify(resumedPayload).includes('SUMMARY:'));
});

test('failed compaction preserves entries and never sends the next question as if summary succeeded', async t => {
  const dir = temp(t); const f = config(dir); f.model.contextWindow = 4096; f.model.maxTokens = 512;
  const entries = longHistory(dir, f); let calls = 0;
  const result = await runPi({ ...f, entries, text: 'Do not run after failure', cwd: dir, fetch: async () => { calls++; return new Response(JSON.stringify({ error: { message: 'secret detail' } }), { status: 400, headers: { 'content-type': 'application/json' } }); } });
  assert.equal(result.error.code, 'compactionFailed');
  assert.equal(result.compaction.count, 0);
  assert.ok(result.entries.length >= entries.length);
  assert.equal(calls, 1);
  assert.equal(result.text, '', 'failed summary must not repeat the prior assistant answer');
});

test('each conversation has independent history, selection and compaction; no other session text enters Pi requests', async t => {
  const dir = temp(t); const f = config(dir); const inputs = [];
  const store = new SessionStore(dir, f.settings, async args => runPi({ ...args, fetch: async (_url, init) => { inputs.push(JSON.parse(init.body)); return completion('Recorded'); } }));
  const a = await store.create({}); const b = await store.create({});
  await store.send(store.prepare(a.id, 'A_ONLY_PRIVATE'), () => {});
  await store.send(store.prepare(b.id, 'B_ONLY_PRIVATE'), () => {});
  assert.ok(!JSON.stringify(inputs[1]).includes('A_ONLY_PRIVATE'));
  assert.equal(store.get(a.id).messages[0].text, 'A_ONLY_PRIVATE');
  assert.equal(store.get(b.id).messages[0].text, 'B_ONLY_PRIVATE');
  assert.equal(store.get(b.id).compaction.count, 0);
});

test('business scope uses exact published identities and rejects unlisted shop/future date', async () => {
  const calls = []; const client = businessFixture(calls);
  assert.deepEqual(await client.validateScope(scope), scope);
  await assert.rejects(client.validateScope({ ...scope, marketId: 'foreign' }), e => e.code === 'invalidInput');
  await assert.rejects(client.validateScope({ ...scope, endDate: '2026-11-07' }), e => e.code === 'invalidInput');
  assert.ok(calls.every(call => call.method === 'GET'));
});

test('tools preserve exact scope, nulls and currencies, reuse ASIN read and enforce ad evidence parents', async () => {
  const calls = []; const saved = []; const tools = businessTools({ client: businessFixture(calls), scope, saveEvidence: item => saved.push(item) });
  await tools[1].execute('call', {}); await tools[2].execute('call', {});
  assert.equal(calls.length, 1);
  assert.equal(saved[0].data.performance.d7.metrics.sales, '123.456');
  assert.equal(saved[0].data.performance.d7.metrics.units, null);
  assert.deepEqual(saved[1].data.stock.denominatorMarkets, ['49', '50']);
  await assert.rejects(tools[0].execute('call', { marketId: 'foreign' }), e => e.code === 'invalidInput');
  await assert.rejects(tools[3].execute('call', { level: 'adGroup', adType: 'SP', campaignId: 'wrong' }), e => e.code === 'invalidInput');
  const ad = await tools[3].execute('call', { level: 'adGroup', adType: 'SP', campaignId: 'c1' });
  assert.ok(ad.content[0].text.includes('partial'));
  assert.equal(saved.at(-1).reference.truncated, true);
  const finalUrl = new URL(calls.at(-1).url);
  assert.equal(finalUrl.searchParams.get('asin'), scope.asin);
  assert.equal(finalUrl.searchParams.get('campaignId'), 'c1');
});

test('foreign business response is rejected, not treated as missing data', async () => {
  const client = new BusinessClient(async () => Response.json(metrics({ ...scope, marketId: 'foreign' })));
  await assert.rejects(client.get('asin', scope), e => e.code === 'businessScopeMismatch');
});

test('real Pi business tool loop saves evidence in only the bound conversation; scope locks after first message', async t => {
  const dir = temp(t); const f = config(dir); const calls = []; let requests = 0;
  const store = new SessionStore(dir, f.settings, async args => runPi({ ...args, fetch: async (_url, init) => {
    const body = JSON.parse(init.body); requests++;
    if (requests === 1) return completion('', 'business_sales_windows');
    const result = body.messages.find(message => message.role === 'tool');
    assert.ok(result.content.includes('123.456'));
    return completion('Based on the saved evidence, coverage is partial.');
  } }), businessFixture(calls));
  const a = await store.create({ businessScope: scope }); const b = await store.create({}); const frames = [];
  const result = await store.send(store.prepare(a.id, 'Analyze sales'), e => frames.push(e));
  assert.equal(result.lastError, null);
  assert.equal(result.evidence.length, 1);
  assert.equal(store.evidence(a.id, result.evidence[0].id).data.performance.d7.metrics.sales, '123.456');
  assert.throws(() => store.evidence(b.id, result.evidence[0].id), e => e.code === 'evidenceNotFound');
  await assert.rejects(store.select(a.id, { businessScope: null }), e => e.code === 'scopeLocked');
  assert.ok(frames.some(e => e.type === 'evidence'));
  assert.deepEqual(store.get(b.id).evidence, []);
});

test('stopping during compaction preserves original entries and does not publish a summary', async t => {
  const dir = temp(t); const f = config(dir); f.model.contextWindow = 4096; f.model.maxTokens = 512;
  const entries = longHistory(dir, f); const controller = new AbortController(); let started;
  const ready = new Promise(resolve => { started = resolve; });
  const run = runPi({ ...f, entries, text: 'Continue', cwd: dir, signal: controller.signal, fetch: async (_url, init) => {
    started();
    return new Promise((_resolve, reject) => {
      const abort = () => reject(new DOMException('Aborted', 'AbortError'));
      if (init.signal.aborted) abort(); else init.signal.addEventListener('abort', abort, { once: true });
    });
  } });
  await ready; controller.abort();
  const result = await run;
  assert.equal(result.error.code, 'cancelled');
  assert.equal(result.compaction.count, 0);
  assert.equal(result.text, '');
  assert.ok(result.entries.length >= entries.length);
});
