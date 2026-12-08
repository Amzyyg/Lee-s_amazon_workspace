// Transport of the admin group. The shell's `read(path, payloadOrNull, signal)` is used for every GET and for POST
// reads (GET when the payload is null, POST otherwise). The helpers below exist only for the calls that need exactly
// one thing `read` cannot express, and each one is listed in endpoints.json with its transport requirement:
//   - send/put/patch/del  : PUT, PATCH and DELETE with a JSON body (service + model + agent writes);
//   - streamNdjson        : NDJSON streaming, not buffered, abortable (Agent chat);
//   - timeouts            : a bounded client timeout per call site (collection start, model sync, agent test/stream).
// Nothing here reads or writes browser storage, and no request carries a secret that the user did not type.
export class HttpError extends Error {
  constructor(message, { status = null, code = null, reason = null, detail = null, aborted = false, timedOut = false } = {}) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
    this.reason = reason
    this.detail = detail
    this.aborted = aborted
    this.timedOut = timedOut
  }
}

export const timeouts = { collectionStart: 15000, modelSync: 60000, automationRun: 60000, agentTest: 120000, agentDiscover: 60000, agentBusiness: 30000, agentResearch: 30000, agentResearchAttach: 40000, agentStop: 15000, agentKnowledge: 30000 }

/** Query string for a GET; null/undefined/'' are omitted, arrays repeat the key. */
export function query(params) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params || {})) {
    if (value === null || value === undefined || value === '') continue
    if (Array.isArray(value)) { for (const item of value) if (item !== null && item !== undefined && item !== '') search.append(key, String(item)) }
    else search.append(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

function link(outer, timeoutMs) {
  const controller = new AbortController()
  let timedOut = false
  const forward = () => controller.abort()
  if (outer.aborted) controller.abort()
  else outer.addEventListener('abort', forward, { once: true })
  const timer = timeoutMs ? setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs) : null
  return { signal: controller.signal, timedOut: () => timedOut, dispose: () => { outer.removeEventListener('abort', forward); if (timer !== null) clearTimeout(timer) } }
}

async function safeJson(response) {
  try { return await response.json() } catch { return null }
}

function problemOf(body, status) {
  const record = body !== null && typeof body === 'object' ? body : {}
  const reason = typeof record.reason === 'string' ? record.reason
    : typeof record.unavailableReason === 'string' ? record.unavailableReason
      : typeof record.title === 'string' ? record.title
        : typeof record.message === 'string' ? record.message : null
  const code = typeof record.code === 'string' ? record.code : typeof record.blockCode === 'string' ? record.blockCode : null
  const detail = typeof record.detail === 'string' ? record.detail : null
  return new HttpError(`HTTP ${status}${reason ? `：${reason}` : ''}`, { status, code, reason, detail })
}

/**
 * One JSON request. Resolves with the parsed body (null for an empty 2xx body). Never retried: a write outcome that is
 * unknown (network/timeout/abort) is reported as unknown, never as a failure that the page resubmits.
 */
export async function send(method, path, body, signal, timeoutMs) {
  const linked = link(signal, timeoutMs)
  let response
  try {
    const headers = { Accept: 'application/json' }
    if (body !== undefined && body !== null) headers['Content-Type'] = 'application/json'
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined || body === null ? undefined : JSON.stringify(body),
      signal: linked.signal,
      credentials: 'same-origin',
    })
  } catch (caught) {
    linked.dispose()
    if (signal.aborted) throw new HttpError('请求已取消', { aborted: true })
    if (linked.timedOut()) throw new HttpError('请求超时，结果未知', { timedOut: true })
    throw new HttpError(caught instanceof Error ? caught.message : '网络错误')
  }
  try {
    if (!response.ok) throw problemOf(await safeJson(response), response.status)
    if (response.status === 204) return null
    const raw = await safeJson(response)
    return raw
  } finally {
    linked.dispose()
  }
}

export const put = (path, body, signal, timeoutMs) => send('PUT', path, body, signal, timeoutMs)
export const post = (path, body, signal, timeoutMs) => send('POST', path, body, signal, timeoutMs)
export const patch = (path, body, signal, timeoutMs) => send('PATCH', path, body, signal, timeoutMs)
export const del = (path, body, signal, timeoutMs) => send('DELETE', path, body, signal, timeoutMs)

/** Incremental NDJSON line splitter: a frame may be split across chunks and one chunk may hold several frames. */
export class Lines {
  constructor() { this.buffer = '' }
  push(text) {
    this.buffer += text
    const parts = this.buffer.split('\n')
    this.buffer = parts.pop() ?? ''
    return parts.map((line) => line.replace(/\r$/, '')).filter((line) => line.trim() !== '')
  }
  flush() {
    const rest = this.buffer.replace(/\r$/, '')
    this.buffer = ''
    return rest.trim() === '' ? [] : [rest]
  }
}

/**
 * Streams an NDJSON response in order. `decode(line)` validates/parses one frame (it throws on a protocol breach, which
 * is surfaced instead of being skipped). Closing the signal cancels the server run; no automatic retry.
 */
export async function streamNdjson(path, body, signal, decode, onFrame) {
  let response
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { Accept: 'application/x-ndjson', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
      credentials: 'same-origin',
    })
  } catch (caught) {
    if (signal.aborted) throw new HttpError('请求已取消', { aborted: true })
    throw new HttpError(caught instanceof Error ? caught.message : '网络错误')
  }
  if (!response.ok) throw problemOf(await safeJson(response), response.status)
  const contentType = response.headers.get('Content-Type') ?? ''
  if (response.body === null || !contentType.toLowerCase().includes('ndjson')) {
    // e.g. a proxy that does not stream and answered with HTML or plain JSON: never treated as a valid stream.
    try { await response.body?.cancel() } catch { /* already closed */ }
    throw new HttpError('响应不是 NDJSON 流（代理可能未启用流式转发）', { status: response.status })
  }
  const reader = response.body.getReader()
  const text = new TextDecoder('utf-8')
  const lines = new Lines()
  const emit = (line) => { if (!signal.aborted) onFrame(decode(line)) }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      for (const line of lines.push(text.decode(value, { stream: true }))) emit(line)
    }
    for (const line of [...lines.push(text.decode()), ...lines.flush()]) emit(line)
  } catch (caught) {
    if (signal.aborted) throw new HttpError('请求已取消', { aborted: true })
    if (caught instanceof HttpError) throw caught
    throw new HttpError(caught instanceof Error ? caught.message : '流被中断')
  } finally {
    try { await reader.cancel() } catch { /* already closed */ }
  }
}

/** Reads a picked image file as raw base64 (no data-URL prefix) and enforces the contract MIME + size bound. */
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp']
export const imageMaxBytes = 5 * 1024 * 1024
export async function readImage(file) {
  if (!imageTypes.includes(file.type)) return { error: `图片类型不受支持：${file.type || '未提供'}（仅 png/jpeg/webp）` }
  if (file.size > imageMaxBytes) return { error: `图片过大：${Math.round(file.size / 1024)}KB（上限 5MB）` }
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index])
  return { image: { name: file.name, mimeType: file.type, data: btoa(binary) } }
}
