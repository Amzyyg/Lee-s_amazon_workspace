import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promises as fs } from 'node:fs';
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const access = JSON.parse(await fs.readFile(path.join(project, 'private/mermaid-canvas/cloud-access.json'), 'utf8'));
if (access.url !== 'http://42.194.143.38:47831') throw new Error('PUBLIC_TARGET_MISMATCH');
const checks = [];
async function request(name, route, expected, options = {}) {
  const result = await fetch(access.url + route, { redirect: 'manual', signal: AbortSignal.timeout(10000), ...options });
  checks.push({ name, expected, status: result.status });
  if (result.status !== expected) throw new Error(`CHECK_FAILED:${name}:${result.status}`);
  return result;
}
const jsonOptions = (method, value, headers = {}) => ({ method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(value) });
const flat = entries => entries.flatMap(item => item.type === 'folder' ? flat(item.children) : [item]);
try {
  const health = await request('public-health', '/api/health', 200).then(r => r.json());
  if (health.mode !== 'cloud-readonly') throw new Error('WRONG_SERVER_MODE');
  const root = await request('anonymous-redirect', '/', 302);
  if (root.headers.get('location') !== '/login') throw new Error('WRONG_LOGIN_REDIRECT');
  await request('login-page', '/login', 200);
  await request('anonymous-data-denied', '/api/tree', 401);
  await request('bad-api-key-denied', '/api/tree', 401, { headers: { Authorization: `Bearer ${'x'.repeat(64)}` } });
  const login = await request('viewer-login', '/api/login', 200, jsonOptions('POST', { username: access.viewerUsername, password: access.viewerPassword }));
  const fullCookie = login.headers.get('set-cookie');
  if (!fullCookie?.includes('HttpOnly') || !fullCookie.includes('SameSite=Strict')) throw new Error('COOKIE_POLICY_INVALID');
  const viewer = { Cookie: fullCookie.split(';')[0] };
  const session = await request('viewer-session', '/api/session', 200, { headers: viewer }).then(r => r.json());
  if (session.readOnly !== true || 'token' in session || 'apiKey' in session) throw new Error('VIEWER_AUTHORITY_LEAK');
  const tree = await request('viewer-read', '/api/tree', 200, { headers: viewer }).then(r => r.json());
  const files = flat(tree.entries);
  if (!files.length) throw new Error('NO_CANVASES');
  await request('viewer-create-denied', '/api/folders', 403, jsonOptions('POST', { name: 'must-not-be-created' }, viewer));
  const apiHeaders = { Authorization: `Bearer ${access.apiKey}` };
  await request('api-read', '/api/tree', 200, { headers: apiHeaders });
  const target = files.find(item => item.path === '开始使用.mmd') ?? files[0];
  const route = `/api/canvas?path=${encodeURIComponent(target.path)}`;
  const original = await request('api-canvas-read', route, 200, { headers: apiHeaders }).then(r => r.json());
  await request('viewer-save-denied', '/api/canvas', 403, jsonOptions('PUT', { path: original.path, content: original.content, revision: original.revision }, viewer));
  // Exercise the authorized write path with identical bytes. No discussion content changes.
  const written = await request('api-same-content-write', '/api/canvas', 200, jsonOptions('PUT', { path: original.path, content: original.content, revision: original.revision }, apiHeaders)).then(r => r.json());
  if (written.content !== original.content || written.revision !== original.revision) throw new Error('NOOP_WRITE_CHANGED_CONTENT');
  await request('stale-api-save-denied', '/api/canvas', 409, jsonOptions('PUT', { path: original.path, content: original.content, revision: '0'.repeat(64) }, apiHeaders));
  const after = await request('viewer-after-write', route, 200, { headers: viewer }).then(r => r.json());
  if (after.content !== original.content || after.revision !== original.revision) throw new Error('CONTENT_CHANGED');
  await request('viewer-logout', '/api/logout', 200, jsonOptions('POST', {}, viewer));
  await request('logged-out-session-denied', '/api/tree', 401, { headers: viewer });
  const receipt = { ok: true, publicOrigin: access.url, checkedAt: new Date().toISOString(), canvasCount: files.length, writeCheck: 'same-content PUT; original bytes and revision retained', checks };
  await fs.writeFile(path.join(process.env.PI_SCRATCH_DIR, 'mermaid-cloud-public-check.json'), JSON.stringify(receipt, null, 2));
  console.log(JSON.stringify(receipt));
} catch (error) {
  const receipt = { ok: false, publicOrigin: access.url, checkedAt: new Date().toISOString(), error: error.message, checks };
  await fs.writeFile(path.join(process.env.PI_SCRATCH_DIR, 'mermaid-cloud-public-check.json'), JSON.stringify(receipt, null, 2));
  console.error(JSON.stringify(receipt)); process.exitCode = 1;
}
