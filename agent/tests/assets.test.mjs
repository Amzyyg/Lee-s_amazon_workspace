import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { ProductKnowledgeStore } from '../src/product-knowledge.mjs';
import { SkillPackageStore } from '../src/skill-packages.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { createAgentServer } from '../src/server.mjs';
import { createAssetRuntime, runtimeOptions } from '../src/asset-tools.mjs';
import { RunBudget } from '../src/run-budget.mjs';
import { AssetAuthoringService } from '../src/asset-authoring.mjs';
import { runPi } from '../src/pi-runtime.mjs';
const scope = { sourceAccount: 'offline', marketId: 'US', asin: 'B012345678', displayCurrency: 'USD', endDate: '2026-11-01' };
const card = { title: 'Battery', body: 'Stable product fact', kind: 'fact', targetType: 'series', targetId: 'series-a', market: 'US', tags: ['battery'], source: 'Manual specification', window: '', publish: true };
function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-assets-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function settings(dir) { const store = new SettingsStore(dir), channel = { id: randomUUID(), name: 'offline', protocol: 'openai-completions', enabled: true, apiKey: 'offline-not-real', baseUrl: 'https://offline.invalid/v1', models: ['main', 'child'].map(id => ({ id, name: id, enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 65536, maxTokens: 4096 })) }, selection = { channelId: channel.id, modelId: 'main', thinkingLevel: 'auto' }; store.save({ revision: 0, channels: [channel], defaultSelection: selection }); return store; }
function publish(store, id, config = {}, files = {}) { const draft = store.save({ id, title: id, files: { 'SKILL.md': '# ' + id + '\nRead relevant resources.', 'skill.json': JSON.stringify(config), ...files } }); const release = store.publish(id, { version: draft.version }); return store.configure(id, { version: release.version, enabled: true, auto: true }); }
function role(host, title, agent) { const draft = host.writeLibrary('roles', { title, summary: '', content: 'ROLE_' + title, source: 'manual', scopeMode: 'workspace', agent }); return host.writeLibrary('roles', { version: draft.version }, draft.id, 'activate'); }
const config = overrides => ({ mode: 'agent', selection: null, skills: [], guides: [], delegates: [], maxDelegations: 3, dataMode: 'evidence', ...overrides });
const fakeBusiness = { validateScope: async value => value, get: async () => ({ identity: scope, stock: { current: 5 }, performance: {}, advertising: {} }) };
function event(text, call = null) { const delta = call ? { role: 'assistant', tool_calls: [{ index: 0, id: randomUUID(), type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }] } : { role: 'assistant', content: text }; return new Response('data: ' + JSON.stringify({ id: 'offline', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: null }] }) + '\n\ndata: ' + JSON.stringify({ id: 'offline', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: call ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } }) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }); }

test('product cards retain versions and exact manual applicability; reads create nothing', t => {
  const dir = temp(t), store = new ProductKnowledgeStore(dir); assert.deepEqual(store.list(), { items: [], bindings: [] }); assert.equal(existsSync(store.file), false);
  const first = store.save(card); assert.equal(store.search(scope).length, 0);
  store.bind({ identity: { sourceAccount: scope.sourceAccount, marketId: scope.marketId, asin: scope.asin }, series: 'series-a' });
  assert.equal(store.search(scope, 'battery')[0].version, 1); assert.equal(store.search({ ...scope, marketId: 'UK' }).length, 0);
  const second = store.save({ ...card, body: 'Changed', version: 1 }, first.id); assert.equal(second.version, 2); assert.equal(store.history(first.id).items[0].body, card.body);
  assert.throws(() => store.save({ ...card, version: 1 }, first.id), e => e.code === 'assetVersionConflict');
  store.retire(first.id, { version: 2 }); assert.equal(store.search(scope).length, 0);
});

