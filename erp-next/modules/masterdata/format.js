// Exact decimal-string formatting for the master-data pages (goals / listings / shops / sales personnel).
// Money and targets stay decimal STRINGS end to end; Number() is used only for decorative bar widths.
// Ported from the current frontend formatting rules; nothing here imports the old frontend.

const DEC = /^(-)?(\d+)(?:\.(\d+))?$/

function parse(text) {
  const m = DEC.exec(text)
  return m === null ? null : { neg: m[1] === '-', int: m[2], frac: m[3] ?? '' }
}

function scaled(p, scale) {
  const digits = BigInt(p.int + p.frac.padEnd(scale, '0'))
  return p.neg ? -digits : digits
}

function plain(value, scale) {
  const neg = value < 0n
  const abs = (neg ? -value : value).toString().padStart(scale + 1, '0')
  const int = abs.slice(0, abs.length - scale)
  const frac = abs.slice(abs.length - scale)
  return `${neg ? '-' : ''}${int}${scale > 0 ? `.${frac}` : ''}`
}

function roundScaled(value, from, to) {
  if (from <= to) return value * 10n ** BigInt(to - from)
  const divisor = 10n ** BigInt(from - to)
  const neg = value < 0n
  const abs = neg ? -value : value
  let quotient = abs / divisor
  if ((abs % divisor) * 2n >= divisor) quotient += 1n
  return neg ? -quotient : quotient
}

export function addDecimals(values) {
  const parsed = values.map(parse)
  if (parsed.some(p => p === null)) return null
  const scale = parsed.reduce((max, p) => Math.max(max, p.frac.length), 0)
  return plain(parsed.reduce((sum, p) => sum + scaled(p, scale), 0n), scale)
}

export function subtractDecimals(a, b) {
  if (a === null || b === null) return null
  const pa = parse(a), pb = parse(b)
  if (pa === null || pb === null) return null
  const scale = Math.max(pa.frac.length, pb.frac.length)
  return plain(scaled(pa, scale) - scaled(pb, scale), scale)
}

export function isNegativeDecimal(text) {
  if (text === null || text === undefined) return false
  const p = parse(text)
  return p !== null && p.neg && /[1-9]/.test(p.int + p.frac)
}

export function roundDecimal(text, scale) {
  const p = parse(text)
  if (p === null) return text
  return plain(roundScaled(scaled(p, p.frac.length), p.frac.length, scale), scale)
}

export function groupDigits(int) {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** `¥1,234.50`; null stays an explicit dash. The exact value is kept in the caller's title attribute. */
export function formatMoney(text, empty = '—') {
  if (text === null || text === undefined) return empty
  const rounded = roundDecimal(String(text), 2)
  const p = parse(rounded)
  return p === null ? String(text) : `${p.neg ? '-' : ''}¥${groupDigits(p.int)}.${p.frac}`
}

/** Grouped plain number with two decimals (no currency sign). */
export function formatPlain(text, empty = '—') {
  if (text === null || text === undefined) return empty
  const p = parse(roundDecimal(String(text), 2))
  return p === null ? String(text) : `${p.neg ? '-' : ''}${groupDigits(p.int)}.${p.frac}`
}

/** A server decimal shown in a cell: trimmed trailing zeros, grouped whole part, unknown stays a dash. */
export function formatNumber(text, empty = '—') {
  if (text === null || text === undefined || text === '') return empty
  const raw = String(text)
  if (parse(raw) === null) return raw
  const trimmed = raw.includes('.') ? raw.replace(/0+$/, '').replace(/\.$/, '') : raw
  const [int, frac = ''] = trimmed.split('.')
  return `${int.startsWith('-') ? '-' : ''}${groupDigits(int.replace('-', ''))}${frac ? `.${frac}` : ''}`
}

// ---------------------------------------------------------------- W (万元, 10,000 CNY) <-> CNY yuan
// The API, storage and every aggregate are CNY yuan; "W" exists only at the target-entry boundary.
export const WAN_PLACES = 4

export function shiftDecimal(text, places) {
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

const trimFraction = text => (text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text)

export function yuanToWan(yuan) {
  const shifted = shiftDecimal(yuan, -WAN_PLACES)
  return shifted === null ? null : trimFraction(shifted)
}

/** What a target input shows for a server yuan value: blank for "not entered". */
export function wanInputText(yuan) {
  if (yuan === null || yuan === undefined) return ''
  return yuanToWan(yuan) ?? yuan
}

/** `100.00 W` (at least 2 decimals, every meaningful digit, grouped). */
export function formatWan(yuan, empty = '—') {
  if (yuan === null || yuan === undefined) return empty
  const w = yuanToWan(yuan)
  const p = w === null ? null : parse(w)
  return p === null ? String(yuan) : `${p.neg ? '-' : ''}${groupDigits(p.int)}.${p.frac.padEnd(2, '0')} W`
}

/** "0.3514403333" -> "35.14%"; negative and >100% are kept. */
export function formatPercent(rate, empty = '—') {
  if (rate === null || rate === undefined) return empty
  const p = parse(String(rate))
  if (p === null) return String(rate)
  const value = roundScaled(scaled(p, p.frac.length) * 100n, p.frac.length, 2)
  return `${plain(value, 2)}%`
}

/** Decorative bar width 0..100 (the textual value is always shown in full). */
export function barWidth(rate) {
  if (rate === null || rate === undefined) return 0
  const n = Number(rate)
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n * 100)) : 0
}

