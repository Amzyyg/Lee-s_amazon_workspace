import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import { createAgentHandler } from '../server.mjs';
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
      if (String(url).startsWith('http://127.0.0.1:5080/api/operations/voc/')) {
        state.vocRequests.push({ url: String(url), options });
        return state.vocResponse;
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
    assert.doesNotMatch(res.text, /transport|provider|relay\.example|yfn_admin_session/);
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
  assert.deepEqual(console.mcps, []);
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

test('settings preserve their revision and apply the request selection to a research turn', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'shared-agent-routes-'));
  let sessionId;
  t.after(() => {
    if (sessionId) {
      rmSync(join(directory, 'category', 'session-' + sessionId + '.json'), { force: true });
      rmdirSync(join(directory, 'category'));
    }
    rmSync(join(directory, 'settings.json'), { force: true });
    rmdirSync(directory);
  });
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
  sessionId = created.json.id;
  const send = route + '/' + sessionId + '/send';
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