test('folder packages publish immutable versions, reject paths and keep full original source', t => {
  const dir = temp(t), store = new SkillPackageStore(dir); assert.equal(store.list().items.length, 0); assert.equal(existsSync(store.root), false);
  assert.throws(() => store.save({ id: 'bad', title: 'bad', files: { 'SKILL.md': 'ok', '../key.txt': 'no' } }), e => e.code === 'invalidInput');
  const broken = store.save({ id: 'broken', title: 'broken', files: { 'SKILL.md': '# broken\n[missing](references/missing.md)' } }); assert.throws(() => store.publish(broken.id, { version: broken.version }), e => e.code === 'assetReferenceMissing');
  for (const id of ['asin-analysis', 'advertising-analysis', 'inventory-check']) { const template = store.template(id); const draft = store.save(template); store.publish(draft.id, { version: draft.version }); }
  publish(store, 'main', { description: 'main' }, { 'references/long.md': 'original' });
  const old = store.export('main', 1), draft = store.draft('main'); store.save({ id: draft.id, title: draft.title, version: draft.version, files: { ...draft.files, 'references/long.md': 'new' } }, draft.id);
  assert.equal(store.export('main', 1).files['references/long.md'], old.files['references/long.md']);
  assert.equal(store.template('asin-analysis').files['guides/complete-sop.mmd'], readFileSync(new URL('../../docs/agent/methods/单ASIN诊断SOP-讨论整合版.mmd', import.meta.url), 'utf8'));
  const files = store.template('asin-analysis').files, reconstructed = files['references/preamble.md'] + Object.keys(files).filter(path => /^references\/stages\/\d\d.md$/.test(path)).sort().map(path => files[path]).join(''); assert.equal(reconstructed, files['guides/complete-sop.mmd']);
});

test('Skill tools enforce one-level collaboration, segmented reads, guides-off and pinned versions', async t => {
  const dir = temp(t), host = new SessionStore(dir, settings(dir)); publish(host.packages, 'main', { collaborators: ['child'] }, { 'references/large.md': 'X'.repeat(9000), 'guides/flow.mmd': 'flowchart TB\nA-->B' }); publish(host.packages, 'child');
  const record = await host.create({}), task = host.tasks.begin(record, 'task'), budget = new RunBudget({ maxModelSteps: 10, maxBusinessReads: 3, timeoutSeconds: null }); t.after(() => budget.dispose());
  const assets = createAssetRuntime({ packages: host.packages, cards: host.cards, methods: host.methods, tasks: host.tasks, taskId: task.id, record, options: runtimeOptions({ useGuides: false }), budget, model: { contextWindow: 65536, maxTokens: 4096 } });
  const tool = name => assets.tools.find(tool => tool.name === name), call = async (name, args) => JSON.parse((await tool(name).execute('x', args)).content[0].text);
  const used = await call('skill_use', { id: 'main', version: 1 }); assert.equal(used.entry.more, false);
  await call('skill_use', { id: 'child', version: 1, parentId: 'main' }); await assert.rejects(call('skill_use', { id: 'main', version: 1, parentId: 'child' }), e => e.code === 'skillDepthLimit');
  const large = used.resources.find(item => item.path.endsWith('large.md')); const part = await call('asset_read', { kind: 'skill', id: 'main', version: 1, resourceId: large.id, count: 100 }); assert.equal(part.more, true); assert.equal(part.total, 9000);
  const flow = used.resources.find(item => item.path.endsWith('.mmd')); await assert.rejects(call('asset_read', { kind: 'skill', id: 'main', version: 1, resourceId: flow.id }), e => e.code === 'assetUnavailable');
  await assert.rejects(call('skill_result', { id: 'main', facts: '', hypotheses: '', counterevidence: '', gaps: '', evidenceIds: ['foreign'] }), e => e.code === 'invalidEvidence');
});

