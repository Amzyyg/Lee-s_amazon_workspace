import { createHash } from 'node:crypto';
import { Check } from 'typebox/value';
import { jijiaCapabilities, presetArguments, presetPage, presetShapeDetail } from './jijia-capabilities.mjs';

export const jijiaModules = Object.entries({
  ads: '广告', 'basic-data': '基础数据', sale: '销售', stats: '统计', store: '库存',
  srm: '采购', ship: '物流', report: '报表', order: '订单', inventory: '库存管理',
}).map(([id, label]) => ({ id, label }));

const gateway = 'https://mcpgateway.apist.gerpgo.com/mcp/gerp-';
const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];
const maxBytes = 1024 * 1024;
const listMaxBytes = 8 * maxBytes;
const identifier = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/;
const pathPattern = /^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/;
const schemaRevision = /^[a-f0-9]{64}$/;
const moduleIds = new Set(jijiaModules.map(({ id }) => id));
const inputTypes = new Set(['string', 'integer', 'number', 'date', 'boolean', 'enum', 'string[]', 'integer[]']);
const sensitive = /yfn_admin_session|x-yfn-local-key|x-app-(?:id|key)|https?:\/\/|[\x00-\x1f\x7f]/i;
const formatDate = /^\d{4}-\d{2}-\d{2}$/;
export const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const credential = value => typeof value === 'string' && /^[!-~]{1,512}$/.test(value);
const scalar = value => typeof value === 'string' || typeof value === 'boolean' ||
  Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value));
const key = value => typeof value === 'string' && identifier.test(value) &&
  !['__proto__', 'prototype', 'constructor'].includes(value);
const path = value => typeof value === 'string' && value.length <= 200 && pathPattern.test(value);
const at = (data, name) => name ? name.split('.').reduce((value, part) =>
  object(value) && Object.hasOwn(value, part) ? value[part] : undefined, data) : data;

export function dataError(code, retryAfter) {
  return Object.assign(new Error(code), { code, retryAfter });
}

export function jijiaCredentialSecrets({ appId, appKey } = {}) {
  const secrets = typeof appKey === 'string' && appKey ? [appKey] : [];
  if (typeof appId === 'string' && appId) secrets.push(appId.length >= 12 ? appId : { exact: appId });
  return secrets;
}

export const substringSecrets = secrets => secrets.filter(secret => typeof secret === 'string' && secret);
export const matchesExactSecret = (value, secrets) => typeof value === 'string' &&
  secrets.some(secret => secret?.exact === value);

function protectedValue(value, secrets) {
  const text = String(value);
  return sensitive.test(text) || matchesExactSecret(value, secrets) ||
    secrets.some(secret => typeof secret === 'string' && secret && text.includes(secret));
}

export function safeCell(value, secrets) {
  return scalar(value) && (typeof value !== 'string' || value.length <= 300) &&
    !protectedValue(value, secrets) ? value : null;
}

export function sourceDate(value) {
  if (typeof value !== 'string' ||
      !/^(?!0000)\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value) ||
      !Number.isFinite(Date.parse(value))) return null;
  const date = value.slice(0, 10);
  return new Date(date).toISOString().slice(0, 10) === date ? value : null;
}

function validInputValue(input, value) {
  if (input.type === 'enum') return input.options.includes(value);
  if (input.type === 'date') return typeof value === 'string' && formatDate.test(value) && sourceDate(value) !== null;
  if (input.type === 'string') return typeof value === 'string' && value.trim().length > 0 && value.length <= 200;
  if (input.type === 'integer') return Number.isSafeInteger(value);
  if (input.type === 'number') return typeof value === 'number' && scalar(value);
  if (input.type === 'boolean') return typeof value === 'boolean';
  return Array.isArray(value) && value.length > 0 && value.length <= 50 &&
    value.every(item => validInputValue({ type: input.type.slice(0, -2) }, item));
}

