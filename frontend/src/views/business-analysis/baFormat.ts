// Shared number/date formatters ported from draft-carbon app.js (YFN.fmt).
export function isBadNum(x: unknown): boolean {
  if (x === null || x === undefined || x === '' || typeof x === 'boolean') return true
  const n = Number(x)
  return Number.isNaN(n) || !Number.isFinite(n)
}

export const fmt = {
  wan(x: number | null | undefined): string {
    if (isBadNum(x)) return '—'
    const v = Number(x) / 10000
    return `${v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万`
  },
  signedWan(x: number | null | undefined): string {
    if (isBadNum(x)) return '—'
    const n = Number(x)
    return `${n > 0 ? '+' : ''}${fmt.wan(n)}`
  },
  cny(x: number | null | undefined): string {
    if (isBadNum(x)) return '—'
    const n = Number(x)
    return `${n < 0 ? '-¥' : '¥'}${Math.round(Math.abs(n)).toLocaleString('en-US')}`
  },
  signedCny(x: number | null | undefined): string {
    if (isBadNum(x)) return '—'
    const n = Number(x)
    return `${n > 0 ? '+' : ''}${fmt.cny(n)}`
  },
  axisCny(x: number | null | undefined): string {
    if (isBadNum(x)) return '—'
    const n = Number(x)
    return Math.abs(n) < 50000 ? fmt.cny(n) : fmt.wan(n)
  },
  pct(fraction: number | null | undefined, digits = 1): string {
    if (isBadNum(fraction)) return '—'
    return `${(Number(fraction) * 100).toFixed(digits)}%`
  },
  signedPct(fraction: number | null | undefined, digits = 1): string {
    if (isBadNum(fraction)) return '—'
    const n = Number(fraction)
    return `${n > 0 ? '+' : ''}${fmt.pct(n, digits)}`
  },
  int(x: number | null | undefined): string {
    if (isBadNum(x)) return '—'
    return Math.round(Number(x)).toLocaleString('en-US')
  },
  date(iso: string | null | undefined): string {
    if (!iso) return '—'
    const parts = String(iso).slice(0, 10).split('-')
    if (parts.length < 3) return String(iso)
    const m = Number.parseInt(parts[1]!, 10)
    const d = Number.parseInt(parts[2]!, 10)
    if (Number.isNaN(m) || Number.isNaN(d)) return String(iso)
    return `${m}月${d}日`
  },
}
