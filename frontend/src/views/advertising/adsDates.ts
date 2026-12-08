// Legacy date presets for the advertising workflow (frontend design owner).
// Calendar arithmetic on plain YYYY-MM-DD strings; "today" is the Asia/Shanghai calendar date (server-reported when
// available). Last 7/14/30 days END YESTERDAY (they exclude today); this week / this month end today.
import type { MessageKey } from '../../i18n'
import type { DatePreset } from '../../types/common'
import { addDays, isIsoDate, localTodayIso } from '../../utils/dates'

export type AdsPreset = 'last7' | 'last14' | 'last30' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth'

export const ADS_PRESETS: readonly { id: AdsPreset; labelKey: MessageKey }[] = [
  { id: 'last7', labelKey: 'ads.preset.last7' },
  { id: 'last14', labelKey: 'ads.preset.last14' },
  { id: 'last30', labelKey: 'ads.preset.last30' },
  { id: 'thisWeek', labelKey: 'ads.preset.thisWeek' },
  { id: 'lastWeek', labelKey: 'ads.preset.lastWeek' },
  { id: 'thisMonth', labelKey: 'ads.preset.thisMonth' },
  { id: 'lastMonth', labelKey: 'ads.preset.lastMonth' },
]

export interface Range {
  start: string
  end: string
}

/** 0 = Monday ... 6 = Sunday. */
export function weekdayFromMonday(iso: string): number {
  return (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7
}

const firstOfMonth = (iso: string): string => `${iso.slice(0, 8)}01`

export function presetRange(preset: AdsPreset, today: string): Range {
  switch (preset) {
    case 'last7':
      return { start: addDays(today, -7), end: addDays(today, -1) }
    case 'last14':
      return { start: addDays(today, -14), end: addDays(today, -1) }
    case 'last30':
      return { start: addDays(today, -30), end: addDays(today, -1) }
    case 'thisWeek':
      return { start: addDays(today, -weekdayFromMonday(today)), end: today }
    case 'lastWeek': {
      const monday = addDays(today, -weekdayFromMonday(today))
      return { start: addDays(monday, -7), end: addDays(monday, -1) }
    }
    case 'thisMonth':
      return { start: firstOfMonth(today), end: today }
    case 'lastMonth': {
      const lastDayOfPrevious = addDays(firstOfMonth(today), -1)
      return { start: firstOfMonth(lastDayOfPrevious), end: lastDayOfPrevious }
    }
  }
}

/** First preset whose range equals the given range exactly, or null (custom). */
export function matchPreset(range: Range, today: string): AdsPreset | null {
  if (!isIsoDate(today)) return null
  for (const { id } of ADS_PRESETS) {
    const candidate = presetRange(id, today)
    if (candidate.start === range.start && candidate.end === range.end) return id
  }
  return null
}

/** The server-wide preset union only knows some names; everything else travels as an explicit custom range. */
export function wirePreset(preset: AdsPreset | null): DatePreset {
  return preset === 'last7' || preset === 'last14' || preset === 'last30' || preset === 'lastMonth' ? preset : 'custom'
}

export function businessToday(reported: string | null | undefined): string {
  return reported && isIsoDate(reported) ? reported : localTodayIso()
}

export function rangeIssue(start: string, end: string, today: string): MessageKey | null {
  if (!start || !end) return 'validation.dateRequired'
  if (!isIsoDate(start) || !isIsoDate(end)) return 'validation.dateInvalid'
  if (start > end) return 'validation.dateOrder'
  if (end > today || start > today) return 'validation.dateFuture'
  return null
}
