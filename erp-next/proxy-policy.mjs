// Local preview proxy policy + transport, kept free of private configuration and of server startup so it can be
// exercised by integration.test.mjs.
//
// The policy is built from exactly three inputs:
//   1. the existing advertisement allowlist (unchanged method/path pairs, same anchored regexes);
//   2. the four group manifests (modules/{analytics,inventory,masterdata,admin}/endpoints.json), which use four
//      different shapes and are normalised here;
//   3. nothing else. No wildcard, no arbitrary URL, no catch-all.
//
// Rules enforced while building:
//   - only the five real HTTP methods are accepted (manifest items marked NONE are notes and are skipped);
//   - a pattern must be either an exact path or a regex anchored at both ends (`^` … `$`), otherwise it is skipped;
//   - every path must live under /api/;
//   - /api/agent/* is served by the Agent upstream only, everything else by the backend upstream at the same
//     full /api path (the inventory manifest's "without /api" prose is wrong and deliberately not followed);
//   - a backend request never carries the Agent key and an Agent request never carries the backend key.

import { extname, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

/**
 * The advertisement allowlist that already existed in server.mjs, preserved method-for-method and path-for-path.
 * Exported so the start script and the integration test cannot drift apart.
 */
export const ADVERTISEMENT_ALLOWLIST = [
  { method: 'POST', path: '/api/overview/query' },
  { method: 'POST', path: '/api/ads/overview/query' },
  { method: 'GET', path: '/api/sales/options' },
  { method: 'GET', path: '/api/ads/options' },
  { method: 'POST', path: '/api/ads/campaigns/query' },
  { method: 'POST', path: '/api/ads/categories/query' },
  { method: 'POST', path: '/api/ads/terms/groups/query' },
  { method: 'POST', path: '/api/ads/terms/items/query' },
  { method: 'POST', path: '/api/translations/lookup' },
  { method: 'POST', path: '/api/translations/translate', timeoutMs: 110000 },
  { method: 'GET', path: '/api/ads/jev/options' },
  { method: 'GET', path: '/api/ads/terms/asin-options' },
  { method: 'GET', path: '/api/ads/jev/lookup' },
  { method: 'POST', path: '/api/ads/jev/judge', timeoutMs: 360000 },
  ...['queryCompare', 'singleSearchTermRemoval', 'batchSearchTermRemoval', 'batchTargetRemoval'].map(type => ({ method: 'POST', path: `/api/ads/simulations/${type}` })),
  { method: 'POST', pathRegex: '^/api/ads/categories/(automatic|broad|phrase|exact|mixed|unclassified)/campaigns/query$' },
  { method: 'GET', pathRegex: '^/api/ads/campaigns/[^/]+/[^/]+(?:/(adGroups|products|keywords|targets|searchTerms|placements|budget-usage|global|keyword-picks|searchTerms/windows))?$' },
]

export const BACKEND_ORIGIN = 'http://127.0.0.1:5080'
export const AGENT_ORIGIN = 'http://127.0.0.1:5091'

export const AUTH_HEADERS = { backend: 'X-Yfn-Local-Key', agent: 'X-Yfn-Agent-Key' }

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
const MAX_TIMEOUT = 600_000
const HEADROOM = 30_000

/** Bounded, endpoint-aware payload limits. Images are base64 (≈7 MB per 5 MiB image), four per message. */
export const LIMITS = {
  json: 1 * 1024 * 1024,
  multipart: 24 * 1024 * 1024,
  stream: 32 * 1024 * 1024,
}

function patternOf(item) {
  for (const key of ['pathRegex', 'pathPattern']) {
    const value = item[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return typeof item.path === 'string' && item.path.startsWith('^') ? item.path.trim() : null
}

function exactOf(item) {
  const path = item.path
  if (typeof path !== 'string' || !path.startsWith('/api/')) return null
  if (/[{}\s*]/.test(path)) return null
  return path
}

const anchored = source => source.startsWith('^') && source.endsWith('$') && source.length > 2

function boundsOf({ item, source, method }) {
  const stream = item.transport === 'ndjson-stream' || item.responseContentType === 'application/x-ndjson'
  if (stream) return { stream: true, timeoutMs: 0 }
  if (typeof item.timeoutMs === 'number' && item.timeoutMs >= 0) return { stream: false, timeoutMs: item.timeoutMs }
  const client = typeof item.clientTimeoutMs === 'number' ? item.clientTimeoutMs : null
  if (client !== null && client > 0) return { stream: false, timeoutMs: Math.min(client + HEADROOM, MAX_TIMEOUT) }
  if (/(\/imports$|\/imports\/|\/export$)/.test(source)) return { stream: false, timeoutMs: 300_000 }
  if (method === 'PUT' || method === 'PATCH' || method === 'DELETE') return { stream: false, timeoutMs: 90_000 }
  return { stream: false, timeoutMs: 30_000 }
}

function compile(item, group, skipped, source) {
  const method = String(item.method ?? '').toUpperCase()
  if (!METHODS.has(method)) {
    skipped.push({ group, reason: 'unsupported method (note entry)', id: item.id ?? null, pattern: item.path ?? item.pathRegex ?? null })
    return null
  }
  const pattern = patternOf(item)
  const exact = pattern === null ? exactOf(item) : null
  if (pattern === null && exact === null) {
    skipped.push({ group, reason: 'not an exact /api path', id: item.id ?? null, pattern: item.path ?? null })
    return null
  }
  if (pattern !== null && !anchored(pattern)) {
    skipped.push({ group, reason: 'pattern is not anchored at both ends', id: item.id ?? null, pattern })
    return null
  }
  let regex = null
  if (pattern !== null) {
    try { regex = new RegExp(pattern) } catch {
      skipped.push({ group, reason: 'invalid regex', id: item.id ?? null, pattern })
      return null
    }
  }
  const text = pattern ?? exact
  const literal = pattern !== null ? pattern.slice(1) : exact
  if (!literal.startsWith('/api/')) {
    skipped.push({ group, reason: 'path is not under /api/', id: item.id ?? null, pattern: text })
    return null
  }
  const declared = typeof item.upstream === 'string' ? item.upstream.toLowerCase() : null
  if (declared === 'none') {
    skipped.push({ group, reason: 'no upstream route', id: item.id ?? null, pattern: text })
    return null
  }
  const isAgentPath = literal.startsWith('/api/agent/')
  if (declared === 'agent' && !isAgentPath) {
    skipped.push({ group, reason: 'agent upstream declared for a non-agent path', id: item.id ?? null, pattern: text })
    return null
  }
  const upstream = isAgentPath ? 'agent' : 'backend'
  const bounds = boundsOf({ item, source: text, method })
  return {
    id: item.id ?? null,
    group,
    method,
    upstream,
    origin: upstream === 'agent' ? AGENT_ORIGIN : BACKEND_ORIGIN,
    authHeader: AUTH_HEADERS[upstream],
    exact,
    regex,
    pattern: text,
    stream: bounds.stream,
    timeoutMs: bounds.timeoutMs,
    imports: /\/imports(\/|$)/.test(text),
  }
}

function itemsOf(manifest) {
  return [...(manifest.reads ?? []), ...(manifest.mutations ?? []), ...(manifest.endpoints ?? [])]
}

/**
 * Normalises the advertisement allowlist and the four manifests into one ordered policy.
 * `advertisements` items: { method, path } or { method, pathRegex/pattern, timeoutMs? }.
 */
export function buildPolicy({ advertisements = [], manifests = [] } = {}) {
  const entries = []
  const skipped = []
  const duplicates = []
  const seen = new Set()
  const add = (item, group) => {
    const entry = compile(item, group, skipped, item.path ?? item.pathRegex ?? '')
    if (entry === null) return
    const key = `${entry.method} ${entry.exact ?? entry.regex.source}`
    if (seen.has(key)) { duplicates.push({ group, method: entry.method, pattern: entry.pattern }); return }
    seen.add(key)
    entries.push(entry)
  }
  for (const item of advertisements) add(item, 'advertisement')
  for (const manifest of manifests) {
    const group = typeof manifest.group === 'string' ? manifest.group : 'manifest'
    for (const item of itemsOf(manifest)) add(item, group)
  }
  return {
    entries,
    skipped,
    duplicates,
    match(method, pathname) {
      for (const entry of entries) {
        if (entry.method !== method) continue
        if (entry.exact !== null ? entry.exact === pathname : entry.regex.test(pathname)) return entry
      }
      return null
    },
  }
}

/** Multipart uploads and import endpoints get the larger bound; the Agent message stream gets the largest. */
export function bodyLimitFor(entry, contentType = '') {
  if (entry.stream) return LIMITS.stream
  const type = String(contentType ?? '').toLowerCase()
  if (type.startsWith('multipart/form-data') || entry.imports) return LIMITS.multipart
  return LIMITS.json
}

/** Buffers a raw request body byte-for-byte (never text()) under a hard bound. */
export async function readBody(stream, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > limit) {
      const error = new Error('Request body too large')
      error.tooLarge = true
      throw error
    }
    chunks.push(buffer)
  }
  return chunks.length === 0 ? null : Buffer.concat(chunks)
}

/** Upstream request headers: only what the endpoint needs. No cookies, no authorization, no preview keys. */
export function upstreamHeaders(entry, incoming = {}, hasBody = false) {
  const accept = typeof incoming.accept === 'string' && incoming.accept.trim() !== ''
    ? incoming.accept
    : entry.stream ? 'application/x-ndjson' : 'application/json'
  const headers = { Accept: accept }
  if (hasBody) {
    headers['Content-Type'] = typeof incoming['content-type'] === 'string' && incoming['content-type'].trim() !== ''
      ? incoming['content-type']
      : 'application/json'
  }
  return headers
}

/** Response headers: the upstream status/content-type/disposition survive; nothing is converted to text. */
export function outboundHeaders(upstream) {
  const headers = { 'Cache-Control': 'no-store' }
  headers['Content-Type'] = upstream.headers.get('content-type') || 'application/json; charset=utf-8'
  const disposition = upstream.headers.get('content-disposition')
  if (disposition) headers['Content-Disposition'] = disposition
  // When the upstream compressed the body it was decoded on the way in, so its length/encoding no longer apply.
  if (!upstream.headers.get('content-encoding')) {
    const length = upstream.headers.get('content-length')
    if (length) headers['Content-Length'] = length
  }
  return headers
}

function respond(res, status, payload) {
  if (res.headersSent) { try { res.end() } catch { /* already closed */ } ; return }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(payload))
}

