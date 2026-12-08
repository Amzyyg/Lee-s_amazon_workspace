import { join } from 'node:path';
import { AgentError, invalid } from './errors.mjs';
import { readJson, writeJson } from './storage.mjs';

export const PROTOCOLS = ['openai-completions', 'openai-responses', 'anthropic-messages'];
export const MODES = {
  'openai-completions': ['none', 'effort', 'deepseek'],
  'openai-responses': ['none', 'effort'],
  'anthropic-messages': ['none', 'budget', 'adaptive'],
};
export const LEVELS = {
  none: ['auto'],
  effort: ['auto', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh'],
  deepseek: ['auto', 'off', 'low', 'medium', 'high'],
  budget: ['auto', 'off', 'low', 'medium', 'high'],
  adaptive: ['auto', 'off', 'low', 'medium', 'high', 'xhigh', 'max'],
};
export const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const DEFAULT_RUN_LIMITS = Object.freeze({ maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: 600 });
export const RUN_LIMIT_FIELDS = Object.freeze({ maxBusinessReads: [1, 10000, '业务读取次数'], maxModelSteps: [1, 1000, '模型调用步数'], timeoutSeconds: [1, 86400, '运行超时秒数'] });
export function normalizeRunLimits(value) {
  if (value === undefined) return { ...DEFAULT_RUN_LIMITS };
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('运行限额必须是完整对象。');
  if (Object.keys(value).length !== Object.keys(RUN_LIMIT_FIELDS).length || !Object.hasOwn(value, 'maxBusinessReads') || !Object.hasOwn(value, 'maxModelSteps') || !Object.hasOwn(value, 'timeoutSeconds')) invalid('运行限额必须完整提供三项，不能只给部分字段。');
  const limits = {};
  for (const [field, [min, max, label]] of Object.entries(RUN_LIMIT_FIELDS)) {
    if (value[field] === null) { limits[field] = null; continue; }
    limits[field] = integer(value[field], min, max, label);
  }
  return limits;
}
function text(value, field, max = 160) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) invalid(`${field}不能为空或超出长度限制。`);
  return value.trim();
}
function flag(value) {
  if (typeof value !== 'boolean') invalid('启用状态必须是布尔值。');
  return value;
}
function integer(value, min, max, field) {
  if (!Number.isSafeInteger(value) || value < min || value > max) invalid(`${field}不在允许范围内。`);
  return value;
}
export function normalizeBaseUrl(value, protocol) {
  let url;
  try { url = new URL(text(value, 'API地址', 2048)); } catch { invalid('API地址格式不正确。'); }
  const loopback = ['localhost', '[::1]'].includes(url.hostname) || /^127(\.\d{1,3}){3}$/.test(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) || url.username || url.password || url.search || url.hash) {
    invalid('API地址必须使用HTTPS（本机地址可用HTTP），且不能含账号、查询参数或片段。');
  }
  let pathname = url.pathname.replace(/\/+$/, '');
  const suffix = { 'openai-completions': '/chat/completions', 'openai-responses': '/responses', 'anthropic-messages': '/messages' }[protocol];
  if (pathname.endsWith(suffix)) pathname = pathname.slice(0, -suffix.length);
  if (!pathname) pathname = '/v1';
  // Anthropic's SDK appends /v1/messages itself; OpenAI appends only /chat/completions or /responses.
  if (protocol === 'anthropic-messages' && pathname.endsWith('/v1')) pathname = pathname.slice(0, -3);
  url.pathname = pathname || '/';
  return url.toString().replace(/\/$/, '');
}
function modelInput(model, protocol, previous) {
  if (!model || typeof model !== 'object') invalid('模型配置无效。');
  const reasoningMode = model.reasoningMode;
  if (!MODES[protocol].includes(reasoningMode)) invalid('协议与思考模式不匹配。');
  const levels = model.thinkingLevels;
  if (!Array.isArray(levels) || !levels.includes('auto') || new Set(levels).size !== levels.length || levels.some(level => !LEVELS[reasoningMode].includes(level))) invalid('思考等级必须包含默认值且符合模型模式。');
  const contextWindow = integer(model.contextWindow, 1024, 4000000, '上下文长度');
  const maxTokens = integer(model.maxTokens, 256, Math.min(contextWindow, 200000), '最大输出');
  if (reasoningMode === 'budget' && levels.some(level => ['low', 'medium', 'high'].includes(level)) && maxTokens < 2048) invalid('Token思考模式的最大输出至少为2048。');
  const supportsImages = model.supportsImages === undefined ? previous?.supportsImages === true : flag(model.supportsImages);
  return { id: text(model.id, '模型ID'), name: text(model.name, '模型名称'), enabled: flag(model.enabled), reasoningMode, thinkingLevels: [...levels], contextWindow, maxTokens, supportsImages };
}
export function resolveSelection(settings, input) {
  if (!input || typeof input !== 'object') invalid('请先选择渠道和模型，或配置全局默认模型。');
  const channel = settings.channels.find(row => row.id === input.channelId);
  const model = channel?.models.find(row => row.id === input.modelId);
  if (!channel?.enabled || !model?.enabled || !channel.apiKey) throw new AgentError(400, 'modelUnavailable', '所选渠道或模型不可用，请在设置中启用或重新选择。');
  if (!model.thinkingLevels.includes(input.thinkingLevel)) invalid('所选模型不支持该思考等级。');
  return { channel, model, selection: { channelId: channel.id, modelId: model.id, thinkingLevel: input.thinkingLevel } };
}
function storedRunLimits(value) {
  try { return normalizeRunLimits(value); }
  catch (error) { throw error instanceof AgentError && error.code === 'invalidInput' ? new AgentError(503, 'settingsInvalid', '模型配置文件格式无效。') : error; }
}
export class SettingsStore {
  constructor(directory) { this.file = join(directory, 'models.json'); }
  read() {
    const result = readJson(this.file, { revision: 0, channels: [], defaultSelection: null });
    if (!Number.isSafeInteger(result.revision) || !Array.isArray(result.channels)) throw new AgentError(503, 'settingsInvalid', '模型配置文件格式无效。');
    return result;
  }
  // Stored runLimits is normalized on read only; a malformed stored value fails like other invalid config.
  runLimits() { return storedRunLimits(this.read().runLimits); }
  public() {
    const settings = this.read();
    return { ...settings, runLimits: storedRunLimits(settings.runLimits), channels: settings.channels.map(({ apiKey, ...channel }) => ({ ...channel, models: channel.models.map(model => ({ ...model, supportsImages: model.supportsImages === true })), hasKey: Boolean(apiKey), maskedKey: apiKey ? '••••••••' : null })) };
  }
  save(input) {
    const current = this.read();
    if (!input || input.revision !== current.revision) throw new AgentError(409, 'settingsConflict', '配置已更新，请重新加载后再保存。');
    if (!Array.isArray(input.channels) || input.channels.length > 50) invalid('渠道配置无效，最多50条。');
    const ids = new Set();
    const channels = input.channels.map(channel => {
      if (!channel || !ID.test(channel.id) || ids.has(channel.id)) invalid('渠道ID无效或重复。');
      ids.add(channel.id);
      if (!PROTOCOLS.includes(channel.protocol)) invalid('仅支持已确认的三种接口协议。');
      const previous = current.channels.find(row => row.id === channel.id);
      if (channel.apiKey !== undefined && typeof channel.apiKey !== 'string') invalid('API Key格式无效。');
      const apiKey = channel.apiKey?.trim() || previous?.apiKey;
      if (!apiKey || apiKey.length > 8192 || /[\r\n]/.test(apiKey)) invalid('请填写有效API Key。');
      if (!Array.isArray(channel.models) || !channel.models.length || channel.models.length > 50) invalid('每个渠道需要1至50个模型。');
      const models = channel.models.map(row => modelInput(row, channel.protocol, previous?.models.find(saved => saved.id === row?.id)));
      if (new Set(models.map(row => row.id)).size !== models.length) invalid('同一渠道的模型ID不能重复。');
      return { id: channel.id, name: text(channel.name, '渠道名称'), baseUrl: normalizeBaseUrl(channel.baseUrl, channel.protocol), protocol: channel.protocol, enabled: flag(channel.enabled), apiKey, models };
    });
    // Omitted runLimits keeps the current effective values; an explicit object is validated as a whole.
    const runLimits = input.runLimits === undefined ? storedRunLimits(current.runLimits) : normalizeRunLimits(input.runLimits);
    const next = { revision: current.revision + 1, channels, runLimits, defaultSelection: null };
    if (input.defaultSelection !== null) next.defaultSelection = resolveSelection(next, input.defaultSelection).selection;
    writeJson(this.file, next);
    return this.public();
  }
  resolve(input) { return resolveSelection(this.read(), input); }
}
