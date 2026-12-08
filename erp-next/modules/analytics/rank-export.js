// Keyword-rank export contracts (pure): date range, grouped sheet, paginated layout and the canvas renderer.
// Missing observations stay dashes; nothing is filled in and no server download is used.
import { addDays, isIsoDate } from './common.js'

export const EXPORT_DATE_PRESETS = [['current', '当前矩阵区间'], ['7d', '近7天'], ['14d', '近14天'], ['30d', '近30天'], ['lastMonth', '上月'], ['thisMonth', '本月']]
export const EXPORT_LAYOUT = { padding: 20, keywordWidth: 236, asinWidth: 146, dateWidth: 82, rowHeight: 36, gap: 18, headerHeight: 38, scale: 2 }
const DAY_MS = 86400000

const dayValue = value => {
  if (!isIsoDate(value)) return NaN
  return Date.parse(`${value}T00:00:00Z`)
}

const continuousDates = (from, to) => {
  if (!isIsoDate(from) || !isIsoDate(to)) return []
  const dates = []
  for (let day = dayValue(from); day <= dayValue(to); day += DAY_MS) dates.push(new Date(day).toISOString().slice(0, 10))
  return dates
}

/** Selected preset → inclusive date window. `current` keeps the matrix window the server proved. */
export function exportRange(preset, { from = '', to = '', businessDate = '' } = {}) {
  if (preset === 'current') {
    if (!isIsoDate(from) || !isIsoDate(to) || from > to) throw new Error('当前矩阵区间无效，无法导出')
    return { from, to }
  }
  if (!isIsoDate(businessDate)) throw new Error('缺少业务日，无法计算导出区间')
  let end = businessDate
  if (preset === 'thisMonth') return { from: `${businessDate.slice(0, 7)}-01`, to: end }
  if (preset === 'lastMonth') {
    const first = `${businessDate.slice(0, 7)}-01`
    end = addDays(first, -1)
    return { from: `${end.slice(0, 7)}-01`, to: end }
  }
  const days = { '7d': 7, '14d': 14, '30d': 30 }[preset]
  if (!days) throw new Error('未知的导出区间')
  return { from: addDays(end, -(days - 1)), to: end }
}

/** The ranks read accepts at most 30 days per request; longer presets are read in consecutive parts. */
export function exportQueryRanges(from, to) {
  const days = (dayValue(to) - dayValue(from)) / DAY_MS + 1
  if (!Number.isInteger(days) || days < 1) throw new Error('导出区间无效')
  const ranges = []
  for (let cursor = from; cursor <= to;) {
    const end = [addDays(cursor, 29), to].sort()[0]
    ranges.push({ from: cursor, to: end })
    cursor = addDays(end, 1)
  }
  return ranges
}

const sameList = (left, right) => left.length === right.length && left.every((value, index) => value === right[index])
const pageLabelOf = point => (point && (point.page !== null || point.pageRank !== null) ? `P${point.page ?? '—'}-${point.pageRank ?? '—'}` : '')

/** Trend of one cell against the previous date of the same ASIN (page first, then position inside the page). */
function trendOf(point, previous) {
  if (!point || !previous || point.page === null || previous.page === null) return ''
  if (Date.parse(`${point.date}T00:00:00Z`) - Date.parse(`${previous.date}T00:00:00Z`) !== DAY_MS) return ''
  if (point.page !== previous.page) return point.page < previous.page ? 'up' : 'down'
  if (point.pageRank === null || previous.pageRank === null) return ''
  return point.pageRank < previous.pageRank ? 'up' : point.pageRank > previous.pageRank ? 'down' : 'same'
}

/** ASIN rows of one keyword for the continuous date axis; missing points and failures stay explicit. */
export function matrixRows(matrix, dates) {
  const points = new Map((matrix.rows || []).map(point => [`${point.asin}|${point.date}`, point]))
  const failures = new Map((matrix.naturalFailures || []).map(failure => [`${failure.asin}|${failure.date}`, failure]))
  return (matrix.asins || []).map(asin => {
    const image = matrix.productImages?.find(item => item.asin === asin && item.imageUrl)?.imageUrl || null
    return {
      asin,
      imageUrl: image,
      cells: dates.map((date, index) => {
        const point = points.get(`${asin}|${date}`)
        const previous = index > 0 ? points.get(`${asin}|${dates[index - 1]}`) : undefined
        return {
          label: pageLabelOf(point) || '—',
          trend: trendOf(point, previous),
          failed: !point && matrix.position === 'or' && failures.has(`${asin}|${date}`),
        }
      }),
    }
  })
}

