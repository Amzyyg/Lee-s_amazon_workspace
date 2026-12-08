// Advertised-ASIN binding of the Terms view (DESIGN_APPROVAL_V1_2 4.1, BIND(F-ADV-51)).
// APPLIED-FIRST ownership: the applied market + campaign owns its own options question, and the draft only borrows an
// answer that was asked for the same identity.
// - The applied proof lives in `appliedRequest` and is driven by the applied scope alone. Editing, discarding or
//   resetting the draft is not a question about the applied scope, so it can neither validate nor invalidate it.
// - A new applied identity (Apply of another campaign, or another ASIN per URL) is a new question and is asked again;
//   an answer for one identity never authorises another one.
// - The draft field asks `draftRequest` only while its identity differs from the applied one; the same identity reuses
//   the applied answer instead of asking the same question twice.
// - No historical cache: a usable option item always requires the request's success phase and an exact dataParams match.
import { computed, watch, type ComputedRef } from 'vue'
import { fetchAsinOptions } from '../../api/advertising'
import { useRequest } from '../../composables/useRequest'
import type { AsinScopeOptions, AsinScopeOptionsResponse } from '../../types/adsParity'

/** What the ASIN field and the applied query need to know about one scope. */
export interface AsinBindingScope {
  marketId: string | null
  campaignId: string | null
  selectedAsin: string | null
}

export interface AsinBinding {
  /** Loaded option item of the draft market + campaign (null while not answered for that scope). */
  draftOptions: ComputedRef<AsinScopeOptions | null>
  draftLoading: ComputedRef<boolean>
  draftFailed: ComputedRef<boolean>
  /** Loaded option item of the applied market + campaign (the question that proves an applied ASIN). */
  appliedOptions: ComputedRef<AsinScopeOptions | null>
  /** An explicit applied ASIN is still waiting for its own answer. */
  appliedPending: ComputedRef<boolean>
  /** The request for the applied ASIN's options failed. */
  appliedFailed: ComputedRef<boolean>
  /** The applied scope may be sent: no explicit ASIN, or a settled answer of its own scope offers that ASIN. */
  appliedReady: ComputedRef<boolean>
}

type AsinOptionsParams = { marketId: string; campaignId: string }

/** Same signature as `fetchAsinOptions`; injectable so the binding can be checked offline. */
type AsinOptionsFetcher = (
  params: AsinOptionsParams,
  signal: AbortSignal,
) => Promise<AsinScopeOptionsResponse>

function identityOf(scope: AsinBindingScope): AsinOptionsParams | null {
  const { marketId, campaignId } = scope
  return marketId !== null && campaignId !== null ? { marketId, campaignId } : null
}

function sameIdentity(a: AsinOptionsParams | null, b: AsinOptionsParams | null): boolean {
  return a !== null && b !== null && a.marketId === b.marketId && a.campaignId === b.campaignId
}

function identityKey(target: AsinOptionsParams | null): string | null {
  return target === null ? null : `${target.marketId}:${target.campaignId}`
}

/** The answer a request currently holds for exactly this scope; null for anything else. */
function answerFor(
  request: ReturnType<typeof useRequest<AsinOptionsParams, AsinScopeOptionsResponse>>,
  target: AsinOptionsParams | null,
): AsinScopeOptions | null {
  if (target === null) return null
  if (request.phase.value !== 'success') return null
  if (!sameIdentity(request.dataParams.value, target)) return null
  return request.data.value?.item ?? null
}

export function useAsinBinding(
  draft: () => AsinBindingScope,
  applied: () => AsinBindingScope,
  fetcher: AsinOptionsFetcher = fetchAsinOptions,
): AsinBinding {
  const appliedRequest = useRequest<AsinOptionsParams, AsinScopeOptionsResponse>(fetcher)
  const draftRequest = useRequest<AsinOptionsParams, AsinScopeOptionsResponse>(fetcher)

  // Applied options: only an explicit ASIN needs proof, and that proof is asked for the applied identity only.
  // Registered before the draft watcher: the applied question is the authoritative one at mount.
  const appliedTarget = computed(() => {
    const scope = applied()
    return scope.selectedAsin === null ? null : identityOf(scope)
  })
  watch(
    computed(() => identityKey(appliedTarget.value)),
    () => {
      const target = appliedTarget.value
      if (target === null) appliedRequest.reset()
      else void appliedRequest.run(target)
    },
    { immediate: true },
  )

  // Draft options: its own request exists only while the draft identity differs from the applied one. The same
  // identity reuses the applied answer, so an untouched draft never asks a second question for the same scope.
  const draftTarget = computed(() => identityOf(draft()))
  const draftSeparate = computed<AsinOptionsParams | null>(() => {
    const target = draftTarget.value
    return target === null || sameIdentity(target, appliedTarget.value) ? null : target
  })
  watch(
    computed(() => identityKey(draftSeparate.value)),
    () => {
      const target = draftSeparate.value
      if (target === null) draftRequest.reset()
      else void draftRequest.run(target)
    },
    { immediate: true },
  )

  const draftHandle = computed(() =>
    sameIdentity(draftTarget.value, appliedTarget.value) ? appliedRequest : draftRequest,
  )
  const draftOptions = computed(() => answerFor(draftHandle.value, draftTarget.value))
  const draftLoading = computed(
    () => draftTarget.value !== null && draftHandle.value.phase.value === 'loading',
  )
  const draftFailed = computed(
    () => draftTarget.value !== null && draftHandle.value.phase.value === 'error',
  )

  const appliedOptions = computed(() => answerFor(appliedRequest, appliedTarget.value))
  // A settled failure for the applied identity is an error, never a pending wait.
  const appliedFailed = computed(
    () => appliedTarget.value !== null && appliedRequest.phase.value === 'error',
  )
  // Waiting for the answer of the applied identity: idle, loading, or a held answer that belongs to another identity
  // (the request for the new identity has not started in the same tick yet).
  const appliedPending = computed(() => {
    const target = appliedTarget.value
    if (target === null || appliedFailed.value) return false
    const phase = appliedRequest.phase.value
    return phase === 'idle' || phase === 'loading' || !sameIdentity(appliedRequest.dataParams.value, target)
  })

  const appliedReady = computed(() => {
    const scope = applied()
    // No explicit ASIN: current-campaign rows stay available (multiple / no choice).
    if (scope.selectedAsin === null) return true
    const set = appliedOptions.value
    if (set === null) return false
    // Only a resolved answer can prove or reject an ASIN; `unavailable` and `none` establish nothing usable.
    if (set.state !== 'single' && set.state !== 'multiple') return false
    return set.options.some((option) => option.asin === scope.selectedAsin)
  })

  return { draftOptions, draftLoading, draftFailed, appliedOptions, appliedPending, appliedFailed, appliedReady }
}
