import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createBundle, verifyBundle, SOURCE_PATH } from '../scripts/daily-sales-profit-skill.mjs';
import { LibraryStore, libraryPrompt } from '../src/library.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { runPi } from '../src/pi-runtime.mjs';

function temp(t) {
  const directory = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'daily-sop-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}
const nonblank = text => text.split(/\r?\n/).filter(line => line.trim()).map(line => line.replace(/^[\t ]+/, ''));
function active(store, payload) { const draft = store.create(payload); return store.mutate(draft.id, { version: draft.version }, 'activate'); }
function selectedLibrary(prompt) {
  const encoded = prompt.split('\n').find(line => line.startsWith('{"memories":'));
  assert.ok(encoded, 'Expected real library prompt marker and JSON');
  return JSON.parse(encoded);
}
function userText(request) {
  const content = request.messages.filter(item => item.role === 'user').at(-1).content;
  return typeof content === 'string' ? content : content.filter(item => item.type === 'text').map(item => item.text).join('\n');
}
function completion() {
  const event = { id: 'offline-daily-sop', object: 'chat.completion.chunk', model: 'fixture' };
  return new Response('data: ' + JSON.stringify({ ...event, choices: [{ index: 0, delta: { role: 'assistant', content: 'Offline validation only.' }, finish_reason: null }] }) + '\n\ndata: ' + JSON.stringify({ ...event, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 8, total_tokens: 108 } }) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

test('complete SOP bundle preserves the raw Mermaid and every original nonblank line', () => {
  const bundle = verifyBundle();
  assert.deepEqual(bundle.raw, readFileSync(SOURCE_PATH));
  const match = /```mermaid\n([\s\S]+)\n```$/.exec(bundle.payload.content);
  assert.ok(match, 'Exactly one complete Mermaid block reaches the Skill');
  assert.deepEqual(nonblank(match[1]), nonblank(bundle.source));
  assert.equal(bundle.manifest.nodes, 93);
  assert.equal(bundle.manifest.edges, 112);
  assert.equal(bundle.manifest.stages, 10);
  assert.equal(bundle.manifest.originalCharacters, 8310);
  assert.ok(bundle.payload.content.length <= 8000);
  assert.ok(bundle.payload.content.includes('逐项标记已核验、缺数据、不适用或待确认'));
});

test('oversize or indentation-sensitive source is rejected, never silently truncated', () => {
  assert.throws(() => createBundle(Buffer.from('mindmap\n root((例子))\n  分支\n')), /flowchart TB/);
  const raw = readFileSync(SOURCE_PATH);
  assert.throws(() => createBundle(Buffer.concat([raw, Buffer.from('\n%% ' + '保留全部规则'.repeat(2000))])), /exceeds 8000/);
});

test('official Skill storage and prompt selection retain the entire text and exact version', t => {
  const bundle = verifyBundle();
  const store = new LibraryStore(temp(t), 'skills');
  const skill = active(store, bundle.payload);
  assert.equal(skill.version, 2);
  assert.equal(skill.status, 'active');
  assert.equal(skill.scope, null);
  const selected = store.select(null, [{ id: skill.id, version: 2 }]);
  assert.equal(selected[0].content, bundle.payload.content);
  assert.equal(selectedLibrary(libraryPrompt('Check', [], selected)).skills[0].content, bundle.payload.content);
  assert.deepEqual(store.read().entries.map(item => item.content), [bundle.payload.content, bundle.payload.content]);
});

test('real SessionStore and Pi send full selected SOP without real network or business tools', async t => {
  const bundle = verifyBundle(), directory = temp(t), requests = [];
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline-only', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'offline-only', enabled: true, models: [model] };
  const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
  const settings = new SettingsStore(directory);
  settings.save({ revision: 0, channels: [channel], defaultSelection: selection });
  const sessions = new SessionStore(directory, settings, args => runPi({ ...args, fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return completion(); } }), null, null, null);
  const skill = active(sessions.libraries.skills, bundle.payload);
  const conversation = await sessions.create({});
  const prepared = sessions.prepare(conversation.id, 'OFFLINE: only verify complete procedure transport.', [], [], [], [], [{ id: skill.id, version: skill.version }]);
  const result = await sessions.send(prepared, () => {});
  assert.equal(result.lastError, null);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].tools.map(tool => tool.function.name), ['library_catalog', 'library_skill_use'], 'Selecting a Skill grants only bounded text resources, never business tools');
  const transmitted = selectedLibrary(userText(requests[0])).skills[0];
  assert.equal(transmitted.id, skill.id);
  assert.equal(transmitted.version, 2);
  assert.equal(transmitted.content, bundle.payload.content, 'Actual SDK request must contain complete, untruncated content');
  const savedMessage = result.messages.find(item => item.role === 'user');
  assert.equal(savedMessage.skills[0].content, bundle.payload.content);
  const other = await sessions.create({});
  await sessions.send(sessions.prepare(other.id, 'OFFLINE: no skill selected.'), () => {});
  assert.equal(requests.length, 2);
  assert.deepEqual(selectedLibrary(userText(requests[1])).skills, [], 'Other conversations must not automatically inherit this Skill');
  assert.ok(!JSON.stringify(requests[1]).includes(JSON.stringify(bundle.payload.content).slice(1, -1)), 'metadata discovery never injects the full SOP');
});
