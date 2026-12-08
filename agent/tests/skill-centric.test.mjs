import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { SkillPackageStore, skillTemplate, SKILL_DIRECTORIES } from '../src/skill-packages.mjs';
import { LibraryStore } from '../src/library.mjs';
import { ProductKnowledgeStore } from '../src/product-knowledge.mjs';
import { AssetAuthoringService } from '../src/asset-authoring.mjs';
import { saveAssetDraft } from '../src/asset-drafts.mjs';
import { createAgentServer } from '../src/server.mjs';
import { businessDate } from '../src/knowledge-context.mjs';
import { runPi } from '../src/pi-runtime.mjs';
const scope = { sourceAccount: 'offline', marketId: 'US', asin: 'B012345678', displayCurrency: 'USD', endDate: '2026-11-12' };
function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'skill-centric-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function settings(dir) { const s = new SettingsStore(dir), id = randomUUID(); s.save({ revision: 0, channels: [{ id, name: 'Offline', enabled: true, protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'offline-fake', models: [{ id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 65536, maxTokens: 4096 }] }], defaultSelection: { channelId: id, modelId: 'fixture', thinkingLevel: 'auto' } }); return s; }
function pack(host, id = 'diagnosis') { let p = host.packages.save({ id, title: id, schemaVersion: 2, files: { 'SKILL.md': skillTemplate(id), 'skill.json': JSON.stringify({ description: id, access: 'business' }) } }); p = host.packages.publish(id, { version: p.version }); return host.packages.configure(id, { version: p.version, enabled: true }); }
function enabled(host) { host.workspace.save({ ...host.workspace.read(), knowledgeEnabled: true }); }
function memory(host, body, extra = {}) { let m = host.writeLibrary('memories', { title: body, summary: body, content: 'FULL_' + body, source: 'User', scopeMode: 'workspace', ...extra }); return host.writeLibrary('memories', { version: m.version }, m.id, 'activate'); }
const card = extra => ({ title: '水管季节性', summary: '旺季4–8月；11月非旺季不证明降幅正常。', body: 'FULL_CARD_BODY_' + 'x'.repeat(9000), targetType: 'product', targetId: 'hose', market: 'US', tags: ['水管', '季节性'], kind: 'pattern', source: 'Offline observation, not proof', window: 'Example only', publish: true, ...extra });
const business = { validateScope: async value => structuredClone(value), get: async (_route, value) => ({ identity: { sourceAccount: value.sourceAccount, marketId: value.marketId, asin: value.asin } }) };

test('schema2 keeps empty folders and long source, validation blocks publish without rewriting', t => {
 const dir = temp(t), store = new SkillPackageStore(dir), long = '\n'.repeat(8) + '完整SOP'.repeat(7000);
 const p = store.save({ id: 'long', title: 'long', schemaVersion: 2, directories: [...SKILL_DIRECTORIES], files: { 'SKILL.md': skillTemplate('long'), 'sops/original.md': long } });
 assert.deepEqual(p.directories, SKILL_DIRECTORIES); assert.equal(p.validation.valid, true); assert.equal(p.hasUnpublishedChanges, true);
 for (const name of SKILL_DIRECTORIES) assert.ok(existsSync(join(store.root, 'drafts', 'long', '1', name)));
 const release = store.publish('long', { version: p.version }); assert.equal(release.enabled, false); assert.equal(release.hasUnpublishedChanges, false);
 const exported = store.export('long', 1); assert.equal(exported.files['sops/original.md'], long); assert.deepEqual(exported.directories, SKILL_DIRECTORIES);
 for (const name of SKILL_DIRECTORIES) assert.ok(existsSync(join(store.root, 'releases', 'long', '1', name)));
 const bad = store.save({ id: 'bad', title: 'bad', schemaVersion: 2, files: { 'SKILL.md': '# original\nno sections', 'outside/a.md': 'unchanged' } });
 assert.equal(bad.validation.valid, false); assert.throws(() => store.publish('bad', { version: bad.version }), e => e.code === 'invalidSkillFormat'); assert.equal(store.draft('bad').files['SKILL.md'], '# original\nno sections');
 const copy = store.save({ id: 'copy', title: 'copy', source: 'import', files: exported.files, schemaVersion: 2, directories: exported.directories, provenance: null });
 assert.equal(copy.files['sops/original.md'], long);
});

