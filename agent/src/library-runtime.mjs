import { shape, text, fail } from './asset-common.mjs';
import { knowledgeScopes, inWindow, businessDate, boundedHints, trace } from './knowledge-context.mjs';
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const str = { type: 'string' }, version = { type: 'integer', minimum: 1 }, offset = { type: 'integer', minimum: 0 }, count = { type: 'integer', minimum: 1, maximum: 8000 };
const output = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const identity = (a, b) => a && b && ['sourceAccount', 'marketId', 'asin', 'displayCurrency'].every(key => a[key] === b[key]);
export function createLibraryRuntime({ host, record, options, role, budget, model, emit = () => {}, onSkill = () => {}, producer = 'main' }) {
  const preferences = () => host.workspace.read(), scopes = knowledgeScopes(record), at = record.businessScope?.endDate ?? businessDate();
  const skillOn = () => preferences().skillsEnabled && options.mode !== 'off' && !role?.agent;
  const knowledgeOn = () => preferences().knowledgeEnabled;
  const requireGate = skill => { budget.check(); if (!(skill ? skillOn() : knowledgeOn())) fail(skill ? 'skillUnavailable' : 'knowledgeDisabled', skill ? 'Skills已关闭或不在此角色白名单中。' : '知识能力已关闭，不能继续读取。'); };
  const applicableMemoryScope = item => item.scope === null ? null : scopes.find(scope => identity(item.scope, scope));
  const available = kind => {
    if (kind === 'skills') return skillOn() ? host.libraries.skills.list().items.filter(item => item.status === 'active' && item.convertedTo?.state !== 'complete') : [];
    if (!knowledgeOn()) return [];
    if (kind === 'memories') return host.libraries.memories.list().items.filter(item => item.status === 'active' && (item.scope === null || applicableMemoryScope(item)) && inWindow(item, item.scope ? applicableMemoryScope(item)?.endDate ?? at : businessDate()));
    if (kind === 'knowledge') { const entries = scopes.flatMap(scope => host.knowledgeStore.list(scope).items.filter(item => item.status === 'confirmed' && inWindow(item, scope.endDate))); return [...new Map(entries.map(item => [item.id, item])).values()]; }
    fail('invalidInput', '未知资料类型。', 400);
  };
  const metadata = item => ({ id: item.id, version: item.version, title: item.title, summary: (item.summary ?? item.kind ?? '').slice(0, 300), source: item.source, ...(item.validFrom ? { validFrom: item.validFrom, validTo: item.validTo } : {}) });
  const initial = Object.fromEntries(['skills', 'memories', 'knowledge'].map(kind => { const items = available(kind).map(metadata); return [kind, { items: boundedHints(items, kind === 'skills' ? 12 : 4, kind === 'skills' ? 5000 : 1500, record.taskQuestion), total: items.length }]; }));
  for (const kind of ['memories', 'knowledge']) for (const item of initial[kind].items) trace(emit, 'hint', item, { kind: kind === 'memories' ? 'memory' : 'knowledge', producer });
  const slice = (item, args, kind) => {
    const start = args.offset ?? 0, size = args.count ?? 4000;
    if (!Number.isInteger(start) || start < 0 || start > item.content.length || !Number.isInteger(size) || size < 1 || size > 8000) fail('invalidInput', '分段读取范围无效。', 400);
    const content = item.content.slice(start, start + size), more = start + content.length < item.content.length;
    budget.resource(content.length, Math.min(80000, Math.max(1000, Math.floor((model.contextWindow - model.maxTokens) / 4))));
    trace(emit, 'read', item, { kind, producer, offset: start, count: content.length, total: item.content.length, more });
    return { ...metadata(item), content, offset: start, count: content.length, total: item.content.length, more };
  };
  const tools = [];
  if (Object.values(initial).some(value => value.total)) tools.push({ name: 'library_catalog', label: '资料目录', description: 'Discover active applicable legacy Skills, confirmed memories or dated knowledge. Summaries are not full reads or evidence.', parameters: schema({ kind: { type: 'string', enum: ['skills', 'memories', 'knowledge'] }, query: str, offset }, ['kind']), execute: async (_id, args) => {
    shape(args, ['kind', 'query', 'offset']); requireGate(args.kind === 'skills'); const query = text(args.query ?? '', 200, true).toLowerCase(), start = args.offset ?? 0;
    if (!Number.isInteger(start) || start < 0) fail('invalidInput', '目录偏移无效。', 400);
    const items = available(args.kind).map(metadata).filter(item => JSON.stringify(item).toLowerCase().includes(query)), page = items.slice(start, start + 12);
    if (args.kind !== 'skills') for (const item of page) trace(emit, 'hint', item, { kind: args.kind === 'memories' ? 'memory' : 'knowledge', producer });
    return output({ items: page, total: items.length, next: start + 12 < items.length ? start + 12 : null });
  } });
  if (initial.skills.total) tools.push({ name: 'library_skill_use', label: '使用旧文字Skill', description: 'Read an unmigrated active legacy Skill version. Migration is explicit; this text never grants tools or execution.', parameters: schema({ id: str, version, offset, count }, ['id', 'version']), execute: async (_id, args) => {
    shape(args, ['id', 'version', 'offset', 'count']); requireGate(true);
    if (!available('skills').some(item => item.id === args.id && item.version === args.version)) fail('skillUnavailable', '此旧Skill已转换或不可用。');
    const item = host.libraries.skills.select(record.businessScope, [{ id: args.id, version: args.version }])[0], result = slice(item, args, 'skill');
    onSkill({ id: item.id, version: item.version, title: item.title, kind: 'text', producer }); return output(result);
  } });
  if (initial.memories.total || initial.knowledge.total) tools.push({ name: 'library_knowledge_read', label: '读取确认资料', description: 'Read an applicable confirmed memory or rule. Current user request can override style for this turn, not facts or permissions. Conflicting goals require clarification.', parameters: schema({ kind: { type: 'string', enum: ['memories', 'knowledge'] }, id: str, version, offset, count }, ['kind', 'id', 'version']), execute: async (_id, args) => {
    shape(args, ['kind', 'id', 'version', 'offset', 'count']); requireGate(false);
    if (!['memories', 'knowledge'].includes(args.kind)) fail('invalidInput', '未知资料类型。', 400);
    const candidate = available(args.kind).find(item => item.id === args.id && item.version === args.version); if (!candidate) fail('librarySelectionInvalid', '资料已修改、失效、到期或不适用。');
    const scope = args.kind === 'memories' ? applicableMemoryScope(candidate) : scopes.find(value => identity(candidate.scope, value));
    const store = args.kind === 'memories' ? host.libraries.memories : host.knowledgeStore;
    return output(slice(store.select(scope ?? null, [{ id: args.id, version: args.version }])[0], args, args.kind === 'memories' ? 'memory' : 'knowledge'));
  } });
  const kb = knowledgeOn() ? host.knowledgeBase?.overview() : null, retrieved = new Map();
  if (kb?.index.status === 'ready' && kb.embedding.enabled && kb.libraries.some(item => item.enabled)) {
    tools.push({ name: 'knowledge_search', label: '语义检索文档', description: 'Embed a task query with the configured provider (may cost), retrieve bounded passages. Results are knowledge context, not verified business evidence. Read further only when needed.', parameters: schema({ query: str, limit: { type: 'integer', minimum: 1, maximum: 12 } }, ['query']), execute: async (_id, args) => {
      shape(args, ['query', 'limit']); requireGate(false);
      const result = await host.knowledgeBase.search({ query: args.query, limit: args.limit, confirmed: true }, { signal: budget.signal }); requireGate(false);
      budget.resource(result.items.reduce((sum, item) => sum + item.text.length, 0), Math.min(80000, Math.max(1000, Math.floor((model.contextWindow - model.maxTokens) / 4))));
      for (const item of result.items) { retrieved.set(item.documentId, item); trace(emit, 'read', { id: item.documentId, version: item.documentVersion, title: item.title, source: item.id }, { kind: 'document', producer, count: item.text.length, total: item.text.length, more: true }); }
      emit({ type: 'retrieval', query: result.query, sources: result.items }); return output(result);
    } });
    tools.push({ name: 'knowledge_document_read', label: '扩展已检索文档', description: 'Read a bounded section of a document version retrieved in THIS run; no arbitrary document access, no new embedding call.', parameters: schema({ id: str, version, offset, count }, ['id', 'version']), execute: async (_id, args) => {
      shape(args, ['id', 'version', 'offset', 'count']); requireGate(false);
      const prior = retrieved.get(args.id), view = host.knowledgeBase.overview();
      if (!prior || prior.documentVersion !== args.version || view.index.status !== 'ready' || !view.embedding.enabled || !view.libraries.some(item => item.id === prior.libraryId && item.enabled)) fail('knowledgeSourceUnavailable', '来源未在本轮检索、版本已变或索引/资料库已停用。');
      const doc = host.knowledgeBase.document(args.id).document;
      if (doc.version !== args.version || doc.status !== 'ready') fail('knowledgeSourceUnavailable', '文档版本已变化，未读取新正文。');
      return output(slice({ id: doc.id, version: doc.version, title: doc.name, source: 'document-body:' + prior.id, content: doc.content }, args, 'document'));
    } });
  }
  return { tools, prompt: '\n本轮宿主能力开关（关闭不清除历史；旧资料不可当当前规则）：' + JSON.stringify({ skillsEnabled: preferences().skillsEnabled && options.mode !== 'off', knowledgeEnabled: knowledgeOn() }) + '\n按当前意图从小量元数据自动选择，正文按需读取。用户当前表达偏好可仅覆盖本轮，经营目标冲突需说明。目录不是已读，知识不是业务证据；不自动学习或发布：' + JSON.stringify(initial) + (kb ? '\n文档库状态：' + JSON.stringify({ index: kb.index.status, libraries: boundedHints(kb.libraries.filter(item => item.enabled).map(({ id, name, description }) => ({ id, name, description })), 4, 1000, record.taskQuestion) }) : '') };
}
