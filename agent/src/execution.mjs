import { randomUUID } from 'node:crypto';

const iso = () => new Date().toISOString();
export function executionStatus(error, aborted = false) {
  if (error?.code === 'requestTimeout') return 'timeout';
  if (aborted || error?.code === 'cancelled') return 'cancelled';
  if (error?.code === 'interrupted') return 'interrupted';
  return error ? 'failed' : 'completed';
}
// One host run, not a model-generated report. Provider error bodies never enter this recorder.
export class ExecutionRecorder {
  constructor(selection, run = null) {
    this.value = { runId: run?.id ?? randomUUID(), startedAt: run?.startedAt ?? iso(), endedAt: null, elapsedMs: null, status: 'running', model: { ...selection }, tools: [], skills: [], knowledgeSources: [], resources: [] };
  }
  skill(item) {
    const skill = { id: item.id, version: item.version, title: item.title, kind: item.kind ?? 'package', producer: item.producer ?? 'main' };
    if (!this.value.skills.some(row => row.id === skill.id && row.version === skill.version && row.kind === skill.kind && row.producer === skill.producer)) this.value.skills.push(skill);
  }
  event(event) {
    if (event.type === 'asset' && event.phase === 'use') this.skill({ ...event.asset, kind: 'package' });
    if (event.type === 'knowledge') this.value.resources.push({ ...structuredClone(event.source), phase: event.phase });
    if (event.type === 'retrieval') for (const item of event.sources) {
      if (!this.value.knowledgeSources.some(row => row.id === item.id && row.documentVersion === item.documentVersion)) this.value.knowledgeSources.push(structuredClone(item));
    }
    if (event.type !== 'tool') return event;
    let row = event.callId ? this.value.tools.find(item => item.callId === event.callId) : [...this.value.tools].reverse().find(item => item.name === event.name && item.status === 'running');
    if (event.phase === 'start' && !row) {
      row = { callId: event.callId || randomUUID(), name: event.name, status: 'running', startedAt: event.startedAt || iso(), endedAt: null, elapsedMs: null, error: null };
      this.value.tools.push(row);
    }
    if (!row) return event; // Do not invent a start time for an unmatched end frame.
    if (event.phase === 'end') {
      row.endedAt = event.endedAt || iso(); row.elapsedMs = Math.max(0, Date.parse(row.endedAt) - Date.parse(row.startedAt));
      row.status = ['failed', 'cancelled'].includes(event.status) ? event.status : 'completed';
      row.error = row.status === 'failed' ? '工具执行失败，详情未记录。' : row.status === 'cancelled' ? '工具执行已停止。' : null;
    }
    return { ...event, ...row };
  }
  finish(error = null, aborted = false) {
    const value = this.value;
    value.status = executionStatus(error, aborted); value.endedAt = iso(); value.elapsedMs = Math.max(0, Date.parse(value.endedAt) - Date.parse(value.startedAt));
    for (const tool of value.tools) if (tool.status === 'running') {
      tool.status = value.status === 'cancelled' || value.status === 'timeout' ? 'cancelled' : 'failed';
      tool.endedAt = value.endedAt; tool.elapsedMs = Math.max(0, Date.parse(tool.endedAt) - Date.parse(tool.startedAt)); tool.error = '运行结束前未收到工具完成事件。';
    }
    return value;
  }
}
export function visibleExecution(execution, active) {
  if (!execution || active || execution.status !== 'running') return execution;
  return { ...execution, status: 'interrupted', endedAt: null, elapsedMs: null, tools: execution.tools.map(tool => tool.status === 'running' ? { ...tool, status: 'cancelled', endedAt: null, elapsedMs: null, error: '服务中断，工具结束时间未记录。' } : tool) };
}
