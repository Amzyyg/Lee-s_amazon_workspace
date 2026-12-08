import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { SessionStore } from '../src/sessions.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { createAgentServer } from '../src/server.mjs';
import { skillTemplate } from '../src/skill-packages.mjs';
import { adviceReview } from '../src/advice-review.mjs';
import { replayRunText } from '../src/runs.mjs';
import { collectAdvertisingAdvice } from '../src/advice.mjs';
import { RunBudget } from '../src/run-budget.mjs';
import { runPi } from '../src/pi-runtime.mjs';
function setup(t, runner) {
 const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'readonly-foundation-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
 const settings = new SettingsStore(dir), channelId = randomUUID(); settings.save({ revision: 0, channels: [{ id: channelId, name: 'Offline', enabled: true, protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'fake-never-send', models: [{ id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 65536, maxTokens: 4096 }] }], defaultSelection: { channelId, modelId: 'fixture', thinkingLevel: 'auto' } });
 return { dir, settings, host: new SessionStore(dir, settings, runner, null, null, null) };
}
const wait = async (host, sid, rid) => { for (let n = 0; n < 100; n++) { const run = host.run(sid, rid); if (!['accepted', 'running'].includes(run.status)) return run; await new Promise(resolve => setTimeout(resolve, 5)); } assert.fail('offline run did not finish'); };
const input = (text = 'investigate') => ({ text, requestKey: randomUUID(), runtime: { mode: 'off' } });
function pack(host) { let p = host.packages.save({ id: 'fixture', title: 'Fixture', schemaVersion: 2, files: { 'SKILL.md': skillTemplate('Fixture') } }); p = host.packages.publish(p.id, { version: p.version }); return host.packages.configure(p.id, { version: p.version, enabled: true }); }

test('idempotency is checked while busy and after terminal; conflict and new intent never queue', async t => {
 let calls = 0, release; const { host } = setup(t, async args => { calls++; args.onEvent({ type: 'delta', text: 'first' }); await new Promise(resolve => { release = resolve; }); return { entries: [], text: 'first', error: null }; });
 const s = await host.create({}), request = input(), a = host.startRun(s.id, request);
 assert.equal(host.startRun(s.id, request).id, a.id); assert.equal(calls, 1);
 assert.throws(() => host.startRun(s.id, { ...request, text: 'different' }), e => e.code === 'runRequestConflict');
 assert.throws(() => host.startRun(s.id, input('new')), e => e.code === 'sessionBusy');
 release(); assert.equal((await wait(host, s.id, a.id)).status, 'completed');
 assert.equal(host.startRun(s.id, request).id, a.id); assert.equal(calls, 1); assert.equal(host.get(s.id).messages.length, 2);
 const task = host.tasks.view(host.get(s.id).taskId, s.id); assert.equal(task.lifecycle, 'open'); assert.equal(task.resultSnapshots.length, 1); assert.equal(task.resultSnapshots[0].verified, false);
});

test('persistent deltas replay rollback, exclude thinking and retain exact immutable result versions', async t => {
 let turn = 0; const { host } = setup(t, async args => { turn++; args.onEvent({ type: 'delta', text: 'keep bad' }); args.onEvent({ type: 'thinking', text: 'PRIVATE_THOUGHT' }); args.onEvent({ type: 'retry', attempt: 1, maxRetries: 2, delayMs: 2, reason: 'requestTimeout', rollbackTextChars: 3, rollbackThinkingChars: 15 }); args.onEvent({ type: 'delta', text: 'good' + turn }); return { entries: [], text: 'keep good' + turn, error: null }; });
 const s = await host.create({}), a = host.startRun(s.id, input()); await wait(host, s.id, a.id);
 const record = host.get(s.id), tid = record.taskId, first = JSON.stringify(host.tasks.result(tid, s.id, 1));
 assert.equal(replayRunText(host.runs.get(s.id, a.id)), 'keep good1'); assert.ok(!JSON.stringify(host.runs.get(s.id, a.id)).includes('PRIVATE_THOUGHT'));
 const b = host.startRun(s.id, input('followup')); await wait(host, s.id, b.id);
 assert.equal(host.get(s.id).taskId, tid); assert.equal(JSON.stringify(host.tasks.result(tid, s.id, 1)), first); assert.equal(host.tasks.result(tid, s.id, 2).text, 'keep good2');
 const page = host.runEvents(s.id, a.id, 0); assert.deepEqual(page.items.map(e => e.sequence), page.items.map((_, i) => i + 1));
 assert.throws(() => host.runEvents(s.id, a.id, 999), e => e.code === 'eventCursorInvalid');
 assert.equal(turn, 2); host.runEvents(s.id, a.id, 0); host.run(s.id, a.id); assert.equal(turn, 2);
});

