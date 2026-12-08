import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { KnowledgeStore } from '../src/knowledge.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { createAgentServer } from '../src/server.mjs';
import { runPi } from '../src/pi-runtime.mjs';

const scope = { sourceAccount: 'offline-shop', marketId: '49', asin: 'B012345678', displayCurrency: 'EUR', endDate: '2026-11-06' };
const input = { kind: 'goal', title: '利润目标', content: 'USER_CONFIRMED_GOAL', source: '用户经营计划', validFrom: '2026-11-01', validTo: '2026-11-30' };
const refs = entry => [{ id: entry.id, version: entry.version }];
function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-m6-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function configured(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'offline-only', enabled: true, models: [model] };
  const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
  const settings = new SettingsStore(dir); settings.save({ revision: 0, channels: [channel], defaultSelection: selection }); return settings;
}
const business = { validateScope: async value => structuredClone(value), get: async () => { throw Error('No business request allowed'); } };
function confirmed(store, scopeValue = scope, value = input) { const draft = store.create(scopeValue, value); return store.mutate(scopeValue, draft.id, { version: draft.version }, 'confirm'); }
function completion() {
  return new Response('data: ' + JSON.stringify({ id: 'offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: { role: 'assistant', content: '离线回复' }, finish_reason: null }] }) + '\n\ndata: ' + JSON.stringify({ id: 'offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } }) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

test('knowledge is lazy, explicit draft/confirmation/edit/retirement with retained immutable versions', t => {
  const dir = temp(t); const store = new KnowledgeStore(dir);
  assert.deepEqual(store.list(scope), { asOf: scope.endDate, items: [] }); assert.equal(existsSync(join(dir, 'knowledge.json')), false);
  const draft = store.create(scope, input); assert.equal(draft.status, 'draft'); assert.equal(draft.confirmedAt, null);
  assert.throws(() => store.select(scope, refs(draft)), e => e.code === 'knowledgeSelectionInvalid');
  const active = store.mutate(scope, draft.id, { version: 1 }, 'confirm');
  assert.equal(active.version, 2); assert.ok(active.confirmedAt);
  const snapshot = store.select(scope, refs(active))[0];
  const edited = store.mutate(scope, active.id, { ...input, content: 'NEW_DRAFT', version: 2 }, 'edit');
  assert.equal(edited.status, 'draft'); assert.equal(edited.confirmedAt, null);
  assert.throws(() => store.mutate(scope, active.id, { version: 2 }, 'retire'), e => e.code === 'knowledgeVersionConflict');
  assert.throws(() => store.select(scope, refs(active)), e => e.code === 'knowledgeSelectionInvalid');
  const reconfirmed = store.mutate(scope, edited.id, { version: 3 }, 'confirm');
  const retired = store.mutate(scope, edited.id, { version: 4 }, 'retire');
  assert.equal(retired.status, 'retired'); assert.equal(retired.version, 5);
  assert.throws(() => store.select(scope, refs(reconfirmed)), e => e.code === 'knowledgeSelectionInvalid');
  assert.equal(snapshot.content, input.content); assert.equal(snapshot.version, 2);
  assert.deepEqual(new KnowledgeStore(dir).read().entries.map(entry => entry.version), [1, 2, 3, 4, 5]);
});

test('selection enforces exact identity/currency, cutoff dates and bounded explicit refs', t => {
  const store = new KnowledgeStore(temp(t)); const active = confirmed(store);
  for (const [key, value] of [['sourceAccount', 'other'], ['marketId', 'other'], ['asin', 'B099999999'], ['displayCurrency', 'CNY']]) {
    const other = { ...scope, [key]: value };
    assert.deepEqual(store.list(other).items, []);
    assert.throws(() => store.select(other, refs(active)), e => e.code === 'knowledgeNotFound');
  }
  for (const endDate of [input.validFrom, input.validTo]) assert.equal(store.select({ ...scope, endDate }, refs(active)).length, 1);
  for (const endDate of ['2026-10-31', '2026-12-01']) assert.throws(() => store.select({ ...scope, endDate }, refs(active)), e => e.code === 'knowledgeSelectionInvalid');
  assert.deepEqual(store.select(null), []);
  assert.throws(() => store.select(null, refs(active)), e => e.code === 'knowledgeScopeRequired');
  for (const list of [null, [...refs(active), ...refs(active)], Array(6).fill(refs(active)[0]), [{ ...refs(active)[0], scope }]]) assert.throws(() => store.select(scope, list), e => e.code === 'invalidInput');
  for (const patch of [{ validFrom: '2026-02-30' }, { validTo: '2026-10-01' }, { source: '' }, { content: 'x'.repeat(2001) }, { scope }, { status: 'confirmed' }]) assert.throws(() => store.create(scope, { ...input, ...patch }), e => e.code === 'invalidInput');
});

test('confirmation detects exact-title overlapping conflicts without guessing semantic equivalence', t => {
  const store = new KnowledgeStore(temp(t)); const first = confirmed(store);
  const overlap = store.create(scope, { ...input, title: ' 利润目标 ', content: 'OTHER_VALUE' });
  assert.throws(() => store.mutate(scope, overlap.id, { version: 1 }, 'confirm'), e => e.code === 'knowledgeConflict');
  const disjoint = confirmed(store, scope, { ...input, validFrom: '2026-12-01', validTo: '2026-12-31' });
  assert.equal(disjoint.status, 'confirmed');
  store.mutate(scope, first.id, { version: first.version }, 'retire');
  assert.equal(store.mutate(scope, overlap.id, { version: 1 }, 'confirm').status, 'confirmed');
});

test('session maintenance never invokes model; stale prepared refs rejected and sent snapshots stay immutable', async t => {
  const dir = temp(t); const settings = configured(dir); const calls = [];
  const store = new SessionStore(dir, settings, async args => { calls.push(args); return { entries: [], error: null, text: 'ok' }; }, business);
  store.workspace.save({ revision: 0, skillsEnabled: true, knowledgeEnabled: true });
  const a = await store.create({ businessScope: scope }); const b = await store.create({ businessScope: { ...scope, asin: 'B099999999' } });
  const draft = store.writeKnowledge(a.id, input); const active = store.writeKnowledge(a.id, { version: 1 }, draft.id, 'confirm');
  assert.equal(calls.length, 0); assert.deepEqual(store.knowledge(b.id).items, []);
  store.importing.set(a.id, new AbortController());
  assert.throws(() => store.writeKnowledge(a.id, input), e => e.code === 'sessionBusy'); store.importing.delete(a.id);
  const prepared = store.prepare(a.id, '只看本轮目标', [], [], refs(active));
  const sent = await store.send(prepared, () => {});
  assert.equal(calls.length, 1); assert.equal(calls[0].tools.filter(tool => tool.name.startsWith('business_')).length, 4); assert.deepEqual(calls[0].tools.filter(tool => !tool.name.startsWith('business_')).map(tool => tool.name), ['library_catalog', 'library_knowledge_read']);
  assert.equal(sent.messages[0].text, '只看本轮目标'); assert.deepEqual(sent.messages[0].knowledge, [active]);
  const stale = store.prepare(a.id, 'next', [], [], refs(active));
  store.writeKnowledge(a.id, { version: active.version }, active.id, 'retire');
  await assert.rejects(store.send(stale, () => {}), e => e.code === 'knowledgeSelectionInvalid');
  assert.equal(calls.length, 1); assert.equal(store.get(a.id).messages[0].knowledge[0].status, 'confirmed');
  assert.equal(store.get(a.id).messages[0].knowledge[0].version, 2);
  assert.equal(store.list().sessions[0].knowledge, undefined);
});

test('real Pi offline requests include only selected knowledge as user data; history is marked historical and ordinary/probe isolated', async t => {
  const dir = temp(t); const settings = configured(dir); const requests = [];
  const store = new SessionStore(dir, settings, args => runPi({ ...args, fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return completion(); } }), business);
  store.workspace.save({ revision: 0, skillsEnabled: true, knowledgeEnabled: true });
  const a = await store.create({ businessScope: scope }); const b = await store.create({});
  const active = confirmed(store.knowledgeStore);
  confirmed(store.knowledgeStore, scope, { ...input, title: '未选目标', content: 'UNSELECTED_SECRET_GOAL' });
  const result = await store.send(store.prepare(a.id, '分析', [], [], refs(active)), () => {});
  assert.equal(result.lastError, null);
  assert.ok(JSON.stringify(requests[0]).includes(input.content));
  assert.ok(!JSON.stringify(requests[0].messages[0]).includes(input.content));
  assert.ok(!JSON.stringify(requests[0]).includes('UNSELECTED_SECRET_GOAL'));
  assert.equal(requests[0].tools.filter(tool => tool.function.name.startsWith('business_')).length, 4); assert.deepEqual(requests[0].tools.filter(tool => !tool.function.name.startsWith('business_')).map(tool => tool.function.name), ['library_catalog', 'library_knowledge_read']);
  store.writeKnowledge(a.id, { version: active.version }, active.id, 'retire');
  await store.send(store.prepare(a.id, '继续，不选知识'), () => {});
  const latestUser = requests[1].messages.filter(message => message.role === 'user').at(-1);
  assert.ok(JSON.stringify(latestUser).includes('当前经营知识选择')); assert.ok(JSON.stringify(latestUser).includes('entries\\":[]') || JSON.stringify(latestUser).includes('entries":[]'));
  assert.ok(JSON.stringify(requests[1]).includes(input.content), 'original sent data remains in history');
  await store.send(store.prepare(b.id, '普通聊天'), () => {});
  assert.ok(!JSON.stringify(requests[2]).includes(input.content)); assert.ok(!JSON.stringify(requests[2]).includes('当前经营知识选择')); assert.equal(requests[2].tools?.length ?? 0, 0);
  const selected = settings.resolve(a.selection);
  await runPi({ ...selected, cwd: dir, text: 'probe', probe: true, businessScope: scope, knowledge: [active], fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return completion(); } });
  assert.ok(!JSON.stringify(requests[3]).includes(input.content)); assert.ok(!JSON.stringify(requests[3]).includes('当前经营知识选择'));
  assert.equal(requests[3].tools[0].function.name, 'agent_connection_probe');
});

