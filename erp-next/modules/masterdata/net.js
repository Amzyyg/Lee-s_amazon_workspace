// Narrow HTTP layer of the master-data group.
// - Plain JSON reads go through the injected `read(path, payloadOrNull, signal)` (GET when null, POST otherwise).
// - Writes (PUT/PATCH/DELETE/POST bodies), multipart uploads and binary downloads use the narrow helpers below.
//   They call the injected transport object when the shell provides one; otherwise a same-origin fetch limited to the
//   exact endpoints this group documents (see endpoints.json). Never a generic pass-through.

export class ApiFailure extends Error {
  constructor(kind, message, extra = {}) {
    super(message)
    this.name = 'ApiFailure'
    this.kind = kind
    this.status = extra.status ?? null
    this.code = extra.code ?? null
    this.detail = extra.detail ?? null
    this.context = extra.context ?? null
    this.reason = extra.reason ?? null
    this.outcomeUnknown = extra.outcomeUnknown === true
  }
}

const encodeQuery = params => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === null || value === undefined || value === '') continue
    if (Array.isArray(value)) { for (const item of value) search.append(key, String(item)) } else search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

const failureFromBody = (status, text) => {
  let body = null
  try { body = text ? JSON.parse(text) : null } catch { body = null }
  const code = body?.blockCode ?? body?.code ?? body?.title ?? null
  const detail = body?.detail ?? body?.message ?? (typeof body === 'string' ? body : null)
  const context = body?.context ?? null
  const kind = status === 503 ? 'unavailable' : 'http'
  return new ApiFailure(kind, `${status}${code ? ` ${code}` : ''}`, { status, code, detail, context, reason: body?.detail ?? null })
}

const readFailure = error => {
  if (error instanceof ApiFailure) return error
  if (error?.name === 'AbortError') return new ApiFailure('aborted', '已取消')
  const status = typeof error?.status === 'number' ? error.status : null
  if (status !== null) return new ApiFailure(status === 503 ? 'unavailable' : 'http', error.message, { status, code: error.code ?? null, detail: error.detail ?? null, context: error.context ?? null })
  return new ApiFailure('network', error instanceof Error ? error.message : '读取失败', { detail: '请求未确认完成' })
}

export function createClient(read, transport = null) {
  const raw = typeof transport?.request === 'function' ? transport.request.bind(transport) : null
  const fetchImpl = typeof transport?.fetch === 'function' ? transport.fetch : globalThis.fetch?.bind(globalThis)

  /** GET (params) or POST (payload) JSON through the shell-provided reader. */
  async function readJson(path, params = null, signal = undefined) {
    const url = path + (params ? encodeQuery(params) : '')
    try {
      return await read(url, null, signal)
    } catch (error) {
      throw readFailure(error)
    }
  }

  async function postJson(path, payload, signal = undefined) {
    try {
      return await read(path, payload, signal)
    } catch (error) {
      throw readFailure(error)
    }
  }

  /**
   * One explicit write / upload / download. `responseType` is 'json' (default) or 'blob'.
   * A timeout never proves the server did not apply a write: the caller must not replay it.
   */
  async function request(method, path, { body = undefined, form = null, signal = undefined, timeoutMs = 90_000, responseType = 'json', query = null } = {}) {
    const url = path + (query ? encodeQuery(query) : '')
    if (raw !== null) return raw({ method, path: url, body, form, signal, timeoutMs, responseType })
    if (typeof fetchImpl !== 'function') throw new ApiFailure('network', '写入通道未接入', { detail: '宿主未提供 transport.request 或 fetch' })
    const controller = new AbortController()
    let timedOut = false
    const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs) : null
    const onAbort = () => controller.abort()
    if (signal) {
      if (signal.aborted) controller.abort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }
    try {
      const init = { method, credentials: 'same-origin', signal: controller.signal, headers: {} }
      if (form !== null) init.body = form
      else if (body !== undefined) { init.body = JSON.stringify(body); init.headers['Content-Type'] = 'application/json' }
      const response = await fetchImpl(url, init)
      if (response.status === 204) return responseType === 'blob' ? { blob: null, filename: null, contentType: null } : null
      if (!response.ok) throw failureFromBody(response.status, await response.text())
      if (responseType === 'blob') {
        const disposition = response.headers?.get?.('content-disposition') ?? null
        const match = disposition === null ? null : /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(disposition)
        let filename = null
        if (match) { try { filename = decodeURIComponent(match[1] ?? match[2]) } catch { filename = match[1] ?? match[2] } }
        return { blob: await response.blob(), filename, contentType: response.headers?.get?.('content-type') ?? null }
      }
      const text = await response.text()
      try {
        return text ? JSON.parse(text) : null
      } catch {
        throw new ApiFailure('invalid', '响应无法解析', { status: response.status, detail: text.slice(0, 200) })
      }
    } catch (error) {
      if (error instanceof ApiFailure) throw error
      if (timedOut) throw new ApiFailure('timeout', '请求超时，结果未知', { outcomeUnknown: true })
      if (error?.name === 'AbortError') throw new ApiFailure('aborted', '已取消')
      throw new ApiFailure('network', '网络请求失败，结果未知', { outcomeUnknown: true, detail: error instanceof Error ? error.message : null })
    } finally {
      if (timer !== null) clearTimeout(timer)
      signal?.removeEventListener?.('abort', onAbort)
    }
  }

  return {
    readJson,
    postJson,
    write: (method, path, options) => request(method, path, options),
    download: (path, options) => request('GET', path, { ...options, responseType: 'blob', timeoutMs: options?.timeoutMs ?? 300_000 }),
    upload: (path, form, options) => request('POST', path, { ...options, form, timeoutMs: options?.timeoutMs ?? 300_000 }),
  }
}

export const encodeQueryString = encodeQuery