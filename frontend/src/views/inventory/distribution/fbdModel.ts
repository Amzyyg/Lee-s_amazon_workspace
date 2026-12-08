// Pure helpers of the FBA distribution tab: URL state (own `b.` key space, so the three existing tabs keep theirs),
// scope selection among the server's exact sourceAccount + warehouse pools, the snapshot hold-back rule, and display
// grouping. No quantity is computed here: totals, country shares and reconciliation always come from the server.
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import { scopeId } from '../../../api/fbaDistribution'
import {
  FBD_DEFAULT_PAGE_SIZE,
  FBD_PAGE_SIZES,
  FBD_TEXT_MAX,
  type FbdCountry,
  type FbdListQuery,
  type FbdMovementEvidence,
  type FbdProduct,
  type FbdScope,
} from '../../../types/fbaDistribution'

export const FBD_URL_KEYS = ['b.acct', 'b.wh', 'b.q', 'b.page', 'b.size', 'b.row'] as const

export interface FbdUrlState {
  acct: string
  wh: string
  text: string
  page: number
  pageSize: number
  /** Opaque product key of the open detail ('' = none). */
  row: string
}

function single(query: LocationQuery, key: string): string {
  const value = query[key]
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' ? first : ''
}

export function readFbdUrl(query: LocationQuery): FbdUrlState {
  const page = Number(single(query, 'b.page'))
  const size = Number(single(query, 'b.size'))
  return {
    acct: single(query, 'b.acct'),
    wh: single(query, 'b.wh'),
    text: single(query, 'b.q').slice(0, FBD_TEXT_MAX),
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    pageSize: FBD_PAGE_SIZES.includes(size) ? size : FBD_DEFAULT_PAGE_SIZE,
    row: single(query, 'b.row'),
  }
}

/** The other tabs' keys are kept unchanged; defaults (page 1, size 50, empty text/row) are omitted. */
export function writeFbdUrl(current: LocationQuery, state: FbdUrlState): LocationQueryRaw {
  const out: LocationQueryRaw = {}
  for (const [key, value] of Object.entries(current)) if (!(FBD_URL_KEYS as readonly string[]).includes(key)) out[key] = value
  if (state.acct !== '') out['b.acct'] = state.acct
  if (state.wh !== '') out['b.wh'] = state.wh
  if (state.text.trim() !== '') out['b.q'] = state.text.trim()
  if (state.page > 1) out['b.page'] = String(state.page)
  if (state.pageSize !== FBD_DEFAULT_PAGE_SIZE) out['b.size'] = String(state.pageSize)
  if (state.row !== '') out['b.row'] = state.row
  return out
}

/** The URL pool when the server lists it, else the first listed pool; `missing` reports an unknown URL pool. */
export function pickScope(scopes: readonly FbdScope[], acct: string, wh: string): { scope: FbdScope | null; missing: boolean } {
  const wanted = scopes.find((scope) => scope.sourceAccount === acct && scope.warehouseId === wh) ?? null
  const asked = acct !== '' || wh !== ''
  return { scope: wanted ?? scopes[0] ?? null, missing: asked && wanted === null }
}

/** Identity of a list request without its page: pages of one key must come from ONE snapshot. */
export function listScopeKey(query: FbdListQuery): string {
  return JSON.stringify([scopeId(query), query.text.trim(), query.pageSize])
}

/**
 * Whether a list reply may replace the shown one. A different search/pool/page size, the same snapshot, or an explicit
 * reload from page 1 is accepted; another page of the same search on a NEW snapshot is held back (a refresh is needed),
 * so rows of two snapshots are never mixed.
 */
export function acceptListReply(shown: { key: string; version: string } | null, next: { key: string; version: string }, explicit: boolean): boolean {
  if (shown === null || explicit) return true
  return shown.key !== next.key || shown.version === next.version
}

export function scopeLabel(scope: FbdScope): string {
  return scope.warehouseName ? `${scope.sourceAccount} · ${scope.warehouseName}` : `${scope.sourceAccount} · ${scope.warehouseId}`
}

const percent = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** A server share as a percentage; null stays null (no share is shown). */
export function shareText(value: number | null): string | null {
  return value === null || !Number.isFinite(value) ? null : `${percent.format(value * 100)}%`
}

/** Bar width for a server share (display only, clamped). */
export function shareWidth(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '0%' : `${Math.max(0, Math.min(1, value)) * 100}%`
}

/** A decimal string that is exactly zero (a real reported 0; never used for null). */
export function isZeroText(value: string): boolean {
  return /^-?0+(\.0+)?$/.test(value)
}

/** Storage countries that always get their own column, in this order. */
export const FBD_CORE_COUNTRIES: readonly string[] = ['DE', 'FR', 'IT', 'ES']

/**
 * Country columns of the product list: the fixed core countries first (stable even when absent on this page), then every
 * other country actually present in the rows (alphabetical, e.g. PL/UK), and the unspecified (null) bucket last when present.
 * Codes are used exactly as published; nothing is renamed, merged or invented.
 */
export function countryColumns(rows: readonly Pick<FbdProduct, 'countries'>[]): Array<string | null> {
  const present = new Set<string>()
  let unspecified = false
  for (const row of rows) for (const entry of row.countries) {
    if (entry.country === null) unspecified = true
    else present.add(entry.country)
  }
  const others = [...present].filter((code) => !FBD_CORE_COUNTRIES.includes(code)).sort()
  return [...FBD_CORE_COUNTRIES, ...others, ...(unspecified ? [null] : [])]
}

/** The server's entry of one storage country of a product, or null when the server published none (no quantity is made up). */
export function countryEntry(row: Pick<FbdProduct, 'countries'>, code: string | null): FbdCountry | null {
  return row.countries.find((entry) => entry.country === code) ?? null
}

/** True when the newest movement day is after the confirmed day (those movements are NOT in the main numbers). */
export function hasNewerMovements(scope: Pick<FbdScope, 'reportDate' | 'latestMovementDate'>): boolean {
  return scope.reportDate !== null && scope.latestMovementDate !== null && scope.latestMovementDate > scope.reportDate
}

export function splitMovements(rows: readonly FbdMovementEvidence[]): { snapshotDay: FbdMovementEvidence[]; afterSnapshot: FbdMovementEvidence[] } {
  return { snapshotDay: rows.filter((row) => row.period === 'snapshotDay'), afterSnapshot: rows.filter((row) => row.period === 'afterSnapshot') }
}

/** Display order of the ledger flow columns; any other server key is appended in its own order. */
export const FBD_FLOW_ORDER: readonly string[] = [
  'receipts', 'customerShipments', 'customerReturns', 'vendorReturns', 'warehouseTransfers', 'found', 'lost', 'damaged',
  'disposed', 'otherEvents', 'unknownEvents',
]

export function flowKeys(flows: Readonly<Record<string, string | null>>): string[] {
  const known = FBD_FLOW_ORDER.filter((key) => Object.prototype.hasOwnProperty.call(flows, key))
  const extra = Object.keys(flows).filter((key) => !FBD_FLOW_ORDER.includes(key))
  return [...known, ...extra]
}
