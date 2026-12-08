import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { SettingsStore, normalizeBaseUrl } from '../src/settings.mjs';
import { runPi, thinkingPayload } from '../src/pi-runtime.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { createAgentServer } from '../src/server.mjs';

const imageFixture = { name: 'pixel.png', mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' };

function directory(t) {
  const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-m1-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function fixture(protocol = 'openai-completions') {
  const channel = { id: randomUUID(), name: 'Test', protocol, baseUrl: protocol === 'anthropic-messages' ? 'https://fixture.invalid' : 'https://fixture.invalid/v1', enabled: true, apiKey: 'test-only-not-a-real-key', models: [{ id: 'fixture-model', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 }] };
  return { channel, model: channel.models[0], selection: { channelId: channel.id, modelId: 'fixture-model', thinkingLevel: 'auto' } };
}
function saveFixture(dir, f = fixture()) {
  const settings = new SettingsStore(dir);
  settings.save({ revision: 0, channels: [f.channel], defaultSelection: f.selection });
  return { settings, ...f };
}
function sse(events) {
  const data = events.map(event => typeof event === 'string' ? `data: ${event}\n\n` : `${event.type ? `event: ${event.type}\n` : ''}data: ${JSON.stringify(event)}\n\n`).join('');
  return new Response(data, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
function completion(text, tool = false) {
  return sse([
    { id: 'chat_1', object: 'chat.completion.chunk', model: 'fixture-model', choices: [{ index: 0, delta: tool ? { role: 'assistant', tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'agent_connection_probe', arguments: '{}' } }] } : { role: 'assistant', content: text }, finish_reason: null }] },
    { id: 'chat_1', object: 'chat.completion.chunk', model: 'fixture-model', choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 } }, '[DONE]',
  ]);
}
function responseEvents(text) {
  const item = { id: 'msg_1', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] };
  return sse([
    { type: 'response.created', response: { id: 'resp_1', object: 'response', status: 'in_progress', model: 'fixture-model', output: [] } },
    { type: 'response.output_item.added', output_index: 0, item: { ...item, status: 'in_progress', content: [] } },
    { type: 'response.content_part.added', item_id: 'msg_1', output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } },
    { type: 'response.output_text.delta', item_id: 'msg_1', output_index: 0, content_index: 0, delta: text },
    { type: 'response.output_text.done', item_id: 'msg_1', output_index: 0, content_index: 0, text },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: { id: 'resp_1', object: 'response', status: 'completed', model: 'fixture-model', output: [item], usage: { input_tokens: 12, output_tokens: 3, total_tokens: 15 } } },
  ]);
}
function anthropicEvents(text) {
  return sse([
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'fixture-model', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 12, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 3 } },
    { type: 'message_stop' },
  ]);
}

test('settings preserve blank keys, mask secrets, enforce revision and valid defaults', t => {
  const dir = directory(t); const f = saveFixture(dir);
  const publicSettings = f.settings.public();
  assert.equal(publicSettings.channels[0].hasKey, true);
  assert.equal(JSON.stringify(publicSettings).includes(f.channel.apiKey), false);
  f.settings.save({ ...publicSettings, channels: publicSettings.channels.map(c => ({ ...c, apiKey: '', name: 'Edited' })) });
  assert.equal(f.settings.read().channels[0].apiKey, f.channel.apiKey);
  assert.throws(() => f.settings.save(publicSettings), error => error.code === 'settingsConflict');
  assert.throws(() => f.settings.save({ ...f.settings.public(), channels: [] }), error => error.code === 'modelUnavailable');
  assert.equal(f.settings.read().revision, 2);
});

