// Runtime validation helpers (Opus-owned helpers; implementers extend).
// A validator throws ValidationError; http.ts turns it into ApiError("invalid").
import type {
  BaselineState,
  ComparisonMap,
  ComparisonMeta,
  ComparisonValue,
  Completeness,
  Coverage,
  CurrencyTotals,
  DateRange,
  ItemEnvelope,
  ListEnvelope,
  MetricMap,
  MetricState,
  MetricValue,
  Option,
  OptionSet,
  ResponseMeta,
  SourceCoverage,
} from '../types/common'

export class ValidationError extends Error {
  constructor(path: string, expected: string) {
    super(`Invalid response at ${path}: expected ${expected}`)
    this.name = 'ValidationError'
  }
}

export type Rec = Record<string, unknown>
export type Parser<T> = (raw: unknown, path: string) => T

export function isRecord(value: unknown): value is Rec {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function rec(value: unknown, path: string): Rec {
  if (!isRecord(value)) throw new ValidationError(path, 'object')
  return value
}

export function str(value: unknown, path: string): string {
  if (typeof value !== 'string') throw new ValidationError(path, 'string')
  return value
}

export function strOrNull(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null
  return str(value, path)
}

/** Decimal strings must be strings matching a signed decimal. */
export function decOrNull(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null
  const text = str(value, path)
  if (!/^-?\d+(\.\d+)?$/.test(text)) throw new ValidationError(path, 'decimal string')
  return text
}

export function int(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new ValidationError(path, 'integer')
  return value
}

export function intOrNull(value: unknown, path: string): number | null {
  if (value === null || value === undefined) return null
  return int(value, path)
}

export function bool(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new ValidationError(path, 'boolean')
  return value
}

export function oneOf<T extends string>(value: unknown, path: string, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ValidationError(path, `one of ${allowed.join('|')}`)
  }
  return value as T
}

export function arr<T>(value: unknown, path: string, item: Parser<T>): T[] {
  if (!Array.isArray(value)) throw new ValidationError(path, 'array')
  return value.map((entry, index) => item(entry, `${path}[${index}]`))
}

export function strArr(value: unknown, path: string): string[] {
  return arr(value, path, str)
}

export function nullable<T>(value: unknown, path: string, parser: Parser<T>): T | null {
  if (value === null || value === undefined) return null
  return parser(value, path)
}

export function strRecord(value: unknown, path: string): Record<string, string | null> {
  const source = rec(value, path)
  const out: Record<string, string | null> = {}
  for (const [key, entry] of Object.entries(source)) out[key] = strOrNull(entry, `${path}.${key}`)
  return out
}

const COMPLETENESS: readonly Completeness[] = ['complete', 'partial', 'unavailable']
const METRIC_STATES: readonly MetricState[] = ['present', 'missing', 'zero', 'unknown']
const BASELINE_STATES: readonly BaselineState[] = ['present', 'missing', 'zero']

export const parseDateRange: Parser<DateRange> = (raw, path) => {
  const r = rec(raw, path)
  return { start: str(r.start, `${path}.start`), end: str(r.end, `${path}.end`) }
}

export const parseSourceCoverage: Parser<SourceCoverage> = (raw, path) => {
  const r = rec(raw, path)
  return {
    source: str(r.source, `${path}.source`),
    coveredDays: intOrNull(r.coveredDays, `${path}.coveredDays`),
    expectedDays: intOrNull(r.expectedDays, `${path}.expectedDays`),
    missingDates: r.missingDates === undefined ? [] : strArr(r.missingDates, `${path}.missingDates`),
    asOf: strOrNull(r.asOf, `${path}.asOf`),
    note: strOrNull(r.note, `${path}.note`),
  }
}

export const parseCoverage: Parser<Coverage> = (raw, path) => {
  const r = rec(raw, path)
  return {
    expected: nullable(r.expected, `${path}.expected`, parseDateRange),
    coveredDays: intOrNull(r.coveredDays, `${path}.coveredDays`),
    expectedDays: intOrNull(r.expectedDays, `${path}.expectedDays`),
    missingDates: r.missingDates === undefined ? [] : strArr(r.missingDates, `${path}.missingDates`),
    sources: r.sources === undefined ? [] : arr(r.sources, `${path}.sources`, parseSourceCoverage),
  }
}

