import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { readJson, writeJson } from './storage.mjs';
import { shape, text, strings, latest, versionCheck, fail, now } from './asset-common.mjs';
import { validity, validDate, businessDate, inWindow, sameProduct, productKey } from './knowledge-context.mjs';
const identity = value => { shape(value, ['sourceAccount', 'marketId', 'asin']); return Object.fromEntries(['sourceAccount', 'marketId', 'asin'].map(key => [key, text(value[key], 160)])); };
export function cardFields(input) {
  shape(input, ['title', 'summary', 'body', 'tags', 'targetType', 'targetId', 'market', 'source', 'kind', 'window', 'version', 'publish', 'validFrom', 'validTo', 'reviewAfter']);
  if (!['general', 'category', 'series', 'product'].includes(input.targetType) || !['fact', 'pattern'].includes(input.kind)) fail('invalidInput', '卡片类型无效。', 400);
  if (input.publish !== undefined && typeof input.publish !== 'boolean') fail('invalidInput', '启用状态无效。', 400);
  if (input.reviewAfter != null && !validDate(input.reviewAfter)) fail('invalidInput', '复核日期无效。', 400);
  return { title: text(input.title, 100), ...(input.summary !== undefined ? { summary: text(input.summary, 500, true) } : {}), body: text(input.body, 12000), tags: strings(input.tags, 20), targetType: input.targetType, targetId: input.targetType === 'general' ? '' : text(input.targetId, 160), market: text(input.market ?? '', 160, true), source: text(input.source, 1000), kind: input.kind, window: text(input.window ?? '', 1000, true), ...validity(input), reviewAfter: input.reviewAfter ?? null };
}
export class ProductKnowledgeStore {
  constructor(directory) { this.file = join(directory, 'product-knowledge.json'); }
  read() { const data = readJson(this.file, { schemaVersion: 1, entries: [], bindings: [] }); if (data?.schemaVersion !== 1 || !Array.isArray(data.entries) || !Array.isArray(data.bindings)) fail('storageReadFailed', '产品知识无法读取，未覆盖。', 503); return data; }
  list() { const data = this.read(); return { items: latest(data.entries), bindings: data.bindings }; }
  history(id) { const items = this.read().entries.filter(item => item.id === id); if (!items.length) fail('assetNotFound', '卡片不存在。', 404); return { items }; }
  save(input, id = null) {
    const fields = cardFields(input), data = this.read(), old = id ? latest(data.entries).find(item => item.id === id) : null;
    if (id && !old) fail('assetNotFound', '卡片不存在。', 404); if (old) versionCheck(old.version, input.version);
    if (!old && latest(data.entries).length >= 500) fail('assetLimit', '产品卡片最多500条。');
    const entry = { ...fields, id: old?.id ?? randomUUID(), version: (old?.version ?? 0) + 1, status: input.publish ? 'active' : 'draft', createdAt: old?.createdAt ?? now(), updatedAt: now(), editedBy: 'human' };
    data.entries.push(entry); writeJson(this.file, data); return entry;
  }
  retire(id, input) { shape(input, ['version']); const data = this.read(), old = latest(data.entries).find(item => item.id === id); if (!old) fail('assetNotFound', '卡片不存在。', 404); versionCheck(old.version, input.version); const entry = { ...old, status: 'retired', version: old.version + 1, updatedAt: now() }; data.entries.push(entry); writeJson(this.file, data); return entry; }
  bind(input) {
    shape(input, ['identity', 'category', 'series', 'product']); const bound = { identity: identity(input.identity), category: text(input.category ?? '', 160, true), series: text(input.series ?? '', 160, true), product: text(input.product ?? '', 160, true), source: 'manual', updatedAt: now() };
    const data = this.read(), index = data.bindings.findIndex(item => sameProduct(item.identity, bound.identity)); if (index < 0) data.bindings.push(bound); else data.bindings[index] = bound;
    writeJson(this.file, data); return bound;
  }
  search(scope, query = '') { return this.searchMany(scope ? [scope] : [], query); }
  searchMany(scopes = [], query = '') {
    const data = this.read(), q = text(query, 200, true).toLowerCase(), at = businessDate();
    return latest(data.entries).filter(item => item.status === 'active' && (!q || [item.title, ...item.tags].join(' ').toLowerCase().includes(q))).flatMap(item => {
      const matches = scopes.filter(scope => { const bound = data.bindings.find(row => sameProduct(row.identity, scope)); return (!item.market || item.market === scope.marketId) && (item.targetType === 'general' || bound?.[item.targetType] === item.targetId) && inWindow(item, scope.endDate ?? at); });
      if (!matches.length && !(item.targetType === 'general' && !item.market && inWindow(item, at) && !scopes.length)) return [];
      const { body, ...metadata } = item;
      return [{ ...metadata, summary: item.summary ?? body.slice(0, 180), summarySource: item.summary === undefined ? 'legacy-prefix' : 'explicit', reviewDue: Boolean(item.reviewAfter && item.reviewAfter < at), matchedProducts: matches.map(productKey) }];
    });
  }
  resolve(scope, id, version) { return this.resolveMany(scope ? [scope] : [], id, version); }
  resolveMany(scopes, id, version) { const item = this.searchMany(scopes).find(item => item.id === id && item.version === version); if (!item) fail('cardUnavailable', '卡片已修改、停用、到期或不适用于当前范围。'); return { ...this.history(id).items.find(entry => entry.version === version), matchedProducts: item.matchedProducts }; }
}
