import { join } from 'node:path';
import { existsSync, readdirSync } from 'node:fs';
import { AgentError, invalid } from './errors.mjs';
import { readJson, writeJson } from './storage.mjs';
import { ID } from './settings.mjs';
import { visibleExecution } from './execution.mjs';

const defaults = () => ({ revision: 0, skillsEnabled: true, knowledgeEnabled: false });
export class WorkspaceStore {
  constructor(directory) { this.file = join(directory, 'workspace-preferences.json'); }
  read() {
    const data = readJson(this.file, defaults());
    if (!data || !Number.isSafeInteger(data.revision) || data.revision < 0 || typeof data.skillsEnabled !== 'boolean' || typeof data.knowledgeEnabled !== 'boolean') throw new AgentError(503, 'storageReadFailed', '工作区开关无法读取，未覆盖现有设置。');
    return { revision: data.revision, skillsEnabled: data.skillsEnabled, knowledgeEnabled: data.knowledgeEnabled };
  }
  save(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['revision', 'skillsEnabled', 'knowledgeEnabled'].includes(key)) || !Number.isSafeInteger(input.revision) || input.revision < 0 || typeof input.skillsEnabled !== 'boolean' || typeof input.knowledgeEnabled !== 'boolean') invalid('请提交当前版本及完整的能力开关。');
    const current = this.read();
    if (current.revision !== input.revision) throw new AgentError(409, 'workspaceConflict', '工作区开关已变化，请重新加载，未覆盖其他修改。');
    const next = { revision: current.revision + 1, skillsEnabled: input.skillsEnabled, knowledgeEnabled: input.knowledgeEnabled };
    writeJson(this.file, next); return next;
  }
}
const statuses = ['completed', 'failed', 'timeout', 'cancelled', 'interrupted'];
const counters = () => ({ calls: 0, completed: 0, failed: 0, timeout: 0, cancelled: 0, interrupted: 0 });
export function shanghaiMonth(value) {
  const date = new Date(value); if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).formatToParts(date);
  return parts.find(part => part.type === 'year').value + '-' + parts.find(part => part.type === 'month').value;
}
export function executionMetrics(records, at = new Date(), activeIds = new Set()) {
  const month = shanghaiMonth(at), result = { month, timeZone: 'Asia/Shanghai', coverage: 'recorded', firstRecordedAt: null, ...counters(), successRate: null, skills: [] }, seen = new Set(), skills = new Map();
  for (const record of records) for (const message of record.messages ?? []) {
    const run = visibleExecution(message.execution, activeIds.has(record.id));
    if (!run || !run.runId || !Number.isFinite(Date.parse(run.startedAt))) continue;
    if (!result.firstRecordedAt || run.startedAt < result.firstRecordedAt) result.firstRecordedAt = run.startedAt;
    if (shanghaiMonth(run.startedAt) !== month) continue;
    for (const skill of run.skills ?? []) {
      const identity = JSON.stringify([run.runId, skill.kind, skill.id, skill.version, skill.producer]);
      if (seen.has(identity)) continue; seen.add(identity);
      const key = JSON.stringify([skill.kind, skill.id]);
      if (!skills.has(key)) skills.set(key, { kind: skill.kind, id: skill.id, title: skill.title, ...counters() });
      const metric = skills.get(key); result.calls++; metric.calls++;
      if (statuses.includes(run.status)) { result[run.status]++; metric[run.status]++; }
    }
  }
  const denominator = result.completed + result.failed + result.timeout;
  result.successRate = denominator ? result.completed / denominator : null;
  result.skills = [...skills.values()].sort((a, b) => b.calls - a.calls || a.id.localeCompare(b.id));
  return result;
}
const count = (items, enabled) => ({ enabled: items.filter(enabled).length, total: items.length });
export function workspaceView({ sessions, settings, mcp, knowledgeBase }, at = new Date()) {
  const records = [];
  for (const folder of [sessions.directory, join(sessions.cwd, 'session-archive')]) {
    if (!existsSync(folder)) continue;
    for (const name of readdirSync(folder).filter(name => name.endsWith('.json') && ID.test(name.slice(0, -5)))) {
      const record = readJson(join(folder, name), null); if (!record || !Array.isArray(record.messages)) throw new AgentError(503, 'storageReadFailed', '会话统计来源无法读取。'); records.push(record);
    }
  }
  const packages = sessions.packages.list().items, available = new Set(sessions.packages.catalog(false).filter(item => item.runnable).map(item => item.id));
  const channels = settings.public().channels, models = channels.flatMap(channel => channel.models.map(model => ({ ...model, enabled: channel.enabled && model.enabled })));
  const connections = mcp.list().items;
  return {
    preferences: sessions.workspace.read(),
    counts: {
      conversations: records.filter(record => existsSync(sessions.file(record.id))).length,
      packageSkills: count(packages, item => available.has(item.id)), textSkills: count(sessions.libraries.skills.list().items.filter(item => item.convertedTo?.state !== 'complete'), item => item.status === 'active'),
      knowledgeLibraries: count(knowledgeBase.overview().libraries, item => item.enabled), productCards: count(sessions.cards.list().items, item => item.status === 'active'),
      memories: count(sessions.libraries.memories.list().items, item => item.status === 'active'), roles: count(sessions.libraries.roles.list().items, item => item.status === 'active'),
      mcp: { total: connections.length, configured: connections.filter(item => item.endpoint && (item.authMode === 'none' || item.hasToken)).length, runtimeEnabled: false }, models: count(models, item => item.enabled),
    },
    metrics: executionMetrics(records, at, new Set(sessions.running.keys())),
  };
}
