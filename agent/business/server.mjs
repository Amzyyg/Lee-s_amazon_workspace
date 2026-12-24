import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createSessions } from './sessions.mjs';
import { createResearchHandler } from '../research/handler.mjs';
import { createVocHandler } from '../voc/handler.mjs';

const prefix = '/api/agent/v2';
const verifyUrl = 'http://127.0.0.1:5080/api/auth/verify';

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

function sessionCookie(header = '') {
  if (header.length > 8192) return;
  const pairs = header.split(';').map(part => part.trim())
    .filter(part => part.startsWith('yfn_admin_session='));
  if (pairs.length === 1 && /^yfn_admin_session=[a-f0-9]{64}$/i.test(pairs[0])) return pairs[0];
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

export function createHandler(config, { listModels, runTurn, probe, tools, callTool, fetchImpl = fetch, getResearchSnapshot }) {
  if (!configured(config)) throw new Error('Invalid service configuration');
  const { localKey, channels, origin } = config;
  const sessions = createSessions();
  const models = listModels(channels).map(({ channel, model, ready }) => {
    const source = channels.find(item => item.id === channel);
    const api = ['openai-completions', 'openai-responses', 'anthropic-messages'].includes(source.api)
      ? source.api : undefined;
    const reasoning = source.models.find(item => item.id === model)?.reasoning;
    return { channel, model, ready, api, reasoning };
  });
  const catalog = tools.map(({ name, description }) => ({ name, description }));
  let active = 0;
  const researchModel = models.find(item => item.ready);
  const research = typeof config.researchDirectory === 'string' && config.researchDirectory.trim()
    ? createResearchHandler({
        directory: config.researchDirectory,
        getSnapshot: getResearchSnapshot,
        turn: ({ systemPrompt, input, maxTokens }, signal) => runTurn({
          channels, channel: researchModel.channel, model: researchModel.model, systemPrompt, maxTokens,
          messages: [{ role: 'user', content: input }], signal, tools: [], onDelta() {}, onTool() {},
          callTool() { throw new Error('Research tools are disabled'); },
        }),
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

  async function complete({ system, prompt, signal }) {
    const { text } = await runTurn({
      channels, channel: researchModel.channel, model: researchModel.model, systemPrompt: system, maxTokens: 16384,
      messages: [{ role: 'user', content: prompt }], signal, tools: [], onDelta() {}, onTool() {},
      callTool() { throw new Error('VOC tools are disabled'); },
    });
    return text;
  }

  const voc = typeof config.vocDirectory === 'string' && config.vocDirectory.trim()
    ? createVocHandler({
        directory: config.vocDirectory, api, complete, modelName: researchModel?.model,
      })
    : null;

  async function verify(cookie) {
    try {
      const response = await fetchImpl(verifyUrl, {
        headers: { Cookie: cookie, 'X-Yfn-Local-Key': localKey },
        redirect: 'error', signal: AbortSignal.timeout(5000)
      });
      if (response.status === 204) return 204;
      await response.body?.cancel();
      if (response.status === 401) return 401;
    } catch {
      return 503;
    }
    return 503;
  }

  function watch(cookie, cancel, heartbeat) {
    let closed = false;
    const timer = setInterval(async () => {
      const status = await verify(cookie);
      if (closed) return;
      if (status !== 204) cancel(status === 401 ? 'revoked' : 'authUnavailable');
      else heartbeat?.();
    }, 10000);
    return () => {
      closed = true;
      clearInterval(timer);
    };
  }

  function stream(res, session, cursor, cookie) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no'
    });
    res.flushHeaders();
    function send(value, terminal) {
      if (res.writableEnded || res.destroyed) return;
      res.write(value);
      if (terminal || res.writableLength > 512 * 1024) res.end();
    }
    const unsubscribe = sessions.subscribe(session, cursor, send);
    if (!session.turn || res.writableEnded || res.destroyed) {
      unsubscribe();
      if (!res.writableEnded && !res.destroyed) res.end();
      return;
    }
    const clear = watch(cookie, status => {
      send(`event: auth\ndata: ${JSON.stringify({ status })}\n\n`, true);
    }, () => send(': keep-alive\n\n'));
    res.once('close', () => {
      unsubscribe();
      clear();
    });
  }

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const researchRoute = req.url.startsWith(prefix + '/research/');
    const vocRoute = req.url.startsWith(prefix + '/voc/');
    const researchErrors = {
      loginRequired: '请登录后继续。', authUnavailable: '登录验证暂不可用。',
      originRejected: '请求来源不符合要求。', invalidRequest: '请求格式无效。',
      researchUnavailable: '调研服务暂不可用。', vocUnavailable: '分析服务暂不可用。',
    };
    const fail = (status, code) => json(res, status, researchRoute || vocRoute
      ? { error: { code, message: researchErrors[code] } } : { code });
    const cookie = sessionCookie(req.headers.cookie);
    const auth = cookie ? await verify(cookie) : 401;
    if (auth === 401) return fail(401, 'loginRequired');
    if (auth !== 204) return fail(503, 'authUnavailable');

    const write = req.method === 'POST';
    if (write && (req.headers.origin !== origin ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin'))) {
      return fail(403, 'originRejected');
    }
    if (researchRoute || vocRoute) {
      const handler = researchRoute ? research : voc;
      if (!handler) return fail(503, researchRoute ? 'researchUnavailable' : 'vocUnavailable');
      const body = write ? await bodyOf(req) : {};
      if (typeof body === 'number') return fail(body, 'invalidRequest');
      if (write) {
        const status = await verify(cookie);
        if (status === 401) return fail(401, 'loginRequired');
        if (status !== 204) return fail(503, 'authUnavailable');
      }
      const secrets = [cookie.slice('yfn_admin_session='.length), localKey, ...channels.map(item => item.apiKey)];
      const redact = text => {
        let value = text.replace(/(?:yfn_admin_session=|x-yfn-local-key\s*:\s*|bearer\s+)[^\s;]+/gi, '…');
        for (const secret of secrets) value = value.replaceAll(secret, '…');
        return value;
      };
      return handler({
        req, res, body, redact, hasModel: Boolean(researchModel), cookie,
        watch: (cancel, heartbeat) => watch(cookie, cancel, heartbeat),
        reserve() {
          if (active >= 2) return null;
          active++;
          return () => { active--; };
        },
      });
    }
    const match = /^\/api\/agent\/v2\/sessions\/([a-f0-9-]+)(?:\/(send|stop|events))?(?:\?cursor=(\d+))?$/.exec(req.url);
    const session = match && sessions.get(match[1]);
    const action = match?.[2];
    if (match && (!session || (match[3] && action !== 'events'))) return fail(404, 'notFound');
    if (req.method === 'GET') {
      if (req.url === prefix + '/models') return json(res, 200, { models });
      if (req.url === prefix + '/tools') return json(res, 200, { tools: catalog });
      if (req.url === prefix + '/sessions') return json(res, 200, { sessions: sessions.list() });
      if (session && !action) return json(res, 200, sessions.snapshot(session));
      if (action === 'events') {
        const raw = req.headers['last-event-id'] ?? match[3] ?? '0';
        if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) return fail(400, 'invalidCursor');
        if (session.subscribers.size >= 8) return fail(429, 'streamLimit');
        return stream(res, session, Number(raw), cookie);
      }
    }
    const probing = req.url === prefix + '/probe';
    const creating = req.url === prefix + '/sessions';
    if (!write || !(creating || probing || action === 'stop' || action === 'send')) {
      return fail(404, 'notFound');
    }
    const body = await bodyOf(req);
    if (typeof body === 'number') return fail(body, 'invalidRequest');
    const currentAuth = await verify(cookie);
    if (currentAuth === 401) return fail(401, 'loginRequired');
    if (currentAuth !== 204) return fail(503, 'authUnavailable');
    if (session && sessions.get(session.id) !== session) return fail(404, 'notFound');
    if (creating || action === 'stop') {
      if (Object.keys(body).length) return fail(400, 'invalidRequest');
      if (creating) return json(res, 201, sessions.snapshot(sessions.create()));
      session.turn?.abort('stopped');
      return json(res, 200, sessions.snapshot(session));
    }

    const { channel, model, content, kind } = body;
    if (Object.keys(body).length !== 3 ||
        !models.some(item => item.ready && item.channel === channel && item.model === model) ||
        (probing ? !['stream', 'tool', 'thinking'].includes(kind)
          : typeof content !== 'string' || !content.trim() || content.length > 8192)) {
      return fail(400, 'invalidRequest');
    }
    if (session?.turn) return fail(409, 'running');
    if (active >= 2) return fail(429, 'turnLimit');

    const controller = new AbortController();
    const { signal } = controller;
    const clear = watch(cookie, status => controller.abort(status));
    signal.addEventListener('abort', clear, { once: true });
    active++;
    function release() {
      clear();
      active--;
    }
    if (probing) {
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
        release();
      }
      if (signal.reason === 'disconnected') return;
      return signal.reason === 'revoked' ? fail(401, 'loginRequired') : fail(503, 'authUnavailable');
    }

    const secrets = [cookie.slice('yfn_admin_session='.length), localKey, ...channels.map(item => item.apiKey)];
    let safeContent = content.replace(/(?:yfn_admin_session=|x-yfn-local-key\s*:\s*|bearer\s+)[^\s;]+/gi, '…');
    for (const secret of secrets) safeContent = safeContent.replaceAll(secret, '…');
    let evidence;
    sessions.start(session, { channel, model, content: safeContent }, controller, async callbacks => runTurn({
      channels, channel, model, tools, ...callbacks,
      onTool({ name, status }) {
        callbacks.onTool({ name, status, ...evidence });
        evidence = undefined;
      },
      async callTool(name, args) {
        const result = await callTool(name, args, { cookie, localKey, signal, fetchImpl });
        const { properties } = tools.find(tool => tool.name === name).inputSchema;
        const query = Object.fromEntries(Object.entries(args).filter(([key]) => Object.hasOwn(properties, key)));
        // data.mjs projects results to business fields. Also exclude relay credentials from both projections.
        let truncated = result.truncated === true;
        const safe = JSON.stringify({ query, result }, (key, value) => {
          if (typeof value === 'string' && (secrets.some(secret => value.includes(secret)) ||
              /yfn_admin_session|x-yfn-local-key|https?:\/\/|bearer\s/i.test(value))) {
            truncated = true;
            return null;
          }
          return value;
        });
        evidence = { ...JSON.parse(safe), truncated };
        if (Buffer.byteLength(JSON.stringify(evidence.query)) > 1024) {
          evidence.query = {};
          evidence.truncated = true;
        }
        return evidence.result;
      }
    })).finally(release);
    return json(res, 202, sessions.snapshot(session));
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

if (import.meta.main) {
  try {
    const config = JSON.parse(await readFile(process.argv[2], 'utf8'));
    const { listModels, runTurn, probe } = await import('./pi.mjs');
    const { tools, callTool } = await import('./data.mjs');
    const handler = createHandler(config, { listModels, runTurn, probe, tools, callTool });
    const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, handler);
    server.once('error', () => { process.exitCode = 1; });
    server.listen(config.port, '127.0.0.1');
  } catch {
    process.exitCode = 1;
  }
}
