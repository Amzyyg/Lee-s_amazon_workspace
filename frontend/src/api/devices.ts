// Signed-in administrator device sessions (/api/auth/devices, backend/Modules/AdminAuthQueries.cs).
// Uses the shared HTTP adapter so a 401 loginRequired triggers the existing session invalidation (authEvents -> /login).
import { getJson, postJson } from './http'
import { arr, bool, rec, str, ValidationError } from './validate'

export interface AuthDeviceSession {
  id: string
  device: string
  createdAt: string
  expiresAt: string
  current: boolean
}

const DEVICES_TIMEOUT_MS = 15_000

function isoTimestamp(value: unknown, path: string): string {
  const text = str(value, path)
  if (Number.isNaN(Date.parse(text))) throw new ValidationError(path, 'ISO timestamp')
  return text
}

export function parseAuthDevice(raw: unknown, path: string): AuthDeviceSession {
  const r = rec(raw, path)
  const id = str(r.id, `${path}.id`)
  if (!id) throw new ValidationError(`${path}.id`, 'non-empty string')
  return {
    id,
    device: str(r.device, `${path}.device`),
    createdAt: isoTimestamp(r.createdAt, `${path}.createdAt`),
    expiresAt: isoTimestamp(r.expiresAt, `${path}.expiresAt`),
    current: bool(r.current, `${path}.current`),
  }
}

export function parseAuthDevicesResponse(raw: unknown): AuthDeviceSession[] {
  const r = rec(raw, '$')
  return arr(r.devices, '$.devices', parseAuthDevice)
}

function parseRevokeResponse(raw: unknown): void {
  const r = rec(raw, '$')
  if (r.ok !== true) throw new ValidationError('$.ok', 'true')
}

export function fetchAuthDevices(signal: AbortSignal): Promise<AuthDeviceSession[]> {
  return getJson('/auth/devices', { signal, timeoutMs: DEVICES_TIMEOUT_MS }, parseAuthDevicesResponse)
}

export function revokeAuthDevice(id: string, signal: AbortSignal): Promise<void> {
  return postJson(`/auth/devices/${encodeURIComponent(id)}/revoke`, { signal, timeoutMs: DEVICES_TIMEOUT_MS }, parseRevokeResponse)
}
