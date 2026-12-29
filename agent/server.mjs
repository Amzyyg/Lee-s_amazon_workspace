import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createAgentRuntime, modelProtocols, thinkingLevels } from './runtime.mjs';
import { handleChannelRoutes } from './channel-routes.mjs';
import { createMcpClient, handleMcpRoutes } from './mcp.mjs';
import { createSettingsStore } from './settings.mjs';
import { createResearchHandler } from './research/handler.mjs';
import { createVocHandler } from './voc/handler.mjs';
import { createPackageHandler } from './packages/handler.mjs';
import { createInternalData, internalDataPath } from './internal-data.mjs';
import { createJijiaSettings, jijiaSettingsPath } from './jijia-settings.mjs';
import { matchesExactSecret, substringSecrets } from './jijia-mcp.mjs';

const prefix = '/api/agent/v2';
const packagesPath = prefix + '/packages';
const sharedErrors = {
  loginRequired: '请登录后继续。', authUnavailable: '登录验证暂不可用。',
  originRejected: '请求来源不符合要求。', invalidRequest: '请求格式无效。',
  researchUnavailable: '调研服务暂不可用。', vocUnavailable: '分析服务暂不可用。',
  settingsUnavailable: '设置目录未配置。', settingsConflict: '设置已更新，请刷新后重试。',
  invalidSettings: '模型或思考档设置无效。', modelUnavailable: '所选模型不可用。',
  notFound: '接口不存在。', serviceError: '设置服务暂不可用。',
};

function configured({ localKey, origin, channels, port, settingsDirectory, mcpSocketPath }) {
  const valid = value => typeof value === 'string' && value.trim().length > 0;
  return valid(localKey) && /^[!-~]+$/.test(localKey) &&
    Number.isInteger(port) && port > 0 && port <= 65535 &&
    valid(origin) && /^https?:\/\//.test(origin) && new URL(origin).origin === origin &&
    (settingsDirectory === undefined || typeof settingsDirectory === 'string') &&
    (mcpSocketPath === undefined || typeof mcpSocketPath === 'string') &&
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

function json(res, status, value, replacer) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value, replacer));
}

async function bodyOf(req, limit) {
  if (Number(req.headers['content-length']) > limit) return 413;
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) return 413;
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