// ---------------------------------------------------------------- target input (W -> CNY yuan)
export const MAX_YUAN_INT_DIGITS = 16
export const MAX_WAN_FRACTION_DIGITS = 6

/** Target-entry text in W -> normalised 2-decimal CNY yuan string. Blank is null ("not entered"), "0" stays 0.00. */
export function parseTargetInput(text) {
  const trimmed = String(text ?? '').trim()
  if (trimmed === '') return { ok: true, value: null }
  if (trimmed.startsWith('-')) return { ok: false, error: 'negative' }
  const plainText = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(trimmed) ? trimmed.replace(/,/g, '') : trimmed
  const m = /^(\d+)(?:\.(\d+))?$/.exec(plainText)
  if (m === null) return { ok: false, error: 'format' }
  const frac = (m[2] ?? '').replace(/0+$/, '')
  if (frac.length > MAX_WAN_FRACTION_DIGITS) return { ok: false, error: 'scale' }
  const yuan = shiftDecimal(`${m[1]}${frac === '' ? '' : `.${frac}`}`, WAN_PLACES)
  if (yuan === null) return { ok: false, error: 'format' }
  const [int = '0', cents = ''] = yuan.split('.')
  if (int.length > MAX_YUAN_INT_DIGITS) return { ok: false, error: 'range' }
  return { ok: true, value: `${int}.${cents.padEnd(2, '0')}` }
}

// ---------------------------------------------------------------- moments / sizes
export function formatMoment(value) {
  if (value === null || value === undefined) return '—'
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.exec(String(value))
  return m === null ? String(value) : `${m[1]} ${m[2]}${m[3] ? ` ${m[3]}` : ''}`
}

export function formatBytes(size) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KiB`
  return `${(size / 1024 / 1024).toFixed(1)} MiB`
}

export function shortId(personId) {
  const text = String(personId ?? '')
  return text.length > 14 ? `${text.slice(0, 8)}…${text.slice(-4)}` : text
}

export const monthKey = (year, month) => `${year}-${String(month).padStart(2, '0')}`
export const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
export const QUARTERS = [1, 2, 3, 4]
export const monthsOfQuarter = quarter => [quarter * 3 - 2, quarter * 3 - 1, quarter * 3]

export function parseYearMonth(text) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(text ?? ''))
  if (m === null) return null
  const month = Number(m[2])
  return month >= 1 && month <= 12 ? { year: Number(m[1]), month } : null
}

/** The first not-yet-started month after the business date (transfers only cover future months). */
export function nextMonthOf(businessDate) {
  const m = /^(\d{4})-(\d{2})/.exec(String(businessDate ?? ''))
  if (m === null) return { year: 0, month: 0 }
  const year = Number(m[1]), month = Number(m[2])
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 }
}

const pad = n => String(n).padStart(2, '0')
const lastDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate()

export function periodBounds(year, quarter, month) {
  const first = month ?? (quarter !== null ? quarter * 3 - 2 : 1)
  const last = month ?? (quarter !== null ? quarter * 3 : 12)
  return { start: `${year}-${pad(first)}-01`, end: `${year}-${pad(last)}-${pad(lastDay(year, last))}` }
}

const dayNumber = date => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  return m === null ? Number.NaN : Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000
}

/** Range rules mirrored from the documented API: both ends, from <= to, inside the period, at most maxDays. */
export function validateRange(from, to, bounds, maxDays = 366) {
  if (!from && !to) return null
  if (!from || !to) return 'incomplete'
  const a = dayNumber(from), b = dayNumber(to)
  if (Number.isNaN(a) || Number.isNaN(b)) return 'invalid'
  if (a > b) return 'reversed'
  if (from < bounds.start || to > bounds.end) return 'outside'
  if (b - a + 1 > maxDays) return 'tooLong'
  return null
}
