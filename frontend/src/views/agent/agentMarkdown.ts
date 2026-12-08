// Safe Markdown subset for assistant replies. Pure, dependency-free, no DOM and no HTML strings.
// The parser only produces a typed tree; AgentMarkdownView.ts turns that tree into Vue vnodes. Every piece of text reaches the
// page as a text node, so literal HTML in a reply (<script>, <img onerror>, <a href=javascript:...>) is DISPLAYED, never inserted.
// Links are limited to http(s)/mailto, images are never fetched (a labelled placeholder is rendered), and every nesting and
// size is bounded so a hostile or runaway reply cannot hang the page.
//
// Supported: ATX headings, paragraphs (single newlines are line breaks), bullet/ordered/task lists with nesting, block quotes,
// fenced code (with language), GFM pipe tables with alignment, horizontal rules, inline code, bold, italic, strikethrough,
// links, autolinks and bare http(s) URLs, backslash escapes. Streaming-friendly: an unterminated fence is rendered as far as it
// has arrived and the block is flagged `closed: false`.

export type MdAlign = 'left' | 'center' | 'right' | null

export type MdInline =
  | { t: 'text'; v: string }
  | { t: 'br' }
  | { t: 'code'; v: string }
  | { t: 'strong' | 'em' | 'del'; c: MdInline[] }
  | { t: 'link'; href: string; c: MdInline[] }
  /** Never rendered as <img>. `href` is the safe external link of the source, if it has one. */
  | { t: 'image'; alt: string; url: string; href: string | null }

export interface MdListItem {
  /** null = plain item, otherwise a task item with its checked state. */
  task: boolean | null
  blocks: MdBlock[]
}

export type MdBlock =
  | { t: 'p'; c: MdInline[] }
  | { t: 'h'; level: 1 | 2 | 3 | 4 | 5 | 6; c: MdInline[] }
  | { t: 'quote'; c: MdBlock[] }
  | { t: 'list'; ordered: boolean; start: number; items: MdListItem[] }
  | { t: 'code'; lang: string; text: string; closed: boolean }
  | { t: 'table'; align: MdAlign[]; head: MdInline[][]; rows: MdInline[][][] }
  | { t: 'hr' }

const MAX_SOURCE = 300_000
const MAX_INLINE = 20_000
const MAX_BLOCK_DEPTH = 8
const MAX_INLINE_DEPTH = 6
const MAX_URL = 2048

// ---------------------------------------------------------------- links

/**
 * The only destinations a reply may link to: http(s) with a host and no credentials, or mailto. Anything else (javascript:,
 * data:, vbscript:, file:, relative and protocol-relative URLs, whitespace/control characters, over-long values) returns null
 * and is shown as plain text by the caller. The returned value is the URL parser's canonical form.
 */
export function safeHref(raw: string): string | null {
  const value = raw.trim()
  if (value === '' || value.length > MAX_URL) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0020\u007f-\u009f]/.test(value)) return null
  if (!/^(https?:\/\/|mailto:)/i.test(value)) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol === 'mailto:') {
    try {
      return /^[^\s@]+@[^\s@]+$/.test(decodeURIComponent(url.pathname)) ? url.href : null
    } catch {
      return null
    }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.hostname === '' || url.username !== '' || url.password !== '') return null
  return url.href
}

// ---------------------------------------------------------------- inline

const PUNCT = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/

function appendText(out: MdInline[], v: string): void {
  if (v === '') return
  const last = out[out.length - 1]
  if (last && last.t === 'text') last.v += v
  else out.push({ t: 'text', v })
}

/** Text with newlines turned into line breaks (a reply's single newlines are meant as line breaks). */
function pushText(out: MdInline[], s: string): void {
  const parts = s.split('\n')
  parts.forEach((part, index) => {
    if (index > 0) out.push({ t: 'br' })
    appendText(out, index < parts.length - 1 ? part.replace(/ +$/, '') : part)
  })
}

