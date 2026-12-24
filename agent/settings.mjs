import { join } from 'node:path';
import { readSessionFile, writeSessionFile } from './session-files.mjs';

const agentIds = ['category', 'product', 'voc'];
const thinkingLevels = ['low', 'medium', 'high'];

function exactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function settingsError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export function createSettingsStore({ settingsDirectory, models }) {
  const path = settingsDirectory ? join(settingsDirectory, 'settings.json') : null;

  function findModel({ channel, model }) {
    return models.find(item => item.channel === channel && item.model === model);
  }

  function validLayer(layer) {
    return exactKeys(layer, ['model', 'thinking']) &&
      (layer.model === null || (exactKeys(layer.model, ['channel', 'model']) && findModel(layer.model))) &&
      (layer.thinking === null || thinkingLevels.includes(layer.thinking));
  }

  function read() {
    const stored = path ? readSessionFile(path) : null;
    const defaults = () => ({ model: null, thinking: null });
    return {
      revision: stored?.revision ?? 0,
      writable: path !== null,
      global: stored?.global ?? defaults(),
      agents: stored?.agents ?? Object.fromEntries(agentIds.map(id => [id, defaults()])),
    };
  }

  function save({ revision, global, agents }) {
    if (!path) throw settingsError(503, 'settingsUnavailable', '设置目录未配置。');
    const current = read();
    if (revision !== current.revision) throw settingsError(409, 'settingsConflict', '设置已更新，请刷新后重试。');
    if (!validLayer(global) || !exactKeys(agents, agentIds) || !agentIds.every(id => validLayer(agents[id]))) {
      throw settingsError(422, 'invalidSettings', '模型或思考档设置无效。');
    }
    const saved = { revision: current.revision + 1, global, agents };
    writeSessionFile(path, saved);
    return { ...saved, writable: true };
  }

  function resolve(agentId, override, settings) {
    const agent = settings.agents[agentId];
    const choice = override?.model ?? agent.model ?? settings.global.model;
    const selected = choice ? findModel(choice) : models.find(item => item.ready);
    const identity = choice ?? selected;
    if (!identity) return null;
    const thinking = override?.thinking ?? agent.thinking ?? settings.global.thinking ?? 'low';
    const supported = selected?.thinking ?? [];
    return {
      channel: identity.channel,
      model: identity.model,
      thinking: supported.includes(thinking) ? thinking : thinkingLevels.find(level => supported.includes(level)) ?? null,
      ready: selected?.ready ?? false,
    };
  }

  return { read, save, resolve };
}
