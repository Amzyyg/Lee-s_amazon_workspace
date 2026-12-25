import { join } from 'node:path';
import { channelError, createChannelStore, publicChannels, thinkingLevels } from './channel-store.mjs';
import { readSessionFile, writeSessionFile } from './session-files.mjs';

const agentIds = ['category', 'product', 'voc'];
const settingNames = { global: '全局默认', category: '类目市场调研', product: '指定产品调研', voc: 'VOC 分析' };

function exactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function sameModel(left, right) {
  return left?.channel === right?.channel && left?.model === right?.model;
}

export function createSettingsStore({ settingsDirectory, models, channels, listModels, protocols }) {
  const path = settingsDirectory ? join(settingsDirectory, 'settings.json') : null;
  const channelStore = channels === undefined ? null : createChannelStore({ settingsDirectory, channels, protocols });

  function catalog(snapshot) {
    if (!channelStore) return models;
    const enabled = snapshot.filter(channel => channel.enabled).map(channel => ({
      ...channel, models: channel.models.filter(model => model.enabled),
    }));
    return listModels(enabled).map(row => ({
      ...row,
      thinking: enabled.find(channel => channel.id === row.channel).models.find(model => model.id === row.model).thinking,
    }));
  }

  function settingsOf(stored) {
    const defaults = () => ({ model: null, thinking: null });
    return {
      revision: stored?.revision ?? 0,
      writable: path !== null,
      global: stored?.global ?? defaults(),
      agents: stored?.agents ?? Object.fromEntries(agentIds.map(id => [id, defaults()])),
    };
  }

  function read() {
    return settingsOf(channelStore ? channelStore.read() : path ? readSessionFile(path) : null);
  }

  function requireRevision(revision, current) {
    if (!path) throw channelError(503, 'settingsUnavailable', '设置目录未配置。');
    if (revision !== current.revision) {
      throw channelError(409, 'settingsConflict', '设置已更新，请刷新后重试。');
    }
  }

  function validLayer(layer, available) {
    return exactKeys(layer, ['model', 'thinking']) &&
      (layer.model === null || (exactKeys(layer.model, ['channel', 'model']) &&
        available.some(item => sameModel(item, layer.model)))) &&
      (layer.thinking === null || thinkingLevels.includes(layer.thinking));
  }

  function save({ revision, global, agents }) {
    const stored = channelStore?.read();
    const current = channelStore ? settingsOf(stored) : read();
    requireRevision(revision, current);
    const available = catalog(stored?.channels);
    if (!validLayer(global, available) || !exactKeys(agents, agentIds) ||
        !agentIds.every(id => validLayer(agents[id], available))) {
      throw channelError(422, 'invalidSettings', '模型或思考档设置无效。');
    }
    const saved = { revision: current.revision + 1, global, agents };
    if (channelStore) {
      channelStore.write({ ...saved, channels: stored.channels });
    } else {
      writeSessionFile(path, saved);
    }
    return { ...saved, writable: true };
  }

  function resolveWith(agentId, override, settings, available) {
    const agent = agentId === 'global' ? {} : settings.agents[agentId];
    const choice = override?.model ?? agent.model ?? settings.global.model;
    const selected = choice ? available.find(item => sameModel(item, choice)) : available.find(item => item.ready);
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

  function getChannels() {
    return channelStore.read().channels;
  }

  function resolve(agentId, override, settings, snapshot) {
    const available = catalog(channelStore ? snapshot ?? getChannels() : undefined);
    return resolveWith(agentId, override, settings, available);
  }

  function channelView(stored) {
    const { revision, writable } = settingsOf(stored);
    return { revision, writable, channels: publicChannels(stored.channels) };
  }

  function readChannels() {
    return channelView(channelStore.read());
  }

  function saveChannels(change) {
    const stored = channelStore.read();
    const current = settingsOf(stored);
    requireRevision(change.revision, current);
    const next = channelStore.change(stored.channels, change);
    const before = catalog(stored.channels);
    const after = catalog(next);
    const usedBy = ['global', ...agentIds].filter(id => {
      const prior = resolveWith(id, undefined, current, before);
      const later = resolveWith(id, undefined, current, after);
      const layer = id === 'global' ? current.global : current.agents[id];
      const savedThinking = layer.thinking ?? current.global.thinking;
      return (prior?.ready && (!later?.ready || !sameModel(prior, later))) ||
        (layer.model && before.some(item => sameModel(item, layer.model)) &&
          !after.some(item => sameModel(item, layer.model))) ||
        (savedThinking !== null && prior?.thinking === savedThinking && later?.thinking !== savedThinking);
    });
    if (usedBy.length) {
      throw channelError(409, 'channelInUse', `以下设置正在使用此渠道、模型或思考档：${usedBy.map(id => settingNames[id]).join('、')}。`, usedBy);
    }
    const saved = { revision: current.revision + 1, global: current.global, agents: current.agents, channels: next };
    channelStore.write(saved);
    return channelView(saved);
  }

  return { read, save, resolve, getChannels, readChannels, saveChannels };
}
