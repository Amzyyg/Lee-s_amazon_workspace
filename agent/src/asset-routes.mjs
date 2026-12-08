import { fail, shape, text } from './asset-common.mjs';
import { saveAssetDraft } from './asset-drafts.mjs';
import { skillTemplate, SKILL_DIRECTORIES } from './skill-packages.mjs';
import { knowledgeScopes } from './knowledge-context.mjs';
import { runtimeKnowledgeRecord } from './task-context.mjs';
import { adviceReview } from './advice-review.mjs';
export async function assetRoutes({ pathname, method, req, res, body, json, sessions: host, authoring }) {
  if (!pathname.startsWith('/api/agent/assets/') && !/^\/api\/agent\/roles\/[^/]+\/invoke$/.test(pathname)) return false;
  const prefix = '/api/agent/assets';
  const stream = async work => { const controller = new AbortController(), cancel = () => { if (!res.writableEnded) controller.abort(); }; res.on('close', cancel); res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' }); const emit = event => { if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify(event) + '\n'); }; try { await work(emit, controller.signal); } finally { res.off('close', cancel); res.end(); } };
  if (pathname === prefix + '/drafts' && method === 'POST') { json(res, 201, saveAssetDraft(host, await body(req, 3 * 1024 * 1024))); return true; }
  if (pathname === prefix + '/cards/preview' && method === 'POST') { const input = await body(req); shape(input, ['sessionId', 'query']); const record = runtimeKnowledgeRecord(host, host.read(text(input.sessionId, 160))), products = knowledgeScopes(record), items = host.workspace.read().knowledgeEnabled ? host.cards.searchMany(products, input.query ?? '') : []; json(res, 200, { items, total: items.length, products }); return true; }
  if (pathname === prefix + '/cards') { if (method === 'GET') json(res, 200, host.cards.list()); else if (method === 'POST') json(res, 201, host.cards.save(await body(req))); else return false; return true; }
  if (pathname === prefix + '/bindings' && method === 'POST') { json(res, 200, host.cards.bind(await body(req))); return true; }
  const card = /^\/api\/agent\/assets\/cards\/([^/]+)(?:\/(history|retire))?$/.exec(pathname);
  if (card) { const [, id, action] = card; if (method === 'GET' && action === 'history') json(res, 200, host.cards.history(id)); else if (method === 'PUT' && !action) json(res, 200, host.cards.save(await body(req), id)); else if (method === 'POST' && action === 'retire') json(res, 200, host.cards.retire(id, await body(req))); else return false; return true; }
  if (pathname === prefix + '/skills') { if (method === 'GET') json(res, 200, host.packages.list()); else if (method === 'POST') json(res, 201, host.packages.save(await body(req, 3 * 1024 * 1024))); else return false; return true; }
  if (pathname === prefix + '/templates' && method === 'GET') { json(res, 200, host.packages.templates()); return true; }
  const template = /^\/api\/agent\/assets\/templates\/([^/]+)$/.exec(pathname);
  if (template && method === 'GET') { json(res, 200, host.packages.template(template[1])); return true; }
  if (pathname === prefix + '/skills/from-text' && method === 'POST') {
    const input = await body(req); shape(input, ['id', 'title', 'textId', 'textVersion', 'confirmed']); const old = host.libraries.skills.select(null, [{ id: input.textId, version: input.textVersion }])[0];
    if (old.convertedTo) fail('assetVersionConflict', '旧资料已经转换，请打开对应包，未重复创建。');
    const title = text(input.title, 100), draft = host.packages.save({ id: input.id, title, schemaVersion: 2, directories: [...SKILL_DIRECTORIES], legacyOrigin: { id: old.id, version: old.version }, provenance: { kind: 'legacy' }, source: `legacy:${old.id}@${old.version}`, files: { 'SKILL.md': skillTemplate(title, '按任务需要读取原始流程，完整保留其分支和限制；未读部分不可声称已完成。', '[完整原文](sops/legacy.md)'), 'sops/legacy.md': old.content } });
    if (input.confirmed === true) host.libraries.skills.markConverted(old.id, old.version, { id: draft.id, version: draft.version });
    json(res, 201, draft); return true;
  }
  const skill = /^\/api\/agent\/assets\/skills\/([^/]+)(?:\/(publish|configure|export|history))?$/.exec(pathname);
  if (skill) { const [, id, action] = skill;
    if (method === 'GET' && !action) json(res, 200, host.packages.draft(id));
    else if (method === 'GET' && action === 'history') json(res, 200, { items: host.packages.current(id).releases });
    else if (method === 'GET' && action === 'export') { const query = new URL(req.url, 'http://127.0.0.1').searchParams, version = query.has('version') ? Number(query.get('version')) : null; json(res, 200, host.packages.export(id, version)); }
    else if (method === 'PUT' && !action) json(res, 200, host.packages.save(await body(req, 3 * 1024 * 1024), id));
    else if (method === 'POST' && action === 'publish') { const draft = host.packages.draft(id); for (const guide of draft.config.guides) host.validateGuide(guide); json(res, 200, host.packages.publish(id, await body(req))); }
    else if (method === 'POST' && action === 'configure') {
      const input = await body(req), item = host.packages.current(id);
      if (input.enabled && item.legacyOrigin) { const origin = host.libraries.skills.list().items.find(row => row.id === item.legacyOrigin.id); if (origin && !origin.convertedTo && origin.version === item.legacyOrigin.version) host.libraries.skills.markConverted(origin.id, origin.version, { id, version: item.version }); host.libraries.skills.conversionSource(id, item.legacyOrigin); }
      const configured = host.packages.configure(id, input);
      if (input.enabled && item.legacyOrigin) host.libraries.skills.completeConversion(id, item.legacyOrigin, configured.publishedVersion);
      json(res, 200, configured);
    }
    else return false; return true;
  }
  if (pathname === prefix + '/guides' && method === 'GET') {
    const items = host.methods.list().methods.map(item => ({ kind: 'method', id: item.id, version: item.version, title: item.title }));
    for (const skill of host.packages.list().items.filter(item => item.publishedVersion)) { const release = host.packages.release(skill.id, skill.publishedVersion); for (const resource of release.resources.filter(item => item.path.endsWith('.mmd'))) items.push({ kind: 'resource', id: skill.id, version: release.version, resourceId: resource.id, title: release.title, path: resource.path }); }
    json(res, 200, { items }); return true;
  }
  const guide = /^\/api\/agent\/assets\/guide$/.test(pathname);
  if (guide && method === 'POST') { const input = await body(req); host.validateGuide(input); if (input.kind === 'method') json(res, 200, host.methods.history(input.id).versions.find(item => item.version === input.version)); else json(res, 200, host.packages.resource(input.id, input.version, input.resourceId)); return true; }
  const resultRoute = /^\/api\/agent\/assets\/sessions\/([^/]+)\/tasks\/([^/]+)\/results\/(\d+)$/.exec(pathname);
  if (resultRoute && method === 'GET') { host.read(resultRoute[1]); json(res, 200, host.tasks.result(resultRoute[2], resultRoute[1], Number(resultRoute[3]))); return true; }
  const reviewRoute = /^\/api\/agent\/assets\/sessions\/([^/]+)\/tasks\/([^/]+)\/advice\/([^/]+)\/review$/.exec(pathname);
  if (reviewRoute && ['GET', 'PUT'].includes(method)) { const [, sid, tid, aid] = reviewRoute; host.read(sid); if (method === 'PUT' && host.running.has(sid)) fail('sessionBusy', '运行中不能修改人工审阅。'); json(res, 200, adviceReview(host, sid, tid, aid, method === 'PUT' ? await body(req) : undefined)); return true; }
  const artifactRoute = /^\/api\/agent\/assets\/sessions\/([^/]+)\/tasks\/([^/]+)\/artifacts(?:\/([^/]+)(?:\/(download))?)?$/.exec(pathname);
  if (artifactRoute) {
    const [, sid, tid, aid, action] = artifactRoute; host.read(sid);
    if (method === 'POST' && !aid) { json(res, 201, host.artifacts.publish(sid, tid, await body(req))); return true; }
    if (method === 'GET' && aid) { const item = host.artifacts.get(sid, tid, aid); if (action === 'download') { res.writeHead(200, { 'Content-Type': item.mediaType, 'Content-Disposition': `attachment; filename="report-${item.resultRevision}.${item.format === 'html' ? 'html' : 'md'}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" }); res.end(item.content); } else json(res, 200, item); return true; }
  }
  const task = /^\/api\/agent\/assets\/sessions\/([^/]+)\/tasks(?:\/([^/]+)(?:\/(feedback))?)?$/.exec(pathname);
  if (task) { const [, sessionId, id, action] = task; host.read(sessionId);
    if (method === 'GET' && !id) json(res, 200, host.tasks.list(sessionId));
    else if (method === 'GET' && id && !action) json(res, 200, host.tasks.view(id, sessionId, host.running.has(sessionId)));
    else if (method === 'POST' && action === 'feedback') { if (host.running.has(sessionId)) fail('sessionBusy', '运行时不能修改任务反馈。'); json(res, 200, host.tasks.feedback(id, sessionId, await body(req))); }
    else return false; return true;
  }
  const run = /^\/api\/agent\/assets\/sessions\/([^/]+)\/runs\/([^/]+)(?:\/(stop))?$/.exec(pathname);
  if (run) { const [, sessionId, runId, action] = run; const tasks = host.tasks.list(sessionId).items; const owner = tasks.find(item => host.tasks.get(item.id, sessionId).delegations.some(row => row.id === runId)); if (!owner) fail('taskNotFound', '子运行不存在。', 404); if (method === 'GET' && !action) json(res, 200, host.tasks.view(owner.id, sessionId, host.running.has(sessionId)).delegations.find(row => row.id === runId)); else if (method === 'POST' && action === 'stop') { await body(req); json(res, 200, host.stop(sessionId)); } else return false; return true; }
  if (pathname === prefix + '/authoring' && method === 'POST') { const input = await body(req); const controller = new AbortController(), cancel = () => { if (!res.writableEnded) controller.abort(); }; res.on('close', cancel); try { json(res, 200, await authoring.generate(input, controller.signal)); } finally { res.off('close', cancel); } return true; }
  const invoke = /^\/api\/agent\/roles\/([^/]+)\/invoke$/.exec(pathname);
  if (invoke && method === 'POST') { const prepared = host.prepareInvoke(invoke[1], await body(req)); await stream((emit, signal) => host.invokeRole(prepared, emit, signal)); return true; }
  return false;
}
