import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createAgentRuntime, thinkingLevels } from './runtime.mjs';
import { createSettingsStore } from './settings.mjs';
import { createResearchHandler } from './research/handler.mjs';
import { createVocHandler } from './voc/handler.mjs';

const prefix = '/api/agent/v2';
const sharedErrors = {
  loginRequired: '请登录后继续。', authUnavailable: '登录验证暂不可用。',
  originRejected: '请求来源不符合要求。', invalidRequest: '请求格式无效。',
  researchUnavailable: '调研服务暂不可用。', vocUnavailable: '分析服务暂不可用。',
  settingsUnavailable: '设置目录未配置。', settingsConflict: '设置已更新，请刷新后重试。',
  invalidSettings: '模型或思考档设置无效。', modelUnavailable: '所选模型不可用。',
  notFound: '接口不存在。', serviceError: '设置服务暂不可用。',
};

function configured({ localKey, origin, channels, port, settingsDirectory }) {
  const valid = value => typeof value === 'string' && value.trim().length > 0;
  return valid(localKey) && /^[!-~]+$/.test(localKey) &&
    Number.isInteger(port) && port > 0 && port <= 65535 &&
    valid(origin) && /^https?:\/\//.test(origin) && new URL(origin).origin === origin &&
    (settingsDirectory === undefined || typeof settingsDirectory === 'string') &&
    Array.isArray(channels) && channels.length > 0 &&
    channels.every(({ id, api, baseUrl, apiKey, models }) =>
      valid(id) && valid(api) && valid(apiKey) && valid(baseUrl) &&
      ['http:', 'https:'].includes(new URL(baseUrl).protocol) &&
      Array.isArray(models) && models.length > 0 &&
      models.every(model => valid(model.id) &&
        (model.reasoning === undefined || typeof model.reasoning === 'boolean') &&
        (model.thinking === undefined || (Array.isArray(model.thinking) &&
          model.thinking.every(level => thinkingLevels.includes(level))))));
}

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

async function bodyOf(req) {
  if (Number(req.headers['content-length']) > 16384) return 413;
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 16384) return 413;
    chunks.push(chunk);
  }
  if (!size) return {};
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return 415;
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    return 400;
  }
  return 400;
}

