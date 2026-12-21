import { imageUrlOrNull } from '../../../api/keywordMonitoring'
import { cssToken } from '../../../components/metrics/chartTypes'
import { EXPORT_LAYOUT, planExportPages, planSingleExportPage, RankExportError, type ExportPage, type RankExportSheet } from './rankExport'

const FONT = '"Segoe UI", "Microsoft YaHei", Arial, sans-serif'
const WORD_FONT = `600 14px ${FONT}`
const LINE_HEIGHT = 19
export interface ExportLabels {
  title: string
  subtitle: string
  keyword: string
  asin: string
  noDates: string
  /** Text of a recorded request failure (requestFailed). */
  failed: string
  /** Optional distinct texts for the other recorded reasons; they fall back to `failed` only for legacy callers. */
  noData?: string
  notSent?: string
  page: (index: number, total: number) => string
  site?: (siteCode: string) => string
}
export interface ExportImage { blob: Blob; width: number; height: number }
export const EXPORT_THUMBNAIL_SIZE = 28

/** Load each stored URL once, anonymously with CORS; never taint the export by retrying without CORS. */
export async function loadExportThumbnails(sheet: RankExportSheet, signal: AbortSignal,
  makeImage: () => HTMLImageElement = () => new Image(), timeoutMs = 5000): Promise<Map<string, HTMLImageElement>> {
  signal.throwIfAborted()
  const urls = [...new Set(sheet.groups.flatMap(group => group.rows.map(row => imageUrlOrNull(row.imageUrl)))
    .filter((url): url is string => url !== null))]
  const images = new Map<string, HTMLImageElement>()
  if (!urls.length) return images
  let next = 0
  async function worker() {
    while (next < urls.length) {
      signal.throwIfAborted()
      const url = urls[next++]!
      const image = await new Promise<HTMLImageElement | null>((resolve, reject) => {
        const candidate = makeImage()
        let settled = false
        function finish(loaded: boolean) {
          if (settled) return
          settled = true; clearTimeout(timer); signal.removeEventListener('abort', abort)
          candidate.onload = null; candidate.onerror = null
          if (!loaded) candidate.removeAttribute('src')
          if (signal.aborted) reject(signal.reason)
          else resolve(loaded ? candidate : null)
        }
        const abort = () => finish(false)
        const timer = setTimeout(() => finish(false), timeoutMs)
        signal.addEventListener('abort', abort, { once: true })
        candidate.crossOrigin = 'anonymous'; candidate.referrerPolicy = 'no-referrer'; candidate.decoding = 'async'
        candidate.onload = () => finish(candidate.naturalWidth > 0 && candidate.naturalHeight > 0)
        candidate.onerror = () => finish(false)
        try { candidate.src = url } catch { finish(false) }
      })
      if (image) images.set(url, image)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, urls.length) }, worker))
  signal.throwIfAborted()
  return images
}

/** Prefer spaces, but also wrap unbroken words/CJK without dropping characters or splitting surrogate pairs. */
export function wrapExportText(text: string, maxWidth: number, measure: (text: string) => number): string[] {
  const lines: string[] = []
  let line = ''
  for (const char of text) {
    line += char
    while (measure(line) > maxWidth && [...line].length > 1) {
      const chars = [...line], space = chars.slice(0, -1).lastIndexOf(' ')
      const cut = space > 0 ? space : chars.length - 1
      lines.push(chars.slice(0, cut).join('').trimEnd())
      line = chars.slice(cut + (space > 0 ? 1 : 0)).join('')
    }
  }
  if (line || !lines.length) lines.push(line)
  return lines
}

