import { getModels } from '@earendil-works/pi-ai/compat';
import { normalizeBaseUrl, PROTOCOLS } from './settings.mjs';
import { AgentError, invalid } from './errors.mjs';

const REFERENCES = [
  { provider: 'deepseek', url: 'https://api-docs.deepseek.com/quick_start/pricing' },
  { provider: 'anthropic', url: 'https://platform.claude.com/docs/en/about-claude/models/overview' },
  { provider: 'openai', url: 'https://developers.openai.com/api/docs/models' },
];
// Installed, pinned metadata only; deliberately not the Codex subscription catalog.
const catalog = REFERENCES.flatMap(reference => getModels(reference.provider).map(model => ({ ...reference, model })));
export function recommendation(modelId, protocol) {
  if (!PROTOCOLS.includes(protocol) || typeof modelId !== 'string' || !modelId.trim() || modelId.length > 160) invalid('模型ID或协议无效。');
  const id = modelId.trim();
  const match = catalog.find(row => row.model.id === id || `${row.provider}/${row.model.id}` === id);
  if (!match) return null;
  return {
    modelId: match.model.id, provider: match.provider,
    contextWindow: match.model.contextWindow,
    maxTokens: Math.min(16384, match.model.maxTokens),
    catalogMaxOutput: match.model.maxTokens,
    supportsImages: match.model.input.includes('image'),
    source: '@earendil-works/pi-ai 1.5.0 内置模型目录（非渠道实测）',
    sourceUrl: 'https://www.npmjs.com/package/@earendil-works/pi-ai/v/1.5.0',
    note: '上下文和输出上限来自固定版本目录，渠道可能有不同限制；建议输出16K（不超过目录上限）是本应用起始建议，不是厂商推荐或可用性保证。仅点击应用后填入，仍可手动修改。',
  };
}

export function discoveryConnection(input, settings) {
  if (!input || !PROTOCOLS.includes(input.protocol)) invalid('请选择正确的接口协议。');
  const baseUrl = normalizeBaseUrl(input.baseUrl, input.protocol);
  if (input.apiKey !== undefined && typeof input.apiKey !== 'string') invalid('API Key格式无效。');
  let apiKey = input.apiKey?.trim();
  if (!apiKey) {
    const saved = settings.channels.find(channel => channel.id === input.channelId);
    if (!saved || saved.protocol !== input.protocol || normalizeBaseUrl(saved.baseUrl, saved.protocol) !== baseUrl) invalid('新增渠道或更换地址/协议后，请先填写该渠道的API Key再获取模型。');
    apiKey = saved.apiKey;
  }
  if (!apiKey || apiKey.length > 8192 || /[\r\n]/.test(apiKey)) invalid('请填写有效API Key。');
  return { protocol: input.protocol, baseUrl, apiKey };
}

async function boundedJson(response) {
  if (!response.body) throw new AgentError(502, 'modelListInvalid', '渠道模型列表响应为空。');
  const reader = response.body.getReader();
  let size = 0;
  const buffers = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) throw new AgentError(502, 'modelListTooLarge', '渠道模型目录响应过大，请手动填写模型ID。');
      buffers.push(Buffer.from(value));
    }
    try { return JSON.parse(Buffer.concat(buffers).toString('utf8')); }
    catch { throw new AgentError(502, 'modelListInvalid', '渠道未返回可识别的模型列表，请手动填写模型ID。'); }
  } finally { await reader.cancel().catch(() => {}); }
}

export async function discoverModels(input, settings, { fetch: request = fetch, signal } = {}) {
  const connection = discoveryConnection(input, settings);
  const timeout = AbortSignal.timeout(15000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const anthropic = connection.protocol === 'anthropic-messages';
  const base = new URL(connection.baseUrl + (anthropic ? '/v1/models' : '/models'));
  if (anthropic) base.searchParams.set('limit', '100');
  const headers = anthropic ? { 'x-api-key': connection.apiKey, 'anthropic-version': '2023-06-01', Accept: 'application/json' } : { Authorization: `Bearer ${connection.apiKey}`, Accept: 'application/json' };
  const models = new Map();
  const cursors = new Set();
  let truncated = false;
  try {
    for (let page = 0; page < 5; page++) {
      const response = await request(base, { method: 'GET', headers, signal: requestSignal, redirect: 'error' });
      if (!response.ok) {
        await response.body?.cancel();
        throw new AgentError(502, 'modelListUnavailable', `渠道模型列表请求失败（HTTP ${response.status}），请核对地址/Key；也可手动填写模型ID。`);
      }
      const payload = await boundedJson(response);
      if (!payload || !Array.isArray(payload.data) || payload.data.some(row => !row || typeof row.id !== 'string' || !row.id.trim() || row.id.length > 160)) throw new AgentError(502, 'modelListInvalid', '渠道未返回标准模型目录，请手动填写模型ID。');
      for (const row of payload.data) {
        if (models.has(row.id)) continue;
        if (models.size >= 500) { truncated = true; break; }
        const name = typeof row.display_name === 'string' ? row.display_name : typeof row.name === 'string' ? row.name : row.id;
        models.set(row.id, { id: row.id, name: name.slice(0, 160), recommendation: recommendation(row.id, connection.protocol) });
      }
      const more = payload.has_more === true;
      if (!more) break;
      if (models.size >= 500 || page === 4 || !anthropic || typeof payload.last_id !== 'string' || !payload.last_id || cursors.has(payload.last_id)) { truncated = true; break; }
      cursors.add(payload.last_id);
      base.searchParams.set('after_id', payload.last_id);
    }
    return { models: [...models.values()], truncated, source: 'channel-api' };
  } catch (error) {
    if (error instanceof AgentError) throw error;
    if (signal?.aborted) throw new AgentError(409, 'cancelled', '模型列表读取已取消。');
    if (timeout.aborted) throw new AgentError(504, 'modelListTimeout', '模型列表读取超时，未自动重试。');
    throw new AgentError(502, 'modelListUnavailable', '无法读取渠道模型目录，请检查接口或手动填写模型ID；未自动切换来源。');
  }
}
