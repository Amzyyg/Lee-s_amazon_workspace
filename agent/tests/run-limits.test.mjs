import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_RUN_LIMITS, SettingsStore } from '../src/settings.mjs';
import { workbenchPrompt, workbenchTools } from '../src/workbench-tools.mjs';
import { WorkbenchClient } from '../src/workbench-client.mjs';
import { BusinessClient, businessTools } from '../src/business.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { createAgentServer } from '../src/server.mjs';
import { AuthoringService } from '../src/authoring.mjs';
import { providerRequestTimeoutMs, runPi } from '../src/pi-runtime.mjs';

const scope = { sourceAccount: 'acct-test', marketId: '49', asin: 'B012345678', endDate: '2026-11-05', displayCurrency: 'original' };
const limits = { maxBusinessReads: 7, maxModelSteps: 3, timeoutSeconds: 9 };

function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'run-limits-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function configured(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'offline-only-key', enabled: true, models: [model] };
  const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
  const settings = new SettingsStore(dir);
  settings.save({ revision: 0, channels: [channel], defaultSelection: selection });
  return { model, channel, selection, settings };
}
function withLimits(settings, runLimits) { return settings.save({ ...settings.public(), runLimits }); }
function completion(text, toolName) {
  const delta = toolName ? { role: 'assistant', tool_calls: [{ index: 0, id: `call_${toolName}`, type: 'function', function: { name: toolName, arguments: '{}' } }] } : { role: 'assistant', content: text };
  const data = [{ id: 'chat_fixture', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta, finish_reason: null }] }, { id: 'chat_fixture', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: toolName ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }];
  return new Response(data.map(item => `data: ${JSON.stringify(item)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}
function sales(query) { return { queryEcho: query, rows: [], total: 0, count: 0, page: query.page, pageSize: query.pageSize, source: `${query.source}/page`, grain: 'asin', sourceCoverage: { sourceId: `${query.source}/page` }, totals: [{ currency: 'EUR', metrics: { units: { value: '102', state: 'present' } } }], coverage: { missingDates: [] }, completeness: 'partial', conversion: { requested: 'original', applied: 'original' }, asOf: '2026-11-08T00:00:00Z', warnings: [] }; }
function workbenchFixture(counter) { return new WorkbenchClient(async (_url, init) => { counter.count++; return Response.json(sales(JSON.parse(init.body))); }); }
function businessOptions() { return { businessDate: '2026-11-06', defaultEndDate: '2026-11-05', timeZone: 'Asia/Shanghai', currencies: { state: 'available', modes: ['original', 'CNY'] }, shops: [{ sourceAccount: scope.sourceAccount, marketId: scope.marketId, label: 'Test DE', siteCode: 'DE' }] }; }
function businessMetrics(query, route = 'asin') {
  return { queryEcho: { route, ...query }, generatedAt: '2026-11-06T01:00:00Z', businessDate: '2026-11-06', endDate: scope.endDate, source: { sales: 'fixture published sales' }, publication: { salesAsOf: '2026-11-06T00:00:00Z' }, windows: { d7: {}, d14: {}, d30: {} }, coverage: { state: 'partial' }, completeness: 'partial', conversion: { requested: 'original', applied: 'original' }, warnings: [], identity: { sourceAccount: scope.sourceAccount, marketId: scope.marketId, asin: scope.asin }, performance: { d7: { metrics: { sales: '123.456', units: null } } }, trend30: [], findings: [], profitBridge: {}, stock: { available: '0' }, advertising: { campaignRoots: [] } };
}
function businessFixture(counter, failRoute) {
  return new BusinessClient(async url => {
    counter.count++;
    if (url.pathname.endsWith('/options')) return Response.json(businessOptions());
    if (failRoute) return new Response('server failure detail', { status: 503 });
    if (url.pathname.endsWith('/asin')) return Response.json(businessMetrics(Object.fromEntries(url.searchParams)));
    const query = Object.fromEntries(url.searchParams);
    query.page = Number(query.page); query.pageSize = Number(query.pageSize);
    const data = { ...businessMetrics(query, 'advertising'), parent: {}, children: [], count: 0, total: 0, totals: {}, page: query.page, pageSize: query.pageSize };
    delete data.windows;
    if (query.level === 'campaign') data.queryEcho.campaignId = null;
    if (['campaign', 'adGroup'].includes(query.level)) Object.assign(data.queryEcho, { adGroupId: null, targetFamily: null, targetId: null });
    return Response.json(data);
  });
}
const stepTool = { name: 'step_probe', label: 'Step probe', description: 'Return ok without reading data.', parameters: { type: 'object', properties: {}, additionalProperties: false }, execute: async () => ({ content: [{ type: 'text', text: 'ok' }], details: {} }) };
function hangingFetch(_url, init) {
  return new Promise((_resolve, reject) => {
    const abort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (init.signal.aborted) abort(); else init.signal.addEventListener('abort', abort, { once: true });
  });
}

test('legacy models.json exposes normalized run limits in memory without migrating the file', t => {
  const dir = temp(t), f = configured(dir);
  const file = join(dir, 'models.json');
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  delete raw.runLimits;
  writeFileSync(file, JSON.stringify(raw));
  const settings = new SettingsStore(dir);
  assert.deepEqual(settings.public().runLimits, { maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: 600 });
  assert.deepEqual(settings.runLimits(), DEFAULT_RUN_LIMITS);
  assert.equal('runLimits' in JSON.parse(readFileSync(file, 'utf8')), false, 'reading must not write migrated limits');
});

test('settings roundtrip masks keys, keeps the revision, preserves omitted limits and rejects invalid ones', t => {
  const dir = temp(t), f = configured(dir);
  const first = f.settings.public();
  assert.deepEqual(first.runLimits, DEFAULT_RUN_LIMITS);
  assert.equal(first.channels[0].apiKey, undefined);
  assert.equal(first.channels[0].maskedKey, '••••••••');
  assert.equal(first.channels[0].hasKey, true);
  const wanted = { maxBusinessReads: 5, maxModelSteps: null, timeoutSeconds: 30 };
  const saved = f.settings.save({ ...first, runLimits: wanted });
  assert.deepEqual(saved.runLimits, wanted);
  assert.equal(saved.revision, first.revision + 1);
  assert.equal(saved.channels[0].maskedKey, '••••••••');
  assert.equal(f.settings.read().channels[0].apiKey, f.channel.apiKey);
  assert.deepEqual(f.settings.resolve(f.selection).selection, f.selection);
  // Omitting runLimits preserves the current effective values rather than resetting them.
  const preserved = f.settings.public();
  delete preserved.runLimits;
  const renamed = f.settings.save({ ...preserved, channels: preserved.channels.map(channel => ({ ...channel, apiKey: '', name: 'Renamed' })) });
  assert.deepEqual(renamed.runLimits, wanted);
  assert.equal(renamed.channels[0].apiKey, undefined);
  assert.equal(f.settings.read().channels[0].apiKey, f.channel.apiKey);
  // Both boundary shapes are valid; null disables that one limit only.
  const bounds = f.settings.save({ ...f.settings.public(), runLimits: { maxBusinessReads: 1, maxModelSteps: 1, timeoutSeconds: 1 } });
  assert.deepEqual(bounds.runLimits, { maxBusinessReads: 1, maxModelSteps: 1, timeoutSeconds: 1 });
  const disabled = f.settings.save({ ...f.settings.public(), runLimits: { maxBusinessReads: null, maxModelSteps: null, timeoutSeconds: null } });
  assert.deepEqual(disabled.runLimits, { maxBusinessReads: null, maxModelSteps: null, timeoutSeconds: null });
  const ceiling = f.settings.save({ ...f.settings.public(), runLimits: { maxBusinessReads: 10000, maxModelSteps: 1000, timeoutSeconds: 86400 } });
  assert.deepEqual(ceiling.runLimits, { maxBusinessReads: 10000, maxModelSteps: 1000, timeoutSeconds: 86400 });
  const before = f.settings.read();
  const base = f.settings.public();
  const good = { maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: 600 };
  const rejected = [null, [], {}, { maxBusinessReads: 5 }, { ...good, timeoutSeconds: 0 }, { ...good, timeoutSeconds: -1 }, { ...good, maxBusinessReads: 10001 }, { ...good, maxModelSteps: 1001 }, { ...good, timeoutSeconds: 86401 }, { ...good, maxModelSteps: 1.5 }, { ...good, maxBusinessReads: Number.NaN }, { ...good, maxModelSteps: '32' }, { ...good, maxBusinessReads: true }, { ...good, extra: 1 }];
  for (const runLimits of rejected) assert.throws(() => f.settings.save({ ...base, runLimits }), error => error.code === 'invalidInput');
  assert.throws(() => f.settings.save({ ...base, revision: base.revision - 1, runLimits: good }), error => error.code === 'settingsConflict');
  assert.deepEqual(f.settings.read().runLimits, before.runLimits);
  assert.equal(f.settings.read().revision, before.revision);
});

test('workspace read limit is the snapshot, rejects before request N+1, ignores bad parameters and supports null', async () => {
  const counter = { count: 0 }, saved = [];
  const tools = workbenchTools({ client: workbenchFixture(counter), saveEvidence: item => saved.push(item), maxReads: 2 });
  const catalog = JSON.parse((await tools[0].execute('catalog', {})).content[0].text);
  assert.equal(catalog.maxReads, 2);
  assert.equal(counter.count, 0, 'catalog is not a business read');
  for (const parametersJson of ['[]', '{"pageSize":51}', '{"sql":"select 1"}', '"text"']) {
    await assert.rejects(tools[1].execute('bad', { operation: 'sales_salesAnalysis', parametersJson }), error => error.code === 'invalidInput');
  }
  await assert.rejects(tools[1].execute('bad', { operation: 'unknown_operation', parametersJson: '{}' }), error => error.code === 'invalidInput');
  assert.equal(counter.count, 0, 'invalid parameters must not spend a read');
  const one = JSON.parse((await tools[1].execute('q1', { operation: 'sales_salesAnalysis', parametersJson: '{"pageSize":1}' })).content[0].text);
  assert.deepEqual([one.readsUsed, one.readsRemaining], [1, 1]);
  const two = JSON.parse((await tools[1].execute('q2', { operation: 'sales_salesAnalysis', parametersJson: '{"pageSize":1}' })).content[0].text);
  assert.deepEqual([two.readsUsed, two.readsRemaining], [2, 0]);
  await assert.rejects(tools[1].execute('q3', { operation: 'sales_salesAnalysis', parametersJson: '{"pageSize":1}' }), error => error.code === 'workbenchReadLimit' && error.message.includes('2'));
  assert.equal(counter.count, 2, 'the denied call must not reach business HTTP');
  assert.equal(saved.length, 2);
  const unlimitedCounter = { count: 0 };
  const unlimited = workbenchTools({ client: workbenchFixture(unlimitedCounter), saveEvidence: () => {}, maxReads: null });
  for (let index = 1; index <= 13; index++) {
    const page = JSON.parse((await unlimited[1].execute(`u${index}`, { operation: 'sales_salesAnalysis', parametersJson: '{"pageSize":1}' })).content[0].text);
    assert.deepEqual([page.readsUsed, page.readsRemaining], [index, null]);
  }
  assert.equal(unlimitedCounter.count, 13, 'more than twelve reads must be possible when the limit is disabled');
  assert.equal(JSON.parse((await unlimited[0].execute('catalog', {})).content[0].text).maxReads, null);
  assert.ok(workbenchPrompt(3).includes('每轮最多3次业务HTTP'));
  assert.ok(!workbenchPrompt(3).includes('12次'));
  assert.ok(workbenchPrompt(null).includes('不设应用级业务HTTP次数上限'));
  assert.ok(workbenchPrompt().includes('每轮最多60次业务HTTP'), 'the documented default prompt keeps the effective default');
});

test('ASIN read limit is the snapshot, failed HTTP still counts and invalid parameters do not', async () => {
  const counter = { count: 0 };
  const tools = businessTools({ client: businessFixture(counter), scope, saveEvidence: () => {}, maxReads: 2 });
  await assert.rejects(tools[0].execute('scope', { marketId: 'foreign' }), error => error.code === 'invalidInput');
  await assert.rejects(tools[2].execute('args', { level: 'campaign', pageSize: 51 }), error => error.code === 'invalidInput');
  assert.equal(counter.count, 0, 'rejected parameters must not spend a read');
  await tools[0].execute('overview', {});
  await tools[3].execute('ads', { level: 'campaign' });
  assert.equal(counter.count, 2);
  await assert.rejects(tools[3].execute('ads-again', { level: 'campaign' }), error => error.code === 'businessReadLimit' && error.message.includes('2'));
  assert.equal(counter.count, 2, 'the denied call must not reach business HTTP');
  const failing = { count: 0 };
  const limited = businessTools({ client: businessFixture(failing, true), scope, saveEvidence: () => {}, maxReads: 1 });
  await assert.rejects(limited[3].execute('ads', { level: 'campaign' }), error => error.code === 'businessUnavailable');
  assert.equal(failing.count, 1, 'an attempted business HTTP counts even when the endpoint fails');
  await assert.rejects(limited[3].execute('ads-again', { level: 'campaign' }), error => error.code === 'businessReadLimit' && error.message.includes('1'));
  assert.equal(failing.count, 1);
  const unlimited = businessTools({ client: businessFixture(counter), scope, saveEvidence: () => {}, maxReads: null });
  for (let index = 0; index < 13; index++) assert.ok((await unlimited[3].execute('a', { level: 'campaign' })).details.evidenceId);
  assert.equal(counter.count, 15, 'more than twelve actual ASIN advertising reads must succeed when unlimited');
});

test('each ordinary send snapshots limits for its tools and the real runner; config edits apply next send', async t => {
  const dir = temp(t), f = configured(dir);
  withLimits(f.settings, limits);
  const counter = { count: 0 }, seen = [], observed = [];
  const store = new SessionStore(dir, f.settings, async args => {
    seen.push({ maxSteps: args.maxSteps, timeoutMs: args.timeoutMs, maxReads: args.maxReads, tools: args.tools.map(tool => tool.name) });
    const query = args.tools.find(tool => tool.name === 'workbench_query');
    if (seen.length === 1) {
      // A newer configuration must not change the run already in flight.
      withLimits(f.settings, { maxBusinessReads: 2, maxModelSteps: null, timeoutSeconds: null });
      for (let index = 0; index < 7; index++) await query.execute('q', { operation: 'sales_salesAnalysis', parametersJson: '{"pageSize":1}' });
      const denied = await query.execute('q', { operation: 'sales_salesAnalysis', parametersJson: '{"pageSize":1}' }).then(() => null, error => error);
      observed.push({ reads: counter.count, denied: denied?.code, deniedMessage: denied?.message });
    }
    return { entries: [], text: 'ok', error: null };
  }, null, null, workbenchFixture(counter));
  const created = await store.create({ dataAccess: 'workspace' });
  await store.send(store.prepare(created.id, 'first'), () => {});
  await store.send(store.prepare(created.id, 'second'), () => {});
  const { timeoutMs, ...first } = seen[0];
  assert.deepEqual(first, { maxSteps: 3, maxReads: 7, tools: ['workbench_catalog', 'workbench_query'] });
  assert.ok(timeoutMs > 0 && timeoutMs <= 9000, 'absolute shared deadline includes preparation time');
  assert.equal(observed[0].reads, 7);
  assert.equal(observed[0].denied, 'businessReadLimit');
  assert.ok(observed[0].deniedMessage.includes('共享'));
  assert.deepEqual(seen[1], { maxSteps: null, timeoutMs: null, maxReads: 2, tools: ['workbench_catalog', 'workbench_query'] });
});

test('real Pi runs past eight provider steps when unlimited, enforces a finite step limit and applies the run timeout', async t => {
  const dir = temp(t), f = configured(dir);
  assert.equal(providerRequestTimeoutMs(null), 2147483647);
  assert.ok(providerRequestTimeoutMs(null) > 0, 'an unlimited run must not pass null/0 to the provider timeout');
  assert.equal(providerRequestTimeoutMs(1500), 1500);
  const longRun = async maxSteps => {
    let calls = 0;
    const result = await runPi({ ...f, cwd: dir, text: 'loop', tools: [stepTool], maxSteps, timeoutMs: null, fetch: async () => { calls++; return calls <= 9 ? completion('', 'step_probe') : completion('finished'); } });
    return { result, calls };
  };
  const unlimited = await longRun(null);
  assert.equal(unlimited.result.error, null);
  assert.equal(unlimited.result.text, 'finished');
  assert.equal(unlimited.result.steps, 10, 'ten actual provider invocations including tool rounds must be possible');
  assert.equal(unlimited.calls, 10);
  const configuredRun = await longRun(12);
  assert.equal(configuredRun.result.error, null);
  assert.equal(configuredRun.result.steps, 10);
  const limited = await runPi({ ...f, cwd: dir, text: 'loop', tools: [stepTool], maxSteps: 2, timeoutMs: null, fetch: async () => completion('', 'step_probe') });
  assert.equal(limited.error.code, 'stepLimit');
  assert.ok(limited.error.message.includes('2'), 'the step limit message states the effective value');
  const quiet = await runPi({ ...f, cwd: dir, text: 'quiet', maxSteps: null, timeoutMs: null, fetch: async () => completion('quiet') });
  assert.equal(quiet.error, null, 'null must not schedule an immediate application timeout');
  assert.equal(quiet.text, 'quiet');
  const started = Date.now();
  const timedOut = await runPi({ ...f, cwd: dir, text: 'slow', maxSteps: null, timeoutMs: 1000, fetch: hangingFetch });
  assert.equal(timedOut.error.code, 'requestTimeout');
  assert.ok(timedOut.error.message.includes('1秒'), 'the timeout message states the effective value');
  assert.ok(Date.now() - started < 5000);
});
test('stop still cancels an unlimited run and clears its listeners; probe and authoring keep independent caps', async t => {
  const dir = temp(t), f = configured(dir);
  const controller = new AbortController();
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  const running = runPi({ ...f, cwd: dir, text: 'stop me', maxSteps: null, timeoutMs: null, signal: controller.signal, fetch: async (_url, init) => { entered(); return hangingFetch(_url, init); } });
  await started;
  controller.abort();
  const stopped = await running;
  assert.equal(stopped.error.code, 'cancelled');
  const authoringArgs = [];
  const authoring = new AuthoringService(f.settings, async args => { authoringArgs.push(args); return { text: '{"reply":"ok","candidate":null}', error: null }; }, dir);
  const draft = await authoring.generate({ target: 'memories', selection: f.selection, messages: [{ role: 'user', content: 'draft this' }], context: '', confirmed: true });
  assert.deepEqual(draft, { reply: 'ok', candidate: null });
  assert.equal(authoringArgs[0].maxSteps, 1);
  assert.equal(authoringArgs[0].timeoutMs, 60000);
  assert.equal(authoringArgs[0].runLimits, undefined, 'authoring must not inherit ordinary run limits');
  let probeArgs = null;
  const key = 'c'.repeat(64);
  const { server } = createAgentServer({ directory: dir, internalKey: key, runner: async args => { probeArgs = args; return { error: null, text: 'probe ok', toolCallVerified: true }; } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}/api/agent`;
  const headers = { 'x-yfn-agent-key': key, 'content-type': 'application/json' };
  const probe = await fetch(`${base}/test`, { method: 'POST', headers, body: JSON.stringify({ selection: f.selection }) });
  assert.equal(probe.status, 200);
  assert.equal(probeArgs.probe, true);
  assert.equal(probeArgs.maxSteps, 4);
  assert.equal(probeArgs.timeoutMs, 60000);
  assert.equal(probeArgs.runLimits, undefined);
  const current = await (await fetch(`${base}/settings`, { headers })).json();
  assert.deepEqual(current.runLimits, DEFAULT_RUN_LIMITS);
  const updated = await (await fetch(`${base}/settings`, { method: 'PUT', headers, body: JSON.stringify({ ...current, runLimits: { maxBusinessReads: 4, maxModelSteps: null, timeoutSeconds: null } }) })).json();
  assert.deepEqual(updated.runLimits, { maxBusinessReads: 4, maxModelSteps: null, timeoutSeconds: null });
  assert.equal(JSON.stringify(updated).includes(f.channel.apiKey), false);
  const preserved = await (await fetch(`${base}/settings`, { method: 'PUT', headers, body: JSON.stringify({ ...updated, runLimits: undefined }) })).json();
  assert.deepEqual(preserved.runLimits, { maxBusinessReads: 4, maxModelSteps: null, timeoutSeconds: null });
  const partial = await fetch(`${base}/settings`, { method: 'PUT', headers, body: JSON.stringify({ ...preserved, runLimits: { maxBusinessReads: 4 } }) });
  assert.equal(partial.status, 400);
  assert.equal((await partial.json()).title, 'invalidInput');
  const stale = await fetch(`${base}/settings`, { method: 'PUT', headers, body: JSON.stringify({ ...preserved, revision: 1, runLimits: DEFAULT_RUN_LIMITS }) });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).title, 'settingsConflict');
});
