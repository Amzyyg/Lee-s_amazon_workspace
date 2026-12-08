import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { AgentError, invalid, publicError } from './errors.mjs';
import { ID } from './settings.mjs';
import { readJson, writeJson } from './storage.mjs';
import { runPi } from './pi-runtime.mjs';
import { hasImageHistory, requireImageModel, validateImages } from './images.mjs';
import { businessTools, sameScope } from './business.mjs';
import { compactionInfo, compactionPolicy } from './compaction.mjs';
import { collectAdvertisingAdvice } from './advice.mjs';
import { collectWorkbenchAdvice } from './workbench-advice.mjs';
import { RESEARCH_LIMIT, selectedResearch } from './research.mjs';
import { KnowledgeStore } from './knowledge.mjs';
import { LibraryStore } from './library.mjs';
import { WorkbenchClient } from './workbench-client.mjs';
import { accessMode, validateAccess, workbenchTools } from './workbench-tools.mjs';
import { collectAnalysisGraph } from './analysis.mjs';
import { FolderStore, requireFolder } from './folders.mjs';
import { MethodStore } from './methods.mjs';
import { contextSnapshot, sessionUsage } from './usage.mjs';
import { ProductKnowledgeStore } from './product-knowledge.mjs';
import { workspaceSkillStore } from './skill-packages.mjs';
import { TaskStore } from './tasks.mjs';
import { RunBudget } from './run-budget.mjs';
import { createAssetRuntime, runtimeOptions } from './asset-tools.mjs';
import { effectiveRole } from './roles.mjs';
import { DelegationService } from './delegation.mjs';
import { shape, fail } from './asset-common.mjs';
import { aggregateUsage } from './usage.mjs';
import { WorkspaceStore } from './workspace.mjs';
import { ExecutionRecorder, visibleExecution } from './execution.mjs';
import { createLibraryRuntime } from './library-runtime.mjs';
import { taskContext, writeTaskContext, runtimeKnowledgeRecord } from './task-context.mjs';
import { trace } from './knowledge-context.mjs';
import { RunStore, requestHash, terminalRun, replayRunText } from './runs.mjs';
import { ArtifactStore } from './artifacts.mjs';


