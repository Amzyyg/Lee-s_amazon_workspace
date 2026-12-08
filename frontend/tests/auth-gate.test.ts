/// <reference path="../server/node-runtime.d.ts" />
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import {
  API_ORIGIN,
  LOCAL_KEY_HEADER,
  NATIVE_FETCH_MODE,
  SERVICE_KEY_HEADER,
  SESSION_COOKIE,
  createAuthGate,
  createBackendSessionVerifier,
  hasSessionToken,
  readAgentServiceKey
} from '../server/auth-gate'
import type { GateRequest, GateResponse } from '../server/auth-gate'

// Offline checks for the local browser gate. Nothing listens, nothing is proxied and no private file is read: the session
// verifier and the Agent secret reader are injected, so every assertion is about the decision the gate makes (which is
// what decides whether a transport key is ever added and whether a request reaches the API or the Agent).

const LOCAL_KEY = 'local-preview-key-for-tests'
const AGENT_KEY = 'agent-internal-key-for-tests-0123456789abcdef'
const TOKEN = 'a'.repeat(64)
const COOKIE = `${SESSION_COOKIE}=${TOKEN}`

interface FakeResponse extends GateResponse {
  headers: Record<string, string>
  body: string
}

function request(url: string, headers: Record<string, string> = {}, remoteAddress = '127.0.0.1'): GateRequest {
  return { url, headers: { host: '127.0.0.1:5174', ...headers }, socket: { remoteAddress } }
}

function response(): FakeResponse {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name: string, value: string) { this.headers[name.toLowerCase()] = value },
    end(chunk?: string) { if (typeof chunk === 'string') this.body += chunk }
  }
}

function gate(verifySession: (cookie: string) => Promise<boolean>, serviceKey: string | null = AGENT_KEY) {
  return createAuthGate({ localKey: LOCAL_KEY, readServiceKey: () => serviceKey, verifySession })
}

async function passes(handler: ReturnType<typeof createAuthGate>, req: GateRequest, res: FakeResponse) {
  let nexted = false
  await handler(req, res, () => { nexted = true })
  return nexted
}

const rejectVerifier = async () => false
const acceptVerifier = async () => true

let restoreDirectory: string | null = null
afterEach(() => {
  if (restoreDirectory) rmSync(restoreDirectory, { recursive: true, force: true })
  restoreDirectory = null
})

describe('local API gate: browser without a session', () => {
  it('refuses a workbench read before anything is forwarded or keyed', async () => {
    const req = request('/api/overview/query?site=DE')
    const res = response()
    assert.equal(await passes(gate(rejectVerifier), req, res), false)
    assert.equal(res.statusCode, 401)
    assert.deepEqual(JSON.parse(res.body), { code: 'loginRequired', message: '请先登录' })
    assert.equal(req.headers[LOCAL_KEY_HEADER], undefined, 'No transport key is added to a refused request')
    assert.equal(res.headers['cache-control'], 'no-store')
  })

  it('refuses the Agent API and the health probe without a session as well', async () => {
    for (const url of ['/api/agent/health', '/api/agent/sessions', '/api/health']) {
      const res = response()
      assert.equal(await passes(gate(rejectVerifier), request(url), res), false, `${url} needs a session`)
      assert.equal(res.statusCode, 401)
    }
  })

  it('refuses a spoofed service-key header with no cookie and no real key', async () => {
    const req = request('/api/business-diagnostics/options', { [SERVICE_KEY_HEADER]: 'guessed-key-value-that-is-not-the-secret' })
    const res = response()
    assert.equal(await passes(gate(rejectVerifier), req, res), false)
    assert.equal(res.statusCode, 401)
    assert.equal(req.headers[LOCAL_KEY_HEADER], undefined)
  })

  it('refuses a service key that only looks complete, and stays closed when no Agent secret exists', async () => {
    const spoof = request('/api/business-diagnostics/options', { [SERVICE_KEY_HEADER]: 'x'.repeat(64) })
    assert.equal(await passes(gate(rejectVerifier), spoof, response()), false)
    const unprepared = request('/api/business-diagnostics/options', { [SERVICE_KEY_HEADER]: AGENT_KEY })
    assert.equal(await passes(gate(rejectVerifier, null), unprepared, response()), false,
      'An unprepared Agent secret refuses every internal call')
  })

  it('refuses a stale or invented session cookie', async () => {
    const res = response()
    const req = request('/api/sales/options', { cookie: `${SESSION_COOKIE}=${'b'.repeat(64)}` })
    assert.equal(await passes(gate(rejectVerifier), req, res), false, 'The API decides, not the cookie format')
    assert.equal(res.statusCode, 401)
  })

  it('refuses a malformed cookie without asking the API at all', async () => {
    let asked = 0
    const handler = gate(async () => { asked++; return true })
    for (const cookie of [`${SESSION_COOKIE}=short`, `${SESSION_COOKIE}=`, `${SESSION_COOKIE}_probe=${TOKEN}`, 'other=1']) {
      const res = response()
      assert.equal(await passes(handler, request('/api/modules', { cookie }), res), false, `Refused cookie: ${cookie}`)
      assert.equal(res.statusCode, 401)
    }
    assert.equal(asked, 0, 'A request without a session token never reaches the API')
  })

  it('fails closed when the verifier throws or times out', async () => {
    const res = response()
    const handler = gate(async () => { throw new Error('verify unavailable') })
    assert.equal(await passes(handler, request('/api/modules', { cookie: COOKIE }), res), false)
    assert.equal(res.statusCode, 401)
  })
})

