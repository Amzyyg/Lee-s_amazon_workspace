import { randomUUID } from 'node:crypto';
import { mkdirSync, openSync, closeSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSessionFile } from './session-files.mjs';

export const thinkingLevels = ['low', 'medium', 'high', 'xhigh'];

export function channelError(status, code, message, usedBy) {
  return Object.assign(new Error(message), { status, code, usedBy });
}

function invalidChannel() {
  return channelError(422, 'invalidChannel', '渠道或模型设置无效。');
}

function checkMode(path, mask) {
  if (process.platform !== 'win32' && (statSync(path).mode & mask) !== 0) {
    throw channelError(503, 'settingsUnavailable', '设置存储权限不安全。');
  }
}

export function normalizedUrl(value) {
  const url = typeof value === 'string' && URL.parse(value);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash) throw invalidChannel();
  return url.href;
}

function text(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function importChannels(channels) {
  return channels.map(({ id, api, baseUrl, apiKey, models }) => ({
    id, name: id, api, baseUrl, apiKey, enabled: true,
    models: models.map(({ id, reasoning, thinking }) => ({
      id, enabled: true, reasoning: reasoning === true, contextWindow: null, maxTokens: null,
      thinking: reasoning === true ? thinkingLevels.filter(level => (thinking ?? ['low']).includes(level)) : [],
    })),
  }));
}

export function publicChannels(channels) {
  const keys = channels.map(channel => channel.apiKey).filter(Boolean);
  function safe(value) {
    return keys.some(key => value.includes(key)) ? '' : value;
  }
  return channels.map(({ id, name, api, baseUrl, apiKey, enabled, models }) => ({
    id: safe(id), name: safe(name), protocol: safe(api), baseUrl: safe(baseUrl), hasKey: Boolean(apiKey), enabled,
    models: models.map(({ id, enabled, thinking, contextWindow = null, maxTokens = null }) => ({
      id: safe(id), enabled, thinking: [...thinking], contextWindow, maxTokens,
    })),
  }));
}

function modelDraft(draft, models, current) {
  if (!draft || !text(draft.id) || typeof draft.enabled !== 'boolean' || !Array.isArray(draft.thinking) ||
      draft.thinking.some(level => !thinkingLevels.includes(level)) ||
      models.some(item => item !== current && item.id === draft.id.trim())) throw invalidChannel();
  const { contextWindow = null, maxTokens = null } = draft;
  if ([contextWindow, maxTokens].some(limit => limit !== null && (!Number.isSafeInteger(limit) || limit <= 0))) {
    throw invalidChannel();
  }
  const thinking = thinkingLevels.filter(level => draft.thinking.includes(level));
  const reasoning = draft.reasoning ?? thinking.length > 0;
  return { id: draft.id.trim(), enabled: draft.enabled, thinking, reasoning, contextWindow, maxTokens };
}

function addModels(target, drafts) {
  if (!Array.isArray(drafts)) throw invalidChannel();
  for (const draft of drafts) {
    if (draft && Object.hasOwn(draft, 'reasoning')) throw invalidChannel();
    target.push(modelDraft(draft, target));
  }
}

export function createChannelStore({ settingsDirectory, channels, protocols }) {
  const directory = settingsDirectory ? join(settingsDirectory, 'channel-settings') : null;
  const path = directory ? join(directory, 'store.json') : null;
  const legacy = settingsDirectory ? join(settingsDirectory, 'settings.json') : null;
  const imported = importChannels(channels);

  function read() {
    try {
      const stored = path ? readSessionFile(path) : null;
      if (stored) {
        checkMode(directory, 0o077);
        checkMode(path, 0o177);
        return stored;
      }
      return { ...(legacy ? readSessionFile(legacy) : null), channels: structuredClone(imported) };
    } catch (error) {
      if (error.code === 'settingsUnavailable') throw error;
      throw channelError(500, 'serviceError', '无法读取设置。');
    }
  }

  function write(document) {
    let temporary;
    try {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      checkMode(directory, 0o077);
      temporary = join(directory, randomUUID() + '.tmp');
      const fd = openSync(temporary, 'wx', 0o600);
      try {
        writeFileSync(fd, JSON.stringify(document));
      } finally {
        closeSync(fd);
      }
      renameSync(temporary, path);
    } catch (error) {
      if (temporary) {
        try { rmSync(temporary, { force: true }); } catch { /* Report the original failure. */ }
      }
      if (error.code === 'settingsUnavailable') throw error;
      throw channelError(500, 'serviceError', '无法保存设置。');
    }
  }

  function change(previous, { op, channel, channelId, model, models, modelId, patch }) {
    if (!['createChannel', 'updateChannel', 'deleteChannel', 'createModel', 'createModels', 'updateModel', 'deleteModel'].includes(op)) {
      throw channelError(400, 'invalidRequest', '请求无效。');
    }
    const keys = previous.map(item => item.apiKey).concat(channel?.key, patch?.key).filter(text);
    const drafts = op === 'createChannel' ? channel?.models : models;
    const modelIds = Array.isArray(drafts) ? drafts.map(item => item?.id) : [];
    const publicFields = [channel?.name, channel?.baseUrl, patch?.name, patch?.baseUrl, model?.id, patch?.id].concat(modelIds);
    if (publicFields.some(value => text(value) && keys.some(key => value.includes(key.trim())))) {
      throw invalidChannel();
    }
    const next = structuredClone(previous);
    if (op === 'createChannel') {
      if (!channel || !text(channel.key) || !text(channel.name) || !protocols.includes(channel.protocol) ||
          typeof channel.enabled !== 'boolean') throw invalidChannel();
      const models = [];
      if (channel.models !== undefined) addModels(models, channel.models);
      next.push({ id: randomUUID(), name: channel.name.trim(), api: channel.protocol,
        baseUrl: normalizedUrl(channel.baseUrl), apiKey: channel.key.trim(), enabled: channel.enabled, models });
      return next;
    }
    const target = next.find(item => item.id === channelId);
    if (!target) throw channelError(404, 'notFound', '渠道不存在。');
    if (op === 'deleteChannel') return next.filter(item => item !== target);
    if (op === 'updateChannel') {
      if (!patch || (patch.name !== undefined && !text(patch.name)) ||
          (patch.protocol !== undefined && !protocols.includes(patch.protocol)) ||
          (patch.enabled !== undefined && typeof patch.enabled !== 'boolean') ||
          (patch.key !== undefined && !text(patch.key))) throw invalidChannel();
      if (patch.baseUrl !== undefined) {
        const baseUrl = normalizedUrl(patch.baseUrl);
        if (patch.key === undefined && baseUrl !== normalizedUrl(target.baseUrl)) {
          throw channelError(422, 'keyRequired', '更改地址时请重新输入密钥。');
        }
        target.baseUrl = baseUrl;
      }
      if (patch.name !== undefined) target.name = patch.name.trim();
      if (patch.protocol !== undefined) target.api = patch.protocol;
      if (patch.key !== undefined) target.apiKey = patch.key.trim();
      if (patch.enabled !== undefined) target.enabled = patch.enabled;
      return next;
    }
    if (op === 'createModel' || op === 'createModels') {
      addModels(target.models, op === 'createModel' ? [model] : models);
      return next;
    }
    const current = target.models.find(item => item.id === modelId);
    if (!current) throw channelError(404, 'notFound', '模型不存在。');
    if (op === 'deleteModel') {
      target.models = target.models.filter(item => item !== current);
      return next;
    }
    const reasoning = patch?.thinking === undefined ? current.reasoning : undefined;
    target.models[target.models.indexOf(current)] = modelDraft({ ...current, ...patch, reasoning }, target.models, current);
    return next;
  }

  return { read, write, change };
}
