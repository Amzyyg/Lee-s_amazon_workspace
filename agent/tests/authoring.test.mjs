import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { LibraryStore } from '../src/library.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { AuthoringService, parseAuthoring, validateAuthoring } from '../src/authoring.mjs';
import { McpReservationStore } from '../src/mcp-reservation.mjs';
import { runPi } from '../src/pi-runtime.mjs';
import { createAgentServer } from '../src/server.mjs';

const scope = { sourceAccount: 'fixture', marketId: 'UK', asin: 'B012345678', displayCurrency: 'GBP', endDate: '2026-11-06' };
const fields = { title: 'Sales analyst', summary: 'Profit first', content: '# Responsibilities\nROLE_ONLY_TEXT', source: 'Manual' };
const candidate = { reply: 'Review this draft.', candidate: { ...fields } };
const request = { target: 'roles', messages: [{ role: 'user', content: 'Draft a sales analyst' }], context: '', confirmed: true };
const ref = e => ({ id: e.id, version: e.version });
function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'authoring-v1-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function configured(dir) {
 const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
 const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'offline-only', enabled: true, models: [model] };
 const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
 const settings = new SettingsStore(dir); settings.save({ revision: 0, channels: [channel], defaultSelection: selection }); return { settings, selection };
}
function active(store) { const d = store.create({ ...fields, scopeMode: 'workspace' }); return store.mutate(d.id, { version: 1 }, 'activate'); }
function completion(text, tool = null) {
 const delta = tool ? { role: 'assistant', tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: tool, arguments: '{}' } }] } : { role: 'assistant', content: text };
 const event = { id: 'fixture', object: 'chat.completion.chunk', model: 'fixture' };
 return new Response('data: ' + JSON.stringify({ ...event, choices: [{ index: 0, delta, finish_reason: null }] }) + '\n\ndata: ' + JSON.stringify({ ...event, choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } }) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

test('roles preserve Markdown revisions, restore only to draft, and gate current active singleton', t => {
 const dir = temp(t), store = new LibraryStore(dir, 'roles');
 assert.deepEqual(store.list(), { items: [] }); assert.equal(existsSync(store.file), false);
 const a = active(store); const b = active(store);
 assert.equal(store.select(null, [ref(a)])[0].content, fields.content);
 assert.throws(() => store.select(null, [ref(a), ref(b)]), e => e.code === 'invalidInput');
 assert.throws(() => store.create({ ...fields, scopeMode: 'business', sessionId: 'x' }), e => e.code === 'invalidInput');
 store.mutate(a.id, { ...fields, content: 'Changed', version: 2 }, 'edit');
 const restored = store.restore(a.id, { version: 3, fromVersion: 2 });
 assert.equal(restored.version, 4); assert.equal(restored.status, 'draft'); assert.equal(restored.activatedAt, null); assert.equal(restored.content, fields.content);
 assert.deepEqual(store.history(a.id).items.map(e => e.version), [1, 2, 3, 4]);
 assert.throws(() => store.restore(a.id, { version: 3, fromVersion: 2 }), e => e.code === 'libraryVersionConflict');
 assert.throws(() => store.restore(a.id, { version: 4, fromVersion: 99 }), e => e.code === 'libraryNotFound');
 assert.throws(() => store.select(null, [ref(a)]), e => e.code === 'librarySelectionInvalid');
});

test('actual Pi role input and host basis record this run tools/evidence without broadening permissions', async t => {
 const dir = temp(t), { settings } = configured(dir); const requests = []; let toolRound = 0;
 const business = { validateScope: async s => s, get: async () => ({ queryEcho: scope, identity: scope, performance: {}, trend30: [], completeness: 'partial' }) };
 const store = new SessionStore(dir, settings, args => runPi({ ...args, fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return toolRound++ === 0 ? completion('', 'business_sales_windows') : completion('Evidence-based reply'); } }), business);
 const role = active(store.libraries.roles); const a = await store.create({ businessScope: scope });
 const result = await store.send(store.prepare(a.id, 'Analyze', [], [], [], [], [], ref(role)), () => {});
 assert.equal(result.lastError, null); const user = result.messages[0], answer = result.messages[1];
 assert.deepEqual(user.roleProfile, role); assert.equal(user.role, 'user');
 assert.deepEqual(answer.basis.role, ref(role)); assert.equal(answer.basis.requestMessageId, user.id); assert.deepEqual(answer.basis.scope, scope);
 assert.deepEqual(answer.basis.tools, ['business_sales_windows']); assert.deepEqual(answer.basis.evidenceIds, result.evidence.map(e => e.id)); assert.equal(answer.basis.evidenceIds.length, 1);
 assert.equal(answer.basis.status, 'complete'); assert.equal(answer.basis.mcpUsed, false); assert.equal(requests[0].tools.length, 4);
 assert.ok(JSON.stringify(requests[0]).includes('ROLE_ONLY_TEXT')); assert.ok(!JSON.stringify(requests[0].messages[0]).includes('ROLE_ONLY_TEXT'));
 const stale = store.prepare(a.id, 'Next', [], [], [], [], [], ref(role)); store.libraries.roles.mutate(role.id, { version: 2 }, 'retire');
 await assert.rejects(store.send(stale, () => assert.fail('must not start')), e => e.code === 'librarySelectionInvalid');
 assert.equal(store.get(a.id).messages[0].roleProfile.status, 'active');
 const plain = await store.create({}); await store.send(store.prepare(plain.id, 'Plain'), () => {});
 const last = requests.at(-1); assert.equal(last.tools?.length ?? 0, 0); assert.ok(!JSON.stringify(last).includes('ROLE_ONLY_TEXT'));
 const failed = new SessionStore(dir, settings, async () => ({ entries: [], text: '', error: { code: 'providerFailed', message: 'Failed' } }));
 const f = await failed.create({}); const failedResult = await failed.send(failed.prepare(f.id, 'Fail'), () => {});
 assert.equal(failedResult.messages[1].basis.status, 'incomplete'); assert.equal(failedResult.messages[1].text, ''); assert.deepEqual(failedResult.messages[1].basis.tools, []);
});