describe('local API gate: browser with a valid session', () => {
  it('forwards the workbench request with the local transport key and the session cookie', async () => {
    const req = request('/api/overview/query', { cookie: COOKIE })
    const res = response()
    assert.equal(await passes(gate(acceptVerifier), req, res), true)
    assert.equal(req.headers[LOCAL_KEY_HEADER], LOCAL_KEY)
    assert.equal(req.headers.cookie, COOKIE)
    assert.equal(res.statusCode, 200)
  })

  it('forwards the Agent UI request and lets the Agent proxy add its own key', async () => {
    const req = request('/api/agent/sessions?limit=5', { cookie: COOKIE })
    assert.equal(await passes(gate(acceptVerifier), req, response()), true)
    assert.equal(req.headers[LOCAL_KEY_HEADER], LOCAL_KEY)
  })

  it('verifies with the cookie the browser sent and strips every incoming transport header', async () => {
    let verifiedWith = ''
    const handler = gate(async (cookie) => { verifiedWith = cookie; return true })
    const req = request('/api/overview/query', {
      cookie: `other=1; ${COOKIE}; tail=2`,
      [LOCAL_KEY_HEADER]: 'browser-injected-local-key',
      'x-yfn-agent-key': 'browser-injected-agent-key',
      'x-yfn-internal-service': 'agent',
      'x-forwarded-proto': 'https',
      'x-forwarded-for': '10.1.2.3'
    })
    assert.equal(await passes(handler, req, response()), true)
    assert.equal(verifiedWith, `other=1; ${COOKIE}; tail=2`)
    assert.equal(req.headers[LOCAL_KEY_HEADER], LOCAL_KEY, 'The gateway replaces the key with its own')
    assert.equal(req.headers['x-yfn-agent-key'], undefined)
    assert.equal(req.headers['x-yfn-internal-service'], undefined, 'A browser cannot claim to be an internal service')
    assert.equal(req.headers['x-forwarded-proto'], undefined)
    assert.equal(req.headers['x-forwarded-for'], undefined)
  })
})