export function inputValues(inputs, params, secrets) {
  if (!object(params) || Object.keys(params).some(id => !inputs.some(input => input.id === id))) {
    throw dataError('invalidRequest');
  }
  const values = [];
  for (const input of inputs) {
    const value = Object.hasOwn(params, input.id) ? params[input.id] : input.default;
    if (value === undefined && !input.required) continue;
    if (!validInputValue(input, value) || (Array.isArray(value) ? value : [value])
      .some(item => typeof item === 'string' && protectedValue(item, secrets))) throw dataError('invalidRequest');
    values.push([input.id, value]);
  }
  return Object.fromEntries(values);
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value, (_, item) => object(item)
    ? Object.fromEntries(Object.keys(item).sort().map(name => [name, item[name]])) : item)).digest('hex');
}

export function jijiaSchemaRevision(tool) {
  const { description, inputSchema, outputSchema, annotations } = tool;
  return digest({ description, inputSchema, outputSchema, annotations });
}

function allowsApproval(tool) {
  if (!Object.hasOwn(tool, 'annotations')) return true;
  const { annotations } = tool;
  return object(annotations) &&
    (!Object.hasOwn(annotations, 'readOnlyHint') || annotations.readOnlyHint === true) &&
    (!Object.hasOwn(annotations, 'destructiveHint') || annotations.destructiveHint === false);
}

function publicInput(input) {
  const { id, label, type, required, options, default: value, help } = input;
  return { id, label, type, required, options, default: value, help };
}

function discoveryInputs(schema, secrets) {
  if (schema.type !== 'object' || !object(schema.properties)) return [];
  return Object.entries(schema.properties).slice(0, 30).flatMap(([id, definition]) => {
    if (!key(id) || safeCell(id, secrets) === null || !object(definition)) return [];
    const options = definition.enum;
    const type = Array.isArray(options) ? 'enum'
      : definition.format === 'date' ? 'date'
      : definition.type === 'array' ? definition.items?.type + '[]' : definition.type;
    if (!inputTypes.has(type) || type === 'enum' && (options.length === 0 || options.length > 30 ||
      options.some(item => !['string', 'number'].includes(typeof item) || safeCell(item, secrets) === null))) return [];
    return [{ id, label: safeCell(definition.title, secrets) ?? id, type,
      required: Array.isArray(schema.required) && schema.required.includes(id),
      options: type === 'enum' ? options : undefined, help: safeCell(definition.description, secrets) ?? undefined }];
  });
}

function approvedTool(tool, secrets) {
  const safeText = value => typeof value === 'string' && value.trim() !== '' && safeCell(value, secrets) !== null;
  if (!object(tool) || tool.review !== 'owned-free-read-only' || !key(tool.id) || !key(tool.tool) ||
      !safeText(tool.id) || !safeText(tool.tool) || !safeText(tool.evidence) || !safeText(tool.label) ||
      !moduleIds.has(tool.module) || typeof tool.schemaRevision !== 'string' || !schemaRevision.test(tool.schemaRevision) ||
      (tool.description !== undefined && !safeText(tool.description)) ||
      !Array.isArray(tool.inputs) || tool.inputs.length > 16 || !object(tool.fixedArgs) ||
      Object.entries(tool.fixedArgs).some(([name, value]) => !key(name) || !scalar(value) || safeCell(value, secrets) === null) ||
      !Array.isArray(tool.scope) || tool.scope.length === 0 || tool.scope.length > 5 ||
      tool.scope.some(rule => !object(rule) || !key(rule.arg) || !Object.hasOwn(tool.fixedArgs, rule.arg) ||
        typeof tool.fixedArgs[rule.arg] === 'boolean' || tool.fixedArgs[rule.arg] === '' ||
        !path(rule.rowPath) || !safeText(rule.label)) ||
      !object(tool.output) || !path(tool.output.rowsPath) ||
      (tool.output.asOfPath !== undefined && !path(tool.output.asOfPath)) ||
      (tool.output.totalPath !== undefined && !path(tool.output.totalPath)) ||
      (tool.output.truncatedPath !== undefined && !path(tool.output.truncatedPath)) ||
      !(tool.output.unpaged === true || tool.output.totalPath || tool.output.truncatedPath) ||
      !Array.isArray(tool.output.columns) || tool.output.columns.length === 0 || tool.output.columns.length > 24 ||
      tool.output.columns.some(column => !object(column) || !key(column.id) || !safeText(column.id) ||
        !path(column.path) || !safeText(column.label)) ||
      new Set(tool.output.columns.map(column => column.id)).size !== tool.output.columns.length) return null;

  const args = new Set(Object.keys(tool.fixedArgs));
  const ids = new Set();
  for (const input of tool.inputs) {
    if (!object(input) || !key(input.id) || !key(input.arg) || !safeText(input.id) || !safeText(input.label) ||
        ids.has(input.id) || args.has(input.arg) || !inputTypes.has(input.type) || typeof input.required !== 'boolean' ||
        (input.help !== undefined && !safeText(input.help)) ||
        (input.type === 'enum' ? !Array.isArray(input.options) || input.options.length === 0 || input.options.length > 30 ||
          input.options.some(value => !['string', 'number'].includes(typeof value) || safeCell(value, secrets) === null)
          : input.options !== undefined)) return null;
    ids.add(input.id);
    args.add(input.arg);
    if (input.default !== undefined) {
      try { inputValues([input], {}, secrets); } catch { return null; }
    }
  }
  return { ...tool, revision: digest(tool) };
}

