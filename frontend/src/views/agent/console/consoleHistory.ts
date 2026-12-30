import type { AgentId } from './useAgentConsole'

export type HistoryGroupKey = 'today' | 'recent7' | 'earlier'

export const HISTORY_GROUP_ORDER: readonly HistoryGroupKey[] = ['today', 'recent7', 'earlier']

export const HISTORY_GROUP_LABELS: Record<HistoryGroupKey, string> = {
  today: '今天',
  recent7: '近7天',
  earlier: '更早',
}

export interface UnifiedHistoryItem {
  agent: AgentId
  id: string
  title: string
  state: string
  updatedAt?: number | string | null
}

export interface HistoryGroup {
  key: HistoryGroupKey
  label: string
  items: UnifiedHistoryItem[]
}

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const SECONDS_THRESHOLD = 1e11

export function parseHistoryTimestamp(raw: number | string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null
    return raw < SECONDS_THRESHOLD ? Math.trunc(raw * 1000) : raw
  }
  const trimmed = raw.trim()
  if (trimmed === '') return null
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed)
    if (!Number.isFinite(num) || num <= 0) return null
    return num < SECONDS_THRESHOLD ? Math.trunc(num * 1000) : num
  }
  const parsed = Date.parse(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

export function shanghaiDayNumber(ms: number): number {
  return Math.floor((ms + SHANGHAI_OFFSET_MS) / DAY_MS)
}

export function classifyHistoryGroup(
  updatedAt: number | string | null | undefined,
  nowMs: number,
): HistoryGroupKey {
  const ts = parseHistoryTimestamp(updatedAt)
  if (ts === null) return 'earlier'
  const dayDiff = shanghaiDayNumber(nowMs) - shanghaiDayNumber(ts)
  if (dayDiff <= 0) return 'today'
  if (dayDiff <= 6) return 'recent7'
  return 'earlier'
}

export function filterHistoryByTitle<T extends { title: string }>(
  items: readonly T[],
  query: string,
): T[] {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return [...items]
  return items.filter((item) => (item.title || '').toLowerCase().includes(normalized))
}

export function filterHistoryByQuery<T extends { title: string; modeLabel?: string }>(
  items: readonly T[],
  query: string,
): T[] {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return [...items]
  return items.filter((item) => {
    if ((item.title || '').toLowerCase().includes(normalized)) return true
    return (item.modeLabel || '').toLowerCase().includes(normalized)
  })
}

export function sortHistoryByUpdatedAt<T extends { updatedAt?: number | string | null }>(
  items: readonly T[],
): T[] {
  const decorated = items.map((item, idx) => ({
    item,
    idx,
    ts: parseHistoryTimestamp(item.updatedAt),
  }))
  decorated.sort((a, b) => {
    if (a.ts !== null && b.ts !== null) {
      if (b.ts !== a.ts) return b.ts - a.ts
      return a.idx - b.idx
    }
    if (a.ts !== null) return -1
    if (b.ts !== null) return 1
    return a.idx - b.idx
  })
  return decorated.map((entry) => entry.item)
}

export function formatHistoryUpdatedAt(
  updatedAt: number | string | null | undefined,
  nowMs: number = Date.now(),
): string {
  const ts = parseHistoryTimestamp(updatedAt)
  if (ts === null) return '未知'

  const dayDiff = shanghaiDayNumber(nowMs) - shanghaiDayNumber(ts)
  const diffMs = nowMs - ts
  const shDate = new Date(ts + SHANGHAI_OFFSET_MS)
  const nowShDate = new Date(nowMs + SHANGHAI_OFFSET_MS)
  const pad2 = (n: number): string => String(n).padStart(2, '0')

  if (dayDiff === 0) {
    if (diffMs >= 0 && diffMs < 60_000) return '刚刚'
    if (diffMs >= 60_000 && diffMs < 3_600_000) {
      return `${Math.floor(diffMs / 60_000)} 分钟前`
    }
    return `${pad2(shDate.getUTCHours())}:${pad2(shDate.getUTCMinutes())}`
  }
  if (dayDiff === 1) return '昨天'

  const mm = pad2(shDate.getUTCMonth() + 1)
  const dd = pad2(shDate.getUTCDate())
  if (shDate.getUTCFullYear() === nowShDate.getUTCFullYear()) {
    return `${mm}-${dd}`
  }
  return `${shDate.getUTCFullYear()}-${mm}-${dd}`
}

export function buildHistoryGroups(
  items: readonly UnifiedHistoryItem[],
  query: string,
  nowMs: number = Date.now(),
): HistoryGroup[] {
  const filtered = filterHistoryByTitle(items, query)
  const decorated = filtered.map((item, idx) => ({
    item,
    idx,
    ts: parseHistoryTimestamp(item.updatedAt),
  }))

  decorated.sort((a, b) => {
    if (a.ts !== null && b.ts !== null) {
      if (b.ts !== a.ts) return b.ts - a.ts
      return a.idx - b.idx
    }
    if (a.ts !== null) return -1
    if (b.ts !== null) return 1
    return a.idx - b.idx
  })

  const buckets: Record<HistoryGroupKey, UnifiedHistoryItem[]> = {
    today: [],
    recent7: [],
    earlier: [],
  }

  for (const entry of decorated) {
    const groupKey = classifyHistoryGroup(entry.item.updatedAt, nowMs)
    buckets[groupKey].push(entry.item)
  }

  const groups: HistoryGroup[] = []
  for (const key of HISTORY_GROUP_ORDER) {
    if (buckets[key].length > 0) {
      groups.push({
        key,
        label: HISTORY_GROUP_LABELS[key],
        items: buckets[key],
      })
    }
  }
  return groups
}
