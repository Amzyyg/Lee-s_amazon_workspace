// Shared reply checks: the reply is accepted only for the exact request that produced it.
export function whitelisted(sort, fields) {
  return sort && fields.includes(sort.field) ? sort : null
}

function sameList(left, right) {
  const a = [...(left || [])].map(String).sort()
  const b = [...(right || [])].map(String).sort()
  return a.length === b.length && a.every((value, index) => value === b[index])
}

/** Echo keys the server does not publish are skipped, never invented; arrays compare as sets of strings. */
export function checkEcho(echo, requested, keys) {
  if (!echo) throw new Error('响应缺少 queryEcho，无法确认是否为当前请求的结果')
  for (const key of keys) {
    if (!(key in echo)) continue
    const want = requested[key]
    const got = echo[key]
    const mismatch = Array.isArray(want) ? !sameList(want, got) : String(want ?? '') !== String(got ?? '')
    if (mismatch) throw new Error(`响应回显与请求不一致（${key}）；未渲染该响应`)
  }
  if (echo.exactIdentity && typeof echo.exactIdentity === 'object' && requested.exactIdentity) {
    for (const [key, value] of Object.entries(requested.exactIdentity)) {
      const got = echo.exactIdentity[key]
      if (got === undefined) continue
      if (String(value ?? '') !== String(got ?? '')) throw new Error(`响应回显的精确身份与请求不一致（${key}）；未渲染该响应`)
    }
  }
}

/** The server column list hides a column only when it speaks the published field vocabulary of that mode. */
export function gatedColumns(list, keys) {
  const listed = (list || []).filter(key => keys.has(key))
  return listed.length ? new Set(listed) : null
}