export function drawRankExportPage(ctx: CanvasRenderingContext2D, sheet: RankExportSheet, page: ExportPage,
  labels: ExportLabels, titleLines: string[], subtitleLines: string[], words: ReadonlyMap<string, string[]>, index: number, total: number,
  thumbnails: ReadonlyMap<string, HTMLImageElement> = new Map()) {
  const l = EXPORT_LAYOUT, dates = sheet.dates.length ? sheet.dates.map(day => day.slice(5).replace('-', '/')) : [labels.noDates]
  const panelBg = cssToken('--yfn-surface-panel', '#ffffff')
  const headBg = cssToken('--yfn-table-head-bg', '#f1f5f9')
  const siteHeadBg = cssToken('--yfn-brand-50', '#e8f1ff')
  const subtleBg = cssToken('--yfn-surface-subtle', '#f8fafc')
  const border = cssToken('--yfn-table-border', '#d0d7e2')
  const text = cssToken('--yfn-text-primary', '#1f2a37')
  const secondaryText = cssToken('--yfn-text-secondary', '#4b596b')
  const mutedText = cssToken('--yfn-text-muted', '#758395')
  ctx.fillStyle = panelBg; ctx.fillRect(0, 0, page.width, page.height)
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = text
  ctx.font = `600 20px ${FONT}`
  titleLines.forEach((line, i) => ctx.fillText(line, l.padding, l.padding + 12 + i * 25))
  ctx.font = `13px ${FONT}`; ctx.fillStyle = secondaryText
  const subtitleY = l.padding + titleLines.length * 25 + 8
  subtitleLines.forEach((line, i) => ctx.fillText(line, l.padding, subtitleY + i * 18))
  ctx.textAlign = 'right'
  ctx.fillText(labels.page(index + 1, total), page.width - l.padding, page.tableTop - 13)
  function cell(value: string, x: number, y: number, width: number, height: number, bg = panelBg, fg = text, font = WORD_FONT) {
    ctx.fillStyle = bg; ctx.fillRect(x, y, width, height)
    ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, width, height)
    ctx.font = font; ctx.fillStyle = fg; ctx.textAlign = 'center'
    ctx.fillText(value, x + width / 2, y + height / 2, width - 12)
  }
  const asinX = l.padding + l.keywordWidth, dateX = asinX + l.asinWidth
  cell(labels.keyword, l.padding, page.tableTop, l.keywordWidth, l.headerHeight, headBg)
  cell(labels.asin, asinX, page.tableTop, l.asinWidth, l.headerHeight, headBg)
  dates.forEach((day, i) => cell(day, dateX + i * l.dateWidth, page.tableTop, l.dateWidth, l.headerHeight, headBg))
  for (const header of page.siteHeaders ?? []) {
    cell(labels.site?.(header.siteCode) ?? header.siteCode, l.padding, header.y, page.width - l.padding * 2,
      l.siteHeaderHeight, siteHeadBg, text, `600 15px ${FONT}`)
  }
  const colors = {
    up: [cssToken('--yfn-trend-up-bg', '#e1ecfd'), cssToken('--yfn-trend-up-fg', '#1c4fc0')],
    down: [cssToken('--yfn-trend-down-bg', '#fdecec'), cssToken('--yfn-trend-down-fg', '#b42318')],
    same: [cssToken('--yfn-gray-100', '#dfe7f2'), cssToken('--yfn-text-secondary', '#465b78')],
  } as const
  const gapNoData = { fill: subtleBg, ink: secondaryText }
  const gapNotSent = { fill: cssToken('--yfn-warning-50', '#fef7e6'), ink: cssToken('--yfn-warning-600', '#a16216') }
  const gapFailed = { fill: cssToken('--yfn-danger-50', '#fdecec'), ink: cssToken('--yfn-danger-600', '#b42318') }
  for (const block of page.blocks) {
    // One cell spans all ASIN rows of this keyword; horizontal row borders begin at the ASIN column.
    cell('', l.padding, block.y, l.keywordWidth, block.height, subtleBg)
    const lines = words.get(block.keyword) ?? [block.keyword]
    ctx.font = WORD_FONT; ctx.fillStyle = text; ctx.textAlign = 'center'
    lines.forEach((line, i) => ctx.fillText(line, l.padding + l.keywordWidth / 2,
      block.y + block.height / 2 + (i - (lines.length - 1) / 2) * LINE_HEIGHT, l.keywordWidth - 20))
    const rowHeight = block.height / block.rows.length
    block.rows.forEach((row, rowIndex) => {
      const y = block.y + rowIndex * rowHeight
      cell('', asinX, y, l.asinWidth, rowHeight)
      const size = EXPORT_THUMBNAIL_SIZE, imageX = asinX + 8, imageY = y + (rowHeight - size) / 2
      const thumbnail = row.imageUrl ? thumbnails.get(row.imageUrl) : undefined
      ctx.fillStyle = subtleBg; ctx.fillRect(imageX, imageY, size, size)
      let drawn = false
      if (thumbnail && thumbnail.naturalWidth > 0 && thumbnail.naturalHeight > 0) {
        const ratio = Math.min(size / thumbnail.naturalWidth, size / thumbnail.naturalHeight)
        const w = thumbnail.naturalWidth * ratio, h = thumbnail.naturalHeight * ratio
        try { ctx.drawImage(thumbnail, imageX + (size - w) / 2, imageY + (size - h) / 2, w, h); drawn = true } catch { /* Keep the ASIN/ranks when an image cannot be drawn. */ }
      }
      if (!drawn) {
        ctx.font = `12px ${FONT}`; ctx.fillStyle = mutedText; ctx.textAlign = 'center'
        ctx.fillText('-', imageX + size / 2, y + rowHeight / 2)
      }
      ctx.font = '13px Consolas, monospace'; ctx.fillStyle = text; ctx.textAlign = 'left'
      ctx.fillText(row.asin, imageX + size + 8, y + rowHeight / 2, l.asinWidth - size - 24)
      dates.forEach((_, column) => {
        const value = row.cells[column], tone = value?.trend ? colors[value.trend] : undefined
        const arrow = value?.trend === 'up' ? ' ↑' : value?.trend === 'down' ? ' ↓' : value?.trend === 'same' ? ' =' : ''
        // A recorded natural failure keeps its reason: no rank supplied / request failed / request not sent.
        const reason = value?.failed ? value.failure : undefined
        const gap = !value?.failed ? undefined
          : reason === 'noData' ? { text: labels.noData ?? labels.failed, ...gapNoData }
          : reason === 'notSent' ? { text: labels.notSent ?? labels.failed, ...gapNotSent }
          : { text: labels.failed, ...gapFailed }
        cell(gap ? gap.text : (value?.label ?? '-') + arrow, dateX + column * l.dateWidth, y, l.dateWidth, rowHeight,
          gap ? gap.fill : tone?.[0] ?? panelBg, gap ? gap.ink : tone?.[1] ?? text,
          gap ? `12px ${FONT}` : WORD_FONT)
      })
    })
  }
}

