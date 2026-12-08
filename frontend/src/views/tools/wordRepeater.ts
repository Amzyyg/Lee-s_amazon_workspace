// Word Repeater: pure, local-only helpers (no DOM, no storage, no network).
// generateRepeats() is a faithful port of the reference "duplicates" algorithm: the same patterns are inserted into an
// insertion-ordered Set in the same order, so the original output order and de-duplication match it exactly.

export type WordRepeaterError = 'empty'
export type WordRepeaterSortMode = 'original' | 'length' | 'alphabet'

export const SORT_MODES: readonly WordRepeaterSortMode[] = ['original', 'length', 'alphabet']

export type WordValidation = { ok: true; words: string[] } | { ok: false; error: WordRepeaterError; words: string[] }

/** Trimmed input split on runs of whitespace; case, punctuation and order are preserved. Blank input has no tokens. */
export function tokenize(input: string): string[] {
  const trimmed = input.trim()
  return trimmed === '' ? [] : trimmed.split(/\s+/)
}

export function validateInput(input: string): WordValidation {
  const words = tokenize(input)
  if (words.length === 0) return { ok: false, error: 'empty', words }
  return { ok: true, words }
}

/** Insert `items` at `index` of a copy of `base` (Array.prototype.splice semantics, including an index past the end). */
function insertAt(base: readonly string[], index: number, ...items: string[]): string[] {
  const next = [...base]
  next.splice(index, 0, ...items)
  return next
}

/**
 * Every unique repeat variant of `words`, in the reference insertion order. Expects at least one token;
 * there is no fixed word-count limit.
 */
export function generateRepeats(words: readonly string[]): string[] {
  const n = words.length
  if (n === 0) return []
  const results = new Set<string>()
  const add = (parts: readonly string[]): void => {
    results.add(parts.join(' '))
  }
  const doubledEach = words.flatMap((word) => [word, word])

  // Whole phrase twice, then every token doubled.
  add([...words, ...words])
  add(doubledEach)

  // Each single token doubled in place, and each adjacent pair doubled.
  for (let i = 0; i < n; i++) {
    add(insertAt(words, i, words[i]!))
    if (i < n - 1) add(insertAt(insertAt(words, i, words[i]!), i + 2, words[i + 1]!))
  }

  // Every pair of tokens doubled.
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) add(insertAt(insertAt(words, i, words[i]!), j + 1, words[j]!))
  }

  // Adjacent pair doubled, and the following adjacent triple doubled.
  for (let i = 0; i < n - 1; i++) {
    const pair = insertAt(insertAt(words, i, words[i]!), i + 2, words[i + 1]!)
    add(pair)
    if (i < n - 2) add(insertAt(pair, i + 4, words[i + 2]!))
  }

  if (n >= 3) {
    for (let i = 0; i < n - 2; i++) add(insertAt(words, i + 1, words[i + 1]!))
    for (let i = 0; i < n - 2; i++) add(insertAt(words, i, words[i]!))
    add(doubledEach)
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) add(insertAt(insertAt(words, i, words[i]!), j + 1, words[j]!))
    }
  }

  for (let i = 0; i < n - 1; i++) add(insertAt(words, i + 1, words[i + 1]!))

  for (let i = 0; i < n - 1; i++) {
    for (let j = i + 1; j < n; j++) add(insertAt(words, j, words[j]!))
  }

  // Each token three times in place.
  for (let i = 0; i < n; i++) add(insertAt(insertAt(words, i, words[i]!), i, words[i]!))

  if (n >= 3) {
    for (let i = 0; i < n - 1; i++) add(insertAt(insertAt(words, i + 1, words[i]!), i + 3, words[i + 1]!))
  }

  // Each token appended once more at the end.
  for (let i = 0; i < n; i++) add([...words, words[i]!])

  // Every contiguous middle segment (never the first or last token) repeated in place.
  for (let i = 1; i < n - 1; i++) {
    for (let j = i; j < n - 1; j++) add(insertAt(words, i, ...words.slice(i, j + 1)))
  }

  // Every triple of tokens doubled.
  if (n >= 3) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        for (let k = j + 1; k < n; k++) {
          add(insertAt(insertAt(insertAt(words, i, words[i]!), j + 1, words[j]!), k + 2, words[k]!))
        }
      }
    }
  }

  return [...results]
}

/** Display order: original (insertion), JS string length ascending with stable ties, or the default `.sort()` order. */
export function sortResults(results: readonly string[], mode: WordRepeaterSortMode): string[] {
  const copy = [...results]
  if (mode === 'length') return copy.sort((a, b) => a.length - b.length)
  if (mode === 'alphabet') return copy.sort()
  return copy
}

/** Text placed on the clipboard by "copy all": the given (currently displayed) order, one result per line. */
export function joinResults(results: readonly string[]): string {
  return results.join('\n')
}

// ---------------------------------------------------------------- independent line groups

/** One nonempty input line: its ORIGINAL 1-based line number and the [start, end) offsets of its trimmed text in the input. */
export interface InputLine {
  line: number
  start: number
  end: number
  words: string[]
  /** The tokens joined by single spaces (case, punctuation and order preserved). */
  text: string
}

/**
 * Splits on LF, CRLF or lone CR. Blank / whitespace-only lines are skipped but still counted, so line numbers and offsets point
 * at the real position in `input`. No word-count or line-count limit; nothing is truncated or merged across lines.
 */
export function parseLines(input: string): InputLine[] {
  const lines: InputLine[] = []
  let lineStart = 0
  let line = 1
  const take = (lineEnd: number): void => {
    const raw = input.slice(lineStart, lineEnd)
    const words = tokenize(raw)
    if (words.length === 0) return
    const start = lineStart + (raw.length - raw.trimStart().length)
    lines.push({ line, start, end: start + raw.trim().length, words, text: words.join(' ') })
  }
  const breaks = /\r\n|\r|\n/g
  for (let match = breaks.exec(input); match !== null; match = breaks.exec(input)) {
    take(match.index)
    lineStart = match.index + match[0].length
    line++
  }
  take(input.length)
  return lines
}

export interface RepeatGroup extends InputLine {
  /** generateRepeats() output of this line only, in its own insertion order (de-duplicated within the line only). */
  results: string[]
}

/** A line whose generation threw (e.g. the browser could not hold the combinations); its results are not shown. */
export interface LineFailure extends InputLine {
  reason: string
}

/**
 * Each line is generated on its own, in input order; identical lines stay separate groups. A line whose generation throws is
 * reported as a failure and the other lines still produce their groups (the caller must show the partial outcome).
 */
export function generateGroups(lines: readonly InputLine[], generator: (words: readonly string[]) => string[] = generateRepeats): { groups: RepeatGroup[]; failures: LineFailure[] } {
  const groups: RepeatGroup[] = []
  const failures: LineFailure[] = []
  for (const line of lines) {
    try {
      groups.push({ ...line, results: generator(line.words) })
    } catch (caught) {
      failures.push({ ...line, reason: caught instanceof Error && caught.message ? caught.message : String(caught) })
    }
  }
  return { groups, failures }
}