export function plainInline(text: string): MdInline[] {
  const out: MdInline[] = []
  pushText(out, text)
  return out
}

function findBacktickClose(src: string, from: number, run: number): number {
  let j = from
  while (j < src.length) {
    if (src[j] === '`') {
      let r = 1
      while (src[j + r] === '`') r++
      if (r === run) return j
      j += r
    } else j++
  }
  return -1
}

interface LinkParts {
  text: string
  url: string
  end: number
}

function parseDestination(src: string, from: number): { url: string; end: number } | null {
  let p = from
  while (src[p] === ' ' || src[p] === '\n') p++
  let url = ''
  if (src[p] === '<') {
    const e = src.indexOf('>', p + 1)
    if (e < 0) return null
    url = src.slice(p + 1, e)
    if (url.includes('\n') || url.includes('<')) return null
    p = e + 1
  } else {
    const start = p
    let paren = 0
    while (p < src.length) {
      const c = src[p]!
      if (c === ' ' || c === '\n') break
      if (c === '\\') {
        p += 2
        continue
      }
      if (c === '(') paren++
      else if (c === ')') {
        if (paren === 0) break
        paren--
      }
      p++
    }
    url = src.slice(start, p).replace(/\\(.)/g, '$1')
  }
  while (src[p] === ' ' || src[p] === '\n') p++
  const quote = src[p]
  if (quote === '"' || quote === "'") {
    const e = src.indexOf(quote, p + 1)
    if (e < 0) return null
    p = e + 1
    while (src[p] === ' ' || src[p] === '\n') p++
  }
  if (src[p] !== ')' || url === '') return null
  return { url, end: p + 1 }
}

/** `[text](dest "title")` starting at the `[`; null when it is not a well-formed inline link. */
function parseLinkLike(src: string, i: number): LinkParts | null {
  let level = 0
  let j = i
  let closed = false
  for (; j < src.length; j++) {
    const c = src[j]!
    if (c === '\\') {
      j++
      continue
    }
    if (c === '`') {
      let r = 1
      while (src[j + r] === '`') r++
      const close = findBacktickClose(src, j + r, r)
      j = close >= 0 ? close + r - 1 : j + r - 1
      continue
    }
    if (c === '[') level++
    else if (c === ']') {
      level--
      if (level === 0) {
        closed = true
        break
      }
    }
  }
  if (!closed || src[j + 1] !== '(') return null
  const dest = parseDestination(src, j + 2)
  if (!dest) return null
  return { text: src.slice(i + 1, j), url: dest.url, end: dest.end }
}

interface Emphasis {
  used: 1 | 2 | 3
  inner: string
  end: number
}

function tryEmphasis(src: string, i: number, ch: string, run: number): Emphasis | null {
  const used = ch === '~' ? (run === 2 ? 2 : 0) : run <= 3 ? run : 0
  if (used === 0) return null
  const next = src[i + run]
  if (next === undefined || /\s/.test(next)) return null
  if (ch === '_' && i > 0 && /[A-Za-z0-9]/.test(src[i - 1]!)) return null
  let j = i + run
  while (j < src.length) {
    const c = src[j]!
    if (c === '\\') {
      j += 2
      continue
    }
    if (c === '`') {
      let r = 1
      while (src[j + r] === '`') r++
      const close = findBacktickClose(src, j + r, r)
      j = close >= 0 ? close + r : j + r
      continue
    }
    if (c === ch) {
      let m = 1
      while (src[j + m] === ch) m++
      const after = src[j + m] ?? ''
      if (m === run && j > i + run && !/\s/.test(src[j - 1]!) && !(ch === '_' && /[A-Za-z0-9]/.test(after))) {
        return { used: used as 1 | 2 | 3, inner: src.slice(i + run, j), end: j + m }
      }
      j += m
      continue
    }
    j++
  }
  return null
}

