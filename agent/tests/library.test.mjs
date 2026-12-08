import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { LibraryStore, libraryPrompt } from '../src/library.mjs';
import { KnowledgeStore } from '../src/knowledge.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { createAgentServer } from '../src/server.mjs';
import { runPi } from '../src/pi-runtime.mjs';

const scope = { sourceAccount: 'offline-shop', marketId: 'UK', asin: 'B012345678', displayCurrency: 'GBP', endDate: '2026-11-06' };
const fields = { title: 'Manual record', summary: 'Brief', content: 'SELECTED_MEMORY', source: 'User statement' };
const refs = entry => [{ id: entry.id, version: entry.version }];
function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-library-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function configured(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'offline-only', enabled: true, models: [model] };
  const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
  const settings = new SettingsStore(dir); settings.save({ revision: 0, channels: [channel], defaultSelection: selection }); return settings;
}
const business = { validateScope: async value => structuredClone(value), get: async () => { throw Error('No business request allowed'); } };
function active(store, input = { ...fields, scopeMode: 'workspace' }, resolve = () => scope) {
  const draft = store.create(input, resolve); return store.mutate(draft.id, { version: 1 }, 'activate');
}
function completion() {
  const event = { id: 'offline', object: 'chat.completion.chunk', model: 'fixture' };
  return new Response('data: ' + JSON.stringify({ ...event, choices: [{ index: 0, delta: { role: 'assistant', content: 'Offline reply' }, finish_reason: null }] }) + '\n\ndata: ' + JSON.stringify({ ...event, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } }) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

test('B1 memory and skill versions are lazy, explicit and retained; stale writes leave data unchanged', t => {
  const dir = temp(t);
  for (const collection of ['memories', 'skills']) {
    const store = new LibraryStore(dir, collection);
    assert.deepEqual(store.list(), { items: [] }); assert.equal(existsSync(store.file), false);
    const draft = store.create({ ...fields, scopeMode: 'workspace' });
    assert.equal(draft.status, 'draft'); assert.equal(draft.activatedAt, null); assert.equal(draft.scope, null);
    assert.throws(() => store.select(null, refs(draft)), e => e.code === 'librarySelectionInvalid');
    const enabled = store.mutate(draft.id, { version: 1 }, 'activate');
    const snapshot = store.select(null, refs(enabled))[0];
    const edited = store.mutate(draft.id, { ...fields, content: 'NEW_CONTENT', version: 2 }, 'edit');
    assert.equal(edited.status, 'draft'); assert.equal(edited.activatedAt, null);
    const before = readFileSync(store.file, 'utf8');
    assert.throws(() => store.mutate(draft.id, { version: 2 }, 'retire'), e => e.code === 'libraryVersionConflict');
    assert.equal(readFileSync(store.file, 'utf8'), before);
    assert.throws(() => store.select(null, refs(enabled)), e => e.code === 'librarySelectionInvalid');
    const enabledAgain = store.mutate(draft.id, { version: 3 }, 'activate');
    assert.equal(enabledAgain.status, 'active');
    const retired = store.mutate(draft.id, { version: 4 }, 'retire');
    assert.equal(retired.status, 'retired');
    assert.throws(() => store.mutate(draft.id, { version: 5 }, 'retire'), e => e.code === 'libraryStateConflict');
    assert.throws(() => store.select(null, refs(retired)), e => e.code === 'librarySelectionInvalid');
    assert.equal(snapshot.content, fields.content); assert.equal(snapshot.version, 2);
    assert.deepEqual(new LibraryStore(dir, collection).read().entries.map(item => item.version), [1, 2, 3, 4, 5]);
  }
  const corrupt = new LibraryStore(dir, 'memories'); writeFileSync(corrupt.file, '{broken');
  assert.throws(() => corrupt.create({ ...fields, scopeMode: 'workspace' }), e => e.code === 'storageReadFailed');
  assert.equal(readFileSync(corrupt.file, 'utf8'), '{broken');
});

test('B2 exact business memory scope, workspace reuse and text-only skill scope; bounded refs', t => {
  const dir = temp(t); const memories = new LibraryStore(dir, 'memories'); const skills = new LibraryStore(dir, 'skills');
  const specific = active(memories, { ...fields, scopeMode: 'business', sessionId: 'host-session' });
  assert.deepEqual(specific.scope, { sourceAccount: scope.sourceAccount, marketId: scope.marketId, asin: scope.asin, displayCurrency: scope.displayCurrency });
  assert.equal(memories.select(scope, refs(specific)).length, 1);
  for (const other of [null, { ...scope, sourceAccount: 'other' }, { ...scope, marketId: 'DE' }, { ...scope, asin: 'B099999999' }, { ...scope, displayCurrency: 'EUR' }]) assert.throws(() => memories.select(other, refs(specific)), e => e.code === 'librarySelectionInvalid');
  const shared = active(memories); const skill = active(skills, { ...fields, content: 'SELECTED_SKILL', scopeMode: 'workspace' });
  for (const target of [null, scope, { ...scope, marketId: 'DE' }]) assert.equal(memories.select(target, refs(shared)).length, 1);
  assert.equal(skills.select(null, refs(skill)).length, 1);
  assert.throws(() => skills.create({ ...fields, scopeMode: 'business', sessionId: 'host-session' }, () => scope), e => e.code === 'invalidInput');
  assert.throws(() => memories.create({ ...fields, scopeMode: 'business', sessionId: 'host-session' }, () => null), e => e.code === 'libraryScopeRequired');
  for (const patch of [{ scope }, { status: 'active' }, { source: '' }, { content: 'x'.repeat(8001) }, { sessionId: 'host-session' }]) assert.throws(() => memories.create({ ...fields, scopeMode: 'workspace', ...patch }), e => e.code === 'invalidInput');
  for (const [store, entry, max] of [[memories, shared, 5], [skills, skill, 3]]) {
    for (const list of [null, [...refs(entry), ...refs(entry)], Array.from({ length: max + 1 }, (_, i) => ({ id: String(i), version: 1 })), [{ ...refs(entry)[0], scope }]]) assert.throws(() => store.select(scope, list), e => e.code === 'invalidInput');
    assert.throws(() => store.select(scope, [{ id: 'missing', version: 1 }]), e => e.code === 'libraryNotFound');
  }
});

test('knowledge added categories use original confirmation, version and cutoff gates', t => {
  const store = new KnowledgeStore(temp(t));
  for (const kind of ['goal', 'constraint', 'definition', 'method', 'case']) {
    const draft = store.create(scope, { kind, title: kind, content: 'User supplied', source: 'Manual', validFrom: '2026-11-01', validTo: '2026-11-30' });
    assert.throws(() => store.select(scope, refs(draft)), e => e.code === 'knowledgeSelectionInvalid');
    const confirmed = store.mutate(scope, draft.id, { version: 1 }, 'confirm');
    assert.equal(store.select(scope, refs(confirmed))[0].kind, kind);
    assert.throws(() => store.select({ ...scope, endDate: '2026-12-01' }, refs(confirmed)), e => e.code === 'knowledgeSelectionInvalid');
  }
});

test('B3 session sends snapshots, never all libraries; prepare-to-send edit is rejected before start', async t => {
  const dir = temp(t); const settings = configured(dir); const calls = [];
  const sessions = new SessionStore(dir, settings, async args => { calls.push(args); return { entries: [], error: null, text: 'ok' }; }, business);
  sessions.workspace.save({ revision: 0, skillsEnabled: true, knowledgeEnabled: true });
  const a = await sessions.create({ businessScope: scope }); const b = await sessions.create({});
  const memory = active(sessions.libraries.memories); const skill = active(sessions.libraries.skills);
  const scopedDraft = sessions.writeLibrary('memories', { ...fields, scopeMode: 'business', sessionId: a.id });
  assert.equal(scopedDraft.scope.asin, scope.asin); assert.equal(calls.length, 0);
  sessions.importing.set(a.id, new AbortController());
  assert.throws(() => sessions.writeLibrary('memories', { ...fields, scopeMode: 'business', sessionId: a.id }), e => e.code === 'sessionBusy'); sessions.importing.delete(a.id);
  assert.throws(() => sessions.writeLibrary('memories', { ...fields, scopeMode: 'business', sessionId: b.id }), e => e.code === 'libraryScopeRequired');
  const sent = await sessions.send(sessions.prepare(a.id, 'Use selected', [], [], [], refs(memory), refs(skill)), () => {});
  assert.equal(calls[0].tools.filter(tool => tool.name.startsWith('business_')).length, 4); assert.deepEqual(calls[0].tools.filter(tool => !tool.name.startsWith('business_')).map(tool => tool.name), ['library_catalog', 'library_skill_use', 'library_knowledge_read']); assert.deepEqual(calls[0].memories, [memory]); assert.deepEqual(calls[0].skills, [skill]);
  assert.equal(sent.messages[0].text, 'Use selected'); assert.deepEqual(sent.messages[0].memories, [memory]); assert.deepEqual(sent.messages[0].skills, [skill]);
  const stale = sessions.prepare(a.id, 'Next', [], [], [], refs(memory));
  sessions.writeLibrary('memories', { ...fields, content: 'Changed', version: 2 }, memory.id);
  const frames = []; await assert.rejects(sessions.send(stale, frame => frames.push(frame)), e => e.code === 'librarySelectionInvalid');
  assert.equal(frames.length, 0); assert.equal(calls.length, 1); assert.equal(sessions.get(a.id).messages[0].memories[0].version, 2);
  await sessions.send(sessions.prepare(b.id, 'Ordinary', [], [], [], [], refs(skill)), () => {});
  assert.deepEqual(calls[1].memories, []); assert.deepEqual(calls[1].tools.map(tool => tool.name), ['library_catalog', 'library_skill_use']);
  assert.equal(sessions.list().sessions.some(item => Object.hasOwn(item, 'memories')), false);
});

test('B4 actual Pi receives selected user data only; ordinary/probe isolation and explicit empty marker', async t => {
  const dir = temp(t); const settings = configured(dir); const requests = [];
  const sessions = new SessionStore(dir, settings, args => runPi({ ...args, fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return completion(); } }), business);
  sessions.workspace.save({ revision: 0, skillsEnabled: true, knowledgeEnabled: true });
  const a = await sessions.create({}); const b = await sessions.create({ businessScope: scope });
  const memory = active(sessions.libraries.memories); const skill = active(sessions.libraries.skills, { ...fields, content: 'SELECTED_SKILL', scopeMode: 'workspace' });
  active(sessions.libraries.memories, { ...fields, content: 'UNSELECTED_MEMORY', scopeMode: 'workspace' });
  const first = await sessions.send(sessions.prepare(a.id, 'Question', [], [], [], refs(memory), refs(skill)), () => {});
  assert.equal(first.lastError, null); assert.deepEqual(requests[0].tools.map(tool => tool.function.name), ['library_catalog', 'library_skill_use', 'library_knowledge_read']);
  assert.ok(JSON.stringify(requests[0]).includes('SELECTED_MEMORY')); assert.ok(JSON.stringify(requests[0]).includes('SELECTED_SKILL'));
  assert.ok(!JSON.stringify(requests[0]).includes('UNSELECTED_MEMORY')); assert.ok(!JSON.stringify(requests[0].messages[0]).includes('SELECTED_MEMORY'));
  const firstUser = requests[0].messages.filter(item => item.role === 'user').at(-1);
  assert.ok(JSON.stringify(firstUser).includes('当前记忆与技能选择'));
  assert.ok(libraryPrompt('Question', [memory], [skill]).length > 'Question'.length);
  sessions.writeLibrary('memories', { version: 2 }, memory.id, 'retire');
  await sessions.send(sessions.prepare(a.id, 'Followup'), () => {});
  const nextUser = requests[1].messages.filter(item => item.role === 'user').at(-1);
  assert.ok(JSON.stringify(nextUser).includes('当前记忆与技能选择'));
  assert.ok(!JSON.stringify(nextUser).includes('SELECTED_MEMORY')); assert.ok(JSON.stringify(requests[1]).includes('SELECTED_MEMORY'), 'historic selected content is not erased');
  await sessions.send(sessions.prepare(b.id, 'Other conversation'), () => {});
  assert.ok(!JSON.stringify(requests[2]).includes('SELECTED_MEMORY')); assert.equal(requests[2].tools.filter(tool => tool.function.name.startsWith('business_')).length, 4); assert.deepEqual(requests[2].tools.filter(tool => !tool.function.name.startsWith('business_')).map(tool => tool.function.name), ['library_catalog', 'library_skill_use', 'library_knowledge_read']);
  await runPi({ ...settings.resolve(a.selection), cwd: dir, text: 'probe', probe: true, memories: [memory], skills: [skill], fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return completion(); } });
  assert.ok(!JSON.stringify(requests[3]).includes('SELECTED_MEMORY')); assert.ok(!JSON.stringify(requests[3]).includes('当前记忆与技能选择'));
  assert.deepEqual(requests[3].tools.map(item => item.function.name), ['agent_connection_probe']);
});