function validateMatrix(matrix, expected) {
  if (!matrix || matrix.projectId !== expected.projectId || matrix.siteCode !== expected.siteCode ||
      matrix.keyword !== expected.keyword || matrix.position !== expected.position ||
      !expected.asins.every(asin => (matrix.asins || []).includes(asin)) ||
      (expected.providerId && matrix.providerId !== expected.providerId) ||
      (matrix.range && (matrix.range.from !== expected.from || matrix.range.to !== expected.to))) {
    throw new Error(`${expected.keyword}：排名响应与配置/区间不一致，已停止导出`)
  }
}

/**
 * Grouped export sheet: one block per keyword over a continuous date axis.
 * `pairs` (asin + keyword) limits the rows when only the enabled collection combinations are exported.
 */
export function buildExportSheet({ projectId, siteCode, projectName, position, providerId, keywords, asins, from, to, businessDate, matrices, pairs = null }) {
  if (!keywords.length || !asins.length) throw new Error('没有可导出的关键词或 ASIN')
  if (matrices.length !== keywords.length) throw new Error('排名响应数量与关键词不一致，已停止导出')
  const allowed = pairs === null ? null : new Set(pairs.map(pair => `${pair.asin}\u001f${pair.keyword.toUpperCase()}`))
  const groups = keywords.map((keyword, index) => {
    const matrix = matrices[index]
    validateMatrix(matrix, { projectId, siteCode, keyword, position, providerId, asins, from, to })
    const rows = matrixRows(matrix, continuousDates(from, to)).filter(row => allowed === null || allowed.has(`${row.asin}\u001f${keyword.toUpperCase()}`))
    if (!rows.length) throw new Error(`${keyword}：没有可导出的 ASIN 行`)
    return { keyword, rows }
  })
  return { projectId, siteCode, projectName, position, from, to, businessDate, dates: continuousDates(from, to), groups }
}

/** Text wrapped by measured width, including unbroken words/CJK (never drops characters). */
export function wrapText(text, maxWidth, measure) {
  const lines = []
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

/**
 * Split the sheet into raster-safe pages. A keyword block is kept whole whenever it fits; a longer block is
 * continued on the next page with its keyword cell repeated. Rows are never dropped.
 */
export function planPages(sheet, { titleHeight = 0, scale = EXPORT_LAYOUT.scale, maxPixels = 32000000, maxSide = 16000 } = {}) {
  const l = EXPORT_LAYOUT
  const width = l.padding * 2 + l.keywordWidth + l.asinWidth + Math.max(1, sheet.dates.length) * l.dateWidth
  const tableTop = l.padding + titleHeight
  const bodyTop = tableTop + l.headerHeight
  const maxHeight = Math.floor(Math.min(maxSide / scale, maxPixels / (width * scale * scale)))
  const bodyLimit = maxHeight - bodyTop - l.padding
  if (width * scale > maxSide || bodyLimit < l.rowHeight) throw new Error('导出尺寸超出画布上限')
  const pages = []
  let blocks = [], y = bodyTop
  const flush = () => {
    if (blocks.length) pages.push({ blocks, width, height: Math.ceil(y + l.padding), tableTop })
    blocks = []; y = bodyTop
  }
  for (const group of sheet.groups) {
    const height = group.rows.length * l.rowHeight
    if (height <= bodyLimit) {
      if (y + (blocks.length ? l.gap : 0) + height + l.padding > maxHeight) flush()
      if (blocks.length) y += l.gap
      blocks.push({ keyword: group.keyword, rows: group.rows, y, height }); y += height
    } else {
      flush()
      const capacity = Math.floor(bodyLimit / l.rowHeight)
      for (let start = 0; start < group.rows.length; start += capacity) {
        const rows = group.rows.slice(start, start + capacity)
        blocks.push({ keyword: group.keyword, rows, y, height: rows.length * l.rowHeight }); y += rows.length * l.rowHeight
        if (start + capacity < group.rows.length) flush()
      }
    }
  }
  flush()
  if (!pages.length) throw new Error('没有可导出的页面')
  return pages
}

/** Loads product thumbnails anonymously; a failed or non-CORS image is simply omitted (dash stays). */
export async function loadThumbnails(sheet, signal, timeoutMs = 5000, makeImage = () => new Image()) {
  const urls = [...new Set(sheet.groups.flatMap(group => group.rows.map(row => row.imageUrl)).filter(Boolean))]
  const images = new Map()
  if (!urls.length) return images
  let next = 0
  const worker = async () => {
    while (next < urls.length) {
      if (signal?.aborted) return
      const url = urls[next++]
      const image = await new Promise(resolve => {
        const candidate = makeImage()
        let settled = false
        const finish = ok => {
          if (settled) return
          settled = true; clearTimeout(timer)
          candidate.onload = null; candidate.onerror = null
          resolve(ok ? candidate : null)
        }
        const timer = setTimeout(() => finish(false), timeoutMs)
        candidate.crossOrigin = 'anonymous'; candidate.referrerPolicy = 'no-referrer'
        candidate.onload = () => finish(candidate.naturalWidth > 0 && candidate.naturalHeight > 0)
        candidate.onerror = () => finish(false)
        try { candidate.src = url } catch { finish(false) }
      })
      if (image) images.set(url, image)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, urls.length) }, worker))
  return images
}

