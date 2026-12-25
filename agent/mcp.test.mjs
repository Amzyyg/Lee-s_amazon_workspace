import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMcpClient, handleMcpRoutes } from './mcp.mjs';

const socketPath = 'fixture';
const providerId = 'sellersprite';
const settings = { revision: 1, enabled: true, agents: ['category'], tools: ['asin_list'], maxBillableCalls: 1 };
const service = { ...settings, providerId, revision: 2, keyState: 'active' };
const call = { runId: 'run', stepId: 'one', providerId, tool: 'asin_list', arguments: { page: 1, size: 2 } };

test('absent and unreachable broker return both services offline', async () => {
  for (const path of [undefined, socketPath]) {
    let sent = 0;
    const client = createMcpClient({ socketPath: path, request() { sent++; throw new Error('offline'); } });
    const state = await client.status();
    assert.equal(state.length, 2);
    assert.ok(state.every(item => !item.enabled && item.keyState === 'unavailable' && !item.maxBillableCalls));
    assert.equal(sent, path ? 1 : 0);
  }
});

test('transport preserves broker payloads and translates errors without forwarding details', async () => {
  const client = createMcpClient({ socketPath, request({ path, body }) {
    if (path === '/status') return { mcps: [service] };
    if (path === '/begin') return { runId: body.runId };
    if (path === '/call') return { status: 'ok', data: body.arguments, receipt: {}, used: 1, reused: false };
    return { error: { code: 'settingsConflict', message: 'private detail' } };
  } });
  assert.deepEqual(await client.status(), [service]);
  assert.equal((await client.begin({ runId: 'run' })).runId, 'run');
  assert.deepEqual((await client.call(call)).data, call.arguments);
  await assert.rejects(client.save(service), { code: 'settingsConflict', status: 409, message: '设置已更新，请刷新后重试。' });
});

test('dropped call cannot be replayed with reordered arguments', async () => {
  let sent = 0;
  const client = createMcpClient({ socketPath, request() { sent++; throw new Error('lost'); } });
  await assert.rejects(client.call(call), { code: 'outcomeUnknown' });
  await assert.rejects(client.call({ ...call, arguments: { size: 2, page: 1 } }), { code: 'outcomeUnknown' });
  assert.equal(sent, 1);
});

test('broker deadlines bound stalled requests even if the transport ignores cancellation', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signals = new Map();
  const client = createMcpClient({ socketPath, request({ path, signal }) {
    signals.set(path, signal);
    return Promise.withResolvers().promise;
  } });
  const state = client.status();
  const failures = [
    assert.rejects(client.save(service), { code: 'mcpUnavailable' }),
    assert.rejects(client.begin({ runId: 'run' }), { code: 'mcpUnavailable' }),
    assert.rejects(client.probe({ providerId, confirmPossibleCharge: true }), { code: 'mcpUnavailable' }),
    assert.rejects(client.call(call), { code: 'outcomeUnknown' }),
  ];
  t.mock.timers.tick(4999);
  assert.ok([...signals.values()].every(signal => !signal.aborted));
  t.mock.timers.tick(1);
  for (const path of ['/status', '/save', '/begin']) assert.equal(signals.get(path).aborted, true);
  assert.deepEqual((await state).map(item => item.keyState), ['unavailable', 'unavailable']);
  t.mock.timers.tick(174999);
  for (const path of ['/probe', '/call']) assert.equal(signals.get(path).aborted, false);
  t.mock.timers.tick(1);
  await Promise.all(failures);
  for (const path of ['/probe', '/call']) assert.equal(signals.get(path).aborted, true);
  const signal = signals.get('/call');
  await assert.rejects(client.call(call), { code: 'outcomeUnknown' });
  assert.equal(signals.get('/call'), signal);
});

test('failed connection permits a later call while errors after connect prevent replay', async () => {
  for (const code of ['ENOENT', 'ECONNREFUSED']) {
    let attempts = 0;
    const client = createMcpClient({ socketPath, request() {
      if (++attempts === 1) throw Object.assign(new Error('unreachable'), { code });
      return { status: 'ok', data: [], receipt: {}, used: 1, reused: false };
    } });
    await assert.rejects(client.call(call), { code: 'mcpUnavailable' });
    assert.equal((await client.call(call)).status, 'ok');
    assert.equal(attempts, 2);
  }
  let attempts = 0;
  const client = createMcpClient({ socketPath, request() {
    attempts++;
    throw Object.assign(new Error('lost'), { code: 'ECONNREFUSED', connected: true });
  } });
  await assert.rejects(client.call(call), { code: 'outcomeUnknown' });
  await assert.rejects(client.call(call), { code: 'outcomeUnknown' });
  assert.equal(attempts, 1);
});

test('management only exposes save and confirmed capacity-limited probes', async () => {
  const sent = [];
  let released = 0;
  const mcp = createMcpClient({ socketPath, request({ path, body }) {
    sent.push([path, body]);
    return path === '/save' ? service : { status: 'ok', tools: [], billingKnown: false };
  } });
  const route = (action, body, reserve = () => () => released++) => handleMcpRoutes({
    req: { method: 'POST', url: '/api/agent/v2/mcps/' + providerId + '/' + action }, mcp, reserve,
    json: (_, status, result) => ({ status, result }), readWriteBody: async () => body,
  });
  assert.equal((await route('call', call)).status, 404);
  assert.equal((await route('settings', { ...settings, secret: 'unused' })).status, 400);
  assert.equal((await route('probe', { confirmPossibleCharge: false })).status, 400);
  const consent = { confirmPossibleCharge: true };
  assert.equal((await route('probe', consent, () => null)).status, 429);
  assert.deepEqual((await route('settings', settings)).result, service);
  assert.equal((await route('probe', consent)).status, 200);
  assert.equal(released, 1);
  assert.deepEqual(sent, [['/save', { providerId, ...settings }], ['/probe', { providerId, ...consent }]]);
});