test('B5 authenticated HTTP CRUD and real message route persist exact snapshots, reject stale before model', async t => {
  const dir = temp(t); configured(dir); const key = 'k'.repeat(64); const calls = [];
  const { server, sessions } = createAgentServer({ directory: dir, internalKey: key, businessClient: business, runner: async args => { calls.push(args); return { entries: [], error: null, text: 'Offline' }; } });
  sessions.workspace.save({ revision: 0, skillsEnabled: true, knowledgeEnabled: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}/api/agent`;
  const headers = { 'x-yfn-agent-key': key, 'content-type': 'application/json' };
  const call = (path, method = 'GET', data) => fetch(base + path, { method, headers, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
  const chat = await sessions.create({});
  assert.equal((await fetch(base + '/library/memories')).status, 401);
  assert.equal((await call('/library/unknown')).status, 400);
  assert.deepEqual(await (await call('/library/memories')).json(), { items: [] });
  const memoryResponse = await call('/library/memories', 'POST', { ...fields, scopeMode: 'workspace' }); assert.equal(memoryResponse.status, 201);
  const draft = await memoryResponse.json();
  const enabled = await (await call(`/library/memories/${draft.id}/activate`, 'POST', { version: 1 })).json();
  assert.equal(enabled.status, 'active');
  const skillDraft = await (await call('/library/skills', 'POST', { ...fields, content: 'SKILL_HTTP', scopeMode: 'workspace' })).json();
  const skill = await (await call(`/library/skills/${skillDraft.id}/activate`, 'POST', { version: 1 })).json();
  assert.equal(calls.length, 0);
  const response = await call(`/sessions/${chat.id}/messages`, 'POST', { text: 'Question', memoryRefs: refs(enabled), skillRefs: refs(skill) });
  assert.equal(response.status, 200);
  const frames = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(frames[0].type, 'start'); assert.equal(frames.at(-1).type, 'done');
  assert.deepEqual(frames.at(-1).session.messages[0].memories, [enabled]);
  assert.deepEqual(frames.at(-1).session.messages[0].skills, [skill]); assert.equal(calls.length, 1);
  const edit = await call(`/library/memories/${draft.id}`, 'PUT', { ...fields, content: 'Edited', version: 2 }); assert.equal(edit.status, 200);
  const stale = await call(`/sessions/${chat.id}/messages`, 'POST', { text: 'Stale', memoryRefs: refs(enabled) });
  assert.equal(stale.status, 409); assert.equal((await stale.json()).title, 'librarySelectionInvalid'); assert.equal(calls.length, 1);
  const conflict = await call(`/library/memories/${draft.id}/retire`, 'POST', { version: 2 }); assert.equal(conflict.status, 409); assert.equal((await conflict.json()).title, 'libraryVersionConflict');
  assert.equal((await call(`/library/memories/${draft.id}/retire`, 'POST', { version: 3 })).status, 200);
  const health = await (await call('/health')).json(); assert.equal(health.libraryManagement, true); assert.equal(health.textSkills, true);
  assert.equal(sessions.get(chat.id).messages[0].memories[0].content, fields.content);
});
