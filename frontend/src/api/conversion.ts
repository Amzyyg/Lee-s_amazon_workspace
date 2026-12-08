// Shared parsing and integrity checks for the server's currency-conversion statements (sales, advertising, listings).
// No label-only conversion: a response may only claim a converted currency when every money line really carries it.
import type { Conversion, ConversionCapability, DisplayCurrency } from '../types/currency'
import { NO_CONVERSION } from '../types/currency'
import { nullable, oneOf, rec, str, strArr, strOrNull, type Parser } from './validate'

export const parseConversionCapability: Parser<ConversionCapability> = (raw, path) => {
  const r = rec(raw, path)
  return {
    state: oneOf(r.state, `${path}.state`, ['available', 'unavailable'] as const),
    currencies: r.currencies === undefined || r.currencies === null ? [] : strArr(r.currencies, `${path}.currencies`),
    rateAsOf: strOrNull(r.rateAsOf, `${path}.rateAsOf`),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

export const parseConversion: Parser<Conversion> = (raw, path) => {
  const r = rec(raw, path)
  return {
    requested: str(r.requested, `${path}.requested`),
    applied: str(r.applied, `${path}.applied`),
    rateAsOf: strOrNull(r.rateAsOf, `${path}.rateAsOf`),
    rateSource: strOrNull(r.rateSource, `${path}.rateSource`),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

/** Capability of an options response; absent means "unavailable" (never an assumed capability). */
export function capabilityOf(options: Record<string, unknown>): ConversionCapability {
  return options.conversion === undefined || options.conversion === null
    ? { ...NO_CONVERSION }
    : parseConversionCapability(options.conversion, '$.conversion')
}

/** The response's own conversion statement, or null when the endpoint does not send one. */
export function conversionOf(envelope: unknown): Conversion | null {
  return nullable(rec(envelope, '$').conversion, '$.conversion', parseConversion)
}

/** Totals lines (per currency) as integrity-check lines. */
export function totalLines(totals: ReadonlyArray<{ currency: string | null }> | null | undefined, path = '$.totals'): Array<{ path: string; currency: string | null }> {
  return (totals ?? []).map((line, i) => ({ path: `${path}[${i}].currency`, currency: line.currency }))
}

/**
 * Rejects a response that claims a conversion it does not carry: the applied currency must be the requested one and
 * every money line (path + currency) must be in it. 'original' (or no statement) claims nothing and always passes.
 */
export function enforceConversion(
  conversion: Conversion | null,
  requested: DisplayCurrency,
  lines: ReadonlyArray<{ path: string; currency: string | null }>,
): void {
  const applied = conversion?.applied
  if (applied === undefined || applied === 'original') return
  if (applied !== requested) {
    throw new Error(`Invalid response at $.conversion.applied: expected ${requested} or original but received ${applied}`)
  }
  for (const line of lines) {
    if (line.currency !== applied) {
      throw new Error(`Invalid response at ${line.path}: expected ${applied} (conversion applied) but received ${String(line.currency)}`)
    }
  }
}