const FONT = '"Segoe UI", "Microsoft YaHei", Arial, sans-serif'
const WORD_FONT = `600 14px ${FONT}`
const LINE_HEIGHT = 19

/** Draws one planned page; the caller owns scaling and PNG encoding. */
export function drawPage(ctx, sheet, page, labels, titleLines, subtitleLines, words, index, total, thumbnails = new Map()) {
  const l = EXPORT_LAYOUT
  const dates = sheet.dates.length ? sheet.dates.map(day => day.slice(5).replace('-', '/')) : [labels.noDates]
  const border = '#d6dee8', text = '#253246'
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, page.width, page.height)
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = text
  ctx.font = `600 20px ${FONT}`
  titleLines.forEach((line, i) => ctx.fillText(line, l.padding, l.padding + 12 + i * 25))
  ctx.font = `13px ${FONT}`; ctx.fillStyle = '#5b6778'
  const subtitleY = l.padding + titleLines.length * 25 + 8
  subtitleLines.forEach((line, i) => ctx.fillText(line, l.padding, subtitleY + i * 18))
  ctx.textAlign = 'right'
  ctx.fillText(labels.page(index + 1, total), page.width - l.padding, page.tableTop - 13)
  const cell = (value, x, y, width, height, bg = '#ffffff', fg = text, font = WORD_FONT) => {
    ctx.fillStyle = bg; ctx.fillRect(x, y, width, height)
    ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, width, height)
    ctx.font = font; ctx.fillStyle = fg; ctx.textAlign = 'center'
    ctx.fillText(value, x + width / 2, y + height / 2, width - 12)
  }
  const asinX = l.padding + l.keywordWidth, dateX = asinX + l.asinWidth
  cell(labels.keyword, l.padding, page.tableTop, l.keywordWidth, l.headerHeight, '#eaf0f7')
  cell(labels.asin, asinX, page.tableTop, l.asinWidth, l.headerHeight, '#eaf0f7')
  dates.forEach((day, i) => cell(day, dateX + i * l.dateWidth, page.tableTop, l.dateWidth, l.headerHeight, '#eaf0f7'))
  const colors = { up: ['#e8f5ec', '#237544'], down: ['#fdecec', '#b53d3d'], same: ['#e9f1ff', '#315fa8'] }
  for (const block of page.blocks) {
    cell('', l.padding, block.y, l.keywordWidth, block.height, '#f4f7fb')
    const lines = words.get(block.keyword) || [block.keyword]
    ctx.font = WORD_FONT; ctx.fillStyle = text; ctx.textAlign = 'center'
    lines.forEach((line, i) => ctx.fillText(line, l.padding + l.keywordWidth / 2,
      block.y + block.height / 2 + (i - (lines.length - 1) / 2) * LINE_HEIGHT, l.keywordWidth - 20))
    const rowHeight = block.height / block.rows.length
    block.rows.forEach((row, rowIndex) => {
      const y = block.y + rowIndex * rowHeight
      cell('', asinX, y, l.asinWidth, rowHeight)
      const size = 28, imageX = asinX + 8, imageY = y + (rowHeight - size) / 2
      const thumbnail = row.imageUrl ? thumbnails.get(row.imageUrl) : undefined
      ctx.fillStyle = '#f4f7fb'; ctx.fillRect(imageX, imageY, size, size)
      let drawn = false
      if (thumbnail && thumbnail.naturalWidth > 0 && thumbnail.naturalHeight > 0) {
        const ratio = Math.min(size / thumbnail.naturalWidth, size / thumbnail.naturalHeight)
        const w = thumbnail.naturalWidth * ratio, h = thumbnail.naturalHeight * ratio
        try { ctx.drawImage(thumbnail, imageX + (size - w) / 2, imageY + (size - h) / 2, w, h); drawn = true } catch { /* the ASIN/ranks stay without the image */ }
      }
      if (!drawn) {
        ctx.font = `12px ${FONT}`; ctx.fillStyle = '#8590a1'; ctx.textAlign = 'center'
        ctx.fillText('-', imageX + size / 2, y + rowHeight / 2)
      }
      ctx.font = '13px Consolas, monospace'; ctx.fillStyle = text; ctx.textAlign = 'left'
      ctx.fillText(row.asin, imageX + size + 8, y + rowHeight / 2, l.asinWidth - size - 24)
      dates.forEach((_, column) => {
        const value = row.cells[column], tone = value?.trend ? colors[value.trend] : undefined
        const arrow = value?.trend === 'up' ? ' ↑' : value?.trend === 'down' ? ' ↓' : value?.trend === 'same' ? ' =' : ''
        cell(value?.failed ? labels.failed : `${value?.label ?? '—'}${arrow}`, dateX + column * l.dateWidth, y, l.dateWidth, rowHeight,
          value?.failed ? '#fff4f4' : (tone ? tone[0] : '#ffffff'), value?.failed ? '#b53d3d' : (tone ? tone[1] : text),
          value?.failed ? `12px ${FONT}` : WORD_FONT)
      })
    })
  }
}

