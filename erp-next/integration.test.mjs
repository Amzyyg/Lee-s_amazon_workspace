// Focused integration check for the shared erp-next shell.
//
// Offline only: no server is started, no network request is made, private configuration is never read. The proxy is
// exercised through an injected fetch and fake request/response streams; the router through an injected
// location/history; the page registry through the real group factories with a minimal DOM stub.
//
// Run with: node integration.test.mjs

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Readable, Writable } from 'node:stream'

import { navGroups, groupRoutes, shellRoutes, routeTitles, createResolver, NOT_FOUND } from './routes.js'
import { createRouter, anchorHistory } from './router.js'
import {
  ADVERTISEMENT_ALLOWLIST, AGENT_ORIGIN, AUTH_HEADERS, BACKEND_ORIGIN, LIMITS,
  bodyLimitFor, buildPolicy, forward, readBody, staticAsset,
} from './proxy-policy.mjs'

const root = dirname(fileURLToPath(import.meta.url))

// ------------------------------------------------------------------ tiny test runner
let checks = 0
async function test(name, fn) {
  try {
    await fn()
  } catch (error) {
    console.error(`not ok ${checks + 1} - ${name}`)
    throw error
  }
  checks += 1
  console.log(`ok ${checks} - ${name}`)
}

// ------------------------------------------------------------------ page registry (real factories, DOM stub)
globalThis.document = {
  head: { append() {} },
  createElement: () => ({ dataset: {}, setAttribute() {}, append() {} }),
  querySelector: () => null,
}
globalThis.window = { addEventListener() {}, removeEventListener() {} }

const stubMain = { append() {}, replaceChildren() {}, querySelector: () => null }
const stubRead = async () => ({})
const analytics = await import('./modules/analytics/index.js')
const inventory = await import('./modules/inventory/index.js')
const masterdata = await import('./modules/masterdata/index.js')
const admin = await import('./modules/admin/index.js')

const groupPages = {
  analytics: analytics.createPages(stubMain, stubRead),
  inventory: inventory.createPages(stubMain, stubRead),
  masterdata: masterdata.createPages(stubMain, stubRead),
  admin: admin.createPages(stubMain, stubRead),
}
const groupIds = Object.values(groupPages).flatMap(pages => Object.keys(pages))

await test('the four group factories export exactly the 22 migrated route ids', () => {
  assert.equal(groupIds.length, 22)
  assert.equal(new Set(groupIds).size, 22)
  assert.deepEqual([...groupIds].sort(), [...groupRoutes].sort())
  assert.deepEqual(Object.keys(groupPages.analytics), ['anomalies', 'operations', 'daily-review', 'diagnostics', 'sales'])
  assert.deepEqual(Object.keys(groupPages.inventory), ['domestic', 'fba', 'aging', 'transit', 'promotions', 'reviews'])
  assert.deepEqual(Object.keys(groupPages.masterdata), ['goals', 'listings', 'shops', 'personnel'])
  assert.deepEqual(Object.keys(groupPages.admin), ['data', 'mcp', 'collection', 'keys', 'usage', 'models', 'agent'])
})

await test('every page exposes enter/stop and only goals/personnel expose canLeave', () => {
  for (const [group, pages] of Object.entries(groupPages)) {
    for (const [id, page] of Object.entries(pages)) {
      assert.equal(typeof page.enter, 'function', `${group}.${id}.enter`)
      assert.equal(typeof page.stop, 'function', `${group}.${id}.stop`)
    }
  }
  const withLeave = groupIds.filter(id => Object.values(groupPages).some(pages => pages[id] && typeof pages[id].canLeave === 'function'))
  assert.deepEqual(withLeave.sort(), ['goals', 'personnel'])
})

