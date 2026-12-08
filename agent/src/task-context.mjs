import { shape, text, refs, fail } from './asset-common.mjs';
import { sameScope } from './business.mjs';
import { knowledgeScopes } from './knowledge-context.mjs';
export function taskContext(host, record) {
  if (!record.taskId) return null;
  const task = host.tasks.get(record.taskId, record.id);
  return { id: task.id, objective: task.objective, status: task.status, lifecycle: task.lifecycle ?? (task.status === 'closed' ? 'closed' : 'open'), revision: task.revision ?? 0, latestRunId: task.latestRunId ?? null, latestResultRevision: task.latestResultRevision ?? null, unresolvedQuestions: task.unresolvedQuestions ?? [], skillRef: task.skillRef ?? null, products: task.products ?? (record.businessScope ? [record.businessScope] : []), updatedAt: task.updatedAt };
}
export async function writeTaskContext(host, id, input, signal) {
  shape(input, ['action', 'expectedTaskId', 'objective', 'skillRef', 'products', 'confirmed']);
  if (!['start', 'update', 'close'].includes(input.action) || input.confirmed !== true) fail('invalidInput', '请明确确认任务操作。', 400);
  if (host.running.has(id) || host.importing.has(id)) fail('sessionBusy', '运行中不能修改任务。');
  const record = host.read(id), expected = record.taskId ?? null;
  if (input.expectedTaskId !== expected) fail('taskConflict', '当前任务已变化，请重新读取。');
  const current = taskContext(host, record);
  if (input.action === 'close') { if (current) host.tasks.close(current.id); record.taskId = null; record.updatedAt = new Date().toISOString(); host.saveRecord(record); return { task: null }; }
  const objective = text(input.objective ?? (input.action === 'update' ? current?.objective : null) ?? '新的调查任务', 32000);
  const skillRef = input.skillRef === undefined ? input.action === 'update' ? current?.skillRef ?? null : null : input.skillRef === null ? null : refs([input.skillRef], 1)[0];
  if (skillRef) { const item = host.packages.current(skillRef.id), release = host.packages.release(skillRef.id, skillRef.version); if (!item.enabled || !release.config.runnable) fail('skillUnavailable', '指定Skill未启用或不可运行。'); }
  let products = input.products ?? current?.products ?? (record.businessScope ? [record.businessScope] : []);
  if (!Array.isArray(products) || products.length > 5) fail('invalidInput', '任务最多5个精确产品范围。', 400);
  if (input.products !== undefined && products.length) {
    if ((record.dataAccess ?? (record.businessScope ? 'asin' : 'none')) === 'none') fail('accessDenied', '普通会话没有经营选项读取权限，请先显式授权。', 403);
    if (record.businessScope && (products.length !== 1 || !sameScope(products[0], record.businessScope))) fail('scopeLocked', 'ASIN会话只能使用其原绑定范围。');
    products = await Promise.all(products.map(async scope => {
      const validated = await host.requireBusiness().validateScope(scope, signal), data = await host.requireBusiness().get('asin', validated, signal);
      if (!data?.identity || ['sourceAccount', 'marketId', 'asin'].some(key => data.identity[key] !== validated[key])) fail('businessScopeMismatch', '任务产品与真实响应身份不一致。');
      return validated;
    }));
    if (new Set(products.map(scope => JSON.stringify(scope))).size !== products.length) fail('invalidInput', '任务产品不可重复。', 400);
  }
  if (signal?.aborted) fail('cancelled', '任务更新已取消，未提交。');
  const live = host.read(id);
  if (host.running.has(id) || host.importing.has(id) || (live.taskId ?? null) !== expected || live.updatedAt !== record.updatedAt) fail('taskConflict', '校验期间会话已变化，未覆盖。');
  if (current && current.lifecycle !== 'closed') host.tasks.close(current.id);
  if (input.action === 'close') live.taskId = null;
  else { const task = host.tasks.begin(live, objective, true); host.tasks.update(task.id, value => { value.skillRef = skillRef; value.products = products; }); live.taskId = task.id; }
  live.updatedAt = new Date().toISOString(); host.saveRecord(live);
  return { task: taskContext(host, live) };
}
export function runtimeKnowledgeRecord(host, record) {
  const task = record.taskId ? host.tasks.get(record.taskId, record.id) : null;
  return { ...record, knowledgeProducts: task?.products ?? knowledgeScopes(record) };
}
