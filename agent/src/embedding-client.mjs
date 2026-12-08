import { AgentError } from './errors.mjs';

// Bounded OpenAI-compatible embeddings transport for the Knowledge Base module.
// It performs exactly one POST per call: no retry, no fallback, no redirects and no
// unbounded response buffering. Secrets, document text and upstream bodies never
// appear in thrown messages.

export const EMBEDDING_REQUEST_TIMEOUT_MS = 60_000;
export const EMBEDDING_MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
export const EMBEDDING_MAX_VECTOR_DIMENSIONS = 65_536;

const LOOPBACK_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i;

function invalid(message) {
  return new AgentError(400, 'invalidInput', message);
}

// Accepts either a provider base URL ("https://host/v1") or a full embeddings
// endpoint, and always stores the exact endpoint that will be POSTed to.
export function normalizeEmbeddingEndpoint(value) {
  if (typeof value !== 'string') throw invalid('向量服务地址必须是文本。');
  const raw = value.trim();
  if (!raw || raw.length > 2048) throw invalid('向量服务地址不能为空或超过2048字符。');
  let url;
  try { url = new URL(raw); } catch { throw invalid('向量服务地址格式不正确。'); }
  if (!['https:', 'http:'].includes(url.protocol)) throw invalid('向量服务地址必须使用HTTPS，本机回环地址可用HTTP。');
  if (url.protocol === 'http:' && !LOOPBACK_HOST.test(url.hostname)) throw invalid('非本机地址必须使用HTTPS。');
  if (url.username || url.password) throw invalid('向量服务地址不能包含账号或密码。');
  if (url.search) throw invalid('向量服务地址不能包含查询参数。');
  if (url.hash) throw invalid('向量服务地址不能包含片段。');
  let pathname = url.pathname.replace(/\/+$/, '');
  if (!pathname.endsWith('/embeddings')) pathname = `${pathname}/embeddings`;
  url.pathname = pathname;
  url.search = '';
  url.hash = '';
  return url.toString();
}

async function readBounded(response, maxBytes) {
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new AgentError(502, 'embeddingResponseTooLarge', '向量服务返回内容超过大小限制；未保存结果。');
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const parts = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new AgentError(502, 'embeddingResponseTooLarge', '向量服务返回内容超过大小限制；未保存结果。');
        }
        parts.push(Buffer.from(value));
      }
    } finally { reader.releaseLock?.(); }
    return Buffer.concat(parts).toString('utf8');
  }
  if (typeof response.arrayBuffer === 'function') {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) throw new AgentError(502, 'embeddingResponseTooLarge', '向量服务返回内容超过大小限制；未保存结果。');
    return buffer.toString('utf8');
  }
  if (typeof response.text === 'function') {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new AgentError(502, 'embeddingResponseTooLarge', '向量服务返回内容超过大小限制；未保存结果。');
    return text;
  }
  throw new AgentError(502, 'embeddingInvalidResponse', '向量服务没有返回可读取的内容。');
}

export function validateEmbeddingPayload(payload, expectedCount, expectedDimensions = null) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回结构无效。');
  if (!Array.isArray(payload.data)) throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回缺少data数组。');
  if (payload.data.length !== expectedCount) throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回数量与请求不一致。');
  const rows = new Array(expectedCount);
  let dimensions = null;
  for (const row of payload.data) {
    if (!row || typeof row !== 'object') throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回的行结构无效。');
    const { index } = row;
    if (!Number.isSafeInteger(index) || index < 0 || index >= expectedCount) throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回的索引无效。');
    if (rows[index] !== undefined) throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回了重复索引。');
    if (!Array.isArray(row.embedding) || row.embedding.length === 0) throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回的向量为空。');
    if (row.embedding.length > EMBEDDING_MAX_VECTOR_DIMENSIONS) throw new AgentError(502, 'embeddingInvalidResponse', '向量维度超过允许上限。');
    if (dimensions === null) dimensions = row.embedding.length;
    else if (row.embedding.length !== dimensions) throw new AgentError(502, 'embeddingDimensionMismatch', '向量服务返回的维度不一致。');
    const vector = new Array(row.embedding.length);
    for (let i = 0; i < row.embedding.length; i += 1) {
      const value = row.embedding[i];
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回了非有限数值。');
      vector[i] = value;
    }
    rows[index] = vector;
  }
  if (rows.some(row => row === undefined)) throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回缺少索引行。');
  if (expectedDimensions !== null && dimensions !== expectedDimensions) throw new AgentError(502, 'embeddingDimensionMismatch', `向量维度与配置的${expectedDimensions}不一致；未裁剪保存。`);
  return { vectors: rows, dimensions };
}

export async function requestEmbeddings({
  fetch: fetchImpl,
  endpoint,
  apiKey,
  modelId,
  inputs,
  signal,
  timeoutMs = EMBEDDING_REQUEST_TIMEOUT_MS,
  maxBytes = EMBEDDING_MAX_RESPONSE_BYTES,
  expectedDimensions = null,
}) {
  if (typeof fetchImpl !== 'function') throw new AgentError(503, 'embeddingTransportMissing', '未配置向量传输，无法请求向量服务。');
  if (typeof endpoint !== 'string' || !endpoint) throw new AgentError(503, 'embeddingUnconfigured', '向量服务地址尚未配置。');
  if (typeof modelId !== 'string' || !modelId) throw new AgentError(503, 'embeddingUnconfigured', '向量模型尚未配置。');
  if (!Array.isArray(inputs) || inputs.length === 0) throw new AgentError(400, 'invalidInput', '向量请求缺少输入文本。');
  const externalAbort = signal ?? null;
  if (externalAbort?.aborted) throw new AgentError(499, 'requestAborted', '请求已取消。');
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const onAbort = () => controller.abort();
  externalAbort?.addEventListener('abort', onAbort, { once: true });
  try {
    let response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey ?? ''}`,
        },
        body: JSON.stringify({ model: modelId, input: inputs, encoding_format: 'float' }),
        redirect: 'error',
        signal: controller.signal,
      });
    } catch {
      if (externalAbort?.aborted) throw new AgentError(499, 'requestAborted', '请求已取消。');
      if (timedOut) throw new AgentError(504, 'embeddingTimeout', '向量服务请求超时；未自动重试。');
      throw new AgentError(502, 'embeddingUnavailable', '向量服务请求失败；未自动重试。');
    }
    const status = Number(response?.status);
    if (!response || typeof response !== 'object') throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回无效响应。');
    if (!response.ok) throw new AgentError(502, 'embeddingProviderRejected', `向量服务返回HTTP ${Number.isFinite(status) ? status : '错误'}；未自动重试。`);
    let text;
    try {
      text = await readBounded(response, maxBytes);
    } catch (error) {
      if (error instanceof AgentError) throw error;
      if (externalAbort?.aborted) throw new AgentError(499, 'requestAborted', '请求已取消。');
      if (timedOut) throw new AgentError(504, 'embeddingTimeout', '向量服务请求超时；未自动重试。');
      throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回内容无法读取。');
    }
    let payload;
    try { payload = JSON.parse(text); }
    catch { throw new AgentError(502, 'embeddingInvalidResponse', '向量服务返回内容不是有效JSON。'); }
    return validateEmbeddingPayload(payload, inputs.length, expectedDimensions);
  } finally {
    clearTimeout(timer);
    externalAbort?.removeEventListener('abort', onAbort);
  }
}