await test('all 24 navigation entries plus unknown/overview resolve', () => {
  const pages = {
    overview: { enter() {}, stop() {} },
    campaigns: { enter() {}, stop() {} },
    ...Object.assign({}, ...Object.values(groupPages)),
  }
  const resolve = createResolver(pages)
  const entries = navGroups.flatMap(([, links]) => links)
  assert.equal(entries.length, 24)
  assert.equal(shellRoutes.length, 2)
  assert.equal(groupRoutes.length, 22)
  for (const [label, id] of entries) {
    assert.equal(resolve(`#${id}`), id, label)
    assert.equal(resolve(`/index.html?overview.preset=last7d&ads.page=2#${id}`), id, label)
  }
  assert.equal(resolve('/'), 'overview')
  assert.equal(resolve('/?x=1'), 'overview')
  assert.equal(resolve('#does-not-exist'), NOT_FOUND)
  assert.equal(routeTitles.get('goals'), '业绩目标')
  assert.equal(routeTitles.get('not-a-route'), undefined)
  for (const [group, links] of navGroups) assert.ok(group.length > 0 && links.length > 0)
})

// ------------------------------------------------------------------ router lifecycle
function harness(ids, start = '/', hooks = {}) {
  const state = { url: start }
  const calls = []
  const listeners = []
  const pages = {}
  for (const id of ids) {
    pages[id] = {
      enter() { calls.push(`enter:${id}`) },
      stop() { calls.push(`stop:${id}`) },
    }
  }
  const history = {
    pushState(_state, _title, next) { state.url = next },
    replaceState(_state, _title, next) { state.url = next },
  }
  const router = createRouter({
    pages,
    resolve: createResolver(pages),
    readUrl: () => state.url,
    writeUrl: url => history.replaceState(null, '', url),
    subscribe: handler => listeners.push(handler),
    beforeEnter: (previous, next) => calls.push(`before:${next}`),
    afterEnter: (previous, next) => calls.push(`after:${next}`),
    ...hooks,
  })
  anchorHistory(history, router)
  const go = next => { state.url = next; for (const listener of [...listeners]) listener() }
  return { router, pages, calls, go, history, get url() { return state.url } }
}

const tick = () => new Promise(resolve => setImmediate(resolve))

await test('initial commit enters the overview after the previous page is stopped', async () => {
  const h = harness(['overview', 'sales', NOT_FOUND])
  await h.router.start()
  assert.deepEqual(h.calls, ['before:overview', 'enter:overview', 'after:overview'])
  assert.equal(h.router.active, 'overview')
  assert.equal(h.router.accepted, '/')
})

await test('navigation stops the previous page before entering the next one', async () => {
  const h = harness(['overview', 'sales', NOT_FOUND])
  await h.router.start()
  h.calls.length = 0
  h.go('/#sales')
  await h.router.sync()
  assert.deepEqual(h.calls, ['stop:overview', 'before:sales', 'enter:sales', 'after:sales'])
  assert.equal(h.router.active, 'sales')
})

await test('a popstate/hashchange pair for one location starts the page only once', async () => {
  const h = harness(['overview', 'goals', NOT_FOUND])
  await h.router.start()
  h.calls.length = 0
  // Browsers emit both events for the same hash change; the second one must not re-enter the page.
  h.go('/#goals')
  h.go('/#goals')
  await h.router.sync()
  await tick()
  assert.deepEqual(h.calls, ['stop:overview', 'before:goals', 'enter:goals', 'after:goals'])
})

await test('a same-route query change aborts and restarts that page', async () => {
  const h = harness(['overview', 'sales', NOT_FOUND])
  await h.router.start()
  h.go('/?sales.page=2#sales')
  await h.router.sync()
  h.calls.length = 0
  h.go('/?sales.page=3#sales')
  await h.router.sync()
  assert.deepEqual(h.calls, ['stop:sales', 'before:sales', 'enter:sales', 'after:sales'])
  assert.equal(h.router.activeUrl, '/?sales.page=3#sales')
})

