import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    assert.doesNotMatch(res.text.replaceAll('"providerId":', ''), /transport|provider|yfn_admin_session|broker-fixture\.sock|fixture-key/);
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
