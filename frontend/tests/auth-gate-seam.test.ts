/// <reference path="../server/node-runtime.d.ts" />
/// <reference path="./node-http.d.ts" />
import assert from 'node:assert/strict'
import { createServer, request as rawRequest } from 'node:http'
import { afterEach, describe, it } from 'node:test'
import {
  INTERNAL_SERVICE_HEADER,
  LOCAL_KEY_HEADER,
  NATIVE_FETCH_MODE,
  SERVICE_KEY_HEADER,
  createAuthGate
} from '../server/auth-gate'
import type { GateRequest, GateResponse } from '../server/auth-gate'
import { INTERNAL_SERVICE_ORIGIN, createInternalServiceFetch } from '../../agent/src/internal-service-fetch.mjs'

// SEAM CHECK: production Agent transport -> production gateway over a real loopback listener.
//
// The Agent's own wrapper (createInternalServiceFetch) is used unchanged, so it still refuses any origin except the fixed
// gateway origin http://127.0.0.1:5174 and still adds the key itself. The only test-side seam is the URL remap inside the
// fetch it is given: the request is sent to an ephemeral port while the headers stay exactly the ones Node's native fetch
// produces. That is what proves the real browser-independent behaviour instead of a hand-written header set: a previous
// revision of the gate rejected Sec-Fetch-Mode, which undici sends server-to-server, so every default Agent read failed.

const GATEWAY_ORIGIN = INTERNAL_SERVICE_ORIGIN
const LOCAL_KEY = 'local-preview-key-for-seam-check'
const AGENT_KEY = 'agent-seam-check-internal-key-0123456789abcdef'

interface Captured {
  raw: Record<string, string | string[] | undefined>
  downstream: Record<string, string | string[] | undefined> | null
  path: string
}

interface Harness {
  base: string
  port: number
  captured: Captured[]
  internal: ReturnType<typeof createInternalServiceFetch>
  close: () => Promise<void>
}

let harness: Harness | null = null
afterEach(async () => {
  await harness?.close()
  harness = null
})

async function start(): Promise<Harness> {
  const captured: Captured[] = []
  // The gate needs the listener's own authority to pass its Host check; everything else it does is the production code.
  let port = 0
  let gate: ReturnType<typeof createAuthGate> | null = null
  const server = createServer((req, res) => {
    const entry: Captured = { raw: { ...req.headers }, downstream: null, path: req.url ?? '' }
    captured.push(entry)
    if (!gate) { res.statusCode = 500; res.end('{"code":"harnessNotReady"}'); return }
    void gate(req as GateRequest, res as GateResponse, () => {
      // Reached only when the gate accepted the request: this is "the API" behind the gateway.
      entry.downstream = { ...req.headers }
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ ok: true, path: entry.path }))
    })
  })
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve) })
  const address = server.address() as { port: number }
  port = address.port
  const base = `http://127.0.0.1:${port}`
  gate = createAuthGate({
    localKey: LOCAL_KEY,
    readServiceKey: () => AGENT_KEY,
    verifySession: async () => false,
    hosts: [`127.0.0.1:${port}`, `localhost:${port}`]
  })
  // URL remap only: the Agent still asks for the fixed gateway origin, its own wrapper still adds the key, and native
  // fetch still contributes its own headers.
  const remap: typeof fetch = (input, init) => fetch(String(input).replace(GATEWAY_ORIGIN, base), init)
  return {
    base, port, captured,
    internal: createInternalServiceFetch(AGENT_KEY, remap),
    close: () => new Promise<void>(resolve => { server.close(() => resolve()) })
  }
}

async function send(base: string, path: string, headers: Record<string, string>) {
  const response = await fetch(`${base}${path}`, { method: 'GET', headers: { Accept: 'application/json', ...headers } })
  const body = await response.text()
  return { status: response.status, body }
}

// A raw client for the case undici cannot express: global fetch always sets Sec-Fetch-Mode itself, so a non-"cors" mode
// has to be sent below fetch to prove the gate refuses it.
async function raw(port: number, path: string, headers: Record<string, string>) {
  return await new Promise<{ status: number; body: string }>((resolve, reject) => {
    const call = rawRequest({ host: '127.0.0.1', port, path, method: 'GET', headers }, response => {
      let body = ''
      response.on('data', chunk => { body += chunk.toString('utf8') })
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body }))
    })
    call.on('error', reject)
    call.end()
  })
}

