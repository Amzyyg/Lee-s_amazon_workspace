let unauthorizedHandler = null
let forbiddenHandler = null

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn
}

export function setForbiddenHandler(fn) {
  forbiddenHandler = fn
}

export class ApiError extends Error {
  constructor(status, detail) {
    super(detail || `请求失败 (${status})`)
    this.status = status
    this.detail = detail || `请求失败 (${status})`
  }
}

export function fmtThousands(val) {
  if (val === null || val === undefined || val === '') return '-'
  const s = String(val)
  const [intPart, fracPart] = s.split('.')
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return fracPart !== undefined ? `${withCommas}.${fracPart}` : withCommas
}

export async function apiRequest(method, path, body, options = {}) {
  const init = {
    method,
    credentials: 'same-origin',
    headers: {}
  }
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }

  const res = await fetch(path, init)
  let data = null
  const text = await res.text()
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { detail: text }
    }
  }

  if (!res.ok) {
    const detail = (data && data.detail) || `请求失败 (${res.status})`
    if (res.status === 401 && !options.skipAuthRedirect && unauthorizedHandler) {
      unauthorizedHandler(detail)
    }
    if (res.status === 403 && !options.skipForbiddenHandler && forbiddenHandler) {
      forbiddenHandler(detail)
    }
    throw new ApiError(res.status, detail)
  }

  return data
}

function buildQuery(params) {
  const sp = new URLSearchParams()
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      sp.set(k, String(v).trim())
    }
  })
  const qs = sp.toString()
  return qs ? `?${qs}` : ''
}

export const api = {
  getSession: () => apiRequest('GET', '/api/session', undefined, { skipAuthRedirect: true }),
  login: (password) => apiRequest('POST', '/api/login', { password }, { skipAuthRedirect: true }),
  logout: () => apiRequest('POST', '/api/logout'),
  unlockAdmin: (password) => apiRequest('POST', '/api/admin/unlock', { password }, { skipAuthRedirect: true }),
  lockAdmin: () => apiRequest('POST', '/api/admin/lock'),
  getGenerator: () => apiRequest('GET', '/api/generator'),
  previewOrder: (draft) => apiRequest('POST', '/api/preview', draft),
  createOrder: (draft) => apiRequest('POST', '/api/orders', draft),
  listOrders: (params) => apiRequest('GET', `/api/orders${buildQuery(params)}`),
  getOrder: (id) => apiRequest('GET', `/api/orders/${id}`),
  deleteOrder: (id) => apiRequest('DELETE', `/api/orders/${id}`),
  orderXlsxUrl: (id) => `/api/orders/${id}/xlsx`,
  listProducts: () => apiRequest('GET', '/api/products'),
  createProduct: (input) => apiRequest('POST', '/api/products', input),
  updateProduct: (id, input) => apiRequest('PUT', `/api/products/${id}`, input),
  deleteProduct: (id) => apiRequest('DELETE', `/api/products/${id}`),
  setProductLicenseFee: (productId, licenseFeeUsd) =>
    apiRequest('PUT', `/api/products/${productId}/license-fee`, { license_fee_usd: licenseFeeUsd }),
  setProductAccessoryPic: (productId, accessoryId, picDataUrl) =>
    apiRequest('PUT', `/api/products/${productId}/accessories/${accessoryId}/pic`, { pic_data_url: picDataUrl }),
  listAccessories: () => apiRequest('GET', '/api/accessories'),
  createAccessory: (input) => apiRequest('POST', '/api/accessories', input),
  updateAccessory: (id, input) => apiRequest('PUT', `/api/accessories/${id}`, input),
  deleteAccessory: (id) => apiRequest('DELETE', `/api/accessories/${id}`),
  getSettings: () => apiRequest('GET', '/api/settings'),
  updateSettings: (input) => apiRequest('PUT', '/api/settings', input)
}
