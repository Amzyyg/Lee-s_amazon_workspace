import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import { createAgentHandler } from './server.mjs';
import { loadSnapshot } from './research/snapshot.mjs';
import { listModels } from './pi.mjs';

const cookie = 'yfn_admin_session=' + 'a'.repeat(64);
const origin = 'https://work.example';
const selection = { channel: 'one', model: 'model' };
const streamProbe = { ...selection, kind: 'stream' };
const config = {
  localKey: 'transport', origin, port: 9000,
  channels: [{ id: 'one', api: 'openai-responses', baseUrl: 'https://relay.example',
    apiKey: 'provider', models: [{ id: 'model', reasoning: false }] }]
};

test('internal data uses the Agent login and same-origin gates and can read without Jijia', async () => {
  const f = fixture();
  const root = '/internal-data';
  const options = await f.request(root + '/options');
  assert.equal(options.status, 200);
  assert.equal(options.json.jijia.state, 'unconfigured');
  assert.equal(f.checks.length, 1);
  const request = { source: 'internal', capabilityId: 'inventory_aging@1', revision: '1', params: {} };
  assert.equal((await f.request(root + '/options', undefined, { cookie: '' })).status, 401);
  assert.equal((await f.request(root + '/query', request, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await f.request(root + '/query', { ...request, revision: 'old' })).status, 409);
  assert.equal((await f.request(root + '/query', { ...request, capabilityId: 'unknown@1' })).status, 403);
  assert.equal((await f.request(root + '/query', { ...request, extra: true })).status, 400);
  assert.equal((await f.request(root + '/discover', { module: 'store' })).status, 503);
  f.packageRead = () => Response.json({ rowCount: 0, asOf: '2020-06-01', completeness: 'complete' });
  const result = await f.request(root + '/query', request);
  assert.equal(result.status, 200);
  assert.equal(result.json.state, 'incomplete');
  assert.equal(result.json.asOf, '2020-06-01');
  assert.deepEqual(result.json.rows, []);
  assert.match(result.json.gaps.join(' '), /早于上海昨日/);
  f.packageRead = () => {
    f.auth = 401;
    return Response.json({ rowCount: 0, completeness: 'complete' });
  };
  const revoked = await f.request(root + '/query', request);
  assert.equal(revoked.status, 401);
  assert.equal(revoked.json.error.code, 'loginRequired');
  assert.equal(Object.hasOwn(revoked.json, 'rows'), false);
});

test('internal data uses the shared slots and cancels work when the client disconnects', async () => {
  const f = fixture();
  const reads = [];
  f.packageRead = (_url, { signal }) => {
    const pending = Promise.withResolvers();
    signal.addEventListener('abort', () => pending.reject(signal.reason), { once: true });
    reads.push({ signal, pending, response: f.response });
    return pending.promise;
  };
  const body = { source: 'internal', capabilityId: 'inventory_aging@1', revision: '1', params: {} };
  const path = '/internal-data/query';
  const first = f.request(path, body);
  await setImmediate();
  const second = f.request(path, body);
  await setImmediate();
  assert.equal((await f.request(path, body)).status, 429);
  reads[0].response.emit('close');
  assert.equal(reads[0].signal.aborted, true);
  assert.equal((await first).text, '');
  const replacement = f.request(path, body);
  await setImmediate();
  assert.equal(reads.length, 3);
  reads.slice(1).forEach(({ pending }) => pending.resolve(Response.json({ rowCount: 0, completeness: 'empty' })));
  for (const result of await Promise.all([second, replacement])) {
    assert.equal(result.status, 200);
    assert.equal(result.json.state, 'empty');
  }
});

test('W1c 换账号后最终鉴权拦截积加查询与发现，内部库仍返回', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'agent-jijia-reply-race-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const tool = { name: 'post_purchase_store_inventory_page', description: 'fixture account catalog',
    inputSchema: { type: 'object', properties: {
      page: { type: 'integer' }, pagesize: { type: 'integer' }, filterQuantity: { type: 'boolean' },
      ...Object.fromEntries(['asinList', 'mskuList', 'skuList'].map(id => [id, { type: 'array', items: { type: 'string' } }])),
    } },
  };
  let gate;
  const f = fixture({ settingsDirectory: directory }, (settings, dependencies) => createAgentHandler(settings, {
    ...dependencies,
    async fetchImpl(url, options) {
      if (gate && new URL(url).pathname === '/api/auth/verify' && ++gate.count === 3) {
        const { waiting, resume } = gate;
        gate = undefined;
        waiting.resolve();
        await resume.promise;
      }
      return dependencies.fetchImpl(url, options);
    },
    async jijiaFetch(url, options) {
      if (!url.includes('/gerp-store/')) return new Response(null, { status: 403 });
      const { id, method } = JSON.parse(options.body);
      const reply = result => Response.json({ jsonrpc: '2.0', id, result });
      if (method === 'initialize') return reply({ protocolVersion: '2025-11-25', capabilities: { tools: {} } });
      if (method === 'notifications/initialized') return new Response(null, { status: 202 });
      if (method === 'tools/list') return reply({ tools: [tool] });
      return reply({ structuredContent: { rows: [{ warehouseId: 'old-account-warehouse' }], total: 1 } });
    },
  }));
  f.packageRead = () => Response.json({ rowCount: 0, asOf: '2020-06-01', completeness: 'complete' });
  const settings = '/jijia/settings';
  const save = async index => {
    const revision = (await f.request(settings)).json.revision;
    assert.equal((await f.request(settings, { op: 'save', revision,
      appId: 'synthetic-jijia-id-' + index, appKey: 'synthetic-jijia-key-' + index })).status, 200);
  };
  await save(0);
  const { jijia } = (await f.request('/internal-data/options')).json;
  const [inventory] = jijia.capabilities;
  assert.equal(inventory.id, 'product-inventory');
  const requests = [
    ['/query', { source: 'jijia', capabilityId: inventory.id, revision: inventory.revision, params: {} }, 409],
    ['/discover', { module: 'store' }, 409],
    ['/query', { source: 'internal', capabilityId: 'inventory_aging@1', revision: '1', params: {} }, 200],
  ];
  const outcomes = [];
  for (const [index, [path, body, status]] of requests.entries()) {
    const waiting = Promise.withResolvers();
    const resume = Promise.withResolvers();
    gate = { waiting, resume, count: 0 };
    const pending = f.request('/internal-data' + path, body);
    await Promise.race([waiting.promise, pending.then(() => assert.fail('最终鉴权应暂停'))]);
    try { await save(index + 1); } finally { resume.resolve(); }
    const result = await pending;
    outcomes.push([result.status, result.json.error?.code ?? result.json.source]);
    if (status === 409 && result.status === 409) assert.deepEqual(Object.keys(result.json), ['error']);
  }
  assert.deepEqual(outcomes, [[409, 'revisionConflict'], [409, 'revisionConflict'], [200, 'internal']]);
});

test('Jijia settings enforces login, same origin, revision, request shape and storage availability', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'agent-jijia-api-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = '/jijia/settings';
  const f = fixture({ settingsDirectory: directory }, (settings, dependencies) => createAgentHandler(settings, {
    ...dependencies, jijiaFetch(_url, options) {
      return new Response(options.headers['X-App-Key'], { status: 403 });
    },
  }));
  const draft = { op: 'save', revision: 0, appId: 'account-fixture-id', appKey: 'account-fixture-key' };
  assert.equal((await f.request(path)).json.state, 'unconfigured');
  assert.equal((await f.request(path, undefined, { cookie: '' })).json.error.code, 'loginRequired');
  assert.equal((await f.request(path, draft, { origin: 'https://other.example' })).json.error.code, 'originRejected');
  assert.equal((await f.request(path, { ...draft, extra: true })).json.error.code, 'invalidRequest');
  assert.equal((await f.request(path, draft, { 'content-type': 'text/plain' })).status, 400);
  assert.equal((await f.request(path, { ...draft, appKey: 'invalid key' })).status, 422);
  assert.equal((await f.request(path, { ...draft, revision: 1 })).status, 409);
  const saved = await f.request(path, draft);
  assert.equal(saved.status, 200);
  assert.equal(saved.json.revision, 2);
  assert.equal(saved.json.state, 'unavailable');
  assert.equal(saved.json.lastCheck.status, 'failed');
  assert.equal(saved.json.lastCheck.code, 'upstreamFailed');
  assert.deepEqual(saved.json.tools.map(tool => tool.status), ['error', 'error']);
  assert.doesNotMatch(saved.text, /account-fixture-(id|key)/);
  f.auth = 'offline';
  assert.equal((await f.request(path, { op: 'clear', revision: saved.json.revision })).json.error.code, 'authUnavailable');
  f.auth = 204;
  assert.equal((await f.request(path)).json.source, 'page');
  assert.equal((await fixture().request(path, draft)).json.error.code, 'settingsUnavailable');
  const cleared = await f.request(path, { op: 'clear', revision: saved.json.revision });
  assert.equal(cleared.json.revision, 3);
  assert.equal(cleared.json.source, 'none');
});

