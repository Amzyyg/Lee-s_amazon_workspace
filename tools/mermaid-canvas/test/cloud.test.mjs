import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { startServer } from '../server.mjs';
import { passwordHash, validateCloudConfig } from '../auth.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(), 'mermaid-cloud-test-'));
  const password = 'test-only-viewer-password';
  const key = randomBytes(32).toString('hex');
  const salt = randomBytes(16).toString('hex');
  const config = { mode: 'cloud-readonly', publicOrigin: 'http://42.194.143.38:47831', allowInsecureHttp: true, listenHost: '127.0.0.1', viewer: { username: 'viewer', salt, passwordHash: await passwordHash(password, salt) }, apiKeyHash: createHash('sha256').update(key).digest('hex') };
  const app = await startServer({ port: 0, dataDir: path.join(root, 'data'), cloudConfig: config });
  t.after(async () => { await app.close(); await fs.rm(root, { recursive: true, force: true }); });
  const request = (route, options = {}) => fetch(app.origin + route, { redirect: 'manual', ...options });
  const json = async (route, method, body, headers = {}) => request(route, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const login = async () => {
    const result = await json('/api/login', 'POST', { username: 'viewer', password });
    assert.equal(result.status, 200);
    return { full: result.headers.get('set-cookie'), cookie: result.headers.get('set-cookie').split(';')[0] };
  };
  return { ...app, root, config, key, password, request, json, login };
}

test('cloud login required: unauthenticated viewer and content are denied', async t => {
  const f = await fixture(t);
  const root = await f.request('/');
  assert.equal(root.status, 302); assert.equal(root.headers.get('location'), '/login');
  const loginPage = await f.request('/login');
  assert.equal(loginPage.status, 200); assert.match(await loginPage.text(), /登录后只读查看/);
  for (const route of ['/api/tree', '/api/canvas?path=x.mmd', '/api/session', '/app.js', '/vendor/mermaid/mermaid.esm.min.mjs']) assert.equal((await f.request(route)).status, 401, route);
  assert.equal((await f.request('/api/health')).status, 200);
  assert.equal((await f.json('/api/login', 'POST', { username: 'viewer', password: 'wrong' })).status, 401);
  assert.equal((await f.json('/api/login', 'POST', { username: 'viewer', password: f.password }, { Origin: 'https://foreign.example' })).status, 403);
});

test('viewer session can read but cannot write or obtain API credentials', async t => {
  const f = await fixture(t);
  const { full, cookie } = await f.login();
  assert.match(full, /HttpOnly/); assert.match(full, /SameSite=Strict/); assert.match(full, /Max-Age=28800/);
  const session = await f.request('/api/session', { headers: { Cookie: cookie } }).then(r => r.json());
  assert.equal(session.readOnly, true); assert.equal(session.mode, 'cloud-readonly');
  assert.equal(session.token, undefined); assert.equal(session.apiKey, undefined);
  const tree = await f.request('/api/tree', { headers: { Cookie: cookie } }); assert.equal(tree.status, 200);
  const html = await f.request('/', { headers: { Cookie: cookie } }); assert.equal(html.status, 200);
  assert.ok(!(await html.text()).includes(f.key));
  for (const [route, method, body] of [
    ['/api/folders', 'POST', { name: 'forbidden' }],
    ['/api/canvas', 'POST', { name: 'forbidden', content: 'flowchart TD\nA-->B' }],
    ['/api/canvas', 'PUT', { path: 'x.mmd', content: 'forbidden', revision: 'x' }],
  ]) assert.equal((await f.json(route, method, body, { Cookie: cookie, 'X-Canvas-Token': 'anything' })).status, 403);
  const logout = await f.json('/api/logout', 'POST', {}, { Cookie: cookie }); assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await f.request('/api/tree', { headers: { Cookie: cookie } })).status, 401);
});

test('AI key allows bounded creates and conditional writes, not traversal or stale overwrite', async t => {
  const f = await fixture(t); const headers = { Authorization: `Bearer ${f.key}` };
  assert.equal((await f.json('/api/folders', 'POST', { name: '方法' }, headers)).status, 201);
  const created = await f.json('/api/canvas', 'POST', { parent: '方法', name: '流程', content: 'flowchart TD\n A[开始] --> B[结束]\n' }, headers);
  assert.equal(created.status, 201); const first = await created.json();
  const changed = await f.json('/api/canvas', 'PUT', { path: first.path, content: 'flowchart LR\n X --> Y\n', revision: first.revision }, headers);
  assert.equal(changed.status, 200); const next = await changed.json();
  assert.equal((await f.json('/api/canvas', 'PUT', { path: first.path, content: 'stale', revision: first.revision }, headers)).status, 409);
  assert.equal((await f.json('/api/canvas', 'PUT', { path: first.path, content: 'missing revision' }, headers)).status, 400);
  assert.equal((await f.json('/api/canvas', 'POST', { parent: '..', name: 'escape', content: 'x' }, headers)).status, 400);
  assert.equal((await f.request('/api/tree', { headers: { Authorization: `Bearer ${'a'.repeat(64)}` } })).status, 401);
  const { cookie } = await f.login();
  const read = await f.request(`/api/canvas?path=${encodeURIComponent(first.path)}`, { headers: { Cookie: cookie } }).then(r => r.json());
  assert.equal(read.content, next.content); assert.equal(read.revision, next.revision);
  assert.equal((await f.request('/api/tree', { headers: { Cookie: cookie, Authorization: 'Bearer invalid' } })).status, 401);
  assert.equal((await f.json('/api/canvas', 'POST', { name: 'csrf', content: 'x' }, { ...headers, Origin: 'https://foreign.example' })).status, 403);
  assert.equal((await f.request('/api/canvas', { method: 'DELETE', headers })).status, 405);
});

test('login throttles repeated failures and config must explicitly accept insecure HTTP', async t => {
  const f = await fixture(t);
  for (let i = 0; i < 5; i++) assert.equal((await f.json('/api/login', 'POST', { username: 'viewer', password: 'wrong' })).status, 401);
  assert.equal((await f.json('/api/login', 'POST', { username: 'viewer', password: f.password })).status, 429);
  assert.throws(() => validateCloudConfig({ ...f.config, allowInsecureHttp: false }), /HTTP/);
  assert.throws(() => validateCloudConfig({ ...f.config, apiKeyHash: '' }), /credential/);
  assert.throws(() => validateCloudConfig({ ...f.config, listenHost: 'another-host' }), /listenHost/);
});