test('saved draft cannot change published discovery config or enabled availability', t => {
 const dir = temp(t), host = new SessionStore(dir, settings(dir)); let p = pack(host);
 const draft = host.packages.draft(p.id); p = host.packages.save({ id: p.id, title: 'Changed draft', version: draft.version, files: { ...draft.files, 'skill.json': JSON.stringify({ description: 'DRAFT_ONLY', requiresExecution: true }) } }, p.id);
 assert.equal(host.packages.catalog(false)[0].description, 'diagnosis'); assert.equal(host.packages.catalog(false)[0].runnable, true); assert.equal(p.enabled, true); assert.equal(p.hasUnpublishedChanges, true);
 assert.equal(p.publishedConfig.runnable, true, 'published availability is not draft requirements');
 const disabled = host.packages.configure(p.id, { version: p.version, enabled: false }); assert.equal(disabled.enabled, false); p = host.packages.configure(p.id, { version: disabled.version, enabled: true });
 assert.throws(() => host.packages.save({ title: 'stale', version: 1, files: draft.files }, p.id), e => e.code === 'assetVersionConflict');
 p = host.packages.publish(p.id, { version: p.version }); assert.equal(p.enabled, true); assert.equal(host.packages.catalog(false)[0].runnable, false); assert.equal(host.packages.release(p.id, 1).config.runnable, true);
});

test('memories have bounded validity, exact version replacement and deliberate keep-active', t => {
 const dir = temp(t), store = new LibraryStore(dir, 'memories');
 assert.throws(() => store.create({ title: 'goal', summary: '', content: 'goal', source: 'User', scopeMode: 'workspace', purpose: 'goal' }), e => e.code === 'invalidInput');
 let m = store.create({ title: 'goal', summary: '', content: 'first', source: 'User', scopeMode: 'workspace', purpose: 'goal', validFrom: '2026-01-01', validTo: '2026-12-31' }); m = store.mutate(m.id, { version: m.version }, 'activate');
 assert.equal(store.select(null, [{ id: m.id, version: m.version }], '2026-11-12').length, 1);
 assert.throws(() => store.select(null, [{ id: m.id, version: m.version }], '2027-01-01'), e => e.code === 'librarySelectionInvalid');
 const first = m; m = store.mutate(m.id, { title: 'goal', summary: '', content: 'second', source: 'User', version: m.version, keepActive: true }, 'edit');
 assert.equal(m.status, 'active'); assert.equal(m.id, first.id); assert.equal(store.history(m.id).items[1].content, 'first'); assert.equal(m.validTo, '2026-12-31');
 m = store.mutate(m.id, { title: 'goal', summary: '', content: 'third', source: 'User', version: m.version }, 'edit'); assert.equal(m.status, 'draft');
});

test('task keeps an explicit Skill over followups and old release after a new publish', async t => {
 const dir = temp(t), prompts = [], host = new SessionStore(dir, settings(dir), async args => { prompts.push(args.assetPrompt); return { entries: [], error: null, text: 'done' }; }); let p = pack(host); const s = await host.create({});
 const ctx = await host.writeTaskContext(s.id, { action: 'start', expectedTaskId: null, objective: '调查', skillRef: { id: p.id, version: 1 }, confirmed: true });
 const a = await host.send(host.prepare(s.id, 'first'), () => {}); assert.equal(a.taskId, ctx.task.id); assert.equal(a.taskContext.skillRef.version, 1);
 p = host.packages.draft(p.id); p = host.packages.save({ title: p.title, version: p.version, files: { ...p.files, 'references/new.md': 'new' } }, p.id); host.packages.publish(p.id, { version: p.version });
 const b = await host.send(host.prepare(s.id, '继续'), () => {}); assert.equal(b.lastError, null); assert.equal(a.taskId, b.taskId); assert.equal(b.messages.at(-1).execution.skills[0].version, 1);
 await assert.rejects(host.writeTaskContext(s.id, { action: 'close', expectedTaskId: null, confirmed: true }), e => e.code === 'taskConflict');
 await host.writeTaskContext(s.id, { action: 'close', expectedTaskId: ctx.task.id, confirmed: true }); assert.equal(host.taskContext(s.id).task, null);
 const c = await host.send(host.prepare(s.id, '新问题', [], [], [], [], [], null, null, null, { mode: 'auto' }), () => {}); assert.notEqual(c.taskId, a.taskId); assert.equal(c.taskContext.skillRef, null);
});

