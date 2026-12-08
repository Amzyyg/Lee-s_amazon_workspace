import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ADVERTISEMENT_ALLOWLIST, bodyLimitFor, buildPolicy, forward, readBody, staticAsset } from './proxy-policy.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const host = '127.0.0.1'
const port = 5175
const origin = `http://${host}:${port}`

const manifest = group => JSON.parse(readFileSync(join(root, 'modules', group, 'endpoints.json'), 'utf8'))
// The advertisement allowlist is unchanged; the four group manifests are normalised by proxy-policy.mjs.
const policy = buildPolicy({
  advertisements: ADVERTISEMENT_ALLOWLIST,
  manifests: ['analytics', 'inventory', 'masterdata', 'admin'].map(manifest),
})

// This key never enters the frontend bundle or a served file. Only the isolated loopback proxy reads it.
let key = ''
try {
  const settings = JSON.parse(readFileSync(resolve(root, '../private/backend.local.json'), 'utf8'))
  key = settings?.LocalPreview?.Key
  if (typeof key !== 'string' || !key) throw new Error('key unavailable')
} catch {
  console.error('LocalPreview configuration unavailable; start stopped without exposing a key.')
  process.exit(1)
}

// The Agent key lives in its own runtime file and is read on the first Agent request only; it is never sent to the
// backend upstream, never returned to the browser and never logged.
let agentKey = ''
function keyFor(upstream) {
  if (upstream !== 'agent') return key
  if (agentKey === '') {
    const settings = JSON.parse(readFileSync(resolve(root, '../private/agent/runtime.json'), 'utf8'))
    const value = settings?.internalKey
    if (typeof value !== 'string' || !value) throw new Error('agent key unavailable')
    agentKey = value
  }
  return agentKey
}

createServer(async (req, res) => {
  const url = new URL(req.url || '/', origin), pathname = url.pathname
  const method = req.method || 'GET'
  const browserOrigin = req.headers.origin
  if (req.headers.host !== `${host}:${port}` || (browserOrigin && browserOrigin !== origin) || req.headers['sec-fetch-site'] === 'cross-site') {
    res.writeHead(403).end('Local preview only')
    return
  }
  if (pathname.startsWith('/api/')) {
    const entry = policy.match(method, pathname)
    if (entry === null) { res.writeHead(404).end('Not available in the independent preview'); return }
    let body = null
    if (method !== 'GET' && method !== 'HEAD') {
      try {
        body = await readBody(req, bodyLimitFor(entry, req.headers['content-type']))
      } catch (error) {
        if (error?.tooLarge === true) {
          res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8', Connection: 'close' }).end('{"error":"Request too large"}')
          return
        }
        res.writeHead(400).end()
        return
      }
    }
    await forward({ entry, req, res, body, target: `${entry.origin}${pathname}${url.search}`, keyFor })
    return
  }
  if (method !== 'GET' && method !== 'HEAD') { res.writeHead(405).end(); return }
  const asset = staticAsset(pathname, root)
  if (asset === null) { res.writeHead(404).end(); return }
  try {
    const content = readFileSync(asset.target)
    res.writeHead(200, { 'Content-Type': asset.contentType, 'Cache-Control': 'no-store' }).end(method === 'HEAD' ? undefined : content)
  } catch { res.writeHead(404).end() }
}).listen(port, host, () => {
  console.log(`Independent ERP preview: ${origin} (existing frontend remains on 5174)`)
  console.log(`Proxy policy: ${policy.entries.length} allowed method/path pairs; ${policy.skipped.length} manifest notes skipped.`)
})
