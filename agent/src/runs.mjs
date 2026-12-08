import { join } from 'node:path';
import { existsSync, readdirSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { readJson, writeJson } from './storage.mjs';
import { ID } from './settings.mjs';
import { fail, now } from './asset-common.mjs';
export const terminalRun = status => !['accepted', 'running'].includes(status);
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, canonical(value[key])])) : value;
export const requestHash = input => createHash('sha256').update(JSON.stringify(canonical(Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'requestKey'))))).digest('hex');
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const pick = (value, keys) => Object.fromEntries(keys.filter(key => value[key] !== undefined).map(key => [key, structuredClone(value[key])]));
function publicFrame(frame) {
  if (frame.type === 'thinking' || frame.type === 'done' || frame.type === 'error') return null;
  if (frame.type === 'retrieval') return { type: frame.type, sources: frame.sources.map(source => pick(source, ['id', 'documentId', 'documentVersion', 'libraryId', 'title', 'chunkIndex', 'score'])) };
  if (frame.type === 'delegate' && ['start', 'done'].includes(frame.phase)) return { type: frame.type, phase: frame.phase, taskId: frame.taskId, run: { ...pick(frame.run, ['id', 'roleId', 'roleVersion', 'roleTitle', 'selection', 'task', 'evidenceIds', 'status', 'text', 'usage', 'error', 'createdAt', 'completedAt', 'producedEvidenceIds']), usage: frame.run.usage ?? null } };
  const fields = {
    model: ['requestNumber', 'recordedAt', 'compaction'],
    start: ['sessionId', 'runId', 'startedAt'], delta: ['text'], retry: ['attempt', 'maxRetries', 'delayMs', 'reason', 'message', 'rollbackTextChars', 'rollbackThinkingChars'],
    tool: ['name', 'phase', 'callId', 'status', 'startedAt', 'endedAt', 'elapsedMs', 'error'], evidence: ['reference'],
    knowledge: ['phase', 'source'], asset: ['phase', 'taskId', 'asset'], delegate: ['phase', 'taskId', 'runId', 'name', 'state', 'text'], compaction: ['phase', 'message', 'tokensBefore', 'estimatedTokensAfter'],
  }[frame.type];
  if (!fields) fail('eventTypeInvalid', '运行事件类型未定义，未静默遗漏。');
  return { type: frame.type, ...pick(frame, fields) };
}
export class RunStore {
  constructor(directory) { this.root = join(directory, 'runs'); }
  file(sid, rid) { if (!ID.test(sid) || !ID.test(rid)) fail('runNotFound', '运行不存在。', 404); return join(this.root, sid, rid + '.json'); }
  get(sid, rid) { const run = readJson(this.file(sid, rid), null); if (!run || run.sessionId !== sid) fail('runNotFound', '运行不存在。', 404); return run; }
  list(sid) { if (!ID.test(sid)) fail('runNotFound', '运行不存在。', 404); const root = join(this.root, sid); return existsSync(root) ? readdirSync(root).filter(name => name.endsWith('.json') && ID.test(name.slice(0, -5))).map(name => this.get(sid, name.slice(0, -5))) : []; }
  view(run) { const { events, checkpoint, ...value } = run; return value; }
  bindTask(sid, rid, task) { const run = this.get(sid, rid); if (terminalRun(run.status)) return; run.taskId = task.id; run.effectiveContext.taskRef = { id: task.id, revision: task.revision ?? 0 }; writeJson(this.file(sid, rid), run); }
  find(sid, key, hash) { const run = this.list(sid).find(row => row.requestKey === key); if (run && run.requestHash !== hash) fail('runRequestConflict', '相同请求键对应不同内容，未重复运行。'); return run; }
  accept(sid, input, prepared) {
    const key = input.requestKey; if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{16,160}$/.test(key)) fail('invalidInput', 'requestKey需为16至160位安全标识。', 400);
    const run = { id: randomUUID(), sessionId: sid, taskId: prepared.record.taskId ?? null, requestKey: key, requestHash: requestHash(input), status: 'accepted', inputRefs: { userMessageId: randomUUID(), assistantMessageId: randomUUID(), imageIds: prepared.images.map((_, index) => index) }, effectiveContext: { dataAccess: prepared.roleProfile?.agent?.dataMode === 'evidence' ? 'none' : prepared.record.dataAccess, businessScope: prepared.record.businessScope ?? null, taskRef: prepared.record.taskId ? { id: prepared.record.taskId, revision: prepared.taskRevision ?? 0 } : null, skillRefs: prepared.options.skillRef ? [prepared.options.skillRef] : [], roleRef: prepared.roleProfile ? { id: prepared.roleProfile.id, version: prepared.roleProfile.version } : null, selection: prepared.selected.selection, limits: prepared.runLimits }, lastSequence: 0, startedAt: now(), endedAt: null, error: null, events: [], checkpoint: null };
    writeJson(this.file(sid, run.id), run); return run;
  }
  append(sid, rid, frame) {
    const payload = publicFrame(frame); if (!payload) return null;
    const run = this.get(sid, rid); if (terminalRun(run.status)) return null;
    if (frame.type === 'asset' && frame.phase === 'use' && !run.effectiveContext.skillRefs.some(ref => ref.id === frame.asset.id && ref.version === frame.asset.version)) run.effectiveContext.skillRefs.push({ id: frame.asset.id, version: frame.asset.version });
    if (bytes(payload) > 256 * 1024 || run.lastSequence >= 9998 || bytes(run) + bytes(payload) > 7 * 1024 * 1024) fail('eventHistoryLimit', '运行事件容量已到，未静默截断日志。');
    const event = { runId: rid, sequence: run.lastSequence + 1, recordedAt: now(), type: payload.type, producer: frame.producer ?? frame.asset?.producer ?? (frame.type === 'delegate' ? frame.runId ?? frame.run?.id ?? 'main' : 'main'), payload };
    run.events.push(event); run.lastSequence = event.sequence; run.status = 'running'; if (frame.taskId) run.taskId = frame.taskId;
    writeJson(this.file(sid, rid), run); return event;
  }
  finish(sid, rid, status, error, checkpoint) {
    const run = this.get(sid, rid); if (terminalRun(run.status)) return run;
    if (checkpoint && bytes(checkpoint) > 1024 * 1024) { status = 'failed'; error = { code: 'eventHistoryLimit', message: '终态正文超过持久检查点上限，已保存事件保留。' }; checkpoint = null; }
    const event = { runId: rid, sequence: run.lastSequence + 1, recordedAt: now(), type: 'terminal', producer: 'main', payload: { status, error: error ?? null } };
    run.events.push(event); run.lastSequence = event.sequence; run.status = status; run.error = error ?? null; run.endedAt = now(); run.checkpoint = checkpoint;
    writeJson(this.file(sid, rid), run); return run;
  }
  events(sid, rid, after) {
    const run = this.get(sid, rid); if (!Number.isSafeInteger(after) || after < 0 || after > run.lastSequence) fail('eventCursorInvalid', '事件游标超出已记录范围。', 400);
    const items = []; let size = 0;
    for (const event of run.events.slice(after, after + 100)) { const length = bytes(event); if (items.length && size + length > 512 * 1024) break; items.push(event); size += length; }
    const next = items.at(-1)?.sequence ?? after; return { run: this.view(run), items, next, hasMore: next < run.lastSequence };
  }
  recover(project) {
    if (!existsSync(this.root)) return;
    for (const sid of readdirSync(this.root).filter(name => ID.test(name))) for (let run of this.list(sid)) {
      if (!terminalRun(run.status)) run = this.finish(sid, run.id, 'interrupted', { code: 'interrupted', message: '服务退出中断此运行，未自动续跑。' }, null);
      project(run);
    }
  }
}
export function replayRunText(run) { let text = ''; for (const event of run.events) { const frame = event.payload; if (frame.type === 'delta') text += frame.text; if (frame.type === 'retry') text = text.slice(0, Math.max(0, text.length - frame.rollbackTextChars)); } return text; }
