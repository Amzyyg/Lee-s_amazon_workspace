import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { recommendation, discoverModels } from '../src/model-catalog.mjs';
import { validateImages } from '../src/images.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { createAgentServer } from '../src/server.mjs';

const pixel = { name: 'pixel.png', mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' };
function temp(t) {
  const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-images-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function config(dir) {
  const store = new SettingsStore(dir);
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', enabled: true, apiKey: 'fake-test-key', models: [{ id: 'vision-model', name: 'Vision', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096, supportsImages: true }, { id: 'old-text', name: 'Legacy', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 }] };
  const selection = { channelId: channel.id, modelId: channel.models[0].id, thinkingLevel: 'auto' };
  store.save({ revision: 0, channels: [channel], defaultSelection: selection });
  return { store, channel, selection };
}
const metadata = payload => new Response(JSON.stringify(payload), { headers: { 'content-type': 'application/json' } });

test('recommendations match exact catalog identities, distinguish ceiling/default and avoid subscription capacities', () => {
  for (const [id, protocol] of [['deepseek-flash', 'openai-completions'], ['claude-sonnet-4-5', 'anthropic-messages'], ['gpt-5.3-codex', 'openai-responses']]) {
    const r = recommendation(id, protocol);
    assert.equal(r.modelId, id);
    assert.ok(r.contextWindow > r.maxTokens);
    assert.ok(r.catalogMaxOutput >= r.maxTokens);
    assert.equal(r.maxTokens, Math.min(16384, r.catalogMaxOutput));
    assert.ok(r.source.includes('1.5.0'));
    assert.equal(typeof r.supportsImages, 'boolean');
  }
  assert.equal(recommendation('claude-unknown-latest', 'anthropic-messages'), null);
  assert.equal(recommendation('my/deepseek-mystery', 'openai-completions'), null);
  assert.equal(recommendation('openai/gpt-5.3-codex', 'openai-responses').modelId, 'gpt-5.3-codex');
});

test('discovery reads actual channel IDs without writes and refuses old-key reuse at a changed destination', async t => {
  const { store, channel } = config(temp(t)); let calls = 0;
  const input = { channelId: channel.id, protocol: channel.protocol, baseUrl: channel.baseUrl };
  const result = await discoverModels(input, store.read(), { fetch: async (url, init) => {
    calls++;
    assert.equal(url.pathname, '/v1/models');
    assert.equal(init.headers.Authorization, 'Bearer fake-test-key');
    assert.equal(init.redirect, 'error');
    return metadata({ data: [{ id: 'deepseek-flash' }, { id: 'custom-model' }, { id: 'deepseek-flash' }] });
  } });
  assert.deepEqual(result.models.map(row => row.id), ['deepseek-flash', 'custom-model']);
  assert.equal(result.models[1].recommendation, null);
  assert.equal(result.truncated, false);
  assert.equal(store.read().revision, 1);
  await assert.rejects(discoverModels({ ...input, baseUrl: 'https://different.invalid/v1' }, store.read(), { fetch: async () => { calls++; } }), error => error.code === 'invalidInput');
  assert.equal(calls, 1);
});

test('Anthropic model pagination uses its auth headers; bounded result remains explicitly incomplete', async () => {
  let calls = 0;
  const result = await discoverModels({ protocol: 'anthropic-messages', baseUrl: 'https://offline.invalid/v1/messages', apiKey: 'fake' }, { channels: [] }, { fetch: async (url, init) => {
    calls++;
    assert.equal(url.pathname, '/v1/models');
    assert.equal(init.headers['x-api-key'], 'fake');
    assert.equal(init.headers.Authorization, undefined);
    if (calls > 1) assert.equal(url.searchParams.get('after_id'), `model-${calls - 1}`);
    return metadata({ data: [{ id: `model-${calls}` }], has_more: true, last_id: `model-${calls}` });
  } });
  assert.equal(calls, 5);
  assert.equal(result.truncated, true);
  assert.equal(result.models.length, 5);
});

test('metadata failures remain explicit without retry or vendor error/body leakage', async () => {
  let calls = 0;
  await assert.rejects(discoverModels({ protocol: 'openai-responses', baseUrl: 'https://offline.invalid/v1', apiKey: 'fake' }, { channels: [] }, { fetch: async () => {
    calls++;
    return new Response('secret details', { status: 401 });
  } }), error => error.code === 'modelListUnavailable' && !error.message.includes('secret details'));
  assert.equal(calls, 1);
});

test('image validation accepts a PNG and rejects mismatched types, counts and byte limits', () => {
  assert.deepEqual(validateImages([pixel]), [pixel]);
  assert.throws(() => validateImages([{ ...pixel, mimeType: 'image/jpeg' }]), error => error.code === 'invalidInput');
  assert.throws(() => validateImages(Array(5).fill(pixel)), error => error.code === 'invalidInput');
  assert.throws(() => validateImages([{ ...pixel, data: 'A'.repeat(4 * Math.ceil((5 * 1024 * 1024 + 3) / 3)) }]), error => error.code === 'invalidInput');
});

test('image-only conversations persist attachments and refuse text-only switches; old settings stay compatible', async t => {
  const directory = temp(t); const { store, selection } = config(directory);
  const publicSettings = store.public();
  assert.equal(publicSettings.channels[0].models[1].supportsImages, false);
  const unchanged = JSON.parse(JSON.stringify(publicSettings));
  delete unchanged.channels[0].models[0].supportsImages;
  store.save(unchanged);
  assert.equal(store.public().channels[0].models[0].supportsImages, true);
  const sessions = new SessionStore(directory, store, async input => {
    assert.equal(input.text, ''); assert.deepEqual(input.images, [pixel]);
    return { entries: [], text: 'Image received', error: null };
  });
  const conversation = await sessions.create({});
  const result = await sessions.send(sessions.prepare(conversation.id, '', [pixel]), () => {});
  assert.equal(result.title, '图片对话');
  assert.deepEqual(result.messages[0].images, [pixel]);
  const restored = new SessionStore(directory, store).get(result.id);
  assert.deepEqual(restored.messages[0].images, [pixel]);
  await assert.rejects(sessions.select(result.id, { selection: { ...selection, modelId: 'old-text' } }), error => error.code === 'imageModelRequired');
  assert.equal(sessions.get(result.id).selection.modelId, 'vision-model');
});

test('new metadata endpoints work through actual local HTTP and never create model configuration', async t => {
  const directory = temp(t); const key = 'a'.repeat(64); let modelCalls = 0; let catalogCalls = 0;
  const { server, settings } = createAgentServer({ directory, internalKey: key, runner: async () => { modelCalls++; }, catalogFetch: async () => { catalogCalls++; return metadata({ data: [{ id: 'gpt-5.3-codex' }] }); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}/api/agent/models`;
  const headers = { 'x-yfn-agent-key': key, 'content-type': 'application/json' };
  const recommendationResponse = await fetch(`${base}/recommendation?modelId=gpt-5.3-codex&protocol=openai-responses`, { headers });
  assert.equal(recommendationResponse.status, 200);
  assert.ok((await recommendationResponse.json()).recommendation);
  const discovered = await fetch(`${base}/discover`, { method: 'POST', headers, body: JSON.stringify({ baseUrl: 'https://offline.invalid/v1', protocol: 'openai-responses', apiKey: 'fake' }) });
  assert.equal(discovered.status, 200);
  assert.equal((await discovered.json()).models.length, 1);
  assert.equal(catalogCalls, 1); assert.equal(modelCalls, 0);
  assert.equal(settings.read().revision, 0);
});