describe('Agent -> gateway seam over a real loopback socket', () => {
  it('accepts the key the Agent actually sends with real native-fetch headers', async () => {
    harness = await start()
    const response = await harness.internal(
      new URL(`${GATEWAY_ORIGIN}/api/business-diagnostics/options?level=options`),
      { method: 'GET', headers: { Accept: 'application/json' } })

    assert.equal(response.status, 200, 'The default Agent read reaches the business path')
    assert.deepEqual(await response.json(), { ok: true, path: '/api/business-diagnostics/options?level=options' })

    assert.equal(harness.captured.length, 1)
    const arrived = harness.captured[0]!.raw
    // What Node's own fetch really sent: no browser origin, no fetch site, and (measured) mode exactly "cors".
    assert.equal(arrived.origin, undefined, 'Native fetch sends no Origin')
    assert.equal(arrived['sec-fetch-site'], undefined, 'Native fetch sends no Sec-Fetch-Site')
    assert.equal(arrived['sec-fetch-dest'], undefined, 'Native fetch sends no Sec-Fetch-Dest')
    assert.ok(arrived['sec-fetch-mode'] === undefined || arrived['sec-fetch-mode'] === NATIVE_FETCH_MODE,
      `Unexpected native fetch mode: ${String(arrived['sec-fetch-mode'])}`)
    assert.equal(arrived['x-yfn-service-key'], AGENT_KEY, 'The key came from the Agent wrapper, not the test')
    assert.equal(arrived['x-yfn-internal-service'], undefined, 'A caller cannot pre-mark itself as internal')

    const downstream = harness.captured[0]!.downstream
    assert.ok(downstream, 'The gate forwarded the request')
    assert.equal(downstream![INTERNAL_SERVICE_HEADER], 'agent', 'The gateway marks the internal caller downstream')
    assert.equal(downstream![LOCAL_KEY_HEADER], LOCAL_KEY, 'The API receives its own transport key')
    assert.equal(downstream![SERVICE_KEY_HEADER], undefined, 'The Agent secret is stripped before the API')
  })

  it('still refuses a wrong secret, even with otherwise perfect native headers', async () => {
    harness = await start()
    const forged = createInternalServiceFetch('f'.repeat(64), (input, init) =>
      fetch(String(input).replace(GATEWAY_ORIGIN, harness!.base), init))
    const response = await forged(new URL(`${GATEWAY_ORIGIN}/api/sales/options`), { method: 'GET' })
    assert.equal(response.status, 401, 'A wrong secret is refused')
    assert.equal((await response.json() as { code: string }).code, 'unauthorized')
    assert.equal(harness.captured[0]!.downstream, null, 'Nothing reached the API')
  })

  it('still refuses every browser-only signal, and never opens the Agent API or the login', async () => {
    harness = await start()
    const variants: Record<string, string>[] = [
      { [SERVICE_KEY_HEADER]: AGENT_KEY, origin: `http://127.0.0.1:${harness.port}` },
      { [SERVICE_KEY_HEADER]: AGENT_KEY, 'sec-fetch-site': 'same-origin' },
      { [SERVICE_KEY_HEADER]: AGENT_KEY, 'sec-fetch-site': 'cross-site' },
      { [SERVICE_KEY_HEADER]: AGENT_KEY, 'sec-fetch-dest': 'empty' },
      { [SERVICE_KEY_HEADER]: AGENT_KEY, 'sec-fetch-user': '?1' },
      { [SERVICE_KEY_HEADER]: AGENT_KEY, 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }
    ]
    for (const headers of variants) {
      const result = await send(harness.base, '/api/business-diagnostics/options', headers)
      // Cross-site fetch metadata is refused by the same-origin rule (403); every other browser signal by the
      // internal-caller rule (401). Either way the call must never be forwarded.
      assert.ok(result.status === 401 || result.status === 403, `Refused for ${JSON.stringify(headers)}`)
      assert.ok(['unauthorized', 'originRejected'].includes((JSON.parse(result.body) as { code: string }).code),
        `Answer for ${JSON.stringify(headers)}: ${result.body}`)
    }
    // A browser's own mode cannot be produced through fetch (undici overwrites it), so it is sent below fetch.
    const navigate = await raw(harness.port, '/api/business-diagnostics/options',
      { [SERVICE_KEY_HEADER]: AGENT_KEY, 'sec-fetch-mode': 'navigate' })
    assert.equal(navigate.status, 401, 'A navigation mode is refused')
    assert.equal((JSON.parse(navigate.body) as { code: string }).code, 'unauthorized')
    for (const path of ['/api/agent/health', '/api/agent/sessions', '/api/auth/session']) {
      const result = await send(harness.base, path, { [SERVICE_KEY_HEADER]: AGENT_KEY })
      assert.equal(result.status, 401, `${path} never accepts the internal bypass`)
    }
    assert.ok(harness.captured.every(entry => entry.downstream === null), 'No refused request reached the API')
  })

  it('accepts the measured native mode explicitly and nothing more', async () => {
    harness = await start()
    const accepted = await send(harness.base, '/api/operations/options',
      { [SERVICE_KEY_HEADER]: AGENT_KEY, 'sec-fetch-mode': NATIVE_FETCH_MODE })
    assert.equal(accepted.status, 200, 'Sec-Fetch-Mode: cors alone is the documented native-fetch case')
    const downstream = harness.captured[0]!.downstream
    assert.equal(downstream![INTERNAL_SERVICE_HEADER], 'agent')
    assert.equal(downstream![SERVICE_KEY_HEADER], undefined)
  })
})
