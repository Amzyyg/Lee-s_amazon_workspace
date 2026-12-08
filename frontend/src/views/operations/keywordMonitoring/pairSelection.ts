// ASIN x keyword collection matrix of the keyword monitoring settings. Pure selection logic, no request or DOM.
// Identity follows the API: ASIN trimmed + upper-cased, keyword trimmed and compared case-insensitively.
// A combination is on only when it is in the selection; every new combination is therefore off by default.
import type { PairRef } from '../../../api/keywordMonitoring'

const asinKey = (asin: string) => asin.trim().toUpperCase()
const keywordKey = (keyword: string) => keyword.trim().toUpperCase()
export const pairKey = (asin: string, keyword: string) => `${asinKey(asin)}\u0000${keywordKey(keyword)}`

/** One keyword per line, trimmed, empty lines dropped, case-insensitive duplicates dropped (first spelling wins). */
export function normalizeKeywords(text: string): string[] {
  const seen = new Set<string>()
  const keywords: string[] = []
  for (const line of text.split(/\r?\n/).map(entry => entry.trim()).filter(Boolean)) {
    const key = keywordKey(line)
    if (!seen.has(key)) { seen.add(key); keywords.push(line) }
  }
  return keywords
}

export const selectionFromPairs = (pairs: readonly PairRef[]): Set<string> => new Set(pairs.map(pair => pairKey(pair.asin, pair.keyword)))

/** Returns a new selection; the input is never mutated. */
export function setPair(selected: ReadonlySet<string>, asin: string, keyword: string, on: boolean): Set<string> {
  const next = new Set(selected)
  if (on) next.add(pairKey(asin, keyword))
  else next.delete(pairKey(asin, keyword))
  return next
}

export interface PairCell {
  keyword: string
  enabled: boolean
}
export interface PairRow {
  asin: string
  cells: PairCell[]
}

/** ASIN rows x keyword columns. Selections whose ASIN or keyword is no longer listed are simply not part of the matrix. */
export function pairRows(asins: readonly string[], keywords: readonly string[], selected: ReadonlySet<string>): PairRow[] {
  return asins.map(asin => ({ asin, cells: keywords.map(keyword => ({ keyword, enabled: selected.has(pairKey(asin, keyword)) })) }))
}

/** The enabledPairs to submit: only combinations present in the current lists, in matrix order. */
export function selectedPairs(asins: readonly string[], keywords: readonly string[], selected: ReadonlySet<string>): PairRef[] {
  return asins.flatMap(asin => keywords.filter(keyword => selected.has(pairKey(asin, keyword))).map(keyword => ({ asin, keyword })))
}

export function pairCounts(asins: readonly string[], keywords: readonly string[], selected: ReadonlySet<string>): { selected: number; total: number } {
  return { selected: selectedPairs(asins, keywords, selected).length, total: asins.length * keywords.length }
}

// ---------------------------------------------------------------- bulk draft changes (row / column / everything)
// All of these touch ONLY combinations of the lists passed in (the current draft lists). Entries for ASINs or keywords that are not
// listed right now are kept untouched, so editing the text boxes never loses them. They return a new Set and never call the server.
export type LineState = 'none' | 'some' | 'all'

function lineState(selected: ReadonlySet<string>, pairs: readonly PairRef[]): LineState {
  if (!pairs.length) return 'none'
  const on = pairs.filter(pair => selected.has(pairKey(pair.asin, pair.keyword))).length
  return on === 0 ? 'none' : on === pairs.length ? 'all' : 'some'
}

function setPairs(selected: ReadonlySet<string>, pairs: readonly PairRef[], on: boolean): Set<string> {
  const next = new Set(selected)
  for (const pair of pairs) {
    if (on) next.add(pairKey(pair.asin, pair.keyword))
    else next.delete(pairKey(pair.asin, pair.keyword))
  }
  return next
}

const rowPairs = (asin: string, keywords: readonly string[]): PairRef[] => keywords.map(keyword => ({ asin, keyword }))
const columnPairs = (keyword: string, asins: readonly string[]): PairRef[] => asins.map(asin => ({ asin, keyword }))
const allPairs = (asins: readonly string[], keywords: readonly string[]): PairRef[] => asins.flatMap(asin => rowPairs(asin, keywords))

export const rowState = (selected: ReadonlySet<string>, asin: string, keywords: readonly string[]): LineState => lineState(selected, rowPairs(asin, keywords))
export const columnState = (selected: ReadonlySet<string>, keyword: string, asins: readonly string[]): LineState => lineState(selected, columnPairs(keyword, asins))
export const allState = (selected: ReadonlySet<string>, asins: readonly string[], keywords: readonly string[]): LineState => lineState(selected, allPairs(asins, keywords))

/** A row/column toggle: fully selected -> deselect; none or partial -> select the rest. */
export const toggleTarget = (state: LineState): boolean => state !== 'all'

export const setRow = (selected: ReadonlySet<string>, asin: string, keywords: readonly string[], on: boolean): Set<string> => setPairs(selected, rowPairs(asin, keywords), on)
export const setColumn = (selected: ReadonlySet<string>, keyword: string, asins: readonly string[], on: boolean): Set<string> => setPairs(selected, columnPairs(keyword, asins), on)
export const setAll = (selected: ReadonlySet<string>, asins: readonly string[], keywords: readonly string[], on: boolean): Set<string> => setPairs(selected, allPairs(asins, keywords), on)