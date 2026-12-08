// Focused offline checks for the advertised-ASIN binding (DESIGN_APPROVAL_V1_2 4.1, BIND(F-ADV-51)).
// The composable is instantiated with injected, deferred fetch answers, so the exact binding decision is checked
// without a network, a browser or a backend. Every id, ASIN and count here is synthetic.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { effectScope, ref, type Ref } from 'vue'
import { ApiError } from '../src/api/http'
import type { AsinScopeOptions, AsinScopeOptionsResponse, AsinScopeState } from '../src/types/adsParity'
import { useAsinBinding, type AsinBindingScope } from '../src/views/advertising/useAsinBinding'
import { asinNotOfferedBy } from '../src/views/advertising/termCodec'
import asinScopeFieldSource from '../src/views/advertising/terms/AsinScopeField.vue?raw'

const M1 = 'SYN-M1'
const C1 = 'SYN-C1'
const C2 = 'SYN-C2'
const A1 = 'SYN-ASIN-A1'
const A2 = 'SYN-ASIN-A2'

const scope = (marketId: string | null, campaignId: string | null, selectedAsin: string | null): AsinBindingScope => ({
  marketId,
  campaignId,
  selectedAsin,
})

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

interface PendingCall {
  key: string
  answer: Deferred<AsinScopeOptionsResponse>
}

/** Instantiates the binding with a fetcher that answers only when the test says so. */
function harness(draft: Ref<AsinBindingScope>, applied: Ref<AsinBindingScope>) {
  const calls: PendingCall[] = []
  const fetcher = (
    params: { marketId: string; campaignId: string },
    signal: AbortSignal,
  ): Promise<AsinScopeOptionsResponse> => {
    const answer = deferred<AsinScopeOptionsResponse>()
    calls.push({ key: `${params.marketId}:${params.campaignId}`, answer })
    signal.addEventListener('abort', () => answer.reject(new DOMException('Aborted', 'AbortError')))
    return answer.promise
  }
  const effect = effectScope()
  const binding = effect.run(() => useAsinBinding(() => draft.value, () => applied.value, fetcher))
  if (binding === undefined) throw new Error('the binding must be created inside the effect scope')
  return { calls, binding, stop: () => effect.stop() }
}

function asinItems(
  marketId: string,
  campaignId: string,
  state: AsinScopeState,
  asins: string[],
): AsinScopeOptions {
  return {
    marketId,
    campaignId,
    state,
    options: asins.map((asin) => ({
      asin,
      adGroupIds: [],
      productState: null,
      productStateObservedAt: null,
      stateBasis: 'historical',
      relatedCampaignCount: null,
    })),
    autoSelectedAsin: state === 'single' ? (asins[0] ?? null) : null,
    unavailableReason: null,
  }
}

function answerOf(marketId: string, campaignId: string, item: AsinScopeOptions | null): AsinScopeOptionsResponse {
  return { item, comparison: null, queryEcho: { marketId, campaignId } } as unknown as AsinScopeOptionsResponse
}