test('Jijia checks reserve shared slots, abort on disconnect, and verify login before pinning', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'agent-jijia-abort-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const calls = [];
  let blocked = true;
  const f = fixture({ settingsDirectory: directory }, (settings, dependencies) => createAgentHandler(settings, {
    ...dependencies, async jijiaFetch(_url, options) {
      const { id, method } = JSON.parse(options.body);
      if (blocked) {
        const job = Promise.withResolvers();
        options.signal.addEventListener('abort', () => job.reject(options.signal.reason), { once: true });
        calls.push({ signal: options.signal, res: f.response });
        return job.promise;
      }
      if (method === 'initialize') {
        return Response.json({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-11-25', capabilities: { tools: {} } } });
      }
      if (method === 'notifications/initialized') return new Response(null, { status: 202 });
      f.auth = 401;
      return Response.json({ jsonrpc: '2.0', id, result: { tools: [] } });
    },
  }));
  const path = '/jijia/settings';
  const pending = f.request(path, { op: 'save', revision: 0, appId: 'offline-page-id', appKey: 'offline-page-key' });
  await setImmediate();
  const revision = (await f.request(path)).json.revision;
  const next = f.request(path, { op: 'check', revision });
  await setImmediate();
  const copies = [...new Set(calls.map(call => call.res))];
  assert.equal(copies.length, 2);
  assert.equal((await f.request(path, { op: 'clear', revision })).json.error.code, 'turnLimit');
  for (const res of copies) res.emit('close');
  assert.ok(calls.every(call => call.signal.aborted));
  assert.deepEqual((await Promise.all([pending, next])).map(result => result.text), ['', '']);
  blocked = false;
  assert.equal((await f.request(path, { op: 'check', revision })).json.error.code, 'loginRequired');
  f.auth = 204;
  assert.ok((await f.request(path)).json.tools.every(tool => tool.status === 'unchecked'));
});

function fixture(overrides = {}, create = createAgentHandler) {
  const state = { auth: 204, checks: [], turns: [], vocRequests: [] };
  const handler = create({ ...config, ...overrides }, {
    listModels,
    getResearchSnapshot: async () => ({ market: 'UK', category: { demand: { sources: [] } } }),
    async fetchImpl(url, options) {
      state.checks.push({ url, headers: options.headers });
      if (state.modelCatalog && new URL(url).pathname.endsWith('/models')) return state.modelCatalog(url, options);
      if (String(url).startsWith('http://127.0.0.1:5080/api/operations/voc/')) {
        state.vocRequests.push({ url: String(url), options });
        return state.vocApi ? state.vocApi(new URL(url).pathname.split('/').at(-1)) : state.vocResponse;
      }
      if (state.packageRead && new URL(url).pathname !== '/api/auth/verify') return state.packageRead(new URL(url), options);
      if (state.auth === 'offline') throw new Error('transport');
      return { status: typeof state.auth === 'function' ? state.auth(options.headers.Cookie) : state.auth };
    },
    probe: options => state.probe(options),
    async runTurn(options) {
      const job = Promise.withResolvers();
      state.turns.push({ ...options, finish: job.resolve, fail: job.reject });
      options.signal.addEventListener('abort', () => job.reject(new Error('provider')));
      return job.promise;
    }
  });

  state.request = async (path, body, headers) => {
    const req = Readable.from(body?.[Symbol.asyncIterator] ? body : body ? [Buffer.from(JSON.stringify(body))] : []);
    req.method = body ? 'POST' : 'GET';
    req.url = '/api/agent/v2' + path;
    req.headers = { cookie: 'other=ignored; ' + cookie, origin, 'content-type': 'application/json', ...headers };
    const res = Object.assign(new EventEmitter(), {
      headers: {}, text: '',
      setHeader(key, value) { this.headers[key] = value; },
      writeHead(status, values) { this.status = status; Object.assign(this.headers, values); },
      flushHeaders() { this.headersSent = true; },
      write(value) { this.text += value; return true; },
      end(value = '') { this.write(value); this.writableEnded = true; this.emit('close'); }
    });
    state.response = res;
    await handler(req, res);
    assert.equal(res.headers['Cache-Control'], 'no-store');
    const secretPattern = path === '/packages/sources'
      ? /"transport"|"provider"|yfn_admin_session|broker-fixture\.sock|fixture-key/
      : /transport|provider|yfn_admin_session|broker-fixture\.sock|fixture-key/;
    assert.doesNotMatch(res.text.replaceAll('"providerId":', ''), secretPattern);
    if (path !== '/channels') assert.doesNotMatch(res.text, /relay\.example|updated\.example/);
    if (res.headers['Content-Type']?.startsWith('application/json')) res.json = JSON.parse(res.text);
    return res;
  };
  return state;
}

test('verify uses the isolated cookie and local transport key, writes require exact origin', async () => {
  const f = fixture();
  assert.equal((await f.request('/models', null, { cookie: cookie + '; ' + cookie })).status, 401);
  assert.deepEqual((await f.request('/models')).json.models, [
    { ...selection, ready: true, api: 'openai-responses', reasoning: false }
  ]);
  assert.deepEqual(f.checks[0], { url: 'http://127.0.0.1:5080/api/auth/verify',
    headers: { Cookie: cookie, 'X-Yfn-Local-Key': config.localKey } });
  for (const headers of [{ origin: undefined }, { origin: origin + '.evil' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await f.request('/probe', streamProbe, headers)).status, 403);
  }
  assert.equal((await f.request('/probe', { ...streamProbe, apiKey: 'web' })).status, 400);
  f.auth = 401;
  assert.equal((await f.request('/models')).status, 401);
  f.auth = 'offline';
  assert.equal((await f.request('/probe', streamProbe)).status, 503);
  assert.equal(f.checks.length, 8);
});

const packagesPath = '/packages';
const sampleDate = '2024-02-01T04:30:00Z';

function packageFixtureDirectory(t) {
  const base = realpathSync(tmpdir());
  const directory = realpathSync(mkdtempSync(join(base, 'mounted-packages-')));
  assert.equal(dirname(directory), base);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function packageExample(name) {
  return JSON.parse(readFileSync(new URL('./packages/examples/' + name + '.json', import.meta.url), 'utf8'));
}

function sampleBusinessData(url, options) {
  assert.equal(url.origin, 'http://127.0.0.1:5080');
  assert.equal(options.headers.Cookie, cookie);
  assert.equal(options.headers['X-Yfn-Local-Key'], config.localKey);
  assert.equal(options.redirect, 'error');
  if (url.pathname === '/api/inventory/aging') {
    return Response.json({
      asOf: sampleDate, completeness: 'complete',
      summary: { sellingQuantity: { value: '800.25' }, over90Ratio: '0.2' },
      buckets: [
        { key: 'age0To30', minDays: 0, maxDays: 30, quantity: { value: '300.25', missingRows: 0 } },
        { key: 'ageOver180', minDays: 181, maxDays: null, quantity: { value: '160.05', missingRows: 0 } },
      ],
      extra: 'fixture-key',
    });
  }
  assert.equal(url.pathname, '/api/sales/order-time/query');
  assert.equal(JSON.parse(options.body).weeks, 8);
  return Response.json({
    asOf: sampleDate, coverage: { state: 'unknown', verifiedThrough: null },
    current: { total: { orders: 42 }, missingHour: { orders: 2 },
      byHour: Array.from({ length: 24 }, (_, hour) => ({ orders: hour === 7 ? 40 : 0 })),
      period: { start: '2023-12-07', end: '2024-01-31', calendarDays: 56 } },
  });
}

async function packageRevision(f) {
  return (await f.request(packagesPath)).json.revision;
}

async function waitForPackageRun(f, id, desired = ['done', 'partial', 'failed', 'stopped', 'interrupted']) {
  let current;
  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await f.request(packagesPath + '/runs/' + id);
    assert.equal(response.status, 200);
    current = response.json.run;
    if (desired.includes(current.state)) return current;
    await setImmediate();
  }
  assert.fail('Unexpected package run state: ' + current?.state);
}

async function savePackage(f, manifest) {
  const revision = await packageRevision(f);
  const saved = await f.request(packagesPath + '/drafts', { revision, manifest });
  assert.equal(saved.status, 200);
  return saved.json;
}

async function packageTrial(f, manifest, inputs) {
  const revision = await packageRevision(f);
  const accepted = await f.request(packagesPath + '/' + manifest.id + '/trial', { revision, version: manifest.version, inputs });
  assert.equal(accepted.status, 202);
  return waitForPackageRun(f, accepted.json.run.id);
}

async function enablePackage(f, manifest, trial) {
  const revision = await packageRevision(f);
  const response = await f.request(packagesPath + '/' + manifest.id + '/enable',
    { revision, version: manifest.version, trialRunId: trial.id, acceptAdded: true });
  assert.equal(response.status, 200);
  return response.json;
}

async function normalPackageRun(f, manifest, inputs, headers) {
  const response = await f.request(packagesPath + '/' + manifest.id + '/run', { version: manifest.version, inputs }, headers);
  assert.equal(response.status, 202);
  return response.json.run;
}

test('real package routes inventory and order examples through trial, enable, run and reload', async t => {
  const directory = packageFixtureDirectory(t);
  const staleWarning = '本次读取的快照早于昨天';
  let externalCalls = 0;
  const f = fixture({ settingsDirectory: directory }, (settings, dependencies) => createAgentHandler(settings, {
    ...dependencies,
    mcpRequest() { externalCalls++; throw new Error('unexpected broker'); },
    runTurn() { externalCalls++; throw new Error('unexpected turn'); },
  }));
  const reads = [];
  let failRead = true;
  f.packageRead = (url, options) => {
    reads.push(url.pathname);
    if (failRead) return Response.json({ error: 'fixture-key' }, { status: 502 });
    return sampleBusinessData(url, options);
  };
  const initial = (await f.request(packagesPath)).json;
  assert.equal(initial.management, 'login');
  assert.equal(initial.writable, true);
  assert.deepEqual(initial.examples.map(example => example.id), ['inventory-aging', 'order-time']);
  const list = (await f.request(packagesPath + '/sources')).json.sources;
  assert.equal(list.length, 27);
  assert(list.every(source => source.asOf === null && source.availability === 'unknown'));
  const history = list.find(source => source.id === 'buyer_voice_daily');
  assert(history.fields.some(field => field.id === 'rows[].scopeId'));
  assert.equal(reads.length, 0);

  const aging = initial.examples[0];
  const order = initial.examples[1];
  const preview = await f.request(packagesPath + '/validate', { manifest: aging });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.revision, initial.revision);
  assert(preview.json.version.added[0].includes('inventory_aging@1'));
  assert.equal(existsSync(join(directory, 'packages', 'index.json')), false);
  await savePackage(f, aging);
  const failed = await packageTrial(f, aging, {});
  assert.equal(failed.state, 'failed');
  assert.equal(failed.steps[0].state, 'failed');
  assert.equal(failed.report.blocks[0].rows[0][0], null);
  const denied = await f.request(packagesPath + '/inventory-aging/enable', {
    revision: await packageRevision(f), version: 1, trialRunId: failed.id, acceptAdded: true,
  });
  assert.equal(denied.json.error.code, 'packageTrialRequired');
  failRead = false;

  const saved = [];
  for (const [manifest, inputs, expected] of [[aging, { shop: 'AZ12' }, '800.25'], [order, { weeks: 8 }, 42]]) {
    if (manifest === order) await savePackage(f, order);
    const trial = await packageTrial(f, manifest, inputs);
    assert.equal(trial.state, manifest === order ? 'partial' : 'done');
    assert.equal(trial.report.blocks[0].rows[0][0], expected);
    assert.equal(trial.gaps.includes(staleWarning), manifest === aging);
    const enabled = await enablePackage(f, manifest, trial);
    const version = enabled.packages.find(pkg => pkg.id === manifest.id).versions[0];
    assert.equal(version.trialRunId, trial.id);
    assert.deepEqual(version.delayed, manifest === aging ? ['inventory_aging@1'] : []);
    const normal = await normalPackageRun(f, manifest, inputs);
    const completed = await waitForPackageRun(f, normal.id);
    assert.equal(completed.report.blocks[0].asOf, sampleDate);
    assert.equal(completed.report.blocks[0].rows[0][0], expected);
    assert.equal(completed.report.blocks[0].stepId, completed.steps[0].id);
    assert.equal(completed.report.blocks[0].gaps.includes(staleWarning), manifest === aging);
    if (manifest === aging) {
      assert.equal(completed.report.blocks[0].title, '在售库存（可用加预留）');
      assert.deepEqual(completed.report.blocks[1].rows[1], ['超过 180 天', '160.05']);
    } else {
      assert.deepEqual(completed.report.blocks[1].rows[7], [7, 40]);
    }
    saved.push(completed);
  }
  const sources = (await f.request(packagesPath + '/sources')).json.sources;
  for (const sample of ['inventory_aging', 'order_time']) {
    const source = sources.find(item => item.id === sample);
    assert.equal(source.asOf, sampleDate);
    assert.equal(source.availability, sample === 'inventory_aging' ? 'delayed' : 'observed');
  }
  assert.equal(reads.length, 5);
  assert.equal(externalCalls, 0);

  const persisted = readFileSync(join(directory, 'packages', 'index.json'), 'utf8');
  assert.doesNotMatch(persisted, /fixture-key|transport|yfn_admin_session|a{64}/);
  const reopened = fixture({ settingsDirectory: directory });
  const listed = (await reopened.request(packagesPath + '/runs')).json.runs;
  assert.deepEqual(new Set(listed.map(run => run.id)), new Set(saved.map(run => run.id)));
  assert(listed.every(run => run.mode === 'run' && !Object.hasOwn(run, 'report')));
  const reloaded = await waitForPackageRun(reopened, saved[1].id);
  assert.deepEqual(reloaded.report, saved[1].report);
  const isolated = fixture({ settingsDirectory: packageFixtureDirectory(t) });
  assert.deepEqual((await isolated.request(packagesPath + '/runs')).json.runs, []);
  assert.equal((await isolated.request(packagesPath + '/runs/' + saved[1].id)).status, 404);
});

