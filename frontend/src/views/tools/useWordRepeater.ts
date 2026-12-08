// Word Repeater page state. Everything is local: no storage, no network, no shared helper changes.
// Every nonempty input line is an independent group (generated, de-duplicated and sorted on its own; never combined across
// lines). Copy deliberately does not use composables/useCopy.ts: that helper needs navigator.clipboard (absent on the plain-HTTP
// production origin) and applies its result after the promise settles without stale-result protection. Here one bounded
// attempt is made (Clipboard API when present, otherwise / on rejection a single synchronous execCommand fallback), no
// timers are scheduled, and a completion is ignored once input changed, results were cleared or regenerated, a newer copy
// started, or the owning scope was disposed.
import { computed, getCurrentScope, onScopeDispose, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue'
import { generateGroups, generateRepeats, joinResults, parseLines, sortResults, tokenize, type InputLine, type LineFailure, type RepeatGroup, type WordRepeaterError, type WordRepeaterSortMode } from './wordRepeater'

export type WordRepeaterCopyStatus = 'idle' | 'success' | 'error'

/**
 * Which control started the settled copy, so identical strings in other rows / identical groups never share feedback. A single
 * row is its group plus its text (unique inside a group, stable across re-sorting); group -1 = no group given.
 */
export type WordRepeaterCopyTarget = { kind: 'one'; group: number } | { kind: 'group'; group: number } | { kind: 'all' }

/** A generated group with its results in the CURRENT display order. `index` is its position among the groups (input order). */
export interface WordRepeaterGroupView extends RepeatGroup {
  index: number
}

export interface WordRepeaterState {
  input: Ref<string>
  /** All tokens of all lines, in input order (used for counts only). */
  words: ComputedRef<string[]>
  wordCount: ComputedRef<number>
  /** Nonempty input lines (= the groups a generation will produce). */
  lines: ComputedRef<InputLine[]>
  lineCount: ComputedRef<number>
  error: Ref<WordRepeaterError | null>
  hasGenerated: Ref<boolean>
  sortMode: Ref<WordRepeaterSortMode>
  /** Generated groups in input order, each sorted by the current mode. */
  groups: ComputedRef<WordRepeaterGroupView[]>
  /** Lines whose generation failed in the latest generation (their results are absent; other groups are still shown). */
  failures: Ref<readonly LineFailure[]>
  /** All results flattened: groups in input order, each in its current display order (duplicates across groups kept). */
  results: ComputedRef<string[]>
  copyStatus: Ref<WordRepeaterCopyStatus>
  /** Text of the latest settled copy attempt (success or failure); '' when idle. */
  copiedText: Ref<string>
  /** Control of the latest settled copy attempt; null when idle. */
  copyTarget: Ref<WordRepeaterCopyTarget | null>
  generate: () => boolean
  clear: () => void
  useExample: (value: string) => void
  copyOne: (value: string, group?: number) => Promise<void>
  copyGroup: (group: number) => Promise<void>
  copyAll: () => Promise<void>
}

export interface WordRepeaterOptions {
  /** Test seam only: the per-line generator (defaults to the unchanged generateRepeats). */
  generator?: (words: readonly string[]) => string[]
}

interface ClipboardLike {
  writeText: (text: string) => Promise<void>
}

/** Legacy copy through a temporary off-screen read-only textarea; restores focus and selection. Never throws. */
export function execCommandCopy(text: string): boolean {
  const doc = (globalThis as { document?: Document }).document
  if (!doc || typeof doc.execCommand !== 'function' || typeof doc.createElement !== 'function' || !doc.body) return false
  const previousFocus = doc.activeElement as HTMLElement | null
  const selection = typeof doc.getSelection === 'function' ? doc.getSelection() : null
  const ranges: Range[] = []
  if (selection) for (let i = 0; i < selection.rangeCount; i++) ranges.push(selection.getRangeAt(i))
  let area: HTMLTextAreaElement | null = null
  try {
    area = doc.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.setAttribute('aria-hidden', 'true')
    area.tabIndex = -1
    Object.assign(area.style, { position: 'fixed', top: '0', left: '-9999px', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none' })
    doc.body.appendChild(area)
    area.focus({ preventScroll: true })
    area.select()
    area.setSelectionRange(0, text.length)
    return doc.execCommand('copy') === true
  } catch {
    return false
  } finally {
    try {
      area?.remove()
      if (selection) {
        selection.removeAllRanges()
        for (const range of ranges) selection.addRange(range)
      }
      previousFocus?.focus?.({ preventScroll: true })
    } catch {
      // Restoring focus/selection is best effort only.
    }
  }
}

/**
 * Copy `text` locally: the async Clipboard API when it exists, otherwise (insecure HTTP origin) the execCommand
 * fallback, which then runs synchronously inside the user's click. A rejected Clipboard API write falls back once.
 * Resolves true/false; never rejects.
 */
export async function copyTextLocally(text: string): Promise<boolean> {
  const clipboard = (globalThis as { navigator?: { clipboard?: ClipboardLike } }).navigator?.clipboard
  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text)
      return true
    } catch {
      return execCommandCopy(text)
    }
  }
  return execCommandCopy(text)
}

