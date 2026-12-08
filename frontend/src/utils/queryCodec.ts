// URL query read/write helpers for applied query state (Opus-owned URL scheme).
import type { LocationQuery, LocationQueryRaw } from 'vue-router'

function first(q: LocationQuery, key: string): string | null {
  const raw = q[key]
  const value = Array.isArray(raw) ? raw[0] : raw
  return typeof value === 'string' ? value : null
}

export function readString(q: LocationQuery, key: string, fallback = ''): string {
  return first(q, key) ?? fallback
}

export function readNullableString(q: LocationQuery, key: string): string | null {
  const value = first(q, key)
  return value === null || value === '' ? null : value
}

export function readList(q: LocationQuery, key: string): string[] {
  const raw = q[key]
  if (raw === undefined || raw === null) return []
  const list = Array.isArray(raw) ? raw : [raw]
  return list.filter((v): v is string => typeof v === 'string' && v.length > 0)
}

export function readEnum<T extends string>(q: LocationQuery, key: string, allowed: readonly T[], fallback: T): T {
  const value = first(q, key)
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

export function readInt(q: LocationQuery, key: string, fallback: number, min = 1, allowed?: readonly number[]): number {
  const value = first(q, key)
  if (value === null) return fallback
  const n = Number.parseInt(value, 10)
  if (!Number.isFinite(n) || n < min) return fallback
  if (allowed && !allowed.includes(n)) return fallback
  return n
}

export function readBool(q: LocationQuery, key: string, fallback: boolean): boolean {
  const value = first(q, key)
  if (value === '1') return true
  if (value === '0') return false
  return fallback
}

export function writeString(value: string | null, fallback = ''): string | undefined {
  return value === null || value === fallback ? undefined : value
}

export function writeList(values: readonly string[]): string[] | undefined {
  return values.length > 0 ? [...values] : undefined
}

export function writeBool(value: boolean, fallback: boolean): string | undefined {
  return value === fallback ? undefined : value ? '1' : '0'
}

export function writeInt(value: number, fallback: number): string | undefined {
  return value === fallback ? undefined : String(value)
}

/** Drops undefined entries so that defaults never appear in the URL. */
export function compactQuery(query: LocationQueryRaw): LocationQueryRaw {
  const out: LocationQueryRaw = {}
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) out[key] = value
  }
  return out
}