/** Native PNG encoding with optional CORS-safe product thumbnails; no HTML or third-party screenshot service. */
export async function renderRankExport(sheet: RankExportSheet, labels: ExportLabels, signal: AbortSignal,
  progress: (done: number, total: number) => void = () => {},
  makeCanvas: () => HTMLCanvasElement = () => document.createElement('canvas'),
  makeImage: () => HTMLImageElement = () => new Image()): Promise<ExportImage[]> {
  signal.throwIfAborted()
  const l = EXPORT_LAYOUT, measurement = makeCanvas(), context = measurement.getContext('2d')
  if (!context) throw new RankExportError('image')
  const width = l.padding * 2 + l.keywordWidth + l.asinWidth + Math.max(1, sheet.dates.length) * l.dateWidth
  context.font = WORD_FONT
  const words = new Map(sheet.groups.map(group => [group.keyword, wrapExportText(group.keyword, l.keywordWidth - 24, value => context.measureText(value).width)]))
  context.font = `600 20px ${FONT}`
  const titleLines = wrapExportText(labels.title, width - l.padding * 2, value => context.measureText(value).width)
  context.font = `13px ${FONT}`
  const subtitleLines = wrapExportText(labels.subtitle, width - l.padding * 2 - 100, value => context.measureText(value).width)
  const titleHeight = titleLines.length * 25 + subtitleLines.length * 18 + 28
  const heights = sheet.groups.map(group => words.get(group.keyword)!.length * LINE_HEIGHT + 20)
  let pages: ExportPage[]
  try {
    pages = sheet.siteSnapshots ? [planSingleExportPage(sheet, heights, titleHeight)] : planExportPages(sheet, heights, titleHeight)
  } finally { measurement.width = 0; measurement.height = 0 }
  const images: ExportImage[] = []
  progress(0, pages.length)
  const thumbnails = await loadExportThumbnails(sheet, signal, makeImage)
  for (let index = 0; index < pages.length; index++) {
    signal.throwIfAborted()
    const page = pages[index]!, canvas = makeCanvas(), scale = page.scale ?? l.scale
    canvas.width = Math.floor(page.width * scale); canvas.height = Math.floor(page.height * scale)
    try {
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new RankExportError('image')
      ctx.scale(scale, scale)
      drawRankExportPage(ctx, sheet, page, labels, titleLines, subtitleLines, words, index, pages.length, thumbnails)
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new RankExportError('image')), 'image/png'))
      signal.throwIfAborted()
      images.push({ blob, width: canvas.width, height: canvas.height })
      progress(index + 1, pages.length)
    } finally { canvas.width = 0; canvas.height = 0 }
  }
  return images
}

export function exportFileName(sheet: RankExportSheet, index: number, count: number): string {
  const project = (sheet.snapshot.projectName || sheet.snapshot.scope.projectId).slice(0, 64)
  const siteName = sheet.siteSnapshots ? `all-sites_${sheet.siteSnapshots.map(snapshot => snapshot.scope.siteCode).join('-')}` : sheet.snapshot.scope.siteCode
  const name = [project, siteName, sheet.snapshot.position,
    sheet.dates[0] ?? sheet.snapshot.from, sheet.dates[sheet.dates.length - 1] ?? sheet.snapshot.to].join('_')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
  return `${name}${count > 1 ? `_${index + 1}-${count}` : ''}.png`
}
export function downloadExportImage(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), anchor = document.createElement('a')
  try {
    anchor.href = url; anchor.download = name; anchor.style.display = 'none'
    document.body.appendChild(anchor); anchor.click()
  } finally {
    anchor.remove()
    // A separate download URL survives closing the preview while the browser starts its save operation.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