export function parseMeta(r: Rec, path: string): ResponseMeta {
  return {
    source: str(r.source, `${path}.source`),
    asOf: strOrNull(r.asOf, `${path}.asOf`),
    grain: str(r.grain, `${path}.grain`),
    currency: strOrNull(r.currency, `${path}.currency`),
    completeness: oneOf(r.completeness, `${path}.completeness`, COMPLETENESS),
    coverage: nullable(r.coverage, `${path}.coverage`, parseCoverage),
    warnings: r.warnings === undefined ? [] : strArr(r.warnings, `${path}.warnings`),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

function isZeroDecimal(value: string): boolean {
  return /^-?0+(\.0+)?$/.test(value)
}

/**
 * A metric value must be internally consistent so that missing never turns into zero (AC-XC-03):
 * present and zero carry a value (zero must be numerically zero); missing and unknown carry none.
 */
export const parseMetricValue: Parser<MetricValue> = (raw, path) => {
  const r = rec(raw, path)
  const value = decOrNull(r.value, `${path}.value`)
  const state = oneOf(r.state, `${path}.state`, METRIC_STATES)
  if ((state === 'present' || state === 'zero') && value === null) {
    throw new ValidationError(`${path}.value`, `decimal string when state is ${state}`)
  }
  if (state === 'zero' && value !== null && !isZeroDecimal(value)) {
    throw new ValidationError(`${path}.value`, 'zero when state is zero')
  }
  if ((state === 'missing' || state === 'unknown') && value !== null) {
    throw new ValidationError(`${path}.value`, `null when state is ${state}`)
  }
  return { value, state }
}

export function parseMetricMap<K extends string>(raw: unknown, path: string, keys: readonly K[]): MetricMap<K> {
  const r = rec(raw, path)
  const out: MetricMap<K> = {}
  for (const key of keys) {
    if (r[key] !== undefined) out[key] = parseMetricValue(r[key], `${path}.${key}`)
  }
  return out
}

/**
 * Baseline rules (AC-ADV-17): a missing baseline has no previous value and no change figures;
 * a zero baseline has a numerically zero previous value and no relative change.
 */
export const parseComparisonValue: Parser<ComparisonValue> = (raw, path) => {
  const r = rec(raw, path)
  const out: ComparisonValue = {
    current: decOrNull(r.current, `${path}.current`),
    previous: decOrNull(r.previous, `${path}.previous`),
    baselineState: oneOf(r.baselineState, `${path}.baselineState`, BASELINE_STATES),
    absoluteChange: decOrNull(r.absoluteChange, `${path}.absoluteChange`),
    relativeChange: decOrNull(r.relativeChange, `${path}.relativeChange`),
  }
  if (out.baselineState === 'missing') {
    if (out.previous !== null || out.absoluteChange !== null || out.relativeChange !== null) {
      throw new ValidationError(path, 'no previous value or change figures when the baseline is missing')
    }
  } else if (out.baselineState === 'zero') {
    if (out.previous === null || !isZeroDecimal(out.previous)) {
      throw new ValidationError(`${path}.previous`, 'zero when the baseline state is zero')
    }
    if (out.relativeChange !== null) throw new ValidationError(`${path}.relativeChange`, 'null when the baseline is zero')
  } else if (out.previous === null) {
    throw new ValidationError(`${path}.previous`, 'decimal string when the baseline is present')
  }
  if (out.current === null && out.absoluteChange !== null) {
    throw new ValidationError(`${path}.absoluteChange`, 'null when the current value is missing')
  }
  return out
}

export function parseComparisonMap<K extends string>(raw: unknown, path: string, keys: readonly K[]): ComparisonMap<K> | null {
  if (raw === null || raw === undefined) return null
  const r = rec(raw, path)
  const out: ComparisonMap<K> = {}
  for (const key of keys) {
    if (r[key] !== undefined) out[key] = parseComparisonValue(r[key], `${path}.${key}`)
  }
  return out
}

export const parseComparisonMeta: Parser<ComparisonMeta> = (raw, path) => {
  const r = rec(raw, path)
  return {
    enabled: bool(r.enabled, `${path}.enabled`),
    currentPeriod: nullable(r.currentPeriod, `${path}.currentPeriod`, parseDateRange),
    previousPeriod: nullable(r.previousPeriod, `${path}.previousPeriod`, parseDateRange),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

export function parseCurrencyTotals<K extends string>(raw: unknown, path: string, keys: readonly K[]): CurrencyTotals<K>[] {
  return arr(raw, path, (entry, p) => {
    const r = rec(entry, p)
    return {
      currency: strOrNull(r.currency, `${p}.currency`),
      metrics: parseMetricMap(r.metrics, `${p}.metrics`, keys),
      comparison: parseComparisonMap(r.comparison, `${p}.comparison`, keys),
    }
  })
}

export const parseOption: Parser<Option> = (raw, path) => {
  const r = rec(raw, path)
  return { id: str(r.id, `${path}.id`), label: str(r.label, `${path}.label`), source: str(r.source, `${path}.source`) }
}

export const parseOptionSet: Parser<OptionSet> = (raw, path) => {
  const r = rec(raw, path)
  return {
    state: oneOf(r.state, `${path}.state`, ['available', 'empty', 'unavailable'] as const),
    options: r.options === undefined ? [] : arr(r.options, `${path}.options`, parseOption),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

export function parseListEnvelope<Row, Query, Totals = null>(
  raw: unknown,
  parseRow: Parser<Row>,
  parseQuery: Parser<Query>,
  parseTotals?: Parser<Totals>,
): ListEnvelope<Row, Query, Totals> {
  const r = rec(raw, '$')
  const count = intOrNull(r.count, '$.count')
  if (count !== null && count < 0) throw new ValidationError('$.count', 'non-negative integer')
  const page = int(r.page, '$.page')
  const pageSize = int(r.pageSize, '$.pageSize')
  if (page < 1) throw new ValidationError('$.page', 'integer >= 1')
  if (pageSize < 1) throw new ValidationError('$.pageSize', 'integer >= 1')
  return {
    ...parseMeta(r, '$'),
    rows: arr(r.rows, '$.rows', parseRow),
    count,
    page,
    pageSize,
    totals: parseTotals ? nullable(r.totals, '$.totals', parseTotals) : null,
    comparison: nullable(r.comparison, '$.comparison', parseComparisonMeta),
    queryEcho: parseQuery(r.queryEcho, '$.queryEcho'),
  }
}

export function parseItemEnvelope<Item, Query>(raw: unknown, parseItem: Parser<Item>, parseQuery: Parser<Query>): ItemEnvelope<Item, Query> {
  const r = rec(raw, '$')
  return {
    ...parseMeta(r, '$'),
    item: nullable(r.item, '$.item', parseItem),
    comparison: nullable(r.comparison, '$.comparison', parseComparisonMeta),
    queryEcho: parseQuery(r.queryEcho, '$.queryEcho'),
  }
}

type ValueKind = 'null' | 'array' | 'object' | 'string' | 'number' | 'boolean'

function kindOf(value: unknown): ValueKind {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  const type = typeof value
  if (type === 'string' || type === 'number' || type === 'boolean') return type
  return 'object'
}

/** Empty request values (no filter) may be omitted by the server; they are restored as the same empty value. */
function emptyEquivalent(value: unknown): { empty: boolean; restored: unknown } {
  if (value === null) return { empty: true, restored: null }
  if (value === '') return { empty: true, restored: '' }
  if (Array.isArray(value) && value.length === 0) return { empty: true, restored: [] }
  return { empty: false, restored: undefined }
}

/**
 * Strict queryEcho parser (AC-XC-09). The server must echo the applied query as an object that mirrors
 * the request keys. There is NO fallback to the client request: a missing echo, or a missing non-empty
 * key, is an invalid response because the UI would otherwise present client values as server provenance.
 * A key echoed as null is accepted (the server did not apply it); empty request values may be omitted.
 */
export function echoMatching<Q extends object>(request: Q): Parser<Q> {
  return (raw, path) => {
    const echo = rec(raw, path)
    const out: Rec = { ...echo }
    for (const [key, expected] of Object.entries(request)) {
      if (expected === undefined) continue
      const actual = echo[key]
      if (key === 'displayCurrency') {
        if (typeof actual === 'string' && actual !== expected) throw new ValidationError(`${path}.${key}`, String(expected))
        continue
      }
      if (actual === undefined) {
        const empty = emptyEquivalent(expected)
        if (!empty.empty) throw new ValidationError(`${path}.${key}`, 'present (queryEcho must mirror the request)')
        out[key] = empty.restored
        continue
      }
      if (actual === null) continue
      const expectedKind = kindOf(expected)
      if (expectedKind !== 'null' && expectedKind !== kindOf(actual)) {
        throw new ValidationError(`${path}.${key}`, expectedKind)
      }
    }
    return out as unknown as Q
  }
}

/** For requests that carry no query (options, status): the echo is not used and is not required. */
export function echoNone(): Parser<Record<string, never>> {
  return () => ({})
}