await test('an awaitable canLeave is asked before stop and a decline keeps the page and restores the URL', async () => {
  const h = harness(['overview', 'goals', 'sales', NOT_FOUND])
  let release
  h.pages.goals.canLeave = () => new Promise(resolve => { release = resolve })
  await h.router.start()
  h.go('/#goals')
  await h.router.sync()
  h.calls.length = 0
  h.go('/#sales')
  await tick()
  assert.deepEqual(h.calls, [], 'nothing is stopped or entered while canLeave is pending')
  release(false)
  await h.router.sync()
  assert.equal(h.url, '/#goals', 'the declined navigation restores the accepted URL')
  assert.deepEqual(h.calls, [], 'the page was neither stopped nor re-entered')
  assert.equal(h.router.active, 'goals')

  h.go('/#sales')
  await tick()
  release(true)
  await h.router.sync()
  assert.deepEqual(h.calls, ['stop:goals', 'before:sales', 'enter:sales', 'after:sales'])
  assert.equal(h.router.active, 'sales')
})

await test('a declined leave anchors the URL written by the page itself (replaceState)', async () => {
  const h = harness(['overview', 'goals', 'sales', NOT_FOUND])
  let release
  h.pages.goals.canLeave = () => new Promise(resolve => { release = resolve })
  await h.router.start()
  h.go('/#goals')
  await h.router.sync()
  // The page persists its own view state; this becomes the accepted URL.
  h.history.replaceState(null, '', '/?goals.tab=plan&goals.year=2026#goals')
  assert.equal(h.router.accepted, '/?goals.tab=plan&goals.year=2026#goals')
  h.go('/?goals.tab=plan&goals.year=2026#sales')
  await tick()
  release(false)
  await h.router.sync()
  assert.equal(h.url, '/?goals.tab=plan&goals.year=2026#goals', 'restores the last page-written URL, not a stale snapshot')
  assert.equal(h.router.active, 'goals')
})

await test('a canLeave that throws fails closed: page, anchor and URL are kept and the shell is told', async () => {
  const blocked = []
  const h = harness(['overview', 'goals', 'sales', NOT_FOUND], '/#goals', { onLeaveBlocked: (...args) => blocked.push(args) })
  let asked = 0
  h.pages.goals.canLeave = () => { asked += 1; throw new Error('confirm dialog unavailable') }
  await h.router.start()
  h.calls.length = 0
  h.go('/#sales')
  await h.router.sync()
  assert.deepEqual(h.calls, [], 'fail closed: the page is neither stopped nor re-entered')
  assert.equal(h.url, '/#goals', 'the accepted URL is restored')
  assert.equal(h.router.active, 'goals')
  assert.equal(h.router.activeUrl, '/#goals')
  assert.equal(h.router.accepted, '/#goals')
  assert.equal(asked, 1, 'the guard is asked once')
  assert.equal(blocked.length, 1, 'the refusal reaches the shell, not only the console')
  assert.equal(blocked[0][0], 'goals')
  assert.equal(blocked[0][1], 'sales')
  assert.ok(blocked[0][2] instanceof Error)
  await tick()
  assert.equal(asked, 1, 'a queued pass does not ask again')
  assert.deepEqual(h.calls, [])
  h.pages.goals.canLeave = async () => true
  h.go('/#sales')
  await h.router.sync()
  assert.deepEqual(h.calls, ['stop:goals', 'before:sales', 'enter:sales', 'after:sales'], 'a later working guard leaves normally')
})

await test('a navigation during a pending canLeave commits only the final queued target, once', async () => {
  const h = harness(['overview', 'goals', 'sales', 'fba', NOT_FOUND], '/#goals')
  let release
  h.pages.goals.canLeave = () => new Promise(resolve => { release = resolve })
  await h.router.start()
  h.calls.length = 0
  h.go('/#sales')
  await tick()
  assert.deepEqual(h.calls, [], 'nothing happens while the guard is pending')
  h.go('/?fba.page=2#fba')
  await tick()
  assert.deepEqual(h.calls, [], 'still nothing stopped or entered when the URL moves again')
  release(true)
  await h.router.sync()
  assert.deepEqual(h.calls, ['stop:goals', 'before:fba', 'enter:fba', 'after:fba'], 'only the final target is entered, once')
  assert.equal(h.url, '/?fba.page=2#fba')
  assert.equal(h.router.active, 'fba')
  assert.equal(h.router.activeUrl, '/?fba.page=2#fba', 'the page and the accepted URL agree')
  assert.equal(h.router.accepted, h.router.activeUrl)
  await tick()
  await h.router.sync()
  assert.deepEqual(h.calls, ['stop:goals', 'before:fba', 'enter:fba', 'after:fba'], 'no duplicate stop/enter and no restart')
})