test('stop wins over a late provider completion and does not close the task', async t => {
 let calls = 0; const { host } = setup(t, async args => { calls++; await new Promise(resolve => args.signal.addEventListener('abort', resolve, { once: true })); return { entries: [], text: 'late', error: null }; });
 const s = await host.create({}), run = host.startRun(s.id, input()); host.stopRun(s.id, run.id); host.stopRun(s.id, run.id);
 const done = await wait(host, s.id, run.id); assert.equal(done.status, 'cancelled'); assert.equal(calls, 1); assert.equal(host.tasks.view(host.get(s.id).taskId, s.id).lifecycle, 'open');
 host.stopRun(s.id, run.id); assert.equal(host.run(s.id, run.id).status, 'cancelled');
});

test('restart reconciles persisted text without model replay or old-record migration', async t => {
 const { host, dir, settings } = setup(t, async () => assert.fail('must not run')); const s = await host.create({}), accepted = host.acceptRequest(s.id, input());
 host.runs.append(s.id, accepted.run.id, { type: 'delta', text: 'persisted only' });
 const record = host.read(s.id); record.messages.push({ id: accepted.run.inputRefs.assistantMessageId, role: 'assistant', text: '', thinking: '', timestamp: accepted.run.startedAt, execution: { runId: accepted.run.id, status: 'running', tools: [] } }); host.saveRecord(record);
 const restored = new SessionStore(dir, settings, async () => assert.fail('must not run'), null, null, null); restored.recoverRuns();
 assert.equal(restored.run(s.id, accepted.run.id).status, 'interrupted'); assert.equal(restored.get(s.id).messages[0].text, 'persisted only');
 const bytes = readFileSync(host.file(s.id)); restored.get(s.id); assert.deepEqual(readFileSync(host.file(s.id)), bytes);
});

test('findings locate exact saved rows and reject another namespace/version, preserving invalid candidates', async t => {
 const { host } = setup(t, async () => ({ entries: [], text: 'done', error: null })); const s = await host.create({}), task = host.tasks.begin(host.read(s.id), 'scope');
 const record = host.read(s.id), eid = randomUUID(); record.evidence = [{ id: eid }]; record.evidenceData = { [eid]: { rows: [{ rowKey: 'exact', units: '12' }, { rowKey: 'other', units: '0' }] } }; host.tasks.update(task.id, v => v.evidenceIds.push(eid));
 const f = (kind, sourceId, extra = {}) => ({ id: randomUUID(), kind: 'fact', text: 'candidate', limitations: ['not causal'], citations: [{ sourceKind: kind, sourceId, ...extra }] });
 const result = host.tasks.findings(task.id, record, {}, [f('business', eid, { locator: { tableId: 'rows', rowKey: 'exact', field: 'units' } }), f('business', eid, { locator: { tableId: 'rows', rowKey: 'missing', field: 'units' } }), f('card', eid, { version: 1 })]);
 assert.equal(result[0].citations[0].validation.value, '12'); assert.equal(result[0].verified, false); assert.equal(result[1].citations[0].validation.status, 'invalid'); assert.equal(result[2].citations[0].validation.status, 'invalid');
});