export function createAgentHandler(config, { listModels, runTurn, probe, fetchImpl = fetch, getResearchSnapshot, createLegacyHandler }) {
  if (!configured(config)) throw new Error('Invalid service configuration');
  const { localKey, channels } = config;
  const runtime = createAgentRuntime(config, { listModels, runTurn, fetchImpl });
  const { models, authenticate, acceptsOrigin, verify, watch, reserve, redact, complete: completeTurn } = runtime;
  const legacyModels = models.map(({ channel, model, ready, api, reasoning }) => ({ channel, model, ready, api, reasoning }));
  const consoleModels = models.map(({ channel, model, ready, thinking }) => ({ channel, model, ready, thinking }));
  const settingsStore = createSettingsStore({ settingsDirectory: config.settingsDirectory, models: consoleModels });

  function resolveRun(agentId, override) {
    if (override !== undefined && (!override || typeof override !== 'object' || Array.isArray(override) ||
        Object.keys(override).some(key => key !== 'model' && key !== 'thinking') ||
        (Object.hasOwn(override, 'thinking') && !thinkingLevels.includes(override.thinking)) ||
        (Object.hasOwn(override, 'model') && (!override.model || Object.keys(override.model).length !== 2 ||
          typeof override.model.channel !== 'string' || typeof override.model.model !== 'string')))) {
      throw Object.assign(new Error(sharedErrors.invalidRequest), { status: 400, code: 'invalidRequest' });
    }
    const effective = settingsStore.resolve(agentId, override, settingsStore.read());
    if (!effective?.ready) {
      throw Object.assign(new Error(sharedErrors.modelUnavailable), { status: 422, code: 'modelUnavailable' });
    }
    const { channel, model, thinking } = effective;
    return { channel, model, thinking };
  }

  const legacy = createLegacyHandler?.({ runtime, json });
  const research = typeof config.researchDirectory === 'string' && config.researchDirectory.trim()
    ? createResearchHandler({
        directory: config.researchDirectory,
        getSnapshot: getResearchSnapshot,
        turn: completeTurn,
        resolveRun,
      })
    : null;

  async function api(path, body, { cookie, signal }) {
    const response = await fetchImpl(new URL('/api/operations/voc/' + path, 'http://127.0.0.1:5080').href, {
      method: 'POST', redirect: 'error', signal,
      headers: { Cookie: cookie, 'X-Yfn-Local-Key': localKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.ok) return response.json();
    const error = new Error('VOC API request failed');
    error.status = response.status;
    try {
      const payload = await response.json();
      if (payload.code !== undefined) error.code = payload.code;
      error.reason = payload.reason ?? payload.message;
    } catch {}
    if (response.status === 401) error.code = 'loginRequired';
    throw error;
  }

  const voc = typeof config.vocDirectory === 'string' && config.vocDirectory.trim()
    ? createVocHandler({
        directory: config.vocDirectory,
        api,
        async complete({ system, prompt, selection, signal }) {
          const { text } = await completeTurn({ systemPrompt: system, input: prompt, maxTokens: 16384, selection }, signal);
          return text;
        },
        resolveRun,
      })
    : null;

  const agents = [
    { id: 'category', available: research !== null },
    { id: 'product', available: research !== null },
    { id: 'voc', available: voc !== null },
  ];

  function consoleView(settings) {
    return {
      agents, running: runtime.running, models: consoleModels, mcps: [], settings,
      effective: Object.fromEntries(agents.map(({ id }) => [id, settingsStore.resolve(id, undefined, settings)])),
    };
  }

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const researchRoute = req.url.startsWith(prefix + '/research/');
    const vocRoute = req.url.startsWith(prefix + '/voc/');
    const consoleRoute = req.url === prefix + '/console';
    const settingsRoute = req.url === prefix + '/settings';
    const fail = (status, code) => json(res, status, researchRoute || vocRoute || consoleRoute || settingsRoute
      ? { error: { code, message: sharedErrors[code] } } : { code });
    const { cookie, status } = await authenticate(req);
    if (status === 401) return fail(401, 'loginRequired');
    if (status !== 204) return fail(503, 'authUnavailable');

    const write = req.method === 'POST';
    if (write && !acceptsOrigin(req)) return fail(403, 'originRejected');

    async function readWriteBody() {
      const body = await bodyOf(req);
      if (typeof body === 'number') return fail(body, 'invalidRequest');
      const status = await verify(cookie);
      if (status === 401) return fail(401, 'loginRequired');
      if (status !== 204) return fail(503, 'authUnavailable');
      return body;
    }

    if (consoleRoute || settingsRoute) {
      if (consoleRoute && req.method === 'GET') return json(res, 200, consoleView(settingsStore.read()));
      if (!settingsRoute || !write) return fail(404, 'notFound');
      const body = await readWriteBody();
      if (!body) return;
      if (Object.keys(body).length !== 3 || !['revision', 'global', 'agents'].every(key => Object.hasOwn(body, key))) {
        return fail(400, 'invalidRequest');
      }
      try {
        return json(res, 200, consoleView(settingsStore.save(body)));
      } catch (error) {
        if (['settingsUnavailable', 'settingsConflict', 'invalidSettings'].includes(error.code)) {
          return fail(error.status, error.code);
        }
        throw error;
      }
    }

    if (write && req.url === prefix + '/probe') {
      const body = await readWriteBody();
      if (!body) return;
      const { channel, model, kind } = body;
      if (Object.keys(body).length !== 3 ||
          !models.some(item => item.ready && item.channel === channel && item.model === model) ||
          !['stream', 'tool', 'thinking'].includes(kind)) {
        return fail(400, 'invalidRequest');
      }
      const releaseSlot = reserve();
      if (!releaseSlot) return fail(429, 'turnLimit');

      const controller = new AbortController();
      const { signal } = controller;
      const clear = watch(cookie, status => controller.abort(status));
      signal.addEventListener('abort', clear, { once: true });
      const disconnect = () => controller.abort('disconnected');
      res.once('close', disconnect);
      try {
        if (res.destroyed) return;
        const result = await probe({ channels, channel, model, kind, signal });
        if (!signal.aborted) return json(res, 200, { ok: result.ok, latencyMs: result.latencyMs, kind });
      } catch {
        if (!signal.aborted) return fail(502, 'probeFailed');
      } finally {
        res.off('close', disconnect);
        clear();
        releaseSlot();
      }
      if (signal.reason === 'disconnected') return;
      return signal.reason === 'revoked' ? fail(401, 'loginRequired') : fail(503, 'authUnavailable');
    }

    if (researchRoute || vocRoute) {
      const handler = researchRoute ? research : voc;
      if (!handler) return fail(503, researchRoute ? 'researchUnavailable' : 'vocUnavailable');
      const body = write ? await readWriteBody() : {};
      if (!body) return;
      return handler({
        req, res, body, cookie, reserve,
        watch: (cancel, heartbeat) => watch(cookie, cancel, heartbeat),
        redact: text => redact(cookie, text),
      });
    }
    if (req.method === 'GET' && req.url === prefix + '/models') return json(res, 200, { models: legacyModels });
    if (legacy) return legacy({ req, res, cookie, write, readWriteBody, fail });
    return fail(404, 'notFound');
  }

  return (req, res) => handle(req, res).catch(() => {
    if (res.headersSent) res.end();
    else if (req.url.startsWith(prefix + '/research/')) json(res, 500, {
      error: { code: 'serviceError', message: '调研服务暂不可用。' },
    });
    else if (req.url.startsWith(prefix + '/voc/')) json(res, 500, {
      error: { code: 'serviceError', message: '分析服务暂不可用。' },
    });
    else if (req.url === prefix + '/console' || req.url === prefix + '/settings') json(res, 500, {
      error: { code: 'serviceError', message: sharedErrors.serviceError },
    });
    else json(res, 500, { code: 'serviceError' });
  });
}

export async function startAgentServer(configPath, createHandler) {
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const { listModels, runTurn, probe } = await import('./business/pi.mjs');
  const handler = await (createHandler ?? createAgentHandler)(config, { listModels, runTurn, probe });
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, handler);
  server.once('error', () => { process.exitCode = 1; });
  server.listen(config.port, '127.0.0.1');
}

if (import.meta.main) {
  try {
    await startAgentServer(process.argv[2]);
  } catch {
    process.exitCode = 1;
  }
}
