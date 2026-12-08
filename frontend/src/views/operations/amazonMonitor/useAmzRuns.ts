// Stored runs of the active ASIN / keyword target. They only supply the REAL available dates (and, for ASIN, the exact run of
// the chosen date); no run is ever offered as a user-facing choice. KeepAlive deactivation aborts, reactivation reloads.
import { computed, ref, watch, type Ref } from 'vue'
import { fetchAmzRuns } from '../../../api/amazonMonitor'
import { useRequest } from '../../../composables/useRequest'
import { availableRunDates } from './amazonMonitorModel'

export function useAmzRuns(targetId: Ref<string | null>, active: Ref<boolean> = ref(true)) {
  const request = useRequest(fetchAmzRuns)

  watch(
    [targetId, active],
    ([id, visible], previous) => {
      if (!visible) { request.abort(); return }
      if (id !== previous?.[0]) request.reset()
      if (id !== null) void request.run(id)
    },
    { immediate: true },
  )

  /** Late guard: data of a previous target (e.g. a response that raced a target switch) is never returned. */
  const runs = computed(() => {
    const data = request.data.value
    return data !== null && data.targetId === targetId.value ? data : null
  })
  const dates = computed(() => availableRunDates(runs.value?.runs ?? []))

  function reload(): void {
    const id = targetId.value
    if (id !== null && active.value && request.phase.value !== 'loading') void request.run(id)
  }

  return { request, runs, dates, reload }
}