/**
 * Forwards one already-authorised request. Bytes are piped, never buffered: NDJSON chunks reach the browser as
 * they arrive, and a client disconnect aborts the upstream request. No retry, ever.
 */
export async function forward({ entry, req, res, body = null, target, fetchImpl = globalThis.fetch, keyFor }) {
  const controller = new AbortController()
  let timedOut = false
  const timer = entry.timeoutMs > 0 ? setTimeout(() => { timedOut = true; controller.abort() }, entry.timeoutMs) : null
  const onClose = () => { if (!res.writableEnded) controller.abort() }
  if (typeof req?.on === 'function') req.on('aborted', onClose)
  if (typeof res?.on === 'function') res.on('close', onClose)
  try {
    let key
    try { key = keyFor(entry.upstream) } catch {
      respond(res, 503, { error: 'Local preview credentials unavailable' })
      return
    }
    const headers = upstreamHeaders(entry, req?.headers ?? {}, body !== null)
    headers[entry.authHeader] = key
    let upstream
    try {
      upstream = await fetchImpl(target, {
        method: entry.method,
        headers,
        body: body ?? undefined,
        signal: controller.signal,
        redirect: 'error',
      })
    } catch {
      respond(res, timedOut ? 504 : 502, { error: timedOut ? 'Local API timed out' : 'Local API unavailable' })
      return
    }
    res.writeHead(upstream.status, outboundHeaders(upstream))
    if (!upstream.body) { res.end(); return }
    await pipeline(Readable.fromWeb(upstream.body), res)
  } catch {
    if (!res.headersSent) respond(res, 502, { error: 'Local API unavailable' })
  } finally {
    if (timer !== null) clearTimeout(timer)
    if (typeof res?.removeListener === 'function') res.removeListener('close', onClose)
    if (typeof req?.removeListener === 'function') req.removeListener('aborted', onClose)
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
}

/** The only JSON file that is a published public asset; manifests, package.json and test files stay private. */
const PUBLIC_JSON = new Set(['modules/admin/mcp/catalog.json'])
const DENIED_SEGMENTS = new Set(['private', 'node_modules', '.git'])

/**
 * Resolves a URL path to a bounded static file inside the preview root.
 * Bounded: no traversal (both separators rejected), no unknown extensions, no .mjs/tests, JSON by allowlist only.
 */
export function staticAsset(pathname, root) {
  const raw = String(pathname ?? '/')
  if (raw.includes('\\') || raw.includes('\0')) return null
  const file = raw === '/' ? 'index.html' : raw.slice(1)
  const target = resolve(root, file)
  if (!target.startsWith(root + sep)) return null
  const relative = target.slice(root.length + 1).split(sep).join('/')
  const segments = relative.split('/')
  if (segments.some(segment => DENIED_SEGMENTS.has(segment))) return null
  if (/\.test\./.test(relative)) return null
  const extension = extname(target).toLowerCase()
  const contentType = MIME[extension]
  if (contentType === undefined) return null
  if (extension === '.json' && !PUBLIC_JSON.has(relative)) return null
  return { target, relative, contentType }
}
