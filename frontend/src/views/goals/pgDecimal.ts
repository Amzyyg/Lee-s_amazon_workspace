// Exact decimal-string arithmetic for Performance Goals (BigInt based). Amounts stay strings end to end: a 16-digit
// target or a long actual is never routed through a JS number. Number() is used only for decorative bar widths.
const DEC = /^(-)?(\d+)(?:\.(\d+))?$/
const WAN_INPUT = /^\d+(?:,\d+)*(?:\.\d+)?$/
const MAX_YUAN_CENTS = 999999999999999999n // 9,999,999,999,999,999.99 CNY
const SUSPECT_WAN_THRESHOLD = 100000n // >= 100,000 万 (10 亿) likely entered in yuan by mistake

interface Parsed {
  neg: boolean
  int: string
  frac: string
}

export interface WanTargetParseResult {
  valid: boolean
  empty: boolean
  yuan: string | null
  normalized: string
  suspectYuan: boolean
}

function parse(text: string): Parsed | null {
  const m = DEC.exec(text)
  if (!m) return null
  return { neg: m[1] === '-', int: m[2]!, frac: m[3] ?? '' }
}

function scaled(p: Parsed, scale: number): bigint {
  const digits = BigInt(p.int + p.frac.padEnd(scale, '0'))
  return p.neg ? -digits : digits
}

function plain(value: bigint, scale: number): string {
  const neg = value < 0n
  const abs = (neg ? -value : value).toString().padStart(scale + 1, '0')
  const int = abs.slice(0, abs.length - scale)
  const frac = abs.slice(abs.length - scale)
  return `${neg ? '-' : ''}${int}${scale > 0 ? `.${frac}` : ''}`
}

/** Rounds a scaled integer from `from` to `to` decimal places, half away from zero. */
function roundScaled(value: bigint, from: number, to: number): bigint {
  if (from <= to) return value * 10n ** BigInt(to - from)
  const divisor = 10n ** BigInt(from - to)
  const neg = value < 0n
  const abs = neg ? -value : value
  let quotient = abs / divisor
  if ((abs % divisor) * 2n >= divisor) quotient += 1n
  return neg ? -quotient : quotient
}

/** Sum of decimal strings, exact. Throws on a malformed value (callers pass server strings). */
export function addDecimals(values: readonly string[]): string {
  const parsed = values.map((v) => parse(v))
  if (parsed.some((p) => p === null)) throw new Error('Invalid decimal')
  const list = parsed as Parsed[]
  const scale = list.reduce((max, p) => Math.max(max, p.frac.length), 0)
  return plain(list.reduce((sum, p) => sum + scaled(p, scale), 0n), scale)
}

/** a - b, exact; null when either side is unknown. */
export function subtractDecimals(a: string | null, b: string | null): string | null {
  if (a === null || b === null) return null
  const pa = parse(a)
  const pb = parse(b)
  if (pa === null || pb === null) return null
  const scale = Math.max(pa.frac.length, pb.frac.length)
  return plain(scaled(pa, scale) - scaled(pb, scale), scale)
}

export function compareDecimals(a: string, b: string): number {
  const pa = parse(a)
  const pb = parse(b)
  if (pa === null || pb === null) return Number.NaN
  const scale = Math.max(pa.frac.length, pb.frac.length)
  const diff = scaled(pa, scale) - scaled(pb, scale)
  return diff === 0n ? 0 : diff > 0n ? 1 : -1
}

export function isNegativeDecimal(text: string | null): boolean {
  if (text === null) return false
  const p = parse(text)
  return p !== null && p.neg && /[1-9]/.test(p.int + p.frac)
}

export function roundDecimal(text: string, scale: number): string {
  const p = parse(text)
  if (p === null) return text
  return plain(roundScaled(scaled(p, p.frac.length), p.frac.length, scale), scale)
}