test('package routes enforce login, origin, exact fields and scoped body limits', async t => {
  const directory = packageFixtureDirectory(t);
  const f = fixture({ settingsDirectory: directory });
  const aging = packageExample('inventory-aging');
  const validate = packagesPath + '/validate';
  const drafts = packagesPath + '/drafts';
  assert.equal((await f.request(packagesPath, null, { cookie: '' })).json.error.code, 'loginRequired');
  assert.equal((await f.request(validate, { manifest: aging }, { origin: 'https://other.example' })).status, 403);
  assert.equal((await f.request(validate, { manifest: aging }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  async function* revokedBody() {
    f.auth = 401;
    yield Buffer.from(JSON.stringify({ manifest: aging }));
  }
  assert.equal((await f.request(validate, revokedBody())).json.error.code, 'loginRequired');
  f.auth = 204;
  assert.equal((await f.request(validate, { manifest: aging }, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await f.request(validate, { manifest: aging, managementPasscode: 'extra' })).status, 400);
  assert.equal((await f.request(drafts, { revision: 0, manifest: aging, paid: true })).status, 400);
  assert.equal((await f.request(packagesPath + '/%2e%2e/run', { version: 1, inputs: {} })).status, 404);
  assert.equal((await f.request(packagesPath + '/runs/../stop', {})).status, 404);
  const paid = structuredClone(aging);
  paid.steps[0].dataset = { id: 'mcp', version: 1 };
  assert.equal((await f.request(validate, { manifest: paid })).json.error.code, 'invalidManifest');

  const warehouseIds = [...Array(30).fill('仓'.repeat(160)), ''];
  const large = {
    ...aging, id: 'large-package', inputs: [], steps: [{
      id: 'stock', title: '按仓库读取库存', dataset: { id: 'domestic_inventory_skus', version: 1 },
      params: { warehouseIds }, fields: ['rows[].warehouseCount'],
    }],
    blocks: [{ type: 'table', title: '仓库数量', stepId: 'stock', fields: ['rows[].warehouseCount'] }],
  };
  const remaining = 15360 - Buffer.byteLength(JSON.stringify(large));
  assert(remaining > 0);
  warehouseIds[30] = '仓'.repeat(Math.floor(remaining / 3)) + 'A'.repeat(remaining % 3);
  const compact = JSON.stringify(large);
  assert.equal(Buffer.byteLength(compact), 15360);
  assert(compact.length < 15360);
  async function* padded(body, bytes) {
    const json = Buffer.from(JSON.stringify(body));
    yield json;
    yield Buffer.alloc(bytes - json.length, 0x20);
  }
  assert.equal((await f.request(validate, padded({ manifest: large }, 16384))).status, 200);
  assert.equal((await f.request(drafts, padded({ revision: 0, manifest: large }, 16384))).status, 200);
  assert.equal((await f.request(drafts, { revision: 0, manifest: large })).json.error.code, 'packagesConflict');
  assert.equal((await f.request(drafts, { revision: await packageRevision(f), manifest: large })).json.error.code, 'packageVersionExists');
  const revision = await packageRevision(f);
  assert.equal((await f.request(validate, padded({ manifest: large }, 16385))).status, 413);
  assert.equal((await f.request(drafts, padded({ revision, manifest: large }, 16385))).status, 413);
  const tooLarge = structuredClone(large);
  tooLarge.steps[0].params.warehouseIds[30] += 'A';
  assert.equal(Buffer.byteLength(JSON.stringify(tooLarge)), 15361);
  assert.equal((await f.request(validate, { manifest: tooLarge })).json.error.code, 'invalidManifest');
  assert.equal((await f.request(drafts, { revision, manifest: tooLarge })).json.error.code, 'invalidManifest');
  assert.equal((await f.request(packagesPath + '/large-package/run', { inputs: { pad: 'x'.repeat(17000) } })).status, 413);
  assert(f.checks.every(check => new URL(check.url).pathname === '/api/auth/verify'));
});

test('package runs pin versions and share FIFO slots with existing routes through stop and rollback', async t => {
  const f = fixture({ settingsDirectory: packageFixtureDirectory(t) });
  f.packageRead = sampleBusinessData;
  const aging = packageExample('inventory-aging');
  await savePackage(f, aging);
  await enablePackage(f, aging, await packageTrial(f, aging, {}));
  const newer = structuredClone(aging);
  newer.version = 2;
  newer.steps[0].fields.push('summary.over90Ratio');
  newer.steps[0].params.region = 'EU';
  newer.blocks.push({ type: 'metric', title: '超过九十天的比例', stepId: 'snapshot', fields: ['summary.over90Ratio'] });
  const saved = await savePackage(f, newer);
  assert.match(saved.packages[0].versions[0].added.join(''), /summary\.over90Ratio/);
  assert.match(saved.packages[0].versions[0].added.join(''), /"region":"EU"/);
  const previousRevision = saved.revision;
  const upgrade = await packageTrial(f, newer, {});
  const enable = { revision: await packageRevision(f), version: 2, trialRunId: upgrade.id, acceptAdded: true };
  assert.equal((await f.request(packagesPath + '/inventory-aging/enable', { ...enable, revision: previousRevision }))
    .json.error.code, 'packagesConflict');
  assert.equal((await f.request(packagesPath + '/inventory-aging/enable', { ...enable, acceptAdded: false })).status, 400);

  const pending = [];
  f.probe = () => {
    const probe = Promise.withResolvers();
    pending.push(probe);
    return probe.promise;
  };
  const probes = [f.request('/probe', streamProbe), f.request('/probe', streamProbe)];
  const calls = [];
  let releaseRead;
  f.packageRead = (url, options) => {
    calls.push(url.searchParams.get('region'));
    if (calls.length > 1) return sampleBusinessData(url, options);
    const read = Promise.withResolvers();
    releaseRead = () => read.resolve(sampleBusinessData(url, options));
    options.signal.addEventListener('abort', () => read.reject(new Error('stopped')), { once: true });
    return read.promise;
  };

  try {
    await setImmediate();
    assert.equal(pending.length, 2);
    const pinned = await normalPackageRun(f, aging, { region: 'UK' });
    assert.equal(pinned.queuePosition, 1);
    await enablePackage(f, newer, upgrade);
    assert.equal((await f.request(packagesPath + '/inventory-aging/run', { version: 1, inputs: {} }))
      .json.error.code, 'packageInactive');
    const cancelled = await normalPackageRun(f, newer, {});
    assert.equal(cancelled.queuePosition, 2);
    const trailing = await normalPackageRun(f, newer, {});
    assert.equal(trailing.queuePosition, 3);
    assert.equal((await f.request(packagesPath + '/runs/' + cancelled.id + '/stop', {})).json.run.state, 'stopped');
    assert.equal((await f.request(packagesPath + '/runs/' + trailing.id)).json.run.queuePosition, 2);
    assert.deepEqual((await f.request('/console')).json.running, { active: 2, limit: 2, queued: 2 });
    assert.deepEqual(calls, []);

    pending[0].resolve({ ok: true, latencyMs: 1 });
    await probes[0];
    const executing = await waitForPackageRun(f, pinned.id, ['running']);
    assert.equal(executing.version, 1);
    assert.equal(executing.steps[0].state, 'running');
    assert.deepEqual(calls, ['UK']);
    assert.equal((await f.request(packagesPath + '/runs/' + pinned.id + '/stop', {})).json.run.state, 'stopped');
    const completed = await waitForPackageRun(f, trailing.id);
    assert.equal(completed.version, 2);
    assert.deepEqual(calls, ['UK', 'EU']);
    assert.equal(completed.report.blocks.at(-1).rows[0][0], '0.2');

    assert.equal((await f.request(packagesPath + '/inventory-aging/disable', { revision: await packageRevision(f) }))
      .json.packages[0].activeVersion, null);
    assert.equal((await f.request(packagesPath + '/inventory-aging/run', { version: 2, inputs: {} })).status, 409);
    assert.equal((await f.request(packagesPath + '/inventory-aging/rollback', {
      revision: await packageRevision(f), version: 1, acceptAdded: true,
    })).json.packages[0].activeVersion, 1);
  } finally {
    pending.forEach(probe => probe.resolve({ ok: true, latencyMs: 1 }));
    releaseRead?.();
    await Promise.all(probes);
  }
  assert.deepEqual((await f.request('/console')).json.running, { active: 0, limit: 2, queued: 0 });
});

test('package session revocation stops a running read and removes its queued peer', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = fixture({ settingsDirectory: packageFixtureDirectory(t) });
  f.packageRead = sampleBusinessData;
  const aging = packageExample('inventory-aging');
  await savePackage(f, aging);
  await enablePackage(f, aging, await packageTrial(f, aging, {}));

  const revokedCookie = 'yfn_admin_session=' + 'b'.repeat(64);
  const queuedCookie = 'yfn_admin_session=' + 'c'.repeat(64);
  const pending = new Map();
  f.packageRead = (url, options) => {
    const read = Promise.withResolvers();
    pending.set(options.headers.Cookie, () => read.resolve(sampleBusinessData(url, {
      ...options, headers: { ...options.headers, Cookie: cookie },
    })));
    options.signal.addEventListener('abort', () => read.reject(new Error('revoked')), { once: true });
    return read.promise;
  };
  try {
    const safe = await normalPackageRun(f, aging, {});
    const revoked = await normalPackageRun(f, aging, {}, { cookie: revokedCookie });
    const queued = await normalPackageRun(f, aging, {}, { cookie: queuedCookie });
    assert.equal(queued.queuePosition, 1);
    assert.equal(pending.size, 2);
    f.auth = value => value === cookie ? 204 : 401;
    t.mock.timers.tick(10000);
    assert.equal((await waitForPackageRun(f, revoked.id)).state, 'failed');
    assert.match((await waitForPackageRun(f, queued.id)).error, /登录已失效/);
    assert.equal(pending.has(queuedCookie), false);
    assert.deepEqual((await f.request('/console')).json.running, { active: 1, limit: 2, queued: 0 });
    pending.get(cookie)();
    assert.equal((await waitForPackageRun(f, safe.id)).report.blocks[0].rows[0][0], '800.25');
    assert.deepEqual((await f.request('/console')).json.running, { active: 0, limit: 2, queued: 0 });
  } finally {
    pending.forEach(release => release());
  }
});

test('package routes keep configured and rotated channel keys out of responses and reports', async t => {
  const directory = packageFixtureDirectory(t);
  const firstKey = 'sample-access-123';
  const updatedKey = 'rotated-access-456';
  const keys = [firstKey, updatedKey];
  const f = fixture({ settingsDirectory: directory, channels: [{ ...config.channels[0], apiKey: firstKey }] });
  const manifest = {
    ...packageExample('inventory-aging'), id: 'key-guard-test',
    inputs: [{ id: 'source', label: '来源账号', type: 'string' }],
    steps: [{
      id: 'stock', title: '按来源读取库存', dataset: { id: 'domestic_inventory_skus', version: 1 },
      params: { sourceAccount: { input: 'source' } }, fields: ['rows[].sku', 'rows[].warehouseCount'],
    }],
    blocks: [{ type: 'table', title: '库存明细', stepId: 'stock', fields: ['rows[].sku', 'rows[].warehouseCount'] }],
  };
  const base = packagesPath + '/' + manifest.id;
  const validate = packagesPath + '/validate';
  const drafts = packagesPath + '/drafts';
  function safe(response) {
    for (const key of keys) assert(!response.text.includes(key));
    return response;
  }
  async function rejectTitle(key) {
    const unsafe = { ...manifest, title: '库存 ' + key };
    const preview = safe(await f.request(validate, { manifest: unsafe }));
    assert.equal(preview.status, 400);
    assert.equal(preview.json.error.code, 'invalidInputs');
    const draft = safe(await f.request(drafts, { revision: await packageRevision(f), manifest: unsafe }));
    assert.equal(draft.status, 400);
    assert.equal(draft.json.error.code, 'invalidInputs');
  }

  await rejectTitle(firstKey);
  await savePackage(f, manifest);
  const revision = await packageRevision(f);
  const blocked = safe(await f.request(base + '/trial', { revision, version: 1, inputs: { source: firstKey } }));
  assert.equal(blocked.status, 400);
  assert.equal(blocked.json.error.code, 'invalidInputs');

  const pending = Promise.withResolvers();
  let reads = 0;
  f.packageRead = (url, options) => {
    reads++;
    assert.equal(url.pathname, '/api/inventory/domestic/skus');
    assert.equal(JSON.parse(options.body).sourceAccount, 'sample-account');
    return pending.promise;
  };
  const accepted = safe(await f.request(base + '/trial', { revision, version: 1, inputs: { source: 'sample-account' } }));
  assert.equal(accepted.status, 202);
  assert.equal(reads, 1);
  const trialId = accepted.json.run.id;
  try {
    const changed = safe(await f.request('/channels', {
      revision: 0, op: 'updateChannel', channelId: 'one', patch: { key: updatedKey },
    }));
    assert.equal(changed.status, 200);
  } finally {
    pending.resolve(Response.json({
      asOf: sampleDate, completeness: 'complete',
      rows: [{ sku: firstKey, warehouseCount: 2 }, { sku: 'sku ' + updatedKey, warehouseCount: 3 },
        { sku: 'ordinary-sku', warehouseCount: 4 }], total: 3,
    }));
  }
  const finished = await waitForPackageRun(f, trialId);
  assert.equal(finished.state, 'partial');
  assert.deepEqual(finished.report.blocks[0].rows, [[null, 2], [null, 3], ['ordinary-sku', 4]]);
  safe(await f.request(packagesPath + '/runs/' + trialId));
  await enablePackage(f, manifest, finished);

  for (const key of keys) {
    await rejectTitle(key);
    const denied = safe(await f.request(base + '/run', { version: 1, inputs: { source: key } }));
    assert.equal(denied.status, 400);
    assert.equal(denied.json.error.code, 'invalidInputs');
  }
  assert.equal(reads, 1);
  safe(await f.request(packagesPath));
  const index = readFileSync(join(directory, 'packages', 'index.json'), 'utf8');
  for (const key of keys) assert(!index.includes(key));
});

test('short Jijia IDs preserve amounts in model output and package text while matching exact strings', async t => {
  const directory = packageFixtureDirectory(t);
  const jijia = { appId: '12', appKey: 'fixture-jijia-credential' };
  const f = fixture({ settingsDirectory: directory, researchDirectory: join(directory, 'research'), jijia });
  const validate = packagesPath + '/validate';
  const manifest = { ...packageExample('inventory-aging'), title: '金额 124.50 和仓库 120' };
  const normal = await f.request(validate, { manifest });
  assert.equal(normal.status, 200);
  assert.match(normal.text, /124\.50 和仓库 120/);
  const exact = await f.request(validate, { manifest: { ...manifest, title: '12' } });
  assert.equal(exact.json.error.code, 'invalidInputs');
  const key = await f.request(validate, { manifest: { ...manifest, title: '异常 ' + jijia.appKey } });
  assert.equal(key.json.error.code, 'invalidInputs');

  const route = '/research/product/sessions';
  const created = await f.request(route, {});
  const pending = f.request(route + '/' + created.json.id + '/send', { content: '按补充信息调研' });
  await setImmediate();
  assert.equal(f.turns.length, 1);
  f.turns[0].finish({ text: JSON.stringify({ action: 'patch', patch: {
    keywords: ['金额 124.50', '12', '字段 ' + jijia.appKey],
  } }) });
  const result = await pending;
  assert.equal(result.status, 200);
  assert.match(result.text, /金额 124\.50/);
  assert.doesNotMatch(result.text, /"12"|fixture-jijia-credential/);
});

test('package storage unavailability leaves all three existing agent routes available', async t => {
  const directory = packageFixtureDirectory(t);
  writeFileSync(join(directory, 'packages'), 'occupied');
  const f = fixture({ settingsDirectory: directory, researchDirectory: join(directory, 'research'),
    vocDirectory: join(directory, 'voc') });
  const invalidStore = await f.request(packagesPath);
  assert.equal(invalidStore.status, 503);
  assert.equal(invalidStore.json.error.code, 'packagesUnavailable');
  assert.deepEqual((await f.request('/console')).json.agents, [
    { id: 'category', available: true }, { id: 'product', available: true }, { id: 'voc', available: true },
  ]);
  for (const path of ['/research/category/sessions', '/research/product/sessions', '/voc/sessions']) {
    assert.equal((await f.request(path)).status, 200);
  }
  const noStorage = fixture();
  assert.equal((await noStorage.request(packagesPath)).json.management, 'unavailable');
  assert.equal((await noStorage.request(packagesPath + '/drafts', { revision: 0, manifest: packageExample('order-time') })).status, 503);
});

test('settings routes check authentication and origin and report an unconfigured store', async () => {
  const f = fixture();
  const console = (await f.request('/console')).json;
  assert.equal(console.settings.writable, false);
  assert.deepEqual(console.running, { active: 0, limit: 2, queued: 0 });
  assert.deepEqual(console.mcps.map(item => item.keyState), ['unavailable', 'unavailable']);
  const { revision, global, agents } = console.settings;
  const payload = { revision, global, agents };
  const anonymous = await f.request('/settings', payload, { cookie: '' });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.json.error.code, 'loginRequired');
  const wrongOrigin = await f.request('/settings', payload, { origin: origin + '.evil' });
  assert.equal(wrongOrigin.status, 403);
  assert.equal(wrongOrigin.json.error.code, 'originRejected');
  async function* revokedBody() {
    f.auth = 401;
    yield Buffer.from(JSON.stringify(payload));
  }
  const revoked = await f.request('/settings', revokedBody());
  assert.equal(revoked.status, 401);
  assert.equal(revoked.json.error.code, 'loginRequired');
  f.auth = 204;
  const unavailable = await f.request('/settings', payload);
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.json.error.code, 'settingsUnavailable');
});

test('mounted MCP routes enforce login, origin, body checks and confirmation before dispatch', async () => {
  const sent = [];
  const f = fixture({ mcpSocketPath: '/broker-fixture.sock' }, (config, dependencies) =>
    createAgentHandler(config, { ...dependencies, mcpRequest({ path, socketPath }) {
      sent.push(path);
      if (path === '/save') return { error: { code: 'settingsConflict', message: socketPath + ' fixture-key' } };
      return { status: 'ok', tools: ['asin_list'], billingKnown: false };
    } }));
  const settings = { revision: 1, enabled: true, agents: ['product'], tools: ['asin_list'], maxBillableCalls: 2 };
  const probe = { confirmPossibleCharge: true };
  const root = '/mcps/sellersprite';
  for (const [action, body] of [['/settings', settings], ['/probe', probe]]) {
    const anonymous = await f.request(root + action, body, { cookie: '' });
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.json.error.code, 'loginRequired');
    const cross = await f.request(root + action, body, { origin: origin + '.evil' });
    assert.equal(cross.status, 403);
    assert.equal(cross.json.error.code, 'originRejected');
    const invalid = await f.request(root + action, body, { 'content-type': 'text/plain' });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.json.error.code, 'invalidRequest');
  }
  async function* revokedBody() {
    f.auth = 401;
    yield Buffer.from(JSON.stringify(probe));
  }
  assert.equal((await f.request(root + '/probe', revokedBody())).json.error.code, 'loginRequired');
  f.auth = 204;
  assert.equal((await f.request(root + '/probe', {})).json.error.code, 'invalidRequest');
  assert.equal((await f.request(root + '/probe', { confirmPossibleCharge: false })).status, 400);
  assert.equal((await f.request(root + '/settings', { ...settings, key: 'fixture-key' })).status, 400);
  assert.deepEqual(sent, []);
  const stale = await f.request(root + '/settings', settings);
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.json.error, { code: 'settingsConflict', message: '设置已更新，请刷新后重试。' });
  assert.equal((await f.request(root + '/probe', probe)).json.status, 'ok');
  assert.deepEqual(sent, ['/save', '/probe']);
});