describe('local API gate: login endpoints and origin guard', () => {
  it('lets the login endpoints through without a session, with the local key and no internal marker', async () => {
    for (const url of ['/api/auth/session', '/api/auth/login', '/api/auth/logout', '/api/auth/verify']) {
      const req = request(url, { 'sec-fetch-site': 'same-origin' })
      const res = response()
      assert.equal(await passes(gate(rejectVerifier), req, res), true, `${url} is part of the login itself`)
      assert.equal(req.headers[LOCAL_KEY_HEADER], LOCAL_KEY)
      assert.equal(req.headers['x-yfn-internal-service'], undefined)
      assert.equal(res.statusCode, 200)
    }
  })

  it('does not treat an unknown /api/auth path as public', async () => {
    const res = response()
    assert.equal(await passes(gate(rejectVerifier), request('/api/auth/other'), res), false)
    assert.equal(res.statusCode, 401)
  })

  it('refuses a foreign Host, a cross-site fetch and a mismatched Origin', async () => {
    const variants: Record<string, string>[] = [
      { host: 'evil.example' },
      { 'sec-fetch-site': 'cross-site' },
      { origin: 'http://evil.example' },
      { origin: 'http://127.0.0.1:5175' }
    ]
    for (const headers of variants) {
      const res = response()
      assert.equal(await passes(gate(acceptVerifier), request('/api/auth/session', headers), res), false)
      assert.equal(res.statusCode, 403, `Refused for ${JSON.stringify(headers)}`)
      assert.equal(JSON.parse(res.body).code, 'originRejected', `Refused for ${JSON.stringify(headers)}`)
    }
  })

  it('accepts the exact same origin', async () => {
    const res = response()
    const req = request('/api/auth/login', { origin: 'http://127.0.0.1:5174', 'sec-fetch-site': 'same-origin' })
    assert.equal(await passes(gate(rejectVerifier), req, res), true)
    assert.equal(res.statusCode, 200)
  })
})

describe('local API gate: internal Agent service calls', () => {
  function internalRequest(url: string, headers: Record<string, string> = {}): GateRequest {
    return request(url, { [SERVICE_KEY_HEADER]: AGENT_KEY, ...headers })
  }

  it('accepts a loopback call with the exact Agent secret on a business path', async () => {
    const req = internalRequest('/api/business-diagnostics/options')
    const res = response()
    assert.equal(await passes(gate(rejectVerifier), req, res), true)
    assert.equal(req.headers['x-yfn-internal-service'], 'agent')
    assert.equal(req.headers[LOCAL_KEY_HEADER], LOCAL_KEY, 'The API gets its own transport key, not the Agent key')
    assert.equal(req.headers[SERVICE_KEY_HEADER], undefined, 'The Agent secret is never forwarded downstream')
    assert.equal(res.statusCode, 200)
  })

  it('keeps the workspace read paths available to the Agent', async () => {
    for (const url of ['/api/sales/options', '/api/operations/options', '/api/operations/competitor-monitoring/products']) {
      const req = internalRequest(url)
      assert.equal(await passes(gate(rejectVerifier), req, response()), true, `${url} stays readable for the Agent`)
      assert.equal(req.headers['x-yfn-internal-service'], 'agent')
    }
  })

  it('never lets the internal bypass reach the Agent API or the login endpoints', async () => {
    for (const url of ['/api/agent/health', '/api/agent/sessions', '/api/auth/session', '/api/auth/login']) {
      const req = internalRequest(url)
      const res = response()
      assert.equal(await passes(gate(rejectVerifier), req, res), false, `${url} refuses the internal bypass`)
      assert.equal(res.statusCode, 401)
    }
  })

  it('refuses the service key from a browser context or a non-loopback peer', async () => {
    const variants: Record<string, string>[] = [
      { origin: 'http://127.0.0.1:5174' },
      { 'sec-fetch-site': 'same-origin' },
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-mode': 'navigate' },
      { 'sec-fetch-dest': 'empty' },
      { 'sec-fetch-user': '?1' },
      { 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }
    ]
    for (const headers of variants) {
      const req = internalRequest('/api/business-diagnostics/options', headers)
      const res = response()
      assert.equal(await passes(gate(rejectVerifier), req, res), false, `Refused for ${JSON.stringify(headers)}`)
      // Cross-site fetch metadata is refused earlier by the same-origin rule (403); every other browser signal is refused
      // by the internal-caller rule (401). Both must never reach the API.
      assert.ok(res.statusCode === 401 || res.statusCode === 403, `Refused for ${JSON.stringify(headers)}`)
      assert.equal(req.headers['x-yfn-internal-service'], undefined)
    }
    const remote = request('/api/business-diagnostics/options', { [SERVICE_KEY_HEADER]: AGENT_KEY }, '10.0.0.5')
    assert.equal(await passes(gate(rejectVerifier), remote, response()), false, 'A non-loopback peer cannot use the service key')
  })

  it('tolerates exactly the fetch-metadata value Node\'s own fetch adds', async () => {
    // Native fetch (undici) sends Sec-Fetch-Mode: cors server-to-server; rejecting it broke every default Agent read.
    const req = internalRequest('/api/business-diagnostics/options', { 'sec-fetch-mode': NATIVE_FETCH_MODE })
    const res = response()
    assert.equal(await passes(gate(rejectVerifier), req, res), true, 'Sec-Fetch-Mode: cors alone is not a browser indicator')
    assert.equal(req.headers['x-yfn-internal-service'], 'agent')
    assert.equal(req.headers[LOCAL_KEY_HEADER], LOCAL_KEY)
    assert.equal(req.headers[SERVICE_KEY_HEADER], undefined)
    assert.equal(res.statusCode, 200)

    const withoutMode = internalRequest('/api/business-diagnostics/options')
    assert.equal(await passes(gate(rejectVerifier), withoutMode, response()), true, 'An absent mode header is still accepted')
  })

  it('still requires the local key to be replaced by the gateway on internal calls', async () => {
    const req = internalRequest('/api/business-diagnostics/options', { [LOCAL_KEY_HEADER]: 'browser-injected' })
    assert.equal(await passes(gate(rejectVerifier), req, response()), true)
    assert.equal(req.headers[LOCAL_KEY_HEADER], LOCAL_KEY)
  })
})