describe('advertised-ASIN binding (DESIGN_APPROVAL_V1_2 4.1, BIND(F-ADV-51))', () => {
  it('withholds an explicit applied ASIN until its own answer arrives, and asks one scope only once', async () => {
    const draft = ref(scope(M1, C1, A1))
    const applied = ref(scope(M1, C1, A1))
    const h = harness(draft, applied)

    // A: the URL names an ASIN, so nothing may be sent before that ASIN is proved.
    assert.equal(h.binding.appliedReady.value, false)
    assert.equal(h.binding.appliedPending.value, true)
    assert.equal(h.binding.appliedFailed.value, false)
    // Same draft/applied identity: ONE options question, owned by the applied scope, not two.
    assert.deepEqual(
      h.calls.map((call) => call.key),
      [`${M1}:${C1}`],
    )

    h.calls[0].answer.resolve(answerOf(M1, C1, asinItems(M1, C1, 'multiple', [A1, A2])))
    await flush()

    assert.equal(h.binding.appliedReady.value, true)
    assert.equal(h.binding.appliedPending.value, false)
    assert.equal(h.binding.appliedFailed.value, false)
    assert.equal(h.calls.length, 1)
    // The draft field is answered by the same scope's answer, so it has no request of its own.
    assert.equal(h.binding.draftOptions.value?.campaignId, C1)
    assert.equal(h.binding.draftLoading.value, false)

    // Choosing another ASIN of the same campaign asks no new question.
    applied.value = scope(M1, C1, A2)
    await flush()
    assert.equal(h.calls.length, 1)
    assert.equal(h.binding.appliedReady.value, true)
    h.stop()

    // No explicit ASIN: the current-campaign rows stay available without waiting for anything.
    const draft2 = ref(scope(M1, C1, null))
    const applied2 = ref(scope(M1, C1, null))
    const h2 = harness(draft2, applied2)
    assert.equal(h2.binding.appliedReady.value, true)
    assert.equal(h2.binding.appliedPending.value, false)
    assert.equal(h2.binding.appliedOptions.value, null)
    h2.stop()
  })

  it('keeps the applied proof when only the draft moves, and never proves a new applied identity with it', async () => {
    const check = async (settleDraftScope: (call: PendingCall) => void): Promise<void> => {
      const draft = ref(scope(M1, C1, A1))
      const applied = ref(scope(M1, C1, A1))
      const h = harness(draft, applied)

      assert.deepEqual(
        h.calls.map((call) => call.key),
        [`${M1}:${C1}`],
      )
      h.calls[0].answer.resolve(answerOf(M1, C1, asinItems(M1, C1, 'multiple', [A1])))
      await flush()
      assert.equal(h.binding.appliedReady.value, true)

      // Only the DRAFT moves to another campaign: the applied proof must not be taken away.
      draft.value = scope(M1, C2, null)
      assert.equal(h.binding.appliedReady.value, true)
      assert.equal(h.binding.appliedPending.value, false)
      await flush()
      assert.equal(h.binding.appliedReady.value, true)
      assert.equal(h.binding.appliedPending.value, false)

      // The draft asks its own question; whatever it answers never touches the applied proof.
      const draftCall = h.calls.find((call) => call.key === `${M1}:${C2}`)
      assert.ok(draftCall)
      settleDraftScope(draftCall)
      await flush()
      assert.equal(h.binding.appliedReady.value, true)
      assert.equal(h.binding.appliedPending.value, false)
      assert.equal(h.binding.appliedFailed.value, false)
      // The applied scope was asked exactly once and was not re-asked by any draft edit.
      assert.equal(h.calls.filter((call) => call.key === `${M1}:${C1}`).length, 1)

      // Discarding the draft back to the applied scope reuses the applied answer: no additional request.
      draft.value = scope(M1, C1, A1)
      await flush()
      assert.equal(h.calls.filter((call) => call.key === `${M1}:${C1}`).length, 1)
      assert.equal(h.binding.appliedReady.value, true)
      assert.equal(h.binding.draftOptions.value?.campaignId, C1)
      h.stop()
    }

    // A successful, an unavailable and a failed draft answer all leave the applied proof standing.
    await check((call) => call.answer.resolve(answerOf(M1, C2, asinItems(M1, C2, 'multiple', [A2]))))
    await check((call) => call.answer.resolve(answerOf(M1, C2, asinItems(M1, C2, 'unavailable', []))))
    await check((call) => call.answer.reject(new ApiError('http', 'HTTP 500', 500)))
  })

  it('does not let the proof of one applied identity authorise another', async () => {
    const draft = ref(scope(M1, C1, A1))
    const applied = ref(scope(M1, C1, A1))
    const h = harness(draft, applied)

    h.calls[0].answer.resolve(answerOf(M1, C1, asinItems(M1, C1, 'multiple', [A1])))
    await flush()
    assert.equal(h.binding.appliedReady.value, true)

    // Apply of another campaign + ASIN is a NEW applied identity: the old answer stops counting at once, and the
    // new question is asked for the new identity.
    const next = scope(M1, C2, A1)
    draft.value = next
    applied.value = next
    assert.equal(h.binding.appliedReady.value, false)
    assert.equal(h.binding.appliedPending.value, true)
    await flush()
    assert.equal(h.binding.appliedReady.value, false)
    const newCall = h.calls.find((call) => call.key === `${M1}:${C2}`)
    assert.ok(newCall)

    // The previous identity's answer cannot authorise it, and neither can an answer that omits the ASIN.
    newCall.answer.resolve(answerOf(M1, C2, asinItems(M1, C2, 'multiple', [A2])))
    await flush()
    assert.equal(h.binding.appliedReady.value, false)
    assert.equal(h.binding.appliedPending.value, false)
    h.stop()
  })

  it('refuses an absent ASIN, a none answer, an unavailable answer, a missing item and a failed request', async () => {
    const assess = async (
      settle: (call: PendingCall) => void,
    ): Promise<{ ready: boolean; pending: boolean; failed: boolean }> => {
      const draft = ref(scope(M1, C1, A1))
      const applied = ref(scope(M1, C1, A1))
      const h = harness(draft, applied)
      settle(h.calls[0])
      await flush()
      const result = {
        ready: h.binding.appliedReady.value,
        pending: h.binding.appliedPending.value,
        failed: h.binding.appliedFailed.value,
      }
      h.stop()
      return result
    }

    // A resolved multiple answer that does not list the ASIN is a proven rejection.
    assert.deepEqual(
      await assess((call) => call.answer.resolve(answerOf(M1, C1, asinItems(M1, C1, 'multiple', [A2])))),
      { ready: false, pending: false, failed: false },
    )
    // `none`: the campaign advertises no ASIN at all.
    assert.deepEqual(
      await assess((call) => call.answer.resolve(answerOf(M1, C1, asinItems(M1, C1, 'none', [])))),
      { ready: false, pending: false, failed: false },
    )
    // `unavailable`: the source cannot answer, so nothing is proved and nothing is rejected.
    assert.deepEqual(
      await assess((call) => call.answer.resolve(answerOf(M1, C1, asinItems(M1, C1, 'unavailable', [])))),
      { ready: false, pending: false, failed: false },
    )
    // A successful envelope without an item answers nothing.
    assert.deepEqual(await assess((call) => call.answer.resolve(answerOf(M1, C1, null))), {
      ready: false,
      pending: false,
      failed: false,
    })
    // A rejected request takes the proof away instead of leaving a substitute answer.
    assert.deepEqual(
      await assess((call) => call.answer.reject(new ApiError('http', 'HTTP 500', 500))),
      { ready: false, pending: false, failed: true },
    )
  })

  it('resets the draft options when the scope is cleared and never reuses a previous scope', async () => {
    const draft = ref(scope(M1, C1, null))
    const applied = ref(scope(M1, C1, null))
    const h = harness(draft, applied)

    h.calls[0].answer.resolve(answerOf(M1, C1, asinItems(M1, C1, 'multiple', [A1, A2])))
    await flush()
    assert.equal(h.binding.draftOptions.value?.campaignId, C1)
    assert.equal(h.binding.draftLoading.value, false)

    // A new draft scope has no answer yet: the old one is not presented as this scope's option list.
    draft.value = scope(M1, C2, null)
    await flush()
    assert.equal(h.binding.draftOptions.value, null)
    assert.equal(h.binding.draftLoading.value, true)
    const c2Call = h.calls.find((call) => call.key === `${M1}:${C2}`)
    assert.ok(c2Call)
    c2Call.answer.resolve(answerOf(M1, C2, asinItems(M1, C2, 'single', [A1])))
    await flush()
    assert.equal(h.binding.draftOptions.value?.campaignId, C2)

    // Clearing the campaign resets the request: no item, no loading, no error.
    draft.value = scope(M1, null, null)
    await flush()
    assert.equal(h.binding.draftOptions.value, null)
    assert.equal(h.binding.draftLoading.value, false)
    assert.equal(h.binding.draftFailed.value, false)
    h.stop()
  })

  it('field decisions delegate the not-offered check and disable on loading or unavailable', () => {
    // C: an `unavailable` answer lists no ASIN, so it must not be read as an invalid ASIN.
    assert.equal(asinNotOfferedBy(asinItems(M1, C1, 'unavailable', []), A1), false)
    assert.equal(asinNotOfferedBy(asinItems(M1, C1, 'multiple', [A2]), A1), true)
    assert.equal(asinNotOfferedBy(asinItems(M1, C1, 'none', []), A1), true)

    // The field uses that same rule instead of testing every option list.
    assert.ok(
      /const notOffered = computed\(\(\) => asinNotOfferedBy\(props\.options, props\.modelValue\)\)/.test(
        asinScopeFieldSource,
      ),
    )
    assert.ok(!asinScopeFieldSource.includes('!offered.value.some'))

    // A loading or unavailable answer keeps the selector disabled; a resolved rejection keeps it clearable.
    const disabled = /const disabled = computed\(([\s\S]*?)\n\)\n/.exec(asinScopeFieldSource)
    assert.ok(disabled)
    assert.ok(/props\.loading/.test(disabled[1]))
    assert.ok(/state\.value === 'unavailable'/.test(disabled[1]))
    assert.ok(/!notOffered\.value/.test(disabled[1]))

    // Only the script decisions changed: the select and its rows are untouched.
    assert.ok(asinScopeFieldSource.includes('<el-select'))
    assert.ok(asinScopeFieldSource.includes('v-for="option in offered"'))
  })
})