test('offline console recovers and shares live policy with settings and a research draft', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'mounted-mcp-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const socketPath = '/broker-fixture.sock';
  const sent = [];
  let online = false;
  const service = { providerId: 'sellersprite', revision: 5, enabled: true, agents: ['product'],
    tools: ['asin_list'], availableTools: ['asin_list'], maxBillableCalls: 2, keyState: 'active',
    lastProbe: null, usage: { monthCalls: 3, monthUncertain: 0 } };
  const f = fixture({ settingsDirectory: directory, researchDirectory: directory, mcpSocketPath: socketPath },
    (config, dependencies) => createAgentHandler(config, {
      ...dependencies, getResearchSnapshot: loadSnapshot,
      mcpRequest(request) {
        sent.push([request.socketPath, request.path]);
        if (!online) throw Object.assign(new Error(socketPath + ' fixture-key'), { code: 'ENOENT' });
        return { mcps: [service] };
      },
    }));
  const offline = (await f.request('/console')).json;
  assert.deepEqual(offline.mcps.map(item => item.keyState), ['unavailable', 'unavailable']);
  online = true;
  const active = (await f.request('/console')).json;
  assert.deepEqual(active.mcps, [service]);
  const { revision, global, agents } = active.settings;
  const saved = await f.request('/settings', { revision, global, agents });
  assert.deepEqual(saved.json.mcps, [service]);
  const route = '/research/product/sessions';
  const session = (await f.request(route, {})).json;
  const draft = await f.request(route + '/' + session.id + '/edit', {
    revision: session.revision, patch: { market: 'UK', object: '伸缩水管' },
  });
  assert.equal(draft.status, 200);
  assert.equal(draft.json.plan.services[0].policyRevision, service.revision);
  assert.equal(draft.json.plan.services[0].plannedCalls, 2);
  assert.deepEqual(sent, Array.from({ length: 4 }, () => [socketPath, '/status']));
});

