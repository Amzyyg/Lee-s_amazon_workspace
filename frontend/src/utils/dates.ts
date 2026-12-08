// Date preset resolution. Client-resolved dates are provisional; the server queryEcho is
// authoritative and is what AppliedScope displays (open question Q1: business time zone).
import type { DatePreset, DateRange } from '../types/common'
import type { MessageKey } from '../i18n'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function localTodayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const get = (type: string): string => parts.find(p => p.type === type)!.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function firstOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`
}

export function resolvePreset(preset: DatePreset, includeToday: boolean, now: Date = new Date()): DateRange | null {
  const today = localTodayIso(now)
  const end = includeToday ? today : addDays(today, -1)
  switch (preset) {
    case 'last7':
      return { start: addDays(end, -6), end }
    case 'last14':
      return { start: addDays(end, -13), end }
    case 'last30':
      return { start: addDays(end, -29), end }
    case 'last60':
      return { start: addDays(end, -59), end }
    case 'monthToDate':
      return { start: firstOfMonth(end), end }
    case 'lastMonth': {
      const lastDayPrev = addDays(firstOfMonth(today), -1)
      return { start: firstOfMonth(lastDayPrev), end: lastDayPrev }
    }
    case 'custom':
    default:
      return null
  }
}

export function validateDateRange(start: string, end: string, now: Date = new Date()): MessageKey[] {
  const issues: MessageKey[] = []
  if (!start || !end) {
    issues.push('validation.dateRequired')
    return issues
  }
  if (!isIsoDate(start) || !isIsoDate(end)) {
    issues.push('validation.dateInvalid')
    return issues
  }
  if (start > end) issues.push('validation.dateOrder')
  if (end > localTodayIso(now)) issues.push('validation.dateFuture')
  return issues
}