test('actual SessionStore to Pi invokes Skills, fake evidence and isolated bound-model subrole', async t => {
  const dir = temp(t), store = settings(dir), requests = [], frames = []; let index = 0, childRole;
  const fetch = async (_url, init) => { const body = JSON.parse(init.body); requests.push(body);
    if (body.model === 'child') { assert.equal(JSON.stringify(body).includes('PARENT_SECRET_HISTORY'), false); assert.ok(JSON.stringify(body.messages).includes('ROLE_child')); assert.equal(body.tools?.some(tool => tool.function?.name === 'role_delegate'), false); return event('child-result'); }
    const inventory = body.messages.find(message => message.role === 'tool' && message.name === 'business_inventory');
    const evidenceId = inventory ? JSON.parse(inventory.content).reference.id : null;
    const calls = [{ name: 'skill_use', args: { id: 'main-skill', version: 1 } }, { name: 'skill_use', args: { id: 'child-skill', version: 1, parentId: 'main-skill' } }, { name: 'business_inventory', args: {} }, { name: 'role_delegate', args: { roleId: childRole.id, version: childRole.version, task: 'Check selected evidence only', evidenceIds: evidenceId ? [evidenceId] : [] } }, { name: 'skill_result', args: { id: 'main-skill', facts: 'current stock only', hypotheses: '', counterevidence: '', gaps: 'historical stock unknown', evidenceIds: evidenceId ? [evidenceId] : [] } }];
    return index < calls.length ? event('', calls[index++]) : event('complete-result');
  };
  const host = new SessionStore(dir, store, args => runPi({ ...args, fetch }), fakeBusiness);
  publish(host.packages, 'main-skill', { collaborators: ['child-skill'] }); publish(host.packages, 'child-skill');
  const selection = { ...store.read().defaultSelection, modelId: 'child' }; childRole = role(host, 'child', config({ selection }));
  const parent = role(host, 'parent', config({ skills: [{ id: 'main-skill', version: 1 }, { id: 'child-skill', version: 1 }], delegates: [childRole.id], dataMode: 'inherit' }));
  const record = await host.create({ businessScope: scope });
  const result = await host.send(host.prepare(record.id, 'PARENT_SECRET_HISTORY analyze', [], [], [], [], [], { id: parent.id, version: parent.version }, null, null, { mode: 'auto', allowDelegation: true }), frame => frames.push(frame));
  assert.equal(result.lastError, null); assert.equal(result.messages.at(-1).text, 'complete-result'); assert.equal(requests.filter(body => body.model === 'child').length, 1);
  const task = host.tasks.get(result.taskId); assert.equal(task.skills.length, 2); assert.equal(task.delegations[0].status, 'complete'); assert.equal(task.delegations[0].usage.total, 110); assert.equal(task.budget.steps, requests.length); assert.equal(task.budget.reads, 1); assert.equal(task.results[0].verified, false); assert.ok(frames.some(frame => frame.type === 'delegate'));
  assert.deepEqual(task.evidenceIds, result.evidence.map(item => item.id)); assert.ok(task.candidates.some(item => item.kind === 'skill'));
  if (process.env.ASSET_E2E_RECEIPT) writeFileSync(process.env.ASSET_E2E_RECEIPT, JSON.stringify({ session: result, task, frames }), 'utf8');
  assert.equal(JSON.stringify(requests[0]).includes('complete-sop.mmd'), false);
});

test('shared read/model quotas and cancellation stop child runs; legacy roles do not silently upgrade', async t => {
  const dir = temp(t), host = new SessionStore(dir, settings(dir), async args => { args.budget.claim('steps'); if (args.text.startsWith('子任务')) { await new Promise(resolve => args.signal.addEventListener('abort', resolve, { once: true })); return { entries: [], text: 'partial', error: { code: 'cancelled', message: 'stopped' } }; } return { entries: [], text: 'ok', error: null }; });
  const old = host.writeLibrary('roles', { title: 'legacy', summary: '', content: 'old', source: 'manual', scopeMode: 'workspace' }); assert.equal(old.agent, undefined);
  const child = role(host, 'child', config({})), record = await host.create({}); assert.throws(() => host.prepareInvoke(child.id, { sessionId: record.id, version: child.version, task: 'work', evidenceIds: [], confirmed: false }), e => e.code === 'invalidInput');
  const running = host.invokeRole(host.prepareInvoke(child.id, { sessionId: record.id, version: child.version, task: 'work', evidenceIds: [], confirmed: true }), () => {}); await new Promise(resolve => setImmediate(resolve)); host.stop(record.id); await running;
  assert.equal(host.tasks.get(host.get(record.id).taskId).delegations[0].status, 'incomplete');
  const budget = new RunBudget({ maxBusinessReads: 1, maxModelSteps: 1, timeoutSeconds: null }); budget.claim('steps'); assert.throws(() => budget.claim('steps'), e => e.code === 'stepLimit'); assert.equal(budget.signal.aborted, true); budget.dispose();
});

