import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createBundle, extractMermaid, verifyBundle, SOURCE_PATH } from '../scripts/single-asin-sop-skill.mjs';
import { verifyBundle as dailyBundle } from '../scripts/daily-sales-profit-skill.mjs';
import { LibraryStore, LIBRARY_CONTENT_LIMITS } from '../src/library.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { createAgentServer } from '../src/server.mjs';
import { runPi } from '../src/pi-runtime.mjs';

function temp(t) {
  const directory = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'single-asin-sop-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}
const fields = { title: 'Fixture', summary: '', content: 'Fixture', source: 'Offline test', scopeMode: 'workspace' };
function active(store, input) { const draft = store.create(input); return store.mutate(draft.id, { version: draft.version }, 'activate'); }
function configuration(directory) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 262144, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'offline-only', enabled: true, models: [model] };
  const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
  const settings = new SettingsStore(directory);
  settings.save({ revision: 0, channels: [channel], defaultSelection: selection });
  return settings;
}
function completion() {
  const event = { id: 'offline-single-asin', object: 'chat.completion.chunk', model: 'fixture' };
  return new Response('data: ' + JSON.stringify({ ...event, choices: [{ index: 0, delta: { role: 'assistant', content: 'Offline transport check.' }, finish_reason: null }] }) + '\n\ndata: ' + JSON.stringify({ ...event, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 8, total_tokens: 108 } }) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}
function selectedLibrary(request) {
  const content = request.messages.filter(item => item.role === 'user').at(-1).content;
  const text = typeof content === 'string' ? content : content.filter(item => item.type === 'text').map(item => item.text).join('\n');
  const encoded = text.split('\n').find(line => line.startsWith('{"memories":'));
  assert.ok(encoded);
  return JSON.parse(encoded);
}

test('complete single-ASIN bundle retains every source byte, line, formula and original-node mapping', () => {
  const bundle = verifyBundle();
  assert.deepEqual(bundle.raw, readFileSync(SOURCE_PATH));
  assert.equal(extractMermaid(bundle.payload.content), bundle.source);
  assert.deepEqual(extractMermaid(bundle.payload.content).split('\n'), bundle.source.split('\n'));
  assert.equal(bundle.manifest.nodes, 334);
  assert.equal(bundle.manifest.edges, 423);
  assert.equal(bundle.manifest.stages, 25);
  assert.equal((extractMermaid(bundle.payload.content).match(/^%% MAP N\d+ ->/gm) ?? []).length, 95);
  assert.ok(bundle.payload.content.length > 8000);
  assert.ok(bundle.payload.content.length <= LIBRARY_CONTENT_LIMITS.skills);
  assert.ok(bundle.payload.content.includes('不授予额外能力'));
});

test('oversize or non-flowchart content fails instead of shortening, splitting or changing methodology', () => {
  const raw = readFileSync(SOURCE_PATH);
  assert.throws(() => createBundle(Buffer.concat([raw, Buffer.from('\n%% ' + '必须完整保留'.repeat(10000))])), /FULL_SKILL_EXCEEDS_60000_NO_TRUNCATION/);
  assert.throws(() => createBundle(Buffer.from('mindmap\n root((完整))\n  分支')), /SOURCE_NOT_SINGLE_RAW_FLOWCHART/);
});

test('only Skills allow 60000 characters; memory and role remain 8000 on create and edit', t => {
  const directory = temp(t);
  assert.deepEqual(LIBRARY_CONTENT_LIMITS, { memories: 8000, skills: 60000, roles: 8000 });
  for (const collection of ['memories', 'roles', 'skills']) {
    const store = new LibraryStore(directory, collection);
    const limit = LIBRARY_CONTENT_LIMITS[collection];
    const entry = active(store, { ...fields, title: collection, content: '文'.repeat(limit) });
    assert.equal(store.select(null, [{ id: entry.id, version: entry.version }])[0].content.length, limit);
    const before = readFileSync(store.file, 'utf8');
    assert.throws(() => store.create({ ...fields, content: '文'.repeat(limit + 1) }), error => error.code === 'invalidInput');
    assert.throws(() => store.mutate(entry.id, { ...fields, scopeMode: undefined, version: entry.version, content: '文'.repeat(limit + 1) }, 'edit'), error => error.code === 'invalidInput');
    const write = { title: entry.title, summary: '', content: '文'.repeat(limit + 1), source: fields.source, version: entry.version };
    assert.throws(() => store.mutate(entry.id, write, 'edit'), error => error.code === 'invalidInput');
    assert.equal(readFileSync(store.file, 'utf8'), before);
    const edited = store.mutate(entry.id, { ...write, content: '新'.repeat(limit) }, 'edit');
    assert.equal(edited.content.length, limit);
    assert.equal(edited.status, 'draft');
  }
});

