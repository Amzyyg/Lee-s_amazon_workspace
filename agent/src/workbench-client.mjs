import { AgentError } from './errors.mjs';
import { prepareOperation } from './workbench-catalog.mjs';
const fail = (code, message) => new AgentError(503, code, message);
const unsafe = /^(?:raw|rawJson|rawPayload|payload|responseBody|requestBody|credentials?|apiKey|token|accessToken|secret|password|headers|command|log|logs|logPath|internalKey)$/i;
export function projectResponse(operation, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('workbenchInvalid', '工作台响应不是对象。');
  const truncatedPaths = [];
  function clean(value, path, depth = 0) {
    if (depth > 24) throw fail('workbenchInvalid', '工作台响应层级超限。');
    if (Array.isArray(value)) {
      const metadata = /(?:^|\.)(?:nodes|missingDates|totals|windows|columns)$/.test(path);
      const limit = metadata ? 400 : 50;
      if (value.length > limit) truncatedPaths.push(path);
      return value.slice(0, limit).map((v, i) => clean(v, `${path}[${i}]`, depth + 1));
    }
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([k]) => !unsafe.test(k) && !['__proto__', 'constructor', 'prototype'].includes(k)).map(([k, v]) => [k, clean(v, `${path}.${k}`, depth + 1)]));
    if (typeof value === 'string' && value.length > 12000) { truncatedPaths.push(path); return value.slice(0, 12000); }
    return value;
  }
  const data = Object.fromEntries(operation.fields.filter(k => Object.hasOwn(body, k)).map(k => [k, clean(body[k], k)]));
  if (!Object.keys(data).length) throw fail('workbenchInvalid', '工作台响应缺少已确认业务字段，未将空投影当无数据。');
  if (Buffer.byteLength(JSON.stringify(data)) > 120000) throw fail('workbenchTooLarge', '证据超过120KB，请缩小范围或页大小；未将部分数据冒充完整。');
  const rows = Array.isArray(data.rows) && !(data.item != null && data.rows.length === 0) ? data.rows : null;
  const total = [data.total, data.totalRows, data.count].find(Number.isSafeInteger) ?? null;
  return { data, projection: { truncatedPaths, returnedRows: rows?.length ?? null, totalRows: total, page: data.page ?? data.queryEcho?.page ?? null, pageSize: data.pageSize ?? data.queryEcho?.pageSize ?? null,
    partial: truncatedPaths.length > 0 || body.truncated === true || body.hasMore === true || body.movementsTruncated === true || rows !== null && total !== null && total > rows.length } };
}
export class WorkbenchClient {
  constructor(request = fetch) { this.request = request; }
  async query(name, input, signal, now) {
    const prepared = prepareOperation(name, input, now);
    const { operation, path, query } = prepared;
    const url = new URL(path, 'http://127.0.0.1:5174');
    const timeout = AbortSignal.timeout(operation.timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    if (combined.aborted) throw fail('workbenchCancelled', '工作台读取已取消。');
    const options = { method: operation.method, headers: { Accept: 'application/json' }, redirect: 'error', signal: combined };
    if (operation.method === 'POST') { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(query); }
    else for (const [key, value] of Object.entries(query)) {
      if (Array.isArray(value)) value.forEach(v => url.searchParams.append(key, String(v)));
      else url.searchParams.set(key, String(value));
    }
    try {
      const response = await this.request(url, options);
      if (!response.ok) { await response.body?.cancel(); throw fail('workbenchUnavailable', `工作台操作 ${name} 返回HTTP ${response.status}；没有重试、采集或改查日期。`); }
      if (!response.body) throw fail('workbenchInvalid', '工作台响应为空。');
      const reader = response.body.getReader(); const chunks = []; let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.byteLength;
          if (size > 2 * 1024 * 1024) throw fail('workbenchTooLarge', '工作台响应超过2MiB，请缩小范围。');
          chunks.push(Buffer.from(value));
        }
      } finally { await reader.cancel().catch(() => {}); }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw fail('workbenchInvalid', '工作台返回不是有效JSON。'); }
      if (name.startsWith('sales_') && name !== 'sales_options') {
        if (!Array.isArray(body.rows) || !Array.isArray(body.totals) || !body.coverage || !body.sourceCoverage || body.source !== `${query.source}/page` || body.grain !== (query.source === 'salesAnalysis' ? 'asin' : 'source')) throw fail('workbenchInvalid', '销售响应缺少来源、粒度、汇总或覆盖。');
        for (const [key, value] of Object.entries(query)) if (JSON.stringify(body.queryEcho?.[key]) !== JSON.stringify(value)) throw fail('workbenchScopeMismatch', `销售响应未确认查询字段 ${key}，拒绝使用。`);
      }
      return { ...prepared, ...projectResponse(operation, body) };
    } catch (error) {
      if (error instanceof AgentError) throw error;
      throw fail(signal?.aborted ? 'workbenchCancelled' : timeout.aborted ? 'workbenchTimeout' : 'workbenchUnavailable', signal?.aborted ? '工作台查询已取消。' : timeout.aborted ? '工作台查询超时，未自动重试。' : '无法读取本地工作台接口，未自动重试。');
    }
  }
}