await test('a guard resolving after the URL moved back to the accepted page restarts nothing', async () => {
  const h = harness(['overview', 'goals', 'sales', NOT_FOUND], '/#goals')
  let release
  h.pages.goals.canLeave = () => new Promise(resolve => { release = resolve })
  await h.router.start()
  h.calls.length = 0
  h.go('/#sales')
  await tick()
  h.go('/#goals')
  await tick()
  assert.deepEqual(h.calls, [])
  release(true)
  await h.router.sync()
  assert.deepEqual(h.calls, [], 'the page is neither stopped nor re-entered')
  assert.equal(h.url, '/#goals')
  assert.equal(h.router.active, 'goals')
  assert.equal(h.router.activeUrl, '/#goals')
  assert.equal(h.router.accepted, '/#goals')
})

await test('a declined leave after a second navigation restores the accepted page and drops the queued target', async () => {
  const h = harness(['overview', 'goals', 'sales', 'fba', NOT_FOUND], '/#goals')
  let release
  h.pages.goals.canLeave = () => new Promise(resolve => { release = resolve })
  await h.router.start()
  h.calls.length = 0
  h.go('/#sales')
  await tick()
  h.go('/?fba.page=2#fba')
  await tick()
  release(false)
  await h.router.sync()
  assert.deepEqual(h.calls, [], 'neither target is entered and nothing is stopped')
  assert.equal(h.url, '/#goals', 'the accepted current-page anchor is restored')
  assert.equal(h.router.active, 'goals')
  assert.equal(h.router.activeUrl, '/#goals')
  assert.equal(h.router.accepted, '/#goals')
  await tick()
  await h.router.sync()
  assert.deepEqual(h.calls, [])
  assert.equal(h.url, '/#goals')
})

await test('a page that rewrites its URL during enter becomes the new anchor', async () => {
  const h = harness(['overview', 'sales', NOT_FOUND])
  h.pages.sales.enter = function enter() {
    h.calls.push('enter:sales')
    h.history.replaceState(null, '', '/?sales.page=1#sales')
  }
  await h.router.start()
  h.calls.length = 0
  h.go('/#sales')
  await h.router.sync()
  assert.equal(h.router.accepted, '/?sales.page=1#sales')
  assert.equal(h.router.activeUrl, '/?sales.page=1#sales')
})

await test('an unknown hash routes to the not-found page instead of a stale page', async () => {
  const h = harness(['overview', 'sales', NOT_FOUND])
  await h.router.start()
  h.calls.length = 0
  h.go('/#who-knows')
  await h.router.sync()
  assert.deepEqual(h.calls, ['stop:overview', 'before:not-found', 'enter:not-found', 'after:not-found'])
  assert.equal(h.router.active, NOT_FOUND)
})

await test('the hashless overview entry and #overview are the same page', async () => {
  const h = harness(['overview', NOT_FOUND])
  await h.router.start()
  h.calls.length = 0
  h.go('/#overview')
  await h.router.sync()
  assert.deepEqual(h.calls, [], 'a cosmetic hash change does not restart the page')
  assert.equal(h.router.active, 'overview')
})

// ------------------------------------------------------------------ proxy policy
const manifests = ['analytics', 'inventory', 'masterdata', 'admin'].map(group => JSON.parse(readFileSync(join(root, 'modules', group, 'endpoints.json'), 'utf8')))
const policy = buildPolicy({ advertisements: ADVERTISEMENT_ALLOWLIST, manifests })
const allow = (method, path) => policy.match(method, path)