test('official management HTTP accepts the full skill but keeps other limits and never invokes the runner', async t => {
  const directory = temp(t), key = 'k'.repeat(64), calls = [];
  const { server } = createAgentServer({ directory, internalKey: key, businessClient: null, researchClient: null, workbenchClient: null, runner: async args => { calls.push(args); throw new Error('No model request allowed'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}/api/agent/library`;
  const request = (suffix, method = 'GET', body) => fetch(base + suffix, { method, headers: { 'x-yfn-agent-key': key, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal((await fetch(base + '/skills')).status, 401);
  const bundle = verifyBundle();
  const created = await request('/skills', 'POST', bundle.payload);
  assert.equal(created.status, 201);
  const draft = await created.json();
  assert.equal(draft.content, bundle.payload.content);
  const activated = await request(`/skills/${draft.id}/activate`, 'POST', { version: draft.version });
  assert.equal(activated.status, 200);
  const skill = await activated.json();
  assert.equal(skill.status, 'active');
  assert.equal(skill.content, bundle.payload.content);
  assert.equal((await (await request('/skills')).json()).items[0].content, bundle.payload.content);
  assert.equal((await request('/skills', 'POST', { ...fields, content: '文'.repeat(60001) })).status, 400);
  for (const collection of ['memories', 'roles']) assert.equal((await request('/' + collection, 'POST', { ...fields, content: '文'.repeat(8001) })).status, 400);
  assert.equal(calls.length, 0);
});

test('importing a new complete Skill appends versions without altering the reference SOP', t => {
  const store = new LibraryStore(temp(t), 'skills');
  const reference = active(store, dailyBundle().payload);
  const before = structuredClone(store.read().entries);
  const target = active(store, verifyBundle().payload);
  assert.deepEqual(store.read().entries.slice(0, before.length), before);
  assert.deepEqual(store.select(null, [{ id: reference.id, version: reference.version }])[0], reference);
  assert.equal(target.version, 2);
  assert.equal(target.scope, null);
});

test('real SessionStore to Pi transports full selected source, auto metadata alone never injects the full SOP or business tools', async t => {
  const directory = temp(t), requests = [], bundle = verifyBundle();
  const settings = configuration(directory);
  const sessions = new SessionStore(directory, settings, args => runPi({ ...args, fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return completion(); } }), null, null, null);
  const skill = active(sessions.libraries.skills, bundle.payload);
  const conversation = await sessions.create({});
  const prepared = sessions.prepare(conversation.id, 'OFFLINE: verify complete SOP transport only.', [], [], [], [], [{ id: skill.id, version: skill.version }]);
  const result = await sessions.send(prepared, () => {});
  assert.equal(result.lastError, null);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].tools.map(tool => tool.function.name), ['library_catalog', 'library_skill_use']);
  const sent = selectedLibrary(requests[0]).skills[0];
  assert.equal(sent.id, skill.id);
  assert.equal(sent.version, skill.version);
  assert.equal(sent.content, bundle.payload.content);
  assert.equal(extractMermaid(sent.content), bundle.source);
  assert.equal(result.messages.find(item => item.role === 'user').skills[0].content, bundle.payload.content);
  const other = await sessions.create({});
  await sessions.send(sessions.prepare(other.id, 'OFFLINE: no skill selected.'), () => {});
  assert.equal(requests.length, 2);
  assert.deepEqual(selectedLibrary(requests[1]).skills, []);
  assert.deepEqual(requests[1].tools.map(tool => tool.function.name), ['library_catalog', 'library_skill_use']);
  assert.ok(!JSON.stringify(requests[1]).includes(JSON.stringify(bundle.payload.content).slice(1, -1)), 'discoverable metadata is not a full SOP injection');
});
