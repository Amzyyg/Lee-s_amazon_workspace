// Export date presets and the export date range. Kept out of ./rankExport so the panel can show the presets and compute
// the range for the export buttons without loading the export transport (./rankExport) or the PNG renderer.
import { dateBefore } from './rankMatrix'

export const EXPORT_DATE_PRESETS = ['current', '7d', '14d', '30d', 'lastMonth', 'thisMonth'] as const
export type ExportDatePreset = typeof EXPORT_DATE_PRESETS[number]

export class RankExportError extends Error {
  constructor(readonly code: 'empty' | 'range' | 'changed' | 'image' | 'size') { super(code) }
}

export const DAY_MS = 86_400_000
export function dayValue(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN
  const result = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(result) && new Date(result).toISOString().slice(0, 10) === value ? result : NaN
}
export function exportRange(mode: 'auto' | 'custom', start: string, end: string, businessDate: string,
  preset: ExportDatePreset = 'current') {
  if (!EXPORT_DATE_PRESETS.includes(preset)) throw new RankExportError('range')
  let to = mode === 'auto' ? businessDate : end
  let from = mode === 'auto' && Number.isFinite(dayValue(to)) ? dateBefore(to, 29) : start
  if (preset !== 'current') {
    if (!Number.isFinite(dayValue(businessDate))) throw new RankExportError('range')
    to = businessDate
    const monthStart = `${businessDate.slice(0, 7)}-01`
    if (preset === 'thisMonth') from = monthStart
    else if (preset === 'lastMonth') { to = dateBefore(monthStart, 1); from = `${to.slice(0, 7)}-01` }
    else from = dateBefore(to, Number(preset.slice(0, -1)) - 1)
  }
  const days = (dayValue(to) - dayValue(from)) / DAY_MS + 1
  if (!Number.isInteger(days) || days < 1 || days > (preset === 'current' ? 30 : 31)) throw new RankExportError('range')
  return { from, to }
}