async function rpcBody(response, id, byteLimit, signal) {
  if (!response.body) throw dataError('upstreamFailed');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let buffer = '';
  let eventData = [];
  const mediaType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const isSse = mediaType === 'text/event-stream';
  const parse = raw => {
    const item = JSON.parse(raw);
    return object(item) && item.jsonrpc === '2.0' && item.id === id ? item : undefined;
  };
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    signal.throwIfAborted();
    if (!isSse && mediaType !== 'application/json') throw dataError('upstreamFailed');
    while (true) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      bytes += value?.byteLength ?? 0;
      if (bytes > byteLimit) throw dataError('upstreamFailed');
      buffer += decoder.decode(value, { stream: !done });
      if (!isSse) {
        if (done) return parse(buffer);
        continue;
      }
      let end;
      while ((end = buffer.search(/[\r\n]/)) >= 0) {
        if (!done && end === buffer.length - 1 && buffer[end] === '\r') break;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + (buffer.slice(end, end + 2) === '\r\n' ? 2 : 1));
        if (line.startsWith('data:')) eventData.push(line.slice(5).replace(/^ /, ''));
        if (line === '' && eventData.length > 0) {
          const item = parse(eventData.join('\n'));
          eventData = [];
          if (item) return item;
        }
      }
      if (done) return undefined;
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
  }
}

export function createJijiaRateLimit(now = Date.now) {
  const used = [];
  let cooldown = 0;
  return {
    spend() {
      const time = now();
      while (used.length && used[0] <= time - 60_000) used.shift();
      const retryAt = Math.max(used.length >= 60 ? used[0] + 60_000 : 0, cooldown);
      if (time < retryAt) throw dataError('rateLimited', Math.ceil((retryAt - time) / 1000));
      used.push(time);
    },
    throttle(retry) {
      const time = now();
      const delay = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - time;
      cooldown = Math.max(cooldown, time + (Number.isFinite(delay) ? Math.max(1000, delay) : 60_000));
      return dataError('rateLimited', Math.ceil((cooldown - time) / 1000));
    },
  };
}

export const sharedJijiaRateLimit = createJijiaRateLimit();

function toolPayload(result) {
  if (result.isError) return;
  if (result.structuredContent !== undefined) return result.structuredContent;
  if (Array.isArray(result.content) && result.content.length === 1 &&
      result.content[0]?.type === 'text' && typeof result.content[0].text === 'string') {
    try { return JSON.parse(result.content[0].text); } catch { return; }
  }
}

function checkArgs(schema, args) {
  let valid;
  try { valid = Check(schema, args); } catch { throw dataError('revisionConflict'); }
  if (!valid) throw dataError('invalidRequest');
}