await test('the policy is bounded: every entry is an exact path or a both-ends-anchored regex under /api/', () => {
  assert.ok(policy.entries.length > 120, `entries: ${policy.entries.length}`)
  for (const entry of policy.entries) {
    if (entry.exact !== null) assert.ok(entry.exact.startsWith('/api/'), entry.exact)
    else {
      assert.ok(entry.pattern.startsWith('^/api/'), entry.pattern)
      assert.ok(entry.pattern.endsWith('$'), entry.pattern)
    }
  }
  assert.equal(allow('GET', '/api'), null)
  assert.equal(allow('POST', '/api/'), null)
  assert.equal(allow('POST', '/api/anything/else'), null)
  assert.equal(allow('OPTIONS', '/api/sales/options'), null)
  assert.equal(allow('GET', '/api/sales/options/extra'), null)
})

await test('advertisement allowlist and its two anchored patterns are preserved', () => {
  assert.equal(allow('POST', '/api/overview/query').upstream, 'backend')
  assert.equal(allow('POST', '/api/ads/jev/judge').timeoutMs, 360000)
  assert.equal(allow('POST', '/api/translations/translate').timeoutMs, 110000)
  assert.equal(allow('GET', '/api/ads/campaigns/uk/1/adGroups').upstream, 'backend')
  assert.equal(allow('GET', '/api/ads/campaigns/uk/1/searchTerms/windows').upstream, 'backend')
  assert.equal(allow('POST', '/api/ads/categories/broad/campaigns/query').upstream, 'backend')
  assert.equal(allow('POST', '/api/ads/categories/nope/campaigns/query'), null)
  assert.equal(allow('GET', '/api/overview/query'), null, 'the method must match exactly')
})

await test('the four manifest shapes normalise to full /api paths on the backend', () => {
  assert.equal(allow('GET', '/api/inventory/domestic/options').exact, '/api/inventory/domestic/options')
  assert.equal(allow('POST', '/api/inventory/domestic/query').exact, '/api/inventory/domestic/query')
  assert.equal(allow('POST', '/api/operations/market-traffic/query').upstream, 'backend')
  assert.equal(allow('POST', '/api/inventory/fba/current/query').pattern, '^/api/inventory/fba/(current|daily|movements)/query$')
  assert.equal(allow('GET', '/api/inventory/fba/daily/row').exact, null)
  assert.equal(allow('POST', '/api/inventory/fba/history/query'), null)
  assert.equal(allow('GET', '/api/sales/options').upstream, 'backend', 'analytics/advertisement duplicates collapse to one entry')
  assert.equal(allow('PUT', '/api/performance-goals/plan/2026').pattern, '^/api/performance-goals/plan/\\d{4}$')
  assert.equal(allow('GET', '/api/performance-goals/roster/2026').upstream, 'backend')
  assert.equal(allow('GET', '/api/performance-goals/roster/2026x'), null)
  assert.equal(allow('DELETE', '/api/sales-personnel/months/2026-01').pattern, '^/api/sales-personnel/months/[0-9]{4}-[0-9]{2}$')
  assert.equal(allow('DELETE', '/api/sales-personnel/months/2026-1'), null)
  assert.equal(allow('POST', '/api/sales-personnel/imports/preview').exact, '/api/sales-personnel/imports/preview')
  assert.equal(allow('GET', '/api/listings').exact, '/api/listings')
  assert.equal(allow('GET', '/api/data/datasets'), allow('GET', '/api/data/datasets'))
  assert.equal(allow('GET', '/api/data/datasets/x/preview').pattern, '^/api/data/datasets/[^/]+/preview$')
  assert.equal(allow('GET', '/api/model-settings').upstream, 'backend')
})