test('trusted task products never widen data access; mismatch and late validation do not commit', async t => {
 const dir = temp(t), host = new SessionStore(dir, settings(dir), undefined, business); const plain = await host.create({});
 await assert.rejects(host.writeTaskContext(plain.id, { action: 'start', expectedTaskId: null, products: [scope], confirmed: true }), e => e.code === 'accessDenied');
 const s = await host.create({ dataAccess: 'workspace' }); const result = await host.writeTaskContext(s.id, { action: 'start', expectedTaskId: null, products: [scope], confirmed: true }); assert.deepEqual(result.task.products, [scope]); assert.equal(host.get(s.id).dataAccess, 'workspace'); assert.equal(host.get(s.id).businessScope, null);
 host.businessClient = { ...business, get: async () => ({ identity: { ...scope, asin: 'B099999999' } }) };
 await assert.rejects(host.writeTaskContext(s.id, { action: 'update', expectedTaskId: result.task.id, products: [scope], confirmed: true }), e => e.code === 'businessScopeMismatch'); assert.equal(host.get(s.id).taskId, result.task.id);
 host.businessClient = { ...business, validateScope: async value => { host.metadata(s.id, { title: 'Changed during validation' }); return value; } };
 await assert.rejects(host.writeTaskContext(s.id, { action: 'update', expectedTaskId: result.task.id, products: [scope], confirmed: true }), e => e.code === 'taskConflict');
});

test('small card hints are not full-body injection and actual reads retain exact provenance', async t => {
 const dir = temp(t), frames = []; let host, wanted;
 host = new SessionStore(dir, settings(dir), async args => {
  assert.ok(args.assetPrompt.includes('水管')); assert.ok(!args.assetPrompt.includes('FULL_CARD_BODY_'));
  const read = args.tools.find(tool => tool.name === 'asset_read');
  const out = JSON.parse((await read.execute('r', { kind: 'card', id: wanted.id, version: wanted.version, count: 80 })).content[0].text); assert.equal(out.more, true);
  return { entries: [], error: null, text: 'seasonality is a hypothesis, not proof' };
 }, business); enabled(host); wanted = host.cards.save(card()); host.cards.bind({ identity: { sourceAccount: scope.sourceAccount, marketId: scope.marketId, asin: scope.asin }, product: 'hose' });
 for (let i = 0; i < 12; i++) host.cards.save(card({ title: '其他' + i, targetType: 'general', targetId: '', market: '', summary: '其他资料' }));
 const s = await host.create({ dataAccess: 'workspace' }); await host.writeTaskContext(s.id, { action: 'start', expectedTaskId: null, products: [scope], confirmed: true });
 const out = await host.send(host.prepare(s.id, '分析水管销量'), event => frames.push(event)); assert.equal(out.lastError, null);
 const resources = out.messages.at(-1).execution.resources; assert.ok(resources.some(item => item.kind === 'card' && item.phase === 'hint' && item.id === wanted.id)); assert.ok(resources.some(item => item.phase === 'read' && item.version === wanted.version && item.count === 80));
 assert.ok(resources.filter(item => item.phase === 'hint' && item.kind === 'card').length <= 4); assert.equal(out.evidence.length, 0); assert.ok(frames.some(item => item.type === 'knowledge'));
 if (process.env.SKILL_CENTRIC_RECEIPT) writeFileSync(process.env.SKILL_CENTRIC_RECEIPT, JSON.stringify({ session: out, task: host.tasks.get(out.taskId), frames, packages: host.packages.list(), cards: host.cards.list() }), 'utf8');
});