// The retry frame counts JS string code units emitted by the failed model attempt; only that suffix is
// removed from an accumulator, never completed steps and never more characters than it holds.
function dropSuffix(text, chars) {
  const count = Number.isFinite(chars) ? Math.min(Math.max(0, Math.trunc(chars)), text.length) : 0;
  return count > 0 ? text.slice(0, text.length - count) : text;
}
export class SessionStore {
  constructor(directory, settings, runner = runPi, businessClient = null, researchClient = null, workbenchClient = new WorkbenchClient(), knowledgeBase = null) {
    this.directory = join(directory, 'sessions');
    this.cwd = directory;
    this.settings = settings;
    this.runner = runner;
    this.running = new Map();
    this.businessClient = businessClient;
    this.researchClient = researchClient;
    this.workbenchClient = workbenchClient;
    this.knowledgeStore = new KnowledgeStore(directory);
    this.libraries = { memories: new LibraryStore(directory, 'memories'), skills: new LibraryStore(directory, 'skills'), roles: new LibraryStore(directory, 'roles') };
    // Folders and versioned methods are metadata/content stores; reading them creates no files and
    // neither one changes tools, scope or data access.
    this.folders = new FolderStore(directory);
    this.methods = new MethodStore(directory);
    this.cards = new ProductKnowledgeStore(directory);
    this.packages = workspaceSkillStore(directory);
    this.tasks = new TaskStore(directory);
    this.runs = new RunStore(directory);
    this.artifacts = new ArtifactStore(directory, this.tasks);
    this.delegation = new DelegationService(this);
    this.workspace = new WorkspaceStore(directory);
    this.knowledgeBase = knowledgeBase;
    this.importing = new Map();
  }
  file(id) {
    if (!ID.test(id)) throw new AgentError(404, 'sessionNotFound', '会话不存在。');
    return join(this.directory, `${id}.json`);
  }
  read(id) {
    const value = readJson(this.file(id), null);
    if (!value) throw new AgentError(404, 'sessionNotFound', '会话不存在。');
    return value;
  }
  saveRecord(record) { writeJson(this.file(record.id), record); }
  taskContext(id) { return { task: taskContext(this, this.read(id)) }; }
  writeTaskContext(id, input, signal) { return writeTaskContext(this, id, input, signal); }
  acceptRequest(id, input) {
    shape(input, ['requestKey', 'text', 'images', 'researchIds', 'knowledgeRefs', 'memoryRefs', 'skillRefs', 'roleRef', 'analysisMethodId', 'analysisMethodVersion', 'runtime', 'rerunOf', 'expectedTaskId']);
    this.read(id);
    const existing = this.runs.find(id, input.requestKey, requestHash(input));
    if (existing) return { run: existing, prepared: null };
    const prepared = this.prepare(id, input.text, input.images, input.researchIds, input.knowledgeRefs, input.memoryRefs, input.skillRefs, input.roleRef, input.analysisMethodId, input.analysisMethodVersion, input.runtime, input.rerunOf);
    if (input.expectedTaskId !== undefined && input.expectedTaskId !== (prepared.record.taskId ?? null)) fail('taskConflict', '提交任务已变化，未开始运行。');
    prepared.taskRevision = prepared.record.taskId ? this.tasks.get(prepared.record.taskId, id).revision ?? 0 : 0;
    const run = this.runs.accept(id, input, prepared); prepared.run = run; prepared.assetRuntime = true;
    return { run, prepared };
  }
  startRun(id, input) {
    const accepted = this.acceptRequest(id, input);
    if (accepted.prepared) {
      const work = this.send(accepted.prepared, () => {});
      work.catch(caught => { const error = publicError(caught); this.runs.finish(id, accepted.run.id, 'failed', { code: error.code, message: error.message }, null); });
    }
    return this.runs.view(this.runs.get(id, accepted.run.id));
  }
  run(id, runId) { this.read(id); return this.runs.view(this.runs.get(id, runId)); }
  runEvents(id, runId, after) { this.read(id); return this.runs.events(id, runId, after); }
  stopRun(id, runId) { this.read(id); const run = this.runs.get(id, runId); if (!terminalRun(run.status)) this.running.get(id)?.abort(); return { ok: true }; }
  recoverRuns() {
    this.runs.recover(run => {
      if (!existsSync(this.file(run.sessionId))) return;
      const record = this.read(run.sessionId), assistant = record.messages.find(message => message.id === run.inputRefs.assistantMessageId);
      if (!assistant) return;
      let changed = false;
      if (assistant.execution?.status === 'running') { Object.assign(assistant, run.checkpoint ?? { text: replayRunText(run), thinking: '', execution: { ...assistant.execution, status: run.status, endedAt: run.endedAt, elapsedMs: null } }); record.state = 'idle'; record.lastError = run.error; record.updatedAt = run.endedAt; changed = true; }
      const taskId = assistant.basis?.taskId ?? run.taskId;
      if (taskId && !(this.tasks.get(taskId, record.id).resultSnapshots ?? []).some(result => result.runId === run.id)) { const result = this.tasks.snapshot(taskId, record.id, { runId: run.id, assistant, record, runStatus: run.status }); assistant.resultRef = { taskId, revision: result.revision }; changed = true; }
      if (changed) this.saveRecord(record);
    });
  }
  view(record) {
    const { entries, evidenceData, researchData, tokenUsage, ...visible } = record;
    const active = this.running.has(record.id) || this.importing.has(record.id);
    const latestUserMessage = [...(record.messages ?? [])].reverse().find(message => message.role === 'user');
    visible.messages = record.messages.map(message => message.execution ? { ...message, execution: visibleExecution(message.execution, active) } : message);
    return { ...visible, taskContext: taskContext(this, record), lastAnalysisMethod: latestUserMessage?.analysisMethod ?? null, folderId: record.folderId ?? null, dataAccess: accessMode(record), businessScope: record.businessScope ?? null, evidence: record.evidence ?? [], research: record.research ?? [], compaction: compactionInfo(entries), usage: this.usage(record), state: active ? 'running' : 'idle', lastError: !active && record.state === 'running' ? { code: 'interrupted', message: '上次请求随服务退出而中断，未自动重放。' } : record.lastError };
  }
  // Token stats are derived from the persisted assistant entries, so no extra call or migration is needed.
  usage(record) {
    return sessionUsage({ entries: record.entries, snapshot: record.tokenUsage ?? null, limits: this.tokenLimits(record) });
  }
  tokenLimits(record) {
    try {
      const selection = record.lastEffectiveSelection ?? record.selection;
      const { model } = this.settings.resolve(selection);
      return { channelId: selection.channelId, modelId: model.id, limit: model.contextWindow, reserve: compactionPolicy(model).reserveTokens };
    } catch { return null; }
  }
  get(id) { return this.view(this.read(id)); }
  list() {
    if (!existsSync(this.directory)) return { sessions: [] };
    const sessions = readdirSync(this.directory).filter(name => name.endsWith('.json') && ID.test(name.slice(0, -5))).map(name => {
      const { messages, evidence, research, ...summary } = this.get(name.slice(0, -5));
      return summary;
    }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { sessions };
  }
  async create(input) {
    const selection = this.settings.resolve(input?.selection ?? this.settings.read().defaultSelection).selection;
    const businessScope = input?.businessScope == null ? null : await this.requireBusiness().validateScope(input.businessScope);
    const dataAccess = validateAccess(input?.dataAccess ?? (businessScope ? 'asin' : 'none'), businessScope);
    const now = new Date().toISOString();
    // An explicit folder reference is checked before the record exists, so an unknown folder never saves.
    const folderId = input?.folderId === undefined || input.folderId === null ? null : requireFolder(this.folders, input.folderId);
    const record = { id: randomUUID(), title: '新对话', selection, businessScope, dataAccess, folderId, state: 'idle', createdAt: now, updatedAt: now, messages: [], entries: [], evidence: [], evidenceData: {}, tokenUsage: null, lastError: null };
    writeJson(this.file(record.id), record);
    return this.view(record);
  }
  async select(id, input) {
    if (this.running.has(id) || this.importing.has(id)) throw new AgentError(409, 'sessionBusy', '会话正在运行或读取资料，请稍后再修改。');
    let record = this.read(id);
    const wantedScope = input?.businessScope === undefined ? record.businessScope ?? null : input.businessScope;
    const scopeChanged = !sameScope(wantedScope, record.businessScope);
    if (scopeChanged && record.messages.length) throw new AgentError(409, 'scopeLocked', '已有消息的经营范围不能更改，请新建会话。');
    const dataAccess = validateAccess(input?.dataAccess ?? (scopeChanged ? (wantedScope ? 'asin' : 'none') : accessMode(record)), wantedScope);
    if (dataAccess !== accessMode(record) && (accessMode(record) === 'asin' && dataAccess === 'workspace' || record.messages.length && !(accessMode(record) === 'none' && dataAccess === 'workspace'))) throw new AgentError(409, 'accessLocked', '已有范围不能转换，请新建会话。');
    if (dataAccess === 'workspace' && accessMode(record) !== 'workspace' && input?.confirmWorkspaceAccess !== true) invalid('请明确确认启用工作台只读数据。');
    const businessScope = scopeChanged && wantedScope !== null ? await this.requireBusiness().validateScope(wantedScope) : wantedScope;
    // Scope validation awaits an API; reread before committing in case another request started.
    record = this.read(id);
    if (this.running.has(id) || this.importing.has(id) || scopeChanged && record.messages.length) throw new AgentError(409, 'sessionBusy', '会话状态已变化，请重新读取。');
    const resolved = this.settings.resolve(input?.selection ?? record.selection);
    requireImageModel(resolved.model, hasImageHistory(record));
    // A measurement belongs to one channel/model; changing either hides the old size until a new measurement.
    if (resolved.selection.channelId !== record.selection.channelId || resolved.selection.modelId !== record.selection.modelId) record.tokenUsage = { ...(record.tokenUsage ?? {}), context: null };
    record.selection = resolved.selection;
    record.businessScope = businessScope;
    record.dataAccess = dataAccess;
    if (scopeChanged) { record.evidence = []; record.evidenceData = {}; }
    record.state = 'idle';
    record.updatedAt = new Date().toISOString();
    writeJson(this.file(id), record);
    return this.view(record);
  }
  /**
   * Rename or move a conversation. This touches metadata only: no model resolution, no business scope
   * API and no change to messages, selection or data access. A manual title is never replaced by the
   * first-message auto title.
   */
  metadata(id, input) {
    if (this.running.has(id) || this.importing.has(id)) throw new AgentError(409, 'sessionBusy', '会话正在运行或读取资料，请稍后再修改。');
    const record = this.read(id);
    if (input === null || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['title', 'folderId'].includes(key))) invalid('只允许修改会话标题或文件夹。');
    if (!Object.hasOwn(input, 'title') && !Object.hasOwn(input, 'folderId')) invalid('请提交要修改的会话标题或文件夹。');
    if (Object.hasOwn(input, 'title')) {
      if (typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 120) invalid('会话标题需为1到120个字符。');
      record.title = input.title.trim();
      record.titleSource = 'manual';
    }
    if (Object.hasOwn(input, 'folderId')) record.folderId = requireFolder(this.folders, input.folderId);
    record.updatedAt = new Date().toISOString();
    writeJson(this.file(id), record);
    return this.view(record);
  }
  feedback(id, messageId, input) {
    if (this.running.has(id) || this.importing.has(id)) throw new AgentError(409, 'sessionBusy', '会话运行中，不能修改反馈。');
    shape(input, ['rating', 'note', 'expectedUpdatedAt']);
    if (![null, 'helpful', 'unhelpful'].includes(input.rating) || typeof input.note !== 'string' || input.note.length > 4000 || (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== null && typeof input.expectedUpdatedAt !== 'string')) invalid('反馈需要有效评价及最多4000字符的说明。');
    const record = this.read(id), message = record.messages.find(item => item.id === messageId && item.role === 'assistant');
    if (!message) throw new AgentError(404, 'messageNotFound', '该回复不属于当前会话。');
    if (Object.hasOwn(input, 'expectedUpdatedAt') && input.expectedUpdatedAt !== (message.feedback?.updatedAt ?? null)) throw new AgentError(409, 'feedbackConflict', '反馈已变化，请重新读取。');
    const updatedAt = new Date(Math.max(Date.now(), Date.parse(message.feedback?.updatedAt ?? '') + 1 || 0)).toISOString();
    message.feedback = { rating: input.rating, note: input.note, updatedAt }; record.updatedAt = updatedAt;
    writeJson(this.file(id), record); return this.view(record);
  }
  archive(id, input) {
    shape(input, []); this.read(id);
    if (this.running.has(id) || this.importing.has(id)) throw new AgentError(409, 'sessionBusy', '会话运行中，不能归档。');
    const root = join(this.cwd, 'session-archive'), target = join(root, `${id}.json`);
    if (existsSync(target)) throw new AgentError(409, 'archiveConflict', '归档已存在，未覆盖原始记录。');
    try { mkdirSync(root, { recursive: true }); renameSync(this.file(id), target); }
    catch { throw new AgentError(503, 'storageWriteFailed', '会话归档失败，未主动删除原始记录。'); }
    return { deleted: true, archived: true };
  }
  requireCapabilities(knowledgeRefs, memoryRefs, skillRefs, options, roleProfile = null) {
    for (const refs of [knowledgeRefs, memoryRefs, skillRefs]) if (!Array.isArray(refs)) invalid('资料引用必须为数组。');
    const preferences = this.workspace.read();
    if (!preferences.knowledgeEnabled && (knowledgeRefs.length || memoryRefs.length)) throw new AgentError(409, 'knowledgeDisabled', '请先开启知识能力，再选择资料；关闭不会抹除历史上下文。');
    if ((!preferences.skillsEnabled || options.mode === 'off') && (skillRefs.length || options.skillRef)) throw new AgentError(409, 'skillUnavailable', 'Skills已关闭，不能发送选定能力。');
    if (roleProfile?.agent && skillRefs.length) throw new AgentError(409, 'skillUnavailable', '配置角色只能使用其挂载的目录Skill，不能绕过白名单附加文字Skill。');
    return preferences;
  }
  requireBusiness() {
    if (!this.businessClient) throw new AgentError(503, 'businessUnavailable', '经营查询连接未配置。');
    return this.businessClient;
  }
  evidence(id, evidenceId) {
    const record = this.read(id);
    const reference = record.evidence?.find(item => item.id === evidenceId);
    if (!reference || !record.evidenceData?.[evidenceId]) throw new AgentError(404, 'evidenceNotFound', '该证据不属于当前会话或不存在。');
    return { reference, data: record.evidenceData[evidenceId] };
  }
  requireResearch() {
    if (!this.researchClient) throw new AgentError(503, 'researchUnavailable', '已存研究资料连接未配置。');
    return this.researchClient;
  }
  research(id, researchId) {
    const record = this.read(id);
    const reference = record.research?.find(item => item.id === researchId);
    if (!reference || !Object.hasOwn(record.researchData ?? {}, researchId)) throw new AgentError(404, 'researchNotFound', '资料不属于当前会话或不存在。');
    return { reference, data: record.researchData[researchId] };
  }
  async attachResearch(id, input, signal) {
    if (this.running.has(id) || this.importing.has(id)) throw new AgentError(409, 'sessionBusy', '会话正在运行或读取资料，请稍后再附加。');
    const record = this.read(id);
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    this.importing.set(id, controller);
    try {
      const item = await this.requireResearch().snapshot(input, controller.signal);
      if (controller.signal.aborted) throw new AgentError(409, 'researchCancelled', '资料读取已取消，未保存或发送模型。');
      const duplicate = (record.research ?? []).some(ref => ref.projectId === item.reference.projectId && ref.siteCode === item.reference.siteCode && ref.date === item.reference.date && JSON.stringify(record.researchData?.[ref.id]) === JSON.stringify(item.data));
      if (!duplicate) {
        if ((record.research?.length ?? 0) >= RESEARCH_LIMIT) throw new AgentError(409, 'researchLimit', '本会话最多保存20份资料，请新建会话。');
        record.research ??= []; record.researchData ??= {};
        record.research.push(item.reference); record.researchData[item.reference.id] = item.data;
        record.updatedAt = new Date().toISOString();
        writeJson(this.file(id), record);
      }
      this.importing.delete(id);
      return this.view(record);
    } finally { this.importing.delete(id); signal?.removeEventListener('abort', abort); }
  }
  knowledge(id) { return this.knowledgeStore.list(this.read(id).businessScope); }
  writeKnowledge(id, input, knowledgeId = null, action = 'edit') {
    if (this.running.has(id) || this.importing.has(id)) throw new AgentError(409, 'sessionBusy', '会话正在运行或读取资料，请稍后维护知识。');
    const scope = this.read(id).businessScope;
    return knowledgeId === null ? this.knowledgeStore.create(scope, input) : this.knowledgeStore.mutate(scope, knowledgeId, input, action);
  }
  library(collection) {
    if (!Object.hasOwn(this.libraries, collection)) invalid('未知资料类型。');
    return this.libraries[collection];
  }
  writeLibrary(collection, input, resourceId = null, action = 'edit') {
    if (collection === 'roles' && action === 'activate') {
      const role = this.libraries.roles.list().items.find(item => item.id === resourceId);
      if (role?.agent) this.validateRole(role);
    }
    const store = this.library(collection);
    if (resourceId !== null) return store.mutate(resourceId, input, action);
    return store.create(input, id => {
      if (this.running.has(id) || this.importing.has(id)) throw new AgentError(409, 'sessionBusy', '会话正在运行或读取资料，请稍后维护记忆。');
      return this.read(id).businessScope;
    });
  }
  /**
   * Resolve the selected method once into an immutable full snapshot for this turn. Prompt text and
   * graph collection both use exactly this object; a later save of the method cannot change them.
   * An optional explicit version keeps older clients selecting the current version unchanged.
   */
  resolveMethod(id, selectedVersion = null) {
    if (id === undefined || id === null) {
      if (selectedVersion !== undefined && selectedVersion !== null) invalid('选择分析方法版本时须同时提供方法ID。');
      return null;
    }
    if (selectedVersion !== undefined && selectedVersion !== null && !(Number.isSafeInteger(selectedVersion) && selectedVersion > 0)) invalid('分析方法版本无效。');
    const method = this.methods.find(id)?.versions.at(-1) ?? null;
    if (!method) invalid('未知分析方法。');
    if (selectedVersion !== undefined && selectedVersion !== null && method.version !== selectedVersion) throw new AgentError(409, 'staleRevision', '分析方法版本已变化，本次未开始；请重新选择当前版本。');
    return structuredClone(method);
  }
  validateRole(role) {
    if (!role?.agent) return;
    if (role.agent.selection) this.settings.resolve(role.agent.selection);
    for (const ref of role.agent.skills) { const item = this.packages.current(ref.id); const release = this.packages.release(ref.id, ref.version); if (!item.enabled || !release.config.runnable) fail('skillUnavailable', '角色挂载的Skill未启用或不可运行。'); }
    for (const guide of role.agent.guides) this.validateGuide(guide);
    for (const id of role.agent.delegates) { if (id === role.id) fail('delegationCycle', '角色不能委派自己。'); if (!this.libraries.roles.list().items.some(item => item.id === id && item.status === 'active' && item.agent)) fail('roleNotConfigured', '子角色须先配置并发布。'); }
  }
  validateGuide(guide) {
    if (guide.kind === 'method') { if (!this.methods.history(guide.id).versions.some(item => item.version === guide.version)) fail('assetNotFound', '指南版本不存在。', 404); }
    else { const resource = this.packages.resource(guide.id, guide.version, guide.resourceId); if (!resource.path.endsWith('.mmd')) fail('invalidInput', '资源指南必须为MMD。', 400); }
  }
  readTools(record, budget, saveEvidence) {
    const mode = validateAccess(accessMode(record), record.businessScope), common = { signal: budget.signal, saveEvidence, budget, maxReads: budget.limits.maxBusinessReads };
    return mode === 'workspace' ? workbenchTools({ client: this.workbenchClient, ...common }) : mode === 'asin' ? businessTools({ client: this.requireBusiness(), scope: Object.freeze({ ...record.businessScope }), priorEvidence: (record.evidence ?? []).map(reference => ({ reference, data: record.evidenceData[reference.id] })), ...common }) : [];
  }
  prepareInvoke(roleId, input) {
    shape(input, ['sessionId', 'version', 'task', 'evidenceIds', 'confirmed']); if (input.confirmed !== true) invalid('需要明确确认子代理调用及模型数据发送。');
    const record = this.read(input.sessionId); if (this.running.has(record.id) || this.importing.has(record.id)) fail('sessionBusy', '会话正在运行。');
    const request = { roleId, version: input.version, task: input.task, evidenceIds: input.evidenceIds };
    const resolved = this.delegation.resolve(record, request); this.validateRole(resolved.role); return { record, request };
  }
  async invokeRole(prepared, emit, outerSignal) {
    const { record, request } = prepared; if (this.running.has(record.id) || this.importing.has(record.id)) fail('sessionBusy', '会话正在运行。');
    const controller = new AbortController(), abort = () => controller.abort(); outerSignal?.addEventListener('abort', abort, { once: true }); if (outerSignal?.aborted) abort();
    const budget = new RunBudget(this.settings.runLimits(), controller.signal); this.running.set(record.id, controller);
    let task;
    try {
      task = this.tasks.begin(record, request.task); record.taskId = task.id; record.state = 'running'; writeJson(this.file(record.id), record); emit({ type: 'start', sessionId: record.id });
      const saveEvidence = item => { record.evidence.push(item.reference); record.evidenceData[item.reference.id] = item.data; this.tasks.update(task.id, value => { value.evidenceIds ??= []; if (!value.evidenceIds.includes(item.reference.id)) value.evidenceIds.push(item.reference.id); }); writeJson(this.file(record.id), record); emit({ type: 'evidence', reference: item.reference }); };
      const parentRole = [...record.messages].reverse().find(message => message.role === 'user')?.roleProfile ?? null;
      await this.delegation.invoke({ record, budget, taskId: task.id, emit: event => { if (event.type !== 'model') emit(event); }, parentRole, effectiveDataAccess: parentRole?.agent?.dataMode === 'evidence' ? 'none' : accessMode(record), options: runtimeOptions({}), saveEvidence }, request, true);
      this.tasks.update(task.id, item => { item.status = budget.issue || budget.signal.aborted || item.delegations.at(-1)?.status !== 'complete' ? 'incomplete' : 'reviewable'; item.budget = budget.snapshot(); });
    } finally { budget.dispose(); outerSignal?.removeEventListener('abort', abort); this.running.delete(record.id); record.state = 'idle'; record.updatedAt = new Date().toISOString(); writeJson(this.file(record.id), record); }
    emit({ type: 'done', session: this.view(record) }); return this.view(record);
  }
  prepare(id, text, imageInput, researchIds = [], knowledgeRefs = [], memoryRefs = [], skillRefs = [], roleRef = null, analysisMethodId = null, analysisMethodVersion = null, runtime = undefined, rerunOf = null) {
    if (this.running.has(id) || this.importing.has(id)) throw new AgentError(409, 'sessionBusy', '当前会话正在运行或读取资料。');
    const record = this.read(id);
    if (rerunOf !== null && rerunOf !== undefined) {
      const original = typeof rerunOf === 'string' ? record.messages.find(item => item.id === rerunOf && item.role === 'user') : null;
      if (!original) throw new AgentError(404, 'messageNotFound', '重跑来源必须是本会话的用户消息。');
      text = original.text; imageInput = original.images ?? [];
    }
    const images = validateImages(imageInput);
    if (typeof text !== 'string' || text.length > 32000 || (!text.trim() && !images.length)) invalid('请填写消息或添加图片；文字最多32000个字符。');
    const analysisMethod = this.resolveMethod(analysisMethodId, analysisMethodVersion);
    const roleProfile = this.libraries.roles.select(null, roleRef === null ? [] : [roleRef])[0] ?? null;
    this.validateRole(roleProfile);
    const selected = effectiveRole(this.settings, record.selection, roleProfile);
    const options = runtimeOptions(runtime ?? {});
    const currentTask = record.taskId ? this.tasks.get(record.taskId, record.id) : null;
    if (!options.newTask && currentTask?.status !== 'closed' && currentTask?.skillRef && options.mode === 'auto' && this.workspace.read().skillsEnabled) { options.mode = 'manual'; options.skillRef = currentTask.skillRef; }
    const capabilities = this.requireCapabilities(knowledgeRefs, memoryRefs, skillRefs, options, roleProfile);
    if (options?.skillRef) {
      const ref = options.skillRef, item = this.packages.current(ref.id), release = this.packages.release(ref.id, ref.version);
      if (!item.enabled || !release.config.runnable) fail('skillUnavailable', 'Skill未启用或不可运行。');
      if (roleProfile?.agent && !roleProfile.agent.skills.some(pin => pin.id === ref.id && pin.version === ref.version)) fail('skillUnavailable', '此Skill版本未挂载到当前角色。');
      if (!options.newTask && currentTask?.status !== 'closed' && currentTask?.skillRef && (currentTask.skillRef.id !== ref.id || currentTask.skillRef.version !== ref.version)) fail('skillMainConflict', '当前任务已指定其他Skill；请先明确更新或新建任务。');
    }
    requireImageModel(selected.model, images.length > 0 || hasImageHistory(record));
    // The limits of this message are a snapshot taken when the send starts; later config edits never
    // change a run in flight or an already prepared message.
    const runLimits = this.settings.runLimits();
    const knowledgeRecord = runtimeKnowledgeRecord(this, record);
    return { record, selected, text: text.trim(), images, research: selectedResearch(record, researchIds), knowledge: this.knowledgeStore.select(record.businessScope, knowledgeRefs), memories: this.libraries.memories.select(record.businessScope, memoryRefs), skills: this.libraries.skills.select(record.businessScope, skillRefs), roleProfile, analysisMethod, runLimits, options, rerunOf, assetRuntime: Boolean(currentTask && currentTask.status !== 'closed') || runtime !== undefined || Boolean(roleProfile?.agent) || (capabilities.skillsEnabled && options.mode !== 'off' && this.packages.catalog(false).length > 0) || (capabilities.knowledgeEnabled && this.cards.searchMany(knowledgeRecord.knowledgeProducts).length > 0) };
  }
  stop(id) {
    this.read(id);
    this.running.get(id)?.abort();
    this.importing.get(id)?.abort();
    return { ok: true };
  }
  async send(prepared, emit, outerSignal) {
    const { record, selected, text, images, research = [], analysisMethod = null, runLimits = this.settings.runLimits() } = prepared;
    if (this.running.has(record.id) || this.importing.has(record.id)) throw new AgentError(409, 'sessionBusy', '当前会话正在运行或读取资料。');
    const notify = emit;
    emit = event => { if (prepared.run) this.runs.append(record.id, prepared.run.id, event); if (event.type !== 'model') notify(event); };
    const options = prepared.options ?? runtimeOptions({});
    this.requireCapabilities(prepared.knowledge ?? [], prepared.memories ?? [], prepared.skills ?? [], options, prepared.roleProfile);
    const knowledge = this.knowledgeStore.select(record.businessScope, (prepared.knowledge ?? []).map(({ id, version }) => ({ id, version })));
    const memories = this.libraries.memories.select(record.businessScope, (prepared.memories ?? []).map(({ id, version }) => ({ id, version })));
    const skills = this.libraries.skills.select(record.businessScope, (prepared.skills ?? []).map(({ id, version }) => ({ id, version })));
    const roleProfile = prepared.roleProfile?.agent ? prepared.roleProfile : this.libraries.roles.select(null, prepared.roleProfile ? [{ id: prepared.roleProfile.id, version: prepared.roleProfile.version }] : [])[0] ?? null; // Configured roles use the accepted snapshot; legacy text roles retain their stale-reference gate.
    const ref = ({ id, version }) => ({ id, version });
    // The user message keeps the small public reference; the run and its graph use the full snapshot
    // resolved at preparation, so a saved method edited meanwhile cannot change this turn.
    const analysisReference = analysisMethod ? { id: analysisMethod.id, version: analysisMethod.version, title: analysisMethod.title } : null;
    const basis = { requestMessageId: prepared.run?.inputRefs.userMessageId ?? randomUUID(), dataAccess: accessMode(record), scope: record.businessScope ?? null, role: roleProfile ? ref(roleProfile) : null,
      knowledgeRefs: knowledge.map(ref), memoryRefs: memories.map(ref), skillRefs: skills.map(ref), researchIds: research.map(item => item.reference.id),
      tools: [], evidenceIds: [], status: 'incomplete', mcpUsed: false };
    const execution = new ExecutionRecorder(selected.selection, prepared.run);
    const assistant = { id: prepared.run?.inputRefs.assistantMessageId ?? randomUUID(), role: 'assistant', text: '', thinking: '', timestamp: execution.value.startedAt, replyTo: basis.requestMessageId, execution: execution.value };
    const recordEvent = event => {
      if (event.type === 'model' && !prepared.run) return event;
      const framed = execution.event(event);
      if (['tool', 'asset', 'retrieval', 'knowledge'].includes(event.type)) writeJson(this.file(record.id), record);
      emit(framed); return framed;
    };
    const controller = new AbortController();
    this.running.set(record.id, controller);
    const abort = () => controller.abort();
    outerSignal?.addEventListener('abort', abort, { once: true });
    if (outerSignal?.aborted) abort();
    const budget = new RunBudget(runLimits, controller.signal, prepared.run?.startedAt);
    let task = null;
    let answer = '';
    let thinking = '';
    let advice = [];
    let adviceIssue = null;
    let analysisGraph = null;
    let analysisIssue = null;
    try {
      record.state = 'running';
      record.lastError = null;
      record.updatedAt = new Date().toISOString();
      if (!record.messages.length && record.titleSource !== 'manual') record.title = text.slice(0, 40) || '图片对话';
      record.lastEffectiveSelection = selected.selection;
      record.messages.push({ id: basis.requestMessageId, role: 'user', text, thinking: '', timestamp: record.updatedAt, ...(prepared.rerunOf ? { rerunOf: prepared.rerunOf } : {}), ...(images.length ? { images } : {}), ...(research.length ? { researchIds: research.map(item => item.reference.id) } : {}), ...(knowledge.length ? { knowledge } : {}), ...(memories.length ? { memories } : {}), ...(skills.length ? { skills } : {}), ...(roleProfile ? { roleProfile } : {}), ...(analysisReference ? { analysisMethod: analysisReference } : {}) }, assistant);
      writeJson(this.file(record.id), record);
      emit({ type: 'start', sessionId: record.id, runId: execution.value.runId, startedAt: execution.value.startedAt });
      for (const [kind, items] of [['memory', memories], ['knowledge', knowledge], ['skill', skills]]) for (const item of items) trace(recordEvent, 'read', item, { kind, producer: 'main', count: item.content.length, total: item.content.length });
      if (prepared.assetRuntime) {
        task = this.tasks.begin(record, text || '图片分析', options.newTask); record.taskId = task.id;
        this.tasks.update(task.id, item => { item.status = 'inProgress'; item.latestRunId = execution.value.runId; if (options.mode === 'manual') item.skillRef = options.skillRef; item.products ??= record.businessScope ? [record.businessScope] : []; }); basis.taskId = task.id;
        record.taskId = task.id; this.saveRecord(record);
        if (prepared.run) this.runs.bindTask(record.id, prepared.run.id, this.tasks.get(task.id, record.id));
      }
      const saveEvidence = item => {
        record.evidence ??= []; record.evidenceData ??= {};
        record.evidence.push(item.reference); record.evidenceData[item.reference.id] = item.data;
        if (!basis.evidenceIds.includes(item.reference.id)) basis.evidenceIds.push(item.reference.id);
        if (task) this.tasks.update(task.id, value => { value.evidenceIds ??= []; if (!value.evidenceIds.includes(item.reference.id)) value.evidenceIds.push(item.reference.id); });
        writeJson(this.file(record.id), record);
        emit({ type: 'evidence', reference: item.reference });
      };
      const mode = validateAccess(accessMode(record), record.businessScope);
      const maxReads = runLimits.maxBusinessReads;
      const knowledgeRecord = runtimeKnowledgeRecord(this, record);
      const assets = task ? createAssetRuntime({ packages: this.packages, cards: this.cards, methods: this.methods, tasks: this.tasks, taskId: task.id, record: { ...knowledgeRecord, taskQuestion: text }, role: roleProfile, options, budget, model: selected.model, emit: recordEvent, preferences: () => this.workspace.read(), runId: execution.value.runId, getExecution: () => execution.value }) : null;
      const library = createLibraryRuntime({ host: this, record: { ...knowledgeRecord, taskQuestion: text }, options, role: roleProfile, budget, model: selected.model, emit: recordEvent, onSkill: item => { execution.skill(item); writeJson(this.file(record.id), record); } });
      const tools = [...(roleProfile?.agent?.dataMode === 'evidence' ? [] : this.readTools(record, budget, saveEvidence)), ...(assets?.tools ?? []), ...library.tools];
      const context = { record, budget, taskId: task?.id, emit: event => event.type === 'model' && !prepared.run ? undefined : recordEvent(event), parentRole: roleProfile, effectiveDataAccess: roleProfile?.agent?.dataMode === 'evidence' ? 'none' : mode, options, saveEvidence, onTool: event => { execution.event(event); writeJson(this.file(record.id), record); } };
      const delegates = prepared.options?.allowDelegation && roleProfile?.agent ? roleProfile.agent.delegates.map(id => this.libraries.roles.list().items.find(item => item.id === id && item.status === 'active')).filter(Boolean).map(item => ({ id: item.id, version: item.version, title: item.title, selection: item.agent?.selection ?? record.selection })) : [];
      if (delegates.length) tools.push(this.delegation.tool(context));
      const previousEntries = new Set(record.entries.map(entry => entry.id));
      for (const item of skills) execution.skill({ ...item, kind: 'text', producer: 'main' });
      const result = await this.runner({ ...selected, entries: record.entries, text, images, research, knowledge, memories, skills, roleProfile, analysisMethod, assetPrompt: (assets?.prompt ?? '') + library.prompt + (delegates.length ? '\n本轮已允许子角色（可能计费并发送选定证据至下列模型）：' + JSON.stringify(delegates) : ''), cwd: this.cwd, sessionId: record.id, tools, dataAccess: roleProfile?.agent?.dataMode === 'evidence' ? 'none' : mode, businessScope: roleProfile?.agent?.dataMode === 'evidence' ? null : record.businessScope ?? null, maxReads, maxSteps: runLimits.maxModelSteps, timeoutMs: budget.remainingMs(), budget, signal: budget.signal, onEvent: event => {
        if (event.type === 'tool' && event.phase === 'start' && tools.some(tool => tool.name === event.name) && !basis.tools.includes(event.name)) basis.tools.push(event.name);
        if (prepared.run && ['delta', 'retry'].includes(event.type)) this.runs.append(record.id, prepared.run.id, event);
        if (event.type === 'delta') answer += event.text;
        if (event.type === 'thinking') thinking += event.text;
        // B1: a timed-out model attempt is retried inside the runtime. Only the suffix that the failed
        // attempt streamed is dropped here; completed steps and earlier tool evidence stay untouched.
        if (event.type === 'retry') {
          answer = dropSuffix(answer, event.rollbackTextChars);
          thinking = dropSuffix(thinking, event.rollbackThinkingChars);
        }
        if (prepared.run && ['delta', 'retry'].includes(event.type)) notify(event); else recordEvent(event);
      } });
      record.entries = result.entries;
      record.tokenUsage = {
        lastTurnEntryIds: result.entries.filter(entry => !previousEntries.has(entry.id) && entry.type === 'message' && entry.message?.role === 'assistant').map(entry => entry.id),
        context: contextSnapshot({ measurement: result.context, channelId: selected.channel.id, modelId: selected.model.id, measuredAt: new Date().toISOString() }),
      };
      record.lastError = budget.issue ?? result.error;
      if (controller.signal.aborted && !record.lastError) record.lastError = { code: 'cancelled', message: '本次请求已停止。' };
      if (task) this.tasks.update(task.id, item => { item.mainUsage = aggregateUsage(result.entries, new Set(result.entries.filter(entry => !previousEntries.has(entry.id)).map(entry => entry.id))); item.selection = selected.selection; item.role = roleProfile ? { id: roleProfile.id, version: roleProfile.version } : null; });
      basis.status = record.lastError ? 'incomplete' : 'complete';
      if (!answer) answer = result.text || '';
      // Both reserved blocks are parsed from the same final answer; each collector strips only its own block.
      let finalText = result.text || answer;
      if (!record.lastError) {
        if (record.businessScope || accessMode(record) === 'workspace') {
          const completed = record.businessScope ? collectAdvertisingAdvice(finalText, record) : collectWorkbenchAdvice(finalText, record, task ? this.tasks.get(task.id, record.id).evidenceIds : basis.evidenceIds);
          advice = completed.advice;
          adviceIssue = completed.adviceIssue;
          if (completed.advice.length || completed.adviceIssue) { finalText = completed.text; answer = completed.text; }
        }
        if (analysisMethod) {
          const completed = collectAnalysisGraph(finalText, record, analysisMethod);
          if (completed.graph || completed.issue) { finalText = completed.text; answer = completed.text; }
          analysisGraph = completed.graph;
          analysisIssue = completed.issue;
        }
      } else {
        if ((record.businessScope || accessMode(record) === 'workspace') && finalText.includes('```agent-advice')) adviceIssue = { code: 'adviceIncomplete', message: '本轮未成功完成，部分广告建议未录为建议卡，也未执行。' };
        if (analysisMethod && finalText.includes('```agent-analysis')) analysisIssue = { code: 'analysisIncomplete', message: '本轮未成功完成，分析图未保存；文字回答保留，也未执行任何业务操作。' };
      }
    } catch (caught) {
      const error = publicError(caught);
      record.lastError = { code: error.code, message: error.message };
      basis.status = 'incomplete';
    } finally {
      budget.dispose();
      // Release the run lock even if final task persistence fails.
      outerSignal?.removeEventListener('abort', abort);
      this.running.delete(record.id);
      record.state = 'idle';
      record.updatedAt = new Date().toISOString();
      record.lastError = budget.issue ?? record.lastError ?? (controller.signal.aborted ? { code: 'cancelled', message: '本次请求已停止。' } : null);
      Object.assign(assistant, { text: answer, thinking, timestamp: record.updatedAt, basis, execution: execution.finish(record.lastError, controller.signal.aborted), ...(advice.length ? { advice } : {}), ...(adviceIssue ? { adviceIssue } : {}), ...(analysisGraph ? { analysisGraph } : {}), ...(analysisIssue ? { analysisIssue } : {}) });
    }
    if (prepared.run) {
      const checkpoint = structuredClone(assistant); checkpoint.thinking = '';
      const run = this.runs.finish(record.id, prepared.run.id, assistant.execution.status, record.lastError, checkpoint);
      if (run.status !== assistant.execution.status) { record.lastError = run.error; assistant.execution = execution.finish(run.error); }
    }
    if (task) { try { this.tasks.update(task.id, item => { item.status = record.lastError ? 'incomplete' : 'reviewable'; item.budget = budget.snapshot(); }); const snapshot = this.tasks.snapshot(task.id, record.id, { runId: execution.value.runId, assistant, record, runStatus: assistant.execution.status }); assistant.resultRef = { taskId: task.id, revision: snapshot.revision }; } catch (caught) { const error = publicError(caught); record.lastError = { code: error.code, message: error.message }; } }
    writeJson(this.file(record.id), record);
    if (record.lastError) emit({ type: 'error', ...record.lastError });
    const visible = this.view(record);
    emit({ type: 'done', session: visible });
    return visible;
  }
}
