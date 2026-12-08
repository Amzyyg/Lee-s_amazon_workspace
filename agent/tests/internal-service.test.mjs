import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgentServer } from '../src/server.mjs';
import { INTERNAL_SERVICE_HEADER, INTERNAL_SERVICE_ORIGIN, createInternalServiceFetch } from '../src/internal-service-fetch.mjs';
import { BusinessClient } from '../src/business.mjs';
import { ResearchClient } from '../src/research.mjs';
import { WorkbenchClient } from '../src/workbench-client.mjs';

const KEY = 'k'.repeat(64);

function recorder() {
  const calls = [];
  const request = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return Response.json({ ok: true });
  };
  return { calls, request };
}

test('internal service fetch stamps the key only for the local gateway origin', async () => {
  const { calls, request } = recorder();
  const internal = createInternalServiceFetch(KEY, request);
  await internal(new URL('http://127.0.0.1:5174/api/business-diagnostics/options'), { method: 'GET', headers: { Accept: 'application/json' } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.headers.get(INTERNAL_SERVICE_HEADER), KEY);
  assert.equal(calls[0].init.headers.get('accept'), 'application/json');
  assert.equal(calls[0].init.method, 'GET');

  for (const target of [
    'http://127.0.0.1:5091/api/agent/health',
    'http://localhost:5174/api/sales/options',
    'https://127.0.0.1:5174/api/sales/options',
    'https://api.openai.com/v1/chat/completions'
  ]) {
    await assert.rejects(() => internal(new URL(target), { method: 'GET' }), /内部服务调用被拒绝/,
      `The key must never be sent to ${target}`);
  }
  assert.equal(calls.length, 1, 'A refused origin never reaches the underlying fetch');

  await assert.rejects(() => internal(new URL(`${INTERNAL_SERVICE_ORIGIN}/api/sales/options`), { method: 'DELETE' }),
    /内部服务调用被拒绝/, 'Only GET and POST internal reads are supported');
  assert.throws(() => createInternalServiceFetch('too-short'), /AGENT_INTERNAL_KEY_REQUIRED/);
});

test('internal service fetch drops a browser cookie and keeps the caller signal', async () => {
  const { calls, request } = recorder();
  const internal = createInternalServiceFetch(KEY, request);
  const controller = new AbortController();
  await internal(new URL(`${INTERNAL_SERVICE_ORIGIN}/api/sales/options`), {
    method: 'GET',
    headers: { Cookie: 'yfn_admin_session=leaked-browser-cookie', Accept: 'application/json' },
    signal: controller.signal
  });
  assert.equal(calls[0].init.headers.get('cookie'), null, 'A browser cookie is never attached to an internal read');
  assert.equal(calls[0].init.headers.get(INTERNAL_SERVICE_HEADER), KEY);
  assert.equal(calls[0].init.signal, controller.signal);
});

test('default business, research and workbench clients use the keyed transport', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'yfn-agent-transport-'));
  try {
    const { sessions } = createAgentServer({ directory, internalKey: KEY, runner: async () => ({ entries: [], error: null, text: 'offline' }) });
    for (const client of [sessions.businessClient, sessions.researchClient, sessions.workbenchClient]) {
      assert.ok(client instanceof BusinessClient || client instanceof ResearchClient || client instanceof WorkbenchClient);
      await assert.rejects(() => client.request(new URL('http://127.0.0.1:5091/api/agent/health'), { method: 'GET' }),
        /内部服务调用被拒绝/, 'The default clients refuse an origin that is not the local gateway');
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('an injected client is used exactly as given and null still means not connected', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'yfn-agent-transport-'));
  try {
    const injected = async () => Response.json({});
    const business = new BusinessClient(injected);
    const research = new ResearchClient(injected);
    const workbench = new WorkbenchClient(injected);
    const { sessions } = createAgentServer({
      directory, internalKey: KEY, businessClient: business, researchClient: research, workbenchClient: workbench,
      runner: async () => ({ entries: [], error: null, text: 'offline' })
    });
    assert.equal(sessions.businessClient.request, injected);
    assert.equal(sessions.researchClient.request, injected);
    assert.equal(sessions.workbenchClient.request, injected);

    const disabled = createAgentServer({ directory, internalKey: KEY, businessClient: null, researchClient: null, workbenchClient: null });
    assert.equal(disabled.sessions.businessClient, null);
    assert.equal(disabled.sessions.researchClient, null);
    assert.equal(disabled.sessions.workbenchClient, null);
    assert.throws(() => disabled.sessions.requireBusiness(), /经营查询连接未配置/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
