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
  assert.equal(client.options().modules.length, 10);
  assert.equal(client.options().modules.some(({ id }) => id === 'data'), false);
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

test('W1c 异常只读标记禁止发现为已批准及固定范围调用', async () => {
  const invalid = [null, [], 'read-only', { readOnlyHint: 'true' }, { readOnlyHint: 1 },
    { readOnlyHint: null }, { destructiveHint: 'false' }, { destructiveHint: 0 }, { destructiveHint: null }];
  const results = [];
  for (const annotations of [...invalid, {}, { readOnlyHint: true, destructiveHint: false }]) {
    const tool = { ...beta, annotations };
    const { client, context, query, calls } = fixture({
      tools: [{ ...approved, schemaRevision: jijiaSchemaRevision(tool) }],
      intercept({ method, reply }) {
        if (method === 'tools/list') return reply({ tools: [tool] });
      },
    });
    const { tools } = await client.discover('store', context);
    try { await query(); } catch (error) { assert.equal(error.code, 'sourceDenied'); }
    results.push([tools[0].approved, calls.some(call => call.method === 'tools/call')]);
  }
  assert.deepEqual(results, [...invalid.map(() => [false, false]), [true, true], [true, true]]);
});

test('W1c 预置候选只从批准记录取模块和指纹', () => {
  const client = createJijiaMcp({ appId, appKey }, { pins: [{
    id: 'sales-performance', status: 'enabled', module: 'stats', schemaRevision: 'b'.repeat(64),
    label: 'injected-label', tool: 'injected-tool', columns: [], inputs: [],
  }] });
  const [capability] = client.options().capabilities;
  assert.equal(capability.label, '销售表现');
  assert.equal(capability.inputs[0].id, 'beginDate');
});

test('积加目录和查询分别执行 8 MiB 与 1 MiB 上限，工具错误绝不回显原文', async () => {
  let cancelled = false;
  for (const [target, capMiB] of [['tools/list', 8], ['tools/call', 1]]) {
    cancelled = false;
    const oversized = fixture({ intercept({ method }) {
      if (method !== target) return;
      return new Response(new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(capMiB * 1024 * 1024 + 1)); },
        cancel() { cancelled = true; },
      }), { headers: { 'Content-Type': 'application/json' } });
    } });
    await assert.rejects(oversized.query(), { message: 'upstreamFailed' });
    assert.equal(cancelled, true);
  }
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

test('大目录多页查询可以命中第六页和展示上限之后的精确工具名', async () => {
  const { query, client, context, calls } = fixture({ intercept({ method, params, reply }) {
    if (method !== 'tools/list') return;
    const page = Number(params.cursor ?? 1);
    if (page < 6) return reply({ tools: [], nextCursor: String(page + 1) });
    const tools = Array.from({ length: 404 }, (_, index) => ({
      name: 'other_tool_' + index, description: 'x'.repeat(12_000), inputSchema: { type: 'object' },
    }));
    return reply({ tools: [...tools, beta] });
  } });
  assert.equal((await query()).state, 'ok');
  assert.deepEqual(calls.filter(call => call.method === 'tools/list').map(call => call.params.cursor),
    [undefined, '2', '3', '4', '5', '6']);
  const catalog = await client.discover('store', context);
  assert.equal(catalog.truncated, true);
  assert.deepEqual(catalog.tools, []);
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

test('积加 SSE 在上游保持连接时仍按连接时限取消读取', async () => {
  let cancelled = false;
  const slow = fixture({ timeoutMs: 20, intercept({ method }) {
    if (method !== 'tools/list') return;
    let timer;
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(': keepalive\n\n'));
        timer = setTimeout(() => controller.close(), 1000);
      },
      cancel() { cancelled = true; clearTimeout(timer); },
    }), { headers: { 'Content-Type': 'text/event-stream' } });
  } });
  await assert.rejects(slow.query(), { code: 'upstreamFailed' });
  assert.equal(cancelled, true);
});