test('dated memory is excluded from automatic discovery and invocation after expiry', async t => {
 const dir = temp(t); let host, old;
 host = new SessionStore(dir, settings(dir), async args => { assert.ok(!args.assetPrompt.includes('EXPIRED_GOAL')); const catalog = args.tools.find(tool => tool.name === 'library_catalog'); const found = JSON.parse((await catalog.execute('x', { kind: 'memories' })).content[0].text).items; assert.ok(!found.some(item => item.id === old.id)); return { entries: [], text: 'done', error: null }; }); enabled(host);
 old = memory(host, 'EXPIRED_GOAL', { purpose: 'goal', validFrom: '2020-01-01', validTo: '2020-02-01' }); memory(host, 'PREFERENCE'); const s = await host.create({}); const out = await host.send(host.prepare(s.id, 'report'), () => {}); assert.equal(out.lastError, null); assert.ok(out.messages.at(-1).execution.resources.some(item => item.kind === 'memory' && item.phase === 'hint'));
});

test('authoring uses only selected messages and saves only an explicitly confirmed draft', async t => {
 const dir = temp(t), calls = [], host = new SessionStore(dir, settings(dir), async args => { calls.push(args); return { entries: [], error: null, text: args.assetAuthoring ? JSON.stringify({ reply: 'candidate', candidate: { kind: 'skill', files: { 'SKILL.md': skillTemplate('Example') }, remove: [] } }) : 'SELECTED_ANSWER' }; });
 const s = await host.create({}); const first = await host.send(host.prepare(s.id, 'SELECTED_REQUEST'), () => {}); await host.send(host.prepare(s.id, 'UNSELECTED_SECRET'), () => {});
 const result = await new AssetAuthoringService(host).generate({ target: 'skill', confirmed: true, selection: host.settings.read().defaultSelection, context: '', messages: [{ role: 'user', content: '整理可重复方法' }], messageIds: [first.messages[0].id], taskIds: [], sessionId: s.id });
 assert.ok(calls.at(-1).text.includes('SELECTED_REQUEST')); assert.ok(!calls.at(-1).text.includes('UNSELECTED_SECRET')); assert.equal(existsSync(host.packages.root), false);
 const input = { target: 'skill', confirmed: true, sessionId: s.id, messageIds: [first.messages[0].id], payload: { id: 'example', title: 'Example', source: 'User reviewed AI draft', files: result.candidate.files } };
 assert.throws(() => saveAssetDraft(host, { ...input, confirmed: false }), e => e.code === 'invalidInput');
 const saved = saveAssetDraft(host, input); assert.equal(saved.resource.publishedVersion, null); assert.equal(saved.resource.enabled, false); assert.equal(saved.resource.schemaVersion, 2); assert.equal(saved.resource.provenance.messageIds[0], first.messages[0].id);
 assert.throws(() => saveAssetDraft(host, { ...input, id: saved.resource.id, version: 999 }), e => e.code === 'assetVersionConflict'); assert.equal(host.packages.catalog(false).length, 0);
});
test('new authenticated routes work offline without a listening server and conversion preserves original', async t => {
 const dir = temp(t), key = 'offline-key-'.repeat(4), app = createAgentServer({ directory: dir, internalKey: key, businessClient: business, researchClient: null, workbenchClient: null }); settings(dir);
 const request = async (path, method = 'GET', input = null) => { const req = Readable.from(input === null ? [] : [Buffer.from(JSON.stringify(input))]); Object.assign(req, { method, url: path, headers: { 'content-type': 'application/json', 'x-yfn-agent-key': key }, socket: { remoteAddress: '127.0.0.1' } }); const res = new EventEmitter(); let payload = ''; Object.assign(res, { destroyed: false, writableEnded: false, headersSent: false, writeHead(status) { this.statusCode = status; this.headersSent = true; }, write(chunk) { payload += chunk; }, end(chunk) { payload += chunk ?? ''; this.writableEnded = true; } }); await app.server.listeners('request')[0](req, res); return { status: res.statusCode, body: JSON.parse(payload) }; };
 const s = await app.sessions.create({}); assert.equal((await request('/api/agent/sessions/' + s.id + '/task-context')).body.task, null);
 let old = app.sessions.writeLibrary('skills', { title: 'Original', summary: '', content: ' FULL_ORIGINAL\n\nA --> B\n', source: 'Human', scopeMode: 'workspace' }); old = app.sessions.writeLibrary('skills', { version: old.version }, old.id, 'activate'); const original = old.content;
 const converted = await request('/api/agent/assets/skills/from-text', 'POST', { id: 'converted', title: 'Converted', textId: old.id, textVersion: old.version, confirmed: true }); assert.equal(converted.status, 201); assert.equal(converted.body.files['sops/legacy.md'], original); assert.equal(converted.body.validation.valid, true); assert.equal(app.sessions.libraries.skills.history(old.id).items.at(-1).content, original); assert.equal(app.sessions.libraries.skills.list().items[0].convertedTo.id, 'converted');
 assert.equal(app.sessions.libraries.skills.select(null, [{ id: old.id, version: old.version }]).length, 1, 'conversion draft keeps old ability available');
 const published = await request('/api/agent/assets/skills/converted/publish', 'POST', { version: converted.body.version }); assert.equal(published.status, 200);
 const activated = await request('/api/agent/assets/skills/converted/configure', 'POST', { version: published.body.version, enabled: true }); assert.equal(activated.status, 200);
 assert.equal(app.sessions.libraries.skills.list().items[0].convertedTo.state, 'complete'); assert.throws(() => app.sessions.libraries.skills.select(null, [{ id: old.id, version: old.version }]), e => e.code === 'skillMigrated');
 await request('/api/agent/assets/skills/converted/configure', 'POST', { version: activated.body.version, enabled: false }); assert.throws(() => app.sessions.libraries.skills.select(null, [{ id: old.id, version: old.version }]), e => e.code === 'skillMigrated');
 let m = memory(app.sessions, 'Manual preference'); assert.equal((await request('/api/agent/library/memories/' + m.id + '/history')).body.items.length, 2);
 assert.equal((await request('/api/agent/assets/drafts', 'POST', { confirmed: true, target: 'memory', payload: { title: 'new', summary: '', content: 'one', source: 'User', scopeMode: 'workspace' } })).body.resource.status, 'draft');
 assert.ok(businessDate().match(/^\d{4}-\d{2}-\d{2}$/));
});