test('feedback/review are versioned user records, reports are fixed safe artifacts with no calls', async t => {
 let calls = 0; const { host } = setup(t, async () => { calls++; return { entries: [], text: '<script>bad()</script>', error: null }; }); const s = await host.create({}), r = host.startRun(s.id, input()); await wait(host, s.id, r.id);
 const tid = host.get(s.id).taskId, eid = randomUUID();
 const scope = { sourceAccount: 'offline', marketId: 'US', asin: 'B012345678', endDate: '2026-11-12', displayCurrency: 'USD' };
 const identity = { level: 'campaign', key: 'exact-campaign', sourceAccount: 'offline', marketId: 'US', adType: 'SP', campaignId: 'campaign', adGroupId: null, targetFamily: null, targetId: null, keywordId: null, searchTerm: null, normalizedSearchTerm: null, reportKind: 'campaign', currency: 'USD' };
 const labels = { campaignName: 'Fixture campaign', adGroupName: null, targetText: null, matchType: null, targetingType: null, origin: null, searchTerm: null };
 const adviceSource = { businessScope: scope, evidence: [{ id: eid, toolName: 'business_advertising', scope, endpoint: '/api/business-diagnostics/advertising', completeness: 'partial', truncated: false }], evidenceData: { [eid]: { queryEcho: { ...scope, route: 'advertising', level: 'campaign' }, children: [{ identity, labels }] } } };
 const acceptedAdvice = collectAdvertisingAdvice('```agent-advice\n' + JSON.stringify({ version: 1, items: [{ kind: 'observe', evidenceId: eid, objectKey: identity.key, contextEvidenceIds: [], title: 'Observe', reason: 'Partial source', risks: ['risk'], recheck: ['same object'] }] }) + '\n```', adviceSource).advice[0];
 assert.ok(acceptedAdvice); const aid = acceptedAdvice.id;
 host.tasks.update(tid, task => { task.evidenceIds.push(eid); task.adviceRecords.push({ ...acceptedAdvice, taskId: tid, runId: r.id, resultRevision: 1, createdAt: new Date().toISOString() }); });
 const request = { expectedRevision: 0, disposition: 'accepted', note: 'human', reportedHandling: { kind: 'userReported', handledAt: null, description: 'user says handled' }, followUp: null };
 const saved = adviceReview(host, s.id, tid, aid, request); assert.equal(saved.review.actor, 'singleAdministrator'); assert.equal(saved.advice.status, 'pendingReview'); assert.equal(saved.review.reportedHandling.handledAt, null);
 assert.throws(() => adviceReview(host, s.id, tid, aid, request), e => e.code === 'adviceReviewConflict');
 const task = host.tasks.get(tid); host.tasks.feedback(tid, s.id, { kind: 'helpful', note: 'helpful', citedRefs: [eid], resultRevision: 1, expectedRevision: task.revision });
 assert.throws(() => host.tasks.feedback(tid, s.id, { kind: 'correction', note: 'stale', expectedRevision: task.revision }), e => e.code === 'taskFeedbackConflict');
 const artifact = host.artifacts.publish(s.id, tid, { confirmed: true, resultRevision: 1, templateVersion: 1, format: 'html' }); assert.ok(artifact.content.includes('&lt;script&gt;')); assert.ok(!artifact.content.includes('<script>bad'));
 assert.equal(host.artifacts.publish(s.id, tid, { confirmed: true, resultRevision: 1, templateVersion: 1, format: 'html' }).id, artifact.id); assert.equal(calls, 1);
 const other = await host.create({}); assert.throws(() => host.artifacts.get(other.id, tid, artifact.id), e => e.code === 'taskNotFound');
 if (process.env.FOUNDATION_RECEIPT) writeFileSync(process.env.FOUNDATION_RECEIPT, JSON.stringify({ run: host.run(s.id, r.id), events: host.runEvents(s.id, r.id, 0), task: host.tasks.view(tid, s.id), result: host.tasks.result(tid, s.id, 1), artifact, review: saved }), 'utf8');
});

