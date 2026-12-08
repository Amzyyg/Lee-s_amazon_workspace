import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { startServer } from '../server.mjs';
import { request } from 'node:http';

async function fixture(t) {
  const temporary = await fs.mkdtemp(path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(), 'mermaid-canvas-test-'));
  const dataDir = path.join(temporary, 'data');
  const app = await startServer({ port: 0, dataDir });
  t.after(async () => { await app.close(); await fs.rm(temporary, { recursive: true, force: true }); });
  const session = await fetch(`${app.origin}/api/session`).then(r => r.json());
  const call = async (route, method = 'GET', body, headers = {}) => {
    const response = await fetch(`${app.origin}${route}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json', 'X-Canvas-Token': session.token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, headers: response.headers, data: response.status === 304 ? null : await response.json() };
  };
  return { ...app, temporary, dataDir, call, token: session.token };
}

const chart = 'flowchart TD\n A["中文开始"] --> B["下一步"]\n';

test('isolated loopback app, empty library and local renderer assets', async t => {
  const f = await fixture(t);
  assert.equal(f.server.address().address, '127.0.0.1');
  assert.equal((await f.call('/api/health')).data.app, 'local-mermaid-canvas');
  assert.deepEqual((await f.call('/api/tree')).data.entries, []);
  for (const resource of ['/', '/app.js', '/styles.css', '/vendor/mermaid/mermaid.esm.min.mjs']) {
    const response = await fetch(f.origin + resource);
    assert.equal(response.status, 200, resource);
    assert.match(response.headers.get('content-security-policy'), /connect-src 'self'/);
    assert.ok((await response.text()).length > 50);
  }
  assert.equal((await f.call('/api/agent/settings')).status, 404);
  assert.equal((await f.call('/server.mjs')).status, 404);
  assert.equal((await f.call('/package.json')).status, 404);
});

test('create folders, Unicode canvas, nested listing, explicit save and persistence', async t => {
  const f = await fixture(t);
  assert.equal((await f.call('/api/folders', 'POST', { name: '方法', parent: '' })).status, 201);
  assert.equal((await f.call('/api/folders', 'POST', { name: '第二层', parent: '方法' })).status, 201);
  const made = await f.call('/api/canvas', 'POST', { name: '销量与利润', parent: '方法/第二层', content: chart });
  assert.equal(made.status, 201);
  assert.equal(made.data.path, '方法/第二层/销量与利润.mmd');
  const route = `/api/canvas?path=${encodeURIComponent(made.data.path)}`;
  const read = await f.call(route);
  assert.equal(read.data.content, chart);
  assert.equal(read.data.revision, made.data.revision);
  assert.equal((await f.call(route, 'GET', undefined, { 'If-None-Match': `"${read.data.revision}"` })).status, 304);
  const edited = `${chart} B --> C["已保存"]\n`;
  const saved = await f.call('/api/canvas', 'PUT', { path: made.data.path, revision: read.data.revision, content: edited });
  assert.equal(saved.status, 200);
  assert.equal(await fs.readFile(path.join(f.dataDir, made.data.path), 'utf8'), edited);
  assert.notEqual(saved.data.revision, read.data.revision);
  const tree = (await f.call('/api/tree')).data.entries;
  assert.equal(tree[0].children[0].children[0].path, made.data.path);
  assert.equal((await f.call('/api/canvas', 'POST', { name: '销量与利润', parent: '方法/第二层', content: 'overwrite' })).status, 409);
  assert.equal(await fs.readFile(path.join(f.dataDir, made.data.path), 'utf8'), edited);
  assert.equal((await fs.readdir(path.join(f.dataDir, '方法/第二层'))).length, 1);
});

test('stale and concurrent saves cannot overwrite a newer revision', async t => {
  const f = await fixture(t);
  const { data: made } = await f.call('/api/canvas', 'POST', { name: 'test', content: chart });
  await fs.writeFile(path.join(f.dataDir, made.path), 'flowchart LR\n X --> Y\n', 'utf8');
  const stale = await f.call('/api/canvas', 'PUT', { path: made.path, content: 'stale', revision: made.revision });
  assert.equal(stale.status, 409);
  assert.match(await fs.readFile(path.join(f.dataDir, made.path), 'utf8'), /X --> Y/);
  const latest = (await f.call('/api/canvas?path=test.mmd')).data;
  const saves = await Promise.all(['one', 'two'].map(content => f.call('/api/canvas', 'PUT', { path: made.path, content, revision: latest.revision })));
  assert.deepEqual(saves.map(x => x.status).sort(), [200, 409]);
  const winner = saves.find(x => x.status === 200).data;
  assert.equal(await fs.readFile(path.join(f.dataDir, made.path), 'utf8'), winner.content);
  assert.equal((await f.call('/api/canvas', 'PUT', { path: made.path, content: 'no version' })).status, 400);
});

test('reject traversal, invalid names, wrong extensions and missing parents', async t => {
  const f = await fixture(t);
  for (const name of ['../escape', '..', '.hidden', 'CON', 'aux.txt', 'bad:name', 'bad\\name', 'trailing.', '/root', '']) {
    assert.equal((await f.call('/api/folders', 'POST', { name })).status, 400, name);
  }
  for (const relative of ['../private.mmd', 'C:/private.mmd', '/private.mmd', 'a\\b.mmd', 'test.txt', '../data/test.mmd']) {
    assert.equal((await f.call(`/api/canvas?path=${encodeURIComponent(relative)}`)).status, 400, relative);
  }
  assert.equal((await f.call('/api/canvas', 'POST', { parent: 'missing', name: 'a', content: chart })).status, 404);
  assert.equal((await f.call('/api/canvas', 'POST', { parent: '..', name: 'a', content: chart })).status, 400);
  assert.equal((await f.call('/api/canvas?path=missing.mmd')).status, 404);
});

test('require same-origin host, write token and JSON; no destructive endpoint', async t => {
  const f = await fixture(t);
  const body = { name: 'a', content: chart };
  assert.equal((await f.call('/api/canvas', 'POST', body, { 'X-Canvas-Token': '' })).status, 403);
  assert.equal((await f.call('/api/canvas', 'POST', body, { Origin: 'https://foreign.example' })).status, 403);
  assert.equal((await f.call('/api/tree', 'GET', undefined, { Origin: 'https://foreign.example' })).status, 403);
  const hostStatus = await new Promise((resolve, reject) => {
    const req = request(`${f.origin}/api/tree`, { headers: { Host: 'evil.example' } }, res => { res.resume(); resolve(res.statusCode); });
    req.once('error', reject); req.end();
  });
  assert.equal(hostStatus, 403);
  assert.equal((await f.call('/api/tree', 'GET', undefined, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await f.call('/api/canvas', 'POST', body, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await f.call('/api/canvas', 'DELETE')).status, 405);
  assert.deepEqual(await fs.readdir(f.dataDir), []);
});

test('bounded file size and symlink isolation', async t => {
  const f = await fixture(t);
  assert.equal((await f.call('/api/canvas', 'POST', { name: 'large', content: '中'.repeat(90000) })).status, 413);
  const outside = path.join(f.temporary, 'outside');
  await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, 'secret.mmd'), 'private');
  await fs.symlink(outside, path.join(f.dataDir, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await f.call('/api/canvas?path=link/secret.mmd')).status, 403);
  assert.equal((await f.call('/api/canvas', 'POST', { parent: 'link', name: 'write', content: chart })).status, 403);
  assert.deepEqual((await f.call('/api/tree')).data.entries, []);
  assert.deepEqual(await fs.readdir(outside), ['secret.mmd']);
});
