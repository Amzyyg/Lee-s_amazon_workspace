import { request as httpRequest } from 'node:http';
import { createHash } from 'node:crypto';

const providers = ['sellersprite', 'xydc'];
const errors = {
  invalidRequest: [400, '请求格式无效。'],
  notFound: [404, '未找到该服务。'],
  mcpDenied: [403, '本次调研没有使用该服务或工具的权限。'],
  settingsConflict: [409, '设置已更新，请刷新后重试。'],
  planChanged: [409, '取数计划已变更，请重新确认。'],
  outcomeUnknown: [409, '未收到确定结果，本次已计入调用次数，不会重复发送。'],
  budgetExceeded: [422, '已达到本次调研的调用上限。'],
  schemaUnconfirmed: [422, '该工具的返回字段尚未确认。'],
  turnLimit: [429, '当前运行任务已满，请稍后再试。'],
  toolFailed: [502, '数据服务返回错误，本次已计入调用次数。'],
  mcpUnavailable: [503, '数据服务暂时无法连接。'],
  credentialsMissing: [503, '没有可用密钥，请到 MCP 密钥设置中检查。'],
};

function failure(code) {
  const [status, message] = errors[code];
  return Object.assign(new Error(message), { status, code });
}

function socketRequest({ socketPath, path, body, signal }) {
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    let connected = false;
    const req = httpRequest({ socketPath, path, method: 'POST', signal, agent: false,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } },
    response => {
      let raw = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { raw += chunk; });
      response.on('error', error => reject(Object.assign(error, { connected: true })));
      response.on('end', () => {
        try {
          resolve(JSON.parse(raw));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.once('socket', socket => socket.once('connect', () => { connected = true; }));
    req.on('error', error => reject(Object.assign(error, { connected })));
    req.end(payload);
  });
}

export function createMcpClient({ socketPath, request = socketRequest }) {
  const uncertain = new Set();
  async function send(path, body, signal) {
    if (!socketPath) throw failure('mcpUnavailable');
    const limit = path === '/probe' || path === '/call' ? 180_000 : 5_000;
    const controller = new AbortController();
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(controller.signal.reason);
      }, limit);
    });
    let result;
    try {
      result = await Promise.race([request({ socketPath, path, body, signal: combined }), deadline]);
    } catch (error) {
      const unsent = error.connected === false ||
        (error.connected === undefined && ['ENOENT', 'ECONNREFUSED'].includes(error.code));
      throw failure(path === '/call' && (controller.signal.aborted || !unsent) ? 'outcomeUnknown' : 'mcpUnavailable');
    } finally {
      clearTimeout(timer);
    }
    if (result.error) throw failure(result.error.code);
    return result;
  }
  return {
    async status() {
      try {
        return (await send('/status', {})).mcps;
      } catch {
        return providers.map(providerId => ({ providerId, revision: 0, enabled: false, agents: [], tools: [],
          availableTools: [], maxBillableCalls: 0, keyState: 'unavailable', lastProbe: null,
          usage: { monthCalls: 0, monthUncertain: 0 } }));
      }
    },
    save: body => send('/save', body),
    probe: body => send('/probe', body),
    begin: (body, signal) => send('/begin', body, signal),
    async call(body, signal) {
      const key = createHash('sha256').update(JSON.stringify(
        [body.runId, body.providerId, body.tool, body.arguments],
        (_, value) => value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(Object.keys(value).sort().map(name => [name, value[name]])) : value,
      )).digest('hex');
      if (uncertain.has(key)) throw failure('outcomeUnknown');
      try {
        return await send('/call', body, signal);
      } catch (error) {
        if (error.code === 'outcomeUnknown') uncertain.add(key);
        throw error;
      }
    },
  };
}

export async function handleMcpRoutes({ req, res, json, readWriteBody, mcp, reserve }) {
  function fail(code) {
    const { status, message } = failure(code);
    return json(res, status, { error: { code, message } });
  }
  const match = /^\/api\/agent\/v2\/mcps\/([^/]+)\/(settings|probe)$/.exec(req.url);
  if (req.method !== 'POST' || !match || !providers.includes(match[1])) return fail('notFound');
  const [, providerId, action] = match;
  const body = await readWriteBody();
  if (!body) return;
  const fields = action === 'probe' ? ['confirmPossibleCharge']
    : ['revision', 'enabled', 'agents', 'tools', 'maxBillableCalls'];
  if (Object.keys(body).length !== fields.length || !fields.every(key => Object.hasOwn(body, key))
      || (action === 'probe' && body.confirmPossibleCharge !== true)) return fail('invalidRequest');
  let release;
  try {
    if (action === 'settings') return json(res, 200, await mcp.save({ providerId, ...body }));
    release = reserve();
    if (!release) return fail('turnLimit');
    return json(res, 200, await mcp.probe({ providerId, ...body }));
  } catch (error) {
    return fail(error.code);
  } finally {
    release?.();
  }
}
