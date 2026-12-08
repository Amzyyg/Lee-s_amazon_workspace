import { invalid } from './errors.mjs';
export function businessDate() { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()); return ['year', 'month', 'day'].map(type => parts.find(item => item.type === type).value).join('-'); }
export function validDate(value) { return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value; }
export function validity(input, required = false) {
  const validFrom = input.validFrom ?? null, validTo = input.validTo ?? null;
  if ((validFrom === null) !== (validTo === null) || validFrom !== null && (!validDate(validFrom) || !validDate(validTo) || validFrom > validTo) || required && validFrom === null) invalid('目标需要有效的起止日期；偏好可无期限，日期不能倒置。');
  return { validFrom, validTo };
}
export const inWindow = (item, at = businessDate()) => (!item.validFrom || item.validFrom <= at) && (!item.validTo || item.validTo >= at);
export const sameProduct = (a, b) => a && b && ['sourceAccount', 'marketId', 'asin'].every(key => a[key] === b[key]);
export const productKey = value => [value.sourceAccount, value.marketId, value.asin].join('/');
export function knowledgeScopes(record) { return record.businessScope ? [record.businessScope] : record.knowledgeProducts ?? []; }
export function rankMetadata(items, question = '') {
  const terms = [...new Set((question.toLowerCase().match(/[a-z0-9_-]{2,}|[\u4e00-\u9fff]{2,}/g) ?? []).flatMap(term => /^[\u4e00-\u9fff]+$/.test(term) ? Array.from({ length: Math.max(1, term.length - 1) }, (_, index) => term.slice(index, index + 2)) : [term]))];
  return items.map((item, index) => { const hay = [item.title, item.description, item.summary, ...(item.tags ?? []), ...(item.triggers ?? [])].join(' ').toLowerCase(); return { item, index, score: terms.reduce((sum, term) => sum + (hay.includes(term) ? term.length : 0), 0) }; }).sort((a, b) => b.score - a.score || a.index - b.index).map(row => row.item);
}
export function boundedHints(items, maxItems, maxCharacters, question) {
  const result = []; let used = 0;
  for (const item of rankMetadata(items, question)) { const size = JSON.stringify(item).length; if (result.length >= maxItems) break; if (used + size > maxCharacters) continue; result.push(item); used += size; }
  return result;
}
export function trace(emit, phase, item, { kind, producer = 'main', offset = 0, count = 0, total = 0, more = false } = {}) {
  const source = { kind, id: item.id, version: item.version, title: item.title ?? item.name, producer, source: item.source ?? '', offset, count, total, more, recordedAt: new Date().toISOString(), ...(item.matchedProducts ? { matchedProducts: item.matchedProducts } : {}) };
  emit({ type: 'knowledge', phase, source }); return source;
}