test('research and VOC confirmations share a FIFO queue and recheck paid consent on admission', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'shared-confirm-queue-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const service = { providerId: 'sellersprite', revision: 1, enabled: true, agents: ['product'],
    tools: ['asin_list'], maxBillableCalls: 2, keyState: 'active' };
  const broker = [];
  const f = fixture({ researchDirectory: directory, vocDirectory: join(directory, 'voc'), mcpSocketPath: '/broker-fixture.sock' },
    (config, dependencies) => createAgentHandler(config, {
      ...dependencies, getResearchSnapshot: loadSnapshot,
      mcpRequest({ path }) { broker.push(path); return { mcps: [service] }; },
    }));
  const slots = [Promise.withResolvers(), Promise.withResolvers()];
  const read = Promise.withResolvers();
  t.after(() => { slots.forEach(slot => slot.resolve({})); read.resolve(); });
  let probes = 0;
  f.probe = () => slots[probes++].promise;
  const requests = slots.map(() => f.request('/probe', streamProbe));
  await setImmediate();
  assert.equal(probes, 2);

  f.vocApi = async action => {
    if (action === 'preview') return Response.json({ scope: { market: 'UK', from: '2026-01-01', to: '2026-02-01' },
      variants: [], coverage: {}, textStatus: { new: 0, complete: 1 } });
    if (action === 'texts') {
      await read.promise;
      return Response.json({ items: [], nextCursor: null });
    }
    return Response.json({ items: [] });
  };
  const vocRoute = '/voc/sessions';
  const first = (await f.request(vocRoute, { input: 'CASE', market: 'UK' })).json;
  const cancelled = (await f.request(vocRoute, { input: 'OTHER', market: 'UK' })).json;
  const firstPath = `${vocRoute}/${first.id}`;
  const cancelPath = `${vocRoute}/${cancelled.id}`;
  const researchRoute = '/research/product/sessions';
  const research = (await f.request(researchRoute, {})).json;
  const researchPath = `${researchRoute}/${research.id}`;
  const draft = (await f.request(researchPath + '/edit', {
    revision: research.revision, patch: { market: 'UK', object: '伸缩水管' },
  })).json;
  const confirmation = { revision: draft.revision, useExistingOnly: false, consent: { planId: draft.plan.planId,
    services: draft.plan.services.map(({ providerId, plannedCalls }) => ({ providerId, plannedCalls })) } };

  const queued = await f.request(firstPath + '/confirm', { revision: first.revision });
  assert.equal(queued.status, 202);
  assert.equal(queued.json.state, 'queued');
  assert.equal(queued.json.queuePosition, 1);
  assert.equal((await f.request(researchPath + '/confirm', confirmation)).json.queuePosition, 2);
  assert.equal((await f.request(cancelPath + '/confirm', { revision: cancelled.revision })).json.queuePosition, 3);
  assert.deepEqual((await f.request('/console')).json.running, { active: 2, limit: 2, queued: 3 });
  assert.equal(f.vocRequests.length, 2);
  assert.deepEqual(f.turns, []);
  assert.ok(broker.every(path => path === '/status'));
  const stopped = await f.request(cancelPath + '/stop', {});
  assert.equal(stopped.json.state, 'stopped');
  assert.equal(stopped.json.queuePosition, null);
  const stream = await f.request(researchPath + '/events');
  t.after(() => { if (!stream.writableEnded) stream.end(); });
  service.revision++;
  slots[0].resolve({});
  await requests[0];
  assert.equal((await f.request(researchPath)).json.queuePosition, 1);
  assert.equal((await f.request(firstPath)).json.state, 'running');
  assert.match(stream.text, /event: state\ndata: [^\n]*"queuePosition":1/);
  slots[1].resolve({});
  await requests[1];
  for (let i = 0; i < 10 && !stream.writableEnded; i++) await setImmediate();
  assert.equal((await f.request(researchPath)).json.error.code, 'planChanged');
  assert.ok(broker.every(path => path === '/status'));
  assert.deepEqual(f.turns, []);
  read.resolve();
  await setImmediate();
  assert.deepEqual((await f.request('/console')).json.running, { active: 0, limit: 2, queued: 0 });
});