test('document expansion needs this-run retrieval and unchanged enabled source', async t => {
 const dir = temp(t), docId = randomUUID(), libId = randomUUID(), source = { id: randomUUID(), documentId: docId, documentVersion: 2, libraryId: libId, title: 'Manual.md', chunkIndex: 0, text: 'Only matching passage', score: 0.8 }; let permitted = true, currentVersion = 2, host;
 const kb = { overview: () => ({ index: { status: 'ready' }, embedding: { enabled: true }, libraries: [{ id: libId, name: 'Library', enabled: permitted }] }), search: async () => ({ query: 'manual', items: [source] }), document: () => ({ document: { id: docId, version: currentVersion, name: 'Manual.md', status: 'ready', content: 'FULL_DOCUMENT_' + 'x'.repeat(9000) } }) };
 host = new SessionStore(dir, settings(dir), async args => {
  const search = args.tools.find(item => item.name === 'knowledge_search'), read = args.tools.find(item => item.name === 'knowledge_document_read');
  await assert.rejects(read.execute('x', { id: docId, version: 2 }), e => e.code === 'knowledgeSourceUnavailable');
  await search.execute('x', { query: 'manual' }); const part = JSON.parse((await read.execute('x', { id: docId, version: 2, count: 60 })).content[0].text); assert.equal(part.count, 60); assert.equal(part.more, true);
  currentVersion = 3; await assert.rejects(read.execute('x', { id: docId, version: 2 }), e => e.code === 'knowledgeSourceUnavailable'); currentVersion = 2; permitted = false;
  await assert.rejects(read.execute('x', { id: docId, version: 2 }), e => e.code === 'knowledgeSourceUnavailable'); return { entries: [], error: null, text: 'done' };
 }, null, null, null, kb); enabled(host); const s = await host.create({}); const result = await host.send(host.prepare(s.id, 'manual'), () => {}); assert.equal(result.lastError, null); assert.equal(result.messages.at(-1).execution.knowledgeSources.length, 1); assert.ok(result.messages.at(-1).execution.resources.some(row => row.kind === 'document' && row.count === 60));
});

