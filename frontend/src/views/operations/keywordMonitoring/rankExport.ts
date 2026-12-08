import { fetchMonitor, fetchRanks, type MonitorProvider, type RankMatrix, type RankPosition } from '../../../api/keywordMonitoring'
import { SITE_CODES } from '../../../api/operations'
import type { ScopeRef, SiteCode } from '../../../types/operations'
import { dateBefore, matrixRows, type RankTrend } from './rankMatrix'

export const EXPORT_DATE_PRESETS = ['current', '7d', '14d', '30d', 'lastMonth', 'thisMonth'] as const
export type ExportDatePreset = typeof EXPORT_DATE_PRESETS[number]
export interface KeywordExportRequest {
  scope: ScopeRef
  projectName: string
  position: RankPosition
  allKeywords: boolean
  keyword: string
  rangeMode: 'auto' | 'custom'
  startDate: string
  endDate: string
  /** Present only for the explicit all-project-sites action. Never query sites outside this project list. */
  siteCodes?: SiteCode[]
  datePreset?: ExportDatePreset
}
export interface ExportSnapshot {
  scope: ScopeRef
  projectName: string
  position: RankPosition
  providerId?: MonitorProvider
  keywords: string[]
  asins: string[]
  from: string
  to: string
  fullDateAxis?: boolean
}
/** `failed` = a recorded natural failure exists; `failure` keeps its reason so noData / requestFailed / notSent stay distinct. */
export interface ExportCell { label: string; trend: RankTrend; failed: boolean; failure?: 'noData' | 'requestFailed' | 'notSent' }
export interface ExportRow { asin: string; imageUrl: string | null; cells: ExportCell[] }
export interface ExportGroup { keyword: string; rows: ExportRow[]; siteCode?: SiteCode }
export interface RankExportSheet {
  snapshot: ExportSnapshot
  /** Continuous layout axis only: missing cells are dashes, not invented rank observations. */
  dates: string[]
  groups: ExportGroup[]
  /** Each site keeps its own provider, ASIN and keyword identity; never merge same-named cross-site groups. */
  siteSnapshots?: ExportSnapshot[]
}
export class RankExportError extends Error {
  constructor(readonly code: 'empty' | 'range' | 'changed' | 'image' | 'size') { super(code) }
}

