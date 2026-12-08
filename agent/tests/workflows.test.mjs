import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync, readdirSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createAgentServer } from '../src/server.mjs';
import { WorkflowService } from '../src/workflows.mjs';
import { WorkflowExecutor } from '../src/workflow-executor.mjs';
import { WORKFLOW_RETENTION_MS } from '../src/workflow-store.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { writeJson } from '../src/storage.mjs';
import { runWorkflowModel } from '../src/workflow-model.mjs';
import { RunBudget } from '../src/run-budget.mjs';
import { runPi } from '../src/pi-runtime.mjs';
import { boundWorkflowSkill, workspaceSkillStore, SkillPackageStore } from '../src/skill-packages.mjs';
import { validateToolArguments } from '@earendil-works/pi-ai';

const python = process.env.YFN_WORKFLOW_PYTHON;
const scratch = process.env.PI_SCRATCH_DIR || tmpdir();
const selection = { channelId: 'offline-channel', modelId: 'offline-model', thinkingLevel: 'auto' };
const sections = ['profile', 'positioning', 'market', 'audiences', 'scenarios', 'comparison', 'gaps', 'business', 'decisions', 'actions', 'keywords', 'opportunities', 'contradictions'];
const market = [{ ASIN: 'B000000001', question: 'How long does it run?', answer: 'It runs for thirty minutes. <script>alert(1)</script>' }, { ASIN: 'B000000002', question: 'How long does it run?', answer: 'It runs for thirty minutes.' }];
function settings(directory) {
  writeJson(join(directory, 'models.json'), { revision: 1, channels: [{ id: selection.channelId, name: 'Offline only', enabled: true, apiKey: 'synthetic-not-a-real-key', baseUrl: 'http://invalid.test', protocol: 'openai-completions', models: [{ id: selection.modelId, name: 'Offline', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 256000, maxTokens: 8192 }] }], defaultSelection: selection, runLimits: { timeoutSeconds: 60, maxModelSteps: 32, maxBusinessReads: 60 } });
  return new SettingsStore(directory);
}
function fixture(t, runner = fakeRunner, options = {}) {
  assert.ok(python, 'Set YFN_WORKFLOW_PYTHON to an existing Python 3.10+; tests never download runtimes.');
  const directory = mkdtempSync(join(scratch, 'workflow-test-'));
  const service = new WorkflowService({ directory, settings: settings(directory), runner, python, ...options });
  t.after(async () => { await service.close(); rmSync(directory, { recursive: true, force: true }); });
  return { service, directory };
}
const create = service => service.store.create({ templateId: 'alexa-research', templateVersion: 1, title: '合成调研' });
const upload = (service, task, role, value) => service.store.upload(task.id, { revision: task.revision, role, name: `${role}.json`, content: JSON.stringify(value) }).task;
const request = (task, stepId) => ({ revision: task.revision, requestKey: randomUUID(), stepId, selection, confirmed: true });
async function run(service, task, stepId) {
  const accepted = service.start(task.id, request(task, stepId)); await service.running.get(task.id).promise;
  const done = service.get(task.id); assert.equal(done.runs.at(-1).status, 'completed', JSON.stringify(done.runs.at(-1).error)); return { task: done, accepted };
}
const artifact = (task, role) => task.artifacts.findLast(a => a.role === role);
const jsonArtifact = (service, task, role) => JSON.parse(service.store.read(task.id, artifact(task, role).id, false).content);
function decisions(prepared) {
  return { clusters: prepared.questions.length ? [{ id: 'C1', title_zh: '单次续航', question_zh: '单次充电可运行多久？', rationale: '两个问法均问单次续航。', question_ids: prepared.questions.map(q => q.id), representative_question_id: prepared.questions[0].id }] : [], exclusions: [], collection_questions: prepared.questions.length ? [{ origin: 'top5', source_cluster_id: 'C1', collection_question: prepared.questions[0].original, conditions: '同一使用档位；未知档位需说明。', rewrite_note: '' }] : [], core_review: ['strengths', 'limits', 'fit', 'clarity', 'alternatives'].map(direction => ({ direction, decision: 'notApplicable', reason: '本合成用例仅验证续航来源；未提供其他方向依据。' })) };
}
function analysis(prepared) {
  const rows = prepared.records, usable = rows.filter(r => r.status === 'nonempty'), one = usable[0];
  const refs = one ? [{ source_id: one.id, field: 'answer', quote: one.answer }] : [];
  return { title: '合成 Alexa 调研', data_state: one ? 'ready' : 'insufficient', insufficient_reason: one ? '' : '当前输入没有可用回答，不能形成业务结论。', conclusions: one ? [{ text: '回答中提到三十分钟，仅是回答呈现，不是独立核实性能。', evidence: refs }] : [], sections: sections.map(id => ({ id, columns: ['观察'], rows: [], absence_note: '本合成样本没有该维度证据。' })), record_reviews: rows.map(r => ({ source_id: r.id, status: r.duplicate_of ? 'duplicate' : r.status === 'empty' ? 'empty' : r.status === 'error_like' ? 'unreliable' : 'used', note_zh: '已完整审核本条原文。' })), qa_catalog: rows.length ? [{ id: 'Q1', question_zh: '单次续航多久？', representative_source_id: rows[0].id, answer_summary_zh: one ? '回答提到三十分钟。' : '无可用答案。', content_takeaway_zh: '不得扩大为已核实承诺。', evidence: refs }] : [], qa_assignments: rows.map(r => ({ source_id: r.id, answer_quality: r.status === 'empty' ? 'empty' : r.status === 'error_like' ? 'error' : 'usable', quality_note_zh: '依据原文审核。', topic_reviews: [{ topic_id: 'Q1', answer_state: r.status === 'empty' ? 'empty' : r.status === 'error_like' ? 'error' : 'substantive', note_zh: '按本条原文与主题登记。' }] })), issue_catalog: [{ id: 'runtime', name_zh: '单次续航', definition_zh: '仅单次充电使用时长，不含充电或电池寿命。' }], issue_reviews: rows.map(r => ({ source_id: r.id, complete: true, findings: r.status === 'nonempty' ? [{ issue_id: 'runtime', subject: 'page', stance: 'neutral', evidence: [{ source_id: r.id, field: 'answer', quote: 'It runs for thirty minutes.' }] }] : [] })) };
}
async function fakeRunner(options) {
  assert.equal(options.dataAccess, 'none'); assert.equal(options.businessScope, undefined);
  assert.ok(!options.tools.some(t => /shell|bash|python|workbench|skill_use/.test(t.name)));
  const invoke = async (name, input) => JSON.parse((await options.tools.find(t => t.name === name).execute('synthetic', input)).content[0].text);
  const catalog = JSON.parse(options.text.match(/(?:本次固定文件|任务文件)：([^\n]+)/)[1]);
  const values = [];
  const stage = options.tools.some(t => t.name === 'workflow_write');
  for (const file of catalog) {
    let content = '', more = true;
    while (more) { const value = await invoke(stage ? 'workflow_read' : 'workflow_file_read', { ...(stage ? { path: file.path } : { artifactId: file.artifactId }), offset: content.length, count: 401 }); content += value.content; more = value.more; }
    values.push({ name: file.name, content });
  }
  options.onEvent({ type: 'model', requestNumber: 1, recordedAt: new Date().toISOString(), compaction: false });
  if (!stage) return { text: '已读取指定资料；这里只解释，不会重跑或修改模板。', steps: 1, error: null };
  const prepared = JSON.parse(values.find(f => f.name === 'prepared.json').content);
  const output = prepared.questions ? decisions(prepared) : analysis(prepared), path = prepared.questions ? 'decisions.json' : 'analysis.json';
  await invoke('workflow_write', { path, data: output });
  await invoke('workflow_run', { action: 'finish' });
  return { text: '固定脚本已生成实际成果。', steps: 1, error: null };
}

