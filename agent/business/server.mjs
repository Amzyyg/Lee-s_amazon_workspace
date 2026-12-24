import { createAgentHandler, startAgentServer } from '../server.mjs';
import { createSessions } from './sessions.mjs';

const prefix = '/api/agent/v2';

export function createHandler(config, { listModels, runTurn, probe, tools, callTool, fetchImpl = fetch, getResearchSnapshot }) {
  return createAgentHandler(config, {
    listModels, runTurn, fetchImpl, getResearchSnapshot,
    createLegacyHandler: ({ runtime, json }) =>
      createBusinessRoutes(config, { runtime, json, runTurn, probe, tools, callTool, fetchImpl }),
  });
}

function createBusinessRoutes(config, { runtime, json, runTurn, probe, tools, callTool, fetchImpl }) {
  const { localKey, channels } = config;
  const { models, watch, reserve, secretsFor, redact } = runtime;
  const sessions = createSessions();
  const catalog = tools.map(({ name, description }) => ({ name, description }));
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

  return async function handle({ req, res, cookie, write, readWriteBody, fail }) {
    const match = /^\/api\/agent\/v2\/sessions\/([a-f0-9-]+)(?:\/(send|stop|events))?(?:\?cursor=(\d+))?$/.exec(req.url);
    const session = match && sessions.get(match[1]);
    const action = match?.[2];
    if (match && (!session || (match[3] && action !== 'events'))) return fail(404, 'notFound');
    if (req.method === 'GET') {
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
    const body = await readWriteBody();
    if (!body) return;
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
    const releaseSlot = reserve();
    if (!releaseSlot) return fail(429, 'turnLimit');

    const controller = new AbortController();
    const { signal } = controller;
    const clear = watch(cookie, status => controller.abort(status));
    signal.addEventListener('abort', clear, { once: true });
    function release() {
      clear();
      releaseSlot();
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

    const secrets = secretsFor(cookie);
    const safeContent = redact(cookie, content);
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
  };
}

if (import.meta.main) {
  try {
    await startAgentServer(process.argv[2], async (config, modelLoop) => {
      const { tools, callTool } = await import('./data.mjs');
      return createHandler(config, { ...modelLoop, tools, callTool });
    });
  } catch {
    process.exitCode = 1;
  }
}