test('revoking a queued login removes the run without using either active slot', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const directory = mkdtempSync(join(tmpdir(), 'revoked-confirm-queue-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const f = fixture({ vocDirectory: directory });
  const keep = Promise.withResolvers();
  t.after(() => keep.resolve({}));
  f.probe = () => keep.promise;
  const probes = [f.request('/probe', streamProbe), f.request('/probe', streamProbe)];
  await setImmediate();
  const guestCookie = 'yfn_admin_session=' + 'b'.repeat(64);
  f.vocResponse = Response.json({ scope: { market: 'UK', from: '2026-01-01', to: '2026-02-01' },
    variants: [], coverage: {}, textStatus: { new: 1, complete: 0 } });
  const created = await f.request('/voc/sessions', { input: 'CASE', market: 'UK' }, { cookie: guestCookie });
  const path = `/voc/sessions/${created.json.id}`;
  const confirm = await f.request(path + '/confirm', { revision: created.json.revision }, { cookie: guestCookie });
  assert.equal(confirm.json.queuePosition, 1);
  f.auth = value => value === guestCookie ? 401 : 204;
  t.mock.timers.tick(10000);
  await setImmediate();
  const saved = (await f.request(path)).json;
  assert.equal(saved.error.code, 'loginRequired');
  assert.equal(saved.queuePosition, null);
  assert.deepEqual((await f.request('/console')).json.running, { active: 2, limit: 2, queued: 0 });
  assert.equal(f.vocRequests.length, 1);
  assert.deepEqual(f.turns, []);
  keep.resolve({});
  await Promise.all(probes);
  assert.deepEqual((await f.request('/console')).json.running, { active: 0, limit: 2, queued: 0 });
});

test('settings preserve their revision and apply the request selection to a research turn', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'shared-agent-routes-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const f = fixture({
    settingsDirectory: directory, researchDirectory: directory,
    channels: [{ ...config.channels[0], models: [
      { id: 'model', reasoning: false, thinking: ['high'] },
      { id: 'global', reasoning: true },
      { id: 'agent', reasoning: true, thinking: ['high', 'low', 'medium'] },
      { id: 'override', reasoning: true, thinking: ['high'] },
    ] }],
  });
  const model = id => ({ channel: 'one', model: id });
  const first = (await f.request('/console')).json;
  assert.deepEqual(first.models.map(item => item.thinking), [[], ['low'], ['low', 'medium', 'high'], ['high']]);
  assert.deepEqual(first.agents, [
    { id: 'category', available: true }, { id: 'product', available: true }, { id: 'voc', available: false },
  ]);
  const payload = {
    revision: first.settings.revision, global: { model: model('global'), thinking: null },
    agents: { ...first.settings.agents, category: { model: model('agent'), thinking: 'medium' } },
  };
  const saved = await f.request('/settings', payload);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.json.effective.category, { ...model('agent'), thinking: 'medium', ready: true });
  assert.deepEqual(saved.json.effective.product, { ...model('global'), thinking: 'low', ready: true });
  assert.deepEqual((await f.request('/console')).json, saved.json);
  const stale = await f.request('/settings', payload);
  assert.equal(stale.status, 409);
  assert.equal(stale.json.error.code, 'settingsConflict');
  const invalid = await f.request('/settings', {
    ...payload, revision: saved.json.settings.revision, global: { model: model('missing'), thinking: null },
  });
  assert.equal(invalid.status, 422);
  assert.equal(invalid.json.error.code, 'invalidSettings');

  const route = '/research/category/sessions';
  const created = await f.request(route, {});
  assert.equal(created.status, 201);
  const send = route + '/' + created.json.id + '/send';
  const malformed = await f.request(send, { content: '调研', run: { thinking: 'extra' } });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.json.error.code, 'invalidRequest');
  const missing = await f.request(send, { content: '调研', run: { model: model('missing') } });
  assert.equal(missing.status, 422);
  assert.equal(missing.json.error.code, 'modelUnavailable');
  assert.equal(f.turns.length, 0);

  for (const [run, expected] of [[undefined, model('agent')], [{ model: model('override') }, model('override')]]) {
    const request = f.request(send, { content: '调研', run });
    await setImmediate();
    const turn = f.turns.at(-1);
    if (turn) turn.finish({ text: '{"action":"patch","patch":{}}' });
    assert.equal((await request).status, 200);
    assert.deepEqual({ channel: turn.channel, model: turn.model }, expected);
    assert.equal(turn.thinking, run ? 'high' : 'medium');
  }
});

