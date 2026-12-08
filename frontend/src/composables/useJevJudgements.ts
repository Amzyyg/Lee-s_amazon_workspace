// JEV judgement view state for one search-term page.
//
// - Nothing is requested on mount: options/cache/judge only run from the explicit panel actions.
// - The scope/date/ASIN/model/refresh/page/term signature is the reset key: any change aborts the in-flight request,
//   ignores late responses and clears results that belong to another scope. A page/campaign/ASIN switch also drops the
//   previous internal ASIN/credential choice instead of carrying it over.
// - Selection changes go through explicit setters that invalidate the run (abort + ticket) and clear results; they never
//   start a request and never re-enter the options refresh.
// - Judge batches are sequential and bounded; every batch is sent with a SNAPSHOT of the scope/ASIN/credential taken at
//   the beginning of the run and stops at the first partial/failed/uncertain batch. Stop aborts the current request and
//   keeps the results already received. Unmount/dispose aborts the in-flight request.
import { onScopeDispose, reactive, watch } from 'vue'
import { ApiError } from '../api/http'
import { fetchJevOptions, jevBatches, judgeJevTerms, lookupJevJudgements } from '../api/jevJudgement'
import type { CampaignAddress, TargetFamily } from '../types/adsWorkflow'
import type { JevOptions, JevResponse, JevTermResult } from '../types/jevJudgement'
import { t } from '../i18n'
import { JEV_NOT_PERSISTED, summarizeJevRequestFailure, summarizeJevResponse, type JevFailureSummary } from './jevFailure'

/**
 * The judge route answers "results not saved" with HTTP 503 { code: 'jevResultNotPersisted', reason, persisted, detail }.
 * The shared http layer reads ApiError.code from blockCode/title only, so the body `code` does not reach it; among the JEV
 * routes this is the only 503 that carries a `detail` (storage-unavailable 503 has { code, reason } only). Display only.
 */
export function isNotPersistedError(error: ApiError): boolean {
  return error.code === JEV_NOT_PERSISTED || error.reason === JEV_NOT_PERSISTED || (error.status === 503 && error.kind === 'unavailable' && error.detail !== null)
}

export interface JevScopeInput {
  address: CampaignAddress
  adGroupId: string | null
  targetFamily: TargetFamily | null
  targetId: string | null
  /** The page's currently selected ASIN, if any; the backend still decides whether it is offered. */
  asin: string | null
  /** True when the report is stale, dirty or the scope is invalid: judgement is disabled. */
  disabled: boolean
  /** Extra page-level reset signature (aggregation, comparison, paging); it never changes the request scope. */
  signature?: string
}

export type JevPhase = 'idle' | 'options' | 'lookup' | 'judging'

export interface JevState {
  open: boolean
  phase: JevPhase
  options: JevOptions | null
  error: string | null
  errorCode: string | null
  notices: string[]
  progress: { done: number; total: number; label: string }
  results: Record<string, JevTermResult>
  selectedAsin: string | null
  credentialId: string | null
  stopped: string | null
  /** Grouped cause of the last failed judge run (B4); null when the last run did not fail. Display only. */
  failure: JevFailureSummary | null
  last: JevResponse | null
}

export interface JevController {
  state: JevState
  toggle: () => void
  close: () => void
  refresh: () => Promise<void>
  lookup: () => Promise<void>
  judge: () => Promise<void>
  stop: () => void
  busy: () => boolean
  /** Explicit ASIN choice: aborts/invalidates the current run and clears results, never starts a request. */
  selectAsin: (value: string | null) => void
  /** Explicit model choice: aborts/invalidates the current run and clears results, never starts a request. */
  selectCredential: (value: string | null) => void
  /** True only when the current options and the chosen ASIN/credential are valid for this exact scope. */
  selectionValid: () => boolean
}

