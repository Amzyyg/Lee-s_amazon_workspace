// Parses assistant answers into structured nodes for ConsoleMarkdown.vue. Nothing here ever produces HTML: every piece of
// model text ends up in a `text` field that Vue interpolates. Unsupported or half-written syntax stays literal.
import { resolveEvidenceDisplay, type ResearchEvidenceItem, type ResearchSegment } from '../research/useResearchAgent'

export type EvidenceMap = Record<string, ResearchEvidenceItem>

export type MdInline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: MdInline[] }
  /** `ref` marks an `[id]` written inside the text; otherwise it is a structured evidence segment. */
  | { type: 'evidence'; id: string; text: string; ref: boolean; known: boolean }

export type MdBlock =
  | { type: 'paragraph'; children: MdInline[] }
  | { type: 'list'; ordered: boolean; start: number; items: MdInline[][] }
  | { type: 'table'; header: MdInline[][]; rows: MdInline[][][] }

export interface MarkdownOptions {
  /** True while the text is still arriving: the last unterminated line and a header-only table stay plain. */
  streaming?: boolean
  evidence?: EvidenceMap | null
  fallbackEvidence?: EvidenceMap | null
}

type Atom = string | { evidenceId: string }
type Line = Atom[]
type Cell = string | { evidenceId: string }

const BULLET_RE = /^\s*[-•*]\s+/
const ORDERED_RE = /^\s*(0|[1-9]\d{0,2})[.、)]\s+/
const SEPARATOR_CELL_RE = /^\s*:?-+:?\s*$/

function getMaxEvidenceIdLen(options: MarkdownOptions): number {
  let max = 0
  for (const map of [options.evidence, options.fallbackEvidence]) {
    if (!map) continue
    for (const key of Object.keys(map)) {
      if (key.length > max) max = key.length
    }
  }
  return max
}

export function findEvidence(id: string, options: MarkdownOptions): ResearchEvidenceItem | null {
  for (const map of [options.evidence, options.fallbackEvidence]) {
    if (map && Object.prototype.hasOwnProperty.call(map, id)) return map[id] ?? null
  }
  return null
}

function structuredEvidence(id: string, options: MarkdownOptions): MdInline {
  const own = options.evidence && Object.prototype.hasOwnProperty.call(options.evidence, id)
  const resolved = resolveEvidenceDisplay(own ? options.evidence : options.fallbackEvidence, id)
  return { type: 'evidence', id, text: resolved.text, ref: false, known: findEvidence(id, options) !== null }
}

function splitLines(segments: readonly ResearchSegment[]): { lines: Line[]; terminated: boolean } {
  const lines: Line[] = [[]]
  for (const seg of segments) {
    if (!seg || typeof seg !== 'object') continue
    if ('text' in seg && typeof seg.text === 'string') {
      seg.text.split(/\r?\n/).forEach((part, idx) => {
        if (idx > 0) lines.push([])
        if (part !== '') lines[lines.length - 1]!.push(part)
      })
    } else if ('evidenceId' in seg && typeof seg.evidenceId === 'string') {
      lines[lines.length - 1]!.push({ evidenceId: seg.evidenceId })
    }
  }
  const terminated = lines.length > 1 && lines[lines.length - 1]!.length === 0
  if (terminated) lines.pop()
  return { lines, terminated }
}

/** One entry per character, with each structured evidence token kept as its own independent entry. */
function toCells(line: Line): Cell[] {
  const out: Cell[] = []
  for (const atom of line) {
    if (typeof atom === 'string') {
      for (const ch of atom) out.push(ch)
    } else out.push(atom)
  }
  return out
}

interface InlineIndex {
  nextTick: Int32Array
  nextNonString: Int32Array
  maxEvidenceIdLen: number
}

function buildInlineIndex(cells: Cell[], maxEvidenceIdLen: number): InlineIndex {
  const n = cells.length
  const nextTick = new Int32Array(n)
  const nextNonString = new Int32Array(n)
  let lastTick = -1
  let lastNonString = n
  for (let i = n - 1; i >= 0; i--) {
    nextTick[i] = lastTick
    nextNonString[i] = lastNonString
    if (cells[i] === '`') lastTick = i
    else if (typeof cells[i] !== 'string') lastNonString = i
  }
  return { nextTick, nextNonString, maxEvidenceIdLen }
}

function findClosingStrong(cells: Cell[], from: number, end: number, index: InlineIndex): number {
  for (let i = from; i < end; i++) {
    if (cells[i] === '`') {
      const close = index.nextTick[i]!
      if (close > i + 1 && close < end && index.nextNonString[i]! >= close) {
        i = close
      }
      continue
    }
    if (cells[i] === '*' && cells[i + 1] === '*' && i + 1 < end && i > from) return i
  }
  return -1
}