test('cookie revoked while reading a POST body prevents the probe', async () => {
  const f = fixture();
  f.probe = () => assert.fail('Revoked request started a probe');
  async function* slowBody() {
    yield Buffer.from('{');
    await setImmediate();
    f.auth = 401;
    yield Buffer.from(JSON.stringify(streamProbe).slice(1));
  }
  const res = await f.request('/probe', slowBody());
  assert.equal(res.status, 401);
  assert.deepEqual(res.json, { code: 'loginRequired' });
});

test('closing a probe response aborts the probe without writing a result', async () => {
  const f = fixture();
  let signal;
  f.probe = async options => {
    signal = options.signal;
    f.response.emit('close');
    return { ok: true, latencyMs: 1 };
  };
  const res = await f.request('/probe', { ...selection, kind: 'stream' });
  assert.equal(signal.aborted, true);
  assert.equal(res.text, '');
});

test('the shared handler serves all three probe kinds without business routes', async () => {
  const f = fixture();
  f.probe = async ({ kind }) => ({ ok: kind !== 'thinking', latencyMs: 1 });
  for (const kind of ['stream', 'tool', 'thinking']) {
    const res = await f.request('/probe', { ...selection, kind });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, { ok: kind !== 'thinking', latencyMs: 1, kind });
  }
  assert.deepEqual((await f.request('/probe', { ...selection, kind: 'other' })).json, { code: 'invalidRequest' });
  for (const [path, body] of [['/tools'], ['/sessions', {}], ['/sessions/example/send', {}]]) {
    const res = await f.request(path, body);
    assert.equal(res.status, 404);
    assert.deepEqual(res.json, { code: 'notFound' });
  }
});

test('probe body and global limits apply, and disconnect releases capacity', async () => {
  const f = fixture();
  const probes = [];
  f.probe = ({ signal }) => {
    const job = Promise.withResolvers();
    signal.addEventListener('abort', () => job.reject(signal.reason), { once: true });
    probes.push({ signal, response: f.response, finish: job.resolve });
    return job.promise;
  };
  assert.equal((await f.request('/probe', { ...streamProbe, extra: 'x'.repeat(16384) })).status, 413);
  const a = f.request('/probe', streamProbe);
  await setImmediate();
  const b = f.request('/probe', streamProbe);
  await setImmediate();
  assert.equal((await f.request('/probe', streamProbe)).status, 429);
  probes[0].response.emit('close');
  assert.equal(probes[0].signal.aborted, true);
  await a;
  const c = f.request('/probe', streamProbe);
  await setImmediate();
  for (const { finish } of probes.slice(1)) finish({ ok: true, latencyMs: 1 });
  for (const res of await Promise.all([b, c])) assert.equal(res.status, 200);
});

test('periodic verification cancels probes on revocation and distinguishes network failure', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  for (const [auth, reason, code, status] of [
    [401, 'revoked', 'loginRequired', 401], ['offline', 'authUnavailable', 'authUnavailable', 503],
  ]) {
    const f = fixture();
    let signal;
    f.probe = options => {
      signal = options.signal;
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    };
    const pending = f.request('/probe', streamProbe);
    await setImmediate();
    f.auth = auth;
    t.mock.timers.tick(10000);
    const res = await pending;
    assert.equal(signal.reason, reason);
    assert.equal(res.status, status);
    assert.deepEqual(res.json, { code });
  }
});

test('voc routes require login and origin, and are unavailable without vocDirectory', async () => {
  const f = fixture({ vocDirectory: 'voc-data' });
  const anonymous = await f.request('/voc/sessions', null, { cookie: 'other=ignored' });
  assert.equal(anonymous.status, 401);
  assert.deepEqual(anonymous.json, { error: { code: 'loginRequired', message: '请登录后继续。' } });
  const cross = await f.request('/voc/sessions', { input: 'B0TEST', market: 'UK' }, { origin: 'https://evil.example' });
  assert.equal(cross.status, 403);
  assert.deepEqual(cross.json, { error: { code: 'originRejected', message: '请求来源不符合要求。' } });
  const missing = fixture();
  const unavailable = await missing.request('/voc/sessions');
  assert.equal(unavailable.status, 503);
  assert.deepEqual(unavailable.json, { error: { code: 'vocUnavailable', message: '分析服务暂不可用。' } });
  assert.equal((await missing.request('/models')).status, 200);
});

test('voc api posts JSON with the cookie and local key and forwards .NET errors', async () => {
  const f = fixture({ vocDirectory: 'voc-data' });
  f.vocResponse = { ok: false, status: 422, json: async () => ({ code: 'scopeTooLarge', reason: '范围过大。' }) };
  const res = await f.request('/voc/sessions', { input: 'B0TEST', market: 'UK' });
  assert.equal(res.status, 422);
  assert.deepEqual(res.json, { error: { code: 'scopeTooLarge', message: '范围过大。' } });
  assert.equal(f.vocRequests.length, 1);
  const [{ url, options }] = f.vocRequests;
  assert.equal(url, 'http://127.0.0.1:5080/api/operations/voc/preview');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers.Cookie, cookie);
  assert.equal(options.headers['X-Yfn-Local-Key'], config.localKey);
  assert.equal(options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(options.body), { input: 'B0TEST', market: 'UK', from: null, to: null });
});

test('channel routes require credentials and a same-origin write, and refresh shared model lists', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'channel-routes-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const f = fixture({ settingsDirectory: directory });
  const register = { revision: 0, op: 'createModel', channelId: 'one',
    model: { id: 'alternate', enabled: true, thinking: ['medium'] } };
  assert.equal((await f.request('/channels', null, { cookie: '' })).json.error.code, 'loginRequired');
  assert.equal((await f.request('/channels', register, { origin: origin + '.evil' })).json.error.code, 'originRejected');
  async function* revokedBody() {
    f.auth = 401;
    yield Buffer.from(JSON.stringify(register));
  }
  assert.equal((await f.request('/channels', revokedBody())).json.error.code, 'loginRequired');
  f.auth = 204;
  const listed = await f.request('/channels');
  assert.equal(listed.status, 200);
  assert.equal(listed.json.revision, 0);
  assert.equal(listed.json.channels[0].hasKey, true);
  assert.equal(listed.json.channels[0].baseUrl, config.channels[0].baseUrl);
  const updated = await f.request('/channels', register);
  assert.equal(updated.status, 200);
  assert.equal(updated.json.revision, 1);
  const console = (await f.request('/console')).json;
  assert.equal(console.settings.revision, 1);
  assert.deepEqual(console.models.find(model => model.model === 'alternate').thinking, ['medium']);
  assert.ok((await f.request('/models')).json.models.some(model => model.model === 'alternate'));

  const probes = [];
  f.probe = async ({ kind, thinking }) => {
    probes.push({ kind, thinking });
    if (kind === 'tool') throw new Error('provider');
    return { ok: true, latencyMs: 1 };
  };
  for (const thinking of ['low', 'medium', 'high']) {
    assert.equal((await f.request('/probe', { channel: 'one', model: 'alternate', kind: 'thinking', thinking })).status, 200);
  }
  assert.equal((await f.request('/probe', { ...selection, kind: 'tool' })).json.code, 'probeFailed');
  assert.equal((await f.request('/probe', { ...selection, kind: 'stream', thinking: 'low' })).status, 400);
  assert.deepEqual(probes, [
    { kind: 'thinking', thinking: 'low' }, { kind: 'thinking', thinking: 'medium' },
    { kind: 'thinking', thinking: 'high' }, { kind: 'tool', thinking: undefined },
  ]);
});