test('B1-B4: real HTTP + Python select/report, frozen plan, market-only, rerun history and explain-only chat', async t => {
  const { service, directory } = fixture(t);
  const key = 'offline-transport-key-'.repeat(3);
  const app = createAgentServer({ directory, internalKey: key, runner: fakeRunner, workflowPython: python, businessClient: null, researchClient: null, workbenchClient: null });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await app.workflows.close(); app.knowledgeBase.close(); await new Promise(resolve => app.server.close(resolve)); });
  const base = `http://127.0.0.1:${app.server.address().port}/api/agent/workflows`;
  const http = async (path, method = 'GET', value) => { const r = await fetch(base + path, { method, headers: { 'x-yfn-agent-key': key, ...(value ? { 'Content-Type': 'application/json' } : {}) }, ...(value ? { body: JSON.stringify(value) } : {}) }); return { status: r.status, value: await r.json() }; };
  assert.equal((await fetch(base + '/templates')).status, 401);
  const templates = await http('/templates'); assert.equal(templates.value.runtime.available, true);
  let task = (await http('/tasks', 'POST', { templateId: 'alexa-research', templateVersion: 1, title: 'HTTP 合成任务' })).value.task;
  const q = [{ ASIN: 'B000000001', question: 'How long does it run?' }, { ASIN: 'B000000001', question: 'How long does it run?' }, { ASIN: 'B000000002', question: 'What is the runtime?' }];
  task = (await http(`/tasks/${task.id}/files`, 'POST', { revision: task.revision, role: 'questions', name: 'questions.json', content: JSON.stringify(q) })).value.task;
  const req = request(task, 'select'), accepted = await http(`/tasks/${task.id}/runs`, 'POST', req); assert.equal(accepted.status, 202);
  const health = await fetch(base.replace('/workflows', '/health'), { headers: { 'x-yfn-agent-key': key } }); assert.equal((await health.json()).activeRequests, 1);
  assert.equal((await http(`/tasks/${task.id}/runs`, 'POST', req)).value.run.id, accepted.value.run.id);
  assert.equal((await http(`/tasks/${task.id}`, 'PATCH', { revision: task.revision, title: 'not while busy' })).value.title, 'workflowBusy');
  await app.workflows.running.get(task.id).promise; task = (await http(`/tasks/${task.id}`)).value.task;
  assert.equal(task.runs.at(-1).status, 'completed', JSON.stringify(task.runs.at(-1).error));
  const selectionResult = jsonArtifact(app.workflows, task, 'selection');
  assert.equal(selectionResult.summary.duplicate_rows, 1); assert.equal(selectionResult.top5[0].asin_count, 2); assert.equal(selectionResult.top5[0].coverage_percent, 100);
  assert.deepEqual(selectionResult.sources.map(s => s.path), ['questions.json']);
  const plan = jsonArtifact(app.workflows, task, 'question_set'); plan.questions[0].collection_question = 'Under the same setting, how long does it run?'; plan.questions[0].rewrite_note = '统一比较条件。';
  const changedSource = structuredClone(plan); changedSource.questions[0].source_question = 'invented original';
  assert.throws(() => app.workflows.store.questionSet(task.id, { revision: task.revision, content: changedSource, frozen: false }), e => e.code === 'workflowInvalidInput');
  assert.throws(() => app.workflows.store.questionSet(task.id, { revision: task.revision, content: { ...plan, questions: [null] }, frozen: false }), e => e.code === 'workflowInvalidInput');
  const frozen = await http(`/tasks/${task.id}/question-set`, 'PUT', { revision: task.revision, content: plan, frozen: true }); assert.equal(frozen.status, 200); task = frozen.value.task;
  task = (await http(`/tasks/${task.id}/files`, 'POST', { revision: task.revision, role: 'market', name: 'market.json', content: JSON.stringify(market) })).value.task;
  const { task: reported } = await run(app.workflows, task, 'report'); task = reported;
  const report = artifact(task, 'report_md'), full = app.workflows.store.read(task.id, report.id, false).content;
  assert.ok(full.includes('三十分钟')); assert.equal(jsonArtifact(app.workflows, task, 'analysis').sections.length, 13);
  const coverage = jsonArtifact(app.workflows, task, 'coverage'); assert.equal(coverage.comparison.available, false); assert.match(coverage.comparison.reasons.join(''), /已冻结/);
  assert.equal(jsonArtifact(app.workflows, task, 'analysis').question_set.status, 'frozen');
  assert.equal(task.artifacts.filter(a => a.name.endsWith('.tsv')).length, 4);
  const html = app.workflows.store.read(task.id, artifact(task, 'report_html').id, false).content;
  assert.match(html, /<!doctype html>/i); assert.ok(!html.includes('<script>')); assert.match(html, /&lt;script&gt;/); assert.ok(html.includes('三十分钟'));
  const dl = await fetch(`${base}/tasks/${task.id}/files/${report.id}/download`, { headers: { 'x-yfn-agent-key': key } }); assert.equal(dl.status, 200); assert.match(dl.headers.get('content-disposition'), /attachment/); assert.equal(await dl.text(), full);
  const read = await http(`/tasks/${task.id}/files/${report.id}`); assert.equal(read.value.truncated, false); assert.equal(read.value.totalChars, full.length);
  const oldCount = task.runs.length;
  task = upload(app.workflows, task, 'own', [{ ASIN: 'B000000003', question: market[0].question, answer: 'It runs for thirty minutes.' }]); assert.equal(task.steps[2].status, 'stale');
  task = (await run(app.workflows, task, 'report')).task;
  assert.equal(artifact(task, 'report_md').version, 2); assert.equal(app.workflows.store.read(task.id, report.id, false).content, full);
  assert.equal(task.runs.length, oldCount + 1); assert.notEqual(task.runs.at(-1).agentTaskId, task.runs[0].agentTaskId);
  assert.equal(app.workflows.tasks.get(task.runs[0].agentTaskId).skills[0].id, 'alexa-question-top5');
  assert.equal(app.workflows.runs.get(task.sessionId, task.runs.at(-1).agentRunId).effectiveContext.skillRefs[0].id, 'alexa-insight-report');
  const before = structuredClone({ inputs: task.inputRefs, qs: task.questionSetArtifactId, artifacts: task.artifacts });
  const chat = await http(`/tasks/${task.id}/chat`, 'POST', { revision: task.revision, requestKey: randomUUID(), message: '解释此旧报告，先不要重跑。', selection, artifactId: report.id, confirmed: true }); assert.equal(chat.status, 202);
  await app.workflows.running.get(task.id)?.promise; task = app.workflows.get(task.id);
  assert.equal(task.runs.at(-1).status, 'completed', JSON.stringify(task.runs.at(-1).error));
  assert.equal(task.messages.at(-1).role, 'assistant'); assert.deepEqual({ inputs: task.inputRefs, qs: task.questionSetArtifactId, artifacts: task.artifacts }, before);
  const events = (await http(`/tasks/${task.id}/events?after=0`)).value; assert.equal(events.events[0].sequence, 1); assert.ok(events.events.some(e => e.phase === 'prepare')); assert.equal(task.activeRunId, null);
  const conflict = await http(`/tasks/${task.id}/runs`, 'POST', { ...req, instruction: 'changed' }); assert.equal(conflict.status, 409); assert.equal(conflict.value.title, 'workflowConflict');
  const another = create(service); assert.throws(() => service.store.read(another.id, report.id), e => e.code === 'workflowNotFound');
  const archived = await http(`/tasks/${task.id}`, 'PATCH', { revision: task.revision, archived: true }); assert.equal(archived.value.task.status, 'archived');
  assert.equal((await http('/tasks')).value.items.find(x => x.id === task.id).status, 'archived');
  if (process.env.PI_SCRATCH_DIR) writeFileSync(join(scratch, 'workflow-http-receipt.json'), JSON.stringify({ templates: templates.value, task, events, preview: read.value }, null, 2));
  app.workflows.store.clock = () => Date.now() + WORKFLOW_RETENTION_MS;
  for (const suffix of ['', '/download']) {
    const expired = await http(`/tasks/${task.id}/files/${report.id}${suffix}`);
    assert.equal(expired.status, 410); assert.equal(expired.value.title, 'workflowArtifactExpired');
  }
  assert.equal(existsSync(join(directory, 'workflows', task.id, 'files', report.id)), false);
});

test('B3: empty JSON and unanswered questions yield full data-status reports, not invented conclusions', async t => {
  const { service } = fixture(t);
  for (const value of [[], [{ ASIN: 'B000000001', question: 'How long does it run?', answer: '' }]]) {
    let task = upload(service, create(service), 'market', value); task = (await run(service, task, 'report')).task;
    const a = jsonArtifact(service, task, 'analysis'); assert.equal(a.data_state, 'insufficient'); assert.deepEqual(a.conclusions, []); assert.ok(a.sections.every(s => s.rows.length === 0));
    assert.equal(task.steps[0].status, 'skipped'); assert.ok(artifact(task, 'report_html'));
  }
});

test('B4: failed exact quote validation retains invalid analysis and no formal report', async t => {
  const bad = async opts => {
    const write = opts.tools.find(x => x.name === 'workflow_write'), original = write.execute;
    write.execute = (id, input) => { const data = structuredClone(input.data); data.conclusions = [{ text: '不应被接受的结论', evidence: [{ source_id:'M01',field:'answer',quote:'not present in source' }] }]; return original(id,{...input,data}); };
    return fakeRunner(opts);
  };
  const { service } = fixture(t, bad); let task = upload(service, create(service), 'market', market);
  service.start(task.id, request(task, 'report')); await service.running.get(task.id).promise; task = service.get(task.id);
  assert.equal(task.runs.at(-1).status, 'failed'); assert.equal(task.runs.at(-1).error.code, 'workflowOutputInvalid');
  assert.equal(artifact(task, 'analysis_draft').status, 'invalid'); assert.equal(artifact(task, 'report_md'), undefined);
});

test('B5-B6: cancellation stops model; persisted accepted runs recover interrupted without replay', async t => {
  let started; const ready = new Promise(r => { started = r; }); let calls = 0;
  const waiting = async opts => { calls++; started(); await new Promise(resolve => opts.signal.addEventListener('abort', resolve, { once: true })); return { error: { code: 'cancelled', message: 'cancelled' } }; };
  const { service, directory } = fixture(t, waiting); let task = upload(service, create(service), 'market', market);
  const accepted = service.start(task.id, request(task, 'report')); await ready;
  service.cancel(task.id, accepted.run.id, { confirmed: true }); await service.running.get(task.id).promise;
  task = service.get(task.id); assert.equal(task.runs.at(-1).status, 'cancelled'); assert.equal(task.activeRunId, null);
  const saved = service.store.get(task.id), r = saved.runs.at(-1); r.status = 'accepted'; r.endedAt = null; saved.activeRunId = r.id;
  r.agentRunId = null; r.agentTaskId = null; service.store.save(saved);
  saved.messages.push({ id: randomUUID(), role: 'assistant', content: '重启前的公开片段', createdAt: new Date().toISOString(), runId: r.id, artifactId: null, status: 'streaming' }); service.store.save(saved);
  const recovered = new WorkflowService({ directory, settings: settings(directory), runner: waiting, python });
  t.after(() => recovered.close());
  assert.equal(recovered.get(task.id).messages.at(-1).status, 'interrupted');
  assert.equal(recovered.get(task.id).runs.at(-1).status, 'interrupted'); assert.equal(recovered.get(task.id).activeRunId, null); assert.equal(calls, 1);
});