test('knowledge HTTP routes preserve auth, scoped host identity, versions and pre-model rejection', async t => {
  const dir = temp(t); configured(dir); const key = 'k'.repeat(64); let modelCalls = 0;
  const { server, sessions } = createAgentServer({ directory: dir, internalKey: key, businessClient: business, runner: async () => { modelCalls++; throw Error('not allowed'); } });
  sessions.workspace.save({ revision: 0, skillsEnabled: true, knowledgeEnabled: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const a = await sessions.create({ businessScope: scope }); const plain = await sessions.create({}); const other = await sessions.create({ businessScope: { ...scope, displayCurrency: 'CNY' } });
  const base = `http://127.0.0.1:${server.address().port}/api/agent/sessions`;
  const headers = { 'x-yfn-agent-key': key, 'content-type': 'application/json' };
  const call = (path, method = 'GET', data) => fetch(base + path, { method, headers, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
  assert.equal((await fetch(`${base}/${a.id}/knowledge`)).status, 401);
  assert.equal((await call(`/${plain.id}/knowledge`)).status, 409);
  assert.equal((await call(`/${a.id}/knowledge`)).status, 200);
  const created = await call(`/${a.id}/knowledge`, 'POST', input); assert.equal(created.status, 201); const draft = await created.json();
  const confirm = await call(`/${a.id}/knowledge/${draft.id}/confirm`, 'POST', { version: 1 }); assert.equal(confirm.status, 200); const active = await confirm.json();
  assert.equal((await call(`/${other.id}/knowledge/${draft.id}/retire`, 'POST', { version: active.version })).status, 404);
  assert.equal((await call(`/${a.id}/knowledge/${draft.id}`, 'PUT', { ...input, version: 1 })).status, 409);
  assert.equal((await call(`/${a.id}/knowledge/${draft.id}`, 'PUT', { ...input, version: active.version })).status, 200);
  assert.equal((await call(`/${a.id}/messages`, 'POST', { text: 'stale', knowledgeRefs: refs(active) })).status, 409);
  assert.equal(modelCalls, 0); assert.equal(sessions.get(a.id).messages.length, 0);
});
