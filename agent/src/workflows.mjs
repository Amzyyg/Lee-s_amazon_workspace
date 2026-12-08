import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WorkflowStore, TEMPLATE, WORKFLOW_RETENTION_MS, workflowFail, workflowText, now, isObject } from './workflow-store.mjs';
import { WorkflowExecutor, WORKFLOW_LIMITS } from './workflow-executor.mjs';
import { runWorkflowModel } from './workflow-model.mjs';
import { workspaceSkillStore, boundWorkflowSkill } from './skill-packages.mjs';
import { TaskStore } from './tasks.mjs';
import { RunStore, requestHash, terminalRun } from './runs.mjs';
import { RunBudget } from './run-budget.mjs';
import { AgentError } from './errors.mjs';

const roles = { 'selection.json': 'selection', 'question-set.json': 'question_set', 'top5-original.txt': 'top5_original', 'top5-zh.txt': 'top5_zh', 'report.md': 'report_md', 'report.html': 'report_html', 'evidence.json': 'evidence', 'analysis.json': 'analysis', 'coverage.json': 'coverage', 'review.md': 'answer_review' };
const fileView = (store, task, id) => ({ id, name: store.artifact(task, id).name, content: store.content(task, id) });
function questionDraft(task, prepared, result, decisions) {
  const extended = Object.hasOwn(decisions, 'collection_questions') || Object.hasOwn(decisions, 'core_review');
  const suggestions = decisions.collection_questions ?? result.top5.map(c => ({ origin: 'top5', source_cluster_id: c.id, collection_question: c.question_original, conditions: '', rewrite_note: '' }));
  const core = decisions.core_review;
  const directions = ['strengths', 'limits', 'fit', 'clarity', 'alternatives'];
  if (extended && (!Array.isArray(suggestions) || !Array.isArray(core) || core.length !== 5 || directions.some(id => core.filter(x => x.direction === id).length !== 1) || core.some(x => !['added', 'reused', 'notApplicable'].includes(x.decision) || typeof x.reason !== 'string' || !x.reason.trim()))) workflowFail('workflowOutputInvalid', '提供扩展采集题时，需要逐项说明五个核心方向的保留、复用或不适用理由。', 422);
  for (const q of suggestions) {
    if (!['top5', 'core', 'additional'].includes(q.origin)) workflowFail('workflowOutputInvalid', '采集题来源类型无效。', 422);
    workflowText(q.collection_question, 8000); workflowText(q.conditions, 2000, true);
    if (q.origin === 'top5' && !result.all_clusters.some(c => c.id === q.source_cluster_id)) workflowFail('workflowOutputInvalid', '采集题引用未知分类。', 422);
  }
  const questions = result.top5.map((c, i) => {
    const matches = suggestions.filter(q => q.origin === 'top5' && q.source_cluster_id === c.id);
    if (matches.length !== 1) workflowFail('workflowOutputInvalid', '每个 Top5 必须有一个实际采集题建议。', 422);
    const q = matches[0]; if (q.collection_question !== c.question_original) workflowText(q.rewrite_note, 2000);
    return { question_id: `common-${i + 1}`, question_kind: 'common', origin: 'top5', source_cluster_id: c.id, source_question: c.question_original, collection_question: q.collection_question, conditions: q.conditions, rewrite_note: q.rewrite_note ?? '' };
  });
  for (const q of suggestions.filter(q => q.origin !== 'top5')) questions.push({ question_id: `added-${questions.length + 1}`, question_kind: q.origin === 'core' ? 'common' : 'supplementary', origin: q.origin, source_question: null, collection_question: q.collection_question, conditions: q.conditions, rewrite_note: q.rewrite_note ?? '' });
  return { schema_version: 1, question_set_id: task.id, question_set_version: String(task.artifacts.filter(a => a.role === 'question_set').length + 1), status: 'draft', site: prepared.scope.site ?? '', category: prepared.scope.category ?? '', batch_id: prepared.scope.batch_id ?? '', context_mode: 'fresh-question', expected_asins: { market: [...new Set(prepared.valid_rows.map(r => r.asin))], own: [] }, questions, ...(core ? { core_review: core } : {}) };
}
export class WorkflowService {
  constructor({ directory, settings, runner, python, executor, packages, clock = Date.now, cleanupIntervalMs = 60000 }) {
    this.store = new WorkflowStore(directory, { clock }); this.settings = settings; this.runner = runner; this.packages = packages ?? workspaceSkillStore(directory);
    this.executor = executor ?? new WorkflowExecutor({ directory, python }); this.running = new Map();
    // Reuse the same foundation schemas without adding workflow runs to ordinary chat recovery.
    const identities = join(directory, 'workflow-identities');
    this.tasks = new TaskStore(identities); this.runs = new RunStore(identities);
    this.recover(); this.cleanup(true);
    this.cleanupTimer = setInterval(() => { try { this.cleanup(); } catch { console.error('WORKFLOW_CLEANUP_FAILED: attachment cleanup requires attention.'); } }, cleanupIntervalMs);
    this.cleanupTimer.unref();
  }
  templates() { return { items: [structuredClone(TEMPLATE)], runtime: this.executor.runtime() }; }
  get(id) { return this.store.view(this.store.get(id)); }
  cleanup(startup = false) {
    this.store.cleanup();
    for (const state of this.running.values()) {
      if (state.run.inputArtifactIds.some(id => this.store.artifact(state.task, id).status === 'expired')) {
        state.expired = true; state.controller.abort();
      }
    }
    this.executor.cleanup(startup ? Infinity : this.store.clock() - WORKFLOW_RETENTION_MS);
  }
  recover() {
    for (const row of this.store.list()) {
      const task = this.store.get(row.id); let changed = false;
      for (const run of task.runs.filter(r => !terminalRun(r.status))) {
        const error = { code: 'workflowInterrupted', message: '服务退出中断此运行，未自动续跑或重放。' };
        run.status = 'interrupted'; run.endedAt = now(); run.error = error;
        if (run.agentRunId) this.runs.finish(task.sessionId, run.agentRunId, 'interrupted', error, null);
        if (run.agentTaskId) this.tasks.update(run.agentTaskId, t => { t.status = 'interrupted'; });
        const step = task.steps.find(s => s.id === run.stepId); if (step) { step.status = 'interrupted'; step.note = error.message; }
        for (const message of task.messages.filter(m => m.runId === run.id && m.status === 'streaming')) message.status = 'interrupted';
        this.store.event(task, run, 'status', 'interrupted', error.message); changed = true;
      }
      if (changed) { task.activeRunId = null; this.store.refresh(task); this.store.save(task); }
    }
  }
  start(id, input, chat = false) {
    const task = this.store.get(id);
    if (!input || input.confirmed !== true) workflowFail('workflowInvalidInput', '执行或解释可能调用模型，需明确确认。');
    if (typeof input.requestKey !== 'string' || !/^[A-Za-z0-9_-]{16,160}$/.test(input.requestKey)) workflowFail('workflowInvalidInput', '请求键格式无效。');
    const stepId = chat ? 'chat' : input.stepId;
    if (!['select', 'report', ...(chat ? ['chat'] : [])].includes(stepId)) workflowFail('workflowInvalidInput', '工作流步骤无效。');
    const hash = requestHash({ ...input, stepId });
    const previous = task.requests.find(r => r.key === input.requestKey);
    if (previous) {
      if (previous.hash !== hash) workflowFail('workflowConflict', '相同请求键对应不同内容，未重复执行。', 409);
      return { task: this.store.view(task), run: task.runs.find(r => r.id === previous.runId) };
    }
    this.store.editable(task, input.revision);
    const instruction = chat ? workflowText(input.message, 16000) : workflowText(input.instruction ?? '', 16000, true);
    const selected = this.settings.resolve(input.selection);
    if (!chat && !this.executor.runtime().available) workflowFail('workflowRunnerUnavailable', this.executor.runtime().reason, 503);
    if (stepId === 'select' && !task.inputRefs.questions || stepId === 'report' && !task.inputRefs.market) workflowFail('workflowInputRequired', stepId === 'select' ? '请先上传推荐问题 JSON。' : '请先上传市场回答 JSON；自身回答可选。');
    if (chat && input.artifactId != null) this.store.available(task, input.artifactId);
    const inputIds = chat ? (input.artifactId ? [input.artifactId] : [...new Set([task.artifacts.findLast(a => a.role === 'report_md' && a.status === 'ready')?.id, ...Object.values(task.inputRefs), task.questionSetArtifactId].filter(ref => ref && this.store.artifact(task, ref).status !== 'expired'))]) : stepId === 'select' ? [task.inputRefs.questions] : [task.inputRefs.market, task.inputRefs.own, task.questionSetArtifactId].filter(Boolean);
    for (const ref of inputIds) this.store.available(task, ref);
    // Pin both identity and actual method at acceptance, before prepare or any asynchronous edits/publications.
    const skill = chat ? null : boundWorkflowSkill(stepId, this.packages);
    task.sessionId ??= randomUUID();
    const agentTask = this.tasks.begin({ id: task.sessionId, businessScope: null, dataAccess: 'none' }, instruction || `${TEMPLATE.title} / ${stepId}`);
    if (skill) { agentTask.skills = [{ ...skill.ref, role: 'main' }]; this.tasks.save(agentTask); }
    const limits = this.settings.runLimits();
    const agentRun = this.runs.accept(task.sessionId, { requestKey: input.requestKey, text: instruction, selection: selected.selection, stepId }, { record: { taskId: agentTask.id, dataAccess: 'none' }, images: [], roleProfile: null, options: skill ? { skillRef: skill.ref } : {}, selected, runLimits: limits });
    const run = { id: randomUUID(), stepId, attempt: task.runs.filter(r => r.stepId === stepId).length + 1, status: 'accepted', phase: 'accepted', inputArtifactIds: inputIds, outputArtifactIds: [], selection: selected.selection, agentTaskId: agentTask.id, agentRunId: agentRun.id, startedAt: now(), endedAt: null, error: null, progress: { message: '运行已受理。', completed: null, total: null } };
    if (skill) run.skillRef = skill.ref;
    task.runs.push(run); task.requests.push({ key: input.requestKey, hash, runId: run.id, instruction, artifactId: input.artifactId ?? null });
    task.selection = selected.selection; task.activeRunId = run.id;
    const step = task.steps.find(s => s.id === stepId); if (step) { step.latestRunId = run.id; step.status = 'running'; step.note = null; }
    const directive = chat ? instruction : `执行「${TEMPLATE.steps.find(s => s.id === stepId).title}」。\n工作区 Skills：${skill.ref.id}（${skill.ref.source === 'skill-library' ? '发布版' : '内置默认版'} v${skill.ref.version}）。\n输入：${inputIds.map(ref => this.store.artifact(task, ref).name).join('、')}\n补充要求：${instruction || '无'}`;
    this.store.message(task, run, 'user', directive, input.artifactId ?? null);
    this.store.event(task, run, 'status', 'accepted', '运行已受理；离开页面只停止观察。'); this.store.refresh(task); this.store.save(task);
    const controller = new AbortController(), budget = new RunBudget(limits, controller.signal, run.startedAt);
    const state = { task, run, skill, controller, budget, promise: null, shuttingDown: false, expired: false, stream: null, streamError: null, expiryTimer: null };
    this.running.set(task.id, state); this.store.active.set(task.id, task);
    if (inputIds.length) state.expiryTimer = setTimeout(() => {
      state.expired = true; controller.abort();
      try { this.store.expire(task); } catch { console.error('WORKFLOW_CLEANUP_FAILED: expired input removal failed.'); }
    }, Math.max(0, Math.min(...inputIds.map(ref => Date.parse(this.store.artifact(task, ref).expiresAt))) - this.store.clock()));
    state.expiryTimer?.unref();
    state.promise = new Promise(resolve => setImmediate(resolve)).then(() => this.execute(task, run, selected, instruction, input.artifactId, state)).finally(() => { clearTimeout(state.expiryTimer); state.stream?.dispose(); budget.dispose(); this.running.delete(task.id); this.store.active.delete(task.id); });
    // Execution persists its own terminal state. Catch only storage failures here, not as success.
    state.promise.catch(() => { console.error('WORKFLOW_PERSIST_FAILED: run will be reconciled as interrupted on restart.'); });
    return { task: this.store.view(task), run: structuredClone(run) };
  }
  progress(task, run, phase, message, completed = null, total = null, kind = 'progress', refs = {}) { this.store.event(task, run, kind, phase, message, completed, total, refs); this.store.save(task); }
  recentStageReceipts(task, artifactId) {
    const owner = artifactId && this.store.artifact(task, artifactId).producerRunId;
    const stages = task.runs.filter(r => r.stepId !== 'chat' && terminalRun(r.status));
    const recent = stages.slice(-2), selected = owner && stages.find(r => r.id === owner);
    if (selected && !recent.includes(selected)) recent.unshift(selected);
    return recent.map(r => ({ id: r.id, step: r.stepId, status: r.status, endedAt: r.endedAt, error: r.error ? { code: r.error.code, message: String(r.error.message).slice(0, 700) } : null,
      repair: task.events.filter(e => e.runId === r.id && e.phase === 'repair').slice(-3).map(e => e.message.slice(0, 360)),
      reportFiles: task.artifacts.filter(a => a.producerRunId === r.id && ['report_md','report_html'].includes(a.role)).map(a => ({ id: a.id, name: a.name, status: a.status })) }));
  }
  publicStream(task, run, artifactId, state) {
    let current = null, previous = null, dirty = false, timer = null, totalChars = 0;
    const flush = () => {
      clearTimeout(timer); timer = null;
      if (!dirty || !current) return;
      this.store.event(task, run, 'message', 'message', 'Agent公开回复已更新。', null, null, { messageId: current.id });
      this.store.save(task); dirty = false;
    };
    const setText = (text, status) => {
      workflowText(text, 200000, true);
      const nextTotal = totalChars - (current?.content.length ?? 0) + text.length;
      if (nextTotal > 200000) workflowFail('workflowOutputInvalid', '本轮公开回复超过支持长度。', 422);
      totalChars = nextTotal;
      if (!current) current = this.store.message(task, run, 'assistant', text, artifactId ?? null, status);
      else { current.content = text; current.status = status; }
      dirty = true;
    };
    const seal = (status = 'completed') => { if (current) { current.status = status; dirty = true; flush(); } };
    return {
      event: event => {
        if (state.controller.signal.aborted) return;
        if (event.type === 'delta' && typeof event.text === 'string' && event.text) {
          setText((current?.content ?? '') + event.text, 'streaming');
          if (!timer) {
            timer = setTimeout(() => { try { flush(); } catch (error) { state.streamError = error; state.controller.abort(); } }, 250);
            timer.unref();
          }
        } else if (event.type === 'model') { seal(); previous = current; current = null; this.progress(task, run, 'model', `模型请求 ${event.requestNumber}，等待分析。`); }
        else if (event.type === 'tool') {
          if (event.phase === 'start') seal();
          const label = { workflow_file_read: '读取任务文件', workflow_read: '读取任务文件', workflow_write: '写入分析文件', workflow_edit: '精确修改分析文件', workflow_run: '运行固定脚本' }[event.name];
          if (label) this.progress(task, run, 'tool', `${label}：${event.phase === 'start' ? '开始' : event.status === 'completed' ? '完成' : '未完成'}。`);
        } else if (event.type === 'retry') {
          // Retry claim emits the next model event first; restore only that failed attempt's message for rollback.
          if (!current && previous && Number.isSafeInteger(event.rollbackTextChars) && event.rollbackTextChars > 0) { current = previous; previous = null; }
          if (current && Number.isSafeInteger(event.rollbackTextChars) && event.rollbackTextChars > 0) setText(current.content.slice(0, Math.max(0, current.content.length - event.rollbackTextChars)), 'streaming');
          flush(); this.progress(task, run, 'retry', '模型请求重试；已撤回失败尝试的公开片段。');
        } else if (event.type === 'compaction') this.progress(task, run, 'compaction', event.phase === 'start' ? '正在整理本次上下文。' : event.phase === 'end' ? '上下文整理完成。' : '上下文整理未完成。');
      },
      complete: text => { if (typeof text === 'string' && (text || current)) { setText(text, 'completed'); flush(); } },
      finish: status => { if (current?.status === 'streaming') seal(status); else flush(); },
      dispose: () => { clearTimeout(timer); timer = null; },
    };
  }
  publish(task, run, files, parents, preparedRole = null) {
    const bytes = Object.values(files).reduce((n, v) => n + Buffer.byteLength(v), 0);
    this.store.expire(task);
    if (this.store.usedBytes(task) + bytes > WORKFLOW_LIMITS.maxTaskBytes) workflowFail('workflowInvalidInput', '任务文件总容量不足，未登记部分正式报告。', 413);
    const artifacts = Object.entries(files).map(([name, content]) => this.store.add(task, { name, content, role: name === 'prepared.json' ? preparedRole : roles[name] ?? name.replace(/\.tsv$/, ''), producerRunId: run.id, parentIds: parents }));
    this.progress(task, run, 'output', '已保存实际生成的文件。', artifacts.length, artifacts.length, 'output', { artifactIds: artifacts.map(a => a.id) }); return artifacts;
  }
  async execute(task, run, selected, instruction, artifactId, state) {
    const { budget } = state; let invalidArtifact = null;
    state.stream = this.publicStream(task, run, artifactId, state);
    try {
      budget.check(); run.status = 'running'; this.progress(task, run, 'running', '开始执行。', null, null, 'status');
      const model = async (files, requiredIds, runScript) => {
        const result = await runWorkflowModel({ step: run.stepId, files, requiredIds, runScript, methodText: state.skill?.text, runContext: run.stepId === 'chat' ? this.recentStageReceipts(task, artifactId) : [], selected, runner: this.runner, cwd: this.store.folder(task.id), sessionId: task.sessionId, budget, instruction, history: task.messages.filter(m => m.runId !== run.id && (!m.status || m.status === 'completed')).map(({ role, content }) => ({ role, content })), onProgress: (...args) => this.progress(task, run, ...args), onEvent: event => {
        state.stream.event(event);
        if (['model', 'tool', 'retry', 'compaction'].includes(event.type)) this.runs.append(task.sessionId, run.agentRunId, event);
      }, onDraft: output => {
        if (state.expired) return; // Do not recreate attachment content from an expired run's in-memory draft.
        invalidArtifact = this.store.add(task, { name: run.stepId === 'select' ? 'decisions.json' : 'analysis-draft.json', role: run.stepId === 'select' ? 'decisions' : 'analysis_draft', content: typeof output === 'string' ? output : JSON.stringify(output, null, 2), producerRunId: run.id, parentIds: files.map(f => f.id), status: 'invalid' });
        this.store.save(task);
      }, onReceipt: receipt => { run.modelReceipt = receipt; this.store.save(task); } });
        state.stream.complete(result.text); return result;
      };
      if (run.stepId === 'chat') {
        const result = await model(run.inputArtifactIds.map(id => fileView(this.store, task, id)), artifactId ? [artifactId] : []);
        workflowText(result.text, 200000);
        this.progress(task, run, 'message', '任务解释已保存；未重跑或修改模板。');
      } else {
        this.progress(task, run, 'prepare', '固定脚本准备输入，保留完整来源。');
        const input = run.stepId === 'select' ? { 'questions.json': this.store.content(task, task.inputRefs.questions) } : { 'market.json': this.store.content(task, task.inputRefs.market), ...(task.inputRefs.own ? { 'own.json': this.store.content(task, task.inputRefs.own) } : {}) };
        const preparedFiles = await this.executor.execute(`${run.stepId}-prepare`, input, budget.signal); budget.check();
        const preparedArtifact = this.publish(task, run, preparedFiles, run.inputArtifactIds, run.stepId === 'select' ? 'prepared_questions' : 'prepared_answers').find(a => a.name === 'prepared.json');
        const files = [fileView(this.store, task, preparedArtifact.id)];
        const review = task.artifacts.find(a => a.producerRunId === run.id && a.name === 'review.md');
        if (review) files.push(fileView(this.store, task, review.id));
        const requiredIds = [preparedArtifact.id];
        if (run.stepId === 'report' && task.questionSetArtifactId) { files.push({ ...fileView(this.store, task, task.questionSetArtifactId), name: 'question-set.json' }); requiredIds.push(task.questionSetArtifactId); }
        let draft = null;
        const runScript = async ({ action, content }) => {
          budget.check();
          const scriptInput = { 'prepared.json': this.store.content(task, preparedArtifact.id), [run.stepId === 'select' ? 'decisions.json' : 'analysis.json']: content, ...(run.stepId === 'report' && task.questionSetArtifactId ? { 'question-set.json': this.store.content(task, task.questionSetArtifactId) } : {}) };
          try {
            if (run.stepId === 'report') {
              const checked = await this.executor.execute('report-check', scriptInput, budget.signal); budget.check();
              let receipt; try { receipt = JSON.parse(checked['validation.json']); } catch { workflowFail('workflowExecutionFailed', '固定脚本校验回执无法解析。', 500); }
              if (!isObject(receipt) || typeof receipt.valid !== 'boolean' || !Array.isArray(receipt.issues) || receipt.issues.length > 50 || !Number.isSafeInteger(receipt.errorCount) || receipt.errorCount < receipt.issues.length || (receipt.valid ? receipt.errorCount !== 0 || receipt.issues.length !== 0 : !receipt.issues.length) || receipt.issues.some(x => !isObject(x) || typeof x.path !== 'string' || !/^analysis(?:[.a-z_\d/\[\]]{0,200})$/.test(x.path) || x.code !== 'reportContractInvalid' || typeof x.message !== 'string' || !x.message.length || x.message.length > 500)) workflowFail('workflowExecutionFailed', '固定脚本校验回执无效。', 500);
              if (!receipt.valid || action === 'check') return receipt;
            }
            const outputs = await this.executor.execute(`${run.stepId}-finish`, scriptInput, budget.signal); budget.check();
            if (run.stepId === 'select') {
              draft = questionDraft(task, JSON.parse(preparedFiles['prepared.json']), JSON.parse(outputs['selection.json']), JSON.parse(content));
              if (action === 'finish') outputs['question-set.json'] = JSON.stringify(draft, null, 2);
            }
            return { valid: true, issues: [], errorCount: 0, ...(action === 'finish' ? { files: outputs } : {}) };
          } catch (error) {
            budget.check();
            if (!(error instanceof AgentError) || error.code !== 'workflowOutputInvalid') throw error;
            return { valid: false, issues: [{ path: run.stepId === 'select' ? 'decisions' : 'analysis', code: 'reportContractInvalid', message: error.message }], errorCount: 1 };
          }
        };
        const result = await model(files, requiredIds, runScript); budget.check();
        if (!invalidArtifact || !isObject(result.files)) workflowFail('workflowOutputInvalid', '分析文件或实际脚本成果不存在，未完成。', 422);
        invalidArtifact.status = 'ready';
        const artifacts = this.publish(task, run, result.files, [preparedArtifact.id, invalidArtifact.id, ...run.inputArtifactIds]);
        if (draft) {
          const q = artifacts.find(a => a.name === 'question-set.json'); q.role = 'question_set'; q.version = Number(draft.question_set_version);
          task.questionSetArtifactId = q.id; task.revision++;
          if (task.steps[2].latestRunId) { task.steps[2].status = 'stale'; task.steps[2].note = '采集题集已更新，历史报告保留。'; }
        }
      }
      budget.check(); this.finish(task, run, 'completed', null);
    } catch (caught) {
      let error = caught instanceof AgentError ? { code: caught.code, message: caught.message } : { code: 'workflowExecutionFailed', message: '工作流执行失败；原始异常未回显，已存文件保留。' };
      const status = state.expired || state.streamError ? 'failed' : state.shuttingDown ? 'interrupted' : state.controller.signal.aborted ? 'cancelled' : 'failed';
      if (budget.issue) error = budget.issue;
      if (status === 'cancelled') error = { code: 'workflowCancelled', message: '工作流已停止，已完成文件保留；未自动重跑。' };
      if (status === 'interrupted') error = { code: 'workflowInterrupted', message: '服务退出中断运行，未自动续跑。' };
      if (state.expired) error = { code: 'workflowArtifactExpired', message: '本轮输入已满72小时，文件已清除并停止运行；请重新上传后明确执行。' };
      else if (state.streamError) error = { code: 'workflowExecutionFailed', message: '公开回复保存失败，本次运行已停止。' };
      this.finish(task, run, status, error);
    }
  }
  finish(task, run, status, error) {
    this.running.get(task.id)?.stream?.finish(status);
    run.status = status; run.error = error; run.endedAt = now(); task.activeRunId = null;
    const step = task.steps.find(s => s.id === run.stepId); if (step) { step.status = status; step.note = error?.message ?? null; }
    this.store.event(task, run, error ? 'error' : 'status', status, error?.message ?? (run.stepId === 'select' ? '选题完成；请编辑确认题集，再外部采集。' : '运行完成。'));
    this.store.refresh(task);
    this.runs.finish(task.sessionId, run.agentRunId, status, error, { workflowTaskId: task.id, workflowRunId: run.id, outputArtifactIds: run.outputArtifactIds });
    this.tasks.update(run.agentTaskId, t => { t.status = status; t.latestRunId = run.agentRunId; t.runs.push({ id: run.agentRunId, status, outputArtifactIds: [...run.outputArtifactIds], endedAt: run.endedAt }); });
    this.store.save(task);
  }
  cancel(id, runId, input) {
    if (input?.confirmed !== true) workflowFail('workflowInvalidInput', '请明确确认停止。');
    const task = this.store.get(id), run = task.runs.find(r => r.id === runId);
    if (!run) workflowFail('workflowNotFound', '运行不属于此任务。', 404);
    if (!terminalRun(run.status)) {
      const state = this.running.get(id);
      if (!state || task.activeRunId !== runId) workflowFail('workflowConflict', '运行已变化，请重新读取。', 409);
      state.controller.abort();
    }
    return { task: this.store.view(task), run };
  }
  async close() { clearInterval(this.cleanupTimer); const states = [...this.running.values()]; for (const state of states) { state.shuttingDown = true; state.controller.abort(); } await Promise.allSettled(states.map(s => s.promise)); }
}

