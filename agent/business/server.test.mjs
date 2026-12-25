import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import { createAgentHandler } from '../server.mjs';
import { loadSnapshot } from '../research/snapshot.mjs';
import { createHandler } from './server.mjs';
import { listModels } from './pi.mjs';

const cookie = 'yfn_admin_session=' + 'a'.repeat(64);
const origin = 'https://work.example';
const selection = { channel: 'one', model: 'model' };
const question = { ...selection, content: 'sales' };
const config = {
  localKey: 'transport', origin, port: 9000,
  channels: [{ id: 'one', api: 'openai-responses', baseUrl: 'https://relay.example',
    apiKey: 'provider', models: [{ id: 'model', reasoning: false }] }]
};

function fixture(overrides = {}, create = createHandler) {
  const state = { auth: 204, checks: [], turns: [], calls: [], vocRequests: [] };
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
      return { status: state.auth };
    },
    tools: [{ name: 'sales', description: 'sales', inputSchema: { type: 'object', properties: {
      term: { type: 'string' }, page: { type: 'integer' }
    } } }],
    probe: options => state.probe(options),
    async callTool(name, args, context) {
      state.calls.push({ name, args, context });
      return state.result ?? { count: 1 };
    },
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
  state.create = async () => '/sessions/' + (await state.request('/sessions', {})).json.id;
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
    assert.equal((await f.request('/sessions', {}, headers)).status, 403);
  }
  assert.equal((await f.request('/sessions', { apiKey: 'web' })).status, 400);
  f.auth = 401;
  assert.equal((await f.request('/sessions')).status, 401);
  f.auth = 'offline';
  assert.equal((await f.request('/sessions', {})).status, 503);
  assert.equal(f.checks.length, 8);
});

test('authenticated tool catalog exposes only business names and descriptions', async () => {
  const f = fixture();
  assert.deepEqual((await f.request('/tools')).json, { tools: [{ name: 'sales', description: 'sales' }] });
  f.auth = 401;
  assert.equal((await f.request('/tools')).status, 401);
});

