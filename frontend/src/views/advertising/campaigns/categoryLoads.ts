// Per-category lazy loads of the classified view, keyed by the full request key (scope + sort + page + size + retry version
// + revision). Scoped to one mounted view (no global cache, no preload):
// - an identical request that is still IN FLIGHT is reused, never aborted and restarted because another category was
//   toggled (previously the key was only remembered once a request completed);
// - a successful result for the same key is reused when a category is collapsed and reopened;
// - a different key for a category (page, sort, retry, refresh) aborts that category's older request;
// - reset() (filter / sort / size / comparison change) aborts everything and forgets every result.
import { shallowRef, type ShallowRef } from 'vue'
import { toApiError, type ApiError } from '../../../api/http'

export interface KeyedLoad<R> {
  key: string
  data: R | null
  error: ApiError | null
}

export interface WantedLoad<C extends string, Q> {
  category: C
  key: string
  request: Q
}

export interface CategoryLoader<C extends string, Q, R> {
  loads: ShallowRef<Partial<Record<C, KeyedLoad<R>>>>
  /** Start whatever is wanted and neither settled nor already in flight for the same key. */
  sync: (wanted: ReadonlyArray<WantedLoad<C, Q>>) => void
  /** Settled load for exactly this key, else null (loading / never requested / superseded). */
  loadOf: (category: C, key: string) => KeyedLoad<R> | null
  /** Key of the request currently in flight for a category, if any (diagnostic / tests). */
  pendingKey: (category: C) => string | null
  reset: () => void
}

export function createCategoryLoader<C extends string, Q, R>(
  fetcher: (request: Q, signal: AbortSignal) => Promise<R>,
): CategoryLoader<C, Q, R> {
  const loads = shallowRef<Partial<Record<C, KeyedLoad<R>>>>({})
  const inFlight = new Map<C, { key: string; controller: AbortController }>()

  function sync(wanted: ReadonlyArray<WantedLoad<C, Q>>): void {
    for (const { category, key, request } of wanted) {
      if (loads.value[category]?.key === key) continue
      const pending = inFlight.get(category)
      if (pending !== undefined && pending.key === key) continue
      pending?.controller.abort()
      const controller = new AbortController()
      const entry = { key, controller }
      inFlight.set(category, entry)
      const settle = (load: KeyedLoad<R>): void => {
        if (inFlight.get(category) === entry) inFlight.delete(category)
        loads.value = { ...loads.value, [category]: load }
      }
      void fetcher(request, controller.signal)
        .then((data) => {
          if (controller.signal.aborted) return
          settle({ key, data, error: null })
        })
        .catch((caught: unknown) => {
          if (controller.signal.aborted) return
          const error = toApiError(caught)
          if (error.kind === 'aborted') return
          settle({ key, data: null, error })
        })
    }
  }

  function loadOf(category: C, key: string): KeyedLoad<R> | null {
    const load = loads.value[category]
    return load !== undefined && load.key === key ? load : null
  }

  function pendingKey(category: C): string | null {
    return inFlight.get(category)?.key ?? null
  }

  function reset(): void {
    for (const { controller } of inFlight.values()) controller.abort()
    inFlight.clear()
    loads.value = {}
  }

  return { loads, sync, loadOf, pendingKey, reset }
}