test('multi-product matching stamps separate identities and excludes unknown products', t => {
 const dir = temp(t), cards = new ProductKnowledgeStore(dir), other = { ...scope, asin: 'B099999999' };
 const a = cards.save(card()), b = cards.save(card({ title: 'Other product', targetId: 'other' }));
 for (const [value, product] of [[scope, 'hose'], [other, 'other']]) cards.bind({ identity: { sourceAccount: value.sourceAccount, marketId: value.marketId, asin: value.asin }, product });
 const all = cards.searchMany([scope, other]); assert.deepEqual(all.find(x => x.id === a.id).matchedProducts, ['offline/US/B012345678']); assert.deepEqual(all.find(x => x.id === b.id).matchedProducts, ['offline/US/B099999999']);
 assert.equal(cards.searchMany([{ ...scope, asin: 'B011111111' }]).length, 0);
});

test('cancelled product validation and disabled knowledge cannot commit or disclose hints', async t => {
 const dir = temp(t), controller = new AbortController(), host = new SessionStore(dir, settings(dir), async args => { assert.ok(!args.assetPrompt.includes('SECRET_CARD')); assert.ok(!args.tools.some(tool => tool.name === 'product_cards_search')); return { entries: [], error: null, text: 'done' }; }, { ...business, get: async (_route, value) => { controller.abort(); return { identity: value }; } });
 host.cards.save(card({ title: 'SECRET_CARD', targetType: 'general', targetId: '', market: '' })); const s = await host.create({ dataAccess: 'workspace' });
 await assert.rejects(host.writeTaskContext(s.id, { action: 'start', expectedTaskId: null, products: [scope], confirmed: true }, controller.signal), e => e.code === 'cancelled'); assert.equal(host.get(s.id).taskId, undefined);
 const result = await host.send(host.prepare(s.id, 'report', [], [], [], [], [], null, null, null, { mode: 'auto' }), () => {}); assert.equal(result.lastError, null);
});

test('expired workspace goal cannot be reattached by choosing an old ASIN investigation date', async t => {
 const dir = temp(t), host = new SessionStore(dir, settings(dir), undefined, business); enabled(host);
 const old = memory(host, 'OLD_GOAL', { purpose: 'goal', validFrom: '2020-01-01', validTo: '2020-12-31' }), s = await host.create({ businessScope: { ...scope, endDate: '2020-06-01' } });
 assert.throws(() => host.prepare(s.id, 'report', [], [], [], [{ id: old.id, version: old.version }]), e => e.code === 'librarySelectionInvalid');
});

test('real Pi offline carries knowledge traces and progressive tool results without default coding tools', async t => {
 const dir = temp(t), requests = []; let host, cardItem;
 const sse = call => { const delta = call ? { role: 'assistant', tool_calls: [{ index: 0, id: 'card-read', type: 'function', function: { name: 'asset_read', arguments: JSON.stringify({ kind: 'card', id: cardItem.id, version: cardItem.version, count: 90 }) } }] } : { role: 'assistant', content: 'Seasonal hypothesis only.' }; return new Response('data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] }) + '\n\ndata: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: call ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } }) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }); };
 host = new SessionStore(dir, settings(dir), args => runPi({ ...args, fetch: async (_url, init) => { const body = JSON.parse(init.body); requests.push(body); return sse(requests.length === 1); } })); enabled(host);
 cardItem = host.cards.save(card({ targetType: 'general', targetId: '', market: '' })); pack(host); const chat = await host.create({});
 const result = await host.send(host.prepare(chat.id, '水管销量季节性'), () => {}); assert.equal(result.lastError, null); assert.equal(requests.length, 2); assert.ok(!JSON.stringify(requests[0]).includes('FULL_CARD_BODY_'));
 assert.ok(requests[0].tools.every(tool => !/shell|bash|sql|write_file/.test(tool.function.name))); assert.ok(result.messages.at(-1).execution.resources.some(item => item.phase === 'read' && item.kind === 'card' && item.count === 90)); assert.equal(result.messages.at(-1).execution.tools[0].callId, 'card-read');
});
