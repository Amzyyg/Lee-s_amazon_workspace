import { AgentError, invalid } from './errors.mjs';
export const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export function shape(value, allowed) { if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) invalid('资产字段无效。'); return value; }
export function text(value, max = 200, empty = false) { if (typeof value !== 'string' || (!empty && !value.trim()) || value.length > max) invalid(`文字长度须${empty ? '不超过' : '为1..'}${max}。`); return value.trim(); }
export function positive(value) { if (!Number.isSafeInteger(value) || value < 1) invalid('需要正整数版本。'); return value; }
export function strings(value = [], max = 30) { if (!Array.isArray(value) || value.length > max) invalid('列表超限。'); const result = value.map(item => text(item, 160)); if (new Set(result).size !== result.length) invalid('列表不可重复。'); return result; }
export function refs(value = [], max = 20) { if (!Array.isArray(value) || value.length > max) invalid('引用列表超限。'); const result = value.map(item => { shape(item, ['id', 'version']); return { id: text(item.id, 160), version: positive(item.version) }; }); if (new Set(result.map(item => item.id)).size !== result.length) invalid('引用不可重复。'); return result; }
export function fail(code, message, status = 409) { throw new AgentError(status, code, message); }
export const now = () => new Date().toISOString();
export function versionCheck(actual, expected) { if (positive(expected) !== actual) fail('assetVersionConflict', '版本已变化，请重新加载；未覆盖其他修改。'); }
export function latest(entries) { return [...new Map(entries.map(entry => [entry.id, entry])).values()]; }
export function guideRefs(value = []) { if (!Array.isArray(value) || value.length > 5) invalid('指南最多5项。'); return value.map(item => { shape(item, ['kind', 'id', 'version', 'resourceId']); if (!['method', 'resource'].includes(item.kind)) invalid('指南类型无效。'); return { kind: item.kind, id: text(item.id, 160), version: positive(item.version), ...(item.kind === 'resource' ? { resourceId: text(item.resourceId, 180) } : {}) }; }); }
