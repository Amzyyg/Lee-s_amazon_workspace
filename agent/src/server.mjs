import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { SettingsStore } from './settings.mjs';
import { SessionStore } from './sessions.mjs';
import { AgentError, invalid, publicError } from './errors.mjs';
import { runPi } from './pi-runtime.mjs';
import { discoverModels, recommendation } from './model-catalog.mjs';
import { BusinessClient } from './business.mjs';
import { ResearchClient } from './research.mjs';
import { AuthoringService, MethodAuthoringService } from './authoring.mjs';
import { McpReservationStore } from './mcp-reservation.mjs';
import { WorkbenchClient } from './workbench-client.mjs';
import { WORKBENCH_OPERATIONS } from './workbench-catalog.mjs';
import { createInternalServiceFetch } from './internal-service-fetch.mjs';
import { assetRoutes } from './asset-routes.mjs';
import { AssetAuthoringService } from './asset-authoring.mjs';
import { KnowledgeBaseStore } from './knowledge-base.mjs';
import { knowledgeBaseRoutes } from './knowledge-base-routes.mjs';
import { workspaceView } from './workspace.mjs';
import { WorkflowService, workflowRoutes } from './workflows.mjs';
// Browser origins trusted by the loopback Agent transport. Local development keeps the two Vite origins; a deployed
// runtime may supply an explicit server-side list (for example its public HTTP gateway). A request can never add to it.
export const DEFAULT_ALLOWED_ORIGINS = Object.freeze(['http://127.0.0.1:5174', 'http://localhost:5174']);
export function normalizeAllowedOrigins(value = DEFAULT_ALLOWED_ORIGINS) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 8) throw new Error('AGENT_ALLOWED_ORIGINS_INVALID');
  const seen = new Set();
  return value.map(item => {
    if (typeof item !== 'string' || item.length > 200 || item.includes('*')) throw new Error('AGENT_ALLOWED_ORIGINS_INVALID');
    let url;
    try { url = new URL(item); } catch { throw new Error('AGENT_ALLOWED_ORIGINS_INVALID'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== item || url.username || url.password || url.pathname !== '/' || url.search || url.hash || seen.has(item)) throw new Error('AGENT_ALLOWED_ORIGINS_INVALID');
    seen.add(item);
    return item;
  });
}

