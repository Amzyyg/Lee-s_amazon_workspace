import { shape, strings, text, fail } from './asset-common.mjs';
export function selectedAuthoringSources(host, input) {
  const messageIds = strings(input.messageIds, 6), taskIds = strings(input.taskIds, 5);
  if ((messageIds.length || taskIds.length) && !input.sessionId) fail('invalidInput', '选取材料需要准确会话。', 400);
  const record = input.sessionId ? host.read(text(input.sessionId, 160)) : null;
  const messages = messageIds.map(id => { const message = record.messages.find(row => row.id === id); if (!message) fail('messageNotFound', '选定消息不属于当前会话。', 404); if (message.text.length > 12000) fail('authoringContextLimit', '选定消息过长，请明确缩小材料，不静默截断。'); return { id, role: message.role, text: message.text, timestamp: message.timestamp }; });
  const tasks = taskIds.map(id => host.tasks.get(id, record.id)).map(task => ({ id: task.id, objective: task.objective, scope: task.scope, results: task.results, feedback: task.feedback, skills: task.skills }));
  if (JSON.stringify({ messages, tasks }).length > 24000) fail('authoringContextLimit', '选定消息与任务材料过大，请减少选择。');
  return { messages, tasks };
}
export function saveAssetDraft(host, input) {
  shape(input, ['confirmed', 'target', 'sessionId', 'messageIds', 'taskIds', 'id', 'version', 'payload']);
  if (input.confirmed !== true || !['skill', 'card', 'memory'].includes(input.target)) fail('invalidInput', '请确认选定草稿，不自动发布。', 400);
  const selected = selectedAuthoringSources(host, input);
  if (input.sessionId && (host.running.has(input.sessionId) || host.importing.has(input.sessionId))) fail('sessionBusy', '会话运行中不能保存沉淀草稿。');
  let resource;
  if (input.target === 'skill') {
    shape(input.payload, ['id', 'title', 'source', 'files', 'schemaVersion', 'directories', 'provenance']);
    resource = host.packages.save({ ...input.payload, schemaVersion: 2, ...(input.id ? { version: input.version } : {}), provenance: { kind: selected.messages.length || selected.tasks.length ? 'conversation' : input.payload.provenance?.kind ?? 'manual', ...(input.sessionId ? { sessionId: input.sessionId } : {}), messageIds: selected.messages.map(row => row.id), taskIds: selected.tasks.map(row => row.id) } }, input.id ?? null);
  } else if (input.target === 'card') {
    if (Object.hasOwn(input.payload, 'publish') || Object.hasOwn(input.payload, 'status')) fail('invalidInput', '草稿接口不能发布卡片。', 400);
    resource = host.cards.save({ ...input.payload, publish: false, ...(input.id ? { version: input.version } : {}) }, input.id ?? null);
  } else {
    if (Object.hasOwn(input.payload, 'keepActive') || Object.hasOwn(input.payload, 'status')) fail('invalidInput', '草稿接口不能确认启用记忆。', 400);
    resource = host.writeLibrary('memories', { ...input.payload, ...(input.id ? { version: input.version } : {}) }, input.id ?? null);
  }
  return { target: input.target, saved: true, published: false, enabled: false, resource };
}