await test('every /api/agent/* entry goes to the Agent upstream on 5091 and nothing else does', () => {
  const agentEntries = policy.entries.filter(entry => (entry.exact ?? entry.pattern).startsWith('/api/agent/') || (entry.exact ?? entry.pattern).startsWith('^/api/agent/'))
  assert.ok(agentEntries.length > 20, `agent entries: ${agentEntries.length}`)
  for (const entry of agentEntries) {
    assert.equal(entry.upstream, 'agent', entry.pattern)
    assert.equal(entry.origin, AGENT_ORIGIN)
    assert.equal(entry.authHeader, AUTH_HEADERS.agent)
  }
  for (const entry of policy.entries) {
    if (entry.upstream === 'agent') assert.ok((entry.exact ?? entry.pattern).includes('/api/agent/'), entry.pattern)
    else assert.equal(entry.origin, BACKEND_ORIGIN)
  }
  assert.equal(allow('GET', '/api/agent/settings').upstream, 'agent')
  assert.equal(allow('PUT', '/api/agent/settings').upstream, 'agent')
  assert.equal(allow('POST', '/api/agent/test').timeoutMs, 150000)
  assert.equal(allow('GET', '/api/agent/sessions/abc').upstream, 'agent')
  assert.equal(allow('GET', '/api/agent/sessions/abc/unknown-subroute'), null)
  assert.equal(allow('GET', '/api/agent/anything'), null)
})

await test('manifest NONE notes are skipped and the NDJSON message stream is unbounded + streamed', () => {
  const skippedIds = policy.skipped.map(item => item.id)
  assert.ok(skippedIds.includes('collection.run.detail'))
  assert.ok(skippedIds.includes('agent.knowledge.select'))
  const messages = allow('POST', '/api/agent/sessions/abc/messages')
  assert.equal(messages.stream, true)
  assert.equal(messages.upstream, 'agent')
  assert.equal(messages.timeoutMs, 0, 'a stream has no 30s cap')
  assert.equal(allow('POST', '/api/agent/sessions/abc/knowledge').stream, false)
})

await test('payload limits are endpoint-aware and bounded', () => {
  const stream = allow('POST', '/api/agent/sessions/abc/messages')
  assert.equal(bodyLimitFor(stream, 'application/json'), LIMITS.stream)
  const upload = allow('POST', '/api/sales-personnel/imports/preview')
  assert.equal(bodyLimitFor(upload, 'multipart/form-data; boundary=x'), LIMITS.multipart)
  assert.equal(bodyLimitFor(upload, ''), LIMITS.multipart)
  const json = allow('POST', '/api/overview/query')
  assert.equal(bodyLimitFor(json, 'application/json'), LIMITS.json)
  assert.ok(LIMITS.json < LIMITS.multipart && LIMITS.multipart < LIMITS.stream)
  assert.ok(LIMITS.stream >= 4 * 5 * 1024 * 1024 * 4 / 3, 'room for four 5 MiB base64 images')
})

await test('readBody keeps bytes intact and refuses an oversized body', async () => {
  const bytes = Buffer.from([0x00, 0x01, 0xff, 0xfe, 0x50, 0x4b, 0x03, 0x04, 0x0d, 0x0a])
  assert.deepEqual(await readBody(Readable.from([bytes.subarray(0, 4), bytes.subarray(4)]), 1024), bytes)
  assert.equal(await readBody(Readable.from([]), 1024), null)
  await assert.rejects(() => readBody(Readable.from([Buffer.alloc(LIMITS.json + 1)]), LIMITS.json), error => error.tooLarge === true)
})

// ------------------------------------------------------------------ proxy transport
class FakeRes extends Writable {
  constructor() {
    super()
    this.chunks = []
    this.status = 0
    this.headers = {}
    this.headersSent = false
  }
  writeHead(status, headers) { this.status = status; this.headers = headers; this.headersSent = true; return this }
  _write(chunk, _encoding, callback) { this.chunks.push(Buffer.from(chunk)); callback() }
  get bytes() { return Buffer.concat(this.chunks) }
}
const fakeReq = (headers = {}) => ({ headers, on() {}, removeListener() {} })
const waitFor = async predicate => { for (let index = 0; index < 200; index += 1) { if (predicate()) return; await tick() } throw new Error('timed out waiting for a condition') }