export function createAgentHandler(config, { listModels, runTurn, probe, fetchImpl = fetch, getResearchSnapshot, mcpRequest,
  jijiaFetch, internalDataPreview = false }) {
  if (!configured(config)) throw new Error('Invalid service configuration');
  const { localKey, channels } = config;
  const settingsStore = createSettingsStore({
    settingsDirectory: config.settingsDirectory, channels, listModels, protocols: modelProtocols,
  });
  const { getChannels } = settingsStore;
  const mcp = createMcpClient({ socketPath: config.mcpSocketPath, request: mcpRequest });
  const runtime = createAgentRuntime(config, { listModels, runTurn, fetchImpl, getChannels });
  const { describeModels, bindSelection, authenticate, acceptsOrigin, verify, watch, reserve, enqueue,
    redact } = runtime;
  const jijia = createJijiaSettings({ settingsDirectory: config.settingsDirectory, config: config.jijia, fetchImpl: jijiaFetch });
  function redactJijia(text) {
    const secrets = jijia.secrets();
    if (matchesExactSecret(text, secrets)) return '…';
    return substringSecrets(secrets).sort((a, b) => b.length - a.length)
      .reduce((safe, secret) => safe.replaceAll(secret, '…'), text);
  }
  async function completeTurn(options, signal) {
    const { text } = await runtime.complete(options, signal);
    return { text: redactJijia(text) };
  }
  const packages = createPackageHandler({
    settingsDirectory: config.settingsDirectory, packagesDirectory: config.packagesDirectory, localKey, fetchImpl,
    getChannels: () => [...getChannels(), ...substringSecrets(jijia.secrets()).map(apiKey => ({ apiKey }))],
    configuredChannelKeys: channels.map(({ apiKey }) => apiKey),
  });
  const internalData = createInternalData({
    jijia, localKey, fetchImpl, preview: internalDataPreview && typeof jijiaFetch === 'function',
    getSecrets: () => [...channels, ...getChannels()].map(({ apiKey }) => apiKey),
  });

  function resolveRun(agentId, override) {
    if (override !== undefined && (!override || typeof override !== 'object' || Array.isArray(override) ||
        Object.keys(override).some(key => key !== 'model' && key !== 'thinking') ||
        (Object.hasOwn(override, 'thinking') && !thinkingLevels.includes(override.thinking)) ||
        (Object.hasOwn(override, 'model') && (!override.model || Object.keys(override.model).length !== 2 ||
          typeof override.model.channel !== 'string' || typeof override.model.model !== 'string')))) {
      throw Object.assign(new Error(sharedErrors.invalidRequest), { status: 400, code: 'invalidRequest' });
    }
    const snapshot = getChannels();
    const effective = settingsStore.resolve(agentId, override, settingsStore.read(), snapshot);
    if (!effective?.ready) {
      throw Object.assign(new Error(sharedErrors.modelUnavailable), { status: 422, code: 'modelUnavailable' });
    }
    const { channel, model, thinking } = effective;
    return bindSelection({ channel, model, thinking }, snapshot);
  }

  const research = typeof config.researchDirectory === 'string' && config.researchDirectory.trim()
    ? createResearchHandler({
        directory: config.researchDirectory,
        getSnapshot: getResearchSnapshot,
        mcp,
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

  async function consoleView(settings) {
    const channels = getChannels();
    const models = describeModels(channels).map(({ channel, model, ready, thinking }) => ({ channel, model, ready, thinking }));
    return {
      agents, running: runtime.running, models, mcps: await mcp.status(), settings,
      effective: Object.fromEntries(agents.map(({ id }) => [id, settingsStore.resolve(id, undefined, settings, channels)])),
    };
  }

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const researchRoute = req.url.startsWith(prefix + '/research/');
    const vocRoute = req.url.startsWith(prefix + '/voc/');
    const consoleRoute = req.url === prefix + '/console';
    const settingsRoute = req.url === prefix + '/settings';
    const channelModelsRoute = req.url === prefix + '/channels/models';
    const channelRoute = req.url === prefix + '/channels' || channelModelsRoute;
    const mcpRoute = req.url.startsWith(prefix + '/mcps/');
    const internalDataRoute = req.url === internalDataPath || req.url.startsWith(internalDataPath + '/');
    const jijiaSettingsRoute = req.url === jijiaSettingsPath;
    const packageRoute = req.url === packagesPath || req.url.startsWith(packagesPath + '/') ||
      req.url.startsWith(packagesPath + '?');
    const fail = (status, code) => json(res, status, researchRoute || vocRoute || consoleRoute || settingsRoute ||
      channelRoute || mcpRoute || packageRoute || internalDataRoute || jijiaSettingsRoute
      ? { error: { code, message: sharedErrors[code] } } : { code });
    const { cookie, status } = await authenticate(req);
    if (status === 401) return fail(401, 'loginRequired');
    if (status !== 204) return fail(503, 'authUnavailable');

    const write = req.method === 'POST';
    if (write && !acceptsOrigin(req)) return fail(403, 'originRejected');

    async function readWriteBody() {
      const body = await bodyOf(req, write && channelRoute && !channelModelsRoute ? 262144 : 16384);
      if (typeof body === 'number') return fail(channelRoute || mcpRoute || internalDataRoute || jijiaSettingsRoute ? 400 : body, 'invalidRequest');
      const status = await verify(cookie);
      if (status === 401) return fail(401, 'loginRequired');
      if (status !== 204) return fail(503, 'authUnavailable');
      return body;
    }

    if (packageRoute) {
      return packages({
        path: req.url.slice(packagesPath.length), req, res, cookie, reserve, enqueue,
        json(response, status, value) {
          const secrets = jijia.secrets();
          return json(response, status, value, (_key, field) => matchesExactSecret(field, secrets) ? null : field);
        },
        async readWriteBody() {
          const body = await readWriteBody();
          if (!body) return;
          const secrets = jijia.secrets();
          JSON.stringify(body, (_key, field) => {
            if (matchesExactSecret(field, secrets)) {
              throw Object.assign(new Error('Invalid inputs'), { code: 'invalidInputs', status: 400 });
            }
            return field;
          });
          return body;
        },
        verifyQueued: () => verify(cookie), watch: cancel => watch(cookie, cancel),
      });
    }

    if (internalDataRoute || jijiaSettingsRoute) {
      return internalData({
        path: req.url.slice(internalDataPath.length), settingsRoute: jijiaSettingsRoute, req, res, json, cookie, readWriteBody, reserve,
        watch: cancel => watch(cookie, cancel), verify: () => verify(cookie),
      });
    }

    if (mcpRoute) return handleMcpRoutes({ req, res, json, readWriteBody, mcp, reserve });

    if (channelRoute) {
      return handleChannelRoutes({ req, res, json, readWriteBody, settingsStore, discover: channelModelsRoute, fetchImpl });
    }

    if (consoleRoute || settingsRoute) {
      if (consoleRoute && req.method === 'GET') return json(res, 200, await consoleView(settingsStore.read()));
      if (!settingsRoute || !write) return fail(404, 'notFound');
      const body = await readWriteBody();
      if (!body) return;
      if (Object.keys(body).length !== 3 || !['revision', 'global', 'agents'].every(key => Object.hasOwn(body, key))) {
        return fail(400, 'invalidRequest');
      }
      try {
        return json(res, 200, await consoleView(settingsStore.save(body)));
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
      const { channel, model, kind, thinking } = body;
      const snapshot = getChannels();
      if (Object.keys(body).some(key => !['channel', 'model', 'kind', 'thinking'].includes(key)) ||
          !describeModels(snapshot).some(item => item.ready && item.channel === channel && item.model === model) ||
          !['stream', 'tool', 'thinking'].includes(kind) ||
          (Object.hasOwn(body, 'thinking') && (kind !== 'thinking' || !thinkingLevels.includes(thinking)))) {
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
        const result = await probe({ channels: snapshot, channel, model, kind, thinking, signal });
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
        req, res, body, cookie, reserve, enqueue, verifyQueued: () => verify(cookie),
        watch: (cancel, heartbeat) => watch(cookie, cancel, heartbeat),
        redact: text => redactJijia(redact(cookie, text)),
      });
    }
    if (req.method === 'GET' && req.url === prefix + '/models') {
      const models = runtime.models.map(({ channel, model, ready, api, reasoning }) => ({ channel, model, ready, api, reasoning }));
      return json(res, 200, { models });
    }
    return fail(404, 'notFound');
  }

  return (req, res) => handle(req, res).catch(() => {
    if (res.headersSent) res.end();
    else if (req.url === jijiaSettingsPath) json(res, 503, {
      error: { code: 'settingsUnavailable', message: '积加设置暂不可用。' },
    });
    else if (req.url.startsWith(prefix + '/research/')) json(res, 500, {
      error: { code: 'serviceError', message: '调研服务暂不可用。' },
    });
    else if (req.url.startsWith(prefix + '/voc/')) json(res, 500, {
      error: { code: 'serviceError', message: '分析服务暂不可用。' },
    });
    else if (req.url.startsWith(prefix + '/mcps/') || req.url === internalDataPath || req.url.startsWith(internalDataPath + '/') ||
      ['/console', '/settings', '/channels', '/channels/models'].some(route => req.url === prefix + route)) json(res, 500, {
      error: { code: 'serviceError', message: sharedErrors.serviceError },
    });
    else json(res, 500, { code: 'serviceError' });
  });
}

export async function startAgentServer(configPath) {
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const { listModels, runTurn, probe } = await import('./pi.mjs');
  const handler = createAgentHandler(config, { listModels, runTurn, probe });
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
