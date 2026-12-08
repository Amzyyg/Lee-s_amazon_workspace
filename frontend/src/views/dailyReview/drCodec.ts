// URL state of the Daily Operating Review (same conventions as the diagnostics cockpit): the exact shop identity is
// always written, the default (yesterday) date and the original currency are omitted, the selected ASIN, focused node and
// the exact drill identities (adType + campaign, then group + target family + target) travel as plain ids.
import type { LocationQuery } from 'vue-router'

export interface DrUrlState {
  acct: string
  mkt: string
  end: string
  cur: string
  asin: string
  node: string
  ad: string
  camp: string
  grp: string
  fam: string
  tgt: string
}

/** Workspace part of the URL state (focused node + exact drill identities). */
export type DrRestore = Pick<DrUrlState, 'node' | 'ad' | 'camp' | 'grp' | 'fam' | 'tgt'>

const KEYS: readonly (keyof DrUrlState)[] = ['acct', 'mkt', 'end', 'cur', 'asin', 'node', 'ad', 'camp', 'grp', 'fam', 'tgt']

export function readDrUrl(query: LocationQuery): DrUrlState {
  const out = {} as DrUrlState
  for (const key of KEYS) {
    const value = query[key]
    out[key] = typeof value === 'string' ? value : ''
  }
  return out
}

/** Only non-empty values are written; `cur=original` is the default and omitted. */
export function writeDrUrl(state: Partial<DrUrlState>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of KEYS) {
    const value = state[key]
    if (value === undefined || value === '') continue
    if (key === 'cur' && value === 'original') continue
    out[key] = value
  }
  return out
}
