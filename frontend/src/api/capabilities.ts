// Server-owned capability flags for simulation actions.
import { endpoints } from './endpoints'
import { getJson } from './http'
import { arr, bool, rec, str, strOrNull } from './validate'
import type { Capability } from '../types/common'

export function fetchCapabilities(_params: null, signal: AbortSignal): Promise<Capability[]> {
  return getJson(endpoints.capabilities, { signal }, (raw) => {
    const r = rec(raw, '$')
    return arr(r.capabilities, '$.capabilities', (v, p) => {
      const c = rec(v, p)
      return {
        key: str(c.key, `${p}.key`),
        available: bool(c.available, `${p}.available`),
        unavailableReason: strOrNull(c.unavailableReason, `${p}.unavailableReason`),
      }
    })
  })
}