describe('local API gate helpers', () => {
  it('reads only a complete, single session cookie', () => {
    assert.equal(hasSessionToken(COOKIE), true)
    assert.equal(hasSessionToken(`other=1; ${COOKIE}`), true)
    assert.equal(hasSessionToken('other=1'), false)
    assert.equal(hasSessionToken(`${COOKIE}; ${COOKIE}`), false)
    assert.equal(hasSessionToken(`${SESSION_COOKIE}=${'a'.repeat(63)}`), false)
    assert.equal(hasSessionToken(`${SESSION_COOKIE}=${'z'.repeat(64)}`), false)
    assert.equal(hasSessionToken(`${COOKIE}; extra=${'a'.repeat(9000)}`), false)
  })

  it('asks the API for verification with the local key and the cookie only', async () => {
    const calls: { url: string; headers: Record<string, string>; method: string }[] = []
    const request = (async (input: URL, init: RequestInit) => {
      calls.push({ url: String(input), headers: init.headers as Record<string, string>, method: String(init.method) })
      return new Response(null, { status: 204 })
    }) as unknown as typeof fetch
    const verify = createBackendSessionVerifier(LOCAL_KEY, request)
    assert.equal(await verify(COOKIE), true)
    assert.equal(calls[0]?.url, `${API_ORIGIN}/api/auth/verify`)
    assert.equal(calls[0]?.method, 'GET')
    assert.equal(calls[0]?.headers[LOCAL_KEY_HEADER], LOCAL_KEY)
    assert.equal(calls[0]?.headers.cookie, COOKIE)
    assert.equal(calls[0]?.headers.origin, undefined, 'The browser Origin is not forwarded to the API')

    const unauthorized = (async () => new Response(null, { status: 401 })) as unknown as typeof fetch
    assert.equal(await createBackendSessionVerifier(LOCAL_KEY, unauthorized)(COOKIE), false)
  })

  it('reads the Agent secret only from a complete runtime file', () => {
    restoreDirectory = mkdtempSync(join(tmpdir(), 'yfn-gate-'))
    const directory = restoreDirectory
    const runtimePath = join(directory, 'runtime.json')
    writeFileSync(runtimePath, JSON.stringify({ port: 5091, internalKey: AGENT_KEY }))
    assert.equal(readAgentServiceKey(runtimePath), AGENT_KEY)
    writeFileSync(runtimePath, JSON.stringify({ port: 5091, internalKey: 'too-short' }))
    assert.equal(readAgentServiceKey(runtimePath), null)
    writeFileSync(runtimePath, JSON.stringify({ port: 5091 }))
    assert.equal(readAgentServiceKey(runtimePath), null)
    writeFileSync(runtimePath, '{not json')
    assert.equal(readAgentServiceKey(runtimePath), null)
    assert.equal(readAgentServiceKey(join(directory, 'absent.json')), null)
  })
})
