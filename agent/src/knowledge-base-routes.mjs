// HTTP routes for the bounded Knowledge Base module. Authentication, Origin checks,
// body parsing and JSON error shaping stay with the existing Agent server: this
// module only maps its exact prefix, returns true when handled and otherwise false.

const PREFIX = '/api/agent/knowledge-base';
const DOCUMENT_BODY_LIMIT = 3 * 1024 * 1024;

function decodeId(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

export async function knowledgeBaseRoutes({ pathname, method, req, res, body, json, knowledgeBase }) {
  if (!knowledgeBase || typeof pathname !== 'string' || !pathname.startsWith(PREFIX)) return false;
  if (pathname === PREFIX) {
    if (method !== 'GET') return false;
    json(res, 200, knowledgeBase.overview());
    return true;
  }
  if (pathname === `${PREFIX}/libraries`) {
    if (method !== 'POST') return false;
    json(res, 201, knowledgeBase.saveLibrary(await body(req)));
    return true;
  }
  const libraryRoute = /^\/api\/agent\/knowledge-base\/libraries\/([^/]+)$/.exec(pathname);
  if (libraryRoute) {
    const id = decodeId(libraryRoute[1]);
    if (method === 'PUT') json(res, 200, knowledgeBase.saveLibrary(await body(req), id));
    else if (method === 'DELETE') json(res, 200, knowledgeBase.deleteLibrary(id, await body(req)));
    else return false;
    return true;
  }
  if (pathname === `${PREFIX}/documents`) {
    if (method !== 'POST') return false;
    json(res, 201, knowledgeBase.saveDocument(await body(req, DOCUMENT_BODY_LIMIT)));
    return true;
  }
  const documentRoute = /^\/api\/agent\/knowledge-base\/documents\/([^/]+)$/.exec(pathname);
  if (documentRoute) {
    const id = decodeId(documentRoute[1]);
    if (method === 'GET') json(res, 200, knowledgeBase.document(id));
    else if (method === 'PUT') json(res, 200, knowledgeBase.saveDocument(await body(req, DOCUMENT_BODY_LIMIT), id));
    else if (method === 'DELETE') json(res, 200, knowledgeBase.deleteDocument(id, await body(req)));
    else return false;
    return true;
  }
  if (pathname === `${PREFIX}/embedding`) {
    if (method !== 'PUT') return false;
    json(res, 200, knowledgeBase.saveEmbedding(await body(req)));
    return true;
  }
  if (pathname === `${PREFIX}/reindex`) {
    if (method !== 'POST') return false;
    json(res, 202, knowledgeBase.startReindex(await body(req)));
    return true;
  }
  if (pathname === `${PREFIX}/reindex/cancel`) {
    if (method !== 'POST') return false;
    await body(req);
    json(res, 200, knowledgeBase.cancelReindex());
    return true;
  }
  if (pathname === `${PREFIX}/search`) {
    if (method !== 'POST') return false;
    // A closed browser response aborts the single in-flight query embedding.
    const controller = new AbortController();
    const cancel = () => { if (!res.writableEnded) controller.abort(); };
    const listen = typeof res.on === 'function';
    if (listen) res.on('close', cancel);
    try {
      json(res, 200, await knowledgeBase.search(await body(req), { signal: controller.signal }));
    } finally {
      if (listen && typeof res.off === 'function') res.off('close', cancel);
    }
    return true;
  }
  return false;
}
