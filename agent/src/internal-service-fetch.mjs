import { AgentError } from './errors.mjs';

// The Agent's own internal transport for reads that go through the local gateway (Vite, 127.0.0.1:5174). A browser cannot
// use this: the key is only read from private/agent/runtime.json on the Node side, the gateway requires a loopback peer
// with no browser Origin/fetch metadata, and it never lets the key reach the API or any other origin.
//
// Only the exact gateway origin may receive the key. Model provider calls, probe calls and the model catalog use their
// own fetch and are never wrapped with this one, so a provider URL can never be stamped with the internal secret.
export const INTERNAL_SERVICE_ORIGIN = 'http://127.0.0.1:5174';
export const INTERNAL_SERVICE_HEADER = 'X-Yfn-Service-Key';
const ALLOWED_METHODS = new Set(['GET', 'POST']);
const MAXIMUM_URL_LENGTH = 2048;

function denied() {
  return new AgentError(400, 'internalServiceDenied', '内部服务调用被拒绝。');
}

export function createInternalServiceFetch(internalKey, request = fetch) {
  if (typeof internalKey !== 'string' || internalKey.length < 32) throw new Error('AGENT_INTERNAL_KEY_REQUIRED');
  return async function internalServiceFetch(input, init = {}) {
    let url;
    try { url = input instanceof URL ? input : new URL(String(input)); } catch { throw denied(); }
    if (url.origin !== INTERNAL_SERVICE_ORIGIN || url.href.length > MAXIMUM_URL_LENGTH) throw denied();
    const method = String(init.method || 'GET').toUpperCase();
    if (!ALLOWED_METHODS.has(method)) throw denied();
    const headers = new Headers(init.headers || {});
    // The key is the only credential this caller may present; a browser cookie is never attached to an internal read.
    headers.delete('cookie');
    headers.set(INTERNAL_SERVICE_HEADER, internalKey);
    return request(url, { ...init, method, headers });
  };
}
