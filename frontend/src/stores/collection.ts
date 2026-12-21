// Collection status and server-owned start requests (AC-COL-05..10).
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { fetchCollectionStatus, fetchRunHistory, startCollectionRun } from '../api/collection'
import { ApiError, firstPageRequestSettled, toApiError } from '../api/http'
import { useRequest } from '../composables/useRequest'
import { t } from '../i18n'
import {
  ACTIVE_RUN_STATES,
  type CollectionCapability,
  type CollectionCapabilityKey,
  type CollectionRun,
} from '../types/collection'
import type { GateState } from './capabilities'

/** Poll cadence (design rule): 5s while anything is active or unconfirmed, 60s otherwise. */
export const ACTIVE_POLL_MS = 5000
export const IDLE_POLL_MS = 60000
/** After a start-request timeout, Start stays disabled this long while status is re-checked. */
export const UNCONFIRMED_HOLD_MS = 60000

export type CollectionSummaryKind = 'checking' | 'unavailable' | 'error' | 'idle' | 'active' | 'backfill'

export const useCollectionStore = defineStore('collection', () => {
  const status = useRequest(fetchCollectionStatus)
  const history = useRequest(fetchRunHistory)
  const now = ref(Date.now())
  const starting = ref<CollectionCapabilityKey[]>([])
  const unconfirmed = ref<Array<{ key: CollectionCapabilityKey; since: number }>>([])
  const startErrors = ref<Partial<Record<CollectionCapabilityKey, ApiError>>>({})
  /**
   * Runs the server accepted (start response) that the status snapshot does not list yet. They keep the task
   * marked active so a second start cannot slip in between the response and the next status read (AC-COL-07).
   * An entry is dropped as soon as the status lists that runId (the server is then authoritative) or after the hold.
   */
  const launched = ref<Array<{ key: CollectionCapabilityKey; run: CollectionRun; since: number }>>([])

  let timer: ReturnType<typeof setTimeout> | null = null
  let subscribers = 0

  const snapshot = computed(() => status.data.value?.item ?? null)

  const activeRuns = computed<CollectionRun[]>(() => {
    const fromStatus = snapshot.value?.latestRuns.filter((run) => ACTIVE_RUN_STATES.includes(run.state)) ?? []
    const known = new Set(fromStatus.map((run) => run.runId))
    const held = launched.value.map((entry) => entry.run).filter((run) => ACTIVE_RUN_STATES.includes(run.state) && !known.has(run.runId))
    return [...fromStatus, ...held]
  })

  const summary = computed<{ kind: CollectionSummaryKind; count: number }>(() => {
    if (status.data.value === null) {
      if (status.phase.value === 'error') {
        return { kind: status.error.value?.kind === 'unavailable' ? 'unavailable' : 'error', count: 0 }
      }
      return { kind: 'checking', count: 0 }
    }
    if (status.data.value.completeness === 'unavailable') return { kind: 'unavailable', count: 0 }
    if (activeRuns.value.length > 0) return { kind: 'active', count: activeRuns.value.length }
    if (snapshot.value?.backfill?.active) return { kind: 'backfill', count: 0 }
    return { kind: 'idle', count: 0 }
  })

  function clearTimer(): void {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  function schedule(): void {
    clearTimer()
    if (subscribers === 0) return
    const busy = activeRuns.value.length > 0 || unconfirmed.value.length > 0
    timer = setTimeout(() => {
      void refresh().then(schedule)
    }, busy ? ACTIVE_POLL_MS : IDLE_POLL_MS)
  }

  function runSignature(): string {
    return (snapshot.value?.latestRuns ?? [])
      .map((run) => `${run.runId}:${run.state}`)
      .sort()
      .join('|')
  }

  async function refresh(): Promise<void> {
    const before = runSignature()
    await status.run(null)
    now.value = Date.now()
    if (status.phase.value === 'success') {
      const listed = new Set((snapshot.value?.latestRuns ?? []).map((run) => run.runId))
      launched.value = launched.value.filter((entry) => !listed.has(entry.run.runId) && now.value - entry.since < UNCONFIRMED_HOLD_MS)
      // A run changed state or a new run appeared: the history table is re-read so it does not lag behind the status.
      const after = runSignature()
      if (before !== '' && before !== after && history.lastParams.value !== null && history.phase.value !== 'loading') {
        void history.retry()
      }
    }
    const active = new Set(activeRuns.value.map((run) => run.capabilityKey))
    unconfirmed.value = unconfirmed.value.filter(
      (entry) => !active.has(entry.key) && now.value - entry.since < UNCONFIRMED_HOLD_MS,
    )
  }

  function startPolling(): void {
    subscribers++
    if (subscribers !== 1) return
    // The page's own first read goes first: the shared poll starts on the next task after that read was dispatched, or at
    // once when the page has no read of its own. Subscriber counting and the 5 s / 60 s cadence are unchanged.
    void firstPageRequestSettled().then(() => {
      if (subscribers > 0) void refresh().then(schedule)
    })
  }

  function stopPolling(): void {
    subscribers = Math.max(0, subscribers - 1)
    if (subscribers === 0) clearTimer()
  }

  function capability(key: CollectionCapabilityKey): CollectionCapability | null {
    return snapshot.value?.capabilities.find((entry) => entry.capabilityKey === key) ?? null
  }

  function latestRun(key: CollectionCapabilityKey): CollectionRun | null {
    // An accepted run that the status does not list yet is the newest run of its task.
    const held = launched.value.find((entry) => entry.key === key)
    if (held) return held.run
    return snapshot.value?.latestRuns.find((run) => run.capabilityKey === key) ?? null
  }

  function isUnconfirmed(key: CollectionCapabilityKey): boolean {
    return unconfirmed.value.some((entry) => entry.key === key)
  }

  function startGate(key: CollectionCapabilityKey): GateState {
    if (status.data.value === null) {
      return { disabled: true, reason: status.phase.value === 'error' ? t('capability.loadFailed') : t('capability.checking') }
    }
    const cap = capability(key)
    if (!cap) return { disabled: true, reason: t('capability.notDeclared') }
    if (starting.value.includes(key)) return { disabled: true, reason: t('collection.gate.starting') }
    if (cap.activeRunId !== null || activeRuns.value.some((run) => run.capabilityKey === key)) {
      return { disabled: true, reason: t('collection.gate.active') }
    }
    if (launched.value.some((entry) => entry.key === key && ACTIVE_RUN_STATES.includes(entry.run.state))) return { disabled: true, reason: t('collection.gate.active') }
    if (isUnconfirmed(key)) return { disabled: true, reason: t('collection.gate.unconfirmed') }
    if (!cap.available) return { disabled: true, reason: cap.unavailableReason ?? t('capability.unavailableNoReason') }
    return { disabled: false, reason: null }
  }

  async function requestRun(key: CollectionCapabilityKey): Promise<void> {
    if (startGate(key).disabled) return
    starting.value = [...starting.value, key]
    const nextErrors = { ...startErrors.value }
    delete nextErrors[key]
    startErrors.value = nextErrors
    const controller = new AbortController()
    try {
      const response = await startCollectionRun({ capabilityKey: key }, controller.signal)
      const accepted = response.item
      if (accepted !== null && accepted.capabilityKey === key) {
        launched.value = [...launched.value.filter((entry) => entry.key !== key), { key, run: accepted, since: Date.now() }]
      }
    } catch (caught) {
      const error = toApiError(caught)
      if (error.kind === 'timeout' || error.kind === 'network') {
        // Never treat a timeout as a failed launch (AC-COL-07): hold and re-check.
        unconfirmed.value = [...unconfirmed.value, { key, since: Date.now() }]
      } else {
        startErrors.value = { ...startErrors.value, [key]: error }
      }
    } finally {
      starting.value = starting.value.filter((entry) => entry !== key)
      await refresh()
      schedule()
    }
  }

  function loadHistory(page: number, pageSize: number): void {
    void history.run({ page, pageSize })
  }

  // Only top-level refs/computed/functions are exposed: Pinia unwraps nested refs at runtime.
  return {
    statusPhase: status.phase,
    statusError: status.error,
    statusData: status.data,
    historyPhase: history.phase,
    historyError: history.error,
    historyData: history.data,
    retryHistory: history.retry,
    snapshot,
    activeRuns,
    summary,
    startErrors,
    refresh,
    startPolling,
    stopPolling,
    capability,
    latestRun,
    isUnconfirmed,
    startGate,
    requestRun,
    loadHistory,
  }
})