test('real Pi SDK offline writes root events and Skill result with actual source identity', async t => {
 let requests = 0; const { host } = setup(t, args => runPi({ ...args, fetch: async (_url, init) => { requests++; const body = JSON.parse(init.body); assert.ok(body.tools.every(row => !/shell|sql|write_file/.test(row.function.name))); const call = requests === 1; const delta = call ? { role: 'assistant', tool_calls: [{ index: 0, id: 'result-call', type: 'function', function: { name: 'skill_result', arguments: JSON.stringify({ id: 'fixture', facts: 'observation', hypotheses: 'possible', counterevidence: '', gaps: 'missing history', evidenceIds: [] }) } }] } : { role: 'assistant', content: 'No causal claim.' }; return new Response('data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] }) + '\n\ndata: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: call ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } }) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }); } })); pack(host);
 const s = await host.create({}), run = host.startRun(s.id, { text: 'investigate', requestKey: randomUUID(), runtime: { mode: 'manual', skillRef: { id: 'fixture', version: 1 } } }); const done = await wait(host, s.id, run.id);
 assert.equal(done.status, 'completed'); assert.equal(requests, 2); const result = host.tasks.result(host.get(s.id).taskId, s.id, 1); assert.deepEqual(result.gaps, ['missing history']); assert.equal(result.structuralValidation, 'valid'); assert.equal(result.runId, run.id);
 assert.equal(host.runEvents(s.id, run.id, 0).items.filter(event => event.type === 'model').length, 2);
});

test('authenticated new routes retain NDJSON legacy and accept R2 separately', async t => {
 const { dir } = setup(t); const key = 'offline-key-'.repeat(4); let calls = 0; const app = createAgentServer({ directory: dir, internalKey: key, runner: async () => { calls++; return { entries: [], text: 'done', error: null }; }, businessClient: null, researchClient: null, workbenchClient: null });
 const request = async (path, method = 'GET', input = null, authorized = true) => { const req = Readable.from(input === null ? [] : [Buffer.from(JSON.stringify(input))]); Object.assign(req, { method, url: path, headers: { 'content-type': 'application/json', ...(authorized ? { 'x-yfn-agent-key': key } : {}) }, socket: { remoteAddress: '127.0.0.1' } }); const res = new EventEmitter(); let payload = ''; Object.assign(res, { destroyed: false, writableEnded: false, headersSent: false, writeHead(status, headers) { this.statusCode = status; this.headers = headers; this.headersSent = true; }, write(chunk) { payload += chunk; }, end(chunk) { payload += chunk ?? ''; this.writableEnded = true; } }); await app.server.listeners('request')[0](req, res); return { status: res.statusCode, headers: res.headers, payload }; };
 const s = await app.sessions.create({}), path = '/api/agent/sessions/' + s.id + '/runs', req = input(); const accepted = await request(path, 'POST', req); assert.equal(accepted.status, 202); const run = JSON.parse(accepted.payload); await wait(app.sessions, s.id, run.id);
 assert.equal((await request(path + '/' + run.id, 'GET', null, false)).status, 401); assert.equal((await request(path, 'POST', req)).status, 202); assert.equal(calls, 1);
 const legacy = await request('/api/agent/sessions/' + s.id + '/messages', 'POST', { text: 'old' }); assert.ok(legacy.headers['Content-Type'].includes('ndjson')); assert.equal(calls, 2);
 const tid = app.sessions.get(s.id).taskId, reportPath = '/api/agent/assets/sessions/' + s.id + '/tasks/' + tid + '/artifacts';
 const report = await request(reportPath, 'POST', { confirmed: true, resultRevision: 1, templateVersion: 1, format: 'markdown' }); assert.equal(report.status, 201);
 const aid = JSON.parse(report.payload).id, download = await request(reportPath + '/' + aid + '/download'); assert.equal(download.status, 200); assert.ok(download.headers['Content-Disposition'].includes('attachment')); assert.ok(download.payload.includes('结果版本：1'));
 assert.equal((await request(reportPath + '/' + aid + '/download', 'GET', null, false)).status, 401); assert.equal(calls, 2);
});