test('asset AI proposals keep candidate continuity inputs but never write stores', async t => {
  const dir = temp(t), calls = [], host = new SessionStore(dir, settings(dir), async args => { calls.push(args); return { error: null, text: JSON.stringify({ reply: 'draft only', candidate: { kind: 'skill', files: { 'references/check.md': 'new text' }, remove: [] } }), entries: [] }; });
  const service = new AssetAuthoringService(host), result = await service.generate({ confirmed: true, target: 'skill', selection: host.settings.read().defaultSelection, context: 'current draft with previous candidate', messages: [{ role: 'user', content: 'improve' }], taskIds: [] });
  assert.equal(result.candidate.files['references/check.md'], 'new text'); assert.equal(calls[0].assetAuthoring, true); assert.equal(existsSync(host.packages.root), false); assert.equal(existsSync(host.tasks.root), false);
});

test('authenticated asset HTTP handlers run offline without a listener', async t => {
  const dir = temp(t), key = 'offline-internal-key-'.repeat(3), app = createAgentServer({ directory: dir, internalKey: key, businessClient: null, researchClient: null, workbenchClient: null });
  const request = async (path, method = 'GET', input = null, authorized = true) => { const req = Readable.from(input === null ? [] : [Buffer.from(JSON.stringify(input))]); req.method = method; req.url = path; req.headers = { 'content-type': 'application/json', ...(authorized ? { 'x-yfn-agent-key': key } : {}) }; req.socket = { remoteAddress: '127.0.0.1' }; const res = new EventEmitter(); res.statusCode = 0; res.headersSent = false; res.destroyed = false; res.writableEnded = false; let payload = ''; res.writeHead = status => { res.statusCode = status; res.headersSent = true; }; res.write = chunk => { payload += chunk; }; res.end = chunk => { if (chunk) payload += chunk; res.writableEnded = true; }; await app.server.listeners('request')[0](req, res); return { status: res.statusCode, body: JSON.parse(payload) }; };
  assert.equal((await request('/api/agent/assets/cards', 'GET', null, false)).status, 401); assert.equal((await request('/api/agent/assets/cards')).status, 200);
  assert.equal((await request('/api/agent/assets/cards', 'POST', card)).status, 201); assert.equal((await request('/api/agent/assets/cards')).body.items.length, 1);
  assert.equal(existsSync(join(dir, 'models.json')), false); assert.equal(existsSync(join(dir, 'sessions')), false);
});

test('configured role snapshots bind the actual model without fallback and deny unapproved delegation', async t => {
  const dir = temp(t), store = settings(dir), requests = [], host = new SessionStore(dir, store, args => runPi({ ...args, fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return event('bound-result'); } }));
  const bound = role(host, 'snapshot', config({ selection: { ...store.read().defaultSelection, modelId: 'child' } })), record = await host.create({});
  const prepared = host.prepare(record.id, 'snapshot call', [], [], [], [], [], { id: bound.id, version: bound.version });
  host.writeLibrary('roles', { title: bound.title, summary: '', content: 'later draft', source: 'manual', version: bound.version, agent: null }, bound.id);
  const result = await host.send(prepared, () => {}); assert.equal(result.lastError, null); assert.equal(requests[0].model, 'child'); assert.ok(JSON.stringify(requests[0].messages[0]).includes('ROLE_snapshot')); assert.equal(result.selection.modelId, 'main'); assert.equal(result.lastEffectiveSelection.modelId, 'child'); assert.equal(store.read().defaultSelection.modelId, 'main');
  const unavailable = host.writeLibrary('roles', { title: 'missing', summary: '', content: 'role', source: 'manual', scopeMode: 'workspace', agent: config({ selection: { ...store.read().defaultSelection, modelId: 'not-available' } }) });
  assert.throws(() => host.writeLibrary('roles', { version: unavailable.version }, unavailable.id, 'activate')); assert.equal(requests.length, 1);
  const budget = new RunBudget({ maxModelSteps: 3, maxBusinessReads: 3, timeoutSeconds: null }); t.after(() => budget.dispose());
  await assert.rejects(host.delegation.invoke({ budget, options: runtimeOptions({}), parentRole: bound }, { roleId: bound.id }), e => e.code === 'delegationNotAllowed'); assert.equal(budget.delegations, 0);
});
