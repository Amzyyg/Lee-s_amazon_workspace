// Presentation helpers of the Agent conversation list (pure; no request, no DOM).

export type SessionGroupKey = 'today' | 'yesterday' | 'week' | 'older'

export interface SessionGroup<T> {
  key: SessionGroupKey
  items: T[]
}

/** Local midnight of `now` shifted by whole calendar days (not 24h multiples, so DST changes cannot move a boundary). */
function dayStart(now: Date, daysBack: number): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack).getTime()
}

/**
 * Groups conversations by how recently they were updated (local calendar days): today, yesterday, previous 7 days, older.
 * Newest first inside each group; an unreadable timestamp sorts into "older". Empty groups are omitted. Never mutates the input.
 */
export function groupSessionsByRecency<T extends { updatedAt: string }>(items: readonly T[], now: Date): SessionGroup<T>[] {
  const today = dayStart(now, 0)
  const yesterday = dayStart(now, 1)
  const week = dayStart(now, 7)
  const time = (item: T): number => {
    const value = new Date(item.updatedAt).getTime()
    return Number.isNaN(value) ? Number.NEGATIVE_INFINITY : value
  }
  const newestFirst = (a: T, b: T): number => {
    const delta = time(b) - time(a)
    return Number.isNaN(delta) ? 0 : delta // two unreadable timestamps compare equal
  }
  const order: SessionGroupKey[] = ['today', 'yesterday', 'week', 'older']
  const buckets: Record<SessionGroupKey, T[]> = { today: [], yesterday: [], week: [], older: [] }
  for (const item of [...items].sort(newestFirst)) {
    const value = time(item)
    const key: SessionGroupKey = value >= today ? 'today' : value >= yesterday ? 'yesterday' : value >= week ? 'week' : 'older'
    buckets[key].push(item)
  }
  return order.filter((key) => buckets[key].length > 0).map((key) => ({ key, items: buckets[key] }))
}