test('authoring validates explicit dialogue and strict candidates, labels AI source and never accepts grants', () => {
 assert.equal(validateAuthoring(request).target, 'roles');
 assert.equal(parseAuthoring(JSON.stringify({ reply: 'Which role?', candidate: null }), 'roles').candidate, null);
 assert.ok(parseAuthoring('```json\n'+JSON.stringify(candidate)+'\n```', 'roles').candidate.source.startsWith('AI草稿（待用户核实）：'));
 for (const value of ['not json', JSON.stringify({ ...candidate, permission: 'all' }), JSON.stringify({ ...candidate, candidate: { ...fields, scope } }), JSON.stringify({ ...candidate, candidate: { ...fields, content: 'x'.repeat(2001) } })]) assert.throws(() => parseAuthoring(value, 'knowledge'), e => e.code === 'authoringInvalid');
 for (const patch of [{ confirmed: false }, { context: 'x'.repeat(8001) }, { messages: [{ role: 'assistant', content: 'bad' }] }, { messages: [{ role: 'user', content: '' }] }]) assert.throws(() => validateAuthoring({ ...request, ...patch }), e => e.code === 'invalidInput');
});

test('authoring actual Pi is tool/resource/history isolated; clarification and revision have no persistence', async t => {
 const dir = temp(t), { settings, selection } = configured(dir); const payloads = [];
 const service = new AuthoringService(settings, args => runPi({ ...args, roleProfile: { ...fields }, memories: [{ content: 'DO_NOT_INCLUDE_MEMORY' }], tools: [{ name: 'forbidden' }], entries: [{ id: 'old', type: 'message', message: { role: 'user', content: [{ type: 'text', text: 'DO_NOT_INCLUDE_HISTORY' }], timestamp: 1 } }], fetch: async (_u, init) => { payloads.push(JSON.parse(init.body)); return completion(JSON.stringify(payloads.length === 1 ? { reply: 'Which priority?', candidate: null } : candidate)); } }), dir);
 const first = await service.generate({ ...request, selection }); assert.equal(first.candidate, null);
 const second = await service.generate({ ...request, selection, messages: [...request.messages, { role: 'assistant', content: first.reply }, { role: 'user', content: 'Profit first' }] });
 assert.equal(second.candidate.title, fields.title); assert.equal(payloads.length, 2);
 for (const p of payloads) { assert.equal(p.tools?.length ?? 0, 0); assert.ok(!JSON.stringify(p).includes('DO_NOT_INCLUDE')); assert.ok(!JSON.stringify(p).includes('ROLE_ONLY_TEXT')); }
 assert.ok(JSON.stringify(payloads[1]).includes('Profit first'));
 for (const file of ['sessions', 'roles.json', 'knowledge.json', 'skills.json', 'memories.json']) assert.equal(existsSync(join(dir, file)), false);
 let finish; const pending = new AuthoringService(settings, () => new Promise(resolve => { finish = resolve; }), dir); const controller = new AbortController();
 const operation = pending.generate({ ...request, selection }, controller.signal);
 await assert.rejects(pending.generate({ ...request, selection }), e => e.code === 'authoringBusy');
 controller.abort(); finish({ error: null, text: JSON.stringify(candidate) }); await assert.rejects(operation, e => e.code === 'cancelled'); assert.equal(pending.running, false);
 const failure = new AuthoringService(settings, async () => ({ error: { code: 'providerFailed', message: 'Sanitized' } }), dir);
 await assert.rejects(failure.generate({ ...request, selection }), e => e.status === 502 && e.code === 'providerFailed');
});

