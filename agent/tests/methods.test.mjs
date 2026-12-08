import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { FolderStore } from '../src/folders.mjs';
import { MethodStore, validateCandidate } from '../src/methods.mjs';
import { createAgentServer } from '../src/server.mjs';
import { analysisCatalog, builtinDefinition } from '../src/analysis.mjs';
import { runPi } from '../src/pi-runtime.mjs';
import { writeJson } from '../src/storage.mjs';

const node = (id, parentId, title = `${id} 标题`, question = `${id} 的问题是什么？`, layoutSide = undefined) => ({ id, parentId, title, question, ...(layoutSide === undefined ? {} : { layoutSide }) });
const candidate = (over = {}) => ({
  title: '自定义调查方法',
  description: '说明',
  instructions: '按节点顺序核查。',
  nodes: [node('root', null), node('a', 'root'), node('b', 'a')],
  edges: [{ from: 'b', to: 'a', label: '跨链相关' }],
  ...over,
});
const ORDER = analysisCatalog().methods.map(item => item.id);
function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-methods-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function configured(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'fake-only', enabled: true, models: [model] };
  const settings = new SettingsStore(dir);
  settings.save({ revision: 0, channels: [channel], defaultSelection: { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' } });
  return { settings, selection: settings.read().defaultSelection };
}

test('F folders persist trimmed names, allow duplicates and reads create no files', t => {
  const dir = temp(t); const store = new FolderStore(dir);
  assert.deepEqual(store.list(), { folders: [] });
  assert.equal(existsSync(store.file), false);
  const first = store.create({ name: '  销售分析  ' }).folder;
  assert.equal(first.name, '销售分析');
  assert.match(first.id, /^folder-[0-9a-f-]{36}$/);
  assert.ok(first.createdAt && first.updatedAt);
  store.create({ name: '销售分析' });
  assert.equal(store.list().folders.length, 2, 'duplicate names are allowed');
  for (const patch of [{ name: '   ' }, { name: 'x'.repeat(61) }, { name: 'ok', extra: 1 }, { name: 42 }]) {
    assert.throws(() => store.create(patch), e => e.status === 400 && e.code === 'invalidInput');
  }
  const renamed = store.rename(first.id, { name: '改名后' }).folder;
  assert.equal(renamed.name, '改名后');
  assert.equal(renamed.createdAt, first.createdAt);
  assert.throws(() => store.rename('missing-folder', { name: 'x' }), e => e.status === 404 && e.code === 'folderNotFound');
  assert.throws(() => store.rename('bad id!', { name: 'x' }), e => e.status === 400 && e.code === 'invalidInput');
  const persisted = JSON.parse(readFileSync(store.file, 'utf8'));
  assert.equal(persisted.schemaVersion, 1);
  assert.equal(persisted.folders.length, 2);
});

test('F legacy sessions read as unfiled without rewrite; rename/move is metadata only and manual titles survive', async t => {
  const dir = temp(t); const f = configured(dir);
  const store = new SessionStore(dir, f.settings, async () => ({ entries: [], error: null, text: '离线回答' }), null);
  const folder = store.folders.create({ name: '分组' }).folder;
  const filed = await store.create({ folderId: folder.id });
  assert.equal(filed.folderId, folder.id);
  assert.equal((await store.create({})).folderId, null);
  await assert.rejects(store.create({ folderId: 'missing-folder' }), e => e.status === 404 && e.code === 'folderNotFound');
  await assert.rejects(store.create({ folderId: 42 }), e => e.code === 'invalidInput');

  const file = store.file(filed.id);
  const legacy = JSON.parse(readFileSync(file, 'utf8'));
  delete legacy.folderId; delete legacy.titleSource;
  writeJson(file, legacy);
  const before = readFileSync(file, 'utf8');
  assert.equal(store.get(filed.id).folderId, null);
  assert.equal(store.list().sessions.find(item => item.id === filed.id).folderId, null);
  assert.equal(readFileSync(file, 'utf8'), before, 'reading a legacy record writes nothing');

  const other = store.folders.create({ name: '另一个分组' }).folder;
  const renamed = store.metadata(filed.id, { title: '  手工标题  ', folderId: other.id });
  assert.equal(renamed.title, '手工标题');
  assert.equal(renamed.folderId, other.id);
  assert.equal(renamed.state, 'idle');
  assert.equal(renamed.dataAccess, legacy.dataAccess);
  assert.deepEqual(renamed.selection, legacy.selection);
  assert.deepEqual(renamed.messages, []);
  assert.equal(store.metadata(filed.id, { folderId: null }).folderId, null);
  for (const patch of [{}, { title: '' }, { title: 'x'.repeat(121) }, { folderId: 'missing-folder' }, { businessScope: {} }]) {
    const expected = patch.folderId === 'missing-folder' ? 404 : 400;
    assert.throws(() => store.metadata(filed.id, patch), e => e.status === expected);
  }
  assert.throws(() => store.metadata(filed.id, { folderId: 'missing-folder' }), e => e.code === 'folderNotFound');
  assert.throws(() => store.metadata('missing-session', { title: 'x' }), e => e.code === 'sessionNotFound');

  await store.send(store.prepare(filed.id, '第一条消息不应覆盖手工标题'), () => {});
  assert.equal(store.get(filed.id).title, '手工标题', 'manual title is never replaced by auto title');
  await store.send(store.prepare(filed.id, '第二条'), () => {});
  assert.equal(store.get(filed.id).title, '手工标题');

  let finish; const busy = new SessionStore(dir, f.settings, () => new Promise(resolve => { finish = resolve; }), null);
  const running = await busy.create({});
  const operation = busy.send(busy.prepare(running.id, '运行中'), () => {});
  assert.throws(() => busy.metadata(running.id, { title: 'x' }), e => e.status === 409 && e.code === 'sessionBusy');
  finish({ entries: [], error: null, text: '完成' });
  await operation;
  assert.equal(busy.metadata(running.id, { title: '运行结束后可改名' }).title, '运行结束后可改名');
});

test('session summaries expose only the latest user message method without changing session files', async t => {
  const dir = temp(t); const f = configured(dir);
  const store = new SessionStore(dir, f.settings, async () => ({ entries: [], error: null, text: '离线回答' }), null);
  const session = await store.create({});
  const record = JSON.parse(readFileSync(store.file(session.id), 'utf8'));
  record.messages = [{ id: randomUUID(), role: 'user', text: '问题', thinking: '', timestamp: record.updatedAt,
    analysisMethod: { id: 'daily-overview', version: 1, title: '昨日销售与利润总览' } }];
  writeJson(store.file(session.id), record);
  const before = readFileSync(store.file(session.id), 'utf8');
  assert.deepEqual(store.list().sessions[0].lastAnalysisMethod, record.messages[0].analysisMethod);
  assert.equal(readFileSync(store.file(session.id), 'utf8'), before);
  record.messages.push({ id: randomUUID(), role: 'user', text: '自由提问', thinking: '', timestamp: record.updatedAt });
  writeJson(store.file(session.id), record);
  assert.equal(store.list().sessions[0].lastAnalysisMethod, null);
});

test('M builtin catalog stays a virtual v1 baseline, custom methods version once and history is immutable', t => {
  const dir = temp(t); const store = new MethodStore(dir);
  assert.deepEqual(store.list().methods.map(item => [item.id, item.version]), ORDER.map(id => [id, 1]));
  assert.equal(existsSync(store.directory), false, 'reading the catalog creates no files');
  const baseline = store.current('asin-ads');
  assert.equal(baseline.origin, 'builtin');
  assert.equal(baseline.version, 1);
  assert.equal(baseline.updatedAt, null);
  assert.equal(baseline.instructions, builtinDefinition('asin-ads').instructions);
  assert.deepEqual(store.history('asin-ads').versions.map(item => item.version), [1]);
  assert.equal(existsSync(store.directory), false);
  assert.throws(() => store.current('unknown-method'), e => e.status === 404 && e.code === 'analysisMethodNotFound');
  assert.throws(() => store.history('unknown-method'), e => e.status === 404 && e.code === 'analysisMethodNotFound');
  assert.equal(store.list().methods[0].instructions, undefined, 'list stays the public catalog shape');

  const created = store.create({ confirmed: true, candidate: candidate() });
  assert.match(created.id, /^method-/);
  assert.equal(created.version, 1);
  assert.equal(created.origin, 'custom');
  assert.ok(created.updatedAt);
  const second = store.update(created.id, { confirmed: true, baseVersion: 1, candidate: candidate({ title: '第二版' }) });
  assert.equal(second.version, 2);
  assert.equal(second.title, '第二版');
  const history = store.history(created.id).versions;
  assert.deepEqual(history.map(item => item.version), [2, 1], 'history is newest first');
  assert.equal(history[1].title, created.title);
  assert.equal(store.list().methods.at(-1).id, created.id);
  const before = readFileSync(store.file(created.id), 'utf8');
  assert.throws(() => store.update(created.id, { confirmed: true, baseVersion: 1, candidate: candidate({ title: '冲突' }) }), e => e.status === 409 && e.code === 'staleRevision');
  assert.equal(readFileSync(store.file(created.id), 'utf8'), before, 'a stale save writes nothing');
  assert.equal(store.current(created.id).version, 2);
  assert.throws(() => store.create({ candidate: candidate() }), e => e.code === 'invalidInput');
  assert.throws(() => store.update(created.id, { baseVersion: 2, candidate: candidate() }), e => e.code === 'invalidInput');
  assert.equal(store.current(created.id).version, 2);
  assert.throws(() => store.update('bad id!', { confirmed: true, baseVersion: 1, candidate: candidate() }), e => e.status === 400 && e.code === 'invalidInput');
  const stored = JSON.parse(readFileSync(store.file(created.id), 'utf8'));
  assert.equal(stored.schemaVersion, 1);
  assert.deepEqual(stored.versions.map(item => item.version), [1, 2], 'one atomic file holds current and history');
});

test('M editing a builtin keeps baseline v1 and saves the first user version as builtin v2', t => {
  const dir = temp(t); const store = new MethodStore(dir);
  const edited = store.update('daily-overview', { confirmed: true, baseVersion: 1, candidate: candidate({ title: '我的总览' }) });
  assert.equal(edited.id, 'daily-overview');
  assert.equal(edited.version, 2);
  assert.equal(edited.origin, 'builtin');
  const history = store.history('daily-overview').versions;
  assert.deepEqual(history.map(item => [item.version, item.origin]), [[2, 'builtin'], [1, 'builtin']]);
  assert.equal(history[1].title, builtinDefinition('daily-overview').title);
  assert.equal(history[1].updatedAt, null);
  const listed = store.list().methods.find(item => item.id === 'daily-overview');
  assert.equal(listed.version, 2);
  assert.equal(listed.title, '我的总览');
  assert.equal(store.list().methods.length, 4);
  const stored = JSON.parse(readFileSync(store.file('daily-overview'), 'utf8'));
  assert.deepEqual(stored.versions.map(item => item.version), [2], 'the builtin v1 baseline is never rewritten');
  assert.equal(store.update('daily-overview', { confirmed: true, baseVersion: 2, candidate: candidate() }).version, 3);
  assert.deepEqual(store.history('daily-overview').versions.map(item => item.version), [3, 2, 1]);
});

test('M graph candidate validation rejects malformed structure without writing', t => {
  const dir = temp(t); const store = new MethodStore(dir);
  const tooManyNodes = Array.from({ length: 64 }, (_, index) => node(index === 0 ? 'root' : `n${index}`, index === 0 ? null : 'root', '标题', '问题'.repeat(700)));
  const cases = [
    { title: '' }, { title: 'x'.repeat(101) }, { description: 'x'.repeat(1001) }, { instructions: 'x'.repeat(12001) },
    { nodes: [] }, { nodes: tooManyNodes },
    { nodes: [node('root', null), node('a', 'root'), node('a', 'root')] },
    { nodes: [node('root', null), node('b', null)] },
    { nodes: [node('root', null), node('a', 'ghost')] },
    { nodes: [node('root', null), node('a', 'b'), node('b', 'a')] },
    { nodes: [node('root', null), node('a', 'a')] },
    { nodes: [node('root', null, '', '问题')] },
    { nodes: [node('root', null, '标题', '')] },
    { nodes: [node('root', null), { ...node('a', 'root'), extra: 1 }] },
    { edges: [{ from: 'a', to: 'ghost', label: '' }] },
    { edges: [{ from: 'a', to: 'a', label: '' }] },
    { nodes: [node('root', null), node('a', 'root'), node('b', 'root')], edges: [{ from: 'a', to: 'b', label: '' }, { from: 'a', to: 'b', label: '重复' }] },
    { edges: [{ from: 'root', to: 'a', label: '重复父子' }] },
    { edges: [{ from: 'b', to: 'a', label: 'x'.repeat(201) }] },
    { edges: Array.from({ length: 129 }, () => ({ from: 'b', to: 'a', label: '' })) },
    { edges: 'none' }, { extra: true },
  ];
  for (const patch of cases) assert.throws(() => validateCandidate(candidate(patch)), e => e.status === 400 && e.code === 'invalidInput');
  // Cross edges are directed: a reverse feedback pair is a distinct edge; only the same ordered pair repeats.
  const siblings = [node('root', null), node('a', 'root'), node('b', 'root')];
  const feedback = validateCandidate(candidate({ nodes: siblings, edges: [{ from: 'a', to: 'b', label: '支持' }, { from: 'b', to: 'a', label: '反馈' }] }));
  assert.deepEqual(feedback.edges, [{ from: 'a', to: 'b', label: '支持' }, { from: 'b', to: 'a', label: '反馈' }], 'both directions of one pair stay valid');
  assert.throws(() => validateCandidate(candidate({ nodes: siblings, edges: [{ from: 'b', to: 'a', label: '' }, { from: 'b', to: 'a', label: '重复' }] })), e => e.status === 400 && e.code === 'invalidInput', 'same-direction duplicate is rejected');
  assert.throws(() => store.create({ confirmed: true, candidate: candidate({ title: '' }) }), e => e.code === 'invalidInput');
  assert.equal(existsSync(store.directory), false, 'rejected candidates never write');
  const minimal = validateCandidate(candidate({ description: '', instructions: '', edges: [], nodes: [node('root', null)] }));
  assert.deepEqual(minimal.edges, []);
  assert.equal(minimal.nodes.length, 1);
  assert.equal(minimal.nodes[0].parentId, null);
  const created = store.create({ confirmed: true, candidate: minimal });
  assert.equal(store.current(created.id).nodes.length, 1);
});

test('S an explicit older version is refused before the model call and the prepared snapshot drives prompt and graph', async t => {
  const dir = temp(t); const f = configured(dir); const calls = [];
  const store = new SessionStore(dir, f.settings, async args => { calls.push(args); return { entries: [], error: null, text: '离线回答' }; }, null);
  const session = await store.create({});
  const prepared = store.prepare(session.id, '分析', undefined, [], [], [], [], null, 'daily-overview', 1);
  assert.equal(prepared.analysisMethod.version, 1);
  assert.equal(prepared.analysisMethod.title, builtinDefinition('daily-overview').title);
  // A save that lands between preparation and send must not change this turn's method.
  store.methods.update('daily-overview', { confirmed: true, baseVersion: 1, candidate: candidate({ title: '运行前改名' }) });
  const result = await store.send(prepared, () => {});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].analysisMethod.version, 1);
  assert.equal(calls[0].analysisMethod.title, builtinDefinition('daily-overview').title);
  assert.deepEqual(result.messages[0].analysisMethod, { id: 'daily-overview', version: 1, title: builtinDefinition('daily-overview').title });
  assert.equal(store.methods.current('daily-overview').version, 2, 'the explicit save still happened');
  assert.throws(() => store.prepare(session.id, '再来', undefined, [], [], [], [], null, 'daily-overview', 1), e => e.status === 409 && e.code === 'staleRevision');
  assert.equal(calls.length, 1, 'a stale explicit version never reaches the model');
  assert.equal(store.get(session.id).messages.length, 2);
  assert.equal(store.prepare(session.id, '当前版本', undefined, [], [], [], [], null, 'daily-overview').analysisMethod.version, 2, 'legacy callers still select the current version');
  assert.throws(() => store.prepare(session.id, '版本无方法', undefined, [], [], [], [], null, null, 1), e => e.code === 'invalidInput');
  assert.throws(() => store.prepare(session.id, '版本非法', undefined, [], [], [], [], null, 'daily-overview', 0), e => e.code === 'invalidInput');
});