await test('backend and Agent calls never share their auth header and never forward client credentials', async () => {
  const calls = []
  const fetchImpl = async (target, options) => {
    calls.push({ target, options })
    return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  const keyFor = upstream => upstream === 'agent' ? 'agent-internal-key' : 'backend-preview-key'
  const req = fakeReq({ 'content-type': 'application/json', accept: 'application/json', cookie: 'sid=1', authorization: 'Bearer x' })

  const backendRes = new FakeRes()
  await forward({ entry: allow('POST', '/api/overview/query'), req, res: backendRes, body: Buffer.from('{"a":1}'), target: `${BACKEND_ORIGIN}/api/overview/query`, fetchImpl, keyFor })
  const agentRes = new FakeRes()
  await forward({ entry: allow('GET', '/api/agent/settings'), req, res: agentRes, body: null, target: `${AGENT_ORIGIN}/api/agent/settings`, fetchImpl, keyFor })

  assert.equal(calls[0].target, `${BACKEND_ORIGIN}/api/overview/query`)
  assert.equal(calls[0].options.headers['X-Yfn-Local-Key'], 'backend-preview-key')
  assert.equal(calls[0].options.headers['X-Yfn-Agent-Key'], undefined)
  assert.equal(calls[0].options.method, 'POST')
  assert.equal(calls[1].target, `${AGENT_ORIGIN}/api/agent/settings`)
  assert.equal(calls[1].options.headers['X-Yfn-Agent-Key'], 'agent-internal-key')
  assert.equal(calls[1].options.headers['X-Yfn-Local-Key'], undefined)
  for (const call of calls) {
    assert.equal(call.options.headers.authorization, undefined)
    assert.equal(call.options.headers.cookie, undefined)
    assert.equal(call.options.headers.Authorization, undefined)
    assert.equal(call.options.headers.Cookie, undefined)
  }
  assert.equal(backendRes.status, 200)
  assert.deepEqual(backendRes.bytes, Buffer.from('{"ok":true}'))
})

await test('multipart/binary bodies reach the upstream unchanged and content-disposition survives', async () => {
  const bytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe, 0x0d, 0x0a, 0x7b, 0x7d])
  const contentType = 'multipart/form-data; boundary=----yfnBoundary'
  let seen = null
  const fetchImpl = async (target, options) => {
    seen = { target, options }
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="sales.xlsx"',
        'Content-Length': String(bytes.length),
      },
    })
  }
  const res = new FakeRes()
  const entry = allow('POST', '/api/sales-personnel/imports/preview')
  await forward({ entry, req: fakeReq({ 'content-type': contentType }), res, body: bytes, target: `${BACKEND_ORIGIN}/api/sales-personnel/imports/preview`, fetchImpl, keyFor: () => 'backend-preview-key' })
  assert.equal(seen.options.headers['Content-Type'], contentType, 'the multipart boundary is preserved')
  assert.deepEqual(seen.options.body, bytes, 'the binary body is forwarded byte for byte (no text())')
  assert.equal(res.status, 200)
  assert.equal(res.headers['Content-Disposition'], 'attachment; filename="sales.xlsx"')
  assert.equal(res.headers['Content-Type'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.equal(res.headers['Content-Length'], String(bytes.length))
  assert.deepEqual(res.bytes, bytes)
})

await test('NDJSON chunks reach the browser without buffering', async () => {
  const encoder = new TextEncoder()
  let push = null
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('{"kind":"delta","text":"a"}\n'))
      push = () => { controller.enqueue(encoder.encode('{"kind":"done"}\n')); controller.close() }
    },
  })
  const fetchImpl = async () => new Response(body, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } })
  const res = new FakeRes()
  const running = forward({ entry: allow('POST', '/api/agent/sessions/abc/messages'), req: fakeReq({ accept: 'application/x-ndjson' }), res, body: null, target: `${AGENT_ORIGIN}/api/agent/sessions/abc/messages`, fetchImpl, keyFor: () => 'agent-internal-key' })
  await waitFor(() => res.chunks.length > 0)
  assert.equal(res.bytes.toString('utf8'), '{"kind":"delta","text":"a"}\n', 'the first frame is already delivered')
  assert.equal(res.writableEnded, false, 'the stream was not buffered until the end')
  push()
  await running
  assert.equal(res.bytes.toString('utf8'), '{"kind":"delta","text":"a"}\n{"kind":"done"}\n')
  assert.equal(res.headers['Content-Type'], 'application/x-ndjson')
  assert.equal(res.writableEnded, true)
})

