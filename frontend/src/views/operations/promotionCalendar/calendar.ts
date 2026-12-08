import type { PromotionEvent, PromotionGroup } from '../../../api/promotionCalendar'
import { t, type MessageKey } from '../../../i18n'

const STATUS_LABELS: Record<string, MessageKey> = {
  RUNNING: 'promo.state.active', ACTIVE: 'promo.state.active', APPROVED: 'promo.state.waiting',
  ACTIVE_WITH_SUPPRESSIONS: 'promo.state.activeSuppressed', SUPPRESSED: 'promo.state.suppressed',
  DRAFT: 'promo.state.draft', ENDED: 'promo.state.ended', EXPIRED: 'promo.state.expired',
  CANCELLED: 'promo.state.cancelled', CANCELED: 'promo.state.cancelled',
}
export function statusLabel(status: string | null): string {
  return t(STATUS_LABELS[status?.trim().toUpperCase() ?? ''] ?? 'promo.state.unknown')
}
export function statusTone(status: string | null): 'normal' | 'warning' | 'danger' | 'draft' | 'unknown' {
  switch (status?.trim().toUpperCase()) {
    case 'RUNNING': case 'ACTIVE': case 'APPROVED': return 'normal'
    case 'ACTIVE_WITH_SUPPRESSIONS': return 'warning'
    case 'SUPPRESSED': return 'danger'
    case 'DRAFT': return 'draft'
    default: return 'unknown'
  }
}
export function calendarDays(start: string, end: string): string[] {
  const first = Date.parse(`${start}T00:00:00Z`), last = Date.parse(`${end}T00:00:00Z`)
  return Array.from({ length: (last - first) / 86400000 + 1 }, (_, i) => new Date(first + i * 86400000).toISOString().slice(0, 10))
}

export function currentMonth(): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).formatToParts(new Date())
  return `${parts.find(p => p.type === 'year')!.value}-${parts.find(p => p.type === 'month')!.value}`
}
export function shiftMonth(month: string, step: number): string {
  const [year, part] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year!, part! - 1 + step, 1))
  return date.toISOString().slice(0, 7)
}
export function monthDays(month: string): string[] {
  const [year, part] = month.split('-').map(Number)
  const length = new Date(Date.UTC(year!, part!, 0)).getUTCDate()
  return Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
}
export function eventSpan(event: PromotionEvent, days: string[]): { start: number; span: number } | null {
  if (event.dateIssue !== null || event.startDay === null || event.endDay === null || days.length === 0) return null
  const indices = days.flatMap((day, i) => day >= event.startDay! && day <= event.endDay! ? [i] : [])
  if (indices.length === 0) return null
  return { start: indices[0]! + 1, span: indices.length }
}
/** Same activity can contain multiple MSKUs for one ASIN. One calendar bar, all source rows remain in the list. */
export function calendarEvents(group: PromotionGroup): PromotionEvent[] {
  return [...new Map(group.events.map(event => [event.activityKey, event])).values()]
}
export interface CalendarBar { event: PromotionEvent; start: number; span: number; clippedStart: boolean; clippedEnd: boolean }
/** One track = one shop+ASIN group. Bars only for events with usable dates inside the window; undated events
 *  (dateIssue) and dated events outside the window stay listed separately so nothing is fabricated or dropped. */
export function trackLayout(group: PromotionGroup, days: string[]): { bars: CalendarBar[]; undated: PromotionEvent[]; outside: PromotionEvent[] } {
  const bars: CalendarBar[] = [], undated: PromotionEvent[] = [], outside: PromotionEvent[] = []
  for (const event of calendarEvents(group)) {
    if (event.dateIssue !== null || event.startDay === null || event.endDay === null) { undated.push(event); continue }
    const span = eventSpan(event, days)
    if (!span) { outside.push(event); continue }
    bars.push({ event, ...span, clippedStart: event.startDay < days[0]!, clippedEnd: event.endDay > days[days.length - 1]! })
  }
  return { bars, undated, outside }
}
/** 0 = Sunday … 6 = Saturday for a YYYY-MM-DD calendar day (UTC arithmetic, no timezone shift). */
export function weekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay()
}
