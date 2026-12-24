import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createAgentRuntime } from './runtime.mjs';
import { createResearchHandler } from './research/handler.mjs';
import { createVocHandler } from './voc/handler.mjs';

const prefix = '/api/agent/v2';
const researchErrors = {
  loginRequired: '请登录后继续。', authUnavailable: '登录验证暂不可用。',
  originRejected: '请求来源不符合要求。', invalidRequest: '请求格式无效。',
  researchUnavailable: '调研服务暂不可用。', vocUnavailable: '分析服务暂不可用。',
};

function configured({ localKey, origin, channels, port }) {
  const valid = value => typeof value === 'string' && value.trim().length > 0;
  return valid(localKey) && /^[!-~]+$/.test(localKey) &&
    Number.isInteger(port) && port > 0 && port <= 65535 &&
    valid(origin) && /^https?:\/\//.test(origin) && new URL(origin).origin === origin &&
    Array.isArray(channels) && channels.length > 0 &&
    channels.every(({ id, api, baseUrl, apiKey, models }) =>
      valid(id) && valid(api) && valid(apiKey) && valid(baseUrl) &&
      ['http:', 'https:'].includes(new URL(baseUrl).protocol) &&
      Array.isArray(models) && models.length > 0 &&
      models.every(model => valid(model.id) &&
        (model.reasoning === undefined || typeof model.reasoning === 'boolean')));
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

export function createAgentHandler(config, { listModels, runTurn, fetchImpl = fetch, getResearchSnapshot, createLegacyHandler }) {
  if (!configured(config)) throw new Error('Invalid service configuration');
  const { localKey } = config;
  const runtime = createAgentRuntime(config, { listModels, runTurn, fetchImpl });
  const { models, hasModel, authenticate, acceptsOrigin, verify, watch, reserve, redact, complete: completeTurn } = runtime;
  const legacy = createLegacyHandler?.({ runtime, json });
  const research = typeof config.researchDirectory === 'string' && config.researchDirectory.trim()
    ? createResearchHandler({
        directory: config.researchDirectory,
        getSnapshot: getResearchSnapshot,
        turn: completeTurn,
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
        async complete({ system, prompt, signal }) {
          const { text } = await completeTurn({ systemPrompt: system, input: prompt, maxTokens: 16384 }, signal);
          return text;
        },
        modelName: models.find(item => item.ready)?.model,
      })
    : null;

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const researchRoute = req.url.startsWith(prefix + '/research/');
    const vocRoute = req.url.startsWith(prefix + '/voc/');
    const fail = (status, code) => json(res, status, researchRoute || vocRoute
      ? { error: { code, message: researchErrors[code] } } : { code });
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

    if (researchRoute || vocRoute) {
      const handler = researchRoute ? research : voc;
      if (!handler) return fail(503, researchRoute ? 'researchUnavailable' : 'vocUnavailable');
      const body = write ? await readWriteBody() : {};
      if (!body) return;
      return handler({
        req, res, body, hasModel, cookie, reserve,
        watch: (cancel, heartbeat) => watch(cookie, cancel, heartbeat),
        redact: text => redact(cookie, text),
      });
    }
    if (req.method === 'GET' && req.url === prefix + '/models') return json(res, 200, { models });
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