await test('a client disconnect aborts the upstream Agent request', async () => {
  const encoder = new TextEncoder()
  let controller = null
  let cancelled = false
  const body = new ReadableStream({
    start(inner) { controller = inner; inner.enqueue(encoder.encode('{"kind":"delta"}\n')) },
    cancel() { cancelled = true },
  })
  let signal = null
  const fetchImpl = async (_target, options) => {
    signal = options.signal
    options.signal.addEventListener('abort', () => { try { controller.close() } catch { /* already closed */ } })
    return new Response(body, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } })
  }
  const res = new FakeRes()
  const running = forward({ entry: allow('POST', '/api/agent/sessions/abc/messages'), req: fakeReq({ accept: 'application/x-ndjson' }), res, body: null, target: `${AGENT_ORIGIN}/api/agent/sessions/abc/messages`, fetchImpl, keyFor: () => 'agent-internal-key' })
  await waitFor(() => res.chunks.length > 0)
  assert.equal(signal.aborted, false)
  res.destroy()
  await waitFor(() => signal.aborted)
  await Promise.race([running, new Promise((_, reject) => setTimeout(() => reject(new Error('forward did not settle after the client went away')), 2000))])
  assert.equal(signal.aborted, true)
  assert.ok(cancelled || signal.aborted)
})

await test('an upstream failure is reported as unavailable without retrying', async () => {
  let calls = 0
  const fetchImpl = async () => { calls += 1; throw new Error('offline') }
  const res = new FakeRes()
  await forward({ entry: allow('GET', '/api/sales/options'), req: fakeReq(), res, body: null, target: `${BACKEND_ORIGIN}/api/sales/options`, fetchImpl, keyFor: () => 'backend-preview-key' })
  assert.equal(calls, 1, 'no automatic retry')
  assert.equal(res.status, 502)
  assert.deepEqual(JSON.parse(res.bytes.toString('utf8')), { error: 'Local API unavailable' })
})

await test('a missing upstream credential answers 503 without calling upstream', async () => {
  let calls = 0
  const fetchImpl = async () => { calls += 1; return new Response('{}') }
  const res = new FakeRes()
  await forward({ entry: allow('GET', '/api/agent/settings'), req: fakeReq(), res, body: null, target: `${AGENT_ORIGIN}/api/agent/settings`, fetchImpl, keyFor: () => { throw new Error('no key') } })
  assert.equal(calls, 0)
  assert.equal(res.status, 503)
})

// ------------------------------------------------------------------ static assets
await test('static serving is bounded: shell assets and the MCP catalogue only', () => {
  assert.equal(staticAsset('/', root).relative, 'index.html')
  assert.equal(staticAsset('/app.js', root).contentType, 'text/javascript; charset=utf-8')
  assert.equal(staticAsset('/router.js', root).contentType, 'text/javascript; charset=utf-8')
  assert.equal(staticAsset('/modules/inventory/inventory.css', root).contentType, 'text/css; charset=utf-8')
  const catalog = staticAsset('/modules/admin/mcp/catalog.json', root)
  assert.equal(catalog.relative, 'modules/admin/mcp/catalog.json')
  assert.equal(catalog.contentType, 'application/json; charset=utf-8')
  assert.equal(staticAsset('/package.json', root), null)
  assert.equal(staticAsset('/modules/masterdata/endpoints.json', root), null)
  assert.equal(staticAsset('/modules/admin/endpoints.json', root), null)
  assert.equal(staticAsset('/modules/inventory/inventory.test.mjs', root), null)
  assert.equal(staticAsset('/modules/admin/tests/contract.test.mjs', root), null)
  assert.equal(staticAsset('/modules/../private/backend.local.json', root), null)
  assert.equal(staticAsset('/..\\private\\backend.local.json', root), null)
  assert.equal(staticAsset('/%2e%2e/private/backend.local.json', root), null)
  assert.equal(staticAsset('/no-such-file.js', root).relative, 'no-such-file.js')
})

console.log(`\n${checks} integration checks passed (no server, no network, no private configuration read).`)
