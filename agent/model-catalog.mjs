import { getSupportedThinkingLevels } from '@earendil-works/pi-ai';
import { getBuiltinProviders, getBuiltinModels } from '@earendil-works/pi-ai/providers/all';
import { channelError, normalizedUrl, thinkingLevels } from './channel-store.mjs';
import { modelProtocols } from './runtime.mjs';

const responseLimit = 2 * 1024 * 1024;
const builtinModels = new Map();
for (const provider of getBuiltinProviders()) {
  for (const model of getBuiltinModels(provider)) {
    const matches = builtinModels.get(model.id) ?? [];
    matches.push(model);
    builtinModels.set(model.id, matches);
  }
}

function smallestLimit(models, property) {
  const values = models.map(model => model[property]).filter(value => Number.isSafeInteger(value) && value > 0);
  return values.length ? Math.min(...values) : null;
}

export function suggestLimits(id) {
  const matches = builtinModels.get(id) ?? [];
  const levels = matches.map(getSupportedThinkingLevels);
  return {
    id,
    contextWindow: smallestLimit(matches, 'contextWindow'),
    maxTokens: smallestLimit(matches, 'maxTokens'),
    thinking: matches.length ? thinkingLevels.filter(level => levels.every(supported => supported.includes(level))) : [],
    known: matches.length > 0,
  };
}

function unavailable() {
  return channelError(502, 'modelListUnavailable', '无法获取模型列表，可手动输入模型。');
}

async function readPage(response, budget, signal) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      budget.remaining -= value.byteLength;
      if (budget.remaining < 0) throw unavailable();
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function fetchModelList({ protocol, baseUrl, key }, fetchImpl = fetch) {
  if (!modelProtocols.includes(protocol) || typeof key !== 'string' || !key.trim()) {
    throw channelError(422, 'invalidChannel', '协议、地址或密钥无效。');
  }
  const url = new URL(normalizedUrl(baseUrl));
  const paged = protocol === modelProtocols[2];
  url.pathname = url.pathname.replace(/\/+$/, '') + (paged ? '/v1/models' : '/models');
  const headers = paged ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } :
    { Authorization: 'Bearer ' + key };
  const signal = AbortSignal.timeout(15000);
  const budget = { remaining: responseLimit };
  const ids = new Set();
  const cursors = new Set();
  try {
    while (true) {
      signal.throwIfAborted();
      const response = await fetchImpl(url.href, { method: 'GET', headers, redirect: 'error', signal });
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        if (response.status === 401 || response.status === 403) {
          throw channelError(502, 'keyRejected', '上游拒绝了密钥，请检查后再试。');
        }
        throw unavailable();
      }
      const page = await readPage(response, budget, signal);
      signal.throwIfAborted();
      if (!Array.isArray(page?.data)) throw unavailable();
      for (const model of page.data) {
        if (typeof model?.id !== 'string' || !model.id.trim()) throw unavailable();
        if (!model.id.includes(key)) ids.add(model.id);
      }
      if (!paged || page.has_more === false || page.has_more === undefined) break;
      const cursor = page.last_id;
      if (page.has_more !== true || typeof cursor !== 'string' || !cursor || cursors.has(cursor) ||
          cursor.includes(key)) throw unavailable();
      cursors.add(cursor);
      url.searchParams.set('after_id', cursor);
    }
    return [...ids].map(suggestLimits);
  } catch (error) {
    if (error.code === 'keyRejected') {
      throw channelError(502, 'keyRejected', '上游拒绝了密钥，请检查后再试。');
    }
    throw unavailable();
  }
}