export function groupDigits(int: string): string {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** `¥1,234.50` (CNY only, no currency selector); unknown stays an explicit dash. Exact value stays in the title. */
export function formatMoney(text: string | null, empty = '—'): string {
  if (text === null) return empty
  const rounded = roundDecimal(text, 2)
  const p = parse(rounded)
  if (p === null) return text
  return `${p.neg ? '-' : ''}¥${groupDigits(p.int)}.${p.frac}`
}

/** Plain grouped number with two decimals for input-like cells (no currency sign). */
export function formatPlain(text: string | null, empty = '—'): string {
  if (text === null) return empty
  const p = parse(roundDecimal(text, 2))
  if (p === null) return text
  return `${p.neg ? '-' : ''}${groupDigits(p.int)}.${p.frac}`
}

// ---------------------------------------------------------------- W (万元, ten-thousand CNY) <-> CNY yuan
// The API, storage, actuals and FX stay in CNY YUAN. "W" / "万" exists only at the target-entry / presentation boundary:
// 1 万 = 10,000 yuan. Conversion is an exact decimal-point shift on strings (no Number, no Intl).
export const WAN_PLACES = 4

/**
 * Moves the decimal point of an exact decimal string `places` positions (positive = right = multiply by 10^places,
 * negative = left). Digits are never rounded or dropped; the result keeps every fractional digit (trailing zeros too).
 * Null for a malformed value.
 */
export function shiftDecimal(text: string, places: number): string | null {
  const p = parse(text)
  if (p === null) return null
  let digits = p.int + p.frac
  let point = p.int.length + places
  if (point < 0) {
    digits = '0'.repeat(-point) + digits
    point = 0
  } else if (point > digits.length) {
    digits = digits.padEnd(point, '0')
  }
  const int = digits.slice(0, point).replace(/^0+(?=\d)/, '') || '0'
  const frac = digits.slice(point)
  const zero = !/[1-9]/.test(int + frac)
  return `${p.neg && !zero ? '-' : ''}${int}${frac !== '' ? `.${frac}` : ''}`
}

const trimFraction = (text: string): string => (text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text)

/** CNY yuan -> plain W number text with every meaningful digit and no trailing zeros ("1000000.00" -> "100", "1.23" -> "0.000123"). */
export function yuanToWan(yuan: string): string | null {
  const shifted = shiftDecimal(yuan, -WAN_PLACES)
  return shifted === null ? null : trimFraction(shifted)
}

/** What a target input shows for a server yuan value: blank for "not entered", otherwise the exact W number. */
export function wanInputText(yuan: string | null): string {
  if (yuan === null) return ''
  return yuanToWan(yuan) ?? yuan
}

/** `100.00 W` / `-12.55 W` / `0.000123 W`: exact W (at least 2 decimals, up to every meaningful digit), grouped. Unknown stays a dash. */
export function formatWan(yuan: string | null, empty = '—'): string {
  if (yuan === null) return empty
  const w = yuanToWan(yuan)
  const p = w === null ? null : parse(w)
  if (p === null) return yuan
  return `${p.neg ? '-' : ''}${groupDigits(p.int)}.${p.frac.padEnd(2, '0')} W`
}

/** "0.3514403333" -> "35.14%"; negative and >100% are kept as they are. */
export function formatPercent(rate: string | null, empty = '—'): string {
  if (rate === null) return empty
  const p = parse(rate)
  if (p === null) return rate
  const value = roundScaled(scaled(p, p.frac.length) * 100n, p.frac.length, 2)
  return `${plain(value, 2)}%`
}

/** Decorative bar width 0..100 (the textual value is always shown in full). */
export function barWidth(rate: string | null): number {
  if (rate === null) return 0
  const n = Number(rate)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, n * 100))
}

// ---------------------------------------------------------------- Quarterly Performance Management (万元 / 万) helpers

/** Divides CNY yuan by 10,000, rounds half away from zero to `digits` decimals with thousands grouping ("1200000.00" -> "120.00"). */
export function formatWanFixed(yuan: string | null | undefined, digits = 2, empty = '—'): string {
  if (yuan === null || yuan === undefined || yuan === '') return empty
  const p = parse(yuan)
  if (p === null) return yuan
  const d = Math.max(0, Math.trunc(digits))
  const rounded = roundScaled(scaled(p, p.frac.length), p.frac.length + WAN_PLACES, d)
  const rp = parse(plain(rounded, d))!
  return `${rp.neg ? '-' : ''}${groupDigits(rp.int)}${d > 0 ? `.${rp.frac}` : ''}`
}

/** Concise `万` display: divides by 10,000, rounds half away from zero to 2 decimals, drops `.00` or trailing decimal zero ("1200000.00" -> "120 万"). */
export function formatWanSmart(yuan: string | null | undefined, empty = '—'): string {
  if (yuan === null || yuan === undefined || yuan === '') return empty
  const p = parse(yuan)
  if (p === null) return yuan
  const rounded = roundScaled(scaled(p, p.frac.length), p.frac.length + WAN_PLACES, 2)
  const rp = parse(plain(rounded, 2))!
  const frac = rp.frac.replace(/0+$/, '')
  return `${rp.neg ? '-' : ''}${groupDigits(rp.int)}${frac ? `.${frac}` : ''} 万`
}