test('evidence-only parent cannot unlock business tools through inherit child or direct invocation', async t => {
 const calls = [], { host } = setup(t, async args => { calls.push(args); return { entries: [], text: 'child', error: null }; });
 const role = (title, agent) => { let value = host.writeLibrary('roles', { title, summary: '', content: 'role', source: 'User', scopeMode: 'workspace', agent }); return host.writeLibrary('roles', { version: value.version }, value.id, 'activate'); };
 const config = extra => ({ mode: 'agent', selection: null, skills: [], guides: [], delegates: [], maxDelegations: 3, dataMode: 'evidence', ...extra });
 const child = role('child', config({ dataMode: 'inherit' })), parent = role('parent', config({ delegates: [child.id] }));
 const session = await host.create({ dataAccess: 'workspace' }), record = host.read(session.id), task = host.tasks.begin(record, 'readonly');
 const budget = new RunBudget(host.settings.runLimits());
 try { await host.delegation.invoke({ record, budget, taskId: task.id, parentRole: parent, effectiveDataAccess: 'none', options: { allowDelegation: true, useGuides: true }, emit: () => {}, saveEvidence: () => assert.fail('no new business evidence') }, { roleId: child.id, version: child.version, task: 'Check selected evidence', evidenceIds: [] }); }
 finally { budget.dispose(); }
 assert.equal(calls[0].dataAccess, 'none'); assert.ok(!calls[0].tools.some(tool => /workbench|business_/.test(tool.name)));
 record.messages.push({ id: randomUUID(), role: 'user', text: 'parent run', roleProfile: parent }); record.taskId = task.id; host.saveRecord(record);
 await host.invokeRole(host.prepareInvoke(child.id, { sessionId: session.id, version: child.version, task: 'Direct child', evidenceIds: [], confirmed: true }), () => {});
 assert.equal(calls[1].dataAccess, 'none'); assert.ok(!calls[1].tools.some(tool => /workbench|business_/.test(tool.name)));
});

test('event capacity fails explicitly without claiming an unpersisted text suffix', async t => {
 const { host } = setup(t, async args => { args.onEvent({ type: 'delta', text: 'persisted' }); args.onEvent({ type: 'delta', text: 'x'.repeat(300000) }); return { entries: [], text: 'must not finish', error: null }; });
 const s = await host.create({}), run = host.startRun(s.id, input()); const done = await wait(host, s.id, run.id);
 assert.equal(done.status, 'failed'); assert.equal(done.error.code, 'eventHistoryLimit'); assert.equal(host.get(s.id).messages.at(-1).text, 'persisted'); assert.equal(replayRunText(host.runs.get(s.id, run.id)), 'persisted');
});

test('R2 response disconnect leaves the same root run alive; explicit stop cancels it', async t => {
 const { dir } = setup(t), key = 'offline-key-'.repeat(4); let calls = 0;
 const app = createAgentServer({ directory: dir, internalKey: key, businessClient: null, researchClient: null, workbenchClient: null, runner: async args => { calls++; await new Promise(resolve => args.signal.addEventListener('abort', resolve, { once: true })); return { entries: [], text: 'partial', error: null }; } });
 const s = await app.sessions.create({}), req = Readable.from([Buffer.from(JSON.stringify(input()))]); Object.assign(req, { method: 'POST', url: '/api/agent/sessions/' + s.id + '/runs', headers: { 'content-type': 'application/json', 'x-yfn-agent-key': key }, socket: { remoteAddress: '127.0.0.1' } });
 const res = new EventEmitter(); let payload = ''; Object.assign(res, { destroyed: false, writableEnded: false, headersSent: false, writeHead() { this.headersSent = true; }, end(value) { payload = value; this.writableEnded = true; } });
 await app.server.listeners('request')[0](req, res); const run = JSON.parse(payload); res.emit('close'); assert.equal(app.sessions.run(s.id, run.id).status, 'running'); assert.equal(calls, 1);
 app.sessions.stopRun(s.id, run.id); assert.equal((await wait(app.sessions, s.id, run.id)).status, 'cancelled'); assert.equal(calls, 1);
});