test('three endpoint normalizations and explicit thinking mappings', () => {
  assert.equal(normalizeBaseUrl('https://example.com/v1/chat/completions', 'openai-completions'), 'https://example.com/v1');
  assert.equal(normalizeBaseUrl('https://example.com/v1/responses', 'openai-responses'), 'https://example.com/v1');
  assert.equal(normalizeBaseUrl('https://example.com/v1/messages', 'anthropic-messages'), 'https://example.com');
  assert.equal(thinkingPayload('openai-completions', 'effort', 'high', 4096, {}).reasoning_effort, 'high');
  assert.deepEqual(thinkingPayload('openai-responses', 'effort', 'off', 4096, {}).reasoning, { effort: 'none' });
  assert.deepEqual(thinkingPayload('anthropic-messages', 'adaptive', 'max', 4096, {}).output_config, { effort: 'max' });
  assert.deepEqual(thinkingPayload('anthropic-messages', 'budget', 'high', 4096, {}).thinking, { type: 'enabled', budget_tokens: 3072 });
  assert.deepEqual(thinkingPayload('openai-completions', 'deepseek', 'off', 4096, {}).thinking, { type: 'disabled' });
  assert.deepEqual(thinkingPayload('openai-responses', 'effort', 'auto', 4096, { reasoning: { effort: 'medium' } }), {});
});

for (const protocol of ['openai-completions', 'openai-responses', 'anthropic-messages']) {
  test(`real Pi SDK streams ${protocol} through an offline HTTP fixture`, async t => {
    const dir = directory(t); const f = fixture(protocol); const calls = []; const frames = [];
    f.model.reasoningMode = protocol === 'anthropic-messages' ? 'adaptive' : 'effort';
    f.selection.thinkingLevel = 'high';
    f.model.supportsImages = true;
    const result = await runPi({ ...f, cwd: dir, text: '', images: [imageFixture], onEvent: e => frames.push(e), fetch: async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return protocol === 'openai-completions' ? completion('Hello from fixture') : protocol === 'openai-responses' ? responseEvents('Hello from fixture') : anthropicEvents('Hello from fixture');
    } });
    assert.equal(result.error, null);
    assert.equal(result.text, 'Hello from fixture');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.model, 'fixture-model');
    if (protocol === 'openai-completions') assert.equal(calls[0].body.reasoning_effort, 'high');
    if (protocol === 'openai-responses') assert.equal(calls[0].body.reasoning.effort, 'high');
    if (protocol === 'anthropic-messages') assert.equal(calls[0].body.output_config.effort, 'high');
    const endpoint = { 'openai-completions': '/v1/chat/completions', 'openai-responses': '/v1/responses', 'anthropic-messages': '/v1/messages' }[protocol];
    assert.equal(new URL(calls[0].url).pathname, endpoint);
    assert.equal(calls[0].body.tools?.length || 0, 0);
    const payloadText = JSON.stringify(calls[0].body);
    assert.ok(payloadText.includes(imageFixture.data), 'image data reaches provider without being silently dropped');
    if (protocol === 'openai-completions') assert.ok(payloadText.includes('image_url'));
    if (protocol === 'openai-responses') assert.ok(payloadText.includes('input_image'));
    if (protocol === 'anthropic-messages') assert.ok(payloadText.includes('media_type'));
    assert.ok(frames.some(e => e.type === 'delta'));
    assert.ok(result.entries.some(e => e.type === 'message' && e.message.role === 'assistant'));
  });
}

test('Pi executes the safe probe tool and continues with its real result', async t => {
  const dir = directory(t); const f = fixture(); let calls = 0;
  const result = await runPi({ ...f, cwd: dir, text: 'Probe', probe: true, fetch: async (_url, init) => {
    const payload = JSON.parse(init.body); calls++;
    assert.deepEqual(payload.tools.map(tool => tool.function.name), ['agent_connection_probe']);
    if (calls === 1) return completion('', true);
    const tool = payload.messages.find(message => message.role === 'tool');
    assert.ok(tool);
    return completion(typeof tool.content === 'string' ? tool.content : tool.content.map(p => p.text).join(''));
  } });
  assert.equal(result.error, null);
  assert.equal(result.toolCallVerified, true);
  assert.equal(calls, 2);
});

test('Pi restores history when switching protocol without loading project resources', async t => {
  const dir = directory(t); const first = fixture();
  first.model.supportsImages = true;
  const previous = await runPi({ ...first, cwd: dir, text: 'Remember product X', images: [imageFixture], fetch: async () => completion('Noted product X') });
  const second = fixture('anthropic-messages');
  second.model.supportsImages = true;
  let body;
  const next = await runPi({ ...second, entries: previous.entries, cwd: dir, text: 'What product?', fetch: async (_url, init) => { body = JSON.parse(init.body); return anthropicEvents('Product X'); } });
  assert.equal(next.error, null);
  assert.ok(JSON.stringify(body.messages).includes('Remember product X'));
  assert.ok(JSON.stringify(body.messages).includes('Noted product X'));
  assert.ok(JSON.stringify(body.messages).includes(imageFixture.data), 'image history survives a protocol switch');
  assert.equal(body.tools?.length || 0, 0);
});