// Most routes take JSON. The streaming authoring route also accepts its own NDJSON media type for the
// request body, but the body itself is still one JSON object, so nothing else changes.
async function body(req, maxBytes = 1024 * 1024, mediaTypes = ['application/json']) {
  const contentType = String(req.headers['content-type'] || '');
  if (!mediaTypes.some(mediaType => contentType.startsWith(mediaType))) invalid('请求需要JSON格式。');
  let size = 0;
  const parts = [];
  for await (const part of req) {
    size += part.length;
    if (size > maxBytes) throw new AgentError(413, 'bodyTooLarge', '请求内容过大。');
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { invalid('JSON格式无效。'); }
}
function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(value));
}
export function createAgentServer({ directory, internalKey, runner = runPi, catalogFetch, knowledgeFetch, businessClient, researchClient, workbenchClient, allowedOrigins, workflowPython }) {
  if (typeof internalKey !== 'string' || internalKey.length < 32) throw new Error('AGENT_INTERNAL_KEY_REQUIRED');
  const trustedOrigins = normalizeAllowedOrigins(allowedOrigins);
  // The default business/research/workbench clients read through the local gateway (Vite, 127.0.0.1:5174) for the
  // signed-in operator. They authenticate as an internal service with this subproject's own key, added by the wrapper
  // only for that exact origin. An explicitly injected client (offline tests, a future transport) is left exactly as
  // given, and an explicit null still means "not connected".
  const serviceFetch = createInternalServiceFetch(internalKey);
  const business = businessClient === undefined ? new BusinessClient(serviceFetch) : businessClient;
  const research = researchClient === undefined ? new ResearchClient(serviceFetch) : researchClient;
  const workbench = workbenchClient === undefined ? new WorkbenchClient(serviceFetch) : workbenchClient;
  const settings = new SettingsStore(directory);
  const knowledgeBase = new KnowledgeBaseStore(directory, { fetch: knowledgeFetch });
  const sessions = new SessionStore(directory, settings, runner, business, research, workbench, knowledgeBase);
  sessions.recoverRuns();
  const authoring = new AuthoringService(settings, runner, directory);
  const methodAuthoring = new MethodAuthoringService(settings, runner, directory, sessions.methods);
  const mcp = new McpReservationStore(directory, sessions.libraries.roles);
  const assetAuthoring = new AssetAuthoringService(sessions);
  const workflows = new WorkflowService({ directory, settings, runner, packages: sessions.packages, python: workflowPython });
  let probeRunning = false;
  const server = createServer(async (req, res) => {
    try {
      const remote = req.socket.remoteAddress;
      const supplied = Buffer.from(String(req.headers['x-yfn-agent-key'] || ''));
      const expected = Buffer.from(internalKey);
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote) || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new AgentError(401, 'unauthorized', 'Agent服务未授权。');
      if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && !trustedOrigins.includes(req.headers.origin))) throw new AgentError(403, 'originRejected', '不允许跨站请求。');
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      const method = req.method;
      if (method === 'GET' && pathname === '/api/agent/health') return json(res, 200, { status: 'ok', stage: 'M2', workspaceNext: true, knowledgeBase: true, activeRequests: sessions.running.size + workflows.running.size + sessions.importing.size + Number(probeRunning) + Number(authoring.running) + Number(methodAuthoring.running) + Number(assetAuthoring.running) + Number(Boolean(knowledgeBase.job)) + knowledgeBase.queries.size, businessToolsConnected: Boolean(business), workbenchReadOnly: Boolean(workbench), workbenchOperationCount: Object.keys(WORKBENCH_OPERATIONS).length, autoCompaction: true, advertisingAdvice: true, storedResearch: Boolean(research), operatingKnowledge: true, libraryManagement: true, textSkills: true, roleManagement: true, aiDraftAuthoring: true, analysisBasis: true, mcpReservation: true, mcpExecution: false });
      if (method === 'GET' && pathname === '/api/agent/workspace') return json(res, 200, workspaceView({ sessions, settings, mcp, knowledgeBase }));
      if (method === 'PUT' && pathname === '/api/agent/workspace/preferences') return json(res, 200, sessions.workspace.save(await body(req)));
      if (await workflowRoutes({ pathname, method, req, res, body, json, workflows })) return;
      if (await knowledgeBaseRoutes({ pathname, method, req, res, body, json, knowledgeBase })) return;
      if (await assetRoutes({ pathname, method, req, res, body, json, sessions, authoring: assetAuthoring })) return;
      if (method === 'GET' && pathname === '/api/agent/analysis/methods') return json(res, 200, sessions.methods.list());
      if (method === 'POST' && pathname === '/api/agent/analysis/methods') return json(res, 201, { method: sessions.methods.create(await body(req)) });
      const methodRoute = /^\/api\/agent\/analysis\/methods\/([^/]+)(?:\/(history))?$/.exec(pathname);
      if (methodRoute) {
        const [, id, action] = methodRoute;
        if (method === 'GET' && action === 'history') return json(res, 200, sessions.methods.history(id));
        if (method === 'GET' && !action) return json(res, 200, { method: sessions.methods.current(id) });
        if (method === 'PUT' && !action) return json(res, 200, { method: sessions.methods.update(id, await body(req)) });
      }
      if (method === 'GET' && pathname === '/api/agent/business/options') return json(res, 200, await sessions.requireBusiness().options());
      if (method === 'GET' && pathname === '/api/agent/research/options') {
        const controller = new AbortController();
        const cancel = () => { if (!res.writableEnded) controller.abort(); };
        res.on('close', cancel);
        try { return json(res, 200, await sessions.requireResearch().options(controller.signal)); }
        finally { res.off('close', cancel); }
      }
      if (method === 'GET' && pathname === '/api/agent/settings') return json(res, 200, settings.public());
      if (method === 'PUT' && pathname === '/api/agent/settings') return json(res, 200, settings.save(await body(req)));
      if (method === 'GET' && pathname === '/api/agent/models/recommendation') {
        const query = new URL(req.url, 'http://127.0.0.1').searchParams;
        return json(res, 200, { recommendation: recommendation(query.get('modelId'), query.get('protocol')) });
      }
      if (method === 'POST' && pathname === '/api/agent/models/discover') {
        const input = await body(req);
        const controller = new AbortController();
        const cancel = () => { if (!res.writableEnded) controller.abort(); };
        res.on('close', cancel);
        try { return json(res, 200, await discoverModels(input, settings.read(), { fetch: catalogFetch, signal: controller.signal })); }
        finally { res.off('close', cancel); }
      }
      if (method === 'POST' && pathname === '/api/agent/test') {
        const input = await body(req);
        const selected = settings.resolve(input.selection);
        if (probeRunning) throw new AgentError(409, 'testBusy', '已有连接测试正在运行。');
        probeRunning = true;
        const controller = new AbortController();
        const cancel = () => { if (!res.writableEnded) controller.abort(); };
        res.on('close', cancel);
        const started = Date.now();
        try {
          const result = await runner({ ...selected, text: 'Call the verification tool once and return its token.', cwd: directory, probe: true, maxSteps: 4, timeoutMs: 60000, signal: controller.signal });
          if (result.error) throw new AgentError(502, result.error.code, result.error.message);
          return json(res, 200, { ok: true, text: result.toolCallVerified ? '模型回复与工具调用已验证。' : '模型已回复，但未完成工具调用验证。', elapsedMs: Date.now() - started, toolCallVerified: result.toolCallVerified });
        } finally { probeRunning = false; res.off('close', cancel); }
      }
      if (pathname === '/api/agent/sessions') {
        if (method === 'GET') return json(res, 200, sessions.list());
        if (method === 'POST') return json(res, 201, await sessions.create(await body(req)));
      }
      if (method === 'POST' && pathname === '/api/agent/authoring/generate') {
        const input = await body(req);
        const controller = new AbortController();
        const cancel = () => { if (!res.writableEnded) controller.abort(); };
        res.on('close', cancel);
        try { return json(res, 200, await authoring.generate(input, controller.signal)); }
        finally { res.off('close', cancel); }
      }
      // Explicit potential-cost method generation. Input, selection and version checks happen before the
      // NDJSON stream starts, so those failures stay ordinary JSON errors; the stream then carries only
      // start/delta/done or a terminal error frame and never writes a method or a conversation.
      if (method === 'POST' && pathname === '/api/agent/analysis/authoring') {
        const prepared = methodAuthoring.prepare(await body(req, undefined, ['application/json', 'application/x-ndjson']));
        const controller = new AbortController();
        const cancel = () => { if (!res.writableEnded) controller.abort(); };
        res.on('close', cancel);
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
        const emit = event => { if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(event)}\n`); };
        try { await methodAuthoring.run(prepared, emit, controller.signal); }
        finally { res.off('close', cancel); res.end(); }
        return;
      }
      if (pathname === '/api/agent/folders') {
        if (method === 'GET') return json(res, 200, sessions.folders.list());
        if (method === 'POST') return json(res, 201, sessions.folders.create(await body(req)));
      }
      const folderRoute = /^\/api\/agent\/folders\/([^/]+)$/.exec(pathname);
      if (folderRoute && method === 'PUT') return json(res, 200, sessions.folders.rename(folderRoute[1], await body(req)));
      const mcpRoute = /^\/api\/agent\/mcp\/connections(?:\/([^/]+))?$/.exec(pathname);
      if (mcpRoute) {
        if (method === 'GET' && !mcpRoute[1]) return json(res, 200, mcp.list());
        if (method === 'POST' && !mcpRoute[1]) return json(res, 201, mcp.save(await body(req)));
        if (method === 'PUT' && mcpRoute[1]) return json(res, 200, mcp.save(await body(req), mcpRoute[1]));
      }
      const memoryHistory = /^\/api\/agent\/library\/memories\/([^/]+)\/history$/.exec(pathname);
      if (memoryHistory && method === 'GET') return json(res, 200, sessions.libraries.memories.history(memoryHistory[1]));
      const taskContextRoute = /^\/api\/agent\/sessions\/([^/]+)\/task-context$/.exec(pathname);
      if (taskContextRoute) {
        if (method === 'GET') return json(res, 200, sessions.taskContext(taskContextRoute[1]));
        if (method === 'POST') {
          const input = await body(req), controller = new AbortController(), cancel = () => { if (!res.writableEnded) controller.abort(); };
          res.on('close', cancel);
          try { return json(res, 200, await sessions.writeTaskContext(taskContextRoute[1], input, controller.signal)); }
          finally { res.off('close', cancel); }
        }
      }
      const roleHistory = /^\/api\/agent\/library\/roles\/([^/]+)\/(history|restore)$/.exec(pathname);
      if (roleHistory) {
        if (method === 'GET' && roleHistory[2] === 'history') return json(res, 200, sessions.libraries.roles.history(roleHistory[1]));
        if (method === 'POST' && roleHistory[2] === 'restore') return json(res, 200, sessions.libraries.roles.restore(roleHistory[1], await body(req)));
      }
      const libraryRoute = /^\/api\/agent\/library\/([^/]+)(?:\/([^/]+)(?:\/(activate|retire))?)?$/.exec(pathname);
      if (libraryRoute) {
        const [, collection, resourceId, action] = libraryRoute;
        const library = sessions.library(collection);
        if (method === 'GET' && !resourceId) return json(res, 200, library.list());
        if (method === 'POST' && !resourceId) return json(res, 201, sessions.writeLibrary(collection, await body(req)));
        if (method === 'PUT' && resourceId && !action) return json(res, 200, sessions.writeLibrary(collection, await body(req), resourceId));
        if (method === 'POST' && resourceId && action) return json(res, 200, sessions.writeLibrary(collection, await body(req), resourceId, action));
      }
      const knowledgeRoute = /^\/api\/agent\/sessions\/([^/]+)\/knowledge(?:\/([^/]+)(?:\/(confirm|retire))?)?$/.exec(pathname);
      if (knowledgeRoute) {
        const [, id, knowledgeId, action] = knowledgeRoute;
        if (method === 'GET' && !knowledgeId) return json(res, 200, sessions.knowledge(id));
        if (method === 'POST' && !knowledgeId) return json(res, 201, sessions.writeKnowledge(id, await body(req)));
        if (method === 'PUT' && knowledgeId && !action) return json(res, 200, sessions.writeKnowledge(id, await body(req), knowledgeId));
        if (method === 'POST' && knowledgeId && action) return json(res, 200, sessions.writeKnowledge(id, await body(req), knowledgeId, action));
      }
      const researchRoute = /^\/api\/agent\/sessions\/([^/]+)\/research(?:\/([^/]+))?$/.exec(pathname);
      if (researchRoute) {
        const [, id, researchId] = researchRoute;
        if (method === 'GET' && researchId) return json(res, 200, sessions.research(id, researchId));
        if (method === 'POST' && !researchId) {
          const input = await body(req);
          const controller = new AbortController();
          const cancel = () => { if (!res.writableEnded) controller.abort(); };
          res.on('close', cancel);
          try { return json(res, 200, await sessions.attachResearch(id, input, controller.signal)); }
          finally { res.off('close', cancel); }
        }
      }
      const evidenceRoute = /^\/api\/agent\/sessions\/([^/]+)\/evidence\/([^/]+)$/.exec(pathname);
      if (evidenceRoute && method === 'GET') return json(res, 200, sessions.evidence(evidenceRoute[1], evidenceRoute[2]));
      const rootRun = /^\/api\/agent\/sessions\/([^/]+)\/runs(?:\/([^/]+)(?:\/(events|stop))?)?$/.exec(pathname);
      if (rootRun) {
        const [, sid, rid, action] = rootRun; sessions.read(sid);
        if (method === 'POST' && !rid) return json(res, 202, sessions.startRun(sid, await body(req, 15 * 1024 * 1024)));
        if (method === 'GET' && !rid) return json(res, 200, { items: sessions.runs.list(sid).map(run => sessions.runs.view(run)) });
        if (method === 'GET' && rid && !action) return json(res, 200, sessions.run(sid, rid));
        if (method === 'GET' && action === 'events') return json(res, 200, sessions.runEvents(sid, rid, Number(new URL(req.url, 'http://127.0.0.1').searchParams.get('after') ?? '0')));
        if (method === 'POST' && action === 'stop') { await body(req); return json(res, 200, sessions.stopRun(sid, rid)); }
      }
      const feedbackRoute = /^\/api\/agent\/sessions\/([^/]+)\/messages\/([^/]+)\/feedback$/.exec(pathname);
      if (feedbackRoute && method === 'PUT') return json(res, 200, sessions.feedback(feedbackRoute[1], feedbackRoute[2], await body(req)));
      const match = /^\/api\/agent\/sessions\/([^/]+)(?:\/(messages|stop|metadata))?$/.exec(pathname);
      if (match) {
        const [, id, operation] = match;
        if (!operation && method === 'GET') return json(res, 200, sessions.get(id));
        if (!operation && method === 'PATCH') return json(res, 200, await sessions.select(id, await body(req)));
        if (!operation && method === 'DELETE') return json(res, 200, sessions.archive(id, await body(req)));
        if (operation === 'metadata' && method === 'PATCH') return json(res, 200, sessions.metadata(id, await body(req)));
        if (operation === 'stop' && method === 'POST') { await body(req); return json(res, 200, sessions.stop(id)); }
        if (operation === 'messages' && method === 'POST') {
          const input = await body(req, 15 * 1024 * 1024);
          const accepted = input.requestKey === undefined ? null : sessions.acceptRequest(id, input);
          if (accepted && !accepted.prepared) { res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ type: 'done', session: sessions.get(id) }) + '\n'); return; }
          const prepared = accepted?.prepared ?? sessions.prepare(id, input.text, input.images, input.researchIds, input.knowledgeRefs, input.memoryRefs, input.skillRefs, input.roleRef, input.analysisMethodId, input.analysisMethodVersion, input.runtime, input.rerunOf);
          const controller = new AbortController();
          const cancel = () => { if (!res.writableEnded) controller.abort(); };
          res.on('close', cancel);
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
          const emit = event => { if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(event)}\n`); };
          try { await sessions.send(prepared, emit, controller.signal); }
          catch (caught) { const error = publicError(caught); emit({ type: 'error', code: error.code, message: error.message }); }
          finally { res.off('close', cancel); res.end(); }
          return;
        }
      }
      throw new AgentError(404, 'notFound', '接口不存在。');
    } catch (caught) {
      if (res.destroyed || res.writableEnded) return;
      const error = publicError(caught);
      if (!res.headersSent) json(res, error.status, { title: error.code, detail: error.message });
      else res.end();
    }
  });
  return { server, settings, sessions, knowledgeBase, workflows };
}