export async function workflowRoutes({ pathname, method, req, res, body, json, workflows }) {
  const base = '/api/agent/workflows'; if (!pathname.startsWith(base + '/')) return false;
  if (method === 'GET' && pathname === base + '/templates') { json(res, 200, workflows.templates()); return true; }
  if (pathname === base + '/tasks') {
    if (method === 'GET') { json(res, 200, { items: workflows.store.list() }); return true; }
    if (method === 'POST') { json(res, 201, { task: workflows.store.create(await body(req)) }); return true; }
  }
  const route = /^\/api\/agent\/workflows\/tasks\/([^/]+)(?:\/(files|inputs|question-set|runs|events|chat)(?:\/([^/]+)(?:\/(download|cancel))?)?)?$/.exec(pathname);
  if (!route) return false;
  const [, id, action, child, verb] = route;
  if (!action && method === 'GET') json(res, 200, { task: workflows.get(id) });
  else if (!action && method === 'PATCH') json(res, 200, { task: workflows.store.patch(id, await body(req)) });
  else if (action === 'files' && !child && method === 'POST') json(res, 201, workflows.store.upload(id, await body(req, 12 * 1024 * 1024)));
  else if (action === 'files' && child && !verb && method === 'DELETE') json(res, 200, { task: workflows.store.deleteFile(id, child, await body(req)) });
  else if (action === 'files' && child && method === 'GET' && (!verb || verb === 'download')) {
    const value = workflows.store.read(id, child, verb !== 'download');
    if (!verb) json(res, 200, value);
    else { res.writeHead(200, { 'Content-Type': value.artifact.mediaType + '; charset=utf-8', 'Content-Disposition': `attachment; filename="workflow-file"; filename*=UTF-8''${encodeURIComponent(value.artifact.name).replace(/'/g, '%27')}`, 'Content-Length': Buffer.byteLength(value.content), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }); res.end(value.content); }
  }
  else if (action === 'inputs' && !child && method === 'PUT') json(res, 200, { task: workflows.store.bind(id, await body(req)) });
  else if (action === 'question-set' && !child && method === 'PUT') json(res, 200, workflows.store.questionSet(id, await body(req)));
  else if (action === 'runs' && !child && method === 'POST') json(res, 202, workflows.start(id, await body(req)));
  else if (action === 'runs' && child && verb === 'cancel' && method === 'POST') json(res, 200, workflows.cancel(id, child, await body(req)));
  else if (action === 'chat' && !child && method === 'POST') json(res, 202, workflows.start(id, await body(req), true));
  else if (action === 'events' && !child && method === 'GET') json(res, 200, workflows.store.events(id, Number(new URL(req.url, 'http://127.0.0.1').searchParams.get('after') ?? '0')));
  else return false;
  return true;
}
