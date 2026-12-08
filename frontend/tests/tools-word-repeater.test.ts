// Tools > Word Repeater (offline, no browser, no DOM, no network). SYNTHETIC tokens only.
// 1) Pure generator: exact output and insertion order of the reference algorithm for 1..5 tokens (fixtures below were
//    produced by the reference function and are inlined here), tokenising, validation, sorting and copy text.
// 2) useWordRepeater(): explicit generation, synchronous invalidation, clear/example, sorting, copy (Clipboard API,
//    plain-HTTP execCommand fallback, failures) and suppression of delayed copy completions. Clipboard/document are mocks.
// 3) Navigation metadata and the lazy shell route (source contract; the real router needs a browser history).
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { effectScope } from 'vue'
import { NAVIGATION } from '../src/config/navigation'
import { groupItems, groupOfNavRoute, itemOfNavRoute } from '../src/components/shell/navGroups'
import { generateGroups, generateRepeats, joinResults, parseLines, sortResults, tokenize, validateInput } from '../src/views/tools/wordRepeater'
import { copyTextLocally, execCommandCopy, useWordRepeater, type WordRepeaterOptions } from '../src/views/tools/useWordRepeater'

const sources = import.meta.glob(['../src/router/index.ts', '../src/views/tools/wordRepeater.ts', '../src/views/tools/useWordRepeater.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const src = (path: string): string => {
  const value = sources[`../src/${path}`]
  assert.ok(value !== undefined, path)
  return value
}

// ---------------------------------------------------------------- reference fixtures (exact order)
const ONE = ['alpha alpha', 'alpha alpha alpha']
const TWO = ['a b a b', 'a a b b', 'a a b', 'a b b', 'a a a b', 'a b b b', 'a b a']
const THREE = ['a b c a b c', 'a a b b c c', 'a a b c', 'a a b b c', 'a b b c', 'a b b c c', 'a b c c', 'a a b c c', 'a a a b c', 'a b b b c', 'a b c c c', 'a b c a', 'a b c b']
const FOUR = [
  'a b c d a b c d', 'a a b b c c d d', 'a a b c d', 'a a b b c d', 'a b b c d', 'a b b c c d', 'a b c c d', 'a b c c d d',
  'a b c d d', 'a a b c c d', 'a a b c d d', 'a b b c d d', 'a a b b c c d', 'a b b c c d d', 'a a a b c d', 'a b b b c d',
  'a b c c c d', 'a b c d d d', 'a b c d a', 'a b c d b', 'a b c d c', 'a b c b c d', 'a a b b c d d', 'a a b c c d d',
]
const FIVE = [
  'a b c d e a b c d e', 'a a b b c c d d e e', 'a a b c d e', 'a a b b c d e', 'a b b c d e', 'a b b c c d e', 'a b c c d e',
  'a b c c d d e', 'a b c d d e', 'a b c d d e e', 'a b c d e e', 'a a b c c d e', 'a a b c d d e', 'a a b c d e e',
  'a b b c d d e', 'a b b c d e e', 'a b c c d e e', 'a a b b c c d e', 'a b b c c d d e', 'a b c c d d e e', 'a a a b c d e',
  'a b b b c d e', 'a b c c c d e', 'a b c d d d e', 'a b c d e e e', 'a b c d e a', 'a b c d e b', 'a b c d e c',
  'a b c d e d', 'a b c b c d e', 'a b c d b c d e', 'a b c d c d e', 'a a b b c d d e', 'a a b b c d e e', 'a a b c c d d e',
  'a a b c c d e e', 'a a b c d d e e', 'a b b c c d e e', 'a b b c d d e e',
]
const SAME_TWICE = ['a a a a', 'a a a']
const REPEATED_TOKEN = ['x y x x y x', 'x x y y x x', 'x x y x', 'x x y y x', 'x y y x', 'x y y x x', 'x y x x', 'x x y x x', 'x x x y x', 'x y y y x', 'x y x x x', 'x y x y']
const MIXED_INPUT = '  Red,  CAR!\tred\n '
const MIXED = [
  'Red, CAR! red Red, CAR! red', 'Red, Red, CAR! CAR! red red', 'Red, Red, CAR! red', 'Red, Red, CAR! CAR! red', 'Red, CAR! CAR! red',
  'Red, CAR! CAR! red red', 'Red, CAR! red red', 'Red, Red, CAR! red red', 'Red, Red, Red, CAR! red', 'Red, CAR! CAR! CAR! red',
  'Red, CAR! red red red', 'Red, CAR! red Red,', 'Red, CAR! red CAR!',
]

const generate = (text: string): string[] => {
  const v = validateInput(text)
  assert.ok(v.ok, text)
  return generateRepeats(v.words)
}

describe('wordRepeater (pure)', () => {
  it('matches the reference output and insertion order for 1..5 tokens', () => {
    assert.deepEqual(generate('alpha'), ONE)
    assert.deepEqual(generate('a b'), TWO)
    assert.deepEqual(generate('a b c'), THREE)
    assert.deepEqual(generate('a b c d'), FOUR)
    assert.deepEqual(generate('a b c d e'), FIVE)
    for (const list of [ONE, TWO, THREE, FOUR, FIVE]) assert.equal(new Set(list).size, list.length, 'unique')
  })

  it('keeps only the first occurrence of variants made equal by duplicate tokens', () => {
    assert.deepEqual(generate('a a'), SAME_TWICE)
    assert.deepEqual(generate('x y x'), REPEATED_TOKEN)
  })

  it('trims, splits on any whitespace run and preserves case, punctuation and order', () => {
    assert.deepEqual(tokenize(MIXED_INPUT), ['Red,', 'CAR!', 'red'])
    assert.deepEqual(generate(MIXED_INPUT), MIXED)
    assert.deepEqual(tokenize('  '), [])
    assert.deepEqual(tokenize(''), [])
  })

  it('rejects empty input but accepts more than five tokens without truncating', () => {
    assert.deepEqual(validateInput(''), { ok: false, error: 'empty', words: [] })
    assert.deepEqual(validateInput(' \n\t '), { ok: false, error: 'empty', words: [] })
    const six = validateInput('a b c d e f')
    assert.deepEqual(six, { ok: true, words: ['a', 'b', 'c', 'd', 'e', 'f'] })
    assert.equal(validateInput(' a b c d e ').ok, true)
    assert.deepEqual(generateRepeats([]), [])
  })

  it('generates unique variants from all tokens for six and twelve words', () => {
    for (const count of [6, 12]) {
      const words = Array.from({ length: count }, (_, i) => `word${i + 1}`)
      const results = generate(words.join(' '))
      assert.equal(results[0], [...words, ...words].join(' '))
      assert.equal(results[1], words.flatMap(word => [word, word]).join(' '))
      assert.equal(new Set(results).size, results.length)
      assert.ok(results.includes([...words, words[count - 1]!].join(' ')))
      assert.ok(results.every(result => words.every(word => result.split(' ').includes(word))))
    }
  })

  it('sorts by JS string length with stable ties, or by the default sort, without mutating the input', () => {
    const original = [...THREE]
    assert.deepEqual(sortResults(THREE, 'original'), THREE)
    assert.deepEqual(sortResults(THREE, 'length'), [
      'a a b c', 'a b b c', 'a b c c', 'a b c a', 'a b c b',
      'a a b b c', 'a b b c c', 'a a b c c', 'a a a b c', 'a b b b c', 'a b c c c',
      'a b c a b c', 'a a b b c c',
    ])
    assert.deepEqual(sortResults(['b a', 'B a', 'a b', '_ a'], 'alphabet'), ['B a', '_ a', 'a b', 'b a'], 'UTF-16 code unit order')
    assert.deepEqual(sortResults(['\u{1F600}\u{1F600}', 'abc'], 'length'), ['abc', '\u{1F600}\u{1F600}'], 'length counts UTF-16 units, not code points')
    assert.deepEqual(THREE, original)
    assert.notEqual(sortResults(THREE, 'original'), THREE, 'always a copy')
  })

  it('joins copy-all text with newlines in the given order', () => {
    assert.equal(joinResults(['a b', 'c']), 'a b\nc')
    assert.equal(joinResults([]), '')
  })
})

// ---------------------------------------------------------------- clipboard / document mocks
interface Deferred { promise: Promise<void>; resolve: () => void; reject: (error: Error) => void }
function deferred(): Deferred {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

interface ClipboardMock { writes: string[]; next: (text: string) => Promise<void> }
function setClipboard(mock: ClipboardMock | undefined): void {
  const value = mock ? { writeText: (text: string) => { mock.writes.push(text); return mock.next(text) } } : undefined
  Object.defineProperty(globalThis.navigator, 'clipboard', { value, configurable: true, writable: true })
}

interface FakeEl { tag: string; value: string; style: Record<string, string>; attrs: Record<string, string>; tabIndex: number; inBody: boolean }
interface DocMock { copied: string[]; calls: number; created: FakeEl[]; focusRestored: number }
function setDocument(result: boolean | 'throw' | undefined): DocMock {
  const log: DocMock = { copied: [], calls: 0, created: [], focusRestored: 0 }
  if (result === undefined) {
    delete (globalThis as { document?: unknown }).document
    return log
  }
  let selected = ''
  const button = { focus: () => { log.focusRestored++ } }
  const doc = {
    activeElement: button as unknown,
    body: { appendChild: (el: FakeEl) => { el.inBody = true } },
    getSelection: () => ({ rangeCount: 0, getRangeAt: () => { throw new Error('no range') }, removeAllRanges: () => {}, addRange: () => {} }),
    createElement: (tag: string) => {
      const el = {
        tag, value: '', style: {} as Record<string, string>, attrs: {} as Record<string, string>, tabIndex: 0, inBody: false,
        setAttribute: (name: string, value: string) => { el.attrs[name] = value },
        focus: () => { doc.activeElement = el },
        select: () => { selected = el.value },
        setSelectionRange: () => {},
        remove: () => { el.inBody = false },
      }
      log.created.push(el)
      return el
    },
    execCommand: (command: string) => {
      log.calls++
      if (result === 'throw') throw new Error('blocked')
      if (command === 'copy' && result) log.copied.push(selected)
      return result
    },
  }
  ;(globalThis as { document?: unknown }).document = doc
  return log
}

const resolved = (): ClipboardMock => ({ writes: [], next: () => Promise.resolve() })
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve() }

afterEach(() => {
  setClipboard(undefined)
  setDocument(undefined)
})

describe('copyTextLocally / execCommandCopy', () => {
  it('uses the Clipboard API when present and never touches the document', async () => {
    const clip = resolved()
    setClipboard(clip)
    const doc = setDocument(true)
    assert.equal(await copyTextLocally('SYN one'), true)
    assert.deepEqual(clip.writes, ['SYN one'])
    assert.equal(doc.calls, 0)
  })

  it('plain HTTP (no Clipboard API): copies synchronously via a removed read-only textarea and restores focus', () => {
    setClipboard(undefined)
    const doc = setDocument(true)
    void copyTextLocally('SYN two')
    assert.deepEqual(doc.copied, ['SYN two'], 'runs inside the click, before any await')
    const [area] = doc.created
    assert.ok(area && area.tag === 'textarea' && area.attrs.readonly === '' && area.attrs['aria-hidden'] === 'true' && area.tabIndex === -1)
    assert.equal(area.inBody, false, 'temporary element removed')
    assert.equal(doc.focusRestored, 1)
  })

  it('falls back once when the Clipboard API rejects, and reports failures without throwing', async () => {
    setClipboard({ writes: [], next: () => Promise.reject(new Error('denied')) })
    const doc = setDocument(true)
    assert.equal(await copyTextLocally('SYN three'), true)
    assert.deepEqual(doc.copied, ['SYN three'])
    setDocument(false)
    assert.equal(await copyTextLocally('SYN three'), false)
    setDocument('throw')
    assert.equal(await copyTextLocally('SYN three'), false)
    setClipboard(undefined)
    setDocument(undefined)
    assert.equal(await copyTextLocally('SYN three'), false, 'no clipboard and no document')
    assert.equal(execCommandCopy('x'), false)
  })
})

// ---------------------------------------------------------------- composable
function scoped(options?: WordRepeaterOptions) {
  const scope = effectScope()
  const state = scope.run(() => useWordRepeater(options))!
  return { scope, state }
}

describe('useWordRepeater', () => {
  it('starts empty and generates only on explicit request', () => {
    const { state } = scoped()
    assert.equal(state.input.value, '')
    assert.deepEqual(state.results.value, [])
    assert.equal(state.hasGenerated.value, false)
    assert.equal(state.error.value, null)
    assert.equal(state.sortMode.value, 'original')
    assert.equal(state.copyStatus.value, 'idle')
    state.useExample('a b c')
    assert.equal(state.input.value, 'a b c')
    assert.deepEqual(state.words.value, ['a', 'b', 'c'])
    assert.equal(state.wordCount.value, 3)
    assert.equal(state.hasGenerated.value, false, 'an example only fills the input')
    assert.deepEqual(state.results.value, [])
    assert.equal(state.generate(), true)
    assert.equal(state.hasGenerated.value, true)
    assert.deepEqual(state.results.value, THREE)
  })

  it('rejects empty input and generates more than five tokens without truncating', () => {
    const { state } = scoped()
    state.input.value = 'a b'
    assert.equal(state.generate(), true)
    state.input.value = '   '
    assert.equal(state.generate(), false)
    assert.equal(state.error.value, 'empty')
    assert.deepEqual(state.results.value, [])
    assert.equal(state.hasGenerated.value, false)
    state.input.value = 'a b c d e f g'
    assert.equal(state.wordCount.value, 7, 'not truncated')
    assert.equal(state.error.value, null, 'editing clears the previous validation error')
    assert.equal(state.generate(), true)
    assert.equal(state.hasGenerated.value, true)
    assert.equal(state.results.value[0], 'a b c d e f g a b c d e f g')
    assert.deepEqual(state.results.value, generateRepeats(['a', 'b', 'c', 'd', 'e', 'f', 'g']))
    state.input.value = 'a b c d e'
    assert.equal(state.error.value, null, 'editing clears the previous validation error')
    assert.equal(state.generate(), true)
    assert.deepEqual(state.results.value, FIVE)
  })

  it('invalidates results and copy feedback synchronously on any input edit', async () => {
    setClipboard(resolved())
    const { state } = scoped()
    state.input.value = 'a b'
    state.generate()
    await state.copyOne('a b a')
    assert.equal(state.copyStatus.value, 'success')
    state.input.value = 'a b '
    assert.equal(state.hasGenerated.value, false)
    assert.deepEqual(state.results.value, [])
    assert.equal(state.copyStatus.value, 'idle')
    assert.equal(state.copiedText.value, '')
  })

  it('sorts the displayed results, copies all in the current order, and a fresh generation resets the sort', async () => {
    const clip = resolved()
    setClipboard(clip)
    const { state } = scoped()
    state.input.value = 'a b c'
    state.generate()
    state.sortMode.value = 'length'
    assert.deepEqual(state.results.value, sortResults(THREE, 'length'))
    await state.copyAll()
    assert.deepEqual(clip.writes, [sortResults(THREE, 'length').join('\n')])
    assert.equal(state.copyStatus.value, 'success')
    assert.equal(state.copiedText.value, clip.writes[0])
    state.sortMode.value = 'alphabet'
    await state.copyAll()
    assert.equal(clip.writes[1], [...THREE].sort().join('\n'))
    state.generate()
    assert.equal(state.sortMode.value, 'original')
    assert.deepEqual(state.results.value, THREE)
    assert.equal(state.copyStatus.value, 'idle', 'a new generation resets copy feedback')
  })

  it('clear resets every piece of state', async () => {
    setClipboard(resolved())
    const { state } = scoped()
    state.input.value = 'a b'
    state.generate()
    state.sortMode.value = 'alphabet'
    await state.copyAll()
    state.clear()
    assert.equal(state.input.value, '')
    assert.deepEqual(state.results.value, [])
    assert.equal(state.hasGenerated.value, false)
    assert.equal(state.error.value, null)
    assert.equal(state.sortMode.value, 'original')
    assert.equal(state.copyStatus.value, 'idle')
    assert.equal(state.copiedText.value, '')
    state.generate()
    assert.equal(state.error.value, 'empty')
    state.clear()
    assert.equal(state.error.value, null)
  })

  it('copy works over plain HTTP via the fallback and reports failure visibly without rejecting', async () => {
    setClipboard(undefined)
    const doc = setDocument(true)
    const { state } = scoped()
    state.input.value = 'a b'
    state.generate()
    await state.copyOne('a a b')
    assert.deepEqual(doc.copied, ['a a b'])
    assert.equal(state.copyStatus.value, 'success')
    assert.equal(state.copiedText.value, 'a a b')
    setDocument(false)
    await state.copyAll()
    assert.equal(state.copyStatus.value, 'error')
    assert.equal(state.copiedText.value, TWO.join('\n'), 'the attempted text stays available')
    assert.deepEqual(state.results.value, TWO, 'results stay visible for manual selection')
    setDocument(undefined)
    await state.copyOne('a b a') // A rejection fails this async test without relying on an undeclared Assert method.
    assert.equal(state.copyStatus.value, 'error')
  })

  it('copy is a no-op without results', async () => {
    const clip = resolved()
    setClipboard(clip)
    const { state } = scoped()
    await state.copyAll()
    await state.copyOne('a')
    assert.deepEqual(clip.writes, [])
    assert.equal(state.copyStatus.value, 'idle')
  })

  it('ignores delayed copy completions after an edit, clear, regeneration, a newer copy or disposal', async () => {
    const pending: Deferred[] = []
    setClipboard({ writes: [], next: () => { const d = deferred(); pending.push(d); return d.promise } })
    const { scope, state } = scoped()
    const start = (): Promise<void> => {
      state.input.value = 'a b'
      state.generate()
      return state.copyOne('a b a')
    }

    let copy = start()
    state.input.value = 'a b c'
    pending.at(-1)!.resolve()
    await copy
    assert.equal(state.copyStatus.value, 'idle', 'edit')

    copy = start()
    state.clear()
    pending.at(-1)!.resolve()
    await copy
    assert.equal(state.copyStatus.value, 'idle', 'clear')

    copy = start()
    state.generate()
    pending.at(-1)!.reject(new Error('late'))
    await copy
    assert.equal(state.copyStatus.value, 'idle', 'regeneration')

    copy = start()
    const newer = state.copyAll()
    pending.at(-2)!.resolve()
    await copy
    assert.equal(state.copyStatus.value, 'idle', 'an older copy cannot overwrite a newer pending one')
    pending.at(-1)!.resolve()
    await newer
    assert.equal(state.copyStatus.value, 'success')
    assert.equal(state.copiedText.value, TWO.join('\n'))

    copy = start()
    scope.stop()
    pending.at(-1)!.resolve()
    await copy
    await flush()
    assert.equal(state.copyStatus.value, 'idle', 'disposed scope')
    const writes = pending.length
    await state.copyOne('a b a')
    assert.equal(pending.length, writes, 'no copy starts after disposal')
  })
})

// ---------------------------------------------------------------- independent line groups
// Expected values come from the inlined reference fixtures (THREE etc.) with the letters renamed, not from the implementation.
const rename = (list: readonly string[], map: Record<string, string>): string[] => list.map((s) => s.split(' ').map((w) => map[w] ?? w).join(' '))
const ABC = rename(THREE, { a: 'A', b: 'B', c: 'C' })
const CDRF = rename(THREE, { a: 'C', b: 'DR', c: 'F' })

describe('line groups (pure)', () => {
  it('maps LF / CRLF / CR lines to original 1-based numbers and exact offsets; blank lines are skipped, not errors', () => {
    const input = 'A B C\r\n\r\n  C DR F  \rx\n\t\n\nA B C'
    const lines = parseLines(input)
    assert.deepEqual(lines.map((l) => [l.line, l.start, l.end, l.text]), [[1, 0, 5, 'A B C'], [3, 11, 17, 'C DR F'], [4, 20, 21, 'x'], [7, 25, 30, 'A B C']])
    for (const l of lines) assert.equal(input.slice(l.start, l.end), l.text, 'offsets select exactly the line text')
    assert.deepEqual(parseLines('a\tb  c\n'), [{ line: 1, start: 0, end: 6, words: ['a', 'b', 'c'], text: 'a b c' }], 'inner whitespace runs are one separator')
    const spaced = 'p  q\n r '
    assert.equal(spaced.slice(parseLines(spaced)[1]!.start, parseLines(spaced)[1]!.end), 'r')
    assert.deepEqual(parseLines(''), [])
    assert.deepEqual(parseLines(' \r\n\n\r '), [])
    assert.deepEqual(parseLines('Red, CAR!').map((l) => l.words), [['Red,', 'CAR!']], 'case and punctuation preserved')
  })

  it('"A B C\\nC DR F" gives two independent groups of 13 in reference order; identical lines stay separate; no limit', () => {
    const { groups, failures } = generateGroups(parseLines('A B C\nC DR F\nA B C'))
    assert.deepEqual(failures, [])
    assert.deepEqual(groups.map((g) => [g.line, g.results.length]), [[1, 13], [2, 13], [3, 13]])
    assert.deepEqual(groups[0]!.results, ABC)
    assert.deepEqual(groups[1]!.results, CDRF)
    assert.deepEqual(groups[2]!.results, ABC, 'duplicate input line = its own group, deduped only within itself')
    const big = generateGroups(parseLines(Array.from({ length: 12 }, (_, i) => `w${i}`).join(' ')))
    assert.deepEqual(big.groups[0]!.results, generateRepeats(Array.from({ length: 12 }, (_, i) => `w${i}`)), '12 words, not truncated')
  })

  it('a throwing line is reported with its location while the other lines still produce groups (injected failure)', () => {
    const generator = (words: readonly string[]): string[] => { if (words.includes('BAD')) throw new RangeError('Set maximum size exceeded'); return generateRepeats(words) }
    const input = 'A B C\n\n  x BAD y\nC DR F'
    const { groups, failures } = generateGroups(parseLines(input), generator)
    assert.deepEqual(groups.map((g) => g.line), [1, 4])
    assert.deepEqual(failures.map((f) => [f.line, f.text, f.reason]), [[3, 'x BAD y', 'Set maximum size exceeded']])
    assert.equal(input.slice(failures[0]!.start, failures[0]!.end), 'x BAD y')
  })
})

describe('useWordRepeater groups', () => {
  it('generates one group per nonempty line, sorts within each group, keeps group order, and copies all flattened', async () => {
    const clip = resolved()
    setClipboard(clip)
    const { state } = scoped()
    state.input.value = 'A B C\r\n\r\nC DR F\nA B C'
    assert.equal(state.lineCount.value, 3)
    assert.equal(state.wordCount.value, 9)
    assert.equal(state.generate(), true)
    assert.deepEqual(state.groups.value.map((g) => [g.index, g.line]), [[0, 1], [1, 3], [2, 4]])
    assert.deepEqual(state.results.value, [...ABC, ...CDRF, ...ABC])
    state.sortMode.value = 'alphabet'
    assert.deepEqual(state.groups.value.map((g) => g.line), [1, 3, 4], 'group order unchanged by sorting')
    assert.deepEqual(state.groups.value[1]!.results, [...CDRF].sort())
    await state.copyAll()
    assert.equal(clip.writes.at(-1), [...[...ABC].sort(), ...[...CDRF].sort(), ...[...ABC].sort()].join('\n'), 'input order, current within-group order, duplicates kept')
    assert.deepEqual(state.copyTarget.value, { kind: 'all' })
    state.sortMode.value = 'length'
    await state.copyGroup(1)
    assert.equal(clip.writes.at(-1), sortResults(CDRF, 'length').join('\n'))
    assert.deepEqual(state.copyTarget.value, { kind: 'group', group: 1 })
    await state.copyOne('A B C A B C', 2)
    assert.deepEqual(state.copyTarget.value, { kind: 'one', group: 2 }, 'the identical row of group 0 is a different target')
    await state.copyGroup(9)
    assert.equal(clip.writes.length, 3, 'unknown group copies nothing')
    state.generate()
    assert.equal(state.sortMode.value, 'original', 'generation resets the sort')
    assert.equal(state.copyTarget.value, null)
  })

  it('a failed line is explicit (partial result, generate() false) and any edit clears failures synchronously', () => {
    const generator = (words: readonly string[]): string[] => { if (words[0] === 'BAD') throw new Error('boom'); return generateRepeats(words) }
    const { state } = scoped({ generator })
    state.input.value = 'A B C\nBAD x'
    assert.equal(state.generate(), false, 'not a silent success')
    assert.equal(state.error.value, null, 'not the empty-batch error')
    assert.deepEqual(state.groups.value.map((g) => g.line), [1])
    assert.deepEqual(state.failures.value.map((f) => [f.line, f.start, f.end, f.reason]), [[2, 6, 11, 'boom']])
    assert.deepEqual(state.results.value, ABC, 'copy-all only covers generated groups')
    state.input.value = 'BAD only'
    assert.deepEqual(state.failures.value, [])
    assert.equal(state.generate(), false)
    assert.equal(state.hasGenerated.value, false, 'every line failed: nothing generated')
    assert.equal(state.failures.value.length, 1)
    state.clear()
    assert.deepEqual(state.failures.value, [])
  })

  it('blank-only multiline input is the empty batch; delayed group copy is dropped after an edit', async () => {
    const pending: Deferred[] = []
    setClipboard({ writes: [], next: () => { const d = deferred(); pending.push(d); return d.promise } })
    const { state } = scoped()
    state.input.value = '\n \r\n\t'
    assert.equal(state.generate(), false)
    assert.equal(state.error.value, 'empty')
    state.input.value = 'A B C\nC DR F'
    state.generate()
    const copy = state.copyGroup(0)
    state.input.value = 'A B C\nC DR F\n'
    pending.at(-1)!.resolve()
    await copy
    assert.equal(state.copyStatus.value, 'idle')
    assert.equal(state.copyTarget.value, null)
  })

  it('a sort change invalidates pending and settled group / all copy feedback; the next copy uses the new order', async () => {
    const pending: Deferred[] = []
    const writes: string[] = []
    setClipboard({ writes, next: () => { const d = deferred(); pending.push(d); return d.promise } })
    const { scope, state } = scoped()
    state.input.value = 'A B C\nC DR F'
    assert.equal(state.generate(), true)
    // 1) pending copy-all, then sort: the late success must not mark the new order as copied
    const all = state.copyAll()
    assert.equal(writes.at(-1), [...ABC, ...CDRF].join('\n'), 'clipboard got the ORIGINAL order')
    state.sortMode.value = 'alphabet'
    pending.at(-1)!.resolve()
    await all
    assert.equal(state.copyStatus.value, 'idle', 'stale pending copy-all ignored after sort')
    assert.equal(state.copyTarget.value, null)
    assert.equal(state.copiedText.value, '')
    // 2) settled group copy, then sort: success feedback is dropped
    const group = state.copyGroup(1)
    pending.at(-1)!.resolve()
    await group
    assert.equal(state.copyStatus.value, 'success')
    assert.deepEqual(state.copyTarget.value, { kind: 'group', group: 1 })
    assert.equal(writes.at(-1), [...CDRF].sort().join('\n'))
    state.sortMode.value = 'length'
    assert.equal(state.copyStatus.value, 'idle', 'no stale success for the re-sorted group')
    assert.equal(state.copyTarget.value, null)
    // 3) copying after the new sort uses the current within-group order
    const again = state.copyGroup(1)
    assert.equal(writes.at(-1), sortResults(CDRF, 'length').join('\n'))
    pending.at(-1)!.resolve()
    await again
    assert.equal(state.copyStatus.value, 'success')
    const fresh = state.copyAll()
    assert.equal(writes.at(-1), [...sortResults(ABC, 'length'), ...sortResults(CDRF, 'length')].join('\n'))
    pending.at(-1)!.resolve()
    await fresh
    assert.deepEqual(state.copyTarget.value, { kind: 'all' })
    // setting the same sort again is not a change and keeps truthful feedback
    state.sortMode.value = 'length'
    assert.equal(state.copyStatus.value, 'success')
    // existing protections still hold: edit and dispose
    const late = state.copyGroup(0)
    state.input.value = 'A B C\nC DR F '
    pending.at(-1)!.resolve()
    await late
    assert.equal(state.copyStatus.value, 'idle', 'edit')
    state.generate()
    const disposedCopy = state.copyAll()
    scope.stop()
    pending.at(-1)!.resolve()
    await disposedCopy
    assert.equal(state.copyStatus.value, 'idle', 'dispose')
  })
})

// ---------------------------------------------------------------- navigation + route
describe('Tools navigation and route', () => {
  it('adds a top-level Tools group immediately before Settings with the single Word Repeater item', () => {
    const keys = NAVIGATION.map((group) => group.labelKey)
    const tools = keys.indexOf('nav.group.tools')
    assert.ok(tools > 0)
    assert.equal(keys[tools + 1], 'nav.group.settings')
    assert.equal(keys.at(-1), 'nav.group.settings')
    const group = NAVIGATION[tools]!
    assert.equal(group.standalone, undefined)
    assert.deepEqual(groupItems(group).map((item) => [item.routeName, item.labelKey]), [['tools-word-repeater', 'tools.wordRepeater.title']])
    assert.ok(group.icon && groupItems(group)[0]!.icon)
    assert.equal(groupOfNavRoute('tools-word-repeater')?.labelKey, 'nav.group.tools')
    assert.equal(itemOfNavRoute('tools-word-repeater')?.labelKey, 'tools.wordRepeater.title')
    const routes = NAVIGATION.flatMap((g) => groupItems(g).map((item) => item.routeName))
    assert.equal(routes.filter((name) => name === 'tools-word-repeater').length, 1)
  })

  it('registers an authenticated, lazy ERP-shell route and a /tools redirect before the catch-all', () => {
    const router = src('router/index.ts')
    const start = router.indexOf("path: '/tools/word-repeater'")
    assert.ok(start > 0)
    const record = router.slice(router.lastIndexOf('{', start), router.indexOf('},', start) + 2)
    assert.match(record, /name: 'tools-word-repeater'/)
    assert.match(record, /component: \(\) => import\('\.\.\/views\/tools\/WordRepeaterView\.vue'\)/)
    assert.match(record, /meta: \{ titleKey: 'tools\.wordRepeater\.title', sectionKey: 'nav\.group\.tools' \}/)
    assert.doesNotMatch(record, /standalone|public|navRoute/)
    assert.match(router, /\{ path: '\/tools', redirect: \{ name: 'tools-word-repeater' \} \}/)
    const catchAll = router.indexOf("path: '/:pathMatch(.*)*'")
    assert.ok(start < catchAll && router.indexOf("path: '/tools'") < catchAll)
    assert.equal((router.match(/public: true/g) ?? []).length, 1, 'login stays the only public route')
  })

  it('keeps the tool local: no storage, network, timers or HTML injection in its logic', () => {
    for (const path of ['views/tools/wordRepeater.ts', 'views/tools/useWordRepeater.ts']) {
      assert.doesNotMatch(src(path), /localStorage|sessionStorage|indexedDB|document\.cookie|fetch\(|XMLHttpRequest|axios|\/api\/|setTimeout|setInterval|innerHTML|v-html/, path)
    }
  })
})