test('MCP reservation is lazy and token-private, endpoint changes cannot inherit credentials, grants stay inactive', t => {
 const dir = temp(t), roles = new LibraryStore(dir, 'roles'), role = active(roles), store = new McpReservationStore(dir, roles);
 assert.deepEqual(store.list(), { items: [], runtimeEnabled: false }); assert.equal(existsSync(store.file), false);
 const input = { name: 'External data', endpoint: 'https://example.invalid/mcp', transport: 'streamable-http', authMode: 'bearer', token: 'secret-fixture', timeoutMs: 10000, tools: [{ name: 'read_sales', roleIds: [role.id], access: 'read', paid: false, approvalRequired: true }] };
 const first = store.save(input); assert.equal(first.hasToken, true); assert.equal(first.status, 'reserved'); assert.ok(!JSON.stringify(first).includes('secret-fixture')); assert.equal(first.token, undefined);
 const edited = store.save({ ...input, token: '', version: 1 }, first.id); assert.equal(edited.version, 2); assert.equal(store.read().items[0].token, 'secret-fixture');
 const before = readFileSync(store.file, 'utf8');
 assert.throws(() => store.save({ ...input, endpoint: 'https://other.invalid/mcp', token: '', version: 2 }, first.id), e => e.code === 'invalidInput'); assert.equal(readFileSync(store.file, 'utf8'), before);
 assert.throws(() => store.save({ ...input, token: '', version: 1 }, first.id), e => e.code === 'mcpVersionConflict');
 for (const patch of [{ endpoint: 'https://example.invalid/?key=secret' }, { endpoint: 'http://remote.invalid/mcp' }, { tools: [{ ...input.tools[0], approvalRequired: false }] }, { tools: [{ ...input.tools[0], roleIds: ['missing'] }] }]) assert.throws(() => store.save({ ...input, ...patch }), e => e.code === 'invalidInput');
 const cleared = store.save({ ...input, authMode: 'none', token: '', version: 2, tools: [] }, first.id); assert.equal(cleared.hasToken, false); assert.equal(store.read().items[0].token, '');
 assert.equal(store.list().runtimeEnabled, false); assert.ok(!JSON.stringify(store.list()).includes('secret-fixture'));
});

test('authenticated HTTP exposes role history/restore, explicit AI drafts, reserved MCP and exact message basis', async t => {
 const dir = temp(t), { selection } = configured(dir); let authorCalls = 0;
 const { server, sessions } = createAgentServer({ directory: dir, internalKey: 'k'.repeat(64), businessClient: null, runner: async args => { if (args.authoring) { authorCalls++; return { entries: [], error: null, text: JSON.stringify(candidate) }; } return { entries: [], error: null, text: 'ok' }; } });
 await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
 const base = `http://127.0.0.1:${server.address().port}/api/agent`, headers = { 'x-yfn-agent-key': 'k'.repeat(64), 'content-type': 'application/json' };
 const call = (p, method = 'GET', data) => fetch(base+p, { method, headers, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
 assert.equal((await fetch(base+'/mcp/connections')).status, 401);
 const d = await (await call('/library/roles','POST',{ ...fields, scopeMode: 'workspace' })).json();
 const role = await (await call(`/library/roles/${d.id}/activate`,'POST',{version:1})).json();
 const chat = await sessions.create({});
 const sent = await call(`/sessions/${chat.id}/messages`,'POST',{text:'Use role',roleRef:ref(role)});
 const frames = (await sent.text()).trim().split('\n').map(JSON.parse); const saved = frames.at(-1).session;
 assert.equal(saved.messages[0].roleProfile.id, role.id); assert.deepEqual(saved.messages[1].basis.role, ref(role)); assert.deepEqual(saved.messages[1].basis.tools, []);
 const history = await (await call(`/library/roles/${d.id}/history`)).json(); assert.equal(history.items.length, 2);
 const restored = await (await call(`/library/roles/${d.id}/restore`,'POST',{version:2,fromVersion:1})).json(); assert.equal(restored.status, 'draft'); assert.equal(restored.version, 3);
 assert.equal((await call('/authoring/generate','POST',{ ...request,selection,confirmed:false })).status,400); assert.equal(authorCalls,0);
 const generated = await (await call('/authoring/generate','POST',{ ...request,selection })).json(); assert.ok(generated.candidate.source.startsWith('AI草稿')); assert.equal(authorCalls,1);
 assert.equal(sessions.libraries.roles.list().items.length,1); assert.equal(sessions.get(chat.id).messages.length,2,'authoring did not add chat messages');
 const config = await (await call('/mcp/connections','POST',{name:'Local reservation',endpoint:'http://127.0.0.1:8000/mcp',transport:'streamable-http',authMode:'none',token:'',timeoutMs:10000,tools:[]})).json();
 assert.equal(config.status,'reserved'); assert.equal(config.hasToken,false);
 assert.equal((await call('/mcp/connections/'+config.id,'PUT',{name:'Edited',endpoint:config.endpoint,transport:'streamable-http',authMode:'none',token:'',timeoutMs:10000,tools:[],version:1})).status,200);
 assert.equal((await call('/mcp/connections/'+config.id+'/call','POST',{})).status,404);
 const health=await(await call('/health')).json(); assert.equal(health.aiDraftAuthoring,true); assert.equal(health.mcpExecution,false);
});