export function useJevJudgements(source: () => { scope: JevScopeInput; terms: string[] }): JevController {
  const state = reactive<JevState>({
    open: false,
    phase: 'idle',
    options: null,
    error: null,
    errorCode: null,
    notices: [],
    progress: { done: 0, total: 0, label: '' },
    results: {},
    selectedAsin: null,
    credentialId: null,
    stopped: null,
    failure: null,
    last: null,
  })
  let controller: AbortController | null = null
  let ticket = 0

  const scope = (): JevScopeInput => source().scope
  const terms = (): string[] => source().terms
  const busy = (): boolean => state.phase !== 'idle'

  function abort(): void {
    controller?.abort()
    controller = null
    ticket++
  }

  function clearResults(): void {
    for (const key of Object.keys(state.results)) delete state.results[key]
    state.last = null
    state.error = null
    state.errorCode = null
    state.notices = []
    state.stopped = null
    state.failure = null
    state.progress = { done: 0, total: 0, label: '' }
  }

  function scopeMatches(options: JevOptions): boolean {
    const current = scope()
    return (
      options.scope.marketId === current.address.marketId &&
      options.scope.campaignId === current.address.campaignId &&
      options.scope.startDate === current.address.startDate &&
      options.scope.endDate === current.address.endDate &&
      (options.scope.adGroupId ?? null) === (current.adGroupId ?? null) &&
      (options.scope.targetFamily ?? null) === (current.targetFamily ?? null) &&
      (options.scope.targetId ?? null) === (current.targetId ?? null)
    )
  }

  // A request is only prepared from options of THIS scope and a selection the server really offered.
  function selectionValid(): boolean {
    const options = state.options
    if (!options || !options.available || !scopeMatches(options)) return false
    const asin = state.selectedAsin
    if (!asin || !options.asin.choices.includes(asin)) return false
    return state.credentialId !== null &&
      options.models.some((model) => model.credentialId === state.credentialId)
  }

  function selectionProblem(): { code: string; message: string } | null {
    if (!state.options) return { code: 'jevOptionsUnavailable', message: t('jev.error.options') }
    if (!scopeMatches(state.options)) return { code: 'jevOptionsStale', message: t('jev.error.options') }
    if (!state.options.available) return { code: 'jevCredentialRequired', message: t('jev.error.credential') }
    if (!state.selectedAsin || !state.options.asin.choices.includes(state.selectedAsin))
      return { code: 'jevAsinRequired', message: t('jev.error.asin') }
    if (state.credentialId === null || !state.options.models.some((model) => model.credentialId === state.credentialId))
      return { code: 'jevCredentialRequired', message: t('jev.error.credential') }
    return null
  }

  function pageKey(): string {
    const current = scope()
    return JSON.stringify([current.address, current.adGroupId, current.targetFamily, current.targetId, current.asin])
  }
  let lastPageKey = pageKey()

  function reset(): void {
    const page = pageKey()
    const pageChanged = page !== lastPageKey
    lastPageKey = page
    abort()
    clearResults()
    state.phase = 'idle'
    if (pageChanged) {
      // A page/campaign/ASIN switch never keeps the previous internal selection for a new set of ASIN choices.
      state.options = null
      state.selectedAsin = null
      state.credentialId = null
    }
    if (state.open) void refresh()
  }

  function changeSelection(kind: 'asin' | 'credential', value: string | null): void {
    if (state[kind === 'asin' ? 'selectedAsin' : 'credentialId'] === value) return
    // Invalidating the run is the point: an in-flight multi-batch call must not mix two ASINs or two Keys.
    abort()
    clearResults()
    state.phase = 'idle'
    if (kind === 'asin') state.selectedAsin = value
    else state.credentialId = value
  }

  function keepAsin(options: JevOptions): string | null {
    const known = state.selectedAsin
    if (known && options.asin.choices.includes(known)) return known
    // The server only auto-selects a single advertised ASIN; several ASINs always require an explicit choice.
    return options.asin.selectedAsin
  }

  function keepCredential(options: JevOptions): string | null {
    if (state.credentialId && options.models.some((model) => model.credentialId === state.credentialId))
      return state.credentialId
    return options.models.find((model) => model.selectedByDefault)?.credentialId ?? options.models[0]?.credentialId ?? null
  }

  function applyError(caught: unknown, fallback: string): void {
    state.phase = 'idle'
    if (caught instanceof ApiError) {
      if (caught.kind === 'aborted') return
      if (caught.status === 404) {
        state.errorCode = 'jevNotEnabled'
        state.error = t('jev.notEnabled')
        return
      }
      state.errorCode = caught.code ?? null
      if (isNotPersistedError(caught)) {
        // Not "storage unavailable, nothing sent": the provider may already have been called. Server text kept verbatim.
        state.errorCode = JEV_NOT_PERSISTED
        state.error = [t('jev.failure.persistence'), caught.reason, caught.detail].filter(Boolean).join(' ')
        return
      }
      if (caught.kind === 'unavailable') {
        state.error = t('jev.error.unavailable') + (caught.reason ? ` ${caught.reason}` : '')
        return
      }
      state.error = `${fallback}${caught.reason ? ` ${caught.reason}` : caught.message ? ` ${caught.message}` : ''}`
      return
    }
    state.error = fallback
  }

  function merge(response: JevResponse): void {
    for (const term of response.terms) state.results[term.term] = term
    state.last = response
    for (const warning of [...response.warnings, ...response.coverageWarnings]) {
      if (!state.notices.includes(warning)) state.notices.push(warning)
    }
  }

  /** Immutable snapshot of the request identity for ALL batches of one run. */
  function frozenRequest(batch: string[]): {
    address: CampaignAddress
    adGroupId: string | null
    targetFamily: TargetFamily | null
    targetId: string | null
    asin: string | null
    credentialId: string | null
    terms: string[]
  } {
    const current = scope()
    return {
      address: { ...current.address },
      adGroupId: current.adGroupId,
      targetFamily: current.targetFamily,
      targetId: current.targetId,
      asin: state.selectedAsin,
      credentialId: state.credentialId,
      terms: batch,
    }
  }

  async function refresh(): Promise<void> {
    if (!state.open) return
    const current = scope()
    if (current.disabled) {
      state.errorCode = 'stale'
      state.error = t('jev.error.stale')
      return
    }
    abort()
    const requestTicket = ticket
    const signal = new AbortController()
    controller = signal
    const requestedAsin = state.selectedAsin
    state.phase = 'options'
    state.error = null
    state.errorCode = null
    try {
      const options = await fetchJevOptions({ ...frozenRequest([]), asin: requestedAsin ?? current.asin }, signal.signal)
      if (requestTicket !== ticket) return
      state.options = options
      state.selectedAsin = keepAsin(options)
      state.credentialId = keepCredential(options)
      state.notices = [...options.warnings]
      state.phase = 'idle'
    } catch (caught) {
      if (requestTicket !== ticket) return
      // Stale options can no longer authorize a request: they are cleared, and the selection stays visibly unverified.
      state.options = null
      applyError(caught, t('jev.error.options'))
    }
  }

  async function lookup(): Promise<void> {
    if (!state.open || state.phase !== 'idle') return
    if (scope().disabled) {
      state.errorCode = 'stale'
      state.error = t('jev.error.stale')
      return
    }
    const all = terms()
    if (all.length === 0) return
    const problem = selectionProblem()
    if (problem) {
      state.errorCode = problem.code
      state.error = problem.message
      return
    }
    abort()
    const requestTicket = ticket
    const signal = new AbortController()
    controller = signal
    const batches = jevBatches(all, state.options?.maxTermsPerRequest ?? 10)
    state.phase = 'lookup'
    state.error = null
    state.errorCode = null
    state.stopped = null
    state.progress = { done: 0, total: batches.length, label: t('jev.progress.cache') }
    try {
      for (const batch of batches) {
        const response = await lookupJevJudgements(frozenRequest(batch), signal.signal)
        if (requestTicket !== ticket) return
        merge(response)
        state.progress = { ...state.progress, done: state.progress.done + 1 }
      }
      state.phase = 'idle'
    } catch (caught) {
      if (requestTicket !== ticket) return
      applyError(caught, t('jev.error.lookup'))
    }
  }

  async function judge(): Promise<void> {
    if (!state.open || state.phase !== 'idle') return
    if (scope().disabled) {
      state.errorCode = 'stale'
      state.error = t('jev.error.stale')
      return
    }
    const problem = selectionProblem()
    if (problem) {
      state.errorCode = problem.code
      state.error = problem.message
      return
    }
    const all = terms()
    if (all.length === 0) return
    abort()
    const requestTicket = ticket
    const signal = new AbortController()
    controller = signal
    const batches = jevBatches(all, state.options!.maxTermsPerRequest)
    const models = state.options!.models
    const candidateCount = models.length - models.findIndex(model => model.credentialId === state.credentialId)
    state.phase = 'judging'
    state.error = null
    state.errorCode = null
    state.stopped = null
    state.failure = null
    state.progress = { done: 0, total: batches.length, label: t('jev.progress.judge') }
    try {
      for (const batch of batches) {
        const response = await judgeJevTerms(frozenRequest(batch), signal.signal, candidateCount)
        if (requestTicket !== ticket) return
        merge(response)
        state.progress = { ...state.progress, done: state.progress.done + 1 }
        // A partial response now means the configured channel chain is exhausted, or persistence failed.
        const failed = response.partial || response.persisted === 'failed' ||
          response.failedCodes.length > 0 ||
          response.terms.some((term) => term.semantic.status === 'failed' || term.data.status === 'failed')
        if (failed) {
          const failures = response.terms.flatMap((term) => [term.semantic, term.data])
            .filter((decision) => decision.status === 'failed' && decision.origin !== 'notAttempted')
          state.errorCode = failures[0]?.origin ?? null
          state.error = [...new Set(failures.map((decision) => decision.reason).filter(Boolean))].join(' ') || t('jev.error.judge')
          state.stopped = t('jev.stopped.partial')
          // Grouped cause (upstream / not sent / persistence); remaining batches are NOT sent and NOT retried.
          state.failure = summarizeJevResponse(response, batches.length - state.progress.done)
          break
        }
      }
      state.phase = 'idle'
    } catch (caught) {
      if (requestTicket !== ticket) return
      const aborted = caught instanceof ApiError && caught.kind === 'aborted'
      applyError(caught, t('jev.error.judge'))
      if (aborted) state.stopped = t('jev.stopped.cancelled')
      else {
        state.stopped = t('jev.stopped.failed')
        // The batch in flight failed as a whole. Not persisted: that batch WAS sent (provider possibly billed), only later
        // batches are unsent. Any other failure: the in-flight batch outcome is unknown and it plus later batches count as
        // unsent. Nothing is retried automatically.
        const apiError = caught instanceof ApiError ? caught : null
        const notPersisted = apiError !== null && isNotPersistedError(apiError)
        const remaining = batches.length - state.progress.done
        state.failure = summarizeJevRequestFailure(
          notPersisted ? JEV_NOT_PERSISTED : (apiError?.code ?? apiError?.kind ?? 'request'),
          apiError?.reason ?? apiError?.message ?? null,
          notPersisted ? remaining - 1 : remaining,
        )
      }
    }
  }

  function stop(): void {
    if (state.phase === 'idle') return
    abort()
    state.phase = 'idle'
    state.stopped = t('jev.stopped.cancelled')
  }

  function toggle(): void {
    if (state.open) {
      close()
      return
    }
    state.open = true
    void refresh()
  }

  function close(): void {
    abort()
    state.open = false
    state.phase = 'idle'
  }

  // Page/scope signature: a page, date, drill, ASIN, model choice or stale-report change clears results that belong to
  // another scope and aborts the in-flight request. The watcher only runs inside a component scope.
  watch(
    () => JSON.stringify({ scope: source().scope, terms: source().terms }),
    () => reset(),
  )

  // Unmount/disposal must abort: a late paid response is never merged into a page that no longer exists.
  onScopeDispose(() => {
    abort()
    state.open = false
    state.phase = 'idle'
  })

  return {
    state,
    toggle,
    close,
    refresh,
    lookup,
    judge,
    stop,
    busy,
    selectAsin: (value) => changeSelection('asin', value),
    selectCredential: (value) => changeSelection('credential', value),
    selectionValid,
  }
}