function readPreset(tool, payload, input, secrets, now) {
  const { rows: rawRows, total, detail, hasMore, unknownCoverage } = presetPage(payload, name => safeCell(name, secrets) !== null);
  if (detail) throw Object.assign(dataError('upstreamFailed'), { detail });
  const knownTotal = Number.isSafeInteger(total) && total >= rawRows.length;
  const truncated = hasMore || rawRows.length > 200 || knownTotal && (total > rawRows.length || input.page > 1 && total > 0);
  const columns = tool.columns.map(({ id, label }) => ({ id, label }));
  const amounts = tool.columns.filter(column => column.currencyPath);
  let currencyMismatch = false;
  let missingCurrency = false;
  const rows = rawRows.slice(0, 200).map(row => {
    const mismatch = amounts.some(({ currencyPath }) => {
      const code = at(row, currencyPath);
      return code !== undefined && !(typeof code === 'string' && ['CNY', 'RMB', 'YUAN'].includes(code.trim().toUpperCase()));
    });
    currencyMismatch ||= mismatch;
    return Object.fromEntries(tool.columns.map(({ id, paths, value, read, currencyPath }) => {
      if (mismatch && (currencyPath || id === 'currency')) return [id, null];
      const raw = read ? read(row) : value ?? paths.map(path => at(row, path)).find(item => item !== undefined && item !== null);
      const cell = typeof raw === 'boolean' || typeof raw === 'string' && !raw.trim() ? null : safeCell(raw, secrets);
      if (cell !== null && currencyPath && at(row, currencyPath) === undefined) missingCurrency = true;
      return [id, cell];
    }));
  });
  const gaps = [];
  if (truncated) gaps.push('结果只覆盖本次返回的部分记录。');
  if (!knownTotal) gaps.push('积加未返回有效总数，无法确认覆盖范围。');
  if (unknownCoverage) gaps.push('覆盖范围无法确认');
  if (currencyMismatch) gaps.push('积加返回的币种与人民币不符，相关金额未显示');
  if (missingCurrency) gaps.push('积加未返回币种，金额按请求的人民币口径标注');
  const { id: identityId, label: identityLabel } = tool.identity;
  if (rows.some(row => row[identityId] === null)) gaps.push('部分记录缺少可显示的' + identityLabel + '。');
  if (rows.some(row => Object.entries(row).some(([id, value]) => id !== identityId && value === null))) {
    gaps.push('部分字段缺失或无法显示。');
  }
  const filters = tool.inputs.filter(field => Object.hasOwn(input, field.id))
    .map(field => field.label + ' ' + (safeCell(input[field.id], secrets) ?? ''));
  return { source: 'jijia', state: gaps.length ? 'incomplete' : rows.length ? 'ok' : 'empty',
    scope: ['账号已授权全部店铺', tool.scope, ...filters].join(' · '),
    fetchedAt: new Date(now()).toISOString(), asOf: null,
    columns, rows, truncated, gaps };
}

