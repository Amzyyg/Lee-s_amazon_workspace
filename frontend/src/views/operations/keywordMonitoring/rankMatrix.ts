import type { RankMatrix, RankPoint } from '../../../api/keywordMonitoring'

export type RankTrend = 'up' | 'down' | 'same' | ''
export function compareRanks(current?: RankPoint, previous?: RankPoint): RankTrend {
  if (!current || !previous || current.asin !== previous.asin || current.page === null || previous.page === null) return ''
  if (Date.parse(`${current.date}T00:00:00Z`) - Date.parse(`${previous.date}T00:00:00Z`) !== 86400000) return ''
  if (current.page !== previous.page) return current.page < previous.page ? 'up' : 'down'
  if (current.pageRank === null || previous.pageRank === null) return ''
  return current.pageRank < previous.pageRank ? 'up' : current.pageRank > previous.pageRank ? 'down' : 'same'
}
export function pageLabel(point?: RankPoint): string {
  if (!point || (point.page === null && point.pageRank === null)) return ''
  return `P${point.page ?? '—'}-${point.pageRank ?? '—'}`
}
/**
 * Product image of every listed ASIN, independent of the date columns and of whether the ASIN has rank points:
 * an image the server attached to one of the ASIN's own rank rows wins (latest date first), then the server's
 * per-ASIN productImages list, otherwise null (rendered as a dash). Nothing is generated here.
 */
export function productImageOf(matrix: RankMatrix, asin: string): string | null {
  let direct: RankPoint | undefined
  for (const point of matrix.rows) {
    if (point.asin === asin && point.imageUrl && (!direct || point.date > direct.date)) direct = point
  }
  if (direct?.imageUrl) return direct.imageUrl
  return matrix.productImages?.find(item => item.asin === asin && item.imageUrl)?.imageUrl ?? null
}
export function matrixRows(matrix: RankMatrix) {
  const points = new Map(matrix.rows.map(point => [`${point.asin}|${point.date}`, point]))
  const pairs = new Map(matrix.pairStates.map(state => [state.asin, state.enabled]))
  const failures = new Map((matrix.naturalFailures ?? []).map(failure => [`${failure.asin}|${failure.date}`, failure]))
  // pairEnabled: null = the server sent no state for this ASIN (unknown, not off). Saved ranks are shown either way.
  return matrix.asins.map(asin => ({ asin, imageUrl: productImageOf(matrix, asin), pairEnabled: pairs.get(asin) ?? null, cells: matrix.dates.map((date, index) => {
    const point = points.get(`${asin}|${date}`)
    const previous = index > 0 ? points.get(`${asin}|${matrix.dates[index - 1]}`) : undefined
    return { date, point, failure: point || matrix.position !== 'or' ? undefined : failures.get(`${asin}|${date}`), trend: compareRanks(point, previous), pageLabel: pageLabel(point) }
  }) }))
}
export function lines(text: string, uppercase = false): string[] {
  const entries = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  return [...new Set(uppercase ? entries.map(line => line.toUpperCase()) : entries)]
}
export function dateBefore(end: string, days: number): string {
  return new Date(Date.parse(`${end}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10)
}