test('settings routes check authentication and origin and report an unconfigured store', async () => {
  const f = fixture();
  const console = (await f.request('/console')).json;
  assert.equal(console.settings.writable, false);
  assert.deepEqual(console.running, { active: 0, limit: 2 });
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

test('cookie revoked while reading a POST body cannot mutate a session', async () => {
  const f = fixture();
  const path = await f.create();
  async function* slowBody() {
    yield Buffer.from('{');
    await setImmediate();
    f.auth = 401;
    yield Buffer.from(JSON.stringify(question).slice(1));
  }
  assert.equal((await f.request(path + '/send', slowBody())).status, 401);
  assert.equal(f.turns.length, 0);
  f.auth = 204;
  assert.equal((await f.request(path)).json.cursor, 0);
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
  const f = fixture({}, createAgentHandler);
  f.probe = async ({ kind }) => ({ ok: kind !== 'thinking', latencyMs: 1 });
  for (const kind of ['stream', 'tool', 'thinking']) {
    const res = await f.request('/probe', { ...selection, kind });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, { ok: kind !== 'thinking', latencyMs: 1, kind });
  }
  assert.deepEqual((await f.request('/probe', { ...selection, kind: 'other' })).json, { code: 'invalidRequest' });
});

test('body, per-session and global limits, stop releases capacity', async () => {
  const f = fixture();
  const a = await f.create(), b = await f.create(), c = await f.create();
  assert.equal((await f.request(a + '/send', { ...question, content: 'x'.repeat(16384) })).status, 413);
  assert.equal((await f.request(a + '/send', question)).status, 202);
  assert.equal((await f.request(a + '/send', question)).status, 409);
  assert.equal((await f.request(b + '/send', question)).status, 202);
  assert.equal((await f.request(c + '/send', question)).status, 429);
  assert.equal((await f.request(a + '/stop', {})).json.status, 'stopped');
  assert.equal(f.turns[0].signal.aborted, true);
  await setImmediate();
  assert.equal((await f.request(c + '/send', question)).status, 202);
  await f.request(b + '/stop', {});
  await f.request(c + '/stop', {});
});

test('refresh preserves work, replays strictly after cursor and resets expired cursors', async () => {
  const f = fixture();
  const path = await f.create();
  await f.request(path + '/send', question);
  const turn = f.turns[0];
  assert.deepEqual(turn.messages, [{ role: 'user', content: question.content }]);
  const stream = await f.request(path + '/events?cursor=1');
  turn.onDelta('first');
  assert.match(stream.text, /^id: 2\nevent: delta/);
  stream.emit('close');
  assert.equal(turn.signal.aborted, false);
  turn.onTool({ name: 'sales', status: 'start' });
  assert.deepEqual(await turn.callTool('sales', {}), { count: 1 });
  const { context } = f.calls[0];
  assert.equal(context.cookie, cookie);
  assert.equal(context.localKey, config.localKey);
  assert.equal(context.signal, turn.signal);
  const replay = await f.request(path + '/events?cursor=0', null, { 'last-event-id': '2' });
  assert.match(replay.text, /^id: 3\nevent: tool/);
  for (let i = 0; i < 512; i++) turn.onDelta('x');
  turn.finish({ text: 'answer' });
  await setImmediate();
  assert.match(replay.text, /event: end/);
  assert.equal(replay.writableEnded, true);
  assert.match((await f.request(path + '/events?cursor=1')).text, /event: reset/);
  assert.equal((await f.request(path)).json.messages.at(-1).content, 'answer');
});

test('refresh and replay keep bounded projected tool evidence out of subsequent context', async () => {
  const f = fixture();
  const path = await f.create();
  await f.request(path + '/send', question);
  const turn = f.turns[0];
  const stream = await f.request(path + '/events');
  turn.onTool({ name: 'sales', status: 'start' });
  assert.equal((await f.request(path)).json.tools[0].status, 'start');
  f.result = { truncated: false, total: 1, rows: [{ identity: { sku: 'A' } }] };
  await turn.callTool('sales', { page: 1, term: 'provider', apiKey: 'transport', cookie });
  turn.onTool({ name: 'sales', status: 'done' });
  const first = (await f.request(path)).json.tools[0];
  assert.deepEqual(first, { name: 'sales', status: 'done', timestamp: first.timestamp,
    query: { page: 1, term: null }, result: f.result, truncated: true });
  assert.ok(first.timestamp > 0);
  assert.ok(stream.text.includes(JSON.stringify(first)));
  assert.doesNotMatch(stream.text, /provider|transport|yfn_admin_session|apiKey/);
  f.result = { truncated: false, total: 25, rows: Array.from({ length: 25 }, () => ({ sku: '中'.repeat(100) })) };
  turn.onTool({ name: 'sales', status: 'start' });
  const full = await turn.callTool('sales', { page: 2 });
  turn.onTool({ name: 'sales', status: 'done' });
  turn.finish({ text: 'answer' });
  await setImmediate();
  const [user, assistant] = (await f.request(path)).json.messages;
  for (const message of [user, assistant]) {
    assert.equal(message.channel, selection.channel);
    assert.equal(message.model, selection.model);
    assert.ok(message.timestamp > 0);
  }
  assert.equal(assistant.elapsedMs, assistant.timestamp - user.timestamp);
  assert.deepEqual(assistant.tools[0], first);
  assert.equal(assistant.tools[1].result.truncated, true);
  assert.ok(Buffer.byteLength(JSON.stringify(assistant.tools[1])) <= 2400);
  assert.equal(full.rows.length, 25);
  assert.ok((await f.request(path + '/events')).text.includes(JSON.stringify(assistant.tools[1])));
  await f.request(path + '/send', { ...question, content: 'next' });
  assert.deepEqual(f.turns[1].messages, [
    { role: 'user', content: 'sales' }, { role: 'assistant', content: 'answer' }, { role: 'user', content: 'next' }
  ]);
  await f.request(path + '/stop', {});
});

test('title and timestamps survive interrupted turns while partial replies stay display-only', async () => {
  const f = fixture();
  const path = await f.create();
  const created = (await f.request(path)).json;
  const content = '  <i>Sales</i>\n\u202e report ' + '页'.repeat(50) + cookie;
  await f.request(path + '/send', { ...question, content });
  assert.doesNotMatch(f.turns[0].messages[0].content, /yfn_admin_session|a{64}/);
  f.turns[0].onDelta('incomplete');
  f.turns[0].onTool({ name: 'sales', status: 'start' });
  await f.request(path + '/stop', {});
  await f.request(path + '/send', question);
  f.turns[1].onDelta('failed reply');
  f.turns[1].fail(Object.assign(new Error('Turn failed'), { code: 'outputLimit' }));
  await setImmediate();
  const [summary] = (await f.request('/sessions')).json.sessions;
  assert.equal(summary.title, 'Sales report ' + '页'.repeat(27));
  assert.equal(summary.createdAt, created.createdAt);
  assert.ok(summary.updatedAt >= created.createdAt);
  const failed = await f.request(path);
  assert.doesNotMatch(failed.text, /outputLimit|Turn failed/);
  const { messages } = failed.json;
  assert.equal(messages[1].content, 'incomplete');
  assert.equal(messages[1].status, 'stopped');
  assert.equal(messages[1].tools[0].status, 'stopped');
  assert.equal(messages[3].content, 'failed reply');
  assert.equal(messages[3].status, 'failed');
  await f.request(path + '/send', question);
  assert.deepEqual(f.turns[2].messages, [{ role: 'user', content: question.content }]);
  await f.request(path + '/stop', {});
});

test('periodic verification cancels on revocation and distinguishes network failure', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  for (const [auth, status] of [[401, 'revoked'], ['offline', 'authUnavailable']]) {
    const f = fixture();
    const path = await f.create();
    await f.request(path + '/send', question);
    f.auth = auth;
    t.mock.timers.tick(10000);
    await setImmediate();
    assert.equal(f.turns[0].signal.reason, status);
    f.auth = 204;
    assert.equal((await f.request(path)).json.status, status);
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

test('business chat and a research retry retain admitted channel settings across edits', async t => {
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
  const business = await f.create();
  const turnChoice = { channel: 'one', model: 'alternate' };
  const chat = await f.request(business + '/send', { ...turnChoice, content: 'sales' });
  assert.equal(chat.status, 202);
  const pending = f.request(send, { content: '调研', run: { model: turnChoice } });
  await setImmediate();
  assert.equal(f.turns.length, 2);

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

  f.turns[1].finish({ text: 'invalid result' });
  await setImmediate();
  assert.equal(f.turns.length, 3);
  for (const turn of f.turns) {
    assert.equal(turn.channels[0].baseUrl, config.channels[0].baseUrl);
    assert.equal(turn.channels[0].apiKey, config.channels[0].apiKey);
    assert.equal(turn.model, 'alternate');
    assert.equal(turn.thinking, 'high');
  }
  f.turns[0].finish({ text: 'done' });
  f.turns[2].finish({ text: '{"action":"patch","patch":{}}' });
  assert.equal((await pending).status, 200);
  const next = await f.request((await f.create()) + '/send', question);
  assert.equal(next.status, 202);
  assert.equal(f.turns[3].channels[0].apiKey, 'replacement-credential');
  assert.equal(f.turns[3].channels[0].baseUrl, 'https://updated.example/v1');
  f.turns[3].finish({ text: 'done' });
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