test('S graph collection uses the same prepared snapshot when the method is edited mid-run', async t => {
  const dir = temp(t); const f = configured(dir);
  let store;
  const custom = new MethodStore(dir).create({ confirmed: true, candidate: candidate() });
  let saved = null;
  const runner = async () => {
    // A user save lands while this turn is still running; it must not leak into the graph below.
    saved = store.methods.update(custom.id, { confirmed: true, baseVersion: 1, candidate: candidate({ title: '运行中改名', nodes: [node('only', null)], edges: [] }) });
    return { entries: [], error: null, text: '结论。\n\n```agent-analysis\n' + JSON.stringify({ methodId: custom.id, nodes: [{ id: 'a', status: 'hypothesis', summary: '待验证', evidenceIds: [] }] }) + '\n```' };
  };
  store = new SessionStore(dir, f.settings, runner, null);
  const session = await store.create({});
  const prepared = store.prepare(session.id, '继续调查', undefined, [], [], [], [], null, custom.id, 1);
  const result = await store.send(prepared, () => {});
  assert.equal(saved.version, 2);
  const message = result.messages.at(-1);
  assert.equal(message.analysisIssue, undefined);
  assert.equal(message.text, '结论。');
  assert.equal(message.analysisGraph.methodId, custom.id);
  assert.equal(message.analysisGraph.methodVersion, 1, 'graph keeps the snapshot version, not the saved v2');
  assert.deepEqual(message.analysisGraph.nodes.map(item => item.id), ['root', 'a', 'b'], 'graph keeps the snapshot topology');
  assert.equal(message.analysisGraph.title, custom.title);
  assert.equal(message.analysisGraph.nodes.find(item => item.id === 'a').status, 'hypothesis');
  assert.equal(store.methods.current(custom.id).version, 2);
});