const DAY_MS = 86_400_000
function dayValue(value: string): number {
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
function continuousDates(from?: string, to?: string): string[] {
  if (!from || !to) return []
  const dates: string[] = []
  for (let day = dayValue(from); day <= dayValue(to); day += DAY_MS) dates.push(new Date(day).toISOString().slice(0, 10))
  return dates
}
/** Preserve the API's 30-day limit; the 31st calendar day is read separately, without overlapping facts. */
export function exportQueryRanges(from: string, to: string) {
  const days = (dayValue(to) - dayValue(from)) / DAY_MS + 1
  if (!Number.isInteger(days) || days < 1 || days > 31) throw new RankExportError('range')
  const ranges: { from: string; to: string }[] = []
  for (let cursor = from; cursor <= to;) {
    const end = [dateBefore(cursor, -29), to].sort()[0]!
    ranges.push({ from: cursor, to: end }); cursor = dateBefore(end, -1)
  }
  return ranges
}
function sameList(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}
function validateMatrix(snapshot: ExportSnapshot, matrix: RankMatrix, keyword: string) {
  if (matrix.projectId !== snapshot.scope.projectId || matrix.siteCode !== snapshot.scope.siteCode ||
      matrix.keyword !== keyword || matrix.position !== snapshot.position || !sameList(matrix.asins, snapshot.asins) ||
      (snapshot.providerId !== undefined && matrix.providerId !== snapshot.providerId) ||
      matrix.range?.from !== snapshot.from || matrix.range.to !== snapshot.to ||
      matrix.dates.some(day => !Number.isFinite(dayValue(day)) || day < snapshot.from || day > snapshot.to) ||
      matrix.rows.some(point => !snapshot.asins.includes(point.asin) || !matrix.dates.includes(point.date)) ||
      new Set(matrix.rows.map(point => `${point.asin}|${point.date}`)).size !== matrix.rows.length) {
    throw new RankExportError('changed')
  }
}

export function buildRankExport(snapshot: ExportSnapshot, matrices: RankMatrix[]): RankExportSheet {
  if (!snapshot.keywords.length || !snapshot.asins.length) throw new RankExportError('empty')
  if (matrices.length !== snapshot.keywords.length) throw new RankExportError('changed')
  matrices.forEach((matrix, index) => validateMatrix(snapshot, matrix, snapshot.keywords[index]!))
  const observed = [...new Set(matrices.flatMap(matrix => matrix.dates))].sort()
  const dates = snapshot.fullDateAxis ? continuousDates(snapshot.from, snapshot.to) : continuousDates(observed[0], observed.at(-1))
  return { snapshot, dates, groups: matrices.map(matrix => ({ keyword: matrix.keyword,
    rows: matrixRows({ ...matrix, dates }).map(row => ({ asin: row.asin, imageUrl: row.imageUrl, cells: row.cells.map(cell => ({
      label: cell.pageLabel || '-', trend: cell.trend, failed: !!cell.failure, ...(cell.failure ? { failure: cell.failure.reason } : {}),
    })) })),
  })) }
}

export interface ExportTransport { monitor: typeof fetchMonitor; ranks: typeof fetchRanks }
/** GET-only, at most two rank reads globally, fixed project/range, no retries or incomplete image. */
export async function loadRankExport(request: KeywordExportRequest, signal: AbortSignal,
  progress: (done: number, total: number) => void = () => {},
  transport: ExportTransport = { monitor: fetchMonitor, ranks: fetchRanks }): Promise<RankExportSheet> {
  signal.throwIfAborted()
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener('abort', cancel, { once: true })
  const allSites = request.siteCodes !== undefined
  const requestedSites = request.siteCodes ?? [request.scope.siteCode]
  try {
    if (!requestedSites.length || new Set(requestedSites).size !== requestedSites.length ||
        requestedSites.some(site => !SITE_CODES.includes(site))) throw new RankExportError('changed')
    const sites = allSites ? SITE_CODES.filter(site => requestedSites.includes(site)) : requestedSites
    const snapshots: ExportSnapshot[] = []
    let businessDate: string | undefined
    for (const siteCode of sites) {
      controller.signal.throwIfAborted()
      const scope = { projectId: request.scope.projectId, siteCode }
      const state = await transport.monitor(scope, controller.signal)
      controller.signal.throwIfAborted()
      if (state.config.projectId !== scope.projectId || state.config.siteCode !== siteCode ||
          (businessDate !== undefined && state.businessDate !== businessDate)) throw new RankExportError('changed')
      businessDate = state.businessDate
      if (!state.config.asins.length || !state.config.keywords.length) {
        if (allSites) continue
        throw new RankExportError('empty')
      }
      const keywords = allSites || request.allKeywords ? [...state.config.keywords] : [request.keyword]
      if (keywords.some(word => !state.config.keywords.includes(word)) || new Set(keywords).size !== keywords.length) throw new RankExportError('changed')
      snapshots.push({ scope, projectName: request.projectName, position: request.position,
        providerId: state.config.providerId, keywords, asins: [...state.config.asins],
        fullDateAxis: request.datePreset !== undefined && request.datePreset !== 'current',
        ...exportRange(request.rangeMode, request.startDate, request.endDate, businessDate, request.datePreset) })
    }
    if (!snapshots.length) throw new RankExportError('empty')
    const matrices = snapshots.map(snapshot => new Array<RankMatrix>(snapshot.keywords.length))
    const jobs = snapshots.flatMap((snapshot, siteIndex) => snapshot.keywords.map((keyword, keywordIndex) => ({ snapshot, siteIndex, keyword, keywordIndex })))
    let next = 0, done = 0
    progress(done, jobs.length)
    async function worker() {
      try {
        while (next < jobs.length) {
          controller.signal.throwIfAborted()
          const { snapshot, siteIndex, keyword, keywordIndex } = jobs[next++]!
          const parts: RankMatrix[] = []
          for (const range of exportQueryRanges(snapshot.from, snapshot.to)) {
            controller.signal.throwIfAborted()
            const matrix = await transport.ranks(snapshot.scope, keyword, snapshot.position, range.from, range.to, controller.signal, snapshot.providerId)
            controller.signal.throwIfAborted()
            validateMatrix({ ...snapshot, ...range }, matrix, keyword)
            parts.push(matrix)
          }
          const first = parts[0]!
          matrices[siteIndex]![keywordIndex] = { ...first,
            range: { from: snapshot.from, to: snapshot.to, maxDays: first.range?.maxDays ?? null },
            dates: [...new Set(parts.flatMap(part => part.dates))].sort(), rows: parts.flatMap(part => part.rows),
            naturalFailures: parts.flatMap(part => part.naturalFailures ?? []),
            productImages: snapshot.asins.map(asin => ({ asin,
              imageUrl: parts.map(part => part.productImages?.find(image => image.asin === asin)?.imageUrl).find(Boolean) ?? null })),
          }
          progress(++done, jobs.length)
        }
      } catch (error) { controller.abort(); throw error }
    }
    await Promise.all(Array.from({ length: Math.min(2, jobs.length) }, worker))
    controller.signal.throwIfAborted()
    const sheets = snapshots.map((snapshot, index) => buildRankExport(snapshot, matrices[index]!))
    if (!allSites) return sheets[0]!
    const observed = sheets.flatMap(sheet => sheet.dates).sort()
    const dates = continuousDates(observed[0], observed.at(-1))
    return { snapshot: snapshots[0]!, siteSnapshots: snapshots, dates,
      groups: sheets.flatMap(sheet => {
        const columns = new Map(sheet.dates.map((day, index) => [day, index]))
        return sheet.groups.map(group => ({ ...group, siteCode: sheet.snapshot.scope.siteCode,
          rows: group.rows.map(row => ({ ...row, cells: dates.map(day => {
            const column = columns.get(day)
            return column === undefined ? { label: '-', trend: '' as const, failed: false } : row.cells[column]!
          }) })),
        }))
      }),
    }
  } catch (error) {
    controller.abort()
    throw error
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export const EXPORT_LAYOUT = { padding: 20, keywordWidth: 236, asinWidth: 146, dateWidth: 82, rowHeight: 36, gap: 18, headerHeight: 38, siteHeaderHeight: 30, scale: 2 } as const
export interface ExportBlock { keyword: string; rows: ExportRow[]; y: number; height: number }
export interface ExportPage {
  blocks: ExportBlock[]; width: number; height: number; tableTop: number; scale?: number
  siteHeaders?: { siteCode: SiteCode; y: number }[]
}

/** All-project-sites exports are one complete image; scale to fit, never paginate or discard rows. */
export function planSingleExportPage(sheet: RankExportSheet, labelHeights: readonly number[], titleHeight: number,
  limits = { maxPixels: 32_000_000, maxSide: 16_000 }): ExportPage {
  const l = EXPORT_LAYOUT
  const width = l.padding * 2 + l.keywordWidth + l.asinWidth + Math.max(1, sheet.dates.length) * l.dateWidth
  const tableTop = l.padding + titleHeight, blocks: ExportBlock[] = [], siteHeaders: NonNullable<ExportPage['siteHeaders']> = []
  let y = tableTop + l.headerHeight, previous: SiteCode | undefined
  sheet.groups.forEach((group, index) => {
    const siteCode = group.siteCode ?? sheet.snapshot.scope.siteCode
    if (!group.rows.length) throw new RankExportError('empty')
    if (index) y += l.gap
    if (siteCode !== previous) { siteHeaders.push({ siteCode, y }); y += l.siteHeaderHeight; previous = siteCode }
    const height = Math.max(group.rows.length * l.rowHeight, labelHeights[index] ?? l.rowHeight)
    blocks.push({ keyword: group.keyword, rows: group.rows, y, height }); y += height
  })
  const height = Math.ceil(y + l.padding)
  const scale = Math.min(l.scale, limits.maxSide / width, limits.maxSide / height, Math.sqrt(limits.maxPixels / (width * height)))
  if (!blocks.length || !Number.isFinite(scale) || scale < 0.5) throw new RankExportError('size')
  return { blocks, width, height, tableTop, siteHeaders, scale }
}
/** Split only when raster limits require it. Keep complete keyword groups together where possible; never drop rows. */
export function planExportPages(sheet: RankExportSheet, labelHeights: readonly number[], titleHeight: number,
  limits = { maxPixels: 32_000_000, maxSide: 16_000 }): ExportPage[] {
  const l = EXPORT_LAYOUT
  const width = l.padding * 2 + l.keywordWidth + l.asinWidth + Math.max(1, sheet.dates.length) * l.dateWidth
  const tableTop = l.padding + titleHeight, bodyTop = tableTop + l.headerHeight
  const maxHeight = Math.floor(Math.min(limits.maxSide / l.scale, limits.maxPixels / (width * l.scale * l.scale)))
  const bodyLimit = maxHeight - bodyTop - l.padding
  if (width * l.scale > limits.maxSide || bodyLimit < l.rowHeight) throw new RankExportError('size')
  const pages: ExportPage[] = []
  let blocks: ExportBlock[] = [], y = bodyTop
  function flush() {
    if (blocks.length) pages.push({ blocks, width, height: Math.ceil(y + l.padding), tableTop })
    blocks = []; y = bodyTop
  }
  sheet.groups.forEach((group, index) => {
    const labelHeight = labelHeights[index] ?? l.rowHeight
    if (labelHeight > bodyLimit || !group.rows.length) throw new RankExportError('size')
    const height = Math.max(group.rows.length * l.rowHeight, labelHeight)
    if (height <= bodyLimit) {
      if (y + (blocks.length ? l.gap : 0) + height + l.padding > maxHeight) flush()
      if (blocks.length) y += l.gap
      blocks.push({ keyword: group.keyword, rows: group.rows, y, height }); y += height
    } else {
      flush()
      const capacity = Math.floor(bodyLimit / l.rowHeight)
      for (let start = 0; start < group.rows.length; start += capacity) {
        const rows = group.rows.slice(start, start + capacity), blockHeight = Math.max(rows.length * l.rowHeight, labelHeight)
        blocks.push({ keyword: group.keyword, rows, y, height: blockHeight }); y += blockHeight
        if (start + capacity < group.rows.length) flush()
      }
    }
  })
  flush()
  return pages
}