/** Exact `¥` tooltip string with thousands grouping and at least 2 fraction digits, zero rounding loss ("1200000.00" -> "¥1,200,000.00"). */
export function formatMoneyExact(yuan: string | null | undefined, empty = ''): string {
  if (yuan === null || yuan === undefined || yuan === '') return empty
  const p = parse(yuan)
  if (p === null) return yuan
  const intClean = p.int.replace(/^0+(?=\d)/, '') || '0'
  const fracTrimmed = p.frac.replace(/0+$/, '')
  const frac = fracTrimmed.length >= 2 ? fracTrimmed : p.frac.slice(0, 2).padEnd(2, '0')
  const nonZero = /[1-9]/.test(intClean + frac)
  return `${p.neg && nonZero ? '-' : ''}¥${groupDigits(intClean)}.${frac}`
}

/** Exact BigInt division rounded half away from zero to `scale` decimals; null when missing, malformed, or denominator is 0. */
export function divideDecimals(
  numerator: string | null | undefined,
  denominator: string | null | undefined,
  scale = 6,
): string | null {
  if (numerator === null || numerator === undefined || denominator === null || denominator === undefined) return null
  const pa = parse(numerator)
  const pb = parse(denominator)
  if (pa === null || pb === null) return null
  const bAbs = BigInt(pb.int + pb.frac)
  if (bAbs === 0n) return null
  const s = Math.max(0, Math.trunc(scale))
  const aAbs = BigInt(pa.int + pa.frac)
  if (aAbs === 0n) return plain(0n, s)
  const exp = pb.frac.length + s - pa.frac.length
  const num = exp >= 0 ? aAbs * 10n ** BigInt(exp) : aAbs
  const den = exp >= 0 ? bAbs : bAbs * 10n ** BigInt(-exp)
  let quotient = num / den
  if ((num % den) * 2n >= den) quotient += 1n
  const neg = pa.neg !== pb.neg && quotient > 0n
  return plain(neg ? -quotient : quotient, s)
}

/** Converts stored CNY yuan to a clean editable `万` input string ("1200000.00" -> "120", "125000.00" -> "12.5", "0.00" -> "0", null -> ""). */
export function yuanTargetToWanInput(yuan: string | null | undefined): string {
  if (yuan === null || yuan === undefined || yuan === '') return ''
  return yuanToWan(yuan) ?? yuan
}

/** Normalizes a cell input entered in `万` (1 万 = 10,000 CNY) into an exact scale-2 CNY yuan string. */
export function parseWanTargetInput(raw: string): WanTargetParseResult {
  const trimmed = raw.replace(/^ +| +$/g, '')
  if (trimmed === '') {
    return { valid: true, empty: true, yuan: null, normalized: '', suspectYuan: false }
  }
  if (!WAN_INPUT.test(trimmed)) {
    return { valid: false, empty: false, yuan: null, normalized: raw, suspectYuan: false }
  }
  const ungrouped = trimmed.replace(/,/g, '')
  const dotIndex = ungrouped.indexOf('.')
  const rawInt = dotIndex < 0 ? ungrouped : ungrouped.slice(0, dotIndex)
  const rawFrac = dotIndex < 0 ? '' : ungrouped.slice(dotIndex + 1)
  if (rawFrac.length > 6) {
    return { valid: false, empty: false, yuan: null, normalized: raw, suspectYuan: false }
  }
  const intClean = rawInt.replace(/^0+(?=\d)/, '') || '0'
  const fracClean = rawFrac.replace(/0+$/, '')
  const yuanCents = BigInt(intClean + rawFrac.padEnd(6, '0'))
  if (yuanCents > MAX_YUAN_CENTS) {
    return { valid: false, empty: false, yuan: null, normalized: raw, suspectYuan: false }
  }
  const wholeWan = BigInt(intClean)
  const normalized = fracClean ? `${intClean}.${fracClean}` : intClean
  return {
    valid: true,
    empty: false,
    yuan: plain(yuanCents, 2),
    normalized,
    suspectYuan: wholeWan >= SUSPECT_WAN_THRESHOLD,
  }
}