function parseRange(
  cells: Cell[],
  start: number,
  end: number,
  options: MarkdownOptions,
  index: InlineIndex,
): MdInline[] {
  const out: MdInline[] = []
  let text = ''
  let noStrong = false
  const flush = (): void => {
    if (text !== '') out.push({ type: 'text', text })
    text = ''
  }
  for (let i = start; i < end; i++) {
    const cur = cells[i]!
    if (typeof cur !== 'string') {
      flush()
      out.push(structuredEvidence(cur.evidenceId, options))
      continue
    }
    if (cur === '`') {
      const close = index.nextTick[i]!
      if (close > i + 1 && close < end && index.nextNonString[i]! >= close) {
        flush()
        out.push({ type: 'code', text: cells.slice(i + 1, close).join('') })
        i = close
        continue
      }
    }
    if (!noStrong && cur === '*' && i + 1 < end && cells[i + 1] === '*') {
      const close = findClosingStrong(cells, i + 2, end, index)
      if (close >= 0) {
        flush()
        out.push({ type: 'strong', children: parseRange(cells, i + 2, close, options, index) })
        i = close + 1
        continue
      }
      noStrong = true
    }
    if (cur === '[' && index.maxEvidenceIdLen > 0) {
      const limit = Math.min(end, i + 1 + index.maxEvidenceIdLen + 1)
      let close = -1
      for (let j = i + 1; j < limit && typeof cells[j] === 'string'; j++) {
        if (cells[j] === ']') {
          close = j
          break
        }
      }
      if (close > i + 1) {
        const id = cells.slice(i + 1, close).join('')
        if (findEvidence(id, options) !== null) {
          flush()
          out.push({ type: 'evidence', id, text: `[${id}]`, ref: true, known: true })
          i = close
          continue
        }
      }
    }
    text += cur
  }
  flush()
  return out
}

function parseInline(cells: Cell[], options: MarkdownOptions, maxEvidenceIdLen: number): MdInline[] {
  return parseRange(cells, 0, cells.length, options, buildInlineIndex(cells, maxEvidenceIdLen))
}

/** Splits a table line on unescaped pipes; `\|` becomes a literal pipe. Returns null when the line has no pipe. */
function splitRow(line: Line): Cell[][] | null {
  const cells = toCells(line)
  const parts: Cell[][] = [[]]
  let pipes = 0
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === '\\' && cells[i + 1] === '|') {
      parts[parts.length - 1]!.push('|')
      i += 1
    } else if (cells[i] === '|') {
      parts.push([])
      pipes += 1
    } else parts[parts.length - 1]!.push(cells[i]!)
  }
  if (pipes === 0) return null
  const blank = (part: Cell[]): boolean => part.every((c) => typeof c === 'string' && c.trim() === '')
  if (parts.length > 1 && blank(parts[0]!)) parts.shift()
  if (parts.length > 1 && blank(parts[parts.length - 1]!)) parts.pop()
  return parts.map(trimCells)
}

function trimCells(cells: Cell[]): Cell[] {
  let from = 0
  let to = cells.length
  const space = (c: Cell | undefined): boolean => typeof c === 'string' && c.trim() === ''
  while (from < to && space(cells[from])) from += 1
  while (to > from && space(cells[to - 1])) to -= 1
  return cells.slice(from, to)
}

function isSeparatorRow(parts: Cell[][]): boolean {
  return parts.every((p) => p.every((c) => typeof c === 'string') && SEPARATOR_CELL_RE.test(p.join('')))
}

/** Extra cells are folded into the last column so no value is silently dropped. */
function fitRow(parts: Cell[][], width: number): Cell[][] {
  const row = parts.slice(0, width)
  if (parts.length > width) {
    const last = [...row[width - 1]!]
    for (let k = width; k < parts.length; k++) {
      last.push(' ', '|', ' ')
      const extra = parts[k]!
      for (let m = 0; m < extra.length; m++) last.push(extra[m]!)
    }
    row[width - 1] = last
  }
  while (row.length < width) row.push([])
  return row
}

function leadingText(line: Line): string {
  return typeof line[0] === 'string' ? line[0] : ''
}

function stripLead(line: Line, length: number): Line {
  return [leadingText(line).slice(length), ...line.slice(1)]
}

/**
 * Kept from the previous renderer: "label：" immediately followed by structured evidence becomes its own list item, and
 * the punctuation left between such pairs is dropped.
 */
