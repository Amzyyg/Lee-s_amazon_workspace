import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_ALLOWED_ORIGINS, createAgentServer, normalizeAllowedOrigins } from '../src/server.mjs';

const KEY = 'k'.repeat(64);

function get(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: 'GET', headers: { 'X-Yfn-Agent-Key': KEY, ...headers } }, res => {
      const parts = [];
      res.on('data', part => parts.push(part));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(parts).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function withServer(options, run) {
  const directory = mkdtempSync(join(tmpdir(), 'yfn-agent-origin-'));
  const { server } = createAgentServer({
    directory,
    internalKey: KEY,
    runner: async () => ({ entries: [], error: null, text: 'offline' }),
    ...options
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(server.address().port);
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
}

test('default runtime keeps the two local Vite origins and rejects others', async () => {
  assert.deepEqual([...DEFAULT_ALLOWED_ORIGINS], ['http://127.0.0.1:5174', 'http://localhost:5174']);
  await withServer({}, async port => {
    assert.equal((await get(port, '/api/agent/health', { Origin: 'http://127.0.0.1:5174' })).status, 200);
    assert.equal((await get(port, '/api/agent/health', { Origin: 'http://localhost:5174' })).status, 200);
    assert.equal((await get(port, '/api/agent/health')).status, 200, 'a loopback server-to-server request has no Origin');
    assert.equal((await get(port, '/api/agent/health', { Origin: 'http://evil.example' })).status, 403);
    assert.equal((await get(port, '/api/agent/health', { Origin: 'https://127.0.0.1:5174' })).status, 403);
  });
});

test('explicit runtime allowedOrigins replaces the local list without accepting the request as configuration', async () => {
  await withServer({ allowedOrigins: ['http://42.194.143.38:18080'] }, async port => {
    assert.equal((await get(port, '/api/agent/health', { Origin: 'http://42.194.143.38:18080' })).status, 200);
    assert.equal((await get(port, '/api/agent/health', { Origin: 'http://127.0.0.1:5174' })).status, 403);
    assert.equal((await get(port, '/api/agent/health', { Origin: 'http://evil.example' })).status, 403);
    // A refused request can never extend the startup allowlist for the next one.
    assert.equal((await get(port, '/api/agent/health', { Origin: 'http://42.194.143.38:18080' })).status, 200);
  });
});

test('allowedOrigins validation accepts only explicit http(s) origins', () => {
  assert.deepEqual(normalizeAllowedOrigins(['http://42.194.143.38:18080']), ['http://42.194.143.38:18080']);
  assert.deepEqual(normalizeAllowedOrigins(['https://workbench.example']), ['https://workbench.example']);
  for (const value of [
    [],
    ['*'],
    ['http://*'],
    ['http://42.194.143.38:18080/'],
    ['http://42.194.143.38:18080/login'],
    ['http://42.194.143.38:18080?x=1'],
    ['http://user:pass@42.194.143.38:18080'],
    ['ftp://42.194.143.38:18080'],
    ['42.194.143.38:18080'],
    ['http://42.194.143.38:18080', 'http://42.194.143.38:18080'],
    [null]
  ]) {
    assert.throws(() => normalizeAllowedOrigins(value), /AGENT_ALLOWED_ORIGINS_INVALID/, JSON.stringify(value));
  }
  assert.throws(() => createAgentServer({ directory: tmpdir(), internalKey: KEY, allowedOrigins: ['*'] }), /AGENT_ALLOWED_ORIGINS_INVALID/);
});