/** Plan, draw and encode every page as a PNG blob inside the browser (no server download). */
export async function renderPages(sheet, { title, subtitle, keyword = '关键词', asinLabel = 'ASIN', noDates = '无日期', failed = '缺观测', page, signal, onProgress, makeCanvas = () => document.createElement('canvas') } = {}) {
  const measurement = makeCanvas(), context = measurement?.getContext?.('2d')
  if (!context) throw new Error('当前浏览器无法生成 PNG 画布')
  const l = EXPORT_LAYOUT
  const width = l.padding * 2 + l.keywordWidth + l.asinWidth + Math.max(1, sheet.dates.length) * l.dateWidth
  context.font = WORD_FONT
  const words = new Map(sheet.groups.map(group => [group.keyword, wrapText(group.keyword, l.keywordWidth - 24, value => context.measureText(value).width)]))
  context.font = `600 20px ${FONT}`
  const titleLines = wrapText(title, width - l.padding * 2, value => context.measureText(value).width)
  context.font = `13px ${FONT}`
  const subtitleLines = wrapText(subtitle, width - l.padding * 2 - 100, value => context.measureText(value).width)
  const titleHeight = titleLines.length * 25 + subtitleLines.length * 18 + 28
  measurement.width = 0; measurement.height = 0
  const pages = planPages(sheet, { titleHeight })
  const thumbnails = await loadThumbnails(sheet, signal)
  const images = []
  for (let index = 0; index < pages.length; index += 1) {
    if (signal?.aborted) throw new Error('导出已取消')
    const canvas = makeCanvas(), plan = pages[index], scale = l.scale
    canvas.width = Math.floor(plan.width * scale); canvas.height = Math.floor(plan.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('当前浏览器无法生成 PNG 画布')
    ctx.scale(scale, scale)
    drawPage(ctx, sheet, plan, { keyword, asin: asinLabel, noDates, failed, page: page || ((done, total) => `${done}/${total}`) },
      titleLines, subtitleLines, words, index, pages.length, thumbnails)
    const blob = await new Promise((resolve, reject) => canvas.toBlob(value => (value ? resolve(value) : reject(new Error('PNG 编码失败'))), 'image/png'))
    images.push({ blob, width: canvas.width, height: canvas.height })
    onProgress?.(index + 1, pages.length)
  }
  return images
}

export function exportFileName(sheet, index, count) {
  const project = (sheet.projectName || sheet.projectId || '').slice(0, 64)
  const name = [project, sheet.siteCode, sheet.position, sheet.from, sheet.to]
    .join('_').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
  return `${name}${count > 1 ? `_${index + 1}-${count}` : ''}.png`
}
