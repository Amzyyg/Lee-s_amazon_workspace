import test from 'node:test';
import assert from 'node:assert/strict';
import { createJijiaMcp, jijiaSchemaRevision } from './jijia-mcp.mjs';

const appId = 'synthetic-app-id';
const appKey = 'synthetic-app-key';
const credentials = [appId, appKey, 'synthetic-session-cookie'];
const beta = {
  name: 'fixture_read_only_inventory',
  description: 'Synthetic inventory for offline test',
  inputSchema: { type: 'object', additionalProperties: false, required: ['store', 'limit'], properties: {
    store: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 10, enum: [5, 10] },
  } },
  annotations: { readOnlyHint: true },
};
const approved = {
  id: 'stock', module: 'store', tool: beta.name, label: '库存',
  review: 'owned-free-read-only', evidence: 'Mock confirmation of an owned free read-only operation.',
  schemaRevision: jijiaSchemaRevision(beta),
  inputs: [{ id: 'limit', arg: 'limit', label: '条数', type: 'enum', required: true, options: [5, 10], default: 5 }],
  fixedArgs: { store: 'OWN-UK' }, scope: [{ arg: 'store', rowPath: 'store', label: '店铺' }],
  output: { rowsPath: 'rows', totalPath: 'total', asOfPath: 'date', columns: [{ id: 'units', label: '数量', path: 'units' }] },
};

function fixture({ tools = [approved], intercept, now, timeoutMs } = {}) {
  const calls = [];
  const client = createJijiaMcp({ appId, appKey, tools }, {
    now, timeoutMs,
    async fetchImpl(url, options) {
      const request = JSON.parse(options.body);
      const { id, method } = request;
      calls.push({ url, options, ...request });
      assert.equal(options.headers['X-App-Id'], appId);
      assert.equal(options.headers['X-App-Key'], appKey);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      assert.equal(Object.keys(options.headers).some(key => /cookie|local-key/i.test(key)), false);
      const reply = (result, headers) => Response.json({ jsonrpc: '2.0', id, result }, { headers });
      const special = await intercept?.({ ...request, reply, url, options });
      if (special) return special;
      if (method === 'initialize') {
        return reply({ protocolVersion: '2025-06-18', capabilities: { tools: {} } }, { 'Mcp-Session-Id': 'mcp-fixture' });
      }
      assert.equal(options.headers['Mcp-Session-Id'], 'mcp-fixture');
      assert.equal(options.headers['MCP-Protocol-Version'], '2025-06-18');
      if (method === 'notifications/initialized') {
        assert.equal(id, undefined);
        return new Response(null, { status: 202 });
      }
      if (method === 'tools/list') return reply({ tools: [beta] });
      return reply({ structuredContent: { rows: [{ store: 'OWN-UK', units: 0, unapproved: 'hidden' }], total: 1, date: '2026-12-25' } });
    },
  });
  const context = { signal: new AbortController().signal, secrets: credentials };
  const revision = client.options().capabilities[0]?.revision;
  return { client, context, calls, query: (params = {}, options = {}) =>
    client.query({ capabilityId: 'stock', revision, params, ...options }, context) };
}

test('积加发现只列工具，批准后按固定范围映射，只返回批准列', async () => {
  const { client, context, calls, query } = fixture();
  assert.equal(client.options().state, 'ready');
  assert.equal(client.options().modules.length, 9);
  assert.equal(calls.length, 0);
  const { tools } = await client.discover('store', context);
  assert.equal(tools[0].approved, true);
  assert.deepEqual(tools[0].inputs[1].options, [5, 10]);
  assert.deepEqual(calls.map(call => call.method), ['initialize', 'notifications/initialized', 'tools/list']);
  const result = await query();
  assert.deepEqual(calls.at(-1).params, { name: beta.name, arguments: { store: 'OWN-UK', limit: 5 } });
  assert.match(calls.at(-1).url, /^https:\/\/mcpgateway\.apist\.gerpgo\.com\/mcp\/gerp-store\/streamable$/);
  assert.equal(result.state, 'ok');
  assert.equal(result.asOf, '2026-12-25');
  assert.deepEqual(result.rows, [{ units: 0 }]);
  assert.match(result.scope, /OWN-UK/);
  await assert.rejects(query({ store: 'OTHER' }), { code: 'invalidRequest' });
  await assert.rejects(query({ limit: '5' }), { code: 'invalidRequest' });
  await assert.rejects(query({}, { revision: 'stale' }), { code: 'revisionConflict' });
  await assert.rejects(client.discover('https://elsewhere.test', context), { code: 'invalidRequest' });
  assert.equal(calls.length, 7);
});