test('channel saves accept large model batches while keeping a route-specific body cap', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'channel-body-limit-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const f = fixture({ settingsDirectory: directory });
  const models = Array.from({ length: 500 }, (_, index) => ({
    id: 'bulk-' + index, enabled: true, thinking: [], contextWindow: null, maxTokens: null,
  }));
  const batch = { revision: 0, op: 'createModels', channelId: 'one', models };
  const batchSize = Buffer.byteLength(JSON.stringify(batch));
  assert.ok(batchSize > 16384);
  const saved = await f.request('/channels', batch, { 'content-length': String(batchSize) });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.revision, 1);
  assert.deepEqual(saved.json.channels[0].models.slice(-500), models);

  let declaredBodyRead = false;
  async function* declaredOversize() {
    declaredBodyRead = true;
    yield Buffer.alloc(262145, 32);
  }
  const declared = await f.request('/channels', declaredOversize(), { 'content-length': '262145' });
  assert.equal(declared.status, 400);
  assert.equal(declared.json.error.code, 'invalidRequest');
  assert.equal(declaredBodyRead, false);

  async function* streamedOversize() {
    yield Buffer.alloc(262144, 32);
    yield Buffer.from(JSON.stringify({ revision: 1, op: 'updateChannel', channelId: 'one', patch: { name: 'Too large' } }));
  }
  const streamed = await f.request('/channels', streamedOversize());
  assert.equal(streamed.status, 400);
  assert.equal(streamed.json.error.code, 'invalidRequest');
  assert.equal((await f.request('/channels')).json.revision, 1);

  async function* discoveryOversize() {
    yield Buffer.alloc(16384, 32);
    yield Buffer.from(JSON.stringify({ protocol: config.channels[0].api, baseUrl: config.channels[0].baseUrl, channelId: 'one' }));
  }
  let discoveryCalls = 0;
  f.modelCatalog = async () => {
    discoveryCalls++;
    return Response.json({ data: [] });
  };
  const discovery = await f.request('/channels/models', discoveryOversize());
  assert.equal(discovery.status, 400);
  assert.equal(discovery.json.error.code, 'invalidRequest');
  assert.equal(discoveryCalls, 0);
});

test('a research retry retains admitted channel settings across edits', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'channel-runs-'));
  const f = fixture({ settingsDirectory: directory, researchDirectory: directory,
    channels: [{ ...config.channels[0], models: [...config.channels[0].models,
      { id: 'alternate', reasoning: true, thinking: ['high'] }] }] });
  t.after(() => {
    for (const turn of f.turns) turn.finish({ text: '{"action":"patch","patch":{}}' });
    rmSync(directory, { recursive: true, force: true });
  });
  const research = '/research/category/sessions';
  const session = await f.request(research, {});
  const send = research + '/' + session.json.id + '/send';
  const turnChoice = { channel: 'one', model: 'alternate' };
  const pending = f.request(send, { content: '调研', run: { model: turnChoice } });
  await setImmediate();
  assert.equal(f.turns.length, 1);

  const changed = await f.request('/channels', { revision: 0, op: 'updateChannel', channelId: 'one',
    patch: { baseUrl: 'https://updated.example/v1', key: 'replacement-credential' } });
  assert.equal(changed.status, 200);
  assert.doesNotMatch(changed.text, /replacement-credential/);
  const disabled = await f.request('/channels', { revision: 1, op: 'updateModel', channelId: 'one',
    modelId: 'alternate', patch: { enabled: false } });
  assert.equal(disabled.status, 200);
  assert.ok(!(await f.request('/models')).json.models.some(model => model.model === 'alternate'));
  const deleted = await f.request('/channels', { revision: 2, op: 'deleteModel', channelId: 'one', modelId: 'alternate' });
  assert.equal(deleted.status, 200);

  f.turns[0].finish({ text: 'invalid result' });
  await setImmediate();
  assert.equal(f.turns.length, 2);
  for (const turn of f.turns) {
    assert.equal(turn.channels[0].baseUrl, config.channels[0].baseUrl);
    assert.equal(turn.channels[0].apiKey, config.channels[0].apiKey);
    assert.equal(turn.model, 'alternate');
    assert.equal(turn.thinking, 'high');
  }
  f.turns[1].finish({ text: '{"action":"patch","patch":{}}' });
  assert.equal((await pending).status, 200);
});

test('VOC accepts a newly registered level using the same model catalog', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'channel-voc-'));
  const f = fixture({ settingsDirectory: directory, vocDirectory: directory });
  const route = '/voc/sessions';
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  f.vocApi = async path => ({ ok: true, json: async () => ({
    preview: { scope: { asin: 'B000000001', sku: 'CASE', market: 'UK' }, variants: [], textStatus: { new: 1, complete: 0 } },
    texts: { items: [{ itemRef: { source: 'review', sourceKey: 'fixture', textHash: 'fixture-hash' },
      status: 'new', text: 'fixture review' }], nextCursor: null },
    tags: { tags: [] },
  })[path] });
  const created = await f.request(route, { input: 'CASE', market: 'UK' });
  assert.equal(created.status, 201);
  const idPath = route + '/' + created.json.id;
  t.after(async () => {
    for (const turn of f.turns) turn.finish({ text: '{}' });
  });
  const updated = await f.request('/channels', { revision: 0, op: 'updateModel', channelId: 'one',
    modelId: 'model', patch: { thinking: ['medium'] } });
  assert.equal(updated.status, 200);
  const confirmed = await f.request(idPath + '/confirm', { revision: created.json.revision });
  assert.equal(confirmed.status, 202);
  assert.deepEqual(confirmed.json.run, { ...selection, thinking: 'medium' });
  await setImmediate();
  const turn = f.turns[0];
  const stopped = await f.request(idPath + '/stop', {});
  assert.equal(stopped.status, 200);
  assert.equal(turn?.thinking, 'medium');
  assert.equal(turn.channels[0].apiKey, config.channels[0].apiKey);
});

test('model discovery requires login and origin, and reuses a stored key only for its address', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'channel-discovery-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const f = fixture({ settingsDirectory: directory });
  const calls = [];
  f.modelCatalog = async (url, options) => {
    calls.push({ url, options });
    if (new URL(url).hostname === 'rejected.example') return new Response('draft-credential', { status: 401 });
    const echoed = options.headers.Authorization.slice('Bearer '.length);
    return new Response(JSON.stringify({ data: [{ id: 'fixture-discovered' }, { id: echoed }] }));
  };
  const path = '/channels/models';
  const stored = { protocol: config.channels[0].api, baseUrl: 'https://RELAY.example:443/', channelId: 'one' };
  const anonymous = await f.request(path, stored, { cookie: '' });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.json.error.code, 'loginRequired');
  const crossOrigin = await f.request(path, stored, { origin: origin + '.evil' });
  assert.equal(crossOrigin.status, 403);
  assert.equal(crossOrigin.json.error.code, 'originRejected');
  async function* revokedBody() {
    f.auth = 401;
    yield Buffer.from(JSON.stringify(stored));
  }
  assert.equal((await f.request(path, revokedBody())).status, 401);
  f.auth = 204;
  const moved = await f.request(path, { ...stored, baseUrl: 'https://different.example' });
  assert.equal(moved.status, 422);
  assert.equal(moved.json.error.code, 'keyRequired');
  assert.equal(calls.length, 0);

  const listed = await f.request(path, stored);
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.json, { models: [
    { id: 'fixture-discovered', contextWindow: null, maxTokens: null, thinking: [], known: false },
  ] });
  assert.equal(calls[0].url, 'https://relay.example/models');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer ' + config.channels[0].apiKey);
  const drafted = await f.request(path, { ...stored, baseUrl: 'https://different.example', key: 'draft-credential' });
  assert.equal(drafted.status, 200);
  assert.doesNotMatch(drafted.text, /draft-credential/);
  assert.equal(calls[1].url, 'https://different.example/models');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer draft-credential');
  const rejected = await f.request(path, { ...stored, baseUrl: 'https://rejected.example', key: 'draft-credential' });
  assert.equal(rejected.status, 502);
  assert.equal(rejected.json.error.code, 'keyRejected');
  assert.doesNotMatch(rejected.text, /draft-credential/);
  assert.equal((await f.request('/channels')).json.revision, 0);
});
