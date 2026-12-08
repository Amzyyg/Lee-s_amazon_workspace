// Draft vs applied query state with URL sync (Opus-owned; AC-ADV-03, DESIGN_APPROVAL 1.2).
// - Draft is local and never written to the URL.
// - Apply validates the draft and writes the applied query to the URL.
// - patchApplied (sort/page/view) applies immediately.
import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'
import { useRoute, useRouter, type LocationQuery, type LocationQueryRaw } from 'vue-router'
import type { MessageKey } from '../i18n'
import { compactQuery } from '../utils/queryCodec'

export interface QueryIssue {
  field: string
  messageKey: MessageKey
}

export interface QueryCodec<Q> {
  /** URL keys owned by this codec; other keys in the URL are preserved. */
  keys: readonly string[]
  defaults: () => Q
  decode: (query: LocationQuery) => Q
  encode: (value: Q) => LocationQueryRaw
  validate: (value: Q) => QueryIssue[]
  /** Applied on Apply (e.g. reset page to 1, resolve preset dates). */
  onApply?: (value: Q) => Q
}

export interface QueryState<Q> {
  draft: Ref<Q>
  applied: Ref<Q>
  issues: ComputedRef<QueryIssue[]>
  isDirty: ComputedRef<boolean>
  /** Increments whenever the applied query changes (for stale detection). */
  revision: Ref<number>
  apply: () => boolean
  discard: () => void
  reset: () => void
  patchApplied: (patch: Partial<Q>) => void
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function useQueryState<Q extends object>(codec: QueryCodec<Q>): QueryState<Q> {
  const route = useRoute()
  const router = useRouter()
  const ownerRouteName = route.name

  const applied = ref(codec.decode(route.query)) as unknown as Ref<Q>
  const draft = ref(clone(applied.value)) as unknown as Ref<Q>
  const revision = ref(0)

  const issues = computed(() => codec.validate(draft.value))
  const isDirty = computed(() => !same(draft.value, applied.value))

  watch(
    () => route.query,
    (query) => {
      if (route.name !== ownerRouteName) return
      const next = codec.decode(query)
      if (!same(next, applied.value)) {
        applied.value = next
        draft.value = clone(next)
        revision.value++
      }
    },
  )

  function buildQuery(value: Q): LocationQueryRaw {
    const preserved: LocationQueryRaw = {}
    for (const [key, entry] of Object.entries(route.query)) {
      if (!codec.keys.includes(key)) preserved[key] = entry
    }
    return { ...preserved, ...compactQuery(codec.encode(value)) }
  }

  function commit(value: Q): void {
    void router.push({ query: buildQuery(value) })
  }

  function apply(): boolean {
    if (issues.value.length > 0) return false
    const value = codec.onApply ? codec.onApply(clone(draft.value)) : clone(draft.value)
    if (same(value, applied.value)) {
      // Re-apply of an identical query is an explicit re-query request.
      revision.value++
      return true
    }
    commit(value)
    return true
  }

  function discard(): void {
    draft.value = clone(applied.value)
  }

  function reset(): void {
    draft.value = codec.defaults()
  }

  function patchApplied(patch: Partial<Q>): void {
    const value = { ...clone(applied.value), ...patch }
    draft.value = { ...clone(draft.value), ...patch }
    commit(value)
  }

  return { draft, applied, issues, isDirty, revision, apply, discard, reset, patchApplied }
}