test('B5: real Python timeout/cancel, registered entry and path boundaries', async t => {
  const { service, directory } = fixture(t); const executor = service.executor; assert.equal(executor.runtime().available, true);
  await assert.rejects(executor.execute('arbitrary-shell', {}, null), e => e.code === 'workflowInvalidInput');
  await assert.rejects(executor.execute('select-prepare', { '../escape.json': '[]' }, null), e => e.code === 'workflowInvalidInput');
  const timed = new WorkflowExecutor({ directory, python, timeoutMs: 1 }); timed.runtime();
  await assert.rejects(timed.execute('select-prepare', { 'questions.json': '[]' }, null), e => e.code === 'workflowExecutionFailed');
  const controller = new AbortController(); const pending = executor.execute('select-prepare', { 'questions.json': '[]' }, controller.signal); setTimeout(() => controller.abort(), 1);
  await assert.rejects(pending, e => e.code === 'workflowCancelled');
  const job = join(directory, 'restriction-check'); mkdirSync(join(job, 'in'), { recursive: true }); mkdirSync(join(job, 'out')); writeFileSync(join(job, 'in', 'input.txt'), 'allowed'); writeFileSync(join(directory, 'outside.txt'), 'not allowed');
  const result = spawnSync(python, ['-I', '-B', fileURLToPath(new URL('./workflow-restrictions.py', import.meta.url)), job], { encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /6 boundaries passed/);
});

test('B2-B5: malformed uploads, cross-task binding, immutable source and exact preview truncation', t => {
  const { service } = fixture(t); let task = create(service), other = create(service);
  const write = input => service.store.upload(task.id, { revision: task.revision, role: 'questions', name: 'questions.json', ...input });
  assert.throws(() => write({ content: '{bad' }), e => e.code === 'workflowInvalidInput');
  assert.throws(() => write({ name: '../x.json', content: '[]' }), e => e.code === 'workflowInvalidInput');
  assert.throws(() => write({ content: ' '.repeat(8 * 1024 * 1024 + 1) }), e => e.status === 413);
  other = upload(service, other, 'questions', []);
  assert.throws(() => service.store.bind(task.id, { revision: task.revision, bindings: { questions: other.inputRefs.questions } }), e => e.code === 'workflowNotFound');
  task = write({ content: JSON.stringify([{ text: '中'.repeat(210000) }]) }).task;
  const preview = service.store.read(task.id, task.inputRefs.questions); assert.equal(preview.content.length, 200000); assert.equal(preview.truncated, true);
  assert.equal(service.store.read(task.id, task.inputRefs.questions, false).content.length, preview.totalChars);
});

test('B4-B5: mandatory full read and current-run file access; unfinished analysis stays invalid', async t => {
  const partial = async options => {
    const tool = name => options.tools.find(t => t.name === name);
    const unpack = value => JSON.parse(value.content[0].text);
    assert.equal(unpack(await tool('workflow_write').execute('fixture', { path:'analysis.json',data:{title:'未读不能提交'} })).error.code,'workflowFileConflict');
    assert.equal(unpack(await tool('workflow_read').execute('fixture', { path:'../foreign',offset:0,count:10 })).error.code,'workflowFileDenied');
    options.workflow.supplyInputs();
    assert.equal(unpack(await tool('workflow_write').execute('fixture', { path:'analysis.json',data:{title:'只提交标题，未完成分析'} })).written,true);
    return { text: '部分结果，不能当报告。', error: null };
  };
  const { service } = fixture(t, partial); let task = upload(service, create(service), 'market', market);
  service.start(task.id, request(task, 'report')); await service.running.get(task.id).promise; task = service.get(task.id);
  assert.equal(task.runs.at(-1).error.code, 'workflowOutputInvalid'); assert.equal(artifact(task, 'analysis_draft').status, 'invalid');
  assert.equal(jsonArtifact(service, task, 'analysis_draft').title, '只提交标题，未完成分析'); assert.equal(artifact(task, 'report_md'), undefined);
});

const gate = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
async function waitUntil(predicate) {
  for (let i = 0; i < 150; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('Focused workflow condition did not become observable.');
}

test('B8: persisted public streaming before completion, stage directives, tool boundaries and full timeline', async t => {
  const first = gate(), proceed = gate(), second = gate(), finish = gate(); let calls = 0;
  const streaming = async opts => {
    calls++;
    opts.onEvent({ type: 'model', requestNumber: 1 });
    opts.onEvent({ type: 'thinking', text: 'PRIVATE_THINKING_MUST_NOT_PERSIST' });
    opts.onEvent({ type: 'delta', text: '先读取完整资料。' }); first.resolve(); await proceed.promise;
    opts.onEvent({ type: 'tool', name: 'workflow_read', phase: 'start', status: 'running' });
    const result = await fakeRunner({ ...opts, onEvent: e => opts.onEvent({ ...e, requestNumber: 2 }) });
    opts.onEvent({ type: 'delta', text: '错误片段' });
    opts.onEvent({ type: 'retry', rollbackTextChars: 4 });
    opts.onEvent({ type: 'delta', text: result.text.slice(0, 6) });
    opts.onEvent({ type: 'delta', text: result.text.slice(6) }); second.resolve(); await finish.promise;
    return result;
  };
  const { service, directory } = fixture(t, streaming);
  let task = upload(service, create(service), 'questions', [{ ASIN: 'B000000001', question: 'How long does it run?' }]);
  assert.equal(calls, 0); assert.equal(service.store.events(task.id).events[0].kind, 'input');
  const req = { ...request(task, 'select'), instruction: '请保留原题来源。' }, accepted = service.start(task.id, req);
  const pending = service.running.get(task.id).promise; await first.promise;
  const disk = () => JSON.parse(readFileSync(join(directory, 'workflows', task.id, 'task.json'), 'utf8'));
  await waitUntil(() => disk().messages.at(-1)?.content === '先读取完整资料。');
  assert.equal(disk().messages.at(-1).status, 'streaming'); assert.equal(disk().runs.at(-1).status, 'running');
  assert.match(disk().messages[0].content, /alexa-question-top5/); assert.match(disk().messages[0].content, /请保留原题来源/);
  assert.equal(service.start(task.id, req).run.id, accepted.run.id); assert.equal(calls, 1);
  proceed.resolve(); await second.promise;
  await waitUntil(() => disk().messages.at(-1)?.content === '固定脚本已生成实际成果。');
  const live = disk(); assert.equal(live.messages.filter(m => m.role === 'assistant').length, 2);
  assert.equal(live.messages.filter(m => m.role === 'assistant')[0].status, 'completed');
  assert.equal(live.messages.at(-1).status, 'streaming'); assert.ok(!JSON.stringify(live).includes('PRIVATE_THINKING'));
  finish.resolve(); await pending; task = service.get(task.id);
  assert.equal(task.runs.at(-1).status, 'completed'); assert.equal(task.messages.at(-1).status, 'completed');
  assert.equal(task.messages.filter(m => m.role === 'assistant').length, 2);
  const events = service.store.get(task.id).events;
  assert.deepEqual(events.map(e => e.sequence), events.map((_, i) => i + 1));
  assert.ok(events.some(e => e.phase === 'tool')); assert.ok(events.some(e => e.phase === 'validate'));
  assert.ok(events.filter(e => e.kind === 'output').every(e => e.artifactIds.length > 0));
  for (const m of task.messages) assert.ok(events.some(e => e.messageId === m.id));
  assert.equal(readdirSync(join(directory, 'workflow-jobs')).length, 0);
});

test('B8: chat partial text survives failure and cancellation without becoming a completed answer', async t => {
  for (const mode of ['failed', 'cancelled']) {
    const ready = gate(), stop = gate();
    const runner = async opts => {
      opts.onEvent({ type: 'model', requestNumber: 1 }); opts.onEvent({ type: 'delta', text: '尚未完成的公开回复' }); ready.resolve();
      if (mode === 'cancelled') await new Promise(resolve => opts.signal.addEventListener('abort', resolve, { once: true }));
      else await stop.promise;
      return { error: { code: 'providerFailed', message: '合成中断' }, text: '尚未完成的公开回复' };
    };
    const { service } = fixture(t, runner); const task = create(service);
    const accepted = service.start(task.id, { ...request(task, 'chat'), message: '解释一下。' }, true), pending = service.running.get(task.id).promise;
    await ready.promise;
    if (mode === 'cancelled') service.cancel(task.id, accepted.run.id, { confirmed: true }); else stop.resolve();
    await pending;
    const done = service.get(task.id); assert.equal(done.runs.at(-1).status, mode);
    assert.equal(done.messages.at(-1).content, '尚未完成的公开回复'); assert.equal(done.messages.at(-1).status, mode);
    assert.equal(done.artifacts.length, 0);
  }
});

test('B9: per-file exact72h deletion includes archived/invalid/generated files, blocks old refs and releases quota', async t => {
  const start = Date.now(); let time = start;
  const { service, directory } = fixture(t, fakeRunner, { clock: () => time });
  let task = upload(service, create(service), 'questions', []), saved = service.store.get(task.id);
  for (const role of ['decisions', 'prepared_questions', 'question_set', 'top5_original', 'top5_zh', 'report_md', 'report_html']) {
    service.store.add(saved, { role, name: `${role}.json`, content: '{"synthetic":"attachment-body"}', status: role === 'decisions' ? 'invalid' : 'ready' });
  }
  saved.questionSetArtifactId = saved.artifacts.find(a => a.role === 'question_set').id;
  saved.messages.push({ id: randomUUID(), role: 'user', content: '保留文字对话', runId: null, artifactId: null, createdAt: new Date(time).toISOString() });
  // A prior deployment had no expiry metadata. Its original createdAt, not upgrade time, controls expiry.
  delete saved.artifacts[0].expiresAt; delete saved.artifacts[0].expiredAt;
  service.store.save(saved); task = service.get(task.id);
  const oldIds = task.artifacts.map(a => a.id), inputId = task.inputRefs.questions;
  time += 3600000; saved = service.store.get(task.id);
  const recent = service.store.add(saved, { role: 'coverage', name: 'coverage.json', content: '{}' }); service.store.save(saved);
  task = service.store.patch(task.id, { revision: task.revision, archived: true });
  time = start + WORKFLOW_RETENTION_MS - 1;
  assert.equal(service.store.read(task.id, inputId).content, '[]'); assert.equal(service.get(task.id).artifacts[0].expiresAt, new Date(start + WORKFLOW_RETENTION_MS).toISOString());
  time++; service.cleanup(); task = service.get(task.id);
  assert.equal(task.status, 'archived'); assert.equal(task.inputRefs.questions, inputId); assert.equal(task.messages[0].content, '保留文字对话');
  assert.ok(task.artifacts.filter(a => oldIds.includes(a.id)).every(a => a.status === 'expired' && a.expiredAt === new Date(time).toISOString()));
  for (const id of oldIds) assert.equal(existsSync(join(directory, 'workflows', task.id, 'files', id)), false);
  assert.equal(service.store.read(task.id, recent.id).content, '{}'); assert.equal(service.store.usedBytes(task), 2);
  assert.throws(() => service.store.read(task.id, inputId), e => e.status === 410 && e.code === 'workflowArtifactExpired');
  task = service.store.patch(task.id, { revision: task.revision, archived: false });
  assert.throws(() => service.start(task.id, request(task, 'select')), e => e.code === 'workflowArtifactExpired');
  assert.throws(() => service.store.bind(task.id, { revision: task.revision, bindings: { questions: inputId } }), e => e.code === 'workflowArtifactExpired');
  assert.throws(() => service.store.questionSet(task.id, { revision: task.revision, content: { questions: [] }, frozen: false }), e => e.code === 'workflowArtifactExpired');
  assert.throws(() => service.start(task.id, { ...request(task, 'chat'), artifactId: inputId, message: '读旧附件。' }, true), e => e.code === 'workflowArtifactExpired');
  task = upload(service, task, 'questions', []); assert.equal(task.artifacts.at(-1).version, 2); assert.equal(task.artifacts.at(-1).status, 'ready');
  assert.equal(task.runs.length, 0);
});

test('B9: startup and periodic cleanup remove real orphan/temp files but preserve other module files', async t => {
  let time = Date.now(); const { service, directory } = fixture(t, fakeRunner, { clock: () => time });
  const task = upload(service, create(service), 'market', []); await service.close();
  const orphan = join(directory, 'workflows', task.id, 'files', randomUUID()); writeFileSync(orphan, 'unregistered upload');
  utimesSync(orphan, new Date(time - WORKFLOW_RETENTION_MS), new Date(time - WORKFLOW_RETENTION_MS));
  const job = join(directory, 'workflow-jobs', randomUUID()); mkdirSync(join(job, 'in'), { recursive: true }); writeFileSync(join(job, 'in', 'market.json'), 'copied attachment');
  const other = join(directory, 'other-module'); mkdirSync(other); writeFileSync(join(other, 'attachment.json'), 'untouched');
  time += WORKFLOW_RETENTION_MS;
  const resumed = new WorkflowService({ directory, settings: settings(directory), runner: fakeRunner, python, clock: () => time, cleanupIntervalMs: 15 });
  t.after(() => resumed.close());
  assert.equal(existsSync(job), false); assert.equal(existsSync(orphan), false);
  assert.equal(existsSync(join(directory, 'workflows', task.id, 'files', task.inputRefs.market)), false);
  assert.equal(readFileSync(join(other, 'attachment.json'), 'utf8'), 'untouched');
  const next = upload(resumed, create(resumed), 'questions', []), path = join(directory, 'workflows', next.id, 'files', next.inputRefs.questions);
  time += WORKFLOW_RETENTION_MS;
  await waitUntil(() => !existsSync(path)); // No get/read/cleanup call: this proves the scheduled callback deletes bytes.
  assert.equal(resumed.get(next.id).artifacts[0].status, 'expired');
  assert.equal(readFileSync(join(other, 'attachment.json'), 'utf8'), 'untouched');
});

test('B9: input expiry aborts the real running script and removes its live temporary copies', async t => {
  let time = Date.now(), calls = 0;
  const { service, directory } = fixture(t, async () => { calls++; return { text: 'must not run' }; }, { clock: () => time });
  service.templates(); const task = upload(service, create(service), 'questions', []);
  service.start(task.id, request(task, 'select')); const pending = service.running.get(task.id).promise;
  await new Promise(resolve => setImmediate(resolve));
  const copies = [...service.executor.active]; assert.equal(copies.length, 1); assert.equal(existsSync(join(copies[0], 'in', 'questions.json')), true);
  time += WORKFLOW_RETENTION_MS; service.cleanup(); await pending;
  const done = service.get(task.id); assert.equal(done.runs.at(-1).error.code, 'workflowArtifactExpired'); assert.equal(done.runs.at(-1).status, 'failed');
  assert.equal(calls, 0); assert.equal(existsSync(copies[0]), false); assert.equal(readdirSync(join(directory, 'workflow-jobs')).length, 0);
  assert.equal(done.artifacts[0].status, 'expired');
});

test('B9: cleanup during public streaming cannot resurrect expired metadata or an in-memory draft', async t => {
  let time = Date.now(); const ready = gate();
  const waiting = async opts => {
    opts.workflow.supplyInputs();
    await opts.tools.find(x => x.name === 'workflow_write').execute('write', { path:'analysis.json',data:{title:'in-memory draft'} });
    opts.onEvent({ type: 'delta', text: '仍在分析' }); ready.resolve();
    await new Promise(resolve => opts.signal.addEventListener('abort', resolve, { once: true })); return { error: { code: 'cancelled', message: 'cancelled' } };
  };
  const { service } = fixture(t, waiting, { clock: () => time }); const task = upload(service, create(service), 'market', []);
  service.start(task.id, request(task, 'report')); const pending = service.running.get(task.id).promise; await ready.promise;
  time += WORKFLOW_RETENTION_MS; service.cleanup(); await pending;
  const done = service.get(task.id); assert.equal(done.runs.at(-1).error.code, 'workflowArtifactExpired');
  assert.ok(done.artifacts.every(a => a.status === 'expired')); assert.ok(!done.artifacts.some(a => a.role === 'analysis_draft'));
  assert.equal(done.messages.at(-1).content, '仍在分析'); assert.equal(done.messages.at(-1).status, 'failed');
});

test('B9: explicit question-set unbinding unlocks report after expiry without model calls or history loss', async t => {
  let time = Date.now(), calls = 0;
  const { service } = fixture(t, async opts => { calls++; return fakeRunner(opts); }, { clock: () => time });
  let task = upload(service, create(service), 'market', []);
  task = (await run(service, task, 'report')).task;
  const firstRunId = task.runs.at(-1).id;
  task = service.store.questionSet(task.id, { revision: task.revision, content: { questions: [] }, frozen: false }).task;
  const questionSetId = task.questionSetArtifactId;
  task = service.store.patch(task.id, { revision: task.revision, archived: true });
  assert.throws(() => service.store.patch(task.id, { revision: task.revision, questionSetArtifactId: null }), e => e.code === 'workflowConflict');
  task = service.store.patch(task.id, { revision: task.revision, archived: false });
  time += WORKFLOW_RETENTION_MS;
  task = upload(service, task, 'market', []);
  assert.equal(task.artifacts.find(a => a.id === questionSetId).status, 'expired');
  assert.throws(() => service.start(task.id, request(task, 'report')), e => e.code === 'workflowArtifactExpired');
  assert.throws(() => service.store.patch(task.id, { revision: task.revision - 1, questionSetArtifactId: null }), e => e.code === 'workflowConflict');
  assert.throws(() => service.store.patch(task.id, { revision: task.revision, questionSetArtifactId: task.inputRefs.market }), e => e.code === 'workflowInvalidInput');
  assert.equal(service.get(task.id).questionSetArtifactId, questionSetId);
  const busy = service.store.get(task.id); busy.activeRunId = firstRunId; service.store.save(busy);
  assert.throws(() => service.store.patch(task.id, { revision: task.revision, questionSetArtifactId: null }), e => e.code === 'workflowBusy');
  busy.activeRunId = null; service.store.save(busy);
  const before = structuredClone({ artifacts: task.artifacts, runs: task.runs, inputs: task.inputRefs, messages: task.messages });
  const callsBefore = calls, revision = task.revision;
  task = service.store.patch(task.id, { revision, questionSetArtifactId: null });
  assert.equal(task.questionSetArtifactId, null); assert.equal(task.revision, revision + 1); assert.equal(task.steps[2].status, 'stale');
  assert.deepEqual({ artifacts: task.artifacts, runs: task.runs, inputs: task.inputRefs, messages: task.messages }, before);
  assert.equal(calls, callsBefore, 'unbinding must never invoke a model');
  assert.equal(task.runs.at(-1).id, firstRunId);
  const event = service.store.get(task.id).events.at(-1);
  assert.equal(event.kind, 'input'); assert.equal(event.runId, null); assert.deepEqual(event.artifactIds, [questionSetId]);
  task = (await run(service, task, 'report')).task;
  assert.equal(calls, callsBefore + 1); assert.equal(task.runs.at(-1).inputArtifactIds.includes(questionSetId), false);
  assert.equal(task.artifacts.find(a => a.id === questionSetId).status, 'expired');
  assert.equal(jsonArtifact(service, task, 'coverage').comparison.available, false);
});

test('B11: workspace list/open/edit/publish/enable binds both actual methods; revisions are pinned before prepare', async t => {
  const dir = mkdtempSync(join(scratch, 'workflow-editor-http-')), key = 'editor-fixture-key-'.repeat(3); settings(dir);
  const prompts = []; const app = createAgentServer({ directory: dir, internalKey: key, workflowPython: python, runner: opts => { prompts.push(opts.text); assert.ok(!opts.tools.some(t=>t.name==='workflow_review_submit')); return fakeRunner(opts); }, businessClient:null, researchClient:null, workbenchClient:null });
  let hold = null; const exec = app.workflows.executor.execute.bind(app.workflows.executor);
  app.workflows.executor.execute = async (...args) => { if (args[0].endsWith('prepare') && hold) await hold.promise; return exec(...args); };
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { hold?.resolve(); await app.workflows.close(); app.knowledgeBase.close(); await new Promise(resolve=>app.server.close(resolve)); rmSync(dir,{recursive:true,force:true}); });
  const base = `http://127.0.0.1:${app.server.address().port}/api/agent`;
  const route = async (p, method='GET', args) => { const r = await fetch(base+p, { method, headers: { 'x-yfn-agent-key':key, ...(args?{'Content-Type':'application/json'}:{}) }, ...(args?{body: JSON.stringify(args)}:{}) }); return {status:r.status,body:await r.json()}; };
  const list = await route('/assets/skills'); assert.equal(list.status,200); assert.deepEqual(list.body.items.map(x=>x.id).sort(), ['alexa-insight-report','alexa-question-top5']);
  assert.ok(list.body.items.every(x=>x.schemaVersion===2 && !x.publishedVersion && !x.enabled && x.validation.valid));
  assert.equal((await fetch(base+'/assets/skills')).status,401);
  let task = create(app.workflows); const dst = '/assets/skills/';
  for (const [step,id] of [['select','alexa-question-top5'],['report','alexa-insight-report']]) {
    const read = await route(dst+id), d=read.body; assert.equal(read.status,200); assert.ok(d.files['SKILL.md'] && d.files['references/structured-output.md']);
    if (step === 'select') assert.equal(existsSync(join(dir,'skill-library')),false,'opening shipped skills must not write a registry');
    const marker = `WORKSPACE-SAVED-${step}`;
    const body = {version:d.version,title:d.title,files:{...d.files,'sops/new-note.md':marker, 'scripts/ignored.py':'NEVER_EXECUTE_OR_INJECT_THIS_SCRIPT'},source:d.source,schemaVersion:2,directories:d.directories};
    const saved = await route(dst+id,'PUT',body); assert.equal(saved.status,200); assert.equal(saved.body.version,d.version+1);
    assert.equal((await route(dst+id,'PUT',body)).status,409); assert.ok(!boundWorkflowSkill(step,app.sessions.packages).text.includes(marker));
    const pub = (await route(dst+id+'/publish','POST',{version:saved.body.version})).body; assert.equal(pub.publishedVersion,1);assert.equal(pub.enabled,false);
    task=upload(app.workflows,app.workflows.get(task.id),step==='select'?'questions':'market',step==='select'?[{ASIN:'B000000001',question:'How long does it run?'}]:market);
    const n=task.runs.length;
    assert.throws(()=>app.workflows.start(task.id,request(task,step)),e=>e.code==='workflowInvalidInput' && /未启用/.test(e.message));assert.equal(app.workflows.get(task.id).runs.length,n);
    const enabled = (await route(dst+id+'/configure','POST',{version:pub.version,enabled:true,auto:false})).body;assert.equal(enabled.enabled,true);
    hold=gate(); const req=request(task,step), first=await route(`/workflows/tasks/${task.id}/runs`,'POST',req); assert.equal(first.status,202);
    const pending=app.workflows.running.get(task.id).promise, pin=first.body.run.skillRef;
    const changed=await route(dst+id,'PUT',{...body,version:enabled.version,files:{...body.files,'sops/new-note.md':marker+'-NEXT'}});assert.equal(changed.status,200);
    assert.equal((await route(dst+id+'/publish','POST',{version:changed.body.version})).body.publishedVersion,2);
    hold.resolve();hold=null; await pending; task=app.workflows.get(task.id);
    assert.equal(task.runs.at(-1).status,'completed',JSON.stringify(task.runs.at(-1).error));assert.ok(prompts.at(-1).includes(marker)); assert.ok(!prompts.at(-1).includes(marker+'-NEXT') && !prompts.at(-1).includes('NEVER_EXECUTE_OR_INJECT_THIS_SCRIPT'));
    assert.equal(pin.version,1);assert.equal(pin.id,id);assert.equal(pin.source,'skill-library');assert.equal(pin.hash.length,64);
    assert.equal((await route(`/workflows/tasks/${task.id}/runs`,'POST',req)).body.run.id,first.body.run.id);
    task=(await run(app.workflows,task,step)).task;assert.equal(task.runs.at(-1).skillRef.version,2);assert.ok(prompts.at(-1).includes(marker+'-NEXT'));
    assert.equal((await route(dst+id+'/export?version=1')).body.files['sops/new-note.md'],marker);
    assert.deepEqual(task.runs.find(r=>r.id===first.body.run.id).skillRef,pin);
  }
  assert.equal(prompts.length,4);assert.ok(prompts.every(p=>!p.includes('NEVER_EXECUTE_OR_INJECT_THIS_SCRIPT')));assert.equal(app.sessions.packages.catalog(true).length,0,'publishing workflow methods must not auto-select them for ordinary chat');
  if(process.env.PI_SCRATCH_DIR) writeFileSync(join(scratch,'workflow-workspace-skills-parser.json'),JSON.stringify({list:list.body,detail:(await route(dst+'alexa-insight-report')).body}));
});

test('B11: unedited default can be explicitly published; an existing same-ID package and its drafts never get overwritten', t => {
  const dir=mkdtempSync(join(scratch,'workflow-existing-pkg-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const plain=new SkillPackageStore(dir), catalog=workspaceSkillStore(dir), id='alexa-question-top5', packaged=catalog.draft(id);
  const other=plain.save({id,title:'用户原来的版本',schemaVersion:2,files:{...packaged.files,'sops/custom.md':'PREEXISTING'}}); const user=plain.publish(id,{version:other.version});plain.configure(id,{version:user.version,enabled:true,auto:false});
  const store=workspaceSkillStore(dir);assert.equal(store.list().items.filter(x=>x.id===id).length,1);assert.equal(store.draft(id).title,'用户原来的版本');assert.match(boundWorkflowSkill('select',store).text,/PREEXISTING/);
  const r=store.draft('alexa-insight-report');const p=store.publish(r.id,{version:r.version});assert.equal(p.version,r.version+1);assert.equal(p.enabled,false);assert.deepEqual(store.export(r.id,1).files,r.files);assert.deepEqual(workspaceSkillStore(dir).draft(r.id).files,r.files);
  const enabled=store.configure(r.id,{version:p.version,enabled:true,auto:false}); const d=store.save({version:enabled.version,title:r.title,files:{...r.files,'skill.json':JSON.stringify({access:'business'})}},r.id);store.publish(r.id,{version:d.version});
  assert.throws(()=>boundWorkflowSkill('report',store),e=>e.code==='workflowInvalidInput');
});

test('B13: authenticated manual deletion removes bytes, unbinds inputs and plans, keeps unrelated history, rejects busy/conflicts', async t => {
  const {service,directory}=fixture(t);const key='delete-offline-transport-'.repeat(3);const app=createAgentServer({directory,internalKey:key,runner:fakeRunner,workflowPython:python,businessClient:null,researchClient:null,workbenchClient:null});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(async()=>{await app.workflows.close();app.knowledgeBase.close();await new Promise(r=>app.server.close(r));});
  let task=upload(service,create(service),'market',market);task=(await run(service,task,'report')).task;task=service.store.questionSet(task.id,{revision:task.revision,content:{questions:[]},frozen:false}).task;
  const originalRuns=structuredClone(task.runs),report=artifact(task,'report_md'),input=task.inputRefs.market,qs=task.questionSetArtifactId,other=upload(service,create(service),'questions',[]);
  const base=`http://127.0.0.1:${app.server.address().port}/api/agent/workflows/tasks/${task.id}/files/`;
  const request=async(id,body,auth=true)=>{const r=await fetch(base+id,{method:'DELETE',headers:{'content-type':'application/json',...(auth?{'x-yfn-agent-key':key}:{})},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
  assert.equal((await request(input,{revision:task.revision,confirmed:true},false)).status,401);
  assert.equal((await request(input,{revision:task.revision})).status,400);assert.equal((await request(input,{revision:task.revision-1,confirmed:true})).status,409);
  assert.equal((await request(other.inputRefs.questions,{revision:task.revision,confirmed:true})).status,404);
  const busy=service.store.get(task.id);busy.activeRunId=task.runs[0].id;service.store.save(busy);assert.equal((await request(input,{revision:task.revision,confirmed:true})).status,409);busy.activeRunId=null;service.store.save(busy);
  for(const id of [input,qs,report.id]) {
    const r=await request(id,{revision:task.revision,confirmed:true});assert.equal(r.status,200);task=r.body.task;
    const meta=task.artifacts.find(a=>a.id===id);assert.equal(meta.status,'expired');assert.ok(meta.deletedAt);assert.equal(existsSync(join(directory,'workflows',task.id,'files',id)),false);
    const dl=await fetch(base+id+'/download',{headers:{'x-yfn-agent-key':key}});assert.equal(dl.status,410);assert.match((await dl.json()).detail,/手动删除/);
    const repeat=await request(id,{revision:task.revision,confirmed:true});assert.equal(repeat.status,200);assert.equal(repeat.body.task.revision,task.revision);
  }
  assert.equal(task.inputRefs.market,null);assert.equal(task.questionSetArtifactId,null);assert.deepEqual(task.runs,originalRuns);assert.equal(artifact(task,'report_html').status,'ready');assert.equal(service.store.read(other.id,other.inputRefs.questions,false).content,'[]');
  assert.equal(service.store.get(task.id).events.filter(e=>e.message.startsWith('已手动删除附件')).length,3);
});

test('B14: length failure persists safe model receipt without prose, draft, retry or fabricated report', async t => {
  const marker = 'PRIVATE_MODEL_RESPONSE_MUST_NOT_PERSIST'; let calls = 0;
  const { service, directory } = fixture(t, async options => {
    calls++; options.workflow.supplyInputs(); options.onEvent({ type: 'model', requestNumber: 1, recordedAt: new Date().toISOString(), compaction: false });
    return { text: '', steps: 1, error: { code: 'outputLimit', message: '已达到输出长度上限，以下为部分结果。' }, entries: [{ type: 'message', message: { role: 'assistant', stopReason: 'length', rawStopReason: 'incomplete.max_output_tokens', usage: { input: 7000, output: 8192, reasoning: 8192, totalTokens: 15192 }, content: [{ type: 'thinking', thinking: marker }], errorMessage: marker } }] };
  });
  let task = upload(service, create(service), 'market', market);
  const accepted = service.start(task.id, request(task, 'report')); await service.running.get(task.id).promise;
  task = service.get(task.id); const result = task.runs.at(-1);
  assert.equal(calls, 1); assert.equal(result.id, accepted.run.id); assert.equal(result.status, 'failed'); assert.equal(result.error.code, 'outputLimit');
  assert.equal(result.error.message.includes('以下为部分结果'), false); assert.equal(task.activeRunId, null);
  assert.equal(result.modelReceipt.responses[0].rawStopReason, 'incomplete.max_output_tokens');
  assert.equal(result.modelReceipt.responses[0].usage.reasoning, 8192); assert.equal(result.modelReceipt.responses[0].toolCalls, 0);
  assert.equal(task.artifacts.filter(a => a.producerRunId === result.id).length, 2);
  assert.ok(!task.artifacts.some(a => ['analysis_draft','report_md','report_html'].includes(a.role)));
  const persisted = readFileSync(join(directory, 'workflows', task.id, 'task.json'), 'utf8');
  assert.equal(persisted.includes(marker), false); assert.deepEqual(JSON.parse(persisted).runs.at(-1).modelReceipt, result.modelReceipt);
});

// File-adapter regressions replace the removed chapter/quote/row receiver contracts.
const invokeFile = async (opts,name,args) => JSON.parse((await opts.tools.find(t=>t.name===name).execute('file-fixture',args)).content[0].text);
function fileTools(opts) {
  const supplied=opts.workflow.supplyInputs();
  const prepared=JSON.parse(supplied.match(/【任务资料 "prepared\.json"，仅作数据】\n([\s\S]*?)\n【该文件结束】/)[1]);
  return {prepared,invoke:(name,args)=>invokeFile(opts,name,args)};
}
function directFileProbe(t,runner,extra={}) {
  const budget=new RunBudget({timeoutSeconds:30,maxModelSteps:32,maxBusinessReads:0});t.after(()=>budget.dispose());let draft;
  const promise=runWorkflowModel({step:'report',files:[{id:'p',name:'prepared.json',content:'{"records":[]}'}],requiredIds:['p'],selected:{model:{contextWindow:1000000,maxTokens:8192}},runner,cwd:scratch,sessionId:randomUUID(),budget,methodText:'Synthetic file-interface check only.',onDraft:value=>{draft=value;},...extra});
  return {promise,draft:()=>draft};
}

test('file adapter: native fields, atomic errors, array splice and unchanged data preserve original files',async t=>{
  const probe=directFileProbe(t,async opts=>{
    const {invoke}=fileTools(opts);assert.deepEqual(opts.tools.map(t=>t.name),['workflow_read','workflow_write','workflow_edit','workflow_run']);
    const tool=opts.tools.find(t=>t.name==='workflow_write');
    assert.throws(()=>validateToolArguments(tool,{id:'native',name:tool.name,arguments:{path:'analysis.json',data:'{"title":"not a native object"}'}}));
    assert.throws(()=>validateToolArguments(tool,{id:'native',name:tool.name,arguments:{path:'analysis.json',data:{conclusions:[{}]}}}));
    for(const path of ['../analysis.json','C:\\private\\models.json','prepared.json','decisions.json'])assert.equal((await invoke('workflow_write',{path,data:{title:'not allowed'}})).error.code,'workflowFileDenied');
    assert.equal((await invoke('workflow_read',{path:'../other-task'})).error.code,'workflowFileDenied');
    assert.equal((await invoke('workflow_run',{action:'check'})).issues[0].code,'analysisMissing');
    assert.equal((await invoke('workflow_write',{path:'analysis.json',data:{title:'原值'}})).changed,true);
    assert.equal((await invoke('workflow_write',{path:'analysis.json',data:{title:'原值'}})).changed,false);
    const before=(await invoke('workflow_read',{path:'analysis.json'})).content;
    for(const data of [{}, {conclusions:[{}]}, {qa_assignments:[{source_id:'M01',answer_quality:'usable',quality_note_zh:'x',topic_reviews:[{}]}]}, {issue_reviews:[{source_id:'M01',complete:null,findings:[]}]},JSON.parse('{"__proto__":{"bad":true}}')]) {
      assert.equal((await invoke('workflow_write',{path:'analysis.json',data})).error.code,'workflowFileInvalid');assert.equal((await invoke('workflow_read',{path:'analysis.json'})).content,before);
    }
    assert.equal((await invoke('workflow_write',{path:'analysis.json',content:'{"title":"old protocol"}'})).error.code,'workflowFileInvalid');
    const rows=[{source_id:'M01',status:'used',note_zh:'one'},{source_id:'M02',status:'used',note_zh:'two'}];
    await invoke('workflow_write',{path:'analysis.json',data:{record_reviews:rows},mode:'append'});
    assert.equal((await invoke('workflow_edit',{path:'analysis.json',data:{record_reviews:[]},index:9,deleteCount:1})).error.code,'workflowFileConflict');
    assert.equal((await invoke('workflow_edit',{path:'analysis.json',data:{record_reviews:[{...rows[1],note_zh:'中文😀"\\\n'}]},index:1,deleteCount:1})).written,true);
    const current=JSON.parse((await invoke('workflow_read',{path:'analysis.json'})).content);assert.equal(current.title,'原值');assert.deepEqual(current.record_reviews[0],rows[0]);assert.equal(current.record_reviews[1].note_zh,'中文😀"\\\n');
    assert.equal((await invoke('workflow_read',{path:'prepared.json'})).content,'{"records":[]}');
    assert.equal((await invoke('workflow_run',{action:'finish'})).error.code,'workflowScriptUnavailable');return {text:'No actual script.',error:null};
  });
  await assert.rejects(probe.promise,e=>e.code==='workflowOutputInvalid');assert.equal(JSON.parse(probe.draft()).record_reviews.length,2);
});

test('file adapter: native chunk and aggregate UTF8 caps reject atomically and retain shared read quota',async t=>{
  const probe=directFileProbe(t,async opts=>{
    const {invoke}=fileTools(opts);await invoke('workflow_write',{path:'analysis.json',data:{title:'保留'}});
    assert.equal((await invoke('workflow_write',{path:'analysis.json',data:{title:'x'.repeat(64001)}})).error.code,'workflowFileLimit');
    let last,blocked=false;for(let i=0;i<45;i++){const r=await invoke('workflow_write',{path:'analysis.json',data:{conclusions:[{text:'中'.repeat(60000),evidence:[]}]},mode:'append'});if(r.ok===false){assert.equal(r.error.code,'workflowFileLimit');blocked=true;break;}last=r;}
    assert.equal(blocked,true);assert.equal((await invoke('workflow_read',{path:'analysis.json',offset:last.totalChars,count:1})).content,'');
    assert.equal((await invoke('workflow_read',{path:'analysis.json',offset:0,count:16001})).error.code,'workflowFileInvalid');
    let limit=false;for(let i=0;i<70;i++){try{await invoke('workflow_read',{path:'analysis.json',offset:0,count:16000});}catch(e){assert.equal(e.code,'workflowInvalidInput');limit=true;break;}}assert.equal(limit,true);
    return {error:{code:'outputLimit',message:'Synthetic stop.'},text:''};
  });
  await assert.rejects(probe.promise,e=>e.code==='outputLimit');assert.ok(Buffer.byteLength(probe.draft())<=2*1024*1024);assert.equal(JSON.parse(probe.draft()).title,'保留');
});

test('file adapter: real Python rejects wrong evidence, missing audits, empty rows and single-excerpt conflict; same file repairs and renders once',async t=>{
  let roots=0,renders=0,original;
  const {service}=fixture(t,async opts=>{
    roots++;const {invoke,prepared}=fileTools(opts);original=structuredClone(prepared);const full=analysis(prepared);full.conclusions[0].evidence[0].quote='It runs for thirty minutes.';
    const mutations=[a=>{a.conclusions[0].evidence[0].quote='not in original';},a=>{a.sections=[];},a=>{a.record_reviews.pop();},a=>{a.qa_assignments.pop();},a=>{a.issue_reviews[1].findings[0].stance='conflict';},a=>{a.issue_reviews[1].findings[0].evidence[0].source_id='M01';},a=>{a.conclusions[0].evidence[0].quote='😀😀😀😀';}];
    for(const mutate of mutations){const bad=structuredClone(full);mutate(bad);const written=await invoke('workflow_write',{path:'analysis.json',data:bad});let r;if(written.ok===false){assert.equal(written.error.code,'workflowFileCoverageLoss');const checked=await service.executor.execute('report-check',{'prepared.json':JSON.stringify(prepared),'analysis.json':JSON.stringify(bad)},opts.signal);r=JSON.parse(checked['validation.json']);}else{assert.equal(written.written,true);r=await invoke('workflow_run',{action:'check'});}assert.equal(r.valid,false);assert.ok(r.issues[0].message);assert.equal(renders,0);if(bad.issue_reviews[1].findings[0].stance==='conflict'){assert.equal(r.issues[0].sourceId,'M02');assert.equal(r.issues[0].path,'analysis.issue_reviews[1].findings[0]');}}
    await invoke('workflow_write',{path:'analysis.json',data:{...full,title:'Needs exact repair'}});
    assert.equal((await invoke('workflow_write',{path:'analysis.json',data:{title:'文件式完整报告'}})).written,true);
    for(let i=0;i<2;i++){const c=await invoke('workflow_run',{action:'check'});assert.equal(c.valid,true);assert.equal(c.completed,false);}
    assert.equal((await invoke('workflow_run',{action:'finish'})).completed,true);
    assert.equal((await invoke('workflow_write',{path:'analysis.json',data:{title:'too late'}})).error.code,'workflowFileConflict');
    return {text:'实际文件已生成。',error:null};
  });
  const exec=service.executor.execute.bind(service.executor);service.executor.execute=(entry,...args)=>{if(entry==='report-finish')renders++;return exec(entry,...args);};
  const rows=market.map(r=>({...r,answer:'It runs for thirty minutes. 😀😀😀😀'}));const {task}=await run(service,upload(service,create(service),'market',rows),'report');
  assert.equal(roots,1);assert.equal(renders,1);assert.equal(jsonArtifact(service,task,'analysis').title,'文件式完整报告');assert.deepEqual(jsonArtifact(service,task,'prepared_answers'),original);assert.equal(task.artifacts.filter(a=>a.name.endsWith('.tsv')).length,4);
});

test('file adapter: minimal original selection decisions generate Top5 without invented core-review labels',async t=>{
  const {service}=fixture(t,async opts=>{const {invoke,prepared}=fileTools(opts),d=decisions(prepared);delete d.collection_questions;delete d.core_review;await invoke('workflow_write',{path:'decisions.json',data:d});assert.equal((await invoke('workflow_run',{action:'finish'})).completed,true);return{text:'选题完成。',error:null};});
  const {task}=await run(service,upload(service,create(service),'questions',[{ASIN:'B000000001',question:'How long does it run?'}]),'select');const plan=jsonArtifact(service,task,'question_set');assert.equal(plan.questions.length,1);assert.equal(plan.questions[0].collection_question,'How long does it run?');assert.equal(Object.hasOwn(plan,'core_review'),false);assert.equal(plan.status,'draft');
});

test('file adapter: repeated failed checks and natural stops without file progress stop in one root, changed repairs are not capped',async t=>{
  for(const mode of ['repeat-check','natural-stop','progress']){
    let roots=0,checks=0;const {service}=fixture(t,async opts=>{roots++;const {invoke,prepared}=fileTools(opts);const full=analysis(prepared);
      if(mode==='natural-stop'){await invoke('workflow_write',{path:'analysis.json',data:{title:'incomplete'}});assert.ok(await opts.workflow.afterReportStop());assert.equal((await invoke('workflow_write',{path:'analysis.json',data:{title:'incomplete'}})).changed,false);await opts.workflow.afterReportStop();assert.fail('no progress was accepted');}
      for(let i=0;i<(mode==='progress'?10:1);i++){const bad=structuredClone(full);bad.title=`实际修改${i}`;bad.qa_assignments.pop();await invoke('workflow_write',{path:'analysis.json',data:bad});assert.equal((await invoke('workflow_run',{action:'check'})).valid,false);}
      if(mode==='repeat-check'){await invoke('workflow_run',{action:'check'});assert.fail('unchanged failed check replayed');}
      await invoke('workflow_write',{path:'analysis.json',data:full});assert.equal((await invoke('workflow_run',{action:'finish'})).completed,true);return{text:'完成。',error:null};
    });
    service.settings.runLimits=()=>({timeoutSeconds:null,maxModelSteps:null,maxBusinessReads:null});const exec=service.executor.execute.bind(service.executor);service.executor.execute=(entry,...args)=>{if(entry==='report-check')checks++;return exec(entry,...args);};
    let task=upload(service,create(service),'market',market);service.start(task.id,request(task,'report'));await service.running.get(task.id).promise;task=service.get(task.id);assert.equal(roots,1);assert.equal(task.runs.length,1);assert.equal(task.runs[0].status,mode==='progress'?'completed':'failed');if(mode!=='progress')assert.match(task.runs[0].error.message,/没有改变|仍无变化/);assert.equal(checks,mode==='progress'?11:mode==='repeat-check'?1:0);
  }
});

test('file adapter: cancellation and expiry during real report script remove the copied analysis and never publish',async t=>{
  for(const mode of ['cancel','expiry']){
    let time=Date.now(),copies=[];const {service,directory}=fixture(t,fakeRunner,{clock:()=>time}),task=upload(service,create(service),'market',market);const exec=service.executor.execute.bind(service.executor);
    service.executor.execute=(entry,files,signal)=>{const pending=exec(entry,files,signal);if(entry==='report-check'){copies=[...service.executor.active];assert.equal(copies.length,1);assert.equal(existsSync(join(copies[0],'in','analysis.json')),true);if(mode==='cancel')service.cancel(task.id,service.get(task.id).activeRunId,{confirmed:true});else{time+=WORKFLOW_RETENTION_MS;service.cleanup();}}return pending;};
    service.start(task.id,request(task,'report'));await service.running.get(task.id).promise;const done=service.get(task.id);assert.equal(done.runs.at(-1).error.code,mode==='cancel'?'workflowCancelled':'workflowArtifactExpired');assert.equal(artifact(done,'report_md'),undefined);assert.equal(copies.length,1);assert.equal(existsSync(copies[0]),false);assert.equal(readdirSync(join(directory,'workflow-jobs')).length,0);if(mode==='expiry')assert.equal(artifact(done,'analysis_draft'),undefined);
  }
});

function fileDelta(n,name,args,content='',finish){
  const delta=name?{role:'assistant',...(content?{content}:{}),tool_calls:[{index:0,id:`file_${n}`,type:'function',function:{name,arguments:JSON.stringify(args)}}]}:{role:'assistant',content};
  return new Response([{choices:[{index:0,delta,finish_reason:null}]},{choices:[{index:0,delta:{},finish_reason:finish??(name?'tool_calls':'stop')}],usage:{prompt_tokens:120,completion_tokens:35,total_tokens:155}}].map(x=>`data: ${JSON.stringify(x)}\n\n`).join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
}
function fileResponse(n,name,args,content=''){
  const item=name?{type:'function_call',id:`fc_${n}`,call_id:`call_${n}`,name,arguments:JSON.stringify(args),status:'completed'}:{type:'message',id:`msg_${n}`,role:'assistant',status:'completed',content:[{type:'output_text',text:content,annotations:[]}]};
  const response={id:`resp_${n}`,object:'response',model:'offline-model',status:'completed',output:[item],usage:{input_tokens:120,output_tokens:35,total_tokens:155}};
  const events=[{type:'response.created',response:{...response,status:'in_progress',output:[],usage:undefined}},{type:'response.output_item.added',output_index:0,item:name?{...item,arguments:''}:{...item,content:[]}},...(name?[{type:'response.function_call_arguments.delta',output_index:0,item_id:item.id,delta:item.arguments}]:[]),{type:'response.output_item.done',output_index:0,item},{type:'response.completed',response}];
  return new Response(events.map(x=>`event: ${x.type}\ndata: ${JSON.stringify(x)}\n\n`).join(''),{headers:{'content-type':'text/event-stream'}});
}
const wireText=m=>typeof m?.content==='string'?m.content:(m?.content??[]).map(x=>x.text??'').join('');

test('file adapter: actual Completions and Responses preserve 54 nested reviews through write/append/edit, safe native rejection and original Python finish',async t=>{
  for(const protocol of ['openai-completions','openai-responses'])await t.test(protocol,async t=>{
    const quote='It runs for "thirty minutes". Path C:\\test\\neu.\r\n原文换行。';
    const rows=(role,n)=>Array.from({length:n},(_,i)=>({ASIN:role==='market'?`B00000000${i%4+1}`:'B000000009',question:`Runtime and noise? ${role} ${i}`,answer:`${quote} The motor is quiet. 原文😀 ${role} ${i}.`}));const m=rows('market',40),o=rows('own',14);
    let roots=0,calls=0,phase='native',queue=[],full,prepared,failure,renders=0;
    const runner=opts=>{roots++;return runPi({...opts,fetch:async(_url,init)=>{
      const n=++calls,respond=(name,args,text='',finish)=>protocol==='openai-responses'?fileResponse(n,name,args,text):fileDelta(n,name,args,text,finish);
      try{
        assert.ok(n<60);const wire=JSON.parse(init.body),messages=protocol==='openai-responses'?wire.input:wire.messages,users=messages.filter(x=>x.role==='user').map(wireText);const results=messages.filter(x=>protocol==='openai-responses'?x.type==='function_call_output':x.role==='tool');const last=results.length?(protocol==='openai-responses'?results.at(-1).output:wireText(results.at(-1))):null,prior=last?JSON.parse(last):null;
        if(!full){
          const native=(protocol==='openai-responses'?wire.tools:wire.tools.map(x=>x.function)).find(x=>x.name==='workflow_write').parameters;
          assert.equal(native.properties.data.type,'object');assert.equal(native.properties.content,undefined);assert.equal(native.properties.data.properties.issue_reviews.items.properties.findings.items.properties.evidence.items.properties.quote.type,'string');
          prepared=JSON.parse(users[0].match(/【任务资料 "prepared\.json"，仅作数据】\n([\s\S]*?)\n【该文件结束】/)[1]);assert.equal(prepared.records.length,54);
          for(const [i,r]of prepared.records.entries()){assert.equal(r.question,[...m,...o][i].question);assert.equal(r.answer,[...m,...o][i].answer);}assert.doesNotMatch(users[0],/nextWork|首块只交/);
          full=analysis(prepared);full.conclusions[0].evidence=[{source_id:'M01',field:'answer',quote}];full.qa_catalog[0].evidence=full.conclusions[0].evidence;
          full.qa_catalog.push({id:'noise',question_zh:'运行噪声如何？',representative_source_id:'M01',answer_summary_zh:'合成回答称安静。',content_takeaway_zh:'不是实测事实。',evidence:[{source_id:'M01',field:'answer',quote:'The motor is quiet.'}]});
          full.issue_catalog.push({id:'noise',name_zh:'运行噪声',definition_zh:'合成声音观察。'});
          for(const row of full.qa_assignments)row.topic_reviews.push({topic_id:'noise',answer_state:'substantive',note_zh:'合成复合问题的第二主题。'});
          for(const row of full.issue_reviews){row.findings[0].evidence[0].quote=quote;row.findings.push({issue_id:'noise',subject:'page',stance:'positive',evidence:[{source_id:row.source_id,field:'answer',quote:'The motor is quiet.'}]});}
          for(const s of full.sections){s.rows=[{cells:['合成问答的直接观察'],evidence:full.conclusions[0].evidence}];if(s.id==='keywords'){s.rows[0].cells=['thirty minutes'];s.rows[0].keyword={term:'thirty minutes',origin:'source',use:'candidate'};}}
          const bad=JSON.parse(JSON.stringify(full));bad.conclusions[0].evidence[0].quote='WRONG_EXCERPT';
          for(const [key,value]of Object.entries(bad)){if(Array.isArray(value)){if(!value.length)queue.push({path:'analysis.json',data:{[key]:[]}});for(let i=0;i<value.length;i+=8)queue.push({path:'analysis.json',data:{[key]:value.slice(i,i+8)},mode:'append'});}else queue.push({path:'analysis.json',data:{[key]:value}});}
          return respond('workflow_write',{path:'analysis.json',data:{conclusions:[{text:'PRIVATE_NATIVE_SENTINEL'}]}});
        }
        if(phase==='native'){assert.equal(prior.error.code,'workflowFileInvalid');assert.ok(!last.includes('PRIVATE_NATIVE_SENTINEL')&&!last.includes('Received arguments'));phase='write';}
        if(phase==='write'){if(queue.length)return respond('workflow_write',queue.shift());assert.equal(prior.written,true);phase='bad-check';return respond('workflow_run',{action:'check'});}
        if(phase==='bad-check'){assert.equal(prior.valid,false);phase='edit';return respond('workflow_edit',{path:'analysis.json',data:{conclusions:full.conclusions},index:0,deleteCount:1});}
        if(phase==='edit'){assert.equal(prior.written,true);phase='coverage-loss';return respond('workflow_write',{path:'analysis.json',data:{issue_reviews:full.issue_reviews.slice(0,1)},mode:'set'});}
        if(phase==='coverage-loss'){assert.equal(prior.error.code,'workflowFileCoverageLoss');assert.equal(prior.error.path,'data.issue_reviews');full.issue_reviews[37].findings[0].note='Explicit identity repair preserves the other53 sources.';phase='upsert';return respond('workflow_write',{path:'analysis.json',data:{issue_reviews:[full.issue_reviews[37]]},mode:'upsert'});}
        if(phase==='upsert'){assert.equal(prior.written,true);assert.equal(prior.arrays.issue_reviews,54);phase='good-check';return respond('workflow_run',{action:'check'});}
        if(phase==='good-check'){assert.equal(prior.valid,true,JSON.stringify(prior));assert.equal(prior.completed,false);phase='resume';return respond(null,null,'分析文件已核对。');}
        if(phase==='resume'){assert.equal(users.length,2);assert.match(users.at(-1),/当前任务未完成/);phase='finish';return respond('workflow_run',{action:'finish'});}
        assert.equal(phase,'finish');assert.equal(prior.completed,true);assert.equal(prior.outputs.length,9);assert.ok(!prior.outputs.some(x=>x.name==='quality-review.json'));phase='done';return respond(null,null,'固定脚本已生成报告。');
      }catch(error){failure??=error;return protocol==='openai-responses'?fileResponse(n,null,null,'Offline assertion failed.'):fileDelta(n,null,null,'Offline assertion failed.','length');}
    }});};
    const {service,directory}=fixture(t,runner),config=service.settings.read();config.channels[0].protocol=protocol;writeJson(join(directory,'models.json'),config);service.settings.runLimits=()=>({timeoutSeconds:null,maxModelSteps:null,maxBusinessReads:null});const exec=service.executor.execute.bind(service.executor);service.executor.execute=(entry,...args)=>{if(entry==='report-finish')renders++;return exec(entry,...args);};
    let task=upload(service,create(service),'market',m);task=upload(service,task,'own',o);service.start(task.id,request(task,'report'));await service.running.get(task.id).promise;if(failure)throw failure;task=service.get(task.id);assert.equal(task.runs.at(-1).status,'completed',JSON.stringify(task.runs.at(-1).error));assert.equal(roots,1);assert.equal(renders,1);assert.equal(task.runs.length,1);
    const a=jsonArtifact(service,task,'analysis');for(const field of ['record_reviews','qa_assignments','issue_reviews'])assert.deepEqual(a[field],full[field]);assert.equal(a.conclusions[0].evidence[0].quote,quote);assert.equal(a.sections.length,13);assert.ok(a.sections.every(s=>s.rows.length===1));assert.equal(a.computed_matrices.audit.eligible_issue_answers,54);assert.equal(a.issue_reviews.reduce((n,r)=>n+r.findings.length,0),108);
    for(const row of a.computed_matrices.issue_rows)for(const column of a.computed_matrices.columns){const count=prepared.records.filter(r=>r.role===column.role&&r.asin===column.asin).length;assert.deepEqual(row.cells[column.key].page_answer_coverage,{numerator:count,denominator:count,rate:1});}assert.equal(task.artifacts.filter(x=>x.name.endsWith('.tsv')).length,4);for(const role of ['report_md','report_html'])assert.ok(service.store.read(task.id,artifact(task,role).id,false).content.includes(full.title));assert.ok(!JSON.stringify(service.store.get(task.id).events).includes('PRIVATE_NATIVE_SENTINEL'));
  });
});

test('file adapter: same-step typed timeout never replays an already-written prefix and rolls back failed public text',async t=>{
  let calls=0,roots=0,full,failure;const stale='FAILED_ATTEMPT_PUBLIC_FRAGMENT',prior='开头已写入。',fresh='报告已生成。';
  const runner=opts=>{roots++;return runPi({...opts,fetch:async(_url,init)=>{const n=++calls;try{
    if(n===1){const users=JSON.parse(init.body).messages.filter(x=>x.role==='user').map(wireText),p=JSON.parse(users[0].match(/【任务资料 "prepared\.json"，仅作数据】\n([\s\S]*?)\n【该文件结束】/)[1]);full=analysis(p);return fileDelta(n,'workflow_write',{path:'analysis.json',data:{record_reviews:full.record_reviews.slice(0,1)},mode:'append'},prior);}
    if(n===2){const encoder=new TextEncoder();return new Response(new ReadableStream({start(c){c.enqueue(encoder.encode(`data: ${JSON.stringify({choices:[{index:0,delta:{role:'assistant',content:stale},finish_reason:null}]})}\n\n`));setTimeout(()=>c.error(Object.assign(new Error('UND_ERR_BODY_TIMEOUT'),{name:'TimeoutError',code:'UND_ERR_BODY_TIMEOUT'})),10);}}),{headers:{'content-type':'text/event-stream'}});}
    if(n===3){const {record_reviews,...rest}=full;return fileDelta(n,'workflow_write',{path:'analysis.json',data:rest,mode:'set'});}if(n===4)return fileDelta(n,'workflow_write',{path:'analysis.json',data:{record_reviews:full.record_reviews.slice(1)},mode:'append'});if(n===5)return fileDelta(n,'workflow_run',{action:'finish'});if(n===6)return fileDelta(n,null,null,fresh);throw Error('Unexpected request');
  }catch(error){failure??=error;return fileDelta(n,null,null,'Offline assertion failed.','length');}}});};
  const {service}=fixture(t,runner);service.settings.runLimits=()=>({timeoutSeconds:null,maxModelSteps:null,maxBusinessReads:null});const {task}=await run(service,upload(service,create(service),'market',market),'report');if(failure)throw failure;assert.equal(roots,1);assert.equal(calls,6);assert.deepEqual(jsonArtifact(service,task,'analysis').qa_assignments,full.qa_assignments);assert.equal(jsonArtifact(service,task,'analysis').record_reviews.length,full.record_reviews.length);const events=service.store.get(task.id).events,outputs=task.messages.filter(m=>m.role==='assistant');assert.equal(events.filter(e=>e.phase==='retry').length,1);assert.equal(events.filter(e=>e.message==='写入分析文件：开始。').length,3);assert.ok(outputs.some(m=>m.content===prior));assert.ok(outputs.some(m=>m.content===fresh));assert.ok(outputs.every(m=>!m.content.includes(stale)));
});


test('native JSON writes: host encoding preserves quoted source text without a second JSON string',async t=>{
  const quote='Kunden nennen es „laut"; Pfad C:\\test\\neu\r\n原文😀不改。';
  const data={title:quote,conclusions:[{text:'仅合成转义测试',evidence:[{source_id:'M01',field:'answer',quote}]}]};
  let serialized;
  const probe=directFileProbe(t,async opts=>{
    const {invoke}=fileTools(opts);
    const written=await invoke('workflow_write',{path:'analysis.json',data});assert.equal(written.written,true,'native objects must be serialized by the host');
    const read=await invoke('workflow_read',{path:'analysis.json'});assert.deepEqual(JSON.parse(read.content),data);
    assert.equal((await invoke('workflow_run',{action:'finish'})).completed,true);return {text:'Synthetic only.',error:null};
  },{runScript:async({content})=>{serialized=content;return {valid:true,issues:[],errorCount:0,files:{'synthetic.txt':'not a report'}};}});
  await probe.promise;assert.deepEqual(JSON.parse(serialized),data);assert.equal(JSON.parse(probe.draft()).conclusions[0].evidence[0].quote,quote);
});

test('repair locations: original Python identifies exact evidence and row, never stale source for coverage',async t=>{
  let failure;
  const {service}=fixture(t,async opts=>{try{
    const {invoke,prepared}=fileTools(opts),full=JSON.parse(JSON.stringify(analysis(prepared)));
    const cases=[
      [a=>a.conclusions.push({text:'后条证据',evidence:[{source_id:'M02',field:'answer',quote:'not exact source'}]}),'analysis.conclusions[1].evidence[0]','M02','/records/1'],
      [a=>a.sections[3].rows.push({cells:['one','two'],evidence:full.conclusions[0].evidence}),'analysis.sections[3].rows[0]',undefined,undefined],
      [a=>a.qa_assignments.pop(),'analysis.qa_assignments',undefined,undefined],
      [a=>a.qa_catalog.push(JSON.parse(JSON.stringify(a.qa_catalog[0]))),'analysis.qa_catalog[1]',undefined,undefined],
      [a=>a.sections[10].rows.push({cells:['not-in-source'],evidence:full.conclusions[0].evidence,keyword:{term:'not-in-source',origin:'source',use:'candidate'}}),'analysis.sections[10].rows[0]',undefined,undefined],
      [a=>a.issue_reviews.pop(),'analysis.issue_reviews',undefined,undefined],
    ];
    for(const [mutate,path,sourceId,sourcePointer] of cases){const a=JSON.parse(JSON.stringify(full));mutate(a);const written=await invoke('workflow_write',{path:'analysis.json',data:a});let r;if(written.ok===false){assert.equal(written.error.code,'workflowFileCoverageLoss');assert.equal(written.error.path,path.replace(/^analysis/,'data'));const checked=await service.executor.execute('report-check',{'prepared.json':JSON.stringify(prepared),'analysis.json':JSON.stringify(a)},opts.signal);r=JSON.parse(checked['validation.json']);}else r=await invoke('workflow_run',{action:'check'});assert.equal(r.valid,false);assert.equal(r.issues[0].path,path);assert.equal(r.issues[0].sourceId,sourceId);assert.equal(r.issues[0].sourcePointer,sourcePointer);}
    await invoke('workflow_write',{path:'analysis.json',data:full});assert.equal((await invoke('workflow_run',{action:'finish'})).completed,true);return{text:'done',error:null};
  }catch(e){failure=e;throw e;}});
  const task=upload(service,create(service),'market',market);service.start(task.id,request(task,'report'));await service.running.get(task.id).promise;if(failure)throw failure;assert.equal(service.get(task.id).runs.at(-1).status,'completed');
});

test('repair locations: native rejection exposes safe nested schema path without mutation or raw arguments',async t=>{
  const probe=directFileProbe(t,async opts=>{
    const {invoke}=fileTools(opts);await invoke('workflow_write',{path:'analysis.json',data:{title:'unchanged'}});
    const args={path:'analysis.json',data:{issue_reviews:[{source_id:'M02',complete:true,findings:[{issue_id:'runtime',subject:'page',stance:'secret-marker',evidence:[]}]}]}};
    const before=(await invoke('workflow_read',{path:'analysis.json'})).content;
    const context=opts.workflow.prepareModelContext({messages:[{role:'assistant',content:[{type:'toolCall',id:'bad-native',name:'workflow_write',arguments:args}]},{role:'toolResult',toolCallId:'bad-native',isError:true,content:[{type:'text',text:'Received arguments secret-marker'}]}]});
    const safe=JSON.parse(context.messages[1].content[0].text);assert.equal(safe.error.path,'data.issue_reviews[0].findings[0].stance');assert.ok(!JSON.stringify(context.messages[1]).includes('secret-marker'));assert.ok(!JSON.stringify(context.messages[1]).includes('Received arguments'));
    assert.equal((await invoke('workflow_read',{path:'analysis.json'})).content,before);
    const valid=opts.workflow.prepareModelContext({messages:[{role:'assistant',content:[{type:'toolCall',id:'valid-rejected',name:'workflow_write',arguments:{path:'analysis.json',data:{title:'must not apply'}}}]},{role:'toolResult',toolCallId:'valid-rejected',isError:true,content:[]}]});
    assert.ok(JSON.parse(valid.messages[1].content[0].text).error);assert.equal((await invoke('workflow_read',{path:'analysis.json'})).content,before);return{text:'',error:null};
  });await assert.rejects(probe.promise,e=>e.code==='workflowOutputInvalid');assert.equal(JSON.parse(probe.draft()).title,'unchanged');
});

test('repair locations: JSON pointer is bounded read-only paging and never full-file coverage',async t=>{
  const source={records:[{id:'M01',answer:'Original "quote"\\path\r\n中文😀'},{id:'M02',answer:'second'}],'a/b':{'~key':'escaped'}};
  const content=JSON.stringify(source);
  const probe=directFileProbe(t,async opts=>{
    const invoke=(n,a)=>invokeFile(opts,n,a);
    const read=await invoke('workflow_read',{path:'prepared.json',pointer:'/records/0'});assert.deepEqual(JSON.parse(read.content),source.records[0]);assert.equal(read.pointer,'/records/0');
    assert.equal((await invoke('workflow_write',{path:'analysis.json',data:{title:'blocked'}})).error.code,'workflowFileConflict');
    for(const pointer of ['/records/01','/records/-1','/records/2','/__proto__','/constructor','/records/0/toString','/records/0/answer/0','/a~2b','/x'.repeat(33),'/'+'a'.repeat(512)])assert.equal((await invoke('workflow_read',{path:'prepared.json',pointer})).error.code,'workflowFileInvalid');
    assert.equal(JSON.parse((await invoke('workflow_read',{path:'prepared.json',pointer:'/a~1b/~0key'})).content),'escaped');
    let joined='',page;do{page=await invoke('workflow_read',{path:'prepared.json',pointer:'/records/0',offset:joined.length,count:7});joined+=page.content;}while(page.more);assert.deepEqual(JSON.parse(joined),source.records[0]);
    opts.workflow.supplyInputs();await invoke('workflow_write',{path:'analysis.json',data:{title:'unchanged'}});assert.equal(JSON.parse((await invoke('workflow_read',{path:'analysis.json',pointer:'/title'})).content),'unchanged');
    await invoke('workflow_write',{path:'analysis.json',data:{conclusions:[{text:'x'.repeat(20000),evidence:[]}]}});
    let capped=false;for(let i=0;i<70;i++){try{await invoke('workflow_read',{path:'analysis.json',pointer:'/conclusions/0',count:16000});}catch(e){assert.equal(e.code,'workflowInvalidInput');capped=true;break;}}assert.equal(capped,true);return{text:'',error:null};
  },{files:[{id:'p',name:'prepared.json',content}]});await assert.rejects(probe.promise,e=>e.code==='workflowOutputInvalid');assert.equal(JSON.parse(probe.draft()).title,'unchanged');
});


test('original method: report checks and renders nine files without a second reviewer context', async t => {
  let calls = 0, failure; const executed = [];
  const { service } = fixture(t, async opts => {
    try {
      calls++;
      assert.deepEqual(opts.tools.map(tool => tool.name), ['workflow_read', 'workflow_write', 'workflow_edit', 'workflow_run']);
      const { invoke, prepared } = fileTools(opts);
      await invoke('workflow_write', { path: 'analysis.json', data: analysis(prepared) });
      const checked = await invoke('workflow_run', { action: 'check' });
      assert.deepEqual(checked, { valid: true, issues: [], errorCount: 0, completed: false });
      const finished = await invoke('workflow_run', { action: 'finish' });
      assert.equal(finished.completed, true);
      assert.deepEqual(finished.outputs.map(x => x.name).sort(), ['analysis.json', 'evidence.json', 'coverage.json', 'report.md', 'report.html', '类目QA清单.tsv', '提问作答矩阵.tsv', '问题点提及矩阵.tsv', '提及归属审计.tsv'].sort());
      return { text: '原方法实际文件已生成。', error: null, steps: 1 };
    } catch (error) { failure ??= error; throw error; }
  });
  const execute = service.executor.execute.bind(service.executor);
  service.executor.execute = (entry, ...args) => { executed.push(entry); return execute(entry, ...args); };
  const task = upload(service, create(service), 'market', market);
  service.start(task.id, request(task, 'report')); await service.running.get(task.id).promise;
  if (failure) throw failure;
  const done = service.get(task.id), result = done.runs.at(-1);
  assert.equal(result.status, 'completed', JSON.stringify(result.error));
  assert.equal(calls, 1); assert.equal(done.runs.length, 1);
  assert.deepEqual(executed, ['report-prepare', 'report-check', 'report-check', 'report-finish']);
  assert.equal(Object.hasOwn(result, 'contentReview'), false);
  assert.equal(Object.hasOwn(result, 'contentReviewReceipts'), false);
  assert.ok(!done.artifacts.some(a => a.role === 'quality_review' || a.name === 'quality-review.json'));
});

test('original method: rendering failure is repaired in the same author file without reviewer calls', async t => {
  let calls = 0, finishes = 0, failure;
  const { service } = fixture(t, async opts => {
    try {
      calls++; assert.ok(!opts.tools.some(tool => tool.name === 'workflow_review_submit'));
      const { invoke, prepared } = fileTools(opts);
      await invoke('workflow_write', { path: 'analysis.json', data: analysis(prepared) });
      assert.equal((await invoke('workflow_run', { action: 'finish' })).valid, false);
      await invoke('workflow_write', { path: 'analysis.json', data: { title: '同一文件修正后生成' } });
      assert.equal((await invoke('workflow_run', { action: 'finish' })).completed, true);
      return { text: '原脚本修正后完成。', error: null };
    } catch (error) { failure ??= error; throw error; }
  });
  const execute = service.executor.execute.bind(service.executor);
  service.executor.execute = async (entry, ...args) => {
    if (entry === 'report-finish' && ++finishes === 1) {
      const { workflowFail } = await import('../src/workflow-store.mjs');
      workflowFail('workflowOutputInvalid', 'Synthetic rendering failure; no files.');
    }
    return execute(entry, ...args);
  };
  const task = upload(service, create(service), 'market', market);
  service.start(task.id, request(task, 'report')); await service.running.get(task.id).promise;
  if (failure) throw failure;
  const done = service.get(task.id);
  assert.equal(done.runs.at(-1).status, 'completed'); assert.equal(calls, 1); assert.equal(finishes, 2);
  assert.equal(jsonArtifact(service, done, 'analysis').title, '同一文件修正后生成');
});

test('original method: an author within its step quota does not pay an extra reviewer step', async t => {
  let calls = 0;
  const { service } = fixture(t, opts => { calls++; opts.budget.claim('steps'); return fakeRunner(opts); });
  service.settings.runLimits = () => ({ timeoutSeconds: 30, maxModelSteps: 1, maxBusinessReads: 0 });
  const task = upload(service, create(service), 'market', market);
  service.start(task.id, request(task, 'report')); await service.running.get(task.id).promise;
  const done = service.get(task.id);
  assert.equal(done.runs.at(-1).status, 'completed', JSON.stringify(done.runs.at(-1).error));
  assert.equal(calls, 1); assert.equal(done.runs.length, 1); assert.ok(artifact(done, 'report_html'));
});
