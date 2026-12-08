// Scope-gated request state. useRequest already ignores stale tickets; this additionally hides any held data, phase or
// error whose parameters belong to another project + site, so a late response of A/DE can never appear under A/FR.
import { computed, type ComputedRef, type Ref } from 'vue'
import type { ApiError } from '../../api/http'
import { useRequest, type RequestHandle, type RequestPhase } from '../../composables/useRequest'

export interface ScopedParams {
  /** scopeKey() of the project + site the request belongs to. */
  key: string
}

export interface ScopedRequest<P extends ScopedParams, R> {
  handle: RequestHandle<P, R>
  data: ComputedRef<R | null>
  phase: ComputedRef<RequestPhase>
  error: ComputedRef<ApiError | null>
}

export function useScopedRequest<P extends ScopedParams, R>(
  activeKey: Ref<string | null>,
  fetcher: (params: P, signal: AbortSignal) => Promise<R>,
): ScopedRequest<P, R> {
  const handle = useRequest<P, R>(fetcher)
  const mine = (params: P | null): boolean => params !== null && activeKey.value !== null && params.key === activeKey.value
  return {
    handle,
    data: computed(() => (mine(handle.dataParams.value) ? handle.data.value : null)),
    phase: computed(() => (mine(handle.lastParams.value) ? handle.phase.value : 'idle')),
    error: computed(() => (mine(handle.lastParams.value) ? handle.error.value : null)),
  }
}