test('待批准、批准结构有误、工具版本漂移和越范围结果均拒绝', async () => {
  const pending = fixture({ tools: [] });
  assert.equal(pending.client.options().state, 'pendingApproval');
  assert.equal((await pending.client.discover('store', pending.context)).tools[0].approved, false);
  await assert.rejects(pending.query(), { code: 'sourceDenied' });
  const invalid = fixture({ tools: [{ ...approved, scope: [] }] });
  assert.equal(invalid.client.options().state, 'unavailable');
  assert.equal(invalid.calls.length, 0);
  const drift = fixture({ intercept({ method, reply }) {
    if (method === 'tools/list') return reply({ tools: [{ ...beta, annotations: { readOnlyHint: false } }] });
  } });
  await assert.rejects(drift.query(), { code: 'revisionConflict' });
  assert.equal(drift.calls.some(call => call.method === 'tools/call'), false);
  const contradictoryTool = { ...beta, annotations: { readOnlyHint: false } };
  const contradictory = fixture({
    tools: [{ ...approved, schemaRevision: jijiaSchemaRevision(contradictoryTool) }],
    intercept({ method, reply }) {
      if (method === 'tools/list') return reply({ tools: [contradictoryTool] });
    },
  });
  await assert.rejects(contradictory.query(), { code: 'sourceDenied' });
  assert.equal(contradictory.calls.some(call => call.method === 'tools/call'), false);
  const denied = fixture({ intercept({ method, reply }) {
    if (method === 'tools/call') return reply({ structuredContent: { rows: [{ store: 'OTHER', units: 99 }] } });
  } });
  await assert.rejects(denied.query(), { code: 'sourceDenied' });
});

test('积加响应超限后取消读取，工具错误绝不回显原文', async () => {
  let cancelled = false;
  const oversized = fixture({ intercept({ method }) {
    if (method !== 'tools/list') return;
    return new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(1024 * 1024 + 1)); },
      cancel() { cancelled = true; },
    }), { headers: { 'Content-Type': 'application/json' } });
  } });
  await assert.rejects(oversized.query(), { message: 'upstreamFailed' });
  assert.equal(cancelled, true);
  const failed = fixture({ intercept({ method, reply }) {
    if (method === 'tools/call') return reply({ isError: true, content: [{ type: 'text', text: appKey }] });
  } });
  await assert.rejects(failed.query(), { message: 'upstreamFailed' });
});

test('SSE 按请求 ID 收取 JSON-RPC 回复并保留空值、裁剪和未知日期', async () => {
  const { query } = fixture({ intercept({ method, id }) {
    if (method !== 'tools/call') return;
    const body = JSON.stringify({ jsonrpc: '2.0', id, result: { content: [{ type: 'text',
      text: JSON.stringify({ rows: [{ store: 'OWN-UK', units: appKey }], total: 3, date: '2026-02-31' }) }] } });
    const payload = new ReadableStream({
      start(controller) {
        for (const chunk of [': ping\r', '\n\r\n', 'data: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\n',
          'data: ' + body + '\r\n\r\n']) controller.enqueue(new TextEncoder().encode(chunk));
      },
    });
    return new Response(payload, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
  } });
  const result = await query();
  assert.equal(result.state, 'incomplete');
  assert.equal(result.truncated, true);
  assert.equal(result.asOf, null);
  assert.deepEqual(result.rows, [{ units: null }]);
  assert.doesNotMatch(JSON.stringify(result), /synthetic-app-key/);
});

test('跨模块共用 60 次预算，积加 429 与超时均不会重放', async () => {
  let time = Date.UTC(2026, 11, 26);
  const metered = fixture({ now: () => time });
  for (let index = 0; index < 20; index++) await metered.client.discover(index % 2 ? 'store' : 'order', metered.context);
  await assert.rejects(metered.query(), { code: 'rateLimited' });
  assert.equal(metered.calls.length, 60);
  time += 60_000;
  await metered.query();
  const throttled = fixture({ now: () => time, intercept({ method }) {
    if (method === 'tools/call') return new Response(null, { status: 429, headers: { 'Retry-After': '8' } });
  } });
  await assert.rejects(throttled.query(), { code: 'rateLimited' });
  await assert.rejects(throttled.client.discover('order', throttled.context), { code: 'rateLimited' });
  assert.equal(throttled.calls.length, 4);
  const slow = fixture({ timeoutMs: 20, intercept({ method, options }) {
    if (method === 'tools/call') return new Promise((_, reject) => {
      const keepAlive = setTimeout(() => reject(new Error('fixture timer')), 1000);
      options.signal.addEventListener('abort', () => { clearTimeout(keepAlive); reject(options.signal.reason); }, { once: true });
    });
  } });
  await assert.rejects(slow.query(), { code: 'upstreamFailed' });
  assert.equal(slow.calls.filter(call => call.method === 'tools/call').length, 1);
});
