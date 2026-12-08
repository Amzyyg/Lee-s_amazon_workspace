import { join } from 'node:path';
import { readdirSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { readJson, writeJson } from './storage.mjs';
import { ID } from './settings.mjs';
import { shape, text, strings, fail, now } from './asset-common.mjs';
import { validateFindings } from './findings.mjs';
export const taskLifecycle = task => task.lifecycle ?? (task.status === 'closed' ? 'closed' : 'open');
function adapted(task) { return { ...task, lifecycle: taskLifecycle(task), revision: task.revision ?? 0, latestRunId: task.latestRunId ?? null, latestResultRevision: task.latestResultRevision ?? null, unresolvedQuestions: task.unresolvedQuestions ?? [], resultSnapshots: task.resultSnapshots ?? [], adviceRecords: task.adviceRecords ?? [], adviceReviews: task.adviceReviews ?? [] }; }
export class TaskStore {
  constructor(directory) { this.root = join(directory, 'tasks'); }
  file(id) { if (!ID.test(id)) fail('taskNotFound', '任务不存在。', 404); return join(this.root, id + '.json'); }
  get(id, sessionId) { const item = readJson(this.file(id), null); if (!item || (sessionId && item.sessionId !== sessionId)) fail('taskNotFound', '任务不存在。', 404); return item; }
  list(sessionId) { if (!existsSync(this.root)) return { items: [] }; return { items: readdirSync(this.root).filter(name => ID.test(name.slice(0, -5)) && name.endsWith('.json')).map(name => this.get(name.slice(0, -5))).filter(item => item.sessionId === sessionId).map(task => { const { runs, loaded, results, delegations, feedback, resultSnapshots, adviceRecords, adviceReviews, ...item } = adapted(task); return item; }) }; }
  save(item) { item.updatedAt = now(); writeJson(this.file(item.id), item); return item; }
  close(id) { return this.update(id, task => { task.status = 'closed'; task.lifecycle = 'closed'; task.revision = (task.revision ?? 0) + 1; }); }
  begin(record, objective, fresh = false) {
    if (record.taskId && fresh) { const previous = this.get(record.taskId, record.id); if (taskLifecycle(previous) !== 'closed') this.close(previous.id); }
    if (record.taskId && !fresh) { const task = this.get(record.taskId, record.id); if (taskLifecycle(task) !== 'closed' && JSON.stringify(task.scope) === JSON.stringify(record.businessScope ?? null) && task.dataAccess === (record.dataAccess ?? (record.businessScope ? 'asin' : 'none'))) return task; }
    return this.save({ id: randomUUID(), sessionId: record.id, objective: text(objective, 32000), scope: record.businessScope ?? null, dataAccess: record.dataAccess ?? (record.businessScope ? 'asin' : 'none'), status: 'inProgress', lifecycle: 'open', revision: 1, latestRunId: null, latestResultRevision: null, unresolvedQuestions: [], resultSnapshots: [], adviceRecords: [], adviceReviews: [], skills: [], candidates: [], evidenceIds: [], loaded: [], results: [], delegations: [], feedback: [], runs: [], createdAt: now() });
  }
  update(id, fn) { const task = this.get(id); fn(task); return this.save(task); }
  snapshot(id, sessionId, { runId, assistant, record, runStatus }) {
    const task = this.get(id, sessionId), existing = (task.resultSnapshots ?? []).find(row => row.runId === runId); if (existing) return existing;
    const revision = (task.latestResultRevision ?? 0) + 1, structured = task.results.filter(row => row.runId === runId), createdAt = now();
    const findings = structured.flatMap(row => row.findings ?? []);
    const result = { taskId: id, revision, runId, status: runStatus === 'completed' ? 'complete' : 'incomplete', runStatus, text: assistant.text, facts: structured.map(row => row.facts).filter(Boolean), hypotheses: structured.map(row => row.hypotheses).filter(Boolean), counterevidence: structured.map(row => row.counterevidence).filter(Boolean), gaps: structured.map(row => row.gaps).filter(Boolean), findings, adviceIds: (assistant.advice ?? []).map(row => row.id), evidenceIds: [...new Set([...(assistant.basis?.evidenceIds ?? []), ...structured.flatMap(row => row.evidenceIds)])], assetRefs: structuredClone(assistant.execution?.skills ?? []), knowledgeSources: structuredClone(assistant.execution?.knowledgeSources ?? []), resources: structuredClone(assistant.execution?.resources ?? []), createdAt, structuralValidation: structured.length ? 'valid' : 'notRecorded', verified: false, sourceTimes: { businessPeriod: task.scope?.endDate ?? null, runStartedAt: assistant.execution?.startedAt ?? null, resultCreatedAt: createdAt } };
    result.evidenceIds = [...new Set([...result.evidenceIds, ...findings.flatMap(finding => finding.citations.filter(citation => citation.sourceKind === 'business' && task.evidenceIds.includes(citation.sourceId)).map(citation => citation.sourceId))])];
    result.evidence = result.evidenceIds.map(eid => { const source = record.evidence?.find(row => row.id === eid); return { id: eid, businessPeriod: source?.query ?? null, sourcePublishedAt: source?.generatedAt ?? null, retrievedAt: source?.retrievedAt ?? null, completeness: source?.completeness ?? null, projection: source?.projection ?? null, scope: source?.scope ?? null }; });
    task.resultSnapshots ??= []; task.resultSnapshots.push(result); task.latestResultRevision = revision; task.latestRunId = runId;
    if (result.gaps.length) task.unresolvedQuestions = result.gaps; task.latestResult = { text: result.text, status: result.status, createdAt };
    task.adviceRecords ??= []; for (const advice of assistant.advice ?? []) task.adviceRecords.push({ ...structuredClone(advice), taskId: id, runId, resultRevision: revision, createdAt });
    this.save(task); return result;
  }
  findings(id, record, execution, input) { return validateFindings(input, { record, task: this.get(id, record.id), execution }); }
  result(id, sessionId, revision) { const task = this.get(id, sessionId); if (!Number.isSafeInteger(revision) || revision < 1) fail('resultNotFound', '结果版本不存在。', 404); const result = task.resultSnapshots?.find(row => row.revision === revision); if (!result) fail('resultNotFound', '此任务没有该结果版本；旧记录不会补造。', 404); return result; }
  feedback(id, sessionId, input) {
    shape(input, ['kind', 'note', 'action', 'outcome', 'confounders', 'citedRefs', 'expectedRevision', 'resultRevision', 'adviceId']);
    if (!['helpful', 'correction', 'accepted', 'rejected', 'outcome', 'close'].includes(input.kind)) fail('invalidInput', '反馈类型无效。', 400);
    const task = this.get(id, sessionId);
    if (input.expectedRevision !== undefined && input.expectedRevision !== (task.revision ?? 0)) fail('taskFeedbackConflict', '任务反馈已变化，请重新读取；未覆盖草稿。');
    if (input.resultRevision !== undefined && input.resultRevision !== null) this.result(id, sessionId, input.resultRevision);
    if (input.adviceId !== undefined && input.adviceId !== null && !(task.adviceRecords ?? []).some(row => row.id === input.adviceId && (input.resultRevision == null || row.resultRevision === input.resultRevision))) fail('invalidEvidence', '建议引用不属于当前结果。');
    const citedRefs = strings(input.citedRefs, 30); if (citedRefs.some(ref => !(task.evidenceIds ?? []).includes(ref))) fail('invalidEvidence', '反馈只能引用此任务的已存业务证据。');
    task.feedback.push({ id: randomUUID(), kind: input.kind, note: text(input.note, 4000), action: text(input.action ?? '', 2000, true), outcome: text(input.outcome ?? 'unknown', 200, true), confounders: text(input.confounders ?? '', 2000, true), citedRefs, ...(input.resultRevision == null ? {} : { resultRevision: input.resultRevision }), ...(input.adviceId == null ? {} : { adviceId: input.adviceId }), actor: 'singleAdministrator', createdAt: now() });
    task.revision = (task.revision ?? 0) + 1; if (input.kind === 'close') { task.status = 'closed'; task.lifecycle = 'closed'; } return adapted(this.save(task));
  }
  view(id, sessionId, running = false) { const task = adapted(this.get(id, sessionId)); if (!running && task.status === 'inProgress') task.status = 'interrupted'; task.delegations = task.delegations.map(run => !running && run.status === 'running' ? { ...run, status: 'interrupted' } : run); return task; }
}