function trimUrl(url: string): string {
  let value = url
  while (value.length > 0) {
    const last = value[value.length - 1]!
    if (/[.,;:!?'"*_~\]}>]/.test(last)) value = value.slice(0, -1)
    else if (last === ')') {
      const opens = value.split('(').length - 1
      const closes = value.split(')').length - 1
      if (closes > opens) value = value.slice(0, -1)
      else break
    } else break
  }
  return value
}

export function parseInline(src: string, depth = 0, allowLinks = true): MdInline[] {
  if (depth > MAX_INLINE_DEPTH || src.length > MAX_INLINE) return plainInline(src)
  const out: MdInline[] = []
  let buf = ''
  const flush = (): void => {
    if (buf !== '') {
      pushText(out, buf)
      buf = ''
    }
  }
  let i = 0
  while (i < src.length) {
    const ch = src[i]!
    if (ch === '\\') {
      const nx = src[i + 1]
      if (nx !== undefined && PUNCT.test(nx)) {
        buf += nx
        i += 2
        continue
      }
      if (nx === '\n') {
        i++
        continue
      }
      buf += ch
      i++
      continue
    }
    if (ch === '`') {
      let run = 1
      while (src[i + run] === '`') run++
      const close = findBacktickClose(src, i + run, run)
      if (close >= 0) {
        flush()
        let code = src.slice(i + run, close).replace(/\n/g, ' ')
        if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '') code = code.slice(1, -1)
        out.push({ t: 'code', v: code })
        i = close + run
        continue
      }
      buf += '`'.repeat(run)
      i += run
      continue
    }
    if (ch === '!' && src[i + 1] === '[') {
      const parts = parseLinkLike(src, i + 1)
      if (parts) {
        flush()
        out.push({ t: 'image', alt: parts.text, url: parts.url, href: safeHref(parts.url) })
        i = parts.end
        continue
      }
    }
    if (ch === '[' && allowLinks) {
      const parts = parseLinkLike(src, i)
      if (parts) {
        flush()
        const href = safeHref(parts.url)
        const children = parseInline(parts.text, depth + 1, false)
        if (href) out.push({ t: 'link', href, c: children })
        else {
          // Unsafe or unsupported destination: keep the text and show the destination literally; it is not a link.
          out.push(...children)
          pushText(out, ` (${parts.url})`)
        }
        i = parts.end
        continue
      }
    }
    if (ch === '<' && allowLinks) {
      const m = /^<(https?:\/\/[^\s<>]+|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)>/i.exec(src.slice(i, i + MAX_URL + 4))
      if (m) {
        const raw = m[1]!
        const href = safeHref(/^https?:/i.test(raw) ? raw : `mailto:${raw}`)
        if (href) {
          flush()
          out.push({ t: 'link', href, c: [{ t: 'text', v: raw }] })
          i += m[0].length
          continue
        }
      }
    }
    if ((ch === 'h' || ch === 'H') && allowLinks && (i === 0 || !/[A-Za-z0-9_]/.test(src[i - 1]!))) {
      const m = /^https?:\/\/[^\s<>"'`]+/i.exec(src.slice(i, i + MAX_URL + 4))
      if (m) {
        const url = trimUrl(m[0])
        const href = safeHref(url)
        if (href) {
          flush()
          out.push({ t: 'link', href, c: [{ t: 'text', v: url }] })
          i += url.length
          continue
        }
      }
    }
    if (ch === '*' || ch === '_' || ch === '~') {
      let run = 1
      while (src[i + run] === ch) run++
      const em = tryEmphasis(src, i, ch, run)
      if (em) {
        flush()
        const kids = parseInline(em.inner, depth + 1, allowLinks)
        if (ch === '~') out.push({ t: 'del', c: kids })
        else if (em.used === 1) out.push({ t: 'em', c: kids })
        else if (em.used === 2) out.push({ t: 'strong', c: kids })
        else out.push({ t: 'strong', c: [{ t: 'em', c: kids }] })
        i = em.end
        continue
      }
      buf += ch.repeat(run)
      i += run
      continue
    }
    buf += ch
    i++
  }
  flush()
  return out
}

// ---------------------------------------------------------------- blocks

const FENCE = /^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$/
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const QUOTE = /^ {0,3}>/
const LIST = /^( {0,3})([-*+]|\d{1,9}[.)])(?:[ \t]+(.*)|)$/
const DELIM_ROW = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/

const isBlank = (line: string): boolean => line.trim() === ''
const indentOf = (line: string): number => line.length - line.trimStart().length

function matchFence(line: string): { indent: number; char: string; length: number; lang: string } | null {
  const m = FENCE.exec(line)
  if (!m) return null
  const char = m[2]![0]!
  const info = (m[3] ?? '').trim()
  if (char === '`' && info.includes('`')) return null // inline code such as ```a```, not a fence
  const first = info.split(/\s+/)[0] ?? ''
  const lang = /^[\w#+.-]{1,32}$/.test(first) ? first.toLowerCase() : ''
  return { indent: m[1]!.length, char, length: m[2]!.length, lang }
}

function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  for (let k = 0; k < s.length; k++) {
    const c = s[k]!
    if (c === '\\' && s[k + 1] === '|') {
      cur += '|'
      k++
    } else if (c === '|') {
      cells.push(cur.trim())
      cur = ''
    } else cur += c
  }
  cells.push(cur.trim())
  return cells
}

function tableStart(lines: string[], i: number): boolean {
  const line = lines[i]!
  const next = lines[i + 1]
  if (next === undefined || !line.includes('|') || !DELIM_ROW.test(next) || !next.includes('-')) return false
  if (indentOf(line) > 3) return false
  return splitRow(line).length === splitRow(next).length
}

function startsBlock(lines: string[], i: number): boolean {
  const line = lines[i]!
  if (matchFence(line) || HEADING.test(line) || HR.test(line) || QUOTE.test(line)) return true
  const m = LIST.exec(line)
  if (m && (m[3] ?? '') !== '') {
    const marker = m[2]!
    if (!/\d/.test(marker[0]!) || parseInt(marker, 10) === 1) return true
  }
  return tableStart(lines, i)
}

function parseBlocks(lines: string[], depth: number): MdBlock[] {
  if (depth > MAX_BLOCK_DEPTH) {
    const text = lines.join('\n').trim()
    return text === '' ? [] : [{ t: 'p', c: plainInline(text) }]
  }
  const out: MdBlock[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    if (isBlank(line)) {
      i++
      continue
    }

    const fence = matchFence(line)
    if (fence) {
      const body: string[] = []
      let j = i + 1
      let closed = false
      const closer = new RegExp(`^ {0,3}(${fence.char === '`' ? '`' : '~'}{${fence.length},})[ \\t]*$`)
      for (; j < lines.length; j++) {
        if (closer.test(lines[j]!)) {
          closed = true
          break
        }
        body.push(lines[j]!.replace(new RegExp(`^ {0,${fence.indent}}`), ''))
      }
      out.push({ t: 'code', lang: fence.lang, text: body.join('\n'), closed })
      i = closed ? j + 1 : lines.length
      continue
    }

    const heading = HEADING.exec(line)
    if (heading) {
      const text = (heading[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '').replace(/^#+[ \t]*$/, '').trim()
      out.push({ t: 'h', level: heading[1]!.length as 1 | 2 | 3 | 4 | 5 | 6, c: parseInline(text) })
      i++
      continue
    }

    if (HR.test(line)) {
      out.push({ t: 'hr' })
      i++
      continue
    }

    if (QUOTE.test(line)) {
      const inner: string[] = []
      while (i < lines.length) {
        const l = lines[i]!
        if (QUOTE.test(l)) {
          inner.push(l.replace(/^ {0,3}> ?/, ''))
          i++
        } else if (!isBlank(l) && inner.length > 0 && !isBlank(inner[inner.length - 1]!) && !startsBlock(lines, i)) {
          inner.push(l) // lazy continuation of the quoted paragraph
          i++
        } else break
      }
      out.push({ t: 'quote', c: parseBlocks(inner, depth + 1) })
      continue
    }

    const first = LIST.exec(line)
    if (first) {
      const ordered = /\d/.test(first[2]![0]!)
      const base = first[1]!.length
      const items: MdListItem[] = []
      const start = ordered ? parseInt(first[2]!, 10) : 1
      while (i < lines.length) {
        // blank lines between sibling items keep the list going
        let k = i
        while (k < lines.length && isBlank(lines[k]!)) k++
        if (k >= lines.length) {
          i = k
          break
        }
        const m = LIST.exec(lines[k]!)
        if (!m || /\d/.test(m[2]![0]!) !== ordered || m[1]!.length > base + 1 || HR.test(lines[k]!)) break
        i = k
        const rest = m[3] ?? ''
        const spaces = lines[i]!.slice(m[1]!.length + m[2]!.length).match(/^[ \t]*/)![0].length
        const contentIndent = m[1]!.length + m[2]!.length + (rest === '' || spaces > 4 ? 1 : spaces)
        let task: boolean | null = null
        let head = rest
        const box = /^\[([ xX])\](?:[ \t]+|$)/.exec(head)
        if (box) {
          task = box[1] !== ' '
          head = head.slice(box[0].length)
        }
        const itemLines: string[] = [head]
        i++
        while (i < lines.length) {
          const l = lines[i]!
          if (isBlank(l)) {
            let n = i + 1
            while (n < lines.length && isBlank(lines[n]!)) n++
            if (n < lines.length && indentOf(lines[n]!) > base) {
              itemLines.push('')
              i++
              continue
            }
            break
          }
          const ind = indentOf(l)
          if (ind > base) {
            itemLines.push(l.slice(Math.min(ind, contentIndent)))
            i++
            continue
          }
          if (LIST.test(l) || HR.test(l) || matchFence(l) || HEADING.test(l) || QUOTE.test(l)) break
          if (!isBlank(itemLines[itemLines.length - 1]!)) {
            itemLines.push(l.trim()) // lazy paragraph continuation
            i++
            continue
          }
          break
        }
        items.push({ task, blocks: parseBlocks(itemLines, depth + 1) })
      }
      if (items.length > 0) {
        out.push({ t: 'list', ordered, start, items })
        continue
      }
    }

    if (tableStart(lines, i)) {
      const headCells = splitRow(line)
      const align = splitRow(lines[i + 1]!).map<MdAlign>((cell) => {
        const left = cell.startsWith(':')
        const right = cell.endsWith(':')
        return left && right ? 'center' : right ? 'right' : left ? 'left' : null
      })
      const rows: MdInline[][][] = []
      let j = i + 2
      while (j < lines.length && !isBlank(lines[j]!) && lines[j]!.includes('|') && !matchFence(lines[j]!) && !HEADING.test(lines[j]!)) {
        const cells = splitRow(lines[j]!)
        rows.push(headCells.map((_, index) => parseInline(cells[index] ?? '')))
        j++
      }
      out.push({ t: 'table', align, head: headCells.map((cell) => parseInline(cell)), rows })
      i = j
      continue
    }

    const buf = [line.trim()]
    i++
    while (i < lines.length && !isBlank(lines[i]!) && !startsBlock(lines, i)) {
      buf.push(lines[i]!.trim())
      i++
    }
    out.push({ t: 'p', c: parseInline(buf.join('\n')) })
  }
  return out
}

/** Parses a reply into blocks. Any input (including a partial streamed prefix) yields a tree; it never throws. */
export function parseMarkdown(source: string): MdBlock[] {
  const text = String(source ?? '').replace(/\r\n?/g, '\n')
  if (text.length > MAX_SOURCE) return [{ t: 'code', lang: '', text, closed: true }]
  // Lines are NOT re-indented: code inside fences must keep its original tabs and spaces byte for byte.
  return parseBlocks(text.split('\n'), 0)
}
