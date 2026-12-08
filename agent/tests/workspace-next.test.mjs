import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { WorkspaceStore, executionMetrics, shanghaiMonth } from '../src/workspace.mjs';
import { ExecutionRecorder } from '../src/execution.mjs';
import { contextBreakdown } from '../src/context-breakdown.mjs';
import { contextSnapshot, contextView } from '../src/usage.mjs';
import { createAgentServer } from '../src/server.mjs';
import { runPi } from '../src/pi-runtime.mjs';

function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-next-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function settings(dir) {
  const store = new SettingsStore(dir), channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', enabled: true, apiKey: 'offline-not-a-secret', models: [{ id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 65536, maxTokens: 4096 }] };
  store.save({ revision: 0, channels: [channel], defaultSelection: { channelId: channel.id, modelId: 'fixture', thinkingLevel: 'auto' } }); return store;
}
const scope = { sourceAccount: 'offline', marketId: 'US', asin: 'B012345678', displayCurrency: 'USD', endDate: '2026-11-12' };
const business = { validateScope: async value => value, get: async () => { throw Error('Business transport not permitted'); } };
const refs = item => [{ id: item.id, version: item.version }];
function active(store, content = 'ACTUAL_TEXT_SKILL', extra = {}) { const item = store.create({ title: 'Offline item', summary: 'Metadata only', content, source: 'Human', scopeMode: 'workspace', ...extra }, () => scope); return store.mutate(item.id, { version: item.version }, 'activate'); }
function pref(host, patch) { return host.workspace.save({ ...host.workspace.read(), ...patch }); }
function publish(host, id) { let item = host.packages.save({ id, title: id, files: { 'SKILL.md': '# ' + id + '\nReal bounded instruction.' } }); item = host.packages.publish(id, { version: item.version }); return host.packages.configure(id, { version: item.version, enabled: true, auto: false }); }
function sse(call = null) {
  const delta = call ? { role: 'assistant', tool_calls: [{ index: 0, id: 'offline-tool-id', type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }] } : { role: 'assistant', content: 'Offline result' };
  return new Response('data: ' + JSON.stringify({ id: 'offline', choices: [{ index: 0, delta, finish_reason: null }] }) + '\n\ndata: ' + JSON.stringify({ id: 'offline', choices: [{ index: 0, delta: {}, finish_reason: call ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 } }) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

test('preferences read lazily, persist exact booleans and conflict without overwriting', t => {
  const dir = temp(t), store = new WorkspaceStore(dir);
  assert.deepEqual(store.read(), { revision: 0, skillsEnabled: true, knowledgeEnabled: false }); assert.equal(readdirSync(dir).length, 0);
  assert.deepEqual(store.save({ revision: 0, skillsEnabled: false, knowledgeEnabled: true }), { revision: 1, skillsEnabled: false, knowledgeEnabled: true });
  const before = readFileSync(store.file, 'utf8');
  assert.throws(() => store.save({ revision: 0, skillsEnabled: true, knowledgeEnabled: false }), e => e.code === 'workspaceConflict');
  assert.equal(readFileSync(store.file, 'utf8'), before);
  assert.throws(() => store.save({ ...store.read(), delegation: true }), e => e.code === 'invalidInput');
  writeFileSync(store.file, '{bad'); assert.throws(() => store.read(), e => e.code === 'storageReadFailed');
});

test('real Pi discovers enabled text Skill without per-message refs and records exact tool identity', async t => {
  const dir = temp(t), store = settings(dir), requests = [], frames = []; let skill;
  const host = new SessionStore(dir, store, args => runPi({ ...args, fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return sse(requests.length === 1 ? { name: 'library_skill_use', args: { id: skill.id, version: skill.version, count: 100 } } : null); } }));
  skill = active(host.libraries.skills, 'REAL_CONTENT_' + 'x'.repeat(9000)); const inactive = host.libraries.skills.create({ title: 'DISABLED_TITLE', summary: '', content: 'DISABLED_CONTENT', source: 'Manual', scopeMode: 'workspace' });
  const chat = await host.create({}), result = await host.send(host.prepare(chat.id, 'Choose the appropriate skill'), event => frames.push(event));
  assert.equal(result.lastError, null); assert.equal(requests.length, 2);
  assert.ok(JSON.stringify(requests[0]).includes(skill.id)); assert.ok(!JSON.stringify(requests[0]).includes('REAL_CONTENT_'));
  assert.ok(!JSON.stringify(requests[0]).includes(inactive.id)); assert.ok(!JSON.stringify(requests[0]).includes('DISABLED_TITLE'));
  assert.ok(requests[0].tools.some(tool => tool.function.name === 'library_skill_use'));
  assert.ok(requests[0].tools.every(tool => !/business|workbench|shell|sql/.test(tool.function.name)));
  const execution = result.messages.at(-1).execution;
  assert.equal(execution.status, 'completed'); assert.equal(execution.skills.length, 1); assert.equal(execution.skills[0].kind, 'text'); assert.equal(execution.tools[0].callId, 'offline-tool-id');
  assert.equal(execution.tools[0].status, 'completed'); assert.ok(execution.elapsedMs >= 0); assert.ok(execution.tools[0].elapsedMs >= 0);
  assert.equal(frames[0].runId, execution.runId); assert.equal(frames.find(event => event.type === 'tool').callId, execution.tools[0].callId);
  assert.equal(result.messages.at(-1).replyTo, result.messages[0].id); assert.equal(result.usage.context.breakdown.basis, 'host-estimate');
  assert.equal(existsSync(host.tasks.root), false, 'text IDs never enter package-only task pins');
});

test('master gates apply both prepare/send and invocation; turning off never erases history', async t => {
  const dir = temp(t), store = settings(dir); let host, skill, toolCalls = 0;
  host = new SessionStore(dir, store, async args => {
    const use = args.tools.find(tool => tool.name === 'library_skill_use');
    if (use) { pref(host, { skillsEnabled: false }); await assert.rejects(use.execute('x', { id: skill.id, version: skill.version }), e => e.code === 'skillUnavailable'); toolCalls++; }
    return { entries: [], error: null, text: 'ok' };
  });
  skill = active(host.libraries.skills); const memory = active(host.libraries.memories, 'MEMORY_BODY'); const chat = await host.create({});
  assert.throws(() => host.prepare(chat.id, 'Blocked', [], [], [], refs(memory)), e => e.code === 'knowledgeDisabled');
  await host.send(host.prepare(chat.id, 'Try auto'), () => {}); assert.equal(toolCalls, 1);
  assert.throws(() => host.prepare(chat.id, 'Blocked', [], [], [], [], refs(skill)), e => e.code === 'skillUnavailable');
  const prepared = host.prepare(chat.id, 'No resources'); assert.deepEqual(prepared.skills, []);
  const after = await host.send(prepared, () => {}); assert.equal(after.messages.length, 4); assert.equal(after.messages[1].execution.skills.length, 0);
  pref(host, { skillsEnabled: true }); const selected = host.prepare(chat.id, 'Explicit', [], [], [], [], refs(skill)); pref(host, { skillsEnabled: false });
  await assert.rejects(host.send(selected, () => assert.fail('must not start')), e => e.code === 'skillUnavailable');
});

test('enabled package with legacy auto=false is discoverable; continued task does not force an automatic old main', async t => {
  const dir = temp(t); let index = 0, host; const prompts = [];
  host = new SessionStore(dir, settings(dir), async args => {
    prompts.push(args.assetPrompt); const use = args.tools.find(tool => tool.name === 'skill_use');
    const id = index++ === 0 ? 'first-skill' : 'second-skill';
    await use.execute('p', { id, version: 1 }); return { entries: [], error: null, text: id };
  });
  publish(host, 'first-skill'); publish(host, 'second-skill'); const chat = await host.create({});
  const first = await host.send(host.prepare(chat.id, 'First intent'), () => {}), firstTask = first.taskId;
  const second = await host.send(host.prepare(chat.id, 'Different intent'), () => {});
  assert.equal(first.lastError, null); assert.equal(second.lastError, null); assert.equal(firstTask, second.taskId);
  assert.deepEqual(host.tasks.get(firstTask).skills.map(item => item.id), ['first-skill', 'second-skill']);
  assert.ok(prompts[1].includes('"initial":null')); assert.equal(second.messages.at(-1).execution.skills[0].id, 'second-skill');
});

test('knowledge discovery honors exact identity, currency, cutoff and per-call disable', async t => {
  const dir = temp(t); let host, wanted, scoped, expired;
  host = new SessionStore(dir, settings(dir), async args => {
    const catalog = args.tools.find(tool => tool.name === 'library_catalog'), read = args.tools.find(tool => tool.name === 'library_knowledge_read');
    const memories = JSON.parse((await catalog.execute('m', { kind: 'memories' })).content[0].text).items;
    assert.deepEqual(memories.map(item => item.id).sort(), [wanted.id, scoped.id].sort());
    const rules = JSON.parse((await catalog.execute('k', { kind: 'knowledge' })).content[0].text).items;
    assert.equal(rules.some(item => item.id === expired.id), false);
    assert.ok(!args.assetPrompt.includes('WRONG_CURRENCY')); assert.ok(!args.assetPrompt.includes('EXPIRED_BODY'));
    await read.execute('r', { kind: 'memories', id: scoped.id, version: scoped.version }); pref(host, { knowledgeEnabled: false });
    await assert.rejects(read.execute('r', { kind: 'memories', id: scoped.id, version: scoped.version }), e => e.code === 'knowledgeDisabled');
    return { entries: [], error: null, text: 'ok' };
  }, business);
  pref(host, { knowledgeEnabled: true }); wanted = active(host.libraries.memories); scoped = active(host.libraries.memories, 'SCOPED', { scopeMode: 'business', sessionId: 'scope' });
  const wrong = host.libraries.memories.create({ title: 'WRONG_CURRENCY', summary: '', content: 'Other', source: 'Manual', scopeMode: 'business', sessionId: 'other' }, () => ({ ...scope, displayCurrency: 'EUR' })); host.libraries.memories.mutate(wrong.id, { version: 1 }, 'activate');
  expired = host.knowledgeStore.create(scope, { kind: 'goal', title: 'Expired', content: 'EXPIRED_BODY', source: 'Manual', validFrom: '2026-01-01', validTo: '2026-01-02' }); host.knowledgeStore.mutate(scope, expired.id, { version: 1 }, 'confirm');
  const chat = await host.create({ businessScope: scope }); const result = await host.send(host.prepare(chat.id, 'Knowledge scope'), () => {}); assert.equal(result.lastError, null);
});

test('tool retrieval releases real source records and gates after asynchronous search', async t => {
  const dir = temp(t); let host, searches = 0;
  const source = { id: randomUUID(), documentId: randomUUID(), documentVersion: 1, libraryId: randomUUID(), title: 'Manual.md', chunkIndex: 0, text: 'ACTUAL_LOCAL_SNIPPET', score: 0.7 };
  const knowledgeBase = { overview: () => ({ index: { status: 'ready' }, embedding: { enabled: true }, libraries: [{ id: source.libraryId, name: 'Docs', enabled: true }] }), search: async () => { searches++; if (searches === 2) pref(host, { knowledgeEnabled: false }); return { query: 'Question', items: [source] }; } };
  host = new SessionStore(dir, settings(dir), async args => { const search = args.tools.find(tool => tool.name === 'knowledge_search'); await search.execute('q', { query: 'Question' }); await assert.rejects(search.execute('q2', { query: 'Question' }), e => e.code === 'knowledgeDisabled'); return { entries: [], text: 'ok', error: null }; }, null, null, null, knowledgeBase);
  pref(host, { knowledgeEnabled: true }); const frames = [], chat = await host.create({}), result = await host.send(host.prepare(chat.id, 'Search'), event => frames.push(event));
  assert.equal(result.lastError, null); assert.equal(searches, 2); assert.equal(frames.filter(event => event.type === 'retrieval').length, 1); assert.deepEqual(result.messages.at(-1).execution.knowledgeSources, [source]);
});

test('rerun appends stored original question; feedback conflicts and archive preserves exact bytes', async t => {
  const dir = temp(t), inputs = [], host = new SessionStore(dir, settings(dir), async args => { inputs.push(args.text); return { entries: [], error: null, text: 'answer' }; });
  const chat = await host.create({}), first = await host.send(host.prepare(chat.id, 'ORIGINAL'), () => {}); const prior = structuredClone(first.messages);
  const second = await host.send(host.prepare(chat.id, 'UNTRUSTED_REPLACEMENT', [], [], [], [], [], null, null, null, undefined, first.messages[0].id), () => {});
  assert.deepEqual(inputs, ['ORIGINAL', 'ORIGINAL']); assert.deepEqual(second.messages.slice(0, 2), prior); assert.equal(second.messages[2].rerunOf, first.messages[0].id);
  assert.throws(() => host.prepare(chat.id, '', [], [], [], [], [], null, null, null, undefined, randomUUID()), e => e.code === 'messageNotFound');
  const responseId = second.messages.at(-1).id, rated = host.feedback(chat.id, responseId, { rating: 'helpful', note: 'Manual', expectedUpdatedAt: null });
  assert.equal(rated.messages.at(-1).feedback.rating, 'helpful'); assert.throws(() => host.feedback(chat.id, responseId, { rating: null, note: '', expectedUpdatedAt: null }), e => e.code === 'feedbackConflict');
  host.running.set(chat.id, new AbortController()); assert.throws(() => host.archive(chat.id, {}), e => e.code === 'sessionBusy'); assert.throws(() => host.feedback(chat.id, responseId, { rating: null, note: '' }), e => e.code === 'sessionBusy'); host.running.delete(chat.id);
  const bytes = readFileSync(host.file(chat.id)); assert.deepEqual(host.archive(chat.id, {}), { deleted: true, archived: true });
  assert.deepEqual(readFileSync(join(dir, 'session-archive', `${chat.id}.json`)), bytes); assert.equal(host.list().sessions.length, 0);
});

test('cancellation, failure and abrupt restart remain truthful with empty final text', async t => {
  const dir = temp(t); let host;
  host = new SessionStore(dir, settings(dir), async args => { args.onEvent({ type: 'tool', name: 'offline-tool', phase: 'start', callId: 'one' }); host.stop(args.sessionId); return { entries: [], text: '', error: null }; });
  const chat = await host.create({}), result = await host.send(host.prepare(chat.id, 'Cancel'), () => {});
  assert.equal(result.messages.at(-1).execution.status, 'cancelled'); assert.equal(result.messages.at(-1).execution.tools[0].status, 'cancelled');
  host.runner = async () => { throw Error('RAW_SECRET_SHOULD_NOT_ESCAPE'); }; const failed = await host.send(host.prepare(chat.id, 'Fail'), () => {}); assert.equal(failed.messages.at(-1).execution.status, 'failed'); assert.ok(!JSON.stringify(failed).includes('RAW_SECRET'));
  const raw = host.read(chat.id); raw.state = 'running'; raw.messages.at(-1).execution.status = 'running'; writeFileSync(host.file(chat.id), JSON.stringify(raw)); const before = readFileSync(host.file(chat.id), 'utf8');
  const restarted = new SessionStore(dir, host.settings).get(chat.id); assert.equal(restarted.messages.at(-1).execution.status, 'interrupted'); assert.equal(restarted.messages.at(-1).execution.elapsedMs, null); assert.equal(readFileSync(host.file(chat.id), 'utf8'), before);
});

test('monthly Skill metrics deduplicate actual activation and exclude cancellation from success denominator', () => {
  const selection = { channelId: 'channel', modelId: 'model', thinkingLevel: 'auto' }, make = (id, status, start = '2026-10-31T16:01:00.000Z') => ({ runId: id, startedAt: start, status, tools: [], skills: [{ kind: 'text', id: 'one', version: 2, title: 'Skill', producer: 'main' }, { kind: 'text', id: 'one', version: 2, title: 'Skill', producer: 'main' }] });
  const messages = [{ text: 'Unrecorded history' }, ...['completed', 'failed', 'timeout', 'cancelled', 'running'].map((status, i) => ({ execution: make(String(i), status) })), { execution: make('old', 'completed', '2026-10-31T15:59:00.000Z') }];
  const metrics = executionMetrics([{ id: 'session', messages }, { id: 'session', messages }], '2026-11-10T00:00:00Z');
  assert.equal(metrics.calls, 5); assert.equal(metrics.interrupted, 1); assert.equal(metrics.successRate, 1 / 3); assert.equal(metrics.skills[0].calls, 5); assert.equal(shanghaiMonth('2026-10-31T16:00:00Z'), '2026-11');
  const recorder = new ExecutionRecorder(selection); recorder.event({ type: 'tool', phase: 'start', name: 'x', callId: 't' }); const frame = recorder.event({ type: 'tool', phase: 'end', name: 'x', callId: 't', status: 'failed', error: 'SECRET' }); assert.equal(frame.error.includes('SECRET'), false); assert.equal(recorder.finish({ code: 'requestTimeout' }, true).status, 'timeout');
});

test('context breakdown partitions its own actual character estimate, flags images and retains SDK invalidation', () => {
  const value = contextBreakdown({ systemPrompt: 'SYSTEM', tools: [{ name: 'tool', description: 'Read', parameters: { type: 'object' } }], messages: [{ role: 'user', content: [{ type: 'text', text: 'Question\n\n当前记忆与技能选择\nACTUAL_KNOWLEDGE' }, { type: 'image', data: 'not-counted' }] }, { role: 'toolResult', toolName: 'library_skill_use', content: [{ type: 'text', text: 'SOURCE' }] }] });
  assert.equal(value.complete, false); assert.equal(value.total, value.system + value.conversation + value.tools + value.knowledge); assert.ok(value.knowledge > 0);
  const snapshot = contextSnapshot({ measurement: { used: 100, limit: 4096, reserve: 1024, breakdown: value }, channelId: 'c', modelId: 'm', measuredAt: '2026-11-12T00:00:00Z' });
  assert.deepEqual(contextView(snapshot, { channelId: 'c', modelId: 'm', limit: 4096, reserve: 1024 }).breakdown, value); assert.equal(contextView(snapshot, { channelId: 'c', modelId: 'other', limit: 4096, reserve: 1024 }), null);
});

test('workspace and action HTTP routes authenticate, expose real empty counts, and never create on reads', async t => {
  const dir = temp(t), key = 'offline-key-'.repeat(5), app = createAgentServer({ directory: dir, internalKey: key, businessClient: null, researchClient: null, workbenchClient: null, runner: async () => ({ entries: [], text: 'ok', error: null }) });
  const request = async (path, method = 'GET', input, authorized = true) => {
    const req = Readable.from(input === undefined ? [] : [Buffer.from(JSON.stringify(input))]); Object.assign(req, { method, url: '/api/agent' + path, headers: { 'content-type': 'application/json', ...(authorized ? { 'x-yfn-agent-key': key } : {}) }, socket: { remoteAddress: '127.0.0.1' } });
    const res = new EventEmitter(); Object.assign(res, { headersSent: false, writableEnded: false, destroyed: false }); let payload = '';
    res.writeHead = status => { res.statusCode = status; res.headersSent = true; }; res.write = part => { payload += part; }; res.end = part => { payload += part ?? ''; res.writableEnded = true; };
    await app.server.listeners('request')[0](req, res); return { status: res.statusCode, body: JSON.parse(payload) };
  };
  assert.equal((await request('/workspace', 'GET', undefined, false)).status, 401); const empty = await request('/workspace'); assert.equal(empty.status, 200); assert.equal(empty.body.counts.models.total, 0); assert.equal(empty.body.metrics.successRate, null); assert.equal(readdirSync(dir).length, 0);
  assert.equal((await request('/workspace/preferences', 'PUT', { revision: 0, skillsEnabled: false, knowledgeEnabled: true })).status, 200); assert.equal((await request('/workspace/preferences', 'PUT', { revision: 0, skillsEnabled: true, knowledgeEnabled: false })).status, 409);
  settings(dir); const chat = await app.sessions.create({}), sent = await app.sessions.send(app.sessions.prepare(chat.id, 'Offline'), () => {});
  assert.equal((await request(`/sessions/${chat.id}/messages/${sent.messages.at(-1).id}/feedback`, 'PUT', { rating: 'helpful', note: '' })).status, 200);
  assert.equal((await request(`/sessions/${chat.id}`, 'DELETE', {})).body.archived, true); assert.equal((await request('/workspace')).body.counts.conversations, 0);
});

test('package and card tools recheck persistent master gates even after an exact resource was pinned', async t => {
  const dir = temp(t); let host;
  host = new SessionStore(dir, settings(dir), async args => {
    const call = async (name, input) => JSON.parse((await args.tools.find(tool => tool.name === name).execute('gate-tool', input)).content[0].text);
    const used = await call('skill_use', { id: 'gate-skill', version: 1 });
    const cards = await call('product_cards_search', {}); assert.equal(cards.items.length, 1);
    pref(host, { skillsEnabled: false, knowledgeEnabled: false });
    await assert.rejects(call('skill_catalog', {}), e => e.code === 'skillUnavailable');
    await assert.rejects(call('asset_read', { kind: 'skill', id: 'gate-skill', version: 1, resourceId: used.entry.resourceId }), e => e.code === 'skillUnavailable');
    await assert.rejects(call('asset_read', { kind: 'card', id: cards.items[0].id, version: cards.items[0].version }), e => e.code === 'knowledgeDisabled');
    await assert.rejects(call('product_cards_search', {}), e => e.code === 'knowledgeDisabled');
    return { entries: [], error: null, text: 'gates checked' };
  });
  publish(host, 'gate-skill'); host.cards.save({ title: 'Manual fact', body: 'Not business evidence', kind: 'fact', targetType: 'general', targetId: '', market: '', tags: [], source: 'Manual', window: '', publish: true });
  pref(host, { knowledgeEnabled: true }); const chat = await host.create({}), result = await host.send(host.prepare(chat.id, 'Check gates'), () => {});
  assert.equal(result.lastError, null); assert.equal(result.messages.at(-1).execution.skills.length, 1);
});
