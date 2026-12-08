import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, mkdirSync, writeFileSync, readFileSync, rmSync, lstatSync } from 'node:fs';
import { readJson, writeJson } from './storage.mjs';
import { AgentError } from './errors.mjs';
import { WORKFLOW_LIMITS } from './workflow-executor.mjs';

export const workflowFail = (code, message, status = 400) => { throw new AgentError(status, code, message); };
export const now = () => new Date().toISOString();
export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const WORKFLOW_RETENTION_MS = 72 * 60 * 60 * 1000;
export function workflowText(value, max, empty = false) {
  if (typeof value !== 'string' || value.length > max || (!empty && !value.trim())) workflowFail('workflowInvalidInput', '文字为空或超过支持长度。');
  return value;
}
export const TEMPLATE = Object.freeze({
  id: 'alexa-research', version: 1, title: 'Alexa 两阶段调研', description: '推荐问题归类与双语 Top5 → 外部采集 → 市场/自身问答洞察与完整报告。',
  inputRoles: [
    { role: 'questions', label: '推荐问题 JSON', requiredFor: 'select', optional: false },
    { role: 'market', label: '市场回答 JSON', requiredFor: 'report', optional: false },
    { role: 'own', label: '自身回答 JSON', requiredFor: 'report', optional: true },
  ],
  steps: [
    { id: 'select', title: '共性选题', kind: 'analysis', description: '完整归类、确定性 ASIN 并集计数和双语题单。' },
    { id: 'answers', title: '上传采集回答', kind: 'upload', description: '等待外部采集；市场必需，自身可选，不启动采集。' },
    { id: 'report', title: '洞察与完整报告', kind: 'analysis', description: '逐条审核、十三维报告、精确引用与矩阵。' },
  ], outputRoles: ['top5_original', 'top5_zh', 'question_set', 'report_md', 'report_html', 'coverage', 'analysis'],
});
export class WorkflowStore {
  constructor(directory, { clock = Date.now } = {}) { this.root = join(directory, 'workflows'); this.clock = clock; this.active = new Map(); }
  folder(id) { if (typeof id !== 'string' || !idPattern.test(id)) workflowFail('workflowNotFound', '工作流任务不存在。', 404); return join(this.root, id); }
  ids() { return existsSync(this.root) ? readdirSync(this.root).filter(id => idPattern.test(id) && lstatSync(this.folder(id)).isDirectory() && !lstatSync(this.folder(id)).isSymbolicLink()) : []; }
  get(id) {
    const folder = this.folder(id), task = this.active.get(id) ?? readJson(join(folder, 'task.json'), null);
    if (!task) workflowFail('workflowNotFound', '工作流任务不存在。', 404);
    this.expire(task); return task;
  }
  expire(task) {
    const time = this.clock(); let changed = false;
    for (const artifact of task.artifacts) {
      const expiresAt = new Date(Date.parse(artifact.createdAt) + WORKFLOW_RETENTION_MS).toISOString();
      if (artifact.expiresAt !== expiresAt || artifact.expiredAt === undefined) { artifact.expiresAt = expiresAt; artifact.expiredAt ??= null; changed = true; }
      if (artifact.status !== 'expired' && Date.parse(expiresAt) <= time) {
        rmSync(join(this.folder(task.id), 'files', artifact.id), { force: true });
        artifact.status = 'expired'; artifact.expiredAt = new Date(time).toISOString(); changed = true;
      }
    }
    if (changed) this.save(task);
  }
  cleanup() {
    for (const id of this.ids()) {
      const task = this.get(id), folder = join(this.folder(id), 'files');
      // A crash between writing a file and saving its metadata must not leave an immortal copy.
      if (!existsSync(folder)) continue;
      const registered = new Set(task.artifacts.map(a => a.id));
      for (const name of readdirSync(folder)) {
        if (!idPattern.test(name) || registered.has(name)) continue;
        const path = join(folder, name), info = lstatSync(path);
        if (info.isFile() && !info.isSymbolicLink() && info.mtimeMs + WORKFLOW_RETENTION_MS <= this.clock()) rmSync(path);
      }
    }
  }
  usedBytes(task) { return task.artifacts.reduce((sum, a) => sum + (a.status === 'expired' ? 0 : a.bytes), 0); }
  save(task) { task.updatedAt = now(); writeJson(join(this.folder(task.id), 'task.json'), task); return task; }
  view(task) { const { events, requests, ...dto } = structuredClone(task); return dto; }
  list() {
    return this.ids().map(id => this.get(id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(task => Object.fromEntries(['id', 'templateId', 'templateVersion', 'title', 'revision', 'status', 'phase', 'createdAt', 'updatedAt', 'activeRunId'].map(key => [key, task[key]])));
  }
  create(input) {
    if (input?.templateId !== TEMPLATE.id || input.templateVersion !== TEMPLATE.version) workflowFail('workflowInvalidInput', '工作流模板或版本不存在。');
    const task = { id: randomUUID(), templateId: TEMPLATE.id, templateVersion: TEMPLATE.version, title: workflowText(input.title, 160).trim(), revision: 1, status: 'waiting', phase: 'select', createdAt: now(), updatedAt: now(), activeRunId: null, sessionId: null, selection: null, inputRefs: { questions: null, market: null, own: null }, questionSetArtifactId: null, steps: TEMPLATE.steps.map(s => ({ id: s.id, title: s.title, kind: s.kind, status: s.id === 'select' ? 'waiting' : 'pending', latestRunId: null, note: null })), artifacts: [], runs: [], messages: [], events: [], requests: [] };
    return this.view(this.save(task));
  }
  editable(task, revision, allowArchived = false) {
    if (task.revision !== revision) workflowFail('workflowConflict', '任务输入或配置已变化，请重新读取；未覆盖草稿。', 409);
    if (task.activeRunId) workflowFail('workflowBusy', '任务正在运行，请先停止或等待完成。', 409);
    if (task.status === 'archived' && !allowArchived) workflowFail('workflowConflict', '请先取消归档再修改或运行。', 409);
  }
  patch(id, input) {
    const task = this.get(id); this.editable(task, input?.revision, true);
    if (Object.hasOwn(input, 'questionSetArtifactId')) {
      if (input.questionSetArtifactId !== null) workflowFail('workflowInvalidInput', '此操作只允许明确解除题集绑定，不能替换为其他文件。');
      this.editable(task, input.revision);
      if (task.questionSetArtifactId) {
        const previous = task.questionSetArtifactId;
        task.questionSetArtifactId = null; this.stale(task, ['question_set']);
        this.event(task, null, 'input', 'question-set', '用户已解除题集绑定；历史记录保留，后续仅按已上传问答分析，不据此认定共同题严格可比。', null, null, { artifactIds: [previous] });
      }
    }
    if (input.title !== undefined) task.title = workflowText(input.title, 160).trim();
    if (input.archived !== undefined) { if (typeof input.archived !== 'boolean') workflowFail('workflowInvalidInput', '归档值无效。'); task.status = input.archived ? 'archived' : 'waiting'; }
    task.revision++; this.refresh(task); return this.view(this.save(task));
  }
  deleteFile(id, artifactId, input) {
    if (input?.confirmed !== true) workflowFail('workflowInvalidInput', '请明确确认永久删除附件。');
    const task = this.get(id); this.editable(task, input.revision, true);
    const artifact = this.artifact(task, artifactId);
    if (artifact.status === 'expired') return this.view(task);
    // Use only the server-generated task-owned ID. History metadata and other artifacts are retained.
    if (!idPattern.test(artifact.id)) workflowFail('workflowInvalidInput', '附件标识无效。');
    rmSync(join(this.folder(task.id), 'files', artifact.id), { force: true });
    artifact.status = 'expired'; artifact.expiredAt = new Date(this.clock()).toISOString(); artifact.deletedAt = artifact.expiredAt;
    let affected = false;
    for (const role of ['questions','market','own']) if (task.inputRefs[role] === artifactId) { task.inputRefs[role] = null; affected = true; if (role === 'questions') { task.steps[0].status='stale'; task.steps[0].note='绑定的推荐问题已手动删除。'; } }
    if (task.questionSetArtifactId === artifactId) { task.questionSetArtifactId=null; affected=true; }
    if (affected || ['report_md','report_html'].includes(artifact.role)) { task.steps[2].status=task.steps[2].latestRunId?'stale':'pending';task.steps[2].note='附件已手动删除；未自动重跑或删除其他成果。'; }
    task.revision++; this.event(task,null,'input','files',`已手动删除附件：${artifact.name}；正文不可恢复，历史记录保留。`,null,null,{artifactIds:[artifactId]});
    this.refresh(task);return this.view(this.save(task));
  }
  artifact(task, id) { const artifact = task.artifacts.find(a => a.id === id); if (!artifact) workflowFail('workflowNotFound', '文件不属于当前任务或不存在。', 404); return artifact; }
  available(task, id) {
    this.expire(task); const artifact = this.artifact(task, id);
    if (artifact.status === 'expired') workflowFail('workflowArtifactExpired', artifact.deletedAt ? '附件已手动删除，无法预览、下载或使用。' : '附件已满72小时并已清除；请重新上传或显式重新生成。', 410);
    return artifact;
  }
  content(task, id) { this.available(task, id); return readFileSync(join(this.folder(task.id), 'files', id), 'utf8'); }
  read(id, artifactId, preview = true) {
    const task = this.get(id), artifact = this.artifact(task, artifactId), full = this.content(task, artifactId);
    return { artifact, content: preview ? full.slice(0, WORKFLOW_LIMITS.maxPreviewChars) : full, truncated: preview && full.length > WORKFLOW_LIMITS.maxPreviewChars, totalChars: full.length };
  }
  add(task, { role, name, content, producerRunId = null, parentIds = [], status = 'ready', frozen = false }) {
    const bytes = Buffer.byteLength(content);
    this.expire(task);
    if (this.usedBytes(task) + bytes > WORKFLOW_LIMITS.maxTaskBytes) workflowFail('workflowInvalidInput', '任务文件总容量已达上限；未到期文件未删除。', 413);
    if (parentIds.some(id => !task.artifacts.some(a => a.id === id))) workflowFail('workflowInvalidInput', '文件来源不属于当前任务。');
    const mediaType = name.endsWith('.json') ? 'application/json' : name.endsWith('.html') ? 'text/html' : name.endsWith('.md') ? 'text/markdown' : name.endsWith('.tsv') ? 'text/tab-separated-values' : 'text/plain';
    const createdAt = new Date(this.clock()).toISOString();
    const artifact = { id: randomUUID(), role, name, mediaType, bytes, version: task.artifacts.filter(a => a.role === role).length + 1, createdAt, expiresAt: new Date(this.clock() + WORKFLOW_RETENTION_MS).toISOString(), expiredAt: null, producerRunId, parentIds: [...parentIds], status, frozen };
    const folder = join(this.folder(task.id), 'files'); mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, artifact.id), content, { flag: 'wx', mode: 0o600 });
    task.artifacts.push(artifact);
    if (producerRunId) task.runs.find(r => r.id === producerRunId).outputArtifactIds.push(artifact.id);
    return artifact;
  }
  stale(task, roles) {
    for (const step of task.steps) if ((step.id === 'select' && roles.includes('questions')) || step.id === 'report') {
      step.status = step.latestRunId ? 'stale' : 'pending'; step.note = step.latestRunId ? '输入或题集已变化，历史成果保留；需要显式重跑。' : null;
    }
    if (roles.includes('questions')) task.questionSetArtifactId = null;
    task.status = 'waiting'; this.refresh(task);
  }
  refresh(task) {
    if (task.status === 'archived') return;
    const select = task.steps[0], answers = task.steps[1], report = task.steps[2];
    if (['pending', 'waiting', 'ready', 'skipped'].includes(select.status)) select.status = task.inputRefs.questions ? 'ready' : task.inputRefs.market ? 'skipped' : 'waiting';
    answers.status = task.inputRefs.market ? 'completed' : 'waiting';
    answers.note = task.inputRefs.market ? (task.inputRefs.own ? '市场与自身回答已绑定。' : '仅市场回答；自身可后续补充。') : '等待用户外部采集并上传市场回答。';
    if (['pending', 'ready', 'waiting'].includes(report.status)) report.status = task.inputRefs.market ? 'ready' : 'pending';
    task.phase = task.activeRunId ? (task.runs.find(r => r.id === task.activeRunId)?.stepId === 'select' ? 'select' : 'report') : task.inputRefs.market ? 'report' : select.status === 'completed' ? 'answers' : 'select';
    task.status = task.activeRunId ? 'active' : report.status === 'completed' ? 'completed' : 'waiting';
  }
  upload(id, input) {
    const task = this.get(id); this.editable(task, input?.revision);
    if (!['questions', 'market', 'own'].includes(input.role)) workflowFail('workflowInvalidInput', '输入角色无效。');
    const name = workflowText(input.name, 180);
    if (/[\\/\x00-\x1f]/.test(name) || !name.toLowerCase().endsWith('.json')) workflowFail('workflowInvalidInput', '仅接受不带路径的 JSON 文件名。');
    if (typeof input.content !== 'string' || Buffer.byteLength(input.content) > WORKFLOW_LIMITS.maxInputBytes) workflowFail('workflowInvalidInput', 'JSON 文件超过 8 MiB 上限。', 413);
    let value; try { value = JSON.parse(input.content.replace(/^\uFEFF/, '')); } catch { workflowFail('workflowInvalidInput', '文件不是有效 JSON；未回显原始内容。'); }
    if (!Array.isArray(value) && !isObject(value)) workflowFail('workflowInvalidInput', 'JSON 输入需要数组或记录对象。');
    const artifact = this.add(task, { role: input.role, name, content: input.content });
    task.inputRefs[input.role] = artifact.id; this.stale(task, [input.role]); task.revision++;
    this.event(task, null, 'input', input.role === 'questions' ? 'select' : 'answers', `已上传并绑定：${name}；仅保存文件，尚未调用模型。`, null, null, { artifactIds: [artifact.id] });
    return { task: this.view(this.save(task)), artifact };
  }
  bind(id, input) {
    const task = this.get(id); this.editable(task, input?.revision);
    if (!isObject(input.bindings) || Object.keys(input.bindings).some(k => !Object.hasOwn(task.inputRefs, k))) workflowFail('workflowInvalidInput', '输入绑定无效。');
    for (const [role, ref] of Object.entries(input.bindings)) if (ref !== null && this.available(task, ref).role !== role) workflowFail('workflowInvalidInput', '文件角色不匹配。');
    Object.assign(task.inputRefs, input.bindings); this.stale(task, Object.keys(input.bindings)); task.revision++;
    this.event(task, null, 'input', 'bindings', '已更新输入绑定；未启动模型或采集。', null, null, { artifactIds: Object.values(input.bindings).filter(Boolean) });
    return this.view(this.save(task));
  }
  questionSet(id, input) {
    const task = this.get(id); this.editable(task, input?.revision);
    const plan = structuredClone(input.content);
    if (!isObject(plan) || !Array.isArray(plan.questions) || typeof input.frozen !== 'boolean' || Buffer.byteLength(JSON.stringify(plan)) > 200000) workflowFail('workflowInvalidInput', '题集需要有界 JSON 对象与 questions 数组。');
    if (plan.questions.some(q => !isObject(q) || !['common', 'supplementary'].includes(q.question_kind) || !['top5', 'core', 'additional'].includes(q.origin))) workflowFail('workflowInvalidInput', '题目类型或来源无效。');
    const previous = task.questionSetArtifactId ? JSON.parse(this.content(task, task.questionSetArtifactId)) : null;
    const original = (previous?.questions ?? []).filter(q => q.origin === 'top5');
    for (const q of original) if (!plan.questions.some(n => n.origin === 'top5' && n.source_cluster_id === q.source_cluster_id && n.source_question === q.source_question)) workflowFail('workflowInvalidInput', '必须保留全部 Top5 原题及来源映射；采集题请另改 collection_question。');
    const ids = new Set();
    for (const q of plan.questions) {
      workflowText(q.question_id, 160); if (ids.has(q.question_id)) workflowFail('workflowInvalidInput', '题目 ID 重复。'); ids.add(q.question_id);
      if (q.origin === 'top5' && !original.some(o => o.source_cluster_id === q.source_cluster_id && o.source_question === q.source_question)) workflowFail('workflowInvalidInput', '不能伪造 Top5 原题来源。');
      if (q.origin !== 'top5' && q.source_question != null) workflowFail('workflowInvalidInput', '新拟问题不能冒充原文。');
      if (input.frozen) { workflowText(q.collection_question, 8000); workflowText(q.conditions, 2000); if (q.origin === 'top5' && q.collection_question !== q.source_question) workflowText(q.rewrite_note, 2000); }
    }
    if (input.frozen && !plan.questions.length) workflowFail('workflowInvalidInput', '空题集不能冻结。');
    const version = task.artifacts.filter(a => a.role === 'question_set').length + 1;
    Object.assign(plan, { schema_version: 1, question_set_id: previous?.question_set_id ?? task.id, question_set_version: String(version), status: input.frozen ? 'frozen' : 'draft' });
    const artifact = this.add(task, { role: 'question_set', name: 'question-set.json', content: JSON.stringify(plan, null, 2), frozen: input.frozen, parentIds: task.questionSetArtifactId ? [task.questionSetArtifactId] : [] });
    task.questionSetArtifactId = artifact.id; this.stale(task, ['question_set']); task.revision++;
    this.event(task, null, 'input', 'question-set', input.frozen ? '采集题集已冻结为新版本；等待用户外部采集。' : '采集题集草稿已保存为新版本。', null, null, { artifactIds: [artifact.id] });
    return { task: this.view(this.save(task)), artifact };
  }
  event(task, run, kind, phase, message, completed = null, total = null, refs = {}) {
    if (task.events.length >= 20000 && !['error', 'status'].includes(kind)) workflowFail('workflowExecutionFailed', '任务事件容量已达上限。', 500);
    const event = { sequence: task.events.length + 1, runId: run?.id ?? null, stepId: run?.stepId ?? (phase === 'select' || phase === 'question-set' ? 'select' : 'answers'), kind, phase, message, completed, total, createdAt: now(), ...refs };
    task.events.push(event);
    if (run && kind !== 'message') { run.phase = phase; run.progress = { message, completed, total }; }
    return event;
  }
  message(task, run, role, content, artifactId = null, status = 'completed') {
    const message = { id: randomUUID(), role, content, createdAt: now(), runId: run.id, artifactId, status };
    task.messages.push(message);
    this.event(task, run, 'message', 'message', role === 'user' ? '已确认本次指令。' : 'Agent公开回复已更新。', null, null, { messageId: message.id, artifactIds: role === 'user' ? [...run.inputArtifactIds] : artifactId ? [artifactId] : [] });
    return message;
  }
  events(id, after = 0) {
    const task = this.get(id);
    if (!Number.isSafeInteger(after) || after < 0 || after > task.events.length) workflowFail('workflowInvalidInput', '事件游标无效。');
    const events = task.events.slice(after, after + 100), next = events.at(-1)?.sequence ?? after;
    return { events, next, hasMore: next < task.events.length };
  }
}