test('conversation default is copied, busy selection is rejected and stop persists partial result', async t => {
  const dir = directory(t); const f = saveFixture(dir); let started;
  const ready = new Promise(resolve => { started = resolve; });
  const store = new SessionStore(dir, f.settings, async options => {
    options.onEvent({ type: 'delta', text: 'partial' }); started();
    await new Promise(resolve => options.signal.addEventListener('abort', resolve, { once: true }));
    return { entries: [], error: { code: 'cancelled', message: 'Stopped' }, text: 'partial' };
  });
  const conversation = await store.create({});
  f.settings.save({ ...f.settings.public(), defaultSelection: null });
  assert.deepEqual(store.get(conversation.id).selection, f.selection);
  const frames = []; const running = store.send(store.prepare(conversation.id, 'Hello'), e => frames.push(e));
  await ready;
  await assert.rejects(store.select(conversation.id, { selection: f.selection }), error => error.code === 'sessionBusy');
  store.stop(conversation.id); await running;
  const restored = new SessionStore(dir, f.settings).get(conversation.id);
  assert.equal(restored.state, 'idle');
  assert.equal(restored.messages.at(-1).text, 'partial');
  assert.equal(restored.lastError.code, 'cancelled');
  assert.equal(frames.at(-1).type, 'done');
});

test('local HTTP rejects anonymous/cross-site calls; settings reads and saves make no model call', async t => {
  const dir = directory(t); let calls = 0;
  const key = 'a'.repeat(64);
  const { server } = createAgentServer({ directory: dir, internalKey: key, runner: async () => { calls++; throw Error('unexpected'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}/api/agent`;
  assert.equal((await fetch(`${base}/settings`)).status, 401);
  const headers = { 'x-yfn-agent-key': key, 'content-type': 'application/json' };
  assert.equal((await fetch(`${base}/settings`, { headers: { ...headers, Origin: 'https://foreign.invalid' } })).status, 403);
  assert.deepEqual(await (await fetch(`${base}/settings`, { headers })).json(), { revision: 0, channels: [], defaultSelection: null, runLimits: { maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: 600 } });
  const f = fixture();
  const saved = await (await fetch(`${base}/settings`, { method: 'PUT', headers, body: JSON.stringify({ revision: 0, channels: [f.channel], defaultSelection: f.selection }) })).json();
  assert.equal(saved.revision, 1);
  assert.equal(JSON.stringify(saved).includes(f.channel.apiKey), false);
  assert.equal(calls, 0);
});

test('provider failure is not retried and raw error details never enter saved entries', async t => {
  const dir = directory(t); let calls = 0;
  const result = await runPi({ ...fixture(), cwd: dir, text: 'Hello', fetch: async () => {
    calls++;
    return new Response(JSON.stringify({ error: { message: 'sensitive-provider-detail', type: 'invalid_request_error' } }), { status: 401, headers: { 'content-type': 'application/json' } });
  } });
  assert.equal(calls, 1);
  assert.equal(result.error.code, 'providerFailed');
  assert.equal(JSON.stringify(result.entries).includes('sensitive-provider-detail'), false);
});

test('stop cancels the real Pi adapter request without retry', async t => {
  const dir = directory(t); const controller = new AbortController(); let entered;
  const started = new Promise(resolve => { entered = resolve; });
  const run = runPi({ ...fixture(), cwd: dir, text: 'Hello', signal: controller.signal, fetch: async (_url, init) => {
    entered();
    return await new Promise((_resolve, reject) => {
      const abort = () => reject(new DOMException('Aborted', 'AbortError'));
      if (init.signal.aborted) abort(); else init.signal.addEventListener('abort', abort, { once: true });
    });
  } });
  await started; controller.abort();
  const result = await run;
  assert.equal(result.error.code, 'cancelled');
});