export function createJijiaMcp(config, { fetchImpl = fetch, now = Date.now, timeoutMs = 20_000,
  protectedSecrets = [], rateLimit = createJijiaRateLimit(now), pins = [], approvalRevision } = {}) {
  const { appId, appKey, tools } = config ?? {};
  const configured = credential(appId) && credential(appKey);
  const credentials = configured ? jijiaCredentialSecrets(config) : [];
  const candidates = configured && Array.isArray(tools) && tools.length <= 32
    ? tools.map(tool => approvedTool(tool, [...credentials, ...protectedSecrets])) : [];
  const active = candidates.every(Boolean) &&
    new Set(candidates.map(tool => tool.id)).size === candidates.length &&
    new Set(candidates.map(tool => tool.module + '/' + tool.tool)).size === candidates.length ? candidates : [];
  const presets = jijiaCapabilities.flatMap(capability => {
    const pin = pins.find(item => item.id === capability.id && item.status === 'enabled');
    if (!configured || !pin || !capability.modules.includes(pin.module) ||
        typeof pin.schemaRevision !== 'string' || !schemaRevision.test(pin.schemaRevision)) return [];
    const { module, schemaRevision: pinnedRevision } = pin;
    return [{ ...capability, module, schemaRevision: pinnedRevision,
      revision: digest({ module, schemaRevision: pinnedRevision, approvalRevision }) }];
  });
  const state = config == null || !appId && !appKey ? 'unconfigured'
    : presets.length ? 'ready'
      : !configured || tools !== undefined && !Array.isArray(tools) || active.length !== candidates.length ||
        (Array.isArray(tools) && tools.length > 32) ? 'unavailable'
        : active.length ? 'ready' : 'pendingApproval';

  async function connect(module, signal, connectionMs = timeoutMs) {
    if (!configured) throw dataError('sourceUnavailable');
    const url = gateway + module + '/streamable';
    const headers = { 'X-App-Id': appId, 'X-App-Key': appKey, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream' };
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(connectionMs)]);
    let sequence = 0;
    async function send(method, params, notification = false) {
      signal.throwIfAborted();
      if (deadline.aborted) throw dataError('upstreamFailed');
      rateLimit.spend();
      const id = notification ? undefined : ++sequence;
      try {
        const response = await fetchImpl(url, {
          method: 'POST', headers: { ...headers }, redirect: 'error', credentials: 'omit', signal: deadline,
          body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        });
        if (response.status === 429) {
          void response.body?.cancel().catch(() => {});
          throw rateLimit.throttle(response.headers.get('retry-after'));
        }
        if (response.redirected || !response.ok || (notification && response.status !== 202)) {
          void response.body?.cancel().catch(() => {});
          throw dataError([401, 403].includes(response.status) ? 'sourceDenied' : 'upstreamFailed');
        }
        if (notification) {
          void response.body?.cancel().catch(() => {});
          return;
        }
        const reply = await rpcBody(response, id, method === 'tools/list' ? listMaxBytes : maxBytes, deadline);
        if (!reply || Object.hasOwn(reply, 'error') || !object(reply.result)) throw dataError('upstreamFailed');
        if (method === 'initialize') {
          const session = response.headers.get('mcp-session-id');
          if (session !== null) {
            if (!credential(session)) throw dataError('upstreamFailed');
            headers['Mcp-Session-Id'] = session;
          }
        }
        return reply.result;
      } catch (error) {
        if (signal.aborted) throw signal.reason;
        if (['rateLimited', 'sourceDenied'].includes(error?.code)) throw error;
        throw dataError('upstreamFailed');
      }
    }
    const initialized = await send('initialize', {
      protocolVersion: versions[0], capabilities: {}, clientInfo: { name: 'YFN internal data', version: '1' },
    });
    if (!versions.includes(initialized.protocolVersion) || !object(initialized.capabilities?.tools)) {
      throw dataError('upstreamFailed');
    }
    headers['MCP-Protocol-Version'] = initialized.protocolVersion;
    await send('notifications/initialized', undefined, true);
    return send;
  }

  async function discoverTools(module, signal, wanted, connectionMs) {
    const send = await connect(module, signal, connectionMs);
    const list = [];
    const seen = new Set();
    const cursors = new Set();
    let cursor;
    let truncated = false;
    for (let page = 0; wanted || page < 5; page++) {
      const result = await send('tools/list', cursor === undefined ? {} : { cursor });
      if (!Array.isArray(result.tools)) throw dataError('upstreamFailed');
      for (const tool of result.tools) {
        if (!object(tool) || !key(tool.name)) {
          truncated = true;
          continue;
        }
        if (seen.has(tool.name)) throw dataError('upstreamFailed');
        seen.add(tool.name);
        if (wanted ? wanted.has(tool.name)
          : list.length < 100 && object(tool.inputSchema) && tool.inputSchema.type === 'object') list.push(tool);
        else truncated = true;
      }
      if (wanted && list.length === wanted.size) return { list, truncated, send };
      cursor = result.nextCursor;
      if (cursor == null) return { list, truncated, send };
      if (typeof cursor !== 'string' || cursor.length < 1 || cursor.length > 512 || cursors.has(cursor) ||
          protectedValue(cursor, credentials)) {
        throw dataError('upstreamFailed');
      }
      cursors.add(cursor);
    }
    return { list, truncated: true, send };
  }

  async function checkPresets(signal) {
    if (!configured) throw dataError('sourceUnavailable');
    const catalogs = new Map();
    const load = module => {
      if (!catalogs.has(module)) {
        const wanted = new Set(jijiaCapabilities.filter(capability => capability.modules.includes(module))
          .map(capability => capability.tool));
        catalogs.set(module, discoverTools(module, signal, wanted, Math.min(timeoutMs, 10_000)));
      }
      return catalogs.get(module);
    };
    let rateError;
    const rateLimitedTools = new Set();
    const results = await Promise.all(jijiaCapabilities.map(async ({ id, ...capability }) => {
      let foundCatalog = false;
      const failures = [];
      for (const module of capability.modules) {
        let list;
        try {
          ({ list } = await load(module));
        } catch (error) {
          signal.throwIfAborted();
          if (error?.code === 'rateLimited') {
            rateError ??= error;
            rateLimitedTools.add(id);
            return { id, status: 'error', module: null, detail: '积加暂时限流，请稍后核对。' };
          }
          failures.push([module, error?.code === 'sourceDenied' ? '无权访问' : '读取失败']);
          continue;
        }
        foundCatalog = true;
        const tool = list.find(tool => tool.name === capability.tool);
        if (!tool) continue;
        if (!allowsApproval(tool)) {
          return { id, status: 'notReadOnly', module, detail: '工具声明允许写入或具有破坏性。' };
        }
        const { detail } = presetArguments(capability, tool.inputSchema);
        if (detail) return { id, status: 'schemaMismatch', module, detail };
        return { id, status: 'enabled', module, detail: null, schemaRevision: jijiaSchemaRevision(tool) };
      }
      const detail = failures.map(([module, reason]) => module + ' ' + reason).join('、');
      if (foundCatalog) return { id, status: 'notFound', module: null,
        detail: detail ? '已读取的目录未找到工具。' + detail : '已读取的目录未找到工具。' };
      return { id, status: 'error', module: null, detail: '无法读取候选目录。' + detail };
    }));
    return { pins: results, rateError, rateLimitedTools };
  }

  return {
    options() {
      return { state, modules: jijiaModules, capabilities: [...presets, ...active.filter(item =>
        !presets.some(preset => preset.id === item.id))].map(({ id, label, revision, inputs, description }) =>
        ({ id, label, revision, inputs: inputs.map(publicInput), description })) };
    },
    credentials,
    checkPresets,
    async discover(module, { signal, secrets, getSecrets = () => secrets }) {
      if (!moduleIds.has(module)) throw dataError('invalidRequest');
      if (state === 'unavailable') throw dataError('sourceUnavailable');
      const { list, truncated } = await discoverTools(module, signal);
      secrets = getSecrets();
      const tools = list.flatMap(tool => {
        const name = safeCell(tool.name, secrets);
        if (name === null) return [];
        const revision = jijiaSchemaRevision(tool);
        const approved = allowsApproval(tool) &&
          [...presets, ...active].some(item => item.module === module && item.tool === name && item.schemaRevision === revision);
        return [{ name, revision, approved, description: safeCell(tool.description, secrets) ?? '',
          inputs: discoveryInputs(tool.inputSchema, secrets) }];
      });
      return { tools, truncated: truncated || tools.length !== list.length };
    },
    async query({ capabilityId, revision, params }, { signal, secrets, getSecrets = () => secrets,
      assertCurrent = () => {}, markChanged = () => {} }) {
      if (!configured || state === 'unavailable') throw dataError('sourceUnavailable');
      const preset = presets.find(item => item.id === capabilityId);
      const tool = preset ?? active.find(item => item.id === capabilityId);
      if (pins.some(pin => pin.id === capabilityId && pin.status === 'changed')) throw dataError('revisionConflict');
      if (!tool) throw dataError('sourceDenied');
      if (tool.revision !== revision) throw dataError('revisionConflict');
      const input = inputValues(tool.inputs, params, secrets);
      if (preset) {
        if (input.page < 1 || input.beginDate > input.endDate) throw dataError('invalidRequest');
        const { send, list } = await discoverTools(tool.module, signal, new Set([tool.tool]));
        assertCurrent();
        const current = list[0];
        if (!current || jijiaSchemaRevision(current) !== tool.schemaRevision) {
          markChanged(tool.id);
          throw dataError('revisionConflict');
        }
        const { build } = presetArguments(tool, current.inputSchema);
        if (!allowsApproval(current) || !build) {
          markChanged(tool.id);
          throw dataError('revisionConflict');
        }
        const args = build(input);
        checkArgs(current.inputSchema, args);
        const result = await send('tools/call', { name: tool.tool, arguments: args });
        assertCurrent();
        const payload = toolPayload(result);
        secrets = getSecrets();
        if (payload === undefined) {
          throw Object.assign(dataError('upstreamFailed'), {
            detail: presetShapeDetail(result, name => safeCell(name, secrets) !== null),
          });
        }
        return readPreset(tool, payload, input, secrets, now);
      }
      const args = { ...tool.fixedArgs, ...Object.fromEntries(tool.inputs.filter(field => Object.hasOwn(input, field.id))
        .map(field => [field.arg, input[field.id]])) };
      if (Object.values(tool.fixedArgs).some(value => typeof value === 'string' && protectedValue(value, secrets))) {
        throw dataError('sourceDenied');
      }
      const { send, list } = await discoverTools(tool.module, signal, new Set([tool.tool]));
      assertCurrent();
      const current = list.find(item => item.name === tool.tool);
      if (!current || jijiaSchemaRevision(current) !== tool.schemaRevision) throw dataError('revisionConflict');
      if (!allowsApproval(current)) throw dataError('sourceDenied');
      checkArgs(current.inputSchema, args);
      const result = await send('tools/call', { name: tool.tool, arguments: args });
      assertCurrent();
      const payload = toolPayload(result);
      secrets = getSecrets();
      const rawRows = at(payload, tool.output.rowsPath);
      if (!Array.isArray(rawRows)) throw dataError('upstreamFailed');
      if (rawRows.some(row => tool.scope.some(rule => at(row, rule.rowPath) !== tool.fixedArgs[rule.arg]))) {
        throw dataError('sourceDenied');
      }
      const total = at(payload, tool.output.totalPath);
      const hasMore = at(payload, tool.output.truncatedPath);
      const invalidCoverage = (tool.output.totalPath && (!Number.isSafeInteger(total) || total < rawRows.length)) ||
        (tool.output.truncatedPath && typeof hasMore !== 'boolean');
      const truncated = rawRows.length > 200 || total > rawRows.length || hasMore === true;
      const columns = tool.output.columns.map(({ id, label }) => ({ id, label }));
      const rows = rawRows.slice(0, 200).map(row => Object.fromEntries(tool.output.columns
        .map(({ id, path }) => [id, safeCell(at(row, path), secrets)])));
      const gaps = [];
      if (truncated) gaps.push('结果只覆盖本次返回的部分记录。');
      if (invalidCoverage) gaps.push('积加返回的覆盖范围无法确认。');
      if (rows.some(row => Object.values(row).includes(null))) gaps.push('部分字段缺失或无法显示。');
      const scope = [...tool.scope.map(rule => rule.label + ' ' + tool.fixedArgs[rule.arg]), ...tool.inputs
        .filter(field => Object.hasOwn(input, field.id)).map(field => field.label + ' ' + String(input[field.id]))].join(' · ');
      return { source: 'jijia', state: gaps.length ? 'incomplete' : rows.length ? 'ok' : 'empty',
        scope, fetchedAt: new Date(now()).toISOString(), asOf: sourceDate(safeCell(at(payload, tool.output.asOfPath), secrets)),
        columns, rows, truncated, gaps };
    },
  };
}