export function useWordRepeater(options: WordRepeaterOptions = {}): WordRepeaterState {
  const generator = options.generator ?? generateRepeats
  const input = ref('')
  const words = computed(() => tokenize(input.value))
  const wordCount = computed(() => words.value.length)
  const lines = computed(() => parseLines(input.value))
  const lineCount = computed(() => lines.value.length)
  const error = ref<WordRepeaterError | null>(null)
  const hasGenerated = ref(false)
  const sortMode = ref<WordRepeaterSortMode>('original')
  const generated = shallowRef<readonly RepeatGroup[]>([])
  const failures = shallowRef<readonly LineFailure[]>([])
  const groups = computed<WordRepeaterGroupView[]>(() => (hasGenerated.value
    ? generated.value.map((group, index) => ({ ...group, index, results: sortResults(group.results, sortMode.value) }))
    : []))
  const results = computed(() => groups.value.flatMap((group) => group.results))
  const copyStatus = ref<WordRepeaterCopyStatus>('idle')
  const copiedText = ref('')
  const copyTarget = shallowRef<WordRepeaterCopyTarget | null>(null)

  // Bumped by every copy start and every invalidation; a copy completion applies only if it is still current.
  let copyToken = 0
  let disposed = false

  function resetCopy(): void {
    copyToken++
    copyStatus.value = 'idle'
    copiedText.value = ''
    copyTarget.value = null
  }

  function dropResults(): void {
    generated.value = []
    failures.value = []
    hasGenerated.value = false
  }

  // Any edit makes the previous results, error, line failures and copy feedback stale, synchronously (before the next render).
  watch(input, () => {
    dropResults()
    error.value = null
    resetCopy()
  }, { flush: 'sync' })
  // A sort change alters what "copy group" / "copy all" would put on the clipboard: settled or pending feedback for the old
  // order is stale, so it is dropped synchronously (a pending completion then no longer matches the token).
  watch(sortMode, () => resetCopy(), { flush: 'sync' })

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true
      copyToken++
    })
  }

  /** True only when every nonempty line produced its group; false for empty input or any failed line (see `failures`). */
  function generate(): boolean {
    resetCopy()
    const current = parseLines(input.value)
    if (current.length === 0) {
      error.value = 'empty'
      dropResults()
      return false
    }
    error.value = null
    sortMode.value = 'original'
    const outcome = generateGroups(current, generator)
    generated.value = outcome.groups
    failures.value = outcome.failures
    hasGenerated.value = outcome.groups.length > 0
    return outcome.failures.length === 0
  }

  function clear(): void {
    input.value = ''
    error.value = null
    sortMode.value = 'original'
    dropResults()
    resetCopy()
  }

  function useExample(value: string): void {
    input.value = value
  }

  async function copy(text: string, target: WordRepeaterCopyTarget): Promise<void> {
    if (disposed) return
    const token = ++copyToken
    copyStatus.value = 'idle'
    copiedText.value = ''
    copyTarget.value = null
    let ok = false
    try {
      ok = await copyTextLocally(text)
    } catch {
      ok = false
    }
    if (disposed || token !== copyToken) return
    copyStatus.value = ok ? 'success' : 'error'
    copiedText.value = text
    copyTarget.value = target
  }

  async function copyOne(value: string, group = -1): Promise<void> {
    if (!hasGenerated.value || value === '') return
    await copy(value, { kind: 'one', group })
  }

  async function copyGroup(index: number): Promise<void> {
    const group = groups.value[index]
    if (!group || group.results.length === 0) return
    await copy(joinResults(group.results), { kind: 'group', group: index })
  }

  async function copyAll(): Promise<void> {
    const current = results.value
    if (current.length === 0) return
    await copy(joinResults(current), { kind: 'all' })
  }

  return { input, words, wordCount, lines, lineCount, error, hasGenerated, sortMode, groups, failures, results, copyStatus, copiedText, copyTarget, generate, clear, useExample, copyOne, copyGroup, copyAll }
}
