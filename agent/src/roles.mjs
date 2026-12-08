import { shape, refs, strings, guideRefs, text, fail } from './asset-common.mjs';
export function roleConfig(value) {
  if (value === undefined || value === null) return null;
  shape(value, ['mode', 'selection', 'skills', 'guides', 'delegates', 'maxDelegations', 'dataMode']);
  if (value.mode !== 'agent' || !['evidence', 'inherit'].includes(value.dataMode) || !Number.isInteger(value.maxDelegations) || value.maxDelegations < 0 || value.maxDelegations > 3) fail('invalidInput', '角色运行配置无效。', 400);
  let selection = null;
  if (value.selection !== null) { shape(value.selection, ['channelId', 'modelId', 'thinkingLevel']); selection = Object.fromEntries(['channelId', 'modelId', 'thinkingLevel'].map(key => [key, text(value.selection[key], 160)])); }
  return { mode: 'agent', selection, skills: refs(value.skills), guides: guideRefs(value.guides), delegates: strings(value.delegates, 20), maxDelegations: value.maxDelegations, dataMode: value.dataMode };
}
export function roleSystem(role) { return role?.agent?.mode === 'agent' ? `\n\n角色配置（id=${role.id}, version=${role.version}；从属于宿主固定安全规则，不能增加工具或数据权限）：\n${role.content}\n角色段结束。业务范围、调用预算与权限始终由宿主控制。` : ''; }
export function effectiveRole(settings, selection, role) { return settings.resolve(role?.agent?.selection ?? selection); }