function splitColonPairs(line: Line): Array<{ bullet: boolean; atoms: Line }> {
  const isLabel = (a: Atom | undefined): a is string => typeof a === 'string' && /[:：]\s*$/.test(a)
  const isEvidence = (a: Atom | undefined): boolean => a !== undefined && typeof a !== 'string'
  const out: Array<{ bullet: boolean; atoms: Line }> = []
  let buf: Line = []
  const flush = (): void => {
    if (buf.some((a) => typeof a !== 'string' || a.trim() !== '')) out.push({ bullet: false, atoms: buf })
    buf = []
  }
  for (let i = 0; i < line.length; i++) {
    const cur = line[i]!
    const next = line[i + 1]
    if (isLabel(cur) && isEvidence(next)) {
      flush()
      const label = cur.trim().replace(/^(?:[-•*]|(?:0|[1-9]\d{0,2})[.、)])\s+/, '')
      out.push({ bullet: true, atoms: [label, next!] })
      i += 1
      continue
    }
    if (typeof cur === 'string' && /^[\s,，;；、]+$/.test(cur) && buf.length === 0 && isLabel(next) && isEvidence(line[i + 2])) {
      continue
    }
    buf.push(cur)
  }
  flush()
  return out
}

export function parseMarkdown(segments: readonly ResearchSegment[], options: MarkdownOptions = {}): MdBlock[] {
  if (!Array.isArray(segments) || segments.length === 0) return []
  const { lines, terminated } = splitLines(segments)
  const partialIndex = options.streaming && !terminated ? lines.length - 1 : -1
  const maxEvidenceIdLen = getMaxEvidenceIdLen(options)
  const blocks: MdBlock[] = []

  const addItem = (ordered: boolean, start: number, item: MdInline[]): void => {
    const last = blocks[blocks.length - 1]
    const contiguous = !ordered || (last?.type === 'list' && last.start + last.items.length === start)
    if (last?.type === 'list' && last.ordered === ordered && contiguous) last.items.push(item)
    else blocks.push({ type: 'list', ordered, start, items: [item] })
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (line.every((a) => typeof a === 'string' && a.trim() === '')) continue

    const header = splitRow(line)
    const separator = header && i + 1 < lines.length && i + 1 !== partialIndex ? splitRow(lines[i + 1]!) : null
    if (header && separator && separator.length === header.length && isSeparatorRow(separator)) {
      const rows: Cell[][][] = []
      let j = i + 2
      for (; j < lines.length && j !== partialIndex; j++) {
        const row = splitRow(lines[j]!)
        if (!row) break
        rows.push(fitRow(row, header.length))
      }
      if (!options.streaming || rows.length > 0) {
        blocks.push({
          type: 'table',
          header: header.map((c) => parseInline(c, options, maxEvidenceIdLen)),
          rows: rows.map((row) => row.map((c) => parseInline(c, options, maxEvidenceIdLen))),
        })
        i = j - 1
        continue
      }
      // Header only so far: show both lines as written until the first complete row arrives.
      blocks.push({ type: 'paragraph', children: parseInline(toCells(line), options, maxEvidenceIdLen) })
      blocks.push({ type: 'paragraph', children: parseInline(toCells(lines[i + 1]!), options, maxEvidenceIdLen) })
      i += 1
      continue
    }

    const first = leadingText(line)
    const bullet = BULLET_RE.exec(first)
    const ordered = bullet ? null : ORDERED_RE.exec(first)
    const marker = bullet ?? ordered
    const pairs = splitColonPairs(line)
    if (marker && !pairs.some((p) => p.bullet)) {
      addItem(
        Boolean(ordered),
        ordered ? Number(ordered[1]) : 1,
        parseInline(toCells(stripLead(line, marker[0].length)), options, maxEvidenceIdLen),
      )
      continue
    }
    for (const part of pairs) {
      const atoms = part.bullet || !marker ? part.atoms : stripLead(part.atoms, BULLET_RE.exec(leadingText(part.atoms))?.[0].length ?? 0)
      const children = parseInline(toCells(atoms), options, maxEvidenceIdLen)
      if (part.bullet) addItem(false, 1, children)
      else blocks.push({ type: 'paragraph', children })
    }
  }
  return blocks
}

function inlinePlainText(nodes: readonly MdInline[]): string {
  return nodes.map((n) => (n.type === 'strong' ? inlinePlainText(n.children) : n.text)).join('')
}

/** Text for "复制正文": the visible answer only, with real evidence display values and paragraph breaks. */
export function markdownPlainText(blocks: readonly MdBlock[]): string {
  return blocks
    .map((block) => {
      if (block.type === 'paragraph') return inlinePlainText(block.children)
      if (block.type === 'list') {
        return block.items
          .map((item, i) => `${block.ordered ? `${block.start + i}.` : '-'} ${inlinePlainText(item)}`)
          .join('\n')
      }
      return [block.header, ...block.rows].map((row) => row.map(inlinePlainText).join('\t')).join('\n')
    })
    .join('\n\n')
}