test('F/M/S HTTP routes keep the existing auth, expose folders, versioned methods and session metadata', async t => {
  const dir = temp(t); configured(dir); const key = 'k'.repeat(64); const calls = [];
  const { server, sessions } = createAgentServer({ directory: dir, internalKey: key, businessClient: null, runner: async args => { calls.push(args); return { entries: [], error: null, text: '离线回答' }; } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}/api/agent`;
  const headers = { 'x-yfn-agent-key': key, 'content-type': 'application/json' };
  const call = (path, method = 'GET', data) => fetch(base + path, { method, headers, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
  assert.equal((await fetch(base + '/folders')).status, 401);
  assert.equal((await fetch(base + '/analysis/methods')).status, 401);
  assert.deepEqual(await (await call('/folders')).json(), { folders: [] });
  const createdFolder = await call('/folders', 'POST', { name: '  分组  ' });
  assert.equal(createdFolder.status, 201);
  const folder = (await createdFolder.json()).folder;
  assert.equal(folder.name, '分组');
  const renamedFolder = await call(`/folders/${folder.id}`, 'PUT', { name: '改名分组' });
  assert.equal(renamedFolder.status, 200);
  assert.equal((await renamedFolder.json()).folder.name, '改名分组');
  assert.equal((await call('/folders/missing-folder', 'PUT', { name: 'x' })).status, 404);
  assert.equal((await call('/folders', 'POST', { name: '' })).status, 400);
  assert.equal((await call('/folders/bad id!', 'PUT', { name: 'x' })).status, 400);

  const listed = await (await call('/analysis/methods')).json();
  assert.deepEqual(Object.keys(listed), ['methods']);
  assert.deepEqual(listed.methods.map(item => item.version), ORDER.map(() => 1));
  const posted = await call('/analysis/methods', 'POST', { confirmed: true, candidate: candidate() });
  assert.equal(posted.status, 201);
  const method = (await posted.json()).method;
  assert.equal(method.version, 1);
  assert.equal((await call('/analysis/methods', 'POST', { candidate: candidate() })).status, 400);
  assert.equal((await call('/analysis/methods', 'POST', { confirmed: true, candidate: candidate({ nodes: [] }) })).status, 400);
  assert.equal((await (await call(`/analysis/methods/${method.id}`)).json()).method.id, method.id);
  assert.deepEqual((await (await call(`/analysis/methods/${method.id}/history`)).json()).versions.map(item => item.version), [1]);
  assert.equal((await call('/analysis/methods/unknown-method')).status, 404);
  const updated = await call(`/analysis/methods/${method.id}`, 'PUT', { confirmed: true, baseVersion: 1, candidate: candidate({ title: '第二版' }) });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).method.version, 2);
  const stale = await call(`/analysis/methods/${method.id}`, 'PUT', { confirmed: true, baseVersion: 1, candidate: candidate() });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).title, 'staleRevision');

  const session = await sessions.create({});
  const renamed = await call(`/sessions/${session.id}/metadata`, 'PATCH', { title: '手工标题', folderId: folder.id });
  assert.equal(renamed.status, 200);
  const view = await renamed.json();
  assert.equal(view.title, '手工标题');
  assert.equal(view.folderId, folder.id);
  assert.equal(view.state, 'idle');
  assert.deepEqual(view.messages, []);
  assert.equal((await (await call('/sessions')).json()).sessions.find(item => item.id === session.id).folderId, folder.id);
  assert.equal((await call(`/sessions/${session.id}/metadata`, 'PATCH', { folderId: null })).status, 200);
  assert.equal((await call(`/sessions/${session.id}/metadata`, 'PATCH', { title: '' })).status, 400);
  assert.equal((await call(`/sessions/${session.id}/metadata`, 'PATCH', { dataAccess: 'workspace' })).status, 400);
  assert.equal((await call(`/sessions/${session.id}/messages`, 'POST', { text: '问题', analysisMethodId: method.id, analysisMethodVersion: 1 })).status, 409);
  assert.equal(calls.length, 0, 'a stale explicit selection never reaches the model');
  const sent = await call(`/sessions/${session.id}/messages`, 'POST', { text: '问题', analysisMethodId: method.id, analysisMethodVersion: 2 });
  assert.equal(sent.status, 200);
  const frames = (await sent.text()).trim().split('\n').map(JSON.parse);
  assert.equal(frames.at(-1).type, 'done');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].analysisMethod.version, 2);
  assert.deepEqual(frames.at(-1).session.messages[0].analysisMethod, { id: method.id, version: 2, title: '第二版' });
  assert.equal(frames.at(-1).session.title, '手工标题');
});

test('S a selected v2 prompt stays exactly the v2 snapshot when v3 is saved in flight', async t => {
  const dir = temp(t); const f = configured(dir); const requests = [];
  const completion = text => new Response([
    { id: 'chat_offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] },
    { id: 'chat_offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } },
  ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
  const fetchStub = async (_url, init) => { requests.push(JSON.parse(init.body)); return completion('离线回答'); };
  const store = new SessionStore(dir, f.settings, args => runPi({ ...args, fetch: fetchStub }), null);
  const session = await store.create({});
  store.methods.update('daily-overview', { confirmed: true, baseVersion: 1, candidate: candidate({ title: '总览 v2', instructions: 'V2_ONLY_INSTRUCTION 先核对币种与覆盖。' }) });
  const prepared = store.prepare(session.id, '分析昨日销售', undefined, [], [], [], [], null, 'daily-overview', 2);
  assert.equal(prepared.analysisMethod.version, 2);
  // A later save (v3) happens between preparation and the actual model request.
  store.methods.update('daily-overview', { confirmed: true, baseVersion: 2, candidate: candidate({ title: '总览 v3', instructions: 'V3_ONLY_INSTRUCTION 只看利润。' }) });
  const result = await store.send(prepared, () => {});
  assert.equal(requests.length, 1, JSON.stringify(result.lastError));
  const prompt = JSON.stringify(requests[0].messages.filter(message => message.role === 'user').at(-1));
  assert.ok(prompt.includes('id=daily-overview'), 'method prompt is present');
  assert.ok(prompt.includes('version=2'), 'the prompt states the selected v2');
  assert.ok(prompt.includes('V2_ONLY_INSTRUCTION'), 'v2 instructions reach the model');
  assert.ok(!prompt.includes('V3_ONLY_INSTRUCTION'), 'the newer saved version never leaks into this turn');
  assert.deepEqual(result.messages[0].analysisMethod, { id: 'daily-overview', version: 2, title: '总览 v2' });
  assert.equal(store.methods.current('daily-overview').version, 3);
});

// Shared offline completion: the actual SDK is used, only the transport is faked.
const sseCompletion = text => new Response([
  { id: 'chat_offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] },
  { id: 'chat_offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } },
].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });

// B4: optional node layoutSide is display metadata that survives validation, save, current, history,
// catalog and the analysis graph snapshot; malformed sides are rejected and legacy nodes stay untouched.
test('B4 optional layoutSide round-trips through save, current, history, catalog and the graph snapshot; legacy nodes stay unchanged', async t => {
  const dir = temp(t); const f = configured(dir); const store = new MethodStore(dir);
  const sided = candidate({ nodes: [node('root', null), node('a', 'root', undefined, undefined, 'left'), node('b', 'a', undefined, undefined, 'right')] });
  const validated = validateCandidate(sided);
  assert.equal(validated.nodes.find(item => item.id === 'a').layoutSide, 'left');
  assert.equal(validated.nodes.find(item => item.id === 'b').layoutSide, 'right');
  assert.equal(Object.hasOwn(validated.nodes[0], 'layoutSide'), false, 'the root never gets a synthesized side');
  for (const bad of ['center', 'LEFT', 'Left', '', 1, null, true, {}, ['left']]) {
    const nodes = [node('root', null), { ...node('a', 'root'), layoutSide: bad }];
    assert.throws(() => validateCandidate(candidate({ nodes })), e => e.status === 400 && e.code === 'invalidInput', String(bad));
  }
  const created = store.create({ confirmed: true, candidate: validated });
  assert.equal(store.current(created.id).nodes.find(item => item.id === 'a').layoutSide, 'left');
  assert.equal(store.history(created.id).versions[0].nodes.find(item => item.id === 'b').layoutSide, 'right');
  assert.equal(store.list().methods.at(-1).nodes.find(item => item.id === 'a').layoutSide, 'left');
  const second = store.update(created.id, { confirmed: true, baseVersion: 1, candidate: { ...validated, title: '带左右分支的方法 v2' } });
  assert.equal(second.version, 2);
  assert.equal(store.current(created.id).nodes.find(item => item.id === 'b').layoutSide, 'right');
  const stored = JSON.parse(readFileSync(store.file(created.id), 'utf8'));
  assert.deepEqual(stored.versions.map(item => item.version), [1, 2]);
  assert.equal(stored.versions[0].nodes.find(item => item.id === 'a').layoutSide, 'left', 'history v1 keeps its side');
  assert.deepEqual(Object.keys(stored.versions[1].nodes[0]), ['id', 'parentId', 'title', 'question'], 'a legacy node keeps no side field');

  const legacy = store.create({ confirmed: true, candidate: candidate() });
  for (const item of store.current(legacy.id).nodes) assert.equal(Object.hasOwn(item, 'layoutSide'), false);
  store.update(legacy.id, { confirmed: true, baseVersion: 1, candidate: candidate({ title: '旧方法改名' }) });
  const legacyStored = JSON.parse(readFileSync(store.file(legacy.id), 'utf8'));
  for (const version of legacyStored.versions) for (const item of version.nodes) assert.equal(Object.hasOwn(item, 'layoutSide'), false, 'no side is ever synthesized for a legacy node');

  // The real SDK payload of a normal chat turn carries the optional side only as display metadata, and the
  // validated graph snapshot keeps it on the historical nodes without changing topology or edges.
  const requests = [];
  const fetchStub = async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return sseCompletion('结论。\n\n```agent-analysis\n' + JSON.stringify({ methodId: created.id, nodes: [{ id: 'a', status: 'hypothesis', summary: '待验证', evidenceIds: [] }] }) + '\n```');
  };
  const sessions = new SessionStore(dir, f.settings, args => runPi({ ...args, fetch: fetchStub }), null);
  const session = await sessions.create({});
  const prepared = sessions.prepare(session.id, '按方法分析', undefined, [], [], [], [], null, created.id, 2);
  const result = await sessions.send(prepared, () => {});
  assert.equal(requests.length, 1, JSON.stringify(result.lastError));
  const userMessage = requests[0].messages.filter(message => message.role === 'user').at(-1);
  const promptText = typeof userMessage.content === 'string' ? userMessage.content : userMessage.content.map(part => part.text ?? '').join('');
  const prompt = JSON.stringify(userMessage);
  assert.ok(prompt.includes('布局=left'), 'the stored side reaches the model as display metadata');
  assert.ok(prompt.includes('显示元数据'), 'the prompt states that the side is display metadata only');
  // The node directory must be real lines, not one long line escaped with literal backslash-n separators.
  const promptLines = promptText.split('\n');
  assert.equal(promptText.split('\n\n').length > 1, true, 'the prompt keeps multi-line sections');
  for (const id of ['root', 'a', 'b']) assert.ok(promptLines.some(line => line.startsWith(`- ${id} | `)), `node ${id} has its own line`);
  assert.equal(promptLines.some(line => line.includes(String.fromCharCode(92) + 'n')), false, 'no literal backslash-n separator is emitted');
  assert.ok(promptLines.some(line => line.includes('显式跨链边')), 'the edges line is its own line');
  const graph = result.messages.at(-1).analysisGraph;
  assert.equal(graph.methodVersion, 2);
  assert.equal(graph.nodes.find(item => item.id === 'a').layoutSide, 'left');
  assert.equal(graph.nodes.find(item => item.id === 'b').layoutSide, 'right');
  assert.equal(Object.hasOwn(graph.nodes[0], 'layoutSide'), false, 'the root snapshot keeps no side');
  assert.deepEqual(graph.nodes.map(item => [item.id, item.parentId]), [['root', null], ['a', 'root'], ['b', 'a']], 'topology is unchanged');
  assert.deepEqual(graph.edges, candidate().edges);
});
